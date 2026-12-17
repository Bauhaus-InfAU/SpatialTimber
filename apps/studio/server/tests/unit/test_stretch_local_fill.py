"""The local edits in the fill's stretched step (`parametric`, `stc.floorplan.stretch_local`): a list carries the rows of
the second pass after its whole-band rows, in the server's process and in a pool process alike; a whole-band row's id
is what it was; a local row is built with its block and says so in its source and its sentence; Floor's count never
reads a local row; the switch turns the pass off."""
from __future__ import annotations

import hashlib
import json
import time

import pytest

from stc.floorplan import stretch_index as SI
from stc.floorplan import stretch_local as SL
from stc_studio import candidates as C
from stc_studio import fill as FL
from stc_studio import parametric as PM
from stc_studio import sheet as SH

DIRS = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}
# a living room A (the whole west part), a bedroom B and a bathroom C; the entrance into A on the west outline
FLAT = {"legend": {"A": "Living room", "B": "Bedroom", "C": "Bathroom"},
        "grid": ["AAAABB", "AAAABB", "AAAACC", "AAAACC"],
        "doors": [{"room": "B", "from": "A", "at": [4, 3.5]}, {"room": "C", "from": "A", "at": [4, 0.5]},
                  {"room": "A", "from": "entrance", "at": [0, 1.5]}]}
LIM = {"own_key": "test", "pool": {"flat"}}


def rect(w, h, x0=0, y0=0):
    return {(x, y) for x in range(x0, x0 + w) for y in range(y0, y0 + h)}


def shifted(cells, dx, dy):
    return {(x + dx, y + dy) for (x, y) in cells}


def brief_of(cells, typ="2r"):
    """A brief of `cells`: facade to the south, the entrance wall (a corridor) to the west, party walls else."""
    kind = {(x, y, s): ("facade" if s == "S" else "corridor" if s == "W" else "party")
            for (x, y) in cells for s, (dx, dy) in DIRS.items() if (x + dx, y + dy) not in cells}
    return SL.brief_of_sides({"id": "t", "apartment_type": typ}, set(cells), kind, {sd for sd in kind if sd[2] == "W"}, ())


def index():
    v = SI.variant(FLAT, 6, 4, 0, [{"char": ch, "type": ty} for ch, ty in FLAT["legend"].items()])
    v.update(iid="flat", apt_type="2r", furn=None)
    return {"by_key": {("2r", v["mat"]): [("flat", 0)]}, "vars": {("flat", 0): v}}


BUMP = shifted(rect(6, 4), 0, 1) | rect(4, 1)        # the living room's part of the south side pushed out by one band
NOTCH = rect(6, 4) - {(0, 0), (1, 0)}                # two cells cut from the living room's corner
WIDER = rect(7, 4)                                   # a rectangle one band wider: a whole-band match, no simplification


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    monkeypatch.delenv(PM.LOCAL_ENV, raising=False)
    PM._LISTS.clear()
    SI._GROUPS.clear()
    yield
    PM._LISTS.clear()
    SI._GROUPS.clear()


def _ids(ms):
    return [m["id"] for m in ms]


# ------------------------------------------------------------------------------------------------- the ids --

def test_a_whole_band_id_is_what_it_was():
    m = {"iid": "9b66466d4fed0123", "t": 2, "xops": [["ins", 3, 1]], "yops": []}
    bands = json.dumps({"x": m["xops"], "y": m["yops"]}, separators=(",", ":"))
    old = f"stretch:{m['iid']}:{m['t']}:{hashlib.sha256(bands.encode()).hexdigest()[:12]}"       # the rule before the local edits
    assert PM.match_id(m) == old == "stretch:9b66466d4fed0123:2:3d7b32de3d14"
    assert PM.match_id(dict(m, local=None)) == old


def test_two_local_edits_of_one_interior_and_bands_have_two_ids():
    m = {"iid": "9b66466d4fed0123", "t": 2, "xops": [["ins", 3, 1]], "yops": []}
    a = PM.match_id(dict(m, local={"kind": "add", "box": [0, 0, 3, 0], "cells": [(0, 0)]}))
    b = PM.match_id(dict(m, local={"kind": "add", "box": [0, 0, 3, 1], "cells": [(0, 0)]}))
    c = PM.match_id(dict(m, local={"kind": "cut", "box": [0, 0, 3, 0], "cells": [(0, 0)]}))
    assert len({a, b, c, PM.match_id(m)}) == 4
    assert all(x.startswith(PM.match_id(m) + ":local:") for x in (a, b, c))


