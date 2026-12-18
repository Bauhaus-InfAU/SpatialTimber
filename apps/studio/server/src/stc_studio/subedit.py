"""studio-next: the architect moves apartment walls, the Walls tool (T018; decision AP14; `studio-next/STEP2.md` section 3, WP4).

The architect edits a chosen subdivision on her grid (0.625 m, aligned to the world origin as `GRID_STEP` and her snapping):
they move apartment walls, changes an apartment's type to another type of the mix and moves an entrance within the wall
the apartment has to a core or a corridor. The building outline, the cores and the corridors stay fixed (AP14, AP18);
apartments are never merged, split or removed (the architect's answer to open point 3). A series of edits is saved as a new
subdivision `S<n+1>` with `from` (`project.save_edited`), whose briefs are derived again.

The operations, a JSON list the server applies itself (the contract for step 3, where a job's agent writes the same
list into `walls.json`, `{format: "stc-studio-next-walls@1", from, ops}`):

- `{"op": "take", "floor": f, "unit": u, "cells": [[i, j], ...]}`: the grid cells (cell (i, j) = [i G, (i+1) G] x
  [j G, (j+1) G] in the floor's own frame, metres) join unit `u` where they lie in another unit of floor `f` (the
  storey index from 0); every other unit loses them. Area outside the units (cores, corridors, outside) never moves.
- `{"op": "type", "floor": f, "unit": u, "type": "3r"}`: the unit becomes another type of the mix (a name or an id of
  the export's `types`); `plannedAs` becomes null. The mix's area ranges no longer apply after an edit (AP14): an
  apartment outside its range is shown, never refused.
- `{"op": "entrance", "floor": f, "unit": u, "at": [[x, y], [x, y]]}`: the entrance on 2 consecutive cell sides (1.25
  m) of the unit's wall to a core or a corridor.

`apply(sub, doc, ops)` (shapely; multiples of 0.625 and her millimetre coordinates are exact binary numbers) applies them
op by op on the subdivision `sub` (its `floors`, her units) with the building and the mix of `doc` (her export of the
subdivision, one option). A changed unit must stay one polygon without holes and must keep a wall of at least 2 cell
sides to a core or a corridor, else the op is refused with its reason and left out (the ops after it still apply). Its
entrance stays where its segment still lies on that wall, else it moves to the nearest 2 sides of it (and the answer
says so). Written back in her `ExportedUnit` form: the outer ring, counter-clockwise, points to 1 mm.

Areas: her `geometricArea` of a unit is not always the area of its ring (her snapping to the support points keeps the
area of the plan before it: A40-3S option 0, F1-05, 33.125 m2 against a ring of 31.25 m2), so a changed unit's
`geometricArea` is her value plus the change of its ring's area, and `area` keeps her net factor (`area` /
`geometricArea`, `layout.ts` `netFactor`, `freeform.ts` `wallFactor`): an apartment that grows never shows a smaller
area. `violations` of a changed unit are information only: outside its type's `minArea` to `maxArea`, or no wall to a
core or a corridor.

The wall to a core or a corridor is the door wall's rule (`stc.archive.importer.doorwall`, A40-3S method, AR11): a cell
side of the unit's outline whose world cell across lies fully inside the floor's public circulation (its corridor
strips and the lobbies of the stair cores, `doorwall_t04._lobbies`).

Routes (part `subedit`): `walls_preview {folder, from, ops, doc?}` writes nothing and answers in a few milliseconds;
`walls_save {folder, from, ops, doc?, carry?, fresh?}` applies the ops again and saves the new subdivision (`project.save_edited`; `fresh`, the Floor step's edit of the outlines, H300: without the interiors of `from`).

The rooms that follow (studio-next/EDITOR.md 2.8, AP27 point 2, H072): `carry` holds the page's plan of each apartment
whose outline changed and whose design fitted, after the moved walls, in world cells and world metres (`carry_form`);
after the save each becomes a plan in the grid of the apartment's new brief (`carried_plan`, through its canonical
frame), is checked by `edits.malformed` and is saved as a design of kind `edit` in the new subdivision, accepted there
once measured (`edits.save_carried`). A plan that does not match its new outline is not carried (`not_carried`, with
the reason); that apartment's design shows faded as before. A door keeps its hinge and opening side (AP30, H083): the
page carries them in world terms (`hinge` "high" at the higher world coordinate along the door's wall), and
`carried_plan` turns the hinge where the new frame mirrors that axis.

A job's agent moves walls (step 3, studio-next/STEP3.md sections 2.1 to 2.3, decision AP14): it writes
`walls/<A|B|C>.json` in the walls.json form with steps `{"op": "take", "apartment": "F2-03", "cells" | "rect"}`;
`agent_apply` turns them into this module's form and applies them with `apply(..., allowed=...)`, which refuses a
`type` or `entrance` step, a take for an apartment outside the job and a take whose cells lie partly in such an
apartment, each with its words, and notes the cells of a take left on a core, a corridor or outside. The architect's own edits
call `apply` without `allowed` and are unchanged. `show_text`, `board_text` and `floor_picture` are what the job's tool
`python tools/walls.py` shows (`walls_tool`): the floors of the job's apartments as boards of grid cells, the walls they
share with ready-made steps, and pictures drawn as the canvas draws the floor (i to the right, j downwards).
"""
from __future__ import annotations

import copy
import json
import math

from . import project as PJ
from . import texts as T

G = 0.625
G_DEFAULT = G
EPS = 1e-9
OPS = ("take", "type", "entrance")
MAX_OPS = 500
MAX_CELLS = 5000
MAX_CARRY_BYTES = 8_000_000    # the plans of every apartment carried in one walls save
WALLS_FORMAT = "stc-studio-next-walls@1"
PREFIX = PJ.PREFIX
AGENT_OPS = ("take",)          # what a job's agent may do (AP14: it keeps the types; the entrance follows the walls)
MAX_WHY = 600                  # the agent's reasons, cut to these lengths by the runner (STEP3.md section 2.3)
MAX_REASON = 300
JOB_LETTERS = "abcdefghijklmnpqrstuvwxyz"   # the job's apartments on the board; no `o` (another apartment)
PALETTE = ("#2b6cb0", "#c05621", "#2f855a", "#6b46c1", "#b7791f", "#2c7a7b", "#c53030", "#4a5568")


class WallsError(ValueError):
    pass


class _Refused(Exception):
    pass


# --------------------------------------------------------------------------------------------- geometry helpers --

def _shp():
    from shapely.geometry import Polygon, box
    from shapely.geometry.polygon import orient
    from shapely.ops import unary_union
    return Polygon, box, orient, unary_union


def _poly(u: dict):
    Polygon = _shp()[0]
    rings = u.get("rings") or []
    if not rings or len(rings[0]) < 4:
        raise _Refused(f"unit {u.get('id')} has no outline")
    P = Polygon([(float(q["x"]), float(q["y"])) for q in rings[0]])
    if not P.is_valid:
        P = P.buffer(0)
    return P


def _parts(g) -> list:
    """The polygons of a shapely result with an area (a union or a difference may give a collection)."""
    if g is None or g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g] if g.area > EPS else []
    return [x for x in getattr(g, "geoms", []) if x.geom_type == "Polygon" and x.area > EPS]


def _clean(pts: list) -> list:
    """A ring's points (rounded to 1 mm) without repeats and without points on a straight line between their neighbours."""
    q = [(int(round(x * 1000)), int(round(y * 1000))) for x, y in pts]
    out = []
    for p in q:
        if not out or out[-1] != p:
            out.append(p)
    if len(out) > 1 and out[0] == out[-1]:
        out.pop()
    changed = True
    while changed and len(out) > 3:
        changed = False
        for k in range(len(out)):
            a, b, c = out[k - 1], out[k], out[(k + 1) % len(out)]
            if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) == 0:
                out.pop(k)
                changed = True
                break
    k0 = min(range(len(out)), key=lambda k: (out[k][1], out[k][0]))   # start at the lowest, then leftmost point
    out = out[k0:] + out[:k0]
    return [(x / 1000, y / 1000) for x, y in out]


def ring_of(P) -> list[dict]:
    """A polygon in her ring form: counter-clockwise, closed, points to 1 mm."""
    orient = _shp()[2]
    pts = _clean(list(orient(P, 1.0).exterior.coords))
    return [{"x": x, "y": y} for x, y in pts + pts[:1]]


def _r3(v: float) -> float:
    return round(float(v) + 0.0, 3)


# ------------------------------------------------------------------------------------------------ the building --

class _Building:
    """The fixed parts of the building from her export: the types of the mix and, per floor, the public circulation
    (corridors of the floor and the lobbies of the stair cores) buffered as the door wall's rule does."""

    def __init__(self, doc: dict):
        if not isinstance(doc, dict) or doc.get("format") != "apartment-mix-layouts":
            raise WallsError("doc must be her export of the subdivision (format apartment-mix-layouts)")
        b = doc.get("building") or {}
        if not isinstance(b.get("cores"), list) or not isinstance(b.get("contours"), list):
            raise WallsError("the export has no building (contours and cores)")
        from stc.core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
        D = doorwall
        self.lobbies = D._lobbies([c for c in b["cores"] if isinstance(c.get("plan"), list)])
        self.types = [t for t in doc.get("types") or [] if isinstance(t, dict) and t.get("id") and t.get("name")]
        self._circ: dict = {}

    def circulation(self, fl: dict):
        Polygon, _, _, unary_union = _shp()
        k = fl.get("floor")
        if k not in self._circ:
            circ = unary_union(self.lobbies + [Polygon([(p["x"], p["y"]) for p in r]) for r in fl.get("corridors") or [] if len(r) >= 3])
            self._circ[k] = circ.buffer(1e-6)
        return self._circ[k]

    def type_of(self, x) -> dict | None:
        return next((t for t in self.types if t["id"] == x or t["name"] == x), None)


