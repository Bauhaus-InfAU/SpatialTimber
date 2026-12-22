"""The checks and measures from the architect's ratings of rounds 1 and 2 (H194, T021): the design facts of a plan
(`tools.design_facts`), the rules HALLF, ENTH, SLEEPH, ENCL, JOG and HALLD (`rules.builtin_design`) with the numbers of
their lines, the open hall (it passes the new checks; the hall sees the living room's windows), the measures open-hall, day-space-shape,
wall-jogs, hall-area-per-door and size-relations, and the report phase of a recorded round-2 run."""
from __future__ import annotations

from stc import config  # rebuild R1

import copy
import importlib
import json
import sys
from pathlib import Path

import pytest

from stc.evals import rules as RU
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import status as S
from stc.floorplan import tools as TL

HERE = Path(__file__).resolve().parent
FAKES = HERE / "floorplan_fakes"
OLD = FAKES / "design_old_form"
REPO = HERE.parents[1]
C243 = "007ac284d4022a506c0b34b6dd7ebf217a096b0e37f3272021220706455852cb"
# H211 (IN48, IN49): the line furniture-dining-table-exception left again, the id is the one of before H206 (with the line, H206 to H208: fcccf5a2..; H196: BEDL and KOPEN, before: c45ce698..), and the
# set in force furnisher-8b81e91 names itself in the id (before 2026-12-20 furnisher-8130eaf; before H206 the set in force was pinned, which adds nothing)
MASTER_ID = "base-2026-10-22+e6e9b922e29e64e79addadad37c353e4391df520142f75754593cc103c0684eb@furnisher-8b81e91"
OLD_ID = "base-2026-10-22+2421abe968a67ddbffaf50011322484702125f7ee1fc3d15e30fbbc48494d540@furnisher-8b81e91"  # H206: the set in force names itself (before: without the set's name)
NEW_LINES = ("no-hall-on-facade", "entrance-into-hall", "sleeping-rooms-off-the-hall", "private-rooms-enclosed")


@pytest.fixture(scope="module")
def c243():
    return B.from_archive(C243[:12])


@pytest.fixture(scope="module")
def plan():
    return json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))


def judge(rule: dict, design: dict):
    """One design rule on a measure dict holding only the design facts."""
    m = {"apartment": {"type": "3r", "plan2_checks": {"design": design}}, "rooms": [], "doors": [], "pairs": []}
    return RU.CompiledRule(dict({"rule": "X", "version": 1, "level": "apartment", "builtin": "design"}, **rule))(RU.Ctx(m))


FACTS = {"apt_rooms": 3, "entrance_room": "h", "entrance_room_type": "Corridor",
         "types": {"h": "Corridor", "l": "Living room", "b": "Bedroom", "c": "Children", "t": "Bathroom"},
         "halls": {"h": {"facade_grids": 0, "connections": ["b", "entrance", "l", "t"], "n_connections": 4, "area_m2": 6.0,
                         "m2_per_connection": 1.5, "open_to": {}}},
         "sleeping_via_day": {}, "not_enclosed": {}, "separated": {"b": True, "c": True}, "walk_through": {},
         "wall_jogs": [], "day_space": {"rooms": ["l"], "corners": 4, "edges_grids": [6, 6, 8, 8]}}


def facts(**kw) -> dict:
    d = copy.deepcopy(FACTS)
    d.update(kw)
    return d


# ── the rules on the facts ──

def test_each_design_rule_passes_a_plan_that_meets_it():
    for args in ({"check": "hall_facade", "max_grids": 0}, {"check": "entrance_hall", "min_rooms": 2},
                 {"check": "sleeping_via_day", "max_count": 0}, {"check": "enclosed"},
                 {"check": "wall_jog", "offset_grids": 1, "max_count": 0}, {"check": "hall_per_door", "max_m2": 2.0}):
        st, items, _ = judge({"args": args}, facts())
        assert st == "pass" and items == [], args


