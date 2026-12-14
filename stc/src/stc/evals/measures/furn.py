"""Family `furn`: the Furnisher measures F01 (per room) and F02 (per apartment), per placement (archive_design.md
section 2; complete measurement step 4; decision AR7; paths in `paths.json`).

The Furnisher runs whenever every room is simple (`apartment.structure_ok` of the geom record), whatever rules fail. Its
request is built from the measures, never from an inference: per room in char order (as E12's `check.analyse`) the
polygon of the cells (`filters.outline_of_cells`, only for rooms proven simple), the wm1 windows (midpoint of every
facade run of at least 2 grids, `filters.run_mid_m`), the area and type; per room the stored door point of the door
tree D01 (`room.door_point_m`: the entrance for the entry room, the stored door, the shared-run midpoint for an Open
kitchen zone). A room without a door enters the request without one, recorded with the result (`request.rooms_without_door`).
The request goes through E12's own `check.furnish_layout` (vendored, read-only), fed a result dict built from the
measures; `request_of` builds the same request (tested equal to what `furnish_layout` sends), whose sha256 keys the
result cache.

Corridors have no programme: their F01 entry is null by definition. A placement whose parse fails or that has a room
that is not simple gets no Furnisher result (`apartment.furnisher` null, reason in `not_computable`).

Cache. `scratch/furn_cache/<engine id>/<first two hex>/<request sha256>.json` holds the Furnisher report of one request
(the engine id is the hash of the Furnisher dist, the node version and the wrapper code, so another engine never hits).
It is shared by every home: a re-import or a test import calls the Furnisher only for requests not yet in it. The
stored measures are the facts; the cache only saves time and may be deleted.

Run: `run_many(items, procs=6)` (a thread pool: each call is one `node furnisher-cli.cjs` subprocess).
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from ... import config
from ...archive import doors as D
from ...archive.store import canonical_bytes
from . import geom as GM
from . import topology as TP
from . import versioning as V

FAMILY = "furn"
G = 0.625
# the Furnisher wrapper and the room analysis, own code since rebuild R3 (before: E12 check.py, E10 furnish, config,
# rules, filters); their sha256 enter the family's pins and the engine id
CORE = ("roomcheck", "furnisher_wrapper", "room_config", "room_rules", "room_filters")
CLI_REL = "furnisher-for-rhino/engine-cli/dist/furnisher-cli.cjs"
CACHE_FORMAT = 1


class FurnisherError(RuntimeError):
    """The Furnisher engine is missing, not the pinned build, or its CLI did not answer."""


# ---- engine and version ------------------------------------------------------------------------------------------

_engine = None
_engine_lock = threading.Lock()


def _lock_pins() -> dict:
    lock = json.loads((config.clone_root() / "deps.lock.json").read_text(encoding="utf-8"))
    f = lock["external"]["furnisher"]
    return {"commit": f["commit"], "dist": dict(f["dist"]), "node": lock["runtime"]["node"]}


def engine() -> dict:
    """The Furnisher of the set `pinned`: the checkout `stc.config.furnisher_repo()` names (E10_FURNISHER_REPO), checked against
    `deps.lock.json`: the CLI dist must exist and its sha256 equal the pin. Returns repo, cli path, dist sha256, node
    version and the engine id (hash of dist, node and the wrapper code)."""
    global _engine
    with _engine_lock:
        if _engine is not None:
            return _engine
        pins = _lock_pins()
        repo = config.furnisher_repo()
        if repo is None:
            raise FurnisherError(f"the Furnisher of the pinned set is not configured: set E10_FURNISHER_REPO to the clone of "
                                 f"Bauhaus-InfAU/SpatialTimber-Furnisher at {pins['commit'][:7]} (deps.lock.json), built")
        cli = repo / "furnisher-for-rhino" / "engine-cli" / "dist" / "furnisher-cli.cjs"
        if not cli.is_file():
            raise FurnisherError(f"Furnisher CLI not found at {cli}; set E10_FURNISHER_REPO to the clone of "
                                 f"Bauhaus-InfAU/SpatialTimber-Furnisher at {pins['commit'][:7]} (deps.lock.json) and build it")
        sha = V.sha256_file(cli)
        if sha != pins["dist"][CLI_REL]:
            raise FurnisherError(f"Furnisher CLI {cli} has sha256 {sha}, the pin in deps.lock.json is {pins['dist'][CLI_REL]}")
        try:
            node = subprocess.run(["node", "--version"], capture_output=True, text=True, timeout=60).stdout.strip()
        except FileNotFoundError as e:
            raise FurnisherError("node is not on PATH (the Furnisher CLI runs on Node v20.11.0, deps.lock.json)") from e
        wrapper = wrapper_pins()
        eid = hashlib.sha256(canonical_bytes({"dist": {CLI_REL: sha}, "node": node, "wrapper": wrapper,
                                              "cache_format": CACHE_FORMAT})).hexdigest()[:16]
        _engine = {"repo": str(repo), "cli": str(cli), "dist": {CLI_REL: sha}, "commit_pinned": pins["commit"], "node": node,
                   "node_pinned": pins["node"], "engine_id": eid}
        return _engine


def wrapper_pins() -> dict:
    """sha256 of the wrapper code (`CORE`) by name: part of every engine id, so a changed wrapper never reads another
    wrapper's cached answers."""
    return {k: V.sha256_file(p) for k, p in sorted(V.core_files(*CORE).items())}


