"""Unit tests of the rule evaluator (H004): every rule of every rule set on hand-made measure dicts (pass, fail, boundary
values, not computable), R1 for every apartment type against E10's own programme_fail, R8 version 3 on small door trees,
R12 with and without entrance entries, R13 and DOOR version 2."""
from __future__ import annotations

import copy

import pytest

from _rules_fixtures import apartment_2r, door, finish, get_room, room, with_apartment, with_room
import _rules_e12 as H
import neutral_rulesets as T
from stc.evals import rules as R
from stc.evals import rulesets as RS



@pytest.fixture(scope="module")
def sets():
    out = {rid: R.compile_ruleset(RS.resolve(rid)) for rid in RS.ruleset_ids()}
    out.update({rid: R.compile_ruleset(T.resolve(rid)) for rid in T.IDS})      # the neutral test rule sets (R5)
    return out


def st(res, rid):
    return res["rules"][rid]["status"]


def rule_alone(rule_id, version, **override) -> R.CompiledRuleSet:
    r = RS.library_rule(rule_id, version)
    r.update(override)
    return R.compile_ruleset({"ruleset": f"t-{rule_id}", "rules": [r], "valid": [rule_id], "gate": []})


# ------------------------------------------------------------------------------------------------ baseline -----------

@pytest.mark.parametrize("rid", [T.PLAIN, T.R12, "base-2026-10-13", "e12-kitchen-zone+R11",
                                 "e12-kitchen-zone+R11+R12", "e12-kitchen-zone+entry-a"])
def test_baseline_apartment_passes_every_rule(sets, rid):
    res = sets[rid].evaluate(apartment_2r())
    assert res["failed"] == [] and res["not_computable"] == [], res
    assert res["valid"] == "pass" and res["gate"] == "pass" and res["passed"] is True


def test_parse_failure_makes_everything_else_not_computable(sets):
    m = {"parse": {"ok": False, "errors": ["grid has 9 rows, shape needs H=10"]}}
    res = sets[T.R12].evaluate(m)
    assert st(res, "parse") == "fail"
    assert res["failed"] == ["parse", "D1a"]                 # D1a fails through `valid` only
    assert res["rules"]["D1a"]["items"][0]["kind"] == "valid_failed"
    assert set(res["not_computable"]) == {"S1", "S2", "R1", "R2", "R3", "R4'", "R6", "DOOR", "R7", "R8", "R10", "R11", "R12", "F60"}
    assert res["valid"] == "fail" and res["passed"] is False


def test_parse_missing_is_not_computable(sets):
    res = sets[T.R12].evaluate({})
    assert st(res, "parse") == "not_computable"
    assert res["valid"] == "not_computable" and res["passed"] is False


# ------------------------------------------------------------------------------------------------ structure ----------

def test_s1_components(sets):
    rs = sets[T.R12]
    assert st(rs.evaluate(with_room(apartment_2r(), "l", components=1)), "S1") == "pass"
    res = rs.evaluate(with_room(apartment_2r(), "l", components=2, simple=False))
    assert st(res, "S1") == "fail" and res["rules"]["S1"]["items"][0]["room"] == "l"
    assert st(rs.evaluate(with_room(apartment_2r(), "l", components=None)), "S1") == "not_computable"


def test_s2_holes_and_pinch(sets):
    rs = sets[T.R12]
    r1 = rs.evaluate(with_room(apartment_2r(), "l", holes=1, simple=False))
    assert st(r1, "S2") == "fail" and r1["rules"]["S2"]["items"][0]["failed"] == ["room.holes"]
    r2 = rs.evaluate(with_room(apartment_2r(), "l", pinch_vertices=1, simple=False))
    assert st(r2, "S2") == "fail" and r2["rules"]["S2"]["items"][0]["failed"] == ["room.pinch_vertices"]
    assert st(rs.evaluate(with_room(apartment_2r(), "l", holes=0, pinch_vertices=0)), "S2") == "pass"


def test_r4prime_boundary_and_requires_simple(sets):
    rs = sets[T.R12]
    assert st(rs.evaluate(with_room(apartment_2r(), "l", corners=8)), "R4'") == "pass"
    res = rs.evaluate(with_room(apartment_2r(), "l", corners=10))
    assert st(res, "R4'") == "fail"
    assert res["rules"]["R4'"]["items"][0]["deficit"] == pytest.approx((10 - 8) / 8)
    nc = rs.evaluate(with_room(apartment_2r(), "l", corners=10, simple=False))
    assert st(nc, "R4'") == "not_computable"           # corners of a non-simple room are not meaningful: never pass, never fail
    assert nc["rules"]["R4'"]["not_computable"][0]["why"] == "requires room.simple"


