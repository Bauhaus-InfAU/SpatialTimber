"""Provenance of an archived drawing (decision DV4; TASK.md section 4 item 10; `docs/provenance.md`).

`event(...)` builds the provenance event a designer driver (or `stc archive add`) writes with a drawing:
`provenance_schema: 1`; who made it (designer kind, model and version, tool, effort, session); inputs (brief, shape,
prompt template, prompt as sent, references shown); requirements (the effective rule-set id and hash, the gate, the checker
and Furnisher versions, the pinned dependency stamp); run (run id, batch, attempt, check number, time, wall time, tokens,
stop reason); outcome; lineage; the calling project (name and sha256 of its path); and a quality flag per field
(`recorded`, `reconstructed`, `unknown`). `validate_event` is what `stc archive add` runs: no event, no drawing.

The imported occurrences carry the same sections and a flat `quality` map keyed by dotted field names (`who.model`). Their
field names differ a little between the source archives (A40-3S wrote `requirements.checker_version` where B30-3S wrote
`requirements.checker_logged`); `FIELDS` lists each field of the schema once, with the stored keys that stand for it
(`ALIASES`). `missing_flags(occ)` names the fields of an occurrence without a flag; `quality_counts(archive)` counts the
flags per source.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import os
import re
from collections import Counter, defaultdict
from pathlib import Path

from .store import canonical_bytes, sha256_bytes

SCHEMA = 1
FLAGS = ("recorded", "reconstructed", "unknown")
SECTIONS = ("who", "inputs", "requirements", "run", "outcome", "lineage")
EVENT_TYPE = "occurrence"

# The fields of provenance_schema 1 (TASK.md section 4 item 10), by dotted name. `ALIASES` maps a field to the other
# stored keys that stand for it in the imported occurrences.
FIELDS = (
    "who.designer_kind", "who.model", "who.model_version", "who.tool", "who.reasoning_effort", "who.orchestration", "who.session_id",
    "inputs.brief_id", "inputs.shape_id", "inputs.apt_type", "inputs.prompt_template", "inputs.prompt_sent_blob", "inputs.existing_shown",
    "requirements.rule_set_id", "requirements.gate", "requirements.checker_version", "requirements.furnisher_version",
    "requirements.dependency_versions",
    "run.run_id", "run.batch", "run.attempt", "run.check_number", "run.timestamp", "run.wall_min", "run.tokens", "run.stop_reason", "run.exit",
    "outcome.logged", "outcome.recheck", "outcome.final", "outcome.accepted",
    "lineage.derivation", "lineage.parent_hash", "lineage.human_edited",
)
# Fields only the events written by `event()` carry (the imported occurrences predate them).
NEW_FIELDS = ("project.name", "project.path_sha256", "requirements.rule_set_hash")
# Imported human edits (kind `human_edit`) have their own fields.
HUMAN_EDIT_FIELDS = ("who.who", "inputs.instruction", "run.timestamp", "doors")

ALIASES = {
    "requirements.checker_version": ("requirements.checker_logged",),
    # the A40-3S and D32-3S checker string "e12check+R11+furnisher@<commit prefix>" carries the Furnisher commit
    "requirements.furnisher_version": ("requirements.checker_version",),
    "requirements.dependency_versions": ("inputs.dependency_versions_blob", "requirements.dependency_versions_blob",
                                         "requirements.dependency_stamp"),
}


class ProvenanceError(ValueError):
    pass


# ---- the calling project ---------------------------------------------------------------------------------------------

def path_sha256(path: str | os.PathLike) -> str:
    """sha256 of the normalised absolute path (case folded on Windows) as UTF-8."""
    p = os.path.normcase(os.path.abspath(os.fspath(path)))
    return hashlib.sha256(p.encode("utf-8")).hexdigest()


def project_info(project: str | os.PathLike | dict | None = None, name: str | None = None) -> dict:
    """`{name, path_sha256}` of the calling project. `project` is its folder (default: the current directory, or the
    environment variable STC_PROJECT), or an already built dict."""
    if isinstance(project, dict):
        if not (project.get("name") and project.get("path_sha256")):
            raise ProvenanceError("a project dict needs name and path_sha256")
        return {"name": project["name"], "path_sha256": project["path_sha256"]}
    folder = Path(project or os.environ.get("STC_PROJECT") or os.getcwd()).resolve()
    return {"name": name or folder.name, "path_sha256": path_sha256(folder)}


# ---- the rule set in force --------------------------------------------------------------------------------------------

def ruleset_ref(ruleset, overlays=(), home=None) -> dict:
    """`{id, hash}` of the effective rule set: an id (resolved from the authored data, overlays applied; the hash is the
    sha256 of the canonical resolved set, which is the file `archive/rulesets/<id>.json` for a stored set), a resolved
    dict, or an `{id, hash}` pair that is passed through."""
    from ..evals import rulesets as RS
    if isinstance(ruleset, dict) and set(ruleset) == {"id", "hash"}:
        return dict(ruleset)
    doc = RS.resolve(ruleset, list(overlays))
    return {"id": doc["ruleset"], "hash": RS.ruleset_hash(doc)}


# ---- building an event ----------------------------------------------------------------------------------------------

def _now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def _get(sections: dict, dotted: str):
    sec, _, key = dotted.partition(".")
    return (sections.get(sec) or {}).get(key)


def _has(sections: dict, dotted: str) -> bool:
    sec, _, key = dotted.partition(".")
    return key in (sections.get(sec) or {})


def event(*, brief_id: str | None, ruleset, who: dict, inputs: dict | None = None, requirements: dict | None = None,
          run: dict | None = None, outcome: dict | None = None, lineage: dict | None = None, quality: dict | None = None,
          project: str | os.PathLike | dict | None = None, project_name: str | None = None, stamp: dict | None = None,
          overlays=(), time: str | None = None, event_id: str | None = None) -> dict:
    """Build a provenance event (`provenance_schema: 1`) for one drawing occurrence.

    - `brief_id`: the brief the drawing was made for (None: unknown, flagged so).
    - `ruleset`: the effective rule set in force at design time (an id, a resolved dict or `{id, hash}`); its id and hash
      are written to `requirements.rule_set_id` and `requirements.rule_set_hash`.
    - `who`, `inputs`, `requirements`, `run`, `outcome`, `lineage`: the fields of `FIELDS` by section; a field not given
      is stored as None and flagged `unknown`; a field given is flagged `recorded`.
    - `quality`: overrides by dotted name (`{"who.model": "reconstructed"}`); a field that is None cannot be `recorded`.
    - `project`: the calling project (folder, default the current directory or STC_PROJECT); stored as its name and the
      sha256 of its path. `stamp`: the dependency stamp (`stc.deps.stamp()` by default; pass one to avoid its git calls).
    - `time`: ISO time of the event (default now). `event_id`: default the first 20 hex of the sha256 of the content.
    """
    inputs, requirements = dict(inputs or {}), dict(requirements or {})
    sections = {"who": dict(who or {}), "inputs": inputs, "requirements": requirements, "run": dict(run or {}),
                "outcome": dict(outcome or {}), "lineage": dict(lineage or {})}
    when = time or sections["run"].get("timestamp") or _now()
    sections["run"].setdefault("timestamp", when)
    inputs["brief_id"] = brief_id
    rs = ruleset_ref(ruleset, overlays)
    requirements["rule_set_id"], requirements["rule_set_hash"] = rs["id"], rs["hash"]
    if stamp is None:
        from ..deps import stamp_cached as _stamp
        stamp = _stamp()
    requirements["dependency_stamp"] = stamp
    proj = project_info(project, project_name)
    q: dict[str, str] = {}
    for f in FIELDS:
        q[f] = "recorded" if _get(sections, f) is not None else "unknown"     # its own key; aliases are for imported data
    q["requirements.dependency_versions"] = "recorded"
    q["requirements.dependency_stamp"] = "recorded"
    q["project.name"] = q["project.path_sha256"] = "recorded"
    q["requirements.rule_set_hash"] = "recorded"
    for k, v in (quality or {}).items():
        if v not in FLAGS:
            raise ProvenanceError(f"quality flag of {k}: {v!r} is not one of {FLAGS}")
        if v == "recorded" and k in FIELDS and _get(sections, k) is None and not any(
                _get(sections, a) is not None for a in ALIASES.get(k, ())):
            raise ProvenanceError(f"{k} is None and cannot be flagged recorded")
        q[k] = v
    ev = {"provenance_schema": SCHEMA, "event_type": EVENT_TYPE, "time": when, "project": proj, "brief_id": brief_id,
          **sections, "quality": dict(sorted(q.items()))}
    ev["event_id"] = event_id or sha256_bytes(canonical_bytes(ev))[:20]
    validate_event(ev)
    return ev


# ---- validation (what `stc archive add` runs) -------------------------------------------------------------------------

def validate_event(ev, require_new_fields: bool = True) -> None:
    """Raise `ProvenanceError` (with every problem listed) when `ev` is not a complete schema-1 event."""
    problems = []
    if not isinstance(ev, dict) or not ev:
        raise ProvenanceError("no provenance event")
    if ev.get("provenance_schema") != SCHEMA:
        problems.append(f"provenance_schema is {ev.get('provenance_schema')!r}, expected {SCHEMA}")
    for s in SECTIONS:
        if not isinstance(ev.get(s), dict):
            problems.append(f"section {s} missing")
    q = ev.get("quality")
    if not isinstance(q, dict) or not q:
        problems.append("quality flags missing")
        q = {}
    for k, v in q.items():
        if v not in FLAGS:
            problems.append(f"quality flag {k}={v!r} is not one of {FLAGS}")
    sections = {s: ev.get(s) if isinstance(ev.get(s), dict) else {} for s in SECTIONS}
    for f in FIELDS:
        if f not in q:
            problems.append(f"no quality flag for {f}")
        elif q[f] == "recorded" and not any(_get(sections, k) is not None for k in (f,) + ALIASES.get(f, ())):
            problems.append(f"{f} is flagged recorded but has no value")
    if require_new_fields:
        proj = ev.get("project") or {}
        if not (isinstance(proj, dict) and proj.get("name") and re.fullmatch(r"[0-9a-f]{64}", str(proj.get("path_sha256") or ""))):
            problems.append("project needs name and path_sha256 (64 hex)")
        req = sections["requirements"]
        if not req.get("rule_set_id") or not re.fullmatch(r"[0-9a-f]{64}", str(req.get("rule_set_hash") or "")):
            problems.append("requirements need rule_set_id and rule_set_hash (64 hex)")
        if not isinstance(req.get("dependency_stamp"), dict) or not req["dependency_stamp"]:
            problems.append("requirements.dependency_stamp (stc.deps.stamp()) missing")
        if "brief_id" not in ev:
            problems.append("brief_id missing (None is allowed, flagged unknown)")
        for f in NEW_FIELDS:
            if f not in q:
                problems.append(f"no quality flag for {f}")
    if not isinstance(ev.get("time"), str) or not re.match(r"^\d{4}-\d{2}-\d{2}", ev.get("time") or ""):
        problems.append("time (ISO) missing")
    if problems:
        raise ProvenanceError("; ".join(problems))


# ---- the flags of imported occurrences (backfill check) ----------------------------------------------------------------

def fields_of(occ: dict) -> tuple[str, ...]:
    return HUMAN_EDIT_FIELDS if occ.get("kind") == "human_edit" else FIELDS + (NEW_FIELDS if occ.get("kind") == "added" else ())


def flag_of(occ: dict, field: str) -> str | None:
    """The stored flag of a field: its own key first, then its aliases."""
    q = occ.get("quality") or {}
    for k in (field,) + ALIASES.get(field, ()):
        if k in q:
            return q[k]
    return None


def missing_flags(occ: dict) -> list[str]:
    return [f for f in fields_of(occ) if flag_of(occ, f) is None]


def invalid_flags(occ: dict) -> list[str]:
    return [k for k, v in (occ.get("quality") or {}).items() if v not in FLAGS]


def source_of(occ: dict) -> str:
    """The source of an occurrence: the first three folders of its source reference (`experiments/E12.../results`,
    `optimizer_tasks_work/designs/task_02`), or the archive for an occurrence added by `stc archive add`."""
    path = ((occ.get("source_ref") or {}).get("path")) or ""
    return "/".join(path.split("/")[:3]) if path else f"({occ.get('archive')})"


def run_group(occ: dict) -> str:
    """`T029 task_02_alt alt_15` (the run id) for the runs that have one, else the source."""
    rid = (occ.get("run") or {}).get("run_id") or ""
    return rid if re.match(r"^T0\d\d ", rid) else source_of(occ)


def quality_counts(occurrences, by: str = "source") -> dict:
    """Flag counts per group (`by` is `source`, `archive` or `run`): `{group: {"occurrences": n, "fields": {field:
    {recorded, reconstructed, unknown, unflagged}}, "total": {recorded, reconstructed, unknown, unflagged}}}`.
    `unflagged` counts a field of the schema without any stored flag."""
    key = {"source": source_of, "archive": lambda o: o.get("archive"), "run": run_group}[by]
    out: dict = {}
    for o in occurrences:
        g = out.setdefault(key(o), {"occurrences": 0, "fields": defaultdict(Counter), "total": Counter()})
        g["occurrences"] += 1
        for f in fields_of(o):
            v = flag_of(o, f) or "unflagged"
            g["fields"][f][v] += 1
            g["total"][v] += 1
    for g in out.values():
        for c in list(g["fields"].values()) + [g["total"]]:
            for k in FLAGS + ("unflagged",):
                c.setdefault(k, 0)
        g["fields"] = {f: dict(c) for f, c in sorted(g["fields"].items())}
        g["total"] = dict(g["total"])
    return dict(sorted(out.items()))


def format_counts(counts: dict) -> str:
    """The totals per group as a text table."""
    cols = ("occurrences",) + FLAGS + ("unflagged",)
    rows = [("group",) + cols] + [(g, str(d["occurrences"])) + tuple(str(d["total"][c]) for c in FLAGS + ("unflagged",))
                                  for g, d in counts.items()]
    w = [max(len(r[i]) for r in rows) for i in range(len(rows[0]))]
    return "\n".join("  ".join(c.ljust(w[i]) if i == 0 else c.rjust(w[i]) for i, c in enumerate(r)) for r in rows)
