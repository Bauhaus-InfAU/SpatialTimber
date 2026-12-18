"""Sentences named by their pattern (`stc_studio.words`, the German version, merge 3).

- every table reads the sentences its sources really write: the activity lines of `activity.describe_tool`, the
  runner's reasons of a failed step, the fill's concepts (`fill._layout_of`), the busy refusals made of a fill's or a
  structure run's own words;
- every code of the tables stands in the studio's source by its longest fixed words, so a wording that changes fails
  here and not silently on a page;
- every code round-trips (its English filled with sample values is read back to the same code) and has German;
- a sentence nobody wrote for a table stays without a code, and a refusal's `error_code` reaches a route's answer.
"""
from __future__ import annotations

import re
from pathlib import Path

import pytest

import stc.text as TX
from stc_studio import activity as AC
from stc_studio import fill as F
from stc_studio import runner as RN
from stc_studio import texts as T
from stc_studio import words as W

SRC = Path(W.__file__).resolve().parent
PREFIXES = ("refuse.", "job.activity.", "job.error.", "job.title.", "job.asked.", "job.summary.", "plan.concept.")
# codes whose words are put together from two sentences (a refusal around a run's own "still running" words, a summary
# around the structure's "outline too large"): held by `test_the_busy_refusals...` and the summaries below
COMPOSED = (".busy.fill", ".busy.structure", "job.summary.fill.first", "job.summary.fill.none.skipped")
# activity lines the job view writes itself with their code (merge 2): no pattern needed, the source check holds them
SAMPLE = {"n": 3, "k": 2, "min": 30, "code": 1, "seed": 7, "state": "working"}


def _codes():
    return [c for c in TX.own("en") if c.startswith(PREFIXES)]


def _source() -> str:
    text = "\n".join(f.read_text(encoding="utf-8") for f in sorted(SRC.rglob("*.py")) if f.name != "words.py")
    text = re.sub(r'["\']\s*\n\s*\+?\s*f?["\']', "", text)          # a sentence written over two lines of code
    return text.replace('\\"', '"')


def _chunks(template: str) -> list[str]:
    return [x for x in W._SLOT.split(template) if x]


def test_every_code_stands_in_the_source_by_its_words():
    src = _source()
    en = TX.own("en")
    missing = []
    for c in _codes():
        if c.endswith(COMPOSED) or c in COMPOSED:
            continue
        if c.startswith("plan.concept.") and c not in ("plan.concept.edited", "plan.concept.carried", "plan.concept.breaks"):
            continue          # put together from parts: held by `test_the_fills_concepts_are_read`
        fixed = W._SLOT.sub("\x00", en[c]).split("\x00")
        longest = max(fixed, key=len).strip()
        assert len(longest) >= 5, (c, en[c])
        # (a sentence whose first word is chosen in the code, "has" or "have", stands by the words after it)
        if longest not in src and longest.rstrip(".").split(" ", 1)[-1] not in src:
            missing.append((c, longest))
    assert missing == [], missing


def test_every_code_round_trips_and_has_german():
    en, de = TX.own("en"), TX.own("de")
    table = W.table_of(*PREFIXES)
    for c in _codes():
        assert c in de, c
        params = {m.group(1) or m.group(0)[1:].split("|")[0]: None for m in W._SLOT.finditer(en[c])}
        params = {k: SAMPLE.get(k, f"X{i}") for i, k in enumerate(params)}
        text = TX.say(c, params, "en")
        got = TX.matched(text, table)
        assert isinstance(got, TX.Coded), (c, text)
        assert TX.say(got.code, got.params, "en") == text, (c, got.code)
        # the same words may belong to a more specific code, never to a looser one
        assert got.code == c or len(W._SLOT.sub("", en[got.code])) >= len(W._SLOT.sub("", en[c])), (c, got.code)
        assert TX.say(c, params, "de")


