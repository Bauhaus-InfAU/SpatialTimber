"""The windows on the facade (T018, H153; step W1 of WINDOWS.md, AP61; EXTEND.md 4.1): the part
`windows` and its routes `windows` and `windows_edit`: where a window may go (a facade side of the building's outline, never
a core), the golden file the page checks too (`apps/studio/web/tests/fixtures/windows/cases.json`), the storage per building
version (`windows/B<n>.json`, atomic, with a short history), every step all or none, the refusals in words with nothing
written, a reload, and a second building version with windows of its own.

Projects lie in temporary folders; the T2-core export (the test project's building) is read only. No agent is called.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
import stc_studio as SN
from stc_studio import windows as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402
import windows_fixture as WF   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None, **kw):
    st, r = call(path, body, **kw)
    assert st == 200, r
    return r


def refused(path, body, words):
    st, r = call(path, body)
    assert st == 400, r
    assert words in r["error"], r["error"]
    return r["error"]


@pytest.fixture()
def proj(tmp_path):
    """Option 0 of the T2-core export as S1 on building B1 (the export's building as the page's inputs), fixed."""
    p = JP.make_project(tmp_path / "proj", JP.t2core())
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))
    b = WF.buildings()[0]["building"]
    doc.pop("building", None)
    doc.pop("building_locked", None)
    doc["buildings"] = [{"id": "B1", "created": "2026-10-18T10:00:00", "from": None, "building": b}]
    doc["subdivisions"][0]["building"] = "B1"
    (p / "project.json").write_bytes((json.dumps(doc, indent=1) + "\n").encode("utf-8"))
    return p


def test_the_part_is_loaded_with_its_two_routes():
    assert "windows" in SN.PART_NAMES and SN.PARTS["windows"] == "2 routes", SN.PARTS.get("windows")
    assert ("POST", "/api/studio/windows") in SN.ROUTES and ("POST", "/api/studio/windows_edit") in SN.ROUTES


def test_the_golden_file_is_current_and_names_the_test_projects_facade():
    """The file the page's windows.test.ts reads is what the server answers now; the test project's floor has 144 facade
    sides (T2-core: 2 x 58 + 2 x 22 less 16; WINDOWS.md 1 counted 156 on the old building), 16 sides of its outline on
    the two cores."""
    assert WF.OUT.is_file(), f"missing {WF.OUT}: write it with windows_fixture.py"
    fx = json.loads(WF.OUT.read_text(encoding="utf-8"))
    assert json.loads(json.dumps(WF.build())) == fx, "the golden file is not what the server answers: write it again (windows_fixture.py)"
    t2core = fx["buildings"][0]
    assert (t2core["name"], len(t2core["facade"]), len(t2core["cores"]), t2core["floors"]) == ("T2-core", 144, 16, 3)
    assert [(s["side"], s["line"], s["from"], s["to"]) for s in t2core["stretches"]] == [
        ("N", 6, -29, -17), ("N", 6, -9, 7), ("N", 6, 15, 29), ("S", -16, -29, 29), ("E", 29, -16, 6), ("W", -29, -16, 6)]
    names = {c["name"]: c["answer"] for c in fx["cases"]}
    assert len(fx["cases"]) == 48
    assert sum("error" in a for a in names.values()) == 28
    assert names["onto a core"]["error"].startswith("windows go on the facade only") and names["onto a core"]["error"].endswith("runs onto a core")
    assert names["round a corner"]["error"].endswith("is not all on one straight facade stretch of the building's outline")
    assert names["all or none"]["error"].endswith("overlaps window W4")
    assert names["touching a window"]["done"] == ["W4"]


def test_read_edit_reload_and_the_file(proj):
    f = proj / "windows" / "B1.json"
    r = ok("windows", {"folder": str(proj)})
    assert r == {"building": "B1", "fixed": True, "floors": 3, "windows": [], "next": 1, "steps": 0}
    assert not f.exists(), "reading writes nothing"
    r = ok("windows_edit", {"folder": str(proj), "subdivision": "S1", "ops": [
        {"op": "add", "floor": 1, "side": "S", "line": -16, "from": 0, "to": 2},
        {"op": "add", "floor": 2, "side": "W", "line": -29, "from": -4, "to": -1, "sill_m": 0, "head_m": 2.4}]})
    assert r["done"] == ["W1", "W2"] and r["next"] == 3 and r["steps"] == 2
    doc = json.loads(f.read_text(encoding="utf-8"))
    assert doc["format"] == W.FORMAT == "stc-studio-windows@1" and doc["building"] == "B1" and doc["next"] == 3
    w1, w2 = doc["windows"]
    assert {k: w1[k] for k in ("id", "floor", "side", "line", "from", "to", "sill_m", "head_m", "by")} == \
        {"id": "W1", "floor": 1, "side": "S", "line": -16, "from": 0, "to": 2, "sill_m": None, "head_m": None, "by": "architect"}
    assert (w2["sill_m"], w2["head_m"]) == (0.0, 2.4)
    assert [h["op"] for h in doc["history"]] == ["add", "add"] and all(h["by"] == "architect" for h in doc["history"])
    assert not list(f.parent.glob("*.tmp")), "written atomically: no temporary file left"
    # a reload (the page opens the project again) reads the same
    again = ok("windows", {"folder": str(proj), "building": "B1"})
    assert again["windows"] == doc["windows"] and again["next"] == 3 and again["steps"] == 2
    # move, widen, heights, remove and an undone removal (the same id again)
    ok("windows_edit", {"folder": str(proj), "ops": [{"op": "move", "id": "W1", "from": 1, "to": 3}]})
    ok("windows_edit", {"folder": str(proj), "ops": [{"op": "move", "id": "W1", "from": 1, "to": 6}]})
    ok("windows_edit", {"folder": str(proj), "ops": [{"op": "set", "id": "W1", "sill_m": 0.5}]})
    r = ok("windows_edit", {"folder": str(proj), "ops": [{"op": "remove", "id": "W1"}]})
    assert [w["id"] for w in r["windows"]] == ["W2"]
    r = ok("windows_edit", {"folder": str(proj), "ops": [{"op": "add", "id": "W1", "floor": 1, "side": "S", "line": -16, "from": 1, "to": 6, "sill_m": 0.5}]})
    assert [(w["id"], w["from"], w["to"], w["sill_m"]) for w in r["windows"]] == [("W1", 1, 6, 0.5), ("W2", -4, -1, 0.0)]
    assert r["next"] == 3 and r["steps"] == 7


def test_refusals_are_words_and_write_nothing(proj):
    f = proj / "windows" / "B1.json"
    ok("windows_edit", {"folder": str(proj), "ops": [{"op": "add", "floor": 1, "side": "S", "line": -16, "from": 0, "to": 2}]})
    before = f.read_bytes()
    body = lambda *ops: {"folder": str(proj), "ops": list(ops)}   # noqa: E731
    refused("windows_edit", body({"op": "add", "floor": 1, "side": "N", "line": 6, "from": -18, "to": -16}), "windows go on the facade only")
    refused("windows_edit", body({"op": "add", "floor": 1, "side": "N", "line": 6, "from": -18, "to": -16}), "runs onto a core")
    refused("windows_edit", body({"op": "add", "floor": 1, "side": "S", "line": -4, "from": 0, "to": 2}), "windows go on the facade only")
    refused("windows_edit", body({"op": "add", "floor": 1, "side": "S", "line": -16, "from": 1, "to": 3}), "overlaps window W1")
    refused("windows_edit", body({"op": "add", "floor": 4, "side": "S", "line": -16, "from": 0, "to": 2}), "floor must be 1 to 3")
    refused("windows_edit", body({"op": "move", "id": "W1", "from": 30, "to": 34}), "windows go on the facade only")
    refused("windows_edit", body({"op": "add", "floor": 1, "side": "S", "line": -16, "from": 4, "to": 6},
                                 {"op": "add", "floor": 1, "side": "S", "line": -16, "from": 5, "to": 7}), "overlaps window W2")
    refused("windows_edit", body(), "ops must be a list")
    refused("windows_edit", {"folder": str(proj), "building": "B7", "ops": [{"op": "remove", "id": "W1"}]}, "no building B7")
    refused("windows_edit", {"folder": str(proj), "subdivision": "S9", "ops": [{"op": "remove", "id": "W1"}]}, "no subdivision")
    assert f.read_bytes() == before, "a refused step writes nothing"


def test_a_second_building_version_has_windows_of_its_own(proj):
    ok("windows_edit", {"folder": str(proj), "ops": [{"op": "add", "floor": 1, "side": "S", "line": -16, "from": 0, "to": 2}]})
    doc = json.loads((proj / "project.json").read_text(encoding="utf-8"))
    b2 = json.loads(json.dumps(doc["buildings"][0]["building"]))
    b2["shapes"][0]["points"] = [{"x": -20, "y": -10}, {"x": 15, "y": -10}, {"x": 15, "y": 3.75}, {"x": -20, "y": 3.75}]
    doc["buildings"].append({"id": "B2", "created": "2026-10-19T10:00:00", "from": "B1", "building": b2})
    (proj / "project.json").write_bytes((json.dumps(doc, indent=1) + "\n").encode("utf-8"))
    # a version not fixed yet takes no windows (its facade may still change); it reads as empty
    r = ok("windows", {"folder": str(proj), "building": "B2"})
    assert (r["fixed"], r["windows"]) == (False, [])
    refused("windows_edit", {"folder": str(proj), "building": "B2", "ops": [{"op": "add", "floor": 1, "side": "S", "line": -16, "from": 0, "to": 2}]},
            "building B2 is not fixed yet")
    # chosen on: fixed, and its own windows; its east gable is the new one at x 15 m
    doc["subdivisions"].append({"id": "S2", "key": "G1-1", "chosen": "2026-10-19T10:00:00", "apartments": 1, "building": "B2"})
    (proj / "project.json").write_bytes((json.dumps(doc, indent=1) + "\n").encode("utf-8"))
    refused("windows_edit", {"folder": str(proj), "subdivision": "S2", "ops": [{"op": "add", "floor": 1, "side": "E", "line": 32, "from": 0, "to": 2}]},
            "windows go on the facade only")
    r = ok("windows_edit", {"folder": str(proj), "subdivision": "S2", "ops": [{"op": "add", "floor": 1, "side": "E", "line": 24, "from": 0, "to": 2}]})
    assert r["building"] == "B2" and [w["id"] for w in r["windows"]] == ["W1"]
    assert (proj / "windows" / "B2.json").is_file()
    b1 = ok("windows", {"folder": str(proj), "subdivision": "S1"})
    assert [(w["side"], w["line"]) for w in b1["windows"]] == [("S", -16)], "B1 keeps its own"
    # the current subdivision decides when neither is named
    assert ok("windows", {"folder": str(proj)})["building"] == "B1"


def test_the_facade_sides_follow_the_cells_inside_the_contour():
    """A cell is inside when its centre is; a side to the outside on a core is no facade; off the origin too."""
    small = WF.buildings()[2]["building"]
    st = W.stretches(small)
    assert [(s["side"], s["line"], s["from"], s["to"]) for s in st] == [("N", 10, 5, 17), ("S", 2, 5, 17), ("E", 17, 2, 10), ("W", 5, 2, 10)]
    assert len(W.facade_sides(small)) == 2 * (12 + 8) and W.core_sides(small) == set()
    assert W.facade_sides({"shapes": []}) == set() and W.stretches({}) == []
