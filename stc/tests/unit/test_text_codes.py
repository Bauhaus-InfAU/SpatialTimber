"""The German version, merge 2: a sentence that knows its code (`stc.text.Coded`, `coded`, `joined`, `matched`), the
wrapper that names the checker's own words from outside the three stamped files (`stc.text.checkwords`), and the codes
stc's own modules give since this merge (the structure service's states). Every code's English is, byte for byte, the
sentence the code path gives; every code has its German with the same slots (`test_text.py` holds that for all codes)."""
import json
import re
import sys
from pathlib import Path

import pytest

from stc import text as T
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL
from stc.structure import client as SC
from stc.structure import worker as WK
from stc.text import checkwords as CW

sys.path.insert(0, str(Path(__file__).resolve().parent))
import plan2_fixture as FX  # noqa: E402

SRC = Path(__file__).resolve().parents[2] / "src" / "stc"
# the rule's status line of a check line ("R2, R3: fail, pass: ..."): the edit card never shows it (it names the failing
# items, `stc.text.reasons`), so it has no code
STATUS_LINE = re.compile(r"^[A-Z][\w']*(, [A-Z][\w']*)*: ", re.ASCII)


# ------------------------------------------------------------------------------------- a sentence with its code --

def test_a_coded_sentence_is_its_english_string():
    s = T.coded("no band outside the wet rooms and doors", "stretch.no_band")
    assert isinstance(s, T.Coded) and isinstance(s, str) and s == "no band outside the wet rooms and doors"
    assert json.dumps({"why": s}) == '{"why": "no band outside the wet rooms and doors"}' and {s: 1}["no band outside the wet rooms and doors"] == 1
    assert T.message_of(s) == {"text": "no band outside the wet rooms and doors", "code": "stretch.no_band", "params": {}}
    assert T.message_of("plain") == {"text": "plain", "code": None, "params": {}} and T.message_of(None) is None
    # a sentence changed on its way is a plain string again: no code, never a wrong German
    for changed in (f"{s}; more", s[:10], str(s), s.upper(), s + ""):
        assert type(changed) is str and T.message_of(changed)["code"] is None
    v = T.coded("apartment type 3r", "generated.apt_type", type="3r")
    assert T.message_of(v)["params"] == {"type": "3r"} and T.say(v.code, v.params, "de") != v


def test_a_template_that_does_not_give_the_sentence_costs_the_code_not_the_sentence(monkeypatch):
    monkeypatch.setenv("STC_TEXT_STRICT", "0")
    for text, code, params in (("no band outside the wet rooms", "stretch.no_band", {}), ("anything", "no.such.code", {}),
                               ("apartment type 4r", "generated.apt_type", {"type": "3r"})):
        s = T.coded(text, code, params)
        assert type(s) is str and s == text
    monkeypatch.setenv("STC_TEXT_STRICT", "1")
    with pytest.raises(AssertionError):
        T.coded("no band outside the wet rooms", "stretch.no_band")
    assert T.strict() is True


def test_a_large_whole_number_is_sent_as_the_sentence_writes_it():
    # English groups thousands in a template ("1,500"); a server's sentence that writes 1500 keeps its code with the
    # number sent as written
    s = T.coded("fails 1500", "stretch.fails.line", line=1500)
    assert T.message_of(s) == {"text": "fails 1500", "code": "stretch.fails.line", "params": {"line": "1500"}}
    assert T.message_of(T.coded("fails 999", "stretch.fails.line", line=999))["params"] == {"line": 999}


def test_joined_keeps_each_parts_message():
    a, b = T.coded("no plan", "generated.no_plan"), "words without a code"
    j = T.joined("; ", [a, b])
    assert j == "no plan; words without a code" and T.message_of(j)["code"] is None
    assert T.messages_of(j) == [{"text": "no plan", "code": "generated.no_plan", "params": {}},
                                {"text": "words without a code", "code": None, "params": {}}]
    assert T.joined("; ", [a]) is a and T.joined("; ", [a, None]) is a
    assert T.messages_of(a) == [T.message_of(a)] and T.messages_of(None) == [] and T.messages_of("x") == [T.message_of("x")]
    assert "; ".join(m["text"] for m in T.messages_of(j)) == j


def test_matched_names_a_sentence_by_its_pattern():
    table = [(re.compile(r"apartment type (?P<type>\w+)"), "generated.apt_type"),
             (re.compile(r"(?P<n>\d+) living rooms"), "generated.rooms.living")]
    s = T.matched("apartment type 3r", table)
    assert T.message_of(s) == {"text": "apartment type 3r", "code": "generated.apt_type", "params": {"type": "3r"}}
    assert T.message_of(T.matched("2 living rooms", table))["params"] == {"n": 2}
    assert T.message_of(T.matched("02 living rooms", table))["params"] == {"n": "02"}      # as written, so it reads the same again
    assert type(T.matched("apartment type 3r and more", table)) is str and T.matched(None, table) is None
    assert T.matched(s, table) is s


# ----------------------------------------------------------------- the checker's own words (the stamped files) --

def test_the_wrappers_rows_stand_on_words_of_the_stamped_files():
    for rel, phrases in CW.SOURCES.items():
        src = (SRC / rel).read_text(encoding="utf-8")
        for ph in phrases:
            assert ph in src, (rel, ph)
    assert set(CW.SOURCES) <= {"floorplan/tools.py", "floorplan/zones.py", "evals/lightspace.py"}
    for rel, phrases in CW.SOURCES_MORE.items():       # words of a file outside the stamp: held the same way
        src = (SRC / rel).read_text(encoding="utf-8")
        for ph in phrases:
            assert ph in src, (rel, ph)
    codes = {code for _rx, code in CW.LINE_WHY}
    assert codes <= set(T.codes()) and len(codes) == len(CW.LINE_WHY) and CW.BRIEF_LACKS in T.codes()
    fails = {code for _rx, code in CW.FAIL_WORDS}
    assert fails <= set(T.codes()) and len(fails) == len(CW.FAIL_WORDS) and not fails & codes
    # the wrapper lives outside the stamp: the stamp hashes the three files alone
    assert {k for k in TL.tools_stamp() if k.endswith("_sha256")} == {"tools_sha256", "zones_sha256", "lightspace_sha256"}


