"""Command line: run, resume, pilot, schedule, serve, sync."""
import argparse
import json
import logging
import os
import plistlib
import shutil
import sys
from pathlib import Path

from pydantic import ValidationError

from . import config
from .app import build_sync, build_worker, create_run
from .locks import AlreadyRunning
from .models import Brief
from .sources import SampleSource, SourceNotConnected
from .store import Store

SAMPLE_BRIEF = config.ROOT / "briefs" / "sample.json"


def load_brief(path) -> Brief:
    return Brief.model_validate(json.loads(Path(path).read_text()))


def report(store: Store, run_id: str):
    run = store.runs.get(run_id)
    print(f"\nRun {run_id}: {run['status']}, ${run['cost_usd']:.2f}" + (f"\n{run['error']}" if run["error"] else ""))
    if run["status"] == "needs_approval":
        asked = store.credits.of(run_id)
        print(f"{asked['reason']}\nWaiting for approval of {asked['requested']} credits. No more will be spent until then."
              f"\nApprove in the dashboard, or with: leadgen approve {run_id}")
    for lead in store.leads.in_run(run_id):
        points = "–" if lead["score"] is None else lead["score"]
        print(f"  {points!s:>4}  {lead['status']:<11} {lead['name']:<22} {' '.join(json.loads(lead['reasons']))}")


def execute(store: Store, run_id: str) -> int:
    print(f"Run {run_id} started. If it stops, continue with: leadgen resume {run_id}", flush=True)
    status = build_worker(store).execute(run_id)
    report(store, run_id)
    return 0 if status == "complete" else 1


def cmd_run(args):
    store, brief = Store(), load_brief(args.brief)
    # Finish an interrupted scheduled run of the same brief before starting another.
    unfinished = store.runs.unfinished_scheduled(brief) if args.trigger == "schedule" else None
    return execute(store, unfinished["id"] if unfinished else create_run(store, brief, args.trigger))


def cmd_resume(args):
    store = Store()
    if store.runs.get(args.run_id) is None:
        raise SystemExit(f"No run called {args.run_id}.")
    if args.max_usd:
        store.runs.set_budget(args.run_id, args.max_usd)
    return execute(store, args.run_id)


def cmd_approve(args):
    """Asks a person at the terminal. There is deliberately no flag that skips the question."""
    store = Store()
    asked = store.credits.of(args.run_id)
    if not asked["requested"]:
        raise SystemExit("That run is not waiting for approval.")
    if not sys.stdin.isatty():
        raise SystemExit("A person has to approve credits, at a terminal or in the dashboard.")
    print(f"{asked['reason']}\nLimit for this run: {asked['requested']} credits in total, {asked['spent']} already spent.")
    if input(f"Type {asked['requested']} to approve, or press Enter to leave it waiting: ").strip() != str(asked["requested"]):
        print("Not approved. Nothing was spent.")
        return 1
    if not store.credits.approve(args.run_id, asked["requested"]):
        raise SystemExit("The request changed while you were deciding. Run the command again.")
    return execute(store, args.run_id)


def cmd_pilot(args):
    """Run the ten samples and compare each one with the outcome it was written to produce."""
    store = Store()
    if execute(store, args.run_id or create_run(store, load_brief(SAMPLE_BRIEF), "cli")):
        return 1
    expected, misses = SampleSource().expected(), 0
    for domain, want in expected.items():
        lead = store.leads.by_domain(domain)
        got = (lead["status"], lead["score"]) if lead else ("missing", None)
        if got[0] != want["status"] or want["score"] not in (None, got[1]):
            misses += 1
            print(f"  MISMATCH {domain}: expected {want}, got {got}")
    print(f"\n{len(expected) - misses} of {len(expected)} sample agencies ended as expected.")
    return 1 if misses else 0


