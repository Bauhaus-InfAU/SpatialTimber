"""The plan's model M2 (docs/open_walls.md section 1; decisions AP41, AP43, AP44; package P0, handover H115).

Every unit cell side of the 0.625 m grid inside the apartment has one state: `none` (inside one room), `wall` (between two
rooms, or inside one room: a free-standing wall), `open` (a room line: between two rooms, no wall, no door) or `door`
(between two rooms; the entrance on the outline). Outline sides are walls except the entrance. Rooms are derived: a room
is a region of cells connected across sides of state none.

The stored form is drawing format 2 (open_walls.md 1.3): today's `grid`, `legend` and `doors`, plus two lists that hold
what differs from the plain reading "a wall wherever two rooms meet, nothing inside a room": `open`, one entry
`{"rooms": [a, b], "at": [x, y]}` per room-line side, and `walls`, one entry `{"room": a, "at": [x, y]}` per side of a
free-standing wall. A plan without either list is format 1 and is written exactly as today (and hashed `dz1`); a plan
with them is hashed `dz2` (`hashes`).

One model module per language: this file and `studio-next/src/next/plan2.ts`, kept equal by the shared cases of
`studio-next/tests/fixtures/plan2/cases.json` (written by `tests/unit/plan2_fixture.py`). Nothing else calls the model
yet (packages P1a, P2, P3 and the editor's N2 will). It imports nothing of stc; the hash reads the vendored
`archive_lib` only when called.

Coordinates as protocol 3.1: `grid` top row first, cell (x, y) covers x..x+1, y..y+1 in grid units, y up from the
outline's bottom row. A side is `("v", X, y)` (on x = X from y to y + 1, between cells (X - 1, y) and (X, y)) or
`("h", Y, x)` (on y = Y from x to x + 1, between cells (x, Y - 1) and (x, Y)); its midpoint `at` is the notation of the
doors. Orders used everywhere (so both languages give the same lists): sides by (kind "h" before "v", line, position);
cells in grid order (top row first, then left to right).
"""
from __future__ import annotations

import json
import math
from collections import Counter

G = 0.625
TYPES9 = ("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor")
OPEN_KITCHEN = "Open kitchen"
HOSTS = ("Living room", "Studio")            # the rooms an Open kitchen opens onto (the builder's `classify`)
LIFT = "lift@1"
MNEMONIC = {"Living room": "l", "Studio": "s", "Bedroom": "b", "Children": "c", "Kitchen": "k", "Open kitchen": "o", "Bathroom": "t",
            "WC": "w", "Corridor": "h"}
CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
ENTRANCE = "entrance"
OUT = "#"
FURNITURE_FORMAT = "stc-plan-furniture@1"
MAX_PIECES = 200
DOOR_DETAILS = {"hinge": ("low", "high"), "opens": ("room", "from")}
# the panel: every wall a timber panel of this thickness centred on its grid line (decisions AP47 to AP49; studio-next/
# WALLS.md 2.1). One number of the tools (`stc.floorplan.tools.PANEL_M` is this one), recorded as `panel_m` with every
# value measured in the clear room and handed to the page in the drawing; the page's `PANEL_M` is checked equal to it by
# the shared cases. A panel of 0 gives the values on the wall centre lines.
PANEL_M = 0.15
WALLED = ("wall", "door")


# ── numbers and sides ──

def _number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _num(v):
    """A coordinate as the page's JSON writes it: a whole number as an int."""
    v = float(v)
    return int(v) if v.is_integer() else v


def side_at(at):
    """The side whose midpoint is `at`, or None for a point that is no cell side (exact halves, as `edits.side_cells`)."""
    try:
        ax, ay = float(at[0]), float(at[1])
    except (TypeError, ValueError, IndexError, KeyError):
        return None
    if not (math.isfinite(ax) and math.isfinite(ay)):
        return None
    if ax.is_integer() and not ay.is_integer() and (ay - 0.5).is_integer():
        return ("v", int(ax), int(ay - 0.5))
    if ay.is_integer() and not ax.is_integer() and (ax - 0.5).is_integer():
        return ("h", int(ay), int(ax - 0.5))
    return None


def at_of(s) -> list:
    kind, line, pos = s
    return [line, pos + 0.5] if kind == "v" else [pos + 0.5, line]


def cells_of(s):
    """The two cells beside a side: (left, right) of a vertical side, (below, above) of a horizontal one."""
    kind, line, pos = s
    return ((line - 1, pos), (line, pos)) if kind == "v" else ((pos, line - 1), (pos, line))


def side_key(s) -> str:
    return f"{s[0]}:{s[1]}:{s[2]}"


def key_side(k):
    kind, line, pos = k.split(":")
    return (kind, int(line), int(pos))


def _as_side(s):
    return key_side(s) if isinstance(s, str) else tuple(s)


def sides_between(p, q) -> list:
    """The unit sides along a straight grid line from grid point p to grid point q."""
    (x0, y0), (x1, y1) = p, q
    if x0 == x1:
        return [("v", int(x0), y) for y in range(int(min(y0, y1)), int(max(y0, y1)))]
    if y0 == y1:
        return [("h", int(y0), x) for x in range(int(min(x0, x1)), int(max(x0, x1)))]
    raise ValueError("a straight piece runs along the grid")


def _is_entrance(d) -> bool:
    return d.get("from") in (ENTRANCE, "?" + ENTRANCE)


# ── the model ──

