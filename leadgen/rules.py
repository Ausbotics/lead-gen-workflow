"""The rules you set for each agent. Settings are enforced in Python; written rules go to Claude with the task.

A run keeps a copy of the rules it started with, so changing them never alters a search in progress.
"""
from typing import Annotated, Literal, get_args

from pydantic import BeforeValidator, Field

from . import config
from .models import Strict

SignalKind = Literal["hiring", "expansion", "new_service", "client_win", "leadership_change", "tooling_change"]
SIGNAL_KINDS: tuple[str, ...] = get_args(SignalKind)


def _lines(value):
    """A text box holds one entry per line."""
    if isinstance(value, str):
        value = value.splitlines()
    return [" ".join(x.split()) if isinstance(x, str) else x for x in value if not isinstance(x, str) or x.strip()]


Lines = Annotated[list[Annotated[str, Field(max_length=200)]], BeforeValidator(_lines), Field(max_length=20)]


class DiscoveryRules(Strict):
    exclude: Lines = []
    drop_unlikely: bool = False
    written: Lines = []


class ResearchRules(Strict):
    signals: list[SignalKind] = Field(list(SIGNAL_KINDS), min_length=1)
    written: Lines = []


class QualificationRules(Strict):
    conditions: Lines = []
    threshold: int = Field(85, ge=1, le=100)
    signal_days: int = Field(90, ge=1, le=730)
    min_signals: int = Field(1, ge=1, le=2)
    need_verified_email: bool = True
    need_decision_maker: bool = True


class DraftingRules(Strict):
    sender: str = Field(default_factory=config.sender, min_length=1, max_length=80)
    offer: str = Field(default_factory=config.offer, min_length=10, max_length=300)
    max_words: int = Field(80, ge=20, le=120)
    avoid: Lines = []
    written: Lines = []


class AgentRules(Strict):
    discovery: DiscoveryRules = Field(default_factory=DiscoveryRules)
    research: ResearchRules = Field(default_factory=ResearchRules)
    qualification: QualificationRules = Field(default_factory=QualificationRules)
    drafting: DraftingRules = Field(default_factory=DraftingRules)