# ------------------------------------------------------------------------------------------------ R2, R3, R6, R7 ----

@pytest.mark.parametrize("char,typ,ok_cells,bad_cells", [("b", "Bedroom", 26, 25), ("l", "Living room", 41, 40), ("t", "Bathroom", 11, 10),
                                                         ("k", "Open kitchen", 16, 15), ("h", "Corridor", 3, 2)])
def test_r2_boundaries_in_cells(sets, char, typ, ok_cells, bad_cells):
    rs = sets[T.PLAIN]
    assert st(rs.evaluate(with_room(apartment_2r(), char, cells=ok_cells, area_m2=round(ok_cells * 0.390625, 3))), "R2") == "pass"
    res = rs.evaluate(with_room(apartment_2r(), char, cells=bad_cells, area_m2=round(bad_cells * 0.390625, 3)))
    assert st(res, "R2") == "fail"
    it = res["rules"]["R2"]["items"][0]
    eff = round(ok_cells * 0.390625, 2)                       # the effective minimum the checker printed (.2f)
    assert it["deficit"] == pytest.approx((eff - round(bad_cells * 0.390625, 3)) / eff)


def test_r2_area_not_computable(sets):
    assert st(sets[T.PLAIN].evaluate(with_room(apartment_2r(), "b", area_m2=None)), "R2") == "not_computable"


def test_r3_width_by_type_and_deficit(sets):
    rs = sets[T.R12]
    assert st(rs.evaluate(with_room(apartment_2r(), "t", min_width_grids=3)), "R3") == "pass"
    res = rs.evaluate(with_room(apartment_2r(), "t", min_width_grids=2, narrow_cells=[0, 0, 0, 12, 18, 18, 18, 18, 18]))
    assert st(res, "R3") == "fail"
    assert res["rules"]["R3"]["items"][0]["deficit"] == pytest.approx(12 / 18)   # narrow_cells[3] / cells
    res = rs.evaluate(with_room(apartment_2r(), "b", min_width_grids=3, narrow_cells=[0, 0, 0, 0, 8, 28, 28, 28, 28]))
    assert st(res, "R3") == "fail" and res["rules"]["R3"]["items"][0]["deficit"] == pytest.approx(8 / 28)


def test_r6_habitable_only(sets):
    rs = sets[T.R12]
    assert st(rs.evaluate(with_room(apartment_2r(), "l", aspect=2.5)), "R6") == "pass"
    res = rs.evaluate(with_room(apartment_2r(), "l", aspect=13 / 5))
    assert st(res, "R6") == "fail" and res["rules"]["R6"]["items"][0]["deficit"] == pytest.approx((2.6 - 2.5) / 2.5)
    assert st(rs.evaluate(with_room(apartment_2r(), "h", aspect=6.0)), "R6") == "pass"     # corridor: no aspect limit
    assert st(rs.evaluate(with_room(apartment_2r(), "k", aspect=6.0)), "R6") == "pass"     # open kitchen: none


def test_r7_daylight(sets):
    rs = sets[T.R12]
    assert st(rs.evaluate(with_room(apartment_2r(), "b", facade_grids=2)), "R7") == "pass"
    res = rs.evaluate(with_room(apartment_2r(), "b", facade_grids=1))
    assert st(res, "R7") == "fail" and res["rules"]["R7"]["items"][0]["deficit"] == pytest.approx(0.5)
    assert st(rs.evaluate(with_room(apartment_2r(), "t", facade_grids=0)), "R7") == "pass"
    assert st(rs.evaluate(with_room(apartment_2r(), "k", facade_grids=0)), "R7") == "pass"


# ------------------------------------------------------------------------------------------------ doors ---------------

def _with_doors(m, *doors):
    m = copy.deepcopy(m)
    m["doors"] = [d for d in m["doors"] if d["room"] not in {x["room"] for x in doors}] + list(doors)
    return finish(m)


