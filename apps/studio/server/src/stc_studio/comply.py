"""The design in use judged against rules the studio agent read in a document (the desk verb `comply`), and what a
change of the criteria would mean for it (the count on a criteria card of `changecmd.py`).

Nothing here invents a check and nothing here changes the project. A rule of a document is mapped by the agent to one
line of the project's `brief/criteria.md` (the criteria the studio's own checks read), or it is said to have no check.
Each mapped rule is judged by the existing checks (`stc.floorplan.compliance.Judge`) on the stored facts of every
interior in use (`candidates.stored_facts`: nothing is measured, no model runs), under the project's criteria with that
one line switched on and, when the rule names a number, set to it. The edit is made on the text in memory
(`edited`); the files of the project are only read.

    {"document": "U3" | "<name>", "rules": [
        {"rule": "3.2", "source": "<the rule in a few words>", "criterion": "max-elongation", "value": "2.0", "number": 1},
        {"rule": "2.1", "source": "...", "criterion": "min-room-area"},
        {"rule": "5.1", "source": "...", "criterion": null, "why": "<what the studio has no check for>"}]}

A rule may also set several numbers of its line at once (`"values": ["35", "42.5", ...]`, the line's numbers in bold in
their order) or cells of the table Room types the line reads (`"cells": [{row, column, apartment, value}]`, as a room
type card names them): the regulation documents the studio holds use both (`regulations.py`). A line of
`stc.floorplan.extra_checks` the project does not hold yet is judged as it would stand once added.

`report` answers the card stored with the turn (`type: "compliance"`, `chat._take_comply`): per rule {rule, source,
criterion, name, limit, project {on, value}, differs, checkable, why, pass, fail, unknown, failing [{apartment, design,
floor, words, rooms [{room (the plan's letter), name, measured, limit, unit, words}]}]}, the apartments checked and left
out, and `all`: the apartments that pass every checkable rule (`not_measured`: the ones without stored facts, by id).
The measured numbers are the checks' own (their FAIL lines); a passing apartment carries no number.

`count` is what one or several criteria changes mean: how many interiors in use comply now and would comply after (the
whole verdict of the studio's check, `outcome == "complies"`), and for a group how many archive interiors comply after
(`candidates.own_shape`, the count the step bar shows after a change; about 3 s for criteria not seen before, kept per
home afterwards, so it is counted once for a group and not per card).
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from . import project as PJ

FORMAT = "stc-studio-compliance@1"
MAX_RULES = 40
MAX_RULE = 40            # a rule's number or passage ("3.2", "Section 4, second paragraph")
MAX_SOURCE = 200         # the agent's paraphrase of the rule
SOURCE_SLACK = 40        # "at most about 200": up to this many more are taken, beyond it the file is refused
MAX_DOCUMENT = 120
MAX_WHY = 240
MAX_FAILING_WORDS = 400
QUOTED = re.compile(r"'([^'\s])'")
VALUE_NEEDS = re.compile(r"room '(?P<room>[^'\s])' \((?P<type>[^)]*)\): value (?P<v>-?[\d.]+), needs (?P<n>-?[\d.]+)")
MAX_AREA = re.compile(r"^(?P<room>\S) (?P<type>.+?) (?P<v>[\d.]+) m2 > (?P<n>[\d.]+) m2")
HALL_FLOOR = re.compile(r"'(?P<room>[^'\s])' has (?P<v>[\d.]+) m² of floor per door.*?at most (?P<n>[\d.]+) m²")
BELOW_AREA = re.compile(r"'(?P<room>[^'\s])' (?P<v>[\d.]+) m² is below (?P<n>[\d.]+) m²")
BELOW_WIDTH = re.compile(r"'(?P<room>[^'\s])' is (?P<v>[\d.]+) m wide, below (?P<n>[\d.]+) m")
# what the checks' "value X, needs Y" counts in, where it is not the line's own unit: R7 counts the outside wall in grid
# steps (the criteria line gives metres)
GRID_RULES = ("R7",)
UNITS = {"R6": "times", "R4'": "corners", "R7": "m", "MAXAREA": "m²", "HALLD": "m²", "R2": "m²", "R3": "m", "D1a": "points"}


class ComplyError(ValueError):
    pass


def _clean(v, n: int) -> str:
    return " ".join(str(v).split())[:n] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ""


def _n(v) -> str:
    return f"{v:g}" if isinstance(v, float) else str(v)


# --------------------------------------------------------------------------------------------------- the source --

def document_name(p, raw) -> str:
    """The name of the document a rule comes from: the name of the upload `U<n>` when `raw` is its id, else `raw` in
    one line."""
    name = _clean(raw, MAX_DOCUMENT)
    if not name:
        return ""
    try:
        from . import uploads as UP
        if UP.ID_RE.match(name):
            return _clean(UP.get(p, name).get("name"), MAX_DOCUMENT) or name
    except Exception:   # noqa: BLE001  (an id that is no upload stays as it was written)
        pass
    return name


def source_of(p, raw, document=None, what: str = "source") -> tuple[dict | None, str | None]:
    """The source of a change or a rule, checked: ({document, rule, words}, None) or (None, the problem). `raw`:
    {document, rule, words}; `document` the file's own document, taken when `raw` names none."""
    if not isinstance(raw, dict):
        return None, f"{what} must be {{document, rule, words}}: the document's name or upload id, the rule's number or passage, and the rule in a few words"
    doc = document_name(p, raw.get("document") if raw.get("document") is not None else document)
    if not doc:
        return None, f"{what}: name the document the rule comes from (document: its upload id such as U3, or its name)"
    words = " ".join(str(raw.get("words") or "").split())
    if not words:
        return None, f"{what}: say in a few words what the rule asks (words)"
    if len(words) > MAX_SOURCE + SOURCE_SLACK:
        return None, f"{what}: words is a short paraphrase of the rule, at most {MAX_SOURCE} characters (it has {len(words)})"
    return {"document": doc, "rule": _clean(raw.get("rule"), MAX_RULE) or None, "words": words}, None


# ------------------------------------------------------------------------------------------- the criteria lines --

def criteria_text(p) -> str:
    f = Path(p) / "brief" / "criteria.md"
    return f.read_bytes().decode("utf-8", errors="replace") if f.is_file() else ""


def edited(text: str, edits: list[dict]) -> str:
    """`text` (a criteria.md) with the edits made in memory, as the brief's own switches write them (`brieffiles.set_tick`,
    `set_bold`): [{id, on: bool} | {id, value: "<the bold piece>", index: k from 0}], a line may carry both; also
    [{cell: {row, column, apartment, value}}] (one cell of the table Room types) and [{id, on, add: True}] (the line of
    a check the project can add, `criteria_text`)."""
    from stc.floorplan import designfiles as DF
    from . import brieffiles as BF
    from . import criteria_text as CT
    for e in edits:
        if e.get("cell") is not None:           # one cell of the table Room types: {cell: {row, column, apartment, value}}
            c = e["cell"]
            try:
                text = CT.cell_edited(text, c.get("row"), c.get("column"), c.get("apartment"), c.get("value"))[0]
            except CT.CellError as err:
                raise ComplyError(str(err)) from None
            continue
        if e.get("add") and not CT.has_line(text, e.get("id")):     # a check's line the project does not hold yet
            try:
                text = CT.check_added(text, e.get("id"), e.get("on") is True)
            except CT.CellError as err:
                raise ComplyError(str(err)) from None
            if e.get("value") is None:
                continue
            e = {k: v for k, v in e.items() if k != "on"}
        lines = BF._lines(text)
        try:
            i, lm = BF._find(lines, e["id"])
        except BF.BriefError as err:
            raise ComplyError(str(err)) from None
        raw = lines[i]
        if e.get("value") is not None:
            t0 = lm.start("text")
            spans = DF.number_spans(lm.group("text"))
            k = e.get("index", 0)
            if not isinstance(k, int) or not 0 <= k < len(spans):
                raise ComplyError(f"line {e['id']!r} has {len(spans)} numbers in bold, no number {k + 1 if isinstance(k, int) else k!r}")
            raw = raw[:t0 + spans[k][0]] + str(e["value"]) + raw[t0 + spans[k][1]:]
        if e.get("on") is not None:
            raw = raw[:3] + ("x" if e["on"] else " ") + raw[4:]
        lines[i] = raw
        text = "".join(lines)
    return text


