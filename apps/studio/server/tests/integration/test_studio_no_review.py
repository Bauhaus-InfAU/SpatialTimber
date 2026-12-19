"""The studio's jobs without the reviewing agent (decision DP25, handover H058): a design job proposed without `review`
runs one agent and goes from it straight to measuring (no `reviewing` state, no reviewer process, no `reviewer/`
folder); its plans are measured and checked, `verdict` is null and what the studio says of them comes from the tools'
check and the designing agent's report; the sheet says "Checked by the tools; no review."; the designs can be accepted,
listed and added to the archive (the stand-in) like any other; the orchestrator's events and view say the same.

Only the fake job agent and the archive stand-in (its store in a temporary home) are used; no real agent is called and
the clone's `archive/` is checked unchanged. The project is laid out from option 0 of the T2-core test building's export (read
only) in a temporary folder.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import archive_add as AA
from stc_studio import chat as CH
from stc_studio import desk as DK
from stc_studio import jobfolder as JF
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import view as VW

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import archive_env as AE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APTS = ["F1-02", "F1-04"]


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
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    home = tmp_path / "home"
    rec = AE.install(monkeypatch, home)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", AE.option(0, "S1"))
    CH.install(p)
    monkeypatch.chdir(p / "orchestrator")
    yield {"p": p, "home": home, "rec": rec, "record": tmp_path / "record.jsonl"}
    q.close()


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


def records(f: Path) -> list[dict]:
    return [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()] if f.is_file() else []


def ingest(p, n=1, user="The architect's words"):
    st = CH.load_state(p)
    if not any(t["n"] == n for t in st["turns"]):
        st["turns"].append({"n": n, "at": "2026-10-18T10:00:00", "user": user, "state": "done", "cards": [], "auto": None})
    CH._ingest(p, st, final=True)
    CH._save_state(p, st)
    return next(t for t in st["turns"] if t["n"] == n)


def test_a_design_job_without_review_ends_done_measured_and_can_be_accepted_and_archived(env, capsys):
    p, home = env["p"], env["home"]
    # proposed without `review`: the record says false (DP25), the prompt says no second agent reviews the plans
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=APTS))
    assert probs == [] and doc["review"] is False
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    d = J.job_dir(p, jid)
    assert J.load_job(p, jid)["review"] is False
    prompt = (d / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert JF.NOT_REVIEWED in prompt and JF.REVIEWED not in prompt and "{{after}}" not in prompt
    # the run: one agent, then straight to measuring
    assert R.run_job(d)["state"] == "done"
    assert [r["role"] for r in records(env["record"])] == ["agent"]
    st = json.loads((d / "status.json").read_text(encoding="utf-8"))
    assert [h["state"] for h in st["history"]] == ["waiting", "working", "measuring", "done"]
    run = json.loads((d / "run.json").read_text(encoding="utf-8"))
    assert list(run["steps"]) == ["agent"] and not (d / "reviewer").exists() and not (d / "result" / "review.json").exists()
    assert st["summary"]["plans"] == 2 and set(st["summary"]["verdicts"].values()) == {None}
    pids = [f"{jid}/{a}/A" for a in APTS]
    for pid in pids:
        _, apt, k = J.parse_proposal(pid)
        base = d / "result" / "plans" / apt
        for ext in ("layout", "design", "measures", "check"):
            assert (base / f"{k}.{ext}.json").is_file(), (pid, ext)
        assert (base / f"{k}.png").read_bytes()[:4] == b"\x89PNG"
        assert not (base / f"{k}.review.json").exists() and not (base / f"{k}.compare.json").exists()
        s = J.plan_summary(p, pid)
        chk = json.loads((base / f"{k}.check.json").read_text(encoding="utf-8"))
        assert s["verdict"] is None and s["reviewed"] is False and s["lines_differ"] is None and s["measured"] is True
        assert (s["valid"], s["target"]) == (chk["valid"], chk["target"]) and s["check"] == J.check_words(chk["valid"], chk["target"])
        assert s["check"] in ("valid, target met", "valid, target not met", "not valid")
        assert s["outcome"] == json.loads((base / f"{k}.design.json").read_text(encoding="utf-8")).get("outcome")
    # the sheet: no reviewer, the tools' check per plan, the sentence, a Check in place of a review in the details
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert sh["head"]["reviewer"] is None and sh["head"]["cost"]["reviewer"] is None and sh["inputs"]["review"] is False
    assert sh["result"]["review"] is False
    assert sh["result"]["checked"] == "Checked by the tools; no review. The studio's tools checked and measured every plan; no second agent reviewed them."
    assert [x["proposal"] for x in sh["result"]["plans"]] == pids and sh["result"]["accept_all"]
    for x in sh["result"]["plans"]:
        assert x["verdict"] is None and x["check"] and x["reviewed"] is False and x["fits"] is not False and x["why"] is None
        det = sh["details"][x["proposal"]]
        assert det["review"] is None and det["compare"] is None and det["check"]["lines"] and det["design"] and det["measures"]
    # the orchestrator hears the tools' check, and that there was no review
    ev = " ".join(J.events_since(p, None))
    assert f"{jid} done (proposals {', '.join(pids)}; checked by the tools: " in ev and "; no review)" in ev
    VW.write(p)
    md = (p / "orchestrator" / "view" / "jobs.md").read_text(encoding="utf-8")
    assert "Checked by the tools: " in md and "no review." in md
    # nothing waits for a verdict: Accept all, the designs list and the accepted design
    ok("accept", {"folder": str(p), "job": jid, "all": True})
    ds = ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"]
    for pid in pids:
        apt = pid.split("/")[1]
        acc = ds[apt]["accepted"]
        assert acc["proposal"] == pid and acc["verdict"] is None and acc["reviewed"] is False and acc["check"]
        (row,) = [r for r in ds[apt]["designs"] if r["id"] == pid]
        assert row["accepted"] and row["verdict"] is None and row["check"] == acc["check"] and row["fits"] is not False and row["why"] is None
    VW.write(p)
    apts_md = (p / "orchestrator" / "view" / "apartments.md").read_text(encoding="utf-8")
    assert "checked by the tools: " in apts_md and "no review" in apts_md
    # added to the archive (the stand-in): the reports carry the tools' check and no review
    it = AA.item(p, pids[0])
    assert it["reports"]["review"] is None and it["reports"]["check"]["valid"] is not None and it["reports"]["design"]
    assert it["who"]["orchestration"] == f"studio-next job {jid} (design), no review"
    (p / "orchestrator" / "notes" / "add.json").write_text(json.dumps({"designs": pids, "note": "add both"}), encoding="utf-8")
    store0 = AE.store_bytes(home)
    rc = DK.main(["--project", str(p), "archive-add", "notes/add.json"])
    out = capsys.readouterr().out
    assert rc == 0 and out.startswith("RECORDED: card for 2 designs"), out
    ingest(p)
    assert AE.store_bytes(home) == store0                      # nothing added before the architect's click
    r = ok("archive_confirm", {"folder": str(p), "card": "R1", "near": []})
    assert r == {"card": "R1", "state": "adding"}
    AA.wait(p, "R1")
    led = AA.ledger(p)
    assert led["cards"]["R1"]["state"] == "done", led["cards"]["R1"]
    adds = {a["design"]: a for a in led["additions"]}
    assert sorted(adds) == sorted(pids) and all(adds[x]["status"] == "new" and adds[x]["occ_id"] for x in pids)
    occ = [json.loads(x) for x in AE.store_bytes(home)["occurrences.jsonl"].decode("utf-8").splitlines()]
    assert sorted(o["design"] for o in occ) == sorted(pids)
    assert all(o["who"]["orchestration"].endswith(", no review") for o in occ)


def test_the_review_option_brings_the_reviewer_back(env):
    p = env["p"]
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=APTS[:1], review=True, review_because="Please have a second agent review the designs."))
    assert probs == [] and doc["review"] is True
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    d = J.job_dir(p, jid)
    prompt = (d / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert JF.REVIEWED in prompt and JF.NOT_REVIEWED not in prompt
    assert R.run_job(d)["state"] == "done"
    assert [r["role"] for r in records(env["record"])] == ["agent", "reviewer"]
    st = json.loads((d / "status.json").read_text(encoding="utf-8"))
    assert [h["state"] for h in st["history"]] == ["waiting", "working", "reviewing", "measuring", "done"]
    base = d / "result" / "plans" / APTS[0]
    assert (base / "A.review.json").is_file() and (base / "A.compare.json").is_file() and (d / "reviewer" / "prompt.md").is_file()
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    (x,) = sh["result"]["plans"]
    assert x["verdict"] == "accepted" and x["reviewed"] is True and x["check"] and x["lines_differ"] == 0
    assert sh["head"]["reviewer"]["name"] == "claude-code" and sh["result"]["review"] is True
    assert sh["result"]["checked"] == "Checked by the tools and reviewed by a second agent, as asked for this job."
    assert "review accepted 1 of 1" in " ".join(J.events_since(p, None))
    # a value that is not true or false is refused, as before
    assert "review must be true or false" in J.validate_proposal(p, JP.proposal(apartments=APTS[:1], review="yes"))[1]


def test_review_true_without_the_architects_words_is_dropped_and_the_job_runs_without_the_reviewer(env):
    """DP25 enforced (H092): a proposal copied from an earlier one carries `review: true` and no words of the architect's asking
    for it; the proposal stands, the review is dropped and the job record says so."""
    p = env["p"]
    for bad in (None, "", "   ", 7):
        extra = {} if bad is None else {"review_because": bad}
        doc, probs = J.validate_proposal(p, JP.proposal(apartments=APTS[:1], review=True, **extra))
        assert probs == [] and doc["review"] is False and doc["review_dropped"] is True and "review_because" not in doc, (bad, doc)
    # walls: the dropped review cannot make the permission fail (a kept one still does, test_studio_walls_job.py)
    assert "a job that moves walls runs without a reviewer" not in J.validate_proposal(
        p, JP.proposal(apartments=APTS, review=True, walls=True))[1]
    # review false (also with words): nothing dropped, nothing to see
    for kw in ({"review": False}, {"review": False, "review_because": "Please review."}, {}):
        doc, probs = J.validate_proposal(p, JP.proposal(apartments=APTS[:1], **kw))
        assert probs == [] and doc["review"] is False and "review_dropped" not in doc and "review_because" not in doc
    # an archive job is judged the same way
    doc, probs = J.validate_proposal(p, JP.proposal("archive", APTS[:1], conditions={"n": 1}, review=True))
    assert doc["review"] is False and doc["review_dropped"] is True
    # the job: no reviewer, the record and the view say the review was dropped
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=APTS[:1], review=True))
    assert probs == []
    jid = J.add_proposal(p, doc, 1)
    job = J.load_job(p, jid)
    assert job["review"] is False and job["review_dropped"] is True and "review_because" not in job
    assert J.job_view(p, jid)["review_dropped"] is True and J.job_view(p, jid)["review"] is False
    ok("job_confirm", {"folder": str(p), "job": jid})
    d = J.job_dir(p, jid)
    prompt = (d / "agent" / "prompt.md").read_text(encoding="utf-8")
    assert JF.NOT_REVIEWED in prompt and JF.REVIEWED not in prompt
    assert R.run_job(d)["state"] == "done"
    assert [r["role"] for r in records(env["record"])] == ["agent"] and not (d / "reviewer").exists()
    st = json.loads((d / "status.json").read_text(encoding="utf-8"))
    assert [h["state"] for h in st["history"]] == ["waiting", "working", "measuring", "done"]
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert sh["head"]["reviewer"] is None and sh["inputs"]["review"] is False and sh["result"]["review"] is False
    assert sh["result"]["checked"].startswith("Checked by the tools; no review.")
    # the same proposal with the architect's words: kept with the quote, no `review_dropped`
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=APTS[:1], review=True, review_because="  Please review these designs.  "))
    assert probs == [] and doc["review"] is True and doc["review_because"] == "Please review these designs." and "review_dropped" not in doc
    job = J.load_job(p, J.add_proposal(p, doc, 1))
    assert job["review"] is True and job["review_because"] == "Please review these designs." and "review_dropped" not in job
