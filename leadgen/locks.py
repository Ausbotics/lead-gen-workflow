"""Locks held by the operating system, so they are released even if the worker is killed."""
import fcntl
from contextlib import contextmanager

from . import config


class AlreadyRunning(RuntimeError):
    pass


@contextmanager
def run_lock(run_id: str):
    folder = config.data_dir() / "locks"
    folder.mkdir(exist_ok=True)
    with open(folder / f"{run_id}.lock", "w") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise AlreadyRunning(f"Run {run_id} is already in progress.") from exc
        yield


def is_active(run_id: str) -> bool:
    try:
        with run_lock(run_id):
            return False
    except AlreadyRunning:
        return True


@contextmanager
def sheet_lock():
    """Waits its turn, so two syncs cannot add the same row twice."""
    with open(config.data_dir() / "sheets.lock", "w") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield
