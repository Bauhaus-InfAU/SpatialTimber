"""A design of the project by its id, and the project as the archive names it.

A design is a plan of a design, archive or edit job that ended done, `J7/F2-03/A`. `design_info` checks the id and
gives what the readers of a design need (its job, brief, plan and folder); `files_used` gives the four files and the
zone list as its job used them; `project_ref` gives the project as the archive records it. Read by `archive_add`
(the designs of an archive card and the status of the sheet).
"""
from __future__ import annotations

from pathlib import Path

from . import jobs as J
from . import queue as Q


class DesignError(ValueError):
    pass


def project_ref(p) -> dict:
    """The project as the archive records it: {id, name, path, path_sha256} (the path's sha256, not the path itself)."""
    from stc.archive.provenance import path_sha256
    p = Path(p).resolve()
    doc = J._pj().load(p)
    return {"id": doc.get("id"), "name": doc.get("name"), "path": str(p), "path_sha256": path_sha256(p)}


def design_info(p, design) -> dict:
    """The design `J7/F2-03/A` checked: a plan of a design or archive job that ended done, with its measures. Raises
    DesignError with the reason. {design, job, apartment, letter, kind, subdivision, brief, plan, dir}."""
    try:
        jid, apt, k = J.parse_proposal(design)
        job = J.load_job(p, jid)
    except J.JobError as e:
        raise DesignError(str(e))
    from . import designs as DS
    if job.get("kind") not in DS.PLAN_KINDS:      # the architect's edits are designs too (STEP2.md section 2, WP3)
        raise DesignError(f"{jid} is a {job.get('kind')} job; only plans of design, archive and edit jobs are designs")
    if J.job_state(p, jid, job) != "done":
        raise DesignError(f"{design}: {jid} has not ended done")
    if not J.plan_path(p, design).is_file():
        raise DesignError(f"{design} does not exist")
    if not J.plan_path(p, design, "measures").is_file():
        raise DesignError(f"{design} has no measures")
    brief = J.plan_brief(p, design)       # the brief the plan was measured on (a walls option's own, else the job's)
    if not isinstance(brief, dict):
        raise DesignError(f"{design}: the brief its job used is missing")
    return {"design": design, "job": jid, "apartment": apt, "letter": k, "kind": job.get("kind"), "subdivision": job.get("subdivision"),
            "brief": brief, "plan": Q.load(J.plan_path(p, design)) or {}, "dir": J.job_dir(p, jid), "record": job}


def files_used(job_dir) -> dict:
    """{name: text} of the four files and the zone list as the job used them (agent/design/*.md, agent/zones.md)."""
    d = Path(job_dir) / "agent"
    out = {}
    for f in sorted((d / "design").glob("*.md")) if (d / "design").is_dir() else []:
        out[f.name] = f.read_bytes().decode("utf-8", errors="replace")
    if (d / "zones.md").is_file():
        out["zones.md"] = (d / "zones.md").read_bytes().decode("utf-8", errors="replace")
    return out
