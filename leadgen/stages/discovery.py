"""Stage 1: find agencies, judge relevance, merge duplicates by canonical domain."""
import logging
from typing import Literal

from pydantic import Field

from ..db import canonical_domain
from ..models import Strict
from ..ports import LanguageModel, Listing, ListingSource
from ..rules import DiscoveryRules
from ..store import Store
from ..subagent import InvalidAnswer, Subagent, require_exactly_once
from ..text import mentions
from .base import RunContext, Stage

log = logging.getLogger("leadgen")


class Relevance(Strict):
    listing_id: str
    relevance: Literal["likely", "unclear", "unlikely"]
    reason: str = Field(max_length=300)


class DiscoveryAnswer(Strict):
    listings: list[Relevance]


AGENT = Subagent("discovery", ("checking-sources", "merging-duplicates"), DiscoveryAnswer)
ORDER = {"likely": 0, "unclear": 1, "unlikely": 2}


class DiscoveryStage(Stage):
    name = "discovery"

    def __init__(self, store: Store, model: LanguageModel, source: ListingSource, rules: DiscoveryRules):
        super().__init__(store)
        self.model, self.source, self.rules = model, source, rules

    def run(self, run: RunContext) -> None:
        if self.store.runs.finished(run.id, self.name, "all"):
            return
        found = self._usable(self.source.search(run.brief))
        listings = [pair for pair in found if not self._excluded(pair[1])]
        self.store.activity.add(run.id, self.name, "started", f"Comparing {len(listings)} directory listings with the brief")
        verdicts = self._judge(run, [item for _, item in listings]) if listings else {}

        merged: dict[str, list[Listing]] = {}
        for domain, item in sorted(listings, key=lambda pair: ORDER[verdicts[pair[1].id].relevance]):
            merged.setdefault(domain, []).append(item)
        if self.rules.drop_unlikely:  # the best listing for a domain comes first, so it decides
            merged = {d: items for d, items in merged.items() if verdicts[items[0].id].relevance != "unlikely"}

        with self.store.transaction():
            for domain, items in list(merged.items())[: run.brief.target_count]:
                verdict = verdicts[items[0].id]
                lead_id = self.store.leads.save_listing(run.id, domain, items, verdict.relevance, verdict.reason)
                for item in items:
                    self.store.evidence.add_listing(run.id, lead_id, item)
                self.store.activity.add(run.id, self.name, "found", f"Found {items[0].name}", lead_id)
            self.store.runs.finish(run.id, self.name, "all")
            kept = min(len(merged), run.brief.target_count)
            left_out = f", {len(found) - len(listings)} left out by your word list" if len(found) > len(listings) else ""
            self.store.activity.add(run.id, self.name, "finished", f"Kept {kept} agencies from {len(found)} listings{left_out}")

    def _excluded(self, item: Listing) -> bool:
        return bool(mentions(self.rules.exclude, f"{item.name} {item.website} {item.description}"))

    @staticmethod
    def _usable(listings: list[Listing]) -> list[tuple[str, Listing]]:
        usable = []
        for item in listings:
            try:
                usable.append((canonical_domain(item.website), item))
            except ValueError:
                log.warning("Skipped listing %s: no usable website", item.id)
        return usable

    def _judge(self, run: RunContext, listings: list[Listing]) -> dict[str, Relevance]:
        payload = {"brief": run.facts, "listings": [
            {"listing_id": x.id, "name": x.name, "website": x.website, "city": x.city, "country": x.country,
             "employees": x.employees, "description": x.description} for x in listings]}
        wanted = {x.id for x in listings}
        try:
            answer, cost = AGENT.ask(
                self.model, payload,
                lambda a: require_exactly_once("listing_id", [r.listing_id for r in a.listings], wanted),
                self.budget_left(run), self.rules.written)
        except InvalidAnswer as exc:
            self.store.runs.add_cost(run.id, exc.cost)
            raise
        self.store.runs.add_cost(run.id, cost)
        return {r.listing_id: r for r in answer.listings}
