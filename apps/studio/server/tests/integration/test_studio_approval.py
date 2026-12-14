"""Approving designs (T018 H054, decision AR35; ARCHIVE.md section 2 and 5.4): only the architect's
click approves. `design_approve` sets and withdraws (entries appended, never overwritten), refuses a design without
measures and an unknown one; there is no GET route of the name; no desk verb approves (`approve-ask` only posts a card,
and only the click on the card approves); the shipped orchestrator and job adapters keep `--restricted` with no
`--add-dir` beyond the brief, so `approvals.json` is out of every agent's reach; approving a design whose drawing is in
the archive (here the stand-in's store in a temporary home) appends the verdict there, and the withdrawal its line.

Only fake agents and the archive stand-in are used; no real agent is called and the clone's `archive/` is checked
unchanged. The project is laid out from option 0 of the T2-core test building's export (read only) in a temporary folder.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import approvals as AP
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
NEXT = Path(__import__("stc_studio").__file__).resolve().parent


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


def run(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    return jid


def ingest(p, n=1, user="The architect's words"):
    """The server's ingest of the orchestrator's outbox for a turn `n` (as after a turn)."""
    st = CH.load_state(p)
    if not any(t["n"] == n for t in st["turns"]):
        st["turns"].append({"n": n, "at": "2026-10-18T10:00:00", "user": user, "state": "done", "cards": [], "auto": None})
    CH._ingest(p, st, final=True)
    CH._save_state(p, st)
    return next(t for t in st["turns"] if t["n"] == n)


def test_approve_and_withdraw_by_button(env):
    p = env["p"]
    j1 = run(p, apartments=["F1-02", "F1-03"])
    d1, d2 = f"{j1}/F1-02/A", f"{j1}/F1-03/A"
    r = ok("design_approve", {"folder": str(p), "design": d1, "approved": True, "note": "good entrance"})
    assert r["approval"]["by"] == "the architect" and r["approval"]["via"] == "button" and r["changed"] is True
    again = ok("design_approve", {"folder": str(p), "design": d1, "approved": True})
    assert again["changed"] is False
    doc = AP.load(p)
    assert len(doc["entries"]) == 1
    e = doc["entries"][0]
    assert e["approved"] is True and e["note"] == "good entrance" and e["drawing"].startswith("dz1-")
    assert set(e["context"]) == {"outline_key", "files_sha256", "rule_set"} and e["context"]["rule_set"] == "base-2026-10-13"
    assert e["verdict"] is None and e["archive"] is None          # the drawing is not in the archive: it stays in the project
    rows = {x["id"]: x for x in ok("designs", {"folder": str(p)})["apartments"]["F1-02"]["designs"]}
    assert rows[d1]["approved"]["by"] == "the architect"
    sh = ok("job_sheet", {"folder": str(p), "job": j1})
    assert {x["proposal"]: bool(x["approved"]) for x in sh["result"]["plans"]} == {d1: True, d2: False}
    # the withdrawal is a new entry, the first one stays
    r = ok("design_approve", {"folder": str(p), "design": d1, "approved": False})
    assert r["approval"] is None
    doc = AP.load(p)
    assert [x["approved"] for x in doc["entries"]] == [True, False] and doc["entries"][0] == e
    assert AP.in_force(p) == {}
    ev = J.events_since(p, None)                 # the orchestrator hears of the architect's clicks
    assert f"The architect approved {d1}." in ev and f"The architect took back their approval of {d1}." in ev
    # refusals: an unknown design, a design without measures, a bad card
    st, r = call("design_approve", {"folder": str(p), "design": "J9/F1-02/A", "approved": True})
    assert st == 400 and "J9" in r["error"]
    J.plan_path(p, d2, "measures").unlink()
    st, r = call("design_approve", {"folder": str(p), "design": d2, "approved": True})
    assert st == 400 and "no measures" in r["error"]
    st, r = call("design_approve", {"folder": str(p), "design": d1, "approved": True, "card": "V7"})
    assert st == 400 and "V7" in r["error"]
    # no GET route of the name
    st, r = call("design_approve", {"folder": str(p), "design": d1}, method="GET")
    assert st in (404, 405) and ("GET", "/api/studio/design_approve") not in A._state["routes"]
    assert all(not (m == "GET" and "approv" in path) for m, path in A._state["routes"])


def test_approval_card_only_martins_click_approves(env, capsys):
    p = env["p"]
    j1 = run(p, apartments=["F1-02", "F1-03"])
    d1, d2 = f"{j1}/F1-02/A", f"{j1}/F1-03/A"
    (p / "orchestrator" / "notes" / "a.json").write_text(json.dumps({"designs": [d1, d2], "note": "The architect: approve these two"}), encoding="utf-8")
    FILE = "approvals.json"
    before = (p / FILE).read_bytes() if (p / FILE).is_file() else None
    rc = DK.main(["--project", str(p), "approve-ask", "notes/a.json"])
    out = capsys.readouterr().out
    assert rc == 0 and out.startswith("RECORDED: approval card for 2 design(s)") and "only the architect's click" in out
    assert ((p / FILE).read_bytes() if (p / FILE).is_file() else None) == before        # the desk verb wrote no approval
    t = ingest(p)
    assert t["cards"] == [{"type": "approval", "id": "V1"}]
    assert AP.in_force(p) == {} and AP.load(p)["cards"]["V1"]["state"] == "open"
    cs = CH.state(p)
    (c,) = [c for tt in cs["turns"] for c in tt["cards"] if c["type"] == "approval"]
    assert [r["design"] for r in c["approval"]["rows"]] == [d1, d2] and c["approval"]["rows"][0]["picture_url"]
    # the click on the card approves, one design at a time; the card closes when all are approved
    r = ok("design_approve", {"folder": str(p), "design": d1, "approved": True, "card": "V1"})
    assert r["approval"]["via"] == "card V1"
    assert AP.load(p)["cards"]["V1"]["state"] == "open"
    ok("design_approve", {"folder": str(p), "design": d2, "approved": True, "card": "V1"})
    assert AP.load(p)["cards"]["V1"]["state"] == "done" and set(AP.in_force(p)) == {d1, d2}
    st, r = call("design_approve", {"folder": str(p), "design": d1, "approved": True, "card": "V1"})
    assert st == 400 and "not open" in r["error"]
    # a design the card does not name, and Not now
    j2 = run(p, apartments=["F1-04"])
    (p / "orchestrator" / "notes" / "b.json").write_text(json.dumps({"designs": [f"{j2}/F1-04/A"]}), encoding="utf-8")
    assert DK.main(["--project", str(p), "approve-ask", "notes/b.json"]) == 0
    capsys.readouterr()
    ingest(p, 2)
    st, r = call("design_approve", {"folder": str(p), "design": d1, "approved": True, "card": "V2"})
    assert st == 400 and "does not name" in r["error"]
    ok("approval_dismiss", {"folder": str(p), "card": "V2"})
    st, r = call("design_approve", {"folder": str(p), "design": f"{j2}/F1-04/A", "approved": True, "card": "V2"})
    assert st == 400 and "dismissed" in r["error"]
    # approve-ask refuses an approved design and an unknown one
    (p / "orchestrator" / "notes" / "c.json").write_text(json.dumps({"designs": [d1, "J9/F1-01/A"]}), encoding="utf-8")
    assert DK.main(["--project", str(p), "approve-ask", "notes/c.json"]) == 2
    out = capsys.readouterr().out
    assert "approved already" in out and "J9" in out


def test_no_agent_can_approve():
    # the desk tool's verbs: none approves; approve-ask only writes to the outbox; research-save (H063, STEP2.md section 6)
    # only writes a research note to the outbox; settings (H086, EXTEND.md section 1) only reads the studio's settings and
    # set only writes a settings change to the outbox (how the page draws and names things, never a design's state);
    # card (H107, EXTEND.md 3.4) only writes a part's card to the outbox, and only the architect's click runs its action;
    # windows (H164, AP66) only writes a run of the automatic windows to the outbox (windows on the facade, never a
    # design's state), done when the turn has ended and undone by the architect on the canvas
    verbs = {"propose", "options", "similar", "answer", "reuse", "archive-add", "approve-ask", "archive-fix", "research-save",
             "settings", "set", "card", "windows"}
    src = (NEXT / "desk.py").read_text(encoding="utf-8")
    for v in verbs:
        assert f'sub.add_parser("{v}"' in src
    assert src.count("sub.add_parser(") == len(verbs)
    assert "set_approval" not in src and "design_approve" not in src and "add_designs" not in src and "confirm(" not in src
    assert "card_action" not in src and "cards as PC" not in src
    # the shipped orchestrator adapter: --restricted, only the brief added
    orch = json.loads((NEXT / "orchestrator_agents.json").read_text(encoding="utf-8"))["agents"]["claude-code"]
    argv = orch["argv"]
    assert "--restricted" in argv and "--dangerously-skip-permissions" not in argv
    assert [argv[i + 1] for i, a in enumerate(argv) if a == "--add-dir"] == ["{brief_dir}"]
    # the job agents: --restricted, no --add-dir at all; the placer runs no model
    jobs = json.loads((NEXT / "job_agents.json").read_text(encoding="utf-8"))["agents"]
    assert "--restricted" in jobs["claude-code"]["argv"] and "--add-dir" not in jobs["claude-code"]["argv"]
    assert all("--add-dir" not in a["argv"] for a in jobs.values())
    assert jobs["placer"]["kinds"] == ["archive"] and jobs["placer"]["models"] == ["none"] and "session_argv" not in jobs["placer"]
    # approvals.json lies outside the folders the agents may write (orchestrator/, brief/, jobs/J<n>/agent/)
    from stc_studio import approvals as APm
    assert APm.FILE == "approvals.json" and "/" not in APm.FILE


def test_approving_a_design_in_the_archive_writes_the_verdict(env, capsys):
    p, home = env["p"], env["home"]
    j1 = run(p, apartments=["F1-02"])
    d1 = f"{j1}/F1-02/A"
    (p / "orchestrator" / "notes" / "add.json").write_text(json.dumps({"designs": [d1], "note": "add it"}), encoding="utf-8")
    assert DK.main(["--project", str(p), "archive-add", "notes/add.json"]) == 0
    capsys.readouterr()
    ingest(p)
    ok("archive_confirm", {"folder": str(p), "card": "R1", "near": []})
    AA.wait(p, "R1")
    assert AA.ledger(p)["cards"]["R1"]["state"] == "done"
    before = AE.store_bytes(home)
    r = ok("design_approve", {"folder": str(p), "design": d1, "approved": True})
    assert r["verdict"] and r["verdict"].startswith("AV-")
    after = AE.store_bytes(home)
    assert AE.grew_by_appending(before, after)
    (h,) = [x["hash"] for x in AA.ledger(p)["additions"] if x["design"] == d1]
    assert AS.approvals(home)[h]["verdict_id"] == r["verdict"]
    assert AS.approvals(home)[h]["sources"][0]["design"] == d1
    r2 = ok("design_approve", {"folder": str(p), "design": d1, "approved": False})
    assert r2["verdict"].startswith("AW-") and h not in AS.approvals(home)
    assert AE.grew_by_appending(after, AE.store_bytes(home))
