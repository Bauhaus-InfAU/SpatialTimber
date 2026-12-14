"""Taken over from the research code: `experiments/E10_interior-generator/scripts/filters.py` (sha256 7a4043d61880f9f9fe9e5175a2a536fa8c0ccf30b8d4ca0a0af7fdca0d9774be).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: G, GRID, defaultdict, outline_of_cells, run_mid_m, runs.
"""
from __future__ import annotations

from collections import defaultdict, deque

from .room_config import GRID

G = GRID

def outline_of_cells(cells):
    """CCW rectilinear outline (grid units) of a simply connected cell set, collinear points removed."""
    cset = set(cells)
    nxt = {}
    for (i, j) in cells:
        if (i, j - 1) not in cset:
            nxt[(i, j)] = (i + 1, j)
        if (i + 1, j) not in cset:
            nxt[(i + 1, j)] = (i + 1, j + 1)
        if (i, j + 1) not in cset:
            nxt[(i + 1, j + 1)] = (i, j + 1)
        if (i - 1, j) not in cset:
            nxt[(i, j + 1)] = (i, j)
    start = min(nxt)
    loop = [start]
    cur = nxt[start]
    while cur != start:
        loop.append(cur)
        cur = nxt[cur]
    # drop collinear vertices
    out = []
    n = len(loop)
    for k in range(n):
        a, b, c = loop[k - 1], loop[k], loop[(k + 1) % n]
        if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) != 0:
            out.append(b)
    return out

def runs(sides):
    """Group unit sides into contiguous runs. A side is (orientation, line, pos): orientation 'v' means a
    vertical wall at x = line spanning y in [pos, pos+1]; 'h' a horizontal wall at y = line spanning x."""
    by_line = defaultdict(list)
    for (o, line, pos) in sides:
        by_line[(o, line)].append(pos)
    out = []
    for (o, line), ps in by_line.items():
        ps = sorted(set(ps))
        start = ps[0]
        prev = ps[0]
        for p in ps[1:] + [None]:
            if p is None or p != prev + 1:
                out.append((o, line, start, prev + 1))
                if p is not None:
                    start = p
            if p is not None:
                prev = p
    return out

def run_mid_m(run):
    o, line, a, b = run
    if o == "v":
        return [line * G, (a + b) / 2 * G]
    return [(a + b) / 2 * G, line * G]
