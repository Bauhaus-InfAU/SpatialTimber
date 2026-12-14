"""The four design files of `floorplan-designer` (criteria, goals, strategies, measures) read as checklists.

A line is `- [x] **<Title.>** <sentence> <!-- id: <id> -->` (ticked) or `- [ ] ...` (unticked), under `##` section
headings (DP16, DP22). The title is optional for the parser: a line without one (typed by hand, an older project) reads
as before, its title then the start of its sentence. The title is never a number: only the bold parts of the sentence
are compared with the tools' numbers. A project's copy may tick, untick, change numbers in bold or add lines, and the architect keeps editing the master copy
(`floorplan-designer/design/`) too. The tools therefore follow whatever the files say: they read the ticked lines and
their ids, map each id they know to a computation, and compare the line's bold numbers with the numbers the tools
themselves use (`TOOL_NUMBERS`, the numbers of the H034 master copy, 2026-10-16; since AP50 the minimums and maximums
of five criteria lines are the centre-line numbers less the wall allowance, `CENTRE_LINE_NUMBERS`). `line_status` says
per line whether a tool may judge it: an id the tools do not know (a line the project added), a line without an id, or a
line whose bold numbers the tools cannot use is "judge yourself", never an error; an older project's line that still
shows the centre-line numbers names the same check and is judged. A removed id is simply not read.

Since H187 (T021, WP-A) the checks follow the numbers of the criteria lines: `read_line` reads a line's bold numbers by
position, guarded by their count and unit (`LINE_NUMBERS`), typed as the size inside the walls, and
`stc.floorplan.tools.ticks_overlay` puts them into the rule set where they differ from the master's; a number fixed in
the tools (the grid, the door widths, the point door, the open kitchen's 2.5 m) stays "judge yourself" when changed.

Since H192 (WP-B) a criteria file may hold the table "Room types" (`roomtypes`): `parse` hands it to the lines it feeds
(programme-rooms, min-room-area, min-room-width, max-room-area; key `room_types`), and `read_line` then reads those
lines from the table (`_read_table_line`): the table holds the numbers, the line at most the number of kitchens, and a
cell the table reader cannot read makes the line "judge yourself" with the cell named. A file without the table is read
as before.
"""
from __future__ import annotations

import re
from pathlib import Path

from .. import plan2 as _P2
from ..evals import allowance as _AL

FILES = ("criteria", "goals", "strategies", "measures")
LINE_RE = re.compile(r"^- \[(?P<tick>[ xX])\]\s*(?P<text>.*?)\s*(?:<!--\s*id:\s*(?P<id>[A-Za-z0-9_.:-]+)\s*-->)?\s*$")
BOLD_RE = re.compile(r"\*\*([^*]+)\*\*")
# The title of a line (DP22): the bold part right after the tick box, holding a letter and ending with a full stop, a
# question mark or an exclamation mark (`- [x] **Window in every habitable room.** Every ...`). It is a name, never a
# number, even when it holds a digit; a number in bold never ends with a full stop inside its stars, so an older line
# that starts with a number (`**2** bathrooms ...`) has no title. `apps/studio/web/src/brief/model.ts` uses the same rule.
TITLE_RE = re.compile(r"^\*\*(?P<title>(?=[^*]*[^\W\d_])[^*]*[.?!])\*\*[ \t]*")
SHORT_TITLE = 60

M2 = "m²"
DEG = "°"
# The numbers in bold that the tools use, per (file, id), in the order the line gives them: the bold parts with a digit
# of the master copy as H034 left it (2026-10-16). They are the master's numbers, the fallback where a line's own numbers
# cannot be used (`read_line`), and the guard of the id: the master's numbers give today's rule set.
# The minimums and maximums of five criteria lines in the order of the line, as the H034 master wrote them for the wall
# centre lines: (number, unit, kind, the minimum width of the room type for a minimum area). The tools hold a room
# measured inside the walls (AP49) to them less the wall allowance (AP50, `stc.evals.allowance`, the panel
# `stc.plan2.PANEL_M`), and the master shows those (`TOOL_NUMBERS`); a panel of 0 gives them as written.
_W4, _W3, _W2 = 2.5, 1.875, 1.25          # the minimum widths of min-room-width (R3): 4, 3 and 2 grid steps
_CENTRE: dict[tuple[str, str], list[tuple[float, str, str, float | None]]] = {
    # living room, studio, bedroom, children's room, separate kitchen, open kitchen zone, bathroom, WC, hall
    ("criteria", "min-room-area"): [(16, M2, "min_area", _W4), (16, M2, "min_area", _W4), (10, M2, "min_area", _W4),
                                    (8, M2, "min_area", _W4), (6, M2, "min_area", _W4), (6, M2, "min_area", _W3),
                                    (4, M2, "min_area", _W3), (3, M2, "min_area", _W2), (1, M2, "min_area", _W2)],
    ("criteria", "min-room-width"): [(2.5, "m", "width", None)] * 2 + [(1.875, "m", "width", None)] * 2 + [(1.25, "m", "width", None)] * 2,
    ("criteria", "max-room-area"): [(a, M2, "max_area", None) for a in (45, 45, 25, 20, 16, 9, 4, 12, 12)],
    ("criteria", "max-hall-width"): [(1.875, "m", "width", None)],
    ("criteria", "free-wall-passage"): [(1.25, "m", "width", None)],
}


