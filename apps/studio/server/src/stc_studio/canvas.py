"""Comments pinned on the canvas (T018; decisions AP13, AP24; `DESIGN.md` section 1,
`STEP2.md` section 1 and "The architect's answers").

`<project>/canvas/comments.json`: `{format, comments: [{id: "C5", text, created, subdivision, anchor: {x, y, floor,
apartment, room: {key, name}, design, outline_key}, sketch, status, sent_in: [turns], used_by, archived, why}]}`. The page
resolves the anchor (it has the geometry; `floor` is the storey index from 0, `x` and `y` in metres) and the server
stores it as sent; where the anchor names an apartment and gives no `outline_key`, the server adds that apartment brief's
key.

A comment holds text, a sketch or both (AP24: a sketch is a kind of comment, with one id, one chip and one life).
`sketch` is null or `{floor, strokes, shown, resolved, picture}` (`sketch.py`): the strokes in the floor's own frame,
what the canvas showed in the apartments they touch, the apartments and rooms they cross or enclose, and the picture
`canvas/sketches/C<n>.png` the agents read, rendered by the server at `comment_add` (and again when the text changes).

The comments of a subdivision are those of its lineage (`project.lineage`, STEP2.md section 3): a subdivision the architect
edited from another (Walls tool) shows the comments of the one it came from, and an outdating in it reaches them.

Status: `open`; `used` (archived) when a job that lists the comment ends done (`mark_used`, called by the jobs part);
`outdated` (archived) when the apartment's accepted design is no longer the anchor's design, or for a sketch the design it
showed in any apartment it touches (`outdate`, called at every accept), or when the outline of an apartment it is on or
touches changes (`outdate_outline`, called by a walls save); `archived` when the architect archives it. Archived comments stay
in the file and show on request. The architect may delete a comment (`delete`): it leaves the list with its picture; a turn
that carried it keeps naming it in its context.

Contracts (DESIGN.md section 7, STEP2.md section 9): `comments(p, sid=None)`, `mark_used(p, ids, job)`, `outdate(p, sid,
apt, old_design)`, `outdate_outline(p, sid, apts, why)`, `sketch_apartments(c)`.
"""
from __future__ import annotations

import threading
from pathlib import Path

from . import project as PJ

FORMAT = "stc-studio-comments@1"
PREFIX = "/api/studio/"
LOCK = threading.RLock()
MAX_TEXT = 4000


class CommentError(ValueError):
    pass


def _file(p) -> Path:
    return Path(p) / "canvas" / "comments.json"


def install(p) -> None:
    if not _file(p).is_file():
        PJ.write_json(_file(p), {"format": FORMAT, "comments": []})


def _load(p) -> dict:
    """comments.json, read under the lock its writers hold (on Windows a read during a replace fails)."""
    with LOCK:
        return PJ.read_json(_file(p)) or {"format": FORMAT, "comments": []}


def _save(p, doc: dict) -> None:
    PJ.write_json(_file(p), doc)


def comments(p, sid: str | None = None) -> list[dict]:
    """Every comment of the project (of subdivision `sid` and the subdivisions it was edited from when given, its
    lineage), archived ones included, oldest first."""
    cs = _load(p)["comments"]
    if sid is None:
        return list(cs)
    lin = set(_lineage(p, sid))
    return [c for c in cs if c.get("subdivision") in lin]


def _lineage(p, sid: str | None) -> list[str]:
    try:
        return PJ.lineage(p, sid) if sid else []
    except PJ.ProjectError:
        return [sid] if sid else []


def get(p, cid: str) -> dict:
    c = next((x for x in _load(p)["comments"] if x.get("id") == cid), None)
    if c is None:
        raise CommentError(f"no comment {cid!r}")
    return c


def _text(text, optional: bool = False) -> str:
    """The comment's text; with a sketch (`optional`) it may be empty."""
    if text is None and optional:
        return ""
    if not isinstance(text, str) or (not text.strip() and not optional):
        raise CommentError("the comment is empty" if not optional else "the comment's text must be text")
    if len(text) > MAX_TEXT:
        raise CommentError(f"the comment is longer than {MAX_TEXT} characters")
    return text.strip()


def picture_rel(cid: str) -> str:
    return f"canvas/sketches/{cid}.png"


def sketch_apartments(c: dict) -> list[str]:
    """The apartments a comment's sketch crosses or encloses (empty for a comment without a sketch)."""
    sk = c.get("sketch") or {}
    return [a.get("id") for a in (sk.get("resolved") or {}).get("apartments") or [] if a.get("id")]


def _draw(p, c: dict) -> None:
    """(Re)render the picture of a comment's sketch."""
    from . import sketch as SK
    try:
        SK.write_picture(p, c.get("subdivision"), c, c["sketch"]["picture"])
    except Exception as e:   # noqa: BLE001  (the comment stays; the picture is missing, and says why)
        c["sketch"]["picture_error"] = f"{type(e).__name__}: {e}"


