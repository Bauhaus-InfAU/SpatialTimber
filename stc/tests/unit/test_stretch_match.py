"""The one call of the stretch (`stc.floorplan.stretch_match.stretch_matches`): it is `stretch_index.match` followed by
`stretch_local.second_pass`, with the whole index and with its groups loaded by key alike; `stop`; the reasons of both
parts and of the match on the simpler outlines. There is no switch: every caller gets the whole answer."""
import pickle
from pathlib import Path

import pytest

from stc.floorplan import stretch_index as SI
from stc.floorplan import stretch_local as SL
from stc.floorplan import stretch_match as SM

DIRS = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}
# a living room A (the whole west part), a bedroom B and a bathroom C; the entrance into A on the west outline
FLAT = {"legend": {"A": "Living room", "B": "Bedroom", "C": "Bathroom"},
        "grid": ["AAAABB", "AAAABB", "AAAACC", "AAAACC"],
        "doors": [{"room": "B", "from": "A", "at": [4, 3.5]}, {"room": "C", "from": "A", "at": [4, 0.5]},
                  {"room": "A", "from": "entrance", "at": [0, 1.5]}]}
# the same rooms drawn on the outline with the living room's part of the south side pushed out by one band
ELL = {"legend": FLAT["legend"],
       "grid": ["AAAABB", "AAAABB", "AAAACC", "AAAACC", "AAAA##"],
       "doors": [{"room": "B", "from": "A", "at": [4, 4.5]}, {"room": "C", "from": "A", "at": [4, 1.5]},
                 {"room": "A", "from": "entrance", "at": [0, 2.5]}]}
ROOMS = [{"char": ch, "type": ty} for ch, ty in FLAT["legend"].items()]
LIM = {"own_key": "test", "pool": {"flat", "ell"}}


def rect(w, h, x0=0, y0=0):
    return {(x, y) for x in range(x0, x0 + w) for y in range(y0, y0 + h)}


def shifted(cells, dx, dy):
    return {(x + dx, y + dy) for (x, y) in cells}


def brief_of(cells, typ="2r"):
    """A brief of `cells`: facade to the south, the entrance wall (a corridor) to the west, party walls else."""
    kind = {(x, y, s): ("facade" if s == "S" else "corridor" if s == "W" else "party")
            for (x, y) in cells for s, (dx, dy) in DIRS.items() if (x + dx, y + dy) not in cells}
    return SL.brief_of_sides({"id": "t", "apartment_type": typ}, set(cells), kind, {sd for sd in kind if sd[2] == "W"}, ())


def index(ell=True):
    """The flat on its rectangle and (`ell`) the same rooms on the bumped outline."""
    by, vs = {}, {}
    for iid, plan, h in (("flat", FLAT, 4),) + ((("ell", ELL, 5),) if ell else ()):
        v = SI.variant(plan, 6, h, 0, ROOMS)
        v.update(iid=iid, apt_type="2r", furn=None)
        by.setdefault(("2r", v["mat"]), []).append((iid, 0))
        vs[(iid, 0)] = v
    return {"by_key": by, "vars": vs}


def bump(w):
    return shifted(rect(w, 4), 0, 1) | rect(w - 2, 1)


BUMP = bump(6)                                       # the bumped outline as the second interior is drawn
BUMP7 = bump(7)                                      # one band wider: a whole-band row (ell) and a step row (flat)
NOTCH = rect(6, 4) - {(0, 0), (1, 0)}                # two cells cut from the living room's corner
WIDER = rect(7, 4)                                   # a rectangle one band wider: a whole-band row, no simpler outline
TARGETS = {"bump": BUMP, "bump7": BUMP7, "notch": NOTCH, "wider": WIDER, "flat": rect(6, 4), "far": bump(14)}


@pytest.fixture(autouse=True)
def _clean():
    SI._GROUPS.clear()
    yield
    SI._GROUPS.clear()


