"""The parity test of package P1a (docs/open_walls.md 3.5; handover H116): the families `plan2` and `furn2` over every
committed placement of the archive (6939 `geom` lines), against today's stored `geom`, `qual` and `furn` lines and the
tools' values (`stc.floorplan.tools`: the zoning paths, sleeping rooms beside the day zone, interior wall length). Read
only: nothing is written into `archive/`; the Furnisher runs only for requests missing from `furn`'s result cache.

Every value is equal, except in these classes, each computed and listed (the counts are pinned for the 6939 placements
of this archive):

- U, a room the door tree D01 leaves unreached (311 placements): today's tree enters a room only through a door from a
  reached hub and, with E12, starts only when the entrance opens into a hub; the access graph reaches every room on
  some path. The tree, the door depth, separation and walk-through differ only in rooms D01 leaves unreached.
- K1, an Open kitchen touching its Living room or Studio over single sides only (no straight run of 2): the lift opens
  that boundary (as the builder leaves it out); D01, R8 3 and the tools' wall length treat the zone as not joined. The
  wall length differs by exactly those sides; R8 5 (reached through circulation) passes where R8 3 fails.
- furn2's request: X, a joining door D01 leaves out (an extra clearance, after today's points); U (the doors and
  openings of rooms D01 leaves unreached get their clearance); K, an Open kitchen failing R10 is a closed kitchen
  (`subtype` Kitchen, only echoed by the Furnisher).

The open kitchen kind equals R10 on every Open kitchen; R8 5 equals the stored rule R8 3 of `base-2026-10-13` except K1.

Since H127 (AP49) furn2 makes its request in the room inside the walls; this parity is the one of P1a, on the wall
centre lines, so furn2 runs here with a panel of 0 (and plan2 measures at 0), which gives the requests of P1a.

Since the refill import of 2026-11-25 (H244, T021) the archive holds 7067 placements: the 6939 above and 128 of the
imported format-1 drawings (format 2 has no placement). Every check of a single placement covers all 7067; the pinned
counts are those measured on the 6939 and are counted on them alone (H245): the placements whose drawing no occurrence of
the refill import names (`refill_import.is_refill_occurrence` over `tables/occurrences/`), with the whole archive's count
asserted beside them.
"""
from __future__ import annotations

import json
from collections import Counter

import pytest

import archive_copy as AC
from stc import config
from stc.archive import doors as D
from stc.archive import refill_import as RI
from stc.evals import rules as RU
from stc.evals import rulesets as RS
from stc.evals.measures import furn as FN
from stc.evals.measures import furn2 as F2
from stc.evals.measures import geom as GM
from stc.evals.measures import plan2 as P2
from stc.evals.measures import qual as QM
from stc.floorplan import tools as TL

pytestmark = pytest.mark.slow

ARCHIVE = config.resolve_home().path / "archive"       # replaced by the copy below before any test reads it
N_PLACEMENTS = 6939                       # the counts below are those of these placements (the archive before the refill import)
N_ALL = 7108                              # the whole archive: + 128 placements of the refill import (H244), + 41 of 2026-11-26 (round B 6, H256's cures 35)
LIVING = ("Living room", "Studio")
PRIVACY = ("living_depth", "bedroom_depths", "n_bedrooms", "bedroom_depth_min", "bedroom_depth_mean", "bedroom_depth_max",
           "privacy_gradient", "unreachable_rooms")


def _lines(fam_version: str) -> dict:
    d = ARCHIVE / "measures" / fam_version
    if not d.is_dir():
        pytest.fail(f"the archive holds no lines of {fam_version}: the measure code changed (open_walls.md 3.5 keeps geom, qual, furn)")
    out = {}
    for p in sorted(d.glob("*.jsonl")):
        for ln in p.read_bytes().splitlines():
            if ln.strip():
                r = json.loads(ln)
                out[r["pl_id"]] = r
    return out


def _furn_dir() -> str:
    ds = sorted(p.name for p in (ARCHIVE / "measures").glob("furn@*"))
    assert len(ds) == 1, ds
    return ds[0]


