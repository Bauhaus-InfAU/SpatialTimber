"""The rules of the plan's model M2 (docs/open_walls.md section 2; package P2, handover H117): the rule set
`base-2026-10-21` (the five app checks in `valid`, the gate D1 (a) on furn2), the design rules of the rule library that
the ticked lines of the Design Knowledge add (`stc.floorplan.tools.effective_ruleset`, the overlay `ticks`), and
`stc.floorplan.tools.plan2_checks` (regions and the free wall passage, until the plan2 family holds them); since H127
the tools' rule set `base-2026-10-22` (AP49: the same, its ticks adding R2 3, R3 3, R6 3 and FREE 2 on the room inside
the walls; since H132, AP50, the numbers of R2 3, R3 3 and FREE 2 less the wall allowance, which the tools add with the
panel, `{rule, version, panel_m}`, `stc.evals.allowance`).

Each new rule and each app check has a failing and a passing case on hand-made plans measured in memory (geom, plan2,
plan2_checks; furn2 written by hand, no Furnisher call): REACH 1, R8 5, R13 2, DOOR 3, DOORW 1, OPENW 1, STUB 1, FREE 1,
S1 2, parse 2, R3 2, R6 2 and R7 2 (an open kitchen by the plan's model), F60 2, D1a 2; the ticks switch the design rules
on and off."""
from __future__ import annotations

import copy
import sys
from pathlib import Path

import pytest

from stc import plan2 as P
from stc.evals import rules as R
from stc.evals import rulesets as RS
from stc.evals.measures import geom as GM
from stc.evals.measures import plan2 as P2
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL

sys.path.insert(0, str(Path(__file__).resolve().parent))
import plan2_fixture as FX  # noqa: E402

G = 0.625
BASE = "base-2026-10-22"            # the tools' rule set (AP49, H127)
BEFORE = "base-2026-10-21"          # the rule set of H117, kept for the verdicts stored under it
CLEAR = {("R2", 1): ("R2", 3), ("R3", 2): ("R3", 3), ("R6", 2): ("R6", 3), ("FREE", 1): ("FREE", 2)}


def door(room, frm, ats, **extra):
    return [dict({"room": room, "from": frm, "at": list(a)}, **extra) for a in ats]


def brief_of(W=6, H=4, north_facade_from=0) -> dict:
    """W x H cells, the entrance wall on the south side from x 0 to 2, facades north (from `north_facade_from`) and
    east, party walls elsewhere."""
    edges = [{"kind": "core", "side": "S", "line": 0, "from": 0, "to": 2}, {"kind": "party", "side": "S", "line": 0, "from": 2, "to": W},
             {"kind": "facade", "side": "N", "line": H, "from": north_facade_from, "to": W}, {"kind": "facade", "side": "E", "line": W, "from": 0, "to": H},
             {"kind": "party", "side": "W", "line": 0, "from": 0, "to": H}]
    if north_facade_from:
        edges.append({"kind": "party", "side": "N", "line": H, "from": 0, "to": north_facade_from})
    return {"format": "floorplan-designer-brief@1", "id": "toy-h117", "grid_m": G, "outline": {"rows": ["." * W] * H}, "edges": edges,
            "entrance_wall": [{"side": "S", "line": 0, "from": 0, "to": 2}], "apartment_type": "2r"}


def mdict(plan: dict, brief: dict | None = None, score=95.0, complete=True) -> dict:
    """The measure dict of the rule set of the plan's model: geom, plan2, plan2_checks and a furn2 block by hand."""
    shape, fit, _ = B.shape_of(brief or brief_of())
    assert not fit, fit
    plan = {k: copy.deepcopy(plan[k]) for k in ("grid", "legend", "doors", "open", "walls") if k in plan}
    doc = {"layout": plan, "W": shape["W"], "H": shape["H"]}
    g = GM.measure(doc, shape, "id")
    m = {k: copy.deepcopy(g[k]) for k in ("parse", "rooms", "pairs", "doors", "apartment", "not_computable") if k in g}
    if not g["parse"]["ok"]:
        return m
    P2.attach(m, P2.measure(doc, shape, "id", g))
    TL.attach_checks(m, TL.plan2_checks(P2.placed_plan(doc, "id")))
    m["apartment"]["furn2"] = {"score": score, "complete": complete, "error": None, "incomplete_rooms": 0 if complete else 1, "n_rooms": 3}
    for r in m["rooms"]:
        r["furn2"] = None
    return m


