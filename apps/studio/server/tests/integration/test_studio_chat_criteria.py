"""The chat's criteria cards and the compliance table (the chat demonstration, round 3; `comply.py`, `changecmd.py`, the
desk verbs `comply` and `change`).

A document's rules are mapped by the agent to lines of the project's criteria, or said to have no check: the studio
never invents one. Tested here: the criteria text edited in memory, a criteria card's fields (name, before and after
with the unit, source), its refusals (a source without words, a line no check reads, a number the check cannot read,
two cards for one change), the count on a card and on a group (real verdicts of the studio's checks on measured plans),
the words when nothing can be counted, the group's record with the turn, the verb `comply` (what it refuses, what it
prints, what it stores: rules, counts, failing apartments and rooms with the measured number), the line that tells the
agent a table is of an earlier state, and the rules.

Only the fake agent is started (`studio_fakes/fake_orchestrator_demo.py`). The plans are the fixtures of
`zones_fixtures/`, measured here by the real tools (`compliance.facts_of`); nothing changes a project.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import changecmd as CC
from stc_studio import chat as CH
from stc_studio import comply as CP
from stc_studio import desk as DK
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import context_env as CE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path
HERE = Path(__file__).resolve().parent
ZFX = HERE / "zones_fixtures"
FAKE = HERE / "studio_fakes" / "fake_orchestrator_demo.py"
ok = CE.ok
PLANS = ("J1_F1-04", "J1_F1-05", "J1_F1-06", "J1_F1-07")
SRC = {"rule": "3.2", "words": "Habitable rooms at most 1.45 times as long as wide"}


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture(scope="module")
def t2core():
    return JP.t2core()


@pytest.fixture(scope="module")
def measured():
    """{name: (brief, plan, facts)} of the four fixture plans, measured once by the real tools under the standard files."""
    files = DF.load(DF.master_dir())
    out = {}
    for n in PLANS:
        b = json.loads((ZFX / f"{n}.brief.json").read_text(encoding="utf-8"))
        pl = json.loads((ZFX / f"{n}.layout.json").read_text(encoding="utf-8"))
        out[n] = (b, pl, CO.facts_of(b, pl, files))
    return out


@pytest.fixture
def env(tmp_path, monkeypatch, t2core):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    lst = {"format": "floorplan-agents@1", "agents": {}}
    for b in ("change", "comply", "reply"):
        lst["agents"][b] = {"kind": "command", "label": f"fake ({b})", "executable": "", "models": ["opus"], "default_model": "opus",
                            "needs_confirmation": False, "argv": ["{python}", str(FAKE), b, "{prompt}", "{model}", "--add-dir", "{brief_dir}"],
                            "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]},
                            "output": "claude-stream-json"}
    f = tmp_path / "orchestrator_agents.json"
    f.write_text(json.dumps(lst), encoding="utf-8")
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENTS", str(f))
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", "reply")
    monkeypatch.setenv("FAKE_ORCH_RECORD", str(tmp_path / "orch.jsonl"))
    monkeypatch.setenv("STC_STUDIO_ARCHIVE_FIRST", "0")
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", t2core)
    yield {"p": p, "tmp": tmp_path, "orch": tmp_path / "orch.jsonl", "use": lambda name: monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", name),
           "mp": monkeypatch}
    q.close()


@pytest.fixture
def design(env, measured):
    """The project with four apartments that have an interior in use (the measured fixture plans) and one that has
    none: `comply.in_use` and the stored facts are stood in, the verdicts are the real checks'."""
    rows = [{"apartment": f"F1-0{k}", "floor": 0, "design": f"J1/F1-0{k}/A", "brief": measured[n][0], "plan": measured[n][1], "why": None}
            for k, n in enumerate(PLANS, 4)]
    rows.append({"apartment": "F1-08", "floor": 0, "design": None, "brief": None, "plan": None, "why": "no interior in use"})
    facts = {id(measured[n][1]): measured[n][2] for n in PLANS}
    env["mp"].setattr(CP, "in_use", lambda p: {"subdivision": "S1", "building": "B1", "apartments": [dict(r) for r in rows]})
    env["mp"].setattr(C, "stored_facts", lambda p, brief, plan, ik: facts.get(id(plan)))
    return env


def turn(p, text="Hello.", context=None) -> dict:
    ok("chat_send", {"folder": str(p), "text": text, "context": context})
    return CE.wait_turn(p)["turns"][-1]


def one(p, c, document=None) -> dict:
    cards, probs = CC.check(p, {"changes": [c], **({"document": document} if document else {})})
    assert probs == [] and len(cards) == 1, probs
    return cards[0]


def bad(p, c, document=None) -> str:
    cards, probs = CC.check(p, {"changes": [c], **({"document": document} if document else {})})
    assert cards == [] and len(probs) == 1, (cards, probs)
    return probs[0]


def judged(measured, text: str, lid: str) -> dict:
    """{plan name: whether line `lid` is not among the failed lines} by the judge itself, under the criteria `text`."""
    files = DF.load(DF.master_dir())
    files["criteria"] = DF.parse(text, "criteria")
    jd = CO.Judge(files)
    return {n: lid not in [x["id"] for x in jd.judge(measured[n][2])["failed"]] for n in PLANS}


# ------------------------------------------------------------------------------------- the text edited in memory --

