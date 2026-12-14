"""The verdicts under the rule set of the plan's model M2 (package P2 of docs/open_walls.md, handover H117): every plan of
today's fixtures, the copies of the architect's project plans in this repository and every committed placement of the archive
keeps its verdict under `base-2026-10-21` with the master copy's ticks, except where a listed reason applies; H111's readings of
the plan P1 and J27-A through the tools; the problem words of the new rules on the edit card's path. Read only: nothing is
written into `archive/`; the Furnisher runs for the tool checks (one run per plan) and, for the archive, only for
requests missing from `furn`'s result cache (none: the cache H116 filled).

Listed reasons (pinned for the 6939 placements of this archive):

- R13 unticked (decision AP41): 141 placements failed `base-2026-10-13` by R13 alone and pass;
- none passes `base-2026-10-13` and fails the new set, none is not computable under either; the gate is the same wherever
  both are valid. Where both fail, the failing rules may read differently (a designed door of one cell side passes DOOR 3
  and fails DOORW; an Open kitchen failing R10 is a closed kitchen and fails R7 or R3); the explained differences of P1a
  (a room the door tree D01 leaves unreached, an Open kitchen touching its living room by single sides, the furn2
  request) change no verdict.

The plans of the tools (copies of the architect's project "Test design studio", J1 of F1-04 to F1-07, and their edits J22-A and
J27-A of F1-05, H113): each keeps its verdict (valid, target and failing rules). H111's readings of P1: (a) is valid and
meets the target; (b) and (d) do not, each for one listed reason the rules name correctly: (b) the Furnisher finds no
place for the kitchen counter between the clearances of the kitchen's two openings (F60, the Furnisher change of P7), (d)
the sketch's cabinet wall ends 0.625 m from the bathroom wall and the island 0.625 m from the facade (FREE).

Since H127 (AP49) the tools judge by `base-2026-10-22`, inside the walls; this file keeps judging by `base-2026-10-21`
(`H117`), which measures on the wall centre lines (`tools.RULESET_PANEL`, a panel of 0), so its parity stands as H117
pinned it. The verdicts inside the walls are in `tests/integration/test_clear_room.py`.

Since the refill import of 2026-11-25 (H244, T021) the archive holds 7067 placements: the 6939 above and 128 of the
imported format-1 drawings. Every check of a single placement covers all 7067; the pinned counts are those of the 6939
and are counted on them alone (H245): the placements whose drawing no occurrence of the refill import names
(`refill_import.is_refill_occurrence` over `tables/occurrences/`), with the whole archive's count asserted beside them."""
from __future__ import annotations

import copy
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

import pytest

import archive_copy as AC
from stc import config
from stc import plan2 as P
from stc.archive import refill_import as RI
from stc.evals import rules as R
from stc.evals import status as ST
from stc.evals.measures import furn2 as F2
from stc.evals.measures import geom as GM
from stc.evals.measures import plan2 as P2
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL
from stc_studio import edits as E
from stc_studio import problem_words as PW

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "unit"))
import plan2_fixture as FX  # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
CLONE = ROOT                       # the clone (its git folder, the Furnisher cache); ROOT is set to the copy below
ARCHIVE = config.resolve_home().path / "archive"
HERE = Path(__file__).parent
ZFX = HERE / "zones_fixtures"
FAKES = HERE / "floorplan_fakes"
N_PLACEMENTS = 6939               # the placements of the pinned counts (the archive before the refill import)
N_ALL = 7108                      # the whole archive: + 128 placements of the refill import (H244), + 41 of 2026-11-26 (round B 6, H256's cures 35)
P1_SHAPE = "ca9de350f9c970d9113b3e143359e1a1e9e07ce6a76a529f91a2e6191d55f31a"
H117 = "base-2026-10-21"
# the 62 refill placements R12 cannot judge (test_the_refill_placements_under_both_sets, H245):
# sha256 of their sorted drawing hashes, one per line, and of the sorted [shape id, count] pairs of their 28 shapes
NC_DIGEST = "105b1a3198f7ff150fdd65d89fd1931ec7c11ee2af262c88f26a54c19ace78c5"          # 62 drawings until 2026-11-26 (449d9304...), 74 since H256's cures
NC_PER_SHAPE_DIGEST = "8a0dbd8c097c6ec27772da8c05bf891fea0c826dc61e7110b0e7103618c1cf08"          # the rule set this file pins, measured on the wall centre lines


