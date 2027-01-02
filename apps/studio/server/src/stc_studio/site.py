"""The Building step's city (H290, R29; DESIGN.md 5.13 b): the address search over a whole city and the buildings around
a point, for the 3D view of the page (apps/studio/web/src/site/).

Several cities stand side by side (`cities.py`): every route takes `city=`, Berlin when it is left out, and then answers as
it did when it knew only Berlin. What is said of Berlin below holds for every city in its own folder (`folder_of`) and in
its own UTM zone; the names of this module in capitals (`BERLIN`, `LOD2_DIR`, `GPKG`, `E0`, `N0`) are Berlin's.

- `site_search?q=`: the addresses that match what is typed, from the index `cache/addresses.sqlite` of the Berlin data (`config.berlin_data`)
  (built by `tools/site_addresses.py --index` from the ALKIS building footprints of all of Berlin, Geoportal Berlin,
  dl-de/zero-2.0), best first, each with its point in the scene's metres. `city=all`: the addresses of every city
  offered, each with its `city`, those of the city `first=` before the others.
- `site_area?x=&z=&r=`: the buildings within `r` metres of a scene point: the Berlin LoD2 city model (Geoportal Berlin,
  dl-de/zero-2.0; 925 tiles of 1 x 1 km as zipped CityGML on disk, `lod2/berlin_full` of the Berlin data)
  read on demand and kept per tile in `cache/tiles/` of the Berlin data; where no tile covers the point, the ALKIS footprints
  extruded by their storeys (`source: "cadastre"`, the page says so). Each building comes as its polygons (rings of x, y,
  z in scene metres) for the page to triangulate; `hit` names the building under the point.
- `site_map_data`: which map data this is (`map_data`). `city=all`: every city offered with what the page needs of it
  (`cities_data`).

The scene's frame is the Demonstrator's block (public/sites/README.md): x = E - E0, z = -(N - N0), y up from the local
ground. Reads only the files on disk; writes only into `cache/` (gitignored, rebuildable).
"""
from __future__ import annotations

import functools
import json
import math
import re
import sqlite3
import threading
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from stc import config
from . import cities as C
from . import texts as T

PREFIX = "/api/studio/"
E0, N0 = C.BERLIN.e0, C.BERLIN.n0           # the scene's origin (the Demonstrator's site anchor, EPSG:25833)
BERLIN = config.berlin_data()               # rebuild R2: the Berlin map data (STC_BERLIN_DATA, default <hub>/local/data/berlin,
                                            # else the preview pack in apps/studio/server/data/berlin_preview, 2026-12-15)
LOD2_DIR = BERLIN / "lod2" / "berlin_full"
GPKG = BERLIN / "ground" / "gebaeude.gpkg"
STOREY_M = 3.0                               # the height of a storey for the cadastre's fallback
GML = "{http://www.opengis.net/gml}"
BLDG = "{http://www.opengis.net/citygml/building/1.0}"
_tile_locks = {c: threading.Lock() for c in C.CITIES}   # one per city: reading its zips


def cache_dir() -> Path:
    """What the site makes of the map data (address index, tiles, stream, ground groups): `cache/` of the Berlin data."""
    d = BERLIN / "cache"
    d.mkdir(parents=True, exist_ok=True)
    return d


# ── the places of a city's data: Berlin's are the names above (the tests point them elsewhere), another city's its folder's ──

def folder_of(city: C.City) -> Path:
    return BERLIN if city is C.BERLIN else city.data()


def lod2_of(city: C.City) -> Path:
    return LOD2_DIR if city is C.BERLIN else folder_of(city) / city.lod2


def gpkg_of(city: C.City) -> Path:
    return GPKG if city is C.BERLIN else folder_of(city) / "ground" / "gebaeude.gpkg"


def cache_of(city: C.City) -> Path:
    if city is C.BERLIN:
        return cache_dir()
    d = folder_of(city) / "cache"
    d.mkdir(exist_ok=True)          # (never the city's folder itself: a city is offered by that folder's being there)
    return d


