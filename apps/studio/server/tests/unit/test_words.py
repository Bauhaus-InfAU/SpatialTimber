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
PREFIXES = ("refuse.", "job.activity.", "job.error.", "job.title.", "job.asked.", "job.summary.", "plan.concept.", "plan.problem.", "variant.name.", "variant.by.",
            "job.note.")
# codes whose words are put together from two sentences (a refusal around a run's own "still running" words, a summary
# around the structure's "outline too large"): held by `test_the_busy_refusals...` and the summaries below
COMPOSED = (".busy.fill", ".busy.structure", "job.summary.fill.first", "job.summary.fill.none.skipped",
            "job.summary.carried.wall", "job.summary.carried.walls", "job.summary.carried.outline",
            # an edit's summary: the head's mark and a door's verb are put on in the code (held by
            # `test_an_edits_summary_is_read_part_by_part` and tests/integration/test_studio_edits.py)
            "job.summary.edit.one_room.end", "job.summary.edit.door.moved.one", "job.summary.edit.door.added.one",
            "job.summary.edit.door.removed.one",
            # a run's notes whose first words are a name handed in (`runner._read_json`) or whose reason is put in
            # (`runner._script_number`): held by `test_the_runners_notes_are_read`
            "job.note.json.options", "job.note.json.report", "job.note.json.review", "job.note.script.not_found", "job.note.script.exit",
            # the tools' words with the changed files after them (`walls_proposals.TOOLS_WORDS`): `test_a_walls_refusal_carries_its_code`
            "refuse.walls.tools_changed.since")
# activity lines the job view writes itself with their code (merge 2): no pattern needed, the source check holds them
SAMPLE = {"n": 3, "k": 2, "min": 30, "code": 1, "seed": 7, "state": "working", "end": ","}


def _codes():
    return [c for c in TX.own("en") if c.startswith(PREFIXES)]


def _source() -> str:
    import stc.plan2 as P2
    text = "\n".join(f.read_text(encoding="utf-8") for f in sorted(SRC.rglob("*.py")) if f.name != "words.py")
    text += "\n" + Path(P2.__file__).read_text(encoding="utf-8")          # the plan problems are stc's words
    text = re.sub(r'["\']\s*\n\s*\+?\s*f?["\']', "", text)          # a sentence written over two lines of code
    return text.replace('\\"', '"')


def _chunks(template: str) -> list[str]:
    return [x for x in W._SLOT.split(template) if x]


def test_every_code_stands_in_the_source_by_its_words():
    src = _source()
    en = TX.own("en")
    missing = []
    for c in _codes():
        if c.endswith(COMPOSED) or c in COMPOSED or c == "variant.name.count":      # ("3 of 14": two numbers and "of")
            continue
        if c.startswith("variant.by."):
            continue          # held by `variants.by_words` itself (`test_the_tree_of_variants_names_are_read`)
        if c.startswith("plan.concept.") and c not in ("plan.concept.edited", "plan.concept.carried"):
            continue          # put together from parts: held by `test_the_fills_concepts_are_read`
        fixed = W._SLOT.sub("\x00", en[c]).split("\x00")
        longest = max(fixed, key=len).strip()
        assert len(longest) >= 4, (c, en[c])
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
             {"plan": {}, "source": {"kind": F.GE.SOURCE, "seed": 7, "repair_mode": "bold", "complies": False, "broken": []}},
             {"plan": {}, "source": {"kind": "archive", "sym": "id"}, "fallback": True}]      # 2026-12-20: the nearest one, not complying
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


def test_plan_problems_and_edit_jobs_are_read():
    p = W.plan_problem("open 2 names the rooms 'a' and 'b', but its side lies between 'a' and 'c'")
    assert p.code == "plan.problem.open_other" and p.params == {"k": 2, "r0": "'a'", "r1": "'b'", "la": "'a'", "lb": "'c'"}
    assert TX.say(p.code, p.params, "de") == "Raumgrenze 2 nennt die Räume 'a' und 'b', liegt aber zwischen 'a' und 'c'"
    assert W.plan_problem("door 3 lies outside the apartment").code == "plan.problem.door_outside"
    assert W.plan_problem("free wall 1 is not on a cell side ([1.25, 2.5])").params == {"k": 1, "at": "[1.25, 2.5]"}
    assert not isinstance(W.plan_problem("the side at [1.25, 2.5] is listed twice: door 1 and open 2"), TX.Coded)     # not yet
    assert W.title("The architect's edit of F1-02").code == "job.title.edit"
    assert W.title("The architect's edit of F1-02, carried to S3").code == "job.title.carried"
    s = W.summary("Carried from J7-A when the walls to F1-01 and F1-03 moved (S3 from S2).")
    assert s.code == "job.summary.carried.walls" and s.params["walls"] == "F1-01 and F1-03"
    assert W.summary("Carried from J7-A when its outline changed (S3 from S2).").code == "job.summary.carried.outline"
    # with the architect's notes after it, the sentence is longer than its pattern: no code, the words stay
    assert not isinstance(W.summary("Carried from J7-A when its outline changed (S3 from S2); the room line moved."), TX.Coded)


def test_the_performance_panels_words_carry_codes():
    from stc_studio import perfunits as PU
    en = TX.own("en")
    for line in list(PU.SPEC) + ["a-line-of-its-own"]:
        spec = PU.spec_of(line, "m²")
        for field, m in spec["codes"].items():
            words = spec["finding"]["words"] if field == "finding" else spec[field]
            assert m["text"] == words
            if words in ("m²", "m/m²"):
                assert m["code"] is None          # a unit reads the same in both languages
            else:
                assert m["code"] and en[m["code"]] == words and TX.say(m["code"], {}, "de"), (line, field, words)
    assert PU.spec_of("zoning-paths")["codes"]["units"]["code"] == "perf.spec.units.sleeping"
    assert T.why_of(T.coded("no values yet", "perf.why.no_values"))["why_code"]["code"] == "perf.why.no_values"


def test_the_tree_of_variants_names_are_read():
    from stc_studio import variants as V
    bys = [{"kind": "fill"}, {"kind": "fill", "ref": "F3"}, {"kind": "fill", "run": True}, {"kind": "fill", "ref": "F3", "run": True},
           {"kind": "carried"}, {"kind": "carried", "from": "I2"}, {"kind": "found"}, {"kind": "take_out"},
           {"kind": "accept", "job_kind": "edit"}, {"kind": "accept", "job_kind": "edit", "jobs": ["J4"]},
           {"kind": "accept", "fill": "F3"}, {"kind": "accept"}, {"kind": "accept", "jobs": ["J4", "J5"]}]
    seen = set()
    for by in bys:
        words = V.by_words(by)
        got = W.variant_by(words)
        assert isinstance(got, TX.Coded) and str(got) == words, (by, words)
        seen.add(got.code)
    assert seen == {c for c in TX.own("en") if c.startswith("variant.by.")}
    assert TX.say("variant.by.picked", {"ref": "F3"}, "de") == "aus dem Durchlauf (F3) gewählt"
    for name, code in (("As drawn", "variant.name.as_drawn"), ("Changed from B1", "variant.name.changed"), ("Fill, 12 of 14", "variant.name.fill"),
                       ("Fill, 12 of 14, 2 locked kept", "variant.name.fill.kept"), ("Taken out: F1-01, F1-02", "variant.name.taken_out"),
                       ("Taken out: 6 apartments", "variant.name.taken_out.n"), ("Carried from I2, 3 of 14", "variant.name.carried"),
                       ("Locked carried from I2, 3 of 14", "variant.name.carried.locked"), ("In use, 3 of 14", "variant.name.in_use"),
                       ("3 designs from J4, J5", "variant.name.designs"), ("F1-02 from J4", "variant.name.one"), ("3 of 14", "variant.name.count"),
                       ("Structure, highest 87 %", "variant.name.structure.peak"), ("Moved walls of F1-01, F1-02", "variant.name.walls.moved.of"),
                       ("Proposed walls", "variant.name.walls.proposed")):
        got = W.variant_name(name)
        assert isinstance(got, TX.Coded) and got.code == code, (name, getattr(got, "code", None))
    assert not isinstance(W.variant_name("F1-02: a brighter living room"), TX.Coded)          # an agent's title stays its words


def test_an_edits_summary_is_read_part_by_part():
    """The summary of an edit by hand (`edits.summary_of`; its sentences are held letter for letter by
    tests/integration/test_studio_edits.py): every part with its code, the parts joined with a blank the sentence."""
    de = lambda words: " ".join(TX.say_or(m["text"], m["code"], m["params"], "de") for m in W.codes_of(W.summary(words)))   # noqa: E731
    cases = [("From J7-A: a door added; 1 step.", ["from", "door.added.one", "steps"], "Ausgehend von J7-A: eine Tür hinzugefügt; 1 Schritt."),
             ("From J7-A: a door moved; 2 steps.", ["from", "door.moved.one", "steps"], "Ausgehend von J7-A: eine Tür versetzt; 2 Schritte."),
             ("From J7-A: the entrance moved; 1 step.", ["from", "entrance", "steps"], "Ausgehend von J7-A: Eingang versetzt; 1 Schritt."),
             ("From J7-A: bedroom smaller, a new kitchen; 1 step.", ["from", "smaller", "new", "steps"],
              "Ausgehend von J7-A: Schlafzimmer kleiner, Küche neu; 1 Schritt."),
             ("From one room: bedroom made a children; 1 step.", ["one_room", "type", "steps"],
              "Ausgehend von einem Raum: Schlafzimmer wird Kinderzimmer; 1 Schritt."),
             ("From J7-A: nothing changed; 0 steps.", ["from", "nothing", "steps"], "Ausgehend von J7-A: nichts geändert; 0 Schritte."),
             ("From one room; 3 steps.", ["one_room.end", "steps"], "Ausgehend von einem Raum; 3 Schritte."),
             ("From J1-A: the swing of a door changed, the swing of the entrance changed; 3 steps.", ["from", "swing.one", "swing.entrance", "steps"],
              "Ausgehend von J1-A: Aufschlag einer Tür geändert, Aufschlag der Eingangstür geändert; 3 Schritte."),
             ("From J1-A: bedroom 2 larger, living room taken out, 2 doors removed, the wall between the open kitchen and the living room opened, "
              "the opening between the corridor and the living room wider, a free-standing wall in the living room, furniture placed in the kitchen, "
              "the corridor and the bedroom 2, the program's furniture again in the wc; 12 steps.",
              ["from", "larger", "taken_out", "door.removed", "wall.opened", "opening.wider", "free.new", "furniture.placed", "furniture.back", "steps"],
              "Ausgehend von J1-A: Schlafzimmer 2 größer, Wohnzimmer entfallen, 2 Türen entfernt, Wand geöffnet: offene Küche / Wohnzimmer, "
              "Öffnung Flur/Wohnzimmer breiter, neue frei stehende Wand (Wohnzimmer), Möbel platziert (Küche, Flur und Schlafzimmer 2), "
              "Möblierung wieder automatisch (WC); 12 Schritte.")]
    for words, codes, german in cases:
        parts = W.codes_of(W.summary(words))
        assert [p["code"] for p in parts] == ["job.summary.edit." + c for c in codes], (words, parts)
        assert " ".join(p["text"] for p in parts) == words
        assert all(TX.say(p["code"], p["params"], "en") == p["text"] for p in parts), words
        assert de(words) == german
    rooms = next(p for p in W.codes_of(W.summary(cases[-1][0])) if p["code"].endswith("furniture.placed"))
    assert rooms["params"] == {"rooms": ["kitchen", "corridor", "bedroom 2"], "end": ","}
    # a room without a name here: its part stays as it is, and a list that holds one stays whole
    parts = W.codes_of(W.summary("From J1-A: x larger, furniture placed in the kitchen, the q and the bedroom, a door moved; 2 steps."))
    assert [p["code"] for p in parts] == ["job.summary.edit.from", "job.summary.edit.larger", None, "job.summary.edit.door.moved.one", "job.summary.edit.steps"]
    assert parts[1]["params"]["room"] == "x" and parts[2]["text"] == "furniture placed in the kitchen, the q and the bedroom,"
    # words that are no edit's summary are not read as one
    assert not isinstance(W.edit_summary("From the brief: a brighter living room."), TX.Coded)
    assert W.edit_summary(None) is None


def test_the_furniture_and_door_details_problems_carry_codes():
    from stc_studio import edits as ED
    legend = {"a": "Bedroom"}
    line = {"lines": [{"points": [[0, 0], [1, 1]]}]}
    fu = {"format": ED.FURNITURE_FORMAT, "rooms": {"z": [], "a": [line, {"lines": []}, {"lines": [{"points": [[0, 0]]}]}, {"lines": [{"points": [[0, 0], [1, "x"]]}]}]}}
    probs = ED.furniture_problems(fu, legend)
    assert [T.message_of(x)["code"] for x in probs] == ["plan.problem.furniture." + c for c in
                                                       ("unknown_room", "piece.no_lines", "piece.short_line", "piece.bad_point")]
    assert probs[1] == "piece 2 of the furniture of room 'a' has no lines"
    assert TX.say("plan.problem.furniture.piece.no_lines", T.message_of(probs[1])["params"], "de") == "Möbelstück 2 im Raum 'a' hat keine Linien"
    more = (ED.furniture_problems({"format": "x"}, legend) + ED.furniture_problems({"format": ED.FURNITURE_FORMAT, "rooms": []}, legend)
            + ED.furniture_problems({"format": ED.FURNITURE_FORMAT, "rooms": {"a": 3}}, legend)
            + ED.furniture_problems({"format": ED.FURNITURE_FORMAT, "rooms": {"a": [line] * (ED.MAX_PIECES + 1)}}, legend))
    assert [T.message_of(x)["code"] for x in more] == ["plan.problem.furniture." + c for c in ("form", "no_rooms", "not_a_list", "too_many")]
    doors = ED.door_detail_problems({"hinge": "left", "opens": 3}, 1)
    assert doors == ['door 2 has the hinge \'left\': "low" or "high"', 'door 2 opens to 3: "room" or "from"']
    assert [T.message_of(x)["code"] for x in doors] == ["plan.problem.door_hinge", "plan.problem.door_opens"]
    assert TX.say("plan.problem.door_hinge", T.message_of(doors[0])["params"], "de") == 'Tür 2 hat die Bandseite \'left\': "low" oder "high"'
    assert all(isinstance(W.plan_problem(str(x)), TX.Coded) for x in probs + more + doors)          # (and read back from a file)


