"""The map under the 2D top views (H326; IN92, R32: variant G of the map page of H304): the ground layers of a site's box
for the page to draw under the plan (apps/studio/web/src/site/ground.ts, GroundMap.tsx).

- `site_ground?x=&z=&r=`: the layers within `r` metres (a square box) of the scene point (x, z), in the scene's frame as
  integer decimetres (x = E - E0 east, y = -(N - N0) south; `scratch/H304/build.py` writes the same file): `bld` the
  ALKIS building footprints, `parE` the ALKIS plot boundaries (each edge once) and `parL` the plot numbers with their
  official and their drawn area, the Strassenbefahrung 2014 street surfaces `sb_fahrbahn`, `sb_gehweg`, `sb_radweg`,
  `sb_parkflaeche`, `sb_gruenflaeche`, `sb_gleiskoerper`, and `strN` the street names placed along the Detailnetz centre
  lines (the centre lines themselves are not sent), and the detail of IN97 (H333): `tr` the trees of the Berlin
  Baumkataster (street and park trees, each [x, y, crown diameter in dm, height in dm (0: not given), crown class: 0
  broad, 1 a column (a fastigiate cultivar), 2 a conifer]; IN131), `bn` the benches ([x, y]) and `pg` the
  playgrounds (polygons) of OpenStreetMap. Polygons are lists of rings, a ring a flat list [x0, y0, x1, y1, ...]; lines
  are flat lists.

The first five groups come from the Geoportal Berlin WFS (gdi.berlin.de, WFS 2.0.0, GeoJSON, EPSG:25833, dl-de/zero-2.0),
the benches and playgrounds from the Overpass API of OpenStreetMap (ODbL, named in the licence line when they are
there). Each group is kept per site box in `cache/ground/` of the Berlin data (`config.berlin_data`) once it was read whole (a hit reads only that
file). When the WFS does not answer, the footprints and the plots come from the bulk GeoPackages on disk (the
Demonstrator's `scripts/ground/raw/`, not kept in the cache, so the next answer from the WFS replaces them); a group that
has neither is named in `missing`, and `message` says in words what the map lacks, for the page to show.

T031 (2026-12-10: the whole of Berlin without a network, so the studio can be presented anywhere): when the
local ground store exists (`STC_GROUND_STORE`, else `ground/berlin_ground.sqlite` of the Berlin data; built
by `tools/ground_store.py` from the WFS and Overpass answers for the whole city), every group not in the cache is read
from it and neither the WFS nor the Overpass API is asked. The store hands back the same GeoJSON features and Overpass
elements the services give, so `build_group` makes the same layers; its source is `local`.

2026-12-15 (the repository's rule: nothing is fetched at run time): the WFS and the Overpass API are asked only with
STC_GROUND_ONLINE=1 (`online`). By default a group not in the cache or the store comes from the GeoPackages or is named
missing, with words that say the map data on this computer lacks it.

Another city than Berlin (`cities.py`; `site_ground?city=`): its local store alone (`store_of`, the same format, in the city's
UTM zone), no service is ever asked for it. A group read from that store is kept in the city's own `cache/ground/`, because
the 3D view reads its boxes from there only (`site_stream.ground_cached`); a kept group older than the store is read anew.
The store's `meta` names the layers that come from OpenStreetMap (`osm_layers`, or a count of `osm` elements): the credit then
has its second sentence (`credit_of`).
"""
from __future__ import annotations

import json
import math
import os
import sqlite3
import threading
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import Future, ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeout
from datetime import date
from pathlib import Path

from . import cities as C
from . import site as S
from . import texts as T

PREFIX = S.PREFIX
# Berlin's credit, two sentences with their codes (`licence_codes` beside `licence`; cities.py has every city's)
LICENCE = C.BERLIN.credit
LICENCE_OSM = C.BERLIN.credit_osm
UA = "stc-studio-ground/1.0"
TIMEOUT_S = 20.0
GPKG_BUILDINGS = S.GPKG
GPKG_PLOTS = S.BERLIN / "ground" / "flurstuecke.gpkg"
STORE = Path(os.environ.get("STC_GROUND_STORE") or S.BERLIN / "ground" / "berlin_ground.sqlite")
STORE_FORMAT = "stc-ground-store@1"
R_MIN, R_MAX, R_DEFAULT = 50.0, 600.0, 500.0

