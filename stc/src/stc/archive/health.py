"""`stc archive health`: the health check of the archive (decision AR34; ARCHIVE.md section 4). Read only.

`check(home, project=None)` reports what is fine and what needs a fix, as findings `{id, check, severity, what, where,
fix}`: `severity` `info` (worth knowing), `fix` (a fix exists: `fix.by` `server`, an append-only step the studio can run
on the architect's OK, or `orchestrator`, a step for the repository's orchestrator) or `stop` (something no tool should touch:
The architect and the orchestrator look first). `fix.kind` names the step (`measure_placement`, `shape_measures`,
`replay_addition`, `approval_verdict`, `withdraw_verdict`, `similar_index`, `link_near`, `commit`, `code_update`). A
finding's `id` is stable (the check and a hash of where), so a fix card can name it. Nothing is written: not the archive,
not the cache, not git (`git --no-optional-locks`).

Checks: duplicate keys in the keyed tables (stop); measure versions in force against the code's (fix by the
orchestrator); occurrences whose drawing, shape or blobs are missing (stop, or a replay where the project's ledger holds
them); added occurrences without their measured placement and placements without their measure lines (fix); new shapes
without shape measures (fix); verdict and lineage lines pointing to a missing drawing, occurrence or verdict (stop);
drawn drawings without occurrence, placement or derivation (info); one project design added twice (info); designs added
from studio projects with a near duplicate (at least 0.85 of the cells, or the same cells with other doors) and no
`near_duplicate_of` line (info; linking asks the architect per pair); designs added from studio projects whose logged check
differs from today's check on their own brief and files (info: a tool changed); the similarity index older than the
archive (info); the working tree: additions not committed (fix by the orchestrator, `stc archive commit`), a removal not
committed (files and lines the removal record names, AR37; fix by the orchestrator) and committed files changed otherwise
(stop). A verdict or lineage line that names a drawing the removal record (`tables/removed.jsonl`, `stc archive remove`)
says was removed is stated, not dangling: one info finding counts them. With `project`: additions of the project's ledger (`archive.json`)
missing from the archive (replay, by the server), its designs whose check under the project's current brief and files
differs (info), project approvals in force without their archive verdict and withdrawn ones whose verdict still holds
(fix by the server), approvals whose context changed while the design now fails a ticked criterion (info).
"""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

from . import add as ADD
from . import studio as ST
from .store import Store

SEVERITIES = ("info", "fix", "stop")
FAMILIES = ("geom", "furn", "qual")
_PL = re.compile(rb'"pl_id":"([0-9a-f]{64})"')
_SID = re.compile(rb'"shape_id":"([0-9a-f]{64})"')


def _jsonl(p: Path) -> list[dict]:
    if not p.is_file():
        return []
    with open(p, "rb") as fh:
        return [json.loads(ln) for ln in fh if ln.strip()]


def _keys_of(p: Path, rx) -> list[str]:
    out = []
    with open(p, "rb") as fh:
        for ln in fh:
            if ln.strip():
                m = rx.search(ln)
                out.append(m.group(1).decode() if m else None)
    return out


class _Report:
    def __init__(self):
        self.findings: list[dict] = []
        self.checked: list[str] = []

    def add(self, check: str, severity: str, what: str, where: dict, fix: dict | None = None) -> None:
        fid = f"{check}-{hashlib.sha256(json.dumps(where, sort_keys=True, default=str).encode('utf-8')).hexdigest()[:10]}"
        if any(f["id"] == fid for f in self.findings):
            return
        self.findings.append({"id": fid, "check": check, "severity": severity, "what": what, "where": where, "fix": fix})


def _fix(what: str, by: str, kind: str, **kw) -> dict:
    return dict({"what": what, "by": by, "kind": kind}, **kw)


