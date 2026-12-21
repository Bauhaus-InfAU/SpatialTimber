"""The checker's own words with their codes: the wrapper for the three stamped files.

`floorplan/tools.py`, `floorplan/zones.py` and `evals/lightspace.py` word what a check says of a line (its `why`), and
their bytes stamp every stored fact (`tools.tools_stamp`), so nothing is written into them for a second language. This
module names their sentences from outside instead, by pattern: `line_why(why)` gives the same string (a
`stc.text.Coded`) with the code of the first row of `LINE_WHY` that reads it, and `stc.text.matched` keeps a code only
when the code's English template, filled with what the pattern read, gives the string again byte for byte. A sentence
no row reads stays as it is, without a code, and a page shows its English.

What has a row today: the frames a visitor meets when a plan cannot be judged or a size is over its maximum (the plan
malformed, not in the cell form, not parsed, the brief unreadable or lacking a field, a rule not computed, one room
over its maximum area, no tool for a line). What a frame carries after its colon (`what`: the checker's own list of
problems) is passed on as it is and stays English inside the German frame; the one list that is named is what a brief
lacks (`BRIEF_LACKS`: the parts of a brief by the checker's ids, the name table `briefpart`). Why a line does not
apply to a plan has its rows too: the plan has no zone of the line's type ("the plan has no loggia", the zone named by
the table `roomlow`), no bedroom or children's room, no room a design rule concerns ("BEDL: not applicable: ..."), and
a zone whose facade cannot be told ("loggia 'g': the brief gives no edge kinds, ..."). Without a row, on purpose: the
status line of a rule ("R2, R3: fail, pass: ..."), which the edit card never shows (it names the failing items
instead, `stc.text.reasons`), the zones' other words and the furniture notes (a later merge).

`fail_words(words)` reads what a failed line says of the whole apartment, for a mark on the plan and a compliance
table: the status line without its head ("R1: fail: "), part by part (`FAIL_WORDS`: a room of the programme that is
missing, a zone type counted wrong, the living area under or over its limit; the words of `floorplan/tools.py` and
`floorplan/extra_checks.py`, read from outside as the rest).

`tests/unit/test_text_codes.py` holds each row against a sentence the checker really gives, and against the source of
the stamped files (a frame's fixed words must stand there).
"""
from __future__ import annotations

import re

from . import Coded, matched, message_of, names, say

