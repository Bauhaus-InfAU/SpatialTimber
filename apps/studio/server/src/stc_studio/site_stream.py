"""The whole Berlin city model streamed around the 3D view (H354; IN119, IN123): the 925 LoD2 tiles of 1 x 1 km
(Geoportal Berlin, dl-de/zero-2.0; zipped CityGML in `lod2/berlin_full` of the Berlin data, read only) are
turned once into a compact binary form kept in `cache/stream/v1/` of the Berlin data, which the page loads cell by
cell around the point the view looks at (apps/studio/web/src/site/stream.ts).

- A tile is cut into 4 x 4 cells of 250 m; a building belongs to the cell of its centre (the mean of its wall and roof
  corners). Each cell comes in two levels: 0, the LoD2 walls and roofs as they are (ground and closure faces are not
  drawn); 1, the footprint extruded to the building's mean roof height (the ring of the view, where the fog thins it).
- Every building stands on the flat ground: y = Z - its lowest wall or roof corner (the relief of the city would make
  buildings float or sink over the flat ground of the 3D view).
- Geometry and material are apart (H356): per cell one triangle list, and the edges as two line lists (eaves, where a
  wall meets a roof or the ground, the outline seen from above; and inner edges, ridges and corners), with H356's rule of
  `edgesOf` (ground3d.ts): two faces turned by more than 24 degrees meet in an edge, an open border is an edge.

The file of a tile (`<te>_<tn>.bin`, little-endian): b"BZT1", u32 version, i32 te, i32 tn, u32 n (32), then n entries
(u32 offset, u32 length) for level l and cell c = j * 4 + i at l * 16 + c (i east, j north), then the cells. A cell (served
as it is, `cell_parse` reads it back):

    b"BZC1", u8 level, u8 wide (indices are u32), u16 0, f32 ox, f32 oz, f32 q,
    u32 buildings, vertices, triangles, eave lines, inner lines, id bytes, u32 0          (48 bytes)
    i16 positions [3 x vertices] (x, y, z) times q, from the cell's centre (ox, 0, oz)  (padded to 4 bytes)
    u16 or u32 triangles [3 x triangles], eaves [2 x eave lines], inners [2 x inner lines] (each padded to 4 bytes)
    f32 per building: centre x, centre z, top y, foot Z (its lowest corner above sea level, NHN); u32 per building: first triangle, triangles, first eave, eaves,
    first inner, inners (the ranges the page blanks when the building is drawn as a mesh of its own)
    the buildings' gml:id, UTF-8, joined by a line feed

Routes: `site_stream_index` (the tiles on disk, which are built, the cell size, the levels), `site_ground_cached` (the
2D map's ground of a box, ground.py, from the cache only; a box not there is fetched in the background) and `site_cells?k=` (a batch
of cells "te_tn_c_l", comma separated: b"BZB1", u32 n, n x (u32 status, u32 length), then the cells, each padded to 4
bytes; status 0 ready (length 0: an empty cell), 1 being built (asked again later), 2 no tile there). A tile not built
yet is built by one background thread, never while the request holds the app's lock.

Another city than Berlin (`cities.py`; `city=` of the three routes) has the same files in its own folder, its coordinates in
its own UTM zone and its cells in its own scene's metres; the format says nothing of the city. What is kept in memory (the
tiles on disk, the index, the tiles and boxes being made) is kept per city.
"""
from __future__ import annotations

import json
import math
import re
import struct
import threading
import time
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from . import cities as C
from . import site as S

PREFIX = S.PREFIX
VERSION = 1
CELL = 250.0                  # metres
PER = 4                       # cells along a tile's edge (1000 / CELL)
LEVELS = 2
CREASE_DEG = 24.0             # ground3d.ts edgesOf
SIMPLIFY_M = 0.25             # level 1: the footprint's outline simplified by this much
GML, BLDG = S.GML, S.BLDG
_DRAWN = {"WallSurface", "RoofSurface"}
_EDGED = {"WallSurface", "RoofSurface", "GroundSurface"}

try:   # the C triangulator when it is installed (the batch); else shapely's constrained Delaunay (same triangles' area)
    import mapbox_earcut as _earcut   # type: ignore
except Exception:   # noqa: BLE001
    _earcut = None
try:   # lxml reads a tile about twice as fast when it is installed (the batch); else the standard library
    from lxml import etree as _lx   # type: ignore
except Exception:   # noqa: BLE001
    _lx = None


def stream_dir(city: C.City = C.BERLIN) -> Path:
    return S.cache_of(city) / "stream" / f"v{VERSION}"


def tile_path(te: int, tn: int, city: C.City = C.BERLIN) -> Path:
    return stream_dir(city) / f"{te}_{tn}.bin"


def tiles_on_disk(lod2_dir: Path | None = None, city: C.City = C.BERLIN) -> list[tuple[int, int]]:
    """The tiles of the city model on disk, (te, tn) in km of the city's UTM zone."""
    d = lod2_dir or S.lod2_of(city)
    out = []
    if d.is_dir():
        for p in d.iterdir():
            m = re.fullmatch(r"LoD2_(\d+)_(\d+)\.zip", p.name)
            if m:
                out.append((int(m.group(1)), int(m.group(2))))
    return sorted(out)


# ── reading a tile ──────────────────────────────────────────────────────────────────────────────────────────────────

