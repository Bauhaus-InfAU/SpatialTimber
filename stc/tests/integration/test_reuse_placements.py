"""`reuse.placements` (T022, H225; docs/integration/PLAN_steps-3-4.md Task 4): every design that fits a brief's outline,
placed under every allowed symmetry, without judging and without a limit; `search` shares its collection and placement
with it.

1. `test_the_whole_answer`: on the two briefs of `test_reuse.py`'s fixture (the reuse shape, `archive_copy.reuse_shape`,
   and the same with a party wall) the search over the designs without the refill interiors (`archive_copy.refill_drawings`,
   left out by the condition `exclude`) and over all of them: the whole answer is pinned, its candidates of the other
   designs are the restricted answer's, byte for byte but for the rank, and `exclude` leaves placed plans out.
2. `test_placements_are_every_placed_plan`: as many placements as `search` counts placed plans, ids unique, every plan in
   the placer's form with its `source` block, the order of `search`'s judging, every kept candidate of `search` among
   them byte for byte (legend, grid, doors).

Rebuild R4: every test reads a copy of the neutral archive slice (`archive_copy.slice_copy`) under a temporary folder,
in place of the archive at BEFORE_REMOVAL and a release record of a paper brief; the slice in the tree is checked
unchanged. Dropped with R4 (decision 4): the comparison of `search` with `reuse.py` of the old commit 979a859b (the
refactor it guarded is done; the R0 baseline comparisons replace it).
"""
from __future__ import annotations

import copy
import json

import pytest

import archive_copy as AC
from stc.floorplan import brief as B
from stc.floorplan import reuse as RU

pytestmark = pytest.mark.timing


@pytest.fixture(scope="module", autouse=True)
def slice_untouched():
    before = AC.slice_state()
    yield
    AC.assert_slice_unchanged(before)


@pytest.fixture(scope="module")
def home(tmp_path_factory):
    # rebuild R4: a copy of the neutral archive slice (module docstring)
    return AC.slice_copy(tmp_path_factory.mktemp("placements") / "home")


@pytest.fixture(scope="module")
def briefs(home):
    b = B.from_archive(AC.reuse_shape(home), home)
    party = copy.deepcopy(b)
    for e in party["edges"]:
        if e["kind"] == "facade" and (e["side"], e["line"]) == ("S", 0):
            e["kind"] = "party"
    party["extra"]["source"]["value"].pop("shape_id", None)
    return {"plain": b, "party": party}


N_REFILL = 18          # the refill drawings of the slice (`archive_copy.refill_drawings`), counted once (rebuild R4)
# the whole slice's candidates on the reuse shape, pinned from one run of this code on the slice (rebuild R4): plain, the
# moved versions of the shape's three own interiors (96.77, 95.64, 94.22, all valid); with the party wall they fit the
# outline only and lose a habitable room's window, and the refill interior 1a632c27 of the other shape of the outline
# (a near copy of 4b5946ee, 94.22) takes the third place, which the restricted answer gives 4b5946ee (`TAKEN`)
WHOLE = {
    "plain": ["feaad7a2c6d828fca4cbc793201ffb4ab9499553ab71144407c81ba4a36ae7cb", "aace1bd8439379cbde95ba568f4735fc48d32cd991eb020b6e2c7054cd6adf18",
              "4b5946ee62c25295bfd48feead146f63d8fbe294a56f720dbd1f575d8aadc207"],
    "party": ["feaad7a2c6d828fca4cbc793201ffb4ab9499553ab71144407c81ba4a36ae7cb", "aace1bd8439379cbde95ba568f4735fc48d32cd991eb020b6e2c7054cd6adf18",
              "1a632c27d2266900d779085219e7b033915fec337f17bc9a821fe7d594fec080"]}
TAKEN = {"plain": set(), "party": {"4b5946ee62c25295bfd48feead146f63d8fbe294a56f720dbd1f575d8aadc207"}}


def _unranked(c: dict) -> dict:
    c = json.loads(json.dumps(c, ensure_ascii=False))
    c.pop("rank", None)
    c["plan"].pop("variant", None)
    return c


