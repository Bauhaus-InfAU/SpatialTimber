"""Copies of the archive for the tests of ARCHIVE.md (section 5.4, H053): the tests never write the clone's
`archive/`. A copy holds the tracked files of `archive/` (and `briefs/`, which `stc count` and the composer read), byte for
byte (`git ls-files`; no `index.sqlite`, no cache), under a temporary folder; with `git=True` it is its own git repository
with one commit, for `stc archive commit` and the health check. A module copies once (`make_copy`) and a test that writes
takes its own copy of that (`clone_copy`). `clone_state()` before and `assert_clone_unchanged(before)` after a module prove
that the clone's archive did not change (git status of `archive/` empty, every table file of the same size and bytes).

Rebuild R5, slice 4: "the clone" is the git checkout of the whole archive with its history (`archive_repo`): the old
Building Composer clone on this machine until the archive has its own repository (R6). No default names it: the variable
`STC_TEST_ARCHIVE_REPO` does, and a test that needs it (all in `tests/deep.txt`) skips without it, with that reason. The
standard set reads only the home (`STC_HOME`) and the neutral archive slice (`slice_copy`).
"""
from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from stc import config

ENV_ARCHIVE_REPO = "STC_TEST_ARCHIVE_REPO"


def archive_repo() -> Path | None:
    """The git checkout of the whole archive with its history (`STC_TEST_ARCHIVE_REPO`), or None when the variable is
    unset (rebuild R5: no default; the paper root went)."""
    v = (os.environ.get(ENV_ARCHIVE_REPO) or "").strip()
    return Path(v).expanduser().resolve() if v else None


CLONE = archive_repo()
NO_REPO = (f"needs the whole archive with its git history: set {ENV_ARCHIVE_REPO} to its checkout (rebuild R5: the old "
           "clone is no default any more; the archive's own repository comes with R6)")


def need_repo() -> Path:
    """`CLONE`, or a skip of the calling test with the reason `NO_REPO`."""
    if CLONE is None or not (CLONE / ".git").exists():
        pytest.skip(NO_REPO)
    return CLONE

# H257 (AR37): the last commit whose archive holds every interior before the clean-archive removal (IN68, IN71). H259: the
# import of round B and of H256's cures, e1a7b0de (2026-11-26), the last commit of the old repository's studio branch that changes `archive/`
# before the removal (clean-archive's own commits change only archive/FORMAT.md, which no test reads); it was b542856c
# (H253) in H257. Tests that prove something about the archive as it was (the parity of the rule sets and the plan-2
# measures over every placement, the lift counts, the search results pinned on release interiors) read a copy of
# `archive/` at this commit (`make_copy_at`), so the removal does not take their object away. An import before the
# removal moves it (and their pins) again. The tag on the commit before the removal is made on the day of the removal.
BEFORE_REMOVAL = "e1a7b0de24bec684b4caf0eb4d4ac57a3469b896"

