"""Taken over from the research code: `optimizer_tasks_work/scripts_task04/doorwall_t04.py` (sha256 6553e6a603107c4612b8acb347adc402354c0b6857a8a7734e00390697b0aa5b).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: DOOR_CELLS, ENTRANCE_RE, G, HERE, RECORDS_OUT, RULE, SIDE_D, TDIR, WORK, _INDEX, _index, _lobbies, _num, _owner, apply, defaultdict, door_wall_of, entrance_of, geometry_signature, is_entrance, json, os, re, shape_with_entrance, side_line, side_mid, side_seg, split_doors, wall_runs.
"""
from __future__ import annotations

import json

import os

import re

from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))

WORK = os.path.dirname(HERE)

TDIR = os.path.join(WORK, "task_04")

RECORDS_OUT = os.path.join(TDIR, "door_wall_records.json")

G = 0.625

RULE = "R12"

DOOR_CELLS = 2          # Martin 2026-10-12: at most 2 cells; 1 cell (0.625 m) cannot hold the 1.0 m leaf, so exactly 2

ENTRANCE_RE = re.compile(r"^\?*entrance$")   # "entrance" as written; "?entrance" after the archive's relabel (archive_lib.relabel)

SIDE_D = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}

def side_seg(i, j, s):
    """Cell side as a segment in grid units: ((x0, y0), (x1, y1)), x0 <= x1, y0 <= y1."""
    return {"S": ((i, j), (i + 1, j)), "N": ((i, j + 1), (i + 1, j + 1)), "W": ((i, j), (i, j + 1)), "E": ((i + 1, j), (i + 1, j + 1))}[s]

def side_mid(i, j, s):
    (a, b), (c, d) = side_seg(i, j, s)
    return ((a + c) / 2, (b + d) / 2)

def side_line(i, j, s):
    """(orientation, line, position): 'h' wall at y = line spanning x in [pos, pos+1]; 'v' at x = line spanning y."""
    if s == "S":
        return ("h", j, i)
    if s == "N":
        return ("h", j + 1, i)
    if s == "W":
        return ("v", i, j)
    return ("v", i + 1, j)

def wall_runs(sides):
    """Contiguous straight runs of boundary sides, grouped by side letter and line (the apartment lies on one side of a
    run). Returns [{"side": s, "o": o, "line": line, "a": a, "b": b, "sides": [[i, j, s], ...]}], a..b in grid units."""
    by = defaultdict(dict)
    for i, j, s in sides:
        o, line, pos = side_line(i, j, s)
        by[(s, o, line)][pos] = [i, j, s]
    out = []
    for (s, o, line), m in sorted(by.items()):
        ps = sorted(m)
        start = prev = ps[0]
        for p in ps[1:] + [None]:
            if p is None or p != prev + 1:
                out.append({"side": s, "o": o, "line": line, "a": start, "b": prev + 1, "sides": [m[k] for k in range(start, prev + 1)]})
                if p is not None:
                    start = p
            if p is not None:
                prev = p
    return out

def _lobbies(cores):
    from shapely.geometry import Polygon, box
    out = []
    for c in cores:
        P = Polygon([(p["x"], p["y"]) for p in c["points"]])
        x0, y0, x1, y1 = P.bounds
        ll = [e for e in c["plan"] if e["kind"] == "lobby-line"]
        if not ll:
            continue
        (ax, ay), (bx, by) = [(p["x"], p["y"]) for p in ll[0]["points"]][:2]
        if abs(ay - by) < 1e-6:
            out.append(box(x0, y0, x1, ay) if ay - y0 < y1 - ay else box(x0, ay, x1, y1))
        else:
            out.append(box(x0, y0, ax, y1) if ax - x0 < x1 - ax else box(ax, y0, x1, y1))
    return out

