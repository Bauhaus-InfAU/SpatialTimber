"""The tools read the table "Room types" of criteria.md (H192, T021, WP-B of the design note H185; decisions IN27 to IN29).

The master copy holds the table since d53c9f2f; its numbers are today's, so it gives today's overlay and effective rule
set id (pinned). The frozen old-form copy `floorplan_fakes/design_old_form` (no table) is read as before (its own pins are
in `tests/unit/test_numbers_from_text.py`)."""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

import pytest

from stc.evals import rules as R
from stc.evals import rulesets as RS
from stc.floorplan import designfiles as DF
from stc.floorplan import roomtypes as RT
from stc.floorplan import tools as TL
from stc.floorplan import zones as Z

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
OLD = HERE / "floorplan_fakes" / "design_old_form"
ZFX = HERE / "zones_fixtures"
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "unit"))
from test_numbers_from_text import one_room  # noqa: E402

# the effective rule set id of the master copy (the table, since d53c9f2f) before and after H192: pinned
# H211 (IN48, IN49): the line furniture-dining-table-exception left again, the id is the one of before H206 (with the line, H206 to H208: fcccf5a2..; H196: BEDL and KOPEN, before: c45ce698..), and the
# set in force furnisher-8b81e91 names itself in the id (before 2026-12-20 furnisher-8130eaf; before H206 the set in force was pinned, which adds nothing)
MASTER_ID = "base-2026-10-22+e6e9b922e29e64e79addadad37c353e4391df520142f75754593cc103c0684eb@furnisher-8b81e91"


def master_text() -> str:
    return (DF.master_dir() / "criteria.md").read_bytes().decode("utf-8")


def files_of(text: str) -> dict:
    """The master's four files with `text` as criteria.md."""
    f = DF.load(DF.master_dir())
    f["criteria"] = DF.parse(text, "criteria")
    return f


def set_cell(text: str, row: str, col: str, value: str) -> str:
    """`text` with the table cell of row `row` (its Type cell starts so) and column `col` (its heading) set to `value`."""
    lines = text.split("\n")
    n0, rows = RT.table_lines(text)
    heads = RT._cells(rows[0][1])
    i = heads.index(col)
    for n, raw in rows[2:]:
        cells = RT._cells(raw)
        if cells[0].startswith(row):
            cells[i] = value
            lines[n - 1] = "| " + " | ".join(cells) + " |"
            return "\n".join(lines)
    raise KeyError(row)


def add_column(text: str, heading: str, cells: dict[str, str]) -> str:
    """`text` with a column `heading` appended to the table, `cells` {row start: value}, every other cell empty."""
    lines = text.split("\n")
    n0, rows = RT.table_lines(text)
    for k, (n, raw) in enumerate(rows):
        c = RT._cells(raw)
        if k == 0:
            c.append(heading)
        elif k == 1:
            c.append("---")
        else:
            c.append(next((v for r, v in cells.items() if c[0].startswith(r)), ""))
        lines[n - 1] = "| " + " | ".join(c) + " |"
    return "\n".join(lines)


def rule(rs: dict, rid: str) -> dict:
    return next(r for r in rs["rules"] if r["rule"] == rid)


def line(files: dict, lid: str) -> dict:
    return next(x for x in files["criteria"] if x["id"] == lid)


# ── the master's table gives today's overlay and id ──

def test_the_master_table_gives_todays_overlay_and_id():
    master = DF.load(DF.master_dir())
    tbl = TL.table_of(master)
    assert tbl is not None and tbl["problems"] == [] and len(tbl["rows"]) == 11
    want = json.loads((OLD / "ticks_overlay.json").read_bytes().decode("utf-8"))
    want["add"] = [a for a in want["add"] if a["rule"] != "F60"]          # IN29: the furniture line left the master
    want["add"] = sorted(want["add"] + [{"in": "valid", "rule": r, "version": 1} for r in ("ENCL", "ENTH", "HALLF", "SLEEPH", "BEDL", "KOPEN")],
                         key=lambda a: (a["rule"], a["version"]))       # H194: four lines, H196: two lines from the architect's ratings joined the master
    # H211 (IN48, IN49): the line furniture-dining-table-exception left again, so no D1a 3 in the gate and no `drop`
    # (H206 to H208: add {"in": "gate", "rule": "D1a", "version": 3}, drop ["D1a"])
    assert TL.ticks_overlay(master) == want
    assert TL.effective_ruleset(master)["ruleset"] == MASTER_ID
    for lid in ("programme-rooms", "min-room-area", "min-room-width", "max-room-area"):
        rd = DF.read_line(line(master, lid))
        assert rd["table"] and DF.line_status(line(master, lid)) == ("tool", None), (lid, rd)
        assert not rd["changed"]
    assert TL.max_areas(master) is None


