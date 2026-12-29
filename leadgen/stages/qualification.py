"""Stage 3: the subagent judges sector, role and signals; ScoreCard turns that into a score."""
import hashlib
from dataclasses import dataclass
from typing import Literal

from pydantic import Field

from ..db import dumps
from ..models import Strict
from ..ports import Contact, LanguageModel
from ..rules import QualificationRules
from ..scoring import Case, Condition, ScoreCard
from ..store import Store
from ..subagent import Subagent, require_exactly_once
from .base import PerLeadStage, RunContext

Verdict = Literal["yes", "no", "unknown"]


class SignalCheck(Strict):
    evidence_ref: str
    counts: bool
    reason: str = Field(max_length=300)


class ConditionCheck(Strict):
    condition_ref: str
    met: Verdict
    reason: str = Field(max_length=300)


class Assessment(Strict):
    sector_match: Verdict
    sector_reason: str = Field(max_length=300)
    role_confirmed: Verdict
    role_reason: str = Field(max_length=300)
    signals: list[SignalCheck]
    conditions: list[ConditionCheck] = []


AGENT = Subagent("qualification", ("checking-sources",), Assessment)


@dataclass
class Job:
    evidence: list[dict]
    contact: Contact | None
    payload: dict
    key: str
    known: Assessment | None


class QualificationStage(PerLeadStage):
    name = "qualification"

    def __init__(self, store: Store, model: LanguageModel, card: ScoreCard, rules: QualificationRules,
                 parallel: int):
        super().__init__(store, parallel)
        self.model, self.card = model, card
        self.conditions = {f"C{i}": text for i, text in enumerate(rules.conditions, 1)}

    def prepare(self, run: RunContext, lead: dict) -> Job:
        evidence, contact = self.store.evidence.of(run.id, lead["id"]), self.store.leads.contact(lead)
        payload = {"brief": run.facts, "agency": {"name": lead["name"], "domain": lead["domain"]},
                   "contact": {"name": contact.name, "title": contact.title} if contact else None,
                   "evidence": [{k: e[k] for k in ("ref", "kind", "value", "claim", "url", "excerpt")}
                                for e in evidence],
                   "conditions": [{"ref": ref, "text": text} for ref, text in self.conditions.items()]}
        key = hashlib.sha256(dumps([self.model.name, AGENT.system_prompt, payload]).encode()).hexdigest()
        known = self.store.assessments.get(key)
        return Job(evidence, contact, payload, key, Assessment.model_validate_json(known) if known else None)

    def work(self, run: RunContext, job: Job, budget_usd: float):
        if job.known:
            return job.known, 0.0
        wanted = {e["ref"] for e in job.evidence if e["kind"] == "signal"}

        def check(answer: Assessment):
            require_exactly_once("signal ref", [s.evidence_ref for s in answer.signals], wanted)
            require_exactly_once("condition ref", [c.condition_ref for c in answer.conditions], set(self.conditions))
        return AGENT.ask(self.model, job.payload, check, budget_usd)

    def describe(self, lead: dict) -> str:
        return "Checking sector, founder and signals"

    def save(self, run: RunContext, lead: dict, job: Job, result: Assessment) -> str:
        # The first judgement of a set of evidence is kept, so the same evidence keeps its score.
        self.store.assessments.keep(job.key, result.model_dump_json())
        score = self.card.score(Case(
            run.brief, run.as_of, job.evidence, job.contact, result.sector_match, result.sector_reason,
            result.role_confirmed, frozenset(s.evidence_ref for s in result.signals if s.counts),
            bool(self.store.evidence.failures(run.id, lead["id"])),
            tuple(Condition(self.conditions[c.condition_ref], c.met, c.reason) for c in result.conditions)))
        self.store.leads.save_score(lead["id"], score)
        if score.status != "qualified":
            self.store.drafts.drop_unedited(lead["id"])
        return f"Scored {score.total} of 100"
