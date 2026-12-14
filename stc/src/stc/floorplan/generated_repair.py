"""Repair of a generated layout's rooms before it is judged (G2): small deterministic cell moves between rooms.

`stc.floorplan.generated.convert(..., repair=...)` calls `repair` on the rooms it read from the engine's raster (cells
on the brief's 0.625 m grid, each room one 4-connected piece), before the types, the entrance and the doors are given.
A repair never changes the outline, the cells of the entrance (the pairs up to the one the conversion takes, `frozen`)
or the number of rooms; every room stays one piece without holes or pinch points, keeps at least `MIN_CELLS` cells; the
zones (storeroom, loggia) are not touched. It is guided by quick stand-ins for the studio's criteria on cells (the
studio's checker judges the result, not these):

- width: a room's cells not covered by a k x k square of its own cells, k the table's minimum width plus one wall
  panel in cells (2.35 m: 4, 1.725 m: 3, 1.1 m: 2), as the checker's `narrow_cells`;
- area: the clear area inside the walls (cells less half a panel along every side, the corners corrected) against the
  table's minimum;
- window: the facade sides of a habitable room (living room, studio, bedroom, children's room, separate kitchen) against
  the line's length (1.25 m: 2 sides), graded by the distance of the room to the facade;
- elongation (bounding box, habitable rooms) and corners against the lines' numbers;
- a kitchen sharing a straight wall of 2 or more sides with the living room or studio is open (2026-12-12) and
  should open over the line's 2.5 m (4 sides), else the checker reads it as closed;
- a hall with facade (no-hall-on-facade);
- access (operation `access`): every room reached as the door inference reaches it (a straight shared wall of 2 or
  more sides with a reached hall, living room or studio), and every bedroom on the hall where there is one, graded by
  the distance in cells.

The lines in force and their numbers are the project's (`limits_of(files)`); an unticked line is not used.

Operations (`OPS`, each can be switched alone so its effect can be measured):

- `spurs`: a room's cells narrower than its minimum width (a thin arm, a one-cell spur) given to the neighbour they
  share the most sides with;
- `walls`: a straight piece of a shared wall moved by one cell (the cells of one room along it given to the other),
  and (G5, reported as `walls_k`) by 2 to `WALL_K` cells in one step, so a room that one cell leaves as narrow as
  before can still be widened;
- `grow` (G5): a room failing its minimum width or area grown in one step to a rectangle of its minimum laid over its
  bounding box, the cells taken from the rooms under it, which must keep their own minimum (the guard below);
- `access`: the access terms above join the score, so `spurs` and `walls` also move walls to reach a room from the hall
  (without it, a move may not leave a room unreached that was reached);
- `wc`: in an apartment whose table allows a WC, a bathroom beyond the table's number of bathrooms (the smallest)
  becomes a WC (a type, no cells move);
- `extend` (G6): for a room reached only through another room (or a bedroom off the hall), the hall extended to it by
  a shortest path 2 cells wide through the rooms between, one move (`_extend_moves`); the donors keep their minimum
  width and area in either mode, the hall may newly fail only the light lines `EXTEND_LIGHT`;
- `swap` (G6): the families of two rooms exchanged, no cell moves (`_swap_moves`): a habitable room without its window
  and a bathroom, WC or hall with facade, or a living room and a bedroom; both must then meet their own minimum width
  and area; never the entrance's room.

G6 also: no move may leave a room (hall included) with a part one cell wide that it did not have before the repair
(`THIN_GUARD`, `_thin_ok`), and `spurs` offers a room's one-cell parts alone (reported as `spurs1`); a room above its
table maximum carries a soft term `~max` (`MAX_AREA`, never a reason to refuse a move), so it gives cells to its
neighbours (moves that shrink it are reported as `max`).

G7 (review round 3), two final passes after the greedy moves, in the strict and bold ways (operations `livswap` and
`trim`): where the living room is smaller than the largest bedroom by more than `LIVING_MARGIN`, the two exchange their
families when both keep their lines (`_swap_living`); then the hall gives the cells no door needs to the rooms beside it
(`_trim_hall`: the living room first, then bedrooms, the kitchen, a storage room; the hall stays one piece of 2 x 2
squares, `block_parts`, and keeps a door wall with every room it had one with); then the living swap once more. The
greedy `swap` of a living room and a bedroom weighs `LIVING_WEIGHT` against its gain where it leaves the living room
smaller than the largest bedroom (`LIVING_GUARD`).

The moves are chosen greedily: the move that lowers the score most is taken, until none lowers it (at most `MAX_MOVES`).
A move is taken only when no room fails a line it passed before or fails one further than before (a room gives from
its slack, never below a minimum; a room already too small or too narrow is never made smaller or narrower); in mode
"bold" a room already failing a line may fail it further when the plan as a whole gains. Narrower is read on the room's
own width in cells (`min_width_cells`, G5), not only on the number of its narrow cells, so a move that leaves a thin
arm is refused in strict mode whatever the room's type (G4 bug 1: an open kitchen left with a 0.47 m arm). On a tie
the smallest move is taken.

Before the repair (G5, `tidy`, called by `generated.convert(..., tidy=...)`): balcony strips too shallow for a loggia
given to the rooms behind them, rooms beyond the programme of programme-rooms merged, a missing bathroom or kitchen
carved (`tidy`'s text); G6: a surplus bedroom or living piece goes to a habitable neighbour before the hall
(`MERGE_HABITABLE`), and a missing bedroom is carved (`CARVE_BEDROOM`, `_carve_bedroom`).
"""
from __future__ import annotations

import math
from collections import defaultdict

G = 0.625
PANEL = 0.15
MIN_CELLS = 4
MAX_MOVES = 40
OPS = ("spurs", "walls", "access", "wc", "grow", "extend", "swap", "livswap", "trim")
WALL_K = 4              # G5: a straight shared wall is moved by 1 to WALL_K cells in one step
WIDTH_GUARD = True      # G5: a room failing its width may not get thinner (its width in cells), whatever its type
GROW_EXTRA = 2          # G5 grow: the target rectangle's short side from the minimum width up to this many cells more
THIN_GUARD = True       # G6 (1): no move leaves a room (hall included) with a part 1 cell wide it did not have before
MAX_AREA = True         # G6 (2): a room above its table maximum gives cells to its neighbours (term `~max`)
MAX_AREA_TYPES = ("WC", "Bathroom", "Kitchen", "Open kitchen", "Living room", "Studio", "Bedroom", "Children")
MAX_AREA_HALL = False   # G6 (2), tried: the hall's maximum as a lighter term (`~maxhall`)
MERGE_HABITABLE = True  # G6 (3): a surplus bedroom or living piece goes to a habitable neighbour before the hall
CARVE_BEDROOM = True    # G6 (6): a missing bedroom is carved from a room with slack, at a facade, on the hall
EXTEND_LIGHT = ("no-hall-on-facade", "max-corners")    # G6 (4): lines the hall may newly fail in an extend move
HALL_TRIM = True        # G7 (1): a final pass gives the hall's cells no door needs to the rooms around it (`_trim_hall`)
TRIM_RECEIVERS = {"Living room": 0, "Studio": 0, "Bedroom": 1, "Children": 1, "Kitchen": 2, "Kitchen*": 2,
                  "Open kitchen": 2, "zone:storeroom": 3}     # G7 (1): who takes a trimmed cell, lower first
TRIM_CORNERS = 6        # G7 (1): a receiver keeps a sane shape: at most this many corners, or as many as it had
TRIM_MAX = 60           # G7 (1): moves of the trim at most
TRIM_STRIPS = True      # G7 (1): a whole side of the hall moved, each cell to the room beyond it
LIVING_GUARD = True     # G7 (2): the bedroom and living swap only when the living room ends at least as large as the largest bedroom
LIVING_SWAP = True      # G7 (2): a final move swaps the living room with the largest bedroom when the living room is smaller
LIVING_WEIGHT = 3.0     # G7 (2): what a living room smaller than the largest bedroom weighs against a swap's gain
LIVING_MARGIN = 1.5     # G7 (2): m2 of clear area by which the living room must be smaller before a swap is made for it
SOFT = ("~max", "~maxhall")        # G6: terms of the score only, never a reason to refuse a move (a widened room may pass its maximum)
STEPS = ((1, 0), (-1, 0), (0, 1), (0, -1))
DIRS = {"E": (1, 0), "W": (-1, 0), "N": (0, 1), "S": (0, -1)}
HUBS = ("Corridor", "Living room", "Studio")
HABITABLE = ("Living room", "Studio", "Bedroom", "Children", "Kitchen")
ZONES = ("storeroom", "balcony")

# the weight of a failed line in the repair's score, and of its size (how far it is from passing)
WEIGHTS = {"min-room-width": 4.0, "min-room-area": 4.0, "window-habitable": 4.0, "max-elongation": 1.0, "max-corners": 1.0,
           "kitchen-off-living-open": 4.0, "no-hall-on-facade": 1.0, "reach-through-circulation": 10.0,
           "sleeping-rooms-off-the-hall": 5.0, "~max": 2.0, "~maxhall": 2.0}
SIZE = {"min-room-width": 0.25, "min-room-area": 0.5, "window-habitable": 0.5, "max-elongation": 1.0, "max-corners": 0.25,
        "kitchen-off-living-open": 0.5, "no-hall-on-facade": 0.25, "reach-through-circulation": 0.5,
        "sleeping-rooms-off-the-hall": 0.5, "~max": 0.5, "~maxhall": 0.25}

# the numbers of the master files (criteria.md), used when no files are given
DEFAULT_LINES = {"max-elongation": 2.5, "max-corners": 8, "window-habitable": 1.25, "open-kitchen-contact": 2.5,
                 "min-room-width": None, "min-room-area": None, "kitchen-off-living-open": None, "no-hall-on-facade": None,
                 "reach-through-circulation": None, "sleeping-rooms-off-the-hall": 0}