def _shown(x: float, unit: str) -> str:
    return f"{x:g} {unit}"


def allowance_numbers(panel_m: float) -> dict[tuple[str, str], list[str]]:
    """The bold numbers of the five lines of `_CENTRE` for rooms measured inside walls of the panel `panel_m`: a width
    less one panel, a minimum area by `stc.evals.allowance.min_area_m2` with its room type's minimum width, a maximum
    area by `max_area_m2`; a panel of 0 gives the centre-line numbers as written."""
    out = {}
    for key, nums in _CENTRE.items():
        row = []
        for x, unit, kind, w in nums:
            if not panel_m:
                v = float(x)
            elif kind == "width":
                v = _AL.width_m(x, panel_m)
            elif kind == "min_area":
                v = _AL.min_area_m2(x, w, panel_m)
            else:
                v = _AL.max_area_m2(x, panel_m)
            row.append(_shown(v, unit))
        out[key] = row
    return out


# the centre-line numbers of the five lines: an older project's line that shows them names the same check (AP50)
CENTRE_LINE_NUMBERS: dict[tuple[str, str], list[str]] = allowance_numbers(0.0)
_NOW = allowance_numbers(_P2.PANEL_M)

TOOL_NUMBERS: dict[tuple[str, str], list[str]] = {
    ("criteria", "complete-layout"): [],
    ("criteria", "layout-on-grid"): ["0.625 m", f"0.390625 {M2}"],
    ("criteria", "programme-rooms"): ["1", "2", "3", "4", "5", "1", "2", "3", "1", "4", "5", "1"],
    ("criteria", "min-room-area"): _NOW[("criteria", "min-room-area")],          # AP50: the centre-line minimums less the wall allowance
    ("criteria", "min-room-width"): _NOW[("criteria", "min-room-width")],
    ("criteria", "max-room-area"): _NOW[("criteria", "max-room-area")],
    ("criteria", "max-hall-width"): _NOW[("criteria", "max-hall-width")],
    ("criteria", "room-one-piece"): [],
    ("criteria", "no-hole-or-pinch"): [],
    ("criteria", "max-corners"): ["8"],
    ("criteria", "max-elongation"): ["2.5"],
    ("criteria", "window-habitable"): ["1.25 m"],
    ("criteria", "open-kitchen-contact"): ["2.5 m", "1.25 m"],
    ("criteria", "reach-through-circulation"): ["1.25 m"],
    ("criteria", "entrance-into-hub"): [],
    ("criteria", "entrance-on-door-wall"): ["1.25 m", "1.0 m"],
    ("criteria", "interior-door-form"): ["1.25 m"],
    ("criteria", "one-door-per-room"): ["1"],
    ("criteria", "legacy-point-door"): ["1.25 m", "0.47 m"],
    ("criteria", "furniture-min-score"): ["60"],
    ("criteria", "furniture-quality-threshold"): ["90"],
    ("criteria", "loggia-in-larger-apartments"): ["4", "1"],     # H050 (DP24), unticked in the master
    ("criteria", "opening-width"): ["1.25 m"],                   # H117 (AP44, docs/open_walls.md 2.2), ticked in the master
    ("criteria", "wall-beside-opening"): ["0.625 m"],            # H117, unticked in the master
    ("criteria", "free-wall-passage"): _NOW[("criteria", "free-wall-passage")],   # H117, ticked in the master; AP50
    # H192: the zone requirements of the master since d53c9f2f, judged by the zone check (`tools.ZONE_LINES`)
    ("criteria", "loggia-on-facade"): [],
    ("criteria", "loggia-entry"): [],
    ("criteria", "storage-room-entry"): [],
    # H194: the lines from the architect's ratings of rounds 1 and 2 (`tools.CRITERIA_RULES`, `rules.builtin_design`)
    ("criteria", "no-hall-on-facade"): [],
    ("criteria", "entrance-into-hall"): ["2"],
    ("criteria", "sleeping-rooms-off-the-hall"): ["0"],
    ("criteria", "private-rooms-enclosed"): [],
    ("criteria", "no-wall-jog"): ["0.625 m"],
    ("criteria", "short-hall"): [f"2 {M2}"],
    # H196: the lines from the architect's ratings of round 3
    ("criteria", "bedroom-largest"): [],
    ("criteria", "kitchen-off-living-open"): [],
    ("goals", "high-furniture-score"): [],
    ("goals", "simple-room-shapes"): ["6", "1", "4"],
    ("goals", "little-dark-area"): ["3.75 m", "4.375 m", "5.625 m", "6.25 m"],
    ("goals", "private-sleeping-rooms"): [],
    ("goals", "windows-several-directions"): ["2", "2", "1"],
    ("goals", "little-hall-area"): [],
    ("goals", "wet-rooms-window"): [],
    ("goals", "daylit-hall"): ["3.75 m"],
    ("measures", "apartment-type-drawn"): ["1"],
    ("measures", "net-floor-area"): [],
    ("measures", "room-area"): [],
    ("measures", "room-width"): [],
    ("measures", "room-roles"): [],
    ("measures", "room-count"): [],
    ("measures", "wet-room-count"): [],
    ("measures", "kitchen-kind"): [],
    ("measures", "sleeping-places"): ["2", "1"],
    ("measures", "room-outside-wall"): [],
    ("measures", "door-tree"): [],
    ("measures", "apartment-furniture-score"): ["0", "100", "2", "1"],
    ("measures", "daylight-depth"): ["3.75 m", "1.25 m", "4.375 m", "5.625 m", "6.25 m", "2.25 m", "2.8 m", "0.8 m"],
    ("measures", "hall-share"): ["0", "1"],
    ("measures", "zoning-paths"): ["0"],
    ("measures", "walk-through-rooms"): [],
    ("measures", "door-depth"): ["1", "1"],
    ("measures", "window-directions"): ["4", "2", "2", "1", "1.25 m"],
    ("measures", "wet-rooms-outside-wall"): ["0", "1"],
    ("measures", "hall-daylight"): ["3.75 m"],
    ("measures", "room-elongation"): ["1"],
    ("measures", "room-corners"): ["4", "6", "8", "4"],
    ("measures", "sleeping-beside-day-zone"): [],
    ("measures", "north-only-rooms"): [f"45{DEG}"],
    ("measures", "interior-wall-length"): [],
    # H194
    ("measures", "open-hall"): [],
    ("measures", "day-space-shape"): ["0.625 m"],
    ("measures", "wall-jogs"): ["0.625 m", "1.25 m", "1.875 m"],
    ("measures", "hall-area-per-door"): [],
    ("measures", "size-relations"): [],
}


