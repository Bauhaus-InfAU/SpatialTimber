"""One run folder per designer batch (the T029 batch folder, `v4_designer.make_batch_folder` and
`v4_alternatives.make_batch_folder`, rebuilt on the archive):

    <run>/run.json                     the run: brief, rule set {id, hash}, gate score, cap, check limit, shapes with their
                                       variants and references, the interpreter of stc, the provenance recorded at launch
    <run>/ruleset.json                 the resolved rule set the checker judges with
    <run>/shapes/<rid>.shape.json      the archive's shape record (canonical frame), <rid>.shape_measure.json its S block
    <run>/designs/<rid>/               the designer's folder; ref_i<k>.layout.json and .png for alternatives
    <run>/scripts/check.py             the checker entry point (`plugin/shared/check.py`)
    <run>/prompt.md                    the prompt (V1 or alternatives)
    <run>/brief_<rid>.txt              the brief of each shape, as `check.py brief` prints it
    <run>/archive_spool/spool.jsonl    written by the checker, imported by the driver

The checker reads only this folder, the vendored sources and the Furnisher clone: the designer's sandbox needs no access
to the archive (the Codex sandbox writes only inside `-C`).
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

from .. import config
from ..evals import rulesets as RS
from . import board, prompts
from .check import measure, write_preview

CAP = 5
CHECK_TIMEOUT_S = 30.0
AGREEMENT = 0.85
DEFAULT_RULESET = "base-2026-10-13"


def gate_score(resolved: dict, default: float = 90.0) -> float:
    """The Furnisher score of the gate rule (D1a: apartment.furnisher.score >= 90) of a resolved rule set."""
    gates = set(resolved.get("gate") or [])
    for r in resolved.get("rules", []):
        if r.get("rule") in gates:
            for leaf in r.get("all") or []:
                if isinstance(leaf, dict) and leaf.get("measure") == "apartment.furnisher.score" and leaf.get("op") == ">=":
                    return float(leaf["param"])
    return default


def _dump(obj, p: Path) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(obj, fh, indent=1, ensure_ascii=False)
        fh.write("\n")


def _archive(home):
    from ..evals.library import LazyArchive
    return LazyArchive(Path(home))


def reference_layout(a, pl_id: str) -> tuple[dict, dict]:
    """The reference interior as placed in its shape (drawn form, shape frame) and its placement record; a drawing of
    format 2 with its room lines and free walls mirrored with the grid (`stc.archive.placed`, H233)."""
    from ..archive import placed as PL
    p = a.placements[pl_id]
    d = a.drawing(p["hash"])
    return PL.placed_plan(d, p["sym"]), p


def reference_doc(rid: str, ref: dict, lay: dict) -> dict:
    """The reference's layout file (`designs/<rid>/<name>.layout.json`): the plan as placed, its `open` and `walls` too
    when it has them (H233)."""
    doc = {"shape_id": rid, "variant": ref["name"], "concept": ref.get("label"), "legend": lay["legend"], "grid": lay["grid"],
           "doors": lay["doors"]}
    for k in ("open", "walls"):
        if lay.get(k):
            doc[k] = lay[k]
    return doc


def prepare(run_dir, jobs: list[dict], *, brief: str, brief_version: str | None, ruleset: str = DEFAULT_RULESET, home=None,
            provenance: dict, cap: int = CAP, check_timeout_s: float = CHECK_TIMEOUT_S, agreement: float = AGREEMENT,
            name: str | None = None, overwrite: bool = False) -> dict:
    """Write a run folder for `jobs` (all V1 or all alternatives; see `plan.plan`). Returns run.json."""
    run_dir = Path(run_dir)
    kinds = {j["kind"] for j in jobs}
    if len(kinds) != 1:
        raise ValueError(f"a run is either V1 or alternatives, got {sorted(kinds)}")
    kind = kinds.pop()
    if run_dir.exists() and any(run_dir.iterdir()) and not overwrite:
        raise FileExistsError(f"run folder {run_dir} exists and is not empty")
    home = Path(home if home is not None else config.resolve_home(None).path)
    a = _archive(home)
    resolved = RS.resolve(ruleset)
    rs = {"id": resolved["ruleset"], "hash": RS.ruleset_hash(resolved)}
    links = {}
    for l in a.shape_links:
        if l.get("brief") == brief and (brief_version is None or l.get("version") == brief_version):
            links[l["shape_id"]] = l
    run = {"format": 1, "run": name or run_dir.name, "kind": kind, "brief": brief, "brief_version": brief_version,
           "created": provenance.get("created"), "ruleset": rs, "gate_score": gate_score(resolved), "cap": cap,
           "check_timeout_s": check_timeout_s, "agreement_threshold": agreement, "python": sys.executable, "home": str(home),
           "shapes": {}, "provenance": dict(provenance, prompt_template=prompts.template_id(kind))}
    shapes = {}
    (run_dir / "scripts").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(config.library_root() / "plugin" / "shared" / "check.py", run_dir / "scripts" / "check.py")
    _dump(resolved, run_dir / "ruleset.json")
    for j in jobs:
        rid, sid = j["record"], j["shape_id"]
        shape = a.shape(sid)
        shapes[rid] = shape
        _dump(shape, run_dir / "shapes" / f"{rid}.shape.json")
        sm = a.measures("shape").get(sid)
        if sm is not None:
            _dump(sm["shape"], run_dir / "shapes" / f"{rid}.shape_measure.json")
        d = run_dir / "designs" / rid
        d.mkdir(parents=True, exist_ok=True)
        n_var = len(j["variants"])
        refs = []
        for ref in j.get("references") or []:
            lay, p = reference_layout(a, ref["pl_id"])
            doc = reference_doc(rid, ref, lay)
            _dump(doc, d / f"{ref['name']}.layout.json")
            try:
                meas = measure(shape, sm["shape"] if sm else None, doc)
                write_preview(shape, meas, d / f"{ref['name']}.png", [f"{rid} {ref['name']} (reference, read only)", f"score {ref.get('score')}"])
            except Exception:   # noqa: BLE001  (a missing picture never blocks a run)
                pass
            refs.append(dict(ref, hash=p["hash"], drawn_hash=p["drawn_hash"], sym=p["sym"]))
        run["shapes"][rid] = {"shape_id": sid, "type": shape["type"], "n_apartments": (links.get(sid) or {}).get("n_apartments"),
                              "records": j.get("records") or [rid], "variants": list(j["variants"]), "references": refs,
                              "cap": {"per_variant": cap, "total": cap * n_var}}
    _dump(run, run_dir / "run.json")
    text = prompts.prompt_text(run, shapes)
    with open(run_dir / "prompt.md", "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    for rid, shape in shapes.items():
        with open(run_dir / f"brief_{rid}.txt", "w", encoding="utf-8", newline="\n") as fh:
            fh.write(board.brief_text(shape, rid, {"brief": brief, "n_apartments": run["shapes"][rid]["n_apartments"]}) + "\n")
    (run_dir / "archive_spool").mkdir(exist_ok=True)
    return run
