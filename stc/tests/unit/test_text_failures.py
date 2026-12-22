"""The FAIL lines of a check in plain sentences (`stc.text.failures`), each made by the checker itself: the library's
rules judged on the hand-made plans of `plan2_fixture` (`designer.check.rule_messages`, `tools.plan_failures`). Every
rule a studio's check can fail has its row, and no plain sentence names a rule's id or a variable of the checker."""
import copy
import re
import sys
from pathlib import Path

import pytest

from stc import text as T
from stc.core import doorwall as DW
from stc.designer import check as CK
from stc.evals import rules as R
from stc.evals import rulesets as RS
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL
from stc.text import failures as F

sys.path.insert(0, str(Path(__file__).resolve().parent))
import plan2_fixture as FX  # noqa: E402
from test_rules_m2 import _kitchen_plan, brief_of, door, mdict  # noqa: E402

SRC = Path(__file__).resolve().parents[2] / "src" / "stc"
# what a visitor must not read: a variable of the checker, a comparison, a rule's version
RAW = re.compile(r"\w\.\w+\.|==|>=|<=|\(needs |, needs |\bv\d\b|FAIL|_|None|True|False")


def lines_of(rule, version, m, args=None, panel=None) -> list:
    """The checker's FAIL lines of one library rule on a measured plan (the plan's own letters)."""
    r = RS.library_rule(rule, version) if panel is None else RS._rule_entry({"rule": rule, "version": version, "panel_m": panel})
    if args:
        r["args"] = dict(r["args"], **args)
    rs = {"ruleset": "t", "rules": [r], "valid": [rule], "gate": []}
    res = R.compile_ruleset(rs).evaluate(copy.deepcopy(m))
    return TL.plan_failures(rs, res, m)


def en(line) -> str:
    return "; ".join(m["text"] for m in F.failure(line))


def de(line) -> str:
    return "; ".join(T.say(m["code"], m["params"], "de") for m in F.failure(line))


BASE = {"grid": ["aaabbb", "aaabbb", "hhhhhh", "hhhhhh"], "legend": {"a": "Bedroom", "b": "Children", "h": "Corridor"},
        "doors": door("h", "entrance", [(0.5, 0), (1.5, 0)]) + door("b", "h", [(3.5, 2), (4.5, 2)])}
INTO_BED = {"grid": ["hhhhhh", "hhhhhh", "bbbbbb", "bbbbbb"], "legend": {"b": "Bedroom", "h": "Corridor"},
            "doors": door("b", "entrance", [(0.5, 0), (1.5, 0)]) + door("h", "b", [(0.5, 2), (1.5, 2)])}


def with_doors(*more):
    return dict(BASE, doors=BASE["doors"] + [d for x in more for d in x])


