"""Adding to the archive from the page, without the chat (`archive_add`: the routes `archive_ask`, `archive_status` and
`archive_card`): the Options panel and the design sheet ask for the same card the chat posts.

1. `test_status_reads_only_and_ask_makes_a_card_without_a_turn`: `archive_status` says per design what the pre-check
   says and whether it is in the archive, and writes nothing (no ledger, no card folder, the store unchanged); a design
   it cannot read is a refused row with the reason. `archive_ask` makes card R1 with no turn: the four row kinds, each
   with what made the design; the chat's state lists it under no turn and does not fail on it, the orchestrator's view
   names it; `archive_card` reads it; the refusals come back as words (status 400).
2. `test_add_from_the_page_and_the_status_after`: Add with the look-alike as a near duplicate, the card read while and
   after it adds, and the status after: the added designs are in the archive, with the time and the card of this
   project's addition; a card dismissed from the page adds nothing.
3. `test_a_generated_layout_is_added_through_the_page`: a fill with the Layout Generator as a source (the stand-in of
   the layout service) places a generated layout (agent placer, source kind generated); the page asks, the row says
   where it came from, Add writes it to the archive (the stand-in), and the status says so.

Only fake agents, the layout service's stand-in and the archive stand-in (its store in a temporary home) are used; the
clone's `archive/` is checked unchanged.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import archive_add as AA
from stc_studio import candidates as C
from stc_studio import chat as CH
from stc_studio import fill as F
from stc_studio import jobs as J
from stc_studio import layout_client as LC
from stc_studio import pipeline as PL
from stc_studio import structure as ST

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
sys.path.insert(0, str(Path(__file__).parent))
import archive_env as AE   # noqa: E402
import archive_standin as AS   # noqa: E402
import fill_fixture as FX   # noqa: E402
import layout_standin as LS   # noqa: E402
import structure_double as SD   # noqa: E402
import test_studio_archive_add as TA   # noqa: E402

ROOT = config.resolve_home().path
PROJECT = Path(__file__).resolve().parents[1] / "fixtures" / "test_building" / "project"

env = TA.env        # the project of the archive tests: fake agents, the archive stand-in in a temporary home
four = TA.four      # four designs, one per row kind
call, ok = TA.call, TA.ok


@pytest.fixture(scope="module", autouse=True)
def routes():
    before = AE.clone_archive_state()
    A.load_routes(ROOT)
    yield
    assert AE.clone_archive_state() == before, "the clone's archive/ changed"


def get(path, query):
    st, ctype, data = A.call_route("GET", "/api/studio/" + path, query, None)
    return st, (json.loads(data) if "json" in ctype else data)


def status(p, designs) -> dict:
    return {r["design"]: r for r in ok("archive_status", {"folder": str(p), "designs": designs})["designs"]}


def files(p) -> dict:
    """Every file of the project with its size and time of change: equal before and after a call that only reads."""
    return {str(f.relative_to(p)): (f.stat().st_size, f.stat().st_mtime_ns) for f in sorted(Path(p).rglob("*")) if f.is_file()}


def test_status_reads_only_and_ask_makes_a_card_without_a_turn(env, four, monkeypatch):
    p, home = env["p"], env["home"]
    store0 = AE.store_bytes(home)
    ids = [four[k] for k in ("new", "exact", "near", "refused")]
    # the status: read only
    files0 = files(p)
    st = status(p, ids + ["J9/F1-01/A", four["new"]])
    assert list(st) == ids + ["J9/F1-01/A"], "a design named twice counts once"
    assert {k: st[v]["status"] for k, v in four.items()} == {"new": "new", "exact": "exact", "near": "near", "refused": "refused"}
    assert {k: st[v]["in_archive"] for k, v in four.items()} == {"new": False, "exact": True, "near": False, "refused": False}
    assert "polygon" in st[four["refused"]]["why"]
    assert st["J9/F1-01/A"]["status"] == "refused" and st["J9/F1-01/A"]["why"] and st["J9/F1-01/A"]["in_archive"] is False
    assert all(r["added_at"] is None and r["card"] is None for r in st.values())
    assert AE.store_bytes(home) == store0 and not AA.path(p).exists() and files(p) == files0
    assert ok("archive_status", {"folder": str(p), "designs": []}) == {"designs": []}
    s, r = call("archive_status", {"folder": str(p), "designs": "accepted"})
    assert s == 400 and "list of design ids" in r["error"]
    # the page's question: a card with no turn
    card = ok("archive_ask", {"folder": str(p), "designs": ids})["card"]
    assert card["id"] == "R1" and card["turn"] is None and card["state"] == "open" and card["kind"] == "add"
    assert [r["status"] for r in card["rows"]] == ["new", "exact", "near", "refused"]
    assert all(r["made"] == {"kind": "design", "by": "agent", "agent": r["made"]["agent"]} and r["made"]["agent"] for r in card["rows"])
    assert card["rows"][2]["near"]["picture_url"] and card["rows"][0]["picture_url"]
    assert AE.store_bytes(home) == store0                      # nothing reaches the archive before Add
    led = AA.ledger(p)
    assert led["cards"]["R1"]["turn"] is None and led["cards"]["R1"]["request"]["designs"] == ids
    # the chat does not fail on it and lists it under no turn; the orchestrator's view names it
    TA.ingest(p)
    cs = CH.state(p)
    assert cs["turns"] and not [c for t in cs["turns"] for c in t["cards"] if c.get("type") == "archive"]
    assert "- R1 (add, open, asked on the page, no turn): 4 row(s)" in AA.view_text(p)
    # one card read
    s, r = get("archive_card", {"folder": str(p), "card": "R1"})
    assert s == 200 and r["card"] == card
    s, r = get("archive_card", {"folder": str(p), "card": "R7"})
    assert s == 400 and r["error"] == "the project has no archive card 'R7'"
    # refusals in words
    for body, words in (({"designs": []}, "list of design ids"), ({"designs": "accepted"}, "list of design ids"),
                        ({"designs": ["J9/F1-01/A"]}, "J9"), ({}, "list of design ids")):
        s, r = call("archive_ask", dict(body, folder=str(p)))
        assert s == 400 and words in r["error"] and r["type"] == "ArchiveAddError", r
    monkeypatch.setattr(AA, "MAX_DESIGNS", 1)
    s, r = call("archive_ask", {"folder": str(p), "designs": ids[:2]})
    assert s == 400 and "one card adds at most 1 designs, this one 2" in r["error"]
    assert list(AA.ledger(p)["cards"]) == ["R1"]               # a refused question leaves no card
    # the page shows one check at a time: a question left open (the page was closed on it) is dismissed by the next one;
    # a card of the chat stays open
    monkeypatch.setattr(AA, "MAX_DESIGNS", 48)
    chat_card = AA.add_card(p, {"designs": ids[:1]}, 1)
    c2 = ok("archive_ask", {"folder": str(p), "designs": ids[:1]})["card"]
    led = AA.ledger(p)["cards"]
    assert c2["id"] == "R3" and c2["state"] == "open"
    assert led["R1"]["state"] == "dismissed" and led["R1"]["finished"] and led[chat_card]["state"] == "open"
    assert AE.store_bytes(home) == store0


def test_add_from_the_page_and_the_status_after(env, four):
    p, home = env["p"], env["home"]
    ids = [four[k] for k in ("new", "exact", "near", "refused")]
    store0 = AE.store_bytes(home)
    card = ok("archive_ask", {"folder": str(p), "designs": ids})["card"]
    assert ok("archive_confirm", {"folder": str(p), "card": card["id"], "near": [four["near"]]}) == {"card": "R1", "state": "adding"}
    AA.wait(p, "R1")
    s, r = get("archive_card", {"folder": str(p), "card": "R1"})
    assert s == 200 and r["card"]["state"] == "done" and r["card"]["turn"] is None, r
    assert {x["design"]: x["status"] for x in r["card"]["results"]} == {four["new"]: "new", four["exact"]: "exact", four["near"]: "near"}
    assert AE.grew_by_appending(store0, AE.store_bytes(home))
    at = AA.ledger(p)["cards"]["R1"]["confirmed"]["at"]
    st = status(p, ids)
    for k in ("new", "exact", "near"):
        assert st[four[k]]["in_archive"] is True and st[four[k]]["added_at"] == at and st[four[k]]["card"] == "R1", st[four[k]]
        assert st[four[k]]["status"] == "exact"                # the archive holds its drawing now
    assert st[four["refused"]]["in_archive"] is False and st[four["refused"]]["added_at"] is None
    assert any("added the designs of card R1" in e for e in J.events_since(p, None))
    # Not now on a card of the page: nothing is added
    store1 = AE.store_bytes(home)
    c2 = ok("archive_ask", {"folder": str(p), "designs": [four["new"]]})["card"]
    assert c2["id"] == "R2" and [x["status"] for x in c2["rows"]] == ["exact"]
    ok("archive_dismiss", {"folder": str(p), "card": "R2"})
    s, r = get("archive_card", {"folder": str(p), "card": "R2"})
    assert r["card"]["state"] == "dismissed" and AE.store_bytes(home) == store1


def test_the_status_judges_each_design_on_its_own(env, monkeypatch):
    """The pre-check of several designs compares them with each other too: the second of two equal drawings comes back
    "exact, the same drawing as the first of this card", and a design may be the look-alike of an earlier one. Neither
    is in the archive. The status takes the first design's answer for an equal drawing and asks a look-alike again
    alone."""
    from stc_studio import design_ref as AP
    p = env["p"]
    monkeypatch.setattr(AP, "design_info", lambda p, d: {})
    asked = []

    def row(d, status, h, why=None):
        return {"design": d, "status": status, "hash": h, "why": why or status}

    def fake(p_, designs):
        asked.append(list(designs))
        if designs == ["C"]:
            return [row("C", "new", "h2")]
        return [row("A", "new", "h1"), row("B", "exact", "h1", "the same drawing as A of this card: recorded as one more use"),
                row("C", "near", "h2"), row("D", "exact", "h3", "already in the archive: recorded as one more use"),
                row("E", "exact", "h3", "the same drawing as D of this card: recorded as one more use"), row("F", "refused", None, "no cells")]
    monkeypatch.setattr(AA, "precheck", fake)
    st = {r["design"]: r for r in AA.status(p, ["A", "B", "C", "D", "E", "F"])}
    assert {d: (r["status"], r["in_archive"]) for d, r in st.items()} == {
        "A": ("new", False), "B": ("new", False), "C": ("new", False), "D": ("exact", True), "E": ("exact", True), "F": ("refused", False)}
    assert st["B"]["why"] == "new" and st["E"]["why"].startswith("already in the archive")
    assert asked == [["A", "B", "C", "D", "E", "F"], ["C"]]


@pytest.fixture
def generated(tmp_path, monkeypatch):
    """The test building on a copy with no archive interior anywhere, the layout service's stand-in, the structure
    engine's stand-in (or the double) and the archive stand-in with its store in a temporary home."""
    monkeypatch.setattr(C, "PROCS", 1)
    monkeypatch.setattr(C, "placements_of", lambda *a, **kw: [])
    monkeypatch.setattr(F, "POLL_S", 0.05)
    monkeypatch.setenv("STC_FILL_SEARCH", "0")
    if FX.REAL_CLIENT:
        monkeypatch.setenv("STC_STRUCTURE_ENGINE", "standin")
    else:
        monkeypatch.setattr(F, "_client", lambda: SD)
        monkeypatch.setattr(ST, "_client", lambda: SD)
        SD.REQUESTS.clear()
    monkeypatch.setattr(F, "_RUNS", {})
    store = tmp_path / "home" / "archive" / "facts.sqlite"
    monkeypatch.setattr(C, "store_path", lambda home=None: store)
    home = tmp_path / "archive_home"
    rec = AE.install(monkeypatch, home)
    p = tmp_path / "p"
    shutil.copytree(PROJECT, p)
    with LS.Standin() as s:
        monkeypatch.setenv(LC.URL_ENV, s.url)
        yield {"p": p, "home": home, "rec": rec}


