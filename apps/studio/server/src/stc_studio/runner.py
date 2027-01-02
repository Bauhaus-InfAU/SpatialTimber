"""The runner of one studio job (DESIGN.md section 3, "Runner"):

    python -m stc_studio.runner <job folder>

1. status `working`; the job's agent runs in `agent/` (`floorplan.agents.start`: stdin closed, own process group, no
   window, output into `logs/agent.log`), ended on `stop.request` or at the job's time limit;
2. the plans of the job's apartments (`agent/plans/<apt>/<A|B|C>.layout.json`; a plan of another apartment is listed as
   a problem and dropped), `report.json`, `report.md` with its pictures and `options.json` are taken into `result/`; the
   report's `designs` are split into `result/plans/<apt>/<k>.design.json`;
3. only for a design or archive job with plans whose record asks for it (`review: true`, off by default, decision
   DP25): `reviewer/` is written, status `reviewing`, one reviewer for the whole job; its `review.json` `reviews` are
   split into `<k>.review.json`; without it the job goes from its agent straight to measuring;
4. status `measuring`: per plan the steps of `floorplan.run._finish` (measures, check, picture; with a review also the
   comparison of the two reports) with the apartment's brief and the job's four files;
5. brief jobs: `result/brief_changes.json`, the line changes between `brief.start/` and `agent/brief/` (a file other
   than the four is listed as a problem and dropped);
6. no `report.json`: the runner writes one (`asked` the summary, `summary` the agent's last message);
7. final status `done` (also without a plan; the report says why), `failed` (agent error, usage or credit stop, time
   limit, runner error; with the reason) or `stopped`; `run.json` `summary`: plans, verdicts, cost, wall time, problems.

Attempts (2026-10-20, job_protocol.md section 11): `collect` also takes the agent's attempts
(`agent/attempts/<apt>/<n>.layout.json` with the words of the report's `attempts`) into `result/attempts.json`, each
well formed one copied and drawn (`<n>.drawing.json`) for the sheet (`collect_attempts`).

Asking the architect (decision AP19): when the agent ends its turn with `agent/question.json` (job_protocol.md section 6), the
runner records the question in `questions.json` with the agent's session id, sets the status `asking` and ends: no
process runs and the queue place is free. The architect's answer (`jobs.answer`) puts the job back into the queue; its next
runner resumes the same conversation (`--resume <session>`, in the same folder) with the answer as the next message, in
the time the agent has left (the time limit pauses while it asks), and the job goes on as above. At most 5 questions per
job. The runs of the agent are the steps `agent`, `agent.2`, ... with their logs `logs/agent.log`, `logs/agent.2.log`, ...

Reuse (decision AP22, ARCHIVE.md section 1.6): every plan of an `archive` job gets its `source` block
recomputed here, after the agent's turn and before a review or the measures, from the candidate files of its apartment
(`agent/apts/<apt>/**/*.candidate.json`), the plan and what was frozen at confirm (`frozen/`, outside the agent's
reach): `changed` is false only when the plan's cells, legend and doors equal the placed candidate's and its drawing
the candidate is one the job's reuse tool wrote (the copies its wrapper keeps in `frozen/candidates/`, out of the
agent's reach; the direct placement's own folder for the placer); a `source` naming no such candidate becomes `new` (its `adapted_from` kept). When the agent changed
its tools or their settings (`frozen/tools.json`), the run lists it as a problem and no plan of the job keeps a source. A plan of a design job carries no `source`. An `archive_check` job
first runs the archive's health check (read only) into `result/health.json` (a copy in the agent's folder).

Agent-written scripts and tools (decision DP23, STEP2.md section 5): after a brief or research job (the
kinds that go online and have no command tool) every file with a code extension the agent left in `agent/` is removed
and listed as a problem. A number the agent marks as computed by its own script (`how: "script"`, `script: {name,
run}`: the design reports' `items` and `measures_how`, an analytics report's `values`) is checked against the runs the
wrapper `tools/script.py` recorded in `frozen/scripts/<name>/<run>/` (out of the agent's reach): a run that exists and
ended with exit code 0 is copied to `result/scripts/<name>/<run>/` and the claim gets its sha256; any other claim
becomes the agent's judgement with the problem "script run not found" (or the run's exit code). The measuring step also
runs the project's tools frozen for the job on every plan (`<k>.ptools.json`, `toolbox.run_on_plans`), and a tool
proposal (`agent/tool_proposal.json`) gets its automatic checks (`toolbox.check_proposal`, `result/tool/`); its card
follows when the job has ended done (no review step, decision AP23).

Moving walls (decision AP14, STEP3.md section 3): for a design job the architect allowed to move walls, the step
`walls` after the agent's turn and before `collect` applies every `agent/walls/<A|B|C>.json` again to the job's frozen
copy of its subdivision (`walls_step`), derives the briefs itself and writes `result/walls/<letter>/` per kept option;
`collect` gives each plan of such an option the runner's brief of it (`result/plans/<apt>/<letter>.brief.json`), so
`measure` measures, checks and pictures it on that brief (`jobfolder.plan_brief_file`), never on a file the agent could
edit; a plan of a dropped option is never copied. `run.json` `summary.walls`: the kept options and what they change. A
job without the permission has its `walls/` folder listed as a problem and ignored.

`run.json` (this runner only): the commands, the steps with their agent, model, effort (decision AP25), times and costs,
the problems, the summary, and the
dependency `stamp` taken at the job's start (`stc.deps.check.stamp_cached`).
`questions.json` (this runner adds a question and marks it resumed; the server records the answer while the job asks):
`{format, job, questions: [{n, asked, question, options: [{key, title, text, picture}], then, about, session, step,
answer: {key, title, text, at, via, turn, architect} | null, resumed}]}`; an option's picture is copied to
`result/questions/Q<n>/<key>.png`.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path

from stc.floorplan import agents as AG
from stc.floorplan import designfiles as DF
from stc.floorplan import run as RN
from . import adaptfast as AF
from . import architect as AR
from . import agentenv as AE
from . import agentshell as ASH
from . import jobfolder as JF
from . import queue as Q

FORMAT = "stc-studio-run@1"
REPORT_FORMAT = "studio-job-report@1"
REVIEW_FORMAT = "studio-job-review@1"
OPTIONS_FORMAT = "studio-options@1"
CHANGES_FORMAT = "stc-studio-brief-changes@1"
QUESTIONS_FORMAT = "stc-studio-job-questions@1"
QUESTIONS = "questions.json"
MIN_RESUME_S = 300.0       # a resumed agent gets at least this long (or its whole limit, when that is shorter)
APT_KINDS = ("design", "archive")
LETTER_RE = re.compile(r"^([A-C])\.layout\.json$")
KEY_RE = re.compile(r"^[A-F]$")
PIC_RE = re.compile(r"!\[[^\]]*\]\(\s*<?([^)\s>]+)>?")
ATTEMPTS_FORMAT = "stc-studio-attempts@1"
ATTEMPT_RE = re.compile(r"^([1-9][0-9]?)\.layout\.json$")
MAX_ATTEMPTS = 12          # attempts kept per apartment (or walls option); more are listed as a problem


class Stopped(Exception):
    pass


class RunnerError(RuntimeError):
    pass


def now() -> str:
    return Q.now()


def _proc_info(pid: int) -> dict:
    try:
        import psutil
        return {"pid": pid, "create_time": psutil.Process(pid).create_time()}
    except Exception:   # noqa: BLE001
        return {"pid": pid, "create_time": None}


def _stop_requested(d: Path) -> bool:
    return (d / "stop.request").exists()


def _set(d: Path, state: str, **kw) -> dict:
    """A state change of the runner; a stop asked for or already recorded ends the job as stopped instead."""
    cur = Q.read_status(d) or {}
    if cur.get("state") in Q.FINAL:
        raise Stopped(cur.get("error") or "stopped")
    if state not in Q.FINAL and _stop_requested(d):
        raise Stopped("stopped")
    return Q.set_status(d, state, **kw)


def _save(d: Path, run: dict) -> None:
    Q.dump(d / "run.json", run)


def _read_json(p: Path, run: dict, what: str):
    if not p.is_file():
        return None
    try:
        return json.loads(p.read_bytes().decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        run["problems"].append(f"{what} ({p.name}) is not valid JSON and was dropped: {e}")
        return None


# ----------------------------------------------------------------------------------------------------- the agent --

def with_profile(ad: dict, kind: str, walls: bool = False) -> dict:
    """A copy of the adapter with the kind's tools filled in: `{tools}` in an argument, `{disallowed_tools}` as
    arguments, `allowed_tools` (which `agents.argv` expands for `{allowed_tools}`); a design job that may move walls also
    allows its walls tool."""
    prof = JF.profile(kind, walls=walls)
    argv = []
    for x in ad["argv"]:
        if x == "{disallowed_tools}":
            argv += prof["disallowed"]
        else:
            argv.append(x.replace("{tools}", prof["tools"]))
    return dict(ad, argv=argv, allowed_tools=list(prof["allowed"]))


def adapter(job: dict, role: str) -> tuple[dict, str | None]:
    """(adapter with the profile filled in, model) of the job's agent or of its reviewer: Claude Code with the job's
    model, or with the list's reviewer model for a job whose agent is another (Codex credits go to drawing only)."""
    lf = job["agent"].get("list_file")
    if role == "agent":
        ad = AG.get(job["agent"]["name"], lf)
        AG.require_confirmation(ad, bool((job.get("confirmed") or {}).get("codex")))
        return with_profile(ad, job["kind"], walls=job.get("walls") is True), job["agent"].get("model") or AG.default_model(ad)
    rv = AG.load(lf).get("reviewer") or {"agent": "claude-code", "model": "opus"}
    ad = AG.get(rv["agent"], lf)
    AG.require_confirmation(ad, False)
    model = job["agent"].get("model") if job["agent"]["name"] == rv["agent"] else (rv.get("model") or AG.default_model(ad))
    return with_profile(ad, "design"), model


