"""H235: one store of facts keyed by the placed plan's content (`compliance.content_key`), the (interior, shape) rows as an
index onto it, the fill's reading function `compliance.lookup_facts` and its counterpart `store_facts`, and the
fill-ahead of the reuse search's shape tier (`stc.floorplan.facts_ahead`).

Fixtures: H227's two staged interiors (`h227_fixtures/`, format 2) and, for the command, H220's fixture stage
(tests/fixtures/h220_stage) on a copy of the archive. Runs the Furnisher (the set the stage was judged under)."""
from __future__ import annotations

import copy
import json
import os
import shutil
import sqlite3
import sys
import threading
from pathlib import Path

import pytest

from stc import config
from stc.evals.measures import furnsets as FS
from stc.floorplan import compliance as CO
from stc.floorplan import facts_ahead as FA
from stc.floorplan import reuse as RU

HERE = Path(__file__).parent
H227 = HERE / "h227_fixtures"
SET = "furnisher-8130eaf"


def _fx(name: str) -> dict:
    return json.loads((H227 / f"{name}.json").read_text(encoding="utf-8"))


def _other(b: dict) -> dict:
    """The brief with every field the content key drops changed (the outline key of extra.source kept)."""
    c = copy.deepcopy(b)
    c.update(id="F9-u999", project="another project", message="m", occurrences=17,
             position_in_building={"storey": 4, "origin_m": [12.5, -3.75], "rotation_deg": 180, "mirror": True}, programme={"note": "x"})
    ex = c.setdefault("extra", {})
    ex["canonical_frame"] = {"meaning": "x", "value": {"sx": -1, "sy": 1, "ox": 3.0, "oy": 4.0}}
    ex["net_area_m2"] = {"meaning": "x", "value": 71.2}
    key = (((b.get("extra") or {}).get("source") or {}).get("value") or {}).get("outline_key")
    ex["source"] = {"meaning": "changed", "value": dict({"record": "C077", "shape_id": "not this one"}, **({"outline_key": key} if key else {}))}
    return c


def _mirror_rec(rec: dict, sym: str) -> dict:
    """A shape record mirrored by `sym` in its frame (cells, side kinds, door wall, app door), as another arrangement."""
    W, H = rec["W"], rec["H"]
    fx, fy = sym in ("mx", "mxy"), sym in ("my", "mxy")
    cell = lambda i, j: [W - 1 - i if fx else i, H - 1 - j if fy else j]    # noqa: E731
    side = lambda s: list(RU._mirror_side(s[0], s[1], s[2], sym, W, H))      # noqa: E731
    out = copy.deepcopy(rec)
    out["shape_id"] = f"{rec['shape_id']}-{sym}"
    out["cells"] = sorted(cell(*c) for c in rec["cells"])
    out["sides"] = [dict(s, cell=side((s["cell"][0], s["cell"][1], s["side"]))[:2], side=side((s["cell"][0], s["cell"][1], s["side"]))[2]) for s in rec["sides"]]
    if rec.get("door_wall"):
        out["door_wall"] = dict(rec["door_wall"], sides=[side(s) for s in rec["door_wall"]["sides"]])
    out["app_door"] = dict(rec["app_door"], sides=[side(s) for s in rec["app_door"]["sides"]])
    return out


@pytest.fixture(scope="module")
def base():
    # H238: the module's tests run with the process switched to SET, and the switch is taken back after the module (before:
    # left switched, so later test files of the same process measured under SET)
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(FS, "_process", [None])
        FS.set_process(SET)
        f = _fx("rect_3r")
        files = CO._files(None)
        facts = CO.facts_of(f["brief"], f["plan"], files, furniture_set=SET)
        yield {"fx": f, "files": files, "facts": facts, "stamp": facts["stamp"], "zkey": facts["zones_key"]}


# ------------------------------------------------------------------------------------------------ the content key ---

