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
a zone whose facade cannot be told ("loggia 'g': the brief gives no edge kinds, ..."). `line_why` has no row for the
status line of a rule ("R2, R3: fail, pass: ..."): the edit card never shows it (it names the failing items instead,
`stc.text.reasons`), and the designing agent reads it in the check's own text, so the stored `why` stays the
checker's English.

`why_codes(why)` reads a whole `why` for a page that shows it (the Check tab), part by part as the checker joins them
with "; ": a rule's status line (its head "R2, R3: fail, pass" by the name table `checkstatus`, the words after it by
`ITEM_WORDS`: a room under its minimum area or width, kitchens counted wrong, rooms the table does not allow, what
the furniture finds no place for and the sizes it needs, and what each design rule says: a hall on the facade, a
sleeping room reached through another room, the entrance into a room that is no hall, a private room open to another,
a wall jog, a hall with much floor per door, a children's room larger than the bedroom, a closed kitchen off the living
room), the zone counts after "zones: ", a note in brackets at its end (`NOTES`), a zone line's rows ("loggia
'g': 4.375 m of facade (S 4.375 m)": facade, entry, depth, area), a goal's measures ("zoning-paths: the plan has no
bedroom or children's room; door-depth: ..."), and the open kitchen's definition. Every part gets a code or none
does: a page shows the German only when every part has one. Without a row still: the notes on a brief's programme and
on zones outside the rooms, a line whose numbers differ from the tools', and the furniture notes. The FAIL lines of a
check, which name variables of the checker, have a module of their own (`stc.text.failures`).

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
    # a line that is met or reported, a line no tool knows, and why a measure has no value for a plan
    (re.compile(r"the value is reported; a goal has no pass or fail"), "check.why.reported"),
    (re.compile(r"every room at or below its maximum \(room areas inside the walls, the maxima less the wall allowance\)"), "check.why.max_area.ok.inside"),
    (re.compile(r"every room at or below its maximum \(room areas from the plan's cells\)"), "check.why.max_area.ok.cells"),
    (re.compile(r"no tool knows this line \(a line the project added or reworded under a new id\); judge it yourself"), "check.why.unknown_line"),
    (re.compile(r"the access graph has no entrance room"), "check.why.no_entrance_room"),
    (re.compile(r"the furniture program did not run"), "check.why.furniture_not_run"),
    (re.compile(r"the computation failed: (?P<what>.+)", re.S), "check.why.failed"),
    (re.compile(r"no tool computes this line"), "check.why.no_measure_tool"),
    (re.compile(r"the brief gives windows, but the tools use their window model \(every straight piece of a room's outside wall of at least "
                r"1\.25 m\); judge the line with the given windows yourself, the tool's value is a help"), "check.why.window_note"),
    (re.compile(r"the archive's measure code cannot read this brief: (?P<what>.+)", re.S), "check.why.measure_brief"),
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
                           " zone(s) where the table asks for {ask} in a {apt[0]}-room apartment", "at least {lo}", "{lo} to {hi}",
                           # the third round: whole sentences, a status line's items and notes, the open kitchen's definition
                           "the value is reported; a goal has no pass or fail", "every room at or below its maximum",
                           "the access graph has no entrance room", "the furniture program did not run", "the computation failed: ",
                           "no tool computes this line", "the brief gives windows, but the tools use their window model (every straight piece of a room's outside ",
                           "wall of at least 1.25 m); judge the line with the given windows yourself, the tool's value is a help",
                           "the archive's measure code cannot read this brief: ", "; zones: ", " m² is below {p:g} m²", " m wide, below ",
                           " kitchens where the line asks for exactly {p}", "rooms the table does not allow", " nowhere",
                           "the furniture program places every piece of this room type in", " is not furnished: the {o['a']} and the {o['b']} overlap by {o['m2']:g} m² ",
                           "(the furniture program found no free place for one of them and put it on the other)",
                           ": the furniture program answered with an error: ", "; judge yourself",
                           "the TARGET line: valid, every furnished room complete, score >= the gate",
                           "with a fixed entrance (or only the building's door) the door wall is exactly those sides",
                           "the definition of an open kitchen (a longest straight opening toward the living room or studio of at least 2.5 m), ",
                           "read, never failed: ", ": an open kitchen", ": a closed kitchen (its own window, the width of a kitchen)"],
    "floorplan/zones.py": ["the brief gives no edge kinds, so no facade is known", " m of facade (", "no piece of the zone's outline is facade",
                           "entered from ", ", the line asks for the {names}", "no door of the plan leads into '{ch}'", " (nor an opening)",
                           "; the line asks for an entry from the {names}", "depth (clear width) {depth:g} m, at least {t['min_depth_m']:g} m",
                           "area {area:g} m2, at least {t['min_area_m2']:g} m2"],
}
# the same for a file that is not stamped (its words may change; the test still holds each row against them)
SOURCES_MORE = {
    "floorplan/extra_checks.py": ["living area {area:g} {M2}{half} is below {lim[0]:g} {M2}", "living area {area:g} {M2}{half} is above {top:g} {M2} for {n} room{'s' if n > 1 else ''}{on_top}",
                                  " (the loggia's {out:g} {M2} counted with half)", " ({lim[n]:g} {M2} and the loggia's counted {allow:g} {M2})",
                                  # the fifth round: every other verdict of the studio's own checks (`OWN_WORDS`)
                                  " within {lim[0]:g} to {top:g} {M2}{on_top}", "the line gives no maximum for an apartment of {n} rooms", "the plan's rooms were not measured",
                                  "the floor inside the walls of room '{r.get('char')}' was not measured", "the apartment's number of rooms is not known",
                                  "the doors and openings of the plan were not measured", "the room behind the entrance is not known",
                                  "no room is reached only through a bedroom or children's room", " reached only through {name(h['room'])}",
                                  "every bathroom and WC is entered from the hall only", ": the line holds from {n0} rooms on", " is entered from ", " has no door",
                                  "every loggia is entered from the living room or the studio", "the plan's zones were not measured",
                                  "the area of loggia '{z.get('char')}' was not measured", "loggia of {round(largest, 2):g} {M2}, at most {top:g} {M2} for {rooms}",
                                  " {M2}, above {top:g} {M2} for {rooms}", "the check could not run ("],
    "floorplan/designfiles.py": ["no tool knows this line (a line the project added or reworded under a new id); judge it yourself"],
    "floorplan/cells.py": [" with the door at a corner", " with the door in the middle of its wall", "(squares along the window wall x deep, the door "],
    "evals/rules.py": [" m of outside wall; a hall lies away from the facade", " is reached only through the ", "the entrance opens into the ",
                       ", not into a hall (a ", "rooms on the entrance opens into a hall, which may be open to the living room)", " is open to the ",
                       "; it is enclosed by walls with doors only", "a wall steps aside by ", " (grid units); walls continue on one line or ", "step by more",
                       " m² of floor per door or opening it serves ", " doors and openings); at most ", " is larger than the ",
                       "; the bedroom is the largest bedroom (swap the two labels)", " is reached only from the ", " and is closed to it (",
                       "its widest straight opening toward it is ", "it has only a door", "; open it as an open kitchen or give it a door to the hall"],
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

# ---------------------------------------------------------------------------- a status line, part by part --
# What stands after a status line's head and in a zone line's row (`why_codes`, `fail_words`): (pattern, code, how a
# group is read). A group is a number or words as written unless it is named here: "roomtype", "roomlow", "room" and
# "piece" give the id of the name the checker wrote (a name the table does not have: the row does not read the part,
# so no German sentence carries an English name); "list:<kind>" the same for names joined with ", "; "sizes" a
# sentence of its own ("7 x 8 or 8 x 7": `check.sizes.<n>`); "compass" the facade's pieces, one slot each ("N 2.5 m,
# W 1.875 m": d1, v1, d2, v2, and the code ends in their number).
_ROOM = r"(?P<room>[A-Z][^:;()]*?)"
_C = r"'(?P<c>[^'\s])'"
_PIECE = r"[A-Za-z]\w*"
_SZ = r"\d+ x \d+(?: or \d+ x \d+)*"
_DIRS = rf"[NESW] {_N} m(?:, [NESW] {_N} m)*"
_OPEN_IT = "open it as an open kitchen or give it a door to the hall"
_KITCHEN = "a closed kitchen \\(its own window, the width of a kitchen\\)"


def _low(group: str) -> str:
    """A room in small letters inside a sentence ("the living room 'd'"), as the group `group`."""
    return rf"(?P<{group}>[A-Za-z][^:;()0-9]*?)"


ITEM_WORDS = [
    (re.compile(rf"{_ROOM} {_C} (?P<v>{_N}) m² is below (?P<p>{_N}) m²"), "check.item.area_below", {"room": "roomtype"}),
    (re.compile(rf"{_ROOM} {_C} is (?P<v>{_N}) m wide, below (?P<p>{_N}) m"), "check.item.width_below", {"room": "roomtype"}),
    (re.compile(r"(?P<v>\d+) kitchens where the line asks for exactly (?P<p>\d+)"), "check.item.kitchens", {}),
    (re.compile(r"rooms the table does not allow in a (?P<n>\d)-room apartment: (?P<rooms>.+)"), "check.item.not_allowed.apt", {"rooms": "list:roomtype"}),
    (re.compile(r"rooms the table does not allow: (?P<rooms>.+)"), "check.item.not_allowed", {"rooms": "list:roomtype"}),
    (re.compile(rf"{_ROOM} {_C}: the (?P<p1>{_PIECE}) fits nowhere"), "check.item.furniture.1", {"room": "roomtype", "p1": "piece"}),
    (re.compile(rf"{_ROOM} {_C}: the (?P<p1>{_PIECE}), the (?P<p2>{_PIECE}) fit nowhere"), "check.item.furniture.2",
     {"room": "roomtype", "p1": "piece", "p2": "piece"}),
    (re.compile(rf"{_ROOM} {_C}: the (?P<p1>{_PIECE}), the (?P<p2>{_PIECE}), the (?P<p3>{_PIECE}) fit nowhere"), "check.item.furniture.3",
     {"room": "roomtype", "p1": "piece", "p2": "piece", "p3": "piece"}),
    (re.compile(rf"the furniture program places every piece of this room type in (?P<corner>{_SZ}) with the door at a corner; (?P<middle>{_SZ}) "
                r"with the door in the middle of its wall \(squares along the window wall x deep, the door opposite the window wall\)"),
     "check.item.furniture.sizes", {"corner": "sizes", "middle": "sizes"}),
    (re.compile(rf"{_ROOM} {_C} is not furnished: the (?P<a>{_PIECE}) and the (?P<b>{_PIECE}) overlap by (?P<m2>{_N}) m² "
                r"\(the furniture program found no free place for one of them and put it on the other\)"),
     "check.item.furniture.overlap", {"room": "roomtype", "a": "piece", "b": "piece"}),
    (re.compile(rf"{_ROOM} {_C}: the furniture program answered with an error: (?P<error>.+)"), "check.item.furniture.error", {"room": "roomtype"}),
    (re.compile(rf"{_ROOM} {_C} has (?P<m>{_N}) m of outside wall; a hall lies away from the facade"), "check.item.hall_facade", {"room": "roomtype"}),
    (re.compile(rf"{_ROOM} {_C} is reached only through the (?P<via>[a-z][^':;()]*?) '(?P<d>[^'\s])'"), "check.item.sleep_through",
     {"room": "roomtype", "via": "roomlow"}),
    # the other design rules' words (`rules.builtin_design`: ENTH, ENCL, JOG, HALLD, BEDL, KOPEN)
    (re.compile(rf"the entrance opens into the {_low('a')} {_C}, not into a hall \(a (?P<n>\d)-room apartment; from (?P<p>\d+) rooms on the entrance opens "
                r"into a hall, which may be open to the living room\)"), "check.item.entrance_hall", {"a": "roomlow"}),
    (re.compile(rf"{_ROOM} {_C} is open to the {_low('a')} '(?P<d>[^'\s])'; it is enclosed by walls with doors only"), "check.item.open.1",
     {"room": "roomtype", "a": "roomlow"}),
    (re.compile(rf"{_ROOM} {_C} is open to the {_low('a')} '(?P<d>[^'\s])' and the {_low('b')} '(?P<e>[^'\s])'; it is enclosed by walls with doors only"),
     "check.item.open.2", {"room": "roomtype", "a": "roomlow", "b": "roomlow"}),
    (re.compile(rf"a wall steps aside by (?P<v>{_N}) m at (?P<at>\[[^\]]*\]) \(grid units\); walls continue on one line or step by more"),
     "check.item.wall_jog", {}),
    (re.compile(rf"{_ROOM} {_C} has (?P<v>{_N}) m² of floor per door or opening it serves \((?P<a>{_N}) m², (?P<n>\d+) doors and openings\); "
                rf"at most (?P<p>{_N}) m²"), "check.item.hall_per_door", {"room": "roomtype"}),
    (re.compile(rf"{_ROOM} {_C} \((?P<v>{_N}) m²\) is larger than the {_low('b')} '(?P<d>[^'\s])' \((?P<p>{_N}) m²\); the bedroom is the largest "
                r"bedroom \(swap the two labels\)"), "check.item.children_larger", {"room": "roomtype", "b": "roomlow"}),
    (re.compile(rf"{_ROOM} {_C} is reached only from the {_low('a')} '(?P<d>[^'\s])' and is closed to it \(it has only a door\); {_OPEN_IT}"),
     "check.item.kitchen_closed.door", {"room": "room", "a": "roomlow"}),
    (re.compile(rf"{_ROOM} {_C} is reached only from the {_low('a')} '(?P<d>[^'\s])' and is closed to it \(its widest straight opening toward it is "
                rf"(?P<m>{_N}) m\); {_OPEN_IT}"), "check.item.kitchen_closed.opening", {"room": "room", "a": "roomlow"}),
    # a zone line's row, after "loggia 'g': " (`zones.judge`: facade, entry, depth, area)
    (re.compile(rf"(?P<tot>{_N}) m of facade \((?P<dirs>{_DIRS})\)"), "check.zone.facade", {"dirs": "compass"}),
    (re.compile(r"no piece of the zone's outline is facade"), "check.zone.no_facade", {}),
    (re.compile(rf"entered from '(?P<f>[^'\s])' \((?P<ftype>[^(),]+), (?P<w>{_N}) m\)"), "check.zone.entry", {"ftype": "room"}),
    (re.compile(rf"entered from '(?P<f>[^'\s])' \((?P<ftype>[^(),]+), (?P<w>{_N}) m open\)"), "check.zone.entry.open", {"ftype": "room"}),
    (re.compile(r"entered from '(?P<f>[^'\s])' \((?P<ftype>[^(),]+)\), the line asks for the (?P<want>[^(),;]+)"), "check.zone.entry.wrong",
     {"ftype": "room", "want": "room"}),
    (re.compile(r"entered from '(?P<f>[^'\s])' \((?P<ftype>[^(),]+)\), the line asks for the (?P<want>[^(),;]+?) or (?P<want2>[^(),;]+)"),
     "check.zone.entry.wrong.2", {"ftype": "room", "want": "room", "want2": "room"}),
    (re.compile(rf"no door of the plan leads into {_C}; the line asks for an entry from the (?P<want>[^(),;]+)"), "check.zone.entry.none", {"want": "room"}),
    (re.compile(rf"no door of the plan leads into {_C}; the line asks for an entry from the (?P<want>[^(),;]+?) or (?P<want2>[^(),;]+)"),
     "check.zone.entry.none.2", {"want": "room", "want2": "room"}),
    (re.compile(rf"no door of the plan leads into {_C} \(nor an opening\); the line asks for an entry from the (?P<want>[^(),;]+)"),
     "check.zone.entry.none.open", {"want": "room"}),
    (re.compile(rf"no door of the plan leads into {_C} \(nor an opening\); the line asks for an entry from the (?P<want>[^(),;]+?) or (?P<want2>[^(),;]+)"),
     "check.zone.entry.none.open.2", {"want": "room", "want2": "room"}),
    (re.compile(rf"depth \(clear width\) (?P<d>{_N}) m, at least (?P<m>{_N}) m"), "check.zone.depth", {}),
    (re.compile(rf"area (?P<a>{_N}) m2, at least (?P<m>{_N}) m2"), "check.zone.area", {}),
    (re.compile(r"judge yourself"), "check.judge_yourself", {}),
    # the open kitchen's definition: one part per kitchen
    (re.compile(rf"kitchen {_C} opens onto '(?P<o>[^'\s])' over (?P<m>{_N}) m: an open kitchen"), "check.okdef.open", {}),
    (re.compile(rf"kitchen {_C} opens over (?P<m>{_N}) m: {_KITCHEN}"), "check.okdef.closed", {}),
    (re.compile(rf"kitchen {_C} opens over (?P<m>{_N}) m onto '(?P<o>[^'\s])': {_KITCHEN}"), "check.okdef.closed.onto", {}),
]
# The studio's own checks (`floorplan/extra_checks.py`, no stamped file): what they say of a line that is met, not met or
# without a verdict, for the Check tab (`stc_studio.sheet.OwnChecks`), a compliance table and a mark on the plan. The
# living area under or over its limit has its rows in `FAIL_WORDS`, "the plan has no loggia" in `LINE_WHY`.
_A, _B, _E = _ROOM.replace("room", "a"), _ROOM.replace("room", "b"), _ROOM.replace("room", "e")
_IN = r"(?P<n>\d+) rooms?"
OWN_WORDS = [
    (re.compile(rf"living area (?P<a>{_N}) m² within (?P<lo>{_N}) to (?P<top>{_N}) m²"), "check.own.living", {}),
    (re.compile(rf"living area (?P<a>{_N}) m²{_HALF} within (?P<lo>{_N}) to (?P<top>{_N}) m²{_TOP}"), "check.own.living.half", {}),
    (re.compile(r"the line gives no maximum for an apartment of (?P<n>\d+) rooms"), "check.own.living.no_maximum", {}),
    (re.compile(r"the plan's rooms were not measured"), "check.own.rooms_unmeasured", {}),
    (re.compile(rf"the floor inside the walls of room {_C} was not measured"), "check.own.room_unmeasured", {}),
    (re.compile(r"the apartment's number of rooms is not known"), "check.own.no_rooms_known", {}),
    (re.compile(r"the doors and openings of the plan were not measured"), "check.own.doors_unmeasured", {}),
    (re.compile(r"the room behind the entrance is not known"), "check.own.entrance_unknown", {}),
    (re.compile(r"no room is reached only through a bedroom or children's room"), "check.own.walk", {}),
    (re.compile(rf"{_A} {_C} reached only through (?P<via>[A-Z][^:;()]*?) '(?P<v>[^'\s])'"), "check.own.walk.1", {"a": "roomtype", "via": "roomtype"}),
    (re.compile(rf"{_A} {_C}, {_B} '(?P<d>[^'\s])' reached only through (?P<via>[A-Z][^:;()]*?) '(?P<v>[^'\s])'"), "check.own.walk.2",
     {"a": "roomtype", "b": "roomtype", "via": "roomtype"}),
    (re.compile(r"every bathroom and WC is entered from the hall only"), "check.own.sanitary", {}),
    (re.compile(rf"an apartment of {_IN}: the line holds from (?P<k>\d+) rooms on"), "check.own.sanitary.from", {}),
    (re.compile(rf"{_A} {_C} is entered from {_B} '(?P<d>[^'\s])'"), "check.own.entered.1", {"a": "roomtype", "b": "roomtype"}),
    (re.compile(rf"{_A} {_C} is entered from {_B} '(?P<d>[^'\s])', {_E} '(?P<f>[^'\s])'"), "check.own.entered.2", {"a": "roomtype", "b": "roomtype", "e": "roomtype"}),
    (re.compile(rf"{_A} {_C} has no door"), "check.own.no_door", {"a": "cellrow"}),
    (re.compile(r"every loggia is entered from the living room or the studio"), "check.own.loggia", {}),
    (re.compile(rf"Loggia {_C} is entered from (?P<rooms>[A-Z][^:;()']*(?:'s [^:;()']*)?)"), "check.own.loggia.entered", {"rooms": "list:cellrow"}),
    (re.compile(r"the plan's zones were not measured"), "check.own.zones_unmeasured", {}),
    (re.compile(rf"the area of loggia {_C} was not measured"), "check.own.loggia_unmeasured", {}),
    (re.compile(rf"loggia of (?P<a>{_N}) m², at most (?P<top>{_N}) m² for {_IN}"), "check.own.loggia_max", {}),
    (re.compile(rf"Loggia {_C} has (?P<a>{_N}) m², above (?P<top>{_N}) m² for {_IN}"), "check.own.loggia_max.over", {}),
    (re.compile(r"the check could not run \((?P<why>.+)\)", re.S), "check.own.not_run", {}),
    (re.compile(r"no measurements are stored for this plan, so the line has not been measured"), "check.own.no_facts", {}),
]
# a sentence around another: the open kitchen's definition before its first kitchen, a zone's row, a goal's measure
WRAPS = [
    (re.compile(r"the definition of an open kitchen \(a longest straight opening toward the living room or studio of at least 2\.5 m\), read, "
                r"never failed: (?P<first>.+)", re.S), "check.okdef", "first"),
    (re.compile(r"(?P<zone>[a-z][a-z ]*?) '(?P<c>[^'\s])': (?P<why>.+)", re.S), "check.zone.row", "why"),
    (re.compile(r"(?P<measure>[a-z]+(?:-[a-z0-9]+)+): (?P<why>.+)", re.S), "check.measure_why", "why"),
]
# a note in brackets at the end of a status line (`tools.CRITERIA_RULES`), by its whole words
NOTES = {
    "the TARGET line: valid, every furnished room complete, score >= the gate": "check.note.target",
    "with a fixed entrance (or only the building's door) the door wall is exactly those sides": "check.note.door_wall",
}
# the head of a status line with its ends: nothing, ": " before the words, "; " before the zone counts
_HEAD = re.compile(r"(?P<rules>[\w']+(?:, [\w']+)*): (?P<st>(?:pass|fail|not_applicable|not_computable)(?:, (?:pass|fail|not_applicable|not_computable))*)")
_ZONES = "zones: "
# why a design rule does not apply, without "not applicable" (a page that says so itself: `na_short`)
NA_SHORT = {"check.why.na.bedl": "check.why.na.bedl.short", "check.why.na.kopen": "check.why.na.kopen.short",
            "check.why.na.no_room": "check.why.na.no_room.short"}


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
    body, notes = _without_notes(words[head.end():] if head else words)
    pieces = _PARTS.split(body)
    parts, i = [], 0
    while i < len(pieces):          # a part may hold "; " itself (the furniture's sizes): the shortest run a row reads
        for j in range(i + 1, len(pieces) + 1):
            got = _part_coded("; ".join(pieces[i:j]))
            if got is not None:
                parts.append(got)
                i = j
                break
        else:
            parts.append(pieces[i])
            i += 1
    if not any(isinstance(x, Coded) and x.code is not None for x in parts):
        return [message_of(words)]
    last = _with_notes(parts[-1], notes) if isinstance(parts[-1], Coded) else None      # the note at the end stays with the last part
    parts[-1] = last if last is not None else "".join([parts[-1], *(f" ({n})" for n in reversed(notes))])
    return [message_of(x) for x in parts]


def _without_notes(text: str) -> tuple:
    """(`text` without the notes in brackets at its end, the notes, the last one first): the notes of `NOTES`."""
    notes = []
    while True:
        note = next((n for n in NOTES if text.endswith(f" ({n})")), None)
        if note is None:
            return text, notes
        notes.append(note)
        text = text[:-len(note) - 3]


def _with_notes(part, notes: list):
    """A part with the notes around it again ("D1a: pass (the TARGET line: ...)"), a `Coded`; None when it is none."""
    for note in reversed(notes):       # the innermost note first
        inner = _made(note, NOTES[note], {})
        part = _made(f"{part} ({note})", "check.noted", {"line": message_of(part), "note": message_of(inner)}) if inner is not None and part is not None else None
    return part


def _made(text: str, code: str, params: dict):
    """`text` as a `Coded` when the code's English gives it again, else None."""
    from . import _coded
    out = _coded(text, code, params, False)
    return out if isinstance(out, Coded) else None


def _id_of(kind: str, name: str):
    """The id a name table's slot takes for a name the checker wrote, None for a name the table does not have: a room
    types table's row ("Separate kitchen" is the row Kitchen), a room or a zone in small letters, a room type or a
    furniture piece by its own id."""
    from . import _doc
    if kind == "roomtype":
        return {n: i for i, n in names("en")["roomtype"].items()}.get(name)
    if kind == "room":
        return name if name in _doc("de")["names"]["room"] else None
    return name if name in names("en").get(kind, {}) else None


def _row_params(m, kinds: dict):
    """(what a row's groups give its template, what its code ends in) or None when a name is not the table's."""
    from . import _read_value
    params, tail = {}, ""
    for k, v in m.groupdict().items():
        if v is None:
            continue
        kind = kinds.get(k)
        if kind is None:
            params[k] = _read_value(v)
        elif kind == "sizes":
            xs = v.split(" or ")
            got = _made(v, f"check.sizes.{len(xs)}", dict(zip("abcd", xs))) if len(xs) <= 4 else None
            if got is None:
                return None
            params[k] = message_of(got)
        elif kind == "compass":
            xs = [x.split(" ") for x in v.split(", ")]
            for n, x in enumerate(xs, 1):
                params[f"d{n}"], params[f"v{n}"] = x[0], _read_value(x[1])
            tail = f".{len(xs)}"
        elif kind.startswith("list:"):
            ids = [_id_of(kind[5:], x) for x in v.split(", ")]
            if None in ids:
                return None
            params[k] = ids
        else:
            i = _id_of(kind, v)
            if i is None:
                return None
            params[k] = i
    return params, tail


def _part_coded(part: str):
    """One part of a line's words as a `Coded` (`FAIL_WORDS`, `LINE_WHY`, `ITEM_WORDS`, `OWN_WORDS`, then a sentence of `WRAPS`
    around a part that has a code itself), or None when no row reads it."""
    from . import _read_value
    out = _fail_part(part)
    if isinstance(out, Coded) and out.code is not None:
        return out
    for rx, code, kinds in ITEM_WORDS + OWN_WORDS:
        m = rx.fullmatch(part)
        got = _row_params(m, kinds) if m is not None else None
        if got is not None:
            made = _made(part, code + got[1], got[0])
            if made is not None:
                return made
    for rx, code, inner in WRAPS:
        m = rx.fullmatch(part)
        if m is None:
            continue
        inside = _part_coded(m.group(inner))
        if inside is None:
            continue
        made = _made(part, code, dict({k: _read_value(v) for k, v in m.groupdict().items() if k != inner}, **{inner: message_of(inside)}))
        if made is not None:
            return made
    return None


def _parts_coded(text: str):
    """The parts of words the checker joined with "; ", each a `Coded`: the whole where a row reads it, else from the
    left the shortest run of pieces a row reads (a part may hold "; " itself). None when a piece is left without."""
    whole = _part_coded(text)
    if whole is not None:
        return [whole]
    pieces = text.split("; ")
    out, i = [], 0
    while i < len(pieces):
        for j in range(i + 1, len(pieces) + 1):
            if j - i == len(pieces):
                continue        # the whole was tried
            got = _part_coded("; ".join(pieces[i:j]))
            if got is not None:
                out.append(got)
                i = j
                break
        else:
            return None
    return out


def why_codes(why) -> list:
    """[{text, code, params}] of a check line's `why`, for a page that shows the line (the Check tab): its parts as
    the checker joined them with "; " (the page joins their sentences the same way), each with its code, so
    "; ".join of the texts is the `why` as an English page shows it (`shown`). One message where a row of `LINE_WHY` reads the whole. A rule's status
    line: its head with the first of its words ("R2: fail: Bathroom 'c' 3.1 m² is below 3.42 m²"), the other words,
    the zone counts after "zones: ", and a note in brackets around the last part. Every part has a code or the one
    message of the whole `why` has none (`code` None: the page shows the English); [] for no words."""
    if not isinstance(why, str) or not why:
        return []
    one = line_why_code(why)
    if one["code"] is not None:
        return [one]
    text, notes = _without_notes(why)
    head = _HEAD.match(text)
    parts = None
    if head is not None and text[head.end():head.end() + 2] in ("", ": ", "; "):
        hp = {"rules": head.group("rules"), "st": head.group("st").split(", ")}
        sep, body = text[head.end():head.end() + 2], text[head.end() + 2:]
        if sep == ": ":
            words, zones = body.partition("; " + _ZONES)[::2]
        else:               # nothing after the head, or the zone counts alone
            words, zones = "", (body[len(_ZONES):] if body.startswith(_ZONES) else None if sep else "")
        wp = _parts_coded(words) if words else []
        zp = _parts_coded(zones) if zones else []
        if zones is not None and wp is not None and zp is not None and (not sep or words or zones):
            first = (_made(f"{head.group(0)}: {wp[0]}", "check.status.words", dict(hp, words=message_of(wp[0]))) if wp
                     else _made(head.group(0), "check.status", hp))
            zfirst = _made(_ZONES + zp[0], "check.status.zones", {"words": message_of(zp[0])}) if zp else None
            parts = [first, *wp[1:], *([zfirst, *zp[1:]] if zp else [])]
    elif head is None:
        parts = _parts_coded(text)
    if not parts or any(x is None for x in parts):
        return [one]
    parts[-1] = _with_notes(parts[-1], notes)
    if parts[-1] is None:
        return [one]
    out = [message_of(x) for x in parts]
    return [dict(m, text=_read(m["text"])) for m in out] if "; ".join(m["text"] for m in out) == why else [one]


def na_short(why):
    """Why a design rule does not apply, without the words "not applicable" (for a page that says them itself, the
    Performance panel: "not applicable (KOPEN: the plan has no separate kitchen ...)"): a `Coded` of the shorter
    sentence, or `why` as it is when it is no such sentence."""
    c = line_why(why)
    if not isinstance(c, Coded) or c.code not in NA_SHORT:
        return why
    code = NA_SHORT[c.code]
    return _made(say(code, c.params, "en"), code, dict(c.params)) or why


# the checker tells the designing agent to judge a line itself; a page names the agent to its reader instead. Only what
# a page shows is worded so: the stored words, the ones an agent reads and the ones the rows above match stay as they are
FOR_A_READER = [
    ("judge the line with the given windows yourself", "the design agent judges the line with the given windows"),
    ("judge it yourself", "the design agent judges it"),
    ("judge yourself", "judged by the design agent"),
]


def _read(text: str) -> str:
    for told, read in FOR_A_READER:
        text = text.replace(told, read)
    return text


def shown(why):
    """A check line's `why` as an English page shows it: the checker's words, except what a brief lacks, whose parts
    are named by the English table `briefpart` ("the brief lacks apartment type, entrance"), and "judge it yourself",
    which names the design agent (`FOR_A_READER`). None stays None."""
    c = line_why(why)
    if isinstance(c, Coded) and c.code == BRIEF_LACKS:
        return say(c.code, c.params, "en")
    return _read(why) if isinstance(why, str) else why


def line_why_code(why) -> dict | None:
    """{text, code, params} of a check line's `why` (`code` None for words without a row); None for no words. `text`
    is the English a page shows (`shown`)."""
    m = message_of(line_why(why))
    return m if m is None else dict(m, text=shown(why))
