"""H021 (AR28, AR31 everywhere): one judge for the library, the status (`stc.evals.status.Evaluator`), `stc eval run`
(`stc.evals.evals.evals`), `stc archive query` (rule results). The composer's two direct rule evaluations (`criteria.result`, `BriefSource.exception_spec`) are outside H021's boundary.

The frame drawings of `test_designer_h019.py` (the doorless bathroom `room_without_door`, the no-entrance drawing
`no_entrance`, the valid drawing and the same plan with an entrance) go through a V1 run's `scripts/check.py`, the spool and
`stc.designer.driver.import_spool` into a minimal home under pytest's tmp folder, then the library measures them (nothing is
completed, AR28). Every reader must then give each placement the verdict of the designer's checker (AR30), under three rule
sets. A sample of imported placements of the clone's archive is judged by the shared function and by the bare rule
evaluator (the judge before H021): the verdicts are the same. The clone's archive is only read. No Codex call.
"""
from __future__ import annotations

import copy

import pytest

import archive_copy as AC
import neutral_rulesets as T
import test_designer_h019 as H19
from stc import config
from stc.archive import doors_designed as DD
from stc.archive.query import query
from stc.evals import rules as R
from stc.evals import rulesets as RS
from stc.evals.evals import evals
from stc.evals.status import Archive, Evaluator, Status

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
RULESETS = [H19.RULESET, T.R12, T.PLAIN]      # the last has no R12 (the neutral test rule sets, R5)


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
def home4(tmp_path_factory, arch, sid, shape):
    base = tmp_path_factory.mktemp("h021")
    cases = ["valid", "room_without_door", "no_entrance", "mirrored_with_entrance"]
    home, checks = H19.make_home(base, arch, sid, shape, cases, "V1_h021")
    L = H19._lib(home)
    L.measure_missing(L.candidates(sid)[1], procs=2, staging=base / "stage")
    L = H19._lib(home)
    pls = {}
    for pl in L.candidates(sid)[0]:
        pls.setdefault(L.a.placements[pl]["drawn_hash"], []).append(pl)
    return home, checks, pls, L


def _verdicts(home, L, rid: str, pl_ids: list[str]) -> dict[str, dict]:
    """{reader: {pl_id: (passed, failed)}} of the five readers."""
    doc = T.resolve(rid) if rid in T.IDS else RS.resolve(rid)
    a = Archive(home)
    out = {}
    out["library"] = {k: (v["passed"], list(v["failed"])) for k, v in L.evaluate(doc, pl_ids, None).items()}
    ev = Evaluator(a)
    out["status"] = {k: (ev.evaluate(doc, k)["passed"], list(ev.evaluate(doc, k)["failed"])) for k in pl_ids}
    st = Status(a)
    out["facets"] = {k: (st.facets(k, doc)["passed"], list(st.facets(k, doc)["failed"])) for k in pl_ids}
    out["eval run"] = {k: ((e := evals(k, doc, archive=a))["passed"], list(e["failed"])) for k in pl_ids}
    rows = {}
    for state in ("pass", "fail"):
        got = query(home, level="placements", rules=[f"{rid}={state}"], use_index=False)
        rows[state] = {r["pl_id"] for r in got}
    out["query"] = {k: (k in rows["pass"], None) for k in pl_ids}
    out["_query_fail"] = rows["fail"]
    return out


@pytest.mark.parametrize("rid", RULESETS)
def test_five_readers_one_verdict(home4, rid):
    home, checks, pls, L = home4
    every = sorted(pl for v in pls.values() for pl in v)
    assert len(pls) == 4 and L.protocol_drawings == set(pls)
    v = _verdicts(home, L, rid, every)
    qfail = v.pop("_query_fail")
    for name, got in v.items():
        for k in every:
            assert got[k][0] == v["library"][k][0], (rid, name, k)                 # passed: the same in all five readers
            if name != "query":
                assert got[k][1] == v["library"][k][1], (rid, name, k)             # failed rules: the same in the four others
    assert qfail == {k for k in every if v["library"][k][1]}                      # query =fail finds exactly the failing ones
    # the designer's checker's verdict (AR30), where the rule set is the one it judged under
    for c in checks.values():
        for k in pls[c["drawing_hash"]]:
            passed, failed = v["library"][k]
            if rid == H19.RULESET:
                assert failed == c["failed"] and passed is (c["failed"] == []), (failed, c["failed"])
            elif rid == T.PLAIN:
                assert "R12" not in failed, failed                                   # the rule set has no R12: not asked


def test_doorless_bathroom_and_no_entrance_fail_everywhere(home4):
    home, checks, pls, L = home4
    a = Archive(home)
    ev = Evaluator(a)
    noent, nodoor, valid = (checks[c]["drawing_hash"] for c in ("no_entrance", "room_without_door", "valid"))
    for k in pls[noent]:
        r = ev.evaluate(H19.RULESET, k)
        assert not r["passed"] and r["failed"] == ["R12", "D1a"]
        assert [i["kind"] for i in r["rules"]["R12"]["items"]] == ["no_entrance_entry"]
    for k in pls[nodoor]:
        r = ev.evaluate(H19.RULESET, k)
        assert not r["passed"] and "R13" in r["failed"], r["failed"]              # AR28: no inferred door; measured as drawn
        assert a.placements[k]["completed"] is False and a.placements[k]["hash"] == nodoor
    for k in pls[valid]:
        assert ev.evaluate(H19.RULESET, k)["passed"]
    # the bare rule evaluator (the judge before H021) passes the no-entrance drawing: the shared function is what fails it
    k = pls[noent][0]
    bare = R.compile_ruleset(RS.resolve(H19.RULESET)).evaluate(a.measure_dict(k))
    assert bare["passed"] and bare["failed"] == []