def test_a_walls_refusal_carries_its_code():
    for words, code in (("F1-02 would enclose F1-03, F1-04", "refuse.walls.encloses"), ("the mix has no type '6r' (it has 1r, 2r, 3r)", "refuse.walls.no_type"),
                        ("F1-02 is a 2r already", "refuse.walls.type_already"),
                        ("an agent keeps the apartment types (decision AP14); F1-02 stays 2r", "refuse.walls.agent.types"),
                        ("the entrance of the subdivision follows the walls by itself; draw the apartment's entrance in its plan on its wall to the "
                         "core or a corridor", "refuse.walls.agent.entrance"),
                        ("F2-05 is not part of this job; walls move only between F2-03 and F2-04", "refuse.walls.agent.not_in_job"),
                        ("3 of the cells lie in F2-05, which is not part of this job", "refuse.walls.agent.cells_outside"),
                        ("'F9-01' is no apartment of S2", "refuse.walls.agent.no_apartment"),
                        ("F1-02 would fall into two parts", "refuse.walls.two_parts")):
        got = W.refusal(words)
        assert isinstance(got, TX.Coded) and got.code == code, (words, getattr(got, "code", None))
        assert TX.say(code, got.params, "de") != words
    for words, code in (("the studio's tools changed since J7 drew option B (the outlines would differ); ask for the job again", "refuse.walls.tools_changed"),
                        ("the studio's tools changed since J7 drew option B (the outlines would differ); ask for the job again (changed since: "
                         "subedit.py, briefs.py)", "refuse.walls.tools_changed.since"),
                        ("option B of J7 moves nothing", "refuse.walls.moves_nothing"), ("J7 has no option C (it offers A, B)", "refuse.walls.no_option"),
                        ("J7 has no option C (it proposes no walls)", "refuse.walls.no_option.none")):
        got = W.refusal(words)
        assert isinstance(got, TX.Coded) and got.code == code, (words, getattr(got, "code", None))
    from stc_studio import walls_proposals as WP
    assert W.refusal(WP.TOOLS_WORDS.format(job="J7", option="B")).code == "refuse.walls.tools_changed"
    from stc_studio import subedit as SE
    m = T.message_of(T.exc_words(SE._Refused("F1-02 would fall into two parts")))
    assert m == {"text": "F1-02 would fall into two parts", "code": "refuse.walls.two_parts", "params": {"apt": "F1-02"}}
    assert TX.say("walls.note.cells_stay", {"n": 1}, "en") == "1 cell on a core, a corridor or outside stays as it is (the building outline and the cores are fixed)"
    assert TX.say("walls.note.cells_stay", {"n": 3}, "de") == ("3 Rasterfelder auf einem Kern, einem Flur oder außerhalb bleiben, wie sie sind "
                                                              "(Gebäudeumriss und Kerne sind fest)")


def test_the_runners_notes_are_read():
    """The notes of a job's run (`runner`'s `problems`, shown on the job's sheet), named by their pattern."""
    cases = [("the options (options.json) is not valid JSON and was dropped: Expecting value: line 1 column 1 (char 0)", "job.note.json.options"),
             ("the job report (report.json) is not valid JSON and was dropped: x", "job.note.json.report"),
             ("the review (review.json) is not valid JSON and was dropped: x", "job.note.json.review"),
             ("the effort 'max' is not a level of agent 'claude-opus'; it ran at its own default", "job.note.effort"),
             ("the agent changed its tools or their settings (tools/check.py, tools/settings.json); no plan of this job keeps a source from the "
              "archive or the project", "job.note.tools_changed"),
             ("plans/F1-02/A.layout.json was dropped: a brief job draws no plans", "job.note.plans.no_plans"),
             ("plans/x.json was dropped: a plan is written as plans/<apartment>/<A, B or C>.layout.json", "job.note.plans.path"),
             ("plans/F9-01/A.layout.json was dropped: F9-01 is not an apartment of this job", "job.note.plans.apartment"),
             ("plans/F1-02/B was dropped with option B", "job.note.plans.option"),
             ("plans/F1-02/A.layout.json was dropped: not a JSON object", "job.note.dropped.not_object"),
             ("plans/F1-02/A.layout.json: the source block was dropped (only plans of archive jobs come from a source)", "job.note.plans.source"),
             ("option B has no plan of F1-02 (every apartment of the job gets a plan in every option)", "job.note.option.no_plan"),
             ("options.json was dropped: option A has no label", "job.note.dropped"),
             ("the picture options/A.png of option A is not a PNG in the job folder", "job.note.option.picture"),
             ("report.md links the picture x.png, which is not a PNG in the job folder", "job.note.report.picture"),
             ("attempts/F1-02/x.json was left out: an attempt is attempts/<apartment>/<n>.layout.json", "job.note.attempts.path"),
             ("attempts/F9-01 was left out: F9-01 is not an apartment of this job", "job.note.attempts.apartment"),
             ("attempts/F1-02@B was left out: option B was not kept", "job.note.attempts.option"),
             ("attempts of F1-02: 14 attempts; the first 12 are kept", "job.note.attempts.many"),
             ("plans/F1-02/A: its source names no candidate of this job's reuse runs; it is recorded as a new design", "job.note.plans.no_candidate"),
             ("plans/F1-02/A: its candidate names J3/F1-02/A, which is no design of the project at confirm; it is recorded as a new design",
              "job.note.plans.no_design"),
             ("walls/ was ignored: only a design job the architect allowed to move walls may move them", "job.note.walls.not_allowed"),
             ("walls/D.json was ignored: an option's walls are walls/A.json, walls/B.json or walls/C.json", "job.note.walls.name"),
             ("the job's copy of its subdivision (frozen/walls/from/) is missing: every walls option was dropped", "job.note.walls.no_copy"),
             ("walls/B.json was dropped: it could not be applied (KeyError('x'))", "job.note.dropped.not_applied"),
             ("walls/B.json was dropped: step 1: F2-05 is not part of this job; walls move only between F2-03 and F2-04", "job.note.dropped"),
             ("walls/B.json moves nothing; option B keeps today's walls", "job.note.walls.nothing"),
             ("the picture of option B, floor 2 failed: ValueError('x')", "job.note.walls.picture"),
             ("F1-02/B was drawn for other walls than walls/B.json gives (run try B again after changing it); it was measured on the walls of "
              "walls/B.json", "job.note.walls.other_walls"),
             ("report.json was dropped: not a JSON object", "job.note.dropped.not_object"),
             ("the report has no design report of F1-02/A", "job.note.report.no_design"),
             ("the reviewer: it reached its time limit (30 min)", "job.note.reviewer"),
             ("the reviewer wrote no review (review.json)", "job.note.review.none"),
             ("the review has no report on F1-02/A", "job.note.review.no_report"),
             ("agent/x.py: a code file an online agent wrote could not be removed: PermissionError", "job.note.code.not_removed"),
             ("agent/x.py was removed: agents that go online write no code (decision DP23)", "job.note.code.removed"),
             ("F1-02/A hall-share: a number marked as computed by the agent's script 'hall' run 2: script run not found; it is shown as the "
              "agent's judgement", "job.note.script.not_found"),
             ("F1-02/A hall-share: a number marked as computed by the agent's script 'hall' run 2: the script run ended with exit code 1; it is "
              "shown as the agent's judgement", "job.note.script.exit"),
             ("the tool proposal could not be checked: ValueError('x')", "job.note.tool_proposal"),
             ("the picture of F1-02/A failed: ValueError('x')", "job.note.picture"),
             ("the measures of F1-02/A failed: ValueError('x')", "job.note.measures"),
             ("the project's tools could not be run on the plans: ValueError('x')", "job.note.project_tools"),
             ("brief/notes.md was dropped: only the four brief files are taken", "job.note.brief"),
             ("question.json was dropped: not valid JSON (Expecting value: line 1 column 1 (char 0))", "job.note.question.json"),
             ("question.json was dropped: a job asks the architect at most 3 questions, and this was question 4", "job.note.question.max"),
             ("question.json was dropped: this agent's conversation cannot be resumed, so it cannot ask the architect during the job",
              "job.note.question.no_resume"),
             ("question.json was dropped: the question is empty", "job.note.dropped"),
             ("question 2: the options were dropped (option A has no label); the architect answers in words", "job.note.question"),
             ("the agent reached its time limit (30 min); the best checked drawing was kept", "job.note.kept_best"),
             ("the repair round: the agent reached its time limit (30 min); the plan it had reached was kept", "job.note.repair"),
             ("the archive's health check failed: boom", "job.note.health"),
             ("runner error: KeyError('x')", "job.error.runner")]
    seen = set()
    for words, code in cases:
        got = W.note(words)
        assert isinstance(got, TX.Coded) and got.code == code and str(got) == words, (words, getattr(got, "code", None))
        assert TX.say(code, got.params, "de") != words
        seen.add(code)
    assert seen >= {c for c in TX.own("en") if c.startswith("job.note.")} - {"job.note.sheet.walls", "job.note.sheet.pictures"}
    m = W.note("plans/F1-02/B was dropped with option B")
    assert m.params == {"apt": "F1-02", "k": "B"} and TX.say(m.code, m.params, "de") == "plans/F1-02/B wurde mit Variante B nicht übernommen"
    assert W.note(None) is None and not isinstance(W.note("a note of a newer runner"), TX.Coded)
    # the runner's own words, where the note takes them from a function: the frame around them is the table's
    assert isinstance(W.note(f"the reviewer: {RN.failure({'timed_out': True}, {'limits': {'agent_min': 30}}).replace('the agent', 'it')}"), TX.Coded)


def test_the_sheets_own_sentences_carry_codes():
    from stc_studio import sheet as SH
    de = lambda w: TX.say(T.message_of(w)["code"], T.message_of(w)["params"], "de")   # noqa: E731
    for asked, ran in ((False, False), (True, True), (True, False)):
        assert T.message_of(SH.checked_sentence(asked, ran))["code"].startswith("sheet.checked.")
    line = SH.agent_line("Claude Opus", "high")
    assert line == "Claude Opus, effort high" and de(line) == "Claude Opus, Aufwand high"
    assert SH.agent_line("Direct placement", None) == "Direct placement" and SH.agent_line(None, "high") is None
    cases = [({"kind": "new"}, "A new design.", "Ein neuer Entwurf."),
             ({"kind": "new", "adapted_from": "J3/F1-02/A"}, "A new design, adapted from J3/F1-02/A.", "Ein neuer Entwurf, angepasst aus J3/F1-02/A."),
             ({"kind": "stretched", "drawing": "abc123def4567890", "bands": {"x": [1, 2], "y": [3]}, "mirror": "mx"},
              "Stretched from the archive: interior abc123def456, 3 bands of 0.625 m, mirrored, checked in full before placing.",
              "Aus dem Archiv gestreckt: Grundriss abc123def456, 3 Streifen von 0,625 m, gespiegelt, vor dem Einsetzen vollständig geprüft."),
             ({"kind": "stretched", "drawing": "abc123def4567890", "bands": {"x": [1]}, "mirror": "id"},
              "Stretched from the archive: interior abc123def456, 1 band of 0.625 m, checked in full before placing.",
              "Aus dem Archiv gestreckt: Grundriss abc123def456, 1 Streifen von 0,625 m, vor dem Einsetzen vollständig geprüft."),
             ({"kind": "stretched", "drawing": "abc123def4567890"},
              "Stretched from the archive: interior abc123def456, checked in full before placing.",
              "Aus dem Archiv gestreckt: Grundriss abc123def456, vor dem Einsetzen vollständig geprüft."),
             ({"kind": "generated", "seed": 7, "repair_mode": "bold", "complies": False},
              "Generated by the layout generator: seed 7, repaired (bold); does not comply.",
              "Vom Layout Generator generiert: Startwert 7, repariert (mit Abstrichen); erfüllt die Kriterien nicht."),
             ({"kind": "generated", "seed": 7, "repair_mode": "strict", "complies": True},
              "Generated by the layout generator: seed 7, repaired; complies.", "Vom Layout Generator generiert: Startwert 7, repariert; erfüllt die Kriterien."),
             ({"kind": "generated", "seed": 7, "repair_mode": "none", "complies": False, "broken": ["min-room-width", "max-corners"]},
              "Generated by the layout generator: seed 7; breaks min-room-width, max-corners.",
              "Vom Layout Generator generiert: Startwert 7; verletzt min-room-width, max-corners."),
             ({"kind": "archive", "provenance": {"model": "gpt-6-astra", "brief": "A40-3S C057"}, "mirrored": True},
              "From the archive: drawn by gpt-6-astra for A40-3S C057, unchanged, mirrored.",
              "Aus dem Archiv: gezeichnet von gpt-6-astra für A40-3S C057, unverändert, gespiegelt."),
             ({"kind": "archive", "provenance": {"model": "gpt-6-astra"}, "changed": True, "fit": "similar"},
              "From the archive: drawn by gpt-6-astra, adapted, from a similar outline.",
              "Aus dem Archiv: gezeichnet von gpt-6-astra, angepasst, von einem ähnlichen Umriss."),
             ({"kind": "archive", "provenance": {"model": "m", "brief": "b", "record": "r1"}}, "From the archive: drawn by m for b r1, unchanged.",
              "Aus dem Archiv: drawn by m for b r1, unverändert."),
             ({"kind": "archive"}, "From the archive, unchanged.", "Aus dem Archiv, unverändert."),
             ({"kind": "project", "design": "J3/F1-02/A", "subdivision": "S2", "changed": True}, "From this project: J3 F1-02 A in S2, adapted.",
              "Aus diesem Projekt: J3 F1-02 A in S2, angepasst."),
             ({"kind": "project", "design": "J3/F1-02/A"}, "From this project: J3 F1-02 A, unchanged.", "Aus diesem Projekt: J3 F1-02 A, unverändert.")]
    for src, english, german in cases:
        words = SH.source_line(src)
        assert words == english and de(words) == german, (src, words)
    assert SH.source_line(None) is None and SH.source_line({}) is None
    assert W.asked("The architect's own edit of F1-02.").code == "job.asked.edit"
    assert W.asked("The architect's design of F1-02 carried across their walls edit.").code == "job.asked.carried"
    assert not isinstance(W.asked("A plan for F1-01."), TX.Coded)          # an agent's words stay as they are


