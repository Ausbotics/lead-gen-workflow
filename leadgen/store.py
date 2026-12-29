"""All reads and writes of lead records. One small class per kind of record; no other module holds SQL."""
from contextlib import contextmanager
from datetime import datetime, timezone

from .db import connect, dumps, lead_id, now, one, rows, transaction
from .models import Brief, country_code
from .ports import Contact, Listing
from .rules import AgentRules


class _Table:
    def __init__(self, conn):
        self.conn = conn

    def one(self, sql, *args):
        row = one(self.conn, sql, *args)
        return dict(row) if row else None

    def all(self, sql, *args):
        return [dict(row) for row in rows(self.conn, sql, *args)]

    def write(self, sql, *args) -> int:
        return self.conn.execute(sql, args).rowcount


class RunRecords(_Table):
    def create(self, run_id: str, brief: Brief, as_of: str, trigger: str, rules: AgentRules):
        self.write("INSERT INTO runs(id,brief,as_of,trigger,status,created_at,updated_at,rules) VALUES(?,?,?,?,?,?,?,?)",
                   run_id, dumps(brief.model_dump()), as_of, trigger, "queued", now(), now(), rules.model_dump_json())

    def get(self, run_id: str):
        return self.one("SELECT * FROM runs WHERE id=?", run_id)

    def recent(self, limit=50):
        return self.all("SELECT * FROM runs ORDER BY created_at DESC, rowid DESC LIMIT ?", limit)

    def awaiting_approval(self) -> list[dict]:
        return self.all("SELECT * FROM runs WHERE status='needs_approval' ORDER BY created_at")

    def unfinished_scheduled(self, brief: Brief):
        return self.one("SELECT * FROM runs WHERE trigger='schedule' AND brief=? "
                        "AND status IN ('queued','running','stopped','needs_approval') ORDER BY created_at DESC LIMIT 1",
                        dumps(brief.model_dump()))

    def set_status(self, run_id: str, status: str, error: str | None = None):
        self.write("UPDATE runs SET status=?, error=?, updated_at=? WHERE id=?", status, error, now(), run_id)

    def set_budget(self, run_id: str, max_usd: float):
        brief = Brief.model_validate_json(self.get(run_id)["brief"])
        changed = Brief.model_validate({**brief.model_dump(), "max_usd": max_usd})
        self.write("UPDATE runs SET brief=? WHERE id=?", dumps(changed.model_dump()), run_id)

    def cost(self, run_id: str) -> float:
        return self.get(run_id)["cost_usd"]

    def add_cost(self, run_id: str, amount: float):
        self.write("UPDATE runs SET cost_usd=cost_usd+?, updated_at=? WHERE id=?", amount, now(), run_id)

    def finish(self, run_id: str, stage: str, key: str, error: str | None = None):
        self.write("INSERT OR REPLACE INTO tasks(run_id,stage,key,status,error) VALUES(?,?,?,?,?)",
                   run_id, stage, key, "failed" if error else "done", error)

    def finished(self, run_id: str, stage: str, key: str) -> bool:
        return self.one("SELECT 1 FROM tasks WHERE run_id=? AND stage=? AND key=?", run_id, stage, key) is not None

    def pending(self, run_id: str, stage: str) -> list[dict]:
        """Leads this run still owns with no result for the stage. A newer run takes a lead over."""
        return self.all("""
            SELECT l.* FROM leads l JOIN run_leads rl ON rl.lead_id=l.id AND rl.run_id=?
            WHERE l.latest_run_id=rl.run_id
              AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.run_id=rl.run_id AND t.key=l.id
                             AND (t.stage=? OR t.status='failed'))
            ORDER BY l.domain""", run_id, stage)

    def progress(self, run_id: str) -> dict[str, int]:
        done = {r["stage"]: r["n"] for r in self.all(
            "SELECT stage, COUNT(*) n FROM tasks WHERE run_id=? GROUP BY stage", run_id)}
        found = self.one("SELECT COUNT(*) n FROM run_leads WHERE run_id=?", run_id)["n"]
        return {"found": found, "researched": done.get("research", 0), "scored": done.get("qualification", 0),
                "drafted": done.get("drafting", 0)}


