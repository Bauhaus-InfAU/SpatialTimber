"""Windows on the facade (T018; decisions AP31 to AP33, AP61; `WINDOWS.md` sections 1 and 7,
step W1; `EXTEND.md` sections 2.11 and 4.1; H153).

A window is an opening in the building's facade: on one floor, on one straight facade stretch of the building's outline,
from one module (0.625 m, a cell side) to the length of that stretch, its ends on the 0.625 m grid, with an optional sill
and head (null: the settings `windows.sill_m` and `windows.head_m`). Windows belong to the building version (AP33): every
subdivision of B1 shows the windows of B1; each floor has its own (AP61, WINDOWS.md open point 1).

Where a window may go (WINDOWS.md 1): a facade side of the building's outline, the same on every floor: a side of a grid
cell inside the building's contour whose neighbour lies outside it, unless the cell lies in a core (a core's side to the
outside is no facade). Never a core, a party wall between apartments, a hall wall inside the building or the old house
(no floor of the canvas). A cell is inside a ring when its centre is (even-odd rule); the page computes the same
(`apps/studio/web/src/studio/windows.ts`), and one golden file holds both equal (`apps/studio/web/tests/fixtures/windows/cases.json`,
written by `tests/integration/studio_fakes/windows_fixture.py`).

The grid: grid index k is the world coordinate k * 0.625 m of the canvas (origin 0, the building's shapes as drawn in step
1). A cell (i, j) spans [i, i + 1] x [j, j + 1] grid steps. A window's `side` is the way its facade faces out: "S" toward
smaller y, "N" toward larger y, "W" toward smaller x, "E" toward larger x (the convention of `studio/daylight.ts`); `line`
the grid index of its line (y for S and N, x for W and E); `from` < `to` the grid indices of its ends along the line.

    <project>/windows/B<n>.json   this module only, written atomically:
        {format: stc-studio-windows@1, building: "B<n>", next: <the next free window number>,
         windows: [{id: "W<n>", floor (1-based, as in F1), side, line, from, to, sill_m, head_m,
                   by: "architect" | {card: "O<n>"} (the architect's Apply on a card, W4) | "auto" (the automatic placement, H164),
                   at, placed?: {wall, span, room} (the placement's memory of it), apartment? (on that apartment's
                   loggia's wall, AP67, AP68)}],
         history: [{at, by, op: "add" | "move" | "set" | "remove", id, floor}]   (the last 200 steps),
         auto?: the automatic placement's state (`window_auto.py`: off, deleted, sig, sub, next_run, runs)}

A window on a loggia's wall (H164, AP67, AP68) lies on the sides between a cell of a loggia of the plans shown and a warm
cell inside the building (`loggia_sides`), facing the loggia; it is checked against them when the route has them
(`_loggias_for_ops`), shows only while its apartment's plan has the loggia there (`active`) and overlaps only windows of
the same loggia.

A version without the file has no windows; reading writes nothing. A version before W1 ignores the folder; going back
deletes nothing (EXTEND.md 2.11).

Routes (part `windows`):
- `windows {folder, building | subdivision}`: the version's windows (`building` names it; else the version of
  `subdivision`; else the current subdivision's), its floors and whether it takes windows (`fixed`);
- `windows_edit {folder, building | subdivision, ops}`: the steps in order, all or none, saved at once; each step `add
  {floor, side, line, from, to, sill_m?, head_m?, id?}` (an `id` that is free is kept: the page's undo of a removal),
  `move {id, from, to}` (along its own line: a window does not jump to another wall; widening and narrowing too), `set
  {id, sill_m?, head_m?}` (the heights, from the chat) or `remove {id}`. Refused in words: off the facade ("windows go on
  the facade only"), over another window, a version not fixed yet (its facade may still change). Answers as `windows`
  with `done` (the ids the steps touched).

W4 (H158): the windows an agent suggests come on a card of this part (the desk verb `card windows`, or a job with the
option `place`); `validate_card`, `card_content`, `card_picture` and `card_action` below hand it to `window_cards.py`, and
only the architect's click on Apply places them (route `card_act`), one step all or none, `by: {card: "O<n>"}`. `write_view`
(`view/windows.md`) and `events_since` ("The architect placed 6 windows on floor 2 of B1") are there too.
"""
from __future__ import annotations

import hashlib
import math
import pickle
import re
import threading
from collections import OrderedDict
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

from . import architect as AR
from . import formats as FM
from . import project as PJ

FORMAT = "stc-studio-windows@1"
PREFIX = "/api/studio/"
G = 0.625
SIDES = ("N", "S", "E", "W")
OPS = ("add", "move", "set", "remove", "switch", "deleted")        # the steps `windows_edit` takes
ID_RE = re.compile(r"^W[1-9][0-9]{0,5}$")
MAX_HISTORY = 200
MAX_OPS = 200
MAX_SILL_M = 3.0
MAX_HEAD_M = 4.0
LOCK = threading.RLock()

