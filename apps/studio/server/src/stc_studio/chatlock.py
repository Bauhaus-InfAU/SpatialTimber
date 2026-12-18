"""The chat's lock (the project lead, 2026-12-18): one person shows the studio at a fair, and while they are away no
visitor may use the chat, whose agent can run commands.

- The PIN is four digits, kept only as a salted hash in the studio home, `chat_pin.json` beside
  `agent_settings.json`: `{format, algorithm: "pbkdf2_sha256", iterations, salt (hex), hash (hex)}`. It is written by
  the command `python -m stc_studio.chat_pin set` (and removed by `clear`); no route and no agent writes it.
- No PIN file: no lock. The studio behaves as without this module and the page shows no lock.
- With a PIN the chat is locked whenever a server starts: what is open is kept in this process's memory only (`_mem`),
  never in a file. A PIN changed while a server runs locks it again (it was opened with the other hash). A PIN file
  that cannot be read locks the chat until the command writes a good one.
- Locked: no message, no automatic turn, no upload and no warm-up, so no agent process starts for the chat (`refuse`
  in `chat.send`, `guard` on the routes, `locked` in `chatwarm`). Reading the conversation stays; `chat_state` says
  `lock`. A turn that was already running when the lock closed runs to its end.
- `chat_unlock {pin}` checks the PIN (constant time). After `TRIES` wrong PINs in a row every try is refused without a
  look at it for `WAIT_S` seconds; the answer names the seconds left. `chat_lock` locks again.

- The switch `chat.lock_all_agents` of the studio's agent settings (`agentset`, off by default): on, the locked chat
  also refuses every route outside the chat that starts an agent or acts on a card of one (`guard_agents` on
  job_confirm, job_answer, criteria_check_start, card_act, archive_ask, archive_confirm; `refuse_agents` in
  `jobs.confirm`, `jobs.answer` and `criteria_checks.start_check`). Off, a job's own buttons work while the chat is
  locked. Jobs already running run on either way.

Routes (all answer `{"lock": {"set", "locked", "wait", "all_agents"}}`; none needs a project): GET `chat_lock_state`;
POST `chat_unlock {pin}` (also `ok`, and `tries_left` after a wrong PIN); POST `chat_lock`. A refused route answers 423
`{"error": "The chat is locked.", "error_code": {code: "refuse.chat_locked", ...}, "locked": true, "lock": {...}}`,
with no path and no trace in it.
"""
from __future__ import annotations

import functools
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import threading
import time
from pathlib import Path

FILE = "chat_pin.json"
FORMAT = "stc-studio-chat-pin@1"
ALGORITHM = "pbkdf2_sha256"
ITERATIONS = 200_000
PIN_RE = re.compile(r"^[0-9]{4}$")
TRIES = 3               # wrong PINs in a row before the wait
WAIT_S = 30.0           # how long every try is refused after them
PREFIX = "/api/studio/"
WORDS = "The chat is locked."      # the code `refuse.chat_locked` of stc's text tables

_lock = threading.Lock()
_mem: dict = {"open": None, "wrong": 0, "until": 0.0}     # `open`: the hash the chat was opened with, None while locked
_clock = time.monotonic


class PinError(ValueError):
    pass


class ChatLocked(ValueError):
    """Raised where a turn would start while the chat is locked; a route answers it as 423 (`guard`)."""


def path(home=None) -> Path:
    """The PIN file of the studio home (the folder of `agent_settings.json`); never created here."""
    if home is not None:
        return Path(home) / FILE
    from . import settings as S
    return S.studio_home() / FILE


def _digest(pin: str, salt: bytes, iterations: int) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", pin.encode("ascii"), salt, iterations)


def record_of(pin) -> dict:
    """The file's content for `pin` (four digits): a new salt each time, never the PIN itself."""
    if not isinstance(pin, str) or not PIN_RE.match(pin):
        raise PinError("the PIN is four digits")
    salt = secrets.token_bytes(16)
    return {"format": FORMAT, "algorithm": ALGORITHM, "iterations": ITERATIONS, "salt": salt.hex(),
            "hash": _digest(pin, salt, ITERATIONS).hex()}


def write(pin, home=None) -> Path:
    """Set the PIN: the file written whole (a temporary file, then replaced). The studio home must exist."""
    f = path(home)
    rec = record_of(pin)
    from . import studiohome as H
    H.refuse_real(f.parent, "set the chat's PIN in")      # a test never writes the real studio home
    if not f.parent.is_dir():
        raise PinError(f"the studio home {f.parent} does not exist")
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_text(json.dumps(rec, indent=1) + "\n", encoding="utf-8")
    os.replace(tmp, f)
    return f


def clear(home=None) -> bool:
    """Remove the PIN (no lock from then on); True when there was one."""
    f = path(home)
    from . import studiohome as H
    H.refuse_real(f.parent, "clear the chat's PIN in")
    if not f.exists():
        return False
    f.unlink()
    return True


