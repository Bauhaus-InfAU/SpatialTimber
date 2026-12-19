"""The Numbers of the studio (AP16; STEP2.md section 4, WP1, H062): `values.json` of every plan, the rows
of the `performance` route for a selection, a floor and the building, recalculation (a line unticked, added in words,
its number changed; a preview; a design measured before the Numbers; an older tool version), `view/numbers.md`, an
analytics job's values, and the measure worker (latest wins per key, priority, a failing task, the same values as run
serially).

Only the fake job agent (`studio_fakes/fake_job_agent.py`) is started, through the runner's adapter path; no real
agent is called. The project is laid out from option 0 of the T2-core test building's export (read only) in a temporary folder;
the jobs run in this process (`runner.run_job`, the queue's submit switched off), once for the module, and every test
works on its own copy of that project.
"""
from __future__ import annotations

import json
import shutil
import sys
import threading
import time
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL
from stc_studio import app as A
from stc_studio import jobs as J
from stc_studio import perf as PF
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APTS = ("F1-02", "F2-02")          # two small apartments on two floors keep the measures quick


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def ok(path, body, status=200):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    r = json.loads(data) if "json" in ctype else data
    assert st == status, r
    return r


def propose(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(**kw))
    assert probs == [], probs
    return J.add_proposal(p, doc, 1)


def run(p, **kw) -> str:
    jid = propose(p, **kw)
    ok("job_confirm", {"folder": str(p), "job": jid})
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return jid


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    """The project with J1 (a design for F1-02 and F2-02, both accepted), J2 (candidates A to C for F1-02) and J3 (an
    analytics job), made once."""
    tmp = tmp_path_factory.mktemp("perf")
    release = tmp / "release"
    release.mkdir()
    q = Q.Queue()
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp)))
        mp.setenv("FAKE_JOB_RELEASE", str(release))
        mp.setenv("FAKE_JOB_RECORD", str(tmp / "record.jsonl"))
        mp.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
        mp.setattr(J, "QUEUE", q)
        mp.setattr(q, "submit", lambda out: None)
        p = JP.make_project(tmp / "proj", JP.t2core())
        j1 = run(p, apartments=list(APTS))
        j2 = run(p, apartments=["F1-02"], instructions="Three candidates. FAKE:candidates")
        j3 = run(p, kind="analytics", apartments=["F1-02", "F2-02"], title="Storage", instructions="Compute the storage.")
        ok("accept", {"folder": str(p), "proposals": [f"{j1}/{a}/A" for a in APTS]})
    (release / "all").write_text("go")
    q.close()
    return {"p": p, "jobs": (j1, j2, j3)}


@pytest.fixture
def env(base, tmp_path, monkeypatch):
    p = tmp_path / "proj"
    shutil.copytree(base["p"], p)
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    W.clear()
    yield {"p": p, "jobs": base["jobs"]}
    W.wait(timeout=30)
    W.clear()


def perf(p, scope, **kw):
    return ok("performance", {"folder": str(p), "scope": scope, **kw})


def row(ans, lid):
    return next((r for r in ans["rows"] if r["id"] == lid), None)


def measures_of(p, design):
    return json.loads(J.plan_path(p, design, "measures").read_text(encoding="utf-8"))


def set_measures(p, fn):
    f = Path(p) / "brief" / "measures.md"
    f.write_text(fn(f.read_text(encoding="utf-8")), encoding="utf-8")


def counting_submits(monkeypatch):
    calls = []
    real = W.submit

    def spy(key, fn, priority=W.NORMAL):
        calls.append(key)
        return real(key, fn, priority)
    monkeypatch.setattr(W, "submit", spy)
    return calls


