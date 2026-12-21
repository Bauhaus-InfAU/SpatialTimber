"""The map under the top views (H326, IN92; apps/studio/server/src/stc_studio/ground.py): the ground layers of a site's box from
recorded WFS answers (tests/fixtures/site_ground: the answers of gdi.berlin.de of 2026-12-03, H304, cut to +/- 50 m
around a point on the Damerowstrasse, with only the properties read; the Baumkataster's street trees of 2026-12-04, H333;
`overpass.json` is made up: a bench in the box, one outside, a waste basket and a playground, at known points turned into
degrees). No network: the WFS and the Overpass API are stand-ins that serve the recorded files, and any real request
fails the test. Writes only under `tmp_path`."""
from __future__ import annotations

from stc import config  # rebuild R1

import json
import sqlite3
import struct
import urllib.parse
import urllib.request
from pathlib import Path

import pytest

from stc_studio import ground as G
from stc_studio import site as S

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "site_ground"
X, Z, R = 37.0, 65.4, 50.0          # the recorded box: E0 + 37, N0 - 65.4, +/- 50 m (the box key rounds to 40, 70)
TYPE_TO_FILE = {t: n for g in G.GROUPS.values() for n, _, t in g}


@pytest.fixture
def wfs(monkeypatch, tmp_path):
    """The recorded WFS: counts the requests by type; `down` makes every request fail as a dead host does."""
    state = {"calls": [], "down": False}

    def get(url):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        t = q["typeNames"][0]
        state["calls"].append(t)
        if state["down"]:
            raise OSError("connection refused")
        assert q["srsName"] == ["EPSG:25833"] and q["bbox"][0].endswith(",EPSG:25833")
        return (FIX / f"{TYPE_TO_FILE[t]}.json").read_bytes()

    def no_network(*a, **k):
        raise AssertionError("a test must not reach the network")

    def overpass(query):
        state["calls"].append("overpass")
        if state["down"]:
            raise OSError("connection refused")
        assert query.startswith("[out:json]") and 'node["amenity"="bench"]' in query and 'way["leisure"="playground"]' in query
        return (FIX / "overpass.json").read_bytes()

    monkeypatch.setattr(G, "_get", get)
    monkeypatch.setattr(G, "_post_overpass", overpass)
    monkeypatch.setattr(urllib.request, "urlopen", no_network)
    monkeypatch.setattr(S, "cache_dir", lambda: tmp_path / "cache")
    monkeypatch.setattr(G, "GPKG_BUILDINGS", tmp_path / "none_b.gpkg")
    monkeypatch.setattr(G, "GPKG_PLOTS", tmp_path / "none_p.gpkg")
    monkeypatch.setattr(G, "STORE", tmp_path / "none_store.sqlite")   # T031: these tests are of the WFS path
    monkeypatch.setenv(G.ENV_ONLINE, "1")      # 2026-12-15: the WFS path only with STC_GROUND_ONLINE=1 (off by default)
    return state


def _all_xy(a, keys):
    for k in keys:
        for poly in a[k]:
            for ring in poly:
                yield from zip(ring[0::2], ring[1::2])


def test_frame_is_the_scene_in_decimetres():
    assert G.to_frame(S.E0, S.N0) == [0, 0]
    assert G.to_frame(S.E0 + 12.34, S.N0 + 5.0) == [123, -50]      # north is up: y = -(N - N0)
    assert G.box_key(37.0, 65.4, 50) == (40.0, 70.0, 50.0, "40_70_50")
    assert G.box_key(0, 0, 5000)[2] == G.R_MAX and G.box_key(0, 0, 1)[2] == G.R_MIN


