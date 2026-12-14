"""How many grid squares a room needs (H187, T021): the helper tool `cells` of a run folder and `stc floorplan cells`.

A design agent draws rooms as whole grid squares of 0.625 m, but the minimums of `criteria.md` hold for the floor inside
the walls (AP49, AP50): every wall is a panel of 0.15 m centred on its grid line, so a room of `a x b` squares walled on
every side has a floor of `(a G - t)(b G - t)` and a clear width of `min(a, b) G - t`. This module answers three
questions in a few lines, free and without writing anything:

1. a room type (and the apartment type of the brief): the minimums in force and the smallest rectangles of whole squares
   that meet them, walled on every side;
2. an area (and a width): the smallest rectangles whose floor inside the walls is at least that;
3. a rectangle `5x8`: its floor and clear width inside the walls and the room types whose minimums it meets.

With a room type it also names the smallest rectangles in which the furniture program places every piece (H193), from the
table `furniture_sizes.json` that `tools/furniture_sizes.py` computes once by running the furnisher over rectangles.

It uses the same code as the check, so the two cannot disagree: the numbers come from the effective rule set of the
design files (`tools.effective_ruleset`, after H187 the numbers of the lines), and a rectangle is judged by compiling the
rule set's own size rules (R2 minimum area, R3 minimum width, R6 elongation) and evaluating them with the rule engine on
the rectangle's clear measures (the wall allowance of `stc.plan2`). A zone type of `zones.md` (a loggia) is measured as
the zone check measures it, on the grid squares (`zones.judge`).
"""
from __future__ import annotations

import copy
import math
import re

from .. import plan2 as P
from . import designfiles as DF
from . import zones as Z

G = P.G
SIZE_RULES = ("R2", "R3", "R6")
# the names an agent may type for the nine room types (the words of criteria.md and of the vendored type names)
NAMES = {
    "living room": "Living room", "living": "Living room", "studio": "Studio", "bedroom": "Bedroom",
    "children's room": "Children", "childrens room": "Children", "children room": "Children", "children": "Children",
    "child's room": "Children", "childs room": "Children", "kids room": "Children",
    "separate kitchen": "Kitchen", "kitchen": "Kitchen", "closed kitchen": "Kitchen",
    "open kitchen zone": "Open kitchen", "open kitchen": "Open kitchen",
    "bathroom": "Bathroom", "bath": "Bathroom", "wc": "WC", "toilet": "WC", "hall": "Corridor", "corridor": "Corridor",
}
SHOWN = {"Living room": "Living room", "Studio": "Studio", "Bedroom": "Bedroom", "Children": "Children's room",
         "Kitchen": "Separate kitchen", "Open kitchen": "Open kitchen zone", "Bathroom": "Bathroom", "WC": "WC", "Corridor": "Hall"}
TYPES9 = list(SHOWN)
NOTE = ("Walled on every side. A side without a wall (a room line, e.g. to an open kitchen) gains half a panel "
        "(0.075 m) of floor; a room that is no rectangle is measured by `python tools/measure.py`.")
RECT_RE = re.compile(r"^\s*(\d+)\s*[xX×*]\s*(\d+)\s*$")
MAX_SIDE = 40          # squares (25 m): no rectangle beyond is named


def apt_n(v) -> int | None:
    """1 to 5 from '3r', '3', 3, '3 rooms'; None otherwise."""
    m = re.match(r"^\s*([1-5])", str(v)) if v is not None else None
    return int(m.group(1)) if m else None


def room_type_of(name: str) -> str | None:
    s = " ".join(str(name or "").replace("’", "'").strip().casefold().split())
    if s in NAMES:
        return NAMES[s]
    for k, v in NAMES.items():           # the vendored names typed exactly ("Children", "Open kitchen", "Corridor")
        if v.casefold() == s:
            return v
    return None


