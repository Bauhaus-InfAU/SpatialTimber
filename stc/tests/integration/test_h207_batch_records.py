"""H207: the batch judges a handed-in plan under its furniture set and writes the set and the rule set id into every record
(runs.jsonl, the run's refill.json, the provenance of a staged drawing) and the record beside the staged drawing
(judged.json). On H201's archive interior that the label swap cures (tests/integration/test_refill_h201.py), in a temporary
home; no model call."""
from __future__ import annotations

from stc import config  # rebuild R1

import argparse
import json
import sys
from pathlib import Path

import pytest

from stc.archive import refill as RF
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(config.library_root() / "tools" / "refill"))
sys.path.insert(0, str(config.library_root() / "tools" / "rounds"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import batch as BT  # noqa: E402
from test_refill_h201 import CURES, brief_key  # noqa: E402

SET = "furnisher-8b81e91"  # 2026-12-20: the set in force is furnisher-8b81e91 (the living room fallbacks); before: furnisher-8130eaf


@pytest.fixture(scope="module")
def plans():
    files = DF.load(DF.master_dir())
    brief = B.from_archive(CURES["shape_id"])
    res, _, _ = RF.judge(brief, CURES["plan"], files, furniture_set=SET)
    q, _ = RF.swap_labels(CURES["plan"], res)
    return brief, CURES["plan"], q


def _batch(tmp_path, brief, fset=None):
    h = tmp_path / "home"
    key = brief_key(brief)
    (h / "scratch" / "H174").mkdir(parents=True)
    (h / "scratch" / "H174" / "shapes.json").write_text(json.dumps({"shapes": [{"shape_id": CURES["shape_id"], "outline_key": key, "type": "3r",
                                                                                "n_apartments": 5}]}), encoding="utf-8")
    st = h / "scratch" / "archive_refill"
    (st / "briefs").mkdir(parents=True)
    p = {"pair": f"{key}|3r", "rank": 7, "outline_key": key, "type": "3r", "occurrences": 5, "complying_now": 0, "complying_ids": [], "in_80": True}
    (st / f"to_design.{SET}.json").write_text(json.dumps({"furniture_set": SET, "pairs": [p]}), encoding="utf-8")
    (h / "scratch" / "H200").mkdir(parents=True)
    (h / "scratch" / "H200" / "to_design.json").write_text(json.dumps({"pairs": [p]}), encoding="utf-8")
    bp = st / "briefs" / "r0007-3r.brief.json"
    bp.write_text(json.dumps(brief), encoding="utf-8")
    a = argparse.Namespace(furniture_set=fset, to_design=None, unfit=None, effort="low", effort_retry="medium", effort_hard="medium", model="opus",
                           prompt="fast", target=2, retries=1, types=None, pairs=None, only=None, runs=None, workers=1, dry_run=False, skip_impossible=False)
    return BT.Batch(h, a), p, bp


def _run(b, p, bp, plan, name):
    out = b.stage / "runs" / "r0007-3r" / name
    (out / "result").mkdir(parents=True)
    (out / "result" / "V1.layout.json").write_text(json.dumps(dict(plan, variant="V1")), encoding="utf-8")
    nx = RF.next_run(out.parent, 2, 1, furniture_set=b.fset)
    assert nx["run"] == name
    return b.finish(p, {"shape_id": CURES["shape_id"]}, bp, out, nx, [], 0, 90.0)


def test_a_staged_and_a_missed_run_carry_the_set_and_the_rule_set(tmp_path, plans):
    brief, failing, cured = plans
    b, p, bp = _batch(tmp_path, brief)
    assert b.fset == SET
    rs = b.ruleset_id()
    assert rs.endswith("@" + SET)
    r1 = _run(b, p, bp, cured, "i1a1")
    assert r1["outcome"] == "staged", r1.get("failed")
    assert (r1["furniture_set"], r1["ruleset"], r1["n"], r1["hard"]) == (SET, rs, 1, False)
    d = b.home / r1["stage"]
    prov = json.loads((d / "provenance.json").read_text(encoding="utf-8"))
    assert prov["furniture_set"] == SET and prov["ruleset"] == rs and prov["work_list"].endswith(f"to_design.{SET}.json")
    j = json.loads((d / RF.JUDGED_FILE).read_text(encoding="utf-8"))
    assert (j["furniture_set"], j["ruleset"], j["outcome"]) == (SET, rs, "complies")
    r2 = _run(b, p, bp, failing, "i2a1")
    assert r2["outcome"] == "not_complying" and (r2["furniture_set"], r2["ruleset"]) == (SET, rs)
    rows = [json.loads(x) for x in (b.stage / "runs.jsonl").read_text(encoding="utf-8").splitlines()]
    assert [(x["run"], x["furniture_set"], x["ruleset"]) for x in rows] == [("i1a1", SET, rs), ("i2a1", SET, rs)]
    nc = json.loads((b.stage / "not_complying" / "r0007-3r" / "i2a1" / "refill.json").read_text(encoding="utf-8"))
    assert nc["furniture_set"] == SET


def test_under_pinned_the_records_name_pinned(tmp_path, plans):
    brief, failing, _ = plans
    b, p, bp = _batch(tmp_path, brief, fset="pinned")
    assert b.to_design.parent.name == "H200"
    r = _run(b, p, bp, failing, "i1a1")
    assert r["furniture_set"] == "pinned" and "@" not in r["ruleset"]