def test_the_recorded_answers_become_every_layer_in_the_frame_clipped_to_the_box(wfs):
    a = G.ground(X, Z, R)
    assert a["missing"] == [] and a["message"] is None
    assert a["sources"] == {**{g: "wfs" for g in G.GROUPS}, "furniture": "osm"}
    assert a["unit"] == "dm" and a["licence"] == "Geodata (c) Geoportal Berlin, dl-de/zero-2.0; benches, playgrounds (c) OpenStreetMap contributors, ODbL"
    # the credit's two sentences with their codes: the holders and licences stay, the words around them have their German
    import stc.text as TX
    assert [m["code"] for m in a["licence_codes"]] == ["ground.licence.berlin", "ground.licence.osm"]
    assert "; ".join(m["text"] for m in a["licence_codes"]) == a["licence"]
    assert "; ".join(TX.say(m["code"], m["params"], "de") for m in a["licence_codes"]) == (
        "Geodaten (c) Geoportal Berlin, dl-de/zero-2.0; Bänke, Spielplätze (c) OpenStreetMap-Mitwirkende, ODbL")
    assert len(a["bld"]) >= 30 and len(a["parE"]) > 0 and len(a["parL"]) > 0
    assert a["sb_fahrbahn"] and a["sb_gehweg"] and a["sb_parkflaeche"]
    assert a["sb_radweg"] == [] and a["sb_gleiskoerper"] == []
    assert [n[0] for n in a["strN"]] == ["Damerowstraße"]
    # the clip: every point within the box around the key's centre (40, 70), in dm
    x0, x1, y0, y1 = (40 - 50) * 10, (40 + 50) * 10, (70 - 50) * 10, (70 + 50) * 10
    pts = list(_all_xy(a, ["bld", "sb_fahrbahn", "sb_gehweg", "sb_parkflaeche"]))
    pts += [p for ln in a["parE"] for p in zip(ln[0::2], ln[1::2])]
    assert pts and all(x0 - 1 <= x <= x1 + 1 and y0 - 1 <= y <= y1 + 1 for x, y in pts)
    # the carriageway crosses the box: it is cut at the box's edges, so points lie on them
    fb = list(_all_xy(a, ["sb_fahrbahn"]))
    assert any(abs(x - x0) <= 1 or abs(x - x1) <= 1 or abs(y - y0) <= 1 or abs(y - y1) <= 1 for x, y in fb)
    # a label: number, a point in the box, the official and the drawn area
    lab, lx, ly, afl, area = a["parL"][0]
    assert isinstance(lab, str) and x0 <= lx <= x1 and y0 <= ly <= y1 and afl > 0 and area >= 30
    # a name: upright on the unturned map
    assert all(-90 <= n[3] <= 90 for n in a["strN"])


def test_a_footprint_lands_where_its_utm_points_are(wfs):
    feats = json.loads((FIX / "gebaeude.json").read_text(encoding="utf-8"))["features"]
    from shapely.geometry import box, shape
    clip = box(S.E0 + 40 - 50, S.N0 - 70 - 50, S.E0 + 40 + 50, S.N0 - 70 + 50)
    inside = next(f for f in feats if clip.contains(shape(f["geometry"])))
    e, n = shape(inside["geometry"]).exterior.coords[0] if inside["geometry"]["type"] == "Polygon" else shape(inside["geometry"]).geoms[0].exterior.coords[0]
    a = G.ground(X, Z, R)
    want = G.to_frame(e, n)
    near = [(x, y) for x, y in _all_xy(a, ["bld"]) if abs(x - want[0]) <= 1 and abs(y - want[1]) <= 1]
    assert near, want


def test_a_second_answer_comes_from_the_cache_without_the_wfs(wfs, tmp_path):
    a = G.ground(X, Z, R)
    n = len(wfs["calls"])
    assert n == sum(len(q) for q in G.GROUPS.values()) + len(G.OSM_GROUPS)      # one request per feature type
    assert sorted(p.name for p in (tmp_path / "cache" / "ground" / "40_70_50").iterdir()) == [f"{g}.json" for g in sorted(G.ALL_GROUPS)]
    wfs["down"] = True
    b = G.ground(X + 2, Z + 2, R)                             # the same box on the 10 m raster
    assert len(wfs["calls"]) == n
    assert b["sources"] == {g: "cache" for g in G.ALL_GROUPS} and b["missing"] == []
    for k in ("bld", "parE", "parL", "sb_gehweg", "strN", "tr", "bn", "pg"):
        assert b[k] == a[k], k


def _gpkg(path, table, rows, cols):
    con = sqlite3.connect(path)
    con.execute(f"CREATE TABLE {table} (fid INTEGER PRIMARY KEY, {', '.join(c + ' TEXT' for c in cols)}, geom BLOB)")
    con.execute(f"CREATE TABLE rtree_{table}_geom (id INTEGER, minx REAL, maxx REAL, miny REAL, maxy REAL)")
    for i, (vals, ring) in enumerate(rows, 1):
        wkb = struct.pack("<BII", 1, 3, 1) + struct.pack("<I", len(ring)) + b"".join(struct.pack("<dd", *p) for p in ring)
        blob = b"GP\x00\x01" + struct.pack("<i", 25833) + wkb
        con.execute(f"INSERT INTO {table} VALUES (?, {', '.join('?' for _ in cols)}, ?)", (i, *vals, blob))
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]
        con.execute(f"INSERT INTO rtree_{table}_geom VALUES (?, ?, ?, ?, ?)", (i, min(xs), max(xs), min(ys), max(ys)))
    con.commit()
    con.close()


