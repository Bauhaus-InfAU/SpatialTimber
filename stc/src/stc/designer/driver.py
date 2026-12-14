"""The designer driver: batches, the designer call, finalisation, the spool import, resume and credit stops.

Ported from `scripts/v4_designer.py` (T029) with the A40-3S wrappers (`v4_designer_t04.py`, `v4_alternatives_t04.py`,
`cap5_t04.py`, `v4_best_drawing_t04.py`) and the rules of 2026-10-10 to 13:

- **Archive first**: the jobs come from `plan.plan` (the library under the active rule set); only what is missing is drawn.
- **Batches**: at most `batch_size` records of one kind (V1 or alternatives) per run folder, at most `max_par` runs at once.
- **Designer**: any object with `name`, `model`, `tool`, `reasoning_effort`, `command(run_dir)` and `run(run_dir, timeout_s)`
  (model-agnostic, UO1). `CodexDesigner` builds the call of `deps.lock.json` (`designer.call`) and refuses to run without
  `go=True` (the architect's go, DP11); with `dry_run=True` it only returns the command. `StandInDesigner` wraps a function
  (tests and dry runs: hand-made layouts checked through the run's own `scripts/check.py`).
- **Finalisation** (5-try cap, DP4; ranking v4, AR29, with the vetoes of v3, DP6, DP7): per record and variant, only
  the first `cap` checked drawings count. An accepted drawing (V1: valid and gate D1 (a); alternatives: also distinct)
  is the result (the designer's `--final` one first, else the best accepted checked drawing by score). A V1 without one
  is decided at once: its best eligible checked drawing by ranking v4 (`exception-v4` = v3 plus R13 and DOOR version 2
  counted like the other gate failures; R7, parse and structure vetoes; judged as the checker judged it, the missing
  entrance of AR30 included) becomes a flagged gate exception, else the record is `infeasible`; an alternative without
  one is `no_alternative`. No second run.
- **Spool import**: every check line of the run's `archive_spool/spool.jsonl` goes into the archive through
  `stc.archive.add.add` with a schema-1 provenance event (`stc.archive.provenance.event`) built from what the run folder
  recorded at launch and at run time (designer, model, prompt as sent as a blob, references shown, rule set id and hash,
  gate, checker and Furnisher versions, dependency stamp, run id, batch, check number, time, tokens, wall time, stop
  reason, outcome, lineage). Idempotent (content-addressed drawings, occurrence ids from the content).
- **Credit stop**: a designer output matching `STOP_RE` stops new launches; running batches are finished, verified and
  imported; records the stop cut off are `not_reached`. `resume` clears the stop and requeues them.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
import shlex
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .. import config
from . import check as CK
from . import runfolder as RF

STOP_RE = re.compile(r"out of credits|usage limit|insufficient_quota|quota exceeded|exceeded your current quota|purchase more credits", re.I)
TOKENS_RE = re.compile(r"tokens used\s*\n\s*([\d,]+)")
BATCH_TIMEOUT_MIN = 75
ORCHESTRATION = "stc designer driver (src/stc/designer/driver.py, T007/H016)"
CAP_RULE = "5-try cap (DP4): at most 5 checked drawings per variant, no second run"


def now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def _sha_file(p) -> str:
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


# ------------------------------------------------------------------------------------------------------- designers ---

class CodexDesigner:
    """The Codex CLI call of `deps.lock.json` (`designer.call`). Never runs without `go=True`."""

    kind = "agent"

    def __init__(self, *, go: bool = False, dry_run: bool = True, codex: str = "codex"):
        lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))["designer"]
        self.model = lock["model"]
        self.tool = lock["tool"]
        self.reasoning_effort = lock.get("reasoning_effort")
        self.call_template = lock["call"]
        self.name = f"Codex CLI ({self.model})"
        self.go = go
        self.dry_run = dry_run or not go
        self.codex = codex

    def argv(self, run_dir) -> list[str]:
        run_dir = Path(run_dir).resolve()
        prompt = (run_dir / "prompt.md").read_text(encoding="utf-8")
        return [self.codex, "exec", "-m", self.model, "--approve-for-me", "--skip-git-repo-check", "-C", str(run_dir),
                "-o", str(run_dir / "last.md"), prompt]

    def command(self, run_dir) -> str:
        """The exact shell command (as in deps.lock.json `designer.call`, stdin closed)."""
        run_dir = Path(run_dir).resolve()
        q = shlex.quote
        return (f"{self.codex} exec -m {self.model} --approve-for-me --skip-git-repo-check -C {q(str(run_dir))} "
                f"-o {q(str(run_dir / 'last.md'))} \"$(cat {q(str(run_dir / 'prompt.md'))})\" < /dev/null")

    def run(self, run_dir, timeout_s: float) -> dict:
        if self.dry_run:
            return {"dry_run": True, "command": self.command(run_dir), "exit": None, "tokens": None, "stop": False, "output": ""}
        if not self.go:   # pragma: no cover  (dry_run is forced without go)
            raise PermissionError("a Codex designer run needs the architect's go (DP11): pass go=True")
        log = Path(run_dir) / "run.log"
        with open(log, "w", encoding="utf-8") as fh:
            p = subprocess.Popen(self.argv(run_dir), stdin=subprocess.DEVNULL, stdout=fh, stderr=subprocess.STDOUT, cwd=str(run_dir),
                                 creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            try:
                code = p.wait(timeout=timeout_s)
            except subprocess.TimeoutExpired:
                subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
                code = -1
        out = log.read_text(encoding="utf-8", errors="replace")
        m = TOKENS_RE.findall(out)
        return {"dry_run": False, "command": self.command(run_dir), "exit": code, "tokens": int(m[-1].replace(",", "")) if m else None,
                "stop": bool(STOP_RE.search(out)), "output": out[-4000:]}


class StandInDesigner:
    """A designer that is a Python function `fn(run_dir, run) -> dict | None` (hand-made layouts; tests and dry runs).
    The function writes layouts and runs the checker through `<run>/scripts/check.py` like any designer; it may return
    `{"stop": True}` to simulate a credit stop or `{"tokens": n}`."""

    kind = "stand-in"
    model = None
    tool = "stc.designer.driver.StandInDesigner"
    reasoning_effort = None

    def __init__(self, fn, name: str = "stand-in designer (hand-made layouts)"):
        self.fn = fn
        self.name = name

    def command(self, run_dir) -> str:
        return f"<stand-in designer {getattr(self.fn, '__name__', 'fn')} on {run_dir}>"

    def run(self, run_dir, timeout_s: float) -> dict:
        r = self.fn(Path(run_dir), CK.load_run(run_dir)) or {}
        return {"dry_run": False, "command": self.command(run_dir), "exit": r.get("exit", 0), "tokens": r.get("tokens"),
                "stop": bool(r.get("stop")), "output": r.get("output", "")}


def run_checker(run_dir, *args) -> subprocess.CompletedProcess:
    """`python scripts/check.py <args>` from `<run>/scripts`, as a designer runs it (used by stand-in designers)."""
    run_dir = Path(run_dir)
    py = CK.load_run(run_dir).get("python")
    return subprocess.run([py, "check.py", *args], cwd=str(run_dir / "scripts"), capture_output=True, text=True, encoding="utf-8",
                          errors="replace", env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1"), timeout=300)


# ----------------------------------------------------------------------------------------------------------- state ---

def state_path(work) -> Path:
    return Path(work) / "designer_state.json"


def load_state(work) -> dict | None:
    p = state_path(work)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def save_state(work, st: dict) -> None:
    from ..archive.store import replace_with_retry
    p = state_path(work)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(st, fh, indent=1, ensure_ascii=False)
    replace_with_retry(tmp, p)


def init_state(plan: dict, *, ruleset: str, settings: dict) -> dict:
    st = {"format": 1, "created": now(), "brief": plan["brief"], "version": plan.get("version"), "ruleset": ruleset,
          "settings": settings, "records": {}, "queue": [], "batches": {}, "stopped": None, "next_batch": 1, "log": []}
    for kind in ("V1", "alternatives"):
        for j in plan["jobs"]:
            if j["kind"] != kind:
                continue
            k = f"{kind}/{j['record']}"
            st["records"][k] = {"job": j, "kind": kind, "record": j["record"], "status": "queued", "attempts": [], "result": None}
            st["queue"].append(k)
    st["skipped"] = plan.get("skipped") or []
    return st


def form_batch(st: dict, batch_size: int) -> list[str]:
    kind, pick = None, []
    for k in st["queue"]:
        r = st["records"][k]
        if kind is None:
            kind = r["kind"]
        if r["kind"] != kind:
            continue
        pick.append(k)
        if len(pick) >= batch_size:
            break
    return pick


# ---------------------------------------------------------------------------------------------------- finalisation ---

def _checked(run_dir, rid: str, variant: str, cap: int) -> list[dict]:
    """The first `cap` distinct drawings checked under this variant (log order), each its LAST log entry (a free
    re-check, e.g. --final, updates the time)."""
    entries = CK.read_checks(run_dir, rid)
    first = CK.checked_drawings(run_dir, rid, variant=variant)
    keys = [k for k, _ in first][:cap]
    last = {}
    for e in entries:
        k = CK.drawing_key(e.get("grid"), e.get("legend"), e.get("doors"))
        if k in keys:
            last[k] = e
    return [last[k] for k in keys]


def best_failed(run_dir, run: dict, rid: str, entries: list[dict]) -> dict | None:
    """The best eligible drawing by ranking v4 (`check.EXCEPTION_RANKING`, AR29) among `entries` (re-measured in memory
    and judged as the checker judged them, `check.judge`), or None. The rule set's own ranking (`exception-v3` for
    `base-2026-10-13`, frozen) is not used: it does not count R13 and counts DOOR version 2 together with version 1."""
    from ..evals import rankings as K
    from ..evals import rulesets as RS
    rs = CK.load_json(Path(run_dir) / "ruleset.json")
    shape = CK.load_shape(run_dir, rid)
    block = CK.load_shape_block(run_dir, rid)
    rk = RS.resolve_ranking(CK.EXCEPTION_RANKING)
    cr = K.compile_ranking(rk)
    cands, keep = [], []
    for e in entries:
        lay = {"shape_id": rid, "variant": e.get("variant"), "grid": e["grid"], "legend": e["legend"], "doors": e.get("doors") or []}
        try:
            meas = CK.measure(shape, block, lay)
        except Exception:   # noqa: BLE001  (a drawing that cannot be measured is not a candidate)
            continue
        if meas["m"] is None:
            continue
        m = meas["m"]
        m.setdefault("occurrence", {})["time"] = e.get("time")
        cands.append({"m": m, "result": CK.judge(rs, m)})
        keep.append(e)
    if not cands:
        return None
    r = cr.rank(cands)            # order: the eligible candidates, best first (vetoed ones are in `ineligible`)
    if r["pick"] is None:
        return None
    i = r["pick"]
    return {"entry": keep[i], "ranking": rk["ranking"], "failed": cands[i]["result"]["failed"]}


def record_verdict(run_dir, run: dict, rid: str) -> dict:
    """{variant: verdict} of one record of a run folder (also for a run an agent designed by hand: `stc designer
    finalize`): `accepted` (the designer's `--final` drawing when it is accepted and among the counted checks, else the
    best accepted checked drawing by score), `not_attempted`, for V1 `gate_exception` (best eligible drawing by ranking
    v4, AR29) or `infeasible`, for alternatives `no_alternative`. Only the first `cap` checked drawings per variant count."""
    run_dir = Path(run_dir)
    kind = run["kind"]
    cap = run["shapes"][rid]["cap"]["per_variant"]
    out = {}
    for v in run["shapes"][rid]["variants"]:
        entries = _checked(run_dir, rid, v, cap)
        acc = [e for e in entries if e.get("accepted")]
        final = None
        rp = run_dir / "designs" / rid / f"{v}.result.json"
        if rp.exists():
            fr = CK.load_json(rp)
            fk = CK.drawing_key(fr["layout"].get("grid"), fr["layout"].get("legend"), fr["layout"].get("doors"))
            final = next((e for e in acc if CK.drawing_key(e.get("grid"), e.get("legend"), e.get("doors")) == fk), None)
        if final is None and acc:
            final = max(acc, key=lambda e: (e.get("score") or 0, e.get("time") or ""))
        if final is not None:
            out[v] = {"status": "accepted", "drawing_hash": final.get("drawing_hash"), "sym": final.get("sym"), "score": final.get("score"),
                      "check_number": final.get("check_number"), "checks": len(entries)}
        elif not entries:
            out[v] = {"status": "not_attempted", "checks": 0}
        elif kind == "V1":
            bf = best_failed(run_dir, run, rid, entries)
            if bf is None:
                out[v] = {"status": "infeasible", "checks": len(entries), "rule": CAP_RULE + "; no eligible drawing (ranking v4 vetoes)"}
            else:
                e = bf["entry"]
                out[v] = {"status": "gate_exception", "checks": len(entries), "drawing_hash": e.get("drawing_hash"), "sym": e.get("sym"),
                          "score": e.get("score"), "check_number": e.get("check_number"), "failed": bf["failed"], "ranking": bf["ranking"],
                          "rule": CAP_RULE, "flag": "flagged gate exception: best attempt used although it fails the gate (DP4)"}
        else:
            out[v] = {"status": "no_alternative", "checks": len(entries), "rule": CAP_RULE}
    return out


def finalize_batch(work, st: dict, name: str, res: dict) -> None:
    b = st["batches"][name]
    run_dir = Path(b["dir"])
    run = CK.load_run(run_dir)
    b.update(status="done", end=now(), exit=res.get("exit"), tokens=res.get("tokens"), stop=bool(res.get("stop")),
             minutes=round((time.time() - b["start_ts"]) / 60, 2), command=res.get("command"), dry_run=bool(res.get("dry_run")))
    b["verify"] = {}
    for k in b["records"]:
        rec = st["records"][k]
        rid = rec["record"]
        out = record_verdict(run_dir, run, rid)
        n_checks = sum(x["checks"] for x in out.values())
        b["verify"][rid] = out
        stop = b["stop"]
        if n_checks == 0:
            rec["status"] = "not_reached"       # never touched (dry run, stop, a run that ended early): not an attempt
        elif stop and not all(x["status"] == "accepted" for x in out.values()):
            rec["status"] = "not_reached"       # cut off by the stop: not judged, not an attempt
            rec.setdefault("cut_off_in", []).append(name)
        else:
            rec["attempts"].append(name)
            sts = {x["status"] for x in out.values()}
            if sts == {"accepted"}:
                rec["status"] = "designed"
            elif rec["kind"] == "V1":
                rec["status"] = out["V1"]["status"] if out["V1"]["status"] != "not_attempted" else "infeasible"
            else:
                rec["status"] = "alternatives_partial" if "accepted" in sts else "no_alternative"
        rec["result"] = out
    if b["stop"] and not st["stopped"]:
        st["stopped"] = f"credit or quota stop in {name} at {now()}"
    st["log"].append(f"{now()} done {name}: exit {b['exit']}, tokens {b['tokens']}, stop {b['stop']}, "
                      + "; ".join(f"{r}: " + ", ".join(f"{v} {x['status']}" for v, x in o.items()) for r, o in b["verify"].items()))
    save_state(work, st)


# ------------------------------------------------------------------------------------------------------ spool import ---

def checker_version() -> str:
    from ..evals.measures import geom as GM
    return f"stc.designer.check@{_sha_file(CK.__file__)[:12]}+geom@{GM.version()}"


def furnisher_version() -> str:
    try:
        from ..evals.measures import furn as FN
        e = FN.engine()
        return f"furnisher@{e['commit_pinned'][:7]} dist {list(e['dist'].values())[0][:12]} node {e['node']}"
    except Exception as x:   # noqa: BLE001
        return f"unknown ({x!r})"


def import_spool(run_dir, home, *, check_only: bool = False, batch_info: dict | None = None) -> dict:
    """Every spool line of a run into `<home>/archive` with its provenance event. Returns counts and errors."""
    from ..archive import add as AD
    from ..archive import provenance as P
    from ..archive.store import Store
    run_dir = Path(run_dir)
    run = CK.load_run(run_dir)
    pv = run["provenance"]
    sp = run_dir / "archive_spool" / "spool.jsonl"
    lines = []
    if sp.exists():
        lines = [json.loads(x) for x in sp.read_text(encoding="utf-8").splitlines() if x.strip()]
    cnt = {"spooled": len(lines), "added": 0, "already": 0, "drawings_written": 0, "skipped": 0, "errors": []}
    prompt = (run_dir / "prompt.md").read_bytes()
    prompt_sha = hashlib.sha256(prompt).hexdigest()
    root = AD.archive_root(home)
    if not check_only and lines:
        st = Store(root)
        with st.lock:
            st.put_blob(prompt, {"kind": "prompt_as_sent", "content_type": "text/markdown", "format": "prompt-1", "run": run["run"]})
    bi = batch_info or {}
    for ln in lines:
        rid = ln["shape_id"]
        s = run["shapes"].get(rid)
        if s is None or not ln.get("grid") or ln.get("drawing_hash") is None and ln.get("stage") == "parse":
            cnt["skipped"] += 1        # unparsable drawings have no canonical form; they stay in the run folder's log
            continue
        out = ln.get("outcome") or {}
        try:
            ev = P.event(
                brief_id=run["brief"], ruleset=run["ruleset"], stamp=pv.get("dependency_stamp"), project=pv.get("project"),
                time=ln.get("time"),
                who={"designer_kind": pv.get("designer_kind"), "model": pv.get("model"), "model_version": pv.get("model_version"),
                     "tool": pv.get("tool"), "reasoning_effort": pv.get("reasoning_effort"), "orchestration": pv.get("orchestration"),
                     "session_id": pv.get("session_id") or run["run"]},
                inputs={"shape_id": s["shape_id"], "apt_type": s["type"], "prompt_template": pv.get("prompt_template"),
                        "prompt_sent_blob": prompt_sha, "existing_shown": [r["pl_id"] for r in s.get("references") or []] or None,
                        "record": rid, "variant": ln.get("variant"), "brief_version": run.get("brief_version")},
                requirements={"gate": f"D1 (a): every furnished room complete and apartment score >= {run['gate_score']:g}",
                              "checker_version": pv.get("checker_version"), "furnisher_version": pv.get("furnisher_version"),
                              "cap": run["shapes"][rid]["cap"], "check_timeout_s": run.get("check_timeout_s")},
                run={"run_id": f"{run['brief']} {run['run']}", "batch": run["run"], "attempt": 1, "check_number": ln.get("check_number"),
                     "timestamp": ln.get("time"), "check_seconds": ln.get("check_seconds"), "wall_min": bi.get("minutes"),
                     "tokens": bi.get("tokens"), "stop_reason": ("credit or quota stop" if bi.get("stop") else "none") if bi else None,
                     "exit": bi.get("exit")},
                outcome={"logged": {k: out.get(k) for k in ("valid", "gate", "stage", "failed", "score", "complete", "agreements")},
                         "final": bool(ln.get("final")), "accepted": bool(ln.get("accepted"))},
                lineage={"derivation": ["designed"], "parent_hash": None, "human_edited": False})
            drawing = {"outline_key": CK.load_shape(run_dir, rid)["outline_key"], "grid": ln["grid"], "legend": ln["legend"],
                       "doors": ln.get("doors") or [], "apt_type": s["type"]}
            r = AD.add(home, drawing, ev, shape_id=s["shape_id"], sym=ln.get("sym") or "id", check=check_only)
            if ln.get("drawing_hash") and r["hash"] != ln["drawing_hash"]:
                cnt["errors"].append(f"{rid} check {ln.get('check_number')}: archive hash {r['hash'][:12]} differs from the checker's {ln['drawing_hash'][:12]}")
            cnt["drawings_written"] += int(r["drawing_written"])
            if r["occurrence_added"]:
                cnt["added"] += 1
            else:
                cnt["already"] += 1
        except Exception as x:   # noqa: BLE001  (every failing line is reported; the others are imported)
            cnt["errors"].append(f"{rid} check {ln.get('check_number')}: {x}")
    return cnt


# ------------------------------------------------------------------------------------------------------- the loop ---

def provenance_at_launch(designer, *, session_id: str | None = None, project=None) -> dict:
    from ..archive import provenance as P
    try:
        from ..deps import stamp_cached as _stamp
    except ImportError:   # older stc.deps
        from ..deps import stamp as _stamp
    return {"created": now(), "designer_kind": getattr(designer, "kind", "agent"), "model": getattr(designer, "model", None),
            "model_version": getattr(designer, "model_version", None), "tool": getattr(designer, "tool", None),
            "reasoning_effort": getattr(designer, "reasoning_effort", None), "designer": getattr(designer, "name", None),
            "orchestration": ORCHESTRATION, "session_id": session_id, "project": P.project_info(project),
            "dependency_stamp": _stamp(), "checker_version": checker_version(), "furnisher_version": furnisher_version()}


def launch(work, st: dict, keys: list[str], designer, *, home, ruleset: str, session_id=None, project=None) -> tuple[str, Path]:
    n = st["next_batch"]
    st["next_batch"] = n + 1
    kind = st["records"][keys[0]]["kind"]
    name = f"{'batch' if kind == 'V1' else 'alt'}_{n:02d}"
    d = Path(work) / "runs" / name
    jobs = [st["records"][k]["job"] for k in keys]
    RF.prepare(d, jobs, brief=st["brief"], brief_version=st.get("version"), ruleset=ruleset, home=home,
               provenance=provenance_at_launch(designer, session_id=session_id, project=project), name=name, overwrite=True)
    st["batches"][name] = {"kind": kind, "dir": str(d), "records": keys, "status": "running", "start": now(), "start_ts": time.time()}
    for k in keys:
        st["records"][k]["status"] = "running"
        st["queue"].remove(k)
    st["log"].append(f"{now()} launch {name}: {' '.join(st['records'][k]['record'] for k in keys)}; {designer.command(d)}")
    save_state(work, st)
    return name, d


def run(work, plan: dict | None, designer, *, home=None, ruleset: str = RF.DEFAULT_RULESET, max_par: int = 2, batch_size: int = 3,
        import_to_archive: bool = True, import_home=None, session_id: str | None = None, project=None, max_batches: int | None = None,
        log=print) -> dict:
    """Run (or continue) the designer over the plan's jobs. `plan` is needed for a new work folder; a work folder with a
    state continues where it stopped (records still queued). `home` is read (shapes, references); the spool goes to
    `import_home` (default `home`). Returns the state."""
    work = Path(work)
    home = Path(home if home is not None else config.resolve_home(None).path)
    import_home = Path(import_home) if import_home is not None else home
    st = load_state(work)
    if st is None:
        if plan is None:
            raise ValueError(f"{work}: no designer state; give a plan")
        st = init_state(plan, ruleset=ruleset, settings={"max_par": max_par, "batch_size": batch_size})
        save_state(work, st)
    st.setdefault("settings_log", []).append({"time": now(), "max_par": max_par, "batch_size": batch_size, "designer": designer.name})
    launched = 0
    with ThreadPoolExecutor(max_workers=max(1, max_par)) as ex:
        while not st["stopped"] and st["queue"] and (max_batches is None or launched < max_batches):
            wave = []
            while len(wave) < max_par and st["queue"] and (max_batches is None or launched < max_batches):
                keys = form_batch(st, batch_size)
                if not keys:
                    break
                wave.append(launch(work, st, keys, designer, home=home, ruleset=ruleset, session_id=session_id, project=project))
                launched += 1
            futs = {name: ex.submit(designer.run, d, BATCH_TIMEOUT_MIN * 60) for name, d in wave}
            for name, d in wave:
                try:
                    res = futs[name].result()
                except Exception as x:   # noqa: BLE001
                    res = {"exit": -2, "tokens": None, "stop": False, "output": repr(x), "command": designer.command(d)}
                finalize_batch(work, st, name, res)
                b = st["batches"][name]
                if import_to_archive and not b.get("dry_run"):
                    b["archive_spool"] = import_spool(d, import_home, batch_info=b)
                    save_state(work, st)
                log(st["log"][-1])
                if b.get("archive_spool"):
                    log(f"  archive spool {name}: {json.dumps(b['archive_spool'])}")
    if st["stopped"]:
        for k in list(st["queue"]):
            st["records"][k]["status"] = "not_reached"
            st["queue"].remove(k)
    save_state(work, st)
    return st


def resume(work, designer, **kw) -> dict:
    """After a credit stop: clear it and requeue every `not_reached` record (retries first is moot: no second run)."""
    st = load_state(work)
    if st is None:
        raise ValueError(f"{work}: no designer state to resume")
    st["stopped"] = None
    for k, r in st["records"].items():
        if r["status"] == "not_reached" and k not in st["queue"]:
            r["status"] = "queued"
            st["queue"].append(k)
    save_state(work, st)
    return run(work, None, designer, **kw)


def status_text(st: dict) -> str:
    from collections import Counter
    c = Counter(r["status"] for r in st["records"].values())
    L = [f"designer state {st['brief']} {st.get('version')} under {st['ruleset']}: " + ", ".join(f"{k} {v}" for k, v in sorted(c.items())),
         f"stop: {st['stopped'] or 'none'}; batches {len(st['batches'])}; queue {len(st['queue'])}; skipped {len(st.get('skipped') or [])}"]
    for k, r in st["records"].items():
        res = r.get("result") or {}
        L.append(f"  {k}: {r['status']}" + (" (" + ", ".join(f"{v} {x['status']}" for v, x in res.items()) + ")" if res else ""))
    return "\n".join(L)