def index_of(city: C.City) -> Path:
    return index_path() if city is C.BERLIN else folder_of(city) / "cache" / "addresses.sqlite"


def offered() -> list[C.City]:
    """The cities whose data folder is on this computer: the only ones the page hears of."""
    return [c for c in C.CITIES.values() if folder_of(c).is_dir()]


# ── which map data: the full city or the preview pack (2026-12-15) ───────────────────────────────────────────────────

FULL_DATA_WORDS = "All of Berlin: see setup/README.md."
PREVIEW_WORDS = "Map data: a preview of the site's surroundings."
OUTSIDE_SEARCH_WORDS = T.coded(f"No address in the preview area matches. {FULL_DATA_WORDS}", "site.outside.search")
OUTSIDE_AREA_WORDS = T.coded(f"Outside the preview area: no buildings here. {FULL_DATA_WORDS}", "site.outside.area")


def _outside(what: str, city: C.City, md: dict) -> str:
    """The words for an address ("search") or a place ("area") outside the map data: Berlin's preview pack has its own."""
    if md["kind"] == "preview":
        return OUTSIDE_SEARCH_WORDS if what == "search" else OUTSIDE_AREA_WORDS
    name = city.name["en"]
    if what == "search":
        return T.coded(f"No address in the map data for {name} matches.", "site.outside.search.city", city=name)
    return T.coded(f"Outside the map data for {name}: no buildings here.", "site.outside.area.city", city=name)


def map_data(folder: Path | None = None, city: C.City = C.BERLIN) -> dict:
    """What map data the site reads: "preview" (the pack of `setup/fetch_berlin.py --preview`, with the date it was
    made, its extent and centre in EPSG:25833 and in the scene's metres, and the words the picker shows), "full" (the
    whole city on this computer), "part" (a part of the city, by the `extent` of its `city.json`) or "none" (no
    folder). The preview pack is Berlin's only."""
    d = folder or folder_of(city)
    p = d / "PREVIEW.json"
    km = lambda v: f"{v / 1000:g}"   # noqa: E731
    if city is C.BERLIN and p.is_file():
        try:
            doc = json.loads(p.read_text(encoding="utf-8"))
            e0, n0, e1, n1 = (float(v) for v in doc["extent"])
        except (OSError, ValueError, KeyError, TypeError):
            return T.beside({"kind": "preview", "built": None, "extent": None,
                             "words": T.coded(f"{PREVIEW_WORDS} {FULL_DATA_WORDS}", "site.map.preview")}, "words")
        words = T.soft(f"{PREVIEW_WORDS[:-1]} ({km(e1 - e0)} x {km(n1 - n0)} km, {doc.get('built')}). {FULL_DATA_WORDS}", "site.map.preview.extent",
                       w=float(km(e1 - e0)), h=float(km(n1 - n0)), built=str(doc.get("built")))
        return T.beside({"kind": "preview", "built": doc.get("built"), "extent": [e0, n0, e1, n1], "centre": doc.get("centre"),
                         "scene": [round(e0 - E0, 2), round(-(n1 - N0), 2), round(e1 - E0, 2), round(-(n0 - N0), 2)],
                         "words": words}, "words")
    ext = C.city_json(d)["extent"]
    if ext and d.is_dir():
        e0, n0, e1, n1 = ext
        name, w, h = city.name["en"], km(e1 - e0), km(n1 - n0)
        words = T.soft(f"Map data: only a part of {name} ({w} x {h} km).", "site.map.part", city=name, w=float(w), h=float(h))
        return T.beside({"kind": "part", "extent": ext, "words": words}, "words")
    return {"kind": "full" if d.is_dir() else "none"}


def home_of(city: C.City, md: dict | None = None) -> list[float]:
    """Where the 3D view opens when no building is picked in the city, [e, n]: the `home` of its `city.json`, else the
    place its record names, else (that place not being in the map data) the middle of the map data."""
    given = C.city_json(folder_of(city))["home"]
    if given:
        return given
    ext = (md or map_data(city=city)).get("extent")
    e, n = city.home
    if ext and not (ext[0] <= e <= ext[2] and ext[1] <= n <= ext[3]):
        e, n = (ext[0] + ext[2]) / 2, (ext[1] + ext[3]) / 2
    return [e, n]


