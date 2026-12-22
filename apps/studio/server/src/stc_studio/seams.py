"""The seams that let a feature of the studio avoid the sealed files (EXTEND.md 3.4 and section 7 E0; T018,
H107).

A part is a module of `stc_studio` named in `PART_NAMES` (`__init__.py`, a file a studio change may extend
with one name); `load_parts` imports it and serves its `ROUTES`. Besides its routes a part may define any of the hooks
below. The sealed code (the job folder, the jobs' events, the desk tool, the chat) and the sheet, the designs list, the
edit bar and the orchestrator's view call them through this module only, each call guarded: a part that fails takes
nothing else down and can change nothing it may not change. This module is sealed with `extend/` (3.1): a part's own
files are not.

Hooks of a part (every one optional; `p` is the project folder):

- `brief_parts(p, job, apartment) -> {key: value} | None`: optional parts for an apartment's `brief.json` when a job's
  folder is written (`jobfolder.write_agent`, the kinds with apartments: design, archive, analytics). `job` is a copy of
  the job record (`id`, `kind`, `subdivision`, ...), `apartment` a copy of `{id, start, base, brief}`. A key must be an
  optional part of the brief (`floorplan.brief.NEW_PARTS` without `extra`: programme, structural_grid, supports, shafts,
  orientation, windows, inside_walls, neighbours, position_in_building) that the brief does not have yet; its value JSON
  of at most `MAX_PART_BYTES`. A refused key and a failing part are recorded with their words in the job's
  `frozen/brief_parts.json`, beside the keys taken; the brief keeps everything it had and the job is written anyway.
- `write_view(p, view_dir) -> [paths]`: its files in the orchestrator's view (`view.write`), the paths relative to
  `view_dir` that the view keeps; a failure writes `<part>-error.md` in their place.
- `events_since(p, since) -> [(iso time, sentence)]` (or plain sentences): what happened after `since` (an ISO time,
  None: everything), joined with the jobs' events (`jobs.events_since`) in time order for "Since your last turn".
- `plan_flags(p, pid) -> [sentence | {words, tone}]`: lines about one plan, shown beside the tools' check of that plan in
  the sheet, the designs list and the edit bar (`tone` "bad", red, the default, or "info", grey). `pid` is a design id
  (`J7/F2-03/A`) or the draft of an apartment being edited (`S2/F2-03/draft`); `plan_of(p, pid)` reads either. A flag
  never changes `valid`, `target` or the check's words: it is answered apart, as `plan_flags`, and nothing reads it to
  judge a plan.
- A card (the desk verb `card <part> <file.json>`, `extend.cards`): `validate_card(p, doc) -> [problems]` checks what the
  orchestrator posts, `card_action(p, doc, action, card) -> words` runs an action of the card on the architect's click only
  (route `card_act`), `card_content(p, doc) -> {title, text, actions: [{key, label}]}` (default: the part's name, no
  text, one action `apply` "Apply") and `card_picture(p, doc) -> PNG bytes | None` (else the picture the orchestrator
  named, a PNG of its folder) say what the card shows. "Not now" (`not_now`) is the server's, never the part's.

Preview mode (EXTEND.md 2.5 step 2, AP33): `preview()` names the studio change a server previews
(`STC_STUDIO_PREVIEW`), `preview_refusal(what)` the words with which the sealed `archive_add.py`
refuses an archive write there; the agent list (`jobs.agent_list`, `jobs.confirm`) offers no Codex in a preview.
"""
from __future__ import annotations

import copy
import json
import os
import re
import sys
import threading
from contextlib import contextmanager
from pathlib import Path

PREVIEW_ENV = "STC_STUDIO_PREVIEW"            # the same names as extend/preview.py (which starts the preview)
PREVIEW_OF_ENV = "STC_STUDIO_PREVIEW_OF"
MAX_PART_BYTES = 200_000
MAX_FLAGS = 12                 # per part and plan
MAX_FLAG_CHARS = 300
MAX_EVENT_CHARS = 600
MAX_EVENTS = 40                # per part and turn
TONES = ("bad", "info")
DRAFT_RE = re.compile(r"^(S[1-9][0-9]{0,5})/([A-Za-z0-9][A-Za-z0-9._-]{0,80})/draft$")
PART_RE = re.compile(r"^[a-z][a-z0-9_]{0,40}(\.[a-z][a-z0-9_]{0,40})?$")
ACTION_RE = re.compile(r"^[a-z][a-z0-9_]{0,30}$")
NOT_NOW = "not_now"


