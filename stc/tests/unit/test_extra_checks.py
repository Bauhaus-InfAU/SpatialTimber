"""The checks a project can add beside the tools' own (`stc.floorplan.extra_checks`): the apartment's living area
against the line's own numbers, no room reached only through a bedroom, and bathrooms entered from the hall only. Each with facts that pass and facts that
fail, the line's state as the panel reads it, and no verdict (never a pass) when the facts lack what the check reads.

The facts are written by hand in the shape the stored facts have (`meas.m.rooms[].plan2.clear_area_m2`,
`meas.m.apartment.type`, `meas.m.apartment.plan2`: doors, openings, the room behind the entrance)."""
from __future__ import annotations

from stc.floorplan import designfiles as DF
from stc.floorplan import extra_checks as EX
from stc.floorplan import linestate as LS
from stc.floorplan import tools as T


def line(lid: str, text: str | None = None, ticked: bool = True) -> dict:
    raw = EX.file_line(lid, ticked) if text is None else f"- [x] {text} <!-- id: {lid} -->\n"
    return next(x for x in DF.parse("## Programme and sizes\n\n" + raw, "criteria") if x.get("id") == lid)


def facts(rooms: dict, typ: str, links: list, entrance: str = "h", openings: list | None = None) -> dict:
    """`rooms`: {letter: (type, area)}; `links`: pairs of letters joined by a door."""
    return {"meas": {"m": {
        "rooms": [{"char": c, "type": t, "plan2": {"clear_area_m2": a}} for c, (t, a) in rooms.items()],
        "apartment": {"type": typ, "plan2": {"entrance_room": entrance, "doors": [{"rooms": list(p), "joins": True} for p in links],
                                             "openings": [{"rooms": list(p)} for p in openings or []]}}}}}


THREE = {"h": ("Corridor", 6.0), "l": ("Living room", 24.0), "b": ("Bedroom", 14.0), "c": ("Children", 10.0), "t": ("Bathroom", 5.0)}
HALL = [("h", "l"), ("h", "b"), ("h", "c"), ("h", "t")]


def test_the_lines_are_known_and_stand_outside_the_stamped_files():
    assert EX.ids() == (EX.AREA, EX.WALK, EX.SANI, EX.LOGGIA, EX.LOGGIA_MAX) and EX.known(EX.AREA) and not EX.known("min-room-area") and not EX.known(None)
    for lid in EX.ids():
        x = line(lid)
        assert x["ticked"] and x["text"] == EX.text_of(lid) and EX.title_of(lid) in x["text"]
        assert lid not in T.CRITERIA_RULES            # the tools' own table is not touched: the stamp does not move
        assert LS.standard_state(x)["state"] == "standard"
    assert line(EX.AREA)["bold"] == ["35 m²", "40 m²", "55 m²", "75 m²", "90 m²", "105 m²"]
    assert not line(EX.WALK, ticked=False)["ticked"]
    assert line(EX.SANI)["bold"] == ["2"] and EX.CHECKS[EX.SANI]["section"] == "Access and doors"


def test_living_area_within_the_band_of_the_apartments_size():
    x = line(EX.AREA)
    f = facts(THREE, "3r", HALL)
    assert EX.living_area(f) == (59.0, None) and EX.rooms_of(f) == 3
    v = EX.judge(x, f)
    assert v["met"] is True and "59 m² within 35 to 75 m²" in v["why"]
    # too large for its size, too small for any
    big = facts({**THREE, "l": ("Living room", 45.0)}, "3r", HALL)
    v = EX.judge(x, big)
    assert v["met"] is False and v["why"] == "living area 80 m² is above 75 m² for 3 rooms" and v["limit"] == 75
    small = facts({"h": ("Studio", 28.0), "t": ("Bathroom", 4.5)}, "1r", [("h", "t")])
    v = EX.judge(x, small)
    assert v["met"] is False and v["why"] == "living area 32.5 m² is below 35 m²"
    assert EX.judge(x, facts({"h": ("Studio", 33.0), "t": ("Bathroom", 4.5)}, "1r", [("h", "t")]))["met"] is True
    # the same apartment under the same line with another number: the line's own numbers are read
    other = line(EX.AREA, EX.text_of(EX.AREA).replace("**75 m²**", "**58,5 m²**"))
    assert LS.standard_state(other)["state"] == "standard"
    assert EX.judge(other, f) == {"met": False, "why": "living area 59 m² is above 58.5 m² for 3 rooms", "measured": 59.0, "limit": 58.5}
    # a zone that counts toward the living area is added in full; an indoor zone that does not count is not added
    z = dict(f, zones={"list": {"types": [{"name": "Storage room", "counts": True, "outdoor": False},
                                          {"name": "Winter garden", "counts": False, "outdoor": False}]},
                       "judged": [{"type": "Storage room", "area_m2": 2.0}, {"type": "Winter garden", "area_m2": 6.0}]})
    assert EX.living_area(z) == (61.0, None) and EX.outdoor_area(z) == 0