def test_each_row_reads_its_sentence_and_says_it_again():
    cases = [("the plan does not parse, so the checker could not judge this line", "check.why.no_parse.line", {}),
             ("the plan does not parse", "check.why.no_parse", {}),
             ("the plan does not parse: unknown room type Loft (legend 'x')", "check.why.no_parse.what", {"what": "unknown room type Loft (legend 'x')"}),
             ("the plan is malformed: grid row 2 has 5 cells, row 0 has 6; no doors", "check.why.malformed",
              {"what": "grid row 2 has 5 cells, row 0 has 6; no doors"}),
             ("the plan is not in the cell form: no grid", "check.why.not_cells", {"what": "no grid"}),
             ("the checker cannot read this brief: no outline", "check.why.brief", {"what": "no outline"}),
             ("the brief lacks apartment_type, entrance", "check.why.brief_lacks", {"what": ["apartment_type", "entrance"]}),
             ("the checker could not compute R7, R10", "check.why.not_computed", {"rules": "R7, R10"}),
             ("no maximum for the room types of a, c", "check.why.no_maximum", {"rooms": "a, c"}),
             ("the plan's zones could not be read", "check.why.zones_unreadable", {}),
             ("no tool reports this line", "check.why.no_tool", {}),
             # why a line does not apply to a plan
             ("the plan has no bedroom or children's room", "check.why.no_sleeping", {}),
             ("BEDL: not applicable: the plan has no bedroom or no children's room", "check.why.na.bedl", {"rules": "BEDL"}),
             ("KOPEN: not applicable: the plan has no separate kitchen (none, or every kitchen open)", "check.why.na.kopen", {"rules": "KOPEN"}),
             ("HALLF: not applicable: the plan has no room it concerns", "check.why.na.no_room", {"rules": "HALLF"}),
             ("loggia 'g': the brief gives no edge kinds, so no facade is known", "check.why.zone_no_facade", {"zone": "loggia", "c": "g"}),
             ("the plan has no loggia", "check.why.no_zone", {"zone": "loggia"}),
             # a line that is met or reported, a line no tool knows, why a measure has no value for a plan
             ("the value is reported; a goal has no pass or fail", "check.why.reported", {}),
             ("every room at or below its maximum (room areas inside the walls, the maxima less the wall allowance)", "check.why.max_area.ok.inside", {}),
             ("every room at or below its maximum (room areas from the plan's cells)", "check.why.max_area.ok.cells", {}),
             ("no tool knows this line (a line the project added or reworded under a new id); judge it yourself", "check.why.unknown_line", {}),
             ("the access graph has no entrance room", "check.why.no_entrance_room", {}),
             ("the furniture program did not run", "check.why.furniture_not_run", {}),
             ("the computation failed: KeyError('rooms')", "check.why.failed", {"what": "KeyError('rooms')"}),
             ("no tool computes this line", "check.why.no_measure_tool", {}),
             ("the brief gives windows, but the tools use their window model (every straight piece of a room's outside wall of at least 1.25 m); "
              "judge the line with the given windows yourself, the tool's value is a help", "check.why.window_note", {}),
             ("the archive's measure code cannot read this brief: no outline", "check.why.measure_brief", {"what": "no outline"}),
             ("a Bedroom 15.5 m2 > 14 m2 (room areas from the plan's cells)", "check.why.max_area.cells", {"c": "a", "type": "Bedroom", "a": 15.5, "mx": 14}),
             ("b Living room 30.25 m2 > 28.2 m2 (room areas inside the walls, the maxima less the wall allowance)", "check.why.max_area.inside",
              {"c": "b", "type": "Living room", "a": 30.25, "mx": 28.2})]
    assert {c for _t, c, _p in cases} == {code for _rx, code in CW.LINE_WHY} | {CW.BRIEF_LACKS}
    for text, code, params in cases:
        m = CW.line_why_code(text)
        # (the English a page shows is not the checker's in two cases: what a brief lacks, whose parts go by their English
        # names, and a line the designing agent judges, which names the agent to its reader)
        assert m == {"text": CW.shown(text), "code": code, "params": params}, text
        assert str(CW.line_why(text)) == text and T.say(code, params, "en") == (CW.shown(text) if code == CW.BRIEF_LACKS else text) and T.say(code, params, "de") != text
        assert CW.shown(text) == text or code in (CW.BRIEF_LACKS, "check.why.unknown_line", "check.why.window_note")
        assert "yourself" not in CW.shown(text), text
    assert CW.shown("no tool knows this line (a line the project added or reworded under a new id); judge it yourself") == \
        "no tool knows this line (a line the project added or reworded under a new id); the design agent judges it"
    assert CW.shown("loggia 'g': area 3 m2, at least 3.75 m2; judge yourself") == "loggia 'g': area 3 m2, at least 3.75 m2; judged by the design agent"
    assert T.say("check.why.max_area.inside", cases[-1][2], "de") == \
        "b Wohnzimmer 30,25 m² über 28,2 m² (Raumflächen innerhalb der Wände, Höchstwerte abzüglich des Wandanteils)"
    # what a brief lacks: each part named in the language shown (the name table `briefpart`), every part a line can need
    assert T.say("check.why.brief_lacks", cases[6][2], "de") == "in den Vorgaben fehlt: Wohnungstyp, Eingang"
    assert CW.line_why_code("the brief lacks orientation") == {"text": "the brief lacks orientation", "code": "check.why.brief_lacks", "params": {"what": ["orientation"]}}
    assert T.say("check.why.brief_lacks", {"what": ["orientation", "edges"]}, "de") == "in den Vorgaben fehlt: Ausrichtung, Wandarten"
    # the lookup goes by the checker's id; the English page names it without the underscore, for one part and several
    assert CW.shown("the brief lacks apartment_type") == "the brief lacks apartment type"
    assert CW.shown("the brief lacks apartment_type, entrance") == "the brief lacks apartment type, entrance"
    assert CW.line_why_code("the brief lacks apartment_type, edges") == {"text": "the brief lacks apartment type, edges", "code": "check.why.brief_lacks",
                                                                         "params": {"what": ["apartment_type", "edges"]}}
    assert T.say("check.why.brief_lacks", {"what": ["apartment_type"]}, "de") == "in den Vorgaben fehlt: Wohnungstyp"
    # a part the table does not know stays as the checker wrote it, and words that are no such sentence stay untouched
    assert CW.shown("the brief lacks it") == "the brief lacks it" and CW.shown("no tool reports this line") == "no tool reports this line" and CW.shown(None) is None
    needs = {p for d in (TL.MEASURE_NEEDS, {k: v[1] for k, v in TL.CRITERIA_RULES.items()}, {k: v[1] for k, v in TL.CRITERIA_RULES_BEFORE.items()},
                         {k: v[1] for k, v in TL.GOAL_MEASURES.items()}) for ps in d.values() for p in ps}
    assert needs == set(T.names("en")["briefpart"]) == set(T.names("de")["briefpart"]), needs
    assert T.names("en")["briefpart"] == {"orientation": "orientation", "edges": "edges", "entrance": "entrance", "apartment_type": "apartment type"}
    assert T._doc("de")["names"]["briefpart"] == {"orientation": "Ausrichtung", "edges": "Wandarten", "entrance": "Eingang", "apartment_type": "Wohnungstyp"}
    # why a line does not apply, in German: the zone by its name, the rule by its id
    de = lambda text: T.say(CW.line_why_code(text)["code"], CW.line_why_code(text)["params"], "de")      # noqa: E731
    assert de("the plan has no loggia") == "Grundriss ohne Loggia" and de("the plan has no storage room") == "Grundriss ohne Abstellraum"
    assert de("the plan has no bedroom or children's room") == "der Grundriss hat kein Schlaf- oder Kinderzimmer"
    assert de("BEDL: not applicable: the plan has no bedroom or no children's room") == "BEDL: nicht anwendbar, weil der Grundriss kein Schlafzimmer oder kein Kinderzimmer hat"
    assert de("KOPEN: not applicable: the plan has no separate kitchen (none, or every kitchen open)") == \
        "KOPEN: nicht anwendbar, weil der Grundriss keine separate Küche hat (keine Küche oder nur offene Küchen)"
    assert de("ENTH: not applicable: the plan has no room it concerns") == "ENTH: nicht anwendbar, weil der Grundriss keinen Raum hat, den die Regel betrifft"
    assert de("storage room 's': the brief gives no edge kinds, so no facade is known") == "Abstellraum „s“: keine Fassade bekannt, weil die Vorgaben keine Wandarten nennen"
    # a zone of the project's own keeps its name; every zone line's type and every design rule's reason has its row
    assert de("the plan has no wintergarten") == "Grundriss ohne wintergarten"
    for zname, _part in TL.ZONE_LINES.values():
        assert CW.line_why_code(f"the plan has no {zname.lower()}")["code"] == "check.why.no_zone" and zname.lower() in T.names("de")["roomlow"]
    for rid in TL.DESIGN_RULES:
        why = f"{rid}: not applicable: " + TL.DESIGN_NA.get(rid, "the plan has no room it concerns")
        assert CW.line_why_code(why)["code"] in ("check.why.na.bedl", "check.why.na.kopen", "check.why.na.no_room"), why
    # without a row: a rule's status line, two rooms over their maximum (the card names each from the failing items)
    for text in ("R2, R3: fail, pass: bedroom 'a' 8.5 m2, needs 9.04", "a Bedroom 15 m2 > 14 m2; b WC 5 m2 > 4 m2 (room areas from the plan's cells)"):
        assert CW.line_why_code(text) == {"text": text, "code": None, "params": {}}
    assert CW.line_why_code(None) is None and CW.line_why(None) is None


