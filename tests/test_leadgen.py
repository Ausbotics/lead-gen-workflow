"""The acceptance tests from the plan, using a stand-in for Claude so they are free and repeatable."""
import json
import re
import sqlite3

import pytest

from leadgen import scoring
from leadgen.app import build_worker, create_run
from leadgen.claude_cli import ClaudeCli
from leadgen.db import canonical_domain, one, rows
from leadgen.locks import AlreadyRunning, run_lock
from leadgen.models import Brief
from leadgen.ports import Contact, CreditEstimate, ModelCall, ModelUnavailable, Sources
from leadgen.rules import AgentRules
from leadgen.sheets import SheetSync
from leadgen.sources import SOURCES, SampleSource, SourceOption
from leadgen.stages import discovery, drafting, qualification, research
from leadgen.store import Store

AGENTS = [discovery.AGENT, research.AGENT, qualification.AGENT, drafting.AGENT]


def execute(conn, run_id, model):
    return build_worker(Store(conn), model).execute(run_id)


def sync_all(conn, sheet):
    return SheetSync(Store(conn), lambda: sheet).sync()


@pytest.fixture
def conn(tmp_path, monkeypatch):
    monkeypatch.setenv("LEADGEN_DATA", str(tmp_path))
    monkeypatch.setenv("LEADGEN_PARALLEL", "2")
    for name in ("LEADGEN_SHEET_ID", "LEADGEN_GOOGLE_CREDENTIALS", "LEADGEN_OFFER", "LEADGEN_SENDER"):
        monkeypatch.delenv(name, raising=False)
    store = Store()
    yield store.conn
    store.close()


class FakeClaude:
    """Answers each stage with simple rules. stop_after simulates the worker dying mid-run."""

    name = "fake"

    def __init__(self, stop_after=None):
        self.calls, self.stop_after = [], stop_after

    def __call__(self, call):
        if self.stop_after is not None and len(self.calls) >= self.stop_after:
            raise ModelUnavailable("Simulated interruption")
        data = json.loads(call.prompt.split("\n", 1)[1].split("\n\nYour previous")[0])
        agency = data.get("agency")
        self.calls.append((call.agent, agency["domain"] if isinstance(agency, dict) else agency))
        return getattr(self, call.agent)(data), 0.01

    def discovery(self, data):
        return {"listings": [{"listing_id": x["listing_id"], "relevance": "likely", "reason": "Listed"}
                             for x in data["listings"]]}

    def research(self, data):
        claims = []

        def add(kind, value, page, excerpt):
            claims.append({"kind": kind, "value": value, "claim": excerpt, "url": page["url"], "excerpt": excerpt})
        for page in data["pages"]:
            sentences = re.split(r"(?<=\.) ", page["text"])
            if page["url"].endswith("/about"):
                for s in sentences:
                    if size := re.search(r"(\d+) (?:people|employees|staff)|team of (\d+)|Our team is (\d+)", s):
                        add("team_size", next(g for g in size.groups() if g), page, s)
                    if who := re.search(r"Founder:? ([A-Z]\w+ [A-Z]\w+)|([A-Z]\w+ [A-Z]\w+) founded", s):
                        add("founder", who[1] or who[2], page, s)
                add("sector", "software" if "software company" in page["text"] else "marketing agency", page, sentences[0])
            elif "hiring" in page["text"] or "looking for" in page["text"]:
                add("signal", "hiring", page, sentences[1])
            elif "Denver office" in page["text"]:
                add("signal", "expansion", page, sentences[0])
            elif "reporting service" in page["text"]:
                add("signal", "new_service", page, sentences[1])
        return {"claims": claims}

    def qualification(self, data):
        founders = {e["value"] for e in data["evidence"] if e["kind"] == "founder"}
        software = any(e["value"] == "software" for e in data["evidence"])
        named = data["contact"] and data["contact"]["name"] in founders
        return {"sector_match": "no" if software else "yes", "sector_reason": "It sells software." if software else "Agency",
                "role_confirmed": "yes" if named else "no", "role_reason": "From the evidence",
                "signals": [{"evidence_ref": e["ref"], "counts": True, "reason": "Specific"}
                            for e in data["evidence"] if e["kind"] == "signal"]}

    def drafting(self, data):
        signal = data["signals"][0]
        return {"evidence_ref": signal["ref"], "subject": "A question about client reporting",
                "observation": f"I saw this on your site: {signal['excerpt']}",
                "question": "How much of the status reporting is still put together by hand?"}


