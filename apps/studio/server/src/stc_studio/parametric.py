"""Archive interiors stretched onto an apartment's outline (T027; H340 design, H346 build; IN105, IN115).

What it gives (`stc.floorplan.stretch_index` does the checking, `stc.floorplan.stretch` the band operations):

- `matches(p, briefs)`: for a set of outlines (the missing apartments of a run, or a whole subdivision) the archive
  interiors that a stretch by whole bands turns into a plan meeting the brief's plan rules a stretch can change, each
  with its certainty ("certain", "furniture pending", "pending" with what is not known yet by name), its bands, wet
  rooms after the stretch and entrance. Nothing pending is ever counted as complying.
- `count(p, apartments)`: per apartment of a Floor option whether it has a stretched match (certain or pending); zero vs
  non-zero is what IN111 reads.
- `plan_of(p, brief, match)`: the stretched plan placed on the apartment (`reuse.place_on`), in the form of a fill
  placement, so `candidates._judge` measures and judges it like any archive interior.
- `step(...)`: the stretched step of the fill (`candidates.for_apartment` and `candidates.widen` call it): after the
  archive steps, only when the source is "stretched" (IN115: the default; "archive" is the switch), only for an
  apartment with fewer than `ENOUGH` complying layouts, only from a list that is ready (never computed in the run:
  a missing list makes the apartment archive-only, with a note), certain matches first, each built and judged in full
  on the fill's pool, until the apartment has `TOP_UP` (three) or its list, at most
  `MAX_BUILT`, is through. `BUDGET` (10 % of the run so far) is only reported (`budget_s`), it holds nothing.
- Work on the fill's kept pool (`candidates._executor`), never waited for by the fill: the index is built after an
  archive change or at the server's start when missing (`ensure_index`); a run's lists are computed at the start of
  Apartments in parallel with the archive judging (`prefetch`, ready before the choosing stage); Floor's options are
  counted before Floor picks, each distinct outline once (`count_options`, IN116). Reads (`ready_list`) answer "not
  ready" instead of waiting.

The criteria step (`limits_of`) is keyed by `candidates.own_shape`'s key: the pool is the interiors that comply on their
own shape under the project's files, the numbers are read from the rule set the fill's judge compiles, so a stretched
match and an archive interior are judged under one rule-set key. An approved project check the index cannot test adds
"check:<line>" to every match's pending; a ticked line "not checked yet" adds "not checked yet:<line>" (IN108, IN110).
Derived plans are never written into the archive (AR34): a placed stretched plan says "stretched from <interior>".

Local edits (`stc.floorplan.stretch_local`, switch `LOCAL_ENV`, default on): a full list carries, AFTER its whole-band
rows, the rows of the second pass: the interior stretched onto the target made simpler by one block of cells, the block
then added to or cut from one room. They are always "pending" (furniture, the edited room), are built by `plan_of` like
any stretched plan (source kind "stretched" plus `local`) and judged in full by the step, under the same cap and stop.
A target without a simplification (a rectangle) has none and its list is what it was. Floor's count never reads them
(`_verdict`): its numbers are those of the whole bands alone.
"""
from __future__ import annotations

import hashlib
import json
import os
import threading
import time
from pathlib import Path

from . import candidates as C

SOURCES = ("stretched", "archive")
BUDGET = 0.10                            # the stretched step adds at most this share to a fill run (H346)
MAX_BUILT = 24                           # stretched candidates built per apartment at most (as the outline tier's OUTLINE_MAX)
TOP_UP = 3                               # stretched candidates top an apartment up to this many complying (C.ENOUGH_SHAPE):
                                         # the engine's choosing grows with every candidate (H346 runs: +30 to +55 s on S1)
BATCH_COST_S = 2.0                       # the estimated wall time of measuring one batch of stretched plans on the pool
FIT = "stretched"
LISTS_KEPT = 20_000
AUTO_ENV = "STC_STRETCH_AUTO"            # "0": no background work starts by itself (tests)
LIST_WAIT_S = 30.0                       # a run's last apartment waits this long at most for lists not ready yet
RUN_IDLE_S = 300.0                       # a run's clock restarts after this long without a stretched step
LOCAL_ENV = "STC_STRETCH_LOCAL"          # "0": no local edits (the second pass of the lists, `stretch_local`); default on
LOCAL_FAILED = "local: the second pass failed"     # the key in a list's `why` when the second pass raised (its words)

_LOCK = threading.RLock()
_IX: dict = {"key": None, "ix": None, "loader": None, "error": None, "seconds": None, "path": None}
_LIM: dict = {}                          # own key -> limits
_LISTS: dict = {}                        # (own key, index key, target sig, type, stop) -> (matches, why)
_PREFETCH: dict = {}                     # (project, sid, own key) -> thread
_COUNTS: dict = {}                       # (own key, index key, target sig, type) -> "certain" | "pending" | "none"
_SIGS: dict = {}                         # (own key, index key, ranking.brief_key) -> the count key above, None: no shape (H369)
_RUNCLOCK: dict = {}                     # (project, sid) -> {run, t0, spent, last}


def _tl():
    from stc.floorplan import tools as TL
    return TL


def _si():
    from stc.floorplan import stretch_index as SI
    return SI


def _sl():
    from stc.floorplan import stretch_local as SL
    return SL


def local_on() -> bool:
    """Whether the lists carry the local edits (`stretch_local.second_pass`) after their whole-band rows: LOCAL_ENV is
    not 0. Read in the server's process when a list is asked for; the pool's processes are told with the job."""
    return os.environ.get(LOCAL_ENV, "1") != "0"


def auto() -> bool:
    """Whether background work (loading or building the index) may start by itself: the server keeps its pool (never in
    the tests) and AUTO_ENV is not 0."""
    return os.environ.get(AUTO_ENV, "1") != "0" and bool(C._KEPT.get("on"))


# --------------------------------------------------------------------------------------------- the source --

def source_of(p=None, source: str | None = None) -> str:
    """"stretched" or "archive": `source` when given, else the project's pipeline setting `apartments.sources` (H341;
    H364: a list, "stretched" when it holds stretched; `pipeline.settings_of` reads an older `source` the same way), else
    "stretched" (IN115)."""
    if source in SOURCES:
        return source
    if p is not None:
        try:
            from . import pipeline as PL
            v = ((PL.settings_of(p) or {}).get("apartments") or {}).get("sources")
            if isinstance(v, list):
                return "stretched" if "stretched" in v else "archive"
        except Exception:   # noqa: BLE001  (no pipeline settings to read: the default)
            pass
    return "stretched"


# ------------------------------------------------------------------------------------------------ the index --

def _home(home=None) -> Path:
    from . import archive_add as AA
    return Path(home) if home is not None else AA.archive_home()


def index_key(home=None, files=None, zones=None) -> str:
    """The index's key: archive state, tools stamp, furniture set, the zone key the facts are stored under."""
    TL = _tl()
    home = _home(home)
    fset = TL.furniture_set_in_use()
    stamp = TL.tools_stamp(fset)["id"]
    J = C._judge_of(files if files is not None else _master_files())
    return _si().index_key(C.archive_state(home), stamp, fset, J.store_zkey)


