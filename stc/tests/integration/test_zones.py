"""Extra zone types (H050, DP24): `floorplan-designer/zones.md`, plans with zones, the check and the measures.

The real case is J1's plan of F1-07 (the architect's project `Test design studio`, copied into `zones_fixtures/`): a 4-room
apartment with a corner loggia drawn as a zone named "Loggia", which the checker refused before ("unknown room type
Loggia"). The tool tests read the frozen copy of the four design files (`floorplan_fakes/design`) and a frozen copy of
the zone list (`zones_fixtures/zones.md`), so later edits of the master copies do not change what they assert. The
golden file `zones_fixtures/golden_no_zones.json` holds the check and measure output of five plans without zones, taken
with the code before H050 (twice, identical), so the treatment of zones leaves every plan without zones unchanged. No
agent is called; the archive is only read (the brief of the 2r pool shape 007ac284d402).
"""
from __future__ import annotations

import copy
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import runfolder as RF
from stc.floorplan import tools as TL
from stc.floorplan import zones as Z

HERE = Path(__file__).parent
FX = HERE / "zones_fixtures"
FAKES = HERE / "floorplan_fakes"
BALCONY = ("- [x] **Balcony.** An outdoor platform on the facade. It is outdoor and does not count toward the living area. It lies "
           "on a facade, is entered from the living room or the bedroom, and is at least **1.25 m** deep and at least **3 m²** in "
           "area. <!-- id: balcony -->\n")


