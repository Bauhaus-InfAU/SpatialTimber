"""The versions of the building (T018, H047; decision AP18): the building is fixed once a subdivision is
chosen on it, on every route; going back starts a new version (B2) from a copy, which is changed, generated on and
chosen on like B1 and then fixed; the subdivisions and designs of B1 stay byte for byte and open with B1's building;
going back without a change creates nothing; a project written before the versions reads as B1; the orchestrator's
`project.md` names the versions and the current one.

Only the fake job agent is started (in this process, `runner.run_job`). No real agent is called. Projects lie in
temporary folders; the T2-core export is read only.
"""
from __future__ import annotations

import copy
import hashlib
import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import chat as CH
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import view as V

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
BUILDING = {"shapes": [{"id": "c1", "kind": "contour", "name": "Contour 1",
                        "points": [{"x": 0, "y": 0}, {"x": 40, "y": 0}, {"x": 40, "y": 13.75}, {"x": 0, "y": 13.75}]},
                       {"id": "k1", "kind": "core", "name": "Core 1",
                        "points": [{"x": 8, "y": 7.5}, {"x": 13, "y": 7.5}, {"x": 13, "y": 13.75}, {"x": 8, "y": 13.75}]}],
            "supportPoints": [{"id": "s1", "x": 0, "y": 5}], "types": [{"id": "t3", "name": "3r", "share": 100, "targetArea": 75}],
            "program": {"floors": 3, "apartmentsPerCore": 4, "corridorWidth": 1.5}, "diversifyFloors": False}


def changed(b: dict, **program) -> dict:
    out = copy.deepcopy(b)
    out["program"].update(program)
    return out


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


def chosen(d: dict, i: int) -> tuple[dict, dict, dict]:
    """Option i of the export as the page's chosen subdivision, its app export (one option) and the page's id map."""
    o = d["options"][i]
    sub = {"key": f"G{o['combo'] + 1}-{o['rank'] + 1}", "combo": o["combo"], "rank": o["rank"], "score": o.get("score"),
           "selection": {"combo": o["combo"], "floors": []}, "floors": o["floors"], "supports": o.get("supports"),
           "generator": {"commit": None}, "chosenAt": "2026-10-18T10:00:00.000Z"}
    ids = {f"{fl['floor']}/{u['id']}": f"F{fl['floor'] + 1}-{i + 1:02d}" for fl in o["floors"] for i, u in enumerate(fl["units"])}
    return sub, dict(d, options=[o], plans=[], current=None), ids


@pytest.fixture(scope="module")
def t2core():
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    return {"o0": chosen(d, 0), "o1": chosen(d, 1), "jp": JP.t2core()}


def choose_body(p, opt, building=None) -> dict:
    sub, doc, ids = opt
    body = {"folder": str(p), "subdivision": sub, "doc": doc, "ids": ids}
    return dict(body, building=building) if building else body


def tree(folder: Path) -> dict:
    return {f.relative_to(folder).as_posix(): hashlib.sha256(f.read_bytes()).hexdigest()
            for f in sorted(Path(folder).rglob("*")) if f.is_file()}


def raw(p: Path) -> bytes:
    return (Path(p) / "project.json").read_bytes()


def summary(answer) -> list:
    return [(v["id"], v["from"], v["fixed"], v["subdivisions"]) for v in answer["buildings"]]


@pytest.fixture
def agents(tmp_path, monkeypatch):
    """The fake job agents; confirmed jobs are run by the test in this process (`runner.run_job`), never by the queue."""
    release = tmp_path / "release"
    release.mkdir()
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RELEASE", str(release))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    yield
    q.close()


# ------------------------------------------------------------------------------------------------------ the lock --