def check(home=None, project=None, *, recheck: bool = True) -> dict:
    """The health check (module docstring). `project`: a studio project folder (its ledger `archive.json`, its
    approvals `approvals.json` and its current brief). `recheck`: run the plan checker again on the designs added from
    studio projects (about a second each). Returns `{checked, counts, findings}`."""
    from .. import config
    home = Path(home) if home is not None else config.resolve_home(None).path
    root = ADD.archive_root(home)
    rep = _Report()
    occs = []
    for f in sorted((root / "tables" / "occurrences").glob("*.jsonl")):
        occs += _jsonl(f)
    pls = _jsonl(root / "tables" / "placements.jsonl")
    verdicts = _jsonl(root / "tables" / "verdicts.jsonl")
    lineage = _jsonl(root / "tables" / "lineage.jsonl")
    studio = [o for o in occs if ST.is_studio_occurrence(o)]
    counts = {"occurrences": len(occs), "studio_occurrences": len(studio), "placements": len(pls), "verdicts": len(verdicts),
              "lineage": len(lineage)}

    _table_keys(rep, root, occs, pls, verdicts, lineage)
    vers = _measure_versions(rep, root)
    _occurrence_records(rep, root, occs)
    _placements(rep, root, occs, pls, vers)
    _shape_measures(rep, root)
    from .remove import Exclusion
    removed = Exclusion.load(home)
    counts["removed_interiors"] = len(removed.originals)
    _dangling(rep, root, occs, verdicts, lineage, removed)
    _orphans(rep, root, occs, pls)
    _twice(rep, studio)
    _near(rep, home, studio, lineage, occs)
    if recheck:
        _rechecks(rep, root, studio)
    _similar_index(rep, home)
    _working_tree(rep, home, removed)
    if project is not None:
        _project(rep, home, root, Path(project), occs, verdicts, lineage, recheck)
    sev = Counter(f["severity"] for f in rep.findings)
    counts["findings"] = {s: sev.get(s, 0) for s in SEVERITIES}
    return {"format": "stc-archive-health@1", "home": str(home), "project": str(project) if project is not None else None,
            "checked": rep.checked, "counts": counts, "findings": rep.findings}


# ------------------------------------------------------------------------------------------------- the checks ---

def _table_keys(rep: _Report, root: Path, occs, pls, verdicts, lineage) -> None:
    from .keys import lineage_key, link_key
    rep.checked.append("table_keys")
    tables = {"tables/occurrences": [o["occ_id"] for o in occs], "tables/placements.jsonl": [p["pl_id"] for p in pls],
              "tables/verdicts.jsonl": [v["verdict_id"] for v in verdicts],
              "tables/picks.jsonl": [k["pick_id"] for k in _jsonl(root / "tables" / "picks.jsonl")],
              "tables/lineage.jsonl": [lineage_key(l) for l in lineage],
              "tables/shape_links.jsonl": [link_key(l) for l in _jsonl(root / "tables" / "shape_links.jsonl")],
              "tables/measure_runs.jsonl": [(r["stamp_sha256"], r["family_version"], r["keys_blob"]) for r in _jsonl(root / "tables" / "measure_runs.jsonl")]}
    md = root / "measures"
    for d in sorted(md.iterdir()) if md.is_dir() else []:
        if not d.is_dir():
            continue
        rx = _SID if d.name.startswith("shape@") else _PL
        ks = []
        for f in sorted(d.glob("*.jsonl")):
            ks += _keys_of(f, rx)
        tables[f"measures/{d.name}"] = ks
    for t, ks in tables.items():
        c = Counter(json.dumps(k, default=str) if not isinstance(k, str) else k for k in ks)
        twice = sorted(k for k, n in c.items() if n > 1)
        if twice:
            rep.add("table_keys", "stop", f"{len(twice)} keys appear twice in {t} (an append-only table holds each key once; "
                    "two branches may have appended the same line)", {"table": t, "keys": twice[:20], "n": len(twice)})


