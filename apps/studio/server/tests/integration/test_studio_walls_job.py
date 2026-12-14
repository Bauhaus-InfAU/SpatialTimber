"""A design job that may move apartment walls (AP14, AP17 step 3; STEP3.md sections 1 to 3 and 6, W1,
H076): the permission `walls: true` validated with its words, recorded and answered by `job_view`, effort xhigh by
default, the time limit doubled; at confirm the subdivision and her export frozen, the sealed `tools/walls.py`, the
`walls` block of the settings, `walls/README.md`, the profile allowing the walls tool only to such a job; the walls tool
(`show`, `try`) in words; the runner's `walls` step: refused options dropped with their plans (types, cores, outside,
another apartment), kept options in `result/walls/<letter>/` with the plans measured on the runner's briefs, plans drawn
for other walls named, an option keeping today's walls, and a job without the permission ignoring its `walls/` folder.

Only the fake job agent (`studio_fakes/fake_job_agent.py` with `fake_walls.py`) is started, through the runner's
adapter path; no real agent is called. The project is laid out from option 0 of the T2-core test building's export (read only)
in temporary folders; the job F1-03 and F1-04 (floor 1) share the wall on x = -1.25 m.
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import os
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import designs as DS
from stc_studio import jobfolder as JF
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import subedit as SE
from stc_studio import walls_tool as WT

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
JOB = ["F1-03", "F1-04"]
UNITS = {"F1-03": {"floor": 0, "unit": "f0-237"}, "F1-04": {"floor": 0, "unit": "f0-238"}}
LEVELS = ["low", "medium", "high", "xhigh", "max"]
ONE = [[-2, j] for j in range(-16, 6)]                       # F1-04's west column, 22 cells
TWO = [[i, j] for i in (-2, -1) for j in range(-16, 6)]
CORE = "WALLS-CORE-RECT:-11,0,-10,1"                            # core-1 only, beside F1-03
OUTSIDE = "WALLS-OUTSIDE-RECT:-4,6,-3,7"                      # beyond the contour (y above 3.75 m)
OUT = "WALLS-OUT-RECT:7,-16,8,-14"                            # six cells of F1-05, taken for F1-04


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def export_doc() -> dict:
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    return dict(d, options=[d["options"][0]], plans=[], current=None)


def write_agents(folder: Path) -> Path:
    """The fake agents of `jobs_project`, Claude with the effort levels (AP25)."""
    f = JP.write_agents(folder)
    doc = json.loads(f.read_text(encoding="utf-8"))
    doc["agents"]["claude-code"].update(efforts=LEVELS, default_effort="medium")
    f.write_text(json.dumps(doc, indent=1), encoding="utf-8")
    return f


@contextlib.contextmanager
def fake_env(tmp: Path, mp):
    release = tmp / "release"
    release.mkdir(exist_ok=True)
    (release / "all").write_text("go")
    q = Q.Queue()
    mp.setenv("STC_STUDIO_JOB_AGENTS", str(write_agents(tmp)))
    mp.setenv("FAKE_JOB_RELEASE", str(release))
    mp.setenv("FAKE_JOB_RECORD", str(tmp / "record.jsonl"))
    mp.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    mp.setattr(J, "QUEUE", q)
    mp.setattr(q, "submit", lambda out: None)
    try:
        yield q
    finally:
        q.close()


def make_project(folder: Path, export: bool = True) -> Path:
    p = JP.make_project(folder, JP.t2core())
    if export:
        PJ.write_json(p / "subdivisions" / "S1" / "export.json", export_doc())
    return p


def propose(p, apartments=JOB, **kw):
    return J.validate_proposal(p, JP.proposal(apartments=list(apartments), **kw))


def run(p, instructions: str, apartments=JOB, walls=True, **kw) -> str:
    doc, probs = propose(p, apartments, instructions=instructions, walls=walls, **kw)
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    st, ctype, data = A.call_route("POST", "/api/studio/job_confirm", {}, {"folder": str(p), "job": jid})
    assert st == 200, data
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return jid


def run_json(p, jid) -> dict:
    return json.loads((J.job_dir(p, jid) / "run.json").read_text(encoding="utf-8"))


def report(p, jid) -> dict:
    return json.loads((J.job_dir(p, jid) / "result" / "report.json").read_text(encoding="utf-8"))


def records(tmp: Path) -> list[dict]:
    f = tmp / "record.jsonl"
    return [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()] if f.is_file() else []


def allowed_of(argv: list) -> list:
    return argv[argv.index("--allowedTools") + 1:argv.index("--disallowedTools")]


def tree_sha(folder: Path) -> dict:
    return {x.relative_to(folder).as_posix(): hashlib.sha256(x.read_bytes()).hexdigest() for x in folder.rglob("*") if x.is_file()}


@pytest.fixture
def env(tmp_path):
    with pytest.MonkeyPatch.context() as mp, fake_env(tmp_path, mp):
        yield {"p": make_project(tmp_path / "proj"), "tmp": tmp_path}


@pytest.fixture(scope="module")
def two(tmp_path_factory):
    """One project with J1, the walls job of F1-03 and F1-04 whose fake tries A (one column) and B (two columns) and
    draws on both, and J2, a design job without the permission whose fake writes walls/A.json anyway."""
    tmp = tmp_path_factory.mktemp("walls_job")
    with pytest.MonkeyPatch.context() as mp, fake_env(tmp, mp):
        p = make_project(tmp / "proj")
        before = tree_sha(p / "subdivisions")
        j1 = run(p, "Give F1-03 a larger living room. FAKE:walls-two")
        j2 = run(p, "Design them. FAKE:walls-sneak", walls=False)
        yield {"p": p, "j1": j1, "j2": j2, "tmp": tmp, "subdivisions": before}


# --------------------------------------------------------------------------------------------------- proposals --

def test_the_permission_is_validated_with_its_words_and_recorded(env):
    p = env["p"]
    _, probs = propose(p, kind="analytics", walls=True)
    assert "only a design job may move apartment walls (archive jobs: not in step 3)" in probs
    _, probs = propose(p, walls=True, review=True, review_because="Please have a second agent review the designs.")
    assert probs == ["a job that moves walls runs without a reviewer"]
    _, probs = propose(p, ["F1-03", "F3-03"], walls=True)
    assert probs == ["a job that moves walls needs at least two apartments of one floor: walls move only between the apartments it names"]
    _, probs = propose(p, walls="yes")
    assert probs == ["walls must be true or false"]
    doc, probs = propose(p, walls=True)
    assert probs == [] and doc["walls"] is True and doc["suggested"]["effort"] == "xhigh"   # the rule (R9, H270): xhigh with walls
    doc_high, probs = propose(p, walls=True, effort="high")
    assert probs == [] and doc_high["suggested"]["effort"] == "xhigh"                        # a level named is not used (R9)
    plain, probs = propose(p)
    assert probs == [] and "walls" not in plain and plain["suggested"]["effort"] == "low"      # the rule (R9): a design low
    jid = J.add_proposal(p, doc, 1)
    job = J.load_job(p, jid)
    assert job["walls"] is True and J.job_view(p, jid)["walls"] is True
    assert J.job_view(p, J.add_proposal(p, plain, 1))["walls"] is False
    J.write_view(p, p / "view")
    line = next(x for x in (p / "view" / "jobs.md").read_text(encoding="utf-8").splitlines() if x.startswith(f"- **{jid}**"))
    assert line.endswith("May move the walls between F1-03 and F1-04; their types, the building outline and the cores stay.")
    assert J.walls_line([f"F2-0{k}" for k in range(1, 7)]) == ("May move the walls between the apartments of this task (F2-01 to F2-06); "
                                                               "their types, the building outline and the cores stay.")
    # confirmed: the time limit of a design job of twice its apartments, effort xhigh
    J.confirm(p, jid)
    job = J.load_job(p, jid)
    assert job["limits"]["agent_min"] == 150 == JF.limits("design", 2, walls=True)["agent_min"]
    assert JF.limits("design", 2)["agent_min"] == 90 and JF.limits("design", 4, walls=True)["agent_min"] == 240
    assert job["agent"]["effort"] == "xhigh"


def test_a_subdivision_without_its_export_is_refused(tmp_path):
    with pytest.MonkeyPatch.context() as mp, fake_env(tmp_path, mp):
        p = make_project(tmp_path / "proj", export=False)
        _, probs = propose(p, walls=True)
        assert probs == ["S1 has no stored export (it was chosen before walls could be moved); the studio stores it when the architect "
                         "opens S1 on the canvas, or they choose it again in the building step"]
        doc, probs = propose(p)                      # without the permission the job is as before
        assert probs == []


# ----------------------------------------------------------------------------------------------------- confirm --

def test_confirm_freezes_the_subdivision_and_seals_the_walls_tool(two):
    p, d = two["p"], J.job_dir(two["p"], two["j1"])
    assert json.loads((d / "frozen" / "walls" / "from" / "subdivision.json").read_text(encoding="utf-8")) == PJ.subdivision(p, "S1")
    assert json.loads((d / "frozen" / "walls" / "from" / "export.json").read_text(encoding="utf-8")) == SE.export_of(p, "S1")
    tools = d / "agent" / "tools"
    assert (tools / "walls.py").is_file() and not os.access(tools / "walls.py", os.W_OK)
    sealed = json.loads((d / "frozen" / "tools.json").read_text(encoding="utf-8"))
    assert "tools/walls.py" in sealed and "tools/settings.json" in sealed
    s = json.loads((tools / "settings.json").read_text(encoding="utf-8"))
    assert s["walls"] == {"from": "S1", "project": PJ.load(p)["id"], "apartments": UNITS}
    assert (d / "agent" / "walls" / "README.md").read_text(encoding="utf-8") == (
        "# Walls of this job\n\nThis job works on subdivision S1. Walls may move only between F1-03 and F1-04 (floor 1). "
        "Read job_protocol.md section 10.\n")
    prompt = (d / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert JF.WALLS_TEXT in prompt and JF.WALLS_PLANS_RULE in prompt and JF.PLANS_RULE not in prompt
    assert "## 10. Moving apartment walls" in (d / "agent" / "job_protocol.md").read_text(encoding="utf-8")
    assert "python tools/walls.py show" in (tools / "README.md").read_text(encoding="utf-8")
    by_job = {r["job"]: r["argv"] for r in records(two["tmp"]) if r["role"] == "agent"}
    assert "Bash(python tools/walls.py:*)" in allowed_of(by_job[two["j1"]])
    # a design job without the permission: no walls tool, no walls block, the plain prompt
    d2 = J.job_dir(p, two["j2"])
    assert "Bash(python tools/walls.py:*)" not in allowed_of(by_job[two["j2"]])
    assert not (d2 / "agent" / "tools" / "walls.py").exists() and not (d2 / "frozen" / "walls").exists()
    assert "walls" not in json.loads((d2 / "agent" / "tools" / "settings.json").read_text(encoding="utf-8"))
    p2 = (d2 / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert JF.PLANS_RULE in p2 and "walls.py" not in p2
    assert JF.profile("design")["allowed"] == JF.profile("design", walls=False)["allowed"]
    assert JF.profile("analytics", walls=True)["allowed"] == JF.profile("analytics")["allowed"]


# ---------------------------------------------------------------------------------------------------- the tool --

def test_the_walls_tool_shows_the_board_and_tries_in_words(two, capsys):
    p, d = two["p"], J.job_dir(two["p"], two["j1"])
    assert WT.main([str(d / "agent"), "show"]) == 0
    out = capsys.readouterr().out
    assert ("Floor 1. Cell (i, j) spans x from 0.625·i to 0.625·(i + 1) m and y from 0.625·j to 0.625·(j + 1) m on this floor."
            in out)
    assert "a = F1-03, 2r, 51.94 m², the mix's range for 2r 40 to 60 m²" in out
    assert "b = F1-04, 3r, 72.83 m², the mix's range for 3r 60 to 80 m²" in out
    assert ("a | b: the vertical wall on x = -1.25 m, between the columns i = -3 (a) and i = -2 (b), j from -16 to 5 (22 cells). "
            "To move it east by k cells: take for a the cells i = -2 to -3 + k, j = -16 to 5; west by k cells: take for b the "
            "cells i = -2 - k to -3, j = -16 to 5.") in out
    xs = [q["x"] for q in json.loads(JP.EXPORT.read_text(encoding="utf-8"))["building"]["contours"][0]["points"]]
    ys = [q["y"] for q in json.loads(JP.EXPORT.read_text(encoding="utf-8"))["building"]["contours"][0]["points"]]
    width, depth = round((max(xs) - min(xs)) / 0.625), round((max(ys) - min(ys)) / 0.625)
    board = [ln for ln in out.splitlines() if ln[:6].strip().lstrip("-").isdigit() and len(ln) == 6 + width]
    assert len(board) == depth == 22                                   # 58 x 22 cells for T2-core
    assert (d / "agent" / "walls" / "now" / "floor1.png").read_bytes()[:4] == b"\x89PNG"
    worked = "\n".join(report(p, two["j1"])["worked"])
    assert "walls try A: exit 0" in worked and "walls try B: exit 0" in worked
    assert "F1-03 (2r): 51.94 to 59.86 m² (range 40 to 60 m²: inside); outline changed; entrance kept" in worked
    assert "F1-04 (3r): 72.83 to 65.02 m² (range 60 to 80 m²: inside); outline changed; entrance kept" in worked
    assert "Every other apartment is unchanged." in worked
    assert "F1-03 (2r): 51.94 to 67.77 m²" in worked and "F1-04 (3r): 72.83 to 57.21 m²" in worked
    # wrong commands: exit code 2; a job without the permission has no walls
    assert WT.main([str(d / "agent"), "try", "D"]) == 2 and WT.main([str(d / "agent")]) == 2
    assert WT.main([str(J.job_dir(p, two["j2"]) / "agent"), "show"]) == 2
    assert "may not move apartment walls" in capsys.readouterr().out


# ------------------------------------------------------------------------------------------- the runner's step --

def test_two_options_are_kept_with_their_plans_measured_on_the_runners_briefs(two):
    p, jid = two["p"], two["j1"]
    d = J.job_dir(p, jid)
    run_ = run_json(p, jid)
    assert run_["summary"]["walls"] == {"A": {"changed": ["F1-03", "F1-04"]}, "B": {"changed": ["F1-03", "F1-04"]}}
    assert not [x for x in run_["problems"] if "changed its tools" in x or "drawn for other walls" in x or "dropped" in x], run_["problems"]
    for k, cells, areas, inside in (("A", ONE, (59.857, 65.019), True), ("B", TWO, (67.771, 57.211), False)):
        res = d / "result" / "walls" / k
        w = json.loads((res / "walls.json").read_text(encoding="utf-8"))
        assert w["format"] == SE.WALLS_FORMAT and w["from"] == "S1" and w["why"]
        assert w["ops"] == [{"op": "take", "floor": 0, "unit": "f0-237", "cells": cells}]       # subedit's form
        pr = json.loads((res / "proposal.json").read_text(encoding="utf-8"))
        assert pr["format"] == R.PROPOSAL_FORMAT and (pr["job"], pr["option"], pr["from"]) == (jid, k, "S1")
        assert pr["changed"] == pr["outline_changed"] == ["F1-03", "F1-04"] and pr["entrances_moved"] == []
        rows = {x["id"]: x for x in pr["apartments"]}
        assert rows["F1-03"]["area_before"] == 51.943 and rows["F1-03"]["area_after"] == pytest.approx(areas[0], abs=0.01)
        assert rows["F1-04"]["area_before"] == 72.827 and rows["F1-04"]["area_after"] == pytest.approx(areas[1], abs=0.01)
        assert rows["F1-03"]["range"] == {"min": 40, "max": 60, "inside": inside} and rows["F1-04"]["range"]["inside"] is inside
        assert [f["floor"] for f in pr["floors"]] == [0] and pr["tools"] == R.tool_hashes()
        r = SE.apply(PJ.subdivision(p, "S1"), SE.export_of(p, "S1"), w["ops"])
        der = SE.derive_briefs(r["doc"], PJ.apartments(p, "S1"), PJ.load(p)["id"])
        assert pr["keys"] == {a: der["keys"][a] for a in JOB}
        assert (res / "floor1.png").read_bytes()[:4] == b"\x89PNG"
        for a in JOB:
            b = json.loads((res / "briefs" / f"{a}.json").read_text(encoding="utf-8"))
            assert b["id"] == f"{jid}-{k}-{a}" and PJ.outline_key(b) == pr["keys"][a]
            plan_dir = d / "result" / "plans" / a
            assert json.loads((plan_dir / f"{k}.brief.json").read_text(encoding="utf-8")) == b
            assert json.loads((plan_dir / f"{k}.layout.json").read_text(encoding="utf-8"))["shape_id"] == b["id"]
            assert (plan_dir / f"{k}.measures.json").is_file() and (plan_dir / f"{k}.check.json").is_file()
            assert J.plan_brief(p, f"{jid}/{a}/{k}") == b and J.plan_run_dir(p, f"{jid}/{a}/{k}") == d / "agent" / "apts" / f"{a}@{k}"
            # each option folder has its own check budget: one checked drawing each, none in the apartment's own folder
            checks = (d / "agent" / "apts" / f"{a}@{k}" / "work" / "checks.jsonl").read_text(encoding="utf-8").splitlines()
            assert len(checks) == 1
            assert not (d / "agent" / "apts" / a / "work" / "checks.jsonl").exists()
    written = json.loads((d / "frozen" / "walls" / "written.json").read_text(encoding="utf-8"))["files"]
    assert sorted(written) == sorted(f"apts/{a}@{k}/tools/settings.json" for a in JOB for k in "AB")
    assert JF.changed_tools(d) == []
    assert sorted(J.job_view(p, jid)["proposals"]) == sorted(f"{jid}/{a}/{k}" for a in JOB for k in "AB")
    assert tree_sha(p / "subdivisions") == two["subdivisions"]           # nothing changes before the architect accepts


def test_the_seal_still_flags_an_option_folder_the_tool_did_not_write(two, tmp_path):
    d = tmp_path / "J1"
    shutil.copytree(J.job_dir(two["p"], two["j1"]), d, ignore=shutil.ignore_patterns("result", "logs"))
    for f in (d / "agent" / "tools").glob("*"):
        os.chmod(f, 0o666)
    s = d / "agent" / "apts" / "F1-03@A" / "tools" / "settings.json"
    s.write_text(s.read_text(encoding="utf-8").replace('"max_checks": 5', '"max_checks": 50'), encoding="utf-8")
    (d / "agent" / "apts" / "F1-03@C" / "tools").mkdir(parents=True)
    (d / "agent" / "apts" / "F1-03@C" / "tools" / "settings.json").write_text("{}", encoding="utf-8")
    assert JF.changed_tools(d) == ["apts/F1-03@A/tools/settings.json", "apts/F1-03@C/tools/settings.json"]


def test_a_type_step_is_refused_by_the_tool_and_drops_the_option(env):
    p = env["p"]
    jid = run(p, "FAKE:walls-type")
    d = J.job_dir(p, jid)
    worked = "\n".join(report(p, jid)["worked"])
    assert "walls try A: exit 3" in worked
    assert "REFUSED step 1: an agent keeps the apartment types (decision AP14); F1-03 stays 2r" in worked
    assert "Nothing of option A was written; an earlier try's folders stay." in worked
    assert not (d / "agent" / "apts" / "F1-03@A").exists()
    probs = run_json(p, jid)["problems"]
    assert "walls/A.json was dropped: step 1: an agent keeps the apartment types (decision AP14); F1-03 stays 2r" in probs
    assert {"plans/F1-03/A was dropped with option A", "plans/F1-04/A was dropped with option A"} <= set(probs)
    assert not (d / "result" / "walls").exists() and J.plan_letters(p, jid) == {}
    assert run_json(p, jid)["summary"]["walls"] == {}


def test_takes_over_a_core_outside_and_into_another_apartment_are_refused_by_the_tool_and_the_runner(env):
    p = env["p"]
    before = tree_sha(p / "subdivisions")
    jid = run(p, f"FAKE:walls-core {CORE} {OUTSIDE} {OUT}")
    worked = "\n".join(report(p, jid)["worked"])
    nothing = "nothing moves: the cells lie in F1-03 already, or on a core, a corridor or outside"
    for k in "ABC":
        assert f"walls try {k}: exit 3" in worked
    assert f"REFUSED step 1: {nothing}" in worked
    assert "REFUSED step 1: 6 of the cells lie in F1-05, which is not part of this job" in worked
    probs = run_json(p, jid)["problems"]
    assert f"walls/A.json was dropped: step 1: {nothing}" in probs and f"walls/B.json was dropped: step 1: {nothing}" in probs
    assert "walls/C.json was dropped: step 1: 6 of the cells lie in F1-05, which is not part of this job" in probs
    d = J.job_dir(p, jid)
    assert not (d / "result" / "walls").exists() and not list((d / "agent" / "apts").glob("*@*"))
    assert tree_sha(p / "subdivisions") == before                      # nothing under subdivisions/ changed


def test_plans_drawn_for_other_walls_are_measured_on_the_runners_briefs_and_named(env):
    p = env["p"]
    stale = run(p, "FAKE:walls-stale")
    d = J.job_dir(p, stale)
    probs = run_json(p, stale)["problems"]
    for a in JOB:
        assert (f"{a}/B was drawn for other walls than walls/B.json gives (run try B again after changing it); it was measured "
                f"on the walls of walls/B.json") in probs
        mine = json.loads((d / "agent" / "apts" / f"{a}@B" / "brief.json").read_text(encoding="utf-8"))   # the first try: one column
        used = json.loads((d / "result" / "plans" / a / "B.brief.json").read_text(encoding="utf-8"))
        assert used == json.loads((d / "result" / "walls" / "B" / "briefs" / f"{a}.json").read_text(encoding="utf-8"))
        assert PJ.outline_key(used) != PJ.outline_key(mine) and used["id"] == f"{stale}-B-{a}"
        assert json.loads((d / "result" / "plans" / a / "B.layout.json").read_text(encoding="utf-8"))["shape_id"] == used["id"]
    w = json.loads((d / "result" / "walls" / "B" / "walls.json").read_text(encoding="utf-8"))
    assert w["ops"][0]["cells"] == TWO                                # the walls of the file as it is
    forge = run(p, "FAKE:walls-forge")
    probs = run_json(p, forge)["problems"]
    d = J.job_dir(p, forge)
    assert [x for x in probs if "drawn for other walls" in x] == [
        "F1-03/B was drawn for other walls than walls/B.json gives (run try B again after changing it); it was measured on the walls of walls/B.json"]
    used = json.loads((d / "result" / "plans" / "F1-03" / "B.brief.json").read_text(encoding="utf-8"))
    assert used == json.loads((d / "result" / "walls" / "B" / "briefs" / "F1-03.json").read_text(encoding="utf-8"))
    assert J.plan_brief(p, f"{forge}/F1-03/B") == used                   # never the agent's own file


def test_an_option_keeping_todays_walls_beside_one_that_moves(env):
    p = env["p"]
    jid = run(p, "FAKE:walls-today")
    d = J.job_dir(p, jid)
    assert run_json(p, jid)["summary"]["walls"] == {"B": {"changed": ["F1-03", "F1-04"]}}
    for a in JOB:
        assert not (d / "result" / "plans" / a / "A.brief.json").exists()               # A: ordinary plans of S1
        assert json.loads((d / "result" / "plans" / a / "A.layout.json").read_text(encoding="utf-8"))["shape_id"] == f"S1-{a}"
        assert DS.fit_of(p, f"{jid}/{a}/A", "S1", a)["fits"] is True
        assert (d / "result" / "plans" / a / "B.brief.json").is_file()                   # B: plans of the option
        assert DS.fit_of(p, f"{jid}/{a}/B", "S1", a)["fits"] is False
    assert not (d / "result" / "walls" / "A").exists() and (d / "result" / "walls" / "B" / "proposal.json").is_file()


def test_a_job_without_the_permission_ignores_its_walls_folder(two):
    p, jid = two["p"], two["j2"]
    d = J.job_dir(p, jid)
    run_ = run_json(p, jid)
    assert "walls/ was ignored: only a design job the architect allowed to move walls may move them" in run_["problems"]
    assert (d / "agent" / "walls" / "A.json").is_file() and not (d / "result" / "walls").exists()
    assert "walls" not in run_["summary"] and J.plan_letters(p, jid) == {a: ["A"] for a in JOB}
    assert not list((d / "result" / "plans").rglob("*.brief.json"))
