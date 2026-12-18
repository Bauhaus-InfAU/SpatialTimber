"""stc's sentences and names in two languages, English and German.

English is the source. Every text stc returns stays as it is, byte for byte; beside it goes a `code` and its `params`
(raw values, never formatted), and this package says the sentence of a code in either language:

    say("stretch.too_far", {}, "de")                     -> "Streckung über 3,75 m"
    say("problem.R2", {"room": "Bedroom", "nr": " 2", "v": 8.5, "p": 9}, "de")
                                                         -> "Schlafzimmer 2: 8,5 m², mindestens 9 m²"

The sentences live in `en.json` and `de.json` of this folder (`sentences`: a template per code; `names`: a name per
id, by kind). The template syntax is the contract with the pages' renderer (`ui/src/codes.ts` `fillTemplate`,
ui/README.md "Templates of a server's sentences"); `fill` mirrors it and `ui/tests/lang-golden.json` holds the examples
both must give:

    {name}              the value as sent: a string as it is, a number with as many digits as sent, a list joined
    {name:kind}         through a kind: num, m, m2, pct, duration, list, room, apt, or a name table's kind
    {name:kind:2}       the same with 2 digits (num, m, m2, pct)
    {name|one|other}    the word for one or for many, by the number in `name`

A slot without a value stays as written. A code without German says the English. A server hands `table(lang)` and
`names(lang)` to its page, which shows `serverText(msg, table, lang, names)`.

The rule: an English string stc returns never changes without the template of its code in `en.json` changing with it
(the tests hold each pair together), and `de.json` has the same codes with the same slots.

This package imports nothing of stc: only the two files.
"""
from __future__ import annotations

import json
import math
import re
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from pathlib import Path

LANGS = ("en", "de")
DASH = "–"
# the slot of a template, as ui/src/codes.ts reads it (ASCII names, as JavaScript's \w)
SLOT = re.compile(r"\{(\w+)(?:\|([^|{}]*)\|([^|{}]*)|:(\w+)(?::(~?\d+|\w+))?)?\}", re.ASCII)
_DIGITS = {"m": 2, "m2": 1, "pct": 0}
_UNIT = {"m": "m", "m2": "m²"}
_APT = re.compile(r"(\d+)r")
_HERE = Path(__file__).resolve().parent


@lru_cache(maxsize=None)
def _doc(lang: str) -> dict:
    if lang not in LANGS:
        raise ValueError(f"language {lang!r}: one of {', '.join(LANGS)}")
    with open(_HERE / f"{lang}.json", encoding="utf-8") as f:
        return json.load(f)


# ------------------------------------------------------------------------------------------------- the tables --

def table(lang: str = "en") -> dict:
    """{code: template} of `lang`: its own sentences, the English for a code without one (so a page never lacks a
    code). The German alone, as written: `own("de")`."""
    return dict(_doc("en")["sentences"], **_doc(lang)["sentences"])


def own(lang: str = "de") -> dict:
    """{code: template} as `lang`'s file has it, without the English filled in: what a page takes as its German table
    (`serverText` shows the English `text` for a code that is not in it)."""
    return dict(_doc(lang)["sentences"])


def names(lang: str = "en") -> dict:
    """{kind: {id: name}} in `lang`, the English for an id without one: the name tables a template's slot reads
    (`{c:criterion}`), in the shape the page's `serverText` takes. Kinds: `room` (a plan's room type, as ui's
    `roomName`), `roomtype` (the nine types as the room types table shows them), `roomtypeid` (the same by the table's
    row ids), `roomshort` (a room's label on the canvas), `apt` and `aptlong` (apartment types), `fit`, `criterion`
    (the criteria lines' titles), `rule` (the checker's rules), `measure`."""
    en, lo = _doc("en")["names"], _doc(lang)["names"]
    return {k: dict(t, **(lo.get(k) or {})) for k, t in en.items()}


def codes() -> list:
    """Every code, in the order of en.json."""
    return list(_doc("en")["sentences"])


def missing(lang: str = "de") -> list:
    """What English has and `lang` lacks: codes as they are, names as "names.<kind>.<id>"."""
    lo = _doc(lang)
    out = [c for c in _doc("en")["sentences"] if c not in lo["sentences"]]
    for k, t in _doc("en")["names"].items():
        out += [f"names.{k}.{i}" for i in t if i not in (lo["names"].get(k) or {})]
    return out


