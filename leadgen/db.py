"""SQLite records. One lead per canonical domain, enforced by the database."""
import hashlib
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs(
  id TEXT PRIMARY KEY, brief TEXT NOT NULL, as_of TEXT NOT NULL, trigger TEXT NOT NULL,
  status TEXT NOT NULL, error TEXT, cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, rules TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS leads(
  id TEXT PRIMARY KEY, domain TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  city TEXT, country TEXT, employees INTEGER,
  contact_name TEXT, contact_title TEXT, contact_email TEXT, email_status TEXT, contact_source TEXT,
  latest_run_id TEXT NOT NULL REFERENCES runs(id),
  status TEXT NOT NULL DEFAULT 'in_progress', score INTEGER,
  breakdown TEXT NOT NULL DEFAULT '[]', reasons TEXT NOT NULL DEFAULT '[]',
  score_check TEXT, score_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS run_leads(
  run_id TEXT NOT NULL REFERENCES runs(id), lead_id TEXT NOT NULL REFERENCES leads(id),
  relevance TEXT NOT NULL, relevance_reason TEXT NOT NULL, PRIMARY KEY(run_id, lead_id));
CREATE TABLE IF NOT EXISTS evidence(
  id INTEGER PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), lead_id TEXT NOT NULL REFERENCES leads(id),
  kind TEXT NOT NULL, value TEXT NOT NULL, claim TEXT NOT NULL, url TEXT NOT NULL,
  excerpt TEXT NOT NULL, published_on TEXT, UNIQUE(run_id, lead_id, kind, url, excerpt));
CREATE TABLE IF NOT EXISTS source_failures(
  run_id TEXT NOT NULL REFERENCES runs(id), lead_id TEXT NOT NULL REFERENCES leads(id),
  url TEXT NOT NULL, error TEXT NOT NULL, PRIMARY KEY(run_id, lead_id, url));
CREATE TABLE IF NOT EXISTS tasks(
  run_id TEXT NOT NULL REFERENCES runs(id), stage TEXT NOT NULL, key TEXT NOT NULL,
  status TEXT NOT NULL, error TEXT, PRIMARY KEY(run_id, stage, key));
CREATE TABLE IF NOT EXISTS agent_rules(id INTEGER PRIMARY KEY CHECK(id=1), rules TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS agent_names(agent TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS activity(
  id INTEGER PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), agent TEXT NOT NULL,
  lead_id TEXT REFERENCES leads(id), state TEXT NOT NULL, detail TEXT NOT NULL, outcome TEXT, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS activity_by_run ON activity(run_id, id);
CREATE TABLE IF NOT EXISTS credits(
  run_id TEXT PRIMARY KEY REFERENCES runs(id), approved INTEGER NOT NULL DEFAULT 0,
  spent INTEGER NOT NULL DEFAULT 0, requested INTEGER, reason TEXT, approved_at TEXT, CHECK(spent <= approved));
CREATE TABLE IF NOT EXISTS assessments(input_hash TEXT PRIMARY KEY, output TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS drafts(
  lead_id TEXT PRIMARY KEY REFERENCES leads(id), run_id TEXT NOT NULL REFERENCES runs(id),
  evidence_id INTEGER NOT NULL REFERENCES evidence(id), observation TEXT NOT NULL,
  subject TEXT NOT NULL, body TEXT NOT NULL, edited INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sheet_sync(
  lead_id TEXT PRIMARY KEY REFERENCES leads(id), status TEXT NOT NULL, error TEXT, updated_at TEXT NOT NULL);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect(path: Path | None = None) -> sqlite3.Connection:
    conn = sqlite3.connect(path or config.data_dir() / "leads.db", timeout=30, isolation_level=None,
                           check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript(SCHEMA)
    _add_run_rules(conn)
    return conn


def _add_run_rules(conn):
    """Databases made before agents had rules lack this column. '{}' means the standard rules."""
    if "rules" in {r["name"] for r in conn.execute("PRAGMA table_info(runs)")}:
        return
    try:
        conn.execute("ALTER TABLE runs ADD COLUMN rules TEXT NOT NULL DEFAULT '{}'")
    except sqlite3.OperationalError as exc:  # another process added it first
        if "duplicate column" not in str(exc):
            raise


@contextmanager
def transaction(conn):
    """A stage result and its 'done' mark commit together, or not at all."""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


def canonical_domain(value: str) -> str:
    value = value.strip().lower()
    host = urlsplit(value if "://" in value else "//" + value).hostname or ""
    host = host.rstrip(".").removeprefix("www.")
    if "." not in host:
        raise ValueError(f"Not a usable domain: {value!r}")
    return host


def lead_id(domain: str) -> str:
    return "L-" + hashlib.sha256(domain.encode()).hexdigest()[:10]


def one(conn, sql, *args):
    return conn.execute(sql, args).fetchone()


def rows(conn, sql, *args):
    return conn.execute(sql, args).fetchall()


def dumps(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True)
