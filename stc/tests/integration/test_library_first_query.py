"""First-query measuring (AR5) of `stc.evals.library` into a small test home under scratch/h010/ (H010, T005).

Three placements got by first-query measuring are removed from a minimal copy of the archive (tables, their drawings and
shapes, empty measure folders) and measured again through `Library.measure_missing`: the placement, measure and lineage
lines it writes go to the test home's cache (AR25: a query never writes into the committed archive) and must equal the
reference lines byte for byte (the measurement is deterministic), the completed drawings must equal the reference files,
and a second call writes nothing.

The reference (H267): until the clean-archive removal of 2026-11-26 (2bfacf0f, IN71) the three were placements the
clone's archive or rebuildable cache got for a frozen brief, and the measure versions came from its release file; both
went with the frozen releases. Now a copy of the clone's tracked `archive/` and `briefs/` (`archive_copy.make_copy`)
counts the two derived fixture briefs (`data/t015_brief/`, `data/h266_brief/`) with `--measure`: a derived brief's
library measures its candidates into that copy's cache, and those are the first-query lines measured again here; the measure versions are the archive's
own (`Archive.measure_versions`).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

import archive_copy as AC
from stc import config
from stc.evals.library import Library
from stc.evals.status import Archive

REF = config.scratch_dir() / "h010" / "fq_ref"           # the reference home: a copy of the clone, the T015 brief counted on it
CLONE = REF / "archive"
CLONE_CACHE = REF / "cache"
HOME = config.scratch_dir() / "h010" / "fq_home"
STAGE = config.scratch_dir() / "h010" / "fq_home_stage"
BRIEFS = [Path(__file__).resolve().parent / "data" / b for b in ("t015_brief", "h266_brief")]


def _reference() -> None:
    """The reference home: the clone's tracked files copied, the two derived fixture briefs counted with --measure (as
    processes, with the copy as STC_HOME), so their libraries' candidates are measured into the copy's cache by
    first-query measuring (the H266 brief's include old drawings that need a door completion)."""
    if REF.exists():
        shutil.rmtree(REF)
    AC.make_copy(REF)
    env = {k: v for k, v in os.environ.items() if k != config.ENV_HOME}
    env[config.ENV_HOME] = str(REF)
    for b in BRIEFS:
        proj = REF.parent / "fq_projects" / b.name / "brief"
        if proj.exists():
            shutil.rmtree(proj)
        proj.mkdir(parents=True)
        for f in ("brief.json", "subdivisions.json"):
            shutil.copyfile(b / f, proj / f)
        p = subprocess.run([sys.executable, "-m", "stc.cli", "count", "run", "--brief", str(proj), "--measure", "--json"], env=env,
                           capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=1800, stdin=subprocess.DEVNULL)
        assert p.returncode == 0, (b.name, p.stderr[-2000:])


def _lines(p):
    if not p.exists():
        return []
    with open(p, "rb") as fh:
        return [ln for ln in fh.read().split(b"\n") if ln.strip()]


def _clone_lines(rel):
    """A table or measure shard of the clone: its archive's lines, then its cache's."""
    return _lines(CLONE / rel) + _lines(CLONE_CACHE / rel)


def _clone_drawing(h):
    for root in (CLONE, CLONE_CACHE):
        p = root / "drawings" / h[:2] / f"{h}.json"
        if p.exists():
            return p
    raise FileNotFoundError(h)


@pytest.fixture(scope="module")
def setup():
    clone_before = AC.clone_state()
    _reference()
    AC.assert_clone_unchanged(clone_before)
    rows = [json.loads(ln) for ln in _clone_lines("tables/placements.jsonl")]
    fq = sorted((r for r in rows if [s.get("kind") for s in r["sources"]] == ["first_query"] and r["shape_id"]), key=lambda r: r["pl_id"])
    # the fixture briefs' candidates measured by first query: at least one completed and one not (the picks below)
    assert len(fq) >= 3 and any(r["completed"] for r in fq) and not all(r["completed"] for r in fq), len(fq)
    pick = [next(r for r in fq if r["completed"]), next(r for r in fq if not r["completed"])]
    pick.append(next(r for r in fq if r["pl_id"] not in {p["pl_id"] for p in pick}))
    ids = {r["pl_id"] for r in pick}
    completed = {r["hash"] for r in pick if r["completed"]}
    # completed drawings the picks share with other placements stay (they are not written again)
    keep_completed = {r["hash"] for r in rows if r["pl_id"] not in ids and r["completed"]}
    removed_drawings = completed - keep_completed
    for d in (HOME, STAGE):
        if d.exists():
            shutil.rmtree(d)
    root = HOME / "archive"
    (root / "tables").mkdir(parents=True)
    for rel in ("shape_links.jsonl", "verdicts.jsonl", "picks.jsonl"):
        shutil.copy2(CLONE / "tables" / rel, root / "tables" / rel)
    (root / "tables" / "placements.jsonl").write_bytes(b"".join(ln + b"\n" for ln in _clone_lines("tables/placements.jsonl")
                                                                  if json.loads(ln)["pl_id"] not in ids))
    (root / "tables" / "lineage.jsonl").write_bytes(b"".join(ln + b"\n" for ln in _clone_lines("tables/lineage.jsonl")
                                                              if not (json.loads(ln).get("relation") == "doors_completed"
                                                                      and json.loads(ln)["child"].get("hash") in removed_drawings)))
    for r in pick:
        for h in {r["drawn_hash"]} | ({r["hash"]} - removed_drawings):
            dst = root / "drawings" / h[:2]
            dst.mkdir(parents=True, exist_ok=True)
            shutil.copy2(_clone_drawing(h), dst / f"{h}.json")
        dst = root / "shapes" / r["shape_id"][:2]
        dst.mkdir(parents=True, exist_ok=True)
        sp = next(p for p in (root_ / "shapes" / r["shape_id"][:2] / f"{r['shape_id']}.json" for root_ in (CLONE, CLONE_CACHE)) if p.exists())
        shutil.copy2(sp, dst / f"{r['shape_id']}.json")         # a derived brief's shapes are in the cache (H267)
    measures = Archive(REF, cache=False).measure_versions()          # H267: the archive's own (was the frozen brief's release's)
    assert set(measures) >= {"geom", "furn", "qual"}
    for fam, v in measures.items():
        (root / "measures" / v).mkdir(parents=True)
        shutil.copy2(CLONE / "measures" / v / "version.json", root / "measures" / v / "version.json")
    return {"pick": pick, "measures": measures, "removed_drawings": removed_drawings}


def test_first_query_measuring_reproduces_the_clone_lines(setup):
    L = Library(home=HOME, disk_cache=False)
    keys = [(r["drawn_hash"], r["shape_id"], r["drawn_sym"]) for r in setup["pick"]]
    archive_before = {q.relative_to(HOME / "archive").as_posix(): q.read_bytes() for q in (HOME / "archive").rglob("*") if q.is_file()}
    for k in keys:
        assert L.a.pl_of_drawn(*k) is None
    w = L.measure_missing(keys, procs=2, staging=STAGE)
    assert w["placements"] == 3 and w["geom"] == 3 and w["furn"] == 3 and w["qual"] == 3
    assert w.get("drawings", 0) == len(setup["removed_drawings"]) == w["lineage"]
    # AR25: nothing is written into the committed archive; everything goes to the cache
    assert {q.relative_to(HOME / "archive").as_posix(): q.read_bytes() for q in (HOME / "archive").rglob("*") if q.is_file()} == archive_before
    root = HOME / "cache"
    clone_pl = {json.loads(ln)["pl_id"]: ln for ln in _clone_lines("tables/placements.jsonl")}
    for ln in _lines(root / "tables" / "placements.jsonl"):
        r = json.loads(ln)
        if r["pl_id"] in {p["pl_id"] for p in setup["pick"]}:
            assert ln == clone_pl[r["pl_id"]]
    for fam, v in setup["measures"].items():
        if fam == "shape":
            continue
        for p in setup["pick"]:
            h2 = p["pl_id"][:2]
            mine = [ln for ln in _lines(root / "measures" / v / f"{h2}.jsonl") if json.loads(ln)["pl_id"] == p["pl_id"]]
            theirs = [ln for ln in _clone_lines(f"measures/{v}/{h2}.jsonl") if json.loads(ln)["pl_id"] == p["pl_id"]]
            assert mine == theirs, (fam, p["pl_id"])
    for h in setup["removed_drawings"]:
        assert (root / "drawings" / h[:2] / f"{h}.json").read_bytes() == _clone_drawing(h).read_bytes()
    # readable as facts, and a second call writes nothing
    L2 = Library(home=HOME, disk_cache=False)
    for k in keys:
        pl = L2.a.pl_of_drawn(*k)
        assert pl is not None
        assert "apartment" in L2.a.measure_dict(pl)
    w2 = L2.measure_missing(keys, procs=2, staging=STAGE)
    assert w2.get("placements", 0) == 0 and w2.get("geom", 0) == 0