def test_door_v1_checks(sets):
    rs = sets[T.R12]
    ok = door("b", "h", origin="designed", run_grids=4, end_distance_grids=0.75)
    assert st(rs.evaluate(_with_doors(apartment_2r(), ok)), "DOOR") == "pass"
    for bad in (dict(known=False), dict(on_shared_run=False, run_grids=None, end_distance_grids=None), dict(run_grids=1),
                dict(end_distance_grids=0.5)):
        d = door("b", "h", origin="designed", **{**{"run_grids": 4, "end_distance_grids": 2.0}, **bad})
        res = rs.evaluate(_with_doors(apartment_2r(), d))
        assert st(res, "DOOR") == "fail", bad
    into_kitchen = door("k", "l", origin="designed")
    res = rs.evaluate(_with_doors(apartment_2r(), into_kitchen))
    assert st(res, "DOOR") == "fail" and res["rules"]["DOOR"]["items"][0]["failed"] == ["door.target_type"]


def test_door_v2_two_cell_form_for_designed_doors(sets):
    rs = sets["base-2026-10-13"]
    two = door("b", "h", origin="designed", form="sides", n_entries=2, n_sides=2, sides_on_grid=True,
               sides_consecutive_collinear=True, sides_on_shared_wall=True, on_shared_run=None, run_grids=None, end_distance_grids=None)
    assert st(rs.evaluate(_with_doors(apartment_2r(), two)), "DOOR") == "pass"
    one = dict(two, n_entries=1, n_sides=1)
    three = dict(two, n_entries=3, n_sides=3)
    off = dict(two, sides_on_shared_wall=False)
    for d in (one, three, off):
        res = rs.evaluate(_with_doors(apartment_2r(), d))
        assert st(res, "DOOR") == "fail" and res["rules"]["DOOR"]["items"][0]["version"] == 2
    # inferred and app doors are judged by DOOR version 1 only (the baseline has inferred point doors and an app entrance)
    assert st(rs.evaluate(apartment_2r()), "DOOR") == "pass"
    # a legacy designed point door: version 1 passes, version 2 fails (base judges every drawing by its own rules, AR14)
    legacy = door("b", "h", origin="designed")
    res = rs.evaluate(_with_doors(apartment_2r(), legacy))
    assert st(res, "DOOR") == "fail" and [it["version"] for it in res["rules"]["DOOR"]["items"]] == [2]
    # the test rule set T-gate-r12 judges the same door by version 1 only: pass
    assert st(sets[T.R12].evaluate(_with_doors(apartment_2r(), legacy)), "DOOR") == "pass"


def test_r13_every_room_has_its_door(sets):
    rs = sets["base-2026-10-13"]
    res = rs.evaluate(with_room(apartment_2r(), "t", n_doors=0))
    assert st(res, "R13") == "fail"
    it = res["rules"]["R13"]["items"][0]
    assert it["room"] == "t" and it["message"].startswith("R13 room 't' (Bathroom) has 0 doors")
    assert st(rs.evaluate(with_room(apartment_2r(), "t", n_doors=2)), "R13") == "fail"
    assert st(rs.evaluate(with_room(apartment_2r(), "k", n_doors=0)), "R13") == "pass"      # an Open kitchen zone has no door
    assert "R13" not in sets[T.R12].ids


# ------------------------------------------------------------------------------------------------ R8 reach ------------

def test_r8_entrance_not_a_hub_stops_the_walk(sets):
    rs = sets[T.R12]
    m = with_apartment(apartment_2r(), entrance_room="b")
    res = rs.evaluate(m)
    items = res["rules"]["R8"]["items"]
    assert st(res, "R8") == "fail" and [it["kind"] for it in items] == ["entrance_not_hub"]   # no unreached-room items (E12)
    assert st(res, "R11") == "pass"                                                            # a bedroom is not a kitchen


def test_r8_no_entrance_room(sets):
    res = sets[T.R12].evaluate(with_apartment(apartment_2r(), entrance_room=None))
    assert [it["kind"] for it in res["rules"]["R8"]["items"]] == ["no_entrance_room"]
    assert st(res, "R11") == "not_computable"                  # r11.facts: no entrance room, no R11 line


def test_r8_unreached_room(sets):
    m = apartment_2r()
    m["doors"] = [d for d in m["doors"] if d["room"] != "t"]
    res = sets[T.R12].evaluate(finish(m))
    items = res["rules"]["R8"]["items"]
    assert st(res, "R8") == "fail" and [(it["kind"], it["room"]) for it in items] == [("unreached", "t")]
    assert res["rules"]["R8"]["deficit"] == 1.0


