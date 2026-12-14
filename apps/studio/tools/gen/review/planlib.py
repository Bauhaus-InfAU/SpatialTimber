"""G4: plans as drawing primitives, and two renderers of them (SVG for the review page, matplotlib for PNG).

A plan here is in the brief's own frame on 0.625 m cells: x to the right, y up, the grid's rows top first. The
primitives are renderer-free: room fills (runs of cells per row), walls (merged runs of cell sides between two rooms or
a room and the outside), openings (the sides between an open kitchen and the living room or studio, which the studio
draws without a wall), doors (two cell sides each, as the plan's `doors` give them), the entrance, the outline's edges
by kind, labels (name, letter, area) at the cell of a room farthest from its border.
"""
from __future__ import annotations

from collections import defaultdict

G = 0.625
COLOUR = {  # the studio's light room colours (ui/src/plan.ts ROOM_COLOUR_LIGHT)
    "living": "#E2BBA6", "studio": "#D9AE97", "bedroom": "#B9CBE0", "children": "#D2DFEE", "kitchen": "#CBD5B5",
    "open-kitchen": "#DAE1C9", "bathroom": "#A9CFCC", "wc": "#C3DDDA", "corridor": "#EEEAE1", "core": "#EFDBD0",
    "other": "#E3DACC", "loggia": "#D3DEC5",
}
GROUP = {"Living room": "living", "Studio": "studio", "Bedroom": "bedroom", "Children": "children", "Kitchen": "kitchen",
         "Open kitchen": "open-kitchen", "Bathroom": "bathroom", "WC": "wc", "Corridor": "corridor", "Storage room": "other",
         "Loggia": "loggia"}
NAME = {"Corridor": "Hall", "Children": "Children's", "Open kitchen": "Open kitchen", "Storage room": "Storage", "Living room": "Living"}
ENGINE = {0: None, 1: ("Balcony", "loggia"), 2: ("Storeroom", "other"), 3: ("Corridor", "corridor"), 4: ("Living", "living"),
          5: ("Kitchen", "kitchen"), **{c: ("Bathroom", "bathroom") for c in range(6, 10)}, **{c: ("Bedroom", "bedroom") for c in range(10, 16)}}
ABBR = {"Living room": "Liv", "Studio": "Stu", "Bedroom": "Bed", "Children": "Ch", "Kitchen": "Kit", "Open kitchen": "Kit",
        "Bathroom": "Bath", "WC": "WC", "Corridor": "Hall", "Storage room": "Sto", "Loggia": "Log"}
INK = "#141413"
CLAY = "#D97757"
EDGE = {"facade": "#141413", "core": "#D97757", "party": "#8a867c", "corridor": "#D97757"}

STEPS = ((1, 0), (-1, 0), (0, 1), (0, -1))


def owners_of_grid(grid: list[str]) -> dict:
    H = len(grid)
    return {(x, H - 1 - r): ch for r, row in enumerate(grid) for x, ch in enumerate(row) if ch not in "#. "}


def _runs(cells_by_row: dict) -> list[tuple]:
    """(x0, y, length) runs of consecutive cells per row."""
    out = []
    for y, xs in cells_by_row.items():
        xs = sorted(xs)
        s = p = xs[0]
        for x in xs[1:]:
            if x != p + 1:
                out.append((s, y, p - s + 1))
                s = x
            p = x
        out.append((s, y, p - s + 1))
    return out


def _merge_sides(sides: set) -> list[tuple]:
    """Unit sides ('h', x, y) (from (x, y) to (x+1, y)) and ('v', x, y) (from (x, y) to (x, y+1)) merged into segments
    ((x0, y0), (x1, y1))."""
    out = []
    h = defaultdict(list)
    v = defaultdict(list)
    for o, x, y in sides:
        (h[y].append(x) if o == "h" else v[x].append(y))
    for y, xs in h.items():
        for s, _y, n in _runs({y: xs}):
            out.append(((s, y), (s + n, y)))
    for x, ys in v.items():
        for s, _x, n in _runs({x: ys}):
            out.append(((x, s), (x, s + n)))
    return out


