"""The two formats of steps 3 and 4 (plan `docs/integration/PLAN_steps-3-4.md`, Task 1): a valid request and result
pass; each broken field gives exactly one problem that names the field and the unit."""
from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

from stc.structure import formats as FM

EXPORT = Path(__file__).resolve().parents[1] / "fixtures" / "T2-core" / "export.json"   # R4: the neutral test building


@pytest.fixture(scope="module")
def export() -> dict:
    d = json.loads(EXPORT.read_text(encoding="utf-8"))
    return dict(d, options=[d["options"][0]], plans=[], current=None)


def request(export) -> dict:
    fl = FM.floors_of(export)
    u0, u1 = fl[0]["units"][0]["id"], fl[1]["units"][0]["id"]
    return {
        "format": FM.REQUEST, "export": export, "stages": ["fill", "reloop", "thin"],
        "objective": "max", "tol": 0.05, "facade_walls": True, "support_exclude": True,
        "device": "auto", "threads": 4, "budget_s": {"fill": 600, "reloop": 300, "thin": 600},
        "units": [
            {"unit": u0, "storey": 0, "apartment": "F1-01", "fixed": None,
             "candidates": [{"id": "abc:id", "types": ["Living room", "Bedroom"],
                             "cells": [[-18.125, -6.25, 0], [-17.5, -6.25, 1]]},
                            {"id": "abc:mx", "types": ["Living room", "Bedroom"],
                             "cells": [[-18.125, -6.25, 1], [-17.5, -6.25, 0]]}]},
            {"unit": u1, "storey": 1, "apartment": "F2-01", "fixed": None, "candidates": []},
        ],
    }


def result() -> dict:
    m = {"max_util": 1.2, "p99_util": 0.6, "mean_util": 0.15, "overloaded_px": 3, "max_disp": 0.02, "wall_m": 500.0}
    return {
        "format": FM.RESULT,
        "engine": {"name": "stbridge", "manifest": "0" * 64, "device": "cpu", "torch": "2.8.0+cpu"},
        "stages_done": ["fill", "thin"], "timed_out": [], "seconds": {"load": 0.5, "fill": 70.0, "thin": 422.0},
        "measures": {"outline": m, "filled": m, "relooped": None, "thinned": m},
        "units": [{"unit": "f0-90", "storey": 0, "apartment": "F1-01", "chosen": "abc:id", "order": 1, "reason": None},
                  {"unit": "f0-91", "storey": 0, "apartment": "F1-02", "chosen": None, "order": None,
                   "reason": "no candidate"}],
        "storeys": [{"storey": 0,
                     "walls": [{"a": [0.0, 0.0], "b": [0.625, 0.0], "kind": "outline", "load_bearing": True, "util": 0.4},
                               {"a": [0.0, 0.0], "b": [0.0, 0.625], "kind": "interior", "load_bearing": False,
                                "util": None}],
                     "slab": [{"x": 0.0, "y": 0.0, "util": 0.22, "excluded": False}]}],
        "roof": {"slab": [{"x": 0.0, "y": 0.0, "util": 0.1, "excluded": True}]},
        "thinning": {"tol": 0.05, "pieces": 42, "pieces_all": 105, "removed_m": 93.75, "interior_m": 276.25},
        "reloop": None, "trace": [4.57, 1.31], "warnings": [],
    }


def test_constants():
    assert FM.REQUEST == "stc-structure-request@1" and FM.RESULT == "stc-structure-result@1"
    assert FM.STAGE_SETS == [["fill"], ["fill", "reloop"], ["fill", "thin"], ["fill", "reloop", "thin"], ["thin"]]
    assert len(FM.ROOM_TYPES) == 12 and len(set(FM.ROOM_TYPES)) == 12


def test_valid_request(export):
    assert FM.request_problems(request(export)) == []


def one_problem(doc, *needles):
    probs = FM.request_problems(doc)
    assert len(probs) == 1, probs
    for n in needles:
        assert n in probs[0], probs
    return probs[0]


def test_stage_list_outside_the_sets(export):
    d = request(export)
    d["stages"] = ["reloop", "thin"]
    one_problem(d, "stages")


