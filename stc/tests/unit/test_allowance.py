"""The wall allowance (decision AP50, WALLS_FURNITURE.md 4.2.1, handover H132): the minimums and maximums the
rules wrote for the wall centre lines, lowered once for rooms measured inside the walls, as one function of the panel
(`stc.evals.allowance`). The numbers at the tools' panel; a panel of 0 gives the centre-line numbers and verdicts exactly
(the archive's 6932 placements in `scratch/H132/calib.py`; here the hand-made plans of the unit tests); why the area
formula keeps every walled room that met both minimums on the centre lines; the rule set the tools build; the numbers the
Design Knowledge shows (`designfiles.TOOL_NUMBERS`) and an older project's centre-line numbers; the maxima of
max-room-area."""
from __future__ import annotations

import copy
import math
import sys
from pathlib import Path

import pytest

from stc import plan2 as P
from stc.evals import allowance as AL
from stc.evals import rules as R
from stc.evals import rulesets as RS
from stc.evals.measures import geom as GM
from stc.evals.measures import plan2 as P2
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL

sys.path.insert(0, str(Path(__file__).resolve().parent))
import plan2_fixture as FX  # noqa: E402
import test_rules_m2 as M2  # noqa: E402

G = 0.625
T = 0.15
# the design files as every studio project holds them (the master of 2026-11-21; since IN27 the master's size lines hold
# no numbers, H187)
OLD_FORM = Path(__file__).resolve().parents[1] / "integration" / "floorplan_fakes" / "design_old_form"
CONVERTED = (("R2", 3), ("R3", 3), ("FREE", 2))
CENTRE = {("R2", 3): ("R2", 1), ("R3", 3): ("R3", 2), ("FREE", 2): ("FREE", 1)}


def lib(r, v):
    return RS.library_rule(r, v)


# ── the numbers ──

def test_the_panel_is_the_tools_and_the_numbers_at_it():
    assert TL.PANEL_M == P.PANEL_M == T
    assert AL.width_m(2.5, T) == 2.35 and AL.width_m(1.875, T) == 1.725 and AL.width_m(1.25, T) == 1.1
    assert AL.width_grids(4, T) == 3.76 and AL.width_grids(3, T) == 2.76 and AL.width_grids(2, T) == 1.76
    # (W - t)(A / W - t) down to 0.01 m2
    assert [AL.min_area_m2(a, w, T) for a, w in ((16, 2.5), (10, 2.5), (8, 2.5), (6, 2.5), (6, 1.875), (4, 1.875), (3, 1.25), (1, 1.25))] == \
        [14.68, 9.04, 7.16, 5.28, 5.26, 3.42, 2.47, 0.71]
    # (sqrt(A) - t)^2 up to 0.01 m2
    assert [AL.max_area_m2(a, T) for a in (45, 25, 20, 16, 12, 9, 4)] == [43.02, 23.53, 18.69, 14.83, 10.99, 8.13, 3.43]
    with pytest.raises(ValueError):
        AL.width_m(2.5, 0.7)                     # a panel must be thinner than the grid
    with pytest.raises(ValueError):
        AL.width_m(2.5, -0.1)


def test_a_panel_of_0_gives_the_centre_line_numbers_exactly():
    for a, w in ((16, 2.5), (10, 2.5), (8, 2.5), (6, 2.5), (6, 1.875), (4, 1.875), (3, 1.25), (1, 1.25)):
        assert AL.min_area_m2(a, w, 0) == a
    for a in (45, 25, 20, 16, 12, 9, 4):
        assert AL.max_area_m2(a, 0) == a
    for (r1, v1), (r0, v0) in CENTRE.items():
        c = AL.convert(lib(r1, v1), 0, lib)
        assert c["param"] == lib(r0, v0)["param"] == lib(r1, v1)["param"], (r1, v1)
        assert c["allowance"]["panel_m"] == 0 and c["allowance"]["centre_lines"] == lib(r1, v1)["param"]
    assert DF.allowance_numbers(0) == DF.CENTRE_LINE_NUMBERS
    assert TL.max_area_of("Living room", 0) == 45.0 and TL.max_area_of("Living room", T) == 43.02 and TL.max_area_of("Garage", T) is None


