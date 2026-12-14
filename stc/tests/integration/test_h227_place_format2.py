"""H227: `reuse.place_on` carries a format-2 plan's room lines (`open`) and free-standing walls (`walls`), mirrored with the
grid, in every plan it returns; the reuse search keeps them in its candidates; a staged interior placed on its own
arrangement complies as it did where it was drawn (H223's `own_check.py` on a small sample).

Fixtures (`h227_fixtures/`): two interiors of the refill stage (scratch/archive_refill/designed, accepted by H223's
compliance run, drawing format 2 with room lines), one on a rectangular outline (3r, 6.25 x 12.5 m), one on an L-shaped
outline (4r); their briefs and plans as `compliance.staged_interiors` reads them. The free-standing walls come from
the plan P1's reading (d) (`tests/unit/plan2_fixture.py`, L-shaped) and, under the mirrors of a rectangle, from walls added to
the rectangular interior for this test (an L-shaped outline maps onto itself only under `id`)."""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc import plan2 as P2
from stc.archive import doors as D
from stc.floorplan import brief as B
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import reuse as RU

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "unit"))
import plan2_fixture as FX  # noqa: E402

HERE = Path(__file__).parent
H227 = HERE / "h227_fixtures"
P1_SHAPE = "ca9de350f9c970d9113b3e143359e1a1e9e07ce6a76a529f91a2e6191d55f31a"
SET = "furnisher-8130eaf"            # the furniture set the stage was judged under (staged_judged)


def _fx(name: str) -> dict:
    return json.loads((H227 / f"{name}.json").read_text(encoding="utf-8"))


def _src(plan: dict) -> dict:
    """The drawn form place_on takes (as `tools/study/fit.py` `src_of` builds it from a staged plan)."""
    out = {"legend": plan.get("legend") or {}, "grid": plan["grid"], "doors": plan.get("doors") or []}
    for k in ("open", "walls"):
        if plan.get(k):
            out[k] = plan[k]
    return out


def _cells_of_side(at) -> tuple:
    """The two cells (x, y) on either side of the side whose middle is `at` (cells of 1 grid, origin bottom left)."""
    x, y = at
    if float(x).is_integer():                       # a vertical side at x, between the cells left and right of it
        j = int(y)
        return (int(x) - 1, j), (int(x), j)
    i = int(x)
    return (i, int(y) - 1), (i, int(y))


def _ch(grid: list, c) -> str | None:
    H = len(grid)
    x, y = c
    if 0 <= y < H and 0 <= x < len(grid[H - 1 - y]):
        ch = grid[H - 1 - y][x]
        return None if ch == "#" else ch
    return None


def _on_the_right_cells(plan: dict) -> None:
    """Every room line lies between cells of its two rooms, every free-standing wall between two cells of its room."""
    g = plan["grid"]
    for e in plan.get("open") or []:
        a, b = _cells_of_side(e["at"])
        assert sorted([_ch(g, a), _ch(g, b)]) == sorted(e["rooms"]), e
    for e in plan.get("walls") or []:
        a, b = _cells_of_side(e["at"])
        assert _ch(g, a) == _ch(g, b) == e["room"], e


def _as_set(lst) -> set:
    return {json.dumps({**e, "at": [float(v) for v in e["at"]]}, sort_keys=True) for e in lst or []}


def _with_walls(plan: dict) -> dict:
    """The plan with two free-standing wall sides added inside its largest room (sides between two of its cells that
    hold no room line), for the mirrors of a rectangle."""
    p = copy.deepcopy(plan)
    g = p["grid"]
    H = len(g)
    big = max(p["legend"], key=lambda ch: sum(row.count(ch) for row in g))
    used = {tuple(float(v) for v in e["at"]) for e in p.get("open") or []}
    walls = []
    for y in range(H):
        for x in range(len(g[0]) - 1):
            at = (float(x + 1), y + 0.5)
            if _ch(g, (x, y)) == big and _ch(g, (x + 1, y)) == big and at not in used:
                walls.append({"room": big, "at": [x + 1, y + 0.5]})
        if len(walls) >= 2:
            break
    assert len(walls) >= 2
    p["walls"] = walls[:2]
    return p


