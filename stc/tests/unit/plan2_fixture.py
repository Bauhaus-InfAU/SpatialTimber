"""The shared cases of the plan's model M2 (docs/open_walls.md section 1; `src/stc/plan2.py` and
`apps/studio/web/src/studio/plan2.ts`; package P0, handover H115): one JSON file both languages read,
`apps/studio/web/tests/fixtures/plan2/cases.json`. `tests/unit/test_plan2.py` writes it when it is missing and otherwise
checks that it equals what `build()` makes now; `apps/studio/web/tests/plan2.test.ts` checks that the page's model gives the
same answers.

- `plans`: plans with their outline rows; each answered with `malformed` (the readable-plan check), and when its form
  is readable `written` (read and written back), `lifted` (`lift@1`, null where the plan holds no Open kitchen),
  `view` (the lifted plan's rooms, doors, point doors, openings, free walls, segments and drawn lines) and `clear` (the
  clear room of every room of the lifted plan, AP49, at the tools' panel `panel_m`, at 0 and at 0.1 m). The plans: the
  toy plan of open_walls.md 1.3; the architect's J22-A and J27-A of F1-05 (H113, `scratch/H113/*.layout.json`, copied here);
  the plan P1 today and its readings (a), (b) and (d) of H111 as format 2 plans (grid and legend from
  `tests/fixtures/plan2/P1.layout.json`, its doors in their 2-cell form); hand-made plans for doors of 1, 2 and 3 sides, an L-shaped opening with a
  wall left beside it, free walls (an island, a cross, an L chain, one hanging from the outline), a free wall cutting a
  room in two, an archive drawing's stored form (a point door, "?entrance"); and plans broken on purpose in every way
  the format 2 part of `malformed` names; a zone type (Loggia) with a free wall.
- `settle`: a plan, sides set to a state (`with_states`) and the cells a step swept, answered with the plan after
  `settle` and its notes (the identity rule of EDITOR2.md 2.4: closing, opening, deleting, sweeping, ties).
- `paths`: J22-A to J27-A by wall chains (EDITOR2.md section 5), step by step; the end equals J27-A lifted (by room
  type in every cell, the room lines and the doors; `test_plan2.py`).
- `mirror`: plans mirrored inside their frame.
"""
from __future__ import annotations

import copy
import json
from pathlib import Path

from stc import config
from stc import plan2 as P

OUT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "plan2" / "cases.json"
P1_LAYOUT = Path(__file__).resolve().parents[1] / "fixtures" / "plan2" / "P1.layout.json"
ZONES = ["Loggia"]
CLEAR_PANELS = (P.PANEL_M, 0, 0.1)      # the clear room (AP49) at the tools' panel, at 0 (the cells) and at 100 mm


def rows_of(plan: dict) -> list:
    return ["".join("#" if ch == "#" else "." for ch in r) for r in plan["grid"]]


def door(room, frm, ats, **extra):
    return [dict({"room": room, "from": frm, "at": list(a)}, **extra) for a in ats]


# ── the plans ──

TOY = {"grid": ["kkaaaa", "kkaaaa", "hhhhbb", "hhhhbb"],
       "legend": {"a": "Living room", "k": "Kitchen", "h": "Corridor", "b": "Bedroom"},
       "doors": door("h", "entrance", [(0.5, 0), (1.5, 0)]) + door("a", "h", [(2.5, 2), (3.5, 2)]) + door("b", "h", [(4, 0.5), (4, 1.5)]),
       "open": [{"rooms": ["a", "k"], "at": [2, 2.5]}, {"rooms": ["a", "k"], "at": [2, 3.5]}],
       "walls": [{"room": "a", "at": [4, 3.5]}]}

J22 = {"shape_id": "S4-F1-05", "variant": "J22-A", "concept": None,
       "legend": {"a": "Studio", "b": "Bathroom", "c": "Kitchen"},
       "grid": ["bbbbaaaa"] * 4 + ["aaaaaaaa"] * 4 + ["ccccaaaa"] * 4,
       "doors": door("b", "a", [(4, 10.5), (4, 9.5)]) + door("c", "a", [(4, 1.5), (4, 2.5)]) + door("a", "entrance", [(4.5, 12), (5.5, 12)]),
       "adapted_from": "archive:06c13aa717dedf0c08e3ac7406bca959901fda3cd9b9a6054978b4631406adf5:id"}

