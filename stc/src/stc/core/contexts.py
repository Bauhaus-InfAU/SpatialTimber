"""Taken over from the research code: `optimizer_tasks_work/scripts/v2_contexts.py` (sha256 2077e57a8cefaaafd0f969b5a5885dacd0237e7b01c9a93b99e302ccdd185c4d).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: O, OWNER_FLAG, SIDE_D, T, raster_flags.
"""
from __future__ import annotations

from . import context_common as T

from . import occupancy as O

SIDE_D = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}

OWNER_FLAG = {"outside": "facade", "core": "core", "corridor": "corridor", "void": "other"}

def raster_flags(rec, u, own, x0, y0):
    """Flag of every boundary side from the world raster (E13 floor_raster, the cells build_buildings uses): the world
    cell across the side, reached through the unit's transform. Equals E13's 0.2 m polygon test on grid-aligned units;
    differs where an off-grid outline (strips engine, 1.5 m corridor) puts the canonical raster 0.4 grid off the world grid."""
    out = []
    bad = 0
    for sd in rec["sides"]:
        i, j = sd["cell"]
        dx, dy = SIDE_D[sd["side"]]
        I, J = O.world_cell_of_canonical(rec["canon"], i + dx, j + dy, x0, y0)
        o = own.get((I, J), ("outside",))
        if o[0] == "unit":
            fl = "party" if o[1] != u["id"] else "self"
        else:
            fl = OWNER_FLAG[o[0]]
        if fl == "self":
            bad += 1
        out.append(fl)
    return out, bad
