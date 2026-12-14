"""Family `plan2`: the access graph measures of the plan's model M2, per placement (docs/open_walls.md sections 3.1,
3.3 and 3.4; package P1a, handover H116; decisions AP41, AP43, AP44). Paths in `paths.json` (`room.plan2.*`,
`apartment.plan2.*`).

Reads the drawing placed by the placement's symmetry (`doors.placed_layout`; `open` and `walls` mirrored as the doors
are, `stc.plan2.mirror`), lifted (`stc.plan2.lift`, `lift@1`: an Open kitchen is a Kitchen with room lines along its
whole boundary with the Living room or Studio) and read into side states (`stc.plan2.read`), and the placement's geom
record for what the cells give: the rooms (chars with cells), the entrance room (G14) and the entrance point. geom, qual
and furn are not changed: their stored lines keep their versions (open_walls.md 3.5).

Doors (decision of H116 on legacy point doors). A door is a door piece (`stc.plan2.door_pieces`: a straight run of
door sides with one entry room and one `from`) or a legacy point door (an entry on no cell side,
`stc.plan2.point_doors`). The lift leaves point doors as they are (open_walls.md 1.4; moving a door makes a new drawing,
decision AR24). A door joins the two rooms it names when its middle (the mean of its entries' points, geom's
`point_m`) lies on a straight run of the boundary the two rooms share, the run at least 2 grids long and the middle at
least 0.75 grid from both its ends: E12's door check, exactly as geom reads it (`usable`, the run found by
`geom._hit_run`). So every committed placement is read as geom reads it today. A door of 2 or more sides on the boundary
of the two rooms it names always passes; a door of one entry (a point, or one side) is judged as a point door (DOOR
version 1). A door that does not join is listed with the reason and is no edge.

The access graph: nodes the rooms and the entrance; edges the entrance door (into geom's entrance room, 1 door), every
joining door (1 door) and every pair of rooms joined by openings (0 doors; one edge however many pieces). From it:

- reached: a path from the entrance, whatever rooms it passes (app check REACH 1);
- reached through circulation: a path whose inner rooms are all hubs (hall, living room, studio; E10 `rules.HUBS`),
  through doors or openings (R8 5); `entrance_into_hub` beside it;
- the tree: per room the shortest path by doors (openings free), ties to the fewest steps, then a hub parent, then the
  parent's letter (the entrance first); between edges from one parent a door before an opening, a door entering the
  room (its `room`) before one leaving it, then the last door (as geom keeps the last door of a room); `entered_from`,
  `entered_by`;
- door depth: the doors on that path (the entry room 1; an opening adds nothing), with the privacy summary of
  `metrics.privacy_depths` (living depth, bedroom depths, gradient);
- spaces: rooms joined by openings;
- separation: a sleeping room is separated when its space holds no day room and some path from the entrance reaches it
  without passing a room whose space holds a day room or another sleeping room;
- walk-through: a reached room counts when every path to it passes a room whose space holds a habitable room and is not
  its own space;
- sleeping rooms beside the day zone: a sleeping room sharing a side (wall, door or opening) with a day room, the rooms
  joined by an opening named beside;
- interior wall length: wall and door sides between two rooms plus free walls (doors count as wall), room lines left
  out, the open and free wall lengths beside it;
- the open kitchen kind (open_walls.md 2.4): a Kitchen is open when its longest straight opening toward a Living room
  or Studio is at least 4 grids (E10 `rules.OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS`, today's R10);
- per room its doors and openings; the doors, openings and free walls of the plan; whether the graph is a tree;
- the Furnisher's door points (open_walls.md section 4): per room in letter order the point of the edge the tree enters
  it by (the entrance point, the door's point, the middle of the pair's longest opening), then every other joining
  door and every other opened pair, so a plan whose tree is geom's door tree D01 gives today's request.

The clear room (decision AP49, studio-next/WALLS_FURNITURE.md 4.2, handover H127): per room the room inside the walls of
the panel `panel_m` (`stc.plan2.clear_parts`, the tools' `PANEL_M` by default, recorded in the apartment's `panel_m`):
`clear_area_m2` its floor, `clear_rect_m` the sides of its bounding rectangle, `clear_aspect` their ratio (the longer
over the shorter), `clear_width_m` the side of the largest square such that every point of the clear room lies in such
a square inside it (exact, `clear_width`; at most 8 grids, 5 m, as geom's `min_width_grids`; a step of half a panel
where an open side continues a wall's line is not a narrow part, `width_parts`), `clear_width_grids` the same in grid
steps; the apartment's `clear_area_m2` the sum. A panel of 0 gives geom's area, bounding rectangle, aspect and `min_width_grids` (the cells).

Daylight per space and the free wall passage are package P1b.
"""
from __future__ import annotations

