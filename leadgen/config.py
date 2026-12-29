"""Settings, read from the environment each time so tests and launchd can override them."""
import os
from pathlib import Path

PACKAGE = Path(__file__).resolve().parent
ROOT = PACKAGE.parent


def data_dir() -> Path:
    path = Path(os.environ.get("LEADGEN_DATA", ROOT / "data"))
    path.mkdir(parents=True, exist_ok=True)
    return path


def model() -> str:
    return os.environ.get("LEADGEN_MODEL", "sonnet")


def parallel() -> int:
    return max(1, int(os.environ.get("LEADGEN_PARALLEL", "4")))


def offer() -> str:
    """The one sentence about you. Written by you, never by the model."""
    return os.environ.get(
        "LEADGEN_OFFER",
        "I help agencies automate manual work such as client reporting and project handoffs.",
    )


def sender() -> str:
    return os.environ.get("LEADGEN_SENDER", "[Your name]")


def sheet_id() -> str | None:
    return os.environ.get("LEADGEN_SHEET_ID") or None


def sheet_credentials() -> str | None:
    return os.environ.get("LEADGEN_GOOGLE_CREDENTIALS") or None
