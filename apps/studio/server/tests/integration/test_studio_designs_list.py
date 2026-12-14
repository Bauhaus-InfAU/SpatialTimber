"""The designs of an apartment (T018 H049, decision AP20): the `designs` answer lists per apartment every
design from every source (the plans of every done design and archive job, every design accepted before, the accepted
one, even when its job is gone), newest job first and a job's plans in letter order, with the job's title, the variant,
the agent, the verdict, accepted now and before, and whether it fits the current outline with the reason; an earlier
design is accepted again; a design drawn for an outline that has changed since is refused with the reason and shows the
reason in its job sheet.

Only the fake job agent is started, in this process (`runner.run_job`). No real agent is called. The project is laid
out from option 0 of the T2-core test building's export (read only) in a temporary folder.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import designs as DS
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R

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
    yield {"p": p, "apts": [a["id"] for a in data["apartments"]][1:3]}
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


def test_the_list_accept_again_and_a_design_that_no_longer_fits(env):
    p = env["p"]
    a, b = env["apts"]
    j1 = run(p, apartments=[a, b], title="First plans")
    j2 = run(p, kind="archive", apartments=[a], instructions="FAKE:candidates", title="Three from the archive")
    j3 = run(p, apartments=[b], title="Another for b")
    ok("accept", {"folder": str(p), "job": j1, "all": True})
    ok("accept", {"folder": str(p), "proposals": [f"{j2}/{a}/B"]})      # Replace: j1's plan goes to the history

    ds = ok("designs", {"folder": str(p)})["apartments"]
    la = ds[a]["designs"]
    # every plan of every done job, newest job first, a job's plans in letter order
    assert [x["id"] for x in la] == [f"{j2}/{a}/A", f"{j2}/{a}/B", f"{j2}/{a}/C", f"{j1}/{a}/A"]
    assert [x["variant"] for x in la] == [f"{j2}-A", f"{j2}-B", f"{j2}-C", f"{j1}-A"]
    assert [x["title"] for x in la] == ["Three from the archive"] * 3 + ["First plans"]
    # the agent with its effort (AP25); the shared fake list has no levels, so these jobs ran without one
    assert all(x["agent"] == {"name": "claude-code", "model": "opus", "effort": None} for x in la)
    assert all("verdict" in x for x in la) and all(x["kind"] in ("design", "archive") for x in la)
    assert [x["accepted"] for x in la] == [False, True, False, False]
    assert [len(x["accepted_before"]) for x in la] == [0, 0, 0, 1] and la[3]["accepted_before"][0]["until"]
    assert all(x["fits"] is True and x["why"] is None for x in la)
    assert [x["id"] for x in ds[b]["designs"]] == [f"{j3}/{b}/A", f"{j1}/{b}/A"]
    # the older lists stay as they were
    assert [x["id"] for x in ds[a]["proposals"]] == [f"{j1}/{a}/A", f"{j2}/{a}/A", f"{j2}/{a}/B", f"{j2}/{a}/C"]

    # an earlier design is accepted again (going back always works while it fits)
    r = ok("accept", {"folder": str(p), "proposals": [f"{j1}/{a}/A"]})
    assert r["apartments"][a]["accepted"]["proposal"] == f"{j1}/{a}/A"
    assert [h["proposal"] for h in r["apartments"][a]["history"]] == [f"{j1}/{a}/A", f"{j2}/{a}/B"]
    la = ok("designs", {"folder": str(p)})["apartments"][a]["designs"]
    assert [x["accepted"] for x in la] == [False, False, False, True]
    assert [len(x["accepted_before"]) for x in la] == [0, 1, 0, 1]

    # an earlier accepted design whose job is gone is still listed, with the reason it cannot be applied
    sf = DS.state_path(p, "S1")
    st = json.loads(sf.read_text(encoding="utf-8"))
    st["apartments"][a]["history"].insert(0, {"proposal": f"J99/{a}/A", "at": "2026-10-01T10:00:00", "until": "2026-10-02T10:00:00", "outline_key": None})
    sf.write_text(json.dumps(st), encoding="utf-8")
    la = ok("designs", {"folder": str(p)})["apartments"][a]["designs"]
    assert la[0]["id"] == f"J99/{a}/A" and la[0]["why"] and "J99" in la[0]["why"] and la[0]["accepted_before"]
    s, r = call("accept", {"folder": str(p), "proposals": [f"J99/{a}/A"]})
    assert s == 400 and "J99" in r["error"]

    # b's outline changed by hand: its designs no longer fit, stay listed with the reason, and cannot be accepted
    bf = p / "subdivisions" / "S1" / "apartments" / b / "brief.json"
    bb = json.loads(bf.read_text(encoding="utf-8"))
    bb["edges"] = bb["edges"][:-1]
    bf.write_text(json.dumps(bb), encoding="utf-8")
    lb = ok("designs", {"folder": str(p)})["apartments"][b]["designs"]
    assert [x["id"] for x in lb] == [f"{j3}/{b}/A", f"{j1}/{b}/A"]
    assert all(x["fits"] is False for x in lb)
    assert lb[0]["why"] == f"the outline of {b} has changed since {j3} drew it"
    assert lb[1]["accepted"] is True
    s, r = call("accept", {"folder": str(p), "proposals": [f"{j3}/{b}/A"]})
    assert s == 400 and f"the outline of {b} has changed since {j3} drew it" in r["error"]
    assert J.accepted_of(p, "S1", b)["proposal"] == f"{j1}/{b}/A"     # nothing changed
    # the job sheet says the same per plan; a's plan still fits
    sh = ok("job_sheet", {"folder": str(p), "job": j1})
    fit = {x["apartment"]: (x["fits"], x["why"]) for x in sh["result"]["plans"]}
    assert fit[a] == (True, None) and fit[b][0] is False and "has changed" in fit[b][1]