# (the sentence's pattern, its code). The fixed words of each pattern are the checker's, letter for letter.
LINE_WHY = [
    (re.compile(r"the plan does not parse, so the checker could not judge this line"), "check.why.no_parse.line"),
    (re.compile(r"the plan does not parse"), "check.why.no_parse"),
    (re.compile(r"the plan does not parse: (?P<what>.+)", re.S), "check.why.no_parse.what"),
    (re.compile(r"the plan is malformed: (?P<what>.+)", re.S), "check.why.malformed"),
    (re.compile(r"the plan is not in the cell form: (?P<what>.+)", re.S), "check.why.not_cells"),
    (re.compile(r"the checker cannot read this brief: (?P<what>.+)", re.S), "check.why.brief"),
    (re.compile(r"the checker could not compute (?P<rules>.+)"), "check.why.not_computed"),
    (re.compile(r"no maximum for the room types of (?P<rooms>.+)"), "check.why.no_maximum"),
    (re.compile(r"the plan's zones could not be read"), "check.why.zones_unreadable"),
    (re.compile(r"no tool reports this line"), "check.why.no_tool"),
    (re.compile(r"(?P<c>\S) (?P<type>[^;]+?) (?P<a>[\d.]+) m2 > (?P<mx>[\d.]+) m2 \(room areas inside the walls, the maxima less the wall allowance\)"),
     "check.why.max_area.inside"),
    (re.compile(r"(?P<c>\S) (?P<type>[^;]+?) (?P<a>[\d.]+) m2 > (?P<mx>[\d.]+) m2 \(room areas from the plan's cells\)"),
     "check.why.max_area.cells"),
    # why a line does not apply to a plan (the verdict "not applicable"; a measure's `not_applicable`)
    (re.compile(r"the plan has no bedroom or children's room"), "check.why.no_sleeping"),
    (re.compile(r"(?P<rules>[\w', ]+): not applicable: the plan has no bedroom or no children's room"), "check.why.na.bedl"),
    (re.compile(r"(?P<rules>[\w', ]+): not applicable: the plan has no separate kitchen \(none, or every kitchen open\)"), "check.why.na.kopen"),
    (re.compile(r"(?P<rules>[\w', ]+): not applicable: the plan has no room it concerns"), "check.why.na.no_room"),
    (re.compile(r"(?P<zone>[^':;]+) '(?P<c>[^'\s])': the brief gives no edge kinds, so no facade is known"), "check.why.zone_no_facade"),
    (re.compile(r"the plan has no (?P<zone>[^':;]+)"), "check.why.no_zone"),
]
# what a brief lacks is read by `line_why` itself (its parts are ids, named through a table)
_BRIEF_LACKS = re.compile(r"the brief lacks (?P<what>.+)", re.S)
# the fixed words each row stands on, and the stamped file that words them (the test reads the files for them)
SOURCES = {
    "floorplan/tools.py": ["the plan does not parse, so the checker could not judge this line", "the plan does not parse",
                           "the plan is malformed: ", "the plan is not in the cell form: ", "the checker cannot read this brief: ",
                           "the brief lacks ", "the checker could not compute ", "no maximum for the room types of ",
                           "the plan's zones could not be read", "no tool reports this line", " m2 > ",
                           " (room areas inside the walls, the maxima less the wall allowance)", " (room areas from the plan's cells)",
                           "the plan has no bedroom or children's room", ": not applicable: ", "the plan has no bedroom or no children's room",
                           "the plan has no separate kitchen (none, or every kitchen open)", "the plan has no room it concerns",
                           "the plan has no {zname.lower()}", "{zname.lower()} '{g['char']}': {g['why']}",
                           # the failed lines' words of the whole apartment (`FAIL_WORDS`)
                           " is missing (the table Room types{where})", " in a {apt[0]}-room apartment",
                           " zone(s) where the table asks for {ask} in a {apt[0]}-room apartment", "at least {lo}", "{lo} to {hi}"],
    "floorplan/zones.py": ["the brief gives no edge kinds, so no facade is known"],
}
# the same for a file that is not stamped (its words may change; the test still holds each row against them)
SOURCES_MORE = {
    "floorplan/extra_checks.py": ["living area {area:g} {M2}{half} is below {lim[0]:g} {M2}", "living area {area:g} {M2}{half} is above {top:g} {M2} for {n} room{'s' if n > 1 else ''}{on_top}",
                                  " (the loggia's {out:g} {M2} counted with half)", " ({lim[n]:g} {M2} and the loggia's counted {allow:g} {M2})"],
}

# What a failed line says of the whole apartment, part by part (`fail_words`). A room is named by the room types
# table's row (`roomtypes.SHOWN`: "Separate kitchen"), sent as the row's id for the name table `roomtype`.
_N = r"-?\d+(?:\.\d+)?"
_HALF = rf" \(the loggia's (?P<out>{_N}) m² counted with half\)"
_TOP = rf" \((?P<base>{_N}) m² and the loggia's counted (?P<allow>{_N}) m²\)"
FAIL_WORDS = [
    (re.compile(r"a (?P<room>[^()]+?) is missing \(the table Room types in a (?P<n>\d)-room apartment\)"), "check.fail.room_missing.apt"),
    (re.compile(r"a (?P<room>[^()]+?) is missing \(the table Room types\)"), "check.fail.room_missing"),
    (re.compile(r"(?P<n>\d+) (?P<zone>[^':;]+?) zone\(s\) where the table asks for at least (?P<lo>\d+) in a (?P<k>\d)-room apartment"), "check.fail.zone_count.min"),
    (re.compile(r"(?P<n>\d+) (?P<zone>[^':;]+?) zone\(s\) where the table asks for (?P<lo>\d+) to (?P<hi>\d+) in a (?P<k>\d)-room apartment"), "check.fail.zone_count.range"),
    (re.compile(r"(?P<n>\d+) (?P<zone>[^':;]+?) zone\(s\) where the table asks for (?P<lo>\d+) in a (?P<k>\d)-room apartment"), "check.fail.zone_count"),
    (re.compile(rf"living area (?P<a>{_N}) m² is below (?P<lim>{_N}) m²"), "check.fail.living.below"),
    (re.compile(rf"living area (?P<a>{_N}) m²{_HALF} is below (?P<lim>{_N}) m²"), "check.fail.living.below.half"),
    (re.compile(rf"living area (?P<a>{_N}) m² is above (?P<top>{_N}) m² for (?P<n>\d+) rooms?"), "check.fail.living.above"),
    (re.compile(rf"living area (?P<a>{_N}) m²{_HALF} is above (?P<top>{_N}) m² for (?P<n>\d+) rooms?"), "check.fail.living.above.half"),
    (re.compile(rf"living area (?P<a>{_N}) m² is above (?P<top>{_N}) m² for (?P<n>\d+) rooms?{_TOP}"), "check.fail.living.above.top"),
    (re.compile(rf"living area (?P<a>{_N}) m²{_HALF} is above (?P<top>{_N}) m² for (?P<n>\d+) rooms?{_TOP}"), "check.fail.living.above.half.top"),
]
# the head of a rule's status line: "R1: fail: ", "R2, R3: fail, pass: "
_STATUS_HEAD = re.compile(r"[\w']+(?:, [\w']+)*: (?:pass|fail|not_applicable|not_computable)(?:, (?:pass|fail|not_applicable|not_computable))*: ")
_PARTS = re.compile(r"; (?:zones: )?")


