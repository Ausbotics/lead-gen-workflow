"""Composition root: the one place that picks concrete classes and joins them together."""
import os
import secrets
from datetime import date

from . import config
from .claude_cli import ClaudeCli
from .credits import ApprovalStage, CreditGate
from .models import Brief
from .ports import LanguageModel
from .scoring import ScoreCard
from .sheets import GoogleSheet, SheetSync
from .sources import get_sources
from .stages import (
    DiscoveryStage,
    DraftingStage,
    EmailComposer,
    QualificationStage,
    ResearchStage,
    RunContext,
    Stage,
)
from .store import Store
from .worker import Worker


def create_run(store: Store, brief: Brief, trigger: str) -> str:
    run_id = f"R-{date.today():%Y%m%d}-{secrets.token_hex(3)}"
    sources = get_sources(brief.source, CreditGate(run_id, Store))  # refuses a source that is not connected
    store.runs.create(run_id, brief, sources.as_of or date.today().isoformat(), trigger, store.rules.current())
    return run_id


def build_stages(store: Store, run: RunContext, model: LanguageModel) -> list[Stage]:
    sources, parallel = get_sources(run.brief.source, CreditGate(run.id, Store)), config.parallel()
    return [
        ApprovalStage(store, sources.estimate),
        DiscoveryStage(store, model, sources.listings, run.rules.discovery),
        ResearchStage(store, model, sources.pages, sources.contacts, run.rules.research, parallel),
        QualificationStage(store, model, ScoreCard.following(run.rules.qualification), run.rules.qualification, parallel),
        DraftingStage(store, model, EmailComposer(run.rules.drafting.offer, run.rules.drafting.sender), run.rules.drafting, parallel),
    ]


def build_worker(store: Store, model: LanguageModel | None = None) -> Worker:
    chosen = model or ClaudeCli(config.model(), os.environ.get("LEADGEN_CLAUDE_BIN", "claude"))
    sync = build_sync(store)
    return Worker(store, lambda run: build_stages(store, run, chosen), sync.sync if sync else lambda: None)


def build_sync(store: Store) -> SheetSync | None:
    """None until a Sheet and its credentials are named."""
    sheet_id, credentials = config.sheet_id(), config.sheet_credentials()
    if not (sheet_id and credentials):
        return None
    return SheetSync(store, lambda: GoogleSheet(sheet_id, credentials))