@pytest.fixture(scope="module", autouse=True)
def furnisher_cache():
    """The Furnisher's result cache lives in the main checkout's `scratch/` (gitignored, filled by H116). A worktree of
    the repository (a lane of the complete check) has an empty `scratch/`: read the main checkout's cache there, so the
    test judges the same results and still makes no Furnisher call. Without any cache the test fails as before."""
    import subprocess
    from stc.evals.measures import furn as FU
    here = FU.cache_dir()
    common = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=CLONE,
                            capture_output=True, text=True).stdout.strip()
    main = Path(common).parent / "scratch" / "furn_cache" / here.name if common else here
    if main.resolve() == here.resolve() or not main.is_dir():
        yield here                      # the main checkout itself, or no shared cache: as before
        return
    with pytest.MonkeyPatch.context() as mp:   # a worktree: its own scratch holds at most the few results it made
        mp.setattr(FU, "cache_dir", lambda: main)
        yield main


@pytest.fixture(scope="module", autouse=True)
def archive_before(tmp_path_factory):
    """H257: the archive as it was before the clean-archive removal (IN68, IN71): a copy of `archive/` at archive_copy.BEFORE_REMOVAL (b542856c), so the pinned counts keep their object after the removal; the briefs of the copy too (`B.from_archive` of P1's shape)."""
    global ROOT, ARCHIVE
    home = AC.make_copy_at(AC.BEFORE_REMOVAL, tmp_path_factory.mktemp("rules_m2_parity") / "home")
    old = (ROOT, ARCHIVE)
    ROOT, ARCHIVE = home, home / "archive"
    yield home
    ROOT, ARCHIVE = old


@pytest.fixture(scope="module")
def master():
    # the design files as the committed placements were judged (the master of 2026-11-21, frozen; H187: the master lost
    # furniture-min-score by IN29, so its own rule set no longer holds F60)
    return DF.load(Path(__file__).with_name("floorplan_fakes") / "design_old_form")