def _master_files() -> dict:
    from stc.floorplan import designfiles as DF
    return DF.load(DF.master_dir())


def ensure_index(home=None, files=None, zones=None, *, wait: bool = False):
    """The index for this home and files when it is in memory; else None, and a loader thread is started that loads it
    from `<home>/scratch/stretch_index/` or, when it is missing, has it built on the kept pool (on the thread without
    one) and then loads it. `wait`: do that now and return the index. Never blocks a caller with `wait` False."""
    home = _home(home)
    key = index_key(home, files, zones)
    with _LOCK:
        if _IX["key"] == key and _IX["ix"] is not None:
            return _IX["ix"]
        th = _IX.get("loader")
        running = th is not None and th.is_alive() and _IX.get("lkey") == key
    if wait:
        if running:
            th.join()
        else:
            _load_or_build(home, key)
        with _LOCK:
            return _IX["ix"] if _IX["key"] == key else None
    if not running and auto():
        th = threading.Thread(target=_load_or_build, args=(home, key), daemon=True, name="stretch-index")
        with _LOCK:
            _IX.update(loader=th, lkey=key)
        th.start()
    return None


def _load_or_build(home: Path, key: str) -> None:
    SI = _si()
    f = SI.index_path(home, key)
    t0 = time.time()
    try:
        if not f.is_file():
            fset = _tl().furniture_set_in_use()
            stamp = _tl().tools_stamp(fset)["id"]
            zkey = key.split("_")[-1]
            args = (str(f), str(home), str(C.store_path(home)), stamp, fset, zkey, C.archive_state(home))
            if C._KEPT.get("on"):
                meta = C._executor().submit(SI.build_to, *args).result()
            else:
                meta = SI.build_to(*args)
            with _LOCK:
                _IX["build_meta"] = meta
        ix = SI.load(f)
        if ix is None:
            raise RuntimeError(f"the stretch index {f.name} cannot be read")
        if not (SI.groups_dir(f) / "groups.pkl").is_file():
            SI.save(ix, f)              # an index kept before the groups were written
        with _LOCK:
            _IX.update(key=key, ix=ix, path=str(f), seconds=round(time.time() - t0, 2), error=None)
    except Exception as e:   # noqa: BLE001  (no index: stretched stays "not ready")
        with _LOCK:
            _IX["error"] = f"{type(e).__name__}: {e}"[:300]


def index_state(home=None) -> dict:
    """{ready, key, building, error, seconds} for the step bar / tests."""
    with _LOCK:
        b = _IX.get("loader")
        return {"ready": _IX["ix"] is not None, "key": _IX["key"], "building": b is not None and b.is_alive(),
                "error": _IX.get("error"), "seconds_load": _IX.get("seconds")}


# ------------------------------------------------------------------------------------------- the criteria --

def limits_of(p, files, zones, *, home=None, own: dict | None = None) -> dict:
    """The criteria step: {own_key, pool (set of interiors), the numbers the fast check tests, unknown_checks,
    not_checked}; kept per own-shape key (0.01 s once the archive check is kept)."""
    from stc.floorplan import designfiles as DF
    from stc.floorplan import linestate as LS
    TL = _tl()
    home = _home(home)
    own = C.own_shape(p, files, zones, home=home) if own is None else own
    key = own.get("key")
    with _LOCK:
        if key and key in _LIM:
            return _LIM[key]
    t0 = time.time()
    J = C._judge_of(files)
    fset = TL.furniture_set_in_use()
    rs, _ = J.ruleset(TL.RULESET, fset)
    inforce = set(rs.get("valid") or []) | set(rs.get("gate") or [])
    by = {r["rule"]: r for r in rs["rules"]}

    def par(rule):
        r = by.get(rule)
        return None if r is None or rule not in inforce else r.get("param")
    furn = None
    if "D1a" in inforce:
        for leaf in by["D1a"].get("all") or []:
            if leaf.get("measure", "").endswith(".score"):
                furn = leaf.get("param")
    lim = {"own_key": key, "pool": {i for i, o in (own.get("interiors") or {}).items() if o.get("outcome") in C.OWN_KEEP},
           "ruleset": rs.get("ruleset"), "in_force": sorted(inforce),
           "min_area": (par("R2") or {}).get("by_room_type") if par("R2") else None,
           "min_width": (par("R3") or {}).get("by_room_type") if par("R3") else None,
           "max_corners": par("R4'"), "max_aspect": par("R6"),
           "aspect_types": tuple((by.get("R6") or {}).get("applies_to", {}).get("room_types") or ()),
           "min_facade": par("R7"), "facade_types": tuple((by.get("R7") or {}).get("applies_to", {}).get("room_types") or ()),
           "hall_facade_max": (by.get("HALLF") or {}).get("args", {}).get("max_grids", 0) if "HALLF" in inforce else None,
           "bedl": "BEDL" in inforce, "furniture_min": furn, "f60": "F60" in inforce, "max_areas": None}
    ticked = DF.ticked(files, "criteria")
    if "max-room-area" in {x["id"] for x in ticked}:
        mx = TL.max_areas(files)
        lim["max_areas"] = {t: TL.max_area_of(t, TL.PANEL_M, mx) for t in TL.MAX_AREA}
    lim["unknown_checks"] = sorted({x.get("id") for x, _c, _v in J.pchecks})
    lim["not_checked"] = sorted({x.get("id") for x in ticked if LS.line_state(x)["state"] == "none"})
    lim["seconds"] = round(time.time() - t0, 3)
    with _LOCK:
        if key:
            if len(_LIM) > 16:
                _LIM.clear()
            _LIM[key] = lim
    return lim


def after_criteria(p, own: dict | None = None) -> dict:
    """The stretched criteria step on the brief's new stamp (`criteria_checks._archive_check` calls it after the
    archive check): the limits under the new files, and the lists of the project's current subdivision computed again
    in the background. {seconds, own_key, ready}."""
    t0 = time.time()
    files, zones = C.files_of(p), C.zones_of()
    lim = limits_of(p, files, zones, own=own)
    out = {"own_key": lim["own_key"], "seconds_limits": round(time.time() - t0, 3)}
    try:
        sid = C._pj().current(p)
    except Exception:   # noqa: BLE001
        sid = None
    if sid:             # started on a thread: the criteria step returns with the limits, the lists follow
        def go():
            try:
                prefetch(p, sid, files=files, zones=zones, own=own)
            except Exception:   # noqa: BLE001  (the lists are computed on their next read)
                pass
        threading.Thread(target=go, daemon=True, name=f"stretched prefetch {sid}").start()
        out["prefetch"] = "started"
    return out


# -------------------------------------------------------------------------------------------- the matches --

def _lkey(lim, ixkey, tc, apt_type, stop):
    """A list's key. A full list (no `stop`) made with the local edits on is kept under its own key, so a list made
    with them off is never read for one with them on, or the other way round."""
    k = (lim["own_key"], ixkey, tc["sig"], apt_type, stop)
    return k + ("local",) if stop is None and local_on() else k


