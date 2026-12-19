"""The one brief of a project (T018; decisions AP10, DP16; `DESIGN.md` sections 1, 4, 6).

`<project>/brief/` holds the four design files (`criteria.md`, `goals.md`, `strategies.md`, `measures.md`) in the
master's line form (`- [x] **Title.** sentence with **numbers** <!-- id: ... -->`, DP22), copied from `floorplan-designer/design/` when the project is made. They are changed through the
panel (`brief_edit`: tick, bold, text, add, remove), by hand, by the orchestrator in a chat turn, or by accepting a brief
job (`apply_changes`). A line without an id gets one when the brief is next read (as in the current studio). Files
replaced by a reset or an accepted brief job are kept in `brief/.history/<time>/`.

The line parsing, the ids and the edit helpers are those of `stc.serve.studio.brieffiles` (used as a library), so the
panel reads exactly what a design run reads.

Contracts (DESIGN.md section 7): `brief_dir`, `snapshot`, `snapshot_dir`, `diff_lines`, `apply_changes`.

A changed line (`diff_lines`): `{file, id, change, before, after, ticked, section}` with `change` one of `ticked`,
`unticked`, `number` (only the numbers in bold changed), `text`, `added`, `removed`; `before` and `after` are the line's
sentence (None where the line is missing), `ticked` its tick after the change (before it, for a removed line), `section`
the heading it lies under. A line whose tick and sentence both changed gives two entries.
"""
from __future__ import annotations

import re
import shutil
import time
from pathlib import Path

from stc.floorplan import designfiles as DF
from . import brieffiles as BF

FILES = DF.FILES
NAMES = tuple(f"{f}.md" for f in FILES)
HISTORY = ".history"
PREFIX = "/api/studio/"
FILES_LOCK = BF.FILES_LOCK


class BriefError(ValueError):
    pass


def brief_dir(p) -> Path:
    return Path(p) / "brief"


def install(p) -> list[str]:
    """The four files from the master copy where missing (never overwritten)."""
    d = brief_dir(p)
    d.mkdir(parents=True, exist_ok=True)
    made = []
    for n in NAMES:
        if not (d / n).is_file():
            shutil.copyfile(BF.master_dir() / n, d / n)
            made.append(n)
    if made:   # the standard each new file was made from (IN75, `standard.record_made`)
        from . import standard as SD
        SD.record_made(p, [n[:-3] for n in made])
    return made


def snapshot_dir(folder) -> dict:
    """{file name: text} of the four files in `folder` (a missing file is left out)."""
    folder = Path(folder)
    return {n: (folder / n).read_bytes().decode("utf-8", errors="replace") for n in NAMES if (folder / n).is_file()}


def snapshot(p) -> dict:
    return snapshot_dir(brief_dir(p))


def _not_busy(p) -> None:
    from . import chat as CH
    if CH.busy(p):
        raise BriefError("the orchestrator is answering; brief edits wait until it has answered (or stop it)")


# ---------------------------------------------------------------------------------------------------- the read --

def stamp(p) -> str:
    import hashlib
    h = hashlib.sha1()
    d = brief_dir(p)
    for n in NAMES:
        h.update(n.encode())
        h.update((d / n).read_bytes() if (d / n).is_file() else b"\0missing")
    return h.hexdigest()[:16]


def read(p, normalise: bool = True) -> dict:
    """What the panel shows: the four files as blocks, each line with its state against the master ("master" word for
    word, "changed" or "own"), the ids given now, and a stamp of the files."""
    d = brief_dir(p)
    with FILES_LOCK:
        given = BF.assign_missing_ids(d) if normalise else []
        master = BF._master_items()
        files, missing = {}, []
        for f in FILES:
            fp = d / f"{f}.md"
            if not fp.is_file():
                missing.append(f"{f}.md")
            parsed = BF.parse_file(BF._read(fp), f)
            for b in BF.items(parsed):
                BF.mark_origin(b, master[f].get(b["id"]))
            its = BF.items(parsed)
            parsed["counts"] = {"ticked": sum(b["ticked"] for b in its), "total": len(its)}
            files[f] = parsed
        return {"exists": True, "files": files, "missing": missing, "ids_given": given, "stamp": stamp(p)}