import heapq
import json
from collections import defaultdict

from ... import plan2 as P
from ...archive import doors as D
from . import geom as GM
from . import topology as TP
from . import versioning as V

FAMILY = "plan2"
G = 0.625
CELL_AREA = G * G
# own code since rebuild R3 (before: E12 check.py, E10 filters, rules, config, E13 occupancy)
CORE = ("roomcheck", "room_filters", "room_rules", "room_config", "occupancy")
DAY = ("Living room", "Studio", "Kitchen")            # tools.DAY without the Open kitchen (the lift has none)
SLEEP = ("Bedroom", "Children")                       # metrics.SLEEP_ROOMS, tools.SLEEP
LIVING = ("Living room", "Studio")                    # metrics.LIVING_ROOMS; the rooms an open kitchen opens onto
DOOR_END_MIN = 0.75                                   # geom: a door's middle at least 0.75 grid from the run's ends
ENTRANCE = "entrance"


def pins() -> dict:
    return V.pin_set(FAMILY, {"plan2.py": __file__, "plan2_model.py": P.__file__, "geom.py": GM.__file__, "doors.py": D.__file__,
                              "topology.py": TP.__file__, **V.core_files(*CORE)},
                     {"reads": {"geom": GM.version()}, "lift": P.LIFT, "panel_m": P.PANEL_M})


def version() -> str:
    return V.version_id(pins())


# ---- the plan of a placement -------------------------------------------------------------------------------------

def placed_plan(doc: dict, sym: str) -> dict:
    """The drawing as placed under `sym` (the shape's frame), lifted: {grid, legend, doors[, open, walls]}. The vendored
    `transform_layout` passes `open` and `walls` through unchanged (open_walls.md 1.5), so they are mirrored here."""
    lay = D.placed_layout(doc, sym)
    plan = {"grid": lay["grid"], "legend": lay["legend"], "doors": lay["doors"]}
    src = doc["layout"]
    if P.is_format2(src):
        mir = P.mirror({"grid": list(src["grid"]), "legend": dict(src.get("legend") or {}), "doors": [],
                        "open": list(src.get("open") or []), "walls": list(src.get("walls") or [])}, sym, doc["W"], doc["H"])
        plan["open"], plan["walls"] = mir["open"], mir["walls"]
    return P.lift(plan)


def _pair_runs(m: P.Model, T, keep) -> dict:
    """{(a, b): runs} of the sides between two rooms a < b that `keep(side)` accepts, collected as geom's G12 collects
    them (cells in grid order, each cell's right side, then its top side) and joined by `filters.runs`, so the run order
    (the order of ties) is geom's."""
    by = defaultdict(list)
    for (x, y) in m.cells():
        a = m.at((x, y))
        for dx, dy in ((1, 0), (0, 1)):
            b = m.at((x + dx, y + dy))
            if b in (P.OUT, a):
                continue
            s = ("v", x + 1, y) if dx == 1 else ("h", y + 1, x)
            if keep(s):
                by[tuple(sorted((a, b)))].append(s)
    return {k: T.runs(v) for k, v in by.items()}


def _run_len(rn) -> int:
    return rn[3] - rn[2]


def _longest(runs):
    """The first longest run (geom's `max(rs, key=...)`)."""
    return max(runs, key=_run_len)


# ---- the clear room (AP49) -------------------------------------------------------------------------------------------

_EPS = 1e-9


def _runs_of(sorted_ks) -> list:
    """Maximal runs of consecutive integers: [(first, last)]."""
    out = []
    for k in sorted_ks:
        if out and k == out[-1][1] + 1:
            out[-1][1] = k
        else:
            out.append([k, k])
    return [tuple(r) for r in out]


