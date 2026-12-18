"""The run folder of one agent (protocol section 1): everything the agent needs and nothing else.

    MESSAGE.md                  the architect's message to the designer, first and alone (the most important driver)
    prompt.md                   the task of this agent (designer or reviewer), the ids of the ticked lines to report on
    CLAUDE.md, AGENTS.md        a pointer to prompt.md (read automatically by Claude Code and Codex)
    brief.json                  the brief of the apartment, the message included
    design/{criteria,goals,strategies,measures}.md   the project's four files as ticked for this apartment
    protocol.md                 a copy of floorplan-designer/protocol.md (toolbox.md stays in the repo as the maintenance document)
    zones.md                    the extra zone types (a loggia first, DP24): the design folder's own zones.md, else the master's
    tools/README.md             the tool commands of this folder
    tools/{board,cells,check,measure,picture,similar,reuse}.py   wrappers that call `stc floorplan <tool> --run <this folder>`
                                (`similar` and `reuse` only with the archive lookup on, the default; IN32 switches it off
                                in the design rounds); the designer also gets `report` (the design report filled by the
                                tools, H193)
    tools/settings.json         role, interpreter, the code the tools run (`src`), check limit, time limit per tool call;
                                for `reuse` optionally `reuse_conditions`, `reuse_designs` (a file or the object) and
                                `archive_home`
    tools/claude-settings.json  the permissions of a Claude Code agent in this folder (`agents.argv` passes it with
                                `--settings`): the file tools and exactly the tool commands of this folder (H193)
    tools/calls.jsonl           one line per tool call, written by the wrapper: tool, arguments, start, seconds, exit code
    existing/<name>.layout.json the existing designs of an alternative or adapt run (also in brief.json)
    plans/                      the plan and the report(s) (protocol 4 to 6)
    work/ (designer) or review/ (reviewer)   free-form attempts, check output and pictures

The reviewer's folder has no `work/` and no design report: it gets the plan in `plans/` and its own `review/` (DP17).
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from . import designfiles as DF
from . import toolseal as TS

TOOLS = ("board", "cells", "check", "measure", "picture", "similar", "reuse")
ARCHIVE_TOOLS = ("similar", "reuse")          # the archive lookup, switched off in the design rounds (IN32)
DESIGNER_TOOLS = ("report",)                  # the designer's only: the design report filled by the tools (H193)
CLAUDE_SETTINGS = "claude-settings.json"
PROMPTS = ("standard", "fast")               # the designer's task text (H198); standard is the text of rounds 1 to 3
REVIEW_SECTION = "## 6. The review report"   # left out of the fast run's protocol.md (H198): the designer never writes it
WRAPPER = '''"""Tool `{tool}` of this run folder: calls `stc floorplan {tool} --run <this folder> ...` with the interpreter of
tools/settings.json. Usage: see tools/README.md. Uses only the standard library, so any Python can start it."""
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
RUN = os.path.dirname(HERE)
with open(os.path.join(HERE, "settings.json"), encoding="utf-8") as fh:
    S = json.load(fh)
{arg_guard}
cmd = [S["python"], "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", "floorplan", "{tool}", "--run", RUN] + sys.argv[1:]
env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
if S.get("src"):
    env["PYTHONPATH"] = S["src"] + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")


def record(code, t0):
    try:
        with open(os.path.join(HERE, "calls.jsonl"), "a", encoding="utf-8", newline=chr(10)) as fh:
            fh.write(json.dumps({"tool": "{tool}", "args": sys.argv[1:], "start": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(t0)),
                                 "t": round(t0, 3), "seconds": round(time.time() - t0, 3), "exit": code}, ensure_ascii=False) + chr(10))
    except OSError:
        pass


t0 = time.time()
p = subprocess.Popen(cmd, env=env)
try:
    code = p.wait(timeout=S["tool_timeout_s"])
except subprocess.TimeoutExpired:
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
    else:
        p.kill()
    print("TIME LIMIT: the tool took longer than %s s and was stopped (a room with a pinch point can do this)" % S["tool_timeout_s"])
    code = 4
record(code, t0)
sys.exit(code)
'''.replace("{arg_guard}", TS.ARG_GUARD.replace("{root}", "RUN").strip("\n"))


def _write(p: Path, text: str) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)


def _dump(p: Path, obj) -> None:
    _write(p, json.dumps(obj, indent=1, ensure_ascii=False) + "\n")


def floorplan_dir() -> Path:
    from .. import config
    return config.library_root() / "floorplan-designer"


def ticked_ids(files: dict) -> dict:
    return {f: [DF.label(x) for x in DF.ticked(files, f)] for f in DF.FILES}


def judge_text(files: dict) -> str:
    """The ticked lines no tool can judge as written (a line the project added, a line without an id, numbers in bold
    that differ from the tools' own), for the prompt; empty when there are none."""
    lines = DF.to_judge(files)
    no_id = any(x["id"] is None for f in DF.FILES for x in DF.ticked(files, f))
    out = ""
    if lines:
        out += ("\nLines no tool can judge as written; judge them yourself and say so in your report (`how`: `judgement`):\n"
                + "".join(f"- {x['file']}:{x['id']}: {x['why']}\n" for x in lines))
    if no_id:
        out += "\nA line without an id is keyed `line-<n>` (its line number in the file) in the tools' output and in your report.\n"
    return out


def tools_readme(role: str, max_checks: int, tool_timeout_s: float, tools=None, fast: bool = False) -> str:
    """The tool commands of a run folder; `tools`: the tools the folder holds (default: every tool of `TOOLS`); `fast`:
    the fast run's words for `measure` (not a check) and `report` (the run does it, H198)."""
    wd = "work" if role == "designer" else "review"
    tools = tuple(tools) if tools is not None else TOOLS
    lim = (f"Counted: at most {max_checks} different drawings; checking the same drawing again is free, a further new one is "
           f"refused (`CHECK LIMIT REACHED`, exit code 3).") if max_checks else "Free (no limit)."
    line = {
        "board": f"- `python tools/board.py [--png {wd}/board.png]`: the brief as text (outline, edge kinds, where the entrance may go, the other parts of the brief), with `--png` also as a picture. Free.",
        "cells": "- `python tools/cells.py [\"Living room\" | 5x8 | --area 12 [--width 2.35]] [--type 4r] [--json]`: how many grid squares a room needs. A room type gives its minimum area and width inside the walls, the smallest rectangles of whole squares that meet them and the sizes at which the furniture program places every piece; `--area` the smallest rectangles of that floor; `5x8` the floor and clear width of that rectangle and the room types it meets; nothing gives every room type of the apartment type. Uses the check's own numbers. Free.",
        "check": f"- `python tools/check.py <plan.json> [--json]`: the plan checker: rooms, entrance, one `FAIL` line per failed rule, furniture per room, `VALID DESIGN`, `TARGET`; then every ticked line of `design/criteria.md` and `design/goals.md` as covered by a tool (with the verdict or value), not applicable, or to judge yourself (with the reason and the tool's value as a help). {lim} Writes `{wd}/checks.jsonl`.",
        "measure": f"- `python tools/measure.py <plan.json> [--out {wd}/<name>.measures.json]`: every ticked line of `design/measures.md` the tools can compute, as JSON keyed by line id; the rest under `not_applicable`, `not_computed` or `judge_yourself` with the reason. Free.",
        "picture": f"- `python tools/picture.py <plan.json> [--out {wd}/<name>.png]`: a picture of the plan with doors, windows and furniture; open the PNG to look at it. Free.",
        "report": "- `python tools/report.py plans/<variant>.layout.json`: fills the design report `plans/<variant>.design.json` with the item of every line a tool judges or reports (from the check and the measures of that plan), keeps what you wrote, and lists the lines left to you. Free; the run does the same when you hand in.",
        "similar": f"- `python tools/similar.py [--n 5] [--neighbour-types] [--judge either|base|release|all] [--json]`: the archive's interiors most similar to this outline, each placed on it, with a score, what sticks out or is missing, and its furniture score; writes each as a plan to check or adapt (`{wd}/similar/<rank>.layout.json`) with a picture. Free; the first call after the archive changed builds an index (about a minute; call again if the time limit stops it).",
        "reuse": f"- `python tools/reuse.py [--conditions <file.json>] [--n 3] [--json]`: existing designs with exactly this outline, placed on this brief, checked and measured with this folder's design files and ranked by the conditions; writes each as a plan to place or adapt (`{wd}/reuse/<rank>.layout.json`) with its picture. Free; about a second per plan.",
    }
    if fast:
        line["measure"] = (f"- `python tools/measure.py <plan.json> [--out {wd}/<name>.measures.json]`: the numbers of `design/measures.md` "
                           "for a plan. Not a check: it says nothing about whether a drawing is valid, so do not use it to test a drawing; "
                           "the run measures the plan you hand in. Free.")
        line["report"] = ("- `python tools/report.py plans/<variant>.layout.json`: fills the design report with the items of the lines a tool "
                          "judges. Not needed in this run: the run does it when you hand in.")
    order = ("board", "cells", "check", "measure", "picture", "report", "similar", "reuse")
    return (f"""# Tools of this run folder

Run them from this folder: `python tools/<tool>.py ...`, each as a command of its own (no `cd`, `&&`, pipes or redirections). Each call stops after {tool_timeout_s:g} s (`TIME LIMIT`, exit code 4). They read `brief.json` and `design/` and write only into `{wd}/` (`report` into `plans/`).

""" + "".join(line[t] + "\n" for t in order if t in tools))


def designer_prompt(variant: str, mode: str, files: dict, brief: dict, max_checks: int, tool_report: bool = True,
                    prompt: str = "standard") -> str:
    """The designer's task. `prompt` `fast` (H198) differs from `standard` in three points only: hand in at the first
    check that reaches TARGET (no picture, no measure, no report tool, no reading back; the run fills the report and
    makes the picture), `measure` is not a check, and less to read (not `design/measures.md`, no folder listing; the
    run folder's `protocol.md` lacks the review section); since H202 it also ends with the sizes the tools accept for the
    brief's room types and the facade sum (`cells.upfront_text`). The ticked ids and the lines to judge come from the same files."""
    if prompt == "fast":
        return fast_prompt(variant, mode, files, brief, max_checks)
    ids = ticked_ids(files)
    ex = brief.get("existing_designs") or []
    mode_text = {
        "new": "Design a new plan for this outline.",
        "alternative": ("Design an alternative: a plan that differs clearly from every existing design with role `differ` "
                        f"(in `brief.json` and `existing/`: {', '.join(e.get('name', '?') for e in ex if e.get('role') == 'differ')}), "
                        "following a different organising idea. A mirror image of an existing design is the same design, not an alternative: "
                        "the check prints the cell agreement with each existing design (`EXISTING DESIGNS`), and a drawing is an alternative "
                        "only when it says `distinct from every design to differ from: YES` (agreement below 0.85); hand in only such a drawing "
                        "(H201)."),
        "adapt": ("Adapt the existing design with role `adapt` "
                  f"({', '.join(e.get('name', '?') for e in ex if e.get('role') == 'adapt')}, in `existing/`) as its `instructions` "
                  "in `brief.json` say, keeping what they do not ask to change, and write `\"adapted_from\": \"<its name>\"` into the plan."),
    }[mode]
    lim = f"Check at most {max_checks} different drawings; checking the same drawing again is free." if max_checks else ""
    report_text = (" Write in it only `outcome`, your `concept` (two or three sentences), your `message` to the architect (one or two "
                   "sentences) and one item per line you judged yourself (`how` `judgement`) and per ticked strategy; the tools write "
                   "the items of every line they judge or report when you hand in (`python tools/report.py "
                   f"plans/{variant}.layout.json` does it at once and lists the lines left to you).") if tool_report else (
        " Put one item per ticked line of criteria, goals and strategies in it, keyed by its id, saying how you checked it and the evidence.")
    return f"""# Your task: design one apartment

You are the designing agent. Everything you need is in this folder; do not read or write outside it, and run no programs other than the tools in `tools/`.

1. Read `MESSAGE.md` first: the architect's message steers every choice the design files leave open.
2. Read `brief.json`, the four files in `design/` (only ticked lines are in force; the numbers in bold are this project's), `protocol.md` (how to write the plan and the report), `tools/README.md` and `zones.md` (extra zone types such as a loggia: draw one only where the message or a ticked line asks for it; if the message asks for a type the list lacks, add a line for it in the same form and say so in your report).
3. {mode_text}
4. Work in `work/`: find room sizes in grid squares with `python tools/cells.py`, check attempts with `python tools/check.py work/<file>.json`, measure them with `python tools/measure.py`. Judge yourself every ticked line no tool covers. {lim} Run each tool as a command of its own from this folder (no `cd`, `&&` or pipes); write and copy files with your file tools, not with shell commands; you need no scripts of your own.
5. Before handing in, look at the picture of the plan with its furniture (`python tools/picture.py`).
6. Write the plan to `plans/{variant}.layout.json` (`shape_id` `{brief.get('id')}`, `variant` `{variant}`) and the design report to `plans/{variant}.design.json` (protocol sections 4 and 5).{report_text}
7. Never relax or invent a requirement. When no valid plan is possible, say which requirements collide, with their numbers, and hand in the best attempt (`outcome` `best attempt`, or `no plan`).
8. Then stop; another agent reviews the plan.

Ticked lines to report on, by id:
- criteria: {', '.join(ids['criteria']) or '(none)'}
- goals: {', '.join(ids['goals']) or '(none)'}
- strategies: {', '.join(ids['strategies']) or '(none)'}
- measures (report the ones you compute in `measures`): {', '.join(ids['measures']) or '(none)'}
{judge_text(files)}"""


def _mode_text(mode: str, brief: dict) -> str:
    ex = brief.get("existing_designs") or []
    return {
        "new": "Design a new plan for this outline.",
        "alternative": ("Design an alternative: a plan that differs clearly from every existing design with role `differ` "
                        f"(in `brief.json` and `existing/`: {', '.join(e.get('name', '?') for e in ex if e.get('role') == 'differ')}), "
                        "following a different organising idea. A mirror image of an existing design is the same design, not an alternative: "
                        "the check prints the cell agreement with each existing design (`EXISTING DESIGNS`), and a drawing is an alternative "
                        "only when it says `distinct from every design to differ from: YES` (agreement below 0.85); hand in only such a drawing "
                        "(H201)."),
        "adapt": ("Adapt the existing design with role `adapt` "
                  f"({', '.join(e.get('name', '?') for e in ex if e.get('role') == 'adapt')}, in `existing/`) as its `instructions` "
                  "in `brief.json` say, keeping what they do not ask to change, and write `\"adapted_from\": \"<its name>\"` into the plan."),
    }[mode]


def fast_prompt(variant: str, mode: str, files: dict, brief: dict, max_checks: int) -> str:
    """The fast designer task (H198, `designer_prompt(..., prompt="fast")`)."""
    ids = ticked_ids(files)
    lim = f"Check at most {max_checks} different drawings; checking the same drawing again is free." if max_checks else ""
    return f"""# Your task: design one apartment (a fast run)

You are the designing agent. Everything you need is in this folder; do not read or write outside it, and run no programs other than the tools in `tools/`. This is a fast run: read only the files named below, and hand in as soon as a check reaches TARGET.

1. Read `MESSAGE.md` first: the architect's message steers every choice the design files leave open.
2. Read `brief.json`, `design/criteria.md`, `design/goals.md` and `design/strategies.md` (only ticked lines are in force; the numbers in bold are this project's), `protocol.md` (how to write the plan and the report), `tools/README.md` and `zones.md` (extra zone types such as a loggia: draw one only where the message or a ticked line asks for it; if the message asks for a type the list lacks, add a line for it in the same form and say so in your report). Do not read `design/measures.md`: the run computes every line of it when you hand in. You need not list the folder; nothing else in it is for you.
3. {_mode_text(mode, brief)}
4. Work in `work/`: start from the sizes table at the end of this task (do its sum first); find other room sizes in grid squares with `python tools/cells.py` and check each drawing with `python tools/check.py work/<file>.json`. Only the check judges a drawing: `measure` is not a check and is not to be used to test a drawing. Judge yourself every ticked line no tool covers. {lim} Run each tool as a command of its own from this folder (no `cd`, `&&` or pipes); write and copy files with your file tools, not with shell commands; you need no scripts of your own.
5. Hand in at the first TARGET. As soon as a check prints `TARGET (...): PASS`, write that drawing unchanged to `plans/{variant}.layout.json` (`shape_id` `{brief.get('id')}`, `variant` `{variant}`) and write `plans/{variant}.design.json` (protocol section 5) with only `outcome` `plan`, your `concept` (two or three sentences), your `message` to the architect (one or two sentences), one item per ticked strategy (`followed`, `not followed` with the reason, or `not applicable`) and one item per line you judged yourself (`how` `judgement`). Then stop at once: no picture, no measure, no `tools/report.py`, no reading the files back. The run checks and measures the plan, fills the report with the tools' items and makes the picture.
6. Never relax or invent a requirement. When no drawing reaches TARGET within the check limit, hand in the best attempt the same way with `outcome` `best attempt` and say in `message` which requirements collide, with their numbers (or `outcome` `no plan` and no plan file).
7. Then stop.

Ticked lines to report on, by id:
- criteria: {', '.join(ids['criteria']) or '(none)'}
- goals: {', '.join(ids['goals']) or '(none)'}
- strategies: {', '.join(ids['strategies']) or '(none)'}
{judge_text(files)}{_upfront(files, brief)}"""


def _upfront(files: dict, brief: dict) -> str:
    """The sizes table and the facade sum of the fast task (H202, `cells.upfront_text`); empty when it cannot be made."""
    from . import cells as CE
    try:
        return "\n" + CE.upfront_text(files, brief)
    except Exception:   # noqa: BLE001  (a brief without an apartment type or a missing table: the task goes out without it)
        return ""


def protocol_text(text: str, prompt: str = "standard") -> str:
    """The run folder's protocol.md from floorplan-designer/protocol.md: unchanged for the standard task; for the fast one
    without the review section (`REVIEW_SECTION` up to the next section), so an edit of the protocol still reaches the
    agent (H198). A protocol without that heading is copied unchanged."""
    if prompt != "fast" or REVIEW_SECTION not in text:
        return text
    a = text.index(REVIEW_SECTION)
    b = text.find("\n## ", a + len(REVIEW_SECTION))
    return text[:a] + (text[b + 1:] if b >= 0 else "")


def reviewer_prompt(variant: str, files: dict, brief: dict, max_checks: int) -> str:
    ids = ticked_ids(files)
    return f"""# Your task: review one apartment plan

You are the reviewing agent. Another agent designed `plans/{variant}.layout.json` for the apartment of `brief.json`; you check it on your own. Everything you need is in this folder; do not read or write outside it, do not change the plan, and run no programs other than the tools in `tools/`.

1. Read `MESSAGE.md` first and judge whether the plan answers it.
2. Read `brief.json`, the four files in `design/` (only ticked lines are in force; the numbers in bold are this project's), `protocol.md`, `tools/README.md` and `zones.md` (the check judges each zone of the plan against its line).
3. Check the plan line by line: with the tools where they fit (`python tools/check.py plans/{variant}.layout.json`, `python tools/measure.py ...`, `python tools/picture.py ...`, `python tools/cells.py`), by your own judgement where they do not. Put your own files in `review/`.
4. Write the review report to `plans/{variant}.review.json` (protocol section 6): `verdict`, `message`, one item per ticked line of criteria and goals keyed by its id with `verdict`, `how` and `evidence`, the measures you computed, and a `summary` of two or three sentences for the architect.
5. Then stop.

Ticked lines to review, by id:
- criteria: {', '.join(ids['criteria']) or '(none)'}
- goals: {', '.join(ids['goals']) or '(none)'}
{judge_text(files)}"""


POINTER = """# Read prompt.md

This folder is the run folder of one floorplan-designer agent. Your task is in `prompt.md`; read `MESSAGE.md` first as it says. Instructions from any CLAUDE.md or AGENTS.md outside this folder do not apply to this task.
"""


def message_text(brief: dict) -> str:
    msg = (brief.get("message") or "").strip()
    return ("# Message to the designer\n\n" + (msg if msg else "(The architect left no message. Follow the design files and the brief.)") + "\n")


def folder_tools(role: str, archive_lookup: bool = True) -> tuple:
    """The tools of a run folder: every tool of `TOOLS` (without the archive lookup when it is off, IN32), and for the
    designer the report tool."""
    return tuple(t for t in TOOLS if archive_lookup or t not in ARCHIVE_TOOLS) + (DESIGNER_TOOLS if role == "designer" else ())


def claude_settings(tools, seal_file=None) -> dict:
    """The permissions of a Claude Code agent in a run folder (H193): what a design run needs and nothing more. The file
    tools (confined to the folder by `--restricted`) and each tool command of the folder, with and without arguments.
    Round 1 showed about three refused calls per Claude run (H190): compound commands with `cd`, here-documents, inline
    Python, `cp`, `sed`, `date`; the task text now asks for one tool command per call and the file tools for files."""
    allow = ["Read", "Write", "Edit", "Glob", "Grep"]
    for t in tools:
        allow += [f"Bash(python tools/{t}.py)", f"Bash(python tools/{t}.py:*)"]
    out = {"permissions": {"allow": allow, "deny": ["WebFetch", "WebSearch"] + TS.DENY_BASH, "defaultMode": "acceptEdits"}}
    if seal_file is not None:            # the folder's tools are checked before every command (`toolseal`)
        out.update(TS.hook_settings(seal_file))
    return out


def seal_file(run_dir) -> Path:
    """The seal of a run folder's tools: a file BESIDE the folder, which the agent in it cannot write."""
    run_dir = Path(run_dir)
    return run_dir.parent / f"{run_dir.name}.seal.json"


def code_dir() -> str:
    """The `src` folder of the code that writes the run folder, which the folder's tools run (a worktree's own code)."""
    return str(Path(__file__).resolve().parents[2])


def write(run_dir, *, role: str, brief: dict, design_dir, variant: str, mode: str, settings: dict, plan_file=None) -> dict:
    """Write the run folder of `role` (designer or reviewer). `plan_file`: the plan the reviewer reviews. `settings`:
    max_checks, tool_timeout_s and `archive_lookup` (default on; off leaves `similar` and `reuse` out, IN32)."""
    run_dir = Path(run_dir)
    if run_dir.exists() and any(run_dir.iterdir()):
        raise FileExistsError(f"the run folder {run_dir} exists and is not empty")
    run_dir.mkdir(parents=True, exist_ok=True)
    src = floorplan_dir()
    files = DF.load(design_dir)
    if files["missing"]:
        raise FileNotFoundError(f"the design folder {design_dir} lacks {', '.join(files['missing'])}")
    (run_dir / "design").mkdir(parents=True, exist_ok=True)
    for f in DF.FILES:
        shutil.copyfile(Path(design_dir) / f"{f}.md", run_dir / "design" / f"{f}.md")
    from . import roomtypes as _RT          # H192: the brief's programme wish written into the run's table Room types
    crit = run_dir / "design" / "criteria.md"
    text = crit.read_bytes().decode("utf-8")
    if _RT.wish_text(text, brief)[0] != text:
        crit.write_bytes(_RT.wish_text(text, brief)[0].encode("utf-8"))
        files = DF.load(run_dir / "design")
    prompt = settings.get("prompt") or "standard"
    if prompt not in PROMPTS:
        raise ValueError(f"prompt must be one of {PROMPTS}")
    fast = prompt == "fast" and role == "designer"
    if fast:           # H198: the fast designer's protocol without the review section, built from the same file
        _write(run_dir / "protocol.md", protocol_text((src / "protocol.md").read_bytes().decode("utf-8"), "fast"))
    else:
        shutil.copyfile(src / "protocol.md", run_dir / "protocol.md")      # toolbox.md stays in the repo (2026-11-22)
    own = Path(design_dir) / "zones.md"
    shutil.copyfile(own if own.is_file() else src / "zones.md", run_dir / "zones.md")
    _dump(run_dir / "brief.json", brief)
    _write(run_dir / "MESSAGE.md", message_text(brief))
    wd = "work" if role == "designer" else "review"
    max_checks = int(settings.get("max_checks") or 0)
    tool_timeout_s = float(settings.get("tool_timeout_s") or 90)
    lookup = settings.get("archive_lookup", True) is not False
    tools = folder_tools(role, lookup)
    _dump(run_dir / "tools" / "settings.json", {"role": role, "python": sys.executable, "src": code_dir(), "work_dir": wd,
                                                 "max_checks": max_checks, "tool_timeout_s": tool_timeout_s, "variant": variant,
                                                 "archive_lookup": lookup, **({"prompt": "fast"} if fast else {}),
                                                 **({"furniture_set": settings["furniture_set"]} if settings.get("furniture_set") else {})})
    for t in tools:
        _write(run_dir / "tools" / f"{t}.py", WRAPPER.replace("{tool}", t))
    _write(run_dir / "tools" / "README.md", tools_readme(role, max_checks, tool_timeout_s, tools, fast=fast))
    _dump(run_dir / "tools" / CLAUDE_SETTINGS, claude_settings(tools, seal_file(run_dir)))
    for e in brief.get("existing_designs") or []:
        if isinstance(e.get("layout"), dict):
            _dump(run_dir / "existing" / f"{e.get('name', 'design')}.layout.json",
                  dict({"shape_id": brief["id"], "variant": e.get("name"), "concept": e.get("concept")}, **e["layout"]))
    (run_dir / "plans").mkdir(exist_ok=True)
    (run_dir / wd).mkdir(exist_ok=True)
    if role == "designer":
        _write(run_dir / "prompt.md", designer_prompt(variant, mode, files, brief, max_checks, tool_report="report" in tools,
                                                      prompt=prompt))
    else:
        if plan_file is None:
            raise ValueError("a reviewer folder needs the plan")
        shutil.copyfile(plan_file, run_dir / "plans" / f"{variant}.layout.json")
        _write(run_dir / "prompt.md", reviewer_prompt(variant, files, brief, max_checks))
    _write(run_dir / "CLAUDE.md", POINTER)
    _write(run_dir / "AGENTS.md", POINTER)
    sealed = TS.sealed_files(run_dir)       # the tools as written: read-only, and their sha256 beside the folder
    TS.lock(sealed)
    TS.write(seal_file(run_dir), run_dir, sealed)
    return {"run_dir": str(run_dir), "role": role, "ticked": ticked_ids(files), "tools": list(tools)}
