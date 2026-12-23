"""The German version, merge 2: the sentences the studio's server hands to a page carry their code and its values
beside the English, which stays as it was.

Three kinds of test:

- the sentences as they were before the codes (each written out here, letter for letter) are still what the code paths
  give, and each has its code, whose English template gives the sentence again and whose German is there;
- a real edit check and a real fill of the test building, walked: every reason, verdict, warning and progress line
  carries a code, except the kinds named in `NOT_YET` (the list of what is not coded yet: it may only shrink);
- the shape: `X_code` and `X_codes` beside `X`, `error_code` beside `error`.

The project is laid out from option 0 of the T2-core test building's export (read only) in a temporary folder; no agent
is started, the structure engine is the stand-in of the fill's tests."""
from __future__ import annotations

import json
import re
import sys
import types
from pathlib import Path

import pytest

from stc import config
from stc import text as TX
from stc.text import reasons as RS
from stc_studio import comply as CP
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import edits as ED
from stc_studio import fill as F
from stc_studio import generator as GE
from stc_studio import jobs as J
from stc_studio import precheck as PC
from stc_studio import scoring_live as SL
from stc_studio import structure as ST
from stc_studio import texts as T
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
import jobs_project as JP   # noqa: E402
from fill_fixture import ok, wait_fill   # noqa: E402

sys.path.insert(0, str(Path(__file__).parent))
import test_studio_problems as TP   # noqa: E402  (its plans: the dense plan and four that fail in one more way each)

ROOT = config.resolve_home().path
STATUS_LINE = re.compile(r"^[A-Z][\w']*(, [A-Z][\w']*)*: ", re.ASCII)

# What is not coded yet, by kind (a kind is named by `kind_of`). The walks below fail on an uncoded sentence of any
# other kind, and on a kind listed here that no longer turns up: the list can only shrink.
NOT_YET = {
    "problem: room types too many, one with a count",     # "Bedroom, Hall and 2 WC": a count inside a list of names
    "problem: the checker's own words",          # an item or line the card's table does not know: the rule's title and the check's values
    "why: a rule's status line",                 # "R2, R3: fail, pass: ...": never shown on the card
}


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def de(m: dict) -> str:
    return TX.say(m["code"], m["params"], "de")


def coded_as(text, code: str, english: str) -> dict:
    """The message of `text`, held to: the English as it was, its code, the code's English the same again, a German."""
    m = T.message_of(text)
    assert text == english and m["text"] == english, (text, english)
    assert m["code"] == code, (english, m)
    assert TX.say(code, m["params"], "en") == english
    assert code in TX.own("de") and de(m) != english, code
    return m


# --------------------------------------------------------------- the sentences as they were, each with its code --

def test_the_fills_reasons_are_the_sentences_they_were():
    c = {"complying": [], "fitting": 0, "own_shape": {}}
    coded_as(F._reason(c), "fill.reason.none", "no interior of this shape in the archive")
    coded_as(F._reason(dict(c, own_shape={"own_fails": 4})), "fill.reason.own_fails",
             "4 interiors of this shape in the archive, none complies on its own shape under the project's files")
    m = coded_as(F._reason(dict(c, fitting=7)), "fill.reason.none_complies", "7 interiors of this shape, none complies")
    assert de(m) == "7 Grundrisse dieses Zuschnitts, keiner erfüllt die Kriterien"
    coded_as(F._reason(dict(c, fitting=7, not_checked=2)), "fill.reason.none_complies.unchecked",
             "5 of 7 interiors of this shape checked, none complies; 2 could not be checked")
    both = F._reason(dict(c, fitting=7, own_shape={"own_fails": 3}))
    assert both == "7 interiors of this shape, none complies; 3 more do not comply on their own shape and were not tried"
    assert [m["code"] for m in T.messages_of(both)] == ["fill.reason.none_complies", "fill.reason.left"]
    assert "; ".join(m["text"] for m in T.messages_of(both)) == both
    assert F._reason(None) is None and F._reason({"complying": [1], "fitting": 1}) is None
    big = F._reason(dict(c, fitting=1500))       # a count from 1,000 on keeps its code, written as the sentence writes it
    assert big == "1500 interiors of this shape, none complies" and T.message_of(big)["code"] == "fill.reason.none_complies"


