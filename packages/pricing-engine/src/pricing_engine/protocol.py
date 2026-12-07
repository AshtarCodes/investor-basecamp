"""The worker's JSON-lines envelope: what a request line and a response line look like."""

from datetime import date
from typing import Literal

from pydantic import AwareDatetime, Field, StrictInt, StrictStr

from pricing_engine.batch import (
    SHOCK_NUMERICS,
    BatchContract,
    FailedContract,
    IvShiftMode,
    PricedContract,
)
from pricing_engine.dividends import Rule
from pricing_engine.errors import WorkerError
from pricing_engine.models import CashDividend, Model, Numerics, PriceRequest, PriceResult, Sourced
from pricing_engine.treasury import RateQuote

PROTOCOL_VERSION = 1

RequestId = StrictStr | StrictInt  # strict, so `true` or `2.0` is refused, not echoed as 1 or 2


class PriceMessage(PriceRequest):
    """Price one contract: a `PriceRequest` with the request id and type beside its fields."""

    id: RequestId
    type: Literal["price"]


class BatchMessage(Model):
    """Price many contracts over their Shocks. `numerics` replaces each request's own numerics."""

    id: RequestId
    type: Literal["batch"]
    iv_shift_mode: IvShiftMode
    numerics: Numerics = Field(default=SHOCK_NUMERICS)
    contracts: list[BatchContract]


class RateMessage(Model):
    """The Treasury rate for an expiry (`TreasuryCurves.rate`) on the New York date of
    `valuation`. `fallback_percent` is Schwab's chain `interestRate`, used with no curve."""

    id: RequestId
    type: Literal["rate"]
    valuation: AwareDatetime
    expiry: date
    fallback_percent: float | None


class DividendsMessage(Model):
    """The cash dividends from the New York date of `valuation` to the expiry
    (`project_dividends`). The fields are Schwab's quote fundamentals, already parsed."""

    id: RequestId
    type: Literal["dividends"]
    valuation: AwareDatetime
    expiry: date
    next_div_ex_date: date | None
    div_pay_amount: float = Field(ge=0)
    div_freq: int = Field(ge=0)
    div_yield: float = Field(ge=0)


class ForwardMessage(Model):
    """The put-call parity forward (`parity_forward`) from a call and a put Mark at one strike,
    over the Remaining life from `valuation` to the contract's Settlement instant."""

    id: RequestId
    type: Literal["forward"]
    root: str
    expiry: date
    strike: float = Field(gt=0)
    valuation: AwareDatetime
    call_mark: float = Field(ge=0)
    put_mark: float = Field(ge=0)
    rate: float


Request = PriceMessage | BatchMessage | RateMessage | DividendsMessage | ForwardMessage
# Request types the worker serves, for telling an unknown type from an invalid request.
REQUEST_TYPES: dict[str, type[Request]] = {
    "price": PriceMessage,
    "batch": BatchMessage,
    "rate": RateMessage,
    "dividends": DividendsMessage,
    "forward": ForwardMessage,
}


class BatchResult(Model):
    """One entry per contract of the request, in order."""

    contracts: list[PricedContract | FailedContract]


class DividendsResult(Model):
    """The rule that projected the dividends, and the dividends. `rolled_forward` is set when
    Schwab's next ex-date was already past, so the schedule starts at a later quarter."""

    rule: Rule
    dividends: list[CashDividend]
    rolled_forward: bool


class Success(Model):
    """`result` is a `PriceResult` for `price`, a `BatchResult` for `batch`, a `RateQuote` for
    `rate`, a `DividendsResult` for `dividends` and a `Sourced` forward for `forward`."""

    id: RequestId
    ok: Literal[True] = True
    result: PriceResult | BatchResult | RateQuote | DividendsResult | Sourced


class Failure(Model):
    """`id` is null when the line had no readable id."""

    id: RequestId | None
    ok: Literal[False] = False
    error: WorkerError


class Ready(Model):
    """The first line on stdout, printed once the worker can price without further start-up cost."""

    type: Literal["ready"] = "ready"
    pid: int
    workers: int
    protocol: Literal[1] = PROTOCOL_VERSION


Response = Ready | Success | Failure