def test_the_walls_cards_and_the_shafts_words_carry_codes():
    from stc_studio import locks as LK
    from stc_studio import shafts as SF
    from stc_studio import walls_proposals as WP
    de = lambda w: TX.say(T.message_of(w)["code"], T.message_of(w)["params"], "de")   # noqa: E731
    job = {"kind": "design", "walls": True, "apartments": [{"id": "F2-03"}, {"id": "F2-04"}]}
    line = WP.permission_line(job)
    assert line == "May move the walls between F2-03 and F2-04; their types, the building outline and the cores stay."
    assert de(line) == "Darf die Wände zwischen F2-03 und F2-04 verschieben; Wohnungstypen, Gebäudeumriss und Kerne bleiben."
    many = WP.permission_line(dict(job, apartments=[{"id": f"F2-0{k}"} for k in range(1, 7)]))
    assert many == "May move the walls between the apartments of this task (F2-01 to F2-06); their types, the building outline and the cores stay."
    assert T.message_of(many)["code"] == "walls.permission.task" and WP.permission_line({"kind": "design"}) is None
    both = WP._with_skipped(T.coded("Accepted option B of J7 (today's walls): designs J7/F2-03/B accepted in S2; no subdivision changed.",
                                    "walls.accept.today", k="B", jid="J7", designs=["J7/F2-03/B"], sid="S2"),
                            [{"proposal": "J7/F2-04/B", "why": "the outline of F2-04 has changed since J7 drew it"}])
    assert both.endswith(" Not accepted: J7/F2-04/B (the outline of F2-04 has changed since J7 drew it).")
    assert [m["code"] for m in T.messages_of(both)] == ["walls.accept.today", "walls.accept.skipped"]
    assert " ".join(m["text"] for m in T.messages_of(both)) == both
    for code, params, english in (
            ("walls.accept.designs", {"k": "B", "jid": "J7", "sid": "S3", "frm": "S2", "changed": ["F2-03", "F2-04"], "n": 2, "designs": ["J7/F2-03/B"]},
             "Accepted option B of J7: S3 from S2; F2-03 and F2-04 changed their outlines; designs J7/F2-03/B accepted."),
            ("walls.accept.no_design", {"k": "B", "jid": "J7", "sid": "S3", "frm": "S2", "changed": ["F2-03"], "n": 1},
             "Accepted option B of J7: S3 from S2; F2-03 changed its outline; no design accepted."),
            ("walls.accept.again", {"k": "B", "jid": "J7", "sid": "S3"}, "Option B of J7: S3 has these walls already; it is current again."),
            ("walls.proposal.title", {"jid": "J7", "apts": "F2-03, F2-04", "n": 2}, "J7 proposes new walls · F2-03, F2-04 · 2 options")):
        assert TX.say(code, params, "en") == english and TX.say(code, params, "de") != english
    assert TX.say("walls.accept.designs", {"k": "B", "jid": "J7", "sid": "S3", "frm": "S2", "changed": ["F2-03", "F2-04"], "n": 2, "designs": ["J7/F2-03/B"]},
                  "de") == "Variante B von J7 übernommen: S3 aus S2; F2-03 und F2-04 haben den Umriss geändert; Entwürfe J7/F2-03/B übernommen."
    kept = LK.kept_words("F1-02", {"legend": {"a": "Bedroom", "b": "Open kitchen"}}, ["a", "b"])
    assert kept == "F1-02 kept: its locked bedroom and open kitchen fit no other layout"
    assert de(kept) == "F1-02 bleibt unverändert: die gesperrten Räume Schlafzimmer und offene Küche passen zu keinem anderen Grundriss"
    # the shafts row: a headline of parts, each with its code
    res = {"count": 9, "apartments_known": 20, "apartments_total": 22, "own_total": 31, "optimal": True, "lower_bound": 9,
           "apartments": {"F1-01": {"known": True, "shafts": ["S1"], "storey": 0}}, "own": {"F1-01": {"count": 2}},
           "appliances": [{"apartment": "F1-01", "band": "hard", "kind": "wc", "run": 3.125, "shaft": "S1", "room": "Bathroom", "room_key": "b"},
                          {"apartment": "F1-01", "band": "beyond", "kind": "sink", "run": None, "shaft": None, "room": None, "room_key": None}],
           "shafts": [{"id": "S1", "free": [0], "apartments": ["F1-01"]}], "info": {"F1-01": {"design": "J1/F1-01/A", "floor": 0}}}
    head = SF.headline(res, ["F1-01"], True)
    assert head == "9 shafts for 20 apartments · 31 if every apartment had its own · 1 with a long pipe · 1 beyond reach · 1 free-standing · optimal · 20 of 22 apartments known"
    parts = T.messages_of(head)
    assert all(m["code"] and m["code"].startswith("shafts.head.") for m in parts) and " · ".join(m["text"] for m in parts) == head
    assert " · ".join(TX.say(m["code"], m["params"], "de") for m in parts) == ("9 Schächte für 20 Wohnungen · 31, wenn jede Wohnung eigene Schächte hätte · "
                                                                             "1 mit langer Leitung · 1 außer Reichweite · 1 frei stehend · optimal · "
                                                                             "20 von 22 Wohnungen bekannt")
    part = SF.headline(res, ["F1-01"], False)
    assert part.startswith("1 shaft of the building's 9 for 1 apartment · 2 if each had its own") and all(m["code"] for m in T.messages_of(part))
    assert T.message_of(SF.headline(res, [], True))["code"] == "shafts.head.none"
    assert de(SF.detail(res, ["F1-01"])) == "Jede Wohnung für sich, ohne gemeinsame Schächte: F1-01 2 (zusammen 2)."
    issues = SF.issues_of(res, ["F1-01"])
    assert [x["words"] for x in issues] == ["the apartment: kitchen with no shaft within reach, beyond reach", "Bathroom: WC 3.12 m from S1, a long pipe",
                                            "shaft S1 free-standing on F1"]
    assert [x["words_code"]["code"] for x in issues] == ["shafts.issue.no_shaft.apartment", "shafts.issue.run", "shafts.issue.free"]
    assert [TX.say(x["words_code"]["code"], x["words_code"]["params"], "de", TX.names("de")) for x in issues] == [
        "die Wohnung: Küche ohne Schacht in Reichweite, außer Reichweite", "Bad: WC 3,12 m von S1, lange Leitung", "Schacht S1 frei stehend in F1"]
    units = SF.wet_units(res, "F1-01", "J1/F1-01/A")
    assert [u["words"] for u in units] == ["WC 3.12 m to S1", "kitchen with no shaft within reach"]
    assert [u["words_code"]["code"] for u in units] == ["shafts.unit.run", "shafts.unit.no_shaft"]
    failed = SF.failed_row({"apartments": ["F1-01"]}, "ValueError: x")
    assert failed["headline"] == "the analysis failed" and failed["headline_codes"][0]["code"] == "shafts.head.failed"
    assert failed["note_code"]["code"] == "shafts.note.failed" and failed["title_code"]["code"] == "shafts.title" and failed["detail_code"] is None
    assert [b["words_code"]["code"] for b in SF.BANDS] == ["shafts.band.within", "shafts.figure.long_pipe", "shafts.figure.beyond"]


def test_the_performance_panels_labels_notes_and_scopes_carry_codes():
    """Merge 4 (4): every label and rule's words of aggregate.json is a sentence of the table, a row's note is read part
    by part, and the scope's label is a sentence."""
    import json
    from stc_studio import perf as PF
    labels, rules = set(), set(PF.RULE_WORDS.values())

    def walk(d):
        if isinstance(d, dict):
            if isinstance(d.get("label"), str):
                labels.add(d["label"])
            if isinstance(d.get("words"), str) and "rule" in d:
                rules.add(d["words"])
            for v in d.values():
                walk(v)
        elif isinstance(d, list):
            for v in d:
                walk(v)
    walk(json.loads(PF.AGGREGATE.read_text(encoding="utf-8")))
    assert labels and not [x for x in sorted(labels) if not isinstance(W.exact(x, "perf.label."), TX.Coded)]
    assert not [x for x in sorted(rules) if not isinstance(W.exact(x, "perf.rule."), TX.Coded)]
    assert W.exact(None, "perf.label.") is None and not isinstance(W.exact("a label nobody wrote", "perf.label."), TX.Coded)
    c = {"counted": 3, "apartments": 5, "without_design": 1, "not_fitting": 1, "not_applicable": 0, "not_computed": 0, "judge": 0,
         "computing": 0, "failed": 0}
    note = PF._note(c)
    assert note == "3 of 5 apartments counted; 1 without a design; 1 design does not fit"
    parts = T.messages_of(note)
    assert [m["code"] for m in parts] == ["perf.note.counted", "perf.note.without_design", "perf.note.not_fitting"]
    assert "; ".join(TX.say(m["code"], m["params"], "de") for m in parts) == "3 von 5 Wohnungen gezählt; 1 ohne Entwurf; 1 Entwurf passt nicht"
    ans = PF.text_codes({"rows": [{"rule": "mean weighted by area", "note": note, "target": {"why": None},
                                   "figures": [{"label": "mean", "rule": "mean", "value": 1.0}], "worst": {"apartment": "F1-01", "label": None}}]})
    row = ans["rows"][0]
    assert row["rule_code"]["code"] == "perf.rule.mean_weighted_by_area" and [m["code"] for m in row["note_codes"]] == [m["code"] for m in parts]
    assert row["figures"][0]["label_code"]["code"] == "perf.label.mean" and row["figures"][0]["rule_code"]["code"] == "perf.rule.mean"
    assert row["target"]["why_code"] is None and "label_code" not in row["worst"]
    assert T.message_of(PF.floor_label(2)) == {"text": "Floor 2", "code": "perf.scope.floor", "params": {"n": 2}}
    assert TX.say("perf.scope.floor", {"n": 2}, "de") == "Geschoss 2" and TX.say("perf.scope.building", {}, "de") == "Gebäude"


def test_the_subdivision_options_names_and_the_maps_sentences_carry_codes():
    """Merge 4 (4): the tree's names of a subdivision option, and what the map of the site says about its data."""
    from stc_studio import ground as G
    from stc_studio import site as S
    got = W.variant_name("Generate, option 3 of 125")
    assert isinstance(got, TX.Coded) and got.code == "variant.name.sub.option" and got.params == {"n": 3, "total": 125}
    assert TX.say(got.code, got.params, "de") == "Generiert, Variante 3 von 125"
    assert W.variant_name("Generate, k4").code == "variant.name.sub.key"
    assert T.message_of(S.OUTSIDE_AREA_WORDS)["code"] == "site.outside.area" and T.message_of(S.OUTSIDE_SEARCH_WORDS)["code"] == "site.outside.search"
    words = G.missing_words(["footprints", "plots", "furniture"], ["trees"], net=False)
    assert words == ("No building outlines and plot lines and numbers: the map data on this computer does not have them here. "
                     "The trees come from the copy on this computer.")
    parts = T.messages_of(words)
    assert [m["code"] for m in parts] == ["ground.missing.local", "ground.offline"]
    assert " ".join(TX.say(m["code"], m["params"], "de", TX.names("de")) for m in parts) == (
        "Keine Gebäudeumrisse und Flurstücksgrenzen und -nummern: die Kartendaten auf diesem Rechner enthalten sie hier nicht. "
        "Bäume: aus der Kopie auf diesem Rechner.")
    assert G.missing_words([], []) is None and T.messages_of(None) in (None, [])


