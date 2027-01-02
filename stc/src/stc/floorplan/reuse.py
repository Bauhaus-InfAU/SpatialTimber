"""`stc floorplan reuse`: existing designs placed on one apartment brief and judged there (decision AP22; T018, H053;
studio-next/ARCHIVE.md section 1).

Sources (section 1.1). The archive: every drawn drawing with the brief's archive outline key (a drawing and its moved
version, AR24, are one design: the moved version is taken where one exists, as the rule set of every new drawing judges
the 2-cell doors), not malformed, without an effective false-positive verdict, including the drawings added from studio
projects. The project: the designs of `project_designs` (the studio's `project_designs.json`) with the same archive
outline key. Both are matched on the archive outline key (`extra.source.value.outline_key`, else the outline traced on
the grid), never on a key that includes the position in the building.

Placing (section 1.3). The design as drawn (an imported drawing: its completion on its own placement, inferred doors
included; a studio or `generate-interiors` drawing: its designed doors only, AR28) is laid onto the brief's cells under
each mirror symmetry of the outline. Its entrance is kept when it lies on the brief's entrance wall and opens into the
room it opened into; else two consecutive sides of the brief's default entrance or entrance wall that open into that room
are taken (the default entrance first, widened along the wall where it has one side); else the plan has no entrance and
the check says so. Byte-equal placements count once.

Judging (sections 1.2 and 1.4). Each placed plan is checked and measured with the floorplan tools under the project's
four files and zone list (`tools.check_plan`, `tools.measure_plan`), at most `limit_eval` plans per apartment (chosen by
fit and the stored furniture score; when not given, `default_limit_eval(n)`: 8, or twice the `n` asked for when
that is more, since near copies of a kept candidate are skipped); the conditions filter, the order is lexicographic (fit; valid and target
met first, then fewer failed tool-checked criteria; `rank_by`; accepted in the project; newer; hash), and the
`n` kept differ (cell agreement below 0.85, the library's distinctness). What the tools cannot evaluate is reported as
`judge` with the reason, never guessed.

`place(agent_dir)` is the placer (section 1.5): per apartment of a studio job folder the top candidate meeting every
condition, written unchanged with its `source` block, or no plan with the reason. Nothing here writes into the archive.
"""
from __future__ import annotations

import copy
import json
import math
import re
import time
from collections import defaultdict
from pathlib import Path

FORMAT = "stc-floorplan-reuse@1"
CANDIDATE_FORMAT = "stc-floorplan-reuse-candidate@1"
FIELDS = ("sources", "fit", "same_type", "mirror", "brief", "measures", "rank_by", "provenance", "exclude", "judge", "n")
SOURCES = ("project", "archive")
RETIRED_FIELDS = ("approved",)   # a condition of stored searches that no longer exists: ignored when read, never refused
FITS = ("shape", "outline", "similar")
BRIEF_MODES = ("meets", "rank", "ignore")
PROV_FIELDS = ("model", "project", "brief", "designer", "tool")
FURNITURE = "apartment-furniture-score"
DEFAULTS = {"sources": ["project", "archive"], "fit": "outline", "same_type": True, "mirror": True,
            "brief": "rank", "measures": [], "rank_by": [{"id": FURNITURE, "better": "higher"}], "provenance": {}, "exclude": [],
            "judge": [], "n": 3}
# the single value of a measure (the measure command gives an object per id); `<id>.<part>` names any other part
MAIN = {"apartment-type-drawn": "type", "net-floor-area": "area_m2", "room-area": "apartment_m2", "room-count": "total",
        "sleeping-places": "places", FURNITURE: "score", "daylight-depth": "dark_share", "hall-share": "share",
        "zoning-paths": "count", "walk-through-rooms": "count", "door-depth": "shallowest_sleeping_room",
        "window-directions": "n_directions", "wet-rooms-outside-wall": "share", "hall-daylight": "hall_area_beyond_m2",
        "room-elongation": "largest", "room-corners": "rooms_over_4_corners", "sleeping-beside-day-zone": "count",
        "north-only-rooms": "count", "interior-wall-length": "m_per_m2", "wet-room-count": "bathrooms"}
THRESHOLD = 0.85
TOL = 1e-12
LIMIT_EVAL = 8          # placed plans checked and measured at least, when the caller gives no limit (`default_limit_eval`)
SYM_ORDER = ("id", "mx", "my", "mxy")
DET = {"id": 1, "mx": -1, "my": -1, "mxy": 1}
FLAG_CLASS = {"facade": "facade", "core": "core or corridor", "corridor": "core or corridor", "party": "party wall"}


class ReuseError(ValueError):
    pass


# ======================================================================================================= conditions ===

def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _measure_base(mid: str) -> str:
    return str(mid).split(".", 1)[0]


def validate_conditions(conditions, measure_ids) -> list[str]:
    """The problems of a conditions object (empty when it is valid): unknown fields, wrong values, measure ids that are not
    lines of the project's `measures.md` (`measure_ids`; `<id>.<part>` names a part of a measure)."""
    if conditions is None:
        return []
    if not isinstance(conditions, dict):
        return ["the conditions must be a JSON object"]
    ids = set(measure_ids or ())
    out = [f"unknown condition {k!r} (known: {', '.join(FIELDS)})" for k in conditions if k not in FIELDS and k not in RETIRED_FIELDS]
    c = conditions
    if "sources" in c and (not isinstance(c["sources"], list) or not c["sources"] or any(s not in SOURCES for s in c["sources"])):
        out.append(f"sources must be a non-empty list of {', '.join(SOURCES)}")
    if "fit" in c and c["fit"] not in FITS:
        out.append(f"fit must be one of {', '.join(FITS)}")
    for k in ("same_type", "mirror"):
        if k in c and not isinstance(c[k], bool):
            out.append(f"{k} must be true or false")
    if "brief" in c and c["brief"] not in BRIEF_MODES:
        out.append(f"brief must be one of {', '.join(BRIEF_MODES)}")
    if "measures" in c:
        if not isinstance(c["measures"], list):
            out.append("measures must be a list of {id, min | max | equals}")
        else:
            for k, m in enumerate(c["measures"]):
                if not isinstance(m, dict) or not isinstance(m.get("id"), str):
                    out.append(f"measures[{k}] needs an id")
                    continue
                if _measure_base(m["id"]) not in ids:
                    out.append(f"measures[{k}]: {m['id']!r} is no measure of the project's measures.md")
                if not any(x in m for x in ("min", "max", "equals")):
                    out.append(f"measures[{k}] ({m['id']}) needs min, max or equals")
                for x in ("min", "max"):
                    if x in m and not _num(m[x]):
                        out.append(f"measures[{k}] ({m['id']}): {x} must be a number")
                bad = [x for x in m if x not in ("id", "min", "max", "equals")]
                if bad:
                    out.append(f"measures[{k}] ({m['id']}): unknown keys {bad}")
    if "rank_by" in c:
        if not isinstance(c["rank_by"], list):
            out.append("rank_by must be a list of {id, better: higher | lower}")
        else:
            for k, r in enumerate(c["rank_by"]):
                if not isinstance(r, dict) or not isinstance(r.get("id"), str) or r.get("better") not in ("higher", "lower"):
                    out.append(f"rank_by[{k}] needs an id and better: higher or lower")
                elif _measure_base(r["id"]) not in ids:
                    out.append(f"rank_by[{k}]: {r['id']!r} is no measure of the project's measures.md")
    if "provenance" in c:
        if not isinstance(c["provenance"], dict):
            out.append(f"provenance must be an object with fields of {', '.join(PROV_FIELDS)}")
        else:
            out += [f"provenance: unknown field {k!r} (known: {', '.join(PROV_FIELDS)})" for k in c["provenance"] if k not in PROV_FIELDS]
            out += [f"provenance.{k} must be a text" for k, v in c["provenance"].items() if k in PROV_FIELDS and not isinstance(v, str)]
    for k in ("exclude", "judge"):
        if k in c and (not isinstance(c[k], list) or any(not isinstance(x, str) for x in c[k])):
            out.append(f"{k} must be a list of texts")
    if "n" in c and (not isinstance(c["n"], int) or isinstance(c["n"], bool) or not 1 <= c["n"] <= 12):
        out.append("n must be a whole number from 1 to 12")
    return out


