"""Integration tests of the T006 archive tools over the committed archive (extracted from git under scratch/h011/; the
copy gets the SQLite index and INDEX.md; the clone's `archive/` is never read or written here).

H267: the module's home is the archive at `archive_copy.BEFORE_REMOVAL` (e1a7b0de), the last state before the
clean-archive removal of 2026-11-26 (2bfacf0f, IN71): its tests pin numbers of the imported archives (3,272 occurrences,
980 of Claude Fable 5.1, the runs before T029 alt_15, 17 rows of design_archive_D32) and of a frozen release (its rule
set partitions its placements), which the removal took away. The release is chosen by its rule set (`RELEASE_RULES`,
an id the archive at that commit stores in `archive/rulesets/`, data of that archive; its file under `releases/` is read
as data, R5: the reader `Archive.releases` went), not by its name (`release_prov`). The tools themselves are checked
on the archive as it is too (git HEAD, `home_now`): the index and the files give the same answers, INDEX.md is
deterministic and agrees with the tables, a rebuild gives the same tables, the export has a row per occurrence.

- the backfill check: every imported occurrence carries a quality flag for every field of the schema; the flag counts per
  source are written to scratch/h011/quality_counts.json (the numbers of the report);
- `stc archive query`: the index and the files give the same answer; partitions and subsets hold; the CLI runs;
- `stc archive export`: the CSV joins events with outcomes;
- `stc archive index`: INDEX.md is deterministic and agrees with the tables.
"""
from __future__ import annotations

from stc import config  # rebuild R1

import csv
import hashlib
import io
import json
import os
import re
import shutil

import pytest

import archive_copy as AC
from stc import cli, config
from stc.archive import export as X
from stc.archive import index as I
from stc.archive import provenance as P
from stc.archive import query as Q
from stc.evals.status import Archive, Evaluator, Status

WORK = config.scratch_dir() / "h011"
TEST_HOME = WORK / "test_home"


def _export_head(dest, commit: str = "HEAD"):
    """The committed archive (tables, measures, releases where the commit has them, rule sets, shapes) at `commit`
    extracted into dest/archive. Other work in the tree (the interior library measures new candidates into the clone's
    archive) must not move the numbers these tests check, so they read a committed state, never the working tree."""
    import subprocess
    import tarfile
    paths = ["archive/tables", "archive/measures", "archive/releases", "archive/rulesets", "archive/shapes", "archive/FORMAT.md"]
    repo = AC.need_repo()     # rebuild R5: the whole-archive checkout (STC_TEST_ARCHIVE_REPO), no default
    have = subprocess.run(["git", "-C", str(repo), "ls-tree", "--name-only", commit, "archive/"], capture_output=True, text=True)
    assert have.returncode == 0, have.stderr
    paths = [x for x in paths if x in have.stdout.split()]          # the releases are not in the archive after the removal
    p = subprocess.run(["git", "-C", str(repo), "archive", "--format=tar", commit, *paths], capture_output=True)
    assert p.returncode == 0, p.stderr.decode("utf-8", "replace")
    with tarfile.open(fileobj=io.BytesIO(p.stdout)) as tf:
        tf.extractall(dest, filter="data")


@pytest.fixture(scope="module")
def home():
    """The committed archive at BEFORE_REMOVAL without drawings and blobs (the tools read none of them), with the index
    built (module docstring)."""
    if TEST_HOME.exists():
        shutil.rmtree(TEST_HOME)
    TEST_HOME.mkdir(parents=True)
    _export_head(TEST_HOME, AC.BEFORE_REMOVAL)
    I.build(TEST_HOME)
    return TEST_HOME


@pytest.fixture(scope="module")
def home_now():
    """The committed archive as it is (git HEAD, after the removal), the same way (H267)."""
    d = WORK / "test_home_now"
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True)
    _export_head(d)
    I.build(d)
    return d


@pytest.fixture(scope="module")
def clone(home):
    return Archive(home)


@pytest.fixture(scope="module")
def arc(home):
    return Archive(home)


