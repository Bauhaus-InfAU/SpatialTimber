"""D3 round 3 (GL-A, Generated.dc.html): where a layout comes from and the criteria it does not meet. Every row of an
apartment's design list (`designs`) and every plan of a design sheet (`job_sheet`) carries `unmet`: the criteria lines
of the brief the plan does not meet, `[{id, name}]`, named as the sheet's Check names them, heaviest first; for a
layout of the layout generator the lines its `source.broken` names are merged in; [] when all are met, None when the
plan was never checked.

Only the fake job agent is started, in this process (`runner.run_job`). No real agent is called.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import sheet as SH

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path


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
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", data)
    yield {"p": p, "apts": [a["id"] for a in data["apartments"]][1:3]}
    q.close()


def ok(path, body=None):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    r = json.loads(data) if "json" in ctype else data
    assert st == 200, r
    return r


def run(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    return jid


def line(id_, verdict, file="criteria"):
    return {"file": file, "id": id_, "covered": True, "verdict": verdict, "how": "tool", "why": f"{id_}: {verdict}"}


def test_unmet_criteria_on_the_designs_list_and_the_sheet(env):
    p = env["p"]
    a, b = env["apts"]
    jid = run(p, apartments=[a, b], title="Plans")
    d = J.job_dir(p, jid)
    crit = d / "agent" / "design" / "criteria.md"
    crit.parent.mkdir(parents=True, exist_ok=True)
    crit.write_text("# Criteria\n\n- [x] **Window in every habitable room.** Every room has one. <!-- id: window-habitable -->\n"
                    "- [x] Rooms at least **2.35** m wide. <!-- id: min-room-width -->\n", encoding="utf-8")
    plans = d / "result" / "plans"
    # a: checked, two criteria not met (a goal not met is not a criterion), the order heaviest first
    (plans / a / "A.check.json").write_text(json.dumps({"lines": [
        line("min-room-width", "not met"), line("window-habitable", "not met"), line("max-corners", "met"),
        line("some-goal", "not met", "goals"), line("bedroom-largest", "not applicable")]}), encoding="utf-8")
    # b: never checked, then a generated layout of b with lines broken and no check
    (plans / b / "A.check.json").unlink(missing_ok=True)

    w = ok("designs", {"folder": str(p)})["apartments"]
    ra = next(x for x in w[a]["designs"] if x["id"] == f"{jid}/{a}/A")
    assert {x["id"] for x in ra["unmet"]} == {"min-room-width", "window-habitable"}
    names = {x["id"]: x["name"] for x in ra["unmet"]}
    assert names["window-habitable"] == "Window in every habitable room"   # the line's own title
    assert names["min-room-width"]                                          # its plain words, else its id
    rb = next(x for x in w[b]["designs"] if x["id"] == f"{jid}/{b}/A")
    assert rb["unmet"] is None

    lay_f = plans / b / "A.layout.json"
    lay = json.loads(lay_f.read_text(encoding="utf-8"))
    lay["source"] = {"kind": "generated", "seed": 7, "broken": ["min-room-width", "not valid"], "complies": False}
    lay_f.write_text(json.dumps(lay), encoding="utf-8")
    s = J.plan_summary(p, f"{jid}/{b}/A")
    assert s["source"]["kind"] == "generated"
    assert s["unmet"] == [{"id": "min-room-width", "name": names["min-room-width"]}]   # the aggregate left out

    # all met: an empty list
    (plans / b / "A.check.json").write_text(json.dumps({"lines": [line("max-corners", "met")]}), encoding="utf-8")
    lay["source"] = {"kind": "archive"}
    lay_f.write_text(json.dumps(lay), encoding="utf-8")
    assert J.plan_summary(p, f"{jid}/{b}/A")["unmet"] == []

    # the design sheet's plans carry the same
    sh = SH.job_sheet(p, jid)
    by = {x["proposal"]: x for x in sh["result"]["plans"]}
    assert {x["id"] for x in by[f"{jid}/{a}/A"]["unmet"]} == {"min-room-width", "window-habitable"}
    assert by[f"{jid}/{b}/A"]["unmet"] == []


def test_unmet_lines_merges_and_orders():
    chk = {"lines": [line("x-light", "not met"), line("programme-rooms", "not met"), line("y", "met")]}
    out = J.unmet_lines(Path("nowhere"), chk, {"kind": "generated", "broken": ["programme-rooms", "z-extra"]})
    ids = [x["id"] for x in out]
    assert sorted(ids) == ["programme-rooms", "x-light", "z-extra"] and len(ids) == 3
    assert all(x["name"] == x["id"] for x in out)                           # no brief: the ids
    assert J.unmet_lines(Path("nowhere"), None, {"kind": "archive", "broken": ["a"]}) is None
    assert J.unmet_lines(Path("nowhere"), None, None) is None
