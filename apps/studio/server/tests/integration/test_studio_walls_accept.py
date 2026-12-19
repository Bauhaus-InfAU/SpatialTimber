"""The architect's choice on the walls a job proposes (T018, H077; STEP3.md sections 4, 5 and 6, package W2;
decisions AP14, AP27 points 1 to 5, AR35):

- `walls_proposal`: every option with its rows (areas before and after, the mix range, outline changed), its pictures,
  its plans drawn on the new outlines, the designs accepted today in a changed apartment the option does not redesign
  (faded); the option plans in S1's designs lists faded with the option's reason; nothing written;
- `walls_accept` of an option with walls: S2 from S1 through `project.save_edited` (`from`, `edits`, `edited.by` the
  job and option, key `<key>~1`), current; `state.json` carried over; the option's plans accepted in S2 and fitting,
  the other option's not; a comment on a changed apartment outdated, one on another apartment open; the lineage; the
  choice recorded; the orchestrator's sentence; `project_open` lists S2 with `from` and `by`;
- "Not now": nothing under `subdivisions/` or `canvas/` changed, the choice recorded, the card set aside, accept still
  possible; two options accepted one after the other give two subdivisions from S1, the same option again opens the
  one it made (`again`); an accept after the architect's own walls save starts from the job's subdivision; changed tools
  (other outline keys) refuse with their words and write nothing; an option keeping today's walls takes its plans
  into S1 without a new subdivision; refusals;
- the sheet (the block, the permission line, an option plan judged against its option), the orchestrator's view,
  the archive item (`walls` in the provenance), `subdivision_export` and `project_open` `export`;
- the golden answer of `walls_proposal` for the page (W3): `apps/studio/web/tests/fixtures/walls/proposal.json`.

The walls job is built by `studio_fakes/walls_job_fixture.py` from the runner's result contract (STEP3.md section
3), so these tests run before the walls job itself (W1); only the fake job agent is started, through the runner's
adapter path; no real agent. The project is laid out from option 0 of the T2-core test building's export (read only) in a
temporary folder; every test works on its own copy.
"""
from __future__ import annotations

import hashlib
import json
import sys
import time
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import archive_add as AA
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import sheet as SH
from stc_studio import view as VW
from stc_studio import walls_proposals as WP

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402
import walls_job_fixture as WF   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
GOLDEN = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "walls" / "proposal.json"
LINE = "May move the walls between F1-03 and F1-04; their types, the building outline and the cores stay."
TOOLS = "the studio's tools changed since J2 drew option B (the outlines would differ); ask for the job again"


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body, method="POST", query=None):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, query or {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body, status=200):
    st, r = call(path, body)
    assert st == status, r
    return r


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    return WF.build(tmp_path_factory.mktemp("walls_accept"))


@pytest.fixture
def env(base, tmp_path):
    p = WF.copy(base["p"], tmp_path / "proj")
    return dict(base, p=p, f=str(p))


def tree(p: Path, *tops) -> dict:
    """sha256 of every file under the given top folders of the project (or all)."""
    out = {}
    for top in tops or (".",):
        root = p / top
        if root.is_file():
            out[top] = hashlib.sha256(root.read_bytes()).hexdigest()
            continue
        for x in sorted(root.rglob("*")) if root.is_dir() else []:
            if x.is_file():
                out[x.relative_to(p).as_posix()] = hashlib.sha256(x.read_bytes()).hexdigest()
    return out


def designs_of(f: str, sid: str, apt: str) -> dict:
    return {d["id"]: d for d in ok("designs", {"folder": f, "subdivision": sid})["apartments"][apt]["designs"]}


def comment(p: Path, cid: str) -> dict:
    return next(c for c in json.loads((p / "canvas" / "comments.json").read_text(encoding="utf-8"))["comments"] if c["id"] == cid)


def units_of_option0() -> dict:
    """The units of option 0 of the T2-core export by id (the project's S1)."""
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    return {u["id"]: u for fl in d["options"][0]["floors"] for u in fl["units"]}


def ranges_of_types() -> dict:
    """The area range of each apartment type of the T2-core export ({name: {min, max}})."""
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    return {t["name"]: {"min": t["minArea"], "max": t["maxArea"]} for t in d["types"]}


# --------------------------------------------------------------------------------------------- walls_proposal --

