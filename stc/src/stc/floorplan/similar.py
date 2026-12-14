"""`stc floorplan similar`: the archive's interiors most similar to an apartment brief (decision AP15; T018, H041).

Given a brief (`floorplan-designer/protocol.md` section 3: the outline, the apartment type, the entrance wall or entrance,
optional edges), the search returns the archive drawings of the same apartment type whose outline is most like the
brief's, each placed on the brief's outline in the best of the 8 rotations and mirror images, ready for a design agent to
pick and place (an exact fit) or to pick and adapt.

Candidates. Every measured placement of the archive and the rebuildable cache (a drawing placed on a shape of any brief)
whose shape has the asked apartment type (`--types`, `--neighbour-types`), that is not a false positive (verdict), whose
drawing parses, and that passes a rule set (`--judge`): `either` (default) and `base` take `base-2026-10-13`, `all` no
judgement (`release`, a brief's release rule set, passes nothing since the releases were removed, IN71). A drawing and
its moved-door version (AR24) are one design: the version passing `base-2026-10-13` (the rule set of every new drawing)
is preferred. Of the placements of one design (on several shapes, under several symmetries) the most similar is offered.

Similarity. Outlines are compared as regions in metres, so a brief off the grid works too (`outline.polygon_m`, toolbox.md
"Moved from the protocol"). Each candidate outline is tried in the 8 rotations and mirror images; in each, the translation is the one with the
largest overlap of the two outlines (then the best agreement of the edge kinds, then the nearest centroids). The score
(0 to 100) is the weighted mean of five parts, each 0 to 1 (a part the brief cannot give is left out and the weights are
renormalised):

- overlap (weight 40): the share of both outlines covered by the other, 2 x common area / (area of the brief + area of
  the drawing);
- area (15): 1 - |area difference| / larger area;
- size (15): the mean of the two bounding-box ratios (smaller / larger width, smaller / larger depth);
- edges (20): of the brief's outline length with a known kind, the share where the drawing's outline lies on it with the
  same kind (facade; core or corridor; party wall);
- entrance (10): 1 when the drawing's entrance lies on the brief's entrance wall (or fixed entrance), falling linearly to
  0 at 5 m away.

The index. The per-placement facts the search needs (rule-set verdicts, entrance, measures, provenance) are read once
from the archive and kept in the rebuildable cache, `<STC_HOME>/cache/similar/index-<key>.json` (AR25): the key changes
when the placements, lineage, verdicts, shape links or measure versions change, and the index is then rebuilt
on the next query (about a minute; `stc floorplan similar --build-index`). Nothing is written into the archive.
"""
from __future__ import annotations

import json
import math
import os
import time
from collections import defaultdict
from pathlib import Path

INDEX_FORMAT = 2         # 2: rows carry `approved` (an effective approval of the design, AR35; ARCHIVE.md section 2)
BASE = "base-2026-10-13"
G = 0.625
CELL_M2 = G * G
TYPES = ("1r", "2r", "3r", "4r", "5r")
JUDGE = ("either", "base", "release", "all")
WEIGHTS = {"overlap": 40.0, "area": 15.0, "size": 15.0, "edges": 20.0, "entrance": 10.0}
ENTRANCE_ZERO_M = 5.0
KIND_CLASS = {"facade": "facade", "core": "core or corridor", "corridor": "core or corridor", "party": "party wall"}
DARK_DEPTH_K = 6        # dark_area_m2[k]: area beyond k grids; 6 grids = 3.75 m


class SimilarError(ValueError):
    pass


# ======================================================================================================== the index ===

def _home(home=None) -> Path:
    from .. import config
    return Path(home if home is not None else config.resolve_home(None).path)


def _stat(p: Path):
    try:
        st = p.stat()
        return [st.st_size, st.st_mtime_ns]
    except OSError:
        return None


def fingerprint(a) -> dict:
    """What the index depends on: the tables' sizes and times (archive and cache), the releases, the measure versions,
    the rule sets judged and the index format."""
    from ..evals import rulesets as RS
    tables = {}
    for root, tag in ((a.root, "archive"), (a.cache_root, "cache")):
        if root is None:
            continue
        for rel in ("tables/placements.jsonl", "tables/lineage.jsonl", "tables/verdicts.jsonl", "tables/shape_links.jsonl"):
            tables[f"{tag}/{rel}"] = _stat(root / rel)
    rulesets = {BASE: RS.ruleset_hash(a.ruleset(BASE))}
    # "releases" stays, always empty (R5: no release is read), so the fingerprints of indexes built before stay valid
    return {"format": INDEX_FORMAT, "tables": tables, "releases": {}, "measures": a.measure_versions(),
            "rulesets": rulesets, "archive": str(Path(a.root).resolve())}


def index_dir(home=None) -> Path:
    from ..evals.status import CACHE_DIR
    return _home(home) / CACHE_DIR / "similar"


