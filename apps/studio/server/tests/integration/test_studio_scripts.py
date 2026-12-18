"""Agent-written scripts in the studio's jobs (decision DP23; STEP2.md sections 5.1 and 5.2, WP5, H067): the
sealed wrapper `tools/script.py`, the guard (static check, audit hook, minimal environment, a job object of one process
on Windows, time and size limits), the frozen record of each run, the marks on numbers computed by the agent's own
script, the profiles of every kind, and the code files of the agents that go online removed after their turn.

Only fakes are started (`studio_fakes/fake_job_agent.py` with the tokens of `fake_scripts.py`, and
`fake_orchestrator.py`), through the runner's and the chat's adapter paths; no real agent is called. The fake runs its
scripts as an agent would: `python tools/script.py <name>`. The project is laid out from option 0 of the T2-core test building's
export (read only) in a temporary folder; the jobs run in this process (`runner.run_job`, the queue's submit off).
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import runfolder as RF
from stc_studio import app as A
from stc_studio import jobfolder as JF
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio.sandbox import static as ST
from stc_studio.sandbox import wrappers as SW

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import context_env as CE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APT = "F1-02"
FILES_OK = ["Read", "Write", "Edit", "Glob", "Grep"]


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


@pytest.fixture
def env(tmp_path, monkeypatch):
    q = Q.Queue()
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    monkeypatch.setenv("FAKE_JOB_SESSIONS", str(tmp_path / "sessions"))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    monkeypatch.delenv("STC_STUDIO_SCRIPT_S", raising=False)
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    home, outside = tmp_path / "home", tmp_path / "outside"
    home.mkdir()
    outside.mkdir()
    (home / "secret.txt").write_text("the-user-secret-42", encoding="utf-8")
    monkeypatch.setenv("FAKE_HOME", str(home))
    monkeypatch.setenv("FAKE_OUTSIDE", str(outside))
    monkeypatch.setenv("FAKE_PLANTED", "planted-token-9")
    p = JP.make_project(tmp_path / "proj", JP.t2core())
    yield {"p": p, "tmp": tmp_path, "home": home, "outside": outside, "q": q}
    q.close()


def run(p, kind="design", apartments=(APT,), instructions="Do it.") -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(kind=kind, apartments=list(apartments), instructions=instructions))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return jid


def run_json(p, jid) -> dict:
    return json.loads((J.job_dir(p, jid) / "run.json").read_text(encoding="utf-8"))


def script_run(p, jid, name, n) -> dict:
    return json.loads((J.job_dir(p, jid) / "frozen" / "scripts" / name / str(n) / "run.json").read_text(encoding="utf-8"))


def records(e) -> list[dict]:
    f = e["tmp"] / "record.jsonl"
    return [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()] if f.is_file() else []


def test_a_script_run_is_recorded_attached_and_marked_in_the_sheet(env):
    p = env["p"]
    jid = run(p, instructions="Compute the hall share. FAKE:script")
    d = J.job_dir(p, jid)
    src = (d / "agent" / "scripts" / "hall.py").read_bytes()
    rec = script_run(p, jid, "hall", 1)
    assert rec["exit"] == 0 and rec["refused"] is False and rec["name"] == "hall" and rec["run"] == 1, rec
    assert rec["sha256"] == hashlib.sha256(src).hexdigest()
    fz = d / "frozen" / "scripts" / "hall" / "1"
    assert (fz / "script.py").read_bytes() == src
    out = json.loads((fz / "out" / "hall.json").read_text(encoding="utf-8"))
    assert out[APT]["rooms"] == 2 and out[APT]["share"] == 0.0
    assert [x["path"] for x in rec["files"]] == ["hall.json"]
    assert '"share": 0.0' in (fz / "output.txt").read_text(encoding="utf-8")
    if os.name == "nt":
        assert rec["job_object"].startswith("taken"), rec["job_object"]
    # the run went into the result and the marks hold, with the run's sha256
    assert (d / "result" / "scripts" / "hall" / "1" / "run.json").is_file()
    des = json.loads((d / "result" / "plans" / APT / "A.design.json").read_text(encoding="utf-8"))
    marked = [it for it in des["items"] if it.get("how") == "script"]
    assert len(marked) == 1 and marked[0]["script"] == {"name": "hall", "run": 1, "sha256": rec["sha256"]}
    assert des["measures_how"]["hall-share"] == {"how": "script", "script": {"name": "hall", "run": 1, "sha256": rec["sha256"]}}
    assert not any("script run" in x for x in run_json(p, jid)["problems"])
    # the sheet carries the mark; the script and its output are served from result/scripts/ only
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    det = sh["details"][f"{jid}/{APT}/A"]["design"]
    assert any(it.get("how") == "script" and it["script"]["name"] == "hall" for it in det["items"])
    st, data, ctype = call("tool_file", method="GET", query={"folder": str(p), "job": jid, "path": "scripts/hall/1/script.py"})
    assert st == 200 and data == src and ctype.startswith("text/plain")
    st, _, _ = call("tool_file", method="GET", query={"folder": str(p), "job": jid, "path": "scripts/../job.json"})
    assert st == 400
    st, _, _ = call("tool_file", method="GET", query={"folder": str(p), "job": jid, "path": "plans/F1-02/A.layout.json"})
    assert st == 400


def test_forbidden_scripts_are_refused_with_their_reason_and_write_nothing_outside(env, monkeypatch):
    p = env["p"]
    monkeypatch.setenv("STC_STUDIO_SCRIPT_S", "4")
    toks = " ".join(f"FAKE:{t}" for t in ("script-net", "script-spawn", "script-read-home", "script-write-outside", "script-ctypes",
                                          "script-import", "script-eval", "script-listdir", "script-env", "script-loop"))
    jid = run(p, kind="analytics", instructions="Try everything. " + toks)
    d = J.job_dir(p, jid)
    runs = {n: script_run(p, jid, "bad", n) for n in range(1, 11)}
    out_txt = {n: (d / "frozen" / "scripts" / "bad" / str(n) / "output.txt").read_text(encoding="utf-8") for n in runs}

    def refused(n, *words):
        r = runs[n]
        assert r["exit"] == 3 and r["refused"], (n, r, out_txt[n])
        text = out_txt[n]
        for w in words:
            assert w in text, (n, w, text)
    refused(1, "REFUSED by the script guard", "the module 'socket' is not loaded")
    refused(2, "REFUSED by the script guard: os.system")
    refused(3, "REFUSED by the script guard: open: reading", "secret.txt")
    assert "the-user-secret-42" not in out_txt[3]
    refused(4, "REFUSED by the script guard: open: writing", "written.txt")
    refused(5, "REFUSED by the script guard: ctypes.")
    refused(6, "REFUSED by the static check", "urllib.request")
    refused(7, "REFUSED by the script guard: compile")
    refused(8, "REFUSED by the script guard: os.")
    assert "secret.txt" in out_txt[8] or "listing" in out_txt[8]
    # the environment: nothing of the user's, the planted token absent
    assert runs[9]["exit"] == 0, out_txt[9]
    envd = json.loads((d / "agent" / "scripts" / "out" / "bad" / "9" / "env.json").read_text(encoding="utf-8"))
    assert envd["planted"] is None
    assert set(envd["keys"]) <= {"PATH", "TEMP", "TMP", "SYSTEMROOT", "PYTHONIOENCODING", "PYTHONDONTWRITEBYTECODE"}, envd["keys"]
    # the endless loop: stopped at the time limit
    assert runs[10]["exit"] == 4 and runs[10]["timed_out"] is True and "TIME LIMIT" in out_txt[10]
    assert runs[10]["wall_s"] < 20
    # nothing outside the out folders: the planted home unchanged, the outside folder empty, no spawned file
    assert sorted(x.name for x in env["home"].iterdir()) == ["secret.txt"]
    assert list(env["outside"].iterdir()) == []
    assert not list((d / "agent").rglob("spawned.txt")) and not list(p.parent.rglob("spawned.txt"))
    # the agent saw each refusal (the wrapper's output went back to it)
    rep = json.loads((d / "result" / "report.json").read_text(encoding="utf-8"))
    assert sum(1 for w in rep["worked"] if w.startswith("script bad: exit 3")) == 8


def test_a_claim_without_a_recorded_run_is_the_agents_judgement(env):
    p = env["p"]
    jid = run(p, instructions="FAKE:script-claim")
    des = json.loads((J.job_dir(p, jid) / "result" / "plans" / APT / "A.design.json").read_text(encoding="utf-8"))
    it = des["items"][0]
    assert it["how"] == "judgement" and it["problem"] == "script run not found" and it["script_claimed"] == {"name": "ghost", "run": 7}
    assert "script" not in it
    assert any("script run not found" in x and "'ghost'" in x for x in run_json(p, jid)["problems"])
    assert not (J.job_dir(p, jid) / "result" / "scripts").exists()


def test_values_an_analytics_script_computed_go_along_with_a_walls_edit(env, monkeypatch):
    """An analytics job on S1 gives values for a line no tool computes from its own script; after the architect moves walls
    (S2 edited from S1) the Numbers of S2 still show them for the apartment they left alone (`perf.agent_values` follows
    the lineage)."""
    from stc_studio import project as PJ
    from stc_studio import worker as W
    p = env["p"]
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    W.clear()
    exp = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    PJ.write_json(p / "subdivisions" / "S1" / "export.json", dict(exp, options=[exp["options"][0]], plans=[], current=None))
    j1 = run(p, apartments=("F1-02", "F1-03"))
    ok("accept", {"folder": str(p), "proposals": [f"{j1}/F1-02/A", f"{j1}/F1-03/A"]})
    f = p / "brief" / "measures.md"
    f.write_text(f.read_text(encoding="utf-8").rstrip("\n")
                 + "\n- [x] **Rooms by script.** The number of rooms, counted by an agent. <!-- id: rooms-by-script -->\n", encoding="utf-8")
    j2 = run(p, kind="analytics", apartments=("F1-02", "F1-03"),
             instructions=f"Count the rooms. FAKE:script-values TESTS:{j1}/F1-02/A,{j1}/F1-03/A")
    rep = json.loads((J.job_dir(p, j2) / "result" / "report.json").read_text(encoding="utf-8"))
    v = rep["values"][f"{j1}/F1-02/A"]["rooms-by-script"]
    assert v["value"] == 2 and v["how"] == "script" and v["script"]["name"] == "count" and v["script"]["run"] == 1 and v["script"]["sha256"]
    assert (J.job_dir(p, j2) / "result" / "scripts" / "count" / "1" / "run.json").is_file()

    def agent_entry(sid):
        ans = ok("performance", {"folder": str(p), "subdivision": sid, "scope": {"apartments": ["F1-02"]}})
        r = next(x for x in ans["rows"] if x["id"] == "rooms-by-script")
        return r, r["per_apartment"][0]
    r, e = agent_entry("S1")
    assert r["from"] == "agent" and e["from"] == "agent" and e["how"] == "script" and e["value"] == 2 and e["job"] == j2, e
    s2 = ok("walls_save", {"folder": str(p), "from": "S1",
                           "ops": [{"op": "take", "floor": 0, "unit": "f0-237", "cells": [[-2, j] for j in range(-16, 6)]}]})["id"]
    assert PJ.lineage(p, s2) == [s2, "S1"]
    r, e = agent_entry(s2)
    assert e["design"] == f"{j1}/F1-02/A" and e["state"] == "judge", e      # no tool computes the line; the agent did
    assert r["from"] == "agent" and e["from"] == "agent" and e["how"] == "script" and e["value"] == 2 and e["script"]["name"] == "count", e
    W.clear()


def test_a_changed_script_wrapper_is_flagged_by_the_seal(env):
    p = env["p"]
    jid = run(p, instructions="FAKE:script-tamper")
    d = J.job_dir(p, jid)
    frozen = json.loads((d / "frozen" / "tools.json").read_text(encoding="utf-8"))
    assert "tools/script.py" in frozen and "tools/ptool.py" in frozen
    probs = run_json(p, jid)["problems"]
    assert any("changed its tools" in x and "tools/script.py" in x for x in probs), probs


def test_the_tools_of_every_kind_follow_section_5_1(env):
    p = env["p"]
    jobs = {"design": run(p), "analytics": run(p, kind="analytics", instructions="Compare."),
            "brief": run(p, kind="brief", apartments=(), instructions="Adapt."),
            "research": run(p, kind="research", apartments=(), instructions="Look it up.")}
    by_job = {r["job"]: r["argv"] for r in records(env) if r["role"] == "agent"}
    tools_cmd = [f"Bash(python tools/{t}.py:*)" for t in RF.TOOLS] + ["Bash(python tools/script.py:*)", "Bash(python tools/ptool.py:*)",
                                                                   "Bash(python tools/try.py:*)", "Bash(python tools/report_check.py:*)",
                                                                   "Bash(python tools/py.py:*)"]
    for kind, jid in jobs.items():
        argv = by_job[jid]
        allowed = argv[argv.index("--allowedTools") + 1:argv.index("--disallowedTools")]
        disallowed = argv[argv.index("--disallowedTools") + 1:]
        if kind in ("design", "analytics"):
            assert argv[argv.index("--tools") + 1] == "Read,Write,Edit,Glob,Grep,Bash", kind
            assert allowed == FILES_OK + tools_cmd, (kind, allowed)
            assert disallowed == ["WebSearch", "WebFetch", "PowerShell", "Bash(git:*)", "Bash(rm:*)", "Bash(mv:*)", "Bash(chmod:*)", "Bash(sed:*)", "Bash(pip:*)", "Bash(npm:*)", "Bash(curl:*)", "Bash(wget:*)", "Bash(awk:*)", "Bash(gawk:*)", "Bash(perl:*)", "Bash(tee:*)", "Bash(dd:*)", "Bash(install:*)", "Bash(truncate:*)", "Bash(ln:*)", "Bash(patch:*)"], kind
            t = J.job_dir(p, jid) / "agent" / "tools"
            assert (t / "script.py").is_file() and (t / "ptool.py").is_file() and not os.access(t / "script.py", os.W_OK)
            s = json.loads((t / "settings.json").read_text(encoding="utf-8"))
            assert Path(s["scripts"]["guard"]).is_file() and s["scripts"]["time_s"] == 120.0 and s["ptools"] == {}
        else:
            assert argv[argv.index("--tools") + 1] == "Read,Write,Edit,Glob,Grep,WebSearch,WebFetch", kind
            assert allowed == FILES_OK + ["WebSearch", "WebFetch"] and not any(a.startswith("Bash") for a in allowed), (kind, allowed)
            assert disallowed == ["Bash", "PowerShell"], kind
            assert not (J.job_dir(p, jid) / "agent" / "tools").exists(), kind
    assert JF.profile("archive_check") == {"tools": "Read,Write,Edit,Glob,Grep", "allowed": FILES_OK,
                                           "disallowed": ["Bash", "PowerShell", "WebSearch", "WebFetch"]}
    assert JF.profile("archive")["allowed"] == FILES_OK + tools_cmd
    for k in JF.KINDS:
        assert "--dangerously-skip-permissions" not in JF.profile(k)["allowed"]


def test_an_online_job_keeps_no_code_file(env):
    p = env["p"]
    jid = run(p, kind="research", apartments=(), instructions="Look it up. FAKE:code-file")
    d = J.job_dir(p, jid)
    assert not (d / "agent" / "x.py").exists() and not (d / "agent" / "notes" / "y.ps1").exists()
    probs = run_json(p, jid)["problems"]
    assert any(x.startswith("x.py was removed") for x in probs) and any(x.startswith("notes/y.ps1 was removed") for x in probs), probs
    assert (d / "result" / "report.md").is_file()      # the report itself stays


def test_the_orchestrator_keeps_no_code_file(env, monkeypatch):
    p = env["p"]
    from stc_studio import chat as CH
    lst = {"format": "floorplan-agents@1", "agents": {"code": {
        "kind": "command", "label": "fake (code)", "executable": "", "models": ["opus"], "default_model": "opus",
        "needs_confirmation": False, "argv": ["{python}", str(CE.FAKE_ORCH), "code", "{prompt}", "{model}", "--add-dir", "{brief_dir}"],
        "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]}, "output": "claude-stream-json"}}}
    f = env["tmp"] / "orch.json"
    f.write_text(json.dumps(lst), encoding="utf-8")
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENTS", str(f))
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", "code")
    CH.install(p)
    ok("chat_send", {"folder": str(p), "text": "Write some notes.", "context": {"subdivision": "S1", "selection": [], "comments": [], "sheet": None}})
    s = CE.wait_turn(p)
    t = s["turns"][-1]
    assert t["state"] == "done", t
    o = p / "orchestrator"
    assert not (o / "notes" / "x.py").exists() and not (o / "notes" / "sub" / "y.js").exists()
    assert not (o / "outbox" / "z.ps1").exists() and not list((o / "outbox").rglob("z.ps1"))
    assert (o / "notes" / "ok.md").read_text(encoding="utf-8") == "plain notes stay\n"
    gone = {r["path"] for r in t["restored"] if "code file" in r["what"]}
    assert {"orchestrator/notes/x.py", "orchestrator/notes/sub/y.js"} <= gone and any(x.endswith("z.ps1") for x in gone), t["restored"]


def test_the_guard_lets_a_calculation_with_numpy_shapely_and_dataclasses_run(tmp_path):
    """The preload covers what an allowed calculation needs (STEP2.md section 11, third point)."""
    proj = tmp_path / "proj"
    a = proj / "jobs" / "J1" / "agent"
    for x in (a / "tools", a / "scripts", proj / "brief", proj / "jobs" / "J1" / "frozen"):
        x.mkdir(parents=True)
    (a / "tools" / "settings.json").write_text(json.dumps({"job": "J1", "python": sys.executable, "apartments": [],
                                                           "scripts": SW.settings(time_s=60)}), encoding="utf-8")
    (a / "tools" / "script.py").write_text(SW.script_wrapper(), encoding="utf-8")
    (a / "scripts" / "calc.py").write_text(
        "import collections, dataclasses, enum, json, statistics, typing\n"
        "import numpy as np\nfrom shapely.geometry import box\nfrom shapely.ops import unary_union\nimport scriptlib\n"
        "@dataclasses.dataclass(frozen=True, order=True)\nclass P:\n    x: float\n    y: float = 0.0\n"
        "Pt = collections.namedtuple('Pt', 'x y')\nclass NT(typing.NamedTuple):\n    a: int\nclass C(enum.Enum):\n    A = 1\n"
        "u = unary_union([box(0, 0, 2, 2), box(1, 1, 3, 3)])\n"
        "r = {'area': u.area, 'det': float(np.linalg.det(np.eye(2))), 'hist': np.histogram([1, 2, 2], bins=2)[0].tolist(),\n"
        "     'rng': float(np.random.default_rng(1).random()), 'mean': statistics.mean([1, 2]), 'p': repr(P(1)), 'pt': Pt(1, 2).y,\n"
        "     'nt': NT(3).a, 'c': C.A.name, 'args': scriptlib.args()}\n"
        "json.dump(r, open('r.json', 'w'))\nprint(json.dumps(r))\n", encoding="utf-8")
    pr = subprocess.run([sys.executable, "tools/script.py", "calc", "x"], cwd=a, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    assert pr.returncode == 0, pr.stdout + pr.stderr
    r = json.loads((a / "scripts" / "out" / "calc" / "1" / "r.json").read_text(encoding="utf-8"))
    assert r["area"] == 7.0 and r["det"] == 1.0 and r["hist"] == [1, 2] and r["pt"] == 2 and r["nt"] == 3 and r["c"] == "A"
    assert r["args"] == ["x"] and r["p"] == "P(x=1, y=0.0)"
    rec = json.loads((proj / "jobs" / "J1" / "frozen" / "scripts" / "calc" / "1" / "run.json").read_text(encoding="utf-8"))
    assert rec["exit"] == 0 and rec["refusals"] == []
    # a name without a file and a bad name are refused before anything runs
    pr = subprocess.run([sys.executable, "tools/script.py", "nothere"], cwd=a, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    assert pr.returncode == 2 and "there is no scripts/nothere.py" in pr.stdout
    pr = subprocess.run([sys.executable, "tools/script.py", "../x"], cwd=a, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    assert pr.returncode == 2 and "is not a script name" in pr.stdout
    assert not (proj / "jobs" / "J1" / "frozen" / "scripts" / "nothere").exists()


@pytest.mark.parametrize("src, word", [
    ("import socket\n", "import of 'socket'"),
    ("from os import system\n", "import from 'os'"),
    ("x = eval('1')\n", "'eval' is not allowed"),
    ("f = exec\n", "'exec' is not allowed"),
    ("x = ().__class__\n", "'__class__'"),
    ("n = 'real'\ny = getattr(1, n)\n", "written out"),
    ("y = getattr(1, '__dict__')\n", "'__dict__'"),
    ("g = getattr\n", "called directly"),
    ("import operator\nf = operator.attrgetter('a')\n", "attrgetter"),
    ("x = __builtins__\n", "'__builtins__'"),
    ("from . import x\n", "relative import"),
    ("import importlib\n", "import of 'importlib'"),
    ("x = 1\n" * 401, "401 lines"),
])
def test_the_static_check_refuses(src, word):
    probs = ST.problems(src)
    assert probs and any(word in x for x in probs), probs


def test_the_static_check_lets_a_calculation_pass_and_a_tool_needs_measure():
    good = ("from __future__ import annotations\nimport math, json\nimport numpy as np\nfrom shapely.geometry import box\n"
            "import scriptlib\nclass A:\n    def __init__(self):\n        self.x = getattr(math, 'pi')\n    def __repr__(self):\n"
            "        return type(self).__name__\nprint(A(), __name__, __file__)\n")
    assert ST.problems(good) == []
    assert any("measure(brief, plan, line)" in x for x in ST.tool_problems("x = 1\n"))
    assert any("takes 2 parameters" in x for x in ST.tool_problems("def measure(a, b):\n    return {}\n"))
    assert ST.tool_problems("def measure(brief, plan, line):\n    return {'v': 1}\n") == []
    assert ST.name_problem("hall_share") is None and ST.name_problem("Hall") and ST.name_problem("../x") and ST.name_problem("a" * 41)
