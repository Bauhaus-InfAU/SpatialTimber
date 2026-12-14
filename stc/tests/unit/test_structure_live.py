"""The run shown while it runs (H280; `worker.py` `Live`, `client.live`): the stand-in worker writes `live.jsonl` beside its
progress file, one line a step in the form of the module's block (grid, start, place, thin), and the result is byte for
byte the same with and without the lines (`STC_STRUCTURE_LIVE=0`); the reader skips a half-written last line and reads
from a `seq` on; the page's decoding of a load is the inverse of the worker's encoding."""
from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from stc.structure import client as C

sys.path.insert(0, str(Path(__file__).parent))
import structure_fixture as SF  # noqa: E402


def run_worker(tmp: Path, req: dict, name: str, live: bool = True) -> Path:
    d = tmp / name
    d.mkdir()
    (d / "request.json").write_text(json.dumps(req), encoding="utf-8")
    env = dict(os.environ, STC_STRUCTURE_LIVE="1" if live else "0")
    p = subprocess.run([sys.executable, str(SF.WORKER), "--request", str(d / "request.json"), "--result",
                        str(d / "result.json"), "--progress", str(d / "progress.json"), "--engine", "standin"],
                       capture_output=True, text=True, timeout=300, env=env)
    assert p.returncode == 0, p.stderr
    return d


@pytest.mark.parametrize("stages", [["fill", "reloop", "thin"], ["fill"], ["thin"]])
def test_the_result_is_the_same_with_and_without_the_live_lines(tmp_path, stages):
    req = SF.request(stages)
    on = run_worker(tmp_path, req, "on", live=True)
    off = run_worker(tmp_path, req, "off", live=False)
    assert (on / "live.jsonl").is_file() and not (off / "live.jsonl").exists()
    assert (on / "result.json").read_bytes() == (off / "result.json").read_bytes()


def test_the_lines_of_a_fill_and_a_thinning(tmp_path):
    req = SF.request(["fill", "reloop", "thin"])
    d = run_worker(tmp_path, req, "r")
    res = json.loads((d / "result.json").read_text(encoding="utf-8"))
    lines = C.live(d)
    assert [x["seq"] for x in lines] == list(range(len(lines)))
    grid = lines[0]
    assert grid["kind"] == "grid"
    # the slab cells in the order of the result's slab, per storey
    for st, g in zip(res["storeys"], grid["storeys"]):
        assert [[c["x"], c["y"], c["excluded"]] for c in st["slab"]] == g["cells"]
    assert {(u["storey"], u["unit"]) for u in grid["units"]} == {(u["storey"], u["unit"]) for u in req["units"]}
    kinds = [x["kind"] for x in lines]
    assert kinds[1] == "start" and lines[1]["stage"] == "fill"
    places = [x for x in lines if x["kind"] == "place"]
    chosen = {u["apartment"]: u["chosen"] for u in res["units"] if u["chosen"] and not any(r["unit"] == u["unit"] and r["fixed"] for r in req["units"])}
    assert {p["apartment"]: p["interior"] for p in places} == chosen
    assert [p["n"] for p in places] == list(range(1, len(places) + 1)) and all(p["of"] == len(places) for p in places)
    starts = [x for x in lines if x["kind"] == "start"]
    assert [s["stage"] for s in starts] == ["fill", "thin"]
    thins = [x for x in lines if x["kind"] == "thin"]
    assert thins, "the thinning reports its batches"
    removed = sorted(tuple(r) for t in thins for r in t["removed"])
    light = sorted((st["storey"], *w["a"], *w["b"]) for st in res["storeys"] for w in st["walls"] if not w["load_bearing"])
    assert removed == light, "the walls taken out, batch by batch, are the result's walls that do not carry"
    n_cells = [len(g["cells"]) for g in grid["storeys"]]
    for x in lines[1:-1]:
        assert len(x["load"]) == len(n_cells)
        assert [len(base64.b64decode(b)) for b in x["load"]] == n_cells
    assert thins[-1]["out"] == len(light) and thins[-1]["checked"] == thins[-1]["total"]
    assert lines[-1]["kind"] == "end" and lines[-1]["spent_s"] >= 0


def test_the_reader_skips_a_half_written_line_and_reads_from_a_seq(tmp_path):
    f = tmp_path / "live.jsonl"
    f.write_bytes(b'{"seq":0,"kind":"grid"}\n{"seq":1,"kind":"start"}\nnot json\n{"seq":2,"kin')
    assert [x["seq"] for x in C.live(tmp_path)] == [0, 1]
    assert [x["seq"] for x in C.live(tmp_path, since=0)] == [1]
    assert C.live(tmp_path / "missing") == []


def test_start_clears_the_lines_of_an_earlier_run(tmp_path, monkeypatch):
    monkeypatch.setenv(C.ENV_ENGINE, "standin")
    d = tmp_path / "R1"
    d.mkdir()
    (d / "live.jsonl").write_text('{"seq":0,"kind":"old"}\n', encoding="utf-8")
    C.start(SF.request(["fill"]), d)
    import time
    for _ in range(600):
        if C.state(d)["state"] in ("done", "failed"):
            break
        time.sleep(0.1)
    assert C.state(d)["state"] == "done"
    assert all(x["kind"] != "old" for x in C.live(d))