def _measure_versions(rep: _Report, root: Path) -> dict:
    from ..evals.measures import furn as FN
    from ..evals.measures import geom as GM
    from ..evals.measures import qual as QM
    from ..evals.measures import shape as SM
    from ..evals.status import Archive
    rep.checked.append("measure_versions")
    a = Archive(root.parent, cache=False)
    code = {"geom": GM.version(), "furn": FN.version(), "qual": QM.version(), "shape": SM.version()}
    have = {}
    for fam, v in code.items():
        try:
            have[fam] = a.version(fam)
        except ValueError as e:
            have[fam] = None
            rep.add("measure_versions", "stop", f"the archive's {fam} measures: {e}", {"family": fam})
            continue
        if have[fam] is not None and have[fam] != v:
            rep.add("measure_versions", "fix",
                    f"the archive's {fam} measures are version {have[fam]}, the code measures {v}: new placements cannot be "
                    "measured (the library refuses first-query measuring) until the measures are brought up to the code",
                    {"family": fam, "archive": have[fam], "code": v},
                    _fix("measure the archive under the code's version (a development task)", "orchestrator", "code_update"))
    return have


def _occurrence_records(rep: _Report, root: Path, occs) -> None:
    rep.checked.append("occurrence_records")
    for o in occs:
        miss = []
        if not (root / Store.drawing_rel(o["hash"])).is_file():
            miss.append(f"drawing {o['hash']}")
        if o.get("shape_id") and not (root / Store.shape_rel(o["shape_id"])).is_file():
            miss.append(f"shape {o['shape_id']}")
        if o.get("archive") == ADD.SOURCE_ARCHIVE:
            inp = o.get("inputs") or {}
            st_ = inp.get("studio") if isinstance(inp.get("studio"), dict) else {}
            blobs = [inp.get("prompt_sent_blob"), st_.get("brief_blob"), st_.get("design_files_blob")]
            miss += [f"blob {b}" for b in blobs if b and not (root / Store.blob_rel(b)).is_file()]
        if miss:
            rep.add("occurrence_records", "stop", f"occurrence {o['occ_id']} names records the archive lacks: {', '.join(miss)}",
                    {"occ_id": o["occ_id"], "missing": miss})


def _format2(root: Path, h: str) -> bool:
    """A drawing of format 2 (H220: imported refill interiors with open room lines or free walls): no placement is measured
    for it until the archive's measure code reads format 2 (docs/open_walls.md P5), so its missing placement is no fix."""
    p = root / Store.drawing_rel(h)
    try:
        return p.is_file() and json.loads(p.read_bytes().decode("utf-8")).get("format") == 2
    except ValueError:
        return False


def _placements(rep: _Report, root: Path, occs, pls, vers: dict) -> None:
    rep.checked.append("placements")
    by_drawn = {(p["drawn_hash"], p["shape_id"], p["drawn_sym"]) for p in pls}
    for o in occs:
        if o.get("archive") != ADD.SOURCE_ARCHIVE or not o.get("shape_id"):
            continue
        if (o["hash"], o["shape_id"], o.get("sym") or "id") not in by_drawn and not _format2(root, o["hash"]):
            rep.add("placements", "fix", f"the added occurrence {o['occ_id']} has no measured placement (step 6 of the addition "
                    "did not run or failed)", {"occ_id": o["occ_id"], "hash": o["hash"], "shape_id": o["shape_id"], "sym": o.get("sym")},
                    _fix("measure the placement into the archive", "server", "measure_placement",
                         key=[o["hash"], o["shape_id"], o.get("sym") or "id"], occ_id=o["occ_id"]))
    studio_pl = {p["pl_id"] for p in pls if any(s.get("kind") == "occurrence" and s.get("occ_kind") == "added" for s in p.get("sources") or [])}
    have = {}
    for fam in FAMILIES:
        v = vers.get(fam)
        d = root / "measures" / v if v else None
        ks = set()
        for f in sorted(d.glob("*.jsonl")) if d is not None and d.is_dir() else []:
            ks |= set(_keys_of(f, _PL))
        have[fam] = ks
    for p in pls:
        miss = [fam for fam in FAMILIES if vers.get(fam) and p["pl_id"] not in have[fam]]
        if miss:
            server = p["pl_id"] in studio_pl
            rep.add("placements", "fix", f"placement {p['pl_id']} has no {', '.join(miss)} measure line",
                    {"pl_id": p["pl_id"], "families": miss},
                    _fix("measure the missing families of the placement", "server" if server else "orchestrator", "measure_placement",
                         pl_id=p["pl_id"]))


