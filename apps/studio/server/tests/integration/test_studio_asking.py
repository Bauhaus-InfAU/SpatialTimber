"""A job agent asks the architect and goes on (decision AP19; T018, H048): the agent writes `question.json` and
ends its turn; the runner records the question with the agent's session id and the job waits for the architect ("asking"),
holding no place in the queue; the architect answers on the job's card (`job_answer`) or in the chat, where the orchestrator
passes their answer on through the desk tool; the job is queued again and its runner resumes the same agent conversation
(`--resume <session>`) with the answer as the next message; then the job goes on to its measures as usual (no review by
default, decision DP25). Two questions,
the limit of five, a stop while it waits, a server restart while it waits, the queue place freed while it waits, an agent
without a session (Codex) that cannot ask, activity, times and cost across the pause.

Only the fake job agent (`studio_fakes/fake_job_agent.py`, tokens `FAKE:ask`, `ask-twice`, `ask-always`) and the fake
orchestrator (behaviours `reply`, `answer`) are started, through the adapter paths. No real agent is called. The fake
keeps its "conversation" in `$FAKE_JOB_SESSIONS/<session>.json`: a context marker made in its first run comes back only
when the run is resumed with the same session id. Projects are laid out from option 0 of the T2-core test building's export (read
only) in temporary folders.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import chat as CH
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
FINAL = ("done", "failed", "stopped")
ORCH = Path(__file__).with_name("studio_fakes") / "fake_orchestrator.py"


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
    monkeypatch.setenv("FAKE_JOB_SESSIONS", str(tmp_path / "sessions"))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    p = JP.make_project(tmp_path / "p1", t2core)
    q = Q.Queue()                       # this test's own queue (a fresh server)
    monkeypatch.setattr(J, "QUEUE", q)
    e = {"p": p, "tmp": tmp_path, "release": release, "record": tmp_path / "record.jsonl", "sessions": tmp_path / "sessions",
         "t2core": t2core, "queues": [q]}
    yield e
    (release / "all").write_text("go")
    try:
        for qq in e["queues"]:
            JP.wait(lambda: not qq.running and not qq.adopted, 120)
    finally:
        for qq in e["queues"]:
            qq.close()


@pytest.fixture
def inproc(monkeypatch):
    """Confirmed and answered jobs are not started by the queue; the test runs them with `runner.run_job` in this process."""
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


def view(p, jid) -> dict:
    return next(x for x in ok("jobs", {"folder": str(p)})["jobs"] if x["id"] == jid)


def records(e, jid=None) -> list[dict]:
    f = e["record"]
    rec = [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()] if f.is_file() else []
    return [r for r in rec if jid is None or r["job"] == jid]


def arg(argv, name):
    return argv[argv.index(name) + 1] if name in argv else None


def history(p, jid) -> list[str]:
    st = json.loads((J.job_dir(p, jid) / "status.json").read_text(encoding="utf-8"))
    return [h["state"] for h in st["history"]]


def report(p, jid) -> dict:
    return json.loads((J.job_dir(p, jid) / "result" / "report.json").read_text(encoding="utf-8"))


def pid_of(e, p, jid, timeout=60) -> int:
    f = e["release"] / f"{Path(p).name}-{jid}.pid"
    JP.wait(lambda: f.is_file() and f.read_text().strip(), timeout)
    return int(f.read_text().strip())


# ------------------------------------------------------------------------------------------- ask, wait, answer --

def test_ask_answer_on_the_card_and_resume_the_same_conversation(env, inproc):
    e = env
    p = e["p"]
    a = [x["id"] for x in e["t2core"]["apartments"]][1]
    jid = propose(p, kind="archive", apartments=[a], instructions="FAKE:ask Show me the candidates first.")
    ok("job_confirm", {"folder": str(p), "job": jid})
    d = J.job_dir(p, jid)
    job = json.loads((d / "job.json").read_text(encoding="utf-8"))
    assert job["can_ask"] is True
    prompt = (d / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert "write `question.json` (job_protocol.md section 6) and end your turn" in prompt and "At most 5 questions" in prompt
    assert "## 6. `question.json`" in (d / "agent" / "job_protocol.md").read_text(encoding="utf-8")
    # the agent asks: the job waits for the architect, no process runs
    st = R.run_job(d)
    assert st["state"] == "asking" and st["question"] == 1 and st["child"] is None
    r1 = records(e, jid)
    assert [x["role"] for x in r1] == ["agent"]
    sid = arg(r1[0]["argv"], "--session-id")
    assert sid and "--resume" not in r1[0]["argv"] and "--no-session-persistence" not in r1[0]["argv"]
    assert not (d / "agent" / "question.json").exists() and (d / "logs" / "question-1.json").is_file()
    qs = json.loads((d / "questions.json").read_text(encoding="utf-8"))["questions"]
    assert len(qs) == 1 and qs[0]["session"] == sid and qs[0]["answer"] is None and qs[0]["then"].startswith("A or B")
    v = view(p, jid)
    assert v["state"] == "asking" and v["activity"] == f"waiting for your answer: Which candidate should I adapt for {jid}?"
    assert v["position"] is None and v["tokens"] is None and v["cost_usd"] == pytest.approx(0.03)
    assert v["asking_s"] is not None and v["seconds"] is not None
    q = v["question"]
    assert q["n"] == 1 and [o["key"] for o in q["options"]] == ["A", "B"] and "session" not in q
    assert q["options"][0]["picture"] == "questions/Q1/A.png" and "job_picture" in q["options"][0]["picture_url"]
    assert q["options"][1]["picture_url"] is None
    assert call("job_picture", method="GET", query={"folder": str(p), "job": jid, "path": "questions/Q1/A.png"})[0] == 200
    # the orchestrator sees it: events, the prompt line, the view
    ev = " ".join(J.events_since(p, None))
    assert f"{jid} asks the architect (question 1): \"Which candidate should I adapt for {jid}?\" Options: A \"Candidate with a hall\"" in ev
    line = J.open_questions_text(p)
    assert line.startswith("Jobs waiting for the architect's answer") and f"{jid} (question 1)" in line and "answer verb" in line
    vd = e["tmp"] / "view"
    J.write_view(p, vd)
    md = (vd / "jobs.md").read_text(encoding="utf-8")
    assert f"**{jid}** archive, asking" in md and "Question 1: \"Which candidate" in md and "Waits for the architect's answer." in md
    assert (vd / "jobs" / jid / "questions.json").is_file() and (vd / "jobs" / jid / "questions" / "Q1" / "A.png").is_file()
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert sh["head"]["state"] == "asking" and sh["head"]["running"] is True and [x["n"] for x in sh["questions"]] == [1]
    # refused answers
    st_, r = call("job_answer", {"folder": str(p), "job": jid, "key": "C"})
    assert st_ == 400 and "has no option 'C'" in r["error"]
    st_, r = call("job_answer", {"folder": str(p), "job": jid, "text": "  "})
    assert st_ == 400 and "give a choice (key) or the architect's words (text)" in r["error"]
    # The architect answers on the card: the job is queued again
    r = ok("job_answer", {"folder": str(p), "job": jid, "key": "B", "text": "keep the kitchen open"})
    assert r["state"] == "waiting" and r["question"] is None
    st_, r = call("job_answer", {"folder": str(p), "job": jid, "key": "A"})
    assert st_ == 400 and "does not wait for an answer" in r["error"]
    # its turn comes: the same conversation goes on, then the measures as usual (no reviewer by default, DP25)
    st = R.run_job(d)
    assert st["state"] == "done", st
    r2 = records(e, jid)
    assert [x["role"] for x in r2] == ["agent", "agent"]
    assert arg(r2[1]["argv"], "--resume") == sid and "--session-id" not in r2[1]["argv"]
    assert Path(r2[1]["cwd"]).resolve() == (d / "agent").resolve()
    mem = json.loads((e["sessions"] / f"{sid}.json").read_text(encoding="utf-8"))
    worked = report(p, jid)["worked"]
    assert f"context marker {mem['marker']}" in worked and mem["marker"].startswith(f"ctx-{jid}-")
    got = next(x for x in worked if x.startswith("received: "))
    assert "The architect answered your question 1" in got and "Their choice: B (\"Candidate with an open kitchen\")" in got
    assert "Their words: \"keep the kitchen open\"" in got and "You may ask 4 more questions" in got
    run = json.loads((d / "run.json").read_text(encoding="utf-8"))
    assert list(run["steps"]) == ["agent", "agent.2"] and run["steps"]["agent.2"]["resumed"] is True
    assert run["steps"]["agent.2"]["session"] == sid and run["steps"]["agent.2"]["log"] == "agent.2.log"
    assert run["summary"]["questions"] == 1 and run["summary"]["plans"] == 1
    assert history(p, jid) == ["waiting", "working", "asking", "waiting", "working", "measuring", "done"]
    qs = json.loads((d / "questions.json").read_text(encoding="utf-8"))["questions"]
    assert qs[0]["answer"]["via"] == "card" and qs[0]["answer"]["key"] == "B" and qs[0]["resumed"]
    v = view(p, jid)
    assert v["cost_usd"] == pytest.approx(0.15) and v["proposals"] == [f"{jid}/{a}/A"] and v["question"] is None
    assert v["asking_s"] is not None and len(v["questions"]) == 1
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert sh["head"]["cost"]["agent"] == pytest.approx(0.15) and sh["head"]["cost"]["reviewer"] is None
    assert sh["questions"][0]["answer"]["text"] == "keep the kitchen open" and "questions/Q1/A.png" not in sh["result"].get("pictures", [])
    ev = " ".join(J.events_since(p, None))
    assert f"The architect answered question 1 of {jid} on its card: B (\"Candidate with an open kitchen\") \"keep the kitchen open\"" in ev
    assert J.open_questions_text(p) is None


def test_two_questions_and_the_limit_of_five(env, inproc):
    e = env
    p = e["p"]
    j1 = propose(p, kind="research", instructions="FAKE:ask-twice")
    ok("job_confirm", {"folder": str(p), "job": j1})
    d = J.job_dir(p, j1)
    assert R.run_job(d)["state"] == "asking"
    ok("job_answer", {"folder": str(p), "job": j1, "key": "A"})
    st = R.run_job(d)
    assert st["state"] == "asking" and st["question"] == 2
    q2 = view(p, j1)["question"]
    assert q2["n"] == 2 and q2["options"] == []
    st_, r = call("job_answer", {"folder": str(p), "job": j1, "key": "A"})
    assert st_ == 400 and "has no options; answer in words" in r["error"]
    ok("job_answer", {"folder": str(p), "job": j1, "text": "nothing else"})
    assert R.run_job(d)["state"] == "done"
    rec = [x for x in records(e, j1) if x["role"] == "agent"]
    sid = arg(rec[0]["argv"], "--session-id")
    assert [arg(x["argv"], "--resume") for x in rec] == [None, sid, sid]
    got = [x for x in report(p, j1)["worked"] if x.startswith("received: ")]
    assert len(got) == 2 and "Their choice: A" in got[0] and "You may ask 4 more questions" in got[0]
    assert "Their words: \"nothing else\"" in got[1] and "You may ask 3 more questions" in got[1]
    assert history(p, j1).count("asking") == 2
    # an agent that keeps asking: five questions are asked, the sixth is dropped and the job ends
    j2 = propose(p, kind="research", instructions="FAKE:ask-always")
    ok("job_confirm", {"folder": str(p), "job": j2})
    d2 = J.job_dir(p, j2)
    for k in range(1, 6):
        st = R.run_job(d2)
        assert st["state"] == "asking" and st["question"] == k
        ok("job_answer", {"folder": str(p), "job": j2, "text": f"go on {k}"})
    st = R.run_job(d2)
    assert st["state"] == "done", st
    run = json.loads((d2 / "run.json").read_text(encoding="utf-8"))
    assert list(run["steps"]) == ["agent"] + [f"agent.{k}" for k in range(2, 7)]
    assert any("at most 5 questions, and this was question 6" in x for x in run["problems"])
    assert len(json.loads((d2 / "questions.json").read_text(encoding="utf-8"))["questions"]) == 5
    assert (d2 / "logs" / "question-6.json").is_file() and not (d2 / "agent" / "question.json").exists()
    last = json.loads((e["sessions"] / f"{arg(records(e, j2)[0]['argv'], '--session-id')}.json").read_text(encoding="utf-8"))
    assert "You have no questions left in this job" in last["received"][-1]


def test_stop_while_waiting_ends_the_job(env, inproc):
    e = env
    p = e["p"]
    jid = propose(p, kind="research", instructions="FAKE:ask")
    ok("job_confirm", {"folder": str(p), "job": jid})
    d = J.job_dir(p, jid)
    assert R.run_job(d)["state"] == "asking"
    r = ok("job_stop", {"folder": str(p), "job": jid})
    assert r["state"] == "stopped" and r["error"] == "stopped while it waited for your answer" and not r.get("stopping")
    run = json.loads((d / "run.json").read_text(encoding="utf-8"))
    assert run["summary"]["questions"] == 1 and run["finished"]
    st_, r = call("job_answer", {"folder": str(p), "job": jid, "key": "A"})
    assert st_ == 400 and f"{jid} is stopped" in r["error"]
    assert f"{jid} stopped." in J.events_since(p, None) and J.open_questions_text(p) is None
    assert [x["role"] for x in records(e, jid)] == ["agent"]


def test_an_agent_without_a_session_cannot_ask(env, inproc):
    e = env
    p = e["p"]
    a = [x["id"] for x in e["t2core"]["apartments"]][1]
    jid = propose(p, apartments=[a], agent="codex", model=None, review=False, instructions="FAKE:ask")
    ok("job_confirm", {"folder": str(p), "job": jid, "confirm": True})
    d = J.job_dir(p, jid)
    assert json.loads((d / "job.json").read_text(encoding="utf-8"))["can_ask"] is False
    prompt = (d / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert "This job cannot stop to ask the architect" in prompt and "write `question.json`" not in prompt
    st = R.run_job(d)
    assert st["state"] == "done"
    run = json.loads((d / "run.json").read_text(encoding="utf-8"))
    assert any("cannot be resumed, so it cannot ask the architect" in x for x in run["problems"])
    assert not (d / "questions.json").exists() and "--session-id" not in records(e, jid)[0]["argv"]


# ---------------------------------------------------------------------------------------------------- the queue --

def test_the_place_in_the_queue_is_free_while_it_waits(env):
    e = env
    p = e["p"]
    assert ok("job_limit", {"limit": 1}) == {"limit": 1}
    try:
        ja = propose(p, kind="research", instructions="FAKE:ask")
        ok("job_confirm", {"folder": str(p), "job": ja})
        JP.wait(lambda: view(p, ja)["state"] == "asking", 90)
        jb = propose(p, kind="research", instructions="FAKE:hold")
        ok("job_confirm", {"folder": str(p), "job": jb})
        pid_of(e, p, jb)                                     # B started while A waits for the architect: A holds no place
        JP.wait(lambda: view(p, jb)["state"] == "working", 60)
        assert ok("jobs", {"folder": str(p)})["queue"] == {"limit": 1, "running": 1, "waiting": 0}
        r = ok("job_answer", {"folder": str(p), "job": ja, "key": "A"})
        assert r["state"] == "waiting" and r["position"] == 1     # its turn comes when B frees the place
        time.sleep(1.5)
        assert view(p, ja)["state"] == "waiting"
        (e["release"] / f"{p.name}-{jb}").write_text("go")
        JP.wait(lambda: view(p, jb)["state"] in FINAL and view(p, ja)["state"] in FINAL, 120)
        assert view(p, jb)["state"] == "done" and view(p, ja)["state"] == "done"
        rec = [x for x in records(e, ja) if x["role"] == "agent"]
        assert arg(rec[1]["argv"], "--resume") == arg(rec[0]["argv"], "--session-id")
        assert history(p, ja) == ["waiting", "working", "asking", "waiting", "working", "done"]
    finally:
        ok("job_limit", {"limit": 3})


def test_a_server_restart_keeps_a_waiting_job_waiting(env, monkeypatch):
    e = env
    p = e["p"]
    ja = propose(p, kind="research", instructions="FAKE:ask")
    ok("job_confirm", {"folder": str(p), "job": ja})
    JP.wait(lambda: view(p, ja)["state"] == "asking", 90)
    # the server ends (its queue forgets everything) and a new one starts
    old = J.QUEUE
    JP.wait(lambda: not old.running, 60)
    old.close()
    new = Q.Queue()
    e["queues"].append(new)
    monkeypatch.setattr(J, "QUEUE", new)
    assert ok("jobs", {"folder": str(p)})["queue"] == {"limit": 3, "running": 0, "waiting": 0}
    v = view(p, ja)
    assert v["state"] == "asking" and v["error"] is None and v["question"]["n"] == 1
    ok("job_answer", {"folder": str(p), "job": ja, "key": "B"})
    JP.wait(lambda: view(p, ja)["state"] in FINAL, 120)
    assert view(p, ja)["state"] == "done"
    rec = [x for x in records(e, ja) if x["role"] == "agent"]
    assert arg(rec[1]["argv"], "--resume") == arg(rec[0]["argv"], "--session-id")


def test_the_queue_takes_back_a_job_answered_while_its_runner_ended(tmp_path):
    """An answer may come while the runner that set `asking` is still ending: the queue then holds it again when it
    reaps that runner; `asking` itself is a resting state (not failed), for a runner of this server and an adopted one."""
    class Ended:
        returncode = 0

        def poll(self):
            return 0

    class FH:
        def close(self):
            pass

    q = Q.Queue()
    q.limit = 0                                   # nothing is started here
    a, b, c = (tmp_path / "Ja", tmp_path / "Jb", tmp_path / "Jc")
    for x in (a, b, c):
        x.mkdir()
    Q.set_status(a, "waiting")
    Q.set_status(b, "asking")
    Q.set_status(c, "asking")
    q.running = {str(a): {"proc": Ended(), "fh": FH(), "started": Q.now()}, str(b): {"proc": Ended(), "fh": FH(), "started": Q.now()}}
    q.adopted = {str(c): {"pid": 999999, "create_time": 1.0}}
    q.tick()
    assert q.waiting == [str(a)] and not q.running and not q.adopted
    assert Q.read_status(b)["state"] == "asking" and Q.read_status(c)["state"] == "asking"
    q.close()


# ----------------------------------------------------------------------------------------------------- the chat --

@pytest.fixture
def orch(tmp_path, monkeypatch):
    rec = tmp_path / "orch.jsonl"
    lst = {"format": "floorplan-agents@1", "agents": {}}
    for b in ("reply", "answer"):
        lst["agents"][b] = {"kind": "command", "label": f"fake ({b})", "executable": "", "models": ["opus"],
                            "default_model": "opus", "needs_confirmation": False,
                            "argv": ["{python}", str(ORCH), b, "{prompt}", "{model}", "--add-dir", "{brief_dir}"],
                            "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]},
                            "output": "claude-stream-json"}
    f = tmp_path / "orchestrator_agents.json"
    f.write_text(json.dumps(lst), encoding="utf-8")
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENTS", str(f))
    monkeypatch.setenv("FAKE_ORCH_RECORD", str(rec))

    def use(name, **env_):
        monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", name)
        for k, v in env_.items():
            monkeypatch.setenv(k, v)
    use.records = lambda: [json.loads(x) for x in rec.read_text(encoding="utf-8").splitlines()] if rec.is_file() else []
    return use


def wait_turn(p, limit=60) -> dict:
    t0 = time.time()
    while time.time() - t0 < limit:
        s = ok("chat_state", {"folder": str(p)})
        if not s["running"]:
            return s
        time.sleep(0.2)
    raise AssertionError("the turn did not finish")


def test_answer_in_the_chat_passed_on_by_the_orchestrator(env, inproc, orch):
    e = env
    p = e["p"]
    CH.install(p)
    jid = propose(p, kind="research", instructions="FAKE:ask")
    ok("job_confirm", {"folder": str(p), "job": jid})
    d = J.job_dir(p, jid)
    assert R.run_job(d)["state"] == "asking"
    # a turn while the job waits: the prompt carries the question; the orchestrator only replies
    orch("reply")
    ok("chat_send", {"folder": str(p), "text": "What is going on?"})
    wait_turn(p)
    prompt = [x for x in orch.records() if "behaviour" in x][-1]["prompt"].splitlines()
    assert prompt[2].startswith("Jobs waiting for the architect's answer") and f"{jid} (question 1): \"Which candidate" in prompt[2]
    assert prompt[3].startswith("Canvas:") and prompt[4].startswith("Design Brief, lines on") and prompt[5] == "The architect writes: What is going on?"
    assert view(p, jid)["state"] == "asking"
    # The architect answers in the chat; the orchestrator passes it on with the desk tool (a second pass is refused)
    orch("answer", FAKE_ORCH_JOB=jid, FAKE_ORCH_KEY="B")
    words = f"For {jid} take B, and keep the kitchen open."
    ok("chat_send", {"folder": str(p), "text": words})
    s = wait_turn(p)
    t = s["turns"][-1]
    assert t["state"] == "done" and not t["refused"], t
    assert [(c["type"], c["id"], c["job"]["state"]) for c in t["cards"]] == [("answer", jid, "waiting")]
    desk = [x for x in orch.records() if "desk" in x]
    assert desk[0]["rc"] == 0 and desk[0]["out"].startswith(f"RECORDED: the architect's answer to the question of {jid}")
    assert desk[1]["rc"] == 2 and "REFUSED:" in desk[1]["out"]
    qs = json.loads((d / "questions.json").read_text(encoding="utf-8"))["questions"]
    an = qs[0]["answer"]
    assert an["via"] == "chat" and an["key"] == "B" and an["turn"] == t["n"] and an["architect"] == words
    assert an["text"] == "The architect: keep the kitchen open." and view(p, jid)["state"] == "waiting"
    assert R.run_job(d)["state"] == "done"
    got = next(x for x in report(p, jid)["worked"] if x.startswith("received: "))
    assert "Their choice: B" in got and "They answered in the studio's chat" in got and words in got
    ev = " ".join(J.events_since(p, None))
    assert f"The architect answered question 1 of {jid} in the chat (turn {t['n']}, passed on by you)" in ev
    # an answer is not passed on from an automatic turn (the architect's choice on an option card)
    probs = CH._take_answer(p, {"job": jid, "key": None, "text": "x"}, {"n": 9, "auto": {"card": "O1", "key": "A"}, "cards": []})
    assert probs == ["an answer to a job's question is passed on only from a turn of the architect's own words"]


def test_the_answer_route_answers_an_empty_call_below_500(env):
    st, r = call("job_answer", None)
    assert st == 400, r
    st, r = call("job_answer", {"folder": str(env["p"]), "job": "J1", "key": "A"})
    assert st == 400 and "no job J1" in r["error"]