def test_the_proposal_has_both_options_with_rows_pictures_and_plans_on_the_new_outlines(env):
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    p, f, j1, j2 = env["p"], env["f"], env["j1"], env["j2"]
    before = tree(p, "subdivisions", "canvas", "jobs", "project.json")
    a = ok("walls_proposal", {"folder": f, "job": j2})
    assert tree(p, "subdivisions", "canvas", "jobs", "project.json") == before          # nothing written
    assert (a["job"], a["from"], a["title"]) == (j2, "S1", f"{j2} proposes new walls · F1-03, F1-04 · 2 options")
    assert a["choice"] == {"state": "open", "option": None, "subdivision": None, "at": None}
    assert [o["option"] for o in a["options"]] == ["A", "B"]
    A_, B_ = a["options"]
    assert A_["moves"] == WF.ONE and B_["moves"] == WF.TWO
    assert B_["why"] == WF.WHY["B"] and B_["reasons"] == WF.REASONS["B"]
    rows = {r["id"]: r for r in B_["apartments"]}
    assert list(rows) == ["F1-03", "F1-04"]
    r3, r4 = rows["F1-03"], rows["F1-04"]
    # T2-core option 0 (stc/tests/fixtures/T2-core/export.json): F1-03 (f0-237) a 2r, F1-04 (f0-238) a 3r, both on floor
    # index 0; the areas before and the ranges come from the export, the areas after are the code's on that building
    # (R6, the A40-3S values replaced; the same as in the page golden walls/proposal.json of R4 group C)
    u0, rng = units_of_option0(), ranges_of_types()
    assert (r3["area_before"], r3["area_after"], r3["outline"], r3["entrance_moved"]) == (u0["f0-237"]["area"], 67.771, True, False)
    assert (r4["area_before"], r4["area_after"], r4["outline"]) == (u0["f0-238"]["area"], 57.211, True)
    assert r3["range"] == dict(rng["2r"], inside=False) and r4["range"] == dict(rng["3r"], inside=False)
    assert r3["why"] == WF.REASONS["B"]["F1-03"] and r3["type"] == u0["f0-237"]["typeName"] == "2r" and r3["floor"] == 0
    assert r3["design_before"]["proposal"] == f"{j1}/F1-03/A" and r3["design_after"]["proposal"] == f"{j2}/F1-03/B"
    assert isinstance(r3["design_after"]["net_area_m2"], float) and r3["design_after"]["net_area_m2"] > r3["design_before"]["net_area_m2"]
    assert {x["id"]: x["area_after"] for x in A_["apartments"]} == {"F1-03": 59.857, "F1-04": 65.019}
    # the picture of the changed floor, served by job_picture
    assert len(B_["pictures"]) == 1 and B_["pictures"][0].endswith(f"job={j2}&path=walls/B/floor1.png")
    st, png = call("job_picture", None, "GET", {"folder": f, "job": j2, "path": "walls/B/floor1.png"})
    assert st == 200 and png[:4] == b"\x89PNG"
    # the floors with her units, and the plans drawn on the new outlines
    assert [fl["floor"] for fl in B_["floors"]] == [0]
    for o in (A_, B_):
        assert [pl["proposal"] for pl in o["plans"]] == [f"{j2}/F1-03/{o['option']}", f"{j2}/F1-04/{o['option']}"]
        units = {u["id"]: Polygon([(q["x"], q["y"]) for q in u["rings"][0]]) for fl in o["floors"] for u in fl["units"]}
        for pl, unit in zip(o["plans"], ("f0-237", "f0-238")):
            d = pl["drawing"]
            assert d["placed"] is True, d
            rooms = unary_union([Polygon(ring) for room in d["rooms"] for ring in room["rings"]])
            assert rooms.symmetric_difference(units[unit]).area < 1e-6, (pl["proposal"], rooms.area, units[unit].area)
    old = Polygon([(q["x"], q["y"]) for q in next(u for fl in PJ.subdivision(p, "S1")["floors"] if fl["floor"] == 0
                                                  for u in fl["units"] if u["id"] == "f0-237")["rings"][0]])
    assert unary_union([Polygon(r) for room in B_["plans"][0]["drawing"]["rooms"] for r in room["rings"]]).area > old.area + 10
    assert A_["faded"] == [] and B_["faded"] == []                                         # every apartment redesigned