def test_the_criteria_are_edited_in_memory_as_the_briefs_switches_write_them(env):
    p = env["p"]
    text = CP.criteria_text(p)
    before = (p / "brief" / "criteria.md").read_bytes()
    t = CP.edited(text, [{"id": "max-room-area", "on": True}, {"id": "max-elongation", "value": "2.0", "index": 0},
                         {"id": "window-habitable", "on": False, "value": "1.875 m", "index": 0}])
    assert "- [x] **Maximum room areas.**" in t and "- [ ] **Maximum room areas.**" in text
    assert "at most **2.0** times" in t and "at most **2.5** times" in text
    assert "- [ ] **Window in every habitable room.**" in t and "at least **1.875 m** of outside wall" in t
    assert len(t.splitlines()) == len(text.splitlines())
    assert (p / "brief" / "criteria.md").read_bytes() == before          # the file is only read
    with pytest.raises(CP.ComplyError, match="no line with id 'nope'"):
        CP.edited(text, [{"id": "nope", "on": True}])
    with pytest.raises(CP.ComplyError, match="has 1 numbers in bold, no number 3"):
        CP.edited(text, [{"id": "max-elongation", "value": "2", "index": 2}])
    # the checks read the edited text: the line in force, at the new number
    x = CP.line_of(CP.files_of(p, t), "max-elongation")
    assert x["ticked"] and x["bold"] == ["2.0"] and CP.check_state(x) == (True, None)
    assert CP.line_of(CP.files_of(p), "max-elongation")["bold"] == ["2.5"]
    ok_, why = CP.check_state(CP.line_of(CP.files_of(p, CP.edited(text, [{"id": "max-hall-width", "on": True}])), "max-hall-width"))
    assert ok_ is False and "no tool checks a hall's width" in why


def test_a_bare_number_keeps_the_lines_unit():
    assert CP.with_unit("1.875", "1.25 m") == "1.875 m" and CP.with_unit("3", "2 m²") == "3 m²"
    assert CP.with_unit("90", "90") == "90" and CP.with_unit("2.0", "2.5") == "2.0"       # a plain number has no unit to carry
    assert CP.with_unit("1.5 m", "1.25 m") == "1.5 m" and CP.with_unit("150 cm", "1.25 m") == "150 cm"


# --------------------------------------------------------------------------------------------- the criteria card --

def test_a_criteria_card_carries_its_name_before_and_after_and_its_source(env):
    p = env["p"]
    c = one(p, {"do": "criterion", "id": "max-room-area", "on": True, "source": dict(SRC, document="Funding rules.pdf")})
    assert c["card"] == {"name": "Maximum room areas", "before": "off", "after": "on",
                         "source": {"document": "Funding rules.pdf", "rule": "3.2", "words": SRC["words"]}}
    assert (c["do"], c["id"], c["on"]) == ("criterion", "max-room-area", True)
    # the file names the document once; a number without its unit gets the line's
    c = one(p, {"do": "criterion", "id": "window-habitable", "value": "1.875", "source": SRC}, document="Funding rules.pdf")
    assert (c["card"]["before"], c["card"]["after"], c["value"], c["index"]) == ("1.25 m", "1.875 m", "1.875 m", 0)
    assert c["card"]["source"]["document"] == "Funding rules.pdf" and c["title"] == "Window in every habitable room: 1.25 m to 1.875 m"
    # a card without a source is the card of round 2, with the three new fields
    c = one(p, {"do": "criterion", "id": "max-elongation", "value": "2.0"})
    assert c["card"] == {"name": "No elongated habitable rooms", "before": "2.5", "after": "2.0"}
    card = CC.card_of(dict(c, card=dict(c["card"], count={"words": "x"})), 3)
    assert (card["name"], card["before"], card["after"], card["count"]) == ("No elongated habitable rooms", "2.5", "2.0", {"words": "x"})
    assert card["command"] == {"do": "criterion", "id": "max-elongation", "value": "2.0", "index": 0} and "card" not in card
    assert CC.again_problem(p, card) is None
    # an upload's id stands for its name
    from stc_studio import uploads as UP
    env["mp"].setattr(UP, "get", lambda p_, uid: {"id": uid, "name": "Housing rules 2026.pdf"})
    assert one(p, {"do": "criterion", "id": "short-hall", "on": True, "source": SRC}, document="U3")["card"]["source"]["document"] == "Housing rules 2026.pdf"


def test_what_a_criteria_card_refuses(env):
    p = env["p"]
    on = {"do": "criterion", "id": "max-room-area", "on": True}
    assert "name the document the rule comes from" in bad(p, dict(on, source=SRC))
    assert "say in a few words what the rule asks" in bad(p, dict(on, source={"rule": "1"}), document="D.pdf")
    assert "source must be {document, rule, words}" in bad(p, dict(on, source="rule 3.2"), document="D.pdf")
    assert "at most 200 characters (it has 300)" in bad(p, dict(on, source={"words": "x" * 300}), document="D.pdf")
    assert one(p, dict(on, source={"words": "y" * 230}), document="D.pdf")["card"]["source"]["rule"] is None     # about 200
    # a rule of a document is never switched on as a line no check reads; without a source the card stays as it was
    why = bad(p, {"do": "criterion", "id": "max-hall-width", "on": True, "source": SRC}, document="D.pdf")
    assert "the studio has no check for \"Maximum hall width\"" in why and "instead of offering a card" in why
    assert one(p, {"do": "criterion", "id": "max-hall-width", "on": True})["on"] is True
    # a number the line's check cannot read is refused with the check's own words (its range, its grid)
    why = bad(p, {"do": "criterion", "id": "window-habitable", "value": "1 m"})
    assert "cannot stand at 1 m" in why and "whole grid steps of 0.625 m" in why
    assert "cannot stand at 0.5" in bad(p, {"do": "criterion", "id": "max-elongation", "value": "0.5"})
    assert "cannot stand at 120" in bad(p, {"do": "criterion", "id": "furniture-quality-threshold", "value": 120})
    assert "stands at 1.25 m already" in bad(p, {"do": "criterion", "id": "window-habitable", "value": "1.25"})
    assert "is on already" in bad(p, {"do": "criterion", "id": "min-room-area", "on": True, "source": SRC}, document="D.pdf")
    # one card a change: the same part of a line twice in one file is refused, its number and its switch are two parts
    two = {"changes": [{"do": "criterion", "id": "max-elongation", "value": "2.0"}, {"do": "criterion", "id": "max-elongation", "value": "2.2"}]}
    assert "two changes set the same part of the line 'max-elongation'" in CC.check(p, two)[1][0]
    both = {"changes": [{"do": "criterion", "id": "short-hall", "value": "3"}, {"do": "criterion", "id": "short-hall", "on": True}]}
    assert CC.check(p, both)[1] == []