def test_the_fills_progress_lines_are_the_sentences_they_were():
    m = coded_as(F.placing_words(41, 18), "fill.msg.place", "placing 41 apartment layouts into 18 apartment outlines")
    assert de(m) == "41 Grundrisse werden in 18 Wohnungsumrisse eingesetzt"
    coded_as(F.placing_words(1, 1), "fill.msg.place", "placing 1 apartment layout into 1 apartment outline")
    coded_as(F.placing_words(41, 18, 3), "fill.msg.place.reused", "placing 41 apartment layouts into 18 apartment outlines; 3 take a layout already listed")
    coded_as(F.placing_words(41, 18, 1), "fill.msg.place.reused", "placing 41 apartment layouts into 18 apartment outlines; 1 takes a layout already listed")
    coded_as(F.placing_words(0, 0), "fill.msg.place.none", "no apartment layout to place")
    coded_as(F.placing_words(0, 0, 3), "fill.msg.place.none.reused", "no new apartment layout to place: 3 apartment outlines take a layout already listed")
    coded_as(F.placing_words(0, 0, 1), "fill.msg.place.none.reused", "no new apartment layout to place: 1 apartment outline takes a layout already listed")
    coded_as(F.measured_words(5, 41), "fill.msg.measured", "5 of 41 apartment layouts measured")
    coded_as(F.measured_words(1, 1), "fill.msg.measured", "1 of 1 apartment layout measured")
    # the engine's line: the worker's own words (named by their pattern), else the words of its stage
    coded_as(F.engine_words({"stage": "fill", "message": "choosing interiors: 3 of 10 apartments"}), "fill.msg.engine.fill.count",
             "choosing interiors: 3 of 10 apartments")
    coded_as(F.engine_words({"stage": "fill", "message": "", "done": 3, "total": 10}), "fill.msg.engine.fill.count", "choosing interiors: 3 of 10 apartments")
    coded_as(F.engine_words({"stage": "reloop", "message": None}), "fill.msg.engine.reloop", "second pass over the apartments")
    coded_as(F.engine_words({"stage": "thin", "done": 120, "total": 310}), "fill.msg.engine.thin.count", "checking which walls can be left out: 120 of 310")
    coded_as(F.engine_words({"stage": "thin"}), "fill.msg.engine.thin", "checking which walls can be left out")
    coded_as(F.engine_words({"stage": "load"}), "fill.msg.engine.load", "starting the engine")
    coded_as(F.engine_words({"stage": "fill"}), "fill.msg.engine.fill", "choosing interiors")
    coded_as(F.engine_words({"stage": None}), "fill.msg.engine.works", "the engine works")
    coded_as(F.engine_words({"message": "loading the structural model"}), "engine.msg.load", "loading the structural model")
    m = coded_as(F.engine_words({"message": "second pass: apartment 3 of 10, round 1 of 2"}), "engine.msg.reloop", "second pass: apartment 3 of 10, round 1 of 2")
    assert de(m) == "zweiter Durchlauf: Wohnung 3 von 10, Runde 1 von 2"
    coded_as(F.engine_words({"message": "scoring the structure of the subdivisions: 2 of 125"}), "engine.msg.outlines",
             "scoring the structure of the subdivisions: 2 of 125")
    other = F.engine_words({"message": "words of a newer worker"})       # words no pattern reads: as they are, without a code
    assert other == "words of a newer worker" and T.message_of(other)["code"] is None


def test_the_fills_warnings_are_the_sentences_they_were():
    late = "the fill reached its budget of 600 s; 2 apartments got their first candidate without the surrogate's choice: f1-7, f2-9"
    req = {"units": [{"unit": "f1-7", "apartment": "F2-01"}, {"unit": "f2-9", "apartment": "F3-02"}]}
    w, _d = F.plain_warnings({"warnings": [late], "timed_out": ["fill", "reloop", "thin"]}, req)
    m = coded_as(w[0], "fill.warn.late.names", "2 apartments got the first fitting interior because the time for choosing ran out: F2-01, F3-02")
    assert m["params"] == {"n": 2, "names": "F2-01, F3-02"}
    coded_as(w[1], "fill.warn.reloop_cut",
             "the second pass over the apartments was cut short because its time ran out; the choices made by then are kept")
    coded_as(w[2], "fill.warn.thin_cut",
             "the check of which walls can be left out was cut short because its time ran out; the walls found by then are shown")
    w, _d = F.plain_warnings({"warnings": [], "timed_out": ["fill"]}, req)
    coded_as(w[0], "fill.warn.late", "0 apartments got the first fitting interior because the time for choosing ran out")
    m = coded_as(T.coded(F.SKIP_WORDS, "fill.warn.structure_skipped"), "fill.warn.structure_skipped",
                 "The structure was skipped: outline too large (the structure model takes at most 59.38 x 19.38 m); each "
                 "apartment got the first of its complying interiors")
    assert "59,38 x 19,38 m" in de(m)