def test_a_changed_apartment_the_option_does_not_redesign_shows_its_design_faded(env):
    p, f, j1, j2 = env["p"], env["f"], env["j1"], env["j2"]
    for x in (p / "jobs" / j2 / "result" / "plans" / "F1-04").glob("B.*"):
        x.unlink()
    b = ok("walls_proposal", {"folder": f, "job": j2})["options"][1]
    assert [pl["proposal"] for pl in b["plans"]] == [f"{j2}/F1-03/B"]
    assert [(x["apartment"], x["design"]) for x in b["faded"]] == [("F1-04", f"{j1}/F1-04/A")]
    assert b["faded"][0]["drawing"]["placed"] is True
    row = next(r for r in b["apartments"] if r["id"] == "F1-04")
    assert row["design_after"] is None and row["design_before"]["proposal"] == f"{j1}/F1-04/A"


def test_the_option_plans_show_faded_in_the_designs_list_with_the_options_reason(env):
    f, j2 = env["f"], env["j2"]
    ds = designs_of(f, "S1", "F1-03")
    for k in ("A", "B"):
        d = ds[f"{j2}/F1-03/{k}"]
        assert d["fits"] is False and d["why"] == f"drawn for the new walls {j2} proposes (option {k}): accept that option to use them"
    st, r = call("accept", {"folder": f, "proposals": [f"{j2}/F1-03/B"]})       # not through the usual accept either
    assert st == 400 and "accept that option to use them" in r["error"]


# ------------------------------------------------------------------------------------------------- the accept --

def test_accept_B_makes_S2_from_S1_takes_Bs_designs_and_records_the_choice(env):
    p, f, j1, j2 = env["p"], env["f"], env["j1"], env["j2"]
    since = J.now()
    time.sleep(1.1)
    st1 = json.loads((p / "subdivisions" / "S1" / "state.json").read_text(encoding="utf-8"))
    s1 = tree(p, "subdivisions/S1")
    r = ok("walls_accept", {"folder": f, "job": j2, "option": "B"})
    assert (r["subdivision"], r["from"], r["again"]) == ("S2", "S1", False)
    assert r["accepted"] == [f"{j2}/F1-03/B", f"{j2}/F1-04/B"] and r["skipped"] == []
    assert r["outdated"] == {"comments": ["C1"], "sketches": []}
    assert r["words"] == (f"Accepted option B of {j2}: S2 from S1; F1-03 and F1-04 changed their outlines; "
                          f"designs {j2}/F1-03/B and {j2}/F1-04/B accepted.")
    assert tree(p, "subdivisions/S1") == s1                                                # S1 stays as it was
    sub = PJ.subdivision(p, "S2")
    job = J.load_job(p, j2)
    assert sub["from"] == "S1" and sub["edits"] == WF.TWO and sub["key"] == f"{PJ.subdivision(p, 'S1')['key']}~1"
    assert sub["edited"]["by"] == {"kind": "job", "job": j2, "option": "B", "agent": job["agent"]}
    assert sub["edited"]["outline_changed"] == ["F1-03", "F1-04"]
    assert PJ.current(p) == "S2" and PJ.lineage(p, "S2") == ["S2", "S1"]
    # the briefs of S2 have the outline keys of the option
    keys = json.loads((p / "jobs" / j2 / "result" / "walls" / "B" / "proposal.json").read_text(encoding="utf-8"))["keys"]
    assert {a: PJ.outline_key(PJ.apartment_brief(p, "S2", a)) for a in keys} == keys
    # state.json carried over: B's designs accepted, J1's in the history
    st2 = json.loads((p / "subdivisions" / "S2" / "state.json").read_text(encoding="utf-8"))
    for a in ("F1-03", "F1-04"):
        assert st2["apartments"][a]["accepted"]["proposal"] == f"{j2}/{a}/B"
        assert [h["proposal"] for h in st2["apartments"][a]["history"]] == [st1["apartments"][a]["accepted"]["proposal"]]
    ds = designs_of(f, "S2", "F1-03")
    assert ds[f"{j2}/F1-03/B"]["accepted"] is True and ds[f"{j2}/F1-03/B"]["fits"] is True
    assert ds[f"{j2}/F1-03/A"]["fits"] is False and ds[f"{j1}/F1-03/A"]["fits"] is False
    assert ds[f"{j2}/F1-03/A"]["why"] == f"drawn for the new walls {j2} proposes (option A): accept that option to use them"
    assert designs_of(f, "S2", "F1-05") == designs_of(f, "S1", "F1-05")                    # an apartment outside the job
    # the comments: on F1-03 outdated, on F1-05 open
    assert comment(p, "C1")["status"] == "outdated" and comment(p, "C2")["status"] == "open"
    # the choice
    ch = json.loads((p / "jobs" / j2 / "walls_choice.json").read_text(encoding="utf-8"))
    assert ch["format"] == "stc-studio-walls-choice@1" and ch["job"] == j2 and len(ch["choices"]) == 1
    c = ch["choices"][0]
    assert {k: c[k] for k in ("option", "action", "subdivision", "from", "designs", "skipped", "again", "today")} == \
        {"option": "B", "action": "accepted", "subdivision": "S2", "from": "S1", "designs": r["accepted"], "skipped": [],
         "again": False, "today": False}
    a = ok("walls_proposal", {"folder": f, "job": j2})
    assert a["choice"]["state"] == "accepted" and a["choice"]["option"] == "B" and a["choice"]["subdivision"] == "S2"
    # the orchestrator reads it once, and no "The architect edited the subdivision" sentence
    ev = J.events_since(p, since)
    want = (f"The architect accepted option B of {j2}'s walls: S2 from S1; F1-03 and F1-04 changed their outlines; designs "
            f"{j2}/F1-03/B and {j2}/F1-04/B accepted. S2 is a subdivision of its own; S1 stays as it was.")
    assert want in ev and not any("The architect edited the subdivision" in x for x in ev)
    # project_open lists S2 with from and who made it
    op = ok("project_open", {"folder": f})
    s2 = next(s for s in op["subdivisions"] if s["id"] == "S2")
    assert s2["from"] == "S1" and s2["by"]["kind"] == "job" and s2["by"]["job"] == j2 and s2["export"] is True
    assert next(s for s in op["subdivisions"] if s["id"] == "S1")["by"] is None


