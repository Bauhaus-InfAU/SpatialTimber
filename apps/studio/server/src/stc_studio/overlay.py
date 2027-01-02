"""Design performance: the issues of a row and its overlay on the canvas (PERFORMANCE.md 7.1 S2, S4, S5;
H102, decision AP40).

Everything here reads one values document per design (`stc.floorplan.tools.measure_values`, stored by the runner, the
measure worker or the architect's edit check) with what H102 added to it: `letters` {checker's letter: plan's letter},
`places` (the dark cells and the hall cells beyond, by the plan's letter) and `check` (the checker's failures by the
plan's letter); nothing is computed here but words and drawing. Every room is named by the plan's own letter (the
canvas's `key`) with the drawing's name (`studio.designs.drawing`, `problem_words.room_names`); issue words name rooms as
the edit card does ("Living", "Bedroom 2"). Points are world metres of the canvas: the brief's frame
(`extra.canonical_frame`) places the plan's grid (x, y up) as `studio.designs.drawing` does.

- `Design(...)`: one apartment's design as the rows and overlays read it (values, plan, brief, stored check).
- `issues_of(line, d, target, files, geometry=False) -> (issues, items)`: the issues of one row for one design, worst
  first, and with `geometry` the drawing items of its overlay (each item names its issue by index in `issues`).
- `decorate(p, sid, answer, aps, files)`: the fields S2 adds to the answer of `performance` (`perf.rows`).
- `overlay(p, sid, line, scope, preview, draft)`: the answer of the route `performance_overlay` (S4).
- `access_of(d)`: the ways from the entrance to every room of one design, as the Archive draws them (`ACCESS` lines).
- `edit_overlay(...)`: the draft's items of every overlay row for `edit_state` (S5).
- `issue_lines(answer)`: the issues of each row in words for `numbers.md` (S6).

Plans of the model M2 (docs/open_walls.md 3.4; P3, H120): the values of the tools in use now read an older plan through
the lift and a plan with room lines and free-standing walls as drawn; a design whose values the worker measured again
(`where` "cache") is judged by the check kept beside them (`perf.cached_check`), so its Check row is the current tools'
verdict under its job's files; a path passes through an opening where no door joins two rooms (`Geo.door`).

Kinds (contract `PerfIssueKind`): `bad` fails the check or misses the line's target, `warn` within a tenth of the
target or a room below 100 for the furniture, `note` a line without a target or an apartment that meets it.

The second round (PERFORMANCE.md section 8, decision AP46; H123): the items are drawn in one dark grey, so their kinds
are data only. An item is an `area` (the dark floor, the hall floor beyond the depth: rounded hatch), a `line` (a way
from the entrance through the rooms' label points and the doors' middles with an arrow at its end; a graph's edge,
dashed through an opening; the facade), a `node` (a room's label point, `big` for the line's units, its `text` the doors
from the entrance), the `entrance` (a small square), `dots` (the corners of a room), a `label` (a text on a room) or
an `apartment` (an issue of the apartment as a whole), and a `focus` marks a room (or apartment) that keeps its colour
while everything else fades: `overlay` and `edit_overlay` answer the focus apart (`focus`), the items without it. The
graphs: Privacy the access graph (every door and opening, the entrance), Sleeping rooms beside the day zone the rooms
each sleeping room shares a cell side with, Separation the ways to every sleeping room. Each row of `performance`
gains `units` (`perfunits.row_units`: the unit the line counts, PERFORMANCE.md 8.1).
"""
from __future__ import annotations

import math
from collections import defaultdict
from pathlib import Path

from . import jobs as J
from . import perfunits as PU
from . import problem_words as PW
from . import texts as T
from . import queue as Q

FORMAT = "stc-studio-perf-overlay@1"
CHECK = "check"
CHECK_TITLE = "Check"
MAX_ISSUES = 50
# the rows with an overlay on the canvas (PERFORMANCE.md 5.1; Circulation share, Interior wall length and the outline
# and programme facts have none), and the rows with issues (the overlay rows and the apartment type as drawn)
OVERLAY = (CHECK, "apartment-furniture-score", "daylight-depth", "zoning-paths", "walk-through-rooms", "wet-rooms-outside-wall",
           "room-elongation", "sleeping-beside-day-zone", "room-corners", "door-depth", "hall-daylight", "north-only-rooms",
           "shafts")
ISSUE_LINES = OVERLAY + ("apartment-type-drawn",)
# the rows whose plan shows the ways from the entrance the way the Archive does (ui's PlanAccessTree for the
# walk-through rooms, ui's EfficiencyUnder for the circulation share): their answer carries `access` (`access_of`)
ACCESS = ("walk-through-rooms", "hall-share")
# "shafts" (H312) is a building measure of its own: its row and overlay come from `shafts.py`, never from a design's values
MARK_SLACK = 0.1            # perfMark.ts MARK_SLACK
EPS = 1e-9
HABITABLE = ("Living room", "Studio", "Bedroom", "Children", "Kitchen")       # metrics.py HABITABLE
DAY_OR_SLEEP = ("Living room", "Studio", "Kitchen", "Open kitchen", "Bedroom", "Children")
DAY = ("Living room", "Studio", "Kitchen", "Open kitchen")
SLEEP_TYPES = ("Bedroom", "Children")
STATES = ("ok", "no design", "not fitting", "computing", "failed")


class OverlayError(ValueError):
    pass


def _num(x):
    return x if isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) else None


# ---------------------------------------------------------------------------------------------------- the mark --

def mark_of(value, t: dict | None) -> str:
    """`perfMark.markOf` in Python: good when `value` meets the target `t` (a row's `target`), ok when it misses by at
    most a tenth of it, bad beyond that; none without a number, a target or units that match."""
    v = _num(value)
    if v is None or not t or t.get("factor") is None:
        return "none"
    f = t["factor"]
    if t.get("better") == "range" and isinstance(t.get("range"), (list, tuple)) and len(t["range"]) == 2:
        lo, hi = min(t["range"]) * f, max(t["range"]) * f
        by, slack = (lo - v, abs(lo) * MARK_SLACK) if v < lo else ((v - hi, abs(hi) * MARK_SLACK) if v > hi else (0.0, 0.0))
    elif t.get("better") in ("lower", "higher") and _num(t.get("value")) is not None:
        tv = t["value"] * f
        by, slack = max(0.0, (tv - v) if t["better"] == "higher" else (v - tv)), abs(tv) * MARK_SLACK
    else:
        return "none"
    if by <= EPS:
        return "good"
    return "ok" if by <= slack + EPS else "bad"


def kind_of(mark: str) -> str:
    return {"bad": "bad", "ok": "warn"}.get(mark, "note")


# ----------------------------------------------------------------------------------------------- one design --

def _frame(brief: dict):
    from stc.floorplan import drawing as SD
    return SD._frame(brief or {})


def _loops(cells):
    from stc.floorplan import drawing as SD
    return SD._room_loops(set(cells))


class Design:
    """One apartment's design as the Design performance reads it: its values document (`values`), the plan it was drawn
    as (`plan`, for the room names and the drawing), the brief it was measured on (`brief`, for the frame and the
    facade) and the check stored with it (`check`, `tools.check_plan`'s answer; None where there is none)."""

    def __init__(self, apartment: str, design: str | None, values: dict | None, plan: dict | None, brief: dict | None,
                 check: dict | None = None, draft: bool = False, preview: bool = False):
        self.apartment, self.design, self.draft, self.preview = apartment, design, draft, preview
        from stc.floorplan import hallway as HW
        self.doc = HW.read(values, plan) if isinstance(values, dict) else {}      # a hall stays a hall
        self.V = self.doc.get("values") or {}
        self.lt = self.doc.get("letters") or {}
        self.plan = plan if isinstance(plan, dict) else {}
        self.brief = brief if isinstance(brief, dict) else {}
        self.check = check if isinstance(check, dict) else None
        self.legend = self.plan.get("legend") or {}
        try:
            self.names = PW.room_names(self.plan)
        except Exception:   # noqa: BLE001  (a plan that is not a grid: the letters stand for names)
            self.names = {}
        self._geo = None

    def L(self, ch):
        """The plan's letter of a checker's letter."""
        return self.lt.get(ch, ch) if isinstance(ch, str) else ch

    def ref(self, pl: str | None) -> dict | None:
        """{key, name} of a room by the plan's letter (the canvas's RoomRef)."""
        if not isinstance(pl, str):
            return None
        return {"key": pl, "name": self.names.get(pl) or self.legend.get(pl) or pl}

    def short(self, pl: str | None) -> str:
        """The edit card's word for a room ("Living", "Bedroom 2")."""
        if not isinstance(pl, str):
            return "a room"
        n = self.names.get(pl) or self.legend.get(pl)
        return PW.room_short(n) if n else pl

    def type_of(self, pl: str | None) -> str | None:
        t = self.legend.get(pl) if isinstance(pl, str) else None
        return t if isinstance(t, str) else None

    def geo(self) -> "Geo | None":
        if self._geo is None:
            self._geo = Geo.of(self.plan, self.brief) or False
        return self._geo or None


