"""H246: the reuse search's shape tier, and the interior list of `compliance`, do not depend on the rebuildable cache.

The cache `<home>/cache/` (decision AR25, archive/FORMAT.md "The rebuildable cache") holds the placements a library
query measured that are no library member (sources `first_query` or `doors_snapped` only); it may be deleted at any
time and its contract is that the committed archive alone gives the same answers. Before H246 `reuse._archive_designs`
and `compliance.archive_interiors` took a design's `owns` (the shapes and symmetries it is placed or occurred on, read by
`reuse._fit_of` for the tier `shape`) from the merged view of archive and cache, so the tier depended on which library
queries had run on a machine (H244 task 6: 29 placements of 8 designs with the main clone's cache, 5 of 4 without).

1. `test_the_fixture_bites`: the cache written here (query-like placement lines of the target's designs on every other
   shape and symmetry of the outline key, as `scratch/H244/home_cache/cache/` holds them) is read by the merged view of
   archive and cache (more placements with it than without), so the property tests below say something. Dropped with
   rebuild R4 (decision 4): that it changed the answer of the code before H246 (`reuse.py` of the old commit d6e7a867);
   the R0 baseline comparisons replace that check.
2. `test_placements_do_not_read_the_cache`: `reuse.placements` gives byte-equal answers with and without the cache, in
   both tiers, with and without a memo; `search` keeps its placed-plan count.
3. `test_interiors_do_not_read_the_cache`: `compliance.archive_interiors` gives the same rows (`owns` included) with and
   without the cache; `archive_state` is the same.
4. The filter by design of `placements` and `search` (`only`, `skip`; H246 task 4): None is today's answer byte for
   byte; a filter gives exactly the unfiltered answer without the designs it leaves out, and a design left out is never
   placed (`_allowed_syms`, the first step of placing a design, is not called for it).

Every test reads a copy of the neutral archive slice under a temporary folder (`archive_copy.slice_copy`); the slice in
the tree is checked unchanged. The cache is written into the copy only.

Rebuild R4: the tests prove a property of the code (its answers do not depend on the cache); their examples are two
shapes of the slice chosen by property, in place of two release records of a paper brief on the archive at
BEFORE_REMOVAL: `many`, the shape whose brief gets placements of the most designs (`archive_copy.many_designs_shape`),
and `reuse`, the brief of `test_reuse` (`archive_copy.reuse_shape`).
"""
from __future__ import annotations

import copy
import hashlib
import json
import shutil
from pathlib import Path

import pytest

import archive_copy as AC
from stc.floorplan import brief as B
from stc.floorplan import compliance as CO
from stc.floorplan import reuse as RU

pytestmark = pytest.mark.timing
CONDS = ({"sources": ["archive"]}, {"sources": ["archive"], "fit": "shape"})


@pytest.fixture(scope="module", autouse=True)
def slice_untouched():
    before = AC.slice_state()
    yield
    AC.assert_slice_unchanged(before)


@pytest.fixture(scope="module")
def home(tmp_path_factory):
    return AC.slice_copy(tmp_path_factory.mktemp("h246") / "home")      # rebuild R4 (module docstring)


@pytest.fixture(scope="module")
def briefs(home):
    """Two shapes of the slice chosen by property (module docstring): `many` and `reuse`."""
    return {"many": B.from_archive(AC.many_designs_shape(home), home), "reuse": B.from_archive(AC.reuse_shape(home), home)}


def _jsonl(p: Path) -> list[dict]:
    return [json.loads(ln) for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip()] if p.is_file() else []


def _cache_lines(home: Path, briefs: dict) -> list[dict]:
    """Placement lines as a library query writes them into the cache (sources `first_query` for an original drawing,
    `doors_snapped` for a moved version): every design of the briefs' outline key, its drawing and its moved version, on
    every shape of that key the archive names and every symmetry of the key, where the archive holds no placement and no
    occurrence of it."""
    from stc.archive import studio as ST
    from stc.core import drawing_keys as A     # R3's copy of the paper's archive_lib (proven equal)
    root = home / "archive"
    pls = _jsonl(root / "tables" / "placements.jsonl")
    occs = [o for f in sorted((root / "tables" / "occurrences").glob("*.jsonl")) for o in _jsonl(f)]
    moved = {(l.get("parent") or {}).get("hash"): (l.get("child") or {}).get("hash")
             for l in _jsonl(root / "tables" / "lineage.jsonl") if l.get("relation") == "doors_snapped"}
    have = {(p["drawn_hash"], p["shape_id"], p["drawn_sym"]) for p in pls} | {(o["hash"], o.get("shape_id"), o.get("sym")) for o in occs}
    out, seen = [], set()
    for b in briefs.values():
        key = RU.target_of(b)["key"]
        syms = [s for s in RU.SYM_ORDER if s in A.key_symmetries(key)]
        memo: dict = {}
        hashes = sorted(ST.drawings_with_key(root, key, memo))
        shapes = sorted(s for s, k in memo["shape_keys"].items() if k == key)
        for h in hashes:
            for dh, kind in ((h, "first_query"), (moved.get(h), "doors_snapped")):
                if not dh:
                    continue
                for sid in shapes:
                    for s in syms:
                        k = (dh, sid, s)
                        if k in have or k in seen:
                            continue
                        seen.add(k)
                        pl = hashlib.sha256(("h246-cache|" + "|".join(k)).encode()).hexdigest()
                        out.append({"completed": False, "drawn_hash": dh, "drawn_sym": s, "hash": dh, "pl_id": pl, "shape_id": sid,
                                    "sources": [{"kind": kind, "tool": "test_h246", "what": "a query-measured placement (test fixture)"}],
                                    "sym": s})
    return out