def _ring(el) -> list[tuple[float, float, float]]:
    pl = el.find(f"{GML}posList")
    if pl is not None and pl.text:
        v = [float(t) for t in pl.text.split()]
        pts = [(v[i], v[i + 1], v[i + 2]) for i in range(0, len(v) - 2, 3)]
    else:
        pts = []
        for p in el.iter(f"{GML}pos"):
            v = [float(t) for t in (p.text or "").split()]
            if len(v) >= 3:
                pts.append((v[0], v[1], v[2]))
    if len(pts) >= 2 and pts[0] == pts[-1]:
        pts = pts[:-1]
    return pts


def _polygons(surface) -> list[tuple[list, list]]:
    out = []
    for poly in surface.iter(f"{GML}Polygon"):
        ext = poly.find(f"{GML}exterior/{GML}LinearRing")
        if ext is None:
            continue
        outer = _ring(ext)
        if len(outer) < 3:
            continue
        holes = [h for h in (_ring(r) for r in poly.findall(f"{GML}interior/{GML}LinearRing")) if len(h) >= 3]
        out.append((outer, holes))
    return out


def read_buildings(zip_path: Path) -> list[dict]:
    """The buildings of a tile: gml:id and their faces by kind (Wall, Roof, Ground, Closure), each face its outer ring
    and holes in the city's UTM zone with Z."""
    out = []
    with zipfile.ZipFile(zip_path) as zf:
        for name in [x for x in zf.namelist() if x.lower().endswith((".xml", ".gml"))]:
            with zf.open(name) as f:
                events = _lx.iterparse(f, tag=BLDG + "Building") if _lx is not None else ET.iterparse(f)
                for _, el in events:
                    if el.tag != BLDG + "Building":
                        continue
                    gid = el.get(GML + "id")
                    faces: list[tuple[str, list, list]] = []
                    for s in el.iter():
                        t = s.tag
                        if isinstance(t, str) and t.startswith(BLDG) and t.endswith("Surface") and not t.endswith("MultiSurface"):
                            kind = t[len(BLDG):]
                            faces += [(kind, o, h) for o, h in _polygons(s)]
                    if not faces:   # a building without themed faces: every polygon, as walls and roofs by slope
                        for o, h in _polygons(el):
                            faces.append(("RoofSurface" if abs(_normal(o)[2]) >= 0.3 else "WallSurface", o, h))
                    el.clear()
                    if gid and faces:
                        out.append({"id": gid, "faces": faces})
    return out


def _normal(ring) -> tuple[float, float, float]:
    """Newell's normal of a ring, unit length (0, 0, 0 for a degenerate one)."""
    nx = ny = nz = 0.0
    m = len(ring)
    for i in range(m):
        a, b = ring[i], ring[(i + 1) % m]
        nx += (a[1] - b[1]) * (a[2] + b[2])
        ny += (a[2] - b[2]) * (a[0] + b[0])
        nz += (a[0] - b[0]) * (a[1] + b[1])
    ln = math.sqrt(nx * nx + ny * ny + nz * nz)
    return (nx / ln, ny / ln, nz / ln) if ln > 1e-12 else (0.0, 0.0, 0.0)


def triangulate(rings2d: list[list[tuple[float, float]]]) -> list[tuple[int, int, int]]:
    """Triangles of a planar polygon (the outer ring, then its holes, in 2D) as indices into the rings run together, each
    counter-clockwise, so a face looks the way its ring did: the page finds a roof by the faces that look up. (The C
    triangulator gives them so; shapely's came clockwise, and no building of a tile built without the C one could be used.)"""
    if _earcut is not None:
        flat = np.array([p for r in rings2d for p in r], dtype=np.float64).reshape(-1, 2)
        ends = np.cumsum([len(r) for r in rings2d]).astype(np.uint32)
        idx = _earcut.triangulate_float64(flat, ends)
        return [(int(idx[k]), int(idx[k + 1]), int(idx[k + 2])) for k in range(0, len(idx), 3)]
    if len(rings2d) == 1 and len(rings2d[0]) == 3:
        return [(0, 1, 2)]
    import shapely
    from shapely.geometry import Polygon
    pts = [p for r in rings2d for p in r]
    look = {}
    for k, p in enumerate(pts):
        look.setdefault((round(p[0], 6), round(p[1], 6)), k)
    try:
        poly = Polygon(rings2d[0], rings2d[1:])
        if not poly.is_valid:
            poly = Polygon(rings2d[0])
        tris = shapely.constrained_delaunay_triangles(poly)
    except Exception:   # noqa: BLE001
        return []
    out = []
    for t in getattr(tris, "geoms", []):
        c = list(t.exterior.coords)[:3]
        ks = [look.get((round(p[0], 6), round(p[1], 6))) for p in c]
        if None not in ks and len(set(ks)) == 3:
            a, b, c = (pts[k] for k in ks)
            ccw = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) > 0
            out.append(tuple(ks) if ccw else (ks[0], ks[2], ks[1]))
    return out


def _project(ring, n) -> list[tuple[float, float]]:
    """A ring in the plane of its normal: the axis the normal is most along is dropped, orientation kept."""
    ax = max(range(3), key=lambda k: abs(n[k]))
    if ax == 2:
        return [(p[0], p[1]) for p in ring] if n[2] >= 0 else [(p[1], p[0]) for p in ring]
    if ax == 1:
        return [(p[2], p[0]) for p in ring] if n[1] >= 0 else [(p[0], p[2]) for p in ring]
    return [(p[1], p[2]) for p in ring] if n[0] >= 0 else [(p[2], p[1]) for p in ring]


def _scene(e: float, n: float, city: C.City = C.BERLIN) -> tuple[float, float]:
    return e - city.e0, -(n - city.n0)