class Geo:
    """The drawing of one plan in world metres: its cells per room (plan letter), rings, label points and doors."""

    def __init__(self, plan: dict, brief: dict, fr: dict):
        self.G = float(brief.get("grid_m") or 0.625)
        self.sx, self.sy, self.ox, self.oy = fr["sx"], fr["sy"], fr["ox"], fr["oy"]
        grid = plan.get("grid") or []
        H = len(grid)
        self.cells: dict = defaultdict(set)
        for k, row in enumerate(grid):
            for x, ch in enumerate(str(row)):
                if ch not in ("#", "."):
                    self.cells[ch].add((x, H - 1 - k))
        self.owner = {c: ch for ch, cs in self.cells.items() for c in cs}
        groups: dict = defaultdict(list)
        for d in plan.get("doors") or []:
            at = d.get("at") if isinstance(d, dict) else None
            if not (isinstance(at, (list, tuple)) and len(at) == 2 and all(_num(v) is not None for v in at)):
                continue
            ax, ay = float(at[0]), float(at[1])
            seg = ("v", ax, ay - 0.5, ay + 0.5) if ax.is_integer() else ("h", ay, ax - 0.5, ax + 0.5)
            groups[(d.get("room"), d.get("from"), seg[0], seg[1])].append((seg[2], seg[3]))
        self.doors = []          # [(room, from, (x, y) midpoint in grid units)]
        for (room, frm, kind, line), spans in groups.items():
            spans.sort()
            merged = [list(spans[0])]
            for a, b in spans[1:]:
                if abs(a - merged[-1][1]) < 1e-9:
                    merged[-1][1] = b
                else:
                    merged.append([a, b])
            for a, b in merged:
                mid = (a + b) / 2
                self.doors.append((room, frm, (line, mid) if kind == "v" else (mid, line)))
        # the openings of the plan's model M2 (docs/open_walls.md 3.1; an older plan through the lift: an Open kitchen's
        # side to its living room is one): per pair of rooms the middle of its longest straight opening, which a path
        # passes where no door joins the two rooms
        self.opens: dict = {}
        try:
            from stc import plan2 as P
            for o in P.openings(P.read(P.lift(plan))):
                k = frozenset(o["rooms"])
                if k not in self.opens or o["sides"] > self.opens[k][0]:
                    self.opens[k] = (o["sides"], ((o["a"][0] + o["b"][0]) / 2, (o["a"][1] + o["b"][1]) / 2))
        except Exception:   # noqa: BLE001  (a plan the model cannot read: its doors only)
            self.opens = {}

    @classmethod
    def of(cls, plan: dict, brief: dict) -> "Geo | None":
        fr = _frame(brief)
        if fr is None or not isinstance(plan.get("grid"), list):
            return None
        return cls(plan, brief, fr)

    def W(self, x, y) -> list:
        return [round(self.sx * (x * self.G + self.ox), 4), round(self.sy * (y * self.G + self.oy), 4)]

    def rings(self, cells) -> list:
        cells = {tuple(c) for c in cells}
        return [[self.W(x, y) for x, y in lp] for lp in _loops(cells)] if cells else []

    def label(self, cells) -> list:
        """The centre of the cell nearest the centroid of `cells` (as the drawing places a room's label)."""
        cs = [tuple(c) for c in cells]
        cx = sum(x + 0.5 for x, _ in cs) / len(cs)
        cy = sum(y + 0.5 for _, y in cs) / len(cs)
        lx, ly = min(cs, key=lambda c: ((c[0] + 0.5 - cx) ** 2 + (c[1] + 0.5 - cy) ** 2, c))
        return self.W(lx + 0.5, ly + 0.5)

    def room_label(self, pl: str):
        cs = self.cells.get(pl)
        return self.label(cs) if cs else None

    def door(self, a: str, b: str):
        """The midpoint (world) of a door between rooms `a` and `b` (either way round), else of their longest opening,
        or None."""
        for room, frm, mid in self.doors:
            if {room, frm} == {a, b}:
                return self.W(*mid)
        o = self.opens.get(frozenset((a, b)))
        return self.W(*o[1]) if o else None

    def entrance(self, into: str | None = None):
        for room, frm, mid in self.doors:
            if frm in ("entrance", "?entrance") and (into is None or room == into):
                return self.W(*mid)
        return None

    def shared(self, a: str, b: str) -> list:
        """The cell sides rooms `a` and `b` share, as world segments."""
        out = []
        cb = self.cells.get(b) or set()
        for (x, y) in sorted(self.cells.get(a) or ()):
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                if (x + dx, y + dy) in cb:
                    if dx:
                        xx = x + (1 if dx > 0 else 0)
                        out.append([self.W(xx, y), self.W(xx, y + 1)])
                    else:
                        yy = y + (1 if dy > 0 else 0)
                        out.append([self.W(x, yy), self.W(x + 1, yy)])
        return out

    def long_side(self, pl: str) -> int:
        """0 when the room's bounding box is at least as wide (x) as deep (y), else 90 (the world keeps the axes: the
        frame only mirrors)."""
        cs = self.cells.get(pl) or set()
        if not cs:
            return 0
        w = max(x for x, _ in cs) - min(x for x, _ in cs) + 1
        h = max(y for _, y in cs) - min(y for _, y in cs) + 1
        return 0 if w >= h else 90

    def neighbours(self, pl: str) -> list:
        """The rooms sharing at least one cell side with room `pl` (a wall, a door or an opening), in letter order."""
        out = set()
        for (x, y) in self.cells.get(pl) or ():
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                o = self.owner.get((x + dx, y + dy))
                if o is not None and o != pl:
                    out.add(o)
        return sorted(out)

    def spaces(self) -> dict:
        """{room: the sorted tuple of its space}: rooms joined by openings (`plan2._spaces`), a room alone without one."""
        up = {c: c for c in self.cells}

        def find(c):
            while up[c] != c:
                up[c] = up[up[c]]
                c = up[c]
            return c
        for pair in self.opens:
            a, b = sorted(pair)
            if a in up and b in up:
                ra, rb = find(a), find(b)
                if ra != rb:
                    up[max(ra, rb)] = min(ra, rb)
        groups: dict = defaultdict(list)
        for c in self.cells:
            groups[find(c)].append(c)
        return {c: tuple(sorted(groups[find(c)])) for c in self.cells}

    def corners(self, pl: str) -> list:
        """The corners of room `pl` (every corner of its boundary loops, holes included) as world points."""
        cs = self.cells.get(pl)
        return [self.W(x, y) for lp in _loops(cs) for x, y in lp] if cs else []

    def links(self, rooms) -> list:
        """The access graph's edges between the rooms `rooms` (plan letters): (a, b, world midpoint, kind) for every door
        joining two of them (`door`, a the door's room), every pair joined by openings (`open`, the middle of its longest
        opening) and the entrance (`entrance`, a "entrance", b the room it opens into)."""
        rs = set(rooms)
        out = []
        for room, frm, mid in self.doors:
            if frm in ("entrance", "?entrance") and room in rs:
                out.append(("entrance", room, self.W(*mid), "entrance"))
            elif room in rs and frm in rs and room != frm:
                out.append((frm, room, self.W(*mid), "door"))
        for pair, (_n, mid) in sorted(self.opens.items(), key=lambda kv: sorted(kv[0])):
            a, b = sorted(pair)
            if a in rs and b in rs:
                out.append((a, b, self.W(*mid), "open"))
        return out

    def facade(self, brief: dict) -> list:
        """The facade edges of the brief as world segments."""
        out = []
        for e in brief.get("edges") or []:
            if not isinstance(e, dict) or e.get("kind") != "facade":
                continue
            try:
                s, line, a, b = e["side"], float(e["line"]), float(e["from"]), float(e["to"])
            except (KeyError, TypeError, ValueError):
                continue
            p, q = ((a, line), (b, line)) if s in ("N", "S") else ((line, a), (line, b))
            out.append([self.W(*p), self.W(*q)])
        return out


