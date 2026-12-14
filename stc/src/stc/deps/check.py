"""`deps.lock.json` reader, the update check against local clones, and `stamp()` for provenance.

The check uses only what is in the local clones (their remote-tracking branches as last fetched). It never touches the
network unless `fetch=True` is passed, which runs `git fetch` in the clones only.
"""
from __future__ import annotations

import hashlib
import json
import os
import platform
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
LOCK = ROOT / "deps.lock.json"
# external key -> (marker in the machine_paths description, environment override, name of the clone folder env)
_MARKERS = {
    "subdivision_app": ("subdivision app clone", "STC_CLONE_SUBDIVISION_APP"),
    "furnisher": ("Furnisher clone", "E10_FURNISHER_REPO"),
    "fem_surrogate": ("FEM surrogate clone", "STC_CLONE_FEM_SURROGATE"),
}


def load_lock(path: Path | str | None = None) -> dict:
    return json.loads(Path(path or LOCK).read_text(encoding="utf-8"))


def clone_path(key: str, lock: dict | None = None) -> Path | None:
    """The local clone of an external repo: environment override first, then `machine_paths` of the lock."""
    lock = lock or load_lock()
    marker, env = _MARKERS.get(key, (None, None))
    if env and os.environ.get(env):
        return Path(os.environ[env])
    if marker:
        for p, desc in lock.get("machine_paths", {}).items():
            if isinstance(desc, str) and marker in desc:
                return Path(p)
    return None


def _git(clone: Path, *args: str, timeout: int = 60) -> tuple[int, str]:
    r = subprocess.run(["git", "-C", str(clone), *args], capture_output=True, text=True, encoding="utf-8",
                       errors="replace", timeout=timeout)
    return r.returncode, (r.stdout if r.returncode == 0 else r.stdout + r.stderr).strip()


def _is_clone(p: Path | None) -> bool:
    return bool(p) and p.is_dir() and (p / ".git").exists()


def _upstream_ref(clone: Path) -> str | None:
    rc, out = _git(clone, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}")
    if rc == 0 and out:
        return out
    for cand in ("origin/main", "origin/master"):
        if _git(clone, "rev-parse", "--verify", "--quiet", cand)[0] == 0:
            return cand
    return None


def update_check(lock: dict | None = None, fetch: bool = False, clones: dict | None = None) -> list[dict]:
    """One record per external repo: pinned commit, clone HEAD, newer commits on the remote-tracking branch, changed files."""
    lock = lock or load_lock()
    out = []
    for key, ext in lock.get("external", {}).items():
        pin = ext.get("commit")
        rec = {"key": key, "repo": ext.get("repo"), "pinned": pin, "pinned_extra": {k: v for k, v in ext.items() if k.startswith("commit_")},
               "clone": None, "head": None, "dirty": None, "upstream": None, "newer": [], "files": [], "fetched": False, "message": None}
        clone = (clones or {}).get(key) or clone_path(key, lock)
        rec["clone"] = str(clone) if clone else None
        if not _is_clone(clone):
            rec["message"] = f"no local clone at {clone}; clone {ext.get('repo')} there (or set the override variable) and run again"
            out.append(rec)
            continue
        if fetch:
            rc, msg = _git(clone, "fetch", timeout=300)
            rec["fetched"] = rc == 0
            if rc != 0:
                rec["message"] = f"git fetch failed: {msg}"
        rec["head"] = _git(clone, "rev-parse", "HEAD")[1]
        rec["dirty"] = bool(_git(clone, "status", "--porcelain")[1])
        if _git(clone, "cat-file", "-e", f"{pin}^{{commit}}")[0] != 0:
            rec["message"] = (rec["message"] or "") + f" the pinned commit {pin} is not in this clone (fetch needed?)"
            out.append(rec)
            continue
        up = _upstream_ref(clone)
        rec["upstream"] = up
        if up is None:
            rec["message"] = (rec["message"] or "") + " no remote-tracking branch in the clone"
            out.append(rec)
            continue
        rc, log = _git(clone, "log", "--format=%H\t%ad\t%an\t%s", "--date=short", f"{pin}..{up}")
        rec["newer"] = [dict(zip(("commit", "date", "author", "subject"), l.split("\t", 3))) for l in log.splitlines() if l]
        if rec["newer"]:
            rc, files = _git(clone, "diff", "--name-status", pin, up)
            rec["files"] = [l for l in files.splitlines() if l]
        out.append(rec)
    return out


