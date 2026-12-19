"""The checks follow the numbers of the lines (H187, T021, WP-A of the design note H185; decisions IN27 to IN29), and the
helper tool `cells` that turns sizes into grid squares with the same code.

The frozen copy `tests/integration/floorplan_fakes/design_old_form/` holds the four design files as every studio project
held them on 2026-11-22 (the master of commit 81854af9: size lines with numbers, the three format lines, two furniture
lines); `ticks_overlay.json` there is the overlay the tools built from it before H187, byte for byte."""
from __future__ import annotations

import copy
import json
import subprocess
import sys
from pathlib import Path

import pytest

from stc import plan2 as P
from stc.archive.store import canonical_line
from stc.evals import rulesets as RS
from stc.floorplan import cells as CE
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL

sys.path.insert(0, str(Path(__file__).resolve().parent))
import plan2_fixture as FX  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
OLD = Path(__file__).resolve().parents[1] / "integration" / "floorplan_fakes" / "design_old_form"
G = 0.625
# today's effective rule set id (before H187) of the files every studio project holds: pinned
TODAY_ID = "base-2026-10-22+2421abe968a67ddbffaf50011322484702125f7ee1fc3d15e30fbbc48494d540@furnisher-8130eaf"  # H206: the set in force names itself (before: without @furnisher-8130eaf)


def old_files() -> dict:
    return DF.load(OLD)


def with_bold(files: dict, lid: str, bold: list[str], file: str = "criteria") -> dict:
    """`files` with the bold parts of line `lid` replaced (the title is not a bold part of the sentence)."""
    out = copy.deepcopy(files)
    x = next(x for x in out[file] if x["id"] == lid)
    x["bold"] = list(bold)
    return out


def without(files: dict, *ids: str) -> dict:
    out = copy.deepcopy(files)
    out["criteria"] = [x for x in out["criteria"] if x["id"] not in ids]
    return out


def rule(rs: dict, rid: str) -> dict:
    return next(r for r in rs["rules"] if r["rule"] == rid)


# ── the pins of the rule set id ──

def test_the_old_form_gives_todays_overlay_and_id_byte_for_byte():
    ov = TL.ticks_overlay(old_files())
    assert canonical_line(ov) == (OLD / "ticks_overlay.json").read_bytes()
    assert TL.effective_ruleset(old_files())["ruleset"] == TODAY_ID


def test_an_older_project_with_the_centre_line_numbers_gives_todays_id():
    f = old_files()
    for lid in ("min-room-area", "min-room-width", "max-room-area", "free-wall-passage"):
        f = with_bold(f, lid, DF.CENTRE_LINE_NUMBERS[("criteria", lid)])
        x = next(x for x in f["criteria"] if x["id"] == lid)
        assert DF.read_line(x)["centre"] and DF.line_status(x) == ("tool", None), lid
    assert TL.effective_ruleset(f)["ruleset"] == TODAY_ID


def test_the_same_numbers_written_differently_give_todays_id():
    f = with_bold(old_files(), "min-room-area", ["14,68 m2", "14.68m²", "9.04 m²", "7.16 m²", "5.28 m²", "5.26 m²", "3.42 m²", "2.47 m²", "0.71 m²"])
    f = with_bold(f, "max-corners", ["8.0"])
    assert TL.effective_ruleset(f)["ruleset"] == TODAY_ID