def cities_data() -> dict:
    """The cities offered, each with its id, its names, its map data (`map_data`), its home and the credit its data asks
    for (`credit`, with the codes of its sentences)."""
    from . import ground as G
    out = []
    for c in offered():
        md = map_data(city=c)
        credit = G.credit_of(c)
        out.append({"id": c.id, "name": dict(c.name), **md, "home": home_of(c, md), "credit": credit, "credit_codes": T.messages_of(credit)})
    return {"cities": out}


def in_preview(e: float, n: float, md: dict | None = None) -> bool | None:
    """Whether a point (EPSG:25833) lies in the preview pack's extent (or in that of a city's part, in the city's own
    zone); None with the full data."""
    md = md or map_data()
    if md["kind"] not in ("preview", "part") or not md.get("extent"):
        return None
    e0, n0, e1, n1 = md["extent"]
    return e0 <= e <= e1 and n0 <= n <= n1


def index_path() -> Path:
    return BERLIN / "cache" / "addresses.sqlite"


# ── the search ──────────────────────────────────────────────────────────────────────────────────────────────────────

def fold(text: str) -> str:
    """As the page's `fold` (src/site/addresses.ts): lower case, umlauts and sharp s spelled out, "str." as "strasse"."""
    t = text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    t = "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")
    t = re.sub(r"str\.?(?=\s|\d|$)", "strasse", t)
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def _num_key(n: str):
    m = re.match(r"(\d+)(.*)", n)
    return (int(m.group(1)), m.group(2)) if m else (10**9, n)


def search(q: str, limit: int = 10, db: Path | None = None, city: C.City = C.BERLIN) -> list[dict]:
    """The addresses whose street starts with the words typed (run together) and whose number starts with the number
    typed; an exact number first, then by street and number."""
    words = fold(q).split()
    if not words:
        return []
    nums = [w for w in words if w[0].isdigit()]
    text = "".join(w for w in words if not w[0].isdigit())
    if not text:
        return []
    path = db or index_of(city)
    if not path.exists():
        raise FileNotFoundError(f"the address index is missing: {path.name} (tools/site_addresses.py --index)")
    con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    try:
        sql = "SELECT label, street, number, e, n, uuid FROM addr WHERE skey >= ? AND skey < ?"
        args: list = [text, text + "\uffff"]
        if nums:
            sql += " AND num >= ? AND num < ?"
            args += [nums[0], nums[0] + "\uffff"]
        rows = con.execute(sql + " LIMIT 400", args).fetchall()
    finally:
        con.close()
    out = []
    for label, street, number, e, n, uuid in rows:
        exact = bool(nums) and fold(number).replace(" ", "") == nums[0]
        out.append({"a": label, "s": street, "n": number, "x": round(e - city.e0, 2), "z": round(-(n - city.n0), 2), "u": uuid, "_k": (not exact, street, _num_key(number))})
    out.sort(key=lambda r: r["_k"])
    seen, res = set(), []
    for r in out:
        if r["a"] in seen:
            continue
        seen.add(r["a"])
        r.pop("_k")
        res.append(r)
        if len(res) >= limit:
            break
    return res


# ── the buildings around a point ────────────────────────────────────────────────────────────────────────────────────

def _tile_of(e: float, n: float) -> tuple[int, int]:
    return int(math.floor(e / 1000.0)), int(math.floor(n / 1000.0))


