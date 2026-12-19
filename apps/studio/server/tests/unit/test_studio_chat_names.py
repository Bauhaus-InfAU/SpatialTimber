"""The page's German names for the studio agent (`stc_studio.chatnames`): on a German page the agent answers in German
and names a criterion, a group, a goal, a strategy, a measure, a room, a step or a panel as the page shows it.

The table is generated (stc's name tables, and the page's own tables through the file the page's test writes), it holds
every title the page shows in German for the standard, and the agent is pointed to it only on a German turn.
"""
from __future__ import annotations

import json
import re

from stc import text as T
from stc_studio import brieffiles as BF
from stc_studio import chat as CH
from stc_studio import chatnames as CN
from stc_studio import criteria_pool as CPL
from stc_studio import view as VW

LINE = re.compile(r"^(.+?) = (.+)$")


def _parts() -> dict:
    """{heading: {English: German}} of the text the agent reads."""
    out, cur = {}, None
    for row in CN.text().splitlines():
        if row.startswith("## "):
            cur = out.setdefault(row[3:], {})
        elif cur is not None and row.strip():
            m = LINE.match(row)
            assert m, row
            assert m.group(1) not in cur, f"{row}: listed twice in its part"
            cur[m.group(1)] = m.group(2)
    return out


def _all() -> dict:
    out = {}
    for pairs in _parts().values():
        for en, de in pairs.items():
            out.setdefault(en, set()).add(de)
    return out


def test_the_table_is_generated_from_the_tables_the_page_reads():
    t = CN.table()
    en, de = T.names("en"), T.names("de")
    # stc's kinds: each pair is the table's English and German of one id, nothing else
    for kinds, _ in CN.STC_PARTS:
        for k in kinds:
            assert t[k] == {str(en[k][i]): str(de[k][i]) for i in en[k]} and t[k], k
    # the titles a project may reword: the English is the one the page compares a title with (`GET /api/texts` english)
    for k in T.TITLE_KINDS:
        assert set(t[k]) == set(T.titles_en()[k].values()), k
    # the page's kinds: the file the page's test writes from its tables, as it stands
    doc = json.loads(CN.FILE.read_text(encoding="utf-8"))
    assert doc["format"] == CN.FORMAT and doc["lang"] == "de" and "agentNames.test.ts" in doc["about"]
    for k, _ in CN.PAGE_PARTS:
        if k != "measure":
            assert t[k] == doc["names"][k] and t[k], k
    # a measures line: its English title is the standard's file's, its German the page's by the line's id
    titles = BF.master_titles("measures")
    assert t["measure"] == {titles[i]: doc["names"]["measureline"][i] for i in titles}
    assert set(t) == {k for kinds, _ in CN.STC_PARTS for k in kinds} | {k for k, _ in CN.PAGE_PARTS}
    # the text: every pair of the table whose German differs, in its part, and no line of another source
    parts = _parts()
    assert list(parts) == [h for _, h in CN.STC_PARTS] + [h for _, h in CN.PAGE_PARTS]
    want = {(a, b) for pairs in t.values() for a, b in pairs.items() if a != b}
    got = {(a, b) for pairs in parts.values() for a, b in pairs.items()}
    assert got == want
    assert "3D = 3D" not in CN.text() and "WC = WC" not in CN.text(), "a name that is the same in both languages is left out"


def test_the_table_holds_every_title_the_page_shows_in_german_for_the_standard():
    names = _all()

    def has(english: str, german: str, what: str):
        assert german in names.get(english, ()), f"{what}: {english!r} = {german!r} is missing"

    de = T.names("de")
    kinds = {"criteria": "criterion", "goals": "goal", "strategies": "strategy"}
    page = CN.page_names()
    n = 0
    for f in BF.FILES:
        parsed = BF.parse_file(BF._read(BF.master_dir() / f"{f}.md"), f)
        for b in parsed["blocks"]:
            if b["kind"] == "heading":      # a group: the page says it by `briefgroup` (web texts/titles.ts `nameSaid`)
                has(b["text"], de["briefgroup"][b["text"]], f"{f}: a group")
                n += 1
        for i, title in BF.master_titles(f).items():      # a line: by its id (`lineSaid`, `fileLineName`)
            german = de[kinds[f]][i] if f in kinds else page["measureline"][i]
            has(title, german, f"{f} {i}")
            n += 1
    assert n > 70, n
    pool = CPL.pool()
    for step in CPL.STEPS:      # the steps' mixes: a criterion by its id, its group by its English name
        for c in pool[step]:
            has(c["name"], de["pool"][c["id"]], f"pool {c['id']}")
            has(c["group"], de["poolgroup"][c["group"]], f"pool group {c['group']}")
    for row, german in de["roomtype"].items():      # the rows of the table of room types
        if row != german:
            has(row, german, "room type")
    for english, german in (("Floor", "Geschoss"), ("Apartments", "Wohnungen"), ("Walls", "Wände"), ("Design Brief", "Entwurfsvorgaben"),
                            ("Performance", "Kennwerte"), ("Options", "Varianten"), ("Tasks", "Aufträge"), ("Criteria", "Kriterien"),
                            ("Shape of rooms", "Form der Räume"), ("Access and doors", "Zugang und Türen"), ("Furniture score", "Möblierbarkeit")):
        has(english, german, "as the page shows it")
    # the names an agent once said in a German of its own are no name of the page
    said = {de for des in names.values() for de in des}
    assert not said & {"Raumform", "Erschließung und Türen", "Möblierungswert"}


def test_the_agent_is_pointed_to_the_names_only_on_a_german_turn(tmp_path):
    # the language line of a German turn names the file; the rules (every turn, every language) do not carry the table
    assert f"view/{CN.VIEW_FILE}" in CH.LANG_DE and CH.LANG_DE.startswith("The page is shown in German: answer in German.")
    assert "ids, file contents and commands stay English" in CH.LANG_DE and "\n" not in CH.LANG_DE
    assert len(CH.LANG_DE.encode("utf-8")) < 300, "a few hundred bytes per German turn"
    rules = CH.rules_text()
    assert CN.VIEW_FILE not in rules and "Zugang und Türen" not in rules and "Form der Räume" not in rules
    # the file of the agent's working folder: the view's README names it, and it is the generated text
    assert f"`{CN.VIEW_FILE}`" in VW.README and "only for a page shown in German" in VW.README
    assert 5000 < len(CN.text().encode("utf-8")) < 9000, "read once per conversation: a few thousand bytes"
    assert CN.text().startswith("# The page's German names") and "ids, file contents\nand commands stay English" in CN.text()
