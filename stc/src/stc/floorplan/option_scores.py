"""The quick scores of floor-plan options (T022, H274; the studio's step 2 and the Mix): per option of an export of the
apartment-mix app the briefs of its apartments, whether the archive can furnish them, the shape score, and one order.

Moved from `stc_studio.ranking` and `stc_studio.criteria_checks` (2026-12-13, the orchestrator's task: the Mix app
scores its options without the studio). Behaviour unchanged; the studio imports these names from here (its route
`mix_scores` adds the structure runs). The own-shape judgement the lookup is made from is `stc.floorplan.own_shape`.

- `option_briefs(doc)`: {index: {apartments [{storey, unit, type, brief, key}], unassigned}}: the brief
  `apartment_briefs.brief_of` gives each apartment of each option chosen alone, each distinct storey plan worked out once
  on arrays (`shapely.contains_xy`, `shapely.contains`); `brief_key(brief)` what the lookup and the shape score read.
- `Index`, `index_of(files=None, zones=None, *, home=None, state=None, own=None, store=None, kept=None)`: the archive's
  complying interiors (`own_shape`) by what the fill's shape tier compares (`reuse._fit_of`), {(outline key, type,
  signature): interiors}, built once per archive state and files and kept in the process; None without a store of facts.
  `archive_lookup(*, home=None, files=None, store=None)` the same for the master files (default), `warm(home=None)`
  builds it at a worker's start.
- `furnishable(apts, ix)`: per apartment whether the archive holds an interior that complies on its own shape and that
  the shape tier would place on it (`yes`), only one of the same outline and type (`maybe`), or none; the counts and
  `share` = (yes + MAYBE * maybe) / n. `impossible(apts, ix, files)` (IN111): the apartments no interior can satisfy.
- `shape_score(apts)`: from 0 to 1, the mean over the apartments of four parts (`shape_parts`): compactness, corners,
  facade (the rooms the straight facade runs hold by the repaired program's rule), depth; `weakest` and `by_unit`.
- `WEIGHTS`, `total_of(scores)`: the weighted mean of the scores there are; `rank(options)`: one order.
- `scores(doc, *, home=None, files=None, store=None, stretched=True)` = `mix_scores(doc, home=None)`: every option
  scored and ranked as the studio's Floor ranks them, without its structure part. Furnishable carries the stretched
  count (`stretched_count.furnishable_options`, the one call the studio's Floor makes too; 2026-12-18); `stretched`
  False gives the archive alone, the answer as it was before.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import threading
import time
from collections import Counter, defaultdict
from pathlib import Path

FORMAT = "stc-option-scores@1"
WEIGHTS = {"furnishable": 0.6, "shape": 0.25, "structure": 0.15}     # the rank's weights (furnishable first)
MAYBE = 0.5                 # a maybe counts half in the furnishable share
ROOM_SQUARES = 4            # the repaired program's facade rule (frontage.ts): a room takes 4 squares of facade,
WINDOW_SQUARES = 2          # a room at an open end only its window
DEPTH_OK_M = 8.75           # deepest single-aspect band the program leaves (middleCorridor.ts MIDDLE_CORRIDOR_FROM)
G = 0.625


class OptionScoresError(ValueError):
    pass


# ----------------------------------------------------------------------------------------------- briefs --

def _mods():
    from stc.core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    from stc.briefs import shapes as SH
    O = occupancy
    return O, SH._v2(), doorwall


def _floor_key(fl: dict, T) -> tuple:
    """derive_records' key of a storey plan (the units' placed signatures and ids, the corridors)."""
    return (tuple(sorted(T.placed_sig(x) + "#" + x["id"] for x in fl["units"])), json.dumps(fl["corridors"]))


class _Owners:
    """`occupancy.floor_raster`'s owner map read on demand: get((I, J), default) of a world cell, from the arrays."""

    def __init__(self, W, H, inside, nhit, first, owners):
        self.W, self.H, self.inside, self.nhit, self.first, self.owners = W, H, inside, nhit, first, owners

    def get(self, key, default=None):
        i, j = key
        if not (0 <= i < self.W and 0 <= j < self.H):
            return default
        n = j * self.W + i
        if not self.inside[n]:
            return ("outside",)
        return self.owners[int(self.first[n])] if self.nhit[n] else ("void",)


