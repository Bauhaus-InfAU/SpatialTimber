"""The server's sentences in English and German (ui's language contract, APP_RULES 32): each sentence has a code, its
English and German templates live in text/en.json and text/de.json, and the server sends the English `text` as ever
with the `code` and raw `params` beside it; the page says it in German with ui's serverText, from the German table
the page gets at /api/app/texts.

The template syntax is ui's (ui/src/codes.ts): `{name}` the value as sent, `{name|one|other}` the word by the number.
This server uses only those two; numbers it fills are already in the form they are written."""
from __future__ import annotations

import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
TABLES = {lang: json.loads((HERE / "text" / f"{lang}.json").read_text(encoding="utf-8")) for lang in ("en", "de")}
SLOT = re.compile(r"\{(\w+)(?:\|([^|{}]*)\|([^|{}]*))?\}")


def fill(tpl: str, params: dict) -> str:
    def one(m):
        key, a, b = m.group(1), m.group(2), m.group(3)
        if key not in params:
            return m.group(0)
        v = params[key]
        if a is not None:
            return a if v == 1 else b
        return str(v)
    return SLOT.sub(one, tpl)


def say(code: str, params: dict | None = None, lang: str = "en") -> str:
    """The sentence of `code` in `lang` (English when the language has no template)."""
    tpl = TABLES[lang].get(code) or TABLES["en"][code]
    return fill(tpl, params or {})


def msg(code: str, **params) -> dict:
    """What the page gets: the English text, the code and its raw values."""
    return {"text": say(code, params), "code": code, "params": params}


class Said(ValueError):
    """An error whose words are a sentence of the tables: str() is its English, `.say` the sentence for the page."""

    def __init__(self, code: str, **params):
        self.say = msg(code, **params)
        super().__init__(self.say["text"])
