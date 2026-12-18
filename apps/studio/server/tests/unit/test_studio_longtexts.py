"""The long texts in German (`stc_studio.longtexts`): the English read from the files that hold it, the German of
stc.text paired with it by key, a text whose English changed held back, and what GET /api/texts hands the page."""
import json
import re

from stc import text as stc_text
from stc_studio import app
from stc_studio import brieffiles as BF
from stc_studio import criteria_pool as CP
from stc_studio import longtexts as L
from stc_studio import shafts

BOLD = re.compile(r"\*\*([^*]+)\*\*")
NBSP = "\u00a0"


def test_the_english_is_read_from_the_files_that_hold_it():
    en = L.english()
    master = BF._master_items()
    for f in BF.FILES:                                   # a line's sentence, after its title, as the brief's list shows it
        assert {k.split("/", 1)[1] for k in en if k.startswith(f + "/")} - {shafts.LINE} == set(master[f])
        for i, b in master[f].items():
            assert en[f"{f}/{i}"] == b["sentence"] and b["title"] not in en[f"{f}/{i}"]
        assert en[f"intro/{f}/0"].startswith("This file ")
    assert en["criteria/max-hall-width"] == "A hall is at most **1.725 m** wide."
    assert en["paras/criteria/0"].startswith("The types of room and zone a plan may hold") and "|" not in en["paras/criteria/0"]
    assert [k for k in en if k.startswith("paras/")] == ["paras/criteria/0"]          # the table itself is no paragraph
    assert en["measures/shafts"] == shafts.TEXT
    pool = CP.pool()
    for step in CP.STEPS:
        for c in pool[step]:
            assert en[f"pool/line/{c['id']}"] == c["line"] and en[f"pool/how/{c['id']}"] == c["how"]
    assert {k: en[f"pool/cost/{k}"] for k in pool["costs"]} == pool["costs"]


def test_a_text_whose_english_changed_is_held_back(monkeypatch):
    en = L.english()
    key = "criteria/max-hall-width"
    monkeypatch.setattr(stc_text, "long_texts", lambda lang="de": {key: "Ein Flur ist höchstens **1,725 m** breit.", "goals/gone": "x", "cell/any": "beliebig"})
    monkeypatch.setattr(stc_text, "long_stamps", lambda lang="de": {key: stc_text.stamp_of(en[key]), "goals/gone": "00000000"})
    assert L.stale() == ["goals/gone"]                                   # no such English text
    t = L.table("de")
    assert t["en"] == {key: en[key]} and t["de"] == {key: "Ein Flur ist höchstens **1,725 m** breit."}
    assert t["cells"]["any"] == "beliebig" and t["cells"]["Living room"] == "Wohnzimmer" and t["cells"]["Storage room"] == "Abstellraum"
    monkeypatch.setattr(stc_text, "long_stamps", lambda lang="de": {key: stc_text.stamp_of(en[key] + " More.")})
    assert L.stale() == [key, "goals/gone"] and L.table("de")["en"] == {}             # the English is another now
    assert L.table("en") is None
    assert stc_text.stamp_of("a  b\n c") == stc_text.stamp_of("a b c") != stc_text.stamp_of("a b d")


def test_no_german_text_is_stale_and_the_route_hands_the_pairs(monkeypatch, tmp_path):
    assert L.stale() == []
    monkeypatch.setitem(app._state, "routes", {})
    st, _ct, data = app.call_route("GET", "/api/texts", {"lang": "de"}, None)
    d = json.loads(data)
    assert st == 200 and set(d["long"]) == {"en", "de", "cells"}
    assert list(d["long"]["en"]) == list(d["long"]["de"]) and set(d["long"]["de"]) <= set(stc_text.long_texts("de"))
    assert all(isinstance(v, str) and v for part in d["long"].values() for v in part.values())
    assert len(data) < 220_000 and len(json.dumps(d["long"], ensure_ascii=False).encode("utf-8")) < 60_000      # the whole answer, the long texts in it
    en = json.loads(app.call_route("GET", "/api/texts", {"lang": "en"}, None)[2])
    assert "long" not in en                                                # English needs none: the files hold it


def test_a_german_sentence_keeps_the_numbers_of_its_english():
    """A German text keeps the bold numbers of its English in the same order (a decimal comma, a no-break space before
    the unit), so the n-th number the page edits is the n-th of the file; the numbers outside the bold are the same too."""
    en, de = L.english(), stc_text.long_texts("de")
    for k, g in de.items():
        if k.startswith("cell/"):
            continue
        e = en[k]
        assert [b.replace(",", ".").replace(NBSP, " ") for b in BOLD.findall(g)] == BOLD.findall(e), k
        plain_en = sorted(re.findall(r"\d+(?:\.\d+)?", BOLD.sub("", e)))
        assert sorted(x.replace(",", ".") for x in re.findall(r"\d+(?:,\d+)?", BOLD.sub("", g))) == plain_en, k
        assert "\u2014" not in g and not re.search(r"\d (?:m²|m|%)(?![\w²])", g), k           # no em dash; the unit kept on its line
        assert g.strip() == g and "  " not in g and g != e, k
    if "pool/how/north" in de:
        assert de["pool/how/north"].count(";") == 1          # the card reads what a criterion waits for after the ";"


def test_every_long_text_has_its_german():
    """Complete: every text `english()` reads has its German, no German is without its English, and every word of the
    standard's room types table has its German."""
    en, de = L.english(), stc_text.long_texts("de")
    assert sorted(k for k in de if not k.startswith("cell/")) == sorted(en) and len(en) == 110
    assert set(stc_text.long_stamps("de")) == set(en)
    t = L.table("de")
    assert list(t["en"]) == list(en) and t["de"] == {k: de[k] for k in en}
    table = [b["text"] for b in BF.parse_file(BF._read(BF.master_dir() / "criteria.md"), "criteria")["blocks"] if b["kind"] == "para" and b["text"].startswith("|")][0]
    words = {re.sub(r"<!--.*?-->", "", c).strip() for row in table.splitlines() for c in row.strip().strip("|").split("|")}
    words = {w for w in words if re.search(r"[A-Za-z]", w) and not re.fullmatch(r"\[[ x]\]", w)}
    assert words <= set(t["cells"]) and len(words) == 26, sorted(words - set(t["cells"]))
