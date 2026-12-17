"""Apartments taken out and locked, one lock rule in every step (T028, H342; IN20, IN104 to IN107; `locks`).

The project is the fill fixture's (option 0 of the T2-core test building's export, read only, in a temporary folder; placements
for F1-01, F1-02, F2-01; the stand-in structure engine). Each test starts from a real fill run.

1. `test_take_out_is_a_variant_and_going_back_undoes_it`: Delete takes the interiors out as a node of its own ("Taken
   out: F1-01, F1-02"), the apartments are listed empty with `taken_out`, the design state lists them; an apartment
   without an interior cannot be taken out; going back to the node before (the page's Ctrl+Z) brings the interiors
   back, going to the node again takes them out again.
2. `test_hand_locks_live_on_the_nodes`: IN20's automatic lock and the hand lock (locked, unlocked, back to automatic);
   the locks are written onto the node in use (a lock alone makes no node), a new node keeps them, going back restores
   them; a new design in use drops the hand lock.
3. `test_both_scopes_keep_the_locked`: "only the missing" places the taken-out and empty unlocked apartments; "the
   missing and every unlocked one" also re-places the unlocked ones; a locked apartment enters fixed, a locked empty one
   stays empty; a fill clears "taken out" and names the locked it kept.
4. `test_floor_keeps_only_floor_plans_with_the_locked_outlines`: the option briefs of Floor give the same outline keys
   as the chosen subdivision, so the option it came from keeps a locked apartment; an outline no option has is missing;
   such an option ranks after every option that keeps them; the locked apartments come along into a new floor plan that
   keeps them.
5. `test_walls_leave_the_locked_walls`: a structure run sends the locked apartments in `keep_walls`; locked before
   any run, the thinning takes out none of their interior walls (it does take out walls of the same apartment when it
   is not locked); locked after a run, the next runs keep exactly that run's state of its walls (H350: `keep_walls_off`,
   the non-load-bearing ones stay out of the model, the load-bearing ones stay load-bearing).
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import designs as DS
from stc_studio import fill as F
from stc_studio import locks as LK
from stc_studio import project as PJ
from stc_studio import ranking as RK
from stc_studio import variants as VA

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
from fill_fixture import COMPLY, call, ok, request_of, wait_fill, wait_structure   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    e = FX.setup(tmp_path, monkeypatch)
    p = e["p"]
    assert ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty"}) == {"run": "F1"}
    assert wait_fill(p)["state"] == "done"
    assert set(F.designs_in_use(p, "S1")) == set(COMPLY)
    yield e


def _node(p, nid):
    return next(n for n in VA.tree(p)["nodes"] if n["id"] == nid)


def _body(p, **kw):
    return dict({"folder": str(p), "subdivision": "S1"}, **kw)


# ------------------------------------------------------------------------------------------------------- 1 ---

def test_take_out_is_a_variant_and_going_back_undoes_it(env):
    p = env["p"]
    fill_node = VA.current_node(p, "S1")
    use = F.designs_in_use(p, "S1")
    r = ok("apartments_take_out", _body(p, apartments=["F1-01", "F1-02", "F1-04"]))
    assert r["taken"] == ["F1-01", "F1-02"] and r["skipped"] == ["F1-04"] and r["before"] == fill_node
    assert r["node"] != fill_node and VA.current_node(p, "S1") == r["node"]
    n = _node(p, r["node"])
    assert n["name"] == "Taken out: F1-01, F1-02" and n["parent"] == fill_node and n["in_use"]
    assert n["taken_out"] == ["F1-01", "F1-02"] and set(n["designs"]) == {"F2-01"}
    assert r["state"]["taken_out"] == ["F1-01", "F1-02"]
    assert ok("apartments_state", _body(p))["taken_out"] == ["F1-01", "F1-02"]
    d = ok("designs", _body(p))["apartments"]
    for apt in ("F1-01", "F1-02"):
        assert d[apt]["accepted"] is None and isinstance(d[apt]["taken_out"], str) and d[apt]["lock"] == {"locked": False, "by": None}
        assert d[apt]["history"][-1]["proposal"] == use[apt]      # nothing deleted: the interior is in the history
    assert d["F2-01"]["taken_out"] is None and d["F1-04"]["taken_out"] is None
    st, err = call("apartments_take_out", _body(p, apartments=["F1-04"]))
    assert st == 400 and "no interior in use" in err["error"], err
    st, err = call("apartments_take_out", _body(p, apartments=["F9-99"]))
    assert st == 400 and "no apartment F9-99" in err["error"], err
    # the page's Ctrl+Z: back to the node before; Ctrl+Y: to the taken-out node again
    ok("variant_open", {"folder": str(p), "id": fill_node})
    assert F.designs_in_use(p, "S1") == use and LK.design_state(p, "S1")["taken_out"] == []
    ok("variant_open", {"folder": str(p), "id": r["node"]})
    assert set(F.designs_in_use(p, "S1")) == {"F2-01"} and LK.design_state(p, "S1")["taken_out"] == ["F1-01", "F1-02"]


# ------------------------------------------------------------------------------------------------------- 2 ---

def test_hand_locks_live_on_the_nodes(env):
    p = env["p"]
    fill_node = VA.current_node(p, "S1")
    # IN20: a fill's design is not locked, an empty apartment neither
    assert LK.locks_of(p, "S1")["F1-01"] == {"locked": False, "by": None}
    assert LK.locks_of(p, "S1")["F1-04"] == {"locked": False, "by": None}
    n_nodes = len(VA.tree(p)["nodes"])
    r = ok("apartments_lock", _body(p, apartments={"F1-01": True, "F1-04": True}))
    assert r["before"] == {"F1-01": None, "F1-04": None}
    assert {x["apartment"]: x["by"] for x in r["state"]["locks"]} == {"F1-01": "hand", "F1-04": "hand"}
    assert len(VA.tree(p)["nodes"]) == n_nodes and VA.current_node(p, "S1") == fill_node     # a lock makes no node
    assert _node(p, fill_node)["locks"] == {"F1-01": True, "F1-04": True}
    d = ok("designs", _body(p))["apartments"]
    assert d["F1-01"]["lock"] == {"locked": True, "by": "hand"} and d["F1-04"]["lock"] == {"locked": True, "by": "hand"}
    st, err = call("apartments_lock", _body(p, apartments={"F1-01": "yes"}))
    assert st == 400 and "true, false or null" in err["error"], err
    # a new node keeps the locks; changing them there leaves the older node as it was
    t = ok("apartments_take_out", _body(p, apartments=["F1-02"]))
    assert _node(p, t["node"])["locks"] == {"F1-01": True, "F1-04": True}
    r = ok("apartments_lock", _body(p, apartments={"F1-01": None, "F2-01": False}))
    assert r["before"] == {"F1-01": True, "F2-01": None}
    assert _node(p, t["node"])["locks"] == {"F1-04": True, "F2-01": False}
    assert _node(p, fill_node)["locks"] == {"F1-01": True, "F1-04": True}
    assert r["state"]["unlocked_by_hand"] == ["F2-01"] and r["state"]["locked"] == ["F1-04"]
    # going back restores the node's locks with its designs
    ok("variant_open", {"folder": str(p), "id": fill_node})
    s = LK.design_state(p, "S1")
    assert s["locked"] == ["F1-01", "F1-04"] and s["unlocked_by_hand"] == [] and s["taken_out"] == []
    assert F.designs_in_use(p, "S1")["F1-02"]
    # a new design in use drops the hand lock: the automatic lock speaks again (a fill's design: unlocked)
    e = DS.read_state(p, "S1")["apartments"]["F1-01"]
    LK.after_accept(e)
    assert "lock" not in e and "taken_out" not in e


# ------------------------------------------------------------------------------------------------------- 3 ---

def test_both_scopes_keep_the_locked(env):
    p = env["p"]
    use = F.designs_in_use(p, "S1")
    ok("apartments_lock", _body(p, apartments={"F1-01": True, "F1-04": True}))
    ok("apartments_take_out", _body(p, apartments=["F1-02"]))
    ins, outs = F.scope_of(p, "S1", "empty")
    assert "F1-02" in ins and "F1-01" not in ins and "F1-04" not in ins and "F2-01" not in ins
    assert outs == {"F1-01": use["F1-01"], "F2-01": use["F2-01"]}
    ins, outs = F.scope_of(p, "S1", "unlocked")
    assert {"F1-02", "F2-01"} <= set(ins) and "F1-01" not in ins and "F1-04" not in ins
    assert outs == {"F1-01": use["F1-01"]}
    # "the missing and every unlocked one": F1-01 fixed, F1-04 empty, F1-02 and F2-01 placed again
    assert ok("fill_start", _body(p, scope="unlocked")) == {"run": "F2"}
    assert wait_fill(p)["state"] == "done"
    req = request_of(p, "F2")
    units = {u["apartment"]: u for u in req["units"]}
    assert units["F1-01"]["fixed"] == use["F1-01"] and [c["id"] for c in units["F1-01"]["candidates"]] == [use["F1-01"]]
    assert units["F1-04"]["candidates"] == [] and units["F1-04"]["fixed"] is None
    assert units["F1-02"]["fixed"] is None and units["F1-02"]["candidates"]
    now = F.designs_in_use(p, "S1")
    # placed again with the interiors chosen before: since 2026-12-17 the fill takes the designs the apartments already
    # list (`fill.reuse_of`), F1-02's is in use again after it was taken out and F2-01's stays, no second row of either
    assert now["F1-01"] == use["F1-01"] and now["F1-02"] == use["F1-02"] and now["F2-01"] == use["F2-01"]
    log = ok("fill_read", _body(p))
    assert {a["apartment"]: a["reused"] for a in log["apartments"] if a["chosen"]} == {"F1-02": use["F1-02"], "F2-01": use["F2-01"]}
    assert log["job"] is None
    assert "F1-04" not in now
    s = LK.design_state(p, "S1")
    assert s["taken_out"] == [] and s["locked"] == ["F1-01", "F1-04"]
    cur = _node(p, VA.current_node(p, "S1"))
    assert cur["by"]["scope"] == "unlocked" and cur["by"]["kept"] == 1 and cur["name"].endswith(", 1 locked kept")
    # "only the missing" with nothing missing and unlocked: nothing in scope
    ins, _outs = F.scope_of(p, "S1", "empty")
    assert "F1-04" not in ins and not set(ins) & set(now)


# ------------------------------------------------------------------------------------------------------- 4 ---

def test_floor_keeps_only_floor_plans_with_the_locked_outlines(env):
    p = env["p"]
    assert LK.keeps([{"apartment": "F1-01", "storey": 0, "key": "k"}], [{"storey": 0, "key": "k"}]) == {"kept": True, "missing": []}
    assert LK.keeps([{"apartment": "F1-01", "storey": 0, "key": "k"}], [{"storey": 1, "key": "k"}]) == {"kept": False, "missing": ["F1-01"]}
    ok("apartments_lock", _body(p, apartments={"F1-01": True, "F2-01": True}))
    locks = LK.locked_outlines(p, "S1")
    assert [x["apartment"] for x in locks] == ["F1-01", "F2-01"] and all(x["key"] for x in locks)
    export = json.loads((PJ.subdivision_dir(p, "S1") / "export.json").read_text(encoding="utf-8"))
    briefs = RK.option_briefs(export)
    opt = export["options"][0]["index"]
    assert RK.option_keeps(locks, briefs[opt]["apartments"]) == {"kept": True, "missing": []}
    moved = [dict(locks[0]), dict(locks[1], key="0000000000000000")]
    assert RK.option_keeps(moved, briefs[opt]["apartments"]) == {"kept": False, "missing": ["F2-01"]}
    assert RK.locked_outlines_now(p) == locks
    rows = [{"index": 0, "total": 0.9, "locks": {"kept": False, "missing": ["F1-01"]}}, {"index": 1, "total": 0.2, "locks": {"kept": True, "missing": []}},
            {"index": 2, "total": 0.5}]
    assert RK.rank(rows) == [2, 1, 0]
    # a new floor plan that keeps them: the locked apartments come along with their design and their lock
    s1 = PJ.subdivision_dir(p, "S1")
    s2 = PJ.subdivision_dir(p, "S2")
    shutil.copytree(s1 / "apartments", s2 / "apartments")
    shutil.copyfile(s1 / "subdivision.json", s2 / "subdivision.json")
    shutil.copyfile(s1 / "export.json", s2 / "export.json")
    doc = PJ.load(p)
    PJ.save(p, dict(doc, subdivisions=doc["subdivisions"] + [dict(doc["subdivisions"][0], id="S2", key="other")], current="S2"))
    use = F.designs_in_use(p, "S1")
    came = LK.carry_locked(p, "S1", "S2")
    assert came == ["F1-01", "F2-01"]
    assert F.designs_in_use(p, "S2") == {"F1-01": use["F1-01"], "F2-01": use["F2-01"]}
    assert LK.design_state(p, "S2")["locked"] == ["F1-01", "F2-01"]
    assert DS.fit_of(p, use["F1-01"], "S2", "F1-01")["fits"] is True
    assert _node(p, VA.current_node(p, "S2"))["by"] == {"kind": "carried", "from": "S1", "locked": ["F1-01", "F2-01"]}


# ------------------------------------------------------------------------------------------------------- 5 ---

def _sides(walls) -> set:
    return {tuple(sorted([(round(w[0], 3), round(w[1], 3)), (round(w[2], 3), round(w[3], 3))])) for w in walls}


def _removed(p, run) -> dict:
    res = json.loads((PJ.subdivision_dir(p, "S1") / "structure" / f"{run}.json").read_text(encoding="utf-8"))["result"]
    return {s["storey"]: {tuple(sorted([tuple(w["a"]), tuple(w["b"])])) for w in s["walls"] if w["kind"] == "interior" and not w["load_bearing"]}
            for s in res["storeys"]}


def _bearing(p, run) -> dict:
    res = json.loads((PJ.subdivision_dir(p, "S1") / "structure" / f"{run}.json").read_text(encoding="utf-8"))["result"]
    return {s["storey"]: {tuple(sorted([tuple(w["a"]), tuple(w["b"])])) for w in s["walls"] if w["kind"] == "interior" and w["load_bearing"]}
            for s in res["storeys"]}


def _req(p, run) -> dict:
    return json.loads((PJ.subdivision_dir(p, "S1") / "structure" / run / "request.json").read_text(encoding="utf-8"))


def _walls_run(p, want: str) -> None:
    assert ok("structure_run", _body(p)) == {"run": want}
    assert wait_structure(p)["state"] == "done"


@pytest.mark.skipif(not FX.REAL_CLIENT, reason="the stand-in engine of stc.structure is needed for the thinning")
def test_walls_leave_the_locked_walls(env):
    """H342 and H350: locked before any Walls run, every wall of the apartment stays load-bearing; unlocked, the
    thinning takes some out; locked again, the next runs leave exactly those out and keep exactly the others."""
    p = env["p"]
    apt = "F1-02"                       # its design has two rooms: interior walls the thinning can take out
    pid = F.designs_in_use(p, "S1")[apt]
    cand = C.design_candidate(p, "S1", apt, pid)
    mine = _sides(cand["walls"])
    assert mine, "the design should have interior walls"
    um = C.units_of(p, "S1")
    storey = um[apt]["storey"]
    # 1. locked, no earlier run: all its walls stay load-bearing
    ok("apartments_lock", _body(p, apartments={apt: True}))
    _walls_run(p, "R1")
    req = _req(p, "R1")
    assert req["keep_walls"] == [[storey, um[apt]["unit"]]] and "keep_walls_off" not in req
    assert _removed(p, "R1").get(storey, set()) & mine == set()
    assert _bearing(p, "R1").get(storey, set()) & mine == mine
    log = json.loads((PJ.subdivision_dir(p, "S1") / "structure" / "R1.json").read_text(encoding="utf-8"))
    assert log["inputs"]["locked"] == [apt] and log["result"]["thinning"]["kept_units"] == 1
    assert "kept_from" not in log["inputs"]
    # 2. unlocked: the thinning takes some of its walls out (the lock is what kept them)
    ok("apartments_lock", _body(p, apartments={apt: False}))
    _walls_run(p, "R2")
    gone = _removed(p, "R2").get(storey, set()) & mine
    stay = _bearing(p, "R2").get(storey, set()) & mine
    assert gone, "the stand-in takes out every second interior side; F1-02 unlocked should lose one"
    assert stay and gone | stay == mine
    # 3. locked again: R3 and R4 keep R2's state of its walls exactly, the thinning works around them
    ok("apartments_lock", _body(p, apartments={apt: True}))
    for run in ("R3", "R4"):
        _walls_run(p, run)
        req = _req(p, run)
        assert [x[:2] for x in req["keep_walls_off"]] == [[storey, um[apt]["unit"]]]
        assert _removed(p, run).get(storey, set()) & mine == gone, run
        assert _bearing(p, run).get(storey, set()) & mine == stay, run
        log = json.loads((PJ.subdivision_dir(p, "S1") / "structure" / f"{run}.json").read_text(encoding="utf-8"))
        th = log["result"]["thinning"]
        assert th["kept_units"] == 1 and th["kept_off"] == len(gone) and th["kept_off_m"] == round(len(gone) * 0.625, 3)
        assert log["inputs"]["kept_from"] == {apt: "R2" if run == "R3" else "R3"}
        # the walls of the locked apartment that are not load-bearing are out of the model: no utilisation
        res = log["result"]
        for s in res["storeys"]:
            for w in s["walls"]:
                if s["storey"] == storey and tuple(sorted([tuple(w["a"]), tuple(w["b"])])) in gone:
                    assert w["load_bearing"] is False and w["util"] is None