def test_the_master_table_gives_r1_byte_for_byte():
    master = DF.load(DF.master_dir())
    args, probs = RT.r1_args(RT.programme(TL.table_of(master)), DF.read_line(line(master, "programme-rooms"))["kitchens"])
    lib = RS.library_rule("R1", 2)["args"]
    assert probs == [] and json.dumps(args, sort_keys=True) == json.dumps(lib, sort_keys=True)
    assert json.dumps(args) == json.dumps({k: lib[k] for k in ("required", "optional_at_most_once", "kitchens_exactly", "kitchen_types")})


def test_the_master_table_gives_the_master_numbers_of_the_old_lines():
    """Every size of the table equals the number the old lines held (TOOL_NUMBERS), inside the walls."""
    tbl = TL.table_of(DF.load(DF.master_dir()))
    for lid, col in (("min-room-area", "min_area"), ("min-room-width", "min_width"), ("max-room-area", "max_area")):
        assert RT.sizes(tbl, col) == DF.master_sizes(lid), lid


def test_the_old_form_is_read_as_before():
    old = DF.load(OLD)
    assert TL.table_of(old) is None
    assert not any("room_types" in x for x in old["criteria"])
    assert TL.effective_ruleset(old)["ruleset"] == "base-2026-10-22+2421abe968a67ddbffaf50011322484702125f7ee1fc3d15e30fbbc48494d540@furnisher-8b81e91"  # H206: the set in force names itself (before: without the set's name)


# ── a changed cell changes the check and the id ──

def test_a_changed_area_cell_reaches_r2_and_changes_the_id():
    f = files_of(set_cell(master_text(), "Bathroom", "Min. area (m²)", "4"))
    rs = TL.effective_ruleset(f)
    assert rs["ruleset"] != MASTER_ID
    r2 = rule(rs, "R2")
    assert r2["param"]["by_room_type"]["Bathroom"] == 4 and r2["param"]["by_room_type"]["Living room"] == 14.68
    assert r2["allowance"]["param_from"] == "criteria"
    today = {r["rule"]: r for r in TL.effective_ruleset(DF.load(DF.master_dir()))["rules"]}
    for r in rs["rules"]:
        if r["rule"] != "R2":
            a, b = dict(r), dict(today[r["rule"]])
            a.pop("overlay", None), b.pop("overlay", None)
            assert a == b, r["rule"]


def test_a_changed_width_cell_reaches_r3_in_grid_steps():
    f = files_of(set_cell(master_text(), "Bedroom", "Min. width (m)", "2.975"))
    r3 = rule(TL.effective_ruleset(f), "R3")
    assert r3["param"]["by_room_type"]["Bedroom"] == 4.76 and r3["param"]["by_room_type"]["Living room"] == 3.76


def test_a_changed_count_reaches_r1():
    t = set_cell(master_text(), "Children's room", "4 rooms", "3")
    t = set_cell(t, "WC", "3 rooms", "0-1")
    r1 = rule(TL.effective_ruleset(files_of(t)), "R1")
    assert r1["args"]["required"]["4r"].count("Children") == 3
    assert r1["args"]["optional_at_most_once"]["3r"] == ["WC", "Corridor"]


def test_any_and_at_least_one_reach_r1():
    t = set_cell(master_text(), "Hall", "3 rooms", "1+")
    r1 = rule(TL.effective_ruleset(files_of(t)), "R1")
    assert "Corridor" in r1["args"]["required"]["3r"] and r1["args"]["optional_any"]["3r"] == ["Corridor"]


def test_the_check_holds_a_room_to_the_cell_and_names_room_and_number():
    brief, plan = one_room("Bathroom", 3, 4)            # (1.875 - 0.15) x (2.5 - 0.15) = 4.05 m² inside the walls
    master = DF.load(DF.master_dir())
    x = next(l for l in TL.check_plan(brief, plan, master)["lines"] if l["id"] == "min-room-area")
    assert (x["how"], x["verdict"]) == ("tool", "met"), x
    f = files_of(set_cell(master_text(), "Bathroom", "Min. area (m²)", "4.5"))
    c = TL.check_plan(brief, plan, f)
    x = next(l for l in c["lines"] if l["id"] == "min-room-area")
    assert (x["how"], x["verdict"]) == ("tool", "not met"), x
    assert "Bathroom 'r' 4.05 m² is below 4.5 m²" in x["why"], x["why"]
    w = next(l for l in c["lines"] if l["id"] == "programme-rooms")
    assert w["verdict"] == "not met" and "a Living room is missing" in w["why"] and "2-room" in w["why"], w["why"]


