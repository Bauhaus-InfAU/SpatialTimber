"""The seams step 3 builds on (T018, H075, STEP3.md section 7 "W0, seams"); behaviour of the studio itself is
unchanged, these tests cover only the new functions and hooks:

- the plan brief rule: `jobfolder.plan_brief_file(job_dir, apt, k)` is `result/plans/<apt>/<k>.brief.json` when the plan
  has one, else `agent/apts/<apt>/brief.json`; `jobs.plan_brief_path`, `plan_brief` and `plan_run_dir` follow it, and the
  readers (the per-plan outline key and `fit_of`, the runner's `collect` and `measure`) use it;
- `subedit.derive_briefs` is pure, equals what `project.save_edited` writes, and gives the words `save_edited` refuses with;
- `project.save_edited(..., by=None)` stores `edited.by` (`{"kind": "architect"}` by default);
- the hooks to the `walls_proposals` module (it does not exist yet): each is called only when the module imports, and a
  subdivision whose `edited.by` is a job gets no "The architect edited" sentence.

Only the fake job agent (`studio_fakes/fake_job_agent.py`) is started, once, to make a done job; no real agent is
called. The project is laid out from option 0 of the T2-core test building's export (read only) in a temporary folder.
"""
from __future__ import annotations

import json
import shutil
import sys
import types
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import designs as DS
from stc_studio import jobfolder as JF
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import sheet as SH
from stc_studio import subedit as SE
from stc_studio import view as VW

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
PKG = "stc_studio"
MOD = f"{PKG}.walls_proposals"
COLUMN = {"op": "take", "floor": 0, "unit": "f0-237", "cells": [[-2, j] for j in range(-16, 6)]}   # F1-04's west column to F1-03
APT = "F1-03"


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def export_doc() -> dict:
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    return dict(d, options=[d["options"][0]], plans=[], current=None)


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    """S1 with its export and J1, a done design job for F1-02 and F1-03 (the fake agent through the runner)."""
    tmp = tmp_path_factory.mktemp("walls_seams")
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
        PJ.write_json(p / "subdivisions" / "S1" / "export.json", export_doc())
        doc, probs = J.validate_proposal(p, JP.proposal(apartments=["F1-02", APT]))
        assert probs == [], probs
        jid = J.add_proposal(p, doc, 1)
        st, ctype, data = A.call_route("POST", "/api/studio/job_confirm", {}, {"folder": str(p), "job": jid})
        assert st == 200, data
        st = R.run_job(J.job_dir(p, jid))
        assert st["state"] == "done", st
    (release / "all").write_text("go")
    q.close()
    return {"p": p, "jid": jid}


@pytest.fixture
def env(base, tmp_path):
    p = tmp_path / "proj"
    shutil.copytree(base["p"], p)
    return {"p": p, "jid": base["jid"], "pid": f"{base['jid']}/{APT}/A", "d": J.job_dir(p, base["jid"])}


@pytest.fixture
def no_walls_part(monkeypatch):
    """The `walls_proposals` module as it is now (none), whatever a later work package adds."""
    pkg = sys.modules[PKG]
    monkeypatch.delattr(pkg, "walls_proposals", raising=False)
    monkeypatch.setitem(sys.modules, MOD, None)


@pytest.fixture
def fake_walls(monkeypatch):
    """A stand-in `walls_proposals` with the five hooks of STEP3.md section 7; `calls` records what was asked."""
    calls: list = []
    m = types.ModuleType(MOD)
    m.ended_words = lambda p, jid: (calls.append(("ended_words", jid)), f"{jid} done: new walls in 2 options.")[1]
    m.events_since = lambda p, since: (calls.append(("events_since", since)), [("2099-01-01T00:00:00", "The architect accepted option B of J9's walls.")])[1]
    m.write_view = lambda p, v: (calls.append(("write_view", Path(v).name)), (Path(v) / "walls-test.md").write_text("walls\n"), ["walls-test.md"])[2]
    m.sheet_block = lambda p, jid: (calls.append(("sheet_block", jid)), {"options": ["A", "B"]})[1]
    m.unfit_reason = lambda p, pid: (calls.append(("unfit_reason", pid)), "drawn for the new walls J9 proposes (option B)")[1]
    monkeypatch.setitem(sys.modules, MOD, m)
    monkeypatch.setattr(sys.modules[PKG], "walls_proposals", m, raising=False)
    m.calls = calls
    return m