@pytest.mark.parametrize("which", ["plain", "party"])
def test_the_whole_answer(home, briefs, which):
    b = briefs[which]
    refill = sorted(AC.refill_drawings(home))
    assert len(refill) == N_REFILL, len(refill)
    kw = dict(home=home, conditions={"sources": ["archive"], "exclude": refill}, n=12, limit_eval=20, pictures=False)
    now = RU.search(copy.deepcopy(b), **kw)
    assert now["candidates"], "the fixture must give candidates, or the comparison says little"
    assert not {c["source"]["drawing"] for c in now["candidates"]} & set(refill)
    # the whole slice's answer, pinned; its candidates of the other designs are the restricted answer's
    whole = RU.search(copy.deepcopy(b), home=home, conditions={"sources": ["archive"]}, n=12, limit_eval=20, pictures=False)
    assert whole["counts"]["placed_plans"] > now["counts"]["placed_plans"]        # `exclude` left refill interiors out
    assert [c["source"]["drawing"] for c in whole["candidates"]] == WHOLE[which]
    got, kept = {c["source"]["drawing"] for c in whole["candidates"]}, {c["source"]["drawing"] for c in now["candidates"]}
    assert kept - got == TAKEN[which] and got - set(refill) == kept - TAKEN[which]
    by = {c["id"]: _unranked(c) for c in now["candidates"]}
    for c in whole["candidates"]:
        if c["source"]["drawing"] not in refill:
            assert _unranked(c) == by[c["id"]], c["id"]


def test_placements_are_every_placed_plan(home, briefs):
    b = briefs["plain"]
    res = RU.search(copy.deepcopy(b), home=home, conditions={"sources": ["archive"]}, n=12, limit_eval=20, pictures=False)
    pl = RU.placements(copy.deepcopy(b), conditions={"sources": ["archive"]}, home=home)
    assert len(pl) == res["counts"]["placed_plans"] > 1
    ids = [x["id"] for x in pl]
    assert len(set(ids)) == len(ids)
    for x in pl:
        d, sym = x["id"].rsplit(":", 1)
        assert sym in RU.SYM_ORDER and d == x["design"]["drawing"] and x["source"]["sym"] == sym
        assert x["plan"]["source"] == x["source"] and x["plan"]["shape_id"] == b.get("id")
        assert x["fit"] in ("shape", "outline") and x["source"]["fit"] == x["fit"]
        assert set(x["plan"]) >= {"legend", "grid", "doors", "source", "adapted_from"}
    # the order of search's judging: fit shape first
    fits = [x["fit"] for x in pl]
    assert fits == sorted(fits, key=lambda f: f != "shape")
    # every candidate search kept is a placement, byte for byte
    by = {x["id"]: x for x in pl}
    for c in res["candidates"]:
        cid = c["id"].split(":", 1)[1]
        assert cid in by, cid
        p = by[cid]["plan"]
        assert (p["legend"], p["grid"], p["doors"]) == (c["plan"]["legend"], c["plan"]["grid"], c["plan"]["doors"])
        assert by[cid]["source"] == c["source"]


def test_placements_with_a_memo_are_the_same(home, briefs):
    """H231: `memo` reads the archive once for many calls; every answer stays byte for byte the one without it, also in
    the shape tier (`fit: shape`) and when the memo was filled by another brief first."""
    memo = {}
    for which in ("party", "plain", "party"):
        for cond in ({"sources": ["archive"]}, {"sources": ["archive"], "fit": "shape"}):
            b = briefs[which]
            now = RU.placements(copy.deepcopy(b), conditions=cond, home=home, memo=memo)
            old = RU.placements(copy.deepcopy(b), conditions=cond, home=home)
            assert json.dumps(now, sort_keys=True) == json.dumps(old, sort_keys=True)
            if cond.get("fit") == "shape":
                full = RU.placements(copy.deepcopy(b), conditions={"sources": ["archive"]}, home=home)
                assert now == [x for x in full if x["fit"] == "shape"]
    assert {"a", "moved", "occ_by", "keys"} <= set(memo)
