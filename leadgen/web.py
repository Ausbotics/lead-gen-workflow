"""The search form and review dashboard, served on this computer only. There is no send route."""
import json
import subprocess
import sys
from collections.abc import Iterator
from datetime import date
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, Form, HTTPException, Request
from fastapi.responses import PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import ValidationError
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import config
from .app import build_sync, create_run
from .locks import is_active
from .models import Brief
from .rules import SIGNAL_KINDS, AgentRules
from .sources import SOURCES, SourceNotConnected
from .store import Store

STATUS = {"qualified": "Draft ready", "review": "Needs review", "low_score": "Low score",
          "not_fit": "Not a fit", "in_progress": "In progress"}
RUN_STATUS = {"queued": "Starting", "running": "Running", "stopped": "Interrupted",
              "budget_reached": "Budget reached", "needs_approval": "Needs your approval",
              "declined": "Declined", "complete": "Complete"}
AGENTS = {"discovery": ("Discovery", "Finds agencies"), "research": ("Research", "Checks sources"),
          "qualification": ("Qualification", "Assesses fit"), "drafting": ("Drafting", "Writes the email")}
KINDS = {"team_size": "Team size", "location": "Location", "sector": "Sector", "founder": "Founder", "signal": "Signal"}

app = FastAPI(title="Lead research", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])
app.mount("/static", StaticFiles(directory=config.PACKAGE / "static"), name="static")
templates = Jinja2Templates(directory=config.PACKAGE / "templates")
templates.env.globals.update(STATUS=STATUS, RUN_STATUS=RUN_STATUS, KINDS=KINDS)
templates.env.filters["day"] = lambda day: f"{date.fromisoformat(day):%-d %b %Y}" if day else "date unknown"
templates.env.filters["web_url"] = lambda url: url if urlsplit(url).scheme in ("http", "https") else None


@app.middleware("http")
async def same_origin_posts(request: Request, call_next):
    """Another website open in your browser must not be able to start runs or change drafts."""
    origin = request.headers.get("origin")
    if request.method == "POST" and origin and urlsplit(origin).netloc != request.headers.get("host"):
        return PlainTextResponse("Requests from other sites are not accepted.", status_code=403)
    return await call_next(request)


def open_store() -> Iterator[Store]:
    store = Store()
    try:
        yield store
    finally:
        store.close()


def start_worker(run_id: str):
    """A separate process, so restarting the dashboard does not stop a run."""
    with open(config.data_dir() / "worker.log", "a") as log:
        subprocess.Popen([sys.executable, "-m", "leadgen", "resume", run_id], cwd=config.ROOT,
                         stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)


OpenStore = Annotated[Store, Depends(open_store)]


def run_view(store: Store, run: dict) -> dict:
    active = run["status"] != "complete" and is_active(run["id"])
    # A killed worker cannot record that it stopped, so an unlocked "running" run was interrupted.
    status = "stopped" if run["status"] == "running" and not active else run["status"]
    return {**run, "status": status, "active": active, "brief": json.loads(run["brief"]),
            "credits": store.credits.of(run["id"]), **store.runs.progress(run["id"])}


def find_lead(store: Store, lead_id: str) -> dict:
    lead = store.leads.get(lead_id)
    if lead is None:
        raise HTTPException(404, "No lead with that ID.")
    return {**lead, "reasons": json.loads(lead["reasons"]), "breakdown": json.loads(lead["breakdown"])}


def find_run(store: Store, run_id: str) -> dict:
    run = store.runs.get(run_id)
    if run is None:
        raise HTTPException(404, "No run with that ID.")
    return run


def page(request: Request, store: Store, template: str, code=200, **context):
    """Every page shares the sidebar, so its counts are added here."""
    counts = store.leads.counts()
    return templates.TemplateResponse(request, template, {
        "counts": counts, "total": sum(counts.values()), "waiting": len(store.runs.awaiting_approval()), "chosen": None, **context},
        status_code=code)


@app.get("/")
def leads_page(request: Request, store: OpenStore, status: str = "all"):
    found = [{**lead, "reasons": json.loads(lead["reasons"])} for lead in store.leads.shortlist()]
    latest = store.runs.recent(1)
    return page(
        request, store, "leads.html", chosen=status if status in STATUS else "all",
        leads=[x for x in found if x["status"] == status or status not in STATUS],
        run=run_view(store, latest[0]) if latest else None,
        scored=sum(x["score"] is not None for x in found), checked=sum(bool(x["score_check"]) for x in found),
        sheet_on=build_sync(store) is not None, sync_failed=sum(x["sync_status"] == "failed" for x in found))


