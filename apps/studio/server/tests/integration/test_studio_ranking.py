"""Step 2 ranks the subdivisions (T022, H274): `stc_studio.ranking`.

1. `test_briefs_are_the_derivations`: the briefs `option_briefs` works out on arrays equal the briefs the app stored
   for the test building's subdivision (`tests/fixtures/test_building/`, made by `apartment_briefs`), all 21;
   `test_primed_outline_rasters_are_archive_libs`: the outline rasters `prime_keys` puts into archive_lib's cache equal
   its own.
2. `test_the_lookup_agrees_with_the_fill`: per apartment of the test building the lookup's verdict is the fill's own
   answer in `expect.json` (an apartment with shape-tier candidates is a yes, one with only outline-tier candidates a
   maybe), on a copy of the store of facts, the home's `archive/` unchanged.
3. `test_shape_parts_*`: the shape score's parts on hand-made rectangles and an L.
4. `test_rank_order`: the order of three made-up options.
5. `test_the_routes_answer`: `subdivision_scores` on two options of the test building with the stand-in engine (every
   score, the order, the structure runs made in the background), and without an engine (structure not available, no
   number).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import ranking as RK

sys.path.insert(0, str(Path(__file__).resolve().parent))
import app_building as AB   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
S1 = AB.PROJECT / "subdivisions" / "S1"
GEO = ("outline", "edges", "entrance_wall", "default_entrance", "apartment_type", "position_in_building")


def _geo(b: dict) -> dict:
    return dict({k: b.get(k) for k in GEO}, frame=b["extra"]["canonical_frame"]["value"])


def _export() -> dict:
    return json.loads((S1 / "export.json").read_text(encoding="utf-8"))


def _ids() -> dict:
    sub = json.loads((S1 / "subdivision.json").read_text(encoding="utf-8"))
    return {(a["floor"], a["unitId"]): a["id"] for a in sub["apartments"]}


def _tree(h: Path) -> dict:
    root = h / "archive"
    return {p.relative_to(root).as_posix(): (p.stat().st_size, p.stat().st_mtime_ns) for p in root.rglob("*") if p.is_file()}


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    h = AB.home()
    src = AB.facts_source(h)
    if src is None:
        pytest.skip(f"no store of facts for the archive of {h}: the lookup is made from the archive's own facts")
    work = tmp_path_factory.mktemp("ranking")
    before = _tree(h)
    store = AB.copy_store(src, work)
    p = AB.copy_project(AB.PROJECT, work / "proj")
    with pytest.MonkeyPatch.context() as mp:
        AB.patch_home(mp, h, store)
        mp.setattr(RK, "_INDEX", {})
        yield {"home": h, "p": p, "store": store}
    assert _tree(h) == before, f"the ranking wrote into the archive of {h}"


def test_briefs_are_the_derivations():
    exp = _export()
    got = RK.option_briefs(exp)
    apts = got[exp["options"][0]["index"]]["apartments"]
    ids = _ids()
    assert len(apts) == 21
    for a in apts:
        aid = ids[(a["storey"], a["unit"])]
        want = json.loads((S1 / "apartments" / aid / "brief.json").read_text(encoding="utf-8"))
        assert _geo(a["brief"]) == _geo(want), aid


def test_primed_outline_rasters_are_archive_libs():
    from stc.floorplan import reuse as RU
    from stc.core import drawing_keys as A    # archive_lib's key code, own code since rebuild R3
    exp = _export()
    keys = {RU.target_of(a["brief"])["key"] for a in RK.option_briefs(exp)[exp["options"][0]["index"]]["apartments"]}
    assert len(keys) >= 5
    for k in keys:
        A._key_cache.pop(k, None)
        want = A.key_raster(k)                     # its own cell-centre test, point by point
        A._key_cache.pop(k, None)
        assert RK.prime_keys([k]) == 1 and A._key_cache[k] == want, k


def test_the_lookup_agrees_with_the_fill(env):
    expect = json.loads(AB.EXPECT.read_text(encoding="utf-8"))["apartments"]
    ix = RK.index_of(env["p"], home=env["home"])
    assert ix is not None
    exp = _export()
    apts = RK.option_briefs(exp)[exp["options"][0]["index"]]["apartments"]
    ids = _ids()
    lines = []
    for a in apts:
        aid = ids[(a["storey"], a["unit"])]
        tiers = {t for _c, t in expect[aid]["complying"]}
        want = "yes" if "shape" in tiers else "maybe" if "outline" in tiers else "none"
        got = ix.answer(a["brief"])
        if got["verdict"] != want:
            lines.append(f"{aid}: lookup {got} against the fill's {sorted(tiers)}")
    assert not lines, "\n".join(lines)
    f = RK.furnishable(apts, ix)
    # since the archive import 479ee77a (2026-12-02) F3-06 has an interior of its own shape too, so all 21 are yes
    # (before: 20 yes, 1 maybe; the expectation 21a1086f says the same)
    assert (f["yes"], f["maybe"], f["none"]) == (21, 0, 0) and f["share"] == 1.0


def _brief(rows: list, edges: list, kind: str = "2r") -> dict:
    return {"outline": {"rows": rows}, "edges": edges, "apartment_type": kind, "entrance_wall": [], "default_entrance": []}


def test_shape_parts_rectangle():
    rows = ["." * 8] * 16                          # 5 m wide, 10 m deep, facade on the south side only
    edges = [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 8},
             {"kind": "corridor", "side": "N", "line": 16, "from": 0, "to": 8},
             {"kind": "party", "side": "W", "line": 0, "from": 0, "to": 16},
             {"kind": "party", "side": "E", "line": 8, "from": 0, "to": 16}]
    two = RK.shape_parts(_brief(rows, edges, "2r"))
    assert two == {"compact": 1.0, "corners": 1.0, "facade": 1.0, "depth": 0.875, "value": 0.9688}
    three = RK.shape_parts(_brief(rows, edges, "3r"))  # 8 squares hold 2 rooms, the type needs 3
    assert three["facade"] == 0.6667
    both = RK.shape_parts(_brief(rows, edges + [{"kind": "facade", "side": "N", "line": 16, "from": 0, "to": 8}], "2r"))
    assert both["depth"] == 1.0                    # two aspects: no depth limit


def test_shape_parts_l_and_open_end():
    rows = ["....####"] * 4 + ["........"] * 4     # an L: 48 of the 64 cells of its rectangle, 6 corners
    edges = [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 6},
             {"kind": "core", "side": "S", "line": 0, "from": 6, "to": 8}]
    p = RK.shape_parts(_brief(rows, edges, "2r"))
    assert p["compact"] == 0.75 and p["corners"] == 0.6667
    assert p["facade"] == 1.0                      # 6 squares with an open end hold 2 rooms (2 + 4)
    assert RK.run_capacity(6, 0) == 1 and RK.run_capacity(6, 1) == 2 and RK.run_capacity(10, 2) == 3
    assert RK.corners_of({(0, 0), (1, 1)}) == 8    # two cells touching at a corner: 4 + 4
    assert RK.rooms_of("3r") == 3 and RK.rooms_of("studio") is None


def test_rank_order():
    opts = [{"index": 0, "her": {"combo": 0, "rank": 0, "score": 12.0}, "total": 0.9},
            {"index": 1, "her": {"combo": 0, "rank": 1, "score": 10.0}, "total": 0.9},
            {"index": 2, "her": {"combo": 1, "rank": 0, "score": 30.0}, "total": 0.95},
            {"index": 3, "her": {"combo": 1, "rank": 1, "score": 1.0}, "total": None}]
    assert RK.rank(opts) == [2, 1, 0, 3]
    assert RK.total_of({"furnishable": 1.0, "shape": 0.5, "structure": None}) == round((0.6 + 0.125) / 0.85, 4)
    assert RK.structure_value({"max_util": 0.8, "p99_util": 0.5}) == 1.0
    assert RK.structure_value({"max_util": 4.0, "p99_util": 1.25}) == round((0.25 + 0.8) / 2, 4)


def test_the_sizes_are_judged_against_the_ranges_the_document_shows():
    """2026-12-19: for a regulation's mix that asks for it the page hands the Apartment Mix engine narrower ranges than
    the ones shown (web `building/mixRanges.ts`); the document it sends for ranking keeps the ranges shown, and those
    are what `sizes_of` holds an apartment against, on either variant of the Bavarian set."""
    from stc_studio import regulations as RG
    mr = RG.get("bavaria-wfb-2023")["mix_ranges"]["variants"]
    units = [{"id": "u1", "typeName": "2r", "area": 44.3}, {"id": "u2", "typeName": "2r", "area": 57.99},
             {"id": "u3", "typeName": "5r", "area": 94.0}, {"id": "u4", "typeName": "4r", "area": 89.004},
             {"id": "u5", "typeName": "1r", "area": 34.9}]
    option = {"floors": [{"floor": 0, "units": units}]}
    out = {}
    for name, v in mr.items():
        doc = {"types": [{"name": n, "minArea": r[0], "targetArea": r[1], "maxArea": r[2]} for n, r in v["ranges"].items()]}
        out[name] = [a["unit"] for a in RK.sizes_of(doc, option)["apartments"]]
    # the engine's own gapless ranges would be 44.21 to 55.24 for two rooms and 93.68 to 100 for five: not held here
    assert out == {"as_today": ["u1", "u3", "u5"], "gapless": ["u5"]}


def test_fewer_apartments_outside_their_range_first():
    """The regulation flow: the Apartment Mix engine holds a type's area range only within its own tolerance, so Floor
    counts the apartments outside the mix's ranges and takes a floor plan with fewer of them first."""
    types = [{"name": "1r", "minArea": 38, "maxArea": 42}, {"name": "2r", "minArea": 54, "maxArea": 58}, {"name": "odd", "minArea": "x"}]
    unit = lambda i, t, a: {"id": f"u{i}", "typeName": t, "area": a}   # noqa: E731
    doc = {"types": types, "options": [
        {"index": 0, "floors": [{"floor": 0, "units": [unit(1, "1r", 43.467), unit(2, "2r", 56.0)]}, {"floor": 1, "units": [unit(3, "2r", 60.4)]}]},
        {"index": 1, "floors": [{"floor": 0, "units": [unit(1, "1r", 42.004), unit(2, "2r", 54.0), unit(3, "6r", 300.0), unit(4, "odd", 1.0)]}]},
        {"index": 2, "floors": []}]}
    s0, s1, s2 = (RK.sizes_of(doc, o) for o in doc["options"])
    assert s0["outside"] == 2 and s0["apartments"] == [
        {"storey": 0, "unit": "u1", "type": "1r", "area": 43.467, "min": 38.0, "max": 42.0},
        {"storey": 1, "unit": "u3", "type": "2r", "area": 60.4, "min": 54.0, "max": 58.0}]
    assert s1 == {"outside": 0, "apartments": []} and s2 == {"outside": 0, "apartments": []}     # rounding, the range's ends, a type the mix does not name
    # the order: `rank`'s first two groups stay, inside them the count, then `rank`'s own order
    rows = [{"index": 0, "sizes": {"outside": 2}}, {"index": 1, "sizes": {"outside": 0}}, {"index": 2, "sizes": {"outside": 0}},
            {"index": 3, "sizes": {"outside": 0}, "locks": {"kept": False}}, {"index": 4, "sizes": {"outside": 0}, "furnishable": {"impossible": {"count": 1}}},
            {"index": 5}]
    assert RK.by_sizes(rows, [0, 1, 2, 5, 4, 3]) == [1, 2, 5, 0, 4, 3]
    assert RK.by_sizes(rows, [2, 0, 5, 1, 4, 3]) == [2, 5, 1, 0, 4, 3]
    # only a project whose criteria hold the ticked living-area line is ranked so
    from stc.floorplan import extra_checks as EX
    assert RK.sizes_matter({"criteria": [{"id": EX.AREA, "ticked": True}]}) is True
    assert RK.sizes_matter({"criteria": [{"id": EX.AREA, "ticked": False}, {"id": "min-room-area", "ticked": True}]}) is False
    assert RK.sizes_matter({}) is False and RK.sizes_matter(None) is False