# ---- the backfill check -------------------------------------------------------------------------------------------------------

def test_every_occurrence_has_a_flag_for_every_field(clone):
    occs = list(clone.occurrences.values())
    assert len(occs) >= 3272
    missing = {o["occ_id"]: P.missing_flags(o) for o in occs if P.missing_flags(o)}
    bad = {o["occ_id"]: P.invalid_flags(o) for o in occs if P.invalid_flags(o)}
    assert not missing, f"{len(missing)} occurrences lack flags, e.g. {dict(list(missing.items())[:3])}"
    assert not bad, f"invalid flag values: {dict(list(bad.items())[:3])}"
    assert all(o["provenance_schema"] == 1 for o in occs)
    assert {o["kind"] for o in occs if "human_edit" == o["kind"]} == {"human_edit"}


def test_flag_counts_per_source_are_written_and_add_up(clone):
    occs = list(clone.occurrences.values())
    out = {}
    for by in ("archive", "source", "run"):
        c = P.quality_counts(occs, by)
        assert sum(g["occurrences"] for g in c.values()) == len(occs)
        for g in c.values():
            assert sum(g["total"].values()) == sum(sum(f.values()) for f in g["fields"].values())
            assert g["total"]["unflagged"] == 0
        out[by] = c
    tot = {k: sum(g["total"][k] for g in out["archive"].values()) for k in P.FLAGS + ("unflagged",)}
    assert tot["recorded"] + tot["reconstructed"] + tot["unknown"] == sum(len(P.fields_of(o)) for o in occs)
    WORK.mkdir(parents=True, exist_ok=True)
    (WORK / "quality_counts.json").write_text(json.dumps({"totals": tot, **out}, indent=1, sort_keys=True), encoding="utf-8")


def test_dependency_versions_unknown_before_alt_15(clone):
    """The runs of T029 task_02: the dependency versions blob exists from task_02_alt alt_15 on; every earlier run has it
    `unknown`."""
    c = P.quality_counts(list(clone.occurrences.values()), "run")
    f = "requirements.dependency_versions"
    early = [g for g in c if re.match(r"^T029 task_02 batch_\d+$", g) or re.match(r"^T029 task_02_alt alt_(0\d|1[0-4])$", g)]
    late = [g for g in c if re.match(r"^T029 task_02_alt alt_(1[5-9]|2\d)$", g)]
    assert len(early) >= 30 and len(late) >= 8
    for g in early:
        assert c[g]["fields"][f]["recorded"] == 0 and c[g]["fields"][f]["unknown"] == c[g]["occurrences"], g
    for g in late:
        assert c[g]["fields"][f]["unknown"] == 0 and c[g]["fields"][f]["recorded"] == c[g]["occurrences"], g
    for g in c:
        if g.startswith("T032"):
            assert c[g]["fields"][f]["unknown"] == 0, g


# ---- query ------------------------------------------------------------------------------------------------------------------

QUERIES = [
    dict(prov=["model=gpt-6-astra"], measures=["apartment.furnisher.score>=100"]),
    dict(prov=["model=Claude Fable 5.1", "designer=agent"]),
    dict(prov=["prompt~round2", "tool~Codex"], measures=["apartment.furnisher.score>=90"]),
    dict(measures=["room.area_m2<4"], quant="any"),
    dict(measures=["room.area_m2>=4"], quant="all"),
    dict(measures=["apartment.furnisher.complete==false", "apartment.furnisher.score<70"]),
    dict(prov=["ruleset~entry-a"]),
]


@pytest.mark.parametrize("kw", QUERIES, ids=[str(i) for i in range(len(QUERIES))])
def test_index_and_files_give_the_same_answer(home, arc, kw):
    assert Q._index_con(arc) is not None, "the index must be fresh for this test"
    with_index = Q.query(home, use_index=True, **kw)
    without = Q.query(home, use_index=False, **kw)
    assert with_index == without
    assert len(with_index) > 0


