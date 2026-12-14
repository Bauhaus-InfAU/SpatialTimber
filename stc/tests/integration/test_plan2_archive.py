"""The plan's model M2 (`src/stc/plan2.py`, package P0, handover H115) over every drawing of the archive, read only.

- Every drawing (`dz1`, `dz1c`, `dz1s`) in its drawn form (`importer.drawings.drawn_form`) is read and written back byte
  for byte, lifted (`lift@1`) without an error, and its lifted plan is readable except for what older plans hold today:
  legacy point doors (not on a cell side) and the 7 malformed drawings. No door lies inside one room or on the outline,
  and no room line the lift makes is refused.
- The lift as H112 counted it (open_walls.md 1.4, `scratch/H112/proto_m2.json`): 1610 drawn drawings with an Open
  kitchen, 6318.75 m of open sides.
- `hashes` of a plan without lists is the stored `dz1` and `layout_hash` of every `dz1` drawing.
- `dz2` of every lifted drawing with an Open kitchen in an outline with mirror symmetries, a free wall added, is the
  same for every mirror image; its `layout_hash` is that of the same cells without the lists.

The archive since the refill import of 2026-11-25 (H244, T021): 643 interiors added, 515 of drawing format 2 (`dz2`) and
128 of format 1 (`dz1`), 5935 drawings in all (5292 before). The properties of every drawing cover them (H245); the lift
as H112 counted it is a measurement of the drawings before that import and is restricted to them (H245): the drawings no
occurrence of the refill import names (`refill_import.is_refill_occurrence` over `tables/occurrences/`; a refill drawing
has no other occurrence), with the whole archive's count beside it.
"""
from __future__ import annotations

import json
from collections import Counter

import pytest

import archive_copy as AC
from stc import config
from stc import plan2 as P
from stc.archive import refill_import as RI
from stc.archive.importer.drawings import drawn_form

ARCHIVE = config.resolve_home().path / "archive"
DRAWINGS = ARCHIVE / "drawings"


@pytest.fixture(scope="module")
def drawings():
    files = sorted(DRAWINGS.glob("*/*.json"))
    if not files:
        pytest.skip("the archive's drawings are not in this clone")
    return [json.loads(p.read_text(encoding="utf-8")) for p in files]


def _refill_drawings(archive=None) -> set:
    """The drawings of the refill import (H244): named by an occurrence the import wrote, from the archive's own table."""
    out = set()
    for p in sorted(((archive or ARCHIVE) / "tables" / "occurrences").glob("*.jsonl")):
        for ln in p.read_bytes().splitlines():
            if ln.strip():
                o = json.loads(ln)
                if RI.is_refill_occurrence(o):
                    out.add(o["hash"])
    return out


def _kind(word: str) -> str:
    for k in ("is not on a cell side", "the grid is not the outline's size", "changed against the outline", "has the unknown type",
              "belong to no room", "unknown character"):
        if k in word:
            return k
    return word


def test_every_drawing_is_read_written_back_and_lifted(drawings):
    """Every drawing of the archive, the refill import's too (H245: 5292 before it; + 643, of them 515 `dz2` and 128
    `dz1`; lifted 3970 before it, + 618 of the imported drawings; none of them refused or malformed)."""
    S = AC.ARCHIVE_SIZES                  # 6063 drawings at e1a7b0de (+ 114 of round B and H256: `dz2` 73, `dz1` 41); the archive's sizes: archive_copy.ARCHIVE_SIZES, one table for every import and removal (H257)
    assert len(drawings) == S["drawings"]
    hv = Counter(d.get("hash_version", "dz1") for d in drawings)
    assert hv == {k: S[f"drawings {k}"] for k in ("dz1", "dz1c", "dz1s", "dz2") if S[f"drawings {k}"]}     # 2302, 1870, 1289, 602 at e1a7b0de
    kinds, with_ok, refused, lifted_sides = Counter(), 0, set(), 0
    for d in drawings:
        lay = drawn_form(d["layout"])
        assert json.dumps(P.write(P.read(lay))) == json.dumps(lay), d["hash"]
        L = P.lift(lay)
        if L is not lay:
            with_ok += 1
            lifted_sides += len(L.get("open") or [])
            assert "Open kitchen" not in L["legend"].values() and not L.get("walls")
        m = P.read(L)
        P.rooms(m), P.door_pieces(m), P.openings(m), P.segments(m), P.lines(m)
        words = P.malformed(P.outline_rows(d["outline_key"]), L)
        if words:
            refused.add(d["hash"])
        kinds.update(_kind(w) for w in words)
    assert with_ok == S["lifted drawings"]   # 4712 at e1a7b0de (+ 110 of the 114 drawings of 2026-11-26; 4 format-1 drawings have nothing to lift)
    assert set(kinds) <= {"is not on a cell side", "the grid is not the outline's size", "changed against the outline", "has the unknown type"}, kinds
    malformed = {d["hash"] for d in drawings if d.get("malformed")}
    assert len(malformed) == S["malformed drawings"] and malformed <= refused     # 7 at b542856c
    points = {d["hash"] for d in drawings if any(P.side_at(e.get("at")) is None for e in d["layout"].get("doors") or [])}
    assert refused == points | malformed
    print(f"\nplan2 over the archive: {len(drawings)} drawings read and written back, {with_ok} lifted ({lifted_sides} open sides, "
          f"{lifted_sides * P.G} m), {len(refused)} not readable as they stand ({len(points)} with point doors, {len(malformed)} malformed): {dict(kinds)}")


