"""The regulation flow of the chat (2026-12-18): cards for one cell of the table Room types and for the areas of an
apartment type, the two checks a project can add, the regulation documents the studio holds with their desk verb, and
what the compliance table says of locked and empty apartments.

Tested here: the table edited in memory and through the brief's route (a cell, a new column for one apartment size,
the refusals), a check's line added by its card, the cards' fields and refusals, the groups (criteria with a count, the
mix without one), the registry (every rule complete, every line it names known, its cards taken by a fresh project,
our own words only), the verb `regulation` (the list, a document's rules, the sentence on where the rules come from in
its three cases, the outbox files, the second proposal once the cards are applied), an upload told by its bytes or by
its title and dates, the turn's records marked as verified only when the registry built them, and the compliance of
the measured fixture plans with the Bavarian rules.

The full set (2026-12-18): the cards for the zone rows (a loggia in every apartment, the storage room's tick), the
longer group only the studio's own file may hold, a count that waits for a run when a zone type is newly allowed, a
rule about one zone row of the table (`comply.zone_verdict`), and a plan with a loggia and a storage room measured and
judged under the project's criteria after every card.

Only local files are read; the held PDF files are not needed (a file of the test stands in for one).
"""
from __future__ import annotations

import base64
import hashlib
import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import extra_checks as EX
from stc.floorplan import tools as T
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import changecmd as CC
from stc_studio import chat as CH
from stc_studio import comply as CP
from stc_studio import criteria_text as CT
from stc_studio import desk as DK
from stc_studio import regulations as RG
from stc_studio import uploads as UP

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import context_env as CE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path
HERE = Path(__file__).resolve().parent
ZFX = HERE / "zones_fixtures"
ok, call = CE.ok, CE.call
PLANS = ("J1_F1-04", "J1_F1-05", "J1_F1-06", "J1_F1-07")       # 3 rooms 74.3 m², 1 room 34.92 m² (twice), 4 rooms 99.39 m²
TYPES = [{"id": f"t{k}", "name": f"{k}r", "share": 20, "minArea": a, "targetArea": b, "maxArea": c}
         for k, (a, b, c) in enumerate(((27, 33, 40), (40, 52, 60), (60, 70, 80), (80, 93, 100), (100, 100, 115)), 1)]
BAV, BER = "bavaria-wfb-2023", "berlin-wfb-2026"
BAV_NAME = "WFB 2023 (Bavaria), BayMBl. 2023 Nr. 206"
STAMP = "708aa994210702ae"


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture(scope="module")
def t2core():
    return JP.t2core()


@pytest.fixture(scope="module")
def measured():
    files = DF.load(DF.master_dir())
    out = {}
    for n in PLANS:
        b = json.loads((ZFX / f"{n}.brief.json").read_text(encoding="utf-8"))
        pl = json.loads((ZFX / f"{n}.layout.json").read_text(encoding="utf-8"))
        out[n] = (b, pl, CO.facts_of(b, pl, files))
    return out


@pytest.fixture
def env(tmp_path, monkeypatch, t2core):
    monkeypatch.setenv(RG.ENV, str(tmp_path / "regulations"))
    p = JP.make_project(tmp_path / "p1", t2core)
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))
    doc["building"] = {"shapes": [], "supportPoints": [], "types": TYPES, "program": {"floors": 3, "apartmentsPerCore": 4, "corridorWidth": 1.5}}
    (p / "project.json").write_text(json.dumps(doc), encoding="utf-8")
    return {"p": p, "tmp": tmp_path, "mp": monkeypatch}


@pytest.fixture
def design(env, measured):
    """Four apartments with an interior in use (the measured fixture plans) and one without."""
    rows = [{"apartment": f"F1-0{k}", "floor": 0, "design": f"J1/F1-0{k}/A", "brief": measured[n][0], "plan": measured[n][1], "why": None}
            for k, n in enumerate(PLANS, 4)]
    rows.append({"apartment": "F1-08", "floor": 0, "design": None, "brief": None, "plan": None, "why": "no interior in use"})
    facts = {id(measured[n][1]): measured[n][2] for n in PLANS}
    env["mp"].setattr(CP, "in_use", lambda p, sid=None: {"subdivision": "S1", "building": "B1", "apartments": [dict(r) for r in rows]})
    env["mp"].setattr(C, "stored_facts", lambda p, brief, plan, ik: facts.get(id(plan)))
    return env


def one(p, c, document=None) -> dict:
    cards, probs = CC.check(p, {"changes": [c], **({"document": document} if document else {})})
    assert probs == [] and len(cards) == 1, probs
    return cards[0]


def bad(p, c) -> str:
    cards, probs = CC.check(p, {"changes": [c]})
    assert cards == [] and len(probs) == 1, (cards, probs)
    return probs[0]


def criteria(p) -> str:
    return (p / "brief" / "criteria.md").read_text(encoding="utf-8")


def row_of(text: str, lid: str) -> list[str]:
    line = next(x for x in text.splitlines() if f"<!-- id: {lid} -->" in x and x.startswith("|"))
    return [c.strip() for c in line.strip().strip("|").split("|")]


def cell(p, cmd: dict):
    return call("brief_edit", {"folder": str(p), "op": "cell", "file": "criteria", **{k: cmd[k] for k in ("row", "column", "apartment", "value")}})


# ------------------------------------------------------------------------------------------ the table's cells --

def test_a_cell_of_the_table_is_edited_in_memory(env):
    text = CP.criteria_text(env["p"])
    t, done = CT.cell_edited(text, "Bedroom", "min_area", "all", 14)
    assert done["old"] == "9.04" and done["new"] == "14" and done["row"] == "type-bedroom" and done["name"] == "Bedroom" and not done["added"]
    assert row_of(t, "type-bedroom")[7] == "14" and row_of(text, "type-bedroom")[7] == "9.04"
    assert len(t.splitlines()) == len(text.splitlines()) and t.count("\n") == text.count("\n")
    # by the row's id, a count of one apartment size
    t2, done = CT.cell_edited(text, "type-wc", "count", "4r", "1")
    assert done["old"] == "0-1" and row_of(t2, "type-wc")[5] == "1" and row_of(t2, "type-wc")[6] == "0-1"
    # a size for one apartment size: its own column is added
    t3, done = CT.cell_edited(text, "Bedroom", "min_area", "4r", "12")
    assert done["added"] and done["old"] == "9.04"
    assert len(row_of(t3, "type-bedroom")) == len(row_of(text, "type-bedroom")) + 1
    assert CP.check_state(CP.line_of(CP.files_of(env["p"], t3), "min-room-area")) == (True, None)
    # the five counts of a row at once, and a type's tick (the zone rows Loggia and Storage room)
    t4, done = CT.cell_edited(text, "Loggia", "count", "all", "1")
    assert done["old"] == "any" and done["heading"] == "1 room to 5 rooms" and row_of(t4, "loggia")[2:7] == ["1"] * 5
    assert CT.cell_words(done["name"], "count", "all") == "Loggia, number in every apartment"
    t5, done = CT.cell_edited(text, "WC", "count", "all", "1")
    assert done["old"] == "-, 0-1" and row_of(t5, "type-wc")[2:7] == ["1"] * 5
    t6, done = CT.cell_edited(text, "storage-room", "allowed", "all", True)
    assert (done["old"], done["new"]) == ("[ ]", "[x]") and row_of(t6, "storage-room")[1] == "[x]" and row_of(text, "storage-room")[1] == "[ ]"
    assert CT.shown("[x]", "") == "yes" and CT.shown("[ ]", "") == "no" and CT.cell_words("Storage room", "allowed", "all") == "Storage room, may be drawn"
    assert len(t6) == len(text) and CT.cell_edited(t6, "Storage room", "allowed", "all", False)[0] == text
    for row, column, apartment, value, why in (
            ("Sauna", "min_area", "all", 3, "has no row 'Sauna'"), ("Bedroom", "facade", "all", 3, "column must be one of"),
            ("Loggia", "allowed", "4r", True, "allowed is the type's tick"), ("Loggia", "allowed", "all", "maybe", "allowed takes true or false"),
            ("Loggia", "allowed", "all", True, r"holds \[x\] already"), ("Bedroom", "min_area", "7r", 3, "apartment must be one of"),
            ("Bedroom", "min_area", "all", "9.04", "holds 9.04 already"), ("Bedroom", "min_area", "all", "large", "value"),
            ("Bedroom", "min_area", "all", "", "value"), (None, "min_area", "all", 3, "give the room type")):
        with pytest.raises(CT.CellError, match=why):
            CT.cell_edited(text, row, column, apartment, value)
    assert CT.cell_words("WC", "count", "4r") == "WC, number in 4 room apartments" and CT.cell_words("Bedroom", "min_area", "all") == "Bedroom, minimum area"