def session_of(log: Path) -> str | None:
    """The session id a Claude Code agent reports in its stream (the last one given), or None."""
    sid = None
    if Path(log).is_file():
        for line in Path(log).read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(ev, dict) and isinstance(ev.get("session_id"), str) and ev["session_id"]:
                sid = ev["session_id"]
    return sid


def step_key(role: str, n: int = 1) -> str:
    return role if n == 1 else f"{role}.{n}"


def effort_args(ad: dict, job: dict, role: str, run: dict | None = None) -> tuple[list[str], str | None]:
    """(the effort arguments, the level passed) of one run (decision AP25): the job's level in the adapter's
    `effort_argv` (Claude Code `--effort <level>`, Codex `-c model_reasoning_effort=<level>`); the reviewer gets the
    same level when its agent takes it. Nothing for an agent without levels or a job without one (it runs at the
    model's default); a level the agent does not take is not passed and noted in `run.json`'s problems."""
    levels = [x for x in ad.get("efforts") or [] if isinstance(x, str)]
    eff = (job.get("agent") or {}).get("effort")
    if eff is not None and eff not in levels:
        if role == "agent" and run is not None:
            run["problems"].append(f"the effort {eff!r} is not a level of agent {ad.get('name')!r}; it ran at its own default")
        eff = None
    if eff is None or not ad.get("effort_argv"):
        return [], None
    return [a.replace("{effort}", eff) for a in ad["effort_argv"]], eff


def argv_template(ad: dict, job: dict, role: str, *, session: str | None = None, resume: bool = False,
                  run: dict | None = None) -> tuple[list[str], str | None]:
    """(the adapter's argv with {session_argv} and {effort_argv} filled, ready for `agents.argv`; the level passed).
    The session: `new` with `session` for the agent's first run of a job that may ask the architect, `resume` after their answer,
    else `none`; each part is appended when the adapter has no place for it."""
    sargv = ad.get("session_argv") or {}
    use = "resume" if resume else "new"
    if role == "agent" and job.get("can_ask") and session and sargv.get(use):
        extra = [a.replace("{session}", session) for a in sargv[use]]
    else:
        extra = list(sargv.get("none") or [])
    argv_t = [y for x in ad["argv"] for y in (extra if x == "{session_argv}" else [x])]
    if "{session_argv}" not in ad["argv"]:
        argv_t += extra
    eargv, effort = effort_args(ad, job, role, run)
    argv_t = [y for x in argv_t for y in (eargv if x == "{effort_argv}" else [x])]
    if "{effort_argv}" not in ad["argv"]:
        argv_t += eargv
    return argv_t, effort


def run_agent(d: Path, job: dict, run: dict, role: str, *, n: int = 1, prompt: str | None = None, session: str | None = None,
              resume: bool = False, limit_s: float | None = None) -> dict:
    """One run of the job's agent (or of its reviewer) to its end. The agent's first run starts a conversation that can be
    resumed (`session_argv.new` with `session`) when the job may ask the architect; a resumed run (`resume`) continues it with
    `prompt` as the next message; any other run keeps no session (`session_argv.none`)."""
    cwd = d / ("agent" if role == "agent" else "reviewer")
    ad, model = adapter(job, role)
    key = step_key(role, n)
    log, last = d / "logs" / f"{key}.log", d / "logs" / f"{key}.last.md"
    argv_t, effort = argv_template(ad, job, role, session=session, resume=resume, run=run)
    cmd = AG.argv(dict(ad, argv=argv_t), model=model, prompt=prompt or JF.START_PROMPT, prompt_file=cwd / "prompt.md", run_dir=cwd,
                  last_message=last, role=role)
    shell = ASH.for_job(d, job, role, ad, ASH.tools_of(cmd))     # the studio's command policy as this agent's Bash rule
    if shell is not None:
        cmd = ASH.apply(cmd, shell)
    else:                          # the fixed prefixes decide: the sealed tools are still checked before every command
        seal = ASH.seal_for_job(d, role, ad)
        if seal is not None:
            cmd = cmd + ["--settings", str(seal)]
    step = {"agent": ad["name"], "model": model, "effort": effort, "output": ad.get("output", "plain"), "command": cmd, "started": now(),
            "finished": None, "exit": None, "stopped": False, "timed_out": False, "session": session, "resumed": bool(resume),
            "log": log.name}
    run["steps"][key] = step
    _save(d, run)
    limit = float(limit_s) if limit_s is not None else float(job["limits"]["agent_min"]) * 60
    t0 = time.time()
    from . import owncode as OC
    with OC.own_python_on_path():      # the agent's `python tools/<tool>.py` finds the runner's interpreter, whatever the path
        p, fh = AG.start(cmd, cwd, log, env=AE.for_agent())
    try:
        try:
            _set(d, "working" if role == "agent" else "reviewing", child=dict(_proc_info(p.pid), role=role, log=log.name))
        except Stopped:
            RN.kill_tree(p.pid)
            step["stopped"] = True
        while True:
            try:
                step["exit"] = p.wait(timeout=0.5)
                break
            except subprocess.TimeoutExpired:
                pass
            if _stop_requested(d):
                RN.kill_tree(p.pid)
                step["stopped"] = True
            elif time.time() - t0 > limit:
                RN.kill_tree(p.pid)
                step["timed_out"] = True
    finally:
        fh.close()
    step["stopped"] = step["stopped"] or _stop_requested(d)
    step["finished"] = now()
    step["wall_s"] = round(time.time() - t0, 1)
    step.update(AG.read_output(ad, log, last))
    if ad.get("output") == "claude-stream-json":
        step["session"] = session_of(log) or session      # the id the agent reports is the one to resume
    _save(d, run)
    return step


def failure(step: dict, job: dict) -> str | None:
    """Why the agent's step failed, in plain words, or None."""
    if step.get("timed_out"):
        return f"the agent reached its time limit ({float(job['limits']['agent_min']):g} min)"
    if step.get("stop"):
        return f"the agent stopped on a usage or credit limit: {step.get('error')}"
    if step.get("error"):
        return f"the agent failed: {step['error']}" + (f" (exit code {step['exit']})" if step.get("exit") else "")
    if step.get("exit") not in (0, None):
        return f"the agent ended with exit code {step['exit']}"
    return None


# ---------------------------------------------------------------------------------------------- the agent's files --

def _inside(root: Path, rel: str) -> Path | None:
    if not isinstance(rel, str) or not rel.strip() or "://" in rel:
        return None
    f = (root / rel).resolve()
    r = root.resolve()
    return f if r in f.parents and f.is_file() else None


def options_problems(doc) -> list[str]:
    if not isinstance(doc, dict):
        return ["options.json must be a JSON object"]
    out = []
    if not isinstance(doc.get("question"), str) or not doc["question"].strip():
        out.append("the question is empty")
    opts = doc.get("options")
    if not isinstance(opts, list) or not 2 <= len(opts) <= 6:
        out.append("give 2 to 6 options")
        return out
    keys = []
    for k, o in enumerate(opts):
        if not isinstance(o, dict):
            out.append(f"option {k + 1} is not an object")
            continue
        if not isinstance(o.get("key"), str) or not KEY_RE.match(o["key"]):
            out.append(f"option {k + 1}: key must be one of A to F")
        keys.append(o.get("key"))
        if not isinstance(o.get("title"), str) or not o["title"].strip():
            out.append(f"option {k + 1}: the title is empty")
        if o.get("picture") is not None and not isinstance(o.get("picture"), str):
            out.append(f"option {k + 1}: picture must be a path or null")
    if len(set(keys)) != len(keys):
        out.append("the option keys must differ")
    if doc.get("about") is not None and not isinstance(doc.get("about"), dict):
        out.append("about must be an object or null")
    return out