def test_the_building_is_fixed_on_every_route(tmp_path, t2core, monkeypatch):
    p = Path(ok("project_new", {"name": "Lock", "folder": str(tmp_path / "proj")})["folder"])
    assert ok("project_building", {"folder": str(p), "building": BUILDING})["version"] == "B1"
    r = ok("subdivision_choose", choose_body(p, t2core["o0"], "B1"))
    assert r["id"] == "S1" and r["building"] == "B1" and summary(r) == [("B1", None, True, ["S1"])]
    assert PJ.subdivision(p, "S1")["building"] == "B1"
    before = raw(p)
    for body in ({"building": changed(BUILDING, floors=4)}, {"building": changed(BUILDING, floors=4), "version": "B1"}):
        st, e = call("project_building", dict(body, folder=str(p)))
        assert st == 400 and "fixed" in e["error"] and "AP18" in e["error"], e
    for v in ("B2", "x", 3, "S1"):
        st, e = call("project_building", {"folder": str(p), "building": BUILDING, "version": v})
        assert st == 400, (v, e)
    for body in ({"from": "B7"}, {"from": "S1"}, {"building": "no"}):
        st, e = call("building_new", dict(body, folder=str(p)))
        assert st == 400, (body, e)
    st, e = call("subdivision_choose", choose_body(p, t2core["o1"], "B5"))
    assert st == 400 and "no building B5" in e["error"]
    monkeypatch.setattr(CH, "busy", lambda p: True)
    for route in ("building_new", "project_building"):
        st, e = call(route, {"folder": str(p), "building": BUILDING})
        assert st == 400 and "orchestrator is answering" in e["error"], (route, e)
    monkeypatch.undo()
    assert raw(p) == before, "a refused call changed project.json"
    # another subdivision of the same building (Generate again, choose another) is allowed; the building stays
    r = ok("subdivision_choose", choose_body(p, t2core["o1"]))
    assert r["id"] == "S2" and r["building"] == "B1" and summary(r) == [("B1", None, True, ["S1", "S2"])]
    vs = PJ.versions(PJ.load(p))
    assert len(vs) == 1 and vs[0]["building"] == BUILDING


# ------------------------------------------------------------------------------------------------- going back --

