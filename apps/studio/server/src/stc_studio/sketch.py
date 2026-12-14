"""The sketch of a comment (T018; decisions AP13, AP24; `STEP2.md` section 1 and "The architect's
answers"): strokes the architect draws with pen or mouse, resolved to the apartments and rooms they cross or enclose, and a
picture the agents read. A sketch is part of a comment (`canvas.py`); this module only checks, resolves and draws.

A sketch as the page sends it: `{floor, strokes: [[[x, y], ...], ...], shown: {apartment: design id | null}}`, the
strokes in the floor's own frame (metres, as comment anchors), `floor` the storey index from 0, `shown` what the canvas
drew in the apartments the strokes touch. Stored with the comment as `{floor, strokes, shown, resolved, picture}`.

`resolved` = `{floor, apartments: [{id, share, encloses, design, outline_key, rooms: [{key, name, crossed, enclosed}],
local}], outside}`: each stroke is a line, closed (also an area) when its ends lie within 0.6 m and it is longer than
2 m; an apartment is listed when a stroke crosses it or a closed stroke's area overlaps it; `share` is the part of the
strokes' length inside it, `encloses` true when a closed area covers at least half of it; a room is `crossed` by a
line through it and `enclosed` when a closed area covers at least half of it; `local` gives every stroke in that
apartment's brief grid units (the inverse of the brief's canonical frame: x = (sx * X - ox) / G, y = (sy * Y - oy) / G,
y counted from the bottom edge of the outline rows), so an agent can lay the curve on `board.txt`.

The picture (matplotlib's object interface, Agg, no pyplot): the floor's contour, cores and corridors in grey, the
apartments with their ids, the shown designs' rooms in the room colours of the page with their names, the strokes in
red, the comment's text beside the first stroke, a 1 m scale bar; cropped to the strokes' box plus 3 m (at least 12 m
wide and 9 m high), long side 1400 px; y downwards as on the canvas.
"""
from __future__ import annotations

import io
import math
from pathlib import Path

from . import project as PJ

MAX_STROKES = 20
MAX_POINTS = 2000
CLOSE_M = 0.6
CLOSE_MIN_LEN_M = 2.0
ENCLOSE_SHARE = 0.5
MARGIN_M = 3.0
MIN_WIDTH_M = 12.0
MIN_HEIGHT_M = 9.0
LONG_PX = 1400
ROOM_COLOUR = {"Living room": "#EBC9B7", "Studio": "#E4BBA4", "Bedroom": "#C6D8EA", "Children": "#DAE6F2",
               "Kitchen": "#CDD5C0", "Open kitchen": "#DEE3D4", "Bathroom": "#C2CDD5", "WC": "#D6DDE2",
               "Corridor": "#F4F0E7"}   # apps/studio/web/src/design/model.ts ROOM_COLOUR
OTHER_ROOM = "#E3DACC"


class SketchError(ValueError):
    pass


# ------------------------------------------------------------------------------------------------------- checks --

def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and abs(v) < 1e6


def check(p, sid: str | None, sketch) -> dict:
    """The sketch as sent, checked: {floor, strokes, shown}. Raises SketchError."""
    if not isinstance(sketch, dict):
        raise SketchError("a sketch must be an object {floor, strokes, shown}")
    if not sid:
        raise SketchError("a sketch needs a subdivision")
    floor = sketch.get("floor")
    if not isinstance(floor, int) or isinstance(floor, bool) or floor < 0:
        raise SketchError("the sketch's floor must be the storey index (a whole number from 0)")
    if floor not in {fl.get("floor") for fl in PJ.subdivision(p, sid).get("floors") or []}:
        raise SketchError(f"subdivision {sid} has no floor {floor + 1}")
    strokes = sketch.get("strokes")
    if not isinstance(strokes, list) or not strokes:
        raise SketchError("a sketch needs at least one stroke")
    if len(strokes) > MAX_STROKES:
        raise SketchError(f"a sketch has at most {MAX_STROKES} strokes")
    out, n = [], 0
    for s in strokes:
        if not isinstance(s, list) or len(s) < 2:
            raise SketchError("a stroke is a list of at least two points [x, y]")
        pts = []
        for q in s:
            if not (isinstance(q, (list, tuple)) and len(q) == 2 and _num(q[0]) and _num(q[1])):
                raise SketchError("a point of a stroke must be [x, y] in metres")
            pts.append([round(float(q[0]), 3), round(float(q[1]), 3)])
        n += len(pts)
        out.append(pts)
    if n > MAX_POINTS:
        raise SketchError(f"a sketch has at most {MAX_POINTS} points (it has {n}); the page simplifies the strokes")
    known = {a["id"] for a in PJ.apartments(p, sid)}
    shown = {}
    raw = sketch.get("shown") or {}
    if not isinstance(raw, dict):
        raise SketchError("shown must be {apartment: design id or null}")
    for k, v in raw.items():
        if k in known:
            if v is not None and not isinstance(v, str):
                raise SketchError("shown must be {apartment: design id or null}")
            shown[k] = v or None
    return {"floor": floor, "strokes": out, "shown": shown}