@pytest.mark.parametrize("kw", QUERIES, ids=[str(i) for i in range(len(QUERIES))])
def test_index_and_files_give_the_same_answer_now(home_now, kw):
    """H267: the same queries on the archive as it is: the index and the files give the same answer."""
    a = Archive(home_now)
    assert Q._index_con(a) is not None, "the index must be fresh for this test"
    assert Q.query(home_now, use_index=True, **kw) == Q.query(home_now, use_index=False, **kw)


def test_index_md_rebuild_and_export_now(home_now, tmp_path):
    """H267: on the archive as it is, INDEX.md is deterministic and its totals and score rows agree with the tables, a
    rebuild of the index gives the same tables, and the export has one row per occurrence."""
    a = Archive(home_now)
    info1 = I.write_index_md(home_now)
    b1 = (a.root / "INDEX.md").read_bytes()
    I.write_index_md(home_now)
    assert b1 == (a.root / "INDEX.md").read_bytes() and b"\r" not in b1
    text = b1.decode("utf-8")
    assert f"Totals: {len(a.occurrences)} occurrences" in text and f"{len(a.placements)} placements" in text
    assert len(a.placements) == AC.ARCHIVE_SIZES["placements"]
    scores = re.findall(r"^\| (?:< 60|60 to 69.99|70 to 79.99|80 to 89.99|90 to 99.99|100 or more|no Furnisher score) \| (\d+) \|$", text, re.M)
    assert sum(map(int, scores)) == info1["measured"] == len(a.measures("geom"))
    d1 = I.table_digest(home_now)
    I.rebuild(home_now)
    assert I.table_digest(home_now) == d1
    r = X.export_csv(home_now, tmp_path / "all.csv", with_status=False)
    assert r["rows"] == len(a.occurrences) > 0


def test_stale_index_is_not_used(home, arc):
    p = arc.root / "index.sqlite"
    assert Q._index_con(arc) is not None
    os.utime(p, (1, 1))
    try:
        assert Q._index_con(arc) is None          # older than the tables: ignored, the files answer
        assert Q.query(home, prov=["model=Claude Fable 5.1"], use_index=True) == Q.query(home, prov=["model=Claude Fable 5.1"], use_index=False)
    finally:
        now = max(x.stat().st_mtime for x in (arc.root / "tables").rglob("*.jsonl")) + 1
        os.utime(p, (now, now))
    assert Q._index_con(arc) is not None


def test_measure_filter_equals_a_scan_of_the_measures(arc):
    got = {r["pl_id"] for r in Q.query(arc.root.parent, measures=["apartment.furnisher.score>=90"], use_index=False)}
    scan = {k for k in arc.placements if k in arc.measures("geom") and ((arc.measure_dict(k).get("apartment") or {}).get("furnisher") or {}).get("score") is not None
            and arc.measure_dict(k)["apartment"]["furnisher"]["score"] >= 90}
    assert got == scan and len(got) > 1000


# the release rule set whose release's placements the tests below partition: stored data of the archive at
# BEFORE_REMOVAL (archive/rulesets/<id>.json, resolved through `Archive.ruleset`), not a rule set of the package (R5)
RELEASE_RULES = "release-B30-3S-v1.0"


@pytest.fixture(scope="module")
def release_prov(arc):
    """The provenance selector of the placements of the release whose rule set is RELEASE_RULES (one release)."""
    docs = [json.loads(p.read_bytes().decode("utf-8")) for p in sorted((arc.root / "releases").glob("*.json"))]
    (brief,) = [d["brief"] for d in docs if d["ruleset"]["id"] == RELEASE_RULES]
    return [f"brief={brief}"]


