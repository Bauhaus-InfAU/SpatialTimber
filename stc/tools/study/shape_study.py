"""The shape study on a folder of subdivision app exports, as one command (H223; README.md beside this file).

    python tools/study/shape_study.py --exports <folder> --out <folder> [--earlier <output folder of an earlier run>]
        [--home <main clone>] [--procs 3] [--steps catalogue,screen,list,compare,fit] [--archive-index <json>]
        [--present-list <to_design.json>] [--stage <folder> ...] [--fit-limit 12] [--accept-fields a,b]

Steps (each resumable; a step reads the outputs of the steps before it from --out):
  compliance the accepted interiors: archive and stage judged under the master's files from the facts (compliance.json)
  catalogue  per setup the derivation (setups/<setup>.json, kept per export sha256), then shapes.json, summary.json, draw.json
  screen     the Composer's screen on every arrangement (screen.json, cached per arrangement in screen_cache.jsonl)
             and the divisions discarded by a proven-impossible arrangement (discard.json)
  list       the outline-and-type pairs that cover 80 % of the apartments on the divisions that remain (to_design.json)
  compare    against --earlier (compare.json)
  fit        the fit test: accepted interiors of other arrangements placed on each arrangement without one (fit.json)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO / "src"))
sys.path.insert(0, str(HERE))
import catalogue as C  # noqa: E402

SET = "furnisher-8130eaf"
STEPS = ("compliance", "catalogue", "screen", "list", "compare", "fit")


def dump(p: Path, obj, indent=1) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_bytes((json.dumps(obj, indent=indent, ensure_ascii=False) + "\n").encode("utf-8"))
    os.replace(tmp, p)


def log(out: Path, msg: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    with open(out / "study.log", "a", encoding="utf-8", newline="\n") as fh:
        fh.write(line + "\n")


# --------------------------------------------------------------------------------------------------- catalogue ---

def _derive_job(job):
    name, export, accept, dst = job
    t0 = time.time()
    try:
        r = C.derive_setup(name, Path(export), accept)
        dump(Path(dst), r, indent=None)
        return name, None, round(time.time() - t0, 1)
    except Exception as e:  # noqa: BLE001
        import traceback
        return name, f"{type(e).__name__}: {e}"[:1500] + " | " + traceback.format_exc()[-800:], round(time.time() - t0, 1)


def _winit(sys_path):
    for p in reversed(sys_path):
        if p not in sys.path:
            sys.path.insert(0, p)


def load_runs(out: Path) -> list[dict]:
    return [C.jf(p) for p in sorted((out / "setups").glob("*.json"))]


def step_catalogue(a, out: Path) -> None:
    import hashlib
    ex = C.find_exports(a.exports)
    if len(ex) != 72 and not a.allow_missing:
        raise C.StudyError(f"{len(ex)} setups in {a.exports}, expected 72 (give --allow-missing to study fewer)")
    for n in ex:
        C.parse_setup(n)
    todo = []
    for name, p in ex.items():
        dst = out / "setups" / f"{name}.json"
        if dst.is_file():
            old = C.jf(dst)
            if old.get("export_sha256") == hashlib.sha256(p.read_bytes()).hexdigest():
                continue
        todo.append((name, str(p), tuple(a.accept_fields), str(dst)))
    for stale in (out / "setups").glob("*.json") if (out / "setups").is_dir() else []:
        if stale.stem not in ex:
            raise C.StudyError(f"{stale} is not among the exports of {a.exports}: use a fresh --out")
    log(out, f"catalogue: {len(ex)} setups, {len(todo)} to derive ({a.procs} processes)")
    errors = []
    if todo:
        if a.procs <= 1:
            res = map(_derive_job, todo)
        else:
            import multiprocessing as mp
            pool = mp.get_context("spawn").Pool(a.procs, initializer=_winit, initargs=(list(sys.path),))
            res = pool.imap_unordered(_derive_job, todo)
        for name, err, secs in res:
            log(out, f"  {name}: {'ERROR ' + err if err else 'ok'} ({secs} s)")
            if err:
                errors.append((name, err))
        if a.procs > 1:
            pool.close()
            pool.join()
    if errors:
        raise C.StudyError(f"{len(errors)} setups could not be read; first: {errors[0][0]}: {errors[0][1][:600]}")
    runs = load_runs(out)
    if a.archive_index:
        ai = C.jf(a.archive_index)
        ai_src = str(a.archive_index)
    else:
        passing = {}
        cp = out / "compliance.json"
        if cp.is_file():
            for r in C.jf(cp)["accepted"]:
                k = (r["outline_key"], r["apt_type"])
                passing[k] = passing.get(k, 0) + 1
        ai = C.archive_index_fresh(a.home, passing)
        ai_src = "the archive now" + (" with the complying interiors of compliance.json" if passing else "")
        dump(out / "archive_index.json", ai)
    doc, summ, draw = C.aggregate(runs, ai, what=str(a.exports))
    summ["archive_index"] = ai_src
    dump(out / "shapes.json", doc)
    dump(out / "summary.json", summ)
    dump(out / "draw.json", draw, indent=None)
    log(out, "catalogue: " + json.dumps(summ["totals"]))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--exports", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--earlier", default=None, help="the output folder of an earlier run of this tool (or H174's folder) to compare with")
    ap.add_argument("--home", default=None, help="the main clone (archive, scratch/archive_refill); default: the clone this tool lies in")
    ap.add_argument("--procs", type=int, default=3)
    ap.add_argument("--steps", default=",".join(STEPS))
    ap.add_argument("--archive-index", default=None, help="H174's archive_index.json form; default: read the archive now")
    ap.add_argument("--present-list", default=None, help="the refill list in force (ranks for ties, and the comparison of the list)")
    ap.add_argument("--unfit", default=None, help="the unfit list whose hand proofs apply (default: the repo's list of the set)")
    ap.add_argument("--hand-by", choices=("variant_id", "shape_id"), default="variant_id",
                    help="a hand proof of the unfit list holds for its variant ids (default, H209) or only for its own shape ids (H216's reading)")
    ap.add_argument("--stage", action="append", default=None, help="stage folders of designed interiors (default: <home>/scratch/archive_refill/designed and cured)")
    ap.add_argument("--facts", default=None, help="the facts cache (default: <out>/facts.sqlite)")
    ap.add_argument("--screen-cache", default=None, help="the screen's cache, one line per arrangement and rule set (default: <out>/../screen_cache.jsonl, shared by runs)")
    ap.add_argument("--fit-limit", type=int, default=12, help="at most this many accepted interiors tried per arrangement (most frequent arrangements' first)")
    ap.add_argument("--fit-facts", default=None, help="the facts of the placed plans (default: <out>/../fit_facts.sqlite, shared by runs)")
    ap.add_argument("--fit-max-tasks", type=int, default=None, help="measure at most this many placements (whole targets, a fixed sample)")
    ap.add_argument("--accept-fields", default="", help="export fields read and accepted by a human (comma separated)")
    ap.add_argument("--allow-missing", action="store_true")
    a = ap.parse_args(argv)
    a.accept_fields = [x for x in a.accept_fields.split(",") if x]
    a.home = Path(a.home).resolve() if a.home else REPO
    out = Path(a.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    steps = [s for s in a.steps.split(",") if s]
    bad = set(steps) - set(STEPS)
    if bad:
        ap.error(f"unknown steps {sorted(bad)}")
    os.environ.setdefault("STC_HOME", str(a.home))
    for s in STEPS:
        if s not in steps:
            continue
        t0 = time.time()
        if s == "catalogue":
            step_catalogue(a, out)
        else:
            import steps as S  # noqa: E402  (compliance, screen, list, compare, fit)
            getattr(S, f"step_{s}")(a, out, log)
        log(out, f"step {s}: {time.time() - t0:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
