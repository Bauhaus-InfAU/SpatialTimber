"""The candidates of the fill (T022, H225; docs/integration/PLAN_steps-3-4.md Task 4; decisions IN42, IN56): every
stored interior of the archive and of the project drawn for the same shape as one apartment (its outline, side kinds
and entrance wall: the reuse search's tier `fit == "shape"`, H231), placed on it, judged under the project's files, and
given in the form the structure engine reads (world cells and room types).

    for_apartment(p, sid, apt, *, files, zones) -> {apartment, unit, storey, fitting, complying, failing, not_checked}

- The placements come from `stc.floorplan.reuse.placements` with the condition `fit: shape` (`FIT`; every design with
  the brief's outline key whose own shape has the brief's side kinds and entrance wall under the symmetry it is placed
  in, every allowed symmetry, byte-equal placements once, in the order the reuse search judges them). The wider tier
  (the same outline, other side kinds or another entrance wall) is not searched (H231, 2026-11-24: on their trial
  13 valid plans of 1,058 placements, against 85 of 353 in the shape tier) for an apartment with `ENOUGH_SHAPE` or more
  complying candidates; one with fewer also gets the outline tier's placements (H255, 2026-11-26: `widen`, at most
  `OUTLINE_MAX` judged in full on the apartment, no own-shape shortcut, marked `fit: outline`). One fill reads the
  archive once (`memo`).
- Each placed plan is judged as placed: `tools.facts_of(brief, plan, files, zones)` measures it once, `tools.judge(facts,
  files)` gives the verdict; only `outcome == "complies"` counts. Full facts are asked for and kept through one pair of
  functions, `stored_facts` (before measuring) and `store_facts` (after a full measurement), with the placed plan exactly
  as `reuse.placements` gives it (H231). Since H239 they ask the one store of facts (H235, `compliance.lookup_facts` and
  `compliance.store_facts` in `store_path()`, `<home>/archive/facts.sqlite`, filled ahead by `stc archive facts build
  --placements`); full facts kept by a run before H239 in `<project>/scratch/facts/<sha256>.json` are still read when the
  store has none. The verdict is judged again on every call (a few milliseconds), so a change of the project's files
  never reads a stale verdict. Missing facts are measured by at most `PROCS` processes.
- Way (a) (H239): before placing, the archive's interiors are judged on their own shape under the project's files from
  the store (`own_shape`, once per project and files, kept in `<project>/scratch/own_shape/`); an archive interior that
  does not comply there is not searched (`own_filter`), one without own facts in the store is searched as before, the
  project's own designs are never filtered. Without a store, or without own facts of the archive in it, nothing is left
  out and the run log says so.
- The plan rules first (H230): a plan is measured without the furniture program and judged; only a plan the plan rules
  do not reject (`valid` not False) is measured again with it, and its full facts are exactly today's. A rejected plan's
  facts say `furnished: False` and are kept under their own key (`facts_key(furnished=False)`); they serve again only
  while the project's files still reject the plan, else it is measured in full. Such facts are read only by the plan
  rules (`compliance.Judge.plan_rules`): the plan counts as failing with its failed lines and "not valid"; the lines
  that read the furniture (`compliance.FURNITURE_LINES`) are not claimed for it, since the furniture was not measured.
- Complying candidates with the same walls (the interior wall and door sides, `interior_sides`) count once. Judging
  stops when `ENOUGH` of them are found, in the placements' order (the engine needs a choice, not every plan); the
  placements after the stop are not judged (`not_checked`, besides those the judge could not check).
- Apartments with the same brief apart from their place in the building (`group_key`: across storeys and mirror images)
  are judged once (`groups_of`, `share`).
- World cells: the brief's `extra.canonical_frame {sx, sy, ox, oy}` maps cell (i, j) to its centre (sx((i+.5)G+ox),
  sy((j+.5)G+oy)), G the grid step; a cell is given as `[x, y, room index]` with x, y its world lower-left corner (the
  centre less G/2), `types[room index]` the room's type.
- Walls: every candidate also carries `walls`, its interior wall sides `[x1, y1, x2, y2]` in world metres (one grid
  side each, a door counted as wall, the outline's sides left out; `world_walls`), so the engine never derives the walls
  of a format-2 plan (room lines, free-standing walls) from room borders. A placement of a format-2 design whose placed
  plan lost its `open` and `walls` (`reuse.place_on` today) is not handed over: counted under `not_checked`, the reason
  in the log.

Nothing here writes outside `<project>/scratch/` but the store of facts (`store_path()`).
"""
from __future__ import annotations

import atexit
import hashlib
import json
import os
import sys
import threading
import time
from pathlib import Path

from stc.floorplan import own_shape as OW
from stc.floorplan.own_shape import (FIT, OWN_DIR, OWN_ERROR, OWN_FORMAT, OWN_JUDGED, OWN_KEEP,  # noqa: F401  (moved to stc)
                                     OWN_NO_FACTS, OWN_NO_STORE, _OWN_LOCK, _own_fail, _own_judge, _own_rows, archive_state)
from . import formats as FM
from . import jobs as J
from . import texts as T

ENOUGH = 12                 # complying candidates with distinct walls after which an apartment's judging stops
BATCH = 2                   # plans measured per process in one go
PROCS_ENV = "STC_FILL_PROCS"    # the processes that measure facts, set by hand (an integer, at least 1)
PROCS_CAP = 8               # at most this many by default (the laptop is shared with other sessions)


