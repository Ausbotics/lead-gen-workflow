"""The 100-point rule. Plain code, no model: the same evidence always gives the same score.

Each part of the score is one ScoreRule. ScoreCard adds them up and decides where the lead goes.
"""
import re
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Literal, Protocol

from .models import Brief, country_code
from .ports import Contact
from .rules import QualificationRules

DECISION_TITLES = re.compile(r"\b(co-?founder|founder|owner|ceo|chief executive|managing partner)\b", re.I)


@dataclass(frozen=True)
class Condition:
    """One of your own conditions, and Claude's verdict on it from the evidence."""
    text: str
    met: str
    reason: str


@dataclass(frozen=True)
class Case:
    """Everything known about one lead. Evidence items carry id, ref, kind, value and published_on."""
    brief: Brief
    as_of: str
    evidence: list[dict]
    contact: Contact | None
    sector_match: str
    sector_reason: str
    role_confirmed: str
    counted_signals: frozenset[str]
    source_failed: bool = False
    conditions: tuple[Condition, ...] = ()

    def of_kind(self, kind: str) -> list[dict]:
        return [e for e in self.evidence if e["kind"] == kind]


# met: the condition holds. absent: it plainly does not, yet. unsure: a person should look.
# failed: the lead is outside the brief.
State = Literal["met", "absent", "unsure", "failed"]


@dataclass(frozen=True)
class Part:
    points: int
    reason: str
    state: State
    evidence: list[dict] = field(default_factory=list)


class ScoreRule(Protocol):
    key: str
    label: str
    max: int

    def apply(self, case: Case) -> Part: ...


class FitRule:
    key, label, max = "fit", "Confirmed fit", 40

    def apply(self, case: Case) -> Part:
        brief, sizes, places = case.brief, case.of_kind("team_size"), case.of_kind("location")
        facts = [
            self._agree("team size", sizes, lambda e: brief.size_min <= int(e["value"]) <= brief.size_max),
            self._agree("country", places, lambda e: country_code(e["value"]) == brief.country),
            {"yes": ("met", ""), "no": ("failed", case.sector_reason)}.get(
                case.sector_match, ("unsure", case.sector_reason)),
        ]
        states = [state for state, _ in facts]
        problems = " ".join(text for state, text in facts if state != "met")
        if problems or set(states) != {"met"}:
            return Part(0, problems, "failed" if "failed" in states else "unsure", sizes + places)
        return Part(self.max, f"{brief.country}, {brief.size_min}–{brief.size_max} staff, sector confirmed.",
                    "met", sizes + places)

    @staticmethod
    def _agree(label, evidence, matches) -> tuple[State, str]:
        """One fact across every source that states it."""
        good = [matches(e) for e in evidence]
        values = ", ".join(sorted({str(e["value"]) for e in evidence}))
        if not evidence:
            return "unsure", f"{label.capitalize()} is unknown."
        if all(good):
            return "met", ""
        if any(good):
            return "unsure", f"Sources disagree on {label}: {values}."
        return "failed", f"Outside the brief on {label}: {values}."