def _floor(doc: dict, fl: dict, ctx: dict) -> dict:
    """Per unit of one storey plan its record (`occupancy.occurrence` with the flags of the world raster, as
    `derive_records`) and its door-wall sides (`doorwall.compute_records`, rule `full`), on arrays."""
    import numpy as np
    import shapely
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    O, V, D = ctx["O"], ctx["V"], ctx["D"]
    OL, SL = O.outlines, O.shapelib
    x0, y0, Wf, Hf = ctx["frame"]
    contours, cores = ctx["contours"], ctx["cores"]
    corrs = [OL.poly_of(r) for r in fl["corridors"]]
    units = [OL.poly_of(u["rings"][0]) for u in fl["units"]]
    # the floor raster (occupancy.floor_raster): owner of every world cell by its centre
    I, Jg = np.meshgrid(np.arange(Wf), np.arange(Hf))
    I, Jg = I.ravel(), Jg.ravel()
    px, py = x0 + (I + 0.5) * G, y0 + (Jg + 0.5) * G
    inside = np.zeros(len(I), bool)
    for c in contours:
        inside |= shapely.contains_xy(c, px, py)
    owners = [("core", cid) for cid, _p in ctx["core_ids"]] + [("corridor", k) for k in range(len(corrs))] + \
             [("unit", u["id"]) for u in fl["units"]]
    hit = np.stack([shapely.contains_xy(p, px, py) for p in [pp for _c, pp in ctx["core_ids"]] + corrs + units]) \
        if owners else np.zeros((0, len(I)), bool)
    nhit = hit.sum(axis=0) if len(owners) else np.zeros(len(I), int)
    first = hit.argmax(axis=0) if len(owners) else np.zeros(len(I), int)
    own = _Owners(Wf, Hf, inside, nhit, first, owners)
    conf = int(((nhit > 1) & inside).sum())
    void = int(((nhit == 0) & inside).sum())
    circ = unary_union(ctx["lobbies"] + [Polygon([(p["x"], p["y"]) for p in c]) for c in fl.get("corridors") or []])
    circ_b = circ.buffer(1e-6)
    out = []
    for ui, u in enumerate(fl["units"]):
        can = O.canon_of(u)
        outline_m = can.points
        xs = [p[0] for p in outline_m]
        ys = [p[1] for p in outline_m]
        W = int(round((max(xs) - min(xs)) / G))
        H = int(round((max(ys) - min(ys)) / G))
        cj, ci = np.meshgrid(np.arange(H), np.arange(W), indexing="ij")
        ci, cj = ci.ravel(), cj.ravel()
        cin = shapely.contains_xy(Polygon(outline_m), (ci + 0.5) * G, (cj + 0.5) * G)
        cells = [(int(i), int(j)) for i, j, k in zip(ci, cj, cin) if k]
        bsides = OL.boundary_sides(W, H, cells)
        ent = u.get("entrance")
        a = can.map_point(ent["a"]) if ent else None
        b = can.map_point(ent["b"]) if ent else None
        mids = [OL.side_mid(i, j, s) for (i, j, s) in bsides]
        wps = [OL.world_of(can, mx + 0.2 * OL.SIDES[s][0], my + 0.2 * OL.SIDES[s][1]) for (mx, my), (_i, _j, s) in zip(mids, bsides)]
        wx = np.array([p[0] for p in wps], float)
        wy = np.array([p[1] for p in wps], float)

        def any_of(polys):
            r = np.zeros(len(wx), bool)
            for p in polys:
                r |= shapely.contains_xy(p, wx, wy)
            return r
        in_c, in_core, in_corr = any_of(contours), any_of(cores), any_of(corrs)
        in_oth = any_of([p for k, p in enumerate(units) if k != ui])
        sides, door_sides = [], []
        for n, ((i, j, s), (mx, my)) in enumerate(zip(bsides, mids)):
            flag = ("facade" if not in_c[n] else "core" if in_core[n] else "corridor" if in_corr[n] else
                    "party" if in_oth[n] else "other")
            is_door = bool(ent) and OL.seg_dist((mx, my), a, b) <= 0.2
            sides.append({"cell": [i, j], "side": s, "flag": flag, "door": is_door})
            if is_door:
                door_sides.append((i, j, s))
        if ent and not door_sides:
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            best = min(sides, key=lambda sd: OL.seg_dist(OL.side_mid(sd["cell"][0], sd["cell"][1], sd["side"]), mid, mid))
            best["door"] = True
            door_sides.append((best["cell"][0], best["cell"][1], best["side"]))
        rec = {"key": can.key, "type": u["typeName"], "W": W, "H": H, "cells": [list(c) for c in cells], "sides": sides,
               "door": {"sides": [list(d) for d in door_sides]},
               "canon": {"sx": can.sx, "sy": can.sy, "ox": can.ox, "oy": can.oy}}
        rflags, _bad = V.raster_flags(rec, u, own, x0, y0)
        if any(sd["flag"] != f for sd, f in zip(rec["sides"], rflags)):
            rec["sides"] = [dict(sd, flag=f) for sd, f in zip(rec["sides"], rflags)]
        # the door wall of this unit (doorwall.compute_records, rule full): sides whose world cell lies in circulation
        canon = rec["canon"]
        keys = [(sd["cell"][0], sd["cell"][1], sd["side"]) for sd in rec["sides"]]
        bx = []
        for (i, j, s) in keys:
            dx, dy = D.SIDE_D[s]
            WI, WJ = O.world_cell_of_canonical(canon, i + dx, j + dy, x0, y0)
            bx.append((x0 + WI * G, y0 + WJ * G))
        bxa = np.array(bx, float).reshape(-1, 2)
        boxes = shapely.box(bxa[:, 0], bxa[:, 1], bxa[:, 0] + G, bxa[:, 1] + G)
        dw = {k for k, h in zip(keys, shapely.contains(circ_b, boxes)) if h}
        out.append({"rec": rec, "sig": json.dumps(O.context_signature(rec)), "dw": dw, "unit": u})
    return {"units": out, "void": void, "conflicts": conf}


