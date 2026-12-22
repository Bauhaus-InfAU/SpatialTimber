"""The words of a plan's measures on the job sheet (`stc.floorplan.drawing.measure_rows`) with their codes (the German
leftovers, sixth round): every value and every detail line of every measure in both languages, the lines that were shown
by their field names until then in plain words, and the reasons why a line has no value. The English of the other lines
is what it was."""
import json

import pytest

from stc import text as TX
from stc.floorplan import designfiles as DF
from stc.floorplan import drawing as SD

NAMES = {"a": "Open kitchen", "b": "Bedroom 1", "c": "Living room", "d": "Bedroom 2", "e": "Corridor", "f": "WC"}
W = lambda r, w: {"rectangle_m": r, "clear_width_m": w}   # noqa: E731
G = lambda n, a, s: {"n_rooms": n, "area_m2": a, "share": s}   # noqa: E731
# (the line, its value as `tools.measure_values` gives it, the English value and detail, the German value and detail)
CASES = [
    ("apartment-type-drawn", {"rooms": 3, "type": "3r", "same_as_briefed": True}, "3 rooms (3r)", None, "3 Zimmer (3 Zi.)", None),
    ("apartment-type-drawn", {"rooms": 3, "type": "3r", "same_as_briefed": False, "briefed_type": "2r"}, "3 rooms (3r), briefed 2r", None,
     "3 Zimmer (3 Zi.), vorgegeben 2 Zi.", None),
    ("net-floor-area", {"area_m2": 78.01}, "78.01 m²", None, "78,01 m²", None),
    ("room-area", {"apartment_m2": 30.5, "rooms": {"b": 12.5, "c": 18.0625}}, "30.50 m² in 2 rooms", "Bedroom 1 12.50 m², Living room 18.062 m²",
     "30,50 m² in 2 Räumen", "Schlafzimmer 1: 12,50 m²; Wohnzimmer: 18,062 m²"),
    ("room-width", {"b": W([4.85, 3.6], 3.6), "e": W([4.85, 1.1], 1.1)}, "narrowest clear width 1.10 m",
     "Bedroom 1 4.85 × 3.60 m, clear 3.60 m, Corridor 4.85 × 1.10 m, clear 1.10 m", "kleinste lichte Breite 1,10 m",
     "Schlafzimmer 1: 4,85 × 3,60 m, lichte Breite 3,60 m; Flur: 4,85 × 1,10 m, lichte Breite 1,10 m"),
    ("room-roles", {"groups": {"day": G(2, 22.043, 0.256), "sleeping": G(1, 14.4, 0.17), "wet": G(0, 0.0, 0.0), "circulation": G(1, 10.32, 0.12)}},
     "day 2 · sleeping 1 · wet 0 · circulation 1",
     "day: 2 rooms, 22.043 m² (26 %), sleeping: 1 rooms, 14.40 m² (17 %), wet: 0 rooms, 0.00 m² (0 %), circulation: 1 rooms, 10.32 m² (12 %)",
     "Tagbereich: 2 · Schlafräume: 1 · Nassräume: 0 · Erschließung: 1",
     "Tagbereich: 2 Räume, 22,043 m² (26 %); Schlafräume: 1 Raum, 14,40 m² (17 %); Nassräume: 0 Räume, 0,00 m² (0 %); Erschließung: 1 Raum, 10,32 m² (12 %)"),
    ("room-count", {"total": 4, "by_type": {"Living room": 1, "Bedroom": 2, "Kitchen": 0, "WC": 1}}, "4 rooms", "Living room 1, Bedroom 2, WC 1",
     "4 Räume", "Wohnzimmer: 1; Schlafzimmer: 2; WC: 1"),
    ("wet-room-count", {"bathrooms": 2, "wcs": 1}, "2 bathrooms, 1 WC", None, "2 Bäder, 1 WC", None),
    ("kitchen-kind", {"kitchens": [{"kind": "open kitchen zone", "area_m2": 6.48, "opens_onto": "c"}, {"kind": "separate kitchen", "area_m2": 9.9}]},
     "open kitchen zone, 6.48 m², opens onto Living room; separate kitchen, 9.90 m²", None,
     "offene Küche, 6,48 m², offen zu: Wohnzimmer; separate Küche, 9,90 m²", None),
    ("kitchen-kind", {"kitchens": []}, "no kitchen", None, "keine Küche", None),
    ("sleeping-places", {"places": 3, "bedrooms": 1, "childrens_rooms": 1}, "3 places", "1 bedrooms, 1 children's rooms", "3 Schlafplätze", "1 Schlafzimmer, 1 Kinderzimmer"),
    ("room-outside-wall", {"apartment": {"total_m": 13.125, "by_direction_m": {"N": 8.125, "E": 5.0, "S": 0}}, "rooms": {"b": {"total_m": 5.0}, "e": {"total_m": 0.0}}},
     "13.125 m", "N 8.125 m, E 5.00 m · Bedroom 1 5.00 m, Corridor 0.00 m", "13,125 m", "N 8,125 m, O 5,00 m · Schlafzimmer 1: 5,00 m; Flur: 0,00 m"),
    ("door-tree", {"entrance_room": "e", "entered_from": {"e": "entrance", "b": "e", "f": None}}, "entrance into Corridor",
     "Corridor from the entrance, Bedroom 1 from Corridor, WC from nowhere (no door)", "Raum am Wohnungseingang: Flur",
     "Flur: am Wohnungseingang; Schlafzimmer 1: über Flur; WC: kein Zugang (keine Tür)"),
    ("apartment-furniture-score", {"score": 83.82, "n_rooms_where_a_piece_fits_nowhere": 1, "rooms": {"b": 100, "c": 95.5}},
     "83.8 of 100, 1 rooms where a piece fits nowhere", "Bedroom 1 100, Living room 95.5",
     "83,8 von 100, in 1 Raum findet ein Möbelstück keinen Platz", "Schlafzimmer 1: 100; Wohnzimmer: 95,5"),
    ("daylight-depth", {"dark_area_m2": 3.449, "dark_share": 0.05, "depth_m": 3.75, "rooms_with_dark_area": 2, "also_at": {"4.375": {"dark_area_m2": 1.29}, "6.25": {"dark_area_m2": 0.0}}},
     "3.449 m² (5 %) beyond 3.75 m, 2 rooms", "beyond 4.375 m: 1.29 m², beyond 6.25 m: 0.00 m²",
     "3,449 m² (5 %) weiter als 3,75 m vom Fenster, in 2 Räumen", "weiter als 4,375 m: 1,29 m²; weiter als 6,25 m: 0,00 m²"),
    ("hall-share", {"share": 0.1197, "hall_area_m2": 10.324}, "0.120 (10.324 m² of hall)", None, "0,120 (10,324 m² Flur)", None),
    ("zoning-paths", {"count": 2, "rooms": ["b", "d"]}, "2 sleeping rooms reached through the day zone", "Bedroom 1, Bedroom 2",
     "2 Schlafräume mit Zugang durch den Tagbereich", "Schlafzimmer 1, Schlafzimmer 2"),
    ("walk-through-rooms", {"count": 0, "rooms": []}, "0 rooms", None, "0 Räume", None),
    ("door-depth", {"shallowest_sleeping_room": 2, "every_sleeping_room_deeper_than_living": True, "depth": {"c": 1, "f": None}},
     "shallowest sleeping room 2 doors deep, every sleeping room deeper than the living room", "Living room 1, WC not reached",
     "vorderster Schlafraum 2 Türen hinter dem Wohnungseingang; jeder Schlafraum liegt tiefer als das Wohnzimmer", "Wohnzimmer: 1; WC: nicht erreichbar"),
    ("window-directions", {"kind": "corner", "directions": ["S", "E"]}, "corner (S, E)", None, "über Eck (S, O)", None),
    ("window-directions", {"kind": "none", "directions": []}, "none (none)", None, "kein Fenster", None),
    ("wet-rooms-outside-wall", {"with_outside_wall": 0, "n_wet_rooms": 2}, "0 of 2 with outside wall", None, "0 von 2 mit Außenwand", None),
    ("hall-daylight", {"hall_area_beyond_m2": 9.589, "depth_m": 3.75, "status": "not every hall owns outside wall"},
     "9.589 m² beyond 3.75 m; not every hall owns outside wall", None, "9,589 m² weiter als 3,75 m von der Außenwand; nicht jeder Flur hat eine Außenwand", None),
    ("room-elongation", {"largest": 1.752, "rooms": {"c": 1.752}}, "largest 1.752", "Living room 1.752", "größter Wert 1,752", "Wohnzimmer: 1,752"),
    ("room-corners", {"rooms_over_4_corners": 1, "largest": 6, "rooms": {"c": 6, "b": 4}}, "1 rooms with more than 4 corners, largest 6", "Living room 6, Bedroom 1 4",
     "1 Raum mit mehr als 4 Ecken, größte Eckenzahl 6", "Wohnzimmer: 6; Schlafzimmer 1: 4"),
    ("sleeping-beside-day-zone", {"count": 1, "rooms": {"b": ["c"]}}, "1 sleeping rooms", "Bedroom 1", "1 Schlafraum", "Schlafzimmer 1"),
    ("interior-wall-length", {"m_per_m2": 0.3696, "interior_wall_m": 31.875}, "0.370 m per m² (31.875 m of interior wall)", None, "0,370 m je m² (31,875 m Innenwand)", None),
    # the lines shown by their field names until then
    ("north-only-rooms", {"count": 1, "rooms": ["c"], "living_room_among_them": True}, "1 room facing only north, the living room among them", "Living room",
     "1 Raum nur nach Norden orientiert, darunter das Wohnzimmer", "Wohnzimmer"),
    ("open-hall", {"halls": {"e": {"open_to": {"c": 2.5}, "open_m": 2.5}}, "count": 1, "open_m": 2.5}, "1 of 1 hall open to the day zone, openings of 2.50 m in total",
     "Corridor to Living room: 2.50 m", "1 von 1 Flur zum Tagbereich offen, Öffnungen von insgesamt 2,50 m", "Flur zu Wohnzimmer: 2,50 m"),
    ("open-hall", {"halls": {}, "count": 0, "open_m": 0}, "no hall", None, "kein Flur", None),
    ("day-space-shape", {"rooms": ["a", "c"], "corners": 6, "short_steps": 1, "shortest_edge_m": 0.625}, "6 corners, 1 step of at most 0.625 m, shortest edge 0.625 m",
     "Open kitchen, Living room", "6 Ecken, 1 Versprung von höchstens 0,625 m, kürzeste Seite 0,625 m", "Offene Küche, Wohnzimmer"),
    ("wall-jogs", {"count": 1, "by_offset_m": {"0.625": 1, "1.25": 0, "1.875": 2}}, "1 wall jog of 0.625 m", "0 of 1.25 m, 2 of 1.875 m",
     "1 Wandversprung von 0,625 m", "0 von 1,25 m, 2 von 1,875 m"),
    ("hall-area-per-door", {"halls": {"e": {"area_m2": 10.324, "doors_and_openings": 8, "m2_per_door": 1.29}}, "largest": 1.29}, "largest 1.29 m² per door",
     "Corridor: 10.324 m², 8 doors and openings, 1.29 m² each", "größter Wert 1,29 m² je Tür", "Flur: 10,324 m², 8 Türen und Öffnungen, 1,29 m² je Tür"),
    ("hall-area-per-door", {"halls": {}, "largest": None}, "no hall", None, "kein Flur", None),
    ("size-relations", {"largest_sleeping_room_to_living": 0.927, "kitchen_to_living": 0.416, "living_share": 0.18, "kitchen_share": 0.075, "wet_share": 0.077},
     "largest sleeping room 93 % of the area of the living room, kitchen 42 %", "of the net floor area: living room 18 %, kitchen 8 %, bathrooms and WCs 8 %",
     "größter Schlafraum 93 % der Fläche des Wohnzimmers, Küche 42 %", "Anteile an der Nettoraumfläche: Wohnzimmer 18 %, Küche 8 %, Bäder und WCs 8 %"),
    ("size-relations", {"largest_sleeping_room_to_living": None, "kitchen_to_living": 0.23, "living_share": 0.6, "kitchen_share": 0.14, "wet_share": 0.1},
     "kitchen 23 % of the area of the living room", "of the net floor area: living room 60 %, kitchen 14 %, bathrooms and WCs 10 %",
     "Küche 23 % der Fläche des Wohnzimmers", "Anteile an der Nettoraumfläche: Wohnzimmer 60 %, Küche 14 %, Bäder und WCs 10 %"),
]