class SignalRule:
    key, label, max, each = "signals", "Recent signals", 30, 15

    def __init__(self, days: int = 90, minimum: int = 1):
        self.days, self.minimum = days, minimum

    def apply(self, case: Case) -> Part:
        by_kind: dict[str, dict] = {}
        newest_first = sorted(case.of_kind("signal"), key=lambda e: (e["published_on"] or "", e["ref"]), reverse=True)
        for item in newest_first:
            if item["ref"] in case.counted_signals and self._recent(item["published_on"], case.as_of, self.days):
                by_kind.setdefault(item["value"], item)  # two job ads are one hiring signal
        found = list(by_kind.values())[: self.max // self.each]
        if found and len(found) < self.minimum:
            return Part(self.each * len(found), f"Only {len(found)} recent signal. Your rules ask for {self.minimum}.",
                        "unsure" if case.source_failed else "absent", found)
        if found:
            word = "signal" if len(found) == 1 else "signals"
            return Part(self.each * len(found), f"{len(found)} distinct {word} in the {self.days} days "
                        f"to {case.as_of}.", "met", found)
        if case.source_failed:
            return Part(0, "No recent signal found, but a source failed to load.", "unsure")
        return Part(0, f"No recent signal in the last {self.days} days.", "absent")

    @staticmethod
    def _recent(published_on: str | None, as_of: str, days: int) -> bool:
        try:
            published, end = date.fromisoformat(published_on or ""), date.fromisoformat(as_of)
        except ValueError:
            return False  # an undated signal stays unknown, so it cannot count as recent
        return end - timedelta(days=days) <= published <= end


class EmailRule:
    key, label, max = "email", "Verified work email", 20

    def __init__(self, required: bool = True):
        self.required = required

    def apply(self, case: Case) -> Part:
        contact = case.contact
        if contact is None:
            return Part(0, "No contact was found.", "unsure")
        if contact.email and contact.email_status == "verified":
            return Part(self.max, "The contact provider verified the work email.", "met")
        if not self.required:
            return Part(0, "The work email is not verified. Your rules allow that.", "met")
        return Part(0, "The work email is not verified.", "unsure")


class RoleRule:
    key, label, max = "role", "Decision-maker", 10

    def __init__(self, required: bool = True):
        self.required = required

    def apply(self, case: Case) -> Part:
        contact, founders = case.contact, case.of_kind("founder")
        if contact is None:
            return Part(0, "No contact was found.", "unsure", founders)
        named = {e["value"].strip().casefold() for e in founders}
        conflict = named and contact.name.strip().casefold() not in named
        if DECISION_TITLES.search(contact.title) and case.role_confirmed == "yes" and not conflict:
            return Part(self.max, f"{contact.name}, {contact.title}.", "met", founders)
        doubt = f"{contact.name} ({contact.title}) is not confirmed as the founder."
        if not self.required:
            return Part(0, f"{doubt} Your rules allow that.", "met", founders)
        return Part(0, doubt, "unsure", founders)


class ConditionsRule:
    """Your own conditions carry no points: one that is not met rules the lead out, and an unclear one needs you."""
    key, label, max = "conditions", "Your conditions", 0

    def apply(self, case: Case) -> Part:
        for verdict, state in (("no", "failed"), ("unknown", "unsure")):
            if broken := [c for c in case.conditions if c.met == verdict]:
                return Part(0, " ".join(f"{c.text.rstrip('.')}: {c.reason}" for c in broken), state)
        return Part(0, f"Meets {'your condition' if len(case.conditions) == 1 else f'all {len(case.conditions)} conditions'}.", "met")


@dataclass(frozen=True)
class Score:
    status: str
    total: int
    breakdown: list[dict]
    reasons: list[str]


class ScoreCard:
    def __init__(self, rules: list[ScoreRule] | None = None, threshold: int = 85):
        self.rules = rules or [FitRule(), SignalRule(), EmailRule(), RoleRule()]
        self.threshold = threshold

    @classmethod
    def following(cls, rules: QualificationRules) -> "ScoreCard":
        card: list[ScoreRule] = [FitRule(), SignalRule(rules.signal_days, rules.min_signals),
                                 EmailRule(rules.need_verified_email), RoleRule(rules.need_decision_maker)]
        return cls(card + ([ConditionsRule()] if rules.conditions else []), rules.threshold)

    def score(self, case: Case) -> Score:
        parts = [(rule, rule.apply(case)) for rule in self.rules]
        total = sum(part.points for _, part in parts)
        status, decisive = self._route([part for _, part in parts], total)
        return Score(status, total,
                     [{"key": rule.key, "label": rule.label, "points": part.points, "max": rule.max,
                       "reason": part.reason, "evidence_ids": [e["id"] for e in part.evidence]}
                      for rule, part in parts],
                     list(dict.fromkeys(part.reason for part in decisive)))

    def _route(self, parts: list[Part], total: int) -> tuple[str, list[Part]]:
        """The threshold is not enough on its own: a draft also needs every condition met."""
        for state, status in (("failed", "not_fit"), ("unsure", "review"), ("absent", "low_score")):
            if decisive := [p for p in parts if p.state == state]:
                return status, decisive
        if total >= self.threshold:
            return "qualified", []
        return "low_score", [Part(0, f"Scored {total}. Your rules ask for {self.threshold}.", "absent")]
