"""`stc floorplan similar` (T018, H041): the archive similarity search (decision AP15).

Read-only on the archive; the index lives in the rebuildable cache (`<STC_HOME>/cache/similar/`, AR25) and is built by the
first test that needs it when the archive changed (about a minute). Two shapes of the clean archive with three
complying interiors of their own each (named in `OWN`) and an outline without a mirror symmetry: the 2r shape
a536672a2f14 and the 3r shape f150a1592429, named by their type and shape id.

1. A shape finds its own archive interiors first, at the top score, and every candidate that "fits as it is" passes the
   plan checker as written.
2. The outline with one wall moved out by one grid step still finds them: every own interior among the candidates, the
   three named interiors among the default 5 (another archive outline may fit the moved outline better).
3. The mirrored outline finds them in the mirrored orientation, cell for cell.
4. A polygon outline off the grid gets candidates with their overlap, what sticks out and the gaps; turned by 30 degrees
   it gets the same candidates and scores.
5. One query over the whole archive, timed (reported; aim a few seconds).
6. The command line and the run-folder tool `tools/similar.py`.

Since H127 (AP49) the tools judge inside the walls (`base-2026-10-22`), and since H132 (AP50) with the minimums less the
wall allowance; "passes the plan checker as written" (1) is judged by the rule set of H117 (`base-2026-10-21`, the wall
centre lines), because inside the walls not every interior is valid; the run-folder tool's candidate (6), an own interior
of the 2r shape, is checked by the tools' rule set: valid.
"""
from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

import pytest

from stc.floorplan import brief as B
from stc.floorplan import similar as S
from stc.floorplan import tools as TL

FAKES = Path(__file__).with_name("floorplan_fakes")
RECORDS = {"2r a536672a2f14": "a536672a2f14", "3r f150a1592429": "f150a1592429"}
# the three complying interiors (designs) of each shape's own, in the clean archive of 2026-11-26 (H262)
OWN = {"2r a536672a2f14": {"36f010b208a03ff3e711e454ef482684a651fa7caa120b1cd546bb7122cce7d7",
                             "c41ad20b03b26e24b747c965b2eb2dd4e00e3cb714eb5184fa77acc4862a0683",
                             "c49ff6f770bc450f2b141b85216043799e9c2e5b1e8568d09dbe4faaf8cfdb0a"},
       "3r f150a1592429": {"ca80ff54c9ae5565b3f89541593d58817bcd440541b85606f6634c59fa197c83",
                             "d70da26baf83ffcfe8544ae6ac0bc4987dec982dd143861e394667bbb529b8c3",
                             "e7613fa59908862e9f3f69f7f77da03cf12b5e23a77ce951057e50811d9fc619"}}


@pytest.fixture(scope="module")
def index():
    return S.load_index(log=lambda s: print(s, flush=True))


def own(index, brief, name) -> tuple[set, set]:
    """(the shape's three named interiors of `OWN` that the index holds on it, every passing design placed on the shape)."""
    sid = brief["extra"]["source"]["value"]["shape_id"]
    slots = {r["design"] for r in index["placements"] if r["shape"] == sid and r["design"] in OWN[name]}
    onshape = {r["design"] for r in index["placements"] if r["shape"] == sid and r["parse_ok"] and not r["fp"]
               and (r["base"] or any(r["release"].values()))}
    return slots, onshape


def plain(b: dict) -> dict:
    """The brief without its archive source (a changed outline is no archive shape any more)."""
    out = {k: v for k, v in b.items() if k != "extra"}
    out["id"] = b["id"] + "-changed"
    return out


