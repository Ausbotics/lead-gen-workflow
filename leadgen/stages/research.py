"""Stage 2: read each agency's pages and save claims that can be traced to a source."""
import re
from dataclasses import dataclass
from typing import Literal

from pydantic import Field

from ..models import Strict, country_code
from ..ports import Contact, ContactSource, LanguageModel, Page, PageSource
from ..rules import SIGNAL_KINDS, ResearchRules
from ..store import Store
from ..subagent import Subagent
from ..text import numbers, plain
from .base import PerLeadStage, RunContext


class Claim(Strict):
    kind: Literal["team_size", "location", "sector", "founder", "signal"]
    value: str = Field(description="team_size: a whole number. location: 2-letter country code of the head office. "
                       f"sector: short description. founder: full name. signal: one of {', '.join(SIGNAL_KINDS)}.")
    claim: str = Field(max_length=300, description="The claim in one plain sentence.")
    url: str
    excerpt: str = Field(min_length=10, max_length=400, description="Copied word for word from the page.")


class ResearchAnswer(Strict):
    claims: list[Claim] = Field(max_length=20)


AGENT = Subagent("research", ("checking-sources",), ResearchAnswer)


def _check_team_size(claim: Claim):
    if not (claim.value.isascii() and claim.value.isdigit()) or claim.value not in numbers(claim.excerpt):
        raise ValueError("must be a whole number that appears in its excerpt")


def _check_location(claim: Claim):
    if not re.fullmatch(r"[A-Z]{2}", country_code(claim.value) or ""):
        raise ValueError("must be a 2-letter country code")


def _check_founder(claim: Claim):
    if plain(claim.value) not in plain(claim.excerpt):
        raise ValueError("needs an excerpt that contains that name")


def _check_signal(claim: Claim):
    if claim.value not in SIGNAL_KINDS:
        raise ValueError(f"must use one of: {', '.join(SIGNAL_KINDS)}")


VALUE_CHECKS = {"team_size": _check_team_size, "location": _check_location, "founder": _check_founder,
                "signal": _check_signal}


def check_claims(pages: list[Page]):
    texts = {p.url: plain(p.text) for p in pages}

    def check(answer: ResearchAnswer):
        for claim in answer.claims:
            try:
                if claim.url not in texts:
                    raise ValueError("cites a url that was not supplied")
                if plain(claim.excerpt) not in texts[claim.url]:
                    raise ValueError(f"has an excerpt that is not word for word on {claim.url}")
                if value_check := VALUE_CHECKS.get(claim.kind):
                    value_check(claim)
            except ValueError as exc:
                raise ValueError(f"The {claim.kind} claim {claim.value!r} {exc}.") from exc
    return check


@dataclass
class Findings:
    pages: list[Page]
    contact: Contact | None
    claims: list[Claim]


class ResearchStage(PerLeadStage):
    name = "research"

    def __init__(self, store: Store, model: LanguageModel, pages: PageSource, contacts: ContactSource,
                 rules: ResearchRules, parallel: int):
        super().__init__(store, parallel)
        self.model, self.pages, self.contacts, self.rules = model, pages, contacts, rules

    def prepare(self, run: RunContext, lead: dict):
        return {"name": lead["name"], "domain": lead["domain"]}

    def work(self, run: RunContext, job: dict, budget_usd: float):
        pages = self.pages.pages(job["domain"], run.brief.max_pages_per_agency)
        contact = self.contacts.contact(job["domain"])
        loaded = [p for p in pages if not p.failure]
        if not loaded:
            return Findings(pages, contact, []), 0.0
        payload = {"agency": job, "signal_kinds": self.rules.signals, "pages": [{"url": p.url, "text": p.text} for p in loaded]}
        answer, cost = AGENT.ask(self.model, payload, check_claims(loaded), budget_usd, self.rules.written)
        claims = [c for c in answer.claims if c.kind != "signal" or c.value in self.rules.signals]
        return Findings(pages, contact, claims), cost

    def describe(self, lead: dict) -> str:
        return f"Reading {lead['domain']}"

    def save(self, run: RunContext, lead: dict, job: dict, result: Findings) -> str:
        dates = {p.url: p.published_on for p in result.pages}
        for page in result.pages:
            if page.failure:
                self.store.evidence.add_failure(run.id, lead["id"], page.url, page.failure)
        for c in result.claims:
            value = country_code(c.value) if c.kind == "location" else c.value
            self.store.evidence.add(run.id, lead["id"], c.kind, value, c.claim, c.url, c.excerpt, dates[c.url])
        self.store.leads.save_contact(lead["id"], result.contact)
        failed = sum(bool(p.failure) for p in result.pages)
        return f"Saved {len(result.claims)} sourced claims" + (f", {failed} page failed to load" if failed else "")
