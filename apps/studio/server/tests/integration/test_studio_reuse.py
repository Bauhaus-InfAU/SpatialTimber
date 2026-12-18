"""Reusing designs (T018 H054, decision AP22; ARCHIVE.md sections 1 and 5.4): the quick look of
the desk tool finds designs of this project across subdivisions by the archive outline key; an archive job carries
conditions (validated) and the direct placement is refused where an agent must judge; confirm freezes the conditions,
the project's designs; the runner recomputes each plan's `source` (a fake agent that copies a
candidate and adds a field `approved` of its own gets none and `changed` false, one that changes a cell gets `changed`
true, one that names no candidate gets a new design); the direct placement (through the adapter path) places with its
source; the designs list and the sheet carry `source`; a stored condition `approved` of an older job is dropped, never refused.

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
    assert d["subdivision"] == "S1" and d["accepted"] is True and "approved" not in d and d["outline_key"] == RU.archive_key(a)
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
             title="take it over, with a field of its own")
    d = J.job_dir(p, j2)
    assert json.loads((d / "agent" / "conditions.json").read_text(encoding="utf-8")) == {"sources": ["project"], "judge": ["bright"]}
    frozen = json.loads((d / "frozen" / "project_designs.json").read_text(encoding="utf-8"))
    assert [x["id"] for x in frozen] == [f"{j1}/{S1_APT}/A"]
    assert json.loads((d / "agent" / "project_designs.json").read_text(encoding="utf-8")) == frozen
    assert not (d / "frozen" / "approvals.json").exists()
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
    assert "approved" not in src, "a field the agent adds to the block never reaches a proposal"

    # a condition older jobs carried is accepted and dropped: the job runs as one without it
    assert RU.validate_conditions(p, {"approved": True}) == [] and RU.live_conditions({"approved": False, "fit": "outline"}) == {"fit": "outline"}
    j3 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-copy", conditions={"approved": True}, title="an older condition")
    assert J.load_job(p, j3)["conditions"] == {}
    assert json.loads((J.job_dir(p, j3) / "frozen" / "conditions.json").read_text(encoding="utf-8")) == {}
    src = json.loads((J.job_dir(p, j3) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))["source"]
    assert src["changed"] is False and src["kind"] == "project" and "approved" not in src
    # one that changes a cell is changed (also when it claims otherwise)
    j4 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-change", title="changed")
    src = json.loads((J.job_dir(p, j4) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))["source"]
    assert src["kind"] == "project" and src["changed"] is True and "approved" not in src
    # one whose source names no candidate is a new design, its adapted_from kept
    j5 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-ghost", title="ghost")
    plan = json.loads((J.job_dir(p, j5) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))
    assert plan["source"] == {"kind": "new", "adapted_from": "ghost drawing", "changed": None}
    assert any("names no candidate" in x for x in json.loads((J.job_dir(p, j5) / "run.json").read_text(encoding="utf-8"))["problems"])
    # a candidate file the agent forged (its own plan under a candidate's source) is not one the tool wrote: a new design
    j7 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-forge", title="forged")
    src = json.loads((J.job_dir(p, j7) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))["source"]
    assert src["kind"] == "new" and "approved" not in src
    # the wrappers are sealed (read-only), and a changed tool setting takes every source of the job away
    import os
    d8 = J.job_dir(p, J.add_proposal(p, J.validate_proposal(p, JP.proposal("archive", [S2_APT], instructions="FAKE:reuse-copy", review=False))[0], 1))
    ok("job_confirm", {"folder": str(p), "job": d8.name})
    assert not os.access(d8 / "agent" / "tools" / "reuse.py" if (d8 / "agent" / "tools" / "reuse.py").exists() else d8 / "agent" / "tools" / "check.py", os.W_OK)
    sf = d8 / "agent" / "apts" / S2_APT / "tools" / "settings.json"
    s8 = json.loads(sf.read_text(encoding="utf-8"))
    s8["reuse_designs"] = str(d8 / "agent" / "my_designs.json")
    assert not os.access(sf, os.W_OK), "an apartment's tool settings are sealed with the wrappers"
    os.chmod(sf, 0o666)                               # a change that got past the read-only file all the same
    sf.write_text(json.dumps(s8), encoding="utf-8")
    assert R.run_job(d8)["state"] == "done"
    src = json.loads((d8 / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))["source"]
    assert src["kind"] == "new" and "approved" not in src
    assert any("changed its tools" in x for x in json.loads((d8 / "run.json").read_text(encoding="utf-8"))["problems"])
    # a design job's plan carries no source block
    j6 = run(p, apartments=[S2_APT], title="plain design")
    assert "source" not in json.loads((J.job_dir(p, j6) / "result" / "plans" / S2_APT / "A.layout.json").read_text(encoding="utf-8"))

    # the designs list and the sheet carry the source
    rows = {r["id"]: r for r in ok("designs", {"folder": str(p), "subdivision": "S2"})["apartments"][S2_APT]["designs"]}
    assert rows[f"{j3}/{S2_APT}/A"]["source"]["kind"] == "project" and rows[f"{j3}/{S2_APT}/A"]["source"]["variant"] == f"{j1}-A"
    assert rows[f"{j4}/{S2_APT}/A"]["source"]["changed"] is True and rows[f"{j5}/{S2_APT}/A"]["source"]["kind"] == "new"
    assert rows[f"{j6}/{S2_APT}/A"]["source"] is None and all("approved" not in r for r in rows.values())
    assert all("approved" not in (r["source"] or {}) for r in rows.values())
    sh = ok("job_sheet", {"folder": str(p), "job": j2})
    (pl,) = sh["result"]["plans"]
    assert pl["source"]["kind"] == "project" and pl["source_line"].startswith(f"From this project: {j1} {S1_APT} A") and "unchanged" in pl["source_line"]
    assert "approved" not in pl and "approved" not in pl["source"]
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


# ------------------------------------------------------------------------------------ data of older projects --

def _keys(x, found=None) -> set:
    found = set() if found is None else found
    if isinstance(x, dict):
        for k, v in x.items():
            found.add(k)
            _keys(v, found)
    elif isinstance(x, list):
        for v in x:
            _keys(v, found)
    return found


def test_a_project_with_the_approvals_of_an_older_studio_opens_and_shows_none(env):
    """Older projects hold what a studio with approvals of designs wrote: `approvals.json` (entries and a card V1), a
    chat turn with that card, the counter of those cards, an archive job whose conditions ask for approved designs only,
    its frozen approvals, a candidate with that condition as a row, a plan whose source names an approval and a ledger
    addition with a verdict id. All of it opens without an error, none of it is shown, and no file of it is changed."""
    from stc_studio import archive_add as AA
    from stc_studio import chat as CH
    from stc_studio import view as VW
    p = env["p"]
    j1 = run(p, apartments=[S1_APT], title="S1 design")
    ok("accept", {"folder": str(p), "job": j1, "all": True})
    AE.set_current(p, "S2")
    j2 = run(p, kind="archive", apartments=[S2_APT], instructions="FAKE:reuse-copy", conditions={"sources": ["project"], "judge": ["bright"]},
             title="taken over")
    ok("accept", {"folder": str(p), "job": j2, "all": True})
    d1, d2 = f"{j1}/{S1_APT}/A", f"{j2}/{S2_APT}/A"
    mark = {"by": "the architect", "at": "2026-10-18T09:00:00", "via": "button"}
    old: dict = {}

    def write(f: Path, doc) -> None:
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(doc), encoding="utf-8")
        old[f] = f.read_bytes()

    def change(f: Path, fn) -> None:
        doc = json.loads(f.read_text(encoding="utf-8"))
        fn(doc)
        write(f, doc)

    write(p / "approvals.json", {"format": "stc-studio-approvals@1",
                                 "cards": {"V1": {"turn": 1, "designs": [d1], "note": None, "state": "open", "created": mark["at"], "closed": None}},
                                 "entries": [dict(mark, design=d1, drawing="dz1-x", approved=True, turn=None, note=None, verdict="AV-0123456789abcdef",
                                                  archive=None, context={"outline_key": None, "files_sha256": "x", "rule_set": "base-2026-10-13"}),
                                             dict(mark, design=d2, drawing="dz1-y", approved=False, turn=None, note=None, verdict=None, archive=None, context={})]})
    d = J.job_dir(p, j2)
    change(d / "job.json", lambda doc: doc["conditions"].update(approved=True))
    for f in (d / "agent" / "conditions.json", d / "frozen" / "conditions.json"):
        change(f, lambda doc: doc.update(approved=True))
    write(d / "frozen" / "approvals.json", {"project": {d1: mark}, "archive": {}, "at": mark["at"]})
    cands = sorted((d / "frozen" / "candidates").rglob("*.candidate.json"))
    assert cands
    for f in cands:
        change(f, lambda doc: (doc["conditions"].append({"name": "approved", "state": "met", "value": True, "why": "approved by a designer"}),
                               doc["source"].update(approved=dict(mark, where="project"))))
    change(J.plan_path(p, d2), lambda doc: doc["source"].update(approved=dict(mark, where="project")))
    change(d / "frozen" / "project_designs.json", lambda doc: [x.update(approved=mark) for x in doc])
    change(p / "project.json", lambda doc: doc.setdefault("next", {}).update(approval_card=2))
    write(p / "archive.json", {"format": "stc-studio-archive@1", "cards": {},
                               "additions": [{"design": d1, "card": "R1", "at": mark["at"], "hash": "dz1-x", "occ_id": "occ-1", "shape_id": "sh1-x",
                                              "shape_new": False, "pl_id": None, "status": "new", "verdict_id": "AV-0123456789abcdef", "lineage": None,
                                              "measured": True, "problems": []}]})
    CH.install(p)
    st = CH.load_state(p)
    st["turns"].append({"n": 1, "at": mark["at"], "user": "approve this", "state": "done", "auto": None,
                        "cards": [{"type": "approval", "id": "V1"}]})
    CH._save_state(p, st)

    # every reader of the page and of the agents answers, and nothing of the approvals is in an answer
    seen = {}
    seen["designs S1"] = ok("designs", {"folder": str(p), "subdivision": "S1"})
    seen["designs S2"] = ok("designs", {"folder": str(p), "subdivision": "S2"})
    seen["jobs"] = ok("jobs", {"folder": str(p)})
    seen["sheet"] = ok("job_sheet", {"folder": str(p), "job": j2})
    seen["sheet 1"] = ok("job_sheet", {"folder": str(p), "job": j1})
    seen["chat"] = ok("chat_state", {"folder": str(p)})
    seen["status"] = ok("archive_status", {"folder": str(p), "designs": [d1, d2]})
    seen["project designs"] = RU.project_designs(p)
    seen["item"] = {k: v for k, v in AA.item(p, d2).items() if k != "plan"}     # the plan is the stored file as it is; the archive side reads its cells
    seen["ledger"] = AA.cards(p)
    for name, r in seen.items():
        bad = {k for k in _keys(r) if "approv" in k.lower() or k in ("verdict_id", "seal")}
        assert not bad, (name, bad)
    sh = seen["sheet"]
    assert sh["inputs"]["conditions"] == {"sources": ["project"], "judge": ["bright"]}
    (pl,) = sh["result"]["plans"]
    assert pl["source"]["kind"] == "project" and [c["name"] for c in pl["conditions"]] == ["judge"] and "approved" not in pl["source_line"]
    assert [c for t in seen["chat"]["turns"] for c in t["cards"]] == [], "the card of the older studio is not shown"
    assert "approv" not in " ".join(J.events_since(p, None)).lower()
    VW.write(p)
    for f in (p / "orchestrator" / "view").rglob("*.md"):
        assert "approv" not in f.read_text(encoding="utf-8").lower(), f
    # the routes are gone, a job that still carries the condition is confirmed and run as one without it, and ids go on
    for route in ("design_approve", "approval_dismiss"):
        assert call(route, {"folder": str(p), "design": d1, "card": "V1"})[0] == 404
    assert RU.validate_conditions(p, J.load_job(p, j2)["conditions"]) == []
    assert J._pj().next_id(p, "archive_card") == "R1"
    with pytest.raises(J._pj().ProjectError):
        J._pj().next_id(p, "approval_card")
    assert json.loads((p / "project.json").read_text(encoding="utf-8"))["next"]["approval_card"] == 2
    # no file of the older data was rewritten
    old.pop(p / "project.json")
    assert {str(f) for f, b in old.items() if f.read_bytes() != b} == set()
