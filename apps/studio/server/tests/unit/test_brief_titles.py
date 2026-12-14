"""Titles of the lines of the four design files (DP22, H046): the parser with and without a title, a title holding a
digit, numbers after the title; the master files all titled, with unique ids and the H034 lint; the brief code of both
studios (numbers by index skip the title, a text edit with title and sentence, a new line with a title, changed lines).

The cases of `apps/studio/web/tests/fixtures/brief_titles.json` are shared with the panel's model test
(`apps/studio/web/tests/brief.test.ts`), so the server and the panel read a title by the same rule.
"""
from __future__ import annotations

from stc import config  # rebuild R1

import json
import re
from pathlib import Path

import pytest

from stc.floorplan import designfiles as DF
from stc_studio import brieffiles as BF
from stc_studio import brief as BR

ROOT = Path(__file__).resolve().parents[2]
MASTER = config.library_root() / "floorplan-designer" / "design"
CASES = json.loads((config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "brief_titles.json").read_text(encoding="utf-8"))["cases"]


def one(text: str, file: str = "criteria") -> dict:
    return DF.parse(f"## S\n\n- [x] {text} <!-- id: a-line -->\n", file)[0]


# --------------------------------------------------------------------------------------------------- the parser ---

@pytest.mark.parametrize("case", CASES, ids=[c["text"][:28] for c in CASES])
def test_parser_cases_shared_with_the_panel(case):
    x = one(case["text"])
    assert (x["title"], x["titled"], x["sentence"], DF.numbers(x)) == (case["title"], case["titled"], case["sentence"], case["numbers"])
    assert x["text"] == case["text"], "text stays everything between the box and the id"


def test_a_title_with_a_digit_is_never_a_number():
    x = one("**At most 8 corners.** Every room has at most **8** corners.")
    assert x["titled"] and x["title"] == "At most 8 corners." and DF.numbers(x) == ["8"]
    x["file"], x["id"] = "criteria", "max-corners"
    assert DF.line_status(x) == ("tool", None), "the title's 8 does not count, so the tools still judge the line"
    x2 = one("**At most 8 corners.** Every room has at most **6** corners.")
    x2["id"] = "max-corners"
    # a changed number of the sentence is still seen: since H187 (IN27, WP-A) the tools read it (6, not the title's 8)
    assert DF.read_line(x2)["values"] == [6.0] and DF.read_line(x2)["changed"], "a changed number of the sentence is still seen"


def test_without_a_title_a_line_reads_as_before():
    old = "Every room has at most **8** corners. Rectangles (4 corners) are allowed."
    x = one(old)
    assert not x["titled"] and x["title"] == "Every room has at most 8 corners." and x["bold"] == ["8"] and x["sentence"] == old
    long = "Where the brief gives the edge kinds of the outline, every living room owns at least **1.25 m** of outside wall."
    t = one(long)["title"]
    assert t.endswith("...") and len(t) <= DF.SHORT_TITLE + 3 and long.startswith(t[:-3])


def test_number_spans_compose_and_same_as_master():
    text = "**Room of 2 parts.** A room of **2** parts is at least **9 m²**."
    assert [text[a:b] for a, b in DF.number_spans(text)] == ["2", "9 m²"]
    assert DF.compose("  Wide   bedrooms ", "Bedrooms are **3 m** wide.") == "**Wide bedrooms.** Bedrooms are **3 m** wide."
    assert DF.split_title(DF.compose("Why not?", "x"))[0] == "Why not?"
    for bad in ("", "  ", "a *star*", "123", "<!-- x"):
        with pytest.raises(ValueError):
            DF.compose(bad, "x")
    master = "**Net floor area.** The floor area inside the outline, in m²."
    assert DF.same_as_master("Net floor area. The floor area inside the outline, in m².", master), "the name made the title"
    master2 = "**Window in every habitable room.** Every habitable room has a window."
    assert DF.same_as_master("Every habitable room has a window.", master2), "a new title before the sentence"
    assert not DF.same_as_master("Every habitable room has two windows.", master2)
    assert not DF.same_as_master("**Other title.** Every habitable room has a window.", master2), "an own title is a change"


# ----------------------------------------------------------------------------------------------- the master copy ---

def master_lines():
    return {f: DF.parse((MASTER / f"{f}.md").read_bytes().decode("utf-8"), f) for f in DF.FILES}