def test_the_briefs_route_sets_a_cell_and_adds_a_checks_line(env):
    p = env["p"]
    cmd = {"row": "Children's room", "column": "min_area", "apartment": "all", "value": "10"}
    st, r, _ = cell(p, cmd)
    assert st == 200 and r["done"] and row_of(criteria(p), "type-childrens-room")[7] == "10"
    st, r, _ = cell(p, cmd)
    assert st == 400 and "holds 10 already" in r["error"]
    # a check the project can add: absent until its card, then a line under its heading, read as a checked line
    assert not CT.has_line(criteria(p), EX.WALK) and EX.WALK not in {x.get("id") for x in CP.files_of(p)["criteria"]}
    ok("brief_edit", {"folder": str(p), "op": "tick", "file": "criteria", "id": EX.WALK, "ticked": True, "add": True})
    text = criteria(p)
    assert text.count(f"<!-- id: {EX.WALK} -->") == 1 and f"- [x] {EX.text_of(EX.WALK)}" in text
    assert text.index("## Access and doors") < text.index(EX.WALK)
    x = CP.line_of(CP.files_of(p), EX.WALK)
    assert x["ticked"] and CP.check_state(x) == (True, None)
    # a number set on a line the project does not hold: added off, with the number
    ok("brief_edit", {"folder": str(p), "op": "bold", "file": "criteria", "id": EX.AREA, "index": 1, "value": "42.5 m²", "add": True})
    x = CP.line_of(CP.files_of(p), EX.AREA)
    assert not x["ticked"] and x["bold"][:2] == ["35 m²", "42.5 m²"] and CP.check_state(x) == (True, None)
    ok("brief_edit", {"folder": str(p), "op": "tick", "file": "criteria", "id": EX.AREA, "ticked": True, "add": True})
    assert CP.line_of(CP.files_of(p), EX.AREA)["ticked"] and criteria(p).count(f"<!-- id: {EX.AREA} -->") == 1
    # `add` adds only a check the studio has
    st, r, _ = call("brief_edit", {"folder": str(p), "op": "tick", "file": "criteria", "id": "no-such-line", "ticked": True, "add": True})
    assert st == 400 and "no-such-line" not in criteria(p)
    # the tools' stamp, the key of every stored fact, did not move
    assert T.tools_stamp()["id"] == STAMP


# ------------------------------------------------------------------------------------------------- the cards --

def test_a_room_type_card(env):
    p = env["p"]
    src = {"rule": "12.3 (1)", "words": "A bedroom for two persons has at least 14 m²"}
    c = one(p, {"do": "room_type", "row": "Bedroom", "column": "min_area", "value": 14, "source": src}, "WFB 2023 (Bavaria)")
    assert {k: c[k] for k in ("do", "row", "column", "apartment", "value")} == {"do": "room_type", "row": "type-bedroom", "column": "min_area", "apartment": "all", "value": "14"}
    assert c["title"] == "Bedroom, minimum area: 9.04 m² to 14 m²"
    assert c["card"] == {"name": "Bedroom, minimum area", "before": "9.04 m²", "after": "14 m²", "source": dict(src, document="WFB 2023 (Bavaria)")}
    assert "No interior changes until a run" in c["effect"]
    # the card that adds the living-area check says in one line what the check measures
    a = one(p, {"do": "criterion", "id": "apartment-living-area", "on": True})
    assert a["effect"].startswith("It measures the living area inside the walls; a loggia counts with half its area, and that half may come "
                                  "on top of the maximum, up to 6 m². The areas of the apartment mix are outline areas, about 7 to 8 % "
                                  "larger. The criteria change at once")
    assert "inside the walls" not in one(p, {"do": "criterion", "id": "no-walk-through-bedroom", "on": True})["effect"]
    w = one(p, {"do": "room_type", "row": "WC", "column": "count", "apartment": "5r", "value": "1"})
    assert w["card"] == {"name": "WC, number in 5 room apartments", "before": "0-1", "after": "1"}
    stored = CC.card_of(w, 3)
    assert stored["command"] == {"do": "room_type", "row": "type-wc", "column": "count", "apartment": "5r", "value": "1"} and stored["name"] == w["card"]["name"]
    assert "has no row 'Sauna'" in bad(p, {"do": "room_type", "row": "Sauna", "column": "min_area", "value": 3})
    # the zone rows: a loggia for every apartment size in one card, the storage room's tick
    lg = one(p, {"do": "room_type", "row": "Loggia", "column": "count", "value": "1"})
    assert lg["card"] == {"name": "Loggia, number in every apartment", "before": "any", "after": "1"} and lg["apartment"] == "all"
    sr = one(p, {"do": "room_type", "row": "Storage room", "column": "allowed", "value": True})
    assert sr["card"] == {"name": "Storage room, may be drawn", "before": "no", "after": "yes"} and sr["value"] == "[x]"
    assert sr["title"] == "Storage room, may be drawn: no to yes"
    assert "allowed is the type's tick" in bad(p, {"do": "room_type", "row": "Storage room", "column": "allowed", "apartment": "2r", "value": True})
    assert "holds 9.04 already" in bad(p, {"do": "room_type", "row": "Bedroom", "column": "min_area", "value": "9.04"})
    assert "source" in bad(p, {"do": "room_type", "row": "Bedroom", "column": "min_area", "value": "14", "source": {"rule": "1"}})
    # the same cell twice in one file is one change too many
    _cards, probs = CC.check(p, {"changes": [{"do": "room_type", "row": "Bedroom", "column": "min_area", "value": 14},
                                             {"do": "room_type", "row": "type-bedroom", "column": "min_area", "value": 15}]})
    assert probs
    # the card applied through the brief's route can not be applied again
    assert CC.again_problem(p, stored) is None
    assert cell(p, stored["command"])[0] == 200
    assert "already" in (CC.again_problem(p, stored) or "")


def test_a_mix_area_card(env):
    p = env["p"]
    c = one(p, {"do": "mix_area", "type": "1r", "min": 38, "target": 40, "max": 42, "source": {"rule": "12.2", "words": "One room"}}, "WFB 2023 (Bavaria)")
    assert {k: c[k] for k in ("do", "type", "min", "target", "max")} == {"do": "mix_area", "type": "1r", "min": 38, "target": 40, "max": 42}
    assert c["card"]["name"] == "1 room apartments, area (min / target / max)" and c["card"]["before"] == "27 / 33 / 40 m²" and c["card"]["after"] == "38 / 40 / 42 m²"
    assert c["effect"] == CC.building_effect(CC.building_now(p))
    # one of the three alone keeps the others
    assert one(p, {"do": "mix_area", "type": "3r", "max": 75})["card"]["after"] == "60 / 70 / 75 m²"
    assert "must run min <= target <= max" in bad(p, {"do": "mix_area", "type": "1r", "min": 50})
    assert "has these areas already" in bad(p, {"do": "mix_area", "type": "1r", "min": 27, "target": 33, "max": 40})
    for c2 in ({"do": "mix_area", "type": "9r", "min": 50}, {"do": "mix_area", "type": "1r", "min": 37.5}, {"do": "mix_area", "type": "1r"},
               {"do": "mix_area", "type": "1r", "max": 4000}, {"do": "mix_area", "type": "1r", "min": True}):
        assert bad(p, c2).startswith("mix_area:"), c2


def test_a_criterion_card_adds_the_line_of_a_check_the_project_does_not_hold(env):
    p = env["p"]
    c = one(p, {"do": "criterion", "id": EX.WALK, "on": True, "source": {"rule": "7.1", "words": "No walk-through bedrooms"}}, "WFB 2023 (Bavaria)")
    assert c["add"] is True and c["card"]["name"] == "No walk-through bedrooms" and (c["card"]["before"], c["card"]["after"]) == ("off", "on")
    v = one(p, {"do": "criterion", "id": EX.AREA, "value": "42.5", "number": 2})
    assert v["add"] is True and v["value"] == "42.5 m²" and (v["card"]["before"], v["card"]["after"]) == ("40 m²", "42.5 m²")
    assert "no line 'no-such-check'" in bad(p, {"do": "criterion", "id": "no-such-check", "on": True})
    assert "off already" in bad(p, {"do": "criterion", "id": EX.WALK, "on": False})
    # in memory, as the cards would write it
    t = CP.edited(CP.criteria_text(p), [{"id": EX.AREA, "on": True, "add": True}, {"id": EX.AREA, "value": "42.5 m²", "index": 1, "add": True},
                                        {"cell": {"row": "Bedroom", "column": "min_area", "apartment": "all", "value": "14"}}])
    x = CP.line_of(CP.files_of(p, t), EX.AREA)
    assert x["ticked"] and x["bold"][1] == "42.5 m²" and row_of(t, "type-bedroom")[7] == "14"
    assert EX.AREA not in criteria(p)