def test_an_unticked_line_adds_no_rule_and_max_areas_follow_the_ticked_line():
    t = set_cell(master_text(), "Bathroom", "Max. area (m²)", "6")
    assert TL.effective_ruleset(files_of(t))["ruleset"] == MASTER_ID       # max-room-area unticked: no rule, no maxima
    assert TL.max_areas(files_of(t)) is None
    t2 = t.replace("- [ ] **Maximum room areas.**", "- [x] **Maximum room areas.**")
    mx = TL.max_areas(files_of(t2))
    assert mx["Bathroom"] == 6 and mx["Living room"] == 43.02
    brief, plan = one_room("Bathroom", 4, 4)           # 2.35 x 2.35 = 5.5225 m²
    x = next(l for l in TL.check_plan(brief, plan, files_of(t2))["lines"] if l["id"] == "max-room-area")
    assert (x["how"], x["verdict"]) == ("tool", "met"), x
    brief, plan = one_room("Bathroom", 5, 4)           # 2.975 x 2.35 = 6.99 m²
    x = next(l for l in TL.check_plan(brief, plan, files_of(t2))["lines"] if l["id"] == "max-room-area")
    assert (x["how"], x["verdict"]) == ("tool", "not met") and "> 6 m2" in x["why"], x


# ── the reader: by headings, rows by id, problems named ──

def test_reordered_columns_and_an_added_zone_row_give_the_same_id():
    t = master_text()
    n0, rows = RT.table_lines(t)
    lines = t.split("\n")
    for n, raw in rows:
        c = RT._cells(raw)
        c = [c[0]] + c[7:10] + c[1:7] + c[10:]                 # sizes before Allowed and the counts
        lines[n - 1] = "| " + " | ".join(c) + " |"
    t = "\n".join(lines)
    n0, rows = RT.table_lines(t)
    extra = "| Balcony <!-- id: balcony --> | 4 | 1.25 |  | [x] | any | any | any | any | any | yes | no |"
    lines = t.split("\n")
    lines.insert(rows[-1][0], extra)
    t = "\n".join(lines)
    f = files_of(t)
    tbl = TL.table_of(f)
    assert tbl["problems"] == [] and [r["name"] for r in RT.zone_rows(tbl)] == ["Loggia", "Storage room", "Balcony"]
    assert TL.effective_ruleset(f)["ruleset"] == MASTER_ID


@pytest.mark.parametrize("row,col,value,lid,words", [
    ("Bathroom", "Min. width (m)", "1,7x", "min-room-width", "the table cell Min. width (m) of Bathroom cannot be read: '1,7x' is not in m"),
    ("Bedroom", "Min. area (m²)", "ten", "min-room-area", "the table cell Min. area (m²) of Bedroom cannot be read: 'ten' is not a number"),
    ("WC", "4 rooms", "maybe", "programme-rooms", "the table cell 4 rooms of WC cannot be read: 'maybe' is no count"),
    ("Hall", "Allowed", "?", "programme-rooms", "the table cell Allowed of Hall cannot be read"),
    ("Bedroom", "Min. area (m²)", "", "min-room-area", "the table cell Min. area of Bedroom is empty"),
    ("Hall", "2 rooms", "0-3", "programme-rooms", "the count 0-3 of Hall for 2 rooms cannot be checked"),
])
def test_an_unreadable_cell_is_a_named_problem_and_keeps_todays_rule(row, col, value, lid, words):
    f = files_of(set_cell(master_text(), row, col, value))
    st, why = DF.line_status(line(f, lid))
    assert st == "judge" and words in why, why
    assert TL.effective_ruleset(f)["ruleset"] == MASTER_ID        # the line's rule with the tools' own numbers
    brief, plan = one_room("Bedroom", 5, 5)
    x = next(l for l in TL.check_plan(brief, plan, f)["lines"] if l["id"] == lid)
    assert x["how"] == "judgement" and words in x["why"] and "checker_verdict" in x, x


