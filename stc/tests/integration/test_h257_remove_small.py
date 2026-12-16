"""`stc archive remove` (H257, AR37) and the readers that change with it, on a small home (the pattern of
`test_refill_import_small.py`): the files of `archive/` at `archive_copy.BEFORE_REMOVAL` (byte for byte, `git show`) that
belong to three interiors and the files every removal reads (FORMAT.md, the measure versions, the release files, the rule
sets and their table, the picks), as their own git repository.

- P `00c30657`: a failing interior (class delete) with a moved version and door completions, the parent of the kept cured
  interior C `39b50e51` (lineage `cured_from`).
- F `056ad7e9`: a failing interior with a false-positive verdict, its withdrawal and a note referring to the withdrawal.
- C stays, and so does its `cured_from` line naming P: `stc archive health` states it from the record, no stop.

The tests count what goes a second way, from the lineage lines and by searching the raw lines for the removed hashes, not
with the tool's own rules; they check the refusals, that everything kept stays byte for byte, the record, a second run that
writes nothing, the uncommitted and the committed removal in health, the rebuildable cache, and the import's exclusion
(the store skips a removed file or line, the measuring runs do not count it, the importer's drawing step writes neither
removed drawing again)."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

import archive_copy as AC
from stc import config
from stc.archive import health as HE
from stc.archive import remove as RM
from stc.archive.store import Store, canonical_line, tree_sha256

CLONE = config.resolve_home().path
P = "00c3065766bae0f57120b57de93a691654cb63f19766ddb20b179ce33b7a74e3"
C = "39b50e5130a206f05befb10bfce3dd6ba827ed9f7b7561be21cc5121791ed23f"
F = "056ad7e97c13e5373bcaf6a84ae40e6652507857067f383006bcbb7bf29b2040"
RELEASES = ["B30-3S_v1.0", "A40-3S_v1.0"]
RULESETS = ["release-B30-3S-v1.0", "release-A40-3S-v1.0"]
HEX = re.compile(rb"[0-9a-f]{64}")
WHOLE = ("archive/releases/", "archive/rulesets/", "archive/tables/rulesets.jsonl", "archive/tables/picks.jsonl", "archive/FORMAT.md")


def _git(*args, cwd=None) -> bytes:
    cwd = AC.need_repo() if cwd is None else cwd     # rebuild R5: the whole-archive checkout (STC_TEST_ARCHIVE_REPO)
    r = subprocess.run(["git", "-C", str(cwd), "-c", "core.autocrlf=false", *args], capture_output=True)
    assert r.returncode == 0, r.stderr.decode(errors="replace")
    return r.stdout


def _lines(b: bytes) -> list[bytes]:
    return [x for x in b.split(b"\n") if x.strip()]


def small_home(dest: Path) -> dict:
    """The small home and what it holds, read at BEFORE_REMOVAL from the clone's history."""
    at = AC.BEFORE_REMOVAL
    names = [x for x in _git("ls-tree", "-r", "--name-only", at, "--", "archive").decode().split("\n") if x]
    nameset = set(names)
    want: dict[str, bytes] = {}

    def get(rel):
        if rel not in want:
            want[rel] = _git("show", f"{at}:{rel}")
        return want[rel]
    lineage = _lines(get("archive/tables/lineage.jsonl"))
    fam = {P: {P}, C: {C}, F: {F}}
    changed = True
    while changed:                       # the families by the lineage lines (the tool reads the drawing files instead)
        changed = False
        for ln in lineage:
            l = json.loads(ln)
            if l["relation"] in ("doors_snapped", "doors_completed") and l["level"] == "drawing":
                for k, s in fam.items():
                    if l["parent"]["hash"] in s and l["child"]["hash"] not in s:
                        s.add(l["child"]["hash"])
                        changed = True
    every = set().union(*fam.values())
    for h in every:
        get(f"archive/drawings/{h[:2]}/{h}.json")
    pl = []
    for ln in _lines(get("archive/tables/placements.jsonl")):
        p = json.loads(ln)
        if p["hash"] in every or p["drawn_hash"] in every:
            pl.append(p)
    pl_ids = {p["pl_id"] for p in pl}
    sel: dict[str, list[bytes]] = {}
    tokens = set()
    for rel in names:
        if not rel.endswith(".jsonl") or rel in WHOLE:
            continue
        if rel.startswith("archive/measures/"):
            fam_ = rel.split("/")[2]
            if not fam_.startswith("shape@") and rel.split("/")[3][:2] not in {x[:2] for x in pl_ids}:
                continue
        if rel.startswith("archive/tables/") and rel.split("/")[-1] in ("measure_runs.jsonl", "imports.jsonl", "shape_links.jsonl"):
            continue
        kind = RM.table_kind(rel[len("archive/"):])
        keep = []
        for ln in _lines(get(rel)):
            r = json.loads(ln)
            t = r.get("target") or {}
            if (kind == "occurrences" and r["hash"] in every) or (kind in ("placements", "pl_measures", "event_links") and r.get("pl_id") in pl_ids)                     or (kind == "events" and (r.get("event") or {}).get("hash") in every) or (kind == "verdicts" and t.get("hash") in every)                     or (kind == "lineage" and r["child"].get("hash") in every and r["parent"].get("hash") in every):
                keep.append(ln)
        if keep:
            sel[rel] = keep
            for ln in keep:
                tokens |= {t.decode() for t in HEX.findall(ln)}
    shapes = {t for t in tokens if f"archive/shapes/{t[:2]}/{t}.json" in nameset}
    shape_lines = {}
    for rel in names:
        if rel.startswith("archive/measures/shape@") and rel.endswith(".jsonl"):
            keep = [ln for ln in _lines(get(rel)) if json.loads(ln)["shape_id"] in shapes]
            if keep:
                shape_lines[rel] = keep
    sel.update(shape_lines)
    blobs = {t for t in tokens if f"archive/blobs/{t}" in nameset}
    # the verdicts: those on the three and the chain that refers to them
    vl = _lines(get("archive/tables/verdicts.jsonl"))
    vids = {json.loads(x)["verdict_id"] for x in sel.get("archive/tables/verdicts.jsonl", [])}
    grown = True
    while grown:
        grown = False
        for x in vl:
            v = json.loads(x)
            if v.get("refers_to") in vids and v["verdict_id"] not in vids:
                vids.add(v["verdict_id"])
                grown = True
    sel["archive/tables/verdicts.jsonl"] = [x for x in vl if json.loads(x)["verdict_id"] in vids]
    dest.mkdir(parents=True)
    for rel in sorted(every):
        b = get(f"archive/drawings/{rel[:2]}/{rel}.json")
        (dest / f"archive/drawings/{rel[:2]}").mkdir(parents=True, exist_ok=True)
        (dest / f"archive/drawings/{rel[:2]}/{rel}.json").write_bytes(b)
    for rel in [f"archive/shapes/{s[:2]}/{s}.json" for s in shapes] + [f"archive/blobs/{b}" for b in blobs] \
            + [f"archive/blobs/{b}.meta.json" for b in blobs if f"archive/blobs/{b}.meta.json" in nameset] \
            + [n for n in names if n.startswith(WHOLE) or (n.startswith("archive/measures/") and n.endswith("version.json"))]:
        (dest / rel).parent.mkdir(parents=True, exist_ok=True)
        (dest / rel).write_bytes(get(rel))
    for rel, ls in sel.items():
        (dest / rel).parent.mkdir(parents=True, exist_ok=True)
        (dest / rel).write_bytes(b"".join(x + b"\n" for x in ls))
    AC.init_git(dest)
    return {"home": dest, "fam": fam, "pl": pl, "shapes": shapes, "blobs": blobs, "vids": vids}


