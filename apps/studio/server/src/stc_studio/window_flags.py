"""The clash and the information flags of the windows on the facade (T018; AP34, AP58, AP61;
`WINDOWS.md` sections 2 and 7, step W2; H155). One pure function, `flags`, the same as the page's
`apps/studio/web/src/studio/windowFlags.ts`; one golden file both sides check (`apps/studio/web/tests/fixtures/windows/flags.json`,
written by `tests/integration/studio_fakes/windows_fixture.py`). None blocks, none changes `valid`, a check, a measure
or the tools' words: the part `windows` answers them as `plan_flags` (the sheet, the designs list, the edit bar) and the
canvas draws them (ui/WindowsLayer.tsx).

The input is one floor in the world metres of the canvas (the windows' grid: grid index k is k * 0.625 m, origin 0):

    {windows: [{id, side, line, from, to, sill_m, head_m}]   the floor's windows (studio/windows.ts, windows.py)
     sill, head: the settings `windows.sill_m` and `windows.head_m` (a window's own null takes them)
     apartments: [{id, rings, plan}]   each apartment's outline and the plan shown in it (a placed drawing: rooms {key,
                 type, name, area_m2, rings}, room_lines, free_walls), or null
     gables: [{a, b}]                  the braced bays across the gables as the frame draws them (studio/frame.ts, AP58)
     contour: [[[x, y]]]               the building's outline (AP65: where a room's outside walls are; none: no wall
                                       counts as outside but a room's wall to a loggia)
     cores: [[[x, y]]]}                the building's cores (H164: "a core" in the words; none: "the hall")

A window may name `apartment` (H164, AP67, AP68): it lies on a wall of that apartment's loggia, facing the loggia, and
counts only while the apartment's plan has that loggia on its outside under every module (it follows its plan). A plan
may carry `doors` ([{a, b}] in world metres).

A cell is the grid square whose centre lies inside a ring (even-odd). The cell inside a window at position k along its
line is the building's cell behind that facade side. The flags, in this order (per window in the order given: its
clashes along it, in front of a loggia, behind the gable bracing; then per apartment and habitable space in plan order):

- `clash` (red): an interior wall meets the facade strictly inside the window: at a grid point k between its ends the two
  cells inside the facade on either side of k lie in different apartments (or one in an apartment, the other in the
  public hall: "the hall"), or in the same apartment in two rooms of the plan shown not joined by a room line (an
  opening, no wall) nor an open kitchen zone opening onto its room, or a free-standing wall of the plan ends there. A wall
  ending exactly at a window's end is fine; two windows touching are no clash. `at` the point on the facade's line.
- `loggia` (information): a cell inside the window lies in a loggia of the plan shown (the loggia is open: the window
  lights no room; no automatic windows, AP62: a room's walls to a loggia are not glazed).
- `gable` (information): the window overlaps a braced bay across a gable (a steel diagonal stands in front of it, AP58).
- `wall` (information, H164, AP68): a window on a loggia's wall whose inside lies outside the loggia's apartment (its side
  wall to a neighbour, a core or the hall): placed by hand, shown and named, never refused.
- `door` (information, H164, AP68): a door of the loggia's plan lies on the window (a door placed there takes that
  stretch; the next run of the automatic placement cuts the window back or removes it, `window_auto.py`).
- Per wall (AP65, as the page's daylight): a room's outside wall is its straight run along one outside side (a cell side
  to the outside of `contour`, or to a loggia of the plan); a wall with a placed window counts its windows only, a wall of
  at least 2 modules (1.25 m, the archive's window model wm1) without one counts as glazed over its whole length at the
  settings' sill and head.
- `no_window` (information): a habitable space (a living room, studio, bedroom, children's room or kitchen, an open
  kitchen zone counted with the living room or studio it opens onto) of an apartment with at least one window has
  neither a window nor a wall without one (no outside wall of 1.25 m: an inner room).
- `eighth` (information): such a space's window area, width times (head minus sill) of the windows over its cells and of
  its glazed walls, is below one eighth of its floor (the rooms' `area_m2`, inside the walls): the model building code's
  rule (Musterbauordnung section 47 (2)).

An open kitchen zone (H160): an Open kitchen with the living room or studio it shares the most cell sides with (at least
2), else, as a kitchen (type Kitchen) of the plan editor whose sides to a living room or studio are open (room lines,
AP41), with the one it shares the most open sides with (at least 1; ties: the first in the plan's order).

Not flagged: a window into a bathroom, WC or hall; a window behind a frame column; an apartment without windows (its
facade stays its light, WINDOWS.md open point 2).
"""
from __future__ import annotations

