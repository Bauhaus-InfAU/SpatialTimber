"""The addresses of a site's buildings for the Building step's search (H290; DESIGN.md 5.13 b).

Reads the ALKIS building footprints of Berlin (Geoportal Berlin, dl-de/zero-2.0) from the GeoPackage on disk, keeps
those within a radius of a point (EPSG:25833), splits each footprint's address (`namlag`, for example
"Mendelstrasse 12, 14; Harzburger Strasse 1") into one entry per street and number, and ties each entry to the
building of the site model (`context.glb`, one mesh per building named by its CityGML gml:id) whose footprint overlaps
it most. Writes `apps/studio/web/public/sites/<site>/addresses.json`. A larger part of Berlin is a data job: a larger
`--radius` (and a site model that covers it).

    python tools/site_addresses.py --site berlin-demonstrator
    python tools/site_addresses.py --site berlin-demonstrator --point 392795.95 5825964.65 --radius 300
    python tools/site_addresses.py --index      # all of Berlin into <Berlin data>/cache/addresses.sqlite (R29)
    python tools/site_addresses.py --index --city munich      # another city (stc_studio/cities.py) from its own
                                                # ground/gebaeude.gpkg (or --gpkg): a table `gebaeude` with the columns
                                                # uuid, namlag and geom, as Berlin's, in the city's UTM zone

Reads only; writes only the output file. Needs shapely and numpy.
"""
from __future__ import annotations

import argparse
import json
import re
import sqlite3
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GPKG = Path(__import__("stc.config", fromlist=["berlin_data"]).berlin_data()) / "ground" / "gebaeude.gpkg"   # rebuild R2 (STC_BERLIN_DATA)

# per site: the origin of its scene (x = E - E0, z = -(N - N0); public/sites/README.md) and the radius of its model
SITES = {
    "berlin-demonstrator": {"origin": (392795.9518, 5825964.6534), "radius": 300.0},
}
FORMAT = "stc-site-addresses@1"
SOURCE = "ALKIS Gebaeude (building footprints with addresses), Geoportal Berlin, layer gebaeude of the bulk GeoPackage"
LICENCE = "Datenlizenz Deutschland Zero 2.0 (dl-de/zero-2.0); courtesy credit: Geodaten (c) Geoportal Berlin"


def fix_text(s: str) -> str:
    """Repair UTF-8 read as Latin-1 ("StraÃŸe" to "Straße"); text that is already right is returned as it is."""
    if not s or not any(ch in s for ch in "ÃÂ"):
        return s
    for enc in ("cp1252", "latin-1"):
        try:
            return s.encode(enc).decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            continue
    return s


_PART = re.compile(r"^(?P<street>.*?\D)\s+(?P<numbers>\d.*)$")


def split_address(namlag: str) -> list[tuple[str, str]]:
    """One ALKIS `namlag` to (street, house number) pairs; a street without a number gives nothing."""
    out: list[tuple[str, str]] = []
    for part in fix_text(namlag).split(";"):
        part = " ".join(part.split())
        m = _PART.match(part)
        if not m:
            continue
        street = m.group("street").strip()
        for n in m.group("numbers").split(","):
            n = n.strip().replace(" ", "")
            if n and n[0].isdigit():
                out.append((street, n))
    return out


def number_key(n: str) -> tuple[int, str]:
    m = re.match(r"(\d+)(.*)", n)
    return (int(m.group(1)), m.group(2)) if m else (10**9, n)


def gpkg_wkb(blob: bytes) -> bytes:
    """The WKB inside a GeoPackage geometry blob (header 'GP', version, flags, srs id, envelope)."""
    if blob[:2] != b"GP":
        raise ValueError("not a GeoPackage geometry")
    flags = blob[3]
    env = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(flags >> 1) & 0x07]
    return blob[8 + env:]


def footprints(gpkg: Path, point: tuple[float, float], radius: float):
    """(uuid, namlag, shapely geometry) of the footprints whose centroid lies within `radius` of `point`."""
    from shapely import wkb
    from shapely.geometry import Point

    e, n = point
    con = sqlite3.connect(f"file:{gpkg.as_posix()}?mode=ro", uri=True)
    try:
        rows = con.execute(
            "SELECT g.uuid, g.namlag, g.geom FROM gebaeude g JOIN rtree_gebaeude_geom r ON g.fid = r.id "
            "WHERE r.maxx >= ? AND r.minx <= ? AND r.maxy >= ? AND r.miny <= ? AND g.namlag IS NOT NULL AND g.namlag != ''",
            (e - radius, e + radius, n - radius, n + radius),
        ).fetchall()
    finally:
        con.close()
    centre = Point(e, n)
    for uuid, namlag, blob in rows:
        g = wkb.loads(gpkg_wkb(blob))
        if g.centroid.distance(centre) <= radius:
            yield uuid, namlag, g


