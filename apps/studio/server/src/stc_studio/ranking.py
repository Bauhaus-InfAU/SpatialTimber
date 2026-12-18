"""Step 2 ranks the subdivisions (T022, H274; the architect's review R6): three scores per option of a Generate and one order.

The page sends every option of a Generate as one export of her app (`optionsDocOf` in `apps/studio/web/src/building/
subdivision.ts`: the building, the types, per option its floors with the apartments' rings, types and entrances and the
corridors; no plans). Route `subdivision_scores {folder, doc}` answers with a `key` and per option (`index` as in the
doc) the scores below; `{folder, key}` asks again for the same options (the structure runs still to come; the briefs
and the quick scores are kept for the last `DOCS_KEPT` Generates), 409 with `resend` when the server no longer holds
them:

- `furnishable`: per apartment whether the archive holds an interior that complies on its own shape and that the
  fill's shape tier would place on it (`yes`), only one of the same outline and type (`maybe`: the outline tier, which
  the fill searches when the shape tier has too few), or none; the counts and `share` = (yes + MAYBE * maybe) / n.
  The lookup (`Index`) is the fill's own judgement (`candidates.own_shape`: every archive interior judged once on its own
  shape under the project's files) and the shape tier's own test (`reuse._fit_of`: one of the shapes an interior owns,
  mirrored, has the apartment's side kinds and entrance wall), turned into a dictionary {(outline key, type, signature):
  interiors} once per archive state and files, kept in the process and built at the server's start (`warm`).
- `shape`: from 0 to 1, the mean over the apartments of four parts (each 0 to 1; `shape_parts`): compactness (cells
  over the cells of the bounding rectangle), corners (4 over the outline's corners), facade (the rooms the straight
  facade runs hold by the repaired program's rule, 4 squares per room and 2 at an open end, over the rooms the type
  needs, at most 1), depth (1 with facades on two or more sides, else 8.75 m over the depth behind the one facade, at
  most 1).
- `structure`: from the structural surrogate on the bare subdivision (the outlines' walls, no interior): the mean of
  min(1, 1 / highest utilisation) and min(1, 1 / the 99th percentile's), `structure_value`; made in a thread in the
  order of the two quick scores, `CHUNK` options a job of the warm worker (about 0.05 s an option, H331; a run of its own
  per option took 0.25 to 1 s), and the page asks again (`structure_scores`); "not available" with the reason without
  the engine, never a number.
- `rank`: one order over all options by `total` = the weighted mean of the scores there are (`WEIGHTS`), her score
  (lower is better) and her order breaking ties.
- `more` (H364, IN132): the criteria Floor's mixer may choose besides these, from the outlines alone
  (`floor_criteria.more`: facade per apartment, two-sided apartments, the circulation's share); the page weighs them
  by the mix (`studio/pipeline.ts` `rankFloor`); `total` and `rank` here stay the default weights'.
- `sizes` (2026-12-18, the regulation flow; only while the project's criteria hold the ticked line Apartment living
  area): how many apartments of the option lie outside the area range of their type in the apartment mix (`outside`,
  with the apartments). The Apartment Mix engine holds a range only within its own tolerance (5 % of the limit, at
  least 1 m², a constant of the engine), so with ranges as narrow as a regulation's some apartments of every option
  lie outside. Floor then takes a floor plan with fewer such apartments before one with more points (`by_sizes`; the
  page's `rankFloor` does the same); the order within the same number stays as it was.

Since 2026-12-13 the briefs, the lookup, furnishable, the shape score, the weights, `total_of` and `rank` live in the
library, `stc.floorplan.option_scores` (the own-shape judgement in `stc.floorplan.own_shape`), so the Mix scores its
options without the studio; their names are imported from there and keep working here (`RK.option_briefs`, `RK.Index`,
...). `index_of` keeps its project signature and passes the project's files, the studio's store of facts and this
module's `_INDEX`. Since 2026-12-18 furnishable with the stretched count is one call of the library too
(`stc.floorplan.stretched_count.furnishable_options`), which `scores` here and the Apartment Mix's `option_scores.scores`
both make; the studio gives it its own source of the count (`parametric.count_source`).

Briefs: an apartment's brief is the one `stc.serve.studio.briefs.apartment_briefs` gives for the chosen subdivision
(`brief_of` of the record and the door wall of the apartments of that option with the same context). The vendored
derivation tests every point with a shapely call of its own (135 s for the 125 options of the test building); `records`
here runs the same steps with the same predicates on arrays (`shapely.contains_xy`, `shapely.contains`), once per
distinct floor, so the briefs are equal (tests/integration/test_studio_ranking.py holds them to the fixture's).
"""
from __future__ import annotations