import math

G = 0.625
EPS = 1e-6
HABITABLE = ("Living room", "Studio", "Bedroom", "Children", "Kitchen")
OPEN_KITCHEN = "Open kitchen"
KITCHEN = "Kitchen"
NB = ((1, 0), (-1, 0), (0, 1), (0, -1))
OPEN_ONTO = ("Living room", "Studio")
LOGGIA = "Loggia"
GABLE_REACH = 1.0          # metres out from the facade's line a gable bay may stand to count as in front of it
WALL_MIN = 2               # a wall without a placed window counts as glazed from 2 modules on (1.25 m: wm1, AP65)
SIDE_STEP = (("S", 0, -1), ("N", 0, 1), ("W", -1, 0), ("E", 1, 0))
SUPPORT_TOL = G / 4        # canvasDraw SUPPORT_TOL
FRAME_OFF = 0.38           # frame.ts FRAME.off (AP57 (b))


def rnd(v: float, k: int = 4) -> float:
    """Rounded half up, as the page rounds (Math.floor(v * 10^k + 0.5) / 10^k)."""
    f = 10 ** k
    return math.floor(v * f + 0.5) / f


def m2(v: float) -> str:
    """Square metres with two decimals, rounded half up the same on both sides."""
    c = int(math.floor(v * 100 + 0.5))
    s = "-" if c < 0 else ""
    c = abs(c)
    return f"{s}{c // 100}.{c % 100:02d}"


def in_rings(x: float, y: float, rings) -> bool:
    inside = False
    for ring in rings or []:
        n = len(ring)
        for k in range(n):
            x1, y1 = ring[k][0], ring[k][1]
            x2, y2 = ring[(k + 1) % n][0], ring[(k + 1) % n][1]
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                inside = not inside
    return inside


def cells_of(rings) -> set:
    """The grid cells (i, j) whose centre lies inside `rings`."""
    pts = [p for r in rings or [] for p in r]
    if not pts:
        return set()
    i0 = math.floor(min(p[0] for p in pts) / G + EPS)
    i1 = math.ceil(max(p[0] for p in pts) / G - EPS)
    j0 = math.floor(min(p[1] for p in pts) / G + EPS)
    j1 = math.ceil(max(p[1] for p in pts) / G - EPS)
    return {(i, j) for i in range(i0, i1) for j in range(j0, j1) if in_rings((i + 0.5) * G, (j + 0.5) * G, rings)}


def _h(side: str) -> bool:
    return side in ("N", "S")


def _c(side: str) -> int:
    """The outward sign across the line: S and W face toward smaller coordinates."""
    return -1 if side in ("S", "W") else 1


def _cell_pt(w: dict, pos: int) -> tuple[float, float]:
    """The centre of the building's cell behind the facade side at `pos` along the window's line."""
    across = (w["line"] - _c(w["side"]) * 0.5) * G
    along = (pos + 0.5) * G
    return (along, across) if _h(w["side"]) else (across, along)


def _cell_ij(w: dict, pos: int) -> tuple[int, int]:
    across = w["line"] if _c(w["side"]) < 0 else w["line"] - 1
    return (pos, across) if _h(w["side"]) else (across, pos)


SUPPORT_HALF = 0.075   # half a support's square in the facade's line (the panel's width, `window_auto.SUPPORT_SIDE`)


