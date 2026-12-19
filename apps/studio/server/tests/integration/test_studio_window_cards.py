"""The agents suggest windows on a card (T018, H158; step W4 of WINDOWS.md, decision AP61;
EXTEND.md 3.4 and 4.1): the card `windows` posted with the desk verb is refused in words when its windows lie off the
facade, over a window, on a version not fixed or fail another check of W1; it shows a picture of the floor with the
suggested windows; only the architect's click on Apply places them (route `card_act`), all or none, each `by: {card}`, and the
removal the page's Ctrl+Z sends takes them back; Not now places nothing; a job with the option `place` that ended done
gives one card per floor (one action per plan letter), once; `view/windows.md` lists the facade, the windows and the
cards; "Since your last turn" says what the architect did with the windows and what the jobs suggested.

Projects lie in temporary folders; the T2-core export (the test project's building) is read only. No agent is started: the
queue takes nothing, a job's agent is stood in for by the suggestion files written here.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import chat as CH
from stc_studio import desk as DK
from stc_studio import jobfolder as JF
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import view as VW
from stc_studio import window_cards as WC
from stc_studio import window_jobs as WJ
from stc_studio import windows as W
from stc_studio import cards as PC
from stc_studio import seams as SM

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402
import windows_fixture as WF   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
# The architect's windows (as in the W3 tests): floor 1 W1 on F1-03 (N 6, -4..-2) and W2 on S -16 (-10..-6); floor 2 W3.
OPS = [{"op": "add", "floor": 1, "side": "N", "line": 6, "from": -4, "to": -2},
       {"op": "add", "floor": 1, "side": "S", "line": -16, "from": -10, "to": -6, "sill_m": 0.0, "head_m": 2.4},
       {"op": "add", "floor": 2, "side": "N", "line": 6, "from": 20, "to": 23}]


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body=None, method="POST"):
    query, body = (body, None) if method == "GET" else ({}, body)
    st, ctype, data = A.call_route(method, "/api/studio/" + path, query, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


@pytest.fixture()
def proj(tmp_path, monkeypatch):
    """Option 0 of the T2-core export as S1 on building B1 (fixed) and B2 (not fixed), the architect's windows, the
    orchestrator's folder, the fake agents, a queue that starts nothing."""
    p = JP.make_project(tmp_path / "proj", JP.t2core())
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))
    doc.pop("building", None)
    doc.pop("building_locked", None)
    b = WF.buildings()[0]["building"]
    doc["buildings"] = [{"id": "B1", "created": "2026-10-18T10:00:00", "from": None, "building": b},
                        {"id": "B2", "created": "2026-10-19T10:00:00", "from": "B1", "building": b}]
    doc["subdivisions"][0]["building"] = "B1"
    doc["building_in_use"] = "B1"   # H300: S1 on B1 stays the design in use while the draft B2 exists
    (p / "project.json").write_bytes((json.dumps(doc, indent=1) + "\n").encode("utf-8"))
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    CH.install(p)
    monkeypatch.chdir(p / "orchestrator")
    W.edit(p, "B1", OPS)
    yield p
    q.close()


def building():
    return WF.buildings()[0]["building"]


def ingest(p, n=1):
    st = CH.load_state(p)
    if not any(t["n"] == n for t in st["turns"]):
        st["turns"].append({"n": n, "at": "2026-10-28T10:00:00", "user": "suggest windows for F1-03", "state": "done",
                            "cards": [], "auto": None})
    CH._ingest(p, st, final=True)
    CH._save_state(p, st)
    return next(t for t in st["turns"] if t["n"] == n)


def post(p, doc, capsys) -> tuple[int, str]:
    (p / "orchestrator" / "notes" / "w.json").write_text(json.dumps(doc), encoding="utf-8")
    rc = DK.main(["--project", str(p), "card", "windows", "notes/w.json"])
    return rc, capsys.readouterr().out