def door_sides(P, circ_b) -> list[dict]:
    """The cell sides of outline `P` on the world grid whose world cell across lies fully inside `circ_b`: [{axis: "h" |
    "v", line, lo, hi, n: (nx, ny) outward}]. Edges that are not on a grid line are split from the grid along them."""
    _, box, orient, _ = _shp()
    out = []
    cs = list(orient(P, 1.0).exterior.coords)
    for (x0, y0), (x1, y1) in zip(cs, cs[1:]):
        if abs(y1 - y0) < 1e-9 and abs(x1 - x0) > 1e-9:
            s = 1 if x1 > x0 else -1
            axis, line, lo, hi, n = "h", y0, min(x0, x1), max(x0, x1), (0, -s)
        elif abs(x1 - x0) < 1e-9 and abs(y1 - y0) > 1e-9:
            s = 1 if y1 > y0 else -1
            axis, line, lo, hi, n = "v", x0, min(y0, y1), max(y0, y1), (s, 0)
        else:
            continue
        for k in range(math.ceil(lo / G - 1e-9), math.floor(hi / G + 1e-9)):
            a, b = k * G, (k + 1) * G
            m = (a + b) / 2
            qx, qy = (m + n[0] * G / 2, line + n[1] * G / 2) if axis == "h" else (line + n[0] * G / 2, m + n[1] * G / 2)
            I, J = math.floor(qx / G + 1e-9), math.floor(qy / G + 1e-9)
            if circ_b.contains(box(I * G, J * G, (I + 1) * G, (J + 1) * G)):
                out.append({"axis": axis, "line": line, "lo": a, "hi": b, "n": n})
    return out


def entrance_spans(sides: list[dict]) -> list[dict]:
    """Every 2 consecutive door sides on one line: the places an entrance can take, [{a: (x, y), b: (x, y), inward}]."""
    key = {(s["axis"], round(s["line"], 6), s["n"], round(s["lo"], 6)): s for s in sides}
    out = []
    for s in sorted(sides, key=lambda s: (s["axis"], s["line"], s["lo"])):
        t = key.get((s["axis"], round(s["line"], 6), s["n"], round(s["hi"], 6)))
        if t is None:
            continue
        lo, hi, L = s["lo"], t["hi"], s["line"]
        a, b = ((lo, L), (hi, L)) if s["axis"] == "h" else ((L, lo), (L, hi))
        out.append({"a": a, "b": b, "inward": (-s["n"][0], -s["n"][1])})
    return out


def _on_sides(pt, sides: list[dict]) -> bool:
    x, y = pt
    for s in sides:
        along, across = (x, y) if s["axis"] == "h" else (y, x)
        if abs(across - s["line"]) < 1e-6 and s["lo"] - 1e-6 <= along <= s["hi"] + 1e-6:
            return True
    return False


def _entrance_stays(ent: dict | None, sides: list[dict]) -> bool:
    if not ent:
        return False
    a, b = (ent["a"]["x"], ent["a"]["y"]), (ent["b"]["x"], ent["b"]["y"])
    return all(_on_sides((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])), sides) for t in (0.1, 0.5, 0.9))


def _ent(span: dict) -> dict:
    return {"a": {"x": _r3(span["a"][0]), "y": _r3(span["a"][1])}, "b": {"x": _r3(span["b"][0]), "y": _r3(span["b"][1])},
            "inward": {"x": span["inward"][0], "y": span["inward"][1]}}


def _nearest(spans: list[dict], ent: dict | None) -> dict:
    if ent:
        mx, my = (ent["a"]["x"] + ent["b"]["x"]) / 2, (ent["a"]["y"] + ent["b"]["y"]) / 2
    else:
        mx = my = 0.0
    return min(spans, key=lambda s: (math.hypot((s["a"][0] + s["b"][0]) / 2 - mx, (s["a"][1] + s["b"][1]) / 2 - my), s["a"][0], s["a"][1]))


def _ends(span: dict) -> list:
    return sorted([(round(span["a"][0], 3), round(span["a"][1], 3)), (round(span["b"][0], 3), round(span["b"][1], 3))])


def _same_place(e1: dict | None, e2: dict | None) -> bool:
    if not e1 or not e2:
        return e1 == e2
    pts = lambda e: sorted([(round(e["a"]["x"], 3), round(e["a"]["y"], 3)), (round(e["b"]["x"], 3), round(e["b"]["y"], 3))])
    return pts(e1) == pts(e2)


# --------------------------------------------------------------------------------------------------- the edit --

class _Floor:
    def __init__(self, fl: dict):
        self.floor = fl.get("floor")
        self.raw = fl
        self.units = [copy.deepcopy(u) for u in fl.get("units") or []]
        self.polys: list = [None] * len(self.units)

    def poly(self, k: int):
        if self.polys[k] is None:
            u = self.units[k]
            if len(u.get("rings") or []) > 1:
                raise _Refused(f"unit {u.get('id')} has more than one outline ring; it cannot be edited here")
            self.polys[k] = _poly(u)
        return self.polys[k]

    def index(self, unit) -> int:
        k = next((i for i, u in enumerate(self.units) if u.get("id") == unit), None)
        if k is None:
            raise _Refused(f"floor {self.floor} has no unit {unit!r}")
        return k


def _range(t: dict | None, area) -> dict:
    lo = t.get("minArea") if t else None
    hi = t.get("maxArea") if t else None
    inside = None if lo is None or hi is None or not isinstance(area, (int, float)) else lo <= area <= hi
    return {"min": lo, "max": hi, "inside": inside}


def _and(xs) -> str:
    xs = [str(x) for x in xs]
    if not xs:
        return ""
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


def _allowed(allowed) -> tuple[tuple, dict] | None:
    """`allowed` of `apply` as (op kinds, {(floor, unit): apartment id}); None for the architect's edits (everything)."""
    if allowed is None:
        return None
    if not isinstance(allowed, dict):
        raise WallsError("allowed must be {ops: [...], units: {(floor, unit): apartment}}")
    units = allowed.get("units") or {}
    if not isinstance(units, dict):
        units = {(int(f), str(u)): f"{f}/{u}" for f, u in units}
    return tuple(allowed.get("ops") or ()), {(int(f), str(u)): str(a) for (f, u), a in units.items()}


def _cell_boxes(cells):
    import numpy as np
    import shapely
    a = np.asarray(cells, dtype=float).reshape(-1, 2)
    return shapely.box(a[:, 0] * G, a[:, 1] * G, (a[:, 0] + 1) * G, (a[:, 1] + 1) * G)


def _n_cells_in(boxes, g) -> int:
    """How many of the cell boxes lie (partly) in `g`."""
    import shapely
    return int((shapely.area(shapely.intersection(boxes, g)) > EPS).sum())


def _n_cells_off(boxes, g) -> int:
    """How many of the cell boxes lie (partly) outside `g`."""
    import shapely
    return int((shapely.area(shapely.difference(boxes, g)) > EPS).sum())


