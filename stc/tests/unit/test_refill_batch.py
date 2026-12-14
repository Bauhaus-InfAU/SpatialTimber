"""H201: the batch of new interiors: the work list, the chosen variant of a pair, the resume logic and the measure of a
different design (`stc.archive.refill`), on synthetic data. No model call."""
from __future__ import annotations

from pathlib import Path  # rebuild R1

from stc import config  # rebuild R1

import json

from stc.archive import refill as RF


def pair(rank, typ, occ, now, key="0.0,0.0;1.0,0.0;1.0,1.0;0.0,1.0", in_80=True):
    return {"pair": f"{key}#{rank}|{typ}", "rank": rank, "outline_key": f"{key}#{rank}", "type": typ, "occurrences": occ,
            "complying_now": now, "complying_ids": [], "in_80": in_80}


def test_the_work_list_reads_to_design_most_frequent_first_with_filter_and_limit(tmp_path):
    ps = [pair(3, "2r", 500, 0), pair(1, "1r", 900, 0), pair(2, "1r", 700, 2), pair(4, "3r", 400, 1), pair(5, "1r", 10, 0, in_80=False)]
    f = tmp_path / "to_design.json"
    f.write_text(json.dumps({"pairs": ps}), encoding="utf-8")
    loaded = RF.load_pairs(f)
    assert [p["rank"] for p in loaded] == [1, 2, 3, 4, 5]
    wl = RF.work_list(loaded, {}, target=2)
    assert [(w["pair"]["rank"], w["have"], w["need"]) for w in wl] == [(1, 0, 2), (3, 0, 2), (4, 1, 1)]
    assert [w["pair"]["rank"] for w in RF.work_list(loaded, {}, target=2, types=["1r"])] == [1]
    assert [w["pair"]["rank"] for w in RF.work_list(loaded, {}, target=2, limit=2)] == [1, 3]
    # staged designs count: pair 1 has 2 staged, pair 4 one
    d = {loaded[0]["pair"]: ["h1", "h2"], loaded[3]["pair"]: ["h3"]}
    assert [w["pair"]["rank"] for w in RF.work_list(loaded, d, target=2)] == [3]
    assert [(w["pair"]["rank"], w["need"]) for w in RF.work_list(loaded, d, target=3)] == [(1, 1), (2, 1), (3, 3), (4, 1)]


def test_the_variant_of_a_pair_is_its_most_frequent_shape():
    sh = [{"shape_id": "b" * 64, "outline_key": "k", "type": "1r", "n_apartments": 30},
          {"shape_id": "a" * 64, "outline_key": "k", "type": "1r", "n_apartments": 30},
          {"shape_id": "c" * 64, "outline_key": "k", "type": "1r", "n_apartments": 40},
          {"shape_id": "d" * 64, "outline_key": "k", "type": "2r", "n_apartments": 99}]
    by = RF.variants_by_pair(sh)
    v = RF.chosen_variant({"pair": "k|1r", "outline_key": "k", "type": "1r"}, by)
    assert v["shape_id"] == "c" * 64 and v["n_variants"] == 3 and v["share"] == 0.4
    by2 = RF.variants_by_pair(sh[:2])
    assert RF.chosen_variant({"pair": "k|1r", "outline_key": "k", "type": "1r"}, by2)["shape_id"] == "a" * 64


def _attempt(pd, name, outcome, variant="V1"):
    d = pd / name
    d.mkdir(parents=True)
    (d / "refill.json").write_text(json.dumps({"outcome": outcome, "variant": variant}), encoding="utf-8")


def test_resume_new_pair_first_attempt(tmp_path):
    assert RF.next_run(tmp_path / "p", 2) == {"do": "run", "k": 1, "a": 1, "run": "i1a1"}


def test_resume_retry_then_second_interior_then_covered(tmp_path):
    pd = tmp_path / "p"
    _attempt(pd, "i1a1", "not_complying")
    assert RF.next_run(pd, 2) == {"do": "run", "k": 1, "a": 2, "run": "i1a2"}
    _attempt(pd, "i1a2", "staged")
    assert RF.next_run(pd, 2) == {"do": "run", "k": 2, "a": 1, "run": "i2a1"}
    _attempt(pd, "i2a1", "staged")
    assert RF.next_run(pd, 2) == {"do": "covered"}
    assert RF.next_run(pd, 1) == {"do": "covered"}


def test_resume_two_misses_leave_the_pair_open(tmp_path):
    pd = tmp_path / "p"
    _attempt(pd, "i1a1", "staged")
    _attempt(pd, "i2a1", "not_distinct")
    _attempt(pd, "i2a2", "not_complying")
    nx = RF.next_run(pd, 2)
    assert nx["do"] == "open" and nx["k"] == 2 and "i2a1: not_distinct" in nx["why"]
    assert RF.next_run(pd, 2, retries=2)["run"] == "i2a3"


def test_resume_an_interrupted_run_is_run_again_and_a_usage_stop_is_no_attempt(tmp_path):
    pd = tmp_path / "p"
    (pd / "i1a1").mkdir(parents=True)                       # interrupted: no refill.json; the batch moves it aside
    assert RF.next_run(pd, 2)["run"] == "i1a1"
    (pd / "i1a1").rename(pd / "i1a1_aborted1")
    _attempt(pd, "i1a1", "usage_stop")
    nx = RF.next_run(pd, 2)
    assert nx == {"do": "run", "k": 1, "a": 2, "run": "i1a2"}
    assert RF.attempts_of(pd) == {}


def _brief(rows):
    return {"outline": {"rows": rows}}


def test_different_is_the_cell_agreement_below_085_and_never_the_same_drawing():
    b = _brief(["...."] * 4)
    a = {"grid": ["aabb"] * 4, "legend": {"a": "Living room", "b": "Bedroom"}, "doors": []}
    mirrored = {"grid": ["bbaa"] * 4, "legend": {"a": "Living room", "b": "Bedroom"}, "doors": []}
    other = {"grid": ["aaaa", "aaaa", "bbbb", "bbbb"], "legend": {"a": "Living room", "b": "Bedroom"}, "doors": []}
    assert RF.agreement(b, a, mirrored) == 1.0                # a mirror of the outline is the same design
    assert RF.agreement(b, a, other) == 0.5
    r = RF.differs(b, a, "h1", [("h2", other)])
    assert r["distinct"] is True and r["max_agreement"] == 0.5
    assert RF.differs(b, a, "h1", [("h2", mirrored)])["distinct"] is False
    assert RF.differs(b, a, "h1", [("h1", other)])["distinct"] is False
    assert RF.differs(b, a, "h1", [])["distinct"] is True


def test_effort_retry_is_used_from_the_second_attempt_on():     # H202: low first, medium after a miss
    import argparse
    import sys
    from pathlib import Path
    sys.path.insert(0, str(config.library_root() / "tools" / "refill"))
    sys.path.insert(0, str(config.library_root() / "tools" / "rounds"))
    import batch as BT
    b = BT.Batch.__new__(BT.Batch)
    b.a = argparse.Namespace(effort="low", effort_retry="medium", model="opus", prompt="fast")
    assert [b.effort_of(1), b.effort_of(2)] == ["low", "medium"]
    b.a.effort_retry = None
    assert [b.effort_of(1), b.effort_of(2)] == ["low", "low"]
    cmd = b.command(Path("brief.json"), Path("out"), [], b.effort_of(2))
    assert cmd[cmd.index("--effort") + 1] == "low"
    assert "--effort" not in b.command(Path("brief.json"), Path("out"), [], None)
