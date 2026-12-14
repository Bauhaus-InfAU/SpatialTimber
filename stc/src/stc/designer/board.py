"""The brief of one shape for the designer: E12's `check.brief` (E12 `check.py` lines 111 to 171) with the door-wall board
of `doorwall_t04.brief_text` (H034), rebuilt from the archive's shape record (canonical frame of the outline key, the
frame every placement and every layout of a run uses), plus the 2-cell interior doors and R13 (RD9, RD10).

Board: top row y = H-1; `.` apartment cell, `#` outside; border: F facade, c stair core, r public corridor, p party wall,
d door wall (public circulation where the designer places the entrance). The numbers come from the E10 rule constants
(vendored, read-only) that the rule data of `base-2026-10-13` was written from.
"""
from __future__ import annotations

from collections import defaultdict

from ..archive import doors as D

G = 0.625
FLAG_CHAR = {"facade": "F", "core": "c", "corridor": "r", "party": "p"}
SIDE_D = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}
DOOR_CELLS = 2
MAX_CORNERS = 8          # E12's relaxed R4 (check.py MAX_CORNERS_E12), the R4' of the rule data


def side_line(i, j, s):
    """('h', y, x) for a horizontal wall at y spanning x..x+1; ('v', x, y) for a vertical one (doorwall_t04.side_line)."""
    return {"S": ("h", j, i), "N": ("h", j + 1, i), "W": ("v", i, j), "E": ("v", i + 1, j)}[s]


def wall_runs(sides) -> list[dict]:
    """Contiguous straight runs of boundary sides, grouped by side letter and line (doorwall_t04.wall_runs)."""
    by = defaultdict(dict)
    for i, j, s in sides:
        o, line, pos = side_line(i, j, s)
        by[(s, o, line)][pos] = [i, j, s]
    out = []
    for (s, o, line), m in sorted(by.items()):
        ps = sorted(m)
        start = prev = ps[0]
        for p in ps[1:] + [None]:
            if p is None or p != prev + 1:
                out.append({"side": s, "o": o, "line": line, "a": start, "b": prev + 1, "sides": [m[k] for k in range(start, prev + 1)]})
                if p is not None:
                    start = p
            if p is not None:
                prev = p
    return out


def run_text(r: dict) -> str:
    ax = "y" if r["o"] == "h" else "x"
    al = "x" if r["o"] == "h" else "y"
    n = r["b"] - r["a"]
    return f"{ax}={r['line']:g}  {al} {r['a']:g}..{r['b']:g}  ({n} grids, {n * G:.3f} m, apartment side {r['side']})"


def door_wall_sides(shape: dict) -> set | None:
    dw = shape.get("door_wall")
    if not dw or not dw.get("sides"):
        return None
    return {tuple(s) for s in dw["sides"]}


def board_lines(shape: dict, dw: set | None) -> list[str]:
    W, H = shape["W"], shape["H"]
    cells = {tuple(c) for c in shape["cells"]}
    board = [[" "] * (W + 2) for _ in range(H + 2)]
    prio = {"d": 5, "F": 4, "c": 3, "r": 2, "p": 1, " ": 0, "#": 0}
    for j in range(H):
        for i in range(W):
            board[j + 1][i + 1] = "." if (i, j) in cells else "#"
    for sd in shape["sides"]:
        i, j, s = sd["cell"][0], sd["cell"][1], sd["side"]
        ch = "d" if (dw and (i, j, s) in dw) else FLAG_CHAR.get(sd["flag"], "?")
        di, dj = SIDE_D[s]
        x, y = i + di + 1, j + dj + 1
        if board[y][x] == ".":
            continue
        if prio.get(ch, 0) >= prio.get(board[y][x], 0):
            board[y][x] = ch
    out = ["      " + "".join(str(i % 10) for i in range(W))]
    for y in range(H + 1, -1, -1):
        lab = f"{y - 1:>3} " if 1 <= y <= H else "    "
        out.append(lab + " " + "".join(board[y]))
    return out


def facade_runs(shape: dict) -> list[tuple]:
    T = D.Toolkit.get()
    segs = []
    for sd in shape["sides"]:
        if sd["flag"] == "facade":
            o, line, pos = side_line(sd["cell"][0], sd["cell"][1], sd["side"])
            segs.append((o, line, pos))
    return sorted(T.runs(segs))


def entrance_paragraph(shape: dict, dw: set) -> list[str]:
    lines = ["Door wall (d on the board): the outline sides shared with public circulation, the lobby of the stair core or a public "
             "corridor. You place the apartment entrance on it (rule R12): an opening of exactly 2 consecutive cell sides (1.25 m, "
             "holding the 1.0 m door leaf), on one straight stretch of the door wall, in the wall of one room. Write it as two entries "
             "in `doors`, one per cell side, with \"from\": \"entrance\", \"room\" = the room the entrance opens into and \"at\" = the "
             "midpoint of that cell side in grid units (one coordinate whole, the other ending in .5). The room must be a Corridor, "
             "Living room or Studio, never a kitchen (R8, R11). More than 2 sides, 1 side, an off-grid point or a side off the door "
             "wall fails R12. Door-wall runs:"]
    for r in wall_runs(sorted(dw)):
        n = r["b"] - r["a"]
        if n >= DOOR_CELLS:
            al = "x" if r["o"] == "h" else "y"
            ex = (f"[{r['a'] + 0.5:g}, {r['line']:g}] and [{r['a'] + 1.5:g}, {r['line']:g}]" if r["o"] == "h"
                  else f"[{r['line']:g}, {r['a'] + 0.5:g}] and [{r['line']:g}, {r['a'] + 1.5:g}]")
            lines.append(f"  {run_text(r)}: the 2 sides may start at {al} = {r['a']:g} .. {r['b'] - 2:g} (e.g. 'at' {ex})")
        else:
            lines.append(f"  {run_text(r)}: too short for an entrance")
    d = shape.get("app_door") or {}
    if d.get("sides"):
        lines.append(f"(A drawing without entrance entries fails the check (R12): the building's default door, sides {d['sides']}, "
                     "is not used for a new design; always place the entrance yourself.)")
    return lines