def _anchor(p, sid: str | None, anchor) -> dict:
    if not isinstance(anchor, dict):
        raise CommentError("anchor must be an object {x, y, floor, apartment, room, design}")
    a = {k: anchor.get(k) for k in ("x", "y", "floor", "apartment", "room", "design", "outline_key")}
    for k in ("x", "y"):
        if a[k] is not None and not isinstance(a[k], (int, float)):
            raise CommentError(f"anchor {k} must be a number")
    if a["floor"] is not None and (not isinstance(a["floor"], int) or isinstance(a["floor"], bool)):
        raise CommentError("anchor floor must be the storey index (a whole number from 0)")
    if a["room"] is not None and not (isinstance(a["room"], dict) and set(a["room"]) <= {"key", "name"}):
        raise CommentError("anchor room must be {key, name} or null")
    if a["apartment"] is not None:
        if not sid:
            raise CommentError("a comment on an apartment needs a subdivision")
        if a["apartment"] not in {x["id"] for x in PJ.apartments(p, sid)}:
            raise CommentError(f"subdivision {sid} has no apartment {a['apartment']!r}")
        if not a["outline_key"]:
            a["outline_key"] = PJ.outline_key(PJ.apartment_brief(p, sid, a["apartment"]))
    return a


def add(p, text, anchor, sid: str | None = None, sketch=None) -> dict:
    """A new comment: text, a sketch (`sketch.py`: {floor, strokes, shown}) or both. A sketch is resolved to apartments
    and rooms and drawn into its picture here (about a third of a second)."""
    from . import sketch as SK
    sid = sid or PJ.current(p)
    if sid is not None:
        PJ.subdivision(p, sid)
    sk = None
    if sketch is not None:
        try:
            sk = SK.check(p, sid, sketch)
            sk["resolved"] = SK.resolve(p, sid, sk)
        except SK.SketchError as e:
            raise CommentError(str(e))
        if anchor is None:   # the pin sits on the first point of the first stroke (the page sends its own anchor)
            q = sk["strokes"][0][0]
            first = (SK.apartment_at(p, sid, sk["floor"], q)          # the apartment under it, else the one most drawn on
                     or next((x["id"] for x in sk["resolved"]["apartments"]), None))
            anchor = {"x": q[0], "y": q[1], "floor": sk["floor"], "apartment": first, "room": None,
                      "design": sk["shown"].get(first) if first else None}
    t = _text(text, optional=sk is not None)
    c = {"id": None, "text": t, "created": PJ.now(), "subdivision": sid, "anchor": _anchor(p, sid, anchor),
         "sketch": sk, "status": "open", "sent_in": [], "used_by": None, "archived": None, "why": None}
    with LOCK:
        c["id"] = PJ.next_id(p, "comment")
        if sk is not None:
            sk["picture"] = picture_rel(c["id"])
            _draw(p, c)
        doc = _load(p)
        doc["comments"].append(c)
        _save(p, doc)
    return c


def _change(p, cid: str, fn) -> dict:
    with LOCK:
        doc = _load(p)
        c = next((x for x in doc["comments"] if x.get("id") == cid), None)
        if c is None:
            raise CommentError(f"no comment {cid!r}")
        fn(c)
        _save(p, doc)
        return c


def edit(p, cid: str, text) -> dict:
    def f(c):
        c.update(text=_text(text, optional=bool(c.get("sketch"))), edited=PJ.now())
        if c.get("sketch"):
            _draw(p, c)            # the text stands beside the first stroke in the picture
    return _change(p, cid, f)


def delete(p, cid: str) -> dict:
    """The architect deletes a comment (AP24), open or archived, with or without a sketch: it leaves the list and its picture is
    removed. Turns that carried it keep naming it in their context. Returns {id, deleted: true}."""
    with LOCK:
        doc = _load(p)
        c = next((x for x in doc["comments"] if x.get("id") == cid), None)
        if c is None:
            raise CommentError(f"no comment {cid!r}")
        doc["comments"] = [x for x in doc["comments"] if x.get("id") != cid]
        _save(p, doc)
    rel = ((c.get("sketch") or {}).get("picture")) or None
    if rel:
        f = (Path(p) / rel).resolve()
        if (Path(p) / "canvas" / "sketches").resolve() in f.parents:
            f.unlink(missing_ok=True)
    return {"id": cid, "deleted": True}


def picture(p, cid: str) -> bytes:
    """The PNG of a comment's sketch, from `canvas/sketches/` only."""
    import re
    if not isinstance(cid, str) or not re.match(r"^C[1-9][0-9]{0,6}$", cid):
        raise CommentError(f"bad comment id {cid!r}")
    c = get(p, cid)
    if not c.get("sketch"):
        raise CommentError(f"{cid} has no sketch")
    f = Path(p) / picture_rel(cid)
    if not f.is_file():
        raise CommentError(f"the picture of {cid} is missing" + (f" ({c['sketch'].get('picture_error')})" if c["sketch"].get("picture_error") else ""))
    return f.read_bytes()


