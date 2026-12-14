"""`stc floorplan` (T017, H033): the brief mapping, the run-folder tools, the run folder, a whole run with fake agents
through the adapter path, status and stop, the Codex confirmation. No real agent is called: the agents are
`floorplan_fakes/fake_agent.py` behind an adapter of kind `command`. The archive is only read (the brief of the 2r pool shape 007ac284d402).

The tool tests read `floorplan_fakes/design/`, a frozen copy of the four design files as H034 left them (commit 8f951035),
so that the architect's edits of the master copy do not change what they assert; the runs and `test_the_live_master_copy_runs`
use the master copy itself (H035: the tools follow whatever the files say).

Since H127 (AP49) the tools measure inside the walls (`base-2026-10-22`), where the plan `two_room_valid` is no longer valid
(an open kitchen of 5.7 m², rooms 4 grids wide 2.35 m between their walls). The tool tests that need a valid plan judge
it by the rule set of H117 (`base-2026-10-21`, on the wall centre lines, `H117`), so they assert what they asserted;
the runs through the command line judge by the tools' rule set and say "not valid" for it. The room inside the walls is
`tests/integration/test_clear_room.py`.
"""
from __future__ import annotations

from stc import config  # rebuild R1

import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import pytest

from stc.floorplan import agents as AG
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import run as RN
from stc.floorplan import runfolder as RF
from stc.floorplan import tools as TL
from stc.floorplan import zones as Z

FAKES = Path(__file__).with_name("floorplan_fakes")
DESIGN = FAKES / "design"
C243 = "007ac284d4022a506c0b34b6dd7ebf217a096b0e37f3272021220706455852cb"
H117 = "base-2026-10-21"          # the rule set of the centre lines, for the tool tests that need two_room_valid valid


def h117(brief, plan, files):
    """The plan measured and judged by the rule set of H117 (a `run` for `check_plan` and `measure_plan`)."""
    return TL.run_measure(brief, plan, files=files, ruleset=H117)


@pytest.fixture(scope="module")
def c243():
    return B.from_archive(C243[:12])