def test_why_a_line_does_not_apply_and_a_failed_lines_own_words_carry_codes():
    """The German leftovers of 2026-12-21: why a line does not apply to an apartment (the Performance panel, a plan's
    Check tab) and the check's own words of a failing apartment (a compliance table, the marks on the plan) go to the
    page with their codes (`stc.text.checkwords`), the English beside them unchanged."""
    from stc.floorplan import tools as TL
    from stc_studio import comply as CP
    from stc_studio import perf as PF
    from stc_studio import sheet as SH
    # the Performance panel: per apartment of a row
    whys = ["the plan has no bedroom or children's room", "the brief lacks apartment_type", None, "the tools gave up for a reason of their own"]
    per = PF.text_codes({"rows": [{"per_apartment": [{"why": w} for w in whys]}]})["rows"][0]["per_apartment"]
    assert [e["why_code"] and e["why_code"]["code"] for e in per] == ["check.why.no_sleeping", "check.why.brief_lacks", None, None]
    assert per[0]["why"] == whys[0] and per[3]["why_code"] == {"text": whys[3], "code": None, "params": {}}
    assert TX.say(per[0]["why_code"]["code"], per[0]["why_code"]["params"], "de") == "der Grundriss hat kein Schlaf- oder Kinderzimmer"
    # a plan's Check tab: every line of the check file, the file's own dict left as it is
    chk = {"valid": True, "lines": [{"file": "criteria", "id": "loggia-on-facade", "verdict": "not applicable", "why": "the plan has no loggia"},
                                    {"file": "criteria", "id": "bedroom-largest", "verdict": "not applicable",
                                     "why": "BEDL: not applicable: " + TL.DESIGN_NA["BEDL"]},
                                    {"file": "criteria", "id": "min-room-area", "verdict": "met", "why": "R2: pass"},
                                    {"file": "goals", "id": "little-hall-area", "verdict": "reported", "why": None}]}
    got = SH._check_codes(chk)
    assert "why_code" not in chk["lines"][0] and got["valid"] is True
    assert [ln["why_code"] and ln["why_code"]["code"] for ln in got["lines"]] == ["check.why.no_zone", "check.why.na.bedl", None, None]
    assert [ln["why"] for ln in got["lines"]] == [ln["why"] for ln in chk["lines"]]
    assert TX.say("check.why.no_zone", got["lines"][0]["why_code"]["params"], "de") == "Grundriss ohne Loggia"
    assert SH._check_codes(None) is None and SH._check_codes({"valid": False}) == {"valid": False}
    # a failing apartment's words: the checker's by their parts, this module's own of the furniture line
    de = lambda words: "; ".join(TX.say(m["code"], m["params"], "de") for m in CP.words_codes(words))      # noqa: E731
    assert CP.words_codes("the plan has no storage room") == [{"text": "the plan has no storage room", "code": "check.why.no_zone", "params": {"zone": "storage room"}}]
    assert de("R1: fail: a WC is missing (the table Room types in a 4-room apartment)") == "WC fehlt (Tabelle Raumtypen, 4-Zimmer-Wohnung)"
    assert de("living area 34.92 m² is below 35 m²") == "Wohnfläche 34,92 m², Mindestwert 35 m²"
    assert CP.words_codes("R8: fail") == [{"text": "R8: fail", "code": None, "params": {}}] and CP.words_codes(None) == []
    furn = next(k for k, v in TL.CRITERIA_RULES.items() if "D1a" in v[0])
    v = {"outcome": "fails", "failed": [{"id": furn, "why": "D1a: fail"}], "failures": [], "furniture_fails": True, "furniture": {"score": 55.5}}
    with_limit, without = CP.rule_verdict(furn, v, None, 60)["words"], CP.rule_verdict(furn, v, None)["words"]
    assert (with_limit, without) == ("furniture score 55.5 against at least 60", "furniture score 55.5")
    assert CP.words_codes(with_limit) == [{"text": with_limit, "code": "comply.words.furniture.limit", "params": {"score": 55.5, "limit": 60}}]
    assert CP.words_codes(without) == [{"text": without, "code": "comply.words.furniture", "params": {"score": 55.5}}]
    assert de(with_limit) == "Möblierbarkeit 55,5 Punkte, verlangt sind mindestens 60" and de(without) == "Möblierbarkeit 55,5 Punkte"
    # a zone row's verdict of a plan that is not measured: the same sentence as the checker's, the same code
    lg = CP.zone_verdict("programme-rooms", {"id": "loggia", "name": "Loggia"}, None, {"legend": {"l": "Living room"}})
    assert lg["words"] == "the plan has no loggia" and CP.words_codes(lg["words"])[0]["code"] == "check.why.no_zone"
    # a compliance card as it is served: the codes beside the words of every failing apartment, the stored card untouched
    card = {"type": "compliance", "id": 1, "rules": [{"rule": "12.9", "failing": [{"apartment": "F1-04", "words": "the plan has no storage room", "rooms": []},
                                                                               {"apartment": "F1-05", "words": None, "rooms": [{"room": "a"}]}]},
                                                     {"rule": "5.1", "criterion": None, "failing": []}]}
    served = CP.text_codes(card)
    assert "words_codes" not in card["rules"][0]["failing"][0] and served["id"] == 1
    # (since the third round a served rule also has `limit_codes` and `why_code`, since the fourth `source_codes`: nothing to say for this one)
    assert served["rules"][1] == dict(card["rules"][1], source_codes=[], limit_codes=[], why_code=None)
    assert [f["words_codes"] for f in served["rules"][0]["failing"]] == [CP.words_codes("the plan has no storage room"), []]
    assert {k: v for k, v in served["rules"][0]["failing"][0].items() if k != "words_codes"} == card["rules"][0]["failing"][0]


SIZES = ("the furniture program places every piece of this room type in 7 x 8 or 8 x 7 with the door at a corner; 8 x 7 or 7 x 9 with the door in "
         "the middle of its wall (squares along the window wall x deep, the door opposite the window wall)")
NOTE = "the TARGET line: valid, every furnished room complete, score >= the gate"
# what the page's test reads (`apps/studio/web/tests/germanLeftovers3.test.ts`): the answers below, as the server gives them
FIXTURE = Path(__file__).resolve().parents[3] / "web" / "tests" / "fixtures" / "german_leftovers3.json"


def _third_round() -> dict:
    """The third round's answers as the page gets them: a plan's check file, a row of the Performance panel, a
    compliance table and a design's row, each through the function that serves it."""
    from stc.floorplan import tools as TL
    from stc_studio import comply as CP
    from stc_studio import perf as PF
    from stc_studio import sheet as SH
    whys = ["R1: pass", "R2, R3: fail, pass: Bathroom 'c' 3.1 m² is below 3.42 m²",
            "R3: fail: Hall 'h' is 0.47 m wide, below 1.1 m; Separate kitchen 'c' is 1.1 m wide, below 2.35 m",
            "R1: fail: 2 kitchens where the line asks for exactly 1; rooms the table does not allow in a 2-room apartment: Children's room, WC",
            "R1: fail: a WC is missing (the table Room types in a 5-room apartment); zones: 0 loggia zone(s) where the table asks for 1 in a 5-room apartment",
            f"D1a: fail: Living room 'b': the Sofa fits nowhere; {SIZES} ({NOTE})",
            "loggia 'g': the brief gives no edge kinds, so no facade is known; loggia 'h': the brief gives no edge kinds, so no facade is known",
            "loggia 'b': 4.375 m of facade (N 2.5 m, E 1.875 m)", "loggia 'g': entered from 'e' (Bedroom), the line asks for the Living room",
            "zoning-paths: the plan has no bedroom or children's room; door-depth: the access graph has no entrance room",
            "the value is reported; a goal has no pass or fail", "KOPEN: not applicable: " + TL.DESIGN_NA["KOPEN"],
            "R2: fail: Loft 'c' 3.1 m² is below 3.42 m²"]
    chk = SH._check_codes({"valid": False, "lines": [{"file": "goals" if "-" in w.split(":")[0] and w[0].islower() and "'" not in w.split(":")[0] else "criteria",
                                                      "id": f"line-{i}", "verdict": "not met", "why": w} for i, w in enumerate(whys)]})
    states = [("not applicable", "KOPEN: not applicable: " + TL.DESIGN_NA["KOPEN"]), ("not applicable", "BEDL: not applicable: " + TL.DESIGN_NA["BEDL"]),
              ("not applicable", "ENTH: not applicable: the plan has no room it concerns"), ("not applicable", "the plan has no loggia"),
              ("not computed", "the access graph has no entrance room"), ("not computed", "the furniture program did not run"),
              ("not computed", "the computation failed: KeyError('rooms')"), ("not computed", "no tool computes this line"),
              ("judge", "the brief gives windows, but the tools use their window model (every straight piece of a room's outside wall of at least 1.25 m); "
                        "judge the line with the given windows yourself, the tool's value is a help")]
    per = PF.text_codes({"rows": [{"per_apartment": [{"state": st, "why": w} for st, w in states]}]})["rows"][0]["per_apartment"]
    furn = f"Living room 'b': the Sofa fits nowhere; {SIZES}; WC 'w': the Sinc fits nowhere; {SIZES}"
    card = {"type": "compliance", "id": 7, "document": "WFB 2023", "apartments": {"total": 4, "checked": 2, "ids": ["F1-01", "F1-02"], "left_out": [
        {"apartment": "F1-03", "why": "no interior in use: 12 interiors of this shape, none complies; 3 more do not comply on their own shape and were not tried"},
        {"apartment": "F1-04", "why": "its interior cannot be read"}, {"apartment": "F1-05", "why": "no interior in use"},
        {"apartment": "F1-06", "why": "no interior in use: a reason nobody wrote a code for"}], "kept": []},
        "rules": [{"rule": "12.6", "source": "a loggia in every apartment", "criterion": "programme-rooms", "name": "Loggia", "checkable": True,
                   "limit": "Loggia, number in every apartment 1; Loggia, minimum area 3.75 m²; Storage room, may be drawn yes; WC, number in 4 room apartments 1",
                   "why": None, "failing": [
                       {"apartment": "F1-01", "words": "R1: fail: 2 kitchens where the line asks for exactly 1", "rooms": []},
                       {"apartment": "F1-02", "words": furn[:CP.MAX_FAILING_WORDS], "rooms": []}]},
                  {"rule": "12.7", "source": "a hall no wider than 2 m", "criterion": "max-hall-width", "name": "Hall width", "checkable": False, "limit": "2 m",
                   "why": "the Design Studio has no check that reads this line: no tool knows this line (a line the project added or reworded under a new id); judge it yourself",
                   "failing": []},
                  {"rule": "5.1", "source": "barrier-free access", "criterion": None, "checkable": False, "limit": None, "why": "the studio draws no lift", "failing": []}]}
    return {"check": chk, "perf": per, "card": CP.text_codes(card), "stored_card": card}