def cmd_schedule(args):
    brief_path = Path(args.brief).resolve()
    load_brief(brief_path)
    try:
        hour, minute = (int(x) for x in args.at.split(":"))
    except ValueError:
        hour = minute = -1
    if not (0 <= hour < 24 and 0 <= minute < 60):
        raise SystemExit("Use a 24-hour time such as 08:30.")
    claude = shutil.which("claude")
    if not claude:
        raise SystemExit("Claude Code CLI was not found on PATH.")
    env = {k: v for k, v in os.environ.items() if k in ("CLAUDE_CONFIG_DIR", "HOME") or k.startswith("LEADGEN_")}
    env |= {"PATH": os.environ["PATH"], "LEADGEN_CLAUDE_BIN": claude}
    label = "local.leadgen.daily"
    target, log = config.data_dir() / f"{label}.plist", str(config.data_dir() / "schedule.log")
    target.write_bytes(plistlib.dumps({
        "Label": label, "WorkingDirectory": str(config.ROOT), "EnvironmentVariables": env,
        "ProgramArguments": [sys.executable, "-m", "leadgen", "run", "--brief", str(brief_path), "--trigger", "schedule"],
        "StartCalendarInterval": {"Hour": hour, "Minute": minute},
        "StandardOutPath": log, "StandardErrorPath": log}))
    agents = "~/Library/LaunchAgents"
    print(f"Wrote {target}\nNothing is scheduled yet. To turn it on:\n"
          f"  cp '{target}' {agents}/ && launchctl bootstrap gui/$(id -u) {agents}/{label}.plist\n"
          f"To turn it off:\n  launchctl bootout gui/$(id -u)/{label} && rm {agents}/{label}.plist")
    return 0


def cmd_serve(args):
    import uvicorn
    uvicorn.run("leadgen.web:app", host="127.0.0.1", port=args.port)
    return 0


def cmd_sync(args):
    sync = build_sync(Store())
    if sync is None:
        raise SystemExit("Set LEADGEN_SHEET_ID and LEADGEN_GOOGLE_CREDENTIALS first. See README.md.")
    result = sync.sync()
    print(result)
    return 1 if result["error"] else 0


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    parser = argparse.ArgumentParser(prog="leadgen", description="From a search brief to an editable draft. Never sends.")
    sub = parser.add_subparsers(required=True)

    p = sub.add_parser("run", help="start a run from a brief file")
    p.add_argument("--brief", default=SAMPLE_BRIEF)
    p.add_argument("--trigger", choices=["cli", "schedule"], default="cli")
    p.set_defaults(func=cmd_run)
    p = sub.add_parser("resume", help="continue an interrupted run")
    p.add_argument("run_id")
    p.add_argument("--max-usd", type=float, help="raise the research budget first")
    p.set_defaults(func=cmd_resume)
    p = sub.add_parser("approve", help="review and approve the provider credits a run is asking for")
    p.add_argument("run_id")
    p.set_defaults(func=cmd_approve)
    p = sub.add_parser("pilot", help="run the ten samples and check every outcome")
    p.add_argument("run_id", nargs="?")
    p.set_defaults(func=cmd_pilot)
    p = sub.add_parser("schedule", help="write a daily launchd job without turning it on")
    p.add_argument("--brief", default=SAMPLE_BRIEF)
    p.add_argument("--at", default="08:30")
    p.set_defaults(func=cmd_schedule)
    p = sub.add_parser("serve", help="open the form and dashboard on this computer")
    p.add_argument("--port", type=int, default=8787)
    p.set_defaults(func=cmd_serve)
    p = sub.add_parser("sync", help="copy leads to the designated Google Sheet")
    p.set_defaults(func=cmd_sync)

    args = parser.parse_args()
    try:
        sys.exit(args.func(args))
    except (AlreadyRunning, SourceNotConnected) as exc:
        sys.exit(str(exc))
    except ValidationError as exc:
        sys.exit("The brief is not valid:\n" + "\n".join(f"  {'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()))