def side_of(at) -> tuple:
    """The unit side under a side midpoint `at` ([x, y] in grid units)."""
    x, y = float(at[0]), float(at[1])
    if abs(x - round(x)) < 1e-6:
        return ("v", int(round(x)), int(y - 0.5 + 1e-6) if y % 1 else int(y))
    return ("h", int(x - 0.5 + 1e-6) if x % 1 else int(x), int(round(y)))


def label_cell(cells: set) -> tuple:
    """The cell of `cells` farthest from the border (ties: nearest to the centre)."""
    d = {}
    front = [c for c in cells if any((c[0] + dx, c[1] + dy) not in cells for dx, dy in STEPS)]
    for c in front:
        d[c] = 0
    while front:
        nxt = []
        for (x, y) in front:
            for dx, dy in STEPS:
                n = (x + dx, y + dy)
                if n in cells and n not in d:
                    d[n] = d[(x, y)] + 1
                    nxt.append(n)
        front = nxt
    cx = sum(c[0] for c in cells) / len(cells)
    cy = sum(c[1] for c in cells) / len(cells)
    return max(cells, key=lambda c: (d.get(c, 0), -((c[0] - cx) ** 2 + (c[1] - cy) ** 2)))


def _run_width(cells: set, c: tuple) -> int:
    """Cells of the room in the row of `c`, left and right of it without a gap (room for a label)."""
    x, y = c
    a = x
    while (a - 1, y) in cells:
        a -= 1
    b = x
    while (b + 1, y) in cells:
        b += 1
    return b - a + 1


def fit_label(r: dict, labels: str, px: float, fs_px: float) -> tuple[str, str]:
    """(first line, second line) of a room's label that fits its width: name and letter, else the letter alone."""
    name = r["name"] + (f" {r['ch']}" if r["ch"] and labels == "full" else "")
    area = f"{r['area']} m²" if labels == "full" and r.get("area") is not None else ""
    room = (r.get("lw") or 99) * px
    if len(name) * fs_px * .56 > room and r["ch"]:
        short = f"{ABBR.get(r['type'], '')} {r['ch']}".strip()
        name = short if len(short) * fs_px * .56 <= room else r["ch"]
        if len(area) * fs_px * .5 > room:
            area = area.replace(" m²", "") if len(area) * fs_px * .4 <= room else ""
    return name, area


def clear_area(cells: set) -> float:
    try:
        from stc.floorplan import generated_repair as GR
        return round(GR.clear_area(cells), 1)
    except Exception:                                            # noqa: BLE001
        return round(len(cells) * G * G, 1)


def plan_prims(grid: list[str], legend: dict, doors: list | None, areas: dict | None = None) -> dict:
    """Primitives of a placed plan {legend, grid, doors} (module text)."""
    own = owners_of_grid(grid)
    H, W = len(grid), max(len(r) for r in grid)
    by = defaultdict(set)
    for c, ch in own.items():
        by[ch].add(c)
    door_sides = {}
    entrance = []
    for d in doors or []:
        s = side_of(d["at"])
        if d.get("from") == "entrance":
            entrance.append(s)
        else:
            door_sides[s] = d
    walls, opens = set(), set()
    open_k = {c for c, t in legend.items() if t == "Open kitchen"}
    living = {c for c, t in legend.items() if t in ("Living room", "Studio")}
    for (x, y), ch in own.items():
        for o, n, side in (("v", (x + 1, y), ("v", x + 1, y)), ("h", (x, y + 1), ("h", x, y + 1)),
                           ("v", (x - 1, y), ("v", x, y)), ("h", (x, y - 1), ("h", x, y))):
            other = own.get(n)
            if other == ch:
                continue
            if other is not None and n < (x, y):
                continue                                         # each shared side once
            if side in door_sides or side in entrance:
                continue
            if other is not None and ({ch, other} & open_k) and ({ch, other} & living):
                opens.add(side)
                continue
            walls.add(side)
    rooms = []
    for ch in sorted(by):
        t = legend.get(ch, "?")
        cells = by[ch]
        rows = defaultdict(list)
        for x, y in cells:
            rows[y].append(x)
        a = (areas or {}).get(ch)
        lc = label_cell(cells)
        rooms.append({"ch": ch, "type": t, "name": NAME.get(t, t), "colour": COLOUR.get(GROUP.get(t, "other"), COLOUR["other"]),
                      "runs": _runs(rows), "label": lc, "lw": _run_width(cells, lc), "area": a if a is not None else clear_area(cells),
                      "cells": len(cells)})
    return {"W": W, "H": H, "rooms": rooms, "walls": _merge_sides(walls), "opens": _merge_sides(opens),
            "doors": _merge_sides(set(door_sides)), "entrance": _merge_sides(set(entrance)), "x0": 0, "y0": 0}


