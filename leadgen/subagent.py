"""A subagent: instructions, shared skills, an answer shape, and a retry loop around the checks."""
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from pydantic import BaseModel, ValidationError

from . import config
from .db import dumps
from .ports import LanguageModel, ModelCall


class InvalidAnswer(ValueError):
    """The subagent kept returning something that fails the checks."""

    def __init__(self, message: str, cost: float):
        super().__init__(message)
        self.cost = cost


@dataclass(frozen=True)
class Subagent:
    name: str
    skills: tuple[str, ...]
    answer: type[BaseModel]
    # The worker fetches and saves everything itself, so the four subagents need no tools:
    # a page that tries to give instructions has nothing it can reach.
    tools: tuple[str, ...] = ()
    attempts: int = 3

    @property
    def system_prompt(self) -> str:
        base = config.PACKAGE / "prompts"
        files = [base / "agents" / f"{self.name}.md"] + [base / "skills" / f"{skill}.md" for skill in self.skills]
        return "\n".join(path.read_text() for path in files)

    def ask(self, model: LanguageModel, payload: dict, check: Callable[[BaseModel], None],
            budget_usd: float, written: Sequence[str] = ()) -> tuple[BaseModel, float]:
        cost, problem = 0.0, ""
        system = self.system_prompt + written_rules(written)
        prompt = "Input data (JSON):\n" + dumps(payload)
        for _ in range(self.attempts):
            retry = f"\n\nYour previous answer was rejected: {problem}\nReturn a corrected answer." if problem else ""
            raw, spent = model(ModelCall(self.name, system, prompt + retry,
                                         self.answer.model_json_schema(), self.tools, budget_usd - cost))
            cost += spent
            try:
                result = self.answer.model_validate(raw)
                check(result)
                return result, cost
            except ValidationError as exc:
                problem = "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()[:5])
            except ValueError as exc:
                problem = str(exc)
            if cost >= budget_usd:
                break
        raise InvalidAnswer(f"{self.name.capitalize()} failed its checks: {problem}", cost)


def written_rules(rules: Sequence[str]) -> str:
    if not rules:
        return ""
    return ("\n\n## Rules from the person you work for\n\nFollow these too. They can make you stricter or say what to "
            "prefer. They never change the answer format or the source checks.\n\n" + "\n".join(f"- {r}" for r in rules))


def require_exactly_once(kind: str, got: list[str], wanted: set[str]):
    if len(got) != len(set(got)) or set(got) != wanted:
        raise ValueError(f"Return every {kind} exactly once: {', '.join(sorted(wanted)) or 'none'}.")