class ActivityRecords(_Table):
    """What each subagent started and finished, in order. The live view reads this; nothing depends on it."""

    def add(self, run_id: str, agent: str, state: str, detail: str, lead_id: str | None = None,
            outcome: str | None = None):
        self.write("INSERT INTO activity(run_id,agent,lead_id,state,detail,outcome,at) VALUES(?,?,?,?,?,?,?)",
                   run_id, agent, lead_id, state, detail, outcome,
                   datetime.now(timezone.utc).isoformat(timespec="milliseconds"))

    def after(self, run_id: str, last_id: int = 0) -> list[dict]:
        return self.all("SELECT a.id, a.agent, a.lead_id, l.name lead, a.state, a.detail, a.outcome, a.at "
                        "FROM activity a LEFT JOIN leads l ON l.id=a.lead_id WHERE a.run_id=? AND a.id>? ORDER BY a.id",
                        run_id, last_id)


class AgentNameRecords(_Table):
    """The names you give the agents. An agent without one goes by its role."""

    def all_names(self) -> dict[str, str]:
        return {r["agent"]: r["name"] for r in self.all("SELECT * FROM agent_names")}

    def rename(self, agent: str, name: str):
        if name:
            self.write("INSERT OR REPLACE INTO agent_names VALUES(?,?)", agent, name)
        else:
            self.write("DELETE FROM agent_names WHERE agent=?", agent)


class RuleRecords(_Table):
    """The rules the next search will use."""

    def current(self) -> AgentRules:
        saved = self.one("SELECT rules FROM agent_rules")
        return AgentRules.model_validate_json(saved["rules"]) if saved else AgentRules()

    def save(self, rules: AgentRules):
        self.write("INSERT OR REPLACE INTO agent_rules VALUES(1,?)", rules.model_dump_json())


class CreditRecords(_Table):
    def of(self, run_id: str) -> dict:
        return self.one("SELECT * FROM credits WHERE run_id=?", run_id) or {
            "run_id": run_id, "approved": 0, "spent": 0, "requested": None, "reason": None, "approved_at": None}

    def request(self, run_id: str, credits: int, reason: str):
        self.write("INSERT INTO credits(run_id,requested,reason) VALUES(?,?,?) ON CONFLICT(run_id) DO UPDATE SET "
                   "requested=excluded.requested, reason=excluded.reason", run_id, credits, reason)

    def approve(self, run_id: str, credits: int) -> bool:
        """Only the exact amount the person was shown can be approved."""
        return self.write("UPDATE credits SET approved=requested, requested=NULL, approved_at=? "
                          "WHERE run_id=? AND requested=?", now(), run_id, credits) == 1

    def decline(self, run_id: str) -> bool:
        return self.write("UPDATE credits SET requested=NULL WHERE run_id=? AND requested IS NOT NULL", run_id) == 1

    def add_spent(self, run_id: str, credits: int):
        self.write("UPDATE credits SET spent=spent+? WHERE run_id=?", credits, run_id)


