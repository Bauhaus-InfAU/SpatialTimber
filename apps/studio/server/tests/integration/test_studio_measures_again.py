"""A plan's measures at the current tools (T018 H106, after H105's measures fix): a job's
`<k>.measures.json` is the record of its run, with the values of the tools that measured it; where the design sheet and
the archive add read a plan's measures they use the values of the tools in use now when the job's tools stamp differs.

- the sheet: a job file with an old stamp shows the current value and the note "Measured again with the current tools.";
  while the measure worker is on it the job's value with the note that it is being measured again; a plan of the
  current tools shows its own file without a note and without any worker task;
- the archive add: `item(..., current=True)` (the add itself, on its thread) holds the current values and computes them
  there when the worker has not; the pre-check reads the job's file and queues nothing;
- the job's own files stay as they are (byte for byte).

Only fake agents and the archive stand-in are used; no real agent is called.
"""
from __future__ import annotations

import json
import sys
import threading
from pathlib import Path

import pytest

from stc.floorplan import tools as TL
from stc_studio import archive_add as AA
from stc_studio import desk as DK
from stc_studio import jobs as J
from stc_studio import measures_now as MN
from stc_studio import perf as PF
from stc_studio import queue as Q
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import archive_standin as AS   # noqa: E402

from test_studio_archive_add import call, env, ingest, ok, routes, run   # noqa: E402,F401  (fixtures and helpers)

OLD_AREA = 1.0          # what the "older tools" measured for net-floor-area
NOW_AREA = 25.92        # the current tools: F1-02's 72 cells inside the walls (AP49, H127; 28.125 m2 on the centre lines)


def row(sheet, design, lid):
    return next(r for r in sheet["details"][design]["measures"] if r["id"] == lid)


def files_of(p, design):
    return {n: J.plan_path(p, design, n).read_bytes() for n in ("measures", "values", "layout")}


def age(p, design):
    """Make the job's record of `design` that of older tools: another stamp id, another net floor area."""
    vf, mf = J.plan_path(p, design, "values"), J.plan_path(p, design, "measures")
    v = json.loads(vf.read_text(encoding="utf-8"))
    assert v["values"]["net-floor-area"]["area_m2"] == NOW_AREA
    v["stamp"] = dict(v["stamp"], id="older", geom="geom@old")
    v["values"]["net-floor-area"]["area_m2"] = OLD_AREA
    Q.dump(vf, v)
    m = json.loads(mf.read_text(encoding="utf-8"))
    m["measures"]["net-floor-area"]["area_m2"] = OLD_AREA
    Q.dump(mf, m)


@pytest.fixture
def two(env, monkeypatch):
    """J1: F1-02 (its record aged) and F1-04 (current), both accepted."""
    p = env["p"]
    jid = run(p, apartments=["F1-02", "F1-04"])
    ok("accept", {"folder": str(p), "job": jid, "all": True})
    old, cur = f"{jid}/F1-02/A", f"{jid}/F1-04/A"
    details = ok("job_sheet", {"folder": str(p), "job": jid})["details"]
    rows = {d: details[d]["measures"] for d in (old, cur)}      # what the tools measure now
    age(p, old)
    W.clear()
    yield {**env, "job": jid, "old": old, "cur": cur, "rows": rows}
    W.wait(timeout=30)
    W.clear()


