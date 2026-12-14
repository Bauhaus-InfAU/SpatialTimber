"""Evals per placement over the clone's archive (H010, T005; read-only). Since the frozen releases left the archive
(IN71, 2bfacf0f) the placements are taken from the archive itself (the first, the middle and the last placement id in
sorted order), not from a release slot (H262)."""
from __future__ import annotations

import pytest

from stc import config
from stc.evals.evals import evals
from stc.evals.measures import qual as QM
from stc.evals.status import Archive

WHERE = {"first": 0, "middle": None, "last": -1}


@pytest.fixture(scope="module")
def arc():
    return Archive(config.resolve_home().path)


def _pl(arc, where: str) -> str:
    ids = sorted(arc.placements)
    assert ids, "the archive holds no placement"
    i = WHERE[where]
    return ids[len(ids) // 2 if i is None else i]


@pytest.mark.parametrize("where", list(WHERE))
def test_daylight_at_grid_depths_equals_the_stored_measure(arc, where):
    pl = _pl(arc, where)
    ks = list(range(QM.K_MAX + 1))
    e = evals(pl, archive=arc, depths_m=[k * 0.625 for k in ks])
    st = e["measures"]["daylight_depth"]["by_grid_k"]
    hall = e["measures"]["hall_daylight"]["hall_area_beyond_m2_by_grid_k"]
    for k, d in zip(ks, e["measures"]["daylight_depth"]["at"]):
        assert d["dark_area_m2"] == pytest.approx(st["dark_area_m2"][k], abs=1e-9)
        assert d["rooms_with_dark_area"] == st["rooms_with_dark_area"][k]
        assert (d["dark_share"] is None) == (st["dark_share"][k] is None)
        if d["dark_share"] is not None:
            assert d["dark_share"] == pytest.approx(st["dark_share"][k], abs=1e-12)
        assert d["hall_area_beyond_m2"] == pytest.approx(hall[k], abs=1e-9)


def test_evals_under_another_ruleset(arc):
    pl = _pl(arc, "first")
    e = evals(pl, "base-2026-10-13", archive=arc)
    assert e["ruleset"]["id"] == "base-2026-10-13"
    assert {r["rule"] for r in e["rules"]} >= {"R12", "R13", "DOOR"}
