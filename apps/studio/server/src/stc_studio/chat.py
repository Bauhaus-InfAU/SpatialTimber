"""The chat with the orchestrator (T018; decisions AP9, AP11, AP13; `DESIGN.md` section 2).

One Claude Code agent per project (model opus), one continuing conversation: the first turn passes `--session-id`,
every later turn `--resume`s it (as `stc.serve.studio.chat` does). It is started through the adapter path of
`stc.floorplan.agents` (argv; start with stdin closed in its own process group, no window; output into
`chat/logs/turn-<n>.log`), in `<project>/orchestrator/` with `<project>/brief/` added. The adapter list is
`orchestrator_agents.json`, or the file named by `STC_STUDIO_ORCHESTRATOR_AGENTS` (agent name:
`STC_STUDIO_ORCHESTRATOR_AGENT`, default `claude-code`); the rules (`orchestrator_rules.md`) go into the system prompt.

A turn: the architect's words and the canvas context (`{subdivision, selection: [{apartment, room, design}], comments: [ids],
sheet, uploads: [ids], research: [ids], parts: [{part, key, words}]}`, stored as `chat/context/turn-<n>.json`; a comment
may carry a sketch, AP24; uploads and research are the chips of STEP2.md section 7, `parts` the chips of the
studio's parts, EXTEND.md 3.4) → the server rewrites `orchestrator/view/`, keeps a snapshot of
`orchestrator/` (without `view/`) and `brief/`, and starts the agent with a prompt of three short blocks (the studio line,
"Since your last turn", "Canvas") and the architect's words. While it runs, `chat_state` ingests `orchestrator/outbox/` (job
proposals become jobs in state `proposed` through the jobs part, option cards become `O<n>`) and shows its progress.
After it (or a stop, or the time limit, 15 minutes, `STC_STUDIO_TURN_TIMEOUT_S`): every change outside the four
brief files, `log.md`, `notes/` and `outbox/` is undone and listed, brief lines without an id get one, the changed brief
lines are listed from the files, the outbox is ingested once more, and the reply (the stream's `result`, else its last
text pieces) is recorded with cost and time. While a turn runs, panel edits of the brief, brief resets, accepting brief
changes and building edits are refused.

Files: `chat/chat.json` (session, turns with their cards), `chat/options.json` (option cards and the architect's choices),
`chat/context/turn-<n>.json`, `chat/turn-<n>.before.json` (the snapshot for the undo), `chat/turn-<n>.after.json` (the
brief after the turn, for "Since your last turn"), `chat/logs/turn-<n>.log`, `.last.md`, `.prompt.md`,
`chat/cards/O<n>/<key>.png`.

The reuse and archive cards (ARCHIVE.md sections 2 to 4): `outbox/archive-*.json` (the desk verb
`archive-add`) becomes an archive card `R<n>` (`archive_add.add_card`, the pre-check again), `outbox/fix-*.json`
(`archive-fix`) a fix card `R<n>`; each waits for the architect's click. `outbox/research-*.json` (the desk verb `research-save`)
becomes research of the project `N<k>` (`research.save_note`), available at once to every agent. `chat_state` shows them under their turn with their state, and
takes up a card left `adding` by a server restart (`archive_add.resume`, once per project and server).
`card_picture` serves the pictures of option cards and of archive cards.

The cards of the studio's parts (EXTEND.md 3.4, E0): `outbox/card-*.json` (the desk verb `card <part> <file>`) becomes
`O<n>` (`extend.cards.take`, checked again by the part's `validate_card`), shown under its turn as type `part` with the
part's words, picture and actions (`part_card`); only the architect's click runs an action (route `card_act`).

The settings of the studio (AP31 layer 1, EXTEND.md section 1): `outbox/settings-*.json` (the desk verb `set`) waits in
the outbox while the turn runs and is applied when the turn has ended as `done` (`settings.apply`, checked again; one
change `G<n>` per file, for the whole studio), shown under the reply as a card `settings` with its line and Undo; a file
of a stopped or failed turn is refused with words. "Since your last turn" names the changes this project's chat did not
make (an Undo by click, a change from another project), and `chat_state` answers `settings_rev`.

The automatic windows (AP66, H164): `outbox/windows-*.json` (the desk verb `windows auto place|on|off|clear [floor]`)
waits like a settings change and runs when the turn has ended as `done` (`window_auto.run`, checked again), shown under
the reply as a card `windows` (the run `A<n>` and its words); the page takes the run into the canvas's timeline, so Ctrl+Z
undoes it. A file of a stopped or failed turn is refused with words.

What the agent sets up on the architect's screen (`uicmd.py`): `outbox/ui-*.json` (the desk verb `ui`) waits like a settings
change and is taken when the turn has ended as `done` (checked again), as a card `{type: "ui", id, commands}` under the
reply, `id` counted per project (`ui_seq` in chat.json). The page runs each card's commands once with the functions of
its own controls; the server keeps no view state. The page says what it shows with every message (the context's `ui`),
which the prompt names in a line "Screen" after "Canvas".

What the agent offers to change in the project (`changecmd.py`): `outbox/change-*.json` (the desk verb `change`) waits like
a `ui` file and is taken when the turn has ended as `done` (checked again): each change one card `{type: "change", id,
command: {do, ...}, title, words, effect, state}` under the reply, `id` counted per project (`change_seq` in chat.json). Nothing changes
until the architect presses Apply: the page then runs the card with the function of its own control and tells the server what
happened (route `change_card {folder, id, act: start | applied | failed | dismiss, words}`; `change_act`). The criteria
cards of one document stand under a record `{type: "change_group", id, title, cards, count}` (`changecmd.offer`), and
`outbox/comply-*.json` (the desk verb `comply`) becomes a table `{type: "compliance", id, document, rules, apartments,
all}` of the design in use judged against a document's rules by the studio's own checks (`comply.py`). The card's
state is stored with the turn, so a reload shows it and a card that was applied cannot be applied again. The clicks
are named to the agent in "Since your last turn".

The server's own files in `brief/` (`SERVER_FILES`: the record of the criteria checks, the criteria's stamp, the standard
design files' record) are written by the server while a turn runs (the criteria sync on a brief read): the turn's undo
leaves them as they are and does not list them; one that was deleted is put back.

A turn's cost: the agent reports the conversation's running total (`total_cost_usd` under `--resume`); a turn keeps it
as `cost_total_usd` and its own share, the difference to the turn before it in the same conversation, as `cost_usd`.

Agent-written code (decision DP23, STEP2.md section 5.1): the orchestrator goes online and runs only the
desk tool, so after its turn every file with a code extension in `notes/` and `outbox/` (also `outbox/done/`) is removed
and listed with the turn's undone changes. The cards of tools agents proposed (`toolbox.cards`, `T<n>`) are part of
`chat_state` (`tools`), shown as messages of their jobs.

Contract (DESIGN.md section 7): `busy(p)`.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import quote

from stc.floorplan import agents as AG
from . import architect as AR
from . import brieffiles as BF
from . import brief as BR
from . import canvas as CV
from . import desk as DK
from . import project as PJ
from . import view as VW
from . import idle as IDLE
from . import owncode as OC
from . import agentenv as AE
from . import agentset as AGS
from . import agentshell as ASH
from . import chatlock as CLK
from . import chatwarm as CW
from . import changecmd as CC
from . import uicmd as UC

CHAT_DIR = "chat"
STATE = "chat.json"
OPTIONS = "options.json"
FORMAT = "stc-studio-chat@1"
OPTIONS_FORMAT = "stc-studio-options@1"
DEFAULT_FILE = Path(__file__).with_name("orchestrator_agents.json")
RULES = Path(__file__).with_name("orchestrator_rules.md")


def rules_key(text: str | None = None) -> str:
    """The rules a conversation was started under, as a short hash of their text (2026-12-18). The rules go into the
    system prompt of the agent's process; a resumed conversation was seen to answer by the rules it began with, not by
    the file of today (a line added to the rules was unknown to a resumed session and known to a new one). So a
    conversation keeps the key of its rules (`rules` in chat.json) and is resumed only while the key is the same."""
    import hashlib
    t = rules_text() if text is None else text.strip()
    return hashlib.sha256(t.encode("utf-8")).hexdigest()[:16]


def rules_stale(st: dict, key: str | None = None) -> bool:
    """Whether the conversation of `st` began under other rules than today's (or before the key was kept): its next
    turn starts a new conversation, which reads log.md first as every new one does."""
    return bool(st.get("session") and st.get("session_started")) and st.get("rules") != (key or rules_key())
PREFIX = "/api/studio/"
TIMEOUT_S = 15 * 60
FRESH_S = 1.0          # a file younger than this is left in the outbox while the turn runs (the agent may still write it)
CARD_RE = re.compile(r"^O[1-9][0-9]{0,6}$")
KEY_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,11}$")
ENDED = ("done", "failed", "stopped")

_lock = threading.RLock()
_running: dict[str, dict] = {}   # str(project folder) -> {"proc", "fh", "thread", "n"}

ORCH_README = """# The orchestrator's folder of this studio project

Your rules are in your system prompt; CLAUDE.md files outside this folder do not apply.
In a new conversation read `log.md` first, then `view/README.md`.