def test_going_back_changing_generating_and_choosing_on_B2(tmp_path, t2core, agents):
    """The architect's project from before the versions (one building, S1 with a done job and an accepted design) goes back to
    the building step: B2 from a copy of B1, changed, chosen on, fixed; S1 and its designs stay byte for byte."""
    p = JP.make_project(tmp_path / "p", t2core["jp"])
    old = json.loads(raw(p))
    assert "buildings" not in old and old["building_locked"] is True and "building" not in old["subdivisions"][0]
    apt = "F1-02"
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=[apt], review=False))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    ok("accept", {"folder": str(p), "proposals": [f"{jid}/{apt}/A"]})
    s1_tree, jobs_tree = tree(p / "subdivisions" / "S1"), tree(p / "jobs")
    designs_before = ok("designs", {"folder": str(p), "subdivision": "S1"})
    assert designs_before["apartments"][apt]["accepted"]["proposal"] == f"{jid}/{apt}/A"
    b1 = old["building"]
    # the older project reads as B1, fixed by S1; opening it writes nothing
    before = raw(p)
    o = ok("project_open", {"folder": str(p)})
    assert summary(o) == [("B1", None, True, ["S1"])] and o["buildings"][0]["building"] == b1
    assert o["subdivisions"][0]["building"] == "B1" and raw(p) == before
    st, e = call("project_building", {"folder": str(p), "building": BUILDING})
    assert st == 400 and "fixed" in e["error"] and raw(p) == before
    # going back: the first change makes B2 from a copy of B1, not fixed; more changes go into B2
    r = ok("building_new", {"folder": str(p), "from": "B1", "building": BUILDING})
    assert r["version"] == "B2" and r["from"] == "B1" and summary(r) == [("B1", None, True, ["S1"]), ("B2", "B1", False, [])]
    st, e = call("building_new", {"folder": str(p), "from": "B1"})
    assert st == 400 and "B2 is not fixed yet" in e["error"]
    assert ok("project_building", {"folder": str(p), "version": "B2", "building": changed(BUILDING, floors=4)})["version"] == "B2"
    assert ok("project_building", {"folder": str(p), "building": changed(BUILDING, floors=5)})["version"] == "B2"
    st, e = call("project_building", {"folder": str(p), "version": "B1", "building": BUILDING})
    assert st == 400 and "B1 is fixed" in e["error"]
    doc = PJ.load(p)
    vs = PJ.versions(doc)
    assert [(v["id"], v["from"]) for v in vs] == [("B1", None), ("B2", "B1")]
    assert vs[0]["building"] == b1 and vs[1]["building"] == changed(BUILDING, floors=5)
    assert "building" not in doc and "building_locked" not in doc and [s["building"] for s in doc["subdivisions"]] == ["B1"]
    # H300 (R35, R44): the change of the building makes B2 the building in use and leaves no subdivision in use: the
    # steps after the building are empty until they are made again; S1 stays (a variant in the tree)
    assert doc["current"] is None and doc["building_in_use"] == "B2" and PJ.current_version(doc) == "B2" and PJ.draft(doc)["id"] == "B2"
    assert PJ.in_use(doc) == {"building": "B2", "subdivision": None} and PJ.current(p) is None
    o = ok("project_open", {"folder": str(p)})
    assert o["current"] is None and o["subdivision"] is None and o["building_in_use"] == "B2"
    # the accept above made the first variant of S1, I1 (H278), so the variant counter stands at 2
    assert doc["next"] == old["next"] | {"job": 2, "variant": 2} and doc["id"] == old["id"], "one project: its counters and id stay"
    # generate and choose on B2: S2 on B2, which is fixed now
    r = ok("subdivision_choose", choose_body(p, t2core["o1"], "B2"))
    assert r["id"] == "S2" and r["building"] == "B2" and r["current"] == "S2"
    assert summary(r) == [("B1", None, True, ["S1"]), ("B2", "B1", True, ["S2"])]
    assert PJ.subdivision(p, "S2")["building"] == "B2" and PJ.apartment_brief(p, "S2", "F1-01")["id"] == "S2-F1-01"
    st, e = call("project_building", {"folder": str(p), "building": BUILDING})
    assert st == 400 and "fixed" in e["error"]
    st, e = call("project_building", {"folder": str(p), "version": "B2", "building": BUILDING})
    assert st == 400 and "B2 is fixed" in e["error"]
    # S1's own option chosen on B2 is a subdivision of B2, not S1 again
    r = ok("subdivision_choose", choose_body(p, t2core["o0"], "B2"))
    assert r["id"] == "S3" and r["again"] is False and r["building"] == "B2"
    assert PJ.subdivision(p, "S3")["key"] == PJ.subdivision(p, "S1")["key"]
    r = ok("subdivision_choose", choose_body(p, t2core["o0"], "B2"))
    assert r["id"] == "S3" and r["again"] is True
    # B1's subdivision and designs: byte for byte, and S1 opens with B1's building
    assert tree(p / "subdivisions" / "S1") == s1_tree, "S1 changed"
    assert tree(p / "jobs") == jobs_tree, "the jobs changed"
    so = ok("subdivision_open", {"folder": str(p), "id": "S1"})
    assert so["building"] == "B1" and so["subdivision"] == PJ.subdivision(p, "S1") and "building" not in so["subdivision"]
    assert ok("designs", {"folder": str(p), "subdivision": "S1"}) == designs_before
    o = ok("project_open", {"folder": str(p)})
    assert o["current"] == "S1" and [(s["id"], s["building"]) for s in o["subdivisions"]] == [("S1", "B1"), ("S2", "B2"), ("S3", "B2")]
    assert o["buildings"][0]["building"] == b1 and PJ.current_version(o["project"]) == "B1"
    # going back from S1 again: B3, an exact copy of B1 until it is changed
    r = ok("building_new", {"folder": str(p)})
    assert r["version"] == "B3" and r["from"] == "B1" and r["buildings"][2]["building"] == b1
    # the orchestrator's view names the versions and the current one: B3, the building in use, with no subdivision on
    # it yet (H300); before the change, S1 on B1
    V.write(p)
    md = (V.view_dir(p) / "project.md").read_text(encoding="utf-8")
    for s in ("3 version(s) of the building; the current one is B3.", "### B1\n",
              "- Fixed: subdivision(s) S1 chosen on it.", "### B2, a new version from B1", "- Fixed: subdivision(s) S2, S3 chosen on it.",
              "### B3 (current), a new version from B1", "- Not fixed yet", "- S1: building B1,", "- S2: building B2,",
              "- Floors: 5;"):
        assert s in md, (s, md)
    ok("subdivision_open", {"folder": str(p), "id": "S1"})
    V.write(p)
    md = (V.view_dir(p) / "project.md").read_text(encoding="utf-8")
    for s in ("3 version(s) of the building; the current one is B1 (the current subdivision S1 is on it)", "### B1 (current)",
              "- S1 (current): building B1,"):
        assert s in md, (s, md)