def test_values_json_of_every_plan_and_the_rows_of_a_selection_a_floor_and_the_building(env):
    p, (j1, j2, _) = env["p"], env["jobs"]
    files = DF.load(J.job_dir(p, j1) / "agent" / "design")
    for d in [f"{j1}/{a}/A" for a in APTS] + [f"{j2}/F1-02/{k}" for k in "ABC"]:
        v = json.loads(J.plan_path(p, d, "values").read_text(encoding="utf-8"))
        assert v["format"] == TL.VALUES_FORMAT and v["stamp"] == json.loads(json.dumps(TL.tools_stamp()))
        assert TL.measure_lines(v, files) == measures_of(p, d), d
    area = {a: measures_of(p, f"{j1}/{a}/A")["measures"]["net-floor-area"]["area_m2"] for a in APTS}
    n_apts = len(JP.t2core()["apartments"])
    b = perf(p, {"building": True})
    assert b["computing"] == 0 and b["stale"] == 0 and b["scope"]["kind"] == "building" and len(b["scope"]["apartments"]) == n_apts
    ticked = [DF.label(x) for x in DF.ticked(DF.load(Path(p) / "brief"), "measures")]
    # the ticked lines, then the Shafts line, a building measure of its own (H312, R48)
    assert [r["id"] for r in b["rows"]] == ticked + ["shafts"]
    nfa = row(b, "net-floor-area")
    assert nfa["status"] == "tool" and nfa["value"] == round(sum(area.values()), 4) and nfa["rule"] == "sum"
    assert nfa["counts"]["counted"] == 2 and nfa["counts"]["without_design"] == n_apts - 2
    assert nfa["note"].startswith(f"2 of {n_apts} apartments counted; {n_apts - 2} without a design")
    assert nfa["title"] == "Net floor area." or nfa["title"].startswith("Net floor area")
    # the line's sentence, for the row's explanation (H085); the master's measures lines are shortened since 2026-11-22 (T021,
    # kept by IN35: "the rest of the shortening of the measures stays"); before: "The floor area inside the apartment outline"
    assert nfa["text"].startswith("The sum of the floor areas of all rooms")
    assert [f["floor"] for f in b["floors"]] == [1, 2, 3]
    f1 = perf(p, {"floor": 1})
    assert f1["scope"]["label"] == "Floor 1" and all(a.startswith("F1-") for a in f1["scope"]["apartments"])
    assert row(f1, "net-floor-area")["value"] == area["F1-02"]
    sel = perf(p, {"apartments": ["F2-02"]})
    r = row(sel, "net-floor-area")
    assert r["value"] == area["F2-02"] and r["counts"]["apartments"] == 1
    (e,) = r["per_apartment"]
    assert (e["apartment"], e["design"], e["from"], e["state"]) == ("F2-02", f"{j1}/F2-02/A", "tool", "ok")
    assert e["version"] == TL.tools_stamp()["id"]
    sp = row(sel, "apartment-furniture-score")
    assert sp["value"] == measures_of(p, f"{j1}/F2-02/A")["measures"]["apartment-furniture-score"]["score"]


def test_unticking_a_line_removes_its_row_without_any_worker_task(env, monkeypatch):
    p = env["p"]
    perf(p, {"building": True})
    calls = counting_submits(monkeypatch)
    set_measures(p, lambda t: t.replace("- [x] **Net floor area.**", "- [ ] **Net floor area.**"))
    b = perf(p, {"building": True})
    assert row(b, "net-floor-area") is None and row(b, "room-area") is not None
    assert calls == [], "labelled again from the stored values"