def load(name):
    return json.loads((FX / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def files():
    return DF.load(FAKES / "design")


@pytest.fixture(scope="module")
def zt():
    return Z.load(FX / "zones.md")


@pytest.fixture(scope="module")
def f107():
    return load("J1_F1-07.brief.json"), load("J1_F1-07.layout.json")


@pytest.fixture(scope="module")
def c243():
    return B.from_archive("007ac284d402")


def with_balcony(plan, cells, door_from="d", doors=((1.5, 2), (2.5, 2))):
    """C243's valid plan with a zone 'v' Balcony on `cells` [(x, y)], entered from `door_from` at `doors`."""
    p = copy.deepcopy(plan)
    g = [list(r) for r in p["grid"]]
    H = len(g)
    for (x, y) in cells:
        g[H - 1 - y][x] = "v"
    p["grid"] = ["".join(r) for r in g]
    p["legend"]["v"] = "Balcony"
    p["doors"] += [{"room": "v", "from": door_from, "at": list(at)} for at in doors]
    return p


def cli(*args, timeout=300):
    return subprocess.run([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", *map(str, args)],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout,
                          env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8"))


def design_copy(tmp_path, files_dir):
    d = tmp_path / "design"
    d.mkdir()
    for f in DF.FILES:
        t = (files_dir / f"{f}.md").read_text(encoding="utf-8")
        (d / f"{f}.md").write_text(t, encoding="utf-8", newline="\n")
    return d


# ------------------------------------------------------------------------------------------------ the zone list ---

def test_the_zone_list_reads_the_loggia_line(zt):
    lo = Z.type_named(zt, "loggia")
    assert lo and lo["ticked"] and lo["id"] == "loggia" and lo["name"] == "Loggia"
    assert (lo["outdoor"], lo["counts"], lo["facade"], lo["entry"]) == (True, False, True, ["Living room"])
    assert (lo["min_depth_m"], lo["min_area_m2"], lo["unread"]) == (1.5, 6.0, [])
    master = Z.load()
    assert master["source"].startswith("floorplan-designer/zones.md")
    ml = Z.type_named(master, "Loggia")
    assert ml and ml["ticked"] and ml["unread"] == [], "the master's loggia line is read in full"
    raw = Z.master_path().read_text(encoding="utf-8")
    assert "—" not in raw and "## How to add a zone type" in raw


def test_lines_the_tools_cannot_read_and_names_they_refuse():
    text = ("- [x] **Winter garden.** A glazed room on the facade, heated in winter. It lies on a facade, is entered from the "
            "living room or the pantry, and is at least **2 m** deep, at least **8 m²** in area and at least **3 m** wide. <!-- id: wg -->\n"
            "- [x] **Bedroom.** A room named like a room type. It is indoor. <!-- id: bed -->\n"
            "- [x] Storage without a title. It is indoor. <!-- id: st -->\n")
    zl = Z.parse(text, "test")
    assert [t["name"] for t in zl["types"]] == ["Winter garden"]
    wg = zl["types"][0]
    u = " | ".join(wg["unread"])
    assert "outdoor or indoor" in u and "living area" in u and "pantry" in u and "3 m" in u
    assert wg["entry"] is None and (wg["min_depth_m"], wg["min_area_m2"]) == (2.0, 8.0)
    assert any("room type 'Bedroom'" in n for n in zl["notes"]) and any("no title" in n for n in zl["notes"])


# ----------------------------------------------------------------------------------------------- J1's real case ---

H117 = "base-2026-10-21"          # the rule set of the wall centre lines (H127: the tools judge inside the walls, AP49)


def h117(b, p, zones, files):
    """A plan measured and judged by the rule set of H117: the zone tests that need a valid plan keep their premise."""
    return TL.run_measure(b, p, zones, files=files, ruleset=H117)


def test_j1_loggia_plan_now_checks(f107, files, zt):
    """J1's F1-07: the standard parts judged as before the loggia (every ticked criterion covered and met), the loggia
    judged against its line; the measures keep the living area without it and report it apart. Judged by the rule set of
    H117 (on the wall centre lines; inside the walls, AP49, the plan is not valid)."""
    b, p = f107
    c = TL.check_plan(b, p, files, zones=zt, run=h117(b, p, zt, files))
    assert c["valid"] is True and c["target"] is True and c["failures"] == []
    crit = [x for x in c["lines"] if x["file"] == "criteria"]
    assert crit and all(x["covered"] and x["verdict"] == "met" for x in crit), [x for x in crit if x["verdict"] != "met"]
    cl = next(x for x in crit if x["id"] == "complete-layout")
    assert "'g' Loggia lie outside the rooms" in cl["why"]
    assert sorted(x["type"] for x in c["rooms"]) == sorted(["Open kitchen", "Living room", "Bathroom", "Corridor", "Bedroom", "Children", "Children"])
    (z,) = c["zones"]["zones"]
    assert (z["char"], z["type"], z["line"], z["verdict"]) == ("g", "Loggia", "loggia", "met")
    assert {k: v["verdict"] for k, v in z["parts"].items()} == {"facade": "met", "entry": "met", "depth": "met", "area": "met"}
    assert (z["cells"], z["area_m2"], z["depth_m"]) == (18, 7.03125, 1.875)
    assert z["facade_m"] == {"N": 3.75, "E": 1.875, "S": 0.0, "W": 0.0}
    assert z["doors"] == [{"from": "l", "from_type": "Living room", "at": [[12.5, 19], [13.5, 19]], "width_m": 1.25}]
    t = TL.check_text(c)
    assert "ZONES (" in t and "g Loggia (line loggia): MET" in t and "VALID DESIGN: YES" in t
    m = TL.measure_plan(b, p, files, zones=zt, run=h117(b, p, zt, files))
    assert m["parse_errors"] is None and m["not_computed"] == {}
    W, H, cells = B.cells_of(b)
    assert m["measures"]["net-floor-area"] == {"area_m2": (len(cells) - 18) * 0.390625, "cells": len(cells) - 18}
    ra = m["measures"]["room-area"]
    assert len(ra["rooms"]) == 7 and "Loggia" not in ra["types"].values() and ra["apartment_m2"] == round((len(cells) - 18) * 0.390625, 3)
    zm = m["zones"]
    assert zm["zones"]["g"]["area_m2"] == 7.03125 and zm["zones"]["g"]["outdoor"] is True
    assert zm["zones"]["g"]["counts_toward_living_area"] is False and zm["counted_area_m2"] == 0
    assert zm["net_floor_area_m2"] == zm["net_floor_area_with_counted_zones_m2"] == (len(cells) - 18) * 0.390625
    assert zm["zones"]["g"]["compass"] is None, "the brief gives no north"


def test_j1_loggia_with_north_gives_compass_names(f107, files, zt):
    b, p = f107
    b = dict(b, orientation={"north_deg": 90})
    m = TL.measure_plan(b, p, files, zones=zt)
    assert m["zones"]["zones"]["g"]["compass"] == {"N": "W", "E": "N"}


def test_without_edges_a_zone_gives_no_facade(f107, files, zt):
    b, p = f107
    b = {k: v for k, v in b.items() if k != "edges"}
    r = TL.run_measure(b, p, zt)
    assert not r["brief_used"].get("edges"), "no wall kind is made up from the zone alone"
    c = TL.check_plan(b, p, files, run=r)
    (z,) = c["zones"]["zones"]
    assert z["parts"]["facade"]["verdict"] == "not applicable" and z["verdict"] == "met"
    m = TL.measure_plan(b, p, files, run=r)
    assert "room-outside-wall" in m["not_applicable"] and m["zones"]["zones"]["g"]["facade_m"]["N"] == 0


def test_the_loggia_criterion_follows_the_zone_check(f107, files, zt, tmp_path):
    """The master's unticked line `loggia-in-larger-apartments`, ticked in a project: met with J1's loggia, not met when
    the loggia is folded into the living room, met for a 3-room apartment without one."""
    d = design_copy(tmp_path, FAKES / "design")
    t = (d / "criteria.md").read_text(encoding="utf-8")
    master = {x["id"]: x for x in DF.load(FAKES / "design_old_form")["criteria"]}     # the line left the master (IN27)
    line = "- [x] " + master["loggia-in-larger-apartments"]["text"] + " <!-- id: loggia-in-larger-apartments -->\n"
    (d / "criteria.md").write_text(t + line, encoding="utf-8", newline="\n")
    fs = DF.load(d)
    b, p = f107

    def verdict(b_, p_):
        c = TL.check_plan(b_, p_, fs, zones=zt)
        return next(x for x in c["lines"] if x["id"] == "loggia-in-larger-apartments")

    x = verdict(b, p)
    assert (x["covered"], x["verdict"]) == (True, "met") and "'g'" in x["why"]
    folded = copy.deepcopy(p)
    folded["grid"] = [r.replace("g", "l") for r in p["grid"]]
    folded["legend"].pop("g")
    folded["doors"] = [dd for dd in p["doors"] if dd["room"] != "g"]
    x = verdict(b, folded)
    assert (x["covered"], x["verdict"]) == (True, "not met") and "no zone of the type 'Loggia'" in x["why"]
    b4, p4 = load("J1_F1-04.brief.json"), load("J1_F1-04.layout.json")
    x = verdict(b4, p4)
    assert (x["covered"], x["verdict"]) == (True, "met") and "3-room" in x["why"]
    changed = (d / "criteria.md").read_text(encoding="utf-8").replace("of **4** or more rooms", "of **3** or more rooms")
    (d / "criteria.md").write_text(changed, encoding="utf-8", newline="\n")
    fs = DF.load(d)
    x = verdict(b4, p4)
    # since H187 (IN27, WP-A) the tools read the changed number: from 3 rooms on, this 3-room plan without a loggia fails
    assert (x["covered"], x["verdict"]) == (True, "not met") and "no zone of the type 'Loggia' (a 3-room apartment)" in x["why"], x


# -------------------------------------------------------------------------------------- unknown and added types ---

def test_a_zone_of_an_unknown_type_is_reported_not_a_crash(f107, files, zt):
    b, p = f107
    q = copy.deepcopy(p)
    q["legend"]["g"] = "Winter garden"
    c = TL.check_plan(b, q, files, zones=zt)
    assert c["valid"] is False and c["rules"] == {"parse": "fail"}
    cl = next(x for x in c["lines"] if x["id"] == "complete-layout")
    assert cl["verdict"] == "not met" and "unknown room or zone type 'Winter garden'" in cl["why"] and "zones.md" in cl["why"]
    assert c["zones"]["zones"] == [] and "g" in c["zones"]["unknown"]
    assert "UNKNOWN TYPE: unknown room or zone type 'Winter garden'" in TL.check_text(c)
    m = TL.measure_plan(b, q, files, zones=zt)
    assert m["parse_errors"][0].startswith("unknown room or zone type 'Winter garden'") and m["zones"] is None
    off = {"source": "t", "types": [dict(Z.type_named(zt, "Loggia"), ticked=False)], "notes": []}
    c = TL.check_plan(b, p, files, zones=off)
    assert "not ticked" in c["zones"]["unknown"]["g"] and c["valid"] is False


def test_an_added_zone_type_works_without_code_changes(c243, files, zt):
    """A balcony line added to the zone list in the general form: judged with the standard parts, met and not met (by the
    rule set of H117, where two_room_valid is valid)."""
    zl = Z.parse((FX / "zones.md").read_text(encoding="utf-8") + BALCONY, "test list")
    plan = json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))
    p = with_balcony(plan, [(x, y) for x in range(4) for y in (0, 1)])
    c = TL.check_plan(c243, p, files, zones=zl, run=h117(c243, p, zl, files))
    assert c["valid"] is True and c["target"] is True
    (z,) = c["zones"]["zones"]
    assert (z["type"], z["line"], z["verdict"], z["area_m2"], z["depth_m"]) == ("Balcony", "balcony", "met", 3.125, 1.25)
    assert z["facade_m"]["S"] == 2.5 and z["facade_m"]["W"] == 1.25
    c0 = TL.check_plan(c243, p, files, zones=zt, run=h117(c243, p, zt, files))
    assert "Balcony" in c0["zones"]["unknown"]["v"] and c0["valid"] is False, "without the line the type is unknown"
    narrow = with_balcony(plan, [(x, 0) for x in range(4)], door_from="c", doors=((1.5, 1), (2.5, 1)))
    c = TL.check_plan(c243, narrow, files, zones=zl, run=h117(c243, narrow, zl, files))
    (z,) = c["zones"]["zones"]
    assert z["verdict"] == "not met" and z["parts"]["depth"]["verdict"] == "not met" and z["parts"]["area"]["verdict"] == "not met"
    assert z["parts"]["entry"]["verdict"] == "not met", "door entries that are not on a wall between the zone and 'c'"
    assert c["valid"] is not None, "the standard parts are still judged"


def test_an_unread_zone_line_goes_back_as_judge_yourself(c243, files):
    text = (FX / "zones.md").read_text(encoding="utf-8") + (
        "- [x] **Balcony.** A platform. It does not count toward the living area. It lies on a facade, is entered from the "
        "living room, and is at least **1.25 m** deep, at least **3 m²** in area and at least **2 m** wide. <!-- id: balcony -->\n")
    zl = Z.parse(text, "test list")
    plan = json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))
    pb = with_balcony(plan, [(x, y) for x in range(4) for y in (0, 1)])
    c = TL.check_plan(c243, pb, files, zones=zl, run=h117(c243, pb, zl, files))
    (z,) = c["zones"]["zones"]
    assert z["verdict"] is None and "outdoor or indoor" in z["why"] and "2 m" in z["why"]
    assert "JUDGE YOURSELF" in TL.check_text(c)
    assert c["valid"] is True, "an unread kind is taken as an inside wall; the living room keeps its own window"


