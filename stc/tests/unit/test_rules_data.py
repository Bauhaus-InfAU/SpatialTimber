"""Rule sets as data (H004): canonical files, origins and sources, every parameter equal to the vendored code and to the
design-time rule-set blobs, the contents of each rule set, resolved ids and hashes, and overlays.

Rebuild R5: the old code's constants, the sha256 of the source files the rule data names and the design-time blobs are
recorded in `tests/fixtures/golden_paper/` (`stc/tools/fixtures/record_paper_goldens.py` at commit af53bf8, removed in slice 4, made while the old clone was
there); the tests compare the rule data with them instead of loading the old code."""
from __future__ import annotations

import hashlib
import json
import re

import pytest

import _rules_e12 as H
import neutral_rulesets as T
from _rules_fixtures import apartment_2r, with_room
from stc.archive.store import canonical_line
from stc.evals import rules as R
from stc.evals import rulesets as RS

GOLDEN = H.GOLDEN
SOURCES = H.golden("rules_data")["sources"]       # path named by the rule data -> {root, sha256} as the old clone held it
RULESETS = ["base-2026-10-13", "e12-kitchen-zone+R11", "e12-kitchen-zone+R11+R12", "e12-kitchen-zone+entry-a",
            "e12-round1-no-kitchen-zone"]
# the two neutral test rule sets (tests/fixtures/rulesets/, R5): the rules, gate and ranking of the removed release rule sets
TEST_SETS = [T.R12, T.PLAIN]
RANKINGS = ["exception-t029", "exception-v2", "exception-v3", "exception-v4", "interior-choice-v5"]
LABEL_MAPS = ["legacy-2026-10", "legacy-2026-10+door2"]
OVERLAYS = ["gate-D1a"]
# the rule sets of the plan's model M2 (H117), `model_<id>.json`: not archive rule sets until package P5
MODEL_SETS = ["base-2026-10-21", "base-2026-10-22"]


def lib(rule, version):
    return RS.library_rule(rule, version)


def leaf(rule: dict, measure: str) -> dict:
    found = [l for l in RS._leaves(rule) if l["measure"] == measure]
    assert len(found) == 1, (rule["rule"], measure)
    return found[0]


@pytest.fixture(scope="module")
def e10():
    """E10 rules.py as E12's checker imports it: its constants, recorded."""
    return H.constants()["e10"]


@pytest.fixture(scope="module")
def ck():
    """E12 check.py: its constants, recorded."""
    return H.constants()["check"]


# ------------------------------------------------------------------------------------------------ files --------------

def test_every_data_file_is_canonical_json():
    files = sorted(RS.data_dir().glob("*.json"))
    assert len(files) == 1 + len(RULESETS) + len(RANKINGS) + len(LABEL_MAPS) + len(OVERLAYS) + len(MODEL_SETS)
    for p in files:
        b = p.read_bytes()
        assert b == canonical_line(json.loads(b.decode("utf-8"))), p.name
        assert b"\r" not in b


def test_the_test_rule_sets_are_canonical_json_and_no_package_data():
    for rid in TEST_SETS:
        b = (T.DIR / f"ruleset_{rid}.json").read_bytes()
        assert b == canonical_line(json.loads(b.decode("utf-8"))) and b"\r" not in b
        assert rid not in RS.ruleset_ids()


def res(rid: str, overlays=()) -> dict:
    """A rule set resolved: a test rule set from its file, any other from the package data."""
    return T.resolve(rid, overlays) if rid in T.IDS else RS.resolve(rid, overlays)


def test_ids():
    assert RS.ruleset_ids() == RULESETS
    assert RS.ranking_ids() == RANKINGS
    assert RS.label_map_ids() == LABEL_MAPS
    assert RS.overlay_ids() == OVERLAYS


def test_every_rule_has_origin_and_sources_that_exist():
    # a source is a vendored file (relative to sources/caadria/) or, for the rules decided in the old repository (the
    # rule set of the plan's model M2, H117), a file of that repository (docs/open_walls.md, src/stc/plan2.py); each was
    # there when the goldens were recorded (rebuild R5)
    for (rid, ver), r in RS.library().items():
        o = r["origin"]
        assert o.get("decision") and o.get("by") and re.fullmatch(r"\d{4}-\d{2}-\d{2}", o.get("date", "")), (rid, ver)
        assert r.get("source"), (rid, ver)
        for s in r["source"]:
            assert set(s) == {"path", "lines", "what"} and s["what"], (rid, ver, s)
            assert s["path"] in SOURCES, (rid, ver, s["path"])
        R.compile_rule(r)