def _two(ix, b):
    """The two calls of before: (the whole-band rows, their reasons, the step and notch rows, their reasons)."""
    ms, w = SI.match(ix, LIM, SI.target_ctx(b), "2r", LIM["pool"])
    rows, w2 = SL.second_pass(ix, LIM, b)
    return ms, dict(w), rows, dict(w2)


def _saved(tmp_path, ix=None):
    f = tmp_path / "ix.pkl"
    SI.save(index() if ix is None else ix, f)
    SI._GROUPS.clear()
    return str(SI.groups_dir(f))


# ------------------------------------------------------------------------------------- the made-up plans --

def test_the_made_up_targets_show_both_kinds_of_row():
    ix = index()
    ms, _w, rows, _w2 = _two(ix, brief_of(BUMP7))
    assert [m["iid"] for m in ms] == ["ell"] and [m["iid"] for m in rows] == ["flat"]
    assert "local" not in ms[0] and rows[0]["local"]["kind"] == "add"
    ms, _w, rows, _w2 = _two(ix, brief_of(BUMP))
    assert ms == [] and [m["iid"] for m in rows] == ["flat"]
    ms, _w, rows, _w2 = _two(ix, brief_of(WIDER))
    assert [m["iid"] for m in ms] == ["flat"] and rows == []


# ------------------------------------------------------------------------------------------ the one call --

@pytest.mark.parametrize("name", sorted(TARGETS))
def test_the_one_call_is_the_match_followed_by_the_second_pass(name):
    ix = index()
    b = brief_of(TARGETS[name])
    ms, w, rows, w2 = _two(ix, b)
    got, why = SM.stretch_matches(ix, LIM, b)
    assert repr(got) == repr(ms + rows)                  # the rows of both, the whole bands first, each as it was
    assert {k: n for k, n in why.items() if not k.startswith("local: ")} == w
    assert {k[len(SM.STEP):]: n for k, n in why.items() if k.startswith(SM.STEP) and not k.startswith(SM.SIMPLER)} == w2


def test_the_whole_band_rows_come_first_and_are_those_of_match():
    ix = index()
    for name, cells in TARGETS.items():
        b = brief_of(cells)
        ms, w = SI.match(ix, LIM, SI.target_ctx(b), "2r", LIM["pool"])
        got, why = SM.stretch_matches(ix, LIM, b)
        assert repr(got[:len(ms)]) == repr(ms) and all(m.get("local") for m in got[len(ms):]), name
        assert all(why.get(k) == n for k, n in w.items()), name


def test_there_is_no_switch():
    import inspect
    assert list(inspect.signature(SM.stretch_matches).parameters) == [
        "ix", "lim", "brief", "apt_type", "pool", "tc", "stop", "memo", "groups"]
    assert not any(hasattr(SM, n) for n in ("STEPS_ENV", "steps_on"))


def test_a_rectangle_reads_nothing_more(monkeypatch):
    monkeypatch.setattr(SL, "run_pass", lambda *a, **k: pytest.fail("a rectangle has no simpler outline"))
    ms, why = SM.stretch_matches(index(), LIM, brief_of(WIDER))
    assert len(ms) == 1 and not any(k.startswith("local") for k in why)


def test_a_brief_without_a_shape_and_a_call_without_an_index(monkeypatch):
    with monkeypatch.context() as mp:
        mp.setattr(SI, "target_ctx", lambda brief: None)
        assert SM.stretch_matches(index(), LIM, brief_of(BUMP)) == ([], {"unreadable": 1})
    with pytest.raises(ValueError):
        SM.stretch_matches(None, LIM, brief_of(BUMP))


def test_the_parts_given_by_the_caller_are_used():
    ix = index()
    b = brief_of(BUMP7)
    tc = SI.target_ctx(b)
    full = SM.stretch_matches(ix, LIM, b)
    assert repr(SM.stretch_matches(ix, LIM, b, "2r", LIM["pool"], tc=tc, memo=SI.Memo())) == repr(full)
    assert [m["iid"] for m in SM.stretch_matches(ix, LIM, b, pool={"flat"})[0]] == ["flat"]      # the pool chooses
    assert SM.stretch_matches(ix, LIM, b, "3r")[0] == []                                         # and the type