import hashlib
import json
import os
import threading
import time
from pathlib import Path

from stc.floorplan import option_scores as OS
from stc.floorplan import stretched_count as SCT        # (SC is the structure client's name here)
from stc.floorplan.option_scores import (DEPTH_OK_M, G, INDEX_KEPT, MAYBE, ROOM_SQUARES, WEIGHTS,  # noqa: F401  (moved to stc)
                                         WINDOW_SQUARES, _INDEX, _INDEX_LOCK, _SHAPE_MEMO, _SHAPES, Index, _Owners,
                                         _cells_of, _ctx, _floor, _floor_key, _mods, _shape_reader, brief_key, corners_of,
                                         furnishable, option_briefs, prime_keys, rank, rooms_of, run_capacity,
                                         shape_parts, shape_score, total_of)
from . import candidates as C
from . import floor_criteria as FC
from . import jobs as J
from . import texts as T

PREFIX = J.PREFIX
FORMAT = "stc-studio-subdivision-scores@1"
RankingError = OS.OptionScoresError


# ----------------------------------------------------------------------------------------------- lookup --

def index_of(p, files=None, zones=None, *, home=None, state=None, own: dict | None = None) -> Index | None:
    """The lookup for the project's files under the archive's state, built once and kept; None when the fill's own
    judgement has no interiors (no store of facts: the fill then searches every interior as before). `own`: that
    judgement when the caller has it (`candidates.own_shape` of these files)."""
    from . import archive_add as AA
    home = Path(home) if home is not None else AA.archive_home()
    files = C.files_of(p) if files is None else files
    zones = C.zones_of() if zones is None else zones
    own = C.own_shape(p, files, zones, home=home, state=state) if own is None else own
    if not own.get("interiors") or not own.get("key"):
        return None
    return OS.index_of(files, zones, home=home, state=state, own=own, store=C.store_path(home), kept=_INDEX)


def warm(home, state=None, own: dict | None = None) -> dict:
    """The lookup of the master files (a new project's) built at the server's start (`candidates.warm_archive`, with
    the own-shape judgement it made of them as `own`)."""
    from stc.floorplan import designfiles as DF
    t0 = time.time()
    ix = index_of(DF.master_dir(), DF.load(DF.master_dir()), C.zones_of(), home=home, state=state, own=own)
    return {"built": ix is not None, "seconds": round(time.time() - t0, 2)}


STRETCH_WAIT_S = 10.0       # IN116 (H346): how long Floor waits for the stretched count (from its start, beside the archive
                            # lookups); later it ranks on the archive alone, and the count goes on, kept for the next scores


# ------------------------------------------------------------------------------------------------ sizes --

SIZE_SLACK = 0.005          # m²: the areas of an export are rounded to three places


def sizes_matter(files: dict | None) -> bool:
    """Whether the project limits the living area of its apartments: its criteria hold the ticked line Apartment
    living area (`stc.floorplan.extra_checks`, the line a regulation's card adds)."""
    from stc.floorplan import extra_checks as EX
    return any(isinstance(x, dict) and x.get("id") == EX.AREA and x.get("ticked") for x in (files or {}).get("criteria") or [])