# ------------------------------------------------------------------------------------------------ the lists --

def test_local_rows_rank_after_every_whole_band_row():
    rows = [{"iid": "l", "t": 0, "certainty": "pending", "pending": ["furniture", "edited room"], "src_furn": 0.99,
             "local": {"kind": "add", "cells": [(0, 0)] * 2, "box": [0, 0, 1, 0]}},
            {"iid": "w", "t": 0, "certainty": "pending", "pending": ["furniture", "width"], "src_furn": 0.1},
            {"iid": "s", "t": 0, "certainty": "pending", "pending": ["furniture", "edited room"], "src_furn": 0.5,
             "local": {"kind": "cut", "cells": [(0, 0)], "box": [0, 0, 0, 0]}},
            {"iid": "f", "t": 0, "certainty": "furniture pending", "pending": ["furniture"], "src_furn": 0.2},
            {"iid": "c", "t": 0, "certainty": "certain", "pending": [], "src_furn": 0.0}]
    assert [m["iid"] for m in sorted(rows, key=PM._order)] == ["c", "f", "w", "s", "l"]       # the smaller block first


def test_the_list_of_a_bumped_outline_gets_its_local_row():
    ix = index()
    ms, why, _tc = PM._match_one(ix, "ix", LIM, brief_of(BUMP))
    assert len(ms) == 1 and ms[0]["local"]["kind"] == "add" and ms[0]["source"] == "stretched"
    assert ms[0]["certainty"] == "pending" and ms[0]["pending"][:2] == ["furniture", "edited room"]
    assert ms[0]["id"] == PM.match_id(ms[0]) and ":local:" in ms[0]["id"]
    assert PM.LOCAL_FAILED not in why


def test_the_switch_turns_the_pass_off_and_the_lists_are_kept_apart(monkeypatch):
    ix = index()
    on = PM._match_one(ix, "ix", LIM, brief_of(BUMP))[0]
    monkeypatch.setenv(PM.LOCAL_ENV, "0")
    off, why, _tc = PM._match_one(ix, "ix", LIM, brief_of(BUMP))
    assert len(on) == 1 and off == [] and not any(k.startswith("local") for k in why)
    monkeypatch.delenv(PM.LOCAL_ENV)
    assert _ids(PM._match_one(ix, "ix", LIM, brief_of(BUMP))[0]) == _ids(on)


def test_a_rectangle_is_listed_as_before_and_the_pass_is_never_run(monkeypatch):
    ix = index()
    monkeypatch.setenv(PM.LOCAL_ENV, "0")
    off = PM._match_one(ix, "ix", LIM, brief_of(WIDER))
    monkeypatch.delenv(PM.LOCAL_ENV)
    PM._LISTS.clear()
    monkeypatch.setattr(SL, "second_pass", lambda *a, **k: pytest.fail("no second pass for a rectangle"))
    on = PM._match_one(ix, "ix", LIM, brief_of(WIDER))
    assert len(on[0]) == 1 and "local" not in on[0][0]
    assert repr(on[:2]) == repr(off[:2])                 # the rows, their ids and order, the reasons
    assert on[0][0]["id"] == "stretch:flat:0:" + hashlib.sha256(
        json.dumps({"x": on[0][0]["xops"], "y": on[0][0]["yops"]}, separators=(",", ":")).encode()).hexdigest()[:12]


def test_floors_question_never_runs_the_pass(monkeypatch):
    monkeypatch.setattr(SL, "second_pass", lambda *a, **k: pytest.fail("no second pass for Floor's count"))
    assert PM._match_one(index(), "ix", LIM, brief_of(BUMP), stop=1)[0] == []


# ------------------------------------------------------------------------------------------ the pool process --

def _saved(tmp_path):
    ix = index()
    f = tmp_path / "ix.pkl"
    SI.save(ix, f)
    SI._GROUPS.clear()
    return ix, str(SI.groups_dir(f))