def _merge(iv) -> list:
    """Closed intervals merged where they touch or overlap."""
    out = []
    for a, b in sorted(iv):
        if out and a <= out[-1][1] + _EPS:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def clear_width(cp: dict) -> float:
    """The clear width of a clear room (`stc.plan2.clear_parts` `cp`), in grid units: the side of the largest square such
    that every point of the room lies in a square of that side wholly inside the room, its sides along the grid (the
    criterion `min-room-width`). Exact: the room must equal its opening by the square (erosion, then dilation, each by a
    horizontal and a vertical segment of the square's side), checked on the parts' own grid; the answer is one of the
    distances between two of its lines, found by bisection (a square that fits gives every smaller one). 0 for an empty
    room."""
    n, h, parts = cp["n"], cp["h"], cp["parts"]
    if not parts:
        return 0.0

    def X(k):
        return P.part_line(k, n, h)
    rows: dict = {}
    for a, b in parts:
        rows.setdefault(b, []).append(a)
    rb = sorted(rows)
    runs = {b: [(X(a0), X(a1 + 1)) for a0, a1 in _runs_of(sorted(rows[b]))] for b in rb}
    ys = sorted({X(b) for b in rb} | {X(b + 1) for b in rb})
    xs = sorted({v for b in rb for iv in runs[b] for v in iv})
    cands = sorted({round(q - p, 9) for vs in (xs, ys) for i, p in enumerate(vs) for q in vs[i + 1:]})

    def fits(w: float) -> bool:
        e1 = {b: [(p, q - w) for p, q in runs[b] if q - p >= w - _EPS] for b in rb}
        bps = sorted({v for b in rb for iv in e1[b] for v in iv})
        if not bps:
            return False
        samples = [(x, x, x) for x in bps] + [((x0 + x1) / 2, x0, x1) for x0, x1 in zip(bps, bps[1:]) if x1 - x0 > _EPS]
        cover: dict = {b: [] for b in rb}          # per part row: the x intervals the fitting squares cover there
        for x, lo, hi in samples:
            inn = [b for b in rb if any(p - _EPS <= x <= q + _EPS for p, q in e1[b])]
            for b0, b1 in _runs_of(inn):
                if X(b1 + 1) - X(b0) >= w - _EPS:
                    for b in range(b0, b1 + 1):
                        cover[b].append((lo, hi + w))
        for b in rb:
            got = _merge(cover[b])
            for p, q in runs[b]:
                if not any(a <= p + _EPS and q <= c + _EPS for a, c in got):
                    return False
        return True
    lo, hi = 0, len(cands) - 1
    best = 0.0
    while lo <= hi:
        mid = (lo + hi) // 2
        if fits(cands[mid]):
            best = cands[mid]
            lo = mid + 1
        else:
            hi = mid - 1
    return best


def stepped_open_sides(m: P.Model, ch: str, door_sides=None) -> list:
    """The open sides of room `ch` on a straight stretch of its outline (the room on the same side, no corner between)
    that holds a walled side too: there the clear outline steps by half a panel from the open part to the wall's face."""
    ds = m.door_sides() if door_sides is None else door_sides
    out = []
    for (x, y) in m.cells():
        if m.at((x, y)) != ch:
            continue
        for s, inner in ((("v", x, y), 1), (("v", x + 1, y), 0), (("h", y, x), 1), (("h", y + 1, x), 0)):
            if P.state(m, s, ds) != "open":
                continue
            kind, line, pos = s

            def boundary(k, kind=kind, line=line, inner=inner):
                q = (kind, line, k)
                a, b = P.cells_of(q)
                mine, other = (b, a) if inner else (a, b)
                return m.at(mine) == ch and m.at(other) != ch, q
            run = [s]
            for step in (1, -1):
                k = pos + step
                while True:
                    ok, q = boundary(k)
                    if not ok:
                        break
                    run.append(q)
                    k += step
            if any(P.state(m, q, ds) in P.WALLED for q in run):
                out.append(s)
    return out


def width_parts(m: P.Model, ch: str, panel_m: float) -> dict:
    """The clear room of `ch` for its width: a step of half a panel where an open side continues a walled side's line is
    not a narrow part of the room, so there the open part is taken at the wall's face (`stepped_open_sides`); the rest
    as `stc.plan2.clear_parts`."""
    st = stepped_open_sides(m, ch)
    return P.clear_parts(P.with_states(m, {"wall": st}) if st else m, ch, panel_m)


