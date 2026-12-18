"""The brief of one apartment in a studio project folder (ticket T017, handover H036; decisions DP16, AP6).

One folder per apartment, `<project>/briefs/<apartment id>/`:

    brief.json                       the brief in the protocol form (`floorplan-designer/protocol.md` section 3)
    message.md                       the message to the designer (plain text; the one source of the brief's `message`)
    criteria.md goals.md strategies.md measures.md
                                     the four design files, copied from the master copy `floorplan-designer/design/`
                                     or from another apartment, then ticked, set and extended

The four files stay plain Markdown that a person can edit by hand: a checklist line is
`- [x] **<Title.>** <sentence with **numbers**> <!-- id: <word-id> -->` under `##` headings (the title is optional; the line form of
`stc.floorplan.designfiles`, whose expressions are used here, so the panel reads exactly what a design run reads).
Every change is one small edit of the file as it is on disk (tick, number, add, remove), never a rewrite from a cached
copy, so hand edits and the chat agent's edits survive. A line without an id (typed by hand) gets one when the brief is
read; nothing else of a hand edit is changed.

Server-owned entries of `briefs/`: `_master/` (a copy of the master for the chat agent to read), `APARTMENTS.md` (the
apartment list for the chat agent), `_retired/` (folders of apartments that left the project, kept, never deleted).
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import threading
import time
from pathlib import Path

from stc.floorplan import designfiles as DF

FILES = DF.FILES
MESSAGE = "message.md"
BRIEF = "brief.json"
ALLOWED = tuple(f"{f}.md" for f in FILES) + (MESSAGE,)
MASTER_COPY = "_master"
RETIRED = "_retired"
INDEX = "APARTMENTS.md"
HISTORY = ".history"
APT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$")
ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,80}$")
NUM_RE = re.compile(r"(?<![\w.*])(\d+(?:[.,]\d+)?)(\s?(?:m²|m2|cm|mm|m|%|°))?(?![\w*])")
STOP = {"a", "an", "the", "is", "are", "be", "at", "of", "to", "in", "on", "and", "or", "every", "each", "from", "with",
        "by", "for", "least", "most", "than", "its", "it", "as", "no", "not", "has", "have", "one", "all", "any", "that",
        "this", "there", "where", "which", "only", "m", "cm", "mm", "apartment", "apartments"}

FILES_LOCK = threading.RLock()


class BriefError(ValueError):
    pass


# ------------------------------------------------------------------------------------------------------------ paths --

def briefs_dir(project_dir) -> Path:
    return Path(project_dir) / "briefs"


def apt_dir(project_dir, apt: str) -> Path:
    if not isinstance(apt, str) or not APT_RE.match(apt) or apt.startswith("_"):
        raise BriefError(f"bad apartment id {apt!r}")
    return briefs_dir(project_dir) / apt


def master_dir() -> Path:
    return DF.master_dir()


def apartment_ids(project_dir) -> list[str]:
    """The apartments that have a brief folder (a folder with brief.json), sorted."""
    bd = briefs_dir(project_dir)
    if not bd.is_dir():
        return []
    return sorted(d.name for d in bd.iterdir() if d.is_dir() and not d.name.startswith(("_", ".")) and (d / BRIEF).is_file())


def _read(p: Path) -> str:
    return p.read_bytes().decode("utf-8") if p.is_file() else ""


def _write(p: Path, text: str) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_bytes(text.encode("utf-8"))
    os.replace(tmp, p)


def _write_json(p: Path, obj) -> None:
    _write(p, json.dumps(obj, indent=1, ensure_ascii=False) + "\n")


# ------------------------------------------------------------------------------------------------------------ parse --

def _lines(text: str) -> list[str]:
    return text.splitlines(keepends=True)


def _eol(line: str) -> str:
    return line[len(line.rstrip("\r\n")):]


def segments(text: str) -> list[dict]:
    """A sentence as plain and bold pieces: [{"t": "plain"}, {"b": "2.5 m"}, ...]."""
    out, pos = [], 0
    for m in DF.BOLD_RE.finditer(text):
        if m.start() > pos:
            out.append({"t": text[pos:m.start()]})
        out.append({"b": m.group(1)})
        pos = m.end()
    if pos < len(text):
        out.append({"t": text[pos:]})
    return out


def parse_file(text: str, file: str) -> dict:
    """{"title", "intro": [paragraphs], "blocks": [heading | para | item]} of one design file; an item is
    {"kind": "item", "id", "ticked", "text", "segments", "line"} (line numbers from 1)."""
    title, intro, blocks = None, [], []
    seen_heading = False
    para: list[str] = []

    def flush():
        if para:
            rows = [x.strip() for x in para]
            # a table keeps its rows apart (H278), so a page can draw it as a table; other text runs on in one line
            txt = "\n".join(rows) if all(r.startswith("|") for r in rows) else " ".join(rows)
            (blocks if seen_heading else intro).append({"kind": "para", "text": txt} if seen_heading else txt)
            para.clear()

    for n, raw in enumerate(text.splitlines(), 1):
        s = raw.rstrip()
        if s.startswith("# ") and title is None and not seen_heading:
            flush()
            title = s[2:].strip()
            continue
        m = re.match(r"^(#{2,6})\s+(.*)$", s)
        if m:
            flush()
            seen_heading = True
            blocks.append({"kind": "heading", "level": len(m.group(1)), "text": m.group(2).strip()})
            continue
        lm = DF.LINE_RE.match(s)
        if lm and s.startswith("- ["):
            flush()
            t = lm.group("text").strip()
            own, sentence, _ = DF.split_title(t)   # the line's title (DP22); `title` is the file's
            # the title is a plain piece of `segments`, never a number: the bold pieces are the sentence's, in the order
            # `set_bold` counts them (DP22)
            segs = ([{"t": own + " "}] if own is not None else []) + segments(sentence)
            blocks.append({"kind": "item", "id": lm.group("id"), "ticked": lm.group("tick") in "xX", "text": t,
                           "title": own if own is not None else DF.short_title(sentence), "titled": own is not None,
                           "sentence": sentence.strip(), "segments": segs, "line": n})
            continue
        if not s.strip():
            flush()
            continue
        para.append(s)
    flush()
    return {"title": title or file.capitalize(), "intro": intro, "blocks": blocks}


def items(parsed: dict) -> list[dict]:
    return [b for b in parsed["blocks"] if b["kind"] == "item"]


def mark_origin(b: dict, m: dict | None) -> None:
    """An item's `origin` against the master's item `m`: "own" (not in the master), "master" (word for word, or the
    master's line from before the titles, `DF.same_as_master`) or "changed" (with `master_text`). A line without a title
    that is the master's shows the master's title (`master_title`)."""
    if m is None:
        b["origin"] = "own"
        return
    same = DF.same_as_master(b["text"], m["text"])
    b["origin"] = "master" if same else "changed"
    if not same:
        b["master_text"] = m["text"]
    elif not b.get("titled") and m.get("titled"):
        b["master_title"] = b["title"] = m["title"]


def _master_items() -> dict:
    out = {}
    for f in FILES:
        p = master_dir() / f"{f}.md"
        out[f] = {b["id"]: b for b in items(parse_file(_read(p), f)) if b["id"]}
    return out


def master_titles(file: str) -> dict:
    """{id: title} of the standard's `file` as it stands, each title without its full stop: what a page compares a
    line's title with before it shows the title in another language (GET /api/texts `english`)."""
    return {i: str(b.get("title") or "").rstrip(". ") for i, b in _master_items()[file].items()}


# -------------------------------------------------------------------------------------------------------------- ids --

def new_id(text: str, taken: set) -> str:
    plain = DF.BOLD_RE.sub(lambda m: m.group(1), text).lower()
    words = list(dict.fromkeys(w for w in re.findall(r"[a-z]+", plain) if w not in STOP and len(w) > 1))[:3] or ["line"]   # a title repeats words of its sentence
    base = "-".join(words)
    cand, k = base, 2
    while cand in taken:
        cand, k = f"{base}-{k}", k + 1
    return cand


def _taken_ids(folder: Path) -> set:
    taken = set()
    for f in FILES:
        taken |= {b["id"] for b in items(parse_file(_read(folder / f"{f}.md"), f)) if b["id"]}
    for f, d in _master_items().items():
        taken |= set(d)
    return taken


def assign_missing_ids(folder: Path) -> list[str]:
    """Give every checklist line without an id (or with an id used twice in its file) a new id, in place. Returns
    "<file>:<id>" of every id given."""
    given = []
    taken = _taken_ids(folder)
    for f in FILES:
        p = folder / f"{f}.md"
        if not p.is_file():
            continue
        lines = _lines(_read(p))
        seen, changed = set(), False
        for i, raw in enumerate(lines):
            body = raw.rstrip("\r\n")
            lm = DF.LINE_RE.match(body.rstrip())
            if not (lm and body.startswith("- [")):
                continue
            iid = lm.group("id")
            if iid and iid not in seen:
                seen.add(iid)
                continue
            nid = new_id(lm.group("text"), taken | seen)
            taken.add(nid)
            seen.add(nid)
            if iid:   # a duplicate id: replace it in the comment
                body = re.sub(r"<!--\s*id:\s*" + re.escape(iid) + r"\s*-->", f"<!-- id: {nid} -->", body)
            else:
                body = body.rstrip() + f" <!-- id: {nid} -->"
            lines[i] = body + _eol(raw)
            given.append(f"{f}:{nid}")
            changed = True
        if changed:
            _write(p, "".join(lines))
    return given


# --------------------------------------------------------------------------------------------------------- the read --

def stamp(folder: Path) -> str:
    h = hashlib.sha1()
    for name in ALLOWED + (BRIEF,):
        p = folder / name
        h.update(name.encode())
        h.update(p.read_bytes() if p.is_file() else b"\0missing")
    return h.hexdigest()[:16]


def read_apartment(project_dir, apt: str, normalise: bool = True) -> dict:
    """What the panel shows: the message, the four files as blocks with each line's state against the master
    ("master" word for word, "changed" or "own"), the brief's facts, and a stamp of the files."""
    folder = apt_dir(project_dir, apt)
    if not (folder / BRIEF).is_file():
        return {"apt": apt, "exists": False}
    with FILES_LOCK:
        given = assign_missing_ids(folder) if normalise else []
        master = _master_items()
        files, missing = {}, []
        for f in FILES:
            p = folder / f"{f}.md"
            if not p.is_file():
                missing.append(f"{f}.md")
            parsed = parse_file(_read(p), f)
            for b in items(parsed):
                mark_origin(b, master[f].get(b["id"]))
            its = items(parsed)
            parsed["counts"] = {"ticked": sum(b["ticked"] for b in its), "total": len(its)}
            files[f] = parsed
        brief = json.loads(_read(folder / BRIEF) or "{}")
        return {"apt": apt, "exists": True, "message": _read(folder / MESSAGE), "files": files, "missing": missing,
                "ids_given": given, "stamp": stamp(folder),
                "facts": {"apartment_type": brief.get("apartment_type"), "occurrences": brief.get("occurrences"),
                          "net_area_m2": ((brief.get("extra") or {}).get("net_area_m2") or {}).get("value"),
                          "storey": (brief.get("position_in_building") or {}).get("storey")}}


# ---------------------------------------------------------------------------------------------------- the changes --

def _file_path(folder: Path, file: str) -> Path:
    if file not in FILES:
        raise BriefError(f"unknown design file {file!r} (one of {', '.join(FILES)})")
    p = folder / f"{file}.md"
    if not p.is_file():
        raise BriefError(f"{p} is missing; copy the brief from the master first")
    return p


def _find(lines: list[str], iid: str):
    for i, raw in enumerate(lines):
        body = raw.rstrip("\r\n")
        lm = DF.LINE_RE.match(body.rstrip())
        if lm and body.startswith("- [") and lm.group("id") == iid:
            return i, lm
    raise BriefError(f"no line with id {iid!r}")


def _check_words(text: str, what: str) -> str:
    if not isinstance(text, str) or not text.strip():
        raise BriefError(f"{what} is empty")
    if "\n" in text or "\r" in text or "<!--" in text or "-->" in text:
        raise BriefError(f"{what} must be one line without comment marks")
    return text.strip()


def bold_numbers(text: str) -> str:
    """Numbers (with a unit, if one follows) of a sentence typed in plain words put in bold, unless the sentence has
    bold; a title in bold at the start (DP22) is kept and does not count as bold of the sentence."""
    _, sentence, off = DF.split_title(text)
    if "**" in sentence:
        return text
    return text[:off] + NUM_RE.sub(lambda m: f"**{m.group(0).strip()}**", sentence)


def line_text(text: str, title: str | None = None, what: str = "the sentence") -> str:
    """The text of a line as written to the file: with a `title`, `**Title.** sentence`; without one, `text` as given
    (which may start with its own title in bold). The sentence's numbers are put in bold (`bold_numbers`)."""
    if title is None:
        return bold_numbers(_check_words(text, what))
    sentence = bold_numbers(_check_words(text, what))
    try:
        return DF.compose(_check_words(title, "the title"), sentence)
    except ValueError as e:
        raise BriefError(str(e)) from None


def set_tick(project_dir, apt: str, file: str, iid: str, ticked: bool) -> dict:
    folder = apt_dir(project_dir, apt)
    with FILES_LOCK:
        p = _file_path(folder, file)
        lines = _lines(_read(p))
        i, _ = _find(lines, iid)
        raw = lines[i]
        lines[i] = raw[:3] + ("x" if ticked else " ") + raw[4:]
        _write(p, "".join(lines))
    return {"file": file, "id": iid, "ticked": bool(ticked)}


def set_bold(project_dir, apt: str, file: str, iid: str, index: int, value: str) -> dict:
    """Replace the `index`-th bold piece (from 0) of a line with `value` (the text between the stars)."""
    value = _check_words(value, "the new value")
    if "*" in value:
        raise BriefError("a value cannot hold a star")
    folder = apt_dir(project_dir, apt)
    with FILES_LOCK:
        p = _file_path(folder, file)
        lines = _lines(_read(p))
        i, lm = _find(lines, iid)
        raw = lines[i]
        t0 = lm.start("text")
        spans = DF.number_spans(lm.group("text"))   # the sentence's bold parts; the title is never a number (DP22)
        if not isinstance(index, int) or not 0 <= index < len(spans):
            raise BriefError(f"line {iid!r} has {len(spans)} numbers in bold, no number {index}")
        a, z = t0 + spans[index][0], t0 + spans[index][1]
        old = raw[a:z]
        lines[i] = raw[:a] + value + raw[z:]
        _write(p, "".join(lines))
    return {"file": file, "id": iid, "index": index, "old": old, "new": value}


def set_text(project_dir, apt: str, file: str, iid: str, text: str, title: str | None = None) -> dict:
    """Replace the text of a line (its tick and id stay): with a `title`, title and sentence (`line_text`)."""
    text = line_text(text, title, "the sentence")
    folder = apt_dir(project_dir, apt)
    with FILES_LOCK:
        p = _file_path(folder, file)
        lines = _lines(_read(p))
        i, lm = _find(lines, iid)
        raw = lines[i]
        lines[i] = raw[:lm.start("text")] + text + raw[lm.end("text"):]
        _write(p, "".join(lines))
    return {"file": file, "id": iid, "text": text}


def add_line(project_dir, apt: str, file: str, text: str, section: str | None = None, ticked: bool = True,
             title: str | None = None) -> dict:
    """Add a line in plain words (numbers put in bold, under `title` when one is given) with a new id, at the end of
    `section` (a heading's text) or at the end of the file."""
    text = line_text(text, title, "the new line")
    folder = apt_dir(project_dir, apt)
    with FILES_LOCK:
        p = _file_path(folder, file)
        raw_text = _read(p)
        lines = _lines(raw_text)
        eol = "\r\n" if "\r\n" in raw_text else "\n"
        nid = new_id(text, _taken_ids(folder))
        new = f"- [{'x' if ticked else ' '}] {text} <!-- id: {nid} -->{eol}"
        at = len(lines)
        if section:
            start = None
            for i, raw in enumerate(lines):
                m = re.match(r"^(#{2,6})\s+(.*)$", raw.rstrip())
                if m and start is None and m.group(2).strip() == section.strip():
                    start = i
                elif m and start is not None:
                    at = i
                    break
            if start is None:
                raise BriefError(f"{file}.md has no heading {section!r}")
        # after the last non-blank line before `at`
        j = at
        while j > 0 and not lines[j - 1].strip():
            j -= 1
        if j > 0 and not lines[j - 1].endswith(("\n", "\r")):
            lines[j - 1] += eol
        lines.insert(j, new)
        _write(p, "".join(lines))
    return {"file": file, "id": nid, "text": text, "ticked": bool(ticked)}


def remove_line(project_dir, apt: str, file: str, iid: str) -> dict:
    folder = apt_dir(project_dir, apt)
    with FILES_LOCK:
        p = _file_path(folder, file)
        lines = _lines(_read(p))
        i, lm = _find(lines, iid)
        del lines[i]
        _write(p, "".join(lines))
    return {"file": file, "id": iid, "removed": lm.group("text").strip()}


def set_message(project_dir, apt: str, text: str) -> dict:
    if not isinstance(text, str):
        raise BriefError("the message must be text")
    folder = apt_dir(project_dir, apt)
    if not (folder / BRIEF).is_file():
        raise BriefError(f"no brief folder for {apt}")
    text = text.replace("\r\n", "\n")
    with FILES_LOCK:
        _write(folder / MESSAGE, text if not text or text.endswith("\n") else text + "\n")
        sync_message(folder)
    return {"apt": apt, "chars": len(text)}


def sync_message(folder: Path) -> None:
    """Copy message.md into the brief's `message` field (message.md is the source)."""
    bp = folder / BRIEF
    if not bp.is_file():
        return
    b = json.loads(_read(bp))
    msg = _read(folder / MESSAGE).rstrip("\n")
    if b.get("message") != msg:
        b["message"] = msg
        _write_json(bp, b)


def _backup(folder: Path) -> Path | None:
    have = [n for n in ALLOWED if (folder / n).is_file()]
    if not have:
        return None
    dst = folder / HISTORY / time.strftime("%Y%m%d-%H%M%S")
    k = 2
    while dst.exists():
        dst = dst.with_name(f"{dst.name.split('_')[0]}_{k}")
        k += 1
    dst.mkdir(parents=True)
    for n in have:
        shutil.copy2(folder / n, dst / n)
    return dst


def copy_from(project_dir, apt: str, source: str, with_message: bool = False) -> dict:
    """Replace the four files of `apt` by those of the master (`source` "master") or of another apartment; the message
    too when `with_message` (from an apartment only). The files replaced are kept in `<apt>/.history/<time>/`."""
    folder = apt_dir(project_dir, apt)
    if not (folder / BRIEF).is_file():
        raise BriefError(f"no brief folder for {apt}")
    if source == "master":
        src = master_dir()
    else:
        src = apt_dir(project_dir, source)
        if src == folder:
            raise BriefError("an apartment cannot copy its own brief")
        if not (src / BRIEF).is_file():
            raise BriefError(f"no brief folder for {source}")
    with FILES_LOCK:
        lacking = [f"{f}.md" for f in FILES if not (src / f"{f}.md").is_file()]
        if lacking:
            raise BriefError(f"{src} lacks {', '.join(lacking)}")
        kept = _backup(folder)
        for f in FILES:
            shutil.copyfile(src / f"{f}.md", folder / f"{f}.md")
        if with_message and source != "master":
            _write(folder / MESSAGE, _read(src / MESSAGE))
            sync_message(folder)
    return {"apt": apt, "from": source, "message": bool(with_message and source != "master"),
            "kept": str(kept) if kept else None}


# ------------------------------------------------------------------------------------------- the project's folders --

def ensure_apartment(project_dir, apt: str, brief: dict) -> dict:
    """Write brief.json; the four files from the master and an empty message.md where missing (never overwritten)."""
    folder = apt_dir(project_dir, apt)
    with FILES_LOCK:
        folder.mkdir(parents=True, exist_ok=True)
        created = []
        for f in FILES:
            if not (folder / f"{f}.md").is_file():
                shutil.copyfile(master_dir() / f"{f}.md", folder / f"{f}.md")
                created.append(f"{f}.md")
        if not (folder / MESSAGE).is_file():
            msg = (brief.get("message") or "") if isinstance(brief, dict) else ""
            _write(folder / MESSAGE, msg + ("\n" if msg and not msg.endswith("\n") else ""))
            created.append(MESSAGE)
        _write_json(folder / BRIEF, brief)
        sync_message(folder)
    return {"apt": apt, "created": created}


def retire(project_dir, keep: set) -> list[str]:
    """Move the folders of apartments not in `keep` to `briefs/_retired/<id>-<time>/` (kept, never deleted)."""
    out = []
    bd = briefs_dir(project_dir)
    if not bd.is_dir():
        return out
    with FILES_LOCK:
        for d in sorted(bd.iterdir()):
            if not d.is_dir() or d.name.startswith(("_", ".")) or d.name in keep:
                continue
            dst = bd / RETIRED / f"{d.name}-{time.strftime('%Y%m%d-%H%M%S')}"
            k = 2
            while dst.exists():
                dst = dst.with_name(f"{dst.name}_{k}")
                k += 1
            dst.parent.mkdir(parents=True, exist_ok=True)
            os.replace(d, dst)
            out.append(d.name)
    return out


def write_chat_context(project_dir) -> None:
    """Refresh what the chat agent reads but must not change: `_master/` and `APARTMENTS.md`."""
    bd = briefs_dir(project_dir)
    md = bd / MASTER_COPY
    md.mkdir(parents=True, exist_ok=True)
    for f in FILES:
        shutil.copyfile(master_dir() / f"{f}.md", md / f"{f}.md")
    for extra in md.iterdir():
        if extra.name not in {f"{f}.md" for f in FILES}:
            shutil.rmtree(extra) if extra.is_dir() else extra.unlink()
    rows = ["# Apartments of this project", "",
            "Written by the studio before every chat turn; do not edit (changes are undone).", "",
            "| Apartment | Type | Net area (m²) | Storey | Equal outlines | Message to the designer |", "|---|---|---|---|---|---|"]
    for a in apartment_ids(project_dir):
        b = json.loads(_read(bd / a / BRIEF) or "{}")
        area = ((b.get("extra") or {}).get("net_area_m2") or {}).get("value")
        msg = _read(bd / a / MESSAGE).strip().replace("\n", " ").replace("|", "/")
        rows.append(f"| {a} | {b.get('apartment_type', '')} | {area if area is not None else ''} | "
                    f"{(b.get('position_in_building') or {}).get('storey', '')} | {b.get('occurrences', '')} | "
                    f"{(msg[:80] + ' ...') if len(msg) > 80 else msg} |")
    _write(bd / INDEX, "\n".join(rows) + "\n")


def snapshot(project_dir) -> dict:
    """Every file under briefs/ (except _retired and .history) as {relative path: text}."""
    bd = briefs_dir(project_dir)
    out = {}
    if not bd.is_dir():
        return out
    for p in sorted(bd.rglob("*")):
        rel = p.relative_to(bd).as_posix()
        if not p.is_file() or rel.startswith(RETIRED + "/") or f"/{HISTORY}/" in f"/{rel}" or rel.endswith(".tmp"):
            continue
        out[rel] = p.read_bytes().decode("utf-8", errors="replace")
    return out


def allowed_path(rel: str) -> bool:
    """A path under briefs/ the chat agent may change: an apartment's four files or message.md."""
    parts = rel.split("/")
    return (len(parts) == 2 and parts[1] in ALLOWED and APT_RE.match(parts[0]) is not None
            and not parts[0].startswith(("_", ".")))


def diff_lines(before: dict, after: dict) -> list[dict]:
    """The changed lines between two snapshots: [{apt, file, id, change, text, old}] with change one of ticked,
    unticked, changed, added, removed, message."""
    out = []
    apts = sorted({k.split("/")[0] for k in list(before) + list(after) if allowed_path(k)})
    for a in apts:
        for f in FILES:
            k = f"{a}/{f}.md"
            if before.get(k) == after.get(k):
                continue
            ob = {b["id"] or f"line {b['line']}": b for b in items(parse_file(before.get(k, ""), f))}
            nb = {b["id"] or f"line {b['line']}": b for b in items(parse_file(after.get(k, ""), f))}
            for iid, b in nb.items():
                o = ob.get(iid)
                if o is None:
                    out.append({"apt": a, "file": f, "id": iid, "change": "added", "text": b["text"], "ticked": b["ticked"]})
                    continue
                if o["text"] != b["text"]:
                    out.append({"apt": a, "file": f, "id": iid, "change": "changed", "text": b["text"], "old": o["text"],
                                "ticked": b["ticked"]})
                if o["ticked"] != b["ticked"]:
                    out.append({"apt": a, "file": f, "id": iid, "change": "ticked" if b["ticked"] else "unticked",
                                "text": b["text"], "ticked": b["ticked"]})
            for iid, o in ob.items():
                if iid not in nb:
                    out.append({"apt": a, "file": f, "id": iid, "change": "removed", "text": o["text"], "ticked": o["ticked"]})
        k = f"{a}/{MESSAGE}"
        if before.get(k, "").strip() != after.get(k, "").strip():
            out.append({"apt": a, "file": "message", "id": None, "change": "message", "text": after.get(k, "").strip(),
                        "old": before.get(k, "").strip()})
    return out
