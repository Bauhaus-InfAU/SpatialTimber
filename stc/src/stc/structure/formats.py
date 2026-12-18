"""The two files the studio and the structure worker exchange, and their checks (plan `docs/integration/PLAN_steps-3-4.md`).

`stc-structure-request@1`: the subdivision's export (one option), the stages to run and, per apartment, the candidate
interiors as world cells. `stc-structure-result@1`: the chosen interior per apartment, the carrying and not carrying
grid sides with their utilisation, the slab cells, the measures per stage. `stc-structure-error@1`: a refused request
(exit code 2) or a crash (exit code 3) of the worker.

This module imports nothing beyond the standard library, so the worker (a Python with torch but without `stc`) and
the studio (no torch) both read it: the worker loads it by file path.
"""
from __future__ import annotations

import math

REQUEST = "stc-structure-request@1"
RESULT = "stc-structure-result@1"
ERROR = "stc-structure-error@1"
# H331: the outline measures of many requests in one job (the ranking's structure scores): `{format OUTLINES, runs:
# [{key, request}]}` in, `{format OUTLINES_RESULT, runs: {key: {state done, outline, engine, seconds} | {state failed,
# error}}}` out; each request is predicted alone, as its first prediction in a run of its own, so the measures are equal.
OUTLINES = "stc-structure-outlines@1"
OUTLINES_RESULT = "stc-structure-outlines-result@1"
EXPORT = "apartment-mix-layouts"

GRID = 0.625
STAGES = ("fill", "reloop", "thin")
STAGE_SETS = [["fill"], ["fill", "reloop"], ["fill", "thin"], ["fill", "reloop", "thin"], ["thin"]]
ROOM_TYPES = ("Living room", "Studio", "Open kitchen", "Kitchen", "Bedroom", "Children", "Bathroom", "WC", "Corridor",
              "Storage", "Loggia", "Balcony")
# a zone type of the design files (the table Room types, zones.md) that the surrogate knows under another name
SURROGATE_NAMES = {"Storage room": "Storage"}
OBJECTIVES = ("max", "top")
DEVICES = ("auto", "cpu", "cuda")
MEASURE_KEYS = ("max_util", "p99_util", "mean_util", "overloaded_px", "max_disp", "wall_m")
MEASURE_STAGES = ("outline", "filled", "relooped", "thinned")
STAGE_OF_MEASURE = {"filled": "fill", "relooped": "reloop", "thinned": "thin"}
WALL_KINDS = ("outline", "interior")
REASONS = ("no candidate",)
THINNING_KEYS = ("tol", "pieces", "pieces_all", "removed_m", "interior_m")


def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _point(v) -> bool:
    return isinstance(v, list) and len(v) == 2 and all(_num(c) for c in v)


def _uname(i: int, u) -> str:
    uid = u.get("unit") if isinstance(u, dict) else None
    return f"units[{i}] ({uid})" if isinstance(uid, str) else f"units[{i}]"


def floors_of(export: dict) -> list:
    """The option's floors sorted by `floor` (storey k = position k); [] when the export has not exactly one option."""
    opts = export.get("options") if isinstance(export, dict) else None
    if not isinstance(opts, list) or len(opts) != 1 or not isinstance(opts[0], dict):
        return []
    fl = opts[0].get("floors")
    if not isinstance(fl, list) or not all(isinstance(f, dict) and _num(f.get("floor")) for f in fl):
        return []
    return sorted(fl, key=lambda f: f["floor"])


# --------------------------------------------------------------------------- request

def _export_problems(ex) -> list[str]:
    if not isinstance(ex, dict):
        return ["export: must be the subdivision's export.json (an object)."]
    out = []
    if ex.get("format") != EXPORT:
        out.append(f"export.format: must be '{EXPORT}', is {ex.get('format')!r}.")
    if not _num(ex.get("gridStep")) or abs(ex["gridStep"] - GRID) > 1e-9:
        out.append(f"export.gridStep: must be {GRID}, is {ex.get('gridStep')!r}.")
    if not isinstance(ex.get("building"), dict):
        out.append("export.building: missing or not an object.")
    opts = ex.get("options")
    if not isinstance(opts, list) or len(opts) != 1:
        n = len(opts) if isinstance(opts, list) else "no"
        out.append(f"export.options: has {n} options, exactly one is needed.")
    elif not floors_of(ex):
        out.append("export.options[0].floors: missing, or a floor without a number.")
    return out