class Model:
    """A plan read into side states: the room map (`grid`, `legend`, as stored), the door entries as stored, `open` (the
    room-line sides) and `walls` (every interior side of state wall: between two rooms, or inside one room). `plan` is
    the plan it was read from (its other keys are kept on writing)."""

    __slots__ = ("plan", "grid", "legend", "doors", "open", "walls", "H", "W")

    def __init__(self, plan, grid, legend, doors, open_, walls):
        self.plan = plan
        self.grid = list(grid)
        self.legend = dict(legend)
        self.doors = [dict(d) for d in doors]
        self.open = set(open_)
        self.walls = set(walls)
        self.H = len(self.grid)
        self.W = max((len(r) for r in self.grid), default=0)

    def copy(self) -> "Model":
        return Model(self.plan, self.grid, self.legend, self.doors, self.open, self.walls)

    def at(self, c) -> str:
        """The character of cell c: a room's letter ('.' a cell of no room), '#' outside the outline or off the grid."""
        x, y = c
        r = self.H - 1 - y
        if 0 <= r < self.H and 0 <= x < len(self.grid[r]):
            return self.grid[r][x]
        return OUT

    def inside(self, c) -> bool:
        return self.at(c) != OUT

    def cells(self) -> list:
        """Every cell of the apartment in grid order."""
        return [(x, self.H - 1 - r) for r, row in enumerate(self.grid) for x, ch in enumerate(row) if ch != OUT]

    def sides(self) -> list:
        """Every side with at least one cell of the apartment beside it, in side order."""
        out = []
        for Y in range(self.H + 1):
            for x in range(self.W):
                s = ("h", Y, x)
                a, b = cells_of(s)
                if self.inside(a) or self.inside(b):
                    out.append(s)
        for X in range(self.W + 1):
            for y in range(self.H):
                s = ("v", X, y)
                a, b = cells_of(s)
                if self.inside(a) or self.inside(b):
                    out.append(s)
        return out

    def door_sides(self) -> set:
        return {s for s in (side_at(d.get("at")) for d in self.doors) if s is not None}


def read(plan) -> Model:
    """A plan (format 1 or 2, as stored, not lifted) read into side states. Lenient: it holds what the plan says where
    it can; `malformed` names what a plan may not say. Raises ValueError only on the form problems of protocol 4."""
    probs = form_problems(plan)
    if probs:
        raise ValueError("; ".join(probs))
    m = Model(plan, [str(r) for r in plan["grid"]], plan["legend"], plan.get("doors") or [], (), ())
    ds = m.door_sides()
    op = {s for s in (side_at(e["at"]) for e in plan.get("open") or []) if s is not None}
    fw = {s for s in (side_at(e["at"]) for e in plan.get("walls") or []) if s is not None}
    walls = set(fw)
    for s in m.sides():
        a, b = cells_of(s)
        la, lb = m.at(a), m.at(b)
        if la != OUT and lb != OUT and la != lb and s not in ds and s not in op:
            walls.add(s)
    m.open = op
    m.walls = walls
    return m


def state(m: Model, s, door_sides=None) -> str:
    """The state of side s: none, wall, open or door; `outside` for a side with no cell of the apartment beside it.
    Where a malformed plan lists a side twice the door wins, then the room line, then the wall."""
    a, b = cells_of(s)
    la, lb = m.at(a), m.at(b)
    if la == OUT and lb == OUT:
        return "outside"
    if s in (m.door_sides() if door_sides is None else door_sides):
        return "door"
    if la == OUT or lb == OUT:
        return "wall"
    if s in m.open:
        return "open"
    if s in m.walls:
        return "wall"
    return "none"


def boundary(m: Model) -> list:
    """The state of every side of the apartment: [{side, at, state, rooms}] in side order, `rooms` the two cells'
    characters ('#' outside)."""
    ds = m.door_sides()
    out = []
    for s in m.sides():
        a, b = cells_of(s)
        out.append({"side": side_key(s), "at": at_of(s), "state": state(m, s, ds), "rooms": [m.at(a), m.at(b)]})
    return out


def write(m: Model) -> dict:
    """The model in its stored form: the plan's keys in their order, `grid`, `legend` and `doors` from the model, `open`
    and `walls` only when not empty (at their place in the plan, else after `doors`), each sorted by `at` (x, then y). A
    room line is written only between two different rooms and a free wall only inside one room (the canonical form; a
    side the form cannot hold is not written)."""
    open_ = []
    for s in sorted(m.open, key=lambda s: at_of(s)):
        a, b = cells_of(s)
        la, lb = m.at(a), m.at(b)
        if la != OUT and lb != OUT and la != lb:
            open_.append({"rooms": sorted([la, lb]), "at": [_num(v) for v in at_of(s)]})
    walls = []
    for s in sorted(m.walls, key=lambda s: at_of(s)):
        a, b = cells_of(s)
        la, lb = m.at(a), m.at(b)
        if la != OUT and la == lb:
            walls.append({"room": la, "at": [_num(v) for v in at_of(s)]})
    src = m.plan if isinstance(m.plan, dict) else {}
    mine = {"grid": list(m.grid), "legend": dict(m.legend), "doors": [dict(d) for d in m.doors], "open": open_, "walls": walls}
    keys = [k for k in src if k not in ("open", "walls") or mine[k]]
    for k in ("grid", "legend"):
        if k not in keys:
            keys.append(k)
    if "doors" not in keys and m.doors:
        keys.append("doors")

    def put(k, after):
        if mine[k] and k not in keys:
            keys.insert(keys.index(after) + 1 if after in keys else len(keys), k)

    put("open", "doors")
    put("walls", "open" if "open" in keys else "doors")
    return {k: (mine[k] if k in mine else src[k]) for k in keys}


def is_format2(plan) -> bool:
    return isinstance(plan, dict) and bool(plan.get("open") or plan.get("walls"))


# ── derived rooms and pieces ──

def _grid_index(m: Model, c) -> tuple:
    return (m.H - 1 - c[1], c[0])


def regions(m: Model) -> list:
    """The cells connected across sides of state none, each region in grid order, the regions in the order of their
    first cell."""
    ds = m.door_sides()
    seen = set()
    out = []
    for c in m.cells():
        if c in seen:
            continue
        seen.add(c)
        reg, stack = [], [c]
        while stack:
            q = stack.pop()
            reg.append(q)
            x, y = q
            for n, s in (((x + 1, y), ("v", x + 1, y)), ((x - 1, y), ("v", x, y)), ((x, y + 1), ("h", y + 1, x)), ((x, y - 1), ("h", y, x))):
                if n in seen or not m.inside(n) or state(m, s, ds) != "none":
                    continue
                seen.add(n)
                stack.append(n)
        out.append(sorted(reg, key=lambda c: _grid_index(m, c)))
    return out