def test_judge_is_the_one_place(monkeypatch, home4):
    """Switching the requirement off in `doors_designed` changes all readers at once: none keeps a copy of the rule."""
    home, checks, pls, L = home4
    k = pls[checks["no_entrance"]["drawing_hash"]][0]
    monkeypatch.setattr(DD, "entrance_required", lambda rs, res, m: res)
    a = Archive(home)
    assert Evaluator(a).evaluate(H19.RULESET, k)["passed"]
    assert evals(k, H19.RULESET, archive=a)["passed"]
    assert Library_eval(home, k)["passed"]
    assert k in {r["pl_id"] for r in query(home, rules=[f"{H19.RULESET}=pass"], use_index=False)}


def Library_eval(home, k):
    return H19._lib(home).evaluate(RS.resolve(H19.RULESET), [k], None)[k]


# ---- imported drawings: unchanged -------------------------------------------------------------------------------------------

def test_imported_sample_unchanged(arch):
    """20 placements of the clone's archive under three rule sets: the shared judge equals the bare rule evaluator on the
    drawings imported before the designer existed. Until the archive refill import of 2026-11-25 (cf7d103d, H244, H245) no
    drawing of the clone was a protocol drawing; since then the protocol drawings are exactly the 643 refill drawings
    (occurrence `archive` `stc_add`, `inputs.refill`, `inputs.prompt_template` tagged `stc-refill@1`, a 2-cell protocol
    version, `doors_designed.REFILL_VERSION`), with 128 measured placements; every one of those carries a designed entrance
    (2 entries), so the entrance requirement of AR31 changes none of their verdicts either (H247)."""
    from stc.archive.refill_import import is_refill_occurrence
    # H254: the committed archive alone. The fixture's view merges the home's rebuildable cache (AR25), which holds the
    # placements library queries measured and differs from machine to machine (33,571 measured placements on a clone
    # with a cache against the archive's 7,067); the counts and the sample below are the archive's own.
    arch = Archive(arch.root, cache=False)
    by: dict = {}
    for o in arch.occurrences.values():
        by.setdefault(o["hash"], []).append(o)
    refill = {h for h, occs in by.items() if any(is_refill_occurrence(o) for o in occs)}
    assert len(refill) == AC.ARCHIVE_SIZES["refill drawings"] and all(all(is_refill_occurrence(o) for o in by[h]) for h in refill)   # no mixed drawing; 771 at e1a7b0de (643 of cf7d103d, + 14 of H253, + 114 of round B and H256); the archive's sizes: archive_copy.ARCHIVE_SIZES, one table for every import and removal (H257)
    # since 2026-12-04 (H324, IN90) the studio's addition also writes protocol drawings (its designers draw under the
    # 2-cell door protocol): every occurrence of such a drawing carries `inputs.studio`; no drawing is both
    studio = {h for h, occs in by.items() if all((o.get("inputs") or {}).get("studio") for o in occs) and h not in refill}
    assert not (refill & studio)
    assert arch.protocol_drawings == refill | studio                 # the protocol drawings are the refill's and the studio's, no other
    assert {DD.prompt_version(o) for h in refill for o in by[h]} == {DD.REFILL_VERSION}
    geom = arch.measures("geom")
    every = sorted(k for k in arch.placements if k in geom)
    pls = [k for k in every if arch.placements[k]["drawn_hash"] not in arch.protocol_drawings]
    proto = [k for k in every if arch.placements[k]["drawn_hash"] in arch.protocol_drawings]
    S = AC.ARCHIVE_SIZES                                           # the archive's sizes: archive_copy.ARCHIVE_SIZES, one table for every import and removal (H257)
    assert (len(every), len(pls), len(proto)) == (S["placements"], S["placements"] - S["refill placements"], S["refill placements"])   # 7108, 6939, 169 at e1a7b0de (6939 measured before the refill; 128 of cf7d103d + 41 of 2026-11-26)
    sample = pls[:: max(1, len(pls) // 20)][:20]                     # the sample as before the refill import
    assert len(sample) == 20
    for rid in RULESETS:
        doc = T.resolve(rid) if rid in T.IDS else RS.resolve(rid)
        crs = R.compile_ruleset(doc)
        for k in sample:
            m = arch.measure_dict(k)
            before = crs.evaluate(copy.deepcopy(m))
            after = arch.judge(crs, doc, k, copy.deepcopy(m))
            assert after == before, (rid, k)
        for k in proto:                                              # the refill's: judged as protocol drawings
            m = arch.measure_dict(k)
            assert (m.get("apartment") or {}).get("entrance_entries") == 2, k
            assert arch.judge(crs, doc, k, copy.deepcopy(m)) == crs.evaluate(copy.deepcopy(m)), (rid, k)