# the groups, each with its WFS queries (name, service, feature type)
GROUPS: dict[str, list[tuple[str, str, str]]] = {
    "footprints": [("gebaeude", "alkis_gebaeude", "alkis_gebaeude:gebaeude")],
    "plots": [("flurstuecke", "alkis_flurstuecke", "alkis_flurstuecke:flurstuecke")],
    "streets": [("fahrbahn", "strassenbefahrung", "strassenbefahrung:cm_fahrbahn"),
                ("gehweg", "strassenbefahrung", "strassenbefahrung:cl_gehweg"),
                ("radweg", "strassenbefahrung", "strassenbefahrung:ch_radweg"),
                ("parkflaeche", "strassenbefahrung", "strassenbefahrung:ck_parkflaeche"),
                ("gruenflaeche", "strassenbefahrung", "strassenbefahrung:ce_gruenflaeche"),
                ("gleiskoerper", "strassenbefahrung", "strassenbefahrung:bz_gleiskoerper_strab")],
    "names": [("strassenabschnitte", "detailnetz", "detailnetz:c_strassenabschnitte")],
    "trees": [("strassenbaeume", "baumbestand", "baumbestand:strassenbaeume"),
              ("anlagenbaeume", "baumbestand", "baumbestand:anlagenbaeume")],
}
# the groups from OpenStreetMap (one Overpass query each, not the WFS)
OSM_GROUPS = ["furniture"]
# the keys of each group in the answer
KEYS = {"footprints": ["bld"], "plots": ["parE", "parL"],
        "streets": [f"sb_{n}" for n, _, _ in GROUPS["streets"]], "names": ["strN"], "trees": ["tr"], "furniture": ["bn", "pg"]}
WORDS = {"footprints": "building outlines", "plots": "plot lines and numbers", "streets": "street surfaces", "names": "street names",
         "trees": "trees", "furniture": "benches and playgrounds"}
ALL_GROUPS = [*GROUPS, *OSM_GROUPS]

_locks: dict[tuple[str, str], threading.Lock] = defaultdict(threading.Lock)     # per city and box
_locks_guard = threading.Lock()


ENV_ONLINE = "STC_GROUND_ONLINE"


def online() -> bool:
    """Whether the map may ask the WFS and the Overpass API (2026-12-15, the repository's rule: nothing is fetched at
    run time). Off unless STC_GROUND_ONLINE=1: without the local store a group then comes from the cache or the
    GeoPackages on disk, else it is named missing. `tools/ground_store.py`, which builds the store, asks the services
    on purpose and is not held by this."""
    return (os.environ.get(ENV_ONLINE) or "").strip() == "1"


def wfs_base() -> str:
    """The WFS's base URL (STC_GROUND_WFS for a test of the offline path)."""
    b = os.environ.get("STC_GROUND_WFS", "https://gdi.berlin.de/services/wfs/")
    return b if b.endswith("/") else b + "/"


def overpass_url() -> str:
    """The Overpass API's interpreter (STC_GROUND_OSM for a test of the offline path)."""
    return os.environ.get("STC_GROUND_OSM", "https://overpass-api.de/api/interpreter")


def ground_dir():
    return S.cache_dir() / "ground"


def ground_dir_of(city: C.City) -> Path:
    return ground_dir() if city is C.BERLIN else S.cache_of(city) / "ground"


def store_of(city: C.City) -> Path:
    return Path(STORE) if city is C.BERLIN else S.folder_of(city) / city.store


_osm_known: dict[tuple[str, int], bool] = {}


def osm_in_store(path: Path) -> bool:
    """Whether a store's `meta` says that OpenStreetMap layers are in: `osm_layers` names some, or `counts` has `osm`
    elements. Read once per file as it stands."""
    try:
        key = (str(path), path.stat().st_mtime_ns)
    except OSError:
        return False
    if key not in _osm_known:
        try:
            con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
            try:
                meta = dict(con.execute("SELECT key, value FROM meta WHERE key IN ('osm_layers', 'counts')").fetchall())
            finally:
                con.close()
            _osm_known[key] = bool(json.loads(meta.get("osm_layers") or "null") or (json.loads(meta.get("counts") or "null") or {}).get("osm"))
        except (sqlite3.Error, ValueError, AttributeError):
            _osm_known[key] = False
    return _osm_known[key]