J27 = {"shape_id": "S4-F1-05", "variant": "J27-A", "concept": "Edited by the architect.",
       "legend": {"s": "Studio", "b": "Bathroom", "o": "Open kitchen"},
       "grid": ["ssssssss"] * 3 + ["sssssbbb"] * 4 + ["sssssooo"] * 5,
       "doors": door("b", "s", [(6.5, 9), (7.5, 9)], hinge="high") + door("s", "entrance", [(5.5, 12), (6.5, 12)], hinge="high"),
       "adapted_from": "J22/F1-05/A"}


def p1() -> dict:
    """The plan P1 (grid and legend of `tests/fixtures/plan2/P1.layout.json`), its point doors in their 2-cell form and a
    designer entrance on the app door sides (as H111's probe and sketches)."""
    lay = json.loads(P1_LAYOUT.read_text(encoding="utf-8"))
    doors = (door("b", "h", [(4.5, 14), (5.5, 14)]) + door("c", "h", [(6.5, 14), (7.5, 14)]) + door("t", "h", [(4, 12.5), (4, 13.5)])
             + door("l", "h", [(4.5, 10), (5.5, 10)]) + door("h", "entrance", [(10.5, 10), (11.5, 10)]))
    return {"grid": list(lay["grid"]), "legend": dict(lay["legend"]), "doors": doors}


def _between(m, pairs):
    """Interior sides whose two cells' rooms are one of the pairs."""
    out = []
    for s in m.sides():
        a, b = P.cells_of(s)
        if {m.at(a), m.at(b)} in [set(p) for p in pairs] and P.OUT not in (m.at(a), m.at(b)):
            out.append(s)
    return out


def p1_readings(today: dict) -> dict:
    """H111's readings as format 2 plans: (a) the hall open to the living room and the kitchen (no door into the living
    room); (b) a 2.5 m opening from the hall beside a 1.25 m wall, the kitchen keeping a 1.25 m wall on the living side;
    (d) (a) with a cabinet wall of 2.5 m in the hall and a kitchen island of 1.875 m in the living room."""
    no_l = dict(today, doors=[d for d in today["doors"] if d["room"] != "l"])
    lifted = P.lift(no_l)
    m = P.read(lifted)
    a = P.write(P.with_states(m, {"open": _between(m, [("h", "l"), ("h", "k")])}))
    b = P.write(P.with_states(m, {"open": P.sides_between((4, 10), (8, 10)), "wall": P.sides_between((6, 8), (6, 10))}))
    d = P.write(P.with_states(P.read(a), {"wall": P.sides_between((5, 11), (9, 11)) + P.sides_between((6, 5), (9, 5))}))
    return {"a": a, "b": b, "d": d}


DOORS_123 = {"grid": ["aaabbb", "aaabbb", "hhhhhh", "hhhhhh"],
             "legend": {"a": "Bedroom", "b": "Children", "h": "Corridor"},
             "doors": door("h", "entrance", [(0.5, 0), (1.5, 0)]) + door("a", "h", [(0.5, 2)]) + door("a", "h", [(2.5, 2)])
             + door("b", "h", [(3.5, 2), (4.5, 2), (5.5, 2)]) + door("b", "a", [(3, 3.5)], hinge="high", opens="from")}

L_OPEN = {"grid": ["llllkk", "llllkk", "llllll", "llllll"],
          "legend": {"l": "Living room", "k": "Kitchen"},
          "doors": door("l", "entrance", [(0.5, 0), (1.5, 0)]),
          "open": [{"rooms": ["k", "l"], "at": [4, 2.5]}, {"rooms": ["k", "l"], "at": [4, 3.5]}, {"rooms": ["k", "l"], "at": [4.5, 2]}]}

