"""The Building step's city (H290, R29; DESIGN.md 5.13 b): the address search over all of Berlin and the buildings around
a point, for the 3D view of the page (apps/studio/web/src/site/).

- `site_search?q=`: the addresses that match what is typed, from the index `cache/addresses.sqlite` of the Berlin data (`config.berlin_data`)
  (built by `tools/site_addresses.py --index` from the ALKIS building footprints of all of Berlin, Geoportal Berlin,
  dl-de/zero-2.0), best first, each with its point in the scene's metres.
- `site_area?x=&z=&r=`: the buildings within `r` metres of a scene point: the Berlin LoD2 city model (Geoportal Berlin,
  dl-de/zero-2.0; 925 tiles of 1 x 1 km as zipped CityGML on disk, `lod2/berlin_full` of the Berlin data)
  read on demand and kept per tile in `cache/tiles/` of the Berlin data; where no tile covers the point, the ALKIS footprints
  extruded by their storeys (`source: "cadastre"`, the page says so). Each building comes as its polygons (rings of x, y,
  z in scene metres) for the page to triangulate; `hit` names the building under the point.

The scene's frame is the Demonstrator's block (public/sites/README.md): x = E - E0, z = -(N - N0), y up from the local
ground. Reads only the files on disk; writes only into `cache/` (gitignored, rebuildable).
"""
from __future__ import annotations

import json
import math
import os
import re
import sqlite3
import threading
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from stc import config
from . import texts as T

PREFIX = "/api/studio/"
E0, N0 = 392795.9518, 5825964.6534          # the scene's origin (the Demonstrator's site anchor, EPSG:25833)
BERLIN = config.berlin_data()               # rebuild R2: the Berlin map data (STC_BERLIN_DATA, default <hub>/local/data/berlin,
                                            # else the preview pack in apps/studio/server/data/berlin_preview, 2026-12-15)
LOD2_DIR = BERLIN / "lod2" / "berlin_full"
GPKG = BERLIN / "ground" / "gebaeude.gpkg"
STOREY_M = 3.0                               # the height of a storey for the cadastre's fallback
GML = "{http://www.opengis.net/gml}"
BLDG = "{http://www.opengis.net/citygml/building/1.0}"
_lock = threading.Lock()


def cache_dir() -> Path:
    """What the site makes of the map data (address index, tiles, stream, ground groups): `cache/` of the Berlin data."""
    d = BERLIN / "cache"
    d.mkdir(parents=True, exist_ok=True)
    return d


# ── which map data: the full city or the preview pack (2026-12-15) ───────────────────────────────────────────────────

FULL_DATA_WORDS = "All of Berlin: see setup/README.md."
PREVIEW_WORDS = "Map data: a preview of the site's surroundings."
OUTSIDE_SEARCH_WORDS = T.coded(f"No address in the preview area matches. {FULL_DATA_WORDS}", "site.outside.search")
OUTSIDE_AREA_WORDS = T.coded(f"Outside the preview area: no buildings here. {FULL_DATA_WORDS}", "site.outside.area")


def map_data(folder: Path | None = None) -> dict:
    """What map data the site reads: "preview" (the pack of `setup/fetch_berlin.py --preview`, with the date it was
    made, its extent and centre in EPSG:25833 and in the scene's metres, and the words the picker shows), "full" (the
    whole city on this computer) or "none" (no folder)."""
    d = folder or BERLIN
    p = d / "PREVIEW.json"
    if p.is_file():
        try:
            doc = json.loads(p.read_text(encoding="utf-8"))
            e0, n0, e1, n1 = (float(v) for v in doc["extent"])
        except (OSError, ValueError, KeyError, TypeError):
            return T.beside({"kind": "preview", "built": None, "extent": None,
                             "words": T.coded(f"{PREVIEW_WORDS} {FULL_DATA_WORDS}", "site.map.preview")}, "words")
        km = lambda v: f"{v / 1000:g}"   # noqa: E731
        words = T.soft(f"{PREVIEW_WORDS[:-1]} ({km(e1 - e0)} x {km(n1 - n0)} km, {doc.get('built')}). {FULL_DATA_WORDS}", "site.map.preview.extent",
                       w=float(km(e1 - e0)), h=float(km(n1 - n0)), built=str(doc.get("built")))
        return T.beside({"kind": "preview", "built": doc.get("built"), "extent": [e0, n0, e1, n1], "centre": doc.get("centre"),
                         "scene": [round(e0 - E0, 2), round(-(n1 - N0), 2), round(e1 - E0, 2), round(-(n0 - N0), 2)],
                         "words": words}, "words")
    return {"kind": "full" if d.is_dir() else "none"}


def in_preview(e: float, n: float, md: dict | None = None) -> bool | None:
    """Whether a point (EPSG:25833) lies in the preview pack's extent; None with the full data."""
    md = md or map_data()
    if md["kind"] != "preview" or not md.get("extent"):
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


def search(q: str, limit: int = 10, db: Path | None = None) -> list[dict]:
    """The addresses whose street starts with the words typed (run together) and whose number starts with the number
    typed; an exact number first, then by street and number."""
    words = fold(q).split()
    if not words:
        return []
    nums = [w for w in words if w[0].isdigit()]
    text = "".join(w for w in words if not w[0].isdigit())
    if not text:
        return []
    path = db or index_path()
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
        out.append({"a": label, "s": street, "n": number, "x": round(e - E0, 2), "z": round(-(n - N0), 2), "u": uuid, "_k": (not exact, street, _num_key(number))})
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