def normalise(conditions, n: int | None = None) -> dict:
    """The conditions with every default filled in (section 1.2)."""
    c = copy.deepcopy(DEFAULTS)
    for k, v in (conditions or {}).items():
        if k in FIELDS:
            c[k] = copy.deepcopy(v)
    if n is not None and "n" not in (conditions or {}):
        c["n"] = n
    c["sources"] = [s for s in SOURCES if s in c["sources"]]
    return c


def _files(files):
    """The four files as the tools read them: {file: [lines]} from {name.md: text}, a folder, or that form already."""
    from . import designfiles as DF
    if files is None:
        return DF.load(DF.master_dir())
    if isinstance(files, (str, Path)):
        return DF.load(files)
    if all(isinstance(files.get(f), list) for f in DF.FILES):
        return files
    out = {"missing": []}
    for f in DF.FILES:
        t = files.get(f"{f}.md", files.get(f))
        if isinstance(t, str):
            out[f] = DF.parse(t, f)
        else:
            out[f] = []
            out["missing"].append(f"{f}.md")
    return out


def measure_ids(files) -> list[str]:
    """Every measure id of the project's `measures.md` (ticked or not)."""
    return [x["id"] for x in _files(files).get("measures") or [] if x.get("id")]


# =========================================================================================================== target ===

def _mirror_side(i: int, j: int, s: str, sym: str, W: int, H: int) -> tuple:
    fx, fy = sym in ("mx", "mxy"), sym in ("my", "mxy")
    i2 = W - 1 - i if fx else i
    j2 = H - 1 - j if fy else j
    s2 = {"E": "W", "W": "E"}.get(s, s) if fx else s
    s2 = {"N": "S", "S": "N"}.get(s2, s2) if fy else s2
    return (i2, j2, s2)


def compose(a: str, b: str) -> str:
    fa = (a in ("mx", "mxy"), a in ("my", "mxy"))
    fb = (b in ("mx", "mxy"), b in ("my", "mxy"))
    f = (fa[0] != fb[0], fa[1] != fb[1])
    return {(False, False): "id", (True, False): "mx", (False, True): "my", (True, True): "mxy"}[f]


def signature(shape: dict, sym: str = "id") -> tuple:
    """(side classes, entrance wall) of a shape record mirrored by `sym`: what fit `shape` compares (section 1.2)."""
    W, H = shape["W"], shape["H"]
    sides = frozenset((_mirror_side(x["cell"][0], x["cell"][1], x["side"], sym, W, H), FLAG_CLASS.get(x["flag"], "other"))
                      for x in shape["sides"])
    dw = frozenset(_mirror_side(a[0], a[1], a[2], sym, W, H) for a in ((shape.get("door_wall") or {}).get("sides") or []))
    return sides, dw


def target_of(brief: dict) -> dict:
    """The brief as the engine reads it: its shape record (`brief.shape_of`), outline key, symmetries, entrance wall."""
    from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    from . import brief as B
    shape, fit, notes = B.shape_of(brief)
    if fit or shape is None:
        return {"fit": fit, "notes": notes, "shape": None}
    A = drawing_keys
    key = shape["outline_key"]
    W, H = shape["W"], shape["H"]
    cells = {tuple(c) for c in shape["cells"]}
    syms = [s for s in SYM_ORDER if s in A.key_symmetries(key)]
    dw = [tuple(x) for x in ((shape.get("door_wall") or {}).get("sides") or [])]
    app = [tuple(x) for x in (shape.get("app_door") or {}).get("sides") or []]
    return {"fit": [], "notes": notes, "shape": shape, "key": key, "W": W, "H": H, "cells": cells, "syms": syms,
            "door_wall": set(dw), "door_wall_list": dw, "app": app, "type": brief.get("apartment_type"), "sig": signature(shape),
            "frame": _frame_sign(brief)}


def _frame_sign(brief: dict) -> int | None:
    """The handedness of a studio brief in its building: the sign of sx * sy of `extra.canonical_frame` (None: unknown)."""
    v = (((brief or {}).get("extra") or {}).get("canonical_frame") or {}).get("value")
    if not isinstance(v, dict) or not _num(v.get("sx")) or not _num(v.get("sy")):
        return None
    return 1 if float(v["sx"]) * float(v["sy"]) > 0 else -1


# ========================================================================================================== designs ===

def _archive_designs(home, t: dict, cond: dict, log=None, memo: dict | None = None) -> tuple[list[dict], dict]:
    """The archive's designs with the target's outline key (section 1.1), each with its source layout (as placed on its
    own shape), the room its entrance opened into, its own placements (for fit `shape`), provenance and stored
    furniture score. Returns (designs, counts of what was left out). `memo` (H231): a dict kept by the caller across
    calls on one unchanged archive; the archive's tables and indexes are read into it once (`_archive_read`)
    instead of on every call. None: read anew (the answer is the same either way)."""
    from ..archive import doors as D
    from ..archive import doors_designed as DD
    from ..archive import placed as PL
    from ..archive import snap as SN
    from ..archive import studio as ST
    from ..archive.store import Store
    m = _archive_read(home, {} if memo is None else memo)
    a, root = m["a"], m["a"].root
    out, left = [], defaultdict(int)
    hashes = ST.drawings_with_key(root, t["key"], m["keys"])
    moved, fps, by_drawn, occ_by, protocol, links = m["moved"], m["fps"], m["by_drawn"], m["occ_by"], m["protocol"], m["links"]
    for h in sorted(hashes):
        doc = a.drawing(h) if a.has_drawing(h) else None
        if doc is None or doc.get("completed_from") or doc.get("doors_snapped_from"):
            continue
        if doc.get("malformed"):
            left["malformed"] += 1
            continue
        if cond["same_type"] and doc.get("apt_type") != t["type"]:
            left["other type"] += 1
            continue
        version = moved.get(h) if moved.get(h) and a.has_drawing(moved[h]) else h
        pls = by_drawn.get(h, []) + (by_drawn.get(version, []) if version != h else [])
        if any(p["pl_id"] in fps for p in pls):
            left["false positive"] += 1
            continue
        occs = occ_by.get(h, [])
        vdoc = a.drawing(version) if version != h else doc
        own = _own_placement(a, version, h, occs, by_drawn)
        if own is None:
            left["no placement to take its doors from"] += 1
            continue
        p, how = own
        try:
            if p is not None:
                mdoc = a.drawing(p["hash"])
                src = PL.placed_plan(mdoc, p["sym"])
                own_shape, own_sym = p["shape_id"], p["drawn_sym"]
                g = a.measures("geom").get(p["pl_id"]) or {}
                ent_room = (g.get("apartment") or {}).get("entrance_room")
                score = None
                f = a.measures("furn").get(p["pl_id"]) if "furn" in a.measure_versions() else None
                if f is not None:
                    mm = a.measure_dict(p["pl_id"])
                    score = ((mm.get("apartment") or {}).get("furnisher") or {}).get("score")
                pl_id = p["pl_id"]
            else:
                o = occs[0]
                shape = a.shape(o["shape_id"])
                if version in protocol or h in protocol:
                    c = DD.complete(vdoc, shape, o["sym"])
                else:
                    c = SN.complete_snapped(vdoc, shape, o["sym"]) if SN.is_snapped(vdoc) else D.complete(vdoc, shape, o["sym"])
                mdoc = c["doc"] if c["needs_completion"] else vdoc
                src = PL.placed_plan(mdoc, c["measured_sym"])
                own_shape, own_sym, ent_room, score, pl_id = o["shape_id"], o["sym"], None, None, None
        except Exception as e:   # noqa: BLE001
            left[f"cannot be placed ({type(e).__name__})"] += 1
            continue
        owns = {(q["shape_id"], q["drawn_sym"]) for q in pls} | {(o["shape_id"], o["sym"]) for o in occs if o.get("shape_id")}
        prov = _arch_prov(occs, links)
        out.append({"kind": "archive", "id": version, "drawing": version, "original": h, "pl_id": pl_id, "how": how,
                    "src": src, "src_sym": own_sym, "own_shape": own_shape, "owns": sorted(owns), "entrance_room": ent_room,
                    "apt_type": doc.get("apt_type"), "score": score,
                    "accepted": False, "time": prov.get("time"), "provenance": prov, "occurrences": occs, "design": None,
                    "subdivision": None, "frame": None})
    return out, dict(left)