def wins(p, vid="B1"):
    return [(w["id"], w["floor"], w["side"], w["line"], w["from"], w["to"]) for w in W.load(p, vid)["windows"]]


# ------------------------------------------------------------------------------------------- the refusals --

def test_validate_card_refuses_in_words(proj):
    p = proj
    b = building()
    facade, cores = W.facade_sides(b), W.core_sides(b)
    core = sorted(cores)[0]
    inner = next(("N", line, k) for line in range(-10, 5) for k in range(-10, 10)
                 if ("N", line, k) not in facade and ("N", line, k) not in cores)
    ok_w = {"floor": 1, "side": "N", "line": 6, "from": -7, "to": -5}
    v = lambda doc: WC.problems(p, doc)   # noqa: E731
    assert v({"subdivision": "S1", "windows": [ok_w]}) == []
    assert v({"building": "B1", "windows": [ok_w]}) == []
    assert v({"windows": [ok_w]}) == ['name the building version ("building": "B1") or the subdivision ("subdivision": "S2") '
                                      'the windows are for']
    assert v({"subdivision": "S7", "windows": [ok_w]}) == ["the project has no subdivision 'S7'"]
    assert v({"subdivision": "S1", "building": "B2", "windows": [ok_w]}) == ["subdivision S1 lies on building B1, not on B2"]
    assert v({"building": "B2", "windows": [ok_w]}) == [
        "building B2 is not fixed yet: windows are suggested once a subdivision is chosen on it"]
    assert v({"building": "B9", "windows": [ok_w]}) == ["the project has no building B9"]
    # off the facade: onto a core, inside the building
    on_core = {"floor": 1, "side": core[0], "line": core[1], "from": core[2], "to": core[2] + 1}
    (msg,) = v({"building": "B1", "windows": [on_core]})
    assert msg.startswith("window 1: windows go on the facade only: floor 1, the facade at") and msg.endswith("runs onto a core")
    (msg,) = v({"building": "B1", "windows": [ok_w, {"floor": 1, "side": "N", "line": inner[1], "from": inner[2], "to": inner[2] + 1}]})
    assert msg.startswith("window 2: windows go on the facade only") and msg.endswith(
        "is not all on one straight facade stretch of the building's outline")
    # over the architect's W1, over an earlier window of the card, heights, floor, width
    assert v({"building": "B1", "windows": [{"floor": 1, "side": "N", "line": 6, "from": -3, "to": -1}]}) == [
        "window 1: floor 1, the facade at y 3.75 m from x -1.875 to -0.625 m overlaps window W1"]
    assert v({"building": "B1", "windows": [ok_w, {"floor": 1, "side": "N", "line": 6, "from": -6, "to": -5}]}) == [
        "window 2: floor 1, the facade at y 3.75 m from x -3.75 to -3.125 m overlaps window W4"]
    assert v({"building": "B1", "windows": [dict(ok_w, sill_m=2.0, head_m=1.0)]}) == [
        "window 1: the sill (2 m) must lie below the head (1 m)"]
    assert v({"building": "B1", "windows": [dict(ok_w, floor=9)]}) == ["window 1: floor must be 1 to 3 (the floors of the building)"]
    assert v({"building": "B1", "windows": [dict(ok_w, to=-9)]}) == [
        "window 1: a window is at least one module (0.625 m) wide: `to` must be past `from`"]
    assert v({"building": "B1", "windows": [dict(ok_w, colour="red")]})[0].startswith("window 1: unknown key 'colour'")
    # the apartment a window is said to light must be the one behind it (in the card's subdivision, else the version's)
    assert v({"building": "B1", "windows": [dict(ok_w, apartment="F1-03", room="Bedroom")]}) == []
    assert v({"building": "B1", "windows": [dict(ok_w, apartment="F1-05")]}) == ["window 1: it lies on the facade of F1-03 in S1, not of F1-05"]
    assert v({"building": "B1", "windows": [{"floor": 1, "side": "N"}]}) == [
        "window 1: line, from, to missing (a window is {floor, side, line, from, to} in the building's grid)"]
    # the card's form
    assert v({"building": "B1", "windows": []}) == ["no window: suggest at least one"]
    assert v({"building": "B1", "windows": [ok_w] * (WC.MAX_WINDOWS + 1)}) == [f"more than {WC.MAX_WINDOWS} windows on one card"]
    assert v({"building": "B1"}) == ['give the windows either as "windows": [...] or as "options": [{key, label, windows}], one of them']
    assert v({"building": "B1", "windows": [ok_w], "options": []})[0].startswith("give the windows either as")
    assert v({"building": "B1", "windows": [ok_w], "colour": 1}) == [
        "unknown key 'colour' (a windows card has building, subdivision, job, title, why, windows, options)"]
    assert v({"building": "B1", "job": "J99", "windows": [ok_w]}) == ["the project has no job J99"]
    assert v({"building": "B1", "options": [{"key": "A", "windows": [ok_w]}, {"key": "a", "windows": [ok_w]}]}) == [
        "option a is given twice"]
    assert v({"building": "B1", "options": [{"key": "A", "windows": [ok_w]}, {"key": "B", "windows": [dict(ok_w, side="E")]}]})[0] \
        .startswith("option B, window 1: windows go on the facade only")
    assert v("not a card") == ["a windows card is a JSON object {building or subdivision, windows: [...]} (see your rules)"]
    # the seam says the same through the part `windows`
    assert SM.validate_card(p, "windows", {"windows": [ok_w]}) == v({"windows": [ok_w]})