def run(conn, fake=None, **brief):
    run_id = create_run(Store(conn), Brief(**brief), "cli")
    return run_id, execute(conn, run_id, fake or FakeClaude())


def snapshot(conn):
    return {r["domain"]: (r["status"], r["score"], r["breakdown"].replace(" ", "") and
                          [(p["key"], p["points"]) for p in json.loads(r["breakdown"])])
            for r in rows(conn, "SELECT * FROM leads")}


# 01: an interrupted run resumes without a second copy of a lead

@pytest.mark.parametrize("stop_after", [0, 1, 4, 11, 15, 22])
def test_interrupted_run_resumes_without_duplicates(conn, stop_after):
    run_id, status = run(conn, first := FakeClaude(stop_after))
    assert status == "stopped"
    assert execute(conn, run_id, second := FakeClaude()) == "complete"
    assert one(conn, "SELECT COUNT(*) FROM leads")[0] == 10
    assert one(conn, "SELECT COUNT(DISTINCT domain) FROM leads")[0] == 10
    combined = first.calls + second.calls
    assert len(combined) == len(set(combined)) == 24  # no saved work was repeated


def test_two_workers_cannot_share_a_run(conn):
    run_id = create_run(Store(conn), Brief(), "cli")
    with run_lock(run_id), pytest.raises(AlreadyRunning):
        execute(conn, run_id, FakeClaude())


def test_budget_stops_the_run_and_a_higher_one_finishes_it(conn):
    run_id, status = run(conn, max_usd=0.05)
    assert status == "budget_reached"
    conn.execute("UPDATE runs SET brief=json_set(brief,'$.max_usd',5) WHERE id=?", (run_id,))
    assert execute(conn, run_id, FakeClaude()) == "complete"


# 02: duplicates merge, missing facts stay unknown, failed sources are flagged

def test_duplicates_unknowns_and_failed_sources(conn):
    run_id, _ = run(conn)
    assert len(SampleSource().search(Brief())) == 12 and one(conn, "SELECT COUNT(*) FROM leads")[0] == 10
    saltmarsh = one(conn, "SELECT * FROM leads WHERE domain='saltmarsh.example'")
    assert saltmarsh["employees"] is None and "Team size is unknown." in saltmarsh["reasons"]
    failed = rows(conn, "SELECT l.domain, f.error FROM source_failures f JOIN leads l ON l.id=f.lead_id")
    assert [tuple(r) for r in failed] == [("lanternrow.example", "HTTP 503 from the careers page")]
    assert one(conn, "SELECT COUNT(*) FROM evidence WHERE url='' OR excerpt='' OR published_on IS NULL")[0] == 0


@pytest.mark.parametrize("raw", ["HTTP://WWW.Agency.example/home?x=1", "agency.example/", "https://agency.example:443", "www.agency.example."])
def test_canonical_domain(raw):
    assert canonical_domain(raw) == "agency.example"


@pytest.mark.parametrize("change", [{"excerpt": "Northpier is the best agency"}, {"url": "https://other.example/"},
                                    {"kind": "team_size", "value": "65"}, {"kind": "founder", "value": "Someone Else"}])
def test_invented_evidence_is_rejected(change):
    page = SampleSource().pages("northpier.example", 1)[0]
    claim = {"kind": "sector", "value": "agency", "claim": "x", "url": page.url, "excerpt": "Our team of 64 plans campaigns"} | change
    with pytest.raises(ValueError):
        research.check_claims([page])(research.ResearchAnswer(claims=[claim]))