def apply(sub: dict, doc: dict, ops, allowed=None) -> dict:
    """Apply `ops` to subdivision `sub` (its floors and apartments) with the building and the mix of `doc` (her export of
    it). Returns `{sub, doc, apartments, floors, problems, refused, notes, changed, entrances}`: the new subdivision (its
    `floors` and `apartments`), the new export (its one option's floors), per apartment `{id, floor, unit, type, area,
    range: {min, max, inside}, outline, retyped, entrance_moved, changed}` (against `sub`), the changed floors, the
    refused ops `[{op, why}]` (their indices in `refused`; each is left out), notes `[{op, note}]` (an entrance that
    moved), the ids of the changed apartments and `entrances`, per apartment the places its entrance can take
    (`[[[x, y], [x, y]], ...]`, 2 cell sides each). Nothing is written.

    `allowed` (a job's agent, STEP3.md section 2.2; None for the architect's edits, which are unchanged): `{ops: ("take",),
    units: {(floor, unit): apartment id}}`, the op kinds and the units of the job. A `type` or `entrance` op is refused
    with the agent's words, a take for a unit outside the job too, and a take whose cells lie partly in a unit outside
    the job ("6 of the cells lie in F2-05, which is not part of this job"); the cells of an applied take that lie on a
    core, a corridor or outside are counted in a note."""
    if not isinstance(sub, dict) or not isinstance(sub.get("floors"), list):
        raise WallsError("sub must be the subdivision (its floors with their units)")
    if not isinstance(ops, list):
        raise WallsError("ops must be a list of operations")
    if len(ops) > MAX_OPS:
        raise WallsError(f"at most {MAX_OPS} operations, got {len(ops)}")
    Polygon, box, _, unary_union = _shp()
    B = _Building(doc)
    floors = [_Floor(fl) for fl in sub["floors"]]
    by_floor = {f.floor: f for f in floors}
    apts = list(sub.get("apartments") or PJ.apartments_of(sub))
    name = {(a["floor"], a["unitId"]): a["id"] for a in apts}
    allow = _allowed(allowed)
    job_names = _and(allow[1].values()) if allow else ""

    def nm(f: _Floor, k: int) -> str:
        return name.get((f.floor, f.units[k].get("id"))) or str(f.units[k].get("id"))

    def in_job(f: _Floor, k: int) -> bool:
        return allow is None or (f.floor, str(f.units[k].get("id"))) in allow[1]

    def agent_check(f: _Floor, k: int, kind: str) -> None:
        """A job's agent: only its op kinds, only for the units of its job (STEP3.md section 2.2)."""
        if allow is None:
            return
        if kind not in allow[0]:
            if kind == "type":
                raise _Refused(f"an agent keeps the apartment types (decision AP14); {nm(f, k)} stays {f.units[k].get('typeName')}")
            if kind == "entrance":
                raise _Refused("the entrance of the subdivision follows the walls by itself; draw the apartment's entrance in its "
                               "plan on its wall to the core or a corridor")
            raise _Refused(f"an agent may not {kind} here; it may only take cells")
        if not in_job(f, k):
            raise _Refused(f"{nm(f, k)} is not part of this job; walls move only between {job_names}")

    orig = {(f.floor, k): copy.deepcopy(u) for f in floors for k, u in enumerate(f.units)}
    orig_poly: dict = {}
    problems, refused, notes = [], [], []

    def floor_of(op) -> _Floor:
        fno = op.get("floor")
        if not isinstance(fno, int) or isinstance(fno, bool) or fno not in by_floor:
            raise _Refused(f"floor must be a storey index of the subdivision, got {fno!r}")
        return by_floor[fno]

    def check_shape(f: _Floor, k: int, P, others: dict) -> object:
        ps = _parts(P)
        who = nm(f, k)
        if not ps:
            raise _Refused(f"{who} would vanish: merging or removing apartments is not offered")
        if len(ps) > 1:
            raise _Refused(f"{who} would fall into two parts")
        P1 = ps[0]
        if P1.interiors:
            hole = unary_union([Polygon(r) for r in P1.interiors])
            inside = [nm(f, j) for j in range(len(f.units)) if j != k and (others.get(j) or f.poly(j)).intersection(hole).area > EPS]
            raise _Refused(f"{who} would enclose {', '.join(inside)}" if inside else f"{who} would close around a core or a corridor")
        return P1

    for n, op in enumerate(ops):
        try:
            if not isinstance(op, dict) or op.get("op") not in OPS:
                raise _Refused(f"an operation is one of {', '.join(OPS)}, got {str(op)[:60]}")
            f = floor_of(op)
            k = f.index(op.get("unit"))
            who = nm(f, k)
            kind = op["op"]
            agent_check(f, k, kind)
            if kind == "take":
                cells = op.get("cells")
                if not isinstance(cells, list) or not cells:
                    raise _Refused("take needs the cells, [[i, j], ...]")
                if len(cells) > MAX_CELLS:
                    raise _Refused(f"at most {MAX_CELLS} cells in one take")
                if not all(isinstance(c, (list, tuple)) and len(c) == 2 and all(isinstance(v, int) and not isinstance(v, bool) for v in c) for c in cells):
                    raise _Refused("a cell is [i, j], two whole numbers")
                C = unary_union([box(i * G, j * G, (i + 1) * G, (j + 1) * G) for i, j in cells])
                new, gain = {}, []
                for j in range(len(f.units)):
                    if j == k:
                        continue
                    U = f.poly(j)
                    if not U.intersects(C):
                        continue
                    part = U.intersection(C)
                    if part.area <= EPS:
                        continue
                    gain.append(part)
                    new[j] = U.difference(C)
                if not gain:
                    raise _Refused(f"nothing moves: the cells lie in {who} already, or on a core, a corridor or outside")
                off_note = None
                if allow is not None:          # a job's agent: cells of other apartments of the floor stay theirs
                    boxes = _cell_boxes(cells)
                    out = [(nm(f, j), _n_cells_in(boxes, f.poly(j))) for j in new if not in_job(f, j)]
                    if out:
                        lie = _and(f"{c} of the cells lie in {a}" if i == 0 else f"{c} in {a}" for i, (a, c) in enumerate(out))
                        raise _Refused(f"{lie}, which {'is' if len(out) == 1 else 'are'} not part of this job")
                    n_off = _n_cells_off(boxes, unary_union([f.poly(j) for j in range(len(f.units))]))
                    if n_off:
                        off_note = T.coded(f"{n_off} cell{'s' if n_off != 1 else ''} on a core, a corridor or outside "
                                           f"{'stay as they are' if n_off != 1 else 'stays as it is'} (the building outline and the cores are fixed)",
                                           "walls.note.cells_stay", n=n_off)
                new[k] = unary_union([f.poly(k)] + gain)
                checked = {}
                for j, P in new.items():
                    checked[j] = check_shape(f, j, P, new)
                circ = B.circulation(f.raw)
                ents = {}
                for j, P in checked.items():
                    sides = door_sides(P, circ)
                    spans = entrance_spans(sides)
                    u = f.units[j]
                    if not spans:
                        raise _Refused(f"{nm(f, j)} would have no wall of 2 cells to the core or a corridor left; it needs one for its entrance")
                    if not _entrance_stays(u.get("entrance"), sides):
                        ents[j] = _ent(_nearest(spans, u.get("entrance")))
                for j, P in checked.items():
                    if (f.floor, j) not in orig_poly:
                        orig_poly[(f.floor, j)] = f.poly(j)
                    f.polys[j] = P
                    f.units[j]["rings"] = [ring_of(P)]
                for j, e in ents.items():
                    f.units[j]["entrance"] = e
                    notes.append(T.beside({"op": n, "note": T.coded(f"the entrance of {nm(f, j)} moved to the nearest place on its wall to the core or a "
                                                                    "corridor", "walls.note.entrance_moved", apt=nm(f, j))}, "note"))
                if off_note:
                    notes.append(T.beside({"op": n, "note": off_note}, "note"))
            elif kind == "type":
                t = B.type_of(op.get("type"))
                if t is None:
                    raise _Refused(f"the mix has no type {op.get('type')!r} (it has {', '.join(x['name'] for x in B.types)})")
                u = f.units[k]
                if u.get("typeId") == t["id"]:
                    raise _Refused(f"{who} is a {t['name']} already")
                u.update(typeId=t["id"], typeName=t["name"], plannedAs=None)
            else:   # entrance
                at = op.get("at")
                ok = isinstance(at, list) and len(at) == 2 and all(isinstance(q, (list, tuple)) and len(q) == 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in q) for q in at)
                if not ok:
                    raise _Refused("entrance needs at: [[x, y], [x, y]], its two ends")
                spans = entrance_spans(door_sides(f.poly(k), B.circulation(f.raw)))
                want = sorted((round(float(q[0]), 3), round(float(q[1]), 3)) for q in at)
                hit = next((s for s in spans if _ends(s) == want), None)
                if hit is None:
                    raise _Refused(f"the entrance of {who} goes on 2 cell sides (1.25 m) of its wall to the core or a corridor")
                if _same_place(f.units[k].get("entrance"), _ent(hit)):
                    raise _Refused(f"the entrance of {who} is there already")
                f.units[k]["entrance"] = _ent(hit)
        except _Refused as e:          # (the refusal's code beside its words, named by its pattern: `words.refusal`)
            problems.append({"op": n, "why": str(e), "why_code": T.message_of(T.exc_words(e))})
            refused.append(n)

    # areas, violations, the apartments' rows
    out_apts, changed, ent_places = [], [], {}
    for f in floors:
        circ = B.circulation(f.raw)
        for k, u in enumerate(f.units):
            u0 = orig[(f.floor, k)]
            P0 = orig_poly.get((f.floor, k))
            outline = P0 is not None and f.polys[k].symmetric_difference(P0).area > EPS
            if P0 is not None and not outline:     # moved and moved back: her ring as it was
                u["rings"] = copy.deepcopy(u0["rings"])
            retyped = u.get("typeId") != u0.get("typeId")
            ent_moved = not _same_place(u.get("entrance"), u0.get("entrance"))
            if not ent_moved:
                u["entrance"] = copy.deepcopy(u0.get("entrance"))
            t = B.type_of(u.get("typeId")) or B.type_of(u.get("typeName"))
            if outline:
                geo0 = float(u0.get("geometricArea") or 0) or P0.area
                factor = float(u0.get("area") or 0) / geo0 if geo0 > EPS and u0.get("area") else 1.0
                geo = geo0 + (f.polys[k].area - P0.area)
                u["geometricArea"] = _r3(geo)
                u["area"] = _r3(geo * factor)
            else:
                u["geometricArea"], u["area"] = u0.get("geometricArea"), u0.get("area")
            sides = door_sides(f.poly(k), circ)
            if outline or retyped:
                v = []
                if t and isinstance(u.get("area"), (int, float)):
                    if u["area"] < t["minArea"]:
                        v.append(f"below {t['minArea']} m² minimum")
                    if u["area"] > t["maxArea"]:
                        v.append(f"above {t['maxArea']} m² maximum")
                if not sides:
                    v.append("no wall to a core or corridor")
                u["violations"] = v
            else:
                u["violations"] = copy.deepcopy(u0.get("violations"))
            aid = nm(f, k)
            ch = outline or retyped or ent_moved
            if ch:
                changed.append(aid)
            out_apts.append({"id": aid, "floor": f.floor, "unit": u.get("id"), "type": u.get("typeName"), "area": u.get("area"),
                             "range": _range(t, u.get("area")), "outline": outline, "retyped": retyped, "entrance_moved": ent_moved,
                             "changed": ch})
            ent_places[aid] = [[list(s["a"]), list(s["b"])] for s in entrance_spans(sides)]
    new_floors = [dict(f.raw, units=f.units) for f in floors]
    units = {(f.floor, u.get("id")): u for f in floors for u in f.units}
    new_apts = []
    for a in apts:
        u = units.get((a["floor"], a["unitId"]))
        new_apts.append(dict(a, typeName=u.get("typeName"), area=u.get("area"), plannedAs=u.get("plannedAs")) if u else dict(a))
    opt = dict((doc.get("options") or [{}])[0], floors=new_floors)
    floors_changed = sorted({a["floor"] for a in out_apts if a["changed"]})
    return {"sub": dict(sub, floors=new_floors, apartments=new_apts), "doc": dict(doc, options=[opt], plans=[], current=None),
            "apartments": out_apts, "floors": [fl for fl in new_floors if fl.get("floor") in floors_changed],
            "problems": problems, "refused": refused, "notes": notes, "changed": changed, "entrances": ent_places,
            "types": [{k: t.get(k) for k in ("id", "name", "color", "minArea", "maxArea")} for t in B.types]}