def test_the_failures_name_the_room():
    halls = copy.deepcopy(FACTS["halls"])
    halls["h"]["facade_grids"] = 2
    st, items, _ = judge({"args": {"check": "hall_facade", "max_grids": 0}}, facts(halls=halls))
    assert st == "fail" and items[0]["room"] == "h" and "Hall 'h' has 1.25 m of outside wall" in items[0]["message"]
    st, items, _ = judge({"args": {"check": "entrance_hall", "min_rooms": 2}}, facts(entrance_room="l", entrance_room_type="Living room"))
    assert st == "fail" and "the entrance opens into the living room 'l', not into a hall" in items[0]["message"]
    st, items, _ = judge({"args": {"check": "sleeping_via_day", "max_count": 0}}, facts(sleeping_via_day={"c": "l"}))
    assert st == "fail" and items[0]["message"].endswith("Children's room 'c' is reached only through the living room 'l'")
    st, items, _ = judge({"args": {"check": "enclosed"}}, facts(not_enclosed={"b": ["h"]}))
    assert st == "fail" and "Bedroom 'b' is open to the hall 'h'" in items[0]["message"]
    jog = {"offset_grids": 1, "at": [5, 4], "runs": [["v", 5, 0, 4], ["v", 6, 4, 9]]}
    st, items, _ = judge({"args": {"check": "wall_jog", "offset_grids": 1, "max_count": 0}}, facts(wall_jogs=[jog]))
    assert st == "fail" and "steps aside by 0.625 m at [5, 4]" in items[0]["message"]
    halls = copy.deepcopy(FACTS["halls"])
    halls["h"].update(area_m2=10.0, m2_per_connection=2.5)
    st, items, _ = judge({"args": {"check": "hall_per_door", "max_m2": 2.0}}, facts(halls=halls))
    assert st == "fail" and items[0]["value"] == 2.5 and "2.50 m² of floor per door" in items[0]["message"]


def test_the_numbers_of_a_rule_change_its_verdict():
    one = facts(sleeping_via_day={"c": "l"})
    assert judge({"args": {"check": "sleeping_via_day", "max_count": 1}}, one)[0] == "pass"
    assert judge({"args": {"check": "entrance_hall", "min_rooms": 4}}, facts(entrance_room="l", entrance_room_type="Living room"))[0] == "pass"
    jog2 = {"offset_grids": 2, "at": [5, 4], "runs": []}
    assert judge({"args": {"check": "wall_jog", "offset_grids": 1, "max_count": 0}}, facts(wall_jogs=[jog2]))[0] == "pass"
    assert judge({"args": {"check": "wall_jog", "offset_grids": 2, "max_count": 0}}, facts(wall_jogs=[jog2]))[0] == "fail"


def test_without_facts_the_rule_is_not_computable():
    m = {"apartment": {"type": "3r", "plan2_checks": {"design": None, "design_error": "ValueError: x"}}, "rooms": [], "doors": [], "pairs": []}
    st, items, why = RU.CompiledRule({"rule": "X", "version": 1, "level": "apartment", "builtin": "design", "args": {"check": "enclosed"}})(RU.Ctx(m))
    assert st == "not_computable" and "ValueError: x" in why[0]


# ── the geometry helpers ──

def test_outline_corners_and_steps():
    rect = {(x, y) for x in range(4) for y in range(3)}
    assert TL.outline_of(rect) == {"corners": 4, "edges_grids": [3, 3, 4, 4]}
    ell = rect | {(x, 3) for x in range(3)}         # a step of one grid square on top
    o = TL.outline_of(ell)
    assert o["corners"] == 6 and sorted(o["edges_grids"]) == [1, 1, 3, 3, 4, 4]


def test_wall_jogs_find_a_wall_that_steps_aside():
    runs = [("h", 5, 0, 9), ("h", 6, 9, 13), ("v", 3, 0, 5), ("v", 8, 0, 5)]
    js = TL.wall_jogs(runs)
    assert [(j["offset_grids"], j["at"]) for j in js] == [(1, [9, 5.5])]
    assert TL.wall_jogs([("v", 2, 0, 4), ("v", 4, 4, 8)])[0]["offset_grids"] == 2


# ── on a plan: C243 (a 2-room apartment with a hall) ──

