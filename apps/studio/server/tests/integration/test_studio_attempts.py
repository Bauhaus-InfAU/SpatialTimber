"""The design attempts on the design sheet (2026-10-20, handover H085; job_protocol.md section 11): a design
agent writes each attempt's plan as `attempts/<apt>/<n>.layout.json` with its words in the report's `attempts`; the
runner's `collect` checks each plan with `edits.malformed`, copies and draws the well formed ones
(`result/attempts/<apt>/<n>.drawing.json`) and lists all of them in order in `result/attempts.json`; the sheet's
`result.attempts` gives them per apartment with their drawings (a malformed attempt with its words, no drawing and the
reason). A task before attempts had plans lists the attempts of its design reports in words, without pictures.

Only the fake job agent is used (token `FAKE:attempts`); the project is laid out from option 0 of the T2-core test building's
export (read only) in a temporary folder.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import sheet as SH

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APTS = ["F1-02", "F2-02"]


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", JP.t2core())
    yield p
    q.close()


def ok(path, body):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    r = json.loads(data)
    assert st == 200, r
    return r


def run_design(p, instructions: str) -> str:
    d, probs = J.validate_proposal(p, JP.proposal(kind="design", apartments=APTS, instructions=instructions))
    assert probs == [], probs
    jid = J.add_proposal(p, d, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return jid


def test_attempts_collected_drawn_and_on_the_sheet(env):
    p = env
    jid = run_design(p, "Draw it. FAKE:attempts")
    res = J.job_dir(p, jid) / "result"
    doc = json.loads((res / "attempts.json").read_text(encoding="utf-8"))
    assert doc["format"] == R.ATTEMPTS_FORMAT and doc["job"] == jid
    assert sorted(doc["apartments"]) == APTS
    for apt in APTS:
        rows = doc["apartments"][apt]
        assert [r["n"] for r in rows] == [1, 2, 3]
        one, two, three = rows
        # 1 and 3 well formed: copied and drawn, no problem
        for r in (one, three):
            assert r["problem"] is None, r
            assert r["plan"] == f"attempts/{apt}/{r['n']}.layout.json" and (res / r["plan"]).is_file()
            dr = json.loads((res / r["drawing"]).read_text(encoding="utf-8"))
            assert dr["placed"] is True and dr["rooms"] and dr["doors"]
        # 2 malformed: words kept, no plan copy, no drawing, the reason
        assert two["plan"] is None and two["drawing"] is None
        assert "outline's size" in two["problem"], two
        assert not (res / "attempts" / apt / "2.layout.json").exists()
        assert two["tried"] == "Living room above, drawn one row short." and two["did_not_work"] == "the grid did not match the outline"
        # a list of points becomes one text
        assert three["worked"] == "living room at the entrance; one door between the rooms"
    sh = SH.job_sheet(p, jid)
    att = sh["result"]["attempts"]
    assert sorted(att) == APTS
    rows = att[APTS[0]]
    assert [r["n"] for r in rows] == [1, 2, 3]
    assert rows[0]["drawing"]["placed"] is True and rows[2]["drawing"]["rooms"]
    assert rows[1]["drawing"] is None and rows[1]["problem"]
    # the same through the route the page reads
    r = ok("job_sheet", {"folder": str(p), "job": jid})
    assert [x["n"] for x in r["result"]["attempts"][APTS[1]]] == [1, 2, 3]


def test_older_task_lists_report_attempts_in_words(env):
    p = env
    jid = run_design(p, "Draw it.")
    res = J.job_dir(p, jid) / "result"
    assert not (res / "attempts.json").exists()
    # an older task: its design report lists attempts in words (protocol section 5), no attempt plans
    f = res / "plans" / APTS[0] / "A.design.json"
    des = json.loads(f.read_text(encoding="utf-8"))
    des["attempts"] = [{"n": 1, "idea": "hall along the core", "result": "2 criteria not met", "changed": "moved the bath"},
                       {"n": 2, "idea": "open kitchen", "result": "all met"}]
    f.write_text(json.dumps(des), encoding="utf-8")
    att = SH.job_sheet(p, jid)["result"]["attempts"]
    assert list(att) == [APTS[0]]
    assert [(r["n"], r["tried"], r["did_not_work"], r["drawing"], r["variant"]) for r in att[APTS[0]]] == [
        (1, "hall along the core", "2 criteria not met", None, "A"), (2, "open kitchen", "all met", None, "A")]


def test_attempts_outside_the_job_or_misnamed_are_left_out(tmp_path):
    """`collect_attempts` on a hand-made job folder: an apartment outside the job, a misnamed file, words without a
    plan, a plan that is not JSON, more than the limit."""
    d = tmp_path / "J9"
    agent = d / "agent"
    data = JP.t2core()
    b = data["briefs"]["F1-02"]
    Q.dump(agent / "apts" / "F1-02" / "brief.json", b)
    good = JP.plan_of(b, "A")
    Q.dump(agent / "attempts" / "F1-02" / "1.layout.json", good)
    (agent / "attempts" / "F1-02" / "2.layout.json").write_text("{not json", encoding="utf-8")
    Q.dump(agent / "attempts" / "F1-02" / "first.layout.json", good)
    Q.dump(agent / "attempts" / "F9-99" / "1.layout.json", good)
    Q.dump(agent / "report.json", {"attempts": {"F1-02": [{"n": 1, "tried": "t1"}, {"n": 4, "tried": "words only"}, "junk"]}})
    job = {"id": "J9", "kind": "design", "apartments": [{"id": "F1-02", "start": "new"}]}
    run = {"problems": []}
    doc = R.collect_attempts(d, job, run)
    rows = doc["apartments"]["F1-02"]
    assert [r["n"] for r in rows] == [1, 2, 4]
    assert rows[0]["drawing"] and rows[0]["tried"] == "t1"
    assert rows[1]["problem"].startswith("the plan is not readable JSON") and rows[1]["drawing"] is None
    assert rows[2]["problem"] == "no plan file attempts/F1-02/4.layout.json" and rows[2]["tried"] == "words only"
    assert "F9-99" not in doc["apartments"]
    probs = " | ".join(run["problems"])
    assert "first.layout.json was left out" in probs and "F9-99 is not an apartment of this job" in probs
    # a brief or research job draws no plans: nothing collected
    assert R.collect_attempts(d, dict(job, kind="brief"), {"problems": []}) is None
    # the limit
    for n in range(1, R.MAX_ATTEMPTS + 3):
        Q.dump(agent / "attempts" / "F1-02" / f"{n}.layout.json", good)
    run = {"problems": []}
    doc = R.collect_attempts(d, job, run)
    assert len(doc["apartments"]["F1-02"]) == R.MAX_ATTEMPTS
    assert any(f"the first {R.MAX_ATTEMPTS} are kept" in x for x in run["problems"])


def test_inputs_as_pictures_outline_and_the_design_it_adapts(env):
    """H085: the sheet's inputs as pictures: per apartment its outline on the grid with the entrance wall (in the
    world frame of the plans), and for an adapting task the design it starts from, drawn."""
    p = env
    j1 = run_design(p, "Draw it.")
    ok("accept", {"folder": str(p), "proposals": [f"{j1}/{a}/A" for a in APTS]})
    sh1 = SH.job_sheet(p, j1)
    pics = sh1["inputs"]["pictures"]
    assert sorted(pics) == APTS
    o = pics[APTS[0]]["outline"]
    assert o["placed"] is True and o["rings"] and o["grid_m"] == 0.625 and o["type"]
    assert o["entrance_wall"] and {e["kind"] for e in o["edges"]} >= {"facade"}
    assert pics[APTS[0]]["from"] == []
    # the outline lies where the plan lies: the plan's rooms inside the outline's box
    xs = [x for r in o["rings"] for x, _ in r]
    ys = [y for r in o["rings"] for _, y in r]
    plan = next(x for x in sh1["result"]["plans"] if x["apartment"] == APTS[0])
    for room in plan["drawing"]["rooms"]:
        for ring in room["rings"]:
            for x, y in ring:
                assert min(xs) - 1e-6 <= x <= max(xs) + 1e-6 and min(ys) - 1e-6 <= y <= max(ys) + 1e-6
    # an adapting task: the accepted design of APTS[0] is its starting design, drawn
    d, probs = J.validate_proposal(p, JP.proposal(kind="design", apartments=[{"id": APTS[0], "start": "accepted"}], instructions="Adapt it."))
    assert probs == [], probs
    j2 = J.add_proposal(p, d, 2)
    ok("job_confirm", {"folder": str(p), "job": j2})
    st = R.run_job(J.job_dir(p, j2))
    assert st["state"] == "done", st
    frm = SH.job_sheet(p, j2)["inputs"]["pictures"][APTS[0]]["from"]
    assert [f["role"] for f in frm] == ["adapt"]
    assert frm[0]["drawing"]["placed"] is True and frm[0]["drawing"]["rooms"]


def test_outline_drawing_parts():
    """`outline_drawing` of a hand-made brief: the fixed entrance, shafts, walls that must stay and supports; a brief
    without a frame is not placed."""
    b = JP.t2core()["briefs"]["F1-02"]
    b2 = dict(b, entrance=[[2.5, 12], [3.5, 12]], shafts=[{"cells": [[0, 0], [1, 0]], "kind": "plumbing"}],
              inside_walls=[{"from": [4, 0], "to": [4, 6], "keep": "must"}], supports=[{"at": [8, 0], "kind": "column"}])
    o = SH.outline_drawing(b2)
    assert len(o["entrance"]) == 2 and all(e["fixed"] for e in o["entrance"])
    assert o["fixed"]["shafts"][0]["kind"] == "plumbing" and len(o["fixed"]["shafts"][0]["rings"][0]) == 4
    assert o["fixed"]["walls"][0]["keep"] == "must" and o["fixed"]["supports"][0]["kind"] == "column"
    assert o["area_m2"] == round(sum(r.count(".") for r in b["outline"]["rows"]) * 0.625 ** 2, 2)
    # the building's own door only where the brief has no entrance wall
    assert SH.outline_drawing(b)["entrance"] == []
    assert len(SH.outline_drawing(dict(b, entrance_wall=[]))["entrance"]) == len(b["default_entrance"])
    assert SH.outline_drawing(dict(b, extra={}))["placed"] is False
