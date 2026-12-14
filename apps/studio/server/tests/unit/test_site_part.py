"""The `site` part of the studio's server (H290, R29; apps/studio/server/src/stc_studio/site.py): the folding of addresses as
the page folds them, the search over an index built here in a temporary folder, the buildings around a point from a
LoD2 tile written here (one box), the cadastre's fallback where no tile is on disk, and the routes. Never reads the
real data of the Demonstrator; never writes outside `tmp_path`."""
from __future__ import annotations

import sqlite3
import struct
import zipfile

import pytest

from stc_studio import site as S


def test_fold_reads_umlauts_sharp_s_and_str_like_the_page():
    assert S.fold("Mendelstraße 10") == "mendelstrasse 10"
    assert S.fold("mendelstr. 10") == "mendelstrasse 10"
    assert S.fold("Würtzstr 3") == "wuertzstrasse 3"
    assert S.fold("Geschwister-Scholl-Straße") == "geschwister scholl strasse"


def _index(path):
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE addr (skey TEXT, num TEXT, label TEXT, street TEXT, number TEXT, e REAL, n REAL, uuid TEXT)")
    rows = [("mendelstrasse", n, f"Mendelstraße {n}", "Mendelstraße", n, S.E0 + 10, S.N0 - 20, f"u{n}") for n in ("1", "10", "10a", "2")]
    rows += [("unterdenlinden", "77", "Unter den Linden 77", "Unter den Linden", "77", S.E0 - 2700, S.N0 + 6300, "adlon")]
    con.executemany("INSERT INTO addr VALUES (?,?,?,?,?,?,?,?)", rows)
    con.commit()
    con.close()


def test_search_by_street_prefix_and_number_exact_first(tmp_path):
    db = tmp_path / "addresses.sqlite"
    _index(db)
    r = S.search("mendelstr 10", db=db)
    assert [a["a"] for a in r] == ["Mendelstraße 10", "Mendelstraße 10a"]
    assert r[0]["x"] == 10 and r[0]["z"] == 20
    assert [a["a"] for a in S.search("mendel", db=db)] == ["Mendelstraße 1", "Mendelstraße 2", "Mendelstraße 10", "Mendelstraße 10a"]
    assert S.search("unter den linden 77", db=db)[0]["u"] == "adlon"
    assert S.search("10", db=db) == [] and S.search("", db=db) == []
    with pytest.raises(FileNotFoundError):
        S.search("mendel", db=tmp_path / "none.sqlite")


def _box_gml(gid, e, n, z0, w, d, h):
    def ring(pts):
        return "<gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>" + " ".join(f"{x} {y} {z}" for x, y, z in pts + [pts[0]]) + "</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>"
    a, b, c, dd = (e, n), (e + w, n), (e + w, n + d), (e, n + d)
    faces = [[(*a, z0), (*dd, z0), (*c, z0), (*b, z0)], [(*a, z0 + h), (*b, z0 + h), (*c, z0 + h), (*dd, z0 + h)]]
    for p, q in ((a, b), (b, c), (c, dd), (dd, a)):
        faces.append([(*p, z0), (*q, z0), (*q, z0 + h), (*p, z0 + h)])
    return (f'<bldg:Building gml:id="{gid}">' + "".join(ring(f) for f in faces) + "</bldg:Building>")


