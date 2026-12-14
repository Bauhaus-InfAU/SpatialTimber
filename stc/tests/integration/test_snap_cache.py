"""AR24 (moved doors) and AR25 (the rebuildable cache) over the clone's archive and cache, read-only.

- every moved version recomputes to its `dz1s` hash, has the cell map of its original and a `doors_snapped` line, and
  their number and moved doors are the archive's (`archive_copy.ARCHIVE_SIZES`);
- the committed lines of the archive's tables are unchanged (between two commits the archive only grows); the frozen
  releases are no longer in it (removed on 2026-11-26, IN71);
- the moved doors of measured moved versions pass the DOOR version 2 measures;
- the completion of a moved version reads a 2-cell door as one door (a door on a wall of exactly 2 sides is not replaced
  by an inferred one, as `stc.archive.doors.complete` alone would do);
- under `base-2026-10-13` no original with a moved version is a library interior, and moved versions are (on the two
  derived fixture briefs, H267; the frozen briefs on which this was checked went with the releases);
- every library member under the presets is in the committed archive, and the cache holds only query-made placements.
"""
from __future__ import annotations

import json
import subprocess

import pytest

import archive_copy as AC
from stc import config
from stc.archive import cache as CA
from stc.archive import doors as D
from stc.archive import snap as SN
from stc.evals import library as LIB
from stc.evals.measures import geom as GM
from stc.evals.status import Archive

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module")
def arc():
    a = Archive(ROOT)
    if not any(l.get("relation") == SN.LINEAGE_RELATION for l in a.lineage):
        pytest.skip("the clone's archive has no moved versions (AR24) yet")
    return a


@pytest.fixture(scope="module")
def moved(arc):
    out = {}
    for p in arc.drawing_files():
        d = json.loads(p.read_bytes().decode("utf-8"))
        if SN.is_snapped(d):
            out[d["hash"]] = d
    return out


COMMITTED = ("tables/placements.jsonl", "tables/lineage.jsonl", "tables/occurrences/undated.jsonl")


def committed_not_prefix(repo) -> list[str]:
    """The tables of `repo`'s `archive/` whose committed bytes (HEAD) are not a prefix of the working tree's."""
    bad = []
    for rel in COMMITTED:
        p = repo / "archive" / rel
        if not p.exists():
            continue
        head = subprocess.run(["git", "-C", str(repo), "-c", "core.autocrlf=false", "show", f"HEAD:archive/{rel}"], capture_output=True)
        if head.returncode == 0 and not p.read_bytes().startswith(head.stdout):
            bad.append(rel)
    return bad


def test_moved_versions_are_content_addressed_and_linked(arc, moved):
    lines = {(l["child"]["hash"], l["parent"]["hash"]) for l in arc.lineage if l.get("relation") == SN.LINEAGE_RELATION}
    # H264: the floor `> 1000` (1,289 moved versions before the removal of 2026-11-26) is the archive's own count now:
    # every moved drawing file has its line, and their number and moved doors are the table's (175 and 600 after it)
    assert len(lines) == len(moved) == AC.ARCHIVE_SIZES["moved drawings"] > 0
    assert sum(d["snapping"]["moved"] for d in moved.values()) == AC.ARCHIVE_SIZES["doors moved"]
    for h, d in moved.items():
        assert SN.recompute_snapped_hash(d) == h
        o = arc.drawing(d["doors_snapped_from"])
        assert (h, o["hash"]) in lines
        assert d["layout"]["grid"] == o["layout"]["grid"] and d["layout"]["legend"] == o["layout"]["legend"]
        assert d["layout_hash"] == o["layout_hash"] and d["symmetries"] == o["symmetries"]
        es = [e for e in d["layout"]["doors"] if e.get("snapping")]
        assert es and len(es) == 2 * d["snapping"]["moved"]
        assert all(e["snapped_from"]["drawing"] == o["hash"] and e["origin"] == "designed" for e in es)
        assert arc.has_drawing(o["hash"]) and o.get("hash_version") is None


def test_releases_and_committed_lines_unchanged(arc, tmp_path):
    """The releases are gone (removed on 2026-11-26, 2bfacf0f, IN71; R5: the archive reader reads no releases any more,
    so only the folder is checked), and the committed lines of the archive's tables are a prefix of the working tree's
    (between two commits the archive only grows). H264: the part about the frozen releases has no object any more.
    Rebuild R5, slice 4: the committed lines were read from the old clone's HEAD; now from the home's own repository when
    the home is a git checkout, else the check runs on the neutral archive slice committed into a temporary repository,
    grown by one line (it must pass) and with a line rewritten (it must fail)."""
    assert not sorted((arc.root / "releases").glob("*.json"))
    home = arc.root.parent
    if (home / ".git").exists():
        assert committed_not_prefix(home) == []
        return
    repo = AC.slice_copy(tmp_path / "home")
    AC.init_git(repo)
    pl = repo / "archive" / "tables" / "placements.jsonl"
    lines = pl.read_bytes().splitlines(keepends=True)
    assert len(lines) > 1
    pl.write_bytes(b"".join(lines) + lines[-1])                 # grown: a line appended
    assert committed_not_prefix(repo) == []
    pl.write_bytes(b"".join(lines[1:]) + lines[0])              # rewritten: the first line moved
    assert committed_not_prefix(repo) == ["tables/placements.jsonl"]


