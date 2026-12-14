"""Builds the two neutral test buildings T1-bar and T2-core (rebuild round R4) in stc/tests/fixtures/ from an archive pool.

Run with the hub's stc on PYTHONPATH (or installed), from anywhere:

    python stc/tools/fixtures/build_fixtures.py --pool <archive folder> --runs <brief runs folder> [--app] [--out <folder>]

--pool is the archive the slice is cut from (only read): in R4 the `archive/` of `git archive 741bdc6e` of the old
Building Composer clone; after R3 the archive with neutral labels, so the slice is cut again. --runs holds one folder
per building as `stc brief new --out` leaves it (with `app_run/`); with --app they are made there again first.
--out defaults to stc/tests/fixtures of this checkout. The page's tests get a copy of the two brief.json files in
apps/studio/web/tests/fixtures/briefs/<name>/.

Steps:
1. Brief folders. With `--app` the two briefs are made again by the studio's own command, `stc brief new ... --app`
   (the subdivision app, headless, at its pinned commit, through `stc.briefs.app`; the app clone and tsx come from
   STC_CLONE_SUBDIVISION_APP and STC_TSX). Without `--app` the folders already in runs/briefs/ are used. The command
   lines are in BRIEFS below. Each folder (brief.json, brief.schema.json, subdivisions.json) is copied to
   fixtures/<name>/brief/ in the layout of briefs/<id>/.
2. The app export of each building (`subdivisions.json` -> `app_export`, format apartment-mix-layouts, the format of
   the old export_A40_3st.json) is written as fixtures/<name>/export.json, with the run's export.meta.json beside it.
3. The archive slice (fixtures/archive/, an STC_HOME): the pool shapes whose outline key is the outline key of an
   apartment of options 0 and 1 of either building (keys from `stc.serve.studio.briefs.apartment_briefs`, the code the
   studio uses), at most CAP placements per outline key (by pl_id), their drawings (and the drawings they were completed
   from), every table and measure line that names one of the selected placements, drawings or shapes, the blobs those
   lines name, the rule sets and the stamps (measure_runs, rulesets), relabelled to today's measure labels (R3,
   `stc archive relabel`). Left out: shape_links (links to the paper's brief
   records), removed, imports, releases, events. The pool (code/archive, the export of the base commit) is only read.
4. fixtures/manifest.json: sha256 of every file, the counts, and how many lines of the slice still name a paper brief.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

HUB = Path(__file__).resolve().parents[3]
POOL = Path()                           # the pool, read only (--pool)
RUNS = Path()                           # stc brief new outputs, one folder per building (--runs)
OUT = HUB / "stc" / "tests" / "fixtures"
PAGE = HUB / "apps" / "studio" / "web" / "tests" / "fixtures" / "briefs"
SLICE = "neutral_archive"               # the slice's folder in OUT (an STC_HOME)
MANIFEST = "neutral_manifest.json"
CAP = 12                                # placements per outline key in the slice
OPTIONS = (0, 1)
HEX64 = re.compile(rb"[0-9a-f]{64}")
PAPER = re.compile(rb"(?i)(?<![0-9a-f])(a40|b30|d32)(?![0-9a-f])")

BRIEFS = {
    "T1-bar": ["--outline", "32.5x12.5", "--origin=-16.25,-10", "--core=-2.5,-3.75,2.5,2.5:stair-wrap",
               *[f"--support={x},{y}" for y in (2.5, -10) for x in (-16.25, -9.375, -2.5, 2.5, 9.375, 16.25)],
               "--storeys", "3", "--storey-height", "2.8", "--mix", "10/20/30/30/10", "--id", "T1-bar",
               "--description", "Neutral test building T1-bar: a plain 32.5 x 12.5 m bar of three storeys with one stair core on the north facade"],
    "T2-core": ["--outline", "36.25x13.75", "--origin=-18.125,-10",
                "--core=-10.625,-2.5,-5.625,3.75:stair-wrap", "--core=4.375,-2.5,9.375,3.75:stair-wrap",
                *[f"--support={x},{y}" for y in (3.75, -10) for x in (-18.125, -14.375, -10.625, -5.625, -0.625, 4.375, 9.375, 13.75, 18.125)],
                "--storeys", "3", "--storey-height", "2.8", "--mix", "30/30/10/20/10", "--id", "T2-core",
                "--description", "Neutral test building T2-core: a 36.25 x 13.75 m bar of three storeys with two stair cores on the north facade"],
}


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def make_briefs() -> None:
    from stc.cli import main
    for name, args in BRIEFS.items():
        out = RUNS / name
        if out.exists():
            shutil.rmtree(out)
        rc = main(["brief", "new", "--out", str(out), *args, "--app"])
        if rc not in (0, None):
            raise SystemExit(f"stc brief new for {name} failed ({rc})")


def apartments(export: dict, i: int) -> dict:
    """{apartment id: brief} of option i, ids F<floor>-<nn> as jobs_project and archive_env give them."""
    from stc.floorplan.apartment_briefs import apartment_briefs
    o = export["options"][i]
    ids = {f"{fl['floor']}/{u['id']}": f"F{fl['floor'] + 1}-{k + 1:02d}" for fl in o["floors"] for k, u in enumerate(fl["units"])}
    return apartment_briefs(dict(export, options=[o], plans=[], current=None), ids, "r4")["briefs"]


def jsonl(p: Path):
    for ln in p.read_bytes().splitlines():
        if ln.strip():
            yield ln


def build_slice(keys: dict) -> dict:
    """keys: {outline key: [(building, option, apartment)]}. Writes OUT/archive; returns the counts."""
    home = OUT / SLICE
    dst = home / "archive"
    shapes = {}
    for f in (POOL / "shapes").glob("*/*.json"):
        d = json.loads(f.read_bytes())
        if d["outline_key"] in keys:
            shapes[d["shape_id"]] = f
    pls = defaultdict(list)
    for ln in jsonl(POOL / "tables" / "placements.jsonl"):
        p = json.loads(ln)
        if p["shape_id"] in shapes:
            pls[json.loads(shapes[p["shape_id"]].read_bytes())["outline_key"]].append(p)
    chosen = []
    for k in sorted(pls):
        chosen += sorted(pls[k], key=lambda p: p["pl_id"])[:CAP]
    pl_ids = {p["pl_id"] for p in chosen}
    used_shapes = {p["shape_id"] for p in chosen}
    hashes = set()
    for p in chosen:
        hashes |= {p["hash"], p["drawn_hash"]}
    todo = list(hashes)
    while todo:                                   # drawings and the drawings they were completed from
        h = todo.pop()
        f = POOL / "drawings" / h[:2] / f"{h}.json"
        if not f.is_file():
            continue
        d = json.loads(f.read_bytes())
        for k in ("completed_from",):
            if isinstance(d.get(k), str) and d[k] not in hashes:
                hashes.add(d[k])
                todo.append(d[k])
    ids = {x.encode() for x in pl_ids | hashes | used_shapes}
    if home.exists():
        shutil.rmtree(home)
    n = Counter()
    for s in used_shapes:
        t = dst / "shapes" / s[:2] / f"{s}.json"
        t.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(shapes[s], t)
        n["shapes"] += 1
    for h in sorted(hashes):
        f = POOL / "drawings" / h[:2] / f"{h}.json"
        if f.is_file():
            t = dst / "drawings" / h[:2] / f"{h}.json"
            t.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, t)
            n["drawings"] += 1
    blobs = set()
    skip = {"shape_links.jsonl", "removed.jsonl", "imports.jsonl", "events.jsonl"}
    whole = {"measure_runs.jsonl", "rulesets.jsonl"}
    tables = sorted((POOL / "tables").rglob("*.jsonl")) + sorted((POOL / "measures").rglob("*.jsonl"))
    for f in tables:
        rel = f.relative_to(POOL)
        if f.name in skip and rel.parts[0] == "tables":
            continue
        keep = []
        for ln in jsonl(f):
            if f.name in whole and rel.parts[0] == "tables":
                ok = True
            elif not (set(HEX64.findall(ln)) & ids):
                ok = False
            else:
                d = json.loads(ln)
                if "pl_id" in d:                                   # placements, geom/furn/qual lines, picks, event links
                    ok = d["pl_id"] in pl_ids
                elif d.get("family") == "shape" or rel.parts[0] == "measures":
                    ok = d.get("shape_id") in used_shapes
                elif "child" in d:                                 # lineage: the child is one of the slice's drawings
                    ok = (d["child"] or {}).get("hash") in hashes
                elif rel.parts[:2] == ("tables", "occurrences"):
                    ok = d.get("hash") in hashes
                else:
                    ok = True
            if ok:
                keep.append(ln)
                blobs |= {x.decode() for x in HEX64.findall(ln)}
        t = dst / rel
        if not keep and rel.parts[0] == "measures":              # an empty shard is left out
            continue
        t.parent.mkdir(parents=True, exist_ok=True)
        t.write_bytes(b"".join(x + b"\n" for x in keep))
        grp = rel.parts[1] if rel.parts[0] == "measures" else ("occurrences" if "occurrences" in rel.parts else rel.name)
        n[f"lines {rel.parts[0]}/{grp}"] += len(keep)
    for f in (POOL / "measures").glob("*/version.json"):
        t = dst / f.relative_to(POOL)
        t.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, t)
    for b in sorted(blobs):
        f = POOL / "blobs" / b
        if f.is_file():
            (dst / "blobs").mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, dst / "blobs" / b)
            m = POOL / "blobs" / f"{b}.meta.json"
            if m.is_file():
                shutil.copyfile(m, dst / "blobs" / m.name)
            n["blobs"] += 1
    shutil.copytree(POOL / "rulesets", dst / "rulesets")
    n["placements"] = len(chosen)
    n["outline keys with pool placements"] = len(pls)
    return dict(n)


def paper_lines(root: Path) -> dict:
    out = Counter()
    for f in root.rglob("*"):
        if f.is_file() and f.suffix in (".json", ".jsonl", ".md"):
            for ln in f.read_bytes().splitlines():
                if PAPER.search(ln):
                    out[f.relative_to(root).parts[0] if f.relative_to(root).parts[0] != "archive" else "/".join(f.relative_to(root).parts[:3])] += 1
    return dict(out)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", action="store_true", help="make the two briefs again with the headless subdivision app")
    ap.add_argument("--pool", required=True, help="the archive folder the slice is cut from (read only)")
    ap.add_argument("--runs", required=True, help="the folder of the stc brief new outputs, one per building")
    ap.add_argument("--out", help="where the fixtures go (default stc/tests/fixtures of this checkout)")
    a = ap.parse_args()
    global POOL, RUNS, OUT
    POOL, RUNS = Path(a.pool).resolve(), Path(a.runs).resolve()
    if a.out:
        OUT = Path(a.out).resolve()
    if a.app:
        make_briefs()
    OUT.mkdir(exist_ok=True)
    keys = defaultdict(list)
    summary = {}
    for name in BRIEFS:
        src = RUNS / name
        bdir = OUT / name / "brief"
        if bdir.exists():
            shutil.rmtree(bdir)
        bdir.mkdir(parents=True)
        for f in ("brief.json", "brief.schema.json", "subdivisions.json"):
            shutil.copyfile(src / f, bdir / f)
        sub = json.loads((src / "subdivisions.json").read_text(encoding="utf-8"))
        export = sub["app_export"]
        raw = src / "app_run" / "export.json"            # the app's own bytes, the export subdivisions.json embeds
        if sha(raw) != sub["app"]["export"]["sha256"]:
            raise SystemExit(f"{raw} is not the export {name}/subdivisions.json was made from")
        shutil.copyfile(raw, OUT / name / "export.json")
        shutil.copyfile(src / "app_run" / "export.meta.json", OUT / name / "export.meta.json")
        shutil.copyfile(src / "app_run" / "stub.json", OUT / name / "stub.json")      # the app's input (stc.briefs.new.stub_export)
        if not a.out:
            (PAGE / name).mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src / "brief.json", PAGE / name / "brief.json")
        opt = {}
        for i in OPTIONS:
            bs = apartments(export, i)
            for aid, b in bs.items():
                keys[b["extra"]["source"]["value"]["outline_key"]].append((name, i, aid))
            opt[i] = {aid: {"type": b["apartment_type"], "outline_key": b["extra"]["source"]["value"]["outline_key"],
                            "cells": sum(r.count(".") for r in b["outline"]["rows"]),
                            "size": [len(b["outline"]["rows"][0]), len(b["outline"]["rows"])],
                            "frame": b["extra"]["canonical_frame"]["value"]} for aid, b in bs.items()}
        summary[name] = {"options": len(export["options"]), "floors": export["building"]["floors"],
                         "cores": len(export["building"]["cores"]), "supports": len(export["building"]["supportPoints"]),
                         "apartments": opt}
    counts = build_slice(keys)
    # R3: the pool holds the labels of the research code; the slice's stored measures get today's (stc archive relabel)
    from stc.archive import relabel as RL
    RL.relabel(OUT / SLICE)
    subs = RL._subs(RL.load_map())
    counts = {next((k.replace(o, n) for o, n in subs.items() if o in k), k): v for k, v in counts.items()}
    # which apartments of the two buildings have interiors in the slice
    slice_keys = set()
    for f in (OUT / SLICE / "archive" / "shapes").glob("*/*.json"):
        slice_keys.add(json.loads(f.read_bytes())["outline_key"])
    for name in summary:
        for i, apts in summary[name]["apartments"].items():
            for aid, x in apts.items():
                x["in_slice"] = x["outline_key"] in slice_keys
    mine = [OUT / n for n in (*BRIEFS, SLICE)]
    files = {f.relative_to(OUT).as_posix(): sha(f) for d in mine for f in sorted(d.rglob("*")) if f.is_file()}
    man = {"what": "R4 neutral test buildings T1-bar and T2-core, made by stc/tools/fixtures/build_fixtures.py", "base_commit": "741bdc6ee47cd87d02bc46b12182f008c3b1c9b3",
           "cap_per_outline_key": CAP, "options_sliced": list(OPTIONS), "buildings": summary, "slice": counts,
           "lines naming a paper brief (a40, b30, d32)": {f"{d.name}/{k}": v for d in mine for k, v in paper_lines(d).items()}, "files": files}
    (OUT / MANIFEST).write_text(json.dumps(man, indent=1), encoding="utf-8")
    print(json.dumps({"slice": counts, "paper lines": man["lines naming a paper brief (a40, b30, d32)"],
                      "in slice": {n: {i: sum(x["in_slice"] for x in a.values()) for i, a in s["apartments"].items()} for n, s in summary.items()},
                      "files": len(files)}, indent=1))


if __name__ == "__main__":
    main()