def test_answer_that_never_passes_goes_to_review(conn):
    class Bad(FakeClaude):
        def research(self, data):
            answer = super().research(data)
            if data["agency"]["domain"] == "northpier.example":
                answer["claims"][0]["excerpt"] = "This sentence is not on the page"
            return answer
    _, status = run(conn, fake := Bad())
    lead = one(conn, "SELECT * FROM leads WHERE domain='northpier.example'")
    assert (status, lead["status"], lead["score"]) == ("complete", "review", None)
    assert fake.calls.count(("research", "northpier.example")) == research.AGENT.attempts


# 03: every score has a breakdown, and the same evidence gives the same score

def test_samples_end_where_they_should(conn):
    run(conn)
    for domain, want in SampleSource().expected().items():
        lead = one(conn, "SELECT * FROM leads WHERE domain=?", domain)
        assert lead["status"] == want["status"], domain
        assert want["score"] in (None, lead["score"]), domain
        assert sum(p["points"] for p in json.loads(lead["breakdown"])) == lead["score"]


def test_second_run_updates_leads_and_reuses_judgements(conn):
    run(conn)
    before = snapshot(conn)
    _, status = run(conn, again := FakeClaude())
    assert status == "complete" and snapshot(conn) == before
    assert not [c for c in again.calls if c[0] == "qualification"]


def make(kind, ref, value, day="2026-12-01"):
    return {"id": int(ref[1:]), "ref": ref, "kind": kind, "value": value, "published_on": day}


def judge(evidence, title="Founder", email="verified", sector="yes"):
    counted = frozenset(e["ref"] for e in evidence if e["kind"] == "signal")
    contact = Contact("A B", title, "a@b.example", email, "test")
    return scoring.ScoreCard().score(scoring.Case(Brief(), "2026-12-29", evidence, contact, sector, "r", "yes", counted))


FIT = [make("team_size", "E1", "50"), make("location", "E2", "US")]


@pytest.mark.parametrize("evidence, status, total", [
    (FIT + [make("signal", "E3", "hiring")], "qualified", 85),
    (FIT + [make("signal", "E3", "hiring"), make("signal", "E4", "hiring")], "qualified", 85),
    (FIT + [make("signal", "E3", "hiring"), make("signal", "E4", "expansion")], "qualified", 100),
    (FIT + [make("signal", "E3", "hiring", "2026-09-30")], "qualified", 85),   # day 90
    (FIT + [make("signal", "E3", "hiring", "2026-09-29")], "low_score", 70),   # day 91
    (FIT + [make("signal", "E3", "hiring", None)], "low_score", 70),
    ([make("team_size", "E1", "19"), FIT[1], make("signal", "E3", "hiring")], "not_fit", 45),
])
def test_scoring_rule(evidence, status, total):
    result = judge(evidence)
    assert (result.status, result.total) == (status, total)


def test_85_points_without_a_confirmed_role_is_not_enough():
    two = FIT + [make("signal", "E3", "hiring"), make("signal", "E4", "expansion")]
    result = judge(two, title="Office Manager")
    assert (result.total, result.status) == (90, "review")


# 04: each factual claim links to evidence, and no draft can trigger a send

def test_only_qualified_leads_get_drafts_linked_to_evidence(conn):
    run(conn)
    drafts = rows(conn, "SELECT d.*, l.status, e.kind, e.lead_id el FROM drafts d JOIN leads l ON l.id=d.lead_id "
                  "JOIN evidence e ON e.id=d.evidence_id")
    assert len(drafts) == 3
    for d in drafts:
        assert d["status"] == "qualified" and d["kind"] == "signal" and d["el"] == d["lead_id"]
        assert d["observation"] in d["body"]


@pytest.mark.parametrize("change", [{"evidence_ref": "E9"}, {"observation": "You are hiring 12 project managers now."},
                                    {"question": "Is it slow? Is it manual?"}, {"subject": "See www.example.com"}])
