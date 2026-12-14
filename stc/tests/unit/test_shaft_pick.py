"""H349 (T026): the shaft pick chooses among placements the Furnisher ranks as equally good, never one that changes the
furniture verdict, and is off by default. A fake Furnisher stands in for the CLI: each room's placement is its rank of
the room's single step, and `own_of` counts the shafts from the ranks."""
from __future__ import annotations

import json

import pytest

from stc.evals.measures import furnsets as FS
from stc.floorplan import shaft_pick as SP


def step(name, rank, count, x=0.0):
    pts = [[x, 0], [x + 0.6, 0], [x + 0.6, 0.6], [x, 0.6]]
    return {"furnitureName": name, "optionCount": count, "selectedIndex": rank,
            "geometry": [{"closed": True, "points": pts}]}


def room(name, piece, rank, count, score=100):
    return {"name": name, "score": score, "steps": [step(piece, rank, count, x=float(rank))], "warnings": []}


class Fake:
    """Kitchen: 3 placements, all scored 100. Bathroom: 2 placements, the second scored 80 (worse). Living room: 1."""

    def __init__(self, scores=None):
        self.calls = []
        self.scores = scores or {"Kitchen": [100, 100, 100], "Bathroom": [100, 80]}

    def room_answer(self, r, k):
        n = {"Kitchen": 3, "Bathroom": 2}.get(r["name"], 1)
        piece = {"Kitchen": "Kitchen", "Bathroom": "Toilet"}.get(r["name"], "Sofa")
        sc = self.scores.get(r["name"], [100])[min(k, n - 1)]
        return room(r["name"], piece, min(k, n - 1), n, sc)

    def __call__(self, req):
        self.calls.append(json.loads(json.dumps(req)))
        sel = req.get("selections") or []
        return {"aptType": 2, "rooms": [self.room_answer(r, (sel[i][0] if i < len(sel) and sel[i] else 0))
                                        for i, r in enumerate(req["rooms"])]}


REQ = {"rooms": [{"name": "Living room"}, {"name": "Kitchen"}, {"name": "Bathroom"}], "doors": [], "aptType": 2}


def own_by_ranks(need):
    """own_of: shafts from the ranks (kitchen rank, bathroom rank) through `need`, the run the kitchen's rank."""
    def own_of(raw):
        ks = {rm["name"]: rm["steps"][0]["selectedIndex"] for rm in raw["rooms"]}
        return need(ks["Kitchen"], ks["Bathroom"]), float(ks["Kitchen"])
    return own_of


def test_in136_on_by_default_with_a_3_m_kitchen_cap(monkeypatch):
    monkeypatch.delenv(SP.ENV, raising=False)
    assert SP.ENABLED is True and SP.enabled() is True and SP.MAX_KITCHEN_RUN == 3.0
    monkeypatch.setenv(SP.ENV, "0")
    assert SP.enabled() is False


def test_one_shaft_already_no_call():
    fk = Fake()
    raw = fk(REQ)
    fk.calls.clear()
    out, note = SP.pick(REQ, raw, own_by_ranks(lambda k, b: 1), fk)
    assert out is raw and fk.calls == [] and note["why"] == "one shaft or none already"


def test_kitchen_moved_to_the_shared_shaft():
    fk = Fake()
    raw = fk(REQ)
    # kitchen rank 2 shares the bathroom's shaft; rank 1 too but with the longer run (here the rank stands for the run)
    out, note = SP.pick(REQ, raw, own_by_ranks(lambda k, b: 1 if k in (1, 2) else 2), fk)
    assert note["own_before"] == 2 and note["own_after"] == 1 and note["changed"] == ["Kitchen"]
    assert note["selections"] == [[], [1], []]          # the shorter run of the two that need one shaft
    assert out["rooms"][1]["steps"][0]["selectedIndex"] == 1
    assert [rm["score"] for rm in out["rooms"]] == [rm["score"] for rm in raw["rooms"]]
    assert fk.calls[-1]["selections"] == [[], [1], []]