def _ctx(doc: dict) -> dict:
    O, V, D = _mods()
    OL = O.outlines
    return {"O": O, "V": V, "D": D, "frame": O.grid_frame(doc),
            "contours": [OL.poly_of(c["points"]) for c in doc["building"]["contours"]],
            "cores": [OL.poly_of(c["points"]) for c in doc["building"]["cores"]],
            "core_ids": [(c["id"], OL.poly_of(c["points"])) for c in doc["building"]["cores"]],
            "lobbies": D._lobbies(doc["building"]["cores"])}


def option_briefs(doc: dict, progress=None) -> dict:
    """{index: {"apartments": [{storey, unit, type, brief}], "unassigned": [notes]}} of every option of `doc` (an export
    of her app with any number of options): the briefs `apartment_briefs` would give each option chosen alone (module
    docstring), each distinct storey plan worked out once. `progress` (H371, optional): called with {stage "briefs",
    index, done, total, apartments} once per option as its briefs are made; nothing else changes."""
    from .apartment_briefs import brief_of
    if not isinstance(doc, dict) or doc.get("format") != "apartment-mix-layouts" or not isinstance(doc.get("options"), list):
        raise OptionScoresError("doc must be an export of the apartment-mix app (format apartment-mix-layouts) with options")
    ctx = _ctx(doc)
    T = ctx["V"].T
    floors: dict = {}
    made: dict = {}
    out = {}
    for o in doc["options"]:
        idx = o["index"]
        units, notes = [], []
        for k, fl in enumerate(sorted(o.get("floors") or [], key=lambda f: f["floor"])):
            pk = _floor_key(fl, T)
            if pk not in floors:
                floors[pk] = _floor(doc, fl, ctx)
            got = floors[pk]
            if got["void"] or got["conflicts"]:
                notes.append(f"storey {fl['floor']}: {got['void']} unassigned cells, {got['conflicts']} conflicts")
            for x in got["units"]:
                units.append((fl["floor"], x))
        by_sig = defaultdict(list)
        for st, x in units:
            by_sig[x["sig"]].append(x["dw"])
        dws = {s: set.intersection(*v) for s, v in by_sig.items()}
        apts = []
        for st, x in units:
            rec, u = x["rec"], x["unit"]
            dw = sorted(dws[x["sig"]])
            mk = (id(x), st, tuple(dw))          # the same unit of the same storey plan on the same storey: one brief
            if mk not in made:
                row = {"type": u["typeName"], "storey": st, "sx": rec["canon"]["sx"], "sy": rec["canon"]["sy"],
                       "ox": rec["canon"]["ox"], "oy": rec["canon"]["oy"], "net_area_m2": u["area"],
                       "planned_as": u.get("plannedAs") or None, "unit_id": u["id"], "record": None}
                b = brief_of(dict(rec, key=rec["key"]), row, {"sides": dw}, f"F{st + 1}-{u['id']}", "")
                made[mk] = (b, brief_key(b))
            b, bk = made[mk]
            apts.append({"storey": st, "unit": u["id"], "type": u["typeName"], "brief": b, "key": bk})
        out[idx] = {"apartments": apts, "unassigned": notes}
        if progress is not None:
            progress({"stage": "briefs", "index": idx, "done": len(out), "total": len(doc["options"]), "apartments": len(apts)})
    prime_keys({x["rec"]["key"] for g in floors.values() for x in g["units"]})
    return out


def prime_keys(keys) -> int:
    """Fill archive_lib's own cache of outline rasters (`key_raster`, read by `key_symmetries`, which the lookup and
    `reuse.target_of` call) for `keys` with the same cell-centre test on arrays (`shapely.contains_xy`, the predicate of
    its `poly.contains(Point)`): 30 ms a key there, under 1 ms here. Returns how many were added."""
    import numpy as np
    import shapely
    from shapely.geometry import Polygon
    from stc.core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    cache = A._key_cache
    n = 0
    for key in keys:
        if not isinstance(key, str) or key in cache:
            continue
        pts = [tuple(float(v) for v in q.split(",")) for q in key.split(";")]
        poly = Polygon(pts)
        W = int(round(max(q[0] for q in pts) / G))
        H = int(round(max(q[1] for q in pts) / G))
        jj, ii = np.meshgrid(np.arange(H), np.arange(W), indexing="ij")
        ii, jj = ii.ravel(), jj.ravel()
        inside = shapely.contains_xy(poly, (ii + 0.5) * G, (jj + 0.5) * G)
        cache[key] = (W, H, frozenset((int(i), int(j)) for i, j, k in zip(ii, jj, inside) if k))
        n += 1
    return n