def test_the_key_drops_only_what_the_measurement_does_not_read(base):
    b, p, s, z = base["fx"]["brief"], base["fx"]["plan"], base["stamp"], base["zkey"]
    k = CO.content_key(b, p, s, SET, z)
    assert CO.content_key(_other(b), p, s, SET, z) == k
    assert CO.content_key(b, dict(p, source={"kind": "archive"}, adapted_from="x", shape_id="F1", variant=None), s, SET, z) == k
    assert CO.content_key(b, dict(p, walls=[]), s, SET, z) == k            # an empty list reads as a missing one
    assert CO.content_key(b, dict(p, open=[]), s, SET, z) != k             # this plan has room lines: dropping them is another plan
    for field, val in (("apartment_type", "2r"), ("grid_m", 0.5), ("orientation", {"north_deg": 90})):
        assert CO.content_key(dict(b, **{field: val}), p, s, SET, z) != k, field
    other_ent = dict(b, default_entrance=[[x + 1 if i == 0 else x for i, x in enumerate(at)] for at in b["default_entrance"]])
    assert CO.content_key(other_ent, p, s, SET, z) != k                    # another default entrance: the facts can differ (H232)
    assert CO.content_key(b, p, "another-stamp", SET, z) != k
    assert CO.content_key(b, p, s, "pinned", z) != k
    assert CO.content_key(b, p, s, SET, "another-zone-list") != k


def test_a_mirrored_placement_is_another_key(base):
    b, p = base["fx"]["brief"], base["fx"]["plan"]
    t = RU.target_of(b)
    assert "mx" in t["syms"]
    pm = RU.place_on(t, {k: p[k] for k in ("legend", "grid", "doors", "open") if k in p}, "mx", None)["plan"]
    assert pm["grid"] != p["grid"]
    assert CO.content_key(b, pm, base["stamp"], SET, base["zkey"]) != CO.content_key(b, p, base["stamp"], SET, base["zkey"])


def test_facts_of_briefs_that_differ_only_in_dropped_fields_are_equal(base):
    b, p = base["fx"]["brief"], base["fx"]["plan"]
    g = CO.facts_of(_other(b), p, base["files"], furniture_set=SET)
    assert CO._canon_bytes(dict(g, brief=b)) == CO._canon_bytes(base["facts"])


# --------------------------------------------------------------------------------------------- store and index ---

def test_the_index_points_onto_one_content_row(base, tmp_path):
    st = CO.FactsStore(tmp_path / "f.sqlite")
    f1 = base["facts"]
    f2 = dict(copy.deepcopy(f1), brief=_other(f1["brief"]))
    k1, k2 = st.put("int-a", "shape-1", f1), st.put("int-b", "shape-2", f2)
    st.commit()
    assert st.db.execute("SELECT COUNT(*) FROM content").fetchone()[0] == 1
    assert st.db.execute("SELECT COUNT(*) FROM facts WHERE data IS NULL AND ckey IS NOT NULL").fetchone()[0] == 2
    got = st.get_many([k1, k2, "missing"])
    assert set(got) == {k1, k2}
    assert CO._canon_bytes(got[k1]) == CO._canon_bytes(f1) and CO._canon_bytes(got[k2]) == CO._canon_bytes(f2)
    assert st.keys(f1["stamp"], SET, f1["zones_key"]) == {k1, k2}
    st.close()


def test_rows_of_before_h235_are_read_and_migrated(base, tmp_path):
    p = tmp_path / "old.sqlite"
    db = sqlite3.connect(str(p))
    db.execute("CREATE TABLE facts (key TEXT PRIMARY KEY, interior TEXT, shape TEXT, stamp TEXT, fset TEXT, zones TEXT, made TEXT, data BLOB)")
    f = base["facts"]
    k = CO.facts_key("int-a", "shape-1", f["stamp"], SET, f["zones_key"])
    db.execute("INSERT INTO facts VALUES (?,?,?,?,?,?,?,?)", (k, "int-a", "shape-1", f["stamp"], SET, f["zones_key"], "t", CO.FactsStore._pack(f)))
    db.commit()
    db.close()
    st = CO.FactsStore(p)
    assert CO._canon_bytes(st.get_many([k])[k]) == CO._canon_bytes(f)
    assert st.migrate() == {"rows": 1, "moved": 1, "content_new": 1, "kept": 0}
    assert st.db.execute("SELECT data IS NULL, ckey FROM facts").fetchone() == (1, CO.content_key_of(f))
    assert CO._canon_bytes(st.get_many([k])[k]) == CO._canon_bytes(f)
    assert st.migrate()["rows"] == 0
    st.close()


# ------------------------------------------------------------------------------------- the fill's reading function ---