def mirror(b: dict) -> dict:
    """The brief mirrored left to right (x -> W - x)."""
    rows = [r[::-1] for r in b["outline"]["rows"]]
    W = len(rows[0])

    def st(e):
        e = dict(e)
        if e["side"] in ("E", "W"):
            e["side"], e["line"] = {"E": "W", "W": "E"}[e["side"]], W - e["line"]
        else:
            e["from"], e["to"] = W - e["to"], W - e["from"]
        return e
    m = plain(b)
    m.update(outline={"rows": rows}, edges=[st(e) for e in b["edges"]], entrance_wall=[st(e) for e in b["entrance_wall"]],
             default_entrance=[[W - x, y] for x, y in b["default_entrance"]])
    return m


def shift_east(b: dict) -> dict:
    """The brief with its east wall moved out by one grid step (every cell of the last column gets a neighbour to the
    right); the moved wall keeps its kinds, the entrance wall and the default door move with it."""
    from stc.designer.board import wall_runs
    W, H, cells = B.cells_of(b)
    new = cells | {(W, j) for (i, j) in cells if i == W - 1}
    kinds = {}
    for e in b["edges"]:
        for sd in B.stretch_sides(e):
            kinds[sd] = e["kind"]

    def moved(sd):
        i, j, s = sd
        if i == W - 1 and s == "E":
            return [(W, j, "E")]
        if i == W - 1 and s in ("N", "S"):
            return [(i, j, s), (W, j, s)]
        return [sd]
    nk = {}
    for sd, k in kinds.items():
        for x in moved(sd):
            nk[x] = k
    bs = set(B.boundary_sides(new))
    by = defaultdict(list)
    for sd in bs:
        if sd in nk:
            by[nk[sd]].append(sd)
    run = lambda sides: [{"side": r["side"], "line": r["line"], "from": r["a"], "to": r["b"]} for r in wall_runs(sides)]
    dw = sorted({x for e in b["entrance_wall"] for sd in B.stretch_sides(e) for x in moved(sd)} & bs)
    m = plain(b)
    m.update(outline={"rows": ["".join("." if (i, j) in new else "#" for i in range(W + 1)) for j in range(H - 1, -1, -1)]},
             edges=[dict(kind=k, **x) for k in sorted(by) for x in run(by[k])], entrance_wall=run(dw),
             default_entrance=[[x + 1 if x == W else x, y] for x, y in b["default_entrance"]])
    return m


def polygon(b: dict, turn_deg: float = 0.0) -> dict:
    """The brief as a polygon off the grid: x stretched by 4 %, y shrunk by 3 %, moved by (0.13, 0.07) m, then turned."""
    from shapely import affinity
    from shapely.geometry import box
    from shapely.ops import unary_union
    W, H, cells = B.cells_of(b)
    G = B.G
    c, s = math.cos(math.radians(turn_deg)), math.sin(math.radians(turn_deg))

    def f(x, y):
        x, y = 0.13 + 1.04 * x, 0.07 + 0.97 * y
        return [round(x * c - y * s, 6), round(x * s + y * c, 6)]
    poly = unary_union([box(i * G, j * G, (i + 1) * G, (j + 1) * G) for (i, j) in cells])
    pts = [f(x, y) for (x, y) in list(poly.exterior.coords)[:-1]]

    def seg(e):
        (ax, ay), (bx, by) = S._seg_pts(e, G)
        return {"from_m": f(ax, ay), "to_m": f(bx, by)}
    m = plain(b)
    m.update(grid_m=None, outline={"polygon_m": pts}, edges=[dict(kind=e["kind"], **seg(e)) for e in b["edges"]],
             entrance_wall=[seg(e) for e in b["entrance_wall"]])
    m.pop("default_entrance", None)
    return m