def test_offline_the_footprints_and_plots_come_from_the_geopackages_and_the_rest_is_named(wfs, tmp_path, monkeypatch):
    e, n = S.E0 + 40, S.N0 - 70
    sq = lambda x0, y0, w: [(x0, y0), (x0 + w, y0), (x0 + w, y0 + w), (x0, y0 + w), (x0, y0)]   # noqa: E731
    _gpkg(tmp_path / "b.gpkg", "gebaeude", [(("B1",), sq(e - 5, n - 5, 10)), (("far",), sq(e + 900, n, 10))], ["uuid"])
    _gpkg(tmp_path / "p.gpkg", "flurstuecke", [(("174", "", "820"), sq(e - 20, n - 20, 30))], ["zae", "nen", "afl"])
    monkeypatch.setattr(G, "GPKG_BUILDINGS", tmp_path / "b.gpkg")
    monkeypatch.setattr(G, "GPKG_PLOTS", tmp_path / "p.gpkg")
    wfs["down"] = True
    a = G.ground(X, Z, R)
    assert a["sources"] == {"footprints": "gpkg", "plots": "gpkg"}
    assert a["missing"] == ["streets", "names", "trees", "furniture"]
    assert a["message"] == ("No street surfaces, street names and trees: the Geoportal Berlin did not answer. "
                            "The building outlines and plot lines and numbers come from the copy on this computer.")
    assert len(a["bld"]) == 1 and sorted(a["bld"][0][0][0::2]) == [350, 350, 450, 450]
    assert a["parL"][0][0] == "174" and a["parL"][0][3] == 820
    for k in G.KEYS["streets"] + G.KEYS["names"] + G.KEYS["trees"] + G.KEYS["furniture"]:
        assert a[k] == [], k
    # nothing from the offline path is kept: the next answer asks the WFS again and keeps it
    assert not (tmp_path / "cache" / "ground" / "40_70_50").exists()
    wfs["down"] = False
    b = G.ground(X, Z, R)
    assert b["sources"] == {**{g: "wfs" for g in G.GROUPS}, "furniture": "osm"} and b["message"] is None


def test_without_the_wfs_or_the_geopackages_every_group_is_missing_and_said(wfs):
    wfs["down"] = True
    a = G.ground(X, Z, R)
    assert a["missing"] == list(G.ALL_GROUPS) and a["sources"] == {}
    assert a["message"] == ("No building outlines, plot lines and numbers, street surfaces, street names and trees: the Geoportal Berlin did not "
                            "answer.")
    assert a["licence"] == "Geodata (c) Geoportal Berlin, dl-de/zero-2.0"
    assert a["licence_codes"] == [{"text": a["licence"], "code": "ground.licence.berlin", "params": {}}]
    assert all(a[k] == [] for ks in G.KEYS.values() for k in ks)


def test_by_default_nothing_is_asked_over_the_network_and_the_map_says_what_the_copy_lacks(wfs, monkeypatch):
    """2026-12-15 (the repository's rule: nothing is fetched at run time): without STC_GROUND_ONLINE=1 neither the WFS
    nor the Overpass API is asked; without a store or GeoPackages every group is missing and said so."""
    monkeypatch.delenv(G.ENV_ONLINE)
    assert G.online() is False
    a = G.ground(X, Z, R)
    assert wfs["calls"] == []
    assert a["missing"] == list(G.ALL_GROUPS) and a["sources"] == {}
    assert a["message"] == ("No building outlines, plot lines and numbers, street surfaces, street names and trees: the map data on "
                            "this computer does not have them here.")
    assert a["licence"] == "Geodata (c) Geoportal Berlin, dl-de/zero-2.0"
    for v in ("0", "", "yes"):
        monkeypatch.setenv(G.ENV_ONLINE, v)
        assert G.online() is False, v