def building_level0(b: dict, city: C.City = C.BERLIN) -> dict | None:
    """Level 0 of a building: its corners (scene metres, y from its own foot), triangles of its walls and roofs, and
    its edges (eaves and inner)."""
    drawn = [(k, o, h) for k, o, h in b["faces"] if k in _DRAWN]
    if not drawn:
        return None
    allp = [p for _, o, _ in drawn for p in o]
    z0 = min(p[2] for p in allp)
    ce = sum(p[0] for p in allp) / len(allp)
    cn = sum(p[1] for p in allp) / len(allp)
    verts: list[tuple[float, float, float]] = []
    look: dict[tuple[int, int, int], int] = {}

    def vid(p) -> int:
        k = (round(p[0] * 100), round(p[1] * 100), round(p[2] * 100))
        i = look.get(k)
        if i is None:
            i = look[k] = len(verts)
            x, z = _scene(p[0], p[1], city)
            verts.append((x, p[2] - z0, z))
        return i

    tris: list[tuple[int, int, int]] = []
    edges: dict[tuple[int, int], list] = {}
    for kind, outer, holes in b["faces"]:
        if kind not in _EDGED:
            continue
        n = _normal(outer)
        if n == (0.0, 0.0, 0.0):
            continue
        rings = [outer, *holes]
        ids = [[vid(p) for p in r] for r in rings]
        if kind in _DRAWN:
            flat = [_project(r, n) for r in rings]
            run = [i for r in ids for i in r]
            for a, bb, c in triangulate(flat):
                ia, ib, ic = run[a], run[bb], run[c]
                if ia != ib and ib != ic and ia != ic:
                    tris.append((ia, ib, ic))
        for r in ids:
            for k in range(len(r)):
                a, c = r[k], r[(k + 1) % len(r)]
                if a == c:
                    continue
                edges.setdefault((a, c) if a < c else (c, a), []).append(n)
    if not tris:
        return None
    cos = math.cos(math.radians(CREASE_DEG))
    eave, inner = [], []
    for (a, c), ns in edges.items():
        flat_ = lambda v: abs(v[2]) >= 0.3   # noqa: E731  (the up axis of the city model is Z)
        wall = lambda v: abs(v[2]) < 0.3     # noqa: E731
        if len(ns) >= 2:
            p, q = ns[0], ns[1]
            if abs(p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) >= cos:
                continue
            is_eave = (flat_(p) and wall(q)) or (flat_(q) and wall(p))
        else:
            is_eave = flat_(ns[0])
        (eave if is_eave else inner).append((a, c))
    cx, cz = _scene(ce, cn, city)
    return {"id": b["id"], "c": (cx, cz), "z0": z0, "v": verts, "t": tris, "e": eave, "i": inner}


def building_level1(b: dict, city: C.City = C.BERLIN) -> dict | None:
    """Level 1 of a building: its footprint (the ground faces, else the roofs from above) extruded to its mean roof
    height (the roofs' heights weighted by their area seen from above); the eaves as edges."""
    from shapely.geometry import MultiPolygon, Polygon
    from shapely.ops import unary_union
    drawn = [(k, o, h) for k, o, h in b["faces"] if k in _DRAWN]
    if not drawn:
        return None
    allp = [p for _, o, _ in drawn for p in o]
    z0 = min(p[2] for p in allp)
    ce = sum(p[0] for p in allp) / len(allp)
    cn = sum(p[1] for p in allp) / len(allp)

    def polys(kinds):
        out = []
        for k, o, h in b["faces"]:
            if k in kinds and len(o) >= 3:
                try:
                    g = Polygon([(p[0], p[1]) for p in o], [[(p[0], p[1]) for p in r] for r in h]).buffer(0)
                except Exception:   # noqa: BLE001
                    continue
                if g.area > 0.05:
                    out.append(g)
        return out
    foot = polys({"GroundSurface"}) or polys({"RoofSurface"}) or polys({"WallSurface", "RoofSurface"})
    if not foot:
        return None
    g = unary_union(foot).simplify(SIMPLIFY_M, preserve_topology=True)
    parts = [p for p in (g.geoms if isinstance(g, MultiPolygon) else [g]) if isinstance(p, Polygon) and p.area > 0.5]
    if not parts:
        return None
    wsum = hsum = 0.0
    for k, o, _ in drawn:
        if k != "RoofSurface":
            continue
        a = abs(sum(o[k][0] * o[(k + 1) % len(o)][1] - o[(k + 1) % len(o)][0] * o[k][1] for k in range(len(o)))) / 2.0
        if a > 0:
            wsum += a
            hsum += a * (sum(p[2] for p in o) / len(o))
    top = (hsum / wsum if wsum > 0 else max(p[2] for p in allp)) - z0
    top = max(2.0, top)
    verts: list[tuple[float, float, float]] = []
    tris, eave = [], []
    for part in parts:
        rings = [list(part.exterior.coords)[:-1], *[list(r.coords)[:-1] for r in part.interiors]]
        rings = [r for r in rings if len(r) >= 3]
        if not rings:
            continue
        base = len(verts)
        lows, highs = [], []
        for r in rings:
            lo, hi = [], []
            for e, n in r:
                x, z = _scene(e, n, city)
                lo.append(len(verts)); verts.append((x, 0.0, z))
                hi.append(len(verts)); verts.append((x, top, z))
            lows.append(lo); highs.append(hi)
        run = [i for r in highs for i in r]
        for a, c, d in triangulate([[(p[0], p[1]) for p in r] for r in rings]):
            tris.append((run[a], run[c], run[d]))
        for lo, hi in zip(lows, highs):
            m = len(lo)
            for k in range(m):
                k2 = (k + 1) % m
                tris.append((lo[k], lo[k2], hi[k2]))
                tris.append((lo[k], hi[k2], hi[k]))
                eave.append((hi[k], hi[k2]))
        del base
    if not tris:
        return None
    cx, cz = _scene(ce, cn, city)
    return {"id": b["id"], "c": (cx, cz), "z0": z0, "v": verts, "t": tris, "e": eave, "i": []}


