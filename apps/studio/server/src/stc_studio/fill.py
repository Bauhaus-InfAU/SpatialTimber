"""Step 3, Interiors: "Fill the apartments" (T022, H225; docs/integration/PLAN_steps-3-4.md Task 4; decisions IN20, IN42,
IN56).

A fill run gives every apartment in scope an interior chosen by the structure engine (Patrick Schäferling's surrogate,
`stc.structure`) among the interiors of the archive and of the project that comply with the project's brief:

1. collecting: the apartments in scope grouped by their brief (`candidates.groups_of`: one judging serves the storeys
   and mirror images of a shape), every fitting interior placed for each group (the total of the progress), then
   judged in the search's order until 12 complying ones with distinct walls are found (`candidates.for_apartment`);
   a group left with fewer than `candidates.ENOUGH_SHAPE` (3) complying ones also gets the placements of the outline
   tier, at most 24 judged in full on it (`candidates.widen`, H255); `done`/`total` count the plans judged of the shape
   tier, the message names the apartment in work; G3: with the source "generated" ticked, the apartments still without a
   candidate (after the sources filter and the room locks) get layouts of the layout generator (`generator.step`: one
   job on the layout service for all of them, each sample judged as it comes, the best of the right room count taken,
   complying or not; the message "Layout generator: 3 apartments, try 2 of 5"); the service down is said in words and
   the run goes on without it; 2026-12-20, the fallback (`_fallback_step`): an apartment still without a candidate gets
   the nearest of the interiors judged for it that do not comply (the fewest criteria lines not met, never one with
   the wrong rooms for its type) as its one candidate, so it is filled and said not to comply (the log's row:
   `chosen_complies` false, `chosen_broken`, `fallback {candidate, lines, reasons}`; the log's `fallback` and
   `not_complying` list the apartments); 2026-12-24, the last resort (`generator.last_resort`): an apartment that has
   nothing after that, because no interior of its shape or outline with the right rooms was there to judge, gets a
   layout of the layout generator also when "generated" is not ticked; an apartment stays empty only when the layout
   service does not run, cannot take its outline or gives no layout with the right rooms;
2. choosing: one request `stc-structure-request@1` with stages `["fill", "reloop"]` (an apartment out of scope that has
   a design in use enters with that design as its single `fixed` candidate; an apartment without a candidate stays
   empty) through `stc.structure.client`; no single candidate or apartment can make the engine refuse the request
   (H276, `request_of` with `left_out`): what the request check or the engine cannot use is left out with its reason,
   listed per apartment in `left_out`, and the rest is filled; on a building too large for the structure model
   (2026-12-15, `precheck.skip_of`) no request is sent: each apartment gets the first of its complying interiors in the
   search's order, the log's `structure_skipped` is "outline too large" and its warnings say so (`SKIP_WORDS`);
3. placing: the chosen plans laid out as one job of kind `archive` (agent `placer`, the optional key `fill: {run, by,
   picks, options}` in `job.json`, as `edits.py` lays out an edit), measured (at most 4 processes), ended done and put
   in use with `designs.accept`; up to three options per apartment (2026-12-16, `place`, `more_of`): the chosen
   candidate is plan A of the job and the only one put in use; up to two more of the apartment's complying candidates
   (the next in the candidates' order that truly comply, with other walls than the chosen one, than each other and
   than every design the apartment already lists) are plans B and C of the same job, measured in full like A, ended
   done and not accepted, so the designs list offers them; a later run does not offer again what an apartment lists
   (`listed_walls`); no second row for the same interior (2026-12-17, `reuse_of`): when the chosen candidate has the
   walls of a design the apartment already lists, that design is the run's pick: it stays in use, or it is put in
   use, and no plan A is written for the apartment (the log's row names it in `reused`; a run that writes no plan
   makes no job, the log's `job` is null); the progress says what is placed ("placing 41 apartment layouts into 18
   apartment outlines"), counts plans while they are measured ("5 of 41 apartment layouts measured") and apartments
   when the run is done ("4 of 6 apartments filled");
4. the run log `subdivisions/S<n>/fill/F<k>.json`. No structure run follows (review R21, H284): the walls that do not
   carry are step 4's, which starts its own run (`structure.start`) on the designs the fill put in use; the log's
   `structure` stays null (a log of an earlier fill may name the run that followed it then).

Scope: `empty` (the apartments without a design in use, or whose design in use no longer fits the outline) or
`unlocked` (also the apartments whose design in use came from a fill: IN20, a design with `fill` in its job is not
locked, any other is). H342: a lock by hand (`locks`) counts the same: a locked apartment is never in scope, in both.

    subdivisions/S<n>/fill/F<k>.json        this module: {format stc-fill-run@1, run, at, scope, own_shape (H239: way,
                                            store, counts), facts (store, project, miss, measured, stored), job, engine,
                                            seconds, apartments [{apartment, unit, fitting, complying, chosen, reason,
                                            failing, own_shape, facts, outline (H255: {ran: False} or {ran,
                                            searched, judged, complying, not_checked, beyond, failing, facts, seconds}),
                                            candidates [{id, fit: shape or outline}], chosen_fit,
                                            reused (the design the apartment already listed with the chosen
                                            candidate's walls, kept or put in use in place of a new plan A; else null),
                                            options [{letter, candidate, fit}] (the plans of the run's job for it, A
                                            the one in use, then B and C; without A when a design was reused; []
                                            when it was not filled or nothing new was written for it),
                                            left_out [{candidate, reason}] (H276), and G3 when the generator ran for
                                            it: generated (`generator.block_of`), chosen_complies, chosen_broken;
                                            2026-12-20, for an apartment filled by the fallback: chosen_complies false,
                                            chosen_broken, fallback {candidate, lines [{id, title}], reasons (what the
                                            placed interior fails, `comply.failing_in_use`)}}],
                                            fallback (the apartments filled by the fallback), not_complying (the
                                            apartments filled with an interior that does not comply: those and the
                                            generated layouts that break lines),
                                            generator (G3, when it ran; `last_resort` true when only because nothing
                                            else was there: asked, received, seconds {gpu, cpu, wait, wall}),
                                            filled, empty, options (the plans of the run's job, A, B and C),
                                            reused (the apartments filled with a design they already listed),
                                            failing [{id, title, count}] (also per apartment),
                                            warnings (sentences a project lead can act on), details (the engine's
                                            warnings as they are), structure}
    subdivisions/S<n>/fill/F<k>/state.json  this module: the run's state (also after a restart of the server)
    subdivisions/S<n>/fill/F<k>/engine/     the engine's run folder (`stc.structure.client`: request, progress, result)

Routes: `fill_start {folder, subdivision, scope, pipeline?, by_run?}` -> {run} (`pipeline` and `by_run`: H341, the
one-button pipeline's settings and whether its Run started the fill; kept in the log and on the variant); `fill_state {folder, subdivision}` -> {run, state (none,
collecting, choosing, placing, done, failed), done, total, message, error, apartments, judging, counts, search} (the last
four: H352, `STATE_KEYS`); `fill_read {folder, subdivision}` -> the
newest F<k>.json, or {run: null}.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
from pathlib import Path

from . import candidates as C
from . import fill_search as FS
from . import generator as GE
from . import jobs as J
from . import queue as Q
from . import texts as T

PREFIX = J.PREFIX
FORMAT = "stc-fill-run@1"
STATE_FORMAT = "stc-fill-state@1"
SCOPES = ("empty", "unlocked")
STAGES = ["fill", "reloop"]
REQUEST = "stc-structure-request@1"      # `stc.structure.formats.REQUEST`; the client validates the request
WORKING = ("collecting", "choosing", "placing")
# 2026-12-15: the fill's warning on a building too large for the structure model (`precheck.skip_of`)
SKIP_WORDS = ("The structure was skipped: outline too large (the structure model takes at most 59.38 x 19.38 m); each "
              "apartment got the first of its complying interiors")
# 2026-12-20: the sentence a fallback plan's concept ends with (`_layout_of`, code plan.concept.fallback)
FALLBACK_CONCEPT = "No interior complies for this apartment: this is the nearest one, and it does not comply."
RUN_RE = re.compile(r"^F(\d+)$")
TOOL = "studio-next fill"
LETTER = "A"                # the plan a fill puts in use
MORE_LETTERS = ("B", "C")   # the further options of an apartment, offered and not put in use
OFFERED = 3                 # the interiors an apartment has to choose from after a fill, the one in use included
POLL_S = 1.0
OPTIONS = {"objective": "max", "tol": 0.05, "facade_walls": True, "support_exclude": True, "device": "auto", "threads": 4,
           "budget_s": {"fill": 600, "reloop": 300, "thin": 600}}

_LOCK = threading.RLock()
_RUNS: dict = {}        # (project, sid) -> {"run", "thread", "state", ...}: the runs of this process


class FillError(ValueError):
    pass


def _pj():
    return J._pj()


def _client():
    from stc.structure import client as SC
    return SC


# ----------------------------------------------------------------------------------------------- warm-up --

def warm_up(home) -> None:
    """At the server's start (`stc.serve.app.run`, H250), returning at once: one structure worker kept for the fills and
    the structure runs of this server (`client.keep_warm`), started now so it reads the surrogate before the first run;
    the fills' measuring pool kept (`candidates.keep_pool`); and in a thread of its own (`candidates.warm_archive`) the
    pool started and warmed, the own-shape judgement of the master files and the archive of the server's home read."""
    SC = _client()
    SC.keep_warm(True)
    SC.warm_up()
    C.keep_pool(True)       # one measuring pool for every fill of the server, started and warmed by the warm-up
    if home is not None:
        C.warm_archive(home)


# -------------------------------------------------------------------------------------------- the folder --

def fill_dir(p, sid: str) -> Path:
    return _pj().subdivision_dir(p, sid) / "fill"


def run_ids(p, sid: str) -> list[str]:
    """The fill runs of subdivision `sid`, oldest first (a log file or a run folder)."""
    d = fill_dir(p, sid)
    if not d.is_dir():
        return []
    ks = set()
    for x in d.iterdir():
        m = RUN_RE.match(x.stem if x.is_file() and x.suffix == ".json" else x.name)
        if m:
            ks.add(int(m.group(1)))
    return [f"F{k}" for k in sorted(ks)]


