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

How a sentence gets its code where it is worded (merge 2): the f-string stays and is wrapped, `coded(f"...", code,
n=3)`, which gives the same string as a `Coded` (a `str` that knows its code and values, only if the template gives the
string again); `joined` keeps the parts of a sentence made of several; `matched` names words made elsewhere by their
pattern (`checkwords`: the checker's own words of the three stamped files); `failures` says a check's FAIL lines
anew, in plain sentences of both languages. `message_of` and `messages_of` read the
code where an answer is built: `{text, code, params}`, beside the English field as `<field>_code` or `<field>_codes`.

The long texts (the sentences of the standard's criteria, goals, strategies and measures, the studio's pool) have
their German in `long_de.json`, by key, with the stamp of the English each was written for (`long_texts`,
`long_stamps`, `stamp_of`). Their English is not kept here: it is read from the files that hold it.

This package imports nothing of stc: only its own files.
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
    (the criteria lines' titles), `rule` (the checker's rules), `measure`, `piece` (the furniture engine's pieces: the
    English sentences show the engine's own ids, the German the names of ui's `PIECES`), `jobstate` (a job's states,
    English by their ids), `roomlow` and `roomthe` (a room inside a sentence, by its name in small letters: "living
    room", and the same with its article, "the living room"; German has the room's name for both). The titles a page shows by id: `goal` and `strategy` (the
    standard's goals and strategies, as `criterion`), `briefgroup` (the headings of the standard's four files, by the
    English heading), `pool` and `poolgroup` (the studio's pool of criteria of the Floor and Apartments steps, by a
    criterion's id and by a group's English name), `briefpart` (the parts of a brief a check's line can lack, by the
    checker's ids: orientation, edges, entrance, apartment_type; English names them for a reader, "apartment type"),
    `piecename` (the furniture pieces with ui's English names too, for a plain sentence: `failures`), `regdocument` and
    `regrule` (a regulation document the studio holds and the number of its rule with a word in it, by their English),
    `city` (the cities of the studio's site picker, by their English name),
    `cellrow`, `cellcolumn`, `cellheading` and `cellvalue` (the table Room types as a card and a compliance table name its
    rows, its columns, a column's heading and what a cell holds; `cellvalue` also on and off), `step` and `stepsource`
    (the studio's three steps and the sources of Apartments, by their English)."""
    en, lo = _doc("en")["names"], _doc(lang)["names"]
    return {k: dict(t, **(lo.get(k) or {})) for k, t in en.items()}


# the kinds whose names are the titles of lines a project may reword (the standard's criteria, goals and strategies)
TITLE_KINDS = ("criterion", "goal", "strategy")


def titles_en() -> dict:
    """{kind: {id: English title}} of `TITLE_KINDS`: what a page compares a line's title with before it shows the
    title in another language. A title that is the table's English (the standard's, unchanged) is shown by its id; a
    title a project reworded, or a line of its own, stays as written."""
    en = _doc("en")["names"]
    return {k: dict(en[k]) for k in TITLE_KINDS}


# --------------------------------------------------------------------------------------------- the long texts --

def stamp_of(text: str) -> str:
    """The stamp of an English text: eight hex digits of the SHA-1 of its words, spaces and line breaks counted as
    one space. `long_de.json` keeps the stamp of the English each German text was written for."""
    import hashlib
    return hashlib.sha1(" ".join(str(text).split()).encode("utf-8")).hexdigest()[:8]


@lru_cache(maxsize=None)
def _long(lang: str) -> dict:
    p = _HERE / f"long_{lang}.json"
    if not p.is_file():
        return {"texts": {}, "of": {}}
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def long_texts(lang: str = "de") -> dict:
    """{key: text} of the long texts in `lang` (`long_<lang>.json`; English has no such file, its texts are read from
    their own files): the sentences of the standard's criteria, goals, strategies and measures ("criteria/<line id>"
    and so on), the paragraphs over and between their lines ("intro/<file>/<n>", "paras/<file>/<n>", counted from 0),
    the words of the room types table ("cell/<English cell>") and the studio's pool of criteria ("pool/line/<id>",
    "pool/how/<id>", "pool/cost/<cost>"). A sentence keeps the bold numbers of its English, in the same order."""
    if lang not in LANGS:
        raise ValueError(f"language {lang!r}: one of {', '.join(LANGS)}")
    return dict(_long(lang).get("texts") or {})


def long_stamps(lang: str = "de") -> dict:
    """{key: stamp} beside `long_texts(lang)`: `stamp_of` the English each text was written for (none for a table
    cell, whose key is its English). A text whose English has changed since is not shown until it is reviewed and
    its stamp set anew."""
    return dict(_long(lang).get("of") or {})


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

def fill(template: str, params: dict | None = None, lang: str = "en", names: dict | None = None,
         table: dict | None = None) -> str:
    """`template` filled with `params` in `lang`: ui's `fillTemplate`. `names`: {kind: {id: name}} for a slot of a
    kind that is not one of the fixed ones (an id without a name shows the id; without `names` every id shows).
    A slot without a value (absent, or None) stays as written. A slot whose value is a whole sentence
    (`{text, code, params}`) shows that sentence: its code's template from `table` ({code: template} of `lang`),
    filled in turn; its English `text` when the table has no such code. `{name:commas}` joins a list by commas alone,
    without "and"; `{name:commas:kind}` names each id first."""
    params = params or {}

    def one(m: re.Match) -> str:
        key, sing, plur, kind, dg = m.groups()
        v = params.get(key)
        if v is None:
            return m.group(0)
        if isinstance(v, dict):
            t = (table or {}).get(v.get("code")) if v.get("code") else None
            return str(v.get("text", "")) if t is None else fill(t, v.get("params"), lang, names, table)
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
        if kind == "commas":
            items = [_text(x) for x in v] if isinstance(v, (list, tuple)) else [_text(v)]
            if dg and not re.fullmatch(r"~?\d+", dg):
                items = [_named(dg, x, lang, names) for x in items]
            return ", ".join(items)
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
    """An id named through `kind`: room and apt by their own rules, any other kind from the name tables. As in ui, an
    id without a name of its own that ends in a space and digits ("Bedroom 2") takes its base's name and keeps the
    number; when the base has no name either, the id is shown."""
    def one(x):
        if kind == "room":
            n = room_name(x, lang)
            return None if n == x and lang != "en" else n
        if kind == "apt":
            return apt_type(x, lang)
        return ((names or {}).get(kind) or {}).get(x)
    n = one(v)
    if n is not None:
        return n
    m = re.fullmatch(r"(.*\S) (\d+)", v)
    base = one(m.group(1)) if m else None
    return f"{base} {m.group(2)}" if base is not None else v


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
    return fill(tpl, params, lang, _names(lang) if names is None else names, _doc(lang)["sentences"])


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


# ------------------------------------------------------------------------------ a sentence that knows its code --

class Coded(str):
    """An English sentence that knows its code: a `str` (equal to, hashed as and written to JSON as its English
    words), with `code` and `params` for `say`, and for a sentence joined from several (`joined`) its `parts`. Made by
    `coded` where the sentence is worded, read by `message_of` where an answer is built: the words travel through the
    code between the two as they always did. Any string operation on it (an f-string around it, a slice, `str()`)
    gives a plain `str` again, so a sentence changed on its way loses its code and stays English, never a wrong German."""
    code: str | None = None
    params: dict
    parts: list | None = None


def strict() -> bool:
    """Whether a `coded` sentence that its template does not give again raises (`STC_TEXT_STRICT=1`: the tests) or just
    stays without its code (a server)."""
    import os
    return os.environ.get("STC_TEXT_STRICT") == "1"


def coded(text: str, code: str, params: dict | None = None, **more) -> str:
    """`text` as a `Coded` with `code` and `params` (also given as keywords), when the code's English template filled
    with them gives `text` again, byte for byte; else `text` as it is, without a code (and an AssertionError where
    `strict()`). The English is the caller's own string, never the template's: a template that drifts costs the code,
    not the sentence."""
    return _coded(text, code, dict(params or {}, **more), strict())


def _coded(text: str, code: str, params: dict, raises: bool) -> str:
    try:
        ok = say(code, params, "en") == text
        if not ok:
            # a whole number from 1,000 on that the sentence writes without grouping ("1500 interiors") is sent as it
            # is written, so the template gives the sentence again (the English of a server never changes for a code)
            alt = {k: (str(v) if isinstance(v, int) and not isinstance(v, bool) and abs(v) >= 1000 else v) for k, v in params.items()}
            if alt != params and say(code, alt, "en") == text:
                params, ok = alt, True
    except KeyError:
        ok = False
    if not ok:
        if raises:
            raise AssertionError(f"stc.text: the code {code!r} with {params!r} does not say {text!r}")
        return text
    out = Coded(text)
    out.code, out.params = code, params
    return out


_INT = re.compile(r"-?\d+")
_DEC = re.compile(r"-?\d+\.\d+")


def _read_value(v: str):
    """A matched group as the value a template writes the same again: a whole number, a decimal number, else the words."""
    if _INT.fullmatch(v) and str(int(v)) == v:
        return int(v)
    if _DEC.fullmatch(v) and _js(float(v)) == v:
        return float(v)
    return v


def matched(text: str, table) -> str:
    """`text` with the code of the first row of `table` that reads it: for words made elsewhere (another process, a
    file whose bytes must not change), named by their pattern. `table`: [(compiled pattern with named groups, code)];
    a row reads `text` when its pattern matches all of it and the code's English, filled with the groups (a number as a
    number), gives `text` again. No row: `text` as it is, without a code (never an error)."""
    if not isinstance(text, str) or isinstance(text, Coded):
        return text
    for rx, code in table:
        m = rx.fullmatch(text)
        if m is None:
            continue
        out = _coded(text, code, {k: _read_value(v) for k, v in m.groupdict().items() if v is not None}, False)
        if isinstance(out, Coded):
            return out
    return text


def joined(sep: str, parts) -> str:
    """The sentences `parts` joined by `sep`, as a `Coded` that keeps each part's own message (`messages_of`): for a
    sentence made of whole sentences ("12 of 14 apartments filled; the second pass was cut short ..."). One part alone
    comes back as it is."""
    parts = [x for x in parts if x is not None]
    if len(parts) == 1:
        return parts[0]
    out = Coded(sep.join(parts))
    out.code, out.params, out.parts = None, {}, [message_of(x) for x in parts]
    return out


def message_of(text) -> dict | None:
    """{text, code, params} of a sentence (ui's `ServerText`): its code where it is a `Coded`, else `code` None. None
    for no sentence."""
    if text is None:
        return None
    if isinstance(text, Coded) and text.code is not None:
        return {"text": str(text), "code": text.code, "params": dict(text.params)}
    return {"text": str(text), "code": None, "params": {}}


def messages_of(text) -> list:
    """[{text, code, params}] of a sentence: its parts where it was `joined` (the page joins them again with the same
    separator, "; " throughout stc and the studio), else the one message. [] for no sentence."""
    if text is None:
        return []
    if isinstance(text, Coded) and text.parts:
        return [dict(x) for x in text.parts]
    return [message_of(text)]
