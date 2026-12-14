"""The two checks from the architect's ratings of round 3 (H196, T021, IN38): bedroom-largest (BEDL: no children's room larger
than the bedroom, the floor inside the walls) and kitchen-off-living-open (KOPEN: a kitchen reached only from the living
room or studio is open to it, by the open kitchen's definition), on the design facts (`tools.design_facts`, the rules of
`rules.builtin_design`) and on the plan C243."""
from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from stc.evals import rules as RU
from stc.evals import rulesets as RS
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import status as S
from stc.floorplan import tools as TL

HERE = Path(__file__).resolve().parent
FAKES = HERE / "floorplan_fakes"
C243 = "007ac284d4022a506c0b34b6dd7ebf217a096b0e37f3272021220706455852cb"
NEW = {"bedroom-largest": "BEDL", "kitchen-off-living-open": "KOPEN"}


@pytest.fixture(scope="module")
def c243():
    return B.from_archive(C243[:12])


@pytest.fixture(scope="module")
def plan():
    return json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))


def judge(check: str, design: dict):
    m = {"apartment": {"type": "4r", "plan2_checks": {"design": design}}, "rooms": [], "doors": [], "pairs": []}
    return RU.CompiledRule({"rule": "X", "version": 1, "level": "apartment", "builtin": "design", "args": {"check": check}})(RU.Ctx(m))


TYPES = {"h": "Corridor", "l": "Living room", "b": "Bedroom", "c": "Children", "d": "Children", "k": "Kitchen", "t": "Bathroom"}


def facts(sleeping=None, kitchens=None, types=None) -> dict:
    return {"types": dict(types or TYPES), "sleeping_m2": {"b": 14.0, "c": 12.0, "d": 10.5} if sleeping is None else sleeping,
            "kitchens": {"k": {"kind": "closed", "opening_grids": 0, "living_neighbours": [], "connections": ["h"],
                               "only_via_living": False}} if kitchens is None else kitchens}


# ── BEDL on the facts ──

def test_bedroom_largest_passes_fails_and_names_the_rooms():
    assert judge("bedroom_largest", facts())[0] == "pass"
    st, items, _ = judge("bedroom_largest", facts(sleeping={"b": 11.7, "c": 14.1, "d": 9.0}))
    assert st == "fail" and [i["room"] for i in items] == ["c"]
    assert "Children's room 'c' (14.10 m²) is larger than the bedroom 'b' (11.70 m²)" in items[0]["message"]
    assert items[0]["value"] == 14.1 and items[0]["param"] == 11.7


def test_bedroom_largest_equal_area_passes():
    assert judge("bedroom_largest", facts(sleeping={"b": 12.5, "c": 12.5, "d": 12.504}))[0] == "pass"
    assert judge("bedroom_largest", facts(sleeping={"b": 12.5, "c": 12.51, "d": 9}))[0] == "fail"


def test_bedroom_largest_the_largest_of_several_bedrooms_counts():
    t = dict(TYPES, d="Bedroom")
    assert judge("bedroom_largest", facts(sleeping={"b": 10.0, "c": 13.0, "d": 14.0}, types=t))[0] == "pass"
    st, items, _ = judge("bedroom_largest", facts(sleeping={"b": 10.0, "c": 13.0, "d": 12.0}, types=t))
    assert st == "fail" and "than the bedroom 'd' (12.00 m²)" in items[0]["message"]


def test_bedroom_largest_not_applicable():
    assert judge("bedroom_largest", facts(sleeping={"b": 14.0}))[0] == "not_applicable"            # no children's room
    t = dict(TYPES, b="Children")
    assert judge("bedroom_largest", facts(sleeping={"b": 14.0, "c": 12.0}, types=t))[0] == "not_applicable"   # no bedroom
    assert judge("bedroom_largest", {"types": TYPES})[0] == "not_computable"                     # facts before H196


# ── KOPEN on the facts ──

def kitchen(**kw) -> dict:
    k = {"kind": "closed", "opening_grids": 0, "living_neighbours": ["l"], "connections": ["l"], "only_via_living": True}
    k.update(kw)
    return {"k": k}


def test_kitchen_open_fails_a_closed_kitchen_reached_only_from_the_living_room():
    st, items, _ = judge("kitchen_open", facts(kitchens=kitchen()))
    assert st == "fail" and items[0]["room"] == "k"
    assert "Kitchen 'k' is reached only from the living room 'l' and is closed to it (it has only a door)" in items[0]["message"]
    st, items, _ = judge("kitchen_open", facts(kitchens=kitchen(opening_grids=2)))
    assert st == "fail" and "its widest straight opening toward it is 1.25 m" in items[0]["message"]