def credit_of(city: C.City, layers: dict | None = None) -> str:
    """The credit of a city's map data, its sentences with their codes. Berlin names OpenStreetMap where its layers are in
    the answer `layers`, as before; another city wherever its store holds OpenStreetMap layers."""
    osm = any((layers or {}).get(k) for k in KEYS["furniture"]) if city is C.BERLIN else osm_in_store(store_of(city))
    return T.joined("; ", [city.credit, city.credit_osm]) if osm else city.credit


def kept_group(folder: Path, g: str, city: C.City) -> Path | None:
    """The file of a group kept in a box's folder, or None. Another city's is made from its store: one older than the
    store does not count."""
    f = folder / f"{g}.json"
    if not f.exists():
        return None
    if city is not C.BERLIN:
        try:
            if f.stat().st_mtime < store_of(city).stat().st_mtime:
                return None
        except OSError:
            pass
    return f


# ── the frame ───────────────────────────────────────────────────────────────────────────────────────────────────────

def to_frame(e: float, n: float, city: C.City = C.BERLIN) -> list[int]:
    """A point in the city's UTM zone as its scene's integer decimetres (x east, y south)."""
    return [round((e - city.e0) * 10), round(-(n - city.n0) * 10)]


# ETRS89 / UTM and geographic degrees, for the Overpass API, which asks and answers in latitude and longitude: cities.py
# (the zone is the city's; Berlin's, 33, when none is given)
utm_of, latlon_of = C.utm_of, C.latlon_of


def _ring(coords, city: C.City = C.BERLIN) -> list[int]:
    out: list[int] = []
    for c in coords:
        out += to_frame(c[0], c[1], city)
    if len(out) >= 4 and out[:2] == out[-2:]:
        out = out[:-2]
    return out


def _polys(g, clip, tol: float = 0.0, city: C.City = C.BERLIN) -> list[list[list[int]]]:
    """A (multi)polygon clipped to the box and simplified: a list of polygons, each a list of rings."""
    g = g.intersection(clip)
    if tol:
        g = g.simplify(tol, preserve_topology=True)
    out = []
    for p in getattr(g, "geoms", [g]):
        if p.geom_type != "Polygon" or p.is_empty or p.area < 0.5:
            continue
        rings = [_ring(p.exterior.coords, city)] + [_ring(i.coords, city) for i in p.interiors if len(i.coords) > 3]
        rings = [r for r in rings if len(r) >= 6]
        if rings:
            out.append(rings)
    return out


def _lines(g, clip, city: C.City = C.BERLIN) -> list[list[int]]:
    g = g.intersection(clip)
    out = []
    for ln in getattr(g, "geoms", [g]):
        if ln.geom_type == "LineString" and ln.length > 0.2:
            out.append([v for c in ln.coords for v in to_frame(c[0], c[1], city)])
    return out


# ── the groups from GeoJSON features (the WFS) or from rows (the GeoPackages) ───────────────────────────────────────────

def footprints_of(geoms, clip, city: C.City = C.BERLIN) -> dict:
    out = []
    for g in geoms:
        out += _polys(g, clip, 0.05, city)
    return {"bld": out}


def plots_of(items, clip, city: C.City = C.BERLIN) -> dict:
    """`items`: (geometry, zae, nen, afl) per plot. The boundaries once each, a label per plot of at least 30 m2 in the
    box: [number, x, y, official area m2, drawn area m2] at a point inside the plot."""
    from shapely.ops import linemerge, unary_union
    items = list(items)
    if not items:
        return {"parE": [], "parL": []}
    edges = unary_union([g.boundary for g, *_ in items]).intersection(clip)
    if edges.geom_type == "MultiLineString":
        edges = linemerge(edges)
    labels = []
    for g, zae, nen, afl in items:
        c = g.intersection(clip)
        if c.is_empty or c.area < 30 or not zae:
            continue
        rp = c.representative_point()
        lab = str(zae) + (f"/{nen}" if nen else "")
        labels.append([lab, *to_frame(rp.x, rp.y, city), int(round(float(afl or 0))), round(c.area)])
    return {"parE": _lines(edges, clip, city), "parL": labels}