# H257: the archive's expected sizes, one table read by every test that counts the clone's archive for its own sake (a
# count that is not the point of the test). An import or a removal changes this one place: `count_sizes(CLONE)` prints
# the new values, and `test_archive_sizes.py` checks the table against it, a count read straight from the files and lines
# (independent of the readers the tests use: `stc.evals.status.Archive`, `stc.plan2`). History: the refill import of
# cf7d103d (643 refill drawings, 5,935 drawings, 7,067 placements), the import of b542856c (H253, + 14 format-2 drawings),
# the import of e1a7b0de (round B 79, H256's cures 35: + 114 drawings, + 41 placements). After the rehearsed removal of
# H259 the same counts are in scratch/H259/results.md.
# The sizes after the clean-archive removal of 2026-11-26 (2bfacf0f; before it: BEFORE_REMOVAL).
# 2026-11-27: + 116 designed interiors of the round for a third and fourth interior (107 format 2, 9 format 1; 5 new shapes).
# 2026-11-27, second import: + 31 designed interiors of the round toward 90 % (30 format 2, 1 format 1; 25 new shapes).
# 2026-12-01: + 41 designed interiors (34 of the round toward 90 %, 7 of the round for more options; 39 format 2, 2 format 1; 34 new shapes).
ARCHIVE_SIZES = {
    "drawings": 2004,                      # drawing files (+ 9 of the studio's addition of 2026-12-04, H324, + 51 cured kitchen moves of 2026-12-08, T026 H357, IN90)
    "drawings dz1": 392, "drawings dz1c": 67, "drawings dz1s": 175, "drawings dz2": 1370,   # by hash version (dz2 + 9 of H324)
    "malformed drawings": 0,
    "lifted drawings": 1892,               # drawings that lift@1 rewrites: those with an Open kitchen in the legend (test_plan2_archive; a drawing with a closed Kitchen has nothing to rewrite and is not counted; H283 2026-12-02: no new drawing carries a problem word; no second count here)
    "refill drawings": 1578,                # every occurrence of the drawing is an imported refill interior
    "studio added drawings": 9,            # drawings the studio added itself (IN90, `stc archive commit`, occurrence archive "stc_add"): 9 of H324 (2026-12-04, 4d13e522); protocol drawings that are not refill drawings
    "placements": 1671,                    # lines of tables/placements.jsonl (each with its geom line)
    "refill placements": 217,              # placements of refill drawings (format 1; format 2 has none)
    "moved drawings": 175, "doors moved": 600,     # AR24: the doors_snapped lines (their number, the sum of `moved`)
    "doors not moved": 0,                  # AR24's report (`snap.build` over the archive, H264): 29 before the removal of 2026-11-26 (2bfacf0f), 0 after it (every drawing with an unmovable door was removed); also doors of drawings where nothing moved (no line; no second count)
    "studio_add runs": 651,                # measuring runs of kind studio_add (tables/measure_runs.jsonl)
    "occurrences source~task_04_alt": 22,   # occurrences whose source (first three folders of source_ref.path) names task_04_alt
    "dz1 open kitchens in symmetric outlines": 184,   # drawn `dz1`, not malformed, doors known, an Open kitchen, an outline with a mirror symmetry (test_plan2_archive's dz2 mirror test)
    "judged interiors": 1762,             # 946 + 116 of the import of 2026-11-27 + 31 + 41 + 49 + 77 of the imports of 2026-12-01 evening + 21 + 22 + 53 of the Demo Project round + 104 of its step 2 and the rest round (2026-12-02) + 240 of the rest and ninety2 rounds (2026-12-03) + 11 of the studio (2026-12-04) + 51 cured kitchen moves (T026, 2026-12-08); after the removal of 2026-11-26 (2bfacf0f): 946 rows, every one complying; before it: compliance.archive_interiors rows not left out (2,904 rows, 10 left out; no second count here)
}


