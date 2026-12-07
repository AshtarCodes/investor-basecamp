"""The worker's `rate`, `dividends` and `forward` requests over the engine's input builders.

The caller maps Schwab payloads into the request fields (ADR 0007); these only convert the
valuation moment to a New York date or a Remaining life and call the builder.
"""

from datetime import date, datetime

from pricing_engine.clock import years_between
from pricing_engine.dividends import project_dividends
from pricing_engine.european import parity_forward
from pricing_engine.models import Sourced
from pricing_engine.protocol import DividendsMessage, DividendsResult, ForwardMessage, RateMessage
from pricing_engine.settlement import NEW_YORK, settlement_instant
from pricing_engine.treasury import RateQuote, TreasuryCurves

PARITY_FORWARD_SOURCE = "parity-forward"


def new_york_date(moment: datetime) -> date:
    return moment.astimezone(NEW_YORK).date()


def rate(message: RateMessage, curves: TreasuryCurves) -> RateQuote:
    """Raises `TreasuryError` when there is no curve and no fallback. The I/O (Treasury.gov, the
    disk cache) is the worker's `curves`."""
    return curves.rate(
        valuation_date=new_york_date(message.valuation),
        expiry=message.expiry,
        fallback_percent=message.fallback_percent,
    )


def dividends(message: DividendsMessage) -> DividendsResult:
    projection = project_dividends(
        next_div_ex_date=message.next_div_ex_date,
        div_pay_amount=message.div_pay_amount,
        div_freq=message.div_freq,
        div_yield=message.div_yield,
        valuation_date=new_york_date(message.valuation),
        expiry=message.expiry,
    )
    return DividendsResult(
        rule=projection.rule,
        dividends=list(projection.dividends),
        rolled_forward=projection.rolled_forward,
    )


def forward(message: ForwardMessage) -> Sourced:
    """Raises `UnknownRootError` for a root with no Settlement instant. A valuation at or past
    the Settlement instant is a Remaining life of zero."""
    life = years_between(message.valuation, settlement_instant(message.root, message.expiry))
    value = parity_forward(
        strike=message.strike,
        call_mark=message.call_mark,
        put_mark=message.put_mark,
        rate=message.rate,
        life=max(life, 0.0),
    )
    return Sourced(value=value, from_=PARITY_FORWARD_SOURCE)