def master_dir() -> Path:
    from .. import config
    return config.library_root() / "floorplan-designer" / "design"


def split_title(text: str) -> tuple[str | None, str, int]:
    """(title or None, sentence, offset of the sentence in `text`) of a line's text after the tick box (DP22)."""
    m = TITLE_RE.match(text or "")
    if not m:
        return None, text or "", 0
    return m.group("title").strip(), text[m.end():], m.end()


def short_title(sentence: str) -> str:
    """The title of a line without one: the start of its sentence (bold marks removed), cut at a word to at most
    `SHORT_TITLE` characters."""
    plain = " ".join(BOLD_RE.sub(lambda m: m.group(1), sentence or "").split())
    m = re.match(r"^(.+?[^0-9])[.?!](?:\s|$)", plain)
    first = (m.group(0).strip() if m else plain)
    if len(first) <= SHORT_TITLE:
        return first
    cut = first[:SHORT_TITLE + 1].rsplit(" ", 1)[0].rstrip(" ,;:")
    return (cut or first[:SHORT_TITLE]) + "..."


def title_of(text: str) -> str:
    """The title of a line: its own, or the start of its sentence."""
    t, s, _ = split_title(text)
    return t if t is not None else short_title(s)


def number_spans(text: str) -> list[tuple[int, int]]:
    """(start, end) in `text` of the inside of every bold part of the sentence, the title left out: the parts a panel
    edits by index."""
    _, s, off = split_title(text)
    return [(off + m.start(1), off + m.end(1)) for m in BOLD_RE.finditer(s)]


def same_as_master(text: str, master_text: str) -> bool:
    """A line's text is the master's word for word; a line without a title also counts as the master's when it is the
    master's line from before the titles (DP22): the sentence alone, or title and sentence without the stars of the
    title. So an older project's unchanged lines are not marked as changed."""
    if text == master_text:
        return True
    t, _, _ = split_title(text or "")
    mt, ms, _ = split_title(master_text or "")
    if t is not None or mt is None:
        return False
    ms = ms.strip()
    return text == ms or text == f"{mt} {ms}".strip()