def test_a_zone_along_a_whole_side_is_cut_without_moving_the_plan(c243, files):
    """A zone over the whole bottom row leaves the outline off y = 0; the checker judges it exactly as the same plan
    moved to the origin by hand (rules, rooms, furniture and every measure but door positions)."""
    zl = Z.parse((FX / "zones.md").read_text(encoding="utf-8") + BALCONY.replace("**1.25 m**", "**0.5 m**").replace("**3 m²**", "**1 m²**"), "t")
    plan = json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))
    p1 = with_balcony(plan, [(x, 0) for x in range(16)], doors=((2.5, 1), (3.5, 1)))
    r1 = TL.run_measure(c243, p1, zl)
    assert r1["fit"] == [] and r1["brief_used"]["outline"]["rows"][-1] == "#" * 16
    c1 = TL.check_plan(c243, p1, files, run=r1)
    b2 = copy.deepcopy(r1["brief_used"])
    b2["outline"]["rows"] = b2["outline"]["rows"][:-1]

    def down(e):
        return dict(e, line=e["line"] - 1) if e["side"] in ("N", "S") else dict(e, **{"from": e["from"] - 1, "to": e["to"] - 1})
    b2["edges"] = [down(e) for e in b2["edges"]]
    b2["entrance_wall"] = [down(e) for e in b2["entrance_wall"]]
    b2["default_entrance"] = [[x, y - 1] for x, y in b2.get("default_entrance") or []]
    b2.pop("extra", None)
    p2 = copy.deepcopy(r1["plan_used"])
    p2["grid"] = p2["grid"][:-1]
    p2["doors"] = [dict(d, at=[d["at"][0], d["at"][1] - 1]) for d in p2["doors"]]
    c2 = TL.check_plan(b2, p2, files, zones=zl)
    for k in ("valid", "target", "rules", "rooms", "furniture"):
        assert c1[k] == c2[k], k
    m1 = TL.measure_plan(c243, p1, files, run=r1)
    m2 = TL.measure_plan(b2, p2, files, zones=zl)
    assert {k: v for k, v in m1["measures"].items() if k != "door-tree"} == {k: v for k, v in m2["measures"].items() if k != "door-tree"}
    assert m1["zones"]["zones"]["v"]["area_m2"] == 6.25 and m2["zones"] is None


