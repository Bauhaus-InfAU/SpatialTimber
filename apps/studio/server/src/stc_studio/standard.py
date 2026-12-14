"""A project follows the standard design files (decision IN75, handover H269).

The standard is the one set of the four design files in the repo, `floorplan-designer/design/` (`designfiles.master_dir`).
A project keeps its own copy in `<project>/brief/` (`brief.install` copies it when the project is made), and every
reader of the studio reads only that copy. The rule:

- a new project starts with the current standard (as before);
- a file that was never changed in the project follows the standard by itself: when the project is opened (and when the
  page reads the brief) its copy is replaced by the standard's current file. Every reader of `<project>/brief/` stays as
  it is, and every key and stamp made from the files' contents (`brief.stamp`, `edits.inputs_key`,
  `candidates._inputs_key`, the fill's frozen job files, the Numbers' cache) changes with the copy;
- a file changed in the project keeps the project's version; `state` says that the standard has changed since and which
  lines differ, and `take_over` replaces it by the standard, the project's version kept in `brief/.history/<time>/`;
- nothing changes silently: every move to a newer file writes a notice into `<project>/notices.jsonl` (the same lines as
  the studio's own `notices.jsonl`, `extend/home.notice`: {at, kind, line, ...}) with the lines that changed and the
  effect on the project's interiors, counted by the checks (`compliance.judge`) from the stored facts; interiors without
  stored facts are measured in the background and a second notice gives their count.

"Never changed in the project": a project made from now on records, per file, the content hash of the standard it was
made from (`brief/standard.json`); its file follows while its content hash is that base. A project made before has no
record: its file follows when its content equals any version the standard ever had (the list
`src/stc/data/design_standard/versions.json`, written from the git history by `tools/design_standard_versions.py`,
because the served studio runs from a built copy without git history). A file equal to the current standard always
follows. The content hash is taken over the bytes the app reads with line endings made LF and the white space at the end
of the file cut to one newline (`normalised`), so a copy that differs only in its line endings or its trailing newline
counts as the same; when such a copy follows, it gets the standard's bytes exactly.
"""
from __future__ import annotations

import hashlib
import json
import threading
import time
from pathlib import Path

from stc.floorplan import designfiles as DF

FILES = DF.FILES
STANDARD_REL = "floorplan-designer/design"
VERSIONS_FORMAT = "stc-design-standard-versions@1"
VERSIONS_FILE = Path(__import__("stc").__file__).resolve().parent / "data" / "design_standard" / "versions.json"
RECORD = "standard.json"
RECORD_FORMAT = "stc-brief-standard@1"
NOTICES = "notices.jsonl"
KIND = "standard"
_LOCK = threading.RLock()
_BG: dict = {}          # project folder -> the background measuring thread


def _br():
    from . import brief as BR
    return BR


# ------------------------------------------------------------------------------------------------ the hashes --

def normalised(b: bytes) -> bytes:
    """The bytes compared: CRLF and CR made LF, the white space at the end of the file cut to one newline."""
    b = b.replace(b"\r\n", b"\n").replace(b"\r", b"\n")
    return b.rstrip(b" \t\n") + b"\n"


def content_hash(b: bytes) -> str:
    return hashlib.sha256(normalised(b)).hexdigest()[:16]


_VCACHE: dict = {}


def versions() -> dict:
    """{file: [{hash, date, commit}]} oldest first, the current content last (empty lists when the list is missing)."""
    try:
        st = VERSIONS_FILE.stat()
        key = (st.st_size, st.st_mtime_ns)
    except OSError:
        return {f: [] for f in FILES}
    if _VCACHE.get("key") != key:
        doc = json.loads(VERSIONS_FILE.read_bytes().decode("utf-8"))
        _VCACHE.update(key=key, files={f: list((doc.get("files") or {}).get(f) or []) for f in FILES})
    return _VCACHE["files"]


def standard_dir() -> Path:
    return DF.master_dir()


