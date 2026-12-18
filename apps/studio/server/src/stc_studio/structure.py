"""Step 4, Structure (T022, H225; docs/integration/PLAN_steps-3-4.md Task 5; decision IN56): which interior walls of the
designs in use carry, and the utilisation, from Patrick Schäferling's surrogate (`stc.structure`). The numbers are a
comparison between designs, not a structural proof.

A structure run sends one request `stc-structure-request@1` with stages `["thin"]`: every apartment of the subdivision
with its design in use as its single `fixed` candidate (the conversion of `candidates.world_cells`), an apartment
without a design (or whose design no longer fits its outline) with no candidate. The locked apartments (H342, `locks`) are listed in
`keep_walls` [[storey, unit]]: the worker hides their interiors from the thinning, so none of their walls is a candidate. H350: a locked
apartment keeps its walls exactly as the design in use has them: the walls an earlier run made non-load-bearing go in
`keep_walls_off` (`kept_walls`), the worker takes them out of the wall map before the thinning and lists them as not
load-bearing in the result; its load-bearing walls stay in the map, carry and are checked with every other wall. The engine runs in its own process
(`stc.structure.client`); a thread of this server waits for it and writes the answer.

    subdivisions/S<n>/structure/R<k>/        the engine's run folder (request, progress, result, run.json) and
                                             inputs.json {designs: {apartment: design id in use}} at the start
    subdivisions/S<n>/structure/R<k>.json    this module, when the run ended done: {format stc-structure-run@1, run, at,
                                             result (stc-structure-result@1), inputs}

`current` is true only while the designs in use equal `inputs.designs`: after another design is put in use the page
says the result is out of date and draws no flag of it; `stale_since` (only while not current) is the time the designs
first differed (`stale_since`, from state.json). Nothing starts a new run by itself.

Routes: `structure_run {folder, subdivision, tolerance?, pipeline?, by_run?}` -> {run} (H341: `tolerance` in per cent, 0 to
20, else the pipeline's, else the project's setting; kept in `inputs.json`); `structure_state {folder, subdivision}` -> {run, state (none,
running, done, failed), stage, done, total, message, seconds, error}; `structure_read {folder, subdivision}` -> {run,
current, result, inputs} of the newest run that ended done, {run: null, current: false, result: null, inputs: null}
without one.
"""
from __future__ import annotations

import json
import os
import re
import threading
from pathlib import Path

from . import candidates as C
from . import jobs as J
from . import queue as Q
from . import texts as T

PREFIX = J.PREFIX
FORMAT = "stc-structure-run@1"
STAGES = ["thin"]
RUN_RE = re.compile(r"^R(\d+)$")

_LOCK = threading.RLock()
_WATCH: dict = {}        # (project, sid, run) -> the thread that waits for the engine


class StructureRunError(ValueError):
    pass


def _pj():
    return J._pj()


def _fill():
    from . import fill as F
    return F


def structure_dir(p, sid: str) -> Path:
    return _pj().subdivision_dir(p, sid) / "structure"


def run_ids(p, sid: str) -> list[str]:
    """The structure runs of subdivision `sid` (their run folders), oldest first."""
    d = structure_dir(p, sid)
    if not d.is_dir():
        return []
    ks = {int(m.group(1)) for x in d.iterdir() if x.is_dir() and (m := RUN_RE.match(x.name))}
    return [f"R{k}" for k in sorted(ks)]


def _key(p) -> str:
    return os.path.normcase(str(Path(p).resolve()))


def _subdivisions(p) -> list[str]:
    try:
        return [s["id"] for s in _pj().load(p).get("subdivisions") or [] if isinstance(s, dict) and s.get("id")]
    except Exception:   # noqa: BLE001
        return []


def busy(p) -> str | None:
    """Why no fill or structure run may start in project `p` now (a structure run is running), or None."""
    SC = _client()
    for sid in _subdivisions(p):
        ids = run_ids(p, sid)
        if ids and SC.state(structure_dir(p, sid) / ids[-1]).get("state") == "running":
            return T.coded(f"the structure run {ids[-1]} of {sid} is still running", "structure.busy", run=ids[-1], sid=sid)
    return None


def _client():
    from stc.structure import client as SC
    return SC