def _read_tile(te: int, tn: int, city: C.City = C.BERLIN) -> list[dict] | None:
    """All buildings of one LoD2 tile: gml:id, polygons (UTM rings with Z), the footprint's centre and lowest Z. Kept
    as JSON in the cache after the first read. None when no tile is on disk for it."""
    cached = cache_of(city) / "tiles" / f"{te}_{tn}.json"
    if cached.exists():
        return json.loads(cached.read_text(encoding="utf-8"))
    z = lod2_of(city) / f"LoD2_{te}_{tn}.zip"
    if not z.exists():
        return None
    out: list[dict] = []
    with zipfile.ZipFile(z) as zf:
        names = [x for x in zf.namelist() if x.lower().endswith((".xml", ".gml"))]
        for name in names:
            with zf.open(name) as f:
                for _, elem in ET.iterparse(f):
                    if elem.tag != BLDG + "Building":
                        continue
                    gid = elem.get(GML + "id")
                    polys = []
                    for poly in elem.iter(GML + "Polygon"):
                        pl = poly.find(f"{GML}exterior/{GML}LinearRing/{GML}posList")
                        if pl is None or not pl.text:
                            continue
                        v = [float(t) for t in pl.text.split()]
                        pts = [v[i:i + 3] for i in range(0, len(v) - 2, 3)]
                        if len(pts) >= 2 and pts[0] == pts[-1]:
                            pts = pts[:-1]
                        if len(pts) >= 3:
                            polys.append([[round(p[0], 3), round(p[1], 3), round(p[2], 3)] for p in pts])
                    elem.clear()
                    if not polys or not gid:
                        continue
                    xs = [p[0] for r in polys for p in r]
                    ys = [p[1] for r in polys for p in r]
                    zs = [p[2] for r in polys for p in r]
                    out.append({"id": gid, "c": [round(sum(xs) / len(xs), 2), round(sum(ys) / len(ys), 2)], "z0": min(zs), "p": polys})
    cached.parent.mkdir(parents=True, exist_ok=True)
    tmp = cached.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    tmp.replace(cached)
    return out


def _footprints(e: float, n: float, r: float, city: C.City = C.BERLIN) -> list[dict]:
    """The cadastre's fallback: the ALKIS footprints around a point extruded by their storeys above ground."""
    from shapely import wkb
    con = sqlite3.connect(f"file:{gpkg_of(city).as_posix()}?mode=ro", uri=True)
    try:
        rows = con.execute("SELECT g.uuid, g.aog, g.geom FROM gebaeude g JOIN rtree_gebaeude_geom t ON g.fid = t.id "
                           "WHERE t.maxx >= ? AND t.minx <= ? AND t.maxy >= ? AND t.miny <= ?", (e - r, e + r, n - r, n + r)).fetchall()
    finally:
        con.close()
    out = []
    for uuid, aog, blob in rows:
        flags = blob[3]
        env = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(flags >> 1) & 0x07]
        g = wkb.loads(blob[8 + env:])
        h = STOREY_M * max(1, int(aog or 1))
        for poly in getattr(g, "geoms", [g]):
            ring = list(poly.exterior.coords)[:-1]
            if len(ring) < 3:
                continue
            c = poly.centroid
            if math.hypot(c.x - e, c.y - n) > r:
                continue
            base = [[x, y, 0.0] for x, y in ring]
            roof = [[x, y, h] for x, y in ring]
            walls = [[[ring[i][0], ring[i][1], 0.0], [ring[(i + 1) % len(ring)][0], ring[(i + 1) % len(ring)][1], 0.0],
                      [ring[(i + 1) % len(ring)][0], ring[(i + 1) % len(ring)][1], h], [ring[i][0], ring[i][1], h]] for i in range(len(ring))]
            out.append({"id": f"{uuid}" if len(getattr(g, "geoms", [g])) == 1 else f"{uuid}_{len(out)}", "c": [c.x, c.y], "z0": 0.0, "p": [base[::-1], roof, *walls]})
    return out


