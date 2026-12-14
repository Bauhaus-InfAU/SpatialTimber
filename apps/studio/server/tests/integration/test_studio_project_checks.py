"""A tool of the project serving a criteria line is a project check (STEP2.md section 5.3, DP24; H068): its
verdict ("the project's tool bedroom_size@1: met (18.75 m²)") is shown beside the floorplan tools' check in the job
sheet and in the edit bar, where it follows each edit step on the measure worker (an older request dropped); a tool
that cannot run (refused by the guard, stopped at its time limit) says so in plain words in place of a verdict.
`valid` and the check's words stay the floorplan tools' in every case. The `tools` route also lists the toolbox for the
Documents panel (every tool, its current version, the line it serves, older versions).

The criteria tool is the fake job agent's (`studio_fakes/fake_scripts.py`, token `tool-criteria`), proposed by an
analytics job and added through the real `tool_add` route; only fake agents run. The project is laid out from option 0
of the T2-core test building's export (read only); the jobs run in this process (`runner.run_job`, the queue's submit off), once
for the module, and every test works on its own copy of that project.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import edits as ED
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import toolbox as TB
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fake_scripts as FS   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APTS = ("F1-02", "F2-02")
APT = "F1-02"
LINE = "- [x] **Bedroom size.** Every bedroom has at least **8 m²**. <!-- id: tool-bedroom_size -->"
TAG = "bedroom_size@1"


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


def checks_of(p, jid) -> dict:
    """{proposal: (valid, target, check, project_checks)} of a job's sheet."""
    plans = ok("job_sheet", {"folder": str(p), "job": jid})["result"]["plans"]
    return {x["proposal"]: (x["valid"], x["target"], x["check"], x["project_checks"]) for x in plans}


def edit_body(p, src, **kw):
    return dict({"folder": str(p), "subdivision": "S1", "apartment": APT, "from": src}, **kw)


def edit_check(p, src, plan, seq):
    ok("edit_check", edit_body(p, src, plan=plan, ops=[{"op": "paint", "room": "l", "cells": [], "t": "2026-10-19T10:00:00"}], seq=seq))
    return ok("edit_state", edit_body(p, src))


def smaller_bedroom(plan: dict) -> dict:
    """The fake plan with the bedroom's top row given to the living room (the door moved one row lower)."""
    grid = list(plan["grid"])
    H = len(grid)
    k = H - 1 - 5
    assert set(grid[k]) == {"b"} and set(grid[k - 1]) == {"l"}, grid
    grid[k] = "l" * len(grid[k])
    doors = [d for d in plan["doors"] if d["from"] == "entrance"]
    doors += [{"room": "b", "from": "l", "at": [0.5, 5]}, {"room": "b", "from": "l", "at": [1.5, 5]}]
    return dict(plan, grid=grid, doors=doors)


def set_number(p, n) -> None:
    f = p / "brief" / "criteria.md"
    text = f.read_text(encoding="utf-8")
    import re
    new = re.sub(r"(Every bedroom has at least \*\*)[^*]+(\*\*)", rf"\g<1>{n} m²\g<2>", text)
    assert new != text or f"**{n} m²**" in text
    f.write_bytes(new.encode("utf-8"))


