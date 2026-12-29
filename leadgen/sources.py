"""Registry of data sources. To connect Apollo, write its adapter and give it a factory here."""
import json
from collections.abc import Callable
from dataclasses import dataclass

from . import config
from .models import Brief
from .ports import Contact, Credits, Listing, Page, Sources


class SourceNotConnected(RuntimeError):
    pass


class SampleSource:
    """Ten fictional agencies on reserved .example domains, in twelve listings."""

    def __init__(self, path=None):
        self.data = json.loads((path or config.PACKAGE / "sample" / "agencies.json").read_text())

    @property
    def as_of(self) -> str:
        return self.data["as_of"]  # fixed, so the sample signals never go stale

    def search(self, brief: Brief) -> list[Listing]:
        return [Listing(**item) for item in self.data["listings"]]

    def pages(self, domain: str, limit: int) -> list[Page]:
        return [Page(**page) for page in self.data["agencies"][domain]["pages"][:limit]]

    def contact(self, domain: str) -> Contact | None:
        found = self.data["agencies"][domain].get("contact")
        return Contact(**found, source="Sample contact provider") if found else None

    def expected(self) -> dict[str, dict]:
        return {domain: item["expected"] for domain, item in self.data["agencies"].items()}


def _sample(credits: Credits) -> Sources:
    source = SampleSource()
    return Sources(listings=source, pages=source, contacts=source, as_of=source.as_of)


@dataclass(frozen=True)
class SourceOption:
    label: str
    factory: Callable[[Credits], Sources] | None  # None until the provider is connected


SOURCES = {
    "sample": SourceOption("Sample agencies (fictional)", _sample),
    "apollo": SourceOption("Apollo (not connected yet)", None),
}


def get_sources(name: str, credits: Credits) -> Sources:
    """A paid source must give an estimate and reserve credits before each paid request."""
    option = SOURCES.get(name)
    if option is None:
        raise SourceNotConnected(f"There is no source called {name!r}.")
    if option.factory is None:
        raise SourceNotConnected(f"{name.capitalize()} is not connected yet. Review the sample pilot first.")
    return option.factory(credits)
