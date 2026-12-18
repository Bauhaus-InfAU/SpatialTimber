"""The pre-check of the picked building on the server (Q2, ticket T032, IN146; 2026-12-10; since 2026-12-15 the board
"The outline's size check in 2D": a warning, never a block).

A building larger than the structure model's raster (32 x 96 nodes of 0.625 m, the long side along the 96: at most
19.375 x 59.375 m; `stc/structure/vendor/stbridge/encode.py` `make_frame`) is not refused: nothing is blocked, only the
structure is skipped (`SKIPPED`, "outline too large"). A fill (`fill.start`) runs on it and gives each apartment the first
of its complying interiors without the structure engine (`fill._run`); a structure run (`structure.start`) is not started
and answers {run: null, skipped, why}; `structure.state` says `skipped` while the subdivision has no run; the Floor
ranking asks no structure value of its options (`ranking.structure_scores`). The page measures the same rule live
(`web/src/building/outlineCheck.ts`; both are tested on one table of cases against `make_frame`).

The switch: `STC_STUDIO_PRECHECK` (default on; `0`, `off`, `false` or `no` switches it off, as version 53 behaved: the
engine is asked and fails on its own). `info` answers it as `precheck`, so the page follows the same switch.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

from . import texts as T

ENV = "STC_STUDIO_PRECHECK"
ROWS, COLS, GRID = 32, 96, 0.625
MAX_WIDTH, MAX_LENGTH = (ROWS - 1) * GRID, (COLS - 1) * GRID
LIMIT = f"{MAX_WIDTH:g} x {MAX_LENGTH:g} m"
SKIPPED = "outline too large"          # the structure's state on a building too large (the page's STRUCTURE_SKIPPED)


def on() -> bool:
    """The switch: on unless `STC_STUDIO_PRECHECK` says 0, off, false or no."""
    return (os.environ.get(ENV) or "1").strip().lower() not in ("0", "off", "false", "no")


def raster_refusal(building: dict) -> str | None:
    """Why the building's outline does not fit the structure model's raster, or None (also without contours). Counted
    as the structure code counts it: every contour's points together, the long side along the columns, cells rounded as
    Python rounds (half to even), nodes = cells + 1."""
    pts = [(float(p["x"]), float(p["y"])) for c in (building or {}).get("contours") or [] for p in c.get("points") or []]
    if not pts:
        return None
    w = max(x for x, _ in pts) - min(x for x, _ in pts)
    h = max(y for _, y in pts) - min(y for _, y in pts)
    a, b = round(w / GRID), round(h / GRID)
    if min(a, b) + 1 <= ROWS and max(a, b) + 1 <= COLS:
        return None
    return T.coded(f"the building's outline is {w:.2f} x {h:.2f} m, larger than the structure model takes (at most {LIMIT}): "
                   f"the structure is not checked", "structure.skipped.why", w=round(w, 2), h=round(h, 2), maxw=MAX_WIDTH, maxl=MAX_LENGTH)


def refusal_of(subdivision_dir) -> str | None:
    """Why the structure is skipped for a subdivision's export (`export.json`, its `building`), in words, or None (the
    switch off, no export, it fits)."""
    if not on():
        return None
    f = Path(subdivision_dir) / "export.json"
    try:
        doc = json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return raster_refusal(doc.get("building") if isinstance(doc, dict) else None)


def skip_of(subdivision_dir) -> dict | None:
    """{skipped: SKIPPED, why} when the structure is skipped for this subdivision (`refusal_of`), else None."""
    why = refusal_of(subdivision_dir)
    if not why:
        return None
    return T.beside({"skipped": T.coded(SKIPPED, "structure.skipped"), "why": why}, "skipped", "why")