def count_sizes(home) -> dict:
    """The keys of ARCHIVE_SIZES (but `lifted drawings`, which only the plan-2 reader counts, `doors not moved`, which only
    the snapping's report counts: a drawing where no door moved has no lineage line, and `judged interiors`, which only
    `compliance.archive_interiors` gives) counted from the files and
    lines of `<home>/archive` alone: drawing files by their `hash_version`, occurrences by `inputs.refill`, placements,
    lineage, measuring runs; the outline's mirror symmetries by `stc.core.drawing_keys.key_symmetries` (R3's copy of the paper's archive_lib)."""
    import json
    from collections import Counter
    root = Path(home) / "archive"
    out: dict = {}
    from stc.core.drawing_keys import key_symmetries     # R3's copy of the paper's archive_lib (proven equal)
    hv, n, mal, ok_sym = Counter(), 0, 0, 0
    for f in (root / "drawings").glob("*/*.json"):
        d = json.loads(f.read_bytes())
        n += 1
        hv[d.get("hash_version", "dz1")] += 1
        mal += bool(d.get("malformed"))
        if (d.get("hash_version", "dz1") == "dz1" and not d.get("malformed") and d.get("doors_known")
                and "Open kitchen" in ((d.get("layout") or {}).get("legend") or {}).values() and len(key_symmetries(d["outline_key"])) >= 2):
            ok_sym += 1
    out["dz1 open kitchens in symmetric outlines"] = ok_sym
    out["drawings"] = n
    for k in ("dz1", "dz1c", "dz1s", "dz2"):
        out[f"drawings {k}"] = hv.get(k, 0)
    out["malformed drawings"] = mal
    flags: dict = {}
    added: set = set()
    src = 0
    for f in sorted((root / "tables" / "occurrences").glob("*.jsonl")):
        for ln in f.read_bytes().splitlines():
            if ln.strip():
                o = json.loads(ln)
                flags.setdefault(o["hash"], []).append(isinstance((o.get("inputs") or {}).get("refill"), dict))
                if o.get("archive") == "stc_add":
                    added.add(o["hash"])
                path = (o.get("source_ref") or {}).get("path") or ""
                src += "task_04_alt" in "/".join(path.split("/")[:3])
    refill = {h for h, fl in flags.items() if all(fl)}
    out["refill drawings"] = len(refill)
    out["studio added drawings"] = len(added - refill)       # the studio's own additions (IN90, `stc archive commit`)
    pls = [json.loads(x) for x in (root / "tables" / "placements.jsonl").read_bytes().splitlines() if x.strip()]
    out["placements"] = len(pls)
    out["refill placements"] = sum(1 for p in pls if p["drawn_hash"] in refill)
    snaps = [l for l in (json.loads(x) for x in (root / "tables" / "lineage.jsonl").read_bytes().splitlines() if x.strip())
             if l.get("relation") == "doors_snapped"]
    out["moved drawings"] = len(snaps)
    out["doors moved"] = sum(l.get("moved", 0) for l in snaps)
    runs = [json.loads(x) for x in (root / "tables" / "measure_runs.jsonl").read_bytes().splitlines() if x.strip()]
    out["studio_add runs"] = sum(1 for r in runs if r.get("kind") == "studio_add")
    out["occurrences source~task_04_alt"] = src
    return out


def _git(cwd: Path, *args: str, check: bool = True) -> str:
    r = subprocess.run(["git", "-C", str(cwd), "-c", "core.autocrlf=false", "-c", "core.safecrlf=false", *args],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and r.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)}: {r.stdout}{r.stderr}")
    return r.stdout


def tracked(parts=("archive", "briefs")) -> list[str]:
    out = _git(need_repo(), "ls-files", "-z", "--", *parts)
    return sorted(x for x in out.split("\0") if x)


def make_copy(dest, parts=("archive", "briefs"), git: bool = False) -> Path:
    """Copy the tracked files of `parts` of the clone into `dest` (a new folder: the copy's STC_HOME) and return it."""
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=False)
    for rel in tracked(parts):
        src = need_repo() / rel
        dst = dest / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
    relabel(dest)
    if git:
        init_git(dest)
    return dest


# rebuild R4: the neutral archive slice (an STC_HOME, its measures already relabelled): the pool shapes on the outlines of
# the test buildings T1-bar and T2-core, their drawings, placements, table and measure lines (`stc/tools/fixtures/build_fixtures.py`)
SLICE = Path(__file__).resolve().parents[1] / "fixtures" / "neutral_archive"


def slice_copy(dest) -> Path:
    """A copy of the neutral archive slice in `dest` (a new folder: the copy's STC_HOME), for a test that reads or writes an
    archive of its own without the clone (rebuild R4)."""
    dest = Path(dest)
    shutil.copytree(SLICE, dest)
    return dest