def test_rule_results_partition_the_placements_of_a_brief(home, arc, release_prov):
    allb = {r["pl_id"] for r in Q.query(home, prov=release_prov, measures=["parse.ok==true"])}
    parts = [{r["pl_id"] for r in Q.query(home, prov=release_prov, measures=["parse.ok==true"], rules=[f"{RELEASE_RULES}={s}"])}
             for s in ("pass", "fail", "nc")]
    assert sum(len(p) for p in parts) == len(allb) and set().union(*parts) == allb
    assert len(parts[0]) > 0 and len(parts[1]) > 0
    # a single rule: DOOR passes or fails the same placements as the rule set says for that rule
    ev = Evaluator(arc)
    r3 = {r["pl_id"] for r in Q.query(home, prov=release_prov, rules=[f"{RELEASE_RULES}:R3=fail"])}
    assert r3 == {k for k in allb if ev.evaluate(RELEASE_RULES, k)["rules"]["R3"]["status"] == "fail"}


def test_status_filters_agree_with_stc_evals_status(home, arc, release_prov):
    # R5: the status has no default rule set and no release facets (`gate_exception`, `in_library`) any more
    for word in ("gate_exception", "in_library"):
        with pytest.raises(Q.QueryError):
            Q.query(home, status=[word], limit=1, prov=release_prov)
    passed = {r["pl_id"] for r in Q.query(home, prov=release_prov, status=["passed"], status_ruleset=RELEASE_RULES)}
    ruled = {r["pl_id"] for r in Q.query(home, prov=release_prov, rules=[f"{RELEASE_RULES}=pass"])}
    assert passed and passed <= ruled
    not_passed = {r["pl_id"] for r in Q.query(home, prov=release_prov, status=["!passed"], status_ruleset=RELEASE_RULES)}
    allb = {r["pl_id"] for r in Q.query(home, prov=release_prov)}
    assert passed | not_passed == allb and not passed & not_passed
    with pytest.raises(Q.QueryError):
        Q.query(home, status=["nonsense"], limit=1, prov=release_prov)


def test_levels_drawings_and_occurrences(home, arc):
    kw = dict(prov=["model=Claude Fable 5.1"])
    pls = Q.query(home, **kw)
    drs = Q.query(home, level="drawings", **kw)
    occ = Q.query(home, level="occurrences", **kw)
    assert sum(r["n_placements"] for r in drs) >= len(pls) >= len(drs) > 0 and len({r["hash"] for r in drs}) == len(drs)
    assert len(occ) >= len(pls)
    assert {r["occ_id"] for r in occ} <= {k for k, o in arc.occurrences.items() if (o["who"] or {}).get("model") == "Claude Fable 5.1"}
    assert sum(1 for o in arc.occurrences.values() if (o["who"] or {}).get("model") == "Claude Fable 5.1") == 980


def test_door_origin_and_show_columns(home):
    rows = Q.query(home, measures=["door.origin==inferred"], show=["apartment.furnisher.score", "room.area_m2"], limit=5)
    assert len(rows) == 5 and all("apartment.furnisher.score" in r and isinstance(r["room.area_m2"], list) for r in rows)


def test_project_filter_finds_added_occurrences_only(home):
    assert Q.query(home, prov=["project~anything"]) == []


# ---- export ------------------------------------------------------------------------------------------------------------------

def test_export_csv_joins_events_with_outcomes(home, arc, tmp_path):
    out = tmp_path / "events.csv"
    res = X.export_csv(home, out, prov=["source~task_04_alt"], ruleset="base-2026-10-13")      # R5: no default rule set
    raw = out.read_bytes()
    assert b"\r" not in raw and raw.decode("utf-8")
    rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8"), newline="")))
    n = AC.count_sizes(home)["occurrences source~task_04_alt"]   # 101 at BEFORE_REMOVAL, the module's home (H267): counted from its own tables; ARCHIVE_SIZES holds the archive as it is (22)
    assert n == 101
    assert res["rows"] == len(rows) == n and res["columns"] == len(X.columns())
    assert list(rows[0]) == X.columns()
    st = Status(arc, Evaluator(arc))
    for r in rows[:20]:
        o = arc.occurrences[r["occ_id"]]
        assert r["hash"] == o["hash"] and r["who.model"] == (o["who"] or {}).get("model", "") or r["who.model"] == ""
        assert all(r[f"quality.{f}"] in P.FLAGS for f in P.FIELDS)
        assert int(r["quality.n_recorded"]) + int(r["quality.n_reconstructed"]) + int(r["quality.n_unknown"]) == len(P.fields_of(o))
        assert r["logged.valid"] in ("true", "false", "")
        if r["pl_id"] and r["measured.label"]:
            assert r["measured.label"] == st.facets(r["pl_id"], "base-2026-10-13")["label"]
    assert any(r["measured.furnisher_score"] for r in rows)
    full = tmp_path / "all.csv"
    r2 = X.export_csv(home, full, with_status=False)
    assert r2["rows"] == len(arc.occurrences) >= 3272