class _KeyMemo:
    """A measure family of the archive (`LazyArchive.measures`: a dict or a shard reader) whose records are kept once
    read (H231: one fill asks the same placements' measures for many apartments)."""

    def __init__(self, d):
        self.d, self.got = d, {}

    def get(self, k, default=None):
        if k not in self.got:
            self.got[k] = self.d.get(k)
        v = self.got[k]
        return default if v is None else v

    def __contains__(self, k) -> bool:
        return self.get(k) is not None


def committed(a):
    """The committed archive alone of the archive view `a` (H246): `a` itself when it does not read the cache, else
    `stc.evals.status.Archive(a.root, cache=False)`. What a design is and which placements and occurrences it owns (its
    moved version, the placement its doors are taken from, `owns` for the shape tier) come from here only: the cache
    `<home>/cache/` (AR25) holds the placements library queries measured, which differ from machine to machine and may be
    deleted, and the committed archive alone must give the same answers (archive/FORMAT.md, "The rebuildable cache").
    The merged view `a` is still read for the records of what the archive names (drawing files, shape files, measure lines
    and verdicts of the archive's own placements); every one of them lives in the archive (a key lives in exactly one of
    the two), so the cache is never where such a record is found."""
    if not getattr(a, "use_cache", False):
        return a
    from ..evals.status import Archive
    return Archive(a.root, a._versions, cache=False)


def _archive_read(home, m: dict) -> dict:
    """What `_archive_designs` reads of the archive whatever the target (H231), into `m` once: the archive view `a`
    (`LazyArchive`), the moved versions, the false-positive placements, the placements by drawn hash, the occurrences by
    hash (sorted by time, then id), the protocol drawings, the shape links by shape, the memo of `drawings_with_key`.
    The moved versions and the placements by drawn hash are those of the committed archive alone (`committed`, H246)."""
    if "moved" in m:
        return m
    from ..evals.library import LazyArchive
    from ..evals.status import Status
    a = m.get("a") or LazyArchive(home)
    ca = committed(a)
    for fam, v in a.measure_versions().items():     # each measure record read once per memo (`get` only: what is read here)
        d = a.measures(fam)
        if not isinstance(d, _KeyMemo):
            a._measure_cache[(fam, v)] = _KeyMemo(d)
    moved = {}
    for l in ca.lineage:
        if l.get("relation") == "doors_snapped":
            moved[(l.get("parent") or {}).get("hash")] = (l.get("child") or {}).get("hash")
    st = Status(a)
    fps = {k for k, vs in st._verdicts_by_pl.items() if any(v["kind"] == "false_positive" and v["verdict_id"] not in st._withdrawn for v in vs)}
    by_drawn = defaultdict(list)
    for k, p in ca.placements.items():
        by_drawn[p["drawn_hash"]].append(p)
    occ_by = defaultdict(list)
    for o in a.occurrences.values():
        occ_by[o["hash"]].append(o)
    for v in occ_by.values():
        v.sort(key=lambda o: (o.get("time") or "~", o["occ_id"]))
    links = defaultdict(list)
    for l in a.shape_links:
        links[l.get("shape_id")].append(l)
    m.update(a=a, moved=moved, fps=fps, by_drawn=by_drawn, occ_by=occ_by, protocol=a.protocol_drawings, links=links)
    m.setdefault("keys", {})
    return m


def _own_placement(a, version: str, h: str, occs: list[dict], by_drawn: dict):
    """The placement whose doors a design is taken with: of the version (the moved one where there is one) in the shape
    and symmetry of its first occurrence, else any of its placements tied to an occurrence, else its first placement;
    (None, how) when it has none but an occurrence (completed in memory); None without either."""
    cand = by_drawn.get(version, [])
    for o in occs:
        for p in cand:
            if p["shape_id"] == o.get("shape_id") and p["drawn_sym"] == o.get("sym"):
                return p, "its placement where it was drawn"
    tied = [p for p in cand if any(s.get("kind") == "occurrence" for s in p.get("sources") or [])]
    if tied:
        return sorted(tied, key=lambda p: p["pl_id"])[0], "a placement where it occurred"
    if cand:
        return sorted(cand, key=lambda p: p["pl_id"])[0], "its first placement"
    if occs:
        return None, "completed now on the shape where it was drawn"
    return None


def _arch_prov(occs: list[dict], links: dict) -> dict:
    if not occs:
        return {"model": None, "project": None, "brief": None, "record": None, "time": None}
    o = occs[0]
    who, inp = o.get("who") or {}, o.get("inputs") or {}
    ls = links.get(o.get("shape_id")) or []
    brief = inp.get("brief_id") or (ls[0].get("brief") if ls else None)
    rec = o.get("record") if isinstance(o.get("record"), str) else (ls[0].get("record") if ls else None)
    return {"model": who.get("model"), "project": (o.get("project") or {}).get("name"), "brief": brief, "record": rec,
            "time": o.get("time"), "designer": who.get("designer_kind"), "tool": who.get("tool")}


def _project_designs(entries, t: dict, cond: dict, home) -> tuple[list[dict], dict]:
    """The project's designs with the target's archive outline key (the entries of `project_designs.json`)."""
    from ..archive import studio as ST
    from . import brief as B
    out, left = [], defaultdict(int)
    for e in entries or []:
        if e.get("outline_key") != t["key"]:
            continue
        if cond["same_type"] and e.get("type") not in (None, t["type"]):
            left["other type"] += 1
            continue
        try:
            plan = json.loads(Path(e["plan"]).read_text(encoding="utf-8")) if not isinstance(e.get("plan"), dict) else e["plan"]
            eb = json.loads(Path(e["brief"]).read_text(encoding="utf-8")) if not isinstance(e.get("brief"), dict) else e["brief"]
        except (OSError, ValueError, KeyError, TypeError):
            left["plan or brief not readable"] += 1
            continue
        from ..floorplan import tools as TL
        if TL.polygon_form(plan) or TL.plan_problems(plan):
            left["plan not in the cell form"] += 1
            continue
        own, fit, _ = B.shape_of(eb)
        if own is None or own["outline_key"] != t["key"]:
            left["brief not on this outline"] += 1
            continue
        dh = ST.drawing_hash(eb, plan)
        ents = [d for d in plan.get("doors") or [] if d.get("from") == "entrance"]
        out.append({"kind": "project", "id": e["id"], "drawing": dh.get("hash"), "original": dh.get("hash"), "pl_id": None,
                    "how": "the plan as drawn", "src": dict(ST.plain_plan(plan), **placed_lists(plan, "id", 0, 0)), "src_sym": "id", "own_shape": None,
                    "own_shape_doc": own, "owns": [], "entrance_room": ents[0]["room"] if ents else None, "apt_type": e.get("type"),
                    "score": e.get("furniture_score"), "accepted": bool(e.get("accepted")),
                    "time": e.get("finished"), "design": e["id"], "subdivision": e.get("subdivision"),
                    "provenance": {"model": e.get("model"), "project": e.get("project_name") or "this project",
                                   "brief": e.get("brief_id"), "record": None, "time": e.get("finished"),
                                   "designer": e.get("designer"), "tool": e.get("tool"), "job": e.get("job")},
                    "frame": _frame_sign(eb), "occurrences": []})
    return out, dict(left)


# ======================================================================================================== placement ===

def _side_cells(x: float, y: float):
    x2, y2 = int(round(2 * x)), int(round(2 * y))
    if abs(2 * x - x2) > 1e-6 or abs(2 * y - y2) > 1e-6 or (x2 + y2) % 2 == 0:
        return None
    if x2 % 2 == 0:
        i, j = x2 // 2, (y2 - 1) // 2
        return (i - 1, j), (i, j)
    i, j = (x2 - 1) // 2, y2 // 2
    return (i, j - 1), (i, j)


def _cell_char(grid: list[str], H: int, c) -> str | None:
    i, j = c
    r = H - 1 - j
    if 0 <= r < len(grid) and 0 <= i < len(grid[r]):
        ch = grid[r][i]
        return None if ch == "#" else ch
    return None


