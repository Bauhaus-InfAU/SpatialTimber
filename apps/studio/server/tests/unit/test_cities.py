"""Several cities side by side in one server (apps/studio/server/src/stc_studio/cities.py; `city=` of the site's routes): the
record of each city, the UTM conversion in both zones, and two small cities written here, a Berlin and a Munich, whose
tiles, boxes and streets carry the same numbers and names on purpose: an answer of one never holds anything of the other,
also not from a cache. Reads no real map data, asks no network, writes only into `tmp_path`."""
from __future__ import annotations

import importlib.util
import json
import math
import sqlite3
import struct
import subprocess
import sys
import time
import zipfile
from pathlib import Path

import pytest

import stc.text as TX
from stc import config
from stc_studio import cities as C
from stc_studio import ground as G
from stc_studio import site as S
from stc_studio import site_stream as T

TOOLS = Path(__file__).resolve().parents[2] / "tools"
CENTRE = (48.13743, 11.57549)              # Munich, the city centre
TE, TN = 691, 5334                         # the tile both cities have here
NS = ('xmlns:core="http://www.opengis.net/citygml/1.0" xmlns:gml="http://www.opengis.net/gml" '
      'xmlns:bldg="http://www.opengis.net/citygml/building/1.0"')


def get(name: str, **query):
    st, body = S_ROUTES[name](query, None)[:2]
    return st, body


S_ROUTES = {path.rsplit("/", 1)[1]: fn for M in (S, G, T) for (_, path), fn in M.ROUTES.items()}


# ── the records and the coordinates ────────────────────────────────────────────────────────────────────────────────────

def test_the_record_of_each_city():
    b, m = C.BERLIN, C.MUNICH
    assert list(C.CITIES) == ["berlin", "munich"] and C.city(None) is b and C.city("") is b and C.city("munich") is m
    assert (b.zone, b.epsg, b.e0, b.n0) == (33, 25833, 392795.9518, 5825964.6534) == (33, 25833, S.E0, S.N0)
    assert (m.zone, m.epsg, m.e0, m.n0) == (32, 25832, 692000.0, 5331000.0)
    assert m.name == {"en": "Munich", "de": "München"} and b.name == {"en": "Berlin", "de": "Berlin"}
    assert all(TX.say("site.outside.area.city", {"city": c.name["en"]}, "de").count(c.name["de"]) == 1 for c in (b, m))
    with pytest.raises(ValueError, match="no such city: hamburg"):
        C.city("hamburg")


def test_the_folder_of_munich_is_its_variable_else_the_hubs(monkeypatch, tmp_path):
    monkeypatch.setenv("STC_MUNICH_DATA", str(tmp_path / "m"))
    assert config.munich_data() == (tmp_path / "m").resolve() == S.folder_of(C.MUNICH)
    monkeypatch.delenv("STC_MUNICH_DATA")
    monkeypatch.setattr(config, "hub_root", lambda: tmp_path / "hub")
    assert config.munich_data() == tmp_path / "hub" / "local" / "data" / "munich"


def _redfearn(lat: float, lon: float, zone: int) -> tuple[float, float]:
    """The same projection by another formula (Redfearn's series in the longitude, with the meridian arc), so the check
    shares nothing with the Krueger series of cities.py."""
    a, f, k0 = 6378137.0, 1 / 298.257222101, 0.9996
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    p, l = math.radians(lat), math.radians(lon - (6 * zone - 183))
    s, c, t = math.sin(p), math.cos(p), math.tan(p) ** 2
    nu, eta = a / math.sqrt(1 - e2 * s * s), ep2 * c * c
    arc = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * p)
               + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * p) - (35 * e2 ** 3 / 3072) * math.sin(6 * p))
    A = l * c
    e = k0 * nu * (A + (1 - t + eta) * A ** 3 / 6 + (5 - 18 * t + t * t + 72 * eta - 58 * ep2) * A ** 5 / 120)
    n = k0 * (arc + nu * math.tan(p) * (A * A / 2 + (5 - t + 9 * eta + 4 * eta * eta) * A ** 4 / 24
                                        + (61 - 58 * t + t * t + 600 * eta - 330 * ep2) * A ** 6 / 720))
    return 500000.0 + e, n


