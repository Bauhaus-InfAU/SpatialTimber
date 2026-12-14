"""Reusing designs (T018 H054, decision AP22; ARCHIVE.md sections 1 and 5.4): the quick look of
the desk tool finds designs of this project across subdivisions by the archive outline key; an archive job carries
conditions (validated) and the direct placement is refused where an agent must judge; confirm freezes the conditions,
the project's designs and the approvals; the runner recomputes each plan's `source` (a fake agent that copies a
candidate and claims an approval gets `approved` null and `changed` false, one that changes a cell gets `changed`
true, one that names no candidate gets a new design); the direct placement (through the adapter path) places with its
source; the designs list and the sheet carry `source` and `approved`.

Only fake agents and the archive stand-in (`studio_fakes/archive_standin.py`, its store in a temporary home) are
used; no real agent is called and the clone's `archive/` is checked unchanged. The project is laid out from options 0
and 1 of the T2-core test building's export (read only) in a temporary folder; the mirror images come from the first
option of that export that has two (option 0 has none), added as a subdivision of its own.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import approvals as AP
from stc_studio import desk as DK
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import reuse as RU
from stc_studio import runner as R

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import archive_env as AE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


def _frame(b: dict) -> dict:
    return b["extra"]["canonical_frame"]["value"]


def _cross_pair() -> tuple[str, str]:
    """The first apartment of option 0 (S1) and one of option 1 (S2) with the same archive outline key at other places in
    the building (their studio outline keys differ)."""
    s1, s2 = AE.option(0, "S1")["briefs"], AE.option(1, "S2")["briefs"]
    return next((a, b) for a in sorted(s1) for b in sorted(s2)
                if RU.archive_key(s1[a]) == RU.archive_key(s2[b]) and J._pj().outline_key(s1[a]) != J._pj().outline_key(s2[b]))


def _mirror_option() -> tuple[int, str, str]:
    """The first option of the export with two apartments of one archive outline key that are mirror images in the
    building (sx 1 and -1): its index and the two (the one with sx 1 first)."""
    n = len(json.loads(JP.EXPORT.read_text(encoding="utf-8"))["options"])
    for i in range(n):
        br = AE.option(i, "S3")["briefs"]
        keys: dict = {}
        for a in sorted(br):
            keys.setdefault(RU.archive_key(br[a]), []).append(a)
        for v in keys.values():
            pos = [a for a in v if _frame(br[a])["sx"] == 1]
            neg = [a for a in v if _frame(br[a])["sx"] == -1]
            if pos and neg:
                return i, pos[0], neg[0]
    raise AssertionError("no option with two mirror images of one outline")


S1_APT, S2_APT = _cross_pair()


@pytest.fixture(scope="module", autouse=True)
def routes():
    before = AE.clone_archive_state()
    A.load_routes(ROOT)
    yield
    assert AE.clone_archive_state() == before, "the clone's archive/ changed"


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(AE.write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    home = tmp_path / "home"
    rec = AE.install(monkeypatch, home)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)    # the test runs every job itself
    p = AE.two_subdivisions(tmp_path / "p1")
    (p / "orchestrator" / "notes").mkdir(parents=True)
    monkeypatch.chdir(p / "orchestrator")
    yield {"p": p, "home": home, "rec": rec}
    q.close()


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


def desk(capsys, p, *args):
    rc = DK.main(["--project", str(p), *args])
    return rc, capsys.readouterr().out


def note(p, name, doc):
    f = p / "orchestrator" / "notes" / name
    f.write_text(json.dumps(doc), encoding="utf-8")
    return f"notes/{name}"


def run(p, **kw) -> str:
    """A job proposed, confirmed and run to its end in this process (the fake agents)."""
    doc, probs = J.validate_proposal(p, JP.proposal(review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return jid


def test_quick_look_finds_designs_of_other_subdivisions(env, capsys):
    p = env["p"]
    j1 = run(p, apartments=[S1_APT], title="S1 design")
    ok("accept", {"folder": str(p), "job": j1, "all": True})
    a, b = (json.loads((p / "subdivisions" / s / "apartments" / x / "brief.json").read_text(encoding="utf-8")) for s, x in (("S1", S1_APT), ("S2", S2_APT)))
    assert RU.archive_key(a) == RU.archive_key(b) and J._pj().outline_key(a) != J._pj().outline_key(b)

    pd = RU.project_designs(p)
    assert [d["id"] for d in pd] == [f"{j1}/{S1_APT}/A"]
    d = pd[0]
    assert d["subdivision"] == "S1" and d["accepted"] is True and d["approved"] is None and d["outline_key"] == RU.archive_key(a)
    assert d["studio_outline_key"] == J._pj().outline_key(a) and Path(d["plan"]).is_absolute() and Path(d["measures"]).is_file()

    AE.set_current(p, "S2")
    rc, out = desk(capsys, p, "reuse", S2_APT)
    assert rc == 0, out
    assert f"{j1}/{S1_APT}/A" in out and "from this project" in out
    cand = json.loads((p / "orchestrator" / "view" / "reuse" / f"{S2_APT}-1" / "1.candidate.json").read_text(encoding="utf-8"))
    assert cand["source"]["kind"] == "project" and cand["source"]["design"] == f"{j1}/{S1_APT}/A"
    assert (p / "orchestrator" / "view" / "reuse" / f"{S2_APT}-1" / "1.png").is_file()
    rc, out = desk(capsys, p, "reuse", S2_APT)     # a second look goes beside the first
    assert rc == 0 and (p / "orchestrator" / "view" / "reuse" / f"{S2_APT}-2").is_dir()
    # the view keeps view/reuse/ across turns
    from stc_studio import view as VW
    VW.write(p)
    assert (p / "orchestrator" / "view" / "reuse" / f"{S2_APT}-1" / "1.candidate.json").is_file()


def test_quick_look_mirror_floor_limit_and_refusals(env, capsys):
    p = env["p"]
    i, MIRROR_A, MIRROR_B = _mirror_option()
    AE.add_subdivision(p, "S3", AE.option(i, "S3"), current=True)
    j1 = run(p, apartments=[MIRROR_A], title="the left one")
    rc, out = desk(capsys, p, "reuse", MIRROR_B)
    assert rc == 0 and f"{j1}/{MIRROR_A}/A" in out, out
    f = note(p, "c.json", {"mirror": False})
    rc, out = desk(capsys, p, "reuse", MIRROR_B, "--conditions", f)
    assert rc == 0 and f"{j1}/{MIRROR_A}/A" not in out and "nothing found" in out, out
    # a floor of more than 4 apartments is more than a quick look takes: use a job
    floor1 = sorted(a["id"] for a in AE.option(i, "S3")["apartments"] if a["floor"] == 0)
    assert len(floor1) > 4
    rc, out = desk(capsys, p, "reuse", "--floor", "1")
    assert rc == 2 and out.startswith("REFUSED:") and "at most 4" in out and "use a job" in out and floor1[-1] in out
    rc, out = desk(capsys, p, "reuse", "F1-01", "F1-02", "F1-03", "F1-04", "F1-05")
    assert rc == 2 and "at most 4" in out
    rc, out = desk(capsys, p, "reuse", "F9-99")
    assert rc == 2 and "F9-99" in out
    f = note(p, "bad.json", {"measures": [{"id": "no-such-measure", "min": 1}], "colour": "blue"})
    rc, out = desk(capsys, p, "reuse", MIRROR_B, "--conditions", f)
    assert rc == 2 and "no-such-measure" in out and "colour" in out


def test_archive_job_validation(env):
    p = env["p"]
    probs = J.validate_proposal(p, JP.proposal("archive", [S1_APT], conditions={"measures": [{"id": "no-such-measure", "min": 1}]}))[1]
    assert any("no-such-measure" in x for x in probs)
    probs = J.validate_proposal(p, JP.proposal("archive", [S1_APT], conditions={"fit": "roughly"}))[1]
    assert any("fit" in x for x in probs)
    probs = J.validate_proposal(p, JP.proposal("design", [S1_APT], conditions={"fit": "shape"}))[1]
    assert any("conditions belong to an archive job" in x for x in probs)
    # the direct placement: archive jobs only, and never where an agent must judge
    probs = J.validate_proposal(p, JP.proposal("design", [S1_APT], agent="placer", model="none"))[1]
    assert any("placer" in x and "archive" in x for x in probs)
    probs = J.validate_proposal(p, JP.proposal("archive", [S1_APT], agent="placer", model="none", conditions={"judge": ["kitchen to the courtyard"]}))[1]
    assert any("judge" in x and "choose an agent" in x for x in probs)
    doc, probs = J.validate_proposal(p, JP.proposal("archive", [S1_APT], agent="placer", model="none", conditions={"fit": "outline"}))
    assert probs == [] and doc["review"] is False and doc["conditions"] == {"fit": "outline"} and doc["ask_first"] is True
    doc, probs = J.validate_proposal(p, JP.proposal("archive", [S1_APT], conditions={"n": 2}, ask_first=False))
    assert probs == [] and doc["review"] is False and doc["ask_first"] is False          # no review unless asked for (DP25)
    doc, probs = J.validate_proposal(p, JP.proposal("archive", [S1_APT], conditions={"n": 2}, review=True,
                                                       review_because="Please have a second agent review the designs."))
    assert probs == [] and doc["review"] is True
    # brief: meets with ticked lines left to judge needs an agent (a line the project added has no tool)
    crit = p / "brief" / "criteria.md"
    text = crit.read_text(encoding="utf-8")
    head = next(i for i, ln in enumerate(text.splitlines(keepends=True)) if ln.startswith("## "))
    lines = text.splitlines(keepends=True)
    lines.insert(head + 1, "\n- [x] **Courtyard kitchen.** The kitchen faces the courtyard. <!-- id: courtyard-kitchen -->\n")
    crit.write_text("".join(lines), encoding="utf-8")
    assert any("brief: meets" in x for x in RU.placer_problems(p, {"brief": "meets"}))
    # an archive check takes no apartments and defaults to Claude Sonnet
    doc, probs = J.validate_proposal(p, {"kind": "archive_check", "title": "Check the archive", "summary": "The architect asks.", "instructions": "Check it."})
    assert probs == [] and doc["suggested"]["model"] == "sonnet" and doc["apartments"] == []
    probs = J.validate_proposal(p, JP.proposal("archive_check", [S1_APT]))[1]
    assert any("takes no apartments" in x for x in probs)


def test_confirm_freezes_and_the_runner_recomputes_the_source(env):
    p = env["p"]
    j1 = run(p, apartments=[S1_APT], title="S1 design")
    AE.set_current(p, "S2")
    j2 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-claim", conditions={"sources": ["project"], "judge": ["bright"]},
             title="take it over, claiming an approval")
    d = J.job_dir(p, j2)
    assert json.loads((d / "agent" / "conditions.json").read_text(encoding="utf-8")) == {"sources": ["project"], "judge": ["bright"]}
    frozen = json.loads((d / "frozen" / "project_designs.json").read_text(encoding="utf-8"))
    assert [x["id"] for x in frozen] == [f"{j1}/{S1_APT}/A"]
    assert json.loads((d / "agent" / "project_designs.json").read_text(encoding="utf-8")) == frozen
    assert json.loads((d / "frozen" / "approvals.json").read_text(encoding="utf-8"))["project"] == {}
    st = json.loads((d / "agent" / "apts" / S2_APT / "tools" / "settings.json").read_text(encoding="utf-8"))
    assert Path(st["reuse_conditions"]) == (d / "agent" / "conditions.json").resolve() and st["archive_home"] == str(env["home"])
    assert json.loads((d / "agent" / "tools" / "settings.json").read_text(encoding="utf-8"))["archive_home"] == str(env["home"])
    assert "conditions.json" in (d / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert J.load_job(p, j2)["archive_home"] == str(env["home"])
    run_doc = json.loads((d / "run.json").read_text(encoding="utf-8"))
    assert isinstance(run_doc.get("stamp"), dict)
    plan = json.loads((d / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))
    src = plan["source"]
    assert src["kind"] == "project" and src["design"] == f"{j1}/{S1_APT}/A" and src["changed"] is False
    assert src["approved"] is None, "an agent's claim of an approval never reaches a proposal"

    # The architect approves the S1 design; a new job that copies it carries the approval (frozen at confirm)
    ok("design_approve", {"folder": str(p), "design": f"{j1}/{S1_APT}/A", "approved": True})
    j3 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-copy", conditions={"approved": True}, title="approved only")
    src = json.loads((J.job_dir(p, j3) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))["source"]
    assert src["changed"] is False and src["approved"]["by"] == "the architect" and src["approved"]["where"] == "project"
    # one that changes a cell is changed (also when it claims otherwise), and carries no approval
    j4 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-change", title="changed")
    src = json.loads((J.job_dir(p, j4) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))["source"]
    assert src["kind"] == "project" and src["changed"] is True and src["approved"] is None
    # one whose source names no candidate is a new design, its adapted_from kept
    j5 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-ghost", title="ghost")
    plan = json.loads((J.job_dir(p, j5) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))
    assert plan["source"] == {"kind": "new", "adapted_from": "ghost drawing", "changed": None, "approved": None}
    assert any("names no candidate" in x for x in json.loads((J.job_dir(p, j5) / "run.json").read_text(encoding="utf-8"))["problems"])
    # a candidate file the agent forged (its own plan under a candidate's source) is not one the tool wrote: a new design
    j7 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-forge", title="forged")
    src = json.loads((J.job_dir(p, j7) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))["source"]
    assert src["kind"] == "new" and src["approved"] is None
    # the wrappers are sealed (read-only), and a changed tool setting takes every source of the job away
    import os
    d8 = J.job_dir(p, J.add_proposal(p, J.validate_proposal(p, JP.proposal("archive", [S2_APT], instructions="FAKE:reuse-copy", review=False))[0], 1))
    ok("job_confirm", {"folder": str(p), "job": d8.name})
    assert not os.access(d8 / "agent" / "tools" / "reuse.py" if (d8 / "agent" / "tools" / "reuse.py").exists() else d8 / "agent" / "tools" / "check.py", os.W_OK)
    sf = d8 / "agent" / "apts" / S2_APT / "tools" / "settings.json"
    s8 = json.loads(sf.read_text(encoding="utf-8"))
    s8["reuse_designs"] = str(d8 / "agent" / "my_designs.json")
    sf.write_text(json.dumps(s8), encoding="utf-8")
    assert R.run_job(d8)["state"] == "done"
    src = json.loads((d8 / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))["source"]
    assert src["kind"] == "new" and src["approved"] is None
    assert any("changed its tools" in x for x in json.loads((d8 / "run.json").read_text(encoding="utf-8"))["problems"])
    # a design job's plan carries no source block
    j6 = run(p, apartments=[S2_APT], title="plain design")
    assert "source" not in json.loads((J.job_dir(p, j6) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))

    # the designs list and the sheet carry source and approved
    rows = {r["id"]: r for r in ok("designs", {"folder": str(p), "subdivision": "S2"})["apartments"][S2_APT]["designs"]}
    assert rows[f"{j3}/{S2_APT}/A"]["source"]["kind"] == "project" and rows[f"{j3}/{S2_APT}/A"]["source"]["variant"] == f"{j1}-A"
    assert rows[f"{j4}/{S2_APT}/A"]["source"]["changed"] is True and rows[f"{j5}/{S2_APT}/A"]["source"]["kind"] == "new"
    assert rows[f"{j6}/{S2_APT}/A"]["source"] is None and all(r["approved"] is None for r in rows.values())
    s1 = {r["id"]: r for r in ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"][S1_APT]["designs"]}
    assert s1[f"{j1}/{S1_APT}/A"]["approved"]["by"] == "the architect"
    sh = ok("job_sheet", {"folder": str(p), "job": j2})
    (pl,) = sh["result"]["plans"]
    assert pl["source"]["kind"] == "project" and pl["source_line"].startswith(f"From this project: {j1} {S1_APT} A") and "unchanged" in pl["source_line"]
    assert pl["approved"] is None
    judge = [c for c in pl["conditions"] if c["name"] == "judge"]
    assert judge and judge[0]["state"] == "judge" and judge[0]["judged"]["state"] == "met"
    assert sh["inputs"]["conditions"] == {"sources": ["project"], "judge": ["bright"]} and sh["inputs"]["ask_first"] is True
    assert "adapted" in ok("job_sheet", {"folder": str(p), "job": j4})["result"]["plans"][0]["source_line"]


def test_direct_placement_job(env):
    p = env["p"]
    j1 = run(p, apartments=[S1_APT], title="S1 design")
    AE.set_current(p, "S2")
    doc, probs = J.validate_proposal(p, JP.proposal("archive", [S2_APT, "F1-01"], agent="placer", model="none", conditions={"sources": ["project"]}))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    v = ok("job_confirm", {"folder": str(p), "job": jid})
    assert v["agent_label"] == "Direct placement (no AI)" and J.load_job(p, jid)["can_ask"] is False
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    run_doc = json.loads((J.job_dir(p, jid) / "run.json").read_text(encoding="utf-8"))
    assert "reviewer" not in run_doc["steps"] and run_doc["steps"]["agent"]["cost_usd"] == 0
    assert J.plan_letters(p, jid) == {S2_APT: ["A"]}          # F1-01 has no design on its outline: no plan, the reason in the report
    src = json.loads((J.job_dir(p, jid) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))["source"]
    assert src["kind"] == "project" and src["design"] == f"{j1}/{S1_APT}/A" and src["changed"] is False
    rep = json.loads((J.job_dir(p, jid) / "result" / "report.json").read_text(encoding="utf-8"))
    assert [x["what"] for x in rep["did_not_work"]] == ["F1-01"]
    assert (J.job_dir(p, jid) / "result" / "plans" / S2_APT / "A.measures.json").is_file()
    # its proposal is accepted as any design
    ok("accept", {"folder": str(p), "proposals": [f"{jid}/{S2_APT}/A"]})
    assert J.accepted_of(p, "S2", S2_APT)["proposal"] == f"{jid}/{S2_APT}/A"
    # The architect may switch a proposal to the placer only where no agent must judge
    doc, probs = J.validate_proposal(p, JP.proposal("archive", [S2_APT], conditions={"judge": ["bright"]}))
    jid2 = J.add_proposal(p, doc, 2)
    st, r = call("job_confirm", {"folder": str(p), "job": jid2, "agent": "placer", "model": "none"})
    assert st == 400 and "judge" in r["error"]
    assert AP.in_force(p) == {}