# ── the cell's bytes ────────────────────────────────────────────────────────────────────────────────────────────────

HEAD = struct.Struct("<4sBBHfff7I")   # 48 bytes


def _pad4(b: bytes) -> bytes:
    return b + b"\0" * (-len(b) % 4)


def cell_chunk(level: int, ox: float, oz: float, buildings: list[dict]) -> bytes:
    """One cell's bytes (the format in the module's docstring); b"" for a cell without buildings."""
    buildings = [b for b in buildings if b]
    if not buildings:
        return b""
    pos, tri, eav, inn, meta_f, meta_u, ids = [], [], [], [], [], [], []
    nv = nt = ne = ni = 0
    for b in buildings:
        v = np.asarray(b["v"], dtype=np.float64).reshape(-1, 3)
        pos.append(v)
        t = np.asarray(b["t"], dtype=np.int64).reshape(-1, 3) + nv
        e = np.asarray(b["e"], dtype=np.int64).reshape(-1, 2) + nv
        i = np.asarray(b["i"], dtype=np.int64).reshape(-1, 2) + nv
        meta_f.append((b["c"][0], b["c"][1], float(v[:, 1].max()) if len(v) else 0.0, b.get("z0", 0.0)))
        meta_u.append((nt, len(t), ne, len(e), ni, len(i)))
        tri.append(t); eav.append(e); inn.append(i)
        nv += len(v); nt += len(t); ne += len(e); ni += len(i)
        ids.append(b["id"])
    p = np.concatenate(pos)
    p[:, 0] -= ox
    p[:, 2] -= oz
    q = max(0.01, float(np.abs(p).max()) / 32000.0)
    q = math.ceil(q * 1e4) / 1e4
    pq = np.round(p / q).astype(np.int16)
    wide = nv > 65535
    it = np.uint32 if wide else np.uint16
    idb = "\n".join(ids).encode("utf-8")
    head = HEAD.pack(b"BZC1", level, 1 if wide else 0, 0, ox, oz, q, len(buildings), nv, nt, ne, ni, len(idb), 0)
    parts = [head, _pad4(pq.tobytes()), _pad4(np.concatenate(tri).astype(it).tobytes()),
             _pad4(np.concatenate(eav).astype(it).tobytes()), _pad4(np.concatenate(inn).astype(it).tobytes()),
             np.asarray(meta_f, dtype=np.float32).tobytes(), np.asarray(meta_u, dtype=np.uint32).tobytes(), _pad4(idb)]
    return b"".join(parts)


def cell_parse(b: bytes) -> dict:
    """A cell's bytes read back (the tests; the page reads them in stream.ts)."""
    (magic, level, wide, _, ox, oz, q, nb, nv, nt, ne, ni, nid, _) = HEAD.unpack_from(b, 0)
    assert magic == b"BZC1", magic
    it = np.uint32 if wide else np.uint16
    sz = 4 if wide else 2
    o = HEAD.size

    def take(dtype, count, size):
        nonlocal o
        a = np.frombuffer(b, dtype=dtype, count=count, offset=o)
        o += count * size + (-(count * size) % 4)
        return a
    pos = take(np.int16, nv * 3, 2).reshape(-1, 3).astype(np.float64) * q
    tri = take(it, nt * 3, sz).reshape(-1, 3)
    eav = take(it, ne * 2, sz).reshape(-1, 2)
    inn = take(it, ni * 2, sz).reshape(-1, 2)
    mf = np.frombuffer(b, dtype=np.float32, count=nb * 4, offset=o).reshape(-1, 4); o += nb * 16
    mu = np.frombuffer(b, dtype=np.uint32, count=nb * 6, offset=o).reshape(-1, 6); o += nb * 24
    ids = b[o:o + nid].decode("utf-8").split("\n") if nid else []
    pos[:, 0] += ox
    pos[:, 2] += oz
    return {"level": level, "origin": (ox, oz), "q": q, "positions": pos, "triangles": tri, "eaves": eav, "inners": inn,
            "centres": mf, "ranges": mu, "ids": ids}


def cell_origin(te: int, tn: int, c: int, city: C.City = C.BERLIN) -> tuple[float, float]:
    """The scene point of a cell's centre (c = j * 4 + i, i east, j north)."""
    i, j = c % PER, c // PER
    return _scene(te * 1000.0 + (i + 0.5) * CELL, tn * 1000.0 + (j + 0.5) * CELL, city)