# ------------------------------------------------------------------------------------------------ limits ---

def limits_of(files: dict | None = None) -> dict:
    """The numbers the repair aims at, from the project's criteria (`files`, as `designfiles.load` reads them; default
    the master copy): {"sizes": {type: {"min_area": {apt or "*": m2}, "min_width": {...}}}, "counts": {type: {apt: [lo,
    hi]}}, "lines": {line id: its first bold number or None}} with only the ticked lines."""
    from . import designfiles as DF
    from . import tools as TL
    from . import roomtypes as RT
    files = files if files is not None else DF.load(DF.master_dir())
    table = TL.table_of(files) or {"rows": []}
    sizes, counts, zones = {}, {}, {}
    for r in table.get("rows") or []:
        if not r.get("allowed", True):
            continue
        t = r.get("type")
        if t is None:                               # a zone row (Loggia, Storage room): its sizes by its name
            zones[r.get("name")] = {k: (r.get("sizes") or {}).get(k, {}).get("*") for k in ("min_width", "min_area")}
            continue
        sizes[t] = r.get("sizes") or {}
        counts[t] = r.get("counts") or {}
    # the programme (G5): the table's counts as the line programme-rooms reads them, with its number of kitchens
    prog = None
    for x in files.get("criteria") or []:
        if isinstance(x, dict) and x.get("id") == "programme-rooms":
            kit = None
            try:
                kit = DF.read_line(x).get("kitchens")
            except Exception:                       # noqa: BLE001  (a line the tools cannot read: the table alone)
                kit = None
            if table.get("rows"):
                p = RT.programme(table)
                prog = {"ticked": bool(x.get("ticked")), "counts": p["counts"], "kitchens": kit}
    lines = {}
    for x in files.get("criteria") or []:
        if not isinstance(x, dict) or x.get("id") not in DEFAULT_LINES or not x.get("ticked"):
            continue
        v = DEFAULT_LINES[x["id"]]
        for b in x.get("bold") or []:
            try:
                v = float(str(b).replace("m", "").replace(",", ".").strip())
                break
            except ValueError:
                continue
        lines[x["id"]] = v
    return {"sizes": sizes, "counts": counts, "lines": lines, "zones": zones, "programme": prog}


def _size(lim: dict, t: str, what: str, apt: str | None) -> float | None:
    s = ((lim["sizes"].get(t) or {}).get(what) or {})
    v = s.get(apt) if apt in s else s.get("*")
    return float(v) if isinstance(v, (int, float)) else None


def width_cells(w_m: float | None) -> int:
    """Cells of a square that holds the minimum width inside the walls (a width less one panel, AP50)."""
    if not w_m:
        return 1
    return max(1, math.ceil((w_m + PANEL) / G - 1e-6))


# ------------------------------------------------------------------------------------------------ cell measures ---

def narrow(cells: set, k: int) -> set:
    """The cells of `cells` not covered by any k x k square of `cells` (the checker's narrow cells for width k)."""
    if k <= 1:
        return set()
    cov = set()
    for (x, y) in cells:
        if all((x + a, y + b) in cells for a in range(k) for b in range(k)):
            cov.update((x + a, y + b) for a in range(k) for b in range(k))
    return cells - cov


def min_width_cells(cells: set, cap: int) -> int:
    """The room's width in whole cells, at most `cap`: the largest m <= cap whose m x m squares of its own cells cover
    every cell (1 for a room with a one-cell arm)."""
    m = 1
    for k in range(2, cap + 1):
        if narrow(cells, k):
            break
        m = k
    return m


def corners(cells: set) -> tuple[int, int, int]:
    """(convex, concave, pinch) vertices of the cells' outline."""
    verts = set()
    for (x, y) in cells:
        verts.update(((x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)))
    cx = cc = pn = 0
    for (vx, vy) in verts:
        q = [(vx - 1, vy - 1) in cells, (vx, vy - 1) in cells, (vx, vy) in cells, (vx - 1, vy) in cells]
        n = sum(q)
        if n == 1:
            cx += 1
        elif n == 3:
            cc += 1
        elif n == 2 and q[0] == q[2]:
            pn += 1
    return cx, cc, pn


def perimeter_sides(cells: set) -> int:
    return sum(1 for (x, y) in cells for dx, dy in STEPS if (x + dx, y + dy) not in cells)


def clear_area(cells: set) -> float:
    """m2 inside the walls: the cells less half a panel along every side of the outline, corners corrected."""
    d = PANEL / 2
    cx, cc, _pn = corners(cells)
    return len(cells) * G * G - perimeter_sides(cells) * G * d + (cx - cc) * d * d


def bbox(cells: set) -> tuple[int, int, int, int]:
    xs = [c[0] for c in cells]
    ys = [c[1] for c in cells]
    return min(xs), min(ys), max(xs), max(ys)


def connected(cells: set) -> bool:
    if not cells:
        return False
    start = next(iter(cells))
    seen, stack = {start}, [start]
    while stack:
        x, y = stack.pop()
        for dx, dy in STEPS:
            n = (x + dx, y + dy)
            if n in cells and n not in seen:
                seen.add(n)
                stack.append(n)
    return len(seen) == len(cells)


def has_hole(cells: set) -> bool:
    """Whether the cells enclose anything (a piece of the plane outside them that does not reach the far outside)."""
    x0, y0, x1, y1 = bbox(cells)
    x0, y0, x1, y1 = x0 - 1, y0 - 1, x1 + 1, y1 + 1
    start = (x0, y0)
    seen, stack = {start}, [start]
    while stack:
        x, y = stack.pop()
        for dx, dy in STEPS:
            n = (x + dx, y + dy)
            if x0 <= n[0] <= x1 and y0 <= n[1] <= y1 and n not in cells and n not in seen:
                seen.add(n)
                stack.append(n)
    return (x1 - x0 + 1) * (y1 - y0 + 1) - len(cells) != len(seen)


def _pinch_near(cells: set, around) -> int:
    """Pinch vertices of `cells` at the corners of the cells `around`."""
    n = 0
    seen = set()
    for (x, y) in around:
        for v in ((x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)):
            if v in seen:
                continue
            seen.add(v)
            vx, vy = v
            q = [(vx - 1, vy - 1) in cells, (vx, vy - 1) in cells, (vx, vy) in cells, (vx - 1, vy) in cells]
            if sum(q) == 2 and q[0] == q[2]:
                n += 1
    return n


# ------------------------------------------------------------------------------------------------ the state ---