def one(rule: str, version: int, m: dict, args: dict | None = None, panel: float | None = None):
    """(status, items) of one library rule on a measure dict; with `panel`, as the tools add it: its numbers converted by
    the wall allowance for that panel (AP50; a rule without `allowance` as written)."""
    r = RS.library_rule(rule, version) if panel is None else RS._rule_entry({"rule": rule, "version": version, "panel_m": panel})
    if args:
        r["args"] = dict(r["args"], **args)
    rs = {"ruleset": "t", "rules": [r], "valid": [rule], "gate": []}
    res = R.compile_ruleset(rs).evaluate(copy.deepcopy(m))["rules"][rule]
    keep = ("kind", "room", "value", "param", "rooms", "by", "from")
    return res["status"], [{k: v for k, v in it.items() if k in keep} for it in res.get("items") or []]


@pytest.fixture(scope="module")
def toy():
    return mdict(FX.TOY)


# ── the rule set ──

def test_the_rule_set_holds_the_app_checks_and_the_gate():
    # kept apart from the archive's rule sets, which the archive's import writes (package P5 makes it one)
    assert TL.RULESET == BASE
    assert BASE not in RS.ruleset_ids() and BEFORE not in RS.ruleset_ids() and RS.model_ruleset_ids() == [BEFORE, BASE]
    assert (RS.data_dir() / f"model_{BASE}.json").is_file() and (RS.data_dir() / f"model_{BEFORE}.json").is_file()
    assert RS.resolve(BASE) == RS.resolve(TL.model_ruleset(BASE))
    # the two differ only in the rules four ticked lines add: the measures of the room inside the walls (AP49); and H194's lines
    new, old = RS.resolve(BASE), RS.resolve(BEFORE)
    assert {k: v for k, v in new.items() if k not in ("ruleset", "ticks", "title", "notes", "origin")} ==         {k: v for k, v in old.items() if k not in ("ruleset", "ticks", "title", "notes", "origin")}
    tn, to = new["ticks"]["criteria"], old["ticks"]["criteria"]
    # H194: six lines from the architect's ratings of rounds 1 and 2 were added to base-2026-10-22 only (base-2026-10-21, whose
    # resolved rule set is pinned below, stays as it was); each adds one rule of the builtin `design`
    h194 = {"no-hall-on-facade": "HALLF", "entrance-into-hall": "ENTH", "sleeping-rooms-off-the-hall": "SLEEPH",
            "private-rooms-enclosed": "ENCL", "no-wall-jog": "JOG", "short-hall": "HALLD",
            "bedroom-largest": "BEDL", "kitchen-off-living-open": "KOPEN"}       # H196: two lines of round 3, added the same way
    assert {lid: tn[lid] for lid in h194} == {lid: [[r, 1]] for lid, r in h194.items()} and not set(h194) & set(to)
    assert all(RS.library_rule(r, 1)["builtin"] == "design" for r in h194.values())
    # H211 (IN48, IN49): the tick of furniture-dining-table-exception (D1a 3, H206) left the base again
    assert "furniture-dining-table-exception" not in tn and "furniture-dining-table-exception" not in to
    tn = {lid: v for lid, v in tn.items() if lid not in h194}
    assert set(tn) == set(to)
    assert {lid: [CLEAR.get(tuple(rv), tuple(rv)) for rv in to[lid]] for lid in to} == {lid: [tuple(rv) for rv in tn[lid]] for lid in tn}
    assert {lid for lid in tn if tn[lid] != to[lid]} == {"min-room-area", "min-room-width", "max-elongation", "free-wall-passage"}
    # the library keeps the centre-line numbers; R2 3, R3 3 and FREE 2 say how the wall allowance converts them (AP50), and
    # R2 3 reads the judged type as R3 3 and R6 3 do (an open kitchen held to its own minimum)
    allowance = {("R2", 3): {"of": "area", "width": {"rule": "R3", "version": 3}}, ("R3", 3): {"of": "width"}, ("FREE", 2): {"of": "width"}}
    for (r0, v0), (r1, v1) in CLEAR.items():
        a, b = RS.library_rule(r0, v0), RS.library_rule(r1, v1)
        same_type = a.get("room_type") == b.get("room_type") or ((r1, v1) == ("R2", 3) and b.get("room_type") == "room.judged_type")
        assert a["param"] == b["param"] and a["op"] == b["op"] and same_type, (r1, v1)
        assert a.get("applies_to") == b.get("applies_to") and a.get("when") == b.get("when"), (r1, v1)
        assert b.get("allowance") == allowance.get((r1, v1)), (r1, v1)
    rs = RS.resolve(TL.model_ruleset(BASE))
    assert [(r["rule"], r["version"]) for r in rs["rules"]] == [("parse", 2), ("S1", 2), ("S2", 1), ("R12", 1), ("DOOR", 3), ("REACH", 1),
                                                                 ("D1a", 2)]
    assert rs["valid"] == ["parse", "S1", "S2", "R12", "DOOR", "REACH"] == list(TL.APP_CHECKS) and rs["gate"] == ["D1a"]
    assert rs["reads"] == ["geom", "plan2", "furn2", "plan2_checks", "shape"]
    # every rule a tick adds is in the library, and every line it names is a criteria line the tools know
    for lid, rvs in rs["ticks"]["criteria"].items():
        assert ("criteria", lid) in DF.TOOL_NUMBERS, lid
        assert lid in TL.CRITERIA_RULES, lid
        for r, v in rvs:
            RS.library_rule(r, v)
    # the frozen rule sets are untouched by the new versions (their resolved hashes, SOURCES.md)
    assert RS.ruleset_hash(RS.resolve("base-2026-10-13")) == "0c8b91b255aa1f69951559a77cb84134c6f9d8f6ec5905efb79cecba819a803f"
    # the two neutral test rule sets (R5: the release rule sets' rules under neutral ids; pinned here on their own hashes,
    # which change with any rule, ranking or label map they inline, as the release rule sets' did)
    import neutral_rulesets as T
    assert RS.ruleset_hash(T.resolve(T.R12)) == "22f002041d3b7892a250feef0f6b13fcebe016ce25792788c063374dc176e1c0"
    assert RS.ruleset_hash(T.resolve(T.PLAIN)) == "34c7934ba052b78306e3e5a42e6ee010971d9a1e0e953eb9b0c26026c7c6d98d"