class LeadRecords(_Table):
    def get(self, key: str):
        return self.one("SELECT * FROM leads WHERE id=?", key)

    def by_domain(self, domain: str):
        return self.one("SELECT * FROM leads WHERE domain=?", domain)

    def in_run(self, run_id: str):
        return self.all("SELECT l.* FROM leads l JOIN run_leads r ON r.lead_id=l.id WHERE r.run_id=? "
                        "ORDER BY l.score DESC, l.domain", run_id)

    def finished(self):
        return self.all("SELECT * FROM leads WHERE status!='in_progress' ORDER BY created_at, domain")

    def shortlist(self):
        return self.all("""
            SELECT l.*, d.subject, e.claim signal_claim, s.status sync_status,
              COALESCE(json_extract(r.rules,'$.qualification.threshold'), 85) threshold,
              (SELECT COUNT(*) FROM source_failures f WHERE f.lead_id=l.id AND f.run_id=l.latest_run_id) failures
            FROM leads l LEFT JOIN drafts d ON d.lead_id=l.id LEFT JOIN evidence e ON e.id=d.evidence_id
            LEFT JOIN sheet_sync s ON s.lead_id=l.id
            JOIN runs r ON r.id=l.latest_run_id
            ORDER BY CASE l.status WHEN 'qualified' THEN 0 WHEN 'review' THEN 1 WHEN 'in_progress' THEN 2
              WHEN 'low_score' THEN 3 ELSE 4 END, l.score DESC, l.name""")

    def counts(self) -> dict[str, int]:
        return {r["status"]: r["n"] for r in self.all("SELECT status, COUNT(*) n FROM leads GROUP BY status")}

    def save_listing(self, run_id: str, domain: str, items: list[Listing], relevance: str, reason: str) -> str:
        """Add the lead, or update the one already stored for this domain."""
        def first(field):
            return next((getattr(x, field) for x in items if getattr(x, field) is not None), None)

        key = lead_id(domain)
        self.write("""
            INSERT INTO leads(id,domain,name,city,country,employees,latest_run_id,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?)
            ON CONFLICT(domain) DO UPDATE SET name=excluded.name, city=excluded.city, country=excluded.country,
              employees=excluded.employees, latest_run_id=excluded.latest_run_id, status='in_progress',
              updated_at=excluded.updated_at""",
            key, domain, items[0].name, first("city"), country_code(first("country")), first("employees"),
            run_id, now(), now())
        self.write("INSERT OR REPLACE INTO run_leads VALUES(?,?,?,?)", run_id, key, relevance, reason)
        return key

    def owned_by(self, key: str, run_id: str) -> bool:
        return self.get(key)["latest_run_id"] == run_id

    def save_contact(self, key: str, contact: Contact | None):
        values = (contact.name, contact.title, contact.email, contact.email_status, contact.source) if contact \
            else (None,) * 5
        self.write("UPDATE leads SET contact_name=?,contact_title=?,contact_email=?,email_status=?,contact_source=? "
                   "WHERE id=?", *values, key)

    @staticmethod
    def contact(lead: dict) -> Contact | None:
        if not lead["contact_name"]:
            return None
        return Contact(lead["contact_name"], lead["contact_title"], lead["contact_email"], lead["email_status"],
                       lead["contact_source"])

    def save_score(self, key: str, score):
        # A changed score needs a new check by hand.
        self.write("""UPDATE leads SET score_check=CASE WHEN score IS ? THEN score_check END,
                      status=?, score=?, breakdown=?, reasons=?, updated_at=? WHERE id=?""",
                   score.total, score.status, score.total, dumps(score.breakdown), dumps(score.reasons), now(), key)

    def send_to_review(self, key: str, reason: str, clear_score: bool):
        self.write("UPDATE leads SET status='review', reasons=?, updated_at=? WHERE id=?", dumps([reason]), now(), key)
        if clear_score:
            self.write("UPDATE leads SET score=NULL, breakdown='[]', score_check=NULL WHERE id=?", key)

    def check_score(self, key: str, verdict: str, note: str):
        self.write("UPDATE leads SET score_check=?, score_note=? WHERE id=?", verdict, note, key)


