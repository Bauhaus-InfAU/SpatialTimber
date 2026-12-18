"""The studio server's sentences with their codes (the German version, merge 2): what a page needs to say a sentence
of this server in another language without reading its English.

The shape, one for the whole server (ui's `ServerText`, `stc.text.message`): a sentence is `{text, code, params}`;
`text` the English as ever, `code` its code in `stc/text/en.json` and `de.json` (None: no code yet, the page shows the
English), `params` the code's raw values. An answer keeps every English field it had, unchanged, and carries beside a
field `X`:

- `X_code`: the one message of `X` (None where `X` is None);
- `X_codes`: the messages of an `X` made of several sentences joined with "; ", or of a list `X` (one per item).

How a sentence gets its code: where it is worded, the f-string stays and is wrapped, `coded(f"...", "some.code", n=3)`.
The result is the same string (a `stc.text.Coded`, a `str`), which knows its code only if the code's English template
gives the string again, byte for byte; `message_of` reads it where the answer is built. A sentence changed on its way
(cut, wrapped in other words) is a plain string again and has no code. With `STC_TEXT_STRICT=1` (the tests) a template
that does not give its sentence raises instead.
"""
from __future__ import annotations

from stc.text import Coded, coded, joined, matched, message_of, messages_of

__all__ = ["Coded", "coded", "joined", "matched", "message_of", "messages_of", "error", "soft", "room", "n1", "problem_codes", "matched_line", "beside", "beside_list", "exc_words"]


def exc_words(e: BaseException):
    """The sentence an exception was raised with, as it was given (a `Coded` keeps its code); else its `str`."""
    a = e.args[0] if len(e.args) == 1 else None
    if isinstance(a, Coded):
        return a
    if isinstance(a, str) and a == str(e):      # a refusal named by its pattern (`words.refusal`, merge 3)
        from . import words
        return words.refusal(a)
    return str(e)


def error(e, **more) -> dict:
    """A route's answer for a refusal: {"error": the words}, with `error_code` when the words have a code. `e`: the
    exception, or the words."""
    w = exc_words(e) if isinstance(e, BaseException) else e
    out = {"error": str(w), **more}
    if isinstance(w, Coded):
        out["error_code"] = message_of(w)
    return out


def beside(d: dict, *keys: str) -> dict:
    """`d` with `<key>_code` beside each of `keys`: the message of the sentence there (None for none). In place."""
    for k in keys:
        d[k + "_code"] = message_of(d.get(k))
    return d


def beside_list(d: dict, *keys: str) -> dict:
    """`d` with `<key>_codes` beside each of `keys`: the messages of a list of sentences (one each), or of one sentence
    joined from several. In place."""
    for k in keys:
        v = d.get(k)
        d[k + "_codes"] = [message_of(x) for x in v] if isinstance(v, (list, tuple)) else messages_of(v)
    return d


def matched_line(title: str, line_id: str) -> str:
    """A criteria line's title with the code `problem.line` (the line's name by its id, the name table `criterion` of
    `stc.text`), when the title is the master's English name of that line; a title the project reworded stays as it
    is, without a code."""
    from stc.text import _coded
    out = _coded(title, "problem.line", {"line": line_id}, False)
    # the project's files end a title with its full stop ("Minimum room widths."): the same name, the stop kept
    return out if isinstance(out, Coded) else _coded(title, "problem.line.dot", {"line": line_id}, False)


def soft(text: str, code: str, params: dict | None = None, **more) -> str:
    """`coded` that never raises: for a sentence whose numbers are written by a rule a template cannot always follow
    (`a1` writes 9.0 for 8.96 where a template writes 9); such a sentence stays without its code."""
    from stc.text import _coded
    return _coded(text, code, dict(params or {}, **more), False)


def room(label) -> dict:
    """The values of a room's label for a template's `{room:roomshort}{nr}`: "Bedroom 2" -> {room: "Bedroom", nr: " 2"}."""
    from stc.text import reasons as RS
    return RS._rp(label)


def n1(v):
    """The number `a1` writes (one digit, half up), as a number: 9.375 -> 9.4, 10 -> 10."""
    from stc.text import reasons as RS
    return RS._n1(v)


def problem_codes(check: dict | None, name, G: float = 0.625) -> dict:
    """{a problem's English words: the same words with their code} of a check in the edit card's form
    (`stc.text.reasons.problem_codes`), for the problems that have one: the studio's `problem_words.problem_lines`
    gives the words, this their codes."""
    from stc.text import Coded
    from stc.text import reasons as RS
    out = {}
    try:
        rows = RS.problem_codes(check, name, G)
    except Exception:   # noqa: BLE001  (the words stand without their codes)
        return out
    for r in rows:
        if r.get("code") and isinstance(r.get("text"), str):
            w = Coded(r["text"])
            w.code, w.params = r["code"], dict(r.get("params") or {})
            out[r["text"]] = w
    return out


def room2(label, key: str, nr: str) -> dict:
    """`room` for a second room of a sentence: its values under `key` and `nr` ("b", "bnr")."""
    from stc.text import reasons as RS
    return RS._rp(label, key, nr)


def why_of(words) -> dict:
    """{"why": the words, "why_code": their message}: a reason with its code beside it, for a dict's `update`."""
    return {"why": words, "why_code": message_of(words)}