def test_the_master_differs_from_today_only_by_what_the_architect_removed():
    """IN28: complete-layout, layout-on-grid and legacy-point-door left the master; their rules (parse, the grid, DOOR)
    are app checks and stay. IN29: furniture-min-score left; its rule F60 is no longer added."""
    master = DF.load(DF.master_dir())
    ids = {x["id"] for x in master["criteria"]}
    assert not ids & {"complete-layout", "layout-on-grid", "legacy-point-door", "furniture-min-score"}
    want = json.loads((OLD / "ticks_overlay.json").read_bytes().decode("utf-8"))
    want["add"] = [a for a in want["add"] if a["rule"] != "F60"]
    # H194: four lines from the architect's ratings of rounds 1 and 2 joined the master, each adding its rule; H196: two of round 3
    want["add"] = sorted(want["add"] + [{"in": "valid", "rule": r, "version": 1} for r in ("ENCL", "ENTH", "HALLF", "SLEEPH", "BEDL", "KOPEN")],
                         key=lambda a: (a["rule"], a["version"]))
    # H211 (IN48, IN49): the line furniture-dining-table-exception left again, so no D1a 3 in the gate and no `drop`
    # (H206 to H208: add {"in": "gate", "rule": "D1a", "version": 3}, drop ["D1a"])
    assert TL.ticks_overlay(master) == want
    rs = TL.effective_ruleset(master)
    assert rs["ruleset"] == "base-2026-10-22+" + RS.overlay_sha256(want) + "@furnisher-8130eaf" != TODAY_ID
    assert {"parse", "DOOR"} <= set(rs["valid"]) and "F60" not in {r["rule"] for r in rs["rules"]}
    # the same old files without the furniture line give the master's id before H194 (the four lines of H194 not in them)
    assert TL.effective_ruleset(without(old_files(), "furniture-min-score"))["ruleset"] ==         "base-2026-10-22+f2118fbf471492b3b9473c4fab14435402c610f2cf34fa3ba047f044b5390e7f@furnisher-8130eaf"
    assert TL.grid_in_force(master) and TL.grid_in_force(old_files())
    assert not TL.grid_in_force(with_tick(old_files(), "layout-on-grid", False))


def with_tick(files, lid, on):
    out = copy.deepcopy(files)
    for x in out["criteria"]:
        if x["id"] == lid:
            x["ticked"] = on
    return out


# ── a changed number reaches its rule ──

@pytest.mark.parametrize("lid,bold,rid,check", [
    ("min-room-area", ["16 m²", "14.68 m²", "9.04 m²", "7.16 m²", "5.28 m²", "5.26 m²", "3.42 m²", "2.47 m²", "0.71 m²"], "R2",
     lambda r: r["param"]["by_room_type"]["Living room"] == 16 and r["param"]["by_room_type"]["Bedroom"] == 9.04),
    ("min-room-width", ["2.975 m", "2.975 m", "1.725 m", "1.725 m", "1.1 m", "1.1 m"], "R3",
     lambda r: r["param"]["by_room_type"]["Bedroom"] == 4.76 and r["param"]["by_room_type"]["WC"] == 1.76),
    ("free-wall-passage", ["1.35 m"], "FREE", lambda r: r["param"] == 2.16),
    ("max-corners", ["6"], "R4'", lambda r: r["param"] == 6),
    ("max-elongation", ["3"], "R6", lambda r: r["param"] == 3),
    ("window-habitable", ["1.875 m"], "R7", lambda r: r["param"] == 3),
    ("opening-width", ["1.875 m"], "OPENW", lambda r: r["args"]["min_sides"] == 3),
    ("furniture-min-score", ["70"], "F60", lambda r: [l["param"] for l in RS._leaves(r) if l["measure"] == "apartment.furn2.score"] == [70]),
    ("programme-rooms", ["1", "2", "3", "4", "5", "1", "3", "3", "1", "4", "5", "1"], "R1",
     lambda r: r["args"]["required"]["4r"].count("Children") == 3 and r["args"]["kitchens_exactly"] == 1),
    ("programme-rooms", ["1", "2", "3", "4", "5", "1", "2", "3", "1", "3", "5", "1"], "R1",
     lambda r: r["args"]["optional_at_most_once"]["3r"] == ["WC", "Corridor"] and r["args"]["optional_at_most_once"]["4r"] == ["Corridor"]),
])
def test_a_changed_number_reaches_its_rule_and_changes_the_id(lid, bold, rid, check):
    f = with_bold(old_files(), lid, bold)
    x = next(x for x in f["criteria"] if x["id"] == lid)
    assert DF.line_status(x) == ("tool", None), DF.read_line(x)
    rs = TL.effective_ruleset(f)
    assert rs["ruleset"] != TODAY_ID
    assert check(rule(rs, rid)), rule(rs, rid)
    # every other rule as today
    today = {r["rule"]: r for r in TL.effective_ruleset(old_files())["rules"]}
    for r in rs["rules"]:
        if r["rule"] != rid:
            a, b = dict(r), dict(today[r["rule"]])
            a.pop("overlay", None), b.pop("overlay", None)
            assert a == b, r["rule"]


