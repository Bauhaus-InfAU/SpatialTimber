"""The studio and the extra zone types (H050, DP24): a job's agent folder gets the zone list, a type the agent adds
there reaches the final measures and check, and the reviewer's folder in a job with the review option (none by
default, DP25).

Only the fake job agent (`studio_fakes/fake_job_agent.py`, token `FAKE:balcony`) is started, through the runner's
adapter path; no real agent is called. The project is laid out from option 0 of the T2-core test building's export (read only) in
a temporary folder; the job runs in this process (`runner.run_job`, the queue's submit switched off).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import zones as Z
from stc_studio import app as A
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture(scope="module")
def t2core():
    return JP.t2core()


@pytest.fixture
def env(tmp_path, monkeypatch, t2core):
    release = tmp_path / "release"
    release.mkdir()
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RELEASE", str(release))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    p = JP.make_project(tmp_path / "proj", t2core)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)      # the test runs the job itself
    yield {"p": p, "t2core": t2core}
    (release / "all").write_text("go")
    q.close()


def ok(path, body):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    r = json.loads(data) if "json" in ctype else data
    assert st == 200, r
    return r


def propose(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(**kw))
    assert probs == [], probs
    return J.add_proposal(p, doc, 1)


def asked(review):
    """A review is kept only with the architect's words asking for it (DP25, H092)."""
    return {"review_because": "Please have a second agent review the designs."} if review else {}


@pytest.mark.parametrize("review", [False, True], ids=["no review (default)", "review option"])
def test_a_zone_type_added_in_a_job_reaches_the_measures_and_the_reviewer_of_the_review_option(env, review):
    p = env["p"]
    a = [x["id"] for x in env["t2core"]["apartments"]][1]          # F1-02: a small apartment keeps the measures quick
    jid = propose(p, apartments=[a], instructions="Add a small balcony off the living room. FAKE:balcony", review=review, **asked(review))
    ok("job_confirm", {"folder": str(p), "job": jid})
    d = J.job_dir(p, jid)
    assert (d / "agent" / "zones.md").read_bytes() == Z.master_path().read_bytes(), "the agent gets the master's list"
    st = R.run_job(d)
    assert st["state"] == "done", st
    agent_list = (d / "agent" / "zones.md").read_text(encoding="utf-8")
    assert "**Balcony.**" in agent_list and "**Loggia.**" in agent_list
    if review:
        assert (d / "reviewer" / "zones.md").read_text(encoding="utf-8") == agent_list, "the reviewer gets the list as the agent left it"
    else:
        assert not (d / "reviewer").exists(), "no reviewer without the review option (DP25)"
    plan = json.loads((d / "result" / "plans" / a / "A.layout.json").read_text(encoding="utf-8"))
    assert plan["legend"].get("v") == "Balcony"
    c = json.loads((d / "result" / "plans" / a / "A.check.json").read_text(encoding="utf-8"))
    assert c["zones"]["unknown"] == {} and c["rules"].get("parse") == "pass", c["zones"]
    (z,) = c["zones"]["zones"]
    assert (z["char"], z["type"], z["line"]) == ("v", "Balcony", "balcony") and z["parts"]["entry"]["verdict"] == "met"
    m = json.loads((d / "result" / "plans" / a / "A.measures.json").read_text(encoding="utf-8"))
    assert m["parse_errors"] is None and m["zones"]["zones"]["v"]["area_m2"] == 0.390625
    assert m["zones"]["net_floor_area_m2"] == m["measures"]["net-floor-area"]["area_m2"]


@pytest.mark.parametrize("review", [False, True], ids=["no review (default)", "review option"])
def test_a_job_without_zones_gets_the_masters_list_in_every_folder(env, review):
    p = env["p"]
    a = [x["id"] for x in env["t2core"]["apartments"]][1]
    jid = propose(p, apartments=[a], review=review, **asked(review))
    ok("job_confirm", {"folder": str(p), "job": jid})
    d = J.job_dir(p, jid)
    assert R.run_job(d)["state"] == "done"
    master = Z.master_path().read_bytes()
    assert (d / "agent" / "zones.md").read_bytes() == master
    assert (d / "reviewer" / "zones.md").read_bytes() == master if review else not (d / "reviewer").exists()
    m = json.loads((d / "result" / "plans" / a / "A.measures.json").read_text(encoding="utf-8"))
    assert m["zones"] is None
