"""Layouts of the layout generator (Apartment_Generators v0.5.0) turned into placed plans of a studio brief (G1).

One result of the layout service (apps/layout/INTERFACE.md: `labels64`, base64 of 64 x 64 uint8, row-major, the
engine's labels; `grid.world_to_model`, the 3 x 3 matrix from world metres to the engine's local metres; `seed`;
`identity`) and the studio brief of the apartment it was generated for give one plan in the cell form the studio judges
(`stc.floorplan.reuse.placements` gives the same form): {shape_id, variant, concept, legend, grid, doors, source,
adapted_from}, in the brief's own frame, 0.625 m cells. Or a rejection with a short reason code. Nothing here writes.

The frame. A cell (i, j) of the brief has its centre at the grid point (i + 0.5, j + 0.5); the brief's
`extra.canonical_frame` {sx, sy, ox, oy} maps a grid point (x, y) to the world point (sx (x G + ox), sy (y G + oy));
`world_to_model` maps it to the engine's local metres (xl, yl); the engine's cell is column floor(xl / G), row
63 - floor(yl / G) (`webapp/raster.py`: row = 63 - y_cell). Every cell of the brief is read there; whatever the engine
put outside the brief's cells (a balcony outside the outline) is dropped and counted.

The labels (`inference/sampling.py`, `resources/palette.json`): 0 background, 1 balcony, 2 storeroom, 3 corridor,
4 living room, 5 kitchen, 6 to 9 bathroom 1 to 4, 10 to 15 bedroom 1 to 6. The rules (2026-12-12):

- Rooms. As the engine counts them (`evaluation/instances.normalize`): every 4-connected piece of one label with at
  least `MIN_CELLS` cells inside the brief is one room; two such pieces of one label are two rooms.
- Specks. A piece of fewer than `MIN_CELLS` cells, and every background cell inside the brief (as 4-connected pieces), is
  given to the room it shares the most cell sides with (ties: the larger room, then the first in reading order);
  repeated until every cell has a room. A speck that touches no room is a rejection (`speck_isolated`).
- Types. living room: `Living room` (`Studio` in a 1-room apartment, the studio's type for it); kitchen: `Kitchen`
  (separate kitchen), but `Open kitchen` (no door) when it shares a straight wall of at least 2 cell sides (1.25 m) with
  the living room or studio (2026-12-12); bathroom: `Bathroom`; corridor: `Corridor` (hall); bedroom: the
  largest `Bedroom`, every other `Children` (the table "Room types" asks for one bedroom and 1 to 3 children's rooms from
  3 rooms on; ties: the lower label); storeroom: the zone `Storage room`, balcony inside the outline: the zone `Loggia`
  (the zone rows of the table "Room types", `stc.floorplan.zones`; whether they are in force is the project's files'
  matter, judged later). The types are given after a repair (`repair=`), on the rooms as repaired.
- Entrance. Two consecutive sides of the brief's entrance (its default entrance first, then its entrance wall, the order
  of `reuse._entrance_pairs`, as an archive design is placed) whose cells both belong to one hub room (Corridor, Living
  room, Studio). None: `entrance_split` (no pair in one room), `entrance_not_into_hub` (only into other rooms),
  `no_entrance_wall`.
- Doors. The archive's door inference on cells (`stc.archive.door_inference`, through `stc.archive.doors.port_tree`, on
  the rooms without the zones, as the checker sees them: `zones.prepare`): which room is entered from which hub, on which
  shared wall. Each inferred door is placed as a 2-cell door (two consecutive side entries, the protocol's form) at the
  2-cell position nearest to the inferred point (`stc.archive.snap.nearest`). An Open kitchen gets no door. A room the
  inference cannot reach: `doors_unreachable`; a tree it cannot build: `doors_parse`. With `lenient_doors` (G2) a room
  the inference leaves unreached is entered from a reached room that is no hub (a kitchen, a bedroom), the longest
  straight shared wall first, so the plan is readable and the studio's checker names the broken access line instead of
  a rejection; only a room with no such wall at all stays `doors_unreachable`.
- Repair (G2, `repair=`): `stc.floorplan.generated_repair` moves cells between the rooms before the types, the entrance
  and the doors are given; it keeps the outline, the entrance's cells and the number of rooms, and every room one piece.
- Zones. A zone gets one 2-cell door from the room it prefers (`ZONE_ENTRY`) among those it shares a straight wall of
  2 or more cell sides with, else from any such room (the longest wall first); a zone without such a neighbour keeps no
  door (counted; the check then fails its entry).
"""
from __future__ import annotations

