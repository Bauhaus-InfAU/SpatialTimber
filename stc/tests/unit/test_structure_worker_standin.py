"""The structure worker with its stand-in engine (no torch; plan Task 2): deterministic and valid, a candidate whose
cells are not the unit's is refused naming the unit, the progress file is written per step."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

from stc.structure import formats as FM

sys.path.insert(0, str(Path(__file__).parent))
import structure_fixture as SF  # noqa: E402


def run_worker(tmp: Path, req: dict, name: str = "r") -> tuple[int, dict, Path]:
    d = tmp / name
    d.mkdir()
    (d / "request.json").write_text(json.dumps(req), encoding="utf-8")
    p = subprocess.run([sys.executable, str(SF.WORKER), "--request", str(d / "request.json"), "--result",
                        str(d / "result.json"), "--progress", str(d / "progress.json"), "--engine", "standin"],
                       capture_output=True, text=True, timeout=300)
    doc = json.loads((d / "result.json").read_text(encoding="utf-8")) if (d / "result.json").is_file() else None
    assert doc is not None, p.stderr
    return p.returncode, doc, d


@pytest.mark.parametrize("stages", [["fill", "reloop", "thin"], ["fill"], ["thin"]])
def test_standin_is_deterministic_and_valid(tmp_path, stages):
    req = SF.request(stages)
    code1, doc1, d1 = run_worker(tmp_path, req, "a")
    code2, doc2, d2 = run_worker(tmp_path, req, "b")
    assert code1 == 0 and code2 == 0, (doc1, doc2)
    assert (d1 / "result.json").read_bytes() == (d2 / "result.json").read_bytes()
    assert FM.result_problems(doc1) == []
    assert doc1["stages_done"] == stages and doc1["engine"]["name"] == "standin"
    units = {u["unit"]: u for u in doc1["units"]}
    for u in req["units"]:
        got = units[u["unit"]]
        if not u["candidates"]:
            assert got["chosen"] is None and got["reason"] == "no candidate"
        elif u["fixed"]:
            assert got["chosen"] == u["fixed"]
        else:
            assert got["chosen"] == sorted(c["id"] for c in u["candidates"])[0]
    walls = [w for s in doc1["storeys"] for w in s["walls"]]
    light = [w for w in walls if not w["load_bearing"]]
    inner = [w for w in walls if w["kind"] == "interior"]
    assert inner, "the candidates should give interior sides"
    if "thin" in stages:
        assert light and doc1["thinning"]["removed_m"] == len(light) * FM.GRID
        assert all(w["util"] == 0.5 for w in walls if w["load_bearing"])
    else:
        assert not light and doc1["thinning"] is None


def test_cells_must_equal_the_unit(tmp_path):
    req = SF.request(["fill"])
    u = next(u for u in req["units"] if u["candidates"])
    u["candidates"][0]["cells"].pop()
    code, doc, _ = run_worker(tmp_path, req)
    assert code == 2, doc
    assert doc["format"] == FM.ERROR and doc["unit"] == u["unit"]
    assert u["unit"] in doc["error"] and u["candidates"][0]["id"] in doc["error"] and "1 missing" in doc["error"]


def test_refused_request_names_the_problem(tmp_path):
    req = SF.request(["fill"])
    req["stages"] = ["reloop"]
    code, doc, _ = run_worker(tmp_path, req)
    assert code == 2 and doc["format"] == FM.ERROR and "stages" in doc["error"]


def test_progress_file_is_written_per_step(tmp_path):
    req = SF.request(["fill", "reloop", "thin"])
    code, doc, d = run_worker(tmp_path, req)
    assert code == 0
    pr = json.loads((d / "progress.json").read_text(encoding="utf-8"))
    assert pr["stage"] == "thin" and pr["done"] == pr["total"] and pr["total"] > 0
    assert set(pr) == {"stage", "done", "total", "message", "pid", "at"}
    assert not list(d.glob("*.tmp"))


def _walls_case():
    """One unit with candidates: split:x with exact walls = the room border minus its first side (left open) plus one
    free-standing side between two cells of room 0; every other unit empty, stage fill only."""
    req = SF.request(["fill"])
    G = FM.GRID
    pick = None
    for u in req["units"]:
        c = next((c for c in u["candidates"] if c["id"] == "split:x"), None)
        if c and len({x for x, _y, _r in c["cells"]}) >= 4:
            pick = (u, c)
            break
    u, c = pick
    room = {(x, y): r for x, y, r in c["cells"]}
    border = sorted([x, y, x, y + G] for (x, y), r in room.items() if r == 1 and room.get((x - G, y)) == 0)
    free = next([x + G, y, x + G, y + G] for (x, y), r in sorted(room.items())
                if r == 0 and room.get((x + G, y)) == 0)
    walls = border[1:] + [free]
    for v in req["units"]:
        v["candidates"] = []
    u["candidates"] = [dict(c, walls=walls)]
    return req, u, walls, border[0], free


def _sides(doc, kind="interior"):
    return {(tuple(w["a"]), tuple(w["b"])) for s in doc["storeys"] for w in s["walls"] if w["kind"] == kind}


def _key(w):
    a, b = sorted([(round(w[0], 3), round(w[1], 3)), (round(w[2], 3), round(w[3], 3))])
    return (a, b)


def test_candidate_walls_are_used_exactly(tmp_path):
    req, u, walls, opened, free = _walls_case()
    code, doc, _ = run_worker(tmp_path, req)
    assert code == 0, doc
    assert FM.result_problems(doc) == []
    got = {tuple(sorted(s)) for s in _sides(doc)}
    want = {_key(w) for w in walls}
    assert got == want
    assert _key(free) in got and _key(opened) not in got
    assert next(x for x in doc["units"] if x["unit"] == u["unit"])["chosen"] == "split:x"
    # without the key, the room border gives the walls (the free-standing side is not there, the opened one is)
    del u["candidates"][0]["walls"]
    code, doc2, _ = run_worker(tmp_path, req, "b")
    got2 = {tuple(sorted(s)) for s in _sides(doc2)}
    assert code == 0 and _key(opened) in got2 and _key(free) not in got2


@pytest.mark.parametrize("bad,needle", [("long", "not one grid side"), ("off", "off the"), ("out", "not strictly inside")])
def test_candidate_walls_refused_at_run_time(tmp_path, bad, needle):
    req, u, walls, _opened, _free = _walls_case()
    x1, y1, x2, y2 = walls[0]
    side = {"long": [x1, y1, x2, y2 + FM.GRID], "off": [x1 + 0.3, y1, x2 + 0.3, y2],
            "out": [x1, y1 - 100 * FM.GRID, x2, y2 - 100 * FM.GRID]}[bad]
    u["candidates"][0]["walls"].append(side)
    assert FM.request_problems(req), "the request check should already name it"
    import importlib.util
    spec = importlib.util.spec_from_file_location("stc_worker_t", SF.WORKER)
    W = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(W)
    with pytest.raises(W.Refused) as e:
        W.Building(req)
    assert needle in str(e.value) and u["unit"] in str(e.value) and e.value.unit == u["unit"]


def test_progress_words_are_plain(tmp_path, monkeypatch):
    """The message a non-engineer reads: plain words per stage, no ids, no hashes, no 'reloop' or 'surrogate'."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("stc_worker_w", SF.WORKER)
    W = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(W)
    seen = []

    class Rec(W.Progress):
        def set(self, *a, **k):
            super().set(*a, **k)
            seen.append((self.stage, self.done, self.total, self.message))

    req = SF.request(["fill", "reloop", "thin"])
    W.run_request(req, "standin", None, Rec(None))
    msgs = {st: [m for s2, _d, _t, m in seen if s2 == st] for st in ("load", "fill", "reloop", "thin")}
    assert set(msgs["load"]) == {"loading the structural model"}
    filled = sum(1 for u in req["units"] if u["candidates"])
    assert msgs["fill"][-1] == f"choosing interiors: {filled} of {filled} apartments"
    assert msgs["fill"][0] == f"choosing interiors: 0 of {filled} apartments"
    assert all(m.startswith("second pass: apartment ") and ", round " in m for m in msgs["reloop"])
    last = [x for x in seen if x[0] == "thin"][-1]
    assert last[3] == f"checking which walls can be left out: {last[1]} of {last[2]}" and last[1] == last[2]
    ids = {u["unit"] for u in req["units"]} | {c["id"] for u in req["units"] for c in u["candidates"]}
    for _s, _d, _t, m in seen:
        low = m.lower()
        assert "reloop" not in low and "surrogate" not in low and not any(i.lower() in low for i in ids), m