def test_rankings_and_label_map_have_origin_and_sources():
    for rid in RANKINGS:
        rk = RS.raw_ranking(rid)
        assert rk["origin"] and all(o.get("decision") and o.get("by") and o.get("date") for o in rk["origin"])
        for s in rk["source"]:
            assert SOURCES.get(s["path"], {}).get("root") == "sources/caadria", (rid, s["path"])
    for lid in LABEL_MAPS:
        lm = RS.raw_label_map(lid)
        for s in lm["source"]:
            assert SOURCES.get(s["path"], {}).get("root") == "sources/caadria", (lid, s["path"])


# ------------------------------------------------------------------------------------------------ parameters ---------

def test_parameters_equal_e10_rules_and_e12_check(e10, ck):
    assert lib("R2", 1)["param"]["by_room_type"] == e10["MIN_AREA_M2"]
    assert lib("R3", 1)["param"]["by_room_type"] == e10["MIN_WIDTH_GRIDS"]
    r6 = lib("R6", 1)
    assert set(r6["applies_to"]["room_types"]) == set(e10["HABITABLE"]) == set(e10["MAX_ASPECT"])
    assert {r6["param"]} == set(e10["MAX_ASPECT"].values())
    r7 = lib("R7", 1)
    assert r7["param"] == e10["FACADE_MIN_GRIDS"] and set(r7["applies_to"]["room_types"]) == set(e10["HABITABLE"])
    assert lib("R4'", 1)["param"] == ck["MAX_CORNERS_E12"]
    assert leaf(lib("F60", 1), "apartment.furnisher.score")["param"] == ck["SCORE_T"]
    r10 = lib("R10", 1)
    assert r10["param"] == e10["OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS"] and r10["adjacency_min_grids"] == e10["SHARED_EDGE_MIN_GRIDS"]
    assert leaf(lib("DOOR", 1), "door.run_grids")["param"] == e10["SHARED_EDGE_MIN_GRIDS"]
    assert "pos - hit[2] < 0.75 or hit[3] - pos < 0.75" in ck["line_398"]                # check.py line 398
    assert leaf(lib("DOOR", 1), "door.end_distance_grids")["param"] == 0.75
    for v in (3, 4):
        a = lib("R8", v)["args"]
        assert set(a["hubs"]) == set(e10["HUBS"]) and a["open_kitchen_min_shared_run_grids"] == e10["SHARED_EDGE_MIN_GRIDS"]
    assert lib("R8", 4)["args"]["entry_via_open_kitchen"]["min_shared_run_grids"] == e10["OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS"]
    assert "entry_via_open_kitchen" not in lib("R8", 3)["args"] and e10["ENTRY_INTO_OPEN_KITCHEN"] is False
    r1 = lib("R1", 2)["args"]
    assert r1["required"] == {t: p["required"] for t, p in e10["PROGRAMME"].items()}
    assert r1["optional_at_most_once"] == {t: [o for o in p["optional"] if o != "Kitchen"] for t, p in e10["PROGRAMME"].items()}
    assert lib("R1", 1)["args"]["optional_at_most_once"] == {t: p["optional"] for t, p in e10["PROGRAMME"].items()}
    assert e10["KITCHEN_RULE"] == "zone" and r1["kitchens_exactly"] == 1


def test_parameters_equal_r11_doorwall_gate_and_choice_code():
    c = H.constants()
    assert lib("R11", 1)["param"] == c["r11"]["KITCHENS"]
    assert set(lib("R8", 3)["args"]["hubs"]) == set(c["r11"]["ENTRY_ALLOWED"])
    assert leaf(lib("R12", 1), "apartment.entrance_entries")["param"] == c["doorwall_t04"]["DOOR_CELLS"] == 2
    assert c["v4_designer"]["GATE"] == [90.0] and leaf(lib("D1a", 1), "apartment.furnisher.score")["param"] == 90
    ck = RS.raw_ranking("interior-choice-v5")
    assert ck["pairwise"]["args"]["threshold"] == c["interior_alternatives"]["THRESHOLD"]
    orders = {item[0]: item[2]["order"] for item in ck["order"] if len(item) > 2 and "order" in item[2]}
    assert orders["placement.source"] == c["t029build"]["SRC_ORDER"]
    assert orders["placement.sym"] == c["t029build"]["SYM_ORDER"]