def cases() -> dict:
    """{a name: (the checker's line, English, German)}: the rules measured on plans."""
    toy = mdict(FX.TOY)
    ring = mdict({"grid": ["aaaaaa", "aabbaa", "aaaaaa", "aaaaaa"], "legend": {"a": "Living room", "b": "WC"},
                  "doors": door("a", "entrance", [(0.5, 0), (1.5, 0)]) + door("b", "a", [(2.5, 2), (3.5, 2)])})
    pinch = mdict({"grid": ["aabbbb", "aabbbb", "bbaabb", "bbaabb"], "legend": {"a": "Living room", "b": "Bedroom"}, "doors": door("b", "entrance", [(0.5, 0), (1.5, 0)])})
    long = mdict({"grid": ["bbbbbb", "aaaaaa", "hhhhhh", "hhhhhh"], "legend": {"a": "Bedroom", "b": "Kitchen", "h": "Corridor"},
                  "doors": door("h", "entrance", [(0.5, 0), (1.5, 0)])})
    kitchen = mdict(_kitchen_plan("closed"), brief_of(8, 7, north_facade_from=4))
    loop = mdict(dict(FX.TOY, doors=FX.TOY["doors"] + door("b", "a", [(4.5, 2), (5.5, 2)])))
    loop_open = mdict(dict(FX.TOY, doors=FX.TOY["doors"] + door("k", "h", [(0.5, 2), (1.5, 2)])))
    # a hall that turns often: its corners are counted by hand (the rule reads the measure alone)
    turns = copy.deepcopy(toy)
    next(r for r in turns["rooms"] if r["char"] == "h")["corners"] = 12
    first = lambda rule, v, m, **k: lines_of(rule, v, m, **k)[0]      # noqa: E731
    return {
        "S1": (first("S1", 2, mdict(FX.CUT, brief_of(4, 3))), "Studio 'a': in 2 pieces, it must be one", "Wohn- und Schlafraum „a“: besteht aus 2 Teilen, der Raum muss zusammenhängen"),
        "S1 v1": (first("S1", 1, pinch), "Living room 'a': in 2 pieces, it must be one", "Wohnzimmer „a“: besteht aus 2 Teilen, der Raum muss zusammenhängen"),
        "S2 hole": (first("S2", 1, ring), "Living room 'a': 1 hole, none allowed", "Wohnzimmer „a“: 1 Loch, nicht zulässig"),
        "R4'": (first("R4'", 1, turns), "Hall 'h': 12 corners, at most 8", "Flur „h“: 12 Ecken, höchstens 8"),
        "R6": (first("R6", 3, long), "Bedroom 'a': 7.58 times as long as wide, at most 2.5", "Schlafzimmer „a“: 7,58-mal so lang wie breit, höchstens 2,5"),
        "R7": (next(x for x in lines_of("R7", 2, long) if "'a'" in x), "Bedroom 'a': 0.625 m of outside wall, at least 1.25 m for a window",
               "Schlafzimmer „a“: 0,625 m Außenwand, mindestens 1,25 m für ein Fenster"),
        "R7 none": (first("R7", 2, kitchen), "Separate kitchen 'k': no window, because it has no outside wall; at least 1.25 m required",
                    "Küche „k“: kein Fenster, weil der Raum keine Außenwand hat; verlangt sind mindestens 1,25 m"),
        "R10": (first("R10", 1, mdict(dict({k: v for k, v in FX.TOY.items() if k != "open"}, legend=dict(FX.TOY["legend"], k="Open kitchen")))),
                "Open kitchen zone 'k': 1.25 m along the living room, at least 2.5 m", "Offene Küche „k“: 1,25 m gemeinsame Kante mit dem Wohnzimmer, mindestens 2,5 m"),
        "R2": (first("R2", 3, toy, panel=TL.PANEL_M), "Living room 'a' 2.58 m² is below 14.68 m²", "Wohnzimmer „a“: 2,58 m², Mindestwert 14,68 m²"),
        "R3": (first("R3", 3, toy, panel=TL.PANEL_M), "Living room 'a' is 0.55 m wide, below 2.35 m", "Wohnzimmer „a“: 0,55 m breit, Mindestwert 2,35 m"),
        "R1": (first("R1", 2, mdict(FX.TOY, brief_of())), "The apartment type needs one more room: Bathroom", "Für den Wohnungstyp fehlt ein Raum: Bad"),
        "R8 entered": (first("R8", 5, mdict(with_doors(door("a", "b", [(3, 2.5), (3, 3.5)])))),
                       "Bedroom 'a' is entered through Children's room 'b'; it must be entered from the hall, living room or studio",
                       "Schlafzimmer „a“ wird über Kinderzimmer „b“ betreten; zulässig ist der Zugang über Flur, Wohnzimmer oder Wohn- und Schlafraum"),
        "R8 unreached": (first("R8", 5, mdict(BASE)), "Bedroom 'a': cannot be reached from the entrance", "Schlafzimmer „a“: vom Eingang nicht erreichbar"),
        "R8 entrance": (first("R8", 5, mdict(INTO_BED)), "The entrance opens into Bedroom 'b'; it must open into the hall, living room or studio",
                        "Hinter dem Eingang liegt Schlafzimmer „b“; zulässig sind Flur, Wohnzimmer oder Wohn- und Schlafraum"),
        "REACH": (first("REACH", 1, mdict(BASE)), "Bedroom 'a': cannot be reached from the entrance, because no door or opening leads to it",
                  "Schlafzimmer „a“: vom Eingang nicht erreichbar, weil keine Tür oder Öffnung hineinführt"),
        "R11": (first("R11", 1, mdict(dict(INTO_BED, legend={"b": "Kitchen", "h": "Corridor"}))), "The entrance opens into a kitchen, which is never allowed",
                "Der Eingang führt in eine Küche, das ist nicht zulässig"),
        "R13": (first("R13", 2, loop), "Bedroom 'b' and Living room 'a': a second way between them (a door), one way into every room allowed",
                "Schlafzimmer „b“ und Wohnzimmer „a“: ein zweiter Weg zwischen beiden (eine Tür), zulässig ist ein Weg in jeden Raum"),
        "R13 opening": (first("R13", 2, loop_open), "Living room 'a' and Separate kitchen 'k': a second way between them (an opening), one way into every room allowed",
                        "Wohnzimmer „a“ und Küche „k“: ein zweiter Weg zwischen beiden (eine Öffnung), zulässig ist ein Weg in jeden Raum"),
        "R13 unreached": (first("R13", 2, mdict(BASE)), "Bedroom 'a': cannot be reached from the entrance", "Schlafzimmer „a“: vom Eingang nicht erreichbar"),
        "DOOR wall": (first("DOOR", 3, mdict(with_doors(door("a", "h", [(3, 2.5), (3, 3.5)])))), "The door between 'a' and 'h' does not lie on the wall the two rooms share",
                      "Die Tür zwischen „a“ und „h“ liegt nicht auf der gemeinsamen Wand der beiden Räume"),
        "DOOR point": (first("DOOR", 3, mdict(with_doors(door("a", "h", [(1.3, 2)])))), "The door between 'a' and 'h' is drawn as a point, without a width",
                       "Die Tür zwischen „a“ und „h“ ist als Punkt ohne Breite gezeichnet"),
        "DOOR place": (first("DOOR", 3, mdict(with_doors(door("a", "h", [(0.5, 2)], origin="inferred")))), "The door between 'a' and 'h' is not in an allowed place",
                       "Die Tür zwischen „a“ und „h“ liegt nicht an einer zulässigen Stelle"),
        "DOOR v2": (first("DOOR", 2, mdict(with_doors(door("a", "h", [(0.5, 2)])))), "The door between 'a' and 'h' is not in an allowed place",
                    "Die Tür zwischen „a“ und „h“ liegt nicht an einer zulässigen Stelle"),
        "DOORW": (first("DOORW", 1, mdict(with_doors(door("a", "h", [(0.5, 2)])))), "The door between 'a' and 'h' is 0.625 m wide, it must be 1.25 m",
                  "Die Tür zwischen „a“ und „h“ ist 0,625 m breit, verlangt sind 1,25 m"),
        "DOORW point": (first("DOORW", 1, mdict(with_doors(door("a", "h", [(1.3, 2)])))), "The door between 'a' and 'h' is drawn as a point, without a width",
                        "Die Tür zwischen „a“ und „h“ ist als Punkt ohne Breite gezeichnet"),
        "OPENW": (first("OPENW", 1, mdict(dict(FX.TOY, open=[{"rooms": ["a", "k"], "at": [2, 2.5]}]))),
                  "The opening between 'a' and 'k' is 0.625 m wide, at least 1.25 m required", "Die Öffnung zwischen „a“ und „k“ ist 0,625 m breit, verlangt sind mindestens 1,25 m"),
        "STUB": (first("STUB", 1, mdict(FX.L_OPEN), args={"min_sides": 2}), "The wall beside the opening between 'k' and 'l' is 0.625 m long, at least 1.25 m required",
                 "Die Wand neben der Öffnung zwischen „k“ und „l“ ist 0,625 m lang, verlangt sind mindestens 1,25 m"),
        "FREE v1": (first("FREE", 1, toy), "Living room 'a': the free-standing wall leaves 0.625 m beside it, at least 1.25 m",
                    "Wohnzimmer „a“: neben der frei stehenden Wand bleiben 0,625 m, mindestens 1,25 m"),
        "FREE v2": (first("FREE", 2, toy, panel=TL.PANEL_M), "Living room 'a': the free-standing wall leaves 0.55 m beside it, at least 1.1 m",
                    "Wohnzimmer „a“: neben der frei stehenden Wand bleiben 0,55 m, mindestens 1,1 m"),
        "F60": (first("F60", 2, mdict(FX.TOY, score=50.0)), "Furniture score 50, at least 60 required", "Möblierbarkeit 50 Punkte, verlangt sind mindestens 60"),
        "F60 complete": (first("F60", 2, mdict(FX.TOY, complete=False)), "Minimum furniture score: not every room is fully furnished",
                         "Mindestpunktzahl der Möblierbarkeit: nicht alle Räume sind vollständig möbliert"),
    }


