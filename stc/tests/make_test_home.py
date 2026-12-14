"""Make the tests' own copy of the archive: `<hub>/local/test/stc_home` (2026-12-13).

The tests of stc and of the studio read an stc home (archive/, briefs/, cache/). Since the switch-over the archive lives
in `<hub>/archive`, which the served studio on 8765 reads; the tests never use it. Their home is this copy (the two
conftests set `STC_HOME` to it, or to `STC_TEST_HOME` when that is set).

    local/envs/stc/Scripts/python.exe stc/tests/make_test_home.py [--to PATH] [--replace]

Copies archive/ (its `facts.sqlite` through SQLite's backup, so a store being written is copied whole), briefs/ and
cache/ (rebuildable, copied so the tests need not build the indexes again). An existing copy is kept unless `--replace`
is given; the new copy is made beside it first and swapped in at the end.
"""
from __future__ import annotations

import argparse
import shutil
import sqlite3
import sys
from pathlib import Path

HUB = Path(__file__).resolve().parents[2]
SOURCE = HUB / "archive"
TARGET = HUB / "local" / "test" / "stc_home"
SKIP = shutil.ignore_patterns("*.sqlite-journal", "*.sqlite-wal", "*.sqlite-shm", ".lock", ".git")


def _copy_store(src: Path, dst: Path) -> None:
    a = sqlite3.connect(f"file:{src.as_posix()}?mode=ro", uri=True, timeout=60)
    b = sqlite3.connect(str(dst))
    try:
        a.backup(b)
    finally:
        b.close()
        a.close()


def make(source: Path, target: Path, replace: bool) -> Path:
    if target.exists() and not replace:
        print(f"{target} exists; kept (give --replace to make it again)")
        return target
    for need in ("archive", "briefs"):
        if not (source / need).is_dir():
            raise SystemExit(f"{source} holds no {need}/: not an stc home")
    tmp = target.with_name(target.name + ".new")
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir(parents=True)
    stores = [p for p in (source / "archive").rglob("*.sqlite")]
    shutil.copytree(source / "archive", tmp / "archive", ignore=shutil.ignore_patterns(
        "*.sqlite", "*.sqlite-journal", "*.sqlite-wal", "*.sqlite-shm", ".lock", ".git"))
    for s in stores:
        d = tmp / "archive" / s.relative_to(source / "archive")
        d.parent.mkdir(parents=True, exist_ok=True)
        _copy_store(s, d)
    shutil.copytree(source / "briefs", tmp / "briefs", ignore=SKIP)
    if (source / "cache").is_dir():
        shutil.copytree(source / "cache", tmp / "cache", ignore=SKIP)
    if target.exists():
        old = target.with_name(target.name + ".old")
        target.rename(old)
        tmp.rename(target)
        shutil.rmtree(old)
    else:
        tmp.rename(target)
    print(f"test home made: {target} (from {source})")
    return target


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--from", dest="source", default=str(SOURCE))
    ap.add_argument("--to", default=str(TARGET))
    ap.add_argument("--replace", action="store_true")
    a = ap.parse_args(argv)
    make(Path(a.source), Path(a.to), a.replace)
    return 0


if __name__ == "__main__":
    sys.exit(main())