def _two_options() -> dict:
    exp = _export()
    o = exp["options"][0]
    return dict(exp, options=[dict(o, index=0, combo=0, rank=0), dict(o, index=1, combo=1, rank=0, score=o["score"] + 1)])


@pytest.fixture(scope="module")
def routes():
    A.load_routes(ROOT)


def _call(body) -> tuple[int, dict]:
    st, ctype, data = A.call_route("POST", "/api/studio/subdivision_scores", {}, body)
    return st, json.loads(data)


def test_the_routes_answer(env, routes, monkeypatch, tmp_path):
    from stc.structure import client as SC
    monkeypatch.setattr(RK, "_ST", {"done": {}, "queue": [], "thread": None, "busy": None})
    monkeypatch.setenv("STC_STRUCTURE_ENGINE", "standin")
    monkeypatch.delenv("STC_STRUCTURE_PYTHON", raising=False)
    doc = _two_options()
    st, r = _call({"folder": str(env["p"]), "doc": doc})
    assert st == 200, r
    assert r["format"] == RK.FORMAT and r["weights"] == RK.WEIGHTS and sorted(r["order"]) == [0, 1]
    assert r["archive"]["lookup"] and r["seconds"]["total"] < 30
    for o in r["options"]:
        assert o["apartments"] == 21 and o["furnishable"]["yes"] == 21 and 0 < o["shape"]["value"] <= 1   # 20 before 479ee77a
        assert set(o["shape"]["parts"]) == {"compact", "corners", "facade", "depth"}
        assert o["structure"]["state"] in ("pending", "done")
    assert [o["index"] for o in sorted(r["options"], key=lambda o: o["rank"])] == r["order"]
    assert r["order"][0] == 0                      # equal scores: her score breaks the tie
    assert RK.structure_idle(300)
    st, r = _call({"folder": str(env["p"]), "doc": doc})
    assert st == 200 and r["structure_pending"] == 0
    for o in r["options"]:
        s = o["structure"]
        assert s["state"] == "done" and s["engine"] == "standin" and 0 <= s["value"] <= 1, s
    # without an engine: not available, with the reason, and no number (H22: the engine is the structure service's, so
    # "no engine" is a service address nothing answers at)
    monkeypatch.delenv("STC_STRUCTURE_ENGINE")
    import socket
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        monkeypatch.setenv(SC.ENV_SERVICE, f"http://127.0.0.1:{s.getsockname()[1]}")
    st, r = _call({"folder": str(env["p"]), "doc": doc})
    assert st == 200
    for o in r["options"]:
        assert o["structure"]["state"] == "not available" and o["structure"]["value"] is None and o["structure"]["why"]
        assert o["structure"]["why"].startswith("the structure service is not running"), o["structure"]
    st, r = _call({"folder": str(env["p"]), "doc": {"options": "no"}})
    assert st == 400 and "error" in r