# ---------------------------------------------------------------------------------- the export of a subdivision --

def export_of(p, sid: str, doc=None) -> dict:
    """Her export of subdivision `sid`: `subdivisions/S<n>/export.json` (stored at every choose and walls save), else
    `doc` as the page sends it (a subdivision chosen before step 2), its one option's floors taken from the subdivision."""
    sd = PJ.subdivision_dir(p, sid)
    d = PJ.read_json(sd / PJ.EXPORT_FILE)
    if d is None:
        if doc is None:
            raise WallsError(f"{sid} has no export.json (it was chosen before the walls could be moved): send doc, her export of it")
        d = doc
    if not isinstance(d, dict) or d.get("format") != "apartment-mix-layouts" or not isinstance(d.get("options"), list) or len(d["options"]) != 1:
        raise WallsError("doc must be her export of the subdivision with its one option (format apartment-mix-layouts)")
    sub = PJ.subdivision(p, sid)
    return dict(d, options=[dict(d["options"][0], floors=sub.get("floors"))])


def derive_briefs(doc: dict, apts_from: list, project_id: str, had=None, changed=None) -> dict:
    """The briefs of every apartment derived again from an edited export `doc` (her export of the edited subdivision,
    `apply(...)["doc"]`), with the same apartment ids as `apts_from` (the apartments of the subdivision it was edited
    from, `project.apartments`: `floor`, `unitId`, `id`): `{briefs: {apartment: brief}, keys: {apartment: outline key},
    problems: [words]}`. Pure: nothing is written (the briefs are as `stc.serve.studio.briefs.apartment_briefs` makes
    them, without the ids and the project of the saved subdivision). It is what `project.save_edited` derives and what a
    job's walls option is derived with (STEP3.md section 3).

    `problems` hold the words of `project.save_edited`, in the order it checks them: the derivation itself failed (then
    `briefs` and `keys` are empty); an apartment of `had` (ids that had a brief; default every apartment of `apts_from`)
    would get none (part of it left unassigned); the entrance of an apartment of `changed` (ids; default none) does not
    lie on its entrance wall to a core or a corridor."""
    from stc.floorplan.apartment_briefs import apartment_briefs
    idmap = {f"{a['floor']}/{a['unitId']}": a["id"] for a in apts_from}
    try:
        d = apartment_briefs(doc, idmap, project_id)
    except Exception as e:   # noqa: BLE001  (the derivation's own words)
        return {"briefs": {}, "keys": {}, "problems": [f"the briefs could not be derived from the edited subdivision: {e}"]}
    briefs = d["briefs"]
    problems = []
    lost = [a for a in (had if had is not None else [x["id"] for x in apts_from]) if a not in briefs]
    if lost:
        problems.append(f"not saved: {', '.join(lost)} would get no brief (part of it unassigned)")
    off = [a for a in (changed or []) if a in briefs and not PJ._on_entrance_wall(briefs[a])]
    if off:
        problems.append(f"not saved: the entrance of {', '.join(off)} is not on its wall to the core or a corridor; move it there")
    return {"briefs": briefs, "keys": {a: PJ.outline_key(b) for a, b in briefs.items()}, "problems": problems}


def walls_doc(frm: str, ops: list) -> dict:
    """The walls.json form of a series of edits (step 3: a job's agent writes it; the server previews and saves it with
    this module and `project.save_edited`)."""
    return {"format": WALLS_FORMAT, "from": frm, "ops": list(ops)}


def read_walls(doc) -> tuple[str, list]:
    """(from, ops) of a walls.json document; WallsError when it is not one."""
    if not isinstance(doc, dict) or doc.get("format") != WALLS_FORMAT or not isinstance(doc.get("ops"), list) \
            or not isinstance(doc.get("from"), str):
        raise WallsError(f"not a {WALLS_FORMAT} document ({{format, from, ops}})")
    return doc["from"], doc["ops"]


# ------------------------------------------------------------------------------------- a job's agent (step 3) --

STEP_FORM = 'a step is an object: {"op": "take", "apartment": "F2-03", "rect": [i0, j0, i1, j1]} or with "cells": [[i, j], ...]'


def _agent_step(st, where: dict, frm) -> dict:
    """One step of an agent's walls file in this module's form (`take` with `floor`, `unit` and `cells`, a `rect`
    turned into its cells, both corners included; a `type` or `entrance` step translated as it is, for `apply` to
    refuse with its words). Raises _Refused with the form's words."""
    if not isinstance(st, dict):
        raise _Refused(STEP_FORM)
    kind = st.get("op")
    if kind not in OPS:
        raise _Refused(f"op must be take, got {str(kind)[:40]!r}")
    apt = st.get("apartment")
    if not isinstance(apt, str) or not apt:
        raise _Refused('a step names its apartment: "apartment": "F2-03"')
    if apt not in where:
        raise _Refused(f"{apt[:40]!r} is no apartment of {frm}")
    fl, unit = where[apt]
    if kind == "type":
        return {"op": "type", "floor": fl, "unit": unit, "type": st.get("type")}
    if kind == "entrance":
        return {"op": "entrance", "floor": fl, "unit": unit, "at": st.get("at")}
    cs, rc = st.get("cells"), st.get("rect")
    if cs is None and rc is None:
        raise _Refused("a take needs cells [[i, j], ...] or rect [i0, j0, i1, j1]")
    cells, seen = [], set()
    if cs is not None:
        if not isinstance(cs, list) or not all(isinstance(c, (list, tuple)) and len(c) == 2 and all(_whole(v) for v in c) for c in cs):
            raise _Refused("a cell is [i, j], two whole numbers")
        if len(cs) > MAX_CELLS:
            raise _Refused(f"at most {MAX_CELLS} cells in one step")
        for i, j in cs:
            if (i, j) not in seen:
                seen.add((i, j))
                cells.append([i, j])
    if rc is not None:
        if not isinstance(rc, (list, tuple)) or len(rc) != 4 or not all(_whole(v) for v in rc):
            raise _Refused("a rectangle is [i0, j0, i1, j1], four whole numbers (both corners included)")
        i0, i1 = sorted((rc[0], rc[2]))
        j0, j1 = sorted((rc[1], rc[3]))
        if (i1 - i0 + 1) * (j1 - j0 + 1) + len(cells) > MAX_CELLS:
            raise _Refused(f"at most {MAX_CELLS} cells in one step")
        for i in range(i0, i1 + 1):
            for j in range(j0, j1 + 1):
                if (i, j) not in seen:
                    seen.add((i, j))
                    cells.append([i, j])
    if not cells:
        raise _Refused("a take needs at least one cell")
    return {"op": "take", "floor": fl, "unit": unit, "cells": cells}


def job_units(sub: dict, job_apartments) -> dict:
    """{apartment: (floor, unit)} of a job's apartments: from `{apartment: {floor, unit}}` (the `walls` block of the job's
    `tools/settings.json`) or from a list of ids (looked up in the subdivision's apartments)."""
    if isinstance(job_apartments, dict):
        return {a: ((int(v["floor"]), str(v["unit"])) if isinstance(v, dict) else (int(v[0]), str(v[1])))
                for a, v in job_apartments.items()}
    where = {a["id"]: (a["floor"], str(a["unitId"])) for a in sub.get("apartments") or PJ.apartments_of(sub)}
    return {a: where[a] for a in job_apartments if a in where}