# ------------------------------------------------------------------------------------------------- the geometry --

def _poly(rings):
    from shapely.geometry import Polygon
    rs = [[(float(q["x"]), float(q["y"])) if isinstance(q, dict) else (float(q[0]), float(q[1])) for q in r] for r in rings or []]
    rs = [r for r in rs if len(r) >= 3]
    if not rs:
        return None
    g = Polygon(rs[0], rs[1:])
    return g if g.is_valid else g.buffer(0)


def units_of(p, sid: str, floor: int) -> dict:
    """{apartment: polygon} of the subdivision's units on `floor` (the floor's own frame, as the canvas draws them)."""
    sub = PJ.subdivision(p, sid)
    by_unit = {(a["floor"], a["unitId"]): a["id"] for a in PJ.apartments(p, sid)}
    out = {}
    for fl in sub.get("floors") or []:
        if fl.get("floor") != floor:
            continue
        for u in fl.get("units") or []:
            apt = by_unit.get((floor, u.get("id")))
            g = _poly(u.get("rings")) if apt else None
            if g is not None and not g.is_empty:
                out[apt] = g
    return out


def corridors_of(p, sid: str, floor: int) -> list:
    sub = PJ.subdivision(p, sid)
    out = []
    for fl in sub.get("floors") or []:
        if fl.get("floor") == floor:
            for r in fl.get("corridors") or []:
                g = _poly([r])
                if g is not None and not g.is_empty:
                    out.append(g)
    return out


def building_of(p, sid: str) -> tuple[list, list]:
    """The contour and core polygons of the building version the subdivision is on (empty when the project has none)."""
    try:
        doc = PJ.load(p)
        s = next((x for x in doc.get("subdivisions") or [] if x.get("id") == sid), None)
        vid = PJ.version_of(s) if s else None
        v = next((x for x in PJ.version_list(doc) if x.get("id") == vid), None) if vid else None
        b = (v or {}).get("building") or doc.get("building") or {}
    except Exception:   # noqa: BLE001  (the picture goes without the building)
        b = {}
    contours, cores = [], []
    for sh in b.get("shapes") or []:
        g = _poly([sh.get("points") or []])
        if g is not None:
            (contours if sh.get("kind") == "contour" else cores if sh.get("kind") == "core" else []).append(g)
    for k, lst in (("contours", contours), ("cores", cores)):
        for sh in b.get(k) or []:
            g = _poly([sh.get("points") or []])
            if g is not None:
                lst.append(g)
    return contours, cores


def design_rooms(p, pid: str | None) -> list[dict]:
    """The rooms of design `pid` placed in the building ({key, name, type, rings} in the floor's frame), or []."""
    if not pid:
        return []
    try:
        from stc.floorplan import drawing as SD
        from . import jobs as J
        from . import queue as Q
        jid, apt, _ = J.parse_proposal(pid)
        brief = J.plan_brief(p, pid) or {}
        plan = Q.load(J.plan_path(p, pid)) or {}
        d = SD.drawing(brief, plan)
    except Exception:   # noqa: BLE001  (a design that cannot be read is left out)
        return []
    return list(d.get("rooms") or []) if d.get("placed") else []


def _frame(brief: dict) -> dict | None:
    fr = ((brief.get("extra") or {}).get("canonical_frame") or {}).get("value")
    return fr if isinstance(fr, dict) and all(k in fr for k in ("sx", "sy", "ox", "oy")) else None


def to_local(brief: dict, strokes) -> list | None:
    """The strokes (metres, the floor's frame) in the brief's grid units: the inverse of world = (sx * (x * G + ox),
    sy * (y * G + oy)); None when the brief has no canonical frame."""
    fr = _frame(brief)
    if fr is None:
        return None
    G = float(brief.get("grid_m") or 0.625)
    sx, sy, ox, oy = float(fr["sx"]), float(fr["sy"]), float(fr["ox"]), float(fr["oy"])
    return [[[round((sx * X - ox) / G, 3), round((sy * Y - oy) / G, 3)] for X, Y in s] for s in strokes]


def to_world(brief: dict, local) -> list:
    """`to_local` the other way (for the tests and the agents' tools)."""
    fr = _frame(brief)
    G = float(brief.get("grid_m") or 0.625)
    return [[[round(fr["sx"] * (x * G + fr["ox"]), 6), round(fr["sy"] * (y * G + fr["oy"]), 6)] for x, y in s] for s in local]


