"""A valid `stc-structure-request@1` on a real export of the tests (T2-core, option 0), with made-up candidates whose cells
are exactly the units' cells: two rooms per candidate, split along x or along y. Used by the worker and client tests.
The unit cells come from their `encode` (numpy only), loaded from `src/stc/structure/vendor/` without touching `stc`."""
from __future__ import annotations

import json
from pathlib import Path
import sys

from stc import structure as S
from stc.structure import formats as FM

EXPORT = Path(__file__).resolve().parents[1] / "fixtures" / "T2-core" / "export.json"   # R4: the neutral test building
WORKER = S.package_dir() / "worker.py"


def _vendor():
    sys.dont_write_bytecode = True
    v = str(S.vendor_dir())
    if v not in sys.path:
        sys.path.insert(0, v)
    from stbridge import encode as E
    from stbridge import view as V
    return E, V


def export_doc() -> dict:
    d = json.loads(EXPORT.read_text(encoding="utf-8"))
    return dict(d, options=[d["options"][0]], plans=[], current=None)


def unit_cells(export: dict) -> dict:
    """{(storey, unit id): [(x, y) world lower-left corners]} of every unit of the option."""
    E, V = _vendor()
    frame = E.make_frame(export["building"])
    enc = E.encode_option(export["building"], export["options"][0], facade_walls=True, frame=frame)
    out = {}
    for k, masks in enumerate(enc.unit_masks):
        for uid, m in masks.items():
            out[(k, uid)] = [tuple(V._cell(frame, int(r), int(c))) for r, c in zip(*m.nonzero())]
    return out


def candidates(cells: list) -> list:
    xs = sorted({c[0] for c in cells})
    ys = sorted({c[1] for c in cells})
    mx, my = xs[len(xs) // 2], ys[len(ys) // 2]
    out = []
    if len(xs) > 1:
        out.append({"id": "split:x", "types": ["Living room", "Bedroom"],
                    "cells": [[x, y, 0 if x < mx else 1] for x, y in cells]})
    if len(ys) > 1:
        out.append({"id": "split:y", "types": ["Bathroom", "Studio"],
                    "cells": [[x, y, 0 if y < my else 1] for x, y in cells]})
    return out


def request(stages=("fill", "thin"), empty_every: int = 4) -> dict:
    """Every unit of the option; every `empty_every`-th unit without a candidate."""
    ex = export_doc()
    units = []
    for i, ((k, uid), cells) in enumerate(sorted(unit_cells(ex).items())):
        cs = [] if i % empty_every == empty_every - 1 else candidates(cells)
        units.append({"unit": uid, "storey": k, "apartment": f"F{k + 1}-{i:02d}", "fixed": None, "candidates": cs})
    if list(stages) == ["thin"]:
        for u in units:
            u["fixed"] = u["candidates"][-1]["id"] if u["candidates"] else None
    return {"format": FM.REQUEST, "export": ex, "stages": list(stages), "objective": "max", "tol": 0.05,
            "facade_walls": True, "support_exclude": True, "device": "auto", "threads": 1,
            "budget_s": {"fill": 60, "reloop": 60, "thin": 60}, "units": units}
