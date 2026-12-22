"""The nearest failing plan of the fill (2026-12-20; `candidates.note_near`, `nearest`, `near_lines`, `near_candidate`;
`comply.line_counts`): which of the judged plans is kept as the nearest, what is never kept, and the numbers the
check's words of a whole apartment carry. The sentences of the record exist in both languages."""
from __future__ import annotations

from stc import text as T
from stc.floorplan import compliance as CO

from stc_studio import candidates as C
from stc_studio import comply as CP
from stc_studio import fill as F


def _x(name, kind="archive", **more):
    return dict({"id": name, "plan": {"legend": {}, "grid": []}, "source": {"kind": kind}}, **more)


def _notes(monkeypatch, judged, fits=lambda plan: True):
    """`judged`: [(placement, failed keys, verdict or None)], noted in this order."""
    monkeypatch.setattr(C, "rooms_fit", lambda brief, plan: fits(plan))
    out = {}
    for x, keys, v in judged:
        C.note_near(out, {"apartment_type": "3r"}, x, keys, v, None)
    return out


def test_the_lines_counted_leave_out_what_is_no_line_and_the_furniture_that_fails_only_with_others():
    fur = CO.FURNITURE_LINES[0]
    assert C.near_lines(["not valid", "hall-area", "target not met"]) == ["hall-area"]
    # the furniture line beside another line, the furniture itself fine: no reason of its own
    assert C.near_lines(["hall-area", fur], {"furniture_fails": False}) == ["hall-area"]
    assert C.near_lines(["hall-area", fur], {"furniture_fails": True}) == ["hall-area", fur]
    # alone it stays: a plan is never counted as failing nothing
    assert C.near_lines([fur], {"furniture_fails": False}) == [fur]


def test_the_nearest_fails_the_fewest_lines_and_the_first_judged_wins_between_equals(monkeypatch):
    out = _notes(monkeypatch, [(_x("a"), ["l1", "l2", "l3"], None), (_x("b"), ["l1"], None), (_x("c"), ["l2"], None),
                               (_x("d"), ["l1", "l2"], None)])
    near = C.nearest(out["near"])
    assert near["placement"]["id"] == "b" and near["n"] == 1 and near["lines"] == ["l1"] and near["furnished"] is False
    assert out["near_seq"] == 4


def test_one_is_kept_per_source_so_that_a_source_left_out_leaves_the_nearest_of_the_others(monkeypatch):
    out = _notes(monkeypatch, [(_x("arch"), ["l1", "l2"], None), (_x("proj", "project"), ["l1"], {"furniture_fails": True})])
    assert set(out["near"]) == {"archive", "project"}
    assert C.nearest(out["near"])["placement"]["id"] == "proj"
    assert C.nearest(out["near"], ["archive"])["placement"]["id"] == "arch"
    assert C.nearest(out["near"], ["generated"]) is None
    assert C.nearest(None) is None


def test_never_a_plan_the_checker_could_not_read_one_that_lost_its_walls_or_one_with_the_wrong_rooms(monkeypatch):
    lost = _x("lost", plan_format=2)
    out = _notes(monkeypatch, [(_x("unread"), ["unreadable"], None), (lost, ["l1"], None),
                               (_x("rooms", plan={"wrong": True}), ["l1"], None), (_x("ok"), ["l1", "l2"], None)],
                 fits=lambda plan: not plan.get("wrong"))
    assert C.nearest(out["near"])["placement"]["id"] == "ok"
    assert _notes(monkeypatch, [(_x("unread"), ["unreadable"], None)]).get("near") is None


def test_a_plan_that_fails_by_no_line_of_its_own_counts_as_one(monkeypatch):
    out = _notes(monkeypatch, [(_x("a"), ["not valid"], None), (_x("b"), ["l1", "l2"], None)])
    near = C.nearest(out["near"])
    assert near["placement"]["id"] == "a" and near["n"] == 1 and near["lines"] == []


def test_the_numbers_of_the_checks_words_for_a_whole_apartment():
    assert CP.line_counts("a WC is missing (the table Room types asks for one)") == [{"name": "WC", "measured": 0, "limit": 1, "unit": "count"}]
    assert CP.line_counts("zones: 0 loggia zone(s) where the table asks for 1; 3 storage room zone(s) where the table asks for 1 to 2") == [
        {"name": "Loggia", "measured": 0, "limit": 1, "unit": "count"}, {"name": "Storage room", "measured": 3, "limit": 2, "unit": "count"}]
    assert CP.line_counts("living area 111.87 m² is above 105 m²") == [{"name": None, "measured": 111.87, "limit": 105, "unit": "m²"}]
    assert CP.line_counts("the hall is too long") == [] and CP.line_counts(None) == []