def counts(p) -> dict:
    """{file: {"ticked", "total", "groups": [(heading, ticked, total)]}} as the Design Brief panel counts its lines: a
    file's "24 of 31 on" (`read`'s `counts`, every checklist line of the file) and each group's "6/10 on" (the lines
    under one heading; a heading without lines, as the table of room types, has no count). Nothing is written."""
    out = {}
    for f, parsed in read(p, normalise=False)["files"].items():
        groups: list[list] = []
        for b in parsed["blocks"]:
            if b["kind"] == "heading":
                groups.append([b["text"], 0, 0])
            elif b["kind"] == "item" and groups:
                groups[-1][1] += bool(b["ticked"])
                groups[-1][2] += 1
        out[f] = dict(parsed["counts"], groups=[tuple(g) for g in groups if g[2]])
    return out


def counts_line(p) -> str | None:
    """The line of a turn's prompt that gives the studio agent the panel's counts, so the number it says is the number
    the architect sees (an agent that counts the ticked lines of a file itself is off by one now and then): the
    criteria with their groups, the other files by their totals. None for a brief without lines."""
    c = counts(p)
    if not any(v["total"] for v in c.values()):
        return None
    cr = c["criteria"]
    groups = ", ".join(f"{h} {on}/{n}" for h, on, n in cr["groups"])
    rest = ", ".join(f"{f} {c[f]['ticked']} of {c[f]['total']}" for f in FILES if f != "criteria")
    return (f"Design Brief, lines on as its panel counts them: criteria {cr['ticked']} of {cr['total']}"
            + (f" ({groups})" if groups else "") + f", {rest}. Say these counts, never your own.")


# ------------------------------------------------------------------------------------------------- the panel edits --

def _path(p, file: str) -> Path:
    if file not in FILES:
        raise BriefError(f"unknown design file {file!r} (one of {', '.join(FILES)})")
    fp = brief_dir(p) / f"{file}.md"
    if not fp.is_file():
        raise BriefError(f"{fp.name} is missing; reset it from the master copy")
    return fp


def _find(lines: list[str], iid: str):
    try:
        return BF._find(lines, iid)
    except BF.BriefError as e:
        raise BriefError(str(e))


def _line_text(text, title, what: str) -> str:
    try:
        return BF.line_text(text, title, what)
    except BF.BriefError as e:
        raise BriefError(str(e)) from None


def set_tick(p, file: str, iid: str, ticked: bool) -> dict:
    with FILES_LOCK:
        fp = _path(p, file)
        lines = BF._lines(BF._read(fp))
        i, _ = _find(lines, iid)
        lines[i] = lines[i][:3] + ("x" if ticked else " ") + lines[i][4:]
        BF._write(fp, "".join(lines))
    return {"file": file, "id": iid, "ticked": bool(ticked)}


def set_bold(p, file: str, iid: str, index: int, value: str) -> dict:
    """Replace the `index`-th number in bold (from 0) of a line with `value` (the text between the stars)."""
    value = BF._check_words(value, "the new value")
    if "*" in value:
        raise BriefError("a value cannot hold a star")
    with FILES_LOCK:
        fp = _path(p, file)
        lines = BF._lines(BF._read(fp))
        i, lm = _find(lines, iid)
        raw = lines[i]
        t0 = lm.start("text")
        spans = DF.number_spans(lm.group("text"))   # the sentence's bold parts; the title is never a number (DP22)
        if not isinstance(index, int) or isinstance(index, bool) or not 0 <= index < len(spans):
            raise BriefError(f"line {iid!r} has {len(spans)} numbers in bold, no number {index}")
        a, z = t0 + spans[index][0], t0 + spans[index][1]
        old = raw[a:z]
        lines[i] = raw[:a] + value + raw[z:]
        BF._write(fp, "".join(lines))
    return {"file": file, "id": iid, "index": index, "old": old, "new": value}