def clear_measures(m: P.Model, chars, panel_m=None) -> dict:
    """{char: {clear_area_m2, clear_rect_m, clear_aspect, clear_width_m, clear_width_grids}} of the rooms `chars` of the
    model `m` (the placed, lifted plan) inside the walls of the panel `panel_m` (default the tools' `PANEL_M`)."""
    pm = P.PANEL_M if panel_m is None else panel_m
    ds = m.door_sides()
    jn = P.joints(m, ds)
    out = {}
    for c in chars:
        cr = P.clear_room(m, c, pm, ds, jn)
        bb = cr["bbox"]
        if bb is None:
            out[c] = {"clear_area_m2": 0.0, "clear_rect_m": None, "clear_aspect": None, "clear_width_m": 0.0, "clear_width_grids": 0.0}
            continue
        wg, hg = bb[2] - bb[0], bb[3] - bb[1]
        cw = min(clear_width(width_parts(m, c, pm)), float(GM.MAX_K))    # as the cells' width, at most 8 grids (5 m)
        out[c] = {"clear_area_m2": cr["area_m2"], "clear_rect_m": [round(wg * G, 6), round(hg * G, 6)],
                  "clear_aspect": round(max(wg, hg) / min(wg, hg), 6), "clear_width_m": round(cw * G, 6),
                  "clear_width_grids": round(cw, 6)}
    return out