def test_lookup_hit_and_miss(base, tmp_path):
    c = tmp_path / "f.sqlite"
    b, p, f, files = base["fx"]["brief"], base["fx"]["plan"], base["facts"], base["files"]
    assert CO.lookup_facts(b, p, files, furniture_set=SET, cache=c) is None
    ck = CO.store_facts(b, p, f, cache=c)
    assert ck == CO.content_key_of(f)
    b2 = _other(b)
    p2 = dict(p, source={"kind": "project"}, adapted_from="project:x:id")
    got = CO.lookup_facts(b2, p2, files, furniture_set=SET, cache=c)
    assert got is not None and got["brief"] == b2 and got["plan"] == p2
    assert CO._canon_bytes(dict(got, brief=b, plan=p)) == CO._canon_bytes(f)
    J = CO.Judge(files)
    assert J.judge(got) == J.judge(CO.facts_of(b2, p2, files, furniture_set=SET))
    t = RU.target_of(b)
    pm = RU.place_on(t, {k: p[k] for k in ("legend", "grid", "doors", "open") if k in p}, "mx", None)["plan"]
    assert CO.lookup_facts(b, pm, files, furniture_set=SET, cache=c) is None
    assert CO.lookup_facts(b, p, files, furniture_set="pinned", cache=c) is None


def test_unfurnished_facts_are_refused_and_never_read(base, tmp_path):
    c = tmp_path / "f.sqlite"
    b, p = base["fx"]["brief"], base["fx"]["plan"]
    bare = dict(copy.deepcopy(base["facts"]), furnished=False)
    with pytest.raises(ValueError):
        CO.store_facts(b, p, bare, cache=c)
    st = CO.FactsStore(c)
    with pytest.raises(ValueError):
        st.put("int-a", "shape-1", bare)
    with pytest.raises(ValueError):
        st.put_content(bare)
    st.db.execute("INSERT INTO content VALUES (?,?,?,?,?,?)", (CO.content_key_of(bare), bare["stamp"], SET, bare["zones_key"], "t", st._pack(bare)))
    st.commit()
    st.close()
    assert CO.lookup_facts(b, p, base["files"], furniture_set=SET, cache=c) is None


def test_store_facts_refuses_facts_of_another_plan(base, tmp_path):
    b, p = base["fx"]["brief"], base["fx"]["plan"]
    other = dict(p, grid=list(reversed(p["grid"])))
    with pytest.raises(ValueError):
        CO.store_facts(b, other, base["facts"], cache=tmp_path / "f.sqlite")


# ------------------------------------------------------------------- the fill's functions from several threads (H238) ---
# The studio's server runs every fill in a thread of its own; `lookup_facts` and `store_facts` must work from any thread
# of the process without the caller doing anything (only public names below). The variants are the fixture's facts with
# another grid row order: other plans, so other content keys (stored facts, not measured ones: these tests are of the store).

def _variants(base, n: int) -> list[tuple[dict, dict, dict]]:
    b, p, f = base["fx"]["brief"], base["fx"]["plan"], base["facts"]
    out = []
    for i in range(n):
        pi = dict(copy.deepcopy(p), grid=list(p["grid"][i % len(p["grid"]):]) + list(p["grid"][:i % len(p["grid"])]) + ["x" * (i + 1)])
        fi = dict(copy.deepcopy(f), plan=pi)
        out.append((b, pi, fi))
    assert len({CO.content_key_of(x[2]) for x in out}) == n
    return out


def _in_thread(fn, *args):
    res = {}

    def run():
        try:
            res["value"] = fn(*args)
        except BaseException as e:  # noqa: BLE001
            res["error"] = e
    t = threading.Thread(target=run)
    t.start()
    t.join(120)
    assert not t.is_alive()
    if "error" in res:
        raise res["error"]
    return res.get("value")


def test_a_lookup_from_another_thread_after_the_first_has_read(base, tmp_path):
    c = tmp_path / "f.sqlite"
    b, p, f, files = base["fx"]["brief"], base["fx"]["plan"], base["facts"], base["files"]
    CO.store_facts(b, p, f, cache=c)
    assert CO.lookup_facts(b, p, files, furniture_set=SET, cache=c) is not None
    first = _in_thread(lambda: CO.lookup_facts(b, p, files, furniture_set=SET, cache=c))
    second = _in_thread(lambda: CO.lookup_facts(b, p, files, furniture_set=SET, cache=c))     # a thread made after the first read
    assert first is not None and second is not None
    assert CO._canon_bytes(second) == CO._canon_bytes(f)