def test_a_missing_row_or_column_is_named():
    t = master_text()
    t = "\n".join(l for l in t.split("\n") if not l.startswith("| WC "))
    st, why = DF.line_status(line(files_of(t), "min-room-area"))
    assert st == "judge" and "the table has no row for WC" in why
    t = master_text().replace("| Max. area (m²) |", "| Biggest (m²) |", 1)
    f = files_of(t)
    st, why = DF.line_status(line(f, "max-room-area"))
    assert st == "judge" and "the table has no column Max. area" in why
    assert "the table's column Biggest (m²) is not read by the tools" in TL.table_of(f)["notes"]


def test_a_file_with_both_forms_takes_the_tables_numbers():
    old = {x["id"]: x for x in DF.load(OLD)["criteria"]}
    t = master_text()
    for lid in ("min-room-area", "programme-rooms"):
        new = next(l for l in t.split("\n") if f"<!-- id: {lid} -->" in l)
        t = t.replace(new, "- [x] " + old[lid]["text"] + f" <!-- id: {lid} -->")
    f = files_of(t)
    assert TL.effective_ruleset(f)["ruleset"] == MASTER_ID
    rd = DF.read_line(line(f, "min-room-area"))
    assert rd["status"] == "tool" and "are not read: the table Room types holds them" in rd["note"]
    rd = DF.read_line(line(f, "programme-rooms"))
    assert rd["status"] == "tool" and rd["kitchens"] == 1 and "only the kitchens" in rd["note"]
    t2 = set_cell(t, "Bathroom", "Min. area (m²)", "4")
    assert rule(TL.effective_ruleset(files_of(t2)), "R2")["param"]["by_room_type"]["Bathroom"] == 4


def test_reading_never_raises():
    t = master_text()
    for row, col, v in (("Bathroom", "Min. width (m)", "|"), ("Studio", "1 room", "1e9"), ("Hall", "Min. area (m²)", "-3"),
                        ("Living room", "Type", ""), ("Loggia", "Outdoor", "perhaps")):
        try:
            tt = set_cell(t, row, col, v)
        except (KeyError, ValueError):
            continue
        f = files_of(tt)
        for lid in RT.TABLE_LINES:
            DF.read_line(line(f, lid))
        TL.effective_ruleset(f)
    for bad in ("## Room types\n\n| Type |\n|---|\n| x |\n", "## Room types\n\n| a | b |\n", "| Type | Allowed |\n|---|---|\n"):
        RT.parse(bad)
        DF.parse(bad + "\n- [x] **Minimum room areas.** x <!-- id: min-room-area -->\n", "criteria")


# ── sizes per apartment type ──

def test_an_override_column_per_apartment_type():
    t = add_column(master_text(), "Min. area, 4-5 rooms (m²)", {"Living room": "17.5"})
    f = files_of(t)
    assert TL.table_of(f)["problems"] == []
    rs = TL.effective_ruleset(f)
    v = rule(rs, "R2")["param"]["by_room_type"]["Living room"]
    assert v == {"by_apt_type": {"1r": 14.68, "2r": 14.68, "3r": 14.68, "4r": 17.5, "5r": 17.5}}
    assert rule(rs, "R2")["param"]["by_room_type"]["Bedroom"] == 9.04
    for apt, want in (("3r", "pass"), ("4r", "fail")):
        brief, plan = one_room("Living room", 6, 7, apt=apt)           # 3.6 x 4.225 = 15.21 m²
        r = TL.run_measure(brief, plan, files=f)
        assert r["result"]["rules"]["R2"]["status"] == want, apt


@pytest.mark.parametrize("heading,ok", [("Max. area, 1 room (m²)", True), ("Min. width, 2, 3 rooms (m)", True),
                                        ("Min. area, 2 and 6 rooms (m²)", False), ("Min. area, 4-4-5 rooms", False),
                                        ("Min. width, 1 room (km)", False)])
def test_override_headings(heading, ok):
    t = add_column(master_text(), heading, {"Studio": "3"})
    tbl = TL.table_of(files_of(t))
    assert (tbl["problems"] == []) is ok, tbl["problems"]