@app.get("/leads/{lead_id}")
def lead_page(request: Request, store: OpenStore, lead_id: str, saved: str = ""):
    lead, draft = find_lead(store, lead_id), store.drafts.of(lead_id)
    order = [x["id"] for x in store.leads.shortlist()]
    place = order.index(lead_id)
    return page(
        request, store, "lead.html", lead=lead, draft=draft, saved=saved,
        place=place + 1, previous=order[place - 1] if place else None,
        following=order[place + 1] if place + 1 < len(order) else None,
        source=store.evidence.get(draft["evidence_id"]) if draft else None,
        evidence=store.evidence.for_reading(lead["latest_run_id"], lead_id),
        failures=store.evidence.failures(lead["latest_run_id"], lead_id))


@app.post("/leads/{lead_id}/draft")
def save_draft(store: OpenStore, lead_id: str, subject: str = Form(max_length=200), body: str = Form(max_length=10_000)):
    find_lead(store, lead_id)
    if store.drafts.of(lead_id) is None:
        raise HTTPException(409, "This lead no longer has a draft.")
    store.drafts.save_edit(lead_id, subject, body.replace("\r\n", "\n"))
    return RedirectResponse(f"/leads/{lead_id}?saved=draft", 303)


@app.post("/leads/{lead_id}/score-check")
def check_score(store: OpenStore, lead_id: str, verdict: str = Form(pattern="^(agree|disagree)$"),
                note: str = Form("", max_length=1000)):
    if find_lead(store, lead_id)["score"] is None:
        raise HTTPException(409, "This lead has no score yet.")
    store.leads.check_score(lead_id, verdict, note.strip())
    return RedirectResponse(f"/leads/{lead_id}?saved=check", 303)


def runs_response(request: Request, store: Store, values: dict, errors: dict, code=200):
    return page(request, store, "runs.html", code, runs=[run_view(store, r) for r in store.runs.recent()],
                sources=SOURCES, values={**Brief().model_dump(), **values}, errors=errors)


@app.get("/runs")
def runs_page(request: Request, store: OpenStore):
    return runs_response(request, store, {}, {})


async def form_values(request: Request) -> dict[str, str]:
    return {k: str(v) for k, v in (await request.form()).items()}


@app.post("/runs")
def start_run(request: Request, store: OpenStore, values: Annotated[dict, Depends(form_values)]):
    try:
        run_id = create_run(store, Brief.model_validate(values), "form")
    except ValidationError as exc:
        errors = {(str(e["loc"][0]) if e["loc"] else "size_max"): e["msg"].removeprefix("Value error, ")
                  for e in exc.errors()}
        return runs_response(request, store, values, errors, 422)
    except SourceNotConnected as exc:
        return runs_response(request, store, values, {"source": str(exc)}, 422)
    start_worker(run_id)
    return RedirectResponse(f"/live?run={run_id}", 303)


@app.post("/runs/{run_id}/resume")
def resume_run(store: OpenStore, run_id: str, max_usd: float | None = Form(None, gt=0, le=100)):
    if find_run(store, run_id)["status"] not in ("complete", "needs_approval", "declined") and not is_active(run_id):
        if max_usd:
            store.runs.set_budget(run_id, max_usd)
        store.runs.set_status(run_id, "queued")
        start_worker(run_id)
    return RedirectResponse("/runs", 303)


@app.post("/runs/{run_id}/credits")
def decide_credits(store: OpenStore, run_id: str, decision: str = Form(pattern="^(approve|decline)$"),
                   credits: int = Form(gt=0)):
    find_run(store, run_id)
    decided = store.credits.approve(run_id, credits) if decision == "approve" else store.credits.decline(run_id)
    if not decided:
        raise HTTPException(409, "This request has changed or was already answered. Reload the Runs page.")
    store.runs.set_status(run_id, "queued" if decision == "approve" else "declined")
    if decision == "approve":
        start_worker(run_id)
        return RedirectResponse(f"/live?run={run_id}", 303)
    return RedirectResponse("/runs", 303)


