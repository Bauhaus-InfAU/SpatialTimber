"""stc's sentences in two languages (`stc.text`): the renderer gives ui's golden examples (`ui/tests/lang-golden.json`,
the contract with the pages' `fillTemplate`); en.json and de.json hold the same codes with the same slots and the same
names; every code's English is, byte for byte, the string the function returns today; the name tables carry the ids
stc's own data has."""
import inspect
import json
import re
from collections import Counter
from pathlib import Path

import pytest

from stc import text as T
from stc.floorplan import generated_judge as GJ
from stc.floorplan import generated_rank as RK
from stc.floorplan import option_scores as OS
from stc.floorplan import reuse as RU
from stc.floorplan import roomtypes as RT
from stc.floorplan import stretch_index as SI
from stc.floorplan import stretch_local as SL
from stc.floorplan import stretch_match as SM
from stc.text import reasons as R

STC = Path(__file__).resolve().parents[2]            # the stc folder
ROOT = STC.parent                                    # the repository
GOLDEN = ROOT / "ui" / "tests" / "lang-golden.json"
PROBLEMS = ROOT / "apps" / "studio" / "web" / "tests" / "fixtures" / "edit" / "problems.json"
DATA = STC / "src" / "stc" / "data"


# ------------------------------------------------------------------------------------------------ the renderer --

def test_fill_gives_uis_golden_examples():
    if not GOLDEN.is_file():
        pytest.skip(f"ui's golden examples are not here ({GOLDEN}): stc is installed without the repository's ui folder")
    g = json.loads(GOLDEN.read_text(encoding="utf-8"))
    assert len(g["cases"]) >= 31
    for c in g["cases"]:
        assert T.fill(c["tpl"], c["params"], c["lang"], g["names"][c["lang"]], g["sentences"][c["lang"]]) == c["out"], c


def test_fill_numbers_lists_and_slots():
    assert T.fill("{v:num:2}", {"v": 1.005}) == "1.01"                         # half away from zero on the number as written
    assert T.fill("{v:num:0}", {"v": -12500.5}, "de") == "-12.501" and T.fill("{v:num:0}", {"v": 9999.4}, "de") == "9999"
    assert T.fill("{v}", {"v": 12500}, "en") == "12,500" and T.fill("{v}", {"v": 3.0}, "de") == "3"
    assert T.fill("{v:pct}", {"v": 0.425}, "de") == "43 %" and T.fill("{v:pct:1}", {"v": "0.375"}, "de") == "37,5 %"
    assert T.fill("{v:m}", {"v": "x"}) == "–" and T.fill("{v:m2}", {"v": float("nan")}) == "–"
    assert [T.fill("{t:duration}", {"t": t}, "de") for t in (45, 180, 150, 600, 4800, 3600, -1)] == \
        ["45 s", "3 min", "2 min 30 s", "10 min", "1 h 20 min", "1 h", "–"]
    assert T.fill("{x:list}", {"x": ["A"]}) == "A" and T.fill("{x}", {"x": ["A", "B"]}, "de") == "A und B" and T.fill("{x:list}", {"x": []}) == ""
    assert T.fill("{n} {n|room|rooms}", {"n": "1"}) == "1 room" and T.fill("{n|Raum|Räume}", {"n": 0}, "de") == "Räume"
    assert T.fill("{r:room} {t:apt} {t:apt}", {"r": "Corridor", "t": "3r"}, "de") == "Flur 3 Zi. 3 Zi."
    assert T.fill("{r:room} {t:apt} {u:apt}", {"r": "Corridor", "t": "3r", "u": "loft"}, "en") == "Corridor 3r loft"
    assert T.fill("{c:criterion} {d:criterion}", {"c": "a", "d": "b"}, "de", {"criterion": {"a": "A"}}) == "A b"
    assert T.fill("{c:criterion}", {"c": "a"}, "de") == "a"                    # no tables handed in: the id
    assert T.fill("{x} {y:m} {z|a|b}", {"x": None}) == "{x} {y:m} {z|a|b}"     # a slot without a value stays as written
    assert T.fill("no slot { here }", {"here": 1}) == "no slot { here }"