class Sizes:
    """The size rules of one effective rule set, compiled once: `limits(t)` and `meets(t, a, b)`."""

    def __init__(self, rs: dict):
        from ..evals import rules as R
        from . import tools as TL
        self.rs = rs
        self.ruleset = rs["ruleset"]
        self.panel = TL.panel_of(rs)
        valid = set(rs.get("valid") or [])
        self.by = {r["rule"]: r for r in rs["rules"] if r["rule"] in SIZE_RULES and r["rule"] in valid}
        rules = []
        for r in self.by.values():
            r = copy.deepcopy(r)
            r.pop("overlay", None)
            rules.append(r)
        self.compiled = R.compile_ruleset({"ruleset": "cells", "rules": rules, "valid": sorted(self.by), "gate": []}) if rules else None
        r1 = next((r for r in rs["rules"] if r["rule"] == "R1"), None)
        if r1 is None:
            from ..evals import rulesets as RS
            r1 = RS.library_rule("R1", 2)
        self.r1 = r1.get("args") or {}
        self.apt = None         # H192: the apartment type ("3r") a size per apartment type is read for

    def _one(self, v):
        """A value of `by_room_type`, the apartment's own where it differs by apartment type (H192)."""
        if isinstance(v, dict) and "by_apt_type" in v:
            return v["by_apt_type"].get(self.apt) if self.apt else max(v["by_apt_type"].values())
        return v

    def types_of(self, n: int | None) -> list[str]:
        """The room types an apartment of `n` rooms has or may have (R1: required, at most once, the kitchens)."""
        if n is None:
            return list(TYPES9)
        k = f"{n}r"
        have = set((self.r1.get("required") or {}).get(k) or []) | set((self.r1.get("optional_at_most_once") or {}).get(k) or [])
        have |= set(self.r1.get("kitchen_types") or [])
        return [t for t in TYPES9 if t in have]

    def limits(self, t: str) -> dict:
        """{area_m2, width_m, width_grids, aspect}: the minimums in force for the room type `t` (None where no rule holds)."""
        out = {"area_m2": None, "width_m": None, "width_grids": None, "aspect": None}
        r2, r3, r6 = self.by.get("R2"), self.by.get("R3"), self.by.get("R6")
        if r2 is not None:
            p = r2["param"]
            out["area_m2"] = self._one((p.get("by_room_type") or {}).get(t)) if isinstance(p, dict) else p
        if r3 is not None:
            p = r3["param"]
            w = self._one((p.get("by_room_type") or {}).get(t)) if isinstance(p, dict) else p
            if w is not None:
                out["width_grids"] = w
                out["width_m"] = round(w * G, 6) if r3.get("unit") == "grids" else w
        if r6 is not None:
            ap = (r6.get("applies_to") or {}).get("room_types")
            if ap is None or t in ap:
                out["aspect"] = r6["param"]
        return out

    def clear(self, a: int, b: int) -> dict:
        """The clear measures of a rectangle of `a x b` squares walled on every side (the panel of the rule set)."""
        h = self.panel / G
        wa, wb = a - h, b - h
        return {"clear_area_m2": round(wa * wb * G * G, 6), "clear_width_grids": round(min(wa, wb), 6),
                "clear_width_m": round(min(wa, wb) * G, 6), "clear_aspect": round(max(wa, wb) / min(wa, wb), 6),
                "clear_rect_m": [round(wa * G, 6), round(wb * G, 6)]}

    def judge(self, t: str, a: int, b: int) -> dict:
        """{rule: status} of the size rules for one room of type `t` of `a x b` squares, by the rule engine."""
        if self.compiled is None:
            return {}
        c = self.clear(a, b)
        base = "Kitchen" if t == "Open kitchen" else t
        room = {"char": "a", "type": base, "cells": a * b,
                "plan2": dict(c, type=base, kitchen_kind=("open" if t == "Open kitchen" else ("closed" if t == "Kitchen" else None)))}
        res = self.compiled.evaluate({"rooms": [room], "apartment": {"type": self.apt} if self.apt else {}})
        return {k: v["status"] for k, v in res["rules"].items()}

    def meets(self, t: str, a: int, b: int) -> bool:
        return all(s in ("pass", "not_applicable") for s in self.judge(t, a, b).values())