def plan_file(p, pid) -> dict:
    return json.loads(J.plan_path(p, pid).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    """J1: a design of F1-02 and F2-02, both accepted; J2: candidates A to C for F1-02; the sheets' and an edit's checks
    before any project tool; J3 proposes the criteria tool `bedroom_size`, T1 added by the architect's click."""
    tmp = tmp_path_factory.mktemp("project_checks")
    q = Q.Queue()
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp)))
        mp.setenv("FAKE_JOB_RECORD", str(tmp / "record.jsonl"))
        mp.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
        mp.setenv("STC_STUDIO_WORKER", "inline")
        mp.setattr(J, "QUEUE", q)
        mp.setattr(q, "submit", lambda out: None)
        W.clear()
        p = JP.make_project(tmp / "proj", JP.t2core())
        j1 = run(p)
        j2 = run(p, apartments=["F1-02"], instructions="Three candidates. FAKE:candidates")
        ok("accept", {"folder": str(p), "proposals": [f"{j1}/{a}/A" for a in APTS]})
        before = {**checks_of(p, j1), **checks_of(p, j2)}
        src = f"{j1}/{APT}/A"
        plan = plan_file(p, src)
        e0 = edit_check(p, src, plan, 1)["check"]
        e1 = edit_check(p, src, smaller_bedroom(plan), 2)["check"]
        ok("edit_discard", edit_body(p, src))
        tests = f"{j1}/F1-02/A,{j1}/F2-02/A,{j2}/F1-02/B"
        j3 = run(p, kind="analytics", instructions=f"Make a tool for the bedroom size. FAKE:tool-criteria TESTS:{tests}")
        chk = json.loads((J.job_dir(p, j3) / "result" / "tool" / "checks.json").read_text(encoding="utf-8"))
        assert chk["ok"] is True, [c for c in chk["checks"] if not c["ok"]]
        ok("jobs", {"folder": str(p)})                  # the card is made when the jobs part settles the ended job
        cards = ok("tools", {"folder": str(p)})["cards"]
        assert [c["id"] for c in cards] == ["T1"] and cards[0]["serves"]["file"] == "criteria"
        add = ok("tool_add", {"folder": str(p), "card": "T1"})
        assert add["brief"]["file"] == "criteria" and add["brief"]["id"] == "tool-bedroom_size"
        W.wait(timeout=60)
        W.clear()
    q.close()
    return {"p": p, "jobs": (j1, j2, j3), "before": before, "edit_before": (e0, e1), "src": src, "tests": tests, "tmp": tmp}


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
    yield dict(base, p=p)
    W.wait(timeout=60)
    W.clear()
    q.close()


def same_check(before, now):
    assert (now[0], now[1], now[2]) == (before[0], before[1], before[2]), (before, now)


# ---------------------------------------------------------------------------------------------------- the sheet --

def test_the_sheet_shows_the_criteria_tool_beside_the_check_met_and_not_met(env):
    p, (j1, j2, _) = env["p"], env["jobs"]
    assert "- [x] **Bedroom size.** Every bedroom has at least **8 m²**. <!-- id: tool-bedroom_size -->" in (p / "brief" / "criteria.md").read_text(encoding="utf-8")
    assert all(pc == [] for (_, _, _, pc) in env["before"].values())          # no project tool yet: no project check
    now = {**checks_of(p, j1), **checks_of(p, j2)}
    assert set(now) == set(env["before"]) and len(now) == 5
    for pid, c in now.items():
        same_check(env["before"][pid], c)                                     # valid, target, words: the floorplan tools'
        want = FS.bedroom_value(plan_file(p, pid))
        assert want["met"] is True and want["smallest_m2"] >= 8, (pid, want)
        [e] = c[3]
        assert e["tool"] == TAG and e["current"] == TAG and e["name"] == "bedroom_size" and e["title"] == "Bedroom size"
        assert e["line"] == {"id": "tool-bedroom_size", "title": "Bedroom size."} and e["state"] == "met" and e["reason"] is None
        assert e["value"] == want["smallest_m2"] and e["unit"] == "m²" and e["stale"] is False
        assert e["words"] == f"the project's tool {TAG}: met ({want['smallest_m2']:g} m²)", e["words"]
        doc = json.loads(TB.cache_file(p, "bedroom_size", 1, pid).read_text(encoding="utf-8"))
        assert doc["tool"] == TAG and doc["value"] == want and doc["refused"] is False
    # The architect raises the line's number: not met, the check unchanged
    set_number(p, 500)
    now = {**checks_of(p, j1), **checks_of(p, j2)}
    for pid, c in now.items():
        same_check(env["before"][pid], c)
        [e] = c[3]
        want = FS.bedroom_value(plan_file(p, pid), need=500)
        assert e["state"] == "not met" and want["met"] is False and e["value"] == want["smallest_m2"]
        assert e["words"] == f"the project's tool {TAG}: not met ({want['smallest_m2']:g} m²)"
    # the line unticked: no project check
    f = p / "brief" / "criteria.md"
    f.write_bytes(f.read_bytes().replace(b"- [x] **Bedroom size.**", b"- [ ] **Bedroom size.**"))
    now = checks_of(p, j1)
    assert all(c[3] == [] for c in now.values())
    for pid, c in now.items():
        same_check(env["before"][pid], c)