def design_cases() -> dict:
    """The design rules' lines (`rules.builtin_design`), made by the rules on design facts written by hand."""
    def line(rule, facts, k=0):
        m = {"apartment": {"type": "3r", "plan2_checks": {"design": facts}}, "rooms": [], "doors": []}
        return lines_of(rule, 1, m)[k]
    types = {"h": "Corridor", "l": "Living room", "b": "Bedroom", "c": "Children", "k": "Kitchen", "w": "WC", "o": "Open kitchen"}
    hall = "from 2 rooms on the entrance opens into a hall, which may be open to the living room)"
    return {
        "HALLF": (line("HALLF", {"types": types, "halls": {"h": {"facade_grids": 2}}}), "Hall 'h' has 1.25 m of outside wall; a hall lies away from the facade",
                  "Flur „h“ hat 1,25 m Außenwand; ein Flur soll nicht an der Fassade liegen"),
        "ENTH": (line("ENTH", {"types": types, "apt_rooms": 3, "entrance_room": "l", "entrance_room_type": "Living room"}),
                 "Entrance into a hall: the entrance opens into the living room 'l', not into a hall (a 3-room apartment; " + hall,
                 "Eingang in einen Flur: hinter dem Eingang liegt Wohnzimmer „l“, kein Flur (3-Zimmer-Wohnung; ab 2 Zimmern führt der Eingang in einen Flur, der zum Wohnzimmer offen sein darf)"),
        "SLEEPH": (line("SLEEPH", {"types": types, "sleeping_via_day": {"c": "o"}}), "Children's room 'c' is reached only through the open kitchen zone 'o'",
                   "Kinderzimmer „c“ ist nur über offene Küche „o“ erreichbar"),
        "ENCL": (line("ENCL", {"types": types, "not_enclosed": {"b": ["h"]}}), "Bedroom 'b' is open to the hall 'h'; it is enclosed by walls with doors only",
                 "Schlafzimmer „b“ ist zu Flur „h“ hin offen; der Raum muss durch Wände abgeschlossen sein und darf nur Türen haben"),
        "ENCL two": (line("ENCL", {"types": types, "not_enclosed": {"w": ["h", "c"]}}),
                     "WC 'w' is open to the hall 'h' and the children's room 'c'; it is enclosed by walls with doors only",
                     "WC „w“ ist zu Flur „h“ und Kinderzimmer „c“ hin offen; der Raum muss durch Wände abgeschlossen sein und darf nur Türen haben"),
        "JOG": (line("JOG", {"types": types, "wall_jogs": [{"offset_grids": 1, "at": [5, 3]}]}),
                "No wall jog: a wall steps aside by 0.625 m at [5, 3] (grid units); walls continue on one line or step by more",
                "Kein Wandversprung: eine Wand verspringt um 0,625 m bei [5, 3] (Rasterkoordinaten); Wände sollen in einer Linie weiterlaufen oder deutlicher verspringen"),
        "HALLD": (line("HALLD", {"types": types, "halls": {"h": {"m2_per_connection": 2.5, "area_m2": 10.0, "n_connections": 4}}}),
                  "Hall 'h' has 2.50 m² of floor per door or opening it serves (10.00 m², 4 doors and openings); at most 2 m²",
                  "Flur „h“ hat 2,50 m² Fläche je Tür oder Öffnung (10,00 m², 4 Türen und Öffnungen), Höchstwert 2 m²"),
        "BEDL": (line("BEDL", {"types": types, "sleeping_m2": {"b": 12.0, "c": 13.456}}),
                 "Children's room 'c' (13.46 m²) is larger than the bedroom 'b' (12.00 m²); the bedroom is the largest bedroom (swap the two labels)",
                 "Kinderzimmer „c“ (13,46 m²) ist größer als Schlafzimmer „b“ (12,00 m²); das Schlafzimmer soll das größte der Schlaf- und Kinderzimmer sein (die beiden Bezeichnungen tauschen)"),
        "KOPEN": (line("KOPEN", {"types": types, "kitchens": {"k": {"kind": "closed", "only_via_living": True, "living_neighbours": ["l"], "opening_grids": 0}}}),
                  "Kitchen 'k' is reached only from the living room 'l' and is closed to it (it has only a door); open it as an open kitchen or give it a door to the hall",
                  "Küche „k“ ist nur über Wohnzimmer „l“ erreichbar und dorthin geschlossen (nur eine Tür); als offene Küche zeichnen oder eine Tür zum Flur vorsehen"),
        "KOPEN opening": (line("KOPEN", {"types": types, "kitchens": {"k": {"kind": "closed", "only_via_living": True, "living_neighbours": ["l"], "opening_grids": 2}}}),
                          "Kitchen 'k' is reached only from the living room 'l' and is closed to it (its widest straight opening toward it is 1.25 m); "
                          "open it as an open kitchen or give it a door to the hall",
                          "Küche „k“ ist nur über Wohnzimmer „l“ erreichbar und dorthin geschlossen (breiteste gerade Öffnung 1,25 m); als offene Küche zeichnen oder eine Tür zum Flur vorsehen"),
    }