def write_list(path: Path, rows, **extra) -> Path:
    doc = {"format": RM.LIST_FORMAT, "what": "H257 test", "criteria": {"stamp": "74e320c0b834a3e5", "furniture_set": "furnisher-8130eaf",
                                                                     "zones_key": "b9a6bf154477e912"},
           "interiors": rows, "releases": RELEASES, "rulesets": RULESETS}
    doc.update(extra)
    path.write_bytes((json.dumps(doc, sort_keys=True, indent=1) + "\n").encode("utf-8"))
    return path


ROWS = [{"id": P, "original": P, "class": "delete", "reason": "fails, not quick"},
        {"id": F, "original": F, "class": "frozen release only", "reason": "left out: false positive"}]


def fails(home, ids):
    return {i: {"id": i, "outcome": "fails", "verdict": "fails", "failed": [{"id": "sleeping-rooms-off-the-hall"}]} for i in ids}, {"stamp": "test"}


def complies(home, ids):
    return {i: {"id": i, "outcome": "complies", "verdict": "complies", "failed": []} for i in ids}, {"stamp": "test"}


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    return small_home(tmp_path_factory.mktemp("h257") / "base")


@pytest.fixture()
def home(base, tmp_path):
    return AC.clone_copy(base["home"], tmp_path / "home")