def _ix_of_groups(gd, gks) -> dict:
    """In a pool process: a partial index of several groups (`stretch_index.load_group`, kept in the process). A
    pattern without an interior has no group; a group file that cannot be read raises."""
    SI = _si()
    by, vs = {}, {}
    for gk in gks:
        g = SI.load_group(gd, gk)
        if g:
            by[gk] = g["list"]
            vs.update(g["vars"])
    return {"by_key": by, "vars": vs}


def simpler_keys(tc: dict, apt_type) -> list:
    """The index groups the second pass of target `tc` reads: one per simpler outline's pattern (`stretch_local.
    simplifications`), in their order, each once. [] for a rectangle."""
    import numpy as np
    from stc.floorplan import stretch as S
    out = []
    for simp in _sl().simplifications(tc["occ"]):
        gk = (apt_type, S.reduced_of(simp["occ"].astype(np.int16))[0])
        if gk not in out:
            out.append(gk)
    return out


def _with_local(ix_of, lim, brief, tc, apt_type, ms: list, why: dict, memo=None) -> tuple:
    """(ms + the local-edit rows, why) for a full list `ms` (sorted) of target `tc`: the rows of `stretch_local.
    second_pass`, each with its id and source, in `_order` AFTER every whole-band row, so the step tries the whole
    bands first. `ix_of(group keys)`: the index holding these groups (the whole index in the server's process, the
    groups loaded by their keys in a pool process). A target without a simplification (a rectangle) is returned as it
    came, nothing read. The pass's reasons are added to `why` as "local: <reason>"; a pass that raised leaves the
    whole-band list as it is and says so under LOCAL_FAILED (never an empty answer without a word)."""
    try:
        gks = simpler_keys(tc, apt_type)
        if not gks:
            return ms, why
        rows, w = _sl().second_pass(ix_of(gks), lim, brief, apt_type, lim["pool"], tc=tc, memo=memo)
    except Exception as e:   # noqa: BLE001  (the whole-band list stands; the fill's log names the failure)
        return ms, dict(why, **{LOCAL_FAILED: f"{type(e).__name__}: {e}"[:300]})
    for m in rows:
        m["id"] = match_id(m)
        m["source"] = FIT
    rows.sort(key=_order)
    return ms + rows, dict(why, **{f"local: {k}": n for k, n in w.items()})


def _match_one(ix, ixkey, lim, brief, stop=None, memo=None):
    SI = _si()
    tc = SI.target_ctx(brief)
    if tc is None:
        return [], {"unreadable": 1}, None
    k = _lkey(lim, ixkey, tc, brief.get("apartment_type"), stop)
    with _LOCK:
        got = _LISTS.get(k)
        if got is None and stop is not None:
            full = _LISTS.get(_lkey(lim, ixkey, tc, brief.get("apartment_type"), None))
            if full is not None:
                got = full
    if got is not None:
        return got[0], got[1], tc
    ms, why = SI.match(ix, lim, tc, brief.get("apartment_type"), lim["pool"], stop=stop, memo=memo)
    for m in ms:
        m["id"] = match_id(m)
        m["source"] = FIT
    ms.sort(key=_order)
    why = dict(why)
    if stop is None and local_on():         # the local edits: only in a full list, never in Floor's "is there any"
        ms, why = _with_local(lambda gks: ix, lim, brief, tc, brief.get("apartment_type"), ms, why, memo)
    with _LOCK:
        if len(_LISTS) >= LISTS_KEPT:
            _LISTS.clear()
        _LISTS[k] = (ms, dict(why))
    return ms, dict(why), tc


def _order(m):
    """certain first, then furniture pending, then other pending (width, checks), each by the source's furniture score.
    A local edit (always pending) comes after every whole-band row: the smaller block first, then the source's
    furniture score."""
    lo = m.get("local")
    if lo:
        return (3, len(lo["cells"]), -(m.get("src_furn") or 0), m["iid"], m["t"], lo["kind"], tuple(lo["box"]))
    rank = {"certain": 0, "furniture pending": 1}.get(m["certainty"], 2)
    return (rank, -(m.get("src_furn") or 0), m["iid"], m["t"])


def match_id(m: dict) -> str:
    """A match's id: interior, mirror and bands; a local edit adds its block (kind and box), so two edits of one
    interior under the same bands are told apart. A whole-band row's id is what it always was."""
    bands = json.dumps({"x": m["xops"], "y": m["yops"]}, separators=(",", ":"))
    mid = f"stretch:{m['iid']}:{m['t']}:{hashlib.sha256(bands.encode()).hexdigest()[:12]}"
    lo = m.get("local")
    if lo:
        block = json.dumps([lo["kind"], [int(x) for x in lo["box"]]], separators=(",", ":"))
        mid += f":local:{hashlib.sha256(block.encode()).hexdigest()[:12]}"
    return mid


def local_words(lo) -> str:
    """A local edit in words, for a plan's source sentence: "living room extended by 12 cells", "bedroom cut back by 8
    cells"; "" when `lo` is no local edit. `lo`: a match's `local` or a source's (its `cells` a list or a count)."""
    if not isinstance(lo, dict) or lo.get("kind") not in ("add", "cut"):
        return ""
    n = lo.get("cells")
    n = len(n) if isinstance(n, (list, tuple)) else int(n or 0)
    room = str(lo.get("room_type") or "one room")
    room = room[:1].lower() + room[1:]
    return f"{room} {'extended' if lo['kind'] == 'add' else 'cut back'} by {n} cell{'' if n == 1 else 's'}"


def matches(p, briefs: dict, *, files=None, zones=None, home=None, own=None, stop: int | None = None,
            wait: bool = True) -> dict:
    """{apartment: {"stretched": [match], "count": {stretched, certain, pending}, "why": {..}}, "_meta": {own_key, index,
    ready, seconds}} for `briefs` {apartment: brief}. `wait` False: answer {"_meta": {ready: False}} when the index is not
    ready (never builds it in the caller; `ensure_index` starts it)."""
    t0 = time.time()
    files = C.files_of(p) if files is None else files
    zones = C.zones_of() if zones is None else zones
    ix = ensure_index(home, files, zones, wait=wait)
    if ix is None:
        return {"_meta": {"ready": False, "why": "the stretch index is being built", "seconds": round(time.time() - t0, 3)}}
    lim = limits_of(p, files, zones, home=home, own=own)
    ixkey = _IX["key"]
    out = {}
    for apt, b in briefs.items():
        ms, why, _tc = _match_one(ix, ixkey, lim, b, stop=stop)
        cert = sum(1 for m in ms if m["certainty"] == "certain")
        out[apt] = {"stretched": ms, "why": why, "count": {"stretched": len(ms), "certain": cert, "pending": len(ms) - cert,
                                                          "not_checked": list(lim["not_checked"])}}
        loc = sum(1 for m in ms if m.get("local"))
        if loc:                             # the local edits among the pending ones
            out[apt]["count"]["local"] = loc
    out["_meta"] = {"ready": True, "own_key": lim["own_key"], "index": ixkey, "ruleset": lim["ruleset"],
                    "seconds": round(time.time() - t0, 3)}
    return out