def test_every_line_the_checker_prints_reads_as_a_plain_sentence():
    for k, (line, e, g) in {**cases(), **design_cases()}.items():
        assert line.startswith("FAIL "), (k, line)
        assert (en(line), de(line)) == (e, g), (k, line)
        for m in F.failure(line):
            assert m["code"] and not RAW.search(m["text"]), (k, m)


def test_every_rule_a_check_can_fail_has_a_sentence():
    """The rules of the app checks, the gate and every criteria line; the lines the tools compute themselves (a size over
    its maximum, the grid, a zone, the open kitchen's definition) print no FAIL line."""
    rules = {r for rs, _needs, _note in [*TL.CRITERIA_RULES.values(), *TL.CRITERIA_RULES_BEFORE.values()] for r in rs}
    rules |= set(TL.APP_CHECKS) | set(TL.DESIGN_RULES) | {"D1a"}
    rules -= {"GRID", "MAXAREA", "OKDEF", "ZONE", "ZONEPART"}
    have = {k.split(" ")[0] for k in {**cases(), **design_cases()}} | {"D1a", "R12", "parse"}      # these three: the tests below
    assert rules <= have, rules - have
    assert {r for rs, _rx, _c, _k in F.ROWS for r in rs} | {"R2", "R3", *TL.DESIGN_RULES, *F.FURNITURE} >= rules
    codes = {c for _r, _rx, c, _k in F.ROWS}
    assert codes <= set(T.codes()) and {c for c in T.codes() if c.startswith("check.failure.")} - codes == {
        "check.failure." + x for x in ("head", "other", "score", "score.none", "incomplete", "furniture_error", "other_rule")}


