"""The furniture of a plan on the design canvas (H059): `stc.floorplan.furniture` places the furniture program's pieces
in the world of the canvas and keeps them in the project's rebuildable cache (`cache/furniture/<job>/<apt>/<k>.json`,
never in `jobs/`, a job's folder being its record), computed lazily: at once inside the designs route's budget (the
first plan always), the rest in the background; the `designs` route hands them to the page in each drawing
(`drawing.furniture`). And the canvas drawing tests' fixture (`apps/studio/web/tests/fixtures/plans.json`) equals what the
server's drawing makes of its plans now.

Plans: `canvas_fixture.plan_rich` on briefs of option 0 of the T2-core test building's export (read only).
"""
from __future__ import annotations

import hashlib
import json
import sys
import time
from pathlib import Path

import pytest

from stc.floorplan import furniture as FU
from stc.floorplan import drawing as SD
from stc_studio import designs as DS

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import canvas_fixture as CF   # noqa: E402
import jobs_project as JP   # noqa: E402

AT_ONCE = 1e9   # a budget no computation spends


@pytest.fixture(scope="module")
def data():
    return JP.t2core()


def _inside(p, rings) -> bool:
    x, y = p
    inside = False
    for ring in rings:
        for i in range(len(ring)):
            (ax, ay), (bx, by) = ring[i], ring[i - 1]
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                inside = not inside
    return inside


def _wait_background(timeout: float = 120) -> None:
    deadline = time.monotonic() + timeout
    while FU.pending() and time.monotonic() < deadline:
        time.sleep(0.2)
    assert FU.pending() == 0, "the background work ended"


def _tree(folder: Path) -> dict:
    return {f.relative_to(folder).as_posix(): hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted(folder.rglob("*")) if f.is_file()}


def test_canvas_fixture_is_current():
    assert CF.OUT.is_file(), f"missing {CF.OUT}: write it with canvas_fixture.write()"
    assert CF.OUT.read_text(encoding="utf-8") == CF.text()


def test_pieces_are_placed_in_the_rooms_of_the_drawing(data, tmp_path):
    b = data["briefs"]["F1-02"]
    plan = CF.plan_rich(b)
    with FU.budget(AT_ONCE):
        pcs = FU.for_plan(b, plan, tmp_path / "A.json")
    assert pcs, "the furniture program furnishes the plan"
    d = SD.drawing(b, plan)
    rings = [ring for r in d["rooms"] for ring in r["rings"]]
    xs = [p[0] for ring in rings for p in ring]
    ys = [p[1] for ring in rings for p in ring]
    pts = [p for pc in pcs for ln in pc["lines"] for p in ln["points"]]
    assert pts
    # every point within the plan (on its outline at most), most of them strictly inside one of its rooms
    assert all(min(xs) - 1e-6 <= x <= max(xs) + 1e-6 and min(ys) - 1e-6 <= y <= max(ys) + 1e-6 for x, y in pts)
    inside = sum(any(_inside(p, r["rings"]) for r in d["rooms"]) for p in pts)
    assert inside >= 0.9 * len(pts), (inside, len(pts))
    rooms = {pc["room"] for pc in pcs}
    assert {"Living room", "Bedroom"} <= rooms, rooms
    for pc in pcs:
        assert pc["name"] and pc["lines"]
        for ln in pc["lines"]:
            assert len(ln["points"]) >= 2 and isinstance(ln["closed"], bool)


def test_kept_and_computed_once(data, tmp_path, monkeypatch):
    b = data["briefs"]["F1-03"]
    plan = CF.plan_rich(b)
    path = tmp_path / "cache" / "furniture" / "J1" / "F1-03" / "A.json"
    with FU.budget(AT_ONCE):
        first = FU.for_plan(b, plan, path)
    doc = json.loads(path.read_text(encoding="utf-8"))
    assert doc["format"] == FU.FORMAT and doc["fingerprint"] == FU.fingerprint(b, plan) and doc["why"] is None
    calls = []
    real = FU.pieces
    monkeypatch.setattr(FU, "pieces", lambda *a: (calls.append(1), real(*a))[1])
    assert FU.for_plan(b, plan, path) == first, "kept: read at once, even outside a budget"
    assert calls == [], "read from the file, not computed again"
    # another plan on the same file: computed again
    other = dict(plan, doors=[x for x in plan["doors"] if x["from"] != "entrance"] + [dict(plan["doors"][0])])
    other["grid"] = [row.replace("t", "b") for row in plan["grid"]]
    other["legend"] = {k: v for k, v in plan["legend"].items() if k != "t"}
    with FU.budget(AT_ONCE):
        FU.for_plan(b, other, path)
    assert calls == [1]
    assert json.loads(path.read_text(encoding="utf-8"))["fingerprint"] == FU.fingerprint(b, other)


def test_a_plan_that_cannot_be_furnished_keeps_an_empty_list_with_the_reason(data, tmp_path):
    b = data["briefs"]["F1-03"]
    plan = dict(CF.plan_rich(b), legend={"l": "Ballroom", "k": "Open kitchen", "b": "Bedroom", "t": "Bathroom"})
    path = tmp_path / "A.json"
    with FU.budget(AT_ONCE):
        assert FU.for_plan(b, plan, path) == []
    doc = json.loads(path.read_text(encoding="utf-8"))
    assert doc["pieces"] == [] and doc["why"]