def _shape_measures(rep: _Report, root: Path) -> None:
    from ..evals.status import Archive
    rep.checked.append("shape_measures")
    a = Archive(root.parent, cache=False)
    v = a.version("shape")
    d = root / "measures" / v if v else None
    have = set()
    for f in sorted(d.glob("*.jsonl")) if d is not None and d.is_dir() else []:
        have |= set(_keys_of(f, _SID))
    for f in sorted((root / "shapes").glob("*/*.json")):
        doc = json.loads(f.read_bytes().decode("utf-8"))
        if not any(o.get("root") == ST.SHAPE_ROOT for o in doc.get("origins") or []):
            continue
        if doc["shape_id"] in have or (doc.get("app_door") or {}).get("a_m") is None:
            continue
        rep.add("shape_measures", "fix", f"the shape {doc['shape_id']} added from a studio project has no shape measures",
                {"shape_id": doc["shape_id"]}, _fix("measure the shape (area, narrow parts) into the archive", "server", "shape_measures",
                                                    shape_id=doc["shape_id"]))


def _dangling(rep: _Report, root: Path, occs, verdicts, lineage, removed=None) -> None:
    rep.checked.append("dangling")
    occ_ids = {o["occ_id"] for o in occs}
    vids = {v["verdict_id"] for v in verdicts}
    stated = Counter()             # lines naming a drawing the removal record says was removed (AR37): stated, not dangling
    gone = removed.drawings if removed is not None else set()
    for v in verdicts:
        t = v.get("target") or {}
        if t.get("level") in ("placement", "drawing") and t.get("hash") in gone and not (root / Store.drawing_rel(t["hash"])).is_file():
            stated[f"verdict {v.get('kind')}"] += 1
        elif t.get("level") in ("placement", "drawing") and t.get("hash") and not (root / Store.drawing_rel(t["hash"])).is_file():
            rep.add("dangling", "stop", f"verdict {v['verdict_id']} names the drawing {t['hash']}, which the archive lacks",
                    {"verdict_id": v["verdict_id"], "hash": t["hash"]})
        if t.get("occ_id") and t["occ_id"] not in occ_ids and t.get("level") == "drawing":
            rep.add("dangling", "stop", f"verdict {v['verdict_id']} names the occurrence {t['occ_id']}, which the archive lacks",
                    {"verdict_id": v["verdict_id"], "occ_id": t["occ_id"]})
        if v.get("refers_to") and v["refers_to"] not in vids:
            rep.add("dangling", "stop", f"verdict {v['verdict_id']} refers to {v['refers_to']}, which the archive lacks",
                    {"verdict_id": v["verdict_id"], "refers_to": v["refers_to"]})
    for l in lineage:
        for side in ("child", "parent"):
            h = (l.get(side) or {}).get("hash")
            if h and h in gone and not (root / Store.drawing_rel(h)).is_file():
                stated[f"lineage {l.get('relation')} ({side})"] += 1
            elif h and not (root / Store.drawing_rel(h)).is_file() and not (root.parent / "cache" / Store.drawing_rel(h)).is_file():
                rep.add("dangling", "stop", f"a lineage line {l.get('relation')} names the {side} drawing {h}, which the archive lacks",
                        {"relation": l.get("relation"), side: h})
        for c in l.get("claims") or []:
            if l.get("relation") == ST.NEAR and c not in occ_ids:
                rep.add("dangling", "stop", f"a lineage line {l.get('relation')} claims the occurrence {c}, which the archive lacks",
                        {"relation": l.get("relation"), "occ_id": c})
    if stated:
        rep.add("removed_stated", "info", f"{sum(stated.values())} kept lines name a drawing the removal record says was removed "
                f"(stated, not dangling): {', '.join(f'{k} {n}' for k, n in sorted(stated.items()))}",
                {"stated": dict(sorted(stated.items()))})


