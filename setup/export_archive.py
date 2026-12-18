"""Write a cleaned copy of the archive repository for publication: the same files, with every local folder path
replaced by a placeholder, the changed blobs re-addressed, and a gate that refuses a copy with anything personal left.

    python setup/export_archive.py [--home <archive repository>] [--out local/export/<new folder>] [--deny <file>]

Run it with the hub's stc environment (local/envs/stc). It reads the archive and never writes into it.

What it does:
1. Takes the archive's tracked files (`git ls-files`; a folder without git: every file but `.git`).
2. Replaces each path into a Windows or macOS user folder (a drive or `/`, then `Users`, then a name, in any of the
   separator forms a file holds: `/`, `\\`, or the same escaped once or twice) by a placeholder, up to and including the
   first folder whose name starts with `SpatialTimber`: `<workspace>` when that folder is exactly `SpatialTimber`,
   `<documents>` for any other such folder, which keeps only the path's last name (with a 6-hex hash of the dropped
   folders where two different paths end in the same name); a user path without such a folder becomes `<home>`. Everything else in
   every file stays byte for byte as it is, so a file without such a path is unchanged.
3. Blobs are content-addressed (`archive/blobs/<sha256>` with `<sha256>.meta.json`). A blob whose bytes changed gets
   its new sha256 as its name; every other file that names the old sha256 names the new one, and this repeats until
   nothing changes (a blob citing a changed blob changes too). The meta files get the new sha256 and size.
4. Adds a README draft and `.gitattributes` (`* -text`) and makes sure `.gitignore` ignores `*.pkl`.
5. The gate, over every written file: no user folder path left, no folder kept after `<documents>`, no mail address, no word of the `--deny` file
   (one literal per line, case ignored; keep that file under `local/`, never in git); every blob hashes to its name
   and its meta agrees; no re-addressed old sha256 is named anywhere (but in a meta's `source_files`, which names the
   file a blob was imported from in an older archive and stays as it was); as many blob references as in the source.

It writes `<out>/tree/` (the cleaned files) and `<out>/report.json` (the gate's report). It refuses an `--out` that
exists, lies inside the archive or STC_HOME, or lies inside a git work tree that does not ignore it. It runs no
git command that writes: no init, no commit, no push. Exit code 0 when the gate passes, 1 when it fails.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

HUB = Path(__file__).resolve().parents[1]

# a path into a user folder, in the separator forms a file holds: / and \ (also escaped once or twice inside JSON)
SEP = r"(?:\\{1,4}|/)"
SEG = r"[^\\/\"'\r\n<>|*?:]+"
USER = rf"(?:\b[A-Za-z]:{SEP}|/(?:[A-Za-z]/)?)Users{SEP}{SEG}"
TSEG = r"[^\\/\"'\r\n<>|*?:`]+"
ROOTED = re.compile(rf"{USER}(?:{SEP}{SEG}){{0,4}}?{SEP}(?P<root>SpatialTimber{TSEG[:-1]}*)(?P<tail>(?:{SEP}{TSEG})*)")
DOC_AFTER = re.compile(rf"<documents>(?P<tail>(?:{SEP}{TSEG})*)")
HOME_ONLY = re.compile(USER)
# what the gate looks for: any user folder, any mail address
LEFT_USERS = re.compile(rf"Users{SEP}")
MAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
HEX64 = re.compile(r"[0-9a-f]{64}")
BLOBS = "archive/blobs/"
PKL = "*.pkl"

README = """# SpatialTimber Apartment Archive (data)

This repository holds the apartment archive of the research project SpatialTimber: apartment floor plans designed by the project's AI design agents and scripts, each stored with the record of how it was made.

## Licence

The data in this repository is licensed under the Creative Commons Attribution 4.0 International licence (CC BY 4.0, see `LICENSE`). Credit it as "SpatialTimber" with the address of this repository. The project's code, including `export_archive.py`, is under the Apache 2.0 licence of its own repository.

## What is in it

- `archive/drawings/`: {drawings} drawings (one floor plan each, content-addressed, `dz1` hash).
- `archive/shapes/`: {shapes} apartment outlines the drawings are placed on.
- `archive/tables/`: the append-only tables; `occurrences/` holds {occurrences} occurrences, one per drawing made, with its provenance (who designed it, which model, tool and prompt, which rules it was checked against, the run and its outcome).
- `archive/measures/`: the measured values per placement.
- `archive/rulesets/`: the rule sets the plans were checked against.
- `archive/blobs/`: {blobs} content-addressed blobs (prompts, briefs, checker files, run records) the tables refer to.
- `briefs/`: the two source building briefs.
- `archive/FORMAT.md` and `archive/INDEX.md`: the formats and the index of the archive.