# the row whose `what` is a list of ids: the parts of a brief a line needs (`tools._has`: orientation, edges, entrance,
# apartment_type), joined with ", " by the checker and sent as a list, so each is named in the language shown. The one
# code whose English names an id for a reader too (the table `briefpart`: "apartment type" for apartment_type), so its
# English can differ from the checker's words: `shown` gives the English a page shows, the checker's words stay as
# they are wherever they are stored or compared.
BRIEF_LACKS = "check.why.brief_lacks"


def line_why(why):
    """A check line's `why` with its code (a `Coded`), or as it is when no row of `LINE_WHY` reads it. None stays None.
    What a brief lacks carries its parts as a list ("the brief lacks orientation, edges": `what` = ["orientation",
    "edges"]), each an id of the checker, named by the table `briefpart`; the string stays the checker's."""
    out = matched(why, LINE_WHY) if isinstance(why, str) else why
    if isinstance(out, Coded) and out.code is not None:
        return out
    m = _BRIEF_LACKS.fullmatch(out) if isinstance(out, str) else None
    if m is not None:
        parts = m.group("what").split(", ")
        if say(BRIEF_LACKS, {"what": parts}, "en", {}) == out:      # the ids as they are give the checker's words again
            coded = Coded(out)
            coded.code, coded.params = BRIEF_LACKS, {"what": parts}
            return coded
    return out


def _fail_part(part: str):
    """One part of a failed line's words with its code (`FAIL_WORDS`, then `LINE_WHY`), or as it is."""
    from . import _coded, _read_value
    for rx, code in FAIL_WORDS:
        m = rx.fullmatch(part)
        if m is None:
            continue
        params = {k: _read_value(v) for k, v in m.groupdict().items() if v is not None}
        if "room" in params:       # the table's row by its id: "Separate kitchen" is the row Kitchen
            ids = {name: i for i, name in names("en")["roomtype"].items()}
            params["room"] = ids.get(params["room"], params["room"])
        out = _coded(part, code, params, False)
        if isinstance(out, Coded):
            return out
    return line_why(part)


def fail_words(words) -> list:
    """[{text, code, params}] of what a failed line says of the whole apartment (`words`: the line's `why`, or the
    part of it a compliance table shows), for a mark on the plan and a table's row: the whole words where a row of
    `LINE_WHY` reads them ("the plan has no storage room"), else the status line without its head, part by part ("R1:
    fail: a WC is missing (...); zones: 0 loggia zone(s) where ..." gives two messages). A page joins the parts with
    "; " and shows them in its language only when every part has a code. Words no row reads: the one message without a
    code; [] for no words."""
    if not isinstance(words, str) or not words:
        return []
    whole = line_why(words)
    if isinstance(whole, Coded) and whole.code is not None:
        return [line_why_code(words)]
    head = _STATUS_HEAD.match(words)
    parts = [_fail_part(x) for x in _PARTS.split(words[head.end():] if head else words)]
    if not any(isinstance(x, Coded) and x.code is not None for x in parts):
        return [message_of(words)]
    return [message_of(x) for x in parts]


def shown(why):
    """A check line's `why` as an English page shows it: the checker's words, except what a brief lacks, whose parts
    are named by the English table `briefpart` ("the brief lacks apartment type, entrance"). None stays None."""
    c = line_why(why)
    return say(c.code, c.params, "en") if isinstance(c, Coded) and c.code == BRIEF_LACKS else why


def line_why_code(why) -> dict | None:
    """{text, code, params} of a check line's `why` (`code` None for words without a row); None for no words. `text`
    is the English a page shows (`shown`)."""
    m = message_of(line_why(why))
    return m if m is None or m["code"] != BRIEF_LACKS else dict(m, text=shown(why))