def test_an_error_of_the_measure_code_is_not_kept(data, tmp_path, monkeypatch):
    b = data["briefs"]["F1-03"]
    plan = CF.plan_rich(b)
    monkeypatch.setattr(FU, "pieces", lambda *a: (_ for _ in ()).throw(RuntimeError("boom")))
    path = tmp_path / "A.json"
    with FU.budget(AT_ONCE):
        assert FU.for_plan(b, plan, path) is None
    assert not path.exists()


def test_outside_a_budget_the_furniture_is_made_in_the_background(data, tmp_path):
    b = data["briefs"]["F1-02"]
    plan = CF.plan_rich(b)
    path = tmp_path / "A.json"
    t0 = time.monotonic()
    assert FU.for_plan(b, plan, path) is None, "nothing at once"
    assert time.monotonic() - t0 < 0.5, "the caller does not wait"
    assert FU.for_plan(b, plan, path) is None, "asked again while it is made: not queued twice"
    _wait_background()
    assert path.is_file()
    got = FU.for_plan(b, plan, path)
    with FU.budget(AT_ONCE):
        assert got and got == FU.for_plan(b, plan, tmp_path / "at_once.json")


def test_at_once_within_the_budget_then_in_the_background(data, tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(FU, "pieces", lambda *a: (calls.append(1), time.sleep(0.6), ([], None))[2])
    b = data["briefs"]["F1-03"]
    plan = CF.plan_rich(b)
    with FU.budget(0.5):
        assert FU.for_plan(b, plan, tmp_path / "1.json") == [], "the first plan at once, whatever it costs"
        assert FU.for_plan(b, plan, tmp_path / "2.json") is None, "the budget is spent: in the background"
    _wait_background(30)
    assert calls == [1, 1] and (tmp_path / "2.json").is_file()
    with FU.budget(0.5):   # the next call has its own budget
        assert FU.for_plan(b, plan, tmp_path / "3.json") == []
    assert calls == [1, 1, 1]


def _job_plan(p: Path, b: dict, apt: str, plan: dict, measures: bool) -> str:
    _w = lambda f, o: (f.parent.mkdir(parents=True, exist_ok=True), f.write_text(json.dumps(o), encoding="utf-8"))   # noqa: E731
    _w(p / "jobs" / "J1" / "agent" / "apts" / apt / "brief.json", b)
    _w(p / "jobs" / "J1" / "result" / "plans" / apt / "A.layout.json", plan)
    if measures:
        _w(p / "jobs" / "J1" / "result" / "plans" / apt / "A.measures.json", {"format": "fake"})
    return f"J1/{apt}/A"


def test_the_designs_drawing_carries_the_furniture_kept_outside_the_job(data, tmp_path):
    p = tmp_path / "project"
    b = data["briefs"]["F1-02"]
    pid = _job_plan(p, b, "F1-02", CF.plan_rich(b), measures=True)
    jobs = _tree(p / "jobs")
    with FU.budget():
        d = DS.proposal_drawing(p, pid)
    assert d["placed"] is True
    with FU.budget(AT_ONCE):
        assert d["furniture"] and d["furniture"] == FU.for_plan(b, CF.plan_rich(b), tmp_path / "again.json")
    assert (p / "cache" / "furniture" / "J1" / "F1-02" / "A.json").is_file()
    assert _tree(p / "jobs") == jobs, "nothing written into the job's folder"
    # the rooms and doors are those of the server's drawing, unchanged; since P3 (H120) the walls are read in the plan's
    # model, the Open kitchen through the lift: its side to the living room a room line; since H127 (AP49) every room's area
    # is its floor inside the walls and the drawing carries the panel
    assert {k: v for k, v in d.items() if k not in ("furniture", "room_lines")} == DS.with_clear_areas(CF.plan_rich(b), SD.drawing(b, CF.plan_rich(b)))
    assert d["panel_m"] == 0.15 and all(r["area_m2"] < r["cells"] * 0.390625 for r in d["rooms"])
    assert d["room_lines"] == DS.drawing_m2(b, CF.plan_rich(b))["room_lines"] and len(d["room_lines"]) == 1
    assert DS.proposal_drawing(p, pid) == d, "kept: the same answer outside a budget"


def test_a_plan_without_measures_has_no_furniture(data, tmp_path):
    p = tmp_path / "project"
    b = data["briefs"]["F1-02"]
    pid = _job_plan(p, b, "F1-02", CF.plan_rich(b), measures=False)
    with FU.budget():
        d = DS.proposal_drawing(p, pid)
    assert d["placed"] is True and d["furniture"] is None
    assert not (p / "cache").exists()


def test_the_designs_route_computes_within_a_budget(tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr(DS, "apartment_states", lambda p, sid: (seen.append(FU._BUDGET.get()), {"apartments": {}})[1])
    monkeypatch.setattr(DS.J, "_project", lambda body: tmp_path)
    assert DS._designs(None, {"folder": str(tmp_path), "subdivision": "S1"}) == (200, {"apartments": {}})
    assert seen == [[FU.INLINE_S]]
    assert FU._BUDGET.get() is None, "the budget ends with the call"