def standard_now(f: str) -> dict:
    """The standard's current file `f`: {hash, date (of the list's entry, None when the list does not hold it), bytes}."""
    b = (standard_dir() / f"{f}.md").read_bytes()
    h = content_hash(b)
    e = next((x for x in reversed(versions()[f]) if x.get("hash") == h), None)
    return {"hash": h, "date": e.get("date") if e else None, "bytes": b}


def version_of(f: str, h: str) -> dict | None:
    return next((x for x in versions()[f] if x.get("hash") == h), None)


# --------------------------------------------------------------------------------------------- the record --

def record_path(p) -> Path:
    return _br().brief_dir(p) / RECORD


def read_record(p) -> dict:
    fp = record_path(p)
    try:
        doc = json.loads(fp.read_bytes().decode("utf-8")) if fp.is_file() else None
    except (OSError, ValueError):
        doc = None
    if not isinstance(doc, dict) or not isinstance(doc.get("files"), dict):
        doc = {"format": RECORD_FORMAT, "files": {}}
    return doc


def _write_record(p, doc: dict) -> None:
    from . import brieffiles as BF
    BF._write(record_path(p), json.dumps(doc, indent=1, ensure_ascii=False) + "\n")


def record_made(p, files=None) -> None:
    """Record the standard each named file (default all four) was just copied from (`brief.install`, `brief.reset`)."""
    with _LOCK:
        doc = read_record(p)
        for f in (files or FILES):
            fp = _br().brief_dir(p) / f"{f}.md"
            if fp.is_file():
                s = standard_now(f)
                if content_hash(fp.read_bytes()) == s["hash"]:
                    doc["files"][f] = {"base": s["hash"], "date": s["date"], "at": _now()}
        _write_record(p, doc)


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S")


# ---------------------------------------------------------------------------------------------- the state --

def _text(b: bytes | None) -> str:
    return "" if b is None else normalised(b).decode("utf-8", errors="replace")


def line_words(c: dict) -> str:
    """One changed line (`brief.diff_lines` entry) in words: "min-room-width changed: 2.5 m -> 2.75 m"."""
    iid = c.get("id")
    ch = c.get("change")
    if ch == "number":
        a = ", ".join(DF.BOLD_RE.findall(DF.split_title(c.get("before") or "")[1]))
        b = ", ".join(DF.BOLD_RE.findall(DF.split_title(c.get("after") or "")[1]))
        return f"{iid} changed: {a} -> {b}"
    if ch == "text":
        if DF.same_as_master(c.get("before") or "", c.get("after") or ""):
            return f"{iid} given its title"
        a = DF.BOLD_RE.findall(DF.split_title(c.get("before") or "")[1])
        b = DF.BOLD_RE.findall(DF.split_title(c.get("after") or "")[1])
        short = a != b and 0 < len(a) <= 4 and 0 < len(b) <= 4     # a long list of numbers says nothing in a line
        return f"{iid} reworded" + (f": {', '.join(a)} -> {', '.join(b)}" if short else "")
    if ch == "added":
        return f"{iid} added" + ("" if c.get("ticked", True) else " (not ticked)")
    if ch == "removed":
        return f"{iid} removed"
    return f"{iid} {'ticked' if ch == 'ticked' else 'unticked'}"


def _diff(f: str, before: str, after: str) -> list[dict]:
    n = f"{f}.md"
    out = _br().diff_lines({n: before}, {n: after})
    for c in out:
        c["words"] = line_words(c)
    return out