def test_the_structures_skip_is_the_sentence_it_was():
    b = {"contours": [{"points": [{"x": 0, "y": 0}, {"x": 70.123, "y": 30}]}]}
    m = coded_as(PC.raster_refusal(b), "structure.skipped.why",
                 "the building's outline is 70.12 x 30.00 m, larger than the structure model takes (at most 19.375 x 59.375 m): the structure is not checked")
    assert de(m) == ("der Umriss des Gebäudes misst 70,12 x 30,00 m, mehr als das Tragwerksmodell nimmt (höchstens 19,375 x 59,375 m): "
                     "das Tragwerk wird nicht geprüft")
    assert PC.raster_refusal({"contours": [{"points": [{"x": 0, "y": 0}, {"x": 20, "y": 10}]}]}) is None
    assert PC.SKIPPED == "outline too large" and TX.say("structure.skipped", {}, "en") == PC.SKIPPED and TX.say("structure.skipped", {}, "de") == "Umriss zu groß"


def test_the_checks_few_words_and_the_failing_list():
    assert J.check_words(None, None) is None
    coded_as(J.check_words(False, None), "check.words.not_valid", "not valid")
    coded_as(J.check_words(True, True), "check.words.target", "valid, target met")
    m = coded_as(J.check_words(True, False), "check.words.no_target", "valid, target not met")
    assert de(m) == "gültig, Ziel nicht erreicht"
    from stc.floorplan import designfiles as DF
    out = C.failing_list({"min-room-width": 2, "not valid": 5, "zz-unknown": 2, "target not met": 1, "unreadable": 1, "does not comply": 1},
                         C.titles_of(DF.load(JP.MASTER)))
    by = {x["id"]: x for x in out}
    assert [(x["id"], x["title"], x["count"]) for x in out][:2] == [("not valid", "the plan is not valid (a design rule of the brief fails)", 5),
                                                                   ("min-room-width", "Minimum room widths.", 2)]
    assert by["min-room-width"]["title_code"] == {"text": "Minimum room widths.", "code": "problem.line.dot", "params": {"line": "min-room-width"}}
    assert TX.say("problem.line.dot", {"line": "min-room-width"}, "de") == "Mindestbreiten der Räume." or \
        TX.say("problem.line.dot", {"line": "min-room-width"}, "de").endswith(".")
    for k, code, english in (("not valid", "check.fails.not_valid", "the plan is not valid (a design rule of the brief fails)"),
                             ("target not met", "check.fails.target", "the plan misses the target of the brief"),
                             ("unreadable", "check.fails.unreadable", "the checker could not read the plan"),
                             ("does not comply", "check.fails.other", "the plan does not comply for another reason")):
        assert by[k]["title"] == english and by[k]["title_code"]["code"] == code and TX.say(code, {}, "en") == english
    assert by["zz-unknown"]["title_code"] == {"text": "zz-unknown", "code": None, "params": {}}


