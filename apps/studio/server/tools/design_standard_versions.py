"""Write the list of every version the standard design files ever had (IN75, H269).

The standard is `stc/floorplan-designer/design/{criteria,goals,strategies,measures}.md` (`standard.standard_dir()`). A
project's copy of a file that equals any of these versions was never changed in the project and follows the standard
(`stc_studio.standard`). The served studio runs from a built copy without git history, so the list is kept as data:
`stc/src/stc/data/design_standard/versions.json`, one entry per distinct content (hash of the normalised bytes, see
`standard.content_hash`), oldest first, with the date and commit where that content first appeared; the current content
is always the last entry. A test fails when the standard's current hash is not the last entry: run this script after
every change of a standard file and commit the list with it.

The entries the list already holds are kept as they are, in their order: the versions of before the files moved into
this repository (2026-12-14) are in no history here, so the list itself is their record. A content this repository's
history holds and the list does not is added behind them, and the current content is moved to the end.

    python tools/design_standard_versions.py           # write the list
    python tools/design_standard_versions.py --check   # exit 1 when the list is not up to date
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from stc_studio import standard as SD  # noqa: E402


def _git(*args, cwd=ROOT) -> bytes:
    return subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, check=True).stdout


def _kept(f: str) -> list[dict]:
    """The entries the list holds now for `f` (the record of the versions no history here holds)."""
    try:
        doc = json.loads(SD.VERSIONS_FILE.read_bytes().decode("utf-8"))
    except (OSError, ValueError):
        return []
    return [dict(e) for e in (doc.get("files") or {}).get(f) or [] if isinstance(e, dict) and e.get("hash")]


def versions_of(f: str) -> list[dict]:
    path = SD.standard_dir() / f"{f}.md"
    folder, rel = path.parent, f"./{path.name}"
    seen: dict[str, dict] = {e["hash"]: e for e in _kept(f)}
    # every commit of HEAD's history that touched the file, merged side branches included, oldest first
    revs = _git("log", "--full-history", "--reverse", "--format=%H %cI", "HEAD", "--", rel, cwd=folder).decode().split("\n")
    for r in revs:
        if not r.strip():
            continue
        commit, when = r.split(" ", 1)
        try:
            b = _git("show", f"{commit}:{rel}", cwd=folder)
        except subprocess.CalledProcessError:   # the commit deleted the file
            continue
        h = SD.content_hash(b)
        if h not in seen:
            seen[h] = {"hash": h, "date": when[:10], "commit": commit[:12]}
    out = list(seen.values())
    cur = SD.content_hash(path.read_bytes())
    last = next((e for e in out if e["hash"] == cur), None)
    if last is None:   # the working copy holds a version not committed yet
        last = {"hash": cur, "date": None, "commit": None}
    else:
        out.remove(last)
    out.append(last)
    return out


def build() -> dict:
    return {"format": SD.VERSIONS_FORMAT,
            "note": "Written by tools/design_standard_versions.py from the git history of floorplan-designer/design/; "
                    "the last entry of each file is its current content. Do not edit by hand.",
            "files": {f: versions_of(f) for f in SD.FILES}}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true", help="exit 1 when the list is not up to date")
    a = ap.parse_args(argv)
    doc = build()
    text = json.dumps(doc, indent=1, ensure_ascii=False) + "\n"
    path = SD.VERSIONS_FILE
    if a.check:
        now = path.read_bytes().decode("utf-8") if path.is_file() else ""
        if now != text:
            print(f"{path} is not up to date; run python tools/design_standard_versions.py")
            return 1
        print(f"{path} is up to date")
        return 0
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode("utf-8"))
    print(f"wrote {path}: " + ", ".join(f"{f} {len(v)}" for f, v in doc["files"].items()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