def rooms(m: Model) -> list:
    """The derived rooms: one entry per region, {room (its letter; None where a region holds several, before
    `settle`), letters, type, cells (the number), first (its first cell in grid order)}. A letter in two regions is a room
    in two parts (app check S1 2)."""
    out = []
    for reg in regions(m):
        letters = sorted({m.at(c) for c in reg})
        room = letters[0] if len(letters) == 1 else None
        out.append({"room": room, "letters": letters, "type": m.legend.get(room) if room is not None else None, "cells": len(reg),
                    "first": list(reg[0])})
    return out


def _gk(g) -> str:
    """A group as one string, as the page's `JSON.stringify` writes it (the order of ties)."""
    return json.dumps(g, separators=(",", ":"), ensure_ascii=False)


def _runs(items) -> list:
    """items: [(group, side)] -> maximal straight runs of consecutive sides of one group: [(group, kind, line, lo, hi,
    sides)] (hi exclusive), sorted by (kind, line, lo, group)."""
    by = {}
    for g, s in items:
        by.setdefault((_gk(g), s[0], s[1]), (g, set()))[1].add(s[2])
    out = []
    for (gk, kind, line), (g, ps) in by.items():
        ps = sorted(ps)
        lo = prev = ps[0]
        for p in ps[1:] + [None]:
            if p is not None and p == prev + 1:
                prev = p
                continue
            out.append((g, kind, line, lo, prev + 1, [(kind, line, t) for t in range(lo, prev + 1)], gk))
            if p is not None:
                lo = prev = p
    out.sort(key=lambda r: (r[1], r[2], r[3], r[6]))
    return [r[:6] for r in out]


def _ends(kind, line, lo, hi):
    return ([line, lo], [line, hi]) if kind == "v" else ([lo, line], [hi, line])


def door_pieces(m: Model) -> list:
    """The doors: maximal straight runs of consecutive door sides with the same entry room and `from` between the same
    two cells' rooms, in the order of their first entry: {room, from, rooms (the two sides' characters, sorted; '#'
    outside), entrance, a, b, sides, entries (indices into `doors`)}. Entries not on a cell side are `point_doors`."""
    items = []
    idx = {}
    for i, d in enumerate(m.doors):
        s = side_at(d.get("at"))
        if s is None:
            continue
        a, b = cells_of(s)
        frm = ENTRANCE if _is_entrance(d) else d.get("from")
        g = [d.get("room"), frm, sorted([m.at(a), m.at(b)])]
        items.append((g, s))
        idx.setdefault((_gk(g), s), []).append(i)
    out = []
    for g, kind, line, lo, hi, ss in _runs(items):
        entries = sorted(i for s in ss for i in idx[(_gk(g), s)])
        a, b = _ends(kind, line, lo, hi)
        out.append({"room": g[0], "from": g[1], "rooms": g[2], "entrance": g[1] == ENTRANCE, "a": a, "b": b, "sides": hi - lo,
                    "entries": entries})
    out.sort(key=lambda p: p["entries"][0])
    return out


def point_doors(m: Model) -> list:
    """Indices of the door entries that lie on no cell side (legacy point doors of older plans, open_walls.md 1.4)."""
    return [i for i, d in enumerate(m.doors) if side_at(d.get("at")) is None]


def _state_runs(m: Model, want) -> list:
    ds = m.door_sides()
    items = []
    for s in m.sides():
        st = state(m, s, ds)
        if st in ("none", "outside"):
            continue
        a, b = cells_of(s)
        la, lb = m.at(a), m.at(b)
        if st == "wall":
            kind = "outline" if OUT in (la, lb) else ("free" if la == lb else "wall")
        else:
            kind = st
        g = want(kind, sorted([la, lb]))
        if g is not None:
            items.append((g, s))
    return _runs(items)


def segments(m: Model) -> list:
    """Every side of state wall, open or door joined into maximal straight runs of one kind between the same two rooms:
    {kind (outline, wall, free, open, door), rooms (sorted characters, '#' outside), a, b, sides}. The kind of a side
    is its state, a wall split by where it stands."""
    out = []
    for g, kind, line, lo, hi, _ss in _state_runs(m, lambda k, pair: [k, pair]):
        a, b = _ends(kind, line, lo, hi)
        out.append({"kind": g[0], "rooms": g[1], "a": a, "b": b, "sides": hi - lo})
    return out


def openings(m: Model) -> list:
    """The openings: maximal straight runs of room-line sides between the same two rooms, with the wall left beside each
    end (`wall_before`, `wall_after`: the sides of the wall run between the same two rooms continuing its line there, 0
    where none): {rooms, a, b, sides, wall_before, wall_after}."""
    segs = segments(m)
    axis = lambda sg: "v" if sg["a"][0] == sg["b"][0] else "h"     # noqa: E731
    ends, starts = {}, {}
    for sg in segs:
        if sg["kind"] == "wall":
            ends[(_gk(sg["rooms"]), axis(sg), tuple(sg["b"]))] = sg["sides"]
            starts[(_gk(sg["rooms"]), axis(sg), tuple(sg["a"]))] = sg["sides"]
    out = []
    for sg in segs:
        if sg["kind"] != "open":
            continue
        k = (_gk(sg["rooms"]), axis(sg))
        out.append({"rooms": sg["rooms"], "a": sg["a"], "b": sg["b"], "sides": sg["sides"],
                    "wall_before": ends.get(k + (tuple(sg["a"]),), 0), "wall_after": starts.get(k + (tuple(sg["b"]),), 0)})
    return out


def free_walls(m: Model) -> list:
    """The free-standing walls: maximal straight runs of wall sides inside one room: {room, a, b, sides}."""
    return [{"room": sg["rooms"][0], "a": sg["a"], "b": sg["b"], "sides": sg["sides"]} for sg in segments(m) if sg["kind"] == "free"]