def set_text(p, file: str, iid: str, text: str, title: str | None = None) -> dict:
    """Replace the text of a line (tick and id stay); with a `title`, the line becomes `**Title.** sentence` (DP22)."""
    text = _line_text(text, title, "the sentence")
    with FILES_LOCK:
        fp = _path(p, file)
        lines = BF._lines(BF._read(fp))
        i, lm = _find(lines, iid)
        raw = lines[i]
        lines[i] = raw[:lm.start("text")] + text + raw[lm.end("text"):]
        BF._write(fp, "".join(lines))
    return {"file": file, "id": iid, "text": text}


def _insert(lines: list[str], new_line: str, section: str | None, eol: str, file: str, strict: bool = True) -> list[str]:
    """Insert `new_line` after the last non-blank line of `section` (a heading's text), or at the end of the file."""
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
            if strict:
                raise BriefError(f"{file}.md has no heading {section!r}")
            at = len(lines)
    j = at
    while j > 0 and not lines[j - 1].strip():
        j -= 1
    if j > 0 and not lines[j - 1].endswith(("\n", "\r")):
        lines[j - 1] += eol
    lines.insert(j, new_line)
    return lines


def add_line(p, file: str, text: str, section: str | None = None, ticked: bool = True, title: str | None = None) -> dict:
    """A new line under `section` with a new id; with a `title`, `**Title.** sentence` (DP22; the panel asks for both)."""
    text = _line_text(text, title, "the new line")
    with FILES_LOCK:
        fp = _path(p, file)
        raw_text = BF._read(fp)
        eol = "\r\n" if "\r\n" in raw_text else "\n"
        nid = BF.new_id(text, BF._taken_ids(brief_dir(p)))
        lines = _insert(BF._lines(raw_text), f"- [{'x' if ticked else ' '}] {text} <!-- id: {nid} -->{eol}", section, eol, file)
        BF._write(fp, "".join(lines))
    return {"file": file, "id": nid, "text": text, "ticked": bool(ticked)}


def set_cell(p, row, column, apartment, value) -> dict:
    """Set one cell of the table "Room types" of criteria.md (`criteria_text.cell_edited`: the row, the column, the
    apartment size or "all", the value); only that cell changes."""
    from . import criteria_text as CT
    with FILES_LOCK:
        fp = _path(p, "criteria")
        try:
            text, done = CT.cell_edited(BF._read(fp), row, column, apartment, value)
        except CT.CellError as e:
            raise BriefError(str(e)) from None
        BF._write(fp, text)
    return dict(done, file="criteria", column=column, apartment=apartment)


def add_check(p, iid, ticked: bool = True) -> dict:
    """Add the line of a check a project can add (`stc.floorplan.extra_checks`: its own id and sentence) to criteria.md,
    under its heading; refused when the file holds it."""
    from . import criteria_text as CT
    with FILES_LOCK:
        fp = _path(p, "criteria")
        try:
            text = CT.check_added(BF._read(fp), iid, bool(ticked))
        except CT.CellError as e:
            raise BriefError(str(e)) from None
        BF._write(fp, text)
    return {"file": "criteria", "id": iid, "ticked": bool(ticked), "added": True}


def remove_line(p, file: str, iid: str) -> dict:
    with FILES_LOCK:
        fp = _path(p, file)
        lines = BF._lines(BF._read(fp))
        i, lm = _find(lines, iid)
        del lines[i]
        BF._write(fp, "".join(lines))
    return {"file": file, "id": iid, "removed": lm.group("text").strip()}


