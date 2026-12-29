# Lead research

Turns a search brief into a shortlist of agencies with sources, a score, and an editable email draft. It stops there: there is no code that sends email, and Claude is given no tools.

## Use it

```sh
uv sync
uv run leadgen pilot     # ten fictional agencies, each checked against its expected outcome
uv run leadgen serve     # form and dashboard at http://127.0.0.1:8787
uv run pytest            # acceptance tests, no Claude calls
```

Other commands: `leadgen run --brief briefs/sample.json`, `leadgen resume RUN_ID` (add `--max-usd 10` to raise the budget), `leadgen schedule --at 08:30` (writes a launchd job and prints how to turn it on), `leadgen sync`.

## Settings

| Variable | Meaning | Default |
|---|---|---|
| `LEADGEN_SENDER` | Name that signs the drafts, until you set one on the Agent rules page | `[Your name]` |
| `LEADGEN_OFFER` | The sentence about what you do, until you set one there | AI and automation wording |
| `LEADGEN_MODEL` | Claude model | `sonnet` |
| `LEADGEN_PARALLEL` | Agencies handled at once | `4` |
| `LEADGEN_DATA` | Folder for the database and logs | `data/` |
| `LEADGEN_SHEET_ID`, `LEADGEN_GOOGLE_CREDENTIALS` | Google Sheet ID and service account key file | off |

For Sheets: run `uv sync --extra sheets`, share an empty Sheet with the service account's address, and set both variables. Columns A to P are overwritten on each sync. Column Q, Reviewer notes, is yours.

The budget uses the cost Claude Code reports per call. Calls already in progress finish, so a run can end slightly over it.

## Agent rules

Each agent has its own rules, set on the Agent rules page. The next search uses them; a search already started keeps the rules it began with, even after a resume.

- Discovery: words that rule a company out, and whether to drop unlikely matches.
- Research: which kinds of signal to look for.
- Qualification: your own conditions, the score needed, how old a signal may be, how many are needed, and whether an unverified email or an unconfirmed founder is acceptable. A condition that is not met makes the lead not a fit. One the evidence does not settle goes to review.
- Drafting: your name and offer, words to avoid, and the longest opening.

Numbers, ticks and word lists are enforced in Python. Rules in your own words are judged by Claude, so check a few results after changing them. No rule can turn off the source checks or the credit approval.

## How it is built

| File | Its one job |
|---|---|
| `app.py` | Chooses the concrete classes and joins them together |
| `worker.py` | Runs the stages in order and records how the run ended |
| `stages/` | One class per stage: discovery, research, qualification, drafting |
| `subagent.py` | Asks Claude, checks the answer, retries with the errors |
| `rules.py` | The rules each agent follows |
| `scoring.py` | The 100-point rule, one class per part |
| `ports.py` | Interfaces for the model, sources and Sheet |
| `credits.py` | Asks for approval and enforces the credit limit |
| `store.py` | All SQL, one class per kind of record |
| `sources.py`, `claude_cli.py`, `sheets.py` | Implementations of those interfaces |
| `static/live/` | The 3D agents page. `main` polls and plays steps, `state` turns them into who is doing what, `scene` draws it. The rest is split by part: `robot`, `tricks`, `cat`, `room`, `furniture`, `computer`, `atmosphere` (time and weather), `lighting`, `peek` (lead details), `names`, `bubbles`, `speaker`, `sounds`, `voice` |
| `prompts/` | Subagent instructions and shared skills |

To connect Apollo, write a class with `search`, `pages` and `contact` (or split them between providers), then give it a factory in `SOURCES`. Nothing else changes.

## Paid credits

No run may spend provider credits until a person approves them. A paid source estimates the most a run could cost; the run then waits, and you approve that exact limit in the box that appears on every page, on the Runs page, or with `leadgen approve RUN_ID`. "Turn on approval alerts" also shows a browser notification while a dashboard tab is open in the background. If a run needs more, it stops and asks again. Scheduled runs wait too. Resuming never counts as approval.

An adapter gets a `Credits` object and must call `reserve()` before every paid request. The Claude budget is separate.

## Rules the plan left open

- Two signals of the same kind count once. Two job ads are one hiring signal.
- An undated signal does not count as recent.
- If sources disagree on whether a team is in range, the lead goes to review.
- A new run updates the existing lead. It never replaces a draft you have edited.
- The sample data has a fixed "today" (2026-12-29), so its signals do not go stale.
