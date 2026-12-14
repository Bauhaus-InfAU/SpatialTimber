"""Tests 4 and 5 of archive_design.md section 5, over the import of fixture `runs`, and the SQLite index.

- Test 4, a rule change moves nothing: the overlay "Bedroom at least 12 m2" (R2, by_room_type Bedroom 12) turns a named
  passing slot placement with a bedroom between 10 and 12 m2 into failed; every file under drawings/, shapes/, tables/
  and measures/ keeps its hash, and in the SQLite index only `status_cache` changes (the other tables' rows are equal).
- Test 5, a viewer filter with a parameter: the width filter (every habitable room at least k grids wide, `room.
  min_width_grids`) for k = 4, 5, 6 and the daylight filter (no habitable daylight space with area beyond D grids of a
  window, `apartment.rooms_with_dark_area[D]`) for D = 6, 7, 9, 10 give pass counts that do not increase as the filter
  tightens; at the release parameter the filter equals the release result: width k = 4 passes exactly the placements
  whose R3 (release rule set) passes in every habitable room; the daylight measure at D = 6, 7, 9, 10 summed over each
  release building's apartments equals that building's frozen `m_rooms_dark` (D = 6) and `m_rooms_dark_D7`, `_D9`,
  `_D10` of `variants.csv`.

Rebuild R5: the two daylight tests against the paper's `apartments.csv` and `variants.csv` (read through the paper
importer's `sources`) went with that reader. The fixture `runs` (the full paper import) has had no importer since R1.
"""
from __future__ import annotations

import json

import pytest

from stc import config
from stc.archive import index as IX
from stc.archive.store import tree_sha256
from stc.evals import rules as R
from stc.evals.status import Archive, Evaluator

WORK = config.scratch_dir() / "test_import"
REPORT = WORK / "status_rules_report.json"
HABITABLE = ["Living room", "Studio", "Bedroom", "Children", "Kitchen"]
_report: dict = {}


def _save(k, v):
    _report[k] = v
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(_report, indent=1, sort_keys=True, default=str), encoding="utf-8")


@pytest.fixture(scope="module")
def arc(runs):
    return Archive(runs["home"])


@pytest.fixture(scope="module")
def ev(arc):
    return Evaluator(arc)


def _releases(arc) -> dict[str, dict]:
    """{brief: release record} of the import's `releases/` folder, read as data (R5: the reader `Archive.releases` went)."""
    out = {}
    for p in sorted((arc.root / "releases").glob("*.json")):
        doc = json.loads(p.read_bytes().decode("utf-8"))
        out[doc["brief"]] = doc
    return out


def _hashes(home, subdirs=("drawings", "shapes", "tables", "measures", "rulesets", "releases", "blobs")):
    root = home / "archive"
    return {d: tree_sha256(root / d) for d in subdirs}


# ------------------------------------------------------------------------------------------------ index ---------------

@pytest.mark.slow
def test_index_builds_from_the_files(runs, arc):
    rep = IX.build(runs["home"], keep_cache=False)
    c = rep["counts"]
    _save("index build", rep)
    assert c["placements"] == len(arc.placements) and c["occurrences"] == len(arc.occurrences)
    assert c["apt_measures"] == len(arc.measures("geom")) and c["picks"] == 30      # R5: the index has no releases table
    assert rep["seconds"] < 120


# ------------------------------------------------------------------------------------------------ test 4 --------------