def lines(m: Model) -> dict:
    """What a drawing draws, in grid units: `walls` every wall or door side (the outline, walls between rooms, free
    walls; a door is drawn over its wall) and `open` every room-line side, each joined into maximal straight runs:
    [[a, b], ...]."""
    out = {}
    for name, keep in (("walls", ("outline", "wall", "free", "door")), ("open", ("open",))):
        runs = _state_runs(m, lambda k, pair, keep=keep: "x" if k in keep else None)
        out[name] = [list(_ends(kind, line, lo, hi)) for _g, kind, line, lo, hi, _ss in runs]
    return out


# ── the lift of older plans (open_walls.md 1.4) ──

def lift(plan) -> dict:
    """`lift@1`: an older plan read into M2. Every `Open kitchen` becomes a `Kitchen`, and every side between it and a
    Living room or Studio becomes a room line, along the whole shared boundary, as the builder leaves those sides out
    (`build_buildings.classify`); a side holding a door stays a door. Doors, other rooms and every other key stay as
    stored. A plan without an Open kitchen is returned as it is (the same object)."""
    legend = plan.get("legend") or {}
    oks = {c for c, t in legend.items() if t == OPEN_KITCHEN}
    if not oks:
        return plan
    hosts = {c for c, t in legend.items() if t in HOSTS}
    m = read(plan)
    ds = m.door_sides()
    for s in m.sides():
        a, b = cells_of(s)
        la, lb = m.at(a), m.at(b)
        if s in ds or OUT in (la, lb):
            continue
        if (la in oks and lb in hosts) or (lb in oks and la in hosts):
            m.open.add(s)
            m.walls.discard(s)
    m.legend = {c: ("Kitchen" if c in oks else t) for c, t in m.legend.items()}
    return write(m)


# ── the readable plan (open_walls.md 2.1, rule `parse` 2) ──

def form_problems(plan) -> list:
    """The form of protocol 4 (`stc.floorplan.tools.plan_problems`, word for word) and of the two lists of format 2."""
    if not isinstance(plan, dict):
        return ["the plan is not a JSON object"]
    if plan.get("form") == "polygons_m" or ("rooms" in plan and "grid" not in plan):
        return ["the plan is in the polygon form (room polygons in metres); no tool reads it yet, so draw the plan in grid cells"]
    out = []
    if not isinstance(plan.get("grid"), list) or not all(isinstance(r, str) for r in plan.get("grid") or [None]):
        out.append("the plan needs `grid` (a list of strings)")
    if not isinstance(plan.get("legend"), dict):
        out.append("the plan needs `legend` (an object)")
    if not isinstance(plan.get("doors", []), list):
        out.append("`doors` must be a list")
    else:
        for k, d in enumerate(plan.get("doors") or []):
            at = d.get("at") if isinstance(d, dict) else None
            if not (isinstance(d, dict) and isinstance(d.get("room"), str) and isinstance(d.get("from"), str)
                    and isinstance(at, list) and len(at) == 2 and all(_number(v) for v in at)):
                out.append(f"doors[{k}] must be {{\"room\": <char>, \"from\": <char or \"entrance\">, \"at\": [x, y]}}, got {json.dumps(d)[:80]}")
    if not isinstance(plan.get("open", []), list):
        out.append("`open` must be a list")
    else:
        for k, e in enumerate(plan.get("open") or []):
            at = e.get("at") if isinstance(e, dict) else None
            rs = e.get("rooms") if isinstance(e, dict) else None
            if not (isinstance(rs, list) and len(rs) == 2 and all(isinstance(r, str) for r in rs)
                    and isinstance(at, list) and len(at) == 2 and all(_number(v) for v in at)):
                out.append(f"open[{k}] must be {{\"rooms\": [<char>, <char>], \"at\": [x, y]}}, got {json.dumps(e)[:80]}")
    if not isinstance(plan.get("walls", []), list):
        out.append("`walls` must be a list")
    else:
        for k, e in enumerate(plan.get("walls") or []):
            at = e.get("at") if isinstance(e, dict) else None
            if not (isinstance(e, dict) and isinstance(e.get("room"), str) and isinstance(at, list) and len(at) == 2
                    and all(_number(v) for v in at)):
                out.append(f"walls[{k}] must be {{\"room\": <char>, \"at\": [x, y]}}, got {json.dumps(e)[:80]}")
    return out


def _finite(v) -> bool:
    return _number(v) and math.isfinite(v)


def _piece_problem(pc):
    lines_ = pc.get("lines") if isinstance(pc, dict) else None
    if not isinstance(lines_, list) or not lines_:
        return "has no lines"
    for ln in lines_:
        pts = ln.get("points") if isinstance(ln, dict) else None
        if not isinstance(pts, list) or len(pts) < 2:
            return "has a line of fewer than two points"
        if not all(isinstance(q, (list, tuple)) and len(q) == 2 and all(_finite(v) for v in q) for q in pts):
            return "has a point that is not two numbers"
    return None


def furniture_problems(fu, legend: dict) -> list:
    """`edits.furniture_problems`, word for word."""
    if fu is None:
        return []
    if not isinstance(fu, dict) or fu.get("format") != FURNITURE_FORMAT:
        return [f"the furniture is not in the form {FURNITURE_FORMAT}"]
    rms = fu.get("rooms")
    if not isinstance(rms, dict):
        return ["the furniture has no rooms (an object by room character)"]
    probs, n = [], 0
    for ch, pcs in rms.items():
        if ch not in legend:
            probs.append(f"the furniture names the room {ch!r}, which the legend lacks")
        elif not isinstance(pcs, list):
            probs.append(f"the furniture of room {ch!r} is not a list of pieces")
        else:
            n += len(pcs)
            for k, pc in enumerate(pcs):
                why = _piece_problem(pc)
                if why:
                    probs.append(f"piece {k + 1} of the furniture of room {ch!r} {why}")
    if n > MAX_PIECES:
        probs.append(f"the furniture has {n} pieces, more than {MAX_PIECES}")
    return probs


def door_detail_problems(d: dict, k: int) -> list:
    """`edits.door_detail_problems`, word for word."""
    out = []
    h, o = d.get("hinge"), d.get("opens")
    if h is not None and not (isinstance(h, str) and h in DOOR_DETAILS["hinge"]):
        out.append(f'door {k + 1} has the hinge {h!r}: "low" or "high"')
    if o is not None and not (isinstance(o, str) and o in DOOR_DETAILS["opens"]):
        out.append(f'door {k + 1} opens to {o!r}: "room" or "from"')
    return out