def slice_shapes(home) -> dict:
    """{shape id: shape record} of `<home>/archive/shapes` (the slice is small: every record is read)."""
    import json
    return {d["shape_id"]: d for d in (json.loads(p.read_bytes()) for p in sorted((Path(home) / "archive" / "shapes").glob("*/*.json")))}


def slice_placements(home) -> list[dict]:
    """The lines of `<home>/archive/tables/placements.jsonl`."""
    import json
    p = Path(home) / "archive" / "tables" / "placements.jsonl"
    return [json.loads(x) for x in p.read_bytes().splitlines() if x.strip()]


def slice_state() -> dict:
    """The slice in the tree now ({path under archive/: (size, mtime)}): a test that reads it in place proves with
    `assert_slice_unchanged` that it wrote nothing there (it works on a copy, `slice_copy`)."""
    return tree(SLICE)


def assert_slice_unchanged(before: dict) -> None:
    assert tree(SLICE) == before, "the archive slice under tests/fixtures/neutral_archive changed during the tests"


def _placed_designs(home, sid: str, memo: dict) -> int:
    import copy
    from stc.floorplan import brief as B
    from stc.floorplan import reuse as RU
    pl = RU.placements(copy.deepcopy(B.from_archive(sid, home)), conditions={"sources": ["archive"]}, home=home, memo=memo)
    return len({x["design"]["id"] for x in pl if x["design"]["kind"] == "archive"})


def reuse_shape(home) -> str:
    """The shape of the reuse tests (rebuild R4, in place of a paper release record): the 2r shape of the slice with the
    most placements (ties by shape id). Its own interiors (fit `shape`) and those of another shape of its outline (fit
    `outline`) are placed on it, and it has a facade on its south side for the party-wall variant."""
    from collections import Counter
    sh = slice_shapes(home)
    n = Counter(p["shape_id"] for p in slice_placements(home))
    return sorted((s for s in sh if sh[s]["type"] == "2r"), key=lambda s: (-n[s], s))[0]


def many_designs_shape(home) -> str:
    """The shape whose brief gets placements of the most archive designs (rebuild R4, in place of a paper release record
    with many drawings on many shapes of its outline key): of every outline key of the slice its first shape (by id), the
    one with the most designs placed on it (ties by shape id)."""
    sh = slice_shapes(home)
    first: dict = {}
    for s in sorted(sh):
        first.setdefault(sh[s]["outline_key"], s)
    memo: dict = {}
    n = {s: _placed_designs(home, s, memo) for s in first.values()}
    return sorted(n, key=lambda s: (-n[s], s))[0]


def rectangle_shape(home, most: int = 20) -> str:
    """A rectangle with many placed plans, at most `most` (rebuild R4, in place of a paper release record): of the shapes
    of the slice whose outline has four corners, the one with the most placements of archive designs not above `most`
    (ties: the smallest apartment type first, whose plans are checked fastest, then by shape id)."""
    import copy
    from stc.floorplan import brief as B
    from stc.floorplan import reuse as RU
    sh = slice_shapes(home)
    memo: dict = {}
    n = {}
    for s in sorted(sh):
        if len(sh[s]["outline_key"].split(";")) == 4:
            n[s] = len(RU.placements(copy.deepcopy(B.from_archive(s, home)), conditions={"sources": ["archive"]}, home=home, memo=memo))
    return sorted((s for s in n if n[s] <= most), key=lambda s: (-n[s], sh[s]["type"], s))[0]


def own_interiors(home, sid: str) -> dict:
    """{original drawing: {it, its moved version}} of the drawings placed on the shape `sid` in the slice (rebuild R4: the
    shape's own interiors, in place of a release record's slots and their versions with moved doors)."""
    import json
    root = Path(home) / "archive" / "tables"
    moved = {}
    for x in (root / "lineage.jsonl").read_bytes().splitlines():
        if x.strip():
            l = json.loads(x)
            if l.get("relation") == "doors_snapped":
                moved[l["parent"]["hash"]] = l["child"]["hash"]
    child = {c: p for p, c in moved.items()}
    out: dict = {}
    for p in slice_placements(home):
        if p["shape_id"] == sid:
            h = child.get(p["drawn_hash"], p["drawn_hash"])
            out.setdefault(h, {h}).update({moved[h]} if h in moved else set())
    return out


