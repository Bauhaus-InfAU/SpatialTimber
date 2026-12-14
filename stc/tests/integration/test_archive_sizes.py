"""The archive's expected sizes (H257): `archive_copy.ARCHIVE_SIZES`, the one table the tests read when they count the
archive for its own sake, against a second count made straight from the files and lines (`count_sizes`). After an
import or a removal this test names the keys to set; the counts that are the point of a test (the parity of the rule
sets, the lift counts of H112, the search pinned on release interiors) read the archive at `BEFORE_REMOVAL` and are not in
the table.

Rebuild R5, slice 4: the archive counted is the home's (`STC_HOME`, the archive the standard tests read, e.g.
`test_snap_cache.py` against the same table), no longer the old clone's working tree."""
import archive_copy as AC
from stc import config

NOT_COUNTED_TWICE = {"lifted drawings", "doors not moved", "judged interiors"}     # counted by the tests' own readers only


def test_the_table_equals_the_archive():
    got = AC.count_sizes(config.resolve_home().path)
    want = {k: v for k, v in AC.ARCHIVE_SIZES.items() if k not in NOT_COUNTED_TWICE}
    assert set(got) == set(want)
    diff = {k: {"table": want[k], "archive": got[k]} for k in want if got[k] != want[k]}
    assert not diff, f"set these in archive_copy.ARCHIVE_SIZES: {diff}"
