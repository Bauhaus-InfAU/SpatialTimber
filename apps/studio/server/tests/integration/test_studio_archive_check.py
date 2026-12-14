"""The archive check (T018 H054, decision AR34; ARCHIVE.md sections 4 and 5.4): a job of kind
`archive_check` first runs the archive's health check (read only) into `result/health.json` (a copy in the agent's
folder), then its agent (the fake) writes a report in plain words and options with the fixes it recommends; the archive
is byte-identical after a check; a fix card (`archive-fix`) takes only fixes the server can apply and applies them on
The architect's Add (here: a lost addition replayed from the ledger).

Only fake agents and the archive stand-in (its store in a temporary home) are used; no real agent is called and the
clone's `archive/` is checked unchanged. The project is laid out from option 0 of the T2-core test building's export (read only)
in a temporary folder.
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
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import archive_env as AE   # noqa: E402
import archive_standin as AS   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    before = AE.clone_archive_state()
    A.load_routes(ROOT)
    yield
    assert AE.clone_archive_state() == before, "the clone's archive/ changed"


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(AE.write_agents(tmp_path)))
    home = tmp_path / "home"
    AE.install(monkeypatch, home)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", AE.option(0, "S1"))
    CH.install(p)
    monkeypatch.chdir(p / "orchestrator")
    yield {"p": p, "home": home}
    q.close()


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


def run(p, doc) -> str:
    doc, probs = J.validate_proposal(p, doc)
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return jid


def ingest(p, n):
    st = CH.load_state(p)
    st["turns"].append({"n": n, "at": "2026-10-18T10:00:00", "user": "The architect's words", "state": "done", "cards": [], "auto": None})
    CH._ingest(p, st, final=True)
    CH._save_state(p, st)
    return st["turns"][-1]


CHECK = {"kind": "archive_check", "title": "Check the archive", "summary": "The architect asks for a check of the archive.",
         "instructions": "Check the archive for this project and report."}


def test_check_reports_and_fixes_only_by_server(env, capsys):
    p, home = env["p"], env["home"]
    jd = run(p, JP.proposal(apartments=["F1-02", "F2-03"], review=False))
    (p / "orchestrator" / "notes" / "add.json").write_text(json.dumps({"designs": [f"{jd}/F1-02/A", f"{jd}/F2-03/A"]}), encoding="utf-8")
    assert DK.main(["--project", str(p), "archive-add", "notes/add.json"]) == 0
    capsys.readouterr()
    ingest(p, 1)
    ok("archive_confirm", {"folder": str(p), "card": "R1", "near": []})
    AA.wait(p, "R1")
    assert AA.ledger(p)["cards"]["R1"]["state"] == "done"

    # a check: the health report before the agent, the agent's report and options; the archive unchanged
    store0 = AE.store_bytes(home)
    j1 = run(p, CHECK)
    d = J.job_dir(p, j1)
    job = J.load_job(p, j1)
    assert job["kind"] == "archive_check" and job["agent"]["model"] == "sonnet" and job["review"] is False
    h = json.loads((d / "result" / "health.json").read_text(encoding="utf-8"))
    assert json.loads((d / "agent" / "health.json").read_text(encoding="utf-8")) == h
    assert [f["fix"]["by"] for f in h["findings"]] == ["orchestrator", "orchestrator"]       # nothing broken: only uncommitted
    assert (d / "result" / "report.md").is_file() and not (d / "result" / "options.json").exists()
    assert AE.store_bytes(home) == store0
    assert not (d / "agent" / "design").exists() and "health.json" in (d / "agent" / "prompt.md").read_text(encoding="utf-8")
    run_doc = json.loads((d / "run.json").read_text(encoding="utf-8"))
    assert list(run_doc["steps"])[:2] == ["health", "agent"]
    sh = ok("job_sheet", {"folder": str(p), "job": j1})
    assert sh["result"]["health"]["counts"]["findings"] == 2

    # the addition of F1-03 is lost from the working tree: the check offers its replay (by server)
    occ = home / "standin" / "occurrences.jsonl"
    lines = occ.read_bytes().decode("utf-8").splitlines(keepends=True)
    keep = [x for x in lines if f"{jd}/F2-03/A" not in x]
    assert len(keep) == len(lines) - 1
    occ.write_bytes("".join(keep).encode("utf-8"))
    store1 = AE.store_bytes(home)
    j2 = run(p, CHECK)
    h = json.loads((J.job_dir(p, j2) / "result" / "health.json").read_text(encoding="utf-8"))
    by = {f["id"]: f for f in h["findings"]}
    server = [i for i, f in by.items() if f["fix"]["by"] == "server"]
    orch = [i for i, f in by.items() if f["fix"]["by"] == "orchestrator"]
    assert len(server) == 1 and by[server[0]]["where"] == {"design": f"{jd}/F2-03/A"} and orch
    assert AE.store_bytes(home) == store1
    opts = json.loads((J.job_dir(p, j2) / "result" / "options.json").read_text(encoding="utf-8"))
    assert server[0] in opts["options"][0]["text"]
    # a fix for the development agent is refused on the card; the server's fix is posted
    rc = DK.main(["--project", str(p), "archive-fix", j2, server[0], orch[0]])
    out = capsys.readouterr().out
    assert rc == 2 and "development agent" in out
    rc = DK.main(["--project", str(p), "archive-fix", j1, "F1"])
    out = capsys.readouterr().out
    assert rc == 2 and "REFUSED" in out
    rc = DK.main(["--project", str(p), "archive-fix", j2, server[0]])
    out = capsys.readouterr().out
    assert rc == 0 and out.startswith("RECORDED: fix card for 1 fix(es)")
    t = ingest(p, 2)
    (cid,) = [c["id"] for c in t["cards"]]
    c = AA.ledger(p)["cards"][cid]
    assert c["kind"] == "fix" and c["state"] == "open" and [r["id"] for r in c["rows"]] == [server[0]]
    assert AE.store_bytes(home) == store1                      # nothing before the architect's click
    ok("archive_confirm", {"folder": str(p), "card": cid, "near": []})
    AA.wait(p, cid)
    c = AA.ledger(p)["cards"][cid]
    assert c["state"] == "done", c
    assert AE.grew_by_appending(store1, AE.store_bytes(home))
    assert any(f"{jd}/F2-03/A" in x for x in occ.read_text(encoding="utf-8").splitlines())
    j3 = run(p, CHECK)
    h = json.loads((J.job_dir(p, j3) / "result" / "health.json").read_text(encoding="utf-8"))
    assert not [f for f in h["findings"] if f["fix"]["by"] == "server"]
    # what the studio does not fix is listed for the development agent
    from stc_studio import view as VW
    VW.write(p)
    md = (p / "orchestrator" / "view" / "archive.md").read_text(encoding="utf-8")
    assert "stc archive commit" in md


def test_link_near_fix_reaches_the_archive_side(tmp_path):
    # a `link_near` fix row on a confirmed card calls the archive side's link_near with the pair, the architect and a time
    calls = []

    class Api:
        def link_near(self, home, child, parent, at, who):
            calls.append((home, child, parent, who, bool(at)))
            return {"appended": len(calls) == 1}

    r = {"id": "F3", "fix": {"kind": "link_near", "child": "a" * 64, "parent": "b" * 64}, "where": {}}
    first = AA._apply_one(tmp_path, Api(), "HOME", {"additions": []}, r)
    again = AA._apply_one(tmp_path, Api(), "HOME", {"additions": []}, r)
    assert calls == [("HOME", "a" * 64, "b" * 64, "the architect", True)] * 2
    assert first["status"] == "done" and "linked as a near duplicate" in first["what"][0]
    assert again["status"] == "done" and again["what"] == ["the pair was linked already"]
