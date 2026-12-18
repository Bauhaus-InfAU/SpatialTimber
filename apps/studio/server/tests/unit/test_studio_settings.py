"""The settings of the studio, server side (T018, H086; `EXTEND.md` section 1, package S1): the
schema and its defaults (those of `look.ts` and the vendored type palette), the refusals in words, the ranges, set and
reset, the history, Undo (also of a key changed again since), unknown keys kept, the studio home (only a change creates
it, never inside the clone), `view/settings.md`, the events for "Since your last turn" and the desk verbs `settings` and
`set`.

Only temporary studio homes (`STC_STUDIO_HOME` set to a folder of `tmp_path`); the real studio home is never read or
created. No server and no agent are started.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from stc import config
from stc_studio import desk as DK
from stc_studio import settings as ST

ROOT = config.library_root()  # rebuild R1: the library's root, not the data root
LOOK = config.library_root() / ".." / "apps" / "studio" / "web" / "src" / "studio" / "look.ts"
PLAN = config.library_root() / ".." / "ui" / "src" / "plan.ts"   # the shared pastels (@spatialtimber/ui TYPE_COLOUR; request Q4)
BY = {"project": "Test", "folder": "C:/nowhere/Test", "turn": 3}


@pytest.fixture
def home(tmp_path, monkeypatch):
    h = tmp_path / "studio_home"
    monkeypatch.setenv("STC_STUDIO_HOME", str(h))
    return h


def doc(*changes, reset=None, words="The architect: a test"):
    d = {"changes": [{"key": k, "value": v} for k, v in changes], "words": words}
    if reset is not None:
        d["reset"] = reset
    return d


def applied(d, by=BY):
    rec, probs = ST.apply(d, by)
    assert probs == [] and rec is not None, probs
    return rec


# ---------------------------------------------------------------------------------------------------- the schema --

def test_schema_is_sound_and_its_defaults_are_those_of_the_page():
    sch = ST.schema()
    assert sch["format"] == "stc-studio-settings-schema@1" and ST.schema_problems(sch) == []
    D = ST.defs()
    assert list(D) == ["doors.inside_drawn_m", "doors.entrance_drawn_m", "zoom.rooms_from_px", "zoom.furniture_from_px",
                       "colours.type.1r", "colours.type.2r", "colours.type.3r", "colours.type.4r", "colours.type.5r",
                       "names.brief", "names.jobs", "names.job", "names.numbers", "names.sheet", "names.documents",
                       "performance.shown", "performance.accent", "walls.insulation_m", "walls.cladding_m", "daylight.depth_m",
                       "windows.sill_m", "windows.head_m", "windows.width_m"]
    for d in D.values():
        assert set(d) >= {"key", "name", "kind", "unit", "min", "max", "choices", "default", "used_by", "above"}, d
    look = LOOK.read_text(encoding="utf-8")
    zoom = re.search(r"ZOOM_PX = \{ rooms: (\d+), furniture: (\d+) \}", look)
    doors = re.search(r"DOOR_DRAWN_M = \{ door: ([\d.]+), entrance: ([\d.]+) \}", look)
    names = dict(re.findall(r'^\s+(\w+): "([^"]+)",(?:\s*//.*)?$', look, re.M))
    assert zoom and doors and names, "look.ts no longer holds ZOOM_PX, DOOR_DRAWN_M and NAMES as H084 left them"
    assert (D["zoom.rooms_from_px"]["default"], D["zoom.furniture_from_px"]["default"]) == (int(zoom[1]), int(zoom[2])) == (14, 40)
    assert (D["doors.inside_drawn_m"]["default"], D["doors.entrance_drawn_m"]["default"]) == (float(doors[1]), float(doors[2])) == (0.9, 1.0)
    assert D["names.brief"]["default"] == names["knowledge"] == "Design Knowledge"
    assert D["names.jobs"]["default"] == names["tasks"] == "Tasks"
    assert D["names.job"]["default"] == names["task"] == "task"
    assert D["names.sheet"]["default"] == names["sheet"] == "design sheet"
    assert D["names.numbers"]["default"] == names["performance"] == "Design performance"
    assert D["names.documents"]["default"] == "Documents"
    pal = dict(re.findall(r'"([1-5]r)": "(#[0-9A-Fa-f]{6})"', PLAN.read_text(encoding="utf-8").split("export const TYPE_COLOUR = {", 1)[1].split("}", 1)[0]))
    assert [D[f"colours.type.{k}r"]["default"] for k in range(1, 6)] == [pal[f"{k}r"].lower() for k in range(1, 6)]
    # the ranges of EXTEND.md 1.1
    assert (D["doors.inside_drawn_m"]["min"], D["doors.inside_drawn_m"]["max"]) == (0.6, 1.25)
    assert (D["doors.entrance_drawn_m"]["min"], D["doors.entrance_drawn_m"]["max"]) == (0.8, 1.25)
    assert (D["zoom.rooms_from_px"]["min"], D["zoom.rooms_from_px"]["max"]) == (2, 40)
    assert (D["zoom.furniture_from_px"]["min"], D["zoom.furniture_from_px"]["max"], D["zoom.furniture_from_px"]["above"]) == (4, 80, "zoom.rooms_from_px")
    assert all((d["min"], d["max"]) == (1, 30) for k, d in D.items() if k.startswith("names."))
    # the lines of Design performance's default view (PERFORMANCE.md 1.3, H103): the page's PERF_SHOWN (studio/settings.ts)
    shown = D["performance.shown"]
    assert (shown["kind"], shown["min"], shown["max"]) == ("text", 1, 600)
    page = re.search(r'PERF_SHOWN =\s*"([^"]+)"', (config.library_root() / ".." / "apps" / "studio" / "web" / "src" / "studio" / "settings.ts").read_text(encoding="utf-8"))
    assert page and shown["default"] == page[1]
    assert shown["default"].split(", ")[0] == "check" and len(shown["default"].split(", ")) == 9
    # the accent of the bars of Design performance (PERFORMANCE.md 8.2, AP46; H123): the page's PERF_ACCENT
    acc = D["performance.accent"]
    page = re.search(r'PERF_ACCENT = "(#[0-9a-f]{6})"', (config.library_root() / ".." / "apps" / "studio" / "web" / "src" / "studio" / "settings.ts").read_text(encoding="utf-8"))
    assert acc["kind"] == "colour" and page and acc["default"] == page[1] == "#b5532f"
    # the walls as drawn (WALLS.md 2.4, AP48; H128): the page's WALLS_LOOK; the panel is the tools' number, no setting;
    # the joints' zoom is gone with the joints at the rooms' level (AP51, H135: the walls pure black there)
    wl = re.search(r"WALLS_LOOK = \{ insulation: ([\d.]+), cladding: ([\d.]+) \}", look)
    assert wl, "look.ts no longer holds WALLS_LOOK as H135 left it"
    assert (D["walls.insulation_m"]["default"], D["walls.cladding_m"]["default"]) == (float(wl[1]), float(wl[2])) == (0.12, 0.05)
    assert (D["walls.insulation_m"]["min"], D["walls.insulation_m"]["max"], D["walls.insulation_m"]["unit"]) == (0, 0.3, "m")
    assert (D["walls.cladding_m"]["min"], D["walls.cladding_m"]["max"], D["walls.cladding_m"]["unit"]) == (0, 0.1, "m")
    assert "zoom.joints_from_px" not in D
    assert not any(k.startswith("walls.panel") for k in D)
    # the daylight gradient's threshold (WINDOWS.md 5, D1, AP61; H152): the page's DAYLIGHT, today's 3.75 m (RD4)
    dl = re.search(r"DAYLIGHT = \{ depth: ([\d.]+) \}", look)
    assert dl, "look.ts no longer holds DAYLIGHT as H152 left it"
    d = D["daylight.depth_m"]
    assert (d["kind"], d["unit"], d["min"], d["max"], d["default"]) == ("number", "m", 1.25, 10, float(dl[1])) == ("number", "m", 1.25, 10, 3.75)
    # the windows on the facade (WINDOWS.md 1, W1, AP61; H153): the page's WINDOWS, sill 0.90, head 2.25, a new one 1.25 m
    wn = re.search(r"WINDOWS = \{ sill: ([\d.]+), head: ([\d.]+), width: ([\d.]+) \}", look)
    assert wn, "look.ts no longer holds WINDOWS as H153 left it"
    got = [(D[k]["kind"], D[k]["unit"], D[k]["min"], D[k]["max"], D[k]["default"]) for k in ("windows.sill_m", "windows.head_m", "windows.width_m")]
    assert got == [("number", "m", 0, 3, float(wn[1])), ("number", "m", 0.5, 4, float(wn[2])), ("number", "m", 0.625, 5, float(wn[3]))]
    assert [g[4] for g in got] == [0.9, 2.25, 1.25]


def test_a_broken_schema_is_named():
    good = json.loads(ST.SCHEMA_FILE.read_text(encoding="utf-8"))
    bad = json.loads(json.dumps(good))
    bad["settings"][0]["default"] = 2.0                                    # out of its range
    bad["settings"][3]["above"] = "colours.type.1r"                        # not a number of the same unit
    bad["settings"].append(dict(bad["settings"][4]))                       # a key twice
    bad["settings"].append({"key": "x.y", "name": "X", "kind": "slider", "default": 1})
    probs = ST.schema_problems(bad)
    assert "doors.inside_drawn_m: the default is not allowed: doors.inside_drawn_m must be between 0.60 and 1.25 m, got 2" in probs
    assert "zoom.furniture_from_px: above names 'colours.type.1r', not a number setting of the same unit" in probs
    assert "colours.type.1r is named twice" in probs and "x.y: kind must be one of number, colour, text, choice" in probs
    assert ST.schema_problems({"format": "other"}) == ["the format is not stc-studio-settings-schema@1"]


# ----------------------------------------------------------------------------------------------------- refusals --

@pytest.mark.parametrize("d, words", [
    (doc(("doors.inside_drawn_m", 1.5)), "doors.inside_drawn_m must be between 0.60 and 1.25 m, got 1.5"),
    (doc(("doors.entrance_drawn_m", 0.75)), "doors.entrance_drawn_m must be between 0.80 and 1.25 m, got 0.75"),
    (doc(("zoom.rooms_from_px", 1)), "zoom.rooms_from_px must be between 2 and 40 px, got 1"),
    (doc(("zoom.furniture_from_px", 81)), "zoom.furniture_from_px must be between 4 and 80 px, got 81"),
    (doc(("doors.inside_drawn_m", "0.9")), 'doors.inside_drawn_m must be a number in m, got "0.9"'),
    (doc(("doors.inside_drawn_m", True)), "doors.inside_drawn_m must be a number in m, got true"),
    (doc(("colours.type.2r", "red")), 'colours.type.2r must be a colour written #rrggbb (for example #6a9bcc), got "red"'),
    (doc(("colours.type.2r", "#12345")), 'colours.type.2r must be a colour written #rrggbb (for example #6a9bcc), got "#12345"'),
    (doc(("names.brief", "x" * 31)), f'names.brief must be a text of 1 to 30 characters, got 31 ("{"x" * 31}")'),
    (doc(("names.brief", "   ")), 'names.brief must be a text of 1 to 30 characters, got 0 ("")'),
    (doc(("names.brief", 7)), "names.brief must be a text, got 7"),
    (doc(("zoom.rooms_from_px", 40)), "zoom.rooms_from_px must stay below zoom.furniture_from_px (40 px), got 40 px"),
    (doc(("zoom.furniture_from_px", 10)), "zoom.furniture_from_px must be above zoom.rooms_from_px (14 px), got 10 px"),
    (doc(("zoom.furniture_from_px", 14)), "zoom.furniture_from_px must be above zoom.rooms_from_px (14 px), got 14 px"),
    (doc(("doors.inside_drawn_m", 0.9)), "nothing changes: doors.inside_drawn_m is 0.90 m already"),
    (doc(("doors.inside_drawn_m", 0.8), ("doors.inside_drawn_m", 0.7)), "doors.inside_drawn_m is named twice"),
    (doc(("names.brief", "Wissen"), reset=["names.brief"]), "names.brief is named twice"),
    (doc(("names.brief", "Wissen"), words=" "), "words is empty: give the architect's words for the change"),
    (dict(doc(("names.brief", "Wissen")), note="x"), "unknown field note: the file must be a JSON object "
     '{"changes": [{"key": ..., "value": ...}], "reset": [keys], "words": "<the architect\'s words>"}'),
    ({"words": "The architect: nothing"}, 'nothing to change: give changes [{"key": ..., "value": ...}] or reset [keys]'),
    ({"changes": [{"key": "names.brief"}], "words": "w"}, 'change 1 must be {"key": ..., "value": ...}'),
    ({"changes": {"names.brief": "x"}, "words": "w"}, 'changes must be a list [{"key": ..., "value": ...}]'),
])
def test_refusals_in_words(home, d, words):
    rows, probs = ST.check(d)
    assert probs == [words] and rows == []
    rec, probs2 = ST.apply(d, BY)
    assert rec is None and probs2 == [words]
    assert not home.exists(), "a refused change writes nothing"


def test_unknown_keys_are_refused_with_a_hint_and_the_way_out(home):
    _, probs = ST.check(doc(("doors.inside_m", 0.8), ("colours.window", "#ffffff")))
    assert probs[0] == ("there is no setting doors.inside_m (did you mean doors.inside_drawn_m?); "
                        "`python ../desk-tools/studio.py settings` lists them, and what no setting covers cannot be changed from the chat")
    assert probs[1].startswith("there is no setting colours.window") and probs[1].endswith("cannot be changed from the chat")
    _, probs = ST.check(doc(reset=["grid.cell_m"]))
    assert probs[0].startswith("there is no setting grid.cell_m")


def test_one_bad_change_refuses_the_whole_file_and_two_zoom_values_go_together(home):
    rows, probs = ST.check(doc(("doors.inside_drawn_m", 0.8), ("doors.entrance_drawn_m", 2)))
    assert rows == [] and probs == ["doors.entrance_drawn_m must be between 0.80 and 1.25 m, got 2"]
    assert not home.exists()
    rows, probs = ST.check(doc(("zoom.rooms_from_px", 30), ("zoom.furniture_from_px", 50)))
    assert probs == [] and rows == [{"key": "zoom.rooms_from_px", "from": 14, "to": 30},
                                    {"key": "zoom.furniture_from_px", "from": 40, "to": 50}]
    assert ST.check(doc(("zoom.rooms_from_px", 2), ("zoom.furniture_from_px", 80)))[1] == []      # the ends of the ranges
    # a refused value is not compared with the other zoom value as well
    assert ST.check(doc(("zoom.rooms_from_px", 30), ("zoom.furniture_from_px", "50")))[1] == [
        'zoom.furniture_from_px must be a number in px, got "50"']
    assert ST.check(doc(("doors.inside_drawn_m", 0.6), ("doors.entrance_drawn_m", 1.25)))[1] == []


# ------------------------------------------------------------------------------------------------ set and reset --

def test_set_writes_only_what_differs_one_history_line_and_the_next_rev(home):
    assert not home.exists() and ST.rev() == 0 and ST.values() == ST.defaults() and ST.history() == []
    assert not home.exists(), "reading never creates the studio home"
    rec = applied(doc(("doors.inside_drawn_m", 0.8), ("doors.entrance_drawn_m", 1.1),
                      words="The architect: doors drawn smaller, 80 cm inside, 110 cm the entrance"))
    assert rec["id"] == "G1" and rec["undo_of"] is None and rec["by"] == BY
    assert rec["changes"] == [{"key": "doors.inside_drawn_m", "from": 0.9, "to": 0.8},
                              {"key": "doors.entrance_drawn_m", "from": 1.0, "to": 1.1}]
    assert json.loads((home / "settings.json").read_text(encoding="utf-8")) == {
        "format": "stc-studio-settings@1", "rev": 1, "values": {"doors.inside_drawn_m": 0.8, "doors.entrance_drawn_m": 1.1}}
    lines = (home / "settings_history.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 1 and json.loads(lines[0]) == rec
    assert set(rec) == {"id", "at", "by", "undo_of", "words", "changes"}
    assert ST.record_text(rec) == ("Changed for the whole studio: interior doors as drawn 0.80 m (was 0.90 m), "
                                   "entrance doors as drawn 1.10 m (was 1.00 m).")
    assert ST.rev() == 1 and ST.values()["doors.inside_drawn_m"] == 0.8
    # a colour is stored in small letters, a text with single spaces
    rec2 = applied(doc(("colours.type.2r", "#AB12CD"), ("names.jobs", "  My   jobs ")))
    assert rec2["id"] == "G2" and [c["to"] for c in rec2["changes"]] == ["#ab12cd", "My jobs"]
    assert ST.record_text(rec2) == ('Changed for the whole studio: colour of the 2-room apartments #ab12cd (was #d97757), '
                                    'name of the Jobs panel "My jobs" (was "Tasks").')
    # reset: back to the default, and the key leaves settings.json
    rec3 = applied(doc(reset=["names.jobs", "doors.inside_drawn_m"], words="The architect: put the panel name and the doors back"))
    assert rec3["changes"] == [{"key": "names.jobs", "from": "My jobs", "to": "Tasks"},
                               {"key": "doors.inside_drawn_m", "from": 0.8, "to": 0.9}]
    assert json.loads((home / "settings.json").read_text(encoding="utf-8"))["values"] == {
        "doors.entrance_drawn_m": 1.1, "colours.type.2r": "#ab12cd"}
    assert ST.rev() == 3 and [r["id"] for r in ST.history()] == ["G1", "G2", "G3"]
    # a reset of a key at its default changes nothing
    assert ST.apply(doc(reset=["names.brief"]), BY) == (None, ['nothing changes: names.brief is "Design Knowledge" already'])


def test_unknown_keys_and_values_the_schema_does_not_allow_are_kept_and_ignored(home):
    home.mkdir()
    (home / "settings.json").write_text(json.dumps({"format": "stc-studio-settings@1", "rev": 4, "extra": {"by": "v9"},
                                                    "values": {"windows.colour": "#ffffff", "zoom.rooms_from_px": 99}}),
                                        encoding="utf-8")
    assert ST.values() == ST.defaults(), "an unknown key and a value out of range are ignored when read"
    rec = applied(doc(("names.brief", "Wissen")))
    assert rec["id"] == "G5", "the numbering follows the rev"
    got = json.loads((home / "settings.json").read_text(encoding="utf-8"))
    assert got == {"format": "stc-studio-settings@1", "rev": 5, "extra": {"by": "v9"},
                   "values": {"windows.colour": "#ffffff", "zoom.rooms_from_px": 99, "names.brief": "Wissen"}}
    # a broken settings file refuses a change in words and stays as it is
    (home / "settings.json").write_text("{broken", encoding="utf-8")
    rec, probs = ST.apply(doc(("names.brief", "Other")), BY)
    assert rec is None and len(probs) == 1 and "cannot be read" in probs[0]
    assert (home / "settings.json").read_text(encoding="utf-8") == "{broken"


def test_a_history_line_that_cannot_be_read_is_skipped_and_ids_go_on(home):
    applied(doc(("names.brief", "A")))
    with open(home / "settings_history.jsonl", "ab") as fh:
        fh.write(b"{not json\n")
    rec = applied(doc(("names.brief", "B")))
    assert rec["id"] == "G2" and [r["id"] for r in ST.history()] == ["G1", "G2"]


def test_the_studio_home_lies_outside_the_clone_and_is_made_only_by_a_change(tmp_path, monkeypatch):
    monkeypatch.delenv("STC_STUDIO_HOME", raising=False)
    assert ST.studio_home() == (ROOT.parent / "STC_studio").resolve()
    inside = config.library_root() / "scratch" / "h086_no_such_studio_home"
    monkeypatch.setenv("STC_STUDIO_HOME", str(inside))
    rec, probs = ST.apply(doc(("names.brief", "Wissen")), BY)
    assert rec is None and probs == [f"the studio home {inside.resolve()} lies inside the repository {config.repository_root_of(inside)}; "
                                     "set STC_STUDIO_HOME to a folder outside it"]
    assert not inside.exists()
    h = tmp_path / "a" / "b"
    monkeypatch.setenv("STC_STUDIO_HOME", str(h))
    assert ST.payload()["rev"] == 0 and ST.listing_text() and not h.exists()
    applied(doc(("names.brief", "Wissen")))
    assert (h / "settings.json").is_file() and (h / "settings_history.jsonl").is_file()


# ------------------------------------------------------------------------------------------------------- undo --

def test_undo_puts_back_what_is_unchanged_and_names_a_key_changed_again(home):
    g1 = applied(doc(("doors.inside_drawn_m", 0.8), ("names.brief", "Knowledge")))
    g2 = applied(doc(("names.brief", "Wissen")), by=ST.ARCHITECT)
    g3 = ST.undo("G1")
    assert g3["id"] == "G3" and g3["undo_of"] == "G1" and g3["by"] == "architect" and g3["words"] == "Undo of G1"
    assert g3["changes"] == [{"key": "doors.inside_drawn_m", "from": 0.8, "to": 0.9}]
    assert g3["kept"] == [{"key": "names.brief", "by": "G2"}]
    assert ST.values()["doors.inside_drawn_m"] == 0.9 and ST.values()["names.brief"] == "Wissen"
    assert ST.record_text(g3) == ("Undid G1 for the whole studio: interior doors as drawn 0.90 m (was 0.80 m). "
                                  "Kept: names.brief was changed again by G2; ask in the chat to set it.")
    c1, c2 = ST.card("G1"), ST.card("G2")
    assert c1["undone"] == "G3" and c1["can_undo"] is False and c1["changed_again"] == [
        {"key": "doors.inside_drawn_m", "by": "G3"}, {"key": "names.brief", "by": "G2"}]
    assert c1["text"] == ('Changed for the whole studio: interior doors as drawn 0.80 m (was 0.90 m), name of the Brief '
                          'panel "Knowledge" (was "Design Knowledge").')
    assert c2["undone"] is None and c2["can_undo"] is True and c2["changed_again"] == []
    with pytest.raises(ST.SettingsError, match=r"^G1 is undone already \(by G3\)$"):
        ST.undo("G1")
    g4 = ST.undo("G2")
    assert g4["changes"] == [{"key": "names.brief", "from": "Wissen", "to": "Knowledge"}] and "kept" not in g4
    assert json.loads((home / "settings.json").read_text(encoding="utf-8"))["values"] == {"names.brief": "Knowledge"}
    assert ST.rev() == 4 and len((home / "settings_history.jsonl").read_text(encoding="utf-8").splitlines()) == 4
    del g1


def test_undo_refused_in_words(home):
    applied(doc(("doors.inside_drawn_m", 0.7)))
    applied(doc(("doors.inside_drawn_m", 0.75)))
    with pytest.raises(ST.SettingsError) as e:
        ST.undo("G1")
    assert str(e.value) == "nothing of G1 can be undone: doors.inside_drawn_m was changed again by G2; ask in the chat to set it"
    assert ST.card("G1")["can_undo"] is False
    applied(doc(("zoom.rooms_from_px", 10)))                           # G3
    applied(doc(("zoom.furniture_from_px", 12)))                       # G4
    with pytest.raises(ST.SettingsError) as e:
        ST.undo("G3")
    assert str(e.value) == ("undoing G3 would put zoom.furniture_from_px (12 px) below zoom.rooms_from_px (14 px); "
                            "ask in the chat to set them")
    for bad, words in (("G99", "there is no change G99"), ("x", "no change 'x': a change is named G<n>"),
                       (None, "no change None: a change is named G<n>")):
        with pytest.raises(ST.SettingsError) as e:
            ST.undo(bad)
        assert str(e.value) == words
    assert ST.rev() == 4, "a refused undo writes nothing"


# ------------------------------------------------------------------------------------------ view and since-text --

def test_view_settings_md_lists_every_setting_the_names_and_the_last_ten_changes(home, tmp_path):
    v = tmp_path / "view"
    v.mkdir()
    assert ST.write_view(tmp_path, v) == ["settings.md"]
    t = (v / "settings.md").read_text(encoding="utf-8")
    assert t.startswith("# Settings of the studio (the look and the words of the page)\n")
    assert ('The architect sees these names for the panels: the Brief panel is "Design Knowledge", the Jobs panel "Tasks" '
            '(one job: "task"), the Numbers panel "Design performance", a job\'s sheet "design sheet", the Documents '
            'panel "Documents"; use their names when you talk to them.') in t
    for key in ST.defs():
        assert f"- `{key}` " in t, key
    assert "None yet: every setting has its default." in t and "\u2014" not in t
    applied(doc(("names.brief", "Wissen"), words="The architect: call the brief Wissen"))
    for k in range(11):
        applied(doc(("zoom.rooms_from_px", 3 + k)))
    ST.undo("G12")
    ST.write_view(tmp_path, v)
    t = (v / "settings.md").read_text(encoding="utf-8")
    assert 'the Brief panel is "Wissen"' in t and "- `names.brief` Name of the Brief panel: \"Wissen\" (default \"Design Knowledge\"; a text of 1 to 30 characters)" in t
    changes = [ln for ln in t.splitlines() if re.match(r"^- G\d+, ", ln)]
    assert [ln.split(",")[0][2:] for ln in changes] == [f"G{n}" for n in range(13, 3, -1)], "the last 10, newest first"
    assert changes[0].startswith("- G13, ") and "by the architect's click: Undid G12 for the whole studio" in changes[0]
    assert changes[1].endswith("Undone by G13.")
    assert "## Every setting (rev 13)" in t


def test_events_since_name_what_this_project_did_not_do(home, tmp_path):
    me = tmp_path / "me"
    other = tmp_path / "other"
    applied(doc(("names.brief", "A")), by={"project": "Me", "folder": str(me), "turn": 1})
    since = ST.history()[-1]["at"]
    applied(doc(("names.brief", "B")), by={"project": "Me", "folder": str(me), "turn": 2})
    applied(doc(("names.jobs", "Jobs")), by={"project": "Other", "folder": str(other), "turn": 7})
    ST.undo("G2")
    ev = ST.events_since(me, since)
    assert ev == ['studio settings, G3 by turn 7 of the project "Other": changed for the whole studio: name of the Jobs '
                  'panel "Jobs" (was "Tasks")',
                  'studio settings, G4 by the architect\'s click: undid G2 for the whole studio: name of the Brief panel "A" '
                  '(was "B")']
    assert ST.events_since(me, "2999-01-01T00:00:00") == [] and ST.events_since(me, None) == []


# ------------------------------------------------------------------------------------------------- the desk verbs --

@pytest.fixture
def orch(tmp_path):
    p = tmp_path / "proj"
    for d in ("orchestrator/notes", "orchestrator/outbox/done"):
        (p / d).mkdir(parents=True)
    return p


def _write_note(p, name, obj):
    f = p / "orchestrator" / "notes" / name
    f.write_text(json.dumps(obj), encoding="utf-8")
    return str(f)


def test_desk_settings_prints_every_setting_and_the_last_change(home, orch, capsys):
    assert DK.settings_list(orch) == 0
    out = capsys.readouterr().out
    assert out.startswith("Settings of the studio, for every project (rev 0): key, name, value (default; range).\n")
    assert "- `doors.inside_drawn_m` Interior doors as drawn: 0.90 m (default 0.90 m; 0.60 to 1.25 m)\n" in out
    assert "- `zoom.furniture_from_px` Furniture appears from a cell size on screen of: 40 px (default 40 px; 4 to 80 px, above zoom.rooms_from_px)\n" in out
    assert "Last change: none (every setting has its default)." in out
    applied(doc(("doors.inside_drawn_m", 0.8), words="The architect: smaller doors"))
    DK.settings_list(orch)
    out = capsys.readouterr().out
    assert "Interior doors as drawn: 0.80 m (default 0.90 m;" in out
    assert re.search(r'Last change: G1, \S+, by turn 3 of the project "Test": Changed for the whole studio: interior doors '
                     r'as drawn 0\.80 m \(was 0\.90 m\)\. Words: "The architect: smaller doors"\.', out), out


def test_desk_set_records_into_the_outbox_or_refuses_in_words(home, orch, capsys):
    ob = orch / "orchestrator" / "outbox"
    f = _write_note(orch, "doors.json", doc(("doors.inside_drawn_m", 0.8), ("doors.entrance_drawn_m", 1.1)))
    assert DK.set_settings(orch, f) == 0
    out = capsys.readouterr().out
    assert out == ("RECORDED: interior doors as drawn 0.80 m (was 0.90 m), entrance doors as drawn 1.10 m (was 1.00 m) "
                   "(for the whole studio, every project, when your turn has ended; the architect can undo it with one click)\n")
    files = sorted(ob.glob("settings-*.json"))
    assert len(files) == 1 and json.loads(files[0].read_text(encoding="utf-8")) == json.loads(Path(f).read_text(encoding="utf-8"))
    assert ST.rev() == 0 and not home.exists(), "the desk only records; the server applies when the turn has ended"
    # refused: every problem in words, nothing written
    f2 = _write_note(orch, "bad.json", doc(("doors.inside_drawn_m", 1.5), ("colours.window", "#ffffff")))
    assert DK.set_settings(orch, f2) == 2
    out = capsys.readouterr().out.splitlines()
    assert out[0] == "REFUSED: doors.inside_drawn_m must be between 0.60 and 1.25 m, got 1.5"
    assert out[1].startswith("REFUSED: there is no setting colours.window") and len(out) == 2
    assert len(list(ob.glob("settings-*.json"))) == 1
    # a file outside the orchestrator's folder
    assert DK.set_settings(orch, str(orch / "x.json")) == 2
    assert "lies outside the orchestrator's folder" in capsys.readouterr().out


def test_desk_set_checks_against_the_changes_waiting_in_the_outbox(home, orch, capsys):
    f = _write_note(orch, "zoom.json", doc(("zoom.rooms_from_px", 30), ("zoom.furniture_from_px", 50)))
    assert DK.set_settings(orch, f) == 0
    f2 = _write_note(orch, "zoom2.json", doc(("zoom.furniture_from_px", 28)))
    assert DK.set_settings(orch, f2) == 2
    assert capsys.readouterr().out.splitlines()[-1] == ("REFUSED: zoom.furniture_from_px must be above zoom.rooms_from_px "
                                                        "(30 px), got 28 px")
    f3 = _write_note(orch, "zoom3.json", doc(("zoom.rooms_from_px", 30)))
    assert DK.set_settings(orch, f3) == 2
    assert capsys.readouterr().out.splitlines()[-1] == "REFUSED: nothing changes: zoom.rooms_from_px is 30 px already"


def test_desk_main_knows_the_two_verbs():
    import inspect
    src = inspect.getsource(DK.main)
    assert '"settings"' in src and '"set"' in src
    assert "settings | set <file.json>" in DK.WRAPPER


def test_a_click_on_the_page_is_named_by_its_role_and_an_old_line_is_read_as_it(home):
    """2026-12-18: no person's name in the history, the code or what the page gets. A line written before names the
    click by its old word: it is read as the role, and the file stays as it was written."""
    applied(doc(("doors.inside_drawn_m", 0.8)))
    old = ST.OLD_ARCHITECT[0]
    f = home / "settings_history.jsonl"
    line = {"id": "G2", "at": "2026-12-01T10:00:00", "by": old, "undo_of": None, "words": "Undo by click",
            "changes": [{"key": "doors.inside_drawn_m", "from": 0.8, "to": 0.9}]}
    with f.open("a", encoding="utf-8") as h:
        h.write(json.dumps(line) + "\n")
    before = f.read_bytes()
    hist = ST.history()
    assert [x["by"] for x in hist][-1] == "architect" == ST.ARCHITECT
    assert ST.card("G2", hist)["by"] == "architect"
    assert ST._who(hist[-1]) == "the architect's click" == ST._who({"by": old})
    assert f.read_bytes() == before                                   # read, never rewritten
    g = ST.undo("G1")
    assert g["by"] == "architect" and json.loads(f.read_text(encoding="utf-8").splitlines()[-1])["by"] == "architect"
    src = Path(ST.__file__).read_text(encoding="utf-8").lower()
    assert old not in src and old not in json.dumps(ST.card(g["id"])).lower()