import base64
import math
from collections import Counter

G = 0.625
N = 64
MIN_CELLS = 4                     # the engine's MIN_COMPONENT: smaller pieces are specks
FAMILY = {0: "background", 1: "balcony", 2: "storeroom", 3: "corridor", 4: "living", 5: "kitchen",
          **{c: "bathroom" for c in range(6, 10)}, **{c: "bedroom" for c in range(10, 16)}}
ZONE_STORE = "Storage room"       # the zone row of the table "Room types" (criteria.md)
ZONE_BALCONY = "Loggia"
HUBS = ("Corridor", "Living room", "Studio")
HABITABLE = ("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen")
ZONE_ENTRY = {ZONE_BALCONY: ("Living room", "Studio"), ZONE_STORE: ("Corridor", "Living room", "Studio")}
LETTERS = "abcdefghijklmnopqrstuvwxyz"
FORMAT = "stc-generated-plan@1"

REASONS = {
    "no_frame": "the brief has no canonical frame (extra.canonical_frame)",
    "bad_labels": "the labels are not 64 x 64 values 0 to 15",
    "bad_matrix": "world_to_model is not a 3 x 3 matrix",
    "frame_out_of_grid": "a cell of the brief falls outside the engine's 64 x 64 grid",
    "frame_not_one_to_one": "two cells of the brief fall onto one engine cell",
    "speck_isolated": "a speck or unlabelled piece touches no room",
    "no_rooms": "no room of 4 or more cells inside the brief",
    "too_many_rooms": "more rooms than legend characters",
    "no_entrance_wall": "the brief has no entrance sides",
    "entrance_split": "no two consecutive entrance sides lie in one room",
    "entrance_not_into_hub": "the entrance opens only into rooms that are not a hall, living room or studio",
    "zone_enclosed": "a zone lies inside the rooms, so the rooms without it have a hole the tools cannot read",
    "doors_parse": "the door inference cannot read the plan",
    "doors_unreachable": "the door inference reaches not every room from the entrance",
    "door_no_position": "an inferred door has no 2-cell position on its wall",
    "plan_form": "the plan is not in the protocol's cell form",
}


# ------------------------------------------------------------------------------------------------ inputs ---

def decode_labels(labels) -> list[list[int]]:
    """64 x 64 rows of ints from base64 (the service), bytes, or a nested sequence / numpy array."""
    if isinstance(labels, str):
        labels = base64.b64decode(labels)
    if isinstance(labels, (bytes, bytearray)):
        if len(labels) != N * N:
            raise ValueError(f"labels: {len(labels)} bytes, want {N * N}")
        return [list(labels[r * N:(r + 1) * N]) for r in range(N)]
    rows = [[int(v) for v in row] for row in (labels.tolist() if hasattr(labels, "tolist") else labels)]
    if len(rows) != N or any(len(r) != N for r in rows):
        raise ValueError("labels: not 64 x 64")
    return rows


def frame_of(brief: dict) -> dict | None:
    v = (((brief or {}).get("extra") or {}).get("canonical_frame") or {}).get("value")
    if not isinstance(v, dict) or any(not isinstance(v.get(k), (int, float)) for k in ("sx", "sy", "ox", "oy")):
        return None
    return {k: float(v[k]) for k in ("sx", "sy", "ox", "oy")}


def engine_cell(fr: dict, m, i: int, j: int, g: float = G) -> tuple[int, int]:
    """(row, col) of the engine's cell (always `G`) under the centre of the brief's cell (i, j) on its grid `g` (module
    text: the frame)."""
    x, y = (i + 0.5) * g, (j + 0.5) * g
    wx, wy = fr["sx"] * (x + fr["ox"]), fr["sy"] * (y + fr["oy"])
    xl = m[0][0] * wx + m[0][1] * wy + m[0][2]
    yl = m[1][0] * wx + m[1][1] * wy + m[1][2]
    return N - 1 - math.floor(yl / G), math.floor(xl / G)