@pytest.fixture(scope="module")
def valid_plan():
    return json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def narrow_plan():
    return json.loads((FAKES / "two_room_narrow.layout.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def files():
    return DF.load(DESIGN)


def design_copy(tmp_path):
    d = tmp_path / "design"
    d.mkdir()
    for f in DF.FILES:
        (d / f"{f}.md").write_bytes((DESIGN / f"{f}.md").read_bytes())
    return d


def edit_line(d, file, id_, fn):
    p = d / f"{file}.md"
    text = p.read_text(encoding="utf-8")
    line = next(l for l in text.splitlines() if f"<!-- id: {id_} -->" in l)
    p.write_text(text.replace(line, fn(line)), encoding="utf-8")


def drop_line(d, file, id_):
    p = d / f"{file}.md"
    kept = [l for l in p.read_text(encoding="utf-8").splitlines() if f"<!-- id: {id_} -->" not in l]
    p.write_text("\n".join(kept) + "\n", encoding="utf-8")


def add_line(d, file, line):
    p = d / f"{file}.md"
    p.write_text(p.read_text(encoding="utf-8").rstrip("\n") + "\n" + line + "\n", encoding="utf-8")


def set_bold(line, k, value):
    """`line` with its k-th bold part replaced by `value`."""
    spans = [m.span(1) for m in re.finditer(r"\*\*([^*]+)\*\*", line)]
    a, b = spans[k]
    return line[:a] + value + line[b:]


@pytest.fixture()
def brief_file(tmp_path, c243):
    p = tmp_path / "C243.brief.json"
    p.write_text(json.dumps(c243), encoding="utf-8")
    return p


@pytest.fixture()
def fake_agents(tmp_path):
    def ad(behaviour):
        return {"kind": "command", "label": f"fake ({behaviour})", "executable": "", "models": [], "default_model": None,
                "needs_confirmation": False, "argv": ["{python}", str(FAKES / "fake_agent.py"), "{role}", behaviour],
                "stdin": "closed", "output": "plain"}
    doc = {"format": "floorplan-agents@1", "agents": {b: ad(b) for b in ("ok", "noplan", "nothing", "sleep")}}
    doc["agents"]["confirm-me"] = dict(ad("ok"), needs_confirmation=True)
    p = tmp_path / "agents.json"
    p.write_text(json.dumps(doc), encoding="utf-8")
    return p


def cli(*args, cwd=None, timeout=300):
    return subprocess.run([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", *map(str, args)],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=cwd, timeout=timeout,
                          env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8"))


# ---------------------------------------------------------------------------------------------------- the brief ---

def test_brief_from_archive_maps_back_onto_the_record(c243):
    rec = json.loads((config.resolve_home().path / "archive" / "shapes" / C243[:2] / f"{C243}.json").read_text(encoding="utf-8"))
    shape, fit, notes = B.shape_of(c243)
    assert fit == [] and notes == []
    for k in ("outline_key", "W", "H", "cells", "sides", "edge_summary", "type"):
        assert shape[k] == rec[k], k
    assert shape["app_door"]["sides"] == rec["app_door"]["sides"]
    assert sorted(map(tuple, shape["door_wall"]["sides"])) == sorted(map(tuple, rec["door_wall"]["sides"]))
    assert c243["id"] == "C243" and c243["apartment_type"] == "2r"
    assert B.key_fits(B.trace_key({tuple(c) for c in rec["cells"]}), rec["W"], rec["H"], {tuple(c) for c in rec["cells"]})


def test_brief_problems_and_fit(c243):
    assert B.problems({"format": "x"})
    bad = dict(c243, grid_m=0.5)
    assert any("0.625" in r for r in B.shape_of(bad)[1])
    rows = ["#####", "#...#", "#.#.#", "#...#", "#####"]   # a ring: one piece with a hole
    ring = {"format": B.FORMAT, "id": "ring", "grid_m": 0.625, "outline": {"rows": rows}, "apartment_type": "1r",
            "default_entrance": [[1.5, 4]]}
    fit = B.shape_of(ring)[1]
    assert any("hole" in r for r in fit)
    no_type = dict(c243)
    no_type.pop("apartment_type")
    assert any("apartment_type" in r for r in B.shape_of(no_type)[1])
    no_ent = {k: v for k, v in c243.items() if k not in ("entrance_wall", "default_entrance")}
    assert any("entrance" in r for r in B.shape_of(no_ent)[1])


def test_fixed_entrance_becomes_the_door_wall(c243):
    b = dict(c243, entrance=[[11.5, 8], [12.5, 8]])
    shape, fit, notes = B.shape_of(b)
    assert fit == []
    assert shape["door_wall"]["sides"] == [[11, 7, "N"], [12, 7, "N"]]
    assert shape["door_wall"]["method"]["mode"] == "fixed"


# ---------------------------------------------------------------------------------------------------- the tools ---

def buckets(m):
    """Every key of the four buckets of a measure output, each key in exactly one bucket."""
    keys = [k for b in ("measures", "not_applicable", "not_computed", "judge_yourself") for k in m[b]]
    assert len(keys) == len(set(keys)), keys
    return set(keys)


def test_tools_on_a_spatialtimber_brief(c243, valid_plan, narrow_plan, files, tmp_path):
    t = TL.board_text(c243)
    assert "Board (top row" in t and "Door wall" in t and "CANNOT READ" not in t
    assert Path(TL.board_png(c243, tmp_path / "board.png")).is_file()
    c = TL.check_plan(c243, valid_plan, files, run=h117(c243, valid_plan, files))
    assert c["valid"] is True and c["target"] is True and c["failures"] == [] and c["ruleset"].startswith(H117 + "+")
    lines = {x["id"]: x for x in c["lines"]}
    assert [x["id"] for x in c["lines"]] == [x["id"] for f in ("criteria", "goals") for x in DF.ticked(files, f)]
    assert lines["min-room-area"]["covered"] and lines["min-room-area"]["verdict"] == "met"
    assert lines["layout-on-grid"]["covered"] and lines["layout-on-grid"]["verdict"] == "met"
    assert all(x["covered"] for x in c["lines"]), [x for x in c["lines"] if not x["covered"]]
    # the removed criterion `alternative-distinct` and the removed goals are no lines; without existing designs no agreement
    assert "alternative-distinct" not in lines and "plan-choice-order" not in lines and c["alternative"] is None
    assert lines["little-hall-area"]["verdict"] == "reported" and lines["little-hall-area"]["value"]["hall-share"]["share"] == 0.1765
    ps = lines["private-sleeping-rooms"]
    assert ps["verdict"] == "reported" and set(ps["value"]) == {"zoning-paths", "walk-through-rooms", "door-depth"}
    assert ps["value"]["zoning-paths"]["count"] == 0 and ps["value"]["door-depth"]["shallowest_sleeping_room"] == 2
    n = TL.check_plan(c243, narrow_plan, files)
    assert n["valid"] is False and any(f.startswith("FAIL R3") for f in n["failures"])
    assert {x["id"]: x for x in n["lines"]}["min-room-width"]["verdict"] == "not met"
    m = TL.measure_plan(c243, valid_plan, files, run=h117(c243, valid_plan, files))
    ms = m["measures"]
    assert ms["room-area"]["rooms"] == {"a": 6.25, "b": 4.688, "c": 9.375, "d": 21.094, "e": 11.719}   # as the archive's geom stores them
    assert ms["apartment-furniture-score"]["score"] == c["furniture"]["score"]
    # every ticked measure line of the revised file, keyed by its id; north-only-rooms needs `orientation`, which C243 lacks
    ticked_m = {x["id"] for x in DF.ticked(files, "measures")}
    assert len(ticked_m) == 25 and buckets(m) == ticked_m
    assert set(m["not_applicable"]) == {"north-only-rooms"} and m["not_computed"] == {} and m["judge_yourself"] == {}
    assert ms["apartment-type-drawn"] == {"rooms": 2, "type": "2r", "briefed_type": "2r", "same_as_briefed": True}
    assert ms["net-floor-area"]["area_m2"] == 53.125 and ms["room-count"]["total"] == 5 and ms["sleeping-places"]["places"] == 2
    assert ms["kitchen-kind"]["kitchens"] == [{"room": "a", "kind": "open kitchen zone", "area_m2": 6.25, "opens_onto": "d"}]
    assert ms["door-tree"]["entrance_room"] == "c" and ms["door-tree"]["entered_from"]["a"] == "d"
    assert ms["room-outside-wall"]["apartment"]["by_direction_m"] == {"N": 0.0, "E": 0.0, "S": 10.0, "W": 6.25}
    # counted by hand on the plan's cells: 27 shared cell sides, 4 of them the open side of the kitchen zone a to d
    assert ms["interior-wall-length"]["interior_wall_m"] == 14.375 and ms["interior-wall-length"]["m_per_m2"] == round(14.375 / 53.125, 4)
    assert ms["sleeping-beside-day-zone"] == {"count": 1, "rooms": {"e": ["d"]}}
    assert ms["room-corners"]["rooms_over_4_corners"] == 1 and ms["room-elongation"]["largest"] == 1.6667
    assert ms["daylight-depth"]["dark_area_m2"] == 0.0 and ms["hall-daylight"]["hall_area_beyond_m2"] == 9.375
    for k in ("outline-narrow-parts", "requirement-shortfall", "shared-walls", "windows-model"):
        assert k in m["internals"], k
    assert set(m["internals_not_computed"]) == {"cell-agreement"}
    assert Path(TL.picture(c243, valid_plan, tmp_path / "V1.png")).is_file()


def test_tools_on_a_brief_the_checker_cannot_handle(valid_plan, files, tmp_path):
    rows = ["#####", "#...#", "#.#.#", "#...#", "#####"]
    ring = {"format": B.FORMAT, "id": "ring", "grid_m": 0.625, "outline": {"rows": rows}, "apartment_type": "1r",
            "default_entrance": [[1.5, 4]], "message": "A ring."}
    t = TL.board_text(ring)
    assert "CANNOT READ THIS BRIEF" in t and "hole" in t
    plan = {"shape_id": "ring", "variant": "V1", "legend": {"s": "Studio"}, "grid": ["#####", "#sss#", "#s#s#", "#sss#", "#####"], "doors": []}
    c = TL.check_plan(ring, plan, files)
    assert c["brief_fit"] and c["valid"] is None
    assert all(not x["covered"] for x in c["lines"])
    assert "THE CHECKER CANNOT READ THIS BRIEF" in TL.check_text(c)
    m = TL.measure_plan(ring, plan, files)
    assert m["measures"] == {} and m["not_computed"] and all("cannot read" in v for v in m["not_computed"].values())
    assert buckets(m) == {x["id"] for x in DF.ticked(files, "measures")}
    assert all("lacks" in v for v in m["not_applicable"].values())      # the ring brief gives no edges, no orientation
    assert Path(TL.picture(ring, plan, tmp_path / "ring.png")).is_file()


def test_a_changed_line_is_not_taken_as_checked(c243, valid_plan, tmp_path):
    d = design_copy(tmp_path)
    edit_line(d, "criteria", "min-room-area", lambda l: set_bold(l, 0, "99 m²"))
    c = TL.check_plan(c243, valid_plan, DF.load(d), run=h117(c243, valid_plan, DF.load(d)))
    x = {y["id"]: y for y in c["lines"]}["min-room-area"]
    assert x["covered"] is False and x["checker_verdict"] == "met" and "differ" in x["why"] and "99 m²" in x["why"]
    # words changed but the numbers kept: the tool still judges the line
    edit_line(d, "criteria", "max-corners", lambda l: l.replace("Every room has at most", "No room has more than"))
    y = {z["id"]: z for z in TL.check_plan(c243, valid_plan, DF.load(d), run=h117(c243, valid_plan, DF.load(d)))["lines"]}["max-corners"]
    assert y["covered"] is True and y["verdict"] == "met"


def test_compare_reports_lists_differences(files):
    d = {"outcome": "plan", "items": [{"file": "criteria", "id": "min-room-area", "status": "met"}]}
    r = {"verdict": "rejected", "items": [{"file": "criteria", "id": "min-room-area", "verdict": "not met"}]}
    c = TL.compare_reports(d, r, files)
    assert c["n_differ"] >= 1 and any(x["id"] == "min-room-area" and not x["agree"] for x in c["differ"])
    assert "criteria:complete-layout" in c["missing_in_design"]
    assert c["judged_by_agents"] == []


def test_added_changed_and_removed_lines_go_through_every_tool(c243, valid_plan, brief_file, tmp_path):
    """Lines the architect adds in their own words, numbers they change and lines they remove: check, measure, the prompt and the
    compare tool keep working and send each such line to the agent's judgement with the reason."""
    d = design_copy(tmp_path)
    add_line(d, "criteria", "- [x] The bedroom is quiet, away from the lift. <!-- id: own-quiet-bedroom -->")
    add_line(d, "criteria", "- [x] Every room has a ceiling of at least **2.5 m**.")                     # no id
    add_line(d, "goals", "- [x] A view to the park from the living room. <!-- id: own-park-view -->")
    add_line(d, "measures", "- [x] Storage. The length of built-in wardrobes, in m. <!-- id: own-storage -->")
    edit_line(d, "criteria", "min-room-width", lambda l: set_bold(l, 0, "3.125 m"))
    edit_line(d, "goals", "little-dark-area", lambda l: set_bold(l, 0, "3.125 m"))
    edit_line(d, "measures", "sleeping-places", lambda l: set_bold(l, 0, "3"))
    for f, i in (("criteria", "min-room-area"), ("goals", "simple-room-shapes"), ("measures", "room-area"), ("measures", "hall-share")):
        drop_line(d, f, i)
    edit_line(d, "measures", "door-depth", lambda l: l.replace("- [x]", "- [ ]"))
    fs = DF.load(d)
    no_id = next(x for x in DF.ticked(fs, "criteria") if x["id"] is None)
    key = f"line-{no_id['line']}"
    # check
    c = TL.check_plan(c243, valid_plan, fs, run=h117(c243, valid_plan, fs))
    lines = {x["id"]: x for x in c["lines"]}
    assert c["valid"] is True and "min-room-area" not in lines and "simple-room-shapes" not in lines
    assert lines["own-quiet-bedroom"]["covered"] is False and "no tool knows" in lines["own-quiet-bedroom"]["why"]
    assert lines[key]["covered"] is False and "no id" in lines[key]["why"]
    assert lines["own-park-view"]["covered"] is False and lines["own-park-view"]["verdict"] is None
    w = lines["min-room-width"]
    assert w["covered"] is False and w["checker_verdict"] == "met" and "3.125 m" in w["why"]
    g = lines["little-dark-area"]
    assert g["covered"] is False and "daylight-depth" in g["tool_value"] and "every depth" in g["why"]
    assert lines["little-hall-area"]["verdict"] == "reported" and lines["little-hall-area"]["value"]["hall-share"]["share"] == 0.1765
    t = TL.check_text(c)
    assert "criteria:own-quiet-bedroom" in t and f"criteria:{key}" in t and "judge them yourself" in t
    # measure
    m = TL.measure_plan(c243, valid_plan, fs, run=h117(c243, valid_plan, fs))
    assert buckets(m) == {DF.label(x) for x in DF.ticked(fs, "measures")}
    assert "room-area" not in buckets(m) and "hall-share" not in buckets(m) and "door-depth" not in buckets(m)
    assert "door-depth" in m["unticked"]
    assert m["judge_yourself"]["own-storage"]["tool_value"] is None and "no tool knows" in m["judge_yourself"]["own-storage"]["why"]
    sp = m["judge_yourself"]["sleeping-places"]
    assert sp["tool_value"]["places"] == 2 and "differ" in sp["why"]
    assert "net-floor-area" in m["measures"]
    # prompt
    p = RF.designer_prompt("V1", "new", fs, c243, 5)
    assert "own-quiet-bedroom" in p and key in p and "own-storage" in p and "judge them yourself" in p and "min-room-area" not in p
    assert "criteria:min-room-width" in p and "measures:sleeping-places" in p
    rp = RF.reviewer_prompt("V1", fs, c243, 5)
    assert "own-park-view" in rp and "goals:little-dark-area" in rp
    # compare: the designer reports on a removed line and on the line without an id
    dr = {"outcome": "plan", "items": [{"file": "criteria", "id": "min-room-area", "status": "met"},
                                       {"file": "criteria", "id": key, "status": "met", "how": "judgement"},
                                       {"file": "criteria", "id": "own-quiet-bedroom", "status": "met", "how": "judgement"}]}
    rv = {"verdict": "accepted", "items": [{"file": "criteria", "id": "own-quiet-bedroom", "verdict": "not met"},
                                           {"file": "criteria", "id": key, "verdict": "met"}]}
    cmp_ = TL.compare_reports(dr, rv, fs)
    assert [x["id"] for x in cmp_["differ"] if x["id"] in ("own-quiet-bedroom", key)] == ["own-quiet-bedroom"]
    assert cmp_["not_ticked_in_design"] == ["criteria:min-room-area"]
    assert "criteria:own-quiet-bedroom" in cmp_["judged_by_agents"] and "goals:little-dark-area" in cmp_["judged_by_agents"]
    # the same through the command line, with the project's files
    plan_p = FAKES / "two_room_valid.layout.json"
    r1 = cli("floorplan", "check", "--brief", brief_file, "--design", d, plan_p, "--json")
    assert r1.returncode == 0, r1.stderr
    assert {x["id"]: x for x in json.loads(r1.stdout)["lines"]}["own-quiet-bedroom"]["covered"] is False
    r2 = cli("floorplan", "measure", "--brief", brief_file, "--design", d, plan_p)
    assert r2.returncode == 0, r2.stderr
    assert "own-storage" in json.loads(r2.stdout)["judge_yourself"]


def test_layout_on_grid_unticked_and_plans_without_the_grid(c243, valid_plan, tmp_path):
    d = design_copy(tmp_path)
    edit_line(d, "criteria", "layout-on-grid", lambda l: l.replace("- [x]", "- [ ]"))
    fs = DF.load(d)
    c = TL.check_plan(c243, valid_plan, fs)
    crit = [x for x in c["lines"] if x["file"] == "criteria"]
    assert c["on_grid"] is False and c["valid"] is None and crit
    assert all(not x["covered"] and "layout-on-grid" in x["why"] for x in crit if x["verdict"] != "not applicable")
    assert "IS NOT TICKED" in TL.check_text(c)
    poly = {"shape_id": "C243", "variant": "V1", "form": "polygons_m",
            "rooms": [{"id": "l", "type": "Living room", "polygon_m": [[0, 0], [5, 0], [5, 4], [0, 4]]}], "doors": []}
    m = TL.measure_plan(c243, poly, fs)
    assert m["measures"] == {} and all("polygon form" in v for v in m["not_computed"].values())
    p = TL.check_plan(c243, poly, fs)
    assert all(not x["covered"] for x in p["lines"])
    g = TL.check_plan(c243, poly, DF.load(DESIGN))       # the grid line ticked: a polygon plan does not meet it
    x = {y["id"]: y for y in g["lines"]}["layout-on-grid"]
    assert x["covered"] is True and x["verdict"] == "not met" and "polygon form" in x["why"]
    assert Path(TL.picture(c243, valid_plan, tmp_path / "grid-off.png")).is_file()


def test_north_given_windows_and_maximum_areas(c243, valid_plan, files, tmp_path, monkeypatch):
    b = dict(c243, orientation={"north_deg": 180})       # the drawing's S side faces north
    m = TL.measure_plan(b, valid_plan, files)
    no = m["measures"]["north-only-rooms"]
    # bedroom e has outside wall only on the drawing's S side; the living room d on S and W (compass N and E)
    assert no["count"] == 1 and no["rooms"] == ["e"] and no["living_room_among_them"] is False
    assert m["measures"]["window-directions"]["compass"] == ["N", "E"] and m["not_applicable"] == {}
    w = dict(c243, windows=[{"side": "S", "line": 0, "from": 0, "to": 2}])
    mw = TL.measure_plan(w, valid_plan, files)
    for k in TL.WINDOW_MEASURES:
        if k in mw["judge_yourself"]:
            assert "gives windows" in mw["judge_yourself"][k]["why"] and mw["judge_yourself"][k]["tool_value"] is not None
    assert {"daylight-depth", "window-directions"} <= set(mw["judge_yourself"]) and "hall-share" in mw["measures"]
    cw = {x["id"]: x for x in TL.check_plan(w, valid_plan, files)["lines"]}
    assert cw["little-dark-area"]["covered"] is False and cw["little-hall-area"]["covered"] is True
    d = design_copy(tmp_path)
    edit_line(d, "criteria", "max-room-area", lambda l: l.replace("- [ ]", "- [x]"))
    edit_line(d, "criteria", "max-hall-width", lambda l: l.replace("- [ ]", "- [x]"))
    fs = DF.load(d)
    lines = {x["id"]: x for x in TL.check_plan(c243, valid_plan, fs)["lines"]}
    assert lines["max-room-area"]["covered"] and lines["max-room-area"]["verdict"] == "met"
    assert lines["max-hall-width"]["covered"] is False and "no tool" in lines["max-hall-width"]["why"]
    # the maxima on the floor inside the walls (AP49): the living room's 54 cells (21.094 m2) are 19.7925 m2 inside; a
    # maximum written for the centre lines is held there less the wall allowance (AP50: (sqrt(A) - 0.15)^2 up to 0.01 m2,
    # 21.5 m2 is 20.14 m2 and 21 m2 is 19.65 m2 inside)
    monkeypatch.setitem(TL.MAX_AREA, "Living room", 21.5)
    assert {x["id"]: x for x in TL.check_plan(c243, valid_plan, fs)["lines"]}["max-room-area"]["verdict"] == "met"
    monkeypatch.setitem(TL.MAX_AREA, "Living room", 21.0)
    over = {x["id"]: x for x in TL.check_plan(c243, valid_plan, fs)["lines"]}["max-room-area"]
    assert over["verdict"] == "not met" and "d Living room 19.7925 m2 > 19.65 m2" in over["why"] and "inside the walls" in over["why"]
    assert "the maxima less the wall allowance" in over["why"]
    # on the centre lines (H117's rule set, a panel of 0) the maximum as written: 21.094 m2 against 21 m2
    over0 = {x["id"]: x for x in TL.check_plan(c243, valid_plan, fs, run=h117(c243, valid_plan, fs))["lines"]}["max-room-area"]
    assert over0["verdict"] == "not met" and "d Living room 21.0938 m2 > 21 m2" in over0["why"], over0["why"]


# lines the tools learnt after the frozen copy was taken; each must stand in the master copy instead
AFTER_FROZEN = {("criteria", "loggia-in-larger-apartments"),    # H050, DP24 (unticked in the master)
                ("criteria", "opening-width"), ("criteria", "wall-beside-opening"), ("criteria", "free-wall-passage")}   # H117 (AP44)
# lines the tools learnt after the old form (H192, WP-B: the zone requirement lines the master holds since d53c9f2f); each must
# stand in today's master copy
AFTER_OLD_FORM = {("criteria", "loggia-on-facade"), ("criteria", "loggia-entry"), ("criteria", "storage-room-entry")}
# H194: the lines from the architect's ratings of rounds 1 and 2, in today's master copy
AFTER_OLD_FORM |= {("criteria", i) for i in ("no-hall-on-facade", "entrance-into-hall", "sleeping-rooms-off-the-hall", "private-rooms-enclosed",
                                             "no-wall-jog", "short-hall")} | {("measures", i) for i in ("open-hall", "day-space-shape", "wall-jogs",
                                                                                                     "hall-area-per-door", "size-relations")}
# H196: the two lines from the architect's ratings of round 3
AFTER_OLD_FORM |= {("criteria", "bedroom-largest"), ("criteria", "kitchen-off-living-open")}
# H206 added furniture-dining-table-exception here; H211 (IN48, IN49) took the line out of the master again


def test_the_frozen_copy_holds_the_tools_numbers(files):
    for f in ("criteria", "goals", "measures"):
        for x in files[f]:
            assert DF.line_status(x) == ("tool", None), (f, x["id"])
    known = {(f, x["id"]) for f in DF.FILES for x in files[f]}
    assert set(DF.TOOL_NUMBERS) - AFTER_FROZEN - AFTER_OLD_FORM <= known
    assert AFTER_OLD_FORM <= {(f, x["id"]) for f in DF.FILES for x in DF.load(DF.master_dir())[f]}
    master = DF.load(FAKES / "design_old_form")      # the master of 2026-11-21: IN27 took loggia-in-larger-apartments out of today's
    assert AFTER_FROZEN <= {(f, x["id"]) for f in DF.FILES for x in master[f]}
    assert not AFTER_FROZEN & known
    assert set(TL.CRITERIA_RULES) | set(TL.CRITERIA_NO_TOOL) == {i for (f, i) in DF.TOOL_NUMBERS if f == "criteria"}
    assert set(TL.GOAL_MEASURES) == {i for (f, i) in DF.TOOL_NUMBERS if f == "goals"}


def test_the_live_master_copy_runs(c243, valid_plan):
    """The master copy as it is today (the architect edits it): every ticked line comes out of check and measure, none breaks."""
    fs = DF.load(DF.master_dir())
    assert fs["missing"] == []
    c = TL.check_plan(c243, valid_plan, fs)
    assert [x["id"] for x in c["lines"]] == [DF.label(x) for f in ("criteria", "goals") for x in DF.ticked(fs, f)]
    assert all(x["covered"] or x["verdict"] == "not applicable" or x["why"] for x in c["lines"])
    m = TL.measure_plan(c243, valid_plan, fs)
    assert buckets(m) == {DF.label(x) for x in DF.ticked(fs, "measures")}
    TL.compare_reports({"items": []}, {"items": []}, fs)


def measure_plan_before(brief, plan, files, zones=None):
    """`measure_plan` as it was before it became `measure_lines(measure_values(...))` (H062), word for word: the
    reference the new composition must equal."""
    r = TL.run_measure(brief, plan, zones)
    c = TL.compute_measures(brief, plan, r)
    out = {"format": "floorplan-designer-measures@2", "brief_id": brief.get("id"), "variant": plan.get("variant") if isinstance(plan, dict) else None,
           "computed_with": c["computed_with"], "brief_fit": r["fit"], "brief_notes": r["notes"], "plan_problems": r["plan_problems"],
           "parse_errors": c["parse_errors"], "measures": {}, "not_applicable": {}, "not_computed": {}, "judge_yourself": {},
           "unticked": [DF.label(x) for x in files.get("measures") or [] if not x["ticked"]],
           "internals": c["internals"], "internals_not_computed": c["internals_not_computed"]}
    if "measures.md" in (files.get("missing") or []):
        out["note"] = "the run has no measures.md, so no measure line is ticked"
    for x in DF.ticked(files, "measures"):
        key = DF.label(x)
        st, why = DF.line_status(x)
        i = x["id"]
        if i in c["not_applicable"]:
            out["not_applicable"][key] = c["not_applicable"][i]
        elif st == "judge":
            out["judge_yourself"][key] = {"why": why, "tool_value": c["values"].get(i) if i else None}
        elif i in c["values"]:
            if i in TL.WINDOW_MEASURES and c["window_note"]:
                out["judge_yourself"][key] = {"why": c["window_note"], "tool_value": c["values"][i]}
            else:
                out["measures"][key] = c["values"][i]
        else:
            out["not_computed"][key] = c["not_computed"].get(i, "no tool computes this line")
    bu = r["zones"]["brief"] if r.get("zones") and r["zones"].get("brief") is not None else None
    # since H127 (AP49) the zones' total takes the measure's own net floor area (inside the walls), else the cells'
    nfa = (c["values"].get("net-floor-area") or {}).get("area_m2")
    net = (nfa if isinstance(nfa, (int, float)) else len(B.cells_of(bu)[2]) * float(bu["grid_m"]) ** 2) if bu else None
    out["zones"] = Z.measure_block(r.get("zones"), net)
    return out


def with_loggia(plan):
    """The plan with the living-room cell at the bottom left (on the outline, away from the doors) a zone 'z' Loggia
    entered from the living room."""
    p = json.loads(json.dumps(plan))
    rows = [list(r) for r in p["grid"]]
    assert rows[-1][0] == "d"
    rows[-1][0] = "z"
    p["grid"] = ["".join(r) for r in rows]
    p["legend"]["z"] = "Loggia"
    p["doors"].append({"room": "z", "from": "d", "at": [1, 0.5]})
    return p


def test_measure_lines_of_measure_values_equals_measure_plan(c243, valid_plan, narrow_plan, files, tmp_path):
    """H062 (STEP2.md section 4): the values document of a plan, labelled with a measures file, gives exactly the answer
    `measure_plan` gave before; also after a JSON round trip (as the studio stores it), with zones, with a polygon
    plan, with a brief the checker cannot read, with lines the tools do not know or whose numbers changed, and with
    windows given."""
    d = design_copy(tmp_path)
    edit_line(d, "measures", "daylight-depth", lambda l: set_bold(l, 0, "4 m"))           # a changed number: judge
    add_line(d, "measures", "- [x] **Storage.** The storage area in m². <!-- id: storage-area -->")   # unknown to the tools
    add_line(d, "measures", "- [x] A line in words without an id.")
    drop_line(d, "measures", "room-area")
    changed = DF.load(d)
    zl = Z.load()
    loggia = with_loggia(valid_plan)
    poly = {"shape_id": "C243", "variant": "V1", "form": "polygons_m",
            "rooms": [{"id": "l", "type": "Living room", "polygon_m": [[0, 0], [5, 0], [5, 4], [0, 4]]}], "doors": []}
    rows = ["#####", "#...#", "#.#.#", "#...#", "#####"]
    ring = {"format": B.FORMAT, "id": "ring", "grid_m": 0.625, "outline": {"rows": rows}, "apartment_type": "1r", "default_entrance": [[1.5, 4]]}
    ring_plan = {"shape_id": "ring", "variant": "V1", "legend": {"s": "Studio"}, "grid": ["#####", "#sss#", "#s#s#", "#sss#", "#####"], "doors": []}
    windows = dict(c243, windows=[{"room": "d", "at": [0, 1]}])
    cases = [(c243, valid_plan, None), (c243, narrow_plan, None), (c243, loggia, zl), (c243, poly, None), (ring, ring_plan, None),
             (windows, valid_plan, None)]
    seen_zones = False
    for brief, plan, zones in cases:
        v = TL.measure_values(brief, plan, zones)
        assert v["format"] == TL.VALUES_FORMAT and v["stamp"] == TL.tools_stamp() and v["stamp"]["id"]
        stored = json.loads(json.dumps(v))
        for fs in (files, changed):
            before = measure_plan_before(brief, plan, fs, zones)
            assert TL.measure_lines(v, fs) == before
            assert TL.measure_plan(brief, plan, fs, zones=zones) == before
            assert json.loads(json.dumps(TL.measure_lines(stored, fs))) == json.loads(json.dumps(before))
        seen_zones = seen_zones or v["zones"] is not None
    assert seen_zones, "the loggia plan has its zones block"
    m = TL.measure_lines(TL.measure_values(c243, valid_plan), changed)
    assert "daylight-depth" in m["judge_yourself"] and "storage-area" in m["judge_yourself"] and "room-area" not in buckets(m)
    assert m["judge_yourself"]["storage-area"]["tool_value"] is None
    assert m["judge_yourself"]["daylight-depth"]["tool_value"]["dark_area_m2"] == 0.0


# ------------------------------------------------------------------------------------------- run folder and run ---

def test_run_folder_contents(brief_file, fake_agents, tmp_path):
    out = tmp_path / "run"
    r = cli("floorplan", "design", brief_file, "--out", out, "--message", "Quiet bedroom.", "--agent", "ok", "--agents", fake_agents,
            "--prepare-only")
    assert r.returncode == 0, r.stderr + r.stdout
    d = out / "designer"
    names = sorted(str(p.relative_to(d)).replace("\\", "/") for p in d.rglob("*"))
    # toolbox.md no longer goes into a run folder (2026-11-22); the helper cells.py joined the tools (H187); the
    # designer's report tool and the Claude permissions of the folder joined them (H193)
    assert names == ["AGENTS.md", "CLAUDE.md", "MESSAGE.md", "brief.json", "design", "design/criteria.md", "design/goals.md",
                     "design/measures.md", "design/strategies.md", "plans", "prompt.md", "protocol.md", "tools",
                     "tools/README.md", "tools/board.py", "tools/cells.py", "tools/check.py", "tools/claude-settings.json", "tools/measure.py",
                     "tools/picture.py", "tools/report.py", "tools/reuse.py", "tools/settings.json", "tools/similar.py", "work", "zones.md"]
    assert (d / "MESSAGE.md").read_text(encoding="utf-8").startswith("# Message to the designer\n\nQuiet bedroom.")
    assert json.loads((d / "brief.json").read_text(encoding="utf-8"))["message"] == "Quiet bedroom."
    p = (d / "prompt.md").read_text(encoding="utf-8")
    assert "Read `MESSAGE.md` first" in p and "min-room-area" in p and "plans/V1.layout.json" in p
    assert RN.read_status(out)["state"] == "queued"
    b = cli("floorplan", "board", "--run", d)
    assert b.returncode == 0 and "MESSAGE TO THE DESIGNER (read first): Quiet bedroom." in b.stdout


def test_check_limit_in_a_run_folder(brief_file, fake_agents, tmp_path, monkeypatch, valid_plan, narrow_plan):
    # H206: two_room_valid fails F60 and D1a under the pinned furniture set (bathroom washbasin, bedroom bed) but is valid and meets
    # the target under the set in force (furnisher-8130eaf, its fallback pieces); this test keeps the pinned set for its check
    monkeypatch.setenv("STC_FURNITURE_SET", "pinned")
    out = tmp_path / "run"
    # the design files as every studio project holds them (H187: the master lost furniture-min-score by IN29, under which
    # two_room_valid failed F60)
    assert cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents, "--prepare-only",
               "--max-checks", "1", "--design", FAKES / "design_old_form").returncode == 0
    d = out / "designer"
    (d / "work" / "a.json").write_text(json.dumps(valid_plan), encoding="utf-8")
    (d / "work" / "b.json").write_text(json.dumps(narrow_plan), encoding="utf-8")
    r1 = subprocess.run([sys.executable, "tools/check.py", "work/a.json"], cwd=d, capture_output=True, text=True, encoding="utf-8")
    # judged by the tools' rule set, inside the walls (AP49): two_room_valid is not valid there; the check counts it the same
    assert r1.returncode == 0 and "VALID DESIGN: NO" in r1.stdout and "VALID DESIGN: YES" not in r1.stdout
    r2 = subprocess.run([sys.executable, "tools/check.py", "work/a.json"], cwd=d, capture_output=True, text=True, encoding="utf-8")
    assert r2.returncode == 0, "a re-check is free"
    r3 = subprocess.run([sys.executable, "tools/check.py", "work/b.json"], cwd=d, capture_output=True, text=True, encoding="utf-8")
    assert r3.returncode == 3 and "CHECK LIMIT REACHED" in r3.stdout
    r4 = subprocess.run([sys.executable, "tools/measure.py", "work/b.json", "--out", "work/b.measures.json"], cwd=d, capture_output=True,
                        text=True, encoding="utf-8")
    assert r4.returncode == 0 and (d / "work" / "b.measures.json").is_file()


def test_a_whole_run_with_fake_agents(brief_file, fake_agents, tmp_path, monkeypatch):
    # H206: two_room_valid fails F60 and D1a under the pinned furniture set (bathroom washbasin, bedroom bed) but is valid and meets
    # the target under the set in force (furnisher-8130eaf, its fallback pieces); this test keeps the pinned set for its check
    monkeypatch.setenv("STC_FURNITURE_SET", "pinned")
    out = tmp_path / "run"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents, "--message", "Quiet.",
            "--design", FAKES / "design_old_form")      # the files every studio project holds (H187, see above)
    assert r.returncode == 0, r.stderr + r.stdout
    st = RN.read_status(out)
    assert st["state"] == "done", st
    assert [h["state"] for h in st["history"]] == ["queued", "designing", "reviewing", "measuring", "done"]
    res = out / "result"
    for f in ("V1.layout.json", "V1.design.json", "V1.review.json", "V1.measures.json", "V1.check.json", "V1.compare.json", "V1.png"):
        assert (res / f).is_file(), f
    s = st["summary"]
    # inside the walls (AP49) the fake's plan two_room_valid is not valid (an open kitchen of 5.7 m2, rooms 2.35 m wide)
    assert s["valid"] is False and s["target"] is False and s["outcome"] == "plan" and s["review_verdict"] == "rejected"
    assert s["lines_differ"] == 1 and s["cost_usd"] == 0.03 and s["missing_in_design"] == 0 and s["missing_in_review"] == 0
    cmp_ = json.loads((res / "V1.compare.json").read_text(encoding="utf-8"))
    assert [x["id"] for x in cmp_["differ"]] == ["min-room-area"]
    rv = out / "reviewer"
    assert not (rv / "work").exists() and not (rv / "plans" / "V1.design.json").exists() and (rv / "plans" / "V1.layout.json").is_file()
    assert (rv / "review" / "checks.jsonl").is_file() and (out / "designer" / "work" / "checks.jsonl").is_file()
    assert (out / "designer" / "work" / "a1.png").is_file()
    run = json.loads((out / "run.json").read_text(encoding="utf-8"))
    assert run["steps"]["designer"]["cost_usd"] == 0.01 and run["steps"]["reviewer"]["tokens"] == 1234
    assert run["problems"] == []


def test_runs_without_a_plan(brief_file, fake_agents, tmp_path):
    out = tmp_path / "noplan"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "noplan", "--agents", fake_agents)
    st = RN.read_status(out)
    assert r.returncode == 0 and st["state"] == "done" and st["summary"]["outcome"] == "no plan"
    assert not (out / "reviewer").exists()
    out2 = tmp_path / "nothing"
    r2 = cli("floorplan", "design", brief_file, "--out", out2, "--agent", "nothing", "--agents", fake_agents)
    st2 = RN.read_status(out2)
    assert r2.returncode == 1 and st2["state"] == "failed" and "no plan" in st2["error"]


def test_alternative_and_adapt_modes(brief_file, fake_agents, tmp_path):
    ex = FAKES / "two_room_valid.layout.json"
    out = tmp_path / "alt"
    assert cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents, "--mode", "alternative",
               "--existing", ex).returncode == 0
    st = RN.read_status(out)
    assert st["state"] == "done" and st["variant"] == "V2"
    chk = json.loads((out / "result" / "V2.check.json").read_text(encoding="utf-8"))
    # no criterion asks for the difference any more (DP20, toolbox section 4.5); the check still reports the agreement
    assert "alternative-distinct" not in {x["id"] for x in chk["lines"]}
    assert chk["alternative"]["distinct"] is False   # the fake draws the existing plan again
    assert [a["agreement"] for a in chk["alternative"]["agreements"]] == [1.0]
    ms = json.loads((out / "result" / "V2.measures.json").read_text(encoding="utf-8"))
    assert ms["internals"]["cell-agreement"][0]["distinct_below_0.85"] is False
    assert (out / "designer" / "existing" / "V1.layout.json").is_file()
    bad = cli("floorplan", "design", brief_file, "--out", tmp_path / "adapt", "--agent", "ok", "--agents", fake_agents, "--mode", "adapt",
              "--adapt", ex, "--prepare-only")
    assert bad.returncode == 2 and "instructions" in bad.stderr
    ok = cli("floorplan", "design", brief_file, "--out", tmp_path / "adapt2", "--agent", "ok", "--agents", fake_agents, "--mode", "adapt",
             "--adapt", ex, "--instructions", "Make the bedroom larger.", "--prepare-only")
    assert ok.returncode == 0
    b = json.loads((tmp_path / "adapt2" / "designer" / "brief.json").read_text(encoding="utf-8"))
    assert b["existing_designs"][0]["role"] == "adapt" and b["existing_designs"][0]["instructions"] == "Make the bedroom larger."


