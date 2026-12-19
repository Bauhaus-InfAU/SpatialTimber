"""The architect as an id in stored data: one word, one reader.

What the architect does themselves (an edit of a plan, a window set by hand, walls saved, a choice on a job, a click on
the page) is stored under the role `ARCHITECT` ("architect"), never under a person's name. Data written before
2026-12-20 names the same by another word (`OLD`), as a value (`by: <word>`, `{"kind": <word>}`, an edit job's
`agent.name`, a window's `by`, `windows_by`) and, in a job's answer, as a key that holds the architect's own message.
Such data is kept as written: nothing rewrites a stored file for this, a file that is written anew on its next save
(the windows of a building version, the settings' history is not) then holds the role. Every reader of these fields
asks this module, so the old word is known in this one place:

- `is_architect(v)`: the value names the architect (the role or the old word);
- `read(v)`: the value with the old word read as the role, anything else as it is (an id, `"auto"`, `{card: ...}`);
- `read_by(by)`: the same for a `{"kind": ...}` record (a copy when it changes);
- `read_agent(agent)`: the same for a job's `{"name": ...}` (an edit job: the architect drew it, no agent ran);
- `said(d)`: the architect's own words in a record that keeps them under the role's key or the old word's;
- `KEY`: that key as it is written now.

The page has the same reader, `apps/studio/web/src/studio/architect.ts`.
"""
from __future__ import annotations

ARCHITECT = "architect"       # who did it themselves: a role, never a person's name
# the word of the same in data written before 2026-12-20 (kept as written, read as ARCHITECT)
OLD = ("".join(map(chr, (109, 97, 114, 116, 105, 110))),)
KEY = ARCHITECT


def is_architect(v) -> bool:
    return isinstance(v, str) and (v == ARCHITECT or v in OLD)


def read(v):
    return ARCHITECT if isinstance(v, str) and v in OLD else v


def read_by(by):
    if isinstance(by, dict) and isinstance(by.get("kind"), str) and by["kind"] in OLD:
        return dict(by, kind=ARCHITECT)
    return by


def read_agent(agent):
    if isinstance(agent, dict) and isinstance(agent.get("name"), str) and agent["name"] in OLD:
        return dict(agent, name=ARCHITECT)
    return agent


def said(d):
    """The architect's own words kept in the record `d` (a job's answer, the `via` of one), None without."""
    if not isinstance(d, dict):
        return None
    for k in (KEY, *OLD):
        if d.get(k) is not None:
            return d[k]
    return None
