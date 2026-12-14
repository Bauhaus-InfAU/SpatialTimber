"""The stored archive is healthy (IN64 stand-in, H248): the health check of `stc archive health` run read only on the
home's `archive/` (`STC_HOME`), in seconds, so the standard set keeps a guard on the stored data while
`test_archive_health.py` (two copies of the archive with their own git history, about 14 minutes) runs in the deep check.

Asserts the same as `test_archive_health.py::test_committed_archive_is_healthy` (no finding of severity `fix` or
`stop`, every check run) and that the check left the archive unchanged (every table file of the same size, the same
number of drawings and shapes; the git status of `archive/` too when the home is a git checkout). Rebuild R5, slice 4: the
guard reads the home it checks, no longer the old clone (the paper root went)."""
from __future__ import annotations

import json

import archive_copy as AC
from stc import config
from stc.archive import health as HL


def test_the_clones_archive_is_healthy_and_unchanged():
    home = config.resolve_home().path
    before = AC.archive_state(home)
    res = HL.check(home, recheck=False)
    assert AC.archive_state(home) == before, "the health check changed the home's archive"
    bad = [f for f in res["findings"] if f["severity"] in ("fix", "stop")]
    assert not bad, json.dumps(bad[:5], indent=1)
    assert {"table_keys", "measure_versions", "occurrence_records", "placements", "dangling", "working_tree"} <= set(res["checked"])