def test_the_sheet_shows_the_current_value_and_says_so_the_job_files_stay(two, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    p, old, cur = two["p"], two["old"], two["cur"]
    before = {d: files_of(p, d) for d in (old, cur)}
    sh = ok("job_sheet", {"folder": str(p), "job": two["job"]})
    assert row(sh, old, "net-floor-area")["value"].startswith(f"{NOW_AREA:.2f}"), "the value of the current tools"
    assert sh["details"][old]["measures"] == two["rows"][old], "every line is what the current tools measure, as before the record was aged"
    assert sh["details"][old]["measures_note"] == {"state": "again", "words": MN.AGAIN, "words_code": {"text": MN.AGAIN, "code": "measure.again", "params": {}}}
    assert "again" in MN.AGAIN and MN.AGAIN.startswith("Measured again with the current tools")
    # the plan whose record is of the current tools: its own file, no note
    assert sh["details"][cur]["measures"] == two["rows"][cur] and sh["details"][cur]["measures_note"] is None
    # AP62 (H160): the sheet names the measure daylight-depth "Daylight" (the brief keeps "Dark area")
    dd = [r for r in sh["details"][cur]["measures"] if r["id"] == "daylight-depth"]
    assert [r["name"] for r in dd] == ["Daylight"] * len(dd) and sh["details"][cur]["lines"].get("measures:daylight-depth", "Daylight") == "Daylight"
    assert not PF.cache_path(p, cur).exists() and PF.cache_path(p, old).is_file()
    # the job's own files are the record of the run: untouched
    assert {d: files_of(p, d) for d in (old, cur)} == before
    assert json.loads(before[old]["measures"])["measures"]["net-floor-area"]["area_m2"] == OLD_AREA
    # asked again: the same, from the worker's stored values
    sh2 = ok("job_sheet", {"folder": str(p), "job": two["job"]})
    assert sh2["details"][old]["measures"] == sh["details"][old]["measures"] and sh2["details"][old]["measures_note"]["state"] == "again"


def test_while_the_worker_is_on_it_the_jobs_value_with_a_note_then_the_new_one(two, monkeypatch):
    monkeypatch.delenv("STC_STUDIO_WORKER", raising=False)
    p, old = two["p"], two["old"]
    gate = threading.Event()
    real = PF.compute

    def held(p_, design):
        assert gate.wait(60)
        return real(p_, design)
    monkeypatch.setattr(PF, "compute", held)
    sh = ok("job_sheet", {"folder": str(p), "job": two["job"]})
    assert row(sh, old, "net-floor-area")["value"].startswith("1.00"), "still the run's value"
    assert sh["details"][old]["measures_note"] == {"state": "computing", "words": MN.COMPUTING, "words_code": {"text": MN.COMPUTING, "code": "measure.computing", "params": {}}}
    gate.set()
    assert W.wait(PF.worker_key(p, old), timeout=60)
    sh = ok("job_sheet", {"folder": str(p), "job": two["job"]})
    assert row(sh, old, "net-floor-area")["value"].startswith(f"{NOW_AREA:.2f}")
    assert sh["details"][old]["measures_note"]["state"] == "again"


def test_a_plan_of_the_current_tools_queues_nothing(two, monkeypatch):
    monkeypatch.delenv("STC_STUDIO_WORKER", raising=False)
    p, cur = two["p"], two["cur"]
    calls = []
    real = W.submit
    monkeypatch.setattr(W, "submit", lambda key, fn, priority=W.NORMAL: (calls.append(key), real(key, fn, priority))[1])
    stored = json.loads(J.plan_path(p, cur, "measures").read_text(encoding="utf-8"))
    doc, note = MN.measures_now(p, cur, {}, stored)
    assert doc is stored and note is None and calls == [], "the same stamp: its own record, no note, no task"


def test_the_archive_add_takes_the_current_values_and_the_precheck_reads_the_job_file(two):
    p, old, cur = two["p"], two["old"], two["cur"]
    before = {d: files_of(p, d) for d in (old, cur)}
    it = AA.item(p, old)                                   # the pre-check: the job's record, nothing computed
    assert it["reports"]["measures"]["measures"]["net-floor-area"]["area_m2"] == OLD_AREA
    assert not PF.cache_path(p, old).exists()
    now = AA.item(p, old, current=True)                    # the add itself
    assert now["reports"]["measures"]["measures"]["net-floor-area"]["area_m2"] == NOW_AREA, "computed there, not older"
    assert PF.cache_path(p, old).is_file()
    assert now["reports"]["measures"]["format"] == "floorplan-designer-measures@2"
    assert now["reports"]["measures"]["measures"].keys() == it["reports"]["measures"]["measures"].keys(), "the job's ticked lines"
    # a plan of the current tools: its own record, nothing computed
    assert AA.item(p, cur, current=True)["reports"]["measures"] == json.loads(before[cur]["measures"])
    assert not PF.cache_path(p, cur).exists()
    assert {d: files_of(p, d) for d in (old, cur)} == before


def test_the_add_sends_the_current_values_to_the_archive(two, monkeypatch, capsys):
    p = two["p"]
    old = two["old"]
    seen = []
    real = AS.add_designs

    def spy(home, items, near_ok, at):
        seen.extend(items)
        return real(home, items, near_ok, at)
    monkeypatch.setattr(AS, "add_designs", spy)
    (p / "orchestrator" / "notes" / "add.json").write_text(json.dumps({"designs": [old], "note": "one"}), encoding="utf-8")
    assert DK.main(["--project", str(p), "archive-add", "notes/add.json"]) == 0
    capsys.readouterr()
    ingest(p, 1)
    assert not PF.cache_path(p, old).exists(), "the card's pre-check computed nothing"
    ok("archive_confirm", {"folder": str(p), "card": "R1", "near": []})
    AA.wait(p, "R1")
    assert AA.ledger(p)["cards"]["R1"]["state"] == "done", AA.ledger(p)["cards"]["R1"]
    (sent,) = seen
    assert sent["design"] == old and sent["reports"]["measures"]["measures"]["net-floor-area"]["area_m2"] == NOW_AREA
    assert json.loads(J.plan_path(p, old, "measures").read_text(encoding="utf-8"))["measures"]["net-floor-area"]["area_m2"] == OLD_AREA


def test_what_cannot_be_measured_again_leaves_the_record(two, monkeypatch):
    p, old = two["p"], two["old"]
    stored = json.loads(J.plan_path(p, old, "measures").read_text(encoding="utf-8"))
    # no record at all: nothing to show again
    assert MN.measures_now(p, old, {}, None) == (None, None)
    # a plan the worker cannot read: the record stands, and the add does not fail
    monkeypatch.setattr(PF, "compute", lambda p_, d_: (_ for _ in ()).throw(RuntimeError("no")))
    assert MN.measures_now(p, old, {}, stored, wait=True) == (stored, None)
    # the tools' stamp not known yet: the record stands, no note
    monkeypatch.setattr(PF, "tools_stamp_id", lambda queue=True: None)
    assert MN.measures_now(p, old, {}, stored) == (stored, None)