# ------------------------------------------------------------------------------------------- issues per line --

def _issue(line, d: Design, room, words, value=None, kind="note", rooms=None) -> dict:
    out = {"line": line, "apartment": d.apartment, "design": d.design, "room": d.ref(room), "words": words,
           "words_code": T.message_of(words), "value": _num(value), "kind": kind}
    if rooms:
        out["rooms"] = [d.ref(r) for r in rooms]
    return out


# the items of the second round (PERFORMANCE.md 8.3 and 8.4, AP46): every one in one dark grey on the page

def _focus(d: Design, pl: str | None, issue=None) -> dict:
    """A room (or with `pl` None the apartment) that keeps its colour while everything else fades."""
    return {"draw": "focus", "apartment": d.apartment, "room": d.ref(pl) if pl else None, "kind": "note", "issue": issue}


def _label(d: Design, g: Geo, pl: str, kind: str, issue, text: str, angle: int = 0) -> dict | None:
    at = g.room_label(pl)
    if at is None or not text:
        return None
    return {"draw": "label", "apartment": d.apartment, "room": d.ref(pl), "kind": kind, "issue": issue, "text": text, "at": at,
            "angle": angle}


def _node(d: Design, g: Geo, pl: str, big: bool, text=None, issue=None, kind="note") -> dict | None:
    at = g.room_label(pl)
    if at is None:
        return None
    return {"draw": "node", "apartment": d.apartment, "room": d.ref(pl), "kind": kind, "issue": issue, "at": at, "big": bool(big),
            "text": text}


def _entrance(d: Design, g: Geo) -> dict | None:
    for room, frm, mid in g.doors:
        if frm in ("entrance", "?entrance"):
            return {"draw": "entrance", "apartment": d.apartment, "room": d.ref(room), "kind": "note", "issue": None, "at": g.W(*mid)}
    return None


def _line(d: Design, pts: list, pl: str | None, kind: str, issue, arrow=False, dash=False) -> dict | None:
    q = []
    for p in pts:
        if p is not None and (not q or q[-1] != p):
            q.append(p)
    if len(q) < 2:
        return None
    return {"draw": "line", "apartment": d.apartment, "room": d.ref(pl) if pl else None, "kind": kind, "issue": issue, "points": q,
            "arrow": bool(arrow), "dash": bool(dash)}


def _way(d: Design, g: Geo, rooms: list, kind: str, issue) -> dict | None:
    """A way from the entrance (when the first room is entered from it) through each room's label point and the middle
    of the door (else of the longest opening) to the next, to the last room's label point, an arrow at its end."""
    if not rooms:
        return None
    pts = [g.entrance(rooms[0])]
    for i, r in enumerate(rooms):
        if i:
            pts.append(g.door(rooms[i - 1], r))
        pts.append(g.room_label(r))
    return _line(d, pts, rooms[-1], kind, issue, arrow=True)


def _keep(items: list, *xs) -> None:
    for x in xs:
        if x is not None:
            items.append(x)


def _a1(v) -> str:
    return PW.a1(v)


def _m2(cells: int, G: float = 0.625) -> float:
    return round(cells * G * G, 4)


def _measured(d: Design) -> list:
    """The plan letters of the rooms the values measured (`room-area.types`), in letter order; the plan's own rooms
    when the values give none."""
    from . import perfunits as PU
    ts = PU._types(d)
    return sorted(ts) if ts else sorted(k for k, t in d.legend.items() if isinstance(t, str))


def _check_summary(d: Design, files: dict | None) -> dict | None:
    """The check in the edit card's form (`edits.check_summary` with the failures of the values document): the stored
    check's lines and verdict, the checker's failures by the plan's letter, the rooms above their maximum area where
    the check counted that line."""
    from . import edits as ED
    vc = d.doc.get("check") if isinstance(d.doc.get("check"), dict) else None
    chk = d.check
    if chk is None and vc is None:
        return None
    if chk is None:
        chk = {"valid": vc.get("valid"), "target": vc.get("target"), "lines": []}
    detail = None
    if vc is not None and "failures" in vc:
        over = any(ln.get("id") == "max-room-area" and ln.get("verdict") == "not met" for ln in chk.get("lines") or [])
        detail = {"failures": list(vc.get("failures") or []) + (list(vc.get("over_max_area") or []) if over else []),
                  "furnisher": vc.get("furnisher")}
    return ED.check_summary(chk, files or {}, detail)


def check_verdict(d: Design) -> tuple:
    """(valid, target) of the design: its stored check's (`verdict.of`: the studio's verdict), else the checker's kept
    in its values."""
    if d.check is not None and "valid" in d.check:
        from . import verdict as VD
        return VD.of(d.check)[:2]
    vc = d.doc.get("check") if isinstance(d.doc.get("check"), dict) else {}
    return vc.get("valid"), vc.get("target")


def _check(d: Design, mark, t, files, g):
    summ = _check_summary(d, files)
    valid, _ = check_verdict(d)
    issues, items = [], []
    if not summ:
        return issues, items
    kind = "bad" if valid is False else "warn"
    coded = T.problem_codes(summ, PW.shown_names(d.plan))      # the same lines with their codes (`stc.text.reasons`)
    for pr in PW.problem_lines(summ, PW.shown_names(d.plan)):
        room = pr.get("room") if pr.get("room") in (g.cells if g else d.names) else None
        k = len(issues)
        issues.append(_issue(CHECK, d, room, coded.get(pr["text"], pr["text"]), None, kind))
        if g:
            if room:
                head = f"{d.short(room)}: "
                txt = pr["text"][len(head):] if pr["text"].startswith(head) else pr["text"]
                _keep(items, _focus(d, room, k), _label(d, g, room, kind, k, txt))
            else:
                _keep(items, _focus(d, None, k), {"draw": "apartment", "apartment": d.apartment, "room": None, "kind": kind, "issue": k,
                                                  "text": pr["text"]})
    return issues, items


def _furniture(d: Design, mark, t, files, g):
    v = d.V.get("apartment-furniture-score") or {}
    rooms = v.get("rooms") or {}
    vc = (d.doc.get("check") or {}).get("furnisher") or {}
    miss_vc = {k: (x or {}).get("missing_steps") for k, x in (vc.get("rooms") or {}).items()}
    sets = (d.doc.get("internals") or {}).get("furniture-set") or {}
    rows, full = [], []
    for c, s in rooms.items():
        pl = d.L(c)
        miss = miss_vc.get(pl) or (sets.get(c) or {}).get("missing") or []
        if _num(s) is None:
            continue
        if s >= 100 and not miss:
            full.append((s, pl))
            continue
        rows.append((s, pl, [str(m) for m in miss]))
    rows.sort(key=lambda r: (r[0], r[1]))
    issues, items = [], []
    # every scored room carries its score on the plan (one rule: a room without a number is not scored, the hall); a
    # room at 100 is no issue, so its label belongs to none
    if g:
        for s, pl in sorted(full, key=lambda r: r[1]):
            _keep(items, _label(d, g, pl, "note", None, _a1(s)))
    for s, pl, miss in rows:
        k = len(issues)
        if miss:
            issues.append(_issue("apartment-furniture-score", d, pl, T.soft(f"{d.short(pl)}: no place for {PW.and_list(miss)} ({_a1(s)})",
                                                                            "issue.furniture.no_place", T.room(d.short(pl)), pieces=list(miss), s=T.n1(s)), s, "bad"))
            txt = f"{_a1(s)} · no place for {PW.and_list(miss)}"
        else:
            issues.append(_issue("apartment-furniture-score", d, pl, T.soft(f"{d.short(pl)}: {_a1(s)} of 100", "issue.furniture.score",
                                                                            T.room(d.short(pl)), s=T.n1(s)), s, "warn"))
            txt = _a1(s)
        if g:
            _keep(items, _focus(d, pl, k), _label(d, g, pl, issues[-1]["kind"], k, txt))
    return issues, items