def raw_prims(raw: dict, outline_rows: list[str]) -> dict:
    """Primitives of the engine's raw labels around an outline (`judge.raw_window`): cells coloured by the engine's label,
    those outside the outline faded, every piece of one label of 4 or more cells labelled, the outline drawn."""
    m = raw["margin"]
    rows = raw["rows"]
    Hw = len(rows)
    H = len(outline_rows)
    inside = {(x, H - 1 - r) for r, row in enumerate(outline_rows) for x, c in enumerate(row) if c == "."}
    lab = {}
    for r, row in enumerate(rows):
        for i, ch in enumerate(row):
            if ch == " ":
                continue
            v = int(ch, 16)
            if v:
                lab[(i - m, Hw - 1 - r - m)] = v
    by = defaultdict(set)
    for c, v in lab.items():
        by[v].add(c)
    rooms = []
    for v, cells in sorted(by.items()):
        seen = set()
        for c0 in sorted(cells):
            if c0 in seen:
                continue
            comp, st = set(), [c0]
            seen.add(c0)
            while st:
                x, y = st.pop()
                comp.add((x, y))
                for dx, dy in STEPS:
                    n = (x + dx, y + dy)
                    if n in cells and n not in seen:
                        seen.add(n)
                        st.append(n)
            name, grp = ENGINE[v]
            for part, fade in ((comp & inside, False), (comp - inside, True)):
                if not part:
                    continue
                rws = defaultdict(list)
                for x, y in part:
                    rws[y].append(x)
                rooms.append({"ch": "", "type": name, "name": name, "colour": COLOUR[grp], "runs": _runs(rws), "fade": fade,
                              "label": label_cell(part) if len(part) >= 4 and not fade else None,
                              "area": round(len(part) * G * G, 1), "cells": len(part)})
    out_sides = set()
    for (x, y) in inside:
        for side, n in ((("v", x + 1, y), (x + 1, y)), (("h", x, y + 1), (x, y + 1)), (("v", x, y), (x - 1, y)), (("h", x, y), (x, y - 1))):
            if n not in inside:
                out_sides.add(side)
    W = max(len(r) for r in outline_rows)
    return {"W": W + 2 * m, "H": H + 2 * m, "x0": -m, "y0": -m, "rooms": rooms, "walls": [], "opens": [], "doors": [],
            "entrance": [], "outline": _merge_sides(out_sides)}


def outline_prims(brief: dict) -> dict:
    """The outline with its edges by kind (facade, core, party), the entrance wall and the default entrance."""
    rows = brief["outline"]["rows"]
    H, W = len(rows), max(len(r) for r in rows)
    inside = {(x, H - 1 - r) for r, row in enumerate(rows) for x, c in enumerate(row) if c == "."}
    rws = defaultdict(list)
    for x, y in inside:
        rws[y].append(x)
    edges = []
    for e in brief.get("edges") or []:
        if e["side"] in ("N", "S"):
            edges.append((e["kind"], ((e["from"], e["line"]), (e["to"], e["line"]))))
        else:
            edges.append((e["kind"], ((e["line"], e["from"]), (e["line"], e["to"]))))
    ew = []
    for e in brief.get("entrance_wall") or []:
        ew.append(((e["from"], e["line"]), (e["to"], e["line"])) if e["side"] in ("N", "S") else ((e["line"], e["from"]), (e["line"], e["to"])))
    ent = _merge_sides({side_of(a) for a in brief.get("default_entrance") or []})
    return {"W": W, "H": H, "x0": 0, "y0": 0, "rooms": [{"ch": "", "type": "", "name": "", "colour": "#F4F2EC", "runs": _runs(rws),
                                                         "label": None, "area": None, "cells": len(inside)}],
            "walls": [], "opens": [], "doors": [], "entrance": ent, "edges": edges, "entrance_wall": ew,
            "area": round(len(inside) * G * G, 1)}