def collect(d: Path, job: dict, run: dict, walls: dict | None = None) -> dict:
    """The agent's plans, options and report.md into result/; returns {apartment: [letters]}. With `walls` (what
    `walls_step` kept and dropped, STEP3.md section 3) a plan of a dropped option is dropped with it, and a plan of a kept
    option gets the runner's brief of its option as `result/plans/<apt>/<letter>.brief.json` (its `shape_id` that
    brief's id), with a problem when the agent drew it on a brief of other walls."""
    agent, res = d / "agent", d / "result"
    apts = [a["id"] for a in job.get("apartments") or []]
    plans: dict = {}
    pdir = agent / "plans"
    tampered = JF.changed_tools(d)
    if tampered:
        run["problems"].append("the agent changed its tools or their settings (" + ", ".join(tampered[:8])
                               + "); no plan of this job keeps a source from the archive or the project")
    trusted = not tampered
    if pdir.is_dir():
        for f in sorted(pdir.rglob("*.layout.json")):
            rel = f.relative_to(pdir).as_posix()
            parts = rel.split("/")
            m = LETTER_RE.match(parts[-1]) if len(parts) == 2 else None
            if job["kind"] not in APT_KINDS:
                run["problems"].append(f"plans/{rel} was dropped: a {job['kind']} job draws no plans")
                continue
            if not m:
                run["problems"].append(f"plans/{rel} was dropped: a plan is written as plans/<apartment>/<A, B or C>.layout.json")
                continue
            if parts[0] not in apts:
                run["problems"].append(f"plans/{rel} was dropped: {parts[0]} is not an apartment of this job")
                continue
            if walls and m.group(1) in walls.get("dropped", ()):
                run["problems"].append(f"plans/{parts[0]}/{m.group(1)} was dropped with option {m.group(1)}")
                continue
            plan = _read_json(f, run, f"the plan plans/{rel}")
            if not isinstance(plan, dict):
                if plan is not None:
                    run["problems"].append(f"plans/{rel} was dropped: not a JSON object")
                continue
            if walls and m.group(1) in walls.get("kept", {}):
                option_brief(d, run, parts[0], m.group(1), walls["kept"][m.group(1)])
            brief = json.loads(JF.plan_brief_file(d, parts[0], m.group(1)).read_text(encoding="utf-8"))
            plan["shape_id"] = brief.get("id")
            plan["variant"] = f"{job['id']}-{m.group(1)}"
            if job["kind"] == "archive":
                plan["source"] = recompute_source(d, job, run, parts[0], m.group(1), plan, brief, trusted=trusted)
            elif "source" in plan:
                run["problems"].append(f"plans/{rel}: the source block was dropped (only plans of archive jobs come from a source)")
                plan.pop("source", None)
            Q.dump(res / "plans" / parts[0] / f"{m.group(1)}.layout.json", plan)
            plans.setdefault(parts[0], []).append(m.group(1))
    for k in sorted((walls or {}).get("kept") or {}):
        for apt in apts:
            if k not in plans.get(apt, []):
                run["problems"].append(f"option {k} has no plan of {apt} (every apartment of the job gets a plan in every option)")
    opts = _read_json(agent / "options.json", run, "the options")
    if opts is not None:
        probs = options_problems(opts)
        if probs:
            run["problems"].append("options.json was dropped: " + "; ".join(probs))
        else:
            out = []
            for o in opts["options"]:
                pic = None
                if o.get("picture"):
                    src = _inside(agent, o["picture"])
                    if src is not None and src.suffix.lower() == ".png":
                        pic = f"options/{o['key']}.png"
                        (res / "options").mkdir(parents=True, exist_ok=True)
                        shutil.copyfile(src, res / pic)
                    else:
                        run["problems"].append(f"the picture {o['picture']} of option {o['key']} is not a PNG in the job folder")
                out.append({"key": o["key"], "title": o["title"].strip(), "text": str(o.get("text") or "").strip(), "picture": pic})
            Q.dump(res / "options.json", {"format": OPTIONS_FORMAT, "job": job["id"], "question": opts["question"].strip(),
                                          "options": out, "about": opts.get("about")})
    md = agent / "report.md"
    if md.is_file():
        text = md.read_bytes().decode("utf-8", errors="replace")
        res.mkdir(parents=True, exist_ok=True)
        (res / "report.md").write_bytes(text.encode("utf-8"))
        for rel in PIC_RE.findall(text):
            src = _inside(agent, rel)
            if src is None or src.suffix.lower() != ".png":
                if "://" not in rel:
                    run["problems"].append(f"report.md links the picture {rel}, which is not a PNG in the job folder")
                continue
            dst = res / src.relative_to(agent.resolve()).as_posix()
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dst)
    collect_attempts(d, job, run, walls)
    return plans


def _words(v, limit: int = 700) -> str | None:
    """An attempt's words as one plain text: a string, or a list of strings joined with "; "; else None."""
    if isinstance(v, list):
        v = "; ".join(str(x).strip() for x in v if isinstance(x, (str, int, float)) and str(x).strip())
    if isinstance(v, str) and v.strip():
        return v.strip()[:limit]
    return None


def collect_attempts(d: Path, job: dict, run: dict, walls: dict | None = None) -> dict | None:
    """The agent's attempts (job_protocol.md section 11; 2026-10-20, H085): every `agent/attempts/<apt>/<n>.layout.json`
    (`<apt>@<letter>` for an attempt on a kept walls option's new outline) with the words of the report's `attempts`
    (`{<apt>: [{n, tried, worked, did_not_work}]}`), in the order of `n`, into `result/attempts.json`
    (`{format, job, apartments: {<apt>: [{n, tried, worked, did_not_work, plan, drawing, problem}]}}`). An attempt whose
    plan is a plan of the apartment (`edits.malformed`: the form of protocol 4 on the outline of its brief) is copied to
    `result/attempts/<apt>/<n>.layout.json` and drawn as the canvas draws a plan (`studio.designs.drawing` with the
    doors' details), `<n>.drawing.json`, which the sheet shows as its picture; a malformed one is listed with its words,
    no picture and the reason (`problem`); words without a plan file are listed without a picture. At most
    `MAX_ATTEMPTS` per apartment. None (nothing written) for a job that draws no plans or left no attempt."""
    if job.get("kind") not in APT_KINDS:
        return None
    agent, res = d / "agent", d / "result"
    adir = agent / "attempts"
    rep = Q.load(agent / "report.json")
    said = rep.get("attempts") if isinstance(rep, dict) and isinstance(rep.get("attempts"), dict) else {}
    if not adir.is_dir() and not said:
        return None
    apts = [a["id"] for a in job.get("apartments") or []]
    kept = (walls or {}).get("kept") or {}
    files: dict = {}
    for f in sorted(adir.rglob("*.layout.json")) if adir.is_dir() else []:
        parts = f.relative_to(adir).as_posix().split("/")
        m = ATTEMPT_RE.match(parts[-1]) if len(parts) == 2 else None
        if not m:
            run["problems"].append(f"attempts/{'/'.join(parts)} was left out: an attempt is attempts/<apartment>/<n>.layout.json")
            continue
        files.setdefault(parts[0], {})[int(m.group(1))] = f
    out: dict = {}
    for folder in sorted(set(files) | {k for k in said if isinstance(k, str)}):
        apt, _, letter = folder.partition("@")
        if apt not in apts:
            run["problems"].append(f"attempts/{folder} was left out: {apt} is not an apartment of this job")
            continue
        if letter and letter not in kept:
            run["problems"].append(f"attempts/{folder} was left out: option {letter} was not kept")
            continue
        brief_f = (res / "walls" / letter / "briefs" / f"{apt}.json") if letter else (agent / "apts" / apt / "brief.json")
        brief = Q.load(brief_f) or {}
        words = {}
        listed = said.get(folder) if isinstance(said.get(folder), list) else []
        for w in listed:
            if isinstance(w, dict) and isinstance(w.get("n"), int) and not isinstance(w.get("n"), bool):
                words[w["n"]] = w
        ns = sorted(set(words) | set(files.get(folder, {})))
        if len(ns) > MAX_ATTEMPTS:
            run["problems"].append(f"attempts of {folder}: {len(ns)} attempts; the first {MAX_ATTEMPTS} are kept")
            ns = ns[:MAX_ATTEMPTS]
        rows = []
        for n in ns:
            w = words.get(n) or {}
            row = {"n": n, "tried": _words(w.get("tried") or w.get("idea")), "worked": _words(w.get("worked")),
                   "did_not_work": _words(w.get("did_not_work") or w.get("result")), "plan": None, "drawing": None, "problem": None}
            f = files.get(folder, {}).get(n)
            if f is None:
                row["problem"] = f"no plan file attempts/{folder}/{n}.layout.json"
                rows.append(row)
                continue
            try:
                plan = json.loads(f.read_text(encoding="utf-8"))
            except (OSError, ValueError) as e:
                plan, row["problem"] = None, f"the plan is not readable JSON ({type(e).__name__})"
            if plan is not None:
                if not isinstance(plan, dict):
                    row["problem"] = "the plan is not a JSON object"
                else:
                    try:
                        from stc.floorplan import zones as Z
                        from . import edits as ED
                        probs = ED.malformed(brief, plan, Z.load_for(agent))
                    except Exception as e:   # noqa: BLE001  (a plan the check cannot read is malformed)
                        probs = [f"the plan could not be read: {type(e).__name__}: {e}"]
                    if probs:
                        row["problem"] = "; ".join(probs[:3])
                    else:
                        base = res / "attempts" / folder
                        Q.dump(base / f"{n}.layout.json", plan)
                        row["plan"] = f"attempts/{folder}/{n}.layout.json"
                        try:
                            from stc.floorplan import drawing as SD
                            from . import designs as DS
                            dr = DS.with_door_details(plan, SD.drawing(brief, plan))
                        except Exception as e:   # noqa: BLE001
                            dr = {"placed": False, "why": f"the plan could not be drawn: {type(e).__name__}: {e}"}
                        if dr.get("placed"):
                            Q.dump(base / f"{n}.drawing.json", dr)
                            row["drawing"] = f"attempts/{folder}/{n}.drawing.json"
                        else:
                            row["problem"] = dr.get("why") or "the plan could not be drawn"
            rows.append(row)
        if rows:
            out[folder] = rows
    if not out:
        return None
    doc = {"format": ATTEMPTS_FORMAT, "job": job["id"], "apartments": out}
    Q.dump(res / "attempts.json", doc)
    return doc