# ------------------------------------------------------------------------------------------------- stop --

def test_stop_with_a_whole_band_row_never_runs_the_step_and_notch_part(monkeypatch):
    ix = index()
    b = brief_of(BUMP7)
    want = SI.match(ix, LIM, SI.target_ctx(b), "2r", LIM["pool"], stop=1)
    monkeypatch.setattr(SL, "run_pass", lambda *a, **k: pytest.fail("a whole-band row answers the question"))
    got = SM.stretch_matches(ix, LIM, b, stop=1)
    assert repr(got) == repr((want[0], dict(want[1]))) and [m["iid"] for m in got[0]] == ["ell"]


def test_stop_without_a_whole_band_row_asks_the_step_and_notch_part_for_one():
    ix = index()
    for cells in (BUMP, NOTCH):
        b = brief_of(cells)
        full = SM.stretch_matches(ix, LIM, b)[0]
        got = SM.stretch_matches(ix, LIM, b, stop=1)[0]
        assert len(got) == 1 and repr(got) == repr(full[:1]) and got[0]["local"]
    assert SM.stretch_matches(ix, LIM, brief_of(bump(14)), stop=1)[0] == []      # nothing reaches it: no row either way


def test_stop_returns_at_the_first_step_row_and_reads_no_more():
    """Two interiors reach the notch by a block; the full answer has both, "is there any" stops at the first."""
    ix = index(ell=False)
    v2 = dict(ix["vars"][("flat", 0)], iid="flat2")
    ix["vars"][("flat2", 0)] = v2
    ix["by_key"][("2r", v2["mat"])].append(("flat2", 0))
    lim = dict(LIM, pool={"flat", "flat2"})
    b = brief_of(NOTCH)
    full = SM.stretch_matches(ix, lim, b)[0]
    assert [m["iid"] for m in full] == ["flat", "flat2"]
    seen = []
    orig = SL.local_check
    try:
        SL.local_check = lambda v, *a, **k: (seen.append(v["iid"]), orig(v, *a, **k))[1]
        one = SM.stretch_matches(ix, lim, b, stop=1)[0]
    finally:
        SL.local_check = orig
    assert repr(one) == repr(full[:1]) and seen == ["flat"]
    assert SL.run_pass(ix, lim, b, stop=2)[0] == SL.second_pass(ix, lim, b)[0]


def test_stop_with_only_width_pending_whole_band_rows_does_not_run_the_step_part(monkeypatch):
    """Any whole-band row answers "is there any"; a step or notch row could add nothing to it."""
    b = brief_of(BUMP7)
    row = {"iid": "ell", "t": 0, "xops": [], "yops": [], "certainty": "pending", "pending": ["width"]}
    monkeypatch.setattr(SI, "match", lambda *a, **k: ([row], {}))
    monkeypatch.setattr(SL, "run_pass", lambda *a, **k: pytest.fail("there is a row"))
    assert SM.stretch_matches(index(), LIM, b, stop=1)[0] == [row]


# ------------------------------------------------------------------------------------- the index groups --

def test_the_group_keys_of_a_target():
    ix = index()
    tc = SI.target_ctx(brief_of(BUMP))
    own, flat = ("2r", tc["red"][0]), ("2r", ix["vars"][("flat", 0)]["mat"])
    assert SM.own_key(tc, "2r") == own
    assert flat in SM.simpler_keys(tc, "2r") and own not in SM.simpler_keys(tc, "2r")
    assert SM.group_keys(tc, "2r") == [own] + SM.simpler_keys(tc, "2r")
    rc = SI.target_ctx(brief_of(WIDER))
    assert SM.simpler_keys(rc, "2r") == [] and SM.group_keys(rc, "2r") == [("2r", rc["red"][0])]


