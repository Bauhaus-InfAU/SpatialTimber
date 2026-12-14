"""Tools agents propose for the project (decision DP23; STEP2.md section 5.3 as changed by "The architect's
answers": no tool reviewer, AP23; WP5, H067): the automatic checks of a proposal after the agent's turn, the card
`T<n>` with "Add to toolbox" and "Not now" (no Add when a check fails), the architect's click (the toolbox, the new measures
line, the values of every design with `<name>@<v>`), the Numbers taking the line from the tool, the next job getting
`tools/ptool.py` and `toolbox/project.md` and its plans `.ptools.json`, versions (v2 keeps v1's values).

Only the fake job agent (`studio_fakes/fake_job_agent.py` with the tokens of `fake_scripts.py`) is started,
through the runner's adapter path; no real agent is called. The project is laid out from option 0 of the T2-core test building's
export (read only); the jobs run in this process (`runner.run_job`, the queue's submit off), the designs once for the
module, and every test works on its own copy of that project.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import jobs as J
from stc_studio import perf as PF
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import toolbox as TB
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APTS = ("F1-02", "F2-02")


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body=None, method="POST", query=None):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, query or {}, body)
    return st, (json.loads(data) if "json" in ctype else data), ctype


def ok(path, body=None, **kw):
    st, r, _ = call(path, body, **kw)
    assert st == 200, r
    return r


def run(p, kind="design", apartments=APTS, instructions="Do it.") -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(kind=kind, apartments=list(apartments), instructions=instructions))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return jid


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    """J1: a design of F1-02 and F2-02, both accepted; J2: candidates A to C for F1-02 (five designs with measures)."""
    tmp = tmp_path_factory.mktemp("toolbox")
    q = Q.Queue()
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp)))
        mp.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
        mp.setattr(J, "QUEUE", q)
        mp.setattr(q, "submit", lambda out: None)
        p = JP.make_project(tmp / "proj", JP.t2core())
        j1 = run(p)
        j2 = run(p, apartments=["F1-02"], instructions="Three candidates. FAKE:candidates")
        ok("accept", {"folder": str(p), "proposals": [f"{j1}/{a}/A" for a in APTS]})
    q.close()
    return {"p": p, "jobs": (j1, j2), "tmp": tmp}


@pytest.fixture
def env(base, tmp_path, monkeypatch):
    p = tmp_path / "proj"
    shutil.copytree(base["p"], p)
    q = Q.Queue()
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    W.clear()
    j1, j2 = base["jobs"]
    yield {"p": p, "jobs": base["jobs"], "tests": f"{j1}/F1-02/A,{j1}/F2-02/A,{j2}/F1-02/B", "tmp": tmp_path}
    W.wait(timeout=30)
    W.clear()
    q.close()


def propose_tool(e, token="tool-proposal") -> str:
    return run(e["p"], kind="analytics", instructions=f"Make a tool for the hall share. FAKE:{token} TESTS:{e['tests']}")


def tool_cards(p) -> list[dict]:
    ok("jobs", {"folder": str(p)})                 # the jobs part settles ended jobs: the card is made (toolbox.on_done)
    return ok("chat_state", {"folder": str(p)})["tools"]


def row(p, lid, **kw):
    ans = ok("performance", {"folder": str(p), "scope": {"building": True}, **kw})
    return next((r for r in ans["rows"] if r["id"] == lid), None)


def test_a_proposed_tool_is_checked_carded_added_and_used(env):
    p, (j1, j2) = env["p"], env["jobs"]
    jid = propose_tool(env)
    d = J.job_dir(p, jid)
    chk = json.loads((d / "result" / "tool" / "checks.json").read_text(encoding="utf-8"))
    assert chk["ok"] is True, [c for c in chk["checks"] if not c["ok"]]
    assert [c["id"] for c in chk["checks"]] == ["fields", "static", "measure", "line", "tests", "designs", "repeat"]
    assert len(chk["tests"]) == 3 and all(t["ok"] for t in chk["tests"])
    designs = TB.designs_with_measures(p, "S1")
    assert sorted(v["design"] for v in chk["values"]) == sorted(designs) and len(designs) == 5
    assert chk["line"]["params"] == {"max_share": 12.0} and chk["line_text"].startswith("**Hall share.**")
    assert (d / "result" / "tool" / "tool.py").read_bytes() == (d / "agent" / "scripts" / "hall_share.py").read_bytes()
    # the card, shown as a message of the job
    cards = tool_cards(p)
    assert [c["id"] for c in cards] == ["T1"]
    c = cards[0]
    assert c["job"] == jid and c["state"] == "open" and c["ok"] is True and c["title"] == "Hall share" and c["version"] == 1
    assert c["serves"] == {"file": "measures", "id": "tool-hall_share", "new": True, "line": chk["line_text"], "title": "Hall share."}
    assert [t["design"] for t in c["tests"]] == env["tests"].split(",") and all(t["picture_url"] for t in c["tests"])
    assert "def measure(brief, plan, line)" in c["script"] and len(c["checks"]) == 7
    # The architect's click
    sha = hashlib.sha256((d / "result" / "tool" / "tool.py").read_bytes()).hexdigest()
    ans = ok("tool_add", {"folder": str(p), "card": "T1"})
    assert ans["message"] == "Tool 'Hall share' added; computing it for 5 designs" and ans["card"]["state"] == "added"
    vd = p / "toolbox" / "tools" / "hall_share" / "1"
    assert sorted(x.name for x in vd.iterdir()) == ["checks.json", "tests.json", "tool.json", "tool.py"]
    meta = json.loads((vd / "tool.json").read_text(encoding="utf-8"))
    assert meta["tag"] == "hall_share@1" and meta["sha256"] == sha and meta["serves"] == {"file": "measures", "id": "tool-hall_share"}
    measures = (p / "brief" / "measures.md").read_text(encoding="utf-8")
    assert "- [x] **Hall share.** Halls and corridors take at most **12 %** of the net floor area. <!-- id: tool-hall_share -->" in measures
    led = TB.ledger(p)
    assert led["tools"]["hall_share"]["current"] == 1 and led["cards"]["T1"]["added"]["v"] == 1
    assert "hall_share@1" in (p / "toolbox" / "project.md").read_text(encoding="utf-8")
    st, r, _ = call("tool_add", {"folder": str(p), "card": "T1"})
    assert st == 400 and "added" in r["error"]
    # the values of every design, with the tool's version and sha256
    for did in designs:
        v = json.loads(TB.cache_file(p, "hall_share", 1, did).read_text(encoding="utf-8"))
        assert v["tool"] == "hall_share@1" and v["sha256"] == sha and v["value"]["share"] == 0.0 and v["headline"] == 0.0, did
    # the Numbers take the line from the tool
    r = row(p, "tool-hall_share")
    assert r["status"] == "tool" and r["from"] == "project tool" and r["tool"] == "hall_share@1" and r["value"] == 0
    assert r["counts"]["counted"] == 2 and r["rule"] == "mean weighted by area"
    per = {e["apartment"]: e for e in r["per_apartment"] if e["state"] == "ok"}
    assert set(per) == set(APTS) and all(e["from"] == "project tool" and e["version"] == "hall_share@1" for e in per.values())
    # a number the architect changes in the line reaches the tool
    f = p / "brief" / "measures.md"
    f.write_text(f.read_text(encoding="utf-8").replace("at most **12 %**", "at most **10 %**"), encoding="utf-8")
    r = row(p, "tool-hall_share")
    assert r["counts"]["counted"] == 2
    v = json.loads(TB.cache_file(p, "hall_share", 1, f"{j1}/F1-02/A").read_text(encoding="utf-8"))
    assert v["line"]["params"] == {"max_share": 10.0}
    # the orchestrator's view lists the tool and the card
    names = TB.write_view(p, env["tmp"] / "view")
    assert names == ["toolbox.md"] and "T1 from" in (env["tmp"] / "view" / "toolbox.md").read_text(encoding="utf-8")
    # the next job gets the tool frozen, runs it, and its plans get the tool's values
    j4 = run(p, apartments=["F1-02"], instructions="Draw it. FAKE:ptool-run")
    d4 = J.job_dir(p, j4)
    assert (d4 / "agent" / "tools" / "ptool.py").is_file() and (d4 / "frozen" / "ptools" / "hall_share@1" / "tool.py").read_bytes() == (vd / "tool.py").read_bytes()
    assert "hall_share@1" in (d4 / "agent" / "toolbox" / "project.md").read_text(encoding="utf-8")
    s = json.loads((d4 / "agent" / "tools" / "settings.json").read_text(encoding="utf-8"))
    assert s["ptools"]["hall_share"]["tag"] == "hall_share@1" and s["ptools"]["hall_share"]["line"]["params"] == {"max_share": 10.0}
    frozen = json.loads((d4 / "frozen" / "tools.json").read_text(encoding="utf-8"))
    assert "tools/ptool.py" in frozen and "tools/settings.json" in frozen
    pt = json.loads((d4 / "result" / "plans" / "F1-02" / "A.ptools.json").read_text(encoding="utf-8"))
    assert pt["tools"]["hall_share@1"]["value"] == {"share": 0.0, "rooms": 2, "over": False} and pt["tools"]["hall_share@1"]["sha256"] == sha
    rep = json.loads((d4 / "result" / "report.json").read_text(encoding="utf-8"))
    said = next(w for w in rep["worked"] if w.startswith("ptool: "))
    assert said.startswith("ptool: exit 0") and '"tool": "hall_share@1"' in said and '"value": 0.0' in said, said
    # the file route serves the toolbox and the card's script only
    st, data, ctype = call("tool_file", method="GET", query={"folder": str(p), "card": "T1", "path": "tool.py"})
    assert st == 200 and data == (vd / "tool.py").read_bytes()
    st, data, _ = call("tool_file", method="GET", query={"folder": str(p), "tool": "hall_share", "v": "1", "path": "tool.json"})
    assert st == 200 and data["tag"] == "hall_share@1"
    for q in ({"tool": "hall_share", "v": "1", "path": "../../toolbox.json"}, {"card": "T1", "path": "../report.json"},
              {"card": "T9", "path": "tool.py"}, {"tool": "Hall", "v": "1", "path": "tool.py"}):
        st, _, _ = call("tool_file", method="GET", query=dict(q, folder=str(p)))
        assert st == 400, q


def test_a_tool_whose_worked_example_is_off_fails_its_checks_and_cannot_be_added(env):
    p = env["p"]
    jid = propose_tool(env, "tool-bad")
    chk = json.loads((J.job_dir(p, jid) / "result" / "tool" / "checks.json").read_text(encoding="utf-8"))
    failed = [c for c in chk["checks"] if not c["ok"]]
    assert chk["ok"] is False and [c["id"] for c in failed] == ["tests"] and failed[0]["detail"].startswith("2 of 3 met"), failed
    assert [t["ok"] for t in chk["tests"]] == [False, True, True]
    assert any("did not pass its checks" in x for x in json.loads((J.job_dir(p, jid) / "run.json").read_text(encoding="utf-8"))["problems"])
    c = tool_cards(p)[0]
    assert c["ok"] is False and c["state"] == "open"
    st, r, _ = call("tool_add", {"folder": str(p), "card": c["id"]})
    assert st == 400 and "did not pass its checks" in r["error"]
    assert not (p / "toolbox" / "tools").exists() and "tool-hall_share" not in (p / "brief" / "measures.md").read_text(encoding="utf-8")
    assert ok("tool_dismiss", {"folder": str(p), "card": c["id"]})["card"]["state"] == "dismissed"
    st, r, _ = call("tool_dismiss", {"folder": str(p), "card": c["id"]})
    assert st == 400


def test_a_second_proposal_of_the_same_name_gives_v2_and_keeps_the_values_of_v1(env):
    p, (j1, _) = env["p"], env["jobs"]
    propose_tool(env)
    assert tool_cards(p)[0]["id"] == "T1"
    ok("tool_add", {"folder": str(p), "card": "T1"})
    v1 = sorted(x.name for x in (p / "cache" / "ptools" / "hall_share@1").glob("J*.json"))
    assert len(v1) == 5
    propose_tool(env, "tool-again")
    c2 = next(c for c in tool_cards(p) if c["id"] == "T2")
    assert c2["ok"] is True and c2["version"] == 2 and c2["replaces"] == 1
    ok("tool_add", {"folder": str(p), "card": "T2"})
    t = TB.ledger(p)["tools"]["hall_share"]
    assert t["current"] == 2 and [x["v"] for x in t["versions"]] == [1, 2] and t["versions"][0]["card"] == "T1"
    assert (p / "brief" / "measures.md").read_text(encoding="utf-8").count("<!-- id: tool-hall_share -->") == 1
    assert sorted(x.name for x in (p / "cache" / "ptools" / "hall_share@1").glob("J*.json")) == v1      # v1's values stay v1's
    assert TB.cache_file(p, "hall_share", 2, f"{j1}/F1-02/A").is_file()
    r = row(p, "tool-hall_share")
    assert r["tool"] == "hall_share@2" and {e["version"] for e in r["per_apartment"] if e["state"] == "ok"} == {"hall_share@2"}
    # until v2 is computed, a design shows v1's value marked as of the older version
    shutil.rmtree(p / "cache" / "ptools" / "hall_share@2")
    ans = PF.rows(p, "S1", {"building": True}, queue=False)
    r = next(x for x in ans["rows"] if x["id"] == "tool-hall_share")
    old = [e for e in r["per_apartment"] if e["state"] == "ok"]
    assert old and all(e["version"] == "hall_share@1" and e["stale"] for e in old) and r["counts"]["stale"] == len(old)