def _dark(d: Design, mark, t, files, g, part="dark", line="daylight-depth"):
    pl_ = (d.doc.get("places") or {}).get(part) or {}
    cells = pl_.get("cells") or {}
    G = float(d.brief.get("grid_m") or 0.625)
    depth = pl_.get("depth_m")
    merged = pl_.get("merged") or {}
    rows = sorted(((len(cs), pl) for pl, cs in cells.items() if cs), key=lambda r: (-r[0], r[1]))
    issues, items = [], []
    kind = kind_of(mark)
    for n, pl in rows:
        k = len(issues)
        a = _m2(n, G)
        words = T.soft(f"{d.short(pl)}: {_a1(a)} m² dark", "issue.dark", T.room(d.short(pl)), a=T.n1(a)) if part == "dark" else \
            T.soft(f"{d.short(pl)}: {_a1(a)} m² more than {PW.js(depth)} m from an outside wall", "issue.deep", T.room(d.short(pl)), a=T.n1(a),
                   depth=depth)
        issues.append(_issue(line, d, pl, words, a, kind))
        if g:
            # the room keeps its colour with the rooms counted in its daylight space (an open kitchen with its room)
            _keep(items, _focus(d, pl, k), *[_focus(d, o, k) for o, into in sorted(merged.items()) if into == pl])
            items.append({"draw": "area", "apartment": d.apartment, "room": d.ref(pl), "kind": kind, "issue": k,
                          "rings": g.rings(cells[pl]), "text": f"{_a1(a)} m²", "at": g.label(cells[pl]), "area_m2": a})
    return issues, items


def _hall(d: Design, mark, t, files, g):
    return _dark(d, mark, t, files, g, part="hall", line="hall-daylight")


def _parent(d: Design) -> dict:
    """{plan letter: the plan letter (or "entrance") it is entered from}: the door tree of the values."""
    ef = ((d.V.get("door-tree") or {}).get("entered_from")) or {}
    return {d.L(c): (p if p in (None, "entrance") else d.L(p)) for c, p in ef.items()}


def _chain(parent: dict, pl: str) -> tuple[list, bool]:
    ch, cur, seen = [], parent.get(pl), set()
    while cur not in (None, "entrance") and cur not in seen and cur in parent:
        seen.add(cur)
        ch.append(cur)
        cur = parent.get(cur)
    return list(reversed(ch)), cur == "entrance"


def _crossed(d: Design, g: Geo | None, chain: list, target: str) -> list:
    """The rooms of a way to the sleeping room `target` that take it through the day zone: on a plan of the model M2 a
    room whose space (rooms joined by openings) holds a day room or another sleeping room (`plan2`'s rule); without
    openings that is a day or sleeping room itself."""
    sp = g.spaces() if g else {}

    def holds(x):                 # a hall stays a hall, also one open to the living room (`hallway`)
        return d.type_of(x) != "Corridor" and any(d.type_of(o) in DAY or (d.type_of(o) in SLEEP_TYPES and o != target) for o in sp.get(x, (x,)))
    return [x for x in chain if holds(x)]


def _zoning(d: Design, mark, t, files, g):
    v = d.V.get("zoning-paths") or {}
    kind = kind_of(mark)
    issues, items = [], []
    bad = [d.L(c) for c in v.get("rooms") or []]
    geo = g or d.geo()
    ways = []
    for c, path in sorted((v.get("paths") or {}).items(), key=lambda kv: d.L(kv[0])):
        pl = d.L(c)
        path = str(path or "")
        unreachable = path.endswith(" (unreachable)")
        steps = [s for s in path.replace(" (unreachable)", "").split(">") if s]
        chain = [d.L(s) for s in steps[1:-1]] if steps and steps[0] == "entrance" else [d.L(s) for s in steps[:-1]]
        crossed = _crossed(d, geo, chain, pl)
        k = None
        if pl in bad:
            k = len(issues)
            if unreachable:
                words = T.soft(f"{d.short(pl)}: not reachable from the entrance", "problem.R8.unreached", T.room(d.short(pl)))
            else:
                words = (f"{d.short(pl)}: through {PW.and_list([d.short(x) for x in crossed])} "
                         f"({', '.join(['entrance'] + [d.short(x) for x in chain] + [d.short(pl)])})")
                if crossed and len(chain) <= 6:      # the way in the brackets: a code per number of rooms on it
                    words = T.soft(words, f"issue.zoning.through.{len(chain)}", room=d.short(pl), rooms=[d.short(x) for x in crossed],
                                   **{f"c{i + 1}": d.short(x) for i, x in enumerate(chain)})
            issues.append(_issue("zoning-paths", d, pl, words, len(crossed), kind, rooms=chain))
        ways.append((pl, chain, crossed, k, unreachable))
    if g:
        _keep(items, _entrance(d, g))
        lit = set()
        for pl, chain, crossed, k, unreachable in ways:
            if not unreachable:
                _keep(items, _way(d, g, chain + [pl], kind if k is not None else "note", k))
            for x in [pl] + (crossed if k is not None else []):
                if x not in lit:
                    lit.add(x)
                    items.append(_focus(d, x, k))
    return _apply_order(issues, items, sorted(range(len(issues)), key=lambda i: (-(issues[i]["value"] or 0), i)))


def _walk(d: Design, mark, t, files, g):
    v = d.V.get("walk-through-rooms") or {}
    parent = _parent(d)
    has_hall = any(t_ == "Corridor" for t_ in d.legend.values())
    kind = kind_of(mark)
    issues, items = [], []
    sp = (g or d.geo()).spaces() if (g or d.geo()) else {}

    def name(x):
        """A room on the way; one that is no habitable room itself but shares a space with one (an open plan) says so."""
        if d.type_of(x) in HABITABLE:
            return d.short(x)
        hab = [o for o in sp.get(x, (x,)) if d.type_of(o) in HABITABLE]
        return f"{d.short(x)} (open to {PW.and_list([d.short(o) for o in hab])})"
    for c in v.get("rooms") or []:
        pl = d.L(c)
        chain, _ok = _chain(parent, pl)
        # the rooms that make it a walk-through room: habitable, or (an open plan) in a space with a habitable room
        # that is not the room's own space (`plan2`'s rule)
        through = [x for x in chain if (d.type_of(x) in HABITABLE or any(d.type_of(o) in HABITABLE for o in sp.get(x, (x,))))
                   and sp.get(x, (x,)) != sp.get(pl, (pl,)) and d.type_of(x) != "Corridor"]
        k = len(issues)
        words = f"{d.short(pl)}: through {PW.and_list([name(x) for x in through]) or 'a habitable room'}"
        studio = any(d.type_of(x) == "Studio" for x in through) and not has_hall
        if studio:
            words += " (a studio without a hall)"
        if not through:
            words = T.soft(words, "issue.walk_through.none", room=d.short(pl))
        elif all(name(x) == d.short(x) for x in through):      # (a room named by the space it is open to has no code yet)
            words = T.soft(words, "issue.walk_through.studio" if studio else "issue.walk_through", room=d.short(pl),
                           rooms=[d.short(x) for x in through])
        issues.append(_issue("walk-through-rooms", d, pl, words, len(through), kind, rooms=through))
        if g:
            _keep(items, _focus(d, pl, k), _way(d, g, chain + [pl], kind, k))
    return issues, items


def _wet(d: Design, mark, t, files, g):
    v = d.V.get("wet-rooms-outside-wall") or {}
    kind = kind_of(mark)
    issues, items = [], []
    for c, ok in sorted((v.get("rooms") or {}).items(), key=lambda kv: d.L(kv[0])):
        if ok:
            continue
        pl = d.L(c)
        k = len(issues)
        issues.append(_issue("wet-rooms-outside-wall", d, pl, T.soft(f"{d.short(pl)}: no outside wall", "issue.wet.no_outside_wall",
                                                                     T.room(d.short(pl))), None, kind))
        if g:
            _keep(items, _focus(d, pl, k), _label(d, g, pl, kind, k, "no outside wall"))
    if g and issues:
        for a, b in g.facade(d.brief):
            _keep(items, _line(d, [a, b], None, "note", None))
    return issues, items


