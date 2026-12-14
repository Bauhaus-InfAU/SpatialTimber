"""The structure worker with Patrick Schäferling's real engine on their own example (plan Task 2).

Request: `examples/export_40m_sym.json` of their handoff (option rank 0) and, per apartment, the candidates of the H218
smoke run (`scratch/H218/out/A_state.json`, handed in as world cells), stages fill and thin, budgets 120 s each. The
greedy fill must place the same sequence as their `furnish()` with the identity floor order (H218: part B equal to A):
13 apartments chosen, 1 without a candidate. Skipped without torch, without the weights or without the H218 files.
The device comes from `STC_STRUCTURE_TEST_DEVICE` (default auto: the graphics card when torch sees one). On the CPU
heavy (about 4 minutes on a loaded laptop, 4 threads): run it alone.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

pytest.importorskip("torch")

from stc import config  # noqa: E402
from stc import structure as S  # noqa: E402
from stc.structure import formats as FM  # noqa: E402

HANDOFF_EXPORT = Path("patrick_handoff/2026-11-24/Surrogate Handoff/examples/export_40m_sym.json")
STATE = Path("H218/out/A_state.json")
DEVICE = os.environ.get("STC_STRUCTURE_TEST_DEVICE") or "auto"     # auto, cpu or cuda


def _find(rel: Path) -> Path | None:
    root = config.resolve_home().path
    for base in (root, *root.parents):
        p = base / "scratch" / rel
        if p.is_file():
            return p
        if base.name == "scratch" and (base / rel).is_file():
            return base / rel
    return None


@pytest.fixture(scope="module")
def inputs():
    ex, st, w = _find(HANDOFF_EXPORT), _find(STATE), S.weights_path()
    if ex is None or st is None:
        pytest.skip("their example export or the H218 smoke run state is not on this machine")
    if w is None:
        pytest.skip("no weights: set STC_SURROGATE_WEIGHTS")
    return json.loads(ex.read_text(encoding="utf-8")), json.loads(st.read_text(encoding="utf-8")), w


def build_request(export_all: dict, state: dict) -> dict:
    sys.dont_write_bytecode = True
    if str(S.vendor_dir()) not in sys.path:
        sys.path.insert(0, str(S.vendor_dir()))
    from stbridge import encode as E
    from stbridge import view as V

    opt = next(o for o in export_all["options"] if o["rank"] == 0)
    assert opt["index"] == state["option_index"]
    export = {**export_all, "options": [opt]}
    frame = E.make_frame(export["building"])
    geo = {(g["floor"], g["unit"], g["id"]): g for g in state["geo"]}
    units = []
    for k, floor in enumerate(state["cand"]):
        for uid, cs in floor.items():
            cands = []
            for name, _steps in cs:
                g = geo[(k, uid, name)]
                cells = []
                for i, row in enumerate(g["rooms"]):
                    for j, room in enumerate(row):
                        if room >= 0:
                            x, y = V._cell(frame, g["r0"] + i, g["c0"] + j)
                            cells.append([x, y, room])
                cands.append({"id": name, "types": g["types"], "cells": cells})
            units.append({"unit": uid, "storey": k, "apartment": None, "fixed": None, "candidates": cands})
    return {"format": FM.REQUEST, "export": export, "stages": ["fill", "thin"], "objective": "max", "tol": 0.05,
            "facade_walls": True, "support_exclude": True, "device": DEVICE, "threads": 4,
            "budget_s": {"fill": 120, "thin": 120}, "units": units}


def test_real_engine_on_his_example(inputs, tmp_path):
    export_all, state, weights = inputs
    req = build_request(export_all, state)
    assert FM.request_problems(req) == []
    (tmp_path / "request.json").write_text(json.dumps(req), encoding="utf-8")
    p = subprocess.run([sys.executable, str(S.package_dir() / "worker.py"), "--request", str(tmp_path / "request.json"),
                        "--result", str(tmp_path / "result.json"), "--progress", str(tmp_path / "progress.json"),
                        "--engine", "stbridge", "--weights", str(weights)],
                       capture_output=True, text=True, timeout=1800)
    assert p.returncode == 0, (p.returncode, p.stderr[-3000:], (tmp_path / "result.json").read_text(encoding="utf-8"))
    doc = json.loads((tmp_path / "result.json").read_text(encoding="utf-8"))
    print("RESULT", json.dumps({k: doc[k] for k in ("engine", "stages_done", "timed_out", "seconds", "measures",
                                                     "thinning", "trace", "warnings")}))
    assert FM.result_problems(doc) == []
    chosen = [u for u in doc["units"] if u["chosen"] is not None]
    empty = [u for u in doc["units"] if u["chosen"] is None]
    assert len(chosen) == 13 and len(empty) == 1 and empty[0]["reason"] == "no candidate", doc["units"]
    assert [u["unit"] for u in empty] == [u for _k, u in state["empty"]]
    # placement order: the same unit sequence as their furnish() run (reloop keeps the list's order); the interiors
    # equal where their reloop did not change them afterwards
    seq = sorted(chosen, key=lambda u: u["order"])
    assert [u["unit"] for u in seq] == [pl["unit"] for pl in state["placed"]]
    for u, pl in zip(seq, state["placed"]):
        if not pl.get("relooped"):
            assert u["chosen"] == pl["interior"], (u, pl)
    for s in doc["storeys"]:
        for w in s["walls"]:
            (ax, ay), (bx, by) = w["a"], w["b"]
            assert abs(abs(bx - ax) + abs(by - ay) - 0.625) < 1e-6 and min(abs(bx - ax), abs(by - ay)) < 1e-6, w
    assert doc["stages_done"] == ["fill", "thin"] and doc["engine"]["name"] == "stbridge"
    import torch

    if torch.cuda.is_available() and DEVICE != "cpu":
        assert doc["engine"]["device"] == "cuda", doc["engine"]
    elif DEVICE == "cpu":
        assert doc["engine"]["device"] == "cpu"
    assert "UserWarning" not in p.stderr, p.stderr[-2000:]
    pr = json.loads((tmp_path / "progress.json").read_text(encoding="utf-8"))
    assert pr["stage"] == "thin" and pr["done"] == pr["total"]


def test_real_engine_uses_candidate_walls(inputs, tmp_path):
    """One apartment with one candidate whose `walls` are their room-border walls minus one side: the result's interior
    sides are exactly the given ones (stage fill only, every other apartment empty; about a minute)."""
    import numpy as np

    export_all, state, weights = inputs
    req = build_request(export_all, state)             # puts vendor/ on sys.path
    from stbridge import encode as E
    from stbridge import pool as P
    from stbridge import view as V

    frame = E.make_frame(req["export"]["building"])
    u = next(u for u in req["units"] if u["candidates"])
    c = u["candidates"][0]
    g = next(g for g in state["geo"] if g["floor"] == u["storey"] and g["unit"] == u["unit"] and g["id"] == c["id"])
    steps = sorted(P.interior_steps(np.array(g["rooms"], dtype=np.int16), g["types"], g["r0"], g["c0"]))
    walls = [V._segment(frame, s) for s in steps][1:]
    for v in req["units"]:
        v["candidates"] = []
    u["candidates"] = [dict(c, walls=walls)]
    req["stages"] = ["fill"]
    assert FM.request_problems(req) == []
    (tmp_path / "request.json").write_text(json.dumps(req), encoding="utf-8")
    p = subprocess.run([sys.executable, str(S.package_dir() / "worker.py"), "--request", str(tmp_path / "request.json"),
                        "--result", str(tmp_path / "result.json"), "--progress", str(tmp_path / "progress.json"),
                        "--engine", "stbridge", "--weights", str(weights)],
                       capture_output=True, text=True, timeout=900)
    assert p.returncode == 0, (p.stderr[-3000:], (tmp_path / "result.json").read_text(encoding="utf-8"))
    doc = json.loads((tmp_path / "result.json").read_text(encoding="utf-8"))
    assert FM.result_problems(doc) == []
    got = {(tuple(w["a"]), tuple(w["b"])) for s in doc["storeys"] for w in s["walls"] if w["kind"] == "interior"}
    want = {tuple(sorted([(w[0], w[1]), (w[2], w[3])])) for w in walls}
    assert {tuple(sorted(s)) for s in got} == want and len(want) == len(steps) - 1
    print("WALLS", u["unit"], len(steps), "border steps,", len(want), "given, seconds", doc["seconds"])