def read_json(f: Path):
    try:
        return json.loads(Path(f).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _key(p) -> str:
    return os.path.normcase(str(Path(p).resolve()))


def _alive(r: dict | None) -> bool:
    return bool(r) and r.get("thread") is not None and r["thread"].is_alive()


def busy(p) -> str | None:
    """Why no fill may start in project `p` now (a fill of this process is running), or None."""
    k = _key(p)
    with _LOCK:
        for (pk, sid), r in _RUNS.items():
            if pk == k and _alive(r):
                return T.coded(f"the fill {r['run']} of {sid} is still running", "fill.busy", run=r["run"], sid=sid)
    return None


def designs_in_use(p, sid: str) -> dict:
    """{apartment: the id of its design in use} of subdivision `sid` (state.json; apartments without one left out)."""
    from . import designs as DS
    out = {}
    for apt, e in (DS.read_state(p, sid).get("apartments") or {}).items():
        acc = e.get("accepted") if isinstance(e, dict) else None
        if isinstance(acc, dict) and acc.get("proposal"):
            out[apt] = acc["proposal"]
    return out


def from_fill(p, pid: str) -> bool:
    """Whether design `pid` came from a fill (its job has `fill`): such a design is not locked (IN20)."""
    try:
        jid = J.parse_proposal(pid)[0]
        return isinstance(J.load_job(p, jid).get("fill"), dict)
    except J.JobError:
        return False


def not_complying(p, sid: str) -> dict:
    """{apartment: {design, lines [the titles of the criteria lines it fails], words}} for every apartment of `sid` whose
    interior in use fails the project's criteria as they stand now: the stored facts of the interior judged by the
    studio's check (`comply.verdicts`: nothing is measured). An interior without stored facts, or one the check cannot
    read, is not listed: only a failure that is known makes a run place an apartment anew. {} when it cannot be told."""
    try:
        from . import comply as CP
        rows = [r for r in CP.in_use(p, sid)["apartments"] if r.get("design") and r.get("plan") is not None]
        if not rows:
            return {}
        files = C.files_of(p)
        titles = C.titles_of(files)
        out = {}
        for apt, v in CP.verdicts(p, rows, files).items():
            if v is None or v.get("outcome") != "fails":
                continue
            ids = list(dict.fromkeys(x.get("id") for x in v.get("failed") or [] if x.get("id")))
            if not v.get("furniture_fails"):    # the furniture line is not met whenever another line fails: not a reason of its own
                ids = [i for i in ids if "D1a" not in CP._rules_of(i)] or ids
            lines = [str(titles.get(i) or C.CHECK_WORDS.get(i) or i).rstrip(".") for i in ids] or ["the plan rules"]
            out[apt] = {"design": next(r["design"] for r in rows if r["apartment"] == apt), "lines": lines,
                        "words": ", ".join(lines[:3]) + (f" and {len(lines) - 3} more" if len(lines) > 3 else "")}
        return out
    except Exception:   # noqa: BLE001  (a run then places what is empty, as before)
        return {}


def scope_of(p, sid: str, scope: str, fails: dict | None = None) -> tuple[list[str], dict]:
    """(the apartments in scope in the subdivision's order, {apartment out of scope: its design in use}).

    2026-12-18: an unlocked apartment whose interior in use no longer complies with the criteria (`not_complying`; `fails`
    when the caller has it) is in scope like an empty one, in both scopes: the run places a complying interior for it, or
    leaves it empty with the reason (`_run`). A locked one stays, as every locked apartment does.

    The one lock rule (H342, `locks`): a locked apartment (IN20's automatic lock or the architect's by hand) is never in scope;
    with a design in use it enters as fixed, locked and empty it stays empty (in neither list). Scope `empty` ("only the
    missing"): the unlocked apartments without a design in use, or whose design no longer fits; scope `unlocked` ("the
    missing and every unlocked one"): every unlocked apartment."""
    from . import designs as DS
    from . import locks as LK
    st = (DS.read_state(p, sid).get("apartments") or {})
    use = designs_in_use(p, sid)
    fails = not_complying(p, sid) if fails is None else fails
    ins, outs = [], {}
    for a in _pj().apartments(p, sid):
        apt = a["id"]
        pid = use.get(apt)
        fits = None if pid is None else DS.fit_of(p, pid, sid, apt).get("fits")
        empty = pid is None or fits is False or (fails.get(apt) or {}).get("design") == pid
        if LK.lock_of(p, sid, apt, st.get(apt) or {}, fits=fits)["locked"]:
            if pid is not None:
                outs[apt] = pid
            continue
        if empty or scope == "unlocked":
            ins.append(apt)
        else:
            outs[apt] = pid
    return ins, outs


# --------------------------------------------------------------------------------------------- the state --

def _state_file(p, sid: str, run: str) -> Path:
    return fill_dir(p, sid) / run / "state.json"


# H352 (the canvas while Apartments runs): besides its stage and count a run's state names the apartments in its scope
# (`apartments`), the ones whose interiors are judged now (`judging`: an apartment and the ones that share its shape),
# and per apartment judged so far how many complying interiors it has (`counts`), so the plan can hatch the waiting
# ones, let the judged one glow and show a gap before the run ends. `search`: the seam for the weighted search (H351),
# passed on as the run sets it (its fields are named in DESIGN.md).
STATE_KEYS = ("run", "state", "done", "total", "message", "error", "apartments", "judging", "counts", "search")
# the German version, merge 2: beside `message` and `error` their codes (`texts`): `message_codes` the messages of the
# line's sentences (joined with "; "), `error_code` the one of the error
CODE_KEYS = ("message_codes", "error_code")


def _set(p, sid: str, r: dict, **kw) -> None:
    with _LOCK:
        r.update(kw, at=J.now())
        r.update(message_codes=T.messages_of(r.get("message")), error_code=T.message_of(r.get("error")))
        doc = {"format": STATE_FORMAT, **{k: r.get(k) for k in (*STATE_KEYS, *CODE_KEYS, "at")}, "pid": os.getpid()}
    Q.dump(_state_file(p, sid, r["run"]), doc)


def state(p, sid: str) -> dict:
    """The newest fill run's state: {run, state, done, total, message, error}; state `none` without a run. A run whose
    state file says it works while no thread of this process runs it ended with the server: `failed`."""
    blank = {"run": None, "state": "none", "done": 0, "total": 0, "message": None, "error": None,
             "apartments": [], "judging": [], "counts": {}, "search": None, "message_codes": [], "error_code": None}
    with _LOCK:
        r = _RUNS.get((_key(p), sid))
        if r is not None and (_alive(r) or r.get("state") in ("done", "failed")):
            return {k: r.get(k) for k in blank}
    ids = run_ids(p, sid)
    if not ids:
        return blank
    run = ids[-1]
    doc = read_json(_state_file(p, sid, run))
    if not isinstance(doc, dict):
        log = read_json(fill_dir(p, sid) / f"{run}.json")
        return dict(blank, run=run, state="done" if isinstance(log, dict) else "failed",
                    **({} if isinstance(log, dict) else T.beside({"error": T.coded("the run left no state", "fill.error.no_state")}, "error")))
    out = dict(blank, **{k: doc.get(k) for k in blank if k in doc and k != "run" and doc.get(k) is not None}, run=run)
    if out["state"] in WORKING:
        out.update(state="failed", **T.beside({"error": T.coded("the server stopped while this run worked; start the fill again",
                                                                 "fill.error.server_stopped")}, "error"))
    from . import words as WD
    out["message_codes"] = [m if not isinstance(m, dict) or m.get("code") else T.message_of(WD.fill_warning(m.get("text"))) for m in out["message_codes"] or []]
    return out


def read(p, sid: str) -> dict:
    """The newest run log `F<k>.json`, or {run: null}; after going back to a variant before the newest fill (H278),
    the fill of that variant (`variants.fill_shown`), or {run: null} when it has none."""
    try:
        from . import variants as VA
        shown = VA.fill_shown(p, sid, run_ids(p, sid))
    except Exception:   # noqa: BLE001  (the newest, as before)
        shown = ""
    if shown is None:
        return {"run": None}
    if shown:
        doc = read_json(fill_dir(p, sid) / f"{shown}.json")
        if isinstance(doc, dict):
            return doc
    for run in reversed(run_ids(p, sid)):
        doc = read_json(fill_dir(p, sid) / f"{run}.json")
        if isinstance(doc, dict):
            return doc
    return {"run": None}


# ----------------------------------------------------------------------------------------------- the run --

def start(p, sid: str, scope: str = "empty", pipeline: dict | None = None, by_run: bool = False) -> dict:
    """Start a fill run of subdivision `sid` in a thread of its own; {run}. Refused (FillError, in words) for an
    unknown scope, a subdivision without an export, or while a fill or a structure run of the project is running.
    `pipeline` (H341): the pipeline settings the run was started with (`pipeline.check`), recorded in the run's log, on
    the variant it makes and in the project's `pipeline.json` (`made.apartments`); `by_run` whether the one Run button
    started it ("by Run" in the tree)."""
    p = Path(p)
    if scope not in SCOPES:
        raise FillError(f"scope must be one of {', '.join(SCOPES)}")
    _pj().subdivision(p, sid)       # raises for a subdivision that does not exist
    if not (_pj().subdivision_dir(p, sid) / "export.json").is_file():
        raise FillError(T.coded(f"{sid} has no export of the apartment-mix app (export.json); open it in the app once, then fill",
                                "fill.error.no_export", sid=sid))
    # 2026-12-15: a building too large for the structure model is no longer refused here: the fill runs without the
    # structure engine (`_run`, `precheck.skip_of`)
    from . import structure as ST
    with _LOCK:
        why = busy(p) or ST.busy(p)
        if why:
            m = T.message_of(why)      # the reason's own code names the kind: fill.busy, structure.busy
            raise FillError(T.coded(f"a fill cannot start now: {why}", "fill.error.busy." + (m["code"] or "other").split(".")[0],
                                    dict(m["params"], why=str(why))))
        ids = run_ids(p, sid)
        run = f"F{int(ids[-1][1:]) + 1 if ids else 1}"
        r = {"run": run, "thread": None, "state": "collecting", "done": 0, "total": 0, "message": "starting", "error": None,
             "pipeline": pipeline, "by_run": bool(by_run), "since": J.now()}
        r["message"] = T.coded("starting", "fill.msg.starting")
        _RUNS[(_key(p), sid)] = r
        _set(p, sid, r)
        t = threading.Thread(target=_run_safe, args=(p, sid, run, scope, r), name=f"fill {sid} {run}", daemon=True)
        r["thread"] = t
        t.start()
    return {"run": run}


def _run_safe(p: Path, sid: str, run: str, scope: str, r: dict) -> None:
    try:
        _run(p, sid, run, scope, r)
    except Exception as e:   # noqa: BLE001  (the run fails in words; the server goes on)
        _set(p, sid, r, state="failed", error=f"{type(e).__name__}: {e}")


def _reason(c: dict | None) -> str | None:
    """Why an apartment has no candidate, in words that claim no check that was not made (H239): the interiors of this
    shape left out because they do not comply on their own shape are named as such, those that could not be checked
    here too."""
    if c is None or c["complying"]:
        return None
    left = (c.get("own_shape") or {}).get("own_fails") or 0
    if not c["fitting"]:
        if left:
            return T.coded(f"{left} interiors of this shape in the archive, none complies on its own shape under the project's files",
                           "fill.reason.own_fails", left=left)
        return T.coded("no interior of this shape in the archive", "fill.reason.none")
    n, nc = c["fitting"], c.get("not_checked") or 0
    s = T.coded(f"{n} interiors of this shape, none complies", "fill.reason.none_complies", n=n) if not nc else \
        T.coded(f"{n - nc} of {n} interiors of this shape checked, none complies; {nc} could not be checked",
                "fill.reason.none_complies.unchecked", k=n - nc, n=n, nc=nc)
    if left:
        s = T.joined("; ", [s, T.coded(f"{left} more do not comply on their own shape and were not tried", "fill.reason.left", left=left)])
    return s


def request_of(p, sid: str, stages: list, cands: dict, fixed: dict, left_out: dict | None = None) -> dict:
    """The engine's request: the subdivision's export, `stages`, and per apartment of the subdivision its unit, storey
    and candidates: `cands[apt]` (a `for_apartment` answer: the complying ones, the engine chooses) or `fixed[apt]` (a
    single candidate {id, types, cells, walls} that must be kept, or None: no candidate).

    With `left_out` (a dict, the fill's way, H276) no single candidate or apartment can make the engine refuse the
    request: a candidate the request check finds a problem in, and the candidates of an apartment whose unit is not in
    the export, are not sent and are listed in `left_out[apt]` as {candidate, reason}; the request says `leave_out`, so
    the engine too leaves out what it cannot lay onto the building, with its reason, and runs the rest.

    A candidate's room types go by the surrogate's names (`formats.surrogate_types`: a plan's "Storage room" is its
    "Storage"), so an interior with a storage room is not left out for its name (2026-12-18)."""
    from stc.structure import formats as SF
    export = read_json(_pj().subdivision_dir(p, sid) / "export.json")
    if not isinstance(export, dict):
        raise FillError(f"the export of {sid} cannot be read")
    units = []
    um = C.units_of(p, sid)
    floors = SF.floors_of(export)
    for a in _pj().apartments(p, sid):
        apt = a["id"]
        u = um.get(apt) or {}
        e = {"unit": u.get("unit"), "storey": u.get("storey"), "apartment": apt, "fixed": None, "candidates": []}
        if apt in cands:
            e["candidates"] = [{"id": x["id"], "types": SF.surrogate_types(x["types"]), "cells": x["cells"], "walls": x["walls"]}
                               for x in cands[apt]["complying"]]
        elif fixed.get(apt) is not None:
            f = fixed[apt]
            e["candidates"] = [{"id": f["id"], "types": SF.surrogate_types(f["types"]), "cells": f["cells"], "walls": f["walls"]}]
            e["fixed"] = f["id"]
        if left_out is not None:
            k, uid = e["storey"], e["unit"]
            if not (isinstance(k, int) and 0 <= k < len(floors) and uid in {x.get("id") for x in floors[k].get("units") or []}):
                why = f"the unit {uid} of apartment {apt} on storey {k} is not in the export of {sid}"
                left_out.setdefault(apt, []).extend({"candidate": c["id"], "reason": why} for c in e["candidates"])
                continue
            keep = []
            for c in e["candidates"]:
                probs = SF.candidate_problems(c, f"apartment {apt}")
                if probs:
                    left_out.setdefault(apt, []).append({"candidate": c.get("id"), "reason": " ".join(probs)})
                else:
                    keep.append(c)
            e["candidates"] = keep
            if e["fixed"] is not None and not keep:
                e["fixed"] = None
        units.append(e)
    req = dict({"format": REQUEST, "export": export, "stages": list(stages)}, **json.loads(json.dumps(OPTIONS)), units=units)
    if left_out is not None:
        req["leave_out"] = True
    return req


def wait_engine(run_dir: Path, on_state=None, stop=None) -> dict:
    """Poll the engine's run until it is done or failed; `on_state(state)` after each poll. Returns the last state."""
    SC = _client()
    while True:
        s = SC.state(run_dir)
        if on_state:
            on_state(s)
        if s.get("state") in ("done", "failed", "none"):
            return s
        time.sleep(POLL_S)


STAGE_WORDS = {"fill": "choosing interiors", "reloop": "second pass over the apartments",
               "thin": "checking which walls can be left out", "load": "starting the engine"}
_MSG = "fill.msg."
# the structure worker's own progress words (the WORDS and `reloop_words` of stc's structure engine; they come through a file
# or the structure service, so they are named by their pattern)
WORKER_WORDS = [(re.compile(r"loading the structural model"), "engine.msg.load"),
                (re.compile(r"choosing interiors: (?P<done>\d+) of (?P<total>\d+) apartments"), _MSG + "engine.fill.count"),
                (re.compile(r"checking which walls can be left out: (?P<done>\d+) of (?P<total>\d+)"), _MSG + "engine.thin.count"),
                (re.compile(r"scoring the structure of the subdivisions: (?P<done>\d+) of (?P<total>\d+)"), "engine.msg.outlines"),
                (re.compile(r"second pass: apartment (?P<a>\d+) of (?P<n>\d+), round (?P<r>\d+) of (?P<rounds>\d+)"), "engine.msg.reloop")]


def engine_words(s: dict) -> str:
    """The words of the engine's progress for the page: the worker's own message as it is, else plain words of its
    stage with the count ("choosing interiors: 3 of 10 apartments")."""
    if s.get("message"):
        return T.matched(str(s["message"]), WORKER_WORDS)
    st, done, total = s.get("stage"), s.get("done") or 0, s.get("total") or 0
    words = STAGE_WORDS.get(st, "the engine works")
    code = _MSG + "engine." + (st if st in STAGE_WORDS else "works")
    if st == "fill" and total:
        return T.coded(f"{words}: {done} of {total} apartments", code + ".count", done=done, total=total)
    if st == "thin" and total:
        return T.coded(f"{words}: {done} of {total}", code + ".count", done=done, total=total)
    return T.coded(words, code)


LATE_RE = re.compile(r"the fill reached its budget of .*?; \d+ apartments got their first candidate without the surrogate's choice: (?P<names>.*)$")


def plain_warnings(res: dict, req: dict | None = None) -> tuple[list[str], list[str]]:
    """(warnings, details) of an engine result: `warnings` sentences a project lead can act on (the time for choosing
    ran out, with the apartments it touched; the second pass cut short), `details` every engine warning as it is."""
    details = [str(w) for w in res.get("warnings") or []]
    timed = [str(t) for t in res.get("timed_out") or []]
    if timed:
        details.insert(0, "timed out: " + ", ".join(timed))
    units = {u.get("unit"): u.get("apartment") for u in (req or {}).get("units") or []}
    out = []
    late = []
    for w in details:
        m = LATE_RE.match(w)
        if m:
            late += [units.get(x.strip(), x.strip()) for x in m.group("names").split(",") if x.strip()]
    if "fill" in timed:
        out.append(T.coded(f"{len(late)} apartments got the first fitting interior because the time for choosing ran out" +
                           (f": {', '.join(late)}" if late else ""), "fill.warn.late" + (".names" if late else ""),
                           dict({"n": len(late)}, **({"names": ", ".join(late)} if late else {}))))
    if "reloop" in timed:
        out.append(T.coded("the second pass over the apartments was cut short because its time ran out; the choices made by then are kept",
                           "fill.warn.reloop_cut"))
    if "thin" in timed:
        out.append(T.coded("the check of which walls can be left out was cut short because its time ran out; the walls found by then are shown",
                           "fill.warn.thin_cut"))
    return out, details


def collect(p: Path, sid: str, ins: list, pool, secs: dict, t0: float, say=None, source: str | None = None) -> tuple[dict, dict, dict, dict]:
    """Step 1 of a run, collecting (the module's docstring), for the apartments `ins` of subdivision `sid` on `pool`:
    (cands {apartment: the `for_apartment` answer, widened by the outline tier or shared in its group}, files, zones,
    own (the own-shape judgement)). `secs` gets the times (from `t0`, the run's start); `say(**state)` gets the progress
    (`_set`'s keywords). The seam of H261: the test building's collecting runs it without a server and without the
    engine (`tests/integration/test_app_building.py`)."""
    from . import reuse as SR
    from . import archive_add as AA
    say = say or (lambda **kw: None)
    files, zones = C.files_of(p), C.zones_of()
    pd = SR.project_designs(p)
    state = C.archive_state(AA.archive_home())
    cands: dict = {}
    say(done=0, total=0, message=T.coded("reading which archive interiors comply on their own shape", _MSG + "own_shape"))
    own = C.own_shape(p, files, zones, state=state)     # H239, way (a): kept per home and files
    secs["own_shape"] = own.get("seconds")
    from . import parametric as PM          # H346: the source setting (IN115) and the stretched lists, started now on the pool
    source = PM.source_of(p, source)
    if source == "stretched":
        PM.run_started(p, sid, files=files, zones=zones, own=own, ins=ins)
    groups = list(C.groups_of(p, sid, ins).values())
    pls: dict = {}
    t_find = time.time()
    with C.archive_memo(AA.archive_home(), state) as memo:    # H231 memo, kept per home in the process (H239)
        for k, g in enumerate(groups):      # the cheap step first: every placement, so the judging has a total
            say(done=0, total=0, message=T.coded(f"finding the interiors that fit {g[0]} ({k + 1} of {len(groups)} shapes)", _MSG + "finding",
                                                 apt=g[0], k=k + 1, n=len(groups)))
            b = _pj().apartment_brief(p, sid, g[0])         # H239: what fails on its own shape is not placed
            pls[g[0]] = C.placements_of(p, b, project_designs=pd, state=state, memo=memo, skip=C.own_skip(own, b))
    secs["placements"] = round(time.time() - t_find, 1)
    total = sum(len(C.own_filter(v, own)[0]) for v in pls.values())
    secs["find"] = round(time.time() - t0, 1)
    before = 0
    counts: dict = {}                     # H352: per apartment judged so far, its complying interiors
    for g in groups:
        rep, n = g[0], len(C.own_filter(pls[g[0]], own)[0])
        also = f" (also for {', '.join(g[1:])})" if g[1:] else ""
        sfx, alsop = (".also", {"also": ", ".join(g[1:])}) if g[1:] else ("", {})      # the code's ending and value for `also`

        def tell(k, n_, rep=rep, also=also, before=before, g=g, sfx=sfx, alsop=alsop):
            say(done=before + k, total=total, judging=list(g),
                message=T.coded(f"checking interiors for {rep}: {k} of {n_}{also}", _MSG + "checking" + sfx, dict(alsop, apt=rep, k=k, n=n_)))
        tell(0, n)
        cands[rep] = C.for_apartment(p, sid, rep, files=files, zones=zones, project_designs=pd, pool=pool, placements=pls[rep],
                                     progress=tell, own=own, source=source)
        if len(cands[rep]["complying"]) < C.ENOUGH_SHAPE:      # H255: too few to choose from, the outline tier too
            say(message=T.coded(f"finding the interiors of the same outline for {rep}{also}", _MSG + "finding_outline" + sfx, dict(alsop, apt=rep)))
            t_w = time.time()
            with C.archive_memo(AA.archive_home(), state) as memo:
                wide = C.placements_of(p, _pj().apartment_brief(p, sid, rep), project_designs=pd, state=state, memo=memo, fit=C.WIDE)
            C.widen(p, sid, rep, cands[rep], placements=wide, files=files, zones=zones, pool=pool, own=own,
                    seconds_find=time.time() - t_w, source=source,
                    progress=lambda k, n_, rep=rep, also=also, sfx=sfx, alsop=alsop: say(message=T.coded(
                        f"checking interiors of the same outline for {rep}: {k} of {n_}{also}", _MSG + "checking_outline" + sfx,
                        dict(alsop, apt=rep, k=k, n=n_))))
            secs["outline"] = round((secs.get("outline") or 0) + cands[rep]["outline"]["seconds"], 1)
        else:
            cands[rep]["outline"] = T.beside({"ran": False, "why": T.coded(f"{len(cands[rep]['complying'])} complying interiors of the same shape",
                                                                         "fill.outline.enough", n=len(cands[rep]["complying"]))}, "why")
        for m in g[1:]:
            cands[m] = C.share(cands[rep], p, sid, m)
        for m in g:
            counts[m] = len(cands[m]["complying"])
        say(counts=dict(counts), judging=[])
        before += n
    secs["collect"] = round(time.time() - t0, 1)
    secs["groups"] = len(groups)
    return cands, files, zones, own


def _run(p: Path, sid: str, run: str, scope: str, r: dict) -> None:
    t0 = time.time()
    secs = {}
    rd = fill_dir(p, sid) / run
    fails = not_complying(p, sid)       # 2026-12-18: the interiors in use that no longer comply under the criteria now
    ins, outs = scope_of(p, sid, scope, fails)
    redo = {a: f for a, f in fails.items() if a in ins}                   # placed anew, or left empty with the reason
    locked_failing = {a: f for a, f in fails.items() if a in outs}        # locked: kept as they are, and said so
    from . import variants as VA
    VA.ensure_safe(p, sid)          # H278: the variants as they stand, so this run is a variant of its own
    _set(p, sid, r, state="collecting", done=0, total=len(ins),
         message=T.coded(f"collecting the interiors of {len(ins)} apartments", _MSG + "collecting", n=len(ins)),
         apartments=list(ins), judging=[], counts={})
    sset = FS.settings(p, r)            # H364: the run's mix and sources (IN132)
    with C.fill_pool() as pool:       # H250: the server's kept pool when it keeps one
        cands, files, zones, own = collect(p, sid, ins, pool, secs, t0, say=lambda **kw: _set(p, sid, r, **kw),
                                           source="stretched" if "stretched" in sset["sources"] else "archive")
        secs["sources_out"] = FS.keep_sources(cands, sset["sources"])      # H364: the sources not chosen taken out
        rooms = _keep_locked_rooms(p, sid, ins, outs, cands)      # H350: locked rooms narrow the candidates, or keep the apartment
        for a in [a for a in redo if a not in ins]:               # kept for its locked room: it stays, and is said so
            locked_failing[a] = redo.pop(a)
        gen = _generator_step(p, sid, ins, cands, files, zones, sset, r)     # G3: the layout generator for the rest
        if gen.get("seconds") is not None:
            secs["generator"] = gen["seconds"]
        else_kept = None if GE.settings_of(sset)["on"] else _generator_step(p, sid, ins, cands, files, zones, sset, r, how=GE.from_kept)
        if else_kept and any(c.get("generated") for c in cands.values()):
            gen = else_kept
            secs["generator"] = gen.get("seconds")
        t_fb = time.time()
        fallback = _fallback_step(p, sid, ins, cands, files, zones, own, pool, sset["sources"])     # 2026-12-20: the nearest failing one
        if fallback:
            secs["fallback"] = round(time.time() - t_fb, 1)
        if not GE.settings_of(sset)["on"] and GE.missing(ins, cands):       # 2026-12-24: no apartment stays empty while a layout can be made
            gen = _generator_step(p, sid, ins, cands, files, zones, sset, r, how=GE.last_resort)
            if gen.get("seconds") is not None:
                secs["generator"] = gen["seconds"]
        GE.measured(p, sid, ins, cands, files, zones, pool)         # a generated layout is measured, counted and marked like any other
        with _LOCK:
            r["cands"] = cands          # H280: the live route draws the interiors the engine places from them
        fixed = {apt: C.design_candidate(p, sid, apt, pid) for apt, pid in outs.items()}
        engine, chosen, eng_res, warnings, details = None, {}, None, [], []
        left: dict = {}                 # H276: {apartment: [{candidate, reason}]} what the engine could not be given or use
        searching = FS.enabled()        # H351: the weighted search (module fill_search), else the engine's own passes
        req = None
        from . import precheck as PC
        skip = PC.skip_of(_pj().subdivision_dir(p, sid))     # 2026-12-15: a building too large for the structure model
        if skip and any(c["complying"] for c in cands.values()):
            # the structure engine cannot take the building: no choosing by it; each apartment gets the first of its
            # complying interiors in the search's order (one that complies before a generated one that does not)
            for apt, c in cands.items():
                pick = next((x for x in c["complying"] if x.get("complies") is not False), None) or (c["complying"][0] if c["complying"] else None)
                if pick is not None:
                    chosen[apt] = pick["id"]
            warnings = [T.coded(SKIP_WORDS, "fill.warn.structure_skipped")]
            secs["choose"] = 0.0
        elif any(c["complying"] for c in cands.values()):
            t1 = time.time()
            req = request_of(p, sid, STAGES, cands, fixed, left_out=left)
            if searching:
                inter, fstats = FS.interiors(p, sid, cands, {a: pid for a, pid in outs.items() if fixed.get(a)}, zones, pool,
                                             say=lambda **kw: _set(p, sid, r, **kw))
                secs["appliances"] = fstats["seconds"]
                secs["appliances_plans"] = {k: fstats[k] for k in ("plans", "kept", "furnished", "failed")}
                meas = None
                if sset["interior"]:        # H364: the chosen per-interior criteria, measured once per plan and kept
                    from . import interior_measures as IM
                    meas, mstats = IM.for_candidates(p, sid, cands, sset["interior"], zones, pool,
                                                     say=lambda **kw: _set(p, sid, r, **kw))
                    secs["measures"] = mstats
                req["search"] = FS.request_part(p, sid, sset["shafts"], inter, sset, meas)
                t1 = time.time()
            _set(p, sid, r, state="choosing", done=0, total=0, message=T.coded("the engine chooses the interiors", _MSG + "choosing"))
            SC = _client()
            info = SC.start(req, rd / "engine")
            engine = {k: info.get(k) for k in ("engine", "python", "pid")} if isinstance(info, dict) else None

            def on_state(s):
                kw = {"search": read_json(rd / "engine" / "search.json")} if searching else {}
                _set(p, sid, r, done=s.get("done") or 0, total=s.get("total") or 0, message=engine_words(s), **kw)
            s = wait_engine(rd / "engine", on_state)
            secs["choose"] = round(time.time() - t1, 1)
            if s.get("state") != "done":
                raise FillError(T.coded(f"the engine did not choose: {s.get('error') or s.get('state')}", "fill.error.engine",
                                        why=str(s.get("error") or s.get("state"))))
            eng_res = SC.result(rd / "engine") or {}
            if engine is not None:
                engine["result"] = eng_res.get("engine")
            warnings, details = plain_warnings(eng_res, req)
            for u in eng_res.get("units") or []:
                if u.get("apartment") in cands and u.get("chosen"):
                    chosen[u["apartment"]] = u["chosen"]
                if u.get("apartment") and u.get("left_out"):
                    left.setdefault(u["apartment"], []).extend(u["left_out"])
        # placing
        t2 = time.time()
        # how many plans are placed is known once `place` has looked at what each apartment lists (`on_start`)
        _set(p, sid, r, state="placing", done=0, total=0, message=T.coded("placing the apartment layouts", _MSG + "placing"))
        job, accepted, problems = None, [], {}
        offered: dict = {}              # {apartment: [{letter, candidate, fit}]}: the plans of the run's job, A first
        reused: dict = {}               # {apartment: the design it already listed, kept or put in use}
        if chosen:
            # the count is of plans: each apartment's chosen interior and its further options are measured alike
            job, accepted, problems = place(p, sid, run, cands, chosen, files, zones, pool,
                                            on_start=lambda n, a, k: _set(p, sid, r, done=0, total=n, message=placing_words(n, a, k)),
                                            on_done=lambda n, m: _set(p, sid, r, done=n, total=m, message=measured_words(n, m)),
                                            rooms=rooms, skipped=skip["skipped"] if skip else None, offered=offered, reused=reused)
            _relock_rooms(p, sid, rooms, chosen, accepted)
        secs["place"] = round(time.time() - t2, 1)
    # an interior that no longer complies and got no complying one leaves use: the apartment is empty, with the reason
    emptied = _take_failing_out(p, sid, {a: f["design"] for a, f in redo.items() if a not in accepted})
    # replaced: the run put another interior in use (the same one chosen again is no replacement)
    replaced = {a for a, f in redo.items() if a in accepted and reused.get(a) != f["design"]}
    # the run's node right after its designs went in use (H352: before the log is written, so the designs in use and
    # the node in use differ for as short a time as can be; `variant_record` compares them)
    # H342: the apartments this run looked at are no longer "taken out" (placed, or empty with the run's reason)
    _clear_taken_out(p, sid, ins)
    kept = sum(1 for apt in outs if apt not in ins and _locked_now(p, sid, apt))
    by = {"kind": "fill", "ref": run, "filled": len(accepted), "empty": len(ins) - len(accepted), "scope": scope, "kept": kept}
    if r.get("by_run"):
        by["run"] = True
    if r.get("pipeline"):
        by["pipeline"] = r["pipeline"]
    VA.record_safe(p, sid, by)
    titles = C.titles_of(files)
    apts = []
    gen_placed: list = []           # G3: an apartment placed with a generated layout that does not comply, in words
    # 2026-12-20: the apartments that got the nearest interior, which does not comply, and what each fails as placed
    fb_placed = [a for a in ins if a in accepted and a in fallback and chosen.get(a) == fallback[a]["candidate"]]
    fb_fails: dict = {}
    if fb_placed:
        try:
            from . import comply as CP
            fb_fails = CP.failing_in_use(p, sid, only=fb_placed)
        except Exception:   # noqa: BLE001  (the lines the judging found are in the log all the same)
            fb_fails = {}
    for apt in ins:
        c = cands[apt]
        ch = chosen.get(apt)
        reason = _reason(dict(c, complying=[]) if apt in fallback else c)     # a fallback that was not placed: why none complies
        gone = {x["candidate"] for x in left.get(apt, [])}
        n = len(c["complying"])
        if reason is None and ch is None and n and {x["id"] for x in c["complying"]} <= gone:
            reason = T.coded(f"{n} complying interior{'s' if n > 1 else ''}, none could be laid onto the building for the structural engine",
                             "fill.reason.not_laid", n=n)
        if reason is None and ch is None:
            reason = T.coded("the engine chose no interior", "fill.reason.not_chosen")
        if apt in problems:
            reason = problems[apt]
        if reason is not None and (c.get("generated") or {}).get("why"):       # G3: what the generator could not do
            reason = T.joined("; ", [reason, c["generated"]["why"]])
        if apt in redo and reason is not None:      # it had an interior: why that one left use, then why no other came
            was = f"its interior {redo[apt]['design']} no longer complies with the criteria ({redo[apt]['words']})"
            reason = T.joined("; ", [was if apt in emptied else f"{was}, and it could not be taken out of use", reason])
        fits = {x["id"]: x.get("fit") or C.FIT for x in c["complying"]}
        row = {"apartment": apt, "unit": c["unit"], "fitting": c["fitting"], "judged": c.get("judged"), "shared_with": c.get("shared_with"),
               "complying": sum(1 for x in c["complying"] if x.get("complies") is not False),
               "chosen": ch if apt in accepted else None, "reason": None if apt in accepted else reason,
               "reason_codes": [] if apt in accepted else T.messages_of(reason),
               "failing": C.failing_list(c["failing"], titles), "not_checked": c["not_checked"],
               "own_shape": c.get("own_shape"), "facts": c.get("facts"),
               "outline": c.get("outline"), "stretched": c.get("stretched"),
               "candidates": [{"id": k, "fit": v} for k, v in fits.items()],
               "chosen_fit": fits.get(ch) if apt in accepted else None, "left_out": list(left.get(apt, [])),
               "reused": reused.get(apt) if apt in accepted else None,
               "options": list(offered.get(apt) or []) if apt in accepted else []}
        if apt in redo:                 # 2026-12-18: the interior it had failed the criteria: replaced, or taken out of use
            row["redone"] = {"design": redo[apt]["design"], "lines": redo[apt]["lines"], "replaced": apt in replaced, "emptied": apt in emptied}
        if apt in fb_placed:            # 2026-12-20: filled, and it does not comply
            row["chosen_complies"] = False
            row["chosen_broken"] = list(fallback[apt]["lines"])
            row["fallback"] = {"candidate": fallback[apt]["candidate"],
                               "lines": [T.beside({"id": k, "title": C._title_coded(k, titles)}, "title") for k in fallback[apt]["lines"]],
                               "reasons": (fb_fails.get(apt) or {}).get("reasons") or []}
        if c.get("generated") is not None:          # G3: only when the generator ran for this apartment
            row["generated"] = c["generated"]
            pick = next((x for x in c["complying"] if x["id"] == ch), None) if apt in accepted else None
            if pick is not None and pick.get("fit") == GE.FIT:
                row["chosen_complies"] = bool(pick.get("complies"))
                row["chosen_broken"] = list(pick.get("broken") or [])
                if not pick.get("complies"):
                    gen_placed.append(f"{apt} has a generated layout that breaks " + (", ".join(pick.get("broken") or []) or "the criteria"))
        apts.append(row)
    gen_warn = list(gen.get("warnings") or []) + gen_placed
    if fb_placed:
        gen_warn.append(T.coded(f"{len(fb_placed)} apartment{' has' if len(fb_placed) == 1 else 's have'} no complying interior and got "
                                f"the nearest one, which does not comply: {', '.join(fb_placed)}", "fill.warn.fallback",
                                n=len(fb_placed), names=", ".join(fb_placed)))
    not_ok = sorted(x["apartment"] for x in apts if x.get("chosen") and x.get("chosen_complies") is False)
    redo_warn = [f"{a} is locked and does not comply ({f['words']}): it stays as it is" for a, f in locked_failing.items()]
    if redo:
        n_new = len(replaced)
        n_kept = sum(1 for a in redo if a in accepted and a not in replaced)       # 2026-12-20: the nearest one again
        redo_warn.insert(0, f"{len(redo)} interior{'s' if len(redo) > 1 else ''} no longer complied with the criteria: {n_new} replaced, "
                            f"{len(emptied)} left empty" + (f", {n_kept} kept as the nearest there is" if n_kept else ""))
    from . import words as WD
    gen_warn, redo_warn = [WD.fill_warning(w) for w in gen_warn], [WD.fill_warning(w) for w in redo_warn]
    run_failing: dict = {}
    run_facts: dict = {}
    for apt in ins:                     # an interior counted once per line: the apartments of one group share their judging
        c = cands[apt]
        if c.get("shared_with"):
            continue
        for k, n in c["failing"].items():
            run_failing[k] = run_failing.get(k, 0) + n
        for k, n in (c.get("facts") or {}).items():
            run_facts[k] = run_facts.get(k, 0) + n
        for k, n in ((c.get("outline") or {}).get("facts") or {}).items():     # H255: the outline tier's facts too
            run_facts[k] = run_facts.get(k, 0) + n
    secs["total"] = round(time.time() - t0, 1)
    own_log = {k: own.get(k) for k in ("way", "store", "rows", "key", "kept_in", "computed", "seconds", "counts", "error") if k in own}
    doc = {"format": FORMAT, "run": run, "at": J.now(), "scope": scope, "fit": C.FIT, "own_shape": own_log, "facts": run_facts,
           "job": job, "engine": engine, "seconds": secs,
           "apartments": apts, "filled": len(accepted), "empty": len(ins) - len(accepted),
           "fallback": list(fb_placed), "not_complying": not_ok,
           "options": sum(len(x["options"]) for x in apts), "reused": sum(1 for x in apts if x["reused"]),
           "failing": C.failing_list(run_failing, titles), "warnings": warnings + rooms["kept"] + gen_warn + redo_warn,
           "warnings_codes": [T.message_of(w) for w in warnings + rooms["kept"] + gen_warn + redo_warn], "details": details,
           "structure": None,
           "redone": {"replaced": sorted(replaced), "emptied": sorted(emptied),
                      "locked": [{"apartment": a, "design": f["design"], "lines": f["lines"]} for a, f in locked_failing.items()]},
           "structure_skipped": skip["skipped"] if skip else None,
           "pipeline": r.get("pipeline"), "by_run": bool(r.get("by_run")),
           "search": (dict(eng_res["search"]) if isinstance((eng_res or {}).get("search"), dict) else None)}
    from . import pipeline as PL       # H341: what Apartments last ran with (the step bar's reasons)
    if gen.get("ran") or gen.get("warnings"):        # G3: the generator's part of the run (only when it was on)
        doc["generator"] = {k: v for k, v in gen.items() if k != "warnings"}
    PL.stamp_fill(p, sid, run, scope, own_log.get("key"), r.get("pipeline"), bool(r.get("by_run")))
    # no structure run follows the fill (R21, H284): step 4 starts its own (module docstring, point 4)
    Q.dump(fill_dir(p, sid) / f"{run}.json", doc)
    _set(p, sid, r, state="done", done=len(accepted), total=len(ins),
         message=T.joined("; ", [T.coded(f"{len(accepted)} of {len(ins)} apartments filled", _MSG + "done", a=len(accepted), n=len(ins)),
                                 *([T.coded(f"{len(not_ok)} of them with an interior that does not comply", _MSG + "done.not_complying",
                                            k=len(not_ok))] if not_ok else []),
                                 *warnings, *rooms["kept"], *gen_warn, *redo_warn]), error=None)


def _fallback_step(p: Path, sid: str, ins: list, cands: dict, files, zones, own: dict, pool, sources=None) -> dict:
    """2026-12-20, the fallback: an apartment in scope for which no interior complies is not left empty. It gets the
    nearest of the interiors judged for it that do not comply (`candidates.note_near`: the fewest criteria lines not
    met, between equals the first in the search's order, never one with the wrong rooms for the type), as its one
    candidate, marked `complies: False`, `broken` (the lines) and `fallback`; the interiors of its shape that the
    search left out because they fail on their own shape (H239) are placed and judged now (`candidates.own_failing`),
    where the search kept no nearest plan or one that can still be beaten: one of them that complies here is a
    candidate like any other, and one that is nearer than the search's nearest (`candidates.near_rank`) takes its place. An apartment that has
    a complying candidate, or a layout of the layout generator, is not touched. The nearest plan gets full facts
    (`candidates.near_measured`), so the checks of the interior in use can say what it fails. Changes `cands` in place;
    returns {apartment: {candidate, lines}} of the apartments that got one. Never fails the run."""
    out: dict = {}
    keep = set(sources or ("archive", "stretched", "project"))
    tried: dict = {}                    # {group's first apartment: the answer of the own-shape step}
    for apt in ins:
        c = cands.get(apt)
        if c is None or c.get("complying"):
            continue
        try:
            brief = _pj().apartment_brief(p, sid, apt)
            near = C.nearest(c.get("near"), keep)
            # 2026-12-21: also where the search kept a nearest plan that can still be beaten (anything farther than one
            # line with the whole programme): an interior of the apartment's own shape that fails by less is nearer
            beatable = near is None or C.near_rank(near["n"], near["lines"]) > (1, False)
            if beatable and "archive" in keep and ((c.get("own_shape") or {}).get("own_fails") or 0) > 0:
                first = c.get("shared_with") or apt
                if first not in tried:
                    part = {"complying": [], "judged": 0, "failing": {}, "not_checked": 0,
                            "facts": {"store": 0, "project": 0, "miss": 0, "project_unfurnished": 0, "home_unfurnished": 0,
                                      "measured_full": 0, "measured_unfurnished": 0, "stored": 0}}
                    pls = C.own_failing(p, brief, own)
                    if pls:
                        C._judge(p, apt, brief, pls, files, zones, None, pool, part, set(), C.ENOUGH, lambda k, n: None,
                                 lambda s_: None, f"{len(pls)} interiors that fail on their own shape placed for the fallback")
                    tried[first] = part
                part = tried[first]
                if part["complying"]:       # one complies here after all: candidates like any other
                    c["complying"] = [C.on_brief(x, brief) for x in part["complying"]]
                    continue
                own_near = C.nearest(part.get("near"), keep)
                if own_near is not None and (near is None or C.near_rank(own_near["n"], own_near["lines"])
                                             < C.near_rank(near["n"], near["lines"])):
                    near = own_near
            if near is None:
                continue
            C.near_measured(p, brief, near, files, zones, pool)
            cand = C.near_candidate(near, brief)
            c["complying"] = [cand]
            c["fallback"] = {"candidate": cand["id"], "lines": list(near["lines"])}
            out[apt] = c["fallback"]
        except Exception:   # noqa: BLE001  (the apartment stays empty with its reason, as before the fallback)
            continue
    return out


def _generator_step(p: Path, sid: str, ins: list, cands: dict, files, zones, sset: dict, r: dict, how=None) -> dict:
    """G3: the layout generator's step (`generator.step`) for the apartments still without a candidate; never fails the
    run (an error is said in words and the apartments stay as they are). `how`: whatever the sources, before the
    fallback a kept layout that complies (`generator.from_kept`), after it the last resort (`generator.last_resort`)."""
    try:
        say = lambda **kw: _set(p, sid, r, **kw)   # noqa: E731
        if how is GE.from_kept:
            out = how(p, sid, ins, cands, files, zones)
        else:
            out = (how or GE.step)(p, sid, ins, cands, files, zones, sset, say=say)
        if out.get("ran"):          # H352: the apartments the generator gave candidates are counted on the canvas too
            counts = dict(r.get("counts") or {})
            counts.update({a: len(cands[a]["complying"]) for a in ins if a in cands and cands[a].get("generated")})
            _set(p, sid, r, counts=counts)
        return out
    except Exception as e:   # noqa: BLE001
        return {"ran": False, "why": f"{type(e).__name__}: {e}"[:300],
                "warnings": [f"the layout generator's step failed ({type(e).__name__}: {e}); the run went on without it"[:300]]}


def _keep_locked_rooms(p, sid: str, ins: list, outs: dict, cands: dict) -> dict:
    """H350, the one lock rule for rooms (`locks`, "Room locks"): an apartment in scope with locked rooms keeps only the
    candidates that hold every locked room unchanged (`locks.match_rooms`); with none it leaves the scope, enters as fixed
    with its design in use and the run says so (`locks.kept_words`). Changes `ins`, `outs` and `cands` in place. Returns
    {kept: [words], match: {apartment: {candidate: {old room: new room}}}, design: {apartment: design in use}}."""
    from . import locks as LK
    out = {"kept": [], "match": {}, "design": {}}
    for apt, x in LK.locked_rooms(p, sid, list(ins)).items():
        c = cands.get(apt)
        if c is None:
            continue
        match = {}
        for cand in c["complying"]:
            m = LK.match_rooms(x["plan"], x["rooms"], cand.get("plan") or {})
            if m is not None:
                match[cand["id"]] = m
        if match:
            cands[apt] = dict(c, complying=[cand for cand in c["complying"] if cand["id"] in match])
            out["match"][apt] = match
            out["design"][apt] = x["design"]
        else:
            ins.remove(apt)
            cands.pop(apt, None)
            outs[apt] = x["design"]
            out["kept"].append(LK.kept_words(apt, x["plan"], x["rooms"]))
    return out


def _locked_room_furniture(p, rooms: dict | None, apt: str, cid: str, layout: dict) -> dict:
    """H350: the placed plan of `apt` with the furniture of its locked rooms as the architect's own, under their new rooms."""
    from . import locks as LK
    m = ((rooms or {}).get("match") or {}).get(apt, {}).get(cid)
    if not m:
        return layout
    try:
        pieces = {new: LK.room_furniture(p, rooms["design"][apt], old) for old, new in m.items()}
    except Exception:   # noqa: BLE001  (placed with the program's furniture; the rooms' walls and doors are kept)
        return layout
    return LK.with_room_furniture(layout, pieces)


def _relock_rooms(p, sid: str, rooms: dict, chosen: dict, accepted: list) -> None:
    """H350: the locks follow the rooms into the designs the fill put in use."""
    from . import locks as LK
    LK.relock_rooms(p, sid, {apt: sorted(rooms["match"][apt][chosen[apt]].values()) for apt in accepted
                             if apt in rooms["match"] and chosen.get(apt) in rooms["match"][apt]})


def _take_failing_out(p, sid: str, gone: dict) -> list:
    """The interiors `gone` {apartment: design} leave use: each failed the criteria and the run placed no other for its
    apartment. Only a design that is still the one in use is taken out (its entry goes to the apartment's history, as
    `locks.take_out` writes it, without the taken-out mark: the run's log says why it is empty). Returns the apartments
    emptied; never raises."""
    if not gone:
        return []
    out = []
    try:
        from . import designs as DS
        with DS._LOCK:
            st = DS.read_state(p, sid)
            rows = st.setdefault("apartments", {})
            t = J.now()
            for apt, pid in gone.items():
                e = rows.get(apt)
                acc = e.get("accepted") if isinstance(e, dict) else None
                if not (isinstance(acc, dict) and acc.get("proposal") == pid):
                    continue
                e.setdefault("history", []).append(dict(acc, until=t))
                e["accepted"] = None
                e.pop("room_locks", None)
                out.append(apt)
            if out:
                Q.dump(DS.state_path(p, sid), dict(st, format=DS.STATE_FORMAT))
    except Exception:   # noqa: BLE001  (the log then says the interior could not be taken out)
        return out
    return out


def _clear_taken_out(p, sid: str, apts) -> None:
    from . import designs as DS
    with DS._LOCK:
        st = DS.read_state(p, sid)
        rows = st.get("apartments") or {}
        hit = [a for a in apts if isinstance(rows.get(a), dict) and "taken_out" in rows[a]]
        for a in hit:
            rows[a].pop("taken_out", None)
        if hit:
            Q.dump(DS.state_path(p, sid), dict(st, format=DS.STATE_FORMAT))


def _locked_now(p, sid: str, apt: str) -> bool:
    from . import designs as DS
    from . import locks as LK
    try:
        return LK.lock_of(p, sid, apt, (DS.read_state(p, sid).get("apartments") or {}).get(apt) or {})["locked"]
    except Exception:   # noqa: BLE001
        return False


# --------------------------------------------------------------------------------- the run shown (H280) --

def live(p, sid: str, since: int = -1) -> dict:
    """The newest fill run's engine lines after `since` (`client.live`, the worker's block "the run shown while it
    runs"): {run, state, events}. A line that places or exchanges an interior carries the interior's `drawing` (the
    plan as the canvas draws a design, `designs._drawing`, from the candidate the fill collected), so the page can show
    it in its apartment before the fill puts it in use; none when this server did not collect the run (it was started
    before a restart). Before the engine starts: no events."""
    st = state(p, sid)
    run = st.get("run")
    out = {"run": run, "state": st.get("state"), "events": []}
    if not run:
        return out
    with _LOCK:
        r = _RUNS.get((_key(p), sid))
        r = r if r is not None and r.get("run") == run else None
        cands = (r or {}).get("cands") or {}
        cache = r.setdefault("drawings", {}) if r is not None else {}
    events = _client().live(fill_dir(p, sid) / run / "engine", since)
    for e in events:
        apt, cid = e.get("apartment"), e.get("interior") if e.get("kind") == "place" else e.get("to") if e.get("kind") == "swap" else None
        if not apt or not cid or apt not in cands:
            continue
        key = f"{apt}|{cid}"
        if key not in cache:
            cand = next((x for x in cands[apt].get("complying") or [] if x.get("id") == cid), None)
            d = None
            if cand is not None and isinstance(cand.get("plan"), dict):
                from . import designs as DS
                try:
                    d = DS._drawing(_pj().apartment_brief(p, sid, apt), cand["plan"])
                except Exception as ex:   # noqa: BLE001  (the page keeps the apartment as it is)
                    d = {"placed": False, "why": f"{type(ex).__name__}: {ex}"}
            with _LOCK:
                cache[key] = d
        e["drawing"] = cache.get(key)
    out["events"] = events
    return out


# --------------------------------------------------------------------------------------------- the job --

def _wmeasure(job):
    """In a pool process (or inline): the plan measured as an edit's (`edits.measure`): (result, None) or (None, why)."""
    brief, plan, files, zones, png, title = job
    try:
        from . import edits as ED
        return ED.measure(brief, plan, files, zones, Path(png), title), None
    except Exception as e:   # noqa: BLE001
        return None, f"{type(e).__name__}: {e}"[:300]


def _layout_of(cand: dict, brief: dict, jid: str, letter: str, run: str) -> dict:
    """The plan of candidate `cand` as plan `letter` of job `jid`: the candidate's plan under the apartment's brief, with
    its source and one sentence of where it came from. Plan A is the interior the run put in use ("placed by the fill");
    B and C are the further options it offers ("offered as an option by the fill")."""
    src = cand["source"]
    chosen = letter == LETTER
    if src.get("kind") == "stretched":   # H346: an archive interior stretched to this outline, judged in full (IN117)
        from . import parametric as PM
        edit = PM.local_words(src.get("local"))     # a local edit: "living room extended by 12 cells" ("" without one)
        return dict(cand["plan"], shape_id=brief.get("id"), variant=f"{jid}-{letter}", source=src,
                    concept=f"Stretched from archive interior {str(src.get('drawing') or '')[:12]}"
                            f"{'' if src.get('mirror') in (None, 'id') else ', mirrored'}"
                            f"{f', {edit},' if edit else ''} and "
                            f"{'placed' if chosen else 'offered as an option'} by the fill {run}.")
    if src.get("kind") == GE.SOURCE:     # G3: a layout of the layout generator, converted and judged here
        rep = {"none": "", "strict": ", repaired", "bold": ", repaired (bold)"}.get(src.get("repair_mode"), "")
        breaks = "" if src.get("complies") else (
            f" It breaks {', '.join(src.get('broken') or []) or 'the criteria'}: the best of the layouts generated.")
        return dict(cand["plan"], shape_id=brief.get("id"), variant=f"{jid}-{letter}", source=src,
                    concept=f"Generated by the layout generator (seed {src.get('seed')}{rep}) and "
                            f"{'placed' if chosen else 'offered as an option'} by the fill {run}.{breaks}")
    how = "from the archive" if src.get("kind") == "archive" else f"from {src.get('design')}"
    mirror = "" if src.get("sym") == "id" else ", mirrored"
    near = f" {FALLBACK_CONCEPT}" if cand.get("fallback") else ""      # 2026-12-20: the nearest one, which does not comply
    return dict(cand["plan"], shape_id=brief.get("id"), variant=f"{jid}-{letter}",
                concept=f"Placed unchanged {how}{mirror} by the fill {run}.{near}" if chosen else
                        f"Unchanged {how}{mirror}, offered as an option by the fill {run}.")


def _walls_key(plan) -> str | None:
    try:
        return C.walls_key(plan)
    except Exception:   # noqa: BLE001  (a plan whose walls cannot be read is no duplicate of anything)
        return None


def listed_walls(p, sid: str, apts) -> dict:
    """{apartment: the walls (`candidates.walls_key`) of the designs it already lists and can use}: every measured plan
    of the done design, archive and edit jobs of `sid` and of the subdivisions it was edited from that fits the
    apartment's outline now (what the designs list offers, `designs.design_list`). A fill reads it before it lays out
    its own job, so an interior an apartment already offers is not offered a second time."""
    return {a: set(v) for a, v in listed_designs(p, sid, apts).items()}


def listed_designs(p, sid: str, apts) -> dict:
    """{apartment: {walls: [the designs it lists with these walls, oldest job first]}}: `listed_walls` with the designs
    themselves, so a fill can take the design an apartment already lists in place of a second row of the same interior
    (`reuse_of`)."""
    from . import designs as DS
    want = set(apts)
    out: dict = {a: {} for a in want}
    if not want:
        return out
    lin = set(J._lineage(p, sid))
    keys: dict = {}
    for jid in J.job_ids(p):
        job = Q.load(J.job_dir(p, jid) / "job.json") or {}
        if job.get("subdivision") not in lin or job.get("kind") not in DS.PLAN_KINDS or J.job_state(p, jid, job) != "done":
            continue
        for apt, ks in J.plan_letters(p, jid).items():
            if apt not in want:
                continue
            if apt not in keys:
                keys[apt] = DS.current_outline_key(p, sid, apt)
            base = J.job_dir(p, jid) / "result" / "plans" / apt
            for k in ks:
                if not (base / f"{k}.measures.json").is_file():
                    continue
                if DS.job_outline_key(p, jid, job, apt, k) != keys[apt]:
                    continue
                wk = _walls_key(Q.load(base / f"{k}.layout.json"))
                if wk:
                    out[apt].setdefault(wk, []).append(f"{jid}/{apt}/{k}")
    return out


def files_today(p) -> dict:
    """What the plans of a job are measured under, as the job's folder keeps it: the project's brief files and the
    zone list in force ({"design": {file name: text}, "zones": text or None}); `measured_as_today` compares with it."""
    from stc.floorplan import zones as Z
    snap = J._brief().snapshot(p)
    zsrc = Path(Z.master_path())
    zt = zsrc.read_bytes().decode("utf-8", errors="replace") if zsrc.is_file() else None
    if zt is not None:                  # as `place` writes it: the project's zone rows where they differ from the master's
        from stc.floorplan import designfiles as DF
        from . import zonefile as ZF
        zt = ZF.text_for(DF.load(J._brief().brief_dir(p)), zt) or zt
    return {"design": {(n if n.endswith(".md") else f"{n}.md"): t for n, t in snap.items()}, "zones": zt}


def measured_as_today(p, jid: str, today: dict) -> bool:
    """Whether the plans of job `jid` were measured under the project's brief files and the zone list of today
    (`files_today`): the copies the job keeps in `agent/design/` and `agent/zones.md` equal them. The designs list
    shows a design's stored measures and does not measure again, so a design measured under other files may say what
    is no longer true; a job that keeps no copies counts as measured under other files."""
    a = J.job_dir(p, jid) / "agent"

    def text(f: Path):
        try:
            return f.read_bytes().decode("utf-8", errors="replace")
        except OSError:
            return None
    d = a / "design"
    have = {f.name for f in d.glob("*.md")} if d.is_dir() else set()
    if not have or have != set(today["design"]):
        return False
    return all(text(d / n) == t for n, t in today["design"].items()) and text(a / "zones.md") == today["zones"]


def reuse_of(p, sid: str, apt: str, cand: dict, same: dict, in_use: str | None, rooms: dict | None, today: dict) -> str | None:
    """The design apartment `apt` already lists that a fill takes in place of a new plan A for its chosen candidate
    `cand` (2026-12-17: no second row for the same interior), or None: a new plan A is written, as before. `same`:
    the apartment's listed designs by their walls (`listed_designs`); `in_use`: its design in use.

    A listed design with the candidate's walls (`candidates.walls_key`) is taken, the one in use first (the apartment
    is then left as it is), else the newest. None, the way of before, where taking it could leave a wrong state:
    - the apartment has locked rooms (`rooms.match`): its plan A carries the furniture of the locked rooms
      (`_locked_room_furniture`) and the locks follow into it (`_relock_rooms`), a listed design has neither;
    - the design was measured under other project files or another zone list than today's (`measured_as_today`):
      its row would show measures of then, a new row is measured now;
    - a design not in use that did not come from a fill (an agent's proposal, an edit by hand): in use it would lock
      its apartment (IN20, `locks.lock_of`), which a fill never does;
    - a design `designs.accept` would refuse (`designs.fit_of`: its job not done or outside the lineage, no measures,
      drawn for another outline);
    - a candidate whose walls cannot be read."""
    from . import designs as DS
    if apt in ((rooms or {}).get("match") or {}):
        return None
    wk = _walls_key(cand.get("plan"))
    pids = list(same.get(wk) or []) if wk else []
    pids.sort(key=lambda x: (x != in_use, -int(J.parse_proposal(x)[0][1:]), x))
    for pid in pids:
        jid = J.parse_proposal(pid)[0]
        if pid != in_use and not from_fill(p, pid):
            continue
        if not measured_as_today(p, jid, today):
            continue
        try:
            if DS.fit_of(p, pid, sid, apt).get("why"):
                continue
        except Exception:   # noqa: BLE001  (a design that cannot be read is not taken)
            continue
        return pid
    return None


def _s(n: int) -> str:
    return "" if n == 1 else "s"


def placing_words(plans: int, apartments: int, reused: int = 0) -> str:
    """The first words of the placing: "placing 41 apartment layouts into 18 apartment outlines" (the plans that are
    measured, A, B and C alike, and the apartments they are for); with the apartments that take a design they already
    list ("; 3 take a layout already listed"), which alone is "no new apartment layout to place: 3 apartment outlines
    take a layout already listed". Kept short: the step bar shows the line as it is."""
    took = f"take{'s' if reused == 1 else ''} a layout already listed"
    if not plans:
        return T.coded(f"no new apartment layout to place: {reused} apartment outline{_s(reused)} {took}", _MSG + "place.none.reused", r=reused) \
            if reused else T.coded("no apartment layout to place", _MSG + "place.none")
    words = f"placing {plans} apartment layout{_s(plans)} into {apartments} apartment outline{_s(apartments)}"
    return T.coded(f"{words}; {reused} {took}", _MSG + "place.reused", p=plans, a=apartments, r=reused) if reused else \
        T.coded(words, _MSG + "place", p=plans, a=apartments)


def measured_words(n: int, total: int) -> str:
    """The progress while the plans are measured: "5 of 41 apartment layouts measured"."""
    return T.coded(f"{n} of {total} apartment layout{_s(total)} measured", _MSG + "measured", n=n, total=total)


def more_of(cands_apt: dict, cid: str, listed: set, n: int = OFFERED) -> list:
    """The further options of one apartment beside its chosen candidate `cid`: the next of its complying candidates in
    their order that truly comply (`complies` is not False: a generated layout that breaks rules is never offered beside
    another) and whose walls differ from the chosen one's, from each other's and from every design the apartment
    already lists (`listed`). As many as bring the apartment to `n` interiors to choose from: the chosen one, the
    listed designs that are among this run's complying candidates (they comply under the files of today), and these."""
    comp = cands_apt.get("complying") or []
    keys = {x["id"]: _walls_key(x.get("plan")) for x in comp}
    taken = {keys.get(cid)}
    ok = {keys[x["id"]] for x in comp if x.get("complies") is not False}
    have = 1 + len((listed & ok) - taken)
    out = []
    for x in comp:
        if have + len(out) >= n:
            break
        wk = keys[x["id"]]
        if x["id"] == cid or x.get("complies") is False or wk is None or wk in taken or wk in listed:
            continue
        taken.add(wk)
        out.append(x)
    return out


def place(p: Path, sid: str, run: str, cands: dict, chosen: dict, files: dict, zones: dict, pool, on_done=None,
          rooms: dict | None = None, skipped: str | None = None, offered: dict | None = None,
          reused: dict | None = None, on_start=None) -> tuple[str | None, list, dict]:
    """The chosen plans as one job of kind `archive` (agent placer, `fill` in job.json), laid out as `edits._lay_out`
    lays out an edit, measured, ended done and accepted in `sid` together. Returns (job id, the apartments accepted,
    {apartment: why it was not placed}).

    Up to three options per apartment (2026-12-16): the chosen candidate is plan A, as before, and the only plan put in
    use; up to two more of the apartment's complying candidates (`more_of`) are plans B and C of the same job, laid
    out, measured in full and ended done like A, and not accepted: the designs list offers them and the architect can
    put one in use. `on_done(n, total)` counts the plans measured (A, B and C alike). `offered` (a dict, filled here):
    {apartment: [{letter, candidate, fit}]} of the plans that were measured, A first.

    No second row for the same interior (2026-12-17), only when the caller gives `reused` (a dict, filled here; a fill
    run does, the offer of stored interiors does not: its designs are the architect's choice and locked): an
    apartment whose chosen candidate has the walls of a design it already lists gets no plan A; that design is its
    pick (`reuse_of`), left in use or put in use with the run's plans A, and named in `reused` {apartment: design} and
    in the job's `fill.reused`. Such an apartment still gets its further options (B and C of the job, without an A)
    while it lists fewer than three interiors. When no plan at all is to be written no job is made: the job id
    returned is None. `on_start(plans, apartments, reused)`: once, before the measuring, the plans to be measured,
    the apartments they are for and the apartments that take a design they already list."""
    from . import edits as ED
    from . import archive_add as AA
    PJ = _pj()
    t = J.now()
    problems: dict = {}
    same = listed_designs(p, sid, list(chosen))       # before this job exists: what each apartment offers already
    listed = {apt: set(v) for apt, v in same.items()}
    picks: list = []                # (apartment, candidate id, candidate, its further options), in the order chosen
    reuse: dict = {}                # {apartment: the design it already lists, taken in place of a new plan A}
    use = designs_in_use(p, sid) if reused is not None else {}
    today = files_today(p) if reused is not None else {}
    for apt, cid in chosen.items():
        cand = next((x for x in cands[apt]["complying"] if x["id"] == cid), None)
        if cand is None:
            problems[apt] = T.coded(f"the engine chose {cid}, which is not among the apartment's candidates", "fill.reason.not_candidate", cid=str(cid))
            continue
        if reused is not None:
            pid = reuse_of(p, sid, apt, cand, same.get(apt) or {}, use.get(apt), rooms, today)
            if pid:
                reuse[apt] = pid
        picks.append((apt, cid, cand, more_of(cands[apt], cid, listed.get(apt) or set())))
    if reused is not None and not any(apt not in reuse or more for apt, _cid, _cand, more in picks):
        # every pick is a design its apartment already lists and none gets a further option: no plan, so no job
        if on_start:
            on_start(0, 0, len(reuse))
        accepted = _put_in_use(p, sid, [(apt, reuse[apt]) for apt, _cid, _cand, _more in picks], use, problems)
        reused.update({apt: pid for apt, pid in reuse.items() if apt in accepted})
        return None, accepted, problems
    with ED._LOCK:
        jid = PJ.next_id(p, "job")
        d = J.job_dir(p, jid)
        a = d / "agent"
        Q.set_status(d, "measuring", started=t, runner=ED._server_runner())
        snap = J._brief().snapshot(p)
        for name, text in snap.items():
            ED._write_text(a / "design" / (name if name.endswith(".md") else f"{name}.md"), text)
        from stc.floorplan import zones as Z
        zsrc = Z.master_path()          # the zone list the candidates were judged under (`candidates.zones_of`)
        if Path(zsrc).is_file():
            ED._write_text(a / "zones.md", Path(zsrc).read_bytes().decode("utf-8", errors="replace"))
            # 2026-12-18: where the project's table Room types asks for other zones than the master's list (a storage
            # room, another loggia size), the job keeps and is measured under the project's list, as a design job is
            # (`jobfolder`, `zonefile`); else a placed plan with such a zone would be stored as a plan that does not parse
            from stc.floorplan import designfiles as DF
            from . import zonefile as ZF
            if ZF.write(a / "zones.md", DF.load(a / "design")):
                zones = Z.load(a / "zones.md")
        apts, todo = [], []             # todo: (apartment, letter, brief, layout, candidate), the A plans first
        extra: list = []
        for apt, cid, cand, more_ in picks:
            if apt in reuse and not more_:
                continue                # its pick is a design it lists, and it has enough to choose from: nothing new
            brief = PJ.apartment_brief(p, sid, apt)
            Q.dump(a / "apts" / apt / "brief.json", brief)
            apts.append({"id": apt, "start": "new", "base": None, "outline_key": PJ.outline_key(brief),
                         "candidate": None if apt in reuse else cid})
            if apt not in reuse:
                layout = _locked_room_furniture(p, rooms, apt, cid, _layout_of(cand, brief, jid, LETTER, run))     # H350
                Q.dump(d / "result" / "plans" / apt / f"{LETTER}.layout.json", layout)
                todo.append((apt, LETTER, brief, layout, cand))
            for k, x in zip(MORE_LETTERS, more_):
                lay = _locked_room_furniture(p, rooms, apt, x["id"], _layout_of(x, brief, jid, k, run))
                Q.dump(d / "result" / "plans" / apt / f"{k}.layout.json", lay)
                extra.append((apt, k, brief, lay, x))
        n_a = len(todo)
        todo += extra
        more = f" Beside each, up to {OFFERED - 1} more of its complying interiors are offered as options." if extra else ""
        summary = (f"The fill {run} placed {n_a} interiors, each the first of its complying ones; the structure "
                   f"was skipped: {skipped}.{more}" if skipped else
                   f"The fill {run} placed {n_a} interiors chosen by the structure engine among the complying ones.{more}")
        n_fb = sum(1 for _apt, _k, _b, _lay, x in todo[:n_a] if x.get("fallback"))
        if n_fb:                        # 2026-12-20: said in the job's own words too
            summary += (f" Of these, {n_fb} apartment{' has' if n_fb == 1 else 's have'} no complying interior and got the "
                        "nearest one, which does not comply.")
        if reuse:                       # said as it is: these apartments have no plan A here
            took = (f"{len(reuse)} apartment{_s(len(reuse))} took a design already listed for "
                    f"{'it' if len(reuse) == 1 else 'them'}, the same interior as the one chosen, and got no new plan")
            if n_a:
                summary += f" {took[0].upper()}{took[1:]}."
            else:                       # a job of further options alone
                summary = (f"The fill {run} wrote no new plan for an interior it chose: {took}"
                           + (f" (the structure was skipped: {skipped})" if skipped else "")
                           + f". Up to {OFFERED - 1} more of their complying interiors are offered as options.")
        options: dict = {}
        for apt, k, _b, _lay, x in extra:
            options.setdefault(apt, {})[k] = x["id"]
        Q.dump(d / "job.json", {"format": J.JOB_FORMAT, "id": jid, "kind": "archive", "title": f"Fill the apartments ({run})",
                                "subdivision": sid, "apartments": [{k: v for k, v in x.items() if k != "candidate"} for x in apts],
                                "summary": summary, "instructions": "", "comments": [], "review": False, "suggested": None,
                                "agent": {"name": "placer", "kind": "placer", "model": None, "effort": None},
                                "proposed": {"turn": None, "at": t}, "confirmed": {"at": t}, "dismissed": None, "can_ask": False,
                                "conditions": {}, "archive_home": str(AA.archive_home()),
                                "fill": dict({"run": run, "by": "fill",
                                              "picks": {x["id"]: x["candidate"] for x in apts if x["candidate"]},
                                              "options": options}, **({"reused": dict(reuse)} if reused is not None else {}))})
        Q.dump(d / "run.json", {"format": "stc-studio-run@1", "job": jid, "kind": "archive", "tool": TOOL, "steps": {}, "problems": [],
                                "cost_usd": 0, "stamp": ED._stamp(), "summary": {"plans": len(todo), "cost_usd": 0, "steps": 0}})
        Q.dump(d / "result" / "report.json", {"format": "studio-job-report@1", "job": jid, "asked": "Fill the apartments.",
                                              "done": [{"apartment": apt, "what": lay["concept"], "plans": [k]} for apt, k, _b, lay, _x in todo],
                                              "worked": [], "did_not_work": [{"what": f"{k}: no plan", "why": v} for k, v in problems.items()],
                                              "summary": summary, "written_by": TOOL})
    # measured on the pool (the plans as placed, under the project's files): A, B and C alike, in full
    jobs_ = [(b, lay, files, zones, str(d / "result" / "plans" / apt / f"{k}.png"), f"{jid} {apt} {k}") for apt, k, b, lay, _x in todo]
    measured = []
    plans = 0
    got: dict = {}                      # {apartment: [{letter, candidate, fit}]} of the plans measured
    if on_start:
        on_start(len(todo), len({x[0] for x in todo}), len(reuse))
    for n, ((apt, k, _b, lay, x), (m, err)) in enumerate(zip(todo, pool.imap(_wmeasure, jobs_))):
        base = d / "result" / "plans" / apt
        if m is None:
            if k == LETTER:
                problems[apt] = T.coded(f"the chosen interior could not be measured: {err}", "fill.reason.not_measured", err=str(err))
            for f in base.glob(f"{k}.*"):       # an option that cannot be measured is not offered
                f.unlink(missing_ok=True)
        else:
            Q.dump(base / f"{k}.values.json", m["values"])
            Q.dump(base / f"{k}.measures.json", m["measures"])
            Q.dump(base / f"{k}.check.json", m["check"])
            rep = ED.design_report({"summary": summary}, apt, lay, m["check"], m["measures"], t, J.now())
            rep["agent"] = {"kind": "placer", "model": None, "name": "placer", "tool": TOOL, "started": t, "finished": J.now()}
            Q.dump(base / f"{k}.design.json", rep)
            plans += 1
            got.setdefault(apt, []).append({"letter": k, "candidate": x["id"], "fit": x.get("fit") or C.FIT})
            if k == LETTER:
                measured.append(apt)
        if on_done:
            on_done(n + 1, len(todo))
    # no option without the chosen interior: A is the pick, or the design the apartment already listed (`reuse`)
    for apt in [x for x in got if x not in measured and x not in reuse]:
        for f in (d / "result" / "plans" / apt).glob("[BC].*"):
            f.unlink(missing_ok=True)
        plans -= len(got.pop(apt))
    kept = {apt: {x["letter"]: x["candidate"] for x in rows if x["letter"] != LETTER} for apt, rows in got.items()}
    kept = {apt: v for apt, v in kept.items() if v}
    if kept != options:                 # the job's record names the options that are there
        rec = Q.load(d / "job.json") or {}
        if isinstance(rec.get("fill"), dict):
            rec["fill"]["options"] = kept
            Q.dump(d / "job.json", rec)
    Q.set_status(d, "done", runner=None, summary={"plans": plans, "cost_usd": 0, "kind": "archive"})
    # the picks in the order chosen: the run's plans A that were measured, and the designs taken as they are listed
    accepted = _put_in_use(p, sid, [(apt, reuse.get(apt) or f"{jid}/{apt}/{LETTER}") for apt, _cid, _cand, _more in picks
                                    if apt in reuse or apt in measured], use, problems)
    gone = [apt for apt in reuse if apt not in accepted]
    if gone:                            # the job's record names the designs that were taken
        rec = Q.load(d / "job.json") or {}
        if isinstance((rec.get("fill") or {}).get("reused"), dict):
            for apt in gone:
                rec["fill"]["reused"].pop(apt, None)
            Q.dump(d / "job.json", rec)
    for apt, k, b, lay, _x in todo:     # H351: the furniture the search computed, where the canvas looks for it
        if apt in accepted and any(r["letter"] == k for r in got.get(apt, [])):
            try:
                FS.prewrite_furniture(p, jid, apt, k, b, lay, zones)
            except Exception:   # noqa: BLE001  (the canvas computes it then)
                pass
    if offered is not None:
        offered.update(got)
    if reused is not None:
        reused.update({apt: pid for apt, pid in reuse.items() if apt in accepted})
    return jid, accepted, problems


def _put_in_use(p, sid: str, pairs: list, use: dict, problems: dict) -> list:
    """The designs of `pairs` [(apartment, design)] put in use; the apartments that have theirs in use after it.
    H352: the run's designs go in use together (one accept, one write; the run is one variant, H278, recorded right
    after by `_run`); one by one only when the whole call is refused, so one bad plan does not keep the rest out. A
    design that is the apartment's design in use already (`use`, a fill's reuse) is left as it is."""
    from . import designs as DS
    new = [(apt, pid) for apt, pid in pairs if use.get(apt) != pid]
    bad = set()
    try:
        if new:
            DS.accept(p, [pid for _apt, pid in new], subdivision=sid, record=False)
    except Exception:   # noqa: BLE001
        for apt, pid in new:
            try:
                DS.accept(p, [pid], subdivision=sid, record=False)
            except Exception as e:   # noqa: BLE001  (the design stays done and listed; the architect can use it by hand)
                problems[apt] = T.coded(f"the placed interior could not be put in use: {e}", "fill.reason.not_in_use", err=str(e))
                bad.add(apt)
    return [apt for apt, _pid in pairs if apt not in bad]


# ------------------------------------------------------------------------------------------------ routes --

def _body(body) -> tuple[Path, str, dict]:
    body = body or {}
    p = J._project(body)
    sid = body.get("subdivision") or _pj().current(p)
    if not isinstance(sid, str) or not sid:
        raise FillError("give the subdivision")
    _pj().subdivision(p, sid)
    return p, sid, body


def _fill_start(query, body):
    try:
        p, sid, b = _body(body)
        from . import pipeline as PL
        settings, by_run = PL.body_settings(b)
        return 200, start(p, sid, b.get("scope") or "empty", pipeline=settings, by_run=by_run)
    except (FillError, ValueError) as e:
        return 400, T.error(e)


def _fill_state(query, body):
    try:
        p, sid, _b = _body(body)
    except (FillError, ValueError) as e:
        return 400, T.error(e)
    return 200, state(p, sid)


def _fill_read(query, body):
    try:
        p, sid, _b = _body(body)
    except (FillError, ValueError) as e:
        return 400, T.error(e)
    return 200, _with_codes(read(p, sid))


def _with_codes(doc: dict) -> dict:
    """A run's log as it is served: a warning without a code (a log written earlier) named by its pattern; a copy."""
    ws, cs = doc.get("warnings"), doc.get("warnings_codes")
    if not isinstance(ws, list) or not ws:
        return doc
    from . import words as WD
    cs = cs if isinstance(cs, list) and len(cs) == len(ws) else [None] * len(ws)
    return dict(doc, warnings_codes=[c if isinstance(c, dict) and c.get("code") else T.message_of(WD.fill_warning(w)) for w, c in zip(ws, cs)])


def _since(b) -> int:
    v = (b or {}).get("since")
    return v if isinstance(v, int) and not isinstance(v, bool) else -1


def _fill_live(query, body):
    try:
        p, sid, b = _body(body)
    except (FillError, ValueError) as e:
        return 400, T.error(e)
    return 200, live(p, sid, _since(b))


ROUTES = {("POST", PREFIX + "fill_start"): _fill_start,
          ("POST", PREFIX + "fill_state"): _fill_state,
          ("POST", PREFIX + "fill_read"): _fill_read,
          ("POST", PREFIX + "fill_live"): _fill_live}