# -------------------------------------------------------------------------------------------------- the counts --

def test_the_count_on_a_card_is_the_checks_own_verdict(design, measured):
    p = design["p"]
    text = CP.criteria_text(p)
    # max corners 8 to 4: no fixture plan complies any more; maximum room areas on: one fails (its open kitchen zone)
    for edit, lid in (({"id": "max-corners", "value": "4", "index": 0}, "max-corners"), ({"id": "max-room-area", "on": True}, "max-room-area"),
                      ({"id": "no-wall-jog", "on": True}, "no-wall-jog"), ({"id": "window-habitable", "value": "3.125 m", "index": 0}, "window-habitable")):
        want = judged(measured, CP.edited(text, [edit]), lid)
        cnt = CP.count(p, [edit])
        assert (cnt["interiors"], cnt["before"], cnt["unknown"]) == (4, 4, 0), cnt
        assert cnt["after"] == sum(want.values()), (edit, cnt, want)
        assert cnt["no_longer"] == [f"F1-0{k}" for k, n in enumerate(PLANS, 4) if not want[n]] and cnt["newly"] == []
        assert cnt["words"] == f"Interiors in use: 4 of 4 comply now, {cnt['after']} of 4 would after this change."
    assert CP.count(p, [{"id": "max-corners", "value": "4", "index": 0}])["after"] == 0
    assert CP.count(p, [{"id": "max-room-area", "on": True}])["no_longer"] == ["F1-07"]
    assert CP.count(p, [{"id": "window-habitable", "value": "3.125 m", "index": 0}])["after"] == 4
    # several changes together, and the archive after them (here a home without stored facts: said, not guessed)
    design["mp"].setattr(C, "own_shape", lambda p_, files, zones, **kw: {"way": "no store", "counts": {}})
    g = CP.count(p, [{"id": "max-room-area", "on": True}, {"id": "no-wall-jog", "on": True}], archive=True, group=2)
    assert (g["before"], g["after"], g["no_longer"], g["archive"]) == (4, 2, ["F1-04", "F1-07"], None)
    assert g["words"] == ("Interiors in use: 4 of 4 comply now, 2 of 4 would after all 2 changes. The archive has no stored "
                          "measurements to count.")
    design["mp"].setattr(C, "own_shape", lambda p_, files, zones, **kw: {"counts": {"interiors": 1762, "complies": 546}})
    g = CP.count(p, [{"id": "max-room-area", "on": True}], archive=True)
    assert g["archive"] == {"complies": 546, "interiors": 1762} and g["words"].endswith("Archive: 546 of 1,762 interiors would comply.")
    # the project was only read
    assert CP.criteria_text(p) == text


def test_a_count_that_cannot_be_made_says_so(env, measured):
    p = env["p"]
    edit = [{"id": "max-room-area", "on": True}]
    # no interior in use (the test project has none)
    c = CP.count(p, edit)
    assert (c["interiors"], c["before"], c["after"]) == (0, 0, 0) and c["words"] == "No interior is in use yet, so nothing is counted for the design."
    # interiors without stored facts are not measured here and never counted as complying
    b, pl, _f = measured[PLANS[0]]
    rows = [{"apartment": "F1-04", "floor": 0, "design": "J1/F1-04/A", "brief": b, "plan": pl, "why": None}]
    c = CP.count(p, edit, rows)
    assert (c["interiors"], c["unknown"], c["before"], c["after"]) == (1, 1, 0, 0)
    assert c["words"] == "The 1 interiors in use have no stored measurements, so their compliance cannot be counted."
    # one measured, one not
    env["mp"].setattr(C, "stored_facts", lambda p_, brief, plan, ik: measured[PLANS[0]][2] if plan is pl else None)
    b2, pl2, _ = measured[PLANS[1]]
    c = CP.count(p, edit, rows + [{"apartment": "F1-05", "floor": 0, "design": "J1/F1-05/A", "brief": b2, "plan": pl2, "why": None}])
    assert c["words"] == "Interiors in use: 1 of 1 comply now, 1 of 1 would after this change. 1 more is not measured."
    # three measured under the criteria now, one of them under the changed ones too: "now" counts all three, "after" waits
    # for the run, never "1 of 1" (2026-12-24, "4 of the 4 measured interiors comply" where 14 were measured)
    four = [{"apartment": f"F1-0{k}", "floor": 0, "design": f"J1/F1-0{k}/A", "brief": b, "plan": pl, "why": None} for k in range(4, 8)]
    ok_, no_ = {"outcome": "complies"}, {"outcome": "fails"}
    answers = iter([{"F1-04": ok_, "F1-05": ok_, "F1-06": no_, "F1-07": None}, {"F1-04": no_, "F1-05": None, "F1-06": None, "F1-07": None}])
    with env["mp"].context() as mp:
        mp.setattr(CP, "verdicts", lambda *a: next(answers))
        mp.setattr(CP, "archive_count", lambda *a: {"complies": 38, "interiors": 1804})
        c = CP.count(p, edit, four, archive=True, group=16)
    assert (c["interiors"], c["before"], c["after"], c["no_longer"]) == (4, 2, None, [])
    assert c["words"] == ("Interiors in use: 2 of 3 comply now. What they would after all 16 changes is counted by the next run: the change asks "
                          "for a new measurement of every interior. 1 more is not measured. Archive: 38 of 1,804 interiors would comply.")
    from stc_studio import changewords as CW
    got = CW.count_codes(c["words"])                             # each sentence has its German on the page
    assert len(got) == 3 and all(m["code"] for m in got), got
    # an error is said in the card's line; the card is still offered
    def broken(*a, **k):
        raise RuntimeError("the store is locked")
    env["mp"].setattr(CP, "verdicts", broken)
    c = CP.count(p, edit, rows, archive=True)
    assert c["words"] == "What it means for the interiors in use could not be counted (RuntimeError: the store is locked)." and c["archive"] is None
    cards, groups, probs = CC.offer(p, {"changes": [{"do": "criterion", "id": "max-room-area", "on": True}]})
    assert probs == [] and groups == [] and "could not be counted" in cards[0]["card"]["count"]["words"]