def test_a_pool_process_loads_the_simpler_patterns_groups_and_lists_what_the_server_lists(tmp_path):
    ix, gd = _saved(tmp_path)
    for cells in (BUMP, NOTCH, WIDER):
        b = brief_of(cells)
        here, why_here, tc = PM._match_one(ix, "ix", LIM, b)
        (tid, there, why_there), = PM._wtargets((gd, LIM, [(7, "2r", b, None)], True))
        assert tid == 7 and _ids(there) == _ids(here) and why_there == why_here
        assert [m.get("local") for m in there] == [m.get("local") for m in here]
        if cells is not WIDER:                           # the target's own pattern has no group: only the simpler one's
            assert len(there) == 1 and there[0]["local"]
            assert SI.load_group(gd, ("2r", tc["red"][0])) is None
            assert PM.simpler_keys(tc, "2r") and all(SI.load_group(gd, gk) for gk in PM.simpler_keys(tc, "2r")[:1])


def test_a_pool_process_without_the_switch_lists_whole_bands_only(tmp_path):
    _ix, gd = _saved(tmp_path)
    b = brief_of(BUMP)
    assert PM._wtargets((gd, LIM, [(0, "2r", b, None)]))[0][1] == []              # a job of before: three parts
    assert PM._wtargets((gd, LIM, [(0, "2r", b, None)], False))[0][1] == []
    assert PM._wtargets((gd, LIM, [(0, "2r", b, 1)], True))[0][1] == []           # with a stop: never
    assert len(PM._wtargets((gd, LIM, [(0, "2r", b, None)], True))[0][1]) == 1


def test_a_group_that_cannot_be_read_is_said_not_swallowed(tmp_path):
    """The group file of the simpler pattern is gone: the whole-band list stands and the reason is in `why`; the fill's
    log names it (`_local_note`). Never an empty list of local rows without a word."""
    import pickle
    from pathlib import Path
    _ix, gd = _saved(tmp_path)
    names = pickle.loads((Path(gd) / "groups.pkl").read_bytes())
    for nm in names.values():
        (Path(gd) / nm).unlink()
    (_tid, ms, why), = PM._wtargets((gd, LIM, [(0, "2r", brief_of(BUMP), None)], True))
    assert ms == [] and "FileNotFoundError" in why[PM.LOCAL_FAILED]
    res = {"stretched": {"ran": False}}
    PM._LISTS[("k",)] = (ms, why)
    orig = PM._ready
    try:
        PM._ready = lambda p, brief, **k: (ms, why)
        PM._local_note(res, None, {})
    finally:
        PM._ready = orig
    assert "FileNotFoundError" in res["stretched"]["local_error"]


def test_a_pattern_without_an_interior_is_a_reason_not_a_failure(tmp_path):
    _ix, gd = _saved(tmp_path)
    (_tid, ms, why), = PM._wtargets((gd, LIM, [(0, "3r", brief_of(BUMP, "3r"), None)], True))
    assert ms == [] and PM.LOCAL_FAILED not in why
    assert why.get("local: no interior on the simpler pattern", 0) >= 1


# -------------------------------------------------------------------------------------------------- the plan --

def test_a_local_row_is_built_with_its_block_and_says_so(monkeypatch):
    ix = index()
    monkeypatch.setitem(PM._IX, "ix", ix)
    b = brief_of(BUMP)
    m = PM._match_one(ix, "ix", LIM, b)[0][0]
    x = PM.plan_of(None, b, m)
    assert x["plan"]["grid"] == ["AAAABB", "AAAABB", "AAAACC", "AAAACC", "AAAA##"]
    assert x["id"] == m["id"] and x["fit"] == "stretched"
    src = x["source"]
    assert (src["kind"], src["fit"], src["drawing"], src["certainty"]) == ("stretched", "stretched", "flat", "pending")
    assert src["local"] == {"kind": "add", "room": "A", "room_type": "Living room", "cells": 4, "box": [0, 0, 3, 0]}
    assert src["design"] == "stretched from archive interior flat, living room extended by 4 cells"
    assert x["plan"]["adapted_from"] == 'archive:flat:id+stretch:{"x":[],"y":[]}+local:add:[0,0,3,0]'
    assert src["entrance"] == "the design's own entrance"
    json.dumps(x)                                        # a placement is written into the job's files
    cut = PM.plan_of(None, brief_of(NOTCH), PM._match_one(ix, "ix", LIM, brief_of(NOTCH))[0][0])
    assert cut["plan"]["grid"] == ["AAAABB", "AAAABB", "AAAACC", "##AACC"]
    assert cut["source"]["local"]["kind"] == "cut" and cut["source"]["local"]["cells"] == 2


