"""
Pool of pre-drawn apartment interiors (SpatialTimber-Building_Composer archives).

Reads the drawings under `sources/caadria/design_archive*/drawings/` of a
Building Composer clone, keeps those that passed the quality gate in at least
one recheck (`recheck.gate_pass` in the archive's `index.jsonl`), and matches
them to apartments by their cell mask.

Drawing format (design_archive/README.md): `layout.grid` is a list of rows,
top row first, one character per 0.625 m cell, `#` outside the apartment;
`layout.legend` maps characters to room types.

Interior walls are the unit edges between two cells of different rooms,
except between an open kitchen and a living room or studio (no wall there:
rule R10, the E13 wall model and metrics.py merge the two).
"""

from __future__ import annotations

import glob
import json
import os
from dataclasses import dataclass

import numpy as np

OPEN_TO = {"Living room", "Studio"}
HABITABLE = {"Living room", "Studio", "Bedroom", "Children", "Kitchen"}   # E10 rules.HABITABLE
FACADE_MIN_GRIDS = 2                                                      # E10 rules.FACADE_MIN_GRIDS
ENTRY_ROOMS = {"Corridor", "Living room", "Studio"}                       # rooms the apartment may be entered through
ACCESS_MIN_GRIDS = 2                                                      # their unit edges on the stair core or public corridor


@dataclass
class Drawing:
    hash: str
    apt_type: str
    rooms: np.ndarray      # (h, w) int, row 0 = lowest cell row (world y up), -1 outside
    types: list            # room index -> room type

    @property
    def mask(self) -> np.ndarray:
        return self.rooms >= 0


def _drawing(d: dict) -> Drawing:
    grid = d["layout"]["grid"][::-1]            # stored top row first; flip so row 0 is the lowest
    legend = d["layout"]["legend"]
    chars = sorted({ch for row in grid for ch in row if ch != "#"})
    idx = {ch: k for k, ch in enumerate(chars)}
    rooms = np.array([[idx.get(ch, -1) for ch in row] for row in grid], dtype=np.int16)
    return Drawing(d["hash"], d["apt_type"], rooms, [legend[ch] for ch in chars])


def _excluded(root: str) -> set:
    """Hashes never to use: every drawing in design_archive_rejected (rejected in at
    least one check, even if it passed in another context) and every drawing Martin
    marked `false_positive` in design_archive_false_positives (superseded and
    withdrawn entries stay allowed)."""
    out = set()
    rej = os.path.join(root, "design_archive_rejected", "index.jsonl")
    fp = os.path.join(root, "design_archive_false_positives", "index.jsonl")
    for path, want in ((rej, None), (fp, "false_positive")):
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as f:
            for line in f:
                o = json.loads(line)
                if want is None or o.get("status") == want:
                    out.add(o["hash"])
    return out


def load_pool(composer_repo: str) -> list[Drawing]:
    """Every distinct, well-formed, gate-passing drawing of all archives in the clone,
    minus rejected and false-positive drawings (`_excluded`)."""
    root = os.path.join(composer_repo, "sources", "caadria")
    archives = sorted(glob.glob(os.path.join(root, "design_archive*")))
    if not archives:
        raise FileNotFoundError(f"no design_archive* under {root}")
    passed = set()
    for a in archives:
        idx = os.path.join(a, "index.jsonl")
        if os.path.isfile(idx):
            with open(idx, encoding="utf-8") as f:
                for line in f:
                    o = json.loads(line)
                    if (o.get("recheck") or {}).get("gate_pass"):
                        passed.add(o["hash"])
    passed -= _excluded(root)
    out, seen = [], set()
    for a in archives:
        for path in sorted(glob.glob(os.path.join(a, "drawings", "*", "*.json"))):
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            if d["hash"] in seen or d["hash"] not in passed or d.get("malformed") or "layout" not in d:
                continue
            seen.add(d["hash"])
            out.append(_drawing(d))
    return out


def _transforms(a: np.ndarray, transpose: bool):
    """The mirrors of a 2D array (id, mx, my, mxy), plus their transposes when allowed."""
    base = [("id", a), ("mx", a[:, ::-1]), ("my", a[::-1, :]), ("mxy", a[::-1, ::-1])]
    if transpose:
        base += [(n + "T", b.T) for n, b in base]
    return base