def cell_map(brief: dict, world_to_model) -> dict:
    """{brief cell (i, j): engine (row, col)} for every cell of the brief, one engine cell each; a rejection (`_Reject`)
    when the brief has no frame, the matrix is malformed, or a cell falls outside the grid or onto another's cell."""
    from . import brief as B
    fr = frame_of(brief)
    if fr is None:
        raise _Reject("no_frame")
    m = world_to_model
    if not (isinstance(m, (list, tuple)) and len(m) == 3 and all(isinstance(r, (list, tuple)) and len(r) == 3 for r in m)):
        raise _Reject("bad_matrix")
    g = float(brief.get("grid_m") or G)
    _W, _H, cells = B.cells_of(brief)
    out = {}
    for (i, j) in sorted(cells):
        r, c = engine_cell(fr, m, i, j, g)
        if not (0 <= r < N and 0 <= c < N):
            raise _Reject("frame_out_of_grid", f"brief cell {(i, j)} -> engine cell {(r, c)}")
        out[(i, j)] = (r, c)
    if len(set(out.values())) != len(out):
        raise _Reject("frame_not_one_to_one", "two cells of the brief fall onto one engine cell")
    return out


class _Reject(Exception):
    def __init__(self, code: str, detail: str = "", doors: list | None = None):
        super().__init__(code)
        self.code, self.detail, self.doors = code, detail, doors


# ------------------------------------------------------------------------------------------------ rooms ---

STEPS = ((1, 0), (-1, 0), (0, 1), (0, -1))


def _pieces(cells: set) -> list[set]:
    out, seen = [], set()
    for c in sorted(cells):
        if c in seen:
            continue
        comp, stack = set(), [c]
        seen.add(c)
        while stack:
            x, y = stack.pop()
            comp.add((x, y))
            for dx, dy in STEPS:
                n = (x + dx, y + dy)
                if n in cells and n not in seen:
                    seen.add(n)
                    stack.append(n)
        out.append(comp)
    return out


def rooms_of(code_of: dict, counts: Counter) -> list[dict]:
    """Rooms [{code, family, cells}] from {cell: label} (module text: rooms and specks); counts the rules that fire."""
    by_code: dict = {}
    for c, v in code_of.items():
        by_code.setdefault(v, set()).add(c)
    rooms, specks = [], []
    for code in sorted(by_code):
        for p in _pieces(by_code[code]):
            if code != 0 and len(p) >= MIN_CELLS:
                rooms.append({"code": code, "family": FAMILY[code], "cells": p})
            else:
                specks.append((code, p))
    if not rooms:
        raise _Reject("no_rooms")
    fam_pieces = Counter(r["code"] for r in rooms)
    counts["label_split_into_rooms"] += sum(1 for v in fam_pieces.values() if v > 1)
    owner = {c: k for k, r in enumerate(rooms) for c in r["cells"]}
    for code, p in specks:
        counts["unlabelled_pieces" if code == 0 else "specks"] += 1
        counts["unlabelled_cells" if code == 0 else "speck_cells"] += len(p)
    left = [p for _c, p in specks]
    while left:
        nxt = []
        for p in left:
            touch = Counter()
            for (x, y) in p:
                for dx, dy in STEPS:
                    k = owner.get((x + dx, y + dy))
                    if k is not None:
                        touch[k] += 1
            if not touch:
                nxt.append(p)
                continue
            k = max(touch, key=lambda k: (touch[k], len(rooms[k]["cells"]), -k))
            rooms[k]["cells"] |= p
            for c in p:
                owner[c] = k
        if len(nxt) == len(left):
            raise _Reject("speck_isolated", f"{len(nxt)} pieces, {sum(len(p) for p in nxt)} cells")
        left = nxt
    return rooms