def pins() -> dict:
    e = engine()
    return V.pin_set(FAMILY, {"furn.py": __file__, "geom.py": GM.__file__, "doors.py": D.__file__, "topology.py": TP.__file__,
                              **V.core_files(*CORE)}, {"window_model": V.WINDOW_MODEL, "reads": {"geom": GM.version()},
                                "furnisher": {"commit": e["commit_pinned"], "dist": e["dist"], "node": e["node"]}})


def version() -> str:
    return V.version_id(pins())


def cache_dir() -> Path:
    return config.scratch_dir() / "furn_cache" / engine()["engine_id"]


# ---- the request ---------------------------------------------------------------------------------------------------

def _owner_cells(lay: dict, H: int) -> dict:
    by = {}
    for r, row in enumerate(lay["grid"]):
        y = H - 1 - r
        for x, ch in enumerate(row):
            if ch != "#":
                by.setdefault(ch, []).append((x, y))
    return {ch: sorted(cs) for ch, cs in by.items()}


def furnisher_input(doc: dict, shape: dict, sym: str, g: dict) -> tuple[dict | None, dict]:
    """E12's result dict for `check.furnish_layout`, built from the measures of the placement: ({"rooms": {char: room}},
    {}) or (None, not_computable reasons). `g` is the placement's geom record."""
    if not g["parse"]["ok"]:
        return None, {"apartment.furnisher": "parse", "room.furnisher": "parse"}
    if not g["apartment"]["structure_ok"]:
        bad = sorted(r["char"] for r in g["rooms"] if not r["simple"])
        return None, {"apartment.furnisher": f"a room is not simple (no polygon): {bad}", "room.furnisher": "a room is not simple"}
    T = D.Toolkit.get()
    R = T.rules
    lay = D.placed_layout(doc, sym)
    cells = _owner_cells(lay, doc["H"])
    rooms = {}
    for r in g["rooms"]:          # sorted by char, as check.analyse
        ch = r["char"]
        poly = T.outline_of_cells(cells[ch])
        rooms[ch] = {"char": ch, "type": r["type"], "area_m2": r["area_m2"], "furnisher_name": R.FURNISHER_NAME[r["type"]],
                     "polygon_m": [[x * G, y * G] for x, y in poly], "windows": [list(w) for w in r["windows_m"]],
                     "door": None if r["door_point_m"] is None else list(r["door_point_m"])}
    return {"rooms": rooms}, {}


