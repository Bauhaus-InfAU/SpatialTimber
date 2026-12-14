"""Taken over from the research code: `optimizer_tasks_work/scripts/t029common.py` (sha256 39ad70944bfbdbf1522007ad03591897a9dfb1ed62fd4168eaa6e71459599e19).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: option_sig, placed_sig, shapelib.
"""
from __future__ import annotations

from . import grid_common as C

shapelib = C.shapelib

def placed_sig(u):
    """E2b placed_sig: placement-exact signature of a unit (type + sorted ring points)."""
    p = shapelib.clean_ring(u["rings"][0])
    return u["typeName"] + ":" + ";".join(f"{shapelib.r3(x)},{shapelib.r3(y)}" for x, y in sorted(p))

def option_sig(opt):
    """Subdivision signature over all storeys (V1.2): sorted floor|placed_sig of every unit."""
    return tuple(sorted(f"{fl['floor']}|{placed_sig(u)}" for fl in opt["floors"] for u in fl["units"]))