def _elong(d: Design, mark, t, files, g):
    v = d.V.get("room-elongation") or {}
    rooms = {d.L(c): x for c, x in (v.get("rooms") or {}).items() if _num(x) is not None}
    issues, items = [], []
    order = sorted(rooms.items(), key=lambda kv: (-kv[1], kv[0]))
    tv = _num((t or {}).get("value")) if t and t.get("better") == "lower" and t.get("factor") is not None else None
    marks = {pl: (mark_of(x, t) if t else "none") for pl, x in order}
    idx = {}
    for pl, x in order:
        mk = marks[pl]
        if t and mk in ("ok", "bad"):
            idx[pl] = len(issues)
            limit = f" (at most {_a1(tv * t['factor'])})" if tv is not None else ""
            issues.append(_issue("room-elongation", d, pl, f"{d.short(pl)}: {_a1(x)} : 1{limit}", x, kind_of(mk)))
    if not t and order:
        pl, x = order[0]
        idx[pl] = 0
        issues.append(_issue("room-elongation", d, pl, f"{d.short(pl)}: {_a1(x)} : 1", x, "note"))
    if g:
        for pl, x in order:
            k = kind_of(marks[pl]) if t else "note"
            _keep(items, _focus(d, pl, idx.get(pl)), _label(d, g, pl, k, idx.get(pl), f"{_a1(x)} : 1", g.long_side(pl)))
    return issues, items


def beside_pairs(plan: dict) -> dict:
    """{sleeping room: [day rooms sharing at least one cell side with it]} by the plan's own letters, the rule of
    `sleeping-beside-day-zone` on the plan's cells. (Since H105, 2fab15d8, the stored measure counts the same shared
    sides on the drawing the checker measured, so the overlay's pairs and the measure's value agree.)"""
    from stc.floorplan import tools as TL
    legend = plan.get("legend") or {}
    sides = TL.shared_sides(plan) if isinstance(plan.get("grid"), list) else {}
    out = {}
    for ch, t in sorted(legend.items()):
        if t in TL.SLEEP:
            nb = sorted(o for (a, b), n in sides.items() if n > 0 and ch in (a, b) for o in [b if a == ch else a] if legend.get(o) in TL.DAY)
            if nb:
                out[ch] = nb
    return out


def _beside(d: Design, mark, t, files, g):
    kind = kind_of(mark)
    issues, items = [], []
    idx = {}
    for pl, days in beside_pairs(d.plan).items():
        idx[pl] = len(issues)
        words = f"{d.short(pl)}: wall to {PW.and_list([d.short(o) for o in days])}"
        words = T.soft(words, "issue.beside_day", room=d.short(pl), rooms=[d.short(o) for o in days])
        issues.append(_issue("sleeping-beside-day-zone", d, pl, words, len(days), kind, rooms=days))
    if g:
        # the graph of shared walls and doors: a node on every room, an edge from each sleeping room to every room it
        # shares a cell side with (a wall, a door or an opening); an edge to a day room is the finding
        rooms = _measured(d)
        sleep = [r for r in rooms if d.type_of(r) in SLEEP_TYPES]
        if not sleep:          # no sleeping room (a studio): nothing to draw, nothing lit
            rooms = []
        lit = [r for r in rooms if d.type_of(r) in SLEEP_TYPES or d.type_of(r) in DAY]
        seen = set()
        for s in sleep:
            for o in g.neighbours(s):
                if o not in rooms or frozenset((s, o)) in seen:
                    continue
                seen.add(frozenset((s, o)))
                finding = d.type_of(o) in DAY
                _keep(items, _line(d, [g.room_label(s), g.room_label(o)], s, kind if finding else "note", idx.get(s) if finding else None))
        for r in rooms:
            _keep(items, _node(d, g, r, r in lit, None, idx.get(r)))
        for r in lit:
            items.append(_focus(d, r, idx.get(r)))
    issues_sorted = sorted(range(len(issues)), key=lambda i: (-(issues[i]["value"] or 0), i))
    return _apply_order(issues, items, issues_sorted)


def _apply_order(issues: list, items: list, order: list) -> tuple:
    """The issues in the order `order` (indices), each item's `issue` following its issue to its new place."""
    new = {old: k for k, old in enumerate(order)}
    out_items = [dict(it, issue=new[it["issue"]]) if isinstance(it.get("issue"), int) else it for it in items]
    return [issues[i] for i in order], out_items


def _corners(d: Design, mark, t, files, g):
    v = d.V.get("room-corners") or {}
    kind = kind_of(mark)
    rows = sorted(((n, d.L(c)) for c, n in (v.get("rooms") or {}).items() if _num(n) is not None and n > 4), key=lambda r: (-r[0], r[1]))
    issues, items = [], []
    for n, pl in rows:
        k = len(issues)
        issues.append(_issue("room-corners", d, pl, f"{d.short(pl)}: {n} corners", n, kind))
        if g:
            pts = g.corners(pl)
            _keep(items, _focus(d, pl, k), _label(d, g, pl, kind, k, f"{n} corners"))
            if pts:
                items.append({"draw": "dots", "apartment": d.apartment, "room": d.ref(pl), "kind": kind, "issue": k, "points": pts})
    return issues, items


def _depth(d: Design, mark, t, files, g):
    v = d.V.get("door-depth") or {}
    depth = {d.L(c): x for c, x in (v.get("depth") or {}).items() if _num(x) is not None}
    living = _num(v.get("living_depth"))
    issues, items = [], []
    idx = {}
    if living is not None:
        for pl in sorted(depth, key=lambda p: (depth[p], p)):
            if d.type_of(pl) in ("Bedroom", "Children") and depth[pl] <= living:
                idx[pl] = len(issues)
                issues.append(_issue("door-depth", d, pl, T.soft(f"{d.short(pl)}: {depth[pl]} doors deep, the living room {PW.js(living)}",
                                                                 "issue.door_depth", T.room(d.short(pl)), n=depth[pl], living=living),
                                     depth[pl], kind_of(mark)))
    if g:
        # the access graph: a node on every room with its doors from the entrance, an edge through the middle of every
        # door between two rooms (dashed through an opening), the entrance's square and its edge to the entrance room
        rooms = _measured(d)
        sleep = [r for r in rooms if d.type_of(r) in SLEEP_TYPES]
        _keep(items, _entrance(d, g))
        for a, b, mid, kd in g.links(rooms):
            if kd == "entrance":
                _keep(items, _line(d, [mid, g.room_label(b)], b, "note", None))
            else:
                _keep(items, _line(d, [g.room_label(a), mid, g.room_label(b)], b, "note", None, dash=kd == "open"))
        for r in rooms:
            x = depth.get(r)
            _keep(items, _node(d, g, r, r in sleep, PW.js(x) if x is not None else None, idx.get(r), kind_of(mark) if r in idx else "note"))
        for r in sleep:
            items.append(_focus(d, r, idx.get(r)))
    return issues, items


def _north(d: Design, mark, t, files, g):
    v = d.V.get("north-only-rooms") or {}
    kind = kind_of(mark)
    issues, items = [], []
    for c in v.get("rooms") or []:
        pl = d.L(c)
        k = len(issues)
        issues.append(_issue("north-only-rooms", d, pl, T.soft(f"{d.short(pl)}: faces only north", "issue.north_only", T.room(d.short(pl))), None, kind))
        if g:
            _keep(items, _focus(d, pl, k), _label(d, g, pl, kind, k, "only north"))
    return issues, items


def _type(d: Design, mark, t, files, g):
    v = d.V.get("apartment-type-drawn") or {}
    if v.get("same_as_briefed") is not False:
        return [], []
    return [_issue("apartment-type-drawn", d, None, T.soft(f"Drawn as {v.get('type')}, briefed as {v.get('briefed_type')}", "issue.type_drawn",
                                                           drawn=str(v.get("type")), briefed=str(v.get("briefed_type"))), None, "warn")], []


RULES = {CHECK: _check, "apartment-furniture-score": _furniture, "daylight-depth": _dark, "zoning-paths": _zoning,
         "walk-through-rooms": _walk, "wet-rooms-outside-wall": _wet, "room-elongation": _elong, "sleeping-beside-day-zone": _beside,
         "room-corners": _corners, "door-depth": _depth, "hall-daylight": _hall, "north-only-rooms": _north,
         "apartment-type-drawn": _type}


def split_focus(items: list) -> tuple[list, list]:
    """(the items drawn, the focus) of a row's items: the focus as [{apartment, room}] once each, in order."""
    drawn, focus, seen = [], [], set()
    for it in items:
        if it.get("draw") != "focus":
            drawn.append(it)
            continue
        key = (it["apartment"], (it.get("room") or {}).get("key"))
        if key not in seen:
            seen.add(key)
            focus.append({"apartment": it["apartment"], "room": it.get("room")})
    return drawn, focus