def variant(plan: dict, doors_out=(), doors_in=(), open_=()) -> dict:
    p = copy.deepcopy(plan)
    p["doors"] = [d for d in p["doors"] if tuple(d["at"]) not in {tuple(a) for a in doors_out}] + [dict(d) for d in doors_in]
    if open_:
        p["open"] = [dict(e) for e in open_]
    return p


def lines(c: dict) -> dict:
    return {x["id"]: x for x in c["lines"] if x["file"] == "criteria"}


def test_the_master_ticks_the_four_lines_and_its_id_is_pinned(c243, plan):
    files = DF.load(DF.master_dir())
    assert TL.effective_ruleset(files)["ruleset"] == MASTER_ID
    assert TL.effective_ruleset(DF.load(OLD))["ruleset"] == OLD_ID          # a file without the lines: unchanged
    c = TL.check_plan(c243, plan, files)
    assert c["valid"] is True and all(lines(c)[k]["verdict"] == "met" and lines(c)[k]["how"] == "tool" for k in NEW_LINES)
    assert {"ENCL v1", "ENTH v1", "HALLF v1", "SLEEPH v1"} <= set(c["design_rules"]) and "JOG v1" not in c["design_rules"]


def test_a_bedroom_reached_through_the_living_room(c243, plan):
    p = variant(plan, doors_out=[[12.5, 5], [13.5, 5]], doors_in=[{"room": "e", "from": "d", "at": [10, 2.5]}, {"room": "e", "from": "d", "at": [10, 3.5]}])
    c = TL.check_plan(c243, p, DF.load(DF.master_dir()))
    ln = lines(c)["sleeping-rooms-off-the-hall"]
    assert c["valid"] is False and ln["verdict"] == "not met" and "Bedroom 'e' is reached only through the living room 'd'" in ln["why"]


def test_a_bedroom_open_to_the_hall(c243, plan):
    p = variant(plan, doors_out=[[12.5, 5], [13.5, 5]], open_=[{"rooms": ["c", "e"], "at": [12.5, 5]}, {"rooms": ["c", "e"], "at": [13.5, 5]}])
    c = TL.check_plan(c243, p, DF.load(DF.master_dir()))
    ln = lines(c)["private-rooms-enclosed"]
    assert c["valid"] is False and ln["verdict"] == "not met" and "Bedroom 'e' is open to the hall 'c'" in ln["why"]


def test_the_open_hall_passes_the_new_checks(c243, plan):
    """The wall between the hall c and the living room d left out: the plan stays valid and meets the four new lines
    (the bedroom behind the hall is not reached only through the living room); zoning-paths and walk-through-rooms keep
    AP44's reading (open_walls.md open point 6: the open hall is day zone, 1 and 2) and the measure open-hall gives the
    counts with the hall kept as circulation beside it (0 and 0); the hall sees the living room's windows (open point 7)."""
    p = variant(plan, doors_out=[[8.5, 5], [9.5, 5]], open_=[{"rooms": ["c", "d"], "at": [8.5, 5]}, {"rooms": ["c", "d"], "at": [9.5, 5]}])
    files = DF.load(DF.master_dir())
    r = TL.run_measure(c243, p, files=files)
    c = TL.check_plan(c243, p, files, run=r)
    assert c["valid"] is True and all(lines(c)[k]["verdict"] == "met" for k in NEW_LINES)
    v = TL.measure_values(c243, p, run=r, files=files)["values"]
    assert v["zoning-paths"]["count"] == 1 and v["walk-through-rooms"]["count"] == 2
    assert v["open-hall"]["if_the_hall_stays_circulation"] == {"zoning_paths": 0, "walk_through_rooms": 0}
    hall = next(h for h, t in v["room-area"]["types"].items() if t == "Corridor")
    assert v["open-hall"]["count"] == 1 and v["open-hall"]["halls"][hall]["open_m"] == 1.25
    v0 = TL.measure_values(c243, plan, files=files)["values"]
    assert v["hall-daylight"]["hall_area_beyond_m2"] <= v0["hall-daylight"]["hall_area_beyond_m2"]
    assert len(v["day-space-shape"]["rooms"]) == len(v0["day-space-shape"]["rooms"]) + 1


