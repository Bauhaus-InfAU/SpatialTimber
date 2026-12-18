"""Write a cleaned copy of the archive repository for publication: the same files, with every local folder path
replaced by a placeholder, the changed blobs re-addressed, and a gate that refuses a copy with anything personal left.

    python setup/export_archive.py [--home <archive repository>] [--out local/export/<new folder>] [--deny <file>] [--rename <file>] [--words <file>]
                                         [--fields <file>] [--hash-key <key>]

Run it with the hub's stc environment (local/envs/stc). It reads the archive and never writes into it.

What it does:
1. Takes the archive's tracked files (`git ls-files`; a folder without git: every file but `.git`).
2. Replaces each path into a Windows or macOS user folder (a drive or `/`, then `Users`, then a name, in any of the
   separator forms a file holds: `/`, `\\`, or the same escaped once or twice) by a placeholder, up to and including the
   first folder whose name starts with `SpatialTimber`: `<workspace>` when that folder is exactly `SpatialTimber`,
   `<documents>` for any other such folder, which keeps only the path's last name (with a numbered folder `dir1`,
   `dir2`, ... in front where two different paths end in the same name); a user path without such a folder becomes `<home>`. Everything else in
   every file stays byte for byte as it is, so a file without such a path is unchanged.
3. Blobs are content-addressed (`archive/blobs/<sha256>` with `<sha256>.meta.json`), rule set files are named by id but
   referenced by the sha256 of their bytes. A blob whose bytes changed gets its new sha256 as its name; every other file that names the old sha256 of a blob or rule set file names the new one, and this repeats until
   nothing changes (a blob citing a changed blob changes too). The meta files get the new sha256 and size.
   In the same pass, from files kept under `local/` so this script names nobody: `--rename` literal OLD=NEW names,
   `--words` OLD=NEW whole words (capitalised at a sentence start), `--fields` `drop a.b` / `set a.b=value` on the JSON
   documents that have the path (only where the file's own format is reproduced), and `--hash-key k`, whose string
   values become a keyed hash everywhere (HMAC-SHA256 under a key made for the run and kept nowhere; 64 hex for a
   64-hex value, else 12). A canonical JSON file that changed is written canonical
   again (a renamed key may sort elsewhere).
4. Adds a README draft and `.gitattributes` (`* -text`) and makes sure `.gitignore` ignores `*.pkl`.
5. The gate, over every written file: no user folder path left, no folder kept after `<documents>`, no mail address, no word of the `--deny` file
   (one literal per line, case ignored; keep that file under `local/`, never in git); every blob hashes to its name
   and its meta agrees; no re-addressed old sha256 is named anywhere (but in a meta's `source_files`, which names the
   file a blob was imported from in an older archive and stays as it was); as many references to blobs and rule set files as in the source; no renamed name, replaced word, hashed value
   or field to drop or set left; drawings and measures byte for byte as in the
   source; every shape id recomputed from its geometry with stc's own `sh1` equal to its stored id and file name.

It writes `<out>/tree/` (the cleaned files) and `<out>/report.json` (the gate's report). It refuses an `--out` that
exists, lies inside the archive or STC_HOME, or lies inside a git work tree that does not ignore it. It runs no
git command that writes: no init, no commit, no push. Exit code 0 when the gate passes, 1 when it fails.
"""
from __future__ import annotations

import argparse
import hmac
import secrets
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
RULESETS = "archive/rulesets/"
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