def surrogate_types(types):
    """A plan's room and zone type names (in its legend's order) by the surrogate's names (`SURROGATE_NAMES`); anything
    else is handed back as it is, for the request check to name."""
    return [SURROGATE_NAMES.get(t, t) if isinstance(t, str) else t for t in types] if isinstance(types, list) else types


def candidate_problems(c, who: str) -> list[str]:
    """Every problem the request check finds in one candidate on its own (id, types, cells, walls), each sentence
    beginning with `who` and the candidate's id (H276: the fill leaves such a candidate out instead of sending a
    request that is refused)."""
    return _candidate_problems(0, None, 0, c, who=who)


def _candidate_problems(i: int, u: dict, j: int, c, who: str | None = None) -> list[str]:
    who = who or _uname(i, u)
    if not isinstance(c, dict):
        return [f"{who}: candidates[{j}] is not an object."]
    cid = c.get("id")
    name = f"{who}: candidate {cid!r}" if isinstance(cid, str) else f"{who}: candidates[{j}]"
    out = []
    if not isinstance(cid, str) or not cid:
        out.append(f"{name}: id must be a non-empty text.")
    types = c.get("types")
    if not isinstance(types, list) or not types or not all(isinstance(t, str) for t in types):
        out.append(f"{name}: types must be a non-empty list of room type names.")
        types = None
    else:
        bad = [t for t in types if t not in ROOM_TYPES]
        if bad:
            out.append(f"{name}: room type {bad[0]!r} is not one of the twelve names of the surrogate.")
    cells = c.get("cells")
    if not isinstance(cells, list) or not cells:
        out.append(f"{name}: cells must be a non-empty list of [x, y, room index].")
        return out
    seen = set()
    for cell in cells:
        if not (isinstance(cell, list) and len(cell) == 3 and _num(cell[0]) and _num(cell[1]) and _int(cell[2])):
            out.append(f"{name}: cell {cell!r} is not [x, y, room index].")
            break
        if types is not None and not 0 <= cell[2] < len(types):
            out.append(f"{name}: room index {cell[2]} of cell {cell[:2]} is outside its {len(types)} types.")
            break
        key = (round(cell[0] / GRID), round(cell[1] / GRID))
        if key in seen:
            out.append(f"{name}: cell {cell[:2]} is listed twice.")
            break
        seen.add(key)
    else:
        if "walls" in c:
            out += _walls_problems(name, c["walls"], cells)
    return out


def side_cells(x1, y1, x2, y2, ox: float = 0.0, oy: float = 0.0):
    """The two cells next to a grid side, as lattice keys (i, j) of cells with lower-left corner (ox + i G, oy + j G);
    None when the side is not one grid side along x or y with both end points on that lattice."""
    dx, dy = abs(x2 - x1), abs(y2 - y1)
    if min(dx, dy) > 1e-6 or abs(max(dx, dy) - GRID) > 1e-6:
        return None
    fx, fy = (min(x1, x2) - ox) / GRID, (min(y1, y2) - oy) / GRID
    if abs(fx - round(fx)) > 1e-3 or abs(fy - round(fy)) > 1e-3:
        return None
    i, j = round(fx), round(fy)
    return ((i, j - 1), (i, j)) if dx > dy else ((i - 1, j), (i, j))


def _walls_problems(name: str, walls, cells) -> list[str]:
    """The optional exact interior walls of a candidate: each one grid side, on the cells' grid, strictly inside."""
    if not isinstance(walls, list):
        return [f"{name}: walls must be a list of [x1, y1, x2, y2] (empty when the plan has no interior wall)."]
    ox, oy = cells[0][0], cells[0][1]
    own = {(round((x - ox) / GRID), round((y - oy) / GRID)) for x, y, _ in cells}
    for w in walls:
        if not (isinstance(w, list) and len(w) == 4 and all(_num(v) for v in w)):
            return [f"{name}: wall {w!r} is not [x1, y1, x2, y2]."]
        x1, y1, x2, y2 = w
        dx, dy = abs(x2 - x1), abs(y2 - y1)
        if min(dx, dy) > 1e-6 or abs(max(dx, dy) - GRID) > 1e-6:
            return [f"{name}: wall {w} is not one grid side ({GRID} m along x or y)."]
        pair = side_cells(x1, y1, x2, y2, ox, oy)
        if pair is None:
            return [f"{name}: wall {w} is off the {GRID} m grid of its cells."]
        if not all(p in own for p in pair):
            return [f"{name}: wall {w} is not strictly inside the unit (a cell next to it is not a cell of the "
                    f"candidate)."]
    return []