def types_of(rooms: list[dict], apt_type: str | None, counts: Counter) -> list[str]:
    """The studio type of each room (module text: types)."""
    beds = sorted((k for k, r in enumerate(rooms) if r["family"] == "bedroom"), key=lambda k: (-len(rooms[k]["cells"]), rooms[k]["code"], k))
    out = []
    for k, r in enumerate(rooms):
        f = r["family"]
        if f == "living":
            t = "Studio" if apt_type == "1r" else "Living room"
        elif f == "kitchen":
            t = "Kitchen"
        elif f == "bathroom":
            t = "Bathroom"
        elif f == "wc":                              # a bathroom the repair's `wc` made a WC
            t = "WC"
        elif f == "corridor":
            t = "Corridor"
        elif f == "storeroom":
            t = ZONE_STORE
            counts["storeroom_to_zone"] += 1
        elif f == "balcony":
            t = ZONE_BALCONY
            counts["balcony_inside_to_loggia"] += 1
        elif f == "bedroom":
            t = "Bedroom" if k == beds[0] else "Children"
            if t == "Children":
                counts["bedroom_to_children"] += 1
        else:                                        # pragma: no cover  (FAMILY covers 1 to 15)
            raise _Reject("bad_labels")
        out.append(t)
    return out


# ------------------------------------------------------------------------------------------------ doors ---

def _shared(owner: dict) -> dict:
    from ..archive import snap as SN
    return SN.shared_sides(owner)


def _run_middle(sides: set, s: tuple) -> list:
    from ..archive import snap as SN
    o, line, p = s
    a, b = SN._run_of(sides, o, line, p)
    m = (a + b) / 2
    return [float(line), m] if o == "v" else [m, float(line)]


def _two_sides(sides: set, at) -> list | None:
    from ..archive import snap as SN
    pos = SN.nearest(sides, at)
    return None if pos is None else pos["at"]


ZONE_LIST = {"source": "stc.floorplan.generated (the zones of a generated plan, masked for the door inference)", "notes": [],
             "missing": False, "types": [
                 {"id": "loggia", "name": ZONE_BALCONY, "ticked": True, "outdoor": True, "counts": False, "facade": True,
                  "entry": ["Living room"], "entry_words": None, "min_depth_m": None, "min_area_m2": None, "unread": [], "text": ""},
                 {"id": "storage-room", "name": ZONE_STORE, "ticked": True, "outdoor": False, "counts": True, "facade": False,
                  "entry": ["*"], "entry_words": None, "min_depth_m": None, "min_area_m2": None, "unread": [], "text": ""}]}


def _infer(brief: dict, plan: dict, counts: Counter, lenient: bool = False) -> list[dict]:
    """The interior doors of `plan` (entrance entries in it) by the archive's door inference on the rooms without zones;
    with `lenient`, unreached rooms entered from a reached room that is no hub (module text: doors)."""
    from ..archive import doors as D
    from . import brief as B
    from . import zones as Z
    zp = Z.prepare(brief, plan, ZONE_LIST)
    b2, p2 = (zp["brief"], zp["plan"]) if zp["plan"] is not None else (brief, plan)
    shape, fit, notes = B.shape_of(b2)
    if shape is None and zp["plan"] is not None and B.shape_of(brief)[0] is not None:
        raise _Reject("zone_enclosed", "; ".join(str(x) for x in (fit or notes or []))[:300])
    if shape is None:
        raise _Reject("doors_parse", "; ".join(str(x) for x in (fit or notes or ["the brief without zones has no shape"]))[:300])
    ctx = D.shape_ctx(dict(shape, shape_id=shape.get("shape_id") or "generated", type=shape.get("type") or brief.get("apartment_type")))
    lay = {"grid": list(p2["grid"]), "legend": dict(p2["legend"]), "doors": [dict(d) for d in p2["doors"]]}
    tr = D.port_tree(ctx, lay)["tree"]
    if tr.get("stage") != "tree":
        raise _Reject("doors_parse", "; ".join(str(e) for e in tr.get("errors") or [])[:300])
    H = len(plan["grid"])
    owner = {(x, H - 1 - r): ch for r, row in enumerate(plan["grid"]) for x, ch in enumerate(row) if ch != "#"}
    shared = _shared(owner)
    out = []
    for c in sorted(tr["rooms"]):
        rr = tr["rooms"][c]
        fr = rr.get("entered_from")
        if fr in (None, "entrance") or rr.get("type") == "Open kitchen":
            continue
        at = [rr["door"][0] / G, rr["door"][1] / G]
        two = _two_sides(shared.get(tuple(sorted((c, fr))), set()), at)
        if two is None:
            raise _Reject("door_no_position", f"room '{c}' from '{fr}' at {at}")
        out += [{"room": c, "from": fr, "at": a} for a in two]
        counts["doors_inferred"] += 1
    if tr["access_fail"] and lenient:
        out += _fallback_doors(p2, tr, shared, counts)
    elif tr["access_fail"]:
        raise _Reject("doors_unreachable", "; ".join(tr["access_fail"])[:300], doors=out)
    return out