def smallest(ok, start: int = 1) -> list[tuple[int, int]]:
    """The smallest rectangles `(a, b)`, a <= b, for which `ok(a, b)` holds: for each narrow side a the shortest long side
    b; a narrow side whose shortest b fails a later bound (an elongation) is skipped. Stops at the square."""
    out = []
    for a in range(max(1, start), MAX_SIDE + 1):
        b = next((b for b in range(a, MAX_SIDE + 1) if ok(a, b)), None)
        if b is None:
            if out:
                break
            continue
        if out and b > out[-1][1]:
            continue
        if out and b == out[-1][1]:
            continue
        out.append((a, b))
        if b == a:
            break
    return out


def _m2(x) -> str:
    return f"{x:g} m²"


def _m(x) -> str:
    return f"{x:g} m"


def _rects(rs_) -> str:
    return ", ".join(f"{a} x {b}" for a, b in rs_) + " squares or larger" if rs_ else "no rectangle of up to 40 squares a side"


_FURNITURE: dict = {}


def furniture_sizes_file(furniture_set: str | None = None):
    """The table of a furniture set (H204): `furniture_sizes.json` next to this file for `pinned`, else
    `furniture_sizes.<set>.json`; both made by tools/furniture_sizes.py (`--furniture-set`)."""
    from pathlib import Path
    from . import tools as TL
    fs = TL.furniture_set_in_use(furniture_set)
    return Path(__file__).with_name("furniture_sizes.json" if fs == "pinned" else f"furniture_sizes.{fs}.json")


def furniture_sizes(furniture_set: str | None = None) -> dict | None:
    """The table of tools/furniture_sizes.py for the furniture set (default the set in use, `tools.furniture_set_in_use`;
    `furniture_sizes_file`), read once per set; None without it."""
    from . import tools as TL
    fs = TL.furniture_set_in_use(furniture_set)
    key = "doc" if fs == "pinned" else f"doc:{fs}"
    if key not in _FURNITURE:
        import json
        p = furniture_sizes_file(fs)
        try:
            _FURNITURE[key] = json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None
        except (OSError, ValueError):
            _FURNITURE[key] = None
    return _FURNITURE[key]


def _sizes(rs_, k: int = 3) -> str:
    return " or ".join(f"{a} x {b}" for a, b in rs_[:k])


def furniture_text(t: str, n: int | None) -> tuple[str | None, dict | None]:
    """Where the furniture program places every piece of room type `t` (H193): the smallest rectangles of the table,
    with the door at a corner and in the middle of the wall opposite the window wall; `a x b` is `a` squares along the
    window wall. None when the table lacks the type (or there is no table)."""
    doc = furniture_sizes()
    apt = f"{n}r" if n else "3r"
    row = ((doc or {}).get("sizes") or {}).get(apt, {}).get(t)
    if not row:
        return None, None
    c, m = row.get("corner") or {}, row.get("middle") or {}
    mx = doc.get("max_side")
    if not c.get("smallest") and not m.get("smallest"):
        return (f"furniture: the furniture program places every piece in no rectangle of up to {mx} x {mx} squares "
                "(test room: a window wall, the door opposite)"), row
    parts = []
    if c.get("smallest"):
        parts.append(f"{_sizes(c['smallest'])} with the door at a corner")
    if m.get("smallest"):
        parts.append(f"{_sizes(m['smallest'])} with the door in the middle of its wall")
    else:
        parts.append(f"with the door in the middle of its wall no rectangle up to {mx} x {mx}")
    unstable = [k for k, v in {**(c.get("stable") or {}), **(m.get("stable") or {})}.items() if not v]
    tail = " (some larger rectangles fail again: check the plan)" if unstable else ""
    where = "" if n else " (a 3-room apartment)"
    return (f"furniture{where}: every piece placed from {'; '.join(parts)} (squares along the window wall x deep, the door "
            f"opposite the window wall){tail}"), row