class PoolIndex:
    """Drawings keyed by the bytes of their (mirrored) cell mask."""

    def __init__(self, drawings: list[Drawing], transpose: bool = False):
        self.by_mask: dict[tuple, list] = {}
        for d in drawings:
            seen = set()
            for name, rooms in _transforms(d.rooms, transpose):
                key = (rooms.shape, (rooms >= 0).tobytes())
                sig = (key, rooms.tobytes())
                if sig in seen:               # symmetric outline: the same placement twice
                    continue
                seen.add(sig)
                self.by_mask.setdefault(key, []).append((d, name, np.ascontiguousarray(rooms)))

    def match(self, mask: np.ndarray):
        """Placements [(drawing, transform, rooms (h, w), r0, c0)] for an apartment cell mask (H, W)."""
        rr, cc = np.nonzero(mask)
        if not len(rr):
            return []
        r0, c0 = rr.min(), cc.min()
        sub = mask[r0:rr.max() + 1, c0:cc.max() + 1]
        hits = self.by_mask.get((sub.shape, sub.tobytes()), [])
        return [(d, name, rooms, int(r0), int(c0)) for d, name, rooms in hits]


def interior_steps(rooms: np.ndarray, types: list, r0: int, c0: int) -> set:
    """Wall steps ("x"|"y", row, col) between rooms, in raster nodes (cell (r, c) spans nodes r..r+1, c..c+1)."""
    steps = set()
    h, w = rooms.shape

    def wall(a, b):
        if a < 0 or b < 0 or a == b:
            return False
        ta, tb = types[a], types[b]
        return not ((ta == "Open kitchen" and tb in OPEN_TO) or (tb == "Open kitchen" and ta in OPEN_TO))

    for r in range(h):
        for c in range(w):
            if r + 1 < h and wall(rooms[r, c], rooms[r + 1, c]):
                steps.add(("x", r0 + r + 1, c0 + c))
            if c + 1 < w and wall(rooms[r, c], rooms[r, c + 1]):
                steps.add(("y", r0 + r, c0 + c + 1))
    return steps


def daylight_ok(rooms: np.ndarray, types: list, r0: int, c0: int, facade: set) -> bool:
    """Every habitable room keeps at least FACADE_MIN_GRIDS unit edges on the building facade.

    A mirrored drawing can turn a bedroom away from the facade; this keeps the
    E10 daylight rule for the placement in this building.
    """
    h, w = rooms.shape
    count = {}
    for r in range(h):
        for c in range(w):
            k = rooms[r, c]
            if k < 0:
                continue
            R, Cc = r0 + r, c0 + c
            n = (("x", R, Cc) in facade) + (("x", R + 1, Cc) in facade) \
                + (("y", R, Cc) in facade) + (("y", R, Cc + 1) in facade)
            count[k] = count.get(k, 0) + n
    return all(count.get(k, 0) >= FACADE_MIN_GRIDS for k, t in enumerate(types) if t in HABITABLE)


def access_steps(unit: np.ndarray, units: np.ndarray, slab: np.ndarray) -> set:
    """Unit edges of one apartment towards public circulation (stair core or corridor).

    A neighbour cell counts as circulation when it lies on the floor slab but in
    no apartment. Steps use the same keys as `interior_steps` and the facade.
    """
    h, w = unit.shape
    steps = set()
    for r, c in zip(*np.nonzero(unit)):
        for dr, dc, key in ((-1, 0, ("x", r, c)), (1, 0, ("x", r + 1, c)), (0, -1, ("y", r, c)), (0, 1, ("y", r, c + 1))):
            R, Cc = r + dr, c + dc
            if 0 <= R < h and 0 <= Cc < w and slab[R, Cc] and not units[R, Cc]:
                steps.add((key[0], int(key[1]), int(key[2])))
    return steps


def access_ok(rooms: np.ndarray, types: list, r0: int, c0: int, access: set) -> bool:
    """A corridor or living room of the placed drawing has at least ACCESS_MIN_GRIDS
    unit edges on the stair core or public corridor, so the entrance can open into it.

    Apartments with fewer access edges than that in total are not checked (the
    rule cannot hold for any drawing there).
    """
    if len(access) < ACCESS_MIN_GRIDS:
        return True
    h, w = rooms.shape
    count = {}
    for r in range(h):
        for c in range(w):
            k = rooms[r, c]
            if k < 0 or types[k] not in ENTRY_ROOMS:
                continue
            R, Cc = r0 + r, c0 + c
            n = (("x", R, Cc) in access) + (("x", R + 1, Cc) in access) \
                + (("y", R, Cc) in access) + (("y", R, Cc + 1) in access)
            count[k] = count.get(k, 0) + n
    return any(n >= ACCESS_MIN_GRIDS for n in count.values())
