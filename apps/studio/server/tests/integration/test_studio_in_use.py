"""The design in use as one chain (T022, H300; the architect's review round 3, R35, R44, R47: "after selecting or
changing previous steps all subsequent steps should be empty").

`project.in_use` names the building in use and the subdivision in use on it. A change of the building (a new version, a
change saved into the version not fixed yet) leaves no subdivision in use, so Floor, Apartments and Walls show nothing
until they are made again; a choice, opening a subdivision and going back in the tree of variants set both. The older
subdivisions stay as they are. A project written before `building_in_use` (the architect's "test 26-12-01": a new building
picked into B2 after S3 and S4 were chosen on B1) reads with the version not fixed yet as the building in use.

Projects lie in temporary folders; the T2-core export is read only. No agent is started.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import project as PJ
from stc_studio import variants as VA

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
BUILDING = {"shapes": [{"id": "c1", "kind": "contour", "name": "Contour 1",
                        "points": [{"x": 0, "y": 0}, {"x": 40, "y": 0}, {"x": 40, "y": 13.75}, {"x": 0, "y": 13.75}]}],
            "supportPoints": [], "types": [{"id": "t3", "name": "3r", "share": 100, "targetArea": 75}],
            "program": {"floors": 3, "apartmentsPerCore": 4, "corridorWidth": 1.5}, "diversifyFloors": False}


def changed(floors: int) -> dict:
    return dict(BUILDING, program=dict(BUILDING["program"], floors=floors))


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body=None):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


@pytest.fixture(scope="module")
def opts():
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))

    def chosen(i):
        o = d["options"][i]
        sub = {"key": f"G{o['combo'] + 1}-{o['rank'] + 1}", "combo": o["combo"], "rank": o["rank"], "score": o.get("score"),
               "selection": {"combo": o["combo"], "floors": []}, "floors": o["floors"], "supports": o.get("supports"),
               "generator": {"commit": None}, "chosenAt": "2026-12-03T10:00:00.000Z"}
        ids = {f"{fl['floor']}/{u['id']}": f"F{fl['floor'] + 1}-{k + 1:02d}" for fl in o["floors"] for k, u in enumerate(fl["units"])}
        return sub, dict(d, options=[o], plans=[], current=None), ids
    return [chosen(0), chosen(1)]


def choose(p, opt, building=None):
    sub, doc, ids = opt
    body = {"folder": str(p), "subdivision": sub, "doc": doc, "ids": ids}
    return ok("subdivision_choose", dict(body, building=building) if building else body)


def use(p) -> tuple:
    o = ok("project_open", {"folder": str(p)})
    assert o["project"]["current"] == o["current"] and o["project"]["building_in_use"] == o["building_in_use"]
    assert (o["subdivision"] is None) == (o["current"] is None)
    return o["building_in_use"], o["current"]


def test_a_change_upstream_empties_the_steps_after_it(tmp_path, opts):
    p = Path(ok("project_new", {"name": "Chain", "folder": str(tmp_path / "proj")})["folder"])
    assert use(p) == ("B1", None)
    ok("project_building", {"folder": str(p), "building": BUILDING})
    assert use(p) == ("B1", None)
    assert choose(p, opts[0])["id"] == "S1" and use(p) == ("B1", "S1")
    # the first change of the fixed building: B2, in use, nothing after it
    r = ok("building_new", {"folder": str(p), "from": "B1", "building": changed(4)})
    assert r["version"] == "B2" and use(p) == ("B2", None) and PJ.current(p) is None
    # more changes go into B2 and keep the steps after it empty
    ok("project_building", {"folder": str(p), "version": "B2", "building": changed(5)})
    assert use(p) == ("B2", None)
    # a choice on B2 fills Floor again
    assert choose(p, opts[1], "B2")["id"] == "S2" and use(p) == ("B2", "S2")
    # opening a subdivision of B1 again puts B1 in use (going back, nothing deleted)
    ok("subdivision_open", {"folder": str(p), "id": "S1"})
    assert use(p) == ("B1", "S1")
    # changing B1 now (another first change) starts B3 from it and empties the steps after it
    r = ok("building_new", {"folder": str(p), "from": "B1"})
    assert r["version"] == "B3" and r["from"] == "B1" and use(p) == ("B3", None)
    # going back in the tree to S2 (B2) and to B3 itself (a version without a subdivision: the steps after it empty)
    VA.go_back(p, "S2")
    assert use(p) == ("B2", "S2")
    back = VA.go_back(p, "B3")
    assert back["current"] is None and use(p) == ("B3", None)
    t = VA.tree(p)
    assert t["current"] == "B3" and t["path"] == ["B1", "B3"]   # B3 came from B1
    # a version not fixed that is not in use does not block a change of the building in use (H300)
    VA.go_back(p, "S1")
    assert use(p) == ("B1", "S1") and PJ.draft(PJ.load(p))["id"] == "B3"
    r = ok("building_new", {"folder": str(p), "from": "B1", "building": changed(6)})
    assert r["version"] == "B4" and use(p) == ("B4", None)
    # while the building in use is not fixed, another version is refused (change that one instead)
    st, e = call("building_new", {"folder": str(p), "from": "B1"})
    assert st == 400 and "B4 is not fixed yet" in e["error"]
    # the subdivisions and their buildings stay
    assert [(s["id"], s["building"]) for s in PJ.load(p)["subdivisions"]] == [("S1", "B1"), ("S2", "B2")]


def test_an_older_project_with_a_new_building_reads_empty_after_it(tmp_path, opts):
    """The architect's "test 26-12-01" as it was written: S3 chosen on B1, a new building picked into B2 (not fixed), then S4
    made from S3 by moving outlines (still on B1); no `building_in_use`. The building in use is B2 and nothing after it
    is in use; opening it writes nothing."""
    p = Path(ok("project_new", {"name": "Older", "folder": str(tmp_path / "proj")})["folder"])
    ok("project_building", {"folder": str(p), "building": BUILDING})
    choose(p, opts[0])
    ok("building_new", {"folder": str(p), "from": "B1", "building": changed(4)})
    doc = PJ.load(p)
    doc.pop("building_in_use")
    doc["current"] = "S1"
    PJ.write_json(p / "project.json", doc)
    before = (p / "project.json").read_bytes()
    assert PJ.in_use(PJ.load(p)) == {"building": "B2", "subdivision": None}
    assert use(p) == ("B2", None) and (p / "project.json").read_bytes() == before
    assert PJ.current(p) is None and PJ.current_subdivision(p) is None
    # without a version not fixed, `current` decides as before
    doc["buildings"] = doc["buildings"][:1]
    PJ.write_json(p / "project.json", doc)
    assert PJ.in_use(PJ.load(p)) == {"building": "B1", "subdivision": "S1"}