@pytest.mark.slow
def test_4_overlay_bedroom_12_changes_only_the_status_cache(runs, arc, ev):
    home = runs["home"]
    if not (arc.root / IX.INDEX_NAME).exists():
        IX.build(home)
    # a named passing slot placement with a bedroom between 10 and 12 m2: the first by (brief, record, slot)
    named = None
    for brief in ("A40-3S", "B30-3S"):
        rel = _releases(arc)[brief]
        for rid, e in sorted(rel["records"].items()):
            if not e["slots"] or e["exception"]:
                continue
            for slot, s in sorted(e["slots"].items()):
                m = ev.mdict(s["pl_id"])
                beds = [r["area_m2"] for r in m["rooms"] if r["type"] == "Bedroom"]
                if beds and any(10 <= a < 12 for a in beds) and ev.evaluate(rel["ruleset"]["id"], s["pl_id"])["passed"]:
                    named = (brief, rid, slot, s["pl_id"], beds)
                    break
            if named:
                break
        if named:
            break
    assert named, "no passing slot placement with a bedroom between 10 and 12 m2"
    brief, rid, slot, pl, beds = named
    base_id = _releases(arc)[brief]["ruleset"]["id"]
    overlay = {"overlay": "bedroom-at-least-12", "base": base_id, "set": [{"rule": "R2", "param": {"by_room_type": {"Bedroom": 12}}}],
               "title": "Bedroom at least 12 m2 (test 4)"}
    before = _hashes(home)
    digest0 = IX.table_digest(home)
    base_c = IX.cache_status(home, base_id)
    ov_c = IX.cache_status(home, base_id, overlays=[overlay])
    after = _hashes(home)
    digest1 = IX.table_digest(home)
    base_rows = IX.cached_status(home, base_c["hash"])
    ov_rows = IX.cached_status(home, ov_c["hash"])
    res = {"named": {"brief": brief, "record": rid, "slot": slot, "pl_id": pl, "bedrooms_m2": beds},
           "base": {k: base_c[k] for k in ("ruleset", "hash", "placements", "passed")},
           "overlay": {k: ov_c[k] for k in ("ruleset", "hash", "placements", "passed")},
           "named_base": base_rows[pl], "named_overlay": ov_rows[pl],
           "files_unchanged": {d: before[d] == after[d] for d in before}, "index_tables_unchanged": digest0 == digest1}
    _save("test 4", res)
    assert base_rows[pl]["passes"] is True
    assert ov_rows[pl]["passes"] is False and "R2" in ov_rows[pl]["failed"]
    assert ov_c["hash"] != base_c["hash"] and ov_c["passed"] < base_c["passed"]
    assert before == after
    assert digest0 == digest1


# ------------------------------------------------------------------------------------------------ test 5 --------------

def _width_filter(k: int) -> dict:
    return {"ruleset": f"filter-width-{k}", "rules": [{"rule": "filter:width", "version": 1, "level": "room",
                                                        "applies_to": {"room_types": HABITABLE}, "measure": "room.min_width_grids",
                                                        "op": ">=", "param": k, "unit": "grids", "range": [2, 8, 1]}],
            "valid": ["filter:width"], "gate": []}


def _count(arc, ev, rs: dict, pls) -> dict:
    c = R.compile_ruleset(rs)
    out = {"pass": 0, "fail": 0, "not_computable": 0}
    for p in pls:
        r = c.evaluate(ev.mdict(p))
        st = r["rules"][rs["rules"][0]["rule"]]["status"]
        out["pass" if st in ("pass", "not_applicable") else st] += 1
    return out


@pytest.mark.slow
def test_5_width_filter(arc, ev):
    pls = sorted(arc.measures("geom"))
    counts = {k: _count(arc, ev, _width_filter(k), pls) for k in (4, 5, 6)}
    # the release parameter: R3 of the release rule set asks 4 grids of every habitable room
    rel_id = _releases(arc)["A40-3S"]["ruleset"]["id"]
    r3 = [r for r in arc.ruleset(rel_id)["rules"] if r["rule"] == "R3"][0]
    assert all(r3["param"]["by_room_type"][t] == 4 for t in HABITABLE)
    rel_pass = set()
    for p in pls:
        r = ev.evaluate(rel_id, p)["rules"]["R3"]
        if r["status"] == "not_computable":
            continue
        typ = {x["char"]: x["type"] for x in ev.mdict(p)["rooms"]}
        if not any(typ.get(it.get("room")) in HABITABLE for it in r.get("items") or []):
            rel_pass.add(p)
    c4 = R.compile_ruleset(_width_filter(4))
    f_pass = {p for p in pls if c4.evaluate(ev.mdict(p))["rules"]["filter:width"]["status"] in ("pass", "not_applicable")}
    _save("test 5 width", {"counts": counts, "release_R3_habitable_pass": len(rel_pass), "filter_k4_pass": len(f_pass),
                           "symmetric_difference": len(rel_pass ^ f_pass)})
    assert counts[4]["pass"] >= counts[5]["pass"] >= counts[6]["pass"]
    assert f_pass == rel_pass