def agent_apply(sub: dict, doc: dict, walls_doc, job_apartments, *, frm: str | None = None, name: str = "the walls file") -> dict:
    """A job's walls file (`walls/<letter>.json`, STEP3.md section 2.3) applied to the job's subdivision `sub` with her
    export `doc`: each step translated into this module's form (`_agent_step`) and applied with `apply(...,
    allowed={ops: ("take",), units: the job's})`. `job_apartments`: see `job_units`; `frm`: the job's subdivision id
    (the file must name it); `name`: how the words name the file ("walls/B.json").

    Returns `{ops, result, problems, words, notes, why, apartments}`: the translated steps (this module's form, those
    that passed the form), the result of `apply` (None when the document itself was refused), the refusals `[{step,
    why}]` (`step` from 1, None for the document) and their words ("step 1: F2-05 is not part of this job; ..."), the
    notes in words, the agent's `why` and per-apartment reasons (only the job's apartments). The option holds only when
    `problems` is empty. Nothing is written."""
    where = {a["id"]: (a["floor"], str(a["unitId"])) for a in sub.get("apartments") or PJ.apartments_of(sub)}
    job = job_units(sub, job_apartments)
    frm = frm or sub.get("id")
    problems: list = []
    words: list = []
    notes: list = []
    out = {"ops": [], "result": None, "problems": problems, "words": words, "notes": notes, "why": "", "apartments": {}}

    def whole(w: str) -> None:
        problems.append({"step": None, "why": w})
        words.append(w)

    if not isinstance(walls_doc, dict) or walls_doc.get("format") != WALLS_FORMAT:
        whole(f"{name} is not a {WALLS_FORMAT} document ({{format, from, ops, why}})")
        return out
    if walls_doc.get("from") != frm:
        whole(f"{name} names {walls_doc.get('from')}; this job works on {frm}")
    steps = walls_doc.get("ops")
    if not isinstance(steps, list) or not steps:
        whole(f"{name} needs ops, a list of steps")
    elif len(steps) > MAX_OPS:
        whole(f"{name} has {len(steps)} steps; at most {MAX_OPS}")
    why = walls_doc.get("why")
    if not isinstance(why, str) or not why.strip():
        whole(f"{name} needs why: two or three plain sentences for the architect, what moves and why")
    else:
        out["why"] = " ".join(why.split())
        if len(out["why"]) > MAX_WHY:
            notes.append(f"why has {len(out['why'])} characters; the studio keeps the first {MAX_WHY}")
    reasons = walls_doc.get("apartments")
    if isinstance(reasons, dict):
        for a, s in reasons.items():
            if a in job and isinstance(s, str) and s.strip():
                out["apartments"][a] = " ".join(s.split())
                if len(out["apartments"][a]) > MAX_REASON:
                    notes.append(f"the reason for {a} has {len(out['apartments'][a])} characters; the studio keeps the first {MAX_REASON}")
            else:
                notes.append(f"apartments: {str(a)[:40]!r} was left out (one sentence per apartment of this job)")
    elif reasons is not None:
        notes.append("apartments was left out: it maps each apartment of this job to one sentence")
    if problems:
        return out
    ops, index = [], []
    for n, st in enumerate(steps, 1):
        try:
            ops.append(_agent_step(st, where, frm))
            index.append(n)
        except _Refused as e:
            problems.append({"step": n, "why": str(e), "why_code": T.message_of(T.exc_words(e))})
    r = apply(sub, doc, ops, allowed={"ops": AGENT_OPS, "units": {fu: a for a, fu in job.items()}})
    problems += [{"step": index[x["op"]], "why": x["why"], "why_code": x.get("why_code")} for x in r["problems"]]
    problems.sort(key=lambda x: x["step"])
    words += [f"step {x['step']}: {x['why']}" for x in problems]
    notes += [f"step {index[x['op']]}: {x['note']}" for x in r["notes"]]
    out.update(ops=ops, result=r)
    return out


def cut(text, n: int) -> str:
    """`text` in one line, at most `n` characters (the runner keeps the agent's reasons to their lengths)."""
    s = " ".join(str(text or "").split())
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


# ---------------------------------------------------------------------------- what the job's walls tool shows --

def _num(v) -> str:
    if not isinstance(v, (int, float)):
        return "?"
    return str(int(v)) if float(v).is_integer() else f"{v:g}"


class _FloorView:
    """One floor for the board and the picture: the cells of its extent (the building's contours, the units, cores and
    corridors), each unit's polygon, the job's units and their letters."""

    def __init__(self, sub: dict, doc: dict, job: dict, floor: int):
        import numpy as np
        import shapely
        Polygon, _, _, unary_union = _shp()
        self.floor = floor
        fl = next(x for x in sub["floors"] if x.get("floor") == floor)
        b = doc.get("building") or {}
        self.contours = [Polygon([(q["x"], q["y"]) for q in c["points"]]) for c in b.get("contours") or [] if len(c.get("points") or []) >= 3]
        self.cores = [Polygon([(q["x"], q["y"]) for q in c["points"]]) for c in b.get("cores") or [] if len(c.get("points") or []) >= 3]
        self.corridors = [Polygon([(q["x"], q["y"]) for q in r]) for r in fl.get("corridors") or [] if len(r) >= 3]
        names = {(a["floor"], str(a["unitId"])): a["id"] for a in sub.get("apartments") or PJ.apartments_of(sub)}
        self.types = {t.get("id"): t for t in doc.get("types") or [] if isinstance(t, dict)}
        self.units = []                 # [(apartment id, unit, polygon)]
        for u in fl.get("units") or []:
            if u.get("rings"):
                self.units.append((names.get((floor, str(u.get("id")))) or str(u.get("id")), u, _poly(u)))
        order = list(job)
        self.letter = {a: JOB_LETTERS[order.index(a) % len(JOB_LETTERS)] for a, (f, _) in job.items() if f == floor}
        self.colour = {a: PALETTE[order.index(a) % len(PALETTE)] for a in self.letter}
        allg = [g for g in self.contours + self.cores + self.corridors] + [P for _, _, P in self.units]
        x0, y0, x1, y1 = unary_union(allg).bounds
        self.i0, self.j0 = math.floor(x0 / G + 1e-9), math.floor(y0 / G + 1e-9)
        self.i1, self.j1 = math.ceil(x1 / G - 1e-9) - 1, math.ceil(y1 / G - 1e-9) - 1
        I, J = np.meshgrid(np.arange(self.i0, self.i1 + 1), np.arange(self.j0, self.j1 + 1))
        cx, cy = (I + 0.5) * G, (J + 0.5) * G
        grid = np.full(I.shape, ".", dtype="<U1")
        fixed = unary_union(self.cores + self.corridors) if self.cores or self.corridors else None
        if fixed is not None:
            grid[shapely.contains_xy(fixed, cx, cy)] = "#"
        for a, u, P in self.units:
            grid[shapely.contains_xy(P, cx, cy)] = self.letter.get(a, "o")
        for a, u, P in self.units:
            if a in self.letter:
                for i, j in _entrance_cells(u.get("entrance")):
                    if self.i0 <= i <= self.i1 and self.j0 <= j <= self.j1 and grid[j - self.j0, i - self.i0] == self.letter[a]:
                        grid[j - self.j0, i - self.i0] = self.letter[a].upper()
        self.grid = grid

    def poly(self, apt: str):
        return next((P for a, _, P in self.units if a == apt), None)

    def unit(self, apt: str) -> dict | None:
        return next((u for a, u, _ in self.units if a == apt), None)


def _entrance_cells(ent: dict | None) -> list:
    """The cells inside an entrance (the cells whose side along the entrance overlaps it, on its inward side)."""
    if not isinstance(ent, dict) or not ent.get("a") or not ent.get("b"):
        return []
    (ax, ay), (bx, by) = (ent["a"]["x"], ent["a"]["y"]), (ent["b"]["x"], ent["b"]["y"])
    inw = ent.get("inward") or {}
    out = []
    if abs(ax - bx) < 1e-9:                       # on a vertical line: the column on its inward side
        i = round(ax / G) - (1 if (inw.get("x") or 0) < 0 else 0)
        lo, hi = sorted((ay, by))
        out = [(i, j) for j in range(math.floor(lo / G + 1e-9), math.ceil(hi / G - 1e-9))]
    elif abs(ay - by) < 1e-9:
        j = round(ay / G) - (1 if (inw.get("y") or 0) < 0 else 0)
        lo, hi = sorted((ax, bx))
        out = [(i, j) for i in range(math.floor(lo / G + 1e-9), math.ceil(hi / G - 1e-9))]
    return out


def board_text(v: _FloorView) -> str:
    """The board of a floor: a ruler of i every 5 columns, then one row per j from the top of the board (j grows
    downwards, as on the canvas), j at the start of each row."""
    W = v.i1 - v.i0 + 1
    labels, ticks = [" "] * (W + 4), [" "] * W
    free = 0
    for i in range(v.i0, v.i1 + 1):
        if i % 5 == 0:
            c = i - v.i0
            ticks[c] = "|"
            s = str(i)
            if c >= free:
                labels[c:c + len(s)] = list(s)
                free = c + len(s) + 1
    out = ["    i " + "".join(labels).rstrip(), "      " + "".join(ticks).rstrip()]
    for r in range(v.grid.shape[0]):
        out.append(f"{v.j0 + r:>5} " + "".join(v.grid[r]))
    return "\n".join(out)