def _orphans(rep: _Report, root: Path, occs, pls) -> None:
    rep.checked.append("orphans")
    named = {o["hash"] for o in occs} | {p["drawn_hash"] for p in pls} | {p["hash"] for p in pls}
    for f in sorted((root / "drawings").glob("*/*.json")):
        h = f.stem
        if h in named:
            continue
        doc = json.loads(f.read_bytes().decode("utf-8"))
        if doc.get("completed_from") or doc.get("doors_snapped_from") or doc.get("derived"):
            continue
        rep.add("orphans", "info", f"the drawing {h} has no occurrence and no placement and is not derived", {"hash": h})


def _twice(rep: _Report, studio) -> None:
    rep.checked.append("added_twice")
    by = defaultdict(list)
    for o in studio:
        st_ = (o.get("inputs") or {}).get("studio") or {}
        by[((o.get("project") or {}).get("path_sha256"), st_.get("design"))].append(o["occ_id"])
    for (proj, design), ids in sorted(by.items(), key=lambda kv: str(kv[0])):
        if len(ids) > 1:
            rep.add("added_twice", "info", f"the project design {design} was added {len(ids)} times (occurrences {', '.join(sorted(ids))}); "
                    "both stay (the archive only grows)", {"project": proj, "design": design, "occurrences": sorted(ids)})


def _near(rep: _Report, home: Path, studio, lineage, occs) -> None:
    from . import doors as D
    rep.checked.append("near_duplicates")
    linked = {frozenset(((l.get("child") or {}).get("hash"), (l.get("parent") or {}).get("hash"))) for l in lineage
              if l.get("relation") == ST.NEAR}
    v = ST._View(home)
    seen = set()
    added = ST.studio_only(occs)          # drawings added from studio projects (an exact duplicate of an older drawing is not one)
    for o in studio:
        h = o["hash"]
        if h in seen or h not in added:
            continue
        seen.add(h)
        doc = v.drawing(h)
        if doc is None or doc.get("malformed"):
            continue
        W, H, _cells, syms = ST.outline_syms(doc["outline_key"])
        mine = ST.type_labels(D.drawn_form(doc["layout"]), W, H)
        for other in v.by_key(doc["outline_key"]):
            if other["hash"] == h or frozenset((h, other["hash"])) in linked:
                continue
            same_cells = other.get("layout_hash") == doc.get("layout_hash")
            ag, _ = ST.agreement(mine, ST.type_labels(D.drawn_form(other["layout"]), W, H), W, H, syms)
            if same_cells or ag >= ST.THRESHOLD - ST.TOL:
                what = ("the same cells with other doors as" if same_cells else f"{ag * 100:.0f} % the same as")
                rep.add("near_duplicates", "info", f"the design {h[:12]} added from a studio project is {what} {other['hash'][:12]}, "
                        "without a near-duplicate link", {"hash": h, "other": other["hash"], "agreement": round(ag, 6), "same_cells": same_cells},
                        _fix("link the pair as near duplicates (the architect decides per pair, on a card)", "server", "link_near",
                             child=h, parent=other["hash"], agreement=round(ag, 6)))


def _recheck_one(root: Path, o: dict, brief: dict | None = None, files_text: dict | None = None):
    """(today's check summary, the logged one) of a design added from a studio project, on its own brief and files (or the
    ones given), or None when its blobs are missing."""
    from ..floorplan import designfiles as DF
    from ..floorplan import tools as TL
    from ..floorplan import zones as Z
    from . import placed as PL
    inp = o.get("inputs") or {}
    st_ = inp.get("studio") or {}

    def blob(sha):
        if not sha:
            return None
        p = root / Store.blob_rel(sha)
        if not p.is_file():
            return None
        return json.loads(p.read_bytes().decode("utf-8")).get("content")
    b = brief if brief is not None else blob(st_.get("brief_blob"))
    files = files_text if files_text is not None else blob(st_.get("design_files_blob"))
    dp = root / Store.drawing_rel(o["hash"])
    if b is None or files is None or not dp.is_file():
        return None
    doc = json.loads(dp.read_bytes().decode("utf-8"))
    plan = PL.placed_plan(doc, o.get("sym") or "id")     # a format-2 drawing with its room lines and free walls (IN90)
    plan = {"legend": plan["legend"], "grid": plan["grid"], "doors": [{"room": d["room"], "from": d["from"], "at": d["at"]} for d in plan["doors"]],
            **{k: plan[k] for k in ("open", "walls") if plan.get(k)}}
    fl = {"missing": []}
    for f in DF.FILES:
        t = files.get(f"{f}.md")
        fl[f] = DF.parse(t, f) if isinstance(t, str) else []
    zl = Z.parse(files["zones.md"], "zones.md") if isinstance(files.get("zones.md"), str) else Z.load()
    c = TL.check_plan(b, plan, fl, zones=zl)
    now = {"valid": c["valid"], "target": c["target"], "failed": sorted(k for k, s in (c.get("rules") or {}).items() if s == "fail")}
    lg = ((o.get("outcome") or {}).get("logged") or {})
    logged = {"valid": lg.get("valid"), "target": lg.get("target"), "failed": sorted(lg.get("failed") or [])}
    return now, logged, c


