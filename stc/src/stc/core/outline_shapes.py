"""Taken over from the research code: `experiments/E2_shape-catalogue/scripts/shapelib.py` (sha256 5f3f80ed3222178ad9ae60c6c65993ab8b64dd6751633abd9b7a64d369d4bad0).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: Canon, EPS, Iterable, bbox, canonical, canonical_mirrored, clean_ring, dataclass, r3, signed_area.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from typing import Iterable

EPS = 1e-6

def r3(v: float) -> float:
    return round(v * 1000) / 1000

def clean_ring(ring: Iterable[dict | tuple]) -> list[tuple[float, float]]:
    """Open ring without closing point, duplicates and collinear vertices (mirrors cleanRing in JS)."""
    p = [(q["x"], q["y"]) if isinstance(q, dict) else (q[0], q[1]) for q in ring]
    if len(p) > 1 and abs(p[0][0] - p[-1][0]) < EPS and abs(p[0][1] - p[-1][1]) < EPS:
        p = p[:-1]
    out = []
    for i, q in enumerate(p):
        prev = p[i - 1]
        if abs(q[0] - prev[0]) > EPS or abs(q[1] - prev[1]) > EPS:
            out.append(q)
    p = out
    changed = True
    while changed and len(p) > 3:
        changed = False
        for i in range(len(p)):
            a, b, c = p[i - 1], p[i], p[(i + 1) % len(p)]
            cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
            if abs(cross) < EPS:
                p.pop(i)
                changed = True
                break
    return p

def signed_area(p: list[tuple[float, float]]) -> float:
    s = 0.0
    for i in range(len(p)):
        a, b = p[i], p[(i + 1) % len(p)]
        s += a[0] * b[1] - b[0] * a[1]
    return s / 2

def bbox(p):
    xs = [q[0] for q in p]
    ys = [q[1] for q in p]
    return min(xs), min(ys), max(xs), max(ys)

def canonical(p: list[tuple[float, float]]):
    x0, y0, _, _ = bbox(p)
    q = [(r3(v[0] - x0), r3(v[1] - y0)) for v in p]
    if signed_area(q) < 0:
        q.reverse()
    start = 0
    for i in range(1, len(q)):
        if q[i][0] < q[start][0] - EPS or (abs(q[i][0] - q[start][0]) < EPS and q[i][1] < q[start][1] - EPS):
            start = i
    q = q[start:] + q[:start]
    key = ";".join(f"{v[0]},{v[1]}" for v in q)
    return q, key

@dataclass
class Canon:
    key: str
    points: list[tuple[float, float]]
    sx: int
    sy: int
    ox: float
    oy: float

    def map_point(self, v) -> tuple[float, float]:
        x, y = (v["x"], v["y"]) if isinstance(v, dict) else (v[0], v[1])
        return (r3(self.sx * x - self.ox), r3(self.sy * y - self.oy))

    def map_dir(self, v) -> tuple[float, float]:
        x, y = (v["x"], v["y"]) if isinstance(v, dict) else (v[0], v[1])
        return (self.sx * x, self.sy * y)

def canonical_mirrored(p: list[tuple[float, float]]) -> Canon:
    """Smallest canonical key over the four mirror variants (mirrors canonicalMirrored in JS)."""
    best: Canon | None = None
    for sx, sy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
        flipped = [(sx * v[0], sy * v[1]) for v in p]
        x0, y0, _, _ = bbox(flipped)
        pts, key = canonical(flipped)
        if best is None or key < best.key:
            best = Canon(key=key, points=pts, sx=sx, sy=sy, ox=x0, oy=y0)
    assert best is not None
    return best