@pytest.mark.parametrize("name", sorted(RECORDS))
def test_a_shape_finds_its_own_interiors_first(index, name):
    b = B.from_archive(RECORDS[name])
    slots, onshape = own(index, b, name)
    assert len(slots) == 3 and slots <= onshape
    res = S.search(b, n=len(onshape) + 2, index=index)
    cs = res["candidates"]
    print(name, [(c["rank"], c["score"], c["label"], c["provenance"]["design"] in onshape) for c in cs])
    top = cs[0]["score"]
    assert top == 100.0
    first = cs[:len(onshape)]
    assert {c["provenance"]["design"] for c in first} == onshape, "the shape's own interiors are not first"
    assert all(c["score"] == top and c["fit"]["exact"] and c["transform"]["id"] == "id" for c in first)
    assert cs[len(onshape)]["provenance"]["design"] not in onshape
    # a candidate that fits as it is passes the checker as written (pick and place)
    fits = [c for c in first if c["adapt"].startswith("Fits as it is")]
    assert fits, "no own interior fits as it is"
    for c in fits:
        chk = TL.check_plan(b, c["plan"], None, run=TL.run_measure(b, c["plan"], ruleset="base-2026-10-21"))
        assert chk["valid"] and chk["target"], (c["label"], [k for k, v in chk["rules"].items() if v == "fail"])


@pytest.mark.parametrize("name", sorted(RECORDS))
def test_moved_wall_still_finds_them(index, name):
    b = B.from_archive(RECORDS[name])
    slots, onshape = own(index, b, name)
    m = shift_east(b)
    assert B.problems(m) == [] and len(B.cells_of(m)[2]) > len(B.cells_of(b)[2])
    res = S.search(m, n=len(onshape) + 2, index=index)
    cs = res["candidates"]
    print(name, [(c["rank"], c["score"], c["label"], c["provenance"]["design"] in onshape, c["transform"]["id"]) for c in cs])
    found = [c for c in cs if c["provenance"]["design"] in onshape]
    assert {c["provenance"]["design"] for c in found} == onshape, "an own interior is not found"
    assert {c["provenance"]["design"] for c in cs[:5] if c["provenance"]["design"] in slots} == slots,         "a named own interior of the shape is not among the default 5 candidates"
    for c in found:
        assert c["fit"]["sticks_out_m2"] == 0 and c["fit"]["gaps_m2"] > 0 and c["score"] >= 90
        assert c["parts"]["overlap"]["value"] < 1


@pytest.mark.parametrize("name", sorted(RECORDS))
def test_mirrored_outline_finds_them_mirrored(index, name):
    b = B.from_archive(RECORDS[name])
    slots, onshape = own(index, b, name)
    plain_res = S.search(b, n=len(onshape), index=index)
    grids = {c["provenance"]["design"]: c["plan"]["grid"] for c in plain_res["candidates"]}
    res = S.search(mirror(b), n=len(onshape), index=index)
    cs = res["candidates"]
    print(name, [(c["rank"], c["score"], c["label"], c["transform"]["id"]) for c in cs])
    assert {c["provenance"]["design"] for c in cs} == onshape
    for c in cs:
        assert c["score"] == 100.0 and c["fit"]["exact"] and c["transform"]["id"] == "mx"
        assert c["plan"]["grid"] == [row[::-1] for row in grids[c["provenance"]["design"]]]


def test_polygon_off_the_grid(index):
    b = B.from_archive(RECORDS["2r a536672a2f14"])
    slots, onshape = own(index, b, "2r a536672a2f14")
    res = S.search(polygon(b), n=5, index=index)
    cs = res["candidates"]
    print([(c["rank"], c["score"], c["label"], c["parts"]["overlap"]["value"], c["fit"]["sticks_out_m2"], c["fit"]["gaps_m2"]) for c in cs])
    assert res["mode"] == "polygon" and len(cs) == 5
    assert cs[0]["provenance"]["design"] in onshape
    for c in cs:
        assert 0 < c["parts"]["overlap"]["value"] < 1
        assert c["fit"]["sticks_out_m2"] + c["fit"]["gaps_m2"] > 0.5
        assert all(p["area_m2"] > 0 and p["where"] for p in c["fit"]["sticks_out"] + c["fit"]["gaps"])
        assert c["plan_form"] == "polygons_m" and c["plan"]["form"] == "polygons_m"
        assert c["plan"]["rooms"] and all(len(r["polygon_m"]) >= 4 for r in c["plan"]["rooms"])
        assert c["adapt"].startswith("Adapt:")
    turned = S.search(polygon(b, 30.0), n=5, index=index)
    assert any("turned 30.00 degrees" in n for n in turned["notes"])
    assert [c["provenance"]["design"] for c in turned["candidates"]] == [c["provenance"]["design"] for c in cs]
    for a, t in zip(cs, turned["candidates"]):
        assert abs(a["score"] - t["score"]) < 0.5, (a["score"], t["score"])


