"""The ranking's early answer (2026-12-04: Floor waited 2 minutes for 125 structure scores): `best_certain` is
true only when no pending structure run can lift another option to the best's total."""
from stc_studio.ranking import best_certain, rank, total_of


def row(i, f, shape, st):
    r = {"index": i, "her": {"combo": 0, "rank": i, "score": 0}, "furnishable": {"available": True, "share": f},
         "shape": {"value": shape}, "structure": st}
    r["total"] = total_of({"furnishable": f, "shape": shape, "structure": st.get("value")})
    return r


DONE = lambda v: {"state": "done", "value": v}  # noqa: E731
PENDING = {"state": "pending", "value": None}


def test_a_far_better_option_is_certain_before_the_rest_are_scored():
    rows = [row(0, 0.9, 0.9, DONE(0.5)), row(1, 0.2, 0.9, PENDING), row(2, 0.1, 0.8, PENDING)]
    assert best_certain(rows, rank(rows))


def test_a_pending_option_that_could_still_win_keeps_it_open():
    rows = [row(0, 0.5, 0.92, DONE(0.6)), row(1, 0.47, 0.92, PENDING)]
    assert rank(rows)[0] == 0
    assert not best_certain(rows, rank(rows))


def test_the_best_itself_pending_is_not_certain():
    rows = [row(0, 0.9, 0.9, PENDING), row(1, 0.1, 0.1, DONE(1.0))]
    assert not best_certain(rows, rank(rows))


def test_a_tie_at_the_bound_is_not_certain():
    # the pending option reaches exactly the best's total with a structure score of 1
    best = row(0, 0.5, 0.5, DONE(1.0))
    other = row(1, 0.5, 0.5, PENDING)
    assert not best_certain([best, other], rank([best, other]))


def test_nothing_pending_is_certain():
    rows = [row(0, 0.4, 0.4, DONE(0.2)), row(1, 0.5, 0.5, {"state": "not available", "value": None})]
    assert best_certain(rows, rank(rows))