def test_concurrent_lookups_from_several_threads_give_the_right_facts(base, tmp_path):
    c = tmp_path / "f.sqlite"
    files = base["files"]
    vs = _variants(base, 6)
    for b, p, f in vs:
        CO.store_facts(b, p, f, cache=c)
    want = [CO._canon_bytes(f) for _b, _p, f in vs]
    start = threading.Barrier(8)
    errors, wrong = [], []

    def worker(k):
        try:
            start.wait(60)
            for r in range(15):
                i = (k + r) % len(vs)
                b, p, _f = vs[i]
                got = CO.lookup_facts(b, p, files, furniture_set=SET, cache=c)
                if got is None or CO._canon_bytes(got) != want[i]:
                    wrong.append((k, i))
        except BaseException as e:  # noqa: BLE001
            errors.append(f"{type(e).__name__}: {e}")
    ts = [threading.Thread(target=worker, args=(k,)) for k in range(8)]
    for t in ts:
        t.start()
    for t in ts:
        t.join(120)
    assert not errors, errors[:3]
    assert not wrong


def test_two_threads_storing_different_plans_are_both_found(base, tmp_path):
    c = tmp_path / "f.sqlite"
    files = base["files"]
    vs = _variants(base, 2)
    CO.lookup_facts(*vs[0][:2], files, furniture_set=SET, cache=c)          # a reader kept by this thread first
    start = threading.Barrier(2)
    errors, keys = [], []

    def worker(i):
        try:
            start.wait(60)
            b, p, f = vs[i]
            keys.append(CO.store_facts(b, p, f, cache=c))
        except BaseException as e:  # noqa: BLE001
            errors.append(f"{type(e).__name__}: {e}")
    ts = [threading.Thread(target=worker, args=(i,)) for i in range(2)]
    for t in ts:
        t.start()
    for t in ts:
        t.join(120)
    assert not errors, errors
    assert sorted(keys) == sorted(CO.content_key_of(f) for _b, _p, f in vs)
    for b, p, f in vs:
        assert CO._canon_bytes(CO.lookup_facts(b, p, files, furniture_set=SET, cache=c)) == CO._canon_bytes(f)
    st = CO.FactsStore(c)                                                    # and in the file, through another connection
    try:
        assert st.content_keys() == set(keys)
    finally:
        st.close()


def test_a_kept_reader_sees_rows_written_by_another_connection_and_a_store_replaced(base, tmp_path):
    """The fill-ahead migrates and adds rows through its own connection while the fill's reader is kept: the reader sees
    them at once. A store file replaced (after `close_readers`, as a file kept open cannot be replaced on Windows) is read
    anew, never the old rows."""
    c = tmp_path / "f.sqlite"
    files = base["files"]
    (b0, p0, f0), (b1, p1, f1) = _variants(base, 2)
    assert CO.lookup_facts(b0, p0, files, furniture_set=SET, cache=c) is None   # the reader is kept now
    st = CO.FactsStore(c)
    st.put_content(f0)
    st.commit()
    st.migrate()
    st.close()
    assert CO.lookup_facts(b0, p0, files, furniture_set=SET, cache=c) is not None
    other = tmp_path / "other.sqlite"
    st = CO.FactsStore(other)
    st.put_content(f1)
    st.commit()
    st.close()
    CO.close_readers()
    os.replace(other, c)
    assert CO.lookup_facts(b0, p0, files, furniture_set=SET, cache=c) is None
    assert CO.lookup_facts(b1, p1, files, furniture_set=SET, cache=c) is not None


# -------------------------------------------------------------------------------------------------- the fill-ahead ---

def _catalogue(tmp: Path, recs: list[dict]) -> Path:
    (tmp / "setups").mkdir(parents=True)
    (tmp / "setups" / "s.json").write_text(json.dumps({"shapes": recs}), encoding="utf-8")
    (tmp / "shapes.json").write_text(json.dumps({"shapes": [{"shape_id": r["shape_id"], "n_apartments": 1} for r in recs]}), encoding="utf-8")
    return tmp / "shapes.json"