def _module_glass(w: dict, pos: int, supports) -> float:
    """The glass of module `pos` of window `w` in metres: the module less a support's square standing in it (R20, H284:
    a support in a window is its mullion; `supports` the points on the outline, `facade_supports`)."""
    h = _h(w["side"])
    at, a, b = w["line"] * G, pos * G, (pos + 1) * G
    cover = 0.0
    for f in supports or ():
        perp, along = (f[1], f[0]) if h else (f[0], f[1])
        if abs(perp - at) <= EPS:
            cover += max(0.0, min(b, along + SUPPORT_HALF) - max(a, along - SUPPORT_HALF))
    return max(0.0, G - cover)


def _out_ij(w: dict, pos: int) -> tuple[int, int]:
    """The cell on the window's outside at position `pos` (outside the building for a facade window, the loggia for a
    window on a loggia's wall)."""
    across = w["line"] - 1 if _c(w["side"]) < 0 else w["line"]
    return (pos, across) if _h(w["side"]) else (across, pos)


def door_keys(doors) -> set:
    """The grid sides doors lie on (`[{a, b}]` or `[[a, b]]` in world metres), as "h|line|pos" (a side along x on y =
    line) or "v|line|pos"."""
    out = set()
    for d in doors or []:
        a, b = (d.get("a"), d.get("b")) if isinstance(d, dict) else (d[0], d[1]) if isinstance(d, (list, tuple)) and len(d) == 2 else (None, None)
        if not a or not b:
            continue
        if abs(a[1] - b[1]) < EPS:
            line, lo, hi = round(a[1] / G), round(min(a[0], b[0]) / G), round(max(a[0], b[0]) / G)
            out |= {f"h|{line}|{k}" for k in range(lo, hi)}
        elif abs(a[0] - b[0]) < EPS:
            line, lo, hi = round(a[0] / G), round(min(a[1], b[1]) / G), round(max(a[1], b[1]) / G)
            out |= {f"v|{line}|{k}" for k in range(lo, hi)}
    return out


def _edge_mid(w: dict, k: int) -> tuple[float, float]:
    """The middle of the cell side that runs inward from grid point k of the window's line (where a wall meets it)."""
    across = (w["line"] - _c(w["side"]) * 0.5) * G
    return (k * G, across) if _h(w["side"]) else (across, k * G)


def _facade_pt(w: dict, k: int) -> list[float]:
    return [rnd(k * G), rnd(w["line"] * G)] if _h(w["side"]) else [rnd(w["line"] * G), rnd(k * G)]


def _on_seg(p, a, b) -> bool:
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = 0.0 if L < EPS * EPS else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)) < EPS


class _Plan:
    def __init__(self, plan: dict):
        self.rooms = [r for r in plan.get("rooms") or [] if isinstance(r, dict)]
        self.lines = [ln for ln in plan.get("room_lines") or [] if isinstance(ln, (list, tuple)) and len(ln) == 2]
        self.free = [ln for ln in plan.get("free_walls") or [] if isinstance(ln, (list, tuple)) and len(ln) == 2]
        self.cells = {r["key"]: cells_of(r.get("rings")) for r in self.rooms}
        self.doors = door_keys(plan.get("doors"))
        self.host = {}
        for k in self.rooms:
            if k.get("type") not in (OPEN_KITCHEN, KITCHEN):
                continue
            best = None
            if k.get("type") == OPEN_KITCHEN:
                n_best = 1
                for o in self.rooms:
                    if o["key"] == k["key"] or o.get("type") not in OPEN_ONTO:
                        continue
                    oc = self.cells[o["key"]]
                    n = sum(1 for (i, j) in self.cells[k["key"]] for d in NB if (i + d[0], j + d[1]) in oc)
                    if n > n_best:
                        best, n_best = o["key"], n
            if best is None:
                best = self._open_host(k)
            if best is not None or k.get("type") == OPEN_KITCHEN:
                self.host[k["key"]] = best

    def _open_host(self, k: dict):
        """The living room or studio a kitchen shares the most open sides (room lines) with, None when it has none."""
        if not self.lines:
            return None
        best, n_best = None, 0
        for o in self.rooms:
            if o["key"] == k["key"] or o.get("type") not in OPEN_ONTO:
                continue
            oc = self.cells[o["key"]]
            n = 0
            for (i, j) in self.cells[k["key"]]:
                for d in NB:
                    if (i + d[0], j + d[1]) in oc:
                        mid = ((i + 0.5 + d[0] * 0.5) * G, (j + 0.5 + d[1] * 0.5) * G)
                        if any(_on_seg(mid, ln[0], ln[1]) for ln in self.lines):
                            n += 1
            if n > n_best:
                best, n_best = o["key"], n
        return best

    def room_at(self, p):
        return next((r for r in self.rooms if in_rings(p[0], p[1], r.get("rings"))), None)

    def opens(self, a: dict, b: dict) -> bool:
        return self.host.get(a["key"]) == b["key"] or self.host.get(b["key"]) == a["key"]


