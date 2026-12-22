"""The edit card's problem words in Python (H094, `stc_studio.problem_words`): on the golden file the page's
test words (`apps/studio/web/tests/fixtures/edit/problems.json`, kept current by `test_studio_problems.py`), the
lines `apps/studio/web/tests/editor/card.test.ts` expects, word for word, so an agent's `tools/try.py` and the architect's edit
card name a problem alike. Numbers as the page writes them (`toFixed(1)` half up, `Math.round`)."""
from __future__ import annotations

import json

import pytest

from stc import config
from stc_studio import problem_words as PW

GOLDEN = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "edit" / "problems.json"


@pytest.fixture(scope="module")
def cases():
    return json.loads(GOLDEN.read_text(encoding="utf-8"))


def k(cases, what):
    """The golden's case `what` (its key without the apartment id: the dense plan's apartment is picked by its outline,
    `editor_fixture.DENSE`, the rich one by its frame, `edit_fixture.picks`)."""
    return next(c for c in cases if c.split(" ", 1)[1] == what)


def lines(cases, c):
    return PW.problem_lines(cases[c]["check"], PW.shown_names(cases[c]["plan"]))


def texts(cases, c):
    return [p["text"] for p in lines(cases, c)]


def test_the_room_as_the_canvas_names_it_what_is_wrong_and_the_numbers_most_specific_first(cases):
    assert [(p["room"], p["text"], p["title"]) for p in lines(cases, k(cases, "dense"))] == [
        # inside the walls since AP49 (H127), against the minimums less the wall allowance since AP50 (H132): 9.04 and 7.16
        # m2, worded to one decimal; the WC's 2.585 m2 and every width meet theirs, as on the centre lines
        ("d", "Bedroom 2: 8.5 m², at least 9.0 m²", "Minimum room areas"),
        ("c", "Child: 7.0 m², at least 7.2 m²", "Minimum room areas"),
        ("c", "Child: no window, it has no facade; at least 1.25 m of facade", "Window in every habitable room"),
        # one furniture line since IN29, titled Furniture score (before: Minimum furniture score and Furniture quality
        # threshold); under the furniture set in force (IN46, IN47) Bedroom 2 takes its bed (before: no place for Bed) and
        # the score is 74.7 (before: 68.4, lowest rooms Child 30, Bedroom 2 34, Living 50)
        # R4: on T2-core the dense plan lies on a 4r outline 22 cells wide (before R4: 19): the Living lacks its Sofa
        # (before: Dining), a Child is missing for the type, the score is 77.1 (before 74.7); pinned from one run, reviewed
        # furnisher-8b81e91 (fallback rules for the living room): the Living is furnished with a smaller sofa group, so
        # its line is gone and the score is 85.7 (before: no place for Sofa, 77.1, lowest rooms Child 30, Living 50, WC 50)
        ("w", "WC: the furniture does not fit: no place for Sinc", "Furniture score"),
        ("c", "Child: the furniture does not fit: no place for Bed", "Furniture score"),
        (None, "The entrance is 3 cell sides wide (1.88 m), at most 2 (1.25 m)", "Entrance position and width"),
        (None, "A Child is missing for the apartment type", "Rooms of the apartment type"),
        (None, "More rooms than the apartment type has: Bedroom, Hall and WC", "Rooms of the apartment type"),
        ("c", "Furniture score 85.7, the threshold is 90: lowest rooms Child 30, WC 50, Bedroom 2 83", "Furniture score"),
        # H211 (IN48, IN49): the line Living room without a dining table left the master again (H208 named it here by its
        # own title, as it shared D1a 3 with the furniture score)
    ]
    titles = {p["title"] for p in lines(cases, k(cases, "dense"))}
    assert all(f["title"] in titles for f in cases[k(cases, "dense")]["check"]["failed"])


def test_the_furniture_narrow_rooms_doors_and_the_entrance_as_the_card_says_them(cases):
    t = texts(cases, k(cases, "living room small"))
    assert "Living: the furniture does not fit: no place for Sofa and Dining" in t
    # the furniture set in force (IN46, IN47): 80.4 on T2-core (before R4: 78.4) and Bedroom 2 furnished (before: 72.0, lowest
    # rooms Living 0, Child 30, Bedroom 2 34)
    assert "Furniture score 80.4, the threshold is 90: lowest rooms Living 0, Child 30, WC 50" in t
    assert next(p for p in lines(cases, k(cases, "living room small")) if p["text"].startswith("Furniture score"))["room"] == "l"
    assert t.index("Living: 6.5 m², at least 14.7 m²") < t.index("Furniture score 80.4, the threshold is 90: lowest rooms Living 0, Child 30, WC 50")
    n = texts(cases, k(cases, "bedroom narrow"))
    for x in ("Bedroom 2: 1.1 m wide, at least 2.35 m", "Bedroom 2: 4.0 m², at least 9.0 m²", "Bedroom 2: 3.3 times as long as wide, at most 2.5"):
        assert x in n, x
    assert [p["text"] for p in lines(cases, k(cases, "WC without door")) if p["room"] == "w"] == \
        ["WC: cannot be reached from the entrance, no door or opening leads to it", "WC: not reachable from the entrance"]
    ent = next(p for p in lines(cases, k(cases, "entrance into a WC")) if p["text"].startswith("The entrance opens"))
    assert (ent["room"], ent["text"], ent["title"]) == ("x", "The entrance opens into the WC 2; it must open into the Hall, Living or Studio",
                                                        "Room behind the entrance")
    assert "More rooms than the apartment type has: Bedroom, Hall and 2 WC" in texts(cases, k(cases, "entrance into a WC"))
    h = texts(cases, k(cases, "holes"))
    for x in ("WC: in 2 pieces, it must be one", "Living: 2 holes and 1 pinch point, none allowed", "WC: 1 pinch point, none allowed",
              "WC: 0.48 m wide, at least 1.1 m", "A Bedroom is missing for the apartment type",
              "Exactly one kitchen (Kitchen or Open kitchen), the plan has 0"):
        assert x in h, x
    r = texts(cases, k(cases, "rich"))
    for x in ("The door from the Bedroom into the Bath: 1 cell side wide (0.63 m), it must be 2 (1.25 m)",
              "The door from the Living into the Bedroom: 1 cell side wide (0.63 m), it must be 2 (1.25 m)",
              "The opening between the Living and the Kitchen: 0.63 m wide, at least 1.25 m",
              "Bath: cannot be reached from the entrance, no door or opening leads to it",
              "Bath: the furniture does not fit: no place for Toilet and Sinc", "The entrance opens into a kitchen (the Kitchen), never allowed"):
        assert x in r, x


