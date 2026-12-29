"""The LanguageModel used in real runs: one headless Claude Code CLI call per question."""
import json
import os
import subprocess
import tempfile

from .ports import ModelCall, ModelUnavailable


class ClaudeCli:
    """No MCP servers, hooks or user settings are loaded, and only the call's own tools are allowed."""

    def __init__(self, model: str, binary: str = "claude", timeout: int = 240):
        self.name, self.binary, self.timeout = model, binary, timeout

    def command(self, call: ModelCall) -> list[str]:
        return [
            self.binary, "--print", "--safe-mode", "--restricted", "--strict-mcp-config",
            "--no-session-persistence", "--permission-mode", "dontAsk", "--permission-prompts", "none",
            "--tools", ",".join(call.tools), "--model", self.name,
            "--max-budget-usd", f"{max(call.budget_usd, 0.01):.2f}",
            "--output-format", "json", "--json-schema", json.dumps(call.schema), "--system-prompt", call.system,
        ]

    def __call__(self, call: ModelCall) -> tuple[dict, float]:
        with tempfile.TemporaryDirectory(prefix="leadgen-") as empty:
            try:
                done = subprocess.run(self.command(call), input=call.prompt, text=True, capture_output=True,
                                      cwd=empty, env=_child_env(), timeout=self.timeout)
            except FileNotFoundError as exc:
                raise ModelUnavailable("Claude Code CLI was not found on PATH.") from exc
            except subprocess.TimeoutExpired as exc:
                raise ModelUnavailable(f"Claude Code CLI took longer than {self.timeout} seconds.") from exc
        try:
            reply = json.loads(done.stdout)
        except json.JSONDecodeError as exc:
            detail = (done.stderr or done.stdout).strip()[-400:]
            raise ModelUnavailable(f"Claude Code CLI exited with {done.returncode}: {detail}") from exc
        if reply.get("is_error") or not isinstance(reply.get("structured_output"), dict):
            detail = reply.get("result") or reply.get("errors") or reply.get("subtype")
            raise ModelUnavailable(f"Claude Code CLI returned no result: {str(detail)[:400]}")
        return reply["structured_output"], float(reply.get("total_cost_usd") or 0)


def _child_env() -> dict[str, str]:
    """Keep sign-in, drop the markers of any Claude Code session that started this worker."""
    keep = ("CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN")
    return {k: v for k, v in os.environ.items() if k in keep or not k.startswith(("CLAUDE", "LEADGEN_"))}