def test_a_line_in_words_gives_no_tool_and_a_changed_number_gives_judge(env, monkeypatch):
    p = env["p"]
    calls = counting_submits(monkeypatch)
    set_measures(p, lambda t: t.rstrip("\n") + "\n- [x] **Storage.** The storage area of the apartment, in m². <!-- id: storage-area -->\n"
                 "- [x] A line in words without an id.\n")
    set_measures(p, lambda t: t.replace("**3.75 m**", "**4 m**", 1))
    b = perf(p, {"apartments": list(APTS)})
    st = row(b, "storage-area")
    assert st["status"] == "no_tool" and st["no_tool"] == "No tool computes this line" and st["value"] is None
    assert st["counts"]["judge"] == 2
    words = next(r for r in b["rows"] if r["id"].startswith("line-"))
    assert words["status"] == "no_tool" and "no id" in words["why"]
    dd = row(b, "daylight-depth")
    assert dd["status"] == "judge" and dd["value"] is None and "differ" in dd["why"]
    tool = [json.loads(J.plan_path(p, f"{env['jobs'][0]}/{a}/A", "values").read_text(encoding="utf-8"))["values"]["daylight-depth"] for a in APTS]
    assert dd["help"]["value"] == round(sum(t["dark_area_m2"] for t in tool), 4)
    assert dd["help"]["label"] == "the tools' value with their own numbers"
    assert calls == []


def test_a_preview_counts_with_the_previewed_design(env):
    p, (j1, j2, _) = env["p"], env["jobs"]
    pid = f"{j2}/F1-02/B"
    b = perf(p, {"apartments": ["F1-02"]}, preview={"apartment": "F1-02", "design": pid})
    (e,) = row(b, "net-floor-area")["per_apartment"]
    assert e["design"] == pid and e["preview"] is True and row(b, "net-floor-area")["counts"]["preview"] == 1
    assert e["value"] == measures_of(p, pid)["measures"]["net-floor-area"]["area_m2"]
    assert b["apartments"][0]["preview"] is True
    plain = perf(p, {"apartments": ["F1-02"]})
    assert row(plain, "net-floor-area")["per_apartment"][0]["design"] == f"{j1}/F1-02/A"
    ok("performance", {"folder": str(p), "scope": {"building": True}, "preview": {"apartment": "F2-02", "design": pid}}, status=400)


def test_a_design_measured_before_the_numbers_is_computed_once_then_stored(env, monkeypatch):
    p, (j1, _, _) = env["p"], env["jobs"]
    d = f"{j1}/F2-02/A"
    stored = json.loads(J.plan_path(p, d, "values").read_text(encoding="utf-8"))
    J.plan_path(p, d, "values").unlink()
    calls = counting_submits(monkeypatch)
    b = perf(p, {"apartments": ["F2-02"]})
    assert [k for k in calls if k[0] == "values"] == [PF.worker_key(p, d)]
    cache = json.loads(PF.cache_path(p, d).read_text(encoding="utf-8"))
    assert cache["design"] == d and cache["inputs"] == PF.inputs_key(PF.design_files(p, d))
    assert cache["values"] == stored, "the worker's values equal the runner's (the same measures run serially)"
    assert row(b, "net-floor-area")["value"] == stored["values"]["net-floor-area"]["area_m2"]
    perf(p, {"apartments": ["F2-02"]})
    perf(p, {"building": True})
    assert len([k for k in calls if k[0] == "values"]) == 1, "afterwards every answer comes from the stored values"


def test_an_older_tool_version_shows_stale_while_the_worker_computes_again(env, monkeypatch):
    p, (j1, _, _) = env["p"], env["jobs"]
    monkeypatch.delenv("STC_STUDIO_WORKER")
    d = f"{j1}/F1-02/A"
    f = J.plan_path(p, d, "values")
    v = json.loads(f.read_text(encoding="utf-8"))
    v["stamp"] = dict(v["stamp"], id="older", geom="geom@old")
    Q.dump(f, v)
    gate = threading.Event()
    real = PF.compute

    def held(p_, design):
        assert gate.wait(60)
        return real(p_, design)
    monkeypatch.setattr(PF, "compute", held)
    a = perf(p, {"apartments": ["F1-02"]})
    assert a["stale"] == 1 and a["computing"] == 1
    e = row(a, "net-floor-area")["per_apartment"][0]
    assert e["stale"] is True and e["version"] == "older" and e["value"] is not None
    gate.set()
    assert W.wait(PF.worker_key(p, d), timeout=60)
    b = perf(p, {"apartments": ["F1-02"]})
    assert b["stale"] == 0 and b["computing"] == 0
    e = row(b, "net-floor-area")["per_apartment"][0]
    assert e["stale"] is False and e["version"] == TL.tools_stamp()["id"]
    assert PF.cache_path(p, d).is_file()