def test_not_now_changes_nothing_but_the_choice_and_accept_stays_possible(env):
    p, f, j2 = env["p"], env["f"], env["j2"]
    since = J.now()
    time.sleep(1.1)
    before = tree(p, "subdivisions", "canvas", "project.json")
    c = ok("walls_dismiss", {"folder": f, "job": j2})
    assert c["state"] == "set_aside" and c["option"] is None and c["at"]
    assert tree(p, "subdivisions", "canvas", "project.json") == before
    ch = json.loads((p / "jobs" / j2 / "walls_choice.json").read_text(encoding="utf-8"))["choices"]
    assert [(x["action"], x["at"]) for x in ch] == [("set_aside", c["at"])]
    assert ok("walls_proposal", {"folder": f, "job": j2})["choice"]["state"] == "set_aside"
    assert f"The architect set {j2}'s walls proposal aside; nothing changed." in J.events_since(p, since)
    assert designs_of(f, "S1", "F1-03")[f"{j2}/F1-03/B"]["why"].startswith(f"drawn for the new walls {j2} proposes (option B)")
    r = ok("walls_accept", {"folder": f, "job": j2, "option": "A"})
    assert r["subdivision"] == "S2" and ok("walls_proposal", {"folder": f, "job": j2})["choice"]["state"] == "accepted"


