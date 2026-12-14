"""The target of a Design performance row (H093): read from the measures line itself as the Design Knowledge has it now
(`designfiles.target_of`: the word "target", then at most / at least a bold number, a bold number alone with the line's
own "Lower is better" or "Higher is better", or a range between two bold numbers), its bold parts left out of the
numbers compared with the tools' (so a target keeps the line the tools'), and `perf.row_target` on every row with the
factor to the row's units. The marks themselves are the page's (`apps/studio/web/src/studio/perfMark.ts`)."""
from __future__ import annotations

from pathlib import Path

from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL
from stc_studio import perf as PF

DESIGN = Path(__file__).resolve().parents[1] / "integration" / "floorplan_fakes" / "design"
LINES = {x["id"]: x for x in DF.load(DESIGN)["measures"]}


def line(text: str, id_: str = "x") -> dict:
    return DF.parse(f"- [x] {text} <!-- id: {id_} -->", "measures")[0]


def with_target(id_: str, words: str) -> dict:
    """The frozen copy's measures line `id_` with the sentence `words` added at its end."""
    return line(f"{LINES[id_]['text']} {words}", id_)


def short(t):
    return None if t is None else {k: t[k] for k in ("better", "value", "range", "unit", "words")}


def test_at_most_at_least_a_range_and_the_lines_own_direction():
    assert short(DF.target_of(line("**Halls.** The hall share. Lower is better. Target: at most **12 %**."))) == \
        {"better": "lower", "value": 12, "range": None, "unit": "%", "words": "at most 12 %"}
    assert short(DF.target_of(line("**Furniture.** The score. Target: at least **90**. It stands for use."))) == \
        {"better": "higher", "value": 90, "range": None, "unit": "", "words": "at least 90"}
    assert short(DF.target_of(line("**Area.** The area. Target: between **50 m²** and **65 m²**."))) == \
        {"better": "range", "value": None, "range": [50, 65], "unit": "m²", "words": "between 50 m² and 65 m²"}
    assert DF.target_of(line("**Area.** Target from **65** to **50 m²**."))["range"] == [50, 65]
    assert short(DF.target_of(line("**Paths.** **0** is a clean separation. Lower is better. Target: **0**."))) == \
        {"better": "lower", "value": 0, "range": None, "unit": "", "words": "at most 0"}
    assert DF.target_of(line("**Depth.** A greater depth is better. The target is **2** doors."))["better"] == "higher"
    assert DF.target_of(line("**Width.** Lower is better. Target **1,5 m**."))["value"] == 1.5


def test_the_comparison_word_nearest_the_number_wins_and_no_direction_gives_no_target():
    assert DF.target_of(line("**A.** The target is not more than **2.5**."))["better"] == "lower"
    assert DF.target_of(line("**A.** The target is not less than **2.5**."))["better"] == "higher"
    assert DF.target_of(line("**A.** Target: no more than **3** rooms."))["better"] == "lower"
    assert DF.target_of(line("**A.** Target **3** rooms.")) is None, "a number alone on a line that says no direction"
    assert DF.target_of(line("**A.** Lower is better, at most **4** corners.")) is None, "no word target: a description"
    assert DF.target_of(line("**A.** Lower is better. Target: low.")) is None
    t = DF.target_of(line("**A.** From **0** to **1**. Target: at most **0.2**; a further **3** is a help."))
    assert t["value"] == 0.2 and t["parts"] == [2], "the target ends with its sentence"


def test_the_master_lines_state_no_target_and_keep_their_numbers():
    fs = DF.load(DESIGN)
    assert [x["id"] for f in DF.FILES for x in fs[f] if DF.target_of(x)] == []
    assert DF.numbers(LINES["hall-share"]) == ["0", "1"]


def test_a_target_keeps_the_line_the_tools_and_a_changed_number_changes_the_target():
    x = with_target("hall-share", "Target: at most **12 %**.")
    assert DF.numbers(x) == ["0", "1"] and DF.line_status(x) == ("tool", None), "the target's number is not a tool's number"
    y = with_target("hall-share", "Target: at most **15 %**.")
    assert DF.target_of(y)["value"] == 15 and DF.line_status(y) == ("tool", None)
    changed = line(LINES["hall-share"]["text"].replace("**1**", "**2**") + " Target: at most **12 %**.", "hall-share")
    assert DF.line_status(changed)[0] == "judge", "a changed number of the line itself is still seen"
    crit = DF.parse("- [x] **Few corners.** Every room has at most **8** corners. Target **8**. <!-- id: max-corners -->", "criteria")[0]
    assert DF.numbers(crit) == ["8", "8"], "only a measures line has a target"


def test_row_target_in_the_rows_units():
    t = PF.row_target(with_target("hall-share", "Target: at most **12 %**."), "")
    assert (t["better"], t["value"], t["unit"], t["factor"], t["why"]) == ("lower", 12, "%", 0.01, None)
    assert t["words"] == "at most 12 %" and t["text"] == "Target: at most 12 %"
    same = PF.row_target(with_target("hall-share", "Target: at most **0.12**."), "")
    assert (same["value"], same["factor"]) == (0.12, 1)
    area = PF.row_target(with_target("net-floor-area", "Target: between **50 m2** and **65 m²**."), "m²")
    assert area["range"] == [50, 65] and area["factor"] == 1
    off = PF.row_target(with_target("net-floor-area", "Target: at most **12 %**."), "m²")
    assert off["factor"] is None and "% but the line's value is in m²" in off["why"]
    rooms = PF.row_target(with_target("zoning-paths", "Target: **0**."), "rooms")
    assert (rooms["better"], rooms["value"], rooms["factor"]) == ("lower", 0, 1)
    assert PF.row_target(LINES["hall-share"], "") is None


def _vals(area, **measures):
    v = {"net-floor-area": {"area_m2": area, "cells": int(area / 0.390625)}}
    v.update({k.replace("_", "-"): x for k, x in measures.items()})
    return {"format": TL.VALUES_FORMAT, "values": v, "not_applicable": {}, "not_computed": {}, "window_note": None, "stamp": {"id": "S"}}


def _ap(apt, values):
    return {"apartment": apt, "floor": 0, "design": f"J1/{apt}/A", "state": "ok", "fits": True, "preview": False, "draft": False,
            "stale": False, "values": values, "area": values["values"]["net-floor-area"]["area_m2"], "why": None, "where": "result"}


def test_every_row_carries_its_target_or_none():
    aps = [_ap("F1-01", _vals(40.0, hall_share={"hall_area_m2": 4.0})), _ap("F1-02", _vals(60.0, hall_share={"hall_area_m2": 9.0}))]
    r = PF.line_row(with_target("hall-share", "Target: at most **12 %**."), aps, PF.rules(), {}, "S")
    assert r["status"] == "tool" and r["value"] == 0.13 and r["target"]["factor"] == 0.01 and r["target"]["value"] == 12
    assert [e["value"] for e in r["per_apartment"]] == [0.1, 0.15], "the page checks the target per apartment"
    assert PF.line_row(LINES["hall-share"], aps, PF.rules(), {}, "S")["target"] is None
    storage = line("**Storage.** The storage area, in m². Larger is better. Target: at least **3 m²**.", "storage-area")
    s = PF.line_row(storage, aps, PF.rules(), {}, "S")
    assert s["status"] == "no_tool" and s["target"]["better"] == "higher" and s["target"]["factor"] == 1