def request_of(res: dict, apt_type: str) -> dict:
    """The request `check.furnish_layout(shape, res)` sends to `furnish.furnish_one_with_geometry` (E12 check.py lines
    493 to 504, same order and rounding)."""
    R = D.Toolkit.get().rules
    req_rooms, doors = [], []
    for r in res["rooms"].values():
        if r["furnisher_name"] is None:
            continue
        req_rooms.append({"name": r["furnisher_name"], "polygon": [[round(x, 4), round(y, 4)] for x, y in r["polygon_m"]],
                          "windows": [[round(x, 4), round(y, 4)] for x, y in r["windows"]], "area": r["area_m2"],
                          "subtype": r["type"]})
    for r in res["rooms"].values():
        if r["door"]:
            doors.append([round(r["door"][0], 4), round(r["door"][1], 4)])
    return {"rooms": req_rooms, "doors": doors, "aptType": R.APT_TYPE[apt_type]}


def request_sha256(req: dict) -> str:
    return hashlib.sha256(canonical_bytes(req)).hexdigest()


# ---- calling the Furnisher and the cache ---------------------------------------------------------------------------

def _cache_path(sha: str) -> Path:
    return cache_dir() / sha[:2] / f"{sha}.json"


def cache_get(sha: str) -> dict | None:
    p = _cache_path(sha)
    if not p.is_file():
        return None
    try:
        e = json.loads(p.read_bytes())
    except (OSError, ValueError):
        return None
    if e.get("request_sha256") != sha or e.get("cache_format") != CACHE_FORMAT:
        return None
    return e["report"]


def cache_put(sha: str, req: dict, rep: dict, seconds: float) -> None:
    p = _cache_path(sha)
    p.parent.mkdir(parents=True, exist_ok=True)
    e = engine()
    tmp = p.with_name(f"{p.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_bytes(canonical_bytes({"cache_format": CACHE_FORMAT, "request_sha256": sha, "request": req, "report": rep,
                                     "engine": {k: e[k] for k in ("dist", "node", "engine_id")}, "seconds": round(seconds, 3)}) + b"\n")
    os.replace(tmp, p)


def _jsonable(x):
    return json.loads(json.dumps(x))


def call(shape: dict, res: dict) -> dict:
    """One Furnisher run through E12's `check.furnish_layout` (one node subprocess). A CLI answer that is not JSON is
    retried once; if it fails again, the error is the result (as `furnish_one_with_geometry` reports it)."""
    T = D.Toolkit.get()
    ctx = D.shape_ctx(shape)
    rep, _raw = T.C.furnish_layout(ctx, res)
    if rep.get("error"):
        rep2, _raw2 = T.C.furnish_layout(ctx, res)
        if not rep2.get("error"):
            rep = rep2
    return _jsonable(rep)


# ---- the record ----------------------------------------------------------------------------------------------------

def record_from_report(base: dict, g: dict, res: dict | None, nc: dict, req: dict | None, sha: str | None, rep: dict | None) -> dict:
    """F01 per room and F02 per apartment from `check.furnish_layout`'s report."""
    rec = dict(base, family=FAMILY, computable=res is not None, not_computable=dict(nc), request_sha256=sha, request=None,
               apartment={"furnisher": None}, rooms=[])
    if res is None:
        rec["rooms"] = [{"char": r["char"], "type": r["type"], "furnisher": None} for r in g["rooms"]]
        return rec
    R = D.Toolkit.get().rules
    rec["request"] = {"rooms": len(req["rooms"]), "doors": len(req["doors"]), "apt_type": req["aptType"],
                      "rooms_without_door": sorted(c for c, r in res["rooms"].items() if not r["door"]),
                      "rooms_not_furnished": sorted(c for c, r in res["rooms"].items() if r["furnisher_name"] is None)}
    by = {fr["char"]: fr for fr in rep.get("rooms") or []}
    rooms = []
    for r in g["rooms"]:
        ch = r["char"]
        if R.FURNISHER_NAME[r["type"]] is None:
            rooms.append({"char": ch, "type": r["type"], "furnisher": None})
            continue
        fr = by.get(ch)
        if fr is None:
            rooms.append({"char": ch, "type": r["type"], "furnisher": None})
            rec["not_computable"][f"room.furnisher[{ch}]"] = "no room result (the Furnisher answered with an error or fewer rooms)"
            continue
        steps = [[s[0], s[1]] for s in fr["steps"]]
        rooms.append({"char": ch, "type": r["type"],
                      "furnisher": {"name": R.FURNISHER_NAME[r["type"]], "area_m2": fr["area_m2"], "score": fr["score"],
                                    "complete": bool(fr["ok"]), "missing_steps": [n for n, c in steps if c < 1],
                                    "steps": steps, "error": fr.get("error"), "warnings": list(fr.get("warnings") or [])}})
    rec["rooms"] = rooms
    err = rep.get("error")
    rec["apartment"]["furnisher"] = {
        "score": rep["score"], "complete": bool(rep["complete"]), "error": err,
        "incomplete_rooms": None if err else sum(1 for fr in rep.get("rooms") or [] if not fr["ok"]),
        "n_rooms": len(rep.get("rooms") or []),
    }
    return rec