def _alive(pid):
    import psutil
    try:
        return psutil.Process(pid).status() != psutil.STATUS_ZOMBIE
    except psutil.NoSuchProcess:
        return False


def test_stop_ends_only_the_runs_processes(brief_file, fake_agents, tmp_path):
    out = tmp_path / "run"
    assert cli("floorplan", "design", brief_file, "--out", out, "--agent", "sleep", "--agents", fake_agents, "--prepare-only").returncode == 0
    bystander = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
    runner = subprocess.Popen([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))",
                               "floorplan", "start", str(out), "--agents", str(fake_agents)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        pids = out / "designer" / "pids.txt"
        t0 = time.time()
        while not pids.is_file() and time.time() - t0 < 60:
            time.sleep(0.3)
        assert pids.is_file(), RN.read_status(out)
        agent_pid, child_pid = map(int, pids.read_text().split())
        st = RN.read_status(out)
        import psutil
        # the venv's python.exe is a launcher on Windows: the recorded runner is it or the interpreter it started
        assert st["state"] == "designing" and st["runner"]["pid"] in [runner.pid] + [c.pid for c in psutil.Process(runner.pid).children()]
        r = cli("floorplan", "stop", out)
        assert r.returncode == 0, r.stderr
        runner.wait(timeout=30)
        st = RN.read_status(out)
        assert st["state"] == "stopped"
        time.sleep(1)
        assert not _alive(agent_pid) and not _alive(child_pid)
        assert _alive(bystander.pid), "a process the run did not start was ended"
        assert cli("floorplan", "status", out).stdout.split(": ")[1].startswith("stopped")
    finally:
        if RN.read_status(out)["state"] not in RN.FINAL:
            RN.stop(out)      # a failed assertion must not leave the run's processes behind
        bystander.kill()
        if runner.poll() is None:
            runner.kill()