def test_the_desk_verb_refuses_and_writes_nothing(proj, capsys):
    p = proj
    rc, out = post(p, {"building": "B1", "windows": [{"floor": 1, "side": "N", "line": 6, "from": -3, "to": -1}]}, capsys)
    assert rc == 2 and out.strip() == "REFUSED: window 1: floor 1, the facade at y 3.75 m from x -1.875 to -0.625 m overlaps window W1"
    assert not list((p / "orchestrator" / "outbox").glob("card-*.json"))


# --------------------------------------------------------------------------- the card, Apply and Not now --

def test_apply_places_the_windows_all_or_none_and_the_undo_takes_them_back(proj, capsys):
    p = proj
    before = wins(p)
    doc = {"subdivision": "S1", "why": "The bedroom and the children's room need light.",
           "windows": [{"floor": 1, "side": "N", "line": 6, "from": -7, "to": -5, "apartment": "F1-03", "room": "Bedroom"},
                       {"floor": 1, "side": "N", "line": 6, "from": -9, "to": -7, "apartment": "F1-03", "room": "Children",
                        "sill_m": 0.5, "head_m": 2.25}]}
    rc, out = post(p, doc, capsys)
    assert rc == 0 and out.startswith('RECORDED: card "2 windows suggested for floor 1" of the part windows '
                                      "(waits for the architect's click: Apply, or Not now")
    assert wins(p) == before, "the desk verb places nothing"
    t = ingest(p)
    assert t["cards"] == [{"type": "part", "id": "O1", "part": "windows"}] and not t.get("refused")
    (pc,) = [c["part_card"] for tt in CH.state(p)["turns"] for c in tt["cards"] if c["type"] == "part"]
    assert pc["state"] == "open" and pc["actions"] == [{"key": "apply", "label": "Apply"}]
    assert pc["text"].splitlines() == ["The bedroom and the children's room need light.",
                                       "2 windows (F1-03 Bedroom 1.25 m; F1-03 Children 1.25 m).",
                                       "Nothing is placed before you click Apply; Ctrl+Z on the canvas takes it back."]
    st, png = call("card_picture", {"folder": str(p), "card": "O1", "key": "picture"}, method="GET")
    assert st == 200 and png[:8] == b"\x89PNG\r\n\x1a\n" and len(png) > 5000
    # The architect draws a window over the second one since: Apply is refused, nothing placed, the card stays open
    W.edit(p, "B1", [{"op": "add", "floor": 1, "side": "N", "line": 6, "from": -8, "to": -7}])
    mid = wins(p)
    st, r = call("card_act", {"folder": str(p), "card": "O1", "action": "apply"})
    assert st == 400 and r["error"] == ("O1 cannot be applied now: window 2: floor 1, the facade at y 3.75 m from x -5.625 "
                                        "to -4.375 m overlaps window W4")
    assert wins(p) == mid and PC.load(p)["cards"]["O1"]["state"] == "open"
    assert PC.load(p)["cards"]["O1"]["problem"].startswith("window 2:")
    # they take their away (as Ctrl+Z would), clicks Apply: both, in one step, each by the card
    W.edit(p, "B1", [{"op": "remove", "id": "W4"}])
    r = ok("card_act", {"folder": str(p), "card": "O1", "action": "apply"})
    assert r["card"]["state"] == "done" and r["card"]["acted"]["words"] == "placed 2 windows on floor 1 of B1 (W5 to W6)."
    after = W.load(p, "B1")
    new = [w for w in after["windows"] if w["id"] in ("W5", "W6")]
    assert [(w["side"], w["line"], w["from"], w["to"], w["sill_m"], w["by"]) for w in sorted(new, key=lambda w: w["id"])] == [
        ("N", 6, -7, -5, None, {"card": "O1"}), ("N", 6, -9, -7, 0.5, {"card": "O1"})]
    assert after["history"][-2:] == [{"at": new[0]["at"], "by": {"card": "O1"}, "op": "add", "id": "W5", "floor": 1},
                                     {"at": new[0]["at"], "by": {"card": "O1"}, "op": "add", "id": "W6", "floor": 1}]
    st, r = call("card_act", {"folder": str(p), "card": "O1", "action": "apply"})
    assert st == 400 and r["error"] == "O1 is done, not open"
    # the page's Ctrl+Z: the inverse step through the route the architect's steps take
    ok("windows_edit", {"folder": str(p), "subdivision": "S1", "ops": [{"op": "remove", "id": "W6"}, {"op": "remove", "id": "W5"}]})
    assert wins(p) == before
    ev = J.events_since(p, None)
    assert "The architect clicked Apply on card O1 (windows): placed 2 windows on floor 1 of B1 (W5 to W6)." in ev
    assert "The architect removed 3 windows on floor 1 of B1." in ev, ev