# ------------------------------------------------------------------------------------------ the source (AP22) --

def _same_plan(a: dict, b: dict) -> bool:
    """The plan's cells, legend and doors equal the other's (doors in any order)."""
    def doors(x):
        return sorted(json.dumps(dd, sort_keys=True) for dd in (x.get("doors") or []) if isinstance(dd, dict))
    return (isinstance(a, dict) and isinstance(b, dict) and list(a.get("grid") or []) == list(b.get("grid") or [])
            and (a.get("legend") or {}) == (b.get("legend") or {}) and doors(a) == doors(b) and bool(a.get("grid")))


def candidates_of(d: Path, apt: str, job: dict | None = None) -> list[dict]:
    """The candidate files the job's reuse tool wrote for `apt` (ARCHIVE.md section 5.3), oldest first: the copies its
    wrapper kept in `frozen/candidates/<apt>/` (out of the agent's reach), and for the direct placement (no agent) its
    own `apts/<apt>/work/reuse/`."""
    roots = [d / "frozen" / "candidates" / apt]
    if job is not None and (job.get("agent") or {}).get("name") == "placer":
        roots.append(d / "agent" / "apts" / apt)
    files = [f for r in roots if r.is_dir() for f in r.rglob("*.candidate.json")]
    out = []
    for f in sorted(files, key=lambda x: (x.stat().st_mtime_ns, str(x))):
        c = Q.load(f)
        if isinstance(c, dict) and isinstance(c.get("source"), dict) and isinstance(c.get("plan"), dict):
            out.append(c)
    return out


def _names(c: dict, claimed: dict) -> bool:
    src = c["source"]
    if claimed.get("kind") == "archive" and src.get("kind") == "archive":
        return bool(claimed.get("drawing")) and claimed.get("drawing") == src.get("drawing") and claimed.get("sym", src.get("sym")) == src.get("sym")
    if claimed.get("kind") == "project" and src.get("kind") == "project":
        return bool(claimed.get("design")) and claimed.get("design") == src.get("design") and claimed.get("sym", src.get("sym")) == src.get("sym")
    return False


def recompute_source(d: Path, job: dict, run: dict, apt: str, k: str, plan: dict, brief: dict, trusted: bool = True) -> dict:
    """The `source` block of plan `k` of `apt` as the studio keeps it (never the agent's claim): see the module text."""
    claimed = plan.get("source") if isinstance(plan.get("source"), dict) else None
    cands = candidates_of(d, apt, job) if trusted else []
    base = None
    if claimed:
        base = next((c for c in reversed(cands) if _names(c, claimed)), None)
    if base is None:
        base = next((c for c in reversed(cands) if _same_plan(plan, c["plan"])), None)
    if base is None:
        if claimed and claimed.get("kind") in ("archive", "project"):
            run["problems"].append(f"plans/{apt}/{k}: its source names no candidate of this job's reuse runs; it is recorded as a new design")
        return {"kind": "new", "adapted_from": plan.get("adapted_from"), "changed": None}
    src = json.loads(json.dumps(base["source"]))
    src["candidate"] = base.get("id")
    changed = not _same_plan(plan, base["plan"])
    if src.get("kind") == "project" and not any(isinstance(x, dict) and x.get("id") == src.get("design")
                                                for x in Q.load(d / "frozen" / "project_designs.json") or []):
        run["problems"].append(f"plans/{apt}/{k}: its candidate names {src.get('design')}, which is no design of the project at confirm; "
                               "it is recorded as a new design")
        return {"kind": "new", "adapted_from": plan.get("adapted_from"), "changed": None}
    src["changed"] = changed
    if changed and plan.get("adapted_from") is None:
        src["adapted_from"] = base.get("id")
    return src


# ---------------------------------------------------------------------------- the walls of a job (step 3) --

WALLS_LETTERS = ("A", "B", "C")
WALLS_FILE_RE = re.compile(r"^([A-C])\.json$")
PROPOSAL_FORMAT = "stc-studio-walls-proposal@1"


def _sha_file(p: Path) -> str | None:
    import hashlib
    try:
        return hashlib.sha256(Path(p).read_bytes()).hexdigest()
    except OSError:
        return None


def tool_hashes() -> dict:
    """The sha256 of the files the walls and the briefs are made with (`proposal.json` `tools`, STEP3.md section 3)."""
    here = Path(__file__).resolve().parent
    return {"subedit": _sha_file(here / "subedit.py"), "briefs": _sha_file(Path(__import__("stc.floorplan.apartment_briefs", fromlist=["apartment_briefs"]).__file__))}


