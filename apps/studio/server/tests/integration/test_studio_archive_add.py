"""Adding designs to the archive (T018 H054, decision AR34; ARCHIVE.md sections 3 and 5.4): the
desk verb `archive-add` posts a card with the four row kinds (new, exact duplicate, near duplicate with the look-alike's
picture, refused), nothing is added before the architect's click; Add without the near duplicate leaves it out (ledger
`left_out`), with it ticked it is linked; a second confirm is refused; a card left `adding` finishes at the next open
with nothing doubled; a dismissed card adds nothing; the archive grows only by appended
lines and new files.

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
    rec = AE.install(monkeypatch, home)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", AE.option(0, "S1"))
    CH.install(p)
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


def run(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    return jid


def ingest(p, n=1, user="The architect's words"):
    st = CH.load_state(p)
    if not any(t["n"] == n for t in st["turns"]):
        st["turns"].append({"n": n, "at": "2026-10-18T10:00:00", "user": user, "state": "done", "cards": [], "auto": None})
    CH._ingest(p, st, final=True)
    CH._save_state(p, st)
    return next(t for t in st["turns"] if t["n"] == n)


def layout(p, design):
    return json.loads(J.plan_path(p, design).read_text(encoding="utf-8"))


def brief_of(p, design):
    jid, apt, _ = J.parse_proposal(design)
    return json.loads((J.job_dir(p, jid) / "agent" / "apts" / apt / "brief.json").read_text(encoding="utf-8"))


def one_cell_changed(plan):
    rows = [list(r) for r in plan["grid"]]
    keys = list(plan["legend"])
    for r in rows:
        for i, ch in enumerate(r):
            if ch != "#" and [k for k in keys if k != ch]:
                r[i] = [k for k in keys if k != ch][0]
                return {"grid": ["".join(x) for x in rows], "legend": dict(plan["legend"]), "doors": list(plan["doors"])}
    raise AssertionError("no cell to change")


@pytest.fixture
def four(env, capsys):
    """Four designs, one per row kind: F1-02 new; F1-04 exact (its drawing seeded in the archive); F1-05 near (a drawing
    with one cell changed seeded); F1-06 refused (its plan made a polygon form after the job)."""
    p, home = env["p"], env["home"]
    jid = run(p, apartments=["F1-02", "F1-04", "F1-05", "F1-06"])
    ok("accept", {"folder": str(p), "job": jid, "all": True})
    d = {k: f"{jid}/{a}/A" for k, a in (("new", "F1-02"), ("exact", "F1-04"), ("near", "F1-05"), ("refused", "F1-06"))}
    AS.seed(home, [{"outline_key": AS.archive_key(brief_of(p, d["exact"])), "apt_type": brief_of(p, d["exact"])["apartment_type"],
                    "layout": {k: layout(p, d["exact"])[k] for k in ("grid", "legend", "doors")}, "provenance": {"model": "gpt-6-astra", "brief": "T2-core", "record": "C001"}},
                   {"outline_key": AS.archive_key(brief_of(p, d["near"])), "apt_type": brief_of(p, d["near"])["apartment_type"],
                    "layout": one_cell_changed(layout(p, d["near"])), "provenance": {"model": "gpt-6-astra", "brief": "T2-core", "record": "C002"}}])
    pl = layout(p, d["refused"])
    pl.pop("grid")
    pl["rooms"] = [{"name": "Living room", "polygon": [[0, 0], [1, 0], [1, 1]]}]
    J.plan_path(p, d["refused"]).write_text(json.dumps(pl), encoding="utf-8")
    (p / "orchestrator" / "notes" / "add.json").write_text(json.dumps({"designs": "accepted", "floors": [1], "note": "add floor 1"}), encoding="utf-8")
    return d


def post_card(p, capsys, name="add.json", n=1):
    rc = DK.main(["--project", str(p), "archive-add", f"notes/{name}"])
    out = capsys.readouterr().out
    t = ingest(p, n)
    return rc, out, t


def test_card_with_four_rows_and_add_without_the_near_duplicate(env, four, capsys):
    p, home = env["p"], env["home"]
    store0 = AE.store_bytes(home)
    rc, out, t = post_card(p, capsys)
    assert rc == 0 and out.startswith("RECORDED: card for 4 designs (waits for the architect's confirmation)"), out
    assert AE.store_bytes(home) == store0                      # the pre-check only reads
    assert t["cards"] == [{"type": "archive", "id": "R1"}]
    card = AA.ledger(p)["cards"]["R1"]
    assert card["state"] == "open" and card["kind"] == "add"
    st = {r["design"]: r for r in card["rows"]}
    assert {k: st[v]["status"] for k, v in four.items()} == {"new": "new", "exact": "exact", "near": "near", "refused": "refused"}
    assert "polygon" in st[four["refused"]]["why"]
    nr = st[four["near"]]["near"]
    assert nr["agreement"] >= 0.85 and nr["picture"] and (p / "chat" / "cards" / "R1" / f"{nr['picture']}.png").is_file()
    assert all((p / "chat" / "cards" / "R1" / f"{r['picture']}.png").is_file() for r in card["rows"])
    # the chat shows the card under its turn, pictures served by card_picture
    cs = CH.state(p)
    (c,) = [c for tt in cs["turns"] for c in tt["cards"] if c["type"] == "archive"]
    assert [r["status"] for r in c["archive"]["rows"]] == ["new", "exact", "near", "refused"]
    st_, ctype, data = A.call_route("GET", "/api/studio/card_picture", {"folder": str(p), "card": "R1", "key": nr["picture"]}, None)
    assert st_ == 200 and ctype == "image/png" and data[:4] == b"\x89PNG"
    # a near id that is not a near row is refused
    s, r = call("archive_confirm", {"folder": str(p), "card": "R1", "near": [four["new"]]})
    assert s == 400 and "no near duplicate" in r["error"]
    # Add without ticking the near duplicate
    r = ok("archive_confirm", {"folder": str(p), "card": "R1", "near": []})
    assert r == {"card": "R1", "state": "adding"}
    AA.wait(p, "R1")
    led = AA.ledger(p)
    assert led["cards"]["R1"]["state"] == "done", led["cards"]["R1"]
    adds = {a["design"]: a for a in led["additions"]}
    assert adds[four["new"]]["status"] == "new" and adds[four["new"]]["occ_id"]
    assert adds[four["exact"]]["status"] == "exact" and adds[four["exact"]]["occ_id"]
    assert adds[four["near"]]["status"] == "left_out" and adds[four["near"]]["near"]["agreement"] >= 0.85
    assert four["refused"] not in adds
    assert env["rec"]["index_builds"] == 1                    # the similarity index is rebuilt in the background
    assert env["rec"]["facts_builds"] == 1                    # H332: the facts are built before the card is answered
    assert led["cards"]["R1"]["facts"]["failed"] == 0
    assert any("added the designs of card R1" in e for e in J.events_since(p, None))
    store1 = AE.store_bytes(home)
    assert AE.grew_by_appending(store0, store1)
    occ = [json.loads(x) for x in store1["occurrences.jsonl"].decode("utf-8").splitlines()]
    assert sorted(o["design"] for o in occ) == sorted([four["new"], four["exact"]])
    # a second confirm is refused, and writes nothing
    s, r = call("archive_confirm", {"folder": str(p), "card": "R1", "near": []})
    assert s == 400 and "not open" in r["error"]
    assert AE.store_bytes(home) == store1
    # the view tells the orchestrator
    from stc_studio import view as VW
    VW.write(p)
    md = (p / "orchestrator" / "view" / "archive.md").read_text(encoding="utf-8")
    assert four["new"] in md and "left out" in md


def test_near_duplicate_ticked_is_linked(env, four, capsys):
    p, home = env["p"], env["home"]
    post_card(p, capsys)
    ok("archive_confirm", {"folder": str(p), "card": "R1", "near": [four["near"]]})
    AA.wait(p, "R1")
    led = AA.ledger(p)
    assert led["cards"]["R1"]["state"] == "done"
    adds = {a["design"]: a for a in led["additions"]}
    assert adds[four["near"]]["status"] == "near" and adds[four["near"]]["lineage"]["relation"] == "near_duplicate_of"
    lin = [json.loads(x) for x in AE.store_bytes(home)["lineage.jsonl"].decode("utf-8").splitlines()]
    assert len(lin) == 1 and lin[0]["child"]["hash"] == adds[four["near"]]["hash"] and lin[0]["who"] == "the architect"
    assert lin[0]["when"] == led["cards"]["R1"]["confirmed"]["at"]
    assert adds[four["new"]]["status"] == "new" and "verdict_id" not in adds[four["new"]]       # nothing but the design is added


def test_resume_dismiss_and_refusals(env, four, capsys):
    p, home = env["p"], env["home"]
    post_card(p, capsys)
    ok("archive_confirm", {"folder": str(p), "card": "R1", "near": []})
    AA.wait(p, "R1")
    store1 = AE.store_bytes(home)
    led1 = AA.ledger(p)
    # a server restart left the card `adding`: it is run again at the next open, nothing doubled
    led = AA.ledger(p)
    led["cards"]["R1"]["state"] = "adding"
    AA._save(p, led)
    AA._RESUMED.clear()
    AA._RUNNING.clear()
    CH.state(p)                                        # the page's first call after opening the project
    AA.wait(p, "R1")
    led2 = AA.ledger(p)
    assert led2["cards"]["R1"]["state"] == "done"
    assert AE.store_bytes(home) == store1
    assert [(a["design"], a.get("hash"), a.get("occ_id")) for a in led2["additions"]] == \
        [(a["design"], a.get("hash"), a.get("occ_id")) for a in led1["additions"]]
    # a dismissed card adds nothing
    j2 = run(p, apartments=["F2-01"])
    (p / "orchestrator" / "notes" / "two.json").write_text(json.dumps({"designs": [f"{j2}/F2-01/A"]}), encoding="utf-8")
    rc, out, t = post_card(p, capsys, "two.json", 2)
    assert rc == 0 and t["cards"] == [{"type": "archive", "id": "R2"}]
    ok("archive_dismiss", {"folder": str(p), "card": "R2"})
    s, r = call("archive_confirm", {"folder": str(p), "card": "R2", "near": []})
    assert s == 400 and "dismissed" in r["error"]
    assert AE.store_bytes(home) == store1
    # refused requests: an unknown design, a design twice counts once, more than 48
    (p / "orchestrator" / "notes" / "bad.json").write_text(json.dumps({"designs": ["J9/F1-01/A"]}), encoding="utf-8")
    assert DK.main(["--project", str(p), "archive-add", "notes/bad.json"]) == 2
    assert "REFUSED" in capsys.readouterr().out
    (p / "orchestrator" / "notes" / "twice.json").write_text(json.dumps({"designs": [f"{j2}/F2-01/A", f"{j2}/F2-01/A"]}), encoding="utf-8")
    assert DK.main(["--project", str(p), "archive-add", "notes/twice.json"]) == 0
    assert capsys.readouterr().out.startswith("RECORDED: card for 1 designs")
    (p / "orchestrator" / "notes" / "none.json").write_text(json.dumps({"designs": "accepted", "apartments": ["F3-01"]}), encoding="utf-8")
    assert DK.main(["--project", str(p), "archive-add", "notes/none.json"]) == 2
    assert "no accepted design" in capsys.readouterr().out
    # a card file the orchestrator wrote by hand is checked again at ingest
    ob = p / "orchestrator" / "outbox"
    (ob / "archive-hand.json").write_text(json.dumps({"designs": ["J77/F1-01/A"]}), encoding="utf-8")
    t = ingest(p, 3)
    assert t.get("refused") and "J77" in json.dumps(t["refused"])
    # another addition running refuses a second confirm
    rc, out, t = post_card(p, capsys, "two.json", 4)
    cid = t["cards"][-1]["id"]
    led = AA.ledger(p)
    led["cards"]["R1"]["state"] = "adding"
    AA._save(p, led)
    s, r = call("archive_confirm", {"folder": str(p), "card": cid, "near": []})
    assert s == 400 and "another addition" in r["error"]


def test_facts_after_add_runs_the_facts_build_and_never_raises(monkeypatch, tmp_path):
    """H332: `facts_after_add` builds the missing facts on the archive home (an interior added to the archive is then
    judged, not `not_checked`); a failure of the build is reported, not raised. Since 2026-12-20 the build is the one of
    every criteria set (`stc.archive.criteria_sets.build`: `compliance.build_facts` per set, then each set's
    judgement), with the bound that leaves a set never measured to `stc archive facts build`."""
    from stc.archive import criteria_sets as CS
    seen = []

    def fake(home, **kw):
        seen.append((home, kw.get("most")))
        return {"sets": {}, "measured": 9, "failed": [], "seconds": 1.5}
    monkeypatch.setattr(CS, "build", fake)
    assert AA.facts_after_add(tmp_path) == {"measured": 9, "failed": 0, "seconds": 1.5} and seen == [(tmp_path, AA.MOST_AT_ONCE)]

    def boom(*a, **k):
        raise RuntimeError("no zone list")
    monkeypatch.setattr(CS, "build", boom)
    assert "no zone list" in AA.facts_after_add(tmp_path)["error"]


def test_the_item_names_the_regulation_set_the_project_applied(env):
    """2026-12-20: the item of a design carries `criteria_set`, the id of the regulation set whose criteria cards the
    project applied (`regulations.applied_set`, the chat's own record), None without one; the archive side writes it
    into the occurrence as `inputs.studio.criteria_set` (stc: tests/integration/test_criteria_sets.py)."""
    from stc_studio import regulations as RG
    p = env["p"]
    jid = run(p, apartments=["F1-02"])
    design = f"{jid}/F1-02/A"
    assert AA.item(p, design)["criteria_set"] is None
    d = RG.get("bavaria-wfb-2023")
    st = CH.load_state(p)
    st["turns"].append({"n": 7, "at": "2026-12-18T10:00:00", "user": "apply the Bavarian rules", "state": "done", "auto": None, "cards": [
        {"type": "change_group", "id": 1, "kind": "criteria", "title": RG.document_name(d), "cards": [1, 2], "count": None, "verified": True},
        {"type": "change", "id": 1, "state": "applied", "command": {"do": "criterion"}},
        {"type": "change", "id": 2, "state": "applied", "command": {"do": "room_type"}}]})
    CH._save_state(p, st)
    assert AA.item(p, design)["criteria_set"] == "bavaria-wfb-2023"
    st["turns"][-1]["cards"][2]["state"] = "open"
    CH._save_state(p, st)
    assert AA.item(p, design)["criteria_set"] is None