Interiors added later from the project's Design Studio carry `inputs.studio` in their occurrences; the project's apps mark them as added.

## How this copy was made

This is a cleaned copy of the project's working archive, made by `export_archive.py`:

- Local folder paths in the run records were replaced by `<workspace>` (the rest of the path kept), `<documents>` (only the last name kept, with a short hash of the dropped folders where two names would clash) or `<home>`.
- `.gitattributes` keeps git from converting line endings: the blob names are the sha256 of the exact bytes.
- {readdressed} blobs changed by that replacement and carry new sha256 names; every reference to them was rewritten. Drawings, shapes and measures are unchanged, so drawing hashes (the interior ids) are the same as in the working archive.
- A blob's meta may name, in `source_files`, the file it was imported from in an older archive; that name is kept as it was, also where the blob itself was re-addressed.
- `occ_id` was hashed from the original record when the occurrence was written. It is kept as an identifier and cannot be recomputed from this copy.
- `project.path_sha256` is kept: it is a hash of a project folder's path, used to group the occurrences of one project.
- The derived stores (`index.sqlite`, `facts.sqlite`, caches) are not included; the project's `stc` library rebuilds them.

## Reading it

With the project's `stc` library: `stc archive --home <this folder> health` checks the archive, `stc archive --home <this folder> query` lists placements, drawings or occurrences.
"""


def fail(msg: str) -> None:
    print(f"error: {msg}", file=sys.stderr)
    raise SystemExit(2)


def inside(p: Path, root: Path) -> bool:
    try:
        p.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def check_out(out: Path, home: Path) -> None:
    """Refuse an output that exists, lies in the archive or STC_HOME, or in a git work tree that does not ignore it."""
    if out.exists():
        fail(f"{out} exists: every run writes a new folder")
    if inside(out, home):
        fail(f"{out} lies inside the archive {home}")
    sh = os.environ.get("STC_HOME")
    if sh and inside(out, Path(sh)):
        fail(f"{out} lies inside STC_HOME {sh}")
    anc = out.resolve().parent
    while not anc.exists():
        anc = anc.parent
    top = subprocess.run(["git", "-C", str(anc), "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    if top.returncode == 0:
        ign = subprocess.run(["git", "-C", top.stdout.strip(), "check-ignore", "-q", str(out.resolve())], capture_output=True)
        if ign.returncode != 0:
            fail(f"{out} lies inside the git work tree {top.stdout.strip()} and is not ignored there")


def tracked(home: Path) -> list[str]:
    if (home / ".git").exists():
        r = subprocess.run(["git", "-C", str(home), "ls-files", "-z"], capture_output=True, check=True)
        return sorted(f for f in r.stdout.decode("utf-8").split("\0") if f)
    return sorted(p.relative_to(home).as_posix() for p in home.rglob("*") if p.is_file() and ".git" not in p.relative_to(home).parts)


def as_text(b: bytes) -> str | None:
    try:
        return b.decode("utf-8")
    except UnicodeDecodeError:
        return None


def doc_parts(tail: str) -> tuple[str, str, str]:
    """(separator, dropped folders as a/b/c, last name) of the part of a path after a documents root."""
    sep = re.match(SEP, tail).group(0) if tail else "/"
    segs = [x for x in re.split(SEP, tail) if x]
    return sep, "/".join(segs[:-1]), (segs[-1] if segs else "")


def doc_names(texts) -> set[str]:
    """The last names that end documents paths with different dropped folders (they get a short hash)."""
    seen: dict[str, set] = {}
    for t in texts:
        for m in ROOTED.finditer(t):
            if m.group("root") != "SpatialTimber":
                _, dropped, last = doc_parts(m.group("tail"))
                seen.setdefault(last, set()).add(dropped)
    return {k for k, v in seen.items() if len(v) > 1}


def clean_paths(s: str, clash: set = frozenset()) -> tuple[str, int]:
    """A user folder path up to its SpatialTimber root becomes <workspace> (the rest kept); a documents path becomes
    <documents> and its last name only, with a short hash of the dropped folders where two such names clash."""
    n = 0

    def rooted(m):
        nonlocal n
        n += 1
        if m.group("root") == "SpatialTimber":
            return "<workspace>" + m.group("tail")
        sep, dropped, last = doc_parts(m.group("tail"))
        if not last:
            return "<documents>"
        if last in clash:
            return f"<documents>{sep}{hashlib.sha256(dropped.encode('utf-8')).hexdigest()[:6]}{sep}{last}"
        return f"<documents>{sep}{last}"

    def home_only(m):
        nonlocal n
        n += 1
        return "<home>"

    s = ROOTED.sub(rooted, s)
    s = HOME_ONLY.sub(home_only, s)
    return s, n


def is_blob(rel: str) -> bool:
    return rel.startswith(BLOBS) and not rel.endswith(".meta.json") and HEX64.fullmatch(rel[len(BLOBS):]) is not None


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def blob_refs(files: dict[str, bytes], names: set[str]) -> int:
    """How many 64-hex tokens outside the blob files' own names name a blob of `names`."""
    n = 0
    for rel, b in files.items():
        if rel.endswith(".meta.json"):
            continue
        t = b.decode("latin-1")
        n += sum(1 for h in HEX64.findall(t) if h in names)
    return n


