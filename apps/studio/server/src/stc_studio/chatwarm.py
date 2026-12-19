"""The chat agent's first turn prepared before the architect writes (the studio setting `chat.warm`, on).

A conversation's first turn was its slowest: the agent's process starts cold, the rules are read for the first time and
the agent reads its log and the view's start page before it answers. So when the page asks for the conversation of a
project that has none yet (`chat_state`, which the page asks as soon as a project is open), the served studio starts
one hidden run of the same agent with the same rules, tools and folder: it is told to read `log.md` and
`view/README.md`, to change nothing and to answer `ready`. Its session becomes the conversation's, so the architect's
first message is a resumed turn like every later one.

- Hidden: it is no turn (the conversation shows nothing, `busy` stays false); its record is `warm` in the chat's
  state file {state, session, at, duration_s, cost_usd, error}, its log `chat/logs/warm.log`.
- Once per conversation: again only after "New conversation". A warm-up that fails leaves the conversation as it was
  (the first turn then starts cold, as before).
- A message sent while it runs waits for it (`settle`, at most `WAIT_S`), then resumes its session; one that takes
  longer is ended and the turn starts cold.
- Anything it changed against its instruction is undone as after a turn; what it put into the outbox is removed.
- Its cost belongs to no turn: the first turn's cost is the conversation's total less the warm-up's (`chat.own_cost`).

Only the served studio does this (`enable`, called by `app.run`), only for an adapter that says `"warm": true` (the
shipped Claude Code entry), and only with the setting on: a test's server and a fake agent never start one.
"""
from __future__ import annotations

import json
import threading
import time
import uuid
from pathlib import Path

from stc.floorplan import agents as AG

from . import agentenv as AE
from . import agentset as AGS
from . import chatlock as CLK

PROMPT = ("The studio: the architect has just opened this project and has not written yet. Get ready for their first message: read "
          "`log.md` and `view/README.md` now, as at the start of any conversation. Write and edit nothing, run no command, post no "
          "card and no proposal. Then answer with the one word: ready")
LIMIT_S = 120.0         # a warm-up that takes longer is ended
WAIT_S = 30.0           # how long a message waits for a running warm-up
_ON = {"on": False}
_runs: dict = {}        # project folder -> {"thread", "proc", "session"}
_seen: set = set()      # projects decided in this process (cleared by a new conversation)
_lock = threading.Lock()


def enable(on: bool = True) -> None:
    """Turned on by the served studio (`app.run`); a server made for a test never does."""
    _ON["on"] = bool(on)


def wanted(ad: dict) -> bool:
    return _ON["on"] and bool(ad.get("warm")) and bool(AGS.get("chat.warm"))


def forget(p) -> None:
    """A new conversation: its first turn may be prepared again."""
    with _lock:
        _seen.discard(str(Path(p)))


def running(p) -> bool:
    with _lock:
        r = _runs.get(str(Path(p)))
    return bool(r and r["thread"].is_alive())


def maybe(p) -> bool:
    """Start the warm-up of `p` when it is due; True when one was started. Cheap when it is not (one look per project)."""
    from . import chat as CH
    p = Path(p)
    key = str(p)
    with _lock:
        if not _ON["on"] or key in _seen or key in _runs:
            return False
    if CLK.locked():        # the chat locked by its PIN: no agent process; looked at again once it is open
        return False
    with _lock:
        if key in _seen or key in _runs:
            return False
        _seen.add(key)
    try:
        ad = CH.adapter()
        if not wanted(ad) or CH.IDLE.held():
            return False
        with CH._lock:
            st = CH.load_state(p)
            stale = CH.rules_stale(st)       # a conversation begun under other rules: the next turn starts a new one
            if ((st.get("session_started") or st.get("warm")) and not stale) or CH.busy(p) or not CH.orchestrator_dir(p).is_dir():
                return False
            return _start(p, ad, st)
    except Exception:   # noqa: BLE001  (a warm-up that cannot start changes nothing: the first turn starts cold)
        return False