def compose(title: str, sentence: str) -> str:
    """The text of a line from a title and a sentence: `**Title.** sentence` (a full stop is added to a title without
    one). ValueError for a title the rule would not read back."""
    t = " ".join((title or "").split())
    if not t:
        raise ValueError("the title is empty")
    if "*" in t or "<!--" in t or "-->" in t:
        raise ValueError("a title cannot hold a star or comment marks")
    if not t.endswith((".", "?", "!")):
        t += "."
    out = f"**{t}** {(sentence or '').strip()}".strip()
    if split_title(out)[0] != t:
        raise ValueError("a title needs at least one letter")
    return out


def parse(text: str, file: str) -> list[dict]:
    """Every checklist line of one file, in order: {file, id, ticked, text, title, titled, sentence, section, bold,
    line}. `text` is everything between the tick box and the id; `title` the line's own title (`titled` True) or the
    start of its sentence; `sentence` the text after the title; `bold` the bold parts of the sentence (the title is never
    a number). A line without an id gets `id` None (the app gives every line an id; such a line is reported, never
    dropped)."""
    out, section = [], None
    for n, raw in enumerate(text.splitlines(), 1):
        if raw.startswith("## "):
            section = raw[3:].strip()
            continue
        m = LINE_RE.match(raw)
        if not m:
            continue
        t = m.group("text").strip()
        title, sentence, _ = split_title(t)
        out.append({"file": file, "id": m.group("id"), "ticked": m.group("tick") in "xX", "text": t,
                    "title": title if title is not None else short_title(sentence), "titled": title is not None,
                    "sentence": sentence.strip(), "section": section, "bold": BOLD_RE.findall(sentence), "line": n})
    if file == "criteria":
        # H192 (WP-B): the table "Room types" goes with the lines it feeds (`roomtypes.TABLE_LINES`), so every reader of
        # a line (`read_line`, the tools, the studio) sees it, however the files were loaded
        from . import roomtypes as _RT
        tbl = _RT.parse(text)
        if tbl is not None:
            for x in out:
                if x["id"] in _RT.TABLE_LINES:
                    x["room_types"] = tbl
    return out


def load(folder) -> dict:
    """{file: [lines]} of a folder holding the four files (a missing file gives an empty list and is named in `missing`)."""
    folder = Path(folder)
    out = {"missing": []}
    for f in FILES:
        p = folder / f"{f}.md"
        if p.is_file():
            out[f] = parse(p.read_text(encoding="utf-8"), f)
        else:
            out[f] = []
            out["missing"].append(f"{f}.md")
    return out


def ticked(files: dict, file: str) -> list[dict]:
    return [x for x in files.get(file) or [] if x["ticked"]]


def is_ticked(files: dict, file: str, id_: str) -> bool:
    return any(x["id"] == id_ for x in ticked(files, file))


def label(x: dict) -> str:
    """The key of a line in reports: its id, or `line-<n>` for a line without an id."""
    return x["id"] or f"line-{x['line']}"


def _norm(s: str) -> str:
    s = " ".join(s.strip().split()).replace(",", ".").replace("²", "2").replace("m^2", "m2")
    return s.lower()


def numbers(x: dict) -> list[str]:
    """The bold parts of a line that hold a digit, as written; the numbers of a measures line's target (`target_of`) are
    left out, so writing or changing a target keeps the line the tools' (H093)."""
    t = target_of(x) if x.get("file") == "measures" else None
    skip = set(t["parts"]) if t else set()
    return [b.strip() for i, b in enumerate(x.get("bold") or []) if re.search(r"\d", b) and i not in skip]


# The target of a measures line (H093): the part of the line from the word "target" to the end of its sentence, with
# one bold number after "at most" (lower is better), "at least" (higher is better) or alone (then the direction the line
# itself says, "Lower is better" or "Higher is better"), or two bold numbers after "between ... and" or "from ... to" (a
# range): `Target: at most **12 %**.`, `Target: at least **90**.`, `Target: between **18 m²** and **25 m²**.`. The master
# lines state no target yet; a line without one has none. One rule, `target_of`; the panel marks a value against it.
TARGET_WORD_RE = re.compile(r"\btargets?\b", re.I)
_LOWER_RE = re.compile(r"\b(?:at most|no more than|not more than|maximum|max\.?|up to|below|under|less than|fewer than)(?![\w])|<=|≤|<")
_HIGHER_RE = re.compile(r"\b(?:at least|no less than|not less than|minimum|min\.?|above|over|more than)(?![\w])|>=|≥|>")
_BETTER_RE = re.compile(r"\b(?P<w>lower|less|fewer|smaller|shorter|higher|greater|more|larger|longer)\b[^.;]{0,40}?\bis better\b", re.I)
_NUMBER_RE = re.compile(r"^\s*(?P<n>[-+−]?\d+(?:[.,]\d+)?)\s*(?P<u>.*?)\s*$")