def clear_cell_areas(m: P.Model, ch: str, panel_m=None, door_sides=None, joint_points=None) -> dict:
    """{cell: its floor inside the walls in m²} of room `ch` (the grid squares the daylight measures count)."""
    pm = P.PANEL_M if panel_m is None else panel_m
    cp = P.clear_parts(m, ch, pm, door_sides, joint_points)
    n, h = cp["n"], cp["h"]
    out: dict = {}
    for a, b in cp["parts"]:
        c = (a // n, b // n)
        out[c] = out.get(c, 0.0) + P.part_size(a, n, h) * P.part_size(b, n, h) * CELL_AREA
    return out


# ---- the measure -----------------------------------------------------------------------------------------------------

def measure(doc: dict, shape: dict, sym: str, g: dict, panel_m=None) -> dict:
    """The plan2 record of one placement (without pl_id and version); `g` is its geom record; the clear room inside the
    panel `panel_m` (default the tools' `PANEL_M`)."""
    panel = P.PANEL_M if panel_m is None else panel_m
    rec = {"rooms": [], "apartment": {}, "not_computable": {}}
    if not g["parse"]["ok"]:
        rec["not_computable"] = {"rooms": "parse", "apartment": "parse"}
        return rec
    T = D.Toolkit.get()
    R = T.rules
    hubs, habitable = set(R.HUBS), set(R.HABITABLE)
    plan = placed_plan(doc, sym)
    m = P.read(plan)
    legend = m.legend
    chars = [r["char"] for r in g["rooms"]]                     # rooms with cells, sorted by char (geom)
    roomset = set(chars)
    typ = {c: legend[c] for c in chars}
    drawn_typ = {r["char"]: r["type"] for r in g["rooms"]}
    ap = g["apartment"]

    # doors: pieces and point doors, read as geom reads them
    shared = _pair_runs(m, T, lambda s: True)
    shared_d = {k: [list(rn) for rn in v] for k, v in shared.items()}
    doors = []
    for pc in P.door_pieces(m):
        if pc["entrance"]:
            continue
        doors.append({"kind": "piece", "room": pc["room"], "from": pc["from"], "entries": pc["entries"], "sides": pc["sides"],
                      "a": pc["a"], "b": pc["b"], "between": pc["rooms"]})
    for i in P.point_doors(m):
        e = m.doors[i]
        if P._is_entrance(e):
            continue
        doors.append({"kind": "point", "room": e.get("room"), "from": e.get("from"), "entries": [i], "sides": None,
                      "a": None, "b": None, "between": None})
    doors.sort(key=lambda d: d["entries"][0])
    for k, d in enumerate(doors):
        ats = []
        for i in d["entries"]:
            at = m.doors[i].get("at")
            ats.append([float(at[0]), float(at[1])] if isinstance(at, list) and len(at) == 2 and None not in at else None)
        good = [a for a in ats if a is not None]
        pt = [sum(a[0] for a in good) / len(good), sum(a[1] for a in good) / len(good)] if good else None
        rm, fr = d["room"], d["from"]
        known = rm in roomset and fr in roomset and rm != fr
        hit = GM._hit_run(shared_d, rm, fr, pt) if (known and pt is not None) else None
        why = None
        if not known:
            why = "names a room without cells or the same room twice"
        elif pt is None:
            why = "has no point"
        elif hit is None:
            why = f"lies on no boundary of {rm!r} and {fr!r}"
        else:
            p = pt[1] if hit[0] == "v" else pt[0]
            if _run_len(hit) < R.SHARED_EDGE_MIN_GRIDS:
                why = f"lies on a boundary of {_run_len(hit)} grid(s), shorter than {R.SHARED_EDGE_MIN_GRIDS}"
            elif p - hit[2] < DOOR_END_MIN or hit[3] - p < DOOR_END_MIN:
                why = f"lies closer than {DOOR_END_MIN} grid to the end of its boundary"
        d.update(index=k, point=pt, point_m=None if pt is None else [pt[0] * G, pt[1] * G], joins=why is None, why_not=why,
                 rooms=sorted([rm, fr]) if known else None)
        d.pop("between")

    # openings: the pieces, and per pair of rooms the longest straight opening (geom's run order)
    open_pieces = P.openings(m)
    open_runs = _pair_runs(m, T, lambda s: s in m.open)
    pairs_open = {}
    for k in sorted(open_runs):
        if k[0] not in roomset or k[1] not in roomset:
            continue
        best = _longest(open_runs[k])
        pairs_open[k] = {"rooms": list(k), "longest_grids": _run_len(best), "point_m": list(T.run_mid_m(best)),
                         "sides": sum(_run_len(rn) for rn in open_runs[k]), "pieces": len(open_runs[k])}
    fws = P.free_walls(m)

    # the open kitchen kind
    kitchen = {}
    for c in chars:
        if typ[c] != "Kitchen":
            continue
        toward = {}
        for (a, b), po in pairs_open.items():
            if c in (a, b):
                o = b if a == c else a
                if typ.get(o) in LIVING:
                    toward[o] = po["longest_grids"]
        onto = max(toward, key=lambda o: (toward[o], o)) if toward else None
        longest = toward[onto] if onto else 0
        kitchen[c] = {"kind": "open" if longest >= R.OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS else "closed",
                      "opening_grids": longest, "opens_onto": onto, "toward": dict(sorted(toward.items()))}

    # the graph
    entry = ap.get("entrance_room")
    nc = rec["not_computable"]
    edges = []          # (u, v, doors, kind, ref, point_m)
    if entry is None or entry not in roomset:
        nc["apartment.plan2.graph"] = "no entrance room (geom apartment.entrance_room not computable or not a room)"
    else:
        edges.append((ENTRANCE, entry, 1, "entrance", None, list(ap["entrance_point_m"]) if ap.get("entrance_point_m") else None))
    for d in doors:
        if d["joins"]:
            edges.append((d["room"], d["from"], 1, "door", d["index"], d["point_m"]))
    for k, po in pairs_open.items():
        edges.append((k[0], k[1], 0, "open", k, po["point_m"]))
    adj = defaultdict(list)
    for ei, (u, v, w, kind, ref, pm) in enumerate(edges):
        adj[u].append((v, w, ei))
        adj[v].append((u, w, ei))
    space_of = _spaces(chars, pairs_open)
    spaces = sorted({tuple(s) for s in space_of.values()})
    graph_ok = entry is not None and entry in roomset
    key, parent = ({}, {}) if not graph_ok else _tree(chars, typ, hubs, adj, edges, {d["index"]: d["room"] for d in doors})
    depth = {c: (key[c][0] if c in key else None) for c in chars}
    reached = {c: c in key for c in chars}
    circ = _circulation(entry, typ, hubs, adj) if graph_ok else set()

    def passes(target, ok_room) -> bool:
        """Some path from the entrance reaches `target` passing only rooms for which ok_room(room) holds."""
        seen, todo = set(), [ENTRANCE]
        while todo:
            u = todo.pop()
            for v, _w, _ei in adj[u]:
                if v == target:
                    return True
                if v in seen or v == ENTRANCE or not ok_room(v):
                    continue
                seen.add(v)
                todo.append(v)
        return False

    def holds(c, types) -> bool:
        return any(typ.get(o) in types for o in space_of[c])

    sleepers = [c for c in chars if typ[c] in SLEEP]
    separated = {}
    for s in sleepers:
        if not graph_ok:
            separated[s] = None
            continue
        own_day = holds(s, DAY)
        separated[s] = bool(not own_day and passes(s, lambda r, s=s: not holds(r, DAY) and not any(
            typ.get(o) in SLEEP and o != s for o in space_of[r])))
    walk = {}
    for c in chars:
        if not graph_ok or not reached[c]:
            walk[c] = False if graph_ok else None
            continue
        walk[c] = not passes(c, lambda r, c=c: space_of[r] == space_of[c] or not holds(r, habitable))
    # sleeping rooms beside the day zone (every shared side counts; the rooms joined by an opening named beside)
    beside, beside_open = {}, {}
    for s in sleepers:
        nb = sorted(o for (a, b) in shared if s in (a, b) for o in [b if a == s else a] if typ.get(o) in DAY)
        if nb:
            beside[s] = nb
            op = sorted(o for (a, b) in pairs_open if s in (a, b) for o in [b if a == s else a] if typ.get(o) in DAY)
            if op:
                beside_open[s] = op
    # interior wall length
    n_wall = n_open = n_free = 0
    ds = m.door_sides()
    for sd in m.sides():
        a, b = P.cells_of(sd)
        la, lb = m.at(a), m.at(b)
        if P.OUT in (la, lb):
            continue
        st = P.state(m, sd, ds)
        if la != lb:
            if st == "open":
                n_open += 1
            else:
                n_wall += 1
        elif st == "wall":
            n_free += 1
    area = ap["cells"] * CELL_AREA
    L = (n_wall + n_free) * G
    # privacy (metrics.privacy_depths on the tree)
    living = [depth[c] for c in chars if typ[c] in LIVING and depth[c] is not None]
    living_depth = min(living) if living else None
    beds = {c: depth[c] for c in chars if typ[c] in SLEEP}
    bvals = [v for v in beds.values() if v is not None]
    grad = None if (not beds or living_depth is None) else (len(bvals) == len(beds) and all(v > living_depth for v in bvals))
    # per room: doors and openings
    rows = []
    for c in chars:
        mine = [d for d in doors if d["joins"] and c in (d["room"], d["from"])]
        n_entr = 1 if (graph_ok and c == entry) else 0
        entering = sum(1 for d in mine if d["room"] == c) + n_entr
        op = [po for k, po in pairs_open.items() if c in k]
        pe = parent.get(c)
        rows.append({
            "char": c, "type": typ[c], "type_drawn": drawn_typ.get(c), "space": list(space_of[c]),
            "kitchen_kind": kitchen[c]["kind"] if c in kitchen else None,
            "n_doors": len(mine) + n_entr, "n_doors_entering": entering, "door_sides": [d["sides"] for d in mine],
            "doors": [d["index"] for d in mine],
            "n_openings": sum(1 for po in open_pieces if c in po["rooms"]), "open_sides": sum(po["sides"] for po in op),
            "open_to": sorted(o for k in pairs_open if c in k for o in k if o != c),
            "reached": reached[c] if graph_ok else None, "reached_through_circulation": (c in circ) if graph_ok else None,
            "entered_from": None if pe is None else pe["from"], "entered_by": None if pe is None else pe["by"],
            "entered_by_door": None if pe is None else pe["door"], "entry_point_m": None if pe is None else pe["point_m"],
            "door_depth": depth[c] if graph_ok else None,
            "separated": separated.get(c) if typ[c] in SLEEP else None,
            "walk_through": walk[c],
            "beside_day": beside.get(c, []) if typ[c] in SLEEP else None,
            "beside_day_open": beside_open.get(c, []) if typ[c] in SLEEP else None,
        })
    clear = clear_measures(m, chars, panel)
    for r in rows:
        r.update(clear[r["char"]])
    by_room = {r["char"]: r for r in rows}
    n_conn = (1 if graph_ok else 0) + sum(1 for d in doors if d["joins"]) + len(pairs_open)
    furn_points = _furnisher_points(chars, parent, edges) if graph_ok else None
    sep_vals = [v for v in separated.values() if v is not None]
    apt = {
        "entrance_room": entry if graph_ok else None, "entrance_into_hub": (typ[entry] in hubs) if graph_ok else None,
        "n_rooms": len(chars), "lift": P.LIFT,
        "n_doors": sum(1 for d in doors if d["joins"]), "doors_not_joining": [d["index"] for d in doors if not d["joins"]],
        "doors": doors, "openings": open_pieces, "open_pairs": list(pairs_open.values()), "free_walls": fws,
        "n_openings": len(open_pieces), "open_m": n_open * G, "n_free_walls": len(fws), "free_wall_m": n_free * G,
        "spaces": [list(s) for s in spaces],
        "unreached": sorted(c for c in chars if graph_ok and not reached[c]) if graph_ok else None,
        "reached_all": all(reached.values()) if graph_ok else None,
        "not_reached_through_circulation": sorted(c for c in chars if c not in circ) if graph_ok else None,
        "reached_all_through_circulation": (graph_ok and typ[entry] in hubs and all(c in circ for c in chars)) if graph_ok else None,
        "graph_is_tree": (all(reached.values()) and n_conn == len(chars)) if graph_ok else None,
        "n_connections": n_conn if graph_ok else None,
        "rooms_with_several_doors": sorted(c for c, r in by_room.items() if r["n_doors_entering"] > 1),
        "tree": {c: by_room[c]["entered_from"] for c in chars} if graph_ok else None,
        "privacy": {"living_depth": living_depth, "bedroom_depths": beds, "n_bedrooms": len(beds),
                    "bedroom_depth_min": min(bvals) if bvals else None,
                    "bedroom_depth_mean": round(sum(bvals) / len(bvals), 4) if bvals else None,
                    "bedroom_depth_max": max(bvals) if bvals else None, "privacy_gradient": grad,
                    "unreachable_rooms": sorted(c for c in chars if depth[c] is None)} if graph_ok else None,
        "n_sleep_rooms": len(sleepers),
        "separation_clean": (all(sep_vals) if sleepers else None) if graph_ok else None,
        "not_separated": sorted(s for s, v in separated.items() if v is False),
        "walk_through_rooms": sorted(c for c, v in walk.items() if v), "n_walk_through": sum(1 for v in walk.values() if v),
        "sleeping_beside_day": beside, "sleeping_beside_day_open": beside_open, "n_sleeping_beside_day": len(beside),
        "interior_wall_m": L, "interior_wall_m_per_m2": L / area if area else None, "interior_wall_sides": n_wall + n_free,
        "open_sides": n_open, "free_wall_sides": n_free,
        "kitchens": kitchen, "open_kitchens": sorted(c for c, k in kitchen.items() if k["kind"] == "open"),
        "furnisher_doors_m": furn_points,
        "panel_m": panel, "clear_area_m2": round(sum(clear[c]["clear_area_m2"] for c in chars), 6),
    }
    if not graph_ok:
        for k in ("tree", "privacy", "separation_clean", "unreached", "reached_all", "graph_is_tree"):
            nc.setdefault(f"apartment.plan2.{k}", nc["apartment.plan2.graph"])
    rec["rooms"] = rows
    rec["apartment"] = apt
    return rec


def _spaces(chars, pairs_open) -> dict:
    """{room: the sorted rooms of its space} (rooms joined by openings)."""
    up = {c: c for c in chars}

    def find(c):
        while up[c] != c:
            up[c] = up[up[c]]
            c = up[c]
        return c
    for a, b in pairs_open:
        ra, rb = find(a), find(b)
        if ra != rb:
            up[max(ra, rb)] = min(ra, rb)
    groups = defaultdict(list)
    for c in chars:
        groups[find(c)].append(c)
    return {c: tuple(sorted(groups[find(c)])) for c in chars}


def _tree(chars, typ, hubs, adj, edges, doors_room):
    """Shortest paths from the entrance by (doors, steps); the parent among the tied predecessors: a hub first, then the
    smaller letter (the entrance first); between edges from one parent a door before an opening, a door entering the room
    (its `room`) before one leaving it, then the last door in door order (geom keeps the last door of a room). Returns
    ({room: (doors, steps)}, {room: {from, by, door, point_m, edge}})."""
    key = {ENTRANCE: (0, 0)}
    heap = [((0, 0), ENTRANCE)]
    while heap:
        k, u = heapq.heappop(heap)
        if key.get(u) != k:
            continue
        for v, w, _ei in adj[u]:
            nk = (k[0] + w, k[1] + 1)
            if v not in key or nk < key[v]:
                key[v] = nk
                heapq.heappush(heap, (nk, v))
    parent = {}
    for c in chars:
        if c not in key:
            continue
        best = None
        for u, w, ei in adj[c]:
            if u not in key or (key[u][0] + w, key[u][1] + 1) != key[c]:
                continue
            e = edges[ei]
            door = e[3] == "door"
            rank = (0 if u == ENTRANCE else 1, 0 if typ.get(u) in hubs else 1, "" if u == ENTRANCE else u, 0 if door else 1,
                    0 if (door and doors_room[e[4]] == c) else 1, -e[4] if door else 0, ei)
            if best is None or rank < best[0]:
                best = (rank, u, e, ei)
        _r, u, e, ei = best
        parent[c] = {"from": u, "by": e[3], "door": e[4] if e[3] == "door" else None, "point_m": e[5], "edge": ei}
    del key[ENTRANCE]
    return key, parent


def _circulation(entry, typ, hubs, adj) -> set:
    """The rooms reached from the entrance on a path whose inner rooms are all hubs."""
    seen = {entry}
    todo = [entry]
    while todo:
        u = todo.pop()
        if typ.get(u) not in hubs:
            continue
        for v, _w, _ei in adj[u]:
            if v != ENTRANCE and v not in seen:
                seen.add(v)
                todo.append(v)
    return seen


def _furnisher_points(chars, parent, edges) -> list:
    """The door points of the Furnisher request: per room in letter order the point of its tree edge, then every other
    joining door (door order) and every other opened pair (pair order): [{point_m, edge, room}]."""
    out, used = [], set()
    for c in chars:
        pe = parent.get(c)
        if pe is None:
            continue
        used.add(pe["edge"])
        e = edges[pe["edge"]]
        if e[5] is not None:
            out.append({"point_m": e[5], "edge": _edge_name(e), "room": c})
    for ei, e in enumerate(edges):
        if ei in used or e[3] == "entrance" or e[5] is None:
            continue
        out.append({"point_m": e[5], "edge": _edge_name(e), "room": None})
    return out


def _edge_name(e) -> str:
    if e[3] == "entrance":
        return "entrance"
    if e[3] == "door":
        return f"door {e[4]}"
    return f"open {e[4][0]}-{e[4][1]}"


def record(pl: str, measured_hash: str, drawn_hash: str, shape: dict, sym: str, doc: dict, g: dict, ver: str, panel_m=None) -> dict:
    r = measure(doc, shape, sym, g, panel_m)
    return {"pl_id": pl, "hash": measured_hash, "drawn_hash": drawn_hash, "shape_id": shape["shape_id"], "sym": sym,
            "family": FAMILY, "version": ver, **r}


def run_many(items: list[dict], ver: str | None = None) -> list[dict]:
    """plan2 records of many placements (items: {pl_id, hash, drawn_hash, doc, shape, sym, g}), in item order."""
    ver = ver or version()
    return [record(it["pl_id"], it["hash"], it["drawn_hash"], it["shape"], it["sym"], it["doc"], it["g"], ver) for it in items]


def attach(m: dict, rec: dict | None) -> dict:
    """Merge a plan2 record into a measure dict (a geom record) for the rule evaluator: each room's fields under
    `room.plan2`, the apartment's under `apartment.plan2` (names of geom and qual are not touched)."""
    if rec is None:
        return m
    by = {r["char"]: r for r in rec["rooms"]}
    for r in m.get("rooms") or []:
        q = by.get(r["char"])
        r["plan2"] = None if q is None else {k: v for k, v in q.items() if k != "char"}
    m.setdefault("apartment", {})["plan2"] = rec["apartment"] or None
    nc = m.setdefault("not_computable", {})
    for k, v in rec.get("not_computable", {}).items():
        nc.setdefault(k if k.startswith(("apartment.", "room.")) else f"{k}.plan2", v)
    return m


def dumps(rec: dict) -> str:
    return json.dumps(rec, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