def _fallback_doors(p2: dict, tr: dict, shared: dict, counts: Counter) -> list[dict]:
    """Doors for the rooms the inference left unreached (`lenient_doors`): repeatedly, an unreached room is entered from
    a reached room (any type but a zone; an Open kitchen is entered from nothing) over their longest straight shared
    wall, at its middle; hubs first, then the longest wall, then the letters. A room left over: `doors_unreachable`."""
    from ..archive import snap as SN
    legend = p2["legend"]
    rooms = tr["rooms"]
    reach = {c for c, r in rooms.items() if r.get("entered_from") is not None}
    left = sorted(c for c in rooms if c not in reach)
    out = []
    while left:
        best = None
        for c in left:
            if legend.get(c) == "Open kitchen":
                continue
            for b in sorted(reach):
                if legend.get(b) == "Open kitchen":
                    continue
                sides = shared.get(tuple(sorted((c, b))), set())
                runs = [r for r in SN._side_runs(sides) if len(r) >= 2]
                if not runs:
                    continue
                run = max(runs, key=lambda r: (len(r), r[0]))
                k = (legend.get(b) not in HUBS, -len(run), c, b)
                if best is None or k < best[0]:
                    best = (k, c, b, sides, run)
        if best is None:
            raise _Reject("doors_unreachable", "; ".join(tr["access_fail"])[:300], doors=out)
        _k, c, b, sides, run = best
        two = _two_sides(sides, _run_middle(sides, run[0]))
        out += [{"room": c, "from": b, "at": a} for a in two]
        counts["doors_fallback"] += 1
        reach.add(c)
        left.remove(c)
    return out


def _zone_doors(plan: dict, counts: Counter) -> list[dict]:
    from ..archive import snap as SN
    legend = plan["legend"]
    H = len(plan["grid"])
    owner = {(x, H - 1 - r): ch for r, row in enumerate(plan["grid"]) for x, ch in enumerate(row) if ch != "#"}
    shared = _shared(owner)
    size = Counter(owner.values())
    out = []
    for z in sorted(ch for ch, t in legend.items() if t in ZONE_ENTRY):
        want = ZONE_ENTRY[legend[z]]
        best = None
        for (a, b), sides in shared.items():
            if z not in (a, b):
                continue
            o = b if a == z else a
            if legend.get(o) in ZONE_ENTRY:
                continue
            pos = SN.positions(sides)
            if not pos:
                continue
            longest = max(SN._run_of(sides, p["o"], p["line"], p["p"])[1] - SN._run_of(sides, p["o"], p["line"], p["p"])[0] for p in pos)
            pref = want.index(legend[o]) if legend[o] in want else len(want)
            # G5: a loggia not on the living room is entered from the largest habitable room it touches
            hab = legend[z] == ZONE_BALCONY and legend[o] in HABITABLE
            k = (pref, 0 if hab else 1, -size.get(o, 0) if hab else 0, -longest, o)
            if best is None or k < best[0]:
                best = (k, o, sides)
        if best is None:
            counts["zone_without_door"] += 1
            continue
        _k, o, sides = best
        runs = sorted(SN._side_runs(sides), key=lambda run: (-len(run), run[0]))
        two = _two_sides(sides, _run_middle(sides, runs[0][0]))
        out += [{"room": z, "from": o, "at": a} for a in two]
        counts["zone_doors" if best[0][0] < len(want) else "zone_door_from_other_room"] += 1
    return out