def file_state(p, f: str, rec: dict | None = None) -> dict:
    """One file of a project against the standard: {file, state ("follows", "changed" or "missing"), standard_date,
    standard_hash, own_hash, base_date (the standard version it equals or was made from; None when unknown), current
    (equal to the standard now), standard_changed_since (a changed file: the standard moved after the version it was made
    from; None when that version is unknown), differs (a changed file: the lines that taking the standard over would
    change, `brief.diff_lines` entries with `words`)}."""
    rec = read_record(p) if rec is None else rec
    fp = _br().brief_dir(p) / f"{f}.md"
    s = standard_now(f)
    out = {"file": f, "standard_date": s["date"], "standard_hash": s["hash"], "own_hash": None, "base_date": None,
           "current": False, "standard_changed_since": None, "differs": []}
    if not fp.is_file():
        return dict(out, state="missing")
    own = fp.read_bytes()
    h = content_hash(own)
    r = (rec.get("files") or {}).get(f) if isinstance(rec.get("files"), dict) else None
    base = r.get("base") if isinstance(r, dict) else None
    if h == s["hash"]:
        follows = True
    elif base:
        follows = h == base
    else:
        follows = version_of(f, h) is not None
    v = version_of(f, base or h) if (base or follows) else None
    out.update(own_hash=h, current=h == s["hash"], base_date=(r or {}).get("date") if base else (v or {}).get("date"))
    if out["base_date"] is None and v:
        out["base_date"] = v.get("date")
    if follows:
        return dict(out, state="follows")
    out["standard_changed_since"] = (base != s["hash"]) if base else None
    out["differs"] = _diff(f, _text(own), _text(s["bytes"]))
    return dict(out, state="changed")


def state(p) -> dict:
    """What the page shows: {files: {file: file_state}, notices: the project's last notices of the standard (newest
    last), measuring: a background count runs}."""
    rec = read_record(p)
    return {"files": {f: file_state(p, f, rec) for f in FILES}, "notices": notices(p)[-8:],
            "measuring": _running(p)}


def rev(p) -> str:
    """A short key of what `state` would say beyond the files' contents (the record and the notices)."""
    h = hashlib.sha1()
    for fp in (record_path(p), Path(p) / NOTICES):
        try:
            st = fp.stat()
            h.update(f"{fp.name}:{st.st_size}:{st.st_mtime_ns};".encode())
        except OSError:
            h.update(f"{fp.name}:-;".encode())
    h.update(b"run" if _running(p) else b"idle")
    return h.hexdigest()[:8]


# ------------------------------------------------------------------------------------------------ notices --

def notices(p) -> list[dict]:
    fp = Path(p) / NOTICES
    if not fp.is_file():
        return []
    out = []
    for raw in fp.read_bytes().decode("utf-8", errors="replace").splitlines():
        if raw.strip():
            try:
                d = json.loads(raw)
            except ValueError:
                continue
            if isinstance(d, dict) and d.get("kind") == KIND:
                out.append(d)
    return out


def notice(p, line: str, **extra) -> dict:
    doc = {"at": _now(), "kind": KIND, "line": line, **extra}
    with _LOCK:
        with open(Path(p) / NOTICES, "ab") as fh:
            fh.write((json.dumps(doc, ensure_ascii=False) + "\n").encode("utf-8"))
    return doc


def events_since(p, since: str | None) -> list[str]:
    """The notices after `since` as sentences (for the orchestrator's "Since your last turn")."""
    return [n["line"] for n in notices(p) if not since or (n.get("at") or "") > since]


# ---------------------------------------------------------------------------------------- the interiors --

def _files_of(texts: dict) -> dict:
    """The four files as the tools read them (`designfiles.load`) from {file: text}."""
    out = {"missing": []}
    for f in FILES:
        t = texts.get(f)
        if t is None:
            out[f] = []
            out["missing"].append(f"{f}.md")
        else:
            out[f] = DF.parse(t.replace("\r\n", "\n"), f)
    return out


def interiors(p) -> list[dict]:
    """The project's interiors: every design accepted in a subdivision (once per design), with the brief it was measured
    on and its plan: [{proposal, subdivisions, brief, plan}]."""
    from . import designs as DS
    from . import jobs as J
    from . import queue as Q
    from .project import load
    doc = load(p)
    seen: dict = {}
    for s in doc.get("subdivisions") or []:
        st = DS.read_state(p, s["id"])
        for apt, e in (st.get("apartments") or {}).items():
            acc = (e or {}).get("accepted") if isinstance(e, dict) else None
            pid = acc.get("proposal") if isinstance(acc, dict) else None
            if not pid:
                continue
            if pid in seen:
                seen[pid]["subdivisions"].append(s["id"])
                continue
            try:
                jid, a, k = J.parse_proposal(pid)
                plan = Q.load(J.job_dir(p, jid) / "result" / "plans" / a / f"{k}.layout.json")
                brief = J.plan_brief(p, pid)
            except Exception:   # noqa: BLE001  (an unreadable design is counted as such)
                plan, brief = None, None
            seen[pid] = {"proposal": pid, "subdivisions": [s["id"]], "brief": brief, "plan": plan}
    return list(seen.values())


