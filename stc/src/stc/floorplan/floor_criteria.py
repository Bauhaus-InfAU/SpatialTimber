"""Floor's criteria from the outlines alone, besides furnishable, shape and structure (T028, H364; decision
IN132; `criteria_pool.json`, step floor). Read by `option_scores.scores` and the studio's `ranking.scores` per option
(`more`), from the option briefs it has made and the option's storeys of the export (no plan, no archive). Moved from
`stc_studio.floor_criteria` (2026-12-13, with `option_scores`); the studio imports it from here.

- `facade`: per apartment its facade metres (the brief's facade edges, in grid steps of 0.625 m) over 2.5 m per room
  its type needs (`option_scores.rooms_of`; 4 squares a room, the repaired program's facade rule), at most 1; the mean over
  the apartments. A type whose rooms are not known counts 1.
- `two_sided`: the share of apartments with facade edges on two or more sides.
- `circulation`: {share, corridor_m2, core_m2, gross_m2}: the corridors' area of every storey plus the cores' area times
  the storeys, over the building's contour area times the storeys. The page scales the share over the kept options
  (the leanest 1, the most 0), as it does her penalty points (`studio/pipeline.ts`).

Each is a number from 0 to 1 (the circulation's share too), None when it cannot be read.
"""
from __future__ import annotations

ROOM_M = 2.5                # 4 squares of 0.625 m of facade a room


def _area(points) -> float:
    """The area of a ring of {x, y} points or [x, y] pairs (shoelace)."""
    pts = [(p["x"], p["y"]) if isinstance(p, dict) else (p[0], p[1]) for p in points or []]
    if len(pts) < 3:
        return 0.0
    s = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]):
        s += x1 * y2 - x2 * y1
    return abs(s) / 2.0


def _ring(c):
    return c.get("points") if isinstance(c, dict) else c


def facade_of(brief: dict) -> float | None:
    from . import option_scores as R
    edges = brief.get("edges") or []
    m = sum(abs(float(e["to"]) - float(e["from"])) for e in edges if e.get("kind") == "facade") * float(brief.get("grid_m") or R.G)
    k = R.rooms_of(brief.get("apartment_type"))
    if not k:
        return 1.0
    return round(min(1.0, m / (k * ROOM_M)), 4)


def two_sided_of(brief: dict) -> bool:
    return len({e.get("side") for e in brief.get("edges") or [] if e.get("kind") == "facade"}) >= 2


def circulation_of(doc: dict, option: dict) -> dict | None:
    b = doc.get("building") or {}
    floors = option.get("floors") or []
    n = len(floors)
    contour = sum(_area(_ring(c)) for c in b.get("contours") or [])
    if not n or contour <= 0:
        return None
    corr = sum(_area(_ring(c)) for fl in floors for c in fl.get("corridors") or [])
    core = sum(_area(_ring(c)) for c in b.get("cores") or []) * n
    gross = contour * n
    return {"share": round((corr + core) / gross, 4), "corridor_m2": round(corr, 2), "core_m2": round(core, 2),
            "gross_m2": round(gross, 2)}


def more(doc: dict, option: dict, apartments: list) -> dict:
    """{facade, two_sided, circulation} of one option (module docstring); `apartments` its option briefs."""
    briefs = [a["brief"] for a in apartments or []]
    fac = [f for f in (facade_of(b) for b in briefs) if f is not None]
    try:
        circ = circulation_of(doc, option)
    except Exception:   # noqa: BLE001  (an export without the rings: not known)
        circ = None
    return {"facade": round(sum(fac) / len(fac), 4) if fac else None,
            "two_sided": round(sum(1 for b in briefs if two_sided_of(b)) / len(briefs), 4) if briefs else None,
            "circulation": circ}
