"""The rebuildable cache of query-measured placements (decision AR25) and the split between it and the archive.

`<STC_HOME>/cache/` has the archive's own layout (`drawings/<h2>/<hash>.json`, `tables/placements.jsonl`,
`tables/lineage.jsonl`, `measures/<family>@<version>/<h2>.jsonl`), the same canonical lines and the same append-only,
keyed writes under its own lock (`cache/.lock`). It is outside git (`.gitignore`) and may be deleted at any time: the
next library query measures its placements again (`stc.evals.library`, first-query measuring, AR5). Every reader merges
archive and cache (`stc.evals.status.Archive`); a key lives in exactly one of the two.

What lives where:

- **archive** (committed): every placement that occurred or was imported (sources `occurrence`, `reconstruction`,
  `library`), every library member the caller of `split` names (`member_ids`), every moved version's placement whose
  original placement is committed, with their completed drawings, `doors_completed` lineage lines and measure lines;
  every drawn drawing (moved versions included) and every `doors_snapped` line;
- **cache**: every other placement a query measured (sources `first_query` or `doors_snapped` only), with the completed
  drawings only such placements use, their `doors_completed` lines and their measure lines.

`split(home, members)` moves lines and files between the two so that this holds, and checks that nothing is lost: the
multiset of all lines and the set of all drawing files are the same before and after. In a git clone it refuses to take
anything out of the archive that is committed (in `HEAD`): the committed archive only grows.
"""
from __future__ import annotations

import json
import os
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

from .store import ArchiveLock, Store, canonical_line, replace_with_retry

CACHE_DIR = "cache"
QUERY_SOURCES = {"first_query", "doors_snapped"}
TABLES = ("tables/placements.jsonl", "tables/lineage.jsonl")


class SplitError(RuntimeError):
    pass


def roots(home) -> tuple[Path, Path]:
    """(archive folder, cache folder) of a home."""
    home = Path(home)
    a = home / "archive" if (home / "archive").exists() else home
    return a, a.parent / CACHE_DIR


def query_made(p: dict) -> bool:
    """A placement that exists only because a query measured it (no occurrence, reconstruction or import names it)."""
    kinds = {s.get("kind") for s in p.get("sources") or []}
    return bool(kinds) and kinds <= QUERY_SOURCES


# ---- reading -----------------------------------------------------------------------------------------------------------

def _lines(path: Path) -> list[bytes]:
    if not path.exists():
        return []
    with open(path, "rb") as fh:
        return [ln if ln.endswith(b"\n") else ln + b"\n" for ln in fh.read().splitlines(keepends=True) if ln.strip()]


def _git_head(archive: Path) -> dict | None:
    """{"files": {path rel to archive: committed bytes}, "drawings": set of committed drawing names} when the archive is
    in a git work tree, else None."""
    try:
        top = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=archive, capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return None
    top = Path(top).resolve()
    try:
        rel_arch = archive.resolve().relative_to(top).as_posix()
    except ValueError:
        return None
    ls = subprocess.run(["git", "ls-tree", "-r", "--name-only", "HEAD", "--", rel_arch], cwd=top, capture_output=True, text=True)
    if ls.returncode != 0:
        return None
    names = [n for n in ls.stdout.splitlines() if n]
    return {"top": top, "rel": rel_arch, "names": {n[len(rel_arch) + 1:] for n in names}}


def _git_bytes(head: dict, rel: str) -> bytes:
    r = subprocess.run(["git", "show", f"HEAD:{head['rel']}/{rel}"], cwd=head["top"], capture_output=True)
    return r.stdout if r.returncode == 0 else b""


# ---- the split ---------------------------------------------------------------------------------------------------------