def test_convert_names_the_rules_and_the_panel_once():
    r3 = AL.convert(lib("R3", 3), T, lib)
    assert r3["param"]["by_room_type"]["Bedroom"] == 3.76 and r3["allowance"] == {"of": "width", "panel_m": T, "centre_lines": lib("R3", 3)["param"]}
    with pytest.raises(ValueError):
        AL.convert(r3, T, lib)                    # converted once
    r6 = lib("R6", 3)
    assert AL.convert(r6, T, lib) == r6           # no allowance: as written
    assert RS._rule_entry({"rule": "R3", "version": 3, "panel_m": T}) == r3
    assert RS._rule_entry({"rule": "R6", "version": 3, "panel_m": T}) == r6
    R.compile_rule(r3)


# ── why the area formula ──

def test_the_walls_take_half_a_panel_of_the_walled_outline_less_t_squared():
    """The clear floor of a room with every side walled is its cells less t / 2 times its outline plus t² (the corners and
    joints), whatever its shape: so for a given floor the narrowest room loses the most."""
    for grid in (["aaaa", "aaaa", "aaaa"], ["aab", "aab", "aaa"], ["aaab", "abbb", "aaab"], ["aaaa", "aaaa", "bbaa", "bbaa"]):
        m = P.read({"grid": grid, "legend": {"a": "Living room", "b": "Bedroom"}, "doors": []})
        cells = sum(r.count("a") for r in grid)
        outline = sum(1 for y, r in enumerate(grid) for x, ch in enumerate(r) if ch == "a"
                      for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
                      if not (0 <= x + dx < len(r) and 0 <= y + dy < len(grid)) or grid[y + dy][x + dx] != "a")
        assert P.clear_room(m, "a", T)["area_m2"] == pytest.approx(cells * G * G - T / 2 * outline * G + T * T, abs=1e-9), grid


def test_every_walled_rectangle_that_met_both_minimums_still_passes():
    """For every room type: a rectangle of whole grid steps, every side walled, at least the minimum width and the minimum
    area between the wall centre lines, meets the converted minimum area inside the walls; a strip exactly the minimum
    width passes inside the walls exactly when it passed on the centre lines."""
    r2, r3 = lib("R2", 3)["param"]["by_room_type"], lib("R3", 3)["param"]["by_room_type"]
    conv = AL.convert(lib("R2", 3), T, lib)["param"]["by_room_type"]
    for typ, a in r2.items():
        k = r3[typ]
        for w in range(k, 12):
            for h in range(w, 30):
                centre = w * h * G * G
                inside = (w * G - T) * (h * G - T)
                if centre >= a - 1e-9:
                    assert inside >= conv[typ] - 1e-9, (typ, w, h)
                if w == k:
                    assert (centre >= a - 1e-9) == (inside >= conv[typ] - 1e-9), (typ, w, h)


# ── a panel of 0 gives today's verdicts ──

def mdict0(plan: dict, brief: dict) -> dict:
    """`test_rules_m2.mdict` with the plan measured at a panel of 0 (the wall centre lines)."""
    shape, fit, _ = B.shape_of(brief)
    assert not fit, fit
    plan = {k: copy.deepcopy(plan[k]) for k in ("grid", "legend", "doors", "open", "walls") if k in plan}
    doc = {"layout": plan, "W": shape["W"], "H": shape["H"]}
    g = GM.measure(doc, shape, "id")
    m = {k: copy.deepcopy(g[k]) for k in ("parse", "rooms", "pairs", "doors", "apartment", "not_computable") if k in g}
    P2.attach(m, P2.measure(doc, shape, "id", g, 0))
    TL.attach_checks(m, TL.plan2_checks(P2.placed_plan(doc, "id"), 0))
    return m