def _verdicts(p, its: list[dict], files: dict, zones, measure: bool) -> dict:
    """{proposal: True (complies), False (fails), None (no stored facts and not measured, or unreadable)}."""
    from stc.floorplan import compliance as CO
    from . import candidates as C
    ik = C._inputs_key(files, zones)
    jd = CO.Judge(files)
    out = {}
    for x in its:
        if not isinstance(x["brief"], dict) or not isinstance(x["plan"], dict):
            out[x["proposal"]] = None
            continue
        f = C.stored_facts(p, x["brief"], x["plan"], ik)
        if f is None and measure:
            try:
                f = CO.facts_of(x["brief"], x["plan"], files, zones)
            except Exception:   # noqa: BLE001
                f = None
        if f is None:
            out[x["proposal"]] = None
            continue
        v = jd.judge(f)
        out[x["proposal"]] = True if v.get("outcome") == "complies" else False if v.get("outcome") == "fails" else None
    return out


def effect(p, before: dict, after: dict, measure: bool = False, its: list[dict] | None = None) -> dict:
    """What moving from the files `before` to `after` ({file: text}) does to the project's interiors, by the checks:
    {interiors, pass_before, pass_after, no_longer [ids], newly [ids], unknown [ids] (no stored facts under one of the
    two files; measured only with `measure`)}."""
    from . import candidates as C
    its = interiors(p) if its is None else its
    zones = C.zones_of()
    old, new = _verdicts(p, its, _files_of(before), zones, measure), _verdicts(p, its, _files_of(after), zones, measure)
    ids = [x["proposal"] for x in its]
    unknown = [i for i in ids if old[i] is None or new[i] is None]
    known = [i for i in ids if i not in unknown]
    return {"interiors": len(ids), "pass_before": sum(1 for i in known if old[i]), "pass_after": sum(1 for i in known if new[i]),
            "no_longer": [i for i in known if old[i] and not new[i]], "newly": [i for i in known if new[i] and not old[i]],
            "unknown": unknown}


def effect_words(e: dict, pending: bool = True) -> str:
    n = e["interiors"]
    if not n:
        return "The project has no accepted interiors."
    k = n - len(e["unknown"])
    w = (f"Of the project's {n} interiors, {len(e['no_longer'])} no longer pass and {len(e['newly'])} newly pass "
         f"({e['pass_before']} of {k} passed before, {e['pass_after']} pass now)")
    if e["no_longer"]:
        w += "; no longer: " + ", ".join(e["no_longer"])
    if e["newly"]:
        w += "; newly: " + ", ".join(e["newly"])
    if e["unknown"] and pending:
        w += f"; {len(e['unknown'])} have no stored facts and are being measured in the background"
    elif e["unknown"]:
        w += f"; {len(e['unknown'])} could not be measured"
    return w + "."


def _running(p) -> bool:
    t = _BG.get(str(Path(p).resolve()))
    return bool(t and t.is_alive())


def _measure_later(p, before: dict, after: dict, files: list[str], its: list[dict]) -> None:
    key = str(Path(p).resolve())

    def run():
        try:
            e = effect(p, before, after, measure=True, its=its)
            notice(p, f"Measured in the background for the newer {', '.join(files)}: " + effect_words(e, pending=False),
                   files=files, effect=e, measured=True)
        except Exception as ex:   # noqa: BLE001
            notice(p, f"The interiors could not be measured for the newer {', '.join(files)}: {type(ex).__name__}: {ex}",
                   files=files, measured=False)
    t = threading.Thread(target=run, name=f"standard-measure-{Path(p).name}", daemon=True)
    _BG[key] = t
    t.start()