def test_unsupported_drafts_are_rejected(change):
    good = {"evidence_ref": "E1", "subject": "Project handoffs", "observation": "You are hiring a project manager.",
            "question": "How are handoffs tracked today?"}
    check = drafting.check_draft("A", [{"ref": "E1", "excerpt": "We are hiring a project manager."}])
    check(drafting.DraftAnswer(**good))
    with pytest.raises(ValueError):
        check(drafting.DraftAnswer(**(good | change)))


def test_claude_gets_no_tools_and_there_is_no_send_route(monkeypatch):
    from leadgen.web import app
    for agent in AGENTS:
        line = ClaudeCli("sonnet").command(ModelCall(agent.name, "s", "p", {}, agent.tools, 1))
        assert line[line.index("--tools") + 1] == ""
        assert {"--strict-mcp-config", "--safe-mode", "--restricted"} <= set(line) and "--mcp-config" not in line
    posts = {r.path for r in app.routes if "POST" in (getattr(r, "methods", None) or ())}
    assert posts == {"/leads/{lead_id}/draft", "/leads/{lead_id}/score-check", "/runs", "/runs/{run_id}/resume",
                     "/runs/{run_id}/credits", "/api/agents/{agent}/name", "/rules", "/sync"}


# 05: form and dashboard, and a Sheet retry updates one row

class FakeSheet:
    def __init__(self):
        self.table, self.fail, self.lose_reply = [], False, False

    def read(self):
        if self.fail:
            raise ConnectionError("Sheets is unavailable")
        return [[str(c) for c in row] for row in self.table]

    def update(self, number, values):
        while len(self.table) < number:
            self.table.append([])
        self.table[number - 1][: len(values)] = values

    def append(self, values):
        self.table.append(list(values))
        if self.lose_reply:
            self.lose_reply = False
            raise TimeoutError("The row was written but the reply was lost")


def test_sheet_retry_keeps_one_row_and_the_notes(conn):
    run(conn)
    sheet = FakeSheet()
    sheet.lose_reply = True
    assert sync_all(conn, sheet)["failed"] == 1
    sheet.table[1] += ["Call after the holidays"]
    sheet.table[1:] = sheet.table[:0:-1]  # the reviewer sorts the Sheet
    assert sync_all(conn, sheet)["failed"] == 0
    ids = [row[0] for row in sheet.table[1:]]
    assert len(ids) == len(set(ids)) == 10
    assert sheet.table[-1][16] == "Call after the holidays"


def test_failed_sync_leaves_local_records_alone(conn):
    run(conn)
    before = [tuple(r) for r in rows(conn, "SELECT * FROM leads")]
    sheet = FakeSheet()
    sheet.fail = True
    assert sync_all(conn, sheet)["synced"] == 0
    assert [tuple(r) for r in rows(conn, "SELECT * FROM leads")] == before
    sheet.fail, sheet.table = False, [["Someone else's sheet"]]
    assert sync_all(conn, sheet)["synced"] == 0 and sheet.table == [["Someone else's sheet"]]


def test_dashboard(conn, monkeypatch):
    from fastapi.testclient import TestClient

    from leadgen import web
    started = []
    monkeypatch.setattr(web, "start_worker", started.append)
    client = TestClient(web.app)
    assert "No leads yet" in client.get("/").text
    good = {"source": "sample", "sector": "marketing agencies", "size_min": "20", "size_max": "200", "country": "US",
            "target_count": "10", "signal_focus": "recent hiring", "max_pages_per_agency": "4", "max_usd": "5"}
    assert client.post("/runs", data=good | {"size_min": "300"}).status_code == 422
    assert client.post("/runs", data=good | {"source": "apollo"}).status_code == 422
    assert client.post("/runs", data=good, headers={"Origin": "https://evil.example"}).status_code == 403
    assert not started
    assert client.post("/runs", data=good).status_code == 200 and len(started) == 1
    execute(conn, started[0], FakeClaude())

    assert "Northpier Marketing" in client.get("/").text
    draft = one(conn, "SELECT * FROM drafts LIMIT 1")
    path = f"/leads/{draft['lead_id']}"
    client.post(path + "/draft", data={"subject": "Mine", "body": "<script>x</script>"})
    page = client.get(path).text
    assert "Edited by you" in page and "<script>x" not in page
    client.post(path + "/score-check", data={"verdict": "agree"})
    run(conn)  # a later run keeps the edited draft and the check
    kept = one(conn, "SELECT d.subject, l.score_check FROM drafts d JOIN leads l ON l.id=d.lead_id WHERE l.id=?", draft["lead_id"])
    assert tuple(kept) == ("Mine", "agree")