def test_codex_needs_confirmation_and_claude_has_no_bypass(brief_file, fake_agents, tmp_path, monkeypatch):
    r = cli("floorplan", "design", brief_file, "--out", tmp_path / "c", "--agent", "codex", "--prepare-only")
    assert r.returncode == 5 and "confirm" in r.stderr and not (tmp_path / "c").exists()
    r = cli("floorplan", "design", brief_file, "--out", tmp_path / "f", "--agent", "confirm-me", "--agents", fake_agents, "--prepare-only")
    assert r.returncode == 5
    r = cli("floorplan", "design", brief_file, "--out", tmp_path / "c2", "--agent", "codex", "--confirm", "--prepare-only")
    assert r.returncode == 0, r.stderr
    run = json.loads((tmp_path / "c2" / "run.json").read_text(encoding="utf-8"))
    lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))["designer"]
    assert run["agents"]["designer"]["model"] == lock["model"] and run["confirmed"]["confirm_flag"] is True
    monkeypatch.setattr(AG, "resolve_exe", lambda ad: ["<" + ad["executable"] + ">"])
    cx = AG.argv(AG.get("codex"), model=lock["model"], prompt="P", prompt_file="p.md", run_dir=tmp_path, last_message="last.md", role="designer")
    assert cx == ["<codex>", "exec", "-m", lock["model"], "--approve-for-me", "--skip-git-repo-check", "-C", str(tmp_path.resolve()), "-o", "last.md", "P"]
    cl = AG.argv(AG.get("claude-code"), model="sonnet", prompt="P", prompt_file="p.md", run_dir=tmp_path, last_message="l", role="designer")
    assert cl[:5] == ["<claude>", "-p", "P", "--model", "sonnet"]
    assert "--restricted" in cl and "Bash(python tools/check.py:*)" in cl
    assert not any("dangerously" in a or "bypass" in a.lower() for a in cl)