def _rechecks(rep: _Report, root: Path, studio) -> None:
    rep.checked.append("studio_rechecks")
    for o in studio:
        try:
            got = _recheck_one(root, o)
        except Exception as e:   # noqa: BLE001
            rep.add("studio_rechecks", "info", f"the design of occurrence {o['occ_id']} could not be checked again: {e}", {"occ_id": o["occ_id"]})
            continue
        if got is None:
            continue
        now, logged, _ = got
        if now != logged:
            rep.add("studio_rechecks", "info", f"the design {(o.get('inputs') or {}).get('studio', {}).get('design')} (occurrence "
                    f"{o['occ_id']}) is checked differently today on its own brief and files: logged {logged}, today {now} (a tool changed)",
                    {"occ_id": o["occ_id"], "logged": logged, "today": now})


def _similar_index(rep: _Report, home: Path) -> None:
    rep.checked.append("similar_index")
    try:
        from ..evals.library import LazyArchive
        from ..floorplan import similar as SM
        key = SM._key(SM.fingerprint(LazyArchive(home)))
        d = SM.index_dir(home)
        if not (d / f"index-{key[:24]}.json").is_file():
            rep.add("similar_index", "info", "the similarity index is older than the archive (the next similar search builds it, about a minute)",
                    {"index_dir": str(d)}, _fix("build the similarity index now", "server", "similar_index"))
    except Exception as e:   # noqa: BLE001
        rep.add("similar_index", "info", f"the similarity index could not be compared with the archive: {e}", {})


def _git(home: Path, *args: str):
    return subprocess.run(["git", "--no-optional-locks", "-C", str(home), "-c", "core.autocrlf=false", *args],
                          capture_output=True, encoding="utf-8", errors="replace")


def _removal_explains(home: Path, path: str, code: str, removed) -> bool:
    """A change of a committed archive file that the removal record explains (AR37): a file it names deleted, or a table
    whose lines are the committed ones minus lines the record names (plus lines appended after them)."""
    if removed is None or not removed or not path.startswith("archive/"):
        return False
    from .remove import table_kind
    rel = path[len("archive/"):]
    if "D" in code and removed.skips_file(rel):
        return True
    if table_kind(rel) is None:
        return False
    head = subprocess.run(["git", "--no-optional-locks", "-C", str(home), "show", f"HEAD:{path}"], capture_output=True)
    if head.returncode != 0:
        return False
    old = [ln for ln in head.stdout.splitlines() if ln.strip()]
    keep = [ln for ln in old if not removed.skips_line(rel, json.loads(ln))]
    if len(keep) == len(old):
        return False
    p = home / path
    now = [ln for ln in p.read_bytes().splitlines() if ln.strip()] if p.is_file() else []
    return now[:len(keep)] == keep


