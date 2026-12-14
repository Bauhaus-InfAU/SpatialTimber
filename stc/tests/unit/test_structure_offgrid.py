"""A candidate off the building's grid (H276; the fill of G1-2, found by H274).

The case: the unit f2-254 (apartment F3-03) of the repaired apartment-mix program's option G1-2 reaches the corridor's
edge at y = -1 m, 14.4 squares of 0.625 m above the contour's corner at y = -10 m. The canonical frame of its outline puts
the brief's origin on that edge (sx = sy = -1, oy = 1), so every cell of every interior drawn on the brief lies 0.25 m
(0.4 of a square) off the building's grid. The engine rounds the outline's points to the nearest node; a candidate is
moved onto the grid by the same rule, as one translation (the building cell that holds each cell's centre, the archive's
own `world_cell_of_canonical`), and the warning names it. A candidate that still does not fit is left out with its reason
when the request says `leave_out` (the fill does), and the run goes on; without it the request is refused as before.

The fixture `structure_offgrid_G1-2.json` is the export of that fill and its units F3-03 and F3-04 as they were sent.
"""
from __future__ import annotations

import copy
import json
import subprocess
import sys
from pathlib import Path

from stc.structure import formats as FM

sys.path.insert(0, str(Path(__file__).parent))
import structure_fixture as SF  # noqa: E402

FIX = Path(__file__).with_name("structure_offgrid_G1-2.json")
G = FM.GRID


def request(stages=("fill",), **kw) -> dict:
    doc = json.loads(FIX.read_text(encoding="utf-8"))
    return dict({"format": FM.REQUEST, "export": doc["export"], "stages": list(stages), "units": doc["units"]}, **kw)


def run_worker(tmp: Path, req: dict, name: str = "r") -> tuple[int, dict]:
    d = tmp / name
    d.mkdir()
    (d / "request.json").write_text(json.dumps(req), encoding="utf-8")
    p = subprocess.run([sys.executable, str(SF.WORKER), "--request", str(d / "request.json"), "--result",
                        str(d / "result.json"), "--progress", str(d / "progress.json"), "--engine", "standin"],
                       capture_output=True, text=True, timeout=300)
    doc = json.loads((d / "result.json").read_text(encoding="utf-8")) if (d / "result.json").is_file() else None
    assert doc is not None, p.stderr
    return p.returncode, doc


def unit(req: dict, apt: str) -> dict:
    return next(u for u in req["units"] if u["apartment"] == apt)


def test_the_case_is_off_the_grid_by_a_quarter_metre():
    """The fixture holds the case: every cell of F3-03's candidate is 0.25 m off the grid in y, none in x; F3-04's
    candidate is on the grid although its outline has points off it."""
    req = request()
    c = unit(req, "F3-03")["candidates"][0]
    fx = {round((x / G) % 1, 3) for x, _y, _k in c["cells"]}
    fy = {round((y / G) % 1, 3) for _x, y, _k in c["cells"]}
    assert fx == {0.0} and fy == {0.4} and len(c["cells"]) == 90          # -1.625 / 0.625 = -2.6 = -3 + 0.4
    d = unit(req, "F3-04")["candidates"][0]
    assert {round((v / G) % 1, 3) % 1 for x, y, _k in d["cells"] for v in (x, y)} <= {0.0, 1.0}


def test_a_candidate_off_the_grid_is_moved_onto_it_as_the_outline_is(tmp_path):
    req = request()
    code, doc = run_worker(tmp_path, req)
    assert code == 0, doc
    assert FM.result_problems(doc) == []
    c = unit(req, "F3-03")["candidates"][0]
    by = {u["apartment"]: u for u in doc["units"]}
    assert by["F3-03"]["chosen"] == c["id"] and by["F3-04"]["chosen"] == unit(req, "F3-04")["candidates"][0]["id"]
    moved = [w for w in doc["warnings"] if c["id"] in w]
    assert len(moved) == 1, doc["warnings"]
    assert "F3-03" in moved[0] and "f2-254" in moved[0] and "0.25 m" in moved[0] and "nearest node" in moved[0]
    # H278: the unit names the move in numbers, so the page can draw its walls where its interior is drawn
    assert by["F3-03"]["moved"] == [0.0, -0.25] and "moved" not in by["F3-04"]
    # its walls are moved with its cells: each one 0.25 m down, an interior side of storey 2
    inner = {tuple(sorted([tuple(w["a"]), tuple(w["b"])])) for s in doc["storeys"] if s["storey"] == 2
             for w in s["walls"] if w["kind"] == "interior"}
    assert c["walls"]
    for x1, y1, x2, y2 in c["walls"]:
        key = tuple(sorted([(round(x1, 3), round(y1 - 0.25, 3)), (round(x2, 3), round(y2 - 0.25, 3))]))
        assert key in inner, key


def _bad_request(leave_out: bool) -> tuple[dict, str, str]:
    req = request(leave_out=leave_out) if leave_out else request()
    u3, u4 = unit(req, "F3-03"), unit(req, "F3-04")
    bad = copy.deepcopy(u3["candidates"][0])
    bad["id"] = "bad:missing-cell"
    bad["cells"].pop()
    bad["walls"] = [w for w in bad["walls"]]
    u3["candidates"].append(bad)
    d = u4["candidates"][0]
    x, y, k = d["cells"][0]
    d["cells"][0] = [x - 40 * G, y, k]                                     # a cell outside the unit
    d.pop("walls", None)
    return req, bad["id"], d["id"]


def test_without_leave_out_a_bad_candidate_still_refuses_the_request(tmp_path):
    req, _bad, _d = _bad_request(False)
    code, doc = run_worker(tmp_path, req)
    assert code == 2 and doc["format"] == FM.ERROR, doc


def test_with_leave_out_a_bad_candidate_is_left_out_with_its_reason_and_the_rest_runs(tmp_path):
    req, bad, d = _bad_request(True)
    code, doc = run_worker(tmp_path, req)
    assert code == 0, doc
    assert FM.result_problems(doc) == []
    by = {u["apartment"]: u for u in doc["units"]}
    good = unit(req, "F3-03")["candidates"][0]["id"]
    assert by["F3-03"]["chosen"] == good
    assert [x["candidate"] for x in by["F3-03"]["left_out"]] == [bad]
    assert "not the unit's cells" in by["F3-03"]["left_out"][0]["reason"] and "1 missing" in by["F3-03"]["left_out"][0]["reason"]
    assert by["F3-04"]["chosen"] is None and by["F3-04"]["reason"] == "no candidate"
    assert [x["candidate"] for x in by["F3-04"]["left_out"]] == [d]
    assert "outside the unit" in by["F3-04"]["left_out"][0]["reason"]


def test_with_leave_out_a_candidate_off_the_grid_unevenly_is_left_out(tmp_path):
    """Cells that are not one translation away from the grid cannot be put on it honestly: left out, named."""
    req = request(leave_out=True)
    c = unit(req, "F3-04")["candidates"][0]
    x, y, k = c["cells"][3]
    c["cells"][3] = [x + 0.1, y, k]
    c.pop("walls", None)
    code, doc = run_worker(tmp_path, req)
    assert code == 0, doc
    u = next(x for x in doc["units"] if x["apartment"] == "F3-04")
    assert u["chosen"] is None and [x["candidate"] for x in u["left_out"]] == [c["id"]]
    assert "off the 0.625 m grid" in u["left_out"][0]["reason"]