def _apt_at(apts: list[dict], p):
    return next((a for a in apts if in_rings(p[0], p[1], a.get("rings"))), None)


def _height(w: dict, sill: float, head: float) -> float:
    s = w.get("sill_m") if w.get("sill_m") is not None else sill
    h = w.get("head_m") if w.get("head_m") is not None else head
    return max(0.0, h - s)


def _walls_of(pl: _Plan, r: dict, contour) -> list[list[str]]:
    """The outside walls of a room (AP65): its cell sides to a loggia of the plan or to the outside of `contour` (none
    without a contour), as straight runs (per side and line the consecutive positions), each a list of side keys
    "i,j,S"."""
    mine = pl.cells[r["key"]]
    by: dict[str, list] = {}
    for (i, j) in mine:
        for s, di, dj in SIDE_STEP:
            n = (i + di, j + dj)
            if n in mine:
                continue
            o = next((q for q in pl.rooms if n in pl.cells[q["key"]]), None)
            out = (o.get("type") == LOGGIA) if o is not None else (bool(contour) and not in_rings((n[0] + 0.5) * G, (n[1] + 0.5) * G, contour))
            if not out:
                continue
            k = f"{s}|{j}" if _h(s) else f"{s}|{i}"
            by.setdefault(k, []).append((i if _h(s) else j, f"{i},{j},{s}"))
    runs = []
    for ps in by.values():
        ps.sort(key=lambda x: x[0])
        run, prev = [], None
        for pos, key in ps:
            if run and pos != prev + 1:
                runs.append(run)
                run = []
            run.append(key)
            prev = pos
        if run:
            runs.append(run)
    return runs


