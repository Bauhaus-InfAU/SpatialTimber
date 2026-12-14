"""The cells and walls of the fill on a real project (T022, H225): a copy of `STC_studio_projects/Test design studio` (read
only; skipped where that folder does not exist, as on another machine). For every apartment of its four subdivisions the
design in use (where it has one, else its one-room start plan) and a three-room plan with an Open kitchen go into one
request each; `formats.request_problems` finds no problem in the cells and walls, and the worker (stand-in engine) takes
every request without refusing a unit.
"""
from __future__ import annotations

import os
import shutil
import time
from pathlib import Path

import pytest

from stc_studio import candidates as C
from stc_studio import edits as ED
from stc_studio import fill as F
from stc_studio import project as PJ
from stc.structure import client as SC
from stc.structure import formats as SF

REAL = Path(os.environ.get("STC_TEST_REAL_PROJECT", "(set STC_TEST_REAL_PROJECT)"))


@pytest.fixture(scope="module")
def proj(tmp_path_factory):
    if not (REAL / "project.json").is_file():
        pytest.skip(f"the real project {REAL} is not on this machine")
    p = tmp_path_factory.mktemp("real") / "p"
    p.mkdir()
    for part in ("project.json", "brief", "subdivisions", "jobs"):
        src = REAL / part
        (shutil.copytree if src.is_dir() else shutil.copyfile)(src, p / part)
    return p


def three_rooms(brief: dict) -> dict:
    plan = ED.start_plan(brief)
    ch = next(iter(plan["legend"]))
    cols = sorted({i for r in plan["grid"] for i, c in enumerate(r) if c != "#"})
    grid = ["".join(("b" if i == cols[0] else "o" if i == cols[1] else "l") if c != "#" else "#" for i, c in enumerate(r)) for r in plan["grid"]]
    doors = [dict(d, room="l" if d["room"] == ch else d["room"]) for d in plan["doors"]]
    return dict(plan, legend={"l": "Living room", "o": "Open kitchen", "b": "Bedroom"}, grid=grid, doors=doors)


def test_cells_and_walls_pass_the_formats_and_the_worker(proj, tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STRUCTURE_ENGINE", "standin")
    n_walls = 0
    for sid in ("S1", "S2", "S3", "S4"):
        use = F.designs_in_use(proj, sid)
        fixed, cands = {}, {}
        for a in PJ.apartments(proj, sid):
            apt = a["id"]
            b = PJ.apartment_brief(proj, sid, apt)
            c = C.design_candidate(proj, sid, apt, use[apt]) if apt in use else None
            if c is None:
                plan = ED.start_plan(b)
                cells, types = C.world_cells(b, plan)
                c = {"id": f"start:{apt}", "cells": cells, "types": types, "walls": C.world_walls(b, plan)}
            plan = three_rooms(b)
            cells, types = C.world_cells(b, plan)
            three = {"id": f"three:{apt}", "cells": cells, "types": types, "walls": C.world_walls(b, plan)}
            assert three["walls"], apt
            n_walls += len(c["walls"]) + len(three["walls"])
            cands[apt] = {"complying": [c, three]}
        req = F.request_of(proj, sid, ["fill"], cands, fixed)
        assert SF.request_problems(req) == [], sid
        rd = tmp_path / sid
        SC.start(req, rd)
        t0 = time.time()
        while (s := SC.state(rd))["state"] == "running" and time.time() - t0 < 120:
            time.sleep(0.2)
        assert s["state"] == "done", (sid, s)
    assert n_walls > 100