def _mix(body) -> tuple[int, dict]:
    st, ctype, data = A.call_route("POST", "/api/studio/mix_scores", {}, body)
    return st, json.loads(data)


def test_the_mix_route_answers_without_a_project(env, routes, monkeypatch):
    """Q9: `mix_scores {doc}` ranks the Mix's options as Floor ranks a Generate, without a project: the master's brief
    files, no locks, the archive alone for furnishable, the documents kept apart from the studio's, {key} asks again,
    409 when the key is not held, 400 for a bad doc or too many options; the project route keeps its own documents."""
    monkeypatch.setattr(RK, "_ST", {"done": {}, "queue": [], "thread": None, "busy": None})
    monkeypatch.setattr(RK, "_DOCS", {})
    monkeypatch.setattr(RK, "_MIX_DOCS", {})
    monkeypatch.setenv("STC_STRUCTURE_ENGINE", "standin")
    monkeypatch.delenv("STC_STRUCTURE_PYTHON", raising=False)
    doc = _two_options()
    st, r = _mix({"doc": doc})
    assert st == 200, r
    assert r["format"] == RK.FORMAT and r["files"] == "master" and r["locked"] is None and sorted(r["order"]) == [0, 1]
    for o in r["options"]:
        f = o["furnishable"]
        assert o["apartments"] == 21 and f["available"] and f["stretched"]["ready"] is False and "locks" not in o
        assert 0 < o["shape"]["value"] <= 1 and o["structure"]["state"] in ("pending", "done")
    assert list(RK._MIX_DOCS) == [r["key"]] and not RK._DOCS
    assert RK.structure_idle(300)
    st, again = _mix({"key": r["key"]})
    assert st == 200 and again["key"] == r["key"] and again["structure_pending"] == 0
    assert all(o["structure"]["state"] == "done" for o in again["options"])
    st, p = _call({"folder": str(env["p"]), "doc": dict(doc, studio=True)})      # the project route: its own documents and files
    assert st == 200 and p["files"] == "project" and list(RK._DOCS) == [p["key"]] and list(RK._MIX_DOCS) == [r["key"]]
    assert len(RK._INDEX) <= RK.INDEX_KEPT
    st, e = _call({"folder": str(env["p"]), "key": "0" * 64})
    assert st == 409 and e["resend"]
    st, e = _mix({"key": p["key"]})                              # a studio document is not the Mix's
    assert st == 409 and e["resend"]
    st, e = _mix({"doc": {"options": "no"}})
    assert st == 400 and "error" in e
    st, e = _mix({"doc": dict(doc, options=[doc["options"][0]] * (RK.MIX_OPTIONS_MAX + 1))})
    assert st == 400 and str(RK.MIX_OPTIONS_MAX) in e["error"]