def test_say_fallbacks_and_missing(monkeypatch):
    assert T.say("stretch.too_far") == "stretch over 3.75 m" and T.say("stretch.too_far", None, "de") == "Streckung über 3,75 m"
    assert T.say("stretch.fails.line", {"line": "min-room-area"}, "de") == "nicht erfüllt: Mindestflächen der Räume"   # stc's own names
    assert T.say("stretch.fails.line", {"line": "min-room-area"}, "de", {}) == "nicht erfüllt: min-room-area"
    with pytest.raises(KeyError):
        T.say("no.such.code")
    with pytest.raises(ValueError):
        T.table("fr")
    assert T.say_or("the words of an old record", "no.such.code", {}, "de") == "the words of an old record"
    assert T.say_or("the words of an old record", None, None, "de") == "the words of an old record"
    assert T.say_or("stretch over 3.75 m", "stretch.too_far", {}, "de") == "Streckung über 3,75 m"
    assert T.say_or("the record's own words", "stretch.too_far", {}, "en") == "the record's own words"
    assert T.message("a", "b", {"n": 1}) == {"text": "a", "code": "b", "params": {"n": 1}}
    assert T.missing("de") == [] and T.missing("en") == []
    # a code and a name without German: listed, and said in English
    de = json.loads(json.dumps(T._doc("de")))
    del de["sentences"]["stretch.too_far"], de["names"]["rule"]["R2"]
    real = T._doc
    monkeypatch.setattr(T, "_doc", lambda lang: de if lang == "de" else real(lang))
    monkeypatch.setattr(T, "_names", T.names)
    assert T.missing("de") == ["stretch.too_far", "names.rule.R2"]
    assert T.say("stretch.too_far", {}, "de") == "stretch over 3.75 m"
    assert T.names("de")["rule"]["R2"] == "Minimum room area" and T.names("de")["rule"]["R3"] == "Mindestbreite"
    assert "stretch.too_far" not in T.own("de") and T.table("de")["stretch.too_far"] == "stretch over 3.75 m"


def test_both_languages_hold_the_same_codes_slots_and_names():
    en, de = T._doc("en"), T._doc("de")
    assert list(en["sentences"]) == list(de["sentences"]) == T.codes() and len(T.codes()) == len(set(T.codes()))
    for code in T.codes():
        assert T.slots(en["sentences"][code]) == T.slots(de["sentences"][code]), code
        for tpl in (en["sentences"][code], de["sentences"][code]):       # nothing brace-like is left outside the syntax
            assert "{" not in T.SLOT.sub("", tpl) and "}" not in T.SLOT.sub("", tpl), code
            assert "\u2014" not in tpl, code
    assert {k: list(t) for k, t in en["names"].items()} == {k: list(t) for k, t in de["names"].items()}
    kinds = {m.group(4) for lang in (en, de) for tpl in lang["sentences"].values() for m in T.SLOT.finditer(tpl) if m.group(4)}
    assert kinds - {"num", "m", "m2", "pct", "duration", "list", "commas", "room", "apt"} <= set(en["names"])   # every name kind has its table
    # the kind a list's items are named through ({name:list:kind}, {name:commas:kind}) has its table too
    items = {m.group(5) for lang in (en, de) for tpl in lang["sentences"].values() for m in T.SLOT.finditer(tpl)
             if m.group(4) in ("list", "commas") and m.group(5) and not m.group(5).lstrip("~").isdigit()}
    assert "briefpart" in items and items - {"room", "apt"} <= set(en["names"]), items
    # one room, one German name: the short table says a Studio as the room table (and ui) does
    assert de["names"]["roomshort"]["Studio"] == de["names"]["room"]["Studio"] == "Wohn- und Schlafraum"
    assert set(T.names("de")) == set(T.names("en")) == set(en["names"])
    for k in ("room", "roomtype", "apt", "criterion", "measure", "rule"):
        assert T.names("de")[k] and all(isinstance(v, str) and v for v in T.names("de")[k].values())


def test_the_json_files_are_package_data():
    cfg = (STC / "pyproject.toml").read_text(encoding="utf-8")
    assert '"text/*.json"' in cfg


# --------------------------------------------------------------------------------------------- the long texts --