def request_problems(doc) -> list[str]:
    """Every problem of a request, one sentence each naming the field (and the unit); [] when it is valid."""
    if not isinstance(doc, dict):
        return ["request: must be an object."]
    out = []
    if doc.get("format") != REQUEST:
        out.append(f"format: must be '{REQUEST}', is {doc.get('format')!r}.")
    out += _export_problems(doc.get("export"))
    stages = doc.get("stages")
    if stages not in STAGE_SETS:
        out.append(f"stages: {stages!r} is not one of {STAGE_SETS}.")
    if doc.get("objective", "max") not in OBJECTIVES:
        out.append(f"objective: must be one of {list(OBJECTIVES)}, is {doc.get('objective')!r}.")
    tol = doc.get("tol", 0.05)
    if not _num(tol) or not 0 <= tol <= 1:
        out.append(f"tol: must be a number from 0 to 1, is {tol!r}.")
    for k in ("facade_walls", "support_exclude"):
        if not isinstance(doc.get(k, True), bool):
            out.append(f"{k}: must be true or false, is {doc.get(k)!r}.")
    if doc.get("device", "auto") not in DEVICES:
        out.append(f"device: must be one of {list(DEVICES)}, is {doc.get('device')!r}.")
    th = doc.get("threads", 4)
    if not _int(th) or th < 1:
        out.append(f"threads: must be a whole number of at least 1, is {th!r}.")
    bud = doc.get("budget_s", {})
    if not isinstance(bud, dict):
        out.append("budget_s: must be an object {stage: seconds}.")
    else:
        for k, v in bud.items():
            if k not in STAGES:
                out.append(f"budget_s: {k!r} is not a stage ({', '.join(STAGES)}).")
            elif not _num(v) or v <= 0:
                out.append(f"budget_s.{k}: must be a positive number of seconds, is {v!r}.")
    kw = doc.get("keep_walls", [])     # H342: units whose interior walls the thinning leaves as they are (locked)
    if not (isinstance(kw, list) and all(isinstance(x, list) and len(x) == 2 and _int(x[0]) and x[0] >= 0
                                         and isinstance(x[1], str) and x[1] for x in kw)):
        out.append("keep_walls: must be a list of [storey, unit id].")
    def _unit_sides(v) -> bool:
        return isinstance(v, list) and all(isinstance(x, list) and len(x) == 3 and _int(x[0]) and x[0] >= 0
                                           and isinstance(x[1], str) and x[1] and isinstance(x[2], list)
                                           and all(isinstance(w, list) and len(w) == 4 and all(_num(c) for c in w)
                                                   for w in x[2]) for x in v)
    ks = doc.get("keep_sides", [])      # H350: per unit the sides of its locked rooms, no candidates of the thinning
    if not _unit_sides(ks):
        out.append("keep_sides: must be a list of [storey, unit id, [[x1, y1, x2, y2], ...]].")
    ko = doc.get("keep_walls_off", [])  # H350: per locked unit or room the walls an earlier run made non-load-bearing
    if not _unit_sides(ko):
        out.append("keep_walls_off: must be a list of [storey, unit id, [[x1, y1, x2, y2], ...]].")
    elif ko and _unit_sides(ks) and not {(x[0], x[1]) for x in ko} <= (
            {(x[0], x[1]) for x in kw if isinstance(x, list) and len(x) == 2} | {(x[0], x[1]) for x in ks}):
        out.append("keep_walls_off: every unit must also be in keep_walls or keep_sides.")
    if "search" in doc:                 # H351, H363: the weighted search of the fill (`search.py`)
        out += search_problems(doc["search"], stages)
    units = doc.get("units")
    if not isinstance(units, list):
        out.append("units: must be a list.")
        return out
    floors = floors_of(doc.get("export"))
    thin_only = stages == ["thin"]
    seen = set()
    for i, u in enumerate(units):
        who = _uname(i, u)
        if not isinstance(u, dict):
            out.append(f"{who}: is not an object.")
            continue
        uid, k = u.get("unit"), u.get("storey")
        if not isinstance(uid, str) or not uid:
            out.append(f"{who}: unit must be the export's unit id.")
            continue
        if not _int(k) or k < 0:
            out.append(f"{who}: storey must be a whole number of at least 0, is {k!r}.")
            continue
        if (k, uid) in seen:
            out.append(f"{who}: listed twice on storey {k}.")
            continue
        seen.add((k, uid))
        if floors:
            if k >= len(floors):
                out.append(f"{who}: storey {k} does not exist, the option has {len(floors)} floors.")
                continue
            if uid not in {x.get("id") for x in floors[k].get("units") or [] if isinstance(x, dict)}:
                out.append(f"{who}: is not a unit of storey {k} of the export.")
                continue
        if u.get("apartment") is not None and not isinstance(u.get("apartment"), str):
            out.append(f"{who}: apartment must be a text or null.")
        cands = u.get("candidates")
        if not isinstance(cands, list):
            out.append(f"{who}: candidates must be a list (empty when the apartment stays empty).")
            continue
        ids = []
        for j, c in enumerate(cands):
            out += _candidate_problems(i, u, j, c)
            if isinstance(c, dict):
                ids.append(c.get("id"))
        dup = sorted({x for x in ids if isinstance(x, str) and ids.count(x) > 1})
        if dup:
            out.append(f"{who}: candidate id {dup[0]!r} is listed twice.")
        fixed = u.get("fixed")
        if fixed is not None and fixed not in ids:
            out.append(f"{who}: fixed {fixed!r} is not among its candidates.")
        elif thin_only and fixed is None and cands:
            out.append(f"{who}: stages ['thin'] need every unit with a candidate to have fixed set "
                       f"({len(cands)} candidates, fixed is null).")
    return out