def test_two_options_give_two_subdivisions_from_S1_and_the_same_option_again_opens_its_own(env):
    p, f, j2 = env["p"], env["f"], env["j2"]
    a = ok("walls_accept", {"folder": f, "job": j2, "option": "A"})
    b = ok("walls_accept", {"folder": f, "job": j2, "option": "B"})
    assert (a["subdivision"], a["from"], b["subdivision"], b["from"]) == ("S2", "S1", "S3", "S1")
    assert [PJ.subdivision(p, s)["from"] for s in ("S2", "S3")] == ["S1", "S1"]
    assert (PJ.subdivision(p, "S2")["key"], PJ.subdivision(p, "S3")["key"]) == ("G1-1~1", "G1-1~2")
    assert PJ.current(p) == "S3"
    ok("subdivision_open", {"folder": f, "id": "S2"})
    s3 = tree(p, "subdivisions/S3")
    again = ok("walls_accept", {"folder": f, "job": j2, "option": "B"})
    assert (again["subdivision"], again["again"], again["accepted"]) == ("S3", True, [])
    assert again["words"] == f"Option B of {j2}: S3 has these walls already; it is current again."
    assert PJ.current(p) == "S3" and tree(p, "subdivisions/S3") == s3
    assert [s["id"] for s in PJ.load(p)["subdivisions"]] == ["S1", "S2", "S3"]
    ch = json.loads((p / "jobs" / j2 / "walls_choice.json").read_text(encoding="utf-8"))["choices"]
    assert [(x["option"], x["subdivision"], x["again"]) for x in ch] == [("A", "S2", False), ("B", "S3", False), ("B", "S3", True)]
    ev = " ".join(J.events_since(p, None))
    assert f"The architect accepted option B of {j2}'s walls again: S3 (from S1) has these walls already and is current again; nothing new was saved." in ev
    # each subdivision has its option's designs
    assert designs_of(f, "S2", "F1-03")[f"{j2}/F1-03/A"]["accepted"] is True
    assert designs_of(f, "S3", "F1-03")[f"{j2}/F1-03/B"]["accepted"] is True
    assert designs_of(f, "S3", "F1-03")[f"{j2}/F1-03/A"]["why"] == \
        f"drawn for the walls of option A of {j2}, accepted as S2: open S2 to use it"


def test_an_accept_after_the_architects_own_walls_save_starts_from_the_jobs_subdivision(env):
    p, f, j2 = env["p"], env["f"], env["j2"]
    mine = ok("walls_save", {"folder": f, "from": "S1", "ops": [{"op": "type", "floor": 2, "unit": "f2-42", "type": "1r"}]})
    assert mine["id"] == "S2" and PJ.current(p) == "S2"
    s2 = tree(p, "subdivisions/S2")
    r = ok("walls_accept", {"folder": f, "job": j2, "option": "B"})
    assert (r["subdivision"], r["from"], r["again"]) == ("S3", "S1", False)
    sub = PJ.subdivision(p, "S3")
    assert sub["from"] == "S1" and sub["edits"] == WF.TWO and sub["key"] == "G1-1~2"
    assert PJ.subdivision(p, "S3")["edited"]["by"]["job"] == j2
    assert tree(p, "subdivisions/S2") == s2 and PJ.subdivision(p, "S2")["edited"]["by"] == {"kind": "architect"}
    # S3 has not the architect's own change: the apartment they retyped is as in S1
    units = {u["id"]: u for fl in sub["floors"] for u in fl["units"]}
    s1u = {u["id"]: u for fl in PJ.subdivision(p, "S1")["floors"] for u in fl["units"]}
    assert units["f2-42"]["typeName"] == s1u["f2-42"]["typeName"] != "1r"
    assert PJ.current(p) == "S3" and r["accepted"] == [f"{j2}/F1-03/B", f"{j2}/F1-04/B"]


def test_changed_tools_refuse_the_accept_with_their_words_and_write_nothing(env):
    p, f, j2 = env["p"], env["f"], env["j2"]
    pf = p / "jobs" / j2 / "result" / "walls" / "B" / "proposal.json"
    pr = json.loads(pf.read_text(encoding="utf-8"))
    pr["keys"]["F1-03"] = "0123456789abcdef"
    Q.dump(pf, pr)
    before = tree(p)
    st, r = call("walls_accept", {"folder": f, "job": j2, "option": "B"})
    assert st == 400 and r["error"] == TOOLS
    assert tree(p) == before and not (p / "jobs" / j2 / "walls_choice.json").exists()
    pr["tools"]["subedit"] = "0" * 64                     # the hashes say which tool changed
    Q.dump(pf, pr)
    st, r = call("walls_accept", {"folder": f, "job": j2, "option": "B"})
    assert st == 400 and r["error"] == TOOLS + " (changed since: subedit.py)"
    assert [s["id"] for s in PJ.load(p)["subdivisions"]] == ["S1"]