def _lift_counts(drawings) -> tuple:
    n, sides, hosts = 0, 0, Counter()
    for d in drawings:
        if d.get("hash_version", "dz1") != "dz1" or d.get("malformed"):
            continue
        lay = drawn_form(d["layout"])
        L = P.lift(lay)
        if L is lay:
            continue
        n += 1
        sides += len(L.get("open") or [])
        oks = [c for c, t in lay["legend"].items() if t == "Open kitchen"]
        for k in oks:
            hosts[len({x for e in L.get("open") or [] for x in e["rooms"] if k in e["rooms"] and x != k})] += 1
    return n, sides, hosts


@pytest.fixture(scope="module")
def drawings_before(tmp_path_factory):
    """H257: the archive as it was before the clean-archive removal (IN68, IN71): a copy of `archive/` at archive_copy.BEFORE_REMOVAL (b542856c), so the pinned counts keep their object after the removal: its drawings and occurrences."""
    home = AC.make_copy_at(AC.BEFORE_REMOVAL, tmp_path_factory.mktemp("lift_h112") / "home",
                           parts=("archive/drawings", "archive/tables/occurrences"))
    files = sorted((home / "archive" / "drawings").glob("*/*.json"))
    return home, [json.loads(p.read_text(encoding="utf-8")) for p in files]


def test_the_lift_counts_of_h112(drawings_before):
    """open_walls.md 1.4: the drawn drawings (`dz1`, not malformed) with an Open kitchen and their open length, as H112
    counted them on the drawings before the refill import (H245: restricted to the drawings no refill occurrence names);
    the whole archive's counts beside them (+ 112 drawings of the 128 imported `dz1`, + 443.125 m)."""
    home, drawings = drawings_before
    refill = _refill_drawings(home / "archive")
    assert len(refill) == 771 and len(drawings) == 6063     # at BEFORE_REMOVAL (e1a7b0de): 643 and 5935 after cf7d103d, + 14 of H253, + 114 of round B and H256
    before = [d for d in drawings if d["hash"] not in refill]
    assert len(before) == 5292
    n, sides, hosts = _lift_counts(before)
    assert n == 1610
    assert sides * P.G == 6318.75
    assert hosts == {1: 1603, 0: 7}
    n, sides, hosts = _lift_counts(drawings)
    assert n == 1761                                    # 1722, 6761.875 m and 1715 after cf7d103d; + 39 drawings and 157.5 m on 2026-11-26 (the format-1 drawings of round B and of the cures of H256 with an Open kitchen)
    assert sides * P.G == 6919.375
    assert hosts == {1: 1754, 0: 7}


def test_a_plan_without_lists_keeps_its_dz1(drawings):
    """Every `dz1` drawing, the refill import's 128 too (H245: 2133 before it)."""
    n = 0
    for d in drawings:
        if d.get("hash_version", "dz1") != "dz1":
            continue
        h = P.hashes(drawn_form(d["layout"]), d["outline_key"], bool(d["doors_known"]))
        assert (h["hash"], h["layout_hash"], h["hash_version"]) == (d["hash"], d["layout_hash"], "dz1"), d["hash"]
        n += 1
    assert n == AC.ARCHIVE_SIZES["drawings dz1"]       # 2302 at e1a7b0de (2261 after cf7d103d, + 41 on 2026-11-26); the archive's sizes: archive_copy.ARCHIVE_SIZES (H257)


def test_dz2_is_the_same_for_every_mirror_image(drawings):
    """The `dz2` hash of a lifted drawing with a free wall is the same for every mirror image of its outline, over every
    drawn `dz1` drawing (not malformed, doors known) with an Open kitchen in an outline with a mirror symmetry. Not
    vacuous (H264: the removal of 2026-11-26 left 156 such drawings, and the floor `n >= 200` failed): every drawing the
    rule selects is checked (a drawing is skipped only when the lift opens nothing, and then it has no Open kitchen),
    every checked one has an Open kitchen, and their number is the archive's, `archive_copy.ARCHIVE_SIZES`, which
    `count_sizes` counts a second way from the drawing files; an archive with next to no such drawings fails here
    against the table, and so does a lift that stops opening Open kitchens."""
    from stc.core import drawing_keys as A     # archive_lib's key code, byte copy since rebuild R3 (was stc._vendor until R5)
    n, selected = 0, 0          # checked; checked with an Open kitchen
    for d in drawings:
        if d.get("hash_version", "dz1") != "dz1" or d.get("malformed") or not d.get("doors_known"):
            continue
        key = d["outline_key"]
        syms = A.key_symmetries(key)
        if len(syms) < 2:
            continue
        L = P.lift(drawn_form(d["layout"]))
        if not L.get("open"):
            assert "Open kitchen" not in d["layout"]["legend"].values(), d["hash"]   # only a drawing with nothing to lift is skipped
            continue
        selected += "Open kitchen" in d["layout"]["legend"].values()
        m = P.read(L)
        k = next(c for c, t in L["legend"].items() if t == "Kitchen")
        free = next(((x, y) for (x, y) in m.cells() if m.at((x, y)) == k and m.at((x + 1, y)) == k), None)
        if free is not None:
            L = dict(L, walls=[{"room": k, "at": [free[0] + 1, free[1] + 0.5]}])
        W, H, _ = A.key_raster(key)
        h0 = P.hashes(L, key)
        cells_only = P.hashes({k_: L[k_] for k_ in ("grid", "legend", "doors")}, key)
        assert h0["hash_version"] == "dz2" and h0["layout_hash"] == cells_only["layout_hash"] and h0["hash"] != cells_only["hash"]
        for s in syms:
            if s != "id":
                assert P.hashes(P.mirror(L, s, W, H), key)["hash"] == h0["hash"], (d["hash"], s)
        n += 1
    assert n == selected == AC.ARCHIVE_SIZES["dz1 open kitchens in symmetric outlines"] > 0
    print(f"\ndz2 mirror invariant on {n} lifted drawings in symmetric outlines")