def applies(line: str, d: Design) -> bool:
    """The line has a value for the design (not "not applicable", not "not computed")."""
    if line == CHECK:
        return True
    return line in d.V


def issues_of(line: str, d: Design, target: dict | None = None, files: dict | None = None, geometry: bool = False,
              mark: str | None = None) -> tuple[list, list]:
    """(issues, items) of one row for one design: the issues in words, worst first, and with `geometry` the overlay's
    drawing items (each with `issue`, the index of its issue, or None); ([], []) for a line without issues or where it
    does not apply. `target`: the row's target (`perf.row_target`); `mark`: the apartment's mark for the line (else
    computed from its value)."""
    fn = RULES.get(line)
    if fn is None or not applies(line, d):
        return [], []
    if mark is None:
        mark = apartment_mark(line, d, target)
    g = d.geo() if geometry and line in OVERLAY else None
    try:
        issues, items = fn(d, mark, target, files, g)
    except Exception as e:   # noqa: BLE001  (one design's odd values must not break the row)
        return [_issue(line, d, None, T.soft(f"the issues could not be read: {type(e).__name__}: {e}", "issue.unreadable",
                                             why=f"{type(e).__name__}: {e}"), None, "note")], []
    return issues, (items if g else [])


# ----------------------------------------------------------------------------------------------- the values --

def strip_spec(line: str) -> dict | None:
    """What the strip of a row plots (`aggregate.json` `strip`): {of | num and den, label, unit, words}; None for a
    line without a strip."""
    from . import perf as PF
    return (PF.rules().get(line) or {}).get("strip")


def strip_value(spec: dict | None, v, area):
    from . import perf as PF
    if not spec or not isinstance(v, dict):
        return None
    if spec.get("num"):
        n, dd = PF._num(PF._get(v, spec["num"])), PF._den(spec, v, area)
        return PF._round(n / dd) if n is not None and dd else None
    x = PF._num(PF._get(v, spec.get("of")))
    return PF._round(x) if x is not None else None


def value_words(spec: dict | None, x) -> str | None:
    """A strip value in a few words for an apartment's tag: "42 %", "2", "87", "1.5"."""
    if x is None:
        return None
    if isinstance(x, bool):
        return "valid" if x else "not valid"
    w = (spec or {}).get("words")
    u = (spec or {}).get("unit") or ""
    if w == "percent":
        return f"{PW.js(round(x * 100))} %"
    if w == "count":
        return PW.js(int(round(x)))
    return f"{_a1(x)}{(' ' + u) if u and u not in ('rooms',) else ''}"


def apartment_value(line: str, d: Design):
    """(the headline value the mark is computed from, the strip's value) of the design for the line."""
    from . import perf as PF
    if line == CHECK:
        valid, _ = check_verdict(d)
        return valid, valid
    v = d.V.get(line)
    if v is None:
        return None, None
    area = PF._num(PF._get(d.V, "net-floor-area.area_m2"))
    head = PF.headline_of(PF.rules().get(line), v, area)
    spec = strip_spec(line)
    return head, (strip_value(spec, v, area) if spec else (head if isinstance(head, (int, float)) and not isinstance(head, bool) else None))


def apartment_mark(line: str, d: Design, target: dict | None) -> str:
    if line == CHECK:
        valid, _ = check_verdict(d)
        return "none" if valid is None else ("good" if valid else "bad")
    head, _ = apartment_value(line, d)
    return mark_of(head, target)


# ----------------------------------------------------------------------------------------- reading a design --

def _load(path):
    from . import perf as PF
    return PF._read(path)


def design_of(p, sid: str, ap: dict) -> Design | None:
    """The `Design` of one apartment of `perf._apartment_state` (`ap`), or None when it has no values."""
    if not isinstance(ap.get("values"), dict):
        return None
    apt = ap["apartment"]
    if ap.get("draft"):
        from . import edits as ED
        dr = ED.read_draft(p, sid, apt) or {}
        c = _load(ED.cache_dir(p, sid, apt) / "check.json")
        brief = _load(J._pj().apartment_dir(p, sid, apt) / "brief.json")
        return Design(apt, "draft", ap["values"], dr.get("plan"), brief, (c or {}).get("check") if isinstance(c, dict) else None, draft=True)
    pid = ap.get("design")
    if not pid:
        return None
    try:
        plan = _load(J.plan_path(p, pid))
        brief = _load(J.plan_brief_path(p, pid))
        chk = _load(J.plan_path(p, pid, "check"))
    except (J.JobError, OSError, ValueError):
        plan = brief = chk = None
    if ap.get("where") == "cache":
        # values measured again by the tools in use now (`perf.compute`): their check of the same run, so the verdict
        # and its lines are the current tools' (an older plan read through the lift, judged under its job's files)
        from . import perf as PF
        chk = PF.cached_check(p, pid) or chk
    return Design(apt, pid, ap["values"], plan, brief, chk, preview=bool(ap.get("preview")))


# ------------------------------------------------------------------------------------- the outline's facts --

def outline_facts(brief: dict | None) -> dict | None:
    """What the brief's outline gives (PERFORMANCE.md 1.1 point 1): {type, area_m2, facade_m, directions, kind}."""
    from stc.floorplan import brief as B
    if not isinstance(brief, dict):
        return None
    try:
        _w, _h, cells = B.cells_of(brief)
    except Exception:   # noqa: BLE001
        return None
    g = float(brief.get("grid_m") or B.G)
    fac = [e for e in brief.get("edges") or [] if isinstance(e, dict) and e.get("kind") == "facade"]
    length = sum(abs(float(e.get("to", 0)) - float(e.get("from", 0))) for e in fac) * g
    dirs = sorted({e.get("side") for e in fac if abs(float(e.get("to", 0)) - float(e.get("from", 0))) >= 2}, key="NESW".index)
    s = set(dirs)
    kind = "none" if not s else ("through" if {"N", "S"} <= s or {"E", "W"} <= s else ("corner" if len(s) >= 2 else "single"))
    return {"type": brief.get("apartment_type"), "area_m2": round(len(cells) * g * g, 4), "facade_m": round(length, 4),
            "directions": dirs, "kind": kind}


def _type_key(t) -> tuple:
    s = str(t or "")
    return (int(s[:-1]) if s[:-1].isdigit() else 99, s)


# ----------------------------------------------------------------------------------- S2: the performance answer --

def _cap(issues: list) -> tuple[list, int]:
    return issues[:MAX_ISSUES], len(issues)


def _sort_key(line: str, target: dict | None):
    """Worst first across apartments: bad before warn before note, then by value (lower first where higher is better)."""
    rank = {"bad": 0, "warn": 1, "note": 2, "good": 3}
    higher_better = line == "apartment-furniture-score" or (target or {}).get("better") == "higher"

    def key(e):
        k, it = e
        v = it.get("value")
        vv = (v if higher_better else -v) if isinstance(v, (int, float)) else 0
        return (rank.get(it.get("kind"), 9), vv, k)
    return key


def merge_issues(line: str, per: list[list], target: dict | None) -> list:
    """The issues of several apartments in one list, worst first (each apartment's own order kept within a tie)."""
    flat = [it for xs in per for it in xs]
    return [it for _, it in sorted(enumerate(flat), key=_sort_key(line, target))]


def decorate(p, sid: str, ans: dict, aps: list[dict], files: dict) -> dict:
    """The fields S2 adds to the answer of `performance` (`perf.rows`): per row `issues`, `issues_total`, `overlay`,
    `strip`, `units` (AP46: the unit the line counts and the units of its counted designs, `perfunits.row_units`; None
    for a line no tool computes here), per apartment entry `type`, `strip`, `issues`; the answer's `check` row (with its
    `units`, one per judged design), `outline`, `outline_total` and `coverage`."""
    from . import perfunits as PU
    from . import project as PJ
    p = Path(p)
    briefs = {ap["apartment"]: _load(PJ.apartment_dir(p, sid, ap["apartment"]) / "brief.json") for ap in aps}
    types = {a: (b or {}).get("apartment_type") if isinstance(b, dict) else None for a, b in briefs.items()}
    designs = {ap["apartment"]: design_of(p, sid, ap) for ap in aps if ap["state"] == "ok"}
    for r in ans["rows"]:
        lid = r["id"]
        spec = strip_spec(lid)
        r["overlay"] = lid in OVERLAY
        r["strip"] = {"label": spec.get("label") or "", "unit": spec.get("unit") or ""} if spec else None
        per_issues, counted = [], []
        for e in r["per_apartment"]:
            e["type"] = types.get(e["apartment"])
            e["strip"] = None
            e["issues"] = 0
            d = designs.get(e["apartment"])
            if d is None or e.get("state") != "ok" or e.get("from") != "tool":
                continue
            counted.append(d)
            _head, sv = apartment_value(lid, d)
            e["strip"] = sv
            if lid in ISSUE_LINES and r.get("status") == "tool":
                xs, _ = issues_of(lid, d, r.get("target"), files)
                e["issues"] = len(xs)
                per_issues.append(xs)
        r["issues"], r["issues_total"] = _cap(merge_issues(lid, per_issues, r.get("target")))
        r["units"] = PU.row_units(lid, counted, r.get("target"), r.get("unit")) if r.get("status") == "tool" else None
    ans["check"] = check_row(aps, designs, types, files)
    ans["outline"] = {a: f for a in (ap["apartment"] for ap in aps) if (f := outline_facts(briefs.get(a))) is not None}
    ans["outline_total"] = outline_total(ans["outline"])
    ans["coverage"] = coverage(aps, types)
    return ans


