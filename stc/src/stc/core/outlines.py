"""Taken over from the research code: `experiments/E10_interior-generator/scripts/outlines.py` (sha256 e14610601a243c3038137dddb0a36aa39d807127ce4ac64bd1c3ca31b5df3b52).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: G, Point, Polygon, SIDES, boundary_sides, poly_of, rasterise, ring_xy, seg_dist, side_mid, world_of.
"""
from __future__ import annotations

from shapely.geometry import Point, Polygon

from . import room_config as config

from . import outline_shapes as shapelib

G = config.GRID

SIDES = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}

def ring_xy(ring):
    return [(p["x"], p["y"]) for p in ring]

def poly_of(ring):
    pts = ring_xy(ring)
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    return Polygon(pts).buffer(0)

def world_of(can: shapelib.Canon, cx: float, cy: float):
    """Inverse of Canon.map_point: canonical metres back to world metres."""
    return (can.sx * (cx + can.ox), can.sy * (cy + can.oy))

def rasterise(outline_m):
    poly = Polygon(outline_m)
    xs = [p[0] for p in outline_m]
    ys = [p[1] for p in outline_m]
    W = int(round((max(xs) - min(xs)) / G))
    H = int(round((max(ys) - min(ys)) / G))
    cells = []
    for j in range(H):
        for i in range(W):
            if poly.contains(Point((i + 0.5) * G, (j + 0.5) * G)):
                cells.append((i, j))
    return W, H, cells, poly

def boundary_sides(W, H, cells):
    cset = set(cells)
    out = []
    for (i, j) in cells:
        for s, (dx, dy) in SIDES.items():
            if (i + dx, j + dy) not in cset:
                out.append((i, j, s))
    return out

def side_mid(i, j, s):
    if s == "S":
        return ((i + 0.5) * G, j * G)
    if s == "N":
        return ((i + 0.5) * G, (j + 1) * G)
    if s == "W":
        return (i * G, (j + 0.5) * G)
    return ((i + 1) * G, (j + 0.5) * G)

def seg_dist(p, a, b):
    px, py = p
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
    return ((px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2) ** 0.5