class _Plan:
    """The rooms being repaired: cells per room, families, the brief's facade sides, the frozen cells, the limits."""

    def __init__(self, brief: dict, rooms: list[dict], apt: str | None, frozen: set, lim: dict, use_access: bool):
        from . import brief as B
        self.apt = apt
        self.lim = lim
        self.use_access = use_access
        _W, _H, self.all = B.cells_of(brief)
        self.fam = [r["family"] for r in rooms]
        self.code = [r["code"] for r in rooms]
        self.cells = [set(r["cells"]) for r in rooms]
        self.owner = {c: k for k, cs in enumerate(self.cells) for c in cs}
        self.zone = {k for k, f in enumerate(self.fam) if f in ZONES}
        self.frozen = set(frozen or ())
        bside = set(B.boundary_sides(self.all))
        self.fside = defaultdict(int)
        for e in brief.get("edges") or []:
            if e.get("kind") != "facade":
                continue
            for sd in B.stretch_sides(e):
                if sd in bside:
                    self.fside[(sd[0], sd[1])] += 1
        # a side onto a loggia (an outdoor zone, taken out of the rooms when judged) is outside wall too
        for k, f in enumerate(self.fam):
            if f == "balcony":
                for (x, y) in self.cells[k]:
                    for dx, dy in STEPS:
                        n = (x + dx, y + dy)
                        if n in self.owner and self.owner[n] != k and self.fam[self.owner[n]] not in ZONES:
                            self.fside[n] += 1
        # distance of every cell to the nearest cell with facade (0 on the facade)
        dist = {c: 0 for c in self.all if self.fside.get(c)}
        front = list(dist)
        while front:
            nxt = []
            for (x, y) in front:
                for dx, dy in STEPS:
                    n = (x + dx, y + dy)
                    if n in self.all and n not in dist:
                        dist[n] = dist[(x, y)] + 1
                        nxt.append(n)
            front = nxt
        self.fdist = dist
        L = lim["lines"]
        self.window_sides = math.ceil(L["window-habitable"] / G - 1e-6) if L.get("window-habitable") else 0
        self.open_sides = math.ceil(L["open-kitchen-contact"] / G - 1e-6) if L.get("open-kitchen-contact") else 4
        self.cache: dict = {}

    # --- the pairs' longest straight shared run
    def runs(self, cells=None) -> dict:
        """{(a, b) sorted: longest straight run of shared sides} for the rooms `cells` (default the plan's)."""
        cells = self.cells if cells is None else cells
        owner = {c: k for k, cs in enumerate(cells) for c in cs}
        sides = defaultdict(lambda: defaultdict(list))
        for (x, y), a in owner.items():
            b = owner.get((x + 1, y))
            if b is not None and b != a:
                sides[(a, b) if a < b else (b, a)][("v", x + 1)].append(y)
            b = owner.get((x, y + 1))
            if b is not None and b != a:
                sides[(a, b) if a < b else (b, a)][("h", y + 1)].append(x)
        out = {}
        for pr, lines in sides.items():
            best = 0
            for ps in lines.values():
                ps.sort()
                run = 1
                best = max(best, 1)
                for i in range(1, len(ps)):
                    run = run + 1 if ps[i] == ps[i - 1] + 1 else 1
                    best = max(best, run)
            out[pr] = best
        return out

    def types(self, cells, runs, fam=None) -> list[str]:
        fam = self.fam if fam is None else fam
        beds = sorted((k for k, f in enumerate(fam) if f == "bedroom"), key=lambda k: (-len(cells[k]), self.code[k], k))
        living = [k for k, f in enumerate(fam) if f == "living"]
        out = []
        for k, f in enumerate(fam):
            if f == "living":
                out.append("Studio" if self.apt == "1r" else "Living room")
            elif f == "kitchen":
                c = max((runs.get((min(k, l), max(k, l)), 0) for l in living), default=0)
                out.append("Open kitchen" if c >= self.open_sides else ("Kitchen*" if c >= 2 else "Kitchen"))
            elif f == "bathroom":
                out.append("Bathroom")
            elif f == "wc":
                out.append("WC")
            elif f == "corridor":
                out.append("Corridor")
            elif f == "bedroom":
                out.append("Bedroom" if k == beds[0] else "Children")
            else:
                out.append("zone")
        return out

    # --- the score of one room (cached on its type and cells)
    def room_score(self, t: str, cells: set, open_m: float = 0.0) -> tuple[float, dict]:
        """(score, {line: how far from passing}) of one room of type `t` (`open_m`: an open kitchen's opening onto the
        living room, which has no wall)."""
        key = (t, frozenset(cells), open_m)
        hit = self.cache.get(key)
        if hit is not None:
            return hit
        L = self.lim["lines"]
        fails = {}
        if t != "zone":
            tt = "Kitchen" if t == "Kitchen*" else t
            if "min-room-width" in L:
                k = width_cells(_size(self.lim, tt, "min_width", self.apt))
                n = len(narrow(cells, k))
                if n:
                    fails["min-room-width"] = n
                    if WIDTH_GUARD:
                        # G5 (G4 bug 1): the room's own width in cells, so that a move which leaves fewer narrow cells
                        # but a thinner arm (fewer cells, all narrow) reads as narrower; type-free, weight 0
                        fails["~width"] = -min_width_cells(cells, k)
            if "min-room-area" in L:
                a = _size(self.lim, tt, "min_area", self.apt)
                if a is not None:
                    ca = clear_area(cells) + (open_m * PANEL / 2 if t == "Open kitchen" else 0.0)
                    if ca < a - 1e-6:
                        fails["min-room-area"] = a - ca
            hab = tt in HABITABLE
            if hab and self.window_sides:
                f = sum(self.fside.get(c, 0) for c in cells)
                if f < self.window_sides:
                    fails["window-habitable"] = (self.window_sides - f) + min(self.fdist.get(c, 9) for c in cells)
            if hab and L.get("max-elongation"):
                x0, y0, x1, y1 = bbox(cells)
                w, h = x1 - x0 + 1, y1 - y0 + 1
                r = (max(w, h) * G - PANEL) / (min(w, h) * G - PANEL)   # the clear rectangle, as the checker
                if r > L["max-elongation"] + 1e-9:
                    fails["max-elongation"] = r - L["max-elongation"]
            if L.get("max-corners"):
                cx, cc, pn = corners(cells)
                if cx + cc + 2 * pn > L["max-corners"]:
                    fails["max-corners"] = cx + cc + 2 * pn - L["max-corners"]
            if tt == "Corridor" and "no-hall-on-facade" in L:
                f = sum(self.fside.get(c, 0) for c in cells)
                if f:
                    fails["no-hall-on-facade"] = f
            if MAX_AREA and tt in MAX_AREA_TYPES:
                # G6 (2): above the table's maximum (a repair term only, whether or not max-room-area is ticked)
                mx = _size(self.lim, tt, "max_area", self.apt)
                if mx is not None:
                    ca = clear_area(cells)
                    if ca > mx + 1e-6:
                        fails["~max"] = ca - mx
            if MAX_AREA_HALL and tt == "Corridor":
                mx = _size(self.lim, tt, "max_area", self.apt)
                if mx is not None:
                    ca = clear_area(cells)
                    if ca > mx + 1e-6:
                        fails["~maxhall"] = ca - mx
        s = sum(WEIGHTS[l] * (1 + SIZE[l] * m) for l, m in fails.items() if l in WEIGHTS)
        self.cache[key] = (s, fails)
        return s, fails

    # --- access: the door inference's reach, graded by distance
    def access(self, cells, runs, types, entry: int | None) -> tuple[float, dict, int]:
        """(score, {room: fails}, number of rooms unreached) of reach (as the door inference: a room is entered from a
        reached hub over a straight shared wall of 2 or more sides) and of bedrooms off the hall."""
        n = len(cells)
        adj = defaultdict(set)
        for (a, b), r in runs.items():
            if r >= 2:
                adj[a].add(b)
                adj[b].add(a)
        hub = [t in HUBS for t in types]
        reach = set()
        if entry is not None:
            reach.add(entry)
            changed = True
            while changed:
                changed = False
                for k in range(n):
                    if k in reach or k in self.zone:
                        continue
                    if types[k] in ("Open kitchen", "Kitchen*"):
                        ok = any(b in reach and types[b] in ("Living room", "Studio") for b in adj[k])
                    else:
                        ok = any(b in reach and hub[b] for b in adj[k])
                    if ok:
                        reach.add(k)
                        changed = True
        unreached = [k for k in range(n) if k not in reach and k not in self.zone]
        fails = defaultdict(dict)
        if not self.use_access:
            return 0.0, fails, len(unreached)
        L = self.lim["lines"]
        score = 0.0
        if unreached and "reach-through-circulation" in L:
            dist = self._dist([c for k in reach if hub[k] for c in cells[k]])
            for k in unreached:
                d = min(dist.get(c, 99) for c in cells[k])
                m = max(d - 1, 0) + 0.5
                fails[k]["reach-through-circulation"] = m
                score += WEIGHTS["reach-through-circulation"] * (1 + SIZE["reach-through-circulation"] * m)
        halls = [k for k, t in enumerate(types) if t == "Corridor"]
        if halls and "sleeping-rooms-off-the-hall" in L:
            beds = [k for k, t in enumerate(types) if t in ("Bedroom", "Children") and k in reach]
            off = [k for k in beds if not any(h in adj[k] for h in halls)]
            if off:
                dist = self._dist([c for h in halls for c in cells[h]])
                for k in off:
                    d = min(dist.get(c, 99) for c in cells[k])
                    m = max(d - 1, 0) + 0.5
                    fails[k]["sleeping-rooms-off-the-hall"] = m
                    score += WEIGHTS["sleeping-rooms-off-the-hall"] * (1 + SIZE["sleeping-rooms-off-the-hall"] * m)
        return score, fails, len(unreached)

    def _dist(self, seeds: list) -> dict:
        key = ("dist", frozenset(seeds))
        hit = self.cache.get(key)
        if hit is None:
            hit = self.cache[key] = self._dist1(seeds)
        return hit

    def _dist1(self, seeds: list) -> dict:
        dist = {c: 0 for c in seeds}
        front = list(dist)
        while front:
            nxt = []
            for (x, y) in front:
                for dx, dy in STEPS:
                    c = (x + dx, y + dy)
                    if c in self.all and c not in dist:
                        dist[c] = dist[(x, y)] + 1
                        nxt.append(c)
            front = nxt
        return dist

    def score(self, cells=None, fam=None) -> tuple[float, dict]:
        """(score, details) of the rooms `cells` (default the plan's) with the families `fam` (default the plan's): every
        room's lines, kitchens' opening, access."""
        cells = self.cells if cells is None else cells
        fam = self.fam if fam is None else fam
        runs = self.runs(cells)
        types = self.types(cells, runs, fam)
        total = 0.0
        per = {}
        living = [l for l, f in enumerate(fam) if f == "living"]
        for k, t in enumerate(types):
            om = G * max((runs.get((min(k, l), max(k, l)), 0) for l in living), default=0) if t == "Open kitchen" else 0.0
            s, f = self.room_score(t, cells[k], om)
            total += s
            if f:
                per[k] = dict(f)
        L = self.lim["lines"]
        if "kitchen-off-living-open" in L:
            for k, t in enumerate(types):
                if t == "Kitchen*":
                    c = max((runs.get((min(k, l), max(k, l)), 0) for l in living), default=0)
                    m = self.open_sides - c
                    per.setdefault(k, {})["kitchen-off-living-open"] = m
                    total += WEIGHTS["kitchen-off-living-open"] * (1 + SIZE["kitchen-off-living-open"] * m)
        entry = self.entry(cells)
        s, f, unreached = self.access(cells, runs, types, entry)
        total += s
        for k, x in f.items():
            per.setdefault(k, {}).update(x)
        return total, {"rooms": per, "types": types, "unreached": unreached}

    def entry(self, cells) -> int | None:
        for c in self.frozen:
            for k, cs in enumerate(cells):
                if c in cs:
                    return k
        return None


# ------------------------------------------------------------------------------------------------ moves ---

def _wall_moves(P: _Plan) -> list[tuple]:
    """("walls", receiver, donor, cells): for every pair of neighbours and every direction, each straight piece of the
    donor's cells along the shared wall, the wall moved by 1 to `WALL_K` cells into the donor (as long as every cell
    behind the piece is the donor's)."""
    out = []
    for op, a, b, cs in _wall_moves1(P):
        out.append((op, a, b, cs))
        if WALL_K <= 1:
            continue
        d = _dir_of(P, a, cs)
        if d is None:
            continue
        dx, dy = d
        acc = set(cs)
        for t in range(1, WALL_K):
            layer = {(x + dx * t, y + dy * t) for (x, y) in cs}
            if any(P.owner.get(c) != b for c in layer):
                break
            acc |= layer
            out.append(("walls_k", a, b, frozenset(acc)))
    return out


def _dir_of(P: _Plan, a: int, cs: frozenset):
    """The direction from room `a` into the cells `cs` of a wall piece (the side they share with `a`)."""
    for dx, dy in DIRS.values():
        if all((x - dx, y - dy) in P.cells[a] for (x, y) in cs):
            return dx, dy
    return None