def _where(m: Model, s):
    """('outside' | 'outline' | 'one' | 'two', la, lb) of side s; 'unknown' where a cell beside it is of no room of the
    legend (a cell problem `malformed` names already)."""
    a, b = cells_of(s)
    la, lb = m.at(a), m.at(b)
    if any(ch != OUT and ch not in m.legend for ch in (la, lb)):
        return "unknown", la, lb
    if la == OUT and lb == OUT:
        return "outside", la, lb
    if la == OUT or lb == OUT:
        return "outline", la, lb
    return ("one" if la == lb else "two"), la, lb


def malformed(rows, plan, zones=()) -> list:
    """Why `plan` is not a readable plan of the apartment whose outline rows are `rows` (top row first, '#' outside),
    with the zone types `zones` (their titles) allowed as room types; [] when it is one (open_walls.md 2.1, the first app
    check). For a plan without `open` and `walls` the words are those of the server's `edits.malformed` (with
    `tools.plan_problems` first) and the page's `planProblems`, plus where a door lies: a door joins two different rooms,
    and nothing lies on the outline but the entrance. Format 2 adds: every room line between the two different rooms it
    names, every free wall inside the one room it names, no side listed in two states."""
    probs = form_problems(plan)
    if probs:
        return probs
    rows = list(rows or [])
    grid, legend = plan["grid"], plan["legend"]
    zone_names = {str(z).casefold() for z in zones}
    for ch, t in legend.items():
        if not isinstance(ch, str) or len(ch) != 1 or ch in "#. ":
            probs.append(f"the legend key {ch!r} is not one character for a room")
        elif not isinstance(t, str) or (t not in TYPES9 and t.casefold() not in zone_names):
            probs.append(f"the room {ch!r} has the unknown type {t!r}")
    if len(grid) != len(rows) or any(len(g) != len(r) for g, r in zip(grid, rows)):
        probs.append(f"the grid is not the outline's size ({len(rows)} rows of {len(rows[0]) if rows else 0} cells)")
        return probs
    changed, unknown, empty = 0, set(), 0
    for g, r in zip(grid, rows):
        for gc, rc in zip(g, r):
            if (rc == "#") != (gc == "#"):
                changed += 1
            elif gc == ".":
                empty += 1
            elif gc != "#" and gc not in legend:
                unknown.add(gc)
    if changed:
        probs.append(f"{changed} cell(s) changed against the outline (a # added or removed)")
    if empty:
        probs.append(f"{empty} cell(s) of the apartment belong to no room")
    if unknown:
        probs.append(f"unknown character(s) {', '.join(sorted(unknown))} in the grid (not in the legend)")
    present = {c for g in grid for c in g if c not in "#."}
    if not present:
        probs.append("the plan has no room")
    cells_ok = not (changed or empty or unknown or not present)    # where a piece lies is judged on a sound room map
    m = Model(plan, grid, legend, plan.get("doors") or [], (), ())
    listed = {}                                   # side -> the first entry naming it ("door 3", "open 1", "free wall 2")
    twice = []
    for k, d in enumerate(plan.get("doors") or []):
        s = side_at(d["at"])
        if d["room"] not in legend or (d["from"] != "entrance" and d["from"] not in legend):
            probs.append(f"door {k + 1} names a room the legend lacks")
        elif s is None:
            probs.append(f"door {k + 1} is not on a cell side ({d['at']})")
        elif cells_ok:
            where, la, lb = _where(m, s)
            if where == "outside":
                probs.append(f"door {k + 1} lies outside the apartment")
            elif where == "outline" and d["from"] != "entrance":
                probs.append(f"door {k + 1} lies on the apartment's outline, where only the entrance may be")
            elif where == "one":
                probs.append(f"door {k + 1} lies inside room {la!r}: a door joins two rooms")
        if s is not None:
            if s in listed and not listed[s].startswith("door"):
                twice.append((s, listed[s], f"door {k + 1}"))
            listed.setdefault(s, f"door {k + 1}")
        probs.extend(door_detail_problems(d, k))
    for k, e in enumerate(plan.get("open") or []):
        s = side_at(e["at"])
        r0, r1 = e["rooms"]
        if r0 not in legend or r1 not in legend:
            probs.append(f"open {k + 1} names a room the legend lacks")
        elif s is None:
            probs.append(f"open {k + 1} is not on a cell side ({e['at']})")
        elif cells_ok:
            where, la, lb = _where(m, s)
            if where in ("outside", "outline"):
                probs.append(f"open {k + 1} lies on the apartment's outline: a room line lies between two rooms")
            elif where == "one":
                probs.append(f"open {k + 1} lies inside room {la!r}: a room line lies between two rooms")
            elif where == "two" and sorted([r0, r1]) != sorted([la, lb]):
                probs.append(f"open {k + 1} names the rooms {r0!r} and {r1!r}, but its side lies between {la!r} and {lb!r}")
        if s is not None:
            if s in listed:
                twice.append((s, listed[s], f"open {k + 1}"))
            listed.setdefault(s, f"open {k + 1}")
    for k, e in enumerate(plan.get("walls") or []):
        s = side_at(e["at"])
        r = e["room"]
        if r not in legend:
            probs.append(f"free wall {k + 1} names a room the legend lacks")
        elif s is None:
            probs.append(f"free wall {k + 1} is not on a cell side ({e['at']})")
        elif cells_ok:
            where, la, lb = _where(m, s)
            if where in ("outside", "outline"):
                probs.append(f"free wall {k + 1} lies on the apartment's outline: a free-standing wall stands inside one room")
            elif where == "two":
                probs.append(f"free wall {k + 1} lies between the rooms {la!r} and {lb!r}: a free-standing wall stands inside one room")
            elif where == "one" and r != la:
                probs.append(f"free wall {k + 1} names the room {r!r}, but its side lies inside {la!r}")
        if s is not None:
            if s in listed:
                twice.append((s, listed[s], f"free wall {k + 1}"))
            listed.setdefault(s, f"free wall {k + 1}")
    for s, first, second in twice:
        probs.append(f"the side at {[_num(v) for v in at_of(s)]} is listed twice: {first} and {second}")
    probs.extend(furniture_problems(plan.get("furniture"), legend))
    return probs