def files_of(p, text: str | None = None) -> dict:
    """The project's four files as the checks read them (`candidates.files_of`), the criteria read from `text` when it
    is given (an edited copy of the project's criteria.md)."""
    from stc.floorplan import designfiles as DF
    from . import candidates as C
    from . import criteria_checks as CK
    if text is None:
        return C.files_of(p)
    files = dict(DF.load(Path(p) / "brief"))
    files["criteria"] = DF.parse(text.replace("\r\n", "\n"), "criteria")
    return CK.annotate(p, files)


def line_of(files: dict, cid) -> dict | None:
    return next((x for x in files.get("criteria") or [] if x.get("id") == cid), None) if isinstance(cid, str) else None


def name_of(x: dict) -> str:
    return " ".join(str(x.get("title") or x.get("id")).split()).rstrip(".")[:80]


def check_state(x: dict) -> tuple[bool, str | None]:
    """(a check of the studio reads this line as it stands, else why not): the tools' own check or an approved project
    check (`linestate.line_state`)."""
    from stc.floorplan import linestate as LS
    st = LS.line_state(x)
    return st.get("state") != "none", st.get("why")


def with_unit(new: str, old: str) -> str:
    """`new` with the unit `old` carries when `new` is a bare number ("1.875" beside "1.25 m" is "1.875 m")."""
    m = re.match(r"^\s*[-+−]?\d+(?:[.,]\d+)?\s*([^\d\s.,].*)$", old or "")
    if m and re.match(r"^\s*[-+−]?\d+(?:[.,]\d+)?\s*$", new):
        return f"{new.strip()} {m.group(1).strip()}"
    return new


def value_of(x: dict, value, number=1) -> tuple[dict | None, str | None]:
    """A new number for line `x`, checked as the criteria card checks it: ({value (with the line's unit), index, old},
    None) or (None, the problem)."""
    name = name_of(x)
    bold = list(x.get("bold") or [])
    if not bold:
        table = " (its sizes stand in the table Room types, which a rule cannot set here)" if x.get("room_types") is not None else ""
        return None, f"\"{name}\" has no number to set{table}"
    if isinstance(number, bool) or not isinstance(number, int) or not 1 <= number <= len(bold):
        return None, f"\"{name}\" has {len(bold)} number(s) in bold; number must be 1 to {len(bold)}, got {number!r}"
    ok = isinstance(value, (int, float)) and not isinstance(value, bool) and value == value and abs(value) != float("inf")
    new = _n(value) if ok else " ".join(value.split()) if isinstance(value, str) else ""
    if not new or len(new) > 40 or "*" in new:
        return None, "value must be the new number as the line writes it (for example \"9\" or \"1.5 m\")"
    if not any(ch.isdigit() for ch in new):
        return None, f"value must hold a number, as the line's {bold[number - 1]!r} does"
    return {"value": with_unit(new, bold[number - 1]), "index": number - 1, "old": bold[number - 1]}, None


# ----------------------------------------------------------------------------------------- the interiors in use --

def stamp(p) -> str:
    """A short hash of what a compliance table was judged on: the criteria's text, the floor plan in use and the
    interior in use of each apartment. Another stamp: the table is of an earlier state (`stale_line`)."""
    p = Path(p)
    sid = PJ.current(p)
    acc = PJ.accepted_of(p, sid) if sid else {}
    return hashlib.sha256(json.dumps([criteria_text(p), sid, sorted(acc.items())], ensure_ascii=False).encode("utf-8")).hexdigest()[:16]


def stale_line(p, card: dict | None) -> str | None:
    """The sentence for the agent's prompt when the newest compliance table `card` of the conversation was judged on
    criteria or interiors that have changed since, else None."""
    if not isinstance(card, dict) or not card.get("stamp") or card["stamp"] == stamp(p):
        return None
    again = f"`python ../desk-tools/studio.py comply {card['file']}`" if card.get("file") else "the desk verb `comply` with the same rules"
    return (f"The criteria or the interiors in use changed since the compliance table of \"{card.get('document')}\": {again} "
            "judges the design as it is now")