def test_the_fill_ahead_keys_are_the_keys_of_the_reuse_search(base, tmp_path):
    """Both fixtures as staged designs; the catalogue: each fixture's own arrangement and the mirror images of the
    rectangle's. Every shape-tier placement of the fill-ahead is measured and stored; then `reuse.search` (its public
    function, the staged interiors given as the project's designs) on each catalogue brief written as the app writes it
    (other id, place in the building, source) places exactly those plans, and each is found by `lookup_facts`."""
    files = base["files"]
    fr, fl = _fx("rect_3r"), _fx("l_4r")
    rows = [{"id": f["id"], "source": "stage:x", "brief": f["brief"], "plan": f["plan"], "apt_type": f["apt_type"]} for f in (fr, fl)]
    designs = FA.designs_of(rows)
    assert [d["kind"] for d in designs] == ["project", "project"]
    rr, rl = CO.record_of(fr["brief"]), CO.record_of(fl["brief"])
    recs = [rr, rl] + [_mirror_rec(rr, q) for q in ("mx", "my", "mxy")]
    briefs = FA.catalogue_briefs(_catalogue(tmp_path / "cat", recs))
    assert len(briefs) >= 2
    stamp, zkey = base["stamp"], base["zkey"]
    home = config.resolve_home(None).path
    pls = FA.plan_placements(briefs, designs, home, stamp, SET, zkey)
    assert {x["interior"] for x in pls} == {fr["id"], fl["id"]}
    assert any(x["sym"] != "id" for x in pls)
    c = tmp_path / "f.sqlite"
    st = CO.FactsStore(c)
    for x in pls:
        st.put_content(CO.facts_of(briefs[x["brief"]]["brief"], x["plan"], files, furniture_set=SET))
    st.commit()
    st.close()
    pd = [{"id": f["id"], "outline_key": f["outline_key"], "type": f["apt_type"], "plan": f["plan"], "brief": f["brief"]} for f in (fr, fl)]
    cap = []

    def stub(brief, plan, fl_, zl, ruleset=None):
        x = sys._getframe(1).f_locals["x"]
        cap.append((x["design"]["id"], x["sym"], x["fit"], plan))
        return {"run": None, "comp": {"values": {}}, "check": None, "measures": {}, "valid": False, "target_met": False, "failed": [], "judge": []}
    keys_search = set()
    orig = RU._evaluate
    RU._evaluate = stub
    try:
        for e in briefs:
            ab = _other(e["brief"])
            cap.clear()
            RU.search(ab, conditions={"fit": "shape", "sources": ["project"]}, project_designs=pd, files=files, home=home, limit_eval=10 ** 6,
                      pictures=False)
            for _iid, _q, fit, plan in cap:
                assert fit == "shape"
                assert CO.lookup_facts(ab, plan, files, furniture_set=SET, cache=c) is not None
                keys_search.add(CO.content_key(ab, plan, stamp, SET, zkey))
    finally:
        RU._evaluate = orig
    assert keys_search == {x["ckey"] for x in pls}


def test_the_command_on_the_h220_stage_is_resumable(tmp_path, monkeypatch):
    """`facts_ahead.build_ahead` on H220's fixture stage (three interiors) in a copy of the archive: the catalogue is the
    arrangements the three were designed on; a first run measures, a second finds everything."""
    sys.path.insert(0, str(HERE))
    from archive_copy import make_copy
    monkeypatch.setattr(FS, "_process", [None])     # H238: the switch below is taken back after the test
    FS.set_process(SET)
    home = make_copy(tmp_path / "home")
    stage = home / "scratch" / "archive_refill"
    shutil.copytree(Path(__file__).resolve().parents[1] / "fixtures" / "h220_stage", stage)
    stages = [stage / "designed", stage / "cured"]
    rows = []
    for s in stages:
        rows += CO.staged_interiors(s, home)
    ids = {r["id"] for r in rows if not r.get("left_out")}
    assert len(ids) == 3
    recs = {}
    for r in rows:
        rec = CO.record_of(r["brief"])
        recs[rec["shape_id"]] = rec
    shapes = _catalogue(tmp_path / "cat", list(recs.values()))
    c = tmp_path / "f.sqlite"
    r1 = FA.build_ahead(None, None, home, shapes=[shapes], stage=stages, cache=c, procs=1, hashes=ids, progress=lambda s: None,
                        out=tmp_path / "ahead.json")
    assert r1["failed"] == [], r1["failed"]
    assert r1["accepted"] >= 1 and r1["placements"] >= r1["accepted"]
    assert r1["measured"] + r1["found"] == r1["distinct"]
    r2 = FA.build_ahead(None, None, home, shapes=[shapes], stage=stages, cache=c, procs=1, hashes=ids, progress=lambda s: None)
    assert r2["measured"] == 0 and r2["found"] == r2["distinct"] == r1["distinct"]
    doc = json.loads((tmp_path / "ahead.json").read_text(encoding="utf-8"))
    assert len(doc["items"]) == r1["placements"]
