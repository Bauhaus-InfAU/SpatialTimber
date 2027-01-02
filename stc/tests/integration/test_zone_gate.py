"""TARGET counts the zones (`stc.floorplan.zone_gate`): `stc floorplan check`, the result of a design run and the reuse
search say that a plan is not at the target while a zone (a loggia) misses its line of the zone list, and name it; the
stamped check (`tools.check_plan`), the archive's own gate (`refill.judge`) and its health check read as before.

The plan is a three-room interior a design agent drew in January 2027: valid and furnished, its loggia 1.25 m deep where
the zone list asks 1.5 m. No agent is called; the archive is only read."""
from __future__ import annotations

import json
import os
import subprocess
import sys

import pytest

from stc.archive import refill as RF
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import reuse as RU
from stc.floorplan import run as RN
from stc.floorplan import tools as TL
from stc.floorplan import zone_gate as ZG
from stc.floorplan import zones as Z

WHY = "depth (clear width) 1.25 m, at least 1.5 m"
STAMP = "708aa994210702ae"      # the tools' stamp: every stored fact of the archive is kept under it


def made(depth: int = 2) -> tuple[dict, dict]:
    """(brief, plan): the loggia `depth` cells deep, at the south end of an outline as much longer."""
    k = depth - 2           # everything above the loggia moves up by it
    keys = ("kind", "side", "line", "from", "to")
    edges = [("facade", "N", 20 + k, 0, 12), ("facade", "S", 0, 0, 9), ("facade", "W", 0, 0, 20 + k), ("core", "E", 9, 0, 10 + k), ("core", "S", 10 + k, 9, 12),
             ("party", "E", 12, 10 + k, 20 + k)]
    brief = {"format": "floorplan-designer-brief@1", "id": "E1", "grid_m": 0.625, "outline": {"rows": ["." * 12] * 10 + ["." * 9 + "###"] * (10 + k)},
             "edges": [dict(zip(keys, e)) for e in edges],
             "entrance_wall": [dict(zip(keys[1:], w)) for w in (("E", 9, 7 + k, 10 + k), ("S", 10 + k, 9, 12))],
             "default_entrance": [[x, 10 + k] for x in (9.5, 10.5, 11.5)], "apartment_type": "3r"}
    doors = {"a<d": [[4.5, 14], [5.5, 14]], "b<d": [[9.5, 12], [10.5, 12]], "c<d": [[4, 11.5], [4, 12.5]], "f<d": [[5.5, 10], [6.5, 10]],
             "d<entrance": [[9.5, 10], [10.5, 10]], "z<f": [[4.5, 2], [5.5, 2]]}
    plan = {"shape_id": "E1", "variant": "V1", "concept": "t",
            "legend": {"a": "Children", "b": "Bedroom", "c": "Bathroom", "d": "Corridor", "e": "Kitchen", "f": "Living room", "z": "Loggia"},
            "grid": ["aaaaaabbbbbb"] * 6 + ["ccccddbbbbbb"] * 2 + ["ccccdddddddd"] * 2 + ["eeeefffff###"] * 4
            + ["fffffffff###"] * 4 + ["zzzzzzzzz###"] * depth,
            "doors": [{"room": r[0], "from": r[2:], "at": [at[0], at[1] + k]} for r, ats in doors.items() for at in ats],
            "open": [{"rooms": ["e", "f"], "at": [at[0], at[1] + k]} for at in [[x + 0.5, 6] for x in range(4)] + [[4, y + 0.5] for y in range(6, 10)]]}
    return brief, plan


@pytest.fixture(scope="module")
def files():
    return DF.load(DF.master_dir())


def check(folder, brief, plan, *more) -> str:
    (folder / "brief.json").write_text(json.dumps(brief), encoding="utf-8")
    (folder / "plan.json").write_text(json.dumps(plan), encoding="utf-8")
    r = subprocess.run([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", "floorplan", "check",
                        str(folder / "plan.json"), *more], capture_output=True, text=True, encoding="utf-8", timeout=600, cwd=folder,
                       env=dict(os.environ, PYTHONIOENCODING="utf-8"))
    assert r.returncode == 0, r.stderr[-2000:]
    return r.stdout