def today(g: dict, q: dict, lay: dict) -> dict:
    """Today's values: D01 (geom), the depths and privacy (qual), the zoning paths, sleeping rooms beside the day zone and
    interior wall length as `tools.compute_measures` computes them (its closures `zoning`, `beside`, `walls`, line for
    line)."""
    rooms = {r["char"]: r for r in g["rooms"]}
    types = {c: r["type"] for c, r in rooms.items()}
    parent = {c: r["entered_from"] for c, r in rooms.items()}
    sleepers = sorted(c for c, t in types.items() if t in TL.SLEEP)

    def chain_of(c):
        ch, cur, seen = [], parent.get(c), set()
        while cur not in (None, "entrance") and cur not in seen and cur in types:
            seen.add(cur)
            ch.append(cur)
            cur = parent.get(cur)
        return list(reversed(ch)), cur == "entrance"
    bad = []
    for c in sleepers:
        ch, ok = chain_of(c)
        if not ok or any(types[x] in TL.DAY + TL.SLEEP for x in ch):
            bad.append(c)
    sides = TL.shared_sides(lay)
    qa = q["apartment"]
    oko = TL._opens_onto(g["rooms"], g["pairs"], qa.get("open_kitchen_merged_into"))
    tot = sum(sides.values())
    open_ = sum(n for (a, b), n in sides.items() if oko.get(a) == b or oko.get(b) == a)
    beside = {}
    for c in sleepers:
        nb = sorted(o for (a, b), n in sides.items() if n > 0 and c in (a, b) for o in [b if a == c else a] if types.get(o) in TL.DAY)
        if nb:
            beside[c] = nb
    # the sides between an Open kitchen and a Living room or Studio that today's wall length counts as wall
    left_in = sum(n for (a, b), n in sides.items() if {types[a], types[b]} & {"Open kitchen"} and {types[a], types[b]} & set(LIVING)
                  and not (oko.get(a) == b or oko.get(b) == a))
    return {"tree": parent, "depth": {r["char"]: r["door_depth"] for r in q["rooms"]},
            "privacy": {k: qa["privacy"][k] for k in PRIVACY}, "not_separated": sorted(bad), "zoning_clean": qa["zoning_clean"],
            "walk": sorted(qa["rooms_entered_through_habitable"]), "beside": beside, "wall_m": (tot - open_) * 0.625, "left_in": left_in}


def mine(p: dict) -> dict:
    a = p["apartment"]
    return {"tree": a["tree"], "depth": {r["char"]: r["door_depth"] for r in p["rooms"]}, "privacy": {k: a["privacy"][k] for k in PRIVACY},
            "not_separated": a["not_separated"], "zoning_clean": a["separation_clean"], "walk": a["walk_through_rooms"],
            "beside": a["sleeping_beside_day"], "wall_m": a["interior_wall_m"]}


def _k1(g: dict) -> bool:
    """An Open kitchen touching a Living room or Studio, but over no straight run of 2 sides with any of them."""
    rooms = {r["char"]: r for r in g["rooms"]}
    for r in g["rooms"]:
        if r["type"] == "Open kitchen":
            runs = [n for b, n in (r.get("neighbours") or {}).items() if rooms[b]["type"] in LIVING]
            if runs and max(runs) < 2:
                return True
    return False


def _refill_drawings() -> set:
    """The drawings of the refill import (H244): named by an occurrence the import wrote, from the archive's own table."""
    out = set()
    for p in sorted((ARCHIVE / "tables" / "occurrences").glob("*.jsonl")):
        for ln in p.read_bytes().splitlines():
            if ln.strip():
                o = json.loads(ln)
                if RI.is_refill_occurrence(o):
                    out.add(o["hash"])
    return out


@pytest.fixture(scope="module", autouse=True)
def archive_before(tmp_path_factory):
    """H257: the archive as it was before the clean-archive removal (IN68, IN71): a copy of `archive/` at archive_copy.BEFORE_REMOVAL (b542856c), so the pinned counts keep their object after the removal."""
    global ARCHIVE
    home = AC.make_copy_at(AC.BEFORE_REMOVAL, tmp_path_factory.mktemp("plan2_parity") / "home", parts=("archive",))
    old, ARCHIVE = ARCHIVE, home / "archive"
    yield ARCHIVE
    ARCHIVE = old