def build_tile(te: int, tn: int, zip_path: Path | None = None, city: C.City = C.BERLIN) -> tuple[bytes, dict]:
    """A tile's file and what it holds (buildings, triangles and lines per level, seconds)."""
    t0 = time.perf_counter()
    zp = zip_path or (S.lod2_of(city) / f"LoD2_{te}_{tn}.zip")
    bs = read_buildings(zp)
    t1 = time.perf_counter()
    cells: list[list[list[dict]]] = [[[] for _ in range(PER * PER)] for _ in range(LEVELS)]
    for b in bs:
        l0 = building_level0(b, city)
        if l0 is None:
            continue
        e = l0["c"][0] + city.e0
        n = city.n0 - l0["c"][1]
        i = min(PER - 1, max(0, int(math.floor((e - te * 1000.0) / CELL))))
        j = min(PER - 1, max(0, int(math.floor((n - tn * 1000.0) / CELL))))
        cells[0][j * PER + i].append(l0)
        l1 = building_level1(b, city)
        if l1 is not None:
            cells[1][j * PER + i].append(l1)
    chunks = []
    for lv in range(LEVELS):
        for c in range(PER * PER):
            ox, oz = cell_origin(te, tn, c, city)
            chunks.append(cell_chunk(lv, ox, oz, cells[lv][c]))
    n = len(chunks)
    head = struct.pack("<4sIiiI", b"BZT1", VERSION, te, tn, n)
    off = len(head) + n * 8
    table, body = [], []
    for ch in chunks:
        table.append(struct.pack("<II", off, len(ch)))
        body.append(ch)
        off += len(ch)
    data = head + b"".join(table) + b"".join(body)
    stats = {"tile": f"{te}_{tn}", "buildings": sum(len(c) for c in cells[0]),
             "tri0": sum(len(b["t"]) for c in cells[0] for b in c), "tri1": sum(len(b["t"]) for c in cells[1] for b in c),
             "lines0": sum(len(b["e"]) + len(b["i"]) for c in cells[0] for b in c), "bytes": len(data),
             "read_s": round(t1 - t0, 2), "s": round(time.perf_counter() - t0, 2)}
    return data, stats


def write_tile(te: int, tn: int, out_dir: Path | None = None, zip_path: Path | None = None, city: C.City = C.BERLIN) -> dict:
    """Build a tile and keep it (written to a temporary name, then renamed: a stop leaves no half file)."""
    data, stats = build_tile(te, tn, zip_path, city)
    d = out_dir or stream_dir(city)
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / f"{te}_{tn}.tmp"
    tmp.write_bytes(data)
    tmp.replace(d / f"{te}_{tn}.bin")
    return stats


def read_cell(path: Path, level: int, c: int) -> bytes:
    with open(path, "rb") as f:
        head = f.read(20)
        magic, ver, _, _, n = struct.unpack("<4sIiiI", head)
        if magic != b"BZT1" or ver != VERSION:
            raise ValueError(f"not a tile of version {VERSION}: {path}")
        k = level * PER * PER + c
        if k >= n:
            return b""
        f.seek(20 + 8 * k)
        off, ln = struct.unpack("<II", f.read(8))
        if not ln:
            return b""
        f.seek(off)
        return f.read(ln)


# ── a built tile cut to a box (the preview pack of the map data, setup/fetch_berlin.py) ───────────────────────────────

def _cell_raw(b: bytes) -> dict:
    """A cell's arrays as stored (positions as integers times q), for re-encoding without a change of a coordinate."""
    (magic, level, wide, _, ox, oz, q, nb, nv, nt, ne, ni, nid, _) = HEAD.unpack_from(b, 0)
    assert magic == b"BZC1", magic
    it, sz, o = (np.uint32 if wide else np.uint16), (4 if wide else 2), HEAD.size
    out = {"level": level, "ox": ox, "oz": oz, "q": q}
    for key, dt, k, size in (("pos", np.int16, nv * 3, 2), ("tri", it, nt * 3, sz), ("eav", it, ne * 2, sz), ("inn", it, ni * 2, sz)):
        out[key] = np.frombuffer(b, dtype=dt, count=k, offset=o).astype(np.int64)
        o += k * size + (-(k * size) % 4)
    out["pos"] = out["pos"].reshape(-1, 3)
    out["tri"], out["eav"], out["inn"] = out["tri"].reshape(-1, 3), out["eav"].reshape(-1, 2), out["inn"].reshape(-1, 2)
    out["mf"] = np.frombuffer(b, dtype=np.float32, count=nb * 4, offset=o).reshape(-1, 4); o += nb * 16
    out["mu"] = np.frombuffer(b, dtype=np.uint32, count=nb * 6, offset=o).reshape(-1, 6).astype(np.int64); o += nb * 24
    out["ids"] = b[o:o + nid].decode("utf-8").split("\n") if nid else []
    return out