def _one_room(t: str, a: int, b: int, apt="2r"):
    from test_rules_m2 import brief_of
    brief = dict(brief_of(a, b), apartment_type=apt)
    plan = {"grid": ["r" * a] * b, "legend": {"r": t}, "doors": FX.door("r", "entrance", [(0.5, 0), (1.5, 0)])}
    return brief, plan


def test_the_real_checkers_whys_have_codes_or_are_status_lines():
    """Real checks of the tools (`check_plan` under the master files with the maximum areas ticked): a plan the checker
    judges, one with a room far over its maximum area, one that does not parse, and a brief without its apartment type.
    Every `why` of a line that is not met, or that could not be judged because the plan or the brief cannot be read,
    has a code or is a rule's status line (the one kind left without)."""
    from test_numbers_from_text import with_tick
    files = with_tick(DF.load(DF.master_dir()), "max-room-area", True)
    brief, plan = _one_room("Studio", 6, 6, apt="1r")
    big_b, big_p = _one_room("Bedroom", 12, 12)
    bad = dict(plan, grid=plan["grid"][:-1] + ["r" * 5])
    no_type = {k: v for k, v in brief.items() if k != "apartment_type"}
    seen = set()
    for b, p in ((brief, plan), (big_b, big_p), (brief, bad), (no_type, plan)):
        chk = TL.check_plan(b, p, files)
        for ln in chk["lines"]:
            why = ln.get("why")
            if ln.get("file") != "criteria" or not why:
                continue
            broken = why.startswith(("the plan is malformed", "the plan is not in the cell form", "the plan does not parse", "the checker cannot read",
                                     "the brief lacks"))
            if ln.get("verdict") != "not met" and not broken:
                continue
            m = CW.line_why_code(why)
            assert m["text"] == CW.shown(why)
            if m["code"] is None:
                assert STATUS_LINE.match(why), (ln["id"], why)
            else:
                assert T.say(m["code"], m["params"], "en") == CW.shown(why)
                seen.add(m["code"])
    assert seen == {"check.why.max_area.inside", "check.why.no_parse.line", "check.why.brief", "check.why.brief_lacks"}, seen