def test_every_path_of_the_design_rules_is_in_paths_json():
    import json
    known = {p["path"] for p in json.loads((Path(R.__file__).parent / "measures" / "paths.json").read_text(encoding="utf-8"))["paths"]}
    rs = RS.resolve(TL.model_ruleset(BASE))
    for lid, rvs in rs["ticks"]["criteria"].items():
        for r, v in rvs:
            missing = R.rule_paths(RS.library_rule(r, v)) - known
            assert missing == set(), (r, v, missing)
    for r in rs["rules"]:
        assert R.rule_paths(r) - known == set(), r["rule"]


def test_the_app_checks_alone_judge_a_plan_valid_whatever_the_design_rules(toy):
    res = R.compile_ruleset(RS.resolve(TL.model_ruleset(BASE))).evaluate(copy.deepcopy(toy))
    assert res["valid"] == "pass" and res["gate"] == "pass"
    # the toy's rooms are 1.25 m wide: R3 fails, but only where the line is ticked
    assert one("R3", 2, toy)[0] == "fail"


# ── the app checks ──

def test_reach(toy):
    assert one("REACH", 1, toy) == ("pass", [])
    plan = dict(FX.TOY, doors=[d for d in FX.TOY["doors"] if d["room"] != "b"])
    assert one("REACH", 1, mdict(plan)) == ("fail", [{"kind": "unreached", "room": "b"}])
    # an opening joins two rooms like a door: the kitchen is reached through its room line, whatever lies between
    assert toy["rooms"][[r["char"] for r in toy["rooms"]].index("k")]["plan2"]["entered_by"] == "open"


def test_door_form(toy):
    assert one("DOOR", 3, toy) == ("pass", [])
    base = {"grid": ["aaabbb", "aaabbb", "hhhhhh", "hhhhhh"], "legend": {"a": "Bedroom", "b": "Children", "h": "Corridor"},
            "doors": door("h", "entrance", [(0.5, 0), (1.5, 0)]) + door("b", "h", [(3.5, 2), (4.5, 2)])}
    # any width on the wall the two rooms share passes the form (DOORW judges the width)
    for ats in ([(0.5, 2)], [(0.5, 2), (1.5, 2), (2.5, 2)], [(0.5, 2), (2.5, 2)]):
        assert one("DOOR", 3, mdict(dict(base, doors=base["doors"] + door("a", "h", ats))))[0] == "pass", ats
    # a door on the wall of two other rooms, a door point
    assert one("DOOR", 3, mdict(dict(base, doors=base["doors"] + door("a", "h", [(3, 2.5), (3, 3.5)])))) == (
        "fail", [{"kind": "not_on_shared_wall", "room": "a", "from": "h"}])
    assert one("DOOR", 3, mdict(dict(base, doors=base["doors"] + door("a", "h", [(1.3, 2)])))) == (
        "fail", [{"kind": "not_on_a_side", "room": "a", "from": "h"}])
    # an inferred door point is judged as DOOR 1 judges it (E12's door check): at the end of its wall it fails
    inf = mdict(dict(base, doors=base["doors"] + door("a", "h", [(0.5, 2)], origin="inferred")))
    st, items = one("DOOR", 3, inf)
    assert st == "fail" and items == [{"kind": "point", "room": "a", "from": "h"}]
    assert one("DOOR", 3, mdict(dict(base, doors=base["doors"] + door("a", "h", [(1.5, 2)], origin="inferred"))))[0] == "pass"