def test_the_typed_area_is_held_inside_the_walls_as_typed():
    f = with_bold(old_files(), "min-room-area", ["16 m²", "14.68 m²", "9.04 m²", "7.16 m²", "5.28 m²", "5.26 m²", "3.42 m²", "2.47 m²", "0.71 m²"])
    r2 = rule(TL.effective_ruleset(f), "R2")
    assert r2["allowance"]["param_from"] == "criteria" and r2["allowance"]["centre_lines"]["by_room_type"]["Living room"] == 16.0
    assert r2["param"]["by_room_type"]["Living room"] == 16      # no conversion of a typed number


def test_the_quality_threshold_goes_into_the_gate():
    f = with_bold(old_files(), "furniture-quality-threshold", ["80"])
    rs = TL.effective_ruleset(f)
    d1a = rule(rs, "D1a")
    assert [l["param"] for l in RS._leaves(d1a) if l.get("measure") == "apartment.furn2.score"] == [80]
    assert rs["gate"] == ["D1a"]


def test_the_loggia_line_reads_its_numbers():
    x = next(x for x in with_bold(old_files(), "loggia-in-larger-apartments", ["3", "2"])["criteria"] if x["id"] == "loggia-in-larger-apartments")
    assert TL.loggia_numbers(x) == (3, 2)
    x0 = next(x for x in old_files()["criteria"] if x["id"] == "loggia-in-larger-apartments")
    assert TL.loggia_numbers(x0) == (4, 1)


def test_the_maxima_follow_the_line():
    f = with_tick(with_bold(old_files(), "max-room-area", ["40 m²", "43.02 m²", "23.53 m²", "18.69 m²", "14.83 m²", "8.13 m²", "3.43 m²", "10.99 m²", "10.99 m²"]),
                  "max-room-area", True)
    mx = TL.max_areas(f)
    assert mx["Living room"] == 40 and mx["Open kitchen"] == 10.99
    assert TL.max_area_of("Living room", TL.PANEL_M, mx) == 40
    assert TL.max_area_of("Living room", TL.PANEL_M) == 43.02
    assert TL.max_areas(with_tick(old_files(), "max-room-area", True)) is None


# ── unreadable, senseless and fixed numbers: judge yourself, the tools' own numbers ──

@pytest.mark.parametrize("lid,bold,words", [
    ("min-room-area", ["16 m²"], "1 number in bold where the tools read 9"),
    ("min-room-area", [], "0 numbers in bold where the tools read 9"),
    ("min-room-width", ["2.35 m2", "2.35 m", "1.725 m", "1.725 m", "1.1 m", "1.1 m"], "is not in m"),
    ("min-room-width", ["2.5 m", "2.35 m", "1.725 m", "1.725 m", "1.1 m", "1.1 m"], "two different sides"),
    ("min-room-width", ["9 m", "9 m", "1.725 m", "1.725 m", "1.1 m", "1.1 m"], "up to 5 m"),
    ("free-wall-passage", ["9 m"], "up to 5 m"),
    ("window-habitable", ["1.5 m"], "whole grid steps"),
    ("max-corners", ["3"], "at least 4 corners"),
    ("max-elongation", ["0.5"], "ratio of 1 or more"),
    ("furniture-quality-threshold", ["120"], "0 to 100"),
    ("min-room-area", ["-1 m²", "14.68 m²", "9.04 m²", "7.16 m²", "5.28 m²", "5.26 m²", "3.42 m²", "2.47 m²", "0.71 m²"], "not above 0"),
    ("interior-door-form", ["1.875 m"], "fixed in the tools"),
    ("layout-on-grid", ["0.5 m", "0.25 m²"], "fixed in the tools"),
    ("open-kitchen-contact", ["3 m", "1.25 m"], "fixed in the tools"),
    ("legacy-point-door", ["1.25 m", "0.6 m"], "fixed in the tools"),
    ("programme-rooms", ["1", "2", "3", "4", "6", "1", "2", "3", "1", "4", "5", "1"], "fixed in the tools"),
    ("programme-rooms", ["1", "2", "3", "4", "5", "1", "2", "3", "1", "4", "7", "1"], "apartment types are 1 to 5"),
])
def test_a_number_the_tools_cannot_use_is_judge_yourself_and_keeps_todays_rule(lid, bold, words):
    f = with_bold(old_files(), lid, bold)
    x = next(x for x in f["criteria"] if x["id"] == lid)
    st, why = DF.line_status(x)
    assert st == "judge" and words in why, why
    assert TL.effective_ruleset(f)["ruleset"] == TODAY_ID


