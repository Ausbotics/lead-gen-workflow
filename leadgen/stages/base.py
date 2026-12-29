"""What every stage has in common. The worker only knows about Stage.run()."""
from abc import ABC, abstractmethod
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from dataclasses import dataclass
from typing import Any

from ..models import Brief
from ..rules import AgentRules
from ..store import Store
from ..subagent import InvalidAnswer


class BudgetReached(RuntimeError):
    pass


@dataclass(frozen=True)
class RunContext:
    id: str
    as_of: str
    brief: Brief
    rules: AgentRules

    @property
    def facts(self) -> dict:
        b = self.brief
        return {"country": b.country, "sector": b.sector, "team_size": [b.size_min, b.size_max],
                "signal_focus": b.signal_focus}


class Stage(ABC):
    name: str

    def __init__(self, store: Store):
        self.store = store

    @abstractmethod
    def run(self, run: RunContext) -> None:
        """Do whatever this stage has left to do for the run. Safe to call again after a crash."""

    def budget_left(self, run: RunContext) -> float:
        left = run.brief.max_usd - self.store.runs.cost(run.id)
        if left <= 0:
            raise BudgetReached(f"The run reached its research budget of ${run.brief.max_usd:.2f}.")
        return left


class PerLeadStage(Stage):
    """Handles several leads at once. Subclasses say what to prepare, ask and save for one lead.

    prepare() and save() run on the worker's thread and may use the store. work() runs beside
    others and must not. Each lead's result and its done mark are saved in one transaction.
    """

    clears_score_on_failure = True

    def __init__(self, store: Store, parallel: int):
        super().__init__(store)
        self.parallel = parallel

    @abstractmethod
    def prepare(self, run: RunContext, lead: dict) -> Any | None:
        """Everything work() needs, or None if this lead should not enter the stage."""

    @abstractmethod
    def work(self, run: RunContext, job: Any, budget_usd: float) -> tuple[Any, float]:
        """Return the result and its cost."""

    @abstractmethod
    def save(self, run: RunContext, lead: dict, job: Any, result: Any) -> str:
        """Store the result and return one line saying what was done."""

    @abstractmethod
    def describe(self, lead: dict) -> str:
        """One line saying what the subagent is doing with this lead."""

    def run(self, run: RunContext) -> None:
        queue = [(lead, job) for lead in self.store.runs.pending(run.id, self.name)
                 if (job := self.prepare(run, lead)) is not None]
        active, stop = {}, None
        with ThreadPoolExecutor(self.parallel) as pool:
            while active or (queue and not stop):
                while queue and not stop and len(active) < self.parallel:
                    try:
                        budget = self.budget_left(run)
                    except BudgetReached as exc:
                        stop = exc
                        break
                    lead, job = queue.pop(0)
                    self.store.activity.add(run.id, self.name, "started", self.describe(lead), lead["id"])
                    active[pool.submit(self.work, run, job, budget)] = lead, job
                if not active:
                    break
                for future in wait(active, return_when=FIRST_COMPLETED).done:
                    lead, job = active.pop(future)
                    try:
                        result, cost = future.result()
                    except InvalidAnswer as exc:
                        self._record_failure(run, lead, exc)
                    except Exception as exc:
                        stop = stop or exc  # let the calls already in progress finish and save
                    else:
                        self._record(run, lead, job, result, cost)
        if stop:
            raise stop

    def _record(self, run, lead, job, result, cost):
        with self.store.transaction():
            self.store.runs.add_cost(run.id, cost)
            summary = "A newer run took this lead over"
            if self.store.leads.owned_by(lead["id"], run.id):
                summary = self.save(run, lead, job, result)
            self.store.runs.finish(run.id, self.name, lead["id"])
            self.store.activity.add(run.id, self.name, "finished", summary, lead["id"],
                                    self.store.leads.get(lead["id"])["status"])

    def _record_failure(self, run, lead, exc: InvalidAnswer):
        with self.store.transaction():
            self.store.runs.add_cost(run.id, exc.cost)
            self.store.runs.finish(run.id, self.name, lead["id"], error=str(exc))
            if self.store.leads.owned_by(lead["id"], run.id):
                self.store.leads.send_to_review(lead["id"], str(exc), self.clears_score_on_failure)
            self.store.activity.add(run.id, self.name, "failed", "The answer failed its checks, so a person should look",
                                    lead["id"], "review")