def test_s1_regions_and_parse(toy):
    assert one("S1", 2, toy) == ("pass", [])
    cut = mdict(FX.CUT, brief_of(4, 3))
    assert one("S1", 2, cut) == ("fail", [{"room": "a", "value": 2, "param": 1}])
    assert cut["rooms"][0]["components"] == 1 and cut["rooms"][0]["plan2_checks"]["regions"] == 2
    # without plan2_checks the regions of a plan without free walls are its cells' components; with a free wall they are
    # not computable (the toy has one)
    for plan, want in ((FX.L_OPEN, "pass"), (FX.TOY, "not_computable")):
        bare = mdict(plan)
        for r in bare["rooms"]:
            r.pop("plan2_checks")
        assert one("S1", 2, bare)[0] == want, plan
    assert one("parse", 2, toy) == ("pass", [])
    bad = mdict(dict(FX.TOY, legend=dict(FX.TOY["legend"], k="Pantry")))
    assert one("parse", 2, bad)[0] == "fail"


def test_listed_sides_where_they_may_not_lie_make_the_plan_malformed():
    brief = brief_of()
    on_outline = dict(FX.TOY, open=FX.TOY["open"] + [{"rooms": ["a", "b"], "at": [6, 1.5]}])
    probs = TL.list_problems(brief, on_outline)
    assert probs == ["open 3 lies on the apartment's outline: a room line lies between two rooms"]
    twice = dict(FX.TOY, walls=FX.TOY["walls"] + [{"room": "a", "at": [2, 2.5]}])
    assert TL.list_problems(brief, twice)[-1] == "the side at [2, 2.5] is listed twice: open 1 and free wall 2"
    assert TL.list_problems(brief, FX.TOY) == [] and TL.list_problems(brief, {k: FX.TOY[k] for k in ("grid", "legend", "doors")}) == []


# ── the design rules ──

def test_r8_on_the_graph(toy):
    assert one("R8", 5, toy) == ("pass", [])
    # the bedroom is entered through the children's room: reached, but not through the hall, living room or studio
    plan = {"grid": ["aaabbb", "aaabbb", "hhhhhh", "hhhhhh"], "legend": {"a": "Bedroom", "b": "Children", "h": "Corridor"},
            "doors": door("h", "entrance", [(0.5, 0), (1.5, 0)]) + door("b", "h", [(3.5, 2), (4.5, 2)]) + door("a", "b", [(3, 2.5), (3, 3.5)])}
    assert one("R8", 5, mdict(plan)) == ("fail", [{"kind": "entered_from_non_hub", "room": "a", "from": "b"}])
    assert one("REACH", 1, mdict(plan)) == ("pass", [])
    into_bed = {"grid": ["hhhhhh", "hhhhhh", "bbbbbb", "bbbbbb"], "legend": {"b": "Bedroom", "h": "Corridor"},
                "doors": door("b", "entrance", [(0.5, 0), (1.5, 0)]) + door("h", "b", [(0.5, 2), (1.5, 2)])}
    assert one("R8", 5, mdict(into_bed)) == ("fail", [{"kind": "entrance_not_hub", "room": "b"}])


def test_r13_one_way_into_every_room(toy):
    assert one("R13", 2, toy) == ("pass", [])
    loop = dict(FX.TOY, doors=FX.TOY["doors"] + door("b", "a", [(4.5, 2), (5.5, 2)]))
    st, items = one("R13", 2, mdict(loop))
    assert st == "fail" and items == [{"kind": "second_way", "room": "b", "rooms": ["a", "b"], "by": "door"}]
    # several doors per room are no app check: the plan with the loop is valid without the line
    assert R.compile_ruleset(RS.resolve(TL.model_ruleset(BASE))).evaluate(mdict(loop))["valid"] == "pass"