def walls_step(d: Path, job: dict, run: dict) -> dict | None:
    """The step `walls` after the agent's turn and before `collect` (STEP3.md section 3), for a design job that may move
    walls: every `agent/walls/<A|B|C>.json` applied again with `subedit.agent_apply` to the job's frozen subdivision
    and export (`frozen/walls/from/`, never the agent's files), its briefs derived again (`subedit.derive_briefs`, as
    `project.save_edited` checks them), and per kept option `result/walls/<letter>/` written: `walls.json` (the steps
    in `subedit`'s form, the agent's reasons cut to their lengths), `proposal.json`, `briefs/<apartment>.json` for every
    apartment of the job (id `<job>-<letter>-<apartment>`) and `floor<n>.png` per changed floor. A refused step drops the
    option (its plans are dropped in `collect`); a file that moves nothing keeps today's walls; any other file in
    `walls/` is listed and ignored. Returns `{kept: {letter: {keys, changed}}, dropped: [letters], today: [letters]}`,
    None for a job without walls (whose `walls/` folder, if its agent wrote one, is listed and ignored)."""
    agent = d / "agent"
    wdir = agent / "walls"
    if not (job.get("walls") is True and job.get("kind") == "design"):
        if wdir.exists():
            run["problems"].append("walls/ was ignored: only a design job the architect allowed to move walls may move them")
        return None
    out: dict = {"kept": {}, "dropped": [], "today": []}
    files = {}
    for x in sorted(wdir.iterdir()) if wdir.is_dir() else []:
        m = WALLS_FILE_RE.match(x.name)
        if m and x.is_file():
            files[m.group(1)] = x
        elif not (x.name == JF.WALLS_README and x.is_file()) and not (x.is_dir() and (x.name == "now" or x.name in WALLS_LETTERS)):
            run["problems"].append(f"walls/{x.name} was ignored: an option's walls are walls/A.json, walls/B.json or walls/C.json")
    run["walls"] = {}
    if not files:
        return out
    from . import project as PJ
    from . import subedit as SE
    t0 = time.time()
    frozen = d / "frozen" / "walls" / "from"
    sub, doc = Q.load(frozen / "subdivision.json"), Q.load(frozen / "export.json")
    if not isinstance(sub, dict) or not isinstance(doc, dict):
        run["problems"].append("the job's copy of its subdivision (frozen/walls/from/) is missing: every walls option was dropped")
        out["dropped"] = sorted(files)
        return out
    frm = job.get("subdivision")
    apts_from = list(sub.get("apartments") or [])
    ids = [a["id"] for a in job.get("apartments") or []]
    units = {a: {"floor": f, "unit": u} for a, (f, u) in SE.job_units(sub, ids).items()}
    had =[a["id"] for a in apts_from if a["id"] not in (sub.get("unassigned") or [])]
    base_keys = {a["id"]: a.get("outline_key") for a in job.get("apartments") or []}
    pid = (Q.load(d.parent.parent / PJ.PROJECT_FILE) or {}).get("id") or "project"
    before = {(fl.get("floor"), str(u.get("id"))): u for fl in sub.get("floors") or [] for u in fl.get("units") or []}
    hashes = tool_hashes()
    for k, f in sorted(files.items()):
        name = f"walls/{k}.json"
        wd = _read_json(f, run, f"the walls of option {k}")
        if wd is None:
            out["dropped"].append(k)
            continue
        try:
            a = SE.agent_apply(sub, doc, wd, units, frm=frm, name=name)
        except Exception as e:   # noqa: BLE001  (a walls file the studio cannot apply drops its option, not the job)
            run["problems"].append(f"{name} was dropped: it could not be applied ({e})")
            out["dropped"].append(k)
            continue
        if a["problems"]:
            run["problems"].append(f"{name} was dropped: " + "; ".join(a["words"]))
            out["dropped"].append(k)
            continue
        r = a["result"]
        if not r["changed"]:
            run["problems"].append(f"{name} moves nothing; option {k} keeps today's walls")
            out["today"].append(k)
            continue
        der = SE.derive_briefs(r["doc"], apts_from, pid, had=had, changed=r["changed"])
        lost = [x for x in ids if x not in der["briefs"]]
        if der["problems"] or lost:
            why = der["problems"][0] if der["problems"] else f"{', '.join(lost)} would get no brief"
            run["problems"].append(f"{name} was dropped: {why}")
            out["dropped"].append(k)
            continue
        rows = []
        for x in r["apartments"]:
            if x["id"] in ids:
                u0 = before.get((x["floor"], str(x["unit"]))) or {}
                rows.append({"id": x["id"], "floor": x["floor"], "type": x.get("type"), "area_before": u0.get("area"),
                             "area_after": x.get("area"), "range": x.get("range"),
                             "outline": der["keys"][x["id"]] != base_keys.get(x["id"]), "entrance_moved": x["entrance_moved"]})
        keys = {x: der["keys"][x] for x in ids}
        res = d / "result" / "walls" / k
        if res.exists():
            shutil.rmtree(res)
        Q.dump(res / "walls.json", dict(SE.walls_doc(frm, a["ops"]), why=SE.cut(a["why"], SE.MAX_WHY),
                                       apartments={x: SE.cut(s, SE.MAX_REASON) for x, s in a["apartments"].items()}))
        Q.dump(res / "proposal.json", {"format": PROPOSAL_FORMAT, "job": job["id"], "option": k, "from": frm,
                                       "changed": list(r["changed"]), "outline_changed": [x["id"] for x in rows if x["outline"]],
                                       "entrances_moved": [x["id"] for x in rows if x["entrance_moved"]], "apartments": rows,
                                       "keys": keys, "floors": r["floors"], "tools": hashes})
        for x in ids:
            b = dict(der["briefs"][x], id=f"{job['id']}-{k}-{x}", project=pid)
            b.pop("message", None)
            Q.dump(res / "briefs" / f"{x}.json", b)
        for fl in r["floors"]:
            try:
                SE.floor_picture(r["sub"], r["doc"], units, fl["floor"], res / f"floor{fl['floor'] + 1}.png", before=sub,
                                 title=f"{job['id']} option {k} on {frm}, floor {fl['floor'] + 1}: before dashed, after solid")
            except Exception as e:   # noqa: BLE001
                run["problems"].append(f"the picture of option {k}, floor {fl['floor'] + 1} failed: {e!r}")
        out["kept"][k] = {"keys": keys, "changed": list(r["changed"])}
        run["walls"][k] = {"changed": list(r["changed"])}
    run["steps"]["walls"] = {"agent": None, "started": now(), "finished": now(), "wall_s": round(time.time() - t0, 1),
                             "kept": sorted(out["kept"]), "dropped": out["dropped"], "today": out["today"]}
    _save(d, run)
    return out


def option_brief(d: Path, run: dict, apt: str, k: str, kept: dict) -> None:
    """A plan of letter `k` of a kept walls option: `result/plans/<apt>/<k>.brief.json`, a copy of the runner's brief of
    the option (`result/walls/<k>/briefs/<apt>.json`), which `jobfolder.plan_brief_file` then gives to `collect` and
    `measure`; the problem when the agent's `apts/<apt>@<k>/brief.json` has another outline (STEP3.md section 3.4)."""
    from . import project as PJ
    src = d / "result" / "walls" / k / "briefs" / f"{apt}.json"
    dst = d / "result" / "plans" / apt / f"{k}.brief.json"
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)
    mine = Q.load(d / "agent" / "apts" / f"{apt}@{k}" / "brief.json")
    if not isinstance(mine, dict) or PJ.outline_key(mine) != kept["keys"].get(apt):
        run["problems"].append(f"{apt}/{k} was drawn for other walls than walls/{k}.json gives (run try {k} again after changing it); "
                               f"it was measured on the walls of walls/{k}.json")


def health_step(d: Path, job: dict, run: dict) -> dict:
    """An archive check (ARCHIVE.md section 4): the archive's health check, read only, into result/health.json and a copy
    in the agent's folder, before the agent starts."""
    from . import archive_add as AA
    t0 = time.time()
    home = job.get("archive_home") or str(AA.archive_home())
    doc = AA.health_api().check(Path(home), project=d.parent.parent)
    Q.dump(d / "result" / "health.json", doc)
    Q.dump(d / "agent" / "health.json", doc)
    run["steps"]["health"] = {"agent": None, "command": ["stc archive health", "--project", str(d.parent.parent), "--json"],
                              "started": now(), "finished": now(), "wall_s": round(time.time() - t0, 1),
                              "findings": len((doc or {}).get("findings") or []) if isinstance(doc, dict) else None}
    _save(d, run)
    return doc


def stamp() -> dict | None:
    """The dependency stamp at the job's start (recorded with an addition to the archive)."""
    try:
        from stc.deps.check import stamp_cached
        return stamp_cached()
    except Exception as e:   # noqa: BLE001
        return {"error": f"no stamp: {e}"}


def collect_report(d: Path, job: dict, run: dict, step: dict, plans: dict, failed: str | None = None) -> dict:
    """`report.json` into result/ (the agent's, or the runner's minimal one), the design reports split per plan."""
    agent, res = d / "agent", d / "result"
    rep = _read_json(agent / "report.json", run, "the job report")
    if isinstance(rep, dict):
        rep = dict(rep, format=REPORT_FORMAT, job=job["id"])
    else:
        if rep is not None:
            run["problems"].append("report.json was dropped: not a JSON object")
        dnw = [{"what": "the job report", "why": "the agent wrote no report"}]
        if failed:
            dnw.append({"what": "the job", "why": failed})
        rep = {"format": REPORT_FORMAT, "job": job["id"], "asked": job.get("summary") or "", "done": [], "worked": [],
               "did_not_work": dnw, "summary": (step.get("final") or "").strip(), "written_by": "runner"}
    designs = rep.get("designs") if isinstance(rep.get("designs"), dict) else {}
    for apt, ks in plans.items():
        for k in ks:
            des = designs.get(f"{apt}/{k}")
            if not isinstance(des, dict):
                des = _read_json(agent / "plans" / apt / f"{k}.design.json", run, f"the design report of {apt}/{k}")
            if isinstance(des, dict):
                Q.dump(res / "plans" / apt / f"{k}.design.json", des)
            elif AF.is_on(job):
                pass                              # written after the measuring, from the tools (`adaptfast.design_report`)
            else:
                run["problems"].append(f"the report has no design report of {apt}/{k}")
    Q.dump(res / "report.json", rep)
    return rep