# ------------------------------------------------------------------------------------------- furnishable --

def brief_key(brief: dict) -> str:
    """What the lookup and the shape score read of a brief: outline, edges, entrance wall, default entrance, type."""
    obj = {k: brief.get(k) for k in ("outline", "edges", "entrance_wall", "default_entrance", "apartment_type")}
    return hashlib.sha256(json.dumps(obj, sort_keys=True).encode("utf-8")).hexdigest()


class Index:
    """The archive's complying interiors by what the fill's shape tier compares (module docstring)."""

    def __init__(self, own: dict, rows: list, shapes, mirror: bool):
        from stc.core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
        from . import own_shape as OW
        from . import reuse as RU
        A = drawing_keys
        t0 = time.time()
        self.by_sig = defaultdict(set)
        self.by_kt = defaultdict(set)
        ints = own.get("interiors") or {}
        prime_keys({o.get("outline_key") for o in ints.values()})
        key_syms: dict = {}
        for r in rows:
            o = ints.get(r.get("id"))
            if not o or o.get("outcome") not in OW.OWN_KEEP or "src_sym" not in r:
                continue
            k, ty = o.get("outline_key"), o.get("apt_type")
            self.by_kt[(k, ty)].add(r["id"])
            if k not in key_syms:
                ks = A.key_symmetries(k) if mirror else ("id",)
                key_syms[k] = [s for s in RU.SYM_ORDER if s in ks]
            syms = key_syms[k]
            for q in syms:
                tq = RU.compose(r["src_sym"], q)
                for sid, s2 in r.get("owns") or []:
                    sh = shapes(sid)
                    if sh is not None:
                        self.by_sig[(k, ty, RU.signature(sh, RU.compose(s2, tq)))].add(r["id"])
        self.seconds = round(time.time() - t0, 2)
        self.key = own.get("key")
        self.memo: dict = {}

    def answer(self, brief: dict, bk: str | None = None) -> dict:
        """{verdict yes | maybe | none | unreadable, shape (interiors of the shape tier), outline (further interiors of
        the outline and type)}; `bk` the brief's `brief_key` when the caller has it."""
        from . import reuse as RU
        bk = bk or brief_key(brief)
        got = self.memo.get(bk)
        if got is None:
            try:
                t = RU.target_of(brief)
            except Exception:   # noqa: BLE001
                t = {"shape": None}
            if t.get("shape") is None:
                got = {"verdict": "unreadable", "shape": 0, "outline": 0}
            else:
                yes = self.by_sig.get((t["key"], t["type"], t["sig"]), set())
                more = self.by_kt.get((t["key"], t["type"]), set()) - yes
                got = {"verdict": "yes" if yes else "maybe" if more else "none", "shape": len(yes), "outline": len(more)}
            self.memo[bk] = got
        return got


_INDEX_LOCK = threading.Lock()
_INDEX: dict = {}          # own-shape key -> Index (an archive state and set of files), the last INDEX_KEPT used
INDEX_KEPT = 2             # Q9: the project's files and the master's (the Mix's ranking, `mix_scores`) do not evict each other
_SHAPES: dict = {"key": None, "docs": {}, "archive": None}


def _shape_reader(home):
    """A shape reader of the archive at `home` (its own `LazyArchive`), its documents kept per home and archive state."""
    from stc.evals.library import LazyArchive
    from . import own_shape as OW
    key = (os.path.normcase(str(Path(home).resolve())), OW.archive_state(home))
    if _SHAPES["key"] != key:
        _SHAPES.update(key=key, docs={}, archive=LazyArchive(home))
    docs, a = _SHAPES["docs"], _SHAPES["archive"]

    def read(sid):
        if sid not in docs:
            try:
                docs[sid] = a.shape(sid)
            except Exception:   # noqa: BLE001
                docs[sid] = None
        return docs[sid]
    return read


def master_files() -> dict:
    """The four brief files of the master copy as the tools read them, the files a new project starts from."""
    from . import designfiles as DF
    return DF.load(DF.master_dir())


