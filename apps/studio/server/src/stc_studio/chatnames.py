"""The page's German names for the studio agent (the chat on a page shown in German).

On a German page the agent answers in German (`chat.LANG_DE`). The names the page shows (a criterion's title, a group
of the Design Brief, a goal, a strategy, a measure, a criterion of a step's mix, a room, a step, a panel) have their
German in the page's tables, and an agent that translates them itself says other words than the architect reads
("Raumform" where the panel says "Form der Räume"). This module gives it the page's own: English to German, by kind.

Nothing here is written by hand. Two sources, the ones the page itself reads:

- stc's name tables (`stc.text.names`, what `GET /api/texts` hands the page): the criteria, goals and strategies by
  their line (the English title is the standard's), the headings of the brief's files, the pool of the steps'
  criteria and its groups, the rooms, the apartment types;
- the page's own tables (apps/studio/web/src/texts): the steps, the views, the sections of the building, the panels,
  the brief's files and the lines of the measures file. The page's test `tests/agentNames.test.ts` writes them into
  `chat_names_page.json` beside this module and fails when the file is not current.

How the agent gets it: as the file `view/names_de.md` of its working folder (`view._write`), which the language line
of a German turn points to. The line costs a few hundred bytes per German turn, the table is read once per
conversation, and an English turn carries neither. Ids, file contents and commands stay English: only what the
architect reads (the agent's answer, a card's words) uses these names.
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from . import formats as FM

FILE = Path(__file__).with_name("chat_names_page.json")
FORMAT = "stc-studio-chat-names@1"
VIEW_FILE = "names_de.md"

# stc's tables in the order the text lists them: (kinds, the heading of their part)
STC_PARTS = ((("criterion",), "Criteria (a line's title)"),
             (("briefgroup",), "Groups of the Design Brief's files (a heading)"),
             (("goal",), "Goals"),
             (("strategy",), "Strategies"),
             (("pool",), "Criteria of the steps' mixes (Floor, Apartments)"),
             (("poolgroup",), "Groups of those criteria"),
             (("roomtype", "room"), "Rooms"),
             (("aptlong",), "Apartment types"))
# the page's own tables: (kind in chat_names_page.json, heading)
PAGE_PARTS = (("measure", "Measures (a line's title in the Design Brief)"),
              ("measureshown", "Measures as the Performance panel and the plan name them"),
              ("step", "Steps and tabs"),
              ("view", "Views"),
              ("section", "Sections of the building"),
              ("panel", "Panels and parts of the page"),
              ("file", "Files of the Design Brief"))

HEAD = """# The page's German names

For a page shown in German. When you answer in German, name these things with the German given here: it is what the
page shows. Never translate such a name yourself. A title that is not listed (a line the project added or reworded)
stays as it is written. Only what the architect reads changes (your answer, the words of a card): ids, file contents
and commands stay English. Each line: English = German.
"""


@lru_cache(maxsize=1)
def page_names() -> dict:
    """{kind: {English: German}} of the page's own tables (`measureline` by a measures line's id), as its test wrote
    them."""
    doc = json.loads(FILE.read_text(encoding="utf-8"))
    if not FM.same(doc.get("format"), FORMAT) or not isinstance(doc.get("names"), dict):
        raise ValueError(f"{FILE.name}: not a {FORMAT} file")
    return doc["names"]


def stc_pairs(kind: str, lang: str = "de") -> dict:
    """{English name: name in `lang`} of one of stc's name tables (a table by id gives its English names as keys)."""
    from stc import text as T
    en, lo = T.names("en")[kind], T.names(lang)[kind]
    return {str(en[k]): str(lo[k]) for k in en}


def measure_pairs() -> dict:
    """{English title of a line of the standard's measures file: its German on the page}, by the line's id; a line the
    page has no German for is left out."""
    from . import brieffiles as BF
    de = page_names()["measureline"]
    return {en: de[i] for i, en in BF.master_titles("measures").items() if en and de.get(i)}


def table() -> dict:
    """{kind: {English: German}}: every kind of `STC_PARTS` and `PAGE_PARTS`."""
    out = {}
    for kinds, _ in STC_PARTS:
        for k in kinds:
            out[k] = stc_pairs(k)
    page = page_names()
    for k, _ in PAGE_PARTS:
        out[k] = measure_pairs() if k == "measure" else dict(page[k])
    return out


@lru_cache(maxsize=1)
def text() -> str:
    """The table as the agent reads it (`view/names_de.md`): one part per kind, `English = German`, a name that is
    the same in both languages and a pair already listed in its part left out."""
    t = table()
    parts = [HEAD]
    for kinds, head in STC_PARTS + tuple(((k,), h) for k, h in PAGE_PARTS):
        rows: dict = {}
        for k in kinds:
            for en, de in t[k].items():
                if en != de and en not in rows:
                    rows[en] = de
        if rows:
            parts.append(f"## {head}\n\n" + "\n".join(f"{en} = {de}" for en, de in rows.items()) + "\n")
    return "\n".join(parts)