@pytest.mark.parametrize("ruleset_id", ["e12-kitchen-zone+R11", "e12-kitchen-zone+entry-a"])
def test_design_time_sets_equal_their_blobs(ruleset_id):
    rs = RS.resolve(ruleset_id)
    blob_path = GOLDEN / "blobs" / rs["blob"]["sha256"]            # design_archive/provenance/blobs/, recorded
    raw = blob_path.read_bytes()
    assert hashlib.sha256(raw.replace(b"\r\n", b"\n")).hexdigest() == rs["blob"]["sha256"]
    b = json.loads(raw.decode("utf-8"))
    assert b["id"] == rs["blob"]["id"] == ruleset_id
    p = b["params"]
    rules = {(r["rule"], r["version"]): r for r in rs["rules"]}
    assert rules[("R2", 1)]["param"]["by_room_type"] == p["MIN_AREA_M2"]
    assert rules[("R3", 1)]["param"]["by_room_type"] == p["MIN_WIDTH_GRIDS"]
    assert sorted(rules[("R6", 1)]["applies_to"]["room_types"]) == p["HABITABLE"] == sorted(p["MAX_ASPECT"])
    assert {rules[("R6", 1)]["param"]} == set(p["MAX_ASPECT"].values())
    assert rules[("R7", 1)]["param"] == p["FACADE_MIN_GRIDS"]
    assert rules[("R4'", 1)]["param"] == p["MAX_CORNERS_E12"]
    assert leaf(rules[("F60", 1)], "apartment.furnisher.score")["param"] == p["SCORE_T"]
    assert rules[("R10", 1)]["param"] == p["OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS"]
    r8 = [r for r in rs["rules"] if r["rule"] == "R8"]
    assert len(r8) == 1 and sorted(r8[0]["args"]["hubs"]) == p["HUBS"]
    assert ("entry_via_open_kitchen" in r8[0]["args"]) == p["ENTRY_INTO_OPEN_KITCHEN"]
    r1 = rules[("R1", 2)]["args"]
    assert r1["required"] == {t: v["required"] for t, v in p["PROGRAMME"].items()}
    assert ("R11" in {r["rule"] for r in rs["rules"]}) == (b["r11"] is not None)


def test_round1_blob_says_not_recoverable_and_the_set_is_flagged():
    rs = RS.resolve("e12-round1-no-kitchen-zone")
    b = json.loads((GOLDEN / "blobs" / rs["blob"]["sha256"]).read_bytes().decode("utf-8"))
    assert b["params"] is None and "not recoverable" in b["source"]
    assert rs["status"] == "reconstructed"
    assert all(r.get("reconstructed") for r in rs["rules"] if (r["rule"], r["version"]) in {("R1", 1), ("R2", 2)})


# ------------------------------------------------------------------------------------------------ rule-set contents --

def _ids(rs):
    return [(r["rule"], r["version"]) for r in rs["rules"]]


def test_test_sets_and_base_contents():
    b30, a40, base = (res(x) for x in (T.PLAIN, T.R12, "base-2026-10-13"))
    core = {("parse", 1), ("S1", 1), ("S2", 1), ("R1", 2), ("R2", 1), ("R3", 1), ("R4'", 1), ("R6", 1), ("DOOR", 1), ("R7", 1),
            ("R8", 3), ("R10", 1), ("R11", 1), ("F60", 1), ("D1a", 1)}
    assert set(_ids(b30)) == core
    assert set(_ids(a40)) == core | {("R12", 1)}
    assert set(_ids(base)) == core | {("R12", 1), ("DOOR", 2), ("R13", 1)}
    assert b30["gate"] == a40["gate"] == base["gate"] == ["D1a"]
    assert set(b30["valid"]) == {r for r, _ in core} - {"D1a"}
    assert set(a40["valid"]) == set(b30["valid"]) | {"R12"}
    assert set(base["valid"]) == set(a40["valid"]) | {"R13"}
    assert b30["ranking"]["ranking"] == "exception-t029" and a40["ranking"]["ranking"] == "exception-v3"
    assert b30["label_map"]["label_map"] == a40["label_map"]["label_map"] == "legacy-2026-10"
    assert base["label_map"] is None                       # exact rule ids from now on (AR8)
    v3 = a40["ranking"]
    assert v3["eligible"] == {"none_failed": ["parse", "S1", "S2", "R7"]}
    for rk in (b30["ranking"], a40["ranking"]):
        assert rk["label_map"]["label_map"] == "legacy-2026-10" and rk["early_stop"] == "e12" and rk["deficit_round"] == 4


def test_design_time_contents():
    r11, r12, ea, r1 = (RS.resolve(x) for x in ("e12-kitchen-zone+R11", "e12-kitchen-zone+R11+R12", "e12-kitchen-zone+entry-a",
                                                 "e12-round1-no-kitchen-zone"))
    # H006 (2026-10-14): the design-time sets hold the validity rules only; the gate in force at design time is the
    # occurrence's protocol (overlay gate-D1a for the brief designs)
    assert set(_ids(r11)) | {("D1a", 1)} == set(_ids(res(T.PLAIN)))
    for rs in (r11, r12, ea):
        assert rs["gate"] == [] and ("D1a", 1) not in _ids(rs)
    gated = RS.resolve("e12-kitchen-zone+R11", [RS.raw_overlay("gate-D1a")])
    assert gated["gate"] == ["D1a"] and set(_ids(gated)) == set(_ids(res(T.PLAIN)))
    assert gated["valid"] == res(T.PLAIN)["valid"]
    assert set(_ids(r12)) == set(_ids(r11)) | {("R12", 1)}
    assert ("R11", 1) not in _ids(ea) and ("R8", 4) in _ids(ea) and ("R8", 3) not in _ids(ea)
    assert ("R10", 1) not in _ids(r1) and ("R11", 1) not in _ids(r1) and ("R1", 1) in _ids(r1) and ("R2", 2) in _ids(r1)
    assert r1["gate"] == []
    for rs in (r11, r12, ea, r1):
        assert rs["kind"] == "design_time" and rs["ranking"] is None


