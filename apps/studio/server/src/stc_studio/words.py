"""Sentences named by their pattern (the German version, merge 3).

Most of the studio's sentences get their code where they are written (`texts.coded`). The ones here cannot: they are
read back from a file as plain words (a job's activity and error in its status file, a plan's concept, a fill job's
title and summary), or they are a refusal raised deep in a module whose code is not to be reshaped for its wording.
Each is found by the pattern of its English template in `stc.text`'s en.json: the template is the pattern (a slot reads
any words), and a code is kept only when the template filled with what the slots read gives the sentence again
(`stc.text.matched`). So a wording that changes loses its code and nothing else; the tests hold each table against
the sentences its sources really write (`tests/unit/test_words.py`).

- `refusal(words)`: a refusal a visitor can meet (the codes `refuse.*`); `texts.exc_words` asks it for every refusal
  whose words carry no code of their own, so `error_code` stands beside `error` on a route's answer.
- `activity(words)`, `job_error(words)`: what a job does now and why it ended, as its status file holds them.
- `concept(words)`, `summary(words)`: a plan's concept and a job's summary, sentence by sentence (a `Coded` with
  `parts`; a sentence an agent wrote stays a part without a code).
- `title(words)`, `asked(words)`: a job's title and what its report says was asked, for the jobs the studio writes.
- `fill_warning(words)`: a warning a run of Apartments words itself, in a log written earlier too.
- `flag(words)`: a line about a plan's windows (`window_flags`), for the sheet, the designs list and the edit bar.
- `edit_summary(words)` (merge 4): the summary of an edit by hand, "From J7-A: living room larger, a door moved; 9
  steps.", part by part: its head, each change and its steps, every part with the mark that ends it, so that the parts
  joined with a blank give the sentence again. `summary` asks it first.
"""
from __future__ import annotations

import re

import stc.text as TX

# slots that read one id or number (no blank, no punctuation that ends a clause); every other slot reads any words
ONE_WORD = {"run", "sid", "apt", "jid", "pid", "id", "k", "n", "seed", "design", "job", "uid", "version", "min", "code", "tool", "state", "a", "b", "frm", "variant", "have", "total", "kept", "pct", "ref"}
_SLOT = re.compile(r"\{(\w+)(?::[^{}|]*)?\}|\{\w+\|([^{}|]*)\|([^{}|]*)\}")
# slots that read fixed marks: the comma or semicolon that ends a part of an edit's summary
SLOT_RX = {"end": "[,;]"}


def pattern_of(template: str, rx: dict | None = None):
    """The pattern of an English template: its words as they are, a slot `{name}` or `{name:kind}` as a named group
    that reads any words (the second and later uses of a name read the same words again), `{n|one|other}` as either
    form. `rx`: {slot name: what it reads} for a table whose slots read less than any words."""
    out, pos, seen = [], 0, set()
    rx = dict(SLOT_RX, **(rx or {}))
    for m in _SLOT.finditer(template):
        out.append(re.escape(template[pos:m.start()]))
        if m.group(1):
            name = m.group(1)
            out.append(f"(?P={name})" if name in seen else f"(?P<{name}>{rx[name]})" if name in rx else
                       f"(?P<{name}>[^\\s,;:()]+?)" if name in ONE_WORD else f"(?P<{name}>.+?)")
            seen.add(name)
        else:
            out.append(f"(?:{re.escape(m.group(2))}|{re.escape(m.group(3))})")
        pos = m.end()
    out.append(re.escape(template[pos:]))
    return re.compile("".join(out), re.S)


def table_of(*prefixes: str, but: tuple = (), rx: dict | None = None) -> list:
    """The pattern table of every code under `prefixes` (`stc.text.matched`'s table), the longest template first so
    that a sentence with fixed words wins over one whose slot would read them. `rx`: see `pattern_of`."""
    en = TX.own("en")
    codes = [c for c in en if c.startswith(prefixes) and not c.startswith(but)]
    codes.sort(key=lambda c: (-len(_SLOT.sub("", en[c])), c))
    return [(pattern_of(en[c], rx), c) for c in codes]


_TABLES: dict = {}