# ------------------------------------------------------------------------------------ plans without zones -------

def test_plans_without_zones_are_unchanged(c243, files):
    """Check and measures of five plans without zones equal the golden output taken before H050; the only new keys are
    `zones` (None) and, since H198, the check's `letters` (empty here). The golden output was taken under the rule set `base-2026-10-13`, so the plans are measured and
    judged under it (`run_measure(..., ruleset=RULESET_BEFORE)`); their verdicts under the rule set of the plan's model
    are compared in `test_rules_m2_parity.py` (H117)."""
    gold = json.loads((FX / "golden_no_zones.json").read_text(encoding="utf-8"))
    cases = {"two_room_valid": (c243, json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))),
             "two_room_narrow": (c243, json.loads((FAKES / "two_room_narrow.layout.json").read_text(encoding="utf-8")))}
    for a in ("F1-04", "F1-05", "F1-06"):
        cases[f"J1_{a}"] = (load(f"J1_{a}.brief.json"), load(f"J1_{a}.layout.json"))
    assert sorted(cases) == sorted(gold)
    for name, (b, p) in cases.items():
        r = TL.run_measure(b, p, ruleset=TL.RULESET_BEFORE)
        c = json.loads(json.dumps(TL.check_plan(b, p, files, run=r), sort_keys=True))
        m = json.loads(json.dumps(TL.measure_plan(b, p, files, run=r), sort_keys=True))
        g = gold[name]
        # `letters` ({checker's letter: plan's letter}) is in every check since H198 (aaca105a, task 2 of H198 under IN39:
        # the FAIL lines in the plan's letters); a run without the plan's model (as here) has none, so it is empty
        assert set(c) - set(g["check"]) == {"zones", "letters"} and c["zones"] is None and c["letters"] == {}, name
        assert {k: c[k] for k in g["check"]} == g["check"], name
        assert set(m) - set(g["measures"]) == {"zones"} and m["zones"] is None, name
        assert {k: m[k] for k in g["measures"]} == g["measures"], name
        assert TL.check_text(TL.check_plan(b, p, files, run=r)) == g["check_text"], name


