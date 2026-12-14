"""The layout engine (Apartment_Generators v0.5.0), used through its own code, unchanged.

Inputs are built by the engine's Catalog (native apartment-mix-layouts adapter and Builder), samples come from
load_model and sample (docs/inference.md, "Explicit single-candidate API"), every sample is checked by the engine's
Strict Validity v1.2 (evaluation.api.evaluate_candidate). Nothing is written to the engine's own state folder:
the Catalog writes its baseline files under this app's .state folder.
"""
from __future__ import annotations

import base64, copy, hashlib, json, pathlib, threading, time
import numpy as np

CELL = 0.625
ROOM_TYPE = {1: "Balcony", 2: "Storeroom", 3: "Corridor", 4: "Living", 5: "Kitchen"}
for _c in range(6, 10): ROOM_TYPE[_c] = "Bath"
for _c in range(10, 16): ROOM_TYPE[_c] = "Bedroom"


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


class InputError(ValueError):
    """A request the engine cannot take; the message is shown to the caller."""


# --------------------------------------------------------------------------------------------------- input documents

def native_from_plain(body: dict) -> dict:
    """Form (b) of INTERFACE.md: one floor's units in plain terms, wrapped into a one-option v1 export."""
    b = body.get("building") or {}
    units = body.get("units") or []
    if not units: raise InputError("units: at least one apartment is needed")
    types, seen = [], set()
    for u in units:
        t = u.get("typeName")
        if t not in {"1r", "2r", "3r", "4r", "5r"}: raise InputError(f"unit {u.get('id')}: typeName must be 1r to 5r")
        if t not in seen:
            seen.add(t); types.append({"id": "t" + t[0], "name": t})
        u.setdefault("typeId", "t" + t[0])
    return {"format": "apartment-mix-layouts", "version": 1, "units": "m", "gridStep": CELL,
            "building": {"floors": 1, "contours": b.get("contours") or [], "cores": b.get("cores") or [],
                         "supportPoints": b.get("supportPoints") or []},
            "types": types, "plans": [], "current": None,
            "options": [{"index": 0, "floors": [{"floor": 0, "units": units, "corridors": body.get("corridors") or []}]}]}


# --------------------------------------------------------------------------------------------------- rooms as polygons

def trace(cells: np.ndarray) -> list[list[tuple[int, int]]]:
    """Outlines of a set of cells as rings of grid vertices (row line, column line), counter-clockwise in the
    model's local frame (x = column, y = 64 - row), holes clockwise, collinear vertices removed."""
    edges = {}
    R, C = cells.shape
    for r, c in zip(*np.nonzero(cells)):
        # each cell's four sides, oriented so the cell lies left of the edge in local (x right, y up)
        # vertex (i, j) = (row line i, column line j); local y grows as i shrinks
        if r == 0 or not cells[r - 1, c]: edges[(r, c + 1)] = (r, c)          # top side, right to left
        if r == R - 1 or not cells[r + 1, c]: edges[(r + 1, c)] = (r + 1, c + 1)  # bottom side, left to right
        if c == 0 or not cells[r, c - 1]: edges[(r, c)] = (r + 1, c)          # left side, downwards
        if c == C - 1 or not cells[r, c + 1]: edges[(r + 1, c + 1)] = (r, c + 1)  # right side, upwards
    # a vertex may start two edges where two cells touch at a corner only; keep a list per start
    starts: dict = {}
    for a, b in edges.items(): starts.setdefault(a, []).append(b)
    rings = []
    while starts:
        a0 = next(iter(starts)); ring = [a0]; a = a0
        while True:
            b = starts[a].pop()
            if not starts[a]: del starts[a]
            if b == a0: break
            ring.append(b); a = b
            if a not in starts: break
        out = []
        n = len(ring)
        for i in range(n):
            p, q, s = ring[i - 1], ring[i], ring[(i + 1) % n]
            if (q[0] - p[0]) * (s[1] - q[1]) != (q[1] - p[1]) * (s[0] - q[0]): out.append(q)
        rings.append(out)
    return rings


