"""The architect moves apartment walls in the studio (AP14; STEP2.md section 3, WP4, H066): a walls save gives S2
from S1 with its `export.json`; the briefs of the apartments they did not change equal S1's but for what names the
subdivision and the other apartments of the building, the changed ones get new outline keys; the accepted designs and
histories go along; the designs list in S2 holds S1's jobs, the changed apartments' designs not fitting (drawn faded)
and refused at an accept, the others accepted into S2; the sheet judges against S2; a comment and a sketch on a changed
apartment are outdated, those on an unchanged one stay open and show in S2; the preview writes nothing; a subdivision
without `export.json` takes the page's `doc`; refusals write nothing; `project_open` lists `from`; the orchestrator
reads the walls edit and the architect's interior edit in "Since your last turn" and `project.md`; `subdivision_choose` stores
`export.json`.

Only the fake job agent (`studio_fakes/fake_job_agent.py`) is started, through the runner's adapter path, to make
the first designs; no real agent is called. The project is laid out from option 0 of the T2-core test building's export (read
only) in a temporary folder; every test works on its own copy.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import view as VW
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
SAME = "F1-02"                     # an apartment the walls edit leaves alone
MOVED = "F1-03"                    # it takes the west column of F1-04
COLUMN = {"op": "take", "floor": 0, "unit": "f0-237", "cells": [[-2, j] for j in range(-16, 6)]}


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body, status=200):
    st, r = call(path, body)
    assert st == status, r
    return r


def export_doc() -> dict:
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    return dict(d, options=[d["options"][0]], plans=[], current=None)


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    """S1 with its export, J1 (a design for F1-02 and F1-03, both accepted), comments with and without a sketch on both."""
    tmp = tmp_path_factory.mktemp("walls")
    release = tmp / "release"
    release.mkdir()
    q = Q.Queue()
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp)))
        mp.setenv("FAKE_JOB_RELEASE", str(release))
        mp.setenv("FAKE_JOB_RECORD", str(tmp / "record.jsonl"))
        mp.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
        mp.setattr(J, "QUEUE", q)
        mp.setattr(q, "submit", lambda out: None)
        p = JP.make_project(tmp / "proj", JP.t2core())
        PJ.write_json(p / "subdivisions" / "S1" / "export.json", export_doc())
        doc, probs = J.validate_proposal(p, JP.proposal(apartments=[SAME, MOVED]))
        assert probs == [], probs
        jid = J.add_proposal(p, doc, 1)
        ok("job_confirm", {"folder": str(p), "job": jid})
        st = R.run_job(J.job_dir(p, jid))
        assert st["state"] == "done", st
        ok("accept", {"folder": str(p), "proposals": [f"{jid}/{a}/A" for a in (SAME, MOVED)]})
    (release / "all").write_text("go")
    q.close()
    f = str(p)
    c = {"moved_text": ok("comment_add", {"folder": f, "text": "a wider hall", "anchor": {"x": -3.0, "y": -6.0, "floor": 0, "apartment": MOVED,
                                                                                        "room": None, "design": f"{jid}/{MOVED}/A"}})["comment"]["id"],
         "moved_sketch": ok("comment_add", {"folder": f, "text": "", "anchor": None,
                                            "sketch": {"floor": 0, "strokes": [[[-4.5, -8.0], [-3.0, -6.0], [-2.0, -4.0]]], "shown": {MOVED: f"{jid}/{MOVED}/A"}}})["comment"]["id"],
         "same_text": ok("comment_add", {"folder": f, "text": "keep this one", "anchor": {"x": -7.0, "y": -6.0, "floor": 0, "apartment": SAME,
                                                                                         "room": None, "design": f"{jid}/{SAME}/A"}})["comment"]["id"],
         "same_sketch": ok("comment_add", {"folder": f, "text": "", "anchor": None,
                                           "sketch": {"floor": 0, "strokes": [[[-8.5, -9.0], [-7.0, -7.0], [-6.0, -4.0]]], "shown": {SAME: f"{jid}/{SAME}/A"}}})["comment"]["id"]}
    return {"p": p, "j1": jid, "c": c}


@pytest.fixture
def env(base, tmp_path, monkeypatch):
    p = tmp_path / "proj"
    shutil.copytree(base["p"], p)
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    W.clear()
    yield dict(base, p=p, f=str(p))
    W.wait(timeout=30)
    W.clear()


def files(p: Path) -> dict:
    return {x.relative_to(p).as_posix(): (x.stat().st_size, x.stat().st_mtime_ns) for x in p.rglob("*") if x.is_file()}


# ----------------------------------------------------------------------------------------------------- the save --

def test_save_gives_S2_from_S1_with_its_export_its_briefs_and_the_state(env):
    p, f = env["p"], env["f"]
    st1 = json.loads((p / "subdivisions" / "S1" / "state.json").read_text(encoding="utf-8"))
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN]})
    assert (r["id"], r["from"], r["key"], r["again"]) == ("S2", "S1", "G1-1~1", False)
    assert sorted(r["changed"]) == sorted(r["outline_changed"]) == ["F1-03", "F1-04"]
    assert r["not_fitting"] == [MOVED] and r["retyped"] == [] and r["entrances_moved"] == []
    sd = p / "subdivisions" / "S2"
    sub = PJ.subdivision(p, "S2")
    assert sub["from"] == "S1" and sub["edits"] == [COLUMN] and sub["building"] == "B1" and sub["unassigned"] == []
    assert sub["edited"]["outline_changed"] == ["F1-03", "F1-04"] and "F1-03, F1-04 changed their outlines" in sub["edited"]["words"]
    exp = json.loads((sd / "export.json").read_text(encoding="utf-8"))
    assert exp["options"][0]["floors"] == sub["floors"] and len(exp["options"]) == 1
    assert [a["id"] for a in sub["apartments"]] == [a["id"] for a in PJ.apartments(p, "S1")]
    # the briefs: the unchanged ones as in S1 but for their id and project and what describes the building's other
    # apartments (how many share the outline, the outline record's number); the changed ones with new outline keys
    for a in PJ.apartments(p, "S1"):
        b1, b2 = PJ.apartment_brief(p, "S1", a["id"]), PJ.apartment_brief(p, "S2", a["id"])
        assert b2["id"] == f"S2-{a['id']}" and "message" not in b2
        if a["id"] in ("F1-03", "F1-04"):
            assert PJ.outline_key(b1) != PJ.outline_key(b2), a["id"]
            continue
        assert PJ.outline_key(b1) == PJ.outline_key(b2), a["id"]
        strip = lambda b: dict(b, id=None, project=None, occurrences=None,
                               extra=dict(b["extra"], source=dict(b["extra"]["source"], value=dict(b["extra"]["source"]["value"], record=None))))
        assert strip(b1) == strip(b2), a["id"]
    assert PJ.apartment_brief(p, "S2", MOVED)["extra"]["net_area_m2"]["value"] == next(
        x for x in sub["apartments"] if x["id"] == MOVED)["area"]
    # the accepted designs and histories go along (open point 1)
    assert json.loads((sd / "state.json").read_text(encoding="utf-8")) == st1
    # project.json: S2 with from, current; the lineage; project_open lists from
    doc = PJ.load(p)
    n0 = sum(len(fl["units"]) for fl in export_doc()["options"][0]["floors"])   # T2-core option 0: 19 apartments
    assert doc["current"] == "S2" and doc["subdivisions"][-1] == {"id": "S2", "key": "G1-1~1", "chosen": sub["chosen"],
                                                                  "apartments": n0, "building": "B1", "from": "S1"}
    assert PJ.lineage(p, "S2") == ["S2", "S1"] and PJ.lineage(p, "S1") == ["S1"]
    op = ok("project_open", {"folder": f})
    assert [(s["id"], s["from"]) for s in op["subdivisions"]] == [("S1", None), ("S2", "S1")]
    assert op["current"] == "S2" and op["subdivision"]["from"] == "S1"
    # a second edit of S1 is S3, the second edit of S1; an edit of S2 is the first of S2
    r3 = ok("walls_save", {"folder": f, "from": "S1", "ops": [{"op": "type", "floor": 2, "unit": "f2-42", "type": "1r"}]})
    r4 = ok("walls_save", {"folder": f, "from": "S2", "ops": [{"op": "type", "floor": 2, "unit": "f2-42", "type": "1r"}]})
    assert (r3["id"], r3["key"], r4["id"], r4["key"]) == ("S3", "G1-1~2", "S4", "G1-1~1~1")
    assert PJ.lineage(p, "S4") == ["S4", "S2", "S1"] and r3["retyped"] == ["F3-01"] and r3["outline_changed"] == []
    # the same floors again: that subdivision becomes current, nothing new
    again = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN]})
    assert again["id"] == "S2" and again["again"] is True and PJ.current(p) == "S2" and len(PJ.load(p)["subdivisions"]) == 4


def test_outlines_moved_in_the_floor_step_give_a_subdivision_without_interiors(env):
    """H300 (R35, R44: a change of a step empties the steps after it): `fresh`, the save of the Floor step's edit of the
    outlines, makes S2 like any walls save but without the designs in use of S1 (no state.json, nothing carried, nothing
    "not fitting"); S1 keeps its own; S2 is the subdivision in use."""
    p, f = env["p"], env["f"]
    st1 = (p / "subdivisions" / "S1" / "state.json").read_bytes()
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN], "fresh": True, "carry": {"F1-03": "ignored"}})
    assert (r["id"], r["from"], r["again"], r["not_fitting"], r["carried"], r["not_carried"]) == ("S2", "S1", False, [], [], [])
    assert not (p / "subdivisions" / "S2" / "state.json").exists()
    assert (p / "subdivisions" / "S1" / "state.json").read_bytes() == st1
    assert PJ.subdivision(p, "S2")["edited"]["not_fitting"] == [] and PJ.accepted_of(p, "S2") == {}
    assert PJ.in_use(PJ.load(p)) == {"building": "B1", "subdivision": "S2"}
    d = ok("designs", {"folder": f, "subdivision": "S2"})
    assert not any((a or {}).get("accepted") for a in d["apartments"].values())
    st, e = call("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN], "fresh": "yes"})
    assert st == 400 and "fresh" in e["error"]


def test_the_designs_follow_the_lineage_and_the_changed_ones_do_not_fit(env):
    p, f, j1 = env["p"], env["f"], env["j1"]
    ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN]})
    d = ok("designs", {"folder": f, "subdivision": "S2"})
    assert d["lineage"] == ["S2", "S1"]
    same, moved = d["apartments"][SAME], d["apartments"][MOVED]
    assert same["accepted"]["proposal"] == f"{j1}/{SAME}/A" and same["fits"] is True
    assert moved["accepted"]["proposal"] == f"{j1}/{MOVED}/A" and moved["fits"] is False   # drawn faded
    assert [x["id"] for x in same["designs"]] == [f"{j1}/{SAME}/A"] and same["designs"][0]["fits"] is True
    row = moved["designs"][0]
    assert row["id"] == f"{j1}/{MOVED}/A" and row["fits"] is False and row["why"] == f"the outline of {MOVED} has changed since {j1} drew it"
    assert d["apartments"]["F1-04"]["designs"] == []
    # S1 stays as it was
    d1 = ok("designs", {"folder": f, "subdivision": "S1"})["apartments"]
    assert d1[MOVED]["fits"] is True and d1[SAME]["fits"] is True
    # an accept goes into S2 (the current subdivision); the changed apartment's design is refused there
    st, r = call("accept", {"folder": f, "proposals": [f"{j1}/{MOVED}/A"]})
    assert st == 400 and "has changed" in r["error"]
    ok("accept", {"folder": f, "proposals": [f"{j1}/{SAME}/A"]})
    assert list(ok("accept", {"folder": f, "proposals": [f"{j1}/{SAME}/A"]})["subdivisions"]) == ["S2"]
    # the sheet judges J1's plans against S2
    sh = ok("job_sheet", {"folder": f, "job": j1})
    fits = {x["apartment"]: x["fits"] for x in sh["result"]["plans"]}
    assert fits == {SAME: True, MOVED: False}
    # a job on S2 may start from S1's design of an unchanged apartment (and adapt the changed one's)
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=[{"id": SAME, "start": f"{j1}/{SAME}/A"},
                                                                {"id": MOVED, "start": f"{j1}/{MOVED}/A"}]))
    assert probs == [] and doc["subdivision"] == "S2"
    assert J.proposals_of(p, "S2", SAME) == [f"{j1}/{SAME}/A"] and J.proposals_of(p, "S1", "F1-04") == []
    # going back is opening S1: there J1's designs fit again and an accept goes into S1
    ok("subdivision_open", {"folder": f, "id": "S1"})
    assert list(ok("accept", {"folder": f, "proposals": [f"{j1}/{MOVED}/A"]})["subdivisions"]) == ["S1"]


def test_comments_and_sketches_on_a_changed_apartment_are_outdated_the_others_show_in_S2(env):
    f, c = env["f"], env["c"]
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN]})
    assert sorted(r["outdated"]["comments"]) == sorted([c["moved_text"], c["moved_sketch"]])
    assert r["outdated"]["sketches"] == [c["moved_sketch"]]
    every = {x["id"]: x for x in ok("comments", {"folder": f, "subdivision": "S2", "archived": True})["comments"]}
    for k in ("moved_text", "moved_sketch"):
        assert every[c[k]]["status"] == "outdated" and every[c[k]]["why"] == f"the outline of {MOVED} changed in S2"
    open_ = ok("comments", {"folder": f, "subdivision": "S2"})["comments"]
    assert sorted(x["id"] for x in open_) == sorted([c["same_text"], c["same_sketch"]])
    assert {x["subdivision"] for x in open_} == {"S1"}
    # they reach the orchestrator's view of S2, the sketch's picture too
    VW.write(env["p"])
    v = VW.view_dir(env["p"])
    text = (v / "comments.md").read_text(encoding="utf-8")
    assert c["same_text"] in text and c["moved_text"] not in text
    assert (v / "comments" / f"{c['same_sketch']}.png").is_file() and not (v / "comments" / f"{c['moved_sketch']}.png").exists()


def test_the_preview_writes_nothing_and_answers_the_changed_floor(env):
    p, f = env["p"], env["f"]
    before = files(p)
    r = ok("walls_preview", {"folder": f, "from": "S1", "ops": [COLUMN, {"op": "take", "floor": 0, "unit": "f0-237", "cells": [[-4, -5]]}]})   # a cell F1-03 holds already
    assert files(p) == before
    assert [fl["floor"] for fl in r["floors"]] == [0] and sorted(r["changed"]) == ["F1-03", "F1-04"]
    assert r["refused"] == [1] and r["problems"][0]["why"].startswith("nothing moves")
    row = next(x for x in r["apartments"] if x["id"] == MOVED)
    assert row["range"] == {"min": 40, "max": 60, "inside": True} and row["outline"]
    assert [[-5.625, -2.5], [-5.625, -1.25]] in r["entrances"][MOVED]       # on the core beside it
    assert [t["name"] for t in r["types"]] == ["1r", "2r", "3r", "4r", "5r"]
    # refusals write nothing: a refused op, no change, a subdivision that does not exist
    st, e = call("walls_save", {"folder": f, "from": "S1", "ops": [{"op": "take", "floor": 0, "unit": "f0-237",
                                                                  "cells": [[i, -5] for i in range(-2, 7)]}]})
    assert st == 400 and "F1-04 would fall into two parts" in e["error"]
    st, e = call("walls_save", {"folder": f, "from": "S1", "ops": []})
    assert st == 400 and "nothing changed" in e["error"]
    st, e = call("walls_save", {"folder": f, "from": "S7", "ops": [COLUMN]})
    assert st == 400
    assert files(p) == before


def test_a_subdivision_without_export_takes_the_doc_of_the_page(env):
    p, f = env["p"], env["f"]
    (p / "subdivisions" / "S1" / "export.json").unlink()
    st, e = call("walls_preview", {"folder": f, "from": "S1", "ops": [COLUMN]})
    assert st == 400 and "export.json" in e["error"]
    doc = export_doc()
    doc["options"][0] = dict(doc["options"][0], floors=[])           # the page's floors are not used: the subdivision's are
    r = ok("walls_preview", {"folder": f, "from": "S1", "ops": [COLUMN], "doc": doc})
    assert sorted(r["changed"]) == ["F1-03", "F1-04"]
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN], "doc": doc})
    assert (p / "subdivisions" / "S2" / "export.json").is_file() and not (p / "subdivisions" / "S1" / "export.json").exists()


def test_the_orchestrator_reads_the_walls_edit_and_an_interior_edit_in_S2(env):
    p, f, j1 = env["p"], env["f"], env["j1"]
    ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN, {"op": "type", "floor": 2, "unit": "f2-42", "type": "1r"}]})
    # The architect edits F1-02's interior in S2, from S1's design (it still fits)
    o = ok("edit_open", {"folder": f, "subdivision": "S2", "apartment": SAME, "from": f"{j1}/{SAME}/A"})
    s = ok("edit_save", {"folder": f, "subdivision": "S2", "apartment": SAME, "from": f"{j1}/{SAME}/A", "plan": o["plan"],
                         "ops": [{"op": "retype", "room": "l", "type": "Living room", "t": "2026-10-19T10:00:00", "words": "kept"}]})
    W.wait(timeout=60)
    jid = s["job"]
    ev = " ".join(J.events_since(p, None))
    assert "The architect edited the subdivision: S2 from S1; F1-03, F1-04 changed their outlines; F3-01 is now a 1r; " \
           "the accepted design of F1-03 no longer fits" in ev
    assert f"The architect saved their edit {jid} of {SAME} (from {j1}-A): design {jid}/{SAME}/A" in ev
    assert "it is one more design of the apartment, accepted only by their click." in ev and "automatically" not in ev
    assert f"The architect confirmed {jid}" not in ev and f"{jid} done" not in ev
    assert [x["id"] for x in ok("designs", {"folder": f})["apartments"][SAME]["designs"]] == [f"{jid}/{SAME}/A", f"{j1}/{SAME}/A"]
    md = VW.project_md(p, PJ.load(p), "S2")
    assert "- S2 (current): building B1, subdivision G1-1~1, edited by the architect from S1 (F1-03, F1-04 changed their outlines" in md
    assert "The designs and comments of S1 show in it." in md
    # the board of a changed apartment is drawn again in the view (the same apartment id, another outline)
    VW.write(p)
    board = (VW.view_dir(p) / "apartments" / MOVED / "board.txt").read_text(encoding="utf-8")
    ok("subdivision_open", {"folder": f, "id": "S1"})
    VW.write(p)
    assert (VW.view_dir(p) / "apartments" / MOVED / "board.txt").read_text(encoding="utf-8") != board


def test_subdivision_choose_stores_her_export(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_PROJECTS", str(tmp_path / "projects"))
    p = Path(ok("project_new", {"name": "Walls choose"})["folder"])
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    o = d["options"][0]
    doc = dict(d, options=[o], plans=[], current=None)
    sub = {"key": "G1-1", "combo": o["combo"], "rank": o["rank"], "score": o["score"], "floors": o["floors"],
           "supports": {"served": [], "unserved": [], "awkward": []}, "generator": {"commit": None}, "chosenAt": "2026-10-19T10:00:00"}
    r = ok("subdivision_choose", {"folder": str(p), "subdivision": sub, "doc": doc})
    exp = json.loads((p / "subdivisions" / r["id"] / "export.json").read_text(encoding="utf-8"))
    assert exp["format"] == "apartment-mix-layouts" and exp["options"][0]["floors"] == o["floors"] and exp["plans"] == []
    # chosen before step 2 (no export): choosing it again stores it
    (p / "subdivisions" / r["id"] / "export.json").unlink()
    r2 = ok("subdivision_choose", {"folder": str(p), "subdivision": sub, "doc": doc})
    assert r2["again"] is True and (p / "subdivisions" / r["id"] / "export.json").is_file()
    w = ok("walls_preview", {"folder": str(p), "ops": [COLUMN]})
    assert w["from"] == r["id"] and sorted(w["changed"]) == ["F1-03", "F1-04"]