def sizes_of(doc: dict, option: dict) -> dict:
    """{outside, apartments [{storey, unit, type, area, min, max}]}: the apartments of one option whose area lies
    outside the range of their type in the document's apartment mix (`doc.types`: minArea to maxArea). An apartment of
    a type the mix does not name is not counted."""
    band = {}
    for t in doc.get("types") or []:
        try:
            band[t["name"]] = (float(t["minArea"]), float(t["maxArea"]))
        except (KeyError, TypeError, ValueError):
            continue
    out = []
    for fl in option.get("floors") or []:
        for u in fl.get("units") or []:
            b, a = band.get(u.get("typeName")), u.get("area")
            if b is None or not isinstance(a, (int, float)) or isinstance(a, bool):
                continue
            if a < b[0] - SIZE_SLACK or a > b[1] + SIZE_SLACK:
                out.append({"storey": fl.get("floor"), "unit": u.get("id"), "type": u.get("typeName"), "area": a, "min": b[0], "max": b[1]})
    return {"outside": len(out), "apartments": out}


def by_sizes(rows: list, order: list) -> list:
    """`order` (the indices as `rank` put them) with the options of fewer apartments outside their range first, inside
    `rank`'s first two groups (an option that cuts a locked apartment, one with an apartment no interior can satisfy);
    the order within the same number is kept. Rows without `sizes` count as none outside."""
    by = {r["index"]: r for r in rows}

    def key(i):
        r = by[i]
        cut = 0 if (r.get("locks") or {}).get("kept", True) else 1
        imp = 1 if ((r.get("furnishable") or {}).get("impossible") or {}).get("count") else 0
        return (cut, imp, (r.get("sizes") or {}).get("outside") or 0)
    return sorted(order, key=key)


# ------------------------------------------------------------------------------------------------- rank --

def best_certain(rows: list, order: list) -> bool:
    """True when the first of `order` stays first whatever the structure runs still pending give: its own structure
    score is in (or not available) and no pending option reaches its total even with a structure score of 1 (a tie
    counts as not certain, since her score breaks it). So a run can take the best before all runs are made."""
    if not order:
        return True
    by = {r["index"]: r for r in rows}
    pending = [r for r in rows if r["structure"].get("state") == "pending" and (r.get("locks") or {}).get("kept", True)]
    if not pending:
        return True
    best = by[order[0]]
    if best["structure"].get("state") == "pending" or best.get("total") is None:
        return False
    t = best["total"]
    for r in pending:
        f = r["furnishable"].get("share") if r["furnishable"].get("available") else None
        top = total_of({"furnishable": f, "shape": r["shape"]["value"], "structure": 1.0})
        if top is not None and top >= t:
            return False
    return True


# --------------------------------------------------------------------------------------------- structure --
# The surrogate on the bare subdivision: a request with every unit and no candidate, stages ["thin"] (nothing to thin),
# so the worker reads the outlines' walls (party, corridor and core walls, the facade) and predicts once:
# `measures.outline` {max_util, p99_util, ...}. Through the server's warm worker, in a thread of its own; the answers are
# kept in the process and on disk per request (sha256), so a second Generate with the same options reads them. H331: the
# thread takes up to `CHUNK` options of the queue at once as one job of outline measures (`client.start_outlines`), each
# option predicted alone as its run of its own did (the same numbers), without the run's stages, drawing and result file:
# about 0.05 s an option in the worker instead of 0.25 to 1 s a run.

STRUCTURE_DIR = ("scratch", "ranking_structure")
CHUNK = 16                  # options per job of outline measures (H331): the best first, and a new Generate waits at most one
# the structure request and score of an option (structure_request, request_sha, util_part, structure_value, UTIL_OK)
# live in stc since 2026-12-13 (`stc.structure.options`, the structure service loads it for the Mix); the names stay here
from stc.structure.options import UTIL_OK, request_sha, structure_request, structure_value, util_part  # noqa: E402,F401