# ------------------------------------------------------------------------- H183: no review, encodings, models ---
@pytest.fixture()
def fake_agents183(tmp_path):
    def ad(behaviour):
        return {"kind": "command", "label": f"fake ({behaviour})", "executable": "", "models": [], "default_model": None,
                "needs_confirmation": False, "argv": ["{python}", str(FAKES / "fake_agent.py"), "{role}", behaviour],
                "stdin": "closed", "output": "plain"}
    doc = {"format": "floorplan-agents@1", "agents": {b: ad(b) for b in ("ok", "encodings", "badjson")}}
    doc["agents"]["listed"] = dict(ad("ok"), models=["m-a", "m-b"], default_model="m-a")
    p = tmp_path / "agents183.json"
    p.write_text(json.dumps(doc), encoding="utf-8")
    return p


def test_no_review_runs_only_the_designer(brief_file, fake_agents183, tmp_path):
    out = tmp_path / "nr"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents183, "--no-review")
    assert r.returncode == 0, r.stderr + r.stdout
    st = RN.read_status(out)
    assert st["state"] == "done", st
    assert [h["state"] for h in st["history"]] == ["queued", "designing", "measuring", "done"]
    res = out / "result"
    for f in ("V1.layout.json", "V1.design.json", "V1.measures.json", "V1.check.json", "V1.png"):
        assert (res / f).is_file(), f
    assert not (res / "V1.review.json").exists() and not (res / "V1.compare.json").exists()
    assert not (out / "reviewer").exists() and not (out / "logs" / "reviewer.log").exists()
    run = json.loads((out / "run.json").read_text(encoding="utf-8"))
    assert run["no_review"] is True and "not asked" in run["review"] and "reviewer" not in run["agents"] and "reviewer" not in run["steps"]
    assert st["summary"]["review"] == "not asked" and st["summary"]["review_verdict"] is None and "lines_differ" not in st["summary"]
    assert "no review" in r.stdout


