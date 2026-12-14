"""Room topology from cells only, without an outline trace (measures G04, G05, G06; archive_design.md section 2).

Bit quads (Gray 1971): every grid vertex looks at the 2 x 2 cells around it. With n(Q1) the vertices with one room cell,
n(Q3) with three and n(QD) with two diagonal cells, the Euler number of the cell set under 4-connectivity is
E = (n(Q1) - n(Q3) + 2 n(QD)) / 4 (components minus holes, holes counted as 8-connected gaps). From it:

- components: 4-connected components (breadth-first search, as E12 `check._connected`);
- holes = components - E;
- pinch vertices = n(QD) (two cells meeting only at a corner);
- corners = n(Q1) + n(Q3) + 2 n(QD) (convex plus reflex vertices; a pinch vertex counts twice). For a simple room this is
  the vertex count of `filters.outline_of_cells` (collinear points removed).

A room is simple when it has one component, no hole and no pinch vertex. Only a simple room is ever traced
(`filters.outline_of_cells` can loop at a pinch point, `rules.md` rule 3).
"""
from __future__ import annotations

from collections import deque


def components(cells) -> int:
    cs = set(map(tuple, cells))
    seen = set()
    n = 0
    for c in sorted(cs):
        if c in seen:
            continue
        n += 1
        seen.add(c)
        q = deque([c])
        while q:
            i, j = q.popleft()
            for nb in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if nb in cs and nb not in seen:
                    seen.add(nb)
                    q.append(nb)
    return n


def bit_quads(cells) -> dict:
    cs = set(map(tuple, cells))
    q1 = q3 = qd = 0
    verts = set()
    for (i, j) in cs:
        for v in ((i, j), (i + 1, j), (i, j + 1), (i + 1, j + 1)):
            verts.add(v)
    for (x, y) in verts:
        a = (x - 1, y - 1) in cs
        b = (x, y - 1) in cs
        c = (x - 1, y) in cs
        d = (x, y) in cs
        n = a + b + c + d
        if n == 1:
            q1 += 1
        elif n == 3:
            q3 += 1
        elif n == 2 and ((a and d) or (b and c)):
            qd += 1
    return {"q1": q1, "q3": q3, "qd": qd}


def room_topology(cells) -> dict:
    bq = bit_quads(cells)
    euler4 = (bq["q1"] - bq["q3"] + 2 * bq["qd"])
    if euler4 % 4:
        raise ValueError("bit quads: Euler number not an integer")
    euler = euler4 // 4
    comp = components(cells)
    holes = comp - euler
    pinch = bq["qd"]
    return {"components": comp, "euler": euler, "holes": holes, "pinch_vertices": pinch,
            "corners": bq["q1"] + bq["q3"] + 2 * bq["qd"], "simple": comp == 1 and holes == 0 and pinch == 0}
