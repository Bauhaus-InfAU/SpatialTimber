"""Test helper (H004, rebuild R5): the hand-made inputs of the rule and ranking tests, and the old research code's answers
on them, recorded once in `tests/fixtures/golden_paper/` by `stc/tools/fixtures/record_paper_goldens.py` (commit af53bf8; removed in slice 4 with the loader it used).

Inputs: one 12 x 10 2r shape (`SHAPE`), 14 drawings in it (`LAYOUTS`), 16 candidates with a hand-made Furnisher result
and an occurrence time (`CANDS`), the programmes of the R1 test (`PROGRAMMES`), the seeded candidates of the choice key,
the mirror variants of the drawings and the seeded samples of the alternatives test.

Recorded answers (`golden_paper/rankings.json`, `rules_data.json`): the measure dict of each candidate as E12's own
functions computed it (`check.parse`, `_width_ok`, `runs`, `analyse`, with bit quads for the topology), the old
evaluation (`v4_best_drawing.evaluate` with the R11 wrapper), the old orders of the exception rankings, of
`t029build.choice_key` and of `interior_alternatives`, the old code's constants and E10's `programme_fail`. Until R5 the
tests loaded the old code from the clone through `stc._vendor`; the recorder holds that code now.
"""
from __future__ import annotations

import functools
import hashlib
import json
import random
from pathlib import Path

GOLDEN = Path(__file__).resolve().parents[1] / "fixtures" / "golden_paper"
CELL = 0.390625


# ------------------------------------------------------------------------------------------------ shapes ------------

def rect_shape(W: int, H: int, flag_of, door_sides: list, apt_type: str, shape_id: str = "T1") -> dict:
    """E12 shape dict of a W x H rectangle: flag_of(i, j, side) -> facade|core|corridor|party; door_sides [(i, j, side)]."""
    cells = [[i, j] for j in range(H) for i in range(W)]
    sides = []
    ds = {tuple(d) for d in door_sides}
    for i, j in cells:
        for sd, (di, dj) in (("S", (0, -1)), ("N", (0, 1)), ("W", (-1, 0)), ("E", (1, 0))):
            if 0 <= i + di < W and 0 <= j + dj < H:
                continue
            sides.append({"cell": [i, j], "side": sd, "flag": flag_of(i, j, sd), "door": (i, j, sd) in ds})
    G = 0.625
    pts = []
    for i, j, sd in door_sides:
        if sd in "SN":
            y = (j if sd == "S" else j + 1) * G
            pts += [(i * G, y), ((i + 1) * G, y)]
        else:
            x = (i if sd == "W" else i + 1) * G
            pts += [(x, j * G), (x, (j + 1) * G)]
    a, b = min(pts), max(pts)
    return {"shape_id": shape_id, "W": W, "H": H, "cells": cells, "sides": sides, "type": apt_type, "types": [apt_type],
            "door": {"sides": [list(d) for d in door_sides], "a_m": list(a), "b_m": list(b)}, "occurrences": 1}


def _flag(i, j, sd):
    if sd in ("N", "W"):
        return "facade"
    if sd == "S":
        return "corridor" if i in (7, 8) else "party"
    return "core"


SHAPE = rect_shape(12, 10, _flag, [(7, 0, "S"), (8, 0, "S")], "2r")
L = {"l": "Living room", "k": "Open kitchen", "h": "Corridor", "t": "Bathroom", "b": "Bedroom"}


def _lay(rows, legend=L, doors=None):
    return {"grid": rows, "legend": legend, "doors": doors or []}