def test_the_third_rounds_words_carry_codes_and_the_pages_fixture_is_what_the_server_gives():
    """The German leftovers, third round (2026-12-22): a plan's Check tab gets every line's words part by part
    (`why_codes`), the Performance panel a design rule's reason without a second "not applicable" and the reasons why
    a measure has no value, a compliance table its limit of table cells, why a rule is not checked and why an apartment
    is left out; the stored English is unchanged everywhere."""
    import json
    from stc_studio import comply as CP
    got = _third_round()
    de = lambda ms: "; ".join(TX.say(m["code"], m["params"], "de") for m in ms)      # noqa: E731
    lines = got["check"]["lines"]
    for ln in lines:
        assert "; ".join(m["text"] for m in ln["why_codes"]) == ln["why"]
    assert all(m["code"] for ln in lines[:-1] for m in ln["why_codes"]) and lines[-1]["why_codes"] == [{"text": lines[-1]["why"], "code": None, "params": {}}]
    assert de(lines[0]["why_codes"]) == "R1: erfüllt"
    assert de(lines[1]["why_codes"]) == "R2, R3: nicht erfüllt, erfüllt: Bad „c“: 3,1 m², Mindestwert 3,42 m²"
    assert de(lines[6]["why_codes"]) == ("Loggia „g“: keine Fassade bekannt, weil die Vorgaben keine Wandarten nennen; "
                                         "Loggia „h“: keine Fassade bekannt, weil die Vorgaben keine Wandarten nennen")
    assert de(lines[9]["why_codes"]) == "zoning-paths: der Grundriss hat kein Schlaf- oder Kinderzimmer; door-depth: der Erschließungsgraph hat keinen Raum am Eingang"
    # the Performance panel: the reason once, and every reason why a measure has no value has its code
    per = got["perf"]
    assert per[0]["why"] == "KOPEN: the plan has no separate kitchen (none, or every kitchen open)" and per[0]["why_code"]["code"] == "check.why.na.kopen.short"
    assert [e["why_code"]["code"] for e in per] == ["check.why.na.kopen.short", "check.why.na.bedl.short", "check.why.na.no_room.short", "check.why.no_zone",
                                                    "check.why.no_entrance_room", "check.why.furniture_not_run", "check.why.failed",
                                                    "check.why.no_measure_tool", "check.why.window_note"]
    from stc.text import checkwords as CW
    assert all(CW.shown(TX.say(e["why_code"]["code"], e["why_code"]["params"], "en")) == e["why"] for e in per)
    assert de([per[0]["why_code"]]) == "KOPEN: der Grundriss hat keine separate Küche (keine Küche oder nur offene Küchen)"
    assert de([per[5]["why_code"]]) == "das Möblierungsprogramm ist nicht gelaufen" and de([per[6]["why_code"]]) == "die Berechnung ist fehlgeschlagen: KeyError('rooms')"
    # a compliance table: the stored record untouched, the codes beside the words
    card, stored = got["card"], got["stored_card"]
    assert "limit_codes" not in stored["rules"][0] and "why_codes" not in stored["apartments"]["left_out"][0]
    r0, r1, r2 = card["rules"]
    assert "; ".join(m["text"] for m in r0["limit_codes"]) == r0["limit"]
    assert de(r0["limit_codes"]) == ("Loggia, Anzahl in jeder Wohnung 1; Loggia, Mindestfläche 3.75 m²; Abstellraum, darf gezeichnet werden: ja; "
                                     "WC, Anzahl in 4-Zimmer-Wohnungen 1")
    assert r1["limit_codes"] == [] and r2["limit_codes"] == [] and CP.limit_codes("35 m², 41.5 m²") == [] and CP.limit_codes(None) == []
    assert de([r1["why_code"]]) == ("das Design Studio hat keine Prüfung, die dieses Kriterium auswertet: für dieses Kriterium gibt es keine Prüfung (vom Projekt hinzugefügt "
                                    "oder unter neuer Kennung umformuliert); der Entwurfsagent beurteilt es")
    assert r1["why"].endswith("; the design agent judges it") and stored["rules"][1]["why"].endswith("; judge it yourself")
    old = CP.text_codes({"rules": [dict(stored["rules"][1], why=stored["rules"][1]["why"].replace("the Design Studio", "the studio"))]})["rules"][0]
    assert old["why"] == r1["why"] and old["why_code"] == r1["why_code"]          # a card written before the public name stood in it
    assert r1["why_code"]["text"] == r1["why"] and r2["why_code"] is None        # a rule without a line: the agent's own words
    assert CP.rule_why_code("the rule's numbers could not be set: the line has no number in bold") == {
        "text": "the rule's numbers could not be set: the line has no number in bold", "code": "comply.why.numbers", "params": {"why": "the line has no number in bold"}}
    # a failing apartment's words: the kitchens counted; the furniture's words cut at their greatest length keep the parts that are whole
    assert de(r0["failing"][0]["words_codes"]) == "2 Küchen, das Kriterium verlangt genau 1"
    cut = r0["failing"][1]
    assert len(cut["words"]) == CP.MAX_FAILING_WORDS and [m["code"] for m in cut["words_codes"]] == ["check.item.furniture.1", "check.item.furniture.sizes", "check.item.furniture.1"]
    # the apartments left out: the whole words part by part, and the run's reason alone
    left = card["apartments"]["left_out"]
    assert "; ".join(m["text"] for m in left[0]["why_codes"]) == left[0]["why"]
    assert de(left[0]["why_codes"]) == ("kein Grundriss eingesetzt: 12 Grundrisse dieses Zuschnitts, keiner erfüllt die Kriterien; "
                                        "3 weitere erfüllen die Kriterien auf ihrem eigenen Zuschnitt nicht und wurden nicht eingesetzt")
    assert de(left[0]["reason_codes"]) == de(left[0]["why_codes"])[len("kein Grundriss eingesetzt: "):]
    assert de(left[1]["why_codes"]) == de(left[1]["reason_codes"]) == "der Grundriss ist nicht lesbar"
    assert de(left[2]["why_codes"]) == "kein Grundriss eingesetzt" and left[2]["reason_codes"] == []
    assert left[3]["why_codes"] == [] and left[3]["reason_codes"] == []
    # every reason a run of Apartments gives is read again by its pattern
    from stc_studio import fill as F
    for n in (1, 3):
        why = "no interior in use: " + str(TX.coded(f"{n} complying {'interior' if n == 1 else 'interiors'}, none could be laid onto the building for the structural engine",
                                                    "fill.reason.not_laid", n=n))
        assert CP.left_codes(why)["reason_codes"][0]["code"] == "fill.reason.not_laid"
    assert {code for _rx, code in CP.FILL_REASONS} <= set(TX.codes()) and F is not None
    # the page's fixture is this answer
    assert FIXTURE.read_text(encoding="utf-8") == _fixture_text(got), f"{FIXTURE.name} is not what the server gives: write it anew (write_fixture)"


def _fixture_text(got: dict) -> str:
    import json
    return json.dumps(got, ensure_ascii=False, indent=1, sort_keys=True) + "\n"


def write_fixture() -> None:
    """Writes the page's fixture anew, after a wording changed on purpose (from this folder, with the tests' path:
    python -c "import test_words as t; t.write_fixture()")."""
    FIXTURE.write_bytes(_fixture_text(_third_round()).encode("utf-8"))
    FIXTURE4.write_bytes(_fixture_text(_fourth_round()).encode("utf-8"))
    import tempfile
    with pytest.MonkeyPatch.context() as mp, tempfile.TemporaryDirectory() as tmp:
        FIXTURE5.write_bytes(_fixture_text(_served(_fifth_round(mp, Path(tmp)))).encode("utf-8"))
    FIXTURE6.write_bytes(_fixture_text(_sixth_round()).encode("utf-8"))


# ---- the fourth round (2026-12-22) ------------------------------------------------------------------------------------

FIXTURE4 = FIXTURE.with_name("german_leftovers4.json")
FURN_TITLE = "FAIL D1a v2 (quality gate D1 (a) on the Furnisher run of the plan's model (furn2)): "


def _fourth_round() -> dict:
    """The fourth round's answers as the page gets them: a plan's check file with its failures, the compliance table of
    each regulation the studio holds and of a document of the agent's, the cards of their rules (one stored with an
    earlier wording), the legend chip of each kind of row and the units of two rows."""
    from stc_studio import changecmd as CC
    from stc_studio import comply as CP
    from stc_studio import overlay as OV
    from stc_studio import perfunits as PU
    from stc_studio import regulations as RG
    from stc_studio import shafts as SF
    from stc_studio import sheet as SH
    from stc_studio import texts as T
    chk = SH._check_codes({"valid": True, "target": False, "lines": [], "failures": [
        FURN_TITLE + "apartment.furn2.complete False (needs == True); apartment.furn2.score 83.82 (needs >= 90)",
        f"FAIL D1a Living room 'd': the Sofa fits nowhere; {SIZES}",
        "FAIL R8/R9 room 'a' (Bedroom) entered from 'b' (Children), which is not a hub", "a line of another check"]})

    def card(document, rules, n):
        return {"type": "compliance", "id": n, "document": document, "apartments": {"total": 1, "checked": 1, "ids": ["F1-01"], "left_out": [], "kept": []},
                "all": {"rules": 1, "pass": 1, "fail": 0, "unknown": 0, "failing": [], "not_measured": [], "locked": []},
                "rules": [{"rule": r["rule"], "source": r["source"], "criterion": r["criterion"], "name": r["criterion"], "why": r.get("why"), "pass": 1, "fail": 0,
                           "unknown": 0, "checkable": r["criterion"] is not None, "limit": None, "failing": []} for r in rules]}
    docs = RG.registry()
    stored = [card(c["document"], c["rules"], k) for k, c in enumerate((RG.comply_of(d) for d in docs), 1)]
    stored.append(card("demo_rules.pdf", [{"rule": "3.2", "source": "Habitable rooms at most 2.0 times as long as wide", "criterion": "max-elongation"},
                                          {"rule": "5.1", "source": "A lift from four storeys on", "criterion": None, "why": "the studio draws no lift"}], 9))

    def change(source, n):
        return {"type": "change", "id": n, "command": {"do": "criterion", "id": "x", "on": True}, "title": "t", "words": "w", "effect": "e", "state": "open", "source": source}
    first = docs[0]
    sources = [{"document": RG.document_name(first), **first["cards"]["criteria"][12]["source"]}, {"document": RG.document_name(first), **first["cards"]["mix"][1]["source"]},
               {"document": RG.document_name(first), "rule": "12.2", "words": "Two rooms: living area at most 55 m²; the outline is larger by the walls and by the loggia, which may come on top"},
               {"document": "demo_rules.pdf", "rule": "3.2", "words": "Habitable rooms at most 2.0 times as long as wide"}]
    changes = [CC.view(change(x, n)) for n, x in enumerate(sources, 1)]
    legends = []
    for title, line, apts, issues in (("Daylight", "daylight-depth", [], [{"apartment": f"F1-0{i}"} for i in (1, 2, 2)]), ("Room proportions", "room-elongation", [], []),
                                      ("Simple room shapes", "room-corners", [], [{"apartment": "F1-01"}]), ("Check", "check", [{"value": True}], []),
                                      ("Check", "check", [{"value": False}, {"value": True}], []), ("A line of the project", "own-line", [], [])):
        legends.append(T.beside({"line": line, "title": title, "legend": OV.legend_words(title, line, apts, issues)}, "legend"))
    return {"check": chk, "cards": [CP.text_codes(c) for c in stored], "stored_cards": stored, "changes": changes, "legends": legends,
            "bands": SF.BANDS, "jogs": PU.spec_of("wall-jogs", "places"), "sleep": PU.spec_of("sleeping-places", "places"), "halls": PU.spec_of("open-hall", "halls")}


def test_the_fourth_rounds_words_carry_codes_and_the_pages_fixture_is_what_the_server_gives():
    got = _fourth_round()
    de = lambda ms: "; ".join(TX.say(m["code"], m["params"], "de") for m in ms)      # noqa: E731
    fails = got["check"]["failures_codes"]
    assert de(fails[0]) == "Möblierbarkeit 83,82 Punkte, verlangt sind mindestens 90; nicht alle Räume sind vollständig möbliert"
    assert [m["text"] for m in fails[0]] == ["Furniture score 83.82, at least 90 required", "not every room is fully furnished"]
    assert got["check"]["failures"][0].startswith(FURN_TITLE) and fails[3] == [{"text": "a line of another check", "code": None, "params": {}}]
    # the tables: the stored records untouched, the agent's own rules without a code
    for c, stored in zip(got["cards"], got["stored_cards"]):
        assert all("source_codes" not in r for r in stored["rules"])
        assert [{k: v for k, v in r.items() if k in q} for r, q in zip(c["rules"], stored["rules"])] == stored["rules"]
    own = got["cards"][-1]["rules"]
    assert [r["source_codes"] for r in own] == [[], []] and own[1]["why_code"] is None
    assert [m["code"] for m in got["changes"][1]["source"]["words_codes"]] == ["reg.card.mix.2", "reg.card.outline"]
    assert de(got["changes"][2]["source"]["words_codes"]).startswith("Zwei Zimmer: Wohnfläche höchstens 55 m²; der Umriss ist um")       # a card stored before
    assert got["changes"][3]["source"]["words_codes"] == []
    assert got["jogs"]["codes"]["value_unit"]["code"] == "perf.jogs.unit" and got["sleep"]["codes"]["value_unit"]["code"] == "perf.spec.value.places"
    assert FIXTURE4.read_text(encoding="utf-8") == _fixture_text(got), f"{FIXTURE4.name} is not what the server gives: write it anew (write_fixture)"


def test_every_sentence_of_the_held_regulations_has_its_german():
    """The registry's English that reaches a page (a rule's words with the word of its force, why a rule is not checked,
    a card's sentence, a rule's number with a word in it, a document's name): each has its code or its name in stc's
    tables and its German; and no line of those tables is left without its sentence."""
    from stc_studio import regulations as RG
    en, de, used = TX.names("en"), TX.names("de"), set()
    docs = RG.registry()
    for d in docs:
        texts = [r["words"] for r in d["rules"]] + [r["why"] for r in d["rules"] if r.get("criterion") is None]
        texts += [c["source"]["words"] for part in RG.PARTS for c in d["cards"][part]]
        for text in texts:
            ms = RG.words_codes(text)
            assert ms and "; ".join(m["text"] for m in ms) == text, (d["id"], text)
            used |= {m["code"] for m in ms}
        for r, x in zip(d["rules"], RG.comply_of(d)["rules"]):
            ms = RG.source_codes(x["source"])
            assert ms[0]["code"] == f"reg.force.{r['force']}" and "; ".join(m["text"] for m in ms) == x["source"]
            assert "; ".join(TX.say(m["code"], m["params"], "en") for m in ms) == x["source"]
            said = "; ".join(TX.say(m["code"], m["params"], "de") for m in ms)
            assert said.startswith({"binding": "Muss: ", "should": "Soll: "}[r["force"]]), said
        numbers = {r["rule"] for r in d["rules"]} | {c["source"]["rule"] for part in RG.PARTS for c in d["cards"][part]}
        assert {n for n in numbers if re.search(r"[a-z]", n)} <= set(en["regrule"]), numbers
        assert RG.document_name(d) in de["regdocument"]
        if d["id"] in de["criteriaset"]:       # the name the Apartment Archive shows the same set by
            assert de["regdocument"][RG.document_name(d)] == RG.document_name(d).replace(d["short"], de["criteriaset"][d["id"]])
    assert set(en["regdocument"]) == {RG.document_name(d) for d in docs} and all(k == v for kind in ("regrule", "regdocument") for k, v in en[kind].items())
    assert set(en["regrule"]) == {r["rule"] for d in docs for r in d["rules"] if re.search(r"[a-z]", r["rule"])}
    # the numbers of a sentence are the same in both languages (a decimal comma in German)
    for c in [c for c in TX.codes() if c.startswith("reg.")]:
        if c.startswith("reg.force."):
            continue
        a, b = TX.own("en")[c], TX.own("de")[c]
        nums = lambda t: sorted(re.findall(r"\d+(?:\.\d+)?(?= m²)", t))      # noqa: E731
        assert nums(a) == nums(re.sub(r"(\d),(\d)", r"\1.\2", b)), (c, a, b)
    # two wordings of a mix card before 2026-12-22 stand on cards stored then
    assert {c for c in TX.codes() if c.startswith("reg.") and not c.startswith("reg.force.")} - used == {"reg.card.outline.on_top", "reg.card.outline.half"}
    # a sentence of the agent's own, a half of one, no sentence
    for x in ("Every hall has at most 2 m2 of floor per door", "Storage space inside the apartment; and more", "", None, 3):
        assert RG.words_codes(x) == [] and RG.source_codes(x) == []
    assert RG.source_codes("Binding: every flat has a lift") == []