def test_long_texts_are_german_by_key_with_the_stamp_of_their_english():
    """`long_de.json`: the German of the long texts by key, each but a table cell with the stamp of the English it was
    written for. English has no such file (its texts are read from their own files; the studio's server pairs the two
    and holds the tables complete: apps/studio/server/tests/unit/test_studio_longtexts.py)."""
    assert T.stamp_of("A hall  is at most\n1.725 m wide. ") == T.stamp_of("A hall is at most 1.725 m wide.")
    assert re.fullmatch(r"[0-9a-f]{8}", T.stamp_of("x")) and T.stamp_of("x") != T.stamp_of("y")
    assert T.long_texts("en") == {} and T.long_stamps("en") == {}
    with pytest.raises(ValueError):
        T.long_texts("fr")
    texts, stamps = T.long_texts("de"), T.long_stamps("de")
    assert T.long_texts() == texts and T.long_stamps() == stamps
    assert set(stamps) == {k for k in texts if not k.startswith("cell/")}
    heads = {"criteria", "goals", "strategies", "measures", "intro", "paras", "cell", "pool"}
    for k, v in texts.items():
        assert k.split("/")[0] in heads and isinstance(v, str) and v.strip() == v and v, k
        assert "\u2014" not in v and "  " not in v and "\n" not in v, k                    # no em dash, one line
        assert not re.search(r"\d (?:m²|m|%)(?![\w²])", v), k                              # a no-break space before the unit
        assert not re.search(r"\d\.\d", v), k                                             # a decimal comma
    assert all(re.fullmatch(r"[0-9a-f]{8}", s) for s in stamps.values())
    texts["x"] = "y"
    assert "x" not in T.long_texts("de")                                                 # a copy is handed out


# -------------------------------------------------------------------------------------------- the name tables --

def test_names_carry_the_ids_of_stcs_own_data():
    en, de = T.names("en"), T.names("de")
    # the room types: the nine keys, shown in English as the room types table shows them
    assert en["roomtype"] == RT.SHOWN and list(en["roomtype"]) == list(RT.TYPES9)
    assert en["roomtypeid"] == {i: RT.SHOWN[t] for i, t in RT.TYPE_IDS.items()}
    assert all(de["roomtypeid"][i] == de["roomtype"][t] for i, t in RT.TYPE_IDS.items())
    assert set(RT.TYPES9) <= set(en["room"]) and all(en["room"][t] == t for t in en["room"])
    assert all(T.room_name(t, "de") == de["room"][t] for t in RT.TYPES9) and T.room_name("Atelier", "de") == "Atelier"
    assert list(en["apt"]) == list(RT.APTS) == list(en["aptlong"]) and all(T.apt_type(a, "de") == de["apt"][a] for a in RT.APTS)
    assert de["apt"]["1r"] == "1 Zi." and de["apt"]["5r"] == "5 Zi." and en["apt"]["2r"] == "2r"
    # the criteria lines: every id, its title the bold title of the latest text
    lines = json.loads((DATA / "design_standard" / "criteria_lines.json").read_text(encoding="utf-8"))["lines"]
    from stc.floorplan import extra_checks as EX
    assert sorted(en["criterion"]) == sorted([*lines, *EX.ids()]) and len(lines) == 38      # and the checks outside the standard
    assert sorted(de["criterion"]) == sorted(en["criterion"]) and all(en["criterion"][i] == EX.title_of(i) for i in EX.ids())
    for i, versions in lines.items():
        m = re.match(r"\*\*(.+?)\.\*\*", versions[-1])
        assert en["criterion"][i] == (m.group(1) if m else versions[-1].split(". ")[0]), i
    # the measures: every criterion id of the three files
    ids = [c["criterion"] for f in ("interior_measures", "building_measures", "evals_rankings")
           for c in json.loads((DATA / "criteria" / f"{f}.json").read_text(encoding="utf-8"))["criteria"]]
    assert sorted(en["measure"]) == sorted(ids) and len(ids) == len(set(ids)) == 91