def test_a_whole_band_row_is_built_as_before(monkeypatch):
    ix = index()
    monkeypatch.setitem(PM._IX, "ix", ix)
    b = brief_of(WIDER)
    m = PM._match_one(ix, "ix", LIM, b)[0][0]
    x = PM.plan_of(None, b, m)
    assert "local" not in x["source"] and x["source"]["design"] == "stretched from archive interior flat"
    assert x["plan"]["adapted_from"] == "archive:flat:id+stretch:" + json.dumps({"x": m["xops"], "y": m["yops"]}, separators=(",", ":"))
    assert sorted(x["source"]) == sorted(["kind", "fit", "drawing", "design", "sym", "stretched_from", "mirror", "bands",
                                          "certainty", "pending", "entrance"])


# --------------------------------------------------------------------------------------------- the sentences --

def _cand(**src):
    return {"plan": {"grid": []}, "source": dict({"kind": "stretched", "fit": "stretched", "drawing": "9b66466d4fed0123", "mirror": "id"}, **src)}


def test_the_sentence_of_a_plan_names_the_local_edit():
    lo = {"kind": "add", "room": "A", "room_type": "Living room", "cells": 12, "box": [0, 0, 3, 2]}
    say = lambda c, letter: FL._layout_of(c, {"id": "b"}, "J1", letter, "F3")["concept"]   # noqa: E731
    assert say(_cand(local=lo), "A") == \
        "Stretched from archive interior 9b66466d4fed, living room extended by 12 cells, and placed by the fill F3."
    assert say(_cand(local=dict(lo, kind="cut", cells=8, room_type="Bedroom")), "B") == \
        "Stretched from archive interior 9b66466d4fed, bedroom cut back by 8 cells, and offered as an option by the fill F3."
    assert say(_cand(local=dict(lo, cells=1), mirror="mx"), "A") == \
        "Stretched from archive interior 9b66466d4fed, mirrored, living room extended by 1 cell, and placed by the fill F3."
    # without a local edit: the sentences of before, letter for letter
    assert say(_cand(), "A") == "Stretched from archive interior 9b66466d4fed and placed by the fill F3."
    assert say(_cand(mirror="my"), "B") == "Stretched from archive interior 9b66466d4fed, mirrored and offered as an option by the fill F3."


def test_the_sheet_line_names_the_local_edit():
    lo = {"kind": "cut", "room_type": "Living room", "cells": 8}
    bands = {"x": [["ins", 1, 1]], "y": []}
    assert SH.source_line({"kind": "stretched", "drawing": "9b66466d4fed0123", "bands": bands}) == \
        "Stretched from the archive: interior 9b66466d4fed, 1 band of 0.625 m, checked in full before placing."
    assert SH.source_line({"kind": "stretched", "drawing": "9b66466d4fed0123", "bands": bands, "local": lo}) == \
        "Stretched from the archive: interior 9b66466d4fed, 1 band of 0.625 m, living room cut back by 8 cells, checked in full before placing."


def test_local_words():
    assert PM.local_words(None) == "" and PM.local_words({"kind": "other"}) == ""
    assert PM.local_words({"kind": "add", "room_type": "Open kitchen", "cells": [(0, 0), (1, 0)]}) == "open kitchen extended by 2 cells"


# --------------------------------------------------------------------------------------------- Floor's count --

def test_floors_count_never_reads_a_local_row():
    loc = {"certainty": "pending", "pending": ["furniture", "edited room"], "local": {"kind": "add"}}
    furn = {"certainty": "furniture pending", "pending": ["furniture"]}
    width = {"certainty": "pending", "pending": ["furniture", "width"]}
    assert PM._verdict([loc]) == "none"                  # an apartment only a local edit could fill: as before them
    assert PM._verdict([width, loc]) == "pending" == PM._verdict([width])
    assert PM._verdict([furn, loc]) == "furniture pending" == PM._verdict([furn])
    assert PM._verdict([]) == "none"