def relabel(home) -> Path:
    """Give the copy's stored measures the labels of today's code (`stc archive relabel`, map R3), as the switch-over
    does for the real archive: the clone's archive holds the labels of the research code it ran (rebuild R3)."""
    from stc.archive import relabel as RL
    RL.relabel(Path(home))
    return Path(home)


def make_copy_at(commit: str, dest, parts=("archive", "briefs")) -> Path:
    """The files of `parts` as the commit `commit` of the clone holds them (`git archive`, byte for byte: the clone
    stores every file with `-text`) in `dest` (a new folder: the copy's STC_HOME). For a test that must run on the archive
    as it was before a commit added what the test adds itself (H246: the refill import of cf7d103d)."""
    import tarfile
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=False)
    pr = subprocess.Popen(["git", "-C", str(need_repo()), "archive", "--format=tar", commit, "--", *parts], stdout=subprocess.PIPE)
    with tarfile.open(fileobj=pr.stdout, mode="r|") as tf:
        for m in tf:
            if m.isfile():
                dst = dest / m.name
                dst.parent.mkdir(parents=True, exist_ok=True)
                with tf.extractfile(m) as fh:
                    dst.write_bytes(fh.read())
    if pr.wait() != 0:
        raise RuntimeError(f"git archive {commit} failed ({pr.returncode})")
    return relabel(dest)


FIXTURE_BRIEFS = {"h-b7d6cb349608": "t015_brief", "h-2ae0d03d9284": "h266_brief"}    # content id: folder under data/


def derive_fixture_briefs(home, measure: bool = True) -> dict:
    """Count the two derived fixture briefs (`data/t015_brief/`, `data/h266_brief/`) on `home` (a copy, never the clone),
    each as a process with `home` as STC_HOME: the brief is derived into the copy's cache and, with `measure`, its
    library's candidates are measured there by first-query measuring (H267: the footing of the tests whose briefs were
    the two frozen briefs of the releases). Returns {content id: the count's JSON}."""
    import json
    import os
    import sys
    home = Path(home)
    if CLONE is not None and home.resolve() == CLONE.resolve():
        raise RuntimeError("derive_fixture_briefs writes into the home's cache: never on the clone")
    env = {k: v for k, v in os.environ.items() if k != config.ENV_HOME}
    env[config.ENV_HOME] = str(home)
    out = {}
    for cid, name in FIXTURE_BRIEFS.items():
        proj = home / "fixture_projects" / name / "brief"
        proj.mkdir(parents=True, exist_ok=True)
        for f in ("brief.json", "subdivisions.json"):
            shutil.copyfile(Path(__file__).with_name("data") / name / f, proj / f)
        args = [sys.executable, "-m", "stc.cli", "count", "run", "--brief", str(proj), "--json"] + (["--measure"] if measure else [])
        p = subprocess.run(args, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=1800,
                           stdin=subprocess.DEVNULL)
        if p.returncode != 0:
            raise RuntimeError(f"{name}: {p.stderr[-2000:]}")
        c = json.loads(p.stdout)[0]
        assert c["brief"] == cid, (name, c["brief"])
        out[cid] = c
    return out


def refill_drawings(home) -> set[str]:
    """{drawn hash} of the drawings every occurrence of which is an imported refill interior
    (`stc.archive.refill_import.is_refill_occurrence`; H246: the refill import of 2026-11-25, cf7d103d, added 643). A
    test that proves something of the archive before that import restricts its search to the other designs with them."""
    from stc.archive.refill_import import is_refill_occurrence
    from stc.evals.status import Archive
    by: dict = {}
    for o in Archive(home, cache=False).occurrences.values():
        by.setdefault(o["hash"], []).append(is_refill_occurrence(o))
    return {h for h, flags in by.items() if all(flags)}