def test_an_option_keeping_todays_walls_takes_its_plans_into_S1_without_a_new_subdivision(env, tmp_path):
    p, f = env["p"], env["f"]
    with WF.fake_env(tmp_path):
        j3 = WF.make_walls_job(p, {"A": None, "B": WF.ONE})
    a = ok("walls_proposal", {"folder": f, "job": j3})
    A_, B_ = a["options"]
    assert (A_["option"], A_["moves"], A_["floors"], A_["pictures"], A_["why"]) == ("A", [], [], [], None)
    assert [(r["id"], r["outline"], r["area_before"] == r["area_after"]) for r in A_["apartments"]] == [("F1-03", False, True), ("F1-04", False, True)]
    # T2-core: F1-03 is a 2r of 51.9 m², inside its range today (on A40-3S it was outside)
    assert A_["apartments"][0]["range"] == dict(ranges_of_types()["2r"], inside=True)
    assert B_["moves"] == WF.ONE and a["title"] == f"{j3} proposes new walls · F1-03, F1-04 · 2 options"
    ds = designs_of(f, "S1", "F1-03")
    assert ds[f"{j3}/F1-03/A"]["fits"] is True and ds[f"{j3}/F1-03/B"]["fits"] is False
    assert WP.ended_words(p, j3).startswith(f"{j3} done: new walls for F1-03 and F1-04 in 2 options (A: today's walls; B: F1-03 +7.9 m², F1-04 −7.8 m²")
    before = tree(p, "subdivisions/S1/subdivision.json", "subdivisions/S1/export.json", "project.json")
    r = ok("walls_accept", {"folder": f, "job": j3, "option": "A"})
    assert (r["subdivision"], r["from"], r["again"], r["accepted"]) == ("S1", "S1", False, [f"{j3}/F1-03/A", f"{j3}/F1-04/A"])
    assert r["words"] == f"Accepted option A of {j3} (today's walls): designs {j3}/F1-03/A and {j3}/F1-04/A accepted in S1; no subdivision changed."
    assert [s["id"] for s in PJ.load(p)["subdivisions"]] == ["S1"] and PJ.current(p) == "S1"
    assert tree(p, "subdivisions/S1/subdivision.json", "subdivisions/S1/export.json") == \
        {k: v for k, v in before.items() if k != "project.json"}
    assert designs_of(f, "S1", "F1-03")[f"{j3}/F1-03/A"]["accepted"] is True
    assert f"The architect accepted option A of {j3} (today's walls): designs {j3}/F1-03/A and {j3}/F1-04/A accepted in S1; no subdivision changed." \
        in J.events_since(p, None)


def test_refusals(env):
    p, f, j1, j2 = env["p"], env["f"], env["j1"], env["j2"]
    before = tree(p)
    for body, words in ((({"job": j1, "option": "A"}), f"{j1} is no job that may move walls"),
                        (({"job": j2, "option": "C"}), f"{j2} has no option C (it offers A, B)"),
                        (({"job": j2, "option": "D"}), "option must be one of A, B, C, got 'D'"),
                        (({"job": "J99", "option": "A"}), "the project has no job J99"),
                        (({"job": None, "option": "A"}), "bad job id None")):
        st, r = call("walls_accept", dict(body, folder=f))
        assert st == 400 and r["error"] == words, (body, r)
    st, r = call("walls_dismiss", {"folder": f, "job": j1})
    assert st == 400 and r["error"] == f"{j1} is no job that may move walls"
    st, r = call("walls_proposal", {"folder": f, "job": j1})
    assert st == 400 and r["error"] == f"{j1} is no job that may move walls"
    Q.set_status(J.job_dir(p, j2), "working")
    st, r = call("walls_accept", {"folder": f, "job": j2, "option": "B"})
    assert st == 400 and r["error"] == f"{j2} has not ended done (it is working)"
    Q.set_status(J.job_dir(p, j2), "done")
    assert tree(p, "subdivisions", "canvas", "project.json") == {k: v for k, v in before.items() if k.startswith(("subdivisions/", "canvas/", "project.json"))}
    # a walls job whose agent kept no walls option: no card, its letters are candidates as before
    for k in ("A", "B"):
        (p / "jobs" / j2 / "result" / "walls" / k / "proposal.json").unlink()
    a = ok("walls_proposal", {"folder": f, "job": j2})
    assert a["options"] == [] and WP.ended_words(p, j2) is None and WP.sheet_block(p, j2) is None
    assert WP.unfit_reason(p, f"{j2}/F1-03/B") is None
    st, r = call("walls_dismiss", {"folder": f, "job": j2})
    assert st == 400 and r["error"] == f"{j2} proposes no walls"


# -------------------------------------------------------------------------------- the sheet, view, archive --