# -------------------------------------------------------------------------------- the structure service's states --

def test_the_structure_services_states_have_codes(monkeypatch):
    monkeypatch.setenv(SC.ENV_SERVICE, "http://127.0.0.1:9")
    assert SC.not_running() == "the structure service is not running (nothing answers at http://127.0.0.1:9): start it from the launcher"
    m = T.message_of(SC.not_running())
    assert m["code"] == "structure.service.not_running" and m["params"] == {"url": "http://127.0.0.1:9"}
    assert T.say(m["code"], m["params"], "de") == "der Tragwerksdienst läuft nicht (unter http://127.0.0.1:9 antwortet nichts): in der Steuerung starten"
    monkeypatch.delenv(SC.ENV_ENGINE, raising=False)
    answers = iter([(200, {"app": "other"}), (200, {"app": "structure", "model": "failed", "error": "no weights"}),
                    (200, {"app": "structure", "model": "failed"})])
    monkeypatch.setattr(SC, "_call", lambda *a, **k: next(answers))
    want = [("something else answers at http://127.0.0.1:9, not the structure service", "structure.service.other"),
            ("the structure model could not be loaded: no weights", "structure.service.model_failed.why"),
            ("the structure model could not be loaded", "structure.service.model_failed")]
    for text, code in want:
        ok, why = SC.available()
        assert ok is False and why == text and T.message_of(why)["code"] == code, (why, code)

    def down(*a, **k):
        raise SC.ServiceDown(SC.not_running())
    monkeypatch.setattr(SC, "_call", down)
    ok, why = SC.available()        # the words of a service that does not answer keep their code through the exception
    assert ok is False and why == SC.not_running() and T.message_of(why)["code"] == "structure.service.not_running"


def test_the_workers_progress_words_are_the_ones_the_codes_say():
    """The structure worker's progress words go through a file or the service, so the studio names them by pattern
    (`stc_studio.fill.WORKER_WORDS`); their templates are held here against the worker's own strings."""
    assert T.say("engine.msg.load", {}, "en") == WK.WORDS["load"]
    assert T.say("fill.msg.engine.fill.count", {"done": 3, "total": 10}, "en") == WK.WORDS["fill"].format(done=3, total=10)
    assert T.say("fill.msg.engine.thin.count", {"done": 120, "total": 310}, "en") == WK.WORDS["thin"].format(done=120, total=310)
    assert T.say("engine.msg.outlines", {"done": 2, "total": 125}, "en") == WK.WORDS["outlines"].format(done=2, total=125)
    assert T.say("engine.msg.reloop", {"a": 3, "n": 10, "r": 1, "rounds": 2}, "en") == WK.reloop_words(3, 10, 1, 2)
    assert set(WK.WORDS) == {"load", "fill", "thin", "outlines"}        # a new stage needs its code


def test_the_piece_table_is_uis():
    """The furniture pieces are one table in ui (`ui/src/pieces.ts`, `PIECES`): stc's `piece` table has the same ids and
    the same German names. The English side holds the engine's own ids, because today's English sentences show them
    ("no place for Toilet and Sinc") and an English sentence stays byte for byte."""
    import re
    from pathlib import Path
    src = Path(__file__).resolve().parents[3] / "ui" / "src" / "pieces.ts"
    if not src.exists():
        pytest.skip(f"ui's pieces are not here ({src})")
    ui = {m.group(1): m.group(2) for m in re.finditer(r'^\s+(\w+): \{ en: "[^"]*", de: "([^"]*)", g: "[mfn]" \},$', src.read_text(encoding="utf-8"), re.M)}
    assert len(ui) >= 16
    assert T.names("de")["piece"] == ui
    assert T.names("en")["piece"] == {k: k for k in ui}


