"""H212 (IN49, IN50) on a real plan: a 1-room archive interior (drawing 7d8eeedaf44e on its own shape, fixture
`floorplan_fakes/H212`) whose living room has no place for the dining table. Under furnisher-8130eaf the Composer judges:
the room is not complete. Under furnisher-8a08d0f the Furnisher judges: the room is furnished without its table at 10
points off, the check says who judged and what the room does without, the stored facts and the judge carry it."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc.evals.measures import furnsets as FS
from stc.floorplan import brief as B
from stc.floorplan import compliance as CO
from stc.floorplan import tools as TL

FX = Path(__file__).resolve().parent / "floorplan_fakes" / "H212"
OLD, NEW = "furnisher-8130eaf", "furnisher-8a08d0f"


@pytest.fixture(scope="module")
def plan():
    try:
        FS.engine(NEW)
        FS.engine(OLD)
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"no Furnisher CLI of the sets: {e}")
    return B.load(FX / "table1r.brief.json"), json.loads((FX / "table1r.plan.json").read_text(encoding="utf-8"))


def _room(c):
    return next(x for x in c["furniture"]["rooms"].values() if (x.get("missing_steps") or []) == ["Dining"] or x.get("missing_optional"))


def test_the_composer_judges_under_the_set_in_force(plan):
    b, p = plan
    with FS.use(OLD):
        c = TL.check_plan(b, p)
    f = c["furniture"]
    assert "verdict" not in f and f["every_room_complete"] is False
    r = _room(c)
    assert r["complete"] is False and r["missing_steps"] == ["Dining"] and "missing_optional" not in r
    assert "furniture program's own verdict" not in TL.check_text(c)


def test_the_furnisher_judges_under_the_new_set(plan):
    b, p = plan
    with FS.use(NEW):
        c = TL.check_plan(b, p)
        facts = CO.facts_of(b, p)
        v = CO.judge(facts)
    f = c["furniture"]
    assert f["verdict"] == "furnisher" and f["every_room_complete"] is True
    r = _room(c)
    assert r["complete"] is True and r["missing_steps"] == [] and r["missing_optional"]["penalty"] == 10
    assert r["missing_optional_words"] == "no dining table, 10 points off the room score"
    txt = TL.check_text(c)
    assert "(the furniture program's own verdict)" in txt and "does without: no dining table, 10 points off the room score" in txt
    assert v["furniture"]["verdict"] == "furnisher" and v["outcome"] == c_outcome(c)
    assert {"label": "no dining table", "penalty": 10, "words": "no dining table, 10 points off the room score", "optional": True}.items() \
        <= next(x for x in v["fallbacks"] if x.get("optional")).items()
    assert v["dining_table_missing"]


def c_outcome(c):
    """The judge's outcome from a check (valid, at the target, no covered line not met)."""
    failed = [ln for ln in c.get("lines") or [] if ln.get("covered") and ln.get("verdict") == "not met"]
    return "complies" if c["valid"] and c["target"] and not failed else "fails"