def test_by_default_the_geopackages_still_answer_and_nothing_is_kept(wfs, tmp_path, monkeypatch):
    monkeypatch.delenv(G.ENV_ONLINE)
    e, n = S.E0 + 40, S.N0 - 70
    sq = lambda x0, y0, w: [(x0, y0), (x0 + w, y0), (x0 + w, y0 + w), (x0, y0 + w), (x0, y0)]   # noqa: E731
    _gpkg(tmp_path / "b.gpkg", "gebaeude", [(("B1",), sq(e - 5, n - 5, 10))], ["uuid"])
    monkeypatch.setattr(G, "GPKG_BUILDINGS", tmp_path / "b.gpkg")
    a = G.ground(X, Z, R)
    assert wfs["calls"] == []
    assert a["sources"] == {"footprints": "gpkg"} and len(a["bld"]) == 1
    assert a["message"] == ("No plot lines and numbers, street surfaces, street names and trees: the map data on this computer does "
                            "not have them here. The building outlines come from the copy on this computer.")
    assert not (tmp_path / "cache" / "ground" / "40_70_50").exists()


def test_the_route_answers_and_asks_for_a_point(wfs):
    st, body = G.ROUTES[("GET", G.PREFIX + "site_ground")]({"x": ["37"], "z": ["65.4"], "r": ["50"]}, None)
    assert st == 200 and body["missing"] == [] and body["r"] == 50.0
    assert G.ROUTES[("GET", G.PREFIX + "site_ground")]({"x": "abc", "z": "1"}, None)[0] == 400
    assert G.ROUTES[("GET", G.PREFIX + "site_ground")]({"x": "nan", "z": "1"}, None)[0] == 400


def test_the_dead_host_of_the_offline_proof_is_read_from_the_environment(monkeypatch):
    monkeypatch.setenv("STC_GROUND_WFS", "http://127.0.0.1:9/wfs")
    assert G.query_url("detailnetz", "detailnetz:c_strassenabschnitte", (1, 2, 3, 4)).startswith("http://127.0.0.1:9/wfs/detailnetz?")
    monkeypatch.delenv("STC_GROUND_WFS")
    assert G.wfs_base() == "https://gdi.berlin.de/services/wfs/"


def test_utm_and_degrees_turn_into_each_other():
    # pyproj (EPSG:25833 to 4326) gives 52.57109272669665, 13.414903512818311 for this point (2026-12-04, H333)
    lat, lon = G.latlon_of(392576.0, 5825740.0)
    assert abs(lat - 52.57109272669665) < 1e-7 and abs(lon - 13.414903512818311) < 1e-7
    e, n = G.utm_of(lat, lon)
    assert abs(e - 392576.0) < 1e-3 and abs(n - 5825740.0) < 1e-3


def test_the_trees_benches_and_playgrounds_land_where_their_points_are(wfs):
    a = G.ground(X, Z, R)
    feats = json.loads((FIX / "strassenbaeume.json").read_text(encoding="utf-8"))["features"]
    # the recorded answer reaches 10 m past the box: those trees are left out
    inside = [f for f in feats if abs(f["geometry"]["coordinates"][0] - (S.E0 + 40)) < 50 and abs(f["geometry"]["coordinates"][1] - (S.N0 - 70)) < 50]
    assert len(a["tr"]) == len(inside) > 0 and len(inside) < len(feats)
    f = inside[0]
    want = G.to_frame(*f["geometry"]["coordinates"][:2])
    assert [want[0], want[1], round(10 * float(f["properties"]["kronedurch"])), 0, 0] in a["tr"]
    assert all(10 <= d <= 300 and h == 0 and c == 0 for _, _, d, h, c in a["tr"])
    # the made-up answer: the bench 12.3 m east and 4.5 m south of the box's centre, the one 300 m away and the waste
    # basket left out, the playground a 10 m square west and north of the centre
    assert len(a["bn"]) == 1 and abs(a["bn"][0][0] - (400 + 123)) <= 1 and abs(a["bn"][0][1] - (700 + 45)) <= 1
    assert len(a["pg"]) == 1
    xs, ys = a["pg"][0][0][0::2], a["pg"][0][0][1::2]
    assert abs(min(xs) - 200) <= 1 and abs(max(xs) - 300) <= 1 and abs(min(ys) - 800) <= 1 and abs(max(ys) - 900) <= 1


def test_trees_without_a_diameter_get_four_metres_and_huge_ones_are_kept_within_thirty():
    from shapely.geometry import Point, box
    clip = box(S.E0 - 10, S.N0 - 10, S.E0 + 10, S.N0 + 10)
    out = G.trees_of([(Point(S.E0, S.N0), None), (Point(S.E0 + 1, S.N0), 99), (Point(S.E0 + 50, S.N0), 5), (None, 5)], clip)
    assert out == {"tr": [[0, 0, 40, 0, 0], [10, 0, 300, 0, 0]]}