def _moved_of(base) -> str:
    for h in base["fam"][P]:
        p = base["home"] / "archive" / "drawings" / h[:2] / f"{h}.json"
        if json.loads(p.read_bytes()).get("doors_snapped_from"):
            return h
    raise AssertionError("P has no moved version")


def test_the_small_home_holds_the_three(base):
    assert len(base["fam"][P]) >= 4 and _moved_of(base)          # drawn, moved, and completions of both
    assert any(p["drawn_hash"] == C for p in base["pl"])
    cured = [json.loads(x) for x in _lines((base["home"] / "archive/tables/lineage.jsonl").read_bytes())
             if json.loads(x)["relation"] == "cured_from"]
    assert [(l["child"]["hash"], l["parent"]["hash"]) for l in cured] == [(C, P)]
    assert {"FP-0003", "FP-0003.W1", "FP-0003.N1"} <= base["vids"]


def test_dry_run_writes_nothing_and_counts_what_goes(home, tmp_path):
    lp = write_list(tmp_path / "list.json", ROWS)
    before = tree_sha256(home / "archive")
    res = RM.remove(home, lp, dry_run=True, judge=fails, date="2026-11-26")
    assert tree_sha256(home / "archive") == before
    assert res["problems"] == [] and res["refused"] == [] and res["interiors"] == 2
    root = home / "archive"
    gone = set()
    for h in (P, F):
        # the second count: the families by the lineage lines, as the small home was made
        gone |= {x for x in _family_by_lineage(root, h)}
    assert res["drawings"] == len(gone)
    raw = {}
    for f in sorted(root.rglob("*.jsonl")):
        raw[f.relative_to(root).as_posix()] = _lines(f.read_bytes())
    pls = {json.loads(x)["pl_id"] for x in raw["tables/placements.jsonl"] if json.loads(x)["drawn_hash"] in gone}
    assert res["lines"]["placements"] == len(pls)
    occ = sum(1 for k, ls in raw.items() if k.startswith("tables/occurrences/") for x in ls if json.loads(x)["hash"] in gone)
    assert res["lines"]["occurrences"] == occ and occ > 0
    for fam in ("geom", "furn", "qual"):
        n = sum(1 for k, ls in raw.items() if k.startswith(f"measures/{fam}@") for x in ls if json.loads(x)["pl_id"] in pls)
        assert res["lines"][f"measures {fam}"] == n
    assert res["lines"]["verdicts"] == 3                            # FP-0003, its withdrawal, and the note on the withdrawal
    assert res["lines"]["picks"] == len(raw["tables/picks.jsonl"])  # the releases go: every pick goes with them
    assert res["lines"]["ruleset_lines"] == 2 and len(res["release_and_ruleset_files"]) == 4
    child_gone = sum(1 for x in raw["tables/lineage.jsonl"] if json.loads(x)["child"]["hash"] in gone)
    assert res["lines"]["lineage"] == child_gone


def _family_by_lineage(root: Path, h: str) -> set:
    s = {h}
    ls = [json.loads(x) for x in _lines((root / "tables/lineage.jsonl").read_bytes())]
    grown = True
    while grown:
        grown = False
        for l in ls:
            if l["relation"] in ("doors_snapped", "doors_completed") and l["parent"]["hash"] in s and l["child"]["hash"] not in s:
                s.add(l["child"]["hash"])
                grown = True
    return s