def glb_footprints(path: Path):
    """Per mesh of a GLB (named by its node), the union of its triangles seen from above, in scene x, z."""
    import numpy as np
    from shapely.geometry import Polygon
    from shapely.ops import unary_union

    b = path.read_bytes()
    jlen = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + jlen])
    off = 20 + jlen
    blen = struct.unpack("<I", b[off:off + 4])[0]
    binary = b[off + 8:off + 8 + blen]
    ctype = {5125: np.uint32, 5123: np.uint16, 5121: np.uint8, 5126: np.float32}
    width = {"SCALAR": 1, "VEC3": 3}

    def read(i: int):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        start = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        n = a["count"] * width[a["type"]]
        arr = np.frombuffer(binary, dtype=ctype[a["componentType"]], count=n, offset=start)
        return arr.reshape(-1, width[a["type"]]) if a["type"] != "SCALAR" else arr

    out = {}
    for node in j["nodes"]:
        if "mesh" not in node:
            continue
        tris = []
        for prim in j["meshes"][node["mesh"]]["primitives"]:
            pos = read(prim["attributes"]["POSITION"])
            idx = read(prim["indices"]) if "indices" in prim else np.arange(len(pos))
            for k in range(0, len(idx) - 2, 3):
                p = [(float(pos[q][0]), float(pos[q][2])) for q in idx[k:k + 3]]
                t = Polygon(p)
                if t.area > 1e-4:
                    tris.append(t)
        if tris:
            out[node["name"]] = unary_union(tris).buffer(0)
    return out


def build(site: str, point: tuple[float, float], radius: float, gpkg: Path, model: Path) -> dict:
    from shapely.affinity import affine_transform

    e0, n0 = SITES[site]["origin"]
    meshes = glb_footprints(model)
    entries: dict[tuple[str, str, str | None], dict] = {}
    unmatched = 0
    feats = 0
    for uuid, namlag, g in footprints(gpkg, point, radius):
        feats += 1
        scene = affine_transform(g, [1, 0, 0, -1, -e0, n0])   # x = E - E0, z = -(N - N0)
        best, best_area = None, 0.0
        for mid, fp in meshes.items():
            if not fp.bounds or fp.bounds[0] > scene.bounds[2] or fp.bounds[2] < scene.bounds[0] or fp.bounds[1] > scene.bounds[3] or fp.bounds[3] < scene.bounds[1]:
                continue
            a = fp.intersection(scene).area
            if a > best_area:
                best, best_area = mid, a
        if best is None or best_area < min(20.0, 0.3 * scene.area):
            best = None
            unmatched += 1
        p = scene.representative_point()
        for street, number in split_address(namlag):
            key = (street, number, best)
            if key not in entries:
                entries[key] = {"a": f"{street} {number}", "s": street, "n": number, "x": round(p.x, 2), "z": round(p.y, 2), "b": best, "u": uuid}
    rows = sorted(entries.values(), key=lambda r: (r["s"], number_key(r["n"]), r["b"] or ""))
    return {
        "format": FORMAT,
        "site": site,
        "source": SOURCE,
        "licence": LICENCE,
        "point_epsg25833": [round(point[0], 4), round(point[1], 4)],
        "radius_m": radius,
        "frame": "scene metres: x = E - E0, z = -(N - N0), E0 N0 the site's origin (public/sites/README.md)",
        "made_by": "tools/site_addresses.py",
        "counts": {"footprints_with_address": feats, "footprints_without_building": unmatched, "addresses": len(rows), "with_building": sum(1 for r in rows if r["b"])},
        "addresses": rows,
    }