def init_git(home: Path) -> None:
    home = Path(home)
    (home / ".gitattributes").write_bytes(b"* -text\n")
    (home / ".gitignore").write_bytes(b"archive/index.sqlite\narchive/.lock\ncache/\n")
    _git(home, "init", "-q")
    _git(home, "config", "user.name", "archive copy (test)")
    _git(home, "config", "user.email", "test@example.invalid")
    _git(home, "config", "commit.gpgsign", "false")
    # H292 (C46): no automatic gc in the copy. With some 9,000 loose objects the commit started `git gc --auto` in the
    # background, which ran beside the repack below and packed the branch into `packed-refs`, leaving `.git/refs/heads`
    # and `.git/refs/tags` empty. Empty folders under the temporary folder were then seen to vanish while a module ran
    # (`.git/refs` gone: git no longer found the repository, the health check said "not a git repository" instead of the
    # stop the test expects). With gc off the branch stays a file in `.git/refs/heads`, and the repack and prune below
    # are the only packing, done before the copy is used.
    _git(home, "config", "gc.auto", "0")
    _git(home, "config", "maintenance.auto", "false")
    _git(home, "add", "-A")
    _git(home, "commit", "-q", "-m", "archive copy")
    _git(home, "repack", "-a", "-d", "-q")          # one pack instead of 9000 loose objects: a copy of the copy is fast
    _git(home, "prune-packed")


def clone_copy(src, dest) -> Path:
    """A copy of a copy (its git folder included), for a test that writes. The append-only files (`*.jsonl`) and the git
    folder are copied; every other file of the copy is write-once (drawings, shapes, blobs, releases, rule sets: the store
    writes a new file through a temporary file and `os.replace`, never into an existing one), so it is hard-linked to the
    module's copy (fast, and a virus scanner does not read it again). Never used on the clone itself."""
    src, dest = Path(src).resolve(), Path(dest)
    if CLONE is not None and (src == CLONE.resolve() or (src / "archive").resolve() == (CLONE / "archive").resolve()):
        raise ValueError("clone_copy copies a test copy, never the clone")
    for p in sorted(src.rglob("*")):
        rel = p.relative_to(src)
        q = dest / rel
        if p.is_dir():
            q.mkdir(parents=True, exist_ok=True)
            continue
        q.parent.mkdir(parents=True, exist_ok=True)
        if rel.parts[0] in (".git", "cache") or p.suffix == ".jsonl" or p.name in (".gitattributes", ".gitignore"):
            shutil.copyfile(p, q)
        else:
            try:
                os.link(p, q)
            except OSError:
                shutil.copyfile(p, q)
    return dest


def table_files(home) -> dict[str, bytes]:
    """{path under archive/: bytes} of every append-only table and measure file of a copy."""
    root = Path(home) / "archive"
    out = {}
    for sub in ("tables", "measures"):
        for p in sorted((root / sub).rglob("*.jsonl")) if (root / sub).is_dir() else []:
            out[p.relative_to(root).as_posix()] = p.read_bytes()
    return out


def tree(home, content: bool = False) -> dict:
    """{path under archive/: (size, mtime in ns)} of every file of the copy's archive (the lock and the SQLite index left
    out): any write, also of the same bytes, changes it (the store writes a new file through a temporary file and
    `os.replace`, and appends to tables). `content=True` gives the sha256 instead (reads every file: a freshly copied
    archive costs minutes on the first read under a virus scanner)."""
    root = Path(home) / "archive"
    out = {}
    for p in sorted(root.rglob("*")):
        if p.is_file() and p.name not in (".lock", "index.sqlite", "index.sqlite-journal"):
            if content:
                out[p.relative_to(root).as_posix()] = hashlib.sha256(p.read_bytes()).hexdigest()
            else:
                st = p.stat()
                out[p.relative_to(root).as_posix()] = (st.st_size, st.st_mtime_ns)
    return out