def test_title_tables_carry_the_standards_goals_strategies_and_headings():
    """The titles a page shows in German by id: every goal and strategy of the standard's files with its English title
    (so a title that is the standard's is known as such), the headings of the four files by their English, and the
    English a page compares a title with (`titles_en`)."""
    en, de = T.names("en"), T.names("de")
    design = STC / "floorplan-designer" / "design"
    heads = []
    for kind, f in (("goal", "goals"), ("strategy", "strategies"), ("criterion", "criteria"), (None, "measures")):
        md = (design / f"{f}.md").read_text(encoding="utf-8")
        heads += re.findall(r"^## (.+?)\s*$", md, re.M)
        lines = dict((i, t) for t, i in re.findall(r"^- \[[ x]\] \*\*(.+?)\.\*\* .*<!-- id: ([\w.-]+) -->\s*$", md, re.M))
        assert lines and len(lines) == len(re.findall(r"^- \[", md, re.M)), f
        if kind == "criterion":
            assert all(en[kind][i] == t for i, t in lines.items())
        elif kind:
            assert en[kind] == lines and list(de[kind]) == list(lines), kind
            assert all(de[kind][i] != t and de[kind][i].strip() == de[kind][i] for i, t in lines.items()), kind
    assert sorted(en["briefgroup"]) == sorted(heads) and len(heads) == len(set(heads)) == 13
    assert all(en["briefgroup"][h] == h and de["briefgroup"][h] != h for h in heads)
    assert T.titles_en() == {k: en[k] for k in ("criterion", "goal", "strategy")} == {k: T._doc("en")["names"][k] for k in T.TITLE_KINDS}
    # the studio's pool of criteria (its ids are held to the pool by the studio server's own test): a German name each
    assert len(en["pool"]) == 17 and all(de["pool"][i] and en["pool"][i] for i in en["pool"])
    assert all(en["poolgroup"][g] == g and de["poolgroup"][g] != g for g in en["poolgroup"]) and len(en["poolgroup"]) == 5
    for k in ("goal", "strategy", "briefgroup", "pool", "poolgroup"):
        assert all("\u2014" not in v for v in de[k].values())


def test_rule_names_cover_every_rule_the_judge_can_fail():
    from stc.floorplan import tools as TL
    rules = {r for table in (TL.CRITERIA_RULES, TL.CRITERIA_RULES_BEFORE) for (rs, _needs, _note) in table.values() for r in rs}
    rules |= set(TL.DESIGN_RULES)

    def walk(x):
        if isinstance(x, dict):
            if isinstance(x.get("rule"), str):
                rules.add(x["rule"])
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    for p in sorted((DATA / "rulesets").glob("*.json")):
        walk(json.loads(p.read_text(encoding="utf-8")))
    en, de = T.names("en")["rule"], T.names("de")["rule"]
    assert rules == set(en) and len(en) == 35
    assert all(de[r] and en[r] for r in rules)


# ------------------------------------------------------------------------- codes: the English is today's string --

WHOLE = ["same outline (exact or outline tier of today)", "stretch over 3.75 m", "no band outside the wet rooms and doors",
         "fails outline mismatch", "fails a room vanishes", "fails entrance", "fails None", "fails window-habitable",
         "fails no-hall-on-facade", "fails min-room-area", "fails max-room-area", "fails max-elongation", "fails max-corners",
         "fails min-room-width", "fails room-one-piece", "fails bedroom-largest"]
STEPS = ["no interior on the simpler pattern", "the simpler outline has no entrance wall", "block: the block touches several rooms",
         "block: the block lies on a wet room or the hall", "block: a door, room line or free wall on the block",
         "block: the entrance moves", "block: outline mismatch", "block: a room vanishes", "block: entrance",
         "block: room-one-piece", "block: min-room-width", "block: min-room-area", "block: window-habitable"]


def test_stretch_reasons_have_codes_and_their_english_is_the_reason():
    why = Counter({k: i + 1 for i, k in enumerate(WHOLE)})
    why.update({SM.STEP + k: 2 for k in STEPS})
    why.update({SM.SIMPLER + k: 3 for k in WHOLE})
    why["unreadable"] = 1
    before = dict(why)
    rows = SM.why_codes(why)
    assert dict(why) == before and [r["text"] for r in rows] == list(why) and [r["n"] for r in rows] == list(why.values())
    for r in rows:
        assert r["code"] is not None, r["text"]
        assert T.say(r["code"], r["params"], "en") == r["text"]
        assert T.say(r["code"], r["params"], "de") != r["text"] or r["text"] == ""
    assert T.say(*[(r["code"], r["params"]) for r in rows if r["text"] == "fails min-room-width"][0], "de") == "nicht erfüllt: Mindestbreiten der Räume"
    assert [T.say(r["code"], r["params"], "de") for r in rows if r["text"] == "local: block: the entrance moves"] == \
        ["Versprung oder Einschnitt: der Eingang verschiebt sich"]