def geometry_signature(shape):
    """Outline key, side flags and app door sides (the record signature without the type)."""
    return json.dumps([shape["key"], sorted([sd["cell"][0], sd["cell"][1], sd["side"], sd["flag"]] for sd in shape["sides"]),
                       sorted(list(d) for d in shape["door"]["sides"])], separators=(",", ":"))

_INDEX = None

def _index():
    global _INDEX
    if _INDEX is None:
        _INDEX = {}
        if os.path.exists(RECORDS_OUT):
            with open(RECORDS_OUT, encoding="utf-8") as fh:
                doc = json.load(fh)
            for rid, v in doc["records"].items():
                sig = v["signature"]
                cur = {tuple(x) for x in v["sides"]}
                _INDEX[sig] = cur if sig not in _INDEX else (_INDEX[sig] & cur)
    return _INDEX

def door_wall_of(shape):
    """Set of door-wall sides (i, j, s) of a shape context, or None when unknown. shape["door_wall"] (written into a batch
    shapes.json) first, else the record file by geometry signature (records of the same outline, flags and app door)."""
    dw = shape.get("door_wall")
    if isinstance(dw, dict) and "sides" in dw:
        return {tuple(x) for x in dw["sides"]}
    if "key" not in shape or "sides" not in shape or "door" not in shape:
        return None
    return _index().get(geometry_signature(shape))

def is_entrance(d):
    return isinstance(d, dict) and isinstance(d.get("from"), str) and bool(ENTRANCE_RE.match(d["from"]))

def split_doors(lay):
    doors = lay.get("doors") or []
    return [d for d in doors if is_entrance(d)], [d for d in doors if not is_entrance(d)]

def _owner(shape, lay):
    W, H = shape["W"], shape["H"]
    grid = lay.get("grid") or []
    if len(grid) != H or any(len(r) != W for r in grid):
        return None
    own = {}
    for r, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch != "#":
                own[(x, H - 1 - r)] = ch
    return own

def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None