SIZES = ("the furniture program places every piece of this room type in 7 x 5 or 5 x 8 or 6 x 7 with the door at a corner; 5 x 8 or 8 x 5 or 7 x 6 with "
         "the door in the middle of its wall (squares along the window wall x deep, the door opposite the window wall)")


def test_the_furniture_line_says_its_score_and_what_finds_no_place():
    title = "FAIL D1a v2 (quality gate D1 (a) on the Furnisher run of the plan's model (furn2)): "
    assert title.startswith(f"FAIL D1a v2 ({RS.library_rule('D1a', 2)['title']})")          # the rule's own title
    both = title + "apartment.furn2.complete False (needs == True); apartment.furn2.score 83.82 (needs >= 90)"
    assert en(both) == "Furniture score 83.82, at least 90 required; not every room is fully furnished"
    assert de(both) == "Möblierbarkeit 83,82 Punkte, verlangt sind mindestens 90; nicht alle Räume sind vollständig möbliert"
    assert de(title + "apartment.furn2.complete False (needs == True)") == "Möblierbarkeit: nicht alle Räume sind vollständig möbliert"
    assert de(title + "apartment.furn2.score 89.79 (needs >= 90)") == "Möblierbarkeit 89,79 Punkte, verlangt sind mindestens 90"
    assert de(title + "apartment.furn2.score None (needs >= 90)") == "Möblierbarkeit nicht gemessen, verlangt sind mindestens 90 Punkte"
    assert de(title + "the rule set's valid rules do not all pass") == "Möblierbarkeit: Ziel nicht erreicht, weil eine andere Regel nicht erfüllt ist"
    assert en(title + "the rule set's valid rules do not all pass") == "Furniture score: target not reached, because another rule is not met"
    assert F.SOLID in CK.rule_messages({"rules": []}, {"rules": {"D1a": {"status": "fail", "items": [{"failed": ["ruleset:valid"]}]}}}, {})[0]
    old = "FAIL D1a v1 (quality gate D1 (a)): apartment.furnisher.error timeout (needs == None); apartment.furnisher.score None (needs >= 90)"
    assert de(old) == "Möblierbarkeit nicht gemessen, verlangt sind mindestens 90 Punkte; das Möblierungsprogramm meldete einen Fehler"
    # a room's own line: the pieces by their names in both languages (the checker writes the furniture program's ids)
    sofa = f"FAIL D1a Living room 'd': the Sofa fits nowhere; {SIZES}"
    assert en(sofa) == f"Living room 'd': the Sofa fits nowhere; {SIZES}"
    assert de(sofa).startswith("Wohnzimmer „d“: kein Platz für: Sofa; das Möblierungsprogramm bringt alle Möbel dieses Raumtyps in Räumen von 7 x 5, 5 x 8 oder 6 x 7 unter")
    two = "FAIL D1a Bathroom 'b': the Toilet, the Sinc fit nowhere"
    assert en(two) == "Bathroom 'b': the Toilet, the Washbasin fit nowhere" and de(two) == "Bad „b“: kein Platz für: WC-Becken, Waschtisch"
    lap = "FAIL D1a Living room 'l' is not furnished: the Sofa and the Dining overlap by 0.49 m² (the furniture program found no free place for one of them and put it on the other)"
    assert "the Sofa and the Dining table overlap by 0.49 m²" in en(lap) and de(lap).startswith("Wohnzimmer „l“ ist nicht möbliert: Sofa und Esstisch überlappen sich um 0,49 m²")


