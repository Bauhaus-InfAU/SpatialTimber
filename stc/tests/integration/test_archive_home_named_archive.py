"""A home folder named `archive` (the hub's archive repository, H13) keeps its archive in `<home>/archive` (R6 dry run).

The older rule of `archive.add.archive_root` and `archive.remove.archive_root` took a home named `archive` for the archive
folder itself and read and wrote the wrong folder. The tests copy the neutral archive slice into a home named `archive`
(`archive_copy.slice_copy`) and check that both helpers name `<home>/archive` and that the health check reads the slice's
placements there.
"""
from __future__ import annotations

from pathlib import Path

import archive_copy as AC
from stc.archive import add as ADD
from stc.archive import health as H
from stc.archive import remove as REM


def test_archive_root_of_a_home_named_archive(tmp_path):
    home = AC.slice_copy(tmp_path / "archive")
    assert ADD.archive_root(home) == home / "archive"
    assert REM.archive_root(home) == home / "archive"
    assert ADD.archive_root(str(home)) == Path(home) / "archive"


def test_health_reads_a_home_named_archive(tmp_path):
    named = AC.slice_copy(tmp_path / "archive")
    other = AC.slice_copy(tmp_path / "home")
    got = H.check(named, recheck=False)["counts"]
    assert got["placements"] > 0
    assert got == H.check(other, recheck=False)["counts"]