def test_view_numbers_md(env):
    p = env["p"]
    v = Path(p) / "orchestrator" / "view"
    assert PF.write_view(p, v) == ["numbers.md"]
    t = (v / "numbers.md").read_text(encoding="utf-8")
    apts = JP.t2core()["apartments"]
    n, n1 = len(apts), sum(1 for a in apts if a["floor"] == 0)
    assert "# Numbers" in t and f"## Building ({n} apartments)" in t and f"## Floor 1 ({n1} apartments)" in t and "## Floor 3" in t
    assert "Net floor area" in t and f"2 of {n} apartments counted" in t and f"1 of {n1} apartments counted" in t
    assert "—" not in t


def test_an_analytics_jobs_values_for_a_line_no_tool_computes(env):
    p, (j1, _, j3) = env["p"], env["jobs"]
    set_measures(p, lambda t: t.rstrip("\n") + "\n- [x] **Storage.** The storage area of the apartment, in m². <!-- id: storage-area -->\n")
    f = J.job_dir(p, j3) / "result" / "report.json"
    rep = json.loads(f.read_text(encoding="utf-8"))
    rep["values"] = {f"{j1}/F1-02/A": {"storage-area": {"value": 2.5, "how": "script", "script": "scripts/storage.py"}}}
    Q.dump(f, rep)
    b = perf(p, {"apartments": list(APTS)})
    st = row(b, "storage-area")
    e = {x["apartment"]: x for x in st["per_apartment"]}
    assert (e["F1-02"]["value"], e["F1-02"]["from"], e["F1-02"]["how"], e["F1-02"]["job"]) == (2.5, "agent", "script", j3)
    assert st["value"] is None, "not every apartment of the scope has a number"
    rep["values"][f"{j1}/F2-02/A"] = {"storage-area": {"value": 3.5, "how": "judgement"}}
    Q.dump(f, rep)
    b = perf(p, {"apartments": list(APTS)})
    st = row(b, "storage-area")
    assert st["from"] == "agent" and st["value"] == 3 and st["range"] == [2.5, 3.5]
    one = perf(p, {"apartments": ["F1-02"]})
    assert row(one, "storage-area")["value"] == 2.5


def test_the_route_refuses_bad_input(env):
    p = env["p"]
    for body in ({}, {"folder": str(p)}, {"folder": str(p), "scope": {"floor": 9}}, {"folder": str(p), "scope": {"apartments": ["F9-99"]}},
                 {"folder": str(p), "scope": {"building": True}, "preview": "F1-02"}):
        st, _, data = A.call_route("POST", "/api/studio/performance", {}, body)
        assert st == 400, (body, data)
    st, _, _ = A.call_route("POST", "/api/studio/performance", {}, None)
    assert st == 400


# --------------------------------------------------------------------------------------------------- the worker --

@pytest.fixture
def threaded(monkeypatch):
    monkeypatch.delenv("STC_STUDIO_WORKER", raising=False)
    W.clear()
    gate = threading.Event()
    W.submit(("t", "block"), lambda: gate.wait(30))
    yield gate
    gate.set()
    assert W.wait(timeout=30)
    W.clear()


def test_worker_latest_wins_per_key(threaded):
    ran = []
    s1 = W.submit(("t", "k"), lambda: ran.append(1) or 1)
    s2 = W.submit(("t", "k"), lambda: ran.append(2) or 2)
    assert s2 > s1 and W.state(("t", "k"))["state"] == W.QUEUED and W.state(("t", "k"))["seq"] == s2
    threaded.set()
    assert W.wait(("t", "k"), timeout=30)
    assert ran == [2] and W.state(("t", "k")) == {"seq": s2, "state": W.DONE, "result": 2, "error": None}