def plan(home, member_ids: set[str]) -> dict:
    """Where every placement, completed drawing, lineage line and measure line belongs (module docstring)."""
    A, C = roots(home)
    pls = {}
    for root in (A, C):
        for ln in _lines(root / "tables/placements.jsonl"):
            p = json.loads(ln)
            if p["pl_id"] in pls:
                raise SplitError(f"placement {p['pl_id']} in both the archive and the cache")
            pls[p["pl_id"]] = p
    by_drawn = {(p["drawn_hash"], p["shape_id"], p["drawn_sym"]): k for k, p in pls.items()}
    # moved drawings (AR24): moved hash -> original hash (drawn drawings live in the archive)
    snapped = {}
    for root in (A, C):
        d = root / "drawings"
        for f in sorted(d.glob("*/*.json")) if d.exists() else []:
            doc = json.loads(f.read_bytes().decode("utf-8"))
            if doc.get("doors_snapped_from"):
                snapped[doc["hash"]] = doc["doors_snapped_from"]
    keep = {k for k, p in pls.items() if not query_made(p)} | (set(member_ids) & set(pls))
    added = True
    while added:                      # a moved version's placement follows its original's
        added = False
        for k, p in pls.items():
            if k in keep or p["drawn_hash"] not in snapped:
                continue
            op = by_drawn.get((snapped[p["drawn_hash"]], p["shape_id"], p["drawn_sym"]))
            if op is not None and op in keep:
                keep.add(k)
                added = True
    used_by_archive = {pls[k]["hash"] for k in keep}
    return {"placements": pls, "keep": keep, "used_by_archive": used_by_archive, "snapped": snapped,
            "missing_members": sorted(set(member_ids) - set(pls))}