def review(d: Path, job: dict, run: dict, plans: dict) -> None:
    JF.write_reviewer(d, job, plans)
    _set(d, "reviewing", child=None)
    step = run_agent(d, job, run, "reviewer")
    if step["stopped"]:
        raise Stopped("stopped during the review")
    why = failure(step, job)
    if why:
        run["problems"].append(f"the reviewer: {why.replace('the agent', 'it')}")
    tampered = JF.changed_tools(d, "reviewer")
    if tampered:
        run["problems"].append("the reviewer changed its tools or their settings (" + ", ".join(tampered[:8]) + ")")
    rv = _read_json(d / "reviewer" / "review.json", run, "the review")
    if not isinstance(rv, dict):
        run["problems"].append("the reviewer wrote no review (review.json)")
        rv = {}
    else:
        Q.dump(d / "result" / "review.json", dict(rv, format=REVIEW_FORMAT, job=job["id"]))
    reviews = rv.get("reviews") if isinstance(rv.get("reviews"), dict) else {}
    for apt, ks in plans.items():
        for k in ks:
            r = reviews.get(f"{apt}/{k}")
            if not isinstance(r, dict):
                r = _read_json(d / "reviewer" / "plans" / apt / f"{k}.review.json", run, f"the review of {apt}/{k}")
            if isinstance(r, dict):
                Q.dump(d / "result" / "plans" / apt / f"{k}.review.json", r)
            elif rv:
                run["problems"].append(f"the review has no report on {apt}/{k}")


# ---------------------------------------------------------------------------- scripts and code files (DP23) --

ONLINE_KINDS = ("brief", "research")      # the kinds that go online: no command tool, and no code files kept


def drop_code_files(d: Path, job: dict, run: dict) -> list[str]:
    """After a brief or research job: every file with a code extension in `agent/` removed and listed (STEP2.md 5.1)."""
    if job.get("kind") not in ONLINE_KINDS:
        return []
    agent = d / "agent"
    gone = []
    for f in JF.code_files(agent):
        rel = f.relative_to(agent).as_posix()
        try:
            f.unlink()
        except OSError as e:
            run["problems"].append(f"{rel}: a code file an online agent wrote could not be removed: {e}")
            continue
        gone.append(rel)
        run["problems"].append(f"{rel} was removed: agents that go online write no code (decision DP23)")
    return gone


def script_run(d: Path, name, n) -> dict | None:
    """The recorded run `n` of the agent's script `name` (`frozen/scripts/<name>/<n>/run.json`), or None."""
    if not isinstance(name, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,39}", name):
        return None
    try:
        n = int(n)
    except (TypeError, ValueError):
        return None
    rec = Q.load(d / "frozen" / "scripts" / name / str(n) / "run.json")
    return rec if isinstance(rec, dict) and rec.get("name") == name and rec.get("run") == n else None


def _attach_run(d: Path, name: str, n: int) -> None:
    src, dst = d / "frozen" / "scripts" / name / str(n), d / "result" / "scripts" / name / str(n)
    if not dst.is_dir():
        shutil.copytree(src, dst)


def check_claim(d: Path, obj: dict, run: dict, where: str) -> bool:
    """One `how: "script"` claim checked in place: a recorded run with exit code 0 keeps it (with the run's sha256 and the
    run attached under result/scripts/); any other becomes the agent's judgement with the problem. True when it holds."""
    sc = obj.get("script") if isinstance(obj.get("script"), dict) else {}
    rec = script_run(d, sc.get("name"), sc.get("run"))
    if rec is not None and rec.get("exit") == 0:
        _attach_run(d, rec["name"], rec["run"])
        obj["script"] = {"name": rec["name"], "run": rec["run"], "sha256": rec.get("sha256")}
        return True
    why = "script run not found" if rec is None else f"the script run ended with exit code {rec.get('exit')}"
    obj["how"] = "judgement"
    obj["script_claimed"] = sc or None
    obj.pop("script", None)
    obj["problem"] = why
    run["problems"].append(f"{where}: a number marked as computed by the agent's script {sc.get('name')!r} run {sc.get('run')!r}: {why}; "
                           "it is shown as the agent's judgement")
    return False


def script_claims(d: Path, job: dict, run: dict, plans: dict) -> int:
    """Every `how: "script"` of the job's design reports (`items`, `measures_how`) and of its report's `values` checked
    (`check_claim`); the files in result/ rewritten. Returns the number of claims that hold."""
    held = 0
    for apt, ks in plans.items():
        for k in ks:
            f = d / "result" / "plans" / apt / f"{k}.design.json"
            des = Q.load(f)
            if not isinstance(des, dict):
                continue
            changed = False
            for i, it in enumerate(des.get("items") or []):
                if isinstance(it, dict) and it.get("how") == "script":
                    held += check_claim(d, it, run, f"{apt}/{k} item {it.get('id') or i}")
                    changed = True
            mh = des.get("measures_how")
            for mid, h in (mh.items() if isinstance(mh, dict) else []):
                if isinstance(h, dict) and h.get("how") == "script":
                    held += check_claim(d, h, run, f"{apt}/{k} measure {mid}")
                    changed = True
            if changed:
                Q.dump(f, des)
    rf = d / "result" / "report.json"
    rep_ = Q.load(rf)
    vals = rep_.get("values") if isinstance(rep_, dict) else None
    if isinstance(vals, dict):
        changed = False
        for design, lines in vals.items():
            for lid, v in (lines.items() if isinstance(lines, dict) else []):
                if isinstance(v, dict) and v.get("how") == "script":
                    held += check_claim(d, v, run, f"values of {design} line {lid}")
                    changed = True
        if changed:
            Q.dump(rf, rep_)
    return held


def tool_proposal(d: Path, job: dict, run: dict) -> None:
    """The automatic checks of the job's tool proposal, when it wrote one (`toolbox.check_proposal`)."""
    if job.get("kind") not in JF.TOOL_KINDS or not (d / "agent" / "tool_proposal.json").is_file():
        return
    from . import toolbox as TB
    t0 = time.time()
    try:
        chk = TB.check_proposal(d, job, run)
    except Exception as e:   # noqa: BLE001
        run["problems"].append(f"the tool proposal could not be checked: {e!r}")
        return
    run["steps"]["tool_checks"] = {"agent": None, "started": now(), "finished": now(), "wall_s": round(time.time() - t0, 1),
                                   "ok": bool((chk or {}).get("ok"))}
    _save(d, run)


def measure(d: Path, job: dict, run: dict, plans: dict) -> None:
    """Per plan the steps of `floorplan.run._finish`: measures, check, picture, and for a job with a review the
    comparison of the design report with the review; and `<k>.values.json`, the plan's values document for the Numbers
    (`tools.measure_values`, every measure the tools know with their stamp; `<k>.measures.json` is it labelled with the
    job's measures file)."""
    from stc.floorplan import hallway as HW
    from stc.floorplan import tools as TL
    from stc.floorplan import zones as Z
    from . import verdict as VD
    _set(d, "measuring", child=None)
    files = VD.job_files(d / "agent", DF.load(d / "agent" / "design"))
    zones = Z.load_for(d / "agent")     # the job's zone list as the agent left it (DP24), else the master's
    rf, zl = VD.in_force(files, zones)
    for apt, ks in plans.items():
        base = d / "result" / "plans" / apt
        for k in ks:
            if _stop_requested(d):
                raise Stopped("stopped while measuring")
            brief = json.loads(JF.plan_brief_file(d, apt, k).read_text(encoding="utf-8"))   # a walls option's own, else the job's
            plan = json.loads((base / f"{k}.layout.json").read_text(encoding="utf-8"))
            try:
                r = TL.run_measure(brief, plan, zl, files=rf)         # judged under the job's ticked design rules (P2, P3)
                comp = TL.compute_measures(brief, plan, r)
                vals = HW.read(TL.measure_values(brief, plan, zl, run=r, comp=comp, files=rf), plan)   # the Numbers' values of the design (AP16, H062)
                Q.dump(base / f"{k}.values.json", vals)
                Q.dump(base / f"{k}.measures.json", TL.measure_lines(vals, files))
                Q.dump(base / f"{k}.check.json", VD.check(brief, plan, files, zones, r, comp))     # the studio's own verdict
                try:
                    from stc.floorplan import zone_picture as ZP
                    ZP.picture(brief, plan, base / f"{k}.png", run=r, title=f"{job['id']} {apt} {k}")
                except Exception as e:   # noqa: BLE001
                    run["problems"].append(f"the picture of {apt}/{k} failed: {e!r}")
            except Exception as e:   # noqa: BLE001
                run["problems"].append(f"the measures of {apt}/{k} failed: {e!r}")
            if (job.get("agent") or {}).get("name") == "placer" or not job.get("review"):
                continue                       # no review (DP25), or the direct placement: no second report to compare
            design = Q.load(base / f"{k}.design.json")
            rev = Q.load(base / f"{k}.review.json")
            Q.dump(base / f"{k}.compare.json", TL.compare_reports(design, rev, files))
    try:
        from . import toolbox as TB
        TB.run_on_plans(d, job, run, plans)       # the project's tools frozen for the job (DP23)
    except ImportError:
        pass
    except Exception as e:   # noqa: BLE001
        run["problems"].append(f"the project's tools could not be run on the plans: {e!r}")