def ready_list(p, brief: dict, *, files, zones, home=None, own=None) -> list | None:
    """The stretched matches of `brief` when its list is ready (computed by `prefetch` or `matches`), else None. Never
    computes a list."""
    got = _ready(p, brief, files=files, zones=zones, home=home, own=own)
    return None if got is None else got[0]


def _ready(p, brief: dict, *, files, zones, home=None, own=None) -> tuple | None:
    """(matches, why) of `brief` when its list is ready, else None (`ready_list`)."""
    with _LOCK:
        ix, ixkey = _IX["ix"], _IX["key"]
    if ix is None:
        return None
    lim = limits_of(p, files, zones, home=home, own=own)
    tc = _si().target_ctx(brief)
    if tc is None:
        return [], {}
    with _LOCK:
        return _LISTS.get(_lkey(lim, ixkey, tc, brief.get("apartment_type"), None))


def _wtargets(job):
    """In a pool process (or inline): the matches of several targets. job = (groups folder, limits, [(id, type, brief,
    stop)], local edits on or off (off when left out)); returns [(id, matches, why)] with each match's id and source
    set. With the local edits on, a full list (no stop) gets the rows of the second pass after its whole-band rows; the
    groups of the simpler outlines' patterns are loaded here by their keys (`_ix_of_groups`)."""
    gd, lim, items, *more = job
    local = bool(more and more[0])
    SI = _si()
    out = []
    for tid, ty, brief, stop in items:
        tc = SI.target_ctx(brief)
        if tc is None:
            out.append((tid, [], {"unreadable": 1}))
            continue
        gk = (ty, tc["red"][0])
        ix = SI.ix_of_group(SI.load_group(gd, gk), gk)
        ms, why = SI.match(ix, lim, tc, ty, lim["pool"], stop=stop)
        for m in ms:
            m["id"] = match_id(m)
            m["source"] = FIT
        ms.sort(key=_order)
        why = dict(why)
        if local and stop is None:
            ms, why = _with_local(lambda gks: _ix_of_groups(gd, gks), lim, brief, tc, ty, ms, why)
        out.append((tid, ms, why))
    return out


def _wcounts(job):
    """In a pool process (or inline): Floor's count of several targets (H369). job as `_wtargets` (each with stop 1);
    returns [(id, the target's sig or None when the brief has no shape, verdict)]: the shape is worked out here, not in
    the server's process."""
    gd, lim, items, *_more = job
    SI = _si()
    out = []
    for tid, ty, brief, stop in items:
        tc = SI.target_ctx(brief)
        if tc is None:
            out.append((tid, None, "none"))
            continue
        gk = (ty, tc["red"][0])
        ix = SI.ix_of_group(SI.load_group(gd, gk), gk)
        ms, _why = SI.match(ix, lim, tc, ty, lim["pool"], stop=stop)
        out.append((tid, tc["sig"], _verdict(ms)))
    return out


def _wload(job):
    """In a pool process: the index groups of `job` (groups folder, [group keys]) loaded, so a later job finds them."""
    gd, gks = job
    SI = _si()
    for gk in gks:
        SI.load_group(gd, gk)
    time.sleep(0.2)          # so the next load job goes to another process
    return len(gks)


def _plim(lim: dict) -> dict:
    return {k: v for k, v in lim.items() if k not in ("in_force",)}


def prefetch(p, sid: str, *, files=None, zones=None, home=None, own=None, apts=None, chunk: int = 2):
    """The lists of every apartment of subdivision `sid` (or `apts`), one per distinct target, computed on the kept
    pool in parallel with the run's archive judging (or on a thread without a pool); returns {futures, targets} or
    None when the index is not ready (its build is started). Results land in the kept lists (`ready_list`)."""
    files = C.files_of(p) if files is None else files
    zones = C.zones_of() if zones is None else zones
    ix = ensure_index(home, files, zones, wait=False)
    if ix is None:
        return None
    lim = limits_of(p, files, zones, home=home, own=own)
    ixkey = _IX["key"]
    k = (str(p), sid, lim["own_key"], ixkey)
    with _LOCK:
        got = _PREFETCH.get(k)
        if got is not None:
            return got
    PJ = C._pj()
    if apts is None:
        sub = PJ.subdivision(p, sid)
        apts = [(a["id"] if isinstance(a, dict) else a) for a in sub.get("apartments") or []]
    SI = _si()
    items, keys = [], {}
    for a in apts:
        try:
            b = PJ.apartment_brief(p, sid, a)
            tc = SI.target_ctx(b)
        except Exception:   # noqa: BLE001  (an apartment that cannot be read has no list)
            continue
        if tc is None:
            continue
        lk = _lkey(lim, ixkey, tc, b.get("apartment_type"), None)
        if lk in _LISTS or lk in keys.values():
            continue
        tid = len(items)
        keys[tid] = lk
        items.append((tid, b.get("apartment_type"), b, None))
    t0 = time.time()
    rec = {"targets": len(items), "done": 0, "t0": t0, "seconds": None}

    def got_chunk(res):
        with _LOCK:
            for tid, ms, why in res:
                _LISTS[keys[tid]] = (ms, why)
            rec["done"] += len(res)
            if rec["done"] >= rec["targets"]:
                rec["seconds"] = round(time.time() - t0, 3)
    plim = _plim(lim)
    gd = str(SI.groups_dir(Path(_IX["path"])))
    if C._KEPT.get("on"):
        rec["futures"] = on_pool(items, lambda ch: _wtargets((gd, plim, ch)), chunk, got_chunk) if False else \
            _submit_targets(gd, plim, items, chunk, got_chunk)
    else:
        th = threading.Thread(target=lambda: got_chunk(_wtargets((gd, plim, items, local_on()))), daemon=True, name=f"stretch-lists {sid}")
        th.start()
        rec["thread"] = th
    with _LOCK:
        _PREFETCH[k] = rec
        if len(_PREFETCH) > 64:
            _PREFETCH.pop(next(iter(_PREFETCH)))
    return rec


def _submit_targets(gd, plim, items, chunk, on_result, fn=None):
    ex = C._executor()
    fset = _tl().furniture_set_in_use()
    futs = []
    for i in range(0, len(items), chunk):
        job = (gd, plim, items[i:i + chunk]) if fn is not None else (gd, plim, items[i:i + chunk], local_on())
        fu = ex.submit(C._wcall, (fset, fn or _wtargets, job))
        fu.add_done_callback(lambda fu: on_result(fu.result()) if not fu.cancelled() and fu.exception() is None else None)
        futs.append(fu)
    return futs


def prefetch_wait(rec, timeout: float = 60.0) -> bool:
    """Wait for a prefetch (tests and measurements only; the fill never waits)."""
    if rec is None:
        return False
    t_end = time.time() + timeout
    if rec.get("thread") is not None:
        rec["thread"].join(timeout)
    for fu in rec.get("futures") or []:
        try:
            fu.result(max(0.0, t_end - time.time()))
        except Exception:   # noqa: BLE001
            return False
    while rec["done"] < rec["targets"] and time.time() < t_end:
        time.sleep(0.01)
    return rec["done"] >= rec["targets"]