def _backup(p, names) -> Path | None:
    d = brief_dir(p)
    have = [n for n in names if (d / n).is_file()]
    if not have:
        return None
    base = time.strftime("%Y%m%d-%H%M%S")
    dst, k = d / HISTORY / base, 2
    while dst.exists():
        dst, k = d / HISTORY / f"{base}_{k}", k + 1
    dst.mkdir(parents=True)
    for n in have:
        shutil.copy2(d / n, dst / n)
    return dst


def reset(p, files=None) -> dict:
    """Replace the named files (default: all four) by the master copy; the replaced ones go to brief/.history/<time>/."""
    files = list(files) if files else list(FILES)
    bad = [f for f in files if f not in FILES]
    if bad:
        raise BriefError(f"unknown design files {bad} (of {', '.join(FILES)})")
    with FILES_LOCK:
        kept = _backup(p, [f"{f}.md" for f in files])
        for f in files:
            shutil.copyfile(BF.master_dir() / f"{f}.md", brief_dir(p) / f"{f}.md")
        from . import standard as SD
        SD.record_made(p, files)   # the reset files follow the standard again (IN75)
    return {"reset": files, "kept": str(kept) if kept else None}


# -------------------------------------------------------------------------------------------- changes as lines --

def _lines_of(text: str, file: str) -> dict:
    """{id (or "line N"): {text, ticked, section}} of one file's checklist lines."""
    out, section = {}, None
    for b in BF.parse_file(text or "", file)["blocks"]:
        if b["kind"] == "heading":
            section = b["text"]
        elif b["kind"] == "item":
            out[b["id"] or f"line {b['line']}"] = {"text": b["text"], "ticked": b["ticked"], "section": section}
    return out


def _numbers_only(a: str, b: str) -> bool:
    """Only the numbers in bold of the sentence changed (the title is never a number, DP22)."""
    (ta, sa, _), (tb, sb, _) = DF.split_title(a), DF.split_title(b)
    strip = (lambda s: DF.BOLD_RE.sub("**#**", s))
    return ta == tb and strip(sa) == strip(sb)


def diff_lines(before: dict, after: dict) -> list[dict]:
    """The changed lines between two snapshots ({file name: text} of the four files; see the module docstring)."""
    out = []
    for f in FILES:
        n = f"{f}.md"
        if before.get(n) == after.get(n):
            continue
        ob, nb = _lines_of(before.get(n, ""), f), _lines_of(after.get(n, ""), f)
        for iid, b in nb.items():
            o = ob.get(iid)
            if o is None:
                out.append({"file": f, "id": iid, "change": "added", "before": None, "after": b["text"], "ticked": b["ticked"],
                            "section": b["section"]})
                continue
            if o["text"] != b["text"]:
                out.append({"file": f, "id": iid, "change": "number" if _numbers_only(o["text"], b["text"]) else "text",
                            "before": o["text"], "after": b["text"], "ticked": b["ticked"], "section": b["section"]})
            if o["ticked"] != b["ticked"]:
                out.append({"file": f, "id": iid, "change": "ticked" if b["ticked"] else "unticked", "before": o["text"],
                            "after": b["text"], "ticked": b["ticked"], "section": b["section"]})
        for iid, o in ob.items():
            if iid not in nb:
                out.append({"file": f, "id": iid, "change": "removed", "before": o["text"], "after": None, "ticked": o["ticked"],
                            "section": o["section"]})
    return out


def describe(changes: list[dict], limit: int = 12) -> str:
    """The changed lines in a few words each (for the orchestrator's prompt): "criteria min-room-width 2.5 m -> 2.75 m"."""
    words = []
    for c in changes[:limit]:
        what = f"{c['file']} {c['id']}"
        if c["change"] == "number":
            a = ", ".join(DF.BOLD_RE.findall(DF.split_title(c["before"] or "")[1]))
            b = ", ".join(DF.BOLD_RE.findall(DF.split_title(c["after"] or "")[1]))
            words.append(f"{what} {a} -> {b}")
        elif c["change"] == "text":
            words.append(f"{what} reworded")
        else:
            words.append(f"{what} {c['change']}")
    if len(changes) > limit:
        words.append(f"and {len(changes) - limit} more")
    return "; ".join(words)


