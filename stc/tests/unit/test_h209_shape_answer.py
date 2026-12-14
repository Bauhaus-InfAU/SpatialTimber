"""H209 task 3: the one answer per apartment shape (`stc.floorplan.compliance.shape_answer`): has, none_yet,
none_yet_hard, cannot. The compliance result is given (the counts come from `archive_compliance`), so no Furnisher runs."""
import copy
import json
from pathlib import Path

from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as T

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "h209"
EMPTY = {"interiors": [], "ruleset": None}


def _brief(slug):
    return json.loads((FIX / f"{slug}.brief.json").read_text(encoding="utf-8"))


def _master():
    return DF.load(DF.master_dir())


def test_the_master_files_are_the_lists_rule_set():
    assert T.effective_ruleset(_master())["ruleset"] == CO.load_unfit()["ruleset"]


def test_cannot_by_the_screen():
    a = CO.shape_answer(_brief("r0022-2r"), _master(), compliance=EMPTY)
    assert a["answer"] == "cannot" and a["proof_kind"] == "screen" and a["proof"] == "screen, argument A"
    assert a["reason"].startswith("The facade holds at most")
    assert a["record"]["slug"] == "r0022-2r" and a["record"]["applies"] is True
    assert a["screen"]["seconds"] < 1.0
    a = CO.shape_answer(_brief("r0033-1r"), _master(), compliance=EMPTY)
    assert a["answer"] == "cannot" and a["proof"] == "screen, argument C"


def test_cannot_by_hand_only_under_the_lists_rule_set():
    files = _master()
    a = CO.shape_answer(_brief("r0009-2r"), files, compliance=EMPTY)
    assert a["answer"] == "cannot" and a["proof_kind"] == "hand" and "by hand" in a["proof"]
    # files with another rule set (the furniture threshold 85): the hand proof cannot be compared, so not cannot
    f2 = copy.deepcopy(files)
    x = next(x for x in f2["criteria"] if x["id"] == "furniture-quality-threshold")
    x["text"], x["sentence"], x["bold"] = x["text"].replace("**90**", "**85**"), x["sentence"].replace("**90**", "**85**"), ["85"]
    assert T.effective_ruleset(f2)["ruleset"] != T.effective_ruleset(files)["ruleset"]
    a = CO.shape_answer(_brief("r0009-2r"), f2, compliance=EMPTY)
    # H212: since the full list (H216) the pair also has H214's hard row (slug None, every arrangement of the pair); it
    # may apply (the variant screens hard), the hand proof never does under another rule set
    assert a["answer"] in ("none_yet", "none_yet_hard") and not (a["record"]["kind"] == "impossible" and a["record"]["applies"])
    assert a["record"]["kind"] == "hard" or a["record"]["applies"] is False


def test_a_loosened_premise_lifts_the_screen_proof():
    """The window rule (R7) unticked: the screen's argument A has no premise left, so r0022-2r is no longer `cannot`."""
    files = copy.deepcopy(_master())
    ids = [lid for lid, (rules, _n, _x) in T.CRITERIA_RULES.items() if "R7" in rules]
    assert ids
    for x in files["criteria"]:
        if x["id"] in ids:
            x["ticked"] = False
    a = CO.shape_answer(_brief("r0022-2r"), files, compliance=EMPTY)
    assert a["answer"] != "cannot"
    assert a["record"]["applies"] is False and "loosened" in a["record"]["why"]


def test_none_yet_hard_and_none_yet():
    a = CO.shape_answer(_brief("r0041-1r"), _master(), compliance=EMPTY)
    assert a["answer"] == "none_yet_hard" and "hard" in a["reason"] and a["record"]["kind"] == "hard"
    a = CO.shape_answer(_brief("r0001-1r"), _master(), compliance=EMPTY)
    assert a["answer"] == "none_yet" and a["record"] is None


def test_has_counts_only_this_variant_and_names_the_others():
    b = _brief("r0001-1r")
    ids = CO.ids_of(b)
    rows = [{"complies": True, "variant_id": ids["variant_id"], "outline_id": ids["outline_id"], "source": "archive"},
            {"complies": True, "variant_id": ids["variant_id"], "outline_id": ids["outline_id"], "source": "stage:x"},
            {"complies": False, "variant_id": ids["variant_id"], "outline_id": ids["outline_id"], "source": "archive"},
            {"complies": True, "variant_id": "other", "outline_id": ids["outline_id"], "source": "archive"}]
    a = CO.shape_answer(b, _master(), compliance={"interiors": rows, "ruleset": None})
    assert a["answer"] == "has" and a["count"] == 2 and a["count_by_source"] == {"archive": 1, "stage:x": 1} and a["elsewhere"] == 1
    a = CO.shape_answer(b, _master(), compliance={"interiors": rows[2:], "ruleset": None})
    assert a["answer"] == "none_yet" and a["elsewhere"] == 1 and "other variants" in a["reason"]


def test_a_record_gives_the_same_answer_as_its_brief():
    b = _brief("r0022-2r")
    rec = CO.record_of(b)
    a1 = CO.shape_answer(b, _master(), compliance=EMPTY)
    a2 = T.shape_answer(rec, _master(), compliance=EMPTY)
    assert (a1["answer"], a1["variant_id"], a1["proof"]) == (a2["answer"], a2["variant_id"], a2["proof"])