def warm_workers(home=None, files=None, zones=None, groups=None) -> int:
    """Load index groups into the kept pool's processes (one load job per process); `groups`: the group keys (all
    when None). Returns the number of jobs sent."""
    if not C._KEPT.get("on"):
        return 0
    ix = ensure_index(home, files, zones, wait=False)
    if ix is None:
        return 0
    gd = str(_si().groups_dir(Path(_IX["path"])))
    gks = list(groups) if groups is not None else list(ix["by_key"])
    ex = C._executor()
    n = C._KEPT.get("procs") or C.kept_procs()
    fset = _tl().furniture_set_in_use()
    futs = [ex.submit(C._wcall, (fset, _wload, (gd, gks))) for _ in range(n)]
    with _LOCK:
        _IX["warm_futures"] = futs
    return n


# ------------------------------------------------------------------------------------------- the plan --

def plan_of(p, brief: dict, m: dict) -> dict:
    """The stretched plan of match `m` placed on `brief` as a fill placement {id, plan, source, fit, design,
    plan_format}: what `candidates._judge` judges and `fill.place` lays out. A local edit (a row of the second pass,
    with `local`) is built by `stretch_local.local_plan`: the bands, then the block added to or cut from one room. It
    is a stretched plan like the others (kind and fit "stretched") whose source also carries `local` {kind, room,
    room_type, cells (their count), box}, so the plan's sentence can say what was done to which room."""
    from stc.floorplan import reuse as RU
    from stc.floorplan import stretch as S
    with _LOCK:
        ix = _IX["ix"]
    v = ix["vars"][(m["iid"], m["t"])]
    lo = m.get("local")
    if lo:
        drawn = _sl().local_plan(v, m)
    else:
        drawn = S.unparse(S.stretch_model(S.parse(v["plan"], v["W"], v["H"]), m["xops"], m["yops"]))
    t = RU.target_of(brief)
    placed = RU.place_on(t, drawn, "id", v["ent_room"])
    sym = {0: "id", 1: "mx", 2: "my", 3: "mxy"}[m["t"]]
    words = f"stretched from archive interior {m['iid'][:12]}" + ("" if sym == "id" else f" ({sym})")
    concept = f"{words}: bands {json.dumps(m['xops'])} across, {json.dumps(m['yops'])} along"
    adapted = f"archive:{m['iid']}:{sym}+stretch:{json.dumps({'x': m['xops'], 'y': m['yops']}, separators=(',', ':'))}"
    src_local = None
    if lo:
        box = [int(x) for x in lo["box"]]
        src_local = {"kind": lo["kind"], "room": lo["room"], "room_type": lo["room_type"], "cells": len(lo["cells"]), "box": box}
        words = f"{words}, {local_words(lo)}"
        concept = f"{concept}, {local_words(lo)}"
        adapted = f"{adapted}+local:{lo['kind']}:{json.dumps(box, separators=(',', ':'))}"
    plan = dict(placed["plan"], shape_id=brief.get("id"), concept=concept, adapted_from=adapted)
    fmt = 2 if (plan.get("open") or plan.get("walls")) else 1
    return {"id": m["id"], "plan": plan, "fit": FIT, "plan_format": fmt,
            "source": {"kind": "stretched", "fit": FIT, "drawing": m["iid"], "design": words, "sym": "id", "stretched_from": m["iid"],
                       "mirror": sym, "bands": {"x": m["xops"], "y": m["yops"]}, "certainty": m["certainty"], "pending": m["pending"],
                       "entrance": placed["entrance"]["how"], **({"local": src_local} if src_local else {})},
            "design": {"kind": "stretched", "id": m["iid"], "drawing": m["iid"], "apt_type": brief.get("apartment_type")}}


# ------------------------------------------------------------------------------------------ the fill's step --

def _run_clock(p, sid) -> dict:
    """The clock of the fill run collecting `sid` now: {t0, spent}; a new run (its id in `fill._RUNS`) starts anew."""
    run = None
    try:
        from . import fill as FL
        r = FL._RUNS.get((FL._key(p), sid))
        run = r.get("run") if r else None
    except Exception:   # noqa: BLE001
        pass
    k = (str(p), sid)
    now = time.time()
    with _LOCK:
        c = _RUNCLOCK.get(k)
        if c is None or c["run"] != run or now - c["last"] > RUN_IDLE_S:
            c = _RUNCLOCK[k] = {"run": run, "t0": now, "spent": 0.0, "last": now, "apartments": {}}
        c["last"] = now
        return c


PREJUDGE_SHARE = 0.25        # at most this share of the pool's processes measures stretched candidates during collecting


def run_started(p, sid: str, *, files, zones, own=None, home=None, ins: list | None = None) -> None:
    """At a run's start (`candidates.own_shape` in the fill's thread): its clock, its lists computed on the pool
    (`prefetch`) and, on the kept pool, a feeder thread that has the first stretched candidates of every apartment
    measured and judged (`candidates._wfacts`, the facts stored as the fill stores them) while the archive steps run,
    at most `PREJUDGE_SHARE` of the processes at once, stopping when the run leaves collecting. Never waited for."""
    try:
        c = _run_clock(p, sid)
        if c.get("prefetched"):
            return
        c["prefetched"] = True
        if ins is not None:
            c["ins"] = list(ins)
        rec = prefetch(p, sid, files=files, zones=zones, own=own, home=home, apts=ins)
    except Exception:   # noqa: BLE001  (no list: the run is archive-only)
        return
    if rec is None or not C._KEPT.get("on"):
        return
    th = threading.Thread(target=_feeder, args=(p, sid, files, zones, own, home, c), daemon=True, name=f"stretch-feeder {sid}")
    c["feeder"] = {"submitted": 0, "measured": 0, "errors": 0, "seconds": None}
    th.start()


def _collecting(p, sid, run) -> bool:
    try:
        from . import fill as FL
        r = FL._RUNS.get((FL._key(p), sid))
        return r is not None and r.get("run") == run and r.get("state") == "collecting"
    except Exception:   # noqa: BLE001
        return False