# ------------------------------------------------------------------------------------------------ the plan brief --

def test_the_plan_brief_rule_of_jobfolder(tmp_path):
    d = tmp_path / "J1"
    own = d / "result" / "plans" / APT / "B.brief.json"
    agent = d / "agent" / "apts" / APT / "brief.json"
    assert JF.plan_brief_file(d, APT, "A") == agent and JF.plan_brief_file(str(d), APT, "B") == agent   # a path or a string; file or not
    own.parent.mkdir(parents=True)
    own.write_text("{}")
    assert JF.plan_brief_file(d, APT, "B") == own                      # the plan's own brief wins
    assert JF.plan_brief_file(d, APT, "A") == agent                    # ... for that plan only
    assert JF.plan_brief_file(d, "F1-04", "B") == d / "agent" / "apts" / "F1-04" / "brief.json"


def test_jobs_plan_brief_path_brief_and_run_dir(env):
    p, d, pid = env["p"], env["d"], env["pid"]
    agent_brief = json.loads((d / "agent" / "apts" / APT / "brief.json").read_text(encoding="utf-8"))
    assert J.plan_brief_path(p, pid) == d / "agent" / "apts" / APT / "brief.json"
    assert J.plan_brief(p, pid) == agent_brief
    assert J.plan_run_dir(p, pid) == d / "agent" / "apts" / APT
    own = d / "result" / "plans" / APT / "A.brief.json"
    PJ.write_json(own, dict(agent_brief, id="J1-A-F1-03"))
    assert J.plan_brief_path(p, pid) == own and J.plan_brief(p, pid)["id"] == "J1-A-F1-03"
    assert J.plan_run_dir(p, pid) == d / "agent" / "apts" / APT            # no apts/<apt>@A/ folder: the job's folder
    run = d / "agent" / "apts" / f"{APT}@A"
    run.mkdir()
    assert J.plan_run_dir(p, pid) == run
    own.unlink()
    assert J.plan_run_dir(p, pid) == d / "agent" / "apts" / APT            # a folder alone does not make it the plan's
    assert J.plan_brief(p, f"{env['jid']}/F1-02/A") == json.loads((d / "agent" / "apts" / "F1-02" / "brief.json").read_text(encoding="utf-8"))
    (d / "agent" / "apts" / APT / "brief.json").unlink()
    assert J.plan_brief(p, pid) is None                                   # unreadable: None
    with pytest.raises(J.JobError):
        J.plan_brief_path(p, "J1/F1-03")


def test_the_outline_key_and_the_fit_of_a_plan_follow_its_own_brief(env, monkeypatch):
    p, d, pid, jid = env["p"], env["d"], env["pid"], env["jid"]
    job = J.load_job(p, jid)
    key_job = DS.job_outline_key(p, jid, job, APT)
    assert key_job == next(a["outline_key"] for a in job["apartments"] if a["id"] == APT)
    assert DS.job_outline_key(p, jid, job, APT, "A") == key_job             # no brief of its own: the job record's
    assert DS.fit_of(p, pid, "S1", APT)["fits"] is True
    agent_brief = json.loads((d / "agent" / "apts" / APT / "brief.json").read_text(encoding="utf-8"))
    monkeypatch.setattr(DS, "_drawing", lambda brief, plan: {"placed": False, "why": brief.get("id")})   # which brief it is drawn through
    assert DS.proposal_drawing(p, pid)["why"] == agent_brief["id"]
    moved = dict(agent_brief, id="J1-A-F1-03", entrance_wall=[{"side": "S", "line": 0.0, "from": 0.0, "to": 2.0}])
    assert PJ.outline_key(moved) != key_job
    PJ.write_json(d / "result" / "plans" / APT / "A.brief.json", moved)
    assert DS.job_outline_key(p, jid, job, APT, "A") == PJ.outline_key(moved)
    assert DS.job_outline_key(p, jid, job, APT) == key_job                  # without the letter: as before
    f = DS.fit_of(p, pid, "S1", APT)
    assert f["fits"] is False and f["outline_key"] == PJ.outline_key(moved) and f["why"] == f"the outline of {APT} has changed since {jid} drew it"
    assert DS.proposal_drawing(p, pid)["why"] == "J1-A-F1-03"                # drawn through its own brief