def start(p, sid: str, after_fill: bool = False, tolerance: int | None = None, pipeline: dict | None = None,
          by_run: bool = False) -> dict:
    """Start a structure run of subdivision `sid`: {run}; on a building too large for the structure model none is
    started: {run: null, skipped: "outline too large", why} (2026-12-15, `precheck.skip_of`). Refused (StructureRunError, in words) while a fill (unless
    the fill itself calls, `after_fill`) or a structure run of the project is running, without an export, or when no
    apartment has a design in use. `tolerance` (H341, the Walls card): how much more than its load with every wall in
    place a spot may carry, in per cent, 0 to 20 (`tol` of the request, tolerance / 100); None: the project's pipeline
    setting (default 5). Kept in `inputs.json` with `pipeline` and `by_run`."""
    SC = _client()
    p = Path(p)
    _pj().subdivision(p, sid)
    if not (_pj().subdivision_dir(p, sid) / "export.json").is_file():
        raise StructureRunError(T.coded(f"{sid} has no export of the apartment-mix app (export.json); open it in the app once, then run",
                                        "structure.error.no_export", sid=sid))
    from . import precheck as PC
    skip = PC.skip_of(_pj().subdivision_dir(p, sid))     # 2026-12-15: a building too large for the structure model
    if skip:
        return dict(skip, run=None)          # skipped, not refused: nothing is blocked, the structure is not checked
    F = _fill()
    with _LOCK:
        why = (None if after_fill else F.busy(p)) or busy(p)
        if why:
            m = T.message_of(why)      # the reason's own code names the kind: fill.busy, structure.busy
            raise StructureRunError(T.coded(f"a structure run cannot start now: {why}", "structure.error.busy." + (m["code"] or "other").split(".")[0],
                                            dict(m["params"], why=str(why))))
        use = F.designs_in_use(p, sid)
        fixed = {apt: C.design_candidate(p, sid, apt, pid) for apt, pid in use.items()}
        if not any(fixed.values()):
            raise StructureRunError(T.coded(f"no apartment of {sid} has a design in use that fits its outline: fill the apartments first",
                                            "structure.error.no_design", sid=sid))
        from . import pipeline as PL
        tol = PL.settings_of(p)["walls"]["tolerance"] if tolerance is None else PL._whole(tolerance, 0, PL.TOLERANCE_MAX, "tolerance")
        req = F.request_of(p, sid, STAGES, {}, fixed)
        # H342, the one lock rule: the walls of the locked apartments stay as they are (not offered to the thinning)
        from . import locks as LK
        um = C.units_of(p, sid)
        kept = [apt for apt in LK.locked(p, sid) if fixed.get(apt) and um.get(apt)]
        sides = kept_room_sides(p, sid, kept, fixed, um)
        off, came = kept_walls(p, sid, kept + list(sides), use, um, sides)
        if kept:
            req["keep_walls"] = [[um[a]["storey"], um[a]["unit"]] for a in kept]
        if sides:
            req["keep_sides"] = [[um[a]["storey"], um[a]["unit"], w] for a, w in sides.items()]
        if off:
            req["keep_walls_off"] = off
        req["tol"] = tol / 100
        ids = run_ids(p, sid)
        run = f"R{int(ids[-1][1:]) + 1 if ids else 1}"
        rd = structure_dir(p, sid) / run
        rd.mkdir(parents=True, exist_ok=True)
        Q.dump(rd / "inputs.json", {"designs": use, "at": J.now(), "locked": kept, "tolerance": tol, "by_run": bool(by_run),
                                    **({"pipeline": pipeline} if pipeline else {}), **({"kept_from": came} if came else {}),
                                    **({"locked_rooms": sorted(sides)} if sides else {})})
        PL.stamp_walls(p, sid, run, tol, bool(by_run))
        try:
            SC.start(req, rd)
        except Exception as e:
            Q.dump(rd / "failed.json", {"error": f"{type(e).__name__}: {e}", "at": J.now()})
            raise StructureRunError(T.coded(f"the structure engine could not start: {e}", "structure.error.engine", why=str(e)))
        t = threading.Thread(target=_watch, args=(p, sid, run), name=f"structure {sid} {run}", daemon=True)
        _WATCH[(_key(p), sid, run)] = t
        t.start()
    return {"run": run}


def kept_room_sides(p, sid: str, kept: list, fixed: dict, um: dict) -> dict:
    """H350: {apartment: the world sides on the borders of its locked rooms} of the apartments with locked rooms that are
    not locked themselves (a locked apartment keeps every wall)."""
    from . import locks as LK
    out = {}
    for apt, x in LK.locked_rooms(p, sid).items():
        if apt in kept or not fixed.get(apt) or not um.get(apt):
            continue
        try:
            w = LK.room_sides(p, x["design"], x["rooms"], _pj().apartment_brief(p, sid, apt))
        except Exception:   # noqa: BLE001  (a design that cannot be read keeps nothing beyond the apartment's own rule)
            continue
        if w:
            out[apt] = w
    return out