def rooms_of(labels: np.ndarray, mask: np.ndarray, to_world: np.ndarray) -> list[dict]:
    from scipy.ndimage import label
    out, n = [], 0
    for code in range(1, 16):
        lab, k = label((labels == code) & (mask > 0))
        for i in range(1, k + 1):
            z = lab == i
            if z.sum() < 4: continue          # the engine leaves components of 1 to 3 cells out of its rooms
            n += 1
            rings = []
            for ring in trace(z):
                pts = []
                for (row, col) in ring:
                    p = to_world @ [col * CELL, (64 - row) * CELL, 1.0]
                    pts.append([round(float(p[0]), 4), round(float(p[1]), 4)])
                rings.append(pts)
            # the source transform may mirror: make the outline counter-clockwise in world terms (holes clockwise)
            signed = lambda ring: sum(ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1] for i in range(len(ring)))
            if signed(max(rings, key=lambda r: abs(signed(r)))) < 0: rings = [r[::-1] for r in rings]
            out.append({"id": n, "type": ROOM_TYPE[code], "engine_code": code, "cells": int(z.sum()),
                        "area_m2": round(float(z.sum()) * CELL * CELL, 2), "polygon": rings})
    return out


# --------------------------------------------------------------------------------------------------- the engine

class Engine:
    def __init__(self, resources: str, state: pathlib.Path):
        self.resources = resources
        self.state = pathlib.Path(state); self.state.mkdir(parents=True, exist_ok=True)
        self.runtime = None
        self.model = "loading"
        self.error = None
        self.identity = {"name": "Apartment_Generators", "version": "0.5.0", "step": 23805, "checkpoint_sha256": None}
        self.load_s = None
        self._catalogs: dict[str, object] = {}
        self._lock = threading.Lock()

    # ---- model
    def load(self):
        try:
            t = time.perf_counter()
            from spatialtimber_apartments import load_model
            self.runtime, _ = load_model(self.resources)
            self.identity["checkpoint_sha256"] = self.runtime["_manifest"].get("source_checkpoint_provenance_only")
            self.load_s = round(time.perf_counter() - t, 1)
            self.model = "ready"
        except BaseException as e:  # shown in health; nothing retries by itself
            self.model = "failed"; self.error = f"{type(e).__name__}: {e}"

    def release(self):
        if self.runtime is not None:
            import gc, torch
            self.runtime = None; gc.collect(); torch.cuda.empty_cache()
        self.model = "stopped"

    # ---- inputs
    def catalog(self, body: dict):
        """The engine's Catalog for one input (form a or b), cached by the document's hash."""
        blob = None
        if "export" in body: doc = body["export"]
        elif "export_path" in body:
            p = pathlib.Path(body["export_path"])
            if not p.is_file(): raise InputError(f"export_path: no such file {p}")
            blob = p.read_bytes()          # the file's own bytes: the engine binds the source by their hash
            try: doc = json.loads(blob)
            except json.JSONDecodeError as e: raise InputError(f"export_path: not JSON: {e}")
        elif "units" in body and "building" in body: doc = native_from_plain(copy.deepcopy(body))
        else: raise InputError("input: give export, export_path, or building with units")
        if not isinstance(doc, dict) or doc.get("format") != "apartment-mix-layouts":
            raise InputError("export: an apartment-mix-layouts v1 document is needed")
        if blob is None: blob = json.dumps(doc, sort_keys=True, separators=(",", ":")).encode()
        key = sha(blob)
        with self._lock:
            if key in self._catalogs: return self._catalogs[key], key
            folder = self.state / "inputs" / key[:24]; folder.mkdir(parents=True, exist_ok=True)
            src = folder / "export.json"
            if not src.exists(): src.write_bytes(blob)
            from spatialtimber_apartments.webapp.catalog import Catalog
            try: cat = Catalog(src, folder / "catalog")
            except (ValueError, KeyError) as e: raise InputError(f"the engine refused the export: {e}")
            self._catalogs[key] = cat
            return cat, key

    def apartments(self, cat, wanted=None):
        by = {a["apartment_id"]: a for a in cat.apartments.values()}
        if wanted and not all(isinstance(k, str) for k in wanted):   # form (b): the units themselves
            wanted = [u.get("id") for u in wanted if isinstance(u, dict)]
        keys = wanted or sorted(by)
        out = []
        for k in keys:
            if k not in by: raise InputError(f"unit {k} is not in the export")
            out.append(by[k])
        return out

    def describe(self, a: dict) -> dict:
        kept = set(a.get("kept_support_ids") or [])
        d = {"key": a["apartment_id"], "status": a["status"], "type": a["programme_type"],
             "bedrooms": a["required_bedrooms"], "blockers": a.get("blockers") or [],
             "outline": a["boundary_world_m"], "entrance": a["entrance_world_m"],
             "partition_points": [{"id": s["id"], "x": s["world_m"][0], "y": s["world_m"][1], "used": True}
                                  for s in a.get("supports", []) if s["id"] in kept]}
        if a["status"] == "READY":
            d.update(input_sha256=a["input_sha256"], condition_id=a["condition_id"], tensor_sha256=a["tensor_sha256"])
        return d

    def condition(self, cat, a: dict, bedrooms=None, points="all"):
        """The prepared condition for one apartment with an optional bedroom count and subset of partition points,
        built by the engine's own Builder from the engine's baseline input."""
        if a["status"] != "READY": raise InputError(f"{a['apartment_id']} is BLOCKED: " + "; ".join(a.get("blockers") or []))
        from spatialtimber_apartments.webapp import storage
        from spatialtimber_apartments.webapp.builder import input_condition, plain
        from spatialtimber_apartments.webapp.catalog import origin
        from spatialtimber_apartments.inputs.prepared import PreparedCondition
        payload = storage.read(cat.source_file(a["input_file"]))
        count = a["required_bedrooms"] if bedrooms is None else bedrooms
        if type(count) is not int or not 0 <= count <= 4: raise InputError("bedrooms must be an integer 0 to 4")
        if points != "all":
            ids = set(points or [])
            known = {p["id"] for p in payload["partition"]["anchors"]}
            if not ids <= known: raise InputError(f"partition_points: unknown ids {sorted(ids - known)}")
            payload["partition"]["anchors"] = [p for p in payload["partition"]["anchors"] if p["id"] in ids]
            payload["partition"]["state"] = "provided_nonempty" if ids else "provided_empty"
        changed = points != "all" or count != a["required_bedrooms"]
        payload, arrays, cid = input_condition(payload, count=count if count != a["required_bedrooms"] else None)
        mask = arrays["apartment_mask_64"][0, 0]
        input_sha = sha(storage.encode(plain(payload))) if changed else a["input_sha256"]
        ident = json.dumps({"source": origin(a), "input_sha256": input_sha}, sort_keys=True)
        cond = PreparedCondition.from_arrays(arrays["rgb64"], mask, count, ident)
        entrances = [e["segment_local_m"] for e in payload["entrances"]]
        return cond, mask, entrances, {"input_sha256": input_sha, "condition_id": cid, "tensor_sha256": cond.tensor_sha256,
                                       "source_sha256": a["source_export_sha256"], "unit_id": a["apartment_id"]}

    # ---- one sample
    def sample(self, cat, a: dict, seed: int, bedrooms=None, points="all") -> dict:
        if self.model != "ready": raise RuntimeError(f"model is {self.model}")
        cond, mask, entrances, ident = self.condition(cat, a, bedrooms, points)
        import torch
        from spatialtimber_apartments.inference.sampling import sample
        from spatialtimber_apartments.evaluation.api import evaluate_candidate
        t = time.perf_counter()
        r = sample(self.runtime, cond, int(seed)); torch.cuda.synchronize()
        s_s = time.perf_counter() - t
        y = np.asarray(r["labels64"], dtype=np.uint8)
        t = time.perf_counter()
        ev = evaluate_candidate(y, mask, entrances, cond.count)
        e_s = time.perf_counter() - t
        c = ev["classification"]
        M = np.asarray(a["world_to_model_matrix"], float)
        return {"key": a["apartment_id"], "seed": str(seed),
                "verdict": {"classification": c["classification"], "requested_bedrooms": c["requested_count"],
                            "bedrooms": c["actual_count"], "functional": c["strict_flags"]["FunctionalPass"] is True,
                            "accessibility": c["strict_flags"]["AccessibilityPass"] is True,
                            "geometry": c["strict_flags"]["GeometryPass"] is True, "failure_codes": c["failure_codes"]},
                "rooms": rooms_of(y, mask, np.linalg.inv(M)),
                "labels64": base64.b64encode(np.ascontiguousarray(y).tobytes()).decode(),
                "grid": {"cell_m": CELL, "world_to_model": M.tolist(), "row_of_local_y": "row = 63 - floor(local_y / 0.625)"},
                "identity": {**ident, "checkpoint_sha256": self.identity["checkpoint_sha256"], "engine": "0.5.0",
                             "bedrooms": cond.count},
                "timing": {"sample_s": round(s_s, 2), "evaluate_s": round(e_s, 2)}}