def brief_changes(d: Path, job: dict, run: dict) -> list:
    """The line changes of a brief job, between the files at confirm and the agent's files."""
    from . import brief as BR
    start, mine = d / "brief.start", d / "agent" / "brief"
    for f in sorted(x for x in mine.rglob("*") if x.is_file()) if mine.is_dir() else []:
        rel = f.relative_to(mine).as_posix()
        if rel not in BR.NAMES:
            run["problems"].append(f"brief/{rel} was dropped: only the four brief files are taken")
    changes = BR.diff_lines(BR.snapshot_dir(start), BR.snapshot_dir(mine))
    res = d / "result"
    for n in BR.NAMES:
        if (mine / n).is_file():
            (res / "brief").mkdir(parents=True, exist_ok=True)
            shutil.copyfile(mine / n, res / "brief" / n)
    Q.dump(res / "brief_changes.json", {"format": CHANGES_FORMAT, "job": job["id"], "changes": changes})
    return changes


# ----------------------------------------------------------------------------------------- asking the architect (AP19) --

def load_questions(d) -> list[dict]:
    doc = Q.load(Path(d) / QUESTIONS)
    qs = doc.get("questions") if isinstance(doc, dict) else None
    return qs if isinstance(qs, list) else []


def save_questions(d, jid: str, qs: list[dict]) -> None:
    Q.dump(Path(d) / QUESTIONS, {"format": QUESTIONS_FORMAT, "job": jid, "questions": qs})


def open_question(qs: list[dict]) -> dict | None:
    """The question that waits for the architect's answer, or None."""
    q = qs[-1] if qs else None
    return q if isinstance(q, dict) and not q.get("answer") else None


def answered_question(qs: list[dict]) -> dict | None:
    """The question the architect answered whose agent has not gone on yet, or None."""
    q = qs[-1] if qs else None
    return q if isinstance(q, dict) and q.get("answer") and not q.get("resumed") else None


def question_record(d: Path, doc, n: int) -> tuple[dict | None, list[str]]:
    """A question of the agent (job_protocol.md section 6) as the studio keeps it: (record, problems). Without a question
    text the file is dropped (record None); faulty options are dropped (the architect then answers in words), a picture that is
    not a PNG of the agent's folder is left out. The pictures are copied to `result/questions/Q<n>/<key>.png`."""
    if not isinstance(doc, dict):
        return None, ["question.json must be a JSON object"]
    text = doc.get("question")
    if not isinstance(text, str) or not text.strip():
        return None, ["the question is empty"]
    probs: list[str] = []
    opts = doc.get("options")
    out = []
    if opts not in (None, []):
        bad = options_problems({"question": text, "options": opts})
        if bad:
            probs.append("the options were dropped (" + "; ".join(bad) + "); the architect answers in words")
        else:
            for o in opts:
                pic = None
                if o.get("picture"):
                    src = _inside(d / "agent", o["picture"])
                    if src is not None and src.suffix.lower() == ".png":
                        pic = f"questions/Q{n}/{o['key']}.png"
                        (d / "result" / "questions" / f"Q{n}").mkdir(parents=True, exist_ok=True)
                        shutil.copyfile(src, d / "result" / pic)
                    else:
                        probs.append(f"the picture {o['picture']} of option {o['key']} is not a PNG in the job folder")
                out.append({"key": o["key"], "title": o["title"].strip(), "text": str(o.get("text") or "").strip(), "picture": pic})
    then = doc.get("then")
    if not isinstance(then, str) or not then.strip():
        probs.append("the question does not say what the agent will do with each answer (then)")
        then = ""
    about = doc.get("about") if isinstance(doc.get("about"), dict) else None
    return {"n": n, "question": text.strip(), "options": out, "then": then.strip(), "about": about}, probs


def take_question(d: Path, job: dict, run: dict, step: dict, qs: list[dict]) -> dict | None:
    """The agent's `question.json`, taken out of its folder and recorded (questions.json), or None when it wrote none, or
    when it cannot be asked (listed as a problem; the job then goes on to its end)."""
    qf = d / "agent" / JF.QUESTION
    if not qf.is_file():
        return None
    n = len(qs) + 1
    raw = qf.read_bytes()
    (d / "logs").mkdir(parents=True, exist_ok=True)
    (d / "logs" / f"question-{n}.json").write_bytes(raw)
    qf.unlink()
    try:
        doc = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        run["problems"].append(f"question.json was dropped: not valid JSON ({e})")
        return None
    if len(qs) >= JF.MAX_QUESTIONS:
        run["problems"].append(f"question.json was dropped: a job asks the architect at most {JF.MAX_QUESTIONS} questions, and this was question {n}")
        return None
    if not job.get("can_ask") or not step.get("session"):
        run["problems"].append("question.json was dropped: this agent's conversation cannot be resumed, so it cannot ask the architect during the job")
        return None
    rec, probs = question_record(d, doc, n)
    if rec is None:
        run["problems"].append("question.json was dropped: " + "; ".join(probs))
        return None
    run["problems"] += [f"question {n}: {x}" for x in probs]
    rec.update(asked=now(), session=step["session"], step=step_key("agent", sum(1 for k in run["steps"] if k.split(".")[0] == "agent")),
               answer=None, resumed=None)
    qs.append(rec)
    save_questions(d, job["id"], qs)
    return rec


def answer_message(q: dict, n_asked: int) -> str:
    """The next message of the resumed agent: the architect's answer, what is left, what to do."""
    a = q.get("answer") or {}
    out = [f"The architect answered your question {q['n']} (\"{q.get('question')}\")."]
    if a.get("key"):
        out.append(f"Their choice: {a['key']} (\"{a.get('title') or ''}\").")
    if a.get("text"):
        out.append(f"Their words: \"{a['text']}\"")
    if a.get("via") == "chat" and AR.said(a):
        out.append(f"They answered in the studio's chat and the studio agent passed it on; the architect's own message there: \"{AR.said(a)}\"")
    out.append("Go on with the job from where you stopped, as your question said you would, and finish as prompt.md says "
               "(the plans, report.json).")
    left = JF.MAX_QUESTIONS - n_asked
    out.append(f"You may ask {left} more question{'s' if left != 1 else ''} in this job (job_protocol.md section 6)." if left > 0 else
               "You have no questions left in this job: decide yourself from now on.")
    return "\n".join(out)


def remaining_s(job: dict, run: dict) -> float:
    """The agent's time left (its limit counts only the time it works: the limit pauses while it asks), at least
    MIN_RESUME_S or the whole limit when that is shorter."""
    full = float(job["limits"]["agent_min"]) * 60
    used = sum(float(s.get("wall_s") or 0) for k, s in (run.get("steps") or {}).items() if k.split(".")[0] == "agent")
    return max(full - used, min(MIN_RESUME_S, full))


def finish_stopped_while_asking(job_dir, error: str = "stopped while it waited for your answer") -> dict:
    """A stop while the job waits for the architect's answer: no process runs, the job ends stopped (run.json's summary too)."""
    d = Path(job_dir)
    run = Q.load(d / "run.json") or {"format": FORMAT, "job": d.name, "steps": {}, "problems": []}
    Q.set_status(d, "stopped", child=None, error=error)
    return _finish(d, run, "stopped", error)


