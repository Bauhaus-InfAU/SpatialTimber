"""Get the Berlin map data the Design Studio's site step reads, from the providers' own servers, and build what the
studio needs from it. The data is not in git and is not republished by this project; this script is how to get it.

    local\\envs\\stc\\Scripts\\python.exe setup\\fetch_berlin.py                 # everything, into local\\data\\berlin
    local\\envs\\stc\\Scripts\\python.exe setup\\fetch_berlin.py --steps lod2    # one step (or several, comma separated)
    local\\envs\\stc\\Scripts\\python.exe setup\\fetch_berlin.py --sample --data local\\scratch\\berlin_sample   # a 2 x 2 km test
    local\\envs\\stc\\Scripts\\python.exe setup\\fetch_berlin.py --preview <pack folder> --data local\\scratch\\berlin_preview_work
                                    # build the preview pack again: 1 x 1 km around the site, see "The preview pack" below

Steps, in order (each is resumable and skips what is already there):

    lod2       the 3D city model: 925 zipped CityGML tiles of 1 x 1 km  -> lod2/berlin_full/LoD2_<e>_<n>.zip   (1.8 GB)
    wfs        eleven ground layers, page by page                       -> raw/wfs/<layer>/page_NNNN.json
    osm        benches and playgrounds                                  -> raw/osm.json
    store      the ground store of the whole city (the studio's tool)   -> ground/berlin_ground.sqlite          (1.8 GB)
    buildings  the building footprints with addresses, as a GeoPackage  -> ground/gebaeude.gpkg                 (0.3 GB)
    index      the address index (the studio's tool)                    -> cache/addresses.sqlite
    stream     the streamed city of the 3D view (the studio's tool)     -> cache/stream/v1/<e>_<n>.bin          (0.5 GB)

Sources and their terms:

    Geoportal Berlin (Senatsverwaltung fuer Stadtentwicklung, Bauen und Wohnen Berlin): LoD2 building models from the
    feed https://gdi.berlin.de/data/a_lod2/atom/ and the layers of the WFS https://gdi.berlin.de/services/wfs/.
    Datenlizenz Deutschland Zero 2.0 (dl-de/zero-2.0, https://www.govdata.de/dl-de/zero-2-0).
    Courtesy credit: Geodaten (c) Geoportal Berlin.

    OpenStreetMap, through the Overpass API: benches and playgrounds. (c) OpenStreetMap contributors, ODbL 1.0.

The preview pack: the repository carries a small frozen copy of the same data for the 1 x 1 km square around the
demonstrator's site (apps/studio/server/data/berlin_preview), which the studio reads when the full data is not there.
`--preview <folder>` builds such a pack: it runs the steps for that square in the work folder given by `--data`
(without OpenStreetMap, whose licence asks for share-alike on redistribution), then writes into <folder> the ground
store, the address index, the streamed city cut to the square, and PREVIEW.json with date, extent, sources and
licence. It is built again only on purpose: the point of the pack is that everybody sees the same city.

The servers throttle bursts, so the script asks one thing at a time with a pause and waits longer after a failure.
The whole city takes several hours, most of it in the wfs step. `raw/` (the downloads the store and the GeoPackage
are built from) may be deleted afterwards. Run it from the environment local\\envs\\stc (it needs shapely, and the
studio's server code in apps/studio/server). Nothing here runs while the tools are in use: the tools never fetch.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import struct
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HUB = Path(__file__).resolve().parents[1]
STUDIO = HUB / "apps" / "studio" / "server"
UA = "spatialtimber-setup/1.0"

LOD2_FEED = "https://gdi.berlin.de/data/a_lod2/atom/0.atom"
WFS = "https://gdi.berlin.de/services/wfs/"
OVERPASS = "https://overpass-api.de/api/interpreter"
BBOX = (369000.0, 5799000.0, 416000.0, 5838000.0)             # the whole of Berlin, EPSG:25833
SAMPLE_BBOX = (392000.0, 5825000.0, 394000.0, 5827000.0)       # 2 x 2 km around the demonstrator's site
SITE = (392795.95, 5825964.65)                                 # the origin of the studio's site scene, EPSG:25833
PREVIEW_HALF_M = 500.0
PREVIEW_BBOX = (SITE[0] - PREVIEW_HALF_M, SITE[1] - PREVIEW_HALF_M, SITE[0] + PREVIEW_HALF_M, SITE[1] + PREVIEW_HALF_M)
LICENCE_BERLIN = "Datenlizenz Deutschland Zero 2.0 (dl-de/zero-2.0), https://www.govdata.de/dl-de/zero-2-0; courtesy credit: Geodaten (c) Geoportal Berlin"


def tiles_of(bb) -> set[str]:
    """The 1 x 1 km LoD2 tiles (named by their south-west corner in km) that meet a box."""
    return {f"{te}_{tn}" for te in range(int(bb[0] // 1000), int(bb[2] // 1000) + 1)
            for tn in range(int(bb[1] // 1000), int(bb[3] // 1000) + 1)}
PAGE = 10000
LAYERS = {   # name: (service, typename); the names are those of GROUPS in apps/studio/server/src/stc_studio/ground.py
    "gebaeude": ("alkis_gebaeude", "alkis_gebaeude:gebaeude"),
    "flurstuecke": ("alkis_flurstuecke", "alkis_flurstuecke:flurstuecke"),
    "fahrbahn": ("strassenbefahrung", "strassenbefahrung:cm_fahrbahn"),
    "gehweg": ("strassenbefahrung", "strassenbefahrung:cl_gehweg"),
    "radweg": ("strassenbefahrung", "strassenbefahrung:ch_radweg"),
    "parkflaeche": ("strassenbefahrung", "strassenbefahrung:ck_parkflaeche"),
    "gruenflaeche": ("strassenbefahrung", "strassenbefahrung:ce_gruenflaeche"),
    "gleiskoerper": ("strassenbefahrung", "strassenbefahrung:bz_gleiskoerper_strab"),
    "strassenabschnitte": ("detailnetz", "detailnetz:c_strassenabschnitte"),
    "strassenbaeume": ("baumbestand", "baumbestand:strassenbaeume"),
    "anlagenbaeume": ("baumbestand", "baumbestand:anlagenbaeume"),
}
STEPS = ("lod2", "wfs", "osm", "store", "buildings", "index", "stream")
# the columns of ground/gebaeude.gpkg after fid: the properties of the WFS layer alkis_gebaeude:gebaeude
GPKG_COLS = ("uuid", "gfk", "bezgfk", "ofl", "bezofl", "aog", "aug", "hoh", "bat", "bezbat", "nam", "baw", "bezbaw",
             "zus", "bezzus", "gkn", "des", "bezdes", "lag", "namlag", "hnr", "pnr", "lnr", "bezeich", "shape_area")


def say(*a) -> None:
    print(*a, flush=True)


def get(url: str, data: bytes | None = None, timeout: float = 300) -> bytes:
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def patient(what: str, fn, check, wait_s: float):
    """`fn()` up to five times, waiting longer after each failure; `check(body)` raises on a broken answer."""
    for attempt in range(1, 6):
        try:
            body = fn()
            return body, check(body)
        except Exception as e:  # noqa: BLE001  (throttled, timed out, broken answer: wait longer, try again)
            if attempt == 5:
                raise
            w = wait_s * attempt
            say(f"{what}: attempt {attempt} failed ({type(e).__name__}: {e}); waiting {w:.0f} s")
            time.sleep(w)


def put(path: Path, body: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(body)
    tmp.replace(path)


# ---------------------------------------------------------------------------------------------------------- lod2

def step_lod2(data: Path, ext: dict | None) -> None:
    out = data / "lod2" / "berlin_full"
    feed = get(LOD2_FEED).decode("utf-8", "replace")
    urls = sorted(set(re.findall(r'href="([^"]+/LoD2_\d+_\d+\.zip)"', feed)))
    if not urls:
        raise SystemExit(f"lod2: no tiles named in {LOD2_FEED}; the feed's form has changed")
    if ext:
        want = tiles_of(ext["bbox"])
        urls = [u for u in urls if re.search(r"LoD2_(\d+_\d+)\.zip", u).group(1) in want]
    say(f"lod2: {len(urls)} tiles named by the feed")
    have = 0
    for i, u in enumerate(urls, 1):
        f = out / u.rsplit("/", 1)[1]
        if f.exists() and f.stat().st_size > 0:
            have += 1
            continue

        def zip_check(body: bytes) -> int:
            if body[:2] != b"PK":
                raise ValueError("not a zip file")
            return len(body)
        body, n = patient(f.name, lambda u=u: get(u), zip_check, 20)
        put(f, body)
        say(f"lod2 {i}/{len(urls)}: {f.name}, {n / 1e6:.1f} MB")
        time.sleep(0.3)
    say(f"lod2: done, {len(urls)} tiles in {out} ({have} were already there)")


# ----------------------------------------------------------------------------------------------------------- wfs

def step_wfs(data: Path, ext: dict | None) -> None:
    bb = ext["bbox"] if ext else BBOX
    box = ",".join(f"{v:.0f}" for v in bb) + ",EPSG:25833"
    for name, (svc, tn) in LAYERS.items():
        d = data / "raw" / "wfs" / name
        if (d / "DONE").exists():
            say(f"wfs {name}: already done")
            continue
        start = 0
        while True:
            f = d / f"page_{start // PAGE:04d}.json"
            if f.exists():
                n = len(json.loads(f.read_text(encoding="utf-8"))["features"])
            else:
                url = (f"{WFS}{svc}?service=WFS&version=2.0.0&request=GetFeature&typeNames={tn}&srsName=EPSG:25833"
                       f"&bbox={box}&outputFormat=application/json&count={PAGE}&startIndex={start}")

                def page_check(body: bytes) -> int:
                    doc = json.loads(body)
                    if not isinstance(doc, dict) or "features" not in doc:
                        raise ValueError("not a FeatureCollection")
                    return len(doc["features"])
                body, n = patient(f"wfs {name} page {start // PAGE}", lambda url=url: get(url, timeout=180), page_check, 30)
                put(f, body)
                say(f"wfs {name} page {start // PAGE}: {n} features, {len(body) / 1e6:.1f} MB")
                time.sleep(2.0)
            if n < PAGE:
                d.mkdir(parents=True, exist_ok=True)
                (d / "DONE").write_text(f"{start + n}\n", encoding="utf-8")
                say(f"wfs {name}: done, {start + n} features")
                break
            start += PAGE


# ----------------------------------------------------------------------------------------------------------- osm

def step_osm(data: Path, ext: dict | None) -> None:
    out = data / "raw" / "osm.json"
    if out.exists():
        say("osm: already done")
        return
    if ext and not ext["osm"]:
        put(out, json.dumps({"version": 0.6, "osm3s": {"timestamp_osm_base": None}, "elements": []}).encode("utf-8"))
        say("osm: left out on purpose, an empty answer written")
        return
    sys.path.insert(0, str(STUDIO / "src"))
    from stc_studio import ground as G   # latlon_of: EPSG:25833 to degrees, the studio's own conversion

    bb0, n_side = (ext["bbox"], 1) if ext else (BBOX, 4)   # one query for the whole city is refused: 4 x 4 parts
    tiles = data / "raw" / "osm_tiles"
    dx, dy = (bb0[2] - bb0[0]) / n_side, (bb0[3] - bb0[1]) / n_side
    for i in range(n_side):
        for j in range(n_side):
            f = tiles / f"tile_{i}_{j}.json"
            if f.exists():
                continue
            bb = (bb0[0] + i * dx, bb0[1] + j * dy, bb0[0] + (i + 1) * dx, bb0[1] + (j + 1) * dy)
            corners = [G.latlon_of(e, n) for e in (bb[0], bb[2]) for n in (bb[1], bb[3])]
            b = (f"{min(c[0] for c in corners):.6f},{min(c[1] for c in corners):.6f},"
                 f"{max(c[0] for c in corners):.6f},{max(c[1] for c in corners):.6f}")
            q = f'[out:json][timeout:180];(node["amenity"="bench"]({b});way["leisure"="playground"]({b}););out geom;'
            post = urllib.parse.urlencode({"data": q}).encode("utf-8")

            def osm_check(body: bytes) -> int:
                doc = json.loads(body)
                if not isinstance(doc.get("elements"), list):
                    raise ValueError("no elements")
                return len(doc["elements"])
            body, n = patient(f"osm part {i},{j}", lambda post=post: get(OVERPASS, post), osm_check, 30)
            put(f, body)
            say(f"osm part {i},{j}: {n} elements")
            time.sleep(10)
    seen, elements, base = set(), [], None
    for f in sorted(tiles.glob("tile_*.json")):
        doc = json.loads(f.read_text(encoding="utf-8"))
        base = base or doc.get("osm3s", {}).get("timestamp_osm_base")
        for el in doc["elements"]:
            k = (el.get("type"), el.get("id"))
            if k not in seen:
                seen.add(k)
                elements.append(el)
    merged = {"version": 0.6, "osm3s": {"timestamp_osm_base": base}, "elements": elements}
    put(out, json.dumps(merged, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    say(f"osm: done, {len(elements)} elements, data of {base}")


# ---------------------------------------------------------------------------------------- the studio's own tools

def run_tool(data: Path, args: list[str]) -> None:
    env = dict(os.environ, STC_BERLIN_DATA=str(data), PYTHONUTF8="1")
    say("run:", " ".join(args))
    r = subprocess.run([sys.executable, *args], cwd=str(STUDIO), env=env)
    if r.returncode != 0:
        raise SystemExit(f"{args[0]} ended with code {r.returncode}")


def step_store(data: Path, ext: dict | None) -> None:
    out = data / "ground" / "berlin_ground.sqlite"
    if out.exists():
        say(f"store: {out} is there already")
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    run_tool(data, ["tools/ground_store.py", str(data / "raw" / "wfs"), str(data / "raw" / "osm.json"), str(out)])


def step_index(data: Path, ext: dict | None) -> None:
    out = data / "cache" / "addresses.sqlite"
    if out.exists():
        say(f"index: {out} is there already")
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    run_tool(data, ["tools/site_addresses.py", "--index", "--gpkg", str(data / "ground" / "gebaeude.gpkg"), "--out", str(out)])


def step_stream(data: Path, ext: dict | None) -> None:
    run_tool(data, ["tools/site_stream.py", "--all", "--workers", str(max(1, min(12, (os.cpu_count() or 4) - 2)))])


# ----------------------------------------------------------------------------------------------------- buildings

def step_buildings(data: Path, ext: dict | None) -> None:
    """ground/gebaeude.gpkg: the WFS layer alkis_gebaeude:gebaeude as a GeoPackage, table `gebaeude` with the
    R*Tree `rtree_gebaeude_geom`, which is what the studio's site and address code read."""
    out = data / "ground" / "gebaeude.gpkg"
    if out.exists():
        say(f"buildings: {out} is there already")
        return
    d = data / "raw" / "wfs" / "gebaeude"
    if not (d / "DONE").exists():
        raise SystemExit("buildings: the wfs step has not finished the layer gebaeude")
    from shapely.geometry import shape

    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    if tmp.exists():
        tmp.unlink()
    con = sqlite3.connect(tmp)
    con.executescript(f"""
        PRAGMA application_id = 1196444487;
        PRAGMA user_version = 10300;
        CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY, organization TEXT NOT NULL,
            organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, description TEXT);
        INSERT INTO gpkg_spatial_ref_sys VALUES ('Undefined Cartesian SRS', -1, 'NONE', -1, 'undefined', NULL);
        INSERT INTO gpkg_spatial_ref_sys VALUES ('Undefined geographic SRS', 0, 'NONE', 0, 'undefined', NULL);
        INSERT INTO gpkg_spatial_ref_sys VALUES ('WGS 84 geodetic', 4326, 'EPSG', 4326, 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]', NULL);
        INSERT INTO gpkg_spatial_ref_sys VALUES ('ETRS89 / UTM zone 33N', 25833, 'EPSG', 25833, 'PROJCS["ETRS89 / UTM zone 33N",GEOGCS["ETRS89",DATUM["European_Terrestrial_Reference_System_1989",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",15],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",0],UNIT["metre",1]]', NULL);
        CREATE TABLE gpkg_contents (table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE,
            description TEXT DEFAULT '', last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, srs_id INTEGER);
        CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL, geometry_type_name TEXT NOT NULL,
            srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL, PRIMARY KEY (table_name, column_name));
        CREATE TABLE gebaeude (fid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, {", ".join(GPKG_COLS)}, geom BLOB);
        CREATE VIRTUAL TABLE rtree_gebaeude_geom USING rtree(id, minx, maxx, miny, maxy);
    """)
    head = b"GP" + bytes([0, 1]) + struct.pack("<i", 25833)   # version 0, little endian, no envelope, EPSG:25833
    seen: set[str] = set()
    box = [float("inf"), float("inf"), float("-inf"), float("-inf")]
    fid = 0
    for page in sorted(d.glob("page_*.json")):
        rows, boxes = [], []
        for f in json.loads(page.read_text(encoding="utf-8"))["features"]:
            key = str(f.get("id"))
            if key in seen or not f.get("geometry"):
                continue
            seen.add(key)
            g = shape(f["geometry"])
            if g.is_empty:
                continue
            fid += 1
            x0, y0, x1, y1 = g.bounds
            box = [min(box[0], x0), min(box[1], y0), max(box[2], x1), max(box[3], y1)]
            p = f.get("properties") or {}
            rows.append((fid, *[p.get(c) for c in GPKG_COLS], head + g.wkb))
            boxes.append((fid, x0, x1, y0, y1))
        con.executemany(f"INSERT INTO gebaeude VALUES ({','.join('?' * (len(GPKG_COLS) + 2))})", rows)
        con.executemany("INSERT INTO rtree_gebaeude_geom VALUES (?,?,?,?,?)", boxes)
        con.commit()
    con.execute("INSERT INTO gpkg_contents (table_name, data_type, identifier, description, min_x, min_y, max_x, max_y, srs_id) "
                "VALUES ('gebaeude', 'features', 'gebaeude', ?, ?, ?, ?, ?, 25833)",
                ("ALKIS building footprints with addresses, Geoportal Berlin WFS alkis_gebaeude:gebaeude, dl-de/zero-2.0", *box))
    con.execute("INSERT INTO gpkg_geometry_columns VALUES ('gebaeude', 'geom', 'MULTIPOLYGON', 25833, 0, 0)")
    con.commit()
    con.close()
    tmp.replace(out)
    say(f"buildings: done, {fid} footprints in {out}")