def _wall_moves1(P: _Plan) -> list[tuple]:
    out = []
    for a, ca in enumerate(P.cells):
        if a in P.zone:
            continue
        for dname, (dx, dy) in DIRS.items():
            by = defaultdict(list)
            for (x, y) in ca:
                n = (x + dx, y + dy)
                b = P.owner.get(n)
                if b is None or b == a or b in P.zone:
                    continue
                line = n[0] if dx else n[1]
                pos = n[1] if dx else n[0]
                by[(b, line)].append(pos)
            for (b, line), ps in by.items():
                ps.sort()
                run = [ps[0]]
                for p in ps[1:] + [None]:
                    if p is not None and p == run[-1] + 1:
                        run.append(p)
                        continue
                    cs = frozenset((line, q) if dx else (q, line) for q in run)
                    out.append(("walls", a, b, cs))
                    if p is not None:
                        run = [p]
    return out


def _spur_moves(P: _Plan, types: list[str]) -> list[tuple]:
    """("spurs", receiver, donor, cells): each piece of a room's narrow cells to the neighbour it shares most sides with."""
    from .generated import _pieces
    out = []
    for b, cb in enumerate(P.cells):
        if b in P.zone:
            continue
        t = "Kitchen" if types[b] == "Kitchen*" else types[b]
        k = width_cells(_size(P.lim, t, "min_width", P.apt))
        nc = narrow(cb, k)
        if not nc or len(nc) >= len(cb):
            continue
        pieces = [("spurs", x) for x in _pieces(nc)]
        if THIN_GUARD and k > 2:
            # G6 (1): the room's parts one cell wide alone, so a thin arm can go where its whole narrow piece cannot
            n2 = narrow(cb, 2)
            pieces += [("spurs1", x) for x in _pieces(n2) if x not in [y for _o, y in pieces]]
        for op, piece in pieces:
            touch = defaultdict(int)
            for (x, y) in piece:
                for dx, dy in STEPS:
                    a = P.owner.get((x + dx, y + dy))
                    if a is not None and a != b and a not in P.zone:
                        touch[a] += 1
            if touch:
                a = max(touch, key=lambda a: (touch[a], -a))
                out.append((op, a, b, frozenset(piece)))
    return out


def _rect_dims(k: int, area: float | None) -> list[tuple[int, int]]:
    """(w, h) of the smallest rectangles whose short side is k to k + GROW_EXTRA cells and whose clear area holds `area`
    (both orientations)."""
    out = []
    for w in range(k, k + GROW_EXTRA + 1):
        h = w
        while area is not None and clear_area({(x, y) for x in range(w) for y in range(h)}) < area - 1e-6 and h < 40:
            h += 1
        out += [(w, h), (h, w)]
    return list(dict.fromkeys(out))


def _grow_moves(P: _Plan, det: dict) -> list[tuple]:
    """("grow", receiver, None, cells): a room failing its minimum width or area grown in one step to a rectangle of its
    minimum (`_rect_dims`) laid over its own bounding box, the cells taken from the neighbours under it (the score and
    the guard then keep only a move whose donors keep their own minimum)."""
    out = []
    for a, f in (det.get("rooms") or {}).items():
        if a in P.zone or not ({"min-room-width", "min-room-area"} & set(f)):
            continue
        t = det["types"][a]
        t = "Kitchen" if t == "Kitchen*" else t
        k = width_cells(_size(P.lim, t, "min_width", P.apt)) if "min-room-width" in P.lim["lines"] else 1
        area = _size(P.lim, t, "min_area", P.apt) if "min-room-area" in P.lim["lines"] else None
        ca = P.cells[a]
        x0, y0, x1, y1 = bbox(ca)
        wr, hr = x1 - x0 + 1, y1 - y0 + 1
        for (w, h) in _rect_dims(max(k, 2), area):
            xs = range(x0, x1 - w + 2) if w <= wr else range(x1 - w + 1, x0 + 1)
            ys = range(y0, y1 - h + 2) if h <= hr else range(y1 - h + 1, y0 + 1)
            for qx in xs:
                for qy in ys:
                    q = {(qx + i, qy + j) for i in range(w) for j in range(h)}
                    if not q <= P.all:
                        continue
                    add = q - ca
                    if not add or add & P.frozen or any(P.owner.get(c) in P.zone for c in add):
                        continue
                    out.append(("grow", a, None, frozenset(add)))
    return out


def _thin_ok(P: _Plan, rooms_new: dict) -> bool:
    """G6 (1): no room of `rooms_new` ({room: its cells after the move}) has a cell outside every 2 x 2 square of its own
    cells (a part one cell wide) that it did not have as such before the repair (`P.thin0`)."""
    for k, cs in rooms_new.items():
        if not narrow(cs, 2) <= P.thin0[k]:
            return False
    return True


def _hall_of(P: _Plan, types: list[str]) -> int | None:
    """The hall an extend move grows: the entrance's room when it is a hall, else the largest hall."""
    e = P.entry(P.cells)
    if e is not None and types[e] == "Corridor":
        return e
    halls = sorted((k for k, t in enumerate(types) if t == "Corridor"), key=lambda k: (-len(P.cells[k]), k))
    return halls[0] if halls else None


def _block(x: int, y: int) -> tuple:
    return ((x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1))


def _faces(x: int, y: int, cells: set) -> bool:
    """Whether the 2 x 2 block at (x, y) shares a whole side of 2 cell sides with `cells`."""
    return (((x - 1, y) in cells and (x - 1, y + 1) in cells) or ((x + 2, y) in cells and (x + 2, y + 1) in cells)
            or ((x, y - 1) in cells and (x + 1, y - 1) in cells) or ((x, y + 2) in cells and (x + 1, y + 2) in cells))


def _paths2(hall: set, free: set, goal: set) -> list[frozenset]:
    """The cells (not the hall's) of the shortest chains of 2 x 2 blocks, each a step of one cell from the last, from a
    block overlapping `hall` to each block facing `goal` over a whole side, every block inside `hall` | `free` (one
    chain per such end block, shortest first)."""
    ok = hall | free
    start = []
    for (x, y) in hall:
        for bx, by in ((x, y), (x - 1, y), (x, y - 1), (x - 1, y - 1)):
            if all(c in ok for c in _block(bx, by)):
                start.append((bx, by))
    prev = {b: None for b in start}
    front = list(dict.fromkeys(start))
    ends = [b for b in front if _faces(b[0], b[1], goal)]
    while front:
        nxt = []
        for (bx, by) in front:
            if (bx, by) in ends:
                continue                                   # a chain stops where it first faces the goal
            for dx, dy in STEPS:
                nb = (bx + dx, by + dy)
                if nb in prev or not all(c in ok for c in _block(*nb)):
                    continue
                prev[nb] = (bx, by)
                if _faces(nb[0], nb[1], goal):
                    ends.append(nb)
                nxt.append(nb)
        front = nxt
    out = []
    for e in ends:
        cs = set()
        b = e
        while b is not None:
            cs.update(_block(*b))
            b = prev[b]
        cs -= hall
        if cs:
            out.append(frozenset(cs))
    return sorted(dict.fromkeys(out), key=lambda c: (len(c), sorted(c)))


def _path2(hall: set, free: set, goal: set) -> frozenset | None:
    """The shortest of `_paths2`, or None."""
    ps = _paths2(hall, free, goal)
    return ps[0] if ps else None


# G6 (4) which paths an extend move tries per room and variant: "first", the shortest whose donors stay one piece;
# "shortest", the shortest found (donors checked later); "all", the `EXTEND_KEEP` smallest of every end block's
EXTEND_PATHS = "first"
EXTEND_KEEP = 6


def _extend_moves(P: _Plan, det: dict) -> list[tuple]:
    """("extend", hall, None, cells): G6 (4), for a room reached only through another room (or a bedroom off the hall),
    the hall extended to it by a shortest path 2 cells wide through other rooms (through each single room beside it,
    and through any), one move: per such variant the shortest path whose donors stay one piece without holes or a new
    part one cell wide (`EXTEND_PATHS`); the donors must keep their minimum width and area (`repair`)."""
    types = det["types"]
    want = [k for k, f in (det.get("rooms") or {}).items()
            if "reach-through-circulation" in f or "sleeping-rooms-off-the-hall" in f]
    if not want:
        return []
    h = _hall_of(P, types)
    if h is None:
        return []
    hall = P.cells[h]
    out = []
    seen = set()
    for u in want:
        if u == h or u in P.zone:
            continue
        base = {c for k, cs in enumerate(P.cells) if k not in (u, h) and k not in P.zone for c in cs} - P.frozen
        near = {P.owner.get((x + dx, y + dy)) for (x, y) in P.cells[u] for dx, dy in STEPS} - {None, u, h}
        variants = [base] + [P.cells[d] - P.frozen for d in sorted(near) if d not in P.zone]
        keep = []
        for free in variants:
            if EXTEND_PATHS == "shortest":
                cs = _path2(hall, free, P.cells[u])
                if cs and cs not in seen:
                    seen.add(cs)
                    out.append(("extend", h, None, cs))
                continue
            for cs in _paths2(hall, free, P.cells[u]):
                if cs in seen:
                    continue
                seen.add(cs)
                takes = _takes(P, h, None, cs)
                if not takes or not all(_rest_ok(P, o, part) for o, part in takes.items()):
                    continue
                keep.append(cs)
                if EXTEND_PATHS == "first":
                    break
        for cs in sorted(keep, key=lambda c: (len(c), sorted(c)))[:EXTEND_KEEP]:
            out.append(("extend", h, None, cs))
    return out


def _rest_ok(P: _Plan, o: int, part) -> bool:
    rest = P.cells[o] - part
    return len(rest) >= MIN_CELLS and connected(rest) and not has_hole(rest) and \
        (not THIN_GUARD or narrow(rest, 2) <= P.thin0[o])