def _base(item: dict, ver: str) -> dict:
    return {"pl_id": item["pl_id"], "hash": item["hash"], "drawn_hash": item["drawn_hash"], "shape_id": item["shape"]["shape_id"],
            "sym": item["sym"], "version": ver}


def run_many(items: list[dict], procs: int = 6, ver: str | None = None, log=None) -> tuple[list[dict], dict]:
    """Furnisher measures of many placements. items: {pl_id, hash, drawn_hash, doc, shape, sym, g}. Returns the records
    (in the order of items) and stats (placements, computable, distinct requests, cache hits, calls, seconds)."""
    t0 = time.time()
    ver = ver or version()
    prepared = []
    by_sha: dict[str, tuple] = {}
    for it in items:
        res, nc = furnisher_input(it["doc"], it["shape"], it["sym"], it["g"])
        req = sha = None
        if res is not None:
            req = request_of(res, it["shape"]["type"])
            sha = request_sha256(req)
            by_sha.setdefault(sha, (it["shape"], res, req))
        prepared.append((it, res, nc, req, sha))
    reports: dict[str, dict] = {}
    hits = 0
    todo = []
    for sha in sorted(by_sha):
        rep = cache_get(sha)
        if rep is not None:
            reports[sha] = rep
            hits += 1
        else:
            todo.append(sha)
    calls = 0
    if todo:
        lock = threading.Lock()
        done = [0]

        def work(sha):
            shape, res, req = by_sha[sha]
            t = time.time()
            rep = call(shape, res)
            cache_put(sha, req, rep, time.time() - t)
            with lock:
                done[0] += 1
                if log and done[0] % 250 == 0:
                    log(f"furn: {done[0]} of {len(todo)} Furnisher calls")
            return sha, rep

        with ThreadPoolExecutor(max_workers=max(1, procs)) as ex:
            for sha, rep in ex.map(work, todo):
                reports[sha] = rep
                calls += 1
    recs = [record_from_report(_base(it, ver), it["g"], res, nc, req, sha, reports.get(sha) if sha else None)
            for it, res, nc, req, sha in prepared]
    stats = {"placements": len(items), "computable": sum(1 for p in prepared if p[1] is not None),
             "distinct_requests": len(by_sha), "cache_hits": hits, "furnisher_calls": calls,
             "seconds": round(time.time() - t0, 1), "engine_id": engine()["engine_id"] if items else None}
    return recs, stats


def attach(m: dict, rec: dict | None) -> dict:
    """Merge a furn record into a measure dict (a geom record) for the rule evaluator: `apartment.furnisher` and
    `room.furnisher` (null when not computable; a missing record leaves the paths missing, so rules reading them are
    not computable)."""
    if rec is None:
        return m
    m.setdefault("apartment", {})["furnisher"] = rec["apartment"]["furnisher"]
    by = {r["char"]: r["furnisher"] for r in rec["rooms"]}
    for r in m.get("rooms") or []:
        r["furnisher"] = by.get(r["char"])
    nc = m.setdefault("not_computable", {})
    for k, v in rec.get("not_computable", {}).items():
        nc.setdefault(k, v)
    return m