def test_a_loggia_counts_with_half_its_area():
    """The project lead's decision of 2026-12-18: half of a loggia's area counts toward the living area."""
    x = line(EX.AREA)
    f = facts(THREE, "3r", HALL)
    zl = {"types": [{"name": "Storage room", "counts": True, "outdoor": False}, {"name": "Loggia", "counts": False, "outdoor": True}]}
    z = dict(f, zones={"list": zl, "judged": [{"type": "Storage room", "area_m2": 2.0}, {"type": "Loggia", "area_m2": 6.0}]})
    assert EX.OUTDOOR_SHARE == 0.5 and EX.outdoor_area(z) == 6.0
    assert EX.living_area(z) == (64.0, None)            # 59 of the rooms, 2 of the storage room, 3 of the loggia's 6
    v = EX.judge(x, z)
    assert v["met"] is True and v["why"] == ("living area 64 m² (the loggia's 6 m² counted with half) within 35 to 78 m² "
                                             "(75 m² and the loggia's counted 3 m²)")
    # the loggia's counted half comes on top of the maximum (rule 12.6 sentence 2): 73 m² of rooms pass with a loggia
    big = facts({**THREE, "l": ("Living room", 38.0)}, "3r", HALL)
    assert EX.judge(x, big)["met"] is True
    assert EX.judge(x, dict(big, zones={"list": zl, "judged": [{"type": "Loggia", "area_m2": 6.0}]}))["met"] is True
    # the rooms alone above the maximum fail, with or without a loggia
    over = facts({**THREE, "l": ("Living room", 41.0)}, "3r", HALL)
    v = EX.judge(x, dict(over, zones={"list": zl, "judged": [{"type": "Loggia", "area_m2": 6.0}]}))
    assert v["met"] is False and v["limit"] == 78 and v["why"] == (
        "living area 79 m² (the loggia's 6 m² counted with half) is above 78 m² for 3 rooms (75 m² and the loggia's counted 3 m²)")
    # at most 6 m² come on top: of a loggia of 20 m², 10 count and 6 lift the maximum
    huge = dict(facts({**THREE, "l": ("Living room", 36.0)}, "3r", HALL), zones={"list": zl, "judged": [{"type": "Loggia", "area_m2": 20.0}]})
    v = EX.judge(x, huge)
    assert EX.OUTDOOR_CEILING_CAP == 6.0 and EX.living_area(huge) == (81.0, None) and v["met"] is True
    assert EX.judge(x, huge)["why"].endswith("within 35 to 81 m² (75 m² and the loggia's counted 6 m²)")
    worse = dict(facts({**THREE, "l": ("Living room", 37.0)}, "3r", HALL), zones={"list": zl, "judged": [{"type": "Loggia", "area_m2": 20.0}]})
    assert EX.judge(x, worse)["met"] is False and EX.judge(x, worse)["limit"] == 81
    # and lift a small apartment over the minimum
    small = facts({"h": ("Studio", 28.0), "t": ("Bathroom", 4.5)}, "1r", [("h", "t")])
    assert EX.judge(x, dict(small, zones={"list": zl, "judged": [{"type": "Loggia", "area_m2": 6.0}]}))["met"] is True
    # the zone's own record says it where the list does not (facts of a zone list without the two fields)
    own = dict(f, zones={"list": {"types": []}, "judged": [{"type": "Loggia", "area_m2": 6.0, "outdoor": True, "counts_toward_living_area": False}]})
    assert EX.living_area(own) == (62.0, None)


