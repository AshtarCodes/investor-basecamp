"""The worker's `rate`, `dividends` and `forward` requests, over the engine's input builders."""

import json
import shutil
from collections.abc import Iterator
from datetime import date
from pathlib import Path

import pytest
from support import request, src
from worker_client import Worker, price_message

from pricing_engine import TreasuryCurves
from pricing_engine.pool import Pool
from pricing_engine.protocol import Failure, Success
from pricing_engine.treasury import RateQuote
from pricing_engine.worker import handle

FIXTURES = Path(__file__).parent / "fixtures"
OCTOBER = (FIXTURES / "treasury-202610.xml").read_text()


@pytest.fixture(scope="module")
def worker(tmp_path_factory) -> Iterator[Worker]:
    """A worker whose Treasury cache already holds October 2026, so no test uses the network."""
    cache = tmp_path_factory.mktemp("treasury")
    shutil.copy(FIXTURES / "treasury-202610.xml", cache / "treasury-202610.xml")
    spawned = Worker("--workers", "1", env={"PRICING_TREASURY_CACHE": str(cache)})
    yield spawned
    spawned.close()


def rate_message(**fields) -> dict:
    return {
        "id": "r",
        "type": "rate",
        "valuation": "2026-10-24T14:00:00Z",
        "expiry": "2027-01-22",  # 90 days out
        "fallback_percent": 4.043,
        **fields,
    }


def test_a_rate_comes_from_the_treasury_curve_with_its_source_and_curve_date(worker):
    reply = worker.send(rate_message())
    assert reply["id"] == "r" and reply["ok"] is True
    # Linear between the 2-month (4.16) and 3-month (4.22) par yields, worked by hand.
    assert reply["result"]["value"] == pytest.approx(0.04173680359945271, abs=1e-9)
    assert reply["result"]["from"] == "treasury-gov"
    assert reply["result"]["curveDate"] == "2026-10-23"


class Months:
    """Stands in for Treasury.gov: serves saved months and records which were asked for."""

    def __init__(self, months: dict[str, str]):
        self.months = months
        self.requests: list[str] = []

    def __call__(self, month: str) -> str:
        self.requests.append(month)
        if month not in self.months:
            raise OSError(f"no route to {month}")
        return self.months[month]


def handled(message: dict, months: Months) -> Success | Failure:
    """`handle` with Treasury.gov replaced: a spawned worker cannot reach a failed fetch
    without the network."""
    reply = handle(json.dumps(message), Pool(1), TreasuryCurves(fetch=months))
    assert isinstance(reply, Success | Failure)
    return reply


def test_the_rate_valuation_date_is_the_new_york_date():
    # 02:00 UTC on 2026-11-01 is still 2026-10-31 in New York, so October's curve is asked for.
    months = Months({"202610": OCTOBER})
    reply = handled(rate_message(valuation="2026-11-01T02:00:00Z"), months)
    assert isinstance(reply, Success) and isinstance(reply.result, RateQuote)
    assert months.requests == ["202610"]
    assert reply.result.from_ == "treasury-gov"


def test_with_no_curve_the_rate_is_the_callers_fallback_flagged_as_such():
    reply = handled(rate_message(), Months({}))
    assert isinstance(reply, Success)
    dumped = reply.model_dump(mode="json", by_alias=True)
    assert dumped["result"] == {
        "value": pytest.approx(0.04043),
        "from": "schwab-chain-fallback",
        "curveDate": None,
    }


def test_with_no_curve_and_no_fallback_the_rate_is_unavailable_not_internal():
    reply = handled(rate_message(fallback_percent=None), Months({}))
    assert isinstance(reply, Failure) and reply.id == "r"
    assert reply.error.code == "rate_unavailable"


def dividends_message(**fields) -> dict:
    return {
        "id": "div",
        "type": "dividends",
        "valuation": "2026-10-24T14:00:00Z",
        "expiry": "2027-06-30",
        "next_div_ex_date": None,
        "div_pay_amount": 0.0,
        "div_freq": 0,
        "div_yield": 0.0,
        **fields,
    }


def test_a_quarterly_payer_is_projected_every_three_months_through_the_expiry(worker):
    # SPY's quote on 2026-10-24.
    reply = worker.send(
        dividends_message(
            next_div_ex_date="2026-12-18", div_pay_amount=1.88883, div_freq=4, div_yield=0.97729
        )
    )
    assert reply["id"] == "div" and reply["ok"] is True
    assert reply["result"] == {
        "rule": "quarterly-from-next-ex-date",
        "rolled_forward": False,
        "dividends": [
            {"ex_date": day, "amount": 1.88883, "from": "schwab:quarterly-from-next-ex-date"}
            for day in ("2026-12-18", "2027-03-18", "2027-06-18")
        ],
    }