def _cell_keep(b: bytes, keep, city: C.City = C.BERLIN) -> tuple[bytes, int]:
    """The cell with only the buildings `keep(centre e, centre n)` says yes to, and how many; the kept buildings' bytes
    are as they were (the same origin and step q, their vertices, triangles and lines renumbered)."""
    if not b:
        return b"", 0
    r = _cell_raw(b)
    nb = len(r["ids"])
    # a building's vertices are one run (cell_chunk appends them building by building): from its lowest index used to
    # the next building's lowest
    lo = []
    for k in range(nb):
        t0, tc, e0, ec, i0, ic = (int(v) for v in r["mu"][k])
        used = np.concatenate([r["tri"][t0:t0 + tc].ravel(), r["eav"][e0:e0 + ec].ravel(), r["inn"][i0:i0 + ic].ravel()])
        lo.append(int(used.min()) if used.size else (lo[-1] if lo else 0))
    hi = lo[1:] + [len(r["pos"])]
    pos, tri, eav, inn, mf, mu, ids = [], [], [], [], [], [], []
    nv = nt = ne = ni = 0
    for k in range(nb):
        cx, cz = float(r["mf"][k][0]), float(r["mf"][k][1])
        if not keep(cx + city.e0, city.n0 - cz):
            continue
        t0, tc, e0, ec, i0, ic = (int(v) for v in r["mu"][k])
        shift = nv - lo[k]
        pos.append(r["pos"][lo[k]:hi[k]])
        tri.append(r["tri"][t0:t0 + tc] + shift); eav.append(r["eav"][e0:e0 + ec] + shift); inn.append(r["inn"][i0:i0 + ic] + shift)
        mf.append(r["mf"][k]); mu.append((nt, tc, ne, ec, ni, ic)); ids.append(r["ids"][k])
        nv += hi[k] - lo[k]; nt += tc; ne += ec; ni += ic
    if not ids:
        return b"", 0
    wide = nv > 65535
    it = np.uint32 if wide else np.uint16
    idb = "\n".join(ids).encode("utf-8")
    head = HEAD.pack(b"BZC1", r["level"], 1 if wide else 0, 0, r["ox"], r["oz"], r["q"], len(ids), nv, nt, ne, ni, len(idb), 0)
    cat = lambda xs, w: np.concatenate(xs).reshape(-1, w)   # noqa: E731
    parts = [head, _pad4(cat(pos, 3).astype(np.int16).tobytes()), _pad4(cat(tri, 3).astype(it).tobytes()),
             _pad4(cat(eav, 2).astype(it).tobytes()), _pad4(cat(inn, 2).astype(it).tobytes()),
             np.asarray(mf, dtype=np.float32).tobytes(), np.asarray(mu, dtype=np.uint32).tobytes(), _pad4(idb)]
    return b"".join(parts), len(ids)


def clip_tile(src: Path, dst: Path, box: tuple[float, float, float, float], city: C.City = C.BERLIN) -> dict:
    """A built tile cut to a box (e0, n0, e1, n1 in the city's UTM zone): a building is kept when its centre lies in the box, on
    both levels; its bytes stay as they were. Written as `dst` (a `.bin` file, else a folder for `<te>_<tn>.bin`) by a temporary
    name, then renamed. Returns the tile, the buildings kept on level 0 and the bytes."""
    data = Path(src).read_bytes()
    magic, ver, te, tn, n = struct.unpack_from("<4sIiiI", data, 0)
    if magic != b"BZT1" or ver != VERSION:
        raise ValueError(f"not a tile of version {VERSION}: {src}")
    e0, n0, e1, n1 = (float(v) for v in box)
    keep = lambda e, nn: e0 <= e <= e1 and n0 <= nn <= n1   # noqa: E731
    chunks, kept = [], 0
    for k in range(n):
        off, ln = struct.unpack_from("<II", data, 20 + 8 * k)
        ch, m = _cell_keep(data[off:off + ln] if ln else b"", keep, city)
        chunks.append(ch)
        if k < PER * PER:
            kept += m
    head = struct.pack("<4sIiiI", b"BZT1", VERSION, te, tn, n)
    off = len(head) + n * 8
    table = []
    for ch in chunks:
        table.append(struct.pack("<II", off, len(ch)))
        off += len(ch)
    out = head + b"".join(table) + b"".join(chunks)
    p = Path(dst)
    if p.suffix != ".bin":     # a folder (made when missing): the tile's own name in it
        p = p / f"{te}_{tn}.bin"
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_bytes(out)
    tmp.replace(p)
    return {"tile": f"{te}_{tn}", "buildings": kept, "bytes": len(out)}


# ── the buildings around a point for `site_area` (site.py), read from the built tiles ─────────────────────────────────

_parsed: dict[tuple[str, int, int], dict | None] = {}


def _cell0(te: int, tn: int, c: int, city: C.City = C.BERLIN) -> dict | None:
    p = tile_path(te, tn, city)        # (the key holds the whole path: no cell of one city is another's)
    k = (str(p), p.stat().st_mtime_ns, c)
    if k not in _parsed:
        ch = read_cell(p, 0, c)
        if len(_parsed) > 256:
            _parsed.clear()
        _parsed[k] = cell_parse(ch) if ch else None
    return _parsed[k]


def area_near(e: float, n: float, r: float, city: C.City = C.BERLIN) -> list[dict] | None:
    """The buildings whose centre lies within `r` metres of (e, n) as site.py's `area` reads them from the zips (gml:id,
    centre, foot Z, faces in the city's UTM zone with Z: here the drawn triangles, as an array of (triangles, 3, 3), and the box seen
    from above `bb`), from the tiles built for streaming; None when
    a tile the box needs is on disk but not built yet, or the point's own tile is not on disk (site.py reads the zips or
    the cadastre then)."""
    t0e, t0n = int(math.floor((e - r) / 1000.0)), int(math.floor((n - r) / 1000.0))
    t1e, t1n = int(math.floor((e + r) / 1000.0)), int(math.floor((n + r) / 1000.0))
    if (int(math.floor(e / 1000.0)), int(math.floor(n / 1000.0))) not in _disk(city):
        return None
    out = []
    for te in range(t0e, t1e + 1):
        for tn in range(t0n, t1n + 1):
            if (te, tn) not in _disk(city):
                continue
            if not tile_path(te, tn, city).exists():
                return None
            for c in range(PER * PER):
                i, j = c % PER, c // PER
                ce0, cn0 = te * 1000.0 + i * CELL, tn * 1000.0 + j * CELL
                dx = max(ce0 - e, 0.0, e - (ce0 + CELL))
                dy = max(cn0 - n, 0.0, n - (cn0 + CELL))
                if math.hypot(dx, dy) > r:
                    continue
                cell = _cell0(te, tn, c, city)
                if cell is None:
                    continue
                P, T3 = cell["positions"], cell["triangles"]
                for k, bid in enumerate(cell["ids"]):
                    cx, cz, _, z0 = (float(v) for v in cell["centres"][k])
                    be, bn = cx + city.e0, city.n0 - cz
                    if math.hypot(be - e, bn - n) > r:
                        continue
                    t0, tc = int(cell["ranges"][k][0]), int(cell["ranges"][k][1])
                    tri = P[T3[t0:t0 + tc]]          # (tc, 3, 3): x, y, z in scene metres, y from the foot
                    utm = np.empty_like(tri)
                    utm[..., 0] = tri[..., 0] + city.e0
                    utm[..., 1] = city.n0 - tri[..., 2]
                    utm[..., 2] = tri[..., 1] + z0
                    bb = (float(utm[..., 0].min()), float(utm[..., 1].min()), float(utm[..., 0].max()), float(utm[..., 1].max()))
                    out.append({"id": bid, "c": [round(be, 2), round(bn, 2)], "z0": round(z0, 3), "p": utm, "bb": bb})
    return out