def test_a_refused_run_says_so_in_place_of_a_verdict_in_the_sheet(env):
    p, (j1, _, _) = env["p"], env["jobs"]
    set_number(p, 999)                    # the fake tool then reads a file outside its inputs: the guard refuses it
    now = checks_of(p, j1)
    assert len(now) == 2
    for pid, c in now.items():
        same_check(env["before"][pid], c)
        [e] = c[3]
        assert e["state"] == "could not run" and e["reason"] == "refused" and e["value"] is None, e
        assert e["words"].startswith(f"the project's tool {TAG} could not run: the guard refused what it tried (open: reading "), e["words"]
        assert "stc-fake-outside" in e["words"] and " met" not in e["words"]
        doc = json.loads(TB.cache_file(p, "bedroom_size", 1, pid).read_text(encoding="utf-8"))
        assert doc["refused"] is True and doc["value"] is None and "REFUSED by the script guard" in doc["error"]


def test_a_tool_stopped_at_its_time_limit_says_so_in_the_sheet_and_the_edit_bar(env, monkeypatch):
    p, (j1, _, _) = env["p"], env["jobs"]
    monkeypatch.setattr(TB, "BATCH_S", 2.0)
    monkeypatch.setattr(TB, "ITEM_S", 0.4)
    monkeypatch.setattr(ED, "EDIT_TOOL_S", 3.0)
    set_number(p, 998)                    # the fake tool never ends
    now = checks_of(p, j1)
    for pid, c in now.items():
        same_check(env["before"][pid], c)
        [e] = c[3]
        assert e["state"] == "could not run" and e["reason"] == "timed out", e
        assert e["words"] == f"the project's tool {TAG} could not run: it took longer than its time limit"
        assert json.loads(TB.cache_file(p, "bedroom_size", 1, pid).read_text(encoding="utf-8"))["timed_out"] is True
    s = edit_check(p, env["src"], plan_file(p, env["src"]), 1)
    assert s["check"]["valid"] == env["edit_before"][0]["valid"] and s["check"]["words"] == env["edit_before"][0]["words"]
    [e] = s["project"]["checks"]
    assert s["project"]["seq"] == 1 and s["project"]["state"] == "done"
    assert e["state"] == "could not run" and e["reason"] == "timed out" and e["words"].endswith("it took longer than its time limit")


# ----------------------------------------------------------------------------------------------------- the edit bar --

def test_the_edit_bar_gives_the_verdict_with_each_step_met_not_met_and_refused(env):
    p, src = env["p"], env["src"]
    e0, e1 = env["edit_before"]
    plan = plan_file(p, src)
    small = smaller_bedroom(plan)
    for seq, pl, before in ((1, plan, e0), (2, small, e1)):
        s = edit_check(p, src, pl, seq)
        assert s["seq"] == seq and s["state"] == "done"
        assert {k: s["check"][k] for k in ("valid", "target_met", "words", "failed")} == {k: before[k] for k in ("valid", "target_met", "words", "failed")}
        want = FS.bedroom_value(pl)
        pr = s["project"]
        assert pr["seq"] == seq and pr["state"] == "done" and pr["error"] is None
        [e] = pr["checks"]
        assert e["tool"] == TAG and e["state"] == ("met" if want["met"] else "not met") and e["value"] == want["smallest_m2"]
        assert e["words"] == f"the project's tool {TAG}: {e['state']} ({want['smallest_m2']:g} m²)"
    assert FS.bedroom_value(small)["smallest_m2"] < FS.bedroom_value(plan)["smallest_m2"]
    # the number the architect sets reaches the tool at the next step
    set_number(p, 500)
    s = edit_check(p, src, small, 3)
    [e] = s["project"]["checks"]
    assert e["state"] == "not met" and s["check"]["valid"] == e1["valid"] and s["check"]["words"] == e1["words"]
    # a refused run, in plain words beside the check
    set_number(p, 999)
    s = edit_check(p, src, small, 4)
    [e] = s["project"]["checks"]
    assert s["project"]["seq"] == 4 and e["state"] == "could not run" and e["reason"] == "refused"
    assert e["words"].startswith(f"the project's tool {TAG} could not run: the guard refused what it tried (open: reading ")
    assert s["check"]["valid"] == e1["valid"] and s["check"]["words"] == e1["words"] and s["check"]["failed"] == e1["failed"]
    # a malformed plan: the check says why, no project check runs
    bad = dict(small, grid=small["grid"][:-1])
    s = edit_check(p, src, bad, 5)
    assert s["plan_problems"] and s["project"]["seq"] == 5 and s["project"]["checks"] == []
    # without a tool serving a ticked criteria line the answer has no project part
    f = p / "brief" / "criteria.md"
    f.write_bytes(f.read_bytes().replace(b"- [x] **Bedroom size.**", b"- [ ] **Bedroom size.**"))
    s = edit_check(p, src, small, 6)
    assert s["seq"] == 6 and s["project"] is None and s["check"]["valid"] == e1["valid"]