def apply_changes(p, changes: list[dict]) -> dict:
    """Apply changed lines (`diff_lines` entries, for example a brief job's) onto the current brief, line by line by id:
    tick, numbers and text, added lines under their heading, removed lines. A line whose current sentence differs from
    the change's starting sentence (`before`) is not applied and is listed as a conflict, with `why`. The files replaced
    go to brief/.history/<time>/. Refused while an orchestrator turn runs. Returns {applied, conflicts}."""
    if not isinstance(changes, list) or not all(isinstance(c, dict) for c in changes):
        raise BriefError("changes must be a list of changed lines")
    _not_busy(p)
    groups: dict = {}
    for c in changes:
        if c.get("file") not in FILES or not c.get("id") or c.get("change") not in (
                "ticked", "unticked", "number", "text", "added", "removed"):
            raise BriefError(f"not a changed line: {c}")
        groups.setdefault((c["file"], c["id"]), []).append(c)
    applied, conflicts = [], []
    with FILES_LOCK:
        texts = {f: BF._read(_path(p, f)) for f in {k[0] for k in groups}}
        for (f, iid), cs in groups.items():
            lines = BF._lines(texts[f])
            eol = "\r\n" if "\r\n" in texts[f] else "\n"
            kinds = {c["change"] for c in cs}
            try:
                i, lm = BF._find(lines, iid)
            except BF.BriefError:
                i, lm = None, None
            why = None
            if "added" in kinds:
                if lm is not None:
                    why = "a line with this id is in the brief already"
                else:
                    c = next(x for x in cs if x["change"] == "added")
                    text = BF._check_words(c.get("after") or "", "the new line")
                    nid = iid if BF.ID_RE.match(iid) else BF.new_id(text, BF._taken_ids(brief_dir(p)))   # "line N": no id yet
                    lines = _insert(lines, f"- [{'x' if c.get('ticked', True) else ' '}] {text} <!-- id: {nid} -->{eol}",
                                    c.get("section"), eol, f, strict=False)
            elif lm is None:
                why = "the line is no longer in the brief"
            elif lm.group("text").strip() != (cs[0].get("before") or ""):
                why = "the line was changed since the job started"
            elif "removed" in kinds:
                del lines[i]
            else:
                raw = lines[i]
                tc = next((x for x in cs if x["change"] in ("number", "text")), None)
                if tc is not None:
                    new_text = BF._check_words(tc.get("after") or "", "the new sentence")
                    raw = raw[:lm.start("text")] + new_text + raw[lm.end("text"):]
                kc = next((x for x in cs if x["change"] in ("ticked", "unticked")), None)
                if kc is not None:
                    raw = raw[:3] + ("x" if kc["change"] == "ticked" else " ") + raw[4:]
                lines[i] = raw
            if why:
                conflicts += [dict(c, why=why) for c in cs]
            else:
                texts[f] = "".join(lines)
                applied += cs
        changed = [f for f in texts if texts[f] != BF._read(brief_dir(p) / f"{f}.md")]
        kept = _backup(p, [f"{f}.md" for f in changed]) if changed else None
        for f in changed:
            BF._write(brief_dir(p) / f"{f}.md", texts[f])
    return {"applied": applied, "conflicts": conflicts, "kept": str(kept) if kept else None}


# ------------------------------------------------------------------------------------------------------- routes --