def test_master_files_all_titled_with_unique_ids_and_lint():
    fs = master_lines()
    ids = [x["id"] for f in DF.FILES for x in fs[f]]
    assert all(ids) and len(ids) == len(set(ids)), "every line has an id, unique across the four files"
    assert sum(len(fs[f]) for f in DF.FILES) >= 60
    problems = []
    for f in DF.FILES:
        raw = (MASTER / f"{f}.md").read_bytes().decode("utf-8")
        if "—" in raw:
            problems.append(f"{f}: em dash")
        items = [ln for ln in raw.splitlines() if ln.startswith("- [")]
        if len(items) != len(fs[f]):
            problems.append(f"{f}: a checklist line the parser does not read")
        titles = [x["title"] for x in fs[f]]
        if len(titles) != len(set(titles)):
            problems.append(f"{f}: a title used twice")
        for x in fs[f]:
            t, k = x["title"], f"{f}:{x['id']}"
            if not x["titled"]:
                problems.append(f"{k}: no title")
                continue
            if not (t[0].isupper() and t.endswith(".") and 1 <= len(t.split()) <= 8):
                problems.append(f"{k}: title not a few words in sentence case ending with a full stop: {t!r}")
            if re.search(r"\d", t):
                problems.append(f"{k}: a number in the title (it would go stale when the number changes): {t!r}")
            if not x["sentence"]:
                problems.append(f"{k}: no sentence after the title")
            words = DF.BOLD_RE.sub(lambda m: m.group(1), x["text"])
            if re.search(r"\b(?:[A-Z]{1,2}\d{1,3}|H\d{3}|T\d{3}|DP\d+|AP\d+)\b", words):
                problems.append(f"{k}: a code")
            if x["id"] != "layout-on-grid" and re.search(r"\b(?:cells?|grid)\b", words, re.I):
                problems.append(f"{k}: a cell or grid word outside the grid line")
            if f != "strategies" and DF.line_status(x) != ("tool", None):
                problems.append(f"{k}: numbers differ from the tools' ({DF.numbers(x)})")
    assert problems == []


def test_frozen_untitled_copy_still_reads_and_matches_the_tools():
    """The frozen copy of H034 (no titles) is an older project: it reads, and the tools judge every line as before."""
    fs = DF.load(Path(__file__).resolve().parents[1] / "integration" / "floorplan_fakes" / "design")
    assert fs["missing"] == [] and not any(x["titled"] for f in DF.FILES for x in fs[f])
    assert all(DF.line_status(x) == ("tool", None) for f in ("criteria", "goals", "measures") for x in fs[f])
    master = master_lines()
    same = sum(DF.same_as_master(x["text"], {y["id"]: y for y in master[f]}[x["id"]]["text"])
               for f in DF.FILES for x in fs[f] if x["id"] in {y["id"] for y in master[f]})
    # 63 until 2026-10-20; since then five master measures lines state a target (the architect's decision), so those five lines
    # of the older copy differ from the master by design: 58, checked against both revisions of the master; since
    # 2026-10-21 (H117, AP44) three master criteria lines are reworded for the plan's model M2 (the open kitchen as a
    # definition, the reach through doors and openings, one way into every room): 55; since 2026-10-22 (H127, AP49) five
    # master lines say that the measures and the furniture are taken inside the walls (the grid line, the minimum areas
    # and widths, the furnishability, the wide bedrooms): 51; since 2026-10-22 (H132, AP50) three more master lines show
    # their numbers inside the walls, the centre-line numbers less the wall allowance (the maximum room areas, the maximum
    # hall width, the elongation's example): 48. The older copy's lines with the centre-line numbers are still judged by
    # the tools (above: `designfiles.CENTRE_LINE_NUMBERS`). Since 2026-11-22 (T021, the architect's review of the design knowledge:
    # IN26 goals, IN27 the sizes in the table, IN29, IN31 strategies, every line shortened, and IN35 "the rest of the
    # shortening of the measures stays") no line of the older copy has the master's words any more: 0 of the 46 lines whose
    # id the master still holds (was at least 48). That an unchanged line counts as the master's is shown on the master's
    # own words in test_number_spans_compose_and_same_as_master.
    assert same == 0, "every master line is reworded since T021's review (2026-11-22); a line equal again needs a look"


# ------------------------------------------------------------------------------------------------ the brief code ---

def test_old_studio_segments_and_line_text():
    parsed = BF.parse_file("# Criteria\n\n## S\n\n- [x] **At most 8 corners.** Every room has at most **8** corners. <!-- id: c -->\n", "criteria")
    it = BF.items(parsed)[0]
    assert parsed["title"] == "Criteria", "the file's own title stays its heading"
    assert it["title"] == "At most 8 corners." and it["titled"] and it["sentence"] == "Every room has at most **8** corners."
    assert it["segments"][0] == {"t": "At most 8 corners. "} and [s["b"] for s in it["segments"] if "b" in s] == ["8"]
    assert BF.bold_numbers("**Wide bedrooms.** Bedrooms are 3.125 m wide.") == "**Wide bedrooms.** Bedrooms are **3.125 m** wide."
    assert BF.bold_numbers("**Wide bedrooms.** Bedrooms are **3.125 m** wide, 2 of them.") == "**Wide bedrooms.** Bedrooms are **3.125 m** wide, 2 of them."
    assert BF.line_text("Bedrooms are 3 m wide.", "Wide bedrooms") == "**Wide bedrooms.** Bedrooms are **3 m** wide."
    assert BF.line_text("Bedrooms are 3 m wide.") == "Bedrooms are **3 m** wide."
    assert BF.new_id("**Storage in every bedroom.** Every bedroom has a wardrobe of **1.25 m**.", set()) == "storage-bedroom-wardrobe"
    with pytest.raises(BF.BriefError):
        BF.line_text("Bedrooms are 3 m wide.", "  ")
    with pytest.raises(BF.BriefError):
        BF.line_text("", "Wide bedrooms")