def _key(fp: dict) -> str:
    import hashlib
    return hashlib.sha256(json.dumps(fp, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def _summary(m: dict) -> dict:
    """The drawing's own measures shown with a candidate: the furniture score and the quality measures (stored ones)."""
    ap = m.get("apartment") or {}
    fur = ap.get("furnisher") or {}
    pv = ap.get("privacy") or {}
    dark = ap.get("dark_area_m2") or []
    return {"furniture_score": fur.get("score"), "furniture_complete": fur.get("complete"),
            "furniture_incomplete_rooms": fur.get("incomplete_rooms"), "area_m2": ap.get("area_m2"),
            "rooms": ap.get("room_type_counts"), "hall_share": ap.get("hall_share"), "zoning_clean": ap.get("zoning_clean"),
            "walk_through_rooms": ap.get("n_through_habitable"), "bedroom_door_depth_min": pv.get("bedroom_depth_min"),
            "living_door_depth": pv.get("living_depth"), "cross_ventilation": ap.get("xvent_kind"),
            "window_directions": ap.get("xvent_n_directions"),
            "dark_area_beyond_3_75m_m2": dark[DARK_DEPTH_K] if len(dark) > DARK_DEPTH_K else None,
            "wet_rooms_with_facade": ap.get("wet_rooms_with_facade"), "hall_daylight": ap.get("hall_status"),
            "rooms_over_4_corners": ap.get("rooms_over_4_corners")}


def build_index(home=None, log=None, partial: Path | None = None) -> dict:
    """Read the archive (and the cache) once and return the index (module docstring). With `partial`, the rows judged so
    far are saved there every 8000 placements and taken up again by the next build of the same archive state, so a
    build stopped by a tool's time limit goes on where it stopped."""
    from ..evals import rules as R
    from ..evals.library import LazyArchive
    from ..evals.status import Status
    t0 = time.time()
    a = LazyArchive(_home(home))
    fp = fingerprint(a)
    say = log or (lambda s: None)
    # moved versions (AR24): child drawn hash -> original drawn hash
    original = {}
    for l in a.lineage:
        if l.get("relation") == "doors_snapped":
            original[(l.get("child") or {}).get("hash")] = (l.get("parent") or {}).get("hash")
    # shapes and their links
    links = defaultdict(list)
    for l in a.shape_links:
        if l.get("shape_id") and l.get("record"):
            links[l["shape_id"]].append([l.get("brief"), l.get("version"), l.get("record"), l.get("n_apartments")])
    shape_ids = sorted({p["shape_id"] for p in a.placements.values()})
    shapes = {}
    for sid in shape_ids:
        try:
            s = a.shape(sid)
        except FileNotFoundError:
            continue
        cells = {tuple(c) for c in s["cells"]}
        rows = ["".join("." if (i, j) in cells else "#" for i in range(s["W"])) for j in range(s["H"] - 1, -1, -1)]
        shapes[sid] = {"type": s["type"], "W": s["W"], "H": s["H"], "rows": rows, "key": s["outline_key"],
                       "sides": [[x["cell"][0], x["cell"][1], x["side"], x["flag"]] for x in s["sides"]],
                       "door_wall": [list(x) for x in ((s.get("door_wall") or {}).get("sides") or [])],
                       "links": sorted(links.get(sid, []), key=lambda x: [str(v) for v in x])}
    say(f"index: {len(shapes)} shapes read ({time.time() - t0:.1f} s)")
    # the release rule set of each brief and the release slots per placement: none since the releases were removed
    # (IN71); the rows keep their fields (`release`, `release_failed`, `slots`, empty) in index format 2 (R5)
    rel_rs: dict[str, str] = {}
    slots: dict[str, list] = {}
    docs = {rid: a.ruleset(rid) for rid in [BASE] + sorted(set(rel_rs.values()))}
    comp = {rid: R.compile_ruleset(d) for rid, d in docs.items()}
    st = Status(a)
    fps = {k for k, vs in st._verdicts_by_pl.items() if any(v["kind"] == "false_positive" and v["verdict_id"] not in st._withdrawn for v in vs)}
    # provenance per drawn hash
    prov = {}
    from ..archive import provenance as P
    for o in a.occurrences.values():
        h = o.get("hash")
        if not h:
            continue
        who = o.get("who") or {}
        cur = prov.get(h)
        row = {"time": o.get("time"), "model": who.get("model"), "designer": who.get("designer_kind"), "tool": who.get("tool"),
               "archive": o.get("archive"), "source": P.source_of(o), "project": (o.get("project") or {}).get("name")}
        if cur is None:
            prov[h] = dict(row, n=1)
        else:
            cur["n"] += 1
            if (row["time"] or "~") < (cur["time"] or "~"):
                prov[h] = dict(row, n=cur["n"])
    geom = a.measures("geom")
    rows, n_unmeasured, n_noshape = [], 0, 0
    pls = sorted(a.placements)
    start, key = 0, _key(fp)
    if partial is not None and partial.is_file():
        try:
            got = json.loads(partial.read_bytes().decode("utf-8"))
            if got.get("key") == key:
                rows, start, n_unmeasured, n_noshape = got["rows"], got["next"], got["unmeasured"], got["without_shape"]
                say(f"index: going on from placement {start} of {len(pls)} (an earlier build stopped there)")
        except (ValueError, KeyError):
            rows, start = [], 0
    for n, k in enumerate(pls):
        if n < start:
            continue
        if n and n % 5000 == 0:
            say(f"index: {n} of {len(pls)} placements judged ({time.time() - t0:.0f} s)")
        if partial is not None and n > start and n % 8000 == 0:
            partial.parent.mkdir(parents=True, exist_ok=True)
            tmp = partial.with_suffix(f".{os.getpid()}.tmp")
            tmp.write_bytes(json.dumps({"key": key, "next": n, "rows": rows, "unmeasured": n_unmeasured,
                                        "without_shape": n_noshape}, separators=(",", ":")).encode("utf-8"))
            os.replace(tmp, partial)
        p = a.placements[k]
        sh = shapes.get(p["shape_id"])
        if sh is None:
            n_noshape += 1
            continue
        if k not in geom:
            n_unmeasured += 1
            continue
        m = a.measure_dict(k)
        parse_ok = bool((m.get("parse") or {}).get("ok"))
        res = {rid: a.judge(comp[rid], docs[rid], k, m) for rid in comp}
        briefs = sorted({x[0] for x in sh["links"] if x[0]})
        rels = sorted({rel_rs[b] for b in briefs if b in rel_rs})
        ap = m.get("apartment") or {}
        rows.append({"pl": k, "hash": p["hash"], "drawn": p["drawn_hash"], "design": original.get(p["drawn_hash"], p["drawn_hash"]),
                     "moved": p["drawn_hash"] in original, "shape": p["shape_id"], "sym": p["sym"], "type": sh["type"],
                     "parse_ok": parse_ok, "fp": k in fps, "approved": st.approved(p["drawn_hash"]),
                     "base": res[BASE]["passed"], "base_failed": list(res[BASE]["failed"]),
                     "release": {rid: res[rid]["passed"] for rid in rels},
                     "release_failed": {rid: list(res[rid]["failed"]) for rid in rels if not res[rid]["passed"]},
                     "entrance": [list(x) for x in (ap.get("entrance_sides") or [])], "entrance_source": ap.get("entrance_source"),
                     "measures": _summary(m), "slots": slots.get(k, [])})
    designs = {r["design"] for r in rows} | {r["drawn"] for r in rows}
    out = {"format": INDEX_FORMAT, "key": _key(fp), "fingerprint": fp, "built": time.strftime("%Y-%m-%dT%H:%M:%S"),
           "build_s": round(time.time() - t0, 1), "shapes": shapes, "placements": rows,
           "provenance": {h: v for h, v in prov.items() if h in designs},
           "counts": {"placements": len(pls), "indexed": len(rows), "unmeasured": n_unmeasured, "without_shape": n_noshape}}
    say(f"index: {len(rows)} placements indexed in {out['build_s']} s")
    return out


def load_index(home=None, *, build: bool = True, log=None) -> dict:
    """The index for the archive as it is now: read from the cache when its key matches, else built and written there."""
    from ..evals.library import LazyArchive
    a = LazyArchive(_home(home))
    key = _key(fingerprint(a))
    d = index_dir(home)
    p = d / f"index-{key[:24]}.json"
    if p.is_file():
        try:
            doc = json.loads(p.read_bytes().decode("utf-8"))
            if doc.get("key") == key and doc.get("format") == INDEX_FORMAT:
                doc["path"] = str(p)
                return doc
        except ValueError:
            pass
    if not build:
        raise SimilarError(f"no similarity index for the archive as it is now ({p}); build it with `stc floorplan similar --build-index`")
    (log or (lambda s: None))("building the similarity index of the archive (once after the archive changed; about a minute)")
    part = d / f"index-{key[:24]}.partial"
    doc = build_index(home, log=log, partial=part)
    try:
        part.unlink()
    except OSError:
        pass
    if doc["key"] != key:      # the archive changed while building: keep the result for this query only
        doc["path"] = None
        return doc
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / f"index-{key[:24]}.{os.getpid()}.tmp"
    tmp.write_bytes(json.dumps(doc, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    os.replace(tmp, p)
    for old in list(d.glob("index-*.json")) + list(d.glob("index-*.partial")):
        if old != p:
            try:
                old.unlink()
            except OSError:
                pass
    doc["path"] = str(p)
    return doc


def load_brief(path) -> dict:
    """A brief for the search: the cell form of `stc.floorplan.brief.load`, or the polygon form (toolbox.md, "Moved from the protocol")
    (`grid_m` null, `outline.polygon_m`)."""
    from . import brief as B
    p = Path(path)
    try:
        b = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        raise SimilarError(f"cannot read the brief {p}: {e}") from e
    if not isinstance(b, dict):
        raise SimilarError(f"the brief {p} is not a JSON object")
    if isinstance(b.get("outline"), dict) and b["outline"].get("polygon_m") is not None:
        bad = [x for x in (f"format must be {B.FORMAT!r}" if b.get("format") != B.FORMAT else None,
                           "id must be a non-empty string" if not isinstance(b.get("id"), str) or not b.get("id") else None) if x]
    else:
        bad = B.problems(b)
    if bad:
        raise SimilarError(f"the brief {p} is not a valid {B.FORMAT}: " + "; ".join(bad))
    return b


# ======================================================================================================= transforms ===

# (id, mirror first, quarter turns anticlockwise, plain name); applied to a drawing in its shape's frame (W x H grids)
TRANSFORMS = (("id", False, 0, "as drawn"), ("r90", False, 1, "turned 90 degrees anticlockwise"),
              ("r180", False, 2, "turned 180 degrees"), ("r270", False, 3, "turned 90 degrees clockwise"),
              ("mx", True, 0, "mirrored left to right"), ("ad", True, 1, "mirrored about the falling diagonal"),
              ("my", True, 2, "mirrored top to bottom"), ("d", True, 3, "mirrored about the rising diagonal (x and y swapped)"))
TF = {t[0]: t for t in TRANSFORMS}


def tf_point(x, y, mir: bool, k: int, W, H):
    """A point (grid units, y up) of a W x H frame after the transform; works on numbers and numpy arrays."""
    if mir:
        x = W - x
    if k == 0:
        return x, y
    if k == 1:
        return H - y, x
    if k == 2:
        return W - x, H - y
    return y, W - x


def tf_frame(k: int, W, H):
    return (W, H) if k % 2 == 0 else (H, W)


def _side_mid(i, j, s):
    return {"S": (i + 0.5, j), "N": (i + 0.5, j + 1), "W": (i, j + 0.5), "E": (i + 1, j + 0.5)}[s]


def _side_ends(i, j, s):
    """The two ends of a cell side in grid units."""
    if s in ("N", "S"):
        y = j + 1 if s == "N" else j
        return (i, y), (i + 1, y)
    x = i + 1 if s == "E" else i
    return (x, j), (x, j + 1)


KEY_K = 1 << 20


def _enc(x2: int, y2: int) -> int:
    """One integer per side midpoint, from twice its coordinates (whole numbers)."""
    return int(x2) * KEY_K + int(y2)


def _num(v):
    v = float(v)
    return int(v) if v == int(v) else round(v, 4)


# =========================================================================================================== target ===

def _seg_pts(st: dict, scale: float):
    """A wall stretch as two points in metres: {from_m, to_m} or the grid run form {side, line, from, to} (x scale)."""
    if "from_m" in st and "to_m" in st:
        return (float(st["from_m"][0]), float(st["from_m"][1])), (float(st["to_m"][0]), float(st["to_m"][1]))
    s, line, a, b = st["side"], float(st["line"]), float(st["from"]), float(st["to"])
    if s in ("N", "S"):
        return (a * scale, line * scale), (b * scale, line * scale)
    return (line * scale, a * scale), (line * scale, b * scale)


def target_of(brief: dict) -> dict:
    """The brief's outline as the search reads it. Grid mode: the outline in cells on the 0.625 m grid (exact; the plan is
    written in the cell form). Polygon mode: any other outline (`outline.polygon_m`, or rows on another grid), compared in
    metres on a raster of a quarter grid and measured exactly as polygons (the plan is written as room polygons)."""
    import numpy as np
    import shapely
    from shapely import affinity
    from shapely.geometry import Polygon, box
    from shapely.ops import unary_union
    from . import brief as B
    if not isinstance(brief, dict):
        raise SimilarError("the brief is not a JSON object")
    out = {"id": brief.get("id"), "type": brief.get("apartment_type"), "notes": []}
    outline = brief.get("outline") if isinstance(brief.get("outline"), dict) else {}
    gm = brief.get("grid_m")
    rows = outline.get("rows")
    is_num = isinstance(gm, (int, float)) and not isinstance(gm, bool)
    if rows and is_num and abs(float(gm) - G) < 1e-9:
        bad = B.problems(brief)
        if bad:
            raise SimilarError("the brief is not valid: " + "; ".join(bad))
        W, H, cells = B.cells_of(brief)
        T = np.zeros((H, W), dtype=bool)
        for (i, j) in cells:
            T[j, i] = True
        bsides = set(B.boundary_sides(cells))
        edges = {}
        for e in brief.get("edges") or []:
            cls = KIND_CLASS.get(e.get("kind"))
            if cls is None:
                continue
            for sd in B.stretch_sides(e):
                if sd in bsides:
                    mx, my = _side_mid(*sd)
                    edges[_enc(round(2 * mx), round(2 * my))] = (cls, sd)
        ent = B.entrance_info(brief, cells)
        wall = [tuple(s) for s in ent["door_wall"]]
        xs = [c[0] for c in cells]
        ys = [c[1] for c in cells]
        poly = unary_union([box(i * G, j * G, (i + 1) * G, (j + 1) * G) for (i, j) in cells])
        segs = [tuple(p * G for pt in _side_ends(*sd) for p in pt) + (cls,) for (cls, sd) in edges.values()]
        wsegs = [tuple(p * G for pt in _side_ends(*s) for p in pt) for s in wall]
        out.update(mode="grid", W=W, H=H, cells=cells, T=T, edges=edges, entrance_mode=ent["mode"] if wall else None,
                   wall_keys={_enc(round(2 * _side_mid(*s)[0]), round(2 * _side_mid(*s)[1])) for s in wall},
                   wall_segs=wsegs, wall_segs_brief=wsegs, edge_segs=segs, edge_segs_brief=segs, area=len(cells) * CELL_M2,
                   bbox=(min(xs) * G, min(ys) * G, (max(xs) + 1) * G, (max(ys) + 1) * G),
                   centroid=(sum(xs) / len(xs) + 0.5, sum(ys) / len(ys) + 0.5), poly=poly, brief_poly=poly, theta=0.0,
                   origin=(0.0, 0.0), r=G)
        if B.components(cells) != 1:
            out["notes"].append(f"the outline is in {B.components(cells)} pieces")
        return out
    # ---- polygon mode
    scale = float(gm) if is_num and gm > 0 else 1.0
    if outline.get("polygon_m"):
        try:
            pts = [(float(x), float(y)) for x, y in outline["polygon_m"]]
        except (TypeError, ValueError) as e:
            raise SimilarError(f"outline.polygon_m must be a list of [x, y] in metres: {e}") from e
        if len(pts) < 3:
            raise SimilarError("outline.polygon_m needs at least 3 corners")
        poly = Polygon(pts)
    elif rows and isinstance(rows, list) and all(isinstance(r, str) for r in rows) and is_num and gm > 0:
        W, H, cells = B.cells_of(brief)
        poly = unary_union([box(i * scale, j * scale, (i + 1) * scale, (j + 1) * scale) for (i, j) in cells])
        out["notes"].append(f"the outline is on a {scale:g} m grid, not on the {G} m grid of the archive: compared as a polygon")
    else:
        raise SimilarError("the brief needs outline.rows with grid_m, or outline.polygon_m (corners in metres)")
    if not poly.is_valid or poly.area <= 0:
        raise SimilarError("the outline polygon is not a valid area (self-crossing or empty)")
    if poly.geom_type != "Polygon":
        poly = max(poly.geoms, key=lambda g: g.area)
        out["notes"].append("the outline is in several pieces: the largest is used")
    segs = []
    for e in brief.get("edges") or []:
        cls = KIND_CLASS.get(e.get("kind"))
        if cls is not None:
            a, b = _seg_pts(e, scale)
            segs.append((a[0], a[1], b[0], b[1], cls))
    wall, mode = [], None
    for st in brief.get("entrance_wall") or []:
        a, b = _seg_pts(st, scale)
        wall.append((a[0], a[1], b[0], b[1]))
        mode = "wall"
    fixed = brief.get("entrance")
    if fixed:
        wall, mode = [], "fixed"
        if isinstance(fixed, dict):
            a, b = _seg_pts(fixed, scale)
            wall.append((a[0], a[1], b[0], b[1]))
        else:
            for p in fixed:
                x, y = float(p[0]) * scale, float(p[1]) * scale
                wall.append((x, y, x, y))
    # the work frame: turned so that the longest facade (else the longest outline edge) runs along an axis
    cand = [s for s in segs if s[4] == "facade"] or [(c[0][0], c[0][1], c[1][0], c[1][1], None)
                                                       for c in zip(poly.exterior.coords[:-1], poly.exterior.coords[1:])]
    lx = max(cand, key=lambda s: math.hypot(s[2] - s[0], s[3] - s[1]))
    ang = math.degrees(math.atan2(lx[3] - lx[1], lx[2] - lx[0]))
    theta = ((ang + 45.0) % 90.0) - 45.0
    if abs(theta) < 1e-6:
        theta = 0.0
    c, s_ = math.cos(math.radians(-theta)), math.sin(math.radians(-theta))

    def rp(x, y):
        return (x * c - y * s_, x * s_ + y * c) if theta else (x, y)
    wpoly = affinity.rotate(poly, -theta, origin=(0, 0)) if theta else poly
    wsegs = [rp(a, b) + rp(c2, d) + (k,) for (a, b, c2, d, k) in segs]
    wwall = [rp(a, b) + rp(c2, d) for (a, b, c2, d) in wall]
    if theta:
        out["notes"].append(f"the outline is turned {theta:.2f} degrees off the axes: compared in a frame along its longest "
                            f"{'facade' if lx[4] else 'edge'}, results given back in the brief's frame")
    x0, y0, x1, y1 = wpoly.bounds
    r = G / 4
    nx, ny = max(1, int(math.ceil((x1 - x0) / r - 1e-9))), max(1, int(math.ceil((y1 - y0) / r - 1e-9)))
    XX, YY = np.meshgrid(x0 + (np.arange(nx) + 0.5) * r, y0 + (np.arange(ny) + 0.5) * r)
    T = shapely.contains_xy(wpoly, XX, YY)
    cen = wpoly.centroid
    out.update(mode="polygon", poly=wpoly, brief_poly=poly, theta=theta, T=T, r=r, origin=(x0, y0), edge_segs=wsegs,
               edge_segs_brief=segs, edges=None, entrance_mode=mode, wall_segs=wwall, wall_segs_brief=wall, wall_keys=None,
               area=wpoly.area, bbox=(x0, y0, x1, y1), centroid=((cen.x - x0) / r, (cen.y - y0) / r))
    return out


def to_brief_frame(target: dict, geom):
    """A shapely geometry of the work frame in the brief's frame (turned back by the work frame's angle)."""
    if not target.get("theta"):
        return geom
    from shapely import affinity
    return affinity.rotate(geom, target["theta"], origin=(0, 0))


def _pt_to_brief(target: dict, x: float, y: float):
    th = target.get("theta") or 0.0
    if not th:
        return x, y
    c, s = math.cos(math.radians(th)), math.sin(math.radians(th))
    return x * c - y * s, x * s + y * c


# ============================================================================================================ shapes ===

class ShapeGeo:
    """A candidate shape's outline in the 8 transforms (cached): cells, array, side midpoints with their edge class."""

    def __init__(self, sid: str, sh: dict):
        import numpy as np
        self.sid, self.sh = sid, sh
        self.W, self.H = sh["W"], sh["H"]
        rows = sh["rows"]
        cells = [(i, self.H - 1 - r) for r, row in enumerate(rows) for i, ch in enumerate(row) if ch == "."]
        self.cells = cells
        self.ci = np.array([c[0] for c in cells], dtype=np.int64)
        self.cj = np.array([c[1] for c in cells], dtype=np.int64)
        mids = [_side_mid(i, j, s) for (i, j, s, _f) in sh["sides"]]
        self.sx = np.array([m[0] for m in mids], dtype=float)
        self.sy = np.array([m[1] for m in mids], dtype=float)
        self.scls = [KIND_CLASS.get(f, "other") for (_i, _j, _s, f) in sh["sides"]]
        self.vert = np.array([s in ("E", "W") for (_i, _j, s, _f) in sh["sides"]], dtype=bool)
        self.area = len(cells) * CELL_M2
        self._tf: dict = {}
        self._poly = None

    def poly(self):
        """The outline as a polygon in metres, in the shape's frame."""
        if self._poly is None:
            from shapely.geometry import box
            from shapely.ops import unary_union
            self._poly = unary_union([box(i * G, j * G, (i + 1) * G, (j + 1) * G) for (i, j) in self.cells])
        return self._poly

    def tf(self, tid: str) -> dict:
        if tid in self._tf:
            return self._tf[tid]
        import numpy as np
        _, mir, k, _n = TF[tid]
        W2, H2 = tf_frame(k, self.W, self.H)
        x, y = tf_point(self.ci + 0.5, self.cj + 0.5, mir, k, self.W, self.H)
        ci, cj = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
        C = np.zeros((H2, W2), dtype=bool)
        C[cj, ci] = True
        sx, sy = tf_point(self.sx, self.sy, mir, k, self.W, self.H)
        x2, y2 = np.rint(2 * sx).astype(np.int64), np.rint(2 * sy).astype(np.int64)
        by_cls = defaultdict(list)
        keymap = {}
        for n, c in enumerate(self.scls):
            kk = _enc(int(x2[n]), int(y2[n]))
            by_cls[c].append(kk)
            keymap[kk] = c
        d = {"tid": tid, "mir": mir, "k": k, "W": W2, "H": H2, "ci": ci, "cj": cj, "C": C, "sx": sx, "sy": sy,
             "vert": self.vert if k % 2 == 0 else ~self.vert, "classes": self.scls, "keymap": keymap,
             "keys": {c: np.array(sorted(v), dtype=np.int64) for c, v in by_cls.items()},
             "centroid": (float(ci.mean()) + 0.5, float(cj.mean()) + 0.5)}
        self._tf[tid] = d
        return d

    def tf_poly(self, tid: str, ox: float, oy: float):
        """The outline polygon after the transform, its frame's origin at (ox, oy) metres."""
        from shapely import affinity
        _, mir, k, _n = TF[tid]
        Wm, Hm = self.W * G, self.H * G
        # x' = a x + b y + xo, y' = d x + e y + yo  for tf_point in metres
        ax, bx, xo = (-1.0, 0.0, Wm) if mir else (1.0, 0.0, 0.0)          # after the mirror: x1 = ax x + xo, y1 = y
        rows = {0: ((ax, 0.0, xo), (0.0, 1.0, 0.0)),
                1: ((0.0, -1.0, Hm), (ax, 0.0, xo)),
                2: ((-ax, 0.0, Wm - xo), (0.0, -1.0, Hm)),
                3: ((0.0, 1.0, 0.0), (-ax, 0.0, Wm - xo))}[k]
        (a, b, xoff), (d, e, yoff) = rows
        return affinity.affine_transform(self.poly(), [a, b, d, e, xoff + ox, yoff + oy])


# ========================================================================================================== matching ===

class _Corr:
    """Overlap of the target raster with a candidate raster for every translation (FFT), the target's transform kept per
    padded size."""

    def __init__(self, T):
        self.T = T.astype(float)
        self._c: dict = {}

    def __call__(self, C):
        import numpy as np
        P = (self.T.shape[0] + C.shape[0], self.T.shape[1] + C.shape[1])
        if P not in self._c:
            self._c[P] = np.fft.rfft2(self.T, P)
        return np.fft.irfft2(self._c[P] * np.conj(np.fft.rfft2(C.astype(float), P)), P), P


def _edge_agree_grid(target: dict, g: dict, dx, dy):
    """Per offset (arrays dx, dy in grids): how many of the brief's sides with a known kind have a side of the drawing's
    outline on them with the same kind."""
    import numpy as np
    shift = (2 * np.asarray(dx, dtype=np.int64)) * KEY_K + 2 * np.asarray(dy, dtype=np.int64)
    tot = np.zeros(len(shift), dtype=np.int64)
    by = defaultdict(list)
    for key, (cls, _sd) in target["edges"].items():
        by[cls].append(key)
    for cls, keys in by.items():
        ck = g["keys"].get(cls)
        if ck is None or not len(ck):
            continue
        sh = np.array(keys, dtype=np.int64)[None, :] - shift[:, None]
        tot += np.isin(sh, ck).sum(axis=1)
    return tot


def _edges_grid_detail(target: dict, g: dict, dx: int, dy: int) -> dict:
    """At one offset: per class of the brief [agreeing sides, known sides] and the mismatches (brief kind, drawing kind)."""
    per, mis = {}, defaultdict(int)
    sh = 2 * dx * KEY_K + 2 * dy
    for key, (cls, _sd) in target["edges"].items():
        got = g["keymap"].get(key - sh)
        pc = per.setdefault(cls, [0, 0])
        pc[1] += 1
        if got == cls:
            pc[0] += 1
        else:
            mis[(cls, got or "no wall")] += 1
    return {"per": {k: [v[0] * G, v[1] * G] for k, v in per.items()}, "mismatch": {f"{a} where the drawing has {b}": n * G for (a, b), n in sorted(mis.items())}}


def _seg_dist(px, py, ax, ay, bx, by):
    """Distance of points to segments (numpy arrays, broadcast)."""
    import numpy as np
    vx, vy = bx - ax, by - ay
    L2 = vx * vx + vy * vy
    t = np.where(L2 > 0, ((px - ax) * vx + (py - ay) * vy) / np.where(L2 > 0, L2, 1.0), 0.0)
    t = np.clip(t, 0.0, 1.0)
    return np.hypot(px - (ax + t * vx), py - (ay + t * vy))


def _edges_poly_detail(target: dict, g: dict, ox: float, oy: float) -> dict:
    """Polygon mode: the brief's edges sampled every 0.3125 m; a sample agrees when the nearest parallel side of the
    drawing's outline (placed with its origin at ox, oy metres) lies within 0.35 m and has the same kind."""
    import numpy as np
    P, U, Wt, K = [], [], [], []
    for (ax, ay, bx, by, cls) in target["edge_segs"]:
        L = math.hypot(bx - ax, by - ay)
        if L <= 0:
            continue
        n = max(1, int(round(L / (G / 2))))
        for q in range(n):
            f = (q + 0.5) / n
            P.append((ax + f * (bx - ax), ay + f * (by - ay)))
            U.append((abs(bx - ax) / L, abs(by - ay) / L))
            Wt.append(L / n)
            K.append(cls)
    per, mis = {}, defaultdict(float)
    if not P:
        return {"per": per, "mismatch": {}}
    P, U = np.array(P), np.array(U)
    sx, sy = g["sx"] * G + ox, g["sy"] * G + oy
    vert = g["vert"]
    hx, hy = np.where(vert, 0.0, G / 2), np.where(vert, G / 2, 0.0)
    d = _seg_dist(P[:, 0:1], P[:, 1:2], (sx - hx)[None, :], (sy - hy)[None, :], (sx + hx)[None, :], (sy + hy)[None, :])
    par = np.where(vert[None, :], U[:, 1:2] > 0.95, U[:, 0:1] > 0.95)
    d = np.where(par, d, np.inf)
    best = d.argmin(axis=1)
    ok = d[np.arange(len(P)), best] <= 0.35
    for n in range(len(P)):
        got = g["classes"][best[n]] if ok[n] else "no wall"
        pc = per.setdefault(K[n], [0.0, 0.0])
        pc[1] += Wt[n]
        if got == K[n]:
            pc[0] += Wt[n]
        else:
            mis[f"{K[n]} where the drawing has {got}"] += Wt[n]
    return {"per": per, "mismatch": dict(sorted(mis.items()))}


def match_shape(target: dict, geo: ShapeGeo, tid: str, corr: _Corr) -> dict | None:
    """The best translation of one shape in one transform and the four outline parts (overlap, area, size, edges)."""
    import numpy as np
    g = geo.tf(tid)
    k = 1 if target["mode"] == "grid" else 4
    C = g["C"] if k == 1 else np.kron(g["C"], np.ones((k, k), dtype=bool))
    cr, P = corr(C)
    ov = np.rint(cr).astype(np.int64)
    m = int(ov.max())
    if m <= 0:
        return None
    Ht, Wt = target["T"].shape
    uu, vv = np.nonzero(ov == m)
    dy = np.where(uu < Ht, uu, uu - P[0])
    dx = np.where(vv < Wt, vv, vv - P[1])
    cx, cy = g["centroid"][0] * k, g["centroid"][1] * k
    tx, ty = target["centroid"]
    dist = np.hypot(dx - (tx - cx), dy - (ty - cy))
    order = np.argsort(dist, kind="stable")[:40]
    dx, dy = dx[order], dy[order]
    pick = 0
    if target["mode"] == "grid" and target["edges"]:
        agree = _edge_agree_grid(target, g, dx, dy)
        pick = int(np.flatnonzero(agree == agree.max())[0])
    dx, dy = int(dx[pick]), int(dy[pick])
    At, Ac = target["area"], geo.area
    if target["mode"] == "grid":
        inter = m * CELL_M2
        ox, oy = dx * G, dy * G
        ed = _edges_grid_detail(target, g, dx, dy) if target["edges"] else None
    else:
        ox, oy = target["origin"][0] + dx * target["r"], target["origin"][1] + dy * target["r"]
        inter = target["poly"].intersection(geo.tf_poly(tid, ox, oy)).area
        ed = _edges_poly_detail(target, g, ox, oy) if target["edge_segs"] else None
    wt, ht = target["bbox"][2] - target["bbox"][0], target["bbox"][3] - target["bbox"][1]
    wc, hc = g["W"] * G, g["H"] * G
    parts = {"overlap": 2 * inter / (At + Ac), "area": 1 - abs(At - Ac) / max(At, Ac),
             "size": (min(wt, wc) / max(wt, wc) + min(ht, hc) / max(ht, hc)) / 2, "edges": None}
    if ed is not None:
        known = sum(v[1] for v in ed["per"].values())
        parts["edges"] = (sum(v[0] for v in ed["per"].values()) / known) if known else None
    return {"shape": geo.sid, "tid": tid, "dx": dx, "dy": dy, "ox": ox, "oy": oy, "inter": inter, "At": At, "Ac": Ac,
            "dims_t": (wt, ht), "dims_c": (wc, hc), "parts": parts, "edges": ed, "n_ties": int(len(uu))}


def entrance_part(target: dict, geo: ShapeGeo, mt: dict, sides) -> dict | None:
    """The entrance part of one placement: 1 when every side of its entrance lies on the brief's entrance wall, falling to
    0 at 5 m (the largest distance of an entrance side's midpoint to the wall). None when the brief gives no entrance."""
    if not target["wall_segs"]:
        return None
    if not sides:
        return {"value": 0.0, "d_m": None, "on_wall": False, "points": []}
    import numpy as np
    g = geo.tf(mt["tid"])
    mids = [_side_mid(i, j, s) for (i, j, s) in sides]
    x, y = tf_point(np.array([m[0] for m in mids]), np.array([m[1] for m in mids]), g["mir"], g["k"], geo.W, geo.H)
    px, py = x * G + mt["ox"], y * G + mt["oy"]
    if target["mode"] == "grid":
        keys = {_enc(round(2 * (x[n] + mt["dx"])), round(2 * (y[n] + mt["dy"]))) for n in range(len(x))}
        if keys <= target["wall_keys"]:
            return {"value": 1.0, "d_m": 0.0, "on_wall": True, "points": list(zip(px.tolist(), py.tolist()))}
    W = np.array(target["wall_segs"], dtype=float)
    d = _seg_dist(px[:, None], py[:, None], W[None, :, 0], W[None, :, 1], W[None, :, 2], W[None, :, 3]).min(axis=1)
    dm = float(d.max())
    if dm < 1e-6:
        return {"value": 1.0, "d_m": 0.0, "on_wall": True, "points": list(zip(px.tolist(), py.tolist()))}
    return {"value": max(0.0, 1.0 - dm / ENTRANCE_ZERO_M), "d_m": dm, "on_wall": False, "points": list(zip(px.tolist(), py.tolist()))}


def total(parts: dict) -> tuple[float, dict]:
    """(score 0 to 100, points per part): the weighted mean of the parts given (a part None is left out)."""
    have = {k: v for k, v in parts.items() if v is not None}
    wsum = sum(WEIGHTS[k] for k in have)
    pts = {k: 100.0 * WEIGHTS[k] * v / wsum for k, v in have.items()} if wsum else {}
    return sum(pts.values()), pts


# ============================================================================================================ search ===

def _passes(r: dict, judge: str) -> bool:
    rel = any(r["release"].values())
    return {"either": bool(r["base"]) or rel, "base": bool(r["base"]), "release": rel, "all": True}[judge]


def _version_rank(r: dict) -> int:
    return 2 if r["base"] else (1 if any(r["release"].values()) else 0)


def neighbour(t: str) -> list[str]:
    k = TYPES.index(t)
    return [TYPES[x] for x in (k - 1, k + 1) if 0 <= x < len(TYPES)]


def search(brief: dict, home=None, *, n: int = 5, types=None, neighbour_types: bool = False, judge: str = "either",
           index: dict | None = None, log=None, out_dir=None, pictures: bool = True) -> dict:
    """The `n` archive designs most similar to the brief, with everything a design agent needs (module docstring). With
    `out_dir`, each candidate's plan (`<rank>.layout.json`), its picture (`<rank>.png`) and `similar.json` are written there."""
    t0 = time.time()
    if judge not in JUDGE:
        raise SimilarError(f"--judge must be one of {', '.join(JUDGE)}")
    idx = index if index is not None else load_index(home, log=log)
    t_idx = time.time() - t0
    target = target_of(brief)
    asked = brief.get("apartment_type")
    want = list(types) if types else ([asked] if asked else [])
    if not want:
        raise SimilarError("the brief gives no apartment_type: name the types with --types")
    bad = [t for t in want if t not in TYPES]
    if bad:
        raise SimilarError(f"unknown apartment types {bad}: use {', '.join(TYPES)}")
    if neighbour_types:
        want = sorted(set(want) | {x for t in want for x in neighbour(t)}, key=TYPES.index)
    rows = [r for r in idx["placements"] if r["type"] in want and r["parse_ok"] and not r["fp"] and _passes(r, judge)]
    corr = _Corr(target["T"])
    geos: dict = {}
    matches: dict = {}

    def mt_of(sid, tid):
        key = (sid, tid)
        if key not in matches:
            if sid not in geos:
                geos[sid] = ShapeGeo(sid, idx["shapes"][sid])
            matches[key] = match_shape(target, geos[sid], tid, corr)
        return matches[key]
    ent_cache: dict = {}
    best_of_design: dict = {}
    slot_of = {(x["drawn"], x["shape"], x["sym"]): x["slots"] for x in idx["placements"] if x["slots"]}
    src = ((brief.get("extra") or {}).get("source") or {}).get("value") if isinstance((brief.get("extra") or {}).get("source"), dict) else None
    own_shape = src.get("shape_id") if isinstance(src, dict) else None
    for r in rows:
        sid = r["shape"]
        etup = tuple(tuple(x) for x in r["entrance"])
        bestp = None
        for (tid, _m, _k, _n) in TRANSFORMS:
            mt = mt_of(sid, tid)
            if mt is None:
                continue
            ek = (sid, tid, etup)
            if ek not in ent_cache:
                ent_cache[ek] = entrance_part(target, geos[sid], mt, r["entrance"])
            ep = ent_cache[ek]
            parts = dict(mt["parts"], entrance=None if ep is None else ep["value"])
            sc, _pts = total(parts)
            if bestp is None or sc > bestp[0] + 1e-9:
                bestp = (sc, tid)
        if bestp is None:
            continue
        fur = (r["measures"] or {}).get("furniture_score")
        # ties: drawn for the brief's own archive shape, the better door version (AR24), a release slot, a brief record,
        # the asked type, the furniture score
        key = (round(bestp[0], 6), r["shape"] == own_shape, _version_rank(r), bool(r["slots"] or slot_of.get((r["design"], sid, r["sym"]))),
               bool(idx["shapes"][sid]["links"]), r["type"] == asked, fur if fur is not None else -1.0)
        cur = best_of_design.get(r["design"])
        if cur is None or key > cur[0] or (key == cur[0] and r["pl"] < cur[1]["pl"]):
            best_of_design[r["design"]] = (key, r, bestp[1])
    ranked = sorted(best_of_design.values(), key=lambda x: tuple(-float(v) for v in x[0]) + (x[1]["pl"],))
    t_rank = time.time() - t0 - t_idx
    from ..evals.status import Archive
    A = Archive(_home(home))
    od = Path(out_dir) if out_dir is not None else None
    if od is not None:
        od.mkdir(parents=True, exist_ok=True)
    out = []
    for rank, (key, r, tid) in enumerate(ranked[:n], start=1):
        mt = matches[(r["shape"], tid)]
        ep = ent_cache[(r["shape"], tid, tuple(tuple(x) for x in r["entrance"]))]
        out.append(candidate(rank, target, brief, geos[r["shape"]], mt, ep, r, idx, A, slot_of, od, pictures))
    res = {"format": "stc-floorplan-similar@1", "brief_id": brief.get("id"), "mode": target["mode"], "notes": target["notes"],
           "types": want, "type_asked": asked, "judge": judge, "weights": WEIGHTS,
           "target": {"area_m2": round(target["area"], 3),
                      "size_m": [round(target["bbox"][2] - target["bbox"][0], 3), round(target["bbox"][3] - target["bbox"][1], 3)],
                      "edges_known_m": round(sum(math.hypot(s[2] - s[0], s[3] - s[1]) for s in target["edge_segs"]), 3),
                      "entrance": target["entrance_mode"]},
           "pool": {"placements": len(rows), "designs": len(best_of_design), "shapes": len(geos)},
           "index": {"path": idx.get("path"), "built": idx.get("built"), "build_s": idx.get("build_s"), "counts": idx.get("counts")},
           "time_s": {"index": round(t_idx, 2), "rank": round(t_rank, 2), "total": None}, "candidates": out}
    res["time_s"]["total"] = round(time.time() - t0, 2)
    if od is not None:
        (od / "similar.json").write_text(json.dumps(res, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        res["file"] = str(od / "similar.json")
    return res


# ========================================================================================================= candidate ===

def _where(cx: float, cy: float, bbox) -> str:
    """Where a point lies in the brief's outline, in the protocol's side letters (N above, E to the right)."""
    x0, y0, x1, y1 = bbox
    fx = (cx - x0) / max(x1 - x0, 1e-9)
    fy = (cy - y0) / max(y1 - y0, 1e-9)
    v = "S" if fy < 1 / 3 else ("N" if fy > 2 / 3 else "")
    h = "W" if fx < 1 / 3 else ("E" if fx > 2 / 3 else "")
    if v and h:
        return f"at the {v}{h} corner"
    if v or h:
        return f"at the {v or h} side"
    return "in the middle"


def _components(cells) -> list[list]:
    cells = set(cells)
    out, seen = [], set()
    for c in sorted(cells):
        if c in seen:
            continue
        comp, stack = [], [c]
        seen.add(c)
        while stack:
            i, j = stack.pop()
            comp.append((i, j))
            for nb in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if nb in cells and nb not in seen:
                    seen.add(nb)
                    stack.append(nb)
        out.append(sorted(comp))
    return out


def _cell_pieces(cells: dict, target: dict, legend: dict) -> list[dict]:
    """Connected pieces of cells {cell: room char}: area, extent (grid units and metres), where, the rooms concerned."""
    out = []
    for comp in _components(cells):
        xs = [c[0] for c in comp]
        ys = [c[1] for c in comp]
        rooms = defaultdict(int)
        for c in comp:
            rooms[cells[c]] += 1
        cx = (sum(xs) / len(xs) + 0.5) * G
        cy = (sum(ys) / len(ys) + 0.5) * G
        out.append({"area_m2": round(len(comp) * CELL_M2, 3), "cells": len(comp),
                    "x": [min(xs), max(xs) + 1], "y": [min(ys), max(ys) + 1],
                    "x_m": [round(min(xs) * G, 3), round((max(xs) + 1) * G, 3)], "y_m": [round(min(ys) * G, 3), round((max(ys) + 1) * G, 3)],
                    "where": _where(cx, cy, target["bbox"]),
                    "rooms": {ch: f"{legend.get(ch, '?')} {n * CELL_M2:.2f} m2" for ch, n in sorted(rooms.items())}})
    return sorted(out, key=lambda p: -p["area_m2"])


def _geom_pieces(geom, target: dict, rooms_w: dict, legend: dict, touching: bool) -> list[dict]:
    """Polygon mode: the pieces of a geometry (work frame) of at least 0.01 m2, given in the brief's frame."""
    parts = [] if geom.is_empty else (list(geom.geoms) if hasattr(geom, "geoms") else [geom])
    out = []
    for p in parts:
        if p.geom_type != "Polygon" or p.area < 0.01:
            continue
        b = to_brief_frame(target, p)
        x0, y0, x1, y1 = b.bounds
        c = b.centroid
        rooms = {}
        for ch, rg in rooms_w.items():
            if touching:
                if rg.distance(p) < 1e-6:
                    rooms[ch] = legend.get(ch, "?")
            else:
                a = rg.intersection(p).area
                if a >= 0.005:
                    rooms[ch] = f"{legend.get(ch, '?')} {a:.2f} m2"
        out.append({"area_m2": round(p.area, 3), "x_m": [round(x0, 3), round(x1, 3)], "y_m": [round(y0, 3), round(y1, 3)],
                    "where": _where(c.x, c.y, target["brief_poly"].bounds), ("next_to" if touching else "rooms"): dict(sorted(rooms.items()))})
    return sorted(out, key=lambda p: -p["area_m2"])


def _door_entries(lay: dict, g: dict, W: int, H: int):
    """The drawing's doors after the transform: (room, from, x, y, origin) in grid units of the transformed frame; an
    entrance entry's `from` is `entrance`."""
    from ..archive import doors as D
    out = []
    for d in lay.get("doors") or []:
        ent = D.is_entrance(d)
        x, y = tf_point(float(d["at"][0]), float(d["at"][1]), g["mir"], g["k"], W, H)
        out.append((d["room"], "entrance" if ent else d["from"], float(x), float(y), d.get("origin", "designed")))
    return out


def _side_cells(x: float, y: float):
    """The two cells beside a side midpoint (grid units), or None for a point that is no side midpoint."""
    x2, y2 = int(round(2 * x)), int(round(2 * y))
    if abs(2 * x - x2) > 1e-6 or abs(2 * y - y2) > 1e-6 or (x2 + y2) % 2 == 0:
        return None
    if x2 % 2 == 0:
        i, j = x2 // 2, (y2 - 1) // 2
        return (i - 1, j), (i, j)
    i, j = (x2 - 1) // 2, y2 // 2
    return (i, j - 1), (i, j)


def _place_grid(target: dict, cand: dict, lay: dict, g: dict, geo: ShapeGeo, mt: dict, ent_sides=None) -> dict:
    """Grid mode: the drawing on the brief's cells. Cells outside the outline are dropped (they stick out); cells of the
    outline the drawing does not cover (gaps) are given to the neighbouring rooms, breadth first, so the draft is a whole
    plan the checker can read; doors whose cells were dropped are left out."""
    from collections import deque
    dx, dy = mt["dx"], mt["dy"]
    tc = target["cells"]
    legend = dict(lay["legend"])
    cc = {(i + dx, j + dy): ch for (i, j), ch in cand.items()}
    plan = {c: ch for c, ch in cc.items() if c in tc}
    sticks = {c: ch for c, ch in cc.items() if c not in tc}
    gaps = {}
    q = deque(sorted(plan, key=lambda c: (-c[1], c[0])))
    while q:
        c = q.popleft()
        for nb in ((c[0], c[1] + 1), (c[0] + 1, c[1]), (c[0], c[1] - 1), (c[0] - 1, c[1])):
            if nb in tc and nb not in plan:
                plan[nb] = plan[c]
                gaps[nb] = plan[c]
                q.append(nb)
    unfilled = sorted(tc - set(plan))
    W, H = target["W"], target["H"]
    grid = ["".join(("?" if (i, j) not in plan else plan[(i, j)]) if (i, j) in tc else "#" for i in range(W)) for j in range(H - 1, -1, -1)]
    chars = {ch for ch in plan.values()}
    lost = sorted(set(cand.values()) - chars)
    doors, dropped = [], []
    ent_keys, n_inferred, app_ent = [], set(), False
    groups = defaultdict(int)
    for (room, frm, x, y, origin) in _door_entries(lay, g, geo.W, geo.H):
        x, y = x + dx, y + dy
        sc = _side_cells(x, y)
        if frm == "entrance":
            if sc is None:
                ok = False
            else:
                inside = [c for c in sc if c in tc]
                ok = len(inside) == 1 and plan.get(inside[0]) == room
                if ok:
                    ent_keys.append(_enc(round(2 * x), round(2 * y)))
            app_ent = app_ent or origin == "app"
        elif sc is None:      # an old point door (a grid point): kept when both rooms remain
            ok = room in chars and frm in chars
        else:
            ok = {plan.get(sc[0]), plan.get(sc[1])} == {room, frm} and sc[0] in cc and sc[1] in cc
        e = {"room": room, "from": frm, "at": [_num(x), _num(y)]}
        if ok:
            doors.append(e)
            groups[(room, frm)] += 1
            if origin == "inferred":
                n_inferred.add((room, frm))
        else:
            dropped.append(e)
    ent_from = "drawing" if ent_keys else None
    if not ent_keys and ent_sides is not None and target["wall_keys"]:
        # the drawing has no entrance entry of its own (it was measured with its shape's default door): take 2 consecutive
        # sides of that door when they land on the brief's entrance wall and open into one room
        mids = []
        for (i, j, s) in ent_sides:
            mx_, my_ = _side_mid(i, j, s)
            x, y = tf_point(mx_, my_, g["mir"], g["k"], geo.W, geo.H)
            mids.append((float(x) + dx, float(y) + dy))
        mids.sort()
        for a, b in zip(mids, mids[1:]):
            if abs(math.hypot(a[0] - b[0], a[1] - b[1]) - 1.0) > 1e-6 or (a[0] != b[0] and a[1] != b[1]):
                continue
            ka, kb = _enc(round(2 * a[0]), round(2 * a[1])), _enc(round(2 * b[0]), round(2 * b[1]))
            ca, cb = _side_cells(*a), _side_cells(*b)
            if ka not in target["wall_keys"] or kb not in target["wall_keys"] or ca is None or cb is None:
                continue
            ia = [c for c in ca if c in tc]
            ib = [c for c in cb if c in tc]
            if len(ia) == 1 and len(ib) == 1 and plan.get(ia[0]) and plan.get(ia[0]) == plan.get(ib[0]):
                room = plan[ia[0]]
                for p_ in (a, b):
                    doors.append({"room": room, "from": "entrance", "at": [_num(p_[0]), _num(p_[1])]})
                groups[(room, "entrance")] += 2
                ent_keys += [ka, kb]
                ent_from = "the shape's default door (2 of its sides)"
                break

        def inside_room(p_):
            k_, c_ = _enc(round(2 * p_[0]), round(2 * p_[1])), _side_cells(*p_)
            if k_ not in target["wall_keys"] or c_ is None:
                return None
            ins = [c for c in c_ if c in tc]
            return plan.get(ins[0]) if len(ins) == 1 else None
        for a in ([] if ent_keys else mids):
            room = inside_room(a)
            if room is None:
                continue
            along_y = abs(a[0] - round(a[0])) < 1e-9          # a side on a vertical line runs along y
            nbs = [(a[0], a[1] - 1), (a[0], a[1] + 1)] if along_y else [(a[0] - 1, a[1]), (a[0] + 1, a[1])]
            b = next((q for q in nbs if inside_room(q) == room), None)
            if b is None:
                continue
            for p_ in sorted([a, b]):
                doors.append({"room": room, "from": "entrance", "at": [_num(p_[0]), _num(p_[1])]})
                ent_keys.append(_enc(round(2 * p_[0]), round(2 * p_[1])))
            groups[(room, "entrance")] += 2
            ent_from = "the shape's default door, widened to 2 cell sides along the entrance wall"
            break
    point = sorted(f"{r}<-{f}" for (r, f), k in groups.items() if f != "entrance" and k == 1)
    n_ent = sum(k for (_r, f), k in groups.items() if f == "entrance")
    on_wall = bool(ent_keys) and target["wall_keys"] is not None and set(ent_keys) <= target["wall_keys"]
    pl_legend = {ch: legend.get(ch, "?") for ch in sorted(chars)}
    fit = {"exact": not sticks and not gaps, "overlap_m2": round(len(cc.keys() & tc) * CELL_M2, 3),
           "sticks_out_m2": round(len(sticks) * CELL_M2, 3), "gaps_m2": round(len(gaps) * CELL_M2 + len(unfilled) * CELL_M2, 3),
           "sticks_out": _cell_pieces(sticks, target, legend), "gaps": _cell_pieces(gaps, target, legend),
           "gaps_given_to": "the neighbouring rooms (breadth first), so the draft is a whole plan",
           "rooms_lost": {ch: legend.get(ch, "?") for ch in lost}, "doors_dropped": dropped, "unfilled_cells": [list(c) for c in unfilled]}
    door_notes = {"point_doors": point, "inferred_doors": sorted(f"{r}<-{f}" for (r, f) in n_inferred),
                  "entrance_entries": n_ent, "entrance_on_wall": on_wall, "entrance_is_app_door": app_ent,
                  "entrance_kept": bool(ent_keys), "entrance_from": ent_from}
    plan_doc = {"legend": pl_legend, "grid": grid, "doors": doors}
    # geometry for the picture (metres, the brief's frame = the grid frame)
    from shapely.geometry import box
    from shapely.ops import unary_union
    rooms_geo = {}
    for ch in sorted(set(cc.values())):
        rooms_geo[ch] = unary_union([box(i * G, j * G, (i + 1) * G, (j + 1) * G) for (i, j), c in cc.items() if c == ch])
    pic = {"rooms": rooms_geo, "legend": legend,
           "sticks": unary_union([box(i * G, j * G, (i + 1) * G, (j + 1) * G) for (i, j) in sticks]) if sticks else None,
           "gaps": unary_union([box(i * G, j * G, (i + 1) * G, (j + 1) * G) for (i, j) in gaps]) if gaps else None}
    return {"plan": plan_doc, "form": "cells", "fit": fit, "doors": door_notes, "pic": pic}


def _place_poly(target: dict, cand: dict, lay: dict, g: dict, geo: ShapeGeo, mt: dict, ent_sides=None) -> dict:
    """Polygon mode: the drawing's rooms as polygons on the brief's outline (cut to it); the gaps stay empty."""
    from shapely.geometry import Point, box
    from shapely.ops import unary_union
    ox, oy = mt["ox"], mt["oy"]
    legend = dict(lay["legend"])
    rooms_w = {}
    for ch in sorted(set(cand.values())):
        rooms_w[ch] = unary_union([box(ox + i * G, oy + j * G, ox + (i + 1) * G, oy + (j + 1) * G) for (i, j), c in cand.items() if c == ch])
    union = unary_union(list(rooms_w.values()))
    tw = target["poly"]
    sticks_w, gaps_w = union.difference(tw), tw.difference(union)
    tb = target["brief_poly"]
    rooms_b = {ch: to_brief_frame(target, gm) for ch, gm in rooms_w.items()}
    rooms_out, lost, split, kept_geo = [], {}, {}, {}
    for ch, gm in rooms_b.items():
        cut = gm.intersection(tb)
        pieces = [] if cut.is_empty else ([p for p in cut.geoms if p.geom_type == "Polygon"] if hasattr(cut, "geoms") else [cut])
        pieces = [p for p in pieces if p.area >= 0.01]
        if not pieces:
            lost[ch] = legend.get(ch, "?")
            continue
        big = max(pieces, key=lambda p: p.area)
        if len(pieces) > 1:
            split[ch] = round(sum(p.area for p in pieces) - big.area, 3)
        from shapely.geometry.polygon import orient
        big = orient(big, 1.0)
        kept_geo[ch] = big
        rooms_out.append({"id": ch, "type": legend.get(ch, "?"),
                          "polygon_m": [[round(x, 4), round(y, 4)] for (x, y) in list(big.exterior.coords)[:-1]]})
    doors, dropped = [], []
    grp = defaultdict(list)
    for (room, frm, x, y, origin) in _door_entries(lay, g, geo.W, geo.H):
        grp[(room, frm)].append((x, y, origin))
    kept_rooms = {r["id"] for r in rooms_out}
    n_point, ent_on, ent_kept, app_ent = [], [], False, False
    bnd = tb.exterior
    for (room, frm), ents in grp.items():
        segs = []
        for (x, y, origin) in ents:
            app_ent = app_ent or (frm == "entrance" and origin == "app")
            x2, y2 = round(2 * x), round(2 * y)
            if x2 % 2 == 0 and y2 % 2 == 0:              # an old point door at a grid point
                a = b = (x, y)
            elif x2 % 2 == 0:
                a, b = (x, y - 0.5), (x, y + 0.5)
            else:
                a, b = (x - 0.5, y), (x + 0.5, y)
            pa = _pt_to_brief(target, a[0] * G + ox, a[1] * G + oy)
            pb = _pt_to_brief(target, b[0] * G + ox, b[1] * G + oy)
            segs.append((pa, pb))
        pts = [p for s in segs for p in s]
        (ax_, ay_), (bx_, by_) = segs[0]
        L = math.hypot(bx_ - ax_, by_ - ay_)
        if L > 1e-9 and len(segs) > 1:
            ux, uy = (bx_ - ax_) / L, (by_ - ay_) / L
            collinear = all(abs((p[0] - ax_) * uy - (p[1] - ay_) * ux) < 1e-6 for p in pts)
            t = sorted(((p[0] - ax_) * ux + (p[1] - ay_) * uy, p) for p in pts)
            pieces = [(t[0][1], t[-1][1])] if collinear else segs
        else:
            pieces = segs
        for (a, b) in pieces:
            mid = Point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            if frm == "entrance":
                ok = bnd.distance(mid) < 0.05 and room in kept_rooms
                if ok:
                    ent_kept = True
                    W_ = target["wall_segs_brief"]
                    if W_:
                        import numpy as np
                        Wa = np.array(W_, dtype=float)
                        dd = _seg_dist(np.array([mid.x]), np.array([mid.y]), Wa[:, 0], Wa[:, 1], Wa[:, 2], Wa[:, 3]).min()
                        ent_on.append(float(dd) < 0.05)
            else:
                ok = room in kept_rooms and frm in kept_rooms and tb.buffer(1e-6).contains(mid)
            e = {"room": room, "from": frm, "from_m": [round(a[0], 4), round(a[1], 4)], "to_m": [round(b[0], 4), round(b[1], 4)]}
            (doors if ok else dropped).append(e)
            if ok and frm != "entrance" and a == b:
                n_point.append(f"{room}<-{frm}")
    ent_from = "drawing" if ent_kept else None
    if not ent_kept and ent_sides:
        # no entrance entry of its own (measured with its shape's default door): that door, when it lands on the outline
        pts = []
        for (i, j, sd) in ent_sides:
            for (ex, ey) in _side_ends(i, j, sd):
                x, y = tf_point(float(ex), float(ey), g["mir"], g["k"], geo.W, geo.H)
                pts.append(_pt_to_brief(target, float(x) * G + ox, float(y) * G + oy))
        a, b = min(pts), max(pts)
        mid = Point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        near = [ch for ch, gm in kept_geo.items() if gm.distance(mid) < 0.05]
        if bnd.distance(mid) < 0.05 and len(near) == 1:
            doors.append({"room": near[0], "from": "entrance", "from_m": [round(a[0], 4), round(a[1], 4)],
                          "to_m": [round(b[0], 4), round(b[1], 4)]})
            ent_kept, ent_from = True, "the shape's default door"
            W_ = target["wall_segs_brief"]
            if W_:
                import numpy as np
                Wa = np.array(W_, dtype=float)
                ent_on.append(float(_seg_dist(np.array([mid.x]), np.array([mid.y]), Wa[:, 0], Wa[:, 1], Wa[:, 2], Wa[:, 3]).min()) < 0.05)
    fit = {"exact": sticks_w.area < 0.01 and gaps_w.area < 0.01, "overlap_m2": round(union.intersection(tw).area, 3),
           "sticks_out_m2": round(sticks_w.area, 3), "gaps_m2": round(gaps_w.area, 3),
           "sticks_out": _geom_pieces(sticks_w, target, rooms_w, legend, False),
           "gaps": _geom_pieces(gaps_w, target, rooms_w, legend, True), "gaps_given_to": "nobody: left empty in the draft",
           "rooms_lost": lost, "rooms_split_m2_dropped": split, "doors_dropped": dropped}
    door_notes = {"point_doors": sorted(n_point), "inferred_doors": [], "entrance_on_wall": bool(ent_on) and all(ent_on),
                  "entrance_is_app_door": app_ent, "entrance_kept": ent_kept, "entrance_entries": None, "entrance_from": ent_from}
    pic = {"rooms": rooms_b, "legend": legend, "sticks": to_brief_frame(target, sticks_w) if sticks_w.area >= 0.01 else None,
           "gaps": to_brief_frame(target, gaps_w) if gaps_w.area >= 0.01 else None}
    return {"plan": {"form": "polygons_m", "rooms": rooms_out, "doors": doors}, "form": "polygons_m", "fit": fit,
            "doors": door_notes, "pic": pic}


def _label(r: dict, idx: dict, slot_of: dict) -> tuple[str, list]:
    """A short name of the candidate and the release slots of its design on this shape (the original's, for a moved
    version)."""
    slots = r["slots"] or slot_of.get((r["design"], r["shape"], r["sym"])) or []
    links = idx["shapes"][r["shape"]]["links"]
    if slots:
        b, rec, slot = slots[0]
        lab = f"{b} {rec} {slot}" + (" (doors moved)" if r["moved"] else "")
    elif links:
        lab = f"{links[0][0]} {links[0][2]}, drawing {r['drawn'][:12]}"
    else:
        lab = f"archive drawing {r['drawn'][:12]}"
    return lab, slots


def _parts_text(mt: dict, ep: dict | None, parts: dict, pts: dict) -> dict:
    out = {}
    At, Ac, I = mt["At"], mt["Ac"], mt["inter"]
    (wt, ht), (wc, hc) = mt["dims_t"], mt["dims_c"]
    wsum = sum(WEIGHTS[k] for k, v in parts.items() if v is not None)
    txt = {"overlap": f"{parts['overlap']:.0%} of both outlines overlap (the drawing covers {I / At:.0%} of the brief's outline; "
                      f"{I / Ac:.0%} of the drawing lies inside it)",
           "area": f"{Ac:.1f} m2 against {At:.1f} m2",
           "size": f"{wc:.2f} x {hc:.2f} m against {wt:.2f} x {ht:.2f} m"}
    if parts["edges"] is None:
        txt["edges"] = "not counted: the brief gives no edge kinds"
    else:
        per = mt["edges"]["per"]
        known = sum(v[1] for v in per.values())
        txt["edges"] = (f"{parts['edges']:.0%} of the {known:.1f} m of outline with a known kind agree ("
                        + ", ".join(f"{c} {v[0] / v[1]:.0%}" for c, v in sorted(per.items()) if v[1]) + ")")
    if ep is None:
        txt["entrance"] = "not counted: the brief gives no entrance"
    elif ep["d_m"] is None:
        txt["entrance"] = "the drawing has no entrance"
    elif ep["on_wall"]:
        txt["entrance"] = "the entrance lies on the entrance wall"
    else:
        txt["entrance"] = f"the entrance lies {ep['d_m']:.2f} m from the entrance wall"
    for k in WEIGHTS:
        v = parts.get(k)
        out[k] = {"value": None if v is None else round(v, 4), "weight": WEIGHTS[k],
                  "of": None if v is None else round(100 * WEIGHTS[k] / wsum, 2), "points": None if v is None else round(pts[k], 2),
                  "text": txt[k]}
    return out


def _adapt(placed: dict, parts: dict, ep: dict | None, mt: dict, r: dict, asked, mode: str) -> str:
    fit, dn = placed["fit"], placed["doors"]
    todo = []
    if r["type"] != asked and asked:
        todo.append(f"the drawing is a {r['type']} apartment, the brief asks for a {asked}")
    for p in fit["sticks_out"][:3]:
        todo.append(f"cut back {p['area_m2']:.2f} m2 that sticks out {p['where']} ({', '.join(p['rooms'])})")
    if len(fit["sticks_out"]) > 3:
        todo.append(f"and {len(fit['sticks_out']) - 3} smaller pieces that stick out")
    gap_how = "the draft gives them to the neighbouring rooms" if mode == "grid" else "left empty in the draft"
    if fit["gaps"]:
        where = "; ".join(f"{p['area_m2']:.2f} m2 {p['where']}" for p in fit["gaps"][:3])
        todo.append(f"fill {fit['gaps_m2']:.2f} m2 of gaps ({where}; {gap_how})")
    if fit["rooms_lost"]:
        todo.append("rooms lying wholly outside are dropped: " + ", ".join(f"{c} ({t})" for c, t in fit["rooms_lost"].items()))
    if parts.get("edges") is not None and parts["edges"] < 0.999 and mt.get("edges"):
        mis = mt["edges"]["mismatch"]
        top = sorted(mis.items(), key=lambda kv: -kv[1])[:2]
        todo.append("the edge kinds differ on " + f"{sum(mis.values()):.1f} m (" + "; ".join(f"{k} {v:.1f} m" for k, v in top)
                    + "): check windows and daylight")
    if ep is not None:
        if not dn["entrance_kept"]:
            todo.append("draw the entrance (2 cell sides) on the entrance wall: the drawing's entrance does not lie on it here")
        elif not dn["entrance_on_wall"]:
            todo.append(f"move the entrance onto the entrance wall (it lies {ep['d_m']:.1f} m away)" if ep["d_m"] else
                        "move the entrance onto the entrance wall")
        elif dn.get("entrance_entries") not in (None, 2):
            todo.append(f"draw the entrance as exactly 2 cell sides (it has {dn['entrance_entries']}: the building's default door)")
    if dn["point_doors"]:
        todo.append(f"redraw {len(dn['point_doors'])} single-point doors as doors of 2 cell sides ({', '.join(dn['point_doors'][:6])})")
    if dn["inferred_doors"]:
        todo.append(f"{len(dn['inferred_doors'])} doors were added by the archive's door inference, not drawn: check them")
    if fit["doors_dropped"]:
        todo.append(f"{len(fit['doors_dropped'])} door entries fell on dropped cells and were left out: redraw those doors")
    info = ""
    if dn.get("entrance_from") not in (None, "drawing"):
        info = f" (the entrance is {dn['entrance_from']})"
    if not todo:
        return f"Fits as it is: pick and place, then check it{info}."
    return "Adapt: " + "; ".join(todo) + f"{info}."


def candidate(rank: int, target: dict, brief: dict, geo: ShapeGeo, mt: dict, ep: dict | None, r: dict, idx: dict, A,
              slot_of: dict, out_dir: Path | None, pictures: bool) -> dict:
    from ..archive import doors as D
    doc = A.drawing(r["hash"])
    if doc.get("format") == 2:
        # H233: the similar search moves cells and doors onto another outline (turns, offsets, dropped and filled cells);
        # it does not carry room lines and free walls, so a drawing of format 2 is refused rather than drafted without
        # them. None reaches it today: the index holds measured placements, and a format-2 drawing has none
        # (`Library.measure_missing` refuses it).
        raise ValueError(f"similar: drawing {r['hash']} is of format 2 (room lines, free walls), which the similar search "
                         "cannot place on another outline yet")
    parts = dict(mt["parts"], entrance=None if ep is None else ep["value"])
    sc, pts = total(parts)
    lay = D.placed_layout(doc, r["sym"])
    g = geo.tf(mt["tid"])
    cand = {}
    for ri, row in enumerate(lay["grid"]):
        j = geo.H - 1 - ri
        for i, ch in enumerate(row):
            if ch != "#":
                x, y = tf_point(i + 0.5, j + 0.5, g["mir"], g["k"], geo.W, geo.H)
                cand[(int(math.floor(x)), int(math.floor(y)))] = ch
    placed = (_place_grid if target["mode"] == "grid" else _place_poly)(target, cand, lay, g, geo, mt, r["entrance"])
    label, slots = _label(r, idx, slot_of)
    asked = brief.get("apartment_type")
    adapt = _adapt(placed, parts, ep, mt, r, asked, target["mode"])
    plan = {"shape_id": brief.get("id"), "variant": f"similar-{rank}",
            "concept": f"Taken from the archive ({label}), {TF[mt['tid']][3]}, as a starting point for this outline.",
            "adapted_from": f"archive {label} (placement {r['pl'][:12]})"}
    plan.update(placed["plan"])
    pv = idx["provenance"].get(r["drawn"]) or idx["provenance"].get(r["design"]) or {}
    links = idx["shapes"][r["shape"]]["links"]
    judged = {BASE: {"passed": r["base"], "failed": r["base_failed"]}}
    for rid, ok in sorted(r["release"].items()):
        judged[rid] = {"passed": ok, "failed": r["release_failed"].get(rid, [])}
    res = {"rank": rank, "score": round(sc, 2), "label": label, "type": r["type"],
           "parts": _parts_text(mt, ep, parts, pts),
           "explanation": f"score {sc:.1f}: " + ", ".join(f"{k} {pts[k]:.1f} of {100 * WEIGHTS[k] / sum(WEIGHTS[x] for x in pts):.0f}" for k in WEIGHTS if k in pts),
           "transform": {"id": mt["tid"], "name": TF[mt["tid"]][3], "offset_m": [round(mt["ox"], 4), round(mt["oy"], 4)],
                         "work_frame_turn_deg": round(target.get("theta") or 0.0, 4)},
           "fit": placed["fit"], "doors": placed["doors"], "adapt": adapt, "plan_form": placed["form"], "plan": plan,
           "measures": {k: (round(v, 4) if isinstance(v, float) else v) for k, v in (r["measures"] or {}).items()}, "judged": judged,
           "provenance": {"pl_id": r["pl"], "drawing": r["drawn"], "measured_drawing": r["hash"], "design": r["design"],
                          "moved_doors": r["moved"], "shape_id": r["shape"], "symmetry": r["sym"],
                          "records": [{"brief": b, "version": v, "record": rec, "apartments": na} for (b, v, rec, na) in links],
                          "release_slots": [{"brief": b, "record": rec, "slot": s} for (b, rec, s) in slots],
                          "first_occurrence": pv or None}}
    if out_dir is not None:
        pf = out_dir / f"{rank}.layout.json"
        pf.write_text(json.dumps(plan, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        res["plan_file"] = str(pf)
        if pictures:
            res["picture"] = picture(out_dir / f"{rank}.png", target, placed["pic"], ep,
                                     [f"#{rank}  score {sc:.1f}  {label}", f"{TF[mt['tid']][3]}; {r['type']}; "
                                      f"furniture {r['measures'].get('furniture_score')}"])
    return res


# ========================================================================================================== picture ===

COLOURS = {"Living room": (244, 194, 122), "Studio": (244, 194, 122), "Bedroom": (142, 197, 255), "Children": (168, 230, 163),
           "Kitchen": (247, 160, 114), "Open kitchen": (255, 214, 165), "Bathroom": (154, 208, 214), "WC": (184, 224, 230),
           "Corridor": (215, 215, 215)}
EDGE_COLOURS = {"facade": (31, 111, 209), "core or corridor": (224, 138, 0), "party wall": (110, 110, 110)}


def picture(path: Path, target: dict, pic: dict, ep: dict | None, title: list[str]) -> str:
    """A small picture of the candidate over the brief's outline: the outline grey, the drawing's rooms in colour on top,
    red where the drawing sticks out, blue hatching where it leaves a gap, the brief's edge kinds as coloured lines
    (facade blue, core or corridor orange, party grey), the entrance wall green, the drawing's entrance as a dot."""
    from PIL import Image, ImageDraw, ImageFont
    from shapely.ops import unary_union
    tb = target["brief_poly"]
    geoms = [tb] + [g for g in pic["rooms"].values()]
    allg = unary_union(geoms)
    x0, y0, x1, y1 = allg.bounds
    s = 30.0
    m = 14
    head = 34
    Wp, Hp = max(430, int((x1 - x0) * s) + 2 * m), int((y1 - y0) * s) + 2 * m + head + 16

    def P(x, y):
        return (m + (x - x0) * s, head + m + (y1 - y) * s)

    def polys(g):
        if g is None or g.is_empty:
            return []
        return [p for p in (g.geoms if hasattr(g, "geoms") else [g]) if p.geom_type == "Polygon"]
    img = Image.new("RGBA", (Wp, Hp), (255, 255, 255, 255))
    base = ImageDraw.Draw(img)
    for p in polys(tb):
        base.polygon([P(*c) for c in p.exterior.coords], fill=(232, 232, 232, 255))
    ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for ch, g in pic["rooms"].items():
        col = COLOURS.get(pic["legend"].get(ch), (200, 200, 200))
        for p in polys(g):
            d.polygon([P(*c) for c in p.exterior.coords], fill=col + (170,), outline=(60, 60, 60, 255))
    for p in polys(pic.get("sticks")):
        d.polygon([P(*c) for c in p.exterior.coords], fill=(220, 40, 40, 150))
    gp = polys(pic.get("gaps"))
    if gp:
        mask = Image.new("L", img.size, 0)
        md = ImageDraw.Draw(mask)
        for p in gp:
            md.polygon([P(*c) for c in p.exterior.coords], fill=255)
            for h in p.interiors:
                md.polygon([P(*c) for c in h.coords], fill=0)
        hatch = Image.new("RGBA", img.size, (60, 110, 230, 70))
        hd = ImageDraw.Draw(hatch)
        for k in range(-Hp, Wp, 7):
            hd.line([(k, Hp), (k + Hp, 0)], fill=(30, 70, 200, 200), width=1)
        ov.paste(hatch, (0, 0), mask)
    img = Image.alpha_composite(img, ov)
    d = ImageDraw.Draw(img)
    for p in polys(tb):
        d.line([P(*c) for c in p.exterior.coords], fill=(0, 0, 0, 255), width=1)
    for (ax, ay, bx, by, cls) in target["edge_segs_brief"]:
        d.line([P(ax, ay), P(bx, by)], fill=EDGE_COLOURS.get(cls, (180, 180, 180)) + (255,), width=4)
    for (ax, ay, bx, by) in target["wall_segs_brief"]:
        d.line([P(ax, ay), P(bx, by)], fill=(46, 158, 68, 255), width=7)
    if ep is not None:
        for (x, y) in ep.get("points") or []:
            bx_, by_ = _pt_to_brief(target, x, y)
            cx, cy = P(bx_, by_)
            d.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=(200, 0, 160, 255))
    try:
        font = ImageFont.load_default(size=12)
    except TypeError:
        font = ImageFont.load_default()
    for n, t in enumerate(title[:2]):
        d.text((m, 4 + 14 * n), t, fill=(0, 0, 0, 255), font=font)
    d.text((m, Hp - 15), "red: sticks out  blue: gap  green: entrance wall  dot: entrance", fill=(90, 90, 90, 255), font=font)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(path)
    return str(path)


# ============================================================================================================== text ===

def text(res: dict) -> str:
    """The result in plain words, one block per candidate."""
    tg = res["target"]
    lines = [f"Similar archive interiors for {res['brief_id']} ({res['type_asked'] or '?'}, {tg['area_m2']:.1f} m2, "
             f"{tg['size_m'][0]:.2f} x {tg['size_m'][1]:.2f} m, {'on the 0.625 m grid' if res['mode'] == 'grid' else 'compared as a polygon'})",
             f"pool: {res['pool']['designs']} designs ({res['pool']['placements']} placements on {res['pool']['shapes']} shapes) of type "
             f"{', '.join(res['types'])}, judged '{res['judge']}'; query {res['time_s']['total']:.1f} s"
             + (f" (index {res['time_s']['index']:.1f} s)" if res['time_s']['index'] >= 1 else "")]
    for n in res["notes"]:
        lines.append(f"note: {n}")
    for c in res["candidates"]:
        lines.append("")
        lines.append(f"{c['rank']}. score {c['score']:.1f}  {c['label']}  ({c['transform']['name']}; type {c['type']})")
        lines.append("   " + " | ".join(f"{k} {v['points']:.1f}/{v['of']:.0f}" for k, v in c["parts"].items() if v["points"] is not None))
        for k, v in c["parts"].items():
            lines.append(f"   - {k}: {v['text']}")
        f = c["fit"]
        lines.append("   fit: " + ("exact (nothing sticks out, no gap)" if f["exact"] else
                                   f"{f['sticks_out_m2']:.2f} m2 sticks out, {f['gaps_m2']:.2f} m2 of gaps"))
        ms = c["measures"]
        lines.append(f"   measures: furniture {ms.get('furniture_score')} ({'complete' if ms.get('furniture_complete') else 'not complete'}), "
                     f"{ms.get('area_m2')} m2, rooms {ms.get('rooms')}, hall share {ms.get('hall_share')}, zoning clean "
                     f"{ms.get('zoning_clean')}, walk-through rooms {ms.get('walk_through_rooms')}, bedroom door depth "
                     f"{ms.get('bedroom_door_depth_min')}, cross-ventilation {ms.get('cross_ventilation')}, dark area beyond 3.75 m "
                     f"{ms.get('dark_area_beyond_3_75m_m2')} m2, wet rooms with facade {ms.get('wet_rooms_with_facade')}")
        lines.append("   judged: " + "; ".join(f"{'passes' if v['passed'] else 'fails'} {k}" + ("" if v["passed"] else f" ({', '.join(v['failed'])})")
                                            for k, v in c["judged"].items()))
        pv = c["provenance"]
        recs = ", ".join(f"{x['brief']} {x['record']}" for x in pv["records"][:4]) or "no brief record"
        fo = pv.get("first_occurrence") or {}
        lines.append(f"   provenance: placement {pv['pl_id'][:12]}, drawing {pv['drawing'][:12]}"
                     + (f" (doors moved from {pv['design'][:12]})" if pv["moved_doors"] else "")
                     + f", shape {pv['shape_id'][:12]} ({recs}); first drawn {fo.get('time') or '?'} by {fo.get('model') or fo.get('designer') or '?'}")
        lines.append(f"   {c['adapt']}")
        if c.get("plan_file"):
            lines.append(f"   plan: {c['plan_file']}" + (f"  picture: {c['picture']}" if c.get("picture") else ""))
    if not res["candidates"]:
        lines.append("")
        lines.append("no candidate: no archive drawing of these types passes the chosen judgement")
    return "\n".join(lines)