def test_area_reads_a_tile_once_and_finds_the_building_at_the_point(tmp_path, monkeypatch):
    lod2 = tmp_path / "lod2"
    lod2.mkdir()
    e, n = S.E0 + 1000.0, S.N0 + 500.0      # a point in another tile than the origin's
    te, tn = int(e // 1000), int(n // 1000)
    xml = ('<?xml version="1.0"?><core:CityModel xmlns:core="http://www.opengis.net/citygml/1.0" xmlns:gml="http://www.opengis.net/gml" '
           'xmlns:bldg="http://www.opengis.net/citygml/building/1.0"><core:cityObjectMember>'
           + _box_gml("B1", e - 5, n - 5, 40.0, 10, 12, 18) + "</core:cityObjectMember><core:cityObjectMember>"
           + _box_gml("B2", e + 40, n, 41.0, 8, 8, 9) + "</core:cityObjectMember></core:CityModel>")
    with zipfile.ZipFile(lod2 / f"LoD2_{te}_{tn}.zip", "w") as z:
        z.writestr(f"LoD2_33_{te}_{tn}_1_BE.xml", xml)
    monkeypatch.setattr(S, "LOD2_DIR", lod2)
    monkeypatch.setattr(S, "cache_dir", lambda: tmp_path / "cache")
    x, zz = e - S.E0, -(n - S.N0)
    a = S.area(x, zz, 100)
    assert a["source"] == "lod2" and a["hit"] == "B1"
    assert sorted(b["id"] for b in a["buildings"]) == ["B1", "B2"]
    assert a["ground"] == 40.0
    b1 = next(b for b in a["buildings"] if b["id"] == "B1")
    ys = [p[1] for r in b1["p"] for p in r]
    assert min(ys) == 0.0 and max(ys) == 18.0              # y from the local ground
    xs = [p[0] for r in b1["p"] for p in r]
    assert min(xs) == pytest.approx(x - 5, abs=0.01)
    assert (tmp_path / "cache" / "tiles" / f"{te}_{tn}.json").exists()
    # read again from the cache (the zip gone)
    (lod2 / f"LoD2_{te}_{tn}.zip").unlink()
    assert S.area(x, zz, 100)["hit"] == "B1"


def _gpkg(path, e, n):
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE gebaeude (fid INTEGER PRIMARY KEY, uuid TEXT, aog INTEGER, geom BLOB)")
    con.execute("CREATE TABLE rtree_gebaeude_geom (id INTEGER, minx REAL, maxx REAL, miny REAL, maxy REAL)")
    ring = [(e - 4, n - 4), (e + 4, n - 4), (e + 4, n + 6), (e - 4, n + 6), (e - 4, n - 4)]
    wkb = struct.pack("<BII", 1, 3, 1) + struct.pack("<I", len(ring)) + b"".join(struct.pack("<dd", *p) for p in ring)
    blob = b"GP\x00\x01" + struct.pack("<i", 25833) + wkb
    con.execute("INSERT INTO gebaeude VALUES (1, 'F1', 4, ?)", (blob,))
    con.execute("INSERT INTO rtree_gebaeude_geom VALUES (1, ?, ?, ?, ?)", (e - 4, e + 4, n - 4, n + 6))
    con.commit()
    con.close()


def test_area_falls_back_to_the_cadastre_where_no_tile_covers_the_point(tmp_path, monkeypatch):
    e, n = S.E0 + 3000.0, S.N0 - 2000.0
    _gpkg(tmp_path / "g.gpkg", e, n)
    monkeypatch.setattr(S, "LOD2_DIR", tmp_path / "no-tiles")
    monkeypatch.setattr(S, "GPKG", tmp_path / "g.gpkg")
    monkeypatch.setattr(S, "cache_dir", lambda: tmp_path / "cache")
    a = S.area(e - S.E0, -(n - S.N0), 100)
    assert a["source"] == "cadastre" and a["hit"] == "F1"
    ys = [p[1] for r in a["buildings"][0]["p"] for p in r]
    assert max(ys) == 4 * S.STOREY_M and min(ys) == 0.0     # raised by its four storeys


def test_routes_answer_and_ask_for_a_point(monkeypatch, tmp_path):
    monkeypatch.setattr(S, "index_path", lambda: tmp_path / "missing.sqlite")
    st, body = S.ROUTES[("GET", S.PREFIX + "site_search")]({"q": "mendel"}, None)
    assert st == 200 and body["addresses"] == [] and "missing" in body["error"]
    st, body = S.ROUTES[("GET", S.PREFIX + "site_area")]({"x": "abc"}, None)
    assert st == 400