def test_r8_entered_from_a_non_hub(sets):
    m = apartment_2r()
    m["doors"] = [d for d in m["doors"] if d["room"] != "t"] + [door("t", "b", origin="designed")]
    res = sets[T.R12].evaluate(finish(m))
    assert [(it["kind"], it["room"]) for it in res["rules"]["R8"]["items"]] == [("entered_from_non_hub", "t")]


def test_r8_chain_through_unreached_hub_and_door_order(sets):
    # a second corridor j reached only through t (a bathroom): j and the bedroom behind it stay unreached
    m = apartment_2r()
    m["rooms"].append(room("j", "Corridor", 6, neighbours={"t": 2, "b": 2}))
    m["doors"] = [door("b", "j")] + [d for d in m["doors"] if d["room"] != "b"] + [door("j", "t")]
    res = sets[T.R12].evaluate(finish(m))
    kinds = {(it["kind"], it["room"]) for it in res["rules"]["R8"]["items"]}
    assert kinds == {("unreached", "b"), ("entered_from_non_hub", "j")}
    # the same tree with j entered from the corridor: every room reached, whatever the order of the doors
    m2 = apartment_2r()
    m2["rooms"].append(room("j", "Corridor", 6, neighbours={"h": 2, "b": 2}))
    m2["doors"] = [door("b", "j")] + [d for d in m2["doors"] if d["room"] != "b"] + [door("j", "h")]
    assert st(sets[T.R12].evaluate(finish(m2)), "R8") == "pass"


def test_r8_open_kitchen_through_a_shared_run(sets):
    rs = sets[T.R12]
    # k shares 2 grids with the living room: reached (R10 fails separately)
    m = with_room(apartment_2r(), "k", neighbours={"l": 2, "h": 2, "t": 3})
    m = with_room(m, "l", neighbours={"h": 2, "k": 2})
    assert st(rs.evaluate(m), "R8") == "pass"
    # k shares 1 grid with the living room, 2 with the corridor: a corridor does not reach an Open kitchen zone
    m = with_room(apartment_2r(), "k", neighbours={"l": 1, "h": 2, "t": 3})
    m = with_room(m, "l", neighbours={"h": 2, "k": 1})
    res = rs.evaluate(m)
    assert [(it["kind"], it["room"]) for it in res["rules"]["R8"]["items"]] == [("unreached", "k")]


def test_r8_invalid_designed_door_is_not_walked(sets):
    # the bathroom's designed door from the corridor lies on a 1-grid run: E12 drops it; with no inferred replacement the
    # bathroom is unreached (R8) and the door fails DOOR
    m = apartment_2r()
    m["doors"] = [d for d in m["doors"] if d["room"] != "t"] + [door("t", "h", origin="designed", run_grids=1, end_distance_grids=0.5)]
    res = sets[T.R12].evaluate(finish(m))
    assert [(it["kind"], it["room"]) for it in res["rules"]["R8"]["items"]] == [("unreached", "t")]
    assert st(res, "DOOR") == "fail"
    # with the inferred replacement (as the completion stores it) the bathroom is reached
    m["doors"].append(door("t", "h", replaces_invalid_designed=True, run_grids=6, end_distance_grids=3.0))
    assert st(sets[T.R12].evaluate(finish(m)), "R8") == "pass"


def test_r8_rule_a_entry_via_open_kitchen(sets):
    rs = sets["e12-kitchen-zone+entry-a"]
    # entrance into the kitchen zone k, which shares 4 grids with the living room: counts as entering the living room
    m = with_apartment(apartment_2r(), entrance_room="k")
    m["doors"] = [d for d in m["doors"] if d["kind"] != "entrance"] + [door("l", "k"), door("h", "l")]
    res = rs.evaluate(finish(m))
    assert st(res, "R8") == "pass"
    assert "R11" not in rs.ids
    # the same under R11-era rules: the entrance fails
    res11 = sets[T.R12].evaluate(finish(m))
    assert [it["kind"] for it in res11["rules"]["R8"]["items"]] == ["entrance_not_hub"]
    assert st(res11, "R11") == "fail"
    # rooms without a stored door behind a redirected entrance: not computable (the completion ran without rule (a))
    m2 = with_apartment(apartment_2r(), entrance_room="k")
    m2["doors"] = [d for d in m2["doors"] if d["kind"] != "entrance" and d["room"] != "b"]
    assert st(rs.evaluate(finish(m2)), "R8") == "not_computable"