def in_use(p, sid: str | None = None) -> dict:
    """The floor plan in use (or floor plan `sid`) and its apartments with the interior in use of each: {subdivision,
    building, apartments [{apartment, floor, design | None, brief, plan, why (no interior, or it cannot be read)}]}."""
    from . import jobs as J
    from . import queue as Q
    p = Path(p)
    sid = sid or PJ.current(p)
    out = {"subdivision": sid, "building": None, "apartments": []}
    if not sid:
        return out
    try:
        doc = PJ.load(p)
        ref = next((s for s in doc.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)
        out["building"] = PJ.version_of(ref) if ref else None
    except Exception:   # noqa: BLE001  (the building's name is only said, never needed)
        pass
    acc = PJ.accepted_of(p, sid)
    for a in PJ.apartments(p, sid):
        row = {"apartment": a["id"], "floor": a.get("floor"), "design": acc.get(a["id"]), "brief": None, "plan": None, "why": None}
        if not row["design"]:
            row["why"] = "no interior in use"
        else:
            try:
                jid, apt, k = J.parse_proposal(row["design"])
                row["plan"] = Q.load(J.job_dir(p, jid) / "result" / "plans" / apt / f"{k}.layout.json")
                row["brief"] = J.plan_brief(p, row["design"])
            except Exception:   # noqa: BLE001
                pass
            if not isinstance(row["plan"], dict) or not isinstance(row["brief"], dict):
                row["plan"] = row["brief"] = None
                row["why"] = "its interior cannot be read"
        out["apartments"].append(row)
    return out


def verdicts(p, rows: list[dict], files: dict) -> dict:
    """{apartment: the check's verdict of its interior in use under `files` from the stored facts (`Judge.judge`), or
    None (no interior, or no stored facts: not measured)}."""
    from stc.floorplan import compliance as CO
    from . import candidates as C
    zones = C.zones_of()
    ik = C._inputs_key(files, zones)
    jd = CO.Judge(files)
    out = {}
    for r in rows:
        v = None
        if r.get("plan") is not None:
            f = C.stored_facts(p, r["brief"], r["plan"], ik)
            if f is not None:
                v = jd.judge(f)
                # the checker's letters of the rooms beside the plan's own (`rooms_of` names rooms by the plan's)
                v = None if v.get("outcome") == "not_checked" else dict(v, letters=f.get("letters") or {})
        out[r["apartment"]] = v
    return out


MISSING_ROOM = re.compile(r"a (?P<name>[^()]+?) is missing \(the table Room types")
ZONE_COUNT = re.compile(r"(?P<v>\d+) (?P<name>.+?) zone\(s\) where the table asks for (?:at least )?(?P<lo>\d+)(?: to (?P<hi>\d+))?")
AREA_LIMIT = re.compile(r"(?P<v>[\d.]+) m² (?:\([^()]*\) )?is (?:above|below) (?P<n>[\d.]+) m²")


def line_counts(why: str) -> list[dict]:
    """What a failed line says of the whole apartment, read from the check's own words where they carry numbers: a
    room of the programme that is missing ("a WC is missing"), a zone type the plan has too few or too many of ("0
    loggia zone(s) where the table asks for 1"), each as {name, measured, limit, unit: "count"}; an area of the whole
    apartment against its limit ("living area 111.87 m² is above 105 m²") as {name: None, measured, limit, unit: "m²"}.
    [] when the words name none."""
    out = []
    for part in re.split(r"; (?:zones: )?", str(why or "")):
        m = MISSING_ROOM.search(part)
        if m:
            out.append({"name": m.group("name"), "measured": 0, "limit": 1, "unit": "count"})
            continue
        m = ZONE_COUNT.search(part)
        if m:
            n, lo, hi = int(m.group("v")), int(m.group("lo")), m.group("hi")
            name = m.group("name")
            out.append({"name": name[:1].upper() + name[1:], "measured": n, "limit": lo if n < lo else int(hi or lo), "unit": "count"})
            continue
        m = AREA_LIMIT.search(part)
        if m:
            out.append({"name": None, "measured": _num(m.group("v")), "limit": _num(m.group("n")), "unit": "m²"})
    return out


def failing_in_use(p, sid: str | None = None, only=None) -> dict:
    """2026-12-20, the always-on mark: {apartment: {design, reasons}} for every apartment of floor plan `sid` (default:
    the one in use; `only`: these apartments) whose interior in use fails the project's criteria as they stand now, by
    the stored facts (`verdicts`: nothing is measured; an interior without stored facts is not listed, as in
    `fill.not_complying`). `reasons`: one entry for each room a failed line names, or one for the line itself:
    [{criterion (the line's id, or the sentence of a check that is no line), title, title_code, room (the plan's
    letter, or None), name, measured, limit, unit, words}], in the shape of a compliance table's failing rooms
    (`report`), so the page words them the same way; where a line names no room its own numbers are read from its
    words (`line_counts`: a missing room or zone with the unit "count", an area of the whole apartment). The furniture line is left out where the furniture itself does not
    fail (it is not met whenever another line fails)."""
    from . import candidates as C
    from . import texts as T
    rows = [r for r in in_use(p, sid)["apartments"] if r.get("design") and r.get("plan") is not None and (only is None or r["apartment"] in only)]
    if not rows:
        return {}
    files = C.files_of(p)
    titles = C.titles_of(files)
    out = {}
    vs = verdicts(p, rows, files)
    for r in rows:
        v = vs.get(r["apartment"])
        if v is None or v.get("outcome") != "fails":
            continue
        keys = C._failing_keys(v)
        ids = C.near_lines(keys, v) or keys[:1]
        reasons = []
        for cid in ids:
            head = T.beside({"criterion": cid, "title": C._title_coded(cid, titles)}, "title")
            rv = rule_verdict(cid, v, r["plan"]) if cid not in C.CHECK_WORDS else {"state": "fail", "words": None, "rooms": []}
            if rv.get("state") != "fail":
                continue
            if rv["rooms"]:
                reasons += [dict(head, **{k: x.get(k) for k in ("room", "name", "measured", "limit", "unit", "words")}) for x in rv["rooms"]]
            elif rv.get("measured") is None and line_counts(rv.get("words")):
                reasons += [dict(head, room=None, words=rv.get("words"), **x) for x in line_counts(rv.get("words"))]
            else:
                reasons.append(dict(head, room=None, name=None, measured=rv.get("measured"), limit=rv.get("limit"), unit=rv.get("unit"),
                                    words=rv.get("words")))
        for x in reasons:           # the check's own words with their codes, for a tag that shows them
            x["words_codes"] = words_codes(x.get("words"))
        if not reasons:
            reasons = [dict(T.beside({"criterion": "does not comply", "title": C._title_coded("does not comply", titles)}, "title"),
                            room=None, name=None, measured=None, limit=None, unit=None, words=None, words_codes=[])]
        out[r["apartment"]] = {"design": r["design"], "reasons": reasons}
    return out


_SCORE = r"-?\d+(?:\.\d+)?"
# this module's own words of the furniture line (`rule_verdict`), named by their pattern: they are cut and joined on
# their way into a record
OWN_WORDS = [(re.compile(rf"furniture score (?P<score>{_SCORE}) against at least (?P<limit>{_SCORE})"), "comply.words.furniture.limit"),
             (re.compile(rf"furniture score (?P<score>{_SCORE})"), "comply.words.furniture")]


def words_codes(words) -> list:
    """[{text, code, params}] of a failing apartment's `words` (the check's own words of the failed line, or this
    module's), for a page that shows them in another language: `stc.text.checkwords.fail_words` (the status line's
    parts, each with its code: a room that is missing, a zone counted wrong, the living area against its limit, a plan
    without a zone), else this module's furniture words. Words without a code: the one message, `code` None (the page
    shows the English). [] for no words."""
    from stc.text import checkwords as CW
    from . import texts as T
    out = CW.fail_words(words)
    if len(out) == 1 and out[0]["code"] is None:
        return [T.message_of(T.matched(words, OWN_WORDS))]
    if len(out) > 1 and out[-1]["code"] is None and len(str(words)) >= MAX_FAILING_WORDS and all(m["code"] for m in out[:-1]):
        return out[:-1]         # the words were cut at their greatest length: the parts that are whole
    return out


# the reasons of a run of Apartments that left an apartment empty (`fill`: its log keeps the words), named by pattern
FILL_REASONS = [
    (re.compile(r"no interior of this shape in the archive"), "fill.reason.none"),
    (re.compile(r"(?P<left>\d+) interiors of this shape in the archive, none complies on its own shape under the project's files"), "fill.reason.own_fails"),
    (re.compile(r"(?P<k>\d+) of (?P<n>\d+) interiors of this shape checked, none complies; (?P<nc>\d+) could not be checked"), "fill.reason.none_complies.unchecked"),
    (re.compile(r"(?P<n>\d+) interiors of this shape, none complies"), "fill.reason.none_complies"),
    (re.compile(r"(?P<left>\d+) more do not comply on their own shape and were not tried"), "fill.reason.left"),
    (re.compile(r"(?P<n>\d+) complying interiors?, none could be laid onto the building for the structural engine"), "fill.reason.not_laid"),
    (re.compile(r"the engine chose no interior"), "fill.reason.not_chosen"),
    (re.compile(r"the engine chose (?P<cid>\S+), which is not among the apartment's candidates"), "fill.reason.not_candidate"),
    # what the layout generator, asked last, could not do (`generator`)
    (re.compile(r"the layout generator does not answer at (?P<url>\S+); the run went on without it"), "generator.why.no_answer"),
    (re.compile(r"the layout generator cannot generate now \(model (?P<state>.+)\); the run went on without it"), "generator.why.model"),
    (re.compile(r"the layout generator gave no layout with the right rooms in (?P<n>\d+) tr(?:y|ies)"), "generator.why.no_layout"),
]
LEFT_WORDS = [(re.compile(r"no interior in use"), "comply.left.no_interior"), (re.compile(r"its interior cannot be read"), "comply.left.unreadable")]
# why a rule with a line is not checked (`report`): the frame, and inside it the tools' own reason where it has a code
RULE_WHY = [(re.compile(r"the Design Studio has no check that reads this line: (?P<why>.+)", re.S), "comply.why.no_check"),
            (re.compile(r"the rule's numbers could not be set: (?P<why>.+)", re.S), "comply.why.numbers")]
# a limit made of cells of the table Room types (`_many`, `criteria_text.cell_words` and `shown`), one cell
_CELL = re.compile(r"(?P<row>[^,;]+), (?P<column>number|minimum area|minimum width|maximum area|may be drawn)"
                   r"(?: in (?:(?P<every>every apartment)|(?P<n>[1-5]) room apartments))? (?P<value>[^;]+)")
CELL_WORDS = ("yes", "no", "not set", "none", "any", "0-1", "1+")
# what the numbers in bold of a criteria line are, said after the line's name in a compliance table ("Bathrooms off the
# hall: from 2 rooms on"; the line's own sentence, `criteria.md` and `extra_checks.CHECKS`): {the line: (the code of all
# its numbers together, the units they carry, one code per number for a rule that sets one of several)}. A code names
# them `a`, `b`, ... in their order.
SETTINGS = {
    "programme-rooms": ("programme", "", None), "max-hall-width": ("hall_width", "m", None), "short-hall": ("hall_per_door", "m²", None),
    "max-corners": ("corners", "", None), "max-elongation": ("elongation", "", None), "no-wall-jog": ("wall_jog", "m", None),
    "window-habitable": ("window", "m", None), "open-kitchen-contact": ("open_kitchen", "m", (None, None)), "reach-through-circulation": ("reach", "m", None),
    "entrance-into-hall": ("from_rooms", "", None), "sanitary-rooms-off-the-hall": ("from_rooms", "", None),
    "sleeping-rooms-off-the-hall": ("sleeping", "", None), "entrance-on-door-wall": ("entrance", "m", (None, None)),
    "interior-door-form": ("door", "m", None), "one-door-per-room": ("one_way_in", "", None), "opening-width": ("width", "m", None),
    "wall-beside-opening": ("wall_beside", "m", None), "free-wall-passage": ("width", "m", None), "furniture-quality-threshold": ("score", "", None),
    "furniture-min-score": ("score", "", None), "apartment-living-area": ("living", "m²", ("living.min",) + ("living.max",) * 5),
    "loggia-largest-area": ("loggia", "m²", ("loggia.small", "loggia.large")),
}
_SETTING = re.compile(r"(?P<n>\d+(?:[.,]\d+)?)\s*(?P<u>.*?)")


def _runs(text: str, one) -> list | None:
    """The parts of `text` joined with "; ", each read by `one` (a part with its code, or None): the whole, else from
    the left the shortest run of pieces `one` reads. None when a piece is left without."""
    pieces, out, i = str(text).split("; "), [], 0
    while i < len(pieces):
        for j in range(i + 1, len(pieces) + 1):
            got = one("; ".join(pieces[i:j]))
            if got is not None:
                out.append(got)
                i = j
                break
        else:
            return None
    return out


def _named(text: str, table):
    """`text` with the code of the row of `table` that reads it, or None."""
    from stc import text as TX
    from . import texts as T
    got = T.matched(text, table)
    return got if isinstance(got, TX.Coded) and got.code is not None else None


def left_codes(why) -> dict:
    """{why_codes, reason_codes} of why an apartment is left out of a compliance table (`report`: "no interior in
    use", "its interior cannot be read", with the last run's reason after a colon). `why_codes`: the whole words, part
    by part as "; " joins them; `reason_codes`: what stands after "no interior in use: " alone (a page that leaves the
    head out). Each a list of {text, code, params}, [] where a part has no code."""
    from . import texts as T
    none = {"why_codes": [], "reason_codes": []}
    if not isinstance(why, str) or not why:
        return none
    head, sep, rest = why.partition(": ")
    first = _named(head, LEFT_WORDS)
    if first is None:
        return none
    if not sep:
        return {"why_codes": [T.message_of(first)], "reason_codes": [T.message_of(first)] if first.code == "comply.left.unreadable" else []}
    reasons = _runs(rest, lambda x: _named(x, FILL_REASONS))
    if not reasons:
        return none
    whole = T.soft(f"{head}: {reasons[0]}", "comply.left.reason", why=T.message_of(first), reason=T.message_of(reasons[0]))
    return {"why_codes": [T.message_of(whole), *(T.message_of(x) for x in reasons[1:])], "reason_codes": [T.message_of(x) for x in reasons]}


def _rule_why(r: dict) -> dict:
    """{why, why_code} of a rule as its card is served: a rule that names a line in the words a page shows
    (`checkwords.shown`; a card written before the public name stood in the frame gets it here), its code read from
    the words as they were written; a rule without a line keeps the agent's own words, without a code, or has the code
    of the regulation the studio holds (`regulations.words_codes`)."""
    from stc.text import checkwords as CW
    from . import regulations as RG
    why = r.get("why")
    if not r.get("criterion") or not isinstance(why, str):
        return {"why_code": next(iter(RG.words_codes(why)), None)}
    if why.startswith("the studio has no check that reads this line"):
        why = "the Design Studio" + why[len("the studio"):]
    said = CW.shown(why)
    code = rule_why_code(why)
    return {"why": said, "why_code": dict(code, text=said) if code else None}


def rule_why_code(why) -> dict | None:
    """{text, code, params} of why a rule that names a line is not checked: the report's own frame around the tools'
    reason ("the Design Studio has no check that reads this line: no tool knows this line (...)"), the reason inside by its
    own code where it has one (`stc.text.checkwords`), else as written. `code` None for other words (the agent's)."""
    from stc.text import checkwords as CW
    from . import texts as T
    if not isinstance(why, str) or not why:
        return None
    for rx, code in RULE_WHY:
        m = rx.fullmatch(why)
        if m is None:
            continue
        inner = T.message_of(CW.line_why(m.group("why")))
        got = T.soft(why, code, why=inner if inner and inner["code"] else m.group("why"))
        return T.message_of(got)
    return T.message_of(why)


def limit_codes(limit) -> list:
    """[{text, code, params}] of a rule's limit that is made of cells of the table Room types ("Loggia, number in every
    apartment 1; Storage room, may be drawn yes"), a cell a part, joined with "; ". [] for any other limit (the numbers
    of a line, as the line writes them)."""
    from . import texts as T
    if not isinstance(limit, str) or not limit:
        return []
    out = []
    for part in limit.split("; "):
        m = _CELL.fullmatch(part)
        if m is None:
            return []
        word = m.group("value") in CELL_WORDS
        code = "comply.limit.cell" + (".every" if m.group("every") else ".apt" if m.group("n") else "") + (".word" if word else "")
        params = {"row": m.group("row"), "column": m.group("column"), "value": m.group("value"), **({"n": int(m.group("n"))} if m.group("n") else {})}
        got = T.message_of(T.soft(part, code, params))
        if got["code"] is None:
            return []
        out.append(got)
    return out


def setting_codes(r: dict) -> list:
    """[{text, code, params}] of what a rule's `limit` means when it is the numbers of its criteria line, one message
    whose `text` is the English a page shows ("at least 90 points"), or [] for a limit nothing is known of (a line of the
    project's own, a line under another title, a number with another unit). A rule that sets one of several numbers of a
    line says which in `limit_number` (from 1; a table before 2026-12-22 does not, and shows the number alone). The
    record keeps `limit` as the line writes it: that is what the agent reads."""
    from stc import text as TX
    from . import texts as T
    spec, limit = SETTINGS.get(r.get("criterion")), r.get("limit")
    if spec is None or not isinstance(limit, str) or r.get("zone") or not isinstance(T.matched_line(str(r.get("name")), r["criterion"]), T.Coded):
        return []
    code, unit, each = spec
    values = []
    for x in limit.split(", "):
        m = _SETTING.fullmatch(x.strip())
        if m is None or m.group("u").replace("m2", "m²") != unit:
            return []
        values.append(TX._read_value(m.group("n").replace(",", ".")))
    params = dict(zip("abcdef", values))
    if set(params) != TX.slots(TX.own("en")["comply.setting." + code]):
        k = r.get("limit_number")
        one = each[k - 1] if len(values) == 1 and isinstance(k, int) and each and 1 <= k <= len(each) else None
        if one is None:
            return []
        code, params = one, {"a": values[0], **({"n": k - 1} if one == "living.max" else {})}
    if code == "sleeping" and values[0] == 0:
        code, params = "sleeping.all", {}
    code = "comply.setting." + code
    return [TX.message(TX.say(code, params, "en"), code, params)]


def text_codes(card: dict) -> dict:
    """A compliance record (`report`, a chat's card) with the codes of its words beside them: `words_codes` beside the
    `words` of every failing apartment (`words_codes`), a rule's `limit_codes` (a limit made of table cells, or what the
    numbers of its line mean, `setting_codes`: then their `text` is the English a page shows in the limit's place) and
    `source_codes` (the rule's own sentence, where it is of a regulation the studio holds: `regulations.source_codes`),
    `why_code` (why a rule that names a line is not checked; a rule without a line carries the agent's own words),
    and per apartment left out `why_codes` and `reason_codes` (`left_codes`). A copy, made where the card is served,
    so a stored record stays as it was written and a card of an earlier version gets its codes too."""
    from . import regulations as RG
    out = dict(card)
    out["rules"] = [dict(r, source_codes=RG.source_codes(r.get("source")), failing=[dict(f, words_codes=words_codes(f.get("words"))) if isinstance(f, dict) else f for f in r.get("failing") or []],
                         limit_codes=limit_codes(r.get("limit")) or setting_codes(r), **_rule_why(r))
                    if isinstance(r, dict) else r for r in card.get("rules") or []]
    for r in out["rules"]:      # a rule of one zone row of the table: a bare number is the line's own (its kitchens), not the zone's
        if isinstance(r, dict) and r.get("zone") and not r["limit_codes"]:
            r["limit"] = None
    ap = card.get("apartments")
    if isinstance(ap, dict) and isinstance(ap.get("left_out"), list):
        out["apartments"] = dict(ap, left_out=[dict(x, **left_codes(x.get("why"))) if isinstance(x, dict) else x for x in ap["left_out"]])
    return out


def _complies(v: dict | None) -> bool | None:
    if v is None or v.get("outcome") == "unreadable":
        return None
    return v.get("outcome") == "complies"


def archive_count(p, files: dict) -> dict | None:
    """{complies, interiors} of the archive under `files` (`candidates.own_shape`: the stored facts judged, as the step
    bar counts after a change of the criteria), or None when the archive has no stored facts."""
    from . import candidates as C
    own = C.own_shape(p, files, C.zones_of())
    cnt = own.get("counts") or {}
    if not cnt.get("interiors"):
        return None
    return {"complies": int(cnt.get("complies") or 0), "interiors": int(cnt["interiors"])}


def count(p, edits: list[dict], rows: list[dict] | None = None, archive: bool = False, group: int = 0) -> dict:
    """What the criteria `edits` (of `edited`) together mean for the design in use: {interiors (with an interior in
    use), before, after (that comply now, and would after), unknown (not measured), no_longer [apartments], newly,
    archive {complies, interiors} | None, words (the card's line)}. `archive`: also count the archive after the edits.
    `group`: the number of changes counted together (the words then say so). Never raises: what cannot be counted is
    said in `words`; `before` counts every interior measured now; `after` is None when the edits ask for a new
    measurement (a zone type newly allowed) that not every one of them has, which only a run makes."""
    out = {"interiors": 0, "before": None, "after": None, "unknown": 0, "no_longer": [], "newly": [], "archive": None, "words": ""}
    what = f"all {group} changes" if group > 1 else "this change"
    try:
        rows = in_use(p)["apartments"] if rows is None else rows
        have = [r for r in rows if r.get("design")]
        text = criteria_text(p)
        after_files = files_of(p, edited(text, edits))
        old, new = verdicts(p, have, files_of(p)), verdicts(p, have, after_files)
        ids = [r["apartment"] for r in have]
        known = [a for a in ids if _complies(old[a]) is not None and _complies(new[a]) is not None]
        out.update(interiors=len(ids), unknown=len(ids) - len(known),
                   before=sum(1 for a in known if _complies(old[a])), after=sum(1 for a in known if _complies(new[a])),
                   no_longer=[a for a in known if _complies(old[a]) and not _complies(new[a])],
                   newly=[a for a in known if _complies(new[a]) and not _complies(old[a])])
        was = [a for a in ids if _complies(old[a]) is not None]
        if not ids:
            words = "No interior is in use yet, so nothing is counted for the design."
        elif was and any(new[a] is None for a in was):
            # measured under the criteria now, not (all) under the changed ones: the change alters what a measurement
            # reads (a zone type newly allowed), so the stored facts do not serve; the next run measures every interior
            # anew. 2026-12-24: also when a few happen to have both: "4 of 4 comply now" was said of 14 measured ones
            k = len(was)
            some = bool(known)
            out.update(before=sum(1 for a in was if _complies(old[a])), after=None, no_longer=[], newly=[])
            words = (f"Interiors in use: {out['before']} of {k} comply now. What they would after {what} is counted by the next run: "
                     "the change asks for a new measurement of every interior.")
            if len(ids) > k:
                words += f" {len(ids) - k} more {'is' if len(ids) - k == 1 else 'are'} not measured."
            # with none measured both ways the archive's stored facts do not serve either: nothing to count before a run
            archive = archive and some
        elif not known:
            words = f"The {len(ids)} interiors in use have no stored measurements, so their compliance cannot be counted."
        else:
            k = len(known)
            words = f"Interiors in use: {out['before']} of {k} comply now, {out['after']} of {k} would after {what}."
            if out["unknown"]:
                words += f" {out['unknown']} more {'is' if out['unknown'] == 1 else 'are'} not measured."
    except Exception as e:   # noqa: BLE001  (a card without a count says so; it is never left out for it)
        words = f"What it means for the interiors in use could not be counted ({type(e).__name__}: {e})."[:300]
        archive = False
    if archive:
        try:
            out["archive"] = archive_count(p, after_files)
            if out["archive"]:
                words += f" Archive: {out['archive']['complies']:,} of {out['archive']['interiors']:,} interiors would comply."
            else:
                words += " The archive has no stored measurements to count."
        except Exception as e:   # noqa: BLE001
            words += f" The archive could not be counted ({type(e).__name__})."
    out["words"] = words
    return out


# ------------------------------------------------------------------------------------- one rule, one apartment --

def _rules_of(cid: str) -> list[str]:
    from stc.floorplan import tools as T
    return list((T.CRITERIA_RULES.get(cid) or ([],))[0])


def _num(s: str) -> float:
    return float(s)


def _room(plan: dict | None, letter: str, typ=None, measured=None, limit=None, unit=None, words=None) -> dict:
    from stc.floorplan import roomtypes as RT
    legend = (plan or {}).get("legend") or {}
    name = legend.get(letter) or typ
    return {"room": letter, "name": RT.SHOWN.get(name, name), "measured": measured, "limit": limit, "unit": unit,
            "words": " ".join(str(words or "").split())[:MAX_FAILING_WORDS] or None}


def rooms_of(cid: str, why: str, failures: list[str], plan: dict | None, grid_m: float | None = None, letters: dict | None = None) -> list[dict]:
    """The rooms a failed line names, read from the check's own words (`why` of the line, the FAIL lines of its rules):
    [{room (the plan's letter), name, measured, limit, unit, words}]. Numbers only where the check gives them.
    `letters`: {the checker's letter: the plan's}, for the one line whose words name rooms by the checker's letters (the
    maximum areas); the FAIL lines name them by the plan's already."""
    rules = _rules_of(cid)
    own = [s for s in failures or [] if any(s.startswith(f"FAIL {r} ") for r in rules)]
    out, seen = [], set()

    def add(letter, **kw):
        if letter not in seen:
            seen.add(letter)
            out.append(_room(plan, letter, **kw))
    for s in own:
        code = s.split()[1]
        tail = re.sub(r"^FAIL \S+( v\d+)?( \([^()]*(\([^()]*\)[^()]*)*\))?:? ?", "", s)
        m = VALUE_NEEDS.search(s)
        if m:
            k = (grid_m or 0.625) if code in GRID_RULES else 1.0
            add(m.group("room"), typ=m.group("type"), measured=round(_num(m.group("v")) * k, 4), limit=round(_num(m.group("n")) * k, 4),
                unit=UNITS.get(code), words=tail)
            continue
        m = HALL_FLOOR.search(s) or BELOW_AREA.search(s) or BELOW_WIDTH.search(s)
        if m:
            add(m.group("room"), measured=_num(m.group("v")), limit=_num(m.group("n")), unit=UNITS.get(code), words=tail)
            continue
        for letter in QUOTED.findall(tail):
            add(letter, words=tail)
    if "MAXAREA" in rules:
        for part in re.sub(r" \(room areas[^)]*\)$", "", why or "").split("; "):
            m = MAX_AREA.match(part.strip())
            if m:
                add((letters or {}).get(m.group("room"), m.group("room")), typ=m.group("type"), measured=_num(m.group("v")),
                    limit=_num(m.group("n")), unit="m²", words=f"{m.group('type')} {m.group('v')} m² against at most {m.group('n')} m²")
    if not out:
        for letter in QUOTED.findall(why or ""):
            add(letter, words=why)
    return out


def rule_verdict(cid: str, v: dict | None, plan: dict | None = None, limit=None) -> dict:
    """One line `cid` for one interior, from the check's verdict `v` under files that hold the line in force: {state:
    "pass" | "fail" | "unknown", words, rooms, measured, limit, unit}. The furniture line is not met whenever the plan
    is not valid for another reason (its gate), so it fails here only when the furniture itself fails."""
    if v is None:
        return {"state": "unknown", "words": "not measured (no stored facts for this interior)", "rooms": []}
    if v.get("outcome") == "unreadable":
        return {"state": "unknown", "words": f"the check cannot read this interior: {v.get('reason') or ''}"[:MAX_FAILING_WORDS], "rooms": []}
    hit = next((x for x in v.get("failed") or [] if x.get("id") == cid), None)
    furn = "D1a" in _rules_of(cid)
    if hit is None or (furn and not v.get("furniture_fails")):
        return {"state": "pass", "words": None, "rooms": []}
    why = " ".join(str(hit.get("why") or "").split())
    own = re.fullmatch(r"[^:(]{1,60}: not met \((.*)\)", why)      # a check of `extra_checks`: its own words say what fails
    if own:
        why = own.group(1)
    out = {"state": "fail", "words": why[:MAX_FAILING_WORDS],
           "rooms": rooms_of(cid, why, v.get("failures") or [], plan, letters=v.get("letters"))}
    if (re.fullmatch(r"[^:]{1,40}: fail", why) or "MAXAREA" in _rules_of(cid)) and out["rooms"]:     # the line's words name only its rule: the rooms say what fails
        out["words"] = "; ".join(room_words(r) for r in out["rooms"])[:MAX_FAILING_WORDS]
    if furn:
        score = (v.get("furniture") or {}).get("score")
        if isinstance(score, (int, float)):
            out.update(measured=score, limit=limit, unit="points")
            out["words"] = f"furniture score {score:g}" + (f" against at least {limit:g}" if isinstance(limit, (int, float)) else "")
            more = [r["words"] for r in out["rooms"] if r.get("words")]
            if more:
                out["words"] = (out["words"] + ": " + "; ".join(more))[:MAX_FAILING_WORDS]
    return out


ZONE_WORDS = "; zones: "                      # where the programme line's words turn to its zone rows (`tools._criteria_line`)
RULES_PASS = re.compile(r"[\w, ]+: pass(, pass)*")


def without_zones(rv: dict) -> dict:
    """A verdict of the room programme's line for a rule that is not about a zone row: what the line says of the zone
    rows is left out (each such row has a rule of its own, `zone_verdict`), and a line that fails for them alone passes."""
    words = rv.get("words") or ""
    if rv.get("state") != "fail" or ZONE_WORDS not in words:
        return rv
    head = words.split(ZONE_WORDS)[0].strip()
    if RULES_PASS.fullmatch(head):
        return {"state": "pass", "words": None, "rooms": []}
    return dict(rv, words=head)


def zone_verdict(cid: str, zone: dict, v: dict | None, plan: dict | None = None) -> dict:
    """One zone row of the table Room types (`zone`: {id, name}) for one interior, from the check's verdict under files
    that ask for it: fails when the line `cid` (the room programme) counts the wrong number of that zone, or when a zone
    of that type fails its own row (size, facade, entry: the verdict's entry with the row's id). An interior that is
    not measured under those files (a zone type newly allowed asks for a new measurement) and whose plan draws no zone
    of the type fails by its legend: `plan` (the plan in use)."""
    low = str(zone.get("name") or "").casefold()
    if v is None:
        legend = (plan or {}).get("legend")
        if isinstance(legend, dict) and legend and low not in {str(t).casefold() for t in legend.values()}:
            return {"state": "fail", "words": f"the plan has no {low}", "rooms": []}
        return {"state": "unknown", "words": "not measured (no stored facts for this interior)", "rooms": []}
    if v.get("outcome") == "unreadable":
        return {"state": "unknown", "words": f"the check cannot read this interior: {v.get('reason') or ''}"[:MAX_FAILING_WORDS], "rooms": []}
    bits = []
    for x in v.get("failed") or []:
        why = " ".join(str(x.get("why") or "").split())
        if x.get("id") in (zone.get("id"), zone.get("name")):       # "Loggia 'g': not met (its own words)"
            m = re.fullmatch(r"(.*?): not met \((.*)\)", why)
            bits.append(f"{m.group(1)}: {m.group(2)}" if m else why)
        elif x.get("id") == cid:
            bits += re.findall(rf"\d+ {re.escape(low)} zone\(s\) where the table asks for [^;()]*", why)
    if not bits:
        return {"state": "pass", "words": None, "rooms": []}
    return {"state": "fail", "words": "; ".join(b.strip() for b in bits)[:MAX_FAILING_WORDS], "rooms": []}


# --------------------------------------------------------------------------------------------------- the report --

def _limit_number(x: dict, index: int) -> float | None:
    from stc.floorplan import designfiles as DF
    try:
        m = DF._NUMBER_RE.match((x.get("bold") or [])[index])
        return float(m.group("n").replace(",", ".").replace("−", "-")) if m else None
    except (IndexError, AttributeError, ValueError):
        return None


def _rule(p, k: int, raw, lines: dict, document: str) -> tuple[dict | None, str | None]:
    """One rule of a file read: its record without the verdicts, or the problem."""
    w = f"rule {k}"
    if not isinstance(raw, dict):
        return None, f"{w} must be {{rule, source, criterion, value}}"
    rule = _clean(raw.get("rule"), MAX_RULE)
    words = " ".join(str(raw.get("source") or "").split())
    if not rule:
        return None, f"{w}: give rule (its number or passage in the document, for example \"3.2\")"
    w = f"rule {rule}"
    if not words:
        return None, f"{w}: say in a few words what it asks (source)"
    if len(words) > MAX_SOURCE + SOURCE_SLACK:
        return None, f"{w}: source is a short paraphrase, at most {MAX_SOURCE} characters (it has {len(words)})"
    out = {"rule": rule, "source": words, "criterion": None, "name": None, "limit": None, "project": None, "differs": False,
           "checkable": False, "why": None, "pass": 0, "fail": 0, "unknown": 0, "failing": []}
    cid = raw.get("criterion")
    if cid is None:
        why = _clean(raw.get("why"), MAX_WHY)
        if not why:
            return None, f"{w}: a rule without a criterion needs why (what the studio has no check for, in a few words)"
        if raw.get("value") is not None:
            return None, f"{w}: a rule without a criterion has no value"
        return dict(out, why=why), None
    x = lines.get(cid) if isinstance(cid, str) else None
    add = False
    if x is None and isinstance(cid, str):       # a check the project can add: judged as its line would stand
        from stc.floorplan import extra_checks as EX
        if EX.known(cid):
            from . import criteria_text as CT
            x = line_of(files_of(p, CT.check_added(criteria_text(p), cid, False)), cid)
            add = x is not None
    if x is None:
        return None, (f"{w}: no line {cid!r} in brief/criteria.md (the id stands at the end of each line); map the rule to a "
                      "line that exists, or give criterion: null and why")
    out.update(criterion=cid, name=name_of(x), project={"on": bool(x.get("ticked")), "value": None})
    edit = {"id": cid, "on": True, **({"add": True} if add else {})}
    index = None
    more: list = []               # further edits of the rule: the line's other numbers, cells of the table
    also, off = [], False         # further lines the rule switches on (`also_on`: the requirement lines of a zone)
    if raw.get("also_on") is not None:
        ids = raw["also_on"]
        if not isinstance(ids, list) or len(ids) > 6 or not all(isinstance(i, str) and i in lines and i != cid for i in ids):
            return None, f"{w}: also_on must list other lines of brief/criteria.md by their ids (at most 6)"
        also = [{"id": i, "on": True} for i in ids]
        off = any(not lines[i].get("ticked") for i in ids)
    if raw.get("zone") is not None:     # the rule is about one zone row of the table (Loggia, Storage room)
        from stc.floorplan import roomtypes as RT
        tbl = x.get("room_types")
        row = next((r for r in RT.zone_rows(tbl) if RT._fold(r["name"]) == RT._fold(str(raw["zone"])) or r.get("id") == raw["zone"]), None) if tbl else None
        if row is None:
            return None, f"{w}: zone must name a zone row of the table Room types that the line reads (Loggia, Storage room), got {raw['zone']!r}"
        out["zone"] = {"id": row.get("id") or RT._fold(row["name"]).replace(" ", "-"), "name": row["name"]}
        out["name"] = row["name"]
    if raw.get("values") is not None or raw.get("cells") is not None:
        if raw.get("value") is not None:
            return None, f"{w}: give value (one number), values (every number of the line) or cells, not several of them"
        got, why = _many(p, x, raw, add)
        if why:
            return None, f"{w}: {why}"
        more, out["limit"], out["project"]["value"], changed = got
        out["differs"] = not x.get("ticked") or changed or off
        return dict(out, _edits=[edit] + more + also, _index=None), None
    if raw.get("value") is not None:
        got, why = value_of(x, raw["value"], raw.get("number", 1))
        if why:
            return None, f"{w}: {why}; leave value out to check the line with the studio's own numbers, and say so"
        index = got["index"]
        out["project"]["value"] = got["old"]
        out["limit"] = got["value"]
        if len(x.get("bold") or []) > 1:        # which of the line's numbers it is (`setting_codes`)
            out["limit_number"] = index + 1
        if got["value"] != got["old"]:
            edit.update(value=got["value"], index=index)
    elif x.get("bold"):
        out["limit"] = ", ".join(x["bold"]) if len(x["bold"]) > 1 else x["bold"][0]
        out["project"]["value"] = out["limit"]
    out["differs"] = not x.get("ticked") or "value" in edit or off
    return dict(out, _edits=[edit] + also, _index=index), None


def _many(p, x: dict, raw: dict, add: bool) -> tuple[tuple | None, str | None]:
    """The edits of a rule that sets several numbers of its line (`values`) or cells of the table (`cells`): ((edits,
    the limit in words, the project's values in words, whether anything differs), None) or (None, the problem)."""
    from . import criteria_text as CT
    cid = x["id"]
    if raw.get("values") is not None:
        bold, vals = list(x.get("bold") or []), raw["values"]
        if raw.get("cells") is not None:
            return None, "give values or cells, not both"
        if not isinstance(vals, list) or len(vals) != len(bold) or not bold:
            return None, f"values must give the line's {len(bold)} number(s) in bold, in their order"
        edits, shown = [], []
        for k, v in enumerate(vals, 1):
            got, why = value_of(x, v, k)
            if why:
                return None, why
            shown.append(got["value"])
            if got["value"] != got["old"]:
                edits.append({"id": cid, "value": got["value"], "index": got["index"], **({"add": True} if add else {})})
        return (edits, ", ".join(shown), ", ".join(bold), bool(edits)), None
    cells = raw["cells"]
    if x.get("room_types") is None:
        return None, f"\"{name_of(x)}\" does not read the table Room types, so it takes no cells"
    if not isinstance(cells, list) or not cells or len(cells) > 12 or not all(isinstance(c, dict) for c in cells):
        return None, "cells must be a list of {row, column, apartment, value}, at most 12"
    text = criteria_text(p)
    edits, lim, now = [], [], []
    for c in cells:
        cell = {"row": c.get("row"), "column": c.get("column"), "apartment": c.get("apartment", "all"), "value": c.get("value")}
        try:
            new = CT.value_text(cell["column"], cell["value"]) if cell["column"] in CT.COLUMNS else None
            at = CT.locate(text, cell["row"], cell["column"], cell["apartment"])
        except CT.CellError as e:
            return None, str(e)
        name = CT.cell_words(at["row"]["name"], cell["column"], cell["apartment"])
        lim.append(f"{name} {CT.shown(new, at['unit'])}")
        now.append(f"{name} {CT.shown(at['old'], at['unit'])}")
        if at["index"] is None or " ".join(at["old"].split()).casefold() != str(new).casefold():
            edits.append({"cell": dict(cell, value=new)})
    return (edits, "; ".join(lim), "; ".join(now), bool(edits)), None


def report(p, doc) -> tuple[dict | None, list[str]]:
    """A `comply` file checked and judged: (the compliance record, []) or (None, the problems). Reads the project only."""
    p = Path(p)
    if not isinstance(doc, dict) or not isinstance(doc.get("rules"), list) or not doc["rules"]:
        return None, ["a comply file must be {\"document\": ..., \"rules\": [{rule, source, criterion, value}, ...]} with at least one rule"]
    if len(doc["rules"]) > MAX_RULES:
        return None, [f"at most {MAX_RULES} rules in one file"]
    document = document_name(p, doc.get("document"))
    if not document:
        return None, ["document: name the document the rules come from (its upload id such as U3, or its name)"]
    text = criteria_text(p)
    base = files_of(p)
    lines = {x["id"]: x for x in base.get("criteria") or [] if x.get("id")}
    rules, probs = [], []
    for k, raw in enumerate(doc["rules"], 1):
        r, why = _rule(p, k, raw, lines, document)
        if why:
            probs.append(why)
        else:
            rules.append(r)
    seen = set()
    for r in rules:             # one rule per line; a line that reads the table may serve one rule per zone row beside its own
        key = (r["criterion"], (r.get("zone") or {}).get("id"))
        if r["criterion"] and key in seen:
            probs.append(f"rule {r['rule']}: the line {r['criterion']!r} is named by two rules; one rule per line (name the stricter one)")
        seen.add(key)
    if probs:
        return None, probs
    use = in_use(p)
    rows = [r for r in use["apartments"] if r.get("design")]
    plans = {r["apartment"]: r for r in rows}
    left = [{"apartment": r["apartment"], "why": r["why"]} for r in use["apartments"] if not r.get("design")]
    said = empty_reasons(p, use["subdivision"])
    for x in left:                  # an apartment the last run of Apartments left empty says why, in the run's words
        if said.get(x["apartment"]):
            x["why"] = f"{x['why']}: {said[x['apartment']]}"[:MAX_FAILING_WORDS]
    edits = []
    for r in rules:
        own, index = r.pop("_edits", None), r.pop("_index", None)
        if own is None:
            continue
        edit = own[0]
        try:
            files = files_of(p, edited(text, own))
        except ComplyError as e:
            r.update(checkable=False, why=f"the rule's numbers could not be set: {e}"[:MAX_WHY])
            continue
        x = line_of(files, r["criterion"])
        ok, why = check_state(x)
        if not ok:
            r.update(checkable=False, why=f"the Design Studio has no check that reads this line: {why}"[:MAX_WHY])
            continue
        r["checkable"] = True
        edits += own
        lim = _limit_number(x, index if index is not None else 0) if len(x.get("bold") or []) == 1 or index is not None else None
        vs = verdicts(p, rows, files)
        for a in [q["apartment"] for q in rows]:
            rv = (zone_verdict(r["criterion"], r["zone"], vs[a], plans[a]["plan"]) if r.get("zone")
                  else without_zones(rule_verdict(r["criterion"], vs[a], plans[a]["plan"], lim)))
            key = {"pass": "pass", "fail": "fail"}.get(rv["state"], "unknown")
            r[key] += 1
            if rv["state"] == "fail":
                r["failing"].append({"apartment": a, "design": plans[a]["design"], "floor": plans[a]["floor"], "words": rv["words"],
                                     "rooms": rv["rooms"], **({k: rv[k] for k in ("measured", "limit", "unit") if k in rv})})
    checked = [r for r in rules if r["checkable"]]
    alls = {"rules": len(checked), "pass": 0, "fail": 0, "unknown": 0, "failing": [], "not_measured": []}
    fails = {a: [r["rule"] for r in checked if any(f["apartment"] == a for f in r["failing"])] for a in plans}
    if checked and rows:
        vs = verdicts(p, rows, files_of(p, edited(text, edits)))
        for a in plans:
            if fails[a]:
                alls["fail"] += 1
                alls["failing"].append({"apartment": a, "rules": fails[a]})
            elif vs[a] is None or vs[a].get("outcome") == "unreadable":
                alls["unknown"] += 1
                alls["not_measured"].append(a)
            else:
                alls["pass"] += 1
    # a locked apartment is kept by every run: one that fails is said so, the run will not replace it
    lk = locked_of(p, use["subdivision"])
    alls["locked"] = [f["apartment"] for f in alls["failing"] if f["apartment"] in lk]
    measured = sum(1 for a in plans) - (alls["unknown"] if checked else 0)
    return {"format": FORMAT, "document": document, "stamp": stamp(p), "subdivision": use["subdivision"], "building": use["building"],
            "apartments": {"total": len(use["apartments"]), "checked": len(rows), "measured": measured if checked else None,
                           "ids": [r["apartment"] for r in rows], "left_out": left, "kept": kept_of(p, use["subdivision"], rows)},
            "rules": rules, "all": alls, "unmapped": sum(1 for r in rules if r["criterion"] is None)}, []


def locked_of(p, sid) -> set:
    """The locked apartments of floor plan `sid` (by hand, or the automatic lock of a design that came from no run); an
    empty set when the locks cannot be read."""
    try:
        from . import locks as LK
        return set(LK.locked(p, sid)) if sid else set()
    except Exception:   # noqa: BLE001  (a note beside the counts, never a reason to give no report)
        return set()


def empty_reasons(p, sid) -> dict:
    """{apartment: why the last run of Apartments left it empty} from the run's log (`fill.read`); {} without one."""
    try:
        from . import fill as FL
        log = FL.read(p, sid) if sid else {}
        return {a["apartment"]: str(a["reason"]) for a in log.get("apartments") or []
                if isinstance(a, dict) and a.get("apartment") and a.get("reason") and not a.get("chosen")}
    except Exception:   # noqa: BLE001
        return {}


def kept_of(p, sid, rows) -> list[dict]:
    """The apartments whose interior in use is older than the last run of Apartments, which placed none for them:
    [{apartment, design, run, why}] with the run's own reason (its log, `fill.read`). [] when no run is logged, when it
    placed nothing, or when its log cannot be read: then nothing is said."""
    try:
        from . import fill as FL
        from . import jobs as J
        log = FL.read(p, sid)
        job = log.get("job")
        if not log.get("run") or not isinstance(job, str) or not job[1:].isdigit():
            return []
        by = {a.get("apartment"): a for a in log.get("apartments") or [] if isinstance(a, dict)}
        out = []
        for r in rows:
            a = by.get(r["apartment"])
            if not a or a.get("chosen") or not a.get("reason"):
                continue
            jid = J.parse_proposal(r["design"])[0]
            if jid[1:].isdigit() and int(jid[1:]) < int(job[1:]):
                out.append({"apartment": r["apartment"], "design": r["design"], "run": log["run"], "why": str(a["reason"])})
        return out
    except Exception:   # noqa: BLE001  (a note beside the counts, never a reason to give no report)
        return []


def room_words(r: dict) -> str:
    """"Studio 'a' 2.0504 against 2 times": a failing room with the number the check measured and its limit."""
    if r.get("measured") is not None and r.get("limit") is not None:
        return f"{r.get('name') or 'room'} '{r['room']}' {_n(r['measured'])} against {_n(r['limit'])}" + (f" {r['unit']}" if r.get("unit") else "")
    return f"{r.get('name') or 'room'} '{r['room']}'"


def _fail_words(f: dict) -> str:
    rooms = [room_words(r) for r in f.get("rooms") or []]
    if rooms:
        return f"{f['apartment']} ({'; '.join(rooms)})"
    return f"{f['apartment']} ({f.get('words')})" if f.get("words") else f["apartment"]


def text_of(c: dict) -> str:
    """The report as the desk tool prints it for the agent: one line a rule, the totals, and what differs from the
    project's criteria now (the lines a criteria card could set)."""
    ap = c["apartments"]
    out = [f"Compliance of the design in use (floor plan {c['subdivision'] or 'none'}) with \"{c['document']}\": {ap['checked']} of "
           f"{ap['total']} apartments have an interior in use" + (
               "; left out: " + ", ".join(f"{x['apartment']} ({x['why']})" for x in ap["left_out"]) if ap["left_out"] else "") + "."]
    for r in c["rules"]:
        head = f"- rule {r['rule']}"
        if r["criterion"] is None:
            out.append(f"{head}: NO CHECK in the studio ({r['why']}). Not checked; say so, never call it met.")
            continue
        head += f" -> {r['criterion']} \"{r['name']}\""
        if not r["checkable"]:
            out.append(f"{head}: NOT CHECKABLE ({r['why']}). Not checked; say so, never call it met.")
            continue
        at = f" at {r['limit']}" if r["limit"] else ""
        pr = r["project"]
        now = f"the project has it {'on' if pr['on'] else 'OFF'}" + (f" at {pr['value']}" if pr.get("value") and pr["value"] != r["limit"] else "")
        line = f"{head}, checked{at} ({now}): {r['pass']} pass, {r['fail']} fail" + (f", {r['unknown']} not measured" if r["unknown"] else "")
        if r["failing"]:
            line += ": " + "; ".join(_fail_words(f) for f in r["failing"][:12]) + (f"; and {len(r['failing']) - 12} more" if len(r["failing"]) > 12 else "")
        out.append(line + ".")
    a = c["all"]
    if a["rules"]:
        out.append(f"All {a['rules']} checked rules together: {a['pass']} of {ap['checked']} interiors pass every one, {a['fail']} fail at least one"
                   + (f", {a['unknown']} not measured" if a["unknown"] else "") + ".")
    if a.get("locked"):
        out.append("Locked, does not comply: " + ", ".join(a["locked"]) + ". A run keeps a locked apartment as it is; it is replaced only "
                   "after it is unlocked (a lock card, or L on the plan). Say so.")
    kept = ap.get("kept") or []
    if kept:
        out.append(f"Not made anew: the last run of Apartments ({kept[0]['run']}) placed no interior for these, so each keeps its "
                   "interior from before that run: " + "; ".join(f"{k['apartment']} ({k['why']})" for k in kept) + ". Say so.")
    diff = [r for r in c["rules"] if r["checkable"] and r["differs"]]
    if diff:
        out.append("Differs from the project's criteria now (what a criterion card could set): " + "; ".join(
            f"{r['criterion']} " + ("off -> on" if not r["project"]["on"] else "") + (
                (", " if not r["project"]["on"] else "") + f"{r['project']['value']} -> {r['limit']}"
                if r["project"].get("value") and r["limit"] and r["project"]["value"] != r["limit"] else "") for r in diff) + ".")
    elif a["rules"]:
        out.append("Every checked rule is in the project's criteria already, at the same numbers.")
    return "\n".join(out)
