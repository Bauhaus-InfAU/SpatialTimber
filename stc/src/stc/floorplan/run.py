"""One design run of one apartment: the designing agent, then the reviewing agent (DP17), then the measures.

    <out>/run.json              the inputs and settings of the run, the agents and their commands, times and costs
    <out>/status.json           queued, designing, reviewing, measuring, done, failed or stopped (for the studio)
    <out>/designer/             the designer's run folder (`runfolder.write`)
    <out>/reviewer/             the reviewer's run folder (made when the plan exists)
    <out>/logs/                 each agent's output (stream) and last message
    <out>/result/<V>.layout.json, <V>.design.json, <V>.review.json   the plan and the two reports
    <out>/result/<V>.measures.json, <V>.check.json, <V>.compare.json, <V>.png   computed after the review

`prepare` writes everything and the status `queued`; `start` runs a prepared run in the calling process (the studio's
server queues runs and starts one per free slot); `stop` ends only the processes this run recorded (the runner and its
current agent, each with its start time, so a reused process id is never hit). No queue here.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import shutil
import time
from pathlib import Path

from . import agents as AG
from . import brief as B
from . import designfiles as DF
from . import recording as RC
from . import runfolder as RF

STATES = ("queued", "designing", "reviewing", "measuring", "done", "failed", "stopped")
FINAL = ("done", "failed", "stopped")
MODES = ("new", "alternative", "adapt")
START_PROMPT = "Your task is in prompt.md in this folder. Read MESSAGE.md first, then prompt.md, and follow prompt.md."


class RunError(RuntimeError):
    pass


def now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def _dump(p: Path, obj) -> None:
    """Write JSON atomically (the studio reads these files while the run writes them)."""
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(obj, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    for k in range(50):
        try:
            os.replace(tmp, p)
            return
        except PermissionError:
            time.sleep(0.05 * (k + 1))
    os.replace(tmp, p)


def _load(p: Path):
    for k in range(20):
        try:
            return json.loads(Path(p).read_text(encoding="utf-8"))
        except (PermissionError, json.JSONDecodeError):
            time.sleep(0.05 * (k + 1))
    return json.loads(Path(p).read_text(encoding="utf-8"))


def read_status(out) -> dict:
    p = Path(out) / "status.json"
    if not p.is_file():
        raise RunError(f"{out} is not a design run (no status.json)")
    return _load(p)


def set_status(out, state: str, **kw) -> dict:
    assert state in STATES, state
    p = Path(out) / "status.json"
    st = _load(p) if p.is_file() else {"format": "floorplan-run-status@1", "history": []}
    st.update(kw)
    st["state"] = state
    st["updated"] = now()
    if not st["history"] or st["history"][-1]["state"] != state:
        st["history"].append({"state": state, "at": st["updated"]})
    _dump(p, st)
    return st


# ------------------------------------------------------------------------------------------------------- prepare ---

def _plan_entry(path, role: str, instructions: str | None = None) -> dict:
    p = Path(path)
    lay = json.loads(p.read_text(encoding="utf-8"))
    name = lay.get("variant") or p.name.split(".")[0]
    e = {"name": name, "role": role, "concept": lay.get("concept"),
         "layout": {"grid": lay["grid"], "legend": lay["legend"], "doors": lay.get("doors") or []}}
    for k in ("open", "walls"):          # drawing format 2 (docs/open_walls.md 1.3): its room lines and free-standing walls
        if lay.get(k):
            e["layout"][k] = lay[k]
    mp = p.with_name(p.name.replace(".layout.json", ".measures.json"))
    if mp.is_file():
        try:
            e["furniture_score"] = (json.loads(mp.read_text(encoding="utf-8"))["measures"].get("apartment-furniture-score") or {}).get("score")
        except (KeyError, json.JSONDecodeError, AttributeError):
            pass
    if instructions is not None:
        e["instructions"] = instructions
    return e


def _next_variant(taken: set, first: int) -> str:
    k = first
    while f"V{k}" in taken:
        k += 1
    return f"V{k}"


def prepare(out, *, brief_path, design_dir=None, message: str | None = None, mode: str = "new", existing=(), adapt=None,
            instructions: str | None = None, variant: str | None = None, agent: str = "claude-code", model: str | None = None,
            reviewer_agent: str | None = None, reviewer_model: str | None = None, agents_file=None, confirm: bool = False,
            no_review: bool = False, max_checks: int = 5, tool_timeout_s: float = 90, agent_timeout_min: float = 60,
            archive_lookup: bool = True, prompt: str = "standard", effort: str | None = None,
            furniture_set: str | None = None) -> dict:
    """`prompt`: the designer's task text, `standard` or `fast` (H198: hand in at the first TARGET, less to read;
    `runfolder.designer_prompt`); `effort`: the thinking effort passed to the agents (`agents.with_effort`), None keeps
    the agent list's own setting. Both default to what a caller got before H198. `furniture_set` (H204): default the set
    in use (`tools.furniture_set_in_use`); a set other than `pinned` is written into the settings (run.json and the run
    folders' tools/settings.json), so the agents' tool calls and `start` use it."""
    from . import tools as TL
    fset = TL.furniture_set_in_use(furniture_set)
    out = Path(out).resolve()
    if prompt not in RF.PROMPTS:
        raise RunError(f"prompt must be one of {RF.PROMPTS}")
    if mode not in MODES:
        raise RunError(f"mode must be one of {MODES}")
    if out.exists() and any(out.iterdir()):
        raise RunError(f"the output folder {out} exists and is not empty")
    brief = B.load(brief_path)
    design_dir = Path(design_dir) if design_dir else DF.master_dir()
    files = DF.load(design_dir)
    if files["missing"]:
        raise RunError(f"the design folder {design_dir} lacks {', '.join(files['missing'])}")
    ads = {"designer": AG.get(agent, agents_file)}
    if not no_review:
        ads["reviewer"] = AG.get(reviewer_agent or agent, agents_file)
    for ad in ads.values():
        AG.require_confirmation(ad, confirm)
        AG.check_effort(ad, effort)
    models = {"designer": model or AG.default_model(ads["designer"])}
    if not no_review:
        models["reviewer"] = reviewer_model or (model if (reviewer_agent or agent) == agent else None) or AG.default_model(ads["reviewer"])
    for role, given in (("designer", model), ("reviewer", reviewer_model)):    # a model named on the command line must be one the list offers
        if given and role in ads and ads[role].get("models") and given not in ads[role]["models"]:
            raise RunError(f"model {given!r} is not offered by agent {ads[role]['name']!r} ({', '.join(ads[role]['models'])})")
    b = json.loads(json.dumps(brief))
    if message is not None:
        b["message"] = message
    b.setdefault("message", "")
    ex = list(b.get("existing_designs") or [])
    ex += [_plan_entry(p, "differ") for p in existing or ()]
    if adapt:
        if instructions is None or not instructions.strip():
            raise RunError("an adapt run needs --instructions (what to change in the existing design)")
        ex.append(_plan_entry(adapt, "adapt", instructions))
    names = [e.get("name") for e in ex]
    if len(set(names)) != len(names):
        raise RunError(f"existing designs need distinct names, got {names}")
    if ex:
        b["existing_designs"] = ex
    if mode == "alternative" and not any(e.get("role") == "differ" for e in ex):
        raise RunError("an alternative run needs at least one existing design to differ from (--existing or existing_designs in the brief)")
    if mode == "adapt" and sum(1 for e in ex if e.get("role") == "adapt") != 1:
        raise RunError("an adapt run needs exactly one design to adapt (--adapt)")
    if mode == "new" and any(e.get("role") == "adapt" for e in ex):
        raise RunError("a design to adapt was given: use --mode adapt")
    var = variant or (_next_variant(set(names), 1) if mode == "new" else _next_variant(set(names) | {"V1"}, 2))
    shape, fit, notes = B.shape_of(b)
    settings = {"max_checks": max_checks, "tool_timeout_s": tool_timeout_s, "agent_timeout_min": agent_timeout_min,
                "archive_lookup": bool(archive_lookup), "prompt": prompt, "effort": effort}
    if fset != "pinned":
        settings["furniture_set"] = fset
    out.mkdir(parents=True, exist_ok=True)
    RF.write(out / "designer", role="designer", brief=b, design_dir=design_dir, variant=var, mode=mode, settings=settings)
    run = {"format": "floorplan-run@1", "created": now(), "brief_id": b["id"], "variant": var, "mode": mode,
           "inputs": {"brief": str(Path(brief_path).resolve()), "design_dir": str(design_dir.resolve()), "message_given": message is not None,
                      "existing": [str(Path(p).resolve()) for p in existing or ()], "adapt": str(Path(adapt).resolve()) if adapt else None},
           "agents": {role: {"name": ad["name"], "kind": ad["kind"], "model": models[role], "list_file": ad["list_file"],
                             "needs_confirmation": bool(ad.get("needs_confirmation"))} for role, ad in ads.items()},
           "confirmed": {"confirm_flag": bool(confirm), "at": now() if confirm else None},
           "no_review": bool(no_review), "settings": settings, "brief_fit": fit, "brief_notes": notes, "steps": {}, "problems": []}
    preview = {}
    for role, ad in ads.items():
        rd = out / role
        try:
            preview[role] = AG.argv(ad, model=models[role], prompt=START_PROMPT, prompt_file=rd / "prompt.md", run_dir=rd,
                                    last_message=out / "logs" / f"{role}.last.md", role=role, effort=effort)
        except AG.AgentError as e:
            preview[role] = f"cannot be built here: {e}"
    run["commands_preview"] = preview
    _dump(out / "run.json", run)
    set_status(out, "queued", brief_id=b["id"], variant=var, mode=mode, runner=None, child=None, error=None, summary=None)
    return run


# --------------------------------------------------------------------------------------------------------- start ---

def _proc_info(pid: int) -> dict:
    try:
        import psutil
        return {"pid": pid, "create_time": psutil.Process(pid).create_time()}
    except Exception:   # noqa: BLE001
        return {"pid": pid, "create_time": None}


def _stop_requested(out: Path) -> bool:
    return (out / "stop.request").exists()


def _run_agent(out: Path, run: dict, role: str, run_dir: Path, agents_file) -> dict:
    ad = AG.get(run["agents"][role]["name"], agents_file or run["agents"][role]["list_file"])
    AG.require_confirmation(ad, run["confirmed"]["confirm_flag"])
    log = out / "logs" / f"{role}.log"
    last = out / "logs" / f"{role}.last.md"
    cmd = AG.argv(ad, model=run["agents"][role]["model"], prompt=START_PROMPT, prompt_file=run_dir / "prompt.md", run_dir=run_dir,
                  last_message=last, role=role, effort=(run.get("settings") or {}).get("effort"))
    step = {"command": cmd, "started": now(), "finished": None, "exit": None, "stopped": False, "timed_out": False}
    t0 = time.time()
    p, fh = AG.start(cmd, run_dir, log)
    state = "designing" if role == "designer" else "reviewing"
    marks = RC.phases(run_dir, run["variant"], t0)
    pkey = "phases" if role == "designer" else f"phases_{role}"     # the designer's marks are the run's phases
    set_status(out, state, child=dict(_proc_info(p.pid), role=role), **{pkey: marks})
    limit = float(run["settings"]["agent_timeout_min"]) * 60
    try:
        while True:
            try:
                step["exit"] = p.wait(timeout=1.0)
                break
            except Exception:   # noqa: BLE001  (TimeoutExpired)
                pass
            if _stop_requested(out):
                kill_tree(p.pid)
                step["stopped"] = True
            elif time.time() - t0 > limit:
                kill_tree(p.pid)
                step["timed_out"] = True
            try:                 # the phase marks as they happen (H193), only written when a mark is new
                m2 = RC.phases(run_dir, run["variant"], t0, marks)
                if m2 != marks:
                    marks = m2
                    set_status(out, state, **{pkey: marks})
            except OSError:
                pass
    finally:
        fh.close()
    step["finished"] = now()
    step["wall_s"] = round(time.time() - t0, 1)
    step.update({k: v for k, v in AG.read_output(ad, log, last).items()})
    step.update(_record(out, ad, role, run_dir, log, t0, run["variant"], marks))
    if step.get("phases"):
        set_status(out, state, **{pkey: step["phases"]})
    return step


def _record(out: Path, ad: dict, role: str, run_dir: Path, log: Path, t0: float, variant: str, marks: dict) -> dict:
    """The recording of one agent step (H193): phase marks, token split, meters, the agent's tool calls with times
    (logs/<role>.calls.jsonl), the tools' own record of their calls (tools/calls.jsonl), and for Codex the session rollout
    copied into logs/<role>.rollout.jsonl with its reasoning summaries. Never fails the run: a problem is recorded."""
    rec: dict = {}
    try:
        marks = RC.phases(run_dir, variant, t0, marks)
        marks.setdefault("agent_finished", {"at": now(), "s": round(time.time() - t0, 1)})
        rec["phases"] = marks
        if ad.get("output") == "claude-stream-json":
            rec["token_split"] = RC.claude_tokens(log)
            rec["meters"] = RC.claude_meters(log)
            calls = RC.claude_calls(log)
        elif ad.get("kind") == "codex":
            ro = RC.codex_rollout(run_dir, t0)
            u = RC.codex_usage(ro)
            rec["token_split"] = u.pop("tokens")
            rec["meters"] = u
            calls = []
            if ro is not None:
                dst = out / "logs" / f"{role}.rollout.jsonl"
                shutil.copyfile(ro, dst)
                rec["rollout"] = {"source": str(ro), "copy": str(dst)}
                calls = RC.codex_calls(dst)
                summ = RC.reasoning_summaries(dst)
                RC.write_jsonl(out / "logs" / f"{role}.reasoning.jsonl", summ)
                rec["reasoning_summaries"] = len(summ)
            else:
                rec["rollout"] = None
            if u.get("limit_reached"):
                rec["stop"] = True
                rec["error"] = f"the agent reported a usage or credit limit (rollout: {u['limit_reached']})"
        else:
            calls = []
        RC.write_jsonl(out / "logs" / f"{role}.calls.jsonl", calls)
        tc = RC.tool_calls(run_dir)
        rec["calls"] = {"agent": len(calls), "refused": sum(1 for c in calls if c.get("denied")), "tool": len(tc),
                        "tool_seconds": round(sum(c.get("seconds") or 0 for c in tc), 1)}
    except Exception as e:   # noqa: BLE001
        rec["recording_error"] = repr(e)
    return rec


def kill_tree(pid: int, create_time: float | None = None) -> bool:
    """End process `pid` and its children, only if it is the process recorded (same start time)."""
    try:
        import psutil
        p = psutil.Process(pid)
        if create_time is not None and abs(p.create_time() - create_time) > 0.01:
            return False
        procs = p.children(recursive=True) + [p]
        for q in procs:
            try:
                q.kill()
            except psutil.NoSuchProcess:
                pass
        psutil.wait_procs(procs, timeout=10)
        return True
    except Exception:   # noqa: BLE001  (psutil missing or the process is gone)
        if os.name == "nt":
            import subprocess
            r = subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
            return r.returncode == 0
        return False


def _save_run(out: Path, run: dict) -> None:
    _dump(out / "run.json", run)


BOM = bytes([0xEF, 0xBB, 0xBF])
ENCODINGS = ("utf-8", "utf-8-sig", "cp1252")


def _read_json(p: Path, problems: list, what: str, converted: list | None = None):
    """Read a JSON file an agent wrote: UTF-8, else UTF-8 with a byte-order mark, else Windows code page 1252 (some Codex
    models write these). `converted` gets one entry when the file was not plain UTF-8. A file that is no JSON in any of the three
    stays a failure (a problem line with the UTF-8 message, None)."""
    if not p.is_file():
        return None
    raw = p.read_bytes()
    first = None
    for enc in ENCODINGS:
        try:
            obj = json.loads(raw.decode(enc))
        except (UnicodeDecodeError, json.JSONDecodeError) as e:
            first = first or e
            continue
        if enc != "utf-8" and converted is not None:
            converted.append({"file": p.name, "what": what, "read_as": enc, "saved_as": "utf-8"})
        return obj
    problems.append(f"{what} {p.name} is not valid JSON (tried {', '.join(ENCODINGS)}): {first}")
    return None


def _save_utf8(src: Path, dst: Path) -> None:
    """Copy an agent's JSON file into result/: byte for byte when it is plain UTF-8, else as UTF-8 without a byte-order mark."""
    raw = src.read_bytes()
    if raw.startswith(BOM):
        raw = raw[3:]
    else:
        try:
            raw.decode("utf-8")
        except UnicodeDecodeError:
            raw = raw.decode("cp1252", errors="replace").encode("utf-8")
    dst.write_bytes(raw)


def start(out, *, agents_file=None, no_review: bool = False) -> dict:
    """Run a prepared run to its end; returns the final status. no_review (or a run prepared with it): designer, measures, check and
    picture, no reviewer (DP25); status and run.json say so, result/ holds no review and no compare file."""
    out = Path(out).resolve()
    run = _load(out / "run.json")
    fset = (run.get("settings") or {}).get("furniture_set")
    if fset:            # H204: the run's furniture set for the measures after the agents (the agents' tools read it themselves)
        from ..evals.measures import furnsets as FS
        with FS.use(fset):
            return _start(out, run, agents_file, no_review)
    return _start(out, run, agents_file, no_review)


def _start(out: Path, run: dict, agents_file, no_review: bool) -> dict:
    if no_review:
        run["no_review"] = True
    no_review = bool(run.get("no_review"))
    run["review"] = "not asked (no review, DP25)" if no_review else "asked"
    st = read_status(out)
    if st["state"] != "queued":
        raise RunError(f"the run {out} is {st['state']}, not queued")
    set_status(out, "designing", runner=_proc_info(os.getpid()), started=now())
    var = run["variant"]
    res_dir = out / "result"
    res_dir.mkdir(exist_ok=True)
    try:
        step = _run_agent(out, run, "designer", out / "designer", agents_file)
        run["steps"]["designer"] = step
        _save_run(out, run)
        if step["stopped"] or _stop_requested(out):
            return set_status(out, "stopped", child=None, error="stopped during the design")
        plans = out / "designer" / "plans"
        lay_p, des_p = plans / f"{var}.layout.json", plans / f"{var}.design.json"
        conv = run.setdefault("encoding_converted", [])
        design = _read_json(des_p, run["problems"], "the design report", conv)
        plan = _read_json(lay_p, run["problems"], "the plan", conv)
        for p, obj in ((lay_p, plan), (des_p, design)):
            if obj is not None:       # only what reads as JSON is taken over; the copy in result/ is plain UTF-8
                _save_utf8(p, res_dir / p.name)
        if not conv:
            run.pop("encoding_converted")
        if design is None:
            run["problems"].append(f"the designer wrote no design report (plans/{var}.design.json)")
        if step["stop"]:
            _save_run(out, run)
            return set_status(out, "failed", child=None, error=f"the designer stopped on a usage or credit limit: {step['error']}")
        if plan is None:
            _save_run(out, run)
            if design is not None and design.get("outcome") == "no plan":
                return _finish(out, run, None, design, None, "done", "the designer found no plan worth keeping (outcome no plan)")
            why = "the designer timed out" if step["timed_out"] else f"the designer wrote no plan (plans/{var}.layout.json), exit {step['exit']}"
            return set_status(out, "failed", child=None, error=why)
        if step["timed_out"]:
            run["problems"].append("the designer reached the time limit; its plan is " + ("measured" if no_review else "reviewed") + " as it stands")
        if no_review:
            return _finish(out, run, plan, design, None, "done", None)
        lay_p = res_dir / lay_p.name       # the plan as taken over (UTF-8), for the reviewer
        RF.write(out / "reviewer", role="reviewer", brief=_load(out / "designer" / "brief.json"), design_dir=out / "designer" / "design",
                 variant=var, mode=run["mode"], settings=run["settings"], plan_file=lay_p)
        if (out / "designer" / "zones.md").is_file():      # the zone list as the designer left it (a type added on request)
            shutil.copyfile(out / "designer" / "zones.md", out / "reviewer" / "zones.md")
        set_status(out, "reviewing", child=None)
        rstep = _run_agent(out, run, "reviewer", out / "reviewer", agents_file)
        run["steps"]["reviewer"] = rstep
        _save_run(out, run)
        if rstep["stopped"] or _stop_requested(out):
            return set_status(out, "stopped", child=None, error="stopped during the review")
        rev_p = out / "reviewer" / "plans" / f"{var}.review.json"
        review = _read_json(rev_p, run["problems"], "the review report", run.setdefault("encoding_converted", []))
        if not run["encoding_converted"]:
            run.pop("encoding_converted")
        if review is not None:
            _save_utf8(rev_p, res_dir / rev_p.name)
        else:
            run["problems"].append(f"the reviewer wrote no review report (plans/{var}.review.json)"
                                   + (" (usage or credit limit)" if rstep["stop"] else "") + (" (time limit)" if rstep["timed_out"] else ""))
        return _finish(out, run, plan, design, review, "done", None)
    except Exception as e:   # noqa: BLE001
        run.setdefault("problems", []).append(f"runner error: {e!r}")
        _save_run(out, run)
        return set_status(out, "failed", child=None, error=f"runner error: {e!r}")


def _finish(out: Path, run: dict, plan, design, review, state: str, note: str | None) -> dict:
    from . import tools as TL
    var = run["variant"]
    res = out / "result"
    brief = _load(out / "designer" / "brief.json")
    files = DF.load(out / "designer" / "design")
    no_review = bool(run.get("no_review"))
    summary = {"outcome": (design or {}).get("outcome"), "review_verdict": (review or {}).get("verdict"), "note": note}
    if no_review:
        summary["review"] = "not asked"
    if plan is not None:
        set_status(out, "measuring", child=None)
        from . import compliance as CO
        from . import zone_gate as ZG
        from . import zones as Z
        r = TL.run_measure(brief, plan, CO.zones_in_force(files, Z.load_for(out / "designer")))
        comp = TL.compute_measures(brief, plan, r)
        m = TL.measure_plan(brief, plan, files, run=r, comp=comp)
        _dump(res / f"{var}.measures.json", m)
        c = ZG.gate(TL.check_plan(brief, plan, files, run=r, comp=comp))       # TARGET counts the zones, as the check said
        _dump(res / f"{var}.check.json", c)
        try:
            TL.picture(brief, plan, res / f"{var}.png", run=r)
        except Exception as e:   # noqa: BLE001
            run["problems"].append(f"the picture failed: {e!r}")
        fa = comp["values"].get("apartment-furniture-score") or {}
        summary.update(valid=c["valid"], target=c["target"], furniture_score=fa.get("score"), brief_fit=not c["brief_fit"])
        fv = first_valid(out / "designer", plan)
        if fv is not None:      # H198: the first valid drawing kept beside the final one
            shutil.copyfile(fv.pop("path"), res / f"{var}.first_valid.layout.json")
            summary["first_valid"] = fv
        if design is not None or (res / f"{var}.layout.json").is_file():     # the report filled by the tools (H193)
            from . import report as RP
            ag = (run.get("agents") or {}).get("designer") or {}
            design = RP.merge(design, c, m, files, brief_id=brief.get("id"), variant=var,
                              agent={"kind": ag.get("kind"), "model": ag.get("model")})
            _dump(res / f"{var}.design.json", design)
            summary.update(report_items=len(design["items"]), report_items_by_tool=len(design["filled_by_tool"]),
                           report_left_open=len(design["left_open"]))
    if not no_review:
        cmp_ = TL.compare_reports(design, review, files)
        _dump(res / f"{var}.compare.json", cmp_)
        summary.update(lines_differ=cmp_["n_differ"], missing_in_design=len(cmp_["missing_in_design"]), missing_in_review=len(cmp_["missing_in_review"]))
    steps = run.get("steps") or {}
    costs = [s.get("cost_usd") for s in steps.values()]
    summary["cost_usd"] = round(sum(c for c in costs if isinstance(c, (int, float))), 4) if any(isinstance(c, (int, float)) for c in costs) else None
    summary["wall_s"] = round(sum(s.get("wall_s") or 0 for s in steps.values()), 1)
    summary["problems"] = len(run.get("problems") or [])
    run["summary"] = summary
    run["finished"] = now()
    _save_run(out, run)
    ph = dict(read_status(out).get("phases") or {})
    st0 = _ts_of(ph.get("started"))
    if st0 is not None:
        ph["finished"] = {"at": run["finished"], "s": round(time.time() - st0, 1)}
    return set_status(out, state, child=None, summary=summary, finished=run["finished"], phases=ph)


def first_valid(run_dir: Path, plan: dict | None) -> dict | None:
    """The first drawing the designer's checks found valid (H198), from `<work>/checks.jsonl` and the copies the check
    tool keeps (`cli._keep_attempt`): {path, check (its number among the checks), target, furniture_score,
    same_as_final}; None when no check was valid or no copy exists (a run before H198)."""
    import hashlib
    wd = Path(run_dir) / "work"
    log = wd / "checks.jsonl"
    if not log.is_file():
        return None
    for n, line in enumerate(log.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
        try:
            e = json.loads(line)
        except json.JSONDecodeError:
            continue
        if e.get("valid") is True and e.get("copy") and (wd / e["copy"]).is_file():
            fin = None
            if isinstance(plan, dict):
                d = {"grid": plan.get("grid"), "legend": plan.get("legend"), "doors": plan.get("doors") or []}
                fin = hashlib.sha256(json.dumps(d, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()[:16]
            return {"path": wd / e["copy"], "check": n, "target": e.get("target"), "furniture_score": e.get("furniture_score"),
                    "same_as_final": (e.get("key") == fin) if fin else None}
    return None


def _ts_of(mark) -> float | None:
    try:
        return dt.datetime.fromisoformat(mark["at"]).timestamp() if mark else None
    except (KeyError, TypeError, ValueError):
        return None


# ---------------------------------------------------------------------------------------------------------- stop ---

def stop(out, wait_s: float = 15) -> dict:
    """Stop the run: ask the runner (stop.request), end the recorded agent process tree, then the runner if it is still
    there. Ends only the processes this run recorded."""
    out = Path(out).resolve()
    st = read_status(out)
    if st["state"] in FINAL:
        return st
    (out / "stop.request").write_text(now() + "\n", encoding="utf-8")
    killed = []
    ch = st.get("child") or {}
    if ch.get("pid") and kill_tree(ch["pid"], ch.get("create_time")):
        killed.append(ch["pid"])
    rn = st.get("runner") or {}
    t0 = time.time()
    while rn.get("pid") and time.time() - t0 < wait_s:
        if read_status(out)["state"] in FINAL or not _alive(rn["pid"], rn.get("create_time")):
            break
        time.sleep(0.3)
    st = read_status(out)
    if st["state"] not in FINAL:
        if rn.get("pid") and _alive(rn["pid"], rn.get("create_time")) and kill_tree(rn["pid"], rn.get("create_time")):
            killed.append(rn["pid"])
        st = set_status(out, "stopped", child=None, error="stopped")
    st["killed"] = killed
    return st


def _alive(pid: int, create_time: float | None) -> bool:
    try:
        import psutil
        p = psutil.Process(pid)
        return create_time is None or abs(p.create_time() - create_time) <= 0.01
    except Exception:   # noqa: BLE001
        return False