def test_count_is_the_same_with_the_full_list_kept(monkeypatch):
    """`count` reads a kept full list when there is one: its local rows do not turn "none" into a match."""
    ix = index()
    monkeypatch.setitem(PM._IX, "ix", ix)
    monkeypatch.setitem(PM._IX, "key", "ix")
    monkeypatch.setattr(PM, "limits_of", lambda *a, **k: LIM)
    PM._COUNTS.clear()
    apts = [{"brief": brief_of(BUMP)}, {"brief": brief_of(WIDER)}]
    before = PM.count(None, apts, files={}, zones={})
    PM._COUNTS.clear()
    assert len(PM._match_one(ix, "ix", LIM, brief_of(BUMP))[0]) == 1          # the full list, with its local row, is kept
    after = PM.count(None, apts, files={}, zones={})
    PM._COUNTS.clear()
    assert before == after and before["per"][0] == "none" and before["per"][1] != "none"


# ------------------------------------------------------------------------------------------------- the step --

def _step_setup(monkeypatch, complies_at, local_from):
    judged = []
    monkeypatch.setattr(PM, "plan_of", lambda p, brief, m: {"id": m["id"], "plan": {"n": m["n"]}})
    monkeypatch.setattr(C, "stored_facts", lambda *a, **k: None)
    monkeypatch.setattr(C, "_read_facts", lambda *a, **k: None)
    monkeypatch.setattr(C, "_inputs_key", lambda files, zones, home: {})
    monkeypatch.setattr(C, "facts_key", lambda *a, **k: "k")
    monkeypatch.setattr(C, "walls_key", lambda plan: plan["n"])
    monkeypatch.setattr(C, "BATCH", 2)

    def judge(p, apt, brief, pls, files, zones, home, pool, out, seen, enough, tell, say, words):
        for x in pls:
            judged.append(x["plan"]["n"])
            out["judged"] += 1
            if x["plan"]["n"] in complies_at:
                out["complying"].append({"id": x["id"], "plan": x["plan"]})
    monkeypatch.setattr(C, "_judge", judge)
    lst = [dict({"id": f"s{n}", "n": n, "certainty": "pending", "pending": []},
                **({"local": {"kind": "add"}} if n >= local_from else {})) for n in range(6)]
    return judged, lst, {"t0": time.time(), "spent": 0.0}


def test_the_step_tries_the_local_rows_after_the_whole_bands_and_counts_them(monkeypatch):
    judged, lst, clock = _step_setup(monkeypatch, complies_at=(1, 4, 5), local_from=3)
    res = {"apartment": "F1-01", "complying": []}
    said = []
    PM._step(None, "S1", "F1-01", res, {}, lst, clock, files={}, zones={}, log=said.append)
    st = res["stretched"]
    assert judged == [0, 1, 2, 3, 4, 5] and st["complying"] == 3 and st["listed"] == 6
    assert st["local"] == {"listed": 3, "built": 3, "complying": 2}
    assert [c["fit"] for c in res["complying"]] == ["stretched"] * 3
    assert said[-1].endswith("; of these by a local edit: 3 listed, 3 built, 2 comply")


def test_the_step_stops_at_three_before_the_local_rows(monkeypatch):
    judged, lst, clock = _step_setup(monkeypatch, complies_at=(0, 1, 2, 3), local_from=4)
    res = {"apartment": "F1-01", "complying": []}
    PM._step(None, "S1", "F1-01", res, {}, lst, clock, files={}, zones={})
    assert judged == [0, 1, 2, 3] and res["stretched"]["local"] == {"listed": 2, "built": 0, "complying": 0}


def test_a_list_without_local_rows_has_the_log_of_before(monkeypatch):
    judged, lst, clock = _step_setup(monkeypatch, complies_at=(0,), local_from=99)
    res = {"apartment": "F1-01", "complying": []}
    said = []
    PM._step(None, "S1", "F1-01", res, {}, lst, clock, files={}, zones={}, log=said.append)
    assert "local" not in res["stretched"] and "local_error" not in res["stretched"]
    assert "local edit" not in said[-1] and said[-1].startswith("F1-01: stretched: 6 listed, 6 built and judged, 1 comply (")
    assert sorted(res["stretched"]) == sorted([
        "ran", "listed", "certain", "width_pending", "measured_before", "built", "build_errors", "judged", "complying",
        "complying_by_class", "failed", "not_checked", "failing", "facts", "seconds", "budget_s", "stopped", "run_spent_s",
        "run_elapsed_s", "feeder"])