def _entrance(brief: dict, grid: list[str], legend: dict, cells_out: bool = False):
    """The entrance's two side entries into a hub room (module text: entrance); with `cells_out`, instead the cells of
    every entrance pair up to and including the one taken (a repair keeps their rooms, so the same pair is taken)."""
    from . import reuse as RU
    t = RU.target_of(brief)
    if t.get("shape") is None:
        raise _Reject("doors_parse", "the brief has no shape: " + "; ".join(str(x) for x in t.get("fit") or [])[:200])
    H = len(grid)
    pairs = RU._entrance_pairs(t)
    if not pairs:
        raise _Reject("no_entrance_wall")
    same = []
    seen = set()
    for pr in pairs:
        chars = [RU._cell_char(grid, H, x[:2]) for x in pr]
        seen |= {tuple(x[:2]) for x in pr}
        if chars[0] is None or chars[0] != chars[1]:
            continue
        same.append(chars[0])
        if legend.get(chars[0]) in HUBS:
            if cells_out:
                return seen
            from . import brief as B
            return [{"room": chars[0], "from": "entrance", "at": B.side_mid(*x)} for x in pr]
    if not same:
        raise _Reject("entrance_split")
    raise _Reject("entrance_not_into_hub", "into " + ", ".join(sorted({legend.get(c, "?") for c in same})))


# ------------------------------------------------------------------------------------------------ the plan ---

def convert(brief: dict, result: dict, *, repair=None, lenient_doors: bool = False, limits: dict | None = None,
            mode: str = "strict", tidy=None, kitchens: str = "open") -> dict:
    """One generated layout on its brief: {ok, plan (or None), reason (a code of `REASONS` or None), detail, rules
    (Counter of the rules that fired: specks, unlabelled cells, outside cells dropped, zones, children, doors)}. A layout
    rejected for `doors_unreachable` also carries `partial`: the plan with the entrance and the doors the inference did
    find (no zone doors), so the caller can confirm the rejection with the studio's own plan rules.

    `result`: the service's result object (`labels64`, `grid.world_to_model`, `seed`, `identity`), or any dict with
    `labels64` (base64, bytes or 64 x 64) and `world_to_model` (top level or under `grid`).

    G2: `repair` (None or False: none; True: every operation of `generated_repair.OPS`; or a list of their names) moves
    cells between the rooms before the types, the entrance and the doors are given (`limits`: the project's numbers,
    `generated_repair.limits_of(files)`, default the master files'; `mode`: `generated_repair.repair`'s); the result
    then also carries `repair` (what each operation did) and `before` (the plan's grid before the repair).
    `lenient_doors`: module text, doors.

    G5: `tidy` (None or False: none; True: every operation of `generated_repair.TIDY_OPS`; or a list of their names)
    brings the rooms to the programme before the repair (`generated_repair.tidy`: balcony strips given to the rooms
    behind them, rooms beyond the programme merged, a missing bathroom or kitchen carved); the result then carries
    `tidy` (what it did). `kitchens`: "open" (the architect's rule, `open_kitchens`), "closed" (every kitchen a separate
    Kitchen with a door), "both" (the open naming, and where it made an Open kitchen also the closed one as `alt`: {ok,
    plan, reason, detail, rules}, so the caller can judge both and keep the better)."""
    counts: Counter = Counter()
    hold: dict = {}
    try:
        plan = _convert(brief, result, counts, hold, repair=repair, lenient=lenient_doors, limits=limits, mode=mode, tidy=tidy,
                        kitchens="closed" if kitchens == "closed" else "open")
        out = {"ok": True, "plan": plan, "reason": None, "detail": "", "rules": dict(counts)}
    except _Reject as e:
        out = {"ok": False, "plan": None, "reason": e.code, "detail": e.detail, "rules": dict(counts),
               "partial": dict(hold["plan"], doors=hold["plan"]["doors"] + e.doors) if e.doors is not None and "plan" in hold else None}
    if "repair" in hold:
        out.update(repair=hold["repair"])
    if "before" in hold:
        out.update(before=hold["before"])
    if "tidy" in hold:
        out.update(tidy=hold["tidy"])
    if kitchens == "both" and "rooms" in hold:
        apt = brief.get("apartment_type")
        lg, _g = layout_of(brief, hold["rooms"], apt, Counter())
        if "Open kitchen" in lg.values():
            c2: Counter = Counter()
            h2 = dict(hold)
            h2.pop("plan", None)
            try:
                p2 = _finish(brief, result, hold["rooms"], apt, c2, h2, lenient_doors, open_rule=False)
                out["alt"] = {"ok": True, "plan": p2, "reason": None, "detail": "", "rules": dict(c2)}
            except _Reject as e:
                out["alt"] = {"ok": False, "plan": None, "reason": e.code, "detail": e.detail, "rules": dict(c2)}
    return out


