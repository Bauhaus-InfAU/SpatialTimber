"""Plans of another criteria set in the archive are never taken for a project under the standard criteria
(2026-12-20, pinning tests).

The archive holds plans designed under a regulation set (the Bavarian one: a loggia and a storage room). Under the
standard's zone list such a plan is unreadable (a storage room is no zone type of the standard), and an unreadable plan
is taken nowhere. Pinned here, on a copy of the neutral archive slice with two such plans added through the archive's
own add (`zones_fixtures/REG_F2-02` as designed, which fails the set's largest loggia, and the same plan with a
smaller loggia, which complies with the set) and their facts built for every set (`stc.archive.criteria_sets.build`):

1. the fill: on the apartment these plans were drawn for, a project under the standard criteria gets neither of them,
   not as a complying candidate and not as the fallback (the nearest failing plan); with the archive judged on its own
   shapes they are left out before placing, without that judgement they are judged unreadable;
2. the stretched candidates: the pool of interiors a stretch may start from holds neither, and the stretch index of
   the standard holds no variant of them;
3. the Apartment Mix's Furnishable (`option_scores.mix_scores` reads `archive_lookup` and
   `stretched_count.furnishable_options`): the lookup holds neither, and an apartment of exactly their shape counts
   as one the archive has nothing for.

Each with its counter-proof under the set's own files, where the complying plan IS taken: what keeps the plans out is
the criteria, not the fixture. Runs the Furnisher (the set in force).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

import archive_copy as AC
from stc.archive import criteria_sets as CS
from stc.archive import studio as ST
from stc.floorplan import compliance as CO
from stc.floorplan import option_scores as OS
from stc.floorplan import own_shape as OW
from stc.floorplan import stretch_index as SI
from stc.floorplan import stretched_count as SC
from stc.floorplan import tools as TL
from stc.floorplan import zones as Z

from stc_studio import archive_add as AA
from stc_studio import candidates as C

BAV = "bavaria-wfb-2023"
ZFX = Path(__file__).with_name("zones_fixtures")
APT = "F2-02"


def reg_plans() -> tuple[dict, dict, dict]:
    """(brief, the job's plan, the same plan with the loggia two rows shorter and its door on the new wall)."""
    b = json.loads((ZFX / "REG_F2-02.brief.json").read_text(encoding="utf-8"))
    pl = json.loads((ZFX / "REG_F2-02.layout.json").read_text(encoding="utf-8"))
    grid = list(pl["grid"])
    for r in (14, 15):
        grid[r] = grid[r].replace("g", "l")
    doors = [dict(d, at=[d["at"][0], 4]) if d["room"] == "g" else d for d in pl["doors"]]
    return b, pl, dict(pl, grid=grid, doors=doors)


def bav_item(design: str, brief: dict, plan: dict, project, job: str) -> dict:
    """An item as the studio gives it for a project under the Bavarian set (its criteria and its job's zone file)."""
    it = AC.studio_item(design, brief, plan, project, job=job)
    it["files"] = dict(it["files"], **{"criteria.md": CS.criteria_path(BAV).read_text(encoding="utf-8"),
                                       "zones.md": (AC.ZONES_FIXTURES / "REG_zones.md").read_text(encoding="utf-8")})
    return dict(it, criteria_set=BAV)


@pytest.fixture(scope="module", autouse=True)
def slice_untouched():
    before = AC.slice_state()
    yield
    AC.assert_slice_unchanged(before)


@pytest.fixture(scope="module")
def world(tmp_path_factory):
    home = AC.slice_copy(tmp_path_factory.mktemp("other_set") / "home")
    proj = tmp_path_factory.mktemp("project") / "Regulation project"
    proj.mkdir()
    b, reg, small = reg_plans()
    added = ST.add_designs(home, [bav_item("J3/F2-02/A", b, reg, proj, "J3"), bav_item("J4/F2-02/A", b, small, proj, "J4")],
                           ["J3/F2-02/A", "J4/F2-02/A"], "2026-12-20T10:00:00")
    assert [r["status"] in ("new", "near") and not r.get("problems") for r in added] == [True, True], added
    new = [r["hash"] for r in added]
    own_ids = sorted(r["id"] for r in CO.archive_interiors(home) if not r.get("left_out") and r["id"] not in new)[:2]
    built = CS.build(home, hashes=own_ids + new, progress=lambda s: None)
    assert built["failed"] == [] and built["measured"] == 8
    cache = CO.default_cache(home)
    std, bav = CS.files_of("standard"), CS.files_of(BAV)
    zones = Z.load()
    return {"home": home, "cache": cache, "brief": b, "new": new, "reg": new[0], "small": new[1], "slice": own_ids, "std": std, "bav": bav,
            "zones": zones, "own_std": OW.own_shape(None, std, zones, home=home, store=cache),
            "own_bav": OW.own_shape(None, bav, zones, home=home, store=cache)}


@pytest.fixture
def fill_home(world, monkeypatch):
    """The fill reads the copy: its home and its store of facts."""
    monkeypatch.setattr(AA, "archive_home", lambda: world["home"])
    monkeypatch.setenv("STC_HOME", str(world["home"]))
    return world


def _judged(p, w, pls, files) -> dict:
    out = {"apartment": APT, "judged": 0, "complying": [], "failing": {}, "not_checked": 0,
           "facts": {"store": 0, "project": 0, "miss": 0, "project_unfurnished": 0, "home_unfurnished": 0, "measured_full": 0,
                     "measured_unfurnished": 0, "stored": 0}}
    C._judge(p, APT, w["brief"], pls, files, w["zones"], w["home"], None, out, set(), C.ENOUGH, lambda k, n: None, lambda s: None, "test")
    return out


def test_the_archive_judges_them_unreadable_under_the_standard_and_reads_them_under_their_set(world):
    s, b = world["own_std"]["interiors"], world["own_bav"]["interiors"]
    assert s[world["reg"]]["outcome"] == s[world["small"]]["outcome"] == "unreadable"
    assert all(s[i]["outcome"] == "complies" for i in world["slice"])
    assert (b[world["reg"]]["outcome"], b[world["small"]]["outcome"]) == ("fails", "complies")
    assert "unreadable" not in OW.OWN_KEEP and OW.OWN_KEEP == ("complies",)


def test_the_fill_of_a_standard_project_places_none_of_them_the_fallback_included(fill_home, tmp_path):
    w = fill_home
    p = tmp_path / "standard project"
    p.mkdir()
    pls = C.placements_of(p, w["brief"], project_designs=[], home=w["home"])
    ours = [x for x in pls if (x.get("design") or {}).get("id") in w["new"]]
    assert {x["design"]["id"] for x in ours} == set(w["new"])           # both fit the apartment: they were drawn for it
    # the archive judged on its own shapes: left out before anything is judged
    kept, counts = C.own_filter(pls, w["own_std"])
    assert not [x for x in kept if x["design"]["id"] in w["new"]] and counts["own_fails"] >= 2
    # without that judgement (a store without the archive's own facts) every placement is judged: unreadable, never
    # complying and never the nearest failing plan the fallback places
    out = _judged(p, w, ours, w["std"])
    assert out["complying"] == [] and out["judged"] == len(ours) and out["failing"] == {"unreadable": len(ours)}
    assert out.get("near") is None and C.nearest(out.get("near")) is None
    # the counter-proof: under the set's own files the complying one is taken, and the failing one is the nearest
    kept_b, _c = C.own_filter(pls, w["own_bav"])
    assert {x["design"]["id"] for x in kept_b if x["design"]["id"] in w["new"]} == {w["small"]}
    out_b = _judged(p, w, ours, w["bav"])
    assert [x["source"].get("drawing") or x["id"] for x in out_b["complying"]] and len(out_b["complying"]) == 1
    near = C.nearest(out_b.get("near"))
    assert near is not None and near["lines"] == ["loggia-largest-area"]


def test_the_stretched_candidates_never_come_from_such_a_plan(world):
    w = world
    lim = SC.limits_of(w["std"], w["own_std"])
    assert not (lim["pool"] & set(w["new"])) and lim["pool"] == set(w["slice"])
    fset = TL.furniture_set_in_use()
    stamp = TL.tools_stamp(fset)["id"]
    t = {s["id"]: s for s in CS.table()}
    ix = SI.build(w["home"], w["cache"], stamp, fset, t["standard"]["zones_key"])
    held = {iid for iid, _t in ix["vars"]}
    assert held == set(w["slice"]) and not (held & set(w["new"]))        # no variant to stretch from: their facts hold no measures
    assert not [k for ks in ix["by_key"].values() for k in ks if k[0] in w["new"]]
    # even a pool that named them finds nothing to match on their own apartment
    ms, _why = SI.match(ix, dict(lim, pool=lim["pool"] | set(w["new"])), SI.target_ctx(w["brief"]), w["brief"]["apartment_type"],
                        lim["pool"] | set(w["new"]))
    assert not [m for m in ms if w["reg"] in json.dumps(m, default=str) or w["small"] in json.dumps(m, default=str)]
    # the counter-proof: the pool of the set's own files holds the complying one
    assert SC.limits_of(w["bav"], w["own_bav"])["pool"] & set(w["new"]) == {w["small"]}


def test_the_apartment_mix_furnishable_never_counts_such_a_plan(world):
    w = world
    ix = OS.index_of(w["std"], w["zones"], home=w["home"], store=w["cache"], own=w["own_std"], kept={})
    assert ix is not None
    listed = set().union(*ix.by_kt.values()) | set().union(*ix.by_sig.values())
    assert listed == set(w["slice"]) and not (listed & set(w["new"]))
    # an apartment of exactly the shape the two plans were drawn for: the archive has nothing for it
    apt = {"storey": 1, "unit": "u1", "type": w["brief"]["apartment_type"], "brief": w["brief"], "key": OS.brief_key(w["brief"])}
    assert ix.answer(w["brief"]) == {"verdict": "none", "shape": 0, "outline": 0}
    f = OS.furnishable([apt], ix)
    assert (f["yes"], f["maybe"], f["none"], f["share"]) == (0, 0, 1, 0.0)
    # THE call of the Mix's and the Floor's Furnishable, with the stretched count on the index of this archive
    src = SC.source(w["home"], w["std"], w["zones"], store=w["cache"], own=w["own_std"], build=True, wait=True)
    assert src["ready"] and not (src["lim"]["pool"] & set(w["new"]))
    got = SC.furnishable_options({0: {"apartments": [apt]}}, home=w["home"], files=w["std"], zones=w["zones"], store=w["cache"],
                                 lookup=ix, stretched=True, ask="needed", source=lambda: src)
    o = got["options"][0]
    assert (o["yes"], o["maybe"]) == (0, 0) and o["stretched"]["ready"] is True and o["stretched"]["rescued"] == 0
    # the counter-proof: under the set's own files the same apartment has an interior of its shape
    ixb = OS.index_of(w["bav"], w["zones"], home=w["home"], store=w["cache"], own=w["own_bav"], kept={})
    assert ixb.answer(w["brief"])["verdict"] == "yes" and ixb.answer(w["brief"])["shape"] == 1