def jambs(a, b, h: float = .3) -> list:
    """Two short strokes across a door's ends, so the door reads as an opening in the wall."""
    (ax, ay), (bx, by) = a, b
    if ay == by:
        return [((ax, ay - h), (ax, ay + h)), ((bx, by - h), (bx, by + h))]
    return [((ax - h, ay), (ax + h, ay)), ((bx - h, by), (bx + h, by))]


# ------------------------------------------------------------------------------------------------ SVG ---

def _esc(s) -> str:
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def svg(P: dict, px: float, labels: str = "full", W: int | None = None, H: int | None = None, fs: float = 11.0,
        x0: int | None = None, y0: int | None = None) -> str:
    """An SVG of primitives at `px` pixels a cell; `labels`: full (name, letter, area), name, or none; W, H: the frame in
    cells (default the plan's), so plans of one card share one scale and line up."""
    x0 = P["x0"] if x0 is None else x0
    y0 = P["y0"] if y0 is None else y0
    fs_px = fs
    Wc, Hc = W or P["W"], H or P["H"]
    pad = 0.6
    vb = f"{x0 - pad} {-(y0 + Hc) - pad} {Wc + 2 * pad} {Hc + 2 * pad}"
    o = [f'<svg viewBox="{vb}" width="{round((Wc + 2 * pad) * px)}" height="{round((Hc + 2 * pad) * px)}" role="img">']
    for r in P["rooms"]:
        d = "".join(f"M{x} {-(y + 1)}h{n}v1h{-n}z" for x, y, n in r["runs"])
        op = ' fill-opacity=".38"' if r.get("fade") else ""
        o.append(f'<path d="{d}" fill="{r["colour"]}"{op}/>')
    for k, ((ax, ay), (bx, by)) in P.get("edges") or []:
        dash = ' stroke-dasharray=".35 .25"' if k == "party" else ""
        o.append(f'<line x1="{ax}" y1="{-ay}" x2="{bx}" y2="{-by}" stroke="{EDGE.get(k, INK)}" stroke-width=".32"{dash}/>')
    for (ax, ay), (bx, by) in P.get("entrance_wall") or []:
        o.append(f'<line x1="{ax}" y1="{-ay}" x2="{bx}" y2="{-by}" stroke="{CLAY}" stroke-opacity=".35" stroke-width=".9"/>')
    for (ax, ay), (bx, by) in P.get("outline") or []:
        o.append(f'<line x1="{ax}" y1="{-ay}" x2="{bx}" y2="{-by}" stroke="{INK}" stroke-width=".22"/>')
    for (ax, ay), (bx, by) in P["walls"]:
        o.append(f'<line x1="{ax}" y1="{-ay}" x2="{bx}" y2="{-by}" stroke="{INK}" stroke-width=".24" stroke-linecap="square"/>')
    for (ax, ay), (bx, by) in P["opens"]:
        o.append(f'<line x1="{ax}" y1="{-ay}" x2="{bx}" y2="{-by}" stroke="{INK}" stroke-width=".07" stroke-dasharray=".2 .2"/>')
    for (ax, ay), (bx, by) in P["doors"]:
        o.append(f'<line x1="{ax}" y1="{-ay}" x2="{bx}" y2="{-by}" stroke="{INK}" stroke-width=".05"/>')
        for (jx, jy), (kx, ky) in jambs((ax, ay), (bx, by)):
            o.append(f'<line x1="{jx}" y1="{-jy}" x2="{kx}" y2="{-ky}" stroke="{INK}" stroke-width=".14"/>')
    for (ax, ay), (bx, by) in P["entrance"]:
        o.append(f'<line x1="{ax}" y1="{-ay}" x2="{bx}" y2="{-by}" stroke="{CLAY}" stroke-width=".55"/>')
        mx, my = (ax + bx) / 2, (ay + by) / 2
        o.append(f'<circle cx="{mx}" cy="{-my}" r=".42" fill="{CLAY}"/>')
    if labels != "none":
        for r in P["rooms"]:
            if not r.get("label"):
                continue
            x, y = r["label"]
            fpx = fs_px if r["cells"] >= 12 else fs_px * .85
            fs = round(fpx / px, 3)
            l1, l2 = fit_label(r, labels, px, fpx)
            cx = x + .5
            name = _esc(l1)
            if l2:
                o.append(f'<text x="{cx}" y="{-(y + .5) - .1}" font-size="{fs}" text-anchor="middle" fill="{INK}">{name}</text>'
                         f'<text x="{cx}" y="{-(y + .5) + fs}" font-size="{fs * .9}" text-anchor="middle" fill="#4a4842">{_esc(l2)}</text>')
            else:
                o.append(f'<text x="{x + .5}" y="{-(y + .5) + .25}" font-size="{fs}" text-anchor="middle" fill="{INK}">{name}</text>')
    o.append("</svg>")
    return "".join(o)


