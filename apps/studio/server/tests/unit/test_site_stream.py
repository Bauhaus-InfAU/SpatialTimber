"""The streamed city of the 3D view (H354; IN119, IN123; apps/studio/server/src/stc_studio/site_stream.py): a tile written here
(two boxes and a gabled house, in CityGML with themed faces) is built into its cells, read back from the bytes, served
in a batch, built in the background when it is asked for first, and answers `site_area` as the zips did; the ground's
boxes are answered from the cache only. Never reads the real city model; never writes outside `tmp_path`."""
from __future__ import annotations

import math
import struct
import time
import zipfile

import pytest

from stc_studio import site as S
from stc_studio import site_stream as T

NS = ('xmlns:core="http://www.opengis.net/citygml/1.0" xmlns:gml="http://www.opengis.net/gml" '
      'xmlns:bldg="http://www.opengis.net/citygml/building/1.0"')


def _poly(pts):
    return ("<gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>" + " ".join(f"{x} {y} {z}" for x, y, z in pts + [pts[0]])
            + "</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>")


def _surface(kind, pts):
    return (f"<bldg:boundedBy><bldg:{kind}><bldg:lod2MultiSurface><gml:MultiSurface><gml:surfaceMember>{_poly(pts)}"
            f"</gml:surfaceMember></gml:MultiSurface></bldg:lod2MultiSurface></bldg:{kind}></bldg:boundedBy>")


def _box(gid, e, n, z0, w, d, h, closure=False):
    a, b, c, dd = (e, n), (e + w, n), (e + w, n + d), (e, n + d)
    out = [_surface("GroundSurface", [(*a, z0), (*dd, z0), (*c, z0), (*b, z0)]),
           _surface("RoofSurface", [(*a, z0 + h), (*b, z0 + h), (*c, z0 + h), (*dd, z0 + h)])]
    for p, q in ((a, b), (b, c), (c, dd), (dd, a)):
        out.append(_surface("ClosureSurface" if closure and p == a else "WallSurface", [(*p, z0), (*q, z0), (*q, z0 + h), (*p, z0 + h)]))
    return f'<bldg:Building gml:id="{gid}">' + "".join(out) + "</bldg:Building>"


def _gable(gid, e, n, z0, w, d, h, ridge):
    """A house 'w' east by 'd' north, eaves at h, ridge at `ridge` along the east-west middle."""
    a, b, c, dd = (e, n, z0), (e + w, n, z0), (e + w, n + d, z0), (e, n + d, z0)
    A, B, C, D = (e, n, z0 + h), (e + w, n, z0 + h), (e + w, n + d, z0 + h), (e, n + d, z0 + h)
    R1, R2 = (e, n + d / 2, z0 + ridge), (e + w, n + d / 2, z0 + ridge)
    out = [_surface("GroundSurface", [a, dd, c, b]),
           _surface("RoofSurface", [A, B, R2, R1]), _surface("RoofSurface", [R1, R2, C, D]),
           _surface("WallSurface", [a, b, B, A]), _surface("WallSurface", [c, dd, D, C]),
           _surface("WallSurface", [b, c, C, R2, B]), _surface("WallSurface", [dd, a, A, R1, D])]
    return f'<bldg:Building gml:id="{gid}">' + "".join(out) + "</bldg:Building>"


@pytest.fixture
def city(tmp_path, monkeypatch):
    """A tile two cells east of a tile corner: box B1 in cell 0, house H1 in cell 5, box B2 (one closure face) in cell 15."""
    lod2 = tmp_path / "lod2"
    lod2.mkdir()
    te, tn = 393, 5826
    e0, n0 = te * 1000.0, tn * 1000.0
    members = [_box("B1", e0 + 100, n0 + 100, 40.0, 10, 12, 18), _gable("H1", e0 + 300, n0 + 300, 42.0, 10, 8, 6, 10),
               _box("B2", e0 + 900, n0 + 900, 39.0, 8, 8, 9, closure=True)]
    xml = (f'<?xml version="1.0"?><core:CityModel {NS}>' + "".join(f"<core:cityObjectMember>{m}</core:cityObjectMember>" for m in members)
           + "</core:CityModel>")
    with zipfile.ZipFile(lod2 / f"LoD2_{te}_{tn}.zip", "w") as z:
        z.writestr(f"LoD2_33_{te}_{tn}_1_BE.xml", xml)
    monkeypatch.setattr(S, "LOD2_DIR", lod2)
    monkeypatch.setattr(S, "cache_dir", lambda: tmp_path / "cache")
    return {"te": te, "tn": tn, "e0": e0, "n0": n0}


def _cell(data, level, c):
    off, ln = struct.unpack_from("<II", data, 20 + 8 * (level * 16 + c))
    return T.cell_parse(data[off:off + ln]) if ln else None