FREE = {"grid": ["llllllll"] * 6,
        "legend": {"l": "Living room"},
        "doors": door("l", "entrance", [(0.5, 0), (1.5, 0)]),
        "walls": [{"room": "l", "at": list(P.at_of(s))} for s in
                  P.sides_between((2, 3), (4, 3)) + P.sides_between((3, 2), (3, 4))      # a cross (an island)
                  + P.sides_between((6, 3), (6, 1)) + P.sides_between((6, 1), (7, 1))    # an L chain
                  + P.sides_between((1, 6), (1, 5))]}                                    # hanging from the outline

CUT = {"grid": ["aaaa", "aaaa", "aaaa"], "legend": {"a": "Studio"},
       "doors": door("a", "entrance", [(0.5, 0), (1.5, 0)]),
       "walls": [{"room": "a", "at": list(P.at_of(s))} for s in P.sides_between((0, 1), (4, 1))]}

LOGGIA = dict(TOY, legend={"a": "Living room", "k": "loggia", "h": "Corridor", "b": "Bedroom"},
              walls=[{"room": "k", "at": [1, 3.5]}, {"room": "a", "at": [4, 3.5]}])

ARCHIVE_FORM = {"grid": ["##aaab", "##aaab", "ccccbb", "ccccbb"],
                "legend": {"a": "Living room", "b": "Bedroom", "c": "Open kitchen"},
                "doors": [{"room": "c", "from": "?entrance", "at": [0.5, 2]}, {"room": "b", "from": "a", "at": [5, 3]},
                          {"room": "a", "from": "c", "at": [2.5, 2]}]}


def _canon(plan: dict) -> dict:
    """A plan with its lists in the order `write` gives them."""
    return P.write(P.read(plan))


def broken(toy: dict, p1_today: dict) -> list:
    """The toy plan (and P1 once) broken on purpose in every way the format 2 part of `malformed` names; a zone type (Loggia) with a free wall."""
    def add(name, base=toy, **ch):
        p = copy.deepcopy(base)
        for k, v in ch.items():
            if callable(v):
                v(p)
            else:
                p[k] = v
        return (name, p)

    op = lambda e: (lambda p: p.setdefault("open", []).append(e))      # noqa: E731
    wl = lambda e: (lambda p: p.setdefault("walls", []).append(e))     # noqa: E731
    dr = lambda e: (lambda p: p["doors"].append(e))                    # noqa: E731
    return [
        add("open on the outline", x=op({"rooms": ["a", "k"], "at": [0, 3.5]})),
        add("open inside one room", x=op({"rooms": ["a", "a"], "at": [3, 3.5]})),
        add("open naming other rooms", x=op({"rooms": ["a", "h"], "at": [4.5, 2]})),
        add("open naming a room the legend lacks", x=op({"rooms": ["a", "z"], "at": [5, 2.5]})),
        add("open not on a cell side", x=op({"rooms": ["a", "b"], "at": [5, 2]})),
        add("open listed twice", x=op({"rooms": ["k", "a"], "at": [2, 2.5]})),
        add("free wall between two rooms", x=wl({"room": "a", "at": [5.5, 2]})),
        add("free wall on the outline", x=wl({"room": "a", "at": [6, 2.5]})),
        add("free wall naming another room", x=wl({"room": "k", "at": [3, 2.5]})),
        add("free wall naming a room the legend lacks", x=wl({"room": "z", "at": [3, 2.5]})),
        add("free wall not on a cell side", x=wl({"room": "a", "at": [3.5, 3.5]})),
        add("a side open and a free wall", x=wl({"room": "a", "at": [2, 2.5]})),
        add("a side a door and open", x=op({"rooms": ["a", "h"], "at": [2.5, 2]})),
        add("door inside one room", x=dr({"room": "a", "from": "h", "at": [3, 3.5]})),
        add("door on the outline", x=dr({"room": "a", "from": "h", "at": [6, 3.5]})),
        add("door outside the apartment", base=p1_today, x=dr({"room": "l", "from": "k", "at": [11.5, 8]})),
        add("form: open not a list", open={"rooms": ["a", "k"], "at": [2, 2.5]}),
        add("form: an open entry with one room", open=[{"rooms": ["a"], "at": [2, 2.5]}]),
        add("form: walls not a list", walls="a"),
        add("form: a free wall entry without a room", walls=[{"at": [4, 3.5]}]),
    ]