def _entrance_pairs(t: dict) -> list[list[tuple]]:
    """Pairs of two consecutive outline sides an entrance may take on the target, best first: within the default
    entrance, then the default entrance widened along the entrance wall, then the rest of the entrance wall by distance."""
    from ..designer.board import wall_runs
    from . import brief as B
    wall = t["door_wall"] or set(t["app"])
    if not wall:
        return []
    app = set(t["app"])
    pairs = []
    for r in wall_runs(sorted(wall)):
        ss = [tuple(x) for x in r["sides"]]
        pairs += [[ss[k], ss[k + 1]] for k in range(len(ss) - 1)]
    if not t["door_wall"] and len(app) == 1:
        bs = set(B.boundary_sides(t["cells"]))
        (i, j, s), = app
        step = (1, 0) if s in ("N", "S") else (0, 1)
        for d in (-1, 1):
            nb = (i + d * step[0], j + d * step[1], s)
            if nb in bs:
                pairs.append(sorted([(i, j, s), nb]))
    if app:
        cx = sum(B.side_mid(*x)[0] for x in app) / len(app)
        cy = sum(B.side_mid(*x)[1] for x in app) / len(app)
    else:
        cx = cy = 0.0

    def rank(pr):
        inside = sum(1 for x in pr if x in app)
        mx = sum(B.side_mid(*x)[0] for x in pr) / 2
        my = sum(B.side_mid(*x)[1] for x in pr) / 2
        return (-inside, round(math.hypot(mx - cx, my - cy), 6), pr)
    seen, out = set(), []
    for pr in sorted(pairs, key=rank):
        k = tuple(pr)
        if k not in seen:
            seen.add(k)
            out.append(pr)
    return out


def placed_lists(layout: dict, sym: str, W: int, H: int) -> dict:
    """The room lines `open` and free-standing walls `walls` of a drawing of format 2 (`stc.plan2`), mirrored by `sym`
    inside the W x H frame as its grid and doors are, each list only when it is not empty; {} for format 1 (H227).
    Since H233 `stc.archive.placed.lists`, where every reader of an archive drawing takes them from."""
    from ..archive import placed as PL
    return PL.lists(layout, sym, W, H)


def _lists_key(plan: dict, A) -> str:
    """The lists of a placed format-2 plan in `archive_lib.relabel`'s letters, sorted (as `plan2.canonical` serialises
    them), so that two placements whose grid and doors are byte-equal after relabelling are one plan only when their
    lines and walls are too (H227)."""
    from .. import plan2 as P2
    mp = P2._label_map(plan["grid"], plan.get("legend") or {}, A.LABEL_CHARS)
    lab = lambda ch: mp.get(ch, "?" + str(ch))    # noqa: E731
    op = sorted(({"rooms": sorted([lab(e["rooms"][0]), lab(e["rooms"][1])]), "at": list(e["at"])} for e in plan.get("open") or []),
                key=lambda e: (e["rooms"], e["at"]))
    wl = sorted(({"room": lab(e["room"]), "at": list(e["at"])} for e in plan.get("walls") or []), key=lambda e: (e["room"], e["at"]))
    return A.ser({"open": op, "walls": wl})


def place_on(t: dict, src: dict, q: str, room_hint: str | None) -> dict:
    """The design `src` (drawn form, in the outline key's frame as placed on its own shape) laid on the target under the
    mirror symmetry `q`, with its entrance kept or placed (module docstring). Returns {plan, entrance: {how, room}}; a
    format-2 `src` keeps its `open` and `walls`, mirrored with the grid (`placed_lists`, H227), in every plan returned."""
    from ..archive import doors as D
    from . import brief as B
    W, H = t["W"], t["H"]
    ext = placed_lists(src, q, W, H)
    P = D.transform(src, q, W, H)
    grid, legend = list(P["grid"]), dict(P.get("legend") or {})
    inner = [{"room": d["room"], "from": d["from"], "at": [d["at"][0], d["at"][1]]} for d in P.get("doors") or [] if not D.is_entrance(d)]
    ents = [d for d in P.get("doors") or [] if D.is_entrance(d)]
    designed = [d for d in ents if d.get("origin", "designed") == "designed"]
    room = ents[0]["room"] if ents else room_hint
    if designed:
        ok = True
        for d in designed:
            sd = B.side_of_mid(d["at"], t["cells"])
            if sd is None or sd not in t["door_wall"] or _cell_char(grid, H, sd[:2]) != d["room"]:
                ok = False
                break
        if ok:
            doors = inner + [{"room": d["room"], "from": "entrance", "at": [d["at"][0], d["at"][1]]} for d in designed]
            return {"plan": dict({"legend": legend, "grid": grid, "doors": doors}, **ext), "entrance": {"how": "the design's own entrance", "room": designed[0]["room"]}}
    for pr in _entrance_pairs(t):
        chars = [_cell_char(grid, H, x[:2]) for x in pr]
        if chars[0] is None or chars[0] != chars[1] or (room is not None and chars[0] != room):
            continue
        doors = inner + [{"room": chars[0], "from": "entrance", "at": B.side_mid(*x)} for x in pr]
        how = "on the brief's default entrance" if all(x in set(t["app"]) for x in pr) else "on the brief's entrance wall"
        return {"plan": dict({"legend": legend, "grid": grid, "doors": doors}, **ext), "entrance": {"how": how, "room": chars[0]}}
    return {"plan": dict({"legend": legend, "grid": grid, "doors": inner}, **ext),
            "entrance": {"how": "none: no two sides of the entrance wall open into the room the design was entered through", "room": room}}


def _fit_of(t: dict, d: dict, q: str) -> str:
    """`shape` when, under q, the design's own shape (one of the shapes it is placed on) has the target's side kinds and
    entrance wall; else `outline`."""
    if d["kind"] == "project":
        return "shape" if signature(d["own_shape_doc"], q) == t["sig"] else "outline"
    tq = compose(d["src_sym"], q)
    for sid, s2 in d["owns"]:
        sh = t.setdefault("_shapes", {}).get(sid)
        if sh is None:
            sh = _shape_doc(t, sid)
            t["_shapes"][sid] = sh
        if sh is not None and signature(sh, compose(s2, tq)) == t["sig"]:
            return "shape"
    return "outline"


def _shape_doc(t: dict, sid: str):
    try:
        return t["_archive"].shape(sid)
    except Exception:   # noqa: BLE001
        return None


def _allowed_syms(t: dict, d: dict, mirror: bool) -> list[str]:
    if mirror:
        return list(t["syms"])
    if d["kind"] == "archive":
        return ["id"]                    # the symmetry it was drawn in (its source layout is as placed where drawn)
    if t["frame"] is not None and d["frame"] is not None:
        return [q for q in t["syms"] if DET[q] * t["frame"] * d["frame"] == 1]
    return ["id"]


# ====================================================================================================== evaluation ===

def _value(meas_values: dict, mid: str):
    base, _, part = str(mid).partition(".")
    v = meas_values.get(base)
    if v is None:
        return None, base
    path = part.split(".") if part else ([MAIN[base]] if base in MAIN else [])
    for k in path:
        if not isinstance(v, dict) or k not in v:
            return None, base
        v = v[k]
    return v, base


def _evaluate(brief: dict, plan: dict, files: dict, zones, ruleset: str | None = None) -> dict:
    from . import tools as TL
    from . import zone_gate as ZG
    r = TL.run_measure(brief, plan, zones, ruleset=ruleset)
    comp = TL.compute_measures(brief, plan, r)
    chk = ZG.gate(TL.check_plan(brief, plan, files, run=r, comp=comp, zones=zones))       # a zone that misses its line fails the brief
    mes = TL.measure_plan(brief, plan, files, run=r, comp=comp, zones=zones)
    crit = [x for x in chk["lines"] if x["file"] == "criteria"]
    failed = [x["id"] for x in crit if x["covered"] and x["verdict"] == "not met"]
    failed += [i for i in dict.fromkeys(z["line"] for z in ZG.failing(chk)) if i not in failed]
    judge = [{"id": x["id"], "why": x["why"]} for x in crit if not x["covered"] and x["verdict"] != "not applicable"]
    return {"run": r, "comp": comp, "check": chk, "measures": mes, "valid": chk["valid"], "target_met": chk["target"],
            "failed": failed, "judge": judge}