def test_not_now_places_nothing_and_is_told(proj, capsys):
    p = proj
    before = W.load(p, "B1")
    rc, _ = post(p, {"building": "B1", "title": "A window for the stair hall side",
                     "windows": [{"floor": 2, "side": "N", "line": 6, "from": 24, "to": 26}]}, capsys)
    assert rc == 0
    ingest(p)
    r = ok("card_act", {"folder": str(p), "card": "O1", "action": "not_now"})
    assert r["card"]["state"] == "dismissed" and r["card"]["title"] == "A window for the stair hall side"
    assert W.load(p, "B1") == before
    assert "The architect dismissed card O1 (windows); nothing was applied." in J.events_since(p, None)


# ------------------------------------------------------------------------------------------- a job's card --

def _place_job(p, apartments):
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=apartments, windows="place", windows_because="place windows too"))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    J.confirm(p, jid)
    return jid, J.job_dir(p, jid)


def _suggest(d, apt, letter, windows, why="Light for the rooms on the street."):
    f = d / "agent" / "plans" / apt / f"{letter}.windows.json"
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"format": WJ.SUGGESTION_FORMAT, "why": why, "windows": windows}), encoding="utf-8")


def test_a_place_job_that_ended_gives_one_card_per_floor_once(proj):
    p = proj
    jid, d = _place_job(p, ["F1-03", "F1-05"])
    # the agent's suggestions (in each plan's grid; F1-03 is mirrored, sx -1, its grid's x 0 at the world's x -1.25 m):
    # F1-03 plans A (two) and B (one), F1-05 plan A (one, on its facade)
    _suggest(d, "F1-03", "A", [{"side": "N", "line": 22, "from": 3, "to": 5, "room": "Bedroom", "why": "light for the bed"},
                              {"side": "N", "line": 22, "from": 5, "to": 7}])
    _suggest(d, "F1-03", "B", [{"side": "N", "line": 22, "from": 5, "to": 7, "room": "Living room"},
                              {"side": "N", "line": 22, "from": 0, "to": 2}])                     # over the architect's W1: left out
    b5 = json.loads(JF.plan_brief_file(d, "F1-05", "A").read_text(encoding="utf-8"))
    given = {(w["side"], w["line"], x) for w in b5.get("windows") or [] for x in range(w["from"], w["to"])}
    run = next(r for r in WJ._runs(sorted(WJ.facade_sides_of(b5))) if r["to"] - r["from"] >= 2
               and not {(r["side"], r["line"], x) for x in range(r["from"], r["from"] + 2)} & given)
    _suggest(d, "F1-05", "A", [{"side": run["side"], "line": run["line"], "from": run["from"], "to": run["from"] + 2, "room": "Studio"}])
    # not ended yet: no card
    assert ok("window_cards", {"folder": str(p)}) == {"cards": []}
    assert not (p / "windows" / "job_cards.json").exists()
    Q.set_status(d, "done", finished="2026-10-28T12:00:00")
    (c,) = ok("window_cards", {"folder": str(p)})["cards"]
    assert (c["id"], c["job"], c["floor"], c["at"], c["state"], c["turn"]) == ("O1", jid, 1, "2026-10-28T12:00:00", "open", None)
    assert c["title"] == f"{jid} suggests windows for floor 1: plan A, plan B"
    assert c["actions"] == [{"key": "apply_a", "label": "Apply plan A"}, {"key": "apply_b", "label": "Apply plan B"}]
    assert c["picture_url"].endswith("card=O1&key=picture")
    st, png = call("card_picture", {"folder": str(p), "card": "O1", "key": "picture"}, method="GET")
    assert st == 200 and png[:8] == b"\x89PNG\r\n\x1a\n"
    doc = PC.load(p)["cards"]["O1"]["doc"]
    assert doc["subdivision"] == "S1" and doc["job"] == jid and [o["key"] for o in doc["options"]] == ["A", "B"]
    assert [len(o["windows"]) for o in doc["options"]] == [3, 1]
    assert doc["options"][0]["why"] == "F1-03: Light for the rooms on the street. F1-05: Light for the rooms on the street."
    led = WC.ledger(p)["jobs"][jid]
    assert led["cards"] == {"1": "O1"} and led["windows"] == 4 and len(led["problems"]) == 1
    assert led["problems"][0] == "plans/F1-03/B.windows.json, window 2: it lies over a window the architect drew (a given window stays as it is)"
    # asked again: the same card, none new; the events say it once
    assert [x["id"] for x in ok("window_cards", {"folder": str(p)})["cards"]] == ["O1"]
    assert WC.ensure_job_cards(p) == []
    ev = J.events_since(p, None)
    assert f"{jid} suggested 4 windows (floor 1 card O1); they wait for the architect's Apply or Not now." in ev
    assert f"{jid}: 1 suggestion left out (plans/F1-03/B.windows.json, window 2: it lies over a window the architect drew (a given window stays as it is))." in ev
    # The architect applies plan B: its one window, by the card; the card is done (plan A is not placed)
    before = wins(p)
    r = ok("card_act", {"folder": str(p), "card": "O1", "action": "apply_b"})
    assert r["card"]["state"] == "done" and r["card"]["acted"]["label"] == "Apply plan B"
    added = [w for w in W.load(p, "B1")["windows"] if (w["id"], w["floor"], w["side"], w["line"], w["from"], w["to"]) not in before]
    assert [(w["side"], w["line"], w["from"], w["to"], w["by"]) for w in added] == [("N", 6, -9, -7, {"card": "O1"})]
    assert ok("window_cards", {"folder": str(p)})["cards"][0]["state"] == "done"
    # a job without `place`, and a job of `place` that failed: no card
    jid2, d2 = _place_job(p, ["F1-03"])
    _suggest(d2, "F1-03", "A", [{"side": "N", "line": 22, "from": 3, "to": 5}])
    Q.set_status(d2, "failed", finished="2026-10-28T13:00:00", error="x")
    assert [x["id"] for x in ok("window_cards", {"folder": str(p)})["cards"]] == ["O1"]