def index_of(files=None, zones=None, *, home=None, state=None, own: dict | None = None, store=None,
             kept: dict | None = None) -> Index | None:
    """The lookup for the brief `files` (default: the master's) and `zones` (default: the zone list in force) under the
    archive's state, built once and kept; None when the fill's own judgement has no interiors (no store of facts: the
    fill then searches every interior as before). `own`: that judgement when the caller has it (`own_shape.own_shape`
    of these files); `home` the archive's home (default STC_HOME, `own_shape.archive_home`); `store` the store of facts
    (default `<home>/archive/facts.sqlite`); `kept` the dict the lookups are kept in (default this module's)."""
    from . import compliance as CO
    from . import own_shape as OW
    from . import reuse as RU
    home = Path(home) if home is not None else OW.archive_home()
    files = master_files() if files is None else files
    if zones is None:
        from . import zones as Z
        zones = Z.load()
    own = OW.own_shape(None, files, zones, home=home, state=state, store=store) if own is None else own
    if not own.get("interiors") or not own.get("key"):
        return None
    kept = _INDEX if kept is None else kept
    with _INDEX_LOCK:
        ix = kept.pop(own["key"], None)
        if ix is not None:
            kept[own["key"]] = ix     # the newest used last
            return ix
        st = CO.FactsStore(Path(store) if store is not None else OW.store_path(home))
        try:
            rows, _info = CO.interiors(home, None, st)
        finally:
            st.close()
        ix = Index(own, rows, _shape_reader(home), RU.normalise({"fit": OW.FIT})["mirror"])
        kept[own["key"]] = ix
        while len(kept) > INDEX_KEPT:     # the least recently used goes (an older archive state, another set of files)
            kept.pop(next(iter(kept)))
        return ix


def archive_lookup(*, home=None, files=None, store=None, state=None) -> Index | None:
    """The lookup (`index_of`) of `files` (default: the master brief files) under the zone list in force, for the
    archive at `home` (default STC_HOME); kept per process (per archive state and files). None without a store of facts
    of the archive's interiors (or none of them judged on their own shape)."""
    return index_of(files, None, home=home, state=state, store=store)


def warm(home=None, *, store=None, stretched: bool = True) -> dict:
    """The lookup of the master files built once (for a resident worker's start): {built, seconds}. `stretched`: also
    what the stretched count reads from (`stretched_count.source`: the limits of the master files, and the stretch
    index of the archive's state, whose build starts on a thread when it is not saved yet): `stretched` {ready, why}."""
    t0 = time.time()
    ix = archive_lookup(home=home, store=store)
    out = {"built": ix is not None}
    if stretched and ix is not None:
        from . import stretched_count as SC
        try:
            src = SC.source(home, store=store, build=True)
            out["stretched"] = {"ready": bool(src.get("ready")), "why": src.get("why")}
        except Exception as e:   # noqa: BLE001  (the count then says why with the first scores)
            out["stretched"] = {"ready": False, "why": f"{type(e).__name__}: {e}"[:300]}
    out["seconds"] = round(time.time() - t0, 2)
    return out


def furnishable(apts: list, ix: Index | None) -> dict:
    if ix is None:
        return {"available": False, "why": "no store of facts of the archive's interiors: the lookup cannot be made"}
    c = Counter()
    none = []
    for a in apts:
        v = ix.answer(a["brief"], a.get("key"))["verdict"]
        c[v] += 1
        if v != "yes":
            none.append({"storey": a["storey"], "unit": a["unit"], "type": a["type"], "verdict": v})
    n = len(apts)
    share = (c["yes"] + MAYBE * c["maybe"]) / n if n else 0.0
    return {"available": True, "apartments": n, "yes": c["yes"], "maybe": c["maybe"], "none": c["none"] + c["unreadable"],
            "share": round(share, 4), "not_yes": none}


def archive_alone(furn: dict) -> dict:
    """`furnishable`'s answer ranked on the archive alone, without the stretched count
    (`stretched_count.apply_count` without a count): marked `stretched` {ready False, why}."""
    if not furn.get("available"):
        return furn
    return dict(furn, stretched={"ready": False, "why": "the stretched count was not ready: ranked on the archive alone"})


# the `why` of `furnishable` and `archive_alone` -> its code (stc.text). The code is not a key of the two answers: the
# studio's own `furnishable` gives the same dicts and its test compares them whole.
WHY_CODES = {"no store of facts of the archive's interiors: the lookup cannot be made": "floor.furnishable.no_facts",
             "the stretched count was not ready: ranked on the archive alone": "floor.furnishable.archive_alone"}


def why_code(why) -> dict:
    """A `why` of `furnishable` or of its `stretched` part as a sentence in two languages, {text, code, params}: `text`
    the English as given, `code` for `stc.text.say` (None for words without one, which stay English)."""
    return {"text": str(why), "code": WHY_CODES.get(str(why)), "params": {}}


# ----------------------------------------------------------------------------------- impossible shapes (IN111) --

_PROOFS: dict = {}
_VIDS: dict = {}            # what `brief.shape_of` reads of a brief -> its shape variant's id (H369)
SHAPE_FIELDS = ("grid_m", "outline", "edges", "entrance", "entrance_wall", "default_entrance", "apartment_type")