def _brief_keys() -> tuple:
    from stc.floorplan import brief as FB
    return tuple(k for k in FB.NEW_PARTS if k != "extra")


# ------------------------------------------------------------------------------------------------- the parts --

def parts() -> list[tuple[str, object]]:
    """The parts that imported, in the order of `PART_NAMES`: `[(name, module)]`, each the module of its name as Python
    holds it now (`sys.modules`; as the hooks before E0 imported their part by name), else the one loaded at start.
    Empty while the package itself is still being imported (a part calling a seam at its own import time gets nothing)."""
    try:
        from . import _modules
    except ImportError:
        return []
    pkg = __name__.rsplit(".", 2)[0]
    return [(name, sys.modules.get(f"{pkg}.{name}") or mod) for name, mod in list(_modules.items())]


def hook(name: str, skip=()) -> list[tuple[str, object]]:
    """`[(part, function)]` of every part that defines the hook `name` (a callable), in the parts' order, without the
    parts named in `skip` (those whose hook the caller joins itself)."""
    out = []
    for part, mod in parts():
        if part in skip:
            continue
        fn = getattr(mod, name, None)
        if callable(fn):
            out.append((part, fn))
    return out


_LOCAL = threading.local()


@contextmanager
def _once(name: str):
    """True inside the first call of seam `name` on this thread, False inside a nested one: a part whose hook calls the
    same seam again (by mistake) gets nothing from the inner call instead of an endless recursion."""
    inside = getattr(_LOCAL, "inside", None)
    if inside is None:
        inside = _LOCAL.inside = set()
    if name in inside:
        yield False
        return
    inside.add(name)
    try:
        yield True
    finally:
        inside.discard(name)


def part_module(name: str):
    """The module of part `name`, or None."""
    return dict(parts()).get(name)


def _err(e: BaseException) -> str:
    return f"{type(e).__name__}: {e}"[:400]


# ------------------------------------------------------------------------------------------- brief_parts --

def brief_parts(p, job: dict, apartments: list[dict]) -> tuple[list[dict], dict]:
    """The briefs of `apartments` (`[{id, brief, ...}]`, as `jobs.confirm` resolves them) with the optional parts every
    part's `brief_parts` adds (EXTEND.md 3.4). Returns `(apartments, record)`: new dicts (the given ones are not
    changed) and `{apartments: {apt: {key: part}}, refused: [{part, apartment, key, words}]}`."""
    fns = hook("brief_parts")
    out = [dict(a, brief=copy.deepcopy(a.get("brief"))) for a in apartments]
    rec: dict = {"apartments": {}, "refused": []}
    if not fns:
        return out, rec
    allowed = _brief_keys()
    for a in out:
        brief = a.get("brief")
        if not isinstance(brief, dict):
            continue
        for part, fn in fns:
            view = {"id": a.get("id"), "start": a.get("start"), "base": a.get("base"), "brief": copy.deepcopy(brief)}
            try:
                got = fn(Path(p), copy.deepcopy(job), view)
            except Exception as e:   # noqa: BLE001  (a part must not stop the job)
                rec["refused"].append({"part": part, "apartment": a.get("id"), "key": None, "words": f"the part failed: {_err(e)}"})
                continue
            if got is None:
                continue
            if not isinstance(got, dict):
                rec["refused"].append({"part": part, "apartment": a.get("id"), "key": None,
                                       "words": "brief_parts must answer {key: value} or None"})
                continue
            for key, value in got.items():
                why = None
                if key not in allowed:
                    why = f"{key!r} is no optional part of a brief (allowed: {', '.join(allowed)})"
                elif key in brief:
                    why = f"the brief has {key!r} already; a part only adds what is missing"
                else:
                    try:
                        text = json.dumps(value, ensure_ascii=False, allow_nan=False)
                    except (TypeError, ValueError) as e:
                        text, why = None, f"the value of {key!r} is not JSON: {e}"
                    if text is not None and len(text.encode("utf-8")) > MAX_PART_BYTES:
                        why = f"the value of {key!r} is larger than {MAX_PART_BYTES} bytes"
                if why:
                    rec["refused"].append({"part": part, "apartment": a.get("id"), "key": key, "words": why})
                    continue
                brief[key] = json.loads(text)
                rec["apartments"].setdefault(a.get("id"), {})[key] = part
    return out, rec


# -------------------------------------------------------------------------------------------- write_view --