def streets_of(by_name: dict, clip, city: C.City = C.BERLIN) -> dict:
    from shapely.ops import unary_union
    out = {}
    for name, _, _ in GROUPS["streets"]:
        gs = [g.buffer(0) for g in by_name.get(name, [])]
        out[f"sb_{name}"] = _polys(unary_union(gs), clip, 0.1, city) if gs else []
    return out


def names_of(items, clip, every_m: float = 140.0, city: C.City = C.BERLIN) -> dict:
    """`items`: (line geometry, street name). Each street's pieces merged; on every piece of at least 50 m inside the box
    (20 m in from its edge) a name every about `every_m` metres: [name, x, y, angle in degrees on the unturned map
    (y down), between -90 and 90]."""
    from shapely.ops import linemerge, unary_union
    by_name = defaultdict(list)
    for g, name in items:
        if name:
            by_name[name].append(g)
    inner = clip.buffer(-20)
    names = []
    for name, gs in sorted(by_name.items()):
        u = unary_union(gs)
        m = linemerge(u) if u.geom_type == "MultiLineString" else u
        for ln in getattr(m, "geoms", [m]):
            ln = ln.intersection(inner)
            for piece in getattr(ln, "geoms", [ln]):
                if piece.geom_type != "LineString" or piece.length < 50:
                    continue
                L = piece.length
                k = max(1, round(L / every_m))
                for t in [(i + 0.5) / k for i in range(k)]:
                    a, b = piece.interpolate(t * L - 3), piece.interpolate(t * L + 3)
                    ang = math.degrees(math.atan2(-(b.y - a.y), b.x - a.x))
                    if ang > 90:
                        ang -= 180
                    if ang < -90:
                        ang += 180
                    p = piece.interpolate(t * L)
                    names.append([name, *to_frame(p.x, p.y, city), round(ang, 1)])
    return {"strN": names}


# The crown's class from the Baumkataster's names (IN131: the 3D crowns take a column for the fastigiate cultivars, e.g. the
# Lombardy poplar Populus nigra 'Italica' or Carpinus betulus 'Fastigiata', and a cone for the conifers).
COLUMNAR = ("fastigiat", "columnar", "pyramidal", "italica", "erecta", "stricta", "monumentale", "säulen", "pyramiden")
CONIFERS = {"abies", "cedrus", "chamaecyparis", "cupressocyparis", "cupressus", "juniperus", "larix", "metasequoia", "picea",
            "pinus", "pseudotsuga", "sequoiadendron", "taxodium", "taxus", "thuja", "tsuga"}
TREE_FIELDS = 5     # [x, y, crown diameter dm, height dm, class]; a cache with fewer is read anew


def crown_class(props: dict | None) -> int:
    """0 a broad crown, 1 a column, 2 a conifer, from a tree's properties (gattung, art_bot, art_dtsch, art_gruppe)."""
    p = props or {}
    names = " ".join(str(p.get(k) or "") for k in ("art_bot", "art_dtsch")).lower()
    if any(w in names for w in COLUMNAR):
        return 1
    if str(p.get("art_gruppe") or "").lower().startswith("nadel") or str(p.get("gattung") or "").strip().lower() in CONIFERS:
        return 2
    return 0


def _num(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) and f > 0 else None


def trees_of(items, clip, city: C.City = C.BERLIN) -> dict:
    """`items`: (point, crown diameter in m) or (point, crown diameter in m, height in m, class) per tree. The trees in the
    box, each [x, y, crown diameter in dm, height in dm, class]; a tree without a diameter gets 4 m, a diameter is kept
    within 1 and 30 m; a height outside 1 to 60 m is not given (0)."""
    out = []
    for g, d, *rest in items:
        if g is None or g.is_empty or not clip.contains(g):
            continue
        dm = _num(d) or 4.0
        h = _num(rest[0]) if rest else None
        cls = int(rest[1]) if len(rest) > 1 and rest[1] in (0, 1, 2) else 0
        out.append([*to_frame(g.x, g.y, city), round(10 * min(30.0, max(1.0, dm))), round(10 * h) if h and 1.0 <= h <= 60.0 else 0, cls])
    return {"tr": out}