def test_the_groups_of_a_document_criteria_with_a_count_the_mix_without(design):
    p = design["p"]
    doc = RG.changes_of(RG.get(BAV), "criteria")
    # the full set is more cards than an agent's own file may hold: only the studio's own group is taken that long
    assert CC.offer(p, doc)[2] == ["at most 8 changes in one file (each is a card the architect presses)"]
    cards, groups, probs = CC.offer(p, doc, None, CC.MAX_HELD)
    assert probs == [] and [c["do"] for c in cards] == ["room_type"] * 9 + ["criterion"] * 7
    assert len(groups) == 1 and groups[0]["kind"] == "criteria" and groups[0]["members"] == list(range(16))
    by = {c["card"]["name"]: c["card"]["count"] for c in cards}
    assert by["Apartment living area"]["after"] == 1            # the three-room plan of 74.3 m² alone lies in its band
    assert by["No walk-through bedrooms"]["after"] == 4 and by["Bathrooms off the hall"]["after"] == 4
    assert by["Loggia, number in every apartment"]["no_longer"] == ["F1-04", "F1-05", "F1-06"]      # the four-room plan alone has a loggia
    assert by["WC, number in 4 room apartments"]["no_longer"] == ["F1-07"]
    # a zone type newly allowed asks for a new measurement of every interior: the card and the group say so, they
    # never count an interior as complying or failing that was not measured under the new list
    for c in (by["Storage room, may be drawn"], groups[0]["count"]):
        assert c["interiors"] == 4 and c["unknown"] == 4 and (c["before"], c["after"]) == (4, None), c
    assert by["Storage room, may be drawn"]["words"] == (
        "Interiors in use: 4 of 4 comply now. What they would after this change is counted by the next run: the change asks for "
        "a new measurement of every interior.")
    assert groups[0]["count"]["words"].startswith("Interiors in use: 4 of 4 comply now. What they would after all 16 changes is counted by the next run")
    cards, groups, probs = CC.offer(p, RG.changes_of(RG.get(BAV), "mix"))
    assert probs == [] and [c["type"] for c in cards] == ["1r", "2r", "3r", "4r", "5r"]
    assert groups == [{"title": BAV_NAME, "kind": "mix", "members": [0, 1, 2, 3, 4], "count": None}]
    assert CC.group_of(dict(groups[0], verified=True), [7, 8, 9, 10, 11]) == {
        "type": "change_group", "id": 7, "kind": "mix", "title": BAV_NAME, "cards": [7, 8, 9, 10, 11], "count": None, "verified": True}


# ---------------------------------------------------------------------------------------------- the registry --

def test_the_ranges_a_set_puts_into_the_mix_are_one_key_with_both_variants_as_data(env, monkeypatch):
    """2026-12-19: `mix_ranges` of the Bavarian set holds the ranges of today and the gapless ones; `use` decides which
    the mix cards carry (today's, so nothing changes until the key is flipped); only the gapless one asks the page to
    hand the engine narrower ranges (web `building/mixRanges.ts`, which reads this file)."""
    p = env["p"]
    today = {"1r": [38, 40, 42], "2r": [54, 56, 58], "3r": [70, 73, 75], "4r": [84, 87, 89], "5r": [98, 102, 105]}
    gapless = {"1r": [35, 40, 42], "2r": [42, 56, 58], "3r": [58, 73, 75], "4r": [75, 87, 89], "5r": [89, 102, 105]}
    areas = lambda d: {c["type"]: [c["min"], c["target"], c["max"]] for c in d["cards"]["mix"]}   # noqa: E731
    bav = RG.get(BAV)
    mr = bav["mix_ranges"]
    assert mr["use"] == "as_today" and list(mr["variants"]) == ["as_today", "gapless"]
    assert mr["variants"]["as_today"] == {"engine_inside": False, "ranges": today}
    assert mr["variants"]["gapless"] == {"engine_inside": True, "ranges": gapless}
    assert "only maxima of living area" in mr["note"] and "one minimum" in mr["note"] and "the studio's choice" in mr["note"]
    assert RG.mix_variant(bav) == ("as_today", mr["variants"]["as_today"]) and RG.mix_variant(bav, "gapless")[1]["ranges"] == gapless
    assert areas(bav) == today
    # the file itself holds the areas once, in the variants: the cards get them when the registry is read
    raw = json.loads(Path(RG.__file__).with_name("regulations.json").read_text(encoding="utf-8"))["documents"]
    assert all("min" not in c and "max" not in c for c in raw[0]["cards"]["mix"])
    assert RG.mix_variant(RG.get(BER)) is None and len(areas(RG.get(BER))) == 5      # a set without variants: as written
    # each gapless range begins where the type below ends, and keeps the maximum and the target of today
    names = list(gapless)
    assert all(gapless[a][2] == gapless[b][0] for a, b in zip(names, names[1:]))
    assert all(gapless[n][1:] == today[n][1:] for n in names)

    # the key flipped: the same five cards carry the gapless areas, and a project on the standard mix takes them
    read = Path.read_text

    def flipped(self, *a, **k):
        text = read(self, *a, **k)
        if self.name != "regulations.json":
            return text
        doc = json.loads(text)
        doc["documents"][0]["mix_ranges"]["use"] = USE[0]
        return json.dumps(doc)
    USE = ["gapless"]
    monkeypatch.setattr(Path, "read_text", flipped)
    bav2 = RG.get(BAV)
    assert areas(bav2) == gapless and [c["source"] for c in bav2["cards"]["mix"]] == [c["source"] for c in bav["cards"]["mix"]]
    cards, probs = CC.check(p, RG.changes_of(bav2, "mix"), None, CC.MAX_HELD)
    assert probs == [] and [(c["type"], c["min"], c["target"], c["max"]) for c in cards] == [(n, *gapless[n]) for n in names]
    assert len(bav2["cards"]["criteria"]) == len(bav["cards"]["criteria"])
    USE[0] = "wide"
    with pytest.raises(RG.RegulationError, match="names the variant 'wide', which it does not hold \\(held: as_today, gapless\\)"):
        RG.registry()


def test_the_registry_is_complete_and_names_only_what_the_studio_has(env):
    p = env["p"]
    docs = RG.registry()
    assert [d["id"] for d in docs] == [BAV, BER]
    lines = {x["id"] for x in CP.files_of(p)["criteria"] if x.get("id")} | set(EX.ids())
    for d in docs:
        for k in ("title", "short", "issuer", "gazette", "date", "notice", "source", "scope", "mix_note"):
            assert isinstance(d[k], str) and d[k], (d["id"], k)
        assert d["source"].startswith("https://") and len(d["file"]["sha256"]) == 64 and d["file"]["bytes"] > 0
        assert d["validity"]["words"]
        assert len({r["rule"] for r in d["rules"]}) == len(d["rules"])
        for r in d["rules"]:
            assert r["force"] in RG.FORCE_WORDS and r["status"] in RG.STATUS_WORDS, r
            assert 0 < len(r["words"]) <= 200 - len("Binding: "), r["rule"]
            if r["criterion"] is None:
                assert r["status"] in ("not_checked", "not_available") and r["why"].startswith(RG.STATUS_WORDS[r["status"]]), r
            else:
                assert r["criterion"] in lines and r["status"] in ("applied", "check_off"), r
                assert (r["status"] == "check_off") == EX.known(r["criterion"]), r
        # every card is taken by a project on the standard criteria and mix
        for part in RG.PARTS:
            doc = RG.changes_of(d, part)
            assert len(doc["changes"]) <= CC.MAX_HELD
            cards, probs = CC.check(p, doc, None, CC.MAX_HELD)
            assert probs == [] and len(cards) == len(d["cards"][part]), (d["id"], part, probs)
            assert all(c["card"]["source"]["rule"] in {r["rule"] for r in d["rules"]} for c in cards)
        # the comply file of the document is taken too
        rep, probs = CP.report(p, RG.comply_of(d))
        assert probs == [] and len(rep["rules"]) == len(d["rules"])
    bav = RG.get(BAV)
    assert RG.get("Munich")["id"] == BAV and RG.get("the Munich regulations")["id"] == BAV and RG.get("Bavaria")["id"] == BAV and RG.get("bavarian social housing")["id"] == BAV and RG.get("berlin")["id"] == BER
    with pytest.raises(RG.RegulationError, match="no regulation 'hamburg' is held; held: bavaria-wfb-2023, berlin-wfb-2026"):
        RG.get("hamburg")
    # the rules decided for the demonstration: applied, a check that is off, not checked yet, not available
    st = {r["rule"]: (r["force"], r["status"]) for r in bav["rules"]}
    assert st == {"7.1": ("binding", "check_off"), "12.2": ("binding", "check_off"), "12.3 (1)": ("should", "applied"),
                  "12.3 (3), bedrooms": ("should", "applied"), "12.3 (3), bathrooms": ("should", "check_off"),
                  "12.3 (4)": ("should", "not_checked"), "12.4": ("binding", "not_checked"),
                  "12.5": ("should", "applied"), "12.6": ("should", "applied"), "12.8": ("should", "applied"),
                  "12.9": ("should", "applied")}
    # the full set (2026-12-18): the loggia and the storage room are rows of the table, each with a rule of its own on
    # the programme line; only what truly has no check stays unchecked
    by = {r["rule"]: r for r in bav["rules"]}
    assert by["12.6"]["zone"] == "Loggia" and by["12.9"]["zone"] == "Storage room" and by["12.9"]["also_on"] == ["storage-room-entry"]
    assert [r["rule"] for r in bav["rules"] if r["criterion"] is None] == ["12.3 (4)", "12.4"]
    assert len(bav["cards"]["criteria"]) == 16 and [m["type"] for m in bav["cards"]["mix"]] == ["1r", "2r", "3r", "4r", "5r"]
    # 2026-12-24: they end before the fair, and it is said with what follows them
    assert bav["validity"]["until"] == "2026-12-31" and bav["validity"]["extension"] == {
        "until": "2026-12-31", "notice": "2025-12-01", "gazette": "BayMBl. 2025 Nr. 566", "held": False}
    assert bav["validity"]["successor"]["from"] == "2027-01-01" and bav["validity"]["successor"]["gazette"] == "BayMBl. 2026 Nr. 434"
    assert bav["validity"]["words"].startswith("Valid until 31 December 2026. From 1 January 2027 a new programme applies in Bavaria")
    # our own words, not the gazette's, and nothing of a machine
    raw = Path(RG.__file__).with_name("regulations.json").read_text(encoding="utf-8")
    for german in ("mindestens", "höchstens", "sollen", "Wohnfläche"):
        assert german not in raw, german
    assert "—" not in raw and "Users" not in raw and ":\\" not in raw and "local/" not in raw