def _row(lid, m, names=NAMES):
    files = {"measures": [{"id": lid, "ticked": True, "text": f"**{lid}.** x", "section": None}]}
    return SD.measure_rows(files, m, names)[0]


def _de(code):
    return None if code is None else TX.say(code["code"], code["params"], "de")


@pytest.mark.parametrize("case", CASES, ids=lambda c: c[0])
def test_every_measures_words_in_both_languages(case, monkeypatch):
    monkeypatch.setenv("STC_TEXT_STRICT", "1")
    lid, v, en, en_detail, de, de_detail = case
    r = _row(lid, {"measures": {lid: v}})
    assert (r["state"], r["value"], r["detail"] or None) == ("computed", en, en_detail)
    assert r["value_code"]["text"] == en and TX.say(r["value_code"]["code"], r["value_code"]["params"], "en") == en
    assert _de(r["value_code"]) == de
    assert (_de(r["detail_code"]) if en_detail else None) == de_detail
    json.dumps(r)      # it goes to the page as it is


def test_the_cases_name_every_line_of_the_standards_measures_file():
    lines = {x["id"] for x in DF.load(DF.master_dir())["measures"]}
    assert {c[0] for c in CASES} == lines, "a line of the measures file without its words here"


def test_a_room_the_measures_key_alone_tells_apart_and_a_studio():
    m = {"measures": {"zoning-paths": {"count": 2, "rooms": ["b", "i"]}}}
    r = _row("zoning-paths", m, {"b": "Children (b)", "i": "Children (i)"})
    assert r["detail"] == "Children (b), Children (i)" and _de(r["detail_code"]) == "Kinderzimmer (b), Kinderzimmer (i)"
    s = {"largest_sleeping_room_to_living": None, "kitchen_to_living": 0.23, "living_share": 0.6, "kitchen_share": 0.14, "wet_share": 0.1}
    r = _row("size-relations", {"measures": {"size-relations": s}}, {"a": "Studio", "b": "Open kitchen"})
    assert r["value"] == "kitchen 23 % of the area of the studio" and _de(r["value_code"]) == "Küche 23 % der Fläche des Wohn- und Schlafraums"
    assert _de(r["detail_code"]) == "Anteile an der Nettoraumfläche: Wohn- und Schlafraum 60 %, Küche 14 %, Bäder und WCs 10 %"