def lines_of(strokes) -> tuple[list, list]:
    """(lines, closed areas) of the strokes: a stroke is closed when its ends lie within 0.6 m and it is longer than 2 m."""
    from shapely.geometry import LineString, Polygon
    lines, areas = [], []
    for s in strokes:
        ln = LineString([tuple(q) for q in s])
        lines.append(ln)
        if len(s) >= 3 and math.dist(s[0], s[-1]) <= CLOSE_M and ln.length > CLOSE_MIN_LEN_M:
            a = Polygon([tuple(q) for q in s])
            a = a if a.is_valid else a.buffer(0)
            if not a.is_empty and a.area > 0:
                areas.append(a)
    return lines, areas


def apartment_at(p, sid: str, floor: int, xy) -> str | None:
    """The apartment of `sid` on `floor` under the point `xy` (the floor's frame), or None."""
    from shapely.geometry import Point
    q = Point(float(xy[0]), float(xy[1]))
    return next((apt for apt, g in units_of(p, sid, floor).items() if g.covers(q)), None)


def resolve(p, sid: str, sk: dict) -> dict:
    """The apartments and rooms a checked sketch crosses or encloses (see the module's text)."""
    from shapely.ops import unary_union
    floor = sk["floor"]
    units = units_of(p, sid, floor)
    lines, areas = lines_of(sk["strokes"])
    total = sum(ln.length for ln in lines) or 1.0
    area = unary_union(areas) if areas else None
    accepted = PJ.accepted_of(p, sid) or {}
    inside_len = 0.0
    out = []
    for apt, g in units.items():
        ln_in = sum(ln.intersection(g).length for ln in lines)
        crossed = any(ln.intersects(g) and ln.intersection(g).length > 1e-6 for ln in lines)
        cover = area.intersection(g).area if area is not None else 0.0
        if not crossed and cover <= 1e-6:
            continue
        inside_len += ln_in
        design = sk["shown"].get(apt) if apt in sk["shown"] else accepted.get(apt)
        rooms = []
        for r in design_rooms(p, design):
            rg = _poly(r.get("rings"))
            if rg is None or rg.is_empty:
                continue
            rc = any(ln.intersection(rg).length > 1e-6 for ln in lines)
            re_ = area is not None and rg.area > 0 and area.intersection(rg).area >= ENCLOSE_SHARE * rg.area
            if rc or re_:
                rooms.append({"key": r.get("key"), "name": r.get("name"), "crossed": bool(rc), "enclosed": bool(re_)})
        try:
            brief = PJ.apartment_brief(p, sid, apt)
            key = PJ.outline_key(brief)
            local = to_local(brief, sk["strokes"])
        except Exception:   # noqa: BLE001
            key, local = None, None
        out.append({"id": apt, "share": round(ln_in / total, 3), "encloses": bool(g.area > 0 and cover >= ENCLOSE_SHARE * g.area),
                    "design": design or None, "outline_key": key, "rooms": rooms, "local": local})
    out.sort(key=lambda a: (-a["share"], a["id"]))
    return {"floor": floor, "apartments": out, "outside": round(max(0.0, 1.0 - inside_len / total), 3)}


def places_words(resolved: dict) -> str:
    """"F2-03 (living room, bedroom 2) and F2-04 (hall)" or "outside the apartments"."""
    bits = []
    for a in (resolved or {}).get("apartments") or []:
        rooms = [r.get("name") or r.get("key") for r in a.get("rooms") or []]
        bits.append(a["id"] + (f" ({', '.join(rooms)})" if rooms else ""))
    if not bits:
        return "outside the apartments"
    return bits[0] if len(bits) == 1 else ", ".join(bits[:-1]) + " and " + bits[-1]


# -------------------------------------------------------------------------------------------------- the picture --

