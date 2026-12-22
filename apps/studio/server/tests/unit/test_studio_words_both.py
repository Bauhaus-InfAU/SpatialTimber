"""Words the page makes and the project keeps, in both languages (2026-12-18, after the language switch): the
English is the record (the agent reads it, an English page shows it), the German stands beside it for a German page.

- a change card's outcome: `outcome` English, `outcome_de` German (`changecmd.act_state`, route `change_card`);
- a step of the architect's own edit: `words` English, `words_de` German (`edits.json`, `sheet.edit_inputs`).
"""
import json

from stc_studio import changecmd as CC
from stc_studio import sheet as SH


def _card():
    return {"type": "change", "id": 1, "title": "Walls 10 %", "state": "open", "outcome": None}


def test_an_applied_card_keeps_the_english_and_the_german_beside_it():
    c = _card()
    assert CC.act_state(c, "start") is None
    assert CC.act_state(c, "applied", "Walls allows 10 % from now on.", words_de="Wände lässt ab jetzt  10 % zu.") is None
    assert c["outcome"] == "Walls allows 10 % from now on."
    assert c["outcome_de"] == "Wände lässt ab jetzt 10 % zu."
    v = CC.view(c)
    assert (v["outcome"], v["outcome_de"]) == (c["outcome"], c["outcome_de"])
    # the agent reads the English
    assert CC.event_of(c) == 'The architect applied the card "Walls 10 %": Walls allows 10 % from now on.'


def test_a_page_that_sends_one_sentence_is_kept_as_before():
    c = _card()
    CC.act_state(c, "start")
    assert CC.act_state(c, "applied", "Set.") is None
    assert c["outcome"] == "Set." and "outcome_de" not in c
    c2 = _card()
    CC.act_state(c2, "start")
    CC.act_state(c2, "applied", "", words_de="Erledigt.")
    assert c2["outcome"] == "Done." and "outcome_de" not in c2      # no German beside the server's own word
    c3 = _card()
    CC.act_state(c3, "start")
    CC.act_state(c3, "applied", "Set.", words_de=7)
    assert "outcome_de" not in c3


def test_the_german_is_of_the_outcome_beside_it_and_goes_when_the_card_is_tried_again_or_put_aside():
    c = _card()
    CC.act_state(c, "start")
    CC.act_state(c, "failed", "It did not fit.", words_de="Es passte nicht.")
    # since 2026-12-22 a reason has both languages too: the agent reads the English, a German page shows the German
    assert (c["outcome"], c["outcome_de"]) == ("It did not fit.", "Es passte nicht.") and "It did not fit" in CC.event_of(c)
    CC.act_state(c, "start")
    assert "outcome_de" not in c
    c["outcome_de"] = "alt"
    CC.act_state(c, "failed", "A refusal without its German.")      # an older German never stands beside a newer English
    assert c["outcome"] == "A refusal without its German." and "outcome_de" not in c
    CC.act_state(c, "start")
    CC.act_state(c, "applied", "Set.", words_de="Gesetzt.")
    assert c["outcome_de"] == "Gesetzt."
    c.update(state="open")
    CC.act_state(c, "dismiss")
    assert c["outcome"] is None and "outcome_de" not in c


def test_the_sheet_gives_a_steps_german_beside_its_words(tmp_path):
    steps = [{"op": "move", "t": "2026-12-18T10:00:00", "words": "the wall between the hall and the living moved 1 step (0.625 m)",
              "words_de": "Wand zwischen Flur und Wohnzimmer um 1 Schritt (0,625 m) verschoben"},
             {"op": "split", "words": "Wand geteilt"},                 # stamped before 2026-12-18 on a German page
             {"op": "retype", "words_de": ""},
             "not a step"]
    (tmp_path / "edits.json").write_text(json.dumps({"from": "D1", "from_variant": "A", "note": "", "steps": steps}), encoding="utf-8")
    e = SH.edit_inputs(tmp_path)
    assert e["steps"] == [
        {"n": 1, "op": "move", "words": steps[0]["words"], "t": "2026-12-18T10:00:00", "words_de": steps[0]["words_de"]},
        {"n": 2, "op": "split", "words": "Wand geteilt", "t": None},
        {"n": 3, "op": "retype", "words": "retype", "t": None},
    ]