# the neighbour of a cell across each side and where that side lies: (di, dj), and the side's (line, pos) from (i, j)
_ACROSS = {"S": ((0, -1), lambda i, j: (j, i)), "N": ((0, 1), lambda i, j: (j + 1, i)),
           "W": ((-1, 0), lambda i, j: (i, j)), "E": ((1, 0), lambda i, j: (i + 1, j))}


class WindowError(ValueError):
    pass


# ---------------------------------------------------------------------------------------------- the facade --

def _rings(building: dict, kind: str) -> list[list[tuple[float, float]]]:
    out = []
    for s in (building or {}).get("shapes") or []:
        if not isinstance(s, dict) or s.get("kind") != kind:
            continue
        pts = [(float(q["x"]), float(q["y"])) for q in s.get("points") or [] if isinstance(q, dict)]
        if len(pts) >= 3:
            out.append(pts)
    return out


def _in_ring(x: float, y: float, ring) -> bool:
    """Even-odd ray cast (the page's `inRing` in studio/windows.ts is the same)."""
    inside = False
    n = len(ring)
    for k in range(n):
        x1, y1 = ring[k]
        x2, y2 = ring[(k + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def _in_any(x: float, y: float, rings) -> bool:
    return any(_in_ring(x, y, r) for r in rings)


def facade_sides(building: dict) -> set[tuple[str, int, int]]:
    """The facade's cell sides of the building (the same on every floor): `(side, line, pos)`."""
    contours = _rings(building, "contour")
    cores = _rings(building, "core")
    pts = [p for r in contours for p in r]
    if not pts:
        return set()
    i0 = int(_floor(min(p[0] for p in pts) / G)) - 1
    i1 = int(_ceil(max(p[0] for p in pts) / G)) + 1
    j0 = int(_floor(min(p[1] for p in pts) / G)) - 1
    j1 = int(_ceil(max(p[1] for p in pts) / G)) + 1
    inside = {}
    for i in range(i0, i1 + 1):
        for j in range(j0, j1 + 1):
            cx, cy = (i + 0.5) * G, (j + 0.5) * G
            if _in_any(cx, cy, contours):
                inside[(i, j)] = _in_any(cx, cy, cores)
    out = set()
    for (i, j), core in inside.items():
        if core:
            continue
        for side, ((di, dj), where) in _ACROSS.items():
            if (i + di, j + dj) not in inside:
                line, pos = where(i, j)
                out.add((side, line, pos))
    return out


def _floor(v: float) -> float:
    return math.floor(v + 1e-9)


def _ceil(v: float) -> float:
    return math.ceil(v - 1e-9)


def stretches(building: dict) -> list[dict]:
    """The straight facade stretches of the building: per side and line the runs of consecutive facade sides, `{side,
    line, from, to}`, ordered by side (N, S, E, W), line and start."""
    by: dict = {}
    for side, line, pos in facade_sides(building):
        by.setdefault((side, line), []).append(pos)
    out = []
    for (side, line), ps in by.items():
        ps.sort()
        a = ps[0]
        for k in range(1, len(ps) + 1):
            if k == len(ps) or ps[k] != ps[k - 1] + 1:
                out.append({"side": side, "line": line, "from": a, "to": ps[k - 1] + 1})
                if k < len(ps):
                    a = ps[k]
    out.sort(key=lambda s: (SIDES.index(s["side"]), s["line"], s["from"]))
    return out


def core_sides(building: dict) -> set[tuple[str, int, int]]:
    """The sides of the building's outline that lie on a core (no facade: a window there is refused with that name)."""
    contours = _rings(building, "contour")
    cores = _rings(building, "core")
    pts = [p for r in contours for p in r]
    if not pts or not cores:
        return set()
    out = set()
    i0, i1 = int(_floor(min(p[0] for p in pts) / G)) - 1, int(_ceil(max(p[0] for p in pts) / G)) + 1
    j0, j1 = int(_floor(min(p[1] for p in pts) / G)) - 1, int(_ceil(max(p[1] for p in pts) / G)) + 1
    for i in range(i0, i1 + 1):
        for j in range(j0, j1 + 1):
            cx, cy = (i + 0.5) * G, (j + 0.5) * G
            if not (_in_any(cx, cy, contours) and _in_any(cx, cy, cores)):
                continue
            for side, ((di, dj), where) in _ACROSS.items():
                nx, ny = (i + di + 0.5) * G, (j + dj + 0.5) * G
                if not _in_any(nx, ny, contours):
                    out.add((side, *where(i, j)))
    return out


# ------------------------------------------------------------------------------------------------ the checks --

def _m(k: int) -> str:
    """Metres of a grid index, with two decimals or three where the grid gives a half centimetre (1.875)."""
    s = f"{k * G:.3f}"
    return s[:-1] if s.endswith("0") else s


def _where(w: dict) -> str:
    """Where a window lies, in words (the building has no compass: its sides are named by their line)."""
    a, b = ("y", "x") if w["side"] in ("N", "S") else ("x", "y")
    if w.get("apartment"):
        return f"floor {w['floor']}, the wall at {a} {_m(w['line'])} m from {b} {_m(w['from'])} to {_m(w['to'])} m"
    return f"floor {w['floor']}, the facade at {a} {_m(w['line'])} m from {b} {_m(w['from'])} to {_m(w['to'])} m"


def _int(v, what: str) -> int:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not float(v).is_integer():
        raise WindowError(f"{what} must be a whole number of grid steps (0.625 m)")
    return int(v)


def _height(v, what: str, top: float):
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
        raise WindowError(f"{what} must be a number of metres or null (the setting)")
    v = round(float(v), 4)
    if v < 0 or v > top:
        raise WindowError(f"{what} must lie between 0 and {top:g} m")
    return v


def check(w: dict, facade: set, cores: set, floors: int, others: list[dict], loggias: dict | None = None) -> None:
    """A window `w` in place on a building with these facade and core sides and floors, among the other windows of the
    version: refused in words when it is not. A window on a loggia's wall (`apartment`, AP67, AP68) lies on the sides of
    that apartment's loggia in `loggias` ({floor: {(side, line, pos): {apartment, kind}}}, `loggia_sides` of the plans
    shown; None: not checked), never across its door; it overlaps only windows of the same loggia's apartment."""
    if w["side"] not in SIDES:
        raise WindowError(f"side must be one of {', '.join(SIDES)} (the way the facade faces out)")
    if not 1 <= w["floor"] <= max(1, floors):
        raise WindowError(f"floor must be 1 to {floors} (the floors of the building)")
    if w["to"] <= w["from"]:
        raise WindowError("a window is at least one module (0.625 m) wide: `to` must be past `from`")
    apt = w.get("apartment")
    if apt is None:
        off = [k for k in range(w["from"], w["to"]) if (w["side"], w["line"], k) not in facade]
        if off:
            on_core = any((w["side"], w["line"], k) in cores for k in off)
            raise WindowError(f"windows go on the facade only: {_where(w)} " + ("runs onto a core" if on_core else
                              "is not all on one straight facade stretch of the building's outline"))
    elif loggias is not None:
        ls = loggias.get(w["floor"]) or {}
        mods = [ls.get((w["side"], w["line"], k)) for k in range(w["from"], w["to"])]
        if any(m is None or m.get("apartment") != apt for m in mods):
            raise WindowError(f"a window on a loggia's wall goes on a wall of the loggia of {apt} in the plan shown: "
                              f"{_where(w)} is not all on one")
        if any(m.get("kind") == "door" for m in mods):
            raise WindowError(f"{_where(w)} runs across the door to the loggia of {apt}")
    if w.get("sill_m") is not None and w.get("head_m") is not None and w["sill_m"] >= w["head_m"]:
        raise WindowError(f"the sill ({w['sill_m']:g} m) must lie below the head ({w['head_m']:g} m)")
    for o in others:
        if o["id"] != w["id"] and o["floor"] == w["floor"] and o["side"] == w["side"] and o["line"] == w["line"]                 and o.get("apartment") == apt and o["from"] < w["to"] and w["from"] < o["to"]:
            raise WindowError(f"{_where(w)} overlaps window {o['id']}")


# ------------------------------------------------------------------------------- the walls of a loggia (AP67, AP68) --

OUTDOOR = ("Loggia",)
_OPP = {"S": "N", "N": "S", "W": "E", "E": "W"}
_STEP = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}


def _axis_key(side: str, line: int, pos: int) -> tuple:
    return ("h" if side in ("N", "S") else "v", line, pos)


def door_keys(drawing: dict) -> set:
    """The grid sides a placed drawing's doors lie on, as `(axis, line, pos)` (`h`: a side along x on y = line)."""
    out = set()
    for d in (drawing or {}).get("doors") or []:
        try:
            (ax, ay), (bx, by) = d["a"], d["b"]
        except (KeyError, TypeError, ValueError):
            continue
        if abs(ay - by) < 1e-6:
            line, lo, hi = round(ay / G), round(min(ax, bx) / G), round(max(ax, bx) / G)
            out |= {("h", line, k) for k in range(lo, hi)}
        elif abs(ax - bx) < 1e-6:
            line, lo, hi = round(ax / G), round(min(ay, by) / G), round(max(ay, by) / G)
            out |= {("v", line, k) for k in range(lo, hi)}
    return out


def loggia_sides(plans: dict, contour) -> dict:
    """The walls of the loggias of one floor (AP67, AP68): `{(side, line, pos): {apartment, kind, room, other}}` for every
    grid side between a cell of a loggia of the plans shown (`plans`: {apartment: placed drawing}) and a warm cell inside
    the building's outline (`contour`, rings in world metres): `side` the way it faces the loggia (its outside, as a
    facade side faces out; the page's walls draw it so, H161); `kind` `back` (a room of the loggia's own apartment:
    `room` its name), `side` (another apartment, a core or the hall: `other` the apartment or None) or `door` (a door of
    the plan lies on it). A side to another loggia (a divider) or to the outside (the railing) is none."""
    from . import window_flags as WF
    owner: dict = {}
    for apt, d in plans.items():
        for r in (d or {}).get("rooms") or []:
            if isinstance(r, dict):
                for c in WF.cells_of(r.get("rings")):
                    owner[c] = (apt, r)
    out: dict = {}
    for apt, d in sorted(plans.items()):
        doors = door_keys(d)
        for r in (d or {}).get("rooms") or []:
            if not isinstance(r, dict) or r.get("type") not in OUTDOOR:
                continue
            mine = WF.cells_of(r.get("rings"))
            for (i, j) in sorted(mine):
                for s, (di, dj) in _STEP.items():
                    n = (i + di, j + dj)
                    if n in mine or not WF.in_rings((n[0] + 0.5) * G, (n[1] + 0.5) * G, contour):
                        continue
                    o = owner.get(n)
                    if o and o[1].get("type") in OUTDOOR:
                        continue
                    wside = _OPP[s]
                    line, pos = _ACROSS[wside][1](*n)
                    own = bool(o) and o[0] == apt
                    kind = "door" if _axis_key(wside, line, pos) in doors else "back" if own else "side"
                    out[(wside, line, pos)] = {"apartment": apt, "kind": kind, "room": o[1].get("name") if own else None,
                                               "other": o[0] if o and not own else None}
    return out


def active(w: dict, loggias: dict | None) -> bool:
    """Whether a window shows on the plans shown: a facade window always; one on a loggia's wall while that apartment's
    plan has the loggia's wall under its every module (a door over it included: it is cut back at the next run)."""
    apt = w.get("apartment")
    if apt is None:
        return True
    ls = (loggias or {}).get(w["floor"]) or {}
    return all((ls.get((w["side"], w["line"], k)) or {}).get("apartment") == apt for k in range(w["from"], w["to"]))


# ---------------------------------------------------------------------------------------------- the storage --

def _file(p, vid: str) -> Path:
    return Path(p) / "windows" / f"{vid}.json"


def _empty(vid: str) -> dict:
    return {"format": FORMAT, "building": vid, "next": 1, "windows": [], "history": []}


def load(p, vid: str) -> dict:
    with LOCK:
        doc = PJ.read_json(_file(p, vid))
    if not isinstance(doc, dict) or not FM.same(doc.get("format"), FORMAT):
        return _empty(vid)
    doc.setdefault("windows", [])
    doc.setdefault("history", [])
    runs = (doc.get("auto") or {}).get("runs") if isinstance(doc.get("auto"), dict) else None
    for x in (*doc["windows"], *doc["history"], *(runs or [])):     # a file of before 2026-12-20 names the architect by another word
        if isinstance(x, dict) and "by" in x:
            x["by"] = AR.read(x["by"])
    doc.setdefault("next", 1 + max([int(w["id"][1:]) for w in doc["windows"] if ID_RE.match(str(w.get("id")))] or [0]))
    return doc


def _version(p, body: dict) -> tuple[str, dict]:
    """The building version a route is about and the project document: `building`, else the version of `subdivision`,
    else the current one."""
    doc = PJ.load(p)
    vid = body.get("building")
    if vid is None and body.get("subdivision"):
        ref = next((s for s in doc.get("subdivisions") or [] if s.get("id") == body["subdivision"]), None)
        if ref is None:
            raise WindowError(f"the project has no subdivision {body['subdivision']!r}")
        vid = PJ.version_of(ref)
    if vid is None:
        vid = PJ.current_version(doc)
    PJ._version(doc, vid)   # a bad or unknown version is refused there
    return vid, doc


def _building(doc: dict, vid: str) -> dict:
    return next(v for v in PJ.versions(doc) if v["id"] == vid).get("building") or {}


def _floors(building: dict) -> int:
    try:
        return max(1, int(((building or {}).get("program") or {}).get("floors") or 1))
    except (TypeError, ValueError):
        return 1


def view(p, vid: str, doc: dict | None = None) -> dict:
    doc = doc or PJ.load(p)
    wd = load(p, vid)
    b = _building(doc, vid)
    out = {"building": vid, "fixed": PJ.fixed(doc, vid), "floors": _floors(b), "windows": wd["windows"], "next": wd["next"],
           "steps": len(wd["history"])}
    if isinstance(wd.get("auto"), dict):
        # the automatic placement's state (AP66, `window_auto.py`): the floors switched off and the last runs
        au = wd["auto"]
        out["auto"] = {"off": list(au.get("off") or []), "runs": list(au.get("runs") or [])[-RUNS_SHOWN:]}
    return out


RUNS_SHOWN = 10


def _bool(v, what: str) -> bool:
    if not isinstance(v, bool):
        raise WindowError(f"{what} must be true or false")
    return v


def _pair(v, what: str) -> list[int]:
    if not isinstance(v, (list, tuple)) or len(v) != 2:
        raise WindowError(f"{what} must be two grid positions")
    a, b = _int(v[0], what), _int(v[1], what)
    if b <= a:
        raise WindowError(f"{what} must run from a lower to a higher grid position")
    return [a, b]


def _placed(v) -> dict | None:
    """The automatic placement's memory of a window it placed (AP66): the room's wall it lies on and where it put it."""
    if v is None:
        return None
    if not isinstance(v, dict):
        raise WindowError("placed must be {wall, span, room}")
    room = v.get("room")
    if room is not None and (not isinstance(room, str) or len(room) > 80):
        raise WindowError("placed.room must be a room's name")
    return {"wall": _pair(v.get("wall"), "placed.wall"), "span": _pair(v.get("span"), "placed.span"), "room": room}


def _apartment(v):
    if v is None:
        return None
    if not isinstance(v, str) or not PJ.APT_RE.match(v):
        raise WindowError("apartment must be an apartment's id (a window on its loggia's wall)")
    return v


def deletion_of(w: dict) -> dict:
    """What is kept of an automatically placed window the architect deleted (AP66): its floor, wall and where it was put."""
    pl = w.get("placed") or {}
    return {"floor": w["floor"], "side": w["side"], "line": w["line"], "apartment": w.get("apartment"),
            "wall": list(pl.get("wall") or []), "span": list(pl.get("span") or [])}


def apply_ops(building: dict, wd: dict, ops, at: str, by: str = AR.ARCHITECT, loggias: dict | None = None) -> dict:
    """The steps `ops` on the windows `wd` ({windows, next, auto}) of a building, all or none: `{windows, next, done,
    history, auto}` (the new list ordered by floor, side, line and start; the ids each step touched; the history's new
    entries; the automatic placement's state, `window_auto.py`), else a `WindowError` with the words of the first refused
    step. Nothing is written (`edit` saves the answer).

    The automatic placement (AP66, AP67, AP68): a window `by: "auto"` is automatic; `placed` is the script's memory of
    where it put it (kept when the architect takes the window over). `add` takes `auto` (true: automatic), `placed` and
    `apartment` (a window on that apartment's loggia's wall, checked against `loggias`); an `add` with `placed` forgets
    the deletion of that window. `move` and the heights of `set` make an automatic window the architect's (the caller's `by`);
    `set {auto}` makes it automatic again (true) or their (false). `remove` of a window the script placed remembers it as
    deleted, so the next run leaves it out, unless the step says `auto: true` (the placement's own removal, or the undo
    of its add). Two steps without a window: `switch {floor, on}` (the placement on a floor) and `deleted {floor, side,
    line, apartment, wall, span, on}` (remember or forget a deletion: the undo of a run)."""
    if not isinstance(ops, list) or not ops:
        raise WindowError("ops must be a list of steps (add, move, set, remove)")
    if len(ops) > MAX_OPS:
        raise WindowError(f"at most {MAX_OPS} steps at once")
    facade, cores, floors = facade_sides(building), core_sides(building), _floors(building)
    wins = [dict(w) for w in wd.get("windows") or []]
    nxt = int(wd.get("next") or 1)
    au = dict(wd.get("auto") or {})
    off = sorted(set(int(x) for x in au.get("off") or []))
    dels = [dict(x) for x in au.get("deleted") or []]
    hist = []
    done = []
    for k, op in enumerate(ops):
        if not isinstance(op, dict) or op.get("op") not in OPS:
            raise WindowError(f"step {k + 1}: op must be add, move, set or remove")
        kind = op["op"]
        if kind == "switch":
            fl = _int(op.get("floor"), "floor")
            if not 1 <= fl <= max(1, floors):
                raise WindowError(f"step {k + 1}: floor must be 1 to {floors} (the floors of the building)")
            on = _bool(op.get("on"), "on")
            off = sorted((set(off) - {fl}) if on else (set(off) | {fl}))
            continue
        if kind == "deleted":
            rec = {"floor": _int(op.get("floor"), "floor"), "side": op.get("side"), "line": _int(op.get("line"), "line"),
                   "apartment": _apartment(op.get("apartment")), "wall": _pair(op.get("wall"), "wall"),
                   "span": _pair(op.get("span"), "span")}
            if rec["side"] not in SIDES:
                raise WindowError(f"step {k + 1}: side must be one of {', '.join(SIDES)}")
            dels = [x for x in dels if x != rec]
            if _bool(op.get("on"), "on"):
                dels.append(rec)
            continue
        if kind == "add":
            wid = op.get("id")
            if wid is not None:
                if not isinstance(wid, str) or not ID_RE.match(wid):
                    raise WindowError(f"step {k + 1}: a window's id is W and a number")
                if any(w["id"] == wid for w in wins):
                    raise WindowError(f"step {k + 1}: window {wid} exists already")
                nxt = max(nxt, int(wid[1:]) + 1)
            else:
                wid = f"W{nxt}"
                nxt += 1
            automatic = op.get("auto") is not None and _bool(op.get("auto"), "auto")
            w = {"id": wid, "floor": _int(op.get("floor"), "floor"), "side": op.get("side"),
                 "line": _int(op.get("line"), "line"), "from": _int(op.get("from"), "from"), "to": _int(op.get("to"), "to"),
                 "sill_m": _height(op.get("sill_m"), "sill_m", MAX_SILL_M), "head_m": _height(op.get("head_m"), "head_m", MAX_HEAD_M),
                 "by": "auto" if automatic else by, "at": at}
            apt = _apartment(op.get("apartment"))
            if apt is not None:
                w["apartment"] = apt
            pl = _placed(op.get("placed"))
            if pl is not None:
                w["placed"] = pl
            check(w, facade, cores, floors, wins, loggias)
            wins.append(w)
            if pl is not None:
                dels = [x for x in dels if x != deletion_of(w)]
        else:
            wid = op.get("id")
            w = next((x for x in wins if x["id"] == wid), None)
            if w is None:
                raise WindowError(f"step {k + 1}: there is no window {wid}" if isinstance(wid, str) else
                                  f"step {k + 1}: a step on a window names its id")
            if kind == "remove":
                own = op.get("auto") is not None and _bool(op.get("auto"), "auto")
                wins = [x for x in wins if x["id"] != wid]
                if not own and w.get("placed") and by != "auto":
                    rec = deletion_of(w)
                    if rec not in dels:
                        dels.append(rec)
            else:
                n = dict(w, at=at)
                mine = by != "auto" and n.get("by") == "auto"
                if kind == "move":
                    n["from"] = _int(op.get("from"), "from")
                    n["to"] = _int(op.get("to"), "to")
                    if mine:
                        n["by"] = by
                else:
                    for key, top in (("sill_m", MAX_SILL_M), ("head_m", MAX_HEAD_M)):
                        if key in op:
                            n[key] = _height(op[key], key, top)
                            if mine:
                                n["by"] = by
                    if "auto" in op:
                        n["by"] = "auto" if _bool(op["auto"], "auto") else (by if by != "auto" else AR.ARCHITECT)
                check(n, facade, cores, floors, wins, loggias)
                wins = [n if x["id"] == wid else x for x in wins]
                w = n
        hist.append({"at": at, "by": by, "op": kind, "id": wid, "floor": w["floor"]})
        done.append(wid)
    wins.sort(key=lambda w: (w["floor"], SIDES.index(w["side"]), w["line"], w["from"], w.get("apartment") or ""))
    au["off"], au["deleted"] = off, dels
    return {"windows": wins, "next": nxt, "done": done, "history": hist, "auto": au}


def edit(p, vid: str, ops, by: str = AR.ARCHITECT, loggias: dict | None = None, extra=None) -> dict:
    """Apply the steps `ops` to version `vid`'s windows, all or none, and save them (see the module's text). `extra(au)`
    gives keys to merge into the placement's state after the steps (`window_auto.py`: a run's record, the signatures)."""
    with LOCK:
        doc = PJ.load(p)
        PJ._version(doc, vid)
        if not PJ.fixed(doc, vid):
            raise WindowError(f"building {vid} is not fixed yet: windows are drawn once a subdivision is chosen on it")
        wd = load(p, vid)
        r = apply_ops(_building(doc, vid), wd, ops, PJ.now(), by, loggias)
        out = {"format": FORMAT, "building": vid, "next": r["next"], "windows": r["windows"],
               "history": (wd["history"] + r["history"])[-MAX_HISTORY:]}
        au = dict(r["auto"], **(extra(r["auto"]) if extra else {}))
        if "auto" in wd or au.get("off") or au.get("deleted") or extra:
            out["auto"] = au
        PJ.write_json(_file(p, vid), out)
    return dict(view(p, vid, doc), done=r["done"])


# ------------------------------------------------------------------------------------------------- the flags --

def _heights() -> tuple[float, float]:
    """The settings `windows.sill_m` and `windows.head_m` (their defaults when the settings cannot be read)."""
    try:
        from . import settings as ST
        v = ST.values()
        return float(v.get("windows.sill_m", 0.9)), float(v.get("windows.head_m", 2.25))
    except Exception:   # noqa: BLE001  (the flags are information: the defaults then)
        return 0.9, 2.25


def floor_input(p, sid: str, floor: int, plans: dict | None = None, doc: dict | None = None) -> dict | None:
    """The flags' input of floor `floor` (from 1) of subdivision `sid` (`window_flags.flags`): its version's windows on
    that floor, the settings' heights, the apartments' outlines as chosen (world metres) with the plans in `plans`
    ({apartment: placed drawing}), the gable bays of the version's building and its outline (`contour`: where a room's
    outside walls are, AP65). None when the version has no window there."""
    from . import window_flags as WF
    doc = doc or PJ.load(p)
    ref = next((s for s in doc.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)
    if ref is None:
        return None
    vid = PJ.version_of(ref)
    wins = [w for w in load(p, vid)["windows"] if w.get("floor") == floor]
    if not wins:
        return None
    sub = PJ.subdivision(p, sid)
    ids = {(a.get("floor"), a.get("unitId")): a.get("id") for a in sub.get("apartments") or [] if isinstance(a, dict)}
    fl = next((f for f in sub.get("floors") or [] if isinstance(f, dict) and f.get("floor") == floor - 1), None)
    apts = []
    for u in (fl or {}).get("units") or []:
        aid = ids.get((floor - 1, u.get("id")))
        if not aid:
            continue
        rings = [[[float(q["x"]), float(q["y"])] for q in r] for r in u.get("rings") or []]
        apts.append({"id": aid, "rings": rings, "plan": (plans or {}).get(aid)})
    b = _building(doc, vid)
    try:
        gables = WF.gable_bays(b)
    except Exception:   # noqa: BLE001  (no bracing named then)
        gables = []
    sill, head = _heights()
    return {"windows": [dict({k: w.get(k) for k in ("id", "side", "line", "from", "to", "sill_m", "head_m")},
                             **({"apartment": w["apartment"]} if w.get("apartment") else {})) for w in wins],
            "sill": sill, "head": head, "apartments": apts, "gables": gables,
            "contour": [[list(q) for q in r] for r in _rings(b, "contour")],
            "cores": [[list(q) for q in r] for r in _rings(b, "core")],
            "supports": [list(f) for f in WF.facade_supports(b)]}


def plan_flags(p, pid: str) -> list[dict]:
    """The hook `plan_flags` (EXTEND.md 3.4; WINDOWS.md 2, step W2): the windows' flags about plan `pid` (a design
    `J7/F2-03/A` or an apartment's draft `S2/F2-03/draft`) on the windows of its subdivision's building version, its
    floor's: the clashes red, the information grey, each in plain words ("the wall between Bedroom and Living room ends
    in W4"). Nothing when the version has no window on that floor or the plan cannot be placed. Never part of the check."""
    from . import designs as DS
    from . import seams as SM
    pl = SM.plan_of(p, pid)
    if not pl or not pl.get("subdivision") or not pl.get("apartment") or not isinstance(pl.get("layout"), dict):
        return []
    sid, apt = pl["subdivision"], pl["apartment"]
    batch = _BATCH.get()
    try:
        if batch is not None and ("apartments", str(p), sid) in batch:
            aps = batch[("apartments", str(p), sid)]
        else:
            aps = PJ.apartments(p, sid)
            if batch is not None:
                batch[("apartments", str(p), sid)] = aps
        a = next((x for x in aps if x.get("id") == apt), None)
    except PJ.ProjectError:
        return []
    if a is None or not isinstance(a.get("floor"), int):
        return []
    floor = a["floor"] + 1
    key = (str(p), sid, floor)
    if batch is not None and key in batch:
        probe = batch[key]
    else:
        probe = floor_input(p, sid, floor, None, PJ.load(p))
        if batch is not None:
            batch[key] = probe
    if probe is None:
        return []
    probe = pickle.loads(pickle.dumps(probe, protocol=pickle.HIGHEST_PROTOCOL))   # this design's plan goes in a copy
    d = DS.drawing_m2_kept(pl.get("brief") or {}, pl["layout"]) if isinstance(pl.get("brief"), dict) else {"placed": False}
    plan = {k: d[k] for k in ("rooms", "room_lines", "free_walls", "doors") if k in d} if d.get("placed") else None
    for x in probe["apartments"]:
        if x["id"] == apt:
            x["plan"] = plan
    return [{"words": f["words"], "tone": f["tone"]} for f in _flags_kept(probe) if apt in f["apartments"]]


# H374: the designs read asks the flags of every design of a subdivision. Inside `flags_batch` (one such read) the input
# of a floor (`floor_input`: the project, the subdivision, the version's windows, the building) is read once; and the
# flags of a floor's input are kept in memory by its exact content (`window_flags.flags` is a pure function of it: a
# changed window, setting, outline or plan is a new key; bounded, the oldest used first out).
_BATCH: ContextVar = ContextVar("windows_flags_batch", default=None)
_FLAGS_KEPT: "OrderedDict[bytes, bytes]" = OrderedDict()   # key -> the pickled flags
_FLAGS_MAX = 2048
_FLAGS_LOCK = threading.Lock()


@contextmanager
def flags_batch():
    """Within this block `plan_flags` reads the input of each floor once (the files are read as at its first use)."""
    tok = _BATCH.set({})
    try:
        yield
    finally:
        _BATCH.reset(tok)


def _flags_kept(probe: dict) -> list[dict]:
    from . import window_flags as WF
    try:
        key = hashlib.blake2b(repr(("window_flags@1", probe)).encode("utf-8", "surrogatepass"), digest_size=20).digest()
    except Exception:   # noqa: BLE001
        return WF.flags(probe)
    with _FLAGS_LOCK:
        got = _FLAGS_KEPT.get(key)
        if got is not None:
            _FLAGS_KEPT.move_to_end(key)
    if got is not None:
        return pickle.loads(got)
    got = WF.flags(probe)
    with _FLAGS_LOCK:
        _FLAGS_KEPT[key] = pickle.dumps(got, protocol=pickle.HIGHEST_PROTOCOL)
        while len(_FLAGS_KEPT) > _FLAGS_MAX:
            _FLAGS_KEPT.popitem(last=False)
    return got


# ------------------------------------------------------------------------------------------------------- routes --

def _windows(query, body):
    body = body or {}
    p = PJ.body_project(body)
    vid, doc = _version(p, body)
    return 200, view(p, vid, doc)


def _windows_edit(query, body):
    body = body or {}
    p = PJ.body_project(body)
    vid, doc = _version(p, body)
    return 200, edit(p, vid, body.get("ops"), loggias=_loggias_for_ops(p, vid, doc, body))


def _loggias_for_ops(p, vid: str, doc: dict, body: dict) -> dict | None:
    """The walls of the loggias shown (AP67, AP68) when a step concerns a window on one (an `add` naming `apartment`, or
    a step on such a window): the subdivision's accepted plans and the drafts being edited (`window_auto.loggias_for`)."""
    ops = body.get("ops") if isinstance(body.get("ops"), list) else []
    bound = {w["id"] for w in load(p, vid)["windows"] if w.get("apartment")}
    if not any(isinstance(o, dict) and (o.get("apartment") or o.get("id") in bound) for o in ops):
        return None
    sid = body.get("subdivision") or PJ.in_use(doc)["subdivision"]
    ref = next((s for s in doc.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)
    if ref is None or PJ.version_of(ref) != vid:
        sid = next((s.get("id") for s in reversed(doc.get("subdivisions") or []) if isinstance(s, dict) and PJ.version_of(s) == vid), None)
    if not sid:
        return None
    from . import window_auto as WA
    return WA.loggias_for(p, sid, _building(doc, vid))


# ------------------------------------------------------------------- the card, the view and the events (W4) --
# The windows an agent suggests (WINDOWS.md 3 and 7, step W4; H158): the card seam of EXTEND.md 3.4, `write_view` and
# `events_since`, all in `window_cards.py`. Only the architect's click applies a card (route `card_act`, `extend.cards`).

def validate_card(p, doc) -> list[str]:
    from . import window_cards as WC
    return WC.problems(p, doc)


def card_content(p, doc) -> dict:
    from . import window_cards as WC
    return WC.content(p, doc)


def card_picture(p, doc) -> bytes | None:
    from . import window_cards as WC
    return WC.picture(p, doc)


def card_action(p, doc, action, card) -> dict:
    from . import window_cards as WC
    return WC.action(p, doc, action, card)


def write_view(p, view_dir) -> list[str]:
    from . import window_cards as WC
    return WC.write_view(p, view_dir)


def events_since(p, since) -> list:
    from . import window_cards as WC
    return WC.events(p, since)


ROUTES = {("POST", PREFIX + "windows"): _windows,
          ("POST", PREFIX + "windows_edit"): _windows_edit}
