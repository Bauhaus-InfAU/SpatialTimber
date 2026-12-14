"""Taken over from the research code: `design_archive/scripts/checker_adapter.py` (sha256 0f4c1e4ae52dd9e4e9bd7e3de24f5d678a670413377ee6689f703cc76c9cd286).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: SYM, sym_cell, transform_layout.
"""
from __future__ import annotations

from . import occupancy as _O

SYM = _O.SYM

sym_cell = _O.sym_cell

transform_layout = _O.transform_layout