def test_a_generated_layout_is_added_through_the_page(generated):
    p, home = generated["p"], generated["home"]
    pipeline = PL.check({"apartments": {"sources": ["archive", "stretched", "project", "generated"], "generator": {"tries": 5, "collect": 1}}})
    assert FX.ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty", "pipeline": pipeline}) == {"run": "F1"}
    assert FX.wait_fill(p)["state"] == "done"
    design = F.designs_in_use(p, "S1")["F1-02"]                # the generated layout that complies
    jid, apt, k = J.parse_proposal(design)
    lay = json.loads((J.job_dir(p, jid) / "result" / "plans" / apt / f"{k}.layout.json").read_text(encoding="utf-8"))
    job = J.load_job(p, jid)
    assert lay["source"]["kind"] == "generated" and job["agent"]["name"] == "placer" and job["kind"] == "archive"
    # not in the archive: the status says new, and reads only
    assert AE.store_bytes(home) == {}
    files0 = files(p)
    st = status(p, [design])[design]
    assert st["status"] == "new" and st["in_archive"] is False, st
    assert AE.store_bytes(home) == {} and not AA.path(p).exists() and files(p) == files0
    # the page asks: the row says where it came from
    card = ok("archive_ask", {"folder": str(p), "designs": [design]})["card"]
    (row,) = card["rows"]
    assert card["turn"] is None and row["status"] == "new" and row["apartment"] == "F1-02", row
    assert row["source"]["kind"] == "generated" and row["source"]["seed"] == lay["source"]["seed"]
    assert row["made"] == {"kind": "archive", "by": "agent", "agent": "placer"}
    assert AE.store_bytes(home) == {}
    # Add: it is written to the archive
    ok("archive_confirm", {"folder": str(p), "card": card["id"], "near": []})
    AA.wait(p, card["id"])
    s, r = get("archive_card", {"folder": str(p), "card": card["id"]})
    assert s == 200 and r["card"]["state"] == "done", r
    assert [(x["design"], x["status"]) for x in r["card"]["results"]] == [(design, "new")]
    occ = [json.loads(x) for x in AE.store_bytes(home)["occurrences.jsonl"].decode("utf-8").splitlines()]
    assert [o["design"] for o in occ] == [design]
    assert generated["rec"]["facts_builds"] == 1 and generated["rec"]["index_builds"] == 1
    st = status(p, [design])[design]
    assert st["in_archive"] is True and st["status"] == "exact" and st["card"] == card["id"], st
    assert st["added_at"] == AA.ledger(p)["cards"][card["id"]]["confirmed"]["at"]
    assert AS.store(home).is_dir()
