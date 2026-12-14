"""Shared fixture of the integration tests: `runs`, the whole paper import (steps 1 to 6 and the measures of part 1b)
run twice into a fresh home, each run in a subprocess with an audit hook on writes under the paper's `sources/`.

Rebuild R5, slice 4: the import has had no importer since R1 (`stc.archive.importer.run` stayed behind with the old
clone) and its input, the paper's `sources/caadria/`, is no place of the library any more. The fixture now skips with that
reason, so the deep tests built on it (`test_status_rules.py`, `test_measures_fq_import.py`, `test_doors.py`, all in
`tests/deep.txt`) say why they do not run instead of failing on a missing module. Their checks of today's archive are the
archive session's (R6).
"""
from __future__ import annotations

import pytest

NO_IMPORT = ("the full paper import is gone: no importer since rebuild R1 (stc.archive.importer.run) and no paper "
             "sources since R5 (slice 4); the archive's own checks move to the archive repository (R6)")


@pytest.fixture(scope="session")
def runs():
    pytest.skip(NO_IMPORT)