def test_why_a_plan_cannot_be_used_carries_its_code(tmp_path):
    """`jobs.proposal_problem`: each of its sentences with its code (a design's row and a job sheet's plan say it in the
    language shown)."""
    assert TX.say("job.problem.other_apartment", {"pid": "J1/F1-01/A", "a": "F1-01", "apt": "F1-02"}, "en") == "J1/F1-01/A is a plan of F1-01, not of F1-02"
    assert TX.say("job.problem.other_apartment", {"pid": "J1/F1-01/A", "a": "F1-01", "apt": "F1-02"}, "de") == "J1/F1-01/A ist ein Grundriss von F1-01, nicht von F1-02"
    assert TX.say("job.problem.missing", {"pid": "J1/F1-01/A"}, "de") == "J1/F1-01/A existiert nicht"
    assert TX.say("job.problem.no_measures", {"pid": "J1/F1-01/A"}, "de") == "J1/F1-01/A hat keine Kennwerte"
    src = (SRC / "jobs.py").read_text(encoding="utf-8")
    for code in ("job.problem.other_apartment", "job.problem.other_subdivision", "job.problem.missing", "job.problem.no_measures", "refuse.accept.not_done"):
        assert f'"{code}"' in src and code in TX.codes(), code


# ---- the fifth round (2026-12-22) -------------------------------------------------------------------------------------

FIXTURE5 = FIXTURE.with_name("german_leftovers5.json")
BUILDING = {"version": "B2", "fixed": True, "next": "B3", "program": {"floors": 3, "apartmentsPerCore": 4, "corridorWidth": 1.5},
            "types": [{"name": "1r", "share": 30, "min": 27, "target": 33, "max": 40}, {"name": "2r", "share": 70, "min": 40, "target": 52, "max": 60}]}
# the counts of a card and of a group, as `comply.count` words them (its own cases: `test_studio_chat_criteria.py`)
COUNTS = ["Interiors in use: 13 of 13 comply now, 11 of 13 would after this change.",
          "Interiors in use: 1 of 1 comply now, 0 of 1 would after all 16 changes. 12 more are not measured. Archive: 1 of 1,804 interiors would comply.",
          "Interiors in use: 22 of 22 comply now. What they would after all 13 changes is counted by the next run: the change asks for a new measurement of every interior.",
          "Interiors in use: 2 of 2 comply now. What they would after this change is counted by the next run: the change asks for a new measurement of every interior.",
          "Interiors in use: 2 of 2 comply now, 2 of 2 would after this change. 1 more is not measured. The archive has no stored measurements to count.",
          "No interior is in use yet, so nothing is counted for the design.", "The 7 interiors in use have no stored measurements, so their compliance cannot be counted.",
          "What it means for the interiors in use could not be counted (KeyError: 'x').", "No interior is in use yet, so nothing is counted for the design. The archive could not be counted (OSError)."]
# what the page says of a card it applied (web/src/texts/chat.ts `ch...`; the page's test holds the German of the two equal)
DONE = ["Started: Floor, Apartments and Walls. The Run bar shows how far it is.",
        "Building B3 started, a copy of B2, with the change. Floor, Apartments and Walls are empty until they run for it.",
        "Building B3 has the change. Floor runs for it with the next Run.",
        "S3 (G1-12) is the floor plan in use. Apartments and Walls are empty until they run for it.", "S2 is the floor plan in use again, with what was made for it.",
        "J4/F1-02/B is in use for F1-02. Walls is out of date.", "Walls' tolerance is 10 %. Nothing ran: Run makes Walls with it.",
        "The Apartments card has the new settings. Nothing ran: Run makes Apartments with them.", "The criterion is on in the Design Brief.",
        "The criterion is off in the Design Brief.", "The criterion's number is 1.875 m in the Design Brief.", "The table Room types allows this type.",
        "The table Room types no longer allows this type.", "The table Room types has 3.75 in this cell.",
        "1r has 38 / 40 / 42 m². Building B2 started, a copy of B1: Floor, Apartments and Walls are empty until they run for it.",
        "2r has 52 / 57 / 61 m². Floor runs for building B2 with the next Run.", "F1-02 was locked already.", "F1-02 and F1-03 were unlocked already.",
        "Locked: F1-02, F1-03 and F1-04. Ctrl+Z undoes it.", "Unlocked: F1-02. Ctrl+Z undoes it."]


def _brief(folder: Path) -> Path:
    import shutil
    from stc.floorplan import designfiles as DF
    shutil.copytree(DF.master_dir(), folder / "brief")
    return folder


def _checked(monkeypatch, p: Path) -> tuple[list, list]:
    """(one card of every kind and form the chat can offer, as `changecmd` words it; every refusal a card can meet when
    it is pressed): the real functions on the standard's brief, the building, the locks and the settings given."""
    from stc_studio import changecmd as CC
    from stc_studio import locks as LK
    known = {f"F1-0{i}" for i in range(1, 9)}
    monkeypatch.setattr(CC, "building_now", lambda _p: BUILDING)
    monkeypatch.setattr(CC, "kept_keys", lambda _p: ["G1-12"])
    monkeypatch.setattr(CC.PJ, "load", lambda _p: {"subdivisions": [{"id": "S1"}, {"id": "S2"}]})
    monkeypatch.setattr(CC.PJ, "version_of", lambda _s: "B1")
    monkeypatch.setattr(CC.PJ, "accepted_of", lambda _p, _s: {"F1-02": "J2/F1-02/A"})
    monkeypatch.setattr(LK, "locks_of", lambda _p, _s: {"F1-01": {"locked": True}})
    from stc_studio import designs as DS
    monkeypatch.setattr(DS, "fit_of", lambda _p, design, *_a, **_k: {"why": None if design.endswith("B") else "the outline of F1-02 has changed since J3 drew it"})
    src = {"document": "demo_rules.pdf", "rule": "3.2", "words": "Habitable rooms at most 2.0 times as long as wide"}
    good = [{"do": "run", "from": "floor"}, {"do": "run", "from": "apartments"}, {"do": "run", "from": "walls"}, {"do": "run", "steps": "due"},
            {"do": "run", "steps": "due", "stop_after": "apartments"},
            {"do": "building", "storeys": 4}, {"do": "building", "per_core": 5}, {"do": "building", "corridor": 2}, {"do": "building", "mix": {"1r": 40, "2r": 60}},
            {"do": "building", "storeys": 4, "corridor": 1.75, "mix": {"1r": 40, "2r": 60}},
            {"do": "floor_plan", "rank": 1}, {"do": "floor_plan", "id": "S2"}, {"do": "floor_plan", "id": "G1-12"},
            {"do": "option", "apartment": "F1-02", "design": "J4/F1-02/B"},
            {"do": "step_setting", "step": "walls", "tolerance": 10}, {"do": "step_setting", "step": "apartments", "sources": {"generated": True}},
            {"do": "step_setting", "step": "apartments", "sources": {"stretched": False}}, {"do": "step_setting", "step": "apartments", "tries": 9},
            {"do": "step_setting", "step": "apartments", "collect": 3}, {"do": "step_setting", "step": "apartments", "redo_unlocked": True},
            {"do": "step_setting", "step": "apartments", "sources": {"generated": True, "archive": False}, "tries": 9, "collect": 3, "redo_unlocked": True},
            {"do": "criterion", "id": "short-hall", "on": True}, {"do": "criterion", "id": "loggia-entry", "on": False},
            {"do": "criterion", "id": "apartment-living-area", "on": True}, {"do": "criterion", "id": "loggia-largest-area", "on": True},
            {"do": "criterion", "id": "max-elongation", "value": "2.0", "source": src}, {"do": "criterion", "id": "window-habitable", "value": "1.875"},
            {"do": "criterion", "id": "apartment-living-area", "value": "42.5", "number": 2},
            {"do": "room_type", "row": "Bedroom", "column": "min_area", "value": "14"}, {"do": "room_type", "row": "WC", "column": "count", "apartment": "4r", "value": "1"},
            {"do": "room_type", "row": "Loggia", "column": "count", "value": "1"}, {"do": "room_type", "row": "Storage room", "column": "allowed", "value": True},
            {"do": "room_type", "row": "Children's room", "column": "min_width", "apartment": "4r", "value": "2.5"},
            {"do": "room_type", "row": "Loggia", "column": "max_area", "value": "6.25"}, {"do": "room_type", "row": "WC", "column": "count", "value": "0-2"},
            {"do": "mix_area", "type": "1r", "min": 38, "target": 40, "max": 42},
            {"do": "lock", "apartments": ["F1-02", "F1-03"], "locked": True}, {"do": "lock", "apartments": ["F1-01"], "locked": False},
            {"do": "lock", "apartments": sorted(known), "locked": True}]
    cards = []
    for c in good:
        got, why = CC._one(p, c, "S1", known, {"count": 35, "in_use": 3})
        assert why is None, (c, why)
        cards.append(got)
    monkeypatch.setattr(CC, "building_now", lambda _p: dict(BUILDING, fixed=False))
    cards.append(CC._one(p, {"do": "building", "storeys": 4}, "S1", known, None)[0])
    monkeypatch.setattr(CC, "building_now", lambda _p: BUILDING)
    bad = [({"do": "run", "from": "walls"}, None), ({"do": "building", "storeys": 3}, "S1"), ({"do": "building", "mix": {"1r": 50, "3r": 50}}, "S1"),
           ({"do": "floor_plan", "rank": 40}, "S1"), ({"do": "floor_plan", "id": "S1"}, "S1"),
           ({"do": "option", "apartment": "F1-02", "design": "J4/F1-02/B"}, None), ({"do": "option", "apartment": "F9-01", "design": "J4/F9-01/B"}, "S1"),
           ({"do": "option", "apartment": "F1-02", "design": "J2/F1-02/A"}, "S1"), ({"do": "option", "apartment": "F1-02", "design": "J3/F1-02/C"}, "S1"),
           ({"do": "step_setting", "step": "walls", "tolerance": 5}, "S1"), ({"do": "step_setting", "step": "apartments", "tries": 5}, "S1"),
           ({"do": "step_setting", "step": "apartments", "sources": {"archive": False, "stretched": False, "project": False}}, "S1"),
           ({"do": "criterion", "id": "no-line", "on": True}, "S1"), ({"do": "criterion", "id": "max-elongation", "on": True}, "S1"),
           ({"do": "criterion", "id": "short-hall", "on": False}, "S1"), ({"do": "criterion", "id": "max-elongation", "value": "2.5"}, "S1"),
           ({"do": "criterion", "id": "room-one-piece", "value": "2"}, "S1"), ({"do": "criterion", "id": "max-corners", "value": "3"}, "S1"),
           ({"do": "room_type", "row": "Bedroom", "column": "min_area", "value": "9.04"}, "S1"),
           ({"do": "room_type", "row": "Bedroom", "column": "min_area", "apartment": "4r", "value": "9.04"}, "S1"),
           ({"do": "mix_area", "type": "1r", "min": 27, "target": 33, "max": 40}, "S1"),
           ({"do": "lock", "apartments": ["F1-02"], "locked": True}, None), ({"do": "lock", "apartments": ["F9-01", "F9-02"], "locked": True}, "S1"),
           ({"do": "lock", "apartments": ["F1-01"], "locked": True}, "S1"), ({"do": "lock", "apartments": ["F1-02", "F1-03"], "locked": False}, "S1")]
    refused = []
    for c, sid in bad:
        got, why = CC._one(p, c, sid, known, None)
        assert got is None and why, c
        refused.append(why)
    monkeypatch.setattr(CC, "kept_keys", lambda _p: [])
    refused.append(CC._one(p, {"do": "floor_plan", "rank": 1}, "S1", known, None)[1])
    return cards, refused


def _facts(n: int, rooms: list, loggia=None, doors=(), entrance="h") -> dict:
    """Stored facts as `extra_checks` reads them: the rooms (letter, type, area), a loggia (letter, area, entered from)."""
    zones = {"list": {"types": [{"name": "Loggia", "outdoor": True, "counts": False}]},
             "judged": [] if loggia is None else [{"type": "Loggia", "char": loggia[0], "area_m2": loggia[1], "doors": [{"from_type": loggia[2]}]}]}
    return {"meas": {"m": {"rooms": [{"char": c, "type": t, "plan2": {"clear_area_m2": a}} for c, t, a in rooms],
                           "apartment": {"type": f"{n}r", "plan2": {"entrance_room": entrance, "doors": [{"rooms": list(d)} for d in doors], "openings": []}}}},
            "zones": zones, "letters": {}, "brief": {}}