def _straight(line) -> list:
    """The straight pieces of a (Multi)LineString: [((x0, y0), (x1, y1))], consecutive collinear parts joined."""
    from shapely.ops import linemerge
    parts = [g for g in getattr(line, "geoms", [line]) if g.geom_type == "LineString" and g.length > EPS]
    if not parts:
        return []
    merged = linemerge(parts) if len(parts) > 1 else parts[0]
    out = []
    for g in getattr(merged, "geoms", [merged]):
        cs = [(round(x, 6), round(y, 6)) for x, y in g.coords]
        run = [cs[0]]
        for q in cs[1:]:
            if len(run) >= 2:
                (x0, y0), (x1, y1) = run[-2], run[-1]
                if abs((x1 - x0) * (q[1] - y1) - (y1 - y0) * (q[0] - x1)) < 1e-9:
                    run[-1] = q
                    continue
                out.append((run[0], run[-1]))
                run = [run[-1]]
            run.append(q)
        if len(run) >= 2:
            out.append((run[0], run[-1]))
    return out


def _on_grid(v: float) -> bool:
    return abs(v / G - round(v / G)) < 1e-6


def shared_walls(v: _FloorView) -> list[dict]:
    """The walls the job's apartments of one floor share, each straight piece with the ready-made steps that move it by
    one cell: [{a, b, axis, at, k0, k1, line (the cell index of the line), text, steps: {direction: step}}]."""
    out = []
    apts = list(v.letter)
    for x in range(len(apts)):
        for y in range(x + 1, len(apts)):
            A, Bp = v.poly(apts[x]), v.poly(apts[y])
            if A is None or Bp is None:
                continue
            for (x0, y0), (x1, y1) in _straight(A.boundary.intersection(Bp.boundary)):
                if abs(x0 - x1) < 1e-9 and _on_grid(x0) and _on_grid(y0) and _on_grid(y1):
                    X = x0
                    lo, hi = sorted((y0, y1))
                    iw, j0, j1 = round(X / G), round(lo / G), round(hi / G) - 1
                    left_is_x = A.contains(_pt(X - G / 2, (lo + hi) / 2))
                    L, R = (apts[x], apts[y]) if left_is_x else (apts[y], apts[x])
                    la, lb = v.letter[L], v.letter[R]
                    n = j1 - j0 + 1
                    text = (f"{la} | {lb}: the vertical wall on x = {_num(X)} m, between the columns i = {iw - 1} ({la}) and i = {iw} ({lb}), "
                            f"j from {j0} to {j1} ({n} cell{'s' if n != 1 else ''}). To move it east by k cells: take for {la} the cells "
                            f"i = {iw} to {iw - 1} + k, j = {j0} to {j1}; west by k cells: take for {lb} the cells i = {iw} - k to {iw - 1}, "
                            f"j = {j0} to {j1}.")
                    steps = {"east": {"op": "take", "apartment": L, "rect": [iw, j0, iw, j1]},
                             "west": {"op": "take", "apartment": R, "rect": [iw - 1, j0, iw - 1, j1]}}
                    out.append({"a": L, "b": R, "axis": "v", "at": X, "line": iw, "k0": j0, "k1": j1, "text": text, "steps": steps})
                elif abs(y0 - y1) < 1e-9 and _on_grid(y0) and _on_grid(x0) and _on_grid(x1):
                    Y = y0
                    lo, hi = sorted((x0, x1))
                    jw, i0, i1 = round(Y / G), round(lo / G), round(hi / G) - 1
                    up_is_x = A.contains(_pt((lo + hi) / 2, Y - G / 2))    # the smaller j: up on the board
                    U, D = (apts[x], apts[y]) if up_is_x else (apts[y], apts[x])
                    lu, ld = v.letter[U], v.letter[D]
                    n = i1 - i0 + 1
                    text = (f"{lu} / {ld}: the horizontal wall on y = {_num(Y)} m, between the rows j = {jw - 1} ({lu}, above it on the "
                            f"board) and j = {jw} ({ld}), i from {i0} to {i1} ({n} cell{'s' if n != 1 else ''}). To move it down the "
                            f"board by k cells (to larger j): take for {lu} the cells j = {jw} to {jw - 1} + k, i = {i0} to {i1}; up by k "
                            f"cells: take for {ld} the cells j = {jw} - k to {jw - 1}, i = {i0} to {i1}.")
                    steps = {"down": {"op": "take", "apartment": U, "rect": [i0, jw, i1, jw]},
                             "up": {"op": "take", "apartment": D, "rect": [i0, jw - 1, i1, jw - 1]}}
                    out.append({"a": U, "b": D, "axis": "h", "at": Y, "line": jw, "k0": i0, "k1": i1, "text": text, "steps": steps})
    return out


def _pt(x: float, y: float):
    from shapely.geometry import Point
    return Point(x, y)


def legend_lines(v: _FloorView) -> list[str]:
    out = []
    for a, ch in v.letter.items():
        u = v.unit(a) or {}
        t = v.types.get(u.get("typeId")) or {}
        tn = u.get("typeName") or t.get("name") or "?"
        area = u.get("area")
        rng = (f", the mix's range for {tn} {_num(t.get('minArea'))} to {_num(t.get('maxArea'))} m²"
               if t.get("minArea") is not None and t.get("maxArea") is not None else "")
        ent = f" ({ch.upper()}: the cells inside its entrance)" if (v.grid == ch.upper()).any() else ""
        out.append(f"{ch} = {a}, {tn}, {area:.2f} m²{rng}{ent}" if isinstance(area, (int, float)) else f"{ch} = {a}, {tn}{rng}{ent}")
    out.append("o = another apartment (it never moves); # = a core or a corridor; . = outside")
    return out


def frame_line(floor: int) -> str:
    return (f"Floor {floor + 1}. Cell (i, j) spans x from 0.625·i to 0.625·(i + 1) m and y from 0.625·j to 0.625·(j + 1) m on "
            f"this floor. The board shows the floor as the studio's canvas does: i grows to the right, j grows downwards.")


def job_floors(job: dict) -> list[int]:
    return sorted({f for f, _ in job.values()})


def show_text(sub: dict, doc: dict, job_apartments, pictures: dict | None = None) -> str:
    """What `python tools/walls.py show` prints: per floor holding an apartment of the job the frame, the legend, the
    board, the walls the job's apartments share (with ready-made steps for k = 1) and the picture's path."""
    job = job_units(sub, job_apartments)
    out = []
    for fl in job_floors(job):
        v = _FloorView(sub, doc, job, fl)
        out += [frame_line(fl), ""] + legend_lines(v) + ["", board_text(v), ""]
        walls = shared_walls(v)
        if walls:
            out.append(f"The walls the apartments of this job share on floor {fl + 1}:")
            for w in walls:
                out.append("- " + w["text"])
                out.append("  Ready-made steps for k = 1: " + "; ".join(f"{d} {json.dumps(s)}" for d, s in w["steps"].items()) + ".")
        else:
            out.append(f"The apartments of this job on floor {fl + 1} share no wall: walls move only between them, so nothing can move here.")
        pic = (pictures or {}).get(fl)
        if pic:
            out.append(f"Picture: {pic} (the same view with ids, areas and an index tick every 5 cells; open it with your file reading tool).")
        out.append("")
    return "\n".join(out).rstrip() + "\n"


