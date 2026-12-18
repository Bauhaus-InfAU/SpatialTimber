"""The long texts of the page in German (the sentences of the standard's criteria, goals, strategies and measures, the
paragraphs of those files, the room types table's words, the pool of criteria of the step cards, the Shafts line).

English is what the files hold and stays the one source: `english()` reads every text from where it lives (the
standard's four files through `brieffiles`, `criteria_pool.json`, `shafts.TEXT`). The German lives in stc.text's
`long_de.json`, by the same keys, each with the stamp of the English it was written for. `table("de")` pairs the two
for the page (GET /api/texts `long`): {en: {key: English}, de: {key: German}}, only the keys whose German is there and
whose stamp is still the English's, so a text whose English changed shows English until its German is reviewed. The
page shows the German of a line while the line's own text is the English handed here (apps/studio/web/src/texts/
long.ts). Nothing German is written to a file of the standard, the pool or a project.

Keys: "<file>/<line id>" (a line's sentence, after its title; "measures/shafts": the Shafts line), "intro/<file>/<n>"
and "paras/<file>/<n>" (a file's paragraphs before its first heading and between its lines, counted from 0; a table
is no paragraph), "cell/<English>" (a word of the room types table), "pool/line/<id>", "pool/how/<id>",
"pool/cost/<cost>".
"""
from __future__ import annotations

from stc import text as stc_text

from . import brieffiles as BF
from . import criteria_pool as CP


def english() -> dict:
    """{key: English} of every long text but the table's cells, each read from its own file."""
    out: dict = {}
    for f in BF.FILES:
        parsed = BF.parse_file(BF._read(BF.master_dir() / f"{f}.md"), f)
        for b in BF.items(parsed):
            if b.get("id"):
                out[f"{f}/{b['id']}"] = b["sentence"]
        for n, p in enumerate(parsed["intro"]):
            out[f"intro/{f}/{n}"] = p
        paras = [b["text"] for b in parsed["blocks"] if b["kind"] == "para" and not b["text"].lstrip().startswith("|")]
        for n, p in enumerate(paras):
            out[f"paras/{f}/{n}"] = p
    from . import shafts
    out[f"measures/{shafts.LINE}"] = shafts.TEXT
    pool = CP.pool()
    for step in CP.STEPS:
        for c in pool[step]:
            out[f"pool/line/{c['id']}"] = c["line"]
            out[f"pool/how/{c['id']}"] = c["how"]
    for k, v in pool["costs"].items():
        out[f"pool/cost/{k}"] = v
    return out


def cells(lang: str) -> dict:
    """{English: text in `lang`} of the room types table's words: the head's and the cells' own words from the long
    texts ("cell/<English>"), a room type's and a zone's name from stc.text's name tables, so each name has one place."""
    names = stc_text.names(lang)
    out = {en: names["roomtype"][t] for t, en in stc_text.names("en")["roomtype"].items()}
    out.update({z: names["roomshort"][z] for z in ("Loggia", "Storage room")})
    out.update({k[len("cell/"):]: v for k, v in stc_text.long_texts(lang).items() if k.startswith("cell/")})
    return out


def stale(lang: str = "de") -> list:
    """The keys of `lang`'s long texts that cannot be shown: no such English text, or the English has changed since
    the text was written (its stamp is another). The tests hold this empty."""
    en, stamps = english(), stc_text.long_stamps(lang)
    return sorted(k for k in stc_text.long_texts(lang) if not k.startswith("cell/") and (k not in en or stamps.get(k) != stc_text.stamp_of(en[k])))


def table(lang: str) -> dict | None:
    """What GET /api/texts hands the page as `long` for `lang`: {en, de, cells}; None for English, which needs none."""
    if lang == "en":
        return None
    en, texts, bad = english(), stc_text.long_texts(lang), set(stale(lang))
    keys = [k for k in en if k in texts and k not in bad]
    return {"en": {k: en[k] for k in keys}, lang: {k: texts[k] for k in keys}, "cells": cells(lang)}
