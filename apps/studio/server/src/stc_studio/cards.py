"""The cards of the studio's parts (EXTEND.md 3.4, E0; T018, H107): what the orchestrator posts with the desk
verb `python ../desk-tools/studio.py card <part> notes/<file>.json`, checked by the part's `validate_card`, shown in
the chat under its turn with the part's words and picture, and the part's action run only on the architect's click (route
`card_act`). The orchestrator still applies nothing by itself. A part of the studio (`extend.cards` in `PART_NAMES`).

    <project>/chat/part_cards.json          this module only: {format, cards: {O<n>: {id, part, turn, doc, title,
                                            text, actions: [{key, label}], picture, state: open | done | dismissed,
                                            created, acted: {action, label, at, words} | null, problem}}}
    <project>/chat/cards/O<n>/picture.png   the card's picture (drawn by the part, else the PNG the orchestrator named)

The ids are those of option cards (`O<n>`, `project.next_id("card")`), so a part can name the card that applied its
data (windows: `by: {card: "O<n>"}`).

Route: `POST card_act {folder, card, action}` -> `{card}`. `not_now` closes an open card (dismissed, nothing applied);
any other action the card offers is checked again by the part's `validate_card` (the project may have changed since
the card was posted) and then run once by the part's `card_action(p, doc, action, card)`; the card is then done, with
the part's words. An action the card does not offer, a card that is not open, a card the part refuses now and a part
that fails are refused in words (400) and the card stays as it was. No agent can call the route: no agent can send a
POST to the server, and the desk verb only posts the card.

Events (`events_since`, joined by `jobs.events_since` through the seam): "The architect clicked Apply on card O7 (windows):
<the part's words>." and "The architect dismissed card O7 (windows); nothing was applied."
"""
from __future__ import annotations

import json
import re
import threading
from pathlib import Path

from . import chatlock as CLK
from . import seams as SM

PREFIX = "/api/studio/"
FILE = "part_cards.json"
FORMAT = "stc-studio-part-cards@1"
CARD_RE = re.compile(r"^O[1-9][0-9]{0,6}$")
PICTURE = "picture.png"
MAX_PICTURE = 8_000_000
MAX_DOC = 400_000
_LOCK = threading.RLock()


class CardError(ValueError):
    pass


def _pj():
    from . import project as PJ
    return PJ


def path(p) -> Path:
    return Path(p) / "chat" / FILE


def load(p) -> dict:
    d = _pj().read_json(path(p))
    if not isinstance(d, dict) or not isinstance(d.get("cards"), dict):
        d = {"format": FORMAT, "cards": {}}
    return d


def _save(p, doc: dict) -> None:
    _pj().write_json(path(p), doc)


def picture_file(p, cid: str) -> Path:
    return Path(p) / "chat" / "cards" / cid / PICTURE


def is_card(p, cid) -> bool:
    return isinstance(cid, str) and cid in load(p)["cards"]


# ----------------------------------------------------------------------------------------- posting (outbox) --

def take(p, doc, turn) -> str:
    """A card from the orchestrator's outbox (`{part, card}`, written by the desk verb `card`), checked again by the
    part, recorded as `O<n>` under turn `turn`. Raises CardError with the problems in words."""
    p = Path(p)
    if not isinstance(doc, dict) or not isinstance(doc.get("part"), str) or "card" not in doc:
        raise CardError("a part's card must be {part, card} (written by the desk verb card)")
    part, card = doc["part"], doc["card"]
    try:
        size = len(json.dumps(card, ensure_ascii=False))
    except (TypeError, ValueError) as e:
        raise CardError(f"the card is not JSON: {e}")
    if size > MAX_DOC:
        raise CardError(f"the card is larger than {MAX_DOC} characters")
    probs = SM.validate_card(p, part, card)
    if probs:
        raise CardError("; ".join(probs))
    content = SM.card_content(p, part, card)
    data = SM.card_picture(p, part, card)
    if data is None and isinstance(card, dict) and card.get("picture") is not None:
        from . import desk as DK
        try:
            f = DK.picture_path(p, card.get("picture"))
        except ValueError as e:
            raise CardError(str(e))
        data = f.read_bytes() if f is not None else None
    if data is not None and len(data) > MAX_PICTURE:
        raise CardError(f"the card's picture is larger than {MAX_PICTURE // 1_000_000} MB")
    with _LOCK:
        cid = _pj().next_id(p, "card")
        if data is not None:
            f = picture_file(p, cid)
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(bytes(data))
        led = load(p)
        led["cards"][cid] = {"id": cid, "part": part, "turn": turn, "doc": card, "title": content["title"],
                             "text": content["text"], "actions": content["actions"],
                             "picture": PICTURE if data is not None else None, "state": "open", "created": _pj().now(),
                             "acted": None, "problem": None}
        _save(p, led)
    return cid