def floor_picture(sub: dict, doc: dict, job_apartments, floor: int, path, *, before: dict | None = None, title: str | None = None):
    """The PNG of one floor (matplotlib's object interface, Agg), drawn as the canvas draws it (y downwards): the
    contour, cores and corridors in grey, the other apartments with their ids, the job's apartments in their colours
    with id and area, an index tick every 5 cells. With `before` (the subdivision before the change) the job's outlines
    before are dashed, after solid, and the cells that changed hands hatched in the colour of the apartment that took
    them. Returns the path."""
    from pathlib import Path as _P

    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.figure import Figure
    from matplotlib.patches import PathPatch
    from matplotlib.path import Path as MPath

    job = job_units(sub, job_apartments)
    v = _FloorView(sub, doc, job, floor)
    v0 = _FloorView(before, doc, job, floor) if before is not None else None
    x0, x1 = v.i0 * G, (v.i1 + 1) * G
    y0, y1 = v.j0 * G, (v.j1 + 1) * G
    m = 1.6
    scale = 34.0                                   # px per metre
    W, H = (x1 - x0 + 2 * m) * scale, (y1 - y0 + 2 * m + 0.9) * scale
    dpi = 100
    fig = Figure(figsize=(W / dpi, H / dpi), dpi=dpi)
    FigureCanvasAgg(fig)
    ax = fig.add_axes((0, 0, 1, 1))
    ax.set_xlim(x0 - m, x1 + m)
    ax.set_ylim(y1 + m, y0 - m - 0.9)              # y downwards, as on the canvas; room for the title above
    ax.set_aspect("equal", adjustable="datalim")
    ax.axis("off")
    fig.patch.set_facecolor("white")

    def patch(g, **kw):
        for poly in _parts(g):
            verts, codes = [], []
            for ring in [poly.exterior, *poly.interiors]:
                cs = list(ring.coords)
                verts += cs
                codes += [MPath.MOVETO] + [MPath.LINETO] * (len(cs) - 2) + [MPath.CLOSEPOLY]
            ax.add_patch(PathPatch(MPath(verts, codes), **kw))

    for g in v.contours:
        patch(g, facecolor="#f4f4f2", edgecolor="#9a9a96", linewidth=1.0)
    for g in v.cores + v.corridors:
        patch(g, facecolor="#d9d9d6", edgecolor="#8a8a86", linewidth=0.8)
    for a, u, P in v.units:
        if a not in v.letter:
            patch(P, facecolor="#ffffff", edgecolor="#7a7a76", linewidth=1.0)
            c = P.representative_point()
            ax.text(c.x, c.y, a, fontsize=9, ha="center", va="center", color="#55534e")
    for a in v.letter:
        P = v.poly(a)
        patch(P, facecolor=v.colour[a] + "22", edgecolor="none")
    if v0 is not None:
        for a in v.letter:
            P, P0 = v.poly(a), v0.poly(a)
            if P is not None and P0 is not None:
                patch(P.difference(P0), facecolor="none", edgecolor=v.colour[a], hatch="////", linewidth=0.0)
                patch(P0, facecolor="none", edgecolor=v.colour[a], linewidth=1.4, linestyle=(0, (4, 3)))
    for a in v.letter:
        P = v.poly(a)
        patch(P, facecolor="none", edgecolor=v.colour[a], linewidth=2.6)
        u = v.unit(a) or {}
        c = P.representative_point()
        area = u.get("area")
        label = f"{v.letter[a]} = {a}\n{area:.2f} m²" if isinstance(area, (int, float)) else f"{v.letter[a]} = {a}"
        ax.text(c.x, c.y, label, fontsize=11, ha="center", va="center", color="#1d1b18", fontweight="bold",
                bbox={"boxstyle": "round,pad=0.25", "facecolor": "white", "edgecolor": v.colour[a], "alpha": 0.9})
    for i in range(v.i0, v.i1 + 2):                 # index ticks every 5 cells, i along the top, j along the left
        if i % 5 == 0:
            ax.plot([i * G, i * G], [y0 - 0.35, y0 - 0.05], color="#55534e", linewidth=0.8)
            ax.text(i * G, y0 - 0.45, str(i), fontsize=8, ha="center", va="bottom", color="#55534e")
    for j in range(v.j0, v.j1 + 2):
        if j % 5 == 0:
            ax.plot([x0 - 0.35, x0 - 0.05], [j * G, j * G], color="#55534e", linewidth=0.8)
            ax.text(x0 - 0.45, j * G, str(j), fontsize=8, ha="right", va="center", color="#55534e")
    ax.text(x0, y0 - 1.25, title or f"Floor {floor + 1}: i to the right, j downwards (cell (i, j) from 0.625·i, 0.625·j m)",
            fontsize=10, ha="left", va="bottom", color="#1d1b18")
    path = _P(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=dpi, facecolor="white")
    return path


# ------------------------------------------------------------------------------------------------------- routes --

def _body(body) -> tuple:
    body = body or {}
    p = PJ.body_project(body)
    frm = body.get("from") or PJ.current(p)
    if not frm:
        raise WallsError("the project has no subdivision yet")
    ops = body.get("ops")
    return p, frm, ([] if ops is None else ops), body.get("doc")


def preview(p, frm: str, ops, doc=None) -> dict:
    """What `walls_preview` answers: the changed floors' units, the apartments' rows, the refused ops, the notes, the
    places each entrance can take and the mix's types. Nothing is written."""
    sub = PJ.subdivision(p, frm)
    r = apply(sub, export_of(p, frm, doc), ops)
    return {"from": frm, "floors": r["floors"], "apartments": r["apartments"], "problems": r["problems"], "refused": r["refused"],
            "notes": r["notes"], "changed": r["changed"], "entrances": r["entrances"], "types": r["types"]}


def _walls_preview(query, body):
    p, frm, ops, doc = _body(body)
    return 200, preview(p, frm, ops, doc)


