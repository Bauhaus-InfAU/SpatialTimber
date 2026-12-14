"""H243: the designer of a further interior is shown every accepted interior of the pair alike: an archive interior, placed
on the arrangement the pair is designed on, is shown as a staged one is (a layout file for --existing, in the run folder's
`existing/` and `brief.json`), the run is an alternative run, and of interiors that do not differ from each other (door
variants) one is shown (the count's `kept`). The plans are interiors of the list v2 (`h242_pair_interiors.json`), the briefs
those of `scratch/archive_refill_v3/briefs` (`h243_briefs.json`, written by scratch/H243/fixture.py), so the test needs
nothing outside the repo. No judging, no furniture program, no model run (the run folder is prepared only)."""
from __future__ import annotations

from stc import config  # rebuild R1

import argparse
import json
import sys
from pathlib import Path

from stc.archive import refill as RF
from stc.floorplan import brief as B
from stc.floorplan import run as RN

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(config.library_root() / "tools" / "refill"))
sys.path.insert(0, str(config.library_root() / "tools" / "rounds"))
import batch as BT  # noqa: E402

DATA = json.loads((Path(__file__).with_name("h242_pair_interiors.json")).read_text(encoding="utf-8"))["pairs"]
BRIEFS = json.loads((Path(__file__).with_name("h243_briefs.json")).read_text(encoding="utf-8"))["briefs"]


def _archive(slug):
    return [(m["id"], m["plan"]) for m in DATA[slug]["members"] if m["source"].startswith("archive")]


def _home(tmp_path):
    """A home of its own: r0001-1r has one archive interior (r0300-1r's) and none staged; r0002-3r has two archive door
    variants (r0037-3r's); r0003-2r has nothing. The briefs of the first two are written as the batch would find them."""
    h = tmp_path / "home"
    st = h / "scratch" / "archive_refill"
    pairs = [("r0001-1r", "r0300-1r", "1r", _archive("r0300-1r")), ("r0002-3r", "r0037-3r", "3r", _archive("r0037-3r")),
             ("r0003-2r", "r0037-3r", "2r", [])]
    shapes, rows, ip = [], [], {}
    for i, (slug, src, typ, arch) in enumerate(pairs):
        key = DATA[src]["outline_key"]
        sid = str(i + 1) * 64
        shapes.append({"shape_id": sid, "outline_key": key, "type": typ, "n_apartments": 30})
        rows.append({"pair": f"{key}|{typ}", "rank": i + 1, "outline_key": key, "type": typ, "occurrences": 40 - i,
                     "complying_now": len(arch), "complying_ids": [x for x, _p in arch], "in_80": True})
        ip.update({x: {"plan": pl, "cured": False} for x, pl in arch})
        if arch:
            (st / "briefs").mkdir(parents=True, exist_ok=True)
            (st / "briefs" / f"{slug}.brief.json").write_text(json.dumps(BRIEFS[src]), encoding="utf-8")
            (st / "briefs" / f"{slug}.variant.json").write_text(json.dumps({"shape_id": sid}), encoding="utf-8")
    (h / "scratch" / "H174").mkdir(parents=True)
    (h / "scratch" / "H174" / "shapes.json").write_text(json.dumps({"shapes": shapes}), encoding="utf-8")
    (st / "interiors.json").write_text(json.dumps({"interiors": ip}), encoding="utf-8")
    from stc.floorplan import tools as T
    (st / "list.json").write_text(json.dumps({"interior_plans": "scratch/archive_refill/interiors.json", "furniture_set": T.furniture_set_in_use(None),
                                              "pairs": rows}), encoding="utf-8")
    return h


def _args(lst, dry=True):
    return argparse.Namespace(furniture_set=None, to_design=str(lst), unfit=None, effort="low", effort_retry="medium", effort_hard=None, model="opus",
                              prompt="fast", target=2, retries=2, types=None, pairs=None, only=None, runs=None, workers=2, dry_run=dry, skip_impossible=False)


def _pair(b, slug):
    return next(p for p in b.pairs if RF.pair_slug(p) == slug)


def _shown(b, slug):
    p = _pair(b, slug)
    pd = b.stage / "runs" / slug
    c = b.count(p)
    nt, un = b.slots(p, c, pd)
    nx = RF.next_run(pd, nt, b.a.retries, furniture_set=b.fset, uncounted=un)
    bp, _meta = b.brief(p)
    return p, c, nx, bp, b.shown_of(p, c, pd, nx["k"], un, brief=B.load(bp))