def test_goals_and_measures_compare_as_before():
    f = with_bold(old_files(), "simple-room-shapes", ["5", "1", "4"], file="goals")
    x = next(x for x in f["goals"] if x["id"] == "simple-room-shapes")
    assert DF.line_status(x)[0] == "judge"


def test_reading_never_raises():
    for bold in (["x"], ["1e9 m"], ["½ m"], ["  "], ["2.35 m.", "2.35 m", "1.725 m", "1.725 m", "1.1 m", "1.1 m"], ["nan m"]):
        f = with_bold(old_files(), "min-room-width", bold)
        x = next(x for x in f["criteria"] if x["id"] == "min-room-width")
        DF.read_line(x)
        TL.effective_ruleset(f)


# ── the check follows the number (a real check) ──

def one_room(t: str, a: int, b: int, apt="2r"):
    from test_rules_m2 import brief_of
    brief = dict(brief_of(a, b), apartment_type=apt)
    plan = {"grid": ["r" * a] * b, "legend": {"r": t}, "doors": FX.door("r", "entrance", [(0.5, 0), (1.5, 0)])}
    return brief, plan


def size_status(brief, plan, files) -> dict:
    r = TL.run_measure(brief, plan, files=files)
    TL.rejudge(r, files)
    res = r["result"]["rules"]
    return {k: res[k]["status"] for k in ("R2", "R3", "R6") if k in res}


def test_a_check_holds_a_room_to_the_typed_area():
    brief, plan = one_room("Bedroom", 5, 5)                   # 2.975 x 2.975 = 8.85 m² inside the walls
    assert size_status(brief, plan, old_files())["R2"] == "fail"
    f = with_bold(old_files(), "min-room-area", ["14.68 m²", "14.68 m²", "8.85 m²", "7.16 m²", "5.28 m²", "5.26 m²", "3.42 m²", "2.47 m²", "0.71 m²"])
    assert size_status(brief, plan, f)["R2"] == "pass"
    c = TL.check_plan(brief, plan, f)
    line = next(l for l in c["lines"] if l["id"] == "min-room-area")
    assert line["how"] == "tool" and line["verdict"] == "met", line


def test_the_master_without_the_grid_line_is_still_checked():
    brief, plan = one_room("Studio", 6, 6, apt="1r")
    c = TL.check_plan(brief, plan, DF.load(DF.master_dir()))
    assert c["on_grid"] is True and c["valid"] is not None
    assert not any(l["id"] in ("layout-on-grid", "complete-layout", "legacy-point-door") for l in c["lines"])
    c2 = TL.check_plan(brief, plan, with_tick(old_files(), "layout-on-grid", False))
    assert c2["on_grid"] is False and c2["valid"] is None


# ── the helper tool cells: the same code as the check ──

CASES = [(old_files, {}), (lambda: with_bold(old_files(), "min-room-area", ["16 m²", "16 m²", "9.04 m²", "9 m²", "5.28 m²", "5.26 m²", "3.42 m²", "2.47 m²", "0.71 m²"]), {})]