def test_no_review_on_start_of_a_prepared_run(brief_file, fake_agents183, tmp_path):
    out = tmp_path / "nr2"
    assert cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents183, "--prepare-only").returncode == 0
    assert RN._load(out / "run.json").get("no_review") is False
    r = cli("floorplan", "start", out, "--agents", fake_agents183, "--no-review")
    assert r.returncode == 0, r.stderr + r.stdout
    assert not (out / "reviewer").exists() and not (out / "result" / "V1.review.json").exists() and not (out / "result" / "V1.compare.json").exists()
    assert RN._load(out / "run.json")["no_review"] is True


def test_a_plan_with_a_bom_and_a_report_in_cp1252_are_taken_over_as_utf8(brief_file, fake_agents183, tmp_path):
    out = tmp_path / "enc"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "encodings", "--agents", fake_agents183, "--no-review")
    assert r.returncode == 0, r.stderr + r.stdout
    st = RN.read_status(out)
    assert st["state"] == "done", st
    res = out / "result"
    lay, des = (res / "V1.layout.json").read_bytes(), (res / "V1.design.json").read_bytes()
    assert not lay.startswith(b"\xef\xbb\xbf")
    assert json.loads(lay.decode("utf-8"))["variant"] == "V1"
    assert "21 m²" in json.loads(des.decode("utf-8"))["concept"]
    run = json.loads((out / "run.json").read_text(encoding="utf-8"))
    assert {(c["file"], c["read_as"]) for c in run["encoding_converted"]} == {("V1.layout.json", "utf-8-sig"), ("V1.design.json", "cp1252")}
    assert run["problems"] == []
    assert st["summary"]["valid"] is not None                  # the plan was measured
    assert (out / "designer" / "plans" / "V1.layout.json").read_bytes().startswith(b"\xef\xbb\xbf")   # the agent's own file is left as written