def slots(template: str) -> set:
    """The names of a template's slots."""
    return {m.group(1) for m in SLOT.finditer(template)}


# ---------------------------------------------------------------------------------------------------- numbers --

def _is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _as_number(v) -> float:
    """JavaScript's Number(v) for what a server sends: a number, or a string that is one; else NaN."""
    if _is_num(v):
        return v
    if isinstance(v, str):
        try:
            return float(v) if v.strip() else 0.0
        except ValueError:
            return math.nan
    return math.nan


def _js(v) -> str:
    """A number as JavaScript's String() writes it (3, 3.5, 0.00001, 1e-7)."""
    if isinstance(v, int):
        return str(v)
    if not math.isfinite(v):
        return "NaN" if math.isnan(v) else ("Infinity" if v > 0 else "-Infinity")
    if v == int(v) and abs(v) < 1e21:
        return str(int(v))
    r = repr(float(v))
    if "e" not in r:
        return r
    if 1e-6 <= abs(v) < 1e21:
        return format(Decimal(r), "f")
    mant, exp = r.split("e")
    return f"{mant}e{'+' if int(exp) >= 0 else '-'}{abs(int(exp))}"


def _sent(v) -> int:
    """The digits after the point as sent, at most 6."""
    return min(len((_js(v).split(".") + [""])[1]), 6)


def num(v, digits: int = 0, lang: str = "en") -> str:
    """A number in `lang` as ui's `num`: `digits` after the point, rounded half away from zero on the number as it is
    written, a decimal comma in German, thousands grouped from 1,000 on in English and from 10 000 on in German. NaN and
    infinity give "–"."""
    v = _as_number(v)
    if not math.isfinite(v):
        return DASH
    d = Decimal(str(v) if isinstance(v, int) else repr(float(v))).quantize(Decimal(1).scaleb(-int(digits)), rounding=ROUND_HALF_UP)
    s = format(d, ",f" if abs(v) >= (10000 if lang == "de" else 1000) else "f")
    return s.translate(str.maketrans(",.", ".,")) if lang == "de" else s


def pct(share, digits: int = 0, lang: str = "en") -> str:
    """A share 0..1 as a percentage: "42 %", "37,5 %"."""
    share = _as_number(share)
    return num(share * 100, digits, lang) + " %" if math.isfinite(share) else DASH


def unit(v, digits: int, u: str, lang: str = "en") -> str:
    v = _as_number(v)
    return f"{num(v, digits, lang)} {u}" if math.isfinite(v) else DASH


def duration(seconds, lang: str = "en") -> str:
    """Seconds as ui's `duration`: "45 s", "2 min 30 s" under 10 min, "3 min", "1 h 20 min"."""
    seconds = _as_number(seconds)
    if not math.isfinite(seconds) or seconds < 0:
        return DASH
    s = int(math.floor(seconds + 0.5))
    if s < 60:
        return f"{s} s"
    if s < 600:
        m, r = divmod(s, 60)
        return f"{m} min {r} s" if r else f"{m} min"
    m = int(math.floor(s / 60 + 0.5))
    if m < 60:
        return f"{m} min"
    h, r = divmod(m, 60)
    return f"{num(h, 0, lang)} h {r} min" if r else f"{num(h, 0, lang)} h"


def listed(items, lang: str = "en") -> str:
    """Items as one list: "A, B and C" / "A, B und C"."""
    items = [str(x) for x in items]
    if len(items) < 2:
        return items[0] if items else ""
    return ", ".join(items[:-1]) + (" und " if lang == "de" else " and ") + items[-1]


def room_name(type_: str, lang: str = "en") -> str:
    """A room type's name as ui's `roomName`: German from the `room` table, English as given."""
    return _doc("de")["names"]["room"].get(type_, type_) if lang == "de" else type_


def apt_type(i: str, lang: str = "en") -> str:
    """An apartment type's short name as ui's `aptType`: "2r", in German "2 Zi."."""
    m = _APT.fullmatch(i)
    return f"{m.group(1)} Zi." if m and lang == "de" else i