- `log.md`: your project log (one dated line per request, decision or proposal).
- `notes/`: your own notes and research.
- `outbox/`: proposals and option cards, written by the desk tool (`python ../desk-tools/studio.py ...`).
- `view/`: the project as the studio sees it, rewritten before every turn (read only).
- `../brief/`: the project's brief, the four files you may edit.
"""
LOG_HEAD = "# Project log\n\nOne dated line per request, decision or proposal (kept by the orchestrator).\n\n"


class ChatError(ValueError):
    pass


def timeout_s() -> float:
    v = os.environ.get("STC_STUDIO_TURN_TIMEOUT_S")
    try:
        return float(v) if v else TIMEOUT_S
    except ValueError:
        return TIMEOUT_S


def agents_file() -> Path:
    env = os.environ.get("STC_STUDIO_ORCHESTRATOR_AGENTS")
    return Path(env) if env else DEFAULT_FILE


def agent_name() -> str:
    return os.environ.get("STC_STUDIO_ORCHESTRATOR_AGENT") or "claude-code"


def adapter() -> dict:
    return with_web(AG.get(agent_name(), agents_file()))


WEB_TOOLS = ("WebSearch", "WebFetch")
NO_WEB = ("## No web in this chat\n\nThe chat of this studio does not fetch from the internet: you have no web search and no web "
          "reading here, whatever these rules say about the web elsewhere. When a request needs something from the web, say "
          "plainly in one sentence that the chat of this studio does not fetch from the internet, and go on with what the "
          "brief, the architect's uploads and the project's saved research hold.")


def with_web(ad: dict) -> dict:
    """The adapter as the setting `chat.web` wants it (`agentset`; on by default, the project lead's decision of
    2026-12-18): off, the web tools are neither offered (`--tools`) nor allowed, and they are named among the refused
    tools. On, what the chat agent can read can leave the machine in an address it fetches, and a fetched page reaches
    it as text: its rules say how it treats both (`orchestrator_rules.md`, "Sketches, documents and research")."""
    if AGS.get("chat.web"):
        return ad
    argv, out, i = list(ad.get("argv") or []), [], 0
    seen = False
    while i < len(argv):
        a = argv[i]
        out.append(a)
        if a == "--tools" and i + 1 < len(argv):
            out.append(",".join(t for t in argv[i + 1].split(",") if t.strip() not in WEB_TOOLS))
            i += 1
        elif a == "--disallowedTools":
            out += [t for t in WEB_TOOLS if t not in argv]
            seen = True
        i += 1
    out = [a for k, a in enumerate(out) if not (a in WEB_TOOLS and "--allowedTools" in out and _between(out, k))]
    if not seen and "--tools" in argv:
        out += ["--disallowedTools", *WEB_TOOLS]
    return dict(ad, argv=out, allowed_tools=[t for t in ad.get("allowed_tools") or [] if t not in WEB_TOOLS])


def _between(argv: list, k: int) -> bool:
    """`argv[k]` is a value of `--allowedTools` (it stands after that option and before the next one)."""
    j = k
    while j >= 0 and not str(argv[j]).startswith("--"):
        j -= 1
    return j >= 0 and argv[j] == "--allowedTools"


def rules_text() -> str:
    """The agent's rules (`orchestrator_rules.md`), with the paragraph on the web when the studio does not fetch."""
    rules = RULES.read_text(encoding="utf-8").strip()
    return rules if AGS.get("chat.web") else rules + "\n\n" + NO_WEB


def _cdir(p) -> Path:
    return Path(p) / CHAT_DIR


def orchestrator_dir(p) -> Path:
    return Path(p) / "orchestrator"


def install(p) -> None:
    """The chat's files and the orchestrator's folder of a new project."""
    c = _cdir(p)
    for d in (c / "logs", c / "context", c / "cards"):
        d.mkdir(parents=True, exist_ok=True)
    if not (c / STATE).is_file():
        PJ.write_json(c / STATE, _empty())
    if not (c / OPTIONS).is_file():
        PJ.write_json(c / OPTIONS, {"format": OPTIONS_FORMAT, "cards": [], "choices": {}})
    o = orchestrator_dir(p)
    for d in (o / "notes", o / "outbox" / "done", o / "view"):
        d.mkdir(parents=True, exist_ok=True)
    PJ.write_bytes(o / "CLAUDE.md", ORCH_README.encode("utf-8"))
    if not (o / "log.md").is_file():
        PJ.write_bytes(o / "log.md", LOG_HEAD.encode("utf-8"))


def _empty() -> dict:
    return {"format": FORMAT, "session": None, "session_started": False, "turns": []}