def engine_available() -> tuple[bool, str]:
    """(available, the engine's name or why not): `stbridge` needs a Python with torch and the weights; the stand-in
    (`STC_STRUCTURE_ENGINE=standin`, the tests) is available and named, so its numbers are never taken for the engine's."""
    from stc.structure import client as SC
    return SC.available()                  # rebuild R2: through the one interface (H12)


_ST_LOCK = threading.Lock()
_ST: dict = {"done": {}, "queue": [], "thread": None, "busy": None}     # sha -> answer; queue [(sha, request)]; busy: shas


def _structure_dir(home) -> Path:
    return C.store_path(home).parents[1].joinpath(*STRUCTURE_DIR)


def _read_kept(home, sha: str) -> dict | None:
    try:
        doc = json.loads((_structure_dir(home) / f"{sha}.json").read_text(encoding="utf-8"))
        return doc if isinstance(doc, dict) and doc.get("state") == "done" else None
    except (OSError, ValueError):
        return None


def run_one(req: dict, run_dir: Path, poll_s: float = 0.05, timeout_s: float = 300.0) -> dict:
    """One bare-subdivision run through the client (the warm worker when the server keeps one): {state done, outline
    (measures), engine, seconds} or {state failed, error}."""
    from stc.structure import client as SC
    t0 = time.time()
    try:
        SC.start(req, run_dir)
    except Exception as e:   # noqa: BLE001
        return {"state": "failed", "error": f"{type(e).__name__}: {e}"[:300]}
    while time.time() - t0 < timeout_s:
        s = SC.state(run_dir)
        if s.get("state") in ("done", "failed", "none"):
            break
        time.sleep(poll_s)
    res = SC.result(run_dir)
    if not isinstance(res, dict):
        return {"state": "failed", "error": str(SC.state(run_dir).get("error") or "no result")[:300]}
    m = (res.get("measures") or {}).get("outline")
    return {"state": "done", "outline": m, "engine": (res.get("engine") or {}).get("name"), "seconds": round(time.time() - t0, 2)}


def run_outlines(runs: list, run_dir: Path, poll_s: float = 0.05, timeout_s: float | None = None) -> dict:
    """The outline measures of `runs` [(sha, request)] as one job (`client.start_outlines`, the warm worker when the
    server keeps one): {sha: {state done, outline, engine, seconds} or {state failed, error}}."""
    from stc.structure import client as SC
    if not runs:
        return {}
    t0 = time.time()
    limit = timeout_s if timeout_s is not None else SC.OUTLINE_BUDGET_S[0] + SC.OUTLINE_BUDGET_S[1] * len(runs)
    try:
        SC.start_outlines(runs, run_dir)
    except Exception as e:   # noqa: BLE001
        return {sha: {"state": "failed", "error": f"{type(e).__name__}: {e}"[:300]} for sha, _r in runs}
    while time.time() - t0 < limit:
        s = SC.state(run_dir)
        if s.get("state") in ("done", "failed", "none"):
            break
        time.sleep(poll_s)
    got = SC.outlines_result(run_dir)
    if not isinstance(got, dict):
        why = str(SC.state(run_dir).get("error") or "no result")[:300]
        return {sha: {"state": "failed", "error": why} for sha, _r in runs}
    return {sha: got.get(sha) or {"state": "failed", "error": "the worker gave no answer for this option"} for sha, _r in runs}