SWAP_HAB = ("living", "bedroom", "kitchen")


def _swap_moves(P: _Plan, det: dict) -> list[tuple]:
    """("swap", a, b, frozenset()): G6 (5), the families of two rooms exchanged (no cell moves): a habitable room without
    its window and a bathroom, WC or hall with facade; a living room and a bedroom. Never the entrance's room."""
    e = P.entry(P.cells)
    rooms = det.get("rooms") or {}
    out = []
    n = len(P.cells)
    for a in range(n):
        if a == e or a in P.zone:
            continue
        for b in range(a + 1, n):
            if b == e or b in P.zone or P.fam[a] == P.fam[b]:
                continue
            fa, fb = P.fam[a], P.fam[b]
            if {fa, fb} == {"living", "bedroom"}:
                out.append(("swap", a, b, frozenset()))
                continue
            for x, y in ((a, b), (b, a)):
                if P.fam[x] in SWAP_HAB and "window-habitable" in (rooms.get(x) or {}) and P.fam[y] in ("bathroom", "wc", "corridor") \
                        and sum(P.fside.get(c, 0) for c in P.cells[y]) >= max(P.window_sides, 1):
                    out.append(("swap", a, b, frozenset()))
                    break
    return out


def _no_new_fail(old: dict, new: dict, strict: bool = True) -> bool:
    """No room fails a line it passed before the move, nor fails one further than before (a repair takes from a room's
    slack, never below its minimum, and never makes a room that is too small smaller)."""
    o, n = old["rooms"], new["rooms"]
    for k, f in n.items():
        was = o.get(k) or {}
        if any(l not in SOFT and (l not in was or (strict and m > was[l] + 1e-9)) for l, m in f.items()):
            return False
    return True


def _worse(old: dict, new: dict, k: int, lines) -> bool:
    """Whether room `k` fails one of `lines` it passed, or fails it further, after the move."""
    was = old["rooms"].get(k) or {}
    now = new["rooms"].get(k) or {}
    return any(l in now and (l not in was or now[l] > was[l] + 1e-9) for l in lines)


def _takes(P: _Plan, a: int, b, cs: frozenset) -> dict | None:
    """{donor: its cells} of a move of the cells `cs` to room `a` (`b` None: every owner under them); None when a cell
    is the receiver's own or a zone's."""
    if b is not None:
        return {b: cs}
    out: dict = defaultdict(set)
    for c in cs:
        o = P.owner.get(c)
        if o is None or o == a or o in P.zone:
            return None
        out[o].add(c)
    return {o: frozenset(x) for o, x in out.items()}


def _legal(P: _Plan, a: int, takes: dict) -> bool:
    cs = frozenset().union(*takes.values())
    if cs & P.frozen:
        return False
    na = P.cells[a] | cs
    if not connected(na):
        return False
    for b, part in takes.items():
        nb = P.cells[b] - part
        if len(nb) < MIN_CELLS or not connected(nb):
            return False
        if _pinch_near(nb, part) > _pinch_near(P.cells[b], part):
            return False
        if has_hole(nb) and not has_hole(P.cells[b]):
            return False
    if _pinch_near(na, cs) > _pinch_near(P.cells[a], cs):
        return False
    if has_hole(na) and not has_hole(P.cells[a]):
        return False
    return True


def repair(brief: dict, rooms: list[dict], apt: str | None, *, frozen=None, ops=True, limits: dict | None = None,
           mode: str = "strict") -> tuple[list[dict], dict]:
    """(rooms repaired, report). `rooms`: [{code, family, cells}] as `generated.rooms_of` gives them; `frozen`: cells that
    keep their room (the entrance's); `ops`: True for every operation of `OPS` or a list of their names; `limits`:
    `limits_of(files)` (default the master files'); `mode`: "strict" (no room fails a line it passed, nor fails one
    further) or "bold" (no room fails a line it passed; a room already failing one may get worse in it). The report: {"ops": {op: {"moves", "cells"}}, "score_before",
    "score_after", "unreached_before", "unreached_after", "moves": [[op, from type, to type, cells]]}."""
    import time
    t0 = time.perf_counter()
    ops = set(OPS if ops is True else (ops or ()))
    lim = limits if limits is not None else limits_of()
    P = _Plan(brief, rooms, apt, frozen or set(), lim, "access" in ops)
    s0, d0 = P.score()
    rep = {"mode": mode, "ops": {o: {"moves": 0, "cells": 0} for o in OPS if o in ops}, "score_before": round(s0, 3),
           "unreached_before": d0["unreached"], "moves": []}
    if "walls" in ops and WALL_K > 1:
        rep["ops"]["walls_k"] = {"moves": 0, "cells": 0}
    if "spurs" in ops and THIN_GUARD:
        rep["ops"]["spurs1"] = {"moves": 0, "cells": 0}
    if MAX_AREA:
        rep["ops"]["max"] = {"moves": 0, "cells": 0}
    if "wc" in ops:
        _wc(P, d0["types"], rep)
        s0, d0 = P.score()
    P.thin0 = [narrow(cs, 2) for cs in P.cells]
    cur, det = s0, d0
    for _ in range(MAX_MOVES):
        cands = []
        if "spurs" in ops:
            cands += _spur_moves(P, det["types"])
        if "walls" in ops:
            cands += _wall_moves(P)
        if "grow" in ops:
            cands += _grow_moves(P, det)
        if "extend" in ops:
            cands += _extend_moves(P, det)
        if "swap" in ops:
            cands += _swap_moves(P, det)
        if not cands:
            break
        scored = []
        seen = set()
        for op, a, b, cs in cands:
            if op == "swap":
                fam = list(P.fam)
                fam[a], fam[b] = fam[b], fam[a]
                s, d = P.score(None, fam)
                gate = s
                if LIVING_GUARD and {P.fam[a], P.fam[b]} == {"living", "bedroom"}:
                    # G7 (2): a living room left smaller than the largest bedroom weighs against the swap's gain
                    # (only a swap that leaves the living room smaller where it was not; the final `_swap_living` makes it larger)
                    gate = s + LIVING_WEIGHT * max(0, living_small(P, fam) - living_small(P))
                if gate < cur - 1e-9 and d["unreached"] <= det["unreached"] and _no_new_fail(det, d, mode == "strict") \
                        and not any({"min-room-width", "min-room-area"} & set(d["rooms"].get(k) or {}) for k in (a, b)):
                    scored.append((s, op, a, [b], cs, d, {}))
                continue
            if (a, cs) in seen:
                continue
            seen.add((a, cs))
            takes = _takes(P, a, b, cs)
            if not takes:
                continue
            trial = list(P.cells)
            trial[a] = P.cells[a] | cs
            for o, part in takes.items():
                trial[o] = P.cells[o] - part
            if any(len(trial[o]) < MIN_CELLS for o in takes):
                continue
            if THIN_GUARD and not _thin_ok(P, {k: trial[k] for k in (a, *takes)}):
                continue
            s, d = P.score(trial)
            if s >= cur - 1e-9 or not ("access" in ops or d["unreached"] <= det["unreached"]):
                continue
            if op == "extend":
                # the donors keep their minimum width and area whatever the mode; the hall may newly fail a light line
                if any(_worse(det, d, o, ("min-room-width", "min-room-area")) for o in takes):
                    continue
                d2 = {"rooms": {k: ({l: m for l, m in f.items() if l not in EXTEND_LIGHT} if k == a else f)
                                for k, f in d["rooms"].items()}}
                if not _no_new_fail(det, d2, mode == "strict"):
                    continue
            elif not _no_new_fail(det, d, mode == "strict"):
                continue
            scored.append((s, op, a, sorted(takes), cs, d, takes))
        scored.sort(key=lambda x: (x[0], x[1], len(x[4]), x[2], x[3], sorted(x[4])))     # a tie: the smallest move
        for s, op, a, _bs, cs, d, takes in scored:
            if op == "swap":
                b = _bs[0]
                ta, tb = det["types"][a], det["types"][b]
                P.fam[a], P.fam[b] = P.fam[b], P.fam[a]
                P.code[a], P.code[b] = P.code[b], P.code[a]
                cur, det = s, d
                rep["ops"][op]["moves"] += 1
                rep["moves"].append([op, tb, ta, 0])
                break
            if not _legal(P, a, takes):
                continue
            ta = det["types"][a]
            tb = "+".join(det["types"][o] for o in sorted(takes))
            if MAX_AREA and any("~max" in (det["rooms"].get(o) or {}) and
                               (d["rooms"].get(o) or {}).get("~max", 0) < det["rooms"][o]["~max"] - 1e-9 for o in takes):
                rep["ops"]["max"]["moves"] += 1
                rep["ops"]["max"]["cells"] += len(cs)
            P.cells[a] = P.cells[a] | cs
            for o, part in takes.items():
                P.cells[o] = P.cells[o] - part
            for c in cs:
                P.owner[c] = a
            cur, det = s, d
            rep["ops"][op]["moves"] += 1
            rep["ops"][op]["cells"] += len(cs)
            rep["moves"].append([op, tb, ta, len(cs)])
            break
        else:
            break
    # G7: the final passes, the living room against the largest bedroom, the hall's spare cells, the living room again
    if "livswap" in ops and LIVING_SWAP:
        cur, det = _swap_living(P, cur, det, rep)
    if "trim" in ops and HALL_TRIM:
        cur, det = _trim_hall(P, cur, det, rep)
        if "livswap" in ops and LIVING_SWAP:
            cur, det = _swap_living(P, cur, det, rep)
    rep["score_after"] = round(cur, 3)
    rep["unreached_after"] = det["unreached"]
    rep["left"] = [[det["types"][k], sorted(x for x in f if not x.startswith("~"))] for k, f in sorted(det["rooms"].items())]
    rep["s"] = round(time.perf_counter() - t0, 4)
    out = [dict(r, cells=set(P.cells[k]), family=P.fam[k], code=P.code[k]) for k, r in enumerate(rooms)]
    return out, rep