DOORS_PARAGRAPH = ("Interior doors (DOOR version 2, R13): every room except an Open kitchen zone has exactly one door. The entry room's "
                   "door is the entrance; every other room gets one interior door: exactly 2 consecutive, collinear cell sides (1.25 m) "
                   "of the straight wall it shares with the room it is entered from (a Corridor, Living room or Studio), written as two "
                   "entries in `doors`, one per cell side: {\"room\": \"<the room>\", \"from\": \"<the hub>\", \"at\": [x, y]}, `at` the "
                   "midpoint of that cell side (one coordinate whole, the other ending in .5). One cell side, three or more, sides that "
                   "are not consecutive or not on the wall the two rooms share fail DOOR; a room without a door, or with two, fails R13. "
                   "No door is added for you.")


def brief_text(shape: dict, record: str | None = None, link: dict | None = None) -> str:
    """The brief of `shape` (an archive shape record). `record` and `link` (the brief's shape link: n_apartments, brief)
    only label the header."""
    T = D.Toolkit.get()
    rules = T.rules
    W, H = shape["W"], shape["H"]
    cells = {tuple(c) for c in shape["cells"]}
    xs = [c[0] for c in cells]
    ys = [c[1] for c in cells]
    typ = shape["type"]
    prog = rules.PROGRAMME[typ]
    dw = door_wall_sides(shape)
    link = link or {}
    occ = link.get("n_apartments")
    out = [f"Shape {record or shape['shape_id'][:12]} (shape id {shape['shape_id'][:12]}{', brief ' + link['brief'] if link.get('brief') else ''})"
           f"  type {typ}  {(max(xs) - min(xs) + 1) * G:g} x {(max(ys) - min(ys) + 1) * G:g} m bbox, {len(cells) * G * G:g} m2 on the grid, "
           f"{len(cells)} cells, W={W} H={H} grids of {G} m" + (f", {occ} occurrences in the brief's buildings" if occ else "")]
    lv = "Studio" if typ == "1r" else "Living room"
    out.append(f"Programme: required {prog['required']} plus exactly one kitchen, either a separate 'Kitchen' (a habitable room: "
               f"walls, door, facade) or an 'Open kitchen' zone (no wall, no door, no facade needed; at least "
               f"{rules.MIN_AREA_M2['Open kitchen']} m2 and {rules.MIN_WIDTH_GRIDS['Open kitchen']} grids wide; shares at least "
               f"{rules.OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS} grids of edge with the {lv}, which keeps its own "
               f"{rules.MIN_AREA_M2[lv]} m2 minimum). Optional: {[o for o in prog['optional'] if o != 'Kitchen']}. "
               "Both kinds of kitchen are furnished by the Furnisher (a kitchen counter run must fit).")
    out.append("Board (top row = y=H-1; '.' apartment cell, '#' outside; border: F facade, c stair core (stair, lift, shafts), "
               "r public corridor, p party wall, d door wall = public circulation (stair-core lobby or corridor), where YOU place the "
               "apartment entrance):")
    out += board_lines(shape, dw)
    out.append("Facade runs (grid units, wall line and span):")
    for o, line, a, b in facade_runs(shape):
        out.append(f"  {'x' if o == 'v' else 'y'}={line}  {'y' if o == 'v' else 'x'} {a}..{b}  ({b - a} grids, {(b - a) * G:.3f} m)")
    if dw:
        out += entrance_paragraph(shape, dw)
    else:
        d = shape.get("app_door") or {}
        out.append(f"No door wall is known for this outline: the entrance stays the building's default door, sides {d.get('sides')} "
                   "(do not write entrance entries).")
    out.append(DOORS_PARAGRAPH)
    out.append("Minimum areas m2: " + ", ".join(f"{t} {v}" for t, v in rules.MIN_AREA_M2.items()))
    out.append("Minimum widths (grids): " + ", ".join(f"{t} {v}" for t, v in rules.MIN_WIDTH_GRIDS.items()))
    out.append(f"Habitable rooms (need >= {rules.FACADE_MIN_GRIDS} facade grids): {sorted(rules.HABITABLE)}; "
               f"hubs (rooms may be entered only from these): {sorted(rules.HUBS)}; max aspect {rules.MAX_ASPECT['Bedroom']} "
               f"for habitable rooms; at most {MAX_CORNERS} corners per room; a door needs a shared wall of >= "
               f"{rules.SHARED_EDGE_MIN_GRIDS} grids. Furnisher aptType {rules.APT_TYPE[typ]}.")
    return "\n".join(out)