def _table(name: str, *prefixes: str, but: tuple = (), rx: dict | None = None) -> list:
    if name not in _TABLES:
        _TABLES[name] = table_of(*prefixes, but=but, rx=rx)
    return _TABLES[name]


def refusal(words):
    """A refusal's words with their code, or as they are."""
    return TX.matched(words, _table("refuse", "refuse.", "fill.busy", "structure.busy"))


def activity(words):
    """A job's activity line with its code, or as it is (None stays None)."""
    return TX.matched(words, _table("activity", "job.activity.")) if isinstance(words, str) else words


def job_error(words):
    """Why a job ended, with its code, or as it is (None stays None)."""
    return TX.matched(words, _table("error", "job.error.")) if isinstance(words, str) else words


def title(words):
    """A job's title with its code where the studio wrote it, or as it is."""
    return TX.matched(words, _table("title", "job.title.")) if isinstance(words, str) else words


def asked(words):
    """What a job's report says was asked, with its code where the studio wrote it."""
    return TX.matched(words, _table("asked", "job.asked.")) if isinstance(words, str) else words


def note(words):
    """A note of a job's run (the runner's `problems`: a file that was dropped, a step that failed), with its code, or
    as it is. What a note carries after its colon (another module's reason, an error's own words) is passed on as it
    is."""
    return TX.matched(words, _table("note", "job.note.", "job.error.runner")) if isinstance(words, str) else words


_EXACT: dict = {}


def exact(words, prefix: str):
    """Words that are a whole sentence of the table under `prefix` (a label, a rule's words: no slot), with their code,
    or as they are (None stays None)."""
    if not isinstance(words, str) or isinstance(words, TX.Coded):
        return words
    if prefix not in _EXACT:
        _EXACT[prefix] = {t: c for c, t in TX.own("en").items() if c.startswith(prefix) and "{" not in t}
    code = _EXACT[prefix].get(words)
    return TX._coded(words, code, {}, False) if code else words


def variant_name(words):
    """A node's own name in the tree of variants (`variants`' names), with its code, or as it is."""
    return TX.matched(words, _table("variant", "variant.name.")) if isinstance(words, str) else words


def variant_by(words):
    """Who made an interior node (`variants.by_words`), with its code, or as it is."""
    return TX.matched(words, _table("by", "variant.by.")) if isinstance(words, str) else words


def plan_problem(words):
    """A problem of a plan's form as stc's own check words it (`stc.plan2.malformed` through the tools' list), with
    its code, or as it is."""
    return TX.matched(words, _table("plan", "plan.problem.")) if isinstance(words, str) else words


_WARN_RX = {"a": r"\d+", "b": r"\d+", "k": r"\d+", "n": r"\d+", "apt": r"\S+"}


def fill_warning(words):
    """A warning of a run of Apartments that the run itself words (`fill._run`: the interiors that no longer complied, a
    locked apartment that does not comply, a generated layout that breaks criteria), with its code, or as it is. A
    log keeps the words, so one written earlier is read here too. The criteria of a locked apartment are named by their
    ids where the title is the standard's."""
    if not isinstance(words, str) or isinstance(words, TX.Coded):
        return words
    ids = {name: i for i, name in TX.names("en")["criterion"].items()}
    for rx, code in _table("fill_warn", "fill.warn.redone", "fill.warn.locked", "fill.warn.generated", rx=_WARN_RX):
        m = rx.fullmatch(words)
        if m is None:
            continue
        params = {k: TX._read_value(v) for k, v in m.groupdict().items()}
        if code.startswith("fill.warn.locked"):
            params["lines"] = [ids.get(x, x) for x in m.group("lines").split(", ")]
        got = TX._coded(words, code, params, False)
        if isinstance(got, TX.Coded):
            return got
    return words


# a flag's window, its rooms (a name as the plan has it, "Bedroom 2"), its areas with the digits they are written with
_FLAG_RX = {"win": r"W\d+\w*", "a": r"[A-Z][^,;:()]*?", "b": r"[A-Z][^,;:()]*?", "glass": r"\d+\.\d{2}", "floor": r"\d+\.\d{2}"}