def test_refusals(home, tmp_path):
    lp = write_list(tmp_path / "list.json", ROWS)
    res = RM.remove(home, lp, dry_run=True, judge=complies)
    assert sorted(r["original"] for r in res["refused"]) == sorted([P, F]) and all("complies" in r["why"] for r in res["refused"])
    with pytest.raises(RM.RemoveError, match="refused"):
        RM.remove(home, lp, judge=complies)
    why = write_list(tmp_path / "why.json", [dict(r, why="a test: removed although it complies") for r in ROWS])
    assert RM.remove(home, why, dry_run=True, judge=complies)["refused"] == []
    # the real judgement: no stored facts in the small home, so the verdicts cannot be read now
    res = RM.remove(home, lp, dry_run=True)
    assert len(res["refused"]) == 2 and all("cannot be read now" in r["why"] or "no row" in r["why"] for r in res["refused"]), res["refused"]
    bad = write_list(tmp_path / "bad.json", ROWS + [{"id": "ab" * 32, "original": "ab" * 32, "class": "delete"}])
    assert any("no drawing of the archive" in p for p in RM.remove(home, bad, dry_run=True, judge=fails)["problems"])
    (home / "archive" / "tables" / "picks.jsonl").write_bytes(b"")          # an uncommitted change under archive/
    assert any("uncommitted" in p for p in RM.remove(home, lp, dry_run=True, judge=fails)["problems"])
    shutil.rmtree(home / ".git")
    assert any("not the top folder of a git repository" in p for p in RM.remove(home, lp, dry_run=True, judge=fails)["problems"])


def test_removal_record_health_and_second_run(home, tmp_path, base):
    lp = write_list(tmp_path / "list.json", ROWS)
    root = home / "archive"
    old = {f.relative_to(root).as_posix(): f.read_bytes() for f in root.rglob("*") if f.is_file()}
    res = RM.remove(home, lp, judge=fails, date="2026-11-26")
    rec = RM.read_record(root)
    assert [r["kind"] for r in rec] == ["removal", "interior", "interior", "shared"]
    hdr, ints, sh = rec[0], {r["hash"]: r for r in rec[1:3]}, rec[3]
    assert hdr["list_sha256"] == RM.load_list(lp)[1] and hdr["date"] == "2026-11-26" and hdr["criteria"]["stamp"] == "74e320c0b834a3e5"
    assert set(ints) == {P, F} and ints[P]["reason"] == "delete" and ints[F]["reason"] == "frozen release only"
    assert ints[P]["judged"]["furniture_set"] == "furnisher-8130eaf" and set(ints[P]["drawings"]) == base["fam"][P]
    assert set(ints[F]["verdicts"]) == {"FP-0003", "FP-0003.W1", "FP-0003.N1"}
    assert sorted(sh["files"]) == sorted([f"releases/{x}.json" for x in RELEASES] + [f"rulesets/{x}.json" for x in RULESETS])
    gone = set(ints[P]["drawings"]) | set(ints[F]["drawings"])
    assert gone == base["fam"][P] | base["fam"][F]
    now = {f.relative_to(root).as_posix(): f.read_bytes() for f in root.rglob("*") if f.is_file()}
    # every file kept is byte for byte; every table is its old lines minus some, in order; nothing kept names a removed
    # drawing except the cured interior's lineage parent and its occurrence's provenance
    for rel, b in now.items():
        if rel == RM.RECORD:
            continue
        assert rel in old, rel
        if rel.endswith(".jsonl"):
            o, n = _lines(old[rel]), _lines(b)
            it = iter(o)
            assert all(any(x == y for y in it) for x in n), rel
            for x in n:
                toks = {t.decode() for t in HEX.findall(x)} & gone
                if not toks:
                    continue
                r = json.loads(x)
                if rel == "tables/lineage.jsonl":
                    assert r["relation"] == "cured_from" and r["child"]["hash"] == C and toks == {P}
                else:
                    assert rel.startswith("tables/occurrences/") and r["hash"] == C and toks == {P}, (rel, toks)
        else:
            assert b == old[rel], rel
    for h in gone:
        assert f"drawings/{h[:2]}/{h}.json" not in now
    assert f"drawings/{C[:2]}/{C}.json" in now
    assert not (root / "releases").exists() or not any((root / "releases").iterdir())
    assert _lines(now.get("tables/picks.jsonl", b"")) == []
    # health before the commit: the removal is a fix (commit it), not a changed committed file; the lineage line is stated
    h1 = HE.check(home, recheck=False)
    stops = [f for f in h1["findings"] if f["severity"] == "stop"]
    assert not [f for f in stops if f["check"] in ("dangling", "working_tree")], stops
    assert any(f["check"] == "working_tree" and "removal not committed" in f["what"] for f in h1["findings"])
    st = [f for f in h1["findings"] if f["check"] == "removed_stated"]
    assert len(st) == 1 and st[0]["where"]["stated"] == {"lineage cured_from (parent)": 1}
    AC._git(home, "add", "-A", "archive")
    AC._git(home, "commit", "-q", "-m", "the removal")
    h2 = HE.check(home, recheck=False)
    assert not [f for f in h2["findings"] if f["check"] in ("dangling", "working_tree")]
    assert h2["counts"]["removed_interiors"] == 2
    # a second run of the same list removes nothing and writes nothing
    t = tree_sha256(root)
    again = RM.remove(home, lp, judge=fails, date="2026-11-27")
    assert again["interiors"] == 0 and again["already_removed"] == 2 and again["written"]["record_lines"] == 0
    assert tree_sha256(root) == t