def test_room_index_outside_types(export):
    d = request(export)
    d["units"][0]["candidates"][0]["cells"][1][2] = 2
    one_problem(d, d["units"][0]["unit"], "abc:id", "room index 2")


def test_type_name_outside_room_types(export):
    d = request(export)
    d["units"][0]["candidates"][1]["types"][1] = "Sauna"
    one_problem(d, d["units"][0]["unit"], "abc:mx", "Sauna")


def test_a_zone_type_goes_by_the_surrogates_name():
    """A plan's legend names a storage room "Storage room" (the table Room types); the surrogate's name is "Storage"."""
    assert FM.SURROGATE_NAMES == {"Storage room": "Storage"} and set(FM.SURROGATE_NAMES.values()) <= set(FM.ROOM_TYPES)
    assert not set(FM.SURROGATE_NAMES) & set(FM.ROOM_TYPES)
    types = ["Living room", "Storage room", "Loggia", "Corridor"]
    assert FM.surrogate_types(types) == ["Living room", "Storage", "Loggia", "Corridor"] and types[1] == "Storage room"
    assert FM.surrogate_types(["Sauna", 3]) == ["Sauna", 3] and FM.surrogate_types(None) is None
    c = {"id": "c1", "types": types, "cells": [[0.0, 0.0, 0], [0.625, 0.0, 1]], "walls": []}
    assert "room type 'Storage room' is not one of the twelve names" in " ".join(FM.candidate_problems(c, "apartment A"))
    assert FM.candidate_problems(dict(c, types=FM.surrogate_types(types)), "apartment A") == []


def test_thin_with_two_candidates_and_no_fixed(export):
    d = request(export)
    d["stages"] = ["thin"]
    one_problem(d, d["units"][0]["unit"], "fixed")
    d["units"][0]["fixed"] = "abc:mx"
    assert FM.request_problems(d) == []


def test_export_with_two_options(export):
    d = request(export)
    d["export"] = dict(export, options=[export["options"][0], copy.deepcopy(export["options"][0])])
    one_problem(d, "export.options", "2 options")


def test_fixed_not_among_candidates(export):
    d = request(export)
    d["units"][0]["fixed"] = "zzz:id"
    one_problem(d, d["units"][0]["unit"], "zzz:id")


def test_unit_not_on_its_storey(export):
    d = request(export)
    d["units"][1]["storey"] = 0
    one_problem(d, d["units"][1]["unit"], "storey 0")


def test_valid_result():
    assert FM.result_problems(result()) == []


def test_result_not_carrying_side_with_util():
    d = result()
    d["storeys"][0]["walls"][1]["util"] = 0.3
    probs = FM.result_problems(d)
    assert len(probs) == 1 and "does not carry" in probs[0] and "storeys[0]" in probs[0], probs


def test_result_chosen_null_without_reason():
    d = result()
    d["units"][1]["reason"] = None
    probs = FM.result_problems(d)
    assert len(probs) == 1 and "f0-91" in probs[0] and "without a reason" in probs[0], probs


def test_result_measure_of_a_stage_that_did_not_run():
    d = result()
    d["measures"]["relooped"] = d["measures"]["filled"]
    probs = FM.result_problems(d)
    assert len(probs) == 1 and "measures.relooped" in probs[0], probs


# a candidate's optional exact interior walls (plan format 2 interiors: open lines, free-standing walls)

def test_walls_valid_and_empty(export):
    d = request(export)
    d["units"][0]["candidates"][0]["walls"] = [[-17.5, -6.25, -17.5, -5.625]]
    d["units"][0]["candidates"][1]["walls"] = []
    assert FM.request_problems(d) == []


@pytest.mark.parametrize("wall,needle", [
    ([-17.5, -6.25, -17.5, -5.0], "not one grid side"),
    ([-17.125, -6.25, -17.125, -5.625], "off the 0.625 m grid"),
    ([-18.125, -6.25, -17.5, -6.25], "not strictly inside"),
])
def test_walls_bad_side(export, wall, needle):
    d = request(export)
    d["units"][0]["candidates"][0]["walls"] = [[-17.5, -6.25, -17.5, -5.625], wall]
    one_problem(d, d["units"][0]["unit"], "abc:id", needle)