def test_a_failed_lines_words_of_the_whole_apartment_part_by_part():
    """`fail_words`: what a mark on the plan and a compliance table show of a failed line, each part with its code."""
    fw = CW.fail_words
    de = lambda words: "; ".join(T.say(m["code"], m["params"], "de") for m in fw(words))      # noqa: E731
    # the whole words where a row of LINE_WHY reads them
    assert fw("the plan has no storage room") == [{"text": "the plan has no storage room", "code": "check.why.no_zone", "params": {"zone": "storage room"}}]
    assert de("the plan has no storage room") == "Grundriss ohne Abstellraum"
    # a status line: the head left out, a part a message
    r1 = "R1: fail: a WC is missing (the table Room types in a 4-room apartment)"
    assert fw(r1) == [{"text": "a WC is missing (the table Room types in a 4-room apartment)", "code": "check.fail.room_missing.apt", "params": {"room": "WC", "n": 4}}]
    assert de(r1) == "WC fehlt (Tabelle Raumtypen, 4-Zimmer-Wohnung)"
    both = "R1: fail: a Separate kitchen is missing (the table Room types in a 2-room apartment); zones: 0 loggia zone(s) where the table asks for 1 in a 2-room apartment"
    assert [m["code"] for m in fw(both)] == ["check.fail.room_missing.apt", "check.fail.zone_count"]
    assert fw(both)[0]["params"] == {"room": "Kitchen", "n": 2} and "; ".join(m["text"] for m in fw(both)) == both[len("R1: fail: "):].replace("; zones: ", "; ")
    assert de(both) == "Küche fehlt (Tabelle Raumtypen, 2-Zimmer-Wohnung); Loggia: 0 vorhanden, die Tabelle verlangt 1 (2-Zimmer-Wohnung)"
    # every row of the room types table is named by its id
    for rid, shown in T.names("en")["roomtype"].items():
        m = fw(f"a {shown} is missing (the table Room types)")[0]
        assert m["code"] == "check.fail.room_missing" and m["params"] == {"room": rid}
        assert T.say(m["code"], m["params"], "de") == f"{T.names('de')['roomtype'][rid]} fehlt (Tabelle Raumtypen)"
    # the zones counted, as a compliance table cuts them out of the line
    assert de("2 storage room zone(s) where the table asks for 1 in a 2-room apartment") == "Abstellraum: 2 vorhanden, die Tabelle verlangt 1 (2-Zimmer-Wohnung)"
    assert de("0 loggia zone(s) where the table asks for at least 1 in a 3-room apartment") == "Loggia: 0 vorhanden, die Tabelle verlangt mindestens 1 (3-Zimmer-Wohnung)"
    assert de("3 loggia zone(s) where the table asks for 1 to 2 in a 5-room apartment") == "Loggia: 3 vorhanden, die Tabelle verlangt 1 bis 2 (5-Zimmer-Wohnung)"
    # the living area: the numbers with their comma
    assert de("living area 34.92 m² is below 35 m²") == "Wohnfläche 34,92 m², Mindestwert 35 m²"
    assert de("living area 111.87 m² is above 105 m² for 5 rooms") == "Wohnfläche 111,87 m², Höchstwert 105 m² für 5 Zimmer"
    assert de("living area 41.5 m² is above 40 m² for 1 room") == "Wohnfläche 41,5 m², Höchstwert 40 m² für 1 Zimmer"
    assert de("living area 36.2 m² (the loggia's 4.5 m² counted with half) is below 38 m²") == "Wohnfläche 36,2 m² (Loggia mit 4,5 m² zur Hälfte angerechnet), Mindestwert 38 m²"
    assert de("living area 80.25 m² (the loggia's 6 m² counted with half) is above 78 m² for 3 rooms (75 m² and the loggia's counted 3 m²)") == \
        "Wohnfläche 80,25 m² (Loggia mit 6 m² zur Hälfte angerechnet), Höchstwert 78 m² für 3 Zimmer (75 m² und 3 m² angerechnete Loggiafläche)"
    assert de("living area 80.25 m² is above 78 m² for 3 rooms (75 m² and the loggia's counted 3 m²)") == "Wohnfläche 80,25 m², Höchstwert 78 m² für 3 Zimmer (75 m² und 3 m² angerechnete Loggiafläche)"
    assert de("living area 80.25 m² (the loggia's 6 m² counted with half) is above 78 m² for 3 rooms") == "Wohnfläche 80,25 m² (Loggia mit 6 m² zur Hälfte angerechnet), Höchstwert 78 m² für 3 Zimmer"
    # every code of the table says its English again and has its German
    for m in fw(both) + fw("living area 34.92 m² is below 35 m²"):
        assert T.say(m["code"], m["params"], "en") == m["text"] and T.say(m["code"], m["params"], "de") != m["text"]
    # the checker's own judgement of the living area gives these words
    from stc.floorplan import extra_checks as EX
    assert EX.M2 == "m²"
    # words no row reads: one message without a code (a page shows the English); a part without a code keeps its place
    for words in ("R8: fail", "R2, R3: fail, pass: bedroom 'a' 8.5 m2, needs 9.04", "Loggia 'g': the loggia is 1 m deep"):
        assert fw(words) == [{"text": words, "code": None, "params": {}}]
    mixed = fw("R1: fail: a Loft is missing somewhere; zones: 0 loggia zone(s) where the table asks for 1 in a 2-room apartment")
    assert [m["code"] for m in mixed] == [None, "check.fail.zone_count"] and mixed[0]["text"] == "a Loft is missing somewhere"
    assert fw(None) == [] and fw("") == []
    # the third round: a room under its minimum, the kitchens counted, the furniture with its sizes (a part that holds
    # "; " itself) and the note at the line's end, which stays with the last part
    assert de("R2, R3: fail, pass: Bathroom 'c' 3.1 m² is below 3.42 m²") == "Bad „c“: 3,1 m², Mindestwert 3,42 m²"
    assert de("R3: fail: Hall 'h' is 0.47 m wide, below 1.1 m; Separate kitchen 'c' is 1.1 m wide, below 2.35 m") == \
        "Flur „h“: 0,47 m breit, Mindestwert 1,1 m; Küche „c“: 1,1 m breit, Mindestwert 2,35 m"
    assert de("R1: fail: 2 kitchens where the line asks for exactly 1") == "2 Küchen, das Kriterium verlangt genau 1"
    furn = fw(f"D1a: fail: Living room 'b': the Sofa fits nowhere; {SIZES} ({TARGET_NOTE})")
    assert [m["code"] for m in furn] == ["check.item.furniture.1", "check.noted"] and furn[1]["text"] == f"{SIZES} ({TARGET_NOTE})"
    assert "; ".join(T.say(m["code"], m["params"], "de") for m in furn[:1]) == "Wohnzimmer „b“: kein Platz für: Sofa"


SIZES = ("the furniture program places every piece of this room type in 7 x 8 or 8 x 7 with the door at a corner; 8 x 7 or 7 x 9 with the door in "
         "the middle of its wall (squares along the window wall x deep, the door opposite the window wall)")
SIZES_DE = ("das Möblierungsprogramm bringt alle Möbel dieses Raumtyps in Räumen von 7 x 8 oder 8 x 7 unter (Tür in einer Ecke) und i"
            "n Räumen von 8 x 7 oder 7 x 9 (Tür in der Wandmitte); Angaben in Rasterfeldern, entlang der Fensterwand x Tiefe, Tür gegenüber der Fensterwand")
TARGET_NOTE = "the TARGET line: valid, every furnished room complete, score >= the gate"
TARGET_NOTE_DE = "Ziel der Vorgaben: gültig, alle möblierten Räume vollständig möbliert, Punktzahl nicht unter dem Schwellenwert"