def test_the_new_measures_on_the_valid_plan(c243, plan):
    v = TL.measure_plan(c243, plan, DF.load(DF.master_dir()))
    m = v["measures"]
    assert {"open-hall", "day-space-shape", "wall-jogs", "hall-area-per-door", "size-relations"} <= set(m)
    assert m["open-hall"]["count"] == 0 and m["wall-jogs"]["by_offset_m"].keys() == {"0.625", "1.25", "1.875"}
    hp = m["hall-area-per-door"]
    (h, x), = hp["halls"].items()
    assert x["doors_and_openings"] == 4 and abs(x["m2_per_door"] * 4 - x["area_m2"]) < 0.01 and hp["largest"] == x["m2_per_door"]
    assert 0 < m["size-relations"]["largest_sleeping_room_to_living"] < 2


# ── the numbers of the lines ──

def with_bold(files: dict, lid: str, bold: list[str], tick: bool | None = None) -> dict:
    out = copy.deepcopy(files)
    x = next(x for x in out["criteria"] if x["id"] == lid)
    x["bold"] = list(bold)
    if tick is not None:
        x["ticked"] = tick
    return out


def entry(files: dict, rid: str) -> dict:
    return next(e for e in TL.ticks_overlay(files)["add"] if e["rule"] == rid)


def test_the_checks_read_the_numbers_of_their_lines():
    m = DF.load(DF.master_dir())
    assert "args" not in entry(m, "ENTH") and "args" not in entry(m, "SLEEPH")        # the master's numbers: the rule's own
    assert entry(with_bold(m, "entrance-into-hall", ["3"]), "ENTH")["args"]["min_rooms"] == 3
    assert entry(with_bold(m, "sleeping-rooms-off-the-hall", ["1"]), "SLEEPH")["args"]["max_count"] == 1
    assert entry(with_bold(m, "no-wall-jog", ["1.25 m"], tick=True), "JOG")["args"]["offset_grids"] == 2
    assert entry(with_bold(m, "short-hall", ["2.5 m²"], tick=True), "HALLD")["args"]["max_m2"] == 2.5
    x = next(x for x in with_bold(m, "no-wall-jog", ["0.7 m"])["criteria"] if x["id"] == "no-wall-jog")
    assert DF.read_line(x)["status"] == "judge"            # off the grid: the agents judge it, with the reason
    assert TL.effective_ruleset(with_bold(m, "entrance-into-hall", ["3"]))["ruleset"] != MASTER_ID


def test_the_status_names_every_new_line():
    st = S.read(DF.load(DF.master_dir()))
    by = {(x["file"], x["id"]): x for x in st["lines"]}
    for k in NEW_LINES:
        assert by[("criteria", k)]["state"] == "script", k
    for k in ("open-hall", "day-space-shape", "wall-jogs", "hall-area-per-door", "size-relations"):
        assert by[("measures", k)]["state"] == "script", k
    assert by[("criteria", "no-wall-jog")]["state"] == "not read" and "unticked" in by[("criteria", "no-wall-jog")]["why"]
    # the strategy's id was open-hall, the id of the measure too (H194); ids are unique across the four files (DP22,
    # test_brief_titles), so the strategy is open-hall-to-living since H208
    assert by[("strategies", "open-hall-to-living")]["state"] == "agents" and ("strategies", "facade-to-habitable") not in by


# ── the report phase of a recorded round-2 run ──

def test_the_report_phase_starts_with_the_report_tool():
    """Sonnet on A2-2r in round 2 began its report with `python tools/report.py` (no Write of the report): the report
    phase is now counted from that call (before H194 it was missing and its 11.7 s sat in "between")."""
    sys.path.insert(0, str(config.library_root() / "tools" / "rounds"))
    try:
        aggregate = importlib.import_module("aggregate")
    finally:
        sys.path.remove(str(config.library_root() / "tools" / "rounds"))
    row = aggregate.process(HERE / "rounds_fixtures" / "round2_A2-2r_sonnet", "claude")
    assert row["report_s"] == 11.6 and row["between_s"] == 4.8 and row["before_first_drawing_s"] == 28.4