def test_the_cards_of_one_document_are_a_group_with_its_own_count(design):
    p = design["p"]
    doc = {"document": "Funding rules.pdf", "changes": [
        {"do": "criterion", "id": "max-room-area", "on": True, "source": {"rule": "2.3", "words": "No room above its maximum area"}},
        {"do": "criterion", "id": "no-wall-jog", "on": True, "source": {"rule": "4.1", "words": "No small steps in walls"}},
        {"do": "criterion", "id": "max-corners", "value": "6"},
        {"do": "run", "from": "apartments"}]}
    cards, groups, probs = CC.offer(p, doc)
    assert probs == [] and [c["do"] for c in cards] == ["criterion", "criterion", "criterion", "run"]
    assert [c["card"]["count"]["after"] for c in cards[:3]] == [3, 3, 4] and "card" not in cards[3]
    assert all(c["card"]["count"]["archive"] is None and "rchive" not in c["card"]["count"]["words"] for c in cards[:3])   # per group only
    assert len(groups) == 1 and groups[0]["title"] == "Funding rules.pdf" and groups[0]["members"] == [0, 1]
    assert groups[0]["count"]["after"] == 2 and "after all 2 changes" in groups[0]["count"]["words"] and "archive" in groups[0]["count"]["words"].lower()
    # one criteria card alone carries the archive's count itself, and is its own group when it has a source
    cards, groups, _ = CC.offer(p, {"document": "D.pdf", "changes": [dict(doc["changes"][0])]})
    assert "archive" in cards[0]["card"]["count"]["words"].lower() and groups[0]["count"] is cards[0]["card"]["count"]
    # a refused file offers nothing
    assert CC.offer(p, {"changes": [{"do": "criterion", "id": "nope", "on": True}]})[::2] == (
        [], ["criterion: no line 'nope' in brief/criteria.md (the id stands at the end of each line)"])


def test_a_turn_posts_the_group_before_its_cards(env):
    p = env["p"]
    env["use"]("change")
    doc = {"document": "Funding rules.pdf", "changes": [
        {"do": "run", "steps": "due"},
        {"do": "criterion", "id": "max-room-area", "on": True, "source": {"rule": "2.3", "words": "No room above its maximum area"}},
        {"do": "criterion", "id": "max-elongation", "value": "2.0", "source": {"rule": "3.2", "words": "At most 2.0 times as long as wide"}}]}
    env["mp"].setenv("FAKE_CHANGE", json.dumps(doc))
    before = (p / "brief" / "criteria.md").read_bytes()
    t = turn(p, "Set the criteria to this document.")
    assert t["state"] == "done" and t["refused"] == [], t
    out = next(x for x in CE.records(env["orch"]) if "desk" in x)["out"].splitlines()
    assert out[1].startswith("RECORDED: a card \"Switch on: Maximum room areas\"") and out[1].endswith("nothing is counted for the design.")
    assert out[3].startswith("GROUP \"Funding rules.pdf\": 2 criteria card(s) under one heading with Apply all. No interior is in use yet")
    assert [(c["type"], c["id"]) for c in t["cards"]] == [("change", 1), ("change_group", 2), ("change", 2), ("change", 3)]
    g = t["cards"][1]
    assert (g["title"], g["cards"]) == ("Funding rules.pdf", [2, 3]) and g["count"]["interiors"] == 0 and g["count"]["words"]
    assert "group" not in t["cards"][0] and [c["group"] for c in t["cards"][2:]] == [2, 2]
    c = t["cards"][3]
    assert (c["name"], c["before"], c["after"], c["source"]["rule"], c["source"]["document"]) == (
        "No elongated habitable rooms", "2.5", "2.0", "3.2", "Funding rules.pdf")
    assert c["command"] == {"do": "criterion", "id": "max-elongation", "value": "2.0", "index": 0} and c["count"]["words"]
    assert json.loads(next((p / "orchestrator" / "outbox" / "done").glob("change-*.json")).read_text(encoding="utf-8"))["document"] == "Funding rules.pdf"
    assert (p / "brief" / "criteria.md").read_bytes() == before and CH.load_state(p)["change_seq"] == 3
    # the click on a card of a group goes the way of every change card
    assert ok("change_card", {"folder": str(p), "id": 3, "act": "start"})["started"] is True
    assert ok("change_card", {"folder": str(p), "id": 3, "act": "applied", "words": "The criterion's number is 2.0."})["card"]["state"] == "applied"