def test_the_cache_is_cleaned_too(home, tmp_path, base):
    """The rebuildable cache (AR25) loses its lines and drawings of removed drawings, keeps the rest."""
    root, cache = home / "archive", home / "cache"
    pl = [p for p in base["pl"] if p["drawn_hash"] == P][0]
    kept = [p for p in base["pl"] if p["drawn_hash"] == C][0]
    (cache / "tables").mkdir(parents=True)
    fake = dict(pl, pl_id="c" * 64, sources=[{"kind": "first_query"}])
    (cache / "tables" / "placements.jsonl").write_bytes(canonical_line(fake) + canonical_line(dict(kept, pl_id="d" * 64)))
    (cache / "measures" / "geom@x").mkdir(parents=True)
    (cache / "measures" / "geom@x" / "cc.jsonl").write_bytes(canonical_line({"pl_id": "c" * 64}) + canonical_line({"pl_id": "e" * 64}))
    lp = write_list(tmp_path / "list.json", ROWS)
    res = RM.remove(home, lp, judge=fails)
    assert {k: res["cache"][k] for k in ("placements", "pl_measures", "drawings", "rulesets", "briefs")} == \
        {"placements": 1, "pl_measures": 1, "drawings": 0, "rulesets": 0, "briefs": 0}
    assert [json.loads(x)["pl_id"] for x in _lines((cache / "tables" / "placements.jsonl").read_bytes())] == ["d" * 64]
    assert [json.loads(x)["pl_id"] for x in _lines((cache / "measures" / "geom@x" / "cc.jsonl").read_bytes())] == ["e" * 64]
    # a cache filled after the removal (or the cache of another home of the same archive, the main clone after a merge):
    # running the same list again removes nothing from the archive and cleans the cache by the record
    AC._git(home, "add", "-A", "archive")
    AC._git(home, "commit", "-q", "-m", "the removal")
    with open(cache / "tables" / "placements.jsonl", "ab") as fh:
        fh.write(canonical_line(dict(fake, pl_id="f" * 64)))
    again = RM.remove(home, lp, judge=fails)
    assert again["interiors"] == 0 and again["cache"]["placements"] == 1
    assert [json.loads(x)["pl_id"] for x in _lines((cache / "tables" / "placements.jsonl").read_bytes())] == ["d" * 64]