def adapt_fast_steps(d: Path, job: dict, run: dict, n: int) -> tuple[dict, str | None]:
    """The agent's runs of a fast adapt task (`adaptfast.py`): (the last run that counts, why the job failed or None).

    The first run gets the whole task. At its time limit, or when it stopped on a usage limit, the best checked drawing
    is kept instead of nothing (`adaptfast.take_best`); the job fails only when no drawing was checked. When the plan
    handed in is not valid (judged here as the measuring will judge it) and time is left, the same conversation is
    resumed with the check's failures, at most `adapt_fast.repair_rounds` times within the one time limit of the task;
    a repair round that fails changes nothing: the plan before it is kept, with a line in the problems."""
    af = job.get("adapt_fast") or {}
    full = float(job["limits"]["agent_min"]) * 60
    step = run_agent(d, job, run, "agent", n=n, prompt=AF.first_message(d, job),
                     session=str(uuid.uuid4()) if job.get("can_ask") else None, limit_s=full)
    rec = run.setdefault("adapt_fast", {})
    rec["repair_rounds"] = 0
    if step["stopped"]:
        return step, None
    why = failure(step, job)
    AF.take_best(d, job, run)
    if why:
        if AF.plan_file(d, job).is_file() and (step.get("timed_out") or step.get("stop")):
            run["problems"].append(f"{why}; the best checked drawing was kept")
            rec["kept_at_limit"] = True
            return step, None
        return step, why
    rounds = 0
    while rounds < int(af.get("repair_rounds") or 0) and job.get("can_ask") and step.get("session") and AF.plan_file(d, job).is_file():
        used = sum(float(s.get("wall_s") or 0) for k, s in run["steps"].items() if k.split(".")[0] == "agent")
        left = full - used
        if left < AF.MIN_REPAIR_S:
            break
        doc = AF.judge(d, job)
        if doc is None or AF.is_valid(doc) or AF.overruled(step, doc):
            break
        rounds += 1
        rec["repair_rounds"] = rounds
        top, before = AF.top_attempt(d, job), AF.plan_file(d, job).read_bytes()
        _set(d, "working", activity="the plan is repaired once")
        nxt = run_agent(d, job, run, "agent", n=n + rounds, prompt=AF.repair_message(d, job, doc, left), session=step["session"],
                        resume=True, limit_s=left)
        if nxt["stopped"]:
            return nxt, None
        why = failure(nxt, job)
        same = AF.plan_file(d, job).is_file() and AF.plan_file(d, job).read_bytes() == before
        if same:
            AF.take_repaired(d, job, run, top)
        elif not AF.plan_file(d, job).is_file():          # the agent removed the plan: the one before the round stays
            AF.plan_file(d, job).write_bytes(before)
        if why:
            run["problems"].append(f"the repair round: {why}; the plan it had reached was kept")
            return step, None
        step = nxt
    return step, None


# ----------------------------------------------------------------------------------------------------- the job --

def _finish(d: Path, run: dict, state: str, error: str | None) -> dict:
    steps = run.get("steps") or {}
    costs = [s.get("cost_usd") for s in steps.values() if isinstance(s.get("cost_usd"), (int, float))]
    pids, verdicts = [], {}
    pdir = d / "result" / "plans"
    if state == "done" and pdir.is_dir():
        for a in sorted(x for x in pdir.iterdir() if x.is_dir()):
            for f in sorted(a.iterdir()):
                m = LETTER_RE.match(f.name)
                if m:
                    pid = f"{run['job']}/{a.name}/{m.group(1)}"
                    pids.append(pid)
                    verdicts[pid] = (Q.load(a / f"{m.group(1)}.review.json") or {}).get("verdict")
    ch = Q.load(d / "result" / "brief_changes.json") if state == "done" else None
    summary = {"plans": len(pids), "proposals": pids, "verdicts": verdicts,
               "brief_changes": len(ch["changes"]) if isinstance(ch, dict) else None, "questions": len(load_questions(d)),
               "options": state == "done" and (d / "result" / "options.json").is_file(),
               "cost_usd": round(sum(costs), 4) if costs else None,
               "wall_s": round(sum(s.get("wall_s") or 0 for s in steps.values()), 1), "problems": len(run.get("problems") or [])}
    if isinstance(run.get("walls"), dict):        # a job that may move walls: its kept options (STEP3.md section 3.6)
        summary["walls"] = run["walls"] if state == "done" else {}
    run["summary"] = summary
    run["finished"] = now()
    _save(d, run)
    cur = Q.read_status(d) or {}
    if cur.get("state") == "stopped":
        state, error = "stopped", cur.get("error") or error
    return Q.set_status(d, state, child=None, error=error, summary=summary, finished=run["finished"])


def run_job(job_dir) -> dict:
    """Run a confirmed job to its end, or until its agent asks the architect (then the status is `asking`); a job whose
    question the architect has answered goes on: the same agent conversation is resumed with the answer. Returns the status."""
    d = Path(job_dir).resolve()
    job = Q.load(d / "job.json")
    if job and job.get("kind") == "studio":    # a studio change (EXTEND.md 2.4, 2.5; H097): its own path
        from .extend import studio as ST
        return ST.run(d)
    st = Q.read_status(d) or {}
    if not job or st.get("state") != "waiting":
        raise RunnerError(f"the job {d} is {st.get('state')}, not waiting")
    qs = load_questions(d)
    answered = answered_question(qs)
    run = Q.load(d / "run.json") if answered else None
    if not isinstance(run, dict) or not isinstance(run.get("steps"), dict):
        run = {"format": FORMAT, "job": job["id"], "kind": job["kind"], "created": now(), "agent": job.get("agent"), "steps": {},
               "problems": [], "stamp": stamp()}
    run.setdefault("problems", [])
    if _stop_requested(d):
        _save(d, run)
        return Q.set_status(d, "stopped", child=None, error="stopped before it went on" if answered else "stopped before it started")
    (d / "result").mkdir(exist_ok=True)
    try:
        n = 1 + sum(1 for k in run["steps"] if k.split(".")[0] == "agent")
        why, why_known = None, False
        if answered:
            _set(d, "working", runner=_proc_info(os.getpid()), child=None, error=None)
            answered["resumed"] = now()
            save_questions(d, job["id"], qs)
            step = run_agent(d, job, run, "agent", n=n, prompt=answer_message(answered, len(qs)), session=answered.get("session"),
                             resume=True, limit_s=remaining_s(job, run))
        else:
            _set(d, "working", runner=_proc_info(os.getpid()), started=now(), child=None, error=None)
            if job["kind"] == "archive_check":
                try:
                    health_step(d, job, run)
                except Exception as e:   # noqa: BLE001
                    why = f"the archive's health check failed: {e}"
                    run["problems"].append(why)
                    collect_report(d, job, run, {}, {}, failed=why)
                    return _finish(d, run, "failed", why)
            if isinstance(job.get("fast"), dict) and job["kind"] == "design":   # R9, H270: one fast designer per apartment
                from . import fastdesign as FD
                step = FD.run(d, job, run, on_state=lambda k, m: _set(d, "working", activity=f"{k} of {m} apartments designed"))
            elif AF.is_on(job):                   # one accepted design adapted: the whole task in the first message
                step, why = adapt_fast_steps(d, job, run, n)
                why_known = True
            else:
                step = run_agent(d, job, run, "agent", n=n, session=str(uuid.uuid4()) if job.get("can_ask") else None)
        if step["stopped"]:
            raise Stopped("stopped while the agent worked")
        if not why_known:
            why = failure(step, job)
        if why:
            drop_code_files(d, job, run)          # an online agent's code files go also when it failed (DP23)
            if AF.is_on(job):
                AF.write_report(d, job, run, step, failed=why)
            collect_report(d, job, run, step, {}, failed=why)
            return _finish(d, run, "failed", why)
        q = take_question(d, job, run, step, qs)
        if q is not None:
            _save(d, run)
            return _set(d, Q.ASKING, child=None, question=q["n"], asked=q["asked"])
        drop_code_files(d, job, run)
        if AF.is_on(job):                         # the studio hands in the best checked drawing and writes the report
            AF.take_best(d, job, run)
            AF.write_report(d, job, run, step)
        walls = walls_step(d, job, run)           # step 3: a job's walls options applied again (STEP3.md section 3)
        plans = collect(d, job, run, walls)
        collect_report(d, job, run, step, plans)
        script_claims(d, job, run, plans)
        if job["kind"] == "brief":
            brief_changes(d, job, run)
        if plans and job["kind"] in APT_KINDS and job.get("review"):
            review(d, job, run, plans)
        if plans:
            measure(d, job, run, plans)
            if AF.is_on(job):                     # the design report filled from the check and the measures
                AF.design_report(d, job, run, step, plans)
        tool_proposal(d, job, run)
        if job["kind"] == "check":                # H343 (IN108): the check's automatic checks and its trial on the archive
            from . import criteria_checks as CC
            t0 = time.time()
            _set(d, "measuring", activity="the check is tried on the archive")
            s = CC.after_agent(d, job, run) or {}
            run["steps"]["check_trial"] = {"agent": None, "started": now(), "finished": now(), "wall_s": round(time.time() - t0, 1),
                                           "ok": bool(s.get("ok"))}
            _save(d, run)
        return _finish(d, run, "done", None)
    except Stopped as e:
        return _finish(d, run, "stopped", str(e) or "stopped")
    except Exception as e:   # noqa: BLE001
        run["problems"].append(f"runner error: {e!r}")
        return _finish(d, run, "failed", f"runner error: {e!r}")


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else list(argv)
    if len(argv) != 1:
        print("usage: python -m stc_studio.runner <job folder>", file=sys.stderr)
        return 2
    st = run_job(argv[0])
    print(json.dumps({"state": st.get("state"), "error": st.get("error")}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