# ── the background builder (a tile asked for before the batch made it) ──────────────────────────────────────────────

_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="stc-stream")
_pending: dict[tuple[str, int, int], object] = {}          # (city, te, tn)
_guard = threading.Lock()
_on_disk: dict[str, tuple[Path, set[tuple[int, int]]]] = {}   # per city


def built_on_disk(folder: Path | None = None, city: C.City = C.BERLIN) -> list[tuple[int, int]]:
    """The tiles built for streaming (`<te>_<tn>.bin` in `cache/stream/v1/`), (te, tn) in km of the city's UTM zone."""
    d = folder or stream_dir(city)
    out = []
    if d.is_dir():
        for p in d.iterdir():
            m = re.fullmatch(r"(\d+)_(\d+)\.bin", p.name)
            if m:
                out.append((int(m.group(1)), int(m.group(2))))
    return sorted(out)


def _disk(city: C.City = C.BERLIN) -> set[tuple[int, int]]:
    """The tiles on disk (read once per folder of the city model): those with a zip, and (2026-12-15, the preview pack
    of the map data has the built tiles without their zips) those built for streaming. A tile built here later always
    has its zip, so the set made once stays whole."""
    d = S.lod2_of(city)
    have = _on_disk.get(city.id)
    if have is None or have[0] != d:
        have = _on_disk[city.id] = (d, set(tiles_on_disk(city=city)) | set(built_on_disk(city=city)))
    return have[1]


def _ask_build(te: int, tn: int, city: C.City = C.BERLIN) -> None:
    key = (city.id, te, tn)
    # the places are read now, not when the builder comes to it: the tile goes into the folder it was asked from
    out, zp = stream_dir(city), S.lod2_of(city) / f"LoD2_{te}_{tn}.zip"
    with _guard:
        fu = _pending.get(key)
        if fu is not None and not fu.done():   # type: ignore[attr-defined]
            return
        def run():
            try:
                write_tile(te, tn, out, zp, city)
            finally:
                with _guard:
                    _pending.pop(key, None)
                    _indexes[city.id]["at"] = None      # the tile is built: the index says so on the next ask
        _pending[key] = _pool.submit(run)


def cells(keys: list[str], city: C.City = C.BERLIN) -> bytes:
    """The batch answer for cell keys "te_tn_c_l"."""
    heads, body = [], []
    folder = stream_dir(city)   # once: finding STC_HOME takes a few milliseconds
    for k in keys:
        try:
            te, tn, c, lv = (int(x) for x in k.split("_"))
        except ValueError:
            raise ValueError(f"a cell key is te_tn_c_l: {k!r}") from None
        if not (0 <= c < PER * PER and 0 <= lv < LEVELS):
            raise ValueError(f"no such cell: {k!r}")
        p = folder / f"{te}_{tn}.bin"
        if p.exists():
            ch = read_cell(p, lv, c)
            heads.append((0, len(ch)))
            body.append(_pad4(ch))
        elif (te, tn) in _disk(city):
            _ask_build(te, tn, city)
            heads.append((1, 0))
        else:
            heads.append((2, 0))
    return b"BZB1" + struct.pack("<I", len(keys)) + b"".join(struct.pack("<II", s, n) for s, n in heads) + b"".join(body)


# H370: the index is kept (listing the 925 tiles and the built files takes 0.1 to 2 s on a busy machine); it is made
# again when a tile has been built here, when the folder of the cache changes, and after INDEX_S seconds (a batch of
# tools/site_stream.py may be building tiles in another process)
INDEX_S = 60.0
_indexes: dict[str, dict] = {c: {"at": None, "folder": None, "value": None} for c in C.CITIES}      # per city
_index = _indexes[C.BERLIN.id]


def index(city: C.City = C.BERLIN) -> dict:
    d = stream_dir(city)
    kept = _indexes[city.id]
    now = time.monotonic()
    with _guard:
        if kept["at"] is not None and kept["folder"] == d and now - kept["at"] < INDEX_S:
            return kept["value"]
    built = {p.stem for p in d.glob("*.bin")} if d.exists() else set()
    tiles = [[te, tn, 1 if f"{te}_{tn}" in built else 0] for te, tn in sorted(_disk(city))]
    value = {"version": VERSION, "cell": CELL, "per": PER, "levels": LEVELS, "origin": [city.e0, city.n0], "tiles": tiles,
             "built": sum(t[2] for t in tiles), "licence": city.credit}
    with _guard:
        kept.update(at=now, folder=d, value=value)
    return value


