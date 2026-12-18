"""The picture of a plan names and draws its zones (a loggia, a storage room) instead of leaving them blank."""
from stc.floorplan import zone_picture as ZP

PLAN = {"grid": ["llgg", "llgg", "lls#"]}
JUDGED = [{"char": "g", "type": "Loggia", "area_m2": 6.3}, {"char": "s", "type": "Storage room", "area_m2": 1.5625},
          {"char": "x", "type": "Not drawn", "area_m2": 1.0}]


def test_every_zone_of_the_plan_is_drawn_and_named():
    marks = ZP.zone_marks(PLAN, JUDGED, 3)
    text = "\n".join(marks)
    assert text.count("<rect ") == 5                      # four cells of the loggia, one of the storage room
    assert ">Loggia</text>" in text and ">6.3 m²</text>" in text
    assert ">Storage room</text>" in text and ">1.6 m²</text>" in text
    assert "Not drawn" not in text                        # a zone without cells in the grid is left out
    assert text.count("<line ") == 8 + 4                  # the outline: eight sides of the 2 x 2 field, four of the single cell


def test_a_plan_without_zones_gets_no_marks():
    assert ZP.zone_marks(PLAN, [], 3) == []
    assert ZP.zone_marks({"grid": ["ll", "ll"]}, JUDGED[:1], 2) == []


def test_the_cells_are_counted_from_the_bottom():
    assert ZP._zone_cells(PLAN, 3)["s"] == [[2, 0]]
    assert sorted(ZP._zone_cells(PLAN, 3)["g"]) == [[2, 1], [2, 2], [3, 1], [3, 2]]