def furniture_of(elements, clip, city: C.City = C.BERLIN) -> dict:
    """The Overpass answer's elements (`out geom`): benches (nodes with amenity=bench) as [x, y], playgrounds (ways with
    leisure=playground, closed) as polygons, all within the box."""
    from shapely.geometry import Point, Polygon
    benches, grounds = [], []
    for el in elements:
        tags = el.get("tags") or {}
        if el.get("type") == "node" and tags.get("amenity") == "bench" and "lat" in el:
            e, n = utm_of(el["lat"], el["lon"], city.zone)
            if clip.contains(Point(e, n)):
                benches.append(to_frame(e, n, city))
        elif el.get("type") == "way" and tags.get("leisure") == "playground":
            pts = [utm_of(q["lat"], q["lon"], city.zone) for q in el.get("geometry") or [] if q]
            if len(pts) >= 4 and pts[0] == pts[-1]:
                grounds += _polys(Polygon(pts).buffer(0), clip, 0.1, city)
    return {"bn": benches, "pg": grounds}


def build_group(group: str, raw: dict[str, dict], clip, city: C.City = C.BERLIN) -> dict:
    """One group from its WFS answers (`raw`: name to the GeoJSON FeatureCollection)."""
    from shapely.geometry import shape
    if group in OSM_GROUPS:
        return furniture_of(raw["osm"]["elements"], clip, city)
    feats = {name: raw[name].get("features") or [] for name, _, _ in GROUPS[group]}
    if group == "footprints":
        return footprints_of([shape(f["geometry"]) for f in feats["gebaeude"]], clip, city)
    if group == "plots":
        return plots_of([(shape(f["geometry"]), f["properties"].get("zae"), f["properties"].get("nen"), f["properties"].get("afl"))
                         for f in feats["flurstuecke"]], clip, city)
    if group == "streets":
        return streets_of({n: [shape(f["geometry"]) for f in fs] for n, fs in feats.items()}, clip, city)
    if group == "trees":
        return trees_of([(shape(f["geometry"]) if f.get("geometry") else None, (f.get("properties") or {}).get("kronedurch"),
                          (f.get("properties") or {}).get("baumhoehe"), crown_class(f.get("properties")))
                         for fs in feats.values() for f in fs], clip, city)
    return names_of([(shape(f["geometry"]), f["properties"].get("strassenname")) for f in feats["strassenabschnitte"]], clip, city=city)


# ── the WFS ─────────────────────────────────────────────────────────────────────────────────────────────────────────

def _get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:   # noqa: S310 (a fixed https base, or the test's)
        return r.read()


def query_url(service: str, typename: str, bbox: tuple[float, float, float, float]) -> str:
    b = ",".join(f"{v:.0f}" for v in bbox)
    return (f"{wfs_base()}{service}?service=WFS&version=2.0.0&request=GetFeature&typeNames={typename}"
            f"&srsName=EPSG:25833&bbox={b},EPSG:25833&outputFormat=application/json")


def overpass_query(group: str, bbox) -> str:
    """The Overpass QL of an OSM group for the box (its corners turned into degrees)."""
    corners = [latlon_of(e, n) for e in (bbox[0], bbox[2]) for n in (bbox[1], bbox[3])]
    s, w = min(c[0] for c in corners), min(c[1] for c in corners)
    n, e = max(c[0] for c in corners), max(c[1] for c in corners)
    b = f"{s:.6f},{w:.6f},{n:.6f},{e:.6f}"
    return f'[out:json][timeout:25];(node["amenity"="bench"]({b});way["leisure"="playground"]({b}););out geom;'


def _post_overpass(query: str) -> bytes:
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    req = urllib.request.Request(overpass_url(), data=data, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=OSM_TIMEOUT_S) as r:   # noqa: S310 (a fixed https base, or the test's)
        return r.read()