def test_stretch_reasons_without_a_code_are_reported_not_dropped():
    why = {"stretch over 3.75 m": 4, "a reason of a later version": 2, "local: block: something new": 1, "fails a rule nobody knows": 5,
           SM.FAILED: "ValueError: the words of the error"}
    rows = SM.why_codes(why)
    assert [(r["text"], r["code"], r["n"]) for r in rows] == [
        ("stretch over 3.75 m", "stretch.too_far", 4), ("a reason of a later version", None, 2), ("local: block: something new", None, 1),
        ("fails a rule nobody knows", None, 5), (SM.FAILED, "stretch.local.failed", 1)]
    assert rows[-1]["detail"] == "ValueError: the words of the error" and T.say(rows[-1]["code"]) == SM.FAILED
    assert SM.why_codes({}) == [] and SM.why_codes(None) == []


def test_stretch_reasons_are_the_words_of_the_code_that_gives_them():
    """Every reason the table knows is written in the module that counts it: a reworded reason fails here."""
    src = inspect.getsource(SI) + inspect.getsource(SL)
    for k in WHOLE[:3] + STEPS[:2]:
        assert f'"{k}"' in src, k
    for k in WHOLE[3:] + STEPS[2:]:
        word = k.split(" ", 1)[1] if k.startswith("fails ") else k[len("block: "):]
        assert word == "None" or f'"{word}"' in src, k
    assert '"fails " + str(last)' in src and '"block: " + str(reason)' in src
    # every reason `evaluate`, `_size` and `local_check` can give has a code (the pending one is never counted)
    given = set(re.findall(r'return False, "([^"]+)"', src))
    known = {k.split(" ", 1)[1] for k in WHOLE if k.startswith("fails ")} | {k[len("block: "):] for k in STEPS if k.startswith("block: ")}
    assert given <= known | set(SM._LINES), given - known - set(SM._LINES)
    for g in given:
        assert SM._why_code("fails " + g)[0] or SM._why_code(SM.STEP + "block: " + g)[0], g


def test_stretch_matches_real_reasons_have_codes():
    """The reasons of a real call (the fixtures of test_stretch_match): its answer is unchanged, its reasons all coded."""
    import test_stretch_match as TS
    ix, seen = TS.index(), set()
    for cells in TS.TARGETS.values():
        target = TS.brief_of(cells)
        ms, why = SM.stretch_matches(ix, TS.LIM, target)
        rows = SM.why_codes(why)
        assert (ms, why) == SM.stretch_matches(ix, TS.LIM, target) and [r["text"] for r in rows] == list(why)
        assert all(r["code"] and T.say(r["code"], r["params"]) == r["text"] for r in rows), rows
        seen |= set(why)
    assert len(seen) >= 3, seen
    assert SM.why_codes({"unreadable": 1}) == [{"text": "unreadable", "code": "stretch.unreadable", "params": {}, "n": 1}]


def test_option_scores_whys_have_codes_and_the_answers_are_unchanged():
    f = OS.furnishable([], None)
    assert f == {"available": False, "why": "no store of facts of the archive's interiors: the lookup cannot be made"}
    assert OS.archive_alone(f) is f
    a = OS.archive_alone({"available": True, "share": 0.5})
    assert a == {"available": True, "share": 0.5, "stretched": {"ready": False, "why": "the stretched count was not ready: ranked on the archive alone"}}
    for why in (f["why"], a["stretched"]["why"]):
        c = OS.why_code(why)
        assert c["text"] == why and T.say(c["code"], c["params"]) == why and T.say(c["code"], c["params"], "de") != why
    assert OS.why_code("the stretch index is being built") == {"text": "the stretch index is being built", "code": None, "params": {}}
    src = inspect.getsource(OS).split("WHY_CODES = ")[0]
    assert all(f'"{w}"' in src for w in OS.WHY_CODES)                 # the table's words are the functions' words


def _plan(*types):
    return {"legend": {chr(97 + i): t for i, t in enumerate(types)}, "grid": ["a"]}


