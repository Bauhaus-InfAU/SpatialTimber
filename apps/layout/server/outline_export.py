"""A drawn outline as the documents the engine and the studio read: a one-floor apartment-mix-layouts v1 export.

The outline editor of the page gives corners on the 0.625 m grid (metres, y up), a kind per side (`facade`: outer wall,
`party`: inner wall) and an entrance zone on an inner side. Neither the engine nor the studio's brief builder takes a
kind per side: both read it from what lies across the side in the building (stc.core.occupancy.floor_raster: outside
is facade, another unit is party, a corridor is corridor). So the export puts that around the apartment:
- outside the building across every outer side;
- a neighbour unit across every inner side, two cells deep;
- a corridor across the entrance zone, two cells deep;
- the building contour is the union of the three;
- the support points the visitor placed on outer walls (optional) as the building's supportPoints.
Across a concave corner one cell can face two sides of different kinds; the outer wall wins, then the corridor.

`export_of(outline, type)` gives the export; `brief_of(export)` the studio's brief of the apartment (stc
`apartment_briefs`: canonical frame, edges, entrance wall), the input of the studio's conversion. Pure functions,
no state; run in local/envs/stc (shapely).
"""
from __future__ import annotations

from shapely.geometry import box
from shapely.ops import unary_union

G = 0.625
UNIT = "a1"
DEPTH = 2
SIDE = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}


class OutlineError(ValueError):
    """An outline that cannot be an apartment; the message is shown on the page."""


def _g(v: float) -> int:
    k = round(v / G)
    if abs(k * G - v) > 1e-6:
        raise OutlineError(f"the point {v} m is off the {G} m grid")
    return k


def _inside(pts: list, x: float, y: float) -> bool:
    c = False
    for i in range(len(pts)):
        (x1, y1), (x2, y2) = pts[i - 1], pts[i]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def cells_of(outline: dict) -> tuple[set, dict]:
    """The apartment's cells (i, j) on the grid and the kind of every boundary side {(i, j, side): kind}."""
    pts = [(_g(p[0]), _g(p[1])) for p in outline["points"]]
    n = len(pts)
    if n < 4:
        raise OutlineError("an outline needs at least four corners")
    kinds = list(outline.get("kinds") or [])
    if len(kinds) != n:
        raise OutlineError("one kind per side is needed")
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        if a[0] != b[0] and a[1] != b[1]:
            raise OutlineError("sides must run along the grid")
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    cells = {(i, j) for i in range(min(xs), max(xs)) for j in range(min(ys), max(ys)) if _inside(pts, i + 0.5, j + 0.5)}
    if not cells:
        raise OutlineError("the outline holds no cell")
    # each side of the outline, cell by cell, with its kind; the entrance zone as cell sides of its side
    ent = outline.get("entrance")
    sides = {}
    for s in range(n):
        a, b = pts[s], pts[(s + 1) % n]
        L = abs(b[0] - a[0]) + abs(b[1] - a[1])
        dx, dy = (b[0] - a[0]) // L, (b[1] - a[1]) // L
        for t in range(L):
            x0, y0 = a[0] + dx * t, a[1] + dy * t
            # the unit cell this step of the side bounds, and the side of that cell
            if dx:                              # horizontal: the cell above or below
                c = (min(x0, x0 + dx), y0) if (min(x0, x0 + dx), y0) in cells else (min(x0, x0 + dx), y0 - 1)
                sd = "S" if c[1] == y0 else "N"
            else:
                c = (x0, min(y0, y0 + dy)) if (x0, min(y0, y0 + dy)) in cells else (x0 - 1, min(y0, y0 + dy))
                sd = "W" if c[0] == x0 else "E"
            if c not in cells:
                raise OutlineError("the outline crosses itself")
            k = kinds[s] if kinds[s] in ("facade", "party") else "party"
            if ent and ent.get("seg") == s and ent["t0"] - 1e-6 <= (t + 0.5) * G <= ent["t1"] + 1e-6:
                k = "entrance"
            sides[(c[0], c[1], sd)] = k
    if ent and "entrance" not in sides.values():
        raise OutlineError("the entrance zone lies on no side")
    return cells, sides


def supports_of(outline: dict) -> list:
    """The support points of the outline (optional, 2026-12-14) as the engine's building supportPoints
    [{id, x, y}]: each on an outer wall, at a grid point inside the side, never at a corner. That is where the engine
    keeps a support as a partition marker (webapp/vectors.classify_support: on the boundary, not a true corner;
    native_bc: on a facade component, else the apartment is blocked); the training floors marked them so."""
    pts = [(_g(p[0]), _g(p[1])) for p in outline["points"]]
    kinds = list(outline.get("kinds") or [])
    n, out, seen = len(pts), [], set()
    for k, q in enumerate(outline.get("supports") or []):
        if not isinstance(q, (list, tuple)) or len(q) != 2:
            raise OutlineError("a support point is [x, y] in metres")
        x, y = _g(q[0]), _g(q[1])
        on = [s for s in range(n) if _inside_side(pts[s], pts[(s + 1) % n], x, y)]
        if not on:
            raise OutlineError("a support point must lie inside a side, not at a corner")
        if any(kinds[s] != "facade" for s in on):
            raise OutlineError("a support point must lie on an outer wall")
        if (x, y) in seen:
            raise OutlineError("two support points at one place")
        seen.add((x, y))
        out.append({"id": f"s{k + 1}", "x": round(x * G, 6), "y": round(y * G, 6)})
    return out