VALID = ["lllllllkkkkk"] * 4 + ["lllllllhhttt"] * 2 + ["bbbbbbbhhttt"] * 4
LAYOUTS = {
    "valid": _lay(VALID),
    "r2": _lay(["lllllllkkkkk"] * 4 + ["lllllllhhttt"] * 2 + ["bbbbbbhhhttt"] * 4),
    "r3": _lay(["lllllllkkkkk"] * 4 + ["lllllllhhhtt"] * 2 + ["bbbbbbbhhhtt"] * 4),
    "structure": _lay(["lllllllkkkkk"] * 4 + ["llllllllhttt"] * 2 + ["bbbbbbbhtttt"] * 4),
    "bath_entrance": _lay(["lllllllkkkkk"] * 4 + ["lllllllhhhhh"] * 2 + ["bbbbbbbttthh"] * 4),
    "kitchen_entrance": _lay(["llllllllhttt"] * 6 + ["bbbbbbbkkkkk"] * 4),
    "door": _lay(VALID, doors=[{"room": "l", "from": "h", "at": [7, 4.25]}]),
    "r1": _lay(["lllllllkkkkk"] * 4 + ["lllllllhhjjj"] * 2 + ["bbbbbbbhhttt"] * 4, legend=dict(L, j="Corridor")),
    "r8": _lay(["lllllllkkkkk"] * 4 + ["lllllllttttt"] * 2 + ["bbbbbbbhhttt"] * 4),
    "r4": _lay(["lllllllkkkkk"] * 4 + ["lllllllhhttt"] * 2 + ["bblblbbhhttt"] + ["bbbbbbbhhttt"] * 3),
    "r6": _lay(["llllllllllll"] * 4 + ["kkkkkkkhhttt"] * 2 + ["bbbbbbbhhttt"] * 4),
    "r7": _lay(["llllllllkkkk"] * 5 + ["hhhhhhhhhhhh"] + ["ttthbbbbbbbb"] * 4),
    "r10": _lay(["llllllkkkkkk"] * 2 + ["lllllllkkkkk"] * 2 + ["lllllllhhttt"] * 2 + ["bbbbbbbhhttt"] * 4),
    "parse_error": _lay(VALID[:9]),
}
# (name, layout, Furnisher result, occurrence time); r2_later repeats r2 (time breaks the tie), r3_err has a Furnisher error
CANDS = [
    ("valid", "valid", {"score": 70.0, "complete": True, "error": None}, "2026-10-10T10:00:01"),
    ("r2", "r2", {"score": 88.5, "complete": True, "error": None}, "2026-10-10T10:00:02"),
    ("r2_later", "r2", {"score": 88.5, "complete": True, "error": None}, "2026-10-10T10:00:20"),
    ("r3", "r3", {"score": 92.0, "complete": False, "error": None}, "2026-10-10T10:00:03"),
    ("r3_err", "r3", {"score": 0.0, "complete": False, "error": "Furnisher error: test"}, "2026-10-10T10:00:04"),
    ("structure", "structure", {"score": 99.0, "complete": True, "error": None}, "2026-10-10T10:00:05"),
    ("bath_entrance", "bath_entrance", {"score": 75.0, "complete": True, "error": None}, "2026-10-10T10:00:06"),
    ("kitchen_entrance", "kitchen_entrance", {"score": 60.0, "complete": True, "error": None}, "2026-10-10T10:00:07"),
    ("door", "door", {"score": 85.0, "complete": True, "error": None}, "2026-10-10T10:00:08"),
    ("r1", "r1", {"score": 85.0, "complete": True, "error": None}, "2026-10-10T10:00:09"),
    ("r8", "r8", {"score": 50.0, "complete": False, "error": None}, "2026-10-10T10:00:10"),
    ("r4", "r4", {"score": 99.0, "complete": True, "error": None}, "2026-10-10T10:00:11"),
    ("r6", "r6", {"score": 40.0, "complete": False, "error": None}, "2026-10-10T10:00:12"),
    ("r7", "r7", {"score": 94.17, "complete": True, "error": None}, "2026-10-10T10:00:13"),
    ("r10", "r10", {"score": 70.0, "complete": True, "error": None}, "2026-10-10T10:00:14"),
    ("parse_error", "parse_error", {"score": 70.0, "complete": True, "error": None}, "2026-10-10T10:00:15"),
]