def export(home: Path, out: Path, deny: list[str]) -> dict:
    src = {rel: (home / rel).read_bytes() for rel in tracked(home)}
    # 1. the paths
    cleaned, replaced = {}, {}
    clash = doc_names(t for t in (as_text(b) for b in src.values()) if t is not None)
    for rel, b in src.items():
        t = as_text(b)
        if t is None:
            cleaned[rel] = b
            continue
        c, n = clean_paths(t, clash)
        cleaned[rel] = c.encode("utf-8") if n else b
        if n:
            replaced[rel] = n
    # 2. re-address the changed blobs until nothing changes
    old_names = {rel[len(BLOBS):] for rel in src if is_blob(rel)}
    new_of: dict[str, str] = {}
    cur = dict(cleaned)
    for rounds in range(1, 50):
        def swap(b: bytes) -> bytes:
            t = as_text(b)
            if t is None or not new_of:
                return b
            u = HEX64.sub(lambda m: new_of.get(m.group(0), m.group(0)), t)
            return u.encode("utf-8") if u != t else b
        cur = {rel: (b if rel.endswith(".meta.json") else swap(cleaned[rel])) for rel, b in cleaned.items()}
        nxt = {}
        for rel, b in cur.items():
            if is_blob(rel):
                o = rel[len(BLOBS):]
                if sha(b) != o:
                    nxt[o] = sha(b)
        if nxt == new_of:
            break
        new_of = nxt
    else:
        fail("re-addressing did not settle in 50 rounds")
    # 3. the tree: blobs under their new names, metas updated
    tree: dict[str, bytes] = {}
    for rel, b in cur.items():
        if rel.endswith(".meta.json") and rel.startswith(BLOBS):
            o = rel[len(BLOBS):-len(".meta.json")]
            n = new_of.get(o, o)
            m = json.loads(cleaned[rel].decode("utf-8"))
            if n != o:
                m["sha256"] = n
                m["bytes"] = len(cur[BLOBS + o])
            txt = json.dumps(m, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
            tree[f"{BLOBS}{n}.meta.json"] = (txt + ("\n" if src[rel].endswith(b"\n") else "")).encode("utf-8") if n != o else cleaned[rel]
        elif is_blob(rel):
            o = rel[len(BLOBS):]
            tree[BLOBS + new_of.get(o, o)] = b
        else:
            tree[rel] = b
    # 4. README draft and .gitignore
    gi = tree.get(".gitignore", b"").decode("utf-8")
    if PKL not in gi.split("\n"):
        gi = gi + ("" if gi.endswith("\n") or not gi else "\n") + "# derived caches, rebuilt by stc\n" + PKL + "\n"
        tree[".gitignore"] = gi.encode("utf-8")
    occ = sum(1 for rel, b in tree.items() if rel.startswith("archive/tables/occurrences/") for ln in b.splitlines() if ln.strip())
    counts = {"files": len(tree), "drawings": sum(1 for r in tree if r.startswith("archive/drawings/")),
              "shapes": sum(1 for r in tree if r.startswith("archive/shapes/")),
              "blobs": sum(1 for r in tree if is_blob(r)), "occurrences": occ}
    if ".gitattributes" not in tree:
        tree[".gitattributes"] = b"# the archive's files are stored byte for byte (blob names are sha256 of the bytes): no line-ending conversion\n* -text\n"
    if "README.md" not in tree:
        tree["README.md"] = README.format(readdressed=len(new_of), **counts).encode("utf-8")
    # 5. the gate
    report = gate(src, tree, new_of, old_names, deny)
    report.update(source=str(home), counts_source={"files": len(src), "blobs": len(old_names),
                  "drawings": sum(1 for r in src if r.startswith("archive/drawings/")),
                  "shapes": sum(1 for r in src if r.startswith("archive/shapes/")),
                  "occurrences": sum(1 for rel, b in src.items() if rel.startswith("archive/tables/occurrences/") for ln in b.splitlines() if ln.strip())},
                  counts_export=counts, files_with_paths=len(replaced), paths_replaced=sum(replaced.values()),
                  blobs_readdressed=len(new_of), rounds=rounds, bytes=sum(len(b) for b in tree.values()),
                  made=dt.datetime.now().isoformat(timespec="seconds"))
    out.mkdir(parents=True)
    for rel, b in tree.items():
        p = out / "tree" / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b)
    (out / "report.json").write_text(json.dumps(report, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return report


def gate(src: dict, tree: dict, new_of: dict, old_names: set, deny: list[str]) -> dict:
    found = []

    def hit(kind, rel, text):
        found.append({"check": kind, "file": rel, "at": text[:80]})

    low = [d.lower() for d in deny if d.strip()]
    for rel, b in tree.items():
        t = b.decode("latin-1") if as_text(b) is None else b.decode("utf-8")
        for m in LEFT_USERS.finditer(t):
            hit("user folder path", rel, t[max(0, m.start() - 20):m.end() + 40])
        for m in DOC_AFTER.finditer(t):
            segs = [x for x in re.split(SEP, m.group("tail")) if x]
            if len(segs) > 2 or (len(segs) == 2 and not re.fullmatch(r"[0-9a-f]{6}", segs[0])):
                hit("documents folder kept", rel, m.group(0))
        for m in MAIL.finditer(t):
            hit("mail address", rel, m.group(0))
        tl = t.lower()
        for d in low:
            if d in tl or d in rel.lower():
                hit("denied word", rel, f"word {low.index(d) + 1} of the deny list")
        if is_blob(rel) and sha(b) != rel[len(BLOBS):]:
            hit("blob hash", rel, sha(b))
        if rel.startswith(BLOBS) and rel.endswith(".meta.json"):
            m = json.loads(b)
            n = rel[len(BLOBS):-len(".meta.json")]
            if m.get("sha256") != n or (BLOBS + n) not in tree or ("bytes" in m and m["bytes"] != len(tree[BLOBS + n])):
                hit("blob meta", rel, json.dumps({k: m.get(k) for k in ("sha256", "bytes")}))
        if new_of:
            # a meta's `source_files` names the file a blob was imported from in an older archive: history, kept as it was
            hist = set(HEX64.findall(" ".join(json.loads(b).get("source_files") or []))) if rel.startswith(BLOBS) and rel.endswith(".meta.json") else set()
            for h in (set(HEX64.findall(t)) & set(new_of)) - hist:
                hit("stale blob name", rel, h)
    names_new = {r[len(BLOBS):] for r in tree if is_blob(r)}
    before = blob_refs(src, old_names)
    after = blob_refs(tree, names_new)
    if before != after:
        hit("blob references", "*", f"{before} before, {after} after")
    by = {}
    for f in found:
        by[f["check"]] = by.get(f["check"], 0) + 1
    return {"passed": not found, "findings": len(found), "by_check": by, "first": found[:40],
            "blob_references": {"source": before, "export": after}, "deny_words": len(low)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--home", help="the archive repository (default STC_HOME, else <hub>/archive)")
    ap.add_argument("--out", help="a new folder (default <hub>/local/export/archive-<time>)")
    ap.add_argument("--deny", help="a file of literal words that must not appear (one per line), kept under local/")
    a = ap.parse_args(argv)
    home = Path(a.home or os.environ.get("STC_HOME") or HUB / "archive").resolve()
    if not (home / "archive").is_dir():
        fail(f"{home} holds no archive/ folder")
    out = Path(a.out) if a.out else HUB / "local" / "export" / f"archive-{dt.datetime.now():%Y%m%d-%H%M%S}"
    check_out(out, home)
    deny = Path(a.deny).read_text(encoding="utf-8").splitlines() if a.deny else []
    r = export(home, out, deny)
    print(json.dumps({k: r[k] for k in ("passed", "findings", "by_check", "counts_source", "counts_export", "files_with_paths",
                                         "paths_replaced", "blobs_readdressed", "rounds", "bytes", "blob_references")}, indent=1))
    print(f"tree: {out / 'tree'}\nreport: {out / 'report.json'}")
    return 0 if r["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