def test_a_drawing_that_is_not_a_plan_yet():
    brief = JP.t2core()["briefs"]["F1-05"]
    plan = TP.plan_dense(brief)
    g = [r.replace("w", ".").replace("l", "?", 1) for r in plan["grid"]]
    probs = ED.malformed(brief, dict(plan, grid=g, doors=[d for d in plan["doors"] if d["room"] != "w"]))
    codes = {T.message_of(x)["code"] for x in probs}
    assert {"plan.problem.empty_cells", "plan.problem.unknown_chars"} <= codes, probs
    n = sum(r.count(".") for r in g) - sum(r.count(".") for r in plan["grid"])
    empty = next(x for x in probs if T.message_of(x)["code"] == "plan.problem.empty_cells")
    assert empty == f"{n} cell(s) of the apartment belong to no room" and de(T.message_of(empty)) == f"{n} Rasterfelder der Wohnung gehören zu keinem Raum"
    unknown = next(x for x in probs if T.message_of(x)["code"] == "plan.problem.unknown_chars")
    assert unknown == "unknown character(s) ? in the grid (not in the legend)"
    none = ED.malformed(brief, dict(plan, grid=[re.sub(r"[^#.]", ".", r) for r in plan["grid"]], doors=[]))
    assert "the plan has no room" in none and T.message_of(next(x for x in none if x == "the plan has no room"))["code"] == "plan.problem.no_room"
    short = ED.malformed(brief, dict(plan, grid=plan["grid"][:-1]))
    assert len(short) == 1 and re.fullmatch(r"the grid is not the outline's size \(\d+ rows of \d+ cells\)", short[0])
    assert T.message_of(short[0])["code"] == "plan.problem.grid_size"


def test_the_layout_generators_lines():
    live = [types.SimpleNamespace(done=False, new=[1], tries=5), types.SimpleNamespace(done=False, new=[1, 2], tries=5)]
    m = coded_as(GE.progress_words(live), "generator.msg.try", "Layout generator: 2 apartments, try 2 of 5")
    assert de(m) == "Layout Generator: 2 Wohnungen, Versuch 2 von 5"
    coded_as(GE.progress_words(live[:1]), "generator.msg.try", "Layout generator: 1 apartment, try 2 of 5")
    out = GE.step(None, "S1", [], {}, {}, {}, {"sources": ["archive"]})
    coded_as(out["why"], "generator.why.not_a_source", "the layout generator is not among the sources")
    assert out["why_code"]["code"] == "generator.why.not_a_source"


def test_a_refusal_carries_its_code_beside_the_error():
    st, r = SL.result("nope")
    assert st == 400 and r["error"] == "no scoring 'nope' on this server (it may have restarted): send the options again"
    assert r["error_code"] == {"text": r["error"], "code": "floor.error.no_scoring", "params": {"t": "'nope'"}}
    assert T.error(ValueError("plain words")) == {"error": "plain words"}         # no code: the answer as it always was
    e = F.FillError(T.coded("the engine did not choose: failed", "fill.error.engine", why="failed"))
    assert str(e) == "the engine did not choose: failed" and T.error(e)["error_code"]["code"] == "fill.error.engine"
    assert A._error_code(e) == {"error_code": T.error(e)["error_code"]} and A._error_code(ValueError("x")) == {}
    busy = T.coded("the fill F1 of S1 is still running", "fill.busy", run="F1", sid="S1")
    assert T.message_of(busy)["code"] == "fill.busy"
    for code, english in (("fill.error.busy.fill", "a fill cannot start now: the fill F1 of S1 is still running"),
                          ("structure.error.busy.fill", "a structure run cannot start now: the fill F1 of S1 is still running"),
                          ("fill.error.busy.structure", "a fill cannot start now: the structure run T2 of S1 is still running"),
                          ("structure.error.busy.structure", "a structure run cannot start now: the structure run T2 of S1 is still running")):
        assert TX.say(code, {"run": "F1" if code.endswith("fill") else "T2", "sid": "S1"}, "en") == english


# ------------------------------------------------------------------------------------- a real edit check, walked --

def kind_of(where: str, text: str) -> str:
    """The kind of a sentence without a code (the names of `NOT_YET`); "?" for one that should have had a code."""
    if where == "why" and STATUS_LINE.match(text):
        return "why: a rule's status line"
    if where == "problem":
        if text.startswith("More rooms than the apartment type has: ") and re.search(r"\d", text):
            return "problem: room types too many, one with a count"
        return "problem: the checker's own words"
    if where == "issue":
        return kind_of("problem", text)          # the row "check" lists the card's problems as its issues
    return "?"