def area(x: float, z: float, r: float = 200.0, city: C.City = C.BERLIN) -> dict:
    """The buildings within `r` metres of the scene point (x, z), as rings in scene metres with y from the local ground
    (the lowest base within 120 m of the point). LoD2 where a tile covers the point, else the cadastre's footprints."""
    r = max(50.0, min(float(r), 400.0))
    e, n = city.e0 + x, city.n0 - z
    t0e, t0n = _tile_of(e - r, n - r)
    t1e, t1n = _tile_of(e + r, n + r)
    near = None
    try:   # H354: the tiles built for streaming answer at once (a tile read from its zip takes 2 to 20 s)
        from . import site_stream
        near = site_stream.area_near(e, n, r, city)
    except Exception:   # noqa: BLE001  (a broken or missing stream file: the zips answer)
        near = None
    md = map_data(city=city)

    def nothing() -> dict:
        words = _outside("area", city, md)
        return {"source": "outside", "x": x, "z": z, "r": r, "ground": 0.0, "hit": None, "buildings": [],
                "licence": city.credit, "message": words, "message_code": T.message_of(words)}
    if near is None and md["kind"] == "preview":
        # 2026-12-15: the preview pack has no zips and no cadastre: no tile here means outside its area
        return nothing()
    if near is not None:
        source = "lod2"
    else:
        with _tile_locks[city.id]:
            tiles = {(te, tn): _read_tile(te, tn, city) for te in range(t0e, t1e + 1) for tn in range(t0n, t1n + 1)}
        centre = tiles.get(_tile_of(e, n))
        if centre is not None:
            source = "lod2"
            near = [b for t in tiles.values() if t for b in t if math.hypot(b["c"][0] - e, b["c"][1] - n) <= r]
        elif city is not C.BERLIN and not gpkg_of(city).is_file():
            return nothing()          # no tile and no cadastre on this computer
        else:
            source = "cadastre"
            near = _footprints(e, n, r, city)
    ground = [b["z0"] for b in near if math.hypot(b["c"][0] - e, b["c"][1] - n) <= 120.0] or [b["z0"] for b in near] or [0.0]
    zg = min(ground)
    hit = _hit(near, e, n)
    buildings = [{"id": b["id"], "p": _scene_rings(b["p"], zg, city)} for b in near]
    out = {"source": source, "x": x, "z": z, "r": r, "ground": round(zg, 2), "hit": hit, "buildings": buildings,
           "licence": city.credit}
    if hit is None and in_preview(e, n, md) is False:
        out["message"] = _outside("area", city, md)
        out["message_code"] = T.message_of(out["message"])
    return out


def _scene_rings(rings, zg: float, city: C.City = C.BERLIN) -> list:
    """Rings in the city's UTM zone with Z as the scene's (x = E - E0, y = Z - zg, z = -(N - N0)) to the centimetre; the built
    tiles (H354) give them as one array of triangles."""
    if hasattr(rings, "shape"):
        import numpy as np
        out = np.empty(rings.shape)
        out[..., 0] = rings[..., 0] - city.e0
        out[..., 1] = rings[..., 2] - zg
        out[..., 2] = -(rings[..., 1] - city.n0)
        return np.round(out, 2).tolist()
    return [[[round(p[0] - city.e0, 2), round(p[2] - zg, 2), round(-(p[1] - city.n0), 2)] for p in ring] for ring in rings]


def _hit(near: list[dict], e: float, n: float) -> str | None:
    """The building whose footprint (the union of its faces seen from above) holds the point, else the nearest centre
    within 15 m."""
    from shapely.geometry import Point, Polygon
    from shapely.ops import unary_union
    pt = Point(e, n)
    best, bd = None, 15.0
    for b in near:
        if math.hypot(b["c"][0] - e, b["c"][1] - n) > 120:
            continue
        bb = b.get("bb")   # H354: the box seen from above (the built tiles give it): a point outside it is not on it
        if bb and not (bb[0] - 0.05 <= e <= bb[2] + 0.05 and bb[1] - 0.05 <= n <= bb[3] + 0.05):
            d = math.hypot(b["c"][0] - e, b["c"][1] - n)
            if d < bd:
                best, bd = b["id"], d
            continue
        faces = [Polygon([(p[0], p[1]) for p in ring]) for ring in b["p"] if len(ring) >= 3]
        faces = [f.buffer(0) for f in faces if f.is_valid or f.buffer(0).area > 0]
        faces = [f for f in faces if f.area > 0.01]
        if faces and unary_union(faces).buffer(0.05).contains(pt):
            return b["id"]
        d = math.hypot(b["c"][0] - e, b["c"][1] - n)
        if d < bd:
            best, bd = b["id"], d
    return best