def test_the_import_never_writes_a_removed_interior_again(home, tmp_path, base):
    """`Store(exclude=...)` (the importer's store, `importer.run.run_import`) skips the removed files and lines and counts
    them; the measuring runs do not count a skipped line as new; a dry store of the home with the record writes neither
    removed drawn drawing again (until rebuild R5 the importer's drawing step ran again from `sources/` into it; that
    step went with the paper's readers, the store's refusal is what it relied on)."""
    from stc.evals.measures import runs as RUNS
    lp = write_list(tmp_path / "list.json", ROWS)
    root = home / "archive"
    old_p = (root / "drawings" / P[:2] / f"{P}.json").read_bytes()
    occ_p = [x for f in sorted((root / "tables" / "occurrences").glob("*.jsonl")) for x in _lines(f.read_bytes()) if json.loads(x)["hash"] == P]
    RM.remove(home, lp, judge=fails)
    ex = RM.Exclusion.load(home)
    assert ex.originals.keys() == {P, F} and P in ex.drawings
    st = Store(root, exclude=ex)
    with st.lock:
        assert st.put_bytes(f"drawings/{P[:2]}/{P}.json", old_p) is False
        occ = json.loads(occ_p[0])
        tab = st.sharded("tables/occurrences", lambda r: r["occ_id"], lambda r: "2026-10")
        assert RUNS.new_keys(tab, [occ], lambda r: r["occ_id"]) == []
        assert tab.append([occ]) == 0
        new = dict(occ, occ_id="0" * 20, hash=C)
        assert RUNS.new_keys(tab, [new], lambda r: r["occ_id"]) == ["0" * 20]
    assert not (root / "drawings" / P[:2] / f"{P}.json").exists()
    assert st.counts["excluded_files"] == 1 and st.counts["excluded_lines"] == 1
    dry = Store(root, dry=True, exclude=ex)
    assert dry.put_bytes(f"drawings/{P[:2]}/{P}.json", old_p) is False
    written = set(dry._dry_files)
    assert f"drawings/{P[:2]}/{P}.json" not in written and f"drawings/{F[:2]}/{F}.json" not in written
    assert dry.counts["excluded_files"] >= 1
    # without the record the same write goes through (the test is not vacuous)
    dry2 = Store(root, dry=True)
    dry2.put_bytes(f"drawings/{P[:2]}/{P}.json", old_p)
    assert f"drawings/{P[:2]}/{P}.json" in dry2._dry_files


def test_a_shape_a_shape_link_names_stays(home, tmp_path):
    """Shape links are the briefs' data and stay (H257's rehearsal found 201 shapes of the briefs' records taken with
    their interiors, so `stc designer plan` and `library show` lost them): a shape a kept shape link names is kept."""
    lp = write_list(tmp_path / "list.json", ROWS)
    lst, sha = RM.load_list(lp)
    gone = [f for f in RM.plan(home, lst, sha, judge=fails)["_files"] if f.startswith("shapes/")]
    assert gone, "the small home must have a shape that goes with the interiors"
    sid = gone[0].split("/")[2][:-5]
    (home / "archive" / "tables" / "shape_links.jsonl").write_bytes(canonical_line({"brief": "T", "record": "C1", "shape_id": sid, "version": "v1"}))
    AC._git(home, "add", "-A", "archive")
    AC._git(home, "commit", "-q", "-m", "a shape link")
    after = [f for f in RM.plan(home, lst, sha, judge=fails)["_files"] if f.startswith("shapes/")]
    assert gone[0] not in after and set(after) == set(gone[1:])


# ------------------------------------------------------------------------------------- the words (H259, T022's request) ---

def _removed(home, tmp_path):
    lp = write_list(tmp_path / "list.json", ROWS)
    RM.remove(home, lp, judge=fails, date="2026-11-26")
    AC._git(home, "add", "-A", "archive")
    AC._git(home, "commit", "-q", "-m", "the removal")
    for rel in [x for x in _git("ls-tree", "-r", "--name-only", AC.BEFORE_REMOVAL, "--", "briefs/B30-3S").decode().split("\n") if x]:
        (home / rel).parent.mkdir(parents=True, exist_ok=True)
        (home / rel).write_bytes(_git("show", f"{AC.BEFORE_REMOVAL}:{rel}"))
    return lp


def _cli(home, *args):
    import os
    import sys
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    return subprocess.run([sys.executable, "-m", "stc.cli", *args, "--home", str(home)], capture_output=True, text=True, encoding="utf-8",
                          errors="replace", env=env, timeout=600)