def test_where_the_rules_come_from_is_said_as_it_is(env):
    d = RG.get(BAV)
    assert RG.folder() == (env["tmp"] / "regulations").resolve()
    # no file on this machine
    f = RG.folder() / "bavaria_wfb_2023" / "baymbl-2023-206.pdf"
    assert RG.held_file(d) == {"path": f, "there": False, "same": False}
    assert RG.held_words(d) == ("I use the rules the studio holds for Wohnraumförderungsbestimmungen 2023 (WFB 2023) (BayMBl. 2023 Nr. 206, "
                                "gazette of 3 May 2023); the PDF itself is not on this machine. Nothing was fetched from the internet.")
    # another file under the held one's name
    f.parent.mkdir(parents=True)
    f.write_bytes(b"%PDF-1.4 something else")
    assert RG.held_file(d)["there"] and not RG.held_file(d)["same"] and "is not the file they were read from" in RG.held_words(d)
    # the held file itself (the registry's hash set to the test's file)
    mine = json.loads(json.dumps(RG.registry()))
    mine[0]["file"]["sha256"] = hashlib.sha256(f.read_bytes()).hexdigest()
    env["mp"].setattr(RG, "registry", lambda: mine)
    assert RG.held_words(RG.get(BAV)) == ("I use the copy the studio holds: Wohnraumförderungsbestimmungen 2023 (WFB 2023), BayMBl. 2023 Nr. 206, "
                                         "gazette of 3 May 2023. Nothing was fetched from the internet.")
    assert "bavaria-wfb-2023" in RG.list_text() and "PDF held" in RG.list_text() and "PDF not on this machine" in RG.list_text()
    # without the environment name: the hub's folder of documents that are never committed
    env["mp"].delenv(RG.ENV)
    assert RG.folder().parts[-3:] == ("local", "demo", "regulations")
    # the desk tool is told the server's folder, whatever the agent's environment holds
    DK.install(env["p"])
    assert json.loads((env["p"] / "desk-tools" / "settings.json").read_text(encoding="utf-8"))["regulations"] == str(RG.folder())
    assert 'env["STC_STUDIO_REGULATIONS"] = S["regulations"]' in DK.WRAPPER


def test_an_upload_is_told_by_its_bytes_or_by_its_title_and_dates(env):
    p = env["p"]
    d = RG.get(BAV)
    assert RG.match_upload({"sha256": d["file"]["sha256"].upper()}) == (d, "the same file, byte for byte")
    text = "Bayerisches Ministerialblatt\nBayMBl. 2023 Nr. 206   3. Mai 2023\nWohnraumförderungsbestimmungen 2023\n(WFB 2023)\nvom 13. April 2023"
    got, how = RG.match_upload({"sha256": "0" * 64}, text)
    assert got["id"] == BAV and "title, gazette and date" in how
    assert RG.match_upload({"sha256": "0" * 64}, "Wohnraumförderungsbestimmungen 2023, a summary for tenants") == (None, None)
    assert RG.match_upload({}, None) == (None, None)
    # through the uploads of a project
    u = UP.add(p, "wfb.txt", base64.b64encode(text.encode("utf-8")).decode("ascii"))
    assert UP.wait(p, u["id"])["status"] == "ready"
    assert RG.upload_of(p, u["id"])[1]["id"] == BAV
    other = UP.add(p, "house rules.txt", base64.b64encode(b"Quiet after ten. Bicycles in the yard.").decode("ascii"))
    UP.wait(p, other["id"])
    assert RG.upload_of(p, other["id"])[1] is None
    with pytest.raises(RG.RegulationError):
        RG.upload_of(p, "U99")


def summary_text(lang: str, change=None) -> str:
    """Our own summary of the Bavarian rules as a PDF's text comes out: the mark, the gazette, each rule cut into lines."""
    from stc import text as TX
    d = RG.get(BAV)
    de = TX.own("de")
    rules = [r["words"] if lang == "en" else de[RG.words_codes(r["words"])[0]["code"]] for r in d["rules"]]
    if change:
        rules = [r.replace(*change) for r in rules]
    mark = d["summary"]["marks"][0 if lang == "en" else 1]
    head = f"{mark}\nWohnraumförderungsbestimmungen 2023 (WFB 2023) vom 13. April 2023, BayMBl. 2023 Nr. 206\n"
    return head + "\n".join(r.replace(" and ", "\nand ").replace(" und ", " \nund ") for r in rules)


@pytest.mark.parametrize("lang", ["en", "de"])
def test_our_own_summary_is_known_while_every_rule_stands_in_it(design, capsys, lang):
    p = design["p"]
    got, how = RG.match_upload({"sha256": "0" * 64}, summary_text(lang))
    assert got["id"] == BAV and how == RG.SUMMARY
    # one number changed: not the held rules any more, although its title, gazette and date stand in it
    other = summary_text(lang, ("14 m²", "16 m²"))
    assert RG.match_upload({"sha256": "0" * 64}, other) == (None, None)
    assert RG.not_in_summary(other)[1] == ["12.3 (1)"] and RG.not_in_summary(summary_text(lang)) is None and RG.not_in_summary("House rules") is None
    c = UP.add(p, "changed.txt", base64.b64encode(other.encode("utf-8")).decode("ascii"))
    UP.wait(p, c["id"])
    assert DK.regulation(p, c["id"], "propose") == 0
    out = capsys.readouterr().out
    assert "is NOT a document the studio holds" in out and "read differently in it: 12.3 (1)" in out and "16 m²" in out      # its own text
    assert f'SAY TO THE ARCHITECT: "{RG.OWN_READING}"' in out and "CARD:" not in out
    u = UP.add(p, "rules.txt", base64.b64encode(summary_text(lang).encode("utf-8")).decode("ascii"))
    UP.wait(p, u["id"])
    assert DK.regulation(p, u["id"], "propose") == 0
    out = capsys.readouterr().out
    assert "SAY TO THE ARCHITECT: \"I read your document: it is SpatialTimber's own summary of the Wohnraumförderungsbestimmungen 2023 (WFB 2023) (BayMBl. 2023 Nr. 206). Its 11 rules" in out
    # what it says is so: the document's text comes with the answer, to report from and to compare
    assert "THE DOCUMENT (the whole text of " in out and RG.get(BAV)["summary"]["marks"][0 if lang == "en" else 1] in out and "name every difference" in out
    assert "I use the copy" not in out and "Validity: Valid until 31 December 2026." in out and "21 card(s) under your reply" in out
    # asked for by its id after that: still the document the architect attached
    assert DK.regulation(p, BAV, "propose") == 0
    out = capsys.readouterr().out
    assert "THE DOCUMENT (" in out and "it is SpatialTimber's own summary" in out and "I use the" not in out and "Alle übernehmen" in out
    assert UP.add(p, "again.txt", base64.b64encode(summary_text(lang).encode("utf-8")).decode("ascii"))["id"] == u["id"]      # attached twice: the same upload


