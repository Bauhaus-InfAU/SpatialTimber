"""The studio's jobs (T018 WP2, H044; DESIGN.md sections 2 to 4): proposals and their validation, floors
expanded, `supersedes`; confirm with another agent, Codex's second confirmation (DP11), the inputs frozen; the queue of
3 (limit and order over two projects, the limit changed), stop of a waiting and of a running job (only that job's
processes end), adoption after a simulated server restart, dismiss; accept per proposal and all, history and going back,
comments outdated, `fits` false after a brief's outline was changed by hand, `accept_brief` with a conflict; the
orchestrator's events, option cards and view; every route of the part answers an empty call below 500.

Only the fake job agent (`studio_fakes/fake_job_agent.py`) is started, through the runner's adapter path (an agent
list named by `STC_STUDIO_JOB_AGENTS`). No real agent is called. Queue tests run real runner processes held by the
fake; the other jobs run in this process (`runner.run_job`). Projects are laid out from option 0 of the T2-core test building's
export (read only) in temporary folders.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
FINAL = ("done", "failed", "stopped")


@pytest.fixture(scope="module", autouse=True)
def routes():
    """The app's routes, loaded once per module (each load starts the interiors app's archive loader)."""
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
    p = JP.make_project(tmp_path / "p1", t2core)
    q = Q.Queue()                       # this test's own queue (a fresh server)
    monkeypatch.setattr(J, "QUEUE", q)
    e = {"p": p, "tmp": tmp_path, "release": release, "record": tmp_path / "record.jsonl", "t2core": t2core, "projects": [p], "queue": q}
    yield e
    (release / "all").write_text("go")
    try:
        JP.wait(lambda: J.QUEUE.n_running() == 0 and not J.QUEUE.waiting, 120)   # the jobs this test's queue started
    finally:
        for pp in e["projects"]:
            for j in J.job_ids(pp):
                if J.job_state(pp, j) in ("waiting",) + Q.RUNNING:
                    J.QUEUE.stop(J.job_dir(pp, j))
        J.QUEUE.close()


@pytest.fixture
def inproc(monkeypatch):
    """Confirmed jobs are not started by the queue; the test runs them with `runner.run_job` in this process."""
    monkeypatch.setattr(J.QUEUE, "submit", lambda out: None)


def call(path, body=None, method="POST", query=None):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, query or {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None, **kw):
    st, r = call(path, body, **kw)
    assert st == 200, r
    return r


def propose(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(**kw))
    assert probs == [], probs
    return J.add_proposal(p, doc, 1)


def apts(e, n=2):
    return [a["id"] for a in e["t2core"]["apartments"]][1:1 + n]     # F1-02, F1-03: small apartments keep the measures quick


def view(p, jid) -> dict:
    return next(x for x in ok("jobs", {"folder": str(p)})["jobs"] if x["id"] == jid)


def pid_of(e, p, jid, timeout=60) -> int:
    f = e["release"] / f"{Path(p).name}-{jid}.pid"
    JP.wait(lambda: f.is_file() and f.read_text().strip(), timeout)
    return int(f.read_text().strip())


def alive(pid: int) -> bool:
    import psutil
    try:
        return psutil.Process(pid).status() != psutil.STATUS_ZOMBIE
    except psutil.NoSuchProcess:
        return False


def held(p, n=1, **kw) -> list[str]:
    """`n` research jobs whose fake waits for its release file, confirmed in order."""
    out = []
    for _ in range(n):
        jid = propose(p, kind="research", instructions="FAKE:hold", **kw)
        ok("job_confirm", {"folder": str(p), "job": jid})
        out.append(jid)
    return out


# ------------------------------------------------------------------------------------------------- the proposals --

def test_proposal_validation(env, monkeypatch):
    e = env
    p = e["p"]
    a, b = apts(e)
    JP.add_comment(p, "C1", "too narrow", apt=a)
    JP.add_comment(p, "C2", "old one", apt=a, status="archived")

    def probs(**kw):
        return J.validate_proposal(p, JP.proposal(**kw))[1]

    assert probs(apartments=[a, {"id": b, "start": "new"}], comments=["C1"]) == []
    assert any("F9-99 is not an apartment of subdivision S1" in x for x in probs(apartments=["F9-99"]))
    assert any("cannot be adapted: the project has no job J7" in x for x in probs(apartments=[{"id": a, "start": f"J7/{a}/A"}]))
    assert any("has no accepted design to adapt" in x for x in probs(apartments=[{"id": a, "start": "accepted"}]))
    assert any("has no design to differ from" in x for x in probs(apartments=[{"id": a, "start": "differ"}]))
    assert any("start must be new, differ, accepted" in x for x in probs(apartments=[{"id": a, "start": "old"}]))
    assert any("takes only design, archive jobs" in x for x in probs(kind="research", agent="codex", model=None))
    assert any("model 'gpt-9' is not offered" in x for x in probs(apartments=[a], model="gpt-9"))
    assert any("agent 'nobody' is not known" in x for x in probs(apartments=[a], agent="nobody"))
    assert any("comment C2 is archived" in x for x in probs(apartments=[a], comments=["C2"]))
    assert any("comment 'C9' does not exist" in x for x in probs(apartments=[a], comments=["C9"]))
    assert any("the summary is empty" in x for x in probs(apartments=[a], summary=" "))
    assert any("the instructions are empty" in x for x in probs(apartments=[a], instructions=""))
    assert any("kind must be one of" in x for x in probs(kind="paint", apartments=[a]))
    assert any("a brief job takes no apartments" in x for x in probs(kind="brief", apartments=[a]))
    assert any("needs at least one apartment" in x for x in probs(kind="design", apartments=[]))
    assert any("listed twice" in x for x in probs(apartments=[a, a]))
    assert probs(kind="analytics", apartments=[]) == [] and probs(kind="research") == [] and probs(kind="brief") == []
    # floors count from 1, as in the ids; listed apartments keep their start
    doc, pr = J.validate_proposal(p, JP.proposal(apartments=[{"id": a, "start": "new"}], floors=[1]))
    on1 = [x["id"] for x in e["t2core"]["apartments"] if x["floor"] == 0]
    assert pr == [] and [x["id"] for x in doc["apartments"]] == [a] + [x for x in on1 if x != a] and all(x["start"] == "new" for x in doc["apartments"])
    assert any("floor 9 has no apartment" in x for x in probs(floors=[9]))
    monkeypatch.setattr(J, "MAX_APTS", 3)
    assert any("at most 3 apartments" in x for x in probs(floors=[1]))
    # the record: the suggested agent, no review unless asked for (DP25), the title from the summary when none is given
    doc, pr = J.validate_proposal(p, JP.proposal(apartments=[a], title="", summary="Wider bedrooms. And more.", model=None))
    assert pr == [] and doc["title"] == "Wider bedrooms." and doc["review"] is False
    assert J.validate_proposal(p, JP.proposal(apartments=[a], review=True, review_because="Please have a second agent review the designs."))[0]["review"] is True
    assert "review must be true or false" in probs(review="yes")
    # its effort (AP25) is None here: the shared fake list names no levels (test_studio_effort.py has them)
    assert doc["suggested"] == {"agent": "claude-code", "model": "opus", "effort": None, "why": "a careful agent"} and doc["subdivision"] == "S1"


def test_add_proposal_and_supersedes(env, inproc):
    e = env
    p = e["p"]
    a = apts(e, 1)[0]
    j1 = propose(p, apartments=[a])
    assert j1 == "J1" and view(p, j1)["state"] == "proposed" and view(p, j1)["turn"] == 1
    j2 = propose(p, apartments=[a], supersedes=j1)
    v1 = view(p, j1)
    assert v1["state"] == "dismissed" and v1["dismissed"]["why"] == f"replaced by {j2}"
    ok("job_confirm", {"folder": str(p), "job": j2})
    doc, pr = J.validate_proposal(p, JP.proposal(apartments=[a], supersedes=j2))
    assert any(f"{j2} is no longer a proposal (waiting)" in x for x in pr)


def test_confirm_with_another_agent_codex_and_inputs_frozen(env, inproc):
    e = env
    p = e["p"]
    a, b = apts(e)
    JP.add_comment(p, "C1", "the entrance is too narrow", apt=a)
    j1 = propose(p, apartments=[a, b], comments=["C1"], instructions="Bedrooms to the courtyard, the architect said.")
    r = ok("job_confirm", {"folder": str(p), "job": j1, "model": "sonnet"})
    assert r["state"] == "waiting" and r["agent"]["name"] == "claude-code" and r["agent"]["model"] == "opus"   # R9: a design runs on Opus
    assert r["agent_label"] == "Claude Opus" and r["suggested"]["model"] == "opus"
    d = J.job_dir(p, j1)
    job = json.loads((d / "job.json").read_text(encoding="utf-8"))
    assert job["confirmed"]["codex"] is False and job["limits"]["agent_min"] == 90 and job["limits"]["max_checks"] == 5
    assert [x["outline_key"] for x in job["apartments"]] and all(len(x["outline_key"]) == 16 for x in job["apartments"])
    # the inputs are frozen: a brief edit after confirm does not reach the job
    before = (p / "brief" / "criteria.md").read_text(encoding="utf-8")
    assert (d / "agent" / "design" / "criteria.md").read_text(encoding="utf-8") == before
    (p / "brief" / "criteria.md").write_text(before.replace("- [x]", "- [ ]", 1), encoding="utf-8")
    assert (d / "agent" / "design" / "criteria.md").read_text(encoding="utf-8") == before
    assert (d / "agent" / "apts" / a / "design" / "criteria.md").read_text(encoding="utf-8") == before
    msg = (d / "agent" / "MESSAGE.md").read_text(encoding="utf-8")
    assert "Bedrooms to the courtyard, the architect said." in msg and 'C1 at ' in msg and "the entrance is too narrow" in msg
    prompt = (d / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert f"- {a} (brief id S1-{a}" in prompt and "a new plan." in prompt and "{{" not in prompt
    # a second confirm is refused; Codex asks a second time (409), then runs with the confirmation
    assert call("job_confirm", {"folder": str(p), "job": j1})[0] == 400
    j2 = propose(p, apartments=[a])
    st, r = call("job_confirm", {"folder": str(p), "job": j2, "agent": "codex"})
    assert st == 409 and r["needs_confirmation"] is True and view(p, j2)["state"] == "proposed"
    r = ok("job_confirm", {"folder": str(p), "job": j2, "agent": "codex", "confirm": True})
    assert r["state"] == "waiting" and r["agent"] == dict(r["agent"], name="codex", model="fake-astra")
    assert json.loads((J.job_dir(p, j2) / "job.json").read_text(encoding="utf-8"))["confirmed"]["codex"] is True
    j3 = propose(p, kind="research")
    st, r = call("job_confirm", {"folder": str(p), "job": j3, "agent": "codex", "confirm": True})
    assert st == 400 and "takes only design, archive jobs" in r["error"]
    st, r = call("job_confirm", {"folder": str(p), "job": j3, "model": "gpt-9"})
    assert st == 400 and "not offered" in r["error"]


# ----------------------------------------------------------------------------------------------------- the queue --

def test_queue_limit_and_order_over_two_projects(env, t2core):
    e = env
    p1 = e["p"]
    p2 = JP.make_project(e["tmp"] / "p2", t2core, "Second")
    e["projects"].append(p2)
    assert ok("job_limit", {"limit": 3}) == {"limit": 3}
    order = []
    for p in (p1, p2, p1, p2, p1):
        order.append((p, held(p)[0]))
    running = order[:3]
    for p, jid in running:
        pid_of(e, p, jid)
    JP.wait(lambda: all(view(p, j)["state"] == "working" for p, j in running), 60)
    (p4, j4), (p5, j5) = order[3], order[4]
    assert view(p4, j4)["state"] == "waiting" and view(p4, j4)["position"] == 1
    assert view(p5, j5)["state"] == "waiting" and view(p5, j5)["position"] == 2
    q = ok("jobs", {"folder": str(p1)})["queue"]
    assert q == {"limit": 3, "running": 3, "waiting": 2}
    assert ok("job_limit", {"limit": 4}) == {"limit": 4}
    pid_of(e, p4, j4)
    assert view(p5, j5)["position"] == 1
    assert call("job_limit", {"limit": 0})[0] == 400 and call("job_limit", {"limit": 13})[0] == 400
    p, jid = order[0]
    (e["release"] / f"{p.name}-{jid}").write_text("go")
    JP.wait(lambda: view(p, jid)["state"] == "done", 120)
    pid_of(e, p5, j5)
    (e["release"] / "all").write_text("go")
    for p, jid in order:
        JP.wait(lambda: view(p, jid)["state"] in FINAL, 120)
        assert view(p, jid)["state"] == "done", view(p, jid)
    ok("job_limit", {"limit": 3})


def test_stop_of_a_waiting_and_of_a_running_job(env):
    e = env
    p = e["p"]
    ok("job_limit", {"limit": 2})
    ja, jc, jb = held(p, 3)
    pa, pc = pid_of(e, p, ja), pid_of(e, p, jc)
    JP.wait(lambda: view(p, ja)["state"] == "working" and view(p, jc)["state"] == "working", 60)
    assert view(p, jb)["state"] == "waiting"
    r = ok("job_stop", {"folder": str(p), "job": jb})
    assert r["state"] == "stopped" and r["error"] == "stopped before it started"
    st_a = json.loads((J.job_dir(p, ja) / "status.json").read_text(encoding="utf-8"))
    runner_a = st_a["runner"]["pid"]
    r = ok("job_stop", {"folder": str(p), "job": ja})
    assert r.get("stopping") is True
    JP.wait(lambda: view(p, ja)["state"] == "stopped", 60)
    JP.wait(lambda: not alive(pa) and not alive(runner_a), 30)
    assert alive(pc)                                            # the other job's agent goes on
    assert view(p, jc)["state"] == "working"
    assert not (e["release"] / f"{p.name}-{jb}.pid").exists()   # the waiting job never started
    assert call("job_stop", {"folder": str(p), "job": ja})[1]["state"] == "stopped"     # stopping a stopped job: no change
    (e["release"] / f"{p.name}-{jc}").write_text("go")
    JP.wait(lambda: view(p, jc)["state"] == "done", 120)
    ok("job_limit", {"limit": 3})


def test_adoption_after_a_simulated_restart(env, monkeypatch):
    e = env
    p = e["p"]
    ok("job_limit", {"limit": 2})
    ja, jb, jc = held(p, 3)
    pid_of(e, p, ja)
    pid_of(e, p, jb)
    JP.wait(lambda: view(p, ja)["state"] == "working" and view(p, jb)["state"] == "working", 60)
    assert view(p, jc)["state"] == "waiting"
    # a fourth job whose runner died while no server watched it
    jd = propose(p, kind="research")
    dead = subprocess.Popen([sys.executable, "-c", "pass"])
    dead.wait()
    Q.set_status(J.job_dir(p, jd), "working", runner={"pid": dead.pid, "create_time": 1.0}, started=J.now())
    # the server ends (its queue forgets everything; the runners go on) and a new one starts
    old = J.QUEUE
    old.close()
    new = Q.Queue(limit=2)
    monkeypatch.setattr(J, "QUEUE", new)
    q = ok("jobs", {"folder": str(p)})["queue"]
    assert q == {"limit": 2, "running": 2, "waiting": 1}
    assert view(p, jd)["state"] == "failed" and "not watching" in view(p, jd)["error"]
    assert view(p, jc)["state"] == "waiting" and view(p, jc)["position"] == 1
    (e["release"] / f"{p.name}-{ja}").write_text("go")
    JP.wait(lambda: view(p, ja)["state"] == "done", 120)
    pid_of(e, p, jc)                                            # the waiting job got the free slot
    (e["release"] / "all").write_text("go")
    for jid in (jb, jc):
        JP.wait(lambda: view(p, jid)["state"] in FINAL, 120)
        assert view(p, jid)["state"] == "done"
    for r in old.running.values():
        r["proc"].wait(timeout=30)
        r["fh"].close()
    ok("job_limit", {"limit": 3})


def test_dismiss_and_refusals(env, inproc):
    e = env
    p = e["p"]
    a = apts(e, 1)[0]
    j1, j2 = propose(p, apartments=[a]), propose(p, apartments=[a])
    r = ok("job_dismiss", {"folder": str(p), "job": j1})
    assert r["state"] == "dismissed" and r["dismissed"]["why"] == "dismissed by the architect"
    assert call("job_confirm", {"folder": str(p), "job": j1})[0] == 400
    assert call("job_stop", {"folder": str(p), "job": j2})[0] == 400          # a proposal is dismissed, not stopped
    ok("job_confirm", {"folder": str(p), "job": j2})
    assert call("job_dismiss", {"folder": str(p), "job": j2})[0] == 400       # a confirmed job is stopped, not dismissed
    assert call("job_dismiss", {"folder": str(p), "job": "J99"})[0] == 400
    assert call("job_dismiss", {"folder": str(p), "job": "../x"})[0] == 400


# ---------------------------------------------------------------------------------------------------- the accept --

def test_accept_history_going_back_outdated_comments_and_fits(env, inproc):
    e = env
    p = e["p"]
    a, b = apts(e)
    j1 = propose(p, apartments=[a, b], review=False)
    j2 = propose(p, kind="archive", apartments=[a], review=False, instructions="FAKE:candidates")
    j4 = propose(p, apartments=[b], review=False)
    for jid in (j1, j2):
        ok("job_confirm", {"folder": str(p), "job": jid})
        assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    st, r = call("accept", {"folder": str(p), "proposals": [f"{j4}/{b}/A"]})
    assert st == 400 and "has not ended done" in r["error"]
    r = ok("accept", {"folder": str(p), "job": j1, "all": True})
    assert r["apartments"][a]["accepted"]["proposal"] == f"{j1}/{a}/A" and r["apartments"][b]["accepted"]["proposal"] == f"{j1}/{b}/A"
    # a design that adapts the accepted one; then accepting it outdates the comment on the old design
    JP.add_comment(p, "C1", "living room too small", apt=a, design=f"{j1}/{a}/A")
    JP.add_comment(p, "C2", "nice", apt=b, design=f"{j1}/{b}/A")
    j3 = propose(p, apartments=[{"id": a, "start": "accepted"}], review=False, instructions="Make the living room larger.")
    ok("job_confirm", {"folder": str(p), "job": j3})
    brief = json.loads((J.job_dir(p, j3) / "agent" / "apts" / a / "brief.json").read_text(encoding="utf-8"))
    assert [(x["name"], x["role"]) for x in brief["existing_designs"]] == [("J1-A", "adapt")]
    assert (J.job_dir(p, j3) / "agent" / "apts" / a / "existing" / "J1-A.layout.json").is_file()
    assert "adapt the architect's accepted design `J1-A`" in (J.job_dir(p, j3) / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert R.run_job(J.job_dir(p, j3))["state"] == "done"
    assert json.loads(J.plan_path(p, f"{j3}/{a}/A").read_text(encoding="utf-8"))["adapted_from"] == "J1-A"
    r = ok("accept", {"folder": str(p), "proposals": [f"{j3}/{a}/A"]})
    e_a = r["apartments"][a]
    assert e_a["accepted"]["proposal"] == f"{j3}/{a}/A" and [h["proposal"] for h in e_a["history"]] == [f"{j1}/{a}/A"]
    assert e_a["history"][0]["until"]
    cs = {c["id"]: c for c in ok("comments", {"folder": str(p), "archived": True})["comments"]}
    assert cs["C1"]["status"] == "outdated" and cs["C2"]["status"] == "open"
    # going back is accepting again
    r = ok("accept", {"folder": str(p), "proposals": [f"{j1}/{a}/A"]})
    assert r["apartments"][a]["accepted"]["proposal"] == f"{j1}/{a}/A"
    assert [h["proposal"] for h in r["apartments"][a]["history"]] == [f"{j1}/{a}/A", f"{j3}/{a}/A"]
    # candidates: accept all refused, one of them accepted; two plans of one apartment refused
    st, r = call("accept", {"folder": str(p), "job": j2, "all": True})
    assert st == 400 and "candidates" in r["error"]
    st, r = call("accept", {"folder": str(p), "proposals": [f"{j2}/{a}/A", f"{j2}/{a}/B"]})
    assert st == 400 and "two plans of" in r["error"]
    ok("accept", {"folder": str(p), "proposals": [f"{j2}/{a}/B"]})
    # starts that need designs are valid now
    assert J.validate_proposal(p, JP.proposal(apartments=[{"id": a, "start": "differ"}, {"id": b, "start": "accepted"}]))[1] == []
    assert J.validate_proposal(p, JP.proposal(apartments=[{"id": a, "start": f"{j2}/{a}/C"}]))[1] == []
    pr = J.validate_proposal(p, JP.proposal(apartments=[{"id": b, "start": f"{j2}/{a}/C"}]))[1]
    assert any(f"is a plan of {a}, not of {b}" in x for x in pr)
    # the designs route: accepted with its drawing, fits, history, proposals, working
    ds = ok("designs", {"folder": str(p)})["apartments"]
    assert ds[a]["accepted"]["proposal"] == f"{j2}/{a}/B" and ds[a]["drawing"]["placed"] and ds[a]["fits"] is True
    assert len(ds[a]["outline_key"]) == 16 and ds[a]["outline_key"] == ds[a]["accepted"]["outline_key"]
    assert [x["id"] for x in ds[a]["proposals"]] == [f"{j1}/{a}/A", f"{j2}/{a}/A", f"{j2}/{a}/B", f"{j2}/{a}/C", f"{j3}/{a}/A"]
    assert [x["accepted"] for x in ds[a]["proposals"]] == [False, False, True, False, False]
    assert ds[b]["accepted"]["furniture_score"] is not None and ds[b]["accepted"]["valid"] is not None
    # an outline changed by hand: the accepted design no longer fits (step 2 draws it faded)
    bf = p / "subdivisions" / "S1" / "apartments" / b / "brief.json"
    bb = json.loads(bf.read_text(encoding="utf-8"))
    bb["edges"] = bb["edges"][:-1]
    bf.write_text(json.dumps(bb), encoding="utf-8")
    ds = ok("designs", {"folder": str(p)})["apartments"]
    assert ds[b]["fits"] is False and ds[a]["fits"] is True
    ev = " ".join(J.events_since(p, None))
    assert f"The architect accepted {j3}/{a}/A." in ev and f"The architect accepted {j2}/{a}/B." in ev


def test_accept_brief_with_a_conflict(env, inproc, monkeypatch):
    e = env
    p = e["p"]
    jid = propose(p, kind="brief", instructions="Courtyard bedrooms.")
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    ch = json.loads((J.job_dir(p, jid) / "result" / "brief_changes.json").read_text(encoding="utf-8"))["changes"]
    num = next(c for c in ch if c["change"] == "number")
    # The architect changes that line by hand after the job started: it becomes a conflict
    f = p / "brief" / "criteria.md"
    text = f.read_text(encoding="utf-8")
    assert num["before"] in text
    f.write_text(text.replace(num["before"], num["before"] + " Changed by hand.", 1), encoding="utf-8")
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    conf = [x for x in sh["result"]["lines"] if x["conflict"]]
    assert [(x["file"], x["id"]) for x in conf] == [("criteria", num["id"])]
    monkeypatch.setattr("stc_studio.chat.busy", lambda p_: True)
    st, r = call("accept_brief", {"folder": str(p), "job": jid, "lines": "all"})
    assert st == 400 and "orchestrator" in r["error"]
    monkeypatch.setattr("stc_studio.chat.busy", lambda p_: False)
    st, r = call("accept_brief", {"folder": str(p), "job": jid, "lines": ["criteria:nonexistent"]})
    assert st == 400 and "changed no line" in r["error"]
    r = ok("accept_brief", {"folder": str(p), "job": jid, "lines": "all"})
    assert [(c["file"], c["id"]) for c in r["conflicts"]] == [("criteria", num["id"])]
    assert len(r["applied"]) == len(ch) - 1
    now = (p / "brief" / "criteria.md").read_text(encoding="utf-8")
    assert "Every bedroom of F1-01 faces the courtyard." in now and (num["before"] + " Changed by hand.") in now
    removed = next(c for c in ch if c["change"] == "removed")
    assert removed["before"] not in (p / "brief" / "goals.md").read_text(encoding="utf-8")
    assert list((p / "brief" / ".history").iterdir())
    acc = json.loads((J.job_dir(p, jid) / "accept.json").read_text(encoding="utf-8"))
    assert len(acc["accepts"]) == 1 and acc["accepts"][0]["conflicts"][0]["line"] == f"criteria:{num['id']}"
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert sum(1 for x in sh["result"]["lines"] if x["accepted"]) == len(ch) - 1
    assert f"The architect accepted {len(ch) - 1} brief change(s) of {jid}; 1 not applied" in " ".join(J.events_since(p, None))
    d = propose(p, apartments=apts(e, 1))
    st, r = call("accept_brief", {"folder": str(p), "job": d, "lines": "all"})
    assert st == 400 and "not a brief job" in r["error"]


# ----------------------------------------------------------------------------------------- for the orchestrator --

def test_events_option_cards_comments_used_and_the_view(env, inproc):
    e = env
    p = e["p"]
    a = apts(e, 1)[0]
    JP.add_comment(p, "C1", "brighter please", apt=a)
    t0 = J.now()
    j1 = propose(p, apartments=[a], comments=["C1"], review=False, instructions="FAKE:options")
    j2 = propose(p, kind="research")
    ok("job_dismiss", {"folder": str(p), "job": j2})
    ok("job_confirm", {"folder": str(p), "job": j1})
    assert R.run_job(J.job_dir(p, j1))["state"] == "done"
    cs = {c["id"]: c for c in ok("comments", {"folder": str(p), "archived": True})["comments"]}
    assert cs["C1"]["status"] == "open"                      # not yet: the server settles a job at its next jobs call
    ok("jobs", {"folder": str(p)})
    cs = {c["id"]: c for c in ok("comments", {"folder": str(p), "archived": True})["comments"]}
    assert cs["C1"]["status"] == "used" and cs["C1"]["used_by"] == j1
    ev = J.events_since(p, None)
    assert f"The architect confirmed {j1} (Claude Opus)." in ev and f"{j2} dismissed (dismissed by the architect)." in ev
    done = next(x for x in ev if x.startswith(f"{j1} done"))
    assert f"proposals {j1}/{a}/A" in done and 'asks the architect: "Which entrance do you prefer?"' in done
    assert J.events_since(p, "2999-01-01T00:00:00") == []
    assert all(x >= t0 for x in [json.loads((J.job_dir(p, j1) / "status.json").read_text(encoding="utf-8"))["finished"]])
    cards = J.option_cards(p)
    assert [c["card"] for c in cards] == [j1] and [o["key"] for o in cards[0]["options"]] == ["A", "B"]
    v = e["tmp"] / "view"
    J.write_view(p, v)
    md = (v / "jobs.md").read_text(encoding="utf-8")
    assert f"**{j1}** design, done" in md and f"**{j2}** research, dismissed" in md and "Claude Opus" in md
    rep = v / "jobs" / j1 / "report.json"
    assert rep.is_file() and (v / "jobs" / j1 / "plans" / a / "A.png").is_file() and (v / "jobs" / j1 / "options.json").is_file()
    m0 = rep.stat().st_mtime_ns
    J.write_view(p, v)
    assert rep.stat().st_mtime_ns == m0                      # copied only when its source changed


def test_every_route_answers_an_empty_call_below_500(env):
    for name in ("jobs", "job_confirm", "job_dismiss", "job_stop", "job_limit", "job_sheet", "designs", "accept", "accept_brief"):
        st, r = call(name, None)
        assert st == 400, (name, st, r)
    st, r = call("job_picture", None, method="GET")
    assert st == 400, r
    st, r = call("job_sheet", {"folder": str(env["p"]), "job": "J1"})
    assert st == 400 and "no job J1" in r["error"]