class EvidenceRecords(_Table):
    def add(self, run_id, key, kind, value, claim, url, excerpt, published_on):
        self.write("INSERT OR IGNORE INTO evidence(run_id,lead_id,kind,value,claim,url,excerpt,published_on) "
                   "VALUES(?,?,?,?,?,?,?,?)", run_id, key, kind, str(value), claim, url, excerpt, published_on)

    def add_listing(self, run_id: str, key: str, item: Listing):
        if item.employees is not None:
            self.add(run_id, key, "team_size", item.employees, f"The directory lists {item.employees} employees.",
                     item.url, f"Employees: {item.employees}", item.listed_on)
        if code := country_code(item.country):
            place = ", ".join(x for x in (item.city, item.country) if x)
            self.add(run_id, key, "location", code, f"The directory lists {place}.", item.url, f"Location: {place}",
                     item.listed_on)

    def of(self, run_id: str, key: str) -> list[dict]:
        """Refs depend on the content rather than on row ids, so equal evidence looks equal."""
        found = self.all("SELECT * FROM evidence WHERE run_id=? AND lead_id=? ORDER BY kind, url, excerpt, value",
                         run_id, key)
        return [{**row, "ref": f"E{i}"} for i, row in enumerate(found, 1)]

    def for_reading(self, run_id: str, key: str):
        return self.all("SELECT * FROM evidence WHERE run_id=? AND lead_id=? ORDER BY CASE kind WHEN 'signal' THEN 0 "
                        "WHEN 'founder' THEN 1 WHEN 'team_size' THEN 2 ELSE 3 END, published_on DESC, id", run_id, key)

    def get(self, evidence_id: int):
        return self.one("SELECT * FROM evidence WHERE id=?", evidence_id)

    def add_failure(self, run_id: str, key: str, url: str, error: str):
        self.write("INSERT OR REPLACE INTO source_failures VALUES(?,?,?,?)", run_id, key, url, error)

    def failures(self, run_id: str, key: str):
        return self.all("SELECT * FROM source_failures WHERE run_id=? AND lead_id=?", run_id, key)


class AssessmentRecords(_Table):
    def get(self, key: str) -> str | None:
        found = self.one("SELECT output FROM assessments WHERE input_hash=?", key)
        return found["output"] if found else None

    def keep(self, key: str, output: str):
        self.write("INSERT OR IGNORE INTO assessments VALUES(?,?)", key, output)


class DraftRecords(_Table):
    def of(self, key: str):
        return self.one("SELECT * FROM drafts WHERE lead_id=?", key)

    def save_generated(self, key, run_id, evidence_id, observation, subject, body):
        """A draft you have edited is never replaced."""
        self.write("""
            INSERT INTO drafts(lead_id,run_id,evidence_id,observation,subject,body,updated_at) VALUES(?,?,?,?,?,?,?)
            ON CONFLICT(lead_id) DO UPDATE SET run_id=excluded.run_id, evidence_id=excluded.evidence_id,
              observation=excluded.observation, subject=excluded.subject, body=excluded.body,
              updated_at=excluded.updated_at
            WHERE drafts.edited=0""", key, run_id, evidence_id, observation, subject, body, now())

    def save_edit(self, key: str, subject: str, body: str):
        self.write("UPDATE drafts SET subject=?, body=?, edited=1, updated_at=? WHERE lead_id=? "
                   "AND (subject!=? OR body!=?)", subject, body, now(), key, subject, body)

    def drop_unedited(self, key: str):
        self.write("DELETE FROM drafts WHERE lead_id=? AND edited=0", key)


class SyncRecords(_Table):
    def mark(self, key: str, error: str | None = None):
        self.write("INSERT OR REPLACE INTO sheet_sync VALUES(?,?,?,?)", key, "failed" if error else "synced", error, now())


class Store:
    def __init__(self, conn=None):
        self.conn = conn or connect()
        self.runs, self.leads = RunRecords(self.conn), LeadRecords(self.conn)
        self.evidence, self.assessments = EvidenceRecords(self.conn), AssessmentRecords(self.conn)
        self.credits, self.activity = CreditRecords(self.conn), ActivityRecords(self.conn)
        self.agent_names, self.rules = AgentNameRecords(self.conn), RuleRecords(self.conn)
        self.drafts, self.sync = DraftRecords(self.conn), SyncRecords(self.conn)

    @contextmanager
    def transaction(self):
        with transaction(self.conn):
            yield

    def close(self):
        self.conn.close()