def _variant_of(brief: dict):
    """`compliance.variant_id(brief)`, kept per the brief fields `brief.shape_of` reads (H369: Floor asks for the same few
    shapes in every option; 125 options of Test_26-12-09 gave 593 calls for 108 distinct shapes, 26 of the 28 s of
    `impossible`). Raises like `variant_id`."""
    from . import compliance as CO
    bk = hashlib.sha256(json.dumps([brief.get(k) for k in SHAPE_FIELDS], sort_keys=True, default=str).encode("utf-8")).hexdigest()
    if bk in _VIDS:
        return _VIDS[bk]
    vid = CO.variant_id(brief)
    if len(_VIDS) > 20000:
        _VIDS.clear()
    _VIDS[bk] = vid
    return vid


def _proof(brief: dict, files: dict, key: str) -> dict | None:
    """The proof that no interior can satisfy the apartment's shape under `files`, as far as the unfit list holds under
    them (`compliance.shape_answer`'s rules, without the count): a row of the list for the shape's variant whose screen
    proof the screen gives again under `files`, or whose proof by hand was made under the files' rule set. Kept per
    variant and `key` (the archive check's key of the files)."""
    from stc.archive import screen as S
    from . import compliance as CO
    from . import linestate as LS
    from . import tools as T
    try:
        vid = _variant_of(brief)
    except Exception:   # noqa: BLE001
        return None
    if vid is None:
        return None
    k = (key, vid)
    if k in _PROOFS:
        return _PROOFS[k]
    fset = T.furniture_set_in_use()
    doc = CO.load_unfit(None, fset)
    got = None
    for kind, row in CO.unfit_rows(doc, vid) if doc else []:
        if kind != "impossible":
            continue
        if str(row.get("proof") or "").startswith("screen"):
            sc = S.screen(brief, files, furniture_set=fset)
            if sc.get("verdict") == "impossible":
                got = {"variant": vid, "proof": f"screen, argument {sc.get('argument')}", "reason": sc.get("proof")}
                break
        elif doc.get("ruleset") == T.effective_ruleset(LS.enforced(files), furniture_set=fset)["ruleset"]:
            got = {"variant": vid, "proof": row.get("proof"), "reason": row.get("reason")}
            break
    if len(_PROOFS) > 5000:
        _PROOFS.clear()
    _PROOFS[k] = got
    return got


def impossible(apts: list, ix, files: dict, *, proof=None) -> dict:
    """The apartments of one Floor option whose shape no interior can satisfy under the current criteria (IN111): no
    archive interior complies on the shape or its outline (the archive check, `Index`, verdict "none") and the unfit
    list proves the shape impossible as far as it holds under the criteria (`_proof`; `proof` another function of the
    same arguments). {count, apartments [{storey, unit, type, proof, reason}]}. Floor ranks an option with such
    apartments last; nothing is removed."""
    if ix is None:
        return {"count": 0, "apartments": [], "available": False}
    proof = _proof if proof is None else proof
    out = []
    for a in apts:
        if ix.answer(a["brief"], a.get("key"))["verdict"] != "none":
            continue
        pr = proof(a["brief"], files, ix.key or "")
        if pr is not None:
            out.append({"storey": a.get("storey"), "unit": a.get("unit"), "type": a.get("type"), "proof": pr["proof"], "reason": pr["reason"]})
    return {"count": len(out), "apartments": out, "available": True}


# ------------------------------------------------------------------------------------------------- shape --

def rooms_of(type_name: str) -> int | None:
    """The rooms that need a window: the leading number of the type name (`3r` -> 3), as frontage.ts reads it."""
    digits = ""
    for ch in str(type_name or ""):
        if not ch.isdigit():
            break
        digits += ch
    return int(digits) if digits else None


