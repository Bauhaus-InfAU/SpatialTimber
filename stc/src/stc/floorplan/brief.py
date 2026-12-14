"""The brief of one apartment (`floorplan-designer/protocol.md` section 3, format `floorplan-designer-brief@1`) and its
mapping onto an archive shape record (format 1, `sh1`), so that the plan checker and the measure code of the archive can
read a brief that is not a record of a registered brief (toolbox command 1).

- `load(path)` reads and validates a brief; `problems(brief)` lists what is wrong with the brief itself (the run stops).
- `shape_of(brief)` returns the shape record and `fit` (the reasons the archive's tools cannot read this brief, empty when
  they can). A tool that gets a brief with a non-empty `fit` says so plainly and does not guess.
- `from_archive(shape_id)` writes the brief of an archive shape record (toolbox.md, "Moved from the protocol"), in the record's frame.

Mapping (the reverse of the brief from the archive, toolbox.md "Moved from the protocol"): `cells` from the rows; every boundary side gets the `kind` of the edge stretch
that covers it, else `other` (unknown); `door_wall` from `entrance_wall`, or from `entrance` when the entrance is fixed,
or from `default_entrance` when the brief has neither (the building's own door is then the entrance to draw);
`app_door` from `entrance`, else `default_entrance`, else the first 2 sides of the longest entrance-wall stretch (a
placeholder the checker needs; a new plan must draw its entrance, AR30); `outline_key` the brief's own
`extra.source.value.outline_key` when it rasterises to the cells (studio and archive briefs), else the outline traced on
the grid. The frame is the brief's: nothing is mirrored or rotated.
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

FORMAT = "floorplan-designer-brief@1"
G = 0.625
KINDS = ("facade", "core", "corridor", "party")
TYPES = ("1r", "2r", "3r", "4r", "5r")
SIDES = ("N", "S", "E", "W")
NEW_PARTS = ("programme", "structural_grid", "supports", "shafts", "orientation", "windows", "inside_walls", "neighbours",
             "position_in_building", "extra")


class BriefError(ValueError):
    pass


# ------------------------------------------------------------------------------------------------------- reading ---

def load(path) -> dict:
    p = Path(path)
    try:
        b = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        raise BriefError(f"cannot read the brief {p}: {e}") from e
    bad = problems(b)
    if bad:
        raise BriefError(f"the brief {p} is not a valid {FORMAT}: " + "; ".join(bad))
    return b


def problems(b) -> list[str]:
    """What makes `b` no brief at all (format, id, grid, outline). Optional parts are not judged here."""
    if not isinstance(b, dict):
        return ["the brief is not a JSON object"]
    out = []
    if b.get("format") != FORMAT:
        out.append(f"format must be {FORMAT!r}, got {b.get('format')!r}")
    if not isinstance(b.get("id"), str) or not b.get("id"):
        out.append("id must be a non-empty string")
    if not isinstance(b.get("grid_m"), (int, float)) or isinstance(b.get("grid_m"), bool) or b.get("grid_m") <= 0:
        out.append("grid_m must be a positive number")
    rows = (b.get("outline") or {}).get("rows") if isinstance(b.get("outline"), dict) else None
    if not isinstance(rows, list) or not rows or not all(isinstance(r, str) for r in rows):
        out.append("outline.rows must be a non-empty list of strings")
    else:
        if len({len(r) for r in rows}) != 1 or not rows[0]:
            out.append("outline.rows must all have the same, non-zero length")
        if any(ch not in ".#" for r in rows for ch in r):
            out.append("outline.rows may hold only '.' (inside) and '#' (outside)")
        elif not any("." in r for r in rows):
            out.append("the outline has no cell")
    return out


def cells_of(b: dict) -> tuple[int, int, set]:
    rows = b["outline"]["rows"]
    H, W = len(rows), len(rows[0])
    return W, H, {(x, H - 1 - r) for r, row in enumerate(rows) for x, ch in enumerate(row) if ch == "."}


# --------------------------------------------------------------------------------------------------- side helpers ---

def stretch_sides(st: dict) -> list[tuple]:
    """The cell sides (x, y, side) of a wall stretch {side, line, from, to} (protocol 3.1), whether or not inside."""
    s, line, a, b = st["side"], st["line"], st["from"], st["to"]
    if s not in SIDES:
        raise BriefError(f"wall stretch side must be one of {SIDES}: {st}")
    line, a, b = int(round(line)), int(round(a)), int(round(b))
    if s == "N":
        return [(x, line - 1, "N") for x in range(a, b)]
    if s == "S":
        return [(x, line, "S") for x in range(a, b)]
    if s == "E":
        return [(line - 1, y, "E") for y in range(a, b)]
    return [(line, y, "W") for y in range(a, b)]


def side_of_mid(at, cells: set) -> tuple | None:
    """The outline side (x, y, side) of a side midpoint [x, y] (protocol 3.1), or None when it is not on the outline."""
    x, y = float(at[0]), float(at[1])
    if x != int(x) and y == int(y) and (x - 0.5) == int(x - 0.5):
        i, j = int(x - 0.5), int(y)
        below, above = (i, j - 1) in cells, (i, j) in cells
        if below and not above:
            return (i, j - 1, "N")
        if above and not below:
            return (i, j, "S")
        return None
    if y != int(y) and x == int(x) and (y - 0.5) == int(y - 0.5):
        i, j = int(x), int(y - 0.5)
        left, right = (i - 1, j) in cells, (i, j) in cells
        if left and not right:
            return (i - 1, j, "E")
        if right and not left:
            return (i, j, "W")
        return None
    return None


def side_mid(i: int, j: int, s: str) -> list:
    return {"S": [i + 0.5, j], "N": [i + 0.5, j + 1], "W": [i, j + 0.5], "E": [i + 1, j + 0.5]}[s]


def _num(v):
    v = float(v)
    return int(v) if v == int(v) else v


def boundary_sides(cells: set) -> list[tuple]:
    d = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}
    return sorted((i, j, s) for (i, j) in cells for s, (di, dj) in d.items() if (i + di, j + dj) not in cells)


def _side_ends_m(i: int, j: int, s: str):
    if s in ("N", "S"):
        y = (j + 1 if s == "N" else j) * G
        return [(i * G, y), ((i + 1) * G, y)]
    x = (i + 1 if s == "E" else i) * G
    return [(x, j * G), (x, (j + 1) * G)]


def door_seg(sides) -> dict:
    pts = sorted(p for sd in sides for p in _side_ends_m(*sd))
    a, b = pts[0], pts[-1]
    r = lambda v: round(v, 4)
    return {"sides": [list(s) for s in sorted(sides)], "a_m": [r(a[0]), r(a[1])], "b_m": [r(b[0]), r(b[1])]}


# ------------------------------------------------------------------------------------------------ outline checks ---

def components(cells: set) -> int:
    seen, n = set(), 0
    for c in cells:
        if c in seen:
            continue
        n += 1
        stack = [c]
        seen.add(c)
        while stack:
            i, j = stack.pop()
            for nb in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if nb in cells and nb not in seen:
                    seen.add(nb)
                    stack.append(nb)
    return n


def holes(cells: set, W: int, H: int) -> int:
    """Outside cells of the bounding box not 4-connected to its border (enclosed by the outline)."""
    out = {(i, j) for i in range(W) for j in range(H)} - cells
    reach = {(i, j) for (i, j) in out if i in (0, W - 1) or j in (0, H - 1)}
    stack = list(reach)
    while stack:
        i, j = stack.pop()
        for nb in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
            if nb in out and nb not in reach:
                reach.add(nb)
                stack.append(nb)
    return len(out - reach)


def trace_key(cells: set) -> str:
    """The outline traced on the grid as an outline key 'x,y;x,y;...' in metres (counter-clockwise, collinear points
    merged, starting at the lowest-left corner). For one piece without holes."""
    edges = defaultdict(list)   # directed boundary edges, inside on the left
    for (i, j, s) in boundary_sides(cells):
        if s == "S":
            a, b = (i, j), (i + 1, j)
        elif s == "E":
            a, b = (i + 1, j), (i + 1, j + 1)
        elif s == "N":
            a, b = (i + 1, j + 1), (i, j + 1)
        else:
            a, b = (i, j + 1), (i, j)
        edges[a].append(b)
    start = min(edges, key=lambda p: (p[1], p[0]))
    pts, cur, prev_dir = [start], start, (1, 0)
    used = set()
    while True:
        outs = [b for b in edges[cur] if (cur, b) not in used]
        if not outs:
            break
        if len(outs) > 1:   # a pinch vertex: take the sharpest left turn (keeps the inside on the left)
            def turn(b):
                d = (b[0] - cur[0], b[1] - cur[1])
                cross = prev_dir[0] * d[1] - prev_dir[1] * d[0]
                dot = prev_dir[0] * d[0] + prev_dir[1] * d[1]
                return (-cross, -dot)
            outs.sort(key=turn)
        nxt = outs[0]
        used.add((cur, nxt))
        prev_dir = (nxt[0] - cur[0], nxt[1] - cur[1])
        cur = nxt
        if cur == start:
            break
        pts.append(cur)
    simple = []
    n = len(pts)
    for k in range(n):
        a, b, c = pts[k - 1], pts[k], pts[(k + 1) % n]
        if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) != 0:
            simple.append(b)
    return ";".join(f"{_f(p[0] * G)},{_f(p[1] * G)}" for p in simple)


def _f(v: float) -> str:
    v = round(v, 4)
    return f"{v:.1f}" if v == int(v) else f"{v:g}"


def key_fits(key: str, W: int, H: int, cells: set) -> bool:
    try:
        from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
        kw, kh, kc = drawing_keys.key_raster(key)
    except Exception:   # noqa: BLE001  (a malformed key simply does not fit)
        return False
    return (kw, kh) == (W, H) and set(kc) == cells


# ---------------------------------------------------------------------------------------------- brief -> shape ---

def entrance_info(b: dict, cells: set) -> dict:
    """How the entrance is given: {mode: wall|fixed|default|none, door_wall: [sides], app_door: [sides], notes}."""
    notes = []
    bsides = set(boundary_sides(cells))

    def sides_of_mids(mids, what):
        out = []
        for at in mids or []:
            sd = side_of_mid(at, cells) if isinstance(at, (list, tuple)) and len(at) == 2 else None
            if sd is None:
                notes.append(f"{what} {at} is not a side of the outline (ignored)")
            else:
                out.append(sd)
        return out

    fixed = sides_of_mids(b.get("entrance"), "entrance side")
    default = sides_of_mids(b.get("default_entrance"), "default_entrance side")
    wall = []
    for st in b.get("entrance_wall") or []:
        ss = stretch_sides(st)
        off = [s for s in ss if s not in bsides]
        if off:
            notes.append(f"entrance_wall stretch {st} has {len(off)} sides off the outline (ignored)")
        wall += [s for s in ss if s in bsides]
    wall = sorted(set(wall))
    if fixed:
        return {"mode": "fixed", "door_wall": sorted(set(fixed)), "app_door": sorted(set(fixed)), "notes": notes}
    if wall:
        if default:
            app = sorted(set(default))
        else:
            from ..designer.board import wall_runs
            runs = sorted(wall_runs(wall), key=lambda r: (-(r["b"] - r["a"]), r["line"], r["a"]))
            app = [tuple(s) for s in runs[0]["sides"][:2]]
            notes.append(f"no default_entrance: the checker's app door is a placeholder on the entrance wall {app} (a new plan "
                         "draws its own entrance)")
        return {"mode": "wall", "door_wall": wall, "app_door": app, "notes": notes}
    if default:
        notes.append("no entrance_wall and no entrance: the building's own door (default_entrance) is the entrance to draw")
        return {"mode": "default", "door_wall": sorted(set(default)), "app_door": sorted(set(default)), "notes": notes}
    return {"mode": "none", "door_wall": [], "app_door": [], "notes": notes}


def shape_of(b: dict) -> tuple[dict | None, list[str], list[str]]:
    """(shape record or None, fit, notes). `fit`: why the archive's tools (checker, measure code, furniture program)
    cannot read this brief; empty when they can. `notes`: what the mapping did that the agent should know."""
    W, H, cells = cells_of(b)
    fit, notes = [], []
    if abs(float(b["grid_m"]) - G) > 1e-9:
        fit.append(f"the grid is {b['grid_m']} m; the checker, the measure code and the furniture program work only on {G} m cells")
    if components(cells) != 1:
        fit.append(f"the outline is in {components(cells)} pieces; the tools need one piece")
    nh = holes(cells, W, H)
    if nh:
        fit.append(f"the outline encloses {nh} outside cells (a hole); the tools need an outline without holes")
    typ = b.get("apartment_type")
    if typ not in TYPES:
        fit.append(f"apartment_type is {typ!r}; the checker needs one of {list(TYPES)} (programme, furniture sizes)")
    ent = entrance_info(b, cells)
    notes += ent["notes"]
    if ent["mode"] == "none":
        fit.append("the brief gives no entrance, entrance_wall or default_entrance; the checker needs one to judge the "
                   "entrance and reach")
    if fit:
        return None, fit, notes
    bsides = set(boundary_sides(cells))
    flag = {}
    for e in b.get("edges") or []:
        k = e.get("kind")
        if k not in KINDS:
            notes.append(f"edge kind {k!r} is not one of {list(KINDS)} (its sides stay unknown)")
            continue
        for sd in stretch_sides(e):
            if sd in bsides:
                flag[sd] = k
            else:
                notes.append(f"edge {e} covers a side {sd} that is not on the outline (ignored)")
    unknown = len(bsides) - len(flag)
    if not b.get("edges"):
        notes.append("the brief gives no edges: every outline side is unknown (no facade, so no windows: R7, the furniture "
                     "program's windows and daylight are not meaningful)")
    elif unknown:
        notes.append(f"{unknown} outline sides are not covered by an edge stretch: their kind is unknown ('other', no window)")
    app = set(ent["app_door"])
    sides = [{"cell": [i, j], "door": (i, j, s) in app, "flag": flag.get((i, j, s), "other"), "side": s}
             for (i, j, s) in sorted(bsides, key=lambda t: (t[0], t[1], t[2]))]
    summary = defaultdict(int)
    for sd in sides:
        summary[sd["flag"]] += 1
    key = None
    src = ((b.get("extra") or {}).get("source") or {}).get("value") if isinstance((b.get("extra") or {}).get("source"), dict) else None
    if isinstance(src, dict) and isinstance(src.get("outline_key"), str) and key_fits(src["outline_key"], W, H, cells):
        key = src["outline_key"]
    if key is None:
        key = trace_key(cells)
        if not key_fits(key, W, H, cells):
            return None, [f"the outline could not be written as an outline key the archive's code reads back ({key})"], notes
    c = {"key": key, "type": typ, "W": W, "H": H, "cells": sorted([list(x) for x in cells]), "sides": sides,
         "app_door": door_seg(ent["app_door"]), "edge_summary": dict(sorted(summary.items()))}
    from ..archive.importer import shapes as SH
    dw = None
    if ent["door_wall"]:
        from ..designer.board import wall_runs
        runs = wall_runs(ent["door_wall"])
        dw = {"sides": [list(s) for s in ent["door_wall"]], "runs": [{"side": r["side"], "line": r["line"], "a": r["a"], "b": r["b"]} for r in runs],
              "length_m": round(len(ent["door_wall"]) * G, 4), "n_sides": len(ent["door_wall"]),
              "max_run_grids": max(r["b"] - r["a"] for r in runs), "flags": dict(sorted({k: sum(1 for s in ent["door_wall"] if flag.get(s) == k) for k in set(flag.get(s, "other") for s in ent["door_wall"])}.items())),
              "app_door_on_door_wall": app <= set(ent["door_wall"]),
              "method": {"id": "floorplan-brief@1", "mode": ent["mode"], "port": "stc.floorplan.brief.shape_of"}}
    doc = SH.shape_doc(c, dw, None if dw else "no entrance wall in the brief")
    doc["origins"] = [{"id": b["id"], "path": "brief.json", "root": "floorplan-designer brief"}]
    return doc, [], notes


def shape_block(shape: dict) -> dict | None:
    """The outline measures (`shape` family: area, narrow cells) of a shape record, or None when they cannot be computed."""
    try:
        from ..evals.measures import shape as SM
        return SM.measure(shape, [])
    except Exception:   # noqa: BLE001
        return None


# ---------------------------------------------------------------------------------------------- archive -> brief ---

def from_archive(shape_id: str, home=None, *, record: str | None = None) -> dict:
    """The brief of an archive shape record (toolbox.md, "Moved from the protocol"), in the record's frame (the canonical frame of its outline key).
    `shape_id` may be a prefix of at least 8 characters. `record` names the apartment (default: the record name of its
    first shape link, else the first 12 characters of the shape id)."""
    from .. import config
    from ..designer.board import wall_runs
    from ..evals.library import LazyArchive
    home = Path(home if home is not None else config.resolve_home(None).path)
    a = LazyArchive(home)
    sid = shape_id
    if len(sid) < 64:
        hits = sorted({f.stem for root in (home / "archive" / "shapes" / sid[:2],) if root.is_dir() for f in root.glob(sid + "*.json")}) if len(sid) >= 8 else []
        if len(hits) != 1:
            raise BriefError(f"shape id {shape_id!r} matches {len(hits)} shapes of the archive (give at least 8 characters)")
        sid = hits[0]
    shape = a.shape(sid)
    links = [l for l in a.shape_links if l.get("shape_id") == sid]
    link = links[0] if links else {}
    W, H = shape["W"], shape["H"]
    cells = {tuple(c) for c in shape["cells"]}
    rows = ["".join("." if (i, j) in cells else "#" for i in range(W)) for j in range(H - 1, -1, -1)]
    by_kind = defaultdict(list)
    for sd in shape["sides"]:
        by_kind[sd["flag"]].append((sd["cell"][0], sd["cell"][1], sd["side"]))
    st = lambda sides: [{"side": r["side"], "line": r["line"], "from": r["a"], "to": r["b"]} for r in wall_runs(sides)]
    edges = []
    for k in KINDS:
        edges += [dict(kind=k, **x) for x in st(by_kind.get(k, []))]
    dw = [tuple(s) for s in ((shape.get("door_wall") or {}).get("sides") or [])]
    name = record or link.get("record") or sid[:12]
    b = {"format": FORMAT, "id": name,
         "project": f"SpatialTimber {link['brief']} {link.get('version') or ''}".strip() if link.get("brief") else "SpatialTimber archive",
         "message": "", "grid_m": G, "outline": {"rows": rows}, "edges": edges, "entrance_wall": st(dw),
         "default_entrance": [side_mid(*d) for d in shape["app_door"]["sides"]], "apartment_type": shape["type"],
         "occurrences": link.get("n_apartments") or 1,
         "extra": {"source": {"meaning": "the archive shape record this brief was written from, in that record's frame",
                              "value": {"shape_id": sid, "outline_key": shape["outline_key"], "record": link.get("record"),
                                        "brief": link.get("brief"), "version": link.get("version")}}}}
    unknown = sum(len(v) for k, v in by_kind.items() if k not in KINDS)
    if unknown:
        b["extra"]["unknown_sides"] = {"meaning": "outline cell sides whose kind the record does not give", "value": unknown}
    return b