def test_the_engine_reads_a_value_per_apartment_type_inside_by_room_type():
    rule_ = {"rule": "X", "version": 1, "level": "room", "measure": "room.cells", "op": ">=",
             "param": {"by_room_type": {"Bedroom": {"by_apt_type": {"1r": 1, "2r": 5, "3r": 5, "4r": 9, "5r": 9}}, "WC": 2}}}
    comp = R.compile_ruleset({"ruleset": "t", "rules": [rule_], "valid": ["X"], "gate": []})
    rooms = [{"char": "a", "type": "Bedroom", "cells": 6}, {"char": "b", "type": "WC", "cells": 3}]
    assert comp.evaluate({"rooms": rooms, "apartment": {"type": "3r"}})["rules"]["X"]["status"] == "pass"
    res = comp.evaluate({"rooms": rooms, "apartment": {"type": "4r"}})["rules"]["X"]
    assert res["status"] == "fail" and res["items"][0]["param"] == 9


def test_cells_reads_a_size_per_apartment_type():
    from stc.floorplan import cells as CE
    f = files_of(add_column(master_text(), "Min. area, 4-5 rooms (m²)", {"Living room": "17.5"}))
    a3 = CE.answer("Living room", files=f, apt="3r")["items"][0]
    a4 = CE.answer("Living room", files=f, apt="4r")["items"][0]
    assert a3["limits"]["area_m2"] == 14.68 and a4["limits"]["area_m2"] == 17.5, (a3, a4)
    assert "at least 17.5 m²" in a4["text"] and a4["rectangles"] and a4["rectangles"] != a3["rectangles"]


# ── the loggia lines judged by the zone check ──

@pytest.fixture(scope="module")
def f107():
    return (json.loads((ZFX / "J1_F1-07.brief.json").read_text(encoding="utf-8")),
            json.loads((ZFX / "J1_F1-07.layout.json").read_text(encoding="utf-8")))


def loggia_lines(brief, plan, files=None):
    c = TL.check_plan(brief, plan, files or DF.load(DF.master_dir()), zones=Z.load(ZFX / "zones.md"))
    return {x["id"]: x for x in c["lines"] if x["id"] in ("loggia-on-facade", "loggia-entry")}


def test_the_loggia_lines_are_judged_by_the_zone_check(f107):
    b, p = f107
    got = loggia_lines(b, p)
    assert {k: (v["how"], v["verdict"]) for k, v in got.items()} == {"loggia-on-facade": ("tool", "met"), "loggia-entry": ("tool", "met")}, got
    assert "loggia 'g'" in got["loggia-on-facade"]["why"] and "Living room" in got["loggia-entry"]["why"]
    q = copy.deepcopy(p)
    q["doors"] = [d for d in p["doors"] if d["room"] != "g"]
    got = loggia_lines(b, q)
    assert (got["loggia-entry"]["how"], got["loggia-entry"]["verdict"]) == ("tool", "not met") and "no door" in got["loggia-entry"]["why"]
    t = master_text().replace("Every loggia is entered from the living room.", "Every loggia is entered from the bedroom.")
    got = loggia_lines(b, p, files_of(t))
    assert got["loggia-entry"]["verdict"] == "not met" and "the bedroom" in got["loggia-entry"]["why"].casefold()


def test_without_a_loggia_the_lines_are_not_applicable(f107):
    b, p = f107
    q = copy.deepcopy(p)
    q["grid"] = [r.replace("g", "l") for r in p["grid"]]
    q["legend"].pop("g")
    q["doors"] = [d for d in p["doors"] if d["room"] != "g"]
    got = loggia_lines(b, q)
    assert all((v["verdict"], v["how"]) == ("not applicable", "none") and "no loggia" in v["why"] for v in got.values()), got


def test_a_reworded_loggia_line_no_tool_reads_is_judge_yourself(f107):
    b, p = f107
    t = master_text().replace("Every loggia lies on a facade.", "Every loggia faces the street.")
    got = loggia_lines(b, p, files_of(t))
    assert got["loggia-on-facade"]["how"] == "judgement" and "lies on a facade" in got["loggia-on-facade"]["why"]


def test_zones_from_the_table_where_no_zones_md_exists(f107, tmp_path):
    b, p = f107
    master = DF.load(DF.master_dir())
    zl = TL.zone_list(Z.load(tmp_path / "zones.md"), master)
    (lg,) = [t for t in zl["types"] if t["name"] == "Loggia"]
    assert (lg["outdoor"], lg["counts"], lg["facade"], lg["entry"], lg["min_depth_m"], lg["min_area_m2"]) == (True, False, True, ["Living room"], 1.5, 6.0)
    c = TL.check_plan(b, p, master, zones=Z.load(tmp_path / "zones.md"))
    (z,) = c["zones"]["zones"]
    assert z["verdict"] == "met" and z["type"] == "Loggia", z
    zl2 = TL.zone_list(Z.load(ZFX / "zones.md"), files_of(set_cell(master_text(), "Loggia", "Min. area (m²)", "7")))
    assert any("differs from the zone list's" in n for n in zl2["notes"])