def test_why_a_line_has_no_value():
    lid = "north-only-rooms"
    r = _row(lid, {"not_applicable": {lid: "the brief lacks orientation"}})
    assert (r["state"], r["value"]) == ("not applicable", "the brief lacks orientation") and _de(r["value_code"]) == "in den Vorgaben fehlt: Ausrichtung"
    r = _row(lid, {"not_computed": {lid: "the furniture program did not run"}})
    assert r["state"] == "not computed" and _de(r["value_code"]) == "das Möblierungsprogramm ist nicht gelaufen"
    r = _row(lid, {"judge_yourself": {lid: {"why": "no tool knows this line (a line the project added or reworded under a new id); judge it yourself"}}})
    assert r["state"] == "judge yourself" and r["value"].endswith("; the design agent judges it") and "Entwurfsagent" in _de(r["value_code"])
    r = _row(lid, {})
    assert (r["state"], r["value"]) == ("not computed", "no value in the measures") and _de(r["value_code"]) == "kein Wert in den Kennwerten"


def test_an_unknown_structure_is_shown_as_it_is_without_a_code():
    r = _row("net-floor-area", {"measures": {"net-floor-area": {"m2": 7}}})
    assert r["value"] == "m2 7" and r["value_code"]["code"] is None and r["detail_code"] is None