def entrance_of(shape, lay):
    """Validate the layout's entrance entries against the shape's door wall (rule R12).
    Returns None when the layout has no entrance entry (the app door is used), else a dict:
    {"valid": bool, "fails": [R12 messages], "sides": [[i, j, s], [i, j, s]] (valid only), "a_m", "b_m" (canonical metres),
     "room": char, "at": [[x, y], ...]}."""
    ents, _ = split_doors(lay)
    if not ents:
        return None
    out = {"valid": False, "fails": [], "sides": None, "room": None, "at": [e.get("at") for e in ents], "n": len(ents)}
    pre = f"{RULE} entrance"
    if len(ents) > DOOR_CELLS:
        out["fails"].append(f"{pre} spans {len(ents)} cell sides; it may take at most {DOOR_CELLS} (1.25 m, the opening for the 1.0 m door "
                            f"leaf): give exactly {DOOR_CELLS} entries with \"from\": \"entrance\"")
        return out
    if len(ents) < DOOR_CELLS:
        out["fails"].append(f"{pre} has {len(ents)} cell side; it needs exactly {DOOR_CELLS} consecutive cell sides on the door wall (one cell, "
                            f"0.625 m, cannot hold the 1.0 m door leaf)")
        return out
    cells = {tuple(c) for c in shape["cells"]}
    dw = door_wall_of(shape)
    if dw is None:
        out["fails"].append(f"{pre}: no door wall is known for this outline, so no entrance can be placed (leave the entrance out)")
        return out
    own = _owner(shape, lay)
    sides = []
    for e in ents:
        at = e.get("at")
        if not (isinstance(at, (list, tuple)) and len(at) == 2 and _num(at[0]) is not None and _num(at[1]) is not None):
            out["fails"].append(f"{pre} side {at}: 'at' must be [x, y] in grid units")
            continue
        x, y = _num(at[0]), _num(at[1])
        fx, fy = x - round(x), y - round(y)
        on_h = abs(fy) < 1e-6 and abs(abs(fx) - 0.5) < 1e-6      # horizontal side: y whole, x = k + 0.5
        on_v = abs(fx) < 1e-6 and abs(abs(fy) - 0.5) < 1e-6      # vertical side: x whole, y = k + 0.5
        if not (on_h or on_v):
            out["fails"].append(f"{pre} side at [{x:g}, {y:g}] is off the grid: give the midpoint of one cell side (one coordinate whole, the "
                                f"other ending in .5, e.g. [6.5, 2] for the side from x = 6 to 7 on the line y = 2)")
            continue
        cand = []
        if on_h:
            i, yy = int(round(x - 0.5)), int(round(y))
            cand = [(i, yy, "S"), (i, yy - 1, "N")]
        else:
            xx, j = int(round(x)), int(round(y - 0.5))
            cand = [(xx, j, "W"), (xx - 1, j, "E")]
        hit = None
        for (i, j, s) in cand:
            dx, dy = SIDE_D[s]
            if (i, j) in cells and (i + dx, j + dy) not in cells:
                hit = (i, j, s)
        if hit is None:
            out["fails"].append(f"{pre} side at [{x:g}, {y:g}] is not on the apartment outline")
            continue
        if hit not in dw:
            fl = {(sd["cell"][0], sd["cell"][1], sd["side"]): sd["flag"] for sd in shape["sides"]}.get(hit)
            out["fails"].append(f"{pre} side at [{x:g}, {y:g}] is not on the door wall (d on the board); it borders {fl}")
            continue
        sides.append((hit, e))
    if out["fails"]:
        return out
    (s1, e1), (s2, e2) = sorted(sides, key=lambda t: side_line(*t[0])[2])
    o1, l1, p1 = side_line(*s1[0:3])
    o2, l2, p2 = side_line(*s2[0:3])
    if not (s1[2] == s2[2] and o1 == o2 and l1 == l2 and p2 == p1 + 1):
        out["fails"].append(f"{pre}: the two sides {list(s1)} and {list(s2)} are not consecutive on one straight stretch of the door wall")
        return out
    rooms = {e1.get("room"), e2.get("room")}
    if len(rooms) != 1:
        out["fails"].append(f"{pre}: both sides must name the same room (got {sorted(map(str, rooms))})")
        return out
    room = rooms.pop()
    if own is not None:
        got = {own.get((s1[0], s1[1])), own.get((s2[0], s2[1]))}
        if got != {room}:
            out["fails"].append(f"{pre}: the cells behind the opening belong to {sorted(map(str, got))}, not to the one room '{room}' named in "
                                "the entries (the 1.25 m opening must lie in the wall of one room)")
            return out
    (ax, ay), _ = side_seg(*s1)
    _, (bx, by) = side_seg(*s2)
    out.update(valid=True, sides=[list(s1), list(s2)], room=room, a_m=[ax * G, ay * G], b_m=[bx * G, by * G],
               centre=[(ax + bx) / 2, (ay + by) / 2])
    return out

def shape_with_entrance(shape, ent):
    """Shape context with the chosen entrance as its door (sides flagged door, door segment = the 2 sides)."""
    door = {tuple(s) for s in ent["sides"]}
    sh = dict(shape)
    sh["sides"] = [dict(sd, door=(sd["cell"][0], sd["cell"][1], sd["side"]) in door) for sd in shape["sides"]]
    sh["door"] = {"sides": [list(s) for s in ent["sides"]], "a_m": list(ent["a_m"]), "b_m": list(ent["b_m"]),
                  "flags": {}, "chosen_by_designer": True}
    sh["door_app"] = shape.get("door")
    return sh

def apply(shape, lay):
    """(shape for E12, layout for E12, entrance info or None). Without entrance entries: unchanged objects."""
    ents, rest = split_doors(lay)
    if not ents:
        return shape, lay, None
    ent = entrance_of(shape, lay)
    lay2 = dict(lay, doors=rest)
    if ent["valid"]:
        return shape_with_entrance(shape, ent), lay2, ent
    return shape, lay2, ent