def test_a_long_document_gives_the_pages_its_rules_stand_on(design, capsys):
    p, d = design["p"], RG.get(BAV)
    pages = [f"## Page {n}\n{'filler ' * 400}rule text of page {n}" for n in range(1, 13)]
    text = "Wohnraumförderungsbestimmungen 2023 vom 13. April 2023, BayMBl. 2023 Nr. 206\n" + "\n".join(pages)
    u = UP.add(p, "gazette.txt", base64.b64encode(text.encode("utf-8")).decode("ascii"))
    UP.wait(p, u["id"])
    assert d["file"]["pages"] == [5, 7, 8]
    got = RG.document_text(p, u["id"], d)
    assert all(f"rule text of page {n}\n" in got for n in (5, 7, 8)) and "rule text of page 6" not in got and "pages 5, 7, 8 of" in got
    assert "rule text of page 12" not in RG.document_text(p, u["id"]) and "the rest is in view/uploads/" in RG.document_text(p, u["id"])
    assert DK.regulation(p, u["id"], "propose") == 0
    out = capsys.readouterr().out
    assert "in the official text you attached" in out and "rule text of page 7" in out and "21 card(s) under your reply" in out


def test_the_desk_verb(design, capsys):
    p = design["p"]
    assert DK.regulation(p, None, None) == 0
    out = capsys.readouterr().out
    assert BAV in out and BER in out and "Nothing is fetched from the internet." in out
    assert DK.regulation(p, "bavaria", None) == 0
    out = capsys.readouterr().out
    assert "SAY TO THE ARCHITECT: \"I use the rules the studio holds for Wohnraumförderungsbestimmungen 2023" in out and "Nothing was fetched from the internet." in out
    assert "- 12.4 [binding; not checked yet]" in out and "- 12.3 (4) [should; not checked yet]" in out
    assert "- 12.6 [should; applied] Every apartment has its own balcony, loggia or terrace" in out and "- 12.9 [should; applied]" in out
    assert "- 12.3 (3), bathrooms [should; check exists but off]" in out and "Line sanitary-rooms-off-the-hall (the project does not hold this line yet)." in out
    assert "Cards the studio proposes: 16 criteria cards and 5 apartment mix cards" in out
    assert "- 7.1 [binding; check exists but off]" in out and "Line no-walk-through-bedroom (the project does not hold this line yet)." in out
    assert "- 12.8 [should; applied]" in out and "Validity: Valid until 31 December 2026. From 1 January 2027" in out
    assert not list(DK.outbox_dir(p).glob("*.json"))            # looking writes nothing
    assert DK.regulation(p, "hamburg", None) == 2 and "REFUSED: no regulation 'hamburg' is held" in capsys.readouterr().out
    # propose: two outbox files that only name the document and the part
    assert DK.regulation(p, BAV, "propose") == 0
    out = capsys.readouterr().out
    assert "CARD: Bedroom, minimum area: 9.04 m² -> 14 m² (rule 12.3 (1))" in out and "CARD: Apartment living area: off -> on (rule 12.2)" in out
    assert "CARD: Loggia, number in every apartment: any -> 1 (rule 12.6)" in out and "CARD: Storage room, may be drawn: no -> yes (rule 12.9)" in out
    assert "CARD: Bathrooms off the hall: off -> on (rule 12.3 (3), bathrooms)" in out
    assert "GROUP of 16 criteria cards with Apply all. Interiors in use: 4 of 4 comply now. What they would after all 16 changes is counted by the next run" in out
    assert "CARD: Loggia entered from the living room: on -> off (rule 12.6)" in out and "CARD: Loggia off the living room or studio: off -> on (rule 12.6)" in out
    assert "CARD: 1 room apartments, area (min / target / max): 27 / 33 / 40 m² -> 38 / 40 / 42 m² (rule 12.2)" in out and "GROUP of 5 apartment mix cards" in out
    assert "CARD: Largest loggia: off -> on (rule 12.6)" in out
    assert "21 card(s) under your reply" in out and "NOTHING is changed until the architect presses Apply" in out
    files = sorted(DK.outbox_dir(p).glob("change-*.json"))
    assert [json.loads(f.read_text(encoding="utf-8")) for f in files] == [{"regulation": BAV, "part": "criteria"}, {"regulation": BAV, "part": "mix"}]
    # comply: the table printed, one file that names the document
    assert DK.regulation(p, BAV, "comply") == 0
    out = capsys.readouterr().out
    assert "rule 12.4: NO CHECK in the studio (not checked yet: the studio has no check of DIN 18040-2" in out
    assert "marked as the studio's checked rules" in out
    assert [json.loads(f.read_text(encoding="utf-8")) for f in DK.outbox_dir(p).glob("comply-*.json")] == [{"regulation": BAV}]
    # an upload the studio does not hold: said, and left to the agent's own reading
    u = UP.add(p, "house rules.txt", base64.b64encode(b"Quiet after ten.").decode("ascii"))
    UP.wait(p, u["id"])
    assert DK.regulation(p, u["id"], "propose") == 0
    out = capsys.readouterr().out
    assert "is NOT a document the studio holds" in out and "not verified by the studio" in out
    assert len(list(DK.outbox_dir(p).glob("change-*.json"))) == 2
    assert "regulation [<id> | U<n>] [propose | comply]" in DK.__doc__ and "| regulation [<id> | U<n>] [propose | comply]" in DK.WRAPPER
    rules = CH.RULES.read_text(encoding="utf-8")
    assert "## A regulation the studio holds" in rules and "regulation <id> propose" in rules and "regulation <id> comply" in rules
    assert "`room_type`" in rules and "`mix_area`" in rules and "—" not in rules
    # "comply with the regulations": the whole set, step 1 (the mix's areas) and step 2 (the criteria), then the run
    part = rules[rules.index("## A regulation the studio holds"):rules.index("## Changes to the studio itself")]
    assert "comply with the regulations" in part and "Apply all on both groups, then the run card" in part and '{"do": "run", "steps": "due"}' in part
    assert "change step 1 (Floor)" in part and "change step 2 (Apartments)" in part and "a loggia and a storage room in every apartment" in part
    assert "applied in Munich until 31 December 2026, never the current ones" in part
    assert "Never offer a part of the set" in part and "the loggia and the storage room among them" not in rules
    assert len(rules.encode("utf-8")) < 39500           # the rules go into every prompt: additions stay short (raised from 39000 when the language line and the regulation paragraph met)


def test_the_turn_marks_as_verified_only_what_the_registry_built(design):
    p = design["p"]
    t, st = {"state": "done", "cards": []}, {}
    # whatever stands beside the name of the regulation, the registry's changes are taken
    assert CH._take_change(p, {"regulation": BAV, "part": "criteria", "changes": [{"do": "run", "from": "floor"}]}, t, st) == []
    assert CH._take_change(p, {"regulation": BAV, "part": "mix"}, t, st) == []
    groups = [c for c in t["cards"] if c["type"] == "change_group"]
    cards = [c for c in t["cards"] if c["type"] == "change"]
    assert [(g["kind"], g["verified"], len(g["cards"])) for g in groups] == [("criteria", True, 16), ("mix", True, 5)]
    assert [c["command"]["do"] for c in cards] == ["room_type"] * 9 + ["criterion"] * 7 + ["mix_area"] * 5 and st["change_seq"] == 21
    assert all(c["group"] == groups[0]["id"] for c in cards[:16]) and all(c["group"] == groups[1]["id"] for c in cards[16:])
    assert cards[15]["command"] == {"do": "criterion", "id": EX.LOGGIA_MAX, "on": True, "add": True}
    assert cards[6]["command"] == {"do": "room_type", "row": "storage-room", "column": "allowed", "apartment": "all", "value": "[x]"}
    assert cards[9]["command"] == {"do": "criterion", "id": "storage-room-entry", "on": True}
    assert cards[10]["command"] == {"do": "criterion", "id": EX.AREA, "on": True, "add": True}
    assert cards[12]["command"] == {"do": "criterion", "id": EX.SANI, "on": True, "add": True}
    # an agent's own file stays at eight cards, whatever it claims to be
    assert CH._take_change(p, dict(RG.changes_of(RG.get(BAV), "criteria"), verified=True), {"state": "done", "cards": []}, {}) == [
        "at most 8 changes in one file (each is a card the architect presses)"]
    assert CH._take_change(p, {"regulation": "hamburg", "part": "mix"}, t, st) == ["no regulation 'hamburg' is held; held: bavaria-wfb-2023, berlin-wfb-2026"]
    assert CH._take_change(p, {"regulation": BAV, "part": "all"}, t, st) == ["part must be one of criteria, mix"]
    # the agent's own reading of a document: the same cards, not verified, whatever its file claims
    t2 = {"state": "done", "cards": []}
    own = RG.changes_of(RG.get(BAV), "criteria")
    assert CH._take_change(p, dict(own, changes=own["changes"][:8], verified=True), t2, st) == []
    assert [g["verified"] for g in t2["cards"] if g["type"] == "change_group"] == [False]
    # the table
    assert CH._take_comply(p, {"regulation": BAV, "rules": [{"rule": "1", "source": "x", "criterion": None, "why": "y"}]}, t, st) == []
    table = t["cards"][-1]
    assert table["type"] == "compliance" and table["verified"] is True and len(table["rules"]) == 11 and table["document"] == BAV_NAME
    assert CH._take_comply(p, dict(RG.comply_of(RG.get(BAV)), verified=True), t2, st) == []
    assert t2["cards"][-1]["verified"] is False
    # once the cards are applied there is nothing left to offer for that part
    for c in cards[:16]:
        cmd = c["command"]
        if cmd["do"] == "room_type":
            assert cell(p, cmd)[0] == 200, cmd
        else:
            ok("brief_edit", {"folder": str(p), "op": "tick", "file": "criteria", "id": cmd["id"], "ticked": cmd["on"], "add": bool(cmd.get("add"))})
    # the project's zone list is now the regulation's: a loggia of 3.75 m², a storage room of 1 m² off the hall
    zl = {t["name"]: t for t in CO.project_zones(CP.files_of(p))["types"] if t["ticked"]}
    assert sorted(zl) == ["Loggia", "Storage room"] and zl["Loggia"]["min_area_m2"] == 3.75 and zl["Storage room"]["min_area_m2"] == 1.0
    assert zl["Loggia"]["entry"] == ["Living room", "Studio"]       # the standard's line is off, the set's line names both
    assert row_of(criteria(p), "loggia")[2:7] == ["1"] * 5 and row_of(criteria(p), "storage-room")[1:7] == ["[x]"] + ["1"] * 5
    assert CH._take_change(p, {"regulation": BAV, "part": "criteria"}, {"state": "done", "cards": []}, st) == [
        "the project holds every criteria value of WFB 2023 (Bavaria) already: there is no card to offer"]
    # Berlin's own numbers on the line the Bavarian card added: only what differs is offered
    doc = RG.changes_of(RG.get(BER), "criteria", p)
    assert [(c["id"], c.get("value")) for c in doc["changes"]] == [(EX.AREA, v) for v in ("42.5", "56.5", "72.5", "84.5", "95.5")]