def test_collect_and_measure_read_the_brief_by_the_rule(env, monkeypatch):
    from stc.floorplan import tools as TL
    p, d, jid = env["p"], env["d"], env["jid"]
    job = J.load_job(p, jid)
    agent_brief = json.loads((d / "agent" / "apts" / APT / "brief.json").read_text(encoding="utf-8"))
    PJ.write_json(d / "result" / "plans" / APT / "A.brief.json", dict(agent_brief, id="J1-A-F1-03"))
    run = {"problems": [], "steps": {}}
    plans = R.collect(d, job, run)
    assert plans[APT] == ["A"] and [x for x in run["problems"] if "dropped" in x] == []
    assert json.loads((d / "result" / "plans" / APT / "A.layout.json").read_text(encoding="utf-8"))["shape_id"] == "J1-A-F1-03"
    other = json.loads((d / "agent" / "apts" / "F1-02" / "brief.json").read_text(encoding="utf-8"))["id"]
    assert json.loads((d / "result" / "plans" / "F1-02" / "A.layout.json").read_text(encoding="utf-8"))["shape_id"] == other
    seen = {}

    def spy(brief, plan, zl, files=None):     # since P3 (H120) the runner passes the job's design files
        assert isinstance(files, dict) and "criteria" in files, files
        seen[plan.get("shape_id")] = brief.get("id")
        raise RuntimeError("seen")
    monkeypatch.setattr(TL, "run_measure", spy)
    run = {"problems": [], "steps": {}}
    Q.set_status(d, "working")                     # the runner is at work again (this copy of the job ended done)
    R.measure(d, job, run, {APT: ["A"], "F1-02": ["A"]})
    assert seen == {"J1-A-F1-03": "J1-A-F1-03", other: other}, seen
    assert sum("measures of" in x and "seen" in x for x in run["problems"]) == 2


# ------------------------------------------------------------------------------------------------ derive_briefs --

def edited(p, ops=(COLUMN,)):
    """(r, apts_from, project id) of a walls edit of S1 as `subedit.save` applies it."""
    r = SE.apply(PJ.subdivision(p, "S1"), SE.export_of(p, "S1"), list(ops))
    assert r["problems"] == [] and r["changed"], r
    return r, PJ.apartments(p, "S1"), PJ.load(p)["id"]


def tree(p: Path) -> dict:
    return {x.relative_to(p).as_posix(): (x.stat().st_size, x.stat().st_mtime_ns) for x in p.rglob("*") if x.is_file()}


def test_derive_briefs_is_pure_and_gives_the_keys_F2_03_and_F2_04_change(env):
    p = env["p"]
    r, apts, pid = edited(p)
    before = SE.derive_briefs(SE.export_of(p, "S1"), apts, pid)
    t0 = tree(p)
    after = SE.derive_briefs(r["doc"], apts, pid, had=[a["id"] for a in apts], changed=r["changed"])
    assert tree(p) == t0                                                    # nothing written
    assert before["problems"] == [] and after["problems"] == []
    assert list(after) == ["briefs", "keys", "problems"] and len(after["briefs"]) == len(JP.t2core()["apartments"])
    assert after["keys"] == {a: PJ.outline_key(b) for a, b in after["briefs"].items()}
    assert {a for a in after["keys"] if after["keys"][a] != before["keys"][a]} == {"F1-03", "F1-04"}
    assert before["keys"] == {a["id"]: PJ.outline_key(PJ.apartment_brief(p, "S1", a["id"])) for a in apts}   # S1's own keys


