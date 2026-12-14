"""The pre-check of the picked building on the server (Q2, ticket T032, IN146; 2026-12-10).

A building larger than the structure model's raster (32 x 96 nodes of 0.625 m, the long side along the 96: at most
19.375 x 59.375 m; `stc/structure/vendor/stbridge/encode.py` `make_frame`) is refused before anything runs on it: a
fill (`fill.start`) and a structure run (`structure.start`) of a subdivision whose building is too large are refused in
words naming the limit, instead of failing inside the engine after the apartments were collected. The page refuses it
in the brief first (`web/src/site/precheck.ts`); the flat roof and the outline from it are the page's.

The switch: `STC_STUDIO_PRECHECK` (default on; `0`, `off`, `false` or `no` switches it off, as version 53 behaved).
`info` answers it as `precheck`, so the page follows the same switch.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

ENV = "STC_STUDIO_PRECHECK"
ROWS, COLS, GRID = 32, 96, 0.625
MAX_WIDTH, MAX_LENGTH = (ROWS - 1) * GRID, (COLS - 1) * GRID
LIMIT = f"{MAX_WIDTH:g} x {MAX_LENGTH:g} m"


def on() -> bool:
    """The switch: on unless `STC_STUDIO_PRECHECK` says 0, off, false or no."""
    return (os.environ.get(ENV) or "1").strip().lower() not in ("0", "off", "false", "no")


def raster_refusal(building: dict) -> str | None:
    """Why the building's outline does not fit the structure model's raster, or None (also without contours). Counted
    as the structure code counts it: nodes = cells + 1, the long side along the columns."""
    pts = [(float(p["x"]), float(p["y"])) for c in (building or {}).get("contours") or [] for p in c.get("points") or []]
    if not pts:
        return None
    w = max(x for x, _ in pts) - min(x for x, _ in pts)
    h = max(y for _, y in pts) - min(y for _, y in pts)
    a, b = round(w / GRID), round(h / GRID)
    if min(a, b) + 1 <= ROWS and max(a, b) + 1 <= COLS:
        return None
    return (f"the building's outline is {w:.2f} x {h:.2f} m, larger than the structure model takes (at most {LIMIT}): "
            f"nothing runs on it; make the outline smaller or pick another building")


def refusal_of(subdivision_dir) -> str | None:
    """The refusal for a subdivision's export (`export.json`, its `building`), or None (switch off, no export, fits)."""
    if not on():
        return None
    f = Path(subdivision_dir) / "export.json"
    try:
        doc = json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return raster_refusal(doc.get("building") if isinstance(doc, dict) else None)
