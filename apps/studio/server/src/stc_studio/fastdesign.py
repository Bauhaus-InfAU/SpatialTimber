"""The design step of a studio design job as the archive batch runs it (the architect's review R9, handover H270;
docs/integration/DESIGNER_SETUP_of_the_archive_batch.md sections 2, 3 and 7).

A design job without walls on the shipped Claude Code entry (`fast_design: true` in `job_agents.json`) gets `fast` in
its record at confirm; its runner then calls `run` in place of the one studio agent:

- one designer per apartment, up to `fast.at_once` side by side (the studio's "agents at once" when it was confirmed);
- where the job has fewer apartments than that, the free places go to further designers of the same apartment, up to
  `fast.parallel` each (the studio setting `design.parallel`, two by default): they start together with the same task,
  the first whose plan reaches TARGET is taken and the others are stopped (`cancelled` in their records); the retry at
  medium starts only when every one of them has ended without reaching TARGET;
- each is the batch's command, `stc floorplan design <brief> --prompt fast --no-review --no-archive-lookup --agent
  claude-code --model opus --effort low --max-checks 5 --tool-timeout-s 90` (`floorplan.run.prepare` and `start`: the
  fast task text of `runfolder.fast_prompt` with the sizes table and the facade sum up front, hand in at the first
  TARGET, the tools fill the design report, the folder's own permissions `tools/claude-settings.json`, no `similar` or
  `reuse`, no session), run as its own process in `fast/<apt>/<n>/` of the job folder;
- the first attempt has a soft limit of `SOFT_MIN` minutes (the batch's 90th percentile of a staged run is 3.43 min);
  one without a plan that reaches TARGET is tried once more at medium (`RETRY_MIN`; both limits and whether there is a
  retry are settings, `agentset`: `design.first_min`, `design.retry_min`, `design.retries`; so is the number of different
  drawings one attempt may check, `design.max_checks`, 5 as the batch's command above); a usage stop is not retried, and a
  plan it handed in is kept and measured like any other (never thrown away); an attempt that ends at its limit without
  a plan gives its best checked drawing (`best_checked`) instead of nothing;
- a plan counts as reaching TARGET only under the studio's own verdict (`studio_verdict`, `verdict.check`): the designer's
  own check knows neither a zone that misses its row (a loggia too shallow) nor the studio's own checks (the living
  area), so a plan that fails one of them is not taken as staged and the retry starts as for any plan below TARGET; the
  designer's message says which lines those are (`BESIDE_TARGET`);
- an apartment with stored interiors the offer showed (`differ_from`, `design_offer`) is an alternative run that must
  differ from them (`--mode alternative --existing ...`);
- the plan kept (the one that reached TARGET, else a valid one, else the last) goes to `agent/plans/<apt>/A.layout.json`
  with its design report, the job's `agent/report.json` is written by the studio, and the runner goes on as for any
  job (collect, measure, check, picture under the job's files).

`run.json` `fast`: per apartment its attempts {n, effort, state, wall_s, tokens, out_tokens, cost_usd, valid, target,
furniture_score, five_hour_pct, stop, error, folder} and which one was kept; the step `agent` sums the tokens, the cost
and the wall time.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import agentenv as AE
from . import effort as EF
from . import queue as Q

SOFT_MIN = 4.0          # the first attempt's limit (DESIGNER_SETUP section 7 point 7); the setting `design.first_min`
RETRY_MIN = 15.0        # the retry at medium (a medium run takes a median of 6 min); the setting `design.retry_min`
MAX_CHECKS = 5          # different drawings one attempt may check; the setting `design.max_checks`
TOOL_S = 90
POLL_S = 0.5
FAST_FILE = "fast"
DESIGN_FILES = ("criteria", "goals", "strategies", "measures")
BESIDE_TARGET = ("About the check: TARGET alone is not enough. A zone the check prints as NOT MET (a loggia, a storage room) and a ticked "
                 "criteria line it lists as not judged by a script count as well: hand in the first drawing that reaches TARGET, "
                 "meets every zone and meets those lines by your own judgement.")
_JUDGE_LOCK = threading.Lock()      # the designers end on threads of their own; one plan is measured at a time


def settings_of(at_once: int) -> dict:
    """The `fast` block of a design job's record, frozen at confirm."""
    from . import agentset as AGS
    return {"at_once": max(1, int(at_once or 1)), "parallel": max(1, int(AGS.get("design.parallel") or 1)),
            "model": EF.design_model(), "effort": EF.level("design") or EF.DESIGN_EFFORT,
            "retry_effort": EF.level("design", retry=True) or EF.RETRY_EFFORT, "soft_min": float(AGS.get("design.first_min")),
            "retry_min": float(AGS.get("design.retry_min")), "retries": int(AGS.get("design.retries")),
            "max_checks": int(AGS.get("design.max_checks")), "prompt": "fast"}