def _working_tree(rep: _Report, home: Path, removed=None) -> None:
    rep.checked.append("working_tree")
    top = _git(home, "rev-parse", "--show-toplevel")
    if top.returncode != 0 or Path(top.stdout.strip()).resolve() != home.resolve():
        rep.add("working_tree", "info", "STC_HOME is not the top folder of a git repository: uncommitted additions cannot be checked",
                {"home": str(home)})
        return
    st = _git(home, "status", "--porcelain", "-z", "--untracked-files=all", "--", "archive")
    items = [x for x in st.stdout.split("\0") if x]
    added, appended, changed, taken = [], [], [], []
    for it in items:
        code, path = it[:2], it[3:]
        if path in ("archive/.lock", "archive/index.sqlite", "archive/index.sqlite-journal"):
            continue
        if code.strip() in ("D", "M") and _removal_explains(home, path, code, removed):
            taken.append(path)
            continue
        if code == "??" or "A" in code:
            added.append(path)
            continue
        if code.strip() == "M":
            head = subprocess.run(["git", "--no-optional-locks", "-C", str(home), "show", f"HEAD:{path}"], capture_output=True)
            now = (home / path).read_bytes() if (home / path).is_file() else None
            if head.returncode == 0 and now is not None and path.endswith(".jsonl") and now.startswith(head.stdout):
                appended.append(path)
                continue
        changed.append(f"{code.strip()} {path}")
    if changed:
        rep.add("working_tree", "stop", f"{len(changed)} committed archive files changed other than by appended lines: {', '.join(changed[:10])}",
                {"changed": changed})
    if taken:
        rep.add("working_tree", "fix", f"a removal not committed yet: {len(taken)} committed files deleted or cut as the removal record says",
                {"files": len(taken)}, _fix("commit the removal (one commit, after the tag on the commit before)", "orchestrator", "commit"))
    if added or appended:
        rep.add("working_tree", "fix", f"additions not committed yet: {len(added)} new files, {len(appended)} tables with appended lines",
                {"new_files": len(added), "tables": appended},
                _fix("commit the archive (`stc archive commit`, dry run first)", "orchestrator", "commit"))


# --------------------------------------------------------------------------------------------------- a project ---