def format_report(recs: list[dict], fetch: bool = False) -> str:
    L = ["Uses only the local clones as they are" + (" after `git fetch` (--fetch)." if fetch else " (no network; pass --fetch to run `git fetch` in the clones).")]
    for r in recs:
        L.append(f"\n{r['key']}  {r['repo']}")
        L.append(f"  pinned:   {r['pinned']}")
        for k, v in r["pinned_extra"].items():
            L.append(f"  {k}: {v}")
        if r["message"] and not r["head"]:
            L.append(f"  {r['message'].strip()}")
            continue
        L.append(f"  clone:    {r['clone']}")
        L.append(f"  clone at: {r['head']}{' (dirty)' if r['dirty'] else ''}")
        if r["message"]:
            L.append(f"  note:     {r['message'].strip()}")
        if r["upstream"]:
            L.append(f"  commits on {r['upstream']} beyond the pin: {len(r['newer'])}")
            for c in r["newer"]:
                L.append(f"    {c['commit'][:7]} {c['date']} {c['author']}: {c['subject']}")
            if r["files"]:
                L.append("  files changed:")
                L.extend(f"    {f}" for f in r["files"])
    return "\n".join(L)


def _sha256(p: Path) -> str:
    h = hashlib.sha256()
    h.update(p.read_bytes())
    return h.hexdigest()


def stamp(lock_path: Path | str | None = None, clones: dict | None = None) -> dict:
    """Version stamp for the provenance of a generated outcome. Reads local state only; never uses the network."""
    from importlib import metadata
    lock_path = Path(lock_path or LOCK)
    lock = load_lock(lock_path)
    ext_out = {}
    for key, ext in lock.get("external", {}).items():
        clone = (clones or {}).get(key) or clone_path(key, lock)
        e = {"pin": ext.get("commit"), "clone_head": None, "clone_dirty": None}
        if _is_clone(clone):
            e["clone_head"] = _git(clone, "rev-parse", "HEAD")[1]
            e["clone_dirty"] = bool(_git(clone, "status", "--porcelain")[1])
        if "dist" in ext:
            e["dist_sha256_pinned"] = dict(ext["dist"])
            e["dist_sha256_actual"] = {rel: (_sha256(clone / rel) if clone and (clone / rel).is_file() else None) for rel in ext["dist"]}
        ext_out[key] = e
    pkgs = {}
    for name in list(lock.get("runtime", {}).get("python_packages", {})) + ["stc"]:
        try:
            pkgs[name] = metadata.version(name)
        except metadata.PackageNotFoundError:
            pkgs[name] = None
    try:
        node = subprocess.run(["node", "--version"], capture_output=True, text=True, timeout=20).stdout.strip() or None
    except (OSError, subprocess.SubprocessError):
        node = None
    return {"lock_sha256": _sha256(lock_path), "external": ext_out, "python": platform.python_version(),
            "packages": pkgs, "node": node}


_STAMP_CACHE: dict = {}


def stamp_cached(lock_path: Path | str | None = None, clones: dict | None = None) -> dict:
    """`stamp()` once per process (and lock file state): a run that writes many outcomes asks git and the package
    metadata once. Clones are not expected to change inside one run; a long-lived process calls `stamp()` for a fresh one."""
    lp = Path(lock_path or LOCK)
    key = (str(lp), lp.stat().st_mtime_ns, repr(sorted((clones or {}).items())))
    if key not in _STAMP_CACHE:
        _STAMP_CACHE.clear()
        _STAMP_CACHE[key] = stamp(lp, clones)
    return json.loads(json.dumps(_STAMP_CACHE[key]))


def stamp_sha256(st: dict) -> str:
    """The identity of a stamp: sha256 of its canonical JSON (sorted keys, compact, UTF-8)."""
    return hashlib.sha256(json.dumps(st, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()