# ----------------------------------------------------------------------------------------------- the verb comply --

RULES = {"document": "Funding rules.pdf", "rules": [
    {"rule": "2.1", "source": "Minimum room areas by type", "criterion": "min-room-area"},
    {"rule": "2.3", "source": "No room above its maximum area", "criterion": "max-room-area"},
    {"rule": "3.1", "source": "At most 4 corners per room", "criterion": "max-corners", "value": "4"},
    {"rule": "3.4", "source": "Furniture score of at least 97", "criterion": "furniture-quality-threshold", "value": 97},
    {"rule": "4.2", "source": "A hall is at most 1.5 m wide", "criterion": "max-hall-width"},
    {"rule": "5.1", "source": "Bicycle storage for every apartment", "criterion": None, "why": "no check for bicycle storage"}]}


def test_comply_judges_every_rule_with_the_studios_checks(design, measured):
    p = design["p"]
    text = CP.criteria_text(p)
    rep, probs = CP.report(p, RULES)
    assert probs == [] and rep["format"] == CP.FORMAT and rep["document"] == "Funding rules.pdf" and rep["subdivision"] == "S1"
    assert rep["apartments"] == {"total": 5, "checked": 4, "measured": 4, "ids": ["F1-04", "F1-05", "F1-06", "F1-07"],
                                 "left_out": [{"apartment": "F1-08", "why": "no interior in use"}], "kept": []}
    r = {x["rule"]: x for x in rep["rules"]}
    assert [x["rule"] for x in rep["rules"]] == ["2.1", "2.3", "3.1", "3.4", "4.2", "5.1"]
    # a line in force already, as it stands
    assert (r["2.1"]["checkable"], r["2.1"]["pass"], r["2.1"]["fail"], r["2.1"]["differs"], r["2.1"]["project"]) == (True, 4, 0, False, {"on": True, "value": None})
    # a line that is off in the project is judged as if on; the failing room with the check's number
    m = r["2.3"]
    assert (m["name"], m["pass"], m["fail"], m["differs"], m["project"]["on"]) == ("Maximum room areas", 3, 1, True, False)
    f = m["failing"][0]
    assert (f["apartment"], f["design"], f["floor"]) == ("F1-07", "J1/F1-07/A", 0)
    assert f["words"] == "Open kitchen zone 'e' 11.97 against 10.99 m²"
    assert f["rooms"] == [{"room": "e", "name": "Open kitchen zone", "measured": 11.97, "limit": 10.99, "unit": "m²",
                           "words": "Open kitchen 11.97 m² against at most 10.99 m²"}]
    # the room is named by the plan's own letter, not the checker's (found in the first run of this test)
    assert measured["J1_F1-07"][1]["legend"]["e"] == "Open kitchen" and measured["J1_F1-07"][2]["letters"]["a"] == "e"
    # a line judged at the rule's number, not the project's
    c = r["3.1"]
    want = judged(measured, CP.edited(text, [{"id": "max-corners", "value": "4", "index": 0}]), "max-corners")
    assert (c["limit"], c["project"], c["differs"]) == ("4", {"on": True, "value": "8"}, True)
    assert (c["pass"], c["fail"]) == (sum(want.values()), 4 - sum(want.values())) == (0, 4)
    rooms = c["failing"][0]["rooms"]
    assert {x["room"] for x in rooms} == {"h", "l"} and all((x["measured"], x["limit"], x["unit"]) == (6.0, 4.0, "corners") for x in rooms)
    assert c["failing"][0]["words"] == "Hall 'h' 6 against 4 corners; Living room 'l' 6 against 4 corners"
    # the furniture score: the measured score against the rule's number
    s = r["3.4"]
    assert (s["pass"], s["fail"]) == (3, 1) and s["failing"][0]["apartment"] == "F1-07"
    assert (s["failing"][0]["measured"], s["failing"][0]["limit"], s["failing"][0]["unit"]) == (96.25, 97.0, "points")
    assert s["failing"][0]["words"].startswith("furniture score 96.25 against at least 97")
    # no check is invented: a line no tool reads and a rule without a line are said, never counted
    h, bike = r["4.2"], r["5.1"]
    assert (h["checkable"], h["pass"], h["fail"], h["failing"]) == (False, 0, 0, []) and "no tool checks a hall's width" in h["why"]
    assert (bike["criterion"], bike["checkable"], bike["why"], bike["pass"], bike["fail"]) == (None, False, "no check for bicycle storage", 0, 0)
    assert rep["unmapped"] == 1
    # all checked rules together
    assert rep["all"] == {"rules": 4, "pass": 0, "fail": 4, "unknown": 0, "failing": [
        {"apartment": "F1-04", "rules": ["3.1"]}, {"apartment": "F1-05", "rules": ["3.1"]}, {"apartment": "F1-06", "rules": ["3.1"]},
        {"apartment": "F1-07", "rules": ["2.3", "3.1", "3.4"]}], "not_measured": [], "locked": []}
    # what the agent reads
    txt = CP.text_of(rep).splitlines()
    assert txt[0] == ("Compliance of the design in use (floor plan S1) with \"Funding rules.pdf\": 4 of 5 apartments have an interior in "
                      "use; left out: F1-08 (no interior in use).")
    assert txt[1] == "- rule 2.1 -> min-room-area \"Minimum room areas\", checked (the project has it on): 4 pass, 0 fail."
    assert txt[2].startswith("- rule 2.3 -> max-room-area \"Maximum room areas\", checked (the project has it OFF): 3 pass, 1 fail: F1-07 (Open "
                             "kitchen zone 'e' 11.97 against 10.99 m²)")
    assert txt[3].startswith("- rule 3.1 -> max-corners \"Maximum corners per room\", checked at 4 (the project has it on at 8): 0 pass, 4 fail: ")
    assert "NOT CHECKABLE" in txt[5] and "never call it met" in txt[5]
    assert txt[6] == "- rule 5.1: NO CHECK in the studio (no check for bicycle storage). Not checked; say so, never call it met."
    assert txt[7] == "All 4 checked rules together: 0 of 4 interiors pass every one, 4 fail at least one."
    assert txt[8] == ("Differs from the project's criteria now (what a criterion card could set): max-room-area off -> on; max-corners 8 -> 4; "
                      "furniture-quality-threshold 90 -> 97.")
    assert CP.criteria_text(p) == text                                     # nothing was changed