def _feeder(p, sid, files, zones, own, home, clock) -> None:
    from . import fill as FL
    from . import ranking as RK
    t0 = time.time()
    st = clock["feeder"]
    run = clock["run"]
    try:
        ins = clock.get("ins")
        if ins is None:
            ins, _outs = FL.scope_of(p, sid, "empty")      # the default scope: its groups' first apartments are judged
        groups = list(C.groups_of(p, sid, ins).values())
        rix = None
        try:
            rix = RK.index_of(p, files, zones, home=home, own=own)
        except Exception:   # noqa: BLE001
            pass
        reps = []
        for g in groups:
            b = C._pj().apartment_brief(p, sid, g[0])
            if rix is not None and rix.answer(b)["verdict"] == "yes":
                continue                            # the archive has interiors of this very shape: stretched rarely needed
            reps.append((g[0], b))
        ik = dict(C._inputs_key(files, zones, home), count={})
        ex = C._executor()
        procs = C._KEPT.get("procs") or C.kept_procs()
        limit = max(1, int(procs * PREJUDGE_SHARE))
        fset = _tl().furniture_set_in_use()
        nxt = {a: 0 for a, _b in reps}
        inflight = []
        while _collecting(p, sid, run):
            inflight = [fu for fu in inflight if not fu.done()]
            if len(inflight) >= limit:
                time.sleep(0.05)
                continue
            job = None
            for a, b in reps:                       # round robin: the next candidate of the apartment with the fewest sent
                lst = ready_list(p, b, files=files, zones=zones, home=home, own=own)
                if lst is None or nxt[a] >= min(len(lst), TOP_UP):
                    continue
                if job is None or nxt[a] < nxt[job[0]]:
                    job = (a, b, lst[nxt[a]])
            if job is None:
                if all((ready_list(p, b, files=files, zones=zones, home=home, own=own) is not None) for _a, b in reps):
                    break
                time.sleep(0.05)
                continue
            a, b, m = job
            nxt[a] += 1
            try:
                pl = plan_of(p, b, m)
            except Exception:   # noqa: BLE001
                st["errors"] += 1
                continue
            if C.stored_facts(p, b, pl["plan"], dict(ik, count={})) is not None:
                continue
            fu = ex.submit(C._wcall, (fset, C._wfacts, (b, pl["plan"], files, zones)))
            fu.add_done_callback(lambda fu, b=b, plan=pl["plan"]: _keep_facts(p, b, plan, ik, home, fu, st))
            inflight.append(fu)
            st["submitted"] += 1
        for fu in inflight:
            fu.cancel()                             # not started yet: the placing needs the pool
    except Exception as e:   # noqa: BLE001  (the run goes on archive-only where nothing was judged)
        st["error"] = f"{type(e).__name__}: {e}"[:300]
    st["seconds"] = round(time.time() - t0, 2)


def _keep_facts(p, brief, plan, ik, home, fu, st) -> None:
    """Store a pre-judged candidate's facts as `candidates._judge` stores a measured one."""
    if fu.cancelled() or fu.exception() is not None:
        return
    facts, _err = fu.result()
    if facts is None:
        st["errors"] += 1
        return
    try:
        if C.is_furnished(facts):
            C.store_facts(p, brief, plan, ik, facts)
        else:
            bk = C.facts_key(brief, plan, ik, furnished=False)
            C._write_facts(p, bk, facts)
            C._write_facts(p, bk, facts, d=C.home_facts_dir(home))
        st["measured"] += 1
    except Exception:   # noqa: BLE001
        st["errors"] += 1


def step(p, sid: str, apt: str, res: dict, *, files, zones, home=None, pool=None, own=None, source=None, log=None,
         progress=None) -> dict:
    """The stretched step for apartment `apt` on the archive steps' answer `res` (changed in place; module docstring).
    `res["stretched"]` says what it did: {ran, why | (listed, judged, complying, failed, failing, seconds, budget)}.
    An apartment whose list is not ready yet is deferred: a later apartment's step of the same run takes it up when its
    list has arrived (and copies what it adds to the apartments sharing its judging, `note_share`); the run's last
    apartment takes up every deferred one, after waiting at most `LIST_WAIT_S` for their lists (`_wait_lists`); one
    still without a list stays archive-only with a note. Nothing else waits."""
    if source_of(p, source) != "stretched":
        res["stretched"] = {"ran": False, "why": "the source is archive only"}
        return res
    have = len(res.get("complying") or [])
    clock = _run_clock(p, sid)
    kw = dict(files=files, zones=zones, home=home, pool=pool, own=own, log=log, progress=progress)
    brief = C._pj().apartment_brief(p, sid, apt)
    defer = clock.setdefault("deferred", [])
    last = apt == _last_rep(p, sid, clock)
    lst = ready_list(p, brief, files=files, zones=zones, home=home, own=own) if have < TOP_UP else []
    if have >= TOP_UP:
        res["stretched"] = {"ran": False, "why": f"{have} complying archive interiors"}
    elif lst is None:
        res["stretched"] = {"ran": False, "why": "the stretched list was not ready; filled from the archive only"}
        defer.append((apt, res, brief))
    else:
        _step(p, sid, apt, res, brief, lst, clock, **kw)
        _local_note(res, p, brief, files=files, zones=zones, home=home, own=own)
    if last and defer:                      # a fast run ends before its lists: the last apartment waits for them, bounded
        _wait_lists(p, sid, files=files, zones=zones, home=home, own=own)
    for item in list(defer):                # the deferred apartments whose list has arrived meanwhile
        a, r, b = item
        lst_ = ready_list(p, b, files=files, zones=zones, home=home, own=own)
        if lst_ is None and not last:
            continue
        defer.remove(item)
        if lst_ is None:
            (log or (lambda s: None))(f"{a}: stretched layouts not ready, filled from the archive only")
            continue
        n0 = len(r.get("complying") or [])
        _step(p, sid, a, r, b, lst_, clock, **kw)
        _local_note(r, p, b, files=files, zones=zones, home=home, own=own)
        r["stretched"]["deferred"] = True
        _to_shared(p, sid, r, n0)
    return res


def _local_note(res: dict, p, brief, **kw) -> None:
    """A second pass that raised for this apartment's list is named in its `stretched` block (`local_error`)."""
    try:
        got = _ready(p, brief, **kw)
        err = (got[1] if got else {}).get(LOCAL_FAILED)
        if err and isinstance(res.get("stretched"), dict):
            res["stretched"]["local_error"] = err
    except Exception:   # noqa: BLE001  (a note only)
        pass


def _wait_lists(p, sid, *, files, zones, home=None, own=None, timeout: float | None = None) -> bool:
    """Wait at most `LIST_WAIT_S` for the stretched lists of the run (the index loading from disk, then the lists on
    the pool); true when they are ready. Called once per run, by its last apartment, when a list was not ready: without
    it a run of a few seconds ends before its lists and its apartments stay archive-only."""
    t_end = time.time() + (LIST_WAIT_S if timeout is None else timeout)
    try:
        rec = prefetch(p, sid, files=files, zones=zones, home=home, own=own)
        if rec is None:
            th = _IX.get("loader")
            if th is not None and th.is_alive():
                th.join(max(0.0, t_end - time.time()))
            rec = prefetch(p, sid, files=files, zones=zones, home=home, own=own)
        return prefetch_wait(rec, max(0.0, t_end - time.time()))
    except Exception:   # noqa: BLE001  (no list: the apartment stays archive-only, as before)
        return False


_LINKS: dict = {}           # id(answer of a group's first apartment) -> [(the answer shared with another apartment, its id)]


def note_share(res: dict, out: dict, p, sid: str, apt: str) -> None:
    """`candidates.share` gave `out` (for `apt`) from `res`: a deferred stretched step on `res` later adds to `out` too."""
    with _LOCK:
        if len(_LINKS) > 2000:
            _LINKS.clear()
        _LINKS.setdefault(id(res), []).append((out, apt))


def _to_shared(p, sid, res, n0) -> None:
    new = (res.get("complying") or [])[n0:]
    for out, apt in _LINKS.get(id(res), []):
        if out.get("shared_with") != res.get("apartment"):
            continue
        brief = C._pj().apartment_brief(p, sid, apt)
        for c in new:
            plan = dict(c["plan"], shape_id=brief.get("id"))
            cells, types = C.world_cells(brief, plan)
            out["complying"].append(dict(c, plan=plan, cells=cells, types=types, walls=C.world_walls(brief, plan)))
        out["stretched"] = dict(res.get("stretched") or {}, shared_from=res.get("apartment"))