def procs_default() -> int:
    """The processes that measure facts at most (H230): `STC_FILL_PROCS` when set to an integer >= 1, else half the
    machine's logical processors, at least 1 and at most `PROCS_CAP`."""
    v = os.environ.get(PROCS_ENV, "").strip()
    if v:
        try:
            return max(1, int(v))
        except ValueError:
            pass
    return max(1, min(PROCS_CAP, (os.cpu_count() or 2) // 2))


PROCS = procs_default()
INLINE_BELOW = 3            # fewer plans to measure than this: measured in this process (no process start)
FACTS_DIR = ("scratch", "facts")
FACTS_FILE_FORMAT = "stc-studio-fill-facts@1"


class CandidatesError(ValueError):
    pass


def _pj():
    return J._pj()


def _tl():
    from stc.floorplan import tools as TL
    return TL


def files_of(p) -> dict:
    """The project's four brief files as the tools read them ({file: [lines]}), every criteria line with an approved
    project check carrying it (`criteria_checks.annotate`, IN108: the judge of stored facts then asks the check)."""
    from stc.floorplan import designfiles as DF
    from . import criteria_checks as CC
    return CC.annotate(p, DF.load(J._brief().brief_dir(p)))


def zones_of() -> dict:
    """The zone list in force for the project (the master's, as the reuse search takes it)."""
    from stc.floorplan import zones as Z
    return Z.load()


# ------------------------------------------------------------------------------------------------ units --

def units_of(p, sid: str) -> dict:
    """{apartment: {"unit": her unit id, "storey": index of its floor among the subdivision's floors sorted by floor,
    "floor": floor}} of subdivision `sid`."""
    sub = _pj().subdivision(p, sid)
    floors = sorted({int(f["floor"]) for f in sub.get("floors") or [] if isinstance(f, dict) and "floor" in f})
    out = {}
    for a in sub.get("apartments") or []:
        fl = int(a.get("floor", 0))
        out[a["id"]] = {"unit": a.get("unitId"), "storey": floors.index(fl) if fl in floors else None, "floor": fl}
    return out


# ------------------------------------------------------------------------------------------------ cells --

def frame_of(brief: dict) -> dict | None:
    v = (((brief or {}).get("extra") or {}).get("canonical_frame") or {}).get("value")
    if not isinstance(v, dict) or any(not isinstance(v.get(k), (int, float)) for k in ("sx", "sy", "ox", "oy")):
        return None
    return {k: float(v[k]) for k in ("sx", "sy", "ox", "oy")}


def world_cells(brief: dict, plan: dict) -> tuple[list[list], list[str]]:
    """(cells, types) of a plan placed on `brief`: cells `[x, y, room index]` (x, y the world lower-left corner of the
    cell, metres, rounded to 0.1 mm), in the order of the plan's rows from the bottom and then x; `types[k]` the type of
    the k-th room in the order of the plan's legend. Raises CandidatesError without a canonical frame."""
    fr = frame_of(brief)
    if fr is None:
        raise CandidatesError(f"the brief {brief.get('id')} does not say where the outline sits in the building (extra.canonical_frame)")
    G = float(brief.get("grid_m") or 0.625)
    grid = [str(r) for r in plan.get("grid") or []]
    legend = plan.get("legend") or {}
    H = len(grid)
    chars = []
    for row in grid:
        for ch in row:
            if ch not in ("#", ".") and ch not in chars:
                chars.append(ch)
    order = [c for c in legend if c in chars] + sorted(c for c in chars if c not in legend)
    index = {c: k for k, c in enumerate(order)}
    types = [legend.get(c, "?") for c in order]
    cells = []
    for j in range(H):
        row = grid[H - 1 - j]
        for i, ch in enumerate(row):
            if ch in index:
                cx = fr["sx"] * ((i + 0.5) * G + fr["ox"])
                cy = fr["sy"] * ((j + 0.5) * G + fr["oy"])
                cells.append([round(cx - G / 2, 4) + 0.0, round(cy - G / 2, 4) + 0.0, index[ch]])
    return cells, types


def interior_sides(plan: dict) -> list:
    """The interior wall sides of a plan in its own grid: every side of `plan2.boundary` of the lifted plan whose state
    is wall or door and that has a cell of the apartment on both sides (the outline's sides left out), in side order.
    A format-2 plan's room lines (`open`) are not walls, its free-standing walls (`walls`) are; an Open kitchen's border
    to its Living room or Studio is a room line (the lift)."""
    from stc import plan2 as P2
    m = P2.read(P2.lift(plan))
    out = []
    for x in P2.boundary(m):
        if x["state"] in ("wall", "door") and "#" not in x["rooms"]:
            out.append(P2.key_side(x["side"]))
    return out


def world_walls(brief: dict, plan: dict) -> list[list]:
    """The interior wall sides of a plan placed on `brief` in world metres, `[x1, y1, x2, y2]` each, exactly one grid
    side: the common edge of the world squares of its two cells (the squares of `world_cells`), so the walls and the
    cells always agree. Raises CandidatesError without a canonical frame."""
    from stc import plan2 as P2
    fr = frame_of(brief)
    if fr is None:
        raise CandidatesError(f"the brief {brief.get('id')} does not say where the outline sits in the building (extra.canonical_frame)")
    G = float(brief.get("grid_m") or 0.625)

    def square(c):
        i, j = c
        cx = fr["sx"] * ((i + 0.5) * G + fr["ox"])
        cy = fr["sy"] * ((j + 0.5) * G + fr["oy"])
        return round(cx - G / 2, 4), round(cy - G / 2, 4)
    out = []
    for s in interior_sides(plan):
        a, b = P2.cells_of(s)
        (ax, ay), (bx, by) = square(a), square(b)
        if abs(ay - by) < 1e-6:          # side by side in x: the vertical edge between them
            x = round(max(ax, bx), 4)
            seg = [x, ay, x, round(ay + G, 4)]
        else:                            # one above the other: the horizontal edge
            y = round(max(ay, by), 4)
            seg = [ax, y, round(ax + G, 4), y]
        out.append([v + 0.0 for v in seg])
    return sorted(out)


def walls_key(plan: dict) -> str:
    """The plan's interior walls (`interior_sides`, the sides sent to the engine) as a sha256: two plans with the same
    key have the same walls."""
    sides = sorted(f"{k}:{a}:{b}" for k, a, b in interior_sides(plan))
    return hashlib.sha256(json.dumps(sides).encode("utf-8")).hexdigest()


def drops_walls(x: dict) -> bool:
    """Whether a placement came from a format-2 design (room lines `open` or free-standing walls `walls`) whose placed
    plan lost them (`reuse.place_on` returns legend, grid and doors only, fixed by the T021 session): its walls would be
    wrong, so it is not handed to the engine."""
    return x.get("plan_format") == 2 and not (x["plan"].get("open") or x["plan"].get("walls"))


# ------------------------------------------------------------------------------------------------ facts --

def _plain(plan: dict) -> dict:
    """What of a plan the tools measure (its rooms, doors and lists), for the cache key."""
    return {k: plan[k] for k in ("legend", "grid", "doors", "open", "walls") if k in plan}


def _inputs_key(files, zones, home=None) -> dict:
    """{stamp, fset, zkey}: the tools' stamp id, the furniture set in use and the key of the zone list in force; besides
    them (read by `stored_facts` and `store_facts`, not by `facts_key`) the files and the zone list themselves and the
    one store of facts `cache` (`store_path(home)`). Since 2026-12-13 `stc.floorplan.own_shape._inputs_key` with this
    store."""
    return OW._inputs_key(files, zones, home, store=store_path(home))


def store_path(home=None) -> Path:
    """The one store of facts (H235, H239): `compliance.default_cache` of the archive's home the fill searches
    (`<home>/archive/facts.sqlite`; `archive_add.archive_home()` when `home` is not given). A test home has its own."""
    from stc.floorplan import compliance as CO
    from . import archive_add as AA
    return CO.default_cache(AA.archive_home() if home is None else home)


def facts_key(brief: dict, plan: dict, ik: dict, furnished: bool = True) -> str:
    """The key of a placed plan's facts in the project's own `scratch/facts/`; `furnished=False`: the key of its facts
    measured without the furniture program (H230: the plan rules first), never the key of full facts."""
    obj = {"plan": _plain(plan), "brief": brief, "stamp": ik["stamp"], "fset": ik["fset"], "zones": ik["zkey"]}
    if not furnished:
        obj["furnished"] = False
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()


def _count(ik: dict, what: str) -> None:
    c = ik.get("count")
    if isinstance(c, dict):
        c[what] = c.get(what, 0) + 1


def stored_facts(p, brief: dict, plan: dict, ik: dict) -> dict | None:
    """The full facts stored for the placed plan `plan` (as `reuse.placements` gives it, unchanged) under the apartment's
    `brief` and the inputs `ik` (`_inputs_key`), or None (H231, the reading half of the seam; H239): the one store of
    facts first (`compliance.lookup_facts` in `ik["cache"]`, safe from the threads of several fills since the T021 session's H238; not opened while its file does not exist, so a read never
    makes a store), then the project's own `scratch/facts/` under `facts_key` (full facts of a run before H239). Counted
    in `ik["count"]` when it is given: `store`, `project`, `miss`."""
    from stc.floorplan import compliance as CO
    cache = ik.get("cache")
    if cache is not None and Path(cache).is_file():
        f = CO.lookup_facts(brief, plan, ik.get("files"), ik.get("zones"), furniture_set=ik["fset"], cache=cache)
        if f is not None:
            _count(ik, "store")
            return f
    f = _read_facts(p, facts_key(brief, plan, ik))
    _count(ik, "project" if f is not None else "miss")
    return f


def store_facts(p, brief: dict, plan: dict, ik: dict, facts: dict) -> None:
    """Keep the full facts of a placed plan measured on a miss of `stored_facts` (the writing half of the seam, same
    arguments) in the one store of facts (`compliance.store_facts` in `ik["cache"]`, made when missing; H239). Facts
    measured without the furniture program are refused (ValueError) and never reach the store: they are kept by
    `_write_facts` under their own key in the project only."""
    from stc.floorplan import compliance as CO
    if not is_furnished(facts):
        raise ValueError("facts measured without the furniture program are never stored as full facts")
    cache = ik.get("cache")
    if cache is None:
        raise ValueError("no store of facts given (ik['cache'], see `_inputs_key`)")
    CO.store_facts(brief, plan, facts, cache=cache)
    _count(ik, "stored")


def facts_dir(p) -> Path:
    return Path(p).joinpath(*FACTS_DIR)


def is_furnished(facts: dict | None) -> bool:
    """Whether facts were measured with the furniture program (full facts): facts measured without it say
    `furnished: False` (`compliance.facts_of(furnish=False)`)."""
    return isinstance(facts, dict) and facts.get("furnished") is not False


def home_facts_dir(home=None) -> Path:
    """Where facts measured without the furniture program are kept for every project of a home (H255; the store refuses
    them): `<home>/scratch/facts/`, beside `own_dir(home)`, so an equal apartment of another project (a copy, a new
    project with the master's files) finds them as the project that measured them does."""
    return store_path(home).parents[1].joinpath(*FACTS_DIR)


def _read_facts(p, key: str, furnished: bool = True, d: Path | None = None) -> dict | None:
    """The facts kept under `key` in the project (or in the folder `d`), or None; facts of the other kind than
    `furnished` asks for are never returned."""
    f = (facts_dir(p) if d is None else Path(d)) / f"{key}.json"
    try:
        doc = json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    facts = doc.get("facts") if isinstance(doc, dict) and FM.same(doc.get("format"), FACTS_FILE_FORMAT) else None
    return facts if isinstance(facts, dict) and is_furnished(facts) == furnished else None


def _write_facts(p, key: str, facts: dict, d: Path | None = None) -> None:
    d = facts_dir(p) if d is None else Path(d)
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / f"{key}.json.{os.getpid()}.tmp"
    tmp.write_text(json.dumps({"format": FACTS_FILE_FORMAT, "key": key, "facts": facts}, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, d / f"{key}.json")


_W: dict = {}


def _winit(fset, sys_path):
    for x in reversed(sys_path):
        if x not in sys.path:
            sys.path.insert(0, x)
    from stc.evals.measures import furnsets as FS
    FS.set_process(fset)
    _W["fset"] = fset


def _wcall(item):
    """One job in a pool process or inline (H250): `item` is (furniture set, fn, job); the job runs under the fill's
    furniture set (`furnsets.use`, a context taken back afterwards, and `_W["fset"]`, which `_wfacts` measures with),
    so a process that served another set before, or that was started under another, never carries it into a result."""
    fset, fn, job = item
    from stc.evals.measures import furnsets as FS
    had, saved = "fset" in _W, _W.get("fset")
    _W["fset"] = fset
    try:
        with FS.use(fset):
            return fn(job)
    finally:
        if had:
            _W["fset"] = saved
        else:
            _W.pop("fset", None)


def _judge_of(files):
    """The judge of `files` (`compliance.Judge`), kept per process for the last files seen (one fill: one set of files)
    and the master zone list as it is on disk (its path, size and time: the judge reads the zone list in force). The
    same files object as on the last call (a run reads its files once and never changes them) is not hashed again."""
    from stc.floorplan import compliance as CO
    from stc.floorplan import zones as Z
    zp = Z.master_path()
    try:
        st = zp.stat()
        zs = [str(zp), st.st_size, st.st_mtime_ns]
    except OSError:
        zs = [str(zp), None, None]
    if _W.get("judge_files") is files and _W.get("judge_zones") == zs:
        return _W["judge"]
    k = hashlib.sha256(json.dumps([files, zs], sort_keys=True, default=str).encode("utf-8")).hexdigest()
    if _W.get("judge_key") != k:
        _W["judge"], _W["judge_key"] = CO.Judge(files), k
    _W["judge_files"], _W["judge_zones"] = files, zs
    return _W["judge"]


def plan_verdict(facts: dict, files) -> dict | None:
    """The verdict of the plan rules alone under `files` (`compliance.Judge.plan_rules`: valid, the failed lines that
    read no furniture, outcome rejected, accepted or unreadable), or None when it cannot be told without the furniture."""
    return _judge_of(files).plan_rules(facts)


def rejected_by_plan_rules(facts: dict, files) -> bool:
    """Whether the plan rules of `files` reject the plan of `facts` (`plan_verdict` says `rejected`). The plan rules
    read no furniture (`compliance.FURNITURE_RULES`, checked against the rule set in force by `Judge.split`; H230: on the
    1,411 plans of the trial project `valid` and every other failed line are the same with and without the furniture)."""
    v = plan_verdict(facts, files)
    return v is not None and v.get("outcome") == "rejected"


def _wfacts(job):
    """In a pool process (or inline): (facts, None) or (None, the error in words). The plan is measured without the
    furniture program first and judged; a plan the plan rules reject keeps these facts (`furnished: False`), any other
    is measured in full (today's facts, the furniture program run once)."""
    brief, plan, files, zones = job
    try:
        from stc.floorplan import tools as TL
        bare = TL.facts_of(brief, plan, files, zones, furniture_set=_W.get("fset"), furnish=False)
        if rejected_by_plan_rules(bare, files):
            return bare, None
        return TL.facts_of(brief, plan, files, zones, furniture_set=_W.get("fset")), None
    except Exception as e:   # noqa: BLE001  (one plan that cannot be measured is not checked; the others go on)
        return None, f"{type(e).__name__}: {e}"[:300]


class Pool:
    """At most `procs` processes (spawned once, used for every apartment of a fill run), or this process when `procs`
    is 1. `imap(fn, jobs)` yields the results in the order of `jobs`; `close()` ends the processes."""

    def __init__(self, procs: int | None = None):
        self.procs = max(1, int(PROCS if procs is None else procs))
        self._pool = None

    def imap(self, fn, jobs: list):
        if not jobs:
            return iter(())
        fset = _tl().furniture_set_in_use()          # the fill's set, carried by every job (H250)
        items = [(fset, fn, j) for j in jobs]
        if self.procs <= 1 or len(jobs) < INLINE_BELOW:
            return (_wcall(x) for x in items)
        return self._imap(items)

    def _imap(self, items: list):
        if self._pool is None:
            import multiprocessing as mp
            self._pool = mp.get_context("spawn").Pool(self.procs, initializer=_winit,
                                                      initargs=(_tl().furniture_set_in_use(), list(sys.path)))
        return self._pool.imap(_wcall, items, chunksize=1)

    def close(self) -> None:
        if self._pool is not None:
            self._pool.terminate()
            self._pool.join()
            self._pool = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


# --------------------------------------------------------------------------------- the server's pool (H250) --
# A server keeps one pool for the measuring of all its fills (`keep_pool`, turned on by `fill.warm_up` at the server's
# start; never in the tests): collecting (`_wfacts`) and placing (`fill._wmeasure`) share it. It is started at the start
# and each of its processes measures one plan on its way up (`_wkinit`: a start plan of a released shape under the
# master files; the answer and the picture are thrown away, nothing is stored), so the first plan of a fill does not pay
# for the imports, the vendor code and the first Furnisher call. Every job carries the fill's furniture set (`_wcall`);
# the files and zones travel in the job. A process that died breaks the pool: it is started anew and the jobs not yet
# answered are sent again (once). The server's end ends its processes.

KEPT_PROCS_ENV = "STC_FILL_KEPT_PROCS"      # the processes the server keeps (default `PROCS`)
_KEPT: dict = {"on": False, "executor": None, "procs": None, "warm": None, "started": None}
_KEPT_LOCK = threading.RLock()


def _wkinit(sys_path, warm):
    """A kept pool process on its way up: the paths of the server, then one throw-away measure (`warm`: furniture set,
    brief, plan, files, zones; None: none). A failing warm measure is ignored (the first job then pays as before)."""
    for x in reversed(sys_path):
        if x not in sys.path:
            sys.path.insert(0, x)
    _watch_parent()
    if not warm:
        return
    try:
        import tempfile
        from stc.evals.measures import furnsets as FS
        from . import edits as ED
        fset, brief, plan, files, zones = warm
        d = Path(tempfile.mkdtemp(prefix="stc-pool-warm-"))
        try:
            with FS.use(fset):
                ED.measure(brief, plan, files, zones, d / "warm.png", "warm")
        finally:
            for x in d.iterdir():
                x.unlink(missing_ok=True)
            d.rmdir()
    except Exception:   # noqa: BLE001
        pass


def _watch_parent() -> None:
    """In a kept pool process: end this process when the server ends, also when it is killed and cleans nothing up
    (a pool process waiting for work would otherwise stay)."""
    import multiprocessing as mp
    parent = mp.parent_process()
    if parent is None:
        return

    def watch():
        parent.join()
        os._exit(0)
    threading.Thread(target=watch, name="watch the server", daemon=True).start()


def _noop(_x=None):
    return os.getpid()


def kept_procs() -> int:
    v = os.environ.get(KEPT_PROCS_ENV, "").strip()
    try:
        return max(1, int(v)) if v else PROCS
    except ValueError:
        return PROCS


def keep_pool(on: bool = True, procs: int | None = None, warm=None) -> None:
    """Turn the server's pool on (it starts with the first job, or at once with `start_pool`) or off (its processes
    end). `procs`: its size (default `kept_procs()`); `warm`: the throw-away measure of each process (`_wkinit`)."""
    with _KEPT_LOCK:
        if on:
            _KEPT.update(on=True, procs=procs or _KEPT.get("procs") or kept_procs(),
                         warm=warm if warm is not None else _KEPT.get("warm"))
            return
        _KEPT["on"] = False
        _end_executor(_KEPT["executor"])
        _KEPT.update(executor=None, warm=None, procs=None, started=None)


END_WAIT_S = 10.0      # how long `_end_executor` waits for its killed processes to be gone


def _end_executor(ex) -> None:
    """Kill the executor's own processes and return once they are gone (at most `END_WAIT_S`).

    H336: on Windows `Process.kill()` sets the exit code at once (multiprocessing's `Popen.terminate`), so a `join`
    after it returns without waiting, while `TerminateProcess` only starts the ending; on a loaded machine the process
    still ran when `keep_pool(False)` had returned (C20). The wait is on the processes' sentinels (their handles)."""
    if ex is None:
        return
    from multiprocessing.connection import wait as wait_ready
    procs = list((getattr(ex, "_processes", None) or {}).values())
    sentinels = []
    for p in procs:
        try:
            sentinels.append(p.sentinel)
        except Exception:   # noqa: BLE001  (a process object already closed)
            pass
    try:
        ex.shutdown(wait=False, cancel_futures=True)
    except Exception:   # noqa: BLE001
        pass
    for p in procs:                     # only this pool's own processes
        try:
            p.kill()
        except Exception:   # noqa: BLE001
            pass
    deadline = time.monotonic() + END_WAIT_S
    while sentinels and time.monotonic() < deadline:
        try:
            ready = wait_ready(sentinels, timeout=max(0.0, deadline - time.monotonic()))
        except OSError:
            break
        sentinels = [s for s in sentinels if s not in ready]
    for p in procs:
        try:
            p.join(0)
        except Exception:   # noqa: BLE001
            pass


def _executor(broken=None):
    """The server's executor (made on first use; made anew when `broken` is the one in use, or it is broken)."""
    from concurrent.futures import ProcessPoolExecutor
    import multiprocessing as mp
    with _KEPT_LOCK:
        ex = _KEPT["executor"]
        if ex is not None and (ex is broken or getattr(ex, "_broken", False)):
            _end_executor(ex)
            ex = None
        if ex is None:
            ex = ProcessPoolExecutor(max_workers=_KEPT["procs"] or kept_procs(), mp_context=mp.get_context("spawn"),
                                     initializer=_wkinit, initargs=(list(sys.path), _KEPT.get("warm")))
            _KEPT["executor"] = ex
        return ex


def start_pool() -> None:
    """Start every process of the server's pool now (each warms itself, `_wkinit`); returns at once."""
    if not _KEPT["on"]:
        return
    ex = _executor()
    n = _KEPT["procs"] or kept_procs()
    _KEPT["started"] = [ex.submit(_noop) for _ in range(n)]    # no process is idle yet: each submit starts one


def _kept_imap(items: list):
    from concurrent.futures.process import BrokenProcessPool
    i, tries = 0, 0
    while i < len(items):
        ex = _executor()
        futs = []
        try:
            futs = [ex.submit(_wcall, x) for x in items[i:]]
            for fu in futs:
                yield fu.result()
                i += 1
        except BrokenProcessPool:
            tries += 1
            _executor(broken=ex)
            if tries > 1:
                raise
        finally:
            for fu in futs:
                fu.cancel()


class KeptPool(Pool):
    """The server's pool as a fill sees it (`fill_pool`): `imap` as `Pool.imap`, `close` leaves the processes."""

    def __init__(self):
        super().__init__(_KEPT["procs"] or kept_procs())

    def _imap(self, items: list):
        return _kept_imap(items)

    def close(self) -> None:
        pass


def fill_pool() -> Pool:
    """The pool of one fill: the server's (`KeptPool`) when it keeps one, else a pool of its own as before."""
    return KeptPool() if _KEPT["on"] else Pool()


def warm_sample(home) -> tuple | None:
    """The throw-away measure of a pool process on its way up, or None: the pool's processes start without one. It took
    the start plan of the first record of a release of the archive, and the archive holds no release since the frozen
    releases were removed (IN71), so it is None for every home (rebuild R5: no release is read any more).

    The modules it used are still imported here, in the warm-up thread at the server's start, as before: R5's walk showed
    that without them the page's first burst of calls pays for these imports, the server answers slowly and refuses some
    connections, and the project opens with its steps shown as not made."""
    try:
        from stc.evals.status import Archive  # noqa: F401
        from stc.floorplan import brief as B  # noqa: F401
        from stc.floorplan import designfiles as DF  # noqa: F401
        from . import edits as ED  # noqa: F401
    except Exception:   # noqa: BLE001
        return None
    return None


def _end_kept_pool() -> None:
    keep_pool(False)


atexit.register(_end_kept_pool)


# ------------------------------------------------------------------------------------------- the answer --

CHECK_WORDS = {"not valid": "the plan is not valid (a design rule of the brief fails)",
               "target not met": "the plan misses the target of the brief",
               "unreadable": "the checker could not read the plan",
               "does not comply": "the plan does not comply for another reason"}


def _failing_keys(v: dict) -> list[str]:
    """The reasons a judged plan does not comply, each once: each criteria line not met (its id), else "not valid" or
    "target not met", "unreadable" for a plan the checker could not read."""
    if v.get("outcome") == "unreadable":
        return ["unreadable"]
    out = []
    for x in v.get("failed") or []:
        i = str(x.get("id"))
        if i not in out:
            out.append(i)
    if v.get("valid") is False:
        out.append("not valid")
    elif v.get("target") is False:
        out.append("target not met")
    return out or ["does not comply"]


def titles_of(files) -> dict:
    """{line id: its title} of every line of the project's four files (the bold title, else the start of its sentence)."""
    from stc.floorplan import designfiles as DF
    out = {}
    for name in DF.FILES:
        for x in (files or {}).get(name) or []:
            if isinstance(x, dict) and x.get("id") and x["id"] not in out:
                out[x["id"]] = (x.get("title") or DF.title_of(x.get("text") or "")).strip()
    return out


def failing_list(counts: dict, titles: dict) -> list[dict]:
    """[{id, title, count}] of {id: count}, most frequent first (then by id); the title from the brief, or the plain
    sentence of `CHECK_WORDS` for a check that is no line of the brief."""
    out = [T.beside({"id": k, "title": _title_coded(k, titles), "count": n}, "title") for k, n in counts.items()]
    return sorted(out, key=lambda x: (-x["count"], x["id"]))


_CHECK_CODES = {"not valid": "check.fails.not_valid", "target not met": "check.fails.target", "unreadable": "check.fails.unreadable",
                "does not comply": "check.fails.other"}


def _title_coded(k: str, titles: dict) -> str:
    """The title of a failing check with its code (`texts`): a criteria line by its id (`problem.line`, when the
    project's title is the master's), a check that is no line by its sentence of `CHECK_WORDS`."""
    if titles.get(k):
        return T.matched_line(titles[k], k)
    if k in CHECK_WORDS:
        return T.coded(CHECK_WORDS[k], _CHECK_CODES[k])
    return k


def judge_facts(facts: dict, files) -> dict:
    """The verdict of a placed plan's facts under the project's files: `compliance.Judge(files).judge`, the judge that
    `tools.judge` makes anew on every call, kept here for the files of the run (`_judge_of`, H230: a fill judges up to
    some 1,500 plans under one set of files)."""
    return _judge_of(files).judge(facts)


PLACEMENTS_DIR = ("scratch", "placements")
PLACEMENTS_FORMAT = "stc-studio-fill-placements@1"


DESIGN_FILES = ("plan", "brief", "measures", "check", "picture")    # the fields of a project design that name a file


def _file_sha(f) -> str | None:
    try:
        return hashlib.sha256(Path(f).read_bytes()).hexdigest() if isinstance(f, str) else None
    except OSError:
        return None


def placements_key(brief: dict, project_designs: list, state: str, skip=None, fit: str = FIT) -> str:
    """The key of a placement list: the brief, the project's designs by content (every field of an entry, the files it
    names by the sha256 of their bytes instead of their paths, `DESIGN_FILES`, H231: a copied or moved project finds its
    lists again), the archive's state, the tier searched (`FIT`) and the reuse code (sha256 of `floorplan/reuse.py`);
    with a filter (H239: `skip`, the designs not placed, `own_skip`) its sorted names too, so a list made under one filter
    is never read under another. Without a filter the key is the one of before. `fit` (H255): the tier searched, `FIT`
    or `WIDE`; the shape tier's key is the one of before."""
    from stc.floorplan import reuse as RU
    pds = []
    for e in project_designs or []:
        e = dict(e)
        for k in DESIGN_FILES:
            if k in e:
                e[k] = e[k] if isinstance(e[k], dict) else _file_sha(e[k])
        pds.append(e)
    code = hashlib.sha256(Path(RU.__file__).read_bytes()).hexdigest()
    obj = {"brief": brief, "designs": pds, "archive": state, "fit": fit, "code": code}
    if skip is not None:
        obj["skip"] = sorted(skip)
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str).encode("utf-8")).hexdigest()


_MEMO_LOCK = threading.Lock()
_MEMO: dict = {"key": None, "memo": None}
_WAIT_LOCK = threading.Lock()
_WAITING: dict = {"n": 0}       # the fills waiting for `_MEMO_LOCK` (H250)


def memo_wanted() -> bool:
    """Whether a fill waits for the memo's lock now (H250: the warm-up then stops and lets it in)."""
    return _WAITING["n"] > 0


class archive_memo:
    """`with archive_memo(home, state) as memo:` the `reuse` memo of the archive (H231's seam `memo` of
    `reuse.placements`) kept in this process for every fill of every project of one home (H239 follow-up): keyed by the
    home and `state` (`archive_state(home)`: an import or any change of the archive's tables gives a new one), one home
    kept at a time. Held under one lock for the finding step of a fill, since every fill runs in a thread of its own and
    the memo's archive view keeps shard caches that are not safe across threads."""

    def __init__(self, home, state: str):
        self.key = (os.path.normcase(str(Path(home).resolve())), state)

    def __enter__(self) -> dict:
        if not _MEMO_LOCK.acquire(blocking=False):
            with _WAIT_LOCK:
                _WAITING["n"] += 1          # H250: a warm-up holding the lock sees it and stops early
            try:
                _MEMO_LOCK.acquire()
            finally:
                with _WAIT_LOCK:
                    _WAITING["n"] -= 1
        if _MEMO["key"] != self.key:
            _MEMO["key"], _MEMO["memo"] = self.key, {}
        return _MEMO["memo"]

    def __exit__(self, *exc):
        _MEMO_LOCK.release()


def fill_memo(home, memo: dict, stop=None) -> dict:
    """Read into `memo` (an `archive_memo`'s dict) what the finding step of a fill reads of the archive whatever the
    apartment (H250): the archive's tables (`reuse._archive_read`), the outline key of every shape the occurrences and
    placements name (`drawings_with_key`'s memo), and for every drawing its own placement (`reuse._own_placement`, as
    `reuse._archive_designs` takes it) with that placement's measure records of every family and its shape's record,
    read in key order so each shard file is read once. Only what `reuse` reads anyway is read, through the same memo,
    so a fill after it gives the same placements; it reads nothing a fill would not. `stop()` true: it stops after the
    record in hand (what is read stays, complete record by record; the fill reads the rest as before).
    {seconds, drawings, placements, stopped}."""
    from stc.archive import studio as ST
    from stc.floorplan import reuse as RU
    t0 = time.time()
    m = RU._archive_read(home, memo)
    a = m["a"]
    ST.drawings_with_key(a.root, None, m["keys"])     # every shape's outline key (no drawing has the key None)
    moved, by_drawn, occ_by = m["moved"], m["by_drawn"], m["occ_by"]
    pl_ids, shape_ids = set(), set()
    hashes = {h for h, _sid in m["keys"].get("pairs") or ()}
    for h in hashes:
        version = moved.get(h) if moved.get(h) and a.has_drawing(moved[h]) else h
        own = RU._own_placement(a, version, h, occ_by.get(h, []), by_drawn)
        if own is not None and own[0] is not None:
            pl_ids.add(own[0]["pl_id"])
            shape_ids.add(own[0]["shape_id"])
    fams = a.measure_versions()
    for fam in fams:
        d = a.measures(fam)
        for k in sorted(shape_ids if fam == "shape" else pl_ids):
            if stop is not None and stop():
                return {"seconds": round(time.time() - t0, 1), "drawings": len(hashes), "placements": len(pl_ids), "stopped": fam}
            d.get(k)
    return {"seconds": round(time.time() - t0, 1), "drawings": len(hashes), "placements": len(pl_ids), "stopped": None}


_WARM_LOCK = threading.Lock()
_WARMING: dict = {"thread": None, "key": None, "done": None, "pool": None, "own_shape": None}


def warm_archive(home) -> threading.Thread | None:
    """At the server's start (H250): the archive of `home` read into the memo of the fills (`archive_memo`, `fill_memo`)
    in a thread of its own, so the first fill does not pay for it. Returns at once (the thread, or None when a warm-up of
    this home runs already). A fill that starts meanwhile waits for the memo's lock: the warm-up sees it waiting
    (`memo_wanted`), stops after the record in hand and lets it in, so the fill finds what was read and reads only the
    rest, never a record twice; when the archive's state changes later, the next fill reads it again as before.
    `_WARMING["done"]` holds what was read (`fill_memo`'s answer, with `state`), or {error}."""
    key = os.path.normcase(str(Path(home).resolve()))
    with _WARM_LOCK:
        t = _WARMING["thread"]
        if t is not None and t.is_alive() and _WARMING["key"] == key:
            return None

        def run():
            if _KEPT["on"]:         # the server's pool first: its processes start and warm themselves meanwhile
                try:
                    keep_pool(True, warm=warm_sample(home))
                    start_pool()
                    _WARMING["pool"] = {"procs": _KEPT["procs"], "warm": _KEPT["warm"] is not None}
                except Exception as e:   # noqa: BLE001  (the first fill starts it as before)
                    _WARMING["pool"] = {"error": f"{type(e).__name__}: {e}"}
            try:
                state = archive_state(home)
            except Exception as e:   # noqa: BLE001
                _WARMING["done"] = {"error": f"{type(e).__name__}: {e}"}
                return
            o = None
            if not memo_wanted():   # the own-shape judgement of the master files (a new project's files), kept per home
                try:
                    from stc.floorplan import designfiles as DF
                    o = own_shape(DF.master_dir(), DF.load(DF.master_dir()), zones_of(), home=home, state=state)
                    _WARMING["own_shape"] = {k: o.get(k) for k in ("way", "computed", "seconds", "error") if k in o}
                except Exception as e:   # noqa: BLE001  (the first fill judges as before)
                    _WARMING["own_shape"] = {"error": f"{type(e).__name__}: {e}"}
            if o is not None and o.get("interiors") and not memo_wanted():   # H274: step 2's lookup from that judgement
                try:
                    from . import ranking as RK
                    _WARMING["ranking"] = RK.warm(home, state, own=o)
                except Exception as e:   # noqa: BLE001  (the first ranking builds it)
                    _WARMING["ranking"] = {"error": f"{type(e).__name__}: {e}"}
            try:
                with archive_memo(home, state) as memo:
                    try:
                        out = fill_memo(home, memo, stop=memo_wanted)
                    except BaseException:
                        memo.clear()        # nothing half read is left: the first fill reads the archive as before
                        raise
                _WARMING["done"] = dict(out, state=state)
            except Exception as e:   # noqa: BLE001  (the first fill reads the archive itself, as before)
                _WARMING["done"] = {"error": f"{type(e).__name__}: {e}"}
            if _KEPT["on"]:         # H346: the stretch index loaded (built on the pool when missing), then into the processes
                try:
                    from . import parametric as PM
                    if PM.ensure_index(home, wait=True) is not None:
                        _WARMING["stretch"] = {"index": PM.index_state(home), "workers": PM.warm_workers(home)}
                except Exception as e:   # noqa: BLE001  (stretched stays "not ready")
                    _WARMING["stretch"] = {"error": f"{type(e).__name__}: {e}"}
        t = threading.Thread(target=run, name="fill archive warm-up", daemon=True)
        _WARMING.update(thread=t, key=key, done=None)
        t.start()
    return t


def placements_of(p, brief: dict, *, project_designs=None, home=None, log=None, state: str | None = None,
                  memo: dict | None = None, skip=None, fit: str = FIT) -> list[dict]:
    """Every placement of the archive's and the project's stored interiors of the same shape on `brief`
    (`reuse.placements` with `fit: FIT`), kept in `<project>/scratch/placements/<key>.json` (`placements_key`: the brief,
    the project's designs, the archive's state `state`, computed when not given, the tier and the reuse code), so a
    second fill reads the archive only when one of them changed; kept for the home too (`home_placements_dir`, read
    after the project's own, H255 follow-up). `memo`: one dict for every call of a run (the archive
    unchanged), so the archive's tables are read once (`reuse.placements`, H231). `fit` (H255): `FIT`, or `WIDE` for the
    outline tier (its list holds the shape tier's placements too, `outline_only` takes them out)."""
    from . import archive_add as AA
    from . import reuse as SR
    RU = SR.engine()
    pd = SR.project_designs(p) if project_designs is None else project_designs
    home = home if home is not None else AA.archive_home()
    key = placements_key(brief, pd, state if state is not None else archive_state(home), skip, fit)
    d = Path(p).joinpath(*PLACEMENTS_DIR)
    hd = home_placements_dir(home)          # H255 follow-up: kept for every project of the home under the same key
    for g in (d, hd):
        try:
            doc = json.loads((g / f"{key}.json").read_text(encoding="utf-8"))
            if isinstance(doc, dict) and FM.same(doc.get("format"), PLACEMENTS_FORMAT) and isinstance(doc.get("placements"), list):
                if g is hd:
                    _write_placements(d, key, doc["placements"])
                return doc["placements"]
        except (OSError, ValueError):
            pass
    out = RU.placements(brief, conditions={"fit": fit}, project_designs=pd, home=home, log=log, memo={} if memo is None else memo,
                        skip=None if skip is None else set(skip))
    _write_placements(d, key, out)
    _write_placements(hd, key, out)
    return json.loads((d / f"{key}.json").read_text(encoding="utf-8"))["placements"]


def home_placements_dir(home=None) -> Path:
    """Where the placement lists are kept for every project of a home (H255 follow-up): `<home>/scratch/placements/`,
    beside `own_dir(home)` and `home_facts_dir(home)`. The key (`placements_key`) holds everything a list depends on (the
    brief, the project's designs by content, the archive's state, the tier, the reuse code, the filter), so a copied or
    new project with an equal apartment and equal designs reads the list another project made."""
    return store_path(home).parents[1].joinpath(*PLACEMENTS_DIR)


def _write_placements(d: Path, key: str, placements: list) -> None:
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / f"{key}.json.{os.getpid()}.{threading.get_ident()}.tmp"
    tmp.write_text(json.dumps({"format": PLACEMENTS_FORMAT, "key": key, "placements": placements}, ensure_ascii=False, default=str),
                   encoding="utf-8")
    os.replace(tmp, d / f"{key}.json")


# ------------------------------------------------------------------------------- own shape (H239, way (a)) --

# Since 2026-12-13 the judgement lives in `stc.floorplan.own_shape` (the Mix scores options without the studio); its
# names are imported above. `own_shape` here passes this module as its `hooks`, so the store of facts, the home and the
# names below (and the tests' patches of them) are the ones used, and the kept results are the same files.

def own_dir(home=None) -> Path:
    """Where the own-shape judgement is kept for every project of a home (H239 follow-up): `<home>/scratch/own_shape/`,
    the home being the one of the store of facts (`store_path(home)` is `<home>/archive/facts.sqlite`; `scratch/` is
    gitignored in a clone)."""
    return store_path(home).parents[1].joinpath(*OWN_DIR)


def own_shape(p, files, zones, *, home=None, log=None, state: str | None = None) -> dict:
    """Way (a) (H239): which archive interiors comply on their own shape under the project's `files`
    (`stc.floorplan.own_shape.own_shape`, its docstring), under this module's store of facts (`store_path`), keeping place
    (`own_dir`) and helpers, and the server's home (`archive_add.archive_home()` when `home` is not given)."""
    from . import archive_add as AA
    home = home if home is not None else AA.archive_home()
    return OW.own_shape(p, files, zones, home=home, log=log, state=state, hooks=sys.modules[__name__])


def outline_key_of(brief: dict) -> str | None:
    """The outline key the reuse search places on (`reuse.target_of(brief)["key"]`), None when it cannot read the brief."""
    from stc.floorplan import reuse as RU
    try:
        return RU.target_of(brief).get("key")
    except Exception:   # noqa: BLE001
        return None


def variant_of(brief: dict) -> str | None:
    """The shape variant of a brief (`tools.variant_id`: outline, side kinds, entrance wall and type, equal under the
    mirrors the archive places drawings in), None when it cannot be told."""
    try:
        return _tl().variant_id(brief)
    except Exception:   # noqa: BLE001
        return None


def own_skip(own: dict | None, brief: dict) -> set | None:
    """The archive interiors with the brief's outline key that `own_filter` would leave out, as the filter `skip` of
    `reuse.placements` (H239 second follow-up: they are never placed; the interiors not checked on their own shape and
    the project's designs are placed as before). None without a judgement (no filter at all)."""
    ints = (own or {}).get("interiors") or {}
    if not ints:
        return None
    key = outline_key_of(brief)
    return {i for i, o in ints.items() if _own_fail(o) and o.get("outline_key") == key}


def own_fails_of(own: dict | None, brief: dict, memo: dict | None = None, home=None) -> int:
    """How many archive interiors of the brief's shape (the reuse search's tier `fit: shape`) fail on their own shape,
    counted without placing them: those `own_filter` leaves out (not `left_out`, which the search never takes) with the
    brief's outline key and type of which some allowed symmetry is of the tier, `reuse._fit_of` over
    `reuse._allowed_syms` as `reuse._placed` decides it (the shapes an interior is placed or occurred on, `owns`, from
    the archive's interior list), without `place_on`. `memo`: the run's archive memo (its shapes read once)."""
    from stc.floorplan import reuse as RU
    ints = (own or {}).get("interiors") or {}
    fails = {i: o for i, o in ints.items() if _own_fail(o) and o.get("outcome") != "left_out" and "owns" in o}
    if not fails:
        return 0
    try:
        t = RU.target_of(brief)
    except Exception:   # noqa: BLE001
        return 0
    if t.get("shape") is None:
        return 0
    cond = RU.normalise({"fit": FIT})
    if memo is not None and "a" in memo:
        t["_archive"], t["_shapes"] = memo["a"], memo.setdefault("shapes", {})
    else:
        from stc.evals.library import LazyArchive
        from . import archive_add as AA
        t["_archive"], t["_shapes"] = LazyArchive(AA.archive_home() if home is None else home), {}
    n = 0
    for i, o in fails.items():
        if o.get("outline_key") != t["key"] or (cond["same_type"] and o.get("apt_type") != t["type"]):
            continue
        d = {"kind": "archive", "id": i, "src_sym": o["src_sym"], "owns": [tuple(x) for x in o["owns"]]}
        if any(RU._fit_of(t, d, q) == "shape" for q in RU._allowed_syms(t, d, cond["mirror"])):
            n += 1
    return n


def own_filter(pls: list, own: dict | None) -> tuple[list, dict]:
    """(the placements the fill judges, counts): every placement of a project design; of an archive interior only those
    whose outcome on its own shape (`own_shape`) is in `OWN_KEEP`, or that were not judged there (no own facts in the
    store, or not in the archive's list: searched and measured as before). Without a judgement (`own` None or empty)
    nothing is left out. counts {placed, project, archive, own_complies, own_fails, own_not_checked}: placements;
    `own_fails` are left out (any outcome on the own shape other than complies or not checked)."""
    ints = (own or {}).get("interiors") or {}
    c = {"placed": len(pls), "project": 0, "archive": 0, "own_complies": 0, "own_fails": 0, "own_not_checked": 0}
    kept = []
    for x in pls:
        d = x.get("design") or {}
        if d.get("kind") != "archive":
            c["project"] += 1
            kept.append(x)
            continue
        c["archive"] += 1
        o = (ints.get(d.get("id")) or {}).get("outcome")
        if o in OWN_KEEP:
            c["own_complies"] += 1
            kept.append(x)
        elif o is None or o == "not_checked":
            c["own_not_checked"] += 1
            kept.append(x)
        else:
            c["own_fails"] += 1
    return kept, c


def for_apartment(p, sid: str, apt: str, *, files=None, zones=None, project_designs=None, home=None, pool: Pool | None = None,
                  placements: list | None = None, log=None, progress=None, own: dict | None = None,
                  source: str | None = None) -> dict:
    """The candidates of apartment `apt` of subdivision `sid` (module docstring): {apartment, unit, storey, fitting (the
    placements), judged, complying [{id, plan, source, cells, types, walls}], failing {reason: count}, not_checked,
    seconds {place, judge}}. Judged in the placements' order until `ENOUGH` complying candidates with distinct walls are
    found; the rest is counted under `not_checked`. Missing facts are measured in batches of `BATCH` per process, so at
    most one batch is measured beyond the stop. `files`, `zones`: the project's files and zone list (read when not
    given); `project_designs`: the project's designs (`reuse.project_designs`, read when not given); `pool`: the
    processes that measure (made and closed here when not given); `placements`: the placements already made;
    `progress(k, n)`: called as the k-th of the n placements is handled, and with k = n at the end; `own`: the
    judgement of the archive on its own shapes (`own_shape`, H239): the placements are filtered by `own_filter` and the
    counts kept as `own_shape` (fitting counts the placements judged after it). `facts`: how the facts were found (store,
    project, miss) and how many were measured (full, without furniture) and stored. `source` (IN105, IN115): "stretched"
    (the default when the setting does not say otherwise) or "archive"; with "stretched" (the run's lists are started
    on the pool by `fill.collect`, `parametric.run_started`) an apartment left with at least
    `ENOUGH_SHAPE` complying gets the stretched step here (`parametric.step`: nothing when it has `ENOUGH`, but the
    deferred apartments of the run are taken up; with fewer, `widen` runs it after the outline tier); `stretched` in
    the answer says what it did."""
    p = Path(p)
    say = log or (lambda s: None)
    tell = progress or (lambda k, n: None)
    files = files_of(p) if files is None else files
    zones = zones_of() if zones is None else zones
    brief = _pj().apartment_brief(p, sid, apt)
    u = units_of(p, sid).get(apt) or {}
    t0 = time.time()
    pls = placements_of(p, brief, project_designs=project_designs, home=home, log=log) if placements is None else placements
    pls, own_counts = own_filter(pls, own)
    # H239: the guard's drops (placements; 0 when the placements were made with `own_skip`) and the shape's interiors
    # that fail on their own shape, counted without placing them
    own_counts["own_fails_placed"] = own_counts.pop("own_fails")
    own_counts["own_fails"] = own_fails_of(own, brief, home=home)
    t_place = time.time() - t0
    stretched = _stretch_on(p, source)
    count = {"store": 0, "project": 0, "miss": 0, "project_unfurnished": 0, "home_unfurnished": 0, "measured_full": 0, "measured_unfurnished": 0, "stored": 0}
    out = {"apartment": apt, "unit": u.get("unit"), "storey": u.get("storey"), "fitting": len(pls), "judged": 0, "complying": [],
           "failing": {}, "not_checked": 0, "own_shape": own_counts, "facts": count, "seconds": {}}
    if own_counts["own_fails"] or own_counts["own_fails_placed"]:
        say(f"{apt}: {own_counts['own_fails']} interiors of this shape in the archive do not comply on their own shape and were "
            f"not tried ({own_counts['own_fails_placed']} placed and left out after placing)")
    t1 = time.time()
    if pls:
        _judge(p, apt, brief, pls, files, zones, home, pool, out, set(), ENOUGH, tell, say,
               f"{len(pls)} stored interiors of the same shape placed")
        tell(len(pls), len(pls))
    out["seconds"] = {"place": round(t_place, 2), "judge": round(time.time() - t1, 2)}
    if stretched and ENOUGH_SHAPE <= len(out["complying"]):     # with fewer, `widen` runs the step after the outline tier
        _stretch_step(p, sid, apt, out, files=files, zones=zones, home=home, pool=pool, own=own, source=source, log=log, progress=progress)
    return out


# ------------------------------------------------------------------------------ the stretched step (H346) --
# Archive interiors stretched by whole bands onto the apartment's outline (`parametric`, IN105, IN115): a step after
# the archive steps, from a list computed on the pool at the run's start, never computed in the run; a list not ready
# leaves the apartment archive-only with a note; at most `parametric.BUDGET` of the run's time.

def _stretch_on(p, source) -> bool:
    try:
        from . import parametric as PM
        return PM.source_of(p, source) == "stretched"
    except Exception:   # noqa: BLE001  (no stretched step without its module)
        return False


def _stretch_step(p, sid, apt, res, **kw) -> None:
    from . import parametric as PM
    try:
        PM.step(p, sid, apt, res, **kw)
    except Exception as e:   # noqa: BLE001  (the stretched step never breaks a fill: the apartment stays archive-only)
        res["stretched"] = T.beside({"ran": False, "why": T.coded(f"the stretched step failed: {type(e).__name__}: {e}"[:300], "fill.stretched.failed",
                                                                  why=f"{type(e).__name__}: {e}"[:300 - len("the stretched step failed: ")])}, "why")


def _judge(p, apt: str, brief: dict, pls: list, files, zones, home, pool, out: dict, seen_walls: set, enough: int, tell, say,
           words: str) -> None:
    """Judge the placements `pls` on `brief` in their order into `out` (its `complying`, `judged`, `failing`,
    `not_checked` and the counts `facts`), as `for_apartment` judges (the store first, facts without furniture of the
    project while the plan rules still reject the plan, the rest measured on `pool` in batches, the plan rules first);
    stops when `out["complying"]` holds `enough`. A complying plan whose walls are in `seen_walls` counts once (the set is
    extended). Shared by the shape tier (`for_apartment`) and the outline tier (`widen`, H255). `out["near"]` keeps the
    nearest of the plans judged that do not comply (`note_near`), for the fill's fallback."""
    count = out["facts"]
    ik = dict(_inputs_key(files, zones, home), count=count)
    cached = [stored_facts(p, brief, x["plan"], ik) for x in pls]
    lost = {k for k, x in enumerate(pls) if drops_walls(x)}
    known: dict = {}                        # H230: facts without furniture serve while the plan rules still reject the plan
    for k, f in enumerate(cached):
        if f is None and k not in lost:
            bk = facts_key(brief, pls[k]["plan"], ik, furnished=False)
            bare, where = _read_facts(p, bk, furnished=False), "project_unfurnished"
            if bare is None:                    # H255: kept for every project of the home
                bare, where = _read_facts(p, bk, furnished=False, d=home_facts_dir(home)), "home_unfurnished"
            pv = plan_verdict(bare, files) if bare is not None else None
            if pv is not None and pv.get("outcome") == "rejected":
                cached[k], known[k] = bare, pv
                count[where] = count.get(where, 0) + 1
    todo = [k for k, f in enumerate(cached) if f is None and k not in lost]
    say(f"{apt}: {words}, {len(pls) - len(todo)} known, {len(todo)} to measure at most")
    own = pool is None
    pool = Pool() if own else pool
    got: dict = {}

    def facts(k):
        if k not in got:
            batch = [j for j in todo if j >= k and j not in got][:BATCH * pool.procs]
            for j, res in zip(batch, pool.imap(_wfacts, [(brief, pls[j]["plan"], files, zones) for j in batch])):
                got[j] = res
                if res[0] is not None:
                    if is_furnished(res[0]):
                        count["measured_full"] += 1
                        store_facts(p, brief, pls[j]["plan"], ik, res[0])
                    else:
                        count["measured_unfurnished"] += 1
                        bk = facts_key(brief, pls[j]["plan"], ik, furnished=False)
                        _write_facts(p, bk, res[0])
                        _write_facts(p, bk, res[0], d=home_facts_dir(home))      # H255: for the home's other projects

        return got[k]
    try:
        for k, x in enumerate(pls):
            if len(out["complying"]) >= enough:
                out["not_checked"] += len(pls) - k
                say(f"{apt}: {enough} complying interiors with distinct walls found; {len(pls) - k} not checked")
                break
            tell(k + 1, len(pls))
            if k in lost:
                out["not_checked"] += 1
                say(f"{apt}: {x['id']} not checked: a format-2 design whose room lines and free-standing walls the placement "
                    "lost (reuse.place_on drops open and walls; fixed by the T021 session)")
                continue
            f = cached[k]
            if f is None:
                f, err = facts(k)
                if f is None:
                    out["not_checked"] += 1
                    say(f"{apt}: {x['id']} could not be measured: {err}")
                    continue
            if not is_furnished(f):         # H230: rejected by the plan rules; no furniture line is claimed
                out["judged"] += 1
                keys = _failing_keys(known.get(k) or plan_verdict(f, files) or {"outcome": "unreadable"})
                for r in keys:
                    out["failing"][r] = out["failing"].get(r, 0) + 1
                note_near(out, brief, x, keys, None, files)
                continue
            v = judge_facts(f, files)
            out["judged"] += 1
            if v.get("outcome") == "not_checked":
                out["not_checked"] += 1
                continue
            if v.get("outcome") != "complies":
                keys = _failing_keys(v)
                for r in keys:
                    out["failing"][r] = out["failing"].get(r, 0) + 1
                note_near(out, brief, x, keys, v, files)
                continue
            wk = walls_key(x["plan"])
            if wk in seen_walls:
                continue
            seen_walls.add(wk)
            cells, types = world_cells(brief, x["plan"])
            out["complying"].append({"id": x["id"], "plan": x["plan"], "source": x["source"], "fit": x.get("fit") or FIT,
                                     "cells": cells, "types": types, "walls": world_walls(brief, x["plan"])})
    finally:
        if own:
            pool.close()


# ------------------------------------------------------------------ the nearest failing plan (2026-12-20) --
# An apartment for which no interior complies is not left empty: the fill places the nearest of the plans it judged
# (`fill._fallback_step`) and says that it does not comply and which lines it fails. "Nearest": the fewest criteria
# lines not met (`near_lines`); between equals a plan that has every room and zone of the programme before one that
# lacks some (`near_rank`: the line `programme-rooms` holds a missing loggia, storage room or WC in one line, and a
# plan without them is farther from the criteria than one whose table fits nowhere); then the one judged first, so
# the order of the search decides, the shape tier before the outline tier. Never a plan the checker could not read, and never one with the wrong number of rooms for
# the apartment's type (`rooms_fit`: one living room, a bedroom for each further room, a kitchen and a bathroom).

def near_lines(keys, v: dict | None = None) -> list[str]:
    """The criteria lines a failing plan is counted by: its failed lines (`_failing_keys`) without the sentences that
    are no line (`CHECK_WORDS`), and without the furniture lines where the furniture itself does not fail (`v`, the full
    verdict: the furniture line is not met whenever another line fails, which is no reason of its own)."""
    from stc.floorplan import compliance as CO
    lines = [k for k in keys if k not in CHECK_WORDS]
    if v is not None and not v.get("furniture_fails"):
        lines = [k for k in lines if k not in CO.FURNITURE_LINES] or lines
    return lines


PROGRAMME_LINE = "programme-rooms"


def near_rank(n: int, lines) -> tuple:
    """How far a failing plan is: (the lines counted, whether the programme's line is among them)."""
    return (n, PROGRAMME_LINE in (lines or []))


def rooms_fit(brief: dict, plan: dict) -> bool:
    """Whether `plan` has the number of rooms of the apartment's type: one living room (or studio), a bedroom for each
    further room, a kitchen and a bathroom (`generated_rank.room_count` without the project's programme: a plan that
    lacks the separate WC or the storage room the programme asks for is still a plan of the type, and says what it
    lacks as a failed line)."""
    from stc.floorplan import generated_rank as RK
    try:
        return bool(RK.room_count(plan, brief.get("apartment_type"))[0])
    except Exception:   # noqa: BLE001  (a plan whose rooms cannot be counted is no fallback)
        return False


def source_kind(x: dict) -> str:
    """The source of a placement or candidate, as `fill_search.kind_of` names it."""
    k = (x.get("source") or {}).get("kind")
    return k if k in ("stretched", "project", "generated") else "archive"


def note_near(out: dict, brief: dict, x: dict, keys: list, v: dict | None, files) -> None:
    """Keep placement `x`, judged as failing by `keys`, in `out["near"]` when it is nearer than the one kept of its
    source: {source kind: {placement, n (the lines counted), lines (`near_lines`), keys, seq (its place in the order
    judged), furnished (whether the verdict read the furniture)}}. One per source, so that the fill's source setting
    can leave a source out and still have the nearest of the others."""
    seq = out["near_seq"] = (out.get("near_seq") or 0) + 1
    if "unreadable" in keys or drops_walls(x):
        return
    lines = near_lines(keys, v)
    n = len(lines) or 1                 # a plan that fails by no line of its own ("not valid" alone) counts as one
    kind = source_kind(x)
    had = (out.get("near") or {}).get(kind)
    if had is not None and near_rank(had["n"], had["lines"]) <= near_rank(n, lines):
        return
    if not rooms_fit(brief, x.get("plan") or {}):
        return
    out["near"] = dict(out.get("near") or {}, **{kind: {"placement": x, "n": n, "lines": lines, "keys": list(keys), "seq": seq,
                                                         "furnished": v is not None}})


def nearest(near: dict | None, sources=None) -> dict | None:
    """The nearest failing plan of `near` (`note_near`) among the sources in `sources` (None: every source): the fewest
    lines, then one that has the whole programme (`near_rank`), then the first judged."""
    recs = [r for k, r in (near or {}).items() if sources is None or k in sources]
    return min(recs, key=lambda r: (*near_rank(r["n"], r["lines"]), r["seq"])) if recs else None


def on_brief(x: dict, brief: dict) -> dict:
    """A placement or candidate `x` as a candidate on `brief` (an apartment's own place in the building, as `share`
    gives a group's judging to each of its apartments)."""
    plan = dict(x["plan"], shape_id=brief.get("id"))
    cells, types = world_cells(brief, plan)
    return {"id": x["id"], "plan": plan, "source": x["source"], "fit": x.get("fit") or FIT, "cells": cells, "types": types,
            "walls": world_walls(brief, plan)}


def _wfull(job):
    """In a pool process (or inline): the full facts of a plan, the furniture program run whatever the plan rules say:
    (facts, None) or (None, the error in words)."""
    brief, plan, files, zones = job
    try:
        from stc.floorplan import tools as TL
        return TL.facts_of(brief, plan, files, zones, furniture_set=_W.get("fset")), None
    except Exception as e:   # noqa: BLE001
        return None, f"{type(e).__name__}: {e}"[:300]


def near_measured(p, brief: dict, near: dict, files, zones, pool: Pool, home=None) -> bool:
    """Full facts for the nearest plan `near` (`nearest`) in the one store of facts, so that the checks of the interior in
    use (`comply.verdicts`, `fill.not_complying`) can say what it fails once it is placed: a plan the plan rules reject
    was measured without the furniture program (H230) and has none. Measured once on `pool`; True when the store has
    them afterwards."""
    ik = _inputs_key(files, zones, home)
    plan = near["placement"]["plan"]
    if stored_facts(p, brief, plan, ik) is not None:
        return True
    facts, _err = next(iter(pool.imap(_wfull, [(brief, plan, files, zones)])), (None, "not measured"))
    if facts is None or not is_furnished(facts):
        return False
    try:
        store_facts(p, brief, plan, ik, facts)
    except Exception:   # noqa: BLE001  (the plan is placed all the same; its mark then waits for a measurement)
        return False
    return True


def own_failing(p, brief: dict, own: dict | None, *, project_designs=None, home=None, state=None, limit: int | None = None) -> list:
    """The placements on `brief` of the archive interiors of its shape that the fill leaves out because they do not
    comply on their own shape (`own_filter`), those that fail the fewest lines there first, at most `limit`
    (`OUTLINE_MAX`): what the fallback judges when an apartment has nothing else."""
    pls = placements_of(p, brief, project_designs=project_designs, home=home, state=state)
    kept = {id(x) for x in own_filter(pls, own)[0]}
    ints = (own or {}).get("interiors") or {}
    out = [x for x in pls if id(x) not in kept]
    out.sort(key=lambda x: len((ints.get((x.get("design") or {}).get("id")) or {}).get("failed") or []))
    return out[:OUTLINE_MAX if limit is None else limit]


def near_candidate(rec: dict, brief: dict) -> dict:
    """The nearest plan `rec` (`nearest`) as a candidate on `brief`, marked as one that does not comply: `complies`
    False, `broken` the lines it fails, `fallback` True."""
    return dict(on_brief(rec["placement"], brief), complies=False, broken=list(rec["lines"]), fallback=True)


# ------------------------------------------------------------------------------- the outline tier (H255) --
# An apartment the shape tier leaves with fewer than `ENOUGH_SHAPE` complying candidates (distinct walls) also gets the
# placements of the outline tier (`reuse.placements` with `fit: outline`, those not of the shape tier: the same outline in
# another arrangement of side kinds or entrance wall), each judged in full on the apartment (no own-shape shortcut: an
# interior's result on its own shape says nothing about another arrangement), at most `OUTLINE_MAX` of them, those of
# interiors that comply on their own shape first (`outline_order`, a hint for the order only).

ENOUGH_SHAPE = 3            # complying shape-tier candidates (distinct walls) from which the outline tier is not searched
OUTLINE_MAX = 24            # outline-tier placements judged per apartment at most
WIDE = "outline"            # the reuse tier of the wider step


def outline_only(pls: list, shape_ids=()) -> list:
    """The placements of the outline tier that are not of the shape tier: fit `outline` (reuse gives a placement that is
    of the shape tier under some symmetry the fit `shape`) and an id the shape tier did not give."""
    have = set(shape_ids)
    return [x for x in pls if x.get("fit") != "shape" and x.get("id") not in have]


def outline_order(pls: list, own: dict | None) -> list:
    """The outline-tier placements in the order they are judged: those of archive interiors that comply on their own
    shape (`own_shape`) first, then those not judged there (the project's designs, interiors without own facts), then
    those that fail there; within each the order of the reuse search (a stable sort)."""
    ints = (own or {}).get("interiors") or {}

    def rank(x):
        d = x.get("design") or {}
        if d.get("kind") != "archive":
            return 1
        o = (ints.get(d.get("id")) or {}).get("outcome")
        return 0 if o in OWN_KEEP else (1 if o is None or o == "not_checked" else 2)
    return sorted(pls, key=rank)


def widen(p, sid: str, apt: str, res: dict, *, placements: list, files, zones, home=None, pool: Pool | None = None,
          own: dict | None = None, log=None, progress=None, seconds_find: float = 0.0, source: str | None = None) -> dict:
    """The outline tier for apartment `apt` (H255) on the shape tier's answer `res` (`for_apartment`), changed in place:
    `placements` (`placements_of(..., fit=WIDE)`) less the shape tier's (`outline_only`), ordered by `outline_order`,
    at most `OUTLINE_MAX` judged as the shape tier judges (`_judge`), the complying ones with walls none of `res`'s
    candidates has appended to `res["complying"]` (with `fit: outline`) until `ENOUGH` in all. `res["outline"]` says
    what it gave: {ran: True, searched (outline-tier placements found), judged, complying, not_checked, beyond (not
    judged over `OUTLINE_MAX`), failing {reason: count}, facts, seconds}. Returns `res`."""
    say = log or (lambda s: None)
    tell = progress or (lambda k, n: None)
    t0 = time.time()
    brief = _pj().apartment_brief(p, sid, apt)
    wide = outline_order(outline_only(placements, [x["id"] for x in res.get("complying") or []]), own)
    take = wide[:OUTLINE_MAX]
    count = {"store": 0, "project": 0, "miss": 0, "project_unfurnished": 0, "home_unfurnished": 0, "measured_full": 0, "measured_unfurnished": 0, "stored": 0}
    part = {"complying": list(res.get("complying") or []), "judged": 0, "failing": {}, "not_checked": 0, "facts": count}
    if res.get("near") is not None:     # the shape tier's nearest failing plans stay unless this tier has nearer ones
        part.update(near=res["near"], near_seq=res.get("near_seq"))
    before = len(part["complying"])
    seen = {walls_key(c["plan"]) for c in part["complying"]}
    if take:
        _judge(p, apt, brief, take, files, zones, home, pool, part, seen, ENOUGH, tell, say,
               f"{len(wide)} interiors of the same outline in another arrangement placed, {len(take)} taken")
    new = part["complying"][before:]
    res["complying"] = part["complying"]
    if part.get("near") is not None:
        res.update(near=part["near"], near_seq=part.get("near_seq"))
    res["outline"] = {"ran": True, "searched": len(wide), "judged": part["judged"], "complying": len(new),
                      "not_checked": part["not_checked"], "beyond": len(wide) - len(take), "failing": part["failing"],
                      "facts": count, "seconds": round(time.time() - t0 + seconds_find, 2)}
    say(f"{apt}: outline tier: {len(wide)} placements found, {part['judged']} judged, {len(new)} comply "
        f"({res['outline']['seconds']} s)")
    if len(res["complying"]) < ENOUGH and _stretch_on(p, source):     # H346: the stretched step after the archive steps
        _stretch_step(p, sid, apt, res, files=files, zones=zones, home=home, pool=pool, own=own, source=source, log=log, progress=progress)
    return res


def group_key(brief: dict) -> str:
    """The key of the apartments whose candidates are the same: the brief without what only places it in the building
    (its id, `position_in_building`, `extra.canonical_frame`, `extra.source`, `extra.net_area_m2`: read by no check or
    measure). Equal keys: the same outline, side kinds, entrance and type in the archive's frame (the normal case across
    storeys and for mirror images in the building), so one judging serves all of them."""
    b = json.loads(json.dumps(brief))
    for k in ("id", "position_in_building"):
        b.pop(k, None)
    for k in ("canonical_frame", "source", "net_area_m2"):
        (b.get("extra") or {}).pop(k, None)
    return hashlib.sha256(json.dumps(b, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()


def groups_of(p, sid: str, apts: list) -> dict:
    """{key: [apartments]} of `apts` grouped by `group_key`, in the order of `apts` (the first one is judged)."""
    out: dict = {}
    for apt in apts:
        out.setdefault(group_key(_pj().apartment_brief(p, sid, apt)), []).append(apt)
    return out


def share(res: dict, p, sid: str, apt: str) -> dict:
    """The answer of `for_apartment` for the first apartment of a group, given to `apt` of the same group: its unit and
    storey, every candidate's plan, cells and walls on `apt`'s own brief (its own place in the building)."""
    brief = _pj().apartment_brief(p, sid, apt)
    u = units_of(p, sid).get(apt) or {}
    comp = []
    for c in res["complying"]:
        plan = dict(c["plan"], shape_id=brief.get("id"))
        cells, types = world_cells(brief, plan)
        comp.append(dict(c, plan=plan, cells=cells, types=types, walls=world_walls(brief, plan)))
    out = dict(res, apartment=apt, unit=u.get("unit"), storey=u.get("storey"), complying=comp, shared_with=res["apartment"])
    try:            # H346: a deferred stretched step on `res` adds to `out` too
        from . import parametric as PM
        PM.note_share(res, out, p, sid, apt)
    except Exception:   # noqa: BLE001
        pass
    return out


def design_candidate(p, sid: str, apt: str, pid: str) -> dict | None:
    """The design `pid` in use for `apt` as a single candidate {id, cells, types, walls} on the apartment's current brief, or
    None when its plan cannot be read or does not fit the apartment's outline now."""
    from . import designs as DS
    from . import queue as Q
    try:
        if DS.fit_of(p, pid, sid, apt).get("fits") is False:
            return None
        plan = Q.load(J.plan_path(p, pid))
        brief = _pj().apartment_brief(p, sid, apt)
        if not isinstance(plan, dict):
            return None
        cells, types = world_cells(brief, plan)
        walls = world_walls(brief, plan)
    except Exception:   # noqa: BLE001  (a design that cannot be read enters as no candidate)
        return None
    return {"id": pid, "types": types, "cells": cells, "walls": walls}