def test_comply_names_the_interiors_the_last_run_of_apartments_did_not_make_anew(design):
    """After a run under stricter criteria an apartment the run found no complying interior for keeps its earlier one:
    the report names it with the run's own reason (found in the live test: four such apartments still failed)."""
    from stc_studio import fill as FL
    p = design["p"]
    d = FL.fill_dir(p, "S1")
    d.mkdir(parents=True, exist_ok=True)
    log = {"format": FL.FORMAT, "run": "F2", "job": "J3", "apartments": [
        {"apartment": "F1-04", "chosen": None, "reason": "5 interiors of this shape, none complies"},
        {"apartment": "F1-05", "chosen": "abc:id", "reason": None},
        {"apartment": "F1-08", "chosen": None, "reason": "no interior of this shape in the archive"}]}
    (d / "F2.json").write_text(json.dumps(log), encoding="utf-8")
    rep, probs = CP.report(p, RULES)
    assert probs == []
    # F1-04 keeps J1/F1-04/A, older than the run's job J3; F1-05 was placed; F1-06 and F1-07 are not in the log; F1-08 has none
    assert rep["apartments"]["kept"] == [{"apartment": "F1-04", "design": "J1/F1-04/A", "run": "F2", "why": "5 interiors of this shape, none complies"}]
    line = next(x for x in CP.text_of(rep).splitlines() if x.startswith("Not made anew"))
    assert line == ("Not made anew: the last run of Apartments (F2) placed no interior for these, so each keeps its interior from before "
                    "that run: F1-04 (5 interiors of this shape, none complies). Say so.")
    # an interior of the run's own job, or of a later one, is not from before it; a run that placed nothing has no job to compare
    for job in ("J1", None):
        (d / "F2.json").write_text(json.dumps({**log, "job": job}), encoding="utf-8")
        rep, _ = CP.report(p, RULES)
        assert rep["apartments"]["kept"] == [] and "Not made anew" not in CP.text_of(rep)
    # a log that cannot be read says nothing and gives the report all the same
    (d / "F2.json").write_text("{", encoding="utf-8")
    rep, probs = CP.report(p, RULES)
    assert probs == [] and rep["apartments"]["kept"] == [] and rep["all"]["rules"] == 4


def test_comply_without_measurements_counts_nothing_as_met(env, measured):
    p = env["p"]
    b, pl, _f = measured[PLANS[0]]
    env["mp"].setattr(CP, "in_use", lambda p_: {"subdivision": "S1", "building": None, "apartments": [
        {"apartment": "F1-04", "floor": 0, "design": "J1/F1-04/A", "brief": b, "plan": pl, "why": None}]})
    rep, probs = CP.report(p, {"document": "D.pdf", "rules": [RULES["rules"][0]]})
    assert probs == [] and (rep["rules"][0]["pass"], rep["rules"][0]["fail"], rep["rules"][0]["unknown"]) == (0, 0, 1)
    assert rep["all"] == {"rules": 1, "pass": 0, "fail": 0, "unknown": 1, "failing": [], "not_measured": ["F1-04"], "locked": []}
    assert rep["apartments"]["measured"] == 0
    assert "0 pass, 0 fail, 1 not measured" in CP.text_of(rep)


def test_what_comply_refuses(env):
    p = env["p"]

    def probs(rules, document="D.pdf"):
        rep, pr = CP.report(p, {"document": document, "rules": rules})
        assert rep is None and pr, rep
        return " | ".join(pr)
    ok_rule = {"rule": "1", "source": "Minimum room areas", "criterion": "min-room-area"}
    assert "at least one rule" in " ".join(CP.report(p, {"document": "D.pdf", "rules": []})[1]) and CP.report(p, [])[1]
    assert f"at most {CP.MAX_RULES} rules" in " ".join(CP.report(p, {"document": "D.pdf", "rules": [ok_rule] * (CP.MAX_RULES + 1)})[1])
    assert "name the document the rules come from" in probs([ok_rule], document=None)
    assert "rule 1 must be {rule, source, criterion, value}" in probs(["3.2"])
    assert "rule 1: give rule" in probs([{"source": "s", "criterion": "min-room-area"}])
    assert "rule 7: say in a few words what it asks (source)" in probs([{"rule": "7", "criterion": "min-room-area"}])
    assert "at most 200 characters" in probs([dict(ok_rule, source="x" * 260)])
    assert "rule 1: no line 'bicycle-storage' in brief/criteria.md" in probs([dict(ok_rule, criterion="bicycle-storage")])
    assert "a rule without a criterion needs why" in probs([{"rule": "5", "source": "s", "criterion": None}])
    assert "a rule without a criterion has no value" in probs([{"rule": "5", "source": "s", "criterion": None, "why": "w", "value": 3}])
    why = probs([dict(ok_rule, value="12")])
    assert "\"Minimum room areas\" has no number to set (its sizes stand in the table Room types" in why and "leave value out" in why
    assert "number must be 1 to 1, got 2" in probs([{"rule": "3", "source": "s", "criterion": "max-corners", "value": "6", "number": 2}])
    assert "value must hold a number" in probs([{"rule": "3", "source": "s", "criterion": "max-corners", "value": "few"}])
    assert "is named by two rules" in probs([ok_rule, dict(ok_rule, rule="2")])
    # a number the check cannot read is no refusal of the file: that rule is said to be not checkable, the others are judged
    rep, pr = CP.report(p, {"document": "D.pdf", "rules": [ok_rule, {"rule": "2", "source": "s", "criterion": "window-habitable", "value": "1 m"}]})
    assert pr == [] and rep["rules"][0]["checkable"] is True
    assert rep["rules"][1]["checkable"] is False and "whole grid steps of 0.625 m" in rep["rules"][1]["why"]