def fetch_group(group: str, bbox) -> dict[str, dict]:
    """The answers for one group, all or none (raises on the first that fails): the WFS's, or the Overpass API's."""
    if group in OSM_GROUPS:
        d = json.loads(_post_overpass(overpass_query(group, bbox)))
        if not isinstance(d, dict) or not isinstance(d.get("elements"), list):
            raise ValueError("overpass: no elements")
        return {"osm": d}
    out = {}
    for name, service, typename in GROUPS[group]:
        body = _get(query_url(service, typename, bbox))
        d = json.loads(body)
        if not isinstance(d, dict) or "features" not in d:
            raise ValueError(f"{typename}: not a FeatureCollection")
        out[name] = d
    return out


# ── the local store of the whole city (T031) ────────────────────────────────────────────────────────────────────────

def store_ready(path=None) -> bool:
    """Whether the local ground store is there and has the format this code reads."""
    p = Path(path or STORE)
    if not p.is_file():
        return False
    try:
        con = sqlite3.connect(f"file:{p.as_posix()}?mode=ro", uri=True)
        try:
            row = con.execute("SELECT value FROM meta WHERE key = 'format'").fetchone()
        finally:
            con.close()
    except sqlite3.Error:
        return False
    return bool(row) and json.loads(row[0]) == STORE_FORMAT


def local_group(group: str, bbox, path=None) -> dict[str, dict]:
    """One group for the box from the local store, in the shape `fetch_group` gives: a GeoJSON FeatureCollection per
    WFS name, or `{"osm": {"elements": [...]}}` for an OSM group. A feature is in when its box meets `bbox` (as the
    WFS's bbox filter); `build_group` clips."""
    names = ["osm"] if group in OSM_GROUPS else [n for n, _, _ in GROUPS[group]]
    con = sqlite3.connect(f"file:{Path(path or STORE).as_posix()}?mode=ro", uri=True)
    try:
        rows = con.execute(
            f"SELECT f.layer, f.json FROM features f JOIN features_box b ON f.id = b.id "
            f"WHERE b.maxx >= ? AND b.minx <= ? AND b.maxy >= ? AND b.miny <= ? AND f.layer IN ({','.join('?' * len(names))}) "
            f"ORDER BY f.id",   # the services' order: the unions of build_group depend on it
            (bbox[0], bbox[2], bbox[1], bbox[3], *names)).fetchall()
    finally:
        con.close()
    if group in OSM_GROUPS:
        return {"osm": {"elements": [json.loads(j) for _, j in rows]}}
    from shapely.geometry import box, shape
    area = box(*bbox)
    out = {n: {"type": "FeatureCollection", "features": []} for n in names}
    for layer, j in rows:
        f = json.loads(j)
        if shape(f["geometry"]).intersects(area):   # as the WFS's bbox filter: the geometry, not only its box
            out[layer]["features"].append(f)
    return out


# ── the GeoPackages (the offline copy of footprints and plots) ─────────────────────────────────────────────────────

def _gpkg_rows(path, table: str, cols: str, bbox):
    """Rows of a GeoPackage table whose box meets `bbox`, each with its geometry (shapely) last."""
    from shapely import wkb
    con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    try:
        rows = con.execute(f"SELECT {cols}, g.geom FROM {table} g JOIN rtree_{table}_geom t ON g.fid = t.id "
                           "WHERE t.maxx >= ? AND t.minx <= ? AND t.maxy >= ? AND t.miny <= ?",
                           (bbox[0], bbox[2], bbox[1], bbox[3])).fetchall()
    finally:
        con.close()
    out = []
    for *vals, blob in rows:
        if not blob:
            continue
        env = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(blob[3] >> 1) & 0x07]
        out.append((*vals, wkb.loads(bytes(blob[8 + env:]))))
    return out


def offline_group(group: str, bbox, clip) -> dict | None:
    if group == "footprints" and GPKG_BUILDINGS.exists():
        return footprints_of([g for _, g in _gpkg_rows(GPKG_BUILDINGS, "gebaeude", "g.uuid", bbox)], clip)
    if group == "plots" and GPKG_PLOTS.exists():
        return plots_of([(g, zae, nen, afl) for zae, nen, afl, g in _gpkg_rows(GPKG_PLOTS, "flurstuecke", "g.zae, g.nen, g.afl", bbox)], clip)
    return None


