"""The criteria of the mixers (T028, H364; IN132), without the studio: the interior criteria in the structure search's
total (a criterion at 100 ends at the best value among the layouts tried, the stand-in engine through the worker),
the request's new keys checked, Floor's criteria from the outlines, an interior's costs, and the sources filter."""
from __future__ import annotations

import copy
import sys
from pathlib import Path

import pytest

from stc_studio import fill_search as FS
from stc_studio import floor_criteria as FC
from stc_studio import interior_measures as IM
from stc.structure import formats as FM

sys.path.insert(0, str(Path(__file__).parent))
from test_fill_search import SR, _search_req, chosen, run_worker  # noqa: E402


# ------------------------------------------------------------------------------------- the search's total --

def _bare(wm, mvals, floors=None, first_meas=None):
    s = object.__new__(SR.Search)
    s.ws, s.wst, s.wm, s.mvals, s.mfloor = 0.0, 0.0, wm, mvals, floors or {}
    s.first = {"layout": {}, "shafts": 0, "raw": (1.0, 1.0), "meas": first_meas or {}}
    return s


def test_an_interior_criterion_is_the_mean_cost_over_the_first_layouts_value():
    mv = {"A|1": {"dark": 0.4}, "A|2": {"dark": 0.1}, "B|1": {"dark": 0.2}, "B|2": {}}
    s = _bare({"dark": 1.0}, mv, {"dark": 0.02}, {"dark": 0.3})
    assert s.mvalue({"A": "1", "B": "1"}, "dark") == pytest.approx(0.3)
    assert s.mvalue({"A": "2", "B": "2"}, "dark") == pytest.approx(0.1), "an unknown cost is left out of the mean"
    assert s.mvalue({"A": "9"}, "dark") is None
    assert s.total(0, (1.0, 1.0), layout={"A": "1", "B": "1"}) == pytest.approx(1.0), "the first layout scores 1"
    assert s.total(0, (1.0, 1.0), layout={"A": "2", "B": "1"}) == pytest.approx(0.15 / 0.3)
    # a layout whose value is not known counts as the first layout's
    assert s.total(0, (1.0, 1.0), layout={"A": "9"}) == pytest.approx(1.0)
    # with explicit weights (the other starts' ends) no interior criterion weighs
    assert s.total(0, (1.0, 1.0), w=(0.0, 1.0), layout={"A": "2", "B": "1"}) == pytest.approx(1.0)
    # the floor: a first layout at 0 divides by the criterion's smallest first value, not by 0
    z = _bare({"dark": 1.0}, mv, {"dark": 0.02}, {"dark": 0.0})
    assert z.total(0, (1.0, 1.0), layout={"A": "2", "B": "1"}) == pytest.approx(0.15 / 0.02)


def test_the_request_keys_of_h364_are_checked():
    req = _search_req(50)
    ok = copy.deepcopy(req)
    ok["search"].update(weights={"shafts": 30, "stability": 30, "dark": 40}, floors={"dark": 0.02},
                        measures={"a|x": {"dark": 0.1, "furnish": None}})
    assert FM.request_problems(ok) == []
    for key, bad in (("weights", {"shafts": 30, "stability": 30}), ("weights", {"dark": 120, "shafts": -20}), ("weights", {}),
                     ("measures", {"no bar": {"dark": 0.1}}), ("measures", {"a|x": {"dark": "dim"}}),
                     ("floors", {"dark": 0}), ("floors", [0.1])):
        b = copy.deepcopy(req)
        b["search"][key] = bad
        assert any(f"search.{key}" in p for p in FM.request_problems(b)), (key, bad)


def _with_measures(req, weights, cost):
    req["search"]["weights"] = weights
    req["search"]["floors"] = {k: 0.02 for k in weights if k not in ("shafts", "stability")}
    req["search"]["measures"] = {f"{u['apartment']}|{c['id']}": {"dark": cost(u, c)} for u in req["units"] for c in u["candidates"]}
    return req


def test_a_criterion_at_100_ends_at_the_best_value_among_the_layouts_tried(tmp_path):
    # every apartment's cheapest candidate by a made-up dark share; the stand-in's own first choice is never the cheapest
    def cost(u, c):
        return 0.05 if c["id"] == "split:y" else 0.5 + 0.01 * (len(c["id"]) % 7)
    req = _with_measures(_search_req(50), {"dark": 100}, cost)
    doc, _d = run_worker(tmp_path, req, "dark100")
    assert FM.result_problems(doc) == []
    s = doc["search"]
    assert s["weights"] == {"shafts": 0, "stability": 0, "dark": 100}
    ch = chosen(doc)
    best = {u["apartment"]: min(cost(u, c) for c in u["candidates"]) for u in req["units"] if u["candidates"]}
    got = {a: cost(next(u for u in req["units"] if u["apartment"] == a), next(c for u in req["units"] if u["apartment"] == a for c in u["candidates"] if c["id"] == ch[a]))
           for a in best if ch.get(a)}
    assert got == best, {a: (got.get(a), best[a]) for a in best if got.get(a) != best[a]}
    assert s["final"]["measures"]["dark"] == pytest.approx(sum(best.values()) / len(best), abs=1e-4)
    assert s["final"]["measures"]["dark"] <= s["first"]["measures"]["dark"]
    assert all("measures" in x for x in s["starts"])
    assert min(x["measures"]["dark"] for x in s["starts"]) == pytest.approx(s["final"]["measures"]["dark"], abs=1e-4)