def test_living_area_gives_no_verdict_rather_than_a_pass():
    x = line(EX.AREA)
    assert EX.judge(x, {})["met"] is None and EX.judge(x, facts(THREE, "loft", HALL))["met"] is None
    unmeasured = facts(THREE, "3r", HALL)
    unmeasured["meas"]["m"]["rooms"][0]["plan2"] = {}
    assert EX.judge(x, unmeasured)["met"] is None
    assert EX.judge(x, facts({**THREE, "l": ("Living room", 200.0)}, "6r", HALL))["met"] is None
    # a line the check cannot read is not checked at the old number
    for text in (EX.text_of(EX.AREA).replace("**75 m²**", "**many**"), EX.text_of(EX.AREA).replace("**75 m²**", "**20 m²**"),
                 EX.text_of(EX.AREA).replace(" and **105 m²** with 5 rooms", "")):
        bad = line(EX.AREA, text)
        assert LS.standard_state(bad)["state"] == "none", text
        assert EX.judge(bad, facts(THREE, "3r", HALL))["met"] is None
    reworded = line(EX.AREA, "**Apartment living area.** Apartments are neither too small nor too large.")
    assert LS.standard_state(reworded)["kind"] == "reworded"


def test_no_room_is_reached_only_through_a_bedroom():
    x = line(EX.WALK)
    assert EX.judge(x, facts(THREE, "3r", HALL)) == {"met": True, "why": "no room is reached only through a bedroom or children's room"}
    # the bathroom behind the bedroom (an en-suite as the only bath), the children's room behind the bedroom
    ensuite = facts(THREE, "3r", [("h", "l"), ("h", "b"), ("h", "c"), ("b", "t")])
    assert EX.through(ensuite) == ([{"room": "b", "type": "Bedroom", "cuts": ["t"]}], None)
    v = EX.judge(x, ensuite)
    assert v["met"] is False and v["why"] == "Bathroom 't' reached only through Bedroom 'b'"
    chain = facts(THREE, "3r", [("h", "l"), ("h", "b"), ("b", "c"), ("c", "t")])
    assert [h["room"] for h in EX.through(chain)[0]] == ["b", "c"]
    assert "Children's room 'c', Bathroom 't' reached only through Bedroom 'b'" in EX.judge(x, chain)["why"]
    # a second way round the bedroom: not a way through; an opening counts as a way, a door that joins nothing does not
    assert EX.judge(x, facts(THREE, "3r", [("h", "l"), ("h", "b"), ("b", "t"), ("h", "t"), ("h", "c")]))["met"] is True
    assert EX.judge(x, facts(THREE, "3r", [("h", "l"), ("h", "b"), ("h", "c"), ("b", "t")], openings=[("l", "t")]))["met"] is True
    dead = facts(THREE, "3r", HALL + [("b", "t")])
    dead["meas"]["m"]["apartment"]["plan2"]["doors"][3]["joins"] = False
    assert EX.judge(x, dead)["met"] is False
    # a room through the living room is another line's matter (Bedrooms off the hall), not this one's
    assert EX.judge(x, facts(THREE, "3r", [("h", "l"), ("l", "b"), ("h", "c"), ("h", "t")]))["met"] is True
    # the plan's letters as the architect sees them, when the facts carry them
    lettered = dict(ensuite, letters={"b": "B", "t": "T"})
    assert EX.judge(x, lettered)["why"] == "Bathroom 'T' reached only through Bedroom 'B'"


def test_walk_through_gives_no_verdict_without_the_access_graph():
    x = line(EX.WALK)
    assert EX.judge(x, {})["met"] is None
    assert EX.judge(x, facts(THREE, "3r", HALL, entrance="z"))["met"] is None
    assert EX.judge({"id": EX.WALK}, {"meas": {"m": {"rooms": "x"}}})["met"] is None