def test_generated_whys_have_codes_and_their_english_is_the_why():
    whys = [RK.room_count(None, "3r")[1], RK.room_count(_plan("Living room"), None)[1], RK.room_count(_plan("Living room"), "x")[1],
            RK.room_count(_plan("Bedroom", "Living room", "Studio"), "4r")[1], RK.room_count(_plan("Bedroom"), "1r")[1]]
    prog = {"ticked": True, "kitchens": 1, "counts": {"3r": {"Living room": (1, 1), "Bedroom": (1, 2), "Children": (1, None), "Bathroom": (1, 1),
                                                             "Kitchen": (0, 0), "Open kitchen": (0, 1), "WC": (0, 1)}}}
    whys.append(RK.programme_ok(_plan("Bathroom", "Bathroom", "Kitchen", "Kitchen", "Atelier", "Bedroom", "Bedroom", "Bedroom"), "3r", prog)[1])
    whys += ["unreadable", "zone_enclosed", "2 Bathroom where 1; unreadable", "no plan", "; ".join(RK.CONVERT_REASONS)]
    assert whys[0] == "no plan" and whys[1] == "apartment type None" and whys[2] == "apartment type 'x'"
    assert whys[3] == "2 living rooms; 1 bedrooms where 3; no kitchen; no bathroom" and whys[4] == "0 living rooms; 1 bedrooms where 0; no kitchen; no bathroom"
    assert whys[5] == ("0 Living room where 1; 3 Bedroom where 1 to 2; 0 Children where 1 or more; 2 Bathroom where 1; 2 Kitchen where none; "
                       "2 kitchens where 1; 1 Atelier the programme does not know")
    for why in whys:
        rows = RK.why_codes(why)
        assert "; ".join(r["text"] for r in rows) == why
        assert all(r["code"] for r in rows), (why, rows)
        assert "; ".join(T.say(r["code"], r["params"], "en") for r in rows) == why
    de = [T.say(r["code"], r["params"], "de") for r in RK.why_codes(whys[5])]
    assert de == ["Wohnzimmer: 0 statt 1", "Schlafzimmer: 3 statt 1 bis 2", "Kinderzimmer: 0 statt mindestens 1", "Bad: 2 statt 1", "Küche: 2 statt 0",
                  "2 Küchen statt 1", "Atelier: 1, im Raumprogramm nicht vorgesehen"]
    assert T.say(*[(r["code"], r["params"]) for r in RK.why_codes("zone_enclosed")][0], "de") == "eine Zone ist von Räumen eingeschlossen"
    # words without a code (an error's own) are kept as they are; nothing is dropped
    assert RK.why_codes("KeyError: 'x'; no plan") == [{"text": "KeyError: 'x'", "code": None, "params": {}},
                                                      {"text": "no plan", "code": "generated.no_plan", "params": {}}]
    assert RK.why_codes(None) == [] and RK.why_codes("") == [] and GJ.why_codes("unreadable") == RK.why_codes("unreadable")


def test_generated_words_the_page_parses_are_unchanged():
    assert RK.rules_failing("R8, R11: fail, pass") == {"R8"} and RK.items_of("R3: fail: Bedroom 'a' ...; Hall 'c' ...") == 2


def test_generated_convert_reasons_are_the_converters():
    from stc.floorplan import generated as GN
    assert set(re.findall(r'_Reject\("([a-z_]+)"', inspect.getsource(GN))) == set(RK.CONVERT_REASONS)
    assert all(T.say("generated.convert." + c) == c for c in RK.CONVERT_REASONS)