def test_a_stale_ex_date_rolls_forward_by_quarters(worker):
    reply = worker.send(
        dividends_message(
            next_div_ex_date="2026-09-18",
            div_pay_amount=0.5,
            div_freq=4,
            div_yield=1.2,
            expiry="2027-01-15",
        )
    )
    assert reply["result"]["rule"] == "quarterly-from-next-ex-date"
    assert reply["result"]["rolled_forward"] is True
    assert [d["ex_date"] for d in reply["result"]["dividends"]] == ["2026-12-18"]


def test_a_yield_with_no_frequency_asks_for_a_continuous_yield(worker):
    reply = worker.send(dividends_message(div_freq=0, div_yield=10.4, div_pay_amount=0.21))
    assert reply["result"] == {
        "rule": "needs-continuous-yield",
        "dividends": [],
        "rolled_forward": False,
    }


def test_the_dividends_valuation_date_is_the_new_york_date(worker):
    # 02:00 UTC on 2026-12-19 is still 2026-12-18 in New York, so that ex-date is not yet past.
    reply = worker.send(
        dividends_message(
            valuation="2026-12-19T02:00:00Z",
            next_div_ex_date="2026-12-18",
            div_pay_amount=1.0,
            div_freq=4,
            div_yield=1.0,
            expiry="2027-01-15",
        )
    )
    assert reply["result"]["rolled_forward"] is False
    assert [d["ex_date"] for d in reply["result"]["dividends"]] == ["2026-12-18"]


@pytest.mark.parametrize(
    "field, bad", [("div_freq", -1), ("div_pay_amount", -0.5), ("expiry", None)]
)
def test_an_invalid_dividends_field_is_an_invalid_request_naming_it(worker, field, bad):
    reply = worker.send(dividends_message(**{field: bad}))
    assert reply["id"] == "div" and reply["error"]["code"] == "invalid_request"
    assert field in reply["error"]["message"]


VALUATION = "2026-12-01T15:00:00Z"
EXPIRY = date(2026, 12, 18)


def forward_message(**fields) -> dict:
    return {
        "id": "fwd",
        "type": "forward",
        "root": "SPXW",
        "expiry": EXPIRY.isoformat(),
        "strike": 5100.0,
        "valuation": VALUATION,
        "call_mark": 60.0,
        "put_mark": 50.0,
        "rate": 0.043,
        **fields,
    }


@pytest.mark.parametrize("root", ["SPX", "SPXW"])
@pytest.mark.parametrize("known_forward", [4950.0, 5300.0])
def test_the_forward_recovers_the_forward_that_generated_the_marks(worker, root, known_forward):
    # SPX settles at 09:30 and SPXW at 16:00: each leg's Remaining life is its own root's.
    marks = {}
    for right in ("call", "put"):
        leg = request(
            right=right,
            root=root,
            expiry=EXPIRY,
            valuation=VALUATION,
            strike=5100.0,
            spot=5000.0,
            rate=0.3,  # a large rate, so an hour's error in the Remaining life shows
            sigma=0.18,
            forward=src(known_forward),
        )
        marks[right] = worker.send(price_message(right, leg))["result"]["price"]
    reply = worker.send(
        forward_message(root=root, call_mark=marks["call"], put_mark=marks["put"], rate=0.3)
    )
    assert reply["ok"] is True
    assert reply["result"]["value"] == pytest.approx(known_forward, abs=1e-9)
    assert reply["result"]["from"] == "parity-forward"


def test_at_the_settlement_instant_the_forward_is_strike_plus_call_minus_put(worker):
    reply = worker.send(forward_message(valuation="2026-12-18T22:00:00Z"))
    assert reply["result"]["value"] == pytest.approx(5110.0, abs=1e-12)


def test_a_root_with_no_settlement_instant_is_a_model_error(worker):
    reply = worker.send(forward_message(root="NDX"))
    assert reply["id"] == "fwd" and reply["error"]["code"] == "model_error"


@pytest.mark.parametrize("field, bad", [("strike", 0), ("call_mark", -1.0), ("valuation", None)])
def test_an_invalid_forward_field_is_an_invalid_request_naming_it(worker, field, bad):
    reply = worker.send(forward_message(**{field: bad}))
    assert reply["id"] == "fwd" and reply["error"]["code"] == "invalid_request"
    assert field in reply["error"]["message"]
