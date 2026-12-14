"""Unit tests of `stc.evals.library` (H010, T005): the symmetry helpers, the context signature, the numpy agreement used
by the library against `stc.evals.rankings.agreement`, the argument checks and the export guard (DR12)."""
from __future__ import annotations

import random

import numpy as np
import pytest

from stc import config
from stc.evals import library as LB
from stc.evals import rankings as K


def test_compose_sym_is_the_klein_group():
    for a in LB.SYMS:
        assert LB.compose_sym(a, a) == "id"
        assert LB.compose_sym(a, "id") == a
        for b in LB.SYMS:
            assert LB.compose_sym(a, b) == LB.compose_sym(b, a)
    assert LB.compose_sym("mx", "my") == "mxy"


def test_mirror_index_equals_rankings_mirror_labels():
    rnd = random.Random(5)
    W, H = 7, 5
    lab = "".join(rnd.choice("LBKTH.") for _ in range(W * H))
    for s in LB.SYMS:
        perm = [LB._mirror_index(k, s, W, H) for k in range(W * H)]
        assert "".join(lab[i] for i in perm) == K.mirror_labels(lab, s, W, H)


def _agreement_numpy(a: str, b: str, W: int, H: int, cells: set) -> float:
    syms = K.outline_symmetries("", W, H, cells)
    inside = np.array([k for k in range(W * H) if (k % W, k // W) in cells])
    A = np.frombuffer(a.encode("ascii"), dtype=np.uint8)[inside]
    B = np.frombuffer(b.encode("ascii"), dtype=np.uint8)
    best = 0.0
    for s in syms:
        perm = np.array([LB._mirror_index(k, s, W, H) for k in range(W * H)])
        best = max(best, float(np.count_nonzero(A == B[perm][inside])) / len(inside))
    return best


@pytest.mark.parametrize("seed", range(6))
def test_numpy_agreement_equals_rankings_agreement(seed):
    rnd = random.Random(seed)
    W, H = 8, 6
    cells = {(i, j) for i in range(W) for j in range(H)} if seed % 2 else {(i, j) for i in range(W) for j in range(H) if not (i < 3 and j > 3)}
    def lab():
        return "".join(rnd.choice("LBKT") if (k % W, k // W) in cells else "." for k in range(W * H))
    for _ in range(20):
        a, b = lab(), lab()
        assert _agreement_numpy(a, b, W, H, cells) == pytest.approx(K.agreement(a, b, W, H), abs=1e-12)


def _shape(W, H, sides, door):
    return {"W": W, "H": H, "sides": [{"cell": list(c), "side": sd, "flag": f, "door": False} for c, sd, f in sides],
            "app_door": {"sides": [list(d) for d in door]}}


def test_context_signature_mirrors_cells_and_sides():
    sh = _shape(4, 3, [((0, 0), "W", "facade"), ((3, 2), "N", "corridor")], [(3, 2, "N")])
    mx = LB.context_signature(sh, "mx")
    assert mx == (((0, 2, "N", "corridor"), (3, 0, "E", "facade")), ((0, 2, "N"),))
    my = LB.context_signature(sh, "my")
    assert my == (((0, 2, "W", "facade"), (3, 0, "S", "corridor")), ((3, 0, "S"),))
    assert LB.context_signature(sh, "mxy") == LB.context_signature(_shape(4, 3, [((3, 2), "E", "facade"), ((0, 0), "S", "corridor")], [(0, 0, "S")]))


def test_arguments_are_checked():
    with pytest.raises(ValueError):
        LB.library("B30-3S", snaps="sideways", measure=False)
    # R5: the options of the release paths (`exceptions`, `anchor`) went with the releases
    for kw in ({"exceptions": "release"}, {"anchor": "release"}):
        with pytest.raises(TypeError):
            LB.library("B30-3S", measure=False, **kw)


def test_export_refuses_a_folder_in_the_repo(tmp_path):
    with pytest.raises(ValueError):
        LB.export({"shapes": {}}, config.library_root() / "scratch" / "h010" / "lib_export")