def search_problems(s, stages) -> list[str]:
    """The problems of a request's `search` (H351, H363; `search.py`): {shafts 0..100, rounds?, tie?, starts?, building {outline,
    cores, storeys}, interiors {"<apartment>|<candidate>": {rooms, appliances}}, params?, H364: weights?, measures?, floors?}; only with the stages fill and
    reloop (IN129: Step 2 takes no wall out, the Walls rule is step Walls' own run)."""
    if not isinstance(s, dict):
        return ["search: must be an object."]
    out = []
    if stages != ["fill", "reloop"]:
        out.append(f"search: needs the stages ['fill', 'reloop'], has {stages!r}.")
    sh = s.get("shafts")
    if not _num(sh) or not 0 <= sh <= 100:
        out.append(f"search.shafts: must be a number from 0 to 100, is {sh!r}.")
    v = s.get("rounds", 0)
    if not _int(v) or not 0 <= v <= 10:
        out.append(f"search.rounds: must be a whole number from 0 to 10, is {v!r}.")
    tie = s.get("tie", 0.02)
    if not _num(tie) or not 0 <= tie <= 1:
        out.append(f"search.tie: must be a number from 0 to 1, is {tie!r}.")
    if not isinstance(s.get("starts", True), bool):
        out.append(f"search.starts: must be true or false, is {s.get('starts')!r}.")
    b = s.get("building")
    if not isinstance(b, dict) or not isinstance(b.get("storeys"), list) or not isinstance(b.get("outline", []), list) \
            or not isinstance(b.get("cores", []), list):
        out.append("search.building: must be {outline, cores, storeys: [[{apartment, rings}]]}.")
    else:
        for k, row in enumerate(b["storeys"]):
            if not isinstance(row, list) or not all(isinstance(a, dict) and isinstance(a.get("apartment"), str)
                                                    and isinstance(a.get("rings", []), list) for a in row):
                out.append(f"search.building.storeys[{k}]: must be a list of {{apartment, rings}}.")
                break
    it = s.get("interiors")
    if not isinstance(it, dict) or not all(isinstance(k, str) and "|" in k and isinstance(v, dict)
                                           and isinstance(v.get("rooms", []), list) and isinstance(v.get("appliances", []), list)
                                           for k, v in it.items()):
        out.append("search.interiors: must be {\"<apartment>|<candidate>\": {rooms, appliances}}.")
    if s.get("params") is not None and not isinstance(s.get("params"), dict):
        out.append("search.params: must be an object or null.")
    # H364 (IN132): every chosen criterion's share, the candidates' costs and the criteria's smallest first values
    w = s.get("weights")
    if w is not None and (not isinstance(w, dict) or not w or not all(isinstance(k, str) and _num(v) and 0 <= v <= 100 for k, v in w.items())
                          or abs(sum(w.values()) - 100) > 1e-6):
        out.append(f"search.weights: must be {{criterion: share 0..100}} summing to 100, is {w!r}.")
    m = s.get("measures")
    if m is not None and (not isinstance(m, dict) or not all(isinstance(k, str) and "|" in k and isinstance(v, dict)
                                                          and all(isinstance(c, str) and (x is None or _num(x)) for c, x in v.items())
                                                          for k, v in m.items())):
        out.append("search.measures: must be {\"<apartment>|<candidate>\": {criterion: cost or null}}.")
    f = s.get("floors")
    if f is not None and (not isinstance(f, dict) or not all(isinstance(k, str) and _num(v) and v > 0 for k, v in f.items())):
        out.append("search.floors: must be {criterion: a number above 0}.")
    return out