def test_door_width(toy):
    assert one("DOORW", 1, toy) == ("pass", [])
    st, items = one("DOORW", 1, mdict(FX.DOORS_123))
    assert st == "fail"
    assert sorted((i["room"], i["from"], i["value"]) for i in items) == [("a", "h", 1), ("a", "h", 1), ("b", "a", 1), ("b", "h", 3)]


def test_opening_width_and_the_wall_left(toy):
    assert one("OPENW", 1, toy) == ("pass", [])
    # an L of 2 and 1 sides is one opening, 2 sides wide
    assert one("OPENW", 1, mdict(FX.L_OPEN)) == ("pass", [])
    narrow = dict(FX.TOY, open=[{"rooms": ["a", "k"], "at": [2, 2.5]}])
    assert one("OPENW", 1, mdict(narrow)) == ("fail", [{"kind": "narrow_opening", "room": "a", "rooms": ["a", "k"], "value": 1, "param": 2}])
    # the wall left beside the L opening is 1 side: it passes the default of 1 side, not 2
    assert one("STUB", 1, mdict(FX.L_OPEN)) == ("pass", [])
    assert one("STUB", 1, mdict(FX.L_OPEN), {"min_sides": 2}) == (
        "fail", [{"kind": "short_wall", "room": "k", "rooms": ["k", "l"], "value": 1, "param": 2}])


def test_free_wall_passage(toy):
    # the toy's free wall hangs from the facade 1 cell from the bedroom's wall
    assert one("FREE", 1, toy) == ("fail", [{"room": "a", "value": 1, "param": 2}])
    free = mdict(FX.FREE, brief_of(8, 6))
    assert free["rooms"][0]["plan2_checks"]["free_wall_gap_grids"] == 1
    assert [(w["sides"], w["gap_grids"], w["free_ends"]) for w in free["rooms"][0]["plan2_checks"]["free_walls"]] == [(3, 1, 2), (4, 2, 4), (1, 1, 1)]
    island = dict(FX.FREE, walls=[e for e in FX.FREE["walls"] if e["at"] in ([2.5, 3], [3.5, 3], [3, 2.5], [3, 3.5])])
    assert one("FREE", 1, mdict(island, brief_of(8, 6))) == ("pass", [])
    # a plan without free walls: not applicable, so it passes
    assert one("FREE", 1, mdict(FX.L_OPEN)) == ("pass", [])


def _kitchen_plan(kind: str) -> dict:
    """7 x 8 cells: a kitchen 4 x 3 (1.875 m wide) without a facade above the living room; `kind` open: an Open kitchen
    of an older plan (lifted: its boundary with the living room open, 4 grids straight), closed: a Kitchen with a room
    line of 2 sides."""
    grid = ["kkkkllll", "kkkkllll", "kkkkllll", "llllllll", "llllllll", "hhhhbbbb", "hhhhbbbb"]
    doors = door("h", "entrance", [(0.5, 0), (1.5, 0)]) + door("l", "h", [(0.5, 2), (1.5, 2)]) + door("b", "h", [(4, 0.5), (4, 1.5)])
    if kind == "open":
        return {"grid": grid, "legend": {"k": "Open kitchen", "l": "Living room", "h": "Corridor", "b": "Bedroom"}, "doors": doors}
    return {"grid": grid, "legend": {"k": "Kitchen", "l": "Living room", "h": "Corridor", "b": "Bedroom"}, "doors": doors,
            "open": [{"rooms": ["k", "l"], "at": [0.5, 4]}, {"rooms": ["k", "l"], "at": [1.5, 4]}]}


def test_an_open_kitchen_is_judged_by_the_definition():
    brief = brief_of(8, 7, north_facade_from=4)
    op, cl = mdict(_kitchen_plan("open"), brief), mdict(_kitchen_plan("closed"), brief)
    kind = lambda m: {r["char"]: r["plan2"]["kitchen_kind"] for r in m["rooms"] if r["plan2"]["type"] == "Kitchen"}   # noqa: E731
    assert kind(op) == {"k": "open"} and kind(cl) == {"k": "closed"}
    # an open kitchen needs no window and 1.875 m of width; a closed one is a kitchen (the bedroom, 1.25 m wide, fails R3
    # in both)
    k_items = lambda st_items: [i for i in st_items[1] if i["room"] == "k"]   # noqa: E731
    assert one("R7", 2, op) == ("pass", []) and k_items(one("R3", 2, op)) == []
    assert one("R7", 2, cl) == ("fail", [{"room": "k", "value": 0, "param": 2}])
    assert k_items(one("R3", 2, cl)) == [{"room": "k", "value": 3, "param": 4}]
    # the elongation limit leaves an open kitchen out
    assert one("R6", 2, op) == ("pass", [])
    # without the plan2 fields the judged type is not computable (never a pass)
    bare = copy.deepcopy(op)
    for r in bare["rooms"]:
        r.pop("plan2")
    assert one("R7", 2, bare)[0] == "not_computable"