PROGRAMMES = [
    ("1r", ["Studio", "Bathroom", "Kitchen"]), ("1r", ["Studio", "Bathroom", "Open kitchen", "Corridor"]),
    ("1r", ["Studio", "Bathroom"]), ("1r", ["Studio", "Bathroom", "Kitchen", "WC"]), ("1r", ["Living room", "Bathroom", "Kitchen"]),
    ("2r", ["Living room", "Bedroom", "Bathroom", "Open kitchen"]), ("2r", ["Living room", "Bedroom", "Bathroom", "Kitchen", "Open kitchen"]),
    ("2r", ["Living room", "Bedroom", "Bathroom", "Open kitchen", "Corridor", "Corridor"]),
    ("2r", ["Living room", "Bedroom", "Bathroom", "Bathroom", "Kitchen"]), ("2r", ["Living room", "Bathroom", "Kitchen", "WC"]),
    ("3r", ["Living room", "Bedroom", "Children", "Bathroom", "Kitchen", "Corridor"]), ("3r", ["Living room", "Bedroom", "Bedroom", "Bathroom", "Kitchen"]),
    ("4r", ["Living room", "Bedroom", "Children", "Children", "Bathroom", "Kitchen", "WC", "Corridor"]),
    ("4r", ["Living room", "Bedroom", "Children", "Bathroom", "Kitchen", "WC", "WC"]),
    ("5r", ["Living room", "Bedroom", "Children", "Children", "Children", "Bathroom", "Open kitchen", "WC"]),
    ("5r", ["Living room", "Bedroom", "Children", "Children", "Bathroom"]),
]

# an L outline (no mirror symmetry) and two drawings in it, for the agreement test
L_OUTLINE_CELLS = [[i, j] for j in range(10) for i in range(12) if not (i >= 9 and j >= 7)]
L_OUTLINE_LAYOUTS = (_lay(["lllllllll###"] * 3 + ["lllllllkkkkk"] + ["lllllllhhttt"] * 2 + ["bbbbbbbhhttt"] * 4),
                     _lay(["lllllllkk###"] * 3 + ["lllllllkkkkk"] + ["lllllllhhhtt"] * 2 + ["bbbbbbbhhhtt"] * 4))


def choice_candidates() -> list[dict]:
    """The 60 seeded candidates of the choice key test, in the fields of t029build.choice_key."""
    rnd = random.Random(20261013)
    olds = []
    for _ in range(60):
        c = {"score": rnd.choice([90.0, 92.5, 92.5, 95.0, 100.0]), "context": rnd.choice(["exact", "rechecked"]),
             "strict_r4": rnd.choice([True, False, None]), "source": rnd.choice(["E12", "E13", "E12b", "T029", "ARCH"]),
             "design": rnd.choice(["E12 S001 V1", "E13 N10 V1", "T029 task_02 C027 V2", "T029 task_02 C027 V10"]),
             "sym": rnd.choice(["id", "mx", "my", "mxy"])}
        if rnd.random() < 0.8:
            c["n_rooms_gt4_corners"] = rnd.choice([0, 1, 2])
        olds.append(c)
    return olds


def variants() -> list[dict]:
    """Every drawing but the unparsable one under the four mirror images (E13's transform_layout, own code since R3)."""
    from stc.core import occupancy as O
    out = []
    for name, lay in LAYOUTS.items():
        if name == "parse_error":
            continue
        for sym in ("id", "mx", "my", "mxy"):
            out.append({"design": f"T {name}", "sym": sym, "layout": O.transform_layout(lay, sym, 12, 10)})
    return out


def variants_sha256(vs: list[dict]) -> str:
    return hashlib.sha256(json.dumps(vs, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def alternative_trials(vs: list[dict]) -> list[list[dict]]:
    """The 12 seeded samples of 14 variants of the alternatives test."""
    rnd = random.Random(7)
    return [rnd.sample(vs, 14) for _ in range(12)]


# ------------------------------------------------------------------------------------------------ recorded answers --

@functools.lru_cache(maxsize=None)
def golden(name: str) -> dict:
    return json.loads((GOLDEN / f"{name}.json").read_text(encoding="utf-8"))


def cand_measures(name: str) -> dict:
    """The measure dict of candidate `name` as E12's functions computed it (a fresh copy)."""
    return json.loads(json.dumps(golden("rankings")["cands"][name]["measures"]))


def old_eval(name: str) -> dict:
    """The old code's evaluation of candidate `name` (v4_best_drawing.evaluate with the R11 wrapper)."""
    return json.loads(json.dumps(golden("rankings")["cands"][name]["old_eval"]))


def constants() -> dict:
    return golden("rules_data")["constants"]