# --------------------------------------------------------------------------- result

def _measure_problems(name: str, m) -> list[str]:
    if m is None:
        return []
    if not isinstance(m, dict):
        return [f"measures.{name}: must be an object or null."]
    miss = [k for k in MEASURE_KEYS if not _num(m.get(k))]
    return [f"measures.{name}: {miss[0]} is missing or not a number."] if miss else []


def _slab_problems(where: str, cells) -> list[str]:
    if not isinstance(cells, list):
        return [f"{where}: must be a list."]
    for c in cells:
        if not (isinstance(c, dict) and _num(c.get("x")) and _num(c.get("y")) and _num(c.get("util"))
                and isinstance(c.get("excluded"), bool)):
            return [f"{where}: cell {c!r} is not {{x, y, util, excluded}}."]
    return []


def result_problems(doc) -> list[str]:
    """Every problem of a result, one sentence each naming the field (and the unit or storey); [] when it is valid."""
    if not isinstance(doc, dict):
        return ["result: must be an object."]
    out = []
    if doc.get("format") != RESULT:
        out.append(f"format: must be '{RESULT}', is {doc.get('format')!r}.")
    eng = doc.get("engine")
    if not isinstance(eng, dict) or not all(isinstance(eng.get(k), str) for k in ("name", "manifest", "device", "torch")):
        out.append("engine: must be {name, manifest, device, torch}, all texts.")
    done = doc.get("stages_done")
    if not isinstance(done, list) or any(s not in STAGES for s in done):
        out.append(f"stages_done: {done!r} must list stages of {list(STAGES)}.")
        done = []
    to = doc.get("timed_out")
    if not isinstance(to, list) or any(s not in done for s in to):
        out.append(f"timed_out: {to!r} must list stages of stages_done.")
    sec = doc.get("seconds")
    if not isinstance(sec, dict) or not all(_num(v) for v in sec.values()):
        out.append("seconds: must be an object {stage: seconds}.")
    ms = doc.get("measures")
    if not isinstance(ms, dict) or set(ms) != set(MEASURE_STAGES):
        out.append(f"measures: must have exactly the keys {list(MEASURE_STAGES)}.")
    else:
        for k in MEASURE_STAGES:
            out += _measure_problems(k, ms[k])
        if ms["outline"] is None:
            out.append("measures.outline: must not be null.")
        for k, st in STAGE_OF_MEASURE.items():
            if (ms[k] is None) == (st in done):
                out.append(f"measures.{k}: must be {'set' if st in done else 'null'} since stage {st!r} "
                           f"{'ran' if st in done else 'did not run'}.")
    units = doc.get("units")
    if not isinstance(units, list):
        out.append("units: must be a list.")
        units = []
    for i, u in enumerate(units):
        who = _uname(i, u)
        if not isinstance(u, dict) or not isinstance(u.get("unit"), str) or not _int(u.get("storey")):
            out.append(f"{who}: must have unit (text) and storey (whole number).")
            continue
        ch, rs, od = u.get("chosen"), u.get("reason"), u.get("order")
        if ch is None and rs is None:
            out.append(f"{who}: chosen is null without a reason.")
        elif ch is not None and rs is not None:
            out.append(f"{who}: chosen {ch!r} and reason {rs!r} are both set.")
        elif ch is not None and not isinstance(ch, str):
            out.append(f"{who}: chosen must be a candidate id or null.")
        elif rs is not None and rs not in REASONS:
            out.append(f"{who}: reason {rs!r} is not one of {list(REASONS)}.")
        if ch is not None and not (_int(od) and od >= 1):
            out.append(f"{who}: order must be the placement number (1, 2, ...) of the chosen interior.")
        if ch is None and od is not None:
            out.append(f"{who}: order must be null when nothing is chosen.")
    storeys = doc.get("storeys")
    if not isinstance(storeys, list):
        out.append("storeys: must be a list.")
        storeys = []
    for s in storeys:
        if not isinstance(s, dict) or not _int(s.get("storey")):
            out.append(f"storeys: entry {str(s)[:60]} has no storey number.")
            continue
        where = f"storeys[{s['storey']}]"
        walls = s.get("walls")
        if not isinstance(walls, list):
            out.append(f"{where}.walls: must be a list.")
        else:
            for w in walls:
                p = _wall_problem(w)
                if p:
                    out.append(f"{where}.walls: {p}")
                    break
        out += _slab_problems(f"{where}.slab", s.get("slab"))
    roof = doc.get("roof")
    if not isinstance(roof, dict):
        out.append("roof: must be {slab: [...]}.")
    else:
        out += _slab_problems("roof.slab", roof.get("slab"))
    th = doc.get("thinning")
    if "thin" in done and not (isinstance(th, dict) and all(_num(th.get(k)) for k in THINNING_KEYS)):
        out.append(f"thinning: must be {{{', '.join(THINNING_KEYS)}}} since stage 'thin' ran.")
    if "thin" not in done and th is not None:
        out.append("thinning: must be null since stage 'thin' did not run.")
    rl = doc.get("reloop")
    if rl is not None and not isinstance(rl, dict):
        out.append("reloop: must be an object or null.")
    tr = doc.get("trace")
    if not isinstance(tr, list) or not all(_num(v) for v in tr):
        out.append("trace: must be a list of numbers.")
    wr = doc.get("warnings")
    if not isinstance(wr, list) or not all(isinstance(v, str) for v in wr):
        out.append("warnings: must be a list of texts.")
    return out