# Paid credits: a person approves an exact limit before anything is spent

@pytest.fixture
def paid(monkeypatch):
    """A paid source: 1 credit per search and 1 per contact. Each entry in the list is a charged request."""
    charged = []

    def factory(estimate):
        def build(credits):
            class Paid(SampleSource):
                def search(self, brief):
                    credits.reserve(1, "Company search")
                    charged.append("search")
                    return super().search(brief)

                def contact(self, domain):
                    credits.reserve(1, "Verified email lookup")
                    charged.append(domain)
                    return super().contact(domain)
            source = Paid()
            return Sources(source, source, source, source.as_of,
                           lambda brief: CreditEstimate(estimate, "One search and one email lookup per agency."))
        monkeypatch.setitem(SOURCES, "paid", SourceOption("Paid", build))
        return charged
    return factory


def test_nothing_is_spent_before_approval(conn, paid):
    charged = paid(11)
    run_id, status = run(conn, fake := FakeClaude(), source="paid")
    assert (status, charged, fake.calls) == ("needs_approval", [], [])
    assert execute(conn, run_id, FakeClaude()) == "needs_approval" and not charged  # resuming is not approving
    credits = Store(conn).credits
    assert not credits.approve(run_id, 500)  # only the amount that was shown
    assert credits.approve(run_id, 11)
    assert execute(conn, run_id, FakeClaude()) == "complete"
    assert len(charged) == credits.of(run_id)["spent"] == 11


def test_a_low_estimate_stops_at_the_limit_and_asks_again(conn, paid):
    charged, credits = paid(5), Store(conn).credits
    run_id, _ = run(conn, source="paid")
    credits.approve(run_id, 5)
    assert execute(conn, run_id, FakeClaude()) == "needs_approval"
    assert len(charged) == 5 and credits.of(run_id)["requested"] == 6


def test_dashboard_approval(conn, paid, monkeypatch):
    from fastapi.testclient import TestClient

    from leadgen import web
    started, charged = [], paid(11)
    monkeypatch.setattr(web, "start_worker", started.append)
    client = TestClient(web.app)
    run_id, _ = run(conn, source="paid")
    path = f"/runs/{run_id}/credits"
    assert "Approve up to 11 credits" in client.get("/runs").text
    assert client.get("/api/approvals").json() == [
        {"run_id": run_id, "requested": 11, "spent": 0, "reason": "One search and one email lookup per agency."}]
    assert client.get("/api/live").json()["approval"] == 11
    client.post(f"/runs/{run_id}/resume")
    assert client.post(path, data={"decision": "approve", "credits": 99}).status_code == 409
    assert not started
    client.post(path, data={"decision": "decline", "credits": 11})
    assert execute(conn, run_id, FakeClaude()) == "declined" and not started and not charged
    second, _ = run(conn, source="paid")
    client.post(f"/runs/{second}/credits", data={"decision": "approve", "credits": 11})
    assert started == [second]
    assert client.post(f"/runs/{second}/credits", data={"decision": "approve", "credits": 11}).status_code == 409


# Live view: every step is recorded once, and polling returns only what is new