# ── rooms recognised as walls close and open (studio-next/EDITOR2.md 2.4) ──

def free_char(used, type_: str) -> str:
    """The first free character for a new room of `type_`: its usual letter when free, else the first free one
    (`cells.ts` `freeChar`)."""
    m = MNEMONIC.get(type_) or (type_[:1].lower() if isinstance(type_, str) else "")
    if m and m not in used and m in CHARS:
        return m
    return next((c for c in CHARS if c not in used), "?")


def identity(grid, legend, regs, swept=()) -> dict:
    """The identity rule of EDITOR2.md 2.4, shared by both languages. `grid` and `legend` are the room map before the
    step, `regs` the regions after it (lists of cells), `swept` the cells the step swept (a moved wall's band).

    Each region votes by the rooms of its cells before the step, counting only cells not swept (all its cells when every
    one was swept); its best room is the one with the most votes, ties to the room listed first in the legend. Regions
    claim their best room in the order: most votes for it, then most cells, then first cell in grid order. The first
    claimant keeps the room (its letter and type); every later claimant becomes a new room of the same type with the
    first free letter (`free_char`). A room whose cells now lie in a region kept by another room has joined that room;
    a room with no vote left is gone.

    Returns {cells: {cell: letter}, legend (kept rooms in their order, then the new ones), created [[new, from]],
    joined [[lost, into]], gone [letters]}."""
    H = len(grid)
    old = {}
    for r, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch != OUT:
                old[(x, H - 1 - r)] = ch
    order = list(legend)
    rank = lambda ch: (order.index(ch), "") if ch in legend else (len(order), ch)   # noqa: E731
    swept = {tuple(c) for c in swept}
    info = []
    for i, reg in enumerate(regs):
        reg = [tuple(c) for c in reg]
        votes = Counter(old.get(c, OUT) for c in reg if c not in swept) or Counter(old.get(c, OUT) for c in reg)
        best = min(votes, key=lambda ch: (-votes[ch], rank(ch)))
        info.append((i, reg, votes, best))
    info.sort(key=lambda t: (-t[2][t[3]], -len(t[1]), t[0]))
    used = set(legend) | set(old.values())
    taken, created, final = {}, [], {}
    leg = dict(legend)
    for i, reg, votes, best in info:
        if best not in taken:
            taken[best] = i
            final[i] = best
        else:
            t = legend.get(best, "?")
            ch = free_char(used, t)
            used.add(ch)
            leg[ch] = t
            created.append([ch, best])
            final[i] = ch
    cells = {}
    for i, reg, _votes, _best in info:
        for c in reg:
            cells[c] = final[i]
    present = set(final.values())
    joined, seen = [], set()
    for i, reg, votes, best in info:
        for ch in sorted(votes, key=lambda ch: (-votes[ch], rank(ch))):
            if ch not in present and ch not in seen and ch != OUT:
                seen.add(ch)
                joined.append([ch, final[i]])
    had = []
    for ch in old.values():
        if ch not in had:
            had.append(ch)
    gone = sorted((ch for ch in had if ch not in present and ch not in seen), key=rank)
    new_legend = {ch: t for ch, t in leg.items() if ch in present and ch in legend}
    for ch, _frm in created:
        new_legend[ch] = leg[ch]
    return {"cells": cells, "legend": new_legend, "created": created, "joined": joined, "gone": gone}


def with_states(m: Model, changes: dict) -> Model:
    """A copy of the model with sides set to a state: {"wall" | "open" | "none": [sides or side keys]}. A side set to any
    state loses its door entries; a door is added by adding entries to `doors`. Sides on the outline cannot change."""
    q = m.copy()
    for st, ss in changes.items():
        if st not in ("wall", "open", "none"):
            raise ValueError(f"a side is set to wall, open or none, not {st!r}")
        for s in ss:
            s = _as_side(s)
            a, b = cells_of(s)
            if not (q.inside(a) and q.inside(b)):
                raise ValueError(f"the side {side_key(s)} lies on the outline or outside the apartment")
            q.walls.discard(s)
            q.open.discard(s)
            q.doors = [d for d in q.doors if side_at(d.get("at")) != s]
            if st == "wall":
                q.walls.add(s)
            elif st == "open":
                q.open.add(s)
    return q


def settle(m: Model, swept=()) -> tuple:
    """The rooms recognised after sides changed (EDITOR2.md 2.2 and 2.4): the regions of the changed states, each kept
    or named by `identity`; then a room line inside one room goes, a door inside one room goes, and every other door
    re-reads its rooms from the cells (its `room` the side of the room it entered before). Walls stay: what is left of a
    wall between two joined rooms stands as a free-standing wall. Returns (model, notes): notes {created, joined, gone,
    doors_dropped (indices into the doors before), open_dropped (side keys)}."""
    regs = regions(m)
    idt = identity(m.grid, m.legend, regs, swept)
    rows = []
    for r, row in enumerate(m.grid):
        y = m.H - 1 - r
        rows.append("".join(ch if ch == OUT else idt["cells"].get((x, y), ch) for x, ch in enumerate(row)))
    q = Model(m.plan, rows, idt["legend"], [], m.open, m.walls)
    open_dropped = []
    for s in sorted(m.open):
        a, b = cells_of(s)
        if q.inside(a) and q.inside(b) and q.at(a) == q.at(b):
            q.open.discard(s)
            open_dropped.append(side_key(s))
    doors, dropped = [], []
    for i, d in enumerate(m.doors):
        s = side_at(d.get("at"))
        if s is None:
            doors.append(dict(d))
            continue
        a, b = cells_of(s)
        la, lb = q.at(a), q.at(b)
        if _is_entrance(d):
            inside = la if la != OUT else lb
            doors.append(dict(d, room=inside) if inside != OUT else dict(d))
            continue
        if la == lb:
            dropped.append(i)
            continue
        if OUT in (la, lb):
            doors.append(dict(d))
            continue
        a_was_room = m.at(a) == d.get("room")
        doors.append(dict(d, room=la if a_was_room else lb, **{"from": lb if a_was_room else la}))
    q.doors = doors
    return q, {"created": idt["created"], "joined": idt["joined"], "gone": idt["gone"], "doors_dropped": dropped,
               "open_dropped": open_dropped}