def _worker(home) -> None:
    d = _structure_dir(home)
    while True:
        with _ST_LOCK:
            if not _ST["queue"]:
                _ST["thread"] = None
                _ST["busy"] = None
                return
            chunk = _ST["queue"][:CHUNK]
            del _ST["queue"][:CHUNK]
            _ST["busy"] = {sha for sha, _r in chunk}
        answers = {}
        todo = []
        for sha, req in chunk:
            kept = _read_kept(home, sha)
            if kept is not None:
                answers[sha] = kept
            else:
                todo.append((sha, req))
        made = run_outlines(todo, d / "runs" / f"outlines-{todo[0][0][:16]}") if todo else {}
        answers.update(made)
        for sha, got in made.items():
            if got.get("state") == "done":
                d.mkdir(parents=True, exist_ok=True)
                tmp = d / f"{sha}.json.{os.getpid()}.tmp"
                tmp.write_text(json.dumps(got), encoding="utf-8")
                os.replace(tmp, d / f"{sha}.json")
        with _ST_LOCK:
            _ST["done"].update(answers)


def structure_scores(doc: dict, order: list, *, home=None, reqs: dict | None = None, behind: bool = False) -> dict:
    """{index: structure answer} for the options of `doc`: {state done, outline, engine, seconds, value} for a run
    made (kept in the process and in `<home>/scratch/ranking_structure/`); the runs not made yet are queued in `order`
    (the indices, the best by the other scores first, ahead of runs queued earlier) for the thread of this process
    and answered {state pending, queue (place)}. Without the engine every option is {state not available, why}.
    `reqs`: {(engine, index): (sha, request)} kept with the Generate, so asking again builds no request anew.
    `behind` (Q9, the Mix's options): the runs not queued yet go behind every run queued, the queued ones keep their place,
    so a studio Generate (queued first) is never held up by the Mix."""
    from . import archive_add as AA
    ok, eng = engine_available()
    opts = {o["index"]: o for o in doc["options"]}
    if not ok:
        return {i: T.beside({"state": "not available", "why": eng, "value": None}, "why") for i in opts}
    from . import precheck as PC
    if PC.on() and PC.raster_refusal(doc.get("building")):     # 2026-12-15: the structure model cannot take the building
        return {i: T.beside({"state": "not available", "why": T.coded(PC.SKIPPED, "structure.skipped"), "value": None}, "why") for i in opts}
    home = Path(home) if home is not None else AA.archive_home()
    out, todo = {}, []
    for i in order:
        o = opts[i]
        if not o.get("floors"):
            out[i] = T.beside({"state": "not available", "why": T.coded("the option has no floors", "floor.structure.no_floors"), "value": None}, "why")
            continue
        got_r = reqs.get((eng, i)) if reqs is not None else None
        if got_r is None:
            req = structure_request(doc, o)
            got_r = (request_sha(req, eng), req)
            if reqs is not None:
                reqs[(eng, i)] = got_r
        sha, req = got_r
        with _ST_LOCK:
            got = _ST["done"].get(sha)
        if got is None:
            got = _read_kept(home, sha)
            if got is not None:
                with _ST_LOCK:
                    _ST["done"][sha] = got
        if got is None:
            todo.append((sha, req))
            out[i] = {"state": "pending", "sha": sha, "value": None}
        else:
            out[i] = dict(got, value=structure_value(got.get("outline")) if got.get("state") == "done" else None)
    if todo:
        with _ST_LOCK:
            busy = _ST["busy"] or set()
            first = {s for s, _r in todo}
            if behind:
                queued = {s for s, _r in _ST["queue"]}
                _ST["queue"] = _ST["queue"] + [x for x in todo if x[0] not in busy and x[0] not in queued]
            else:
                _ST["queue"] = [x for x in todo if x[0] not in busy] + [x for x in _ST["queue"] if x[0] not in first]
            if _ST["queue"] and _ST["thread"] is None:
                t = threading.Thread(target=_worker, args=(home,), name="ranking structure", daemon=True)
                _ST["thread"] = t
                t.start()
            place = {s: n for n, (s, _r) in enumerate(_ST["queue"])}
        for a in out.values():
            if a.get("state") == "pending":
                a["queue"] = place.get(a.pop("sha"), 0)
    return out