# ------------------------------------------------------------------------------------------------- preview pack

def write_preview(data: Path, pack: Path, ext: dict) -> None:
    """The pack the repository carries: what the studio reads, for the extent only. `data` is the finished work folder."""
    import shutil

    if pack.exists() and any(pack.iterdir()):
        raise SystemExit(f"preview: {pack} is not empty. A pack is never overwritten: move the old one away first.")
    sys.path.insert(0, str(STUDIO / "src"))
    from stc_studio import site_stream as T

    box = ext["bbox"]
    files = []
    for rel in ("ground/berlin_ground.sqlite", "cache/addresses.sqlite"):
        dst = pack / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(data / rel, dst)
        files.append(rel)
    src_dir = T.stream_dir()                       # of the work folder: STC_BERLIN_DATA is set to it in main()
    dst_dir = pack / src_dir.relative_to(data)
    buildings = 0
    for src in sorted(src_dir.glob("*.bin")):
        r = T.clip_tile(src, dst_dir, box)
        buildings += int(r.get("buildings", 0))
        if not r.get("buildings"):
            (dst_dir / src.name).unlink(missing_ok=True)   # a tile with nothing in the square is not carried
        else:
            files.append((dst_dir / src.name).relative_to(pack).as_posix())
    con = sqlite3.connect(f"file:{(pack / 'ground' / 'berlin_ground.sqlite').as_posix()}?mode=ro", uri=True)
    meta = dict(con.execute("SELECT key, value FROM meta").fetchall())
    con.close()
    doc = {
        "format": "stc-berlin-preview@1",
        "what": "A frozen copy of the Berlin map data for the square around the demonstrator's site. The studio reads it when the full data is not on the computer; setup/README.md says how to get all of Berlin.",
        "built": time.strftime("%Y-%m-%d"),
        "crs": "EPSG:25833",
        "centre": list(SITE),
        "extent": list(box),
        "sources": [
            "3D building models LoD2, Geoportal Berlin, https://gdi.berlin.de/data/a_lod2/atom/",
            "Ground layers (ALKIS buildings and plots, street survey, street network, trees), Geoportal Berlin WFS, https://gdi.berlin.de/services/wfs/",
        ],
        "licence": LICENCE_BERLIN,
        "not_included": "OpenStreetMap benches and playgrounds (the full data has them)",
        "counts": {"stream_buildings": buildings, "ground": json.loads(meta.get("counts", "{}"))},
        "files": {f: (pack / f).stat().st_size for f in sorted(files)},
        "made_by": "setup/fetch_berlin.py --preview",
    }
    put(pack / "PREVIEW.json", (json.dumps(doc, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    total = sum(doc["files"].values())
    say(f"preview: {len(files)} files, {total / 1e6:.2f} MB, {buildings} buildings in the streamed city, in {pack}")


RUN = {"lod2": step_lod2, "wfs": step_wfs, "osm": step_osm, "store": step_store, "buildings": step_buildings,
       "index": step_index, "stream": step_stream}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Get the Berlin map data from the providers and build what the studio reads.")
    ap.add_argument("--data", type=Path, help="the Berlin data folder (default: STC_BERLIN_DATA, else local/data/berlin of this repository)")
    ap.add_argument("--steps", default=",".join(STEPS), help="comma separated, of: " + ", ".join(STEPS))
    ap.add_argument("--sample", action="store_true", help="a 2 x 2 km test around the demonstrator's site; needs --data, never the real folder")
    ap.add_argument("--preview", type=Path, metavar="PACK", help="build the preview pack (1 x 1 km around the site) into this empty folder; needs --data as the work folder")
    a = ap.parse_args(argv)
    steps = [s.strip() for s in a.steps.split(",") if s.strip()]
    bad = [s for s in steps if s not in RUN]
    if bad:
        ap.error(f"unknown steps: {', '.join(bad)}")
    if (a.sample or a.preview) and not a.data:
        ap.error("--sample and --preview need --data, so that they never land in the real data folder")
    if a.sample and a.preview:
        ap.error("--sample or --preview, not both")
    ext = {"bbox": SAMPLE_BBOX, "osm": True} if a.sample else {"bbox": PREVIEW_BBOX, "osm": False} if a.preview else None
    data = (a.data or Path(os.environ.get("STC_BERLIN_DATA") or HUB / "local" / "data" / "berlin")).resolve()
    os.environ["STC_BERLIN_DATA"] = str(data)      # the studio's code, imported below, reads its folder from this
    say(f"Berlin data folder: {data}" + ("  (sample: 2 x 2 km)" if a.sample else "  (work folder of the preview pack)" if a.preview else ""))
    t0 = time.time()
    for s in STEPS:
        if s in steps:
            say(f"--- {s}")
            RUN[s](data, ext)
    if a.preview:
        say("--- preview")
        write_preview(data, a.preview.resolve(), ext)
    say(f"finished in {(time.time() - t0) / 60:.1f} min")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