def _number(b: str) -> tuple[float, str] | None:
    m = _NUMBER_RE.match(b or "")
    if not m:
        return None
    return float(m.group("n").replace(",", ".").replace("−", "-")), m.group("u")


def line_direction(sentence: str) -> str | None:
    """"lower" or "higher": the first "... is better" of a line's sentence ("Lower is better", "A higher score is
    better"), None when it says none."""
    m = _BETTER_RE.search(BOLD_RE.sub(lambda b: b.group(1), sentence or ""))
    if not m:
        return None
    return "lower" if m.group("w").lower() in ("lower", "less", "fewer", "smaller", "shorter") else "higher"


def target_of(x: dict) -> dict | None:
    """The target a measures line states (see above): {better: "lower" | "higher" | "range", value, range, unit, words,
    text, parts}, `value` the number for at most / at least, `range` [low, high], `unit` as written ("%", "m²", ""),
    `words` "at most 12 %", `text` the target's words as the line has them, `parts` the indices of its bold parts in
    `x["bold"]`; None when the line states none or it cannot be read."""
    s = x.get("sentence") or ""
    bolds = list(BOLD_RE.finditer(s))
    inside = lambda i: any(b.start() <= i < b.end() for b in bolds)   # noqa: E731
    word = next((m for m in TARGET_WORD_RE.finditer(s) if not inside(m.start())), None)
    if word is None:
        return None
    end = len(s)
    for i in range(word.end(), len(s)):
        if s[i] in ".;!?" and not inside(i) and (i + 1 == len(s) or s[i + 1].isspace()):
            end = i
            break
    nums = [(k, b) for k, b in enumerate(bolds) if word.start() <= b.start() and b.end() <= end and re.search(r"\d", b.group(1))]
    if not nums:
        return None
    plain = lambda a, b: BOLD_RE.sub(lambda m: m.group(1), s[a:b]).strip().lower()   # noqa: E731
    first = _number(nums[0][1].group(1))
    if first is None:
        return None
    text = BOLD_RE.sub(lambda m: m.group(1), s[word.start():end]).strip()
    before = plain(word.end(), nums[0][1].start())
    if len(nums) >= 2:
        between = plain(nums[0][1].end(), nums[1][1].start())
        second = _number(nums[1][1].group(1))
        if second is not None and (between in ("to", "-", "–", "and") and (between != "and" or before.endswith("between"))):
            lo, hi = sorted((first[0], second[0]))
            unit = second[1] or first[1]
            return {"better": "range", "value": None, "range": [lo, hi], "unit": unit, "text": text, "parts": [nums[0][0], nums[1][0]],
                    "words": f"between {nums[0][1].group(1).strip()} and {nums[1][1].group(1).strip()}"}
    # the comparison word nearest the number wins; of two ending together the longer ("not less than" over "less than")
    found = [(m.end(), -m.start(), "lower") for m in _LOWER_RE.finditer(before)] + \
            [(m.end(), -m.start(), "higher") for m in _HIGHER_RE.finditer(before)]
    if found:
        better = max(found)[2]
    else:
        better = line_direction(s)
        if better is None:
            return None
    b = nums[0][1].group(1).strip()
    return {"better": better, "value": first[0], "range": None, "unit": first[1], "text": text, "parts": [nums[0][0]],
            "words": f"{'at most' if better == 'lower' else 'at least'} {b}"}


def line_status(x: dict) -> tuple[str, str | None]:
    """("tool", None) when the tools may judge the line; otherwise ("judge", reason). Since H187 a criteria line of
    `LINE_NUMBERS` whose bold numbers differ from the master's is judged with its own numbers (`read_line`); a line
    without an id, an id the tools do not know, a number that cannot be read or makes no sense, or a changed number that
    is fixed in the tools is "judge yourself". A line that shows the centre-line numbers (an older project's copy, AP50)
    names the same check as the master's. Goals and measures lines are compared as before."""
    r = read_line(x)
    return r["status"], r["why"]