def test_a_tile_becomes_cells_of_two_levels_with_buildings_on_their_own_foot(city):
    data, st = T.build_tile(city["te"], city["tn"])
    assert data[:4] == b"BZT1" and st["buildings"] == 3
    assert [c for c in range(16) if _cell(data, 0, c)] == [0, 5, 15]   # each building in the cell of its centre
    b1 = _cell(data, 0, 0)
    assert b1["ids"] == ["B1"] and b1["level"] == 0
    # 4 walls and a roof, 2 triangles each (the ground face is not drawn)
    assert len(b1["triangles"]) == 10 and list(b1["ranges"][0][:2]) == [0, 10]
    p = b1["positions"]
    assert p[:, 1].min() == pytest.approx(0.0, abs=0.01) and p[:, 1].max() == pytest.approx(18.0, abs=0.01)   # y from its foot
    assert p[:, 0].min() == pytest.approx(city["e0"] + 100 - S.E0, abs=0.01)
    assert p[:, 2].max() == pytest.approx(-(city["n0"] + 100 - S.N0), abs=0.01)                               # z = -(N - N0)
    cx, cz, top, z0 = b1["centres"][0]
    assert top == pytest.approx(18.0, abs=0.01) and z0 == pytest.approx(40.0)
    assert (cx, cz) == pytest.approx((city["e0"] + 105 - S.E0, -(city["n0"] + 106 - S.N0)), abs=0.01)
    # eaves: the roof's outline and the foot's (where a wall meets the roof or the ground); inner: the 4 corners
    assert len(b1["eaves"]) == 8 and len(b1["inners"]) == 4
    # the closure face of B2 is neither drawn nor an edge's face: 3 walls and the roof
    assert len(_cell(data, 0, 15)["triangles"]) == 8


def test_the_gable_keeps_its_ridge_and_level_1_is_its_footprint_raised_to_the_mean_roof(city):
    data, _ = T.build_tile(city["te"], city["tn"])
    h0 = _cell(data, 0, 5)
    assert h0["positions"][:, 1].max() == pytest.approx(10.0, abs=0.01)
    ridge = [e for e in h0["inners"] if all(h0["positions"][k][1] == pytest.approx(10.0, abs=0.01) for k in e)]
    assert len(ridge) == 1                         # the ridge: two roof faces turned by more than 24 degrees
    h1 = _cell(data, 1, 5)
    assert h1["level"] == 1 and h1["ids"] == ["H1"]
    assert h1["positions"][:, 1].max() == pytest.approx(8.0, abs=0.02)   # the mean of the two slopes, 6 to 10 m
    assert len(h1["triangles"]) == 4 * 2 + 2 and len(h1["eaves"]) == 4 and len(h1["inners"]) == 0
    xs, zs = h1["positions"][:, 0], h1["positions"][:, 2]
    assert xs.max() - xs.min() == pytest.approx(10.0, abs=0.02) and zs.max() - zs.min() == pytest.approx(8.0, abs=0.02)