def test_kitchen_open_passes_a_kitchen_with_a_door_to_the_hall_too():
    assert judge("kitchen_open", facts(kitchens=kitchen(connections=["h", "l"], only_via_living=False)))[0] == "pass"


def test_kitchen_open_not_applicable_without_a_separate_kitchen():
    assert judge("kitchen_open", facts(kitchens={}))[0] == "not_applicable"
    assert judge("kitchen_open", facts(kitchens=kitchen(kind="open", opening_grids=4)))[0] == "not_applicable"
    assert judge("kitchen_open", {"types": TYPES})[0] == "not_computable"


# ── on the plan C243 (open kitchen zone a on the living room d, a hall c) ──

def lines(c: dict) -> dict:
    return {x["id"]: x for x in c["lines"] if x["file"] == "criteria"}


def as_kitchen(plan: dict, doors=(), open_=()) -> dict:
    p = copy.deepcopy(plan)
    p["legend"]["a"] = "Kitchen"
    p["doors"] = p["doors"] + [dict(d) for d in doors]
    if open_:
        p["open"] = [dict(e) for e in open_]
    return p


DOOR_AD = [{"room": "a", "from": "d", "at": [1.5, 6]}, {"room": "a", "from": "d", "at": [2.5, 6]}]


def test_c243_both_lines_not_applicable_on_the_valid_plan(c243, plan):
    files = DF.load(DF.master_dir())
    c = TL.check_plan(c243, plan, files)
    ln = lines(c)
    assert c["valid"] is True
    for lid in NEW:
        assert ln[lid]["verdict"] == "not applicable" and ln[lid]["how"] == "none", ln[lid]
    assert {"BEDL v1", "KOPEN v1"} <= set(c["design_rules"])


def test_c243_a_kitchen_with_a_door_from_the_living_room_only_fails(c243, plan):
    c = TL.check_plan(c243, as_kitchen(plan, doors=DOOR_AD), DF.load(DF.master_dir()))
    ln = lines(c)["kitchen-off-living-open"]
    assert c["valid"] is False and ln["verdict"] == "not met" and ln["how"] == "tool"
    assert "Kitchen 'a' is reached only from the living room 'd' and is closed to it (it has only a door)" in ln["why"]


def test_c243_a_narrow_opening_is_closed_and_the_full_opening_is_open(c243, plan):
    narrow = [{"rooms": ["a", "d"], "at": [1.5, 6]}, {"rooms": ["a", "d"], "at": [2.5, 6]}]
    ln = lines(TL.check_plan(c243, as_kitchen(plan, open_=narrow), DF.load(DF.master_dir())))["kitchen-off-living-open"]
    assert ln["verdict"] == "not met" and "its widest straight opening toward it is 1.25 m" in ln["why"]
    full = [{"rooms": ["a", "d"], "at": [x + 0.5, 6]} for x in range(4)]
    ln = lines(TL.check_plan(c243, as_kitchen(plan, open_=full), DF.load(DF.master_dir())))["kitchen-off-living-open"]
    assert ln["verdict"] == "not applicable"


def test_c243_the_facts_hold_the_floor_inside_the_walls(c243, plan):
    r = TL.run_measure(c243, plan, files=DF.load(DF.master_dir()))
    d = r["meas"]["m"]["apartment"]["plan2_checks"]["design"]
    room = next(y for y in r["meas"]["m"]["rooms"] if y["type"] == "Bedroom")
    assert d["sleeping_m2"] == {room["char"]: round(TL.room_area_m2(room), 6)}
    (k, x), = d["kitchens"].items()
    assert x["kind"] == "open" and x["only_via_living"] is True


# ── the lines in the master, the status and the rule set ──

def test_the_master_ticks_the_two_lines_and_the_status_names_them():
    files = DF.load(DF.master_dir())
    add = {e["rule"] for e in TL.ticks_overlay(files)["add"]}
    assert set(NEW.values()) <= add
    st = S.read(files)
    by = {(x["file"], x["id"]): x for x in st["lines"]}
    for lid in NEW:
        assert by[("criteria", lid)]["state"] == "script", by[("criteria", lid)]
    for rid in NEW.values():
        assert RS.library_rule(rid, 1)["builtin"] == "design"