def test_bathrooms_and_wcs_are_entered_from_the_hall_only():
    x = line(EX.SANI)
    assert EX.judge(x, facts(THREE, "3r", HALL)) == {"met": True, "why": "every bathroom and WC is entered from the hall only"}
    # the only bathroom off the living room, which the standard line on bedrooms lets pass
    off = facts(THREE, "3r", [("h", "l"), ("h", "b"), ("h", "c"), ("l", "t")])
    assert EX.judge(x, off) == {"met": False, "why": "Bathroom 't' is entered from Living room 'l'"}
    # a second door from a bedroom beside the one from the hall, an opening counts as a way in, a WC is held to the same
    assert EX.judge(x, facts(THREE, "3r", HALL + [("b", "t")]))["why"] == "Bathroom 't' is entered from Bedroom 'b'"
    assert EX.judge(x, facts(THREE, "3r", HALL, openings=[("l", "t")]))["met"] is False
    four = {**THREE, "w": ("WC", 2.0), "d": ("Children", 10.0)}
    v = EX.judge(x, facts(four, "4r", HALL + [("h", "d"), ("t", "w")]))
    assert v["met"] is False and v["why"] == "Bathroom 't' is entered from WC 'w'; WC 'w' is entered from Bathroom 't'"
    assert EX.judge(x, facts(four, "4r", HALL + [("h", "d"), ("h", "w")]))["met"] is True
    # a door that joins nothing is no way in: the bathroom then has no door at all
    dead = facts(THREE, "3r", HALL)
    dead["meas"]["m"]["apartment"]["plan2"]["doors"][3]["joins"] = False
    assert EX.judge(x, dead) == {"met": False, "why": "Bathroom 't' has no door"}
    # the plan's letters as the architect sees them, the shown names of the room types
    assert EX.judge(x, dict(facts(THREE, "3r", [("h", "l"), ("h", "b"), ("h", "c"), ("c", "t")]), letters={"c": "K", "t": "T"}))["why"] == (
        "Bathroom 'T' is entered from Children's room 'K'")


def test_bathrooms_off_the_hall_holds_from_the_lines_number_of_rooms():
    x = line(EX.SANI)
    one = facts({"s": ("Studio", 30.0), "t": ("Bathroom", 5.0)}, "1r", [("s", "t")], entrance="s")
    assert EX.judge(x, one) == {"met": True, "why": "an apartment of 1 room: the line holds from 2 rooms on"}
    # the same plan under a line that holds from one room on, and the three-room plan under one that holds from four
    assert EX.judge(line(EX.SANI, EX.text_of(EX.SANI).replace("**2**", "**1**")), one)["why"] == "Bathroom 't' is entered from Studio 's'"
    off = facts(THREE, "3r", [("h", "l"), ("h", "b"), ("h", "c"), ("l", "t")])
    assert EX.judge(line(EX.SANI, EX.text_of(EX.SANI).replace("**2**", "**4**")), off)["met"] is True
    # a number the check cannot read: no verdict, and the panel says the line is not checked
    for bad in ("**two**", "**0**", "**2.5**", "**12**"):
        y = line(EX.SANI, EX.text_of(EX.SANI).replace("**2**", bad))
        assert EX.judge(y, off)["met"] is None and LS.standard_state(y)["state"] == "none", bad
    # no verdict without the number of rooms or the access graph, never a pass
    assert EX.judge(x, {})["met"] is None and EX.judge(x, facts(THREE, "loft", HALL))["met"] is None
    assert EX.judge(x, facts(THREE, "3r", HALL, entrance="z"))["met"] is None


def test_a_loggia_is_entered_from_the_living_room_or_the_studio():
    """The line of the full regulation set: a one-room apartment has a studio and no living room, so the standard's
    line (the living room alone) cannot be met there. The sentence is one the zone list reads."""
    from stc.floorplan import zones as Z
    x = line(EX.LOGGIA)
    assert LS.standard_state(x)["state"] == "standard"
    assert Z.requirement(EX.text_of(EX.LOGGIA), "entry") == (["Living room", "Studio"], None)
    f = facts(THREE, "3r", HALL)
    assert EX.judge(x, f)["met"] is None                                # zones not measured: no verdict, never a pass
    z = lambda doors: dict(f, zones={"judged": [{"char": "g", "type": "Loggia", "area_m2": 4.7, "doors": doors}]})   # noqa: E731
    assert EX.judge(x, dict(f, zones={"judged": []})) == {"met": True, "why": "the plan has no loggia"}
    assert EX.judge(x, z([{"from": "l", "from_type": "Living room"}]))["met"] is True
    assert EX.judge(x, z([{"from": "s", "from_type": "Studio"}]))["met"] is True
    assert EX.judge(x, z([{"from": "b", "from_type": "Bedroom"}])) == {"met": False, "why": "Loggia 'g' is entered from Bedroom"}
    assert EX.judge(x, z([{"from": "l", "from_type": "Living room"}, {"from": "h", "from_type": "Corridor"}]))["why"] == "Loggia 'g' is entered from Hall"
    assert EX.judge(x, z([])) == {"met": False, "why": "Loggia 'g' has no door"}