def compare_with_master(files: dict, master: dict | None = None) -> dict:
    """{"<file>:<id>": "added" | "changed"} for every ticked line that is not word for word the master's line (a line
    without an id is keyed `<file>:line-<n>` and counts as added; a line without a title that is the master's line from
    before the titles counts as unchanged, `same_as_master`)."""
    master = master if master is not None else load(master_dir())
    by = {(f, x["id"]): x for f in FILES for x in master.get(f) or [] if x["id"]}
    out = {}
    for f in FILES:
        for x in ticked(files, f):
            m = by.get((f, x["id"])) if x["id"] else None
            if m is None:
                out[f"{f}:{label(x)}"] = "added"
            elif not same_as_master(x["text"], m["text"]):
                out[f"{f}:{x['id']}"] = "changed"
    return out


def to_judge(files: dict) -> list[dict]:
    """Every ticked line of the four files that no tool can judge as written, with the reason (for the prompt)."""
    out = []
    for f in FILES:
        if f == "strategies":
            continue
        for x in ticked(files, f):
            st, why = line_status(x)
            if st == "judge":
                out.append({"file": f, "id": label(x), "why": why})
    return out


# ----------------------------------------------------------------------------------- the numbers read from a line ---
# H187 (T021, WP-A of scratch/H185/numbers_from_text_design.md): the tools read the bold numbers of a criteria line by
# position, guarded by their count and unit, and the checks use them. Per line id, per position: the unit the number is
# read in ("m", "m²" or "" for a count or a ratio), whether the number can follow the text ("free") or is fixed in the
# tools ("fixed": the grid, the door widths, the point door, the open kitchen's 2.5 m, the one door, the apartment types
# a sentence names), and the test of sense ("pos": above 0; "int": a whole number of 0 or more; "intpos": of 1 or more;
# "grid": a positive multiple of the grid 0.625 m, for a length a rule counts in whole grid steps; "width": a width the
# measures can tell, above 0 and at most 5 m (8 grid steps, `geom.MAX_K`); "score": 0 to 100; "ratio": 1 or more;
# "corners": a whole number of 4 or more; "apt": an apartment type 1 to 5). A line of `TOOL_NUMBERS` without an entry
# here is compared as before (equal numbers: tool; other numbers: judge yourself).
FIXED_WHY = "fixed in the tools"
_F = lambda unit, test: ("free", unit, test)          # noqa: E731
_X = lambda unit: ("fixed", unit, None)               # noqa: E731
LINE_NUMBERS: dict[tuple[str, str], list[tuple]] = {
    ("criteria", "layout-on-grid"): [_X("m"), _X(M2)],
    # A 1-, 2-, 3-, 4-, 5-room apartment (the types named), then the children's rooms of 3, 4 and 5 rooms, the kitchens,
    # the two types with a WC, and "at most 1 time"
    ("criteria", "programme-rooms"): [_X("")] * 5 + [_F("", "int")] * 3 + [_F("", "int"), _F("", "apt"), _F("", "apt"), _X("")],
    ("criteria", "min-room-area"): [_F(M2, "pos")] * 9,
    ("criteria", "min-room-width"): [_F("m", "width")] * 6,
    ("criteria", "max-room-area"): [_F(M2, "pos")] * 9,
    ("criteria", "max-corners"): [_F("", "corners")],
    ("criteria", "max-elongation"): [_F("", "ratio")],
    ("criteria", "window-habitable"): [_F("m", "grid")],
    ("criteria", "open-kitchen-contact"): [_X("m"), _X("m")],
    ("criteria", "reach-through-circulation"): [_X("m")],
    ("criteria", "entrance-on-door-wall"): [_X("m"), _X("m")],
    ("criteria", "interior-door-form"): [_X("m")],
    ("criteria", "one-door-per-room"): [_X("")],
    ("criteria", "legacy-point-door"): [_X("m"), _X("m")],
    ("criteria", "furniture-min-score"): [_F("", "score")],
    ("criteria", "furniture-quality-threshold"): [_F("", "score")],
    ("criteria", "loggia-in-larger-apartments"): [_F("", "apt"), _F("", "intpos")],
    ("criteria", "opening-width"): [_F("m", "grid")],
    ("criteria", "wall-beside-opening"): [_F("m", "grid")],
    ("criteria", "free-wall-passage"): [_F("m", "width")],
    ("criteria", "entrance-into-hall"): [_F("", "apt")],          # H194
    ("criteria", "sleeping-rooms-off-the-hall"): [_F("", "int")],
    ("criteria", "no-wall-jog"): [_F("m", "grid")],
    ("criteria", "short-hall"): [_F(M2, "pos")],
}
_MAX_WIDTH_M = 5.0        # the measures tell a width up to 8 grid steps (geom.MAX_K)
_UNITS = {"m": {"m": 1.0, "cm": 0.01}, M2: {"m²": 1.0, "m2": 1.0, "m^2": 1.0, "qm": 1.0}, "": {"": 1.0}}