def structure_idle(timeout_s: float = 600.0) -> bool:
    """Wait until the queue of structure runs is empty (tests and measurements); True when it is."""
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        with _ST_LOCK:
            if _ST["thread"] is None and not _ST["queue"]:
                return True
        time.sleep(0.05)
    return False


# ------------------------------------------------------------------------------------------------ scores --

DOCS_KEPT = 4               # the Generates kept in the process (their briefs and quick scores), newest last
_DOCS_LOCK = threading.Lock()
_DOCS: dict = {}
_MIX_DOCS: dict = {}        # Q9: the Mix's documents (`mix_scores`), kept apart so the Mix never pushes out the studio's


def master_files() -> dict:
    """Q9: the four brief files of the master copy as the tools read them, the files a new project starts from (no
    project, so no project check annotates them); an unedited project's files are the same, so is its archive lookup."""
    from stc.floorplan import designfiles as DF
    return DF.load(DF.master_dir())


def doc_key(doc: dict) -> str:
    """The key of a Generate's options: sha256 of the doc without its time stamp."""
    body = {k: v for k, v in doc.items() if k != "exportedAt"}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def kept_doc(key, *, mix: bool = False) -> dict | None:
    with _DOCS_LOCK:
        k = (_MIX_DOCS if mix else _DOCS).get(key) if isinstance(key, str) else None
        return k["doc"] if k else None