@pytest.fixture(scope="module")
def checks(tmp_path_factory):
    """{case: the answer of `edit_state`} for the plans of `test_studio_problems` (checked through the routes)."""
    tmp = tmp_path_factory.mktemp("codes")
    p = JP.make_project(tmp / "proj", JP.t2core())
    briefs = JP.t2core()["briefs"]
    cases = [(c, "F1-05", pl) for c, pl in TP.variants(briefs["F1-05"])]
    cases += [("F1-06 holes", "F1-06", TP.plan_holes(briefs["F1-06"])), ("F2-01 rich", "F2-01", TP.plan_rich(briefs["F2-01"]))]
    out = {}
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_WORKER", "inline")
        W.clear()
        try:
            for k, (case, apt, plan) in enumerate(cases):
                body = {"folder": str(p), "subdivision": "S1", "apartment": apt}
                TP.ok("edit_check", dict(body, plan=plan, ops=[], seq=k + 1))
                s = TP.ok("edit_state", body)
                assert s["state"] == "done" and s["plan_problems"] == [] and s["plan_problems_codes"] == [], (case, s)
                out[case] = s
            yield out
        finally:
            W.wait(timeout=30)
            W.clear()


def test_every_reason_of_a_real_check_carries_a_code(checks):
    seen, coded, uncoded = {}, 0, 0

    def take(where, m):
        nonlocal coded, uncoded
        assert set(m) >= {"text", "code", "params"}, m
        if m["code"] is None:
            k = kind_of(where, m["text"])
            assert k in NOT_YET, (where, m["text"])
            seen.setdefault(k, []).append(m["text"])
            uncoded += 1
        else:
            assert RS.same_words(TX.say(m["code"], m["params"], "en"), m["text"]), m      # (a problem's number: but for a trailing .0)
            assert m["code"] in TX.own("de")
            coded += 1
    for case, s in checks.items():
        c = s["check"]
        assert c["words_code"]["text"] == c["words"] and c["words_code"]["code"].startswith("check.words."), case
        assert c["verdict_code"]["code"].startswith("verdict."), case
        assert len(c["failed"]) > 0 and len(c["judge_codes"]) == len(c["judge"])
        for f in c["failed"]:
            assert f["title_code"]["text"] == f["title"] and f["title_code"]["code"] in ("problem.line", "problem.line.dot"), (case, f)
            if f.get("why"):
                assert f["why_code"]["text"] == f["why"]
                take("why", f["why_code"])
        for t, m in zip(c["judge"], c["judge_codes"]):
            assert m["text"] == t and m["code"] in ("problem.line", "problem.line.dot"), (case, t)
        # the card's problem lines: the same lines the studio's own table words, each with its code
        from stc_studio import problem_words as PW
        lines = PW.problem_lines(c, PW.shown_names(TP_PLANS[case]) if case in TP_PLANS else (lambda ch: None))
        assert c["problems"] and [x["text"] for x in c["problems"]] == [x["text"] for x in lines], case
        for pr in c["problems"]:
            take("problem", {"text": pr["text"], "code": pr["code"], "params": pr["params"]})
        # the issues of the draft's performance rows
        assert s["overlay"] and s["overlay"]["lines"], case
        for lid, row in s["overlay"]["lines"].items():
            for x in row.get("issues") or []:
                assert x["words_code"]["text"] == x["words"], (case, lid)
                take("issue", x["words_code"])
    print(f"\nreal edit checks: {coded} sentences with a code, {uncoded} without: " + "; ".join(f"{k} {len(v)}" for k, v in sorted(seen.items())))
    for k, v in sorted(seen.items()):
        print("  ", k, "|", sorted(set(v))[:4])
    assert coded > 40, (coded, uncoded)
    assert set(seen) == NOT_YET, (sorted(NOT_YET - set(seen)), "no longer turn up: take them off the list")


TP_PLANS: dict = {}


@pytest.fixture(scope="module", autouse=True)
def _plans():
    briefs = JP.t2core()["briefs"]
    TP_PLANS.update({c: pl for c, pl in TP.variants(briefs["F1-05"])})
    TP_PLANS["F1-06 holes"] = TP.plan_holes(briefs["F1-06"])
    TP_PLANS["F2-01 rich"] = TP.plan_rich(briefs["F2-01"])


# -------------------------------------------------------------------------------------------- a real fill, walked --