def test_the_activity_lines_are_read():
    uses = [("Bash", {"command": "python tools/check.py F1-02"}), ("Bash", {"command": "python tools/measure.py F1-02"}),
            ("Bash", {"command": "python tools/similar.py F1-02"}), ("Bash", {"command": "python tools/board.py F1-02"}),
            ("Bash", {"command": "python tools/picture.py F1-02"}), ("Bash", {"command": "python tools/other.py"}),
            ("Bash", {"command": "ls"}), ("Write", {"file_path": "result/plans/F1-02/A.layout.json"}),
            ("Write", {"file_path": "result/report.json"}), ("Write", {"file_path": "result/review.json"}),
            ("Write", {"file_path": "result/options.json"}), ("Write", {"file_path": "result/question.json"}),
            ("Edit", {"file_path": "brief/criteria.md"}), ("Write", {"file_path": "notes.md"}), ("Write", {}),
            ("Read", {"file_path": "a/b.json"}), ("Read", {}), ("Glob", {}), ("WebSearch", {"query": "timber housing"}),
            ("WebSearch", {}), ("WebFetch", {"url": "https://example.org/x"}), ("WebFetch", {}), ("TodoWrite", {}), ("Task", {})]
    seen = set()
    for name, inp in uses:
        line = AC.describe_tool(name, inp)
        got = W.activity(line)
        assert isinstance(got, TX.Coded) and str(got) == line, (name, inp, line)
        seen.add(got.code)
    assert len(seen) == len(uses), sorted(seen)          # each use its own line
    assert TX.say("job.activity.write.plan", {"apt": "F1-02"}, "de") == "der Grundriss von F1-02 wird geschrieben"
    for line in ("the plan is repaired once", "the check is tried on the archive", "waiting for your answer", "reviewing the plans"):
        assert isinstance(W.activity(line), TX.Coded), line
    assert W.activity(None) is None and not isinstance(W.activity("thinking about the stair"), TX.Coded)


def test_the_runners_reasons_are_read():
    job = {"limits": {"agent_min": 30}}
    cases = [({"timed_out": True}, "job.error.time"), ({"stop": True, "error": "limit reached"}, "job.error.limit"),
             ({"error": "boom"}, "job.error.failed"), ({"exit": 3}, "job.error.exit")]
    for step, code in cases:
        words = RN.failure(step, job)
        got = W.job_error(words)
        assert isinstance(got, TX.Coded) and got.code == code and str(got) == words, (step, words)
    assert TX.say("job.error.time", {"min": 30}, "de") == "der Agent hat sein Zeitlimit erreicht (30 min)"
    for words in ("stopped during the review", "stopped while measuring", "stopped while it waited for your answer",
                  "stopped before it started", "stopped before it went on", "stopped while the agent worked", "runner error: x"):
        assert isinstance(W.job_error(words), TX.Coded), words


def _plan(src, sym="id"):
    return {"plan": {"grid": []}, "source": dict(src, sym=sym) if src.get("kind") in ("archive", "design") else src}


def test_the_fills_concepts_are_read():
    brief = {"id": "F1-02"}
    cands = [{"plan": {}, "source": {"kind": "archive", "sym": "id"}}, {"plan": {}, "source": {"kind": "archive", "sym": "mx"}},
             {"plan": {}, "source": {"kind": "design", "design": "J3/F1-02/A", "sym": "id"}},
             {"plan": {}, "source": {"kind": "design", "design": "J3/F1-02/A", "sym": "mx"}},
             {"plan": {}, "source": {"kind": "stretched", "drawing": "abc123def4567890", "mirror": "id"}},
             {"plan": {}, "source": {"kind": "stretched", "drawing": "abc123def4567890", "mirror": "mx"}},
             {"plan": {}, "source": {"kind": F.GE.SOURCE, "seed": 7, "repair_mode": "none", "complies": True}},
             {"plan": {}, "source": {"kind": F.GE.SOURCE, "seed": 7, "repair_mode": "strict", "complies": True}},
             {"plan": {}, "source": {"kind": F.GE.SOURCE, "seed": 7, "repair_mode": "bold", "complies": False, "broken": []}}]
    seen = set()
    for cand in cands:
        for letter in (F.LETTER, F.MORE_LETTERS[0]):
            words = F._layout_of(cand, brief, "J9", letter, "f2")["concept"]
            parts = W.codes_of(W.concept(words))
            assert parts and all(p["code"] for p in parts), (words, parts)
            assert " ".join(p["text"] for p in parts) == words
            seen.update(p["code"] for p in parts)
    assert seen == {c for c in TX.own("en") if c.startswith("plan.concept.")} - {"plan.concept.edited", "plan.concept.carried"}
    # a stretched interior with a local edit, and an agent's own concept: the words stay, the part has no code
    lo = {"plan": {}, "source": {"kind": "stretched", "drawing": "abc123def4567890", "mirror": "id",
                                 "local": {"kind": "add", "cells": 12, "room_type": "Living room"}}}
    words = F._layout_of(lo, brief, "J9", F.LETTER, "f2")["concept"]
    assert "extended by 12 cells" in words and not isinstance(W.concept(words), TX.Coded)
    parts = W.codes_of(W.concept("A compact plan with the bath at the core. Edited by the architect."))
    assert [p["code"] for p in parts] == [None, "plan.concept.edited"]
    assert W.codes_of(None) is None and W.codes_of(W.concept("")) is None