def test_a_room_the_plan_no_longer_has_by_its_type_and_the_fallbacks(cases):
    assert PW.problem_lines(cases[k(cases, "dense")]["check"], lambda ch: None)[0]["text"] == "Bedroom: 8.5 m², at least 9.0 m²"
    for c, x in cases.items():
        for p in lines(cases, c):
            assert p["room"] is None or p["room"] in x["plan"]["legend"], (c, p)
    odd = {"rule": "R99", "title": "a rule the card does not know", "room": None, "text": "R99 v1 (a rule the card does not know)", "failed": []}
    check = {"valid": False, "target_met": False,
             "failed": [{"id": "odd", "title": "An odd line", "why": "R99: fail", "rules": ["R99"]},
                        {"id": "loggia", "title": "Loggia in larger apartments", "why": "the plan has no zone of the type 'Loggia'", "rules": ["ZONE"]},
                        {"id": "n", "title": "No details", "why": "R7: fail", "rules": ["R7"]}],
             "failures": [odd, {"rule": "R2", "title": "minimum area per room type", "room": "b", "room_type": "Bedroom", "value": None,
                                "param": None, "text": "R2 v1 (minimum area per room type) room 'b' (Bedroom)"}],
             "furnisher": None}
    got = [(p["text"], p["title"], p["room"]) for p in PW.problem_lines(check, lambda ch: "Bedroom 1" if ch == "b" else None)]
    assert got == [("A rule the card does not know (R99 v1 (a rule the card does not know))", "An odd line", None),
                   ("Bedroom 1: Minimum area per room type (R2 v1 (minimum area per room type) room 'b' (Bedroom))", None, "b"),
                   ("Loggia in larger apartments: the plan has no zone of the type 'Loggia'", None, None),
                   ("No details", None, None)]
    assert PW.problem_lines(None, lambda ch: None) == []
    assert PW.problem_lines({"failed": [{"title": "Old line"}]}, lambda ch: None) == [{"text": "Old line", "room": None, "title": None}]


def test_numbers_as_the_page_writes_them():
    assert [PW.a1(x) for x in (9.375, 10, 10.0, 6.25, 0.05, 7.8125)] == ["9.4", "10", "10", "6.3", "0.1", "7.8"]
    assert [PW.mm(x) for x in (1.875, 2.5, 0.625, 10.0, 0.3125)] == ["1.88", "2.5", "0.63", "10", "0.31"]
    assert PW.room_short("Living room") == "Living" and PW.room_short("Children") == "Child" and PW.room_short("Corridor") == "Hall"
    plan = {"legend": {"l": "Living room", "b": "Bedroom", "c": "Bedroom", "h": "Corridor"}, "grid": ["#lb", "hc."]}
    assert PW.room_names(plan) == {"l": "Living room", "b": "Bedroom 1", "c": "Bedroom 2", "h": "Corridor"}
    assert PW.verdict_words({"valid": False, "failed": [1, 2]}) == "Not valid: 2 lines not met"
    assert PW.verdict_words({"valid": True, "target_met": True, "failed": []}) == "Valid, target met"

def test_a_failed_line_sharing_its_rule_with_another_is_named_by_its_own_title():
    """H208's repair, kept by H211 without the dining table line that showed it: two failed lines on one rule; the rule's
    words carry the first line's title, the second line is named by its own (every line not met is explained, H094)."""
    chk = {"failed": [{"id": "furniture-quality-threshold", "title": "Furniture score", "rules": ["D1a"], "why": "D1a: fail"},
                      {"id": "other-line", "title": "Another line on the gate", "rules": ["D1a"], "why": "D1a: fail"}],
           "failures": [{"rule": "D1a", "title": "gate", "room": None, "failed": ["ruleset:valid", "apartment.furn2.score"],
                         "text": "D1a v2 (x): apartment.furn2.score 80 (needs >= 90)"}],
           "furnisher": {"score": 80, "complete": True, "rooms": {"l": {"score": 60, "complete": True}}}}
    assert PW.problem_lines(chk, {"l": "Living"}.get) == [
        {"text": "Furniture score 80, the threshold is 90: lowest rooms Living 60", "room": "l", "title": "Furniture score"},
        {"text": "Another line on the gate", "room": None, "title": "Another line on the gate"}]