def _read() -> dict | None:
    """The PIN's record; None without a file; {} for a file that cannot be read (the chat then stays locked)."""
    f = path()
    try:
        raw = f.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        return None
    except OSError:
        return {}
    try:
        doc = json.loads(raw)
        if (isinstance(doc, dict) and doc.get("algorithm") == ALGORITHM and isinstance(doc.get("iterations"), int)
                and 1 <= doc["iterations"] <= 10_000_000 and bytes.fromhex(doc["salt"]) and bytes.fromhex(doc["hash"])):
            return doc
    except (ValueError, KeyError, TypeError):
        pass
    return {}


def _wait_left() -> int:
    return max(0, math.ceil(_mem["until"] - _clock()))


def all_agents() -> bool:
    """The switch `chat.lock_all_agents`: the lock also stands before the routes outside the chat that start an agent."""
    try:
        from . import agentset as AGS
        return bool(AGS.get("chat.lock_all_agents"))
    except Exception:   # noqa: BLE001  (a setting that cannot be read is the default)
        return False


def _state(rec: dict | None) -> dict:
    if rec is None:
        return {"set": False, "locked": False, "wait": 0, "all_agents": all_agents()}
    is_open = bool(rec) and _mem["open"] is not None and hmac.compare_digest(_mem["open"], rec.get("hash", ""))
    return {"set": True, "locked": not is_open, "wait": 0 if is_open else _wait_left(), "all_agents": all_agents()}


def state() -> dict:
    """{"set": a PIN is set, "locked": the chat is locked now, "wait": seconds until the next try is looked at}."""
    rec = _read()
    with _lock:
        return _state(rec)


def locked() -> bool:
    return state()["locked"]


def words():
    """The refusal's sentence with its code (`refuse.chat_locked`)."""
    from . import texts as T
    return T.coded(WORDS, "refuse.chat_locked")


def refuse() -> None:
    """Called where a turn would start: raises `ChatLocked` while the chat is locked."""
    if locked():
        raise ChatLocked(words())


def agents_locked() -> bool:
    """The chat is locked and the switch `chat.lock_all_agents` is on."""
    return all_agents() and locked()


def refuse_agents() -> None:
    """Called where a job's agent would start or go on (outside the chat): raises `ChatLocked` when `agents_locked`."""
    if agents_locked():
        raise ChatLocked(words())


def lock() -> dict:
    """Lock again (the wrong tries and a running wait stay as they are)."""
    with _lock:
        _mem["open"] = None
    return state()


def unlock(pin) -> dict:
    """Check `pin`: {"ok", "lock": the state after it, "tries_left"}. During the wait nothing is checked."""
    rec = _read()
    with _lock:
        if rec is None:
            return {"ok": True, "lock": _state(rec)}
        if _wait_left() > 0:
            return {"ok": False, "lock": _state(rec), "tries_left": 0}
        if _mem["wrong"] >= TRIES:       # the wait is over: three new tries
            _mem["wrong"] = 0
        good = False
        if rec and isinstance(pin, str) and PIN_RE.match(pin):
            try:
                got = _digest(pin, bytes.fromhex(rec["salt"]), rec["iterations"])
                good = hmac.compare_digest(got, bytes.fromhex(rec["hash"]))
            except (ValueError, KeyError, TypeError):
                good = False
        if good:
            _mem.update(open=rec["hash"], wrong=0, until=0.0)
            return {"ok": True, "lock": _state(rec)}
        _mem["open"] = None
        _mem["wrong"] += 1
        if _mem["wrong"] >= TRIES:
            _mem["until"] = _clock() + WAIT_S
        return {"ok": False, "lock": _state(rec), "tries_left": max(0, TRIES - _mem["wrong"])}


def reset() -> None:
    """As after a server start: locked, no wrong tries (the tests)."""
    with _lock:
        _mem.update(open=None, wrong=0, until=0.0)


def refusal() -> tuple[int, dict]:
    from . import texts as T
    return 423, T.error(words(), locked=True, lock=state())


def _guard(fn, is_locked):
    @functools.wraps(fn)
    def guarded(query, body):
        if is_locked():
            return refusal()
        try:
            return fn(query, body)
        except ChatLocked:
            return refusal()
    return guarded


def guard(fn):
    """A route that the locked chat refuses: 423 with the lock's state, before the handler is called and also when it
    meets the lock further in (`ChatLocked`)."""
    return _guard(fn, locked)


def guard_agents(fn):
    """A route outside the chat that starts an agent: refused as `guard` does, but only with the switch
    `chat.lock_all_agents` on."""
    return _guard(fn, agents_locked)


# ------------------------------------------------------------------------------------------------------- routes --

def _lock_state(query, body):
    return 200, {"lock": state()}


def _unlock(query, body):
    return 200, unlock((body or {}).get("pin"))


def _lock_again(query, body):
    return 200, {"lock": lock()}


for _f in (_lock_state, _unlock, _lock_again):     # they keep their own lock and wait for no other route of the studio
    _f.unlocked = True

ROUTES = {("GET", PREFIX + "chat_lock_state"): _lock_state,
          ("POST", PREFIX + "chat_unlock"): _unlock,
          ("POST", PREFIX + "chat_lock"): _lock_again}