FACTS = {
    "met": _facts(2, [("h", "Corridor", 6), ("a", "Living room", 25), ("b", "Bedroom", 15), ("c", "Bathroom", 6)], ("g", 4.5, "Living room"), ("hb", "hc", "ha")),
    "not": _facts(3, [("h", "Corridor", 6), ("a", "Living room", 40), ("b", "Bedroom", 25), ("c", "Bathroom", 8), ("d", "Children", 12)], ("g", 7.03, "Bedroom"),
                  ("ha", "ab", "bc", "hd")),
    "one": _facts(1, [("h", "Corridor", 4), ("a", "Studio", 28), ("c", "Bathroom", 5)], None, ("ha", "hc")),
}


def _sheet_checks(p: Path) -> dict:
    """The served check of a plan whose job had the studio's five own lines in force: with facts that meet them, with
    facts that do not, of a one-room apartment, and without facts."""
    from stc.floorplan import extra_checks as EX
    from stc_studio import criteria_text as CT
    from stc_studio import sheet as SH
    d = _brief(p / "agent")
    (d / "brief").rename(d / "design")
    f = d / "design" / "criteria.md"
    text = f.read_text(encoding="utf-8")
    for lid in EX.ids():
        text = CT.check_added(text, lid, True)
    f.write_bytes(text.encode("utf-8"))
    left = "no tool knows this line (a line the project added or reworded under a new id); judge it yourself"
    chk = {"valid": True, "target": True, "failures": [], "lines": [
        {"file": "criteria", "id": "programme-rooms", "covered": True, "verdict": "met", "how": "tool", "why": "R1: pass", "tool": "the plan checker"},
        *[{"file": "criteria", "id": lid, "covered": False, "verdict": None, "how": "judgement", "why": left} for lid in EX.ids()],
        {"file": "criteria", "id": "a-line-of-the-project", "covered": False, "verdict": None, "how": "judgement", "why": left}]}
    out = {"stored": chk}
    for k in ("met", "not", "one", "none"):
        own = SH.OwnChecks(p, p)
        own._facts = lambda _pid, _plan, k=k: FACTS.get(k)
        out[k] = SH._check_codes(own.lines_of("J1/F1-01/A", chk, {}))
    return out


def _settings_rows() -> list:
    """Every criteria line with numbers as a compliance table holds it (`limit` the numbers as the line writes them), a
    rule that sets one of several numbers, a zone's rule and a line under another title."""
    from stc.floorplan import designfiles as DF
    from stc.floorplan import extra_checks as EX
    from stc_studio import comply as CP
    lines = [x for x in DF.load(DF.master_dir())["criteria"] if x.get("bold")]
    for lid in EX.ids():
        lines += [x for x in DF.parse("# Criteria\n\n## X\n\n" + EX.file_line(lid), "criteria") if x.get("bold")]
    rows = [{"criterion": x["id"], "name": CP.name_of(x), "limit": ", ".join(x["bold"])} for x in lines]
    rows += [{"criterion": "apartment-living-area", "name": "Apartment living area", "limit": "42.5 m²", "limit_number": 2},
             {"criterion": "sleeping-rooms-off-the-hall", "name": "Bedrooms off the hall", "limit": "1"},
             {"criterion": "apartment-living-area", "name": "Apartment living area", "limit": "42.5 m²"},
             {"criterion": "programme-rooms", "name": "Loggia", "zone": {"id": "loggia", "name": "Loggia"}, "limit": "1"},
             {"criterion": "max-corners", "name": "Few corners", "limit": "6"}]
    return [dict(r, rule=str(i), source="s", checkable=True, failing=[], why=None) for i, r in enumerate(rows, 1)]


def _fifth_round(monkeypatch, p: Path) -> dict:
    """The fifth round's answers as the page gets them: every kind of change card, what happened to one and why one could
    not be applied, the counts, a compliance table's numbers, the Check tab with the studio's own checks, a shaft tag."""
    from stc_studio import changecmd as CC
    from stc_studio import changewords as CGW
    from stc_studio import comply as CP
    from stc_studio import texts as T
    checked, refused = _checked(monkeypatch, _brief(p / "p"))
    cards = [CC.card_of(c, i) for i, c in enumerate(checked, 1)]
    done = [dict(cards[0], id=100 + i, state="applied", outcome=w) for i, w in enumerate(DONE)]
    failed = [dict(cards[0], id=200 + i, state="failed", outcome=w) for i, w in enumerate(refused + [
        "the Run button would run Floor, Apartments and Walls now, not Apartments and Walls alone: the steps have changed since this card was made",
        "the change could not be checked: KeyError('x')", "It could not be applied."])]
    failed.append(dict(cards[0], id=300, state="applying", started=0.0, outcome=None))
    counts = [CGW.with_count({"type": "change_group", "id": 1, "title": "demo_rules.pdf", "cards": [1], "count": {"words": w}}) for w in COUNTS]
    rows = _settings_rows()
    table = {"type": "compliance", "id": 1, "document": "demo_rules.pdf", "rules": rows, "apartments": {}, "all": {}}
    return {"stored": cards, "cards": [CC.view(c) for c in cards], "done": [CC.view(c) for c in done], "failed": [CC.view(c) for c in failed], "refused": refused,
            "counts": counts, "stored_table": table, "table": CP.text_codes(table), "checks": _sheet_checks(p / "job"),
            "shaft_tag": T.message_of(T.soft("needs 2", "shafts.own", n=2))}


def _served(got: dict) -> dict:
    """What of `_fifth_round` a page gets: the page's fixture (the stored records and the raw refusals left out)."""
    return {k: v for k, v in got.items() if k not in ("stored", "refused", "stored_table")}


def test_the_fifth_rounds_words_carry_codes_and_the_pages_fixture_is_what_the_server_gives(monkeypatch, tmp_path):
    got = _fifth_round(monkeypatch, tmp_path)
    de = lambda ms, sep=" ": sep.join(TX.say(m["code"], m["params"], "de") for m in ms)      # noqa: E731
    # every word of the studio's on every kind of card has a code; the stored card is untouched and stays English
    for c, stored in zip(got["cards"], got["stored"]):
        assert not [k for k in stored if k.endswith(("_code", "_codes"))]
        assert {k: v for k, v in c.items() if not k.endswith(("_code", "_codes")) and k != "source"} == {k: v for k, v in stored.items() if k != "source"}
        assert c["title_code"] and c["words_codes"] and c["effect_codes"], c["title"]
        assert " ".join(m["text"] for m in c["words_codes"]) == c["words"] and " ".join(m["text"] for m in c["effect_codes"]) == c["effect"]
        for k in ("name", "before", "after"):
            if k in c:
                assert c[f"{k}_code"]["text"] == c[k] and (c[f"{k}_code"]["code"] or re.match(r"\d", c[k])), c[k]
        assert "{" not in de([c["title_code"], *c["words_codes"], *c["effect_codes"]])
    by = {c["title"]: c for c in got["cards"]}
    wc = by["WC, number in 4 room apartments: 0-1 to 1"]
    assert de([wc["name_code"]]) == "WC, Anzahl in 4-Zimmer-Wohnungen" and de([wc["before_code"]]) == "höchstens 1"
    assert de([by["Storage room, may be drawn: no to yes"]["name_code"]]) == "Abstellraum, darf gezeichnet werden"
    assert de(by["Change Apartments' settings"]["words_codes"]) == (
        "Ändert auf der Karte Wohnungen: „Archiv wie gezeichnet“ deaktiviert; „Layout Generator“ aktiviert; Höchstzahl der Versuche je Wohnung von 5 auf 9; "
        "zu sammelnde Grundrisse von 1 auf 3; „Auch nicht gesperrte Wohnungen neu berechnen“ aktiviert.")
    assert de(by["Change the building's programme"]["words_codes"]) == (
        "Ändert das Programm der Entwurfsvorgaben: Geschosse von 3 auf 4; Flurbreite von 1,5 auf 1,75 m; Wohnungsmix 1 Zi. 40 %, 2 Zi. 60 %.")
    assert de([by["Lock F1-02 and F1-03"]["title_code"]]) == "F1-02 und F1-03 sperren"
    # what happened, why not (for a reader: without the command's name and what the agent should write instead), the counts
    assert all(c["outcome_code"]["text"] == c["outcome"] for c in got["done"])
    for c in got["failed"]:
        assert c["outcome_code"] and c["outcome_code"]["text"] == c["outcome"], c["outcome"]
        assert not re.match(r"[a-z_]+: ", c["outcome"]) and "{" not in c["outcome"] and "from: \"" not in c["outcome"], c["outcome"]
    out = {c["outcome"]: de([c["outcome_code"]]) for c in got["failed"]}
    assert out['"No elongated habitable rooms" is on already'] == "das Kriterium „Keine lang gestreckten Aufenthaltsräume“ ist bereits aktiv"
    assert out["J3/F1-02/C cannot be put in use: the outline of F1-02 has changed since J3 drew it"].startswith("J3/F1-02/C lässt sich nicht einsetzen: ")
    for g in got["counts"]:
        c = g["count"]
        assert c["words_codes"] and " ".join(m["text"] for m in c["words_codes"]) == c["words"]
    assert de(got["counts"][1]["count"]["words_codes"]) == ("Eingesetzte Grundrisse: Jetzt erfüllt 1 von 1 die Kriterien, nach allen 16 Änderungen 0 von 1. "
                                                           "12 weitere sind nicht gemessen. Archiv: Danach erfüllt 1 von 1804 Grundrissen die Kriterien.")
    # the compliance table: every line of the standard and of the studio's own checks says what its number means
    rows = got["table"]["rules"]
    said = {r["criterion"]: de(r["limit_codes"]) for r in rows[:-5]}
    assert all(said.values()) and [r["limit"] for r in rows[:-5]] == [r["limit"] for r in got["stored_table"]["rules"][:-5]]
    assert said["furniture-quality-threshold"] == "mindestens 90 Punkte" and said["sleeping-rooms-off-the-hall"] == "ohne Ausnahme"
    assert said["sanitary-rooms-off-the-hall"] == "ab 2 Zimmern"
    assert said["apartment-living-area"] == "mindestens 35 m², höchstens 40 / 55 / 75 / 90 / 105 m² bei 1 bis 5 Zimmern"
    assert [de(r["limit_codes"]) for r in rows[-5:]] == ["höchstens 42,5 m² bei 1 Zimmer", "höchstens 1 Ausnahme", "", "", ""] and rows[-2]["limit"] is None
    # the Check tab: the studio's own verdict and words, named as its own; the stored check and the other lines as they were
    checks = got["checks"]
    own = {k: {ln["id"]: ln for ln in checks[k]["lines"] if ln.get("by") == "studio"} for k in ("met", "not", "one", "none")}
    assert all(set(x) == {"apartment-living-area", "no-walk-through-bedroom", "sanitary-rooms-off-the-hall", "loggia-off-living-room-or-studio", "loggia-largest-area"} for x in own.values())
    assert not any("by" in ln for ln in checks["stored"]["lines"]) and all(ln["verdict"] is None for ln in checks["stored"]["lines"][1:])
    assert {v["verdict"] for v in own["met"].values()} == {"met"} and {v["verdict"] for v in own["not"].values()} == {"not met"} and {v["verdict"] for v in own["none"].values()} == {"not measured"}
    for k in own:
        assert (checks[k]["valid"], checks[k]["target"]) == (True, True) and checks[k]["lines"][-1]["verdict"] is None
        assert all(m["code"] for ln in own[k].values() for m in ln["why_codes"]), own[k]
    assert de(own["met"]["apartment-living-area"]["why_codes"]) == ("Wohnfläche 54,25 m² (Loggia mit 4,5 m² zur Hälfte angerechnet), zulässig sind 35 bis 57,25 m² "
                                                                   "(55 m² und 2,25 m² angerechnete Loggiafläche)")
    assert de(own["not"]["loggia-largest-area"]["why_codes"]) == "Loggia „g“ mit 7,03 m², Höchstwert 6,25 m² für 3 Zimmer"
    assert de(own["not"]["no-walk-through-bedroom"]["why_codes"]) == "Bad „c“ ist nur durch Schlafzimmer „b“ erreichbar"
    assert FIXTURE5.read_text(encoding="utf-8") == _fixture_text(_served(got)), f"{FIXTURE5.name} is not what the server gives: write it anew (write_fixture)"


def test_every_sentence_of_a_card_stands_in_the_code_that_words_it():
    """The templates of the words the test above gives as written (the counts, the refusals of a card's state) against
    their sources: a wording changed in `comply.count` or `changecmd.py` without its template fails here, and not
    silently as English on a German page. The cards' own words come from the real functions above; what the page says
    of an applied card is held by the page's test (tests/germanLeftovers5.test.ts)."""
    text = re.sub(r'["\']\s*\n\s*(?:\+\s*)?f?["\']', "", "\n".join((SRC / f).read_text(encoding="utf-8") for f in (
        "changecmd.py", "comply.py", "criteria_text.py", "chat.py"))).replace('\\"', '"')
    en, missing = TX.own("en"), []
    for c in [c for c in en if c.startswith(("change.count.", "refuse.change.", "change.no.failed", "change.no.page_gone", "change.no.not_checked"))]:
        # ("this change" and "all 3 changes" are put in by the code)
        longest = max(re.sub(r"\{[^{}]*\}|this change|all \{n\} changes| changes", "\x00", en[c]).split("\x00"), key=len).strip(" .,:;\"")
        if longest not in text:
            missing.append((c, longest))
    assert missing == [], missing
    # the names a card's sentences read through: the steps, the sources and the table's headings are the code's own
    from stc_studio import changecmd as CC
    from stc.floorplan import roomtypes as RT
    names = TX.names("en")
    assert set(names["step"]) == set(CC.STEP_NAMES.values()) and set(names["stepsource"]) == set(CC.SOURCE_NAMES.values())
    assert {f"{w} ({RT.SIZE_UNIT[k]})" for k, w in RT.SIZE_WORDS.items()} <= set(names["cellheading"])