def test_a_fill_jobs_words_are_read():
    took1 = "1 apartment took a design already listed for it, the same interior as the one chosen, and got no new plan."
    skipped = "outline too large"
    assert skipped == TX.say("structure.skipped", {}, "en")
    cases = [
        (f"The fill f2 placed 12 interiors, each the first of its complying ones; the structure was skipped: {skipped}.", ["job.summary.fill.first"]),
        ("The fill f2 placed 12 interiors chosen by the structure engine among the complying ones. Beside each, up to 2 more of its "
         "complying interiors are offered as options. " + took1, ["job.summary.fill.chosen", "job.summary.fill.more", "job.summary.fill.took"]),
        ("The fill f2 wrote no new plan for an interior it chose: 2 apartments took a design already listed for them, the same interior as "
         "the one chosen, and got no new plan. Up to 2 more of their complying interiors are offered as options.",
         ["job.summary.fill.none", "job.summary.fill.more_their"]),
        ("The fill f2 wrote no new plan for an interior it chose: 2 apartments took a design already listed for them, the same interior as "
         f"the one chosen, and got no new plan (the structure was skipped: {skipped}). Up to 2 more of their complying interiors are offered as options.",
         ["job.summary.fill.none.skipped", "job.summary.fill.more_their"]),
    ]
    for words, codes in cases:
        parts = W.codes_of(W.summary(words))
        assert [p["code"] for p in parts] == codes, (words, parts)
        assert " ".join(p["text"] for p in parts) == words
    assert F.OFFERED - 1 == 2
    t = W.title("Fill the apartments (f2)")
    assert t.code == "job.title.fill" and TX.say(t.code, t.params, "de") == "Wohnungen berechnen (f2)"
    assert W.asked("Fill the apartments.").code == "job.asked.fill"
    assert not isinstance(W.title("A brighter living room for F1-02"), TX.Coded)        # an agent's title stays its words


def test_the_busy_refusals_carry_the_runs_words():
    fill = TX.say("fill.busy", {"run": "f2", "sid": "S1"}, "en")
    run = TX.say("structure.busy", {"run": "R2", "sid": "S1"}, "en")
    for head, code in (("cannot take interiors out now: ", "refuse.take_out.busy"), ("cannot change locks now: ", "refuse.locks.busy")):
        assert W.refusal(head + fill).code == code + ".fill" and W.refusal(head + run).code == code + ".structure"
        assert W.refusal(head + "a job works on it").code == code + ".other"
    assert W.refusal(f"cannot go back now: {fill}; wait until it has ended").code == "refuse.back.busy.fill"
    assert W.refusal(f"cannot go back now: {run}; wait until it has ended").code == "refuse.back.busy.structure"
    assert W.refusal(fill).code == "fill.busy" and W.refusal(run).code == "structure.busy"


def test_a_refusal_gets_its_code_on_the_way_out():
    e = ValueError("the project has no subdivision yet")
    out = T.error(e)
    assert out["error"] == "the project has no subdivision yet" and out["error_code"]["code"] == "refuse.no_subdivision"
    from stc_studio import app as A
    assert A._error_code(e)["error_code"] == out["error_code"]
    assert A._error_code(ValueError("give the subdivision")) == {} and "error_code" not in T.error(ValueError("give the subdivision"))
    assert A._error_code(KeyError("the project has no subdivision yet")) == {}       # (a KeyError's words are quoted on the way out)
    m = T.error(ValueError("J7 is working; only a proposal can be dismissed"))["error_code"]
    assert m["code"] == "refuse.job.dismiss" and TX.say(m["code"], m["params"], "de", TX.names("de")) == "J7 ist in Arbeit; nur ein Vorschlag lässt sich verwerfen"
    m = T.error(ValueError("F1-01, F1-02 have no interior in use to take out"))["error_code"]
    assert m["code"] == "refuse.take_out.none.many" and m["params"] == {"apts": "F1-01, F1-02"}