def flag(words):
    """What the studio says of a plan's windows (`window_flags`: a wall that ends in a window, a window that lights no
    room, a room with little window), with its code, or as it is."""
    if not isinstance(words, str) or isinstance(words, TX.Coded):
        return words
    for rx, code in _table("flag", "flag.", rx=_FLAG_RX):
        m = rx.fullmatch(words)
        if m is None:
            continue
        params = {k: TX.message_of(TX._coded(v, "measure.n2", {"v": float(v)}, False)) if k in ("glass", "floor") else v for k, v in m.groupdict().items()}
        got = TX._coded(words, code, params, False)
        if isinstance(got, TX.Coded):
            return got
    return words


_SENTENCE = re.compile(r"(?<=[.!?]) (?=[A-Z0-9])")


def _sentences(words, table):
    if not isinstance(words, str) or not words:
        return words
    whole = TX.matched(words, table)
    if isinstance(whole, TX.Coded):
        return whole
    parts = [TX.matched(x, table) for x in _SENTENCE.split(words)]
    return TX.joined(" ", parts) if any(isinstance(x, TX.Coded) for x in parts) else words


def concept(words):
    """A plan's concept, sentence by sentence: the sentences the studio wrote with their codes."""
    return _sentences(words, _table("concept", "plan.concept."))


def summary(words):
    """A job's summary, sentence by sentence: the sentences the studio wrote with their codes. An edit by hand's
    summary is read part by part (`edit_summary`)."""
    out = edit_summary(words)
    return out if isinstance(out, TX.Coded) else _sentences(words, _table("summary", "job.summary.", but=("job.summary.edit.",)))


_EDIT = re.compile(r"(From [^:;]+)(?:: (.+))?; (\d+ steps?\.)", re.S)
_ROOM = "[^,;:]+?"          # a room's name in an edit's summary ("living room", "bedroom 2")


def _edit_bit(text: str, table: list):
    """One change of an edit's summary with its code. A list of rooms ("the kitchen, the hall and the bedroom") is sent
    as the rooms' names, so that each is named in the page's language."""
    got = TX.matched(text, table)
    if not isinstance(got, TX.Coded) or "rooms" not in got.params:
        return got
    rooms = re.split(r", | and ", str(got.params["rooms"]))
    if not all(x.startswith("the ") for x in rooms):
        return text
    return TX._coded(text, got.code, dict(got.params, rooms=[x[4:] for x in rooms]), False)


def edit_summary(words):
    """The summary of an edit by hand (`edits.summary_of`), part by part: "From J7-A:", "living room larger,", "a door
    moved;", "9 steps.", each with its code where the studio's words are read (a `Coded` with `parts`, which joined
    with a blank give the sentence again). Other words come back as they are."""
    m = _EDIT.fullmatch(words) if isinstance(words, str) else None
    if m is None:
        return words
    head, what, steps = m.groups()
    table = _table("edit", "job.summary.edit.", rx={k: _ROOM for k in ("room", "to", "a", "b")})
    parts = [TX.matched(head + (":" if what else ";"), table)]
    tokens = what.split(", ") if what else []
    i = 0
    end = lambda j: ";" if j == len(tokens) else ","          # noqa: E731
    while i < len(tokens):
        for j in range(len(tokens), i, -1):          # the longest run of words first: a list of rooms holds commas
            got = _edit_bit(", ".join(tokens[i:j]) + end(j), table)
            if isinstance(got, TX.Coded) or j == i + 1:
                break
        if isinstance(got, TX.Coded) and "rooms" in got.params:
            # words after a list of rooms that are no change of their own belong to the list (a room without a name
            # here): the whole list then stays as it is, never half of it in another language
            k = j
            while k < len(tokens) and not isinstance(_edit_bit(tokens[k] + end(k + 1), table), TX.Coded):
                k += 1
            if k > j:
                got, j = ", ".join(tokens[i:k]) + end(k), k
        parts.append(got)
        i = j
    parts.append(TX.matched(steps, table))
    if not all(isinstance(x, TX.Coded) for x in (parts[0], parts[-1])):
        return words
    return TX.joined(" ", parts)


def codes_of(words) -> list | None:
    """The messages of a sentence made of sentences ([{text, code, params}], one per sentence), None for none."""
    return TX.messages_of(words) if isinstance(words, str) and words else None
