"""The parity of package P1a on a sample (IN64 stand-in, H248): the per-placement checks of `test_plan2_parity.py` (the
families `plan2` and `furn2` against today's stored `geom`, `qual` and `furn` lines and the tools' values) on 40
placements of the committed archive instead of all of them, so the standard set keeps a guard on the measures agreeing
while the whole parity (22 minutes in the complete check C21) runs in the deep check.

The sample is fixed and covers the classes the whole test explains: every n-th placement with n the archive's size over
`STRIDE_FOR` (so at least 40 placements, or all when fewer exist; every 200th of 7,067 before the removal of 2026-11-26,
every 40th of 1,623 after it, H262), the first 8 placements with a room the door tree D01 leaves unreached (class U), the
first 4 with an Open kitchen joined over single sides only (K1) and the first 4 placements of the refill import, each
class as far as the archive holds it (since the removal 6 of class U and none of K1). Every assertion made per placement
is the one of the whole test (its functions are called); the pinned counts of the whole archive are not asserted here."""
from __future__ import annotations

import json

import pytest

import test_plan2_parity as PP
from stc.evals import rules as RU
from stc.evals import rulesets as RS
from stc.evals.measures import furn2 as F2
from stc.evals.measures import geom as GM
from stc.evals.measures import plan2 as P2
from stc.evals.measures import qual as QM

ARCHIVE = PP.ARCHIVE
STRIDE_FOR = 40          # placements the stride alone gives (all of them when the archive holds fewer)
_N = {}


def _sample_ids(pls, geom, refill) -> list:
    ids = [pl["pl_id"] for pl in pls[::max(1, len(pls) // STRIDE_FOR)]]
    unreached = [pl["pl_id"] for pl in pls if geom[pl["pl_id"]]["parse"]["ok"] and geom[pl["pl_id"]]["apartment"]["unreached_rooms"]]
    k1 = [pl["pl_id"] for pl in pls if geom[pl["pl_id"]]["parse"]["ok"] and PP._k1(geom[pl["pl_id"]])]
    new = [pl["pl_id"] for pl in pls if pl["drawn_hash"] in refill]
    _N.update(U=len(unreached), K1=len(k1), refill=len(new))      # what the archive holds of each class
    unreached, k1, new = unreached[:8], k1[:4], new[:4]
    return list(dict.fromkeys(ids + unreached + k1 + new))


@pytest.fixture(scope="module")
def sample():
    if not (ARCHIVE / "tables" / "placements.jsonl").is_file():
        pytest.skip("the archive is not in this clone")
    pls = [json.loads(ln) for ln in (ARCHIVE / "tables" / "placements.jsonl").read_bytes().splitlines() if ln.strip()]
    _N["placements"] = len(pls)
    refill = PP._refill_drawings()
    geom, qual, furn = PP._lines(GM.version()), PP._lines(QM.version()), PP._lines(PP._furn_dir())
    want = set(_sample_ids(pls, geom, refill))
    items = []
    for pl in pls:
        if pl["pl_id"] not in want:
            continue
        h, sid = pl["hash"], pl["shape_id"]
        doc = json.loads((ARCHIVE / "drawings" / h[:2] / f"{h}.json").read_bytes())
        shape = json.loads((ARCHIVE / "shapes" / sid[:2] / f"{sid}.json").read_bytes())
        g = geom[pl["pl_id"]]
        items.append({"pl_id": pl["pl_id"], "hash": h, "drawn_hash": pl["drawn_hash"], "doc": doc, "shape": shape, "sym": pl["sym"],
                      "g": g, "q": qual[pl["pl_id"]], "f": furn[pl["pl_id"]], "p": P2.measure(doc, shape, pl["sym"], g, 0),
                      "refill": pl["drawn_hash"] in refill})
    return items


def test_the_sample_covers_the_classes(sample):
    c, listed = PP._graph_counts(sample)
    assert len(sample) >= min(STRIDE_FOR, _N["placements"])
    # each class as far as the archive holds it: after the removal of 2026-11-26 the archive holds 6 placements of
    # class U (8 asked before) and none of K1 (H262)
    assert len(listed["U"]) >= min(8, _N["U"]) and len(listed["K1"]) >= min(1, _N["K1"]), _N
    assert sum(it["refill"] for it in sample) >= min(1, _N["refill"]), _N


def test_graph_measures_equal_today_on_the_sample(sample):
    PP._graph_counts(sample)          # every per-placement assertion of the whole test


def test_reach_and_open_kitchen_kind_on_the_sample(sample):
    rs = RS.resolve("base-2026-10-13")
    r8 = RU.compile_ruleset(dict(rs, rules=[r for r in rs["rules"] if r["rule"] == "R8"], valid=["R8"], gate=[]))
    PP._reach_counts(sample, r8)


def test_furn2_request_equals_furn_on_the_sample(sample):
    reqs = list(F2.prepare(sample, 0))
    assert len(reqs) == len(sample)
    c = PP._request_counts(reqs)
    assert c["equal (the Furnisher cache is hit)"] >= 1