def test_the_rules_inside_the_walls(toy):
    """AP49 and AP50: R2 3, R3 3, R6 3 and FREE 2 read the room inside the walls; the tools add R2 3, R3 3 and FREE 2 with
    the numbers of R2 1, R3 2 and FREE 1 less the wall allowance of the panel (0.15 m: 14.68 m2 for 16, 3.76 grid steps
    for 4, 1.76 for 2), R6 3 with the ratio of R6 2."""
    pm = TL.PANEL_M
    assert one("R2", 3, toy, panel=pm) == ("fail", [{"room": "a", "value": 2.585, "param": 14.68}, {"room": "b", "value": 1.21, "param": 9.04},
                                                    {"room": "k", "value": 1.2925, "param": 5.28}])
    assert one("R2", 1, toy)[1][0]["value"] == 3.125                            # the same living room on the centre lines
    # the hall, 2 grids wide, passes R3 2 and, with the allowance, R3 3 (1.76 grids between its walls against 1.76); with
    # the numbers as written (a panel of 0, H127) it failed; the living room's free wall leaves a neck of 0.88 grid under
    # its free end
    assert one("R3", 3, toy, panel=pm) == ("fail", [{"room": "a", "value": 0.88, "param": 3.76}, {"room": "b", "value": 1.76, "param": 3.76},
                                                    {"room": "k", "value": 1.76, "param": 3.76}])
    assert "h" not in {i["room"] for i in one("R3", 2, toy)[1]}
    assert {"room": "h", "value": 1.76, "param": 2} in one("R3", 3, toy, panel=0.0)[1]
    assert one("R6", 3, toy, panel=pm) == one("R6", 3, toy) == ("pass", [])
    assert one("FREE", 2, toy, panel=pm) == ("fail", [{"room": "a", "value": 0.88, "param": 1.76}])
    free = mdict(FX.FREE, brief_of(8, 6))
    assert one("R2", 3, free, panel=pm) == ("pass", [])                         # 16.74 m2 inside the walls and around the free walls
    assert one("FREE", 2, free, panel=pm) == ("fail", [{"room": "l", "value": 0.76, "param": 1.76}]) and one("FREE", 1, free)[1][0]["value"] == 1
    # an open kitchen (judged type, 3 grids) 3 grids deep with one walled side: 2.88 grids, which passes as R3 2 does; a
    # closed kitchen whose opening steps half a panel from its wall: 2.76 grids, the step no neck, short of 3.76 as 3 of 4
    brief = brief_of(8, 7, north_facade_from=4)
    op, cl = mdict(_kitchen_plan("open"), brief), mdict(_kitchen_plan("closed"), brief)
    k = lambda res: [i for i in res[1] if i["room"] == "k"]   # noqa: E731
    assert k(one("R3", 3, op, panel=pm)) == [] and k(one("R3", 2, op)) == []
    assert k(one("R3", 3, op, panel=0.0)) == [{"room": "k", "value": 2.88, "param": 3}]
    assert k(one("R3", 3, cl, panel=pm)) == [{"room": "k", "value": 2.76, "param": 3.76}]
    assert one("R6", 3, op, panel=pm) == ("pass", [])
    # R2 3 by the judged type: the open kitchen is held to the open kitchen's 5.26 m2, the closed one to the kitchen's 5.28
    assert k(one("R2", 3, op, panel=pm)) == [{"room": "k", "value": 4.365, "param": 5.26}]
    assert k(one("R2", 3, cl, panel=pm)) == [{"room": "k", "value": 4.141875, "param": 5.28}]