def test_the_measured_plans_under_the_bavarian_rules(design):
    p = design["p"]
    rep, probs = CP.report(p, RG.comply_of(RG.get(BAV)))
    assert probs == []
    by = {r["rule"]: r for r in rep["rules"]}
    assert rep["unmapped"] == 2 and rep["all"]["rules"] == 9
    assert [r for r in by if not by[r]["checkable"]] == ["12.3 (4)", "12.4"]
    assert by["12.4"]["source"].startswith("Binding: ") and by["12.9"]["source"].startswith("Should: ")
    # the living area: the three-room plan passes, the one-room plans are 0.08 m² short, the four-room plan is too large
    area = by["12.2"]
    assert (area["pass"], area["fail"]) == (1, 3) and area["limit"] == "35 m², 40 m², 55 m², 75 m², 90 m², 105 m²" and area["differs"]
    words = {f["apartment"]: f["words"] for f in area["failing"]}
    assert words == {"F1-05": "living area 34.92 m² is below 35 m²", "F1-06": "living area 34.92 m² is below 35 m²",
                     "F1-07": "living area 102.9 m² (the loggia's 7.0312 m² counted with half) is above 93.52 m² for 4 rooms "
                              "(90 m² and the loggia's counted 3.52 m²)"}
    assert (by["7.1"]["pass"], by["7.1"]["fail"]) == (4, 0) and by["7.1"]["project"] == {"on": False, "value": None}
    assert by["12.3 (1)"]["limit"] == "Bedroom, minimum area 14 m²; Children's room, minimum area 10 m²"
    assert by["12.8"]["limit"] == "WC, number in 4 room apartments 1; WC, number in 5 room apartments 1"
    assert [(f["apartment"], f["words"]) for f in by["12.8"]["failing"]] == [("F1-07", "R1: fail: a WC is missing (the table Room types in a 4-room apartment)")]
    assert (by["12.3 (3), bathrooms"]["pass"], by["12.3 (3), bathrooms"]["fail"], by["12.3 (3), bathrooms"]["limit"]) == (4, 0, "2")
    # the loggia and the storage room: each a rule of its own on the room programme's line, named by its row, with the
    # row's cells as its limit; the line's other rule (the second WC) does not fail for them
    lg, sr = by["12.6"], by["12.9"]
    assert lg["criterion"] == sr["criterion"] == by["12.8"]["criterion"] == "programme-rooms"
    assert (lg["name"], lg["zone"]) == ("Loggia", {"id": "loggia", "name": "Loggia"}) and (sr["name"], sr["zone"]) == ("Storage room", {"id": "storage-room", "name": "Storage room"})
    assert lg["limit"] == "Loggia, number in every apartment 1; Loggia, minimum area 3.75 m²" and lg["differs"]
    assert lg["project"] == {"on": True, "value": "Loggia, number in every apartment any; Loggia, minimum area 6 m²"}
    assert (lg["pass"], lg["fail"], lg["unknown"]) == (1, 3, 0)
    assert {f["apartment"]: f["words"] for f in lg["failing"]} == {
        "F1-04": "0 loggia zone(s) where the table asks for 1 in a 3-room apartment",
        "F1-05": "0 loggia zone(s) where the table asks for 1 in a 1-room apartment",
        "F1-06": "0 loggia zone(s) where the table asks for 1 in a 1-room apartment"}
    assert sr["limit"] == "Storage room, may be drawn yes; Storage room, number in every apartment 1; Storage room, minimum area 1 m²"
    # no interior was measured with storage rooms allowed; a plan that draws none fails the row by its legend
    assert (sr["pass"], sr["fail"], sr["unknown"]) == (0, 4, 0) and {f["words"] for f in sr["failing"]} == {"the plan has no storage room"}
    assert rep["all"]["pass"] + rep["all"]["fail"] == 4 and rep["all"]["fail"] == 4 and rep["all"]["locked"] == []
    assert {f["apartment"]: f["rules"] for f in rep["all"]["failing"]} == {
        "F1-04": ["12.6", "12.9"], "F1-05": ["12.2", "12.6", "12.9"], "F1-06": ["12.2", "12.6", "12.9"], "F1-07": ["12.2", "12.8", "12.9"]}
    # the record as the chat serves it (2026-12-21): every failing apartment's words with their codes beside them, so a
    # German page says them; the record itself is as it was written
    import stc.text as TX
    served = {r["rule"]: r for r in CP.text_codes(rep)["rules"]}
    assert all("words_codes" not in f for r in rep["rules"] for f in r["failing"])
    de = {(rule, f["apartment"]): "; ".join(TX.say(m["code"], m["params"], "de") for m in f["words_codes"])
          for rule in ("12.2", "12.6", "12.8", "12.9") for f in served[rule]["failing"]}
    assert de[("12.2", "F1-05")] == "Wohnfläche 34,92 m², Mindestwert 35 m²"
    assert de[("12.2", "F1-07")] == ("Wohnfläche 102,9 m² (Loggia mit 7,0312 m² zur Hälfte angerechnet), Höchstwert 93,52 m² für 4 Zimmer "
                                     "(90 m² und 3,52 m² angerechnete Loggiafläche)")
    assert de[("12.8", "F1-07")] == "WC fehlt (Tabelle Raumtypen, 4-Zimmer-Wohnung)"
    assert de[("12.6", "F1-04")] == "Loggia: 0 vorhanden, die Tabelle verlangt 1 (3-Zimmer-Wohnung)"
    assert {de[("12.9", a)] for a in ("F1-04", "F1-05", "F1-06", "F1-07")} == {"Grundriss ohne Abstellraum"}
    # the always-on marks of the same plans under the project's own criteria: each reason with its words' codes
    for f in CP.failing_in_use(p).values():
        assert all(isinstance(x["words_codes"], list) and bool(x["words"]) == bool(x["words_codes"]) for x in f["reasons"])
    text = CP.text_of(rep)
    assert 'rule 12.6 -> programme-rooms "Loggia", checked at Loggia, number in every apartment 1; Loggia, minimum area 3.75 m²' in text
    assert "All 9 checked rules together: 0 of 4 interiors pass every one, 4 fail at least one." in text
    # with Berlin's ceilings the three-room plan is too large too (74.3 against 72.5)
    rep, probs = CP.report(p, RG.comply_of(RG.get(BER)))
    area = next(r for r in rep["rules"] if r["rule"] == "2.4 (2)")
    assert probs == [] and {f["apartment"] for f in area["failing"]} == {"F1-04", "F1-05", "F1-06", "F1-07"}
    # a rule gives one number, every number of its line, or cells of the table the line reads
    for extra, why in (({"values": ["35", "40"]}, "values must give the line's 6 number"), ({"values": ["35"] * 6, "value": "3"}, "not several"),
                       ({"cells": [{"row": "WC", "column": "count", "apartment": "4r", "value": "1"}]}, "does not read the table Room types"),
                       ({"zone": "Loggia"}, "zone must name a zone row of the table Room types that the line reads"),
                       ({"also_on": ["no-such-line"]}, "also_on must list other lines of brief/criteria.md by their ids"),
                       ({"also_on": [EX.AREA]}, "also_on must list other lines"), ({"also_on": "loggia-entry"}, "also_on must list other lines")):
        _rep, probs = CP.report(p, {"document": "x", "rules": [dict({"rule": "1", "source": "s", "criterion": EX.AREA}, **extra)]})
        assert probs and why in probs[0], probs
    # a zone the table does not have; two rules on one line are one too many unless each names another zone row
    prog = {"source": "s", "criterion": "programme-rooms"}
    _rep, probs = CP.report(p, {"document": "x", "rules": [dict(prog, rule="1", zone="Sauna")]})
    assert probs and "zone must name a zone row" in probs[0] and "'Sauna'" in probs[0]
    _rep, probs = CP.report(p, {"document": "x", "rules": [dict(prog, rule="1", zone="Loggia"), dict(prog, rule="2", zone="loggia")]})
    assert probs == ["rule 2: the line 'programme-rooms' is named by two rules; one rule per line (name the stricter one)"]
    rep2, probs = CP.report(p, {"document": "x", "rules": [dict(prog, rule="1", zone="Loggia"), dict(prog, rule="2", zone="Storage room"), dict(prog, rule="3")]})
    assert probs == [] and [r["name"] for r in rep2["rules"]] == ["Loggia", "Storage room", "Rooms of the apartment type"]
    # the lines a zone rule also switches on count as a difference while one of them is off (the storage room's entry line)
    off = {"rule": "1", "source": "s", "criterion": "programme-rooms", "zone": "Loggia", "also_on": ["loggia-entry", "loggia-on-facade"]}
    rep3, probs = CP.report(p, {"document": "x", "rules": [off, dict(off, rule="2", zone="Storage room", also_on=["storage-room-entry"])]})
    assert probs == [] and [r["differs"] for r in rep3["rules"]] == [False, True]