def _last_rep(p, sid, clock):
    """The first apartment of the run's last group (scope "empty", the default): its step takes up every deferred one."""
    if "last_rep" not in clock:
        try:
            from . import fill as FL
            ins = clock.get("ins")
            if ins is None:
                ins, _o = FL.scope_of(p, sid, "empty")
            groups = list(C.groups_of(p, sid, ins).values())
            clock["last_rep"] = groups[-1][0] if groups else None
        except Exception:   # noqa: BLE001
            clock["last_rep"] = None
    return clock["last_rep"]


def _step(p, sid, apt, res, brief, lst, clock, *, files, zones, home=None, pool=None, own=None, log=None, progress=None):
    say = log or (lambda s: None)
    t0 = time.time()
    if not lst:
        res["stretched"] = {"ran": False, "why": "no archive interior stretches onto this outline", "listed": 0}
        return res
    elapsed = time.time() - clock["t0"]
    allowed = BUDGET * max(0.0, elapsed - clock["spent"]) - clock["spent"]
    count = {"store": 0, "project": 0, "miss": 0, "project_unfurnished": 0, "home_unfurnished": 0, "measured_full": 0,
             "measured_unfurnished": 0, "stored": 0}
    part = {"complying": list(res.get("complying") or []), "judged": 0, "failing": {}, "not_checked": 0, "facts": count}
    before = len(part["complying"])
    seen = {C.walls_key(c["plan"]) for c in part["complying"]}
    procs = getattr(pool, "procs", 1) or 1
    chunk = max(1, C.BATCH * procs)
    tried, built_err, stopped = 0, 0, None
    target = max(len(part["complying"]), min(C.ENOUGH, TOP_UP))
    ik = dict(C._inputs_key(files, zones, home), count={})
    cert = {}
    loc = {m["id"] for m in lst if m.get("local")}      # the local edits of the list (after its whole-band rows)
    tried_loc = 0
    # 1. the candidates already measured (by the run's feeder or an earlier run): judged from their stored facts, in the
    #    list's order, whatever the budget (reading facts costs milliseconds)
    built, known, rest = [], [], []
    for m in lst[:MAX_BUILT]:
        try:
            x = plan_of(p, brief, m)
        except Exception:   # noqa: BLE001  (a stretch that cannot be built is not judged)
            built_err += 1
            continue
        cert[x["id"]] = m["certainty"] if "width" not in m["pending"] else "width pending"
        has = C.stored_facts(p, brief, x["plan"], dict(ik, count={})) is not None or             C._read_facts(p, C.facts_key(brief, x["plan"], ik, furnished=False), furnished=False) is not None
        (known if has else rest).append(x)
    if known:
        C._judge(p, apt, brief, known, files, zones, home, pool, part, seen, target, progress or (lambda a, b: None), say,
                 f"{len(known)} stretched archive interiors, measured before")
        tried += len(known)
        tried_loc += sum(1 for x in known if x["id"] in loc)
    # 2. the others measured here, in batches, until the apartment has `TOP_UP` complying layouts (every apartment is
    #    to offer up to three). No budget holds this: the step runs only for an apartment with fewer, and the share of
    #    the run it was once given (10 % of the run so far) was less than one batch on a fast run, so lists stayed untried.
    k = 0
    while k < len(rest) and len(part["complying"]) < target:
        pls = rest[k:k + chunk]
        k += chunk
        C._judge(p, apt, brief, pls, files, zones, home, pool, part, seen, target, progress or (lambda a, b: None), say,
                 f"{len(pls)} stretched archive interiors built")
        tried += len(pls)
        tried_loc += sum(1 for x in pls if x["id"] in loc)
    new = part["complying"][before:]
    for c in new:
        c["fit"] = FIT
    res["complying"] = part["complying"]
    secs = time.time() - t0
    with _LOCK:
        clock["spent"] += secs
    by = {}
    for c in new:
        k_ = cert.get(c["id"], "?")
        by[k_] = by.get(k_, 0) + 1
    res["stretched"] = {"ran": True, "listed": len(lst), "certain": sum(1 for m in lst if m["certainty"] == "certain"),
                        "width_pending": sum(1 for m in lst if "width" in m["pending"]), "measured_before": len(known),
                        "built": tried, "build_errors": built_err, "judged": part["judged"],
                        "complying": len(new), "complying_by_class": by, "failed": part["judged"] - len(new),
                        "not_checked": part["not_checked"], "failing": part["failing"], "facts": count,
                        "seconds": round(secs, 2), "budget_s": round(max(allowed, 0.0), 2), "stopped": stopped,
                        "run_spent_s": round(clock["spent"], 2), "run_elapsed_s": round(time.time() - clock["t0"], 2),
                        "feeder": dict(clock.get("feeder") or {})}
    new_loc = sum(1 for c in new if c["id"] in loc)
    if loc:                                 # only a list with local edits says so: {listed, built, complying} of them
        res["stretched"]["local"] = {"listed": len(loc), "built": tried_loc, "complying": new_loc}
    say(f"{apt}: stretched: {len(lst)} listed, {tried} built and judged, {len(new)} comply ({round(secs, 2)} s"
        f"{', budget reached' if stopped else ''})"
        + (f"; of these by a local edit: {len(loc)} listed, {tried_loc} built, {new_loc} comply" if loc else ""))
    return res


# -------------------------------------------------------------------------------------------- Floor's count --

def _verdict(ms) -> str:
    """Floor's count of one target from its whole-band rows. A local edit is never counted (a full list read here may
    carry some): Floor's "is there any" asks for one match (stop 1) and never runs the second pass, and an apartment
    only a local edit could fill stays "none", as it was before the local edits existed."""
    ms = [m for m in ms if not m.get("local")]
    if any("width" not in m["pending"] and not any(x.startswith(("check:", "not checked yet:")) for x in m["pending"]) for m in ms):
        return "certain" if any(m["certainty"] == "certain" for m in ms) else "furniture pending"
    return "pending" if ms else "none"


def count(p, apartments: list, *, files=None, zones=None, home=None, own=None, compute: bool = True) -> dict:
    """Per apartment of one Floor option ([{storey, unit, type, brief}]): "certain" | "furniture pending" | "pending" |
    "none" | "not ready", and the counts {apartments, stretched, none, not_ready}. `compute` False: only what is kept
    (the background counter's), never computing."""
    files = C.files_of(p) if files is None else files
    zones = C.zones_of() if zones is None else zones
    with _LOCK:
        ix = _IX["ix"]
    if ix is None:
        ix = ensure_index(home, files, zones, wait=False)
    per = []
    if ix is None:
        per = ["not ready"] * len(apartments)
    else:
        lim = limits_of(p, files, zones, home=home, own=own)
        ixkey = _IX["key"]
        for a in apartments:
            tc = _si().target_ctx(a["brief"])
            if tc is None:
                per.append("none")
                continue
            ck = (lim["own_key"], ixkey, tc["sig"], a["brief"].get("apartment_type"))
            with _LOCK:
                v = _COUNTS.get(ck)
            if v is None and compute:
                ms, _w, _t = _match_one(ix, ixkey, lim, a["brief"], stop=1)
                v = _verdict(ms)
                with _LOCK:
                    _COUNTS[ck] = v
            per.append(v or "not ready")
    c = {"apartments": len(per), "stretched": sum(1 for v in per if v in ("certain", "furniture pending", "pending")),
         "none": per.count("none"), "not_ready": per.count("not ready")}
    return {"per": per, "counts": c}