def plan_cases() -> list:
    today = p1()
    rd = p1_readings(today)
    cases = [("toy plan (open_walls.md 1.3)", TOY), ("J22-A of F1-05", J22), ("J27-A of F1-05", J27),
             ("P1 today", today), ("P1 (a) the hall open to the living room and the kitchen", rd["a"]),
             ("P1 (b) partly open walls", rd["b"]), ("P1 (d) free-standing walls", rd["d"]),
             ("doors of 1, 2 and 3 sides, two doors between the same two rooms", DOORS_123),
             ("an L-shaped opening with a wall left beside it", _canon(L_OPEN)), ("free walls: a cross, an L chain, one from the outline", _canon(FREE)),
             ("a free wall cutting a room in two", CUT), ("an archive drawing's stored form (a point door, ?entrance)", ARCHIVE_FORM),
             ("a zone type of the brief (Loggia) with a free wall in it", LOGGIA)]
    out = [{"id": cid, "rows": rows_of(p), "plan": p} for cid, p in cases]
    out += [{"id": "broken: " + name, "rows": rows_of(p) if isinstance(p.get("grid"), list) else rows_of(TOY), "plan": p}
            for name, p in broken(TOY, today)]
    return out


def view(m) -> dict:
    return {"rooms": P.rooms(m), "doors": P.door_pieces(m), "point_doors": P.point_doors(m), "openings": P.openings(m),
            "free_walls": P.free_walls(m), "segments": P.segments(m), "lines": P.lines(m)}


def answer_plan(c: dict) -> dict:
    plan = c["plan"]
    out = {"malformed": P.malformed(c["rows"], plan, ZONES)}
    if P.form_problems(plan):
        return out
    out["written"] = P.write(P.read(plan))
    L = P.lift(plan)
    out["lifted"] = None if L is plan else L
    out["view"] = view(P.read(L))
    out["clear"] = [{"panel_m": pm, "rooms": P.clear_rooms(P.read(L), pm)} for pm in CLEAR_PANELS]
    return out


# ── settle (the identity rule) ──

def settle_cases() -> list:
    S = lambda *pts: [P.side_key(s) for a, b in zip(pts, pts[1:]) for s in P.sides_between(a, b)]   # noqa: E731
    two = {"grid": ["abbbb", "abbbb"], "legend": {"a": "Living room", "b": "Bedroom"}, "doors": door("a", "entrance", [(0.5, 0)])}
    halves = {"grid": ["aaaa", "aaaa"], "legend": {"a": "Studio"}, "doors": door("a", "entrance", [(0.5, 0), (1.5, 0)])}
    return [
        {"id": "a wall chain closes a room (J22-A, EDITOR2.md 2.4: the studio keeps 37 cells)", "plan": J22,
         "set": {"wall": S((5, 0), (5, 9), (8, 9))}, "swept": []},
        {"id": "a free wall that closes nothing", "plan": TOY, "set": {"wall": S((3, 3), (4, 3))}, "swept": []},
        {"id": "opening a wall piece changes no room", "plan": TOY, "set": {"open": S((4, 2), (5, 2))}, "swept": []},
        {"id": "deleting part of a wall joins two rooms; the rest stands free; the doors re-read their rooms", "plan": TOY,
         "set": {"none": S((4, 2), (5, 2))}, "swept": []},
        {"id": "deleting a room line joins two rooms", "plan": TOY, "set": {"none": S((2, 2), (2, 4))}, "swept": []},
        {"id": "a wall moved over two cells: the growing room keeps its name", "plan": two,
         "set": {"none": S((1, 0), (1, 2)), "wall": S((3, 0), (3, 2))}, "swept": [[1, 0], [1, 1], [2, 0], [2, 1]]},
        {"id": "the same move without the swept cells: the votes decide otherwise", "plan": two,
         "set": {"none": S((1, 0), (1, 2)), "wall": S((3, 0), (3, 2))}, "swept": []},
        {"id": "two equal parts: the first in grid order keeps the room", "plan": halves, "set": {"wall": S((2, 0), (2, 2))}, "swept": []},
        {"id": "a room divided: the doors re-read their rooms, the entrance stays", "plan": TOY, "set": {"wall": S((2, 0), (2, 2))}, "swept": []},
        {"id": "three rooms joined around a door: the door inside one room goes", "plan": TOY,
         "set": {"none": S((0, 2), (2, 2)) + S((2, 2), (2, 4))}, "swept": []},
    ]