def test_live_steps(conn):
    from fastapi.testclient import TestClient

    from leadgen import web
    client = TestClient(web.app)
    assert client.get("/api/live").json()["run"] is None
    run_id, status = run(conn, FakeClaude(8))
    halfway = client.get("/api/live").json()
    assert (status, halfway["run"], halfway["status"]) == ("stopped", run_id, "stopped")
    execute(conn, run_id, FakeClaude())
    rest = client.get("/api/live", params={"run": run_id, "after": halfway["steps"][-1]["id"]}).json()
    assert rest["status"] == "complete" and rest["steps"][0]["id"] > halfway["steps"][-1]["id"]
    steps = halfway["steps"] + rest["steps"]
    finished = [(s["agent"], s["lead_id"]) for s in steps if s["state"] == "finished"]
    assert len(finished) == len(set(finished)) == 24
    assert {s["outcome"] for s in steps if s["agent"] == "drafting" and s["state"] == "finished"} == {"qualified"}
    assert client.get("/live").status_code == 200


def test_agent_names_and_lead_cards(conn):
    from fastapi.testclient import TestClient

    from leadgen import web
    client = TestClient(web.app)
    run_id, _ = run(conn)
    assert client.post("/api/agents/research/name", data={"name": "  Nova   Quill "}).json() == {"name": "Nova Quill"}
    assert "Nova Quill" in client.get("/live").text
    assert client.post("/api/agents/research/name", data={"name": " "}).json() == {"name": "Research"}
    assert client.post("/api/agents/research/name", data={"name": "x" * 25}).status_code == 422
    assert client.post("/api/agents/sending/name", data={"name": "x"}).status_code == 404
    cards = {c["name"]: c for c in client.get("/api/leads", params={"run": run_id}).json().values()}
    assert len(cards) == 10 and cards["Northpier Marketing"]["score"] == 100
    assert cards["Saltmarsh Studio"]["why"] == "Team size is unknown."


# Agent rules: each agent follows its own, and a run keeps the ones it started with

class Judge(FakeClaude):
    """Also gives a verdict on each condition, and keeps the instructions each agent was sent."""

    def __init__(self, verdict="yes"):
        super().__init__()
        self.verdict, self.systems = verdict, {}

    def __call__(self, call):
        self.systems[call.agent] = call.system
        return super().__call__(call)

    def qualification(self, data):
        return super().qualification(data) | {"conditions": [
            {"condition_ref": c["ref"], "met": self.verdict, "reason": "From the evidence."} for c in data["conditions"]]}


def set_rules(conn, **agents):
    Store(conn).rules.save(AgentRules.model_validate(agents))


def lead(conn, domain="northpier.example"):
    return one(conn, "SELECT * FROM leads WHERE domain=?", domain)


def test_discovery_rules_leave_companies_out(conn):
    set_rules(conn, discovery={"exclude": "NORTHPIER\n", "written": "Prefer independents"})
    run(conn, fake := Judge())
    assert lead(conn) is None and one(conn, "SELECT COUNT(*) FROM leads")[0] == 9
    assert "Prefer independents" in fake.systems["discovery"] and "Prefer independents" not in fake.systems["research"]


def test_dropping_unlikely_matches(conn):
    class Picky(FakeClaude):
        def discovery(self, data):
            answer = super().discovery(data)
            for item, listing in zip(answer["listings"], data["listings"]):
                item["relevance"] = "unlikely" if "Northpier" in listing["name"] else "likely"
            return answer
    run(conn, Picky())
    assert lead(conn)
    set_rules(conn, discovery={"drop_unlikely": True})
    run_id, _ = run(conn, Picky())
    assert "northpier.example" not in {x["domain"] for x in Store(conn).leads.in_run(run_id)}


def test_research_rules_limit_the_signals(conn):
    set_rules(conn, research={"signals": ["expansion"]})
    run(conn)
    assert {r["value"] for r in rows(conn, "SELECT value FROM evidence WHERE kind='signal'")} == {"expansion"}


@pytest.mark.parametrize("verdict, status", [("yes", "qualified"), ("no", "not_fit"), ("unknown", "review")])
def test_your_conditions_decide_where_a_lead_goes(conn, verdict, status):
    set_rules(conn, qualification={"conditions": ["Works with clinics."]})
    run(conn, Judge(verdict))
    assert (lead(conn)["status"], lead(conn)["score"]) == (status, 100)
    assert verdict == "yes" or lead(conn)["reasons"] == '["Works with clinics: From the evidence."]'
    assert (one(conn, "SELECT COUNT(*) FROM drafts")[0] > 0) == (verdict == "yes")