def _announce(p, moved: list[str], before: dict, after: dict, kept: str | None, why: str, background: bool = True) -> dict:
    """The notice of files moved to the standard: per file its dates and changed lines, then the effect."""
    parts, changes = [], []
    for f in moved:
        ch = _diff(f, before.get(f) or "", after.get(f) or "")
        changes += ch
        s = standard_now(f)
        words = "; ".join(c["words"] for c in ch[:12]) + (f"; and {len(ch) - 12} more" if len(ch) > 12 else "")
        parts.append(f"{f} now {s['date'] or 'the current standard'}" + (f" ({words})" if ch else " (no line changed)"))
    if why == "take_over":
        head = f"Took the standard over for {', '.join(moved)}: "
    else:
        head = "The standard has changed and this project follows it: "
    its = interiors(p)
    e = effect(p, before, after, measure=False, its=its)
    line = head + "; ".join(parts) + ". " + effect_words(e)
    if kept:
        line += f" The project's version before is kept in {kept}."
    doc = notice(p, line, why=why, files=moved, changes=changes, effect=e, kept=kept)
    if e["unknown"] and background:
        _measure_later(p, before, after, moved, [x for x in its if x["proposal"] in set(e["unknown"])])
    return doc


# --------------------------------------------------------------------------------------- following, take over --

def follow(p, background: bool = True) -> dict:
    """Move every file of the project that follows the standard to the standard's current file (module docstring).
    Not while an orchestrator turn runs (its undo would take the move for its own edit). Returns {moved, notice}."""
    from . import brieffiles as BF
    from . import chat as CH
    BR = _br()
    d = BR.brief_dir(p)
    if not d.is_dir() or CH.busy(p):
        return {"moved": [], "notice": None, "skipped": True}
    with BF.FILES_LOCK, _LOCK:
        rec = read_record(p)
        moved, before, after, rec_changed = [], {}, {}, False
        for f in FILES:
            st = file_state(p, f, rec)
            if st["state"] != "follows":
                continue
            s = standard_now(f)
            r = rec["files"].get(f)
            if not st["current"]:
                before[f] = _text((d / f"{f}.md").read_bytes())
                after[f] = _text(s["bytes"])
                moved.append(f)
            if not isinstance(r, dict) or r.get("base") != s["hash"]:
                rec["files"][f] = {"base": s["hash"], "date": s["date"], "at": _now(),
                                   "from": st["base_date"] if not st["current"] else (r or {}).get("from")}
                rec_changed = True
        kept = None
        if moved:
            k = BR._backup(p, [f"{f}.md" for f in moved])
            kept = k.relative_to(Path(p)).as_posix() if k else None
            for f in moved:
                BF._write(d / f"{f}.md", standard_now(f)["bytes"].decode("utf-8"))
        if rec_changed:
            _write_record(p, rec)
    doc = _announce(p, moved, before, after, kept, "follow", background) if moved else None
    return {"moved": moved, "notice": doc}


def take_over(p, f: str, background: bool = True) -> dict:
    """Replace the project's file `f` by the standard's current file; the project's version is kept in
    `brief/.history/<time>/` and named in the notice. From then on the file follows the standard."""
    from . import brieffiles as BF
    BR = _br()
    if f not in FILES:
        raise BR.BriefError(f"unknown design file {f!r} (one of {', '.join(FILES)})")
    BR._not_busy(p)
    d = BR.brief_dir(p)
    with BF.FILES_LOCK, _LOCK:
        s = standard_now(f)
        fp = d / f"{f}.md"
        own = fp.read_bytes() if fp.is_file() else None
        k = BR._backup(p, [f"{f}.md"])
        kept = k.relative_to(Path(p)).as_posix() + f"/{f}.md" if k else None
        BF._write(fp, s["bytes"].decode("utf-8"))
        rec = read_record(p)
        rec["files"][f] = {"base": s["hash"], "date": s["date"], "at": _now(), "from": "take over"}
        _write_record(p, rec)
    doc = _announce(p, [f], {f: _text(own)}, {f: _text(s["bytes"])}, kept, "take_over", background)
    return {"file": f, "kept": kept, "notice": doc}