def test_moved_doors_pass_door_version_2(arc, moved):
    n = 0
    geom = arc.measures("geom")
    for k, p in sorted(arc.placements.items()):
        if p["drawn_hash"] not in moved or k not in geom:
            continue
        g = geom[k]
        if not g["parse"]["ok"]:
            continue
        for d in g["doors"]:
            if d["kind"] == "interior" and d["origin"] == "designed" and d["form"] == "sides":
                assert d["n_sides"] == 2 and d["sides_on_grid"] and d["sides_consecutive_collinear"] and d["sides_on_shared_wall"], (k, d)
                assert d["usable"]
                n += 1
        if n > 3000:
            break
    assert n > 1000


def test_completion_reads_a_two_cell_door_as_one_door(arc, moved):
    """On a wall of exactly 2 sides each entry of a 2-cell door is 0.5 grids from a wall end: E12 alone would replace the
    door by an inferred one; complete_snapped keeps it."""
    shown = 0
    for k, p in sorted(arc.placements.items()):
        if p["drawn_hash"] not in moved or shown >= 3:
            continue
        d = moved[p["drawn_hash"]]
        lay = D.drawn_form(d["layout"])
        owner = SN._owner(lay["grid"], d["H"])
        shared = SN.shared_sides(owner)
        short = False
        for e in lay["doors"]:
            if e.get("snapping"):
                ss = shared[tuple(sorted((e["room"], e["from"])))]
                o, line, pos = GM._side_line_of_mid(e["at"])
                a, b = SN._run_of(ss, o, line, pos)
                short = short or (b - a == 2)
        if not short:
            continue
        sh = arc.shape(p["shape_id"])
        plain = D.complete(d, sh, p["drawn_sym"])
        mine = SN.complete_snapped(d, sh, p["drawn_sym"])
        if not plain["replaced_rooms"]:
            continue
        assert not mine["replaced_rooms"]
        shown += 1
    assert shown >= 1


@pytest.fixture(scope="module")
def lib():
    return LIB.Library(home=ROOT)


@pytest.fixture(scope="module")
def derived(tmp_path_factory):
    """A copy of the archive with the two derived fixture briefs counted on it (their libraries measured into its
    cache): the footing of the library checks since the frozen briefs went with the releases (H267)."""
    import archive_copy as AC
    home = AC.make_copy(tmp_path_factory.mktemp("snap_derived") / "home")
    AC.derive_fixture_briefs(home)
    return LIB.Library(home=home)


@pytest.mark.parametrize("brief", ["h-b7d6cb349608", "h-2ae0d03d9284"])
def test_moved_versions_by_rule_set(derived, brief):
    """Under DOOR version 2 (`base-2026-10-13`) the library takes a drawing's moved version, never the original that has
    one (AR24, AR27). H267: until the removal of 2026-11-26 (2bfacf0f, IN71) checked on the two frozen briefs of the
    releases; there it also proved that under their release rule sets the originals were taken and that a shape without
    an interior offered the release's gate-exception pick (2 and 12 of them as their moved versions). Those parts were
    about the releases only and went with them; the AR24 part holds for every brief and is checked on the two derived
    fixture briefs, each ranking at least one moved version, so the check is not vacuous."""
    lib = derived
    base = LIB.library(brief, None, "base-2026-10-13", lib=lib, measure=False)
    assert base["snaps"]["policy"] == "moved"
    ranked = [lib.a.placements[pl]["drawn_hash"] for v in base["shapes"].values() if v["status"] == "interiors" for pl in v["interiors"]]
    # ranked interiors: never an original that has a moved version, and at least one moved version among them
    assert not [h for h in ranked if h in lib.snapped_children]
    assert any(h in lib.original_of for h in ranked), (brief, len(ranked))


def test_members_committed_and_cache_query_made(lib, derived):
    """AR25: the cache holds only query-made placements, on the clone and on a copy whose derived briefs were measured;
    a derived brief's library under `base-2026-10-13` (moved and original doors) offers committed placements or
    query-made ones of the cache, nothing else. H275: until the removal of 2026-11-26 (2bfacf0f, IN71) the second part
    was checked for the two frozen briefs under the presets (their release rule sets and base-2026-10-13; R5 dropped them):
    their library members had to be committed. Those briefs and their release rule sets went with the releases; the
    library refuses them now whatever the cache holds (`test_h257_remove_small.py`), so that part has no object."""
    committed = Archive(ROOT, cache=False)
    cache_pl = set(lib.a.placements) - set(committed.placements)
    assert all(CA.query_made(lib.a.placements[k]) for k in cache_pl)
    home = derived.a.root.parent
    dc = Archive(home, cache=False)
    d_cache = set(derived.a.placements) - set(dc.placements)
    assert d_cache and all(CA.query_made(derived.a.placements[k]) for k in d_cache)
    for brief in ("h-b7d6cb349608", "h-2ae0d03d9284"):
        for snaps in ("original", "moved"):
            r = LIB.library(brief, None, "base-2026-10-13", lib=derived, measure=False, snaps=snaps)
            ids = {pl for v in r["shapes"].values() for pl in v["interiors"]}
            assert ids and ids <= set(dc.placements) | d_cache, (brief, snaps, len(ids - set(dc.placements) - d_cache))
