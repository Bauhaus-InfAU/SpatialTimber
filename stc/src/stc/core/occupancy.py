"""Taken over from the research code: `experiments/E13_fem-pruning-test-buildings/scripts/occupancy.py` (sha256 09a629d14dacceafe8139df21edf8d1fe58956971450bc3dd6889ee157686805).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: Counter, G, Point, SIDES, SYM, canon_of, context_signature, floor_raster, grid_frame, math, occurrence, outlines, shapelib, sym_cell, sym_side, transform_layout, world_cell_of_canonical.
"""
from __future__ import annotations

import math

from collections import Counter

from shapely.geometry import Point

from . import grid_common as C

from . import outlines as outlines

shapelib = C.shapelib

G = C.G

SIDES = outlines.SIDES

def canon_of(u):
    p = shapelib.clean_ring(u["rings"][0])
    return shapelib.canonical_mirrored(p)

def occurrence(doc, fl, ui, u):
    contours = [outlines.poly_of(c["points"]) for c in doc["building"]["contours"]]
    cores = [outlines.poly_of(c["points"]) for c in doc["building"]["cores"]]
    can = canon_of(u)
    outline_m = can.points
    W, H, cells, _ = outlines.rasterise(outline_m)
    others = [outlines.poly_of(v["rings"][0]) for k, v in enumerate(fl["units"]) if k != ui]
    corridors = [outlines.poly_of(r) for r in fl["corridors"]]
    sides = []
    flag_counts = Counter()
    door_sides = []
    ent = u.get("entrance")
    a = can.map_point(ent["a"]) if ent else None
    b = can.map_point(ent["b"]) if ent else None
    for (i, j, s) in outlines.boundary_sides(W, H, cells):
        mx, my = outlines.side_mid(i, j, s)
        nx, ny = SIDES[s]
        wp = Point(outlines.world_of(can, mx + 0.2 * nx, my + 0.2 * ny))
        if not any(c.contains(wp) for c in contours):
            flag = "facade"
        elif any(c.contains(wp) for c in cores):
            flag = "core"
        elif any(c.contains(wp) for c in corridors):
            flag = "corridor"
        elif any(o.contains(wp) for o in others):
            flag = "party"
        else:
            flag = "other"
        is_door = bool(ent) and outlines.seg_dist((mx, my), a, b) <= 0.2
        sides.append({"cell": [i, j], "side": s, "flag": flag, "door": is_door})
        flag_counts[flag] += 1
        if is_door:
            door_sides.append((i, j, s))
    if ent and not door_sides:
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        best = min(sides, key=lambda sd: outlines.seg_dist(outlines.side_mid(sd["cell"][0], sd["cell"][1], sd["side"]), mid, mid))
        best["door"] = True
        door_sides.append((best["cell"][0], best["cell"][1], best["side"]))
    door_flags = Counter(sd["flag"] for sd in sides if sd["door"])
    rec = {
        "key": can.key,
        "type": u["typeName"],
        "types": {u["typeName"]: 1},
        "width_grids": shapelib.r3(W), "depth_grids": shapelib.r3(H),
        "width_m": shapelib.r3(W * G), "depth_m": shapelib.r3(H * G),
        "area_m2": shapelib.r3(abs(shapelib.signed_area(outline_m))),
        "raster_area_m2": shapelib.r3(len(cells) * C.CELL_AREA),
        "net_area_m2": u["area"],
        "corners": len(outline_m),
        "outline_m": [[x, y] for x, y in outline_m],
        "outline_grids": [[shapelib.r3(x / G), shapelib.r3(y / G)] for x, y in outline_m],
        "W": W, "H": H,
        "cells": [list(c) for c in cells],
        "sides": sides,
        "edge_summary": dict(flag_counts),
        "door": {"sides": [list(d) for d in door_sides], "a_m": list(a) if a else None, "b_m": list(b) if b else None,
                 "flags": dict(door_flags)},
        "canon": {"sx": can.sx, "sy": can.sy, "ox": can.ox, "oy": can.oy},
    }
    return rec