def _measure_state(ev: dict | None, mid: str, cond: dict) -> dict:
    """The state of one measure condition on the placed plan."""
    name = f"measure {mid}"
    if ev is None:
        return {"name": name, "state": "not evaluated", "value": None, "why": "the plan was not checked and measured (limit_eval)"}
    base = _measure_base(mid)
    mes, comp = ev["measures"], ev["comp"]
    if base in (mes.get("judge_yourself") or {}):
        j = mes["judge_yourself"][base]
        return {"name": name, "state": "judge", "value": j.get("tool_value"), "why": j.get("why")}
    if base in (comp.get("not_applicable") or {}):
        return {"name": name, "state": "judge", "value": None, "why": f"not applicable: {comp['not_applicable'][base]}"}
    v, _ = _value(comp.get("values") or {}, mid)
    if base not in (comp.get("values") or {}):
        return {"name": name, "state": "judge", "value": None,
                "why": (comp.get("not_computed") or {}).get(base) or "the measure command does not compute this measure"}
    if v is None or isinstance(v, (dict, list)):
        return {"name": name, "state": "judge", "value": v,
                "why": f"{mid} has no single value; name a part as {base}.<part>" if isinstance(v, (dict, list)) else f"{mid} has no value here"}
    ok = True
    if "equals" in cond:
        ok = ok and v == cond["equals"]
    if "min" in cond:
        ok = ok and _num(v) and v >= cond["min"] - 1e-9
    if "max" in cond:
        ok = ok and _num(v) and v <= cond["max"] + 1e-9
    bounds = ", ".join(f"{k} {cond[k]}" for k in ("min", "max", "equals") if k in cond)
    return {"name": name, "state": "met" if ok else "not met", "value": v, "why": f"{v} as placed on this apartment ({bounds})"}


def _brief_state(ev: dict | None, mode: str) -> dict:
    if mode == "ignore":
        return {"name": "brief", "state": "not evaluated", "value": None, "why": "brief: ignore (the check was skipped)"}
    if ev is None:
        return {"name": "brief", "state": "not evaluated", "value": None, "why": "the plan was not checked (limit_eval)"}
    val = {"valid": ev["valid"], "target_met": ev["target_met"], "failed": ev["failed"]}
    if not ev["valid"] or not ev["target_met"] or ev["failed"]:
        bits = ([] if ev["valid"] else ["not a valid design"]) + ([] if ev["target_met"] else ["the target line is not met"]) \
            + ([f"failed: {', '.join(ev['failed'])}"] if ev["failed"] else [])
        return {"name": "brief", "state": "not met", "value": val, "why": "; ".join(bits)}
    if ev["judge"]:
        return {"name": "brief", "state": "judge", "value": val,
                "why": "valid and the target met; lines the tools cannot check: " + ", ".join(x["id"] for x in ev["judge"])}
    return {"name": "brief", "state": "met", "value": val, "why": "valid, the target met, every tool-checked criterion met"}


def _prov_match(d: dict, prov: dict) -> bool:
    """A provenance condition (as `stc archive query --prov`; `~` in front: a substring, case ignored)."""
    if not prov:
        return True

    def eq(actual, want: str) -> bool:
        items = actual if isinstance(actual, (list, tuple)) else [actual]
        if want.startswith("~"):
            return any(x is not None and want[1:].lower() in str(x).lower() for x in items)
        return any(x is not None and str(x) == want for x in items)
    if d["kind"] == "project":
        p = d["provenance"]
        for f, want in prov.items():
            if f == "project":
                continue                      # a project design answers `project` with this project
            if not eq(p.get(f), want):
                return False
        return True
    for o in d["occurrences"]:
        who, inp = o.get("who") or {}, o.get("inputs") or {}
        vals = {"model": who.get("model"), "designer": who.get("designer_kind"), "tool": who.get("tool"),
                "project": [(o.get("project") or {}).get("name"), (o.get("project") or {}).get("path_sha256")],
                "brief": [inp.get("brief_id"), d["provenance"].get("brief")]}
        if all(eq(vals[f], want) for f, want in prov.items()):
            return True
    return False


# ============================================================================================================ search ===

def default_limit_eval(n: int) -> int:
    """The placed plans checked and measured at most when the caller gives no `limit_eval`: 8, or twice the candidates
    asked for when that is more (H056: a request for more than 8 got candidates that were not checked; twice, since near
    copies of a kept candidate are skipped)."""
    return max(LIMIT_EVAL, 2 * int(n))


def _by_design(d: dict, only, skip) -> str | None:
    """Why design `d` is not placed under the filter by design (H246), or None: `only` (drawing hashes) names the archive
    designs to place, a project design is placed whatever it says; `skip` (drawing hashes or project design ids) names
    designs of either kind not to place. A design matches by its id, its drawing (the moved version where there is one)
    or its original drawing."""
    names = {d.get("id"), d.get("drawing"), d.get("original")} - {None}
    if skip is not None and names & set(skip):
        return "skipped by the filter by design"
    if only is not None and d["kind"] == "archive" and not names & set(only):
        return "not among the designs asked for"
    return None


def _placed(t: dict, cond: dict, project_designs, home, say, t0: float, memo: dict | None = None, only=None,
            skip=None) -> tuple[list[dict], list[dict], list[dict], dict, float]:
    """The designs with the target's outline key (archive and project, as `cond["sources"]` says), filtered by the
    conditions `exclude` and `provenance` and by the filter by design `only`, `skip` (`_by_design`, H246),
    each placed under every allowed symmetry (byte-equal plans once per design, the fit tier per placement; only fit
    `shape` when the conditions ask for it). Returns (designs, the designs after the filters, placed, left out counts,
    seconds of the collection since `t0`). Shared by `search` and `placements`. `memo`: see `_archive_designs` (H231)."""
    from ..evals.library import LazyArchive
    if memo is None:
        t["_archive"] = LazyArchive(home)
    else:
        t["_archive"] = memo.setdefault("a", LazyArchive(home))
        t["_shapes"] = memo.setdefault("shapes", {})
    designs, left = [], {}
    if "archive" in cond["sources"]:
        ds, la = _archive_designs(home, t, cond, say, memo)
        designs += ds
        left.update({f"archive: {k}": v for k, v in la.items()})
    if "project" in cond["sources"]:
        ds, lp = _project_designs(project_designs, t, cond, home)
        designs += ds
        left.update({f"project: {k}": v for k, v in lp.items()})
    t_coll = time.time() - t0
    excl = set(cond["exclude"])
    pool = []
    for d in designs:
        if d["id"] in excl or (d.get("drawing") and d["drawing"] in excl) or (d.get("original") in excl):
            left["excluded by name"] = left.get("excluded by name", 0) + 1
            continue
        if not _prov_match(d, cond["provenance"]):
            left["provenance differs"] = left.get("provenance differs", 0) + 1
            continue
        why = _by_design(d, only, skip) if (only is not None or skip is not None) else None
        if why is not None:
            left[why] = left.get(why, 0) + 1
            continue
        pool.append(d)
    # placements: every allowed symmetry, byte-equal plans once per design, fit tier per placement
    from ..archive.store import canonical_bytes
    from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    placed = []
    for d in pool:
        seen = {}
        for q in _allowed_syms(t, d, cond["mirror"]):
            pl = place_on(t, d["src"], q, d["entrance_room"])
            key = A.ser(A.relabel(dict(pl["plan"]), True))
            if pl["plan"].get("open") or pl["plan"].get("walls"):     # format 2: its lines and walls count too (H227)
                key += "|" + _lists_key(pl["plan"], A)
            fit = _fit_of(t, d, q)
            if key in seen:
                if fit == "shape" and seen[key]["fit"] != "shape":
                    seen[key].update(fit="shape", sym=q)
                continue
            seen[key] = {"design": d, "sym": q, "fit": fit, "plan": pl["plan"], "entrance": pl["entrance"], "ser": key}
        placed += list(seen.values())
    if cond["fit"] == "shape":
        n_out = sum(1 for x in placed if x["fit"] != "shape")
        placed = [x for x in placed if x["fit"] == "shape"]
        if n_out:
            left["other side kinds or entrance wall (fit shape)"] = n_out
    return designs, pool, placed, left, t_coll


def _pre_key(x: dict) -> tuple:
    """The order in which placed plans are judged: fit shape first, the stored furniture score, the design's
    own entrance, the symmetry, the design's id."""
    return (x["fit"] != "shape", -(x["design"]["score"] or -1.0),
            not x["entrance"]["how"].startswith("the design"), SYM_ORDER.index(x["sym"]), x["design"]["id"])