def test_the_entrances_faults(monkeypatch):
    """`doorwall.entrance_of`'s own messages (R12), each made by it."""
    cells = [[x, y] for x in range(4) for y in range(3)]
    wall = [[0, 0, "S"], [1, 0, "S"], [3, 0, "S"]]
    shape = {"W": 4, "H": 3, "cells": cells, "door_wall": {"sides": wall}, "sides": [{"cell": c, "side": "S", "flag": "party"} for c in cells]}
    lay = lambda *ats, **k: {"grid": ["aabb"] * 3, "legend": {"a": "Corridor", "b": "WC"},      # noqa: E731
                             "doors": [{"room": r, "from": "entrance", "at": at} for r, at in zip(k.get("rooms", "aaaa"), ats)]}
    fail = lambda *a, **k: ["FAIL " + x for x in DW.entrance_of(k.pop("shape", shape), lay(*a, **k))["fails"]]      # noqa: E731
    want = [(fail([0.5, 0], [1.5, 0], [2.5, 0]), "The entrance is 1.875 m wide, it must be 1.25 m", "Der Eingang ist 1,875 m breit, verlangt sind 1,25 m"),
            (fail([0.5, 0]), "The entrance is 0.625 m wide, it must be 1.25 m", "Der Eingang ist 0,625 m breit, verlangt sind 1,25 m"),
            (fail([0.5, 0], [1.5, 0], shape={k: v for k, v in shape.items() if k not in ("door_wall", "sides")}), "No entrance wall is known for this outline",
             "Für diesen Umriss ist keine Eingangswand bekannt"),
            (fail([0.5, 1], [0.5, 0]), "The entrance does not lie on the apartment's outline", "Der Eingang liegt nicht auf dem Wohnungsumriss"),
            (fail([2.5, 0], [1.5, 0]), "The entrance does not lie on the entrance wall", "Der Eingang liegt nicht an der Eingangswand"),
            (fail([0.3, 0], [1.5, 0]), "The entrance does not lie on the grid", "Der Eingang liegt nicht im Raster"),
            (fail("x", [1.5, 0]), "The entrance does not lie on the grid", "Der Eingang liegt nicht im Raster"),
            (fail([0.5, 0], [3.5, 0]), "The entrance is not one straight piece of the entrance wall", "Der Eingang ist kein durchgehend gerades Stück der Eingangswand"),
            (fail([0.5, 0], [1.5, 0], rooms="ab"), "The entrance does not open into one room alone", "Der Eingang führt nicht in genau einen Raum"),
            (fail([0.5, 0], [1.5, 0], rooms="bb"), "The entrance does not open into one room alone", "Der Eingang führt nicht in genau einen Raum"),
            (["FAIL " + CK.NO_ENTRANCE_MESSAGE], "The plan has no entrance", "Der Grundriss hat keinen Eingang")]
    for lines, e, g in want:
        assert lines and {(en(x), de(x)) for x in lines} == {(e, g)}, lines