def test_trees_carry_their_height_and_crown_class_columns_and_conifers_by_name():
    from shapely.geometry import Point, box
    clip = box(S.E0 - 10, S.N0 - 10, S.E0 + 10, S.N0 + 10)
    out = G.trees_of([(Point(S.E0, S.N0), 6, 15, 1), (Point(S.E0, S.N0), 6, 0.5, 2), (Point(S.E0, S.N0), 6, 99, 7)], clip)
    assert out == {"tr": [[0, 0, 60, 150, 1], [0, 0, 60, 0, 2], [0, 0, 60, 0, 0]]}
    assert G.crown_class({"art_bot": "Carpinus betulus 'Fastigiata'", "gattung": "Carpinus"}) == 1
    assert G.crown_class({"art_bot": "Populus nigra 'Italica'", "art_dtsch": "Pyramiden-Pappel"}) == 1
    assert G.crown_class({"art_dtsch": "Säulen-Eiche"}) == 1
    assert G.crown_class({"gattung": "Pinus", "art_gruppe": "Nadelbäume"}) == 2
    assert G.crown_class({"gattung": "TAXUS"}) == 2
    assert G.crown_class({"gattung": "Tilia", "art_gruppe": "Laubbäume"}) == 0
    assert G.crown_class(None) == 0


def test_a_tree_cache_from_before_the_height_and_class_is_read_anew_and_kept_when_the_wfs_is_silent(wfs, monkeypatch):
    a = G.ground(X, Z, R)
    cx, cz, rr, key = G.box_key(X, Z, R)
    f = G.ground_dir() / key / "trees.json"
    old = {"tr": [[t[0], t[1], t[2]] for t in a["tr"]]}
    f.write_text(json.dumps(old), encoding="utf-8")
    b = G.ground(X, Z, R)
    assert b["tr"] == a["tr"] and all(len(t) == 5 for t in b["tr"])
    assert all(len(t) == 5 for t in json.loads(f.read_text(encoding="utf-8"))["tr"])
    f.write_text(json.dumps(old), encoding="utf-8")
    monkeypatch.setattr(G, "fetch_group", lambda g, bbox: (_ for _ in ()).throw(OSError("no network")))
    c = G.ground(X, Z, R)
    assert c["tr"] == old["tr"]


def test_a_slow_overpass_does_not_hold_the_map_and_its_answer_is_kept_for_the_next(wfs, monkeypatch):
    import threading
    gate = threading.Event()
    served = G._post_overpass

    def slow(query):
        gate.wait(5)
        return served(query)

    monkeypatch.setattr(G, "_post_overpass", slow)
    monkeypatch.setattr(G, "OSM_WAIT_S", 0.05)
    a = G.ground(X, Z, R)
    assert a["missing"] == ["furniture"] and a["bn"] == [] and a["message"] is None         # OSM missing is not said (2026-12-09)
    gate.set()
    G._osm_pending[("40_70_50", "furniture")].result(5)      # the request went on in the background and kept its answer
    b = G.ground(X, Z, R)
    assert b["missing"] == [] and len(b["bn"]) == 1 and b["sources"]["furniture"] == "cache"


def test_the_route_is_called_without_the_app_lock():
    """H370: a box fetched from the WFS (seconds) no longer holds every other call of the studio; `ground` locks per box."""
    assert getattr(G.ROUTES[("GET", G.PREFIX + "site_ground")], "unlocked", False) is True


# ── T031: the local store of the whole city ─────────────────────────────────────────────────────────────────────────