def scores(p, doc: dict, *, home=None, structure: bool = True, progress=None) -> dict:
    """Every option of `doc` scored and ranked (module docstring): {format, options [{index, her {combo, rank, score},
    apartments, unassigned, furnishable, shape, structure, total, rank}], order [indices, best first], weights,
    structure_pending, best_certain (`best_certain`), archive {state, lookup, lookup_seconds}, seconds {briefs,
    furnishable, shape, structure, total}}. The structure runs are queued in the order of the two quick scores; ask again for the rest.
    `progress` (H371, optional; the page's live view of the scoring, `scoring_live`): called with one dict per event, the
    briefs of each option (`option_briefs`), each option's furnishable counts on the archive, each option's shape, and
    the wait for the stretched count before and after; the scores, the order and the answer are the same with or without it.
    `p` None (Q9, the Mix's options, route `mix_scores`): no project, so the master's brief files (`master_files`), no
    locks, the archive alone for furnishable (no stretched count: it runs on the fill's pool, beside a studio run), the
    documents kept apart (`_MIX_DOCS`) and the structure runs queued behind the studio's."""
    from . import archive_add as AA
    t0 = time.time()
    mix = p is None
    home = Path(home) if home is not None else AA.archive_home()
    state = C.archive_state(home)
    dk = doc_key(doc)
    files0 = master_files() if mix else None
    ix = index_of(p, files=files0, home=home, state=state)
    docs = _MIX_DOCS if mix else _DOCS
    with _DOCS_LOCK:
        kept = docs.get(dk)
    def note(ev: dict) -> None:
        if progress is None:
            return
        try:
            progress(ev)
        except Exception:   # noqa: BLE001  (a progress report never changes the scoring)
            pass
    n_opts = len(doc.get("options") or [])
    if kept is not None and kept["lookup"] == (ix.key if ix else None):
        briefs, furn, shp = kept["briefs"], kept["furnishable"], kept["shape"]
        t1 = t2 = t3 = time.time()
        note({"stage": "kept", "total": n_opts})
    else:
        note({"stage": "start", "total": n_opts})
        briefs = option_briefs(doc, progress=note if progress is not None else None)
        t1 = time.time()
        files_ = files0 if mix else C.files_of(p)
        from . import criteria_checks as CC         # IN111 (H343): apartments no interior can satisfy, ranked last
        from . import parametric as PM
        shp = {}
        clock = {}

        def shapes():           # beside the stretched count: the shape scores
            clock["t2"] = time.time()
            for n, (i, b) in enumerate(briefs.items()):
                shp[i] = shape_score(b["apartments"])
                if progress is not None:
                    note({"stage": "shape", "index": i, "done": n + 1, "total": len(briefs), "value": shp[i].get("value")})
            clock["t3"] = time.time()
        # the one call of the library (2026-12-18, the Apartment Mix's too): the archive's answer per option, and the
        # stretched count (IN116, H346) from the studio's own source (its index, the project's limits, the fill's pool),
        # started beside the archive lookups and waited for `STRETCH_WAIT_S` at most; the Mix's route (Q9) asks none
        got = SCT.furnishable_options(briefs, home=home, files=files_, lookup=ix, stretched=not mix,
                                      source=None if mix else (lambda: PM.count_source(p, files=files_, home=home)),
                                      wait_s=STRETCH_WAIT_S, proof=CC._proof, progress=note if progress is not None else None,
                                      meanwhile=shapes)
        furn = got["options"]
        t2, t3 = clock["t2"], clock["t3"]
        with _DOCS_LOCK:
            docs[dk] = kept = {"doc": doc, "briefs": briefs, "furnishable": furn, "shape": shp, "lookup": ix.key if ix else None,
                               "reqs": {}}
            while len(docs) > DOCS_KEPT:
                docs.pop(next(iter(docs)))
    locks = [] if mix else locked_outlines_now(p)
    sized = (not mix) and sizes_matter(C.files_of(p))       # the regulation flow: the mix's ranges are held (`sizes`)
    rows = []
    for o in doc["options"]:
        i = o["index"]
        rows.append({"index": i, "her": {"combo": o.get("combo"), "rank": o.get("rank"), "score": o.get("score")},
                     "apartments": len(briefs[i]["apartments"]), "unassigned": briefs[i]["unassigned"],
                     "furnishable": _furnishable_coded(furn[i]), "shape": shp[i]})
        if locks:     # H342, the one lock rule: Floor takes only floor plans that keep every locked apartment
            rows[-1]["locks"] = option_keeps(locks, briefs[i]["apartments"])
        rows[-1]["more"] = FC.more(doc, o, briefs[i]["apartments"])     # H364: the criteria from the outlines alone
        if sized:
            rows[-1]["sizes"] = sizes_of(doc, o)

    def fval(r):
        return r["furnishable"].get("share") if r["furnishable"].get("available") else None
    for r in rows:
        r["total"] = total_of({"furnishable": fval(r), "shape": r["shape"]["value"]})
    first = rank(rows)          # the order by the two quick scores: the structure runs are made in it
    st = structure_scores(doc, first, home=home, reqs=kept.get("reqs"), behind=mix) if structure else \
        {r["index"]: {"state": "not asked", "value": None} for r in rows}
    t4 = time.time()
    for r in rows:
        r["structure"] = st[r["index"]]
        r["total"] = total_of({"furnishable": fval(r), "shape": r["shape"]["value"], "structure": r["structure"].get("value")})
    order = by_sizes(rows, rank(rows)) if sized else rank(rows)
    pos = {i: n + 1 for n, i in enumerate(order)}
    for r in rows:
        r["rank"] = pos[r["index"]]
    return {"format": FORMAT, "key": dk, "files": "master" if mix else "project", "options": rows, "order": order, "weights": dict(WEIGHTS), "maybe_counts": MAYBE,
            "locked": {"apartments": [x["apartment"] for x in locks], "kept_by": sum(1 for r in rows if (r.get("locks") or {}).get("kept"))}
            if locks else None,
            "structure_pending": sum(1 for r in rows if r["structure"].get("state") == "pending"),
            "best_certain": best_certain(rows, order),
            "archive": {"state": state, "lookup": ix.key if ix else None, "lookup_seconds": ix.seconds if ix else None},
            "seconds": {"briefs": round(t1 - t0, 3), "furnishable": round(t2 - t1, 3), "shape": round(t3 - t2, 3),
                        "structure": round(t4 - t3, 3), "total": round(time.time() - t0, 3)}}