def agent_cards(store: Store) -> list[dict]:
    names = store.agent_names.all_names()
    return [{"key": key, "role": role, "job": job, "name": names.get(key, role)} for key, (role, job) in AGENTS.items()]


def rules_response(request: Request, store: Store, rules: dict, errors: dict, saved: bool = False, code=200):
    return page(request, store, "rules.html", code, agents=agent_cards(store), rules=rules, errors=errors, saved=saved,
                signal_kinds=SIGNAL_KINDS)


@app.get("/rules")
def rules_page(request: Request, store: OpenStore, saved: str = ""):
    return rules_response(request, store, store.rules.current().model_dump(), {}, bool(saved))


async def rules_form(request: Request) -> dict[str, dict]:
    """Fields are named agent.field. An unticked box is simply missing from the form."""
    form = await request.form()
    return {agent: {name: name in form.getlist(agent) if info.annotation is bool
                    else form.getlist(f"{agent}.{name}") if name == "signals" else str(form.get(f"{agent}.{name}", ""))
                    for name, info in AgentRules.model_fields[agent].annotation.model_fields.items()} for agent in AGENTS}


@app.post("/rules")
def save_rules(request: Request, store: OpenStore, values: Annotated[dict, Depends(rules_form)]):
    try:
        rules = AgentRules.model_validate(values)
    except ValidationError as exc:
        errors = {".".join(map(str, e["loc"][:2])): e["msg"].removeprefix("Value error, ") for e in exc.errors()}
        return rules_response(request, store, values, errors, code=422)
    store.rules.save(rules)
    return RedirectResponse("/rules?saved=1", 303)


@app.get("/live")
def live_page(request: Request, store: OpenStore, run: str = ""):
    if run:
        find_run(store, run)
    return page(request, store, "live.html", run_id=run, agents=agent_cards(store))


@app.post("/api/agents/{agent}/name")
def rename_agent(store: OpenStore, agent: str, name: str = Form("", max_length=24)):
    if agent not in AGENTS:
        raise HTTPException(404, "No agent with that role.")
    name = " ".join(name.split())
    store.agent_names.rename(agent, name)
    return {"name": name or AGENTS[agent][0]}


@app.get("/api/leads")
def lead_cards(store: OpenStore, run: str):
    """What the live view shows when you point at a card or a tray."""
    find_run(store, run)
    wanted = {lead["id"] for lead in store.leads.in_run(run)}
    shown = ("id", "name", "city", "country", "employees", "score", "threshold", "contact_name", "contact_title", "email_status",
             "subject")
    return {lead["id"]: {**{k: lead[k] for k in shown}, "why": lead["signal_claim"] if lead["status"] == "qualified"
                         and lead["signal_claim"] else " ".join(json.loads(lead["reasons"]))}
            for lead in store.leads.shortlist() if lead["id"] in wanted}


@app.get("/api/live")
def live_state(store: OpenStore, run: str = "", after: int = 0):
    """New subagent steps since the given one. Without a run, follows the latest."""
    latest = store.runs.recent(1)
    record = find_run(store, run) if run else (latest[0] if latest else None)
    if record is None:
        return {"run": None, "status": None, "label": "No runs yet", "steps": [], "approval": None, "counts": {}}
    # Read the status before the steps: a run seen as finished then has all of its steps here.
    status = run_view(store, record)["status"]
    return {"run": record["id"], "status": status, "label": RUN_STATUS[status],
            "steps": store.activity.after(record["id"], after), "counts": store.leads.counts(),
            "approval": store.credits.of(record["id"])["requested"] if status == "needs_approval" else None}


@app.get("/api/approvals")
def approvals(store: OpenStore):
    """Runs waiting for a person, shown on every page. Answers go to /runs/{run_id}/credits."""
    asked = [store.credits.of(run["id"]) for run in store.runs.awaiting_approval()]
    return [{k: a[k] for k in ("run_id", "requested", "spent", "reason")} for a in asked if a["requested"]]


@app.get("/api/runs/{run_id}")
def run_state(store: OpenStore, run_id: str):
    view = run_view(store, find_run(store, run_id))
    return {k: view[k] for k in ("status", "found", "researched", "scored", "drafted", "cost_usd")}


@app.post("/sync")
def sync_sheet(store: OpenStore):
    sync = build_sync(store)
    if sync is None:
        raise HTTPException(409, "No Google Sheet is set up.")
    sync.sync()
    return RedirectResponse("/", 303)
