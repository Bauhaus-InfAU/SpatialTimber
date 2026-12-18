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
"""
from __future__ import annotations

import re

import stc.text as TX

# slots that read one id or number (no blank, no punctuation that ends a clause); every other slot reads any words
ONE_WORD = {"run", "sid", "apt", "jid", "pid", "id", "k", "n", "seed", "design", "job", "uid", "version", "min", "code", "tool", "state", "a", "b", "frm", "variant", "have", "total", "kept", "pct", "ref"}
_SLOT = re.compile(r"\{(\w+)(?::[^{}|]*)?\}|\{\w+\|([^{}|]*)\|([^{}|]*)\}")


def pattern_of(template: str):
    """The pattern of an English template: its words as they are, a slot `{name}` or `{name:kind}` as a named group
    that reads any words (the second and later uses of a name read the same words again), `{n|one|other}` as either
    form."""
    out, pos, seen = [], 0, set()
    for m in _SLOT.finditer(template):
        out.append(re.escape(template[pos:m.start()]))
        if m.group(1):
            name = m.group(1)
            out.append(f"(?P={name})" if name in seen else f"(?P<{name}>[^\\s,;:()]+?)" if name in ONE_WORD else f"(?P<{name}>.+?)")
            seen.add(name)
        else:
            out.append(f"(?:{re.escape(m.group(2))}|{re.escape(m.group(3))})")
        pos = m.end()
    out.append(re.escape(template[pos:]))
    return re.compile("".join(out), re.S)


def table_of(*prefixes: str, but: tuple = ()) -> list:
    """The pattern table of every code under `prefixes` (`stc.text.matched`'s table), the longest template first so
    that a sentence with fixed words wins over one whose slot would read them."""
    en = TX.own("en")
    codes = [c for c in en if c.startswith(prefixes) and not c.startswith(but)]
    codes.sort(key=lambda c: (-len(_SLOT.sub("", en[c])), c))
    return [(pattern_of(en[c]), c) for c in codes]


_TABLES: dict = {}


def _table(name: str, *prefixes: str, but: tuple = ()) -> list:
    if name not in _TABLES:
        _TABLES[name] = table_of(*prefixes, but=but)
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
    """A job's summary, sentence by sentence: the sentences the studio wrote with their codes."""
    return _sentences(words, _table("summary", "job.summary."))


def codes_of(words) -> list | None:
    """The messages of a sentence made of sentences ([{text, code, params}], one per sentence), None for none."""
    return TX.messages_of(words) if isinstance(words, str) and words else None