@pytest.fixture(scope="module")
def answers(home, briefs):
    """{(which, cond index, memo): placements} and the interior rows of the briefs' designs, without and then with the
    cache; the cache is removed again before the tests read the answers."""
    def run():
        res = {}
        memo: dict = {}
        for which in ("many", "reuse"):
            for i, cond in enumerate(CONDS):
                res[(which, i, False)] = RU.placements(copy.deepcopy(briefs[which]), conditions=cond, home=home)
                res[(which, i, True)] = RU.placements(copy.deepcopy(briefs[which]), conditions=cond, home=home, memo=memo)
        n = RU.search(copy.deepcopy(briefs["many"]), home=home, conditions={"sources": ["archive"]}, n=3, limit_eval=0,
                      pictures=False)["counts"]["placed_plans"]
        return res, n
    lines = _cache_lines(home, briefs)
    hashes = sorted({l["drawn_hash"] for l in lines})
    without, n0 = run()
    rows0 = CO.archive_interiors(home, hashes)
    state0 = CO.archive_state(home)
    cache = home / "cache"
    (cache / "tables").mkdir(parents=True)
    (cache / "tables" / "placements.jsonl").write_bytes(
        b"".join(json.dumps(l, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8") + b"\n" for l in lines))
    try:
        with_cache, n1 = run()
        rows1 = CO.archive_interiors(home, hashes)
        state1 = CO.archive_state(home)
    finally:
        shutil.rmtree(cache)
    return {"lines": lines, "without": without, "with": with_cache, "n": (n0, n1), "rows": (rows0, rows1),
            "state": (state0, state1), "hashes": hashes}


def _dump(x) -> str:
    return json.dumps(x, sort_keys=True, ensure_ascii=False, default=str)


def test_the_fixture_bites(home, answers):
    """The cache lines are read by the merged view of archive and cache (more placements with them than without); the
    comparison with the code before H246 (d6e7a867) is dropped (module docstring)."""
    from stc.evals.status import Archive
    assert len(answers["lines"]) > 10, "the fixture's cache must hold placements of the target's designs"
    cache = home / "cache"
    shutil.rmtree(cache, ignore_errors=True)
    n0 = len(Archive(home).placements)
    (cache / "tables").mkdir(parents=True)
    (cache / "tables" / "placements.jsonl").write_bytes(
        b"".join(json.dumps(l, sort_keys=True, separators=(",", ":")).encode("utf-8") + b"\n" for l in answers["lines"]))
    try:
        merged = Archive(home)
        assert len(merged.placements) == n0 + len(answers["lines"]) and len(Archive(home, cache=False).placements) == n0
    finally:
        shutil.rmtree(cache)


@pytest.mark.parametrize("which", ["many", "reuse"])
@pytest.mark.parametrize("i", [0, 1])
@pytest.mark.parametrize("memo", [False, True])
def test_placements_do_not_read_the_cache(answers, which, i, memo):
    a, b = answers["without"][(which, i, memo)], answers["with"][(which, i, memo)]
    assert a, "the fixture must give placements, or the comparison says little"
    assert _dump(a) == _dump(b)
    assert _dump(answers["without"][(which, i, True)]) == _dump(answers["without"][(which, i, False)])


def test_search_count_does_not_read_the_cache(answers):
    assert answers["n"][0] == answers["n"][1] > 1


def test_interiors_do_not_read_the_cache(answers):
    r0, r1 = answers["rows"]
    assert len(r0) == len(r1) > 0
    assert _dump(r0) == _dump(r1)
    assert answers["state"][0] == answers["state"][1]


def _ids(pl) -> set:
    return {x["design"]["id"] for x in pl if x["design"]["kind"] == "archive"}


def test_the_filter_by_design(home, briefs, answers, monkeypatch):
    b = briefs["many"]
    cond = {"sources": ["archive"]}
    full = answers["without"][("many", 0, False)]
    assert _dump(RU.placements(copy.deepcopy(b), conditions=cond, home=home, only=None, skip=None)) == _dump(full)
    ids = sorted(_ids(full))
    assert len(ids) >= 4, "the fixture must give several designs, or the filter says little"
    only = set(ids[::2])
    placed = []
    real = RU._allowed_syms

    def spy(t, d, mirror):
        placed.append(d["id"])
        return real(t, d, mirror)
    monkeypatch.setattr(RU, "_allowed_syms", spy)
    got = RU.placements(copy.deepcopy(b), conditions=cond, home=home, only=only)
    assert _dump(got) == _dump([x for x in full if x["design"]["id"] in only])
    assert set(placed) == only, "a design outside `only` was placed"
    placed.clear()
    skip = set(ids[:2])
    got = RU.placements(copy.deepcopy(b), conditions=cond, home=home, skip=skip)
    assert _dump(got) == _dump([x for x in full if x["design"]["id"] not in skip])
    assert not set(placed) & skip
    placed.clear()
    assert RU.placements(copy.deepcopy(b), conditions=cond, home=home, only=set()) == []
    assert placed == []
    # the shape tier with the filter: the shape tier of the filtered answer
    shape = answers["without"][("many", 1, False)]
    got = RU.placements(copy.deepcopy(b), conditions={"sources": ["archive"], "fit": "shape"}, home=home, only=only)
    assert _dump(got) == _dump([x for x in shape if x["design"]["id"] in only])
    monkeypatch.undo()
    # search: the same filter, its counts say what was left out
    res = RU.search(copy.deepcopy(b), home=home, conditions=cond, n=3, limit_eval=0, pictures=False, only=only)
    assert res["counts"]["placed_plans"] == len([x for x in full if x["design"]["id"] in only])
    assert res["counts"]["left_out"]["not among the designs asked for"] == len(ids) - len(only)


def test_own_facts_of_another_plan_are_not_used(home, answers, tmp_path):
    """H246 task 5: the store's index is keyed by (interior, shape) only; facts stored for another plan of the interior
    (before H246 its placement could come from the cache) are never judged (`not checked`, `STALE_REASON`), and
    `build_facts` counts them to be measured again; the facts of the interior's own plan, also with its doors in
    another order, are not stale."""
    from stc.floorplan import tools as T
    fset = T.furniture_set_in_use(None)
    files = CO._files(None)
    stamp, zkey = T.tools_stamp(fset)["id"], CO.zones_key(CO.zones_in_force(files, None))
    rows = [r for r in answers["rows"][0] if not r.get("left_out")]
    assert rows
    row = rows[0]
    b, plan = CO.plan_on_own_shape(row, home, {})
    other = copy.deepcopy(plan)
    other["doors"] = other["doors"][:-1]
    assert CO.content_key(b, other, stamp, fset, zkey) != CO.content_key(b, plan, stamp, fset, zkey)
    store_p = tmp_path / "facts.sqlite"
    st = CO.FactsStore(store_p)
    st.put(row["id"], row["shape_id"], {"stamp": stamp, "furniture_set": fset, "zones_key": zkey, "brief": b, "plan": other})
    st.commit()
    assert CO.stale_own_facts(st, [row], home, stamp, fset, zkey) == {CO.facts_key(row["id"], row["shape_id"], stamp, fset, zkey)}
    st.close()
    comp = CO.archive_compliance(files, None, home, cache=store_p, furniture_set=fset, rows=[row])
    assert comp["stale_own_facts"] == 1
    (r,) = comp["interiors"]
    assert (r["outcome"], r["reason"]) == ("not_checked", CO.STALE_REASON)
    built = CO.build_facts(files, None, home, cache=store_p, furniture_set=fset, hashes=[row["id"]], limit=0, progress=lambda s: None)
    assert built["stale"] == 1
    st = CO.FactsStore(store_p)
    st.put(row["id"], row["shape_id"], {"stamp": stamp, "furniture_set": fset, "zones_key": zkey, "brief": b, "plan": plan})
    st.commit()
    assert CO.stale_own_facts(st, [row], home, stamp, fset, zkey) == set()
    # the same plan with its doors in another order (an imported interior's facts, measured on the staged plan) is not stale
    turned = dict(copy.deepcopy(plan), doors=list(reversed(plan["doors"])))
    assert len(plan["doors"]) > 1 and turned["doors"] != plan["doors"]
    st.put(row["id"], row["shape_id"], {"stamp": stamp, "furniture_set": fset, "zones_key": zkey, "brief": b, "plan": turned})
    st.commit()
    assert CO.stale_own_facts(st, [row], home, stamp, fset, zkey) == set()
    st.close()