def flags(inp: dict) -> list[dict]:
    """The flags of one floor (see the module's text): `[{kind, tone, windows, apartments, room, at, words}]`."""
    wins = [w for w in inp.get("windows") or [] if isinstance(w, dict)]
    sill = float(inp.get("sill", 0.9))
    supports = [(float(f[0]), float(f[1])) for f in inp.get("supports") or []]   # R20: a support in a window is its mullion
    head = float(inp.get("head", 2.25))
    apts = [a for a in inp.get("apartments") or [] if isinstance(a, dict)]
    plans = {a["id"]: _Plan(a["plan"]) for a in apts if isinstance(a.get("plan"), dict)}
    gables = [g for g in inp.get("gables") or [] if isinstance(g, dict)]
    contour = [r for r in inp.get("contour") or [] if isinstance(r, (list, tuple))]
    cores = [r for r in inp.get("cores") or [] if isinstance(r, (list, tuple))]
    out: list[dict] = []

    def loggia_of(w):
        """The loggia of the window's apartment on its outside under every module (AP67, AP68), else None."""
        pl = plans.get(w.get("apartment"))
        if not pl:
            return None
        first = None
        for pos in range(w["from"], w["to"]):
            c = _out_ij(w, pos)
            r = next((q for q in pl.rooms if q.get("type") == LOGGIA and c in pl.cells[q["key"]]), None)
            if r is None:
                return None
            first = first or r
        return first

    # a window on a loggia's wall counts while the plan shown has that loggia (it follows its plan)
    wins = [w for w in wins if not w.get("apartment") or loggia_of(w)]

    def flag(kind, tone, windows, apartments, room, at, words):
        out.append({"kind": kind, "tone": tone, "windows": windows, "apartments": apartments, "room": room, "at": at,
                    "words": words})

    # per window: what lies behind it, cell by cell
    behind = {}
    for w in wins:
        cells = []
        for pos in range(w["from"], w["to"]):
            p = _cell_pt(w, pos)
            a = _apt_at(apts, p)
            pl = plans.get(a["id"]) if a else None
            cells.append((a, pl.room_at(p) if pl else None))
        behind[w["id"]] = cells
    for w in wins:
        wid = w["id"]
        cells = behind[wid]
        for k in range(w["from"] + 1, w["to"]):
            (a0, r0), (a1, r1) = cells[k - 1 - w["from"]], cells[k - w["from"]]
            at = _facade_pt(w, k)
            if (a0 and a0["id"]) != (a1 and a1["id"]):
                names = [a["id"] if a else ("a core" if cores and in_rings(*_cell_pt(w, q), cores) else "the hall")
                         for a, q in ((a0, k - 1), (a1, k))]
                flag("clash", "bad", [wid], [a["id"] for a in (a0, a1) if a], None, at,
                     f"the wall between {names[0]} and {names[1]} ends in {wid}")
                continue
            pl = plans.get(a0["id"]) if a0 else None
            if not pl or not r0 or not r1:
                continue
            mid = _edge_mid(w, k)
            if r0["key"] != r1["key"]:
                if pl.opens(r0, r1) or any(_on_seg(mid, ln[0], ln[1]) for ln in pl.lines):
                    continue
                flag("clash", "bad", [wid], [a0["id"]], None, at, f"the wall between {r0['name']} and {r1['name']} ends in {wid}")
            elif any(_on_seg(mid, ln[0], ln[1]) for ln in pl.free):
                flag("clash", "bad", [wid], [a0["id"]], None, at, f"a free-standing wall in {r0['name']} ends in {wid}")
        on = []
        for a, _r in cells:
            if a and a["id"] not in on:
                on.append(a["id"])
        if any(r and r.get("type") == LOGGIA for _a, r in cells):
            flag("loggia", "info", [wid], on, None, None,
                 f"{wid} lies in front of the loggia, which is open: it lights no room")
        lo, hi = w["from"] * G, w["to"] * G
        line, c = w["line"] * G, _c(w["side"])
        for g in gables:
            a, b = g["a"], g["b"]
            ax, ac = (0, 1) if _h(w["side"]) else (1, 0)
            if abs(a[ac] - b[ac]) > EPS:
                continue
            out_m = (a[ac] - line) * c
            if out_m < -EPS or out_m > GABLE_REACH:
                continue
            if min(max(a[ax], b[ax]), hi) - max(min(a[ax], b[ax]), lo) > EPS:
                flag("gable", "info", [wid], on, None, None, f"{wid} lies behind the gable bracing (a steel diagonal in front of it)")
                break
        apt = w.get("apartment")
        if apt:
            # by hand on a loggia's side wall (AP68): shown, and named
            names = []
            for pos, (a, _r) in zip(range(w["from"], w["to"]), cells):
                if a and a["id"] == apt:
                    continue
                p = _cell_pt(w, pos)
                nm = a["id"] if a else ("a core" if cores and in_rings(p[0], p[1], cores) else "the hall")
                if nm not in names:
                    names.append(nm)
            if names:
                flag("wall", "info", [wid], [apt] + [n for n in names if n in on], None, None,
                     f"{wid} lies on the wall between the loggia of {apt} and {' and '.join(names)}")
            pl = plans[apt]
            ax = "h" if _h(w["side"]) else "v"
            if any(f"{ax}|{w['line']}|{k}" in pl.doors for k in range(w["from"], w["to"])):
                flag("door", "info", [wid], [apt], None, None,
                     f"a door to the loggia of {apt} takes part of {wid}: it is cut back to the part beside the door, "
                     f"or removed, when the plan is saved")

    # per apartment with windows and a plan: its habitable spaces
    for a in apts:
        pl = plans.get(a["id"])
        if not pl:
            continue
        mine = [w for w in wins if any(x and x["id"] == a["id"] for x, _r in behind[w["id"]])]
        if not mine:
            continue
        spaces = []          # [(host room, [rooms])]
        idx = {}
        for r in pl.rooms:
            t = r.get("type")
            if (t in HABITABLE or t == OPEN_KITCHEN) and not pl.host.get(r["key"]):
                idx[r["key"]] = len(spaces)
                spaces.append((r, [r]))
        for r in pl.rooms:
            hk = pl.host.get(r["key"]) if r.get("type") in (OPEN_KITCHEN, KITCHEN) else None
            if hk and hk in idx:
                spaces[idx[hk]][1].append(r)
        for host, rooms in spaces:
            cells = set()
            for r in rooms:
                cells |= pl.cells[r["key"]]
            floor = sum(float(r.get("area_m2") or 0) for r in rooms)
            glass = 0.0
            lit = []
            placed = set()
            for w in mine:
                n = 0
                for pos in range(w["from"], w["to"]):
                    c = _cell_ij(w, pos)
                    if c in cells:
                        n += 1
                        placed.add(f"{c[0]},{c[1]},{w['side']}")
                        glass += _module_glass(w, pos, supports) * _height(w, sill, head)
                if n:
                    lit.append(w["id"])
            # its walls without a placed window, glazed (AP65)
            glazed = 0
            for r in rooms:
                for run in _walls_of(pl, r, contour):
                    if len(run) >= WALL_MIN and not any(k in placed for k in run):
                        glazed += len(run)
            glass += glazed * G * max(0.0, head - sill)
            if not lit and not glazed:
                flag("no_window", "info", [], [a["id"]], host["key"], None, f"{host['name']} has no window")
            elif glass < floor / 8 - 1e-9:
                flag("eighth", "info", lit, [a["id"]], host["key"], None,
                     f"{host['name']} has {m2(glass)} m² of window for {m2(floor)} m² of floor, less than one eighth")
    return out