def test_a_plan_that_cannot_be_read_and_lines_no_row_reads():
    outside = [f"FAIL parse: cell ({x},11) is outside the apartment but marked 'k'" for x in range(14)]
    got = F.failure_codes(outside)
    assert len(got) == 1 and got[0][0]["code"] == "check.failure.unreadable.outline"          # the same sentence once
    assert de(outside[0]) == "Der Grundriss ist nicht lesbar, weil die Räume den Umriss nicht genau ausfüllen"
    src = (SRC / "core" / "roomcheck.py").read_text(encoding="utf-8")
    assert "is outside the apartment but marked '" in src and "is inside the apartment but marked '#'" in src and " apartment cells unassigned" in src
    from stc.floorplan import zones as Z
    zt = Z.parse("- [x] **Loggia.** A loggia.   <!-- loggia -->", "zones.md")
    kind = "FAIL parse: " + Z.split_legend({"legend": {"s": "Storage room"}}, zt)[2]["s"]
    assert kind.startswith("FAIL parse: unknown room or zone type 'Storage room' (legend 's'): "), kind
    assert en(kind) == "The plan cannot be read, because the brief does not know the room type 'Storage room'"
    assert de(kind) == "Der Grundriss ist nicht lesbar, weil die Vorgaben den Raumtyp „Abstellraum“ nicht kennen"
    assert de("FAIL parse: legend char 'x' (WC) has no cells") == "Der Grundriss ist nicht lesbar"
    # a form no row reads: the rule by its name; a line of no rule: as written, without a code
    assert (en("FAIL R12 v1 (the title): something new"), de("FAIL R12 v1 (the title): something new")) == \
        ("Entrance position and width: not met", "Lage und Breite des Eingangs: nicht erfüllt")
    assert en("FAIL R1 missing Loft") == "Rooms of the apartment type: not met"
    for x in ("FAIL XYZ something", "a line of another check"):
        assert F.failure(x) == [{"text": x.removeprefix("FAIL "), "code": None, "params": {}}]
    assert F.failure_codes(None) == [] and F.failure_codes([]) == []


def test_the_piece_names_are_uis():
    """The English names of the furniture pieces in a plain sentence are ui's (`ui/src/pieces.ts`), as the German are."""
    src = Path(__file__).resolve().parents[3] / "ui" / "src" / "pieces.ts"
    if not src.exists():
        pytest.skip(f"ui's pieces are not here ({src})")
    en_ui = {m.group(1): m.group(2) for m in re.finditer(r'^\s+(\w+): \{ en: "([^"]*)", de: "[^"]*", g: "[mfn]" \},$', src.read_text(encoding="utf-8"), re.M)}
    assert T.names("en")["piecename"] == en_ui and T.names("de")["piecename"] == T.names("de")["piece"]


def test_a_real_checks_failures_are_all_said():
    """A real check of the tools under the master files: every FAIL line becomes a sentence with a code, the stored
    lines untouched."""
    from test_text_codes import _one_room
    brief, plan = _one_room("Bedroom", 6, 4)
    chk = TL.check_plan(brief, plan, DF.load(DF.master_dir()))
    before = list(chk["failures"])
    got = F.failure_codes(chk["failures"])
    assert before and chk["failures"] == before
    assert got and all(m["code"] and T.say(m["code"], m["params"], "de") and not RAW.search(m["text"]) for ps in got for m in ps), (before, got)