# ------------------------------------------------------------------------------------------------ G7 ---

def living_small(P: _Plan, fam=None, cells=None, margin: float = 0.0) -> bool:
    """G7 (2): whether the living room (the largest, by clear area) is smaller than the largest bedroom or children's
    room of the families `fam` on the rooms `cells` (default the plan's), by more than `margin` m2."""
    fam = P.fam if fam is None else fam
    cells = P.cells if cells is None else cells
    liv = [clear_area(cells[k]) for k, f in enumerate(fam) if f == "living"]
    beds = [clear_area(cells[k]) for k, f in enumerate(fam) if f == "bedroom"]
    return bool(liv and beds and max(liv) < max(beds) - margin - 1e-6)


def _loggia_ok(P: _Plan, fam_new: list) -> bool:
    """G7 (2): a loggia the living room touched (a straight wall of 2 sides, its door) is still touched by the living
    room of the families `fam_new`."""
    runs = P.runs()
    r = lambda a, b: runs.get((min(a, b), max(a, b)), 0)
    for z, f in enumerate(P.fam):
        if f != "balcony":
            continue
        if any(P.fam[k] == "living" and r(z, k) >= 2 for k in range(len(P.cells))) and \
                not any(fam_new[k] == "living" and r(z, k) >= 2 for k in range(len(P.cells))):
            return False
    return True


def _swap_living(P: _Plan, cur: float, det: dict, rep: dict) -> tuple[float, dict]:
    """G7 (2), `LIVING_SWAP`: where the living room is smaller than the largest bedroom, the two exchange their families
    (no cell moves) when both then meet their own minimum width and area, no room fails a line it passed or fails one
    further, every room stays reached, a kitchen open to the living room stays open, a loggia stays on the living room,
    and the entrance's room is neither. (score, details) after."""
    if not living_small(P, margin=LIVING_MARGIN):
        return cur, det
    e = P.entry(P.cells)
    liv = max((k for k, f in enumerate(P.fam) if f == "living"), key=lambda k: clear_area(P.cells[k]))
    bed = max((k for k, f in enumerate(P.fam) if f == "bedroom"), key=lambda k: clear_area(P.cells[k]))
    if e in (liv, bed):
        return cur, det
    fam = list(P.fam)
    fam[liv], fam[bed] = fam[bed], fam[liv]
    s, d = P.score(None, fam)
    kit = lambda ts: [t for t in ts if t in ("Kitchen", "Kitchen*", "Open kitchen")]
    if s >= cur + LIVING_WEIGHT - 1e-9 or d["unreached"] > det["unreached"] or not _no_new_fail(det, d, True) \
            or any({"min-room-width", "min-room-area"} & set(d["rooms"].get(k) or {}) for k in (liv, bed)) \
            or kit(d["types"]) != kit(det["types"]) or not _loggia_ok(P, fam):
        return cur, det
    ta, tb = det["types"][liv], det["types"][bed]
    P.fam[liv], P.fam[bed] = P.fam[bed], P.fam[liv]
    P.code[liv], P.code[bed] = P.code[bed], P.code[liv]
    rep["ops"]["livswap"]["moves"] += 1
    rep["moves"].append(["livswap", tb, ta, 0])
    return s, d


TRIM_WHY = None         # a Counter to collect why trim pieces were refused (debugging)


def _why(k: str) -> None:
    if TRIM_WHY is not None:
        TRIM_WHY[k] += 1


def block_parts(cells: set, k: int) -> int:
    """G7 (1): the pieces of `cells` as k x k squares of its own cells reach each other (a square and the next one step
    of one cell apart), so two parts of a hall 2 wide joined only over one cell at a step count as two; a cell outside
    every square counts as a piece of its own."""
    if k <= 1:
        return 1 if connected(cells) else 2
    sq = {(x, y) for (x, y) in cells if all((x + a, y + b) in cells for a in range(k) for b in range(k))}
    cov = {(x + a, y + b) for (x, y) in sq for a in range(k) for b in range(k)}
    n = len(cells - cov)
    seen = set()
    for s in sq:
        if s in seen:
            continue
        n += 1
        seen.add(s)
        stack = [s]
        while stack:
            x, y = stack.pop()
            for dx, dy in STEPS:
                q = (x + dx, y + dy)
                if q in sq and q not in seen:
                    seen.add(q)
                    stack.append(q)
    return n


def _trim_key(P: _Plan, a: int, types: list[str]):
    return ("zone:" + P.fam[a]) if a in P.zone else types[a]


def _trim_moves(P: _Plan, h: int, types: list[str]) -> list[tuple]:
    """G7 (1): (class, {receiver: cells}) pieces of the hall `h` no frozen cell is in, 1 to `WALL_K` cells deep (every
    cell behind the piece the hall's):

    - along the wall of one receiver (`TRIM_RECEIVERS`): each straight run of the shared wall, and its ends of 1 or more
      cells;
    - a side strip (`TRIM_STRIPS`): a straight side of the hall, as long as every room beyond it is a receiver, each
      cell to the room beyond it (a side moved as a whole leaves the hall no new corner).

    The class is the receivers' worst (`TRIM_RECEIVERS`)."""
    out = []
    hc = P.cells[h]
    ok = {}
    for k in range(len(P.cells)):
        if k != h:
            key = _trim_key(P, k, types)
            if key in TRIM_RECEIVERS:
                ok[k] = TRIM_RECEIVERS[key]
    for dx, dy in DIRS.values():
        # hall cells whose neighbour in this direction is a receiver, by line and receiver
        by = defaultdict(list)
        for (x, y) in hc:
            n = (x + dx, y + dy)
            o = P.owner.get(n)
            if o is None or o not in ok or (x, y) in P.frozen:
                continue
            by[(n[0] if dx else n[1])].append(((n[1] if dx else n[0]), o))
        for line, ps in by.items():
            ps.sort()
            runs, run = [], [ps[0]]
            for p in ps[1:]:
                if p[0] == run[-1][0] + 1:
                    run.append(p)
                else:
                    runs.append(run)
                    run = [p]
            runs.append(run)
            for run in runs:
                pieces = set()
                # one receiver: its runs and their ends
                i = 0
                while i < len(run):
                    j = i
                    while j + 1 < len(run) and run[j + 1][1] == run[i][1]:
                        j += 1
                    seg = run[i:j + 1]
                    for m in range(1, len(seg) + 1):
                        pieces.add(tuple(seg[:m]))
                        pieces.add(tuple(seg[-m:]))
                    i = j + 1
                if TRIM_STRIPS and len({o for _q, o in run}) > 1:
                    pieces.add(tuple(run))
                for piece in pieces:
                    cs = [((line - dx, q) if dx else (q, line - dy), o) for q, o in piece]
                    acc: dict = defaultdict(set)
                    for t in range(WALL_K):
                        layer = [((x - dx * t, y - dy * t), o) for (x, y), o in cs]
                        if any(c not in hc or c in P.frozen for c, _o in layer):
                            break
                        for c, o in layer:
                            acc[o].add(c)
                        out.append((max(ok[o] for o in acc), {o: frozenset(v) for o, v in acc.items()}))
    return out


def _trim_hall(P: _Plan, cur: float, det: dict, rep: dict) -> tuple[float, dict]:
    """G7 (1), `HALL_TRIM`: after the other moves, repeatedly a piece of a hall no door needs is given to the rooms beside
    it (`_trim_moves`), the living room first, then bedrooms, the kitchen, a storage room; the most cells first. A
    piece goes only when the hall stays one piece without a hole, keeps its minimum width and gets no new part one cell
    wide, keeps a straight wall of 2 sides (a door) with every room it had one with, and the entrance; each receiver gets
    no new part one cell wide, at most `TRIM_CORNERS` corners (or as many as before), no area above its table maximum it
    did not have, and a bedroom does not grow past the living room (nor grow at all where it is already larger); no room fails a line it passed or fails one further,
    every room stays reached and keeps its type. Stops when no piece can go. (score, details) after."""
    for _ in range(TRIM_MAX):
        types = det["types"]
        halls = [k for k, t in enumerate(types) if t == "Corridor"]
        if not halls:
            break
        runs0 = P.runs()
        done = False
        liv = max([clear_area(P.cells[k]) for k, f in enumerate(P.fam) if f == "living"] or [None], key=lambda v: v or 0)
        kh = width_cells(_size(P.lim, "Corridor", "min_width", P.apt)) if "min-room-width" in P.lim["lines"] else 2
        for h in halls:
            hc = P.cells[h]
            served = [k for k in range(len(P.cells)) if k != h and runs0.get((min(k, h), max(k, h)), 0) >= 2]
            n2h, nkh, bph = narrow(hc, 2), narrow(hc, kh), block_parts(hc, kh)
            cands = sorted(_trim_moves(P, h, types),
                           key=lambda m: (m[0], -sum(len(v) for v in m[1].values()), len(m[1]), sorted(m[1]), sorted(c for v in m[1].values() for c in v)))
            seen = set()
            for _cls, give in cands:
                key = tuple(sorted(give.items(), key=lambda kv: kv[0]))
                if key in seen:
                    continue
                seen.add(key)
                cs = frozenset().union(*give.values())
                rest = hc - cs
                if len(rest) < MIN_CELLS or not connected(rest) or has_hole(rest):
                    _why("hall-shape")
                    continue
                if not narrow(rest, 2) <= n2h or not narrow(rest, kh) <= nkh or block_parts(rest, kh) > bph:
                    _why("hall-thin")
                    continue
                bad = None
                trial = list(P.cells)
                trial[h] = rest
                for a, part in give.items():
                    na = P.cells[a] | part
                    trial[a] = na
                    ka = 2 if a in P.zone else width_cells(_size(P.lim, "Kitchen" if types[a] == "Kitchen*" else types[a], "min_width", P.apt))
                    if not narrow(na, 2) <= narrow(P.cells[a], 2) or block_parts(na, ka) > block_parts(P.cells[a], ka):
                        bad = "recv-thin"
                        break
                    cx, cc, pn = corners(na)
                    cx0, cc0, pn0 = corners(P.cells[a])
                    if pn > pn0 or cx + cc > max(TRIM_CORNERS, cx0 + cc0) or not connected(na) or (has_hole(na) and not has_hole(P.cells[a])):
                        bad = "recv-corners"
                        break
                    if a not in P.zone:
                        ta = types[a]
                        mx = _size(P.lim, "Kitchen" if ta == "Kitchen*" else ta, "max_area", P.apt)
                        if mx is not None and clear_area(na) > max(mx, clear_area(P.cells[a])) + 1e-6:
                            bad = "recv-max"
                            break
                        if P.fam[a] == "bedroom" and liv is not None and clear_area(na) > liv + 1e-6:
                            bad = "recv-living"
                            break
                if bad:
                    _why(bad)
                    continue
                if _pinch_near(rest, cs) > _pinch_near(hc, cs):
                    _why("hall-shape")
                    continue
                runs1 = P.runs(trial)
                if any(runs1.get((min(k, h), max(k, h)), 0) < 2 for k in served if k not in give):
                    _why("door")
                    continue
                s, d = P.score(trial)
                if d["unreached"] > det["unreached"] or not _no_new_fail(det, d, True) or d["types"] != types:
                    if TRIM_WHY is not None:
                        _why("reach" if d["unreached"] > det["unreached"] else ("types" if d["types"] != types else "fail:" + ",".join(
                            sorted({l for k, f in d["rooms"].items() for l, m in f.items() if l not in SOFT and (l not in (det["rooms"].get(k) or {}) or m > det["rooms"][k][l] + 1e-9)}))))
                    continue
                for a, part in give.items():
                    P.cells[a] = trial[a]
                    for c in part:
                        P.owner[c] = a
                P.cells[h] = rest
                cur, det = s, d
                rep["ops"]["trim"]["moves"] += 1
                rep["ops"]["trim"]["cells"] += len(cs)
                rep["moves"].append(["trim", "Corridor", "+".join(types[a] if a not in P.zone else P.fam[a] for a in sorted(give)), len(cs)])
                done = True
                break
            if done:
                break
        if not done:
            break
    return cur, det