def _convert(brief: dict, result: dict, counts: Counter, hold: dict, *, repair=None, lenient: bool = False,
             limits: dict | None = None, mode: str = "strict", tidy=None, kitchens: str = "open") -> dict:
    try:
        labels = decode_labels(result["labels64"])
    except (KeyError, ValueError, TypeError) as e:
        raise _Reject("bad_labels", str(e)[:200])
    if any(v not in FAMILY for row in labels for v in row):
        raise _Reject("bad_labels", "a label outside 0 to 15")
    m = (result.get("grid") or {}).get("world_to_model") or result.get("world_to_model")
    cmap = cell_map(brief, m)
    code_of = {c: labels[r][k] for c, (r, k) in cmap.items()}
    inside = set(cmap.values())
    counts["outside_cells_dropped"] += sum(1 for r in range(N) for k in range(N) if labels[r][k] and (r, k) not in inside)
    counts["outside_balcony_cells_dropped"] += sum(1 for r in range(N) for k in range(N) if labels[r][k] == 1 and (r, k) not in inside)
    rooms = rooms_of(code_of, counts)
    if len(rooms) > len(LETTERS):
        raise _Reject("too_many_rooms", f"{len(rooms)} rooms")
    apt = brief.get("apartment_type")
    if repair or tidy:
        from . import generated_repair as GR
        lim = limits if limits is not None else GR.limits_of()
        legend, grid = layout_of(brief, rooms, apt, Counter())
        hold["before"] = grid
        ent = _entrance(brief, grid, legend, cells_out=True)
        if tidy:
            rooms, hold["tidy"] = GR.tidy(brief, rooms, apt, frozen=ent, ops=tidy, limits=lim)
            tr = hold["tidy"]
            counts.update({k: v for k, v in (("tidy_strips", tr["strips"]), ("tidy_strip_cells", tr["strip_cells"]),
                                             ("tidy_loggias_kept", tr["loggias"]), ("tidy_merge", len(tr["merge"])),
                                             ("tidy_carve", len(tr["carve"])), ("tidy_carve_failed", len(tr["carve_failed"])),
                                             ("tidy_merge_hab", tr.get("merge_hab", 0))) if v})
            for f, _into in tr["merge"]:
                counts[f"tidy_merge_{f}"] += 1
            for f, _src in tr["carve"]:
                counts[f"tidy_carve_{f}"] += 1
            for f in tr["carve_failed"]:
                counts[f"tidy_carve_failed_{f}"] += 1
            if len(rooms) > len(LETTERS):
                raise _Reject("too_many_rooms", f"{len(rooms)} rooms")
        if repair:
            rooms, hold["repair"] = GR.repair(brief, rooms, apt, frozen=ent, ops=repair, limits=lim, mode=mode)
            counts.update({f"repair_{k}": v["moves"] for k, v in hold["repair"]["ops"].items() if v.get("moves")})
    hold["rooms"] = rooms
    return _finish(brief, result, rooms, apt, counts, hold, lenient, open_rule=kitchens != "closed")


