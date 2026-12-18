"""The environment of the studio's server and of everything it starts for an agent.

Two steps, whichever rule decides the agents' commands (the command policy or the fixed prefixes):

- `scrub_own()` at the server's start takes out of the server's OWN environment the names of the session it was started
  from: an editor's, a coding agent's, git's and GitHub's helpers (`SCRUB`). They are of no use to the studio, and some
  hold a token of that session. The start script does the same before the start; the server does it too, so a studio
  started any other way is covered.
- `for_agent()` is the environment of a process the studio starts for or under an agent (the agent's command line tool
  for the chat and the jobs, the fast designer's process, and through them every tool): only the names of
  `KEEP` and every `STC_` name, the same list the command policy leaves to an agent's command (`bashpolicy.ENV_KEEP`).
  `STC_STUDIO_AGENT_ENV_ALSO` in the server's own environment adds names (`also`).
  The tool wrappers of a job folder and the desk tool cut their own environment to the same list again before they
  start the studio's code (`WRAPPER_ENV`, text put into the wrappers, which use the standard library only).

What the agent's command line tool needs of it to sign in and run, measured with Claude Code 2.1.340 on Windows: `PATH`
(to be found, and to find its shell) and `SYSTEMROOT` (its runtime refuses to start without it). It signs in with the
login stored under the user's profile, which Windows finds without a variable; no `ANTHROPIC_` name is needed and none
is kept. `USERPROFILE`, `APPDATA` and `LOCALAPPDATA` stay for Python and the programs of a command.

This is a guard rail, not the boundary: a process that runs as the studio's user can read that user's files whatever
its environment holds. The boundary is the operating system's account.
"""
from __future__ import annotations

import os
import re

from .bashpolicy import ENV_KEEP, ENV_KEEP_PREFIX

KEEP = tuple(ENV_KEEP)
KEEP_PREFIX = ENV_KEEP_PREFIX
# the names of the session a server was started from: never of use to the studio
SCRUB = re.compile(r"^(CLAUDE.*|VSCODE_.*|ELECTRON_.*|GIT_ASKPASS.*|SSH_ASKPASS|GH_.*|GITHUB_.*|TERM_PROGRAM.*|AI_AGENT|MCP_.*)$", re.I)


ALSO = "STC_STUDIO_AGENT_ENV_ALSO"      # more names for an agent, set by whoever starts the server: `NAME,PREFIX_*`


def also() -> tuple:
    """The names (and `PREFIX_*` forms) the server's starter adds to the list (`STC_STUDIO_AGENT_ENV_ALSO`): for a
    machine whose agent needs one more name to sign in, and for the tests' stand-in agents, which are told what to
    play through `FAKE_` names. No agent, page or route can set it: it is read from the server's own environment."""
    return tuple(x.strip().upper() for x in (os.environ.get(ALSO) or "").split(",") if x.strip())


def kept(name: str) -> bool:
    up = str(name).upper()
    if up in KEEP or up.startswith(KEEP_PREFIX):
        return True
    return any(up == x or (x.endswith("*") and len(x) > 1 and up.startswith(x[:-1])) for x in also())


def scrub_own(environ=None) -> list[str]:
    """Take the names of `SCRUB` out of this process's environment; the names removed (never their values)."""
    environ = os.environ if environ is None else environ
    gone = sorted(k for k in list(environ) if SCRUB.match(k))
    for k in gone:
        environ.pop(k, None)
    return gone


def for_agent(env=None, **more) -> dict:
    """`env` (default: this process's environment as it is now) cut down to `KEEP` and the `STC_` names, then `more`
    set (what the studio itself gives the process, `PYTHONPATH` of its own code for one)."""
    src = os.environ if env is None else env
    out = {k: v for k, v in src.items() if kept(k)}
    out.update({k: str(v) for k, v in more.items()})
    return out


# for a tool wrapper (standard library only, it cannot import the studio): the same cut, as text
WRAPPER_ENV = ("_KEEP = " + repr(KEEP) + "\n"
               "_ENV = {k: v for k, v in os.environ.items() if k.upper() in _KEEP or k.upper().startswith(" + repr(KEEP_PREFIX) + ")}\n")
