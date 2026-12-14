"""The door-wall port (stc.archive.importer.doorwall) reproduces task_04/door_wall_records.json, the A40-3S door walls
written by the vendored doorwall_t04.compute_records, record by record (decision AR11: B30-3S uses the same method).

Rebuild R5: the inputs (the subdivision app's export of each task without `plans`, the shape records cut to the fields
the port reads) and the frozen task_04 records are recorded in `tests/fixtures/golden_paper/doorwall/` by
`stc/tools/fixtures/record_paper_goldens.py` (commit af53bf8; removed in slice 4 with the loader it used), which checked that the port gives the same answer on the cut as on the
full files of the old clone."""
from __future__ import annotations

import gzip
import json
from pathlib import Path

import pytest

from stc.archive.importer import doorwall as DW

GOLDEN = Path(__file__).resolve().parents[1] / "fixtures" / "golden_paper" / "doorwall"


def _load(name: str) -> dict:
    return json.loads(gzip.decompress((GOLDEN / name).read_bytes()).decode("utf-8"))


def compute(task: str) -> dict:
    d = _load(f"{task}_inputs.json.gz")
    return DW.compute_records(d["export"], d["records"])


@pytest.fixture(scope="module")
def t04():
    return compute("task_04"), _load("task_04_door_wall_records.json.gz")


def test_every_task04_record_equal(t04):
    port, frozen = t04
    assert set(port["records"]) == set(frozen["records"]) and len(frozen["records"]) == 259
    diff = [rid for rid in frozen["records"] if port["records"][rid] != frozen["records"][rid]]
    assert diff == []


def test_task04_stats_equal(t04):
    port, frozen = t04
    assert port["stats"] == frozen["stats"]
    assert port["disagreements"] == frozen["disagreements"]
    assert port["app_door_off_door_wall"] == frozen["app_door_off_door_wall"]


@pytest.mark.parametrize("task,n", [("task_02", 81), ("task_03", 153)])
def test_other_briefs_complete(task, n):
    r = compute(task)
    assert r["stats"]["records"] == n
    assert all(v["n_sides"] > 0 for v in r["records"].values())
    # reported, and asserted as observed on 2026-10-13: every app door lies on the door wall, units agree, a 2-grid run exists
    assert r["stats"]["records_app_door_off_door_wall"] == 0
    assert r["stats"]["records_units_disagree"] == 0
    assert r["stats"]["records_without_2grid_run"] == 0