def test_worse_placement_never_taken():
    fk = Fake()
    raw = fk(REQ)
    # only the bathroom's second placement (score 80) would save the shaft: not taken
    out, note = SP.pick(REQ, raw, own_by_ranks(lambda k, b: 1 if b == 1 else 2), fk)
    assert out is raw and note["own_after"] == 2 and note["changed"] == []


def test_more_shafts_never_taken():
    fk = Fake()
    raw = fk(REQ)
    out, note = SP.pick(REQ, raw, own_by_ranks(lambda k, b: 2 if k == 0 else 3), fk)
    assert out is raw and note["why"] == "no placement as good needs fewer shafts"


def test_final_answer_must_match_the_rooms_chosen():
    fk = Fake()
    raw = fk(REQ)

    def odd(req):
        a = fk(req)
        if len(req["rooms"]) == 3 and req.get("selections"):
            a["rooms"][1]["score"] = 99          # the apartment's answer differs from the room's: keep the old one
        return a
    out, note = SP.pick(REQ, raw, own_by_ranks(lambda k, b: 1 if k == 2 else 2), odd)
    assert out is raw and note["changed"] == [] and "differs" in note["why"]


def test_furnish_cli_passes_the_ranks(monkeypatch):
    seen = {}

    class P:
        stdout = "{}"
        stderr = ""

    def run(args, input=None, **kw):
        seen["req"] = json.loads(input)
        return P()
    monkeypatch.setattr(FS.subprocess, "run", run)
    FS.furnish_cli("cli.cjs", {"rooms": [], "doors": [], "aptType": 1, "selections": [[1]], "selectionMode": "flat", "x": 1})
    assert seen["req"] == {"rooms": [], "doors": [], "aptType": 1, "selections": [[1]], "selectionMode": "flat"}
    FS.furnish_cli("cli.cjs", {"rooms": [], "doors": [], "aptType": 1})
    assert seen["req"] == {"rooms": [], "doors": [], "aptType": 1}


def test_kitchen_pipe_cap(monkeypatch):
    fk = Fake()
    raw = fk(REQ)

    def own_of(raw):
        k = {rm["name"]: rm["steps"][0]["selectedIndex"] for rm in raw["rooms"]}["Kitchen"]
        return (1 if k else 2), float(k), [0.5, 3.8, 2.4][k]     # rank 1: the shorter total, but a 3.8 m kitchen pipe
    monkeypatch.setattr(SP, "MAX_KITCHEN_RUN", None)
    _, note = SP.pick(REQ, raw, own_of, fk)
    assert note["selections"] == [[], [1], []]
    monkeypatch.setattr(SP, "MAX_KITCHEN_RUN", 2.5)
    _, note = SP.pick(REQ, raw, own_of, fk)
    assert note["selections"] == [[], [2], []]
    monkeypatch.setattr(SP, "MAX_KITCHEN_RUN", 2.0)
    out, note = SP.pick(REQ, raw, own_of, fk)
    assert out is raw and note["changed"] == []


def test_in136_the_kept_furniture_key_holds_the_shaft_pick(monkeypatch):
    # furniture kept before the pick was switched on (or with another cap) must not be served after it
    from stc.floorplan import furniture as FU
    brief, plan = {"id": "b"}, {"grid": [], "legend": {}, "doors": [], "open": [], "walls": []}
    monkeypatch.setattr(SP, "ENABLED", True)
    monkeypatch.delenv(SP.ENV, raising=False)
    on = FU.fingerprint(brief, plan)
    monkeypatch.setattr(SP, "MAX_KITCHEN_RUN", 2.5)
    assert FU.fingerprint(brief, plan) != on
    monkeypatch.setenv(SP.ENV, "0")
    off = FU.fingerprint(brief, plan)
    assert off != on