def test_the_sheet_has_the_block_the_permission_line_and_judges_an_option_plan_against_its_option(env):
    p, f, j1, j2 = env["p"], env["f"], env["j1"], env["j2"]
    sh = SH.job_sheet(p, j2)
    assert sh["inputs"]["walls_line"] == LINE and list(sh["inputs"])[:2] == ["summary", "walls_line"]
    blk = sh["result"]["walls"]
    assert [o["option"] for o in blk["options"]] == ["A", "B"] and blk["choice"]["state"] == "open"
    assert all(pl["drawing"] is None for o in blk["options"] for pl in o["plans"])         # the sheet's rows carry them
    rows = {pl["proposal"]: pl for pl in sh["result"]["plans"]}
    for k in ("A", "B"):
        pl = rows[f"{j2}/F1-03/{k}"]
        assert (pl["fits"], pl["why"], pl["walls_option"]) == (True, f"accept option {k} first", k)
    ok("walls_accept", {"folder": f, "job": j2, "option": "B"})
    rows = {pl["proposal"]: pl for pl in SH.job_sheet(p, j2)["result"]["plans"]}
    assert (rows[f"{j2}/F1-03/B"]["fits"], rows[f"{j2}/F1-03/B"]["why"], rows[f"{j2}/F1-03/B"]["accepted"]) == (True, None, True)
    assert rows[f"{j2}/F1-03/A"]["why"] == "accept option A first"
    j1s = SH.job_sheet(p, j1)
    assert "walls_line" not in j1s["inputs"] and "walls" not in j1s["result"]
    assert all(pl["walls_option"] is None for pl in j1s["result"]["plans"])


def test_the_permission_line_names_more_than_three_apartments_by_their_first_and_last():
    job = {"kind": "design", "walls": True, "apartments": [{"id": f"F2-0{i}"} for i in (3, 1, 2, 6, 4, 5)]}
    assert WP.permission_line(job) == ("May move the walls between the apartments of this task (F2-01 to F2-06); their types, "
                                       "the building outline and the cores stay.")
    assert WP.permission_line(dict(job, apartments=job["apartments"][:3])) == \
        "May move the walls between F2-01, F2-02 and F2-03; their types, the building outline and the cores stay."
    assert WP.permission_line(dict(job, walls=False)) is None and WP.permission_line(dict(job, kind="archive")) is None


def test_the_orchestrator_reads_the_end_of_the_job_and_its_view(env):
    p, j2 = env["p"], env["j2"]
    ev = J.events_since(p, None)
    want = (f"{j2} done: new walls for F1-03 and F1-04 in 2 options (A: F1-03 +7.9 m², F1-04 −7.8 m²; B: F1-03 +15.8 m², "
            f"F1-04 −15.6 m²; F1-03 outside its mix range in B; F1-04 outside its mix range in B), each with its designs (checked by the tools: ")
    s = next(x for x in ev if x.startswith(f"{j2} done"))
    assert s.startswith(want) and s.endswith("; waiting for the architect's choice on its walls card."), s
    assert any(x.startswith(f"{env['j1']} done (proposals") for x in ev)                    # an ordinary job: its usual sentence
    VW.write(p)
    v = VW.view_dir(p) / "jobs" / j2 / "walls"
    assert sorted(x.name for x in v.iterdir()) == ["A.json", "A.png", "B.json", "B.png"]
    b = json.loads((v / "B.json").read_text(encoding="utf-8"))
    assert b["option"] == "B" and b["why"] == WF.WHY["B"] and b["pictures"] == ["B.png"] and b["choice"]["state"] == "open"
    assert [x["proposal"] for x in b["plans"]] == [f"{j2}/F1-03/B", f"{j2}/F1-04/B"] and b["steps"] == 1
    VW.write(p)                                                                             # kept, not removed
    assert (v / "B.json").is_file()


def test_the_archive_item_of_an_option_plan_carries_its_walls(env):
    p, f, j1, j2 = env["p"], env["f"], env["j1"], env["j2"]
    it = AA.item(p, f"{j2}/F1-03/B")
    assert it["walls"] == {"job": j2, "option": "B", "from": "S1", "subdivision": None} and it["accepted"] is False
    ok("walls_accept", {"folder": f, "job": j2, "option": "B"})
    it = AA.item(p, f"{j2}/F1-03/B")
    assert it["walls"] == {"job": j2, "option": "B", "from": "S1", "subdivision": "S2"} and it["accepted"] is True
    assert "walls" not in AA.item(p, f"{j1}/F1-03/A")
    from stc.archive import studio as ST
    prep = {"shape_id": "x", "record": {"apt_type": "3r"}, "sym": "id", "layout": {"legend": {"l": "Living room"}}}
    ev = ST.build_event(it, prep, {}, {"repo": None, "commit": None})
    assert ev["inputs"]["studio"]["walls"] == it["walls"]
    assert "walls" not in ST.build_event(AA.item(p, f"{j1}/F1-03/A"), prep, {}, {"repo": None, "commit": None})["inputs"]["studio"]