def check_row(aps: list[dict], designs: dict, types: dict, files: dict) -> dict:
    """The Check row: per apartment the tools' verdict on its design, the counts and the failures as issues."""
    c = {"apartments": len(aps), "counted": 0, "valid": 0, "not_valid": 0, "not_judged": 0, "without_design": 0, "not_fitting": 0,
         "computing": 0, "failed": 0}
    per, per_issues = [], []
    for ap in aps:
        e = {"apartment": ap["apartment"], "design": ap["design"], "state": ap["state"], "type": types.get(ap["apartment"]), "valid": None,
             "target": None, "issues": 0, "preview": ap["preview"], "draft": ap["draft"], "stale": ap["stale"], "why": ap["why"]}
        st = ap["state"]
        if st == "no design":
            c["without_design"] += 1
        elif st == "not fitting":
            c["not_fitting"] += 1
        elif st == "computing":
            c["computing"] += 1
        elif st == "failed":
            c["failed"] += 1
        else:
            d = designs.get(ap["apartment"])
            valid, target = check_verdict(d) if d else (None, None)
            e.update(valid=valid, target=target)
            if valid is None:
                c["not_judged"] += 1
            else:
                c["counted"] += 1
                c["valid" if valid else "not_valid"] += 1
                xs, _ = issues_of(CHECK, d, None, files)
                e["issues"] = len(xs)
                per_issues.append(xs)
        per.append(e)
    issues, total = _cap(merge_issues(CHECK, per_issues, None))
    from . import perfunits as PU
    judged = [designs[e["apartment"]] for e in per if e["valid"] is not None and designs.get(e["apartment"]) is not None]
    return {"id": CHECK, "title": CHECK_TITLE, "overlay": True, "per_apartment": per, "counts": c, "issues": issues, "issues_total": total,
            "units": PU.row_units(CHECK, judged, None)}


def outline_total(outline: dict) -> dict:
    kinds = {"through": 0, "corner": 0, "single": 0, "none": 0}
    types: dict = {}
    for f in outline.values():
        kinds[f["kind"]] = kinds.get(f["kind"], 0) + 1
        t = f.get("type") or "?"
        types[t] = types.get(t, 0) + 1
    return {"apartments": len(outline), "area_m2": round(sum(f["area_m2"] for f in outline.values()), 4),
            "facade_m": round(sum(f["facade_m"] for f in outline.values()), 4), "kinds": kinds,
            "types": {k: types[k] for k in sorted(types, key=_type_key)}}


def coverage(aps: list[dict], types: dict) -> dict:
    states = {s: 0 for s in STATES}
    by_type: dict = {}
    out = {"apartments": len(aps), "designed": 0, "states": states, "by_type": by_type, "preview": 0, "draft": 0,
           "without_design": [], "not_fitting": [], "computing": [], "failed": []}
    for ap in aps:
        st = ap["state"]
        states[st] = states.get(st, 0) + 1
        designed = ap["design"] is not None and st != "not fitting"
        out["designed"] += designed
        out["preview"] += bool(ap["preview"])
        out["draft"] += bool(ap["draft"])
        t = types.get(ap["apartment"]) or "?"
        bt = by_type.setdefault(t, {"apartments": 0, "designed": 0})
        bt["apartments"] += 1
        bt["designed"] += designed
        if st == "no design":
            out["without_design"].append(ap["apartment"])
        elif st == "not fitting":
            out["not_fitting"].append({"apartment": ap["apartment"], "design": ap["design"], "why": ap["why"]})
        elif st == "computing":
            out["computing"].append(ap["apartment"])
        elif st == "failed":
            out["failed"].append({"apartment": ap["apartment"], "why": ap["why"]})
    out["by_type"] = {k: by_type[k] for k in sorted(by_type, key=_type_key)}
    return out


# --------------------------------------------------------------------------------------- S4: the overlay route --

def _line_of(files: dict, line: str):
    from stc.floorplan import designfiles as DF
    for x in DF.ticked(files, "measures"):
        if DF.label(x) == line:
            return x
    return None


def apartments_of(line: str, aps: list[dict], designs: dict, x: dict | None, target: dict | None, files: dict,
                  geometry: bool = True) -> tuple[list, list, list]:
    """(apartments, items, issues) of one row over the apartments `aps` (`perf._apartment_state`), items' `issue`
    indices into the issues returned."""
    from stc.floorplan import tools as TL
    out_apts, items, per = [], [], []
    spec = strip_spec(line) if line != CHECK else None
    for ap in aps:
        e = {"apartment": ap["apartment"], "floor": ap.get("floor"), "design": ap["design"], "state": ap["state"], "value": None,
             "words": None, "mark": "none", "preview": ap["preview"], "draft": ap["draft"], "stale": ap["stale"], "issues": 0, "why": ap["why"]}
        d = designs.get(ap["apartment"])
        if ap["state"] == "ok" and d is not None:
            where = "measures"
            if line != CHECK and x is not None:
                where, why = TL.measure_line(d.doc, x)
                if where == "not_applicable":
                    e.update(state="not applicable", why=why)
                elif where != "measures":
                    e.update(state="not computed" if where == "not_computed" else "judge", why=why if isinstance(why, str) else (why or {}).get("why"))
            elif line != CHECK and line not in d.V:
                where = "not_computed"
                e.update(state="not computed", why=(d.doc.get("not_computed") or {}).get(line) or (d.doc.get("not_applicable") or {}).get(line))
            if where == "measures":
                head, sv = apartment_value(line, d)
                mk = apartment_mark(line, d, target)
                e.update(value=sv if line != CHECK else head, words=value_words(spec, sv if line != CHECK else head), mark=mk)
                xs, its = issues_of(line, d, target, files, geometry=geometry, mark=mk)
                e["issues"] = len(xs)
                per.append((xs, its))
        out_apts.append(e)
    # one list of issues, worst first; each item's index follows its issue
    flat = []
    for k, (xs, its) in enumerate(per):
        flat += [(k, i, it) for i, it in enumerate(xs)]
    order = sorted(range(len(flat)), key=lambda n: _sort_key(line, target)((n, flat[n][2])))
    new = {(flat[n][0], flat[n][1]): pos for pos, n in enumerate(order)}
    issues = [flat[n][2] for n in order]
    for k, (_xs, its) in enumerate(per):
        for it in its:
            items.append(dict(it, issue=new.get((k, it["issue"]))) if isinstance(it.get("issue"), int) else it)
    return out_apts, items, issues


_access_memo: dict = {}