def write_views(p, view_dir, want: set, skip=()) -> list[str]:
    """Every part's `write_view(p, view_dir)` (EXTEND.md 3.4), in the parts' order, without the parts in `skip`; the
    paths each returns go into `want` (the files the view keeps). A part that fails writes `<part>-error.md` instead.
    Returns the parts called."""
    v = Path(view_dir)
    called = []
    for part, fn in hook("write_view", skip):
        called.append(part)
        try:
            for rel in fn(Path(p), v) or []:
                want.add(str(rel).replace("\\", "/"))
        except Exception as e:   # noqa: BLE001  (the view must not fail on one part)
            name = f"{part}-error.md"
            want.add(name)
            f = v / name
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(f"# {part}\n\n(could not be written: {_err(e)})\n", encoding="utf-8")
    return called


# ---------------------------------------------------------------------------------------- events_since --

def events(p, since: str | None, skip=()) -> list[tuple[str, str]]:
    """Every part's `events_since(p, since)` (EXTEND.md 3.4) as `(iso time, sentence)`, without the parts in `skip`. A
    plain sentence gets the time `since` (it sorts before the timed events of the same turn); a failing part says so in
    one sentence."""
    out: list[tuple[str, str]] = []
    with _once("events_since") as first:
        if not first:
            return out
        for part, fn in hook("events_since", skip):
            try:
                items = list(fn(Path(p), since) or [])[:MAX_EVENTS]
            except Exception as e:   # noqa: BLE001  (the events must not fail on one part)
                out.append((since or "", f"(the events of the part {part} could not be read: {_err(e)})"))
                continue
            for it in items:
                if isinstance(it, (tuple, list)) and len(it) == 2 and isinstance(it[1], str):
                    at, words = str(it[0] or since or ""), it[1]
                elif isinstance(it, str):
                    at, words = since or "", it
                else:
                    continue
                words = " ".join(words.split())
                if words:
                    out.append((at, words[:MAX_EVENT_CHARS]))
    return out


# ------------------------------------------------------------------------------------------- plan_flags --

def plan_of(p, pid: str) -> dict | None:
    """The plan a flag is about: a design `J7/F2-03/A` (its layout and the brief it was measured on) or the draft of an
    apartment being edited `S2/F2-03/draft` (the draft's plan and the apartment's brief). `{id, kind: design | draft,
    job, letter, subdivision, apartment, layout, brief}`; None when it cannot be read."""
    p = Path(p)
    m = DRAFT_RE.match(pid) if isinstance(pid, str) else None
    try:
        if m:
            from . import edits as ED
            from . import project as PJ
            sid, apt = m.group(1), m.group(2)
            d = ED.read_draft(p, sid, apt)
            if d is None:
                return None
            return {"id": pid, "kind": "draft", "job": None, "letter": None, "subdivision": sid, "apartment": apt,
                    "layout": d.get("plan"), "brief": PJ.apartment_brief(p, sid, apt)}
        from . import jobs as J
        from . import queue as Q
        jid, apt, k = J.parse_proposal(pid)
        layout = Q.load(J.plan_path(p, pid))
        if not isinstance(layout, dict):
            return None
        job = Q.load(J.job_dir(p, jid) / "job.json") or {}
        return {"id": pid, "kind": "design", "job": jid, "letter": k, "subdivision": job.get("subdivision"), "apartment": apt,
                "layout": layout, "brief": J.plan_brief(p, pid)}
    except Exception:   # noqa: BLE001
        return None


def _flag(part: str, x) -> dict | None:
    if isinstance(x, str):
        words, tone = x, "bad"
    elif isinstance(x, dict) and isinstance(x.get("words"), str):
        words, tone = x["words"], x.get("tone") if x.get("tone") in TONES else "bad"
    else:
        return None
    words = " ".join(words.split())[:MAX_FLAG_CHARS]
    if not words:
        return None
    from . import texts as T
    from . import words as WD
    code = T.message_of(WD.flag(words))
    return {"part": part, "words": words, "tone": tone, **({"words_code": code} if code["code"] else {})}


def plan_flags(p, pid: str) -> list[dict]:
    """Every part's lines about plan `pid` (EXTEND.md 3.4): `[{part, words, tone}]`, with `words_code` where the words have
    a code (`words.flag`), at most `MAX_FLAGS` per part, shown
    beside the tools' check and never part of it. A part that fails says so in one grey line."""
    out: list[dict] = []
    with _once("plan_flags") as first:
        if not first:
            return out
        for part, fn in hook("plan_flags"):
            try:
                got = list(fn(Path(p), pid) or [])
            except Exception as e:   # noqa: BLE001  (the sheet, the list and the bar must not fail on one part)
                out.append({"part": part, "words": f"{part}: could not be read ({_err(e)[:160]})", "tone": "info"})
                continue
            n = 0
            for x in got:
                f = _flag(part, x)
                if f and n < MAX_FLAGS:
                    out.append(f)
                    n += 1
    return out