def test_query_time_on_the_whole_archive(index):
    b = B.from_archive(RECORDS["3r f150a1592429"])
    t = time.time()
    res = S.search(b, n=5)                    # the index read from the cache, as a fresh query does
    dt = time.time() - t
    print(f"one query over the whole archive: {dt:.2f} s ({res['pool']['placements']} placements, {res['pool']['designs']} designs, "
          f"{res['pool']['shapes']} shapes; index {res['time_s']['index']} s, ranking {res['time_s']['rank']} s)")
    assert res["candidates"] and dt < 10.0


def cli(*args, cwd=None, timeout=600):
    return subprocess.run([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", *map(str, args)],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=cwd, timeout=timeout,
                          env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8"))


def test_cli_and_the_run_folder_tool(index, tmp_path):
    b = B.from_archive(RECORDS["2r a536672a2f14"])
    bf = tmp_path / "2r.brief.json"
    bf.write_text(json.dumps(b), encoding="utf-8")
    r = cli("floorplan", "similar", "--brief", bf, "--n", "2", "--out", tmp_path / "out", "--json")
    assert r.returncode == 0, r.stderr + r.stdout
    doc = json.loads(r.stdout)
    assert [c["rank"] for c in doc["candidates"]] == [1, 2]
    for k in (1, 2):
        assert (tmp_path / "out" / f"{k}.layout.json").is_file() and (tmp_path / "out" / f"{k}.png").is_file()
    assert json.loads((tmp_path / "out" / "similar.json").read_text(encoding="utf-8"))["brief_id"] == b["id"]
    pf = tmp_path / "pb.json"
    pf.write_text(json.dumps(polygon(b)), encoding="utf-8")
    r = cli("floorplan", "similar", "--brief", pf, "--n", "1", "--out", tmp_path / "pout")
    assert r.returncode == 0 and "compared as a polygon" in r.stdout, r.stderr + r.stdout
    # the run-folder tool, in a prepared designer folder (fake agents, nothing is started)
    ag = {"format": "floorplan-agents@1", "agents": {"ok": {
        "kind": "command", "label": "fake (ok)", "executable": "", "models": [], "default_model": None, "needs_confirmation": False,
        "argv": ["{python}", str(FAKES / "fake_agent.py"), "{role}", "ok"], "stdin": "closed", "output": "plain"}}}
    af = tmp_path / "agents.json"
    af.write_text(json.dumps(ag), encoding="utf-8")
    out = tmp_path / "run"
    r = cli("floorplan", "design", bf, "--out", out, "--agent", "ok", "--agents", af, "--prepare-only")
    assert r.returncode == 0, r.stderr + r.stdout
    d = out / "designer"
    assert (d / "tools" / "similar.py").is_file() and "tools/similar.py" in (d / "tools" / "README.md").read_text(encoding="utf-8")
    r = subprocess.run([sys.executable, "tools/similar.py", "--n", "1"], cwd=d, capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, r.stderr + r.stdout
    assert "1. score 100.0" in r.stdout and (d / "work" / "similar" / "1.layout.json").is_file()
    chk = subprocess.run([sys.executable, "tools/check.py", "work/similar/1.layout.json"], cwd=d, capture_output=True, text=True,
                         encoding="utf-8")
    # judged by the tools' rule set, inside the walls with the minimums less the wall allowance (AP49, AP50): valid
    assert chk.returncode == 0 and "VALID DESIGN: YES" in chk.stdout, chk.stdout[-2000:]