# ------------------------------------------------------------------------------------------ the locks (H342) --

def locked_outlines_now(p) -> list:
    """[{apartment, storey, key}] of the locked apartments of the subdivision in use (`locks.locked_outlines`); [] when
    there is none or it cannot be read."""
    from . import locks as LK
    try:
        sid = J._pj().current(p)
        return LK.locked_outlines(p, sid) if sid else []
    except Exception:   # noqa: BLE001  (no project state to read: nothing locked)
        return []


def option_keeps(locks: list, apartments: list) -> dict:
    """Whether an option keeps the locked outlines: `apartments` its option briefs [{storey, brief}], each compared by
    the brief's outline key (`project.outline_key`, the key a design fits by). {kept, missing}."""
    from . import locks as LK
    PJ = J._pj()
    have = []
    for a in apartments:
        try:
            have.append({"storey": a["storey"], "key": PJ.outline_key(a["brief"])})
        except Exception:   # noqa: BLE001
            continue
    return LK.keeps(locks, have)


# ------------------------------------------------------------------------------------------------ routes --

def _furnishable_coded(f: dict) -> dict:
    """A row's `furnishable` with `why_code` beside its `why` and beside the `why` of its `stretched` part
    (`option_scores.why_code`; the German version, merge 2). The answer of stc is not changed: a copy where it has words."""
    if not isinstance(f, dict):
        return f
    out = f
    if f.get("why") is not None:
        out = dict(out, why_code=OS.why_code(f["why"]))
    s = f.get("stretched")
    if isinstance(s, dict) and s.get("why") is not None:
        out = dict(out, stretched=dict(s, why_code=OS.why_code(s["why"])))
    return out


RESEND = "this server no longer holds these options: send doc again"


def _subdivision_scores(query, body):
    body = body or {}
    try:
        p = J._project(body)
        doc = body.get("doc")
        if doc is None and body.get("key") is not None:     # asking again (the structure runs): the kept Generate
            doc = kept_doc(body["key"])
            if doc is None:
                return 409, T.error(T.coded(RESEND, "floor.error.resend"), resend=True)
        if not isinstance(doc, dict) or not isinstance(doc.get("options"), list):
            raise RankingError("doc must be the options of a Generate as one export of her app (optionsDocOf)")
        return 200, scores(p, doc, structure=body.get("structure", True) is not False)
    except ValueError as e:
        return 400, T.error(e)


def _mix_scores(query, body):
    """Q9: the Mix's options ranked as Floor ranks them, without a project: {doc} (the mix engine's options in the format
    of `optionsDocOf`) or {key} to ask again (the structure runs); the answer of `subdivision_scores` (`scores` with p None)."""
    body = body or {}
    try:
        doc = body.get("doc")
        if doc is None and body.get("key") is not None:
            doc = kept_doc(body["key"], mix=True)
            if doc is None:
                return 409, T.error(T.coded(RESEND, "floor.error.resend"), resend=True)
        if not isinstance(doc, dict) or not isinstance(doc.get("options"), list):
            raise RankingError("doc must be the options of the mix engine in the format of optionsDocOf")
        if len(doc["options"]) > MIX_OPTIONS_MAX:
            raise RankingError(f"at most {MIX_OPTIONS_MAX} options a call ({len(doc['options'])} sent)")
        return 200, scores(None, doc, structure=body.get("structure", True) is not False)
    except ValueError as e:
        return 400, T.error(e)


MIX_OPTIONS_MAX = 400       # Q9: the options of one call of the Mix (the studio sends a whole Generate, 125 on the test building)

ROUTES = {("POST", PREFIX + "subdivision_scores"): _subdivision_scores,
          ("POST", PREFIX + "mix_scores"): _mix_scores}