def kept_walls(p, sid: str, kept: list, use: dict, um: dict, sides: dict | None = None) -> tuple[list, dict]:
    """H350, the one lock rule in Walls: a locked apartment keeps its walls exactly as the design in use has them. For
    each apartment of `kept` the run its walls come from: the run the page shows (`read`) when it was made with the
    apartment's design in use, else the newest run that ended done with that design; none: the design never went
    through Walls, so all its walls are load-bearing. Returns (`keep_walls_off` of the request: [[storey, unit,
    [[x1, y1, x2, y2], ...]]], the interior walls of that run's storey that were not load-bearing (the worker takes
    only those that are walls of the unit's design); {apartment: run} of the apartments whose walls come from a run).
    With `sides` {apartment: world sides} (its locked rooms, `kept_room_sides`) only those of its walls are kept."""
    if not kept:
        return [], {}
    runs = []
    shown = read(p, sid).get("run")
    for run in ([shown] if shown else []) + [r for r in reversed(run_ids(p, sid)) if r != shown]:
        d = finalize(p, sid, run)
        if isinstance(d, dict) and isinstance(d.get("result"), dict):
            runs.append((run, d))
    off, came = [], {}
    for apt in kept:
        k, uid = um[apt]["storey"], um[apt]["unit"]
        for run, d in runs:
            if ((d.get("inputs") or {}).get("designs") or {}).get(apt) != use.get(apt):
                continue
            walls = []
            for s in d["result"].get("storeys") or []:
                if s.get("storey") != k:
                    continue
                walls = [[*w["a"], *w["b"]] for w in s.get("walls") or []
                         if w.get("kind") == "interior" and w.get("load_bearing") is False]
            if sides and apt in sides:
                mine = {_side(w) for w in sides[apt]}
                walls = [w for w in walls if _side(w) in mine]
            came[apt] = run
            if walls:
                off.append([k, uid, walls])
            break
    return off, came


def _side(w) -> tuple:
    a, b = (round(float(w[0]), 2), round(float(w[1]), 2)), (round(float(w[2]), 2), round(float(w[3]), 2))
    return (a, b) if a <= b else (b, a)


def _watch(p: Path, sid: str, run: str) -> None:
    try:
        _fill().wait_engine(structure_dir(p, sid) / run)
        finalize(p, sid, run)
    except Exception:   # noqa: BLE001  (state and read finalize again)
        pass


def finalize(p, sid: str, run: str) -> dict | None:
    """Write `R<k>.json` once the engine's run ended done (idempotent); returns its content, None while it is not done."""
    f = structure_dir(p, sid) / f"{run}.json"
    doc = Q.load(f)
    if isinstance(doc, dict):
        return doc
    rd = structure_dir(p, sid) / run
    if not rd.is_dir() or _client().state(rd).get("state") != "done":
        return None
    res = _client().result(rd)
    if not isinstance(res, dict):
        return None
    inputs = Q.load(rd / "inputs.json") or {}
    doc = {"format": FORMAT, "run": run, "at": J.now(), "result": res,
           "inputs": {"designs": dict(inputs.get("designs") or {}), **({"at": inputs["at"]} if inputs.get("at") else {}),
                      **({"locked": list(inputs["locked"])} if inputs.get("locked") else {}),
                      **({"kept_from": dict(inputs["kept_from"])} if inputs.get("kept_from") else {}),
                      **({"locked_rooms": list(inputs["locked_rooms"])} if inputs.get("locked_rooms") else {}),
                      **{k: inputs[k] for k in ("tolerance", "by_run", "pipeline") if k in inputs}}}
    with _LOCK:
        if not f.is_file():
            Q.dump(f, doc)
    return Q.load(f)


def state(p, sid: str) -> dict:
    """The newest structure run's state (`client.state` plus `run`); `none` without a run, `skipped` (with `skipped` and
    `why`) without a run on a building too large for the structure model."""
    keys = ("state", "stage", "done", "total", "message", "seconds", "error")
    ids = run_ids(p, sid)
    if not ids:
        from . import precheck as PC
        skip = PC.skip_of(_pj().subdivision_dir(p, sid))      # 2026-12-15: skipped, with its reason, on a building too large
        if skip:
            return dict({k: None for k in keys}, run=None, state="skipped", done=0, total=0, message=skip["skipped"],
                        message_code=skip.get("skipped_code"), **skip)
        return dict({k: None for k in keys}, run=None, state="none", done=0, total=0, message_code=None)
    run = ids[-1]
    rd = structure_dir(p, sid) / run
    fl = Q.load(rd / "failed.json")
    if isinstance(fl, dict):
        return dict({k: None for k in keys}, run=run, state="failed", done=0, total=0, error=fl.get("error"), message_code=None)
    s = _client().state(rd)
    out = dict({k: s.get(k) for k in keys}, run=run)
    if out["state"] == "running":
        out["message"] = _fill().engine_words(s)       # the worker's own words as they are, else plain words of its stage
    # the line's code beside it (the German version, merge 2): the worker's words are named by their pattern
    out["message_code"] = T.message_of(T.matched(out["message"], _fill().WORKER_WORDS)) if out.get("message") else None
    if out["state"] == "done":
        finalize(p, sid, run)
    return out