def answer_settle(c: dict) -> dict:
    m = P.with_states(P.read(c["plan"]), c["set"])
    q, notes = P.settle(m, c["swept"])
    return {"plan": P.write(q), "notes": notes}


# ── the path J22-A to J27-A (EDITOR2.md section 5) ──

def path_steps() -> list:
    S = lambda *pts: [P.side_key(s) for a, b in zip(pts, pts[1:]) for s in P.sides_between(a, b)]   # noqa: E731
    old_kitchen = S((0, 4), (4, 4)) + S((4, 0), (4, 4))
    old_bath = S((0, 8), (4, 8)) + S((4, 8), (4, 12))
    return [
        {"op": "states", "set": {"wall": S((5, 0), (5, 9), (8, 9))}, "swept": []},
        {"op": "retype", "room": "s", "type": "Kitchen"},
        {"op": "states", "set": {"wall": S((5, 5), (8, 5))}, "swept": []},
        {"op": "retype", "room": "k", "type": "Bathroom"},
        {"op": "states", "set": {"none": old_kitchen}, "swept": []},
        {"op": "states", "set": {"none": old_bath}, "swept": []},
        {"op": "states", "set": {"open": S((5, 0), (5, 5))}, "swept": []},
        {"op": "doors", "remove_from": None, "add": door("k", "a", [(6.5, 9), (7.5, 9)], hinge="high")},
        {"op": "doors", "remove_from": "entrance", "add": door("a", "entrance", [(5.5, 12), (6.5, 12)], hinge="high")},
    ]


def run_step(plan: dict, st: dict) -> dict:
    """One step of a path on a plan (the stored form): {plan, notes}."""
    if st["op"] == "states":
        q, notes = P.settle(P.with_states(P.read(plan), st["set"]), st["swept"])
        return {"plan": P.write(q), "notes": notes}
    p = copy.deepcopy(plan)
    if st["op"] == "retype":
        p["legend"][st["room"]] = st["type"]
    elif st["op"] == "doors":
        p["doors"] = [d for d in p.get("doors") or [] if st["remove_from"] is None or d["from"] != st["remove_from"]] + st["add"]
    return {"plan": p, "notes": None}


def path_cases() -> list:
    return [{"id": "J22-A to J27-A by wall chains (EDITOR2.md section 5)", "plan": J22, "steps": path_steps()}]


def answer_path(c: dict) -> list:
    out, plan = [], c["plan"]
    for st in c["steps"]:
        r = run_step(plan, st)
        out.append(r)
        plan = r["plan"]
    return out


def mirror_cases() -> list:
    rd = p1_readings(p1())
    return [{"id": f"toy plan {s}", "plan": TOY, "sym": s, "W": 6, "H": 4} for s in ("mx", "my", "mxy")] + \
           [{"id": "P1 (d) my", "plan": rd["d"], "sym": "my", "W": 12, "H": 20}]


def build() -> dict:
    plans = [dict(c, answer=answer_plan(c)) for c in plan_cases()]
    settles = [dict(c, answer=answer_settle(c)) for c in settle_cases()]
    paths = [dict(c, answer=answer_path(c)) for c in path_cases()]
    mirrors = [dict(c, answer=P.mirror(c["plan"], c["sym"], c["W"], c["H"])) for c in mirror_cases()]
    return {"what": "Shared cases of the plan's model M2 (src/stc/plan2.py, apps/studio/web/src/studio/plan2.ts), written by tests/unit/plan2_fixture.py",
            "zones": ZONES, "panel_m": P.PANEL_M, "plans": plans, "settle": settles, "paths": paths, "mirror": mirrors}


def text(fx: dict) -> str:
    return json.dumps(fx, indent=1, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(text(build()).encode("utf-8"))
    print(OUT)