def access_of(d: Design) -> dict | None:
    """The ways from the entrance to every room of one design, as the Archive draws them (2026-12-15): the walking
    routes of `stc.archive.interiors.routes` (the Archive's own, on the design's plan, its doors and the door tree of
    its stored values), every point in the world metres of the canvas. {entrance, routes {room: [points]}, points
    {room: point}, entered_from {room: room or "entrance"}, walk [the walk-through rooms]}, the rooms by the plan's
    letters; None for a design without a door tree or a plan that is no grid. Nothing is measured here: the door tree
    and the walk-through rooms are the stored values', the routes only say where a walker goes."""
    g = d.geo()
    parent = {c: p for c, p in _parent(d).items() if isinstance(c, str) and isinstance(p, str)}
    if g is None or not parent:
        return None
    doors = [{"at": [mid[0] * g.G, mid[1] * g.G], "into": room, "from": frm, "entrance": frm in ("entrance", "?entrance")}
             for room, frm, mid in g.doors]
    walk = sorted(d.L(c) for c in ((d.V.get("walk-through-rooms") or {}).get("rooms") or []))
    key = repr((d.plan.get("grid"), sorted(parent.items()), doors, (g.sx, g.sy, g.ox, g.oy, g.G), walk))
    hit = _access_memo.get(key)
    if hit is not None:
        return hit
    try:
        from stc.archive import interiors as AI
        if abs(g.G - AI.G) > 1e-9:
            return None
        r = AI.routes({"grid": [str(row) for row in d.plan["grid"]]}, d.legend, doors, parent)
    except Exception:   # noqa: BLE001  (a plan the routes cannot walk: no ways drawn for it)
        return None

    def w(pt):
        return g.W(pt[0] / g.G, pt[1] / g.G)
    out = {"entrance": w(r["entrance"]) if r.get("entrance") else None,
           "routes": {ch: [w(q) for q in pts] for ch, pts in sorted(r["routes"].items()) if len(pts) > 1},
           "points": {ch: w(q) for ch, q in sorted(r["points"].items()) if ch in parent},
           "entered_from": dict(sorted(parent.items())), "walk": walk}
    if len(_access_memo) > 400:
        _access_memo.clear()
    _access_memo[key] = out
    return out


def legend_words(title: str, line: str, apts: list[dict], issues: list) -> str:
    """The legend chip's words with their code (`perf.legend.*`). `title` in the code's values is the row's English
    title; a page that shows another language puts the row's own name in its place (it names a row by its line)."""
    if line == CHECK:
        n = sum(1 for a in apts if a["value"] is False)
        return T.coded(f"{title}: {n} not valid", "perf.legend.not_valid", title=title, n=n) if n else T.coded(f"{title}: all valid", "perf.legend.all_valid", title=title)
    n = len({i["apartment"] for i in issues})
    if not n:
        return T.coded(f"{title}: no issues", "perf.legend.no_issues", title=title)
    return T.coded(f"{title}: {n} apartment{'s' if n != 1 else ''}", "perf.legend.issues", title=title, n=n)


def overlay(p, sid: str, line: str, scope, preview: dict | None = None, draft: str | None = None, queue: bool = True) -> dict:
    """The answer of `performance_overlay` (contract `PerfOverlayAnswer`): per apartment of the scope its state, value,
    words and mark, the row's drawing items, its focus (the rooms that keep their colour, AP46) and its issues, from
    stored values only (a missing one queued)."""
    from stc.floorplan import designfiles as DF
    from . import designs as DS
    from . import perf as PF
    from . import project as PJ
    p = Path(p)
    if not isinstance(line, str) or not line:
        raise OverlayError("give the line: a measure id or \"check\"")
    files, _bstamp = PF.brief_files(p)
    x = None
    if line != CHECK:
        x = _line_of(files, line)
        if x is None:
            raise OverlayError(f"the measures have no ticked line {line!r}")
    apts = PJ.apartments(p, sid)
    sc = PF.resolve_scope(scope, apts)
    if preview is not None:
        if not (isinstance(preview, dict) and isinstance(preview.get("apartment"), str) and isinstance(preview.get("design"), str)):
            raise OverlayError("preview must be {apartment, design}")
        _jid, apt, _k = J.parse_proposal(preview["design"])
        if apt != preview["apartment"]:
            raise OverlayError(f"{preview['design']} is a design of {apt}, not of {preview['apartment']}")
    extra = {}
    if draft:
        if not isinstance(draft, str):
            raise OverlayError("draft must be an apartment id")
        dv = PF._draft_values(p, sid, draft)
        if isinstance(dv, dict):
            extra[draft] = dv
    stamp_id = PF.tools_stamp_id(queue)
    st_apts = DS.read_state(p, sid).get("apartments") or {}
    by_id = {a["id"]: a for a in apts}
    aps = [PF._apartment_state(p, sid, by_id[a], st_apts, stamp_id, extra, preview, queue) for a in sc["apartments"]]
    designs = {ap["apartment"]: design_of(p, sid, ap) for ap in aps if ap["state"] == "ok"}
    unit, target, title = "", None, CHECK_TITLE
    if x is not None:
        rule = PF.rules().get(x.get("id")) if x.get("id") else None
        unit = (rule or {}).get("unit", "")
        target = PF.row_target(x, unit)
        title = (PU.shown_title(DF.label(x), x.get("title")) or DF.label(x)).rstrip(".")
    has = line in OVERLAY
    out_apts, items, issues = apartments_of(line, aps, designs, x, target, files, geometry=has)
    drawn, focus = split_focus(items) if has else ([], [])
    out = {"format": FORMAT, "subdivision": sid, "line": line, "title": title, "overlay": has, "scope": sc, "target": target, "unit": unit,
           "apartments": out_apts, "items": drawn, "focus": focus, "issues": issues[:MAX_ISSUES] if not has else issues,
           "legend": legend_words(title, line, out_apts, issues),
           "computing": sum(1 for ap in aps if ap["state"] == "computing" or ap.get("computing")) + (stamp_id is None and queue),
           "stale": sum(1 for ap in aps if ap["stale"]), "tools": stamp_id}
    T.beside(out, "legend")
    if line in ACCESS:
        # the ways from the entrance of every design the row counts, as the Archive draws them
        counted = {e["apartment"] for e in out_apts if e["state"] == "ok"}
        acc = {a: access_of(d) for a, d in sorted(designs.items()) if d is not None and a in counted}
        out["access"] = {a: x for a, x in acc.items() if x}
    return out


# ------------------------------------------------------------------------------------- S5: the editor's draft --

def edit_overlay(apartment: str, values: dict, plan: dict, brief: dict, check: dict | None, files: dict, seq=None) -> dict:
    """The draft's items of every row with an overlay (contract `EditOverlay`), from the values and the check of the
    draft just computed: per row id ("check" and every ticked measures line with an overlay) {title, value, words,
    mark, items, focus, issues}."""
    from stc.floorplan import designfiles as DF
    from stc.floorplan import tools as TL
    from . import perf as PF
    d = Design(apartment, "draft", values, plan, brief, check, draft=True)
    lines = {}
    rows = [(CHECK, None)] + [(DF.label(x), x) for x in DF.ticked(files, "measures") if DF.label(x) in OVERLAY]
    for lid, x in rows:
        target, title = None, CHECK_TITLE
        if x is not None:
            title = (PU.shown_title(lid, x.get("title")) or lid).rstrip(".")
            rule = PF.rules().get(x.get("id")) if x.get("id") else None
            target = PF.row_target(x, (rule or {}).get("unit", ""))
            where, _ = TL.measure_line(values, x)
            if where != "measures":
                lines[lid] = {"title": title, "value": None, "words": None, "mark": "none", "items": [], "focus": [], "issues": []}
                continue
        head, sv = apartment_value(lid, d)
        mk = apartment_mark(lid, d, target)
        spec = strip_spec(lid) if lid != CHECK else None
        val = head if lid == CHECK else sv
        xs, its = issues_of(lid, d, target, files, geometry=True, mark=mk)
        drawn, focus = split_focus(its)
        lines[lid] = {"title": title, "value": val, "words": value_words(spec, val), "mark": mk, "items": drawn, "focus": focus, "issues": xs}
    return {"seq": seq, "apartment": apartment, "lines": lines}


# --------------------------------------------------------------------------------------- S6: numbers.md --

def issue_lines(ans: dict, limit: int = 12) -> list[str]:
    """The issues of each row of an answer of `performance` in words (the orchestrator's `numbers.md`): one paragraph
    per row with issues, `F1-05 Kitchen: ...`, at most `limit` per row and how many more."""
    out = []
    rows = ([ans["check"]] if ans.get("check") else []) + [r for r in ans.get("rows") or [] if r.get("issues")]
    for r in rows:
        xs = r.get("issues") or []
        if not xs:
            continue
        total = r.get("issues_total", len(xs))
        words = "; ".join(f"{i['apartment']} {i['words']}" for i in xs[:limit])
        more = total - min(limit, len(xs))
        title = (r.get("title") or r.get("id") or "").rstrip(".")
        out.append(f"- **{title}** ({total}): {words}" + (f"; and {more} more" if more > 0 else ""))
    return out