def test_positions_are_quantised_to_a_centimetre_or_finer_from_the_cell_centre():
    big = {"id": "X", "c": (0.0, 0.0), "z0": 0.0, "v": [(-300.0, 0.0, 10.0), (310.0, 368.0, -20.0), (0.0, 1.234, 0.0)],
           "t": [(0, 1, 2)], "e": [(0, 1)], "i": []}
    ch = T.cell_chunk(0, 0.0, 0.0, [big])
    d = T.cell_parse(ch)
    assert d["q"] >= 0.01 and d["q"] <= 0.0116                      # 368 m within int16
    assert abs(d["positions"] - [list(v) for v in big["v"]]).max() <= d["q"] / 2 + 1e-6
    assert T.cell_chunk(0, 0.0, 0.0, []) == b""
    wide = {"id": "W", "c": (0.0, 0.0), "z0": 0.0, "v": [(float(k % 100), 0.0, float(k // 100)) for k in range(70000)],
            "t": [(0, 1, 69999)], "e": [], "i": []}
    w = T.cell_parse(T.cell_chunk(0, 0.0, 0.0, [wide]))
    assert w["triangles"].dtype.itemsize == 4 and int(w["triangles"][0][2]) == 69999


def test_the_batch_serves_built_cells_builds_a_missing_tile_in_the_background_and_knows_no_tile(city):
    te, tn = city["te"], city["tn"]
    k_ok, k_empty, k_none = f"{te}_{tn}_0_0", f"{te}_{tn}_1_0", f"{te + 5}_{tn}_0_0"
    raw = T.cells([k_ok, k_empty, k_none])
    assert raw[:4] == b"BZB1" and struct.unpack_from("<I", raw, 4)[0] == 3
    assert [struct.unpack_from("<II", raw, 8 + 8 * k)[0] for k in range(3)] == [1, 1, 2]   # not built yet: being built
    for _ in range(200):
        if T.tile_path(te, tn).exists():
            break
        time.sleep(0.05)
    assert T.tile_path(te, tn).exists()
    raw = T.cells([k_ok, k_empty, k_none])
    heads = [struct.unpack_from("<II", raw, 8 + 8 * k) for k in range(3)]
    assert [h[0] for h in heads] == [0, 0, 2] and heads[1][1] == 0 and heads[0][1] > 0
    chunk = raw[8 + 24: 8 + 24 + heads[0][1]]
    assert T.cell_parse(chunk)["ids"] == ["B1"]
    st, body = T.ROUTES[("GET", T.PREFIX + "site_cells")]({"k": k_ok}, None)[:2]
    assert st == 200 and body[:4] == b"BZB1"
    assert T.ROUTES[("GET", T.PREFIX + "site_cells")]({"k": ""}, None)[0] == 400
    with pytest.raises(ValueError):
        T.cells(["1_2_3"])
    with pytest.raises(ValueError):
        T.cells([f"{te}_{tn}_16_0"])
    ix = T.index()
    assert ix["tiles"] == [[te, tn, 1]] and ix["built"] == 1 and ix["cell"] == 250.0


def test_site_area_reads_the_built_tile_as_it_read_the_zip(city):
    te, tn = city["te"], city["tn"]
    e, n = city["e0"] + 105, city["n0"] + 106
    x, z = e - S.E0, -(n - S.N0)
    old = S.area(x, z, 100)                       # no tile built yet: the zip
    T.write_tile(te, tn)
    new = S.area(x, z, 100)                       # the built tile
    assert old["hit"] == new["hit"] == "B1" and new["source"] == "lod2"
    assert sorted(b["id"] for b in new["buildings"]) == sorted(b["id"] for b in old["buildings"]) == ["B1"]
    assert new["ground"] == old["ground"] == 40.0

    def box(a):
        pts = [p for r in a["buildings"][0]["p"] for p in r]
        return [round(f([p[k] for p in pts]), 2) for k in range(3) for f in (min, max)]
    assert box(new) == pytest.approx(box(old), abs=0.011)   # the same box to a centimetre (y from the ground, 0 to 18 m)
    far = S.area(city["e0"] + 304 - S.E0, -(city["n0"] + 304 - S.N0), 60)
    assert far["hit"] == "H1" and far["ground"] == 42.0


def test_the_ground_box_comes_from_the_cache_only(tmp_path, monkeypatch):
    from stc_studio import ground as G
    monkeypatch.setattr(G, "ground_dir", lambda: tmp_path / "ground")
    asked = []
    monkeypatch.setattr(T, "_gpool", type("P", (), {"submit": lambda self, *a: asked.append(a) or _Done()})())
    T._gpending.clear()
    a = T.ground_cached(500.0, -500.0, 505)
    assert a["pending"] is True and len(asked) == 1
    cx, cz, rr, key = G.box_key(500.0, -500.0, 505)
    folder = tmp_path / "ground" / key
    folder.mkdir(parents=True)
    for g in G.ALL_GROUPS:
        if g in G.OSM_GROUPS:
            continue
        (folder / f"{g}.json").write_text('{"' + G.KEYS[g][0] + '": [[1, 2]]}', encoding="utf-8")
    b = T.ground_cached(500.0, -500.0, 505)
    assert "pending" not in b and b["r"] == 505 and b["missing"] == G.OSM_GROUPS
    assert all(b[G.KEYS[g][0]] == [[1, 2]] for g in G.ALL_GROUPS if g not in G.OSM_GROUPS)
    assert all(b[k] == [] for g in G.OSM_GROUPS for k in G.KEYS[g])
    assert T.ROUTES[("GET", T.PREFIX + "site_ground_cached")]({"x": "a"}, None)[0] == 400
    assert not math.isnan(b["x"])


class _Done:
    def done(self):
        return True


def test_stream_routes_skip_the_app_lock_and_the_index_is_kept(city):
    """H370: the three routes of the streamed city are called without the app's lock; the index is made once and again
    after a tile has been built here."""
    for name in ("site_stream_index", "site_cells", "site_ground_cached"):
        assert getattr(T.ROUTES[("GET", T.PREFIX + name)], "unlocked", False) is True
    te, tn = city["te"], city["tn"]
    first = T.index()
    assert first["tiles"] == [[te, tn, 0]]
    assert T.index() is first                                   # kept
    T.cells([f"{te}_{tn}_0_0"])                                 # asks the background builder for the tile
    for _ in range(200):
        if T.tile_path(te, tn).exists() and T._index["at"] is None:
            break
        time.sleep(0.05)
    assert T.index()["tiles"] == [[te, tn, 1]]                  # made again after the build


# ── 2026-12-15: the preview pack of the map data (a built tile cut to a box, read without its zip) ────────────────────

def test_a_tile_clipped_to_a_box_that_holds_it_all_is_the_same_bytes(city, tmp_path):
    te, tn = city["te"], city["tn"]
    T.write_tile(te, tn)
    src = T.tile_path(te, tn)
    st = T.clip_tile(src, tmp_path / "all.bin", (city["e0"], city["n0"], city["e0"] + 1000, city["n0"] + 1000))
    assert (tmp_path / "all.bin").read_bytes() == src.read_bytes()
    assert st == {"tile": f"{te}_{tn}", "buildings": 3, "bytes": src.stat().st_size}


def test_a_clip_keeps_the_buildings_whose_centre_is_in_the_box_on_both_levels_unchanged(city, tmp_path):
    te, tn = city["te"], city["tn"]
    T.write_tile(te, tn)
    full = T.tile_path(te, tn).read_bytes()
    out = tmp_path / "pack"
    out.mkdir()
    # B1 (centre 105, 106) and H1 (305, 304) in, B2 (904, 904) out
    st = T.clip_tile(T.tile_path(te, tn), out, (city["e0"], city["n0"], city["e0"] + 500, city["n0"] + 500))
    data = (out / f"{te}_{tn}.bin").read_bytes()
    assert st["buildings"] == 2 and st["bytes"] == len(data) < len(full)
    assert [c for c in range(16) if _cell(data, 0, c)] == [0, 5] and [c for c in range(16) if _cell(data, 1, c)] == [0, 5]
    for lv, c in ((0, 0), (0, 5), (1, 0), (1, 5)):
        a, b = _cell(full, lv, c), _cell(data, lv, c)
        assert b["ids"] == a["ids"] and b["q"] == a["q"]
        for k in ("positions", "triangles", "eaves", "inners", "centres", "ranges"):
            assert (b[k] == a[k]).all(), (lv, c, k)
    # a cell of two buildings, one cut away: the other's vertices and indices renumbered, its faces the same
    two = {"id": "A", "c": (0.0, 0.0), "z0": 1.0, "v": [(0, 0, 0), (5, 0, 0), (5, 3, 0), (9, 9, 9)], "t": [(0, 1, 2)], "e": [(0, 1)], "i": [(1, 2)]}
    other = {"id": "Z", "c": (500.0, 0.0), "z0": 2.0, "v": [(1, 1, 1), (2, 2, 2), (3, 1, 3)], "t": [(0, 1, 2), (2, 1, 0)], "e": [(1, 2)], "i": []}
    ch = T.cell_chunk(0, 0.0, 0.0, [two, other])
    kept, m = T._cell_keep(ch, lambda e, n: e - S.E0 > 100)
    assert m == 1
    d0, d1 = T.cell_parse(ch), T.cell_parse(kept)
    assert d1["ids"] == ["Z"] and d1["q"] == d0["q"] and len(d1["positions"]) == 3
    assert (d1["positions"][d1["triangles"]] == d0["positions"][d0["triangles"][1:]]).all()
    assert d1["eaves"].tolist() == [[1, 2]] and d1["ranges"].tolist() == [[0, 2, 0, 1, 0, 0]]
    assert T._cell_keep(ch, lambda e, n: False) == (b"", 0) and T._cell_keep(b"", lambda e, n: True) == (b"", 0)


def test_without_the_zips_the_built_tiles_are_the_city_and_site_area_reads_them(city, tmp_path, monkeypatch):
    te, tn = city["te"], city["tn"]
    T.write_tile(te, tn)
    pack = tmp_path / "pack" / "cache"
    T.clip_tile(T.tile_path(te, tn), pack / "stream" / f"v{T.VERSION}", (city["e0"], city["n0"], city["e0"] + 500, city["n0"] + 500))
    monkeypatch.setattr(S, "LOD2_DIR", tmp_path / "no_zips")          # no zip at all, as in the preview pack
    monkeypatch.setattr(S, "cache_dir", lambda: pack)
    assert T.tiles_on_disk() == [] and T.built_on_disk() == [(te, tn)]
    ix = T.index()
    assert ix["tiles"] == [[te, tn, 1]] and ix["built"] == 1
    raw = T.cells([f"{te}_{tn}_0_0", f"{te}_{tn}_15_0", f"{te + 1}_{tn}_0_0"])
    assert [struct.unpack_from("<II", raw, 8 + 8 * k)[0] for k in range(3)] == [0, 0, 2]   # B2's cell is empty, no tile east
    a = S.area(city["e0"] + 105 - S.E0, -(city["n0"] + 106 - S.N0), 100)
    assert a["source"] == "lod2" and a["hit"] == "B1" and a["ground"] == 40.0
    assert S.area(city["e0"] + 304 - S.E0, -(city["n0"] + 304 - S.N0), 60)["hit"] == "H1"