def run_capacity(L: int, open_ends: int) -> int:
    """Rooms a straight facade run of L squares holds (frontage.ts rule 1): max of i + (L - 2i) // 4 for i up to the
    open ends."""
    return max(i + (L - WINDOW_SQUARES * i) // ROOM_SQUARES for i in range(open_ends + 1) if L - WINDOW_SQUARES * i >= 0) \
        if L >= 0 else 0


def _cells_of(brief: dict) -> set:
    rows = brief["outline"]["rows"]
    H = len(rows)
    return {(i, H - 1 - r) for r, row in enumerate(rows) for i, ch in enumerate(row) if ch == "."}


def corners_of(cells: set) -> int:
    """The corners of the outline of a cell set (every grid point where the boundary turns; a point touched diagonally
    by two cells counts twice)."""
    pts = {(i + dx, j + dy) for i, j in cells for dx in (0, 1) for dy in (0, 1)}
    n = 0
    for x, y in pts:
        q = [(x - 1, y - 1) in cells, (x, y - 1) in cells, (x - 1, y) in cells, (x, y) in cells]
        k = sum(q)
        if k in (1, 3):
            n += 1
        elif k == 2 and q[0] == q[3]:
            n += 2
    return n


def shape_parts(brief: dict) -> dict:
    """The four parts of one apartment's shape score (module docstring) and their mean `value`."""
    cells = _cells_of(brief)
    if not cells:
        return {"compact": 0.0, "corners": 0.0, "facade": 0.0, "depth": 0.0, "value": 0.0}
    xs = [c[0] for c in cells]
    ys = [c[1] for c in cells]
    w, h = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
    compact = len(cells) / (w * h)
    corners = 4 / max(4, corners_of(cells))
    edges = brief.get("edges") or []
    fac = [e for e in edges if e.get("kind") == "facade"]
    cap = 0
    for e in fac:
        a, b = e["from"], e["to"]
        same = [x for x in edges if x is not e and x["side"] == e["side"] and abs(x["line"] - e["line"]) < 1e-9]
        ends = sum(1 for v in (a, b) if any(abs(x["to"] - v) < 1e-9 or abs(x["from"] - v) < 1e-9 for x in same))
        cap += run_capacity(int(round(b - a)), ends)
    k = rooms_of(brief.get("apartment_type"))
    facade = 1.0 if k is None else min(1.0, cap / k) if k else 1.0
    aspects = {e["side"] for e in fac}
    if not aspects:
        depth = 0.0
    elif len(aspects) > 1:
        depth = 1.0
    else:
        d = (h if next(iter(aspects)) in ("S", "N") else w) * G
        depth = min(1.0, DEPTH_OK_M / d)
    parts = {"compact": compact, "corners": corners, "facade": facade, "depth": depth}
    parts = {k_: round(v, 4) for k_, v in parts.items()}
    parts["value"] = round(sum(parts.values()) / 4, 4)
    return parts


_SHAPE_MEMO: dict = {}


def shape_score(apts: list) -> dict:
    """The building's shape score: the mean of its apartments' `shape_parts` values, the mean of every part, the
    weakest apartment and every apartment's value (`by_unit` [{storey, unit, type, value}], in the order of `apts`)."""
    if not apts:
        return {"value": None, "parts": None, "weakest": None, "by_unit": []}
    got = []
    for a in apts:
        bk = a.get("key") or brief_key(a["brief"])
        if bk not in _SHAPE_MEMO:
            _SHAPE_MEMO[bk] = shape_parts(a["brief"])
        got.append((a, _SHAPE_MEMO[bk]))
    n = len(got)
    parts = {k: round(sum(g[k] for _a, g in got) / n, 4) for k in ("compact", "corners", "facade", "depth")}
    a, g = min(got, key=lambda x: x[1]["value"])
    return {"value": round(sum(g_["value"] for _a, g_ in got) / n, 4), "parts": parts,
            "weakest": {"storey": a["storey"], "unit": a["unit"], "type": a["type"], **g},
            "by_unit": [{"storey": a_["storey"], "unit": a_["unit"], "type": a_["type"], "value": g_["value"]} for a_, g_ in got]}


# -------------------------------------------------------------------------------------------------- rank --

def total_of(scores: dict) -> float | None:
    """The weighted mean (`WEIGHTS`) of the scores there are (a score is a number from 0 to 1, or None)."""
    have = {k: v for k, v in scores.items() if v is not None and k in WEIGHTS}
    if not have:
        return None
    return round(sum(WEIGHTS[k] * v for k, v in have.items()) / sum(WEIGHTS[k] for k in have), 4)


def rank(options: list) -> list:
    """`options` [{index, her: {combo, rank, score}, total, locks?}] in one order: an option that cuts through a locked
    apartment (`locks.kept` false, H342) after every option that keeps them all; then an option with an apartment no
    interior can satisfy (`furnishable.impossible.count`, IN111) after every other; then total high first (None last),
    her score low first, her order (floor group, then her rank). Returns the indices in that order."""
    def key(o):
        t = o.get("total")
        h = o.get("her") or {}
        cut = 0 if (o.get("locks") or {}).get("kept", True) else 1
        imp = ((o.get("furnishable") or {}).get("impossible") or {}).get("count") or 0   # IN111 (H343): such options last
        return (cut, 1 if imp else 0, 0 if t is not None else 1, -(t or 0.0), h.get("score", math.inf), h.get("combo", 0), h.get("rank", 0), o["index"])
    return [o["index"] for o in sorted(options, key=key)]


# ------------------------------------------------------------------------------------------------ scores --

def doc_key(doc: dict) -> str:
    """The key of a set of options: sha256 of the doc without its time stamp."""
    body = {k: v for k, v in doc.items() if k != "exportedAt"}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def scores(doc: dict, *, home=None, files=None, store=None, stretched: bool = True, build_index: bool = False) -> dict:
    """Every option of `doc` (an export of the apartment-mix app, format apartment-mix-layouts, any number of options)
    scored and ranked as the studio's Floor ranks them, without the structure runs: {format, key, files ("master", or
    "given" for `files`), options [{index, her {combo, rank, score}, apartments, unassigned, furnishable, shape, more,
    total, rank}], order [indices, best first], weights, maybe_counts, archive {state, lookup, lookup_seconds}, seconds
    {briefs, furnishable, shape, total}}. `total` from furnishable and shape (`total_of`, no structure). `home` the
    archive's home (default STC_HOME), `files` the brief files (default the master's), `store` the store of facts
    (default `<home>/archive/facts.sqlite`).

    `stretched` (default True, the project lead's decision of 2026-12-18: one Furnishable in the Apartment Mix and the
    Design Studio): furnishable carries the stretched count (`stretched_count.furnishable_options`, the call the
    studio's Floor makes): an apartment the archive has nothing for, but an archive interior of another size can be
    stretched onto, counts like a "maybe" in `share`; `furnishable.stretched` {ready True, rescued (such apartments),
    share_archive (the share on the archive alone), asked (the apartments the archive has nothing for: only they are
    counted, "needed"), certain, pending, none (the count's verdicts of the asked)}; each option has
    `apartment_verdicts` (`stretched_count.apartment_rows`: per apartment archive, maybe, stretched, pending or none,
    with the stretch's reasons); the answer has `stretched` {asked, ready, ask, why, distinct, computed, seconds} and
    `seconds.stretched`. The share, `rescued` and `impossible` are what the studio's Floor gives for the same options,
    files and archive. The count is made before the answer (no time limit, so the same options always get the same
    answer). It reads the
    stretch index saved for the archive's state (`<home>/scratch/stretch_index/`, the file the studio keeps); while
    there is none, furnishable is the archive's alone and says so (`stretched` {ready False, why}), and with
    `build_index` the index is built on a thread meanwhile (some 20 s; `mix_scores` and `warm` do so, `scores` itself
    writes nothing unless asked). False: the archive alone, the answer as it was before the count came here
    (`stretched` {ready False, why} on every option, no `apartment_verdicts`)."""
    from . import floor_criteria as FC
    from . import own_shape as OW
    from . import stretched_count as SC
    t0 = time.time()
    if not isinstance(doc, dict) or not isinstance(doc.get("options"), list):
        raise OptionScoresError("doc must be the options in the format of optionsDocOf (an apartment-mix-layouts export)")
    home = Path(home) if home is not None else OW.archive_home()
    state = OW.archive_state(home)
    named = "master" if files is None else "given"
    files = master_files() if files is None else files
    ix = archive_lookup(home=home, files=files, store=store, state=state)
    briefs = option_briefs(doc)
    t1 = time.time()
    shp: dict = {}
    clock: dict = {}

    def shapes():
        clock["t2"] = time.time()
        for i, b in briefs.items():
            shp[i] = shape_score(b["apartments"])
        clock["t3"] = time.time()
    got = SC.furnishable_options(briefs, home=home, files=files, store=store, state=state, lookup=ix, stretched=stretched,
                                 ask="needed", build=build_index, meanwhile=shapes)
    furn = got["options"]
    t2, t3, t4 = clock["t2"], clock["t3"], time.time()
    rows = []
    for o in doc["options"]:
        i = o["index"]
        rows.append({"index": i, "her": {"combo": o.get("combo"), "rank": o.get("rank"), "score": o.get("score")},
                     "apartments": len(briefs[i]["apartments"]), "unassigned": briefs[i]["unassigned"],
                     "furnishable": furn[i], "shape": shp[i], "more": FC.more(doc, o, briefs[i]["apartments"])})
        if stretched:
            rows[-1]["apartment_verdicts"] = got["apartments"][i]
    for r in rows:
        f = r["furnishable"].get("share") if r["furnishable"].get("available") else None
        r["total"] = total_of({"furnishable": f, "shape": r["shape"]["value"]})
    order = rank(rows)
    pos = {i: n + 1 for n, i in enumerate(order)}
    for r in rows:
        r["rank"] = pos[r["index"]]
    out = {"format": FORMAT, "key": doc_key(doc), "files": named, "options": rows, "order": order, "weights": dict(WEIGHTS),
           "maybe_counts": MAYBE,
           "archive": {"state": state, "lookup": ix.key if ix else None, "lookup_seconds": ix.seconds if ix else None},
           "seconds": {"briefs": round(t1 - t0, 3), "furnishable": round(t2 - t1, 3), "shape": round(t3 - t2, 3),
                       "total": round(time.time() - t0, 3)}}
    if stretched:
        out["stretched"] = got["stretched"]
        out["seconds"]["stretched"] = round(t4 - t3, 3)
    return out


def mix_scores(doc: dict, home=None, *, stretched: bool = True) -> dict:
    """`scores` of the master brief files: the Apartment Mix's options ranked as the studio's Floor ranks them (no
    structure), furnishable with the stretched count as the studio's Floor has it (`stretched` False: the archive
    alone, as before 2026-12-18). A resident worker's call: a stretch index missing for the archive's state is built
    on a thread, and the options scored meanwhile say that they are ranked on the archive alone."""
    return scores(doc, home=home, stretched=stretched, build_index=True)
