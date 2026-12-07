"""The structured error the worker returns instead of dying."""

from typing import Literal

from pricing_engine.models import Model
from pricing_engine.settlement import UnknownRootError
from pricing_engine.treasury import TreasuryError

ErrorCode = Literal[
    "invalid_json",
    "invalid_request",
    "unknown_type",
    "model_error",
    "rate_unavailable",
    "internal",
]


class WorkerError(Model):
    code: ErrorCode
    message: str


def error_of(error: Exception) -> WorkerError:
    """The structured error for an exception raised while pricing. Pure: the caller logs."""
    if isinstance(error, UnknownRootError):
        return WorkerError(code="model_error", message=str(error))
    if isinstance(error, TreasuryError):
        # No Treasury curve and no fallback rate: the caller's to resolve, not to retry.
        return WorkerError(code="rate_unavailable", message=str(error))
    return WorkerError(code="internal", message=f"{type(error).__name__}: {error}")