def test_a_place_job_without_suggestions_says_so(proj):
    p = proj
    jid, d = _place_job(p, ["F1-03"])
    Q.set_status(d, "done", finished="2026-10-28T12:00:00")
    assert ok("window_cards", {"folder": str(p)}) == {"cards": []}
    assert WC.ledger(p)["jobs"][jid]["cards"] == {}
    assert f"{jid} suggested no windows." in J.events_since(p, None)


# ------------------------------------------------------------------------------- the view and the events --

def test_view_windows_md_lists_the_facade_the_windows_and_the_cards(proj, capsys):
    p = proj
    rc, _ = post(p, {"subdivision": "S1", "windows": [{"floor": 1, "side": "N", "line": 6, "from": -9, "to": -7}]}, capsys)
    assert rc == 0
    ingest(p)
    VW.write(p)
    t = (p / "orchestrator" / "view" / "windows.md").read_text(encoding="utf-8")
    lines = t.splitlines()
    assert lines[0] == "# Windows"
    assert "## Building B1 (the canvas's): subdivisions S1; apartments named from S1" in lines
    assert not any(x.startswith("## Building B2") for x in lines), "a version not fixed takes no windows"
    st = next(x for x in lines if x.startswith("Facade stretches"))
    assert "N 6 from -9 to 7 (10 m)" in st and st.count(" from ") == len(W.stretches(building()))
    assert "Floor 1: 2 windows." in lines and "Floor 3: no windows." in lines
    w1 = next(x for x in lines if x.startswith("- W1:"))
    assert w1.startswith("- W1: N 6 from -4 to -2 (1.25 m wide), F1-03, sill 0.90 m (the setting), head 2.25 m (the setting); by the architect ")
    w2 = next(x for x in lines if x.startswith("- W2:"))
    assert "sill 0.00 m, head 2.40 m" in w2
    assert "- O1: 1 window suggested for floor 1 (open, waiting for the architect)" in lines
    assert "`windows.md`" in (p / "orchestrator" / "view" / "README.md").read_text(encoding="utf-8")


def test_events_say_what_the_architect_did_with_the_windows(proj, monkeypatch):
    p = proj
    ev = J.events_since(p, None)
    assert "The architect placed 2 windows on floor 1 of B1." in ev and "The architect placed 1 window on floor 2 of B1." in ev
    at = W.load(p, "B1")["history"][-1]["at"]
    monkeypatch.setattr(W.PJ, "now", lambda: "2100-01-01T00:00:00")     # a later step (the clock's seconds)
    W.edit(p, "B1", [{"op": "move", "id": "W1", "from": -7, "to": -4}, {"op": "set", "id": "W2", "sill_m": 0.9}])
    later = [e for _, e in SM.events(p, at)]
    assert later == ["The architect moved or resized 1 window on floor 1 of B1.", "The architect changed the heights of 1 window on floor 1 of B1."]
    assert not [e for _, e in SM.events(p, "2100-01-01T00:00:00")]


def test_the_words_for_the_orchestrator():
    rules = (Path(__import__("stc_studio").__file__).resolve().parent / "orchestrator_rules.md").read_text(encoding="utf-8")
    for words in ("python ../desk-tools/studio.py card windows notes/<file>.json", "view/windows.md",
                  "Never place windows yourself"):
        assert words in rules, words