def test_derive_briefs_equals_what_save_edited_writes(env):
    p = env["p"]
    r, apts, pid = edited(p)
    d = SE.derive_briefs(r["doc"], apts, pid, had=[a["id"] for a in apts], changed=r["changed"])
    res = PJ.save_edited(p, "S1", r, [COLUMN])
    assert res["id"] == "S2" and res["outline_changed"] == ["F1-03", "F1-04"]
    for a in apts:
        saved = PJ.apartment_brief(p, "S2", a["id"])
        want = dict(d["briefs"][a["id"]], id=f"S2-{a['id']}", project=pid)
        want.pop("message", None)
        assert saved == want, a["id"]
        assert PJ.outline_key(saved) == d["keys"][a["id"]]


def test_derive_briefs_problems_use_the_words_of_save_edited(env, monkeypatch):
    p = env["p"]
    r, apts, pid = edited(p)
    bad = SE.derive_briefs({"format": "nope"}, apts, pid)
    assert bad["briefs"] == {} and bad["keys"] == {}
    assert bad["problems"][0].startswith("the briefs could not be derived from the edited subdivision: ")
    lost = SE.derive_briefs(r["doc"], apts, pid, had=[a["id"] for a in apts] + ["F9-99"])
    assert lost["problems"] == ["not saved: F9-99 would get no brief (part of it unassigned)"] and len(lost["briefs"]) == len(JP.t2core()["apartments"])
    monkeypatch.setattr(PJ, "_on_entrance_wall", lambda b: False)
    off = SE.derive_briefs(r["doc"], apts, pid, changed=["F1-03", "F1-04", "F9-99"])
    assert off["problems"] == ["not saved: the entrance of F1-03, F1-04 is not on its wall to the core or a corridor; move it there"]
    assert SE.derive_briefs(r["doc"], apts, pid)["problems"] == []          # `changed` not given: not checked
    # save_edited refuses with the first of them, and writes nothing
    t0 = tree(p)
    with pytest.raises(PJ.ProjectError, match="not saved: the entrance of F1-03, F1-04 is not on its wall to the core or a corridor"):
        PJ.save_edited(p, "S1", r, [COLUMN])
    assert tree(p) == t0


# ------------------------------------------------------------------------------------------------- edited.by --

def test_save_edited_stores_who_edited(env):
    p = env["p"]
    r, _, _ = edited(p)
    by = {"kind": "job", "job": "J9", "option": "B", "agent": {"name": "claude-code", "model": "opus", "effort": "xhigh"}}
    with pytest.raises(PJ.ProjectError, match="by must say who edited"):
        PJ.save_edited(p, "S1", r, [COLUMN], by={"job": "J9"})
    assert [s["id"] for s in PJ.load(p)["subdivisions"]] == ["S1"]
    res = PJ.save_edited(p, "S1", r, [COLUMN], by=by)
    assert PJ.subdivision(p, res["id"])["edited"]["by"] == by
    r2 = SE.apply(PJ.subdivision(p, res["id"]), SE.export_of(p, res["id"]), [{"op": "type", "floor": 2, "unit": "f2-42", "type": "1r"}])
    res2 = PJ.save_edited(p, res["id"], r2, [{"op": "type", "floor": 2, "unit": "f2-42", "type": "1r"}])
    assert PJ.subdivision(p, res2["id"])["edited"]["by"] == {"kind": "architect"}                # None: the architect
    s3 = SE.save(p, "S1", [{"op": "type", "floor": 2, "unit": "f2-42", "type": "1r"}])        # the architect's route
    assert PJ.subdivision(p, s3["id"])["edited"]["by"] == {"kind": "architect"}


# ----------------------------------------------------------------------------------------------------- the hooks --

def test_without_the_walls_part_nothing_changes(env, no_walls_part):
    p, jid = env["p"], env["jid"]
    assert J.walls_part("ended_words") is None and J.walls_part("events_since") is None
    ev = J.events_since(p, None)
    assert f"{jid} done (proposals {jid}/F1-02/A, {jid}/{APT}/A; checked by the tools:" in " ".join(ev)
    r, _, _ = edited(p)
    PJ.save_edited(p, "S1", r, [COLUMN])
    assert any(x.startswith("The architect edited the subdivision: S2 from S1; F1-03, F1-04 changed their outlines") for x in J.events_since(p, None))
    assert "walls" not in SH.job_sheet(p, jid)["result"]
    assert DS.fit_of(p, env["pid"], "S1", APT, key_now="not-the-key")["why"] == f"the outline of {APT} has changed since {jid} drew it"
    VW.write(p)
    assert not (VW.view_dir(p) / "walls-test.md").exists()