def _finish(brief: dict, result: dict, rooms: list[dict], apt, counts: Counter, hold: dict, lenient: bool, open_rule: bool) -> dict:
    """The plan of the (tidied, repaired) rooms: types, letters, the entrance, the doors, the source."""
    from . import tools as TL
    legend, grid = layout_of(brief, rooms, apt, counts, open_rule=open_rule)
    doors = _entrance(brief, grid, legend)
    plan = hold["plan"] = {"shape_id": brief.get("id"), "variant": None, "concept": None, "legend": legend, "grid": grid, "doors": doors}
    plan["doors"] = doors + _infer(brief, plan, counts, lenient) + _zone_doors(plan, counts)
    plan["source"] = source_block(result)
    if "before" in hold:
        plan["source"]["changed"] = grid != hold["before"]
    if "repair" in hold:
        plan["source"]["repair"] = sorted(k for k, v in hold["repair"]["ops"].items() if v.get("moves"))
    if "tidy" in hold:
        tr = hold["tidy"]
        plan["source"]["tidy"] = [k for k, v in (("strips", tr["strips"]), ("merge", tr["merge"]), ("carve", tr["carve"])) if v]
    if not open_rule:
        plan["source"]["kitchen"] = "separate"
    plan["adapted_from"] = None
    probs = TL.plan_problems(plan)
    if probs:
        raise _Reject("plan_form", "; ".join(probs)[:300])
    return plan


def layout_of(brief: dict, rooms: list[dict], apt_type: str | None, counts: Counter, open_rule: bool = True) -> tuple[dict, list[str]]:
    """(legend, grid) of rooms on the brief: the types (`types_of`, then the open kitchen rule unless `open_rule` is
    False), letters in reading order of the grid (top row first), as a drawing is relabelled; the brief's rows with
    every '.' given its room's letter."""
    types = types_of(rooms, apt_type, counts)
    rows = brief["outline"]["rows"]
    H = len(rows)
    owner = {c: k for k, r in enumerate(rooms) for c in r["cells"]}
    order = []
    for r in range(H):
        for x in range(len(rows[r])):
            k = owner.get((x, H - 1 - r))
            if k is not None and k not in order:
                order.append(k)
    ch = {k: LETTERS[n] for n, k in enumerate(order)}
    legend = {ch[k]: types[k] for k in order}
    grid = ["".join(ch[owner[(x, H - 1 - r)]] if c == "." else c for x, c in enumerate(rows[r])) for r in range(H)]
    if open_rule:
        open_kitchens(legend, grid, counts)
    return legend, grid


def open_kitchens(legend: dict, grid: list[str], counts: Counter | None = None) -> list[str]:
    """The architect's rule (2026-12-12): a `Kitchen` sharing a straight wall of at least 2 cell sides (1.25 m, one 2-cell door
    position) with a `Living room` or `Studio` is an `Open kitchen` (it gets no door). Changes `legend` in place; returns
    the letters changed."""
    from ..archive import snap as SN
    ks = [c for c, t in legend.items() if t == "Kitchen"]
    if not ks:
        return []
    H = len(grid)
    owner = {(x, H - 1 - r): c for r, row in enumerate(grid) for x, c in enumerate(row) if c != "#"}
    shared = SN.shared_sides(owner)
    out = []
    for k in ks:
        if any(SN.positions(shared.get(tuple(sorted((k, o))), set())) for o, t in legend.items() if t in ("Living room", "Studio")):
            legend[k] = "Open kitchen"
            out.append(k)
    if counts is not None and out:
        counts["kitchen_to_open"] += len(out)
    return out


def source_block(result: dict) -> dict:
    """The `source` of a generated plan: what made it (the model's identity, the input's, the seed)."""
    idt = result.get("identity") or {}
    return {"kind": "generated", "format": FORMAT, "seed": str(result.get("seed")) if result.get("seed") is not None else None,
            "engine": idt.get("engine"), "checkpoint_sha256": idt.get("checkpoint_sha256"), "input_sha256": idt.get("input_sha256"),
            "condition_id": idt.get("condition_id"), "unit_id": idt.get("unit_id"), "changed": False}