def test_the_edit_bar_follows_the_newest_step_on_the_worker(env, monkeypatch):
    monkeypatch.delenv("STC_STUDIO_WORKER")
    W.clear()
    p, src = env["p"], env["src"]
    plan = plan_file(p, src)
    small = smaller_bedroom(plan)
    for seq, pl in ((1, plan), (2, plan), (3, small)):
        ok("edit_check", edit_body(p, src, plan=pl, ops=[{"op": "paint", "room": "l", "cells": []}], seq=seq))
    s = ok("edit_state", edit_body(p, src))
    assert s["project"] is not None and s["project"]["seq"] == 3          # the page waits for the newest step's
    assert W.wait(timeout=60)
    s = ok("edit_state", edit_body(p, src))
    assert s["seq"] == 3 and s["state"] == "done" and s["project"]["seq"] == 3 and s["project"]["state"] == "done"
    [e] = s["project"]["checks"]
    assert e["value"] == FS.bedroom_value(small)["smallest_m2"]


# ------------------------------------------------------------------------------------- the Documents panel's list --

def test_the_tools_route_lists_the_toolbox_with_versions_and_the_files_of_each(env):
    p, (j1, _, j3) = env["p"], env["jobs"]
    tb = ok("tools", {"folder": str(p)})["toolbox"]
    assert [t["name"] for t in tb] == ["bedroom_size"]
    t = tb[0]
    assert t["v"] == 1 and t["tag"] == TAG and t["title"] == "Bedroom size" and t["job"] == j3 and t["card"] == "T1"
    assert t["serves"] == {"file": "criteria", "id": "tool-bedroom_size", "in_brief": True, "ticked": True, "title": "Bedroom size.",
                           "text": "**Bedroom size.** Every bedroom has at least **8 m²**."}
    assert [v["v"] for v in t["versions"]] == [1] and t["versions"][0]["current"] is True
    for path, check in (("tool.json", lambda d: d["explains"].startswith("Whether every bedroom")),
                        ("checks.json", lambda d: d["ok"] is True and len(d["checks"]) == 7),
                        ("tool.py", lambda d: b"def measure(brief, plan, line)" in d)):
        st, data, _ = call("tool_file", method="GET", query={"folder": str(p), "tool": "bedroom_size", "v": "1", "path": path})
        assert st == 200 and check(data), path
    # a second version: listed first, the first under it; the verdicts name the new version
    j4 = run(p, kind="analytics", instructions=f"Again. FAKE:tool-criteria TESTS:{env['tests']}")
    ok("jobs", {"folder": str(p)})
    c2 = next(c for c in ok("tools", {"folder": str(p)})["cards"] if c["job"] == j4)
    assert c2["version"] == 2 and c2["replaces"] == 1
    ok("tool_add", {"folder": str(p), "card": c2["id"]})
    t = ok("tools", {"folder": str(p)})["toolbox"][0]
    assert t["v"] == 2 and [(v["v"], v["current"]) for v in t["versions"]] == [(2, True), (1, False)]
    assert (p / "brief" / "criteria.md").read_text(encoding="utf-8").count("<!-- id: tool-bedroom_size -->") == 1
    [e] = checks_of(p, j1)[f"{j1}/{APT}/A"][3]
    assert e["tool"] == "bedroom_size@2" and e["state"] == "met"
    # while version 2 is computed a design shows version 1's verdict, marked so, but only for the line as it was then
    shutil.rmtree(p / "cache" / "ptools" / "bedroom_size@2")
    [e] = TB.project_checks(p, f"{j1}/{APT}/A", queue=False)
    assert e["tool"] == TAG and e["current"] == "bedroom_size@2" and e["stale"] is True and e["state"] == "met"
    assert e["words"].endswith("; from version 1 while bedroom_size@2 is computed"), e["words"]
    set_number(p, 500)
    [e] = TB.project_checks(p, f"{j1}/{APT}/A", queue=False)
    assert e["state"] == "computing" and e["tool"] == "bedroom_size@2" and e["stale"] is False
    assert e["words"] == "the project's tool bedroom_size@2 is computing this design"
    # an empty toolbox: an empty list
    q = env["tmp"] / "empty"
    shutil.copytree(env["p"], q, ignore=shutil.ignore_patterns("toolbox"))
    assert ok("tools", {"folder": str(q)})["toolbox"] == []