# ---------------------------------------------------------------------------------------------------- filling --

def fill(template: str, params: dict | None = None, lang: str = "en", names: dict | None = None) -> str:
    """`template` filled with `params` in `lang`: ui's `fillTemplate`. `names`: {kind: {id: name}} for a slot of a
    kind that is not one of the fixed ones (an id without a name shows the id; without `names` every id shows).
    A slot without a value (absent, or None) stays as written."""
    params = params or {}

    def one(m: re.Match) -> str:
        key, sing, plur, kind, dg = m.groups()
        v = params.get(key)
        if v is None:
            return m.group(0)
        if sing is not None:
            return sing if _as_number(v) == 1 else (plur or "")
        d = _digits(dg, v)
        if not kind:
            if _is_num(v):
                return num(v, _sent(v), lang)
            return listed(v, lang) if isinstance(v, (list, tuple)) else _text(v)
        if kind == "num":
            x = _as_number(v)
            return num(x, d if d is not None else (_sent(x) if math.isfinite(x) else 0), lang)
        if kind in _UNIT:
            return unit(v, d if d is not None else _DIGITS[kind], _UNIT[kind], lang)
        if kind == "pct":
            return pct(v, d if d is not None else _DIGITS["pct"], lang)
        if kind == "duration":
            return duration(v, lang)
        if kind == "list":
            items = [_text(x) for x in v] if isinstance(v, (list, tuple)) else [_text(v)]
            if dg and not re.fullmatch(r"~?\d+", dg):   # {name:list:kind}: each id named through kind, then joined
                items = [_named(dg, x, lang, names) for x in items]
            return listed(items, lang)
        return _named(kind, _text(v), lang, names)
    return SLOT.sub(one, template)


def _digits(dg, v):
    """The digits of a slot: "2" is 2; "~1" is 1 unless the value rounded to 1 digit is whole, then 0; a word (the
    item kind of a list) or nothing gives None (the kind's own digits)."""
    if dg is None or not re.fullmatch(r"~?\d+", dg):
        return None
    if dg[0] != "~":
        return int(dg)
    n, x = int(dg[1:]), _as_number(v)
    if not math.isfinite(x):
        return n
    q = Decimal(str(x) if isinstance(x, int) else repr(float(x))).quantize(Decimal(1).scaleb(-n), rounding=ROUND_HALF_UP)
    return 0 if q == q.to_integral_value() else n


def _named(kind: str, v: str, lang: str, names: dict | None) -> str:
    """An id named through `kind`: room and apt by their own rules, any other kind from the name tables."""
    if kind == "room":
        return room_name(v, lang)
    if kind == "apt":
        return apt_type(v, lang)
    return ((names or {}).get(kind) or {}).get(v, v)


def _text(v) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    return _js(v) if _is_num(v) else str(v)


def say(code: str, params: dict | None = None, lang: str = "en", names: dict | None = None) -> str:
    """The sentence of `code` in `lang`, filled with `params`. A code without German says the English; an unknown code
    raises KeyError. `names`: the name tables (default: stc's own, `names(lang)`)."""
    en = _doc("en")["sentences"]
    if code not in en:
        raise KeyError(code)
    tpl = _doc(lang)["sentences"].get(code)
    if tpl is None:
        tpl, lang = en[code], "en"
    return fill(tpl, params, lang, _names(lang) if names is None else names)


def say_or(text: str, code: str | None = None, params: dict | None = None, lang: str = "en", names: dict | None = None) -> str:
    """`say`, falling back to the English `text`: for a stored record without a code or with one this version does not
    know. In English a record's own `text` is what it says (as the pages show it)."""
    if lang == "en" or not code or code not in _doc("en")["sentences"]:
        return text
    return say(code, params, lang, names)


@lru_cache(maxsize=None)
def _names_cached(lang: str) -> dict:
    return names(lang)


def _names(lang: str) -> dict:
    return _names_cached(lang)


def message(text: str, code: str | None = None, params: dict | None = None) -> dict:
    """{text, code, params}: a sentence as a server sends it (ui's `ServerText`), `code` None where it has none."""
    return {"text": text, "code": code, "params": dict(params or {})}
