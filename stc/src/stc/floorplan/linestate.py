"""Which check enforces a criteria line (decisions IN108, IN110; handover H343).

A criteria line of a project is enforced by one of three, or by nothing:

- `standard`: a check of the tools (`tools.CRITERIA_RULES`) reads it. That holds while the line says what the standard's
  line of the same id says: word for word the text of some version of the standard (`criteria_lines.json`, every text the
  standard's line ever had, written by `tools/design_standard_lines.py`; a line from before the titles counts as the
  standard's, `designfiles.same_as_master`), or such a text with other numbers in bold that the tools read
  (`designfiles.read_line` status "tool").
- `project`: an approved project check written for the line as it reads now (the studio's `criteria_checks`; the line
  then carries `check`, see `project_check_of`).
  A line of `extra_checks` (a check beside the tools' own, which a project adds) counts the same way against its own
  sentence there.
- `none`: "not checked yet". A line the project added, a line whose words differ from every version of the standard's
  line (`reworded`: its old check no longer holds, IN108), a line whose numbers changed to numbers the checks cannot
  read (`unread`: no longer enforced at the old number, IN110), and a standard line no tool checks (`no tool`).

`lost(x)` names the lines whose standard check no longer holds: the judge of stored facts (`compliance.Judge`: the
archive check, Floor and the fill) leaves their rules out of the rule set (`enforced`, the line unticked for
`tools.ticks_overlay`) and never judges them on the old reading, neither met nor failed. (`tools.py` itself is not
changed: its sha256 is part of the tools' stamp, and a change would make every stored fact stale.) Only the criteria file is read here; goals, strategies and measures are not checks.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from . import designfiles as DF

LINES_FORMAT = "stc-standard-criteria-lines@1"
LINES_FILE = Path(__file__).resolve().parents[1] / "data" / "design_standard" / "criteria_lines.json"
NOT_CHECKED = "not checked yet"
STATES = ("standard", "project", "none")

_CACHE: dict = {}


def _stat(p: Path):
    try:
        st = p.stat()
        return (st.st_size, st.st_mtime_ns)
    except OSError:
        return None


def standard_texts() -> dict[str, list[str]]:
    """{line id: every text the standard's criteria line had}, the current standard's included."""
    mp = DF.master_dir() / "criteria.md"
    key = (_stat(LINES_FILE), _stat(mp))
    if _CACHE.get("texts_key") != key:
        out: dict[str, list[str]] = {}
        try:
            doc = json.loads(LINES_FILE.read_bytes().decode("utf-8"))
            for k, v in (doc.get("lines") or {}).items():
                out[k] = list(v)
        except (OSError, ValueError):
            pass
        try:
            for x in DF.parse(mp.read_bytes().decode("utf-8"), "criteria"):
                if x["id"] and x["text"] not in out.setdefault(x["id"], []):
                    out[x["id"]].append(x["text"])
        except OSError:
            pass
        _CACHE.update(texts_key=key, texts=out)
    return _CACHE["texts"]


def _skeleton(text: str) -> tuple[str | None, str]:
    t, s, _ = DF.split_title(text or "")
    return t, " ".join(DF.BOLD_RE.sub("**#**", s).split())


def numbers_only(a: str, b: str) -> bool:
    """`b` differs from `a` at most in the numbers in bold of the sentence (a line without a title is compared by its
    sentence; the title is never a number, DP22)."""
    ta, sa = _skeleton(a)
    tb, sb = _skeleton(b)
    if sa != sb:
        return False
    return ta == tb or ta is None or tb is None


def _rules():
    from . import tools as T
    return T.CRITERIA_RULES, T.CRITERIA_NO_TOOL


def standard_state(x: dict) -> dict:
    """{state: "standard" | "none", kind: "standard" | "added" | "reworded" | "unread" | "no tool", why} of one criteria
    line as the standard's check sees it (module docstring); an approved project check is added by `line_state`."""
    rules, no_tool = _rules()
    lid = x.get("id")
    if not lid:
        return {"state": "none", "kind": "added", "why": f"line {x.get('line')} has no id; no check of the tools reads it"}
    from . import extra_checks as EX
    if EX.known(lid):            # a check beside the tools' own (the lines a project can add)
        return EX.state(x)
    texts = standard_texts().get(lid)
    if lid in no_tool:
        return {"state": "none", "kind": "no tool", "why": no_tool[lid]}
    if lid not in rules:
        return {"state": "none", "kind": "added" if texts is None else "no tool",
                "why": "a line the project added: no check of the tools reads it" if texts is None else "no check of the tools reads this line"}
    text = x.get("text") or ""
    if not texts or any(DF.same_as_master(text, t) for t in texts):
        return {"state": "standard", "kind": "standard", "why": None}
    if not any(numbers_only(t, text) for t in texts):
        return {"state": "none", "kind": "reworded",
                "why": "the line's words differ from the standard's line, so the standard's check for it no longer holds"}
    rd = DF.read_line(x)
    if rd["status"] != "tool":
        why = re.sub(r"; the tools use their own numbers.*$", "", rd["why"] or "")
        return {"state": "none", "kind": "unread",
                "why": f"the checks cannot read the changed number ({why}); it is no longer checked at the old number"}
    return {"state": "standard", "kind": "standard", "why": None}


def lost(x: dict) -> dict | None:
    """The standard_state of a criteria line whose standard check no longer holds (reworded or unread), else None."""
    if x.get("file", "criteria") != "criteria":
        return None
    s = standard_state(x)
    return s if s["kind"] in ("reworded", "unread") else None


def lost_ids(files: dict) -> set:
    """The ids of the ticked criteria lines of `files` whose standard check no longer holds."""
    return {x["id"] for x in DF.ticked(files, "criteria") if x.get("id") and lost(x)}


def enforced(files: dict) -> dict:
    """`files` with every criteria line whose standard check no longer holds unticked for the rule set (the tools then
    add no rule for it, `tools.ticks_overlay`); the other files and lines as they are (the same objects)."""
    crit = files.get("criteria") or []
    if not any(x.get("ticked") and x.get("id") and lost(x) for x in crit):
        return files
    return dict(files, criteria=[dict(x, ticked=False, lost=True) if x.get("ticked") and x.get("id") and lost(x) else x for x in crit])


def project_check_of(x: dict) -> dict | None:
    """The approved project check a criteria line carries (`criteria_checks.annotate`): {id, tag, sha256, file,
    values, params, output, text} when it was written for the line's present words, else None."""
    c = x.get("check")
    if not isinstance(c, dict) or not c.get("file"):
        return None
    return c if c.get("text") == x.get("text") or numbers_only(c.get("text") or "", x.get("text") or "") else None


def line_state(x: dict) -> dict:
    """{state, kind, why, check} of a criteria line: `project` when an approved project check enforces it, else the
    standard's state; `check` the project check (or None)."""
    pc = project_check_of(x)
    s = standard_state(x)
    if pc is not None:
        return dict(s, state="project", check=pc)
    return dict(s, check=None)