def for_type(sz: Sizes, t: str, n: int | None) -> dict:
    lim = sz.limits(t)
    rects = smallest(lambda a, b: sz.meets(t, a, b))
    want = []
    if lim["area_m2"] is not None:
        want.append(f"at least {_m2(lim['area_m2'])}")
    if lim["width_m"] is not None:
        want.append(f"{_m(lim['width_m'])} wide")
    words = " and ".join(want) + " inside the walls" if want else "no minimum area or width in force (min-room-area and min-room-width not ticked)"
    if lim["aspect"] is not None:
        words += f", at most {lim['aspect']:g} times as long as wide"
    where = f" in a {n}-room apartment" if n else ""
    ft, frow = furniture_text(t, n)
    return {"type": t, "name": SHOWN[t], "apartment_rooms": n, "limits": lim, "rectangles": [list(r) for r in rects],
            "furniture": ({d: (frow.get(d) or {}).get("smallest") for d in ("corner", "middle")} if frow else None),
            "text": f"{SHOWN[t]}{where}: {words}: {_rects(rects) if want or lim['aspect'] is not None else 'any size'}"
                    + (f"; {ft}" if ft else "")}


def for_zone(zt: dict, name: str) -> dict | None:
    t = Z.type_named(zt, name) if zt else None
    if t is None:
        return None
    d, a = t.get("min_depth_m"), t.get("min_area_m2")

    def ok(x, y):
        return (d is None or min(x, y) * G >= d - 1e-9) and (a is None or x * y * G * G >= a - 1e-9)
    rects = smallest(ok) if (d is not None or a is not None) else []
    want = [w for w in ((f"at least {_m(d)} deep" if d is not None else None), (f"at least {_m2(a)} in area" if a is not None else None)) if w]
    text = (f"{t.get('name') or name} (a zone of zones.md, measured on the grid squares, no wall allowance): "
            + (" and ".join(want) + ": " + _rects(rects) if want else "no size in its line"))
    if not t.get("ticked", True):
        text += " (its line is not ticked: the zone type is not in force)"
    return {"zone": t.get("id"), "name": t.get("name") or name, "min_depth_m": d, "min_area_m2": a, "rectangles": [list(r) for r in rects], "text": text}


def for_area(sz: Sizes, area: float, width: float | None) -> dict:
    def ok(a, b):
        c = sz.clear(a, b)
        return c["clear_area_m2"] >= area - 1e-9 and (width is None or c["clear_width_m"] >= width - 1e-9)
    rects = smallest(ok)
    want = f"at least {_m2(area)}" + (f" and {_m(width)} wide" if width is not None else "")
    return {"area_m2": area, "width_m": width, "rectangles": [list(r) for r in rects],
            "text": f"{want} inside the walls: {_rects(rects)}"}


def for_rect(sz: Sizes, a: int, b: int, n: int | None, zt: dict | None) -> dict:
    c = sz.clear(a, b)
    fits = [t for t in sz.types_of(n) if sz.compiled is not None and sz.meets(t, a, b)]
    zones = []
    for t in Z.in_force(zt) if zt else []:
        d, ar = t.get("min_depth_m"), t.get("min_area_m2")
        if (d is None or min(a, b) * G >= d - 1e-9) and (ar is None or a * b * G * G >= ar - 1e-9):
            zones.append(t.get("name") or t["id"])
    where = f" of a {n}-room apartment" if n else ""
    text = (f"{a} x {b} squares ({a * G:g} m x {b * G:g} m on the grid lines): {_m2(round(c['clear_area_m2'], 2))} inside the walls, "
            f"{_m(round(c['clear_width_m'], 3))} clear width, {round(c['clear_aspect'], 2):g} times as long as wide. "
            + (f"Meets the minimums of the room types{where}: {', '.join(SHOWN[t] for t in fits)}." if fits else
               f"Meets the minimums of no room type{where}.")
            + (f" As a zone (on the grid squares): {', '.join(zones)}." if zones else ""))
    return {"squares": [a, b], "clear": c, "room_types": fits, "zones": zones, "text": text}


