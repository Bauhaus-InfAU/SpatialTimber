"""H211 (IN48, IN49) through the check: the archive interior C041 (3 rooms, H204's first dining-table-only interior),
whose only furniture problem is the living room's dining table, complied under H206's exception (H206 to H208) and fails
the gate again: the check names the missing table plainly as a failure of D1a 2, with the room sizes that take every
piece, and says nothing of a gate's score or a living room scored without its table. (File was
test_h206_dining_check.py.)

2026-12-20: that is the plan under the furniture set furnisher-8130eaf, which the first test names. Under the set in
force, furnisher-8b81e91, the living room takes a fallback (a table for 4 and the sofa without the armchair, 10 points off
the room) and the plan meets the target; the fallback is reported as the bathroom's is (second test)."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc.evals.measures import furn as FN
from stc.evals.measures import furnsets as FS
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL

FX = Path(__file__).resolve().parent / "floorplan_fakes" / "H206"
MASTER_ID = "base-2026-10-22+e6e9b922e29e64e79addadad37c353e4391df520142f75754593cc103c0684eb"


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    try:
        FN.engine()
        FS.engine(TL.FURNITURE_SET)
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"no Furnisher of the set in force on this machine: {e}")
    monkeypatch.delenv(FS.ENV, raising=False)
    monkeypatch.setattr(FS, "_process", [None])


def _plan():
    return B.load(FX / "dining_only.brief.json"), json.loads((FX / "dining_only.layout.json").read_text(encoding="utf-8"))


BEFORE = "furnisher-8130eaf"      # the set without fallbacks for the living room


def test_the_dining_table_alone_fails_the_apartment_plainly():
    b, plan = _plan()
    try:
        FS.engine(BEFORE)
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"no Furnisher of the set {BEFORE} on this machine: {e}")
    with FS.use(BEFORE):
        c = TL.check_plan(b, plan, DF.load(DF.master_dir()))
    assert c["ruleset"] == f"{MASTER_ID}@{BEFORE}"
    assert c["valid"] is True and c["target"] is False and c["rules"]["D1a"] == "fail"
    f = c["furniture"]
    # H206 to H208 (D1a 3): target True, gate_score 97.84, the living room scored 100.0 on its other pieces
    assert set(f) == {"score", "every_room_complete", "rooms"} and f["score"] == 83.58 and f["every_room_complete"] is False
    assert {ch: x["missing_steps"] for ch, x in f["rooms"].items() if not x["complete"]} == {"f": ["Dining"]}
    assert "score_without_dining" not in f["rooms"]["f"]
    assert any(x.startswith("FAIL D1a v2") and "apartment.furn2.complete False (needs == True)" in x for x in c["failures"])
    assert any(x.startswith("FAIL D1a Living room 'f': the Dining fits nowhere") and "places every piece of this room type in" in x
               for x in c["failures"])
    txt = TL.check_text(c)
    assert "TARGET (valid, every furnished room complete, apartment score >= 90): FAIL" in txt
    assert "no dining table" not in txt and "gate's score" not in txt and "except a living room" not in txt


def test_under_the_set_in_force_the_living_room_takes_a_fallback_and_says_so():
    """The same plan under furnisher-8b81e91: the living room is furnished by the rule living-table-4-sofa-no-armchair,
    10 points off the room's score, the apartment meets the target, and the check and the judged facts name the fallback
    with its room, label, points and words, as they do for a bathroom's."""
    from stc.floorplan import compliance as CO
    assert TL.FURNITURE_SET == "furnisher-8b81e91"
    b, plan = _plan()
    files = DF.load(DF.master_dir())
    c = TL.check_plan(b, plan, files)
    assert c["ruleset"] == f"{MASTER_ID}@{TL.FURNITURE_SET}"
    assert c["valid"] is True and c["target"] is True and c["rules"]["D1a"] == "pass" and not c["failures"]
    f = c["furniture"]
    assert f["score"] == 94.99 and f["every_room_complete"] is True
    room = f["rooms"]["f"]
    label = "dining table for 4 (instead of 5) and sofa with coffee table, without the armchair"
    assert room["score"] == 90 and room["complete"] is True and room["missing_steps"] == []
    assert room["fallback"] == {"id": "living-table-4-sofa-no-armchair", "label": label, "penalty": 10, "score_before": 100,
                                "pieces": [["Sofa", "Sofa"], ["Dining4", "Dining"]]}
    assert room["fallback_words"] == f"{label}, 10 points off the room score"
    assert f"fallback: {label}, 10 points off the room score" in TL.check_text(c)
    v = CO.judge(CO.facts_of(b, plan, files), files)
    assert v["outcome"] == "complies" and v["dining_table_missing"] == []
    assert v["fallbacks"] == [{"room": "f", "label": label, "penalty": 10, "words": f"{label}, 10 points off the room score"}]