def test_no_rule_set_in_force_is_said_in_words(home, tmp_path):
    """After the removal of the frozen releases, the readers whose default rule set was a release's say so in words:
    `stc archive query --status`, the export's status columns, `stc eval run`; with a rule set named they answer as before."""
    from stc.archive import export as X
    from stc.archive import query as Q
    from stc.evals.evals import evals, format_text
    _removed(home, tmp_path)
    words = ("no rule set is in force", "removed on 2026-11-26", "archive/tables/removed.jsonl")
    with pytest.raises(Q.QueryError) as e:
        Q.query(home, status=["passed"], use_index=False)
    assert all(w in str(e.value) for w in words) and "--status-ruleset" in str(e.value)
    assert isinstance(Q.query(home, status=["passed"], status_ruleset="base-2026-10-13", use_index=False), list)
    # H267: a status word that needs no rule set (a false positive, an accepted exception) is answered as before
    assert Q.query(home, status=["accepted_exception"], use_index=False) == [] and isinstance(Q.query(home, status=["!false_positive"], use_index=False), list)
    with pytest.raises(Q.QueryError):
        Q.query(home, status=["!rejected"], use_index=False)
    r = _cli(home, "archive", "query", "--status", "passed", "--count", "--no-index")
    assert r.returncode == 1 and "no rule set is in force" in r.stderr and "Traceback" not in r.stderr, r.stderr[-800:]
    with pytest.raises(X.ExportError) as e:
        X.export_csv(home, tmp_path / "e.csv")
    assert all(w in str(e.value) for w in words) and "--no-status" in str(e.value)
    assert X.export_csv(home, tmp_path / "e2.csv", ruleset="base-2026-10-13")["rows"] >= 1
    assert X.export_csv(home, tmp_path / "e3.csv", with_status=False)["rows"] >= 1
    pl = [p for p in json.loads("[" + ",".join(x.decode() for x in _lines((home / "archive/tables/placements.jsonl").read_bytes())) + "]")
          if p["drawn_hash"] == C][0]["pl_id"]
    ev = evals(pl, home=home)
    assert ev["ruleset"] is None and all(w in ev["no_ruleset"] for w in words) and ev["no_ruleset"] in format_text(ev)
    assert evals(pl, "base-2026-10-13", home=home)["ruleset"]["id"] == "base-2026-10-13"


def test_a_removed_brief_is_said_in_words(home, tmp_path):
    """`stc library show`, `count`, `sample` (and `compose`) for a brief removed with the frozen releases: a sentence with
    the date of the record, exit 2, no traceback."""
    from stc.evals.library import library
    _removed(home, tmp_path)
    words = ("B30-3S v1.0: the brief was removed with the frozen releases on 2026-11-26", "archive/tables/removed.jsonl")
    with pytest.raises(ValueError) as e:
        library("B30-3S", home=home, measure=False)
    assert all(w in str(e.value) for w in words)
    # H275: naming a rule set does not open a removed brief (it was the hint here; the brief is refused whatever is asked)
    with pytest.raises(ValueError) as e2:
        library("B30-3S", None, "base-2026-10-13", home=home, measure=False)
    assert all(w in str(e2.value) for w in words)
    for args in (("library", "show", "--brief", "B30-3S", "--no-measure"), ("count", "run", "--brief", "B30-3S"),
                 ("sample", "run", "--brief", "B30-3S", "--n", "2", "--seed", "1")):
        r = _cli(home, *args)
        assert r.returncode == 2 and words[0] in r.stderr and "Traceback" not in r.stderr, (args, r.stderr[-800:])


# ------------------------------------------------------------------- a stale cache after the removal (H275) ---

def test_a_removed_brief_or_rule_set_is_refused_whatever_the_cache_holds(home, tmp_path, base):
    """After the removal, a reader asked for a removed brief or a removed rule set gives the sentence, also with a rule
    set named and whatever the home's cache still holds (the main clone's case: query-made placements of kept interiors
    on the releases' shapes made `library('A40-3S', ruleset=...)` answer)."""
    from stc.archive import export as X
    from stc.archive import query as Q
    from stc.evals import library as LIB
    from stc.evals.evals import evals
    _removed(home, tmp_path)
    for brief, rs in (("A40-3S", "base-2026-10-13"), ("B30-3S", None), ("h-anything", "release-A40-3S-v1.0")):
        with pytest.raises(ValueError) as e:
            LIB.library(brief, None, rs, home=home, measure=False)
        assert "removed with the frozen releases on 2026-11-26" in str(e.value), (brief, rs, str(e.value))
    with pytest.raises(Q.QueryError, match="the rule set release-B30-3S-v1.0 was removed"):
        Q.query(home, rules=["release-B30-3S-v1.0=pass"], use_index=False)
    with pytest.raises(Q.QueryError, match="the rule set release-A40-3S-v1.0 was removed"):
        Q.query(home, status=["passed"], status_ruleset="release-A40-3S-v1.0", use_index=False)
    pl = [p for p in base["pl"] if p["drawn_hash"] == C][0]["pl_id"]
    with pytest.raises(KeyError, match="was removed with the frozen releases"):
        evals(pl, "release-A40-3S-v1.0", home=home)
    with pytest.raises(X.ExportError, match="was removed with the frozen releases"):
        X.export_csv(home, tmp_path / "e.csv", ruleset="release-B30-3S-v1.0")
    r = _cli(home, "library", "show", "--brief", "A40-3S", "--ruleset", "base-2026-10-13", "--no-measure")
    assert r.returncode == 2 and "removed with the frozen releases" in r.stderr and "Traceback" not in r.stderr, r.stderr[-600:]