def test_a_loggia_has_a_largest_size_by_the_number_of_rooms():
    """The project lead on a four-room plan with a loggia of 9.4 m² (2026-12-18): "way too big". The line's own two
    numbers: at most 5 m² with 1 or 2 rooms, 6.25 m² with 3 or more; sizes come in steps of the 0.625 m grid."""
    x = line(EX.LOGGIA_MAX)
    assert x["bold"] == ["5 m²", "6.25 m²"] and LS.standard_state(x)["state"] == "standard"
    assert EX.CHECKS[EX.LOGGIA_MAX]["section"] == "Programme and sizes" and EX.title_of(EX.LOGGIA_MAX) == "Largest loggia"
    f = facts(THREE, "3r", HALL)
    z = lambda typ, *areas: dict(facts(THREE, typ, HALL), zones={"judged": [{"char": "g", "type": "Loggia", "area_m2": a} for a in areas]})   # noqa: E731
    assert EX.judge(x, f)["met"] is None                                # zones not measured: no verdict, never a pass
    assert EX.judge(x, dict(f, zones={"judged": [{"type": "Storage room", "area_m2": 9.0}]})) == {"met": True, "why": "the plan has no loggia"}
    # two rooms: 4.6875 passes, the next grid sizes do not
    assert EX.judge(x, z("2r", 4.6875)) == {"met": True, "why": "loggia of 4.69 m², at most 5 m² for 2 rooms", "measured": 4.69}
    assert EX.judge(x, z("1r", 4.6875))["why"] == "loggia of 4.69 m², at most 5 m² for 1 room"
    assert EX.judge(x, z("2r", 5.8594)) == {"met": False, "why": "Loggia 'g' has 5.86 m², above 5 m² for 2 rooms", "measured": 5.86, "limit": 5.0}
    assert EX.judge(x, z("2r", 6.25))["met"] is False and EX.judge(x, z("1r", 5.0))["met"] is True and EX.judge(x, z("1r", 5.02))["met"] is False
    # three rooms and more: up to 6.25, the project lead's 9.4 m² fails
    assert EX.judge(x, z("3r", 5.8594))["met"] is True and EX.judge(x, z("4r", 6.25))["why"] == "loggia of 6.25 m², at most 6.25 m² for 4 rooms"
    assert EX.judge(x, z("5r", 6.2500001))["met"] is True and EX.judge(x, z("3r", 7.0312))["met"] is False
    assert EX.judge(x, z("4r", 9.375)) == {"met": False, "why": "Loggia 'g' has 9.38 m², above 6.25 m² for 4 rooms", "measured": 9.38, "limit": 6.25}
    # each loggia alone is held to the size
    assert EX.judge(x, z("4r", 4.6875, 7.0312))["why"] == "Loggia 'g' has 7.03 m², above 6.25 m² for 4 rooms"
    # the line's own numbers are read
    wide = line(EX.LOGGIA_MAX, EX.text_of(EX.LOGGIA_MAX).replace("**5 m²**", "**6,25 m²**").replace("**6.25 m²**", "**10 m²**"))
    assert LS.standard_state(wide)["state"] == "standard"
    assert EX.judge(wide, z("2r", 6.25))["met"] is True and EX.judge(wide, z("4r", 9.375))["met"] is True and EX.judge(wide, z("4r", 10.2))["met"] is False
    # no verdict rather than a pass: the number of rooms, an area that was not measured, a number the check cannot read
    assert EX.judge(x, z("loft", 4.6875))["met"] is None
    assert EX.judge(x, dict(f, zones={"judged": [{"char": "g", "type": "Loggia"}]}))["met"] is None
    for bad in (EX.text_of(EX.LOGGIA_MAX).replace("**5 m²**", "**small**"), EX.text_of(EX.LOGGIA_MAX).replace(" and at most **6.25 m²** in a larger one", "")):
        y = line(EX.LOGGIA_MAX, bad)
        assert LS.standard_state(y)["state"] == "none" and EX.judge(y, z("2r", 4.6875))["met"] is None, bad