def _brief_read(query, body):
    from . import chat as CH
    from .project import body_project
    body = body or {}
    from . import standard as SD
    from . import criteria_checks as CC
    p = body_project(body)
    SD.follow(p)                     # the files that follow the standard move to its current version (IN75; not in a turn)
    CC.sync(p)                       # IN108, IN109: a criteria change from anywhere (chat, job, by hand) is stamped once
    now = f"{stamp(p)}.{SD.rev(p)}.{CC.rev(p)}"  # the page's stamp: the files, the standard's record and notices, the checks
    if body.get("stamp") and body["stamp"] == now:
        return 200, {"same": True, "stamp": body["stamp"]}
    busy = CH.busy(p)
    out = read(p, normalise=not busy)
    out["chat_running"] = busy
    out["standard"] = SD.state(p)
    out["checks"] = CC.view(p)       # IN108: what enforces each criteria line, the checks written, the stamp of a change
    out["stamp"] = f"{out['stamp']}.{SD.rev(p)}.{CC.rev(p)}"
    return 200, out


def _brief_take_over(query, body):
    """Take the standard's current file over for one file of the project (IN75); the project's version is kept."""
    from . import standard as SD
    from .project import body_project
    body = body or {}
    p = body_project(body)
    done = SD.take_over(p, body.get("file"))
    from . import criteria_checks as CC
    CC.sync(p)
    out = read(p)
    out["standard"] = SD.state(p)
    out["stamp"] = f"{out['stamp']}.{SD.rev(p)}"
    return 200, {"done": done, "brief": out}


def _brief_edit(query, body):
    from .project import body_project
    body = body or {}
    p = body_project(body)
    _not_busy(p)
    op, f = body.get("op"), body.get("file")
    added = False
    if body.get("add") is True and op in ("tick", "bold") and f == "criteria":
        # a card of the chat for a check the project can add: the line is added first when the file does not hold it
        # (switched on by its own card, off under a card that sets its number)
        from stc.floorplan import extra_checks as EX
        from . import criteria_text as CT
        if EX.known(body.get("id")) and not CT.has_line(BF._read(_path(p, f)), body["id"]):
            add_check(p, body["id"], bool(body.get("ticked")) if op == "tick" else False)
            added = True
    if op == "tick" and added:
        done = {"file": f, "id": body["id"], "ticked": bool(body.get("ticked")), "added": True}
    elif op == "tick":
        done = set_tick(p, f, body.get("id"), bool(body.get("ticked")))
    elif op == "bold":
        done = set_bold(p, f, body.get("id"), body.get("index"), body.get("value"))
    elif op == "text":
        done = set_text(p, f, body.get("id"), body.get("text"), title=body.get("title"))
    elif op == "add":
        done = add_line(p, f, body.get("text"), section=body.get("section"), ticked=body.get("ticked", True) is not False,
                        title=body.get("title"))
    elif op == "remove":
        done = remove_line(p, f, body.get("id"))
    elif op == "cell":          # one cell of the table Room types (a card of the chat sets it, `changecmd`)
        done = set_cell(p, body.get("row"), body.get("column"), body.get("apartment"), body.get("value"))
    elif op == "add_check":     # the line of a check a project can add, by its id
        done = add_check(p, body.get("id"), body.get("ticked", True) is not False)
    else:
        raise BriefError(f"unknown op {op!r} (tick, bold, text, add, remove, cell, add_check)")
    # IN109, IN112 (H343): a criteria change in any step stamps the brief, re-runs the archive check at once and starts
    # the check job of a line "not checked yet" (IN108); no step locks the criteria
    from . import criteria_checks as CC
    stamped = CC.sync(p)
    return 200, {"done": done, "brief": read(p), "criteria_state": stamped}


def _brief_reset(query, body):
    from .project import body_project
    body = body or {}
    p = body_project(body)
    _not_busy(p)
    files = body.get("files")
    if files is not None and not isinstance(files, list):
        raise BriefError("files must be a list of design file names")
    done = reset(p, files)
    from . import criteria_checks as CC
    CC.sync(p)
    return 200, {"done": done, "brief": read(p)}


ROUTES = {("POST", PREFIX + "brief_read"): _brief_read,
          ("POST", PREFIX + "brief_edit"): _brief_edit,
          ("POST", PREFIX + "brief_reset"): _brief_reset,
          ("POST", PREFIX + "brief_take_over"): _brief_take_over}
