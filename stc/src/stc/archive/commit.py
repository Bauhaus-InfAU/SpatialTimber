"""`stc archive commit`: the deliberate step that commits new archive data with git in `STC_HOME`.

`git add archive` (the lock file and the SQLite index are left out whatever `.gitignore` says) and one commit whose message
lists what was added: drawings, shapes, blobs, rule sets, measures and the table lines appended to each table. It never
pushes and never touches a remote. `STC_HOME` must be the top folder of its own git repository. With nothing to commit it
says so and exits cleanly. The archive lock is held while staging and committing, so a writer cannot be half way through.
"""
from __future__ import annotations

import subprocess
from collections import Counter
from pathlib import Path

from .add import archive_root
from .store import ArchiveLock

NOT_DATA = ("archive/.lock", "archive/index.sqlite", "archive/index.sqlite-journal")     # never committed, whatever .gitignore says
KINDS = (("drawings/", "drawings"), ("shapes/", "shapes"), ("blobs/", "blobs"), ("rulesets/", "rule-set files"),
         ("measures/", "measure files"), ("releases/", "release files"))


class CommitError(RuntimeError):
    pass


def _git(home: Path, *args: str, check: bool = True) -> str:
    # byte for byte: the archive is checked by SHA256, so no line-ending conversion whatever the user's git config says
    r = subprocess.run(["git", "-C", str(home), "-c", "core.autocrlf=false", "-c", "core.safecrlf=false", *args], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and r.returncode != 0:
        raise CommitError(f"git {' '.join(args)}: {(r.stdout + r.stderr).strip()}")
    return r.stdout


def _toplevel(home: Path) -> Path | None:
    r = subprocess.run(["git", "-C", str(home), "rev-parse", "--show-toplevel"], capture_output=True, text=True, encoding="utf-8")
    return Path(r.stdout.strip()).resolve() if r.returncode == 0 and r.stdout.strip() else None


def describe(home: Path) -> dict:
    """What is staged under `archive/`: `{"files": {kind: n added}, "modified": [...], "lines": {table: lines added}}`."""
    names = _git(home, "diff", "--cached", "--no-renames", "--name-status", "-z", "--", "archive").split("\0")
    status = [(names[i], names[i + 1]) for i in range(0, len(names) - 1, 2)]
    files, modified = Counter(), []
    for s, p in status:
        rel = p[len("archive/"):] if p.startswith("archive/") else p
        if s.startswith("A"):
            kind = next((k for pre, k in KINDS if rel.startswith(pre)), "other files")
            if not rel.endswith(".meta.json") and not rel.startswith("tables/"):      # table lines are counted below
                files[kind] += 1
        else:
            modified.append(f"{s} {p}")
    lines = {}
    for ln in _git(home, "diff", "--cached", "--no-renames", "--numstat", "--", "archive").splitlines():
        add, dele, p = ln.split("\t", 2)
        rel = p[len("archive/"):] if p.startswith("archive/") else p
        if rel.startswith("tables/") and add.isdigit() and int(add):
            lines[rel[len("tables/"):]] = int(add)
    return {"files": dict(files), "modified": modified, "lines": lines, "n_paths": len(status)}


def message(d: dict) -> str:
    parts = [f"{n} {k}" for k, n in sorted(d["files"].items(), key=lambda kv: kv[0])]
    parts += [f"{n} lines to {t}" for t, n in sorted(d["lines"].items())]
    subject = "archive: add " + (", ".join(parts) if parts else "changes")
    body = ["", "Added with `stc archive commit` (never pushed by the tool)."]
    if d["lines"]:
        body += ["", "Table lines appended:"] + [f"- {t}: {n}" for t, n in sorted(d["lines"].items())]
    if d["files"]:
        body += ["", "Files added:"] + [f"- {k}: {n}" for k, n in sorted(d["files"].items())]
    if d["modified"]:
        body += ["", "Existing archive paths changed (an append-only table grows; anything else needs a look):"] + [f"- {m}" for m in d["modified"][:50]]
    return subject + "\n" + "\n".join(body) + "\n"


def commit(home, dry_run: bool = False, extra_message: str | None = None) -> dict:
    """Stage and commit `archive/` of `home`. Returns `{"committed": bool, "commit": sha | None, "message": str, ...describe}`."""
    root = archive_root(home)
    home = root.parent
    top = _toplevel(home)
    if top is None or top != home.resolve():
        raise CommitError(f"{home} is not the top folder of a git repository (git top level: {top}); `stc archive commit` commits in STC_HOME only")
    with ArchiveLock(root / ".lock", timeout=30):
        _git(home, "add", "--", "archive")
        _git(home, "reset", "-q", "--", *NOT_DATA, check=False)
        d = describe(home)
        if d["n_paths"] == 0:
            return {"committed": False, "commit": None, "message": "", **d}
        msg = message(d) + (f"\n{extra_message}\n" if extra_message else "")
        if dry_run:
            _git(home, "reset", "-q", "--", "archive")
            return {"committed": False, "commit": None, "message": msg, **d}
        _git(home, "commit", "-q", "-m", msg, "--only", "--", "archive")   # only archive/, whatever else is staged
        sha = _git(home, "rev-parse", "HEAD").strip()
    return {"committed": True, "commit": sha, "message": msg, **d}
