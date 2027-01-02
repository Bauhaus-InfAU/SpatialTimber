"""The project as one tree of variants (T022, H278; IN2, IN76 choice 3b; DESIGN.md 5.8;
`stc_studio.variants`): every accept and every fill makes a variant of the designs in use by itself, the child
of the variant in use; going back to a variant puts its designs in use again and the next change after it is a branch,
nothing overwritten; a change that keeps the designs makes no variant; a variant gets a short name from what made it,
which the user can change and give back; the tree holds the building, two subdivisions under it, the fills under a
subdivision and the structure runs under the fill they were run on; the fill and the structure run the steps show follow
the variant gone back to; a project made before the tree reads its fills from what it holds.

Only the fake job agent is started, in this process (`runner.run_job`). No real agent and no structure engine are
called: a fill is recorded as the fill records its run (`designs.accept(record=False)`, then `variants.record`), and a
structure run is its log as `structure.finalize` writes it. The project is laid out from option 0 of the T2-core test building's
export (read only) in a temporary folder.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import designs as DS
from stc_studio import fill as F
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import structure as ST
from stc_studio import variants as VA

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture
def env(tmp_path, monkeypatch):
    data = JP.t2core()
    release = tmp_path / "release"
    release.mkdir()
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RELEASE", str(release))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)    # the test runs every job itself
    p = JP.make_project(tmp_path / "p1", data)
    yield {"p": p, "apts": [x["id"] for x in data["apartments"]][1:3], "n": len(data["apartments"])}
    q.close()


def call(path, body=None):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


def run(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    return jid


def tree(p) -> dict:
    return ok("project_tree", {"folder": str(p)})


def nodes(t: dict, kind: str) -> list[dict]:
    return [n for n in t["nodes"] if n["kind"] == kind]


def by_id(t: dict) -> dict:
    return {n["id"]: n for n in t["nodes"]}


def fake_fill(p, sid: str, run_id: str, proposals: list[str]) -> None:
    """A fill as the fill records it: its designs put in use one by one without a variant each, its log, one variant."""
    for pid in proposals:
        DS.accept(p, [pid], subdivision=sid, record=False)
    Q.dump(F.fill_dir(p, sid) / f"{run_id}.json", {"format": F.FORMAT, "run": run_id, "at": J.now(), "filled": len(proposals),
                                                  "empty": 0, "apartments": []})
    VA.record(p, sid, {"kind": "fill", "ref": run_id, "filled": len(proposals), "empty": 0})


def fake_structure(p, sid: str, run_id: str, peak: float) -> None:
    """A structure run that ended done, made with the designs in use now (its log as `structure.finalize` writes it)."""
    d = ST.structure_dir(p, sid)
    (d / run_id).mkdir(parents=True, exist_ok=True)
    Q.dump(d / f"{run_id}.json", {"format": ST.FORMAT, "run": run_id, "at": J.now(),
                                  "result": {"measures": {"outline": {"max_util": 0.5}, "thinned": {"max_util": peak}},
                                             "thinning": {"removed_m": 3.0, "interior_m": 10.0}},
                                  "inputs": {"designs": F.designs_in_use(p, sid), "at": J.now()}})


def test_accepts_make_variants_going_back_makes_a_branch_and_names_change(env):
    p, (a, b) = env["p"], env["apts"]
    j1 = run(p, apartments=[a, b], title="First plans")
    j2 = run(p, kind="archive", apartments=[a], instructions="FAKE:candidates", title="Three from the archive")

    t = tree(p)
    assert nodes(t, "interiors") == [] and t["path"] == ["B1", "S1"] and t["current"] == "S1"
    ok("accept", {"folder": str(p), "job": j1, "all": True})
    t = tree(p)
    (i1,) = nodes(t, "interiors")
    assert i1["parent"] == "S1" and i1["step"] == 5 and i1["designs"] == {a: f"{j1}/{a}/A", b: f"{j1}/{b}/A"}
    assert i1["name"] == f"2 designs from {j1}" and not i1["named"] and i1["in_use"] and t["current"] == i1["id"]
    assert i1["numbers"] == {"designed": 2, "apartments": env["n"]} and i1["brief"]["older"] is False

    ok("accept", {"folder": str(p), "proposals": [f"{j2}/{a}/B"]})
    t = tree(p)
    i2 = nodes(t, "interiors")[1]
    assert i2["parent"] == i1["id"] and i2["name"] == f"{a}: Three from the archive" and t["path"] == ["B1", "S1", i1["id"], i2["id"]]

    # going back: the older variant is in use again, its designs in use, the replaced one kept in the history
    r = ok("variant_open", {"folder": str(p), "id": i1["id"]})
    assert r["current"] == "S1" and r["step"] == "refine" and r["opened"]["current"] == "S1"
    st = DS.read_state(p, "S1")["apartments"][a]
    assert st["accepted"]["proposal"] == f"{j1}/{a}/A" and f"{j2}/{a}/B" in [h["proposal"] for h in st["history"]]
    t = tree(p)
    assert t["current"] == i1["id"] and by_id(t)[i2["id"]]["in_use"] is False

    # a change after it is a branch; the other branch keeps its designs
    ok("accept", {"folder": str(p), "proposals": [f"{j2}/{a}/C"]})
    t = tree(p)
    i3 = nodes(t, "interiors")[2]
    assert i3["parent"] == i1["id"] and by_id(t)[i2["id"]]["parent"] == i1["id"]
    assert by_id(t)[i2["id"]]["designs"][a] == f"{j2}/{a}/B" and t["path"] == ["B1", "S1", i1["id"], i3["id"]]
    # accepting what is in use already makes no variant
    ok("accept", {"folder": str(p), "proposals": [f"{j2}/{a}/C"]})
    assert len(nodes(tree(p), "interiors")) == 3

    # a name is changed in place, and given back with an empty one
    assert ok("variant_name", {"folder": str(p), "id": i2["id"], "name": "  The archive's   B  "})["name"] == "The archive's B"
    n2 = by_id(tree(p))[i2["id"]]
    assert n2["name"] == "The archive's B" and n2["named"] and n2["auto"] == f"{a}: Three from the archive"
    ok("variant_name", {"folder": str(p), "id": i2["id"], "name": ""})
    assert by_id(tree(p))[i2["id"]]["name"] == f"{a}: Three from the archive"
    ok("variant_name", {"folder": str(p), "id": "S1", "name": "The one we keep"})
    assert by_id(tree(p))["S1"]["name"] == "The one we keep"

    # what is not a node is refused in words
    s, e = call("variant_open", {"folder": str(p), "id": "I99"})
    assert s == 400 and "I99" in e["error"]
    s, e = call("variant_name", {"folder": str(p), "id": "../x", "name": "x"})
    assert s == 400


def test_two_subdivisions_two_fills_and_the_structure_run_of_each(env):
    p, (a, b) = env["p"], env["apts"]
    j1 = run(p, apartments=[a, b], title="First plans")
    j2 = run(p, kind="archive", apartments=[a], instructions="FAKE:candidates", title="Three from the archive")
    # a second subdivision under the same building
    shutil.copytree(p / "subdivisions" / "S1", p / "subdivisions" / "S2")
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))
    doc["subdivisions"].append(dict(doc["subdivisions"][0], id="S2", key="other", chosen="2026-10-18T11:00:00"))
    (p / "project.json").write_text(json.dumps(doc), encoding="utf-8")

    fake_fill(p, "S1", "F1", [f"{j1}/{a}/A", f"{j1}/{b}/A"])
    fake_structure(p, "S1", "R1", 0.91)
    fake_fill(p, "S1", "F2", [f"{j2}/{a}/B"])
    fake_structure(p, "S1", "R2", 0.84)
    t = tree(p)
    ids = by_id(t)
    f1, f2 = nodes(t, "interiors")
    assert [f1["by"]["ref"], f2["by"]["ref"]] == ["F1", "F2"] and f1["step"] == 3 and f2["step"] == 3
    assert f1["parent"] == "S1" and f2["parent"] == f1["id"] and f1["name"] == f"Fill, 2 of {env['n']}"
    assert ids["S1"]["parent"] == "B1" and ids["S2"]["parent"] == "B1" and ids["B1"]["parent"] is None
    assert ids["S1/R1"]["parent"] == f1["id"] and ids["S1/R2"]["parent"] == f2["id"] and ids["S1/R1"]["step"] == 4
    assert ids["S1/R1"]["name"] == "Structure, highest 91 %" and ids["S1/R2"]["numbers"]["peak"] == 0.84
    assert t["current"] == "S1/R2" and t["path"] == ["B1", "S1", f1["id"], f2["id"], "S1/R2"]
    assert [u["apartment"] for u in ids["S1"]["plan"]["units"] if u["apartment"]] and ids["B1"]["kind"] == "building"

    # back to the first fill: its designs, its fill and its structure run are what the steps show
    ok("variant_open", {"folder": str(p), "id": f1["id"]})
    assert F.designs_in_use(p, "S1") == {a: f"{j1}/{a}/A", b: f"{j1}/{b}/A"}
    assert ok("fill_read", {"folder": str(p), "subdivision": "S1"})["run"] == "F1"
    sr = ok("structure_read", {"folder": str(p), "subdivision": "S1"})
    assert sr["run"] == "R1" and sr["current"] is True
    assert tree(p)["current"] == "S1/R1"
    # going back to the structure run of the second fill goes back to that fill
    r = ok("variant_open", {"folder": str(p), "id": "S1/R2"})
    assert r["step"] == "structure" and tree(p)["current"] == "S1/R2"
    assert ok("fill_read", {"folder": str(p), "subdivision": "S1"})["run"] == "F2"

    # the other subdivision of the building; then the building itself, which opens its subdivision in use
    r = ok("variant_open", {"folder": str(p), "id": "S2"})
    assert r["current"] == "S2" and tree(p)["path"] == ["B1", "S2"]
    r = ok("variant_open", {"folder": str(p), "id": "B1"})
    assert r["current"] == "S2" and r["step"] == "brief"


def test_a_project_made_before_the_tree_reads_its_fills_from_what_it_holds(env):
    p, (a, b) = env["p"], env["apts"]
    j1 = run(p, apartments=[a, b], title="First plans")
    j2 = run(p, kind="archive", apartments=[a], instructions="FAKE:candidates", title="Three from the archive")
    # the state of a project of yesterday: F1 put j1's designs in use at 10:00, F2 replaced a's at 11:00, then by hand C
    st = {"format": DS.STATE_FORMAT, "apartments": {
        a: {"accepted": {"proposal": f"{j2}/{a}/C", "at": "2026-10-19T12:00:00", "outline_key": None},
            "history": [{"proposal": f"{j1}/{a}/A", "at": "2026-10-19T10:00:00", "until": "2026-10-19T11:00:00", "outline_key": None},
                        {"proposal": f"{j2}/{a}/B", "at": "2026-10-19T11:00:00", "until": "2026-10-19T12:00:00", "outline_key": None}], "edits": []},
        b: {"accepted": {"proposal": f"{j1}/{b}/A", "at": "2026-10-19T10:00:00", "outline_key": None}, "history": [], "edits": []}}}
    Q.dump(DS.state_path(p, "S1"), st)
    Q.dump(F.fill_dir(p, "S1") / "F1.json", {"format": F.FORMAT, "run": "F1", "at": "2026-10-19T10:00:05", "filled": 2, "empty": 0})
    Q.dump(F.fill_dir(p, "S1") / "F2.json", {"format": F.FORMAT, "run": "F2", "at": "2026-10-19T11:00:05", "filled": 1, "empty": 0})
    t = tree(p)
    i = nodes(t, "interiors")
    assert [n["by"]["kind"] for n in i] == ["fill", "fill", "found"]
    assert i[0]["designs"] == {a: f"{j1}/{a}/A", b: f"{j1}/{b}/A"} and i[1]["designs"][a] == f"{j2}/{a}/B"
    assert i[2]["designs"][a] == f"{j2}/{a}/C" and [n["parent"] for n in i] == ["S1", i[0]["id"], i[1]["id"]]
    assert t["current"] == i[2]["id"] and (p / VA.FILE).is_file()
    assert [n["id"] for n in nodes(tree(p), "interiors")] == [n["id"] for n in i], "read once, then kept"


def test_a_variant_keeps_who_made_it_its_storeys_and_the_numbers_shown_when_it_was_made(env):
    """H294: an interior node says who made it in words; the page records once the numbers it showed for it (only while
    its designs were the ones measured) and a subdivision's step-2 scores; older nodes have no record; every storey's
    units come with the subdivision and its interiors."""
    p, (a, b) = env["p"], env["apts"]
    j1 = run(p, apartments=[a, b], title="First plans")
    fake_fill(p, "S1", "F1", [f"{j1}/{a}/A"])
    ok("accept", {"folder": str(p), "job": j1, "all": True})
    t = tree(p)
    i_acc, = [n for n in nodes(t, "interiors") if n["by"]["kind"] == "accept"]
    i_fill, = [n for n in nodes(t, "interiors") if n["by"]["kind"] == "fill"]
    assert i_acc["words"] == f"an agent ({j1})" and i_fill["words"] == "the fill (F1)"
    assert VA.by_words({"kind": "accept", "jobs": ["J7"], "job_kind": "edit"}) == "by hand (J7)"
    assert "recorded" not in i_acc and "recorded" not in by_id(t)["S1"], "nothing recorded yet: the preview says so"
    s1 = by_id(t)["S1"]
    floors = s1["plan"]["floors"]
    assert len(floors) == 3 and floors[0]["units"] == s1["plan"]["units"], "every storey, the first as the small plan"
    assert sum(1 for f in floors for u in f["units"] if u["apartment"]) == env["n"]
    assert i_acc["plan"]["floors"] == floors

    cur = by_id(t)[t["current"]]
    nums = {"fit": 0.97, "structure_p99": 0.55, "timber_m3": 340.2, "extra": 5}
    none = {k: None for k in VA.NUMBER_KEYS}
    # a measure's headline: the sentence as shown, and what it is worded from (the page words it again in the language
    # shown later); a source of an unknown kind or a large one is not kept, the words stand; a record without one as before
    src = {"kind": "units", "facts": {"spec": {"unit": "room", "units": "rooms", "kind": "number"}, "n": 61, "misses": 0, "yes": 39, "judged": False,
                                      "worst": {"apartment": "F1-02", "room": {"key": "a", "name": "Living room"}, "value": 15.6}, "worstMiss": None, "worstYes": None},
           "target": None, "na": 0}
    ms = {"daylight-depth": {"value": 39, "words": "39 of 61 rooms with dark areas"}, "hall-share": {"value": None, "words": "highest 18.9 %", "source": src},
          "room-elongation": {"value": 1, "words": "w", "source": {"kind": "later", "x": 1}},
          "apartment-furniture-score": {"value": 1, "words": "w", "source": {"kind": "coded", "text": "x" * 7000, "codes": None}}}
    # numbers of other designs than the node's are refused
    s, e = call("variant_record", {"folder": str(p), "id": cur["id"], "designs": {a: "J9/x/A"}, "numbers": nums})
    assert s == 400 and "not of" in e["error"]
    early = dict(nums, structure_p99=None, timber_m3=None)   # before the structure run of these designs
    r = ok("variant_record", {"folder": str(p), "id": cur["id"], "designs": cur["designs"], "numbers": early, "measures": ms})
    assert r["new"] and r["recorded"]["numbers"] == {**none, "fit": 0.97}
    later = ok("variant_record", {"folder": str(p), "id": cur["id"], "designs": cur["designs"], "numbers": dict(nums, fit=0.5)})
    assert later["new"] is False and later["recorded"]["numbers"] == {**none, "fit": 0.97, "structure_p99": 0.55, "timber_m3": 340.2}, "filled in, never changed"
    # a record made before the page kept the floors' average and the spots above the limit gets them, the rest stays
    plain = {"structure_avg": 0.159, "structure_spots": 3, "structure_over_m2": 1.5625, "structure_over_wall_m": 0}
    more = ok("variant_record", {"folder": str(p), "id": cur["id"], "designs": cur["designs"], "numbers": dict(nums, structure_p99=0.9, **plain)})
    assert more["recorded"]["numbers"] == {"fit": 0.97, "structure_p99": 0.55, "timber_m3": 340.2, **plain}
    assert r["recorded"]["measures"]["daylight-depth"] == {"value": 39.0, "words": "39 of 61 rooms with dark areas"}
    assert r["recorded"]["measures"]["hall-share"] == {"value": None, "words": "highest 18.9 %", "source": src}
    assert r["recorded"]["measures"]["room-elongation"] == {"value": 1.0, "words": "w"} and r["recorded"]["measures"]["apartment-furniture-score"] == {"value": 1.0, "words": "w"}
    # the first record stays
    again = ok("variant_record", {"folder": str(p), "id": cur["id"], "designs": cur["designs"], "numbers": {"fit": 0.1}})
    assert again["new"] is False and again["recorded"]["numbers"]["fit"] == 0.97
    sc = ok("variant_record", {"folder": str(p), "id": "S1", "scores": {"furnishable": 0.9, "shape": 0.8, "structure": None, "total": 0.85, "rank": 1, "of": 12}})
    assert sc["recorded"]["scores"] == {"furnishable": 0.9, "shape": 0.8, "structure": None, "total": 0.85, "rank": 1.0, "of": 12.0}
    t = tree(p)
    assert by_id(t)[cur["id"]]["recorded"]["measures"]["hall-share"]["source"] == src, "answered with the node"
    assert by_id(t)[cur["id"]]["recorded"]["numbers"]["timber_m3"] == 340.2 and by_id(t)["S1"]["recorded"]["scores"]["rank"] == 1.0
    other = next(n for n in nodes(t, "interiors") if n["id"] != cur["id"])
    assert "recorded" not in other
    # the interiors in use named by their subdivision (the page does not read the tree for it)
    s, e = call("variant_record", {"folder": str(p), "id": "current", "subdivision": "S1", "designs": {}, "numbers": nums})
    assert s == 400 and "not of" in e["error"]
    via = ok("variant_record", {"folder": str(p), "id": "current", "subdivision": "S1", "designs": cur["designs"], "numbers": nums})
    assert via["id"] == cur["id"] and via["new"] is False
    for bad in ({"id": "current", "numbers": nums}, {"id": "B1", "numbers": nums}, {"id": "S9", "scores": {}}, {"id": cur["id"], "designs": cur["designs"]}, {"id": "S1"}):
        s, e = call("variant_record", dict(bad, folder=str(p)))
        assert s == 400, (bad, e)
