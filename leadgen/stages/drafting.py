"""Stage 4: one supported observation and one question. Only qualified records get here."""
import json
import re
from dataclasses import dataclass

from pydantic import Field

from ..models import Strict
from ..ports import LanguageModel
from ..rules import DraftingRules
from ..store import Store
from ..subagent import Subagent
from ..text import mentions, numbers
from .base import PerLeadStage, RunContext


class DraftAnswer(Strict):
    evidence_ref: str
    subject: str = Field(min_length=5, max_length=80)
    observation: str = Field(min_length=20, max_length=300)
    question: str = Field(min_length=15, max_length=300)


AGENT = Subagent("drafting", ("checking-sources", "formatting-drafts"), DraftAnswer)


def check_draft(agency: str, signals: list[dict], rules: DraftingRules | None = None):
    by_ref, rules = {e["ref"]: e for e in signals}, rules or DraftingRules()

    def check(answer: DraftAnswer):
        if answer.evidence_ref not in by_ref:
            raise ValueError(f"evidence_ref must be one of: {', '.join(by_ref)}.")
        written = " ".join((answer.subject, answer.observation, answer.question))
        if written.count("?") != 1 or not answer.question.strip().endswith("?"):
            raise ValueError("Use exactly one question mark, at the end of the question.")
        if re.search(r"https?://|www\.|@|\[|\]|!", written):
            raise ValueError("Leave out links, email addresses, placeholders and exclamation marks.")
        extra = numbers(written) - numbers(by_ref[answer.evidence_ref]["excerpt"]) - numbers(agency)
        if extra:
            raise ValueError(f"These numbers are not in the evidence: {', '.join(sorted(extra))}.")
        if banned := mentions(rules.avoid, written):
            raise ValueError(f"Do not use: {', '.join(banned)}.")
        if (words := len(f"{answer.observation} {answer.question}".split())) > rules.max_words:
            raise ValueError(f"The observation and question have {words} words. Use at most {rules.max_words} together.")
    return check


@dataclass(frozen=True)
class EmailComposer:
    """Puts the email together. The offer and sign-off are your words, never the model's."""
    offer: str
    sender: str

    def compose(self, founder: str | None, answer: DraftAnswer) -> str:
        first = (founder or "there").split()[0]
        return (f"Hi {first},\n\n{answer.observation.strip()} {answer.question.strip()}\n\n"
                f"{self.offer}\n\nBest,\n{self.sender}")


class DraftingStage(PerLeadStage):
    name = "drafting"
    clears_score_on_failure = False

    def __init__(self, store: Store, model: LanguageModel, composer: EmailComposer, rules: DraftingRules,
                 parallel: int):
        super().__init__(store, parallel)
        self.model, self.composer, self.rules = model, composer, rules

    def prepare(self, run: RunContext, lead: dict):
        if lead["status"] != "qualified":
            return None
        ids = next(p["evidence_ids"] for p in json.loads(lead["breakdown"]) if p["key"] == "signals")
        signals = [e for e in self.store.evidence.of(run.id, lead["id"]) if e["id"] in ids]
        return {"agency": lead["name"], "founder": lead["contact_name"], "signals": signals}

    def work(self, run: RunContext, job: dict, budget_usd: float):
        payload = {"signal_focus": run.brief.signal_focus, "agency": job["agency"], "founder": job["founder"],
                   "offer": self.composer.offer, "max_words": self.rules.max_words, "words_to_avoid": self.rules.avoid,
                   "signals": [{k: e[k] for k in ("ref", "value", "claim", "excerpt", "published_on")}
                               for e in job["signals"]]}
        return AGENT.ask(self.model, payload, check_draft(job["agency"], job["signals"], self.rules),
                         budget_usd, self.rules.written)

    def describe(self, lead: dict) -> str:
        return f"Writing to {lead['contact_name']}"

    def save(self, run: RunContext, lead: dict, job: dict, result: DraftAnswer) -> str:
        evidence_id = next(e["id"] for e in job["signals"] if e["ref"] == result.evidence_ref)
        self.store.drafts.save_generated(lead["id"], run.id, evidence_id, result.observation, result.subject.strip(),
                                         self.composer.compose(job["founder"], result))
        return "Draft ready for you to review"