def test_a_zone_count_of_the_table_is_part_of_the_programme(f107):
    b, p = f107                                             # a 4-room apartment with one loggia
    t = set_cell(master_text(), "Loggia", "4 rooms", "2")
    c = TL.check_plan(b, p, files_of(t), zones=Z.load(ZFX / "zones.md"))
    x = next(l for l in c["lines"] if l["id"] == "programme-rooms")
    assert x["verdict"] == "not met" and "1 loggia zone(s) where the table asks for 2 in a 4-room apartment" in x["why"], x


# ── a wish of the brief becomes a change of the run's table ──

def test_an_open_kitchen_wish_changes_the_runs_table():
    brief = {"apartment_type": "3r", "programme": {"kitchen": "open", "furniture_class": 2}}
    t, read, left = RT.wish_text(master_text(), brief)
    assert read == ["kitchen: open (the open kitchen zone allowed and counted, the separate kitchen not)"]
    assert left == ["furniture_class: 2"]
    assert RT.wish_text(t, brief)[0] == t                   # twice is once
    f = files_of(t)
    sk = next(r for r in TL.table_of(f)["rows"] if r["type"] == "Kitchen")
    assert sk["allowed"] is False and set(sk["counts"].values()) == {(0, 0)}
    r1 = rule(TL.effective_ruleset(f), "R1")
    assert r1["args"]["kitchen_types"] == ["Open kitchen"] and r1["args"]["kitchens_exactly"] == 1
    changed = [a for a, b in zip(master_text().split("\n"), t.split("\n")) if a != b]
    assert len(changed) == 1 and changed[0].startswith("| Separate kitchen")


def test_the_check_names_the_wish_it_carries():
    brief, plan = one_room("Studio", 6, 6, apt="1r")
    brief["programme"] = {"kitchen": "open", "furniture_class": 2}
    t, _, _ = RT.wish_text(master_text(), brief)
    x = next(l for l in TL.check_plan(brief, plan, files_of(t))["lines"] if l["id"] == "programme-rooms")
    assert "the table Room types carries the brief's wish (kitchen: open" in x["why"] and "furniture_class: 2" in x["why"], x["why"]
    x = next(l for l in TL.check_plan(brief, plan, DF.load(DF.master_dir()))["lines"] if l["id"] == "programme-rooms")
    assert "does not say" in x["why"] and "judge the wish yourself" in x["why"], x["why"]


def test_room_counts_and_optional_rooms_of_the_wish():
    brief = {"apartment_type": "4r", "programme": {"rooms": [{"type": "Children's room", "count": 3}, {"type": "Loggia", "count": 1},
                                                             {"type": "Sauna", "count": 1}], "optional": ["Bathroom"]}}
    t, read, left = RT.wish_text(master_text(), brief)
    assert len(read) == 3 and left == ["rooms: Sauna 1 (no row of the table Room types has this name)"]
    r1 = rule(TL.effective_ruleset(files_of(t)), "R1")
    assert r1["args"]["required"]["4r"].count("Children") == 3 and r1["args"]["required"]["3r"].count("Children") == 1
    assert r1["args"]["optional_at_most_once"]["4r"] == ["Bathroom", "WC", "Corridor"]
    assert RT.zone_counts(TL.table_of(files_of(t)))["Loggia"]["4r"] == (1, 1)


def test_the_run_folder_carries_the_wish(tmp_path):
    from stc.floorplan import runfolder as RF
    brief, _ = one_room("Studio", 6, 6, apt="1r")
    brief = dict(brief, id="T1", programme={"kitchen": "separate"})
    RF.write(tmp_path / "run", role="designer", brief=brief, design_dir=DF.master_dir(), variant="A", mode="new",
             settings={"max_checks": 3})
    t = (tmp_path / "run" / "design" / "criteria.md").read_bytes().decode("utf-8")
    assert t == RT.wish_text(master_text(), brief)[0] != master_text()
    ok = next(r for r in RT.parse(t)["rows"] if r["type"] == "Open kitchen")
    assert ok["allowed"] is False