# ----------------------------------------------------------------------------------------- run folder and CLI ---

def test_run_folder_gets_the_zone_list_and_the_tools_read_it(tmp_path, c243):
    """`runfolder.write` copies the zone list (the design folder's own, else the master's) and the prompts name it; the
    run folder's tools read a line the agent added there."""
    d = tmp_path / "design"
    d.mkdir()
    for f in DF.FILES:
        (d / f"{f}.md").write_bytes((FAKES / "design" / f"{f}.md").read_bytes())
    run = tmp_path / "run"
    RF.write(run, role="designer", brief=c243, design_dir=d, variant="V1", mode="new", settings={"max_checks": 0})
    assert (run / "zones.md").read_bytes() == Z.master_path().read_bytes()
    assert "zones.md" in (run / "prompt.md").read_text(encoding="utf-8")
    (run / "zones.md").write_text((run / "zones.md").read_text(encoding="utf-8") + BALCONY, encoding="utf-8", newline="\n")
    plan = json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))
    (run / "work" / "b.json").write_text(json.dumps(with_balcony(plan, [(x, y) for x in range(4) for y in (0, 1)])), encoding="utf-8")
    r = cli("floorplan", "check", "--run", run, run / "work" / "b.json")
    assert r.returncode == 0, r.stderr + r.stdout
    # the command line judges by the tools' rule set, inside the walls (AP49): two_room_valid is not valid there
    assert "v Balcony (line balcony): MET" in r.stdout and "VALID DESIGN: NO" in r.stdout
    bd = cli("floorplan", "board", "--run", run)
    assert bd.returncode == 0 and "Balcony (line balcony)" in bd.stdout and "Loggia (line loggia)" in bd.stdout
    d2 = tmp_path / "design2"
    d2.mkdir()
    for f in DF.FILES:
        (d2 / f"{f}.md").write_bytes((FAKES / "design" / f"{f}.md").read_bytes())
    (d2 / "zones.md").write_text("# Extra zones\n\n" + BALCONY, encoding="utf-8", newline="\n")
    run2 = tmp_path / "run2"
    RF.write(run2, role="reviewer", brief=c243, design_dir=d2, variant="V1", mode="new", settings={},
             plan_file=FAKES / "two_room_valid.layout.json")
    assert (run2 / "zones.md").read_text(encoding="utf-8") == "# Extra zones\n\n" + BALCONY
    assert "zones.md" in (run2 / "prompt.md").read_text(encoding="utf-8")


def test_a_studio_job_apartment_finds_the_jobs_zone_list(tmp_path):
    job = tmp_path / "agent"
    apt = job / "apts" / "F1-07"
    apt.mkdir(parents=True)
    assert Z.find(apt) == Z.master_path()
    (job / "zones.md").write_text("# Extra zones\n", encoding="utf-8")
    assert Z.find(apt) == job / "zones.md"
    (apt / "zones.md").write_text("# Extra zones\n", encoding="utf-8")
    assert Z.find(apt) == apt / "zones.md"
