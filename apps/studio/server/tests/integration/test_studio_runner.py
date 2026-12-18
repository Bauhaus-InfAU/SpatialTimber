"""The studio's job runner (T018 WP2, H044; DESIGN.md section 3): a two-apartment design job through the
queue (one agent process and no reviewer by default, decision DP25; two proposals with measures, checks, pictures and
drawings placed on both outlines), the same job with the review option (one reviewer, the comparisons of the two
reports), the tools per apartment, candidates, options, the brief job's changes, analytics and research reports, the
runner's own report, the failures (an agent error, a usage stop, the time limit), a plan outside the job dropped, the
profiles of the kinds, the sheet of every kind.

Only the fake job agent (`studio_fakes/fake_job_agent.py`) is started, through the runner's adapter path (an agent
list named by `STC_STUDIO_JOB_AGENTS`); it prints Claude's stream-json events. No real agent is called. Most jobs
run in this process (`runner.run_job`, the queue's submit switched off); the first goes through the queue as its own
runner process. The project is laid out from option 0 of the T2-core test building's export (read only) in a temporary folder.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import jobfolder as JF
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

pytestmark = pytest.mark.timing
ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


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
    p = JP.make_project(tmp_path / "proj", t2core)
    q = Q.Queue()                       # this test's own queue (a fresh server)
    monkeypatch.setattr(J, "QUEUE", q)
    yield {"p": p, "tmp": tmp_path, "release": release, "record": tmp_path / "record.jsonl", "t2core": t2core}
    (release / "all").write_text("go")
    try:
        JP.wait(lambda: q.n_running() == 0 and not q.waiting, 120)
    finally:
        q.close()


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


def run_now(p, jid, **confirm) -> dict:
    ok("job_confirm", dict({"folder": str(p), "job": jid}, **confirm))
    st = R.run_job(J.job_dir(p, jid))
    return st


def records(e) -> list[dict]:
    f = e["record"]
    return [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()] if f.is_file() else []


def first_apts(e, n=2):
    return [a["id"] for a in e["t2core"]["apartments"]][1:1 + n]     # F1-02, F1-03: small apartments keep the measures quick


# ---------------------------------------------------------------------------------------------------- end to end --

def test_two_apartment_design_job_through_the_queue(env):
    e = env
    p = e["p"]
    a, b = first_apts(e)
    jid = propose(p, apartments=[{"id": a, "start": "new"}, b], instructions="Bedrooms to the courtyard.")
    assert jid == "J1" and J.load_job(p, jid)["review"] is False          # no review unless asked for (DP25)
    ok("job_confirm", {"folder": str(p), "job": jid})
    JP.wait(lambda: ok("jobs", {"folder": str(p)})["jobs"][0]["state"] in ("done", "failed", "stopped"), 180)
    v = ok("jobs", {"folder": str(p)})["jobs"][0]
    assert v["state"] == "done", v
    assert sorted(v["proposals"]) == [f"J1/{a}/A", f"J1/{b}/A"]
    assert v["cost_usd"] == pytest.approx(0.12)          # the agent's 0.12, from the result events only; no reviewer
    assert v["plans"] == 2 and v["activity"] is None and v["seconds"] > 0
    rec = records(e)
    assert [(r["job"], r["role"]) for r in rec] == [("J1", "agent")]   # one agent, no reviewer
    d = J.job_dir(p, jid)
    for apt in (a, b):
        base = d / "result" / "plans" / apt
        for ext in ("layout", "design", "measures", "check"):
            assert (base / f"A.{ext}.json").is_file(), (apt, ext)
        for ext in ("review", "compare"):
            assert not (base / f"A.{ext}.json").exists(), (apt, ext)
        assert (base / "A.png").read_bytes()[:4] == b"\x89PNG"
        lay = json.loads((base / "A.layout.json").read_text(encoding="utf-8"))
        assert lay["variant"] == "J1-A" and lay["shape_id"] == f"S1-{apt}"
    assert not (d / "result" / "review.json").exists() and not (d / "reviewer").exists()
    st = json.loads((d / "status.json").read_text(encoding="utf-8"))
    assert [h["state"] for h in st["history"]] == ["waiting", "working", "measuring", "done"]
    assert st["summary"]["plans"] == 2 and st["summary"]["verdicts"] == {f"J1/{a}/A": None, f"J1/{b}/A": None}
    # the drawings are placed on both outlines (the designs route, with every proposal of the apartment)
    ds = ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"]
    for apt in (a, b):
        dr = ds[apt]["proposals"][0]["drawing"]
        assert dr["placed"] and dr["rooms"] and ds[apt]["working"] == []
    xs = [pt[0] for apt in (a, b) for r in ds[apt]["proposals"][0]["drawing"]["rooms"] for ring in r["rings"] for pt in ring]
    assert len(set(round(x, 3) for x in xs)) > 2
    # the sheet: head, result, inputs led by the summary, report, details per plan
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert sh["head"]["state"] == "done" and sh["head"]["cost"] == {"agent": 0.12, "reviewer": None}
    assert sh["head"]["agent_label"] == "Claude Opus" and sh["head"]["reviewer"] is None
    assert sh["head"]["steps"]["agent"]["cost_usd"] == 0.12 and sh["head"]["candidates"] is False
    assert [x["proposal"] for x in sh["result"]["plans"]] == [f"J1/{a}/A", f"J1/{b}/A"] and sh["result"]["accept_all"]
    assert sh["result"]["plans"][0]["picture"] == {"job": "J1", "path": f"plans/{a}/A.png"}
    assert list(sh["inputs"])[0] == "summary" and sh["inputs"]["instructions"] == "Bedrooms to the courtyard."
    assert sh["inputs"]["brief"][0]["file"] == "criteria" and not any(x["differs"] for f in sh["inputs"]["brief"] for x in f["lines"])
    assert sh["report"]["summary"] == "Fake summary of J1."
    det = sh["details"][f"J1/{a}/A"]
    assert {"design", "review", "compare", "measures", "lines", "rooms", "check"} <= set(det)
    assert det["measures"] and det["lines"] and det["rooms"] and det["design"] and det["check"]["lines"]
    assert det["review"] is None and det["compare"] is None
    # what the tools say of each plan, in place of a verdict; the sheet says so
    for x in sh["result"]["plans"]:
        assert x["verdict"] is None and x["lines_differ"] is None and x["reviewed"] is False and x["measured"] is True
        assert x["check"] is not None and x["check"] == J.check_words(x["valid"], x["target"])
    assert sh["result"]["review"] is False and sh["result"]["checked"].startswith("Checked by the tools; no review.")
    png = call("job_picture", method="GET", query={"folder": str(p), "job": jid, "path": f"plans/{a}/A.png"})
    assert png[0] == 200 and png[1][:4] == b"\x89PNG"
    assert call("job_picture", method="GET", query={"folder": str(p), "job": jid, "path": "../job.json"})[0] == 400


def test_the_review_option_runs_one_reviewer_as_before(env, inproc):
    e = env
    p = e["p"]
    a, b = first_apts(e)
    jid = propose(p, apartments=[{"id": a, "start": "new"}, b], instructions="Bedrooms to the courtyard.", review=True,
                  review_because="Please have a second agent review the designs.")
    assert J.load_job(p, jid)["review"] is True
    assert run_now(p, jid)["state"] == "done"
    v = ok("jobs", {"folder": str(p)})["jobs"][0]
    assert v["cost_usd"] == pytest.approx(0.17)          # agent 0.12 + reviewer 0.05, from the result events only
    rec = records(e)
    assert [(r["job"], r["role"]) for r in rec] == [(jid, "agent"), (jid, "reviewer")]   # one agent, one reviewer
    rv = rec[1]["argv"]
    assert "--no-session-persistence" in rv and "--session-id" not in rv and "--resume" not in rv   # the reviewer keeps no session
    d = J.job_dir(p, jid)
    for apt in (a, b):
        base = d / "result" / "plans" / apt
        for ext in ("layout", "design", "review", "measures", "check", "compare"):
            assert (base / f"A.{ext}.json").is_file(), (apt, ext)
    assert json.loads((d / "result" / "review.json").read_text(encoding="utf-8"))["job"] == jid
    st = json.loads((d / "status.json").read_text(encoding="utf-8"))
    assert [h["state"] for h in st["history"]] == ["waiting", "working", "reviewing", "measuring", "done"]
    assert st["summary"]["plans"] == 2 and st["summary"]["verdicts"][f"{jid}/{a}/A"] == "accepted"
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert sh["head"]["cost"] == {"agent": 0.12, "reviewer": 0.05} and sh["head"]["reviewer"]["model"] == "opus"
    det = sh["details"][f"{jid}/{a}/A"]
    assert {"design", "review", "compare", "measures", "lines", "rooms"} <= set(det) and det["review"]
    # the fake reviewer agrees on the first plan and disagrees on the first criterion of the second
    assert det["compare"]["n_differ"] == 0 and sh["details"][f"{jid}/{b}/A"]["compare"]["n_differ"] >= 1
    assert sh["result"]["plans"][1]["verdict"] == "rejected" and sh["result"]["plans"][1]["lines_differ"] >= 1
    assert all(x["reviewed"] is True and x["check"] for x in sh["result"]["plans"]) and sh["result"]["review"] is True


# --------------------------------------------------------------------------------------------- tools per apartment --

def test_tools_per_apartment_and_the_check_limit_per_apartment(env, inproc):
    e = env
    p = e["p"]
    a, b = first_apts(e)
    jid = propose(p, apartments=[a, b])
    ok("job_confirm", {"folder": str(p), "job": jid})
    ag = J.job_dir(p, jid) / "agent"
    s = json.loads((ag / "apts" / b / "tools" / "settings.json").read_text(encoding="utf-8"))
    s["max_checks"] = 1
    os.chmod(ag / "apts" / b / "tools" / "settings.json", 0o666)      # read-only for the agent; the test plays the studio
    (ag / "apts" / b / "tools" / "settings.json").write_text(json.dumps(s), encoding="utf-8")
    b1 = json.loads((ag / "apts" / b / "brief.json").read_text(encoding="utf-8"))
    plans = {}
    for k, brief in (("x", b1), ("y", b1)):
        plan = _plan(brief, k)
        f = ag / "apts" / b / "work" / f"{k}.json"
        f.write_text(json.dumps(plan), encoding="utf-8")
        plans[k] = f"apts/{b}/work/{k}.json"

    def tool(*args):
        return subprocess.run([sys.executable, str(ag / "tools" / "check.py"), *args], cwd=str(ag), capture_output=True, text=True,
                              timeout=300)
    r1 = tool(b, plans["x"])
    assert r1.returncode == 0, r1.stdout + r1.stderr
    log = ag / "apts" / b / "work" / "checks.jsonl"
    assert len(log.read_text(encoding="utf-8").splitlines()) == 1
    r2 = tool(b, plans["y"])                         # a second drawing of b: over b's limit of 1
    assert r2.returncode == 3 and "CHECK LIMIT REACHED" in r2.stdout
    r3 = tool(a, plans["y"])                         # the same drawing for a: a's own count (limit 5)
    assert r3.returncode == 0, r3.stdout + r3.stderr
    assert (ag / "apts" / a / "work" / "checks.jsonl").is_file()
    r4 = tool("F9-99", plans["x"])
    assert r4.returncode == 2 and a in r4.stdout and b in r4.stdout
    readme = (ag / "tools" / "README.md").read_text(encoding="utf-8")
    assert "python tools/check.py <apartment> <plan.json>" in readme and "apts/<apartment>/work/checks.jsonl" in readme


def _plan(brief, k):
    plan = JP.plan_of(brief, "A")
    if k == "y":
        plan["concept"] = "the other one"
        plan["grid"] = [row.replace("b", "l") for row in plan["grid"]]
        plan["legend"] = {"l": "Living room"}
        plan["doors"] = [dict(d, room="l") for d in plan["doors"] if d["from"] == "entrance"]
    return plan


# ---------------------------------------------------------------------------------------------- outcomes by kind --

def test_candidates_and_options(env, inproc):
    e = env
    p = e["p"]
    a = first_apts(e, 1)[0]
    jid = propose(p, kind="archive", apartments=[a], instructions="Offer three. FAKE:candidates FAKE:options")
    st = run_now(p, jid)
    assert st["state"] == "done", st
    assert sorted(J.plan_letters(p, jid)[a]) == ["A", "B", "C"]
    v = ok("jobs", {"folder": str(p)})["jobs"][0]
    assert v["proposals"] == [f"{jid}/{a}/A", f"{jid}/{a}/B", f"{jid}/{a}/C"] and v["has_options"]
    cards = J.option_cards(p)
    assert len(cards) == 1 and cards[0]["card"] == jid and cards[0]["question"] == "Which entrance do you prefer?"
    assert cards[0]["options"][0]["picture"] == {"job": jid, "path": "options/A.png"} and cards[0]["options"][1]["picture"] is None
    assert cards[0]["options"][0]["picture_url"].startswith("/api/studio/job_picture?folder=")
    png = call("job_picture", method="GET", query={"folder": str(p), "job": jid, "path": "options/A.png"})
    assert png[0] == 200 and png[1][:4] == b"\x89PNG"
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert len(sh["result"]["plans"]) == 3 and sh["result"]["accept_all"] is False and sh["head"]["candidates"] is True
    assert sh["result"]["options"]["question"] == "Which entrance do you prefer?"
    assert "asks the architect" in " ".join(J.events_since(p, None))
    st, r = call("accept", {"folder": str(p), "job": jid, "all": True})
    assert st == 400 and "candidates" in r["error"]


def test_brief_job_gives_its_changes(env, inproc):
    e = env
    p = e["p"]
    jid = propose(p, kind="brief", apartments=[], instructions="Make bedrooms face the courtyard.")
    st = run_now(p, jid)
    assert st["state"] == "done", st
    d = J.job_dir(p, jid)
    assert (d / "brief.start" / "criteria.md").is_file() and (d / "agent" / "master" / "goals.md").is_file()
    ch = json.loads((d / "result" / "brief_changes.json").read_text(encoding="utf-8"))["changes"]
    kinds = sorted({(c["file"], c["change"]) for c in ch})
    assert ("criteria", "ticked") in kinds and ("criteria", "number") in kinds and ("criteria", "added") in kinds
    assert ("goals", "removed") in kinds
    assert all(c["before"] is not None for c in ch if c["change"] != "added")
    run = json.loads((d / "run.json").read_text(encoding="utf-8"))
    assert any("brief/notes.md was dropped" in x for x in run["problems"])
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert len(sh["result"]["lines"]) == len(ch) and not any(x["conflict"] for x in sh["result"]["lines"])
    rec = [r for r in records(e) if r["job"] == jid]
    assert len(rec) == 1 and rec[0]["role"] == "agent"           # no reviewer for a brief job
    argv = rec[0]["argv"]
    assert argv[argv.index("--tools") + 1] == "Read,Write,Edit,Glob,Grep,WebSearch,WebFetch"
    assert "Bash" in argv[argv.index("--disallowedTools") + 1:]


def test_analytics_and_research_reports(env, inproc):
    e = env
    p = e["p"]
    a = first_apts(e, 1)[0]
    j1 = propose(p, kind="analytics", apartments=[a], instructions="Compare the furniture scores.")
    j2 = propose(p, kind="research", apartments=[], instructions="Find the minimum bedroom width.")
    assert run_now(p, j1)["state"] == "done"
    assert run_now(p, j2)["state"] == "done"
    s1 = ok("job_sheet", {"folder": str(p), "job": j1})
    assert "![chart](pics/chart.png)" in s1["result"]["report_md"] and s1["result"]["pictures"] == ["pics/chart.png"]
    assert call("job_picture", method="GET", query={"folder": str(p), "job": j1, "path": "pics/chart.png"})[0] == 200
    s2 = ok("job_sheet", {"folder": str(p), "job": j2})
    assert "## Sources" in s2["result"]["report_md"]
    assert s1["report"]["summary"] == f"Fake summary of {j1}."
    rec = {r["job"]: r["argv"] for r in records(e)}
    t1 = rec[j1][rec[j1].index("--tools") + 1]
    assert t1 == "Read,Write,Edit,Glob,Grep,Bash" and "Bash(python tools/measure.py:*)" in rec[j1]
    assert "WebSearch" in rec[j1][rec[j1].index("--disallowedTools") + 1:]
    assert "WebSearch" in rec[j2][rec[j2].index("--tools") + 1] and not (J.job_dir(p, j2) / "agent" / "tools").exists()


def test_a_missing_report_is_written_by_the_runner(env, inproc):
    e = env
    p = e["p"]
    a = first_apts(e, 1)[0]
    jid = propose(p, apartments=[a], review=False, instructions="FAKE:noreport")
    st = run_now(p, jid)
    assert st["state"] == "done", st
    rep = json.loads((J.job_dir(p, jid) / "result" / "report.json").read_text(encoding="utf-8"))
    assert rep["written_by"] == "runner" and rep["summary"] == f"Fake agent of {jid} done."
    assert rep["did_not_work"][0]["why"] == "the agent wrote no report" and rep["asked"] == "The architect wants a design job."
    assert [r["role"] for r in records(e)] == ["agent"]             # review false: no reviewer
    run = json.loads((J.job_dir(p, jid) / "run.json").read_text(encoding="utf-8"))
    assert any(f"no design report of {a}/A" in x for x in run["problems"])


@pytest.mark.parametrize("token,why", [("fail", "no result event"), ("usage", "usage or credit limit"), ("sleep", "time limit")])
def test_failures_end_failed_with_the_reason(env, inproc, monkeypatch, token, why):
    e = env
    p = e["p"]
    if token == "sleep":
        monkeypatch.setenv("STC_STUDIO_JOB_AGENT_MIN", "0.05")
    a = first_apts(e, 1)[0]
    jid = propose(p, apartments=[a], instructions=f"FAKE:{token}")
    st = run_now(p, jid)
    assert st["state"] == "failed" and why in st["error"], st
    rep = json.loads((J.job_dir(p, jid) / "result" / "report.json").read_text(encoding="utf-8"))
    assert rep["written_by"] == "runner" and any(why in x["why"] for x in rep["did_not_work"])
    assert J.plan_letters(p, jid) == {}
    v = ok("jobs", {"folder": str(p)})["jobs"][0]
    assert v["state"] == "failed" and why in v["error"]
    assert f"{jid} failed" in " ".join(J.events_since(p, None))


def test_a_plan_outside_the_job_is_dropped_and_listed(env, inproc):
    e = env
    p = e["p"]
    a = first_apts(e, 1)[0]
    jid = propose(p, apartments=[a], review=False, instructions="FAKE:stray")
    assert run_now(p, jid)["state"] == "done"
    assert J.plan_letters(p, jid) == {a: ["A"]}
    run = json.loads((J.job_dir(p, jid) / "run.json").read_text(encoding="utf-8"))
    assert any("plans/F9-99/A.layout.json was dropped: F9-99 is not an apartment of this job" in x for x in run["problems"])
    assert ok("job_sheet", {"folder": str(p), "job": jid})["head"]["problems"]


def test_profiles_and_the_shipped_agent_list(env, inproc):
    e = env
    p = e["p"]
    a = first_apts(e, 1)[0]
    jid = propose(p, apartments=[a], review=False)
    assert run_now(p, jid)["state"] == "done"
    argv = records(e)[0]["argv"]
    assert argv[argv.index("--tools") + 1] == "Read,Write,Edit,Glob,Grep,Bash"
    allowed = argv[argv.index("--allowedTools") + 1:argv.index("--disallowedTools")]
    # the job's tool wrappers, then the agent's own scripts and the project's tools behind the guard (DP23, STEP2.md 5.1),
    # then the tools of H094: plans tried in one call, the report checked, Python one-liners behind the guard (AP38); the
    # commands AP38 keeps blocked are refused by name (Claude Code would run them inside the folder)
    assert allowed == ["Read", "Write", "Edit", "Glob", "Grep"] + [f"Bash(python tools/{t}.py:*)" for t in
                                                                    ("board", "cells", "check", "measure", "picture", "similar", "reuse",
                                                                     "script", "ptool", "try", "report_check", "py")]
    assert argv[argv.index("--disallowedTools") + 1:] == ["WebSearch", "WebFetch", "PowerShell", "Bash(git:*)", "Bash(rm:*)", "Bash(mv:*)", "Bash(chmod:*)", "Bash(sed:*)", "Bash(pip:*)", "Bash(npm:*)", "Bash(curl:*)", "Bash(wget:*)", "Bash(awk:*)", "Bash(gawk:*)", "Bash(perl:*)", "Bash(tee:*)", "Bash(dd:*)", "Bash(install:*)", "Bash(truncate:*)", "Bash(ln:*)", "Bash(patch:*)"]
    shipped = json.loads((Path(J.__file__).with_name("job_agents.json")).read_text(encoding="utf-8"))
    cc = shipped["agents"]["claude-code"]
    assert "--restricted" in cc["argv"] and not any("dangerously" in x or "bypass" in x.lower() for x in cc["argv"])
    assert cc["models"] == ["opus", "fable", "sonnet", "haiku"] and cc["output"] == "claude-stream-json"
    assert {"{tools}", "{allowed_tools}", "{disallowed_tools}"} <= set(cc["argv"])
    cx = shipped["agents"]["codex"]
    assert cx["needs_confirmation"] is True and cx["kinds"] == ["design", "archive"] and cx["label"] == "Codex Astra"
    assert shipped["reviewer"] == {"agent": "claude-code", "model": "opus"}
    full = R.with_profile(dict(cc, name="claude-code"), "research")
    assert "Bash(python tools/check.py:*)" not in full["allowed_tools"] and "WebFetch" in full["allowed_tools"]
    assert JF.limits("design", 1)["agent_min"] == 60 and JF.limits("design", 3)["agent_min"] == 120
    assert JF.limits("archive", 24)["agent_min"] == 240 and JF.limits("brief", 0)["agent_min"] == 30


def test_a_codex_job_has_no_reviewer_and_with_the_option_claude_reviews_it(env, inproc):
    e = env
    p = e["p"]
    a = first_apts(e, 1)[0]
    # by default no reviewer either (DP25)
    j0 = propose(p, apartments=[a], agent="codex", model=None)
    ok("job_confirm", {"folder": str(p), "job": j0, "confirm": True})
    assert R.run_job(J.job_dir(p, j0))["state"] == "done"
    assert [(x["role"], x["model"]) for x in records(e)] == [("agent", "fake-astra")]
    assert list(json.loads((J.job_dir(p, j0) / "run.json").read_text(encoding="utf-8"))["steps"]) == ["agent"]
    e["record"].unlink()
    # with the review option: reviewed by Claude with the list's reviewer model (Codex credits go to drawing only)
    jid = propose(p, apartments=[a], agent="codex", model=None, review=True,
                  review_because="Please have a second agent review the designs.")
    st, r = call("job_confirm", {"folder": str(p), "job": jid})
    assert st == 409 and r["needs_confirmation"] is True
    ok("job_confirm", {"folder": str(p), "job": jid, "confirm": True})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    rec = records(e)
    assert [(x["role"], x["model"]) for x in rec] == [("agent", "fake-astra"), ("reviewer", "opus")]
    run = json.loads((J.job_dir(p, jid) / "run.json").read_text(encoding="utf-8"))
    assert run["steps"]["agent"]["tokens"] == 1234 and run["steps"]["reviewer"]["agent"] == "claude-code"