# ---------------------------------------------------------------------------------------- the gable bracing --

def _dist_to_seg(p, a, b) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = 0.0 if L < EPS * EPS else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def _r6(v: float) -> float:
    return math.floor(v * 1e6 + 0.5) / 1e6


def _frame(building: dict):
    """The columns of the building's support points as the page's frame places them (`studio/frame.ts` `frameOf`; AP57 to
    AP59): (k the axis along the building, its ends a0 and a1, the outline's sides, its corners, the columns [(centre, side
    index or -1, corner index or -1, facade point or None)]): a point within a quarter grid of an outline corner is the
    corner column (its facade point the corner), of a side a column in front of it, 0.38 m out (its facade point on the
    side's grid line), else where it is (no facade point). None without an outline or support points."""
    rings = []
    for s in (building or {}).get("shapes") or []:
        if isinstance(s, dict) and s.get("kind") == "contour":
            pts = [(float(q["x"]), float(q["y"])) for q in s.get("points") or [] if isinstance(q, dict)]
            if len(pts) >= 3:
                rings.append(pts)
    points = [q for q in (building or {}).get("supportPoints") or [] if isinstance(q, dict)]
    allp = [p for r in rings for p in r]
    if len(allp) < 3 or not points:
        return None
    xs, ys = [p[0] for p in allp], [p[1] for p in allp]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    if x1 - x0 < EPS or y1 - y0 < EPS:
        return None
    k = 1 if y1 - y0 > x1 - x0 else 0
    a0, a1 = (y0, y1) if k == 1 else (x0, x1)
    sides, corners = [], []
    for ring in rings:
        pts = [p for i, p in enumerate(ring) if math.hypot(p[0] - ring[(i + 1) % len(ring)][0], p[1] - ring[(i + 1) % len(ring)][1]) > EPS]
        if len(pts) < 3:
            continue
        area = sum(p[0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * p[1] for i, p in enumerate(pts))
        if abs(area) < EPS:
            continue
        sg = 1 if area > 0 else -1
        first = len(sides)
        for i, p in enumerate(pts):
            q = pts[(i + 1) % len(pts)]
            L = math.hypot(q[0] - p[0], q[1] - p[1])
            t = ((q[0] - p[0]) / L, (q[1] - p[1]) / L)
            sides.append({"a": p, "b": q, "t": t, "n": (sg * t[1], -sg * t[0]), "len": L})
        n = len(pts)
        for i in range(n):
            s0, s1 = first + (i - 1) % n, first + i
            n0, n1 = sides[s0]["n"], sides[s1]["n"]
            cc = 1 + n0[0] * n1[0] + n0[1] * n1[1]
            m = ((n0[0] + n1[0]) / cc, (n0[1] + n1[1]) / cc)
            t0, t1 = sides[s0]["t"], sides[s1]["t"]
            if abs(t0[0] * t1[1] - t0[1] * t1[0]) > EPS:
                corners.append({"v": pts[i], "m": m, "s0": s0, "s1": s1})
    cols = []      # (at, side index or -1, corner index or -1, facade point or None)
    for pt in points:
        p = (float(pt["x"]), float(pt["y"]))
        ci, best = -1, math.inf
        for i, c in enumerate(corners):
            d = math.hypot(p[0] - c["v"][0], p[1] - c["v"][1])
            if d <= SUPPORT_TOL + EPS and d < best:
                ci, best = i, d
        if ci >= 0:
            c = corners[ci]
            cols.append(((_r6(c["v"][0] + c["m"][0] * FRAME_OFF), _r6(c["v"][1] + c["m"][1] * FRAME_OFF)), -1, ci, (c["v"][0], c["v"][1])))
            continue
        si, best = -1, math.inf
        for i, s in enumerate(sides):
            d = _dist_to_seg(p, s["a"], s["b"])
            if d <= SUPPORT_TOL + EPS and d < best:
                si, best = i, d
        if si >= 0:
            s = sides[si]
            along = max(0.0, min(s["len"], (p[0] - s["a"][0]) * s["t"][0] + (p[1] - s["a"][1]) * s["t"][1]))
            f = (_r6(s["a"][0] + s["t"][0] * along), _r6(s["a"][1] + s["t"][1] * along))
            cols.append(((_r6(f[0] + s["n"][0] * FRAME_OFF), _r6(f[1] + s["n"][1] * FRAME_OFF)), si, -1, f))
        else:
            cols.append(((_r6(p[0]), _r6(p[1])), -1, -1, None))
    return k, a0, a1, sides, corners, cols


def facade_supports(building: dict) -> list[tuple[float, float]]:
    """The points where the building's supports stand on its outline (R20, H284): each support point of step 1 on the
    outline's grid line where the page draws its square (`studio/supportSquares.ts`: a corner's point at the corner, a
    side's point projected onto the side); a point off the outline is none of them."""
    fr = _frame(building)
    return [] if fr is None else [c[3] for c in fr[5] if c[3] is not None]


def gable_bays(building: dict) -> list[dict]:
    """The braced bays across the gables as the page's frame draws them (`studio/frame.ts` `frameOf`, its gable part;
    AP58, AP59): the columns are the building's support points of step 1 (a point within a quarter grid of an outline
    corner the corner column, of a side a column in front of it, 0.38 m out), and across each gable (an outline side
    across the building at either end of its long direction) every bay between neighbouring columns on it, a corner's
    column included. `[{a, b}]` the column centres; [] without an outline or support points."""
    fr = _frame(building)
    if fr is None:
        return []
    k, a0, a1, sides, corners, cols = fr
    out = []
    for end in (a0, a1):
        for si, s in enumerate(sides):
            if abs(abs(s["t"][1 - k]) - 1) >= EPS or abs(s["a"][k] - end) > EPS:
                continue
            line = [(c[0], (c[0][0] - s["a"][0]) * s["t"][0] + (c[0][1] - s["a"][1]) * s["t"][1]) for c in cols
                    if c[1] == si or (c[2] >= 0 and si in (corners[c[2]]["s0"], corners[c[2]]["s1"]))]
            line.sort(key=lambda x: x[1])
            for i in range(1, len(line)):
                out.append({"a": list(line[i - 1][0]), "b": list(line[i][0])})
    return out