def _read_number(b: str, unit: str) -> tuple[float | None, str | None]:
    """(value in `unit`, None) or (None, why) for one bold part."""
    m = re.match(r"^\s*(?P<n>[-+−]?\d+(?:[.,]\d+)?)\s*(?P<u>.*?)\s*\.?\s*$", b or "")
    if not m:
        return None, f"'{b}' is not a number"
    u = m.group("u").strip().lower().replace(" ", "")
    conv = _UNITS[unit]
    if u not in conv:
        return None, f"'{b}' is not in {unit or 'a plain number'}"
    return float(m.group("n").replace(",", ".").replace("−", "-")) * conv[u], None


def _sense(v: float, test: str | None, unit: str) -> str | None:
    """Why the number `v` makes no sense for its test, or None."""
    g = _P2.G
    if test is None:
        return None
    if test == "pos" and not v > 0:
        return "it is not above 0"
    if test in ("int", "intpos", "corners", "apt") and abs(v - round(v)) > 1e-9:
        return "it is not a whole number"
    if test == "int" and v < 0:
        return "it is below 0"
    if test == "intpos" and v < 1:
        return "it is below 1"
    if test == "corners" and v < 4:
        return "a room has at least 4 corners"
    if test == "apt" and not 1 <= v <= 5:
        return "the apartment types are 1 to 5 rooms"
    if test == "score" and not 0 <= v <= 100:
        return "a furniture score is 0 to 100"
    if test == "ratio" and v < 1:
        return "a room is at least as long as wide (a ratio of 1 or more)"
    if test == "grid":
        k = v / g
        if not v > 0 or abs(k - round(k)) > 1e-6:
            return f"the tools count this length in whole grid steps of {g:g} m"
    if test == "width" and not 0 < v <= _MAX_WIDTH_M + 1e-9:
        return f"the tools measure a width above 0 and up to {_MAX_WIDTH_M:g} m"
    return None


def read_line(x: dict) -> dict:
    """How the tools read the bold numbers of one line: {status: "tool" | "judge", why, values, changed, centre}.

    `values`: the numbers read, in the line's order and its unit (m, m², a count), when the tools use them (`changed`
    True: they differ from the master's numbers, `TOOL_NUMBERS`); None when the tools use their own numbers (the master's,
    or an older project's line that shows the centre-line numbers, `centre` True). `status` "judge" with the reason for a
    line without an id, an id the tools do not know, a number that cannot be read (a count of bold numbers that differs
    from the master's line, a unit the line cannot have), a number that makes no sense, or a changed number that is fixed
    in the tools; the tools then use their own numbers for their help verdict."""
    out = {"status": "tool", "why": None, "values": None, "changed": False, "centre": False}
    if not x.get("id"):
        return dict(out, status="judge", why=f"line {x['line']} has no id, so no tool can be mapped to it; judge it yourself")
    key = (x["file"], x["id"])
    if key not in TOOL_NUMBERS:
        return dict(out, status="judge", why="no tool knows this line (a line the project added or reworded under a new id); judge it yourself")
    if x.get("room_types") is not None and key[0] == "criteria":
        return _read_table_line(x, x["room_types"], out)
    own, tool = numbers(x), TOOL_NUMBERS[key]
    mine = [_norm(a) for a in own]
    if mine == [_norm(b) for b in tool]:
        return out
    earlier = CENTRE_LINE_NUMBERS.get(key)
    if earlier is not None and mine == [_norm(b) for b in earlier]:
        return dict(out, centre=True)
    spec = LINE_NUMBERS.get(key)
    help_ = "; the tools use their own numbers, so judge the line yourself with the tool's values below as a help"
    if spec is None:
        return dict(out, status="judge", why=(f"the line's numbers in bold ({', '.join(own) or 'none'}) differ from the numbers the tools use "
                                              f"({', '.join(tool) or 'none'}); the tools do not read numbers from this line, so judge it "
                                              "yourself with the tool's values below as a help"))
    if len(own) != len(spec):
        where = (" (its numbers stand elsewhere, e.g. in a table the tools do not read yet)" if not own else "")
        return dict(out, status="judge", why=(f"the line has {len(own)} number{'s' if len(own) != 1 else ''} in bold where the tools read "
                                              f"{len(spec)} ({', '.join(tool)}){where}: which is which cannot be told" + help_))
    vals, bad, fixed = [], [], []
    for k, (b, (kind, unit, test), t) in enumerate(zip(own, spec, tool)):
        v, why = _read_number(b, unit)
        if v is None:
            bad.append(why)
            continue
        if kind == "fixed":
            tv, _ = _read_number(t, unit)
            if tv is None or abs(v - tv) > 1e-9:
                fixed.append(f"'{b}' (the tools' {t})")
            vals.append(v)
            continue
        s = _sense(v, test, unit)
        if s:
            bad.append(f"'{b}': {s}")
        vals.append(v)
    if bad:
        return dict(out, status="judge", why="the tools cannot use the number" + ("s " if len(bad) > 1 else " ") + "; ".join(bad) + help_)
    if fixed:
        return dict(out, status="judge", why=f"the number{'s' if len(fixed) > 1 else ''} {', '.join(fixed)} {'are' if len(fixed) > 1 else 'is'} {FIXED_WHY}" + help_)
    if key == ("criteria", "min-room-width") and any(abs(vals[i] - vals[i + 1]) > 1e-9 for i in (0, 2, 4)):
        sq = ", ".join(f"{own[i]} by {own[i + 1]}" for i in (0, 2, 4) if abs(vals[i] - vals[i + 1]) > 1e-9)
        return dict(out, status="judge", why=f"the line gives a square of two different sides ({sq}); the tools read one width per square" + help_)
    return dict(out, values=vals, changed=True)