# ---------------------------------------------------------------------------------------- subdivision_export --

def test_subdivision_export_stores_once_refuses_another_subdivision_and_never_overwrites(tmp_path):
    p = JP.make_project(tmp_path / "proj", JP.t2core())
    f = str(p)
    assert ok("project_open", {"folder": f})["subdivisions"][0]["export"] is False
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    other = dict(d, options=[d["options"][1]], plans=[], current=None)
    st, r = call("subdivision_export", {"folder": f, "id": "S1", "doc": other})
    assert st == 400 and r["error"].startswith("doc is the export of another subdivision"), r
    st, r = call("subdivision_export", {"folder": f, "id": "S1", "doc": {"format": "nope", "options": [{}]}})
    assert st == 400 and "her export of the subdivision" in r["error"], r
    st, r = call("subdivision_export", {"folder": f, "id": "S9", "doc": WF.export_doc()})
    assert st == 400 and r["error"] == "the project has no subdivision S9"
    assert not (p / "subdivisions" / "S1" / "export.json").exists()
    assert ok("subdivision_export", {"folder": f, "id": "S1", "doc": WF.export_doc()}) == {"id": "S1", "stored": True}
    stored = (p / "subdivisions" / "S1" / "export.json").read_bytes()
    doc = json.loads(stored)
    assert doc["format"] == "apartment-mix-layouts" and len(doc["options"]) == 1
    assert doc["options"][0]["floors"] == PJ.subdivision(p, "S1")["floors"] and doc["plans"] == [] and doc["current"] is None
    changed = WF.export_doc()
    changed["options"][0]["score"] = -1
    assert ok("subdivision_export", {"folder": f, "id": "S1", "doc": changed}) == {"id": "S1", "stored": False}
    assert (p / "subdivisions" / "S1" / "export.json").read_bytes() == stored              # never overwritten
    assert ok("project_open", {"folder": f})["subdivisions"][0]["export"] is True
    # what it stores serves the walls: the briefs derived from it are those of S1
    from stc_studio import subedit as SE
    dd = SE.derive_briefs(SE.export_of(p, "S1"), PJ.apartments(p, "S1"), PJ.load(p)["id"])
    assert dd["keys"] == {a["id"]: PJ.outline_key(PJ.apartment_brief(p, "S1", a["id"])) for a in PJ.apartments(p, "S1")}


# ------------------------------------------------------------------------------------ the golden for the page --

def _normal(obj, folder: str):
    if isinstance(obj, dict):
        return {k: _normal(v, folder) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_normal(v, folder) for v in obj]
    if isinstance(obj, str):
        from urllib.parse import quote
        return obj.replace(quote(folder), "<folder>").replace(folder, "<folder>")
    return obj


def test_the_golden_answer_of_walls_proposal_for_the_page(env):
    p, f, j2 = env["p"], env["f"], env["j2"]
    t0 = time.time()
    while True:                                   # the furniture is computed in the background; the golden holds it
        a = ok("walls_proposal", {"folder": f, "job": j2})
        ds = [pl["drawing"] for o in a["options"] for pl in o["plans"]]
        if all(d.get("furniture") is not None for d in ds if d and d.get("placed")):
            break
        assert time.time() - t0 < 120, "the furniture of the option plans was not computed within 120 s"
        time.sleep(0.5)
    g = _normal(a, f)
    assert "<folder>" in json.dumps(g) and f not in json.dumps(g)
    text = json.dumps(g, indent=1, ensure_ascii=False) + "\n"
    if not GOLDEN.is_file() or GOLDEN.read_bytes().decode("utf-8") != text:
        GOLDEN.parent.mkdir(parents=True, exist_ok=True)
        GOLDEN.write_bytes(text.encode("utf-8"))
    assert json.loads(GOLDEN.read_text(encoding="utf-8")) == g