def test_encodings_also_with_the_review_on(brief_file, fake_agents183, tmp_path):
    out = tmp_path / "enc2"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "encodings", "--agents", fake_agents183)
    assert r.returncode in (0, 1), r.stderr
    rv = out / "reviewer" / "plans" / "V1.layout.json"
    assert rv.is_file() and not rv.read_bytes().startswith(b"\xef\xbb\xbf")     # the reviewer gets the plan as taken over


def test_a_broken_json_still_fails_with_its_message(brief_file, fake_agents183, tmp_path):
    out = tmp_path / "bad"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "badjson", "--agents", fake_agents183, "--no-review")
    st = RN.read_status(out)
    assert r.returncode == 1 and st["state"] == "failed" and "no plan" in st["error"], st
    run = json.loads((out / "run.json").read_text(encoding="utf-8"))
    assert any("V1.layout.json is not valid JSON" in p and "utf-8-sig" in p and "cp1252" in p for p in run["problems"]), run["problems"]
    assert not (out / "result" / "V1.layout.json").exists()


def test_read_json_unit(tmp_path):
    p = tmp_path / "x.json"
    for raw, enc in ((b'{"a": "m\xc2\xb2"}', None), (b'\xef\xbb\xbf{"a": "m\xc2\xb2"}', "utf-8-sig"), (b'{"a": "m\xb2"}', "cp1252")):
        p.write_bytes(raw)
        conv, probs = [], []
        assert RN._read_json(p, probs, "the plan", conv) == {"a": "m²"} and probs == []
        assert [c["read_as"] for c in conv] == ([enc] if enc else [])
        q = tmp_path / "out.json"
        RN._save_utf8(p, q)
        assert json.loads(q.read_bytes().decode("utf-8")) == {"a": "m²"} and not q.read_bytes().startswith(b"\xef\xbb\xbf")
    p.write_bytes(b'{"a": ')
    probs = []
    assert RN._read_json(p, probs, "the plan") is None and "not valid JSON" in probs[0]