def grown_only(before_tables: dict[str, bytes], before_tree: dict[str, str], home) -> list[str]:
    """What breaks append-only between two states of a copy: a table file that is not a byte prefix of its new state, a
    file that changed or disappeared. Empty when the copy only grew by appended lines and new files."""
    bad = []
    now_tables = table_files(home)
    for rel, b in before_tables.items():
        n = now_tables.get(rel)
        if n is None or not n.startswith(b):
            bad.append(f"table {rel} is not a byte prefix of its new state")
    now = tree(home)
    for rel, h in before_tree.items():
        if rel in before_tables:
            continue
        if now.get(rel) != h:
            bad.append(f"file {rel} changed or disappeared")
    return bad


def archive_state(home) -> dict:
    """The archive of `home` now: `git status --porcelain -- archive` when `home` is a git checkout (else ""), the size of
    every table and measure file, the number of drawing and shape files."""
    home = Path(home)
    root = home / "archive"
    if not root.is_dir():
        return {"status": "", "sizes": {}, "drawings": 0, "shapes": 0}
    sizes = {}
    for sub in ("tables", "measures"):
        for p in sorted((root / sub).rglob("*.jsonl")):
            sizes[p.relative_to(root).as_posix()] = p.stat().st_size
    status = _git(home, "status", "--porcelain", "--", "archive") if (home / ".git").exists() else ""
    return {"status": status, "sizes": sizes,
            "drawings": sum(1 for _ in (root / "drawings").rglob("*.json")), "shapes": sum(1 for _ in (root / "shapes").rglob("*.json"))}


def clone_state() -> dict:
    """The archive of the whole-archive checkout (`archive_state(CLONE)`). Without it (no `STC_TEST_ARCHIVE_REPO`, a fresh
    clone of the hub) there is nothing to guard: an empty status and no files."""
    if CLONE is None or not CLONE.is_dir():
        return {"status": "", "sizes": {}, "drawings": 0, "shapes": 0}
    return archive_state(CLONE)


def assert_clone_unchanged(before: dict) -> None:
    now = clone_state()
    assert now["status"] == before["status"] == "", f"the clone's archive/ has changes: {now['status'][:2000]}"
    assert now == before, "the clone's archive/ changed during the tests (table sizes or file counts differ)"