def _start(p: Path, ad: dict, st: dict) -> bool:
    from . import brief as BR
    from . import chat as CH
    from . import agentshell as ASH
    from . import desk as DK
    from . import owncode as OC
    from . import project as PJ
    from . import view as VW
    cdir = CH._cdir(p)
    (cdir / "logs").mkdir(parents=True, exist_ok=True)
    session = str(uuid.uuid4())
    rules = CH.rules_text()
    log, last = cdir / "logs" / "warm.log", cdir / "logs" / "warm.last.md"
    for f in (log, last):
        if f.is_file():
            f.unlink()
    from . import effort as EF
    cmd = AG.argv(ad, model=EF.model_of("chat", ad, AG.default_model(ad)), prompt=PROMPT, prompt_file=cdir / "rules.md", run_dir=CH.orchestrator_dir(p),
                  last_message=last, role="orchestrator")
    bdir = str(BR.brief_dir(p).resolve())
    cmd = [a.replace("{rules}", rules).replace("{brief_dir}", bdir) for a in cmd]
    if ad.get("effort_argv") and "low" in (ad.get("efforts") or []):
        cmd += [a.replace("{effort}", "low") for a in ad["effort_argv"]]
    for a in (ad.get("session_argv") or {}).get("new") or []:
        cmd.append(a.replace("{session}", session))
    PJ.write_bytes(cdir / "rules.md", (rules + "\n").encode("utf-8"))
    DK.install(p)
    shell = ASH.for_chat(p, ad, root=CH.orchestrator_dir(p), brief=bdir, desk=p / "desk-tools")
    if shell is not None:
        cmd = ASH.apply(cmd, shell)
    ctx = CH._context(p, None)
    VW.write(p, CH.canvas_text(p, ctx), ctx)
    before = CH.snapshot(p)
    outbox = {f.name for f in (CH.orchestrator_dir(p) / "outbox").glob("*") if f.is_file()}
    with OC.own_python_on_path():
        proc, fh = AG.start(cmd, CH.orchestrator_dir(p), log, env=AE.for_agent())
    st["warm"] = {"state": "running", "session": session, "at": PJ.now(), "pid": proc.pid, "create_time": CH._proc_info(proc.pid),
                  "rules": CH.rules_key(rules)}
    CH._save_state(p, st)
    th = threading.Thread(target=_watch, args=(p, ad, proc, fh, session, before, outbox, log, last), daemon=True, name="studio-chat-warm")
    with _lock:
        _runs[str(p)] = {"thread": th, "proc": proc, "session": session}
    th.start()
    return True


def _watch(p: Path, ad: dict, proc, fh, session: str, before: dict, outbox: set, log: Path, last: Path) -> None:
    from . import chat as CH
    t0 = time.time()
    note = None
    try:
        while True:
            try:
                proc.wait(timeout=0.3)
                break
            except Exception:   # noqa: BLE001  (TimeoutExpired)
                pass
            with _lock:
                ended = (_runs.get(str(p)) or {}).get("end")
            if ended or time.time() - t0 > LIMIT_S:
                CH._kill_tree(proc.pid, None)
                note = "ended for the architect's message" if ended else f"no answer after {LIMIT_S:g} s"
    finally:
        try:
            fh.close()
        except Exception:   # noqa: BLE001
            pass
    try:
        with CH._lock, CH.BR.FILES_LOCK:
            st = CH.load_state(p)
            w = st.get("warm") or {}
            if w.get("session") != session or w.get("state") != "running":
                return
            turn = st["turns"][-1] if st.get("turns") else None
            try:
                if not (turn and turn.get("state") == "running"):      # a turn that started meanwhile keeps its own files
                    CH._undo(p, before)
                    CH.drop_code_files(p)
                    for f in (CH.orchestrator_dir(p) / "outbox").glob("*"):
                        if f.is_file() and f.name not in outbox:
                            f.unlink()                     # a card it was told not to post
            except Exception:   # noqa: BLE001
                pass
            out = AG.read_output(ad, log, last)
            prog = CH._stream_progress(log)
            ok = note is None and proc.returncode == 0 and not out.get("error") and bool(prog.get("session"))
            w.update(state="done" if ok else "failed", duration_s=round(time.time() - t0, 1), cost_usd=out.get("cost_usd"),
                     error=None if ok else (note or out.get("error") or f"exit code {proc.returncode}"))
            w.pop("pid", None)
            w.pop("create_time", None)
            if ok and (not st.get("session_started") or CH.rules_stale(st, w.get("rules"))):
                w["session"] = prog["session"]
                st["session"], st["session_started"], st["rules"] = prog["session"], True, w.get("rules")
            st["warm"] = w
            CH._save_state(p, st)
    finally:
        with _lock:
            _runs.pop(str(p), None)


def kick(p) -> None:
    """From the page's request for the conversation: start the warm-up on its own thread when it may be due (the
    request is answered at once)."""
    key = str(Path(p))
    with _lock:
        if not _ON["on"] or key in _seen or key in _runs:
            return
    if CLK.locked():
        return
    threading.Thread(target=maybe, args=(p,), daemon=True, name="studio-chat-warm-start").start()


def settle(p, wait_s: float | None = None) -> None:
    """Before a message is sent or a new conversation starts: a running warm-up is waited for (at most `wait_s`), then
    ended. Call it without the chat's lock held."""
    key = str(Path(p))
    with _lock:
        r = _runs.get(key)
    if not r:
        return
    r["thread"].join(WAIT_S if wait_s is None else wait_s)
    if r["thread"].is_alive():
        with _lock:
            if key in _runs:
                _runs[key]["end"] = True
        r["thread"].join(20)


def record(p) -> dict | None:
    from . import chat as CH
    w = CH.load_state(Path(p)).get("warm")
    return json.loads(json.dumps(w)) if isinstance(w, dict) else None