# ── the answer ──────────────────────────────────────────────────────────────────────────────────────────────────────

def box_key(x: float, z: float, r: float) -> tuple[float, float, float, str]:
    """The box's centre on a 10 m raster and its half size in whole metres, and the name of its cache folder."""
    cx, cz, rr = round(x / 10.0) * 10.0, round(z / 10.0) * 10.0, float(round(max(R_MIN, min(float(r), R_MAX))))
    return cx, cz, rr, f"{cx:.0f}_{cz:.0f}_{rr:.0f}"


def _words(groups: list[str]) -> str:
    what = [WORDS[g] for g in groups]
    return what[0] if len(what) == 1 else ", ".join(what[:-1]) + " and " + what[-1]


def missing_words(missing: list[str], offline: list[str], net: bool = True) -> str | None:
    """What the map lacks, in words, or None when it has everything from the WFS, the Overpass API or the cache.
    `net` False (the default since 2026-12-15, `online`): nothing was asked, so the words say the copy lacks them."""
    parts = []
    geo = [g for g in missing if g not in OSM_GROUPS]
    if geo:
        parts.append(T.coded(f"No {_words(geo)}: the Geoportal Berlin did not answer.", "ground.missing.net", groups=[WORDS[g] for g in geo]) if net else
                     T.coded(f"No {_words(geo)}: the map data on this computer does not have them here.", "ground.missing.local",
                             groups=[WORDS[g] for g in geo]))
    # OpenStreetMap's benches and playgrounds come late or not at all; the map says nothing about them (2026-12-09)
    if offline:
        parts.append(T.coded(f"The {_words(offline)} come from the copy on this computer.", "ground.offline", groups=[WORDS[g] for g in offline]))
    return T.joined(" ", parts) if parts else None          # (one or two sentences, each with its code: `message_codes`)


def _keep(folder, g: str, layers: dict) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / f"{g}.tmp"
    tmp.write_text(json.dumps({**layers, f"fetched_{g}": date.today().isoformat()}, separators=(",", ":"), ensure_ascii=False),
                   encoding="utf-8", newline="\n")
    tmp.replace(folder / f"{g}.json")


# The Overpass API is often slow (10 to 40 s measured on 2026-12-04, or "at capacity"): the map does not wait for it more
# than OSM_WAIT_S; a request still running goes on in the background and keeps its answer, so the next opening has it.
OSM_WAIT_S = 6.0
OSM_TIMEOUT_S = 60.0
_osm_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="stc-osm")
_osm_pending: dict[tuple[str, str], Future] = {}


def _osm_layers(key: str, g: str, bbox, clip, folder) -> dict | None:
    """An OSM group's layers when the Overpass API answers within OSM_WAIT_S (then kept in the cache), else None."""
    def run() -> dict:
        layers = build_group(g, fetch_group(g, bbox), clip)
        _keep(folder, g, layers)
        return layers
    with _locks_guard:
        fu = _osm_pending.get((key, g))
        if fu is None or (fu.done() and fu.exception() is not None):
            fu = _osm_pending[(key, g)] = _osm_pool.submit(run)
    try:
        layers = fu.result(timeout=OSM_WAIT_S)
    except FuturesTimeout:
        return None
    except Exception:   # noqa: BLE001  (no network, a busy server, a broken answer: asked again next time)
        return None
    with _locks_guard:
        if _osm_pending.get((key, g)) is fu:
            del _osm_pending[(key, g)]
    return layers


