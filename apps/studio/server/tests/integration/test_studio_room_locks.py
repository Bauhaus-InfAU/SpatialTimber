"""Locked rooms, one lock rule in every step (T028, H350; IN105 "locks of apartments and rooms are treated the same way
in every step"; `locks`, section "Room locks").

The project is the fill fixture's (option 0 of the T2-core test building's export, read only, in a temporary folder; F1-02 has two
complying placements: a two-room plan, the Bedroom `b` one column wide, and the one-room start plan; the stand-in
structure engine). Each test starts from a real fill run, which puts the two-room plan in use for F1-02.

1. `test_room_signature_and_match`: a room is the same in two plans only with the same type, cells, doors (and their
   details) and open pieces of its border.
2. `test_room_locks_are_stored_kept_on_nodes_and_dropped`: rooms_lock refuses a room the design lacks and an apartment
   without a design; the lock is in the design state and the designs answer, on the node in use; going back restores it;
   a take-out drops it; Floor keeps the apartment's outline.
3. `test_fill_keeps_the_locked_room`: under "the missing and every unlocked one" only the candidates holding the locked
   room are offered; the placed plan carries the room's furniture as the architect's own; the lock follows the room.
4. `test_fill_keeps_the_apartment_when_no_layout_keeps_the_room`: with no such candidate the apartment keeps its design
   and the run says "F1-02 kept: its locked bedroom fits no other layout".
5. `test_walls_keep_the_locked_room`: a Walls run sends the room's border in `keep_sides`; the thinning takes none of
   them out, and after a lock following a run, those the earlier run had taken out stay out.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import designs as DS
from stc_studio import fill as F
from stc_studio import jobs as J
from stc_studio import locks as LK
from stc_studio import project as PJ
from stc_studio import variants as VA

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
from fill_fixture import COMPLY, call, ok, wait_fill, wait_structure   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APT = "F1-02"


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


def _body(p, **kw):
    return dict({"folder": str(p), "subdivision": "S1"}, **kw)


def _plan(p, apt=APT) -> dict:
    return json.loads(J.plan_path(p, F.designs_in_use(p, "S1")[apt]).read_text(encoding="utf-8"))


def _bedroom(plan) -> str:
    return next(ch for ch, t in plan["legend"].items() if t == "Bedroom")


# ------------------------------------------------------------------------------------------------------- 1 ---

def test_room_signature_and_match():
    plan = {"legend": {"a": "Living room", "b": "Bedroom"}, "grid": ["aab", "aab"],
            "doors": [{"room": "b", "from": "a", "at": [2, 0.5]}, {"room": "a", "from": "entrance", "at": [0.5, 2]}],
            "open": []}
    same = {"legend": {"x": "Bedroom", "y": "Kitchen"}, "grid": ["yyx", "yyx"],
            "doors": [{"room": "x", "from": "y", "at": [2, 0.5]}], "open": []}
    assert LK.match_rooms(plan, ["b"], same) == {"b": "x"}
    moved = dict(same, doors=[{"room": "x", "from": "y", "at": [2, 1.5]}])
    assert LK.match_rooms(plan, ["b"], moved) is None, "a door moved on its border: not the same room"
    hinged = dict(same, doors=[{"room": "x", "from": "y", "at": [2, 0.5], "hinge": "high"}])
    assert LK.match_rooms(plan, ["b"], hinged) is None, "a door turned by hand: not the same room"
    other = dict(same, legend={"x": "Children", "y": "Kitchen"})
    assert LK.match_rooms(plan, ["b"], other) is None, "another type"
    wider = dict(same, grid=["yxx", "yxx"])
    assert LK.match_rooms(plan, ["b"], wider) is None, "other cells"
    assert LK.match_rooms(plan, ["b", "a"], same) is None, "the living room is not in the other plan"
    assert LK.kept_words("F1-03", {"legend": {"k": "Kitchen"}}, ["k"]) == "F1-03 kept: its locked kitchen fits no other layout"
    fu = LK.with_room_furniture({"legend": {"x": "Bedroom"}}, {"x": [{"name": "bed", "lines": [{"closed": True, "points": [[0, 0], [1, 0], [1, 2]]}]}]})
    assert fu["furniture"]["format"] == "stc-plan-furniture@1" and list(fu["furniture"]["rooms"]) == ["x"]


# ------------------------------------------------------------------------------------------------------- 2 ---

def test_room_locks_are_stored_kept_on_nodes_and_dropped(env):
    p = env["p"]
    ch = _bedroom(_plan(p))
    assert call("rooms_lock", _body(p, apartment=APT, rooms={"zz": True}))[0] == 400
    assert call("rooms_lock", _body(p, apartment="F1-03", rooms={"a": True}))[0] == 400     # no design in use
    r = ok("rooms_lock", _body(p, apartment=APT, rooms={ch: True}))
    assert r["before"] == [] and r["room_locks"] == [ch]
    assert r["state"]["room_locks"] == {APT: [ch]} and APT not in r["state"]["locked"], "the apartment itself stays unlocked"
    assert DS.apartment_states(p, "S1")["apartments"][APT]["room_locks"] == [ch]
    node = VA.current_node(p, "S1")
    assert next(n for n in VA.tree(p)["nodes"] if n["id"] == node)["room_locks"] == {APT: [ch]}
    # Floor: the apartment with a locked room keeps its outline
    assert APT in [x["apartment"] for x in LK.locked_outlines(p, "S1")]
    # a take-out drops it; going back to the node before brings the design and the room lock back
    t = ok("apartments_take_out", _body(p, apartments=[APT]))
    assert LK.design_state(p, "S1")["room_locks"] == {}
    ok("variant_open", {"folder": str(p), "id": t["before"]})
    assert LK.design_state(p, "S1")["room_locks"] == {APT: [ch]}
    # unlocking it
    r = ok("rooms_lock", _body(p, apartment=APT, rooms={ch: False}))
    assert r["before"] == [ch] and r["room_locks"] == [] and r["state"]["room_locks"] == {}


# ------------------------------------------------------------------------------------------------------- 3 ---

def test_fill_keeps_the_locked_room(env, monkeypatch):
    p = env["p"]
    old = _plan(p)
    ch = _bedroom(old)
    piece = {"name": "bed", "lines": [{"closed": True, "points": [[0.1, 0.1], [0.5, 0.1], [0.5, 1.9]]}]}
    monkeypatch.setattr(LK, "room_furniture", lambda p_, pid, c: [piece] if c == ch else [])
    ok("rooms_lock", _body(p, apartment=APT, rooms={ch: True}))
    pid0 = F.designs_in_use(p, "S1")[APT]
    assert ok("fill_start", _body(p, scope="unlocked")) == {"run": "F2"}
    assert wait_fill(p)["state"] == "done"
    req = FX.request_of(p, "F2")
    unit = next(u for u in req["units"] if u.get("apartment") == APT)
    assert [c["id"] for c in unit["candidates"]] == [f"d{APT}0:id"], "only the two-room plan holds the locked bedroom"
    pid = F.designs_in_use(p, "S1")[APT]
    assert pid != pid0, "re-placed by the fill (a new design of the same plan)"
    new = _plan(p)
    nch = LK.match_rooms(old, [ch], new)[ch]
    assert new["furniture"]["rooms"] == {nch: [piece]}, "the locked room's furniture comes as the architect's own"
    assert LK.design_state(p, "S1")["room_locks"] == {APT: [nch]}, "the lock follows the room"
    log = json.loads((PJ.subdivision_dir(p, "S1") / "fill" / "F2.json").read_text(encoding="utf-8"))
    assert not any("kept:" in w for w in log["warnings"])


# ------------------------------------------------------------------------------------------------------- 4 ---

def test_fill_keeps_the_apartment_when_no_layout_keeps_the_room(env):
    p = env["p"]
    pid0 = F.designs_in_use(p, "S1")[APT]
    f = J.plan_path(p, pid0)
    plan = json.loads(f.read_text(encoding="utf-8"))
    ch = _bedroom(plan)
    # The architect turned a door of the bedroom by hand: no archive layout has that room any more
    doors = [d for d in plan.get("doors") or [] if ch in (d.get("room"), d.get("from"))]
    if doors:
        doors[0]["hinge"] = "high" if doors[0].get("hinge") != "high" else "low"
    else:
        plan["open"] = list(plan.get("open") or []) + [{"at": [0.5, 0.5], "rooms": [ch, "q"]}]
    f.write_text(json.dumps(plan), encoding="utf-8")
    ok("rooms_lock", _body(p, apartment=APT, rooms={ch: True}))
    assert ok("fill_start", _body(p, scope="unlocked")) == {"run": "F2"}
    assert wait_fill(p)["state"] == "done"
    assert F.designs_in_use(p, "S1")[APT] == pid0, "kept as it is"
    log = json.loads((PJ.subdivision_dir(p, "S1") / "fill" / "F2.json").read_text(encoding="utf-8"))
    assert f"{APT} kept: its locked bedroom fits no other layout" in log["warnings"]
    assert APT not in [a["apartment"] for a in log["apartments"]], "not in the run's scope"
    req = FX.request_of(p, "F2")
    unit = next(u for u in req["units"] if u.get("apartment") == APT)
    assert unit["fixed"] == pid0, "it enters the engine fixed, with its design"
    assert LK.design_state(p, "S1")["room_locks"] == {APT: [ch]}


# ------------------------------------------------------------------------------------------------------- 5 ---

def _sides(walls) -> set:
    return {tuple(sorted([(round(w[0], 3), round(w[1], 3)), (round(w[2], 3), round(w[3], 3))])) for w in walls}


def _removed(p, run) -> dict:
    res = json.loads((PJ.subdivision_dir(p, "S1") / "structure" / f"{run}.json").read_text(encoding="utf-8"))["result"]
    return {s["storey"]: {tuple(sorted([tuple(w["a"]), tuple(w["b"])])) for w in s["walls"] if w["kind"] == "interior" and not w["load_bearing"]}
            for s in res["storeys"]}


@pytest.mark.skipif(not FX.REAL_CLIENT, reason="the stand-in engine of stc.structure is needed for the thinning")
def test_walls_keep_the_locked_room(env):
    p = env["p"]
    pid = F.designs_in_use(p, "S1")[APT]
    plan = _plan(p)
    ch = _bedroom(plan)
    brief = PJ.apartment_brief(p, "S1", APT)
    room = _sides(LK.room_sides(p, pid, [ch], brief))
    allw = _sides(C.design_candidate(p, "S1", APT, pid)["walls"])
    assert room and room <= allw
    um = C.units_of(p, "S1")
    storey = um[APT]["storey"]
    # R1 unlocked: what the stand-in takes out of the room's border
    assert ok("structure_run", _body(p)) == {"run": "R1"}
    assert wait_structure(p)["state"] == "done"
    gone = _removed(p, "R1").get(storey, set()) & room
    assert gone and gone != room, "the stand-in takes out every second side: some of the bedroom's border, not all"
    # locked room: R2 sends its border, keeps R1's state of it exactly
    ok("rooms_lock", _body(p, apartment=APT, rooms={ch: True}))
    assert ok("structure_run", _body(p)) == {"run": "R2"}
    assert wait_structure(p)["state"] == "done"
    req = json.loads((PJ.subdivision_dir(p, "S1") / "structure" / "R2" / "request.json").read_text(encoding="utf-8"))
    ks = [x for x in req.get("keep_sides") or [] if x[:2] == [storey, um[APT]["unit"]]]
    assert len(ks) == 1 and _sides(ks[0][2]) == room
    assert [storey, um[APT]["unit"]] not in (req.get("keep_walls") or []), "the apartment itself is not locked"
    assert _removed(p, "R2").get(storey, set()) & room == gone
    log = json.loads((PJ.subdivision_dir(p, "S1") / "structure" / "R2.json").read_text(encoding="utf-8"))
    assert log["inputs"]["locked_rooms"] == [APT]
    th = log["result"]["thinning"]
    assert th["kept_off"] == len(gone)
    assert th["kept_sides"] == len(room)
