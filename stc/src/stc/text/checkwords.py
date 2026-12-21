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
lacks (`BRIEF_LACKS`: the parts of a brief by the checker's ids, the name table `briefpart`). Without a row, on purpose: the status line
of a rule ("R2, R3: fail, pass: ..."), which the edit card never shows (it names the failing items instead,
`stc.text.reasons`), the zones' words and the furniture notes (a later merge).

`tests/unit/test_text_codes.py` holds each row against a sentence the checker really gives, and against the source of
the stamped files (a frame's fixed words must stand there).
"""
from __future__ import annotations

import re

from . import Coded, matched, message_of, say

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
]
# what a brief lacks is read by `line_why` itself (its parts are ids, named through a table)
_BRIEF_LACKS = re.compile(r"the brief lacks (?P<what>.+)", re.S)
# the fixed words each row stands on, and the stamped file that words them (the test reads the files for them)
SOURCES = {
    "floorplan/tools.py": ["the plan does not parse, so the checker could not judge this line", "the plan does not parse",
                           "the plan is malformed: ", "the plan is not in the cell form: ", "the checker cannot read this brief: ",
                           "the brief lacks ", "the checker could not compute ", "no maximum for the room types of ",
                           "the plan's zones could not be read", "no tool reports this line", " m2 > ",
                           " (room areas inside the walls, the maxima less the wall allowance)", " (room areas from the plan's cells)"],
}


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