@pytest.mark.parametrize("make", [c[0] for c in CASES])
@pytest.mark.parametrize("t", ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Bathroom", "WC", "Corridor"])
def test_every_rectangle_cells_names_passes_a_real_check_and_the_next_smaller_fails(make, t):
    files = make()
    ans = CE.answer(t, files=files, apt="4r")
    rects = ans["items"][0]["rectangles"]
    assert rects, ans
    for a, b in rects:
        for x, y in ((a, b), (b, a)):
            if x < 2:
                continue
            brief, plan = one_room(t, x, y, apt="4r")
            st = size_status(brief, plan, files)
            assert all(s in ("pass", "not_applicable") for s in st.values()), (t, x, y, st)
        for x, y in ((a - 1, b), (a, b - 1)):
            if min(x, y) < 2:
                continue
            brief, plan = one_room(t, x, y, apt="4r")
            st = size_status(brief, plan, files)
            assert any(s == "fail" for s in st.values()), (t, x, y, st)
            assert CE.Sizes(TL.effective_ruleset(files)).meets(t, x, y) is False


def test_cells_answers_in_plain_words():
    f = old_files()
    lr = CE.answer("Living room", files=f, apt="3r")["lines"][0]
    assert lr.startswith("Living room in a 3-room apartment: at least 14.68 m² and 2.35 m wide inside the walls"), lr
    assert "5 x 9" in lr
    area = CE.answer(None, files=f, area=12, width=2.35)
    assert area["items"][0]["rectangles"] and "at least 12 m² and 2.35 m wide" in area["lines"][0]
    sq = CE.answer("5x8", files=f, apt="3r")
    assert sq["items"][0]["clear"]["clear_area_m2"] == round((5 * G - 0.15) * (8 * G - 0.15), 6)
    assert "Bedroom" in sq["items"][0]["room_types"]
    every = CE.answer(None, files=f, apt="3r")
    assert {i["type"] for i in every["items"] if "type" in i} == {"Living room", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "Corridor"}
    bad = CE.answer("Garage", files=f, apt="3r")
    assert not bad["items"] and "no room type or zone type the tools know" in bad["lines"][0]
    assert "half a panel" in CE.text(bad) and "measure.py" in CE.text(bad)


def test_cells_command_exit_code_0_and_json(tmp_path):
    from test_rules_m2 import brief_of
    bf = tmp_path / "brief.json"
    bf.write_text(json.dumps(dict(brief_of(8, 8), apartment_type="3r")), encoding="utf-8")
    env_py = [sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", "floorplan", "cells", "--brief", str(bf)]
    for extra in (["Living room"], ["Garage"], ["--area", "12"], ["5x8"], [], ["--json", "Bedroom"], ["Living room", "--type", "9r"]):
        p = subprocess.run(env_py + extra, capture_output=True, text=True, encoding="utf-8", cwd=str(tmp_path),
                           env=dict(__import__("os").environ, PYTHONIOENCODING="utf-8"))
        assert p.returncode == 0, (extra, p.stdout, p.stderr)
        assert "Traceback" not in p.stderr, p.stderr
    p = subprocess.run(env_py + ["--json", "Bedroom"], capture_output=True, text=True, encoding="utf-8", cwd=str(tmp_path),
                           env=dict(__import__("os").environ, PYTHONIOENCODING="utf-8"))
    assert json.loads(p.stdout)["items"][0]["type"] == "Bedroom"


def test_the_run_folder_has_cells_and_names_it(tmp_path):
    """The run folder gets `tools/cells.py` (a wrapper of `stc floorplan cells --run`), its README and the designer's
    prompt name it in one line; toolbox.md is no longer copied (2026-11-22)."""
    from test_rules_m2 import brief_of
    from stc.floorplan import runfolder as RF
    d = tmp_path / "run"
    RF.write(d, role="designer", brief=dict(brief_of(8, 8), apartment_type="3r"), design_dir=OLD, variant="V1", mode="new",
             settings={"max_checks": 5, "tool_timeout_s": 120})
    assert (d / "tools" / "cells.py").is_file() and not (d / "toolbox.md").exists()
    assert "python tools/cells.py" in (d / "tools" / "README.md").read_text(encoding="utf-8")
    assert "python tools/cells.py" in (d / "prompt.md").read_text(encoding="utf-8")
    p = subprocess.run([sys.executable, "tools/cells.py", "Bedroom"], cwd=str(d), capture_output=True, text=True, encoding="utf-8",
                       env=dict(__import__("os").environ, PYTHONIOENCODING="utf-8"))
    assert p.returncode == 0, p.stdout + p.stderr
    assert p.stdout.startswith("Bedroom in a 3-room apartment: at least 9.04 m² and 2.35 m wide inside the walls"), p.stdout
    assert not (d / "work" / "checks.jsonl").exists(), "free: nothing written to the run's records"