def read(p, sid: str) -> dict:
    """{run, current, result, inputs} of the newest run that ended done (module docstring); after going back to an
    earlier variant (H278) the newest run made with the designs in use now, when there is one."""
    use = _fill().designs_in_use(p, sid)
    first = None
    for run in reversed(run_ids(p, sid)):     # newest first: the first made with the designs in use, else the newest
        d = finalize(p, sid, run)
        if not isinstance(d, dict):
            continue
        if dict((d.get("inputs") or {}).get("designs") or {}) == use:
            first = (run, d)
            break
        first = first or (run, d)
    for run, doc in [first] if first else []:
        if isinstance(doc, dict):
            inputs = doc.get("inputs") or {"designs": {}}
            cur = _fill().designs_in_use(p, sid) == dict(inputs.get("designs") or {})
            out = {"run": run, "current": cur, "result": doc.get("result"), "inputs": inputs}
            if not cur:
                since = stale_since(p, sid, inputs)
                if since:
                    out["stale_since"] = since
            return out
    return {"run": None, "current": False, "result": None, "inputs": None}


def stale_since(p, sid: str, inputs: dict) -> str | None:
    """The time the designs in use first differed from a run's `inputs.designs`, read from the subdivision's
    `state.json` (`designs.accept` keeps every design in use with the time it was put in use, `at`, and when it was
    replaced, `until`): per apartment that differs now, the earliest entry put in use after the run started (`inputs.at`)
    whose design is not the run's; the earliest of these. None when it cannot be told (a run without its start time)."""
    from . import designs as DS
    t0 = inputs.get("at")
    if not t0:
        return None
    want = dict(inputs.get("designs") or {})
    now = _fill().designs_in_use(p, sid)
    st = DS.read_state(p, sid).get("apartments") or {}
    times = []
    for apt in set(want) | set(now):
        if want.get(apt) == now.get(apt):
            continue
        e = st.get(apt) if isinstance(st.get(apt), dict) else {}
        entries = [x for x in list(e.get("history") or []) + [e.get("accepted")] if isinstance(x, dict) and x.get("at")]
        hit = [x["at"] for x in entries if x["at"] >= t0 and x.get("proposal") != want.get(apt)]
        hit += [x["until"] for x in entries if x.get("until") and x["until"] >= t0 and x.get("proposal") == want.get(apt)]
        if hit:
            times.append(min(hit))
    return min(times) if times else None


def live(p, sid: str, since: int = -1) -> dict:
    """The newest structure run's engine lines after `since` (H280; `client.live`, the worker's block "the run shown
    while it runs"): {run, state, events}; no events without a run."""
    ids = run_ids(p, sid)
    if not ids:
        return {"run": None, "state": "none", "events": []}
    run = ids[-1]
    rd = structure_dir(p, sid) / run
    return {"run": run, "state": state(p, sid).get("state"), "events": _client().live(rd, since)}


# ------------------------------------------------------------------------------------------------ routes --

def _body(body) -> tuple[Path, str]:
    body = body or {}
    p = J._project(body)
    sid = body.get("subdivision") or _pj().current(p)
    if not isinstance(sid, str) or not sid:
        raise StructureRunError("give the subdivision")
    _pj().subdivision(p, sid)
    return p, sid


def _structure_run(query, body):
    try:
        p, sid = _body(body)
        from . import pipeline as PL
        settings, by_run = PL.body_settings(body)
        tol = (body or {}).get("tolerance")
        if tol is None and settings is not None:
            tol = settings["walls"]["tolerance"]
        return 200, start(p, sid, tolerance=tol, pipeline=settings, by_run=by_run)
    except ValueError as e:
        return 400, T.error(e)


def _structure_state(query, body):
    try:
        p, sid = _body(body)
    except ValueError as e:
        return 400, T.error(e)
    return 200, state(p, sid)


def _structure_read(query, body):
    try:
        p, sid = _body(body)
    except ValueError as e:
        return 400, T.error(e)
    return 200, read(p, sid)


def _structure_live(query, body):
    try:
        p, sid = _body(body)
    except ValueError as e:
        return 400, T.error(e)
    v = (body or {}).get("since")
    return 200, live(p, sid, v if isinstance(v, int) and not isinstance(v, bool) else -1)


ROUTES = {("POST", PREFIX + "structure_run"): _structure_run,
          ("POST", PREFIX + "structure_state"): _structure_state,
          ("POST", PREFIX + "structure_read"): _structure_read,
          ("POST", PREFIX + "structure_live"): _structure_live}
