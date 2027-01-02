"""T031: the local ground store of a whole city, read by `apps/studio/server/src/stc_studio/ground.py` (`local_group`).

One SQLite file: `features(id, layer, json)` with the R*Tree `features_box(id, minx, maxx, miny, maxy)` in metres of the
city's UTM zone (Berlin EPSG:25833, Munich EPSG:25832: `stc_studio/cities.py`), and `meta(key, value)` (format, source, date, licence, counts). `json` is one GeoJSON feature as the WFS gave
it, reduced to the properties `ground.build_group` reads, or one Overpass element (`out geom`). A feature id seen twice
in a layer is kept once and counted (a check of the WFS paging).

Build it from the downloads (`scratch/T031/fetch_wfs.py`: one folder of GeoJSON pages per WFS layer with a `DONE`
file; `scratch/T031/fetch_osm.py`: one Overpass answer):

    python tools/ground_store.py [--city berlin] <wfs_dir> <osm_file.json> <out.sqlite>

Another city (`--city munich`) has the same layers under the same names, each a folder of GeoJSON pages in the city's own
coordinates with a `DONE` file. A layer its data does not have has no folder: it stays empty and is named in the output.
`--osm-layers` names those of its layers that were made from OpenStreetMap, for the credit (`meta` `osm_layers`).

Licences: Berlin, Geodaten (c) Geoportal Berlin, dl-de/zero-2.0; benches and playgrounds (c) OpenStreetMap contributors,
ODbL. Munich: the credits of `stc_studio/cities.py`.
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))

from stc_studio import cities as C  # noqa: E402
from stc_studio import ground as G  # noqa: E402

TREE_PROPS = ("kronedurch", "baumhoehe", "art_bot", "art_dtsch", "art_gruppe", "gattung")
KEEP = {   # the properties build_group reads, per WFS layer name of ground.GROUPS
    "gebaeude": (),
    "flurstuecke": ("zae", "nen", "afl"),
    "fahrbahn": (), "gehweg": (), "radweg": (), "parkflaeche": (), "gruenflaeche": (), "gleiskoerper": (),
    "strassenabschnitte": ("strassenname",),
    "strassenbaeume": TREE_PROPS,
    "anlagenbaeume": TREE_PROPS,
}
assert set(KEEP) == {n for g in G.GROUPS.values() for n, _, _ in g}, "KEEP must name every WFS layer of ground.GROUPS"


def _coords(geom: dict) -> list:
    c, t = geom["coordinates"], geom["type"]
    if t == "Point":
        return [c]
    if t in ("LineString", "MultiPoint"):
        return c
    if t in ("Polygon", "MultiLineString"):
        return [p for r in c for p in r]
    if t == "MultiPolygon":
        return [p for poly in c for r in poly for p in r]
    raise ValueError(f"geometry type {t}")


def _box(pts) -> tuple[float, float, float, float]:
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return min(xs), max(xs), min(ys), max(ys)


def build(out: Path, layers, osm_elements, meta_extra: dict | None = None, log=print, city: C.City = C.BERLIN, osm_layers=()) -> dict:
    """Write the store to `out`. `layers`: (layer name, iterable of GeoJSON features) pairs, one per name of KEEP;
    `osm_elements`: the Overpass elements; `osm_layers`: the names among `layers` that were made from OpenStreetMap too.
    Returns the meta written."""
    out = Path(out)
    tmp = out.with_name(out.name + ".building")
    if tmp.exists():
        tmp.unlink()
    con = sqlite3.connect(tmp)
    con.executescript("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;"
                      "CREATE TABLE features(id INTEGER PRIMARY KEY, layer TEXT NOT NULL, json TEXT NOT NULL);"
                      "CREATE VIRTUAL TABLE features_box USING rtree(id, minx, maxx, miny, maxy);"
                      "CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);")
    counts: dict[str, int] = {}
    dups: dict[str, int] = {}
    nogeom: dict[str, int] = {}
    fid = 0
    t0 = time.time()
    done = set()
    for layer, feats in layers:
        keep = KEEP[layer]
        seen: set = set()
        rows, boxes = [], []
        n = 0
        for f in feats:
            key = f.get("id")
            if key is not None:
                if key in seen:
                    dups[layer] = dups.get(layer, 0) + 1
                    continue
                seen.add(key)
            g = f.get("geometry")
            if not g:
                nogeom[layer] = nogeom.get(layer, 0) + 1
                continue
            props = f.get("properties") or {}
            slim = {"type": "Feature", "geometry": g, "properties": {k: props[k] for k in keep if k in props}}
            fid += 1
            rows.append((fid, layer, json.dumps(slim, separators=(",", ":"), ensure_ascii=False)))
            boxes.append((fid, *_box(_coords(g))))
            n += 1
            if len(rows) >= 20000:
                con.executemany("INSERT INTO features VALUES (?,?,?)", rows)
                con.executemany("INSERT INTO features_box VALUES (?,?,?,?,?)", boxes)
                rows, boxes = [], []
        con.executemany("INSERT INTO features VALUES (?,?,?)", rows)
        con.executemany("INSERT INTO features_box VALUES (?,?,?,?,?)", boxes)
        counts[layer] = n
        done.add(layer)
        log(f"{layer}: {n} features, {dups.get(layer, 0)} duplicates, {nogeom.get(layer, 0)} without geometry, {time.time() - t0:.0f} s")
    if done != set(KEEP):
        raise ValueError(f"layers missing from the store: {sorted(set(KEEP) - done)}")
    rows, boxes, n = [], [], 0
    for el in osm_elements:
        if el.get("type") == "node" and "lat" in el:
            pts = [C.utm_of(el["lat"], el["lon"], city.zone)]
        elif el.get("type") == "way" and el.get("geometry"):
            pts = [C.utm_of(q["lat"], q["lon"], city.zone) for q in el["geometry"] if q]
        else:
            continue
        if not pts:
            continue
        fid += 1
        rows.append((fid, "osm", json.dumps(el, separators=(",", ":"), ensure_ascii=False)))
        boxes.append((fid, *_box(pts)))
        n += 1
    con.executemany("INSERT INTO features VALUES (?,?,?)", rows)
    con.executemany("INSERT INTO features_box VALUES (?,?,?,?,?)", boxes)
    counts["osm"] = n
    log(f"osm: {n} elements")
    con.execute("CREATE INDEX features_layer ON features(layer)")
    # the licence names ODbL only when OpenStreetMap rows are in (the preview pack has none, 2026-12-15)
    meta = {"format": G.STORE_FORMAT, "built": time.strftime("%Y-%m-%dT%H:%M:%S"), "crs": f"EPSG:{city.epsg}",
            "licence": f"{city.credit}; {city.credit_osm}" if counts["osm"] or osm_layers else city.credit, "counts": counts, "duplicates": dups, "without_geometry": nogeom,
            **({"osm_layers": sorted(osm_layers)} if osm_layers else {}), **(meta_extra or {})}
    con.executemany("INSERT INTO meta VALUES (?,?)", [(k, json.dumps(v, ensure_ascii=False)) for k, v in meta.items()])
    con.commit()
    con.execute("VACUUM")
    con.close()
    tmp.replace(out)
    return meta


def _pages(d: Path):
    if not (d / "DONE").exists():
        raise SystemExit(f"{d.name}: download not complete (no DONE file)")
    for page in sorted(d.glob("page_*.json")):
        yield from json.loads(page.read_text(encoding="utf-8"))["features"]


def _pages_of(wfs: Path, name: str, city: C.City):
    """A layer's features. Berlin has every layer; another city's layer without a folder is one its data lacks."""
    if city is not C.BERLIN and not (wfs / name).is_dir():
        print(f"{name}: no folder, the layer stays empty")
        return iter(())
    return _pages(wfs / name)


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--city", default=C.BERLIN.id, choices=sorted(C.CITIES), help="the city (default berlin)")
    ap.add_argument("--osm-layers", nargs="*", default=[], choices=sorted(KEEP), metavar="LAYER", help="the layers made from OpenStreetMap (not Berlin)")
    ap.add_argument("wfs_dir", type=Path)
    ap.add_argument("osm_file", type=Path)
    ap.add_argument("out", type=Path)
    a = ap.parse_args(argv)
    city = C.city(a.city)
    wfs, osm, out = a.wfs_dir, a.osm_file, a.out
    doc = json.loads(osm.read_text(encoding="utf-8"))
    t0 = time.time()
    meta = build(out, ((name, _pages_of(wfs, name, city)) for name in KEEP), doc["elements"],
                 {"wfs": f"https://gdi.berlin.de/services/wfs/ ({wfs.name})" if city is C.BERLIN else wfs.name,
                  "osm_base": doc.get("osm3s", {}).get("timestamp_osm_base")}, city=city, osm_layers=a.osm_layers)
    print(json.dumps(meta, indent=1, ensure_ascii=False))
    print(f"{out}: {out.stat().st_size / 1e6:.0f} MB, {time.time() - t0:.0f} s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