def context_signature(rec):
    return (rec["key"], rec["type"],
            tuple(sorted((sd["cell"][0], sd["cell"][1], sd["side"], sd["flag"]) for sd in rec["sides"])),
            tuple(sorted(tuple(d) for d in rec["door"]["sides"])))

SYM = {"id": (1, 1), "mx": (-1, 1), "my": (1, -1), "mxy": (-1, -1)}

def sym_cell(c, sym, W, H):
    fx, fy = SYM[sym]
    i, j = c
    return (W - 1 - i if fx < 0 else i, H - 1 - j if fy < 0 else j)

def sym_side(s, sym):
    fx, fy = SYM[sym]
    if fx < 0 and s in "WE":
        s = "E" if s == "W" else "W"
    if fy < 0 and s in "NS":
        s = "N" if s == "S" else "S"
    return s

def transform_layout(lay, sym, W, H):
    """Apply a mirror symmetry of the outline to an E12 layout (grid rows top first, doors in grid units)."""
    fx, fy = SYM[sym]
    grid = list(lay["grid"])
    if fx < 0:
        grid = [row[::-1] for row in grid]
    if fy < 0:
        grid = grid[::-1]
    doors = []
    for d in lay.get("doors", []) or []:
        x, y = d["at"]
        doors.append({**d, "at": [W - x if fx < 0 else x, H - y if fy < 0 else y]})
    out = dict(lay)
    out["grid"] = grid
    out["doors"] = doors
    return out

def grid_frame(doc):
    pts = [(p["x"], p["y"]) for c in doc["building"]["contours"] for p in c["points"]]
    x0 = min(p[0] for p in pts)
    y0 = min(p[1] for p in pts)
    x1 = max(p[0] for p in pts)
    y1 = max(p[1] for p in pts)
    W = int(round((x1 - x0) / G))
    H = int(round((y1 - y0) / G))
    assert abs(x0 / G - round(x0 / G)) < 1e-6 and abs(y0 / G - round(y0 / G)) < 1e-6, "contour not on the grid"
    return x0, y0, W, H

def floor_raster(doc, fl):
    """owner[(I, J)] = ('outside',) | ('core', core_id) | ('corridor', k) | ('unit', unit_id)."""
    x0, y0, W, H = grid_frame(doc)
    contours = [outlines.poly_of(c["points"]) for c in doc["building"]["contours"]]
    cores = [(c["id"], outlines.poly_of(c["points"])) for c in doc["building"]["cores"]]
    corrs = [(k, outlines.poly_of(r)) for k, r in enumerate(fl["corridors"])]
    units = [(u["id"], outlines.poly_of(u["rings"][0])) for u in fl["units"]]
    owner = {}
    conflicts = []
    for J in range(H):
        for I in range(W):
            p = Point(x0 + (I + 0.5) * G, y0 + (J + 0.5) * G)
            if not any(c.contains(p) for c in contours):
                owner[(I, J)] = ("outside",)
                continue
            hits = [("core", cid) for cid, poly in cores if poly.contains(p)]
            hits += [("corridor", k) for k, poly in corrs if poly.contains(p)]
            hits += [("unit", uid) for uid, poly in units if poly.contains(p)]
            if not hits:
                owner[(I, J)] = ("void",)
            else:
                owner[(I, J)] = hits[0]
                if len(hits) > 1:
                    conflicts.append(((I, J), hits))
    return owner, conflicts

def world_cell_of_canonical(canon, i, j, x0, y0):
    sx, sy, ox, oy = canon["sx"], canon["sy"], canon["ox"], canon["oy"]
    wx = sx * ((i + 0.5) * G + ox)
    wy = sy * ((j + 0.5) * G + oy)
    return (int(math.floor((wx - x0) / G + 1e-9)), int(math.floor((wy - y0) / G + 1e-9)))