# ------------------------------------------------------------------------------------------- the page --

def _picture_url(p, cid: str) -> str:
    from urllib.parse import quote
    return f"{PREFIX}card_picture?folder={quote(str(p))}&card={quote(cid)}&key=picture"


def view(p, cid: str, c: dict | None = None) -> dict | None:
    """The card for the chat (`PartCard` of the page's contract)."""
    c = c if c is not None else load(p)["cards"].get(cid)
    if not isinstance(c, dict):
        return None
    return {"id": cid, "type": "part", "part": c.get("part"), "turn": c.get("turn"), "title": c.get("title"),
            "text": c.get("text"), "actions": c.get("actions") or [], "state": c.get("state"),
            "picture_url": _picture_url(p, cid) if c.get("picture") else None, "created": c.get("created"),
            "acted": c.get("acted"), "problem": c.get("problem")}


def cards(p) -> dict:
    return {cid: view(p, cid, c) for cid, c in load(p)["cards"].items()}


def picture(p, cid) -> bytes:
    c = load(p)["cards"].get(cid) if isinstance(cid, str) else None
    if not c or not c.get("picture"):
        raise CardError(f"{cid!r} is no card of a part with a picture")
    f = picture_file(p, cid)
    if not f.is_file():
        raise CardError(f"the picture of {cid} is missing")
    return f.read_bytes()


# ------------------------------------------------------------------------------------------- the architect's click --

def act(p, card, action) -> dict:
    """The architect's click on card `card`: `not_now` closes it; another action it offers runs the part's `card_action` once."""
    p = Path(p)
    if not isinstance(card, str) or not CARD_RE.match(card):
        raise CardError(f"name the card, such as O7 (not {card!r})")
    if not isinstance(action, str) or not action.strip():
        raise CardError("name the action, such as apply or not_now")
    action = action.strip()
    with _LOCK:
        led = load(p)
        c = led["cards"].get(card)
        if c is None:
            raise CardError(f"{card} is no card of a part of this project")
        if c.get("state") != "open":
            raise CardError(f"{card} is {c.get('state')}, not open")
        if action == SM.NOT_NOW:
            c.update(state="dismissed", acted={"action": SM.NOT_NOW, "label": "Not now", "at": _pj().now(), "words": None},
                     problem=None)
            _save(p, led)
            return {"card": view(p, card, c)}
        offered = {a["key"]: a.get("label") or a["key"] for a in c.get("actions") or [] if isinstance(a, dict)}
        if action not in offered:
            raise CardError(f"{card} offers {', '.join(list(offered) + [SM.NOT_NOW])}, not {action!r}")
        mod, why = SM.card_part(c.get("part"))
        if why:
            raise CardError(f"{card} cannot be applied now: {why}")
        probs = SM.validate_card(p, c["part"], c.get("doc"))
        if probs:
            c["problem"] = "; ".join(probs)
            _save(p, led)
            raise CardError(f"{card} cannot be applied now: {c['problem']}")
        try:
            got = mod.card_action(p, json.loads(json.dumps(c.get("doc"))), action, card)
        except Exception as e:   # noqa: BLE001  (the card stays open with the words)
            c["problem"] = f"the part {c['part']} could not do it: {type(e).__name__}: {e}"[:600]
            _save(p, led)
            raise CardError(f"{card}: {c['problem']}")
        words = " ".join(str(got.get("words") if isinstance(got, dict) else got or "").split())[:600] or None
        c.update(state="done", acted={"action": action, "label": offered[action], "at": _pj().now(), "words": words},
                 problem=None)
        _save(p, led)
        return {"card": view(p, card, c)}


def events_since(p, since: str | None) -> list[tuple[str, str]]:
    """The architect's clicks on the cards of the parts after `since`, as `(iso time, sentence)`."""
    since = since or ""
    out = []
    for cid, c in load(p)["cards"].items():
        a = c.get("acted") or {}
        if not (a.get("at") or "") > since:
            continue
        if a.get("action") == SM.NOT_NOW:
            out.append((a["at"], f"The architect dismissed card {cid} ({c.get('part')}); nothing was applied."))
        else:
            out.append((a["at"], f"The architect clicked {a.get('label') or a.get('action')} on card {cid} ({c.get('part')})"
                                 + (f": {a['words'].rstrip('.')}." if a.get("words") else ".")))
    return out


# ------------------------------------------------------------------------------------------------------ routes --

def _card_act(query, body):
    body = body or {}
    return 200, act(_pj().check_folder(body.get("folder")), body.get("card"), body.get("action"))


ROUTES = {("POST", PREFIX + "card_act"): CLK.guard_agents(_card_act)}