def test_a_second_run_cleans_a_stale_cache(home, tmp_path, base):
    """The cache rule (AR37, H275): run again on an archive cleaned before, the list takes from the cache what exists
    only for a removed brief or rule set (a placement on a shape that only a removed brief's shape link names, its
    measure line, a cached release rule set, a derived brief folder of a removed brief) and keeps what a kept thing
    names (a placement on a shape a project's derived brief names, on a kept interior's shape)."""
    lp = _removed(home, tmp_path)
    root, cache = home / "archive", home / "cache"
    kept = [p for p in base["pl"] if p["drawn_hash"] == C][0]
    gone_sid, brief_sid = "e" * 64, "f" * 64
    with open(root / "tables" / "shape_links.jsonl", "ab") as fh:      # a shape only the removed brief A40-3S links
        fh.write(canonical_line({"brief": "A40-3S", "record": "C999", "shape_id": gone_sid, "version": "v1.0"}))
    AC._git(home, "add", "-A", "archive")
    AC._git(home, "commit", "-q", "-m", "a link of a removed brief")
    (cache / "tables").mkdir(parents=True)
    lines = [dict(kept, pl_id="1" * 64, shape_id=gone_sid, sources=[{"kind": "first_query"}]),
             dict(kept, pl_id="2" * 64, shape_id=brief_sid, sources=[{"kind": "first_query"}]),
             dict(kept, pl_id="3" * 64, sources=[{"kind": "first_query"}])]
    (cache / "tables" / "placements.jsonl").write_bytes(b"".join(canonical_line(x) for x in lines))
    (cache / "measures" / "geom@x").mkdir(parents=True)
    (cache / "measures" / "geom@x" / "11.jsonl").write_bytes(canonical_line({"pl_id": "1" * 64}) + canonical_line({"pl_id": "2" * 64}))
    (cache / "briefs" / "h-0123456789ab@v1.0").mkdir(parents=True)
    (cache / "briefs" / "h-0123456789ab@v1.0" / "derived.json").write_bytes(canonical_line({"records": [{"shape_id": brief_sid}]}))
    (cache / "briefs" / "A40-3S@v1.0").mkdir(parents=True)
    (cache / "briefs" / "A40-3S@v1.0" / "derived.json").write_bytes(canonical_line({"records": [{"shape_id": gone_sid}]}))
    (cache / "rulesets").mkdir()
    (cache / "rulesets" / "release-A40-3S-v1.0.json").write_bytes(b"{}\n")
    (cache / "rulesets" / "base-2026-10-13+x.json").write_bytes(b"{}\n")
    res = RM.remove(home, lp, judge=fails)
    assert res["interiors"] == 0 and res["written"]["record_lines"] == 0
    assert {k: res["cache"][k] for k in ("placements", "pl_measures", "rulesets", "briefs")} == {"placements": 1, "pl_measures": 1, "rulesets": 1, "briefs": 1}
    left = [json.loads(x)["pl_id"] for x in _lines((cache / "tables" / "placements.jsonl").read_bytes())]
    assert left == ["2" * 64, "3" * 64]
    assert [json.loads(x)["pl_id"] for x in _lines((cache / "measures" / "geom@x" / "11.jsonl").read_bytes())] == ["2" * 64]
    assert not (cache / "rulesets" / "release-A40-3S-v1.0.json").exists() and (cache / "rulesets" / "base-2026-10-13+x.json").exists()
    assert not (cache / "briefs" / "A40-3S@v1.0" / "derived.json").exists() and (cache / "briefs" / "h-0123456789ab@v1.0" / "derived.json").exists()
    again = RM.remove(home, lp, judge=fails)
    assert not any(again["cache"][k] for k in ("placements", "pl_measures", "rulesets", "briefs"))