def test_reuse_reasons_have_codes_and_their_english_is_the_reason():
    ev = {"valid": True, "target_met": True, "failed": [], "judge": []}
    whys = [RU._brief_state(None, "ignore")["why"], RU._brief_state(None, "check")["why"], RU._brief_state(ev, "check")["why"],
            RU._measure_state(None, "furniture", {})["why"], RU._by_design({"kind": "archive", "id": "a"}, None, {"a"}),
            RU._by_design({"kind": "archive", "id": "a"}, {"b"}, None), "as drawn", "mirrored (mx)",
            "the plan as placed has the type 3r; the brief asks for 2r", "archive: other type", "project: brief not on this outline"]
    src = inspect.getsource(RU).split("# ------------------------------------------------------------------------- the reasons in two languages")
    own = src[0] + src[1].split("\ndef _source_block", 1)[1]            # the module without the table of this helper
    for text in list(RU._WHY_CODES) + list(RU._LEFT_CODES):
        assert f'"{text}"' in own, text                                 # the table's words are the module's words
        whys += [text] if text in RU._WHY_CODES else [f"archive: {text}", f"project: {text}"]
    for w in whys:
        r = RU.why_code(w)
        assert r["text"] == w and r["code"], w
        assert T.say(r["code"], r["params"], "en") == w
    assert T.say(**{k: RU.why_code("the plan as placed has the type 3r; the brief asks for 2r")[k] for k in ("code", "params")}, lang="de") == \
        "der eingesetzte Grundriss hat den Typ 3 Zi.; die Vorgaben verlangen 2 Zi."
    assert all(T.say(c) for c in RU.FIT_CODES.values()) and set(RU.FIT_CODES) == {"shape", "outline"}
    # words without a code stay, with their count
    assert RU.why_codes({"archive: other type": 3, "archive: cannot be placed (ValueError)": 1}) == [
        {"text": "archive: other type", "code": "reuse.left.archive.other_type", "params": {}, "n": 3},
        {"text": "archive: cannot be placed (ValueError)", "code": None, "params": {}, "n": 1}]
    assert RU.why_codes(["82.5 as placed on this apartment (min 80)"])[0]["code"] is None and RU.why_codes(None) == []


# ----------------------------------------------------------------------------------- the edit card's problems --

def _cases():
    if not PROBLEMS.is_file():
        pytest.skip(f"the edit card's golden problems are not here ({PROBLEMS})")
    return json.loads(PROBLEMS.read_text(encoding="utf-8"))


def test_problem_codes_say_the_cards_words():
    cases = _cases()
    total = coded = exact = 0
    for key, c in cases.items():
        for name in (R.shown_names(c["plan"]), lambda ch: None):
            lines = R.problem_lines(c["check"], name)
            free = R.problem_codes(c["check"], name, checked=False)
            kept = R.problem_codes(c["check"], name)
            assert [{k: p[k] for k in ("text", "room", "title")} for p in kept] == lines and len(free) == len(kept), key
            for f, p in zip(free, kept):
                total += 1
                assert set(p) == {"text", "room", "title", "line", "code", "params"}
                if f["code"] is None:
                    assert p["code"] is None and p["params"] == {}
                    continue
                en = T.say(f["code"], f["params"], "en")
                assert R.same_words(en, f["text"]), (f["code"], en, f["text"])       # a template that does not say the words fails here
                assert p["code"] == f["code"] and p["params"] == f["params"]
                assert T.say(p["code"], p["params"], "de") != p["text"]
                coded += 1
                exact += en == f["text"]
    assert total and coded / total > 0.6 and exact / coded > 0.8, (total, coded, exact)