def test_the_mix_runs_queue_behind_the_studios(monkeypatch):
    """Q9: the Mix's structure runs go behind every run queued; a studio Generate still goes first."""
    monkeypatch.setenv("STC_STRUCTURE_ENGINE", "standin")
    monkeypatch.delenv("STC_STRUCTURE_PYTHON", raising=False)
    monkeypatch.setattr(RK, "_read_kept", lambda home, sha: None)
    monkeypatch.setattr(RK, "structure_request", lambda doc, o: {"export": {"o": o["index"], "d": doc["d"]}})
    st = {"done": {}, "queue": [("s1", {}), ("s2", {})], "thread": object(), "busy": None}     # a worker is running
    monkeypatch.setattr(RK, "_ST", st)
    mixdoc = {"d": "mix", "options": [{"index": 0, "floors": [1]}, {"index": 1, "floors": [1]}]}
    got = RK.structure_scores(mixdoc, [0, 1], home=".", behind=True)
    mixed = [s for s, _r in st["queue"][2:]]
    assert [s for s, _r in st["queue"][:2]] == ["s1", "s2"] and len(mixed) == 2
    assert [got[0]["queue"], got[1]["queue"]] == [2, 3]
    RK.structure_scores(mixdoc, [1, 0], home=".", behind=True)   # asked again: the places are kept
    assert [s for s, _r in st["queue"][2:]] == mixed
    studio = {"d": "studio", "options": [{"index": 0, "floors": [1]}]}
    RK.structure_scores(studio, [0], home=".")
    assert [s for s, _r in st["queue"][1:3]] == ["s1", "s2"] and [s for s, _r in st["queue"][3:]] == mixed