# ------------------------------------------------------------------------------------------------- cards --

def card_part(name) -> tuple[object | None, str | None]:
    """`(module, None)` of a part that takes cards (it defines `validate_card` and `card_action`), else `(None, words)`."""
    if not isinstance(name, str) or not PART_RE.match(name):
        return None, f"name a part of the studio, such as windows (not {name!r})"
    mod = part_module(name)
    if mod is None:
        known = [n for n, m in parts() if callable(getattr(m, "validate_card", None)) and callable(getattr(m, "card_action", None))]
        return None, (f"the studio has no part {name!r}"
                      + (f" (parts that take cards: {', '.join(known)})" if known else " (no part takes cards yet)"))
    if not (callable(getattr(mod, "validate_card", None)) and callable(getattr(mod, "card_action", None))):
        return None, f"the part {name} takes no cards"
    return mod, None


def validate_card(p, part: str, doc) -> list[str]:
    """The problems of a card the orchestrator posts for `part` (its `validate_card`), in words."""
    mod, why = card_part(part)
    if why:
        return [why]
    try:
        probs = mod.validate_card(Path(p), doc)
    except Exception as e:   # noqa: BLE001
        return [f"the part {part} could not check the card: {_err(e)}"]
    if probs is None:
        return []
    if isinstance(probs, str):
        return [probs]
    return [str(x) for x in probs]


def card_content(p, part: str, doc) -> dict:
    """What a card of `part` shows: `{title, text, actions: [{key, label}]}` (the part's `card_content`, checked; the
    default: the part's name, no text, Apply)."""
    mod = part_module(part)
    got = {}
    fn = getattr(mod, "card_content", None) if mod is not None else None
    if callable(fn):
        try:
            got = fn(Path(p), doc) or {}
        except Exception:   # noqa: BLE001
            got = {}
    if not isinstance(got, dict):
        got = {}
    title = " ".join(str(got.get("title") or part).split())[:120]
    text = str(got.get("text") or "").strip()[:2000]
    actions = []
    for a in got.get("actions") or []:
        if isinstance(a, dict) and isinstance(a.get("key"), str) and ACTION_RE.match(a["key"]) and a["key"] != NOT_NOW \
                and a["key"] not in [x["key"] for x in actions]:
            actions.append({"key": a["key"], "label": " ".join(str(a.get("label") or a["key"]).split())[:40]})
    return {"title": title, "text": text, "actions": actions[:4] or [{"key": "apply", "label": "Apply"}]}


def card_picture(p, part: str, doc) -> bytes | None:
    """The card's picture drawn by the part (`card_picture`), PNG bytes, or None."""
    mod = part_module(part)
    fn = getattr(mod, "card_picture", None) if mod is not None else None
    if not callable(fn):
        return None
    try:
        data = fn(Path(p), doc)
    except Exception:   # noqa: BLE001
        return None
    return data if isinstance(data, (bytes, bytearray)) and bytes(data[:8]) == b"\x89PNG\r\n\x1a\n" else None


# ---------------------------------------------------------------------------------------------- preview --

def preview() -> str | None:
    """The studio change this server previews (`STC_STUDIO_PREVIEW`, e.g. X4), or None in the architect's studio."""
    v = (os.environ.get(PREVIEW_ENV) or "").strip()
    return v or None


def preview_refusal(what: str) -> str:
    """The words with which a preview refuses an archive write: `what` is "adding designs to the archive" or the like."""
    cid = preview() or "?"
    of = (os.environ.get(PREVIEW_OF_ENV) or "").strip()
    copy_of = f", a copy of {of}" if of else ""
    return (f"This is the preview of studio change {cid}{copy_of}: {what} is off here, so nothing reaches the archive. "
            f"Do it in your studio.")


def offered_in_preview(name: str, ad: dict) -> bool:
    """Is agent `name` (its entry `ad` of the job agents' list) offered in a preview? Not Codex, nor any agent whose
    credits are shared (`needs_confirmation`): the rule of `extend/preview.agents_without_codex`."""
    ad = ad if isinstance(ad, dict) else {}
    return not ad.get("needs_confirmation") and ad.get("kind") != "codex" and name != "codex"