def test_every_rule_set_and_ranking_compiles():
    from stc.evals import rankings as K
    for rid in RULESETS + TEST_SETS:
        rs = res(rid)
        R.compile_ruleset(rs)
        if rs["ranking"]:
            K.compile_ranking(rs["ranking"])
    for rid in RANKINGS:
        K.compile_ranking(RS.resolve_ranking(rid))


# ------------------------------------------------------------------------------------------------ ids and hashes -----

def test_hashes_are_stable_and_distinct():
    h1 = {rid: RS.ruleset_hash(res(rid)) for rid in RULESETS + TEST_SETS}
    h2 = {rid: RS.ruleset_hash(res(rid)) for rid in RULESETS + TEST_SETS}
    assert h1 == h2 and len(set(h1.values())) == len(RULESETS + TEST_SETS)
    for rid in RULESETS + TEST_SETS:
        b = RS.ruleset_bytes(res(rid))
        assert hashlib.sha256(b).hexdigest() == h1[rid] and b.endswith(b"\n") and b.count(b"\n") == 1


BEDROOM_12 = {"overlay": "bedroom-12m2", "base": T.R12, "title": "Bedroom at least 12 m2",
              "set": [{"rule": "R2", "param": {"by_room_type": {"Bedroom": 12}}}]}


def test_overlay_bedroom_12_gives_a_new_id_and_hash_and_leaves_the_base_unchanged():
    base = res(T.R12)
    base_hash = RS.ruleset_hash(base)
    ov = RS.apply_overlay(base, BEDROOM_12)
    sha = RS.overlay_sha256(BEDROOM_12)
    assert ov["ruleset"] == f"{T.R12}+{sha}"
    assert RS.ruleset_hash(ov) != base_hash
    assert RS.ruleset_hash(base) == base_hash == RS.ruleset_hash(res(T.R12))     # base untouched
    assert ov["base"] == {"ruleset": T.R12, "hash": base_hash}
    r2 = [r for r in ov["rules"] if r["rule"] == "R2"][0]
    assert r2["param"]["by_room_type"] == dict(lib("R2", 1)["param"]["by_room_type"], Bedroom=12)
    assert r2["overlay"] == sha
    assert res(T.R12, [BEDROOM_12]) == ov
    # a bedroom of 28 cells (10.94 m2) passes the test rule set and fails the overlay; 31 cells (12.11 m2) passes both
    m28 = apartment_2r()
    m31 = with_room(apartment_2r(), "b", cells=31, area_m2=round(31 * 0.390625, 3))
    cb, co = R.compile_ruleset(base), R.compile_ruleset(ov)
    assert cb.evaluate(m28)["passed"] is True and co.evaluate(m28)["passed"] is False
    assert co.evaluate(m28)["failed"] == ["R2", "D1a"]
    assert cb.evaluate(m31)["passed"] is True and co.evaluate(m31)["passed"] is True


def test_overlay_add_drop_and_leaf():
    base = res(T.R12)
    ov = {"overlay": "t", "base": T.R12, "drop": ["R6"], "add": [{"rule": "R13", "version": 1}],
          "set": [{"rule": "D1a", "leaf": "apartment.furnisher.score", "param": 95}]}
    out = RS.apply_overlay(base, ov)
    assert "R6" not in {r["rule"] for r in out["rules"]} and "R6" not in out["valid"]
    assert "R13" in out["valid"]
    assert leaf([r for r in out["rules"] if r["rule"] == "D1a"][0], "apartment.furnisher.score")["param"] == 95
    with pytest.raises(R.RuleError):
        RS.apply_overlay(base, {"overlay": "x", "base": T.PLAIN, "drop": ["R6"]})
    with pytest.raises(R.RuleError):
        RS.apply_overlay(base, {"overlay": "x", "set": [{"rule": "R99", "param": 1}]})
    two = RS.apply_overlay(RS.apply_overlay(base, BEDROOM_12), ov)
    assert two["ruleset"].count("+") == 2 and len(two["overlays"]) == 2
