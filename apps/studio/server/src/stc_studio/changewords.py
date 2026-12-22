"""The words of a change card with their codes (`changecmd.py` writes them, `changecmd.view` serves them; the German
leftovers, fifth round).

A card is stored with its English lines (the studio agent reads them: the title in `changecmd.event_of`), and a card may
be older than the German. So its codes are not stored but read from the words where the card is served, as the rule
sentences are (`regulations.words_codes`): every sentence of a card is one of the templates `change.*` of
`stc.text`, found by the pattern its English gives (`words.table_of`) and kept only when the template, filled with what
was read, gives the sentence again. What stands inside a sentence is read the same way: a criterion or a cell of the
table Room types by its name (a message of its own), a value (`before`, `after`: on, off, any, 0-1, three areas), the
steps, the parts a programme or a settings card joins with "; ". Words no template reads keep no code: the page then
shows the English (a line the project added stays as the project wrote it, inside a German sentence).

- `beside(card)`: the codes of one served card: `name_code`, `before_code`, `after_code`, `title_code`, `outcome_code`,
  and part by part, joined with one space: `words_codes`, `effect_codes`; `count.words_codes`. The outcome of a card
  that failed is given as a reader needs it (`shown_outcome`: without the command's name before it and without what it
  tells the agent to write instead);
- `count_codes(words)`: the count of a card or of a group.
"""
from __future__ import annotations

import re

from stc import text as TX

from . import texts as T
from . import words as W

DO = "run|building|floor_plan|option|step_setting|criterion|room_type|mix_area|lock"
# what a refusal says to the agent, not to a reader: the change's name before it, and what the file should say instead
_DO_HEAD = re.compile(rf"^(?:{DO}): ")
_FOR_THE_AGENT = [re.compile(r" \(a card \{[^{}]*\}\)$"), re.compile(r"; use from: \"[a-z]+\" or steps: \"due\"$"),
                  re.compile(r"; say that this rule cannot be checked instead of offering a card for it$"),
                  re.compile(r" \(the id stands at the end of each line\)$")]
_SENTENCE = re.compile(r"(?<=\.) (?=[A-Z0-9])")
_LIST = re.compile(r", | and ")
_LISTS = ("steps", "only", "ids")            # slots that take a list as `_list` joins it ("A, B and C")
_NESTED = {"name": "name", "old": "value", "new": "value", "v": "value"}
_CELL = re.compile(r"(?P<row>[^,;]+), (?P<column>number|minimum area|minimum width|maximum area|may be drawn)"
                   r"(?P<where> in every apartment| in (?P<n>[1-5]) room apartments)?")
_AREAS = re.compile(r"\d+(?:\.\d+)? / \d+(?:\.\d+)? / \d+(?:\.\d+)? m²")


# slots that read less than any words: numbers, one id, a step
_NUM = r"\d[\d.,]*"
_RX = {**{k: _NUM for k in ("before", "after", "k", "n", "complies", "total", "min", "target", "max", "rank")},
       "step": "Floor|Apartments|Walls", "steps": r"[A-Z][^.;:]*?", "only": r"[A-Z][^.;:]*?", "t": _NUM, "lo": r"\d+", "hi": r"\d+",
       "ids": r"[^\s,;:.()]+(?:(?:, | and )[^\s,;:.()]+)*", "design": r"[^\s;:()]+", "type": r"[^\s;:()]+"}
_TABLES: dict = {}


def _table(*prefixes: str) -> list:
    if prefixes not in _TABLES:
        _TABLES[prefixes] = W.table_of(*prefixes, rx=_RX)
    return _TABLES[prefixes]


def _known(kind: str, name: str) -> bool:
    return name in TX.names("en").get(kind, {})


def name_message(name, line_id=None) -> dict | None:
    """The message of a card's name: a criterion by its id (else by its title, when it is the standard's English), a
    cell of the table Room types, the areas of an apartment type; `code` None for any other name."""
    if not isinstance(name, str) or not name:
        return None
    lines = TX.names("en")["criterion"]
    lid = line_id if line_id in lines else next((i for i, t in lines.items() if t == name.rstrip(".")), None)
    if lid is not None:
        got = T.message_of(T.matched_line(name, lid))
        if got["code"]:
            return got
    m = _CELL.fullmatch(name)
    if m is not None and _known("cellrow", m.group("row")):
        code = "change.name.cell" + ("" if not m.group("where") else ".apt" if m.group("n") else ".every")
        return T.message_of(T.soft(name, code, {"row": m.group("row"), "column": m.group("column"), **({"n": int(m.group("n"))} if m.group("n") else {})}))
    return _read(name, "change.name.mix") or T.message_of(name)


def value_message(v) -> dict | None:
    """The message of a value on a card (`before`, `after`): a word of the table (on, any, 0-1), a count ("0-2", "2+"),
    or several counts of a row whose apartment sizes differ ("-, 1"); a number with its unit needs no code (the page
    writes its decimal comma)."""
    if not isinstance(v, str) or not v:
        return None
    if _known("cellvalue", v):
        return T.message_of(T.soft(v, "change.value.word", v=v))
    for rx, code in ((r"(?P<lo>\d+)-(?P<hi>\d+)", "change.value.range"), (r"(?P<lo>\d+)\+", "change.value.min")):
        m = re.fullmatch(rx, v)
        if m is not None:
            return T.message_of(T.soft(v, code, {k: int(x) for k, x in m.groupdict().items()}))
    parts = v.split(", ")
    if len(parts) > 1 and all(_known("cellvalue", x) or x.isdigit() for x in parts):
        return T.message_of(T.soft(v, "change.value.list", v=parts))
    return T.message_of(v)