def count_options(p, option_briefs: dict, *, files=None, zones=None, home=None, own=None, chunk: int = 8,
                  timeout: float | None = None, force: bool = False) -> dict:
    """IN116: Floor's stretched count for every option before Floor picks (`option_briefs`: `ranking.option_briefs`).
    Each distinct target (outline, type, side kinds) is checked once across all options ("is there any", stop 1),
    spread over the kept pool; nothing but the verdicts is kept. {ready, per {option index: {per [verdict per
    apartment], certain, pending, none, stretched}}, distinct, seconds}. `timeout`: answer "not ready" for the options
    whose targets are not done by then (Floor then ranks on the archive alone)."""
    t0 = time.time()
    if not C._KEPT.get("on") and not force:
        return {"ready": False, "why": "no kept pool (a server keeps one; tests do not)", "seconds": 0.0}
    files = C.files_of(p) if files is None else files
    zones = C.zones_of() if zones is None else zones
    ix = ensure_index(home, files, zones, wait=False)
    if ix is None:
        return {"ready": False, "why": "the stretch index is being built", "seconds": round(time.time() - t0, 3)}
    lim = limits_of(p, files, zones, home=home, own=own)
    ixkey = _IX["key"]
    SI = _si()
    # H369: the targets are told apart by the brief's key (`ranking.brief_key`, given with every option's apartment);
    # the pool works out each target's shape (`_wcounts`) and answers its count key, kept per brief key, so the server's
    # process no longer reads every brief's shape before it can count (3.6 to 4.1 s of 125 options, also when every
    # verdict was kept), which also slowed Floor's own scoring beside it
    sig_of, items, ids = {}, [], {}
    for i, b in option_briefs.items():
        for n, a in enumerate(b["apartments"]):
            br = a["brief"]
            bk = a.get("key")
            if bk is None:              # a brief without its key: its shape read here, as before
                bk = id(br)
                if bk in sig_of:
                    continue
                tc = SI.target_ctx(br)
                sig_of[bk] = None if tc is None else (lim["own_key"], ixkey, tc["sig"], br.get("apartment_type"))
                if sig_of[bk] is None or sig_of[bk] in _COUNTS:
                    continue
                key = ("ck", sig_of[bk])
            else:
                if bk in sig_of or ("bk", bk) in ids:
                    continue
                sk = (lim["own_key"], ixkey, bk)
                with _LOCK:
                    known = sk in _SIGS
                    ck = _SIGS.get(sk)
                if known and (ck is None or ck in _COUNTS):
                    sig_of[bk] = ck
                    continue
                key = ("bk", bk)
            if key in ids:
                continue
            ids[key] = len(items)
            items.append((len(items), br.get("apartment_type"), br, 1))
    t1 = time.time()
    rev = {v: k for k, v in ids.items()}

    def got(res):
        with _LOCK:
            for tid, sig, verdict in res:
                kind, k = rev[tid]
                ty = items[tid][1]
                ck = None if sig is None else (lim["own_key"], ixkey, sig, ty)
                if ck is not None:
                    _COUNTS[ck] = verdict
                if kind == "bk":
                    if len(_SIGS) > LISTS_KEPT:
                        _SIGS.clear()
                    _SIGS[(lim["own_key"], ixkey, k)] = ck
                    sig_of[k] = ck
    gd = str(SI.groups_dir(Path(_IX["path"])))
    plim = _plim(lim)
    if C._KEPT.get("on") and items:
        futs = _submit_targets(gd, plim, items, chunk, got, fn=_wcounts)
        from concurrent.futures import wait as _wait
        _wait(futs, timeout=timeout)
    elif items:
        got(_wcounts((gd, plim, items)))
    t2 = time.time()
    per = {}
    with _LOCK:
        for i, b in option_briefs.items():
            vs = []
            for a in b["apartments"]:
                bk = a.get("key") or id(a["brief"])
                if bk not in sig_of:
                    vs.append("not ready")
                    continue
                ck = sig_of[bk]
                vs.append("none" if ck is None else _COUNTS.get(ck, "not ready"))
            per[i] = {"per": vs, "certain": vs.count("certain"), "pending": vs.count("furniture pending") + vs.count("pending"),
                      "none": vs.count("none"), "not_ready": vs.count("not ready")}
            per[i]["stretched"] = per[i]["certain"] + per[i]["pending"]
        distinct = len({x for x in sig_of.values() if x is not None})
    ready = all(x["not_ready"] == 0 for x in per.values())
    return {"ready": ready, "per": per, "distinct": distinct,
            "computed": len(items), "seconds": {"dedupe": round(t1 - t0, 3), "count": round(t2 - t1, 3), "total": round(time.time() - t0, 3)}}


# --------------------------------------------------------------------- hooks for ranking.py and fill.py --

def apply_count(furn: dict, apts: list, got: dict | None, maybe: float = 0.5) -> dict:
    """IN116 for one option, used by `ranking.scores`: Floor's `furnishable` (the archive's answer) with the stretched
    count of `count_options` (`got`: its `per[index]`, None when not ready). An apartment the archive has nothing for
    ("none") but a stretched match ("certain" or pending) counts like a "maybe" (pending until judged at pick, IN117);
    such an apartment is no longer "impossible" (IN111). Without a count the archive's answer stands, and says so."""
    if not furn.get("available"):
        return furn
    if got is None:
        return dict(furn, stretched={"ready": False, "why": "the stretched count was not ready: ranked on the archive alone"})
    arch = {(x["storey"], x["unit"]): x["verdict"] for x in furn.get("not_yes") or []}
    rescued = []
    for a, sv in zip(apts, got["per"]):
        if arch.get((a["storey"], a["unit"]), "yes") in ("none", "unreadable") and sv in ("certain", "furniture pending", "pending"):
            rescued.append((a["storey"], a["unit"]))
    n = furn.get("apartments") or 0
    share = (furn["yes"] + maybe * (furn["maybe"] + len(rescued))) / n if n else 0.0
    out = dict(furn, share=round(share, 4), stretched={"ready": True, "certain": got["certain"], "pending": got["pending"],
                                                      "none": got["none"], "rescued": len(rescued), "share_archive": furn.get("share")})
    imp = furn.get("impossible")
    if isinstance(imp, dict) and imp.get("apartments"):
        keep = [x for x in imp["apartments"] if (x.get("storey"), x.get("unit")) not in set(rescued)]
        out["impossible"] = dict(imp, apartments=keep, count=len(keep))
    return out