def answer(what: str | None, *, files: dict | None = None, brief: dict | None = None, apt: str | None = None,
           area: float | None = None, width: float | None = None, zt: dict | None = None) -> dict:
    """The answer of the tool as {lines: [text], items: [...], ruleset, note}; never raises for a name or a number it
    cannot read (the line says so)."""
    from . import tools as TL
    files = files if files is not None else DF.load(DF.master_dir())
    sz = Sizes(TL.effective_ruleset(files))
    n = apt_n(apt) if apt is not None else apt_n((brief or {}).get("apartment_type"))
    sz.apt = f"{n}r" if n else None
    out = {"ruleset": sz.ruleset, "panel_m": sz.panel, "grid_m": G, "apartment_rooms": n, "items": [], "lines": [], "note": NOTE}
    if apt is not None and n is None:
        out["lines"].append(f"'{apt}' is no apartment type the tools know (1r to 5r); every room type is listed.")

    def add(item):
        out["items"].append(item)
        out["lines"].append(item["text"])
    if area is not None:
        if not (area > 0) or math.isinf(area):
            out["lines"].append(f"an area of {area:g} m² cannot be met by a rectangle; give a positive number")
        elif width is not None and not (width > 0):
            out["lines"].append(f"a width of {width:g} m cannot be met; give a positive number")
        else:
            add(for_area(sz, area, width))
    elif what is None or not str(what).strip():
        for t in sz.types_of(n):
            add(for_type(sz, t, n))
        for t in Z.in_force(zt) if zt else []:
            z = for_zone(zt, t.get("name") or t["id"])
            if z:
                add(z)
    elif RECT_RE.match(str(what)):
        a, b = (int(x) for x in RECT_RE.match(str(what)).groups())
        if a < 1 or b < 1:
            out["lines"].append(f"'{what}': a rectangle needs at least 1 square a side")
        else:
            add(for_rect(sz, min(a, b), max(a, b), n, zt))
    else:
        t = room_type_of(what)
        if t is not None:
            add(for_type(sz, t, n))
            if n is not None and t not in sz.types_of(n):
                out["lines"].append(f"(a {n}-room apartment has no {SHOWN[t].lower()} by the line programme-rooms)")
        else:
            z = for_zone(zt, what)
            if z is not None:
                add(z)
            else:
                known = ", ".join(SHOWN[t] for t in TYPES9) + "".join(f", {t.get('name')}" for t in (Z.in_force(zt) if zt else []) if t.get("name"))
                out["lines"].append(f"'{what}' is no room type or zone type the tools know. Known: {known}. "
                                    "Or give an area (`--area 12`) or a rectangle of squares (`5x8`).")
    return out


def text(ans: dict) -> str:
    return "\n".join(ans["lines"] + [ans["note"]]) + "\n"


# ----------------------------------------------------------------------------------------------- up front (H202) ---
# The fast task names, before the first drawing, the sizes the tools accept for the room types of the brief (the same
# sources as the check's failure messages: the size rules of the effective rule set and `furniture_sizes.json`), and one
# line of arithmetic: the facade squares against the rooms that need the facade. Nothing is typed by hand, so a changed
# rule set or furniture table changes the table without a code change.

def facade_squares(brief: dict) -> dict:
    """{side: squares} of the facade edges of the brief (edge kind `facade`), and the total."""
    by = {}
    for e in brief.get("edges") or []:
        if e.get("kind") == "facade":
            by[e.get("side")] = by.get(e.get("side"), 0) + abs(int(e.get("to", 0)) - int(e.get("from", 0)))
    return {"by_side": by, "total": sum(by.values())}


def window_rule(rs: dict) -> dict | None:
    """The window rule in force (R7: room types and the facade squares each needs), None when it is not in force."""
    valid = set(rs.get("valid") or [])
    r7 = next((r for r in rs["rules"] if r["rule"] == "R7" and r["rule"] in valid), None)
    if r7 is None:
        return None
    return {"types": list((r7.get("applies_to") or {}).get("room_types") or []), "squares": int(r7.get("param") or 0)}


def width_squares(sz: "Sizes", t: str) -> int | None:
    """The fewest whole squares across that meet the minimum width of room type `t` walled on both sides, None without one."""
    lim = sz.limits(t)
    if lim["width_m"] is None:
        return None
    return next((a for a in range(1, MAX_SIDE + 1) if sz.clear(a, a)["clear_width_m"] >= lim["width_m"] - 1e-9), None)