def _read_tile(te: int, tn: int) -> list[dict] | None:
    """All buildings of one LoD2 tile: gml:id, polygons (UTM rings with Z), the footprint's centre and lowest Z. Kept
    as JSON in the cache after the first read. None when no tile is on disk for it."""
    cached = cache_dir() / "tiles" / f"{te}_{tn}.json"
    if cached.exists():
        return json.loads(cached.read_text(encoding="utf-8"))
    z = LOD2_DIR / f"LoD2_{te}_{tn}.zip"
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


def _footprints(e: float, n: float, r: float) -> list[dict]:
    """The cadastre's fallback: the ALKIS footprints around a point extruded by their storeys above ground."""
    from shapely import wkb
    con = sqlite3.connect(f"file:{GPKG.as_posix()}?mode=ro", uri=True)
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


def area(x: float, z: float, r: float = 200.0) -> dict:
    """The buildings within `r` metres of the scene point (x, z), as rings in scene metres with y from the local ground
    (the lowest base within 120 m of the point). LoD2 where a tile covers the point, else the cadastre's footprints."""
    r = max(50.0, min(float(r), 400.0))
    e, n = E0 + x, N0 - z
    t0e, t0n = _tile_of(e - r, n - r)
    t1e, t1n = _tile_of(e + r, n + r)
    near = None
    try:   # H354: the tiles built for streaming answer at once (a tile read from its zip takes 2 to 20 s)
        from . import site_stream
        near = site_stream.area_near(e, n, r)
    except Exception:   # noqa: BLE001  (a broken or missing stream file: the zips answer)
        near = None
    md = map_data()
    if near is None and md["kind"] == "preview":
        # 2026-12-15: the preview pack has no zips and no cadastre: no tile here means outside its area
        return {"source": "outside", "x": x, "z": z, "r": r, "ground": 0.0, "hit": None, "buildings": [],
                "licence": "Geodaten (c) Geoportal Berlin, dl-de/zero-2.0", "message": OUTSIDE_AREA_WORDS,
                "message_code": T.message_of(OUTSIDE_AREA_WORDS)}
    if near is not None:
        source = "lod2"
    else:
        with _lock:
            tiles = {(te, tn): _read_tile(te, tn) for te in range(t0e, t1e + 1) for tn in range(t0n, t1n + 1)}
        centre = tiles.get(_tile_of(e, n))
        if centre is not None:
            source = "lod2"
            near = [b for t in tiles.values() if t for b in t if math.hypot(b["c"][0] - e, b["c"][1] - n) <= r]
        else:
            source = "cadastre"
            near = _footprints(e, n, r)
    ground = [b["z0"] for b in near if math.hypot(b["c"][0] - e, b["c"][1] - n) <= 120.0] or [b["z0"] for b in near] or [0.0]
    zg = min(ground)
    hit = _hit(near, e, n)
    buildings = [{"id": b["id"], "p": _scene_rings(b["p"], zg)} for b in near]
    out = {"source": source, "x": x, "z": z, "r": r, "ground": round(zg, 2), "hit": hit, "buildings": buildings,
           "licence": "Geodaten (c) Geoportal Berlin, dl-de/zero-2.0"}
    if hit is None and in_preview(e, n, md) is False:
        out["message"] = OUTSIDE_AREA_WORDS
        out["message_code"] = T.message_of(OUTSIDE_AREA_WORDS)
    return out


def _scene_rings(rings, zg: float) -> list:
    """Rings in EPSG:25833 with Z as the scene's (x = E - E0, y = Z - zg, z = -(N - N0)) to the centimetre; the built
    tiles (H354) give them as one array of triangles."""
    if hasattr(rings, "shape"):
        import numpy as np
        out = np.empty(rings.shape)
        out[..., 0] = rings[..., 0] - E0
        out[..., 1] = rings[..., 2] - zg
        out[..., 2] = -(rings[..., 1] - N0)
        return np.round(out, 2).tolist()
    return [[[round(p[0] - E0, 2), round(p[2] - zg, 2), round(-(p[1] - N0), 2)] for p in ring] for ring in rings]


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


def _site_search(query, body):
    q = str(_q(query, "q", "") or "")
    try:
        found = search(q)
    except FileNotFoundError as e:
        return 200, {"q": q, "addresses": [], "error": str(e)}
    out = {"q": q, "addresses": found}
    if not found and map_data()["kind"] == "preview":
        out["note"] = OUTSIDE_SEARCH_WORDS      # 2026-12-15: the preview pack knows only the addresses around the site
        out["note_code"] = T.message_of(OUTSIDE_SEARCH_WORDS)
    return 200, out


def _site_map_data(query, body):
    return 200, map_data()


def _site_area(query, body):
    try:
        x, z = float(_q(query, "x")), float(_q(query, "z"))
        r = float(_q(query, "r", 200) or 200)
    except (TypeError, ValueError):
        return 400, {"error": "x and z (scene metres) are needed"}
    return 200, area(x, z, r)


ROUTES = {("GET", PREFIX + "site_search"): _site_search,
          ("GET", PREFIX + "site_map_data"): _site_map_data,
          ("GET", PREFIX + "site_area"): _site_area}
