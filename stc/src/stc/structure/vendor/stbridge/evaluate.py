"""
Batch evaluation of encoded layouts with the FEM surrogate.

Wraps `surrogate.FEMSurrogate` from the SpatialTimber-FEM_Surrogate repository
(path given at construction) and reduces the per-pixel prediction to a few
numbers per layout that can be ranked.
"""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass, asdict

import numpy as np

from .encode import GRID, SUPPORT_CH

UTIL_LIMIT = 1.0        # utilization > 1 = overloaded (surrogate README)
DISP_LIMIT_MM = 20.0    # surrogate README: < 20 mm typically safe
# Leave the 4 slab cells around every support node out of the utilization
# measures: the peaks there are point-support concentrations (Patrick, 2026-10-21).
SUPPORT_EXCLUDE = True
SLAB_CH = (0, 3, 6, 9, 12, 15)


def load_surrogate(repo: str, device: str | None = None):
    """Import FEMSurrogate from the surrogate repository and load its weights."""
    repo = os.path.abspath(repo)
    if repo not in sys.path:
        sys.path.insert(0, repo)
    from surrogate import FEMSurrogate  # noqa: E402

    weights = os.path.join(repo, "surrogate", "weights", "best_model.pth")
    if os.path.getsize(weights) < 1_000_000:
        raise RuntimeError(f"{weights} looks like a Git LFS pointer, run `git lfs pull` in {repo}")
    return FEMSurrogate(weights, device=device)


@dataclass
class Metrics:
    feasible: bool          # max utilization <= 1 and max displacement <= 20 mm
    max_util: float         # peak utilization, any element
    p99_util: float         # 99th percentile over all loaded pixels, less sensitive to single hot pixels
    mean_util: float        # mean over all loaded pixels
    overloaded_px: int      # pixels with utilization > 1
    max_disp_mm: float      # peak absolute displacement
    wall_m: float           # total wall length, all floors (material proxy)

    def as_dict(self):
        return asdict(self)


def excluded_cells(x: np.ndarray) -> np.ndarray:
    """(16, H, W) bool: the slab cells touching a support node (cells r-1..r, c-1..c of node (r, c))."""
    ex = np.zeros((16, *x.shape[1:]), dtype=bool)
    if SUPPORT_EXCLUDE:
        h, w = x.shape[1:]
        for r, c in np.argwhere(x[SUPPORT_CH] > 0):
            ex[list(SLAB_CH), max(r - 1, 0):min(r + 1, h), max(c - 1, 0):min(c + 1, w)] = True
    return ex


def loaded(x: np.ndarray) -> np.ndarray:
    """(16, H, W) bool: pixels whose utilization counts (element present, not next to a support)."""
    return (x[:16] > 0) & ~excluded_cells(x)


def metrics(real: np.ndarray, x: np.ndarray) -> Metrics:
    """Reduce one denormalized prediction (22, H, W) for input x (17, H, W)."""
    util = real[:16]
    present = loaded(x)
    vals = util[present]
    walls = [c for c in range(16) if c % 3 != 0]
    max_util = float(vals.max()) if vals.size else 0.0
    max_disp = float(np.abs(real[16:]).max())
    return Metrics(
        feasible=bool(max_util <= UTIL_LIMIT and max_disp <= DISP_LIMIT_MM),
        max_util=max_util,
        p99_util=float(np.percentile(vals, 99)) if vals.size else 0.0,
        mean_util=float(vals.mean()) if vals.size else 0.0,
        overloaded_px=int((vals > UTIL_LIMIT).sum()),
        max_disp_mm=max_disp,
        wall_m=float(x[walls].sum()) * GRID,
    )


class Evaluator:
    def __init__(self, surrogate_repo: str, device: str | None = None, batch_size: int = 128):
        self.model = load_surrogate(surrogate_repo, device)
        self.batch_size = batch_size

    @property
    def device(self):
        return self.model.device

    def predict(self, tensors: np.ndarray) -> np.ndarray:
        """(N, 17, H, W) binary -> (N, 22, H, W) in engineering units, batched."""
        out = []
        for i in range(0, len(tensors), self.batch_size):
            chunk = tensors[i : i + self.batch_size].astype(np.float32)
            out.append(self.model.to_real(self.model.predict(chunk)))
        return np.concatenate(out) if out else np.zeros((0, 22, *tensors.shape[2:]), np.float32)

    def evaluate(self, tensors: np.ndarray):
        """Return (predictions, [Metrics, ...]). Identical inputs are predicted once."""
        flat = tensors.reshape(len(tensors), -1)
        _, first, inverse = np.unique(flat, axis=0, return_index=True, return_inverse=True)
        real_u = self.predict(tensors[first])
        real = real_u[inverse.reshape(-1)]
        ms_u = [metrics(r, tensors[i]) for r, i in zip(real_u, first)]
        return real, [ms_u[j] for j in inverse.reshape(-1)]


RANK_BY = ("p99", "max", "mean")


def rank_key(m: Metrics, by: str = "p99"):
    """Feasible first, then the chosen utilization measure, then displacement.

    p99 is the default because the peak is usually one hot pixel at a support,
    which moves little between variants. Note that utilization > 1 is common in
    the surrogate's own training data (median peak about 7.8 in shard 0), so
    `feasible` rarely holds and the ranking is relative, not a safety check.
    """
    u = {"p99": m.p99_util, "max": m.max_util, "mean": m.mean_util}[by]
    return (not m.feasible, u, m.max_disp_mm)