def search(brief: dict, *, conditions=None, project_designs=(), files=None, zones=None, home=None, n: int = 3,
           limit_eval: int | None = None, out_dir=None, pictures: bool = True, log=None, ruleset: str | None = None,
           only=None, skip=None) -> dict:
    """Candidates for one apartment brief (module docstring; ARCHIVE.md sections 1 and 5.3). Returns `{format, apartment,
    target: {outline_key, type, shape_id}, conditions, candidates: [candidate], not_evaluated, no_exact, similar,
    counts, text, time_s}`; with `out_dir`, each kept candidate is written there as `<rank>.layout.json`, `<rank>.png` and
    `<rank>.candidate.json`, the answer as `reuse.json`. `ruleset`: the rule set the candidates are judged by (default
    the tools' `RULESET`; `base-2026-10-21` judges on the wall centre lines, H127). `only`, `skip`: the filter by design
    (H246, `_by_design`; None: no filter, the answer as before), applied before any design is placed."""
    from .. import config
    from ..archive import studio as ST
    from ..evals.library import LazyArchive
    from . import compliance as CO
    from . import tools as TL
    from . import zones as Z
    t0 = time.time()
    say = log or (lambda s: None)
    probs = validate_conditions(conditions, measure_ids(files)) if conditions else []
    if probs:
        raise ReuseError("conditions: " + "; ".join(probs))
    cond = normalise(conditions, n)
    limit_eval = default_limit_eval(cond["n"]) if limit_eval is None else int(limit_eval)     # an explicit limit stays as given
    fl = _files(files)
    zl = CO.zones_in_force(fl, zones if zones is not None else Z.load())        # the project's own table where the list is the master's
    home = Path(home) if home is not None else config.resolve_home(None).path
    t = target_of(brief)
    res = {"format": FORMAT, "apartment": brief.get("id"), "target": None, "conditions": cond, "candidates": [], "not_evaluated": 0,
           "no_exact": True, "similar": [], "counts": {}, "text": "", "time_s": {}}
    if t["shape"] is None:
        res["text"] = ("THE ARCHIVE'S TOOLS CANNOT READ THIS BRIEF, so no design can be placed or judged: " + "; ".join(t["fit"]))
        return res
    res["target"] = {"outline_key": t["key"], "type": t["type"], "shape_id": t["shape"]["shape_id"]}
    designs, pool, placed, left, t_coll = _placed(t, cond, project_designs, home, say, t0, only=only, skip=skip)
    # which placed plans are judged with the tools (limit_eval), chosen by fit and the stored score
    # brief: ignore skips the check: no plan is judged unless a measure condition or a ranking measure other than the
    # stored furniture score needs the placed values (then same_type also reads the type as placed)
    needs_eval = cond["brief"] != "ignore" or bool(cond["measures"]) or any(r["id"] != FURNITURE for r in cond["rank_by"])
    pre = sorted(placed, key=_pre_key)
    evaluated, not_eval = [], []
    t1 = time.time()
    for k, x in enumerate(pre):
        if needs_eval and k < max(0, int(limit_eval)):
            x["ev"] = _evaluate(brief, x["plan"], fl, zl, ruleset)
            evaluated.append(x)
        else:
            x["ev"] = None
            (evaluated if not needs_eval else not_eval).append(x)
    t_eval = time.time() - t1
    res["not_evaluated"] = len(not_eval) if needs_eval else 0
    res["counts"] = {"designs": len(designs), "after_filters": len(pool), "placed_plans": len(placed),
                     "evaluated": len(evaluated) if needs_eval else 0, "limit_eval": limit_eval, "left_out": left,
                     "seconds_per_evaluated_plan": round(t_eval / len(evaluated), 2) if needs_eval and evaluated else None}
    # conditions per candidate, filters on the placed values
    kept = []
    for x in evaluated:
        ev = x["ev"]
        cs = []
        if cond["same_type"]:
            v = None if ev is None else _value(ev["comp"].get("values") or {}, "apartment-type-drawn")[0]
            if ev is None:
                cs.append({"name": "same_type", "state": "met" if x["design"]["apt_type"] == t["type"] else "not met",
                           "value": x["design"]["apt_type"], "why": "the design's own type (not measured as placed)"})
            else:
                cs.append({"name": "same_type", "state": "met" if v == t["type"] else "not met", "value": v,
                           "why": f"the plan as placed has the type {v}; the brief asks for {t['type']}"})
        cs.append({"name": "fit", "state": "met" if (cond["fit"] != "shape" or x["fit"] == "shape") else "not met", "value": x["fit"],
                   "why": {"shape": "the same outline, side kinds and entrance wall", "outline": "the same outline; other side kinds or entrance wall"}[x["fit"]]})
        cs.append({"name": "mirror", "state": "met", "value": x["sym"], "why": "as drawn" if x["sym"] == "id" else f"mirrored ({x['sym']})"})
        if cond["provenance"]:
            cs.append({"name": "provenance", "state": "met", "value": cond["provenance"], "why": "its provenance matches"})
        b = _brief_state(ev, cond["brief"])
        cs.append(b)
        for m in cond["measures"]:
            cs.append(_measure_state(ev, m["id"], m))
        for j in cond["judge"]:
            cs.append({"name": "judge", "state": "judge", "value": j, "why": "The architect's words the tools cannot evaluate: the job's agent judges them"})
        drop = False
        if cond["same_type"] and cs[0]["state"] == "not met":
            drop = True
        if cond["brief"] == "meets" and b["state"] == "not met":
            drop = True
        if any(c["name"].startswith("measure ") and c["state"] == "not met" for c in cs):
            drop = True
        if drop:
            left["a condition not met as placed"] = left.get("a condition not met as placed", 0) + 1
            continue
        counted = [c for c in cs if not (c["name"] == "brief" and cond["brief"] != "meets")]
        x["conditions"] = cs
        x["meets_all"] = all(c["state"] == "met" for c in counted) and x["fit"] in ("shape", "outline")
        kept.append(x)
    # order (section 1.4): successive stable sorts, the last key first
    kept.sort(key=lambda x: x["design"].get("drawing") or x["design"]["id"])
    kept.sort(key=lambda x: x["design"].get("time") or "", reverse=True)
    kept.sort(key=lambda x: not x["design"]["accepted"])
    for r in reversed(cond["rank_by"]):
        def rv(x, r=r):
            ev = x["ev"]
            if ev is not None:
                v = _value(ev["comp"].get("values") or {}, r["id"])[0]
            else:
                v = x["design"]["score"] if r["id"] == FURNITURE else None
            if not _num(v):
                return (1, 0.0)
            return (0, -float(v) if r["better"] == "higher" else float(v))
        kept.sort(key=rv)
    if cond["brief"] != "ignore":
        kept.sort(key=lambda x: (0, 0) if x["ev"] is None else (0 if (x["ev"]["valid"] and x["ev"]["target_met"]) else 1, len(x["ev"]["failed"])))
    kept.sort(key=lambda x: FITS.index(x["fit"]))
    # distinct: the n offered differ (cell agreement below 0.85 over the outline's symmetries)
    W, H = t["W"], t["H"]
    out, labs = [], []
    for x in kept:
        lab = ST.type_labels(x["plan"], W, H)
        if any(ST.agreement(lab, o, W, H, t["syms"])[0] >= THRESHOLD - TOL for o in labs):
            continue
        labs.append(lab)
        out.append(x)
        if len(out) >= cond["n"]:
            break
    od = Path(out_dir) if out_dir is not None else None
    if od is not None:
        od.mkdir(parents=True, exist_ok=True)
    cands = []
    for rank, x in enumerate(out, start=1):
        cands.append(_candidate(rank, x, brief, t, zl, od, pictures))
    res["candidates"] = cands
    res["no_exact"] = not cands
    if cond["fit"] == "similar":
        from . import similar as SM
        try:
            sim = SM.search(brief, home, n=cond["n"], out_dir=(od / "similar") if od is not None else None, pictures=pictures, log=log)
            res["similar"] = [{k: c.get(k) for k in ("rank", "score", "design", "shape", "sym", "type", "fit", "adapt", "files", "provenance")
                               if k in c} for c in sim.get("candidates") or []]
        except Exception as e:   # noqa: BLE001
            res["similar_error"] = repr(e)
    res["counts"]["left_out"] = left
    res["time_s"] = {"collect": round(t_coll, 2), "evaluate": round(t_eval, 2), "total": round(time.time() - t0, 2)}
    res["text"] = text(res)
    if od is not None:
        (od / "reuse.json").write_text(json.dumps(res, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        res["file"] = str(od / "reuse.json")
    return res


# ------------------------------------------------------------------------- the reasons in two languages (text) --

# the fixed words of a condition's `why` (`search`) and of what was left out (`_placed`'s counts) -> their code
_WHY_CODES = {
    "the same outline, side kinds and entrance wall": "reuse.fit.shape",
    "the same outline; other side kinds or entrance wall": "reuse.fit.outline",
    "as drawn": "reuse.mirror.id",
    "its provenance matches": "reuse.provenance",
    "the design's own type (not measured as placed)": "reuse.type.own",
    "brief: ignore (the check was skipped)": "reuse.brief.ignored",
    "the plan was not checked (limit_eval)": "reuse.brief.not_checked",
    "valid, the target met, every tool-checked criterion met": "reuse.brief.met",
    "the plan was not checked and measured (limit_eval)": "reuse.measure.not_checked",
    "the measure command does not compute this measure": "reuse.measure.not_computed",
    "The architect's words the tools cannot evaluate: the job's agent judges them": "reuse.judge",
    "excluded by name": "reuse.left.excluded",
    "provenance differs": "reuse.left.provenance",
    "skipped by the filter by design": "reuse.left.skipped",
    "not among the designs asked for": "reuse.left.not_asked",
    "other side kinds or entrance wall (fit shape)": "reuse.left.fit_shape",
    "a condition not met as placed": "reuse.left.condition",
}
_LEFT_CODES = {"malformed": "malformed", "other type": "other_type", "false positive": "false_positive",
               "no placement to take its doors from": "no_doors", "plan or brief not readable": "unreadable",
               "plan not in the cell form": "not_cells", "brief not on this outline": "other_outline"}
_MIRRORED = re.compile(r"mirrored \((?P<sym>[^()]+)\)")
_TYPE_PLACED = re.compile(r"the plan as placed has the type (?P<has>\S+); the brief asks for (?P<asks>\S+)")
FIT_CODES = {"shape": "reuse.fit.shape", "outline": "reuse.fit.outline"}     # a placement's `fit` -> its sentence


def why_code(why) -> dict:
    """One reason of this module as a sentence in two languages, {text, code, params}: the `why` of a candidate's
    condition (`search`: fit, mirror, provenance, type, brief, a measure not checked) or the words of a count of what
    was left out (`archive: other type`, `excluded by name`). `text` is the English as given, `code` and `params` are
    for `stc.text.say`; words without a code (a measure's value and bounds, the lines a brief fails, an error) come
    with `code` None and stay English. A placement's `fit` ("shape", "outline") has its sentence under `FIT_CODES`."""
    text = str(why)
    code, params = _WHY_CODES.get(text), {}
    if code is None:
        src, sep, rest = text.partition(": ")
        if sep and src in ("archive", "project") and rest in _LEFT_CODES:
            code = f"reuse.left.{src}.{_LEFT_CODES[rest]}"
    if code is None:
        for form, c in ((_MIRRORED, "reuse.mirror.sym"), (_TYPE_PLACED, "reuse.type.placed")):
            m = form.fullmatch(text)
            if m:
                code, params = c, m.groupdict()
                break
    return {"text": text, "code": code, "params": params}


def why_codes(whys) -> list:
    """`why_code` of each: of a list of reasons, or of a {reason: count} (each then with its count `n`)."""
    if isinstance(whys, dict):
        return [dict(why_code(k), n=n) for k, n in whys.items()]
    return [why_code(w) for w in whys or []]


def _source_block(x: dict) -> dict:
    """The `source` block of a placed plan (ARCHIVE.md section 1.6), as the placer writes it."""
    d = x["design"]
    return {"kind": d["kind"], "fit": x["fit"], "drawing": d.get("drawing"), "pl_id": d.get("pl_id"),
            "design": d["design"], "subdivision": d.get("subdivision"), "sym": x["sym"], "changed": False,
            "provenance": d["provenance"], "entrance": x["entrance"]["how"]}


def placements(brief: dict, *, conditions=None, project_designs=(), files=None, zones=None, home=None, log=None,
               memo: dict | None = None, only=None, skip=None) -> list[dict]:
    """Every design that fits the brief's outline (the sources and filters of `search`, default conditions as there),
    placed under every allowed symmetry, byte-equal placements once per design, without judging and without a limit
    (T022, H225: the candidates of the fill). The order is the one in which `search` judges placed plans (`_pre_key`).
    Each entry: {id: "<design hash or project design id>:<symmetry>", plan: the placed plan as the placer writes it (its
    `source` block and `adapted_from`, variant null), source, fit, design: {kind, id, drawing, design, subdivision,
    apt_type, accepted, score, time}, plan_format: 2 when the design as drawn has room lines `open` or
    free-standing walls `walls` (drawing format 2), else 1}. `files` serve only the validation of `conditions`; `zones` is not read
    (the plans are not judged here). [] when the tools cannot read the brief. `memo` (H231): a dict the caller keeps across
    calls on one unchanged archive (one fill run), so the archive's tables are read once (`_archive_designs`); None: read
    anew on every call; the answer is the same. `only` (H246): a set of drawing hashes, the archive designs to place (a
    design matches by its id, its drawing or its original drawing; project designs are placed whatever it says); `skip`:
    drawing hashes or project design ids not to place; both applied before placing (`_by_design`), so a design left out
    is never placed; None (the default): no filter, the answer byte for byte as before."""
    t0 = time.time()
    say = log or (lambda s: None)
    if conditions:
        probs = validate_conditions(conditions, measure_ids(files))
        if probs:
            raise ReuseError("conditions: " + "; ".join(probs))
    cond = normalise(conditions)
    from .. import config
    home = Path(home) if home is not None else config.resolve_home(None).path
    t = target_of(brief)
    if t["shape"] is None:
        return []
    _designs, _pool, placed, _left, _t = _placed(t, cond, project_designs, home, say, t0, memo, only=only, skip=skip)
    entries = {e.get("id"): e for e in project_designs or [] if isinstance(e, dict)}
    formats: dict = {}
    out = []
    for x in sorted(placed, key=_pre_key):
        d = x["design"]
        cid = f"{d['drawing'] if d['kind'] == 'archive' else d['id']}:{x['sym']}"
        source = _source_block(x)
        plan = {"shape_id": brief.get("id"), "variant": None, "concept": None, "legend": x["plan"]["legend"],
                "grid": x["plan"]["grid"], "doors": x["plan"]["doors"], "source": source,
                "adapted_from": f"archive:{d['drawing']}:{x['sym']}" if d["kind"] == "archive" else f"project:{d['id']}:{x['sym']}"}
        for k in ("open", "walls"):         # a format-2 plan's room lines and free-standing walls, when the placement kept them
            if x["plan"].get(k):
                plan[k] = copy.deepcopy(x["plan"][k])
        if d["id"] not in formats:
            formats[d["id"]] = _plan_format(t, d, entries)
        out.append({"id": cid, "plan": plan, "source": source, "fit": x["fit"], "plan_format": formats[d["id"]],
                    "design": {k: d.get(k) for k in ("kind", "id", "drawing", "design", "subdivision", "apt_type",
                                                     "accepted", "score", "time")}})
    return out


def _plan_format(t: dict, d: dict, entries: dict) -> int:
    """2 when design `d` as drawn (the archive's drawing, or the project design's plan file) has `open` or `walls`, else 1."""
    try:
        if d["kind"] == "archive":
            doc = t["_archive"].drawing(d["drawing"]) or {}
            src = doc.get("layout") if isinstance(doc.get("layout"), dict) else doc
        else:
            e = entries.get(d["id"]) or {}
            src = e.get("plan") if isinstance(e.get("plan"), dict) else json.loads(Path(e["plan"]).read_text(encoding="utf-8"))
    except Exception:   # noqa: BLE001  (unreadable: the placed plan is all there is)
        return 1
    return 2 if isinstance(src, dict) and (src.get("open") or src.get("walls")) else 1


def _candidate(rank: int, x: dict, brief: dict, t: dict, zones, od: Path | None, pictures: bool) -> dict:
    from . import tools as TL
    d, ev = x["design"], x["ev"]
    cid = f"archive:{d['drawing']}:{x['sym']}" if d["kind"] == "archive" else f"project:{d['id']}:{x['sym']}"
    source = _source_block(x)
    plan = {"shape_id": brief.get("id"), "variant": f"R{rank}", "concept": None, "legend": x["plan"]["legend"],
            "grid": x["plan"]["grid"], "doors": x["plan"]["doors"], "source": source,
            "adapted_from": cid}
    for k in ("open", "walls"):         # a format-2 design's room lines and free-standing walls, as placed (H227)
        if x["plan"].get(k):
            plan[k] = copy.deepcopy(x["plan"][k])
    meas = {}
    chk = None
    if ev is not None:
        meas = dict(ev["measures"].get("measures") or {})
        chk = {"valid": ev["valid"], "target_met": ev["target_met"], "failed": ev["failed"], "judge": ev["judge"]}
    c = {"format": CANDIDATE_FORMAT, "rank": rank, "id": cid, "source": source, "plan": plan, "picture": None, "check": chk,
         "measures": meas, "conditions": x["conditions"], "meets_all": x["meets_all"],
         "stored_furniture_score": d["score"]}
    if od is not None:
        lp = od / f"{rank}.layout.json"
        lp.write_text(json.dumps(plan, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        c["plan_file"] = str(lp)
        if pictures:
            try:
                pic = TL.picture(brief, plan, od / f"{rank}.png", run=(ev or {}).get("run"), zones=zones,
                                 title=f"{brief.get('id')} R{rank} ({d['kind']} {d['id'][:12] if d['kind'] == 'archive' else d['id']}, {x['sym']})")
                c["picture"] = str(pic)
            except Exception as e:   # noqa: BLE001
                c["picture_error"] = repr(e)
        (od / f"{rank}.candidate.json").write_text(json.dumps(c, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return c


def text(res: dict) -> str:
    """The answer in plain lines (for the agent and the desk tool)."""
    if res["target"] is None:
        return res["text"]
    c = res["conditions"]
    L = [f"REUSE for {res['apartment']}: outline {res['target']['outline_key']} type {res['target']['type']}; "
         f"sources {', '.join(c['sources'])}, fit {c['fit']}, same type {c['same_type']}, mirror {c['mirror']}, "
         f"brief {c['brief']}"]
    k = res["counts"]
    L.append(f"{k.get('designs', 0)} designs with this outline; {k.get('placed_plans', 0)} placed plans; {k.get('evaluated', 0)} "
             f"checked and measured, {res['not_evaluated']} not (limit_eval {k.get('limit_eval', LIMIT_EVAL)})")
    if not res["candidates"]:
        L.append("NO CANDIDATE meets the conditions on this outline.")
    for x in res["candidates"]:
        s = x["source"]
        who = f"from the archive ({(s['provenance'] or {}).get('model') or 'unknown model'}, {(s['provenance'] or {}).get('brief') or ''} {(s['provenance'] or {}).get('record') or ''})".replace(" )", ")") \
            if s["kind"] == "archive" else f"from this project ({s['design']}, {s.get('subdivision')})"
        ch = x["check"]
        chk = "not checked" if ch is None else (f"valid {ch['valid']}, target {ch['target_met']}, failed {', '.join(ch['failed']) or 'none'}"
                                                + (f", to judge: {', '.join(j['id'] for j in ch['judge'])}" if ch["judge"] else ""))
        fur = (x["measures"].get(FURNITURE) or {}).get("score") if isinstance(x["measures"].get(FURNITURE), dict) else None
        open_ = [f"{q['name']} ({q['state']})" for q in x["conditions"] if q["state"] != "met"]
        L.append(f"R{x['rank']} {x['id']} fit {s['fit']}, {'as drawn' if s['sym'] == 'id' else 'mirrored ' + s['sym']}, {who}"
                 f"; furniture score {fur}; {chk}; "
                 + ("MEETS EVERY CONDITION" if x["meets_all"] else "open: " + "; ".join(open_)))
    if res.get("similar"):
        L.append(f"{len(res['similar'])} similar outlines (fit similar; to adapt, never placed unchanged)")
    return "\n".join(L)


# ============================================================================================================ placer ===

def _jsonfile(p: Path, default=None):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def place(agent_dir) -> int:
    """The placer (section 1.5): per apartment of a studio job folder (`apts/<apt>/brief.json`, `design/`, `zones.md`,
    `conditions.json`, `project_designs.json`, the archive home in `tools/settings.json` as `archive_home`) the engine runs
    and the top candidate meeting every condition is written unchanged as `plans/<apt>/A.layout.json` with its `source`
    block; an apartment without one gets no plan and its reason under `did_not_work`. Writes `report.json` in the job
    protocol's form and logs plain lines on stdout. Returns 0."""
    from . import zones as Z
    root = Path(agent_dir)
    settings = _jsonfile(root / "tools" / "settings.json", {}) or {}
    cond = _jsonfile(root / "conditions.json", None)
    if isinstance(cond, dict) and "conditions" in cond and set(cond) - set(FIELDS):
        cond = cond["conditions"]
    pd = _jsonfile(root / "project_designs.json", []) or []
    if isinstance(pd, dict):
        pd = pd.get("designs") or []
    home = settings.get("archive_home") or settings.get("reuse_home")
    apts = settings.get("apartments") or (sorted(p.name for p in (root / "apts").iterdir() if p.is_dir()) if (root / "apts").is_dir() else [])
    zl = Z.load_for(root)
    done, worked, failed, designs = [], [], [], {}
    for apt in apts:
        a = root / "apts" / apt
        brief = _jsonfile(a / "brief.json")
        if brief is None:
            failed.append({"what": f"{apt}: no plan", "why": "the apartment's brief cannot be read"})
            done.append({"apartment": apt, "what": "no plan: the brief cannot be read", "plans": []})
            continue
        files = a / "design" if (a / "design").is_dir() else root / "design"
        print(f"{apt}: searching the archive and the project", flush=True)
        try:
            r = search(brief, conditions=cond, project_designs=pd, files=files, zones=zl, home=home,
                       out_dir=a / "work" / "reuse", pictures=False)
        except Exception as e:   # noqa: BLE001
            failed.append({"what": f"{apt}: no plan", "why": f"the search failed: {e}"})
            done.append({"apartment": apt, "what": "no plan: the search failed", "plans": []})
            print(f"{apt}: the search failed: {e}", flush=True)
            continue
        top = next((c for c in r["candidates"] if c["meets_all"]), None)
        if top is None:
            why = ("no design of the archive or the project meets every condition on this outline"
                   if r["candidates"] else "no design of the archive or the project fits this outline under the conditions")
            open_ = r["candidates"][0]["conditions"] if r["candidates"] else []
            open_ = [f"{q['name']}: {q['state']} ({q['why']})" for q in open_ if q["state"] != "met"]
            failed.append({"what": f"{apt}: no plan", "why": why + (("; the best one: " + "; ".join(open_)) if open_ else "")})
            done.append({"apartment": apt, "what": "no plan: " + why, "plans": []})
            print(f"{apt}: no plan ({why})", flush=True)
            continue
        plan = dict(top["plan"], variant="A")
        out = root / "plans" / apt
        out.mkdir(parents=True, exist_ok=True)
        (out / "A.layout.json").write_text(json.dumps(plan, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        s = top["source"]
        what = (f"Placed unchanged {('from the archive' if s['kind'] == 'archive' else 'from ' + str(s['design']))}"
                f"{'' if s['sym'] == 'id' else ', mirrored'} (fit {s['fit']}, rank 1 of {len(r['candidates'])}).")
        done.append({"apartment": apt, "what": what, "plans": ["A"]})
        worked.append(f"{apt}: {what}")
        designs[f"{apt}/A"] = {"outcome": "placed", "source": s, "conditions": top["conditions"], "check": top["check"],
                               "how": "direct placement by the reuse engine; no line was judged by an agent"}
        print(f"{apt}: placed {top['id']}", flush=True)
    rep = {"format": "studio-next-job-report@1", "job": settings.get("job"), "asked": "Place existing designs that meet the conditions.",
           "done": done, "worked": worked, "did_not_work": failed,
           "summary": (f"{sum(1 for d in done if d['plans'])} of {len(done)} apartments got a design placed unchanged from the "
                       "archive or the project; " + (f"{len(failed)} need an agent to adapt or design." if failed else "none is left.")),
           "designs": designs}
    (root / "report.json").write_text(json.dumps(rep, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(rep["summary"], flush=True)
    return 0


def _main(argv=None) -> int:
    import sys
    argv = list(sys.argv[1:] if argv is None else argv)
    if len(argv) == 2 and argv[0] == "place":
        return place(argv[1])
    print("usage: python -m stc.floorplan.reuse place <agent folder>", file=sys.stderr)
    return 2


if __name__ == "__main__":
    import sys
    sys.exit(_main())
