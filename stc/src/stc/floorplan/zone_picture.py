"""The picture of a plan with its zones drawn: a loggia, a storage room and every other zone of the zone list appear as
a hatched field with their name and area, where the plain picture (`tools.picture`) leaves them blank.

The rooms, doors, windows and furniture come from the same renderer as before; only the zones are added on top. Where
anything fails, the plain picture is written instead, so a picture never fails a job for this reason."""
from __future__ import annotations

from pathlib import Path

ZONE_FILL = "#e3ecd3"
ZONE_LINE = "#6b7a55"


def _zone_cells(plan: dict, H: int) -> dict:
    """{char: [[x, y], ...]} of the plan's grid, y counted from the bottom as the renderer does."""
    out: dict = {}
    grid = plan.get("grid") if isinstance(plan, dict) else None
    for r, row in enumerate(grid or []):
        for x, ch in enumerate(row if isinstance(row, str) else ""):
            if ch != "#":
                out.setdefault(ch, []).append([x, H - 1 - r])
    return out


def zone_marks(plan: dict, judged: list, H: int) -> list[str]:
    """The SVG lines of the zones: one field per cell, an outline where the zone ends, its name and its area."""
    from ..core import room_render as R
    G = R.GRID
    cells = _zone_cells(plan, H)
    out: list[str] = []
    for z in judged or []:
        mine = cells.get(z.get("char")) or []
        if not mine:
            continue
        have = {(c[0], c[1]) for c in mine}
        for (i, j) in sorted(have):
            a = R._pt(i * G, (j + 1) * G, H)
            out.append(f'<rect x="{a[0]:.1f}" y="{a[1]:.1f}" width="{R.SCALE:.1f}" height="{R.SCALE:.1f}" fill="{ZONE_FILL}"/>')
        for (i, j) in sorted(have):
            for side, nb in (("S", (i, j - 1)), ("N", (i, j + 1)), ("W", (i - 1, j)), ("E", (i + 1, j))):
                if nb in have:
                    continue
                p, q = R._side_segment((i, j), side)
                p1, p2 = R._pt(p[0] * G, p[1] * G, H), R._pt(q[0] * G, q[1] * G, H)
                out.append(f'<line x1="{p1[0]:.1f}" y1="{p1[1]:.1f}" x2="{p2[0]:.1f}" y2="{p2[1]:.1f}" stroke="{ZONE_LINE}" stroke-width="1.2"/>')
        cx = (sum(c[0] for c in mine) / len(mine) + 0.5) * G
        cy = (sum(c[1] for c in mine) / len(mine) + 0.5) * G
        p = R._pt(cx, cy, H)
        name = str(z.get("type") or "zone").replace("&", "and").replace("<", "").replace(">", "")
        out.append(f'<text x="{p[0]:.1f}" y="{p[1] - 2:.1f}" font-family="{R.FONT}" font-size="9" text-anchor="middle" fill="#222">{name}</text>')
        area = z.get("area_m2")
        if isinstance(area, (int, float)):
            out.append(f'<text x="{p[0]:.1f}" y="{p[1] + 9:.1f}" font-family="{R.FONT}" font-size="8" text-anchor="middle" fill="#444">{area:.1f} m²</text>')
    return out


def _with_zones(brief: dict, plan: dict, path: Path, r: dict, title: str, judged: list) -> bool:
    from . import tools as TL
    from ..archive import doors as D
    meas, shape = r["meas"], r["shape"]
    T = D.Toolkit.get()
    g, fres = meas["g"], meas["fres"]
    if g is None or fres is None:
        return False
    lay = D.placed_layout(meas["drawing"], meas["sym"])
    H = shape["H"]
    cells: dict = {}
    for rr, row in enumerate(lay["grid"]):
        for x, ch in enumerate(row):
            if ch != "#":
                cells.setdefault(ch, []).append([x, H - 1 - rr])
    by = {q["char"]: q for q in g["rooms"]}
    rooms = [dict(fr, cells=cells.get(ch, []), entered_from=by[ch].get("entered_from"), L=(by[ch].get("corners") or 4) > 4)
             for ch, fr in fres["rooms"].items()]
    fa = TL.furniture_of(meas["m"] or {})[0] or {}
    # a line of its own for each part of the title (split at a line break) and for each zone: a narrow plan cuts a long
    # caption line at the picture's edge (the review of 2026-12-18)
    lines = [*str(title).split("\n"), f"furniture score {fa.get('score')}", "zones (pale green):",
             *(f"{z['char']} {z['type']} {round(float(z['area_m2']), 2):g} m2" for z in judged)]
    svg = T.C.render.render_svg(D.shape_ctx(shape), {"rooms": rooms}, lines,
                                furn=meas["raw"] if meas.get("raw") and "rooms" in meas["raw"] else None)
    marks = zone_marks(plan, judged, H)
    if not marks:
        return False
    head, sep, tail = svg.rpartition("</svg>")
    if not sep:
        return False
    T.C.svg_to_png(head + "\n".join(marks) + "\n</svg>" + tail, str(path))
    return path.is_file()


def picture(brief: dict, plan: dict, path, *, run: dict | None = None, title: str | None = None, zones: dict | None = None) -> str:
    """As `tools.picture`, with the plan's zones drawn and named. Falls back to `tools.picture` on any failure."""
    from . import tools as TL
    path = Path(path)
    try:
        r = run if run is not None else TL.run_measure(brief, plan, zones)
        judged = [z for z in ((r.get("zones") or {}).get("judged") or []) if isinstance(z, dict) and z.get("char")]
        if judged and r.get("meas") is not None and not r["meas"]["parse_errors"]:
            path.parent.mkdir(parents=True, exist_ok=True)
            ttl = title or f"{brief.get('id')} {plan.get('variant') if isinstance(plan, dict) else ''}"
            if _with_zones(brief, plan, path, r, ttl, judged):
                return str(path)
    except Exception:   # noqa: BLE001
        r = run
    return TL.picture(brief, plan, path, run=r, title=title, zones=zones)