def load_state(p) -> dict:
    f = _cdir(p) / STATE
    if f.is_file():
        try:
            return json.loads(f.read_bytes().decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            pass
    return _empty()


def _save_state(p, st: dict) -> None:
    PJ.write_json(_cdir(p) / STATE, st)


def _load_options(p) -> dict:
    return PJ.read_json(_cdir(p) / OPTIONS) or {"format": OPTIONS_FORMAT, "cards": [], "choices": {}}


# ------------------------------------------------------------------------------------------------------ processes --
# _alive and _kill_tree: copies of the private helpers of stc.serve.studio.chat

def _proc_info(pid: int) -> float | None:
    try:
        import psutil
        return psutil.Process(pid).create_time()
    except Exception:   # noqa: BLE001
        return None


def _alive(pid: int | None, create_time: float | None) -> bool:
    if not pid:
        return False
    try:
        import psutil
        q = psutil.Process(pid)
        if q.status() == psutil.STATUS_ZOMBIE:
            return False
        return create_time is None or abs(q.create_time() - create_time) <= 0.01
    except Exception:   # noqa: BLE001
        return False


def _kill_tree(pid: int, create_time: float | None) -> bool:
    """End the agent process `pid` and its children, only if it is the process recorded (same start time)."""
    try:
        import psutil
        q = psutil.Process(pid)
        if create_time is not None and abs(q.create_time() - create_time) > 0.01:
            return False
        procs = q.children(recursive=True) + [q]
        for x in procs:
            try:
                x.kill()
            except psutil.NoSuchProcess:
                pass
        psutil.wait_procs(procs, timeout=10)
        return True
    except Exception:   # noqa: BLE001
        return False


def busy(p) -> bool:
    """True while a turn of this project's orchestrator runs."""
    key = str(Path(p))
    with _lock:
        if key in _running:
            return True
    st = load_state(Path(p))
    t = st["turns"][-1] if st["turns"] else None
    if t and t.get("state") == "running":
        if _alive(t.get("pid"), t.get("create_time")):
            return True
        _finalize(Path(p), t["n"], "failed", note="the orchestrator's process ended while the server was not watching it")
    return False


# ------------------------------------------------------------------------------------------- snapshot and undo --

BRIEF_FILES = tuple(f"brief/{n}" for n in BR.NAMES)
# the server's own files in brief/: written by the server (the criteria sync, the standard's record), also while a turn
# runs; never the agent's, so the turn's undo neither puts an older state back nor lists them
# Parts of the page that have no part of the server behind them, whose chips go with a message all the same: the Options
# panel says what it is open on and what is picked in it (web studio/options.ts `optionChips`). Without its name here a
# message sent while Options is open was refused.
PAGE_PARTS = ("options",)
SERVER_FILES = ("brief/checks.json", "brief/criteria_state.json", "brief/.check_error.json", "brief/standard.json")


def _free(rel: str) -> bool:
    """A path the orchestrator may change freely (its content is not kept in the snapshot)."""
    return rel == "orchestrator/log.md" or rel.startswith(("orchestrator/notes/", "orchestrator/outbox/"))


def _allowed(rel: str) -> bool:
    return _free(rel) or rel in BRIEF_FILES


def _walk(p: Path):
    """(relative path, is_dir) of everything under orchestrator/ (without view/) and brief/."""
    for top in ("orchestrator", "brief"):
        base = p / top
        if not base.is_dir():
            continue
        for root, dirs, files in os.walk(base):
            rroot = Path(root).relative_to(p).as_posix()
            if rroot == "orchestrator":
                dirs[:] = [d for d in dirs if d != "view"]
            for d in dirs:
                yield f"{rroot}/{d}", True
            for f in files:
                yield f"{rroot}/{f}", False


def snapshot(p) -> dict:
    """{"files": {rel: text or None}, "dirs": [rel]}: text (bytes kept through surrogateescape) for every file the
    orchestrator may not change and for the four brief files; None for its free files."""
    p = Path(p)
    files, dirs = {}, []
    for rel, is_dir in _walk(p):
        if is_dir:
            dirs.append(rel)
        elif not rel.endswith(".tmp"):
            files[rel] = None if _free(rel) else (p / rel).read_bytes().decode("utf-8", errors="surrogateescape")
    return {"files": files, "dirs": sorted(dirs)}


def drop_code_files(p: Path) -> list[dict]:
    """Every file with a code extension in the orchestrator's `notes/` and `outbox/` removed, listed like the undo's."""
    from . import jobfolder as JF
    out = []
    o = orchestrator_dir(p)
    for top in ("notes", "outbox"):
        for f in JF.code_files(o / top):
            rel = f.relative_to(Path(p)).as_posix()
            try:
                f.unlink()
                out.append({"path": rel, "what": "removed (a code file: agents that go online write no code)"})
            except OSError as e:
                out.append({"path": rel, "what": f"a code file that could not be removed: {e}"})
    return out


def _undo(p: Path, before: dict) -> list[dict]:
    after = snapshot(p)
    bf, af = before["files"], after["files"]
    restored = []
    for rel in sorted(set(bf) | set(af)):
        if _free(rel):
            continue
        if rel in BRIEF_FILES and rel in af:   # edited brief files stay (a deleted one is put back)
            continue
        if rel in SERVER_FILES and rel in af:  # the server's own: as the server left them (a deleted one is put back)
            continue
        if rel in bf and rel in af and bf[rel] == af[rel]:
            continue
        f = p / rel
        if rel in bf:
            f.parent.mkdir(parents=True, exist_ok=True)
            PJ.write_bytes(f, bf[rel].encode("utf-8", errors="surrogateescape"))
            restored.append({"path": rel, "what": "changed back" if rel in af else "put back"})
        else:
            f.unlink(missing_ok=True)
            restored.append({"path": rel, "what": "removed (new file)"})
    keep = set(before["dirs"])
    for rel in sorted((r for r, d in _walk(p) if d), key=lambda r: -r.count("/")):
        if rel in keep or _free(rel + "/"):
            continue
        d = p / rel
        if d.is_dir() and not any(d.iterdir()):
            d.rmdir()
            restored.append({"path": rel + "/", "what": "removed (new folder)"})
    return restored


# --------------------------------------------------------------------------------------------------- the prompt --

STEP_NAMES = ("Building", "Floor", "Apartments", "Walls")


def _context(p, ctx) -> dict:
    """The canvas context of a turn, checked: {subdivision, selection: [{apartment, room, design}], comments, sheet,
    uploads, research}; `uploads` and `research` only when given. The chat and task bar (IN82 part 5, H310) adds the
    step shown, `step` (a step's name), and `left_out: ["subdivision"]` when the architect removed the subdivision's chip: the
    turn then names no subdivision (the selection is still checked against the current one)."""
    sid_now = PJ.current(p)
    if ctx is None:
        ctx = {}
    if not isinstance(ctx, dict):
        raise ChatError("context must be an object {subdivision, selection, comments, sheet}")
    left = ctx.get("left_out") or []
    if not isinstance(left, list) or not set(left) <= {"subdivision"}:
        raise ChatError('left_out must be a list of what the architect left out: ["subdivision"]')
    step = ctx.get("step")
    if step is not None and step not in STEP_NAMES:
        raise ChatError(f"step must be one of {', '.join(STEP_NAMES)}")
    sid = ctx.get("subdivision") or sid_now
    known = {a["id"]: a for a in PJ.apartments(p, sid)} if sid else {}
    sel = []
    for s in ctx.get("selection") or []:
        if not isinstance(s, dict) or s.get("apartment") not in known:
            raise ChatError(f"the selection names no apartment of subdivision {sid}: {s!r}")
        room = s.get("room")
        if room is not None and not (isinstance(room, dict) and set(room) <= {"key", "name"}):
            raise ChatError("a selected room must be {key, name}")
        sel.append({"apartment": s["apartment"], "room": room, "design": s.get("design") or None})
    cids = []
    for cid in ctx.get("comments") or []:
        CV.get(p, cid)
        if cid not in cids:
            cids.append(cid)
    sheet = ctx.get("sheet") or None
    if sheet is not None and not isinstance(sheet, str):
        raise ChatError("sheet must be a job id or null")
    out = {"subdivision": None if "subdivision" in left else sid, "selection": sel, "comments": cids, "sheet": sheet}
    if step:
        out["step"] = step
    if "subdivision" in left:
        out["left_out"] = ["subdivision"]
    ups = ctx.get("uploads") or []
    if not isinstance(ups, list):
        raise ChatError("uploads must be a list of upload ids")
    if ups:
        from . import uploads as UP
        if len(ups) > UP.MAX_PER_MESSAGE:
            raise ChatError(f"at most {UP.MAX_PER_MESSAGE} files go with one message")
        out["uploads"] = []
        for uid in ups:
            u = UP.get(p, uid)
            if u.get("status") == "reading":
                raise ChatError(f"{uid} \"{u.get('name')}\" is still being read; send in a moment")
            if u.get("status") != "ready":
                raise ChatError(f"{uid} \"{u.get('name')}\" cannot go with the message: it is {u.get('status')}")
            if uid not in out["uploads"]:
                out["uploads"].append(uid)
    res = ctx.get("research") or []
    if not isinstance(res, list):
        raise ChatError("research must be a list of research ids")
    if res:
        from . import research as RS
        out["research"] = []
        for rid in res:
            RS.get(p, rid)
            if rid not in out["research"]:
                out["research"].append(rid)
    pcs = _part_chips(ctx.get("parts"))
    if pcs:
        out["parts"] = pcs
    screen = UC.clean_screen(ctx.get("ui"))     # what the page shows (view, floor, zoom, panels, measures), for `ui`
    if screen:
        out["ui"] = screen
    return out


MAX_PART_CHIPS = 24
MAX_PART_WORDS = 400


def _part_chips(raw) -> list[dict]:
    """The chips of the studio's parts (EXTEND.md 3.4, E0; the page's `partChips`): `[{part, key, words}]`, each part a
    part of this server, the words the sentence the orchestrator reads (cut to `MAX_PART_WORDS`)."""
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ChatError("parts must be a list of {part, key, words}")
    if len(raw) > MAX_PART_CHIPS:
        raise ChatError(f"at most {MAX_PART_CHIPS} chips of the studio's parts go with one message")
    from . import seams as SM
    known = {n for n, _m in SM.parts()} | set(PAGE_PARTS)
    out, seen = [], set()
    for x in raw:
        if not isinstance(x, dict) or not all(isinstance(x.get(k), str) and x.get(k).strip() for k in ("part", "key", "words")):
            raise ChatError("a part's chip must be {part, key, words}, each a text")
        if x["part"] not in known:
            raise ChatError(f"the studio has no part {x['part']!r} (its chip cannot go with the message)")
        k = (x["part"], x["key"][:80])
        if k in seen:
            continue
        seen.add(k)
        out.append({"part": x["part"], "key": x["key"][:80], "words": " ".join(x["words"].split())[:MAX_PART_WORDS]})
    return out


def canvas_text(p, ctx: dict) -> str:
    sid = ctx.get("subdivision")
    apts = {a["id"]: a for a in PJ.apartments(p, sid)} if sid else {}
    accepted = PJ.accepted_of(p, sid) if sid else {}
    items = []
    for s in ctx.get("selection") or []:
        a = apts.get(s["apartment"], {})
        if s.get("room"):
            r = s["room"].get("name") or s["room"].get("key")
            items.append(f"{s['apartment']} room \"{r}\"" + (f" (design {s['design']})" if s.get("design") else ""))
        else:
            acc = f"accepted {accepted[s['apartment']]}" if s["apartment"] in accepted else "no accepted design"
            area = a.get("area")
            area_s = f"{area:.1f} m²" if isinstance(area, (int, float)) else "area not given"
            design = f"; design {s['design']}" if s.get("design") and s.get("design") != accepted.get(s["apartment"]) else ""
            items.append(f"{s['apartment']} ({VW.type_word(a.get('typeName'))}, {area_s}, {acc}{design})")
    parts = []
    if ctx.get("step"):
        parts.append(f"Step shown: {ctx['step']}.")
    if items:
        parts.append("selected " + "; ".join(items) + ".")
    for cid in ctx.get("comments") or []:
        parts.append(VW.comment_line(CV.get(p, cid), p))
    if ctx.get("sheet"):
        parts.append(f"Open sheet: {ctx['sheet']}.")
    if ctx.get("uploads"):
        from . import uploads as UP
        for uid in ctx["uploads"]:
            parts.append("Attached: " + UP.words(UP.get(p, uid)))
    if ctx.get("research"):
        from . import research as RS
        for rid in ctx["research"]:
            parts.append("Attached research: " + RS.words(RS.get(p, rid)))
    for pc in ctx.get("parts") or []:          # the chips of the studio's parts (E0): their own sentence
        parts.append(f"{pc['part'].capitalize()}: {pc['words'].rstrip('.')}.")
    return "Canvas: " + (" ".join(parts) if parts else "nothing selected.")


def _last_ended(st: dict) -> dict | None:
    return next((t for t in reversed(st["turns"]) if t.get("state") in ENDED), None)


def since_text(p, st: dict) -> str:
    prev = _last_ended(st)
    if prev is None:
        return "Since your last turn: this is the first turn of the project; read log.md, then view/README.md."
    events = []
    try:
        from . import jobs as J
        fn = J.events_since
    except (ImportError, AttributeError):
        fn = None
    if fn is not None:
        try:
            events += [str(e) for e in fn(Path(p), prev.get("finished") or prev.get("at")) or []]
        except Exception as e:   # noqa: BLE001  (the turn must not fail on the other part)
            events.append(f"(the job events could not be read: {e})")
    after = PJ.read_json(_cdir(p) / f"turn-{prev['n']}.after.json")
    if after is not None:
        ch = BR.diff_lines(after, BR.snapshot(p))
        if ch:
            events.append("Brief changed outside the chat: " + BR.describe(ch))
    try:
        from . import standard as SD   # the brief's files that moved to a newer standard (IN75)
        events += SD.events_since(p, prev.get("finished") or prev.get("at"))
    except Exception as e:   # noqa: BLE001
        events.append(f"(the notices of the standard design files could not be read: {e})")
    try:
        from . import settings as ST
        events += ST.events_since(p, prev.get("finished") or prev.get("at"))
    except Exception as e:   # noqa: BLE001  (the turn must not fail on the settings)
        events.append(f"(the changes of the studio's settings could not be read: {e})")
    try:
        events += _change_events(st)
    except Exception as e:   # noqa: BLE001  (the turn must not fail on the cards)
        events.append(f"(the clicks on the change cards could not be read: {e})")
    try:      # a compliance table of an earlier state of the criteria or the interiors: the agent can judge again
        from . import comply as CP
        last = next((c for t in reversed(st["turns"]) for c in reversed(t.get("cards") or [])
                     if isinstance(c, dict) and c.get("type") == "compliance"), None)
        stale = CP.stale_line(p, last)
        if stale:
            events.append(stale)
    except Exception:   # noqa: BLE001  (the turn must not fail on the hint)
        pass
    if not events:
        return "Since your last turn: nothing new."
    return "Since your last turn: " + " ".join(e.strip().rstrip(".") + "." for e in events)


def questions_text(p) -> str | None:
    """The jobs waiting for the architect's answer (AP19), one line for the prompt, or None."""
    try:
        from . import jobs as J
        fn = J.open_questions_text
    except (ImportError, AttributeError):
        return None
    try:
        return fn(Path(p))
    except Exception as e:   # noqa: BLE001  (the turn must not fail on the other part)
        return f"(the jobs' questions could not be read: {e})"


def brief_line(p) -> str | None:
    """The Design Brief's counts of lines that are on, as its panel shows them (`brief.counts_line`), or None."""
    try:
        return BR.counts_line(p)
    except Exception:   # noqa: BLE001  (the turn must not fail on the counts)
        return None


def studio_line(p, n: int, sid: str | None, resumed: bool, left_out: bool = False) -> str:
    new = "" if resumed else " (a new conversation: read log.md first)"
    if left_out:
        return f"[studio] turn {n}{new}; the architect left the subdivision out of this message."
    if not sid:
        return f"[studio] turn {n}{new}; no subdivision chosen yet."
    key = next((s.get("key") for s in PJ.load(p).get("subdivisions") or [] if s["id"] == sid), None)
    return f"[studio] turn {n}{new}; subdivision {sid} ({key}), {len(PJ.apartments(p, sid))} apartments."


# ------------------------------------------------------------------------------------------------------ the turn --

def _effort_argv(ad: dict, text: str, auto) -> list[str]:
    """The effort arguments of one turn of the studio agent (`effort.level("chat", ...)`, R9, H270): only for an agent
    whose list entry has `effort_argv` and the level among its `efforts`; else nothing (its own default)."""
    from . import effort as EF
    lv = EF.level("chat", text=text or "", auto=bool(auto))
    if not lv or not ad.get("effort_argv") or lv not in (ad.get("efforts") or []):
        return []
    return [a.replace("{effort}", lv) for a in ad["effort_argv"]]


# the one line a German page adds to a turn's prompt: the language, and where the page's own German names are (the
# file `chatnames` makes from the page's tables; `view._write` puts it into the agent's working folder)
LANG_DE = ("The page is shown in German: answer in German. Name criteria, their groups, goals, strategies, measures, rooms, steps "
           "and panels with the page's German names in view/names_de.md (read it once per conversation, before you name one); "
           "ids, file contents and commands stay English.")


def send(p, text, context=None, auto: dict | None = None, lang: str | None = None) -> dict:
    """Start one turn: the architect's `text` with the canvas `context`. `auto` marks an automatic turn (the architect's choice on an
    option card): its text is the sentence of the choice. `lang` is the language the page is shown in: "de" adds one line to the
    prompt, English adds none. Returns the turn as recorded."""
    p = Path(p)
    if not isinstance(text, str) or not text.strip():
        raise ChatError("the message is empty")
    CLK.refuse()          # the chat locked by its PIN (`chatlock`): no turn starts
    if IDLE.held():       # the supervisor is about to restart the studio (EXTEND.md 2.9): no new turn starts
        raise ChatError(IDLE.WORDS)
    try:
        ad = adapter()
        AG.require_confirmation(ad, False)
    except (AG.AgentError, AG.ConfirmationNeeded) as e:
        raise ChatError(str(e))
    from . import effort as EF
    model = EF.model_of("chat", ad, AG.default_model(ad))      # the studio's agent settings may name another (`model.chat`)
    CW.settle(p)          # a first turn being prepared (`chatwarm`): waited for, so this message resumes its session
    with _lock:
        if busy(p):
            raise ChatError("the orchestrator is still answering; wait for it or stop it")
        ctx = _context(p, context)
        st = load_state(p)
        if _ingest(p, st, final=True):   # a leftover of an earlier turn goes to that turn
            _save_state(p, st)
        n = 1 + max([t["n"] for t in st["turns"]] + [0])
        cdir = _cdir(p)
        for d in ("logs", "context"):
            (cdir / d).mkdir(parents=True, exist_ok=True)
        rules = rules_text()
        rkey = rules_key(rules)
        resume = bool(st.get("session") and st.get("session_started")) and not rules_stale(st, rkey)
        if not resume:          # none yet, or one begun under other rules: a new conversation under the rules of today
            st["session"], st["session_started"], st["rules"] = str(uuid.uuid4()), False, rkey
        canvas = canvas_text(p, ctx)
        asks = questions_text(p)
        counts = brief_line(p)
        prompt = "\n".join([studio_line(p, n, ctx["subdivision"], resume, "subdivision" in (ctx.get("left_out") or [])), since_text(p, st)] + ([asks] if asks else [])
                           + [canvas] + UC.screen_lines(ctx.get("ui")) + ([counts] if counts else []) + ([LANG_DE] if lang == "de" else [])
                           + [text.strip() if auto else f"The architect writes: {text.strip()}"])
        log = cdir / "logs" / f"turn-{n}.log"
        last = cdir / "logs" / f"turn-{n}.last.md"
        try:
            cmd = AG.argv(ad, model=model, prompt=prompt, prompt_file=cdir / "rules.md", run_dir=orchestrator_dir(p),
                          last_message=last, role="orchestrator")
        except AG.AgentError as e:
            raise ChatError(str(e))
        bdir = str(BR.brief_dir(p).resolve())
        cmd = [a.replace("{rules}", rules).replace("{brief_dir}", bdir) for a in cmd]
        cmd += _effort_argv(ad, text, auto)      # R9, H270: the studio's effort rule for its own agent's turn
        for a in (ad.get("session_argv") or {}).get("resume" if resume else "new") or []:
            cmd.append(a.replace("{session}", st["session"]))
        PJ.write_bytes(cdir / "rules.md", (rules + "\n").encode("utf-8"))
        PJ.write_bytes(cdir / "logs" / f"turn-{n}.prompt.md", (prompt + "\n").encode("utf-8"))
        PJ.write_json(cdir / "context" / f"turn-{n}.json", ctx)
        DK.install(p)
        shell = ASH.for_chat(p, ad, root=orchestrator_dir(p), brief=bdir, desk=p / "desk-tools")   # the command policy as its Bash rule
        if shell is not None:
            cmd = ASH.apply(cmd, shell)
        VW.write(p, canvas, ctx)
        before = snapshot(p)
        PJ.write_bytes(cdir / f"turn-{n}.before.json", json.dumps(before, ensure_ascii=True).encode("ascii"))
        turn = {"n": n, "at": PJ.now(), "user": text.strip(), "auto": auto, "context": ctx, "agent": ad["name"],
                "model": model, "session": st["session"], "resumed": resume, "state": "running", "log": str(log),
                "reply": None, "changes": [], "restored": [], "ids_given": [], "cards": [], "refused": [],
                "cost_usd": None, "duration_s": None, "error": None, "finished": None}
        try:
            with OC.own_python_on_path():      # the agent's `python ../desk-tools/studio.py` finds the server's interpreter
                proc, fh = AG.start(cmd, orchestrator_dir(p), log, env=AE.for_agent())
        except OSError as e:
            raise ChatError(f"the orchestrator could not be started: {e}")
        CV.mark_sent(p, ctx["comments"], n)
        turn.update(pid=proc.pid, create_time=_proc_info(proc.pid))
        st["turns"].append(turn)
        _save_state(p, st)
        th = threading.Thread(target=_watch, args=(p, n, proc, fh), daemon=True, name=f"studio-turn-{n}")
        _running[str(p)] = {"proc": proc, "fh": fh, "thread": th, "n": n}
        th.start()
    return turn


def _watch(p: Path, n: int, proc, fh) -> None:
    t0 = time.time()
    limit = timeout_s()
    state, note = "done", None
    try:
        while True:
            try:
                proc.wait(timeout=0.3)
                break
            except Exception:   # noqa: BLE001  (TimeoutExpired)
                pass
            t = next((x for x in load_state(p)["turns"] if x["n"] == n), None)
            if t and t.get("stop_requested"):
                _kill_tree(proc.pid, t.get("create_time"))
                state, note = "stopped", "stopped by the architect"
            elif time.time() - t0 > limit:
                _kill_tree(proc.pid, t.get("create_time") if t else None)
                span = f"{limit / 60:g} minutes" if limit >= 60 else f"{limit:g} s"
                state, note = "failed", f"no answer after {span}; the orchestrator was stopped"
    finally:
        try:
            fh.close()
        except Exception:   # noqa: BLE001
            pass
    if state == "done" and proc.returncode not in (0, None):
        state = "failed"
    try:
        _finalize(p, n, state, note=note, exit_code=proc.returncode)
    finally:
        with _lock:
            cur = _running.get(str(p))
            if cur and cur["n"] == n:
                _running.pop(str(p), None)


def _finalize(p: Path, n: int, state: str, note: str | None = None, exit_code=None) -> dict:
    """Undo changes outside the allowed paths, give missing ids, list the changed lines, ingest the outbox, record the
    reply."""
    with _lock, BR.FILES_LOCK:
        st = load_state(p)
        t = next((x for x in st["turns"] if x["n"] == n), None)
        if t is None or t.get("state") != "running":
            return t or {}
        cdir = _cdir(p)
        bp = cdir / f"turn-{n}.before.json"
        before = json.loads(bp.read_bytes().decode("ascii")) if bp.is_file() else {"files": {}, "dirs": []}
        restored = _undo(p, before) + drop_code_files(p)
        given = BF.assign_missing_ids(BR.brief_dir(p)) if BR.brief_dir(p).is_dir() else []
        final = BR.snapshot(p)
        start = {rel.split("/", 1)[1]: txt for rel, txt in before["files"].items() if rel in BRIEF_FILES}
        changes = BR.diff_lines(start, final)
        PJ.write_json(cdir / f"turn-{n}.after.json", final)
        try:
            ad = AG.get(t["agent"], agents_file())
        except Exception:   # noqa: BLE001
            ad = {"output": "claude-stream-json"}
        out = AG.read_output(ad, t["log"], Path(t["log"]).with_suffix(".last.md"))
        prog = _stream_progress(Path(t["log"]))
        reply = whole_reply(out.get("final"), prog["texts"]) or ("\n\n".join(prog["texts"]) if prog["texts"] else None)
        if prog["session"]:   # the id the agent reports is the one to resume next time
            st["session"], st["session_started"] = prog["session"], True
        error = note or out.get("error")
        if state == "failed" and exit_code not in (0, None):
            lines = Path(t["log"]).read_text(encoding="utf-8", errors="replace").splitlines() if Path(t["log"]).is_file() else []
            tail = [x for x in lines if x.strip() and not x.lstrip().startswith("{")][-3:]
            error = "; ".join(filter(None, [error, f"the orchestrator ended with exit code {exit_code}", " / ".join(tail)[:400]]))
        total = out.get("cost_usd")
        t.update(state=state, finished=PJ.now(), reply=reply, changes=changes, restored=restored, ids_given=given,
                 cost_usd=own_cost(st, t, total), cost_total_usd=total, duration_s=out.get("duration_s"), exit=exit_code,
                 error=error)
        if state == "done" and out.get("error"):
            t["state"] = "failed"
        t.pop("stop_requested", None)
        _ingest(p, st, final=True)
        _save_state(p, st)
        return t


def own_cost(st: dict, t: dict, total) -> float | None:
    """A turn's own cost from the conversation's running total `total` (the agent's `total_cost_usd`, which under
    `--resume` counts the whole conversation): the difference to the last earlier turn of the same conversation that has
    a total (a turn recorded before this rule holds its total as `cost_usd`). The total itself for a conversation's first
    turn, and when the total did not grow (an agent that reports each turn's own cost)."""
    if not isinstance(total, (int, float)) or isinstance(total, bool):
        return None
    prev = None
    for x in st.get("turns") or []:
        if x is t or x.get("n") == t.get("n"):
            break
        if x.get("state") == "new-conversation":
            prev = None
            continue
        if x.get("session") != t.get("session"):
            continue
        v = x.get("cost_total_usd", x.get("cost_usd"))
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            prev = v
    if prev is None:      # the conversation's first turn: the hidden warm-up of its session (`chatwarm`) is not its cost
        w = st.get("warm") or {}
        v = w.get("cost_usd")
        if w.get("session") == t.get("session") and isinstance(v, (int, float)) and not isinstance(v, bool):
            prev = v
    if prev is None or total < prev:
        return total
    return round(total - prev, 6)


# ----------------------------------------------------------------------------------------------- the outbox --

def _target_turn(st: dict) -> dict | None:
    run = next((t for t in reversed(st["turns"]) if t.get("state") == "running"), None)
    return run or next((t for t in reversed(st["turns"]) if "user" in t), None)


def _ingest(p, st: dict, final: bool = False) -> bool:
    """Take every file of orchestrator/outbox/: a job proposal becomes a job (`jobs.add_proposal`, state proposed), an
    option card becomes O<n>; each is validated again, attached to the turn and moved to outbox/done/; a refused file is
    listed under the turn with its reasons. Changes `st` in place; True when anything was taken."""
    ob = DK.outbox_dir(p)
    if not ob.is_dir():
        return False
    t = _target_turn(st)
    if t is None:
        return False
    files = sorted(f for f in ob.iterdir() if f.is_file() and ".tmp" not in f.name)
    if not final:
        files = [f for f in files if time.time() - f.stat().st_mtime >= FRESH_S
                 and not f.name.startswith(("settings-", "windows-", "ui-", "change-", "comply-"))]   # taken when the turn has ended
    taken = False
    for f in files:
        probs = []
        try:
            doc = json.loads(f.read_bytes().decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as e:
            doc, probs = None, [f"not a JSON file: {e}"]
        if doc is not None:
            t.setdefault("cards", [])
            if f.name.startswith("settings-"):
                probs = _take_settings(p, doc, t)
            elif f.name.startswith("windows-"):
                probs = _take_windows(p, doc, t)
            elif f.name.startswith("ui-"):
                probs = _take_ui(p, doc, t, st)
            elif f.name.startswith("change-"):
                probs = _take_change(p, doc, t, st)
            elif f.name.startswith("comply-"):
                probs = _take_comply(p, doc, t, st)
            elif f.name.startswith(("archive-", "fix-")):
                probs = _take_card(p, f.name, doc, t)
            elif f.name.startswith("research-"):
                probs = _take_research(p, doc, t)
            elif f.name.startswith("card-"):
                probs = _take_part_card(p, doc, t)
            elif f.name.startswith("answer") or (isinstance(doc, dict) and "job" in doc and "kind" not in doc and "question" not in doc):
                probs = _take_answer(p, doc, t)
            elif f.name.startswith("options") or (isinstance(doc, dict) and "question" in doc and "kind" not in doc):
                probs = DK.validate_options(p, doc)
                if not probs:
                    t["cards"].append({"type": "options", "id": _add_card(p, doc, t["n"])})
            else:
                job, probs = DK.validate_proposal(p, doc)
                if not probs:
                    try:
                        from . import jobs as J
                        jid = J.add_proposal(Path(p), job, t["n"])
                        t["cards"].append({"type": "job", "id": jid})
                    except Exception as e:   # noqa: BLE001
                        probs = [f"the job could not be recorded: {e}"]
                    else:
                        _offer(p, jid, t)
        if probs:
            t.setdefault("refused", []).append({"file": f.name, "problems": probs})
        done = ob / "done"
        done.mkdir(exist_ok=True)
        dst, k = done / f.name, 2
        while dst.exists():
            dst, k = done / f"{f.stem}_{k}{f.suffix}", k + 1
        os.replace(f, dst)
        taken = True
    return taken


def _offer(p, jid: str, t: dict) -> None:
    """R9, H270: a design proposal first asks the archive (`design_offer.start`, on a thread); its card goes under the
    turn as an option card (`<job>-offer`, listed once the look has found stored interiors)."""
    try:
        from . import design_offer as DO
        if DO.start(Path(p), jid, words=None if t.get("auto") else t.get("user")) is not None:
            t["cards"].append({"type": "options", "id": DO.card_id(jid)})
    except Exception as e:   # noqa: BLE001  (the proposal stands; its Confirm starts the design agent)
        t.setdefault("refused", []).append({"file": f"{jid} (archive first)", "problems": [f"the archive could not be asked: {e}"]})


def _take_answer(p, doc, t: dict) -> list[str]:
    """The architect's answer to a job's question, passed on by the orchestrator from their words in turn `t` (AP19): recorded
    with that turn and their message, the job goes on. Only from a turn of the architect's own words (not an automatic one)."""
    if t.get("auto"):
        return ["an answer to a job's question is passed on only from a turn of the architect's own words"]
    probs = DK.validate_answer(p, doc)
    if probs:
        return probs
    try:
        from . import jobs as J
        J.answer(Path(p), doc["job"], key=doc.get("key"), text=doc.get("text"),
                 via={"via": "chat", "turn": t["n"], AR.KEY: t.get("user")})
    except Exception as e:   # noqa: BLE001
        return [f"the answer could not be recorded: {e}"]
    t["cards"].append({"type": "answer", "id": doc["job"]})
    return []


def _take_settings(p, doc, t: dict) -> list[str]:
    """A change of the studio's settings from the desk verb `set`, applied when turn `t` has ended as `done` (checked
    again against the values now): change `G<n>` under the turn, with Undo. Its problems when refused."""
    if t.get("state") != "done":
        how = {"stopped": "was stopped", "failed": "failed"}.get(t.get("state"), "did not end")
        return [f"the turn {how} before the change of the settings was applied; nothing was changed"]
    try:
        from . import settings as ST
        name = (PJ.load(p) or {}).get("name")
    except Exception as e:   # noqa: BLE001
        return [f"the settings could not be changed: {e}"]
    rec, probs = ST.apply(doc, {"project": name, "folder": str(Path(p)), "turn": t["n"]})
    if rec is not None:
        t["cards"].append({"type": "settings", "id": rec["id"]})
    return probs


def _take_windows(p, doc, t: dict) -> list[str]:
    """The automatic windows on the architect's words from the desk verb `windows auto` (AP66, H164), run when turn `t` has
    ended as `done` (`window_auto.run`, checked again): the run `A<n>` under the turn, its words, one step of the canvas's
    timeline. Its problems when refused."""
    if t.get("state") != "done":
        how = {"stopped": "was stopped", "failed": "failed"}.get(t.get("state"), "did not end")
        return [f"the turn {how} before the automatic windows were changed; nothing was changed"]
    if not isinstance(doc, dict):
        return ["a windows file must be {action, floor, subdivision}"]
    try:
        from . import window_auto as WA
        r = WA.run(Path(p), doc.get("subdivision"), doc.get("action"), doc.get("floor"), None, {"chat": t["n"]})
    except ValueError as e:
        return [str(e)]
    except Exception as e:   # noqa: BLE001  (must not stop the ingest)
        return [f"the automatic windows could not be changed: {e}"]
    rec = r.get("run")
    t["cards"].append({"type": "windows", "id": rec["id"] if rec else None, "words": rec["words"] if rec else
                       "Nothing to change in the automatic windows.", "building": r.get("building"),
                       "subdivision": doc.get("subdivision")})
    return []


def _take_ui(p, doc, t: dict, st: dict) -> list[str]:
    """What the agent set up on the architect's screen with the desk verb `ui` (`uicmd.py`), taken when turn `t` has ended as
    `done` (checked again): a card `{type: "ui", id, commands}` under the reply, `id` the next of the project
    (`st["ui_seq"]`). The page runs its commands once; nothing of the project changes. Its problems when refused."""
    if t.get("state") != "done":
        how = {"stopped": "was stopped", "failed": "failed"}.get(t.get("state"), "did not end")
        return [f"the turn {how} before the view was changed; nothing was changed on the screen"]
    try:
        # the compliance tables an `analysis` command may show: the conversation's, this turn's own included (a
        # `comply-` file is taken before a `ui-` file: the outbox is read in the order of the names)
        tables = [c for x in st.get("turns") or [] for c in x.get("cards") or []]
        cmds, probs = UC.check(Path(p), doc, (t.get("context") or {}).get("ui"), tables)
    except Exception as e:   # noqa: BLE001  (must not stop the ingest)
        return [f"the view commands could not be read: {e}"]
    if probs:
        return probs
    st["ui_seq"] = int(st.get("ui_seq") or 0) + 1
    t["cards"].append({"type": "ui", "id": st["ui_seq"], "commands": cmds})
    return []


def _take_change(p, doc, t: dict, st: dict) -> list[str]:
    """The changes of the project the agent offered with the desk verb `change` (`changecmd.py`), taken when turn `t` has
    ended as `done` (checked again): one card `{type: "change", id, command: {do, ...}, title, words, effect, state: "open"}` per
    change under the reply, `id` the next of the project (`st["change_seq"]`). Nothing of the project changes here: a
    card waits for the architect's click (`change_act`). Its problems when refused."""
    if t.get("state") != "done":
        how = {"stopped": "was stopped", "failed": "failed"}.get(t.get("state"), "did not end")
        return [f"the turn {how} before the change cards were posted; nothing was offered and nothing was changed"]
    try:
        from . import regulations as RG
        held, why = RG.expand_change(doc, Path(p))      # a card group of a held regulation: built from the registry
        if why:
            return [why]
        doc = held or doc
        cards, groups, probs = CC.offer(Path(p), doc, (t.get("context") or {}).get("ui"), CC.MAX_HELD if held is not None else CC.MAX_CHANGES)
    except Exception as e:   # noqa: BLE001  (must not stop the ingest)
        return [f"the changes could not be read: {e}"]
    if probs:
        return probs
    for g in groups:                 # the rules of a group are the studio's own (checked) or the agent's reading
        g["verified"] = held is not None
    first = int(st.get("change_seq") or 0) + 1
    st["change_seq"] = first + len(cards) - 1
    member = {i: g for g in groups for i in g["members"]}
    for i, c in enumerate(cards):
        g = member.get(i)
        ids = [first + k for k in g["members"]] if g else []
        if g and i == g["members"][0]:       # the group's record stands before its first card
            t["cards"].append(CC.group_of(g, ids))
        t["cards"].append(dict(CC.card_of(c, first + i), **({"group": ids[0]} if g else {})))
    return []


def _take_comply(p, doc, t: dict, st: dict) -> list[str]:
    """The design in use judged against the rules of a document (the desk verb `comply`, `comply.py`), taken when turn
    `t` has ended as `done` (judged again, on the project of this moment): a card `{type: "compliance", id, at, document,
    rules, apartments, all, ...}` under the reply, `id` the next of the project (`st["comply_seq"]`). The record is the
    data of the table the page draws; nothing of the project changes. Its problems when refused."""
    if t.get("state") != "done":
        how = {"stopped": "was stopped", "failed": "failed"}.get(t.get("state"), "did not end")
        return [f"the turn {how} before the compliance table was posted"]
    try:
        from . import comply as CP
        from . import regulations as RG
        held, why = RG.expand_comply(doc)               # the rules of a held regulation: the registry's, not the file's
        if why:
            return [why]
        rep, probs = CP.report(Path(p), held or doc)
    except Exception as e:   # noqa: BLE001  (must not stop the ingest)
        return [f"the design could not be judged: {e}"]
    if probs:
        return probs
    rep["verified"] = held is not None
    st["comply_seq"] = int(st.get("comply_seq") or 0) + 1
    f = doc.get("file") if isinstance(doc, dict) else None
    t["cards"].append(dict(rep, type="compliance", id=st["comply_seq"], at=PJ.now(),
                           file=f if isinstance(f, str) and re.fullmatch(r"[A-Za-z0-9_./ -]{1,200}", f) and ".." not in f else None))
    return []


def change_act(p, cid, act, words=None, words_de=None) -> dict:
    """One step of a change card's life, told by the page (`changecmd.act_state`): `start` when the architect pressed Apply
    (only an open or failed card starts, and only when the project still takes the change: checked again now), then
    `applied` or `failed` with the one line of what happened; `dismiss` for Not now. Returns {card, started}; a step
    that may not follow is refused in words and the card stays as it was."""
    p = Path(p)
    with _lock:
        st = load_state(p)
        card = next((c for t in st["turns"] for c in t.get("cards") or []
                     if isinstance(c, dict) and c.get("type") == "change" and c.get("id") == cid), None)
        if card is None:
            raise ChatError(f"no change card {cid!r}")
        started = None
        why = CC.act_state(card, act, words, words_de=words_de)
        if why:
            raise ChatError(why)
        if act == "start":
            try:
                gone = CC.again_problem(p, card)
            except Exception as e:   # noqa: BLE001  (a card that cannot be checked is not run)
                gone = f"the change could not be checked: {e}"
            started = not gone
            if gone:
                CC.act_state(card, "failed", gone)
        _save_state(p, st)
        out = {"card": CC.view(card)}
    return out if started is None else dict(out, started=started)


def _change_events(st: dict) -> list[str]:
    """The architect's clicks on change cards the agent was not told yet, as sentences for "Since your last turn", in
    their order. Each is marked `told` in `st` (saved with the new turn), not found by its time: the times count
    whole seconds, and a click in the second a turn ended would be missed for good."""
    out = []
    for t in st["turns"]:
        for c in t.get("cards") or []:
            if isinstance(c, dict) and c.get("type") == "change" and c.get("at") and not c.get("told"):
                ev = CC.event_of(c)
                if ev:
                    out.append((c["at"], c["id"], ev))
                    c["told"] = True
    return [e for _at, _id, e in sorted(out)]


def _take_research(p, doc, t: dict) -> list[str]:
    """What the orchestrator saved with `research-save`: research `N<k>` of the project, named under turn `t`."""
    if not isinstance(doc, dict):
        return ["a research note must be a JSON object {title, text}"]
    try:
        from . import research as RS
        m = RS.save_note(Path(p), doc.get("text"), doc.get("title"), t.get("n"))
    except Exception as e:   # noqa: BLE001
        return [f"the research could not be saved: {e}"]
    t["cards"].append({"type": "research", "id": m["id"], "title": m.get("title")})
    return []


def _take_part_card(p, doc, t: dict) -> list[str]:
    """A card of a part of the studio from the desk verb `card` (EXTEND.md 3.4, E0): `O<n>` under turn `t`, checked again
    by the part (`extend.cards.take`); it only waits for the architect's click. Its problems when refused."""
    try:
        from . import cards as PC
        cid = PC.take(Path(p), doc, t["n"])
    except Exception as e:   # noqa: BLE001  (CardError in words; anything else must not stop the ingest)
        return [str(e) if type(e).__name__ == "CardError" else f"the card could not be recorded: {e}"]
    t["cards"].append({"type": "part", "id": cid, "part": doc.get("part") if isinstance(doc, dict) else None})
    return []


def _take_card(p, name: str, doc, t: dict) -> list[str]:
    """An archive card (R<n>, add or fix) from the outbox, attached to turn `t`; its problems
    when refused. The card only waits for the architect's click."""
    from . import archive_add as AA
    try:
        if name.startswith("archive-"):
            t["cards"].append({"type": "archive", "id": AA.add_card(Path(p), doc, t["n"])})
        else:
            t["cards"].append({"type": "archive", "id": AA.add_fix_card(Path(p), doc, t["n"])})
    except AA.ArchiveAddError as e:
        return [str(e)]
    except Exception as e:   # noqa: BLE001
        return [f"the card could not be recorded: {e}"]
    return []


def _add_card(p, doc: dict, n: int) -> str:
    cid = PJ.next_id(p, "card")
    opts = []
    for i, o in enumerate(doc["options"], 1):
        pic = DK.picture_path(p, o.get("picture"))
        name = o["key"] if KEY_RE.match(o["key"]) else f"option-{i}"
        if pic is not None:
            dst = _cdir(p) / "cards" / cid / f"{name}.png"
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(pic, dst)
        opts.append({"key": o["key"], "title": o["title"].strip(), "text": (o.get("text") or "").strip(),
                     "picture": f"{name}.png" if pic is not None else None})
    card = {"id": cid, "turn": n, "job": None, "question": doc["question"].strip(), "options": opts,
            "about": doc.get("about"), "created": PJ.now()}
    with _lock:
        od = _load_options(p)
        od["cards"].append(card)
        PJ.write_json(_cdir(p) / OPTIONS, od)
    return cid


# ------------------------------------------------------------------------------------------------- the state --

def whole_reply(final, texts) -> str | None:
    """The agent's last message in full. `agents.read_output` keeps the last 2,000 characters of it (enough for a job's
    last words); a longer reply of the chat would lose its beginning, so the stream's own last text is taken when the
    kept piece is its end."""
    if not isinstance(final, str) or not final:
        return final or None
    last = texts[-1] if texts else None
    if isinstance(last, str) and len(last) > len(final) and last.endswith(final.strip()):
        return last
    return final


def _stream_progress(log: Path) -> dict:
    """What the orchestrator has said and done so far: its text pieces and its tool uses (stream-json)."""
    texts, tools, session = [], [], None
    if not log.is_file():
        return {"texts": texts, "tools": tools, "session": session}
    for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(ev, dict):
            continue
        session = ev.get("session_id") or session
        if ev.get("type") == "assistant":
            for c in (ev.get("message") or {}).get("content") or []:
                if c.get("type") == "text" and c.get("text", "").strip():
                    texts.append(c["text"].strip())
                elif c.get("type") == "tool_use":
                    inp = c.get("input") or {}
                    if c.get("name") == "Bash":
                        target = (inp.get("command") or "")[:120]
                    elif c.get("name") in ("WebSearch",):
                        target = inp.get("query") or ""
                    elif c.get("name") in ("WebFetch",):
                        target = inp.get("url") or ""
                    else:
                        tg = inp.get("file_path") or inp.get("path") or inp.get("pattern") or ""
                        target = Path(tg).name if tg else ""
                    tools.append(f"{c.get('name')} {target}".strip())
    return {"texts": texts[-6:], "tools": tools[-12:], "session": session}


def _job_card(p, jid: str) -> dict | None:
    d = Path(p) / "jobs" / str(jid)
    j = PJ.read_json(d / "job.json") if d.is_dir() else None
    if not j:
        return None
    status = PJ.read_json(d / "status.json") or {}
    state = status.get("state") or ("dismissed" if j.get("dismissed") else "proposed")
    return {"id": j.get("id"), "kind": j.get("kind"), "title": j.get("title"), "apartments": j.get("apartments"),
            "summary": j.get("summary"), "suggested": j.get("suggested"), "agent": j.get("agent"), "state": state}


def _picture_url(p, cid: str, key: str) -> str:
    return f"{PREFIX}card_picture?folder={quote(str(p))}&card={quote(cid)}&key={quote(key)}"


def option_cards(p) -> list[dict]:
    """The orchestrator's option cards and the jobs' (`jobs.option_cards`), each with the architect's choice or None."""
    od = _load_options(p)
    out = []
    for c in od["cards"]:
        c = json.loads(json.dumps(c))
        for o in c["options"]:
            o["picture_url"] = _picture_url(p, c["id"], o["key"]) if o.get("picture") else None
        c["chosen"] = od["choices"].get(c["id"])
        out.append(c)
    try:
        from . import jobs as J
        fn = J.option_cards
    except (ImportError, AttributeError):
        fn = None
    if fn is not None:
        try:
            for c in fn(Path(p)) or []:
                cid = c.get("id") or c.get("card")   # a job's card is named by its job
                out.append(dict(c, id=cid, chosen=od["choices"].get(cid)))
        except Exception:   # noqa: BLE001
            pass
    return out


def state(p, limit: int = 40) -> dict:
    """The conversation for the page: its turns (newest last) with their cards, the running turn's progress, the
    option cards."""
    p = Path(p)
    running = busy(p)
    if running:
        with _lock:
            st = load_state(p)
            if _ingest(p, st):
                _save_state(p, st)
    try:
        from . import archive_add as AA
        AA.resume(p)                       # a card left `adding` by a restart goes on (once per project and server)
        arch = AA.cards(p)
    except Exception:   # noqa: BLE001  (the chat must not fail on the archive part)
        arch = {}
    try:
        from . import cards as PC
        parts_cards = PC.cards(p)          # the cards of the studio's parts (EXTEND.md 3.4, E0)
    except Exception:   # noqa: BLE001  (the chat must not fail on the parts' cards)
        parts_cards = {}
    st = load_state(p)
    turns = st["turns"][-limit:]
    live = None
    if running and turns and turns[-1].get("state") == "running":
        t = turns[-1]
        bp = _cdir(p) / f"turn-{t['n']}.before.json"
        before = json.loads(bp.read_bytes().decode("ascii")) if bp.is_file() else {"files": {}}
        start = {rel.split("/", 1)[1]: txt for rel, txt in before["files"].items() if rel in BRIEF_FILES}
        prog = _stream_progress(Path(t["log"]))
        live = {"n": t["n"], "since": t["at"], "texts": prog["texts"], "tools": prog["tools"],
                "changes": BR.diff_lines(start, BR.snapshot(p))}
    cards = {c["id"]: c for c in option_cards(p)}
    # a compliance table says whether it is of an earlier state of the criteria or the interiors in use (`comply.stamp`):
    # the page shows only a table of the state that stands on the plan
    stamp_now = None
    if any(c.get("type") == "compliance" for t in turns for c in t.get("cards") or []):
        try:
            from . import comply as CP
            stamp_now = CP.stamp(p)
        except Exception:   # noqa: BLE001  (the chat must not fail on the stamp: the tables then count as of an earlier state)
            stamp_now = None
    sets = None
    if any(c.get("type") == "settings" for t in turns for c in t.get("cards") or []):
        try:
            from . import settings as ST
            sets = (ST, ST.history(), ST.values())
        except Exception:   # noqa: BLE001  (the chat must not fail on the settings)
            sets = None
    view = []
    for t in turns:
        v = {k: t.get(k) for k in ("n", "at", "user", "auto", "context", "model", "state", "reply", "changes", "restored",
                                   "ids_given", "refused", "cost_usd", "cost_total_usd", "duration_s", "error", "finished", "resumed")}
        v["cards"] = []
        for c in t.get("cards") or []:
            if c.get("type") in ("job", "answer"):      # a job proposed, or the architect's answer passed on to a job (AP19)
                v["cards"].append(dict(c, job=_job_card(p, c["id"])))
            elif c.get("type") == "archive":            # adding to the archive, or fixes (AR34)
                v["cards"].append(dict(c, archive=arch.get(c["id"])))
            elif c.get("type") == "approval":           # a kind of card older projects hold: no longer shown
                continue
            elif c.get("type") == "compliance":         # a compliance table, and whether it is of an earlier state
                from . import comply as CP      # the failing apartments' words with their codes beside them
                v["cards"].append(dict(CP.text_codes(c), stale=not c.get("stamp") or c["stamp"] != stamp_now))
            elif c.get("type") in ("research", "windows", "ui"):   # research saved, a run of the automatic windows
                v["cards"].append(dict(c))     # (H164), view commands (ui)
            elif c.get("type") == "change_group":       # a group of criteria cards, its count with its codes
                from . import changewords as CGW
                v["cards"].append(dict(CGW.with_count(c)))
            elif c.get("type") == "change":             # a change of the project offered as a card (desk verb change)
                v["cards"].append(CC.view(c))
            elif c.get("type") == "part":               # a card of a part of the studio (desk verb card, E0)
                v["cards"].append(dict(c, part_card=parts_cards.get(c["id"])))
            elif c.get("type") == "settings":           # a change of the studio's settings, with Undo (EXTEND.md 1.5)
                v["cards"].append(dict(c, settings=sets[0].card(c["id"], sets[1], sets[2]) if sets else None))
            else:
                v["cards"].append(dict(c, card=cards.get(c["id"])))
        view.append(v)
    try:
        ad = adapter()
        agent = {"name": ad["name"], "label": ad.get("label"), "model": AG.default_model(ad)}
    except Exception as e:   # noqa: BLE001
        agent = {"name": agent_name(), "error": str(e)}
    try:
        from . import toolbox as TB
        tools = TB.cards(p)                      # the cards of proposed tools, shown as messages of their jobs (DP23)
    except Exception:   # noqa: BLE001  (the chat must not fail on the toolbox part)
        tools = []
    try:
        from . import settings as ST
        settings_rev = ST.rev()
    except Exception:   # noqa: BLE001  (the chat must not fail on the settings)
        settings_rev = None
    return {"running": running, "live": live, "turns": view, "options": list(cards.values()), "session": st.get("session"),
            "session_started": st.get("session_started"), "agent": agent, "tools": tools, "settings_rev": settings_rev}


def stop(p) -> dict:
    """Ask the running turn to stop: the watcher ends its process tree (and only it); its edits so far are kept and
    listed. Answers at once."""
    p = Path(p)
    with _lock:
        st = load_state(p)
        t = st["turns"][-1] if st["turns"] else None
        if not t or t.get("state") != "running":
            return {"stopping": False, "reason": "no turn is running"}
        t["stop_requested"] = True
        _save_state(p, st)
        watched = str(p) in _running
    if not watched:   # started before a restart of the server: end it here, on a thread
        def end():
            _kill_tree(t["pid"], t.get("create_time"))
            _finalize(p, t["n"], "stopped", note="stopped by the architect")
        threading.Thread(target=end, daemon=True, name=f"studio-stop-{t['n']}").start()
    return {"stopping": True, "n": t["n"]}


def new_conversation(p) -> dict:
    p = Path(p)
    CW.settle(p, 0)
    with _lock:
        if busy(p):
            raise ChatError("the orchestrator is still answering; wait for it or stop it")
        st = load_state(p)
        st["session"], st["session_started"] = None, False
        st.pop("warm", None)
        CW.forget(p)
        st["turns"].append({"n": 1 + max([t["n"] for t in st["turns"]] + [0]), "at": PJ.now(), "state": "new-conversation"})
        _save_state(p, st)
    return {"ok": True}


def choose_option(p, card_id, key) -> dict:
    """The architect's choice on an option card (the orchestrator's or a job's): recorded in chat/options.json, then an
    automatic turn tells the orchestrator."""
    p = Path(p)
    card = next((c for c in option_cards(p) if c.get("id") == card_id), None)
    if card is not None and card.get("offer") and not card.get("chosen"):
        return _choose_offer(p, card, key)      # R9, H270: the archive's offer is answered by the studio, no turn
    if busy(p):
        raise ChatError("the orchestrator is answering; the choice waits until it has answered")
    if card is None:
        raise ChatError(f"no option card {card_id!r}")
    if card.get("chosen"):
        raise ChatError(f"{card_id} is chosen already ({card['chosen']['key']})")
    opt = next((o for o in card.get("options") or [] if o.get("key") == key), None)
    if opt is None:
        raise ChatError(f"{card_id} has no option {key!r}")
    job = f" (task {card['job']})" if card.get("job") else ""   # a job is a task to the architect (H084)
    text = f"The architect chose {key} (\"{opt.get('title')}\") on \"{card.get('question')}\"{job}."
    about = (card.get("about") or {}).get("apartments") or []
    sid = PJ.current(p)
    known = {a["id"] for a in PJ.apartments(p, sid)} if sid else set()
    ctx = {"subdivision": sid, "selection": [{"apartment": a} for a in about if a in known], "comments": [], "sheet": None}
    turn = send(p, text, ctx, auto={"card": card_id, "key": key})
    with _lock:
        od = _load_options(p)
        od["choices"][card_id] = {"key": key, "title": opt.get("title"), "at": PJ.now(), "turn": turn["n"]}
        PJ.write_json(_cdir(p) / OPTIONS, od)
    return {"turn": _turn_head(turn), "choice": od["choices"][card_id]}


def _choose_offer(p, card: dict, key) -> dict:
    """The architect's answer on the archive's offer of a design proposal (`design_offer.choose`): recorded in chat/options.json
    like any choice, without a turn of the studio agent (the placing and the design job need none; the agent reads what
    happened in its next turn's events)."""
    from . import design_offer as DO
    from . import jobs as J
    opt = next((o for o in card.get("options") or [] if o.get("key") == key), None)
    if opt is None:
        raise ChatError(f"{card['id']} has no option {key!r}")
    try:
        ans = DO.choose(p, card["job"], key)
    except J.JobError as e:
        raise ChatError(str(e))
    with _lock:
        od = _load_options(p)
        od["choices"][card["id"]] = {"key": key, "title": opt.get("title"), "at": PJ.now(), "turn": None, "offer": ans}
        PJ.write_json(_cdir(p) / OPTIONS, od)
    return {"turn": None, "choice": od["choices"][card["id"]]}


def card_picture(p, card_id, key) -> bytes:
    try:
        from . import cards as PC
        if PC.is_card(p, card_id):                    # a card of a part of the studio (E0): its one picture
            try:
                return PC.picture(p, card_id)
            except PC.CardError as e:
                raise ChatError(str(e))
    except ImportError:
        pass
    if isinstance(card_id, str) and card_id.startswith("R"):
        from . import archive_add as AA
        try:
            return AA.picture(p, card_id, key)
        except AA.ArchiveAddError as e:
            raise ChatError(str(e))
    if not isinstance(card_id, str) or not CARD_RE.match(card_id):
        raise ChatError(f"bad card id {card_id!r}")
    card = next((c for c in _load_options(p)["cards"] if c["id"] == card_id), None)
    opt = next((o for o in (card or {}).get("options") or [] if o.get("key") == key), None)
    if opt is None or not opt.get("picture"):
        raise ChatError(f"{card_id} has no picture for option {key!r}")
    f = _cdir(p) / "cards" / card_id / opt["picture"]
    if not f.is_file():
        raise ChatError(f"the picture of {card_id} {key} is missing")
    return f.read_bytes()


def _turn_head(t: dict) -> dict:
    return {k: t.get(k) for k in ("n", "at", "user", "auto", "context", "model", "state", "resumed")}


# ------------------------------------------------------------------------------------------------------- routes --

def _chat_state(query, body):
    p = PJ.body_project(body)
    out = dict(state(p), lock=CLK.state())      # the page hides the chat while `lock.locked`
    if not out["lock"]["locked"]:
        CW.kick(p)            # the served studio prepares the first turn of a conversation that has none yet (`chatwarm`)
    return 200, out


def _chat_send(query, body):
    body = body or {}
    turn = send(PJ.body_project(body), body.get("text"), body.get("context"), lang=body.get("lang"))
    return 200, {"turn": _turn_head(turn)}


def _chat_stop(query, body):
    return 200, stop(PJ.body_project(body))


def _chat_new(query, body):
    return 200, new_conversation(PJ.body_project(body))


def _option_choose(query, body):
    body = body or {}
    return 200, choose_option(PJ.body_project(body), body.get("card"), body.get("key"))


def _change_card(query, body):
    body = body or {}
    return 200, change_act(PJ.body_project(body), body.get("id"), body.get("act"), body.get("words"), body.get("words_de"))


def _card_picture(query, body):
    q = query or {}
    p = PJ.body_project({"folder": q.get("folder")})
    return 200, card_picture(p, q.get("card"), q.get("key")), "image/png"


ROUTES = {("POST", PREFIX + "chat_state"): _chat_state,
          ("POST", PREFIX + "chat_send"): CLK.guard(_chat_send),
          ("POST", PREFIX + "chat_stop"): _chat_stop,
          ("POST", PREFIX + "chat_new"): CLK.guard(_chat_new),
          ("POST", PREFIX + "option_choose"): CLK.guard(_option_choose),
          ("POST", PREFIX + "change_card"): CLK.guard(_change_card),
          ("GET", PREFIX + "card_picture"): _card_picture}