def test_going_back_without_a_change_creates_nothing(tmp_path, t2core):
    """Generate on the unchanged building and choose: a subdivision of B1, no new version (the page sends no change, so
    it never calls building_new; stages.test.ts checks the page's side)."""
    p = Path(ok("project_new", {"name": "No change", "folder": str(tmp_path / "proj")})["folder"])
    ok("project_building", {"folder": str(p), "building": BUILDING})
    ok("subdivision_choose", choose_body(p, t2core["o0"]))
    ok("project_open", {"folder": str(p)})
    ok("subdivision_open", {"folder": str(p), "id": "S1"})
    r = ok("subdivision_choose", choose_body(p, t2core["o1"], "B1"))
    assert r["building"] == "B1" and summary(r) == [("B1", None, True, ["S1", "S2"])]
    assert summary(ok("project_open", {"folder": str(p)})) == [("B1", None, True, ["S1", "S2"])]


def test_an_older_project_reads_as_B1(tmp_path, t2core):
    """A project written before the versions, still without a subdivision: B1 not fixed; the next building change
    writes it in the new form; the view names B1."""
    p = Path(ok("project_new", {"name": "Old", "folder": str(tmp_path / "proj")})["folder"])
    doc = json.loads(raw(p))
    old = {k: v for k, v in doc.items() if k not in ("buildings", "subdivisions", "current", "next")}
    old.update(building=BUILDING, building_locked=False, subdivisions=[], current=None, next=doc["next"])
    PJ.write_json(p / "project.json", old)
    before = raw(p)
    o = ok("project_open", {"folder": str(p)})
    assert summary(o) == [("B1", None, False, [])] and o["buildings"][0]["building"] == BUILDING and raw(p) == before
    assert "- Not fixed yet" in V.project_md(p, PJ.load(p), None) and "1 version(s) of the building; the current one is B1." in V.project_md(p, PJ.load(p), None)
    st, e = call("building_new", {"folder": str(p)})
    assert st == 400 and "B1 is not fixed yet" in e["error"] and raw(p) == before
    assert ok("project_building", {"folder": str(p), "building": changed(BUILDING, floors=4)})["version"] == "B1"
    new = PJ.load(p)
    assert "building" not in new and "building_locked" not in new and list(new)[:8] == list(old)[:7] + ["buildings"]
    assert [(v["id"], v["from"], v["building"]) for v in PJ.versions(new)] == [("B1", None, changed(BUILDING, floors=4))]
    r = ok("subdivision_choose", choose_body(p, t2core["o0"]))
    assert r["building"] == "B1" and summary(r) == [("B1", None, True, ["S1"])]