@pytest.mark.parametrize("zone,lat,lon", [(32, *CENTRE), (33, 52.52, 13.405), (33, *CENTRE), (32, 48.0, 9.0)])
def test_utm_in_both_zones_against_another_formula_and_back(zone, lat, lon):
    e, n = C.utm_of(lat, lon, zone)
    assert (e, n) == pytest.approx(_redfearn(lat, lon, zone), abs=0.005)
    assert C.latlon_of(e, n, zone) == pytest.approx((lat, lon), abs=1e-8)       # a millimetre
    if lon == 6 * zone - 183:
        assert e == 500000.0                       # on the zone's meridian


def test_the_zone_is_berlins_without_one_and_munichs_home_is_its_centre():
    assert G.utm_of(52.52, 13.405) == C.utm_of(52.52, 13.405, 33) and G.latlon_of(390000.0, 5820000.0) == C.latlon_of(390000.0, 5820000.0, 33)
    assert C.MUNICH.home == pytest.approx(C.utm_of(*CENTRE, 32), abs=0.01)
    assert (int(C.MUNICH.home[0] // 1000), int(C.MUNICH.home[1] // 1000)) == (TE, TN)


# ── two small cities ───────────────────────────────────────────────────────────────────────────────────────────────────

def _poly(pts):
    return ("<gml:Polygon><gml:exterior><gml:LinearRing><gml:posList>" + " ".join(f"{x} {y} {z}" for x, y, z in pts + [pts[0]])
            + "</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon>")


def _box(gid, e, n, z0, w, d, h):
    a, b, c, dd = (e, n), (e + w, n), (e + w, n + d), (e, n + d)
    faces = [("GroundSurface", [(*a, z0), (*dd, z0), (*c, z0), (*b, z0)]), ("RoofSurface", [(*a, z0 + h), (*b, z0 + h), (*c, z0 + h), (*dd, z0 + h)])]
    faces += [("WallSurface", [(*p, z0), (*q, z0), (*q, z0 + h), (*p, z0 + h)]) for p, q in ((a, b), (b, c), (c, dd), (dd, a))]
    return f'<bldg:Building gml:id="{gid}">' + "".join(
        f"<bldg:boundedBy><bldg:{k}><bldg:lod2MultiSurface><gml:MultiSurface><gml:surfaceMember>{_poly(p)}</gml:surfaceMember></gml:MultiSurface>"
        f"</bldg:lod2MultiSurface></bldg:{k}></bldg:boundedBy>" for k, p in faces) + "</bldg:Building>"


def _tool(name):
    spec = importlib.util.spec_from_file_location(name + "_tool", TOOLS / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _square(e, n, w):
    return {"type": "Polygon", "coordinates": [[[e, n], [e + w, n], [e + w, n + w], [e, n + w], [e, n]]]}


def _write_city(folder: Path, city: C.City, p: str, foot: float, height: float, osm_layers=()):
    """Two buildings in the tile (`<p>1` at 200, 200 of it, `<p>2` at 600, 600), one street of addresses, a ground store."""
    e0, n0 = TE * 1000.0, TN * 1000.0
    lod2 = folder / city.lod2
    lod2.mkdir(parents=True)
    xml = (f'<?xml version="1.0"?><core:CityModel {NS}>' + "".join(f"<core:cityObjectMember>{m}</core:cityObjectMember>" for m in (
        _box(f"{p}1", e0 + 200, n0 + 200, foot, 12, 20, height), _box(f"{p}2", e0 + 600, n0 + 600, foot, 12, 20, height))) + "</core:CityModel>")
    with zipfile.ZipFile(lod2 / f"LoD2_{TE}_{TN}.zip", "w") as z:
        z.writestr("tile.gml", xml)
    (folder / "cache").mkdir()
    con = sqlite3.connect(folder / "cache" / "addresses.sqlite")
    con.execute("CREATE TABLE addr (skey TEXT, num TEXT, label TEXT, street TEXT, number TEXT, e REAL, n REAL, uuid TEXT)")
    con.executemany("INSERT INTO addr VALUES (?,?,?,?,?,?,?,?)", [
        ("ringstrasse", "1", "Ringstraße 1", "Ringstraße", "1", e0 + 206, n0 + 210, f"{p}-u1"),
        ("ringstrasse", "2", "Ringstraße 2", "Ringstraße", "2", e0 + 606, n0 + 610, f"{p}-u2"),
        (f"{p.lower()}weg", "5", f"{p}weg 5", f"{p}weg", "5", e0 + 606, n0 + 610, f"{p}-u3")])
    con.commit()
    con.close()
    (folder / "ground").mkdir()
    tool = _tool("ground_store")
    lat, lon = C.latlon_of(e0 + 230, n0 + 230, city.zone)
    layers = {n: [] for n in tool.KEEP}
    layers["gebaeude"] = [{"id": f"{p}f", "type": "Feature", "geometry": _square(e0 + 200, n0 + 200, 12), "properties": {}}]
    layers["strassenabschnitte"] = [{"id": f"{p}s", "type": "Feature", "properties": {"strassenname": f"{p}weg"},
                                     "geometry": {"type": "LineString", "coordinates": [[e0 + 100, n0 + 190], [e0 + 300, n0 + 190]]}}]
    return tool.build(folder / city.store, list(layers.items()), [{"type": "node", "id": 1, "lat": lat, "lon": lon, "tags": {"amenity": "bench"}}],
                      log=lambda *a: None, city=city, osm_layers=osm_layers)


@pytest.fixture
def two(tmp_path, monkeypatch):
    """A Berlin and a Munich with the same tile, the same street and the same scene points (Berlin's scene is shifted so that
    the same x and z name the same place of the tile in both)."""
    b, m = tmp_path / "berlin", tmp_path / "munich"
    metas = {"berlin": _write_city(b, C.BERLIN, "B", 40.0, 18.0), "munich": _write_city(m, C.MUNICH, "M", 515.0, 24.0, ("strassenabschnitte",))}
    monkeypatch.setattr(S, "BERLIN", b)
    monkeypatch.setattr(S, "LOD2_DIR", b / "lod2" / "berlin_full")
    monkeypatch.setattr(S, "GPKG", b / "none.gpkg")
    monkeypatch.setattr(G, "STORE", b / "ground" / "berlin_ground.sqlite")
    monkeypatch.setattr(G, "GPKG_BUILDINGS", b / "none.gpkg")
    monkeypatch.setattr(G, "GPKG_PLOTS", b / "none.gpkg")
    monkeypatch.setenv("STC_MUNICH_DATA", str(m))
    monkeypatch.delenv(G.ENV_ONLINE, raising=False)
    monkeypatch.setattr(G, "_get", lambda url: (_ for _ in ()).throw(AssertionError("no WFS request")))
    monkeypatch.setattr(G, "_post_overpass", lambda q: (_ for _ in ()).throw(AssertionError("no Overpass request")))
    yield {"berlin": b, "munich": m, "metas": metas}
    _drain()


def _drain():
    """The background builders finish what a test asked of them while its folders still stand in for the real ones."""
    for pool in (T._pool, T._gpool):
        for fu in [pool.submit(lambda: None) for _ in range(pool._max_workers * 2)]:
            fu.result(30)
    _wait(lambda: not T._pending and all(f.done() for f in list(T._gpending.values())))


def at(city: C.City, e: float, n: float) -> dict:
    """A place of the tile (metres from its corner) as the query of a route, in the city's own scene."""
    return {"x": str(TE * 1000.0 + e - city.e0), "z": str(-(TN * 1000.0 + n - city.n0))}


def _wait(f):
    for _ in range(200):
        r = f()
        if r:
            return r
        time.sleep(0.05)
    raise AssertionError("waited 10 s")


# ── which cities the page hears of ─────────────────────────────────────────────────────────────────────────────────────

def test_a_city_without_its_folder_is_offered_nowhere_and_berlin_answers_as_before(two, monkeypatch, tmp_path):
    assert [c["id"] for c in get("site_map_data", city="all")[1]["cities"]] == ["berlin", "munich"]
    monkeypatch.setenv("STC_MUNICH_DATA", str(tmp_path / "nowhere"))
    assert [c["id"] for c in get("site_map_data", city="all")[1]["cities"]] == ["berlin"]
    assert {a["city"] for a in get("site_search", city="all", q="ringstr")[1]["addresses"]} == {"berlin"}
    for name, q in (("site_search", {"q": "ringstr"}), ("site_map_data", {}), ("site_area", at(C.BERLIN, 206, 210)), ("site_ground", {"x": "0", "z": "0"}),
                    ("site_stream_index", {}), ("site_cells", {"k": f"{TE}_{TN}_0_0"}), ("site_ground_cached", {"x": "0", "z": "0"})):
        assert get(name, **q, city="munich") == (400, {"error": "no map data for Munich on this computer"}), name
        assert get(name, **q, city="atlantis") == (400, {"error": "no such city: atlantis (one of berlin, munich)"}), name
        assert get(name, **q)[0] == 200 and get(name, **q, city="")[0] == 200, name
    assert not (tmp_path / "nowhere").exists(), "asking for a city makes no folder"
    assert get("site_search", city="all", q="ring", first="atlantis")[0] == 400


def test_the_list_of_cities_says_home_extent_and_credit(two):
    b, m = get("site_map_data", city="all")[1]["cities"]
    assert b["kind"] == "full" and b["home"] == [S.E0, S.N0] and b["credit"] == "Geodata (c) Geoportal Berlin, dl-de/zero-2.0"
    assert m["kind"] == "full" and m["home"] == list(C.MUNICH.home) and "extent" not in m and m["name"]["de"] == "München"
    assert [c["code"] for c in m["credit_codes"]] == ["ground.licence.munich", "ground.licence.osm.munich"]
    (two["munich"] / "city.json").write_text(json.dumps({"home": [691200.0, 5334100.0], "extent": [691000, 5334000, 693500, 5336000]}), encoding="utf-8")
    m = get("site_map_data", city="all")[1]["cities"][1]
    assert m["kind"] == "part" and m["home"] == [691200.0, 5334100.0] and m["extent"] == [691000.0, 5334000.0, 693500.0, 5336000.0]
    assert m["words"] == "Map data: only a part of Munich (2.5 x 2 km)."
    assert TX.say(m["words_code"]["code"], m["words_code"]["params"], "de", TX.names("de")) == "Kartendaten: nur ein Teil von München (2,5 x 2 km)."
    assert get("site_map_data", city="munich")[1] == {k: m[k] for k in ("kind", "extent", "words", "words_code")}
    # a home that is not given: the centre where it lies in the data, else the middle of the data
    (two["munich"] / "city.json").write_text('{"extent": [700000, 5340000, 702000, 5341000]}', encoding="utf-8")
    assert S.home_of(C.MUNICH) == [701000.0, 5340500.0]
    for broken in ("{", "[]", '{"home": [1], "extent": [4, 3, 2, 1]}', '{"home": "x", "extent": [1, 2, null, 4]}', '{"home": [true, 1]}'):
        (two["munich"] / "city.json").write_text(broken, encoding="utf-8")
        assert C.city_json(two["munich"]) == {"home": None, "extent": None}, broken
    assert get("site_map_data") == (200, {"kind": "full"}), "Berlin's own answer does not change"


# ── the search ─────────────────────────────────────────────────────────────────────────────────────────────────────────

def test_a_search_over_two_cities_names_the_city_of_each_hit_the_one_in_use_first(two):
    st, r = get("site_search", city="all", q="ringstr")
    assert st == 200 and [(a["city"], a["a"]) for a in r["addresses"]] == [("berlin", "Ringstraße 1"), ("berlin", "Ringstraße 2"), ("munich", "Ringstraße 1"), ("munich", "Ringstraße 2")]
    r = get("site_search", city="all", q="ringstr 1", first="munich")[1]
    assert [(a["city"], a["u"]) for a in r["addresses"]] == [("munich", "M-u1"), ("berlin", "B-u1")]
    m, b = r["addresses"]
    assert (m["x"], m["z"]) == (TE * 1000 + 206 - 692000.0, -(TN * 1000 + 210 - 5331000.0))
    assert (b["x"], b["z"]) == (round(TE * 1000 + 206 - S.E0, 2), round(-(TN * 1000 + 210 - S.N0), 2))
    # one city's own search: the other is not in it, and the old call has no city in its hits
    assert [a["u"] for a in get("site_search", q="ringstr")[1]["addresses"]] == ["B-u1", "B-u2"]
    assert "city" not in get("site_search", q="ringstr")[1]["addresses"][0]
    assert [a["u"] for a in get("site_search", q="ringstr", city="munich")[1]["addresses"]] == ["M-u1", "M-u2"]
    assert get("site_search", q="Mweg")[1]["addresses"] == [] and get("site_search", q="Bweg", city="munich")[1]["addresses"] == []


def test_a_city_without_its_index_or_with_a_part_of_its_data_says_so(two):
    (two["munich"] / "cache" / "addresses.sqlite").unlink()
    r = get("site_search", city="all", q="ringstr")[1]
    assert len(r["addresses"]) == 2 and r["error"].startswith("Munich: the address index is missing")
    (two["munich"] / "city.json").write_text('{"extent": [691000, 5334000, 692000, 5335000]}', encoding="utf-8")
    _write = sqlite3.connect(two["munich"] / "cache" / "addresses.sqlite")
    _write.execute("CREATE TABLE addr (skey TEXT, num TEXT, label TEXT, street TEXT, number TEXT, e REAL, n REAL, uuid TEXT)")
    _write.commit()
    _write.close()
    r = get("site_search", city="all", q="nosuchstreet", first="munich")[1]
    assert r["addresses"] == [] and r["note"] == "No address in the map data for Munich matches."
    assert TX.say(r["note_code"]["code"], r["note_code"]["params"], "de", TX.names("de")) == "Keine passende Adresse in den Kartendaten für München."
    assert "note" not in get("site_search", city="all", q="nosuchstreet")[1], "the city in use is Berlin, whose data is whole"


# ── the buildings, the streamed city, the ground: each city its own ────────────────────────────────────────────────────

def test_the_buildings_around_a_point_come_from_the_citys_own_tile_first_from_the_zip_then_from_the_built_cells(two):
    for built in (False, True):
        for c, p, foot, top in ((C.BERLIN, "B", 40.0, 18.0), (C.MUNICH, "M", 515.0, 24.0)):
            if built:
                T.write_tile(TE, TN, city=c)
            st, a = get("site_area", **at(c, 206, 210), r="100", city=c.id)
            assert st == 200 and a["source"] == "lod2" and a["hit"] == f"{p}1" and [b["id"] for b in a["buildings"]] == [f"{p}1"]
            pts = [q for r in a["buildings"][0]["p"] for q in r]
            x = TE * 1000 + 200 - c.e0
            assert a["ground"] == foot and max(q[1] for q in pts) == pytest.approx(top, abs=0.02) and min(q[0] for q in pts) == pytest.approx(x, abs=0.02)
            assert a["licence"] == c.credit
    # the same scene point of one city is another place in the other: nothing of Berlin comes back
    st, a = get("site_area", **at(C.BERLIN, 206, 210), r="100", city="munich")
    assert st == 200 and a["source"] == "outside" and a["buildings"] == [] and a["message"] == "Outside the map data for Munich: no buildings here."
    assert TX.say(a["message_code"]["code"], a["message_code"]["params"], "de", TX.names("de")) == "Außerhalb der Kartendaten für München: hier keine Gebäude."


def test_a_built_roof_looks_up_with_the_c_triangulator_and_without_it(two, monkeypatch):
    """The page takes a building's roof from the faces that look up (precheck.ts flatRoof, cut.ts): a tile built here must
    have them so, also where `mapbox_earcut` is not installed."""
    import numpy as np
    monkeypatch.setattr(T, "_earcut", None)
    T.write_tile(TE, TN, city=C.MUNICH)
    for level in (0, 1):
        d = T.cell_parse(T.read_cell(T.tile_path(TE, TN, C.MUNICH), level, 0))
        t = d["positions"][d["triangles"]]
        ny = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])[:, 1]
        assert ny[np.abs(ny) > 1].size == 2 and (ny[np.abs(ny) > 1] > 0).all(), level
    ring, hole = [(0, 0), (10, 0), (10, 10), (0, 10)], [(4, 4), (4, 6), (6, 6), (6, 4)]
    pts = ring + hole
    tris = T.triangulate([ring, hole])
    areas = [((pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[c][0] - pts[a][0]) * (pts[b][1] - pts[a][1])) / 2 for a, b, c in tris]
    assert min(areas) > 0 and sum(areas) == pytest.approx(96.0)


def test_the_same_cell_key_gives_each_city_its_own_cell_in_its_own_scene(two):
    key = f"{TE}_{TN}_0_0"
    got = {}
    for c in (C.BERLIN, C.MUNICH):
        def ready():
            st, raw = get("site_cells", k=key, city=c.id)
            assert st == 200
            return raw if struct.unpack_from("<I", raw, 8)[0] == 0 else None
        raw = _wait(ready)                                  # built in the background when it is asked for first
        got[c.id] = T.cell_parse(raw[16:16 + struct.unpack_from("<I", raw, 12)[0]])
    assert got["berlin"]["ids"] == ["B1"] and got["munich"]["ids"] == ["M1"]
    for c in (C.BERLIN, C.MUNICH):
        d = got[c.id]
        assert d["origin"] == pytest.approx((TE * 1000 + 125 - c.e0, -(TN * 1000 + 125 - c.n0)), abs=0.5)
        assert d["positions"][:, 0].min() == pytest.approx(TE * 1000 + 200 - c.e0, abs=0.5)
    # each file lies in its own city's folder, and the format is the same
    files = [two[c] / "cache" / "stream" / "v1" / f"{TE}_{TN}.bin" for c in ("berlin", "munich")]
    assert all(f.read_bytes()[:4] == b"BZT1" for f in files) and files[0].read_bytes() != files[1].read_bytes()


def test_a_tile_asked_for_is_built_into_the_folder_it_was_asked_from(two, monkeypatch, tmp_path):
    """The builder runs later, on a thread of its own; the folders of then are not its business."""
    held = []
    monkeypatch.setattr(T, "_pool", type("P", (), {"submit": lambda self, f: held.append(f), "_max_workers": 1})())
    assert struct.unpack_from("<I", get("site_cells", k=f"{TE}_{TN}_0_0")[1], 8)[0] == 1
    with monkeypatch.context() as later:
        later.setattr(S, "BERLIN", tmp_path / "later")
        later.setattr(S, "LOD2_DIR", tmp_path / "later" / "lod2")
        held[0]()
    assert (two["berlin"] / "cache" / "stream" / "v1" / f"{TE}_{TN}.bin").is_file() and not (tmp_path / "later").exists()
    monkeypatch.undo()


def test_the_index_of_one_city_is_not_the_others_also_when_it_is_kept(two):
    (two["munich"] / "lod2" / "LoD2_692_5334.zip").write_bytes(b"")            # one more tile in Munich
    first = {c: get("site_stream_index", city=c)[1] for c in ("berlin", "munich")}
    assert first["berlin"]["tiles"] == [[TE, TN, 0]] and first["munich"]["tiles"] == [[TE, TN, 0], [692, 5334, 0]]
    assert first["munich"]["origin"] == [692000.0, 5331000.0] and first["munich"]["licence"].startswith("Geodata: Bayerische Vermessungsverwaltung")
    assert get("site_stream_index")[1] is first["berlin"] and get("site_stream_index", city="munich")[1] is first["munich"]      # kept
    T.write_tile(TE, TN, city=C.MUNICH)
    T._indexes["munich"]["at"] = None
    assert get("site_stream_index", city="munich")[1]["built"] == 1 and get("site_stream_index")[1]["built"] == 0


def test_the_ground_of_each_city_with_its_credit_and_the_3d_boxes_of_munich_from_its_store(two):
    a = {c.id: get("site_ground", **at(c, 200, 200), r="100", city=c.id)[1] for c in (C.BERLIN, C.MUNICH)}
    for c, p in ((C.BERLIN, "B"), (C.MUNICH, "M")):
        g = a[c.id]
        assert [s[0] for s in g["strN"]] == [f"{p}weg"] and len(g["bld"]) == 1 and len(g["bn"]) == 1 and g["missing"] == [] and g["message"] is None
        assert g["origin"] == [c.e0, c.n0] and g["bld"][0][0][0] == round((TE * 1000 + 200 - c.e0) * 10)
        assert g["bn"][0] == pytest.approx([round((TE * 1000 + 230 - c.e0) * 10), round(-(TN * 1000 + 230 - c.n0) * 10)], abs=1)     # the zone
    assert a["berlin"]["licence"] == "Geodata (c) Geoportal Berlin, dl-de/zero-2.0; benches, playgrounds (c) OpenStreetMap contributors, ODbL"
    assert a["munich"]["licence"] == ("Geodata: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, edited; "
                                      "street names, cycle paths, benches, playgrounds (c) OpenStreetMap contributors, ODbL")
    assert "; ".join(TX.say(m["code"], m["params"], "de") for m in a["munich"]["licence_codes"]) == (
        "Geodaten: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, bearbeitet; "
        "Straßennamen, Radwege, Bänke, Spielplätze (c) OpenStreetMap-Mitwirkende, ODbL")
    # the 3D view's box: pending, then there, from Munich's own cache; Berlin's cache holds nothing of it
    q = at(C.MUNICH, 200, 200)
    assert get("site_ground_cached", **q, r="120", city="munich")[1]["pending"] is True
    box = _wait(lambda: (lambda b: None if b.get("pending") else b)(get("site_ground_cached", **q, r="120", city="munich")[1]))
    assert [s[0] for s in box["strN"]] == ["Mweg"] and len(box["bn"]) == 1 and box["licence"] == a["munich"]["licence"] and box["origin"] == [692000.0, 5331000.0]
    assert (two["munich"] / "cache" / "ground").is_dir() and not (two["berlin"] / "cache" / "ground").exists()
    assert get("site_ground_cached", **q, r="120")[1]["pending"] is True, "the same numbers ask Berlin for another place"
    # a box kept before the store was made anew is read again
    _write_store_later(two["munich"], C.MUNICH)
    assert get("site_ground_cached", **q, r="120", city="munich")[1]["pending"] is True


def _write_store_later(folder: Path, city: C.City):
    import os
    p = folder / city.store
    os.utime(p, (time.time() + 60, time.time() + 60))


def test_a_city_without_its_store_names_what_its_map_lacks_and_never_asks_the_network(two, monkeypatch):
    (two["munich"] / C.MUNICH.store).unlink()
    monkeypatch.setenv(G.ENV_ONLINE, "1")                      # the services are Berlin's: still nothing is asked for Munich
    g = get("site_ground", **at(C.MUNICH, 200, 200), r="100", city="munich")[1]
    assert g["missing"] == G.ALL_GROUPS and g["licence"] == C.MUNICH.credit and "Geoportal Berlin" not in g["message"]
    b = get("site_ground_cached", **at(C.MUNICH, 200, 200), r="100", city="munich")[1]
    assert "pending" not in b and b["missing"] == G.ALL_GROUPS


def test_the_credit_names_openstreetmap_by_the_stores_meta(two):
    store = two["munich"] / C.MUNICH.store
    assert two["metas"]["munich"]["osm_layers"] == ["strassenabschnitte"] and two["metas"]["munich"]["crs"] == "EPSG:25832"
    assert two["metas"]["munich"]["licence"].endswith("ODbL") and "osm_layers" not in two["metas"]["berlin"] and two["metas"]["berlin"]["crs"] == "EPSG:25833"

    def meta(**kv):
        con = sqlite3.connect(store)
        con.execute("DELETE FROM meta WHERE key IN ('osm_layers', 'counts')")
        con.executemany("INSERT INTO meta VALUES (?,?)", [(k, json.dumps(v)) for k, v in kv.items()])
        con.commit()
        con.close()
        G._osm_known.clear()
    meta(counts={"osm": 0})
    assert G.credit_of(C.MUNICH) == C.MUNICH.credit
    meta(counts={"osm": 3})
    assert G.credit_of(C.MUNICH).endswith("ODbL")
    meta(osm_layers=["fahrbahn"])
    assert G.credit_of(C.MUNICH).endswith("ODbL")


# ── the tools ──────────────────────────────────────────────────────────────────────────────────────────────────────────

def _run(name, *args):
    import os
    src = Path(S.__file__).resolve().parents[1]
    env = dict(os.environ, PYTHONPATH=os.pathsep.join([str(src), str(config.package_dir().parent)]), PYTHONIOENCODING="utf-8")
    r = subprocess.run([sys.executable, "-X", "utf8", str(TOOLS / f"{name}.py"), *map(str, args)], capture_output=True, text=True, encoding="utf-8", env=env)
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


def test_the_three_tools_build_munichs_files_with_city(two, tmp_path):
    m = two["munich"]
    _run("site_stream", "--all", "--city", "munich", "--workers", "1")
    assert (m / "cache" / "stream" / "v1" / f"{TE}_{TN}.bin").is_file() and not (two["berlin"] / "cache" / "stream").exists()
    assert T.cell_parse(T.read_cell(T.tile_path(TE, TN, C.MUNICH), 0, 0))["ids"] == ["M1"]
    # the address index from a table `gebaeude` in the city's folder
    con = sqlite3.connect(m / "ground" / "gebaeude.gpkg")
    con.execute("CREATE TABLE gebaeude (fid INTEGER PRIMARY KEY, uuid TEXT, namlag TEXT, geom BLOB)")
    ring = [(691200.0, 5334200.0), (691212.0, 5334200.0), (691212.0, 5334220.0), (691200.0, 5334220.0), (691200.0, 5334200.0)]
    wkb = struct.pack("<BII", 1, 3, 1) + struct.pack("<I", len(ring)) + b"".join(struct.pack("<dd", *p) for p in ring)
    con.execute("INSERT INTO gebaeude VALUES (1, 'x1', 'Lindenstraße 7, 9', ?)", (b"GP\x00\x01" + struct.pack("<i", 25832) + wkb,))
    con.commit()
    con.close()
    _run("site_addresses", "--index", "--city", "munich")
    assert [a["a"] for a in get("site_search", q="lindenstr", city="munich")[1]["addresses"]] == ["Lindenstraße 7", "Lindenstraße 9"]
    con = sqlite3.connect(m / "cache" / "addresses.sqlite")
    assert dict(con.execute("SELECT k, v FROM meta"))["licence"] == C.MUNICH.credit
    con.close()
    # the ground store: a layer without a folder stays empty, one without its DONE file is refused
    raw = tmp_path / "raw"
    (raw / "gebaeude").mkdir(parents=True)
    (raw / "gebaeude" / "page_0.json").write_text(json.dumps({"features": [{"id": "a", "geometry": _square(691200, 5334200, 12), "properties": {}}]}), encoding="utf-8")
    (raw / "gebaeude" / "DONE").write_text("", encoding="utf-8")
    (tmp_path / "osm.json").write_text('{"elements": []}', encoding="utf-8")
    _run("ground_store", "--city", "munich", raw, tmp_path / "osm.json", m / C.MUNICH.store, "--osm-layers", "fahrbahn")
    assert G.store_ready(m / C.MUNICH.store) and G.osm_in_store(m / C.MUNICH.store)
    assert len(G.ground(691200 - 692000, -(5334200 - 5331000), 60, C.MUNICH)["bld"]) == 1
    (raw / "gebaeude" / "DONE").unlink()
    with pytest.raises(AssertionError, match="not complete"):
        _run("ground_store", "--city", "munich", raw, tmp_path / "osm.json", tmp_path / "s.sqlite")
