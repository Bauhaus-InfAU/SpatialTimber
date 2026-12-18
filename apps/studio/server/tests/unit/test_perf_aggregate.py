"""The aggregation of the Numbers (AP16; STEP2.md section 4, H062) on synthetic values: every rule of
`aggregate.json`, a share of the total as the ratio of sums, the worst apartment, the apartments counted apart (no
design, not fitting, not applicable, computing), lines no tool computes and an agent's values, and the scopes. No
archive, no plan is measured: the lines come from the frozen copy of the design files the tool tests read."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL
from stc_studio import perf as PF

DESIGN = Path(__file__).resolve().parents[1] / "integration" / "floorplan_fakes" / "design"
LINES = {x["id"]: x for x in DF.load(DESIGN)["measures"]}


def vals(area=50.0, na=None, **measures):
    """A values document with `net-floor-area` of `area` and the given measures (ids with - written as _)."""
    v = {"net-floor-area": {"area_m2": area, "cells": int(area / 0.390625)}}
    v.update({k.replace("_", "-"): x for k, x in measures.items()})
    return {"format": TL.VALUES_FORMAT, "values": v, "not_applicable": dict(na or {}), "not_computed": {}, "window_note": None,
            "stamp": {"id": "S"}}


def ap(apt, values=None, state="ok", design=None, why=None):
    area = ((values or {}).get("values") or {}).get("net-floor-area", {}).get("area_m2")
    return {"apartment": apt, "floor": 0, "design": design or (None if state == "no design" else f"J1/{apt}/A"), "state": state,
            "fits": state != "not fitting", "preview": False, "draft": False, "stale": False, "values": values, "area": area,
            "why": why, "where": "result" if values else None}


def items(*pairs):
    """[(apartment, measure value, area)] for `combine`."""
    return [(f"A{i}", v, a) for i, (v, a) in enumerate(pairs, 1)]


def fig(rule, **kw):
    return dict(rule=rule, label=rule, **kw)


def test_every_measure_of_the_tools_has_a_rule_and_every_rule_is_known():
    rd = PF.rules()
    assert set(rd) == set(TL.MEASURE_IDS)
    for i, r in rd.items():
        assert r["figures"], i
        for f in r["figures"]:
            assert f["rule"] in PF.RULE_WORDS, (i, f)
        if r.get("worst"):
            assert r["worst"]["is"] in ("lowest", "highest"), i


def test_sum_mean_and_lists_counted_as_their_length():
    it = items(({"n": 2, "rooms": ["a", "b"]}, 40.0), ({"n": 5, "rooms": []}, 60.0), ({"n": None, "rooms": ["c"]}, 50.0))
    assert PF.combine(fig("sum", of="n"), it)["value"] == 7
    assert PF.combine(fig("mean", of="n"), it)["value"] == 3.5
    assert PF.combine(fig("sum", of="rooms"), it)["value"] == 3
    assert PF.combine(fig("sum", of="n"), [])["value"] is None
    assert PF.combine(fig("sum", of="deep.x"), items(({"deep": {"x": 1.25}}, 1.0), ({"deep": {"x": 2}}, 1.0)))["value"] == 3.25


def test_mean_weighted_by_area():
    it = items(({"score": 80}, 30.0), ({"score": 50}, 90.0))
    assert PF.combine(fig("mean_by_area", of="score"), it)["value"] == round((80 * 30 + 50 * 90) / 120, 4)
    assert PF.combine(fig("mean", of="score"), it)["value"] == 65


def test_a_share_of_the_total_is_the_ratio_of_sums():
    rd = PF.rules()["hall-share"]
    small, big = vals(50.0, hall_share={"hall_area_m2": 5.0, "share": 0.1}), vals(100.0, hall_share={"hall_area_m2": 20.0, "share": 0.2})
    it = [("S", small["values"]["hall-share"], 50.0), ("B", big["values"]["hall-share"], 100.0)]
    a = PF.aggregate(rd, it)
    assert a["value"] == round(25 / 150, 4) and a["value"] != round((0.1 + 0.2) / 2, 4)
    assert a["rule"] == "share of the total" and a["worst"] == {"apartment": "B", "value": 0.2, "label": "highest hall share"}
    assert a["range"] == [0.1, 0.2]
    # the same as the measure taken over the two apartments at once
    assert a["value"] == round((5.0 + 20.0) / (50.0 + 100.0), 4)
    w = PF.rules()["wet-rooms-outside-wall"]
    wa = PF.aggregate(w, items(({"n_wet_rooms": 1, "with_outside_wall": 1}, 40.0), ({"n_wet_rooms": 3, "with_outside_wall": 0}, 80.0)))
    assert wa["value"] == 0.25 and wa["worst"]["apartment"] == "A2"
    iw = PF.aggregate(PF.rules()["interior-wall-length"], items(({"interior_wall_m": 10.0}, 50.0), ({"interior_wall_m": 30.0}, 100.0)))
    assert iw["value"] == round(40 / 150, 4) and iw["unit"] == "m/m²"


def test_lowest_highest_and_worst():
    it = items(({"x": 3}, 1.0), ({"x": 1}, 1.0), ({"x": 1}, 1.0), ({"x": None}, 1.0))
    lo = PF.combine(fig("lowest", of="x"), it)
    hi = PF.combine(fig("highest", of="x"), it)
    assert (lo["value"], lo["apartment"]) == (1, "A2") and (hi["value"], hi["apartment"]) == (3, "A1")
    assert PF.worst_of({"of": "x", "is": "lowest"}, it)["apartment"] == "A2"
    assert PF.worst_of({"of": "x", "is": "highest"}, it)["apartment"] == "A1"
    assert PF.worst_of({"of": "x", "is": "lowest"}, items(({"x": None}, 1.0))) is None
    rooms = items(({"a": {"type": "Bedroom", "clear_width_m": 2.5}, "b": {"type": "Living room", "clear_width_m": 3.125}}, 1.0),
                  ({"c": {"type": "Bedroom", "clear_width_m": 1.875}}, 1.0))
    assert PF.worst_of(PF.rules()["room-width"]["worst"], rooms) == {"apartment": "A2", "value": 1.875, "label": "narrowest room"}


def test_counts_per_kind_and_where():
    it = items(({"kind": "single", "ok": False, "n": 0}, 1.0), ({"kind": "through", "ok": True, "n": 2}, 1.0),
               ({"kind": "single", "ok": 0, "n": 1}, 1.0), ({"kind": "none", "ok": None, "n": None}, 1.0))
    order = ["through", "corner", "single", "none"]
    assert list(PF.combine(fig("count_per", of="kind", order=order), it)["value"].items()) == [("through", 1), ("single", 2), ("none", 1)]
    assert PF.combine(fig("count_if", of="ok", **{"is": False}), it)["value"] == 1, "0 is not false"
    assert PF.combine(fig("count_if", of="ok", **{"is": True}), it)["value"] == 1
    assert PF.combine(fig("count_if", of="n", above=0), it)["value"] == 2
    k = PF.combine(fig("count_items_per", of="kitchens", field="kind"),
                   items(({"kitchens": [{"kind": "open kitchen zone"}]}, 1.0), ({"kitchens": [{"kind": "separate kitchen"}, {"kind": "open kitchen zone"}]}, 1.0)))
    assert k["value"] == {"open kitchen zone": 2, "separate kitchen": 1}


def test_per_key_and_per_room_type():
    g1 = {"groups": {"day": {"area_m2": 20.0}, "wet": {"area_m2": 5.0}}}
    g2 = {"groups": {"day": {"area_m2": 40.0}, "wet": {"area_m2": 10.0}}}
    it = items((g1, 50.0), (g2, 100.0))
    assert PF.combine(fig("sum_per", of="groups", field="area_m2"), it)["value"] == {"day": 60, "wet": 15}
    assert PF.combine(fig("share_per", of="groups", field="area_m2", den="@area"), it)["value"] == {"day": 0.4, "wet": 0.1}
    bt = PF.combine(fig("sum_per", of="by_type"), items(({"by_type": {"Bedroom": 2, "WC": 0}}, 1.0), ({"by_type": {"Bedroom": 1, "WC": 1}}, 1.0)))
    assert bt["value"] == {"Bedroom": 3, "WC": 1}
    ra = PF.rules()["room-area"]["figures"][0]
    it2 = items(({"rooms": {"a": 10.0, "b": 12.5}, "types": {"a": "Bedroom", "b": "Bedroom"}}, 1.0),
                ({"rooms": {"x": 20.0, "y": 4.0}, "types": {"x": "Living room", "y": "Bedroom"}}, 1.0))
    assert PF.combine(ra, it2)["value"] == {"Bedroom": 26.5, "Living room": 20}
    rw = PF.rules()["room-width"]["figures"][0]
    it3 = items(({"a": {"type": "Bedroom", "clear_width_m": 2.5}, "b": {"type": "Bedroom", "clear_width_m": 3.125}}, 1.0),
                ({"c": {"type": "Bedroom", "clear_width_m": 2.0}, "d": {"type": "WC", "clear_width_m": 0.9375}}, 1.0))
    assert PF.combine(rw, it3)["value"] == {"Bedroom": 2, "WC": 0.9375}
    assert PF.combine(rw, it3)["rule"] == "narrowest per room type (worst)"


def test_every_rule_of_aggregate_json_runs_on_values_of_its_form():
    """One value of the form the tools write for every measure (as compute_measures builds them): each figure gives a value."""
    v = {"apartment-type-drawn": {"rooms": 2, "type": "2r", "briefed_type": "2r", "same_as_briefed": True},
         "net-floor-area": {"area_m2": 53.125, "cells": 136},
         "room-area": {"rooms": {"a": 6.25, "d": 21.094}, "types": {"a": "Open kitchen", "d": "Living room"}, "apartment_m2": 27.344},
         "room-width": {"a": {"type": "Open kitchen", "rectangle_m": [2.5, 2.5], "clear_width_m": 2.5, "clear_width_note": ""}},
         "room-roles": {"groups": {"day": {"rooms": ["a"], "n_rooms": 1, "area_m2": 27.3, "share": 0.5}}, "habitable": ["d"]},
         "room-count": {"by_type": {"Living room": 1}, "total": 5}, "wet-room-count": {"bathrooms": 1, "wcs": 0},
         "kitchen-kind": {"kitchens": [{"room": "a", "kind": "open kitchen zone", "area_m2": 6.25, "opens_onto": "d"}]},
         "sleeping-places": {"places": 2, "bedrooms": 1, "childrens_rooms": 0},
         "room-outside-wall": {"apartment": {"total_m": 16.25, "by_direction_m": {"N": 0.0, "E": 0.0, "S": 10.0, "W": 6.25}}, "rooms": {}},
         "door-tree": {"entrance_room": "c", "entrance_room_type": "Corridor", "rooms_without_door": []},
         "apartment-furniture-score": {"score": 81.5, "every_room_complete": True},
         "daylight-depth": {"dark_area_m2": 0.0, "dark_share": 0.0}, "hall-share": {"hall_area_m2": 9.375, "share": 0.1765},
         "zoning-paths": {"count": 0}, "walk-through-rooms": {"count": 0},
         "door-depth": {"shallowest_sleeping_room": 2, "every_sleeping_room_deeper_than_living": True},
         "window-directions": {"kind": "corner"}, "wet-rooms-outside-wall": {"n_wet_rooms": 1, "with_outside_wall": 0},
         "hall-daylight": {"hall_area_beyond_m2": 9.375, "status": "dark"}, "room-elongation": {"largest": 1.6667},
         "room-corners": {"rooms_over_4_corners": 1, "largest": 6}, "sleeping-beside-day-zone": {"count": 1},
         "north-only-rooms": {"count": 0, "living_room_among_them": False}, "interior-wall-length": {"interior_wall_m": 14.375},
         # H194
         "open-hall": {"halls": {"c": {"open_to": {"d": 1.25}, "open_m": 1.25}}, "count": 1, "open_m": 1.25},
         "day-space-shape": {"rooms": ["a", "d"], "corners": 6, "short_steps": 0, "shortest_edge_m": 1.25},
         "wall-jogs": {"count": 1, "by_offset_m": {"0.625": 1, "1.25": 0, "1.875": 0}, "places": [[5, 4]]},
         "hall-area-per-door": {"halls": {"c": {"area_m2": 7.5, "doors_and_openings": 4, "m2_per_door": 1.875}}, "largest": 1.875},
         "size-relations": {"largest_sleeping_room_to_living": 0.6, "kitchen_to_living": 0.3, "kitchen_share": 0.12, "wet_share": 0.08,
                            "living_share": 0.4}}
    for i, r in PF.rules().items():
        a = PF.aggregate(r, [("F1-01", v[i], 53.125)])
        for f in a["figures"]:
            assert f["value"] is not None, (i, f)
    assert PF.aggregate(PF.rules()["hall-share"], [("F1-01", v["hall-share"], 53.125)])["value"] == round(9.375 / 53.125, 4)


def test_apartments_without_a_design_not_fitting_or_not_applicable_are_counted_apart():
    x = LINES["net-floor-area"]
    aps = [ap("F1-01", vals(40.0)), ap("F1-02", vals(60.0)), ap("F1-03", state="no design"), ap("F1-04", state="not fitting", why="changed"),
           ap("F1-05", vals(70.0, na={"net-floor-area": "the brief lacks it"})), ap("F1-06", state="computing")]
    r = PF.line_row(x, aps, PF.rules(), {}, "S")
    assert r["status"] == "tool" and r["value"] == 100 and r["rule"] == "sum" and r["unit"] == "m²"
    assert [f["value"] for f in r["figures"]] == [100, 50]
    c = r["counts"]
    assert (c["apartments"], c["counted"], c["without_design"], c["not_fitting"], c["not_applicable"], c["computing"]) == (6, 2, 1, 1, 1, 1)
    assert c["with_design"] == 5
    assert r["note"] == ("2 of 6 apartments counted; 1 without a design; 1 design does not fit; 1 where the line does not apply; "
                         "1 computing")
    per = {e["apartment"]: e for e in r["per_apartment"]}
    assert per["F1-01"]["value"] == 40 and per["F1-01"]["from"] == "tool" and per["F1-01"]["version"] == "S"
    assert per["F1-05"]["state"] == "not applicable" and per["F1-03"]["state"] == "no design" and per["F1-04"]["why"] == "changed"
    assert r["worst"]["apartment"] == "F1-01" and r["range"] == [40, 60]
    none = PF.line_row(x, [ap("F1-03", state="no design")], PF.rules(), {}, "S")
    assert none["value"] is None and none["rule"] == "sum" and none["note"] == "0 of 1 apartment counted; 1 without a design"


def test_a_line_no_tool_computes_and_an_agents_values():
    x = DF.parse("- [x] **Storage.** The storage area in m². <!-- id: storage-area -->", "measures")[0]
    aps = [ap("F1-01", vals(40.0)), ap("F1-02", vals(60.0))]
    r = PF.line_row(x, aps, PF.rules(), {}, "S")
    assert r["status"] == "no_tool" and r["no_tool"] == "No tool computes this line" and r["value"] is None
    assert all(e["state"] == "judge" for e in r["per_apartment"]) and r["counts"]["judge"] == 2
    agents = {"J1/F1-01/A": {"storage-area": {"value": 2.5, "how": "script", "script": "scripts/storage.py", "job": "J9"}}}
    part = PF.line_row(x, aps, PF.rules(), agents, "S")
    assert part["value"] is None and part.get("from") is None, "aggregated only when every apartment has a number"
    e = part["per_apartment"][0]
    assert (e["value"], e["from"], e["how"], e["job"], e["script"]) == (2.5, "agent", "script", "J9", "scripts/storage.py")
    agents["J1/F1-02/A"] = {"storage-area": {"value": 4, "how": "judgement", "job": "J9"}}
    full = PF.line_row(x, aps, PF.rules(), agents, "S")
    assert full["from"] == "agent" and full["value"] == 3.25 and full["range"] == [2.5, 4]
    assert [f["value"] for f in full["figures"]] == [3.25, 6.5]
    words = DF.parse("- [x] A line in words without an id.", "measures")[0]
    assert PF.line_row(words, aps, PF.rules(), {}, "S")["status"] == "no_tool"


def test_a_changed_number_gives_judge_with_the_tools_value_as_a_help():
    line = LINES["daylight-depth"]
    text = re.sub(r"\*\*3\.75 m\*\*", "**4 m**", line["text"], count=1)
    x = DF.parse(f"- [x] {text} <!-- id: daylight-depth -->", "measures")[0]
    assert DF.line_status(x)[0] == "judge"
    dd = {"dark_area_m2": 1.5, "dark_share": 0.05}
    r = PF.line_row(x, [ap("F1-01", vals(40.0, daylight_depth=dd))], PF.rules(), {}, "S")
    assert r["status"] == "judge" and r["no_tool"] and r["value"] is None and "differ" in r["why"]
    assert r["help"]["value"] == 1.5 and r["help"]["label"] == "the tools' value with their own numbers"
    assert r["per_apartment"][0]["tool_value"] == 1.5
    ok = PF.line_row(line, [ap("F1-01", vals(40.0, daylight_depth=dd))], PF.rules(), {}, "S")
    assert ok["status"] == "tool" and ok["value"] == 1.5 and "help" not in ok


def test_scopes():
    apts = [{"id": "F1-01", "floor": 0}, {"id": "F1-02", "floor": 0}, {"id": "F2-01", "floor": 1}]
    assert PF.resolve_scope({"apartments": ["F2-01", "F1-01"]}, apts) == {
        "kind": "apartments", "label": "2 apartments", "apartments": ["F1-01", "F2-01"],
        "label_code": {"text": "2 apartments", "code": "perf.scope.apartments", "params": {"n": 2}}}      # (the German version, merge 4)
    assert PF.resolve_scope({"apartments": ["F1-02"]}, apts)["label"] == "F1-02"
    assert PF.resolve_scope({"floor": 2}, apts) == {"kind": "floor", "floor": 2, "label": "Floor 2", "apartments": ["F2-01"],
                                                    "label_code": {"text": "Floor 2", "code": "perf.scope.floor", "params": {"n": 2}}}
    assert PF.resolve_scope({"building": True}, apts)["apartments"] == ["F1-01", "F1-02", "F2-01"]
    for bad in (None, {}, {"apartments": []}, {"apartments": ["F9-99"]}, {"floor": 0}, {"floor": 3}, {"floor": True}, {"building": False}):
        with pytest.raises(PF.PerfError):
            PF.resolve_scope(bad, apts)


def test_view_formatting():
    assert PF.fmt(None) == "no value" and PF.fmt(2.5, "m²") == "2.5 m²" and PF.fmt({"a": 1, "b": 2.25}, "m") == "a 1, b 2.25 m"
    assert PF.fmt({}) == "none" and PF.fmt(True) == "yes"
    json.dumps(PF.rules())