def _no_why_code(f: dict) -> dict:
    out = {k: v for k, v in f.items() if k != "why_code"}
    if isinstance(out.get("stretched"), dict):
        out["stretched"] = {k: v for k, v in out["stretched"].items() if k != "why_code"}
    return out


def test_option_scores_equal_the_studios(env, routes, monkeypatch):
    """2026-12-13: the library's `stc.floorplan.option_scores.scores` (the Mix's scores without the studio) answers what
    the studio's `mix_scores` route answers without its structure part, on the test building's two options: the same
    lookup, per option the same briefs' counts, furnishable (the archive alone: `stretched` False, since 2026-12-18 the
    library's default is the stretched count, `stc/tests/unit/test_stretched_count.py`), shape, the criteria `more`,
    total and rank, and the same order. The library reads the same kept own-shape result (`<home>/scratch/own_shape/`) and the same
    store of facts as the studio (the test's copy)."""
    from stc.floorplan import option_scores as OS
    monkeypatch.setattr(RK, "_MIX_DOCS", {})
    monkeypatch.setattr(OS, "_INDEX", {})
    doc = _two_options()
    st, r = _mix({"doc": doc, "structure": False})
    assert st == 200, r
    got = OS.scores(doc, home=env["home"], store=env["store"], stretched=False)     # the route's furnishable: the archive alone
    assert got["archive"]["lookup"] and got["archive"]["lookup"] == r["archive"]["lookup"]
    assert got["archive"]["state"] == r["archive"]["state"] and got["key"] == r["key"] and got["files"] == r["files"] == "master"
    assert got["order"] == r["order"] and got["weights"] == r["weights"] == RK.WEIGHTS
    assert [o["index"] for o in got["options"]] == [o["index"] for o in r["options"]] == [0, 1]
    for a, b in zip(got["options"], r["options"]):
        for k in ("her", "apartments", "unassigned", "furnishable", "shape", "more", "total", "rank"):
            # (the studio's rows carry `why_code` beside a `why`, the German version, merge 2; the scores are the same)
            assert a[k] == (_no_why_code(b[k]) if k == "furnishable" else b[k]), (a["index"], k)
        assert b["structure"]["state"] == "not asked" and "structure" not in a
        assert a["furnishable"]["available"] and a["furnishable"]["stretched"]["ready"] is False
        assert len(a["shape"]["by_unit"]) == 21


def test_the_structure_score_lives_in_stc():
    """2026-12-13: the structure request and score of an option are `stc.structure.options` (the structure service loads
    it by file path for the Mix); the studio's names are those, and its fill's request format and options are the same."""
    import ast
    from stc.structure import formats as SF
    from stc.structure import options as SO
    from stc_studio import fill as F
    assert RK.structure_request is SO.structure_request and RK.structure_value is SO.structure_value and RK.request_sha is SO.request_sha
    assert SO.OPTIONS == F.OPTIONS and SO.REQUEST == F.REQUEST == SF.REQUEST
    tree = ast.parse(Path(SO.__file__).read_text(encoding="utf-8"))
    mods = {a.name.split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names} | \
           {n.module.split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.ImportFrom) and n.module}
    assert mods <= {"__future__", "hashlib", "json"}, mods     # the standard library only