def test_the_codex_entry_lists_the_four_models(brief_file, fake_agents183, tmp_path):
    names = ["gpt-6-astra", "gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-luna"]
    ad = AG.get("codex")
    assert ad["models"] == names and ad["needs_confirmation"] is True
    lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))["designer"]
    assert AG.default_model(ad) == lock["model"] and lock["model"] in names
    for i, m in enumerate(names):
        r = cli("floorplan", "design", brief_file, "--out", tmp_path / f"cx{i}", "--agent", "codex", "--model", m, "--confirm", "--prepare-only")
        assert r.returncode == 0, r.stderr
        assert json.loads((tmp_path / f"cx{i}" / "run.json").read_text(encoding="utf-8"))["agents"]["designer"]["model"] == m
    r = cli("floorplan", "design", brief_file, "--out", tmp_path / "cxbad", "--agent", "codex", "--model", "gpt-9-nonsense", "--confirm", "--prepare-only")
    assert r.returncode == 2 and "not offered" in r.stderr and not (tmp_path / "cxbad").exists()
    r = cli("floorplan", "design", brief_file, "--out", tmp_path / "cxno", "--agent", "codex", "--model", "gpt-6-luna", "--prepare-only")
    assert r.returncode == 5 and "confirm" in r.stderr and not (tmp_path / "cxno").exists()
    r = cli("floorplan", "design", brief_file, "--out", tmp_path / "cxno2", "--agent", "codex", "--model", "gpt-6-luna", "--no-review", "--prepare-only")
    assert r.returncode == 5          # no review does not lift the confirmation of the designer
    r = cli("floorplan", "design", brief_file, "--out", tmp_path / "lst", "--agent", "listed", "--agents", fake_agents183, "--model", "zzz", "--prepare-only")
    assert r.returncode == 2 and "not offered" in r.stderr