def test_a_zone_rows_verdict_is_read_from_the_checks_own_words():
    lg, sr = {"id": "loggia", "name": "Loggia"}, {"id": "storage-room", "name": "Storage room"}
    prog = "programme-rooms"
    count = ("R1: pass; zones: 0 loggia zone(s) where the table asks for 1 in a 2-room apartment; 2 storage room zone(s) where the table "
             "asks for 1 in a 2-room apartment (the table Room types)")
    v = {"outcome": "fails", "failed": [{"id": prog, "why": count}, {"id": "loggia", "why": "Loggia 'g': not met (area 3.52 m² is below 3.75 m²)"},
                                        {"id": "min-room-area", "why": "R2: fail"}]}
    assert CP.zone_verdict(prog, lg, v) == {"state": "fail", "rooms": [], "words": (
        "0 loggia zone(s) where the table asks for 1 in a 2-room apartment; Loggia 'g': area 3.52 m² is below 3.75 m²")}
    assert CP.zone_verdict(prog, sr, v)["words"] == "2 storage room zone(s) where the table asks for 1 in a 2-room apartment"
    assert CP.zone_verdict(prog, sr, {"outcome": "fails", "failed": [{"id": "min-room-area", "why": "R2: fail"}]}) == {"state": "pass", "words": None, "rooms": []}
    assert CP.zone_verdict(prog, lg, {"outcome": "complies", "failed": []})["state"] == "pass"
    assert CP.zone_verdict(prog, lg, {"outcome": "unreadable", "reason": "no grid"}) == {
        "state": "unknown", "words": "the check cannot read this interior: no grid", "rooms": []}
    # not measured under the rule's files: a plan that draws no zone of the type fails by its legend, one that draws it is not judged
    assert CP.zone_verdict(prog, sr, None, {"legend": {"l": "Living room", "g": "Loggia"}}) == {"state": "fail", "words": "the plan has no storage room", "rooms": []}
    assert CP.zone_verdict(prog, lg, None, {"legend": {"l": "Living room", "g": "Loggia"}})["state"] == "unknown"
    assert CP.zone_verdict(prog, lg, None)["state"] == "unknown" and CP.zone_verdict(prog, lg, None, {"legend": {}})["state"] == "unknown"
    # the line's other rule (the rooms themselves) leaves the zone rows to their own rules
    fail = {"state": "fail", "words": "R1: fail: a WC is missing (the table Room types in a 4-room apartment)", "rooms": []}
    assert CP.without_zones(fail) is fail
    assert CP.without_zones({"state": "fail", "words": count, "rooms": []}) == {"state": "pass", "words": None, "rooms": []}
    both = CP.without_zones({"state": "fail", "words": "R1: fail: a WC is missing; zones: 0 loggia zone(s) where the table asks for 1 in a 4-room apartment", "rooms": []})
    assert both == {"state": "fail", "words": "R1: fail: a WC is missing", "rooms": []}
    assert CP.without_zones({"state": "pass", "words": None, "rooms": []})["state"] == "pass"


def test_the_criteria_set_stc_keeps_is_what_the_cards_apply_writes(design):
    """2026-12-20: stc judges the archive under the Bavarian set (`stc.archive.criteria_sets`). Its criteria are the
    cards of the registry applied to a criteria text (`regulations.set_criteria_text`): the same text the checked cards
    of the chat write into a project, and, for a project that holds the standard's criteria, the file stc keeps."""
    from stc.archive import criteria_sets as CS
    p = design["p"]
    cards, probs = CC.check(p, RG.changes_of(RG.get(BAV), "criteria"), None, CC.MAX_HELD)
    assert probs == []
    before = CP.criteria_text(p)
    applied = CP.edited(before, [CC._edit_of(c) for c in cards])
    assert applied == RG.set_criteria_text(RG.get(BAV), before) != before
    assert before == (DF.master_dir() / "criteria.md").read_text(encoding="utf-8")       # a new project: the standard's criteria
    assert applied.encode("utf-8") == CS.criteria_path(BAV).read_bytes()
    files = CP.files_of(p, applied)
    t = next(s for s in CS.table() if s["id"] == BAV)
    assert CO.zones_key(CO.zones_in_force(files)) == t["zones_key"] and len(DF.ticked(files, "criteria")) == t["criteria"]