- Local folder paths in the run records were replaced by `<workspace>` (the rest of the path kept), `<documents>` (only the last name kept, with a numbered folder `dir1`, `dir2`, ... in front where two such names would otherwise be the same) or `<home>`.
{renamed_note}- `.gitattributes` keeps git from converting line endings: the blob names are the sha256 of the exact bytes.
- {readdressed} blobs and rule set files changed by that cleaning and carry new sha256 names or hashes; every reference to them was rewritten. Drawings and measures are unchanged, so drawing hashes (the interior ids) are the same as in the working archive. Shapes changed only outside their geometry, so their ids (`sh1`, a hash of the geometry) are the same too.
- Run session ids and `project.path_sha256` (a hash of a project folder's path, which groups the occurrences of one project) were replaced by a keyed hash (HMAC-SHA256) whose key was made for this copy and not kept: equal values stay equal, the original values cannot be recomputed. Session ids keep 12 hex, path hashes 64. People are named by role only.
- A blob's meta may name, in `source_files`, the file it was imported from in an older archive; that name is kept as it was, also where the blob itself was re-addressed.
- `occ_id` was hashed from the original record when the occurrence was written. It is kept as an identifier and cannot be recomputed from this copy.
{renamed_field_note}- `who.model` names the model as the record or its brief gave it. Where an occurrence's `quality` marks `who.model` as `reconstructed` ({reconstructed} occurrences) it was not read from the run itself; in one experiment (E12c) the brief told the design agents which model name to write in their outputs ("proxy name"), and that is the name recorded for their interiors.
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


def doc_names(texts) -> dict[tuple[str, str], str]:
    """For the last names that end documents paths with different dropped folders: (last name, dropped folders) and the
    numbered stand-in `dir1`, `dir2`, ... of those folders (one number per folder string, in sorted order; a counter,
    so nothing of the folders can be guessed back)."""
    seen: dict[str, set] = {}
    for t in texts:
        for m in ROOTED.finditer(t):
            if m.group("root") != "SpatialTimber":
                _, dropped, last = doc_parts(m.group("tail"))
                seen.setdefault(last, set()).add(dropped)
    num = {d: f"dir{i + 1}" for i, d in enumerate(sorted({d for v in seen.values() if len(v) > 1 for d in v}))}
    return {(k, d): num[d] for k, v in seen.items() if len(v) > 1 for d in v}


def clean_paths(s: str, clash: dict = {}) -> tuple[str, int]:  # noqa: B006 (read only)
    """A user folder path up to its SpatialTimber root becomes <workspace> (the rest kept); a documents path becomes
    <documents> and its last name only, with a numbered folder in front where two such names clash (`doc_names`)."""
    n = 0

    def rooted(m):
        nonlocal n
        n += 1
        if m.group("root") == "SpatialTimber":
            return "<workspace>" + m.group("tail")
        sep, dropped, last = doc_parts(m.group("tail"))
        if not last:
            return "<documents>"
        if (last, dropped) in clash:
            return f"<documents>{sep}{clash[(last, dropped)]}{sep}{last}"
        return f"<documents>{sep}{last}"

    def home_only(m):
        nonlocal n
        n += 1
        return "<home>"

    s = ROOTED.sub(rooted, s)
    s = HOME_ONLY.sub(home_only, s)
    return s, n


def keyed(key: bytes, v: str) -> str:
    """`v` by HMAC-SHA256 under `key`: 64 hex for a 64-hex value (a hash keeps its form), else the first 12."""
    h = hmac.new(key, v.encode("utf-8"), hashlib.sha256).hexdigest()
    return h if HEX64.fullmatch(v) else h[:12]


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


def canon(o) -> str:
    return json.dumps(o, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def canonical_form(t: str) -> str | None:
    """"json" or "jsonl" when `t` is stc's canonical JSON (one record, or one record per line), else None."""
    try:
        if t.endswith("\n") and "\n" not in t[:-1] and canon(json.loads(t)) == t[:-1]:
            return "json"
        if "\n" not in t and t and canon(json.loads(t)) == t:
            return "json"
        lines = t.split("\n")
        if len(lines) > 2 and lines[-1] == "" and all(ln and canon(json.loads(ln)) == ln for ln in lines[:-1]):
            return "jsonl"
    except (ValueError, TypeError):
        return None
    return None


def recanon(t: str, form: str) -> str:
    if form == "jsonl":
        return "".join(canon(json.loads(ln)) + "\n" for ln in t.split("\n") if ln)
    return canon(json.loads(t)) + ("\n" if t.endswith("\n") else "")


def word_re(w: str) -> re.Pattern:
    """`w` as a word: not inside a longer word, also right after an escaped newline or tab inside JSON (`\\n`)."""
    return re.compile(rf"(?:(?<=\\[nrt])|(?<![A-Za-z0-9_])){re.escape(w)}(?![A-Za-z0-9_])")


def sentence_start(before: str) -> bool:
    b = before.rstrip(" ")
    return b == "" or b.endswith((".", "!", "?", "\n", "\\n", "#", "- ", "-", "*", "|"))


def replace_words(c: str, words: list) -> tuple[str, dict]:
    hits = {}
    for i, (old, new) in enumerate(words):
        def rep(m, new=new, i=i):
            hits[i] = hits.get(i, 0) + 1
            return new[:1].upper() + new[1:] if sentence_start(m.string[max(0, m.start() - 4):m.start()]) else new
        c = word_re(old).sub(rep, c)
    return c, hits


def styled_dump(obj, like: str) -> str | None:
    """`obj` written as `like` was (canonical, or indented by n spaces with keys in their order); None if the style of
    `like` is not reproduced by writing its own content again."""
    orig = json.loads(like)
    nl = "\n" if like.endswith("\n") else ""
    for f in (lambda o: canon(o),
              lambda o: json.dumps(o, indent=len(like.split("\n")[1]) - len(like.split("\n")[1].lstrip(" ")) if "\n" in like.rstrip("\n") else None, ensure_ascii=False)):
        try:
            if f(orig) + nl == like:
                return f(obj) + nl
        except (IndexError, ValueError):
            continue
    return None


def edit_in_place(t: str, op: str, last: str, old, new) -> str | None:
    """`"last": old` changed in the text itself (set: its value; drop: the pair, its comma and, if it had one, its line),
    where it occurs exactly once; None otherwise."""
    for ea in (False, True):
        pat = re.compile(rf'"{re.escape(last)}"\s*:\s*{re.escape(json.dumps(old, ensure_ascii=ea))}')
        ms = list(pat.finditer(t))
        if len(ms) != 1:
            continue
        m = ms[0]
        if op == "set":
            return t[:m.start()] + f'"{last}": ' + json.dumps(new, ensure_ascii=ea) + t[m.end():]
        a, b = m.start(), m.end()
        after = re.match(r"\s*,", t[b:])
        if after:
            b += after.end()
        else:
            before = re.search(r",\s*$", t[:a])
            if before:
                a = before.start()
        ls, le = t.rfind("\n", 0, a) + 1, t.find("\n", b)
        if t[ls:a].strip() == "" and le != -1 and t[b:le].strip() == "":
            a, b = ls, le + 1          # the pair had its own line: take the line
        return t[:a] + t[b:]
    return None


def apply_fields(t: str, ops: list) -> tuple[str, list]:
    """Apply `drop a.b` / `set a.b=value` to a JSON document that has the path; returns (text, applied ops)."""
    try:
        doc = json.loads(t)
    except ValueError:
        return t, []
    if not isinstance(doc, dict):
        return t, []
    done, text = [], t
    for op, path, val in ops:
        *head, last = path.split(".")
        d = doc
        for k in head:
            d = d.get(k) if isinstance(d, dict) else None
        if isinstance(d, dict) and last in d:
            old = d[last]
            if op == "drop":
                del d[last]
            else:
                d[last] = val
            done.append((op, path))
            if text is not None:
                text = edit_in_place(text, op, last, old, val)
                if text is not None and json.loads(text) != doc:
                    text = None
    if not done:
        return t, []
    out = text if text is not None else styled_dump(doc, t)
    if out is None:
        return t, [("unwritable", path) for _, path in done]
    return out, done


def is_ruleset(rel: str) -> bool:
    return rel.startswith(RULESETS) and rel.endswith(".json")


def export(home: Path, out: Path, deny: list[str], rename: list[tuple[str, str]] = (), words: list[tuple[str, str]] = (),
           fields: list = (), hash_keys: list[str] = (), hash_secret: bytes | None = None) -> dict:
    src = {rel: (home / rel).read_bytes() for rel in tracked(home)}
    texts = {rel: as_text(b) for rel, b in src.items()}
    # 1. the paths, the literal names, the words, the hashed values, the fields
    cleaned, replaced, renamed, worded, field_log = {}, {}, {}, {}, []
    clash = doc_names(t for t in texts.values() if t is not None)
    hashed = {}
    key_bytes = hash_secret if hash_secret is not None else secrets.token_bytes(32)   # this copy's key, kept nowhere
    for key in hash_keys:
        kre = re.compile(rf'"{re.escape(key)}"\s*:\s*"([^"\\]+)"')
        for t in texts.values():
            if t is not None:
                for v in kre.findall(t):
                    hashed[v] = keyed(key_bytes, v)
    for rel, b in src.items():
        t = texts[rel]
        if t is None:
            cleaned[rel] = b
            continue
        c, n = clean_paths(t, clash)
        if n:
            replaced[rel] = n
        for old, new in rename:
            k = c.count(old)
            if k:
                c = c.replace(old, new)
                renamed[old] = renamed.get(old, 0) + k
        c, wh = replace_words(c, words)
        for i, k in wh.items():
            worded[i] = worded.get(i, 0) + k
        for v, h in hashed.items():
            if v in c:
                c = c.replace(v, h)
        if fields:
            c, done = apply_fields(c, fields)
            field_log += [{"file": rel, "op": op, "path": path} for op, path in done]
        if c != t:
            form = canonical_form(t)
            if form:
                c = recanon(c, form)    # a renamed key may sort elsewhere: stay canonical
        cleaned[rel] = c.encode("utf-8") if c != t else b
    # 2. re-address what is named by the sha256 of its bytes (blobs, rule set files) until nothing changes
    old_names = {rel[len(BLOBS):] for rel in src if is_blob(rel)}
    rs_old = {rel: sha(src[rel]) for rel in src if is_ruleset(rel)}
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
            elif is_ruleset(rel) and sha(b) != rs_old[rel]:
                nxt[rs_old[rel]] = sha(b)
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
            tree[HEX64.sub(lambda m: new_of.get(m.group(0), m.group(0)), rel)] = b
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
        note = "- Some internal source names were replaced by neutral ones (for example `design_repo`).\n" if renamed else ""
        fnote = ("- A renamed field keeps its old name in the source file a record points at (a verdict's `sources[].field` "
                 "names the field as that file has it).\n") if any(o.startswith("rejected_by") for o in renamed) else ""
        rec = sum(1 for rel, b in tree.items() if rel.startswith("archive/tables/occurrences/") for ln in b.splitlines()
                  if ln.strip() and (json.loads(ln).get("quality") or {}).get("who.model") == "reconstructed")
        tree["README.md"] = README.format(readdressed=len(new_of), renamed_note=note, renamed_field_note=fnote,
                                          reconstructed=rec, **counts).encode("utf-8")
    # 5. the gate
    addressed_old = old_names | set(rs_old.values())
    report = gate(src, tree, new_of, addressed_old, deny, rename, words, list(hashed), field_log, fields)
    report.update(source=str(home), counts_source={"files": len(src), "blobs": len(old_names),
                  "drawings": sum(1 for r in src if r.startswith("archive/drawings/")),
                  "shapes": sum(1 for r in src if r.startswith("archive/shapes/")),
                  "occurrences": sum(1 for rel, b in src.items() if rel.startswith("archive/tables/occurrences/") for ln in b.splitlines() if ln.strip())},
                  counts_export=counts, files_with_paths=len(replaced), paths_replaced=sum(replaced.values()),
                  readdressed=len(new_of), rulesets_readdressed=sum(1 for v in rs_old.values() if v in new_of),
                  words=[{"word": i + 1, "replaced": worded.get(i, 0)} for i in range(len(words))],
                  hashed_values=len(hashed), fields_applied=field_log, renamed=[{"pair": i + 1, "replaced": renamed.get(o, 0)} for i, (o, _) in enumerate(rename)], rounds=rounds, bytes=sum(len(b) for b in tree.values()),
                  made=dt.datetime.now().isoformat(timespec="seconds"))
    out.mkdir(parents=True)
    for rel, b in tree.items():
        p = out / "tree" / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b)
    (out / "report.json").write_text(json.dumps(report, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return report


def shape_ids(tree: dict) -> dict:
    """Every shape's id recomputed from its stored geometry with stc's own `sh1`, against its stored id and file name."""
    try:
        from stc.archive.importer.shapes import sh1
    except Exception as e:  # noqa: BLE001  (without stc the ids cannot be checked: the gate fails)
        return {"checked": 0, "differ": [], "error": f"{type(e).__name__}: {e}"}
    differ, n = [], 0
    for rel, b in tree.items():
        if rel.startswith("archive/shapes/") and rel.endswith(".json"):
            d = json.loads(b)
            c = {"key": d["outline_key"], "type": d["type"], "W": d["W"], "H": d["H"], "cells": d["cells"], "sides": d["sides"], "app_door": d["app_door"]}
            dw = d.get("door_wall")
            got = sh1(c, [tuple(x) for x in dw["sides"]] if dw else None)
            n += 1
            if got != d.get("shape_id") or not rel.endswith(f"/{got}.json"):
                differ.append(rel)
    return {"checked": n, "differ": differ}


def gate(src: dict, tree: dict, new_of: dict, old_names: set, deny: list[str], rename=(), words=(), hashed=(), field_log=(),
         fields=()) -> dict:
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
            if len(segs) > 2 or (len(segs) == 2 and not re.fullmatch(r"dir[0-9]+", segs[0])):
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
    for i, (old, _) in enumerate(rename):
        for rel, b in tree.items():
            if old.encode("utf-8") in b or old in rel:
                hit("renamed name left", rel, f"name {i + 1} of the rename list")
    wres = [word_re(old) for old, _ in words]
    for rel, b in tree.items():
        t = as_text(b)
        t = t if t is not None else b.decode("latin-1")
        for i, w in enumerate(wres):
            if w.search(t):
                hit("replaced word left", rel, f"word {i + 1} of the word list")
        for v in hashed:
            if v in t:
                hit("hashed value left", rel, v[:8] + "...")
    for f in field_log:
        if f["op"] == "unwritable":
            hit("field not applied", f["file"], f["path"] + ": the file's format is not reproduced")
    for rel, b in tree.items():
        if rel.endswith(".json") and not is_blob(rel):
            try:
                doc = json.loads(b)
            except ValueError:
                continue
            for op, path, val in fields:
                *head, last = path.split(".")
                d = doc
                for k in head:
                    d = d.get(k) if isinstance(d, dict) else None
                if isinstance(d, dict) and last in d and (op == "drop" or d[last] != val):
                    hit("field left", rel, path)
    # interior ids are drawing hashes, measures are keyed by placement: neither may change
    for rel in src:
        if rel.startswith(("archive/drawings/", "archive/measures/")) and tree.get(rel) != src[rel]:
            hit("drawing or measure changed", rel, "")
    sid = shape_ids(tree)
    if sid.get("error") or sid["differ"]:
        for rel in sid["differ"][:40] or ["*"]:
            hit("shape id", rel, sid.get("error") or "recomputed id differs")
    names_new = {r[len(BLOBS):] for r in tree if is_blob(r)} | {sha(b) for r, b in tree.items() if is_ruleset(r)}
    before = blob_refs(src, old_names)
    after = blob_refs(tree, names_new)
    if before != after:
        hit("addressed references", "*", f"{before} before, {after} after")
    by = {}
    for f in found:
        by[f["check"]] = by.get(f["check"], 0) + 1
    return {"passed": not found, "findings": len(found), "by_check": by, "first": found[:40],
            "addressed_references": {"source": before, "export": after}, "deny_words": len(low),
            "shape_ids": {"checked": sid["checked"], "differ": len(sid["differ"]), "error": sid.get("error")}}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--home", help="the archive repository (default STC_HOME, else <hub>/archive)")
    ap.add_argument("--out", help="a new folder (default <hub>/local/export/archive-<time>)")
    ap.add_argument("--deny", help="a file of literal words that must not appear (one per line), kept under local/")
    ap.add_argument("--rename", action="append", default=[], help="a file of OLD=NEW lines (literal names, replaced in every "
                    "text file in this order, then re-addressed like the paths), kept under local/; repeatable")
    ap.add_argument("--words", action="append", default=[], help="a file of OLD=NEW lines replaced as whole words (also after an "
                    "escaped newline; capitalised at a sentence start), kept under local/; repeatable")
    ap.add_argument("--fields", action="append", default=[], help="a file of `drop a.b` and `set a.b=value` lines for the JSON "
                    "documents that have the path; repeatable")
    ap.add_argument("--hash-key", action="append", default=[], help="a JSON key whose string values are replaced everywhere by the "
                    "keyed hash (HMAC-SHA256, a key made for this run and kept nowhere; 64 hex for a 64-hex value, else 12; equal values "
                    "stay equal); repeatable")
    a = ap.parse_args(argv)
    home = Path(a.home or os.environ.get("STC_HOME") or HUB / "archive").resolve()
    if not (home / "archive").is_dir():
        fail(f"{home} holds no archive/ folder")
    out = Path(a.out) if a.out else HUB / "local" / "export" / f"archive-{dt.datetime.now():%Y%m%d-%H%M%S}"
    check_out(out, home)
    deny = Path(a.deny).read_text(encoding="utf-8").splitlines() if a.deny else []
    def pairs(files):
        got = []
        for f in files:
            for ln in Path(f).read_text(encoding="utf-8").splitlines():
                if ln.strip() and not ln.lstrip().startswith("#"):
                    old, sep, new = ln.partition("=")
                    if not sep or not old:
                        fail(f"{f}: a line is OLD=NEW")
                    got.append((old, new))
        return got
    fields = []
    for f in a.fields:
        for ln in Path(f).read_text(encoding="utf-8").splitlines():
            ln = ln.strip()
            if not ln or ln.startswith("#"):
                continue
            op, _, rest = ln.partition(" ")
            if op == "drop" and rest:
                fields.append(("drop", rest.strip(), None))
            elif op == "set" and "=" in rest:
                path, _, val = rest.partition("=")
                fields.append(("set", path.strip(), val))
            else:
                fail(f"{f}: a line is `drop a.b` or `set a.b=value`")
    r = export(home, out, deny, pairs(a.rename), pairs(a.words), fields, a.hash_key)
    print(json.dumps({k: r[k] for k in ("passed", "findings", "by_check", "counts_source", "counts_export", "files_with_paths",
                                         "paths_replaced", "readdressed", "rulesets_readdressed", "renamed", "words", "hashed_values", "rounds", "bytes",
                                         "addressed_references", "shape_ids")}, indent=1))
    print(f"tree: {out / 'tree'}\nreport: {out / 'report.json'}")
    return 0 if r["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