def test_the_hooks_call_the_walls_part_when_it_imports(env, fake_walls):
    p, jid = env["p"], env["jid"]
    assert J.walls_part("ended_words") is fake_walls.ended_words and J.walls_part("nothing_of_that_name") is None
    ev = J.events_since(p, None)
    assert f"{jid} done: new walls in 2 options." in ev and f"{jid} done (proposals" not in " ".join(ev)   # ended_words: the whole sentence
    assert ev[-1] == "The architect accepted option B of J9's walls."                                          # events_since: in time order
    assert ("events_since", "") in fake_walls.calls or ("events_since", None) in fake_walls.calls
    assert SH.job_sheet(p, jid)["result"]["walls"] == {"options": ["A", "B"]} and ("sheet_block", jid) in fake_walls.calls
    f = DS.fit_of(p, env["pid"], "S1", APT, key_now="not-the-key")
    assert f["fits"] is False and f["why"] == "drawn for the new walls J9 proposes (option B)" and ("unfit_reason", env["pid"]) in fake_walls.calls
    assert DS.fit_of(p, env["pid"], "S1", APT)["why"] is None             # fits: the part is not asked
    VW.write(p)
    assert (VW.view_dir(p) / "walls-test.md").read_text() == "walls\n" and ("write_view", "view") in fake_walls.calls   # kept, not removed


def test_a_failing_or_silent_walls_part_does_not_break_the_events_the_sheet_or_the_list(env, fake_walls):
    p, jid = env["p"], env["jid"]
    fake_walls.ended_words = lambda p_, j_: None                          # nothing to add: the usual sentence
    fake_walls.events_since = lambda p_, s_: [("2099-01-01T00:00:00", 3), "not a pair", ("x",)]
    fake_walls.sheet_block = lambda p_, j_: None                         # no block for this job
    fake_walls.unfit_reason = lambda p_, pid_: None                       # not a walls plan: the usual words
    ev = " ".join(J.events_since(p, None))
    assert f"{jid} done (proposals" in ev
    assert "walls" not in SH.job_sheet(p, jid)["result"]
    assert DS.fit_of(p, env["pid"], "S1", APT, key_now="x")["why"] == f"the outline of {APT} has changed since {jid} drew it"

    def boom(*a):
        raise RuntimeError("boom")
    fake_walls.ended_words = fake_walls.events_since = fake_walls.unfit_reason = boom
    ev = " ".join(J.events_since(p, None))
    assert f"{jid} done (proposals" in ev
    assert DS.fit_of(p, env["pid"], "S1", APT, key_now="x")["why"] == f"the outline of {APT} has changed since {jid} drew it"
    fake_walls.sheet_block = boom
    sheet = SH.job_sheet(p, jid)
    assert "walls" not in sheet["result"] and "the walls proposals could not be read: RuntimeError: boom" in sheet["head"]["problems"]


def test_a_subdivision_a_job_edited_is_left_to_the_walls_part(env, fake_walls):
    p = env["p"]
    r, _, _ = edited(p)
    PJ.save_edited(p, "S1", r, [COLUMN], by={"kind": "job", "job": "J9", "option": "B", "agent": {"name": "claude-code"}})
    assert not any("The architect edited the subdivision" in x for x in J.events_since(p, None))
    sdf = PJ.subdivision_dir(p, "S2") / PJ.SUBDIVISION_FILE                  # an older subdivision without `by`, and the architect's: their sentence
    doc = PJ.read_json(sdf)
    doc["edited"].pop("by")
    PJ.write_json(sdf, doc)
    assert any("The architect edited the subdivision: S2 from S1" in x for x in J.events_since(p, None))
    doc["edited"]["by"] = {"kind": "architect"}
    PJ.write_json(sdf, doc)
    assert any("The architect edited the subdivision: S2 from S1" in x for x in J.events_since(p, None))