def test_a_plan_with_loggia_and_storage_room_under_the_full_bavarian_set(design, measured):
    """A project that holds every criteria card of the regulation; in use the four fixture plans (measured under the
    standard zone list, none with a storage room) and the plan of a real design job under these criteria (a two-room
    apartment with a loggia and a storage room, `REG_F2-02`), measured here under the project's files."""
    p = design["p"]
    cards, probs = CC.check(p, RG.changes_of(RG.get(BAV), "criteria"), None, CC.MAX_HELD)
    assert probs == []
    (p / "brief" / "criteria.md").write_text(CP.edited(CP.criteria_text(p), [CC._edit_of(c) for c in cards]), encoding="utf-8", newline="")
    files = CP.files_of(p)
    b = json.loads((ZFX / "REG_F2-02.brief.json").read_text(encoding="utf-8"))
    pl = json.loads((ZFX / "REG_F2-02.layout.json").read_text(encoding="utf-8"))
    f = CO.facts_of(b, pl, files)
    v = CO.Judge(files).judge(f)
    # the plan was drawn before the set held a largest loggia (2026-12-18): its loggia of 7.03 m² in two rooms is now
    # the one line it fails; under the set without that line it complies
    assert v["outcome"] == "fails" and v["failed"] == [
        {"id": EX.LOGGIA_MAX, "why": "Largest loggia: not met (Loggia 'g' has 7.03 m², above 5 m² for 2 rooms)"}], v.get("failed")
    before = CP.files_of(p, CP.edited(CP.criteria_text(p), [{"id": EX.LOGGIA_MAX, "on": False}]))
    v0 = CO.Judge(before).judge(CO.facts_of(b, pl, before))
    assert v0["outcome"] == "complies" and v0["failed"] == [], v0.get("failed")
    assert sorted(z["type"] for z in f["zones"]["judged"]) == ["Loggia", "Storage room"]
    assert EX.judge(CP.line_of(files, EX.SANI), f) == {"met": True, "why": "every bathroom and WC is entered from the hall only"}
    area = EX.judge(CP.line_of(files, EX.AREA), f)            # the storage room counts toward the living area, the loggia does not
    assert area["met"] is True and 35 <= area["measured"] <= 55
    old = {id(measured[n][1]): measured[n][2] for n in PLANS}
    rows = [{"apartment": f"F1-0{k}", "floor": 0, "design": f"J1/F1-0{k}/A", "brief": measured[n][0], "plan": measured[n][1], "why": None}
            for k, n in enumerate(PLANS, 4)] + [{"apartment": "F2-02", "floor": 1, "design": "J3/F2-02/A", "brief": b, "plan": pl, "why": None}]
    design["mp"].setattr(CP, "in_use", lambda p, sid=None: {"subdivision": "S1", "building": "B1", "apartments": [dict(r) for r in rows]})
    design["mp"].setattr(C, "stored_facts", lambda p, brief, plan, ik: f if plan is pl else old.get(id(plan)))
    rep, probs = CP.report(p, RG.comply_of(RG.get(BAV)))
    assert probs == []
    by = {r["rule"]: r for r in rep["rules"]}
    # the project holds the set: nothing differs, and the regulation has no card left to offer
    assert [r["rule"] for r in rep["rules"] if r["differs"]] == []
    with pytest.raises(RG.RegulationError, match="holds every criteria value"):
        RG.changes_of(RG.get(BAV), "criteria", p)
    assert by["12.6"]["project"] == {"on": True, "value": "Loggia, number in every apartment 1; Loggia, minimum area 3.75 m²"}
    # the new plan passes every checked rule; the old ones are not measured under the new zone list, and fail the two
    # zone rows by their legends (the four-room plan has a loggia, so its loggia row is not judged)
    assert rep["all"]["pass"] == 1 and "F2-02" not in [x["apartment"] for x in rep["all"]["failing"]] and "F2-02" not in rep["all"]["not_measured"]
    assert all(by[r]["pass"] >= 1 for r in by if by[r]["checkable"]), {r: by[r]["pass"] for r in by}
    assert {x["apartment"]: x["words"] for x in by["12.9"]["failing"]} == {f"F1-0{k}": "the plan has no storage room" for k in (4, 5, 6, 7)}
    assert {x["apartment"]: x["words"] for x in by["12.6"]["failing"]} == {f"F1-0{k}": "the plan has no loggia" for k in (4, 5, 6)}
    assert (by["12.6"]["pass"], by["12.6"]["unknown"], by["12.2"]["pass"], by["12.2"]["unknown"]) == (1, 1, 1, 4)
    assert rep["all"]["fail"] == 4 and rep["all"]["rules"] == 9


def test_a_walk_through_bedroom_fails_the_line_on_a_measured_plan(design, measured):
    """The fixture plans have none; the same facts with a door moved to a bedroom have one."""
    p = design["p"]
    files = CP.files_of(p, CT.check_added(CP.criteria_text(p), EX.WALK, True))
    _b, _pl, facts = measured["J1_F1-04"]
    assert CO.Judge(files).judge(facts)["outcome"] == "complies"
    m = facts["meas"]["m"]
    types = {r["char"]: r["type"] for r in m["rooms"]}
    bed = next(c for c, t in types.items() if t == "Bedroom")
    moved = json.loads(json.dumps(facts))
    doors = moved["meas"]["m"]["apartment"]["plan2"]["doors"]
    d = next(x for x in doors if bed not in x["rooms"] and types[x["room"]] in ("Bathroom", "WC", "Children"))
    d["rooms"] = [bed, d["room"]]
    v = CO.Judge(files).judge(moved)
    assert v["outcome"] == "fails"
    hit = next(x for x in v["failed"] if "walk-through" in x["why"])
    assert hit["why"].startswith("No walk-through bedrooms: not met (") and "reached only through Bedroom" in hit["why"]
    # the line off, or not in the project: not judged
    off = CP.files_of(p, CT.check_added(CP.criteria_text(p), EX.WALK, False))
    assert CO.Judge(off).judge(moved)["outcome"] == "complies" and CO.Judge(CP.files_of(p)).judge(moved)["outcome"] == "complies"


def test_the_table_names_locked_apartments_that_fail_and_why_an_apartment_is_empty(design):
    p = design["p"]
    why = "its interior J1/F1-08/A no longer complies with the criteria (Apartment living area); no interior of this shape in the archive"
    design["mp"].setattr(CP, "locked_of", lambda p, sid: {"F1-05", "F1-08"})
    design["mp"].setattr(CP, "empty_reasons", lambda p, sid: {"F1-08": why})
    rep, probs = CP.report(p, RG.comply_of(RG.get(BAV)))
    assert probs == [] and rep["all"]["locked"] == ["F1-05"]
    assert rep["apartments"]["left_out"] == [{"apartment": "F1-08", "why": f"no interior in use: {why}"}]
    assert "Locked, does not comply: F1-05" in CP.text_of(rep)


def test_a_long_reply_keeps_its_beginning():
    """The reader of an agent's output keeps the last 2,000 characters of its last message; the chat shows all of it
    (the sentence on where a regulation's rules come from stands first)."""
    long = "I use the copy the studio holds. " + "x" * 2500
    assert CH.whole_reply(long[-2000:], ["first words", long]) == long
    assert CH.whole_reply("short", ["short"]) == "short" and CH.whole_reply("short", []) == "short"
    assert CH.whole_reply("the result", ["another text, longer, with another end"]) == "the result"
    assert CH.whole_reply(None, ["x"]) is None and CH.whole_reply("", ["x"]) is None


def test_the_bavarian_set_says_that_a_loggia_counts_with_half_its_area(env):
    """The project lead's decision of 2026-12-18. The value the regulation's data names is the one the check
    `apartment-living-area` counts with, and the regulation's report and the criterion card's note say it."""
    d = RG.get(BAV)
    rule = next(r for r in d["rules"] if r["rule"] == "12.6")
    assert rule["loggia_share"] == EX.OUTDOOR_SHARE == 0.5 and rule["loggia_ceiling_allowance_m2"] == EX.OUTDOOR_CEILING_CAP == 6
    assert "that counted half may come on top of the rule's maximum, up to 6 m²" in RG.show_text(env["p"], d)
    assert "may come on top of the maximum, up to 6 m²" in EX.text_of(EX.AREA)
    assert "A loggia counts with half its area toward the living area" in RG.show_text(env["p"], d)
    assert "a loggia counts with half its area" in CC.CHECK_NOTES[EX.AREA]


def test_the_bavarian_set_holds_a_largest_loggia(env):
    """The project lead on a four-room plan with a loggia of 9.4 m² (2026-12-18): "way too big". The regulation names
    no size, so the largest loggia is the studio's own value, as the smallest is: the registry's numbers are the ones the
    check's line starts with, the set switches the line on, and the designers of an archive fill are told the number."""
    from stc_studio import archive_fill as AF
    d = RG.get(BAV)
    rule = next(r for r in d["rules"] if r["rule"] == "12.6")
    x = next(b for b in DF.parse("## Programme and sizes\n\n" + EX.file_line(EX.LOGGIA_MAX), "criteria") if b.get("id") == EX.LOGGIA_MAX)
    assert rule["loggia_largest_m2"] == [5, 6.25] == EX._sizes(x, EX.LOGGIA_MAX)[0]
    assert "The regulation names no largest size either" in rule["note"] and "5 m² with one or two rooms and 6.25 m² with three or more" in rule["note"]
    card = d["cards"]["criteria"][-1]
    assert (card["do"], card["id"], card["on"], card["source"]["rule"]) == ("criterion", EX.LOGGIA_MAX, True, "12.6")
    assert "the regulation names no largest size" in card["source"]["words"]
    p = env["p"]
    c = one(p, {"do": "criterion", "id": EX.LOGGIA_MAX, "on": True})
    assert c["add"] is True and c["card"]["name"] == "Largest loggia" and (c["card"]["before"], c["card"]["after"]) == ("off", "on")
    # a project that holds the set: the numbers a designer is given for each size of apartment
    st = AF.Studio()
    assert st.limits(p, "2r") == {} and st.limits(p, "loft") == {}
    cards, probs = CC.check(p, RG.changes_of(d, "criteria"), None, CC.MAX_HELD)
    assert probs == []
    (p / "brief" / "criteria.md").write_text(CP.edited(CP.criteria_text(p), [CC._edit_of(c) for c in cards]), encoding="utf-8", newline="")
    assert st.limits(p, "1r") == {"rooms": 1, "area_min": 35.0, "area_max": 40.0, "loggia_max": 5.0}
    assert st.limits(p, "2r") == {"rooms": 2, "area_min": 35.0, "area_max": 55.0, "loggia_max": 5.0}
    assert st.limits(p, "4r") == {"rooms": 4, "area_min": 35.0, "area_max": 90.0, "loggia_max": 6.25}
    assert st.limits(p, "6r") == {"rooms": 6, "loggia_max": 6.25}
    assert "is at most 90 m²" in AF.limit_words(st.limits(p, "4r")) and "at most 6.25 m²" in AF.limit_words(st.limits(p, "4r"))