@pytest.fixture()
def proj(tmp_path):
    BR.install(tmp_path)
    return tmp_path


def line_of(p, file, iid):
    return next(x for x in DF.load(BR.brief_dir(p))[file] if x["id"] == iid)


def test_studio_edits_with_titles(proj):
    v = BR.read(proj)
    assert [v["files"][f]["title"] for f in DF.FILES] == ["Criteria", "Goals", "Strategies", "Measures"]
    # since IN27 the minimum widths stand in the table Room types and the line min-room-width has no number in bold; the
    # number edited here is the maximum hall width's (before: min-room-width, "2.35 m" to "2.75 m")
    it = next(b for b in v["files"]["criteria"]["blocks"] if b.get("id") == "max-hall-width")
    assert it["title"] == "Maximum hall width." and it["titled"] and it["origin"] == "master"
    # a number by index: the title is never number 0
    r = BR.set_bold(proj, "criteria", "max-hall-width", 0, "2 m")
    # the master's hall width inside the walls (AP50: 1.875 m between the wall centre lines less the wall allowance)
    assert r["old"] == "1.725 m" and line_of(proj, "criteria", "max-hall-width")["title"] == "Maximum hall width."
    # the whole text: title and sentence; numbers typed plainly become bold
    BR.set_text(proj, "criteria", "max-corners", "Every room has at most 6 corners.", title="Few corners")
    x = line_of(proj, "criteria", "max-corners")
    assert x["text"] == "**Few corners.** Every room has at most **6** corners." and DF.numbers(x) == ["6"]
    # a new line asks for a title and a sentence
    r = BR.add_line(proj, "goals", "Bedrooms face east for **2 h** of morning sun.", section="A good layout", title="Morning sun")
    y = line_of(proj, "goals", r["id"])
    assert y["titled"] and y["title"] == "Morning sun." and DF.numbers(y) == ["2 h"] and y["section"] == "A good layout"
    with pytest.raises(BR.BriefError):
        BR.add_line(proj, "goals", "A sentence.", title="")
    with pytest.raises(BR.BriefError):
        BR.set_text(proj, "goals", r["id"], "", title="Morning sun")
    v = BR.read(proj)
    origin = {b["id"]: b["origin"] for b in v["files"]["criteria"]["blocks"] if b["kind"] == "item"}
    assert origin["max-corners"] == "changed" and origin["max-hall-width"] == "changed" and origin["min-room-area"] == "master"


def test_an_untitled_master_line_keeps_the_master_state_and_title(proj):
    fp = BR.brief_dir(proj) / "criteria.md"
    raw = fp.read_bytes().decode("utf-8")
    # the line's sentence since T021's shortening (2026-11-22); before: "Every room is one piece."
    raw2 = raw.replace("- [x] **Rooms in one piece.** The floor of every room is one connected area;",
                       "- [x] The floor of every room is one connected area;", 1)
    assert raw2 != raw
    fp.write_bytes(raw2.encode("utf-8"))
    it = next(b for b in BR.read(proj)["files"]["criteria"]["blocks"] if b.get("id") == "room-one-piece")
    assert it["origin"] == "master" and not it["titled"] and it["title"] == it["master_title"] == "Rooms in one piece."


def test_changed_lines_tell_a_title_change_from_a_number_change():
    a = "**Few corners.** At most **8** corners."
    assert BR._numbers_only(a, "**Few corners.** At most **6** corners.")
    assert not BR._numbers_only(a, "**Fewer corners.** At most **8** corners."), "a new title is a text change"
    assert not BR._numbers_only("**Up to 8 corners.** At most **8** corners.", "**Up to 6 corners.** At most **8** corners.")
    before = {"criteria.md": "## S\n\n- [x] " + a + " <!-- id: c -->\n"}
    after = {"criteria.md": "## S\n\n- [x] **Few corners.** At most **6** corners. <!-- id: c -->\n"}
    ch = BR.diff_lines(before, after)
    assert [c["change"] for c in ch] == ["number"] and BR.describe(ch) == "criteria c 8 -> 6"


def test_a_table_between_the_lines_keeps_its_rows_apart():
    """H278: the criteria's table of room types reaches the page row by row, so the left bar can draw it as a table;
    a paragraph of words still runs on in one line."""
    text = ("# Criteria\n\n## Rooms\n\n| Type | Allowed |\n|---|---|\n| Bedroom <!-- id: type-bedroom --> | [x] |\n\n"
            "Some words\nthat run on.\n\n- [x] A line **2.5 m** <!-- id: a-line -->\n")
    paras = [b["text"] for b in BF.parse_file(text, "criteria")["blocks"] if b["kind"] == "para"]
    assert paras == ["| Type | Allowed |\n|---|---|\n| Bedroom <!-- id: type-bedroom --> | [x] |", "Some words that run on."]