def test_a_failed_card_keeps_the_english_for_the_agent_and_the_german_beside_it():
    from stc_studio import changecmd as CC
    card = {"id": 1, "title": "t", "state": "open"}
    assert CC.act_state(card, "start", now=1.0) is None
    assert CC.act_state(card, "failed", "a run is going", now=2.0, words_de="ein Durchlauf läuft") is None
    assert (card["outcome"], card["outcome_de"]) == ("a run is going", "ein Durchlauf läuft") and "a run is going" in CC.event_of(card)
    assert CC.act_state(card, "start", now=3.0) is None and "outcome_de" not in card
    assert W.refusal(CC.act_state(card, "start", now=4.0)).code == "refuse.change.applying"


def test_the_sheets_own_checks_measure_nothing_and_leave_a_check_alone_that_has_none_of_their_lines(monkeypatch, tmp_path):
    """`sheet.OwnChecks`: a check without the studio's lines is given back as it is, the store is not asked; with them the
    stored facts alone are read, and a plan the store does not know says so."""
    from stc_studio import candidates as C
    from stc_studio import jobs as J
    from stc_studio import sheet as SH
    asked = []
    monkeypatch.setattr(C, "stored_facts", lambda *a: asked.append(a[2]) or None)
    monkeypatch.setattr(J, "plan_brief", lambda _p, _pid: {"id": "b"})
    monkeypatch.setattr(C, "measure_facts", None, raising=False)
    own = SH.OwnChecks(tmp_path, tmp_path)
    plain = {"valid": True, "lines": [{"file": "criteria", "id": "programme-rooms", "verdict": "met", "why": "R1: pass"}]}
    assert own.lines_of("J1/F1-01/A", plain, {"rows": []}) is plain and own.lines_of("J1/F1-01/A", None, None) is None and asked == []
    d = _brief(tmp_path / "agent")
    (d / "brief").rename(d / "design")
    from stc_studio import criteria_text as CT
    f = d / "design" / "criteria.md"
    f.write_bytes(CT.check_added(f.read_text(encoding="utf-8"), "loggia-largest-area", True).encode("utf-8"))
    before = {x: x.read_bytes() for x in tmp_path.rglob("*") if x.is_file()}
    chk = {"valid": True, "target": False, "lines": [{"file": "criteria", "id": "loggia-largest-area", "verdict": None, "how": "judgement", "why": "judge it yourself"}]}
    got = own.lines_of("J1/F1-01/A", chk, {"rows": []})
    assert asked == [{"rows": []}] and got["lines"][0]["verdict"] == "not measured" and got["lines"][0]["why"] == SH.NO_FACTS and got["lines"][0]["by"] == "studio"
    assert (got["valid"], got["target"]) == (True, False) and chk["lines"][0]["verdict"] is None
    assert {x: x.read_bytes() for x in tmp_path.rglob("*") if x.is_file()} == before


# ---- the sixth round (2026-12-22) -------------------------------------------------------------------------------------

FIXTURE6 = FIXTURE.with_name("german_leftovers6.json")
# a plan's measures as the tools store them (parts of a real plan with a loggia: its rooms are told apart by the measures' keys)
MEASURED = {"measures": {
    "apartment-type-drawn": {"rooms": 5, "type": "5r", "same_as_briefed": True}, "net-floor-area": {"area_m2": 86.251},
    "room-area": {"apartment_m2": 86.251, "rooms": {"b": 11.398, "c": 15.562, "e": 10.324}, "types": {"b": "Children", "c": "Living room", "e": "Corridor"}},
    "room-width": {"b": {"rectangle_m": [2.35, 4.85], "clear_width_m": 2.35}, "e": {"rectangle_m": [4.85, 5.55], "clear_width_m": 1.1}},
    "door-tree": {"entrance_room": "e", "entered_from": {"b": "e", "c": "e", "e": "entrance"}},
    "door-depth": {"shallowest_sleeping_room": 2, "every_sleeping_room_deeper_than_living": True, "depth": {"b": 2, "c": 1, "e": 1}},
    "open-hall": {"halls": {"e": {"open_to": {"c": 2.5}, "open_m": 2.5}}, "count": 1, "halls_open_to_day_rooms": ["e"], "open_m": 2.5},
    "size-relations": {"largest_sleeping_room_to_living": 0.927, "kitchen_to_living": 0.416, "living_share": 0.18, "kitchen_share": 0.075, "wet_share": 0.077}},
    "not_applicable": {"north-only-rooms": "the brief lacks orientation"}, "not_computed": {"apartment-furniture-score": "the furniture program did not run"}}
FLAGS = ["the wall between Children 2 and Storage room ends in W85", "the wall between F1-02 and a core ends in W3", "the wall between the hall and F1-02 ends in W3",
         "a free-standing wall in Living room ends in W4", "W91 lies in front of the loggia, which is open: it lights no room",
         "W7 lies behind the gable bracing (a steel diagonal in front of it)", "W7 lies on the wall between the loggia of F1-02 and F1-03",
         "W7 lies on the wall between the loggia of F1-02 and a core",
         "a door to the loggia of F1-04 takes part of W33: it is cut back to the part beside the door, or removed, when the plan is saved",
         "Bedroom has no window", "Bedroom has 0.80 m² of window for 14.43 m² of floor, less than one eighth"]


def _sixth_round() -> dict:
    from stc.floorplan import designfiles as DF
    from stc.floorplan import drawing as SD
    from stc_studio import measures_now as MN
    from stc_studio import seams as SM
    from stc_studio import sheet as SH
    from stc_studio import words as WD
    files = DF.load(DF.master_dir())
    files["measures"] = [x for x in files["measures"] if any(x["id"] in MEASURED[k] for k in MEASURED)]
    rows = SD.measure_rows(files, MEASURED, SD.measure_room_names(None, MEASURED, []))
    note = SH.T.beside({"state": "again", "words": SH.T.coded(MN.AGAIN, "measure.again")}, "words")
    concept = "Placed unchanged from the archive by the fill F1. No interior complies for this apartment: this is the nearest one, and it does not comply."
    strategy = "The fill F1 placed 22 interiors chosen by the structure engine among the complying ones. Beside each, up to 2 more of its complying interiors are offered as options."
    return {"measures": rows, "note": note, "flags": [SM._flag("windows", {"words": w, "tone": "info"}) for w in FLAGS],
            "design": {"outcome": "plan", "concept": concept, "strategy": strategy},
            "design_codes": {"concept": WD.codes_of(WD.concept(concept)), "strategy": WD.codes_of(WD.summary(strategy))},
            "done": {"what": concept, "what_codes": WD.codes_of(SH._studio_words(concept))}}


def test_the_sixth_rounds_words_carry_codes_and_the_pages_fixture_is_what_the_server_gives(monkeypatch):
    """The German leftovers, sixth round (2026-12-22): the values of the job sheet's Measures tab and its note, what the
    studio says of a plan's windows, the design report's words the studio wrote itself, and the line over the criteria."""
    monkeypatch.setenv("STC_TEXT_STRICT", "1")
    got = _sixth_round()
    de = lambda m: TX.say(m["code"], m["params"], "de")      # noqa: E731
    for r in got["measures"]:
        assert r["value_code"]["code"] and r["value_code"]["text"] == r["value"], r["id"]
        assert not r["detail"] or r["detail_code"]["code"] and r["detail_code"]["text"] == r["detail"], r["id"]
    by = {r["id"]: r for r in got["measures"]}
    assert de(by["room-area"]["detail_code"]) == "Kinderzimmer (b): 11,398 m²; Wohnzimmer (c): 15,562 m²; Flur (e): 10,324 m²"
    assert de(by["open-hall"]["value_code"]) == "1 von 1 Flur zum Tagbereich offen, Öffnungen von insgesamt 2,50 m"
    assert de(by["north-only-rooms"]["value_code"]) == "in den Vorgaben fehlt: Ausrichtung"
    assert de(got["note"]["words_code"]) == "Mit den aktuellen Werkzeugen neu gemessen."
    assert all(f["words"] == w and f["words_code"]["text"] == w for f, w in zip(got["flags"], FLAGS))
    assert "words_code" not in __import__("stc_studio.seams", fromlist=["x"])._flag("example", "words of another part")
    assert de(got["flags"][1]["words_code"]) == "die Wand zwischen F1-02 und einem Kern endet in W3"
    assert de(got["flags"][-1]["words_code"]) == "Schlafzimmer hat 0,80 m² Fensterfläche bei 14,43 m² Grundfläche, weniger als ein Achtel"
    assert all(m["code"] for k in ("concept", "strategy") for m in got["design_codes"][k]) and all(m["code"] for m in got["done"]["what_codes"])
    # every flag the source words has its row
    src = (SRC / "window_flags.py").read_text(encoding="utf-8")
    for piece in ("the wall between {", "a free-standing wall in {", " lies in front of the loggia, which is open: it lights no room", " lies behind the gable bracing (a steel diagonal in front of it)",
                  " lies on the wall between the loggia of {apt} and {", "a door to the loggia of {apt} takes part of {wid}: it is cut back to the part beside the door, ", " has no window",
                  " m² of floor, less than one eighth"):
        assert piece in src, piece
    assert src.count("flag(\"") == 9, "a flag was added or taken out: name it in words.flag"
    assert FIXTURE6.read_text(encoding="utf-8") == _fixture_text(got), f"{FIXTURE6.name} is not what the server gives: write it anew (write_fixture)"


def test_the_line_over_the_criteria_carries_its_code(monkeypatch):
    from stc_studio import criteria_checks as CC
    monkeypatch.setenv("STC_TEXT_STRICT", "1")
    monkeypatch.setattr(CC, "unchecked_lines", lambda _p: [])
    st = {"archive": {"state": "done", "complies": 38, "interiors": 1804}}
    monkeypatch.setattr(CC, "read_state", lambda _p: st)
    got = CC.criteria_state("p")
    assert got["words"] == "Criteria changed: 38 of 1,804 archive interiors comply" and got["words_code"]["code"] == "criteria.changed"
    assert TX.say("criteria.changed", got["words_code"]["params"], "de") == "Kriterien geändert: 38 von 1804 Grundrissen des Archivs erfüllen sie"
    st["archive"] = {"state": "checking"}
    assert CC.criteria_state("p")["words_code"]["code"] == "criteria.changed.checking"
    st["archive"] = {"state": "off"}
    assert "words" not in CC.criteria_state("p") and "words_code" not in CC.criteria_state("p")


def test_a_runs_own_warnings_carry_their_codes_in_a_log_written_earlier_too():
    from stc_studio import fill as F
    from stc_studio import words as WD
    de = lambda w: TX.say(WD.fill_warning(w).code, WD.fill_warning(w).params, "de")      # noqa: E731
    redone = "21 interiors no longer complied with the criteria: 18 replaced, 0 left empty, 3 kept as the nearest there is"
    assert de(redone) == "21 Grundrisse erfüllten die Kriterien nicht mehr: 18 ersetzt, 0 ohne Ersatz herausgenommen, 3 als nächstliegende beibehalten"
    assert de("1 interior no longer complied with the criteria: 1 replaced, 0 left empty") == "1 Grundriss erfüllte die Kriterien nicht mehr: 1 ersetzt, 0 ohne Ersatz herausgenommen"
    assert de("F1-02 is locked and does not comply (Bathrooms off the hall, Largest loggia): it stays as it is") == \
        "F1-02 ist gesperrt und erfüllt die Kriterien nicht (Bäder vom Flur aus, Größte Loggia): Der Grundriss bleibt, wie er ist"
    assert de("F1-02 is locked and does not comply (Bathrooms off the hall, Largest loggia, A line of ours and 2 more): it stays as it is").endswith(
        "(Bäder vom Flur aus, Größte Loggia, A line of ours und 2 weitere): Der Grundriss bleibt, wie er ist")
    assert de("F2-01 has a generated layout that breaks R2, R3") == "F2-01 hat einen generierten Grundriss, der die Kriterien verletzt: R2, R3"
    assert type(WD.fill_warning("another warning")) is str
    kept = {"text": "a", "code": "fill.warn.reloop_cut", "params": {}}
    log = {"run": "F1", "warnings": ["a", redone, "a note of the engine"], "warnings_codes": [kept, {"text": redone, "code": None, "params": {}}, None]}
    got = F._with_codes(log)
    assert [c["code"] for c in got["warnings_codes"]] == ["fill.warn.reloop_cut", "fill.warn.redone.kept", None] and log["warnings_codes"][1]["code"] is None
    assert F._with_codes({"run": None}) == {"run": None}
    src = (SRC / "fill.py").read_text(encoding="utf-8")
    for piece in (" no longer complied with the criteria: {n_new} replaced, ", " kept as the nearest there is", " is locked and does not comply ({f['words']}): it stays as it is", " has a generated layout that breaks "):
        assert piece in src, piece