def test_problem_codes_single_items():
    name = {"b": "Bedroom 2", "l": "Living", "h": "Hall"}.get

    def fail(**x):
        return {"failed": [{"id": "min-room-area", "title": "Minimum room areas", "rules": [x["rule"]]}], "failures": [x]}
    p, = R.problem_codes(fail(rule="R2", room="b", value=8.46, param=10), name)
    assert p == {"text": "Bedroom 2: 8.5 m², at least 10 m²", "room": "b", "title": "Minimum room areas", "line": "min-room-area",
                 "code": "problem.R2", "params": {"room": "Bedroom", "nr": " 2", "v": 8.5, "p": 10}}
    assert T.say(p["code"], p["params"], "en") == p["text"] and T.say(p["code"], p["params"], "de") == "Schlafzimmer 2: 8,5 m², mindestens 10 m²"
    p, = R.problem_codes(fail(rule="R2", room="b", value=8.5, param=8.96), name)      # a1 writes 9.0, the template 9: the same words
    assert p["text"] == "Bedroom 2: 8.5 m², at least 9.0 m²" and p["code"] == "problem.R2" and T.say(p["code"], p["params"]) == "Bedroom 2: 8.5 m², at least 9 m²"
    p, = R.problem_codes(fail(rule="DOORW", room="b", **{"from": "l"}, value=1, param=2), name)
    assert p["text"] == "The door from the Living into the Bedroom 2: 1 cell side wide (0.63 m), it must be 2 (1.25 m)"
    assert T.say(p["code"], p["params"]) == p["text"]
    assert T.say(p["code"], p["params"], "de") == "Tür von Wohnzimmer zu Schlafzimmer 2: 1 Rasterschritt breit (0,63 m), erforderlich 2 (1,25 m)"
    p, = R.problem_codes(fail(rule="R13", room="b", kind="second_way", text="R13 a second way between 'l' and 'h' (an opening)"), name)
    assert p["text"].startswith("Living and Hall: a second way between them (an opening)") and T.say(p["code"], p["params"]) == p["text"]
    # a room the canvas names in its own words: the English is still the words, the German keeps the name
    p, = R.problem_codes(fail(rule="R3", room="b", value=3, param=4), {"b": "Atelier 2"}.get)
    assert T.say(p["code"], p["params"]) == p["text"] == "Atelier 2: 1.88 m wide, at least 2.5 m" and T.say(p["code"], p["params"], "de").startswith("Atelier 2: 1,88 m breit")
    # several single room types too many: a list of names (merge 3)
    p, = R.problem_codes(fail(rule="R1", extra=["Bedroom", "WC"]), name)
    assert p["text"] == "More rooms than the apartment type has: Bedroom and WC" == T.say(p["code"], p["params"]) and p["code"] == "problem.R1.extra.list"
    assert T.say(p["code"], p["params"], "de") == "Mehr Räume als der Wohnungstyp vorsieht: Schlafzimmer und WC"
    # words without a code: no code, no params, the words as they are
    p, = R.problem_codes(fail(rule="R1", extra=["Bedroom", "WC", "WC"]), name)
    assert p["text"] == "More rooms than the apartment type has: Bedroom and 2 WC" and p["code"] is None and p["params"] == {}
    p, = R.problem_codes(fail(rule="R1", extra=["WC", "WC"]), name)
    assert p["code"] == "problem.R1.extra.n" and T.say(p["code"], p["params"]) == p["text"] == "More rooms than the apartment type has: 2 WC"
    # a line without items: its title by the line's id, only where the title is the line's own
    assert R.problem_codes({"failed": [{"id": "short-hall", "title": "Short hall"}, {"id": "short-hall", "title": "My own line"}]}, name) == [
        {"text": "Short hall", "room": None, "title": None, "line": "short-hall", "code": "problem.line", "params": {"line": "short-hall"}},
        {"text": "My own line", "room": None, "title": None, "line": "short-hall", "code": None, "params": {}}]
    assert R.problem_codes(None, name) == [] and R.problem_lines({"failed": [{"title": "Old line"}]}, name) == [{"text": "Old line", "room": None, "title": None}]


def test_verdict_code():
    for check, problems in (({"valid": True, "target_met": True}, None), ({"valid": True, "target_met": False}, None), (None, None),
                            ({"valid": False, "failed": [1]}, None), ({"valid": False, "failed": [1, 2]}, None)):
        v = R.verdict_code(check, problems)
        assert v["text"] == R.verdict_words(check, problems) == T.say(v["code"], v["params"])
    assert T.say(**{k: R.verdict_code({"valid": False, "failed": [1, 2]})[k] for k in ("code", "params")}, lang="de") == "Nicht gültig: 2 Kriterien nicht erfüllt"
    assert R.verdict_code({"valid": True}, ["the grid has a hole"]) == {"text": "Not a plan yet: the grid has a hole", "code": None, "params": {}}


def test_reasons_is_the_studios_table_while_the_studio_keeps_its_copy():
    """The words moved here from the studio's `problem_words`; until the studio imports them from stc the two must give
    the same lines. Skipped where the studio's server is not on the path."""
    PW = pytest.importorskip("stc_studio.problem_words", reason="the studio's server (apps/studio/server/src) is not on the path")
    for key, c in _cases().items():
        for name in (PW.shown_names(c["plan"]), lambda ch: None):
            assert R.problem_lines(c["check"], name) == PW.problem_lines(c["check"], name), key
            assert R.verdict_words(c["check"]) == PW.verdict_words(c["check"]) and R.furniture_notes(c["check"], name) == PW.furniture_notes(c["check"], name)
        assert R.room_names(c["plan"]) == PW.room_names(c["plan"])


def test_stamped_files_are_not_read_by_the_text_package():
    """The text package and its helpers import nothing of the three files whose bytes stamp every stored fact."""
    for mod in (T, R):
        src = inspect.getsource(mod)
        assert "import tools" not in src and "floorplan" not in src.split('"""', 2)[2] and "lightspace" not in src.split('"""', 2)[2]