def test_worker_priority_and_a_failing_task(threaded):
    ran = []
    W.submit(("t", "bg"), lambda: ran.append("bg"), W.BACKGROUND)
    W.submit(("t", "n1"), lambda: ran.append("n1"))

    def bad():
        raise RuntimeError("the plan is broken")
    W.submit(("t", "bad"), bad, W.NORMAL)
    W.submit(("t", "edit"), lambda: ran.append("edit"), W.EDIT)
    threaded.set()
    assert W.wait(timeout=30)
    assert ran == ["edit", "n1", "bg"]
    s = W.state(("t", "bad"))
    assert s["state"] == W.FAILED and s["error"] == "RuntimeError: the plan is broken" and s["result"] is None
    assert W.state(("t", "nothing")) is None


def test_two_measures_on_the_worker_equal_the_same_measures_run_serially(env, monkeypatch):
    """The values of two designs computed on the worker thread at once equal the same values computed one after the other
    in this thread."""
    p, (j1, j2, _) = env["p"], env["jobs"]
    monkeypatch.delenv("STC_STUDIO_WORKER")
    ds = [f"{j1}/F1-02/A", f"{j2}/F1-02/C"]
    serial = [PF.compute(p, d) and json.loads(PF.cache_path(p, d).read_text(encoding="utf-8"))["values"] for d in ds]
    for d in ds:
        PF.cache_path(p, d).unlink()
    for d in ds:
        W.submit(PF.worker_key(p, d), lambda d=d: PF.compute(p, d))
    assert W.wait(timeout=120)
    for d, s in zip(ds, serial):
        assert W.state(PF.worker_key(p, d))["state"] == W.DONE
        assert json.loads(PF.cache_path(p, d).read_text(encoding="utf-8"))["values"] == s


def test_a_rows_target_is_the_one_its_line_states_now(env, monkeypatch):
    """H093: the target of a row comes from its measures line as the brief has it at this read; a target keeps the line
    the tools' (its number is not one of the tools'), a changed number changes the target, a line without one has none."""
    p = env["p"]
    calls = counting_submits(monkeypatch)
    b = perf(p, {"apartments": list(APTS)})
    # the master lines state five targets since 2026-10-20 (the architect): furnishability at least 90, ...; since H292 (IN80,
    # IN81) the hall share at most 15 %, which was the one line without a target this test read before
    h0 = row(b, "hall-share")
    assert h0["status"] == "tool", "a target keeps the master's hall-share line the tools'"
    t0 = h0["target"]
    assert (t0["better"], t0["value"], t0["unit"], t0["factor"], t0["words"]) == ("lower", 15, "%", 0.01, "at most 15 %")
    fs = row(b, "apartment-furniture-score")["target"]
    assert (fs["better"], fs["value"], fs["words"]) == ("higher", 90, "at least 90")
    # a line without a target has none (the master's hall-share line before H292, in its shortened words of T021
    # 2026-11-22, kept by IN35)
    set_measures(p, lambda t: t.replace("from **0** (no hall) to **1**, shown in percent. Target: at most **15 %**. <!-- id: hall-share -->",
                                        "from **0** (no hall) to **1**, shown in percent. <!-- id: hall-share -->"))
    assert row(perf(p, {"apartments": list(APTS)}), "hall-share")["target"] is None, "the hall-share line without a target"
    set_measures(p, lambda t: t.replace("from **0** (no hall) to **1**, shown in percent. <!-- id: hall-share -->",
                                        "from **0** (no hall) to **1**, shown in percent. Target: at most **12 %**. <!-- id: hall-share -->"))
    hs = row(perf(p, {"apartments": list(APTS)}), "hall-share")
    assert hs["status"] == "tool" and hs["value"] is not None
    t = hs["target"]
    assert (t["better"], t["value"], t["unit"], t["factor"], t["words"]) == ("lower", 12, "%", 0.01, "at most 12 %")
    set_measures(p, lambda t: t.replace("at most **12 %**", "at most **20 %**"))
    hs2 = row(perf(p, {"apartments": list(APTS)}), "hall-share")
    assert hs2["target"]["value"] == 20 and hs2["status"] == "tool" and hs2["value"] == hs["value"]
    assert row(perf(p, {"building": True}), "net-floor-area")["target"] is None
    assert calls == [], "labelled again from the stored values"


