"""Taken over from the research code: `experiments/E10_interior-generator/scripts/render.py` (sha256 a6dbd547ecdcda2341b24f985cc6eddcb1270abd1a16bddc2d26ee6e2fddf67f).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: EDGE_STYLE, FILL, FONT, GRID, MARGIN, SCALE, SHORT, _poly, _pt, _side_segment, render_svg.
"""
from __future__ import annotations

from .room_config import GRID

SCALE = 22.0

MARGIN = 28.0

FONT = "Helvetica, Arial, sans-serif"

FILL = {
    "Living room": "#f3e3b8", "Studio": "#f3e3b8", "Bedroom": "#c9d8ec", "Children": "#dbe6f3",
    "Kitchen": "#f4c9a8", "Bathroom": "#bfe3dc", "WC": "#d4ece7", "Corridor": "#e6e6e6",
    "Open kitchen": "#f9dcc4",
}

SHORT = {"Living room": "Living", "Studio": "Studio", "Bedroom": "Bed", "Children": "Child", "Kitchen": "Kitchen",
         "Bathroom": "Bath", "WC": "WC", "Corridor": "Hall", "Open kitchen": "Kitchen (open)"}

EDGE_STYLE = {
    "facade": 'stroke="#111" stroke-width="4"',
    "party": 'stroke="#555" stroke-width="2"',
    "corridor": 'stroke="#555" stroke-width="2" stroke-dasharray="6,4"',
    "core": 'stroke="#555" stroke-width="2" stroke-dasharray="2,3"',
    "other": 'stroke="#c33" stroke-width="2"',
}

def _pt(x_m, y_m, H):
    return (MARGIN + x_m / GRID * SCALE, MARGIN + (H - y_m / GRID) * SCALE)

def _poly(points_m, H):
    return " ".join(f"{_pt(x, y, H)[0]:.1f},{_pt(x, y, H)[1]:.1f}" for x, y in points_m)

def _side_segment(cell, side):
    i, j = cell
    if side == "S":
        return (i, j), (i + 1, j)
    if side == "N":
        return (i, j + 1), (i + 1, j + 1)
    if side == "W":
        return (i, j), (i, j + 1)
    return (i + 1, j), (i + 1, j + 1)

def render_svg(shape, an, title_lines, furn=None):
    W, H = shape["W"], shape["H"]
    width = MARGIN * 2 + W * SCALE
    height = MARGIN * 2 + H * SCALE + 14 * (len(title_lines) + 1)
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width:.0f}" height="{height:.0f}" viewBox="0 0 {width:.0f} {height:.0f}">',
           '<rect width="100%" height="100%" fill="white"/>']
    # rooms
    for r in an["rooms"]:
        out.append(f'<polygon points="{_poly(r["polygon_m"], H)}" fill="{FILL[r["type"]]}" stroke="#333" stroke-width="1.2"/>')
    # furniture (optional)
    if furn and "rooms" in furn:
        for rm in furn["rooms"]:
            for st in rm.get("steps", []):
                sb = st.get("smallBbox") or []
                if sb:
                    out.append(f'<polygon points="{_poly(sb, H)}" fill="#ffffff" fill-opacity="0.55" stroke="#777" stroke-width="0.8"/>')
                for g in st.get("geometry", []):
                    pts = g["points"]
                    if len(pts) < 2:
                        continue
                    tag = "polygon" if g.get("closed") else "polyline"
                    out.append(f'<{tag} points="{_poly(pts, H)}" fill="none" stroke="#444" stroke-width="0.9"/>')
    # outline sides by flag, door sides in red
    for sd in shape["sides"]:
        (a, b) = _side_segment(sd["cell"], sd["side"])
        p1 = _pt(a[0] * GRID, a[1] * GRID, H)
        p2 = _pt(b[0] * GRID, b[1] * GRID, H)
        style = EDGE_STYLE.get(sd["flag"], EDGE_STYLE["other"])
        out.append(f'<line x1="{p1[0]:.1f}" y1="{p1[1]:.1f}" x2="{p2[0]:.1f}" y2="{p2[1]:.1f}" {style}/>')
    # windows: light blue bars on facade runs
    for r in an["rooms"]:
        for wx, wy in r["windows"]:
            p = _pt(wx, wy, H)
            out.append(f'<circle cx="{p[0]:.1f}" cy="{p[1]:.1f}" r="3" fill="#4a90d9"/>')
    # doors: entrance (red) and room doors (white gap + mark)
    for r in an["rooms"]:
        if not r["door"]:
            continue
        p = _pt(r["door"][0], r["door"][1], H)
        if r["entered_from"] == "entrance":
            out.append(f'<circle cx="{p[0]:.1f}" cy="{p[1]:.1f}" r="5" fill="#d33" stroke="white" stroke-width="1"/>')
        else:
            out.append(f'<circle cx="{p[0]:.1f}" cy="{p[1]:.1f}" r="3.5" fill="white" stroke="#333" stroke-width="1"/>')
    # labels
    for r in an["rooms"]:
        xs = [c[0] for c in r["cells"]]
        ys = [c[1] for c in r["cells"]]
        cx = (min(xs) + max(xs) + 1) / 2 * GRID
        cy = (min(ys) + max(ys) + 1) / 2 * GRID
        if r["L"]:
            # put the label on the larger arm: use the centroid of the cells
            cx = (sum(xs) / len(xs) + 0.5) * GRID
            cy = (sum(ys) / len(ys) + 0.5) * GRID
        p = _pt(cx, cy, H)
        out.append(f'<text x="{p[0]:.1f}" y="{p[1] - 2:.1f}" font-family="{FONT}" font-size="10" text-anchor="middle" fill="#222">{SHORT[r["type"]]}</text>')
        out.append(f'<text x="{p[0]:.1f}" y="{p[1] + 9:.1f}" font-family="{FONT}" font-size="8" text-anchor="middle" fill="#444">{r["area_m2"]:.1f} m²</text>')
    y = MARGIN * 2 + H * SCALE + 4
    for k, line in enumerate(title_lines):
        out.append(f'<text x="{MARGIN:.1f}" y="{y + 12 * (k + 1):.1f}" font-family="{FONT}" font-size="9" fill="#222">{line}</text>')
    out.append("</svg>")
    return "\n".join(out)
