"""The edit card's words for the rules of the plan's model M2 (rule set `base-2026-10-21`, docs/open_walls.md section 5,
H117): each names the problem to fix, the room as the canvas names it and the numbers, not the rule. The failures are
written in the edit card's form (`edits.check_detail`: the check's text with the plan's letters), as the rules give them
(their messages, `stc.evals.rules`)."""
from __future__ import annotations

from stc_studio import problem_words as PW

PLAN = {"grid": ["kkllll", "kkllll", "hhhhbb", "hhhhbb"],
        "legend": {"l": "Living room", "k": "Kitchen", "h": "Corridor", "b": "Bedroom", "c": "Children"}}


def f(rule, text, room=None, room_type=None, kind=None, value=None, param=None, frm=None, failed=None, title=None):
    return {"rule": rule, "title": title or f"the rule {rule}", "room": room, "room_type": room_type, "from": frm, "kind": kind, "value": value,
            "param": param, "missing": None, "extra": None, "failed": failed or [], "text": text}


def words(*failures, failed_lines=()):
    check = {"valid": False, "target_met": False, "failed": list(failed_lines), "failures": list(failures), "furnisher": None}
    return [p["text"] for p in PW.problem_lines(check, PW.shown_names(PLAN))]


def test_reach_and_the_graph():
    assert words(f("REACH", "REACH room 'b' (Bedroom) cannot be reached from the entrance: no door or opening leads to it", "b", "Bedroom",
                   "unreached")) == ["Bedroom: cannot be reached from the entrance, no door or opening leads to it"]
    assert words(f("REACH", "REACH no room owns the entrance door cells", kind="no_entrance_room")) == ["No room lies behind the entrance"]
    assert words(f("R8", "R8/R9 room 'b' (Bedroom) entered from 'k' (Kitchen), which is not a hub", "b", "Bedroom", "entered_from_non_hub")) == [
        "Bedroom is entered through the Kitchen; it must be entered from the hall, living room or studio"]
    assert words(f("R13", "R13 rooms 'h' (Corridor) and 'l' (Living room) are joined by a second way (an opening): the doors and openings make a loop",
                   "l", "Living room", "second_way")) == ["Hall and Living: a second way between them (an opening), one way into every room allowed"]
    assert words(f("R13", "R13 rooms 'b' (Bedroom) and 'h' (Corridor) are joined by a second way (a door): the doors and openings make a loop",
                   "b", "Bedroom", "second_way")) == ["Bedroom and Hall: a second way between them (a door), one way into every room allowed"]


def test_doors_openings_and_free_walls():
    assert words(f("DOOR", "DOOR door of room 'b' from 'h' is a point, not on cell sides", "b", "Bedroom", "not_on_a_side", frm="h")) == [
        "The door from the Hall into the Bedroom: a point, draw it on 2 cell sides (1.25 m) of the wall the two rooms share"]
    assert words(f("DOOR", "DOOR door of room 'b' from 'h' does not lie on the wall the two rooms share", "b", "Bedroom", "not_on_shared_wall",
                   frm="h")) == ["The door from the Hall into the Bedroom: not on the wall the two rooms share"]
    assert words(f("DOOR", "DOOR inferred door point of room 'b' from 'h' at [[4, 0.4]]: door.end_distance_grids", "b", "Bedroom", "point",
                   frm="h", failed=["door.end_distance_grids"])) == ["The door from the Hall into the Bedroom: too close to the end of the wall"]
    assert words(f("DOORW", "DOORW door of room 'b' from 'h' is 3 cell sides wide; exactly 2", "b", "Bedroom", "width", 3, 2, frm="h")) == [
        "The door from the Hall into the Bedroom: 3 cell sides wide (1.88 m), it must be 2 (1.25 m)"]
    assert words(f("OPENW", "OPENW the opening between 'k' and 'l' is 1 cell side(s) wide; at least 2", "k", "Kitchen", "narrow_opening", 1, 2)) == [
        "The opening between the Kitchen and the Living: 0.63 m wide, at least 1.25 m"]
    assert words(f("STUB", "STUB the wall left beside the opening between 'k' and 'l' at [2, 4] is 1 cell side(s); at least 2", "k", "Kitchen",
                   "short_wall", 1, 2)) == ["The wall beside the opening between the Kitchen and the Living: 0.63 m long, at least 1.25 m"]
    assert words(f("FREE", "FREE the free-standing wall in room 'l' (Living room) leaves 1 grid(s) beside it; at least 2", "l", "Living room",
                   value=1, param=2)) == ["Living: the free-standing wall leaves 0.63 m beside it, at least 1.25 m"]
    assert words(f("S1", "S1 room 'l' (Living room) is in 2 pieces (its cells in 1)", "l", "Living room", value=2, param=1)) == [
        "Living: a free-standing wall cuts it into 2 parts; make the closed part a room of its own"]
    assert words(f("S1", "S1 room 'l' (Living room) is in 2 pieces (its cells in 2)", "l", "Living room", value=2, param=1)) == [
        "Living: in 2 pieces, it must be one"]


def test_the_furniture_of_the_model_run():
    fu = {"score": 80.5, "complete": False, "rooms": {"k": {"score": 0, "complete": False, "missing_steps": ["Kitchen"]},
                                                         "l": {"score": 100, "complete": True, "missing_steps": []}}}
    f60 = f("F60", "F60 v2 (the Furnisher condition): apartment.furn2.complete None (needs == True)", failed=["apartment.furn2.complete"])
    d1a = f("D1a", "D1a v2 (quality gate): apartment.furn2.score None (needs >= 90)", failed=["ruleset:valid", "apartment.furn2.complete",
                                                                                           "apartment.furn2.score"])
    check = {"valid": False, "target_met": False, "failed": [], "failures": [f60, d1a], "furnisher": fu}
    got = [p["text"] for p in PW.problem_lines(check, PW.shown_names(PLAN))]
    assert got == ["Kitchen: the furniture does not fit: no place for Kitchen", "Furniture score 80.5, the threshold is 90: lowest rooms Kitchen 0"]