def env_for(home) -> dict:
    """The environment of a subprocess that reads the copy as STC_HOME."""
    return dict(os.environ, STC_HOME=str(home), PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1")


# ------------------------------------------------------------------------------------- items of designs to add ---

ZONES_FIXTURES = Path(__file__).with_name("zones_fixtures")
MASTER = config.library_root() / "floorplan-designer"


def master_files() -> dict:
    """The four master files and the master zone list as a job freezes them: {name: text}."""
    out = {f"{f}.md": (MASTER / "design" / f"{f}.md").read_text(encoding="utf-8") for f in ("criteria", "goals", "strategies", "measures")}
    out["zones.md"] = (MASTER / "zones.md").read_text(encoding="utf-8")
    return out


def studio_item(design: str, brief: dict, plan: dict, project, *, job="J1", time="2026-10-18T12:00:00", approval=None,
                source=None, check=None) -> dict:
    """One design to add, in the form WP-B gives (ARCHIVE.md section 5.3), with the master files."""
    import json as _json
    sub, apt, letter = "S1", design.split("/")[1], design.split("/")[2]
    return {"design": design, "brief": brief, "plan": dict(plan, shape_id=brief.get("id"), variant=letter), "files": master_files(),
            "reports": {"design": {"outcome": "plan", "variant": letter}, "review": {"verdict": "accept", "summary": "fine"},
                        "check": check or {"valid": True, "target": True, "rules": {}, "furniture": {"score": 100.0, "every_room_complete": True}},
                        "measures": {"measures": {"net-floor-area": {"area_m2": 1.0}}}},
            "prompt": {"prompt.md": f"design {apt}", "MESSAGE.md": "# Message\n\nTest."},
            "who": {"model": "claude-opus-test", "model_from": "stream", "tool": "Claude Code (test)", "reasoning_effort": None,
                    "orchestration": f"studio-next job {job} (design)", "session_id": None},
            "run": {"attempt": 1, "check_number": 1, "wall_min": 1.0, "tokens": None, "stop_reason": "end_turn", "exit": 0, "cost_usd": None},
            "job": {"id": job, "kind": "design", "title": "test", "summary": "a test job", "state": "done"},
            "project": {"id": f"p-{Path(project).name}", "name": Path(project).name, "path": str(project)},
            "building": "B1", "subdivision": sub, "apartment": apt, "accepted": True, "approval": approval, "source": source,
            "existing_shown": [], "stamp": {"test": "stamp of the job"}, "time": time}


def zones_fixture(name: str) -> tuple[dict, dict]:
    """(brief, plan) of a studio job's apartment kept in tests/integration/zones_fixtures (J1 of the architect's first project)."""
    import json as _json
    return (_json.loads((ZONES_FIXTURES / f"{name}.brief.json").read_text(encoding="utf-8")),
            _json.loads((ZONES_FIXTURES / f"{name}.layout.json").read_text(encoding="utf-8")))


def archive_design(home, apt_type: str = "2r", types=("Living room", "Bedroom", "Bathroom"), sym: str | None = None,
                   need: str | None = None, skip=()) -> tuple[dict, dict, dict]:
    """(apartment brief of its shape, the interior as a plan on it (its drawn layout as placed), the drawn drawing record)
    of an archive interior chosen by a stable rule (H267: the known examples were frozen release slots, which went with
    the releases): the first, by placement id, of the refill interiors of drawing format 1 and type `apt_type` placed in
    the committed archive on a shape of the archive, whose rooms include every type of `types`, whose outline has the
    mirror symmetry `need` (or `sym`) when one is asked for, and whose drawn hash is not in `skip`; `sym` mirrors the plan."""
    from stc.archive import doors as D
    from stc.archive.refill_import import is_refill_occurrence
    from stc.evals.library import LazyArchive
    from stc.floorplan import brief as B
    from stc.core.drawing_keys import key_symmetries     # R3's copy of the paper's archive_lib (proven equal)
    a = LazyArchive(home)
    refill = {o["hash"] for o in a.occurrences.values() if is_refill_occurrence(o)}
    root = Path(home) / "archive"
    for k in sorted(a.placements):
        p = a.placements[k]
        if p["drawn_hash"] not in refill or p["drawn_hash"] in skip or not (root / "shapes" / p["shape_id"][:2] / f"{p['shape_id']}.json").is_file():
            continue
        d = a.drawing(p["drawn_hash"])
        if d.get("format", 1) != 1 or d.get("apt_type") != apt_type or not set(types) <= set(d["layout"]["legend"].values()):
            continue
        if any(x is not None and x not in key_symmetries(d["outline_key"]) for x in (need, sym)):
            continue
        b = B.from_archive(p["shape_id"], home)
        lay = D.placed_layout(d, p["drawn_sym"] if sym is None else _compose(p["drawn_sym"], sym))
        plan = {"legend": lay["legend"], "grid": lay["grid"], "doors": [{"room": x["room"], "from": x["from"], "at": x["at"]} for x in lay["doors"]]}
        return b, plan, d
    raise LookupError(f"no refill interior of type {apt_type} with {types} placed in the archive")


def _compose(a: str, b: str) -> str:
    from stc.floorplan.reuse import compose
    return compose(a, b)