def side_by_side(job: dict) -> int:
    """How many designers one apartment of the job gets at the start: the setting, within the places the job's
    apartments leave free of "agents at once" (a job with as many apartments as places keeps one each)."""
    fast = job.get("fast") or {}
    n_apts = max(1, len(job.get("apartments") or []))
    return max(1, min(int(fast.get("parallel") or 1), int(fast.get("at_once") or 1) // n_apts))


def _stop_requested(d: Path) -> bool:
    return (d / "stop.request").exists()


def design_dir(d: Path) -> Path:
    """The job's four files with its zone list as one folder for `stc floorplan design --design` (made once)."""
    out = d / FAST_FILE / "design"
    if not out.is_dir():
        # several workers start at once (H322: F1-01 of J2 lost its attempt to FileExistsError); the copies below are
        # the same files from each, so a second writer is harmless
        out.mkdir(parents=True, exist_ok=True)
        for f in DESIGN_FILES:
            src = d / "agent" / "design" / f"{f}.md"
            if src.is_file():
                shutil.copyfile(src, out / f"{f}.md")
        z = d / "agent" / "zones.md"
        if z.is_file():
            shutil.copyfile(z, out / "zones.md")
    return out


def message_of(job: dict) -> str:
    """The designer's message: the job's summary and instructions (the architect's words through the studio agent)."""
    parts = [(job.get("summary") or "").strip(), (job.get("instructions") or "").strip()]
    return "\n\n".join(x for x in parts if x) or "Design this apartment."


def command(d: Path, job: dict, apt: str, out: Path, effort: str, limit_min: float, existing: list[Path]) -> list[str]:
    from . import owncode as OC
    brief = d / "agent" / "apts" / apt / "brief.json"
    msg = d / FAST_FILE / apt / "message.md"
    if not msg.is_file():
        msg.parent.mkdir(parents=True, exist_ok=True)
        msg.write_bytes((message_of(job) + "\n\n" + BESIDE_TARGET + "\n").encode("utf-8"))
    args = ["floorplan", "design", str(brief), "--out", str(out), "--design", str(design_dir(d)), "--message-file", str(msg),
            "--agent", "claude-code", "--model", (job.get("fast") or {}).get("model") or EF.DESIGN_MODEL,
            "--max-checks", str(int((job.get("fast") or {}).get("max_checks") or MAX_CHECKS)), "--tool-timeout-s", str(TOOL_S), "--timeout-min", f"{limit_min:g}",
            "--no-review", "--no-archive-lookup", "--prompt", "fast", "--effort", effort]
    own = json.loads(brief.read_text(encoding="utf-8")).get("existing_designs") or []
    if existing or any(e.get("role") == "differ" for e in own):     # the offer's interiors, or the project's own designs
        args += ["--mode", "alternative"]
        for f in existing:
            args += ["--existing", str(f)]
    return OC.command(sys.executable, "stc.cli", args, flags=())


def studio_verdict(d: Path, apt: str, plan: Path) -> dict:
    """{valid, target, missed} of a designer's plan by the studio's own verdict, the one the runner's measuring gives it
    at the end of the job (the job's files and zone list); {} when it cannot be judged here (the designer's own check
    then stands until that measuring)."""
    from stc.floorplan import designfiles as DF
    from stc.floorplan import tools as TL
    from stc.floorplan import zones as Z
    from . import verdict as VD
    try:
        brief = json.loads((d / "agent" / "apts" / apt / "brief.json").read_text(encoding="utf-8"))
        doc = json.loads(plan.read_text(encoding="utf-8"))
        files, zones = VD.job_files(d / "agent", DF.load(d / "agent" / "design")), Z.load_for(d / "agent")
        rf, zl = VD.in_force(files, zones)
        with _JUDGE_LOCK:
            chk = VD.check(brief, doc, files, zones, TL.run_measure(brief, doc, zl, files=rf))
    except Exception:   # noqa: BLE001
        return {}
    valid, target, missed = VD.of(chk)
    return {"valid": valid, "target": target, "missed": [f["id"] for f in missed]}


def differ_files(d: Path, job: dict, apt: str) -> list[Path]:
    """The stored interiors the offer showed for `apt` (placed on it), as files under the job's result/."""
    rels = ((job.get("differ_from") or {}).get(apt)) or []
    return [d / "result" / r for r in rels if (d / "result" / r).is_file()]


def attempt(d: Path, job: dict, apt: str, n: int, effort: str, limit_min: float, existing: list[Path], procs: dict,
            cancel: threading.Event | None = None) -> dict:
    """One designer run of `apt` in `fast/<apt>/<n>/`, to its end; its record (`run.json` `fast`). `cancel`: set by a
    designer of the same apartment that reached TARGET first; this one is then stopped (`cancelled`)."""
    from . import owncode as OC
    from stc.floorplan import run as RN
    out = d / FAST_FILE / apt / str(n)
    log = d / "logs" / f"fast-{apt}-{n}.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    rec = {"n": n, "effort": effort, "limit_min": limit_min, "folder": str(out.relative_to(d)).replace("\\", "/"),
           "existing": len(existing), "started": Q.now()}
    t0 = time.time()
    flags, kw = 0, {}
    if os.name == "nt":
        flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
    else:
        kw["start_new_session"] = True
    env = OC.python_first(OC.first_on_path(dict(os.environ, PYTHONIOENCODING="utf-8")))
    env = AE.for_agent(env, PYTHONPATH=env["PYTHONPATH"])     # the designer and its tools: the short list of names, and the studio's code
    with open(log, "ab") as fh:
        p = subprocess.Popen(command(d, job, apt, out, effort, limit_min, existing), cwd=str(d), stdin=subprocess.DEVNULL,
                             stdout=fh, stderr=subprocess.STDOUT, creationflags=flags, env=env, **kw)
        procs[f"{apt}/{n}"] = p
        stopped = cancelled = False
        hard = limit_min * 60 + 300          # the run's own limit plus its measuring; never reached in practice
        while True:
            try:
                rec["exit"] = p.wait(timeout=POLL_S)
                break
            except subprocess.TimeoutExpired:
                pass
            if _stop_requested(d) or time.time() - t0 > hard:
                stopped = _stop_requested(d)
                RN.kill_tree(p.pid)
            elif cancel is not None and cancel.is_set():
                cancelled = True
                RN.kill_tree(p.pid)
        procs.pop(f"{apt}/{n}", None)
    rec["wall_s"] = round(time.time() - t0, 1)
    rec["stopped"] = stopped
    if cancelled:
        rec["cancelled"] = True
    st = Q.load(out / "status.json") or {}
    run = Q.load(out / "run.json") or {}
    step = (run.get("steps") or {}).get("designer") or {}
    summ = st.get("summary") or run.get("summary") or {}
    ts = step.get("token_split") or {}
    rec.update(state=st.get("state"), error=st.get("error"), designer_s=step.get("wall_s"), tokens=ts.get("total"),
               out_tokens=ts.get("out"), turns=ts.get("turns"), cost_usd=step.get("cost_usd"), valid=summ.get("valid"),
               target=summ.get("target"), furniture_score=summ.get("furniture_score"), timed_out=bool(step.get("timed_out")),
               stop=bool(step.get("stop")), five_hour_pct=(step.get("meters") or {}).get("five_hour_last_pct"),
               calls=step.get("calls"), variant=run.get("variant"))
    if rec.get("tokens") is None:          # a run ended at its limit has no result event: its messages counted
        rec.update(stream_tokens(out / "logs" / "designer.log"))
    var = run.get("variant") or "V1"
    plan = out / "result" / f"{var}.layout.json"
    if not plan.is_file() and (out / "designer" / "plans" / f"{var}.layout.json").is_file():
        plan = out / "designer" / "plans" / f"{var}.layout.json"     # handed in, then stopped: kept (R9)
    if not plan.is_file() and not stopped and not cancelled:
        got = best_checked(out / "designer")                         # at a limit: the best checked drawing, not nothing
        if got:
            plan = got["file"]
            rec.update(valid=got["valid"], target=got["target"], furniture_score=got.get("furniture_score"),
                       taken="the best checked drawing (the designer handed in none)")
    rec["plan"] = str(plan.relative_to(d)).replace("\\", "/") if plan.is_file() else None
    if rec["plan"] and staged(rec) and not stopped and not cancelled:
        rec.update(studio_verdict(d, apt, plan))                     # reached TARGET by its own check: by the studio's too?
    des = out / "result" / f"{var}.design.json"
    rec["design"] = str(des.relative_to(d)).replace("\\", "/") if des.is_file() else None
    rec["finished"] = Q.now()
    return rec


def best_checked(designer: Path) -> dict | None:
    """The best drawing the designer's own checks judged (`work/checks.jsonl` with the copy the check tool kept of each
    drawing, `work/checked/`): valid and on target first, then valid, then the fewest failed rules, the latest of equals.
    {file, valid, target, furniture_score}, or None when nothing was checked or no copy is left."""
    wd = Path(designer) / "work"
    log = wd / "checks.jsonl"
    rows = []
    if log.is_file():
        for i, line in enumerate(log.read_text(encoding="utf-8", errors="replace").splitlines()):
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                continue
            f = wd / str(r.get("copy") or "") if isinstance(r, dict) and r.get("copy") else None
            if f is None or not f.is_file():
                continue
            rows.append({"file": f, "valid": r.get("valid") is True, "target": r.get("target") is True,
                         "failed": len(r.get("failed") or []), "furniture_score": r.get("furniture_score"), "i": i})
    if not rows:
        return None
    return min(rows, key=lambda r: (not (r["valid"] and r["target"]), not r["valid"], r["failed"], -r["i"]))


def stream_tokens(log: Path) -> dict:
    """The tokens of a Claude stream without a result event (a run stopped at its limit), summed over its assistant
    messages (each message id once, its last usage): {tokens, out_tokens None, tokens_from}; {} without a readable log."""
    if not Path(log).is_file():
        return {}
    by_id: dict = {}
    for line in Path(log).read_text(encoding="utf-8", errors="replace").splitlines():
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        msg = ev.get("message") if isinstance(ev, dict) and ev.get("type") == "assistant" else None
        if isinstance(msg, dict) and isinstance(msg.get("usage"), dict):
            by_id[msg.get("id") or len(by_id)] = msg["usage"]
    if not by_id:
        return {}
    keys = ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
    tot = sum(int(u.get(k) or 0) for u in by_id.values() for k in keys)
    # the stream's messages carry the input and cache tokens in full but not the final output count (measured on H270
    # trial 1: 289k of the result event's 321k in all, 0.7k of its 33k output): the total is a lower bound, no output
    return {"tokens": tot, "out_tokens": None, "tokens_from": "messages (a lower bound)"}


def staged(rec: dict) -> bool:
    return bool(rec.get("plan")) and rec.get("valid") is True and rec.get("target") is True


def first_round(d: Path, job: dict, apt: str, k: int, existing: list[Path], procs: dict) -> list[dict]:
    """`k` designers of one apartment started together at the first effort; when one reaches TARGET the others are
    stopped. Their records, in the order they ended (the one taken first among those that reached TARGET)."""
    fast = job.get("fast") or {}
    effort, limit = fast.get("effort") or EF.DESIGN_EFFORT, float(fast.get("soft_min") or SOFT_MIN)
    if k <= 1:
        return [attempt(d, job, apt, 1, effort, limit, existing, procs)]
    cancel = threading.Event()
    done: list[dict] = []
    lock = threading.Lock()

    def one(n: int):
        try:
            rec = attempt(d, job, apt, n, effort, limit, existing, procs, cancel=cancel)
        except Exception as e:   # noqa: BLE001  (one designer's failure ends no other)
            rec = {"n": n, "effort": effort, "error": f"{type(e).__name__}: {e}", "plan": None}
        with lock:
            done.append(rec)
            if staged(rec) and not rec.get("cancelled"):
                cancel.set()                      # the first complying plan: the others stop
    ths = [threading.Thread(target=one, args=(n,), daemon=True, name=f"fast-design-{apt}-{n}") for n in range(1, k + 1)]
    for th in ths:
        th.start()
    for th in ths:
        th.join()
    return done


def apartment(d: Path, job: dict, apt: str, procs: dict) -> dict:
    """The attempts of one apartment: the first at low within the soft limit (`side_by_side` designers together, the
    first reaching TARGET taken, the others stopped), one retry at medium when none reached TARGET and all have ended
    (not after a usage stop or a stop); the plan kept."""
    fast = job.get("fast") or {}
    existing = differ_files(d, job, apt)
    t0 = time.time()
    k = side_by_side(job)
    tries = first_round(d, job, apt, k, existing, procs)
    retries = fast.get("retries")           # a record of before the setting has none: one retry, as then
    if (retries is None or int(retries) > 0) and not any(staged(t) for t in tries) \
            and not any(t.get("stop") or t.get("stopped") for t in tries) and not _stop_requested(d):
        tries.append(attempt(d, job, apt, k + 1, fast.get("retry_effort") or EF.RETRY_EFFORT, float(fast.get("retry_min") or RETRY_MIN),
                             existing, procs))
    with_plan = [t for t in tries if t.get("plan")]
    keep = next((t for t in tries if staged(t)), None) or next((t for t in with_plan if t.get("valid")), None) \
        or (with_plan[-1] if with_plan else None)
    return {"apartment": apt, "attempts": tries, "kept": keep["n"] if keep else None, "staged": bool(keep and staged(keep)),
            "side_by_side": k, "wall_s": round(time.time() - t0, 1) if k > 1 else round(sum(t.get("wall_s") or 0 for t in tries), 1)}


def run(d: Path, job: dict, run_doc: dict, on_state=None) -> dict:
    """The design step of a fast design job (the module's docstring): a step record as `runner.run_agent` returns one,
    with the per-apartment record in `run_doc["fast"]`. The plans and the report go into `agent/` for `runner.collect`."""
    d = Path(d)
    apts = [a["id"] for a in job.get("apartments") or []]
    fast = job.get("fast") or {}
    n = max(1, min(int(fast.get("at_once") or 1), len(apts) or 1))
    t0 = time.time()
    step = {"agent": "claude-code", "model": fast.get("model") or EF.DESIGN_MODEL, "effort": fast.get("effort") or EF.DESIGN_EFFORT,
            "output": "claude-stream-json", "command": "stc floorplan design --prompt fast (one per apartment, see run.json fast)",
            "started": Q.now(), "finished": None, "exit": None, "stopped": False, "timed_out": False, "session": None,
            "resumed": False, "fast": True, "at_once": n}
    run_doc["steps"]["agent"] = step
    run_doc["fast"] = {"settings": fast, "apartments": {}}
    Q.dump(d / "run.json", run_doc)
    results: dict = {}
    procs: dict = {}
    todo = list(apts)
    lock = threading.Lock()

    def worker():
        while True:
            with lock:
                if not todo or _stop_requested(d):
                    return
                apt = todo.pop(0)
            try:
                results[apt] = apartment(d, job, apt, procs)
            except Exception as e:   # noqa: BLE001  (one apartment's failure ends no other)
                results[apt] = {"apartment": apt, "attempts": [], "kept": None, "staged": False, "error": f"{type(e).__name__}: {e}"}
            with lock:
                run_doc["fast"]["apartments"][apt] = results[apt]
                Q.dump(d / "run.json", run_doc)
            if on_state:
                try:
                    on_state(len(results), len(apts))
                except Exception:   # noqa: BLE001  (a stop asked for: the other designers end on their own poll)
                    pass

    ths = [threading.Thread(target=worker, daemon=True, name=f"fast-design-{k}") for k in range(n)]
    for th in ths:
        th.start()
    for th in ths:
        th.join()
    plans = take_plans(d, job, results)
    write_report(d, job, results, plans)
    all_tries = [t for r in results.values() for t in r.get("attempts") or []]
    toks = [t.get("tokens") for t in all_tries if isinstance(t.get("tokens"), int)]
    costs = [t.get("cost_usd") for t in all_tries if isinstance(t.get("cost_usd"), (int, float))]
    pcts = [t.get("five_hour_pct") for t in all_tries if isinstance(t.get("five_hour_pct"), (int, float))]
    step.update(finished=Q.now(), wall_s=round(time.time() - t0, 1), exit=0, stopped=_stop_requested(d),
                tokens=sum(toks) if toks else None, cost_usd=round(sum(costs), 4) if costs else None,
                five_hour_pct=max(pcts) if pcts else None, plans=len(plans), staged=sum(1 for r in results.values() if r.get("staged")))
    if not plans:
        stops = [t for t in all_tries if t.get("stop")]
        if stops:
            step.update(stop=True, error=stops[0].get("error") or "the designer stopped on a usage or credit limit")
        elif not step["stopped"]:
            errs = [t.get("error") for t in all_tries if t.get("error")] + [r["error"] for r in results.values() if r.get("error")]
            step["error"] = "no designer handed in a plan" + (f" ({errs[0]})" if errs else "")
    Q.dump(d / "run.json", run_doc)
    return step


def take_plans(d: Path, job: dict, results: dict) -> dict:
    """The kept plan of each apartment into `agent/plans/<apt>/A.layout.json` (and its design report); {apt: ["A"]}."""
    plans = {}
    for apt, r in results.items():
        t = next((x for x in r.get("attempts") or [] if x["n"] == r.get("kept")), None)
        if not t or not t.get("plan"):
            continue
        dst = d / "agent" / "plans" / apt
        dst.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(d / t["plan"], dst / "A.layout.json")
        if t.get("design"):
            shutil.copyfile(d / t["design"], dst / "A.design.json")
        plans[apt] = ["A"]
    return plans


def write_report(d: Path, job: dict, results: dict, plans: dict) -> None:
    """`agent/report.json` written by the studio (the fast designer writes no job report; the tools fill each design
    report)."""
    done, dnw = [], []
    for apt in [a["id"] for a in job.get("apartments") or []]:
        r = results.get(apt) or {}
        tries = r.get("attempts") or []
        how = "; ".join(f"attempt {t['n']} at {t['effort']}: {round((t.get('wall_s') or 0) / 60, 1)} min, "
                        + ("reached TARGET" if staged(t) else "stopped when another designer's plan was taken" if t.get("cancelled")
                           else "valid, below TARGET" + (f" (not met: {', '.join(t['missed'])})" if t.get("missed") else "") if t.get("valid") else
                           "usage stop" if t.get("stop") else "no plan" if not t.get("plan") else "not valid")
                        + (", " + t["taken"] if t.get("taken") else "")
                        for t in tries)
        if apt in plans:
            done.append({"apartment": apt, "what": f"designed by the fast designer ({how})", "plans": ["A"]})
        else:
            dnw.append({"what": f"{apt}: no plan", "why": how or r.get("error") or "the designer did not run"})
    staged_n = sum(1 for r in results.values() if r.get("staged"))
    summary = (f"{len(plans)} of {len(results)} apartments designed, {staged_n} reaching TARGET; one fast designer per apartment "
               f"(Claude Opus, effort low, one retry at medium).")
    Q.dump(d / "agent" / "report.json", {"asked": job.get("summary") or "", "done": done, "worked": [], "did_not_work": dnw,
                                         "summary": summary, "written_by": "studio (fast design, H270)"})