def test_furniture_on_furn2(toy):
    assert one("F60", 2, toy) == ("pass", [])
    assert one("F60", 2, mdict(FX.TOY, score=50.0))[0] == "fail"
    assert one("F60", 2, mdict(FX.TOY, complete=False))[0] == "fail"
    rs = {"ruleset": "t", "rules": [RS.library_rule("REACH", 1), RS.library_rule("D1a", 2)], "valid": ["REACH"], "gate": ["D1a"]}
    c = R.compile_ruleset(rs)
    assert c.evaluate(copy.deepcopy(toy))["gate"] == "pass"
    assert c.evaluate(mdict(FX.TOY, score=89.0))["gate"] == "fail"


# ── the ticks ──

# the design files as every studio project holds them (the master of 2026-11-21, before IN27 to IN29 changed the master's
# lines): the rules the ticks add are pinned on them (H187)
OLD_FORM = Path(__file__).resolve().parents[1] / "integration" / "floorplan_fakes" / "design_old_form"


def _files(edit: dict) -> dict:
    files = copy.deepcopy(DF.load(OLD_FORM))
    for x in files["criteria"]:
        if x["id"] in edit:
            x["ticked"] = edit[x["id"]]
    return files


def _added(rs: dict) -> set:
    return {(a["rule"], a["version"]) for o in rs.get("overlays") or [] for a in o["overlay"]["add"]}


def test_the_ticks_add_the_rules_less_the_wall_allowance():
    """AP50: the tools add R2 3, R3 3 and FREE 2 with the panel of the rule set (`tools.panel_of`): the rule set records
    the converted numbers and the centre-line ones beside them; base-2026-10-21 (a panel of 0) adds R2 1, R3 2 and FREE 1
    as written, and its resolved rule set does not change."""
    rs = TL.effective_ruleset(DF.load(DF.master_dir()))
    add = {(a["rule"], a["version"]): a for o in rs["overlays"] for a in o["overlay"]["add"]}
    assert {k for k, a in add.items() if "panel_m" in a} == {("R2", 3), ("R3", 3), ("FREE", 2)}
    assert all(add[k]["panel_m"] == TL.PANEL_M == TL.panel_of(BASE) for k in (("R2", 3), ("R3", 3), ("FREE", 2)))
    by = {r["rule"]: r for r in rs["rules"]}
    assert by["R3"]["param"]["by_room_type"] == {"Bathroom": 2.76, "Bedroom": 3.76, "Children": 3.76, "Corridor": 1.76, "Kitchen": 3.76,
                                                 "Living room": 3.76, "Open kitchen": 2.76, "Studio": 3.76, "WC": 1.76}
    assert by["R2"]["param"]["by_room_type"] == {"Bathroom": 3.42, "Bedroom": 9.04, "Children": 7.16, "Corridor": 0.71, "Kitchen": 5.28,
                                                 "Living room": 14.68, "Open kitchen": 5.26, "Studio": 14.68, "WC": 2.47}
    assert by["FREE"]["param"] == 1.76 and by["R6"]["param"] == 2.5
    for k in ("R2", "R3", "FREE"):
        al = by[k]["allowance"]
        assert al["panel_m"] == TL.PANEL_M and al["centre_lines"] == RS.library_rule(k, {"R2": 3, "R3": 3, "FREE": 2}[k])["param"], k
    old = TL.effective_ruleset(DF.load(DF.master_dir()), BEFORE)
    assert not any("panel_m" in a for o in old["overlays"] for a in o["overlay"]["add"])
    ob = {r["rule"]: r for r in old["rules"]}
    assert ob["R2"]["param"] == RS.library_rule("R2", 1)["param"] and ob["R3"]["param"] == RS.library_rule("R3", 2)["param"]
    assert RS.ruleset_hash(RS.resolve(BEFORE)) == "4a81bb58a47bed5edf348638c5fd8df93289e083517af2c1e6cea86336304f7f"