def test_a_whole_why_part_by_part_for_the_check_tab():
    """`why_codes`: a check line's whole `why` as the Check tab shows it, each part with its code; the texts joined
    with "; " are the `why` as a page shows it, the English of every code is its part, and a part no row reads leaves the whole
    without a code (a page shows the English)."""
    wc = CW.why_codes

    def de(why):
        ms = wc(why)
        assert "; ".join(m["text"] for m in ms) == CW.shown(why) and all(m["code"] for m in ms), (why, ms)
        assert all(CW.shown(T.say(m["code"], m["params"], "en")) == m["text"] for m in ms), why
        return "; ".join(T.say(m["code"], m["params"], "de") for m in ms)
    # a status line: the rule ids stay, the states and the words after them are German
    assert de("R1: pass") == "R1: erfüllt" and de("R4': fail") == "R4': nicht erfüllt"
    assert de("DOOR, DOORW: pass, pass") == "DOOR, DOORW: erfüllt, erfüllt" and de("R8, R11: fail, pass") == "R8, R11: nicht erfüllt, erfüllt"
    assert de("R8, R11: not_applicable, pass") == "R8, R11: nicht anwendbar, erfüllt"
    assert wc("R1: pass") == [{"text": "R1: pass", "code": "check.status", "params": {"rules": "R1", "st": ["pass"]}}]
    assert de("R2: fail: Bathroom 'c' 3.1 m² is below 3.42 m²") == "R2: nicht erfüllt: Bad „c“: 3,1 m², Mindestwert 3,42 m²"
    assert de("R2: fail: Living room 'a' 14.43 m² is below 14.68 m²; Children's room 'd' 9.93 m² is below 10 m²") == \
        "R2: nicht erfüllt: Wohnzimmer „a“: 14,43 m², Mindestwert 14,68 m²; Kinderzimmer „d“: 9,93 m², Mindestwert 10 m²"
    assert de("R3: fail: Separate kitchen 'b' is 1.1 m wide, below 2.35 m") == "R3: nicht erfüllt: Küche „b“: 1,1 m breit, Mindestwert 2,35 m"
    assert de("R1: fail: 2 kitchens where the line asks for exactly 1; rooms the table does not allow in a 2-room apartment: Children's room, WC") == \
        "R1: nicht erfüllt: 2 Küchen, das Kriterium verlangt genau 1; Räume, die die Tabelle in einer 2-Zimmer-Wohnung nicht zulässt: Kinderzimmer, WC"
    assert de("R1: fail: rooms the table does not allow: Open kitchen zone") == "R1: nicht erfüllt: Räume, die die Tabelle nicht zulässt: Offene Küche"
    assert de("R1: fail: a WC is missing (the table Room types in a 5-room apartment); zones: 0 loggia zone(s) where the table asks for 1 in a "
              "5-room apartment; 0 storage room zone(s) where the table asks for 1 in a 5-room apartment") == \
        ("R1: nicht erfüllt: WC fehlt (Tabelle Raumtypen, 5-Zimmer-Wohnung); Zonen: Loggia: 0 vorhanden, die Tabelle verlangt 1 (5-Zimmer-Wohnung); "
         "Abstellraum: 0 vorhanden, die Tabelle verlangt 1 (5-Zimmer-Wohnung)")
    assert de("R1: pass; zones: 0 storage room zone(s) where the table asks for 1 in a 2-room apartment") == \
        "R1: erfüllt; Zonen: Abstellraum: 0 vorhanden, die Tabelle verlangt 1 (2-Zimmer-Wohnung)"
    # the furniture: the room, what finds no place, the sizes the furniture program needs, the note at the end
    assert de(f"D1a: pass ({TARGET_NOTE})") == f"D1a: erfüllt ({TARGET_NOTE_DE})"
    assert de(f"D1a: fail: Living room 'b': the Sofa fits nowhere; {SIZES} ({TARGET_NOTE})") == \
        f"D1a: nicht erfüllt: Wohnzimmer „b“: kein Platz für: Sofa; {SIZES_DE} ({TARGET_NOTE_DE})"
    two = de(f"D1a: fail: Bathroom 'd': the Toilet, the Sinc fit nowhere; {SIZES}; WC 'w': the Sinc fits nowhere ({TARGET_NOTE})")
    assert two == f"D1a: nicht erfüllt: Bad „d“: kein Platz für: WC-Becken, Waschtisch; {SIZES_DE}; WC „w“: kein Platz für: Waschtisch ({TARGET_NOTE_DE})"
    assert de("D1a: fail: Living room 'l' is not furnished: the Sofa and the Dining overlap by 0.43 m² (the furniture program found no free place "
              "for one of them and put it on the other)") == \
        ("D1a: nicht erfüllt: Wohnzimmer „l“ ist nicht möbliert: Sofa und Esstisch überlappen sich um 0,43 m² (das Möblierungsprogramm fand für eines "
         "der beiden keinen freien Platz und stellte es auf das andere)")
    assert de("R12: pass (with a fixed entrance (or only the building's door) the door wall is exactly those sides)") == \
        "R12: erfüllt (bei festgelegtem Eingang (oder nur der Gebäudetür) besteht die Eingangswand genau aus diesen Seiten)"
    # two design rules' words
    assert de("HALLF: fail: Hall 'e' has 1.25 m of outside wall; a hall lies away from the facade") == \
        "HALLF: nicht erfüllt: Flur „e“ hat 1,25 m Außenwand; ein Flur soll nicht an der Fassade liegen"
    assert de("SLEEPH: fail: Bedroom 'a' is reached only through the living room 'e'; Children's room 'h' is reached only through the living room 'e'") == \
        "SLEEPH: nicht erfüllt: Schlafzimmer „a“ ist nur über Wohnzimmer „e“ erreichbar; Kinderzimmer „h“ ist nur über Wohnzimmer „e“ erreichbar"
    # the fourth round: the other design rules (each made by the checker: `test_text_failures.py`)
    assert de("KOPEN: fail: Kitchen 'h' is reached only from the living room 'd' and is closed to it (it has only a door); open it as an open kitchen "
              "or give it a door to the hall") == \
        "KOPEN: nicht erfüllt: Küche „h“ ist nur über Wohnzimmer „d“ erreichbar und dorthin geschlossen (nur eine Tür); als offene Küche zeichnen oder eine Tür zum Flur vorsehen"
    assert de("HALLD: fail: Hall 'h' has 2.50 m² of floor per door or opening it serves (10.00 m², 4 doors and openings); at most 2 m²") == \
        "HALLD: nicht erfüllt: Flur „h“ hat 2,50 m² Fläche je Tür oder Öffnung (10,00 m², 4 Türen und Öffnungen), Höchstwert 2 m²"
    # a zone line's rows: one zone, several zones in one line, the directions of a facade by their German letters
    assert de("loggia 'g': 4.375 m of facade (S 4.375 m)") == "Loggia „g“: 4,375 m Fassade (S 4,375 m)"
    assert de("loggia 'b': 4.375 m of facade (N 2.5 m, E 1.875 m)") == "Loggia „b“: 4,375 m Fassade (N 2,5 m, O 1,875 m)"
    assert de("loggia 'g': no piece of the zone's outline is facade") == "Loggia „g“: kein Abschnitt des Zonenumrisses liegt an der Fassade"
    assert de("loggia 'g': the brief gives no edge kinds, so no facade is known; loggia 'h': the brief gives no edge kinds, so no facade is known") == \
        "Loggia „g“: keine Fassade bekannt, weil die Vorgaben keine Wandarten nennen; Loggia „h“: keine Fassade bekannt, weil die Vorgaben keine Wandarten nennen"
    assert de("storage room 'c': entered from 'e' (Corridor, 1.25 m)") == "Abstellraum „c“: Zugang von „e“ (Flur, 1,25 m)"
    assert de("loggia 'g': entered from 'b' (Living room, 2.5 m open)") == "Loggia „g“: Zugang von „b“ (Wohnzimmer, 2,5 m, offen)"
    assert de("loggia 'g': entered from 'e' (Bedroom), the line asks for the Living room") == \
        "Loggia „g“: Zugang von „e“ (Schlafzimmer), das Kriterium verlangt den Zugang von: Wohnzimmer"
    assert de("loggia 'g': depth (clear width) 1.25 m, at least 1.5 m; judge yourself") == "Loggia „g“: Tiefe (lichte Breite) 1,25 m, mindestens 1,5 m; vom Entwurfsagenten zu beurteilen"
    assert de("loggia 'g': area 2.34 m2, at least 3 m2") == "Loggia „g“: Fläche 2,34 m², mindestens 3 m²"
    # a goal's measures, each with why it has no value
    assert de("zoning-paths: the plan has no bedroom or children's room; door-depth: the access graph has no entrance room") == \
        "zoning-paths: der Grundriss hat kein Schlaf- oder Kinderzimmer; door-depth: der Erschließungsgraph hat keinen Raum am Eingang"
    assert de("apartment-furniture-score: the furniture program did not run") == "apartment-furniture-score: das Möblierungsprogramm ist nicht gelaufen"
    # the open kitchen's definition, with one kitchen and with two
    head = "the definition of an open kitchen (a longest straight opening toward the living room or studio of at least 2.5 m), read, never failed: "
    head_de = "Definition der offenen Küche (längste gerade Öffnung zum Wohnzimmer oder zum Wohn- und Schlafraum von mindestens 2,5 m), nur festgestellt, nicht als Kriterium gewertet: "
    assert de(head + "kitchen 'c' opens onto 'a' over 3.125 m: an open kitchen") == head_de + "Küche „c“ öffnet sich auf 3,125 m zu „a“: offene Küche"
    assert de(head + "kitchen 'e' opens over 0 m: a closed kitchen (its own window, the width of a kitchen); kitchen 'k' opens over 1.25 m onto 'a': "
              "a closed kitchen (its own window, the width of a kitchen)") == \
        (head_de + "Küche „e“ öffnet sich auf 0 m: separate Küche (eigenes Fenster, Breite einer Küche); Küche „k“ öffnet sich auf 1,25 m zu „a“: "
         "separate Küche (eigenes Fenster, Breite einer Küche)")
    assert de(head + "the plan has no kitchen") == head_de + "Grundriss ohne Küche"
    # the whole where a row of LINE_WHY reads it, as `line_why_code` gives it
    for why in ("the plan has no loggia", "the brief lacks apartment_type, entrance", "the value is reported; a goal has no pass or fail"):
        assert wc(why) == [CW.line_why_code(why)]
    # every part or none: a part no row reads, a name no table has, a note the table does not know
    for why in ("R2, R3: fail, pass: bedroom 'a' 8.5 m2, needs 9.04", "R2: fail: Loft 'c' 3.1 m² is below 3.42 m²",
                "R2: fail: Bathroom 'c' 3.1 m² is below 3.42 m²; something else", "R1: pass (a `programme` part is not read by the checker)",
                "D1a: fail: Living room 'b': the Hammock fits nowhere", "loggia 'g': entered from 'x' (not a room), the line asks for the Living room",
                "ENCL: fail: Bedroom 'b' is open to the winter garden 'g'; it is enclosed by walls with doors only"):
        assert wc(why) == [{"text": why, "code": None, "params": {}}], why
    assert wc(None) == [] and wc("") == []
    # the tables: every row's code is a sentence with its German, the states and the directions have their names
    codes = {code for _rx, code, _k in CW.ITEM_WORDS} | {code for _rx, code, _i in CW.WRAPS} | set(CW.NOTES.values()) | set(CW.NA_SHORT.values())
    have = set(T.codes()) | {"check.zone.facade"}           # the facade's code ends in the number of its pieces
    assert codes <= have and {f"check.zone.facade.{n}" for n in (1, 2, 3, 4)} <= have and {f"check.sizes.{n}" for n in (1, 2, 3, 4)} <= have
    assert set(T.names("de")["checkstatus"]) == {"pass", "fail", "not_applicable", "not_computable"}
    assert T.names("en")["checkstatus"] == {k: k for k in T.names("de")["checkstatus"]} and T.names("en")["compass"] == {k: k for k in "NESW"}
    assert T.names("de")["compass"] == {"N": "N", "E": "O", "S": "S", "W": "W"}
    for note in CW.NOTES:
        assert any(note == n for _r, _n, n in list(TL.CRITERIA_RULES.values()) + list(TL.CRITERIA_RULES_BEFORE.values())), note


