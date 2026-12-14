"""Taken over from the research code: `experiments/E13_fem-pruning-test-buildings/scripts/e13common.py` (sha256 9b16a1cfd69baa69d5ca6c7b667597cb12e4aaee1b2b9930b201f54b2e9f05a5).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: CELL_AREA, G, shapelib.
"""
from __future__ import annotations

G = 0.625

CELL_AREA = G * G

from . import outline_shapes as shapelib