# ------------------------------------------------------------------------------------------------ R10, R11, R12 -------

def test_r10_open_kitchen_run(sets):
    rs = sets[T.R12]
    assert st(rs.evaluate(apartment_2r()), "R10") == "pass"
    m = with_room(apartment_2r(), "k", neighbours={"l": 3, "h": 2, "t": 3})
    res = rs.evaluate(m)
    assert st(res, "R10") == "fail" and res["rules"]["R10"]["items"][0]["value"] == 3
    assert res["rules"]["R10"]["items"][0]["deficit"] == pytest.approx(0.25)
    m = with_room(apartment_2r(), "k", neighbours={"l": 1, "h": 2, "t": 3})
    res = rs.evaluate(m)
    it = res["rules"]["R10"]["items"][0]
    assert it["value"] == 0 and it["deficit"] == pytest.approx(1.0)          # E12 reports a 1-grid run as 0 (adjacency)


@pytest.mark.parametrize("entry,typ,status", [("k", "Open kitchen", "fail"), ("t", "Bathroom", "pass"), ("l", "Living room", "pass")])
def test_r11(sets, entry, typ, status):
    res = sets[T.PLAIN].evaluate(with_apartment(apartment_2r(), entrance_room=entry))
    assert st(res, "R11") == status


def test_r11_separate_kitchen():
    rs = rule_alone("R11", 1)
    m = apartment_2r()
    get_room(m, "k")["type"] = "Kitchen"
    m = finish(with_apartment(m, entrance_room="k"))
    assert st(rs.evaluate(m), "R11") == "fail"


def _entrance(**kw):
    base = dict(entrance_entries=2, entrance_on_grid=True, entrance_on_outline=True, entrance_on_door_wall=True,
                entrance_consecutive=True, entrance_same_room=True, entrance_one_room_owns_cells=True, entrance_source="designed")
    base.update(kw)
    return with_apartment(apartment_2r(), **base)


def test_r12_only_with_entrance_entries(sets):
    rs = sets[T.R12]
    assert st(rs.evaluate(apartment_2r()), "R12") == "not_applicable"
    assert rs.evaluate(apartment_2r())["passed"] is True
    assert st(rs.evaluate(_entrance()), "R12") == "pass"
    for bad in (dict(entrance_entries=3, entrance_on_grid=None, entrance_consecutive=None), dict(entrance_entries=1),
                dict(entrance_on_door_wall=False), dict(entrance_consecutive=False), dict(entrance_same_room=False),
                dict(entrance_one_room_owns_cells=False), dict(entrance_on_grid=False), dict(entrance_on_outline=False)):
        assert st(rs.evaluate(_entrance(**bad)), "R12") == "fail", bad
    assert st(rs.evaluate(_entrance(entrance_on_door_wall=None)), "R12") == "not_computable"     # shape without a door wall
    assert "R12" not in sets[T.PLAIN].ids


# ------------------------------------------------------------------------------------------------ Furnisher, gate ----

def _furn(score, complete=True, error=None):
    return with_apartment(apartment_2r(), furnisher={"score": score, "complete": complete, "error": error, "incomplete_rooms": 0})


def test_f60_and_d1a(sets):
    rs = sets[T.R12]
    r = rs.evaluate(_furn(60.0))
    assert st(r, "F60") == "pass" and st(r, "D1a") == "fail" and r["rules"]["D1a"]["items"][0].get("kind") is None
    assert st(rs.evaluate(_furn(59.99)), "F60") == "fail"
    assert st(rs.evaluate(_furn(95.0, complete=False)), "F60") == "fail"
    assert st(rs.evaluate(_furn(95.0, error="Furnisher error")), "F60") == "fail"
    r = rs.evaluate(_furn(90.0))
    assert st(r, "D1a") == "pass" and r["passed"] is True
    assert st(rs.evaluate(_furn(89.99)), "D1a") == "fail"
    none = rs.evaluate(with_apartment(apartment_2r(), furnisher=None))
    assert st(none, "F60") == "not_computable" and st(none, "D1a") == "not_computable" and none["passed"] is False


def test_d1a_fails_through_valid(sets):
    rs = sets[T.R12]
    r = rs.evaluate(with_room(apartment_2r(), "b", cells=25, area_m2=round(25 * 0.390625, 3)))
    assert st(r, "R2") == "fail" and st(r, "D1a") == "fail"
    assert r["rules"]["D1a"]["items"][0]["kind"] == "valid_failed"
    assert r["valid"] == "fail" and r["gate"] == "fail"


