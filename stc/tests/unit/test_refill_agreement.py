"""H241: the agreement of two interiors of a pair (`stc.archive.refill.agreement`, the batch's rule for a different second
interior) compares the room types as the check reads them, not as the plan writes them. The plans of r0003-1r and
r0041-1r are the staged E1 of the stage (`scratch/archive_refill/runs/<slug>/E1.layout.json`) and H240's relabelled
copies (`scratch/H240/plans/`), copied here so the test needs nothing outside the repo. No judging."""
from __future__ import annotations

import copy

from stc.archive import refill as RF
from stc.evals import rankings as K


def brief_of(plan):
    return {"outline": {"rows": ["".join("#" if ch == "#" else "." for ch in row) for row in plan["grid"]]}}


def d(room, frm, x, y):
    return {"room": room, "from": frm, "at": [x, y]}


def o(a, b, x, y):
    return {"rooms": sorted([a, b]), "at": [x, y]}


R0003_E1 = {"grid": ["hhbbbb", "hhbbbb", "hhbbbb", "hhkkkk", "hhkkkk", "hhkkkk", "hhkkkk",
                     "ssssss", "ssssss", "ssssss", "ssssss", "ssssss", "ssssss", "ssssss"],
            "legend": {"s": "Studio", "k": "Open kitchen", "b": "Bathroom", "h": "Corridor"},
            "doors": [d("h", "entrance", 0.5, 14), d("h", "entrance", 1.5, 14), d("b", "h", 2, 11.5), d("b", "h", 2, 12.5)],
            "open": [o("h", "s", 0.5, 7), o("h", "s", 1.5, 7)]}
R0003_RELABELLED = dict(copy.deepcopy(R0003_E1), legend={"s": "Studio", "k": "Kitchen", "b": "Bathroom", "h": "Corridor"},
                        open=[o("h", "s", 0.5, 7), o("h", "s", 1.5, 7)] + [o("k", "s", x + 0.5, 7) for x in range(2, 6)])
R0041_E1 = {"grid": ["kkkssss", "kkkssss", "kkkssss", "kkkssss", "kkkssss", "sssssss", "ssssttt", "ssssttt", "ssssttt", "ssssttt"],
            "legend": {"s": "Studio", "k": "Open kitchen", "t": "Bathroom"},
            "doors": [d("s", "entrance", 0, 0.5), d("s", "entrance", 0, 1.5), d("t", "s", 4.5, 4), d("t", "s", 5.5, 4)]}
R0041_RELABELLED = dict(copy.deepcopy(R0041_E1), legend={"s": "Studio", "k": "Kitchen", "t": "Bathroom"},
                        open=[o("k", "s", 3, y + 0.5) for y in range(5, 10)] + [o("k", "s", x + 0.5, 5) for x in range(3)])


def old_agreement(brief, a, b):
    from stc.floorplan import brief as BR
    W, H, cells = BR.cells_of(brief)
    la = K.type_labels(a, W, H)
    return K.distinct(la, K.type_labels(b, W, H), W, H, syms=K.outline_symmetries(la, W, H, cells))[1]


def test_the_two_relabelled_plans_of_h240_are_the_same_interior_as_their_original():
    for e1, rl, before in ((R0003_E1, R0003_RELABELLED, 0.8095), (R0041_E1, R0041_RELABELLED, 0.7857)):
        b = brief_of(e1)
        assert round(old_agreement(b, e1, rl), 4) == before          # the loophole as H240 found it
        assert RF.agreement(b, e1, rl) == 1.0
        assert RF.agreement(b, rl, e1) == 1.0
        r = RF.differs(b, rl, "relabelled", [("e1", e1)])
        assert r["distinct"] is False and r["max_agreement"] == 1.0


def test_plans_that_differ_in_substance_still_differ_with_the_same_number():
    # r0041-1r: the open kitchen a band of two rows along the top instead of a block of three columns
    other = {"grid": ["kkkkkkk", "kkkkkkk", "sssssss", "sssssss", "sssssss", "sssssss", "ssssttt", "ssssttt", "ssssttt", "ssssttt"],
             "legend": {"s": "Studio", "k": "Open kitchen", "t": "Bathroom"}, "doors": []}
    b = brief_of(R0041_E1)
    assert RF.agreement(b, R0041_E1, other) == old_agreement(b, R0041_E1, other) < RF.DISTINCT_BELOW
    assert RF.differs(b, other, "x", [("e1", R0041_E1)])["distinct"] is True
    # a closed kitchen on the open kitchen's squares is another kitchen to the check (walls, a door): it reads K against
    # O, as before the repair
    closed = dict(copy.deepcopy(R0041_E1), legend={"s": "Studio", "k": "Kitchen", "t": "Bathroom"})
    assert RF.agreement(b, R0041_E1, closed) == old_agreement(b, R0041_E1, closed) < RF.DISTINCT_BELOW
    # a kitchen with room lines toward the studio shorter than the open kitchen's number (here 3 sides) is closed
    short = dict(copy.deepcopy(R0041_E1), legend={"s": "Studio", "k": "Kitchen", "t": "Bathroom"},
                 open=[o("k", "s", x + 0.5, 5) for x in range(3)])
    assert RF.judged_labels(short, 7, 10) == K.type_labels(closed, 7, 10)
    assert RF.agreement(b, R0041_E1, short) < RF.DISTINCT_BELOW


def test_room_letters_do_not_enter():
    perm = {"s": "q", "k": "z", "b": "a", "h": "m"}
    p = copy.deepcopy(R0003_E1)
    p["grid"] = ["".join(perm.get(ch, ch) for ch in row) for row in p["grid"]]
    p["legend"] = {perm[c]: t for c, t in p["legend"].items()}
    p["doors"] = [dict(x, room=perm[x["room"]], **({"from": perm[x["from"]]} if x["from"] in perm else {})) for x in p["doors"]]
    p["open"] = [o(perm[e["rooms"][0]], perm[e["rooms"][1]], *e["at"]) for e in p["open"]]
    assert RF.agreement(brief_of(R0003_E1), R0003_E1, p) == 1.0


def test_format_1_against_format_2_and_room_lines_against_walls_do_not_enter():
    b = brief_of(R0003_E1)
    # format 1: the same plan without its room lines (a wall between the hall and the studio)
    f1 = {k: v for k, v in copy.deepcopy(R0003_E1).items() if k != "open"}
    assert RF.agreement(b, R0003_E1, f1) == 1.0
    # format 2 with the lifted kitchen's room lines written out beside the Open kitchen label
    both = dict(copy.deepcopy(R0003_E1), open=R0003_RELABELLED["open"])
    assert RF.agreement(b, R0003_E1, both) == 1.0
    # a free-standing wall inside the studio
    fw = dict(copy.deepcopy(R0003_E1), walls=[{"room": "s", "at": [3, 2.5]}, {"room": "s", "at": [3, 3.5]}])
    assert RF.agreement(b, R0003_E1, fw) == 1.0
    # the relabelled kitchen with its room lines given as an Open kitchen in format 1 (r0041)
    assert RF.agreement(brief_of(R0041_E1), R0041_RELABELLED, R0041_E1) == 1.0


def test_a_mirror_of_the_relabelled_plan_is_still_the_same_interior():
    from stc import plan2 as P
    W, H = 7, 10
    m = P.mirror(R0041_RELABELLED, "mxy", W, H)
    assert RF.agreement(brief_of(R0041_E1), R0041_E1, m) == 1.0