def _project(rep: _Report, home: Path, root: Path, project: Path, occs, verdicts, lineage, recheck: bool) -> None:
    from . import provenance as P
    rep.checked.append("project")
    psha = P.path_sha256(project)
    ledger = {}
    lp = project / "archive.json"
    if lp.is_file():
        ledger = json.loads(lp.read_text(encoding="utf-8"))
    occ_ids = {o["occ_id"] for o in occs}
    vids = {v["verdict_id"] for v in verdicts}
    near_children = {(l.get("child") or {}).get("hash") for l in lineage if l.get("relation") == ST.NEAR}
    for a in ledger.get("additions") or []:
        if a.get("status") in ("left_out", "refused") or not a.get("hash"):
            continue
        miss = []
        if a.get("occ_id") and a["occ_id"] not in occ_ids:
            miss.append("occurrence")
        if a.get("verdict_id") and a["verdict_id"] not in vids:
            miss.append("approval verdict")
        if a.get("lineage") and a["hash"] not in near_children:
            miss.append("near-duplicate link")
        if not (root / Store.drawing_rel(a["hash"])).is_file():
            miss.append("drawing")
        if miss:
            rep.add("ledger", "fix", f"the addition of {a.get('design')} (card {a.get('card')}) is in the project's ledger but its "
                    f"{', '.join(miss)} is not in the archive", {"design": a.get("design"), "card": a.get("card"), "missing": miss},
                    _fix("write the addition again from the ledger (the same bytes)", "server", "replay_addition", design=a.get("design"),
                         card=a.get("card")))
    # project approvals against the archive's verdicts
    ap = {}
    af = project / "approvals.json"
    if af.is_file():
        ap = json.loads(af.read_text(encoding="utf-8"))
    latest = {}
    for e in ap.get("entries") or []:
        latest[e.get("design")] = e
    eff = ST.approvals(home)
    withdrawn = {v.get("refers_to") for v in verdicts if v.get("kind") == ST.WITHDRAWS}
    mine = defaultdict(list)
    for v in verdicts:
        if v.get("kind") != ST.APPROVED or v["verdict_id"] in withdrawn:
            continue
        s0 = (v.get("sources") or [{}])[0]
        if (s0.get("project") or {}).get("path_sha256") == psha:
            mine[s0.get("design")].append(v)
    for design, e in sorted(latest.items(), key=lambda kv: str(kv[0])):
        h = e.get("drawing")
        in_arch = bool(h) and (root / Store.drawing_rel(h)).is_file()
        if e.get("approved") and in_arch and not mine.get(design):
            rep.add("approvals", "fix", f"the project approval of {design} has no verdict in the archive, where its drawing is",
                    {"design": design, "hash": h}, _fix("write the approval verdict", "server", "approval_verdict", design=design, hash=h))
        if not e.get("approved") and mine.get(design):
            rep.add("approvals", "fix", f"the approval of {design} was withdrawn in the project but its archive verdict still holds",
                    {"design": design, "verdicts": [v["verdict_id"] for v in mine[design]]},
                    _fix("write the withdrawal", "server", "withdraw_verdict", design=design, verdicts=[v["verdict_id"] for v in mine[design]]))
    if not recheck:
        return
    # checks under the project's current brief and files
    cur = {}
    for f in ("criteria", "goals", "strategies", "measures"):
        p = project / "brief" / f"{f}.md"
        if p.is_file():
            cur[f"{f}.md"] = p.read_text(encoding="utf-8")
    zp = project / "brief" / "zones.md"
    if zp.is_file():
        cur["zones.md"] = zp.read_text(encoding="utf-8")
    if len([k for k in cur if k != "zones.md"]) < 4:
        return
    files_sha = hashlib.sha256(json.dumps(cur, sort_keys=True).encode("utf-8")).hexdigest()
    for o in occs:
        if not ST.is_studio_occurrence(o) or (o.get("project") or {}).get("path_sha256") != psha:
            continue
        st_ = (o.get("inputs") or {}).get("studio") or {}
        bp = project / "subdivisions" / str(st_.get("subdivision")) / "apartments" / str(st_.get("apartment")) / "brief.json"
        brief = json.loads(bp.read_text(encoding="utf-8")) if bp.is_file() else None
        try:
            got = _recheck_one(root, o, brief=brief, files_text=dict(cur)) if brief is not None else None
        except Exception:   # noqa: BLE001
            got = None
        if got is None:
            continue
        now, logged, c = got
        if now != logged:
            rep.add("project_rechecks", "info", f"{st_.get('design')} is checked differently under the project's current brief: "
                    f"logged {logged}, now {now} (the brief changed)", {"design": st_.get("design"), "logged": logged, "now": now})
        e = latest.get(st_.get("design"))
        ctx = (e or {}).get("context") or {}
        failed_ticked = [x["id"] for x in c["lines"] if x["file"] == "criteria" and x["covered"] and x["verdict"] == "not met"]
        if e and e.get("approved") and (ctx.get("files_sha256") not in (None, files_sha) or ctx.get("rule_set") not in (None, "base-2026-10-13")) \
                and failed_ticked:
            rep.add("approval_context", "info", f"{st_.get('design')} was approved under other files or rules and now fails "
                    f"{', '.join(failed_ticked)}", {"design": st_.get("design"), "failed": failed_ticked})


def text(res: dict) -> str:
    c = res["counts"]
    L = [f"ARCHIVE HEALTH {res['home']}" + (f" (project {res['project']})" if res.get("project") else ""),
         f"{c['occurrences']} occurrences ({c['studio_occurrences']} added from studio projects), {c['placements']} placements, "
         f"{c['verdicts']} verdicts; checks: {', '.join(res['checked'])}",
         f"findings: {c['findings']['stop']} stop, {c['findings']['fix']} fix, {c['findings']['info']} info"]
    for sev in ("stop", "fix", "info"):
        for f in res["findings"]:
            if f["severity"] == sev:
                fx = f" -> fix by {f['fix']['by']}: {f['fix']['what']}" if f.get("fix") else ""
                L.append(f"{sev.upper()} {f['id']}: {f['what']}{fx}")
    if not res["findings"]:
        L.append("everything checked is fine")
    return "\n".join(L)