def test_every_verdict_of_the_studios_own_checks_has_its_code():
    """`extra_checks.judge` on facts that meet a line, that do not, and that lack what it reads: every `why` it gives is
    read by `why_codes`, says the English again and is German without a rest (the Check tab, a compliance table)."""
    from stc.floorplan import designfiles as DF
    from stc.floorplan import extra_checks as EX

    def line(lid):
        return next(x for x in DF.parse("# Criteria\n\n## X\n\n" + EX.file_line(lid), "criteria") if x.get("id") == lid)

    def facts(n, rooms, zones=(), doors=(), entrance="h"):
        return {"meas": {"m": {"rooms": [{"char": c, "type": t, "plan2": {"clear_area_m2": a}} for c, t, a in rooms],
                               "apartment": {"type": f"{n}r" if n else None, "plan2": {"entrance_room": entrance, "doors": [{"rooms": list(d)} for d in doors]}}}},
                "zones": {"list": {"types": [{"name": "Loggia", "outdoor": True, "counts": False}]},
                          "judged": [{"type": "Loggia", "char": c, "area_m2": a, "doors": [{"from_type": t} for t in frm]} for c, a, frm in zones]}}
    hall, living, bed, bath, wc = ("h", "Corridor", 6), ("a", "Living room", 25), ("b", "Bedroom", 15), ("c", "Bathroom", 6), ("w", "WC", 2)
    child = ("d", "Children", 12)
    cases = {
        EX.AREA: [facts(2, [hall, living, bed]), facts(2, [hall, living, bed], [("g", 4.5, ["Living room"])]), facts(1, [hall]), facts(1, [hall, living, bed]),
                  facts(6, [hall, living, bed]), facts(None, [hall, living]), facts(1, []), facts(1, [("a", "Studio", None)])],
        EX.WALK: [facts(2, [hall, living, bed], (), ("ha", "hb")), facts(2, [hall, living, bed, bath], (), ("ha", "hb", "bc")),
                  facts(2, [hall, living, bed, bath, wc], (), ("ha", "hb", "bc", "bw")), {}, facts(2, [living], (), (), "x")],
        EX.SANI: [facts(1, [hall]), facts(2, [hall, living, bath], (), ("ha", "hc")), facts(2, [hall, living, bath], (), ("ha", "ac")),
                  facts(3, [hall, living, child, bath], (), ("ha", "hd", "ac", "dc")), facts(2, [hall, living, bath], (), ("ha",))],
        EX.LOGGIA: [facts(2, [living]), facts(2, [living], [("g", 4, ["Living room"])]), facts(2, [living], [("g", 4, ["Bedroom", "Children"])]),
                    facts(2, [living], [("g", 4, [])]), {}],
        EX.LOGGIA_MAX: [facts(2, [living]), facts(1, [living], [("g", 4.69, ["Studio"])]), facts(3, [living], [("g", 7.03, ["Living room"])]),
                        facts(3, [living], [("g", None, ["Living room"])]), facts(None, [living], [("g", 4, ["Living room"])])]}
    assert set(cases) == set(EX.ids())
    read = set()
    for lid, given in cases.items():
        for f in given:
            why = EX.judge(line(lid), f)["why"]
            got = CW.why_codes(why)
            assert got and all(m["code"] for m in got), why
            assert "; ".join(m["text"] for m in got) == why
            said = "; ".join(T.say(m["code"], m["params"], "de") for m in got)
            assert said != why and "{" not in said, said
            read |= {m["code"] for m in got}
    own = {code for _rx, code, _kinds in CW.OWN_WORDS}
    assert own - read == {"check.own.not_run", "check.own.no_facts"}, own - read
    assert own <= set(T.codes()) and len(own) == len(CW.OWN_WORDS)
    for why in ("the check could not run (KeyError: 'x')", "no measurements are stored for this plan, so the line has not been measured"):
        assert CW.why_codes(why)[0]["code"] in own