def test_the_ticks_switch_the_design_rules_on_and_off():
    master = DF.load(OLD_FORM)
    assert not DF.is_ticked(master, "criteria", "one-door-per-room") and not DF.is_ticked(master, "criteria", "wall-beside-opening")
    rs = TL.effective_ruleset(master)
    assert rs["ruleset"].startswith(BASE + "+") and rs["root"] == BASE
    assert _added(rs) == {("R1", 2), ("R2", 3), ("R3", 3), ("R4'", 1), ("R6", 3), ("R7", 2), ("R8", 5), ("R11", 1), ("DOORW", 1),
                          ("OPENW", 1), ("FREE", 2), ("F60", 2)}
    assert set(rs["valid"]) == set(TL.APP_CHECKS) | {r for r, _v in _added(rs)} and rs["gate"] == ["D1a"]
    assert RS.registered(rs["ruleset"]) is not None
    # one door per room ticked: R13 2 joins; the wall left ticked: STUB 1 joins; the door width unticked: DOORW leaves
    on = TL.effective_ruleset(_files({"one-door-per-room": True, "wall-beside-opening": True, "interior-door-form": False}))
    assert _added(on) - _added(rs) == {("R13", 2), ("STUB", 1)} and _added(rs) - _added(on) == {("DOORW", 1)}
    # the same ticks give the same rule set (id and hash); a run without criteria.md reads the master copy's ticks
    assert TL.effective_ruleset(copy.deepcopy(master))["ruleset"] == rs["ruleset"]
    assert TL.effective_ruleset({"missing": ["criteria.md"], "criteria": []})["ruleset"] == TL.effective_ruleset(DF.load(DF.master_dir()))["ruleset"]
    # the verdict follows: a plan with a second way into a room is valid until the line is ticked
    loop = mdict(dict(FX.TOY, doors=FX.TOY["doors"] + door("b", "a", [(4.5, 2), (5.5, 2)])))
    base_only = {k: v for k, v in RS.resolve(TL.model_ruleset(BASE)).items()}
    with_r13 = RS.apply_overlay(base_only, {"overlay": "ticks", "base": BASE, "add": [{"rule": "R13", "version": 2, "in": "valid"}]})
    assert R.compile_ruleset(base_only).evaluate(copy.deepcopy(loop))["valid"] == "pass"
    assert R.compile_ruleset(with_r13).evaluate(copy.deepcopy(loop))["valid"] == "fail"


def test_plan2_checks_on_the_model():
    pc = TL.plan2_checks(FX.TOY)
    # inside the walls (AP49): ahead of its free end the wall leaves 1 grid less half a panel to the wall of the hall
    assert pc["rooms"]["a"] == {"regions": 1, "n_free_walls": 1, "free_wall_gap_grids": 1, "free_wall_gap_clear_grids": 0.88,
                                "free_walls": [{"sides": 1, "gap_grids": 1, "gap_clear_grids": 0.88, "free_ends": 1, "a": [4, 3], "b": [4, 4]}]}
    assert pc["apartment"] == {"free_wall_gap_grids": 1, "free_wall_gap_clear_grids": 0.88, "n_free_wall_chains": 1,
                               "rooms_in_several_regions": [], "panel_m": 0.15}
    # a panel of 0: the passage on the grid
    assert TL.plan2_checks(FX.TOY, 0)["rooms"]["a"]["free_wall_gap_clear_grids"] == 1
    cut = TL.plan2_checks(FX.CUT)
    assert cut["rooms"]["a"]["regions"] == 2 and cut["apartment"]["rooms_in_several_regions"] == ["a"]
    assert cut["rooms"]["a"]["free_walls"][0]["free_ends"] == 0
    # a plan without free walls: one region per room, no gap
    assert all(r["free_wall_gap_grids"] is None and r["regions"] == 1 for r in TL.plan2_checks(P.lift(FX.J27))["rooms"].values())


# ── zones (decision DP24) with room lines and free-standing walls ──

def test_zones_take_their_room_lines_and_free_walls_out():
    """A zone cell is taken out of the apartment the checker sees, with the room lines on its sides and the free walls in
    it; a room line into the zone enters it like a door, as wide as its sides."""
    from stc import config
    from stc.floorplan import zones as Z
    zt = Z.load(Path(__file__).resolve().parents[1] / "integration" / "zones_fixtures" / "zones.md")
    plan = dict(FX.TOY, legend=dict(FX.TOY["legend"], k="Loggia"), walls=[{"room": "k", "at": [1, 3.5]}, {"room": "a", "at": [4, 3.5]}])
    z = Z.prepare(brief_of(), plan, zt)
    assert sorted(z["zones"]) == ["k"]
    assert "open" not in z["masked"] and z["masked"]["walls"] == [{"room": "a", "at": [4, 3.5]}]
    assert z["plan"]["walls"] == [{"room": "a", "at": [4, 3.5]}] and "k" not in z["plan"]["legend"]
    (j,) = z["judged"]
    assert j["parts"]["entry"] == {"verdict": "met", "why": "entered from 'a' (Living room, 1.25 m open)"}
    # the tools measure the rest of the plan: the room lines into the zone are gone, the free wall in the living room stays
    assert TL.list_problems(brief_of(), plan, zt) == []
