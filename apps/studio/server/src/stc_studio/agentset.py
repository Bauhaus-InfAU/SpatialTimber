"""The studio's settings for its agents: how the chat agent and the job agents are run, apart from what they are asked.

These are not the look-and-words settings of `settings.py`: those are changed from the chat (the desk verb `set`), and a
value an agent can change must never decide what an agent may do, how long it may run or what it costs. The values here
have their defaults in this file and are read from one optional file a person edits by hand,
`<studio home>/agent_settings.json` (`STC_STUDIO_AGENT_SETTINGS` names another file); no route, no desk verb and no
page writes it. A missing or unreadable file, an unknown key or a value of the wrong kind falls back to the default.

    adapt.fast            true   a design job of one apartment that starts from a design runs as the fast adapt task
    adapt.limit_min       4      the time limit of the fast adapt task's agent, in minutes
    adapt.repair_rounds   1      repair rounds when the measured plan is not valid and time is left (0 to 3)
    adapt.max_checks      9      different drawings the fast adapt task may check
    design.parallel       2      fast designers side by side for one apartment of a new design (1 to 4)
    design.first_min      4      the time limit of a fast designer's first attempt, in minutes (1 to 60)
    design.retry_min      15     the time limit of the fast designer's retry, in minutes (1 to 120)
    design.retries        1      retries of a fast design after a first attempt below TARGET (0 or 1)
    design.max_checks     5      different drawings a fast designer may check in one attempt (3 to 24)
    chat.warm             true   the chat agent's first turn is prepared when a project is opened (`chatwarm`)
    chat.view_skip        true   the chat's view is not made again when nothing it is made from changed (`view.stamp`)
    chat.web              true   the chat agent may search and read the web (off: the tools are not offered and not allowed)
    bash.policy           true   the agents' Bash calls are decided by the command policy (`bashpolicy`), not by prefixes
    chat.lock_all_agents  false  the locked chat (`chatlock`) also refuses every route outside the chat that starts an agent
    model.<kind>          unset  the model of a job of that kind (default: the studio's rule, `jobs.confirm`)
    effort.<kind>         unset  the effort of a job of that kind (default: the studio's rule, `effort.level`)

`<kind>` is a job kind (`design`, `archive`, `brief`, `research`, `analytics`, `check`, `archive_check`, `studio`),
`design_walls` (a design job that may move walls), `design_retry` (the fast designer's retry) or `chat`.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

FILE = "agent_settings.json"
ENV = "STC_STUDIO_AGENT_SETTINGS"
KINDS = ("design", "design_walls", "design_retry", "archive", "brief", "research", "analytics", "check", "archive_check",
         "studio", "chat")
EFFORTS = ("low", "medium", "high", "xhigh", "max")

# key: (default, kind, lowest, highest)
SPEC = {
    "adapt.fast": (True, bool, None, None),
    "adapt.limit_min": (4.0, float, 1.0, 60.0),
    "adapt.repair_rounds": (1, int, 0, 3),
    "adapt.max_checks": (9, int, 3, 24),
    "design.parallel": (2, int, 1, 4),
    "design.first_min": (4.0, float, 1.0, 60.0),
    "design.retry_min": (15.0, float, 1.0, 120.0),
    "design.retries": (1, int, 0, 1),
    "design.max_checks": (5, int, 3, 24),
    "chat.view_skip": (True, bool, None, None),
    "chat.warm": (True, bool, None, None),
    "chat.web": (True, bool, None, None),
    "bash.policy": (True, bool, None, None),
    "chat.lock_all_agents": (False, bool, None, None),
}


def path() -> Path:
    env = (os.environ.get(ENV) or "").strip()
    if env:
        return Path(env)
    from . import settings as S
    return S.studio_home() / FILE


def _raw() -> dict:
    try:
        doc = json.loads(path().read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}
    return doc if isinstance(doc, dict) else {}


def _value(key: str, v):
    default, kind, lo, hi = SPEC[key]
    if kind is bool:
        return v if isinstance(v, bool) else default
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return default
    if kind is int and int(v) != v:
        return default
    v = kind(v)
    return v if lo <= v <= hi else default


def get(key: str):
    """The value of one setting (the module's table), the default when the file does not give a usable one."""
    raw = _raw()
    return _value(key, raw[key]) if key in raw else SPEC[key][0]


def model(kind: str) -> str | None:
    """The model set for jobs of `kind`, or None (the studio's rule decides)."""
    v = _raw().get(f"model.{kind}")
    return v.strip() if kind in KINDS and isinstance(v, str) and v.strip() else None


def effort(kind: str) -> str | None:
    """The effort set for jobs of `kind`, or None (the studio's rule decides)."""
    v = _raw().get(f"effort.{kind}")
    return v if kind in KINDS and v in EFFORTS else None


def all_values() -> dict:
    """Every setting with its value in force (for the record of a job and for a person who asks what is set)."""
    out = {k: get(k) for k in SPEC}
    for kind in KINDS:
        m, e = model(kind), effort(kind)
        if m:
            out[f"model.{kind}"] = m
        if e:
            out[f"effort.{kind}"] = e
    return out
