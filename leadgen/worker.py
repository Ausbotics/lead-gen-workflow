"""Runs the stages in order. Python decides what happens next; each stage asks Claude one thing at a time.

Every result is saved in the same transaction as its done mark, so a run that is killed at any
point continues from the first task that is not marked done.
"""
import logging
from collections.abc import Callable, Sequence

from .locks import run_lock
from .models import Brief
from .ports import ApprovalNeeded
from .rules import AgentRules
from .stages.base import BudgetReached, RunContext, Stage
from .store import Store

log = logging.getLogger("leadgen")


class Worker:
    def __init__(self, store: Store, stages_for: Callable[[RunContext], Sequence[Stage]],
                 on_complete: Callable[[], object] = lambda: None):
        self.store, self.stages_for, self.on_complete = store, stages_for, on_complete

    def execute(self, run_id: str) -> str:
        with run_lock(run_id):
            record = self.store.runs.get(run_id)
            if record is None:
                raise KeyError(f"No run called {run_id}.")
            if record["status"] in ("complete", "declined"):
                return record["status"]
            status, error = "stopped", "The worker was interrupted."
            self.store.runs.set_status(run_id, "running")
            try:
                run = RunContext(run_id, record["as_of"], Brief.model_validate_json(record["brief"]),
                                 AgentRules.model_validate_json(record["rules"]))
                for stage in self.stages_for(run):
                    stage.run(run)
                status, error = "complete", None
            except ApprovalNeeded as exc:
                self.store.credits.request(run_id, exc.credits, exc.reason)
                status, error = "needs_approval", None
            except BudgetReached as exc:
                status, error = "budget_reached", str(exc)
            except Exception as exc:
                log.exception("Run %s stopped", run_id)
                error = str(exc)
            finally:
                self.store.runs.set_status(run_id, status, error)
            if status == "complete":
                self.on_complete()
            return status
