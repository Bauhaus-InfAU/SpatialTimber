"""`stc archive remove`: take listed interiors out of the archive's working tree, with a record (IN68, IN71; AR37 in
`archive/FORMAT.md`, section "Removals").

The archive only grew until IN68: content-addressed files written once, append-only tables. IN68 ends that for the
interiors that fail the criteria in force and cannot be repaired quickly, IN71 for the two frozen releases too. A removal
takes out, under the archive lock, every file and table line that belongs to the listed interiors and to nothing that
stays, and states what it took in `archive/tables/removed.jsonl`. git keeps the history (a tag on the commit before).

What belongs to one interior (H251 task 4), found from the files, not from the list:

- its drawings: the drawn drawing (the list's `original`) and every drawing whose `completed_from` or
  `doors_snapped_from` chain leads to it (the moved version, AR24, and the door completions of both);
- the table lines naming those drawings: occurrences (by `hash`), placements (by `hash` or `drawn_hash`; a placement with
  one side removed and the other kept stops the removal), the measure lines of those placements (`measures/<geom|furn|
  qual>@*/`, by `pl_id`), event links (`event_placements`, by `pl_id`), the acceptance or library-use events all of whose
  links go and the other events (not `run_end`) without links about a removed drawing (`event.hash`), verdicts on those drawings or placements and the verdicts that refer to a removed verdict, lineage lines whose
  child is a removed drawing (a line whose parent is removed and whose child stays, such as `cured_from` of a kept cured
  interior or `revised_in_run`, stays: the record states the parent), picks of removed placements;
- shared files only where no kept line names them: shapes (and their `measures/shape@*` lines) and blobs named by a
  removed line and by no kept table line, kept drawing, kept release or rule-set file or kept blob meta;
- with `releases` in the list (IN71): the release files `releases/<brief>_<version>.json`, the rule-set files the list names
  (`rulesets` in the list, e.g. `release-B30-3S-v1.0`) with their `tables/rulesets.jsonl` lines, and every pick (picks are
  the releases' gate exceptions). Shape links (`tables/shape_links.jsonl`) are brief data and stay, and so do the shapes they name.

The rebuildable cache `<home>/cache/` (AR25) is cleaned by the same rules (placements, lineage, measure lines and drawings
of removed drawings, those of this run and every drawing the record names, so running the list again in another home of
the same archive, such as the main clone after a merge, cleans its cache); it is not committed, so the record does not
list it.

The record (`tables/removed.jsonl`, append-only, canonical lines; key (`kind`, `removal_id`, `hash`)): one line
`kind: removal` per removal (`removal_id` = the first 16 hex of the list's sha256, `list_sha256`, `date`, the criteria the
list was judged with and the judgement at removal, counts), one line `kind: interior` per interior (`hash` the drawn
original, `id` the interior id, `reason` the list's class, `reason_text`, `judged` (the list's criteria stamp, furniture
set, zone key, verdict) and `judged_at_removal`, `list_sha256`, `date`, and the keys it took: `drawings`, `occ_ids`,
`pl_ids`, `event_links`, `events`, `verdicts`, `lineage`, `picks`), and one line `kind: shared` per removal (`shapes`,
`blobs`, `files` (release and rule-set files), `ruleset_lines`, `picks`). `Exclusion` reads it: `stc archive health`
treats a line naming a removed drawing as stated, `stc archive import` (through `Store.exclude`) never writes a removed
file or line again.

Refusals: an interior that complies on its own shape under the criteria in force (judged from the stored facts,
`compliance.archive_compliance`), or whose verdict cannot be read now (not checked: run `stc archive facts build`), unless
its list row says why (`why`); a list row whose original is no drawn drawing of the archive and was not removed before;
a home that is not the top folder of a git repository or has uncommitted changes under `archive/`. A second run of the
same list removes nothing and writes nothing.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
import subprocess
import time
from collections import Counter, defaultdict
from pathlib import Path

from .store import ArchiveLock, canonical_bytes, canonical_line, replace_with_retry

RECORD = "tables/removed.jsonl"
RECORD_FORMAT = "stc-archive-removal@1"
LIST_FORMAT = "stc-removal-list@1"
EVENT_KINDS = ("acceptance", "library_use")           # events that belong to the placement they link
_HEX = re.compile(rb"[0-9a-f]{64}")
_SKIP_TABLES = ("tables/removed.jsonl", "tables/measure_runs.jsonl", "tables/imports.jsonl", "tables/shape_links.jsonl")


class RemoveError(RuntimeError):
    pass


def archive_root(home) -> Path:
    """`<STC_HOME>/archive`, always. A home may itself be named `archive` (the hub's archive repository, H13); an older
    rule took such a home for the archive folder and read and wrote the wrong folder (found in the R6 dry run)."""
    return Path(home) / "archive"


def record_key(r: dict) -> tuple:
    return (r["kind"], r["removal_id"], r.get("hash") or "")


# ------------------------------------------------------------------------------------- table kinds and keys ---

def table_kind(rel: str) -> str | None:
    """The kind of an archive (or cache) table file by its path relative to the archive folder, or None for a file that
    is no removable table (a version.json, a rule-set file, the record itself)."""
    rel = rel.replace("\\", "/")
    if not rel.endswith(".jsonl") or rel in _SKIP_TABLES:
        return None
    if rel.startswith("tables/occurrences/"):
        return "occurrences"
    named = {"tables/placements.jsonl": "placements", "tables/event_placements.jsonl": "event_links", "tables/events.jsonl": "events",
             "tables/verdicts.jsonl": "verdicts", "tables/lineage.jsonl": "lineage", "tables/picks.jsonl": "picks",
             "tables/rulesets.jsonl": "ruleset_lines"}
    if rel in named:
        return named[rel]
    if rel.startswith("measures/shape@"):
        return "shape_measures"
    if rel.startswith("measures/") and rel.count("/") == 2:
        return "pl_measures"
    return None


def lineage_key(l: dict) -> str:
    return json.dumps([l["level"], canonical_bytes(l["child"]).decode(), canonical_bytes(l["parent"]).decode(), l["relation"]],
                      ensure_ascii=False, separators=(",", ":"))


def event_key(e: dict) -> str:
    return f"{e['archive']}/provenance/events.jsonl#{e['line']}"


def event_link_key(x: dict) -> str:
    s = x.get("source") or {}
    return f"{s.get('path')}#{s.get('line')}"


def ruleset_line_key(x: dict) -> str:
    return f"{x.get('kind')}|{x.get('id')}|{x.get('sha256')}"


def line_key(kind: str, r: dict):
    if kind == "occurrences":
        return r.get("occ_id")
    if kind in ("placements", "pl_measures"):
        return r.get("pl_id")
    if kind == "shape_measures":
        return r.get("shape_id")
    if kind == "event_links":
        return event_link_key(r)
    if kind == "events":
        return event_key(r)
    if kind == "verdicts":
        return r.get("verdict_id")
    if kind == "lineage":
        return lineage_key(r)
    if kind == "picks":
        return r.get("pick_id")
    if kind == "ruleset_lines":
        return ruleset_line_key(r)
    return None


# ------------------------------------------------------------------------------------------- the record read ---

def read_record(root: Path) -> list[dict]:
    p = Path(root) / RECORD
    if not p.is_file():
        return []
    with open(p, "rb") as fh:
        return [json.loads(ln) for ln in fh if ln.strip()]


class Exclusion:
    """What the record says was removed: the readers' view of `tables/removed.jsonl` (health: stated, not dangling; the
    import: never written again)."""

    def __init__(self, lines: list[dict]):
        self.lines = lines
        self.drawings: set[str] = set()
        self.originals: dict[str, dict] = {}
        self.keys: dict[str, set] = defaultdict(set)
        self.shapes: set[str] = set()
        self.blobs: set[str] = set()
        self.files: set[str] = set()
        for r in lines:
            if r.get("kind") == "interior":
                self.originals[r["hash"]] = r
                self.drawings |= set(r.get("drawings") or [])
                self.keys["occurrences"] |= set(r.get("occ_ids") or [])
                self.keys["placements"] |= set(r.get("pl_ids") or [])
                for k in ("event_links", "events", "verdicts", "lineage", "picks"):
                    self.keys[k] |= set(r.get(k) or [])
            elif r.get("kind") == "shared":
                self.shapes |= set(r.get("shapes") or [])
                self.blobs |= set(r.get("blobs") or [])
                self.files |= set(r.get("files") or [])
                self.keys["picks"] |= set(r.get("picks") or [])
                self.keys["ruleset_lines"] |= set(r.get("ruleset_lines") or [])
                self.keys["events"] |= set(r.get("events") or [])
        self.keys["pl_measures"] = self.keys["placements"]
        self.keys["shape_measures"] = self.shapes

    @classmethod
    def load(cls, home) -> "Exclusion":
        return cls(read_record(archive_root(home)))

    def __bool__(self) -> bool:
        return bool(self.lines)

    def names_drawing(self, h) -> bool:
        return bool(h) and h in self.drawings

    def skips_line(self, rel: str, r: dict) -> bool:
        kind = table_kind(rel)
        if kind is None:
            return False
        k = line_key(kind, r)
        return k is not None and k in self.keys.get(kind, ())

    def skips_file(self, rel: str) -> bool:
        rel = rel.replace("\\", "/")
        parts = rel.split("/")
        if parts[0] == "drawings" and len(parts) == 3:
            return parts[2][:-5] in self.drawings
        if parts[0] == "shapes" and len(parts) == 3:
            return parts[2][:-5] in self.shapes
        if parts[0] == "blobs" and len(parts) == 2:
            return parts[1].split(".")[0] in self.blobs
        return rel in self.files


# ------------------------------------------------------------------------------------------- the words of readers ---

def removed_releases(home) -> dict[str, dict]:
    """{`<brief>_<version>`: {date, removal_id}} of the releases the record says were removed."""
    out = {}
    for r in read_record(archive_root(home)):
        if r.get("kind") == "removal":
            for x in r.get("releases") or []:
                out.setdefault(x, {"date": r.get("date"), "removal_id": r.get("removal_id")})
    return out


def release_removed_words(home, brief: str, version: str | None = None) -> str | None:
    """The sentence for a reader asked for a brief whose frozen release the record says was removed, or None."""
    for k, v in sorted(removed_releases(home).items()):
        b, _, ver = k.partition("_")
        if b == brief and (version is None or ver == version):
            return (f"{brief} {ver}: the brief was removed with the frozen releases on {v['date']} (archive/tables/removed.jsonl, "
                    f"removal {v['removal_id']}; IN71); its buildings, counts and library are in the git history under the tag on "
                    "the commit before the removal")
    return None


def removed_rulesets(home) -> dict[str, dict]:
    """{rule-set id: {date, removal_id}} of the rule sets the record says were removed (the releases' rule sets)."""
    out = {}
    for r in read_record(archive_root(home)):
        if r.get("kind") == "removal":
            for x in r.get("rulesets") or []:
                out.setdefault(x, {"date": r.get("date"), "removal_id": r.get("removal_id")})
    return out


def ruleset_removed_words(home, rid) -> str | None:
    """The sentence for a reader asked for a rule set the record says was removed (H275), or None. Only an id is
    checked: a rule set given as a document is the caller's own."""
    if not isinstance(rid, str):
        return None
    v = removed_rulesets(home).get(rid)
    if v is None:
        return None
    return (f"the rule set {rid} was removed with the frozen releases on {v['date']} (archive/tables/removed.jsonl, removal "
            f"{v['removal_id']}; IN71); it is in the git history under the tag on the commit before the removal; name another "
            "(for example base-2026-10-13)")


def no_ruleset_words(home, what: str = "these placements", option: str = "--ruleset") -> str:
    """The sentence for a reader whose default rule set (the release rule set of the brief a shape is linked to) is not
    there: no rule set is in force."""
    rel = removed_releases(home)
    why = ("the default was the release rule set of the brief a shape is linked to, and no release is in the archive")
    if rel:
        d = sorted({v["date"] for v in rel.values()})
        why += (f": the frozen releases ({', '.join(k.replace('_', ' ') for k in sorted(rel))}) were removed on {', '.join(d)} "
                "(archive/tables/removed.jsonl)")
    return f"no rule set is in force for {what}: {why}; name one with {option} (for example base-2026-10-13)"


# --------------------------------------------------------------------------------------------- reading the list ---

def load_list(path) -> tuple[dict, str]:
    b = Path(path).read_bytes()
    doc = json.loads(b.decode("utf-8"))
    if doc.get("format") != LIST_FORMAT:
        raise RemoveError(f"{path}: not a removal list (format {doc.get('format')!r}, expected {LIST_FORMAT})")
    for k in ("criteria", "interiors"):
        if k not in doc:
            raise RemoveError(f"{path}: the list has no {k!r}")
    for k in ("stamp", "furniture_set", "zones_key"):
        if not (doc["criteria"] or {}).get(k):
            raise RemoveError(f"{path}: the list's criteria name no {k!r} (the stamp the interiors were judged with)")
    seen = set()
    for r in doc["interiors"]:
        for k in ("id", "original", "class"):
            if not r.get(k):
                raise RemoveError(f"{path}: a row without {k!r}: {json.dumps(r)[:200]}")
        if r["original"] in seen:
            raise RemoveError(f"{path}: the original {r['original']} is listed twice")
        seen.add(r["original"])
    return doc, hashlib.sha256(b).hexdigest()


# ------------------------------------------------------------------------------------------------- the checks ---

def _git(home: Path, *args: str):
    return subprocess.run(["git", "--no-optional-locks", "-C", str(home), "-c", "core.autocrlf=false", *args],
                          capture_output=True, encoding="utf-8", errors="replace")


def git_state(home) -> dict:
    """{repo: bool, head, dirty: [paths]} of `archive/` in `home` (untracked files count; ignored ones do not)."""
    home = Path(home)
    top = _git(home, "rev-parse", "--show-toplevel")
    if top.returncode != 0 or Path(top.stdout.strip()).resolve() != home.resolve():
        return {"repo": False, "head": None, "dirty": []}
    head = _git(home, "rev-parse", "HEAD").stdout.strip() or None
    st = _git(home, "status", "--porcelain", "-z", "--untracked-files=all", "--", "archive")
    dirty = [x[3:] for x in st.stdout.split("\0") if x and x[3:] not in ("archive/.lock",)]
    return {"repo": True, "head": head, "dirty": dirty}


def judge_listed(home, ids) -> tuple[dict, dict]:
    """({interior id: compliance row}, {ruleset, furniture_set, stamp, zones_key, archive_state, list}) of the listed
    interiors under the master's files and the furniture set in force, from the stored facts."""
    from ..floorplan import compliance as CO
    r = CO.archive_compliance(home=home, hashes=list(ids))
    return {x["id"]: x for x in r["interiors"]}, {k: r.get(k) for k in ("ruleset", "furniture_set", "stamp", "zones_key", "archive_state", "list")}


def _refusal(row: dict, got: dict | None) -> str | None:
    if row.get("why"):
        return None
    if got is None:
        return "not an interior of the archive today (no row of the interior list has this id)"
    if got.get("left_out"):
        return None
    out = got.get("outcome")
    if out == "fails":
        return None
    if out == "complies":
        return "complies on its own shape under the criteria in force (the list gives no reason why it goes)"
    return f"its verdict cannot be read now ({out}: {got.get('reason')}); run `stc archive facts build` first"


# ------------------------------------------------------------------------------------------------- the plan ---

def _read_lines(p: Path) -> list[bytes]:
    with open(p, "rb") as fh:
        return [ln for ln in fh.read().split(b"\n") if ln.strip()]


def _drawing_parents(root: Path) -> dict[str, str | None]:
    out = {}
    d = root / "drawings"
    for f in sorted(d.glob("*/*.json")) if d.is_dir() else []:
        doc = json.loads(f.read_bytes().decode("utf-8"))
        out[f.stem] = doc.get("completed_from") or doc.get("doors_snapped_from")
    return out


def _owner_fn(parents: dict):
    memo = {}

    def owner(h):
        if h in memo:
            return memo[h]
        seen, x = [], h
        while parents.get(x) and x not in seen:
            seen.append(x)
            x = parents[x]
        for s in seen + [h]:
            memo[s] = x
        return x
    return owner


def _table_files(root: Path) -> list[Path]:
    out = []
    for sub in ("tables", "measures"):
        d = root / sub
        if d.is_dir():
            out += [p for p in sorted(d.rglob("*.jsonl")) if table_kind(p.relative_to(root).as_posix())]
    return out


class _Cut:
    """One table file: its lines, the indices that go."""

    def __init__(self, rel: str, kind: str, raw: list[bytes]):
        self.rel, self.kind, self.raw = rel, kind, raw
        self.rows = [json.loads(x) for x in raw]
        self.drop: set[int] = set()


def plan(home, lst: dict, list_sha: str, *, judge=None, date: str | None = None, check_git: bool = True, cache: bool = True) -> dict:
    """What a removal of the listed interiors takes (nothing written). `judge(home, ids)` returns the compliance rows and
    the criteria in force (default `judge_listed`)."""
    t0 = time.time()
    home = Path(home)
    root = archive_root(home)
    prev = Exclusion.load(home)
    removal_id = list_sha[:16]
    problems, refused = [], []
    gs = git_state(home) if check_git else {"repo": None, "head": None, "dirty": []}
    if check_git and not gs["repo"]:
        problems.append(f"{home} is not the top folder of a git repository: a removal is made only where git keeps the history")
    if check_git and gs["dirty"]:
        problems.append(f"{len(gs['dirty'])} uncommitted changes under archive/ (commit them first): {', '.join(gs['dirty'][:5])}")
    parents = _drawing_parents(root)
    owner = _owner_fn(parents)
    rows = lst["interiors"]
    todo, already = [], []
    for r in rows:
        o = r["original"]
        if o not in parents:
            if o in prev.originals:
                already.append(o)
                continue
            problems.append(f"the original {o} is no drawing of the archive and was not removed before")
            continue
        if parents[o]:
            problems.append(f"the original {o} is a derived drawing (from {parents[o]}), not a drawn one")
            continue
        if r["id"] != o and r["id"] in parents and owner(r["id"]) != o:
            problems.append(f"the interior id {r['id']} does not belong to the original {o}")
            continue
        todo.append(r)
    # the judgement of what is to go
    judged_now, criteria_now = {}, None
    if todo:
        jf = judge or judge_listed
        judged_now, criteria_now = jf(home, [r["id"] for r in todo])
        for r in todo:
            why = _refusal(r, judged_now.get(r["id"]))
            if why:
                refused.append({"id": r["id"], "original": r["original"], "class": r["class"], "why": why})
    O = {r["original"] for r in todo}
    D = {h for h in parents if owner(h) in O}
    by_int = defaultdict(lambda: defaultdict(set))
    for h in D:
        by_int[owner(h)]["drawings"].add(h)
    releases = list(lst.get("releases") or [])
    ruleset_ids = list(lst.get("rulesets") or [])
    rel_files = [f"releases/{x}.json" for x in releases]
    rs_files = [f"rulesets/{x}.json" for x in ruleset_ids]
    for f in rel_files + rs_files:
        if not (root / f).is_file() and f not in prev.files:
            problems.append(f"the list names {f}, which the archive lacks")
    files_go = [f for f in rel_files + rs_files if (root / f).is_file()]
    cuts = {}
    for p in _table_files(root):
        rel = p.relative_to(root).as_posix()
        cuts[rel] = _Cut(rel, table_kind(rel), _read_lines(p))
    by_kind = defaultdict(list)
    for c in cuts.values():
        by_kind[c.kind].append(c)
    # placements
    P, pl_owner = set(), {}
    for c in by_kind["placements"]:
        for i, r in enumerate(c.rows):
            a, b = r.get("hash") in D, r.get("drawn_hash") in D
            if a != b:
                problems.append(f"placement {r.get('pl_id')}: its drawn drawing and its measured drawing are not removed together")
            if a or b:
                c.drop.add(i)
                P.add(r["pl_id"])
                pl_owner[r["pl_id"]] = owner(r["drawn_hash"])
                by_int[pl_owner[r["pl_id"]]]["pl_ids"].add(r["pl_id"])
    for c in by_kind["occurrences"]:
        for i, r in enumerate(c.rows):
            if r.get("hash") in D:
                c.drop.add(i)
                by_int[owner(r["hash"])]["occ_ids"].add(r["occ_id"])
    for c in by_kind["pl_measures"]:
        for i, r in enumerate(c.rows):
            if r.get("pl_id") in P:
                c.drop.add(i)
    ev_links = defaultdict(list)          # event key -> [removed?]
    for c in by_kind["event_links"]:
        for i, r in enumerate(c.rows):
            gone = r.get("pl_id") in P
            ev_links[event_link_key(r)].append((gone, pl_owner.get(r.get("pl_id"))))
            if gone:
                c.drop.add(i)
                by_int[pl_owner[r["pl_id"]]]["event_links"].add(event_link_key(r))
    for c in by_kind["events"]:
        for i, r in enumerate(c.rows):
            links = ev_links.get(event_key(r))
            eh = (r.get("event") or {}).get("hash")
            if r.get("event_type") in EVENT_KINDS and links and all(g for g, _ in links):
                c.drop.add(i)
                by_int[links[0][1]]["events"].add(event_key(r))
            elif not links and r.get("event_type") != "run_end" and eh in D:
                c.drop.add(i)            # an event about one removed drawing (a lineage correction, an unlinked acceptance)
                by_int[owner(eh)]["events"].add(event_key(r))
    # verdicts: on a removed drawing or placement, then those that refer to a removed verdict
    vgone = {}
    for c in by_kind["verdicts"]:
        for i, r in enumerate(c.rows):
            t = r.get("target") or {}
            if t.get("level") in ("placement", "drawing") and t.get("hash") in D:
                c.drop.add(i)
                vgone[r["verdict_id"]] = owner(t["hash"])
        changed = True
        while changed:
            changed = False
            for i, r in enumerate(c.rows):
                if i not in c.drop and r.get("refers_to") in vgone:
                    c.drop.add(i)
                    vgone[r["verdict_id"]] = vgone[r["refers_to"]]
                    changed = True
    for v, o in vgone.items():
        by_int[o]["verdicts"].add(v)
    for c in by_kind["lineage"]:
        for i, r in enumerate(c.rows):
            ch = (r.get("child") or {}).get("hash")
            if ch in D:
                c.drop.add(i)
                by_int[owner(ch)]["lineage"].add(lineage_key(r))
    shared_picks = set()
    for c in by_kind["picks"]:
        for i, r in enumerate(c.rows):
            if r.get("pl_id") in P:
                c.drop.add(i)
                by_int[pl_owner[r["pl_id"]]]["picks"].add(r["pick_id"])
            elif releases:
                c.drop.add(i)
                shared_picks.add(r["pick_id"])
    rs_lines = set()
    for c in by_kind["ruleset_lines"]:
        for i, r in enumerate(c.rows):
            if r.get("file") in files_go:
                c.drop.add(i)
                rs_lines.add(ruleset_line_key(r))
    # shapes and blobs: named by a removed line and by nothing kept
    gone_tokens, kept_tokens = set(), set()
    for c in cuts.values():
        if c.kind in ("pl_measures", "shape_measures"):
            continue
        for i, raw in enumerate(c.raw):
            (gone_tokens if i in c.drop else kept_tokens).update(_HEX.findall(raw))
    # the tables no removal cuts (shape links, measuring runs, imports) name what they need: kept (H257: the shapes of the
    # briefs' records stay with their shape links)
    for p in sorted((root / "tables").rglob("*.jsonl")) if (root / "tables").is_dir() else []:
        if p.relative_to(root).as_posix() not in cuts and p.relative_to(root).as_posix() != RECORD:
            kept_tokens.update(_HEX.findall(p.read_bytes()))
    for h, par in parents.items():
        if h not in D:
            kept_tokens.update(_HEX.findall((root / "drawings" / h[:2] / f"{h}.json").read_bytes()))
    for d in ("releases", "rulesets"):
        for f in sorted((root / d).rglob("*.json")) if (root / d).is_dir() else []:
            if f.relative_to(root).as_posix() not in files_go:
                kept_tokens.update(_HEX.findall(f.read_bytes()))
    for f in files_go:
        gone_tokens.update(_HEX.findall((root / f).read_bytes()))
    shapes_have = {p.stem for p in (root / "shapes").glob("*/*.json")} if (root / "shapes").is_dir() else set()
    blobs_have = {p.name for p in (root / "blobs").iterdir() if not p.name.endswith(".meta.json")} if (root / "blobs").is_dir() else set()
    S = {t.decode() for t in gone_tokens} & shapes_have
    B = {t.decode() for t in gone_tokens} & blobs_have
    for b in sorted(blobs_have - B):
        m = root / "blobs" / f"{b}.meta.json"
        if m.is_file():
            kept_tokens.update(t for t in _HEX.findall(m.read_bytes()) if t.decode() != b)
    kept_s = {t.decode() for t in kept_tokens}
    S -= kept_s
    B -= kept_s
    for c in by_kind["shape_measures"]:
        for i, r in enumerate(c.rows):
            if r.get("shape_id") in S:
                c.drop.add(i)
    # the cache (AR25): same rules, not recorded
    # every drawing the record names too: a cache filled after an earlier removal (or a home that was not the one removed
    # in, such as the main clone after a merge) is cleaned by running the same list again
    gone_briefs = {x.partition("_")[0] for x in releases} | {x.partition("_")[0] for x in removed_releases(home)}
    gone_rs = set(ruleset_ids) | set(removed_rulesets(home))
    kept_shapes = set()          # the shapes something that stays names (H275): kept placements and occurrences, kept briefs' links
    for c in by_kind["placements"] + by_kind["occurrences"]:
        kept_shapes |= {r.get("shape_id") for i, r in enumerate(c.rows) if i not in c.drop}
    sl = root / "tables" / "shape_links.jsonl"
    for ln in (_read_lines(sl) if sl.is_file() else []):
        x = json.loads(ln)
        if x.get("brief") not in gone_briefs:
            kept_shapes.add(x.get("shape_id"))
    cache_plan = _cache_plan(home, D | prev.drawings, parents, gone_briefs, gone_rs, kept_shapes) if cache else None
    # counts
    counts = Counter()
    for c in cuts.values():
        counts[c.kind if c.kind != "pl_measures" else f"measures {c.rel.split('/')[1].split('@')[0]}"] += len(c.drop)
    n_moved = sum(1 for h in D if parents.get(h) and json.loads((root / "drawings" / h[:2] / f"{h}.json").read_bytes()).get("doors_snapped_from"))
    files = sorted({f"drawings/{h[:2]}/{h}.json" for h in D} | {f"shapes/{s[:2]}/{s}.json" for s in S}
                   | {f"blobs/{b}" for b in B} | {f"blobs/{b}.meta.json" for b in B if (root / 'blobs' / f'{b}.meta.json').is_file()} | set(files_go))
    nbytes = sum((root / f).stat().st_size for f in files)
    nbytes += sum(len(c.raw[i]) + 1 for c in cuts.values() for i in c.drop)
    date = date or dt.date.today().isoformat()
    crit = lst["criteria"]
    lines = []
    if todo or files_go or shared_picks:
        lines.append({"kind": "removal", "removal_id": removal_id, "format": RECORD_FORMAT, "list_sha256": list_sha, "date": date,
                      "what": lst.get("what"), "criteria": crit, "judged_at_removal": criteria_now, "git_head_before": gs.get("head"),
                      "tag_before": lst.get("tag_before"), "releases": releases, "rulesets": ruleset_ids,
                      "counts": {"interiors": len(todo), "drawings": len(D), "files": len(files), **dict(counts)}})
        for r in sorted(todo, key=lambda x: x["original"]):
            g = by_int[r["original"]]
            j = judged_now.get(r["id"]) or {}
            lines.append({"kind": "interior", "removal_id": removal_id, "hash": r["original"], "id": r["id"], "reason": r["class"],
                          "reason_text": r.get("reason"), "why": r.get("why"), "list_sha256": list_sha, "date": date,
                          "judged": {"stamp": crit["stamp"], "furniture_set": crit["furniture_set"], "zones_key": crit["zones_key"],
                                     "ruleset": crit.get("ruleset"), "verdict": r.get("verdict"), "own_lines": r.get("own_lines")},
                          "judged_at_removal": {"verdict": j.get("verdict"), "outcome": j.get("outcome"), "left_out": j.get("left_out"),
                                                "failed": [x.get("id") for x in j.get("failed") or []]},
                          **{k: sorted(g[k]) for k in ("drawings", "occ_ids", "pl_ids", "event_links", "events", "verdicts", "lineage", "picks")}})
        lines.append({"kind": "shared", "removal_id": removal_id, "list_sha256": list_sha, "date": date, "shapes": sorted(S), "blobs": sorted(B),
                      "files": sorted(files_go), "ruleset_lines": sorted(rs_lines), "picks": sorted(shared_picks), "events": []})
    have_keys = {record_key(x) for x in prev.lines}
    lines = [x for x in lines if record_key(x) not in have_keys]
    return {"home": str(home), "removal_id": removal_id, "list_sha256": list_sha, "problems": problems, "refused": refused,
            "interiors": len(todo), "already_removed": len(already), "drawings": len(D),
            "drawings_by_kind": {"drawn": len(D & O), "moved versions": n_moved, "door completions": len(D) - len(D & O) - n_moved},
            "lines": dict(counts), "shapes": len(S), "blobs": len(B), "release_and_ruleset_files": sorted(files_go),
            "files": len(files), "bytes": nbytes, "cache": None if cache_plan is None else cache_plan["counts"],
            "criteria_list": crit, "criteria_now": criteria_now, "git": gs, "seconds": round(time.time() - t0, 1),
            "_cuts": cuts, "_files": files, "_record": lines, "_cache": cache_plan}


def _cache_plan(home: Path, D: set, parents: dict, gone_briefs=frozenset(), gone_rs=frozenset(), kept_shapes=None) -> dict | None:
    """The cache's part of a removal (AR25, AR37; H275). Out go: the lines and drawings of removed drawings; a placement
    on a shape that nothing that stays names (no kept committed placement or occurrence, no shape link of a kept brief,
    no record of a derived brief in `cache/briefs/`), which exists only for the library of a removed brief, with its
    measure lines, its completed drawing and that drawing's lineage line; a cached rule set the record names
    (`cache/rulesets/<id>.json`); a derived brief of a removed brief (`cache/briefs/<brief>@<version>/`). A derived
    brief of a project (`cache/briefs/h-...`) is no removed brief: it and the shapes its records name stay."""
    croot = home / "cache"
    if not croot.is_dir():
        return {"root": str(croot), "counts": {}, "cuts": {}, "files": []}
    keep = set(kept_shapes or ())
    for f in sorted((croot / "briefs").glob("*/derived.json")) if (croot / "briefs").is_dir() else []:
        if f.parent.name.split("@")[0] in gone_briefs:
            continue
        keep |= {r.get("shape_id") for r in (json.loads(f.read_bytes().decode("utf-8")).get("records") or [])}
    cparents = dict(parents)
    cparents.update(_drawing_parents(croot))
    owner = _owner_fn(cparents)
    CD = {h for h in _drawing_parents(croot) if h in D or owner(h) in D or cparents.get(h) in D}
    cuts, P = {}, set()
    for p in _table_files(croot):
        rel = p.relative_to(croot).as_posix()
        cuts[rel] = _Cut(rel, table_kind(rel), _read_lines(p))
    stale_used, kept_used = set(), set()       # the cache's completed drawings: of dropped placements only, or of kept ones too
    for c in cuts.values():
        if c.kind == "placements":
            for i, r in enumerate(c.rows):
                stale = kept_shapes is not None and r.get("shape_id") not in keep
                if r.get("drawn_hash") in D or r.get("hash") in D or r.get("hash") in CD or stale:
                    c.drop.add(i)
                    P.add(r["pl_id"])
                    stale_used.add(r.get("hash"))
                else:
                    kept_used.add(r.get("hash"))
    cdocs = set(_drawing_parents(croot))
    CD |= {h for h in stale_used - kept_used if h in cdocs and cparents.get(h)}     # completions only (a drawn drawing is no query's)
    for c in cuts.values():
        for i, r in enumerate(c.rows):
            if c.kind == "pl_measures" and r.get("pl_id") in P:
                c.drop.add(i)
            elif c.kind == "lineage" and (r.get("child") or {}).get("hash") in (D | CD):
                c.drop.add(i)
    files = sorted(f"drawings/{h[:2]}/{h}.json" for h in CD)
    files += sorted(f"rulesets/{p.name}" for p in (croot / "rulesets").glob("*.json") if p.stem in gone_rs) if (croot / "rulesets").is_dir() else []
    briefs = sorted(p.relative_to(croot).as_posix() for p in (croot / "briefs").iterdir()
                    if p.is_dir() and p.name.split("@")[0] in gone_briefs) if (croot / "briefs").is_dir() else []
    files += sorted(q.relative_to(croot).as_posix() for b in briefs for q in (croot / b).rglob("*") if q.is_file())
    counts = Counter()
    for c in cuts.values():
        counts[c.kind] += len(c.drop)
    counts["drawings"] = len(CD)
    counts["rulesets"] = sum(1 for f in files if f.startswith("rulesets/"))
    counts["briefs"] = len(briefs)
    counts["bytes"] = sum((croot / f).stat().st_size for f in files) + sum(len(c.raw[i]) + 1 for c in cuts.values() for i in c.drop)
    return {"root": str(croot), "counts": dict(counts), "cuts": cuts, "files": files}


# ------------------------------------------------------------------------------------------------- writing ---

def _rewrite(root: Path, cut: _Cut) -> None:
    p = root / cut.rel
    keep = [x for i, x in enumerate(cut.raw) if i not in cut.drop]
    shard = cut.rel.startswith("tables/occurrences/") or cut.rel.startswith("measures/")
    if not keep and shard:
        p.unlink()
        return
    tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
    tmp.write_bytes(b"".join(x + b"\n" for x in keep))
    replace_with_retry(tmp, p)


def _unlink(root: Path, rels) -> None:
    dirs = set()
    for rel in rels:
        p = root / rel
        if p.is_file():
            p.unlink()
            dirs.add(p.parent)
    for d in sorted(dirs, key=lambda x: -len(x.parts)):
        try:
            if d != root and not any(d.iterdir()):
                d.rmdir()
        except OSError:
            pass


def apply(home, pl: dict) -> dict:
    """Carry out a plan (under the archive lock, and the cache's lock for the cache): the record lines first (so a run
    broken off half way is finished by running it again), then the tables, then the files."""
    if pl["problems"] or pl["refused"]:
        raise RemoveError("the removal is refused: " + "; ".join(pl["problems"] + [f"{r['id']}: {r['why']}" for r in pl["refused"]][:20]))
    home = Path(home)
    root = archive_root(home)
    with ArchiveLock(root / ".lock"):
        if pl["_record"]:
            p = root / RECORD
            p.parent.mkdir(parents=True, exist_ok=True)
            with open(p, "ab") as fh:
                fh.write(b"".join(canonical_line(x) for x in pl["_record"]))
        for c in pl["_cuts"].values():
            if c.drop:
                _rewrite(root, c)
        _unlink(root, pl["_files"])
    cp = pl.get("_cache")
    if cp and (cp["files"] or any(c.drop for c in cp["cuts"].values())):
        croot = Path(cp["root"])
        with ArchiveLock(croot / ".lock"):
            for c in cp["cuts"].values():
                if c.drop:
                    _rewrite(croot, c)
            _unlink(croot, cp["files"])
    return {"record_lines": len(pl["_record"]), "tables_rewritten": sum(1 for c in pl["_cuts"].values() if c.drop), "files_removed": len(pl["_files"])}


def public(pl: dict) -> dict:
    return {k: v for k, v in pl.items() if not k.startswith("_")}


def remove(home, list_path, *, dry_run: bool = False, judge=None, date: str | None = None, check_git: bool = True) -> dict:
    lst, sha = load_list(list_path)
    pl = plan(home, lst, sha, judge=judge, date=date, check_git=check_git)
    out = public(pl)
    out["dry_run"] = dry_run
    if not dry_run:
        out["written"] = apply(home, pl)
    return out


def text(res: dict) -> str:
    L = [f"ARCHIVE REMOVAL {res['removal_id']} ({'dry run, nothing written' if res['dry_run'] else 'done'}) in {res['home']}",
         f"interiors: {res['interiors']} to remove, {res['already_removed']} removed before; drawings {res['drawings']} "
         f"({', '.join(f'{k} {v}' for k, v in res['drawings_by_kind'].items())})",
         "table lines: " + ", ".join(f"{k} {v}" for k, v in sorted(res["lines"].items())),
         f"shapes {res['shapes']}, blobs {res['blobs']}, release and rule-set files {len(res['release_and_ruleset_files'])}; "
         f"files {res['files']}, {res['bytes'] / 1e6:.1f} MB",
         f"cache: {res['cache']}"]
    for p in res["problems"]:
        L.append(f"PROBLEM: {p}")
    for r in res["refused"][:30]:
        L.append(f"REFUSED: {r['id']} ({r['class']}): {r['why']}")
    if len(res["refused"]) > 30:
        L.append(f"... {len(res['refused']) - 30} more refused")
    if res.get("written"):
        L.append(f"written: {res['written']}")
    return "\n".join(L)