# ── the routes ──────────────────────────────────────────────────────────────────────────────────────────────────────

def _q(query, k, default=None):
    v = (query or {}).get(k, default)
    return v[0] if isinstance(v, list) else v


ALL = "all"                     # city=all: every city offered (site_search, site_map_data)


def city_asked(query, key: str = "city") -> C.City:
    """The city a call names, Berlin when it names none; a ValueError in plain words for an unknown one, and for one
    whose map data is not on this computer (Berlin always answers, as it did)."""
    c = C.city(str(_q(query, key, "") or "").strip())
    if c is not C.BERLIN and not folder_of(c).is_dir():
        raise ValueError(f"no map data for {c.name['en']} on this computer")
    return c


def per_city(fn):
    """A route `fn(query, body, city)` as the app calls it, `fn(query, body)`: its `city=` read, or refused with 400."""
    @functools.wraps(fn)
    def route(query, body):
        try:
            c = city_asked(query)
        except ValueError as e:
            return 400, {"error": str(e)}
        return fn(query, body, c)
    return route


def _wants_all(query) -> bool:
    return str(_q(query, "city", "") or "").strip() == ALL


def search_all(q: str, first: C.City | None = None) -> dict:
    """The addresses of every city offered that match, each with its `city`, the city `first` before the others. Nothing
    found: the note of the city in use where its data is only a part of it; the cities without an index in `error`."""
    found, errors = [], []
    for c in sorted(offered(), key=lambda c: c is not first):      # (the others stay in their order)
        try:
            found += [{**a, "city": c.id} for a in search(q, city=c)]
        except FileNotFoundError as e:
            errors.append(f"{c.name['en']}: {e}")
    out: dict = {"q": q, "city": ALL, "addresses": found}
    if errors:
        out["error"] = "; ".join(errors)
    if not found and first is not None:
        md = map_data(city=first)
        if md["kind"] in ("preview", "part"):
            out["note"] = _outside("search", first, md)
            out["note_code"] = T.message_of(out["note"])
    return out


@per_city
def _search_one(query, body, city: C.City):
    q = str(_q(query, "q", "") or "")
    try:
        found = search(q, city=city)
    except FileNotFoundError as e:
        return 200, {"q": q, "addresses": [], "error": str(e)}
    out = {"q": q, "addresses": found}
    md = map_data(city=city) if not found else None
    if md and md["kind"] in ("preview", "part"):
        out["note"] = _outside("search", city, md)      # 2026-12-15: the preview pack knows only the addresses around the site
        out["note_code"] = T.message_of(out["note"])
    return 200, out


def _site_search(query, body):
    if not _wants_all(query):
        return _search_one(query, body)
    try:
        first = city_asked(query, "first")
    except ValueError as e:
        return 400, {"error": str(e)}
    return 200, search_all(str(_q(query, "q", "") or ""), first)


@per_city
def _map_data_one(query, body, city: C.City):
    return 200, map_data(city=city)


def _site_map_data(query, body):
    return (200, cities_data()) if _wants_all(query) else _map_data_one(query, body)


@per_city
def _site_area(query, body, city: C.City):
    try:
        x, z = float(_q(query, "x")), float(_q(query, "z"))
        r = float(_q(query, "r", 200) or 200)
    except (TypeError, ValueError):
        return 400, {"error": "x and z (scene metres) are needed"}
    return 200, area(x, z, r, city)


ROUTES = {("GET", PREFIX + "site_search"): _site_search,
          ("GET", PREFIX + "site_map_data"): _site_map_data,
          ("GET", PREFIX + "site_area"): _site_area}