def _wc(P: _Plan, types: list[str], rep: dict) -> None:
    """A bathroom beyond the table's number for the apartment becomes a WC where the table allows one (the smallest)."""
    cnt = P.lim["counts"]
    hi_b = ((cnt.get("Bathroom") or {}).get(P.apt) or [None, None])[1]
    hi_w = ((cnt.get("WC") or {}).get(P.apt) or [0, 0])[1]
    if hi_b is None or not hi_w:
        return
    baths = sorted((k for k, f in enumerate(P.fam) if f == "bathroom"), key=lambda k: (-len(P.cells[k]), k))
    for k in baths[hi_b:][::-1][:hi_w]:
        P.fam[k] = "wc"
        rep["ops"]["wc"]["moves"] += 1
        rep["moves"].append(["wc", "Bathroom", "WC", 0])


# ------------------------------------------------------------------------------------------------ tidy (G5) ---

TIDY_OPS = ("strips", "merge", "carve")
FAMILY_TYPES = {"living": ("Living room", "Studio"), "kitchen": ("Kitchen", "Open kitchen"), "bathroom": ("Bathroom", "WC"),
                "corridor": ("Corridor",), "bedroom": ("Bedroom", "Children")}
CODE_OF = {"kitchen": 5, "bathroom": 6}


def programme_max(lim: dict, apt: str | None) -> dict:
    """{family: the most rooms of it the programme of `apt` allows (None: any)} from the table's counts and the line's
    number of kitchens (`limits_of`'s programme); {} without a programme."""
    prog = lim.get("programme") or {}
    counts = (prog.get("counts") or {}).get(apt)
    if not counts:
        return {}
    out = {}
    for fam, ts in FAMILY_TYPES.items():
        if fam == "kitchen" and prog.get("kitchens") is not None:
            out[fam] = int(prog["kitchens"])
            continue
        their = [(counts.get(t) or (0, 0))[1] for t in ts]
        out[fam] = None if any(h is None for h in their) else sum(their)
    return out


def programme_min(lim: dict, apt: str | None) -> dict:
    """{family: the fewest rooms of it the programme of `apt` asks for}."""
    prog = lim.get("programme") or {}
    counts = (prog.get("counts") or {}).get(apt)
    if not counts:
        return {}
    out = {fam: sum((counts.get(t) or (0, 0))[0] for t in ts) for fam, ts in FAMILY_TYPES.items()}
    if prog.get("kitchens") is not None:
        out["kitchen"] = int(prog["kitchens"])
    return out


def _sides_between(a: set, b: set) -> int:
    return sum(1 for (x, y) in a for dx, dy in STEPS if (x + dx, y + dy) in b)


def tidy(brief: dict, rooms: list[dict], apt: str | None, *, frozen=None, ops=True, limits: dict | None = None) -> tuple[list[dict], dict]:
    """(rooms, report): the rooms of a generated layout brought to the programme before the repair (G5), in this order:

    - `strips`: a balcony piece shallower than the loggia's minimum depth (the table's Loggia row, Min. width) has no
      square of that depth anywhere: each of its cells goes to the room it touches (most sides; repeated for cells that
      touch only the strip); a deeper piece stays (a loggia);
    - `merge`: a room beyond the programme of the apartment type (`programme_max`: more living rooms, kitchens, bathrooms
      and WCs, halls or bedrooms than the table and the line's kitchens allow), the smallest first and never the
      entrance's, is merged into a room of its own family it touches (most shared sides), a kitchen else into the living
      room or the hall it touches, else into the neighbour it shares most wall with; G6: a bedroom or living piece goes
      to its own family, else a bedroom or living room, else a kitchen, else the hall, before the most wall;
    - `carve`: a missing bathroom is carved, at its minimum, from the largest neighbour of the hall (else of the living
      room) that keeps its own minimum, touching the hall over a 2-cell wall (its door); a missing kitchen is carved as
      an open kitchen from the living room at a facade wall, opening onto it over the line's opening; G6: a missing
      bedroom (fewer bedrooms and children's rooms than the programme asks) is carved at the children's room's minimum
      from the rooms under it (`_carve_bedroom`).

    The report: {"strips": pieces given, "strip_cells", "loggias": pieces kept, "merge": [[family, into]], "carve":
    [[family, from]], "carve_failed": [family]}."""
    ops = set(TIDY_OPS if ops is True else (ops or ()))
    lim = limits if limits is not None else limits_of()
    frozen = set(frozen or ())
    rooms = [dict(r, cells=set(r["cells"])) for r in rooms]
    rep = {"strips": 0, "strip_cells": 0, "loggias": 0, "merge": [], "carve": [], "carve_failed": []}
    if "strips" in ops:
        rooms = _strips(rooms, lim, rep)
    if "merge" in ops:
        rooms = _merge(rooms, lim, apt, frozen, rep)
    if "carve" in ops:
        rooms = _carve(brief, rooms, lim, apt, frozen, rep)
    return rooms, rep


def _strips(rooms: list[dict], lim: dict, rep: dict) -> list[dict]:
    depth = ((lim.get("zones") or {}).get("Loggia") or {}).get("min_width")
    if not isinstance(depth, (int, float)):
        return rooms
    k = max(1, math.ceil((depth + PANEL) / G - 1e-6))
    keep = []
    for r in rooms:
        if r["family"] != "balcony":
            continue
        if narrow(r["cells"], k) != r["cells"]:
            rep["loggias"] += 1
            continue
        owner = {c: j for j, x in enumerate(rooms) if x["family"] not in ZONES for c in x["cells"]}
        left = set(r["cells"])
        given = {}
        while left:
            step = {}
            for (x, y) in left:
                touch = defaultdict(int)
                for dx, dy in STEPS:
                    j = owner.get((x + dx, y + dy))
                    if j is not None:
                        touch[j] += 1
                if touch:
                    step[(x, y)] = max(touch, key=lambda j: (touch[j], len(rooms[j]["cells"]), -j))
            if not step:
                break
            for c, j in step.items():
                owner[c] = j
                given[c] = j
            left -= set(step)
        if left:                                   # cells that touch no room: the strip stays a loggia
            rep["loggias"] += 1
            continue
        for c, j in given.items():
            rooms[j]["cells"].add(c)
        r["cells"] = set()
        rep["strips"] += 1
        rep["strip_cells"] += len(given)
    return [r for r in rooms if r["cells"]]


def _merge(rooms: list[dict], lim: dict, apt: str | None, frozen: set, rep: dict) -> list[dict]:
    mx = programme_max(lim, apt)
    if not mx:
        return rooms
    for _ in range(len(rooms)):
        over = [f for f, m in mx.items() if m is not None and sum(1 for r in rooms if r["family"] in _fams(f)) > m]
        if not over:
            break
        done = False
        for fam in over:
            pieces = sorted((j for j, r in enumerate(rooms) if r["family"] in _fams(fam) and not (r["cells"] & frozen)),
                            key=lambda j: (len(rooms[j]["cells"]), j))
            for j in pieces:
                into = _merge_target(rooms, j, fam)
                if into is None:
                    continue
                if MERGE_HABITABLE and fam in ("bedroom", "living") and into != _merge_target(rooms, j, fam, habitable=False):
                    rep["merge_hab"] = rep.get("merge_hab", 0) + 1          # G6 (3) chose another neighbour
                rooms[into]["cells"] |= rooms[j]["cells"]
                rep["merge"].append([fam, rooms[into]["family"]])
                rooms = [r for i, r in enumerate(rooms) if i != j]
                done = True
                break
            if done:
                break
        if not done:
            break
    return rooms