def _store_tool():
    import importlib.util
    spec = importlib.util.spec_from_file_location("ground_store", config.library_root() / ".." / "apps" / "studio" / "server" / "tools" / "ground_store.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _fixture_store(path, extra=None):
    """A store built with the tool from the recorded answers (the same features the stand-in WFS serves)."""
    T = _store_tool()
    layers = [(n, json.loads((FIX / f"{n}.json").read_text(encoding="utf-8"))["features"] + (extra or {}).get(n, []))
              for n in T.KEEP]
    osm = json.loads((FIX / "overpass.json").read_text(encoding="utf-8"))["elements"]
    return T.build(path, layers, osm, log=lambda *a: None)


def test_with_the_local_store_every_group_comes_from_it_without_any_request_and_equals_the_wfs_path(wfs, tmp_path, monkeypatch):
    """T031 (2026-12-10: no Geoportal needed at a presentation): a site never visited, the WFS and the Overpass
    API dead, the store there: every group comes from the store, none is missing, nothing is asked over the network,
    and the layers equal those the WFS path makes from the answers the WFS gives for this box. The recorded answers
    were cut around a point, not to this box: one sidewalk lies outside it, which the WFS's bbox filter would not return
    (and which moves a vertex of the union by 1 dm), so the reference is built from the recorded features that meet the
    box, as the WFS answers."""
    from shapely.geometry import box, shape
    online = G.ground(X, Z, R)
    G._osm_pending.clear()
    assert online["missing"] == [], online["missing"]
    cx, cz, rr, _ = G.box_key(X, Z, R)
    e, n = S.E0 + cx, S.N0 - cz
    clip = box(e - rr, n - rr, e + rr, n + rr)
    for g, qs in G.GROUPS.items():
        raw = {}
        for name, _, _ in qs:
            fs = json.loads((FIX / f"{name}.json").read_text(encoding="utf-8"))["features"]
            raw[name] = {"features": [f for f in fs if f.get("geometry") and shape(f["geometry"]).intersects(clip)]}
        online.update(G.build_group(g, raw, clip))
    _fixture_store(tmp_path / "store.sqlite")
    monkeypatch.setattr(G, "STORE", tmp_path / "store.sqlite")
    monkeypatch.setattr(S, "cache_dir", lambda: tmp_path / "cache_local")
    wfs["calls"].clear()
    wfs["down"] = True
    local = G.ground(X, Z, R)
    assert wfs["calls"] == []
    assert local["missing"] == [] and local["message"] is None
    assert local["sources"] == {g: "local" for g in G.ALL_GROUPS}
    for g in G.ALL_GROUPS:
        for k in G.KEYS[g]:
            assert local[k] == online[k], (g, k)
    assert local["licence"] == online["licence"]


def test_a_store_of_another_format_is_not_read(wfs, tmp_path, monkeypatch):
    p = tmp_path / "store.sqlite"
    _fixture_store(p)
    con = sqlite3.connect(p)
    con.execute("UPDATE meta SET value = ? WHERE key = 'format'", (json.dumps("stc-ground-store@0"),))
    con.commit()
    con.close()
    monkeypatch.setattr(G, "STORE", p)
    assert G.store_ready() is False
    out = G.ground(X, Z, R)
    G._osm_pending.clear()
    assert "local" not in out["sources"].values() and wfs["calls"]


def test_the_store_keeps_a_feature_seen_twice_once_and_counts_it(tmp_path):
    first = json.loads((FIX / "gebaeude.json").read_text(encoding="utf-8"))["features"][0]
    meta = _fixture_store(tmp_path / "store.sqlite", extra={"gebaeude": [dict(first, id="dup-1"), dict(first, id="dup-1")]})
    assert meta["duplicates"] == {"gebaeude": 1}
    n = len(json.loads((FIX / "gebaeude.json").read_text(encoding="utf-8"))["features"])
    assert meta["counts"]["gebaeude"] == n + 1


def test_the_store_tool_keeps_only_what_the_layers_read(tmp_path):
    _fixture_store(tmp_path / "store.sqlite")
    con = sqlite3.connect(tmp_path / "store.sqlite")
    rows = dict(con.execute("SELECT layer, json FROM features WHERE layer IN ('flurstuecke', 'strassenbaeume') GROUP BY layer").fetchall())
    con.close()
    assert set(json.loads(rows["flurstuecke"])["properties"]) <= {"zae", "nen", "afl"}
    assert set(json.loads(rows["strassenbaeume"])["properties"]) <= set(_store_tool().TREE_PROPS)


def test_the_store_names_openstreetmap_in_its_licence_only_with_osm_rows(tmp_path):
    """2026-12-15: the preview pack's store has no OSM rows; its licence is the Geoportal's alone."""
    T = _store_tool()
    layers = [(n, json.loads((FIX / f"{n}.json").read_text(encoding="utf-8"))["features"]) for n in T.KEEP]
    osm = json.loads((FIX / "overpass.json").read_text(encoding="utf-8"))["elements"]
    for name, els, want in (("with.sqlite", osm, f"{G.LICENCE}; {G.LICENCE_OSM}"), ("without.sqlite", [], G.LICENCE)):
        T.build(tmp_path / name, layers, els, log=lambda *a: None)
        con = sqlite3.connect(tmp_path / name)
        assert json.loads(con.execute("SELECT value FROM meta WHERE key = 'licence'").fetchone()[0]) == want, name
        con.close()