def test_the_check_command_fails_target_and_names_the_zone(files, tmp_path):
    brief, plan = made()
    b = str(tmp_path / "brief.json")
    out = check(tmp_path, brief, plan, "--brief", b)
    (line,) = [x for x in out.splitlines() if x.startswith("TARGET (")]
    assert line == f"TARGET (valid, every furnished room complete, apartment score >= 90): FAIL (Loggia 'z' not met: {WHY})"
    assert "VALID DESIGN: YES" in out and "z Loggia (line loggia): NOT MET" in out
    c = json.loads(check(tmp_path, brief, plan, "--brief", b, "--json"))
    assert c["valid"] is True and c["target"] is False and c["zones_not_met"] == [{"line": "loggia", "type": "Loggia", "char": "z", "why": WHY}]
    # a run folder's record, which the fast designer's best drawing is chosen by
    run = tmp_path / "run"
    (run / "tools").mkdir(parents=True)
    (run / "brief.json").write_text(json.dumps(brief), encoding="utf-8")
    (run / "tools" / "settings.json").write_text("{}", encoding="utf-8")
    check(tmp_path, brief, plan, "--run", str(run))
    (row,) = [json.loads(x) for x in (run / "work" / "checks.jsonl").read_text(encoding="utf-8").splitlines()]
    assert (row["valid"], row["target"]) == (True, False)
    # the same plan with the loggia deep enough passes, in the words of before
    brief, plan = made(3)
    out = check(tmp_path, brief, plan, "--brief", b)
    assert "TARGET (valid, every furnished room complete, apartment score >= 90): PASS" in out.splitlines()


def test_a_design_runs_result_counts_the_zones(tmp_path):
    for depth, want in ((2, False), (3, True)):
        brief, plan = made(depth)
        out = tmp_path / str(depth)
        (out / "designer").mkdir(parents=True)
        (out / "result").mkdir()
        (out / "designer" / "brief.json").write_text(json.dumps(brief), encoding="utf-8")
        st = RN._finish(out, {"variant": "V1", "no_review": True, "steps": {}, "problems": []}, plan, None, None, "done", None)
        c = json.loads((out / "result" / "V1.check.json").read_text(encoding="utf-8"))
        assert st["summary"]["valid"] is True and st["summary"]["target"] is want and c["target"] is want
        assert [z["char"] for z in c.get("zones_not_met") or []] == ([] if want else ["z"])


def test_the_reuse_searchs_brief_meets_counts_the_zones(files, tmp_path):
    from stc import config
    home = config.resolve_home(None).path
    for depth, state in ((2, "not met"), (3, "met")):
        brief, plan = made(depth)
        ev = RU._evaluate(brief, plan, files, CO.zones_in_force(files, Z.load()))
        assert (ev["valid"], ev["target_met"], ev["failed"]) == (True, depth == 3, [] if depth == 3 else ["loggia"])
        b = RU._brief_state(dict(ev, judge=[]), "meets")
        assert b["state"] == state and ("loggia" in b["why"]) is (depth == 2)
        t = RU.target_of(brief)
        entry = {"id": "J1/T/A", "subdivision": "S1", "apartment": "T", "job": "J1", "letter": "A", "brief": brief, "plan": plan, "outline_key": t["key"],
                 "type": "3r", "accepted": True, "furniture_score": 97.0, "finished": "2027-01-02T10:00:00"}
        r = RU.search(brief, home=home, project_designs=[entry], conditions={"sources": ["project"], "brief": "meets"}, pictures=False)
        if depth == 2:
            assert r["candidates"] == [] and r["counts"]["left_out"]["a condition not met as placed"] == 1
            (c,) = RU.search(brief, home=home, project_designs=[entry], conditions={"sources": ["project"], "brief": "rank"}, pictures=False)["candidates"]
            assert c["check"]["failed"] == ["loggia"] and c["check"]["target_met"] is False
        else:
            (c,) = r["candidates"]
            assert c["check"]["target_met"] is True and c["check"]["failed"] == []


def test_the_stamped_check_and_the_archives_gate_read_as_before(files):
    brief, plan = made()
    assert TL.tools_stamp()["id"] == STAMP
    c = TL.check_plan(brief, plan, files)
    assert (c["valid"], c["target"]) == (True, True) and "zones_not_met" not in c
    res, _run, _c = RF.judge(brief, plan, files)
    assert res["outcome"] == "complies"
    # a plan without a zone, or with every zone met: the very same answer
    b3, p3 = made(3)
    c3 = TL.check_plan(b3, p3, files)
    assert ZG.gate(c3) is c3 and ZG.check_text(c3) == TL.check_text(c3)
    # a zone the tools leave to the reader fails nothing
    asked = dict(c, zones=dict(c["zones"], zones=[dict(z, verdict=None) for z in c["zones"]["zones"]]))
    assert ZG.gate(asked)["target"] is True