# The master's numbers of the four lines the table feeds, per room type (the order of `TOOL_NUMBERS`), to tell whether a
# table's numbers differ from them (`changed`).
_AREA_ORDER = ("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor")
_MAX_ORDER = ("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Bathroom", "WC", "Corridor", "Open kitchen")
_W_GROUPS = (("Living room", "Studio", "Bedroom", "Children", "Kitchen"), ("Bathroom", "Open kitchen"), ("WC", "Corridor"))


def master_sizes(lid: str) -> dict[str, float]:
    """{room type: the master's number} of min-room-area, min-room-width or max-room-area (inside the walls)."""
    vals = [_read_number(b, M2 if lid != "min-room-width" else "m")[0] for b in TOOL_NUMBERS[("criteria", lid)]]
    if lid == "min-room-area":
        return dict(zip(_AREA_ORDER, vals))
    if lid == "max-room-area":
        return dict(zip(_MAX_ORDER, vals))
    return {t: vals[2 * i] for i, grp in enumerate(_W_GROUPS) for t in grp}


def _read_table_line(x: dict, tbl: dict, out: dict) -> dict:
    """`read_line` of a line the table "Room types" feeds (H192): the numbers stand in the table (`roomtypes`); the line
    itself holds at most the number of kitchens (programme-rooms). `table` True, `kitchens` the number read (None: the
    line gives none, the kitchen rows then count like any other row), `note` a remark for the check, `changed` whether
    the table's sizes differ from the master's."""
    from . import roomtypes as RT
    lid = x["id"]
    own = numbers(x)
    help_ = "; the tools use their own numbers, so judge the line yourself with the tool's values below as a help"
    out = dict(out, table=True, kitchens=None, note=None)
    if lid == "programme-rooms":
        if len(own) == 1 or len(own) == len(TOOL_NUMBERS[("criteria", lid)]):
            b = own[0] if len(own) == 1 else own[8]
            v, why = _read_number(b, "")
            why = why or _sense(v, "int", "")
            if why:
                return dict(out, status="judge", why=f"the line's number of kitchens cannot be used: '{b}': {why}" + help_)
            out["kitchens"] = int(round(v))
            if len(own) > 1:
                out["note"] = ("the counts of this line are taken from the table Room types; of its numbers only the kitchens "
                               f"({b}) are read")
        elif own:
            return dict(out, status="judge", why=(f"the line has {len(own)} numbers in bold ({', '.join(own)}); next to the table Room types "
                                                  "it holds only the number of kitchens: which is which cannot be told" + help_))
        else:
            out["note"] = "the line gives no number of kitchens, so the kitchen rows of the table count like any other row"
    elif own:
        out["note"] = f"the numbers of this line ({', '.join(own)}) are not read: the table Room types holds them"
    probs = RT.line_problems(tbl, lid)
    if lid == "programme-rooms" and not probs:
        probs = RT.r1_args(RT.programme(tbl), out["kitchens"])[1]
    if probs:
        return dict(out, status="judge", why="; ".join(probs) + help_)
    if lid in ("min-room-area", "min-room-width", "max-room-area"):
        col = RT.TABLE_LINES[lid]
        ref = master_sizes(lid)
        got = RT.sizes(tbl, col, ref)
        out["changed"] = any(not isinstance(v, (int, float)) or abs(v - ref[t]) > 1e-9 for t, v in got.items())
    return out


def read_numbers(files: dict, file: str = "criteria") -> dict[str, dict]:
    """{line id: `read_line`} of every line with an id of `file` (ticked or not)."""
    return {x["id"]: read_line(x) for x in files.get(file) or [] if x.get("id")}