def warm_up(home) -> None:
    """At the server's start (H370, as the structure worker's warm-up, H250): the index of the streamed city made once in
    a thread of its own, so the first 3D view does not pay for listing the tiles; returns at once. Berlin first, then
    every other city offered."""
    def run():
        for c in [C.BERLIN, *(x for x in S.offered() if x is not C.BERLIN)]:
            try:
                index(c)
            except Exception:   # noqa: BLE001  (the first ask makes it, as before)
                pass
    threading.Thread(target=run, name="site stream warm-up", daemon=True).start()


# ── the ground around the view (ground.py's boxes), never waiting under the app's lock ──────────────────────────────

_gpool = ThreadPoolExecutor(max_workers=3, thread_name_prefix="stc-stream-ground")   # the WFS answers three at once
_gpending: dict[tuple[str, str], object] = {}      # (city, box)


def ground_cached(x: float, z: float, r: float, city: C.City = C.BERLIN) -> dict:
    """ground.py's answer for a box when its Geoportal groups are in the cache (read from there, the OSM group too if it
    is there), else {"pending": true} and the box is fetched by a background thread (the WFS takes about 9 s), for the
    page to ask again."""
    from . import ground as G
    cx, cz, rr, key = G.box_key(x, z, r)
    folder = G.ground_dir_of(city) / key
    if city is not C.BERLIN and not G.store_ready(G.store_of(city)):
        return G.ground(x, z, r, city)      # nothing to wait for: the answer names what is missing
    # (Berlin's OpenStreetMap group may come late; another city's comes from its store with the others)
    if all(G.kept_group(folder, g, city) for g in G.ALL_GROUPS if g not in G.OSM_GROUPS or city is not C.BERLIN):
        out: dict = {"x": cx, "z": cz, "r": rr, "unit": "dm", "origin": [city.e0, city.n0], "licence": city.credit}
        sources: dict[str, str] = {}
        for g in G.ALL_GROUPS:
            f = folder / f"{g}.json"
            try:
                out.update(json.loads(f.read_text(encoding="utf-8")))
                sources[g] = "cache"
            except (OSError, ValueError):
                for k in G.KEYS[g]:
                    out[k] = []
        out["licence"] = G.credit_of(city, out)
        out["licence_codes"] = G.T.messages_of(out["licence"])
        missing = [g for g in G.ALL_GROUPS if g not in sources]
        out.update({"sources": sources, "missing": missing, "message": G.missing_words(missing, [])})
        out["message_codes"] = G.T.messages_of(out["message"])
        return out
    with _guard:
        fu = _gpending.get((city.id, key))
        if fu is None or fu.done():   # type: ignore[attr-defined]
            _gpending[(city.id, key)] = _gpool.submit(G.ground, x, z, r, city)
    return {"x": cx, "z": cz, "r": rr, "pending": True}


# ── the routes ──────────────────────────────────────────────────────────────────────────────────────────────────────

@S.per_city
def _site_stream_index(query, body, city: C.City):
    return 200, index(city)


@S.per_city
def _site_cells(query, body, city: C.City):
    raw = S._q(query, "k", "") or ""
    keys = [k for k in str(raw).split(",") if k]
    if not keys or len(keys) > 64:
        return 400, {"error": "k: 1 to 64 cell keys te_tn_c_l, comma separated"}
    return 200, cells(keys, city), "application/octet-stream"


@S.per_city
def _site_ground_cached(query, body, city: C.City):
    try:
        x, z = float(S._q(query, "x")), float(S._q(query, "z"))
        r = float(S._q(query, "r", 505) or 505)
    except (TypeError, ValueError):
        return 400, {"error": "x and z (scene metres) are needed"}
    if not all(math.isfinite(v) for v in (x, z, r)):
        return 400, {"error": "x, z and r must be numbers"}
    return 200, ground_cached(x, z, r, city)


# H370: these three read files only (a tile or a ground box not there yet is made by a background thread) and are thread
# safe, so they are called without the app's lock (stc.serve.app): the streamed city never waits behind the page's other
# calls (the brief, the jobs, a fill)
for _fn in (_site_stream_index, _site_cells, _site_ground_cached):
    _fn.unlocked = True   # type: ignore[attr-defined]

ROUTES = {("GET", PREFIX + "site_stream_index"): _site_stream_index,
          ("GET", PREFIX + "site_cells"): _site_cells,
          ("GET", PREFIX + "site_ground_cached"): _site_ground_cached}


def stats_of(path: Path) -> dict:
    """What a tile file holds (for the batch's tally on a resume): buildings, triangles and lines per level, bytes."""
    data = path.read_bytes()
    _, _, te, tn, n = struct.unpack_from("<4sIiiI", data, 0)
    out = {"tile": f"{te}_{tn}", "bytes": len(data), "buildings": 0, "tri0": 0, "tri1": 0, "lines0": 0}
    for k in range(n):
        off, ln = struct.unpack_from("<II", data, 20 + 8 * k)
        if not ln:
            continue
        h = HEAD.unpack_from(data, off)
        lv, nb, nt, ne, ni = h[1], h[7], h[9], h[10], h[11]
        if lv == 0:
            out["buildings"] += nb
            out["tri0"] += nt
            out["lines0"] += ne + ni
        else:
            out["tri1"] += nt
    return out


if __name__ == "__main__":   # pragma: no cover
    print(json.dumps(index(), indent=1)[:400])