def _verdict(rule: dict, m: dict):
    res = R.compile_ruleset({"ruleset": "t", "rules": [rule], "valid": [rule["rule"]], "gate": []}).evaluate(copy.deepcopy(m))["rules"][rule["rule"]]
    return res["status"], sorted(it.get("room") for it in res.get("items") or [])


def test_a_panel_of_0_gives_the_centre_line_verdicts():
    plans = [(FX.TOY, M2.brief_of()), (FX.FREE, M2.brief_of(8, 6)),
             (M2._kitchen_plan("open"), M2.brief_of(8, 7, north_facade_from=4)), (M2._kitchen_plan("closed"), M2.brief_of(8, 7, north_facade_from=4))]
    seen = set()
    for plan, brief in plans:
        m = mdict0(plan, brief)
        for (r1, v1), (r0, v0) in CENTRE.items():
            a = _verdict(RS._rule_entry({"rule": r1, "version": v1, "panel_m": 0.0}), m)
            b = _verdict(lib(r0, v0), m)
            assert a == b, (r1, plan["grid"], a, b)
            seen.add(a[0])
    assert seen == {"pass", "fail"}


# ── the rule set and the Design Knowledge ──

def test_the_rule_set_and_the_numbers_the_master_shows():
    rs = TL.effective_ruleset(DF.load(OLD_FORM))
    by = {r["rule"]: r for r in rs["rules"]}
    for (r1, v1) in CONVERTED:
        assert by[r1]["param"] == AL.convert(lib(r1, v1), TL.PANEL_M, lib)["param"], r1
    shown = DF.TOOL_NUMBERS
    r2 = by["R2"]["param"]["by_room_type"]
    order = ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor"]
    assert shown[("criteria", "min-room-area")] == [f"{r2[t]:g} m²" for t in order]
    r3 = by["R3"]["param"]["by_room_type"]
    assert shown[("criteria", "min-room-width")] == [f"{round(r3[t] * G, 6):g} m" for t in ("Living room", "Living room", "Bathroom", "Open kitchen", "WC", "Corridor")]
    assert shown[("criteria", "free-wall-passage")] == [f"{round(by['FREE']['param'] * G, 6):g} m"]
    order_max = ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Bathroom", "WC", "Corridor", "Open kitchen"]
    assert shown[("criteria", "max-room-area")] == [f"{TL.max_area_of(t, TL.PANEL_M):g} m²" for t in order_max]
    # the centre-line numbers the tools accept on an older project's line are the library's numbers as written
    c2, c3 = lib("R2", 1)["param"]["by_room_type"], lib("R3", 2)["param"]["by_room_type"]
    assert DF.CENTRE_LINE_NUMBERS[("criteria", "min-room-area")] == [f"{c2[t]:g} m²" for t in order]
    assert DF.CENTRE_LINE_NUMBERS[("criteria", "min-room-width")] == [f"{c3[t] * G:g} m" for t in ("Living room", "Living room", "Bathroom", "Open kitchen", "WC", "Corridor")]
    assert DF.CENTRE_LINE_NUMBERS[("criteria", "max-room-area")] == [f"{TL.MAX_AREA[t]:g} m²" for t in order_max]
    # every master line the tools know is judged by them; the same line with the centre-line numbers too, another number not
    master = {x["id"]: x for x in DF.load(OLD_FORM)["criteria"]}
    for lid in ("min-room-area", "min-room-width", "max-room-area", "max-hall-width", "free-wall-passage"):
        x = master[lid]
        assert DF.line_status(x) == ("tool", None), lid
        old = copy.deepcopy(x)
        old["bold"] = list(DF.CENTRE_LINE_NUMBERS[("criteria", lid)])
        assert DF.line_status(old) == ("tool", None), lid
        other = copy.deepcopy(x)
        other["bold"] = ["9 m"] + list(DF.CENTRE_LINE_NUMBERS[("criteria", lid)])[1:]
        assert DF.line_status(other)[0] == "judge", lid
    # the grid line says once that a minimum or maximum is the centre-line number less the wall allowance
    assert "less the wall allowance" in master["layout-on-grid"]["text"]