def _inside_side(a: tuple, b: tuple, x: int, y: int) -> bool:
    """(x, y) strictly between the ends of the axis-parallel side a-b (grid units)."""
    if a[0] == b[0] == x:
        return min(a[1], b[1]) < y < max(a[1], b[1])
    if a[1] == b[1] == y:
        return min(a[0], b[0]) < x < max(a[0], b[0])
    return False


def _rings(cells: set) -> list:
    """The polygons of a set of cells as rings of {x, y} in metres (outer rings only)."""
    u = unary_union([box(i * G, j * G, (i + 1) * G, (j + 1) * G) for i, j in cells]).buffer(0)
    polys = [u] if u.geom_type == "Polygon" else list(u.geoms)
    out = []
    for p in polys:
        p = p.simplify(1e-6)
        ring = [{"x": round(x, 6), "y": round(y, 6)} for x, y in p.exterior.coords]
        out.append(ring)
    return out


def export_of(outline: dict, apt_type: str) -> dict:
    """The one-floor export of the drawn apartment (`UNIT`) of type `apt_type` (1r to 5r) with its surroundings."""
    if apt_type not in ("1r", "2r", "3r", "4r", "5r"):
        raise OutlineError("the type must be 1r to 5r")
    cells, sides = cells_of(outline)
    facing = {}                                 # cell across a side -> the kinds it faces
    for (i, j, sd), k in sides.items():
        dx, dy = SIDE[sd]
        facing.setdefault((i + dx, j + dy), set()).add(k)
    near, corr = set(), set()
    for (i, j, sd), k in sides.items():
        if k == "facade":
            continue
        dx, dy = SIDE[sd]
        for d in range(1, DEPTH + 1):
            c = (i + dx * d, j + dy * d)
            if c in cells or "facade" in facing.get(c, ()):
                break
            (corr if k == "entrance" or "entrance" in facing.get(c, ()) else near).add(c)
    near -= corr
    ring = _rings(cells)
    if len(ring) != 1:
        raise OutlineError("the outline must be one piece")
    area = round(len(cells) * G * G, 3)
    unit = {"id": UNIT, "typeId": "t" + apt_type[0], "typeName": apt_type, "area": area, "geometricArea": area, "rings": ring,
            "violations": [], "plannedAs": None}
    ent = [(i, j, sd) for (i, j, sd), k in sides.items() if k == "entrance"]
    if ent:
        # the entrance segment: the middle metre of the zone, as the subdivision app writes it
        pts = sorted(((i + (0.5 if sd in "NS" else (1 if sd == "E" else 0))) * G, (j + (0.5 if sd in "EW" else (1 if sd == "N" else 0))) * G) for i, j, sd in ent)
        sd = ent[0][2]
        horiz = sd in "NS"
        lo = min(p[0 if horiz else 1] for p in pts) - G / 2
        hi = max(p[0 if horiz else 1] for p in pts) + G / 2
        mid, half = (lo + hi) / 2, min(0.5, (hi - lo) / 2)
        line = pts[0][1 if horiz else 0]
        a, b = (mid - half, mid + half)
        dx, dy = SIDE[sd]
        unit["entrance"] = {"a": {"x": a, "y": line} if horiz else {"x": line, "y": a},
                            "b": {"x": b, "y": line} if horiz else {"x": line, "y": b},
                            "inward": {"x": -dx, "y": -dy}}
    units = [unit]
    for k, r in enumerate(_rings(near) if near else []):
        from shapely.geometry import Polygon
        ar = round(Polygon([(q["x"], q["y"]) for q in r]).area, 3)
        units.append({"id": f"n{k + 1}", "typeId": "t1", "typeName": "1r", "area": ar, "geometricArea": ar, "rings": [r],
                      "violations": [], "plannedAs": None})
    contour = _rings(cells | near | corr)
    if len(contour) != 1:
        raise OutlineError("the building around the outline falls apart")
    return {"format": "apartment-mix-layouts", "version": 1, "units": "m", "gridStep": G,
            "building": {"floors": 1, "contours": [{"id": "contour-1", "name": "Contour 1", "points": contour[0][:-1]}],
                         "cores": [], "supportPoints": supports_of(outline)},
            "types": [{"id": f"t{n}", "name": f"{n}r"} for n in range(1, 6)], "plans": [], "current": None,
            "options": [{"index": 0, "floors": [{"floor": 0, "units": units,
                                                  "corridors": [r[:-1] for r in _rings(corr)] if corr else []}]}]}


def brief_of(export: dict) -> dict:
    """The studio's brief of the drawn apartment (stc.floorplan.apartment_briefs), its id `UNIT`."""
    from stc.floorplan.apartment_briefs import apartment_briefs
    out = apartment_briefs(export, {f"0/{UNIT}": UNIT}, project="Layout Generator")
    return out["briefs"][UNIT]