def split(home, member_ids: set[str], log=None, dry: bool = False) -> dict:
    """Move lines and files between archive and cache by `plan` (module docstring). Returns the counts moved each way
    and the sizes after; with `dry` nothing is written."""
    A, C = roots(home)
    pl = plan(home, member_ids)
    if pl["missing_members"]:
        raise SplitError(f"{len(pl['missing_members'])} library members are not placements of the archive or the cache")
    keep, pls = pl["keep"], pl["placements"]
    head = _git_head(A)
    moved = Counter()

    def target_pl(k: str) -> str:
        return "archive" if k in keep else "cache"

    # completed drawings: archive when a committed placement measures it, or when it is committed already
    files = {}
    for root, where in ((A, "archive"), (C, "cache")):
        d = root / "drawings"
        for f in sorted(d.glob("*/*.json")) if d.exists() else []:
            rel = f.relative_to(root).as_posix()
            if rel in files:
                raise SplitError(f"{rel} in both the archive and the cache")
            files[rel] = (where, f)
    dtarget = {}
    measured_by = defaultdict(set)
    for k, p in pls.items():
        measured_by[p["hash"]].add(k)
    for rel, (where, f) in files.items():
        h = Path(rel).stem
        doc_completed = None
        if where == "cache" or h in measured_by:
            doc_completed = json.loads(f.read_bytes().decode("utf-8")).get("completed_from") is not None
        if not doc_completed:
            dtarget[rel] = "archive" if where == "archive" else where     # drawn drawings stay where they are
            continue
        if head is not None and rel in head["names"]:
            dtarget[rel] = "archive"
        elif h in pl["used_by_archive"]:
            dtarget[rel] = "archive"
        elif measured_by.get(h):
            dtarget[rel] = "cache"
        else:
            dtarget[rel] = where
    drawing_target = {Path(rel).stem: t for rel, t in dtarget.items()}

    def target_line(rel: str, rec: dict, where: str) -> str:
        if rel == "tables/placements.jsonl":
            return target_pl(rec["pl_id"])
        if rel == "tables/lineage.jsonl":
            if rec.get("relation") == "doors_completed" and (rec.get("who") or {}).get("kind") in QUERY_SOURCES and rec.get("level") == "drawing":
                return drawing_target.get(rec["child"]["hash"], where)
            return "archive" if where == "archive" else where
        if rel.startswith("measures/") and "pl_id" in rec:
            return target_pl(rec["pl_id"]) if rec["pl_id"] in pls else where
        return where

    # every line file of either side
    rels = set(TABLES)
    for root in (A, C):
        m = root / "measures"
        for f in m.glob("*/*.jsonl") if m.exists() else []:
            rels.add(f.relative_to(root).as_posix())
    before, after = Counter(), Counter()
    writes = []
    carried = defaultdict(list)          # T011: measure keys moving cache -> archive, by family version (their run records follow)
    for rel in sorted(rels):
        a_lines, c_lines = _lines(A / rel), _lines(C / rel)
        new_a, new_c = [], []
        for where, lines in (("archive", a_lines), ("cache", c_lines)):
            for ln in lines:
                before[ln] += 1
                t = target_line(rel, json.loads(ln), where)
                (new_a if t == "archive" else new_c).append((where, ln))
                if t != where:
                    moved[f"lines {where}->{t}"] += 1
                    if rel.startswith("measures/") and where == "cache" and t == "archive":
                        carried[rel.split("/")[1]].append(json.loads(ln).get("pl_id"))
        # order: lines staying first in their order, then the lines coming over, in their order
        na = [ln for w, ln in new_a if w == "archive"] + [ln for w, ln in new_a if w == "cache"]
        nc = [ln for w, ln in new_c if w == "cache"] + [ln for w, ln in new_c if w == "archive"]
        for ln in na + nc:
            after[ln] += 1
        if head is not None and rel in head["names"]:
            committed = _git_bytes(head, rel)
            if not b"".join(na).startswith(committed):
                raise SplitError(f"{rel}: the split would change committed lines of the archive")
        if na != a_lines:
            writes.append((A / rel, na))
        if nc != c_lines:
            writes.append((C / rel, nc))
    if before != after:
        raise SplitError("the split would lose or duplicate lines")
    moves = [(files[rel][1], (A if t == "archive" else C) / rel) for rel, t in dtarget.items() if t != files[rel][0]]
    for src, _dst in moves:
        moved["drawings " + ("archive->cache" if str(src).startswith(str(A)) else "cache->archive")] += 1
    if not dry:
        la, lc = ArchiveLock(A / ".lock"), ArchiveLock(C / ".lock")
        C.mkdir(parents=True, exist_ok=True)
        with la, lc:
            for path, lines in writes:
                path.parent.mkdir(parents=True, exist_ok=True)
                tmp = path.with_name(path.name + f".{os.getpid()}.tmp")
                with open(tmp, "wb") as fh:
                    fh.write(b"".join(lines))
                replace_with_retry(tmp, path)
                if not lines:
                    os.remove(path)
            for src, dst in moves:
                data = src.read_bytes()
                if dst.exists():
                    if dst.read_bytes() != data:
                        raise SplitError(f"{dst}: exists with other bytes")
                else:
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    tmp = dst.with_name(dst.name + f".{os.getpid()}.tmp")
                    tmp.write_bytes(data)
                    replace_with_retry(tmp, dst)
                os.remove(src)
    if not dry and carried:
        from ..evals.measures import runs as RUNS
        RUNS.carry(C, Store(A), carried)
    out = {"placements": {"archive": sum(1 for k in pls if k in keep), "cache": sum(1 for k in pls if k not in keep)},
           "members": len(member_ids), "moved": dict(sorted(moved.items())), "files_rewritten": len(writes), "dry": dry,
           "lines_total": sum(before.values())}
    if log:
        log(f"split: {out}")
    return out


def sizes(home) -> dict:
    """Bytes and files of the archive and the cache."""
    out = {}
    for name, root in zip(("archive", "cache"), roots(home)):
        n = b = 0
        for dp, _dn, fns in os.walk(root) if root.exists() else []:
            for f in fns:
                n += 1
                b += os.path.getsize(os.path.join(dp, f))
        out[name] = {"files": n, "bytes": b}
    return out


__all__ = ["CACHE_DIR", "PRESETS", "BRIEFS", "SplitError", "roots", "query_made", "members", "plan", "split", "sizes",
           "canonical_line"]