def test_qualification_settings_change_the_decision():
    def decide(evidence, email="verified", title="Founder", **rules):
        counted = frozenset(e["ref"] for e in evidence if e["kind"] == "signal")
        case = scoring.Case(Brief(), "2026-12-29", evidence, Contact("A B", title, "a@b.example", email, "t"), "yes", "r", "yes", counted)
        result = scoring.ScoreCard.following(AgentRules.model_validate({"qualification": rules}).qualification).score(case)
        return result.status, result.total
    hiring, old = FIT + [make("signal", "E3", "hiring")], FIT + [make("signal", "E3", "hiring", "2026-08-01")]
    assert decide(hiring, threshold=90) == ("low_score", 85)
    assert decide(hiring, min_signals=2) == ("low_score", 85)
    assert decide(old) == ("low_score", 70) and decide(old, signal_days=180) == ("qualified", 85)
    assert decide(hiring, email="unverified") == ("review", 65)
    assert decide(hiring, email="unverified", need_verified_email=False) == ("low_score", 65)
    assert decide(hiring, email="unverified", need_verified_email=False, threshold=60) == ("qualified", 65)
    assert decide(hiring, title="Manager", need_decision_maker=False, threshold=70) == ("qualified", 75)


def test_drafting_rules(conn):
    set_rules(conn, drafting={"sender": "Sam", "offer": "I build reporting tools.", "avoid": ["by hand"]})
    run(conn, fake := Judge())
    assert fake.calls.count(("drafting", "Northpier Marketing")) == drafting.AGENT.attempts  # it kept using the phrase
    assert lead(conn)["status"] == "review"
    set_rules(conn, drafting={"sender": "Sam", "offer": "I build reporting tools."})
    run(conn)
    assert one(conn, "SELECT body FROM drafts LIMIT 1")["body"].endswith("I build reporting tools.\n\nBest,\nSam")


def test_a_run_keeps_the_rules_it_started_with(conn):
    run_id = create_run(Store(conn), Brief(), "cli")
    set_rules(conn, discovery={"exclude": ["Northpier"]})
    execute(conn, run_id, FakeClaude())
    assert lead(conn)["status"] == "qualified"


def test_a_database_from_before_rules_still_opens(tmp_path):
    from leadgen.db import SCHEMA, connect
    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    old.executescript(SCHEMA.replace(", rules TEXT NOT NULL DEFAULT '{}'", ""))
    old.execute("INSERT INTO runs VALUES('R','{}','2026-12-29','cli','complete',NULL,0,'a','a')")
    old.commit()
    old.close()
    record = one(connect(path), "SELECT * FROM runs")
    assert AgentRules.model_validate_json(record["rules"]).qualification.threshold == 85


def test_rules_page(conn):
    from fastapi.testclient import TestClient

    from leadgen import web
    client = TestClient(web.app)
    assert client.get("/rules").status_code == 200
    form = {"discovery.exclude": "staffing\r\n\r\n recruiting ", "research.signals": ["hiring", "expansion"],
            "qualification.conditions": "Works with <clinics>", "qualification.threshold": "70",
            "qualification.signal_days": "60", "qualification.min_signals": "1", "qualification": ["need_verified_email"],
            "drafting.sender": "Sam", "drafting.offer": "I build reporting tools.", "drafting.max_words": "50"}
    saved = client.post("/rules", data=form).text
    assert "Rules saved" in saved and "Works with &lt;clinics&gt;" in saved
    rules = Store(conn).rules.current()
    assert rules.discovery.exclude == ["staffing", "recruiting"] and rules.research.signals == ["hiring", "expansion"]
    assert (rules.qualification.need_verified_email, rules.qualification.need_decision_maker) == (True, False)
    bad = client.post("/rules", data=form | {"qualification.threshold": "400", "research.signals": []})
    assert bad.status_code == 422 and "Choose at least one signal" in bad.text and "Sam" in bad.text
    assert Store(conn).rules.current() == rules