def upfront(files: dict, brief: dict) -> dict:
    """The sizes table and the facade arithmetic of the fast task (H202): {rows: [{type, name, count, minimum, corner,
    middle}], facade, window_rooms: [{type, count, squares}], need_squares, spare_squares, lines}."""
    from . import tools as TL
    rs = TL.effective_ruleset(files)
    sz = Sizes(rs)
    n = apt_n(brief.get("apartment_type"))
    sz.apt = f"{n}r" if n else None
    req = list((sz.r1.get("required") or {}).get(f"{n}r") or []) if n else []
    doc = furniture_sizes() or {}
    fs = (doc.get("sizes") or {}).get(f"{n}r" if n else "3r", {})
    rows = []
    for t in sz.types_of(n):
        cnt = req.count(t)
        cnt_txt = str(cnt) if cnt else ("1 (one kitchen, open or separate)" if t in (sz.r1.get("kitchen_types") or []) else "0 or 1")
        rects = smallest(lambda a, b, t=t: sz.meets(t, a, b))
        lim = sz.limits(t)
        f = fs.get(t) or {}
        rows.append({"type": t, "name": SHOWN[t], "count": cnt_txt,
                     "minimum": [list(r) for r in rects] if (lim["area_m2"] is not None or lim["width_m"] is not None) else [],
                     "corner": (f.get("corner") or {}).get("smallest"), "middle": (f.get("middle") or {}).get("smallest")})
    fac = facade_squares(brief)
    wr = window_rule(rs)
    win, need = [], 0
    if wr:
        for t in dict.fromkeys(req):
            if t in wr["types"]:
                k = req.count(t)
                w = max(width_squares(sz, t) or 0, wr["squares"])
                win.append({"type": t, "name": SHOWN[t], "count": k, "squares": w})
                need += k * w
    rx = lambda v: " or ".join(f"{a} x {b}" for a, b in v[:4]) if v else "-"
    lines = ["| Room | how many | smallest size (squares) | furniture, door at a corner | furniture, door in the middle |", "|---|---|---|---|---|"]
    for r in rows:
        lines.append(f"| {r['name']} | {r['count']} | {rx(r['minimum'])} | {rx(r['corner'])} | {rx(r['middle'])} |")
    side_txt = ", ".join(f"{k} {v}" for k, v in sorted(fac["by_side"].items())) or "none"
    if win:
        need_txt = " + ".join(f"{w['count']} {w['name'].lower()}{'s' if w['count'] > 1 else ''} x {w['squares']}" for w in win)
        arith = (f"This brief has {fac['total']} facade squares ({side_txt}). The rooms that need a window take at least their width "
                 f"on the facade: {need_txt} = {need} squares, so {fac['total'] - need} spare.")
    else:
        arith = f"This brief has {fac['total']} facade squares ({side_txt}); no window rule is in force."
    return {"rows": rows, "facade": fac, "window_rooms": win, "need_squares": need, "spare_squares": fac["total"] - need,
            "ruleset": sz.ruleset, "furniture_table": {k: doc.get(k) for k in ("made", "tools_stamp")}, "table": lines, "arithmetic": arith}


def upfront_text(files: dict, brief: dict) -> str:
    """The section of the fast task (H202)."""
    u = upfront(files, brief)
    return ("## Room sizes the tools accept (read before you draw)\n\n"
            "In grid squares of 0.625 m. Smallest size: the smallest rectangles that meet the minimum area and width inside the walls. "
            "Furniture: `a x b` is a squares along the wall opposite the door (the window wall) by b squares deep; from these sizes up "
            "the furniture program places every piece (an open kitchen also fits a little smaller). A room smaller than both fails the check.\n\n"
            + "\n".join(u["table"]) + "\n\n"
            "Do this sum first: " + u["arithmetic"] + " With 0 or 1 spare, rooms on the facade cannot be wider than their minimum there, "
            "so stack the rest behind them; below 0 the facade is too short unless a room at the end of a facade runs on along a wall "
            "beside it. If no plan can meet every line, say which lines collide in `message` and hand in your best attempt.\n")