def test_without_interior_criteria_the_search_is_as_before(tmp_path):
    a, _ = run_worker(tmp_path, _search_req(100), "plain")
    b, _ = run_worker(tmp_path, _with_measures(_search_req(100), {"shafts": 100, "stability": 0}, lambda u, c: 0.3), "weights")
    assert chosen(a) == chosen(b) and a["search"]["final"] == b["search"]["final"]
    assert "measures" not in b["search"]["final"]


# ------------------------------------------------------------------------------------- Floor's outlines --

def _brief(kind_sides, typ="3r", length=8):
    return {"apartment_type": typ, "grid_m": 0.625,
            "edges": [{"kind": k, "side": sd, "from": 0, "to": length} for k, sd in kind_sides]}


def test_floor_criteria_from_the_outlines():
    # 3 rooms need 7.5 m; 8 squares = 5 m of facade on one side
    assert FC.facade_of(_brief([("facade", "N")])) == pytest.approx(5 / 7.5, abs=1e-4)
    assert FC.facade_of(_brief([("facade", "N"), ("facade", "S")])) == 1.0, "at most 1"
    assert FC.facade_of(_brief([("facade", "N")], typ="studio")) == 1.0, "a type whose rooms are not known counts 1"
    assert FC.two_sided_of(_brief([("facade", "N"), ("facade", "E")])) is True
    assert FC.two_sided_of(_brief([("facade", "N"), ("party", "E")])) is False
    sq = lambda x, y, w, h: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]  # noqa: E731
    doc = {"building": {"contours": [sq(0, 0, 20, 10)], "cores": [sq(0, 0, 2, 5)]}}
    opt = {"floors": [{"corridors": [sq(2, 4, 18, 2)]}, {"corridors": [{"points": [{"x": 2, "y": 4}, {"x": 20, "y": 4}, {"x": 20, "y": 6}, {"x": 2, "y": 6}]}]}]}
    c = FC.circulation_of(doc, opt)
    assert c == {"share": round((36 * 2 + 10 * 2) / 400, 4), "corridor_m2": 72.0, "core_m2": 20.0, "gross_m2": 400.0}
    assert FC.circulation_of(doc, {"floors": []}) is None
    m = FC.more(doc, opt, [{"brief": _brief([("facade", "N")])}, {"brief": _brief([("facade", "N"), ("facade", "W")])}])
    assert m["facade"] == pytest.approx((5 / 7.5 + 1) / 2, abs=1e-4) and m["two_sided"] == 0.5 and m["circulation"] == c
    assert FC.more({}, {}, [])["facade"] is None


# ------------------------------------------------------------------------------------- an interior's costs --

def test_an_interiors_cost_per_criterion():
    facts = {"meas": {"m": {"apartment": {"furn2": {"score": 82.5}}}}}
    vals = {"daylight-depth": {"dark_share": 0.12}, "wet-rooms-outside-wall": {"n_wet_rooms": 2, "share": 0.5},
            "window-directions": {"kind": "single"}, "hall-share": {"share": 0.08}, "zoning-paths": {"count": 1},
            "room-corners": {"rooms_over_4_corners": 2}}
    assert IM.cost_of("furnish", vals, facts) == pytest.approx(17.5)
    assert IM.cost_of("furnish", vals, None) is None
    assert IM.cost_of("dark", vals, facts) == 0.12
    assert IM.cost_of("wet", vals, facts) == 0.5
    assert IM.cost_of("wet", {"wet-rooms-outside-wall": {"n_wet_rooms": 0}}, None) == 0.0
    assert IM.cost_of("vent", vals, None) == 1.0
    assert IM.cost_of("vent", {"window-directions": {"kind": "through"}}, None) == 0.0
    assert IM.cost_of("hall", vals, None) == 0.08
    assert IM.cost_of("zones", vals, None) == 1
    assert IM.cost_of("corners", vals, None) == 2
    assert IM.cost_of("dark", {}, None) is None and IM.cost_of("north", vals, facts) is None


# ------------------------------------------------------------------------------------- the sources --

def test_the_sources_filter_takes_out_the_candidates_of_an_unticked_source():
    def cands():
        return {"A": {"complying": [{"id": "1"}, {"id": "2", "source": {"kind": "stretched"}}, {"id": "3", "source": {"kind": "project"}}]},
                "B": {"complying": [{"id": "4", "source": {"kind": "archive"}}]}}
    c = cands()
    assert FS.keep_sources(c, ["archive", "stretched", "project"]) == {} and len(c["A"]["complying"]) == 3
    c = cands()
    assert FS.keep_sources(c, ["archive"]) == {"A": 2}
    assert [x["id"] for x in c["A"]["complying"]] == ["1"] and c["A"]["sources_out"] == 2 and "sources_out" not in c["B"]
    c = cands()
    assert FS.keep_sources(c, ["stretched", "project"]) == {"A": 1, "B": 1}
    assert [x["id"] for x in c["A"]["complying"]] == ["2", "3"] and c["B"]["complying"] == []