def test_a_format2_interior_keeps_its_lines_and_walls_under_every_mirror_of_its_outline():
    """Rectangle (with walls added): id, mx, my, mxy; L-shape (its own room lines) and P1's reading (d) (lines and
    walls): id. The grid is the vendored transform's; every list keeps its length, lies on the right cells, and mirrored
    back gives the source's lists."""
    rect = _fx("rect_3r")
    cases = [("rect", rect["brief"], _with_walls(rect["plan"])), ("L", _fx("l_4r")["brief"], _fx("l_4r")["plan"])]
    rd = FX.p1_readings(FX.p1())
    cases.append(("P1 d", B.from_archive(P1_SHAPE, config.resolve_home().path, record="P1"), rd["d"]))
    seen_syms = {}
    for name, brief, plan in cases:
        t = RU.target_of(brief)
        src = _src(plan)
        assert P2.is_format2(src) and (name != "rect" or src.get("walls")), name
        seen_syms[name] = list(t["syms"])
        for q in t["syms"]:
            pl = RU.place_on(t, src, q, None)["plan"]
            assert pl["grid"] == D.transform(src, q, t["W"], t["H"])["grid"], (name, q)
            for k in ("open", "walls"):
                assert len(pl.get(k) or []) == len(src.get(k) or []), (name, q, k)
            _on_the_right_cells(pl)
            back = P2.mirror(dict(pl, doors=[]), q, t["W"], t["H"])
            for k in ("open", "walls"):
                assert _as_set(back.get(k)) == _as_set(src.get(k)), (name, q, k)
            if q != "id":          # the lists did move
                assert _as_set(pl.get("open")) != _as_set(src.get("open")) or _as_set(pl.get("walls")) != _as_set(src.get("walls")), (name, q)
    assert sorted(seen_syms["rect"]) == ["id", "mx", "mxy", "my"] and seen_syms["L"] == ["id"] and seen_syms["P1 d"] == ["id"]


def test_a_format1_plan_is_placed_without_lists():
    rect = _fx("rect_3r")
    t = RU.target_of(rect["brief"])
    src = {k: rect["plan"][k] for k in ("legend", "grid", "doors")}
    for q in t["syms"]:
        pl = RU.place_on(t, src, q, None)["plan"]
        assert list(pl) == ["legend", "grid", "doors"], q
    assert RU.placed_lists(src, "mx", t["W"], t["H"]) == {}


@pytest.mark.parametrize("name", ["rect_3r", "l_4r"])
def test_a_staged_interior_on_its_own_arrangement_complies_as_where_it_was_drawn(name):
    """H223's own_check.py on two interiors: placed under `id` on its own brief (the arrangement it was drawn on) it
    complies, as its stage records; with the lists dropped (the fault before H227) it does not."""
    f = _fx(name)
    assert f["staged_judged"]["outcome"] == "complies" and f["staged_judged"]["furniture_set"] == SET
    files = DF.load(DF.master_dir())
    J = CO.Judge(files)
    t = RU.target_of(f["brief"])
    pl = RU.place_on(t, _src(f["plan"]), "id", None)["plan"]
    assert pl.get("open") == f["plan"]["open"]
    v = J.judge(CO.facts_of(f["brief"], pl, files, furniture_set=SET))
    assert v["outcome"] == "complies", (v["outcome"], v.get("rules_failed"), [x["id"] for x in v.get("failed") or []])
    lost = {k: pl[k] for k in ("legend", "grid", "doors")}
    v0 = J.judge(CO.facts_of(f["brief"], lost, files, furniture_set=SET))
    assert v0["outcome"] != "complies"


def test_the_reuse_search_returns_a_format2_design_with_its_lines(tmp_path):
    """A project design of format 2 on its own brief, the search over the project only (mirrors allowed): the candidate
    (placed under `id`, its own entrance and fit `shape` rank first) carries the design's room lines on the right cells,
    in its plan and in the layout file written. Lines under the other mirrors: the first test."""
    rect = _fx("rect_3r")
    brief, plan = rect["brief"], rect["plan"]
    t = RU.target_of(brief)
    pd = [{"id": "D1", "plan": plan, "brief": brief, "outline_key": t["key"], "type": rect["apt_type"]}]
    res = RU.search(brief, conditions={"sources": ["project"], "brief": "ignore", "mirror": True, "n": 6},
                    project_designs=pd, home=config.resolve_home().path, out_dir=tmp_path, pictures=False)
    assert res["counts"]["placed_plans"] == 4 and res["candidates"], res["text"]
    c = res["candidates"][0]
    assert c["source"]["sym"] == "id" and c["source"]["entrance"] == "the design's own entrance"
    assert c["plan"]["open"] == plan["open"] and "walls" not in c["plan"]
    _on_the_right_cells(c["plan"])
    written = json.loads((tmp_path / f"{c['rank']}.layout.json").read_text(encoding="utf-8"))
    assert written["open"] == plan["open"]


def test_two_placements_with_equal_grid_and_doors_but_other_walls_are_two_plans():
    """The search's "byte-equal plans once per design" key: grid and doors as archive_lib serialises them, and for a
    format-2 plan its lines and walls in the same letters."""
    from stc.core import drawing_keys as A        # the archive's archive_lib, as the search passes it (stc.core since R3)
    a = {"legend": {"a": "Living room"}, "grid": ["aaa", "aaa"], "doors": [], "walls": [{"room": "a", "at": [1, 0.5]}]}
    b = dict(a, walls=[{"room": "a", "at": [2, 0.5]}])
    c = dict(a, legend={"x": "Living room"}, grid=["xxx", "xxx"], walls=[{"room": "x", "at": [1, 0.5]}])
    assert A.ser(A.relabel(dict(a), True)) == A.ser(A.relabel(dict(b), True))
    assert RU._lists_key(a, A) != RU._lists_key(b, A)
    assert RU._lists_key(a, A) == RU._lists_key(c, A)          # the same plan in other letters stays one