def test_criteria_met_counts_the_checks_of_the_interiors_in_use(env):
    """H294: per criteria line, how many interiors in use meet it (the brief's criteria rows): the two accepted designs
    of J1, each counted from its check; J2's candidates (not in use) count in none."""
    p, (j1, _, _) = env["p"], env["jobs"]
    a = ok("criteria_met", {"folder": str(p)})
    assert a["format"] == PF.CRITERIA_MET_FORMAT and a["in_use"] == 2 and a["counted"] == 2
    checks = [json.loads(J.plan_path(p, f"{j1}/{x}/A", "check").read_text(encoding="utf-8")) for x in APTS]
    assert a["lines"] == PF.criteria_counts(checks)
    crit = {x["id"] for c in checks for x in c["lines"] if x["file"] == "criteria"}
    assert set(a["lines"]) == crit and crit, "every criteria line of the checks"
    assert all(0 <= v["met"] <= v["of"] <= 2 for v in a["lines"].values())
    assert any(v["of"] == 2 for v in a["lines"].values()), "a line both interiors were judged on"
    # an interior whose outline changed since is no longer in use: not counted
    from stc_studio import project as PJ
    sid = PJ.current(p)
    bf = PJ.apartment_dir(p, sid, APTS[0]) / "brief.json"
    doc = json.loads(bf.read_text(encoding="utf-8"))
    before = PJ.outline_key(doc)
    doc["entrance_wall"] = "changed by the test"
    assert PJ.outline_key(doc) != before
    bf.write_text(json.dumps(doc), encoding="utf-8")
    b = ok("criteria_met", {"folder": str(p)})
    assert (b["in_use"], b["counted"]) == (1, 1)
    assert b["lines"] == PF.criteria_counts(checks[1:]), "only the interior of the other apartment"


# H294: `perf.criteria_counts` counts per criteria line, over one check per interior, those that judged it and those it met
def crit_line(lid, verdict, covered=True, file="criteria"):
    return {"file": file, "id": lid, "covered": covered, "verdict": verdict, "how": "tool" if covered else "none"}


def test_criteria_counts_per_line_the_interiors_that_judged_it_and_those_it_met():
    a = {"lines": [crit_line("min-room-area", "met"), crit_line("loggia-entry", "not applicable", covered=False), crit_line("max-corners", "not met")]}
    b = {"lines": [crit_line("min-room-area", "not met"), crit_line("loggia-entry", "met"), crit_line("max-corners", "met")]}
    c = {"lines": [crit_line("min-room-area", "met"), crit_line("loggia-entry", "not applicable", covered=False), crit_line("max-corners", "met")]}
    assert PF.criteria_counts([a, b, c]) == {
        "min-room-area": {"met": 2, "of": 3},
        "loggia-entry": {"met": 1, "of": 1},
        "max-corners": {"met": 2, "of": 3},
    }


def test_criteria_counts_lines_of_other_files_a_line_left_to_judge_and_an_interior_without_a_check_count_in_neither():
    a = {"lines": [crit_line("little-hall-area", "met"), crit_line("a-goal", "reported", file="goals"), crit_line("in-words", "judge", covered=False),
                   crit_line("reported-only", "reported")]}
    out = PF.criteria_counts([a, None, {"lines": None}, "broken"])
    assert out == {"little-hall-area": {"met": 1, "of": 1}, "in-words": {"met": 0, "of": 0}, "reported-only": {"met": 0, "of": 0}}
    assert PF.criteria_counts([]) == {}


def test_criteria_met_route_is_listed():
    assert ("POST", PF.PREFIX + "criteria_met") in PF.ROUTES