def test_the_sentences_of_the_record_are_coded_in_both_languages():
    for n, names in ((1, "F1-04"), (3, "F1-04, F1-09, F3-01")):
        en = f"{n} apartment{' has' if n == 1 else 's have'} no complying interior and got the nearest one, which does not comply: {names}"
        assert T.say("fill.warn.fallback", {"n": n, "names": names}, "en") == en
        assert names in T.say("fill.warn.fallback", {"n": n, "names": names}, "de")
    assert T.say("plan.concept.fallback", {}, "en") == F.FALLBACK_CONCEPT
    assert T.say("fill.msg.done.not_complying", {"k": 4}, "en") == "4 of them with an interior that does not comply"
    for code in ("fill.warn.fallback", "fill.msg.done.not_complying", "job.summary.fill.fallback", "plan.concept.fallback"):
        de = T.say(code, {"n": 2, "k": 2, "names": "F1-04"}, "de")
        assert "erfüll" in de and "regelkonform" not in de, code


def _fallback(monkeypatch, searched, own_judged):
    """`fill._fallback_step` for one apartment: `searched`, the nearest plan the search kept (or None), and
    `own_judged`, what the interiors of its own shape that fail on their own shape come to when judged here.
    Returns (the candidate placed or None, how often the own-shape failures were placed)."""
    calls = []

    class Pj:
        @staticmethod
        def apartment_brief(p, sid, apt):
            return {"id": apt, "apartment_type": "3r"}

    def judge(p, apt, brief, pls, files, zones, home, pool, out, *rest):
        if own_judged is not None:
            out["near"] = {"archive": own_judged}

    monkeypatch.setattr(F, "_pj", lambda: Pj)
    monkeypatch.setattr(C, "own_failing", lambda p, brief, own: calls.append(brief["id"]) or [_x("own")])
    monkeypatch.setattr(C, "_judge", judge)
    monkeypatch.setattr(C, "near_measured", lambda *a, **k: True)
    monkeypatch.setattr(C, "near_candidate", lambda rec, brief: {"id": rec["placement"]["id"]})
    cands = {"A": {"complying": [], "near": {"archive": searched} if searched else {}, "own_shape": {"own_fails": 1}}}
    got = F._fallback_step(None, "S1", ["A"], cands, None, None, {}, None)
    return (got.get("A") or {}).get("candidate"), len(calls)


def _rec(name, lines, seq=1):
    return {"placement": _x(name), "n": len(lines), "lines": lines, "keys": lines, "seq": seq, "furnished": True}


def test_an_interior_of_the_own_shape_that_fails_by_less_takes_the_place_of_the_searchs_nearest(monkeypatch):
    # 2026-12-21: the search kept a plan of another shape that lacks its loggia and storage room; the apartment's own
    # interior fails on its own shape by the furniture alone, so it was left out of the search. It is the nearer one
    fur = CO.FURNITURE_LINES[0]
    assert _fallback(monkeypatch, _rec("lacks", [C.PROGRAMME_LINE]), _rec("own", [fur])) == ("own", 1)
    assert _fallback(monkeypatch, _rec("two", ["hall-area", "min-room-width"]), _rec("own", [fur])) == ("own", 1)
    # as before: nothing kept by the search, the own-shape failures are all there is
    assert _fallback(monkeypatch, None, _rec("own", [fur])) == ("own", 1)
    # the search's plan stays where the own one is no nearer (as far, or farther), and where none of them can be placed
    assert _fallback(monkeypatch, _rec("lacks", [C.PROGRAMME_LINE]), _rec("own", [C.PROGRAMME_LINE])) == ("lacks", 1)
    assert _fallback(monkeypatch, _rec("lacks", [C.PROGRAMME_LINE]), _rec("own", ["hall-area", "min-room-width"])) == ("lacks", 1)
    assert _fallback(monkeypatch, _rec("lacks", [C.PROGRAMME_LINE]), None) == ("lacks", 1)
    # a nearest plan that cannot be beaten (one line, the whole programme): the own-shape failures are not placed at all
    assert _fallback(monkeypatch, _rec("table", [fur]), _rec("own", [fur])) == ("table", 0)
