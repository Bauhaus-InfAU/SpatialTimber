"""`stc archive export`: a flat CSV with one row per occurrence (a provenance event) joined with its outcomes.

Columns (in this order): the occurrence (`occ_id`, `archive`, `source`, `kind`, `time`), the drawing and placement
(`hash`, `shape_id`, `sym`, `pl_id`, `brief`), the event fields (`who.*`, `inputs.*`, `requirements.*`, `run.*`,
`lineage.*`, `project.*`; nested values as JSON, the dependency stamp as its lock hash), the quality flag of every field of
the schema (`quality.<field>`) with the three counts, the logged outcome (`logged.*`, `recheck.*`, the design-time check),
and the outcome as the archive measures it today: Furnisher score and completeness, and the status under the rule set
(`measured.*`: rule-set id and hash, passed, failed rules, not computable rules, label). Lists and objects are written as
compact JSON; a missing value is an empty cell. UTF-8, LF line ends, header row.
"""
from __future__ import annotations

import csv
import json
from pathlib import Path

from ..evals.status import Archive, Evaluator, Status
from . import provenance as P
from .query import occ_matches, parse_prov

SECTION_FIELDS = {
    "who": ("designer_kind", "model", "model_version", "tool", "reasoning_effort", "orchestration", "session_id", "who"),
    "inputs": ("brief_id", "shape_id", "apt_type", "prompt_template", "prompt_template_blob", "prompt_sent_blob", "existing_shown",
               "dependency_versions_blob", "instruction", "sym"),
    "requirements": ("rule_set_id", "rule_set_hash", "rule_set_blob", "gate", "checker_version", "checker_logged", "furnisher_version",
                     "dependency_versions_blob", "dependency_stamp"),
    "run": ("run_id", "batch", "attempt", "check_number", "timestamp", "wall_min", "tokens", "stop_reason", "exit"),
    "lineage": ("derivation", "parent_hash", "human_edited"),
}
OUTCOME_COLS = ("logged.valid", "logged.score", "logged.stage", "recheck.valid", "recheck.score", "recheck.gate_pass",
                "recheck.rules_failed", "accepted", "final", "design_time.status", "design_time.rejected_because")
MEASURED_COLS = ("measured.ruleset", "measured.ruleset_hash", "measured.passed", "measured.failed", "measured.not_computable",
                 "measured.label", "measured.furnisher_score", "measured.furnisher_complete")


class ExportError(RuntimeError):
    pass


def columns() -> list[str]:
    cols = ["occ_id", "archive", "source", "kind", "time", "hash", "shape_id", "sym", "pl_id", "brief", "project.name", "project.path_sha256"]
    for sec, fields in SECTION_FIELDS.items():
        cols += [f"{sec}.{f}" for f in fields]
    cols += [f"quality.{f}" for f in P.FIELDS] + ["quality.n_recorded", "quality.n_reconstructed", "quality.n_unknown", "quality.n_unflagged"]
    cols += list(OUTCOME_COLS) + list(MEASURED_COLS)
    return cols


def _d(v) -> dict:
    return v if isinstance(v, dict) else {}


def _cell(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (dict, list)):
        return json.dumps(v, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return v


def _row(a: Archive, o: dict, st: Status | None, ruleset: str | None) -> dict:
    r: dict = {"occ_id": o["occ_id"], "archive": o.get("archive"), "source": P.source_of(o), "kind": o.get("kind"), "time": o.get("time"),
               "hash": o["hash"], "shape_id": o.get("shape_id"), "sym": o.get("sym")}
    pl = a.pl_as_checked(o["occ_id"]) or a.pl_of_drawn(o["hash"], o.get("shape_id"), o.get("sym"))
    r["pl_id"] = pl
    r["brief"] = ",".join(a.brief_of_shape.get(o.get("shape_id"), []))
    proj = o.get("project") or {}
    r["project.name"], r["project.path_sha256"] = proj.get("name"), proj.get("path_sha256")
    for sec, fields in SECTION_FIELDS.items():
        d = o.get(sec) or {}
        for f in fields:
            v = d.get(f)
            if f == "dependency_stamp" and isinstance(v, dict):
                v = v.get("lock_sha256")
            r[f"{sec}.{f}"] = v
    counts = {k: 0 for k in P.FLAGS + ("unflagged",)}
    for f in P.FIELDS:
        v = P.flag_of(o, f)
        r[f"quality.{f}"] = v
    for f in P.fields_of(o):
        counts[P.flag_of(o, f) or "unflagged"] += 1
    r.update({"quality.n_recorded": counts["recorded"], "quality.n_reconstructed": counts["reconstructed"],
              "quality.n_unknown": counts["unknown"], "quality.n_unflagged": counts["unflagged"]})
    out = _d(o.get("outcome"))
    lg, rc = _d(out.get("logged")), _d(out.get("recheck"))     # a human edit's recheck is a sentence, not a record
    dtc = o.get("design_time_check") or {}
    r.update({"logged.valid": lg.get("valid"), "logged.score": lg.get("score"), "logged.stage": lg.get("stage"),
              "recheck.valid": rc.get("valid"), "recheck.score": rc.get("score"), "recheck.gate_pass": rc.get("gate_pass"),
              "recheck.rules_failed": rc.get("rules_failed"), "accepted": out.get("accepted"), "final": out.get("final"),
              "design_time.status": dtc.get("status"), "design_time.rejected_because": dtc.get("rejected_because")})
    if st is not None and pl in a.placements and pl in a.measures("geom"):
        f = st.facets(pl, ruleset)
        rs = f.get("ruleset") or {}
        m = a.measure_dict(pl)
        fz = (m.get("apartment") or {}).get("furnisher") or {}
        r.update({"measured.ruleset": rs.get("id"), "measured.ruleset_hash": rs.get("hash"), "measured.passed": f.get("passed"),
                  "measured.failed": f.get("failed"), "measured.not_computable": f.get("not_computable"), "measured.label": f.get("label"),
                  "measured.furnisher_score": fz.get("score"), "measured.furnisher_complete": fz.get("complete")})
    return r


def export_csv(home, out, *, prov=(), ruleset: str | None = None, with_status: bool = True, versions: dict | None = None) -> dict:
    """Write the CSV to `out` (a path the user names; never inside the archive). Returns `{"path", "rows", "columns"}`."""
    out = Path(out).resolve()
    a = Archive(home, versions)
    if a.root in out.parents:
        raise ExportError(f"{out}: the archive folder is written only by the archive tools; name a path outside it")
    pv = [parse_prov(x) if isinstance(x, str) else tuple(x) for x in prov]
    bos = a.brief_of_shape
    occs = [o for _, o in sorted(a.occurrences.items(), key=lambda kv: ((kv[1].get("time") or ""), kv[0])) if not pv or occ_matches(o, pv, bos)]
    from .remove import ruleset_removed_words
    gone = ruleset_removed_words(home, ruleset) if with_status else None
    if gone:                     # H275
        raise ExportError(gone)
    if with_status and ruleset is None:
        from .remove import no_ruleset_words
        raise ExportError(no_ruleset_words(home, "the status columns") + ", or leave them out with --no-status")
    st = Status(a, Evaluator(a)) if with_status else None
    cols = columns()
    out.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with open(out, "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(cols)
        for o in occs:
            r = _row(a, o, st, ruleset)
            w.writerow([_cell(r.get(c)) for c in cols])
            n += 1
    return {"path": str(out), "rows": n, "columns": len(cols)}
