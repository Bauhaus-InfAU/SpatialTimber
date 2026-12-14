"""H019: new designer drawings in the library (AR28), the ranking exception-v4 (AR29), the entrance requirement (AR30).

Hand-made drawings on a small 1r frame (a 10 x 10 cell studio with a notch of 6 x 2 cells) go through the designer as a
run does: the run's `scripts/check.py` (Furnisher included), the spool, `stc.designer.driver.import_spool` into a minimal
home under pytest's tmp folder (the frame's shape and shape measures, empty measure folders naming the code's versions),
then the library of that home under `base-2026-10-13`. The frame's shape is the one archive shape with the frame's cells
(`frame_shape`; rebuild R4: it was found through the paper's record link). The clone's archive is only read (the shape);
run folders go to `scratch/h019/test_runs/`, first-query staging to the tmp folder. No Codex call.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from stc import config
from stc.archive import doors as D
from stc.archive import doors_designed as DD
from stc.archive.store import Store
from stc.designer import check as CK
from stc.designer import driver as DR
from stc.designer import runfolder as RF
from stc.evals import rankings as K
from stc.evals import rulesets as RS
from stc.evals.library import Library
from stc.evals.measures import furn as FN
from stc.evals.measures import geom as GM
from stc.evals.measures import qual as QM
from stc.evals.status import Archive

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
WORK = config.scratch_dir() / "h019" / "test_runs"
BRIEF, RECORD, RULESET = "frame-test", "R1", "base-2026-10-13"      # rebuild R4: neutral run labels (were a paper brief and record)

LEG = {"a": "Studio", "b": "Kitchen", "c": "Bathroom"}
GRID = ["aaaaaabbbb"] * 4 + ["aaaaaacccc"] * 4 + ["aaaa######"] * 2
ENT = [{"room": "a", "from": "entrance", "at": [4, 0.5]}, {"room": "a", "from": "entrance", "at": [4, 1.5]}]
DB = [{"room": "b", "from": "a", "at": [6, 6.5]}, {"room": "b", "from": "a", "at": [6, 7.5]}]
DC = [{"room": "c", "from": "a", "at": [6, 2.5]}, {"room": "c", "from": "a", "at": [6, 3.5]}]
# the mirrored plan: studio on the right, entered through the building's default door on y = 2 when no entrance is drawn
GRID_M = ["bbbbaaaaaa"] * 4 + ["ccccaaaaaa"] * 4 + ["cccc######"] * 2
DOORS_M = [{"room": "b", "from": "a", "at": [4, 6.5]}, {"room": "b", "from": "a", "at": [4, 7.5]},
           {"room": "c", "from": "a", "at": [4, 2.5]}, {"room": "c", "from": "a", "at": [4, 3.5]}]
ENT_M = [{"room": "a", "from": "entrance", "at": [6.5, 2]}, {"room": "a", "from": "entrance", "at": [7.5, 2]}]
CASES = {
    "valid": (GRID, ENT + DB + DC),
    "room_without_door": (GRID, ENT + DB),                                                       # R8, R13
    "door_1cell": (GRID, ENT + [{"room": "b", "from": "a", "at": [6, 6.5]}] + DC),               # DOOR v1 + v2, R8
    "c_from_a_and_b": (GRID, ENT + DB + DC + [{"room": "c", "from": "b", "at": [7.5, 6]}, {"room": "c", "from": "b", "at": [8.5, 6]}]),  # R13 only
    "bath_3x4": (["aaaaaabbbb"] * 4 + ["aaaaaaaccc"] * 4 + ["aaaa######"] * 2,
                 ENT + DB + [{"room": "c", "from": "a", "at": [7, 2.5]}, {"room": "c", "from": "a", "at": [7, 3.5]}]),  # F60 and the gate only
    "kitchen_4x2": (["aaaaaabbbb"] * 2 + ["aaaaaaaaaa"] * 2 + ["aaaaaacccc"] * 4 + ["aaaa######"] * 2,
                    ENT + [{"room": "b", "from": "a", "at": [6.5, 8]}, {"room": "b", "from": "a", "at": [7.5, 8]}] + DC),  # R2, R3, R4'
    "no_entrance": (GRID_M, DOORS_M),                                                            # valid under the rule set; AR30 fails it
    "mirrored_with_entrance": (GRID_M, DOORS_M + ENT_M),
}


def layout(case: str, variant: str) -> dict:
    g, d = CASES[case]
    return {"shape_id": RECORD, "variant": variant, "concept": case, "legend": LEG, "grid": g, "doors": d}


@pytest.fixture(scope="module")
def arch():
    return Archive(ROOT)


def frame_shape(arch) -> str:
    """The shape id of the archive shape whose cells are the frame's (the cells of `GRID` that are not '#', rows from the
    top, cells [x, y] with y up): exactly one shape of the archive."""
    want = sorted([x, len(GRID) - 1 - r] for r, row in enumerate(GRID) for x, ch in enumerate(row) if ch != "#")
    hits = []
    for p in sorted((arch.root / "shapes").glob("*/*.json")):
        d = json.loads(p.read_bytes())
        if (d.get("W"), d.get("H")) == (len(GRID[0]), len(GRID)) and sorted(d["cells"]) == want:
            hits.append(d["shape_id"])
    assert len(hits) == 1, hits
    return hits[0]


@pytest.fixture(scope="module")
def sid(arch):
    return frame_shape(arch)


@pytest.fixture(scope="module")
def shape(arch, sid):
    return arch.shape(sid), arch.measures("shape")[sid]["shape"]


@pytest.fixture(scope="module")
def rs():
    return RS.resolve(RULESET)


@pytest.fixture(scope="module")
def measured(shape, rs):
    """{case: (measure dict, the designer's verdict)} in memory (no run folder)."""
    sh, block = shape
    out = {}
    for c in CASES:
        m = CK.measure(sh, block, layout(c, "V1"))["m"]
        out[c] = (m, CK.judge(rs, m))
    return out


def job(sid: str, shape_type: str, kind: str = "V1") -> dict:
    return {"record": RECORD, "records": [RECORD], "shape_id": sid, "type": shape_type, "kind": kind,
            "variants": ["V1"] if kind == "V1" else ["V2", "V3"], "references": []}


def make_run(name: str, sid: str, shape_type: str) -> Path:
    d = WORK / name
    if d.exists():
        shutil.rmtree(d)
    prov = DR.provenance_at_launch(DR.StandInDesigner(lambda r, x: None), session_id="test_designer_h019")
    RF.prepare(d, [job(sid, shape_type)], brief=BRIEF, brief_version="v1.0", home=ROOT, provenance=prov)
    return d


def check(run_dir: Path, name: str, lay: dict, final: bool = False):
    p = run_dir / "designs" / RECORD / f"{name}.layout.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(lay), encoding="utf-8")
    return DR.run_checker(run_dir, "check", f"../designs/{RECORD}/{name}.layout.json", *(["--final"] if final else []))


# ---- AR30: the entrance requirement ---------------------------------------------------------------------------------

def test_no_entrance_entry_fails_the_check_not_the_rule_set(measured, sid, shape):
    m, verdict = measured["no_entrance"]
    plain = CK.evaluate(RS.resolve(RULESET), m)
    assert plain["passed"] and plain["failed"] == []                      # the rule set is unchanged: it passes with the app door
    assert (m["apartment"]["entrance_entries"], m["apartment"]["entrance_source"]) == (0, "app")
    assert verdict["valid"] == "fail" and verdict["gate"] == "fail" and verdict["failed"] == ["R12", "D1a"]
    m2, v2 = measured["mirrored_with_entrance"]
    assert v2["passed"] and m2["apartment"]["entrance_source"] == "designed"
    d = make_run("V1_no_entrance", sid, shape[0]["type"])
    r = check(d, "V1", layout("no_entrance", "V1"), final=True)
    assert r.returncode == 0, r.stdout + r.stderr
    assert "VALID DESIGN: NO" in r.stdout and "FAIL R12 the drawing has no entrance entry" in r.stdout, r.stdout
    e = CK.read_checks(d, RECORD)[-1]
    assert e["failed"] == ["R12", "D1a"] and not e["valid"] and not e["accepted"]
    r = check(d, "V1_with_entrance", layout("mirrored_with_entrance", "V1"), final=True)
    assert "VALID DESIGN: YES" in r.stdout and "TARGET (gate D1 (a)" in r.stdout and CK.read_checks(d, RECORD)[-1]["accepted"]


# ---- AR29: v3 and v4 pick differently --------------------------------------------------------------------------------

def _pick(rank_id: str, measured: dict, names: list[str]) -> str:
    cr = K.compile_ranking(RS.resolve_ranking(rank_id))
    r = cr.rank([{"m": measured[n][0], "result": measured[n][1]} for n in names])
    return names[r["pick"]]


def test_the_hand_made_failures(measured):
    want = {"room_without_door": ["R8", "R13", "D1a"], "door_1cell": ["DOOR", "R8", "D1a"], "c_from_a_and_b": ["R13", "D1a"],
            "bath_3x4": ["F60", "D1a"], "kitchen_4x2": ["R2", "R3", "R4'", "F60", "D1a"]}
    for n, f in want.items():
        assert measured[n][1]["failed"] == f, (n, measured[n][1]["failed"])
    door = measured["door_1cell"][1]["rules"]["DOOR"]["items"]
    assert sorted(i["version"] for i in door) == [1, 2]


@pytest.mark.parametrize("names,v3,v4", [
    # R13 only (v3 counts nothing, v4 one failure) against the Furnisher and the gate only (neither counts)
    (["c_from_a_and_b", "bath_3x4"], "c_from_a_and_b", "bath_3x4"),
    # DOOR versions 1 and 2 with R8 (v3: door, R8; v4: door, DOOR v2, R8) against R2, R3, R4' (3 in both, smaller deficit)
    (["door_1cell", "kitchen_4x2"], "door_1cell", "kitchen_4x2"),
])
def test_v3_and_v4_pick_differently(measured, names, v3, v4):
    assert _pick("exception-v3", measured, names) == v3
    assert _pick("exception-v4", measured, names) == v4
    assert _pick("exception-v4", measured, names[::-1]) == v4


def test_finalisation_uses_v4(sid, shape, measured):
    d = make_run("V1_v4_pick", sid, shape[0]["type"])
    for n in ("c_from_a_and_b", "bath_3x4"):
        assert check(d, f"V1_{n}", layout(n, "V1")).returncode == 0
    v = DR.record_verdict(d, CK.load_run(d), RECORD)["V1"]
    assert v["status"] == "gate_exception" and v["ranking"] == "exception-v4" and v["checks"] == 2
    assert v["drawing_hash"] == next(e["drawing_hash"] for e in CK.read_checks(d, RECORD) if e["concept"] == "bath_3x4")
    assert v["failed"] == ["F60", "D1a"]


# ---- AR28: the library completes a new drawing with its designed doors only --------------------------------------------

def make_home(base: Path, arch, sid: str, shape, cases: list[str], run_name: str) -> tuple[Path, dict]:
    """A home with the frame's shape, its shape measures, empty measure folders of the code's versions and the spool of a V1
    run that checked `cases` (the first with --final). Returns (home, {case: its checks.jsonl line})."""
    h = base / run_name
    a = h / "archive"
    dst = a / Store.shape_rel(sid)
    dst.parent.mkdir(parents=True)
    shutil.copyfile(config.resolve_home().path / "archive" / Store.shape_rel(sid), dst)
    sv = arch.version("shape")
    (a / "measures" / sv).mkdir(parents=True)
    (a / "measures" / sv / f"{sid[:2]}.jsonl").write_bytes(
        (json.dumps(arch.measures("shape")[sid], sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8"))
    for v in (GM.version(), FN.version(), QM.version()):
        (a / "measures" / v).mkdir(parents=True)
    d = make_run(run_name, sid, shape[0]["type"])
    for k, c in enumerate(cases):
        assert check(d, "V1" if k == 0 else f"V1_{c}", layout(c, "V1"), final=(k == 0)).returncode == 0
    cnt = DR.import_spool(d, h)
    assert cnt["errors"] == [] and cnt["added"] == len(cases)
    return h, {e["concept"]: e for e in CK.read_checks(d, RECORD)}


def _lib(home: Path) -> Library:
    return Library(home=home, disk_cache=False)      # R5: no release facts any more (it asked for none)


def _members(L: Library, sid: str) -> tuple[dict, dict]:
    r = L.rank_shape(sid, RULESET, None)
    by_hash = {L.a.placements[pl]["drawn_hash"]: pl for pl in r["interiors"]}
    return r, by_hash


def test_the_dry_run_pair_in_the_library(tmp_path, arch, sid, shape):
    """The valid dry-run drawing is a member; the one whose bathroom has no door is measured on its drawn hash, fails
    R13 and is not eligible; the library judges both as the designer's checker did."""
    home, checks = make_home(tmp_path, arch, sid, shape, ["valid", "room_without_door"], "V1_library_pair")
    valid_h, nodoor_h = checks["valid"]["drawing_hash"], checks["room_without_door"]["drawing_hash"]
    L = _lib(home)
    assert L.protocol_drawings == {valid_h, nodoor_h}
    assert all(DD.prompt_version(o) in DD.TWO_CELL_PROMPT_VERSIONS for o in L.a.occurrences.values())
    have, miss = L.candidates(sid)
    assert have == [] and {k[0] for k in miss} == {valid_h, nodoor_h}
    w = L.measure_missing(miss, procs=2, staging=tmp_path / "stage")
    assert w["placements"] == len(miss) and w.get("drawings", 0) == 0 and w.get("lineage", 0) == 0     # nothing completed
    r, mem = _members(L, sid)
    assert set(mem) == {valid_h} and r["entries"][0]["pl_id"] == mem[valid_h]
    pls = {L.a.placements[pl]["drawn_hash"]: pl for pl in L.candidates(sid)[0]}
    for h in (valid_h, nodoor_h):
        p = L.a.placements[pls[h]]
        assert p["hash"] == h and p["completed"] is False
        assert p["door_completion"]["category"] == DD.CATEGORY and p["door_completion"]["path"] == DD.COMPLETION_PATH
    ev = L.evaluate(RULESET, list(pls.values()), None)
    assert ev[pls[nodoor_h]]["failed"] == ["R8", "R13", "D1a"] and not ev[pls[nodoor_h]]["passed"]
    assert ev[pls[valid_h]]["passed"] and r["n_eligible"] == 1
    for c, h in (("valid", valid_h), ("room_without_door", nodoor_h)):
        assert ev[pls[h]]["failed"] == checks[c]["failed"], c          # as the designer's checker judged it
    m = L.a.measure_dict(pls[nodoor_h])
    assert [x["n_doors"] for x in m["rooms"] if x["type"] == "Bathroom"] == [0]
    assert m["apartment"]["door_origins"] == {"designed": 2}           # the kitchen door; nothing inferred, no app entrance


def test_a_room_without_door_is_no_member_any_more(tmp_path, arch, sid, shape, monkeypatch):
    """Alone in its shape, the drawing whose bathroom has no door was a member through an inferred door (H016, the
    protocol test switched off); with AR28 that placement is no candidate, the drawing is measured again on its drawn
    hash and is no member."""
    home, checks = make_home(tmp_path, arch, sid, shape, ["room_without_door"], "V1_library_nodoor")
    nodoor_h = checks["room_without_door"]["drawing_hash"]
    c = D.complete(_lib(home).a.drawing(nodoor_h), shape[0], checks["room_without_door"]["sym"])
    assert c["needs_completion"] and c["inferred_rooms"] == ["c"]
    with monkeypatch.context() as mp:
        mp.setattr(DD, "protocol_drawings", lambda occs: set())
        L0 = _lib(home)
        L0.measure_missing(L0.candidates(sid)[1], procs=2, staging=tmp_path / "stage_before")
        r0, m0 = _members(L0, sid)
        assert set(m0) == {nodoor_h}                                    # the H016 finding, reproduced
        stale = m0[nodoor_h]
        assert L0.a.placements[stale]["completed"] and L0.a.placements[stale]["door_completion"]["inferred_rooms"] == ["c"]
    L1 = _lib(home)
    assert L1.protocol_drawings == {nodoor_h} and L1.stale_completion(stale)
    have, miss = L1.candidates(sid)
    assert have == [] and {k[0] for k in miss} == {nodoor_h}
    L1.measure_missing(miss, procs=2, staging=tmp_path / "stage_after")
    r1, m1 = _members(L1, sid)
    assert m1 == {} and r1["n_eligible"] == 0 and r1["n_placements"] == len(miss)
    new = L1.candidates(sid)[0][0]
    assert L1.a.placements[new]["hash"] == nodoor_h and not L1.a.placements[new]["completed"]
    assert L1.evaluate(RULESET, [new], None)[new]["failed"] == ["R8", "R13", "D1a"]