def _fams(fam: str) -> tuple:
    return ("bathroom", "wc") if fam == "bathroom" else (fam,)


def _merge_target(rooms: list[dict], j: int, fam: str, habitable: bool | None = None) -> int | None:
    cs = rooms[j]["cells"]
    touch = {i: _sides_between(cs, r["cells"]) for i, r in enumerate(rooms) if i != j and r["family"] not in ZONES}
    touch = {i: n for i, n in touch.items() if n}
    if not touch:
        return None
    prefs = [_fams(fam)] + ([("living",), ("corridor",)] if fam == "kitchen" else [])
    if (MERGE_HABITABLE if habitable is None else habitable) and fam in ("bedroom", "living"):
        # G6 (3): a habitable neighbour before the hall: the same family, a bedroom or living room, a kitchen
        prefs += [("bedroom", "living"), ("kitchen",), ("corridor",)]
    for fs in prefs:
        c = [i for i in touch if rooms[i]["family"] in fs]
        if c:
            return max(c, key=lambda i: (touch[i], len(rooms[i]["cells"]), -i))
    return max(touch, key=lambda i: (touch[i], len(rooms[i]["cells"]), -i))


def _carve(brief: dict, rooms: list[dict], lim: dict, apt: str | None, frozen: set, rep: dict) -> list[dict]:
    mn = programme_min(lim, apt)
    have = lambda f: sum(1 for r in rooms if r["family"] in _fams(f))
    if mn.get("bathroom") and not have("bathroom"):
        r = _carve_one(brief, rooms, lim, apt, frozen, "bathroom")
        if r is None:
            rep["carve_failed"].append("bathroom")
        else:
            rooms, src = r
            rep["carve"].append(["bathroom", src])
    if mn.get("kitchen") and not have("kitchen"):
        r = _carve_one(brief, rooms, lim, apt, frozen, "kitchen")
        if r is None:
            rep["carve_failed"].append("kitchen")
        else:
            rooms, src = r
            rep["carve"].append(["kitchen", src])
    if CARVE_BEDROOM and mn.get("bedroom"):
        for _ in range(max(0, mn["bedroom"] - have("bedroom"))):      # G6 (6): a missing bedroom
            r = _carve_bedroom(brief, rooms, lim, apt, frozen)
            if r is None:
                rep["carve_failed"].append("bedroom")
                break
            rooms, src = r
            rep["carve"].append(["bedroom", src])
    return rooms


def _run_on_line(a: set, b: set) -> int:
    """The longest straight run of sides shared by the cells `a` and `b`."""
    lines = defaultdict(list)
    for (x, y) in a:
        if (x + 1, y) in b:
            lines[("v", x + 1)].append(y)
        if (x - 1, y) in b:
            lines[("v", x)].append(y)
        if (x, y + 1) in b:
            lines[("h", y + 1)].append(x)
        if (x, y - 1) in b:
            lines[("h", y)].append(x)
    best = 0
    for ps in lines.values():
        ps = sorted(set(ps))
        run = 0
        for i, p in enumerate(ps):
            run = run + 1 if i and p == ps[i - 1] + 1 else 1
            best = max(best, run)
    return best


def _carve_bedroom(brief: dict, rooms: list[dict], lim: dict, apt: str | None, frozen: set):
    """(rooms with a new bedroom, the families it was carved from) or None (G6, 6): a rectangle of the children's room's
    minimum width and area, carved from the living room, bedrooms, kitchens and halls under it (one or more), each of
    which keeps every line it passed and stays one piece without a part one cell wide; the new room has its window on
    the facade (the line's length) and a straight wall of 2 sides with a hall or the living room (its door), and the
    plan's rooms stay reached as before. Order: a door on a hall first, the fewest donors, the fewest corners left, the
    most area left in the donors."""
    P = _Plan(brief, rooms, apt, frozen, lim, True)
    _s0, d_0 = P.score()
    runs = P.runs()
    types = P.types(P.cells, runs)
    k = width_cells(_size(lim, "Children", "min_width", apt)) if "min-room-width" in lim["lines"] else 2
    area = _size(lim, "Children", "min_area", apt) if "min-room-area" in lim["lines"] else None
    dims = _rect_dims(max(k, 2), area)[:4]
    need_w = max(P.window_sides, 1)
    ok_fam = ("living", "bedroom", "kitchen", "corridor")
    free = {c for j, cs in enumerate(P.cells) if P.fam[j] in ok_fam and j not in P.zone for c in cs} - frozen
    f0 = {j: P.room_score(types[j], P.cells[j])[1] for j in range(len(rooms))}
    x0, y0, x1, y1 = bbox(P.all)
    cands = []
    for (w, hh) in dims:
        for qx in range(x0, x1 - w + 2):
            for qy in range(y0, y1 - hh + 2):
                q = {(qx + i, qy + j) for i in range(w) for j in range(hh)}
                if not q <= free or sum(P.fside.get(c, 0) for c in q) < need_w:
                    continue
                donors = {P.owner[c] for c in q}
                rests = {}
                bad = False
                for d in donors:
                    rest = P.cells[d] - q
                    if len(rest) < MIN_CELLS or not connected(rest) or has_hole(rest) or (narrow(rest, 2) - narrow(P.cells[d], 2)):
                        bad = True
                        break
                    f1 = P.room_score(types[d], rest)[1]
                    if any(l not in SOFT and (l not in f0[d] or m > f0[d][l] + 1e-9) for l, m in f1.items()):
                        bad = True
                        break
                    rests[d] = rest
                if bad:
                    continue
                cells2 = [rests.get(j, cs) for j, cs in enumerate(P.cells)]
                hall = max([_run_on_line(q, cells2[h]) for h, f in enumerate(P.fam) if f == "corridor"] or [0])
                hub = max([hall] + [_run_on_line(q, cells2[h]) for h, f in enumerate(P.fam) if f == "living"])
                if hub < 2:
                    continue
                crn = sum(sum(corners(r)[:2]) for r in rests.values())
                left = sum(clear_area(r) for r in rests.values())
                cands.append(((0 if hall >= 2 else 1, len(donors), crn, -round(left, 1), len(q), qx, qy), q, rests))
    cands.sort(key=lambda x: x[0])
    used = {r["code"] for r in rooms}
    code = next((c for c in range(10, 16) if c not in used), 15)
    for _key, q, rests in cands[:12]:
        out = [dict(r, cells=set(rests.get(j, r["cells"]))) for j, r in enumerate(rooms)]
        out.append({"code": code, "family": "bedroom", "cells": set(q)})
        P2 = _Plan(brief, out, apt, frozen, lim, True)
        _s2, d2 = P2.score()
        if d2["unreached"] <= d_0["unreached"]:
            return out, "+".join(sorted(P.fam[d] for d in rests))
    return None


def _carve_one(brief: dict, rooms: list[dict], lim: dict, apt: str | None, frozen: set, fam: str):
    """(rooms with the new room, the family it was carved from) or None (module text of `tidy`, carve)."""
    P = _Plan(brief, rooms, apt, frozen, lim, False)
    runs = P.runs()
    types = P.types(P.cells, runs)
    t_new = "Bathroom" if fam == "bathroom" else "Open kitchen"
    k = width_cells(_size(lim, t_new, "min_width", apt))
    area = _size(lim, t_new, "min_area", apt)
    dims = _rect_dims(max(k, 2), area)
    if fam == "bathroom":
        halls = sorted((j for j, f in enumerate(P.fam) if f == "corridor"), key=lambda j: -len(P.cells[j])) or \
            sorted((j for j, f in enumerate(P.fam) if f == "living"), key=lambda j: -len(P.cells[j]))
        if not halls:
            return None
        h = halls[0]
        donors = sorted((j for j in range(len(rooms)) if j != h and j not in P.zone and runs.get((min(j, h), max(j, h)), 0) >= 2
                         and P.fam[j] not in ("bathroom", "wc")), key=lambda j: (-len(P.cells[j]), j))
        need = 2
    else:
        donors = sorted((j for j, f in enumerate(P.fam) if f == "living"), key=lambda j: (-len(P.cells[j]), j))[:1]
        h = None
        need = P.open_sides
    for d in donors:
        cd = P.cells[d]
        s0, f0 = P.room_score(types[d], cd)
        x0, y0, x1, y1 = bbox(cd)
        best = None
        for (w, hh) in dims:
            for qx in range(x0, x1 - w + 2):
                for qy in range(y0, y1 - hh + 2):
                    q = {(qx + i, qy + j) for i in range(w) for j in range(hh)}
                    if not q <= cd or q & frozen:
                        continue
                    rest = cd - q
                    if len(rest) < MIN_CELLS or not connected(rest) or has_hole(rest):
                        continue
                    if fam == "bathroom":
                        contact = _run_on_line(q, P.cells[h])
                    else:
                        contact = _run_on_line(q, rest)
                        if not any(P.fside.get(c) for c in q):
                            continue
                    if contact < need:
                        continue
                    _s1, f1 = P.room_score(types[d], rest)
                    if any(l not in f0 or m > f0[l] + 1e-9 for l, m in f1.items()):
                        continue                          # the donor keeps its own minimum (and every line it passed)
                    cx, cc, _pn = corners(rest)
                    fac = sum(P.fside.get(c, 0) for c in q)
                    key = (cx + cc, fac if fam == "bathroom" else -fac, -contact, len(q), qx, qy)
                    if best is None or key < best[0]:
                        best = (key, q, rest)
        if best is not None:
            _k, q, rest = best
            out = [dict(r, cells=set(r["cells"])) for r in rooms]
            out[d]["cells"] = set(rest)
            out.append({"code": CODE_OF[fam], "family": fam, "cells": set(q)})
            return out, P.fam[d]
    return None