def _whole(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _xy(v) -> bool:
    return isinstance(v, (list, tuple)) and len(v) == 2 and all(isinstance(q, (int, float)) and not isinstance(q, bool) and math.isfinite(q)
                                                                for q in v)


def carry_form(carry) -> dict:
    """The `carry` of a walls save checked for its form; WallsError (nothing is written) when it is not
    `{<apt>: {from: <design id>, legend: {<char>: <type>}, cells: [[i, j, <char>], ...] (world cells), doors: [{room, from,
    at: [X, Y], hinge?, opens?}] (world metres; the details in world terms, `carried_plan`), furniture?: {format, rooms:
    {<char>: [pieces in world metres]}}, open?: [{rooms: [<char>, <char>], at: [X, Y]}], walls?: [{room, at: [X, Y]}]
    (drawing format 2: the room lines and free-standing walls at their side's midpoint in world metres), notes?: [words]
    (what the page's moves did to them: followed the moved wall, dropped)}}`. What a plan holds is judged later, per
    apartment (`carried_plan`, `edits.malformed`)."""
    if carry is None:
        return {}
    if not isinstance(carry, dict):
        raise WallsError("carry maps an apartment to its plan after the moved walls: {<apt>: {from, legend, cells, doors, furniture?}}")
    for apt, c in carry.items():
        if not isinstance(apt, str) or not PJ.APT_RE.match(apt):
            raise WallsError(f"carry: bad apartment id {apt!r}")
        if not isinstance(c, dict) or not isinstance(c.get("from"), str) or not c["from"]:
            raise WallsError(f"carry {apt}: from must name the design the plan was carried from")
        if not isinstance(c.get("legend"), dict) or not c["legend"]:
            raise WallsError(f"carry {apt}: legend must map room characters to their types")
        cells = c.get("cells")
        if not isinstance(cells, list) or not cells or len(cells) > MAX_CELLS:
            raise WallsError(f"carry {apt}: cells must be a list of 1 to {MAX_CELLS} world cells [i, j, <char>]")
        if not all(isinstance(x, (list, tuple)) and len(x) == 3 and _whole(x[0]) and _whole(x[1]) and isinstance(x[2], str) and len(x[2]) == 1
                   for x in cells):
            raise WallsError(f"carry {apt}: a cell is [i, j, <char>], two whole numbers and a room character")
        doors = c.get("doors")
        if doors is None:
            doors = []
        if not isinstance(doors, list) or len(doors) > MAX_CELLS or not all(
                isinstance(d, dict) and isinstance(d.get("room"), str) and isinstance(d.get("from"), str) and _xy(d.get("at")) for d in doors):
            raise WallsError(f"carry {apt}: a door is {{room, from, at: [X, Y]}}, its side's midpoint in world metres")
        if c.get("furniture") is not None and not isinstance(c["furniture"], dict):
            raise WallsError(f"carry {apt}: furniture is the architect's placement {{format, rooms}} or absent")
        op, fw = c.get("open") or [], c.get("walls") or []
        if not isinstance(op, list) or len(op) > MAX_CELLS or not all(
                isinstance(e, dict) and isinstance(e.get("rooms"), list) and len(e["rooms"]) == 2
                and all(isinstance(r, str) for r in e["rooms"]) and _xy(e.get("at")) for e in op):
            raise WallsError(f"carry {apt}: a room line is {{rooms: [<char>, <char>], at: [X, Y]}}, its side's midpoint in world metres")
        if not isinstance(fw, list) or len(fw) > MAX_CELLS or not all(
                isinstance(e, dict) and isinstance(e.get("room"), str) and _xy(e.get("at")) for e in fw):
            raise WallsError(f"carry {apt}: a free-standing wall is {{room, at: [X, Y]}}, its side's midpoint in world metres")
        notes = c.get("notes") or []
        if not isinstance(notes, list) or len(notes) > 50 or not all(isinstance(x, str) and len(x) <= 300 for x in notes):
            raise WallsError(f"carry {apt}: notes are words of what the moves did to the plan's room lines and free walls")
    if len(json.dumps(carry, ensure_ascii=False)) > MAX_CARRY_BYTES:
        raise WallsError("carry is too large")
    return carry


def _half(v: float):
    """`v` on the half grid (a cell side's midpoint coordinate), as written in a plan (an integer as int); None off it."""
    h = round(v * 2) / 2
    if abs(h - v) > 1e-6:
        return None
    return int(h) if float(h).is_integer() else h


def _plan_details(d: dict, sign: float) -> dict:
    """A carried door's direction set by hand (world terms, `carry_form`) in the plan's terms: `sign` is the frame's
    along the door (`sy` for a door in a vertical wall, `sx` in a horizontal one); where it is -1 the plan's low end lies
    at the world's high end, so the hinge turns. A door holding neither detail is automatic (AP60) and stays so (none
    written); one holding either is set by hand and gets both (the other its default); a value of neither kind is kept
    as it came (`edits.malformed`)."""
    h, o = d.get("hinge"), d.get("opens")
    if h is None and o is None:
        return {}
    out = {}
    if h is None or h in ("low", "high"):
        out["hinge"] = "high" if ((h or "low") == "high") != (sign < 0) else "low"
    else:
        out["hinge"] = h
    out["opens"] = "room" if o is None else o
    return out


def carried_plan(brief: dict, c: dict) -> tuple[dict | None, str | None]:
    """The page's plan of an apartment after the moved walls (one `carry` entry: world cells, doors and furniture in
    world metres) in the grid of the apartment's new brief: each world cell (i, j) is the plan cell
    (floor((sx (i + 0.5) G - ox) / G), floor((sy (j + 0.5) G - oy) / G)) of the brief's canonical frame, a door's
    midpoint (sx X - ox, sy Y - oy) / G, a furniture point (sx X - ox, sy Y - oy) (`furniture.to_plan`). A door's details
    (AP30) come in world terms, `hinge` "high" at the higher world coordinate along its wall, "low" at the lower, for a
    door whose direction is set by hand (an automatic door, AP60, carries none), and are written in the plan's
    (`_plan_details`): the hinge turned where the frame mirrors the axis the door runs along, both details written, a
    value of neither kind kept for `edits.malformed` to name. A plan of drawing format 2 keeps its
    room lines and free-standing walls (`open`, `walls`, each midpoint mapped as a door's; P3, H120). Returns
    (plan, None), or (None, why) when the cells do not cover the new outline exactly (a cell outside it, a cell of it
    without a room, two rooms on one cell), the frame is off the floor's grid, a door, a room line or a free wall is not
    on a cell side, or the furniture is malformed. The rest (legend types, doors naming rooms, where a room line or a
    free wall lies) is `edits.malformed`'s."""
    from stc.floorplan import furniture as FU
    from . import edits as ED
    fr = ((brief.get("extra") or {}).get("canonical_frame") or {}).get("value")
    if not isinstance(fr, dict) or not all(isinstance(fr.get(k), (int, float)) for k in ("sx", "sy", "ox", "oy")):
        return None, "its new brief does not say where its outline lies (no canonical frame)"
    G = float(brief.get("grid_m") or G_DEFAULT)
    sx, sy, ox, oy = fr["sx"], fr["sy"], fr["ox"], fr["oy"]
    rows = list((brief.get("outline") or {}).get("rows") or [])
    H = len(rows)
    cells: dict = {}
    for i, j, ch in c["cells"]:
        u, v = (sx * (i + 0.5) * G - ox) / G, (sy * (j + 0.5) * G - oy) / G
        x, y = math.floor(u), math.floor(v)
        if abs(u - x - 0.5) > 1e-6 or abs(v - y - 0.5) > 1e-6:
            return None, "its new outline is not on the floor's 0.625 m grid"
        if cells.get((x, y), ch) != ch:
            return None, f"two rooms on the cell ({i}, {j})"
        cells[(x, y)] = ch
    outside = sum(1 for x, y in cells if not ED._inside(rows, x, y))
    if outside:
        return None, f"{outside} cell{'s' if outside != 1 else ''} of the plan {'lie' if outside != 1 else 'lies'} outside its new outline"
    grid, missing = [], 0
    for r, row in enumerate(rows):
        y = H - 1 - r
        out = []
        for x, rc in enumerate(row):
            ch = "#" if rc == "#" else cells.get((x, y))
            if ch is None:
                missing += 1
                ch = "."
            out.append(ch)
        grid.append("".join(out))
    if missing:
        return None, f"{missing} cell{'s' if missing != 1 else ''} of its new outline {'have' if missing != 1 else 'has'} no room"
    doors = []
    for k, d in enumerate(c.get("doors") or []):
        X, Y = float(d["at"][0]), float(d["at"][1])
        at = [_half((sx * X - ox) / G), _half((sy * Y - oy) / G)]
        if None in at or ED.side_cells(at) is None:
            return None, f"door {k + 1} is not on a cell side of its new grid"
        doors.append({"room": d["room"], "from": d["from"], "at": at, **_plan_details(d, sy if float(at[0]).is_integer() else sx)})
    plan = {"shape_id": brief.get("id"), "variant": "carried", "concept": "", "legend": dict(c["legend"]), "grid": grid, "doors": doors}
    for key, word in (("open", "room line"), ("walls", "free-standing wall")):
        out = []
        for k, e in enumerate(c.get(key) or []):
            X, Y = float(e["at"][0]), float(e["at"][1])
            at = [_half((sx * X - ox) / G), _half((sy * Y - oy) / G)]
            if None in at or ED.side_cells(at) is None:
                return None, f"{word} {k + 1} is not on a cell side of its new grid"
            out.append({"rooms": sorted(e["rooms"]), "at": at} if key == "open" else {"room": e["room"], "at": at})
        if out:
            plan[key] = sorted(out, key=lambda e: e["at"])
    fu = c.get("furniture")
    if fu is not None:
        probs = ED.furniture_problems(fu, c["legend"])
        if probs:
            return None, probs[0]
        plan["furniture"] = dict(fu, rooms={ch: FU.to_plan(brief, pcs) for ch, pcs in fu["rooms"].items()})
    return plan, None


def _neighbours(r: dict, changed: set) -> dict:
    """{apartment: [the changed apartments of its floor whose new outline shares a wall with its own]}."""
    Polygon = _shp()[0]
    names = {(a["floor"], a["unitId"]): a["id"] for a in r["sub"].get("apartments") or []}
    out: dict = {}
    for fl in r["sub"].get("floors") or []:
        ps = []
        for u in fl.get("units") or []:
            aid = names.get((fl.get("floor"), u.get("id")))
            if aid in changed and u.get("rings"):
                ps.append((aid, Polygon([(q["x"], q["y"]) for q in u["rings"][0]])))
        for a, P in ps:
            out[a] = [b for b, Q in ps if b != a and P.boundary.intersection(Q.boundary).length > EPS]
    return out


def carry_designs(p, frm: str, res: dict, r: dict, carry: dict) -> tuple[list, list]:
    """The rooms that follow (EDITOR.md 2.8, AP27 point 2): for each carried apartment whose outline changed in the new
    subdivision `res["id"]`, its plan in its new brief's grid (`carried_plan`) saved as a design of kind `edit` there and
    accepted once measured (`edits.save_carried`). Returns (carried [{apartment, design, job, state}], not carried
    [{apartment, why}]); an apartment not carried keeps its design, shown faded as before."""
    from . import designs as DS
    from . import edits as ED
    from . import jobs as J
    sid = res["id"]
    if res.get("again"):
        return [], [{"apartment": a, "why": f"{sid} has these walls already; nothing was carried"} for a in carry]
    changed = set(res.get("outline_changed") or [])
    ids = {a["id"] for a in res.get("apartments") or []}
    near = _neighbours(r, changed)
    done, left = [], []
    for apt, c in carry.items():
        try:
            if apt not in ids:
                why = f"{sid} has no apartment {apt}"
            elif apt not in changed:
                why = "its outline did not change, so its design still fits"
            else:
                f = DS.fit_of(p, c["from"], frm, apt)
                if f["why"] or f["fits"] is not True:
                    why = f"{c['from']} is no design of {apt} that fits it in {frm}" + (f": {f['why']}" if f["why"] else "")
                else:
                    plan, why = carried_plan(PJ.apartment_brief(p, sid, apt), c)
                    if plan is not None:
                        s = ED.save_carried(p, sid, apt, c["from"], plan, frm, near.get(apt) or [], c.get("notes") or [])
                        done.append({"apartment": apt, "design": s["design"], "job": s["job"], "state": s["state"]})
                        continue
        except (ED.EditError, PJ.ProjectError, J.JobError) as e:
            why = str(e)
        except Exception as e:   # noqa: BLE001  (the walls are saved; this apartment's design is not carried)
            why = f"{type(e).__name__}: {e}"
        left.append({"apartment": apt, "why": why})
    return done, left


def save(p, frm: str, ops, doc=None, carry=None, fresh=False) -> dict:
    """Apply `ops` to `frm` again and save the result as a new subdivision (`project.save_edited`). Refused when an op
    is refused, nothing changes or `carry` is not of its form (`carry_form`). With `carry` (the page's plans of the
    apartments whose rooms follow the moved walls, EDITOR.md 2.8) each changed apartment's plan becomes a design of
    kind `edit` in the new subdivision (`carry_designs`); the answer adds `carried` [{apartment, design, job, state}]
    and `not_carried` [{apartment, why}], and the carried apartments leave `not_fitting`, in the answer and in the
    subdivision's `edited` record (`project.record_carry`). With `fresh` (the outlines moved in the Floor step, H300:
    a change of the subdivision empties the steps after it) the new subdivision starts without interiors: nothing is
    carried and the designs in use of `frm` stay with `frm`."""
    if fresh not in (True, False, None):
        raise WallsError("fresh must be true or false")
    carry = None if fresh else carry_form(carry)
    sub = PJ.subdivision(p, frm)
    r = apply(sub, export_of(p, frm, doc), ops)
    if r["problems"]:
        raise WallsError("not saved: " + "; ".join(f"step {x['op'] + 1}: {x['why']}" for x in r["problems"]))
    if not r["changed"]:
        raise WallsError("nothing changed: move a wall, change a type or move an entrance first")
    res = PJ.save_edited(p, frm, r, ops, keep_designs=not fresh)
    done, left = carry_designs(p, frm, res, r, carry) if carry else ([], [])
    if carry and not res.get("again"):     # the carried apartments no longer count as not fitting (`project.record_carry`)
        res = dict(res, not_fitting=PJ.record_carry(p, res["id"], done, left)["not_fitting"])
    return dict(res, carried=done, not_carried=left)


def _walls_save(query, body):
    p, frm, ops, doc = _body(body)
    return 200, save(p, frm, ops, doc, (body or {}).get("carry"), (body or {}).get("fresh") or False)


ROUTES = {("POST", PREFIX + "walls_preview"): _walls_preview,
          ("POST", PREFIX + "walls_save"): _walls_save}