# ---- INDEX.md -----------------------------------------------------------------------------------------------------------------

def test_index_md_is_deterministic_and_agrees_with_the_tables(home, arc):
    info1 = I.write_index_md(home)
    b1 = (arc.root / "INDEX.md").read_bytes()
    info2 = I.write_index_md(home)
    assert b1 == (arc.root / "INDEX.md").read_bytes() and b"\r" not in b1
    text = b1.decode("utf-8")
    assert f"Totals: {len(arc.occurrences)} occurrences" in text and f"{len(arc.placements)} placements" in text
    for sec in ("## Per source archive", "## Per source (folder of the log)", "## Per designer", "## Per apartment type", "## Per shape",
                "## Per status", "## Furnisher score distribution", "## Interiors per shape, per brief"):
        assert sec in text
    m = re.search(r"\| design_archive \| (\d+) \|", text)
    assert int(m.group(1)) == sum(1 for o in arc.occurrences.values() if o["archive"] == "design_archive")
    scores = re.findall(r"^\| (?:< 60|60 to 69.99|70 to 79.99|80 to 89.99|90 to 99.99|100 or more|no Furnisher score) \| (\d+) \|$", text, re.M)
    assert sum(map(int, scores)) == info1["measured"] == len(arc.measures("geom"))
    assert I.INTERIORS_SECTION in text             # R5: no library is counted there since the releases went
    assert not (arc.root / "INDEX.md").read_bytes().endswith(b"\n\n")


def test_index_rebuild_gives_the_same_tables(home):
    d1 = I.table_digest(home)
    I.rebuild(home)
    assert I.table_digest(home) == d1


# ---- the command line ---------------------------------------------------------------------------------------------------------

def test_cli_query_export_index_commit(home, tmp_path, capsys, monkeypatch):
    monkeypatch.setenv("STC_HOME", str(home))
    assert cli.main(["archive", "query", "--prov", "model=Claude Fable 5.1", "--count"]) == 0
    n = int(capsys.readouterr().out.strip())
    assert n > 0
    assert cli.main(["archive", "query", "-m", "apartment.furnisher.score>=100", "--json", "--limit", "3"]) == 0
    lines = capsys.readouterr().out.strip().splitlines()
    assert len(lines) == 3 and "pl_id" in json.loads(lines[0])
    assert cli.main(["archive", "query", "--level", "drawings", "--limit", "2"]) == 0
    assert "n_placements" in capsys.readouterr().out
    out = tmp_path / "x.csv"
    assert cli.main(["archive", "export", "--out", str(out), "--no-status", "--prov", "archive=design_archive_D32"]) == 0
    assert json.loads(capsys.readouterr().out)["rows"] == 17
    assert cli.main(["archive", "export", "--out", str(home / "archive" / "x.csv")]) == 1
    assert cli.main(["archive", "index", "--md-only"]) == 0
    assert "index_md" in capsys.readouterr().out
    assert cli.main(["archive", "commit"]) == 1                      # the test home is not a git repository
    assert "not the top folder of a git repository" in capsys.readouterr().err
    assert cli.main(["archive", "add", "--drawing", str(tmp_path / "none.json"), "--event", str(tmp_path / "none.json")]) == 1
    assert "not added" in capsys.readouterr().err