def test_every_line_of_a_real_fill_carries_a_code(tmp_path, monkeypatch):
    env = FX.setup(tmp_path, monkeypatch)
    p = env["p"]
    seen: list = []
    real = F._set

    def spy(p_, sid, r, **kw):
        real(p_, sid, r, **kw)
        seen.append({k: r.get(k) for k in ("state", "message", "message_codes", "error", "error_code")})
    monkeypatch.setattr(F, "_set", spy)
    assert ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty"}) == {"run": "F1"}
    s = wait_fill(p)
    assert s["state"] == "done" and s["error"] is None and s["error_code"] is None, s
    # the step's line, every time it was set: the messages beside it say the same words, each with a code
    lines = {x["message"]: x["message_codes"] for x in seen if x["message"]}
    assert len(lines) >= 6, lines
    for text, ms in lines.items():
        assert "; ".join(m["text"] for m in ms) == text
        for m in ms:
            assert m["code"] is not None and TX.say(m["code"], m["params"], "en") == m["text"] and m["code"] in TX.own("de"), (text, m)
    assert {m["code"] for ms in lines.values() for m in ms} >= {"fill.msg.collecting", "fill.msg.own_shape", "fill.msg.finding", "fill.msg.checking",
                                                             "fill.msg.choosing", "fill.msg.placing", "fill.msg.place", "fill.msg.done"}
    assert s["message_codes"][0]["code"] == "fill.msg.done" and s["message"].startswith(s["message_codes"][0]["text"])
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    assert len(log["warnings_codes"]) == len(log["warnings"]) and [m["text"] for m in log["warnings_codes"]] == log["warnings"]
    empty = [a for a in log["apartments"] if a["reason"]]
    assert empty and all(a["reason_codes"] == [] for a in log["apartments"] if not a["reason"])
    for a in empty:
        assert "; ".join(m["text"] for m in a["reason_codes"]) == a["reason"], a
        for m in a["reason_codes"]:
            assert m["code"] is not None and m["code"].startswith(("fill.reason.", "generator.why.")) and TX.say(m["code"], m["params"], "en") == m["text"], a
        # the same reason in a compliance table, where only its words are left
        got = CP.left_codes(f"no interior in use: {a['reason']}")["reason_codes"]
        assert "; ".join(m["text"] for m in got) == a["reason"] and all(m["code"] for m in got), a["reason"]
    assert any("the layout generator does not answer" in a["reason"] for a in empty)
    for words in ("the layout generator cannot generate now (model loading); the run went on without it", "the layout generator gave no layout with the right rooms in 15 tries"):
        got = CP.left_codes(f"no interior in use: no interior of this shape in the archive; {words}")["reason_codes"]
        assert [m["code"] for m in got][0] == "fill.reason.none" and got[1]["text"] == words and got[1]["code"].startswith("generator.why."), got
    for x in log["failing"] + [y for a in log["apartments"] for y in a["failing"]]:
        assert x["title_code"]["text"] == x["title"] and x["title_code"]["code"] is not None, x
    # the state read again from its file (another process, a restart) says the same
    with F._LOCK:
        F._RUNS.clear()
    again = ok("fill_state", {"folder": str(p), "subdivision": "S1"})
    assert again["message"] == s["message"] and again["message_codes"] == s["message_codes"]
    # a second start while a structure run is on is refused in words with their code
    st, r = FX.call("fill_start", {"folder": str(p), "subdivision": "S9"})
    assert st == 400 and "error" in r
    # the job's plans say their check in a few words, with its code
    view = J.job_view(p, log["job"])
    assert view["activity_code"] is None or view["activity_code"]["text"] == view["activity"]
    print(f"\nreal fill: {len(lines)} progress lines, {len(empty)} reasons, {len(log['warnings'])} warnings, all with a code")


def test_the_structure_state_of_a_building_too_large(tmp_path, monkeypatch):
    monkeypatch.setattr(PC, "skip_of", lambda d: T.beside({"skipped": T.coded(PC.SKIPPED, "structure.skipped"),
                                                          "why": PC.raster_refusal({"contours": [{"points": [{"x": 0, "y": 0}, {"x": 70, "y": 30}]}]})},
                                                         "skipped", "why"))
    env = FX.setup(tmp_path, monkeypatch)
    s = ST.state(env["p"], "S1")
    assert s["state"] == "skipped" and s["message"] == "outline too large" and s["skipped"] == "outline too large"
    assert s["message_code"] == s["skipped_code"] == {"text": "outline too large", "code": "structure.skipped", "params": {}}
    assert s["why_code"]["code"] == "structure.skipped.why" and s["why_code"]["text"] == s["why"]
    assert json.loads(json.dumps(s))["why"] == s["why"]