def _wall_problem(w) -> str | None:
    if not isinstance(w, dict) or not _point(w.get("a")) or not _point(w.get("b")):
        return f"side {str(w)[:80]} has no end points a and b [x, y]."
    (ax, ay), (bx, by) = w["a"], w["b"]
    dx, dy = abs(bx - ax), abs(by - ay)
    if min(dx, dy) > 1e-6 or abs(max(dx, dy) - GRID) > 1e-6:
        return f"side {w['a']} to {w['b']} is not one grid side ({GRID} m along x or y)."
    if w.get("kind") not in WALL_KINDS:
        return f"side {w['a']} to {w['b']}: kind {w.get('kind')!r} is not one of {list(WALL_KINDS)}."
    lb, ut = w.get("load_bearing"), w.get("util")
    if not isinstance(lb, bool):
        return f"side {w['a']} to {w['b']}: load_bearing must be true or false."
    if not lb and w["kind"] != "interior":
        return f"side {w['a']} to {w['b']}: only an interior side can be not carrying."
    if not lb and ut is not None:
        return f"side {w['a']} to {w['b']}: does not carry but has util {ut!r} (must be null)."
    if lb and not _num(ut):
        return f"side {w['a']} to {w['b']}: carries but util {ut!r} is not a number."
    return None