@pytest.fixture(scope="module")
def arch(archive_before):
    if not (ARCHIVE / "tables" / "placements.jsonl").is_file():
        pytest.skip("the archive is not in this clone")
    pls = [json.loads(ln) for ln in (ARCHIVE / "tables" / "placements.jsonl").read_bytes().splitlines() if ln.strip()]
    refill = _refill_drawings()
    geom, qual, furn = _lines(GM.version()), _lines(QM.version()), _lines(_furn_dir())
    drawings, shapes, items = {}, {}, []
    for pl in pls:
        h, sid = pl["hash"], pl["shape_id"]
        if h not in drawings:
            drawings[h] = json.loads((ARCHIVE / "drawings" / h[:2] / f"{h}.json").read_bytes())
        if sid not in shapes:
            shapes[sid] = json.loads((ARCHIVE / "shapes" / sid[:2] / f"{sid}.json").read_bytes())
        g = geom[pl["pl_id"]]
        doc, shape = drawings[h], shapes[sid]
        items.append({"pl_id": pl["pl_id"], "hash": h, "drawn_hash": pl["drawn_hash"], "doc": doc, "shape": shape, "sym": pl["sym"], "g": g,
                      "q": qual[pl["pl_id"]], "f": furn[pl["pl_id"]], "p": P2.measure(doc, shape, pl["sym"], g, 0),
                      "refill": pl["drawn_hash"] in refill})
    return items


def _before(items) -> list:
    """The placements before the refill import, on which the pinned counts were measured."""
    return [it for it in items if not it["refill"]]


def _refilled(items) -> list:
    return [it for it in items if it["refill"]]


def _full(arch) -> bool:
    """The placements of the pinned counts are all here; then the whole archive's count is asserted beside them."""
    if len(_before(arch)) != N_PLACEMENTS:
        return False
    assert len(arch) == N_ALL
    return True


def test_graph_measures_equal_today(arch):
    c, listed = _graph_counts(_before(arch))
    c_new, listed_new = _graph_counts(_refilled(arch))       # the checks of a single placement on the refill import's
    print("refill import:", dict(c_new), {k: len(v) for k, v in listed_new.items()})
    if _full(arch):
        assert c["parse fails"] == 7
        assert c["D01 reaches every room: equal"] == 6621
        assert len(listed["U"]) == 311 and set(listed["K1"]) <= set(listed["U"]) and len(listed["K1"]) == 8
        assert (c["U: tree differs"], c["U: depth differs"], c["U: privacy differs"]) == (134, 134, 134)
        assert (c["U: walk-through differs"], c["U: separation differs"], c["wall length differs (K1)"]) == (81, 4, 8)


def _graph_counts(items) -> tuple:
    c = Counter()
    listed = {"U": [], "K1": []}
    for it in items:
        g, p = it["g"], it["p"]
        if not g["parse"]["ok"]:
            assert p["not_computable"] == {"rooms": "parse", "apartment": "parse"}
            c["parse fails"] += 1
            continue
        A, B = today(g, it["q"], D.placed_layout(it["doc"], it["sym"])), mine(p)
        un = set(g["apartment"]["unreached_rooms"])
        k1 = _k1(g)
        assert B["beside"] == A["beside"], it["pl_id"]
        # the wall length: equal, except the sides an Open kitchen touches its living room with that today's measure counts as wall
        assert B["wall_m"] == A["wall_m"] - A["left_in"] * 0.625, it["pl_id"]
        if A["left_in"]:
            assert k1, it["pl_id"]
            c["wall length differs (K1)"] += 1
        if k1:
            listed["K1"].append(it["pl_id"])
        if not un:
            assert B == {k: A[k] for k in B}, it["pl_id"]
            c["D01 reaches every room: equal"] += 1
            continue
        listed["U"].append(it["pl_id"])
        for k in ("tree", "depth"):
            diff = {x for x in A[k] if A[k][x] != B[k][x]}
            assert diff <= un, (it["pl_id"], k, diff - un)
            c[f"U: {k} differs"] += bool(diff)
        assert (set(A["walk"]) ^ set(B["walk"])) <= un, it["pl_id"]
        assert (set(A["not_separated"]) ^ set(B["not_separated"])) <= un, it["pl_id"]
        c["U: walk-through differs"] += A["walk"] != B["walk"]
        c["U: separation differs"] += A["not_separated"] != B["not_separated"]
        c["U: privacy differs"] += A["privacy"] != B["privacy"]
        if A["privacy"] != B["privacy"]:
            assert A["depth"] != B["depth"], it["pl_id"]
    print(dict(c), {k: len(v) for k, v in listed.items()})
    return c, listed


