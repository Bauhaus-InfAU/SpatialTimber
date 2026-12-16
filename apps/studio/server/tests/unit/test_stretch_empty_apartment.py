"""The stretched step of the fill (`parametric._step`): an apartment with fewer than three complying layouts has its
stretched list tried until it has three, whatever the time the run has taken so far."""
from __future__ import annotations

import time

from stc_studio import candidates as C
from stc_studio import parametric as PM


def _setup(monkeypatch, complies_at):
    """Six stretched matches, none measured before; the stand-in judge calls plan number `complies_at` complying."""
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
    lst = [{"id": f"s{n}", "n": n, "certainty": "pending", "pending": []} for n in range(6)]
    clock = {"t0": time.time(), "spent": 0.0}          # a run that has just begun: the budget allows nothing
    return judged, lst, clock


def test_an_empty_apartment_is_tried_whatever_the_budget(monkeypatch):
    judged, lst, clock = _setup(monkeypatch, complies_at=())
    res = {"apartment": "F1-01", "complying": []}
    PM._step(None, "S1", "F1-01", res, {}, lst, clock, files={}, zones={})
    st = res["stretched"]
    assert judged == [0, 1, 2, 3, 4, 5] and st["stopped"] is None and st["judged"] == 6 and st["complying"] == 0, st


def test_the_list_is_tried_until_three_comply(monkeypatch):
    judged, lst, clock = _setup(monkeypatch, complies_at=(0, 2, 3, 5))
    res = {"apartment": "F1-01", "complying": [{"id": "a", "plan": {"n": 99}}]}       # one from the archive already
    PM._step(None, "S1", "F1-01", res, {}, lst, clock, files={}, zones={})
    st = res["stretched"]
    assert judged == [0, 1, 2, 3] and st["stopped"] is None and st["complying"] == 3, st      # batches of two
    assert [c.get("fit") for c in res["complying"]] == [None, "stretched", "stretched", "stretched"]


def test_the_last_apartment_waits_for_lists_not_ready(monkeypatch):
    """A run of a few seconds ends before its lists: the last apartment waits (bounded) and takes up the deferred ones."""
    lists = {}                                   # apartment -> its list, once "ready"
    waited = []
    monkeypatch.setattr(PM, "source_of", lambda p, source: "stretched")
    monkeypatch.setattr(PM, "_run_clock", lambda p, sid, _c={"t0": time.time(), "spent": 0.0, "last_rep": "B"}: _c)
    monkeypatch.setattr(C, "_pj", lambda: type("PJ", (), {"apartment_brief": staticmethod(lambda p, sid, apt: {"apt": apt})}))
    monkeypatch.setattr(PM, "ready_list", lambda p, brief, **k: lists.get(brief["apt"]))
    monkeypatch.setattr(PM, "_wait_lists", lambda p, sid, **k: waited.append(sid) or lists.update(A=[{"id": "x"}], B=[]) or True)
    ran = []
    monkeypatch.setattr(PM, "_step", lambda p, sid, apt, res, brief, lst, clock, **k: ran.append((apt, len(lst)))
                        or res.update(stretched={"ran": True}))
    monkeypatch.setattr(PM, "_to_shared", lambda *a: None)
    ra, rb = {"apartment": "A", "complying": []}, {"apartment": "B", "complying": []}
    PM.step(None, "S1", "A", ra, files={}, zones={})
    assert waited == [] and ran == [] and "not ready" in ra["stretched"]["why"]
    PM.step(None, "S1", "B", rb, files={}, zones={})
    assert waited == ["S1"] and sorted(ran) == [("A", 1), ("B", 0)], (waited, ran)
    assert ra["stretched"].get("deferred") is True