def _json(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


def verdict(c: dict) -> tuple:
    return c["valid"], c["target"], sorted(k for k, v in c["rules"].items() if v == "fail")


# ── the archive ──

def _lines(fam_version: str) -> dict:
    out = {}
    for p in sorted((ARCHIVE / "measures" / fam_version).glob("*.jsonl")):
        for ln in p.read_bytes().splitlines():
            if ln.strip():
                r = json.loads(ln)
                out[r["pl_id"]] = r
    return out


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


def _judge_all(master) -> tuple:
    """Every committed placement judged under `base-2026-10-13` (its stored measures) and `base-2026-10-21` (the plan's
    model M2, recomputed): ([(item, r0, r1)], furn2 stats). Read only."""
    a = ST.Archive(ROOT, cache=False)
    old_doc = a.ruleset("base-2026-10-13")
    old = R.compile_ruleset(old_doc)
    new_doc = TL.effective_ruleset(master, H117)
    new = R.compile_ruleset(new_doc)
    assert TL.panel_of(new_doc) == 0
    geom = _lines(GM.version())
    pls = [json.loads(ln) for ln in (ARCHIVE / "tables" / "placements.jsonl").read_bytes().splitlines() if ln.strip()]
    refill = _refill_drawings()
    drawings, shapes, items = {}, {}, []
    for pl in pls:
        h, sid = pl["hash"], pl["shape_id"]
        if h not in drawings:
            drawings[h] = json.loads((ARCHIVE / "drawings" / h[:2] / f"{h}.json").read_bytes())
        if sid not in shapes:
            shapes[sid] = json.loads((ARCHIVE / "shapes" / sid[:2] / f"{sid}.json").read_bytes())
        g = geom[pl["pl_id"]]
        items.append({"pl_id": pl["pl_id"], "hash": h, "drawn_hash": pl["drawn_hash"], "doc": drawings[h], "shape": shapes[sid], "sym": pl["sym"],
                      "shape_id": sid, "g": g, "p": P2.measure(drawings[h], shapes[sid], pl["sym"], g, 0), "refill": pl["drawn_hash"] in refill})
    recs, stats = F2.run_many(items, calls_allowed=False, panel_m=0)
    f2 = {r["pl_id"]: r for r in recs}
    out = []
    for it in items:
        k = it["pl_id"]
        m0 = a.measure_dict(k)
        r0 = a.judge(old, old_doc, k, m0)
        g = it["g"]
        m1 = {x: copy.deepcopy(g[x]) for x in ("parse", "rooms", "pairs", "doors", "apartment", "not_computable") if x in g}
        if "shape" in m0:
            m1["shape"] = m0["shape"]
        P2.attach(m1, copy.deepcopy(it["p"]))
        if g["parse"]["ok"]:
            TL.attach_checks(m1, TL.plan2_checks(P2.placed_plan(it["doc"], it["sym"]), 0))
        F2.attach(m1, f2[k])
        m1["placement"] = m0.get("placement")
        out.append((it, r0, a.judge(new, new_doc, k, m1)))
    return out, stats


@pytest.fixture(scope="module")
def judged(master):
    if not (ARCHIVE / "tables" / "placements.jsonl").is_file():
        pytest.skip("the archive is not in this clone")
    return _judge_all(master)


@pytest.mark.slow
def test_every_committed_placement_keeps_its_verdict(judged):
    """The rule-set change pinned at H117, a historical measurement: on the placements before the refill import (decided by
    the orchestrator on 2026-11-25, H245: the 6939 placements whose drawing no refill occurrence names), with the whole
    archive's count beside it. The refill import's placements are pinned by `test_the_refill_placements_under_both_sets`."""
    out, stats = judged
    c, both_fail = Counter(), Counter()
    before = [(it, r0, r1) for it, r0, r1 in out if not it["refill"]]
    for it, r0, r1 in before:
        k = it["pl_id"]
        c[(r0["valid"], r1["valid"])] += 1
        if r0["valid"] != r1["valid"]:
            assert (r0["valid"], r1["valid"]) == ("fail", "pass") and [x for x in r0["failed"] if x != "D1a"] == ["R13"], (k, r0["failed"], r1["failed"])
            c["R13 alone"] += 1
        elif r0["valid"] == "pass":
            assert r0["gate"] == r1["gate"], (k, r0["failed"], r1["failed"])
        else:
            both_fail[(tuple(sorted(r0["failed"])), tuple(sorted(r1["failed"])))] += 1
        assert "not_computable" not in (r0["valid"], r1["valid"]), k
    print(dict(c), stats, len(both_fail))
    if len(before) == N_PLACEMENTS:
        assert len(out) == N_ALL
        assert stats["furnisher_calls"] == 0
        assert c[("fail", "fail")] == 4225 and c[("pass", "pass")] == 2573 and c[("fail", "pass")] == 141 == c["R13 alone"]
        assert c[("pass", "fail")] == 0
        # the most frequent renames where both fail: a designed door fails DOOR 1 or 2 and now DOOR 3 and DOORW, or DOORW alone
        assert both_fail[(("D1a", "DOOR"), ("D1a", "DOOR", "DOORW"))] == 1753
        assert both_fail[(("D1a", "DOOR"), ("D1a", "DOORW"))] == 244


def _refill_kind() -> dict:
    """{drawing: refill kind (designed, cured)} of the refill import's drawings, from their occurrences."""
    out = {}
    for p in sorted((ARCHIVE / "tables" / "occurrences").glob("*.jsonl")):
        for ln in p.read_bytes().splitlines():
            if ln.strip():
                o = json.loads(ln)
                if RI.is_refill_occurrence(o):
                    out[o["hash"]] = o["inputs"]["refill"]["kind"]
    return out


@pytest.mark.slow
def test_the_refill_placements_under_both_sets(judged):
    """The 128 placements of the refill import (H244: its format-1 drawings) under both rule sets of this file, pinned
    exactly (decided by the orchestrator on 2026-11-25, H245).

    62 of them are not computable by R12 under both sets: the cured format-1 interiors on the 28 archive shapes that have
    no door wall record (shapes of experiment catalogues without circulation geometry, `door_wall_null_reason`), whose
    drawings hold a drawn entrance of 2 cell sides (on the shape's app door), so R12 applies (`when entrance_entries > 0`);
    `stc.evals.measures.geom` reads the door wall from the shape record only, so `entrance_on_door_wall` is null. Under
    `base-2026-10-13` the verdict is `fail` all the same (R13 fails, and a false rule wins over a not computable one);
    under `base-2026-10-21` it is `not_computable`. The floorplan tools judge these interiors through the default entrance
    (`brief.from_archive`: no entrance wall, `default_entrance` the app door) and call them compliant: a known difference
    between the archive's judge and the tools. The other 66 are computable: 62 pass and 4 fail under both sets.

    When this pin must go: when the geom measure takes the default entrance as the door wall of a shape without a door
    wall record (as `brief.from_archive` does), or when the old rule sets and the archive's own judge are removed (IN58),
    these 62 stop being not computable for R12. The pin is exact so that this test then fails loudly and is rewritten; it
    has no skip, no xfail and no tolerance.

    Since 2026-11-26 (round B's 6 format-1 drawings and the 35 interiors cured mechanically by H256, T021): 169 placements.
    75 of them lie on a shape without a door wall record, all cured: 74 are not computable as above (29 shapes), and one
    (`NO_WALL_FAILS`) fails under both sets, because beside R12 not computable its stored furniture measure fails F60 and
    D1a (the archive's own furniture measure; the tools accept it under the furniture set in force). The other 94 are
    computable: 87 pass and 7 fail under both sets."""
    out, _stats = judged
    refill = [(it, r0, r1) for it, r0, r1 in out if it["refill"]]
    kind = _refill_kind()
    assert len(refill) == 169 and len({it["drawn_hash"] for it, _r0, _r1 in refill}) == 169
    nc = {it["drawn_hash"] for it, _r0, r1 in refill if r1["valid"] == "not_computable"}
    no_wall = {it["drawn_hash"] for it, _r0, _r1 in refill if not it["shape"].get("door_wall")}
    NO_WALL_FAILS = "fb0094abc1209fe94202b472954f73e48956de5b9e3a483b640ea19e9310ba7f"
    assert nc == no_wall - {NO_WALL_FAILS} and NO_WALL_FAILS in no_wall   # the placements on a shape without a door wall, but one
    assert all(kind[h] == "cured" for h in no_wall)
    assert all(kind[h] == "cured" for h in nc) and all(it["doc"]["format"] == 1 for it, _r0, _r1 in refill)
    assert len(nc) == 74 and len({it["shape_id"] for it, _r0, _r1 in refill if it["drawn_hash"] in nc}) == 29
    assert hashlib.sha256("\n".join(sorted(nc)).encode()).hexdigest() == NC_DIGEST
    per_shape = Counter(it["shape_id"] for it, _r0, _r1 in refill if it["drawn_hash"] in nc)
    assert hashlib.sha256(json.dumps(sorted(per_shape.items())).encode()).hexdigest() == NC_PER_SHAPE_DIGEST
    c = Counter()
    for it, r0, r1 in refill:
        h = it["drawn_hash"]
        if h in nc:
            assert (r0["valid"], r0["rules"]["R12"]["status"], r1["rules"]["R12"]["status"]) == ("fail", "not_computable", "not_computable"), h
            assert r0["rules"]["R13"]["status"] == "fail", h
            c["R12 not computable"] += 1
        elif h == NO_WALL_FAILS:                                       # R12 not computable too, and failing by its furniture measure
            assert (r0["valid"], r1["valid"], r0["rules"]["R12"]["status"], r1["rules"]["R12"]["status"]) == ("fail", "fail", "not_computable", "not_computable"), h
            assert {k for k, v in r1["rules"].items() if v["status"] == "fail"} == {"F60", "D1a"}, h
            c["R12 not computable, fails by furniture"] += 1
        else:
            assert r0["valid"] == r1["valid"] and r0["valid"] in ("pass", "fail"), (h, r0["valid"], r1["valid"])
            assert "not_computable" not in (r0["rules"]["R12"]["status"], r1["rules"]["R12"]["status"]), h
            c[r0["valid"]] += 1
    assert c == {"R12 not computable": 74, "R12 not computable, fails by furniture": 1, "pass": 87, "fail": 7}


# ── the plans of the tools ──

def _cases() -> dict:
    c243 = B.from_archive("007ac284d402")
    out = {"two_room_valid": (c243, _json(FAKES / "two_room_valid.layout.json")), "two_room_narrow": (c243, _json(FAKES / "two_room_narrow.layout.json"))}
    for a in ("F1-04", "F1-05", "F1-06", "F1-07"):
        out[f"J1_{a}"] = (_json(ZFX / f"J1_{a}.brief.json"), _json(ZFX / f"J1_{a}.layout.json"))
    b105 = _json(ZFX / "J1_F1-05.brief.json")
    out["J22-A"], out["J27-A"] = (b105, FX.J22), (b105, FX.J27)
    return out


def test_the_tools_plans_keep_their_verdict(master):
    got = {}
    for name, (b, p) in _cases().items():
        old = TL.check_plan(b, p, master, run=TL.run_measure(b, p, ruleset=TL.RULESET_BEFORE))
        new = TL.check_plan(b, p, master, run=TL.run_measure(b, p, files=master, ruleset=H117))
        assert old["ruleset"] == TL.RULESET_BEFORE and new["ruleset"].startswith(H117 + "+")
        assert verdict(old) == verdict(new), name
        assert new["app_checks"] == {k: "pass" for k in TL.APP_CHECKS}, name
        got[name] = verdict(new)
    assert got == {"two_room_valid": (True, True, []), "two_room_narrow": (False, False, ["D1a", "R3"]), "J1_F1-04": (True, True, []),
                   "J1_F1-05": (True, True, []), "J1_F1-06": (True, True, []), "J1_F1-07": (True, True, []), "J22-A": (True, True, []),
                   "J27-A": (False, False, ["D1a", "R2", "R3"])}


def test_j27_a_open_kitchen_side(master):
    """J27-A (the architect's edit of F1-05, H113): its Open kitchen, lifted, is a Kitchen opening onto the studio over 5 grids
    (3.125 m), an open kitchen; the opening, the reach and the access through circulation pass. The plan fails R2 and R3
    as it did under base-2026-10-13 (the kitchen 5.86 m², the studio 1.875 m wide where it wraps the bath)."""
    b105 = _json(ZFX / "J1_F1-05.brief.json")
    r = TL.run_measure(b105, FX.J27, files=master, ruleset=H117)
    p = r["meas"]["p2"]["apartment"]
    (k,) = [x for x in p["kitchens"].values()]
    assert k == {"kind": "open", "opening_grids": 5, "opens_onto": k["opens_onto"], "toward": {k["opens_onto"]: 5}}
    res = r["result"]["rules"]
    assert {x: res[x]["status"] for x in ("OPENW", "REACH", "R8", "R7", "DOOR", "DOORW", "FREE")} == {
        "OPENW": "pass", "REACH": "pass", "R8": "pass", "R7": "pass", "DOOR": "pass", "DOORW": "pass", "FREE": "pass"}
    c = TL.check_plan(b105, FX.J27, master, run=r)
    ok = {x["id"]: x for x in c["lines"]}["open-kitchen-contact"]
    assert ok["verdict"] == "met" and "3.125 m: an open kitchen" in ok["why"]


def test_p1_readings(master):
    brief = B.from_archive(P1_SHAPE, ROOT, record="P1")
    today = FX.p1()
    rd = FX.p1_readings(today)
    res = {}
    for name, plan in (("today", today), ("a", rd["a"]), ("b", rd["b"]), ("d", rd["d"])):
        c = TL.check_plan(brief, plan, master, run=TL.run_measure(brief, plan, files=master, ruleset=H117))
        assert c["plan_problems"] == [] and c["app_checks"] == {k: "pass" for k in TL.APP_CHECKS}, name
        res[name] = (verdict(c), c)
    assert res["today"][0] == (True, True, []) and res["a"][0] == (True, True, [])
    # (b): every rule passes but the furniture: the kitchen counter finds no place between the clearances of its two
    # openings (to the hall and to the living room), so F60 and the gate fail (the Furnisher's change, P7)
    assert res["b"][0] == (False, False, ["D1a", "F60"])
    fb = res["b"][1]["furniture"]
    assert [ch for ch, x in fb["rooms"].items() if not x["complete"]] == ["f"] and fb["rooms"]["f"]["missing_steps"] == ["Kitchen"]
    # (d): every rule passes but the passage beside the free-standing walls: the cabinet wall's end is 0.625 m from the
    # bathroom wall, the island's end 0.625 m from the facade
    assert res["d"][0] == (False, False, ["D1a", "FREE"])
    # the FAIL lines name the rooms by the plan's own letters since H198 (aaca105a, task 2 of H198 under IN39: H197
    # finding 5, a FAIL line and the criteria line named different rooms); before, they named the checker's canonical
    # letters 'd' and 'e'. The same two rooms: the checker's 'd' is the plan's corridor 'h', its 'e' the living room 'l'
    assert res["d"][1]["letters"]["d"] == "h" and res["d"][1]["letters"]["e"] == "l"
    assert [f for f in res["d"][1]["failures"] if f.startswith("FAIL FREE")] == [
        "FAIL FREE the free-standing wall in room 'h' (Corridor) leaves 1 grid(s) beside it; at least 2",
        "FAIL FREE the free-standing wall in room 'l' (Living room) leaves 1 grid(s) beside it; at least 2"]
    # moved 1 cell inward at its west end and shortened at its east end, the walls pass
    d2 = copy.deepcopy(rd["d"])
    d2["walls"] = [w for w in d2["walls"] if w["at"] not in ([5.5, 11], [8.5, 5])]
    c2 = TL.check_plan(brief, d2, master, run=TL.run_measure(brief, d2, files=master, ruleset=H117))
    assert verdict(c2) == (True, True, []), c2["failures"]


def test_the_edit_card_names_the_new_problems(master):
    """The problem words of the new rules on the edit card's path (`edits.check_detail`, `edits.check_summary`,
    `problem_words.problem_lines`): the problem to fix, with the room as the canvas names it and the numbers."""
    brief = B.from_archive(P1_SHAPE, ROOT, record="P1")
    rd = FX.p1_readings(FX.p1())

    def words(plan):
        r = TL.run_measure(brief, plan, files=master, ruleset=H117)
        chk = TL.check_plan(brief, plan, master, run=r)
        return [x["text"] for x in PW.problem_lines(E.check_summary(chk, master, E.check_detail(r, chk)), PW.shown_names(plan))]
    w = words(rd["d"])
    assert "Hall: the free-standing wall leaves 0.63 m beside it, at least 1.25 m" in w
    assert "Living: the free-standing wall leaves 0.63 m beside it, at least 1.25 m" in w
    # an opening of one cell side between the hall and the living room, a wall cutting the bedroom in two
    narrow = copy.deepcopy(rd["a"])
    hl = [e for e in narrow["open"] if sorted(e["rooms"]) == ["h", "l"]]
    narrow["open"] = [e for e in narrow["open"] if e not in hl[1:]]
    w2 = words(narrow)
    assert any(t.startswith("The opening between the Hall and the Living: 0.63 m wide, at least 1.25 m") for t in w2), w2
    cut = copy.deepcopy(rd["a"])
    cut["walls"] = [{"room": "b", "at": list(P.at_of(s))} for s in P.sides_between((0, 17), (6, 17))]
    w3 = words(cut)
    assert any("a free-standing wall cuts it into 2 parts; make the closed part a room of its own" in t for t in w3), w3
