"""H020 (AR31): a drawing made by `generate-interiors` without an entrance entry gets no app door in the library (R12 fails
under every rule set with R12; still archived), and the door snapping of AR24 skips drawings made by
`generate-interiors`. (The composer's refusal of such a drawing went with its frozen brief adapter in rebuild R5.)

The frame drawings of `test_designer_h019.py` (the no-entrance case is H019's dry-run drawing `no_entrance`) go through a
V1 run's `scripts/check.py`, the spool and `stc.designer.driver.import_spool` into a minimal home under pytest's tmp
folder (`test_designer_h019.make_home`), then the library of that home. The clone's archive is only read. No Codex call.
"""
from __future__ import annotations

import pytest

import archive_copy as AC
import neutral_rulesets as T
import test_designer_h019 as H19
from stc import config
from stc.archive import doors_designed as DD
from stc.archive import snap as SN
from stc.evals import rulesets as RS
from stc.evals.status import Archive

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
RULESET = H19.RULESET


@pytest.fixture(scope="module")
def arch():
    return Archive(ROOT)


@pytest.fixture(scope="module")
def sid(arch):
    return H19.frame_shape(arch)          # rebuild R4: by the frame's cells (was the paper's record link)


@pytest.fixture(scope="module")
def shape(arch, sid):
    return arch.shape(sid), arch.measures("shape")[sid]["shape"]


@pytest.fixture(scope="module")
def noent_home(tmp_path_factory, arch, sid, shape):
    """The no-entrance drawing and the same plan with an entrance, through the spool into a home, measured."""
    base = tmp_path_factory.mktemp("h020_noent")
    home, checks = H19.make_home(base, arch, sid, shape, ["no_entrance", "mirrored_with_entrance"], "V1_h020_noent")
    L = H19._lib(home)
    L.measure_missing(L.candidates(sid)[1], procs=2, staging=base / "stage")
    L = H19._lib(home)
    pls = {}
    for pl in L.candidates(sid)[0]:
        pls.setdefault(L.a.placements[pl]["drawn_hash"], []).append(pl)
    return home, checks, pls


# ---- AR31, the entrance ------------------------------------------------------------------------------------------------

def test_no_entrance_drawing_fails_r12_in_the_library(noent_home, sid):
    home, checks, pls = noent_home
    noent_h, ent_h = checks["no_entrance"]["drawing_hash"], checks["mirrored_with_entrance"]["drawing_hash"]
    L = H19._lib(home)
    assert L.protocol_drawings == {noent_h, ent_h}
    assert L.a.has_drawing(noent_h) and noent_h in pls                  # still archived and placed (AR1)
    assert checks["no_entrance"]["failed"] == ["R12", "D1a"]            # the designer's verdict (AR30)
    ev = L.evaluate(RULESET, pls[noent_h] + pls[ent_h], None)
    for pl in pls[noent_h]:
        assert ev[pl]["failed"] == checks["no_entrance"]["failed"] and not ev[pl]["passed"], pl   # as the checker judged it
        p = L.a.placements[pl]
        assert p["hash"] == noent_h and p["completed"] is False and p["door_completion"]["path"] == DD.COMPLETION_PATH
        m = L.a.measure_dict(pl)
        assert m["apartment"]["entrance_entries"] == 0                  # the measures are as before (geom unchanged)
    assert all(ev[pl]["passed"] for pl in pls[ent_h])
    r, mem = H19._members(L, sid)
    assert noent_h not in mem and ent_h in mem                          # no library member under base-2026-10-13
    assert r["n_eligible"] == len(pls[ent_h])                           # not even eligible


def test_without_ar31_it_was_a_member(noent_home, sid, monkeypatch):
    """The finding AR31 fixes: with the requirement switched off the no-entrance drawing passes base-2026-10-13."""
    home, checks, pls = noent_home
    noent_h = checks["no_entrance"]["drawing_hash"]
    monkeypatch.setattr(DD, "entrance_required", lambda rs, res, m: res)
    L = H19._lib(home)
    ev = L.evaluate(RULESET, pls[noent_h], None)
    assert all(ev[pl]["passed"] and ev[pl]["failed"] == [] for pl in pls[noent_h])
    # eligible (the same plan with its entrance ranks first and takes its place as not distinct, so count eligibility)
    assert H19._members(L, sid)[0]["n_eligible"] == sum(len(v) for v in pls.values())