def test_a_turn_stores_the_compliance_table_and_says_when_it_is_of_an_earlier_state(env):
    p = env["p"]
    env["use"]("comply")
    env["mp"].setenv("FAKE_COMPLY", json.dumps(RULES))
    env["mp"].setenv("FAKE_COMPLY_BAD", json.dumps({"document": "D.pdf", "rules": [{"rule": "1", "source": "s", "criterion": "nope"}]}))
    before = (p / "brief" / "criteria.md").read_bytes()
    t = turn(p, "Does my design comply with this document?")
    assert t["state"] == "done" and t["refused"] == [], t
    desk = [x for x in CE.records(env["orch"]) if "desk" in x]
    assert desk[0]["rc"] == 0 and desk[0]["out"].startswith("Compliance of the design in use (floor plan S1) with \"Funding rules.pdf\": 0 of "), desk[0]
    assert "RECORDED: this table stands under your reply" in desk[0]["out"] and "nothing was changed" in desk[0]["out"]
    assert desk[1]["rc"] == 2 and desk[1]["out"].startswith("REFUSED: rule 1: no line 'nope'"), desk[1]
    cards = [c for c in t["cards"] if c["type"] == "compliance"]
    assert len(cards) == 1 and len(t["cards"]) == 1
    c = cards[0]
    assert (c["id"], c["document"], c["file"], c["format"]) == (1, "Funding rules.pdf", "notes/rules.json", CP.FORMAT)
    assert [x["rule"] for x in c["rules"]] == ["2.1", "2.3", "3.1", "3.4", "4.2", "5.1"] and c["apartments"]["checked"] == 0
    assert c["stamp"] == CP.stamp(p) and (p / "brief" / "criteria.md").read_bytes() == before
    st = CH.load_state(p)
    assert st["comply_seq"] == 1
    # the table is the state it was judged on: nothing is said while that state stands
    assert "compliance table" not in CH.since_text(p, st)
    # a change of the criteria (or of the interiors in use) since: one line names the command that judges again
    (p / "brief" / "criteria.md").write_bytes(CP.edited(CP.criteria_text(p), [{"id": "max-room-area", "on": True}]).encode("utf-8"))
    s = CH.since_text(p, st)
    assert ("The criteria or the interiors in use changed since the compliance table of \"Funding rules.pdf\": `python "
            "../desk-tools/studio.py comply notes/rules.json` judges the design as it is now.") in s
    assert CP.stale_line(p, None) is None and CP.stale_line(p, {"stamp": CP.stamp(p)}) is None
    # a file of a turn that did not end as done posts no table
    last = st["turns"][-1]
    PJ.write_json(DK.outbox_dir(p) / "comply-x.json", RULES)
    last["state"] = "stopped"
    assert CH._ingest(p, st, final=True)
    assert "was stopped before the compliance table was posted" in last["refused"][-1]["problems"][0]
    assert len([c for c in last["cards"] if c["type"] == "compliance"]) == 1