def picture(p, sid: str, comment: dict) -> bytes:
    """The PNG of a comment's sketch (see the module's text)."""
    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.figure import Figure
    from matplotlib.patches import PathPatch
    from matplotlib.path import Path as MPath

    sk = comment["sketch"]
    floor = sk["floor"]
    pts = [q for s in sk["strokes"] for q in s]
    x0, x1 = min(q[0] for q in pts) - MARGIN_M, max(q[0] for q in pts) + MARGIN_M
    y0, y1 = min(q[1] for q in pts) - MARGIN_M, max(q[1] for q in pts) + MARGIN_M
    if x1 - x0 < MIN_WIDTH_M:
        c = (x0 + x1) / 2
        x0, x1 = c - MIN_WIDTH_M / 2, c + MIN_WIDTH_M / 2
    if y1 - y0 < MIN_HEIGHT_M:
        c = (y0 + y1) / 2
        y0, y1 = c - MIN_HEIGHT_M / 2, c + MIN_HEIGHT_M / 2
    from shapely.geometry import box as _box
    crop = _box(x0, y0, x1, y1)
    w, h = x1 - x0, y1 - y0
    scale = LONG_PX / max(w, h)
    dpi = 100
    fig = Figure(figsize=(max(w * scale, 200) / dpi, max(h * scale, 200) / dpi), dpi=dpi)
    FigureCanvasAgg(fig)
    ax = fig.add_axes((0, 0, 1, 1))
    ax.set_xlim(x0, x1)
    ax.set_ylim(y1, y0)            # y downwards, as on the canvas
    ax.set_aspect("equal", adjustable="datalim")
    ax.axis("off")
    fig.patch.set_facecolor("white")

    def patch(g, **kw):
        if g is None or g.is_empty:
            return
        for poly in getattr(g, "geoms", [g]):
            if not hasattr(poly, "exterior"):
                continue
            verts, codes = [], []
            for ring in [poly.exterior, *poly.interiors]:
                cs = list(ring.coords)
                verts += cs
                codes += [MPath.MOVETO] + [MPath.LINETO] * (len(cs) - 2) + [MPath.CLOSEPOLY]
            ax.add_patch(PathPatch(MPath(verts, codes), **kw))

    contours, cores = building_of(p, sid)
    for g in contours:
        patch(g, facecolor="#f4f4f2", edgecolor="#9a9a96", linewidth=1.2)
    for g in cores:
        patch(g, facecolor="#d9d9d6", edgecolor="#8a8a86", linewidth=1.0)
    for g in corridors_of(p, sid, floor):
        patch(g, facecolor="#e6e6e3", edgecolor="#a5a5a1", linewidth=0.8)
    units = units_of(p, sid, floor)
    accepted = PJ.accepted_of(p, sid) or {}
    font = max(7.0, min(13.0, 0.32 * scale))
    for apt, g in units.items():
        design = sk["shown"].get(apt) if apt in sk["shown"] else accepted.get(apt)
        patch(g, facecolor="#fbfaf7", edgecolor="none")
        for r in design_rooms(p, design):
            rg = _poly(r.get("rings"))
            patch(rg, facecolor=ROOM_COLOUR.get(r.get("type"), OTHER_ROOM), edgecolor="#6f6a62", linewidth=0.7)
            vis = rg.intersection(crop) if rg is not None and not rg.is_empty else None
            if vis is not None and not vis.is_empty and vis.area > 0.5:
                lp = vis.representative_point()
                ax.text(lp.x, lp.y, str(r.get("name") or r.get("key")), fontsize=font * 0.8, ha="center", va="center", color="#3b3833")
        patch(g, facecolor="none", edgecolor="#2b2925", linewidth=2.0)
        vis = g.intersection(crop)
        if not vis.is_empty and vis.area > 0.5:
            c = vis.representative_point()
            ax.text(c.x, c.y - 0.9, apt, fontsize=font, ha="center", va="center", color="#1d1b18", fontweight="bold",
                    bbox={"boxstyle": "round,pad=0.2", "facecolor": "white", "edgecolor": "none", "alpha": 0.8})
    for s in sk["strokes"]:
        ax.plot([q[0] for q in s], [q[1] for q in s], color="#d0301e", linewidth=3.0, solid_capstyle="round", solid_joinstyle="round")
    text = (comment.get("text") or "").strip()
    if text:
        q = sk["strokes"][0][0]
        ax.text(q[0] + 0.3, q[1] - 0.3, text if len(text) <= 120 else text[:119] + "…", fontsize=font, color="#9c1f12",
                ha="left", va="bottom", wrap=True,
                bbox={"boxstyle": "round,pad=0.3", "facecolor": "white", "edgecolor": "#d0301e", "alpha": 0.9})
    bx, by = x0 + 0.6, y1 - 0.6
    ax.plot([bx, bx + 1.0], [by, by], color="black", linewidth=3)
    ax.text(bx + 0.5, by - 0.25, "1 m", fontsize=font * 0.8, ha="center", va="bottom")
    ax.text(x1 - 0.4, y0 + 0.4, f"{comment.get('id') or 'sketch'} · floor {floor + 1}", fontsize=font * 0.8, ha="right",
            va="top", color="#55524c")
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=dpi, facecolor="white")
    return buf.getvalue()


def write_picture(p, sid: str, comment: dict, rel: str) -> str:
    data = picture(p, sid, comment)
    PJ.write_bytes(Path(p) / rel, data)
    return rel