# ------------------------------------------------------------------------------------------------ matplotlib ---

def draw_mpl(ax, P: dict, labels: str = "full", W: int | None = None, H: int | None = None, fs: float = 6.0,
             x0: int | None = None, y0: int | None = None) -> None:
    from matplotlib.patches import Rectangle, Circle
    x0 = P["x0"] if x0 is None else x0
    y0 = P["y0"] if y0 is None else y0
    Wc, Hc = W or P["W"], H or P["H"]
    for r in P["rooms"]:
        for x, y, n in r["runs"]:
            ax.add_patch(Rectangle((x, y), n, 1, facecolor=r["colour"], edgecolor="none", alpha=.38 if r.get("fade") else 1))
    for k, ((a, b), (c, d)) in P.get("edges") or []:
        ax.plot([a, c], [b, d], color=EDGE.get(k, INK), lw=2.2, ls=(0, (2, 1.5)) if k == "party" else "-", solid_capstyle="butt")
    for (a, b), (c, d) in P.get("entrance_wall") or []:
        ax.plot([a, c], [b, d], color=CLAY, alpha=.35, lw=5)
    for (a, b), (c, d) in P.get("outline") or []:
        ax.plot([a, c], [b, d], color=INK, lw=1.4)
    for (a, b), (c, d) in P["walls"]:
        ax.plot([a, c], [b, d], color=INK, lw=1.6, solid_capstyle="projecting")
    for (a, b), (c, d) in P["opens"]:
        ax.plot([a, c], [b, d], color=INK, lw=.5, ls=(0, (2, 2)))
    for (a, b), (c, d) in P["doors"]:
        ax.plot([a, c], [b, d], color=INK, lw=.4)
        for (j1, j2), (k1, k2) in jambs((a, b), (c, d)):
            ax.plot([j1, k1], [j2, k2], color=INK, lw=1.0)
    for (a, b), (c, d) in P["entrance"]:
        ax.plot([a, c], [b, d], color=CLAY, lw=3.5)
        ax.add_patch(Circle(((a + c) / 2, (b + d) / 2), .42, color=CLAY))
    if labels != "none":
        for r in P["rooms"]:
            if not r.get("label"):
                continue
            x, y = r["label"]
            l1, l2 = fit_label(r, labels, 17.6, fs * 1.5)
            txt = l1 + (f"\n{l2}" if l2 else "")
            ax.text(x + .5, y + .5, txt, ha="center", va="center", fontsize=fs if r["cells"] >= 12 else fs * .8, color=INK, linespacing=1.0)
    ax.set_xlim(x0 - .6, x0 + Wc + .6)
    ax.set_ylim(y0 - .6, y0 + Hc + .6)
    ax.set_aspect("equal")
    ax.axis("off")
