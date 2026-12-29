"""The interfaces the pipeline depends on. Concrete classes are chosen in app.py."""
from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

from .models import Brief


@dataclass(frozen=True)
class ModelCall:
    agent: str
    system: str
    prompt: str
    schema: dict
    tools: tuple[str, ...]
    budget_usd: float


class LanguageModel(Protocol):
    name: str

    def __call__(self, call: ModelCall) -> tuple[dict, float]:
        """Return the structured answer and its cost. Raise ModelUnavailable if there is none."""


class ModelUnavailable(RuntimeError):
    """The model itself failed (sign-in, rate limit, timeout). The run stops and can be resumed."""


@dataclass
class Listing:
    id: str
    name: str
    website: str
    url: str
    listed_on: str | None
    city: str | None = None
    country: str | None = None
    employees: int | None = None
    description: str = ""


@dataclass
class Page:
    url: str
    published_on: str | None = None
    text: str = ""
    error: str | None = None

    @property
    def failure(self) -> str | None:
        return self.error or (None if self.text.strip() else "The page was empty")


@dataclass
class Contact:
    name: str
    title: str
    email: str | None
    email_status: str  # "verified" is the only value that scores
    source: str


# Three small source interfaces, so one provider can supply sizes and another can verify emails.

class ListingSource(Protocol):
    def search(self, brief: Brief) -> list[Listing]: ...


class PageSource(Protocol):
    def pages(self, domain: str, limit: int) -> list[Page]: ...


class ContactSource(Protocol):
    def contact(self, domain: str) -> Contact | None: ...


@dataclass(frozen=True)
class CreditEstimate:
    credits: int  # the most the run could spend
    reason: str


class ApprovalNeeded(RuntimeError):
    """A person has to approve this many credits, in total for the run, before it can go on."""

    def __init__(self, credits: int, reason: str):
        super().__init__(reason)
        self.credits, self.reason = credits, reason


class Credits(Protocol):
    def reserve(self, credits: int, reason: str) -> None:
        """Call before every paid request. Raises ApprovalNeeded if it would pass the approved limit."""


def free(brief: Brief) -> CreditEstimate:
    return CreditEstimate(0, "")


@dataclass(frozen=True)
class Sources:
    listings: ListingSource
    pages: PageSource
    contacts: ContactSource
    as_of: str = ""
    estimate: Callable[[Brief], CreditEstimate] = free


class SheetClient(Protocol):
    def read(self) -> list[list[str]]: ...
    def update(self, row_number: int, values: list) -> None: ...
    def append(self, values: list) -> None: ...