def test_why_a_design_rule_does_not_apply_without_the_words_not_applicable():
    """`na_short`, for a page that says "not applicable" itself (the Performance panel): the reason once."""
    for rid in TL.DESIGN_RULES:
        why = f"{rid}: not applicable: " + TL.DESIGN_NA.get(rid, "the plan has no room it concerns")
        short = CW.na_short(why)
        m = T.message_of(short)
        assert short == why.replace(": not applicable: ", ": ") and m["code"] == CW.NA_SHORT[CW.line_why_code(why)["code"]] and m["params"] == {"rules": rid}
        assert "nicht anwendbar" not in T.say(m["code"], m["params"], "de") and T.say(m["code"], m["params"], "en") == short
    assert T.say("check.why.na.kopen.short", {"rules": "KOPEN"}, "de") == "KOPEN: der Grundriss hat keine separate Küche (keine Küche oder nur offene Küchen)"
    assert T.say("check.why.na.bedl.short", {"rules": "BEDL"}, "de") == "BEDL: der Grundriss hat kein Schlafzimmer oder kein Kinderzimmer"
    assert T.say("check.why.na.no_room.short", {"rules": "ENTH"}, "de") == "ENTH: der Grundriss hat keinen Raum, den die Regel betrifft"
    for why in ("the plan has no loggia", "R1: pass", None):
        assert CW.na_short(why) is why


def test_the_real_checkers_whys_read_part_by_part():
    """Real checks of the tools under the master files: every `why` of a criteria line that the checker judged (met or
    not met) reads part by part with a code, or is one of the kinds left without (`why_codes`)."""
    brief, plan = _one_room("Studio", 6, 6, apt="1r")
    chk = TL.check_plan(brief, plan, DF.load(DF.master_dir()))
    coded, left = 0, []
    for ln in chk["lines"]:
        why = ln.get("why")
        if not why:
            continue
        ms = CW.why_codes(why)
        assert "; ".join(m["text"] for m in ms) == CW.shown(why)
        if all(m["code"] for m in ms):
            assert all(T.say(m["code"], m["params"], "en") == m["text"] for m in ms)
            coded += 1
        else:
            left.append((ln["id"], why))
    assert coded >= 10, (coded, left)
    assert any(ln.get("why", "").startswith("R1: ") for ln in chk["lines"]) and not any(w.startswith(("R1: pass", "S1: ")) for _i, w in left), left