def archive(p, cid: str, why: str | None = None) -> dict:
    def f(c):
        if c["status"] == "open":
            c.update(status="archived", archived=PJ.now(), why=why or "archived by the architect")
    return _change(p, cid, f)


def mark_sent(p, ids, turn: int) -> list[str]:
    """Record that comments `ids` went to the orchestrator with turn `turn`."""
    done = []
    with LOCK:
        doc = _load(p)
        for c in doc["comments"]:
            if c["id"] in ids and turn not in c["sent_in"]:
                c["sent_in"].append(turn)
                done.append(c["id"])
        if done:
            _save(p, doc)
    return done


def mark_used(p, ids, job: str) -> list[str]:
    """Archive the open comments `ids` as used by `job` (a job that listed them ended done). Idempotent."""
    done = []
    with LOCK:
        doc = _load(p)
        for c in doc["comments"]:
            if c["id"] in set(ids or []) and c["status"] == "open":
                c.update(status="used", used_by=job, archived=PJ.now(), why=f"used by {job}")
                done.append(c["id"])
        if done:
            _save(p, doc)
    return done


def outdate(p, sid: str, apt: str, old_design: str | None) -> list[str]:
    """Archive the open comments of subdivision `sid` (and of its lineage) pinned on apartment `apt`'s design
    `old_design`: its accepted design changed (called at every accept). Returns the ids archived."""
    if not old_design:
        return []
    done = []
    lin = set(_lineage(p, sid))
    with LOCK:
        doc = _load(p)
        for c in doc["comments"]:
            if c["status"] != "open" or c.get("subdivision") not in lin:
                continue
            a = c.get("anchor") or {}
            sk = c.get("sketch") or {}
            on_pin = a.get("apartment") == apt and a.get("design") == old_design
            # a sketch shows the design of every apartment it touches: its picture no longer shows what is there
            on_sketch = any(x.get("id") == apt and x.get("design") == old_design
                            for x in (sk.get("resolved") or {}).get("apartments") or [])
            if on_pin or on_sketch:
                c.update(status="outdated", archived=PJ.now(),
                         why=f"the accepted design of {apt} changed (it was {old_design})")
                done.append(c["id"])
        if done:
            _save(p, doc)
    return done


def outdate_outline(p, sid: str, apts, why: str | None = None) -> list[str]:
    """Archive as outdated the open comments of subdivision `sid` and of its lineage (a walls save calls it with the new
    subdivision, whose lineage holds the one it was edited from) pinned on, or with a sketch touching, any apartment of
    `apts` whose outline changed (STEP2.md section 3). Returns the ids archived."""
    apts = set(apts or [])
    if not apts:
        return []
    done = []
    lin = set(_lineage(p, sid))
    with LOCK:
        doc = _load(p)
        for c in doc["comments"]:
            if c["status"] != "open" or c.get("subdivision") not in lin:
                continue
            hit = sorted(({(c.get("anchor") or {}).get("apartment")} | set(sketch_apartments(c))) & apts)
            if hit:
                c.update(status="outdated", archived=PJ.now(),
                         why=why or f"the outline of {', '.join(hit)} changed in {sid}")
                done.append(c["id"])
        if done:
            _save(p, doc)
    return done


# ------------------------------------------------------------------------------------------------------- routes --

def _comments(query, body):
    body = body or {}
    p = PJ.body_project(body)
    sid = body.get("subdivision") or PJ.current(p)
    cs = comments(p, sid)
    if not body.get("archived"):
        cs = [c for c in cs if c["status"] == "open"]
    return 200, {"subdivision": sid, "comments": cs}


def _comment_add(query, body):
    body = body or {}
    p = PJ.body_project(body)
    return 200, {"comment": add(p, body.get("text"), body.get("anchor"), body.get("subdivision") or None, body.get("sketch"))}


def _comment_delete(query, body):
    body = body or {}
    return 200, delete(PJ.body_project(body), body.get("id"))


def _comment_picture(query, body):
    q = query or {}
    p = PJ.body_project({"folder": q.get("folder")})
    return 200, picture(p, q.get("id")), "image/png"


def _comment_edit(query, body):
    body = body or {}
    return 200, {"comment": edit(PJ.body_project(body), body.get("id"), body.get("text"))}


def _comment_archive(query, body):
    body = body or {}
    return 200, {"comment": archive(PJ.body_project(body), body.get("id"))}


ROUTES = {("POST", PREFIX + "comments"): _comments,
          ("POST", PREFIX + "comment_add"): _comment_add,
          ("POST", PREFIX + "comment_edit"): _comment_edit,
          ("POST", PREFIX + "comment_archive"): _comment_archive,
          ("POST", PREFIX + "comment_delete"): _comment_delete,
          ("GET", PREFIX + "comment_picture"): _comment_picture}