def test_reach_and_open_kitchen_kind(arch):
    rs = RS.resolve("base-2026-10-13")
    r8 = RU.compile_ruleset(dict(rs, rules=[r for r in rs["rules"] if r["rule"] == "R8"], valid=["R8"], gate=[]))
    c = _reach_counts(_before(arch), r8)
    print("refill import:", dict(_reach_counts(_refilled(arch), r8)))
    if _full(arch):
        assert c[("R8 3", True)] == 6502 and c[("R8 3", False)] == 430 and c["R8 5 passes where R8 3 fails (K1)"] == 6
        assert c[("Open kitchen", "open")] == 5128 and c[("Open kitchen", "closed")] == 144
        assert c[("reached all", True)] == 6704


def _reach_counts(items, r8) -> Counter:
    c = Counter()
    for it in items:
        g, p = it["g"], it["p"]
        if not g["parse"]["ok"]:
            continue
        a = p["apartment"]
        r8_3 = r8.evaluate(json.loads(json.dumps(g)))["rules"]["R8"]["status"] == "pass"
        if r8_3 != a["reached_all_through_circulation"]:
            assert _k1(g) and a["reached_all_through_circulation"], it["pl_id"]
            c["R8 5 passes where R8 3 fails (K1)"] += 1
        c[("R8 3", r8_3)] += 1
        c[("reached all", a["reached_all"])] += 1
        rooms = {r["char"]: r for r in g["rooms"]}
        for r in g["rooms"]:
            if r["type"] == "Open kitchen":
                best = max([n for b, n in r["neighbours"].items() if rooms[b]["type"] in LIVING], default=0)
                kind = a["kitchens"][r["char"]]["kind"]
                assert kind == ("open" if best >= 4 else "closed"), it["pl_id"]
                c[("Open kitchen", kind)] += 1
            elif r["type"] == "Kitchen":
                assert a["kitchens"][r["char"]]["kind"] == "closed"
    print(dict(c))
    return c


@pytest.fixture(scope="module")
def requests(arch):
    out = []
    for it, inp, nc, req, sha in F2.prepare(arch, 0):
        out.append((it, inp, nc, req, sha))
    return out


def test_furn2_request_equals_furn(requests):
    before = [x for x in requests if not x[0]["refill"]]
    c = _request_counts(before)
    print("refill import:", dict(_request_counts([x for x in requests if x[0]["refill"]])))
    if before and len(before) == N_PLACEMENTS:
        assert len(requests) == N_ALL
        assert c["not computable"] == 32 and c["equal (the Furnisher cache is hit)"] == 6287
        assert c["doors: order changed by a room D01 leaves unreached"] == 3
        assert sum(v for k, v in c.items() if k.startswith("differs")) == 620
        assert c["differs: X"] == 302


def _request_counts(requests) -> Counter:
    c = Counter()
    for it, inp, _nc, req, sha in requests:
        g, f = it["g"], it["f"]
        assert (inp is not None) == f["computable"], it["pl_id"]
        if inp is None:
            c["not computable"] += 1
            continue
        if sha == f["request_sha256"]:
            c["equal (the Furnisher cache is hit)"] += 1
            continue
        res, _ = FN.furnisher_input(it["doc"], it["shape"], it["sym"], g)
        old = FN.request_of(res, it["shape"]["type"])
        assert FN.request_sha256(old) == f["request_sha256"], it["pl_id"]
        U = g["apartment"]["n_unreached"] > 0
        X = any(d["kind"] == "interior" and d["usable"] and not d["in_tree"] for d in g["doors"])
        K = any(r["type"] == "Open kitchen" and inp["rooms"][r["char"]]["type"] != "Open kitchen" for r in g["rooms"])
        assert old["aptType"] == req["aptType"]
        strip = lambda rs: [dict(r, subtype=None) for r in rs]    # noqa: E731
        assert strip(old["rooms"]) == strip(req["rooms"]), it["pl_id"]
        if old["rooms"] != req["rooms"]:
            assert K, it["pl_id"]
            for o, n in zip(old["rooms"], req["rooms"]):
                assert o["subtype"] == n["subtype"] or (o["subtype"], n["subtype"]) == ("Open kitchen", "Kitchen"), it["pl_id"]
        if old["doors"] != req["doors"]:
            assert X or U, it["pl_id"]
            prefix = req["doors"][:len(old["doors"])] == old["doors"]
            assert prefix or U, it["pl_id"]                       # today's points first, except where D01 leaves a room unreached
            c["doors: today's points first, then more"] += prefix
            c["doors: order changed by a room D01 leaves unreached"] += not prefix
        c["differs: " + "".join(k for k, v in (("X", X), ("U", U), ("K", K)) if v)] += 1
    print(dict(c))
    return c