# ── the clear room: the room inside the walls (decision AP49; studio-next/WALLS_FURNITURE.md 4.2) ──

def side_ends(s) -> tuple:
    """The two grid points a side runs between, the lower first."""
    kind, line, pos = s
    return ((line, pos), (line, pos + 1)) if kind == "v" else ((pos, line), (pos + 1, line))


def joints(m: Model, door_sides=None) -> set:
    """The grid points where two or more walled sides meet (state wall or door: the outline, the walls and doors between
    rooms, free-standing walls): one panel fills the joint's square there (WALLS.md 2.2). A wall alone at a grid point (a
    free end, a wall ending at an opening) ends square on it."""
    ds = m.door_sides() if door_sides is None else door_sides
    n = Counter()
    for s in m.sides():
        if state(m, s, ds) in WALLED:
            for q in side_ends(s):
                n[q] += 1
    return {q for q, k in n.items() if k >= 2}


def half_grids(panel_m) -> float:
    """Half a panel in grid units (0.075 m: 0.12); a panel must be thinner than the grid."""
    h = float(panel_m) / 2 / G
    if not (math.isfinite(h) and 0 <= h < 0.5):
        raise ValueError(f"a panel of {panel_m} m does not fit the {G} m grid")
    return h


def clear_parts(m: Model, ch: str, panel_m=PANEL_M, door_sides=None, joint_points=None) -> dict:
    """The clear room of room `ch` (every cell of that letter) on a grid of three parts per cell, the band of half a panel
    at each side and the inside (one part per cell for a panel of 0): {n (parts per cell), h (half a panel in grid
    units), parts: [[a, b]] the parts inside, part (a, b) of cell (a // n, b // n), top row first, then left to right}.
    A part lies inside unless a band or a joint covers it: the band of half a panel on the room's side of each walled
    side of its cell (a wall or a door to another room, the outline with the entrance, a free-standing wall inside the
    room), as long as the side; the joint's square at a grid point where two or more walled sides meet (`joints`). An
    open side (a room line) takes nothing."""
    h = half_grids(panel_m)
    ds = m.door_sides() if door_sides is None else door_sides
    jn = joints(m, ds) if joint_points is None else joint_points
    n = 3 if h > 0 else 1
    parts = []
    for (x, y) in m.cells():
        if m.at((x, y)) != ch:
            continue
        if n == 1:
            parts.append((x, y))
            continue
        lf = state(m, ("v", x, y), ds) in WALLED
        rt = state(m, ("v", x + 1, y), ds) in WALLED
        bt = state(m, ("h", y, x), ds) in WALLED
        tp = state(m, ("h", y + 1, x), ds) in WALLED
        cut = {(0, 0): lf or bt or (x, y) in jn, (1, 0): bt, (2, 0): rt or bt or (x + 1, y) in jn,
               (0, 1): lf, (1, 1): False, (2, 1): rt,
               (0, 2): lf or tp or (x, y + 1) in jn, (1, 2): tp, (2, 2): rt or tp or (x + 1, y + 1) in jn}
        for (i, j), out in cut.items():
            if not out:
                parts.append((3 * x + i, 3 * y + j))
    parts.sort(key=lambda p: (-p[1], p[0]))
    return {"n": n, "h": h, "parts": parts}


def part_line(k: int, n: int, h: float) -> float:
    """The coordinate (grid units) of line `k` of the parts' grid: k itself for one part per cell, else the cell's line,
    its band's inner edge (+ h) or the next band's (+ 1 - h)."""
    if n == 1:
        return float(k)
    c, t = divmod(k, 3)
    return c + (0.0, h, 1 - h)[t]


def part_size(k: int, n: int, h: float) -> float:
    """The width (grid units) of part column or row `k`."""
    return 1.0 if n == 1 else (1 - 2 * h if k % 3 == 1 else h)


def trace(parts) -> list:
    """The boundary loops of a set of grid squares given in order (outer loops counter-clockwise, holes clockwise, corners
    only), as `stc.serve.studio.designs._room_loops` traces them, each loop starting at the first point it reaches in
    the squares' order."""
    has = set(map(tuple, parts))
    nxt: dict = {}

    def add(a, b):
        nxt.setdefault(a, []).append(b)
    for (x, y) in parts:
        if (x, y - 1) not in has:
            add((x, y), (x + 1, y))
        if (x + 1, y) not in has:
            add((x + 1, y), (x + 1, y + 1))
        if (x, y + 1) not in has:
            add((x + 1, y + 1), (x, y + 1))
        if (x - 1, y) not in has:
            add((x, y + 1), (x, y))
    loops = []
    while nxt:
        start = next(iter(nxt))
        loop, cur = [start], start
        while True:
            outs = nxt[cur]
            q = outs.pop()
            if not outs:
                del nxt[cur]
            if q == start:
                break
            loop.append(q)
            cur = q
        k = len(loop)
        loops.append([p for i, p in enumerate(loop)
                      if not ((loop[i - 1][0] == p[0] == loop[(i + 1) % k][0]) or (loop[i - 1][1] == p[1] == loop[(i + 1) % k][1]))])
    return loops


def _r6(v: float) -> float:
    return round(v, 6) + 0.0


