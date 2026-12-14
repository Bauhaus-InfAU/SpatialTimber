"""
Layout -> surrogate input tensor.

Turns one building option from the apartment-mix export into the binary
(17, 32, 96) wall map the FEM surrogate was trained on.

Encoding, as found in the training data (generate_data.py and the shards
under 02 Arbeitsbereich/CNN), not as in the surrogate README:

- One pixel per 0.625 m grid node. Rows run along world y, columns along
  world x. The long side of the building goes along the 96 columns.
- Slab (Boden) pixels are cells: cell (i, j) spans nodes i..i+1, j..j+1 and is
  set when its centre lies inside the contour. A footprint of 24 x 79 cells
  therefore covers rows r0..r0+23 while its facade walls sit on nodes r0 and
  r0+24.
- Walls sit on node lines and are half-open: an X wall from node (i, a) to
  (i, b) sets row i, columns a..b-1; a Y wall from (a, j) to (b, j) sets
  rows a..b-1, column j.
- Floor k uses channels 3k (slab), 3k+1 (X walls), 3k+2 (Y walls). The ceiling
  above the top floor goes into slab channel 3n, so a 2-storey building uses
  0..6 (ch 6 = roof) and only a 5-storey one uses ch 15. The README says ch 15
  is always the roof; the training data say otherwise.
- Channel 16: supports, one pixel per support node.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

H, W, C = 32, 96, 17
SUPPORT_CH = 16
MAX_FLOORS = 5
GRID = 0.625
TOL = 1e-3


def slab_ch(floor: int) -> int:
    return 3 * floor


def xwall_ch(floor: int) -> int:
    return 3 * floor + 1


def ywall_ch(floor: int) -> int:
    return 3 * floor + 2


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

def _pts(ring) -> np.ndarray:
    """[{x, y}, ...] -> (n, 2) array without the repeated closing point."""
    a = np.array([[p["x"], p["y"]] for p in ring], dtype=float)
    if len(a) > 1 and np.allclose(a[0], a[-1]):
        a = a[:-1]
    return a


def _inside(px: np.ndarray, py: np.ndarray, poly: np.ndarray) -> np.ndarray:
    """Even-odd point-in-polygon test, vectorised over the query points."""
    inside = np.zeros(px.shape, dtype=bool)
    n = len(poly)
    for k in range(n):
        x1, y1 = poly[k]
        x2, y2 = poly[(k + 1) % n]
        if y1 == y2:
            continue
        crosses = (y1 > py) != (y2 > py)
        xint = x1 + (py - y1) * (x2 - x1) / (y2 - y1)
        inside ^= crosses & (px < xint)
    return inside


@dataclass
class Frame:
    """World metres <-> raster nodes for one building."""

    x0: float           # world x of node column 0 of the footprint
    y0: float           # world y of node row 0 of the footprint
    nx: int             # footprint size in cells along x
    ny: int             # footprint size in cells along y
    swap: bool          # True when world x/y were swapped to put the long side on the columns
    off_r: int          # raster row of node row 0
    off_c: int          # raster column of node column 0
    warnings: list = field(default_factory=list)
    off_grid: set = field(default_factory=set)   # world points rounded onto the grid

    def world(self, x: float, y: float) -> tuple[float, float]:
        """World point -> frame point (applies the swap)."""
        return (y, x) if self.swap else (x, y)

    def node(self, x: float, y: float) -> tuple[int, int]:
        """World point -> raster (row, col) of the nearest node."""
        fx, fy = self.world(x, y)
        j = (fx - self.x0) / GRID
        i = (fy - self.y0) / GRID
        ji, ii = round(j), round(i)
        if abs(j - ji) > TOL or abs(i - ii) > TOL:
            self.off_grid.add((round(x, 3), round(y, 3)))
        return self.off_r + ii, self.off_c + ji


def make_frame(building: dict) -> Frame:
    """Fit the building footprint into the 32 x 96 raster, long side along the columns."""
    pts = np.concatenate([_pts(c["points"]) for c in building["contours"]])
    w = pts[:, 0].max() - pts[:, 0].min()
    h = pts[:, 1].max() - pts[:, 1].min()
    swap = bool(h > w)
    if swap:
        pts = pts[:, ::-1]
    x0, y0 = pts[:, 0].min(), pts[:, 1].min()
    nx = round((pts[:, 0].max() - x0) / GRID)
    ny = round((pts[:, 1].max() - y0) / GRID)
    # nodes 0..n must fit: n + 1 <= raster size
    if ny + 1 > H or nx + 1 > W:
        raise ValueError(
            f"footprint {nx * GRID:.2f} x {ny * GRID:.2f} m needs {ny + 1} x {nx + 1} nodes, "
            f"the surrogate raster is {H} x {W} ({(H - 1) * GRID:.3f} x {(W - 1) * GRID:.3f} m)"
        )
    off_r = (H - (ny + 1)) // 2
    off_c = (W - (nx + 1)) // 2
    return Frame(x0, y0, nx, ny, swap, off_r, off_c)


# ---------------------------------------------------------------------------
# Rasterising
# ---------------------------------------------------------------------------

def ring_steps(frame: Frame, ring) -> set[tuple[str, int, int]]:
    """Unit grid steps along a closed ring.

    Each step is ("x", row, col) for a horizontal step from node (row, col) to
    (row, col + 1), or ("y", row, col) for a vertical one to (row + 1, col).
    Non-orthogonal edges are skipped with a warning.
    """
    pts = _pts(ring)
    steps: set[tuple[str, int, int]] = set()
    n = len(pts)
    for k in range(n):
        r1, c1 = frame.node(*pts[k])
        r2, c2 = frame.node(*pts[(k + 1) % n])
        if r1 == r2 and c1 != c2:
            for c in range(min(c1, c2), max(c1, c2)):
                steps.add(("x", r1, c))
        elif c1 == c2 and r1 != r2:
            for r in range(min(r1, r2), max(r1, r2)):
                steps.add(("y", r, c1))
        elif (r1, c1) != (r2, c2):
            frame.warnings.append(
                f"diagonal edge ({pts[k][0]:.2f}, {pts[k][1]:.2f}) -> "
                f"({pts[(k + 1) % n][0]:.2f}, {pts[(k + 1) % n][1]:.2f}) skipped"
            )
    return steps


def draw_steps(tensor: np.ndarray, floor: int, steps) -> None:
    """Write wall steps of one floor into a (17, H, W) tensor, in place."""
    for kind, r, c in steps:
        if 0 <= r < H and 0 <= c < W:
            tensor[xwall_ch(floor) if kind == "x" else ywall_ch(floor), r, c] = 1


def cell_mask(frame: Frame, rings) -> np.ndarray:
    """(H, W) bool mask of the cells whose centres lie inside the rings (even-odd)."""
    rr, cc = np.mgrid[0:H, 0:W]
    fx = frame.x0 + (cc - frame.off_c + 0.5) * GRID
    fy = frame.y0 + (rr - frame.off_r + 0.5) * GRID
    mask = np.zeros((H, W), dtype=bool)
    for ring in rings:
        poly = _pts(ring)
        if frame.swap:
            poly = poly[:, ::-1]
        mask ^= _inside(fx, fy, poly)
    return mask


# ---------------------------------------------------------------------------
# Building option -> tensor
# ---------------------------------------------------------------------------

def reorder_floors(option: dict, order) -> dict:
    """Copy of `option` with its floors stacked in a new order.

    `order[k]` is the export floor that goes to storey k (0 = bottom). The app
    treats floor splits as order-free (combinations.ts signatureOf) and its
    column snap counts a wall on any floor (snap.ts), so every order is a
    valid building.
    """
    floors = sorted(option["floors"], key=lambda f: f["floor"])
    return {**option, "floors": [{**floors[p], "floor": k} for k, p in enumerate(order)]}


@dataclass
class Encoded:
    tensor: np.ndarray              # (17, 32, 96) uint8
    frame: Frame
    unit_masks: list                # per floor: {unit_id: (H, W) bool cell mask}
    warnings: list


def encode_option(
    building: dict,
    option: dict,
    *,
    facade_walls: bool = False,
    core_walls: bool = False,
    frame: Frame | None = None,
) -> Encoded:
    """Encode one ranked option (export `options[i]`) as a surrogate input.

    Walls are the unit outlines: every edge between two units, between a unit
    and a corridor and between a unit and a core. Facade edges are left out
    unless `facade_walls` is set; core outlines are added with `core_walls`.
    """
    frame = frame or make_frame(building)
    w0 = len(frame.warnings)
    frame.off_grid.clear()
    floors = sorted(option["floors"], key=lambda f: f["floor"])
    n = len(floors)
    if n > MAX_FLOORS:
        raise ValueError(f"{n} floors, the surrogate takes at most {MAX_FLOORS}")

    t = np.zeros((C, H, W), dtype=np.uint8)
    slab = cell_mask(frame, [c["points"] for c in building["contours"]])
    for k in range(n + 1):  # n floors + ceiling above the top one
        t[slab_ch(k)][slab] = 1

    facade = set()
    for c in building["contours"]:
        facade |= ring_steps(frame, c["points"])
    cores = set()
    if core_walls:
        for c in building["cores"]:
            cores |= ring_steps(frame, c["points"])

    unit_masks = []
    for k, fl in enumerate(floors):
        steps = set()
        masks = {}
        for u in fl["units"]:
            for ring in u["rings"]:
                steps |= ring_steps(frame, ring)
            masks[u["id"]] = cell_mask(frame, u["rings"])
        if not facade_walls:
            steps -= facade
        draw_steps(t, k, steps | cores)
        unit_masks.append(masks)

    for s in building.get("supportPoints", []):
        r, c = frame.node(s["x"], s["y"])
        if 0 <= r < H and 0 <= c < W:
            t[SUPPORT_CH, r, c] = 1
        else:
            frame.warnings.append(f"support {s['id']} lies outside the raster")

    warnings = frame.warnings[w0:]
    if frame.off_grid:
        pts = sorted(frame.off_grid)
        warnings.append(
            f"{len(pts)} points off the 0.625 m grid, rounded to the nearest node: "
            + ", ".join(f"({x:g}, {y:g})" for x, y in pts[:6]) + (" ..." if len(pts) > 6 else "")
        )
    return Encoded(t, frame, unit_masks, warnings)