def test_furn2_records(arch, requests):
    """furn2's results: the Furnisher on every request not in `furn`'s cache (459 for this archive when furn's results are
    cached); an equal request gives furn's result, a request differing only in an open kitchen's subtype too. The
    placements before the refill import and those of it run as two sets, so that the pinned statistics stay those of
    the 6939 (H245)."""
    try:
        FN.engine()
    except FN.FurnisherError as e:
        pytest.skip(f"the Furnisher engine is not here: {e}")
    by_req = {it["pl_id"]: (inp, req, sha) for it, inp, _nc, req, sha in requests}
    before = _before(arch)
    recs, stats = F2.run_many(before, procs=6, ver="furn2@parity", panel_m=0)
    print(stats)
    c = _record_counts(before, recs, by_req)
    new = _refilled(arch)
    recs_new, stats_new = F2.run_many(new, procs=6, ver="furn2@parity", panel_m=0)
    print("refill import:", stats_new, dict(_record_counts(new, recs_new, by_req)))
    if len(before) == N_PLACEMENTS:
        assert len(arch) == N_ALL
        assert stats["computable"] == 6907 and stats["distinct_requests"] == 4670
        assert c["equal request: equal result"] == 6287 and c["subtype only: equal result"] == 96
        assert c["X: equal score, equal rooms"] + c["X: equal score, option counts differ"] == 302


def _record_counts(arch, recs, by_req) -> Counter:
    c = Counter()
    for it, r in zip(arch, recs):
        f = it["f"]
        a, b = f["apartment"]["furnisher"], r["apartment"]["furn2"]
        assert (a is None) == (b is None), it["pl_id"]
        if a is None:
            continue
        fa = {x["char"]: x["furnisher"] for x in f["rooms"]}
        fb = {x["char"]: x["furn2"] for x in r["rooms"]}
        key = lambda x: None if x is None else (x["score"], x["complete"], x["steps"], x["missing_steps"])    # noqa: E731
        rooms_same = all(key(fa[ch]) == key(fb.get(ch)) for ch in fa)
        apt_same = (a["score"], a["complete"], a["error"], a["incomplete_rooms"]) == (b["score"], b["complete"], b["error"], b["incomplete_rooms"])
        inp, req, sha = by_req[it["pl_id"]]
        if sha == f["request_sha256"]:
            assert apt_same and rooms_same, it["pl_id"]
            c["equal request: equal result"] += 1
            continue
        res, _ = FN.furnisher_input(it["doc"], it["shape"], it["sym"], it["g"])
        old = FN.request_of(res, it["shape"]["type"])
        if old["doors"] == req["doors"]:
            assert apt_same and rooms_same, it["pl_id"]          # the subtype is only echoed
            c["subtype only: equal result"] += 1
            continue
        U = it["g"]["apartment"]["n_unreached"] > 0
        if not U:
            assert apt_same, it["pl_id"]                         # the extra clearance of a door D01 leaves out
            c["X: equal score, " + ("equal rooms" if rooms_same else "option counts differ")] += 1
            continue
        c["U: " + ("equal" if apt_same and rooms_same else "lower score" if b["score"] < a["score"] else "higher score" if b["score"] > a["score"]
                   else "rooms differ")] += 1
        c["U: complete to incomplete"] += a["complete"] and not b["complete"]
    print(dict(c))
    return c