def test_the_table_on_the_plan_the_view_command_and_the_stale_flag(env):
    """Round 4: the view command `analysis` shows the newest compliance table on the plan (checked against the tables of
    the conversation, a `comply` file of the same turn included), the page's Screen line says whether one is shown,
    and the chat's state marks a table made before a change of the criteria as stale."""
    from stc_studio import uicmd as UC
    p = env["p"]
    on = {"do": "analysis", "on": True}

    def check(c, tables=None):
        cmds, probs = UC.check(p, {"commands": [c]}, None, tables)
        assert (len(cmds), len(probs)) in ((1, 0), (0, 1)), (cmds, probs)
        return cmds[0] if cmds else probs[0]
    # no table yet: refused; taking it off needs none
    assert "analysis: there is no compliance table in this conversation yet; judge the design with `comply` first" in check(on)
    assert check({"do": "analysis", "on": False}) == {"do": "analysis", "on": False, "words": "Compliance no longer shown on the plan"}
    assert "analysis: on must be true or false" in check({"do": "analysis", "on": "yes"})
    # the desk tool in the turn that judges: the `comply` file waits in the outbox, the table is not a card yet
    PJ.write_json(DK.outbox_dir(p) / "comply-a.json", RULES)
    assert check(on) == {"do": "analysis", "on": True, "rule": None, "card": None, "document": "Funding rules.pdf",
                         "words": "Showing the compliance with \"Funding rules.pdf\" on the plan"}
    assert check(dict(on, rule="all"))["rule"] is None
    assert check(dict(on, rule="2.1")) == {"do": "analysis", "on": True, "rule": "2.1", "card": None, "document": "Funding rules.pdf",
                                           "words": "Showing rule 2.1 of \"Funding rules.pdf\" on the plan"}
    assert "rule must be \"all\" or a rule that was checked" in check(dict(on, rule="9.9"))
    assert "got '5.1'" in check(dict(on, rule="5.1"))               # a rule without a check has nothing to show
    (DK.outbox_dir(p) / "comply-a.json").unlink()
    # a turn posts the table and the command: the table is taken first, so the command names its card
    env["use"]("reply")
    turn(p, "Does my design comply? Show me where it fails.")
    st = CH.load_state(p)
    last = st["turns"][-1]
    PJ.write_json(DK.outbox_dir(p) / "comply-b.json", RULES)
    PJ.write_json(DK.outbox_dir(p) / "ui-b.json", {"commands": [dict(on, rule="2.1")]})
    assert CH._ingest(p, st, final=True)
    CH._save_state(p, st)
    assert last.get("refused") in (None, []), last.get("refused")
    assert [c["type"] for c in last["cards"]] == ["compliance", "ui"]
    table, ui = last["cards"]
    assert ui["commands"] == [{"do": "analysis", "on": True, "rule": "2.1", "card": table["id"], "document": "Funding rules.pdf",
                               "words": "Showing rule 2.1 of \"Funding rules.pdf\" on the plan"}]
    checked = [r["rule"] for r in table["rules"] if r["checkable"]]
    assert "2.1" in checked and "5.1" not in checked
    assert UC.tables_of(p) == [{"id": table["id"], "document": "Funding rules.pdf", "stale": False, "rules": checked}]
    # the page reads with the table whether it is of the state that stands
    seen = [c for t in CH.state(p)["turns"] for c in t["cards"] if c["type"] == "compliance"]
    assert [c["stale"] for c in seen] == [False] and "stale" not in table
    # the criteria change: the table is stale for the page, and the command refuses to show it
    (p / "brief" / "criteria.md").write_bytes(CP.edited(CP.criteria_text(p), [{"id": "max-room-area", "on": True}]).encode("utf-8"))
    seen = [c for t in CH.state(p)["turns"] for c in t["cards"] if c["type"] == "compliance"]
    assert [c["stale"] for c in seen] == [True]
    assert ("analysis: the compliance table of \"Funding rules.pdf\" was made before the last change of the criteria or the interiors "
            "in use; run `comply` again, then show it") in check(on)
    assert check({"do": "analysis", "on": False})["on"] is False
    # judged again in the same turn as the command: the new table is the one shown
    PJ.write_json(DK.outbox_dir(p) / "comply-c.json", RULES)
    assert check(on)["document"] == "Funding rules.pdf"
    (DK.outbox_dir(p) / "comply-c.json").unlink()
    # a table without a stamp (none was ever stored so) counts as of an earlier state
    assert UC.tables_of(p, [{"type": "compliance", "id": 7, "document": "D", "rules": [], "stamp": "x"}])[0]["stale"] is True
    # what the page says it shows, cleaned and worded for the prompt
    base = {"view": "plan", "floor": 1, "floors": 2}
    s = UC.clean_screen(dict(base, analysis={"on": True, "document": "Funding  rules.pdf", "rule": "2.1", "junk": 1}))
    assert s["analysis"] == {"on": True, "document": "Funding rules.pdf", "rule": "2.1"}
    assert UC.screen_lines(s) == ["Screen: the plan, floor 1 of 2; no measure shown; the plan shows the compliance with \"Funding rules.pdf\" "
                                  "(rule 2.1)."]
    s = UC.clean_screen(dict(base, analysis={"on": True, "document": "D.pdf", "rule": None}))
    assert UC.screen_lines(s)[0].endswith("; the plan shows the compliance with \"D.pdf\" (all rules).")
    s = UC.clean_screen(dict(base, analysis={"on": False, "document": "D.pdf"}))
    assert s["analysis"] == {"on": False} and UC.screen_lines(s)[0].endswith("; no measure shown; no compliance shown on the plan.")
    assert "analysis" not in UC.clean_screen(dict(base, analysis="on")) and "compliance" not in UC.screen_lines(UC.clean_screen(base))[0]
    # the rules name the command, in few words
    rules = CH.RULES.read_text(encoding="utf-8")
    assert '- `analysis`: `{"do": "analysis", "on": true, "rule": "3.2"}`' in rules
    assert "Post it after `comply` when they ask where the design fails, and say that the plan shows it." in rules
    assert "analysis" in UC.COMMANDS and "options, analysis)" in DK.__doc__


def test_the_desk_tool_and_the_rules_name_the_verb():
    assert "studio.py comply <file.json>" in DK.__doc__ and "| comply <file.json>" in DK.WRAPPER
    rules = CH.RULES.read_text(encoding="utf-8")
    assert "## A document with rules" in rules
    assert "python ../desk-tools/studio.py comply notes/<file>.json" in rules
    assert "Never invent a check, never add a criteria line for it, never call such a rule met." in rules
    assert "never edit `criteria.md` yourself: offer one `criterion` card" in rules
    assert "run the same `comply` file again" in rules and 'under "Not made anew" kept their earlier interior' in rules
    assert '{"do": "run", "from": "floor"}' in rules
    for w in ("document", "rule", "source", "criterion", "value", "why", "number", "words"):
        assert f"`{w}`" in rules or f'"{w}"' in rules, w
    section = rules.split("## A document with rules")[1].split("\n## ")[0]
    assert len(section) < 2600, len(section)          # the context's cost: the section stays short
    assert "—" not in rules and "—" not in (CP.__doc__ or "")