def test_a_plan_with_a_loggia_names_its_rooms_by_the_recorded_letters():
    """The measures leave a loggia out, so their letters are not the plan's reading order: the letters recorded with the
    values name the rooms; without them, or where a type does not hold, the keys stand by type."""
    plan = {"grid": ["LLbb", "aacc"], "legend": {"L": "Loggia", "b": "Children", "a": "Children", "c": "Corridor"}}
    m = {"measures": {"room-area": {"types": {"a": "Children", "b": "Children", "c": "Corridor"}}}}
    rooms = [{"key": "a", "name": "Children 2"}, {"key": "b", "name": "Children 1"}, {"key": "c", "name": "Corridor"}, {"key": "L", "name": "Loggia"}]
    by_type = {"a": "Children (a)", "b": "Children (b)", "c": "Corridor (c)"}
    assert SD.measure_room_names(plan, m, rooms, {"a": "b", "b": "a", "c": "c"}) == {"a": "Children 1", "b": "Children 2", "c": "Corridor"}
    assert SD.measure_room_names(plan, m, rooms) == by_type
    assert SD.measure_room_names(plan, m, rooms, {"a": "b", "b": "c", "c": "a"}) == by_type
    assert SD.measure_room_names(plan, m, rooms, {"a": "b"}) == by_type
