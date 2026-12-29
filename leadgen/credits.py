"""Paid provider credits. Nothing is spent until a person approves an exact limit for that run.

Paid sources are handed a CreditGate and must call reserve() before every paid request.
"""
from collections.abc import Callable
from contextlib import closing

from .ports import ApprovalNeeded, CreditEstimate
from .stages.base import RunContext, Stage
from .store import Store


class CreditGate:
    """Counts credits before the request is made, so the approved limit cannot be passed.

    Sources run on several threads, so each reservation uses its own connection and transaction.
    A request that fails still counts: the provider may have charged for it.
    """

    def __init__(self, run_id: str, open_store: Callable[[], Store]):
        self.run_id, self.open_store = run_id, open_store

    def reserve(self, credits: int, reason: str) -> None:
        if credits < 1:
            raise ValueError("Reserve at least one credit.")
        with closing(self.open_store()) as store, store.transaction():
            used = store.credits.of(self.run_id)
            if used["spent"] + credits > used["approved"]:
                raise ApprovalNeeded(used["spent"] + credits, reason)
            store.credits.add_spent(self.run_id, credits)


class ApprovalStage(Stage):
    """Runs first. Stops the run and asks if its sources may cost more than has been approved."""

    name = "approval"

    def __init__(self, store: Store, estimate: Callable[..., CreditEstimate]):
        super().__init__(store)
        self.estimate = estimate

    def run(self, run: RunContext) -> None:
        needed = self.estimate(run.brief)
        if needed.credits > self.store.credits.of(run.id)["approved"]:
            raise ApprovalNeeded(needed.credits, needed.reason)