def ground(x: float, z: float, r: float = R_DEFAULT, city: C.City = C.BERLIN) -> dict:
    """The ground layers of the box around the scene point (x, z): every group from the cache, else from the local
    store of the whole city when it is there (T031; then nothing is asked over the network), else the WFS (then kept;
    only with STC_GROUND_ONLINE=1, `online`), else (footprints and plots) the GeoPackages, else named missing. The
    services and the GeoPackages are Berlin's; another city has its store and its cache."""
    berlin = city is C.BERLIN
    from shapely.geometry import box
    cx, cz, rr, key = box_key(x, z, r)
    e, n = city.e0 + cx, city.n0 - cz
    bbox = (e - rr, n - rr, e + rr, n + rr)
    clip = box(*bbox)
    folder = ground_dir_of(city) / key
    with _locks_guard:
        lock = _locks[(city.id, key)]
    out: dict = {"x": cx, "z": cz, "r": rr, "unit": "dm", "origin": [city.e0, city.n0], "licence": city.credit}
    sources: dict[str, str] = {}
    stale: dict[str, dict] = {}
    with lock:
        todo = []
        for g in ALL_GROUPS:
            f = kept_group(folder, g, city)
            if f is not None:
                try:
                    layers = json.loads(f.read_text(encoding="utf-8"))
                    if g == "trees" and any(len(t) < TREE_FIELDS for t in layers.get("tr") or []):
                        stale[g] = layers       # kept before IN131 (no height, no class): read anew, kept if no answer
                    else:
                        out.update(layers)
                        sources[g] = "cache"
                        continue
                except (OSError, ValueError):
                    pass
            todo.append(g)
        net = online() and berlin
        if todo and store_ready(store_of(city)):
            # T031: the whole city is on this computer; no request leaves it
            for g in todo:
                if g in stale:
                    stale.pop(g)
                layers = build_group(g, local_group(g, bbox, store_of(city)), clip, city)
                if not berlin:      # kept for the 3D view's boxes (site_stream.ground_cached)
                    try:
                        _keep(folder, g, layers)
                    except OSError:
                        pass        # (a folder that cannot be written: made again the next time)
                out.update(layers)
                sources[g] = "local"
            todo = []
        osm = [g for g in todo if g in OSM_GROUPS] if net else []
        todo = [g for g in todo if g not in OSM_GROUPS]
        got: dict = {g: None for g in todo}   # offline (the default): nothing is asked; the cache or the GeoPackages answer
        if todo:
            if net:
                with ThreadPoolExecutor(max_workers=len(todo)) as pool:
                    futs = {g: pool.submit(fetch_group, g, bbox) for g in todo}
                    for g, fu in futs.items():
                        try:
                            got[g] = fu.result()
                        except Exception:   # noqa: BLE001  (no network, a dead host, a broken answer: the fallback decides)
                            got[g] = None
            for g in todo:
                if got[g] is not None:
                    layers = build_group(g, got[g], clip)
                    _keep(folder, g, layers)
                    out.update(layers)
                    sources[g] = "wfs"
                    continue
                if g in stale:
                    out.update(stale[g])
                    sources[g] = "cache"
                    continue
                layers = offline_group(g, bbox, clip) if berlin else None
                if layers is not None:
                    out.update(layers)
                    sources[g] = "gpkg"
        for g in osm:
            layers = _osm_layers(key, g, bbox, clip, folder)
            if layers is not None:
                out.update(layers)
                sources[g] = "osm"
    missing = [g for g in ALL_GROUPS if g not in sources]
    for g in missing:
        for k in KEYS[g]:
            out[k] = []
    out["licence"] = credit_of(city, out)
    out["licence_codes"] = T.messages_of(out["licence"])
    out["sources"] = sources
    out["missing"] = missing
    out["message"] = missing_words(missing, [g for g in ALL_GROUPS if sources.get(g) == "gpkg"], net)
    out["message_codes"] = T.messages_of(out["message"])
    return out


# ── the route ───────────────────────────────────────────────────────────────────────────────────────────────────────

@S.per_city
def _site_ground(query, body, city: C.City):
    try:
        x, z = float(S._q(query, "x")), float(S._q(query, "z"))
        r = float(S._q(query, "r", R_DEFAULT) or R_DEFAULT)
    except (TypeError, ValueError):
        return 400, {"error": "x and z (scene metres) are needed"}
    if not all(math.isfinite(v) for v in (x, z, r)):
        return 400, {"error": "x, z and r must be numbers"}
    return 200, ground(x, z, r, city)


# H370: called without the app's lock (stc.serve.app): `ground` keeps a lock per box itself, and while the WFS or the
# Overpass API answers (6 to 50 s for a box not in the cache) the page's other calls went on waiting behind it; on v48
# that queue filled the browser's connections and the 3D view's files waited a minute
_site_ground.unlocked = True   # type: ignore[attr-defined]

ROUTES = {("GET", PREFIX + "site_ground"): _site_ground}