def test_a_pair_with_one_archive_interior_gets_an_alternative_run_that_shows_it(tmp_path, monkeypatch):
    h = _home(tmp_path)
    b = BT.Batch(h, _args(h / "scratch/archive_refill/list.json", dry=False))
    (ha, pa), = _archive("r0300-1r")
    p, c, nx, bp, sh = _shown(b, "r0001-1r")
    assert c["count"] == 1 and c["kept"] == [ha] and nx == {"do": "run", "k": 1, "a": 1, "n": 1, "run": "i1a1"}
    assert [(x["name"], x["id"], x["source"]) for x in sh["shown"]] == [("A1", ha, "archive")] and sh["not_shown"] == []
    assert "placed on the brief under id" in sh["shown"][0]["how"]
    f, = sh["files"]
    assert f == b.stage / "runs" / "r0001-1r" / "A1.layout.json"
    lay = json.loads(f.read_text(encoding="utf-8"))
    assert lay["variant"] == "A1" and lay["shape_id"] == B.load(bp)["id"] and lay["concept"] is None
    # the placed plan is the archive's: in the key frame it reads the stored room types (agreement 1.0)
    assert RF.agreement_key(p["outline_key"], RF.to_key_frame(lay, p["outline_key"])[0], pa) == 1.0
    # in the form a staged one has: the same entry in the run's brief as the E<k> file of a staged run
    pd2 = tmp_path / "staged_pair"
    (pd2 / "i1a1" / "result").mkdir(parents=True)
    (pd2 / "i1a1" / "refill.json").write_text(json.dumps({"outcome": "staged", "variant": "V1", "hash": "x"}), encoding="utf-8")
    (pd2 / "i1a1" / "result" / "V1.layout.json").write_text(json.dumps(dict({k: lay[k] for k in ("grid", "legend", "doors")}, shape_id=lay["shape_id"],
                                                                             variant="V1", concept="an idea", message="m")), encoding="utf-8")
    e, = b.existing_of(pd2, before=2)
    ea, ee = RN._plan_entry(f, "differ"), RN._plan_entry(e, "differ")
    assert set(ea) == set(ee) and set(ea["layout"]) == set(ee["layout"]) and ea["name"] == "A1" and ee["name"] == "E1"
    # the run: alternative, the archive interior given as --existing; the run folder (prepared only, no agent started)
    out = tmp_path / "run_i1a1"
    cmd = b.command(bp, out, sh["files"], "low")
    assert cmd[cmd.index("--mode") + 1] == "alternative" and cmd[cmd.index("--existing") + 1] == str(f)
    from stc.cli import main
    from stc.evals.measures import furnsets as FS
    monkeypatch.setattr(FS, "_process", [FS._process[0]])   # `stc` switches its process's furniture set; this test runs it in pytest's process (H248)
    assert main(cmd[3:] + ["--prepare-only"]) == 0
    run = json.loads((out / "run.json").read_text(encoding="utf-8"))
    assert run["mode"] == "alternative" and run["inputs"]["existing"] == [str(f.resolve())]
    rb = json.loads((out / "designer" / "brief.json").read_text(encoding="utf-8"))
    ex, = rb["existing_designs"]
    assert ex["name"] == "A1" and ex["role"] == "differ" and ex["layout"]["grid"] == lay["grid"] and ex["layout"]["legend"] == lay["legend"]
    assert json.loads((out / "designer" / "existing" / "A1.layout.json").read_text(encoding="utf-8"))["grid"] == lay["grid"]
    prompt = (out / "designer" / "prompt.md").read_text(encoding="utf-8")
    assert "Design an alternative" in prompt and "(in `brief.json` and `existing/`: A1)" in prompt and "Design a new plan" not in prompt
    # the designer's check prints the agreement with A1: the archive interior itself agrees fully
    shape, _fit, _n = B.shape_of(rb)
    from stc.floorplan import tools as T
    ag, = T.agreements(rb, {k: lay[k] for k in ("grid", "legend", "doors")}, shape)
    assert ag["with"] == "A1" and ag["agreement"] == 1.0 and ag["distinct_below_0.85"] is False


def test_of_two_archive_door_variants_one_is_shown(tmp_path):
    h = _home(tmp_path)
    b = BT.Batch(h, _args(h / "scratch/archive_refill/list.json", dry=False))
    (h1, _p1), (h2, _p2) = _archive("r0037-3r")
    _p, c, nx, _bp, sh = _shown(b, "r0002-3r")
    assert c["count"] == 1 and c["kept"] == [h1] and h2 in c["repeats"] and nx["do"] == "run"
    assert [(x["name"], x["id"]) for x in sh["shown"]] == [("A1", h1)] and len(sh["files"]) == 1 and sh["not_shown"] == []
    assert not (b.stage / "runs" / "r0002-3r" / "A2.layout.json").exists()


def test_a_pair_with_nothing_gets_a_new_run_as_before(tmp_path):
    h = _home(tmp_path)
    b = BT.Batch(h, _args(h / "scratch/archive_refill/list.json", dry=False))
    p = _pair(b, "r0003-2r")
    c = b.count(p)
    sh = b.shown_of(p, c, b.stage / "runs" / "r0003-2r", 1, set(), brief=None)
    assert c["count"] == 0 and sh == {"files": [], "shown": [], "not_shown": []}
    cmd = b.command(Path("brief.json"), Path("out"), sh["files"], "low")
    assert "--mode" not in cmd and "--existing" not in cmd


def test_the_dry_run_names_the_mode_and_what_is_shown_per_pair_and_writes_nothing(tmp_path, capsys):
    h = _home(tmp_path)
    b = BT.Batch(h, _args(h / "scratch/archive_refill/list.json"))
    (ha, _pa), = _archive("r0300-1r")
    (h1, _p1), _x = _archive("r0037-3r")
    before = sorted(str(x) for x in h.rglob("*"))
    assert b.run() == 0
    assert sorted(str(x) for x in h.rglob("*")) == before
    lines = {ln.split(" ")[0]: ln for ln in capsys.readouterr().out.splitlines() if ln.startswith("r000")}
    assert f"mode alternative shown A1 (archive {ha[:12]}): its stored plan placed on the brief under id" in lines["r0001-1r"]
    assert f"mode alternative shown A1 (archive {h1[:12]}): its stored plan placed on the brief under id" in lines["r0002-3r"]
    assert "A2" not in lines["r0002-3r"] and "NOT SHOWN" not in lines["r0001-1r"] + lines["r0002-3r"]
    assert lines["r0003-2r"].endswith(", mode new")
    rows = b.plan(RF.work_list(b.pairs, b.designed(), 2, count=lambda p: b.count(p)["count"]))
    assert b.plan_modes(rows) == {"mode_new": 1, "mode_alternative": 2, "shown_archive": 2, "shown_staged": 0, "not_shown": 0}