# ------------------------------------------------------------------------------------------------ R1 programme --------

# E10's programme_fail (rules.py as E12's checker imports it, kitchen-zone rule) on each programme, recorded in
# tests/fixtures/golden_paper/rules_data.json by stc/tools/fixtures/record_paper_goldens.py (rebuild R5, commit af53bf8; removed in slice 4)
PROGRAMME_FAIL = {(apt, tuple(types)): expected for apt, types, expected in H.golden("rules_data")["programme_fail"]}
PROGRAMMES = H.PROGRAMMES


@pytest.mark.parametrize("apt,types", PROGRAMMES)
def test_r1_programme_equals_e10_programme_fail(apt, types):
    expected = PROGRAMME_FAIL[(apt, tuple(types))]      # E10's programme_fail, recorded
    rs = rule_alone("R1", 2)
    m = {"parse": {"ok": True}, "apartment": {"type": apt, "room_types": list(types)}}
    res = rs.evaluate(m)
    if not expected:
        assert st(res, "R1") == "pass"
    else:
        items = res["rules"]["R1"]["items"]
        assert [it["message"] for it in items] == ["R1 " + f for f in expected]
        assert res["rules"]["R1"]["deficit"] == float(len(expected))          # 1.0 per checker line


def test_r1_not_computable_without_type():
    res = rule_alone("R1", 2).evaluate({"parse": {"ok": True}, "apartment": {"room_types": ["Studio"]}})
    assert st(res, "R1") == "not_computable"


def test_r1_v1_and_r2_v2_round1_open_kitchen():
    rs = R.compile_ruleset(RS.resolve("e12-round1-no-kitchen-zone"))
    m = apartment_2r()                                          # an Open kitchen zone is not a type of round 1: R1 fails
    assert st(rs.evaluate(m), "R1") == "fail"
    m2 = copy.deepcopy(m)
    m2["rooms"] = [r for r in m2["rooms"] if r["char"] != "k"]
    m2 = finish(m2)                                             # no kitchen at all: allowed in round 1, but the living room
    r = rs.evaluate(m2)                                         # then needs 16 + 6 m2 (57 cells): 42 cells fail R2
    assert st(r, "R1") == "pass" and st(r, "R2") == "fail" and r["rules"]["R2"]["items"][0]["room"] == "l"
    m3 = with_room(m2, "l", cells=57, area_m2=round(57 * 0.390625, 3))
    assert st(rs.evaluate(m3), "R2") == "pass"


# ------------------------------------------------------------------------------------------------ format -------------

def test_applies_to_apt_types_and_filters():
    f = {"rule": "filter:bedroom-area", "version": 1, "level": "room", "applies_to": {"room_types": ["Bedroom"], "apt_types": ["3r"]},
         "measure": "room.area_m2", "op": ">=", "param": 12, "range": [8, 20, 0.39], "origin": {"decision": "test", "by": "test", "date": "2026-10-13"}}
    rs = R.compile_ruleset({"ruleset": "t", "rules": [f], "valid": ["filter:bedroom-area"], "gate": []})
    assert st(rs.evaluate(apartment_2r()), "filter:bedroom-area") == "not_applicable"
    m = with_apartment(apartment_2r(), type="3r")
    assert st(rs.evaluate(m), "filter:bedroom-area") == "fail"


def test_unknown_fields_and_bad_expressions_are_rejected():
    with pytest.raises(R.RuleError):
        R.compile_rule({"rule": "X", "level": "room", "measure": "room.area_m2", "op": ">=", "param": 1, "colour": "red"})
    with pytest.raises(R.RuleError):
        R.compile_rule({"rule": "X", "level": "room", "measure": "room.area_m2", "op": "=~", "param": 1})
    with pytest.raises(R.RuleError):
        R.compile_rule({"rule": "X", "level": "room", "when": "__import__('os')", "measure": "room.area_m2", "op": ">=", "param": 1})
    with pytest.raises(R.RuleError):
        R.compile_rule({"rule": "X", "level": "room", "measure": "door.kind", "op": "==", "param": "interior"})


def test_null_rule():
    assert R.compare(None, "==", None) is True
    assert R.compare(None, ">=", 3) is R.NC
    assert R.compare(R.NC, "==", None) is R.NC
    assert R.compare(2, "in", [1, 2]) is True