def _joined(text: str, sep: str, code: str, one) -> dict | None:
    """The message of parts joined with `sep`, each read by `one`; None when a part has no code."""
    first, found, rest = text.partition(sep)
    head = one(first)
    if head is None or not found:
        return head
    tail = _joined(rest, sep, code, one)
    return None if tail is None else T.message_of(T.soft(text, code, first=head, rest=tail))


def _what(text: str) -> dict | None:
    """The parts of a programme or a settings card: "storeys 3 to 4; mix 1r 30 %, 2r 70 %"."""
    return _joined(text, "; ", "change.join", lambda x: _read(x, "change.part."))


def _why(text: str):
    """A reason inside a refusal: the tools' or the studio's own words by their code, else as they were written."""
    from stc.text import checkwords as CW
    got = T.message_of(CW.line_why(text))
    if not got["code"]:         # why a plan cannot be used (`jobs.proposal_problem`, `designs.fit_of`), another refusal
        got = T.message_of(TX.matched(text, _table("refuse.", "job.problem.", "perf.why.outline_changed")))
    return got if got["code"] else text


def _params(m, code: str) -> dict:
    out = {}
    for k, v in m.groupdict().items():
        if v is None:
            continue
        kind = _NESTED.get(k)
        if k in _LISTS:
            out[k] = v.split(", ") if ":commas" in TX.own("en")[code] else _LIST.split(v)
        elif k == "types":
            out[k] = v.split(", ")
        elif kind == "name":
            got = name_message(v)
            out[k] = got if got["code"] else v
        elif kind == "value":
            got = value_message(v)
            out[k] = got if got and got["code"] else TX._read_value(v)
        elif k == "what":
            out[k] = _what(v) or v
        elif k == "shares":
            out[k] = _joined(v, ", ", "change.join.comma", lambda x: _read(x, "change.part.share")) or v
        elif k == "why":
            out[k] = _why(v)
        else:
            plain = v.replace(",", "") if re.fullmatch(r"\d{1,3}(?:,\d{3})+", v) else v      # "1,791 interiors"
            out[k] = TX._read_value(plain)
    return out


def _read(text, *prefixes: str) -> dict | None:
    """The message of `text` when a template under `prefixes` reads it, else None."""
    if not isinstance(text, str):
        return None
    for rx, code in _table(*prefixes):
        m = rx.fullmatch(text)
        if m is None:
            continue
        got = T.message_of(T.soft(text, code, _params(m, code)))
        if got["code"]:
            return got
    return None


def _sentences(text, *prefixes: str) -> list:
    """The messages of sentences that follow each other with one space: the whole where a template reads it, else from
    the left the shortest run of sentences one reads; [] when a sentence is left without."""
    if not isinstance(text, str) or not text:
        return []
    whole = _read(text, *prefixes)
    if whole is not None:
        return [whole]
    pieces, out, i = _SENTENCE.split(text), [], 0
    while i < len(pieces):
        for j in range(i + 1, len(pieces) + 1):
            got = _read(" ".join(pieces[i:j]), *prefixes)
            if got is not None:
                out.append(got)
                i = j
                break
        else:
            return []
    return out


def count_codes(words) -> list:
    """The codes of a count (`comply.count`), sentence by sentence (a page joins them with one space)."""
    return _sentences(words, "change.count.")


def with_count(card: dict) -> dict:
    """A card or a group with the codes of its count beside it (`count.words_codes`), a copy."""
    c = card.get("count")
    return dict(card, count=dict(c, words_codes=count_codes(c.get("words")))) if isinstance(c, dict) else card


def shown_outcome(outcome, state=None):
    """What happened to a card as a page shows it: a refusal without the change's name before it ("criterion: ...") and
    without what it tells the agent to do instead. The stored line stays, the agent reads that."""
    if not isinstance(outcome, str) or state != "failed":
        return outcome
    out = _DO_HEAD.sub("", outcome)
    for rx in _FOR_THE_AGENT:
        out = rx.sub("", out)
    return out


def beside(card: dict) -> dict:
    """A served card with the codes of its words (module docstring), a copy."""
    cmd = card.get("command") if isinstance(card.get("command"), dict) else {}
    out = with_count(dict(card, outcome=shown_outcome(card.get("outcome"), card.get("state"))))
    if card.get("name") is not None:
        out["name_code"] = name_message(card["name"], cmd.get("id") if cmd.get("do") == "criterion" else None)
    for k in ("before", "after"):
        if card.get(k) is not None:
            out[f"{k}_code"] = value_message(card[k])
    out["title_code"] = _read(card.get("title"), "change.title.")
    out["words_codes"] = _sentences(card.get("words"), "change.words.", "change.note.")
    out["effect_codes"] = _sentences(card.get("effect"), "change.effect.", "change.note.")
    out["outcome_code"] = _read(out.get("outcome"), "change.no." if card.get("state") == "failed" else "change.done.")
    return out