@pytest.mark.parametrize("name", sorted(TARGETS))
def test_the_groups_folder_gives_what_the_whole_index_gives(name, tmp_path):
    ix = index()
    gd = _saved(tmp_path, ix)
    b = brief_of(TARGETS[name])
    for kw in ({}, {"stop": 1}, {"stop": 3}):
        here = SM.stretch_matches(ix, LIM, b, **kw)
        there = SM.stretch_matches(None, LIM, b, groups=gd, **kw)
        assert repr(there) == repr(here), kw


def test_a_loader_is_asked_for_the_groups_by_their_keys(tmp_path):
    ix = index()
    gd = _saved(tmp_path, ix)
    asked = []

    def load(gks):
        asked.append(list(gks))
        return SM.index_of_groups(gd, gks)
    b = brief_of(BUMP7)
    tc = SI.target_ctx(b)
    assert repr(SM.stretch_matches(None, LIM, b, groups=load)) == repr(SM.stretch_matches(ix, LIM, b))
    assert asked == [[SM.own_key(tc, "2r")], SM.simpler_keys(tc, "2r")]      # the own pattern's, then the simpler ones'
    asked.clear()
    SM.stretch_matches(None, LIM, b, groups=load, stop=1)                    # a whole-band row: the simpler ones never
    SM.stretch_matches(None, LIM, brief_of(WIDER), groups=load)              # a rectangle: it has none
    assert all(len(a) == 1 for a in asked) and len(asked) == 2


def test_a_partial_index_holds_only_the_groups_asked_for(tmp_path):
    ix = index()
    gd = _saved(tmp_path, ix)
    flat = ("2r", ix["vars"][("flat", 0)]["mat"])
    part = SM.index_of_groups(gd, [flat, ("2r", "no such pattern")])
    assert list(part["by_key"]) == [flat] and list(part["vars"]) == [("flat", 0)]


# ------------------------------------------------------------------------------------------- the reasons --

def test_the_reasons_of_the_match_on_the_simpler_outline_are_kept():
    """The simpler pattern has an interior, but it does not reach the simpler outline (too far): `second_pass` says
    nothing; the one call keeps the inner reason, told apart by its prefix."""
    ix = index(ell=False)
    b = brief_of(bump(14))
    rows, w2 = SL.second_pass(ix, LIM, b)
    assert rows == [] and "stretch over 3.75 m" not in " ".join(w2)
    ms, why = SM.stretch_matches(ix, LIM, b)
    assert ms == [] and why.get(SM.SIMPLER + "stretch over 3.75 m", 0) >= 1
    assert SL.second_pass(ix, LIM, b) == (rows, w2)      # and `second_pass` is what it was


def test_a_pattern_without_an_interior_is_a_reason():
    ms, why = SM.stretch_matches(index(), LIM, brief_of(BUMP, "3r"), "3r")
    assert ms == [] and why.get(SM.STEP + "no interior on the simpler pattern", 0) >= 1 and SM.FAILED not in why


def test_a_step_part_that_raises_leaves_the_whole_band_rows_and_says_so(tmp_path, monkeypatch):
    ix = index()
    b = brief_of(BUMP7)
    monkeypatch.setattr(SL, "run_pass", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("broken")))
    ms, why = SM.stretch_matches(ix, LIM, b)
    assert [m["iid"] for m in ms] == ["ell"] and why[SM.FAILED] == "RuntimeError: broken"
    monkeypatch.undo()
    gd = _saved(tmp_path, ix)                            # a group file of a simpler pattern that is gone
    names = pickle.loads((Path(gd) / "groups.pkl").read_bytes())
    (Path(gd) / names[("2r", ix["vars"][("flat", 0)]["mat"])]).unlink()
    ms, why = SM.stretch_matches(None, LIM, b, groups=gd)
    assert [m["iid"] for m in ms] == ["ell"] and "FileNotFoundError" in why[SM.FAILED]


def test_the_two_calls_of_before_are_not_changed_by_the_one_call():
    ix = index()
    b = brief_of(BUMP7)
    before = repr(_two(ix, b))
    SM.stretch_matches(ix, LIM, b)
    SM.stretch_matches(ix, LIM, b, stop=1)
    assert repr(_two(ix, b)) == before