@pytest.mark.parametrize("rid,fails", [(T.R12, True), ("e12-kitchen-zone+R11+R12", True), (T.PLAIN, False)])
def test_every_rule_set_with_r12(noent_home, rid, fails):
    home, checks, pls = noent_home
    noent_h = checks["no_entrance"]["drawing_hash"]
    L = H19._lib(home)
    ev = L.evaluate(T.resolve(rid) if rid in T.IDS else RS.resolve(rid), pls[noent_h], None)
    for pl in pls[noent_h]:
        assert ("R12" in ev[pl]["failed"]) is fails, (rid, ev[pl]["failed"])
        if fails:
            assert not ev[pl]["passed"]


# ---- AR31, snapping ------------------------------------------------------------------------------------------------------

def test_snap_rerun_leaves_a_new_one_cell_door_untouched(tmp_path, arch, sid, shape, monkeypatch):
    home, checks = H19.make_home(tmp_path, arch, sid, shape, ["door_1cell"], "V1_h020_snap")
    h = checks["door_1cell"]["drawing_hash"]
    a = Archive(home)
    d = a.drawing(h)
    assert SN.point_doors(SN.D.drawn_form(d["layout"]))                # it holds a designed point door (1-cell)
    b = SN.build(a)
    assert b["docs"] == [] and b["lineage"] == []
    assert b["report"]["counts"][SN.SKIP_PROTOCOL] == 1 and b["report"]["counts"]["drawn drawings"] == 1
    w = SN.run(home, measure=False)
    assert not any(w["written"].values()), w["written"]                  # nothing written
    a2 = Archive(home)
    assert not any(l.get("relation") == SN.LINEAGE_RELATION for l in a2.lineage)
    assert sorted(p.name for p in a2.drawing_files()) == sorted(p.name for p in a.drawing_files())
    # without the AR31 skip the same build would move it (the test is not vacuous)
    monkeypatch.setattr(DD, "protocol_drawings", lambda occs: set())
    b0 = SN.build(Archive(home))
    assert [x["doors_snapped_from"] for x in b0["docs"]] == [h]


def test_imported_drawings_still_moved_as_before(arch):
    """AR24 over the clone's archive: the rerun builds exactly the committed moved versions, with the AR24 counts. Since the
    refill import of 2026-11-25 (H244) the archive holds protocol drawings (prompt `stc-refill@1`, a 2-cell door protocol
    version): exactly the 643 refill drawings, each skipped by AR31 (H245); before it, none."""
    from stc.archive import refill_import as RI
    if not any(l.get("relation") == SN.LINEAGE_RELATION for l in arch.lineage):
        pytest.skip("the clone's archive has no moved versions (AR24) yet")
    b = SN.build(arch)
    committed = {l["child"]["hash"] for l in arch.lineage if l.get("relation") == SN.LINEAGE_RELATION}
    assert {d["hash"] for d in b["docs"]} == committed
    c = b["report"]["counts"]
    refill = {o["hash"] for o in arch.occurrences.values() if RI.is_refill_occurrence(o)}
    assert len(refill) == AC.ARCHIVE_SIZES["refill drawings"]     # 771 at e1a7b0de (643 of cf7d103d, + 14 of H253, + 114 of round B and H256); the archive's sizes: archive_copy.ARCHIVE_SIZES, one table for every import and removal (H257)
    # the studio's own additions (IN90, `stc archive commit`, occurrence `archive: stc_add`, not refill occurrences) are
    # protocol drawings too: 9 of H324 (2026-12-04); named and counted, so any other protocol drawing still fails
    added = {o["hash"] for o in arch.occurrences.values() if o.get("archive") == "stc_add"} - refill
    assert len(added) == AC.ARCHIVE_SIZES["studio added drawings"]
    assert DD.protocol_drawings(arch.occurrences.values()) == refill | added     # the protocol drawings: the refill drawings and the studio's additions, no other
    assert c[SN.SKIP_PROTOCOL] == len(refill) + len(added)              # each skipped by AR31, none moved
    S = AC.ARCHIVE_SIZES                                                  # (1289, 4779, 29) at b542856c; the archive's sizes: archive_copy.ARCHIVE_SIZES, one table for every import and removal (H257)
    assert (c["moved drawings"], c["doors moved"], c["doors not moved"]) == (S["moved drawings"], S["doors moved"], S["doors not moved"])