def build_index(gpkg: Path, out: Path, source: str = SOURCE, licence: str = LICENCE) -> dict:
    """The search index over all of Berlin (R29): one row per street and house number of every footprint with an
    address, with a point inside its footprint (EPSG:25833) and the folded street (`skey`, words run together) and
    number (`num`) the server's `site_search` matches by prefix (apps/studio/server/src/stc_studio/site.py)."""
    import shapely

    sys.path.insert(0, str(ROOT / "src"))
    from stc_studio.site import fold

    src = sqlite3.connect(f"file:{gpkg.as_posix()}?mode=ro", uri=True)
    rows = src.execute("SELECT uuid, namlag, geom FROM gebaeude WHERE namlag IS NOT NULL AND namlag != ''").fetchall()
    src.close()
    geoms = shapely.from_wkb([gpkg_wkb(b) for _, _, b in rows])
    pts = shapely.point_on_surface(geoms)
    xs, ys = shapely.get_x(pts), shapely.get_y(pts)
    tmp = out.with_suffix(".tmp")
    if tmp.exists():
        tmp.unlink()
    out.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(tmp)
    con.execute("CREATE TABLE addr (skey TEXT, num TEXT, label TEXT, street TEXT, number TEXT, e REAL, n REAL, uuid TEXT)")
    con.execute("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT)")
    n_rows, seen, fixed = 0, set(), 0
    batch = []
    for (uuid, namlag, _), x, y in zip(rows, xs, ys):
        if fix_text(namlag) != namlag:
            fixed += 1
        for street, number in split_address(namlag):
            key = (street, number, uuid)
            if key in seen:
                continue
            seen.add(key)
            batch.append((fold(street).replace(" ", ""), fold(number).replace(" ", ""), f"{street} {number}", street, number, round(float(x), 2), round(float(y), 2), uuid))
    con.executemany("INSERT INTO addr VALUES (?,?,?,?,?,?,?,?)", batch)
    n_rows = len(batch)
    con.execute("CREATE INDEX addr_key ON addr (skey, num)")
    meta = {"format": "stc-site-address-index@1", "source": source + f" ({gpkg.name})", "licence": licence, "footprints_with_address": str(len(rows)),
            "addresses": str(n_rows), "texts_repaired": str(fixed), "made_by": "tools/site_addresses.py --index"}
    con.executemany("INSERT INTO meta VALUES (?,?)", list(meta.items()))
    con.commit()
    con.execute("VACUUM")
    con.close()
    tmp.replace(out)
    meta["bytes"] = str(out.stat().st_size)
    return meta


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--site", default="berlin-demonstrator", choices=sorted(SITES))
    ap.add_argument("--point", nargs=2, type=float, metavar=("E", "N"), help="centre, EPSG:25833 (default: the site's origin)")
    ap.add_argument("--radius", type=float, help="metres (default: the site model's radius)")
    ap.add_argument("--gpkg", type=Path, help="default: ground/gebaeude.gpkg of the city's map data")
    ap.add_argument("--model", type=Path, help="the site model (default: apps/studio/web/public/sites/<site>/context.glb)")
    ap.add_argument("--out", type=Path, help="default: apps/studio/web/public/sites/<site>/addresses.json")
    ap.add_argument("--index", action="store_true", help="build the index of all of Berlin for the server's search instead")
    ap.add_argument("--city", default="berlin", help="with --index: the city (default berlin; stc_studio/cities.py)")
    a = ap.parse_args(argv)
    if a.index:
        sys.path.insert(0, str(ROOT / "src"))
        from stc_studio import cities, site
        try:
            city = cities.city(a.city)
        except ValueError as e:
            ap.error(str(e))
        out = a.out or site.index_of(city)
        gpkg = a.gpkg or site.gpkg_of(city)
        words = {} if city is cities.BERLIN else {"source": f"building footprints with addresses, {city.name['en']}", "licence": f"{city.credit}; {city.credit_osm}"}
        print(f"{out}: {build_index(gpkg, out, **words)}")
        return 0
    if a.city != "berlin":
        ap.error("--city goes with --index: a site's own address file is made for Berlin's site only")
    point = tuple(a.point) if a.point else SITES[a.site]["origin"]
    radius = a.radius or SITES[a.site]["radius"]
    model = a.model or ROOT / "apps/studio/web/public/sites" / a.site / "context.glb"
    out = a.out or ROOT / "apps/studio/web/public/sites" / a.site / "addresses.json"
    doc = build(a.site, point, radius, a.gpkg or GPKG, model)
    out.write_bytes((json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
    print(f"{out}: {doc['counts']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
