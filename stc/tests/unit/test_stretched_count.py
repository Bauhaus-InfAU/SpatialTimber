"""Furnishable with the stretched count as one call of the library (`stc.floorplan.stretched_count`, 2026-12-18: the
count moved here from the Design Studio so the Apartment Mix counts as the studio's Floor does).

- The count is what the studio's was: `verdict`, `count_targets` and `apply_count` are held to the studio's former
  functions, kept below word for word as the reference (`_former_*`), on the fixtures of the stretch's own tests.
- `count_options` asks each distinct target once and keeps its verdict; `need` asks only the named apartments.
- `furnishable_options`: counting every apartment and counting only those the archive has nothing for give the same
  share, the same rescued apartments and the same verdict per apartment; on a thread and here alike; without a count
  the archive's answer stands and says so with the sentence's code.
- `option_scores.scores`: `stretched` False is the answer as it was before (the archive alone); by default the
  stretched count is in it.
- `source` reads the saved index of a home and writes nothing unless asked to build.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path

import pytest

from stc import text as T
from stc.floorplan import option_scores as OS
from stc.floorplan import stretch_index as SI
from stc.floorplan import stretch_local as SL
from stc.floorplan import stretch_match as SM
from stc.floorplan import stretched_count as SC

DIRS = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}
# a living room A (the whole west part), a bedroom B and a bathroom C; the entrance into A on the west outline
FLAT = {"legend": {"A": "Living room", "B": "Bedroom", "C": "Bathroom"},
        "grid": ["AAAABB", "AAAABB", "AAAACC", "AAAACC"],
        "doors": [{"room": "B", "from": "A", "at": [4, 3.5]}, {"room": "C", "from": "A", "at": [4, 0.5]},
                  {"room": "A", "from": "entrance", "at": [0, 1.5]}]}
LIM = {"own_key": "test", "pool": {"flat"}}
EXPORT = Path(__file__).resolve().parents[1] / "fixtures" / "test_building" / "project" / "subdivisions" / "S1" / "export.json"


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
FAR = shifted(rect(14, 4), 0, 1) | rect(12, 1)       # too far from the flat for any stretch, with or without a block
OUTLINES = {"bump": BUMP, "far": FAR, "notch": NOTCH, "wider": WIDER}


@pytest.fixture(autouse=True)
def _clean():
    SC.forget()
    SI._GROUPS.clear()
    yield
    SC.forget()
    SI._GROUPS.clear()


@pytest.fixture()
def saved(tmp_path):
    """The fixture index saved as a server saves it: (the whole index, its groups folder)."""
    ix = index()
    f = tmp_path / "ix.pkl"
    SI.save(ix, f)
    SI._GROUPS.clear()
    return ix, str(SI.groups_dir(f))


# ------------------------------------------------------------- the studio's former functions, word for word --
# `stc_studio.parametric._verdict`, `_wcounts` and `apply_count` as they were before 2026-12-18 (commit 7e7e424)

def _former_verdict(ms) -> str:
    whole = [m for m in ms if not m.get("local")]
    if any("width" not in m["pending"] and not any(x.startswith(("check:", "not checked yet:")) for x in m["pending"]) for m in whole):
        return "certain" if any(m["certainty"] == "certain" for m in whole) else "furniture pending"
    return "pending" if ms else "none"


def _former_wcounts(job):
    gd, lim, items = job
    out = []
    for tid, ty, brief, stop in items:
        tc = SI.target_ctx(brief)
        if tc is None:
            out.append((tid, None, "none"))
            continue
        ms, _why = SM.stretch_matches(None, lim, brief, ty, lim["pool"], tc=tc, stop=stop, groups=gd)
        out.append((tid, tc["sig"], _former_verdict(ms)))
    return out


def _former_apply_count(furn: dict, apts: list, got: dict | None, maybe: float = 0.5) -> dict:
    if not furn.get("available"):
        return furn
    if got is None:
        return dict(furn, stretched={"ready": False, "why": "the stretched count was not ready: ranked on the archive alone"})
    arch = {(x["storey"], x["unit"]): x["verdict"] for x in furn.get("not_yes") or []}
    rescued = []
    for a, sv in zip(apts, got["per"]):
        if arch.get((a["storey"], a["unit"]), "yes") in ("none", "unreadable") and sv in ("certain", "furniture pending", "pending"):
            rescued.append((a["storey"], a["unit"]))
    n = furn.get("apartments") or 0
    share = (furn["yes"] + maybe * (furn["maybe"] + len(rescued))) / n if n else 0.0
    out = dict(furn, share=round(share, 4), stretched={"ready": True, "certain": got["certain"], "pending": got["pending"],
                                                      "none": got["none"], "rescued": len(rescued), "share_archive": furn.get("share")})
    imp = furn.get("impossible")
    if isinstance(imp, dict) and imp.get("apartments"):
        keep = [x for x in imp["apartments"] if (x.get("storey"), x.get("unit")) not in set(rescued)]
        out["impossible"] = dict(imp, apartments=keep, count=len(keep))
    return out


# -------------------------------------------------------------------------------------------- one target --

def test_the_verdict_is_the_studios_former_one():
    loc = {"certainty": "pending", "pending": ["furniture", "edited room"], "local": {"kind": "add"}}
    furn = {"certainty": "furniture pending", "pending": ["furniture"]}
    cert = {"certainty": "certain", "pending": []}
    width = {"certainty": "pending", "pending": ["furniture", "width"]}
    check = {"certainty": "pending", "pending": ["check:own-line"]}
    cases = [[], [loc], [width], [width, loc], [furn], [furn, loc], [cert], [cert, loc], [check], [check, furn], [width, cert, furn]]
    for ms in cases:
        assert SC.verdict(ms) == _former_verdict(ms), ms
    assert [SC.verdict(ms) for ms in cases[:7]] == ["none", "pending", "pending", "pending", "furniture pending",
                                                    "furniture pending", "certain"]


def test_count_targets_is_the_studios_former_count_with_the_reasons_beside(saved, monkeypatch):
    ix, gd = saved
    names = sorted(OUTLINES)
    real = SI.target_ctx
    monkeypatch.setattr(SI, "target_ctx", lambda b: None if b.get("no shape") else real(b))      # a brief the tools cannot read
    items = [(n, "2r", brief_of(OUTLINES[name]), 1) for n, name in enumerate(names)] + [(9, "2r", {"no shape": True}, 1)]
    former = _former_wcounts((gd, LIM, items))
    SI._GROUPS.clear()
    got = SC.count_targets((gd, LIM, items))
    assert [r[:3] for r in got] == former
    by = {names[r[0]]: r[2] for r in got[:-1]}
    assert by == {"bump": "pending", "far": "none", "notch": "pending", "wider": by["wider"]} and by["wider"] != "none"
    assert got[-1] == (9, None, "none", {"unreadable": 1})                   # a brief without a shape
    for (tid, _sig, _v, why), (_t, ty, brief, stop) in zip(got[:-1], items):
        assert why == SM.stretch_matches(ix, LIM, brief, ty, stop=stop)[1]   # the reasons of the one call at stop 1
        assert all(r["code"] for r in SM.why_codes(why)), why
    assert [r[:3] for r in SC.count_targets((ix, LIM, items))] == former     # the whole index gives the same


# --------------------------------------------------------------------------------------------- the count --

def _options(names_per_option: dict, keyed: bool = True) -> dict:
    out = {}
    for i, names in names_per_option.items():
        apts = []
        for n, name in enumerate(names):
            b = brief_of(OUTLINES[name])
            a = {"storey": 0, "unit": f"u{n}", "type": "2r", "brief": b}
            if keyed:
                a["key"] = OS.brief_key(b)
            apts.append(a)
        out[i] = {"apartments": apts}
    return out


def test_count_options_asks_each_target_once_and_keeps_it(saved, monkeypatch):
    _ix, gd = saved
    src = {"ready": True, "lim": LIM, "ixkey": "ix", "groups": gd}
    opts = _options({0: ["bump", "wider", "far"], 1: ["wider", "notch", "bump"], 2: ["far", "far"]})
    asked = []
    real = SC.count_targets
    monkeypatch.setattr(SC, "count_targets", lambda job: asked.extend(job[2]) or real(job))
    got = SC.count_options(opts, src)
    former = {b["key"]: v for (_t, _s, v), b in zip(_former_wcounts((gd, LIM, [(0, "2r", a["brief"], 1) for a in opts[0]["apartments"] + [opts[1]["apartments"][1]]])),
                                                    opts[0]["apartments"] + [opts[1]["apartments"][1]])}
    assert got["ready"] and got["computed"] == len(asked) == 4 and got["distinct"] == 4
    for i, b in opts.items():
        assert got["per"][i]["per"] == [former[a["key"]] for a in b["apartments"]]
    assert got["per"][2] == {"per": ["none", "none"], "certain": 0, "pending": 0, "none": 2, "not_ready": 0, "stretched": 0}
    assert got["per"][1]["stretched"] == 3 and got["per"][0]["none"] == 1
    assert got["why"][2][0] and all(isinstance(w, dict) for ws in got["why"].values() for w in ws)
    asked.clear()
    again = SC.count_options(opts, src)
    assert again["per"] == got["per"] and again["why"] == got["why"] and again["computed"] == 0 and asked == []
    unkeyed = SC.count_options(_options({0: ["bump", "wider", "far"]}, keyed=False), src)      # a brief without its key
    assert unkeyed["per"][0] == got["per"][0] and asked == []
    other = SC.count_options(opts, dict(src, ixkey="another index"))                           # another index: asked again
    assert other["per"] == got["per"] and other["computed"] == 4


def test_count_options_with_need_asks_only_the_named_apartments(saved, monkeypatch):
    _ix, gd = saved
    src = {"ready": True, "lim": LIM, "ixkey": "ix", "groups": gd}
    opts = _options({0: ["bump", "wider", "far"], 1: ["wider", "notch"]})
    full = SC.count_options(opts, src)
    SC.forget()
    asked = []
    real = SC.count_targets
    monkeypatch.setattr(SC, "count_targets", lambda job: asked.extend(job[2]) or real(job))
    got = SC.count_options(opts, src, need={0: [True, False, True], 1: [False, False]})
    assert got["ready"] and len(asked) == 2 == got["computed"]
    assert got["per"][0]["per"] == [full["per"][0]["per"][0], "not asked", full["per"][0]["per"][2]]
    assert got["per"][0]["not_asked"] == 1 and got["per"][1] == {"per": ["not asked"] * 2, "certain": 0, "pending": 0, "none": 0,
                                                                "not_ready": 0, "stretched": 0, "not_asked": 2}
    assert "not_asked" not in full["per"][0]


def test_a_source_that_is_not_ready_and_a_pool_that_does_not_answer(saved):
    _ix, gd = saved
    opts = _options({0: ["bump"]})
    assert SC.count_options(opts, {"ready": False, "why": SC.BUILDING}) == {"ready": False, "why": SC.BUILDING, "seconds": 0.0}
    sent = []
    late = SC.count_options(opts, {"ready": True, "lim": LIM, "ixkey": "ix", "groups": gd,
                                   "submit": lambda items, on_result: sent.append((items, on_result)) or []})
    assert late["ready"] is False and late["per"][0]["per"] == ["not ready"] and len(sent) == 1
    items, on_result = sent[0]
    on_result(SC.count_targets((gd, SC.pool_limits(LIM), items)))            # the pool answers later: kept for the next call
    assert SC.count_options(opts, {"ready": True, "lim": LIM, "ixkey": "ix", "groups": gd})["per"][0]["per"] == ["pending"]


# -------------------------------------------------------------------------------- one option's furnishable --

def test_apply_count_is_the_studios_former_one():
    apts = [{"storey": 0, "unit": u} for u in "abcd"]
    furn = {"available": True, "apartments": 4, "yes": 1, "maybe": 1, "none": 2, "share": 0.375,
            "not_yes": [{"storey": 0, "unit": "b", "type": "2r", "verdict": "maybe"}, {"storey": 0, "unit": "c", "type": "2r", "verdict": "none"},
                        {"storey": 0, "unit": "d", "type": "2r", "verdict": "unreadable"}],
            "impossible": {"count": 2, "available": True, "apartments": [{"storey": 0, "unit": "c"}, {"storey": 0, "unit": "d"}]}}
    for per in (["certain", "pending", "pending", "none"], ["none"] * 4, ["certain", "certain", "furniture pending", "pending"],
                ["not ready", "none", "certain", "not ready"]):
        got = {"per": per, "certain": per.count("certain"), "pending": per.count("pending") + per.count("furniture pending"),
               "none": per.count("none")}
        assert SC.apply_count(furn, apts, got) == _former_apply_count(furn, apts, got), per
    assert SC.apply_count(furn, apts, None) == _former_apply_count(furn, apts, None) == OS.archive_alone(furn)
    off = {"available": False, "why": "x"}
    assert SC.apply_count(off, apts, None) is off
    out = SC.apply_count(furn, apts, {"per": ["certain", "pending", "pending", "none"], "certain": 1, "pending": 2, "none": 1})
    assert out["share"] == 0.5 and out["stretched"] == {"ready": True, "certain": 1, "pending": 2, "none": 1, "rescued": 1,
                                                        "share_archive": 0.375}
    assert out["impossible"] == {"count": 1, "available": True, "apartments": [{"storey": 0, "unit": "d"}]}
    need = SC.apply_count(furn, apts, {"per": ["not asked", "not asked", "pending", "none"], "certain": 0, "pending": 1, "none": 1,
                                       "not_asked": 2})
    assert need["share"] == out["share"] and need["impossible"] == out["impossible"]
    assert need["stretched"] == {"ready": True, "certain": 0, "pending": 1, "none": 1, "rescued": 1, "share_archive": 0.375, "asked": 2}


class Lookup:
    """An archive lookup that answers by a table {brief key: verdict} (default "none")."""
    key = "lookup"
    seconds = 0.0

    def __init__(self, table: dict):
        self.table = table

    def answer(self, brief, bk=None):
        v = self.table.get(bk or OS.brief_key(brief), "none")
        return {"verdict": v, "shape": int(v == "yes"), "outline": int(v == "maybe")}


def _scene(gd):
    opts = _options({0: ["bump", "wider", "far", "notch"], 1: ["wider", "far"], 2: ["notch", "bump"]})
    key = {name: OS.brief_key(brief_of(OUTLINES[name])) for name in OUTLINES}
    lookup = Lookup({key["wider"]: "yes", key["notch"]: "maybe"})           # the archive: wider fits, notch by its outline only
    src = {"ready": True, "lim": LIM, "ixkey": "ix", "groups": gd}
    return opts, lookup, src


def test_furnishable_options_all_and_needed_and_on_a_thread(saved):
    _ix, gd = saved
    opts, lookup, src = _scene(gd)
    no_proof = lambda brief, files, key: None       # noqa: E731  (the unfit list is not this test's)
    kw = dict(files={}, lookup=lookup, proof=no_proof)
    alone = SC.furnishable_options(opts, stretched=False, **kw)
    for i, b in opts.items():
        f = OS.furnishable(b["apartments"], lookup)
        f["impossible"] = OS.impossible(b["apartments"], lookup, {}, proof=no_proof)
        assert alone["options"][i] == OS.archive_alone(f)                    # the archive alone: as before the count
    assert alone["stretched"] == {"asked": False, "ready": False, "ask": "all"}
    every = SC.furnishable_options(opts, source=lambda: src, **kw)
    counted = SC.count_options(opts, src)
    for i, b in opts.items():                                                # the studio's former recipe, step by step
        f = OS.furnishable(b["apartments"], lookup)
        f["impossible"] = OS.impossible(b["apartments"], lookup, {}, proof=no_proof)
        assert every["options"][i] == _former_apply_count(f, b["apartments"], counted["per"][i])
    f0 = every["options"][0]                                                 # bump none -> rescued, wider yes, far none, notch maybe
    assert (f0["yes"], f0["maybe"], f0["none"], f0["share"]) == (1, 1, 2, 0.5) and f0["stretched"]["rescued"] == 1
    assert f0["stretched"]["share_archive"] == 0.375
    rows = every["apartments"][0]
    assert [(r["archive"], r["verdict"], r["counts"]) for r in rows] == [("none", "pending", 0.5), ("yes", "archive", 1.0),
                                                                        ("none", "none", 0.0), ("maybe", "maybe", 0.5)]
    assert rows[1]["why"] is None and rows[3]["why"] is None and rows[0]["why"] and rows[2]["why"]
    codes = SC.why_codes(rows[2])
    assert codes and all(c["code"] and T.say(c["code"], c["params"]) == c["text"] for c in codes)
    assert SC.why_codes(rows[1]) == []
    SC.forget()
    needed = SC.furnishable_options(opts, source=lambda: src, ask="needed", **kw)
    assert needed["stretched"]["computed"] == 2 and every["stretched"]["computed"] == 4      # only bump and far are asked
    for i in opts:
        a, b = every["options"][i], needed["options"][i]
        assert {k: v for k, v in a.items() if k != "stretched"} == {k: v for k, v in b.items() if k != "stretched"}
        assert a["stretched"]["rescued"] == b["stretched"]["rescued"] == b["stretched"]["certain"] + b["stretched"]["pending"]
        assert b["stretched"]["asked"] == a["none"] and "asked" not in a["stretched"]
        assert [(r["verdict"], r["counts"], r["why"]) for r in every["apartments"][i]] == \
               [(r["verdict"], r["counts"], r["why"]) for r in needed["apartments"][i]]
    SC.forget()
    events = []
    seen = []
    threaded = SC.furnishable_options(opts, source=lambda: src, wait_s=30.0, progress=events.append,
                                      meanwhile=lambda: seen.append(len(events)), **kw)
    assert threaded["options"] == every["options"] and threaded["apartments"] == every["apartments"]
    assert [e["stage"] for e in events] == ["furnishable"] * 3 + ["stretched", "stretched done"] and seen == [3]
    assert events[0] == {"stage": "furnishable", "index": 0, "done": 1, "total": 3, "available": True, "apartments": 4, "yes": 1,
                         "maybe": 1, "none": 2, "share": 0.375, "impossible": 0}
    assert events[-1]["ready"] is True and events[-2]["wait"] == 30.0
    assert not [t for t in threading.enumerate() if t.name == SC.THREAD]


def test_without_a_count_the_archives_answer_stands_and_says_so(saved):
    _ix, gd = saved
    opts, lookup, src = _scene(gd)
    kw = dict(files={}, lookup=lookup, proof=lambda brief, files, key: None)
    alone = SC.furnishable_options(opts, stretched=False, **kw)["options"]

    def boom():
        raise RuntimeError("no index here")
    for source, why in ((lambda: {"ready": False, "why": SC.BUILDING}, SC.BUILDING), (boom, "RuntimeError: no index here")):
        got = SC.furnishable_options(opts, source=source, **kw)
        assert got["options"] == alone and got["stretched"]["ready"] is False and got["stretched"]["why"] == why
        assert [r["verdict"] for r in got["apartments"][0]] == ["none", "archive", "none", "maybe"]
        assert all(r["stretched"] is None for r in got["apartments"][0])
    said = OS.why_code(alone[0]["stretched"]["why"])
    assert said["code"] == "floor.furnishable.archive_alone" and T.say(said["code"], said["params"]) == said["text"]
    gate = threading.Event()

    def slow():
        gate.wait(10)
        return src
    late = SC.furnishable_options(opts, source=slow, wait_s=0.05, **kw)      # the count did not end in time
    assert late["options"] == alone and late["stretched"] == {"asked": True, "ready": False, "ask": "all",
                                                             "why": "the count did not end in time"}
    gate.set()
    for t in threading.enumerate():
        if t.name == SC.THREAD:
            t.join(30)
    kept = SC.furnishable_options(opts, source=lambda: src, **kw)            # the count went on: its verdicts are kept
    assert kept["stretched"]["ready"] and kept["stretched"]["computed"] == 0 and kept["options"][0]["stretched"]["rescued"] == 1
    off = SC.furnishable_options(opts, files={}, lookup=None)                # no lookup: not available, the source not asked
    assert off["options"][0]["available"] is False and off["apartments"][0] == [] and off["stretched"]["why"] == "the archive has no lookup"
    with pytest.raises(ValueError):
        SC.furnishable_options(opts, ask="some", **kw)


# ---------------------------------------------------------------------------------- option_scores.scores --

def _two_options() -> dict:
    exp = json.loads(EXPORT.read_text(encoding="utf-8"))
    o = exp["options"][0]
    return dict(exp, options=[dict(o, index=0, combo=0, rank=0), dict(o, index=1, combo=1, rank=0, score=o["score"] + 1)])


def _former_scores(doc, ix, files) -> dict:
    """`option_scores.scores` as it was before 2026-12-18 (commit 7e7e424), for a given lookup: the parts of its answer
    that do not depend on the clock."""
    from stc.floorplan import floor_criteria as FC
    briefs = OS.option_briefs(doc)
    furn = {i: OS.furnishable(b["apartments"], ix) for i, b in briefs.items()}
    for i, b in briefs.items():
        furn[i]["impossible"] = OS.impossible(b["apartments"], ix, files)
    shp = {i: OS.shape_score(b["apartments"]) for i, b in briefs.items()}
    furn = {i: OS.archive_alone(f) for i, f in furn.items()}
    rows = []
    for o in doc["options"]:
        i = o["index"]
        rows.append({"index": i, "her": {"combo": o.get("combo"), "rank": o.get("rank"), "score": o.get("score")},
                     "apartments": len(briefs[i]["apartments"]), "unassigned": briefs[i]["unassigned"],
                     "furnishable": furn[i], "shape": shp[i], "more": FC.more(doc, o, briefs[i]["apartments"])})
    for r in rows:
        f = r["furnishable"].get("share") if r["furnishable"].get("available") else None
        r["total"] = OS.total_of({"furnishable": f, "shape": r["shape"]["value"]})
    order = OS.rank(rows)
    pos = {i: n + 1 for n, i in enumerate(order)}
    for r in rows:
        r["rank"] = pos[r["index"]]
    return {"format": OS.FORMAT, "key": OS.doc_key(doc), "files": "master", "options": rows, "order": order,
            "weights": dict(OS.WEIGHTS), "maybe_counts": OS.MAYBE}


def test_scores_archive_alone_is_the_former_answer_and_the_default_carries_the_count(tmp_path, monkeypatch):
    doc = _two_options()
    briefs = OS.option_briefs(doc)
    apts = briefs[0]["apartments"]
    table = {a["key"]: ("yes" if a["type"] == "2r" else "maybe" if a["type"] == "3r" else "none") for a in apts}
    lookup = Lookup(table)
    home = tmp_path / "home"
    (home / "archive").mkdir(parents=True)
    monkeypatch.setattr(OS, "archive_lookup", lambda **k: lookup)
    former = _former_scores(doc, lookup, OS.master_files())
    old = OS.scores(doc, home=home, stretched=False)
    assert {k: old[k] for k in former} == former
    assert set(old) == set(former) | {"archive", "seconds"} and set(old["seconds"]) == {"briefs", "furnishable", "shape", "total"}
    assert all("apartment_verdicts" not in o and o["furnishable"]["stretched"]["ready"] is False for o in old["options"])
    n_none = old["options"][0]["furnishable"]["none"]
    assert n_none > 0, "the fixture needs apartments the archive has nothing for"
    # the default, while there is no stretch index for the home: the archive alone, said so, and nothing is written
    new = OS.scores(doc, home=home)
    assert [o["furnishable"] for o in new["options"]] == [o["furnishable"] for o in old["options"]] and new["order"] == old["order"]
    assert new["stretched"]["ready"] is False and new["stretched"]["why"] == SC.NOT_BUILT and not (home / "scratch").exists()
    # with a count: every second apartment the archive has nothing for has a stretched row
    none_keys = sorted({a["key"] for a in apts if table[a["key"]] == "none"})
    hit = set(none_keys[::2])
    monkeypatch.setattr(SC, "_source", lambda *a, **k: {"ready": True, "lim": LIM, "ixkey": "ix", "groups": "unused"})
    monkeypatch.setattr(SC, "count_targets", lambda job: [(tid, OS.brief_key(b), "pending" if OS.brief_key(b) in hit else "none", {})
                                                          for tid, _ty, b, _stop in job[2]])
    got = OS.scores(doc, home=home)
    assert got["stretched"]["ready"] and got["stretched"]["ask"] == "needed" and got["stretched"]["computed"] == len(none_keys)
    assert "stretched" in got["seconds"]
    for o, was in zip(got["options"], old["options"]):
        f, f0 = o["furnishable"], was["furnishable"]
        rescued = sum(1 for a in apts if a["key"] in hit)
        assert f["stretched"] == {"ready": True, "certain": 0, "pending": rescued, "none": n_none - rescued, "rescued": rescued,
                                  "share_archive": f0["share"], "asked": n_none}
        assert f["share"] == round((f0["yes"] + OS.MAYBE * (f0["maybe"] + rescued)) / f0["apartments"], 4) > f0["share"]
        assert (f["yes"], f["maybe"], f["none"], f["not_yes"]) == (f0["yes"], f0["maybe"], f0["none"], f0["not_yes"])
        assert o["total"] == OS.total_of({"furnishable": f["share"], "shape": o["shape"]["value"]}) > was["total"]
        rows = o["apartment_verdicts"]
        assert len(rows) == o["apartments"] and round(sum(r["counts"] for r in rows) / len(rows), 4) == f["share"]
        assert {r["verdict"] for r in rows} == {"archive", "maybe", "pending", "none"}
    assert OS.mix_scores(doc, home=home)["options"] == got["options"]        # the Apartment Mix's call: the same


# -------------------------------------------------------------------------------------------- the source --

def test_the_source_reads_the_saved_index_and_writes_nothing_unasked(tmp_path):
    home = tmp_path / "home"
    (home / "archive").mkdir(parents=True)
    key = SC.index_key(home)
    assert key.count("_") >= 3
    assert SC.source(home) == {"ready": False, "why": SC.NOT_BUILT, "ixkey": key}
    assert not (home / "scratch").exists()                                   # nothing built, nothing written
    f = SI.index_path(home, key)
    SI.save(index(), f)                                                      # the index as a server saves it
    own = {"key": "own-test", "interiors": {"flat": {"outcome": "complies"}, "other": {"outcome": "fails"}}}
    src = SC.source(home, own=own)
    assert src["ready"] and src["ixkey"] == key and src["groups"] == str(SI.groups_dir(f))
    lim = src["lim"]
    assert lim["own_key"] == "own-test" and lim["pool"] == {"flat"} and lim["ruleset"] and "in_force" in lim
    assert SC.limits_of(OS.master_files(), own) is lim                       # kept per own-shape key
    assert "in_force" not in SC.pool_limits(lim) and SC.pool_limits(lim)["pool"] == {"flat"}
    opts = _options({0: ["bump", "wider", "far"]})
    got = SC.count_options(opts, src)                                        # under the master's limits: it runs, on the groups
    assert got["ready"] and got["per"][0]["per"] == [r[2] for r in SC.count_targets((src["groups"], SC.pool_limits(lim),
                                                                                    [(n, "2r", a["brief"], 1) for n, a in enumerate(opts[0]["apartments"])]))]