def clear_room(m: Model, ch: str, panel_m=PANEL_M, door_sides=None, joint_points=None) -> dict:
    """The clear room of room `ch`: {room, panel_m, area_m2 (its floor inside the walls, rounded to 6 decimals: a clear
    area is a whole multiple of 0.000625 m² for this grid and a panel in whole 2.5 cm), loops (its outline in grid units,
    [[x, y]], outer loops counter-clockwise, holes clockwise, corners only, rounded to 6 decimals), bbox ([x0, y0, x1,
    y1] grid units)}; the page's `clearRoom` gives the same."""
    cp = clear_parts(m, ch, panel_m, door_sides, joint_points)
    n, h, parts = cp["n"], cp["h"], cp["parts"]
    tot = 0.0
    for a, b in parts:
        tot += part_size(a, n, h) * part_size(b, n, h)
    loops = [[[_r6(part_line(a, n, h)), _r6(part_line(b, n, h))] for a, b in lp] for lp in trace(parts)]
    pts = [q for lp in loops for q in lp]
    bbox = [min(q[0] for q in pts), min(q[1] for q in pts), max(q[0] for q in pts), max(q[1] for q in pts)] if pts else None
    return {"room": ch, "panel_m": panel_m, "area_m2": _r6(tot * G * G), "loops": loops, "bbox": bbox}


def clear_rooms(m: Model, panel_m=PANEL_M) -> list:
    """The clear room of every room with cells, in letter order (`clear_room`)."""
    ds = m.door_sides()
    jn = joints(m, ds)
    return [clear_room(m, ch, panel_m, ds, jn) for ch in sorted({m.at(c) for c in m.cells()} - {"."})]


# ── mirror images and the drawing hash (open_walls.md 1.3, 1.5 and section 6) ──

SYM = {"id": (1, 1), "mx": (-1, 1), "my": (1, -1), "mxy": (-1, -1)}


def mirror(plan, sym: str, W: int, H: int) -> dict:
    """The plan mirrored by `sym` inside a W x H frame: `grid` and `doors` as the vendored `transform_layout` mirrors
    them, and `open` and `walls` alike (the vendored function passes them through unchanged)."""
    fx, fy = SYM[sym]

    def at(p):
        x, y = p
        return [W - x if fx < 0 else x, H - y if fy < 0 else y]

    grid = list(plan["grid"])
    if fx < 0:
        grid = [row[::-1] for row in grid]
    if fy < 0:
        grid = grid[::-1]
    out = dict(plan)
    out["grid"] = grid
    out["doors"] = [dict(d, at=at(d["at"])) for d in plan.get("doors") or []]
    for k in ("open", "walls"):
        if k in plan:
            out[k] = [dict(e, at=at(e["at"])) for e in plan[k] or []]
    return out


def _label_map(grid, legend, label_chars) -> dict:
    """`archive_lib.relabel`'s letter map: rooms in order of first appearance, legend letters without cells after them."""
    order = []
    for row in grid:
        for ch in row:
            if ch != OUT and ch not in order:
                order.append(ch)
    for ch in sorted(legend, key=lambda c: (legend[c], c)):
        if ch not in order:
            order.append(ch)
    return {ch: (label_chars[k] if k < len(label_chars) else f"?{k}") for k, ch in enumerate(order)}


def hashes(plan, key: str, doors_known: bool = True) -> dict:
    """The drawing hash of a plan given in the canonical frame of the outline key `key` (the archive's frame).

    Format 1 (no `open`, no `walls`): `archive_lib.canonical` unchanged, so `dz1` and `layout_hash` are today's.
    Format 2: `dz2` = sha256 of "dz2|" + key + "|" + the canonical serialisation: archive_lib's frame, symmetries,
    relabelling and serialisation, with `open` and `walls` mirrored and relabelled as the doors are (each `open` entry's
    rooms sorted), each list sorted by (rooms or room, at); among the outline's symmetries the smallest (cell
    serialisation, serialisation with doors, serialisation of the two lists) is stored. `layout_hash` keeps its
    definition (cells only), so a plan and its open variant share it.

    Returns {hash, hash_version, layout_hash, layout (the stored form), sym_from_stored, malformed}."""
    from .core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    base = {"grid": plan["grid"], "legend": plan["legend"], "doors": plan.get("doors") or []}
    c1 = A.canonical(base, key, doors_known)
    if not is_format2(plan):
        return {"hash": c1["hash"], "hash_version": "dz1", "layout_hash": c1["layout_hash"], "layout": c1["layout"],
                "sym_from_stored": c1["sym_from_stored"], "malformed": c1["malformed"]}
    if not doors_known:
        raise ValueError("a plan with open sides or free walls has its doors known")
    W, H, _cells = A.key_raster(key)
    syms = c1["syms"]
    best = None
    for s in syms:
        L = plan if s == "id" else mirror(plan, s, W, H)
        L = dict(L, doors=L.get("doors") or [])
        norm = A.relabel({"grid": L["grid"], "legend": L["legend"], "doors": L["doors"]}, True)
        mp = _label_map(L["grid"], L["legend"], A.LABEL_CHARS)
        lab = lambda ch: mp.get(ch, "?" + str(ch))    # noqa: E731
        op = sorted(({"rooms": sorted([lab(e["rooms"][0]), lab(e["rooms"][1])]), "at": [A._num(v) for v in e["at"]]}
                     for e in L.get("open") or []), key=lambda e: (e["rooms"], e["at"]))
        wl = sorted(({"room": lab(e["room"]), "at": [A._num(v) for v in e["at"]]} for e in L.get("walls") or []),
                    key=lambda e: (e["room"], e["at"]))
        lists = {"open": op, "walls": wl}
        stored = dict(norm, **lists)
        cand = (A.ser(A.relabel({"grid": L["grid"], "legend": L["legend"]}, False)), A.ser(norm), A.ser(lists), s, stored)
        if best is None or cand[:3] < best[:3]:
            best = cand
    return {"hash": A.sha256_text(f"dz2|{key}|{A.ser(best[4])}"), "hash_version": "dz2", "layout_hash": c1["layout_hash"],
            "layout": best[4], "sym_from_stored": best[3], "malformed": c1["malformed"]}


def outline_rows(key: str) -> list:
    """The outline rows of an archive outline key (top row first, '#' outside, '.' inside), for `malformed`."""
    from .core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    W, H, cells = A.key_raster(key)
    return ["".join("." if (x, H - 1 - r) in cells else OUT for x in range(W)) for r in range(H)]
