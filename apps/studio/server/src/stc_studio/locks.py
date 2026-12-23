"""Apartments taken out and locked, one lock rule in every step (T028, H342; decisions IN20, IN104 to
IN107; the approved proposal H337 v3, section 06).

Taking out (Delete on the plan): the interiors of the selected apartments leave use. Each apartment stays in the floor
plan, empty and hatched with "taken out", and the next run of Apartments places it again (IN106 (5)). It is a variant of
its own (`variants.record`, by {kind: take_out, apartments}), so one undo (going back to the node before it) brings
the interiors back; removing an apartment's area itself is an edit of Floor, not this.

Locks: every apartment is locked or unlocked (IN20). The automatic lock: an apartment whose design in use fits its
outline and did not come from a fill is locked (a design the architect chose, edited or had an agent draw); a fill's design and
an empty apartment are not. A lock by hand overrides it either way (L, or the lock on the apartment's card): locked or
unlocked. A new design put in use (`designs.accept`) drops the hand lock and the taken-out mark of its apartment, so the
automatic lock speaks again; when the architect picks it (the page's accept) and it is one a run offered or placed, which the
automatic lock leaves open, it is locked by hand with the pick (`needs_hand_lock`). An empty apartment can be locked by
hand: it then stays empty.

The one rule (IN105), the same in every step:

1. Floor (`ranking.scores`, `keeps_locked`): only floor plans that keep every locked apartment with its outline (the
   same storey, the same outline key) are taken; the others rank after them and the page does not take one.
2. Apartments (`fill.scope_of`): a locked apartment is never placed again; with a design it enters the search as fixed,
   locked and empty it stays empty. "Only the missing" (scope `empty`) places the taken-out and empty unlocked ones;
   "the missing and every unlocked one" (scope `unlocked`) also re-places every unlocked one.
3. Walls (`structure.start`, the request's `keep_walls`): the interior walls of the locked apartments are not offered
   to the thinning, so they all stay (they carry); only the other walls are candidates.

    subdivisions/S<n>/state.json   per apartment, beside `accepted`: `lock` (true or false: set by hand; absent: the
                                   automatic lock) and `taken_out` (the time it was taken out, while it is empty)
    variants.json                  every interior node keeps `locks` (the hand locks) and `taken_out` as they were when
                                   it was made; a lock changed by hand is written onto the node in use (a lock alone
                                   makes no node); going back to a node brings them back (`variants._restore`)

Room locks (H350; IN105 "locks of apartments and rooms are treated the same way in every step"): one or several rooms
of an apartment's design in use can be locked (L on a selected room, or the lock on the room). A locked room keeps its
walls, doors and furniture: its signature (`room_sig`: its type, its cells on the apartment's grid, the doors on its
border with their details, the open pieces of its border) must be found unchanged in any design that replaces the
apartment's. The apartment itself stays unlocked, so the steps work around the room:

1. Floor: an apartment with a locked room keeps its outline as a locked apartment does (`locked_outlines`).
2. Apartments (`fill._keep_locked_rooms`): under "the missing and every unlocked one" only candidates that hold every
   locked room unchanged are offered (`match_rooms`); the locked rooms' furniture is written into the placed plan as
   The architect's own (`room_furniture`), and the locks follow the rooms into the new design (`relock_rooms`). With no such
   candidate the apartment is kept as it is and the run says so ("F1-03 kept: its locked kitchen fits no other layout").
3. Walls (`structure.start`, the request's `keep_sides`): the walls on the locked rooms' borders are no candidates of the
   thinning; those an earlier run made non-load-bearing stay so (`keep_walls_off`).

    subdivisions/S<n>/state.json   per apartment `room_locks` [room characters of the design in use]; a new design put in
                                   use by hand, a take-out and an unlock drop them; a fill moves them to the matching rooms
    variants.json                  every interior node keeps `room_locks` {apartment: [rooms]} as `locks`

Routes: `rooms_lock {folder, subdivision, apartment, rooms: {room: true | false}}` -> {before: [rooms], room_locks: [rooms], state};
`apartments_state {folder, subdivision}` -> the design state below; `apartments_take_out {folder, subdivision,
apartments}` -> {node, before, taken, skipped, state}; `apartments_lock {folder, subdivision, apartments: {apt: true |
false | null}}` (null: back to the automatic lock) -> {before: {apt: true | false | null}, state}.

The design state (`design_state`, for the step bar): {subdivision, taken_out [apartments], locks [{apartment, by:
"hand" | "auto"}] (every locked apartment), locked [apartments], unlocked_by_hand [apartments]}.
"""
from __future__ import annotations

from pathlib import Path

from . import jobs as J
from . import queue as Q
from . import texts as T

PREFIX = J.PREFIX


class LockError(ValueError):
    pass


def _ds():
    from . import designs as DS
    return DS


def _fill():
    from . import fill as F
    return F


def _apartment_ids(p, sid: str) -> list[str]:
    return [a["id"] for a in J._pj().apartments(p, sid)]


# ------------------------------------------------------------------------------------------------- reading --

def hand_lock(e) -> bool | None:
    """The hand lock of a state entry: True, False, or None (the automatic lock speaks)."""
    v = e.get("lock") if isinstance(e, dict) else None
    return v if isinstance(v, bool) else None


def lock_of(p, sid: str, apt: str, e, fits: bool | None = None) -> dict:
    """{locked, by} of one apartment from its state entry `e`: by "hand" when a hand lock is set (locked or not), "auto"
    when IN20 locks it (a design in use that fits and did not come from a fill), else None. `fits` (the design's fit,
    when the caller knows it) saves a reading."""
    hand = hand_lock(e)
    if hand is not None:
        return {"locked": hand, "by": "hand"}
    acc = e.get("accepted") if isinstance(e, dict) else None
    pid = acc.get("proposal") if isinstance(acc, dict) else None
    if not pid:
        return {"locked": False, "by": None}
    if fits is None:
        fits = _ds().fit_of(p, pid, sid, apt).get("fits")
    if fits is False or _fill().from_fill(p, pid):
        return {"locked": False, "by": None}
    return {"locked": True, "by": "auto"}


def taken_out_of(e) -> str | None:
    """The time the apartment was taken out, while it has no design in use; else None."""
    if not isinstance(e, dict):
        return None
    acc = e.get("accepted")
    if isinstance(acc, dict) and acc.get("proposal"):
        return None
    t = e.get("taken_out")
    return t if isinstance(t, str) and t else None


def locks_of(p, sid: str) -> dict:
    """{apartment: {locked, by}} of every apartment of `sid`."""
    st = _ds().read_state(p, sid)
    apts = st.get("apartments") or {}
    return {apt: lock_of(p, sid, apt, apts.get(apt) or {}) for apt in _apartment_ids(p, sid)}


def locked(p, sid: str) -> list[str]:
    """The locked apartments of `sid`, in its order."""
    return [a for a, x in locks_of(p, sid).items() if x["locked"]]


def design_state(p, sid: str) -> dict:
    """What the step bar reads (module docstring)."""
    st = _ds().read_state(p, sid)
    apts = st.get("apartments") or {}
    out = {"subdivision": sid, "taken_out": [], "locks": [], "locked": [], "unlocked_by_hand": [], "room_locks": {}}
    for apt in _apartment_ids(p, sid):
        e = apts.get(apt) or {}
        if taken_out_of(e):
            out["taken_out"].append(apt)
        lk = lock_of(p, sid, apt, e)
        if lk["locked"]:
            out["locks"].append({"apartment": apt, "by": lk["by"]})
            out["locked"].append(apt)
        elif lk["by"] == "hand":
            out["unlocked_by_hand"].append(apt)
        if room_locks_of(e):
            out["room_locks"][apt] = room_locks_of(e)
    return out


def marks(st: dict) -> tuple[dict, list]:
    """({apartment: hand lock}, [taken out apartments]) of a state document: what an interior node keeps."""
    hand, out = {}, []
    for apt, e in (st.get("apartments") or {}).items():
        h = hand_lock(e)
        if h is not None:
            hand[apt] = h
        if taken_out_of(e):
            out.append(apt)
    return hand, sorted(out)


# ------------------------------------------------------------------------------------------------- writing --

def _busy(p) -> str | None:
    from . import structure as ST
    return _fill().busy(p) or ST.busy(p)


def _check_apartments(p, sid: str, apts) -> list[str]:
    if not isinstance(apts, list) or not apts or not all(isinstance(a, str) for a in apts):
        raise LockError("give the apartments (their ids)")
    have = set(_apartment_ids(p, sid))
    bad = [a for a in apts if a not in have]
    if bad:
        raise LockError(f"{sid} has no apartment {', '.join(bad)}")
    return list(dict.fromkeys(apts))


def take_out(p, sid: str, apts) -> dict:
    """Take the interiors of `apts` out of use (module docstring): a new variant. Refused while a fill or a structure
    run of the project works, and when none of them has an interior in use. Returns {node, before, taken, skipped
    (no interior in use), state}."""
    from . import variants as VA
    p = Path(p)
    J._pj().subdivision(p, sid)
    apts = _check_apartments(p, sid, apts)
    why = _busy(p)
    if why:
        raise LockError(f"cannot take interiors out now: {why}")
    DS = _ds()
    VA.ensure(p, sid)
    before = VA.current_node(p, sid)
    taken, skipped = [], []
    with DS._LOCK:
        st = DS.read_state(p, sid)
        rows = st.setdefault("apartments", {})
        t = J.now()
        for apt in apts:
            e = rows.get(apt)
            acc = e.get("accepted") if isinstance(e, dict) else None
            if not (isinstance(acc, dict) and acc.get("proposal")):
                skipped.append(apt)
                continue
            e.setdefault("history", []).append(dict(acc, until=t))
            e["accepted"] = None
            e["taken_out"] = t
            e.pop("lock", None)          # taken out to be placed again: the hand lock goes with the interior
            e.pop("room_locks", None)    # H350: and so do its room locks
            taken.append(apt)
        if not taken:
            raise LockError(f"{', '.join(apts)} {'has' if len(apts) == 1 else 'have'} no interior in use to take out")
        Q.dump(DS.state_path(p, sid), dict(st, format=DS.STATE_FORMAT))
    node = VA.record(p, sid, {"kind": "take_out", "apartments": taken})
    return {"node": node, "before": before, "taken": taken, "skipped": skipped, "state": design_state(p, sid)}


def set_locks(p, sid: str, changes) -> dict:
    """Set or clear hand locks: `changes` {apartment: True | False | None} (None: back to the automatic lock). Written
    into state.json and onto the interior node in use. Refused while a fill or a structure run works (the run reads
    the locks at its start). Returns {before: the hand locks before, state}."""
    from . import variants as VA
    p = Path(p)
    J._pj().subdivision(p, sid)
    if not isinstance(changes, dict) or not changes:
        raise LockError("give the locks as {apartment: true | false | null}")
    _check_apartments(p, sid, list(changes))
    for apt, v in changes.items():
        if v is not None and not isinstance(v, bool):
            raise LockError(f"the lock of {apt} must be true, false or null")
    why = _busy(p)
    if why:
        raise LockError(f"cannot change locks now: {why}")
    DS = _ds()
    VA.ensure(p, sid)
    before = {}
    with DS._LOCK:
        st = DS.read_state(p, sid)
        rows = st.setdefault("apartments", {})
        for apt, v in changes.items():
            e = rows.setdefault(apt, {"accepted": None, "history": [], "edits": []})
            before[apt] = hand_lock(e)
            if v is None:
                e.pop("lock", None)
            else:
                e["lock"] = v
        Q.dump(DS.state_path(p, sid), dict(st, format=DS.STATE_FORMAT))
        hand, _out = marks(st)
    VA.set_node_locks(p, sid, hand)
    return {"before": before, "state": design_state(p, sid)}


def after_accept(e: dict) -> None:
    """A new design put in use in state entry `e`: its hand lock and taken-out mark go (the automatic lock speaks)."""
    e.pop("lock", None)
    e.pop("taken_out", None)
    e.pop("room_locks", None)    # H350: the rooms of another design are other rooms (a fill moves them, `relock_rooms`)


def needs_hand_lock(p, pid: str) -> bool:
    """Whether design `pid`, picked by the architect, is locked only by a hand lock: it came from a fill (IN20)."""
    return _fill().from_fill(p, pid)


# --------------------------------------------------------------------------------------- Floor: the outlines --

def locked_outlines(p, sid: str) -> list[dict]:
    """[{apartment, storey, key}] of the locked apartments of `sid`: what a floor plan must keep (the one rule, Floor)."""
    PJ = J._pj()
    by = {a["id"]: a for a in PJ.apartments(p, sid)}
    out = []
    st = _ds().read_state(p, sid).get("apartments") or {}
    rooms = [a for a in _apartment_ids(p, sid) if room_locks_of(st.get(a)) and _design_of(st.get(a))]
    for apt in list(dict.fromkeys(locked(p, sid) + rooms)):     # H350: a locked room keeps its apartment's outline
        try:
            key = PJ.outline_key(PJ.apartment_brief(p, sid, apt))
        except Exception:   # noqa: BLE001  (an apartment without a brief cannot be kept by any floor plan)
            key = None
        out.append({"apartment": apt, "storey": by[apt]["floor"], "key": key})
    return out


def keeps(locks: list[dict], apartments: list[dict]) -> dict:
    """Whether a floor plan keeps the locked outlines `locks` ({apartment, storey, key}): `apartments` its
    [{storey, key}] (ranking's option briefs). Returns {kept: bool, missing: [locked apartments it cuts through]}."""
    have = {(a.get("storey"), a.get("key")) for a in apartments}
    missing = [x["apartment"] for x in locks if not x.get("key") or (x["storey"], x["key"]) not in have]
    return {"kept": not missing, "missing": missing}


def carry_locked(p, old: str | None, new: str) -> list[str]:
    """After floor plan `new` was chosen in place of `old`: the locked apartments of `old` that `new` keeps (the same
    storey and outline key) come along with their design in use (or empty) and their lock, under the id the apartment
    has in `new`. A variant of `new` records it. Returns the apartments of `new` that came along."""
    from . import variants as VA
    if not old or old == new:
        return []
    PJ = J._pj()
    DS = _ds()
    locks = locked_outlines(p, old)
    if not locks:
        return []
    st_old = DS.read_state(p, old).get("apartments") or {}
    whole = set(locked(p, old))          # H350: the others came for their locked rooms only
    at_new = {}
    for a in PJ.apartments(p, new):
        try:
            at_new[(a["floor"], PJ.outline_key(PJ.apartment_brief(p, new, a["id"])))] = a["id"]
        except Exception:   # noqa: BLE001
            continue
    VA.ensure(p, new)
    came = []
    with DS._LOCK:
        st = DS.read_state(p, new)
        rows = st.setdefault("apartments", {})
        t = J.now()
        for x in locks:
            apt_new = at_new.get((x["storey"], x["key"]))
            if not apt_new:
                continue
            e_old = st_old.get(x["apartment"]) or {}
            acc = e_old.get("accepted") if isinstance(e_old.get("accepted"), dict) else None
            e = rows.setdefault(apt_new, {"accepted": None, "history": [], "edits": []})
            if acc and acc.get("proposal"):
                e["accepted"] = {"proposal": acc["proposal"], "at": t, "outline_key": acc.get("outline_key")}
            hand = hand_lock(e_old)
            if x["apartment"] not in whole:
                if acc and acc.get("proposal") and room_locks_of(e_old):
                    e["room_locks"] = room_locks_of(e_old)     # the same design: the same rooms
            elif hand is not None or not (acc and acc.get("proposal")) or _fill().from_fill(p, acc["proposal"]):
                e["lock"] = True     # locked by hand there (or empty, or a fill's design): locked by hand here
            came.append(apt_new)
        if came:
            Q.dump(DS.state_path(p, new), dict(st, format=DS.STATE_FORMAT))
    if came:
        VA.record(p, new, {"kind": "carried", "from": old, "locked": came})
    return came


# ------------------------------------------------------------------------------------------- rooms (H350) --

def _design_of(e) -> str | None:
    acc = e.get("accepted") if isinstance(e, dict) else None
    return acc.get("proposal") if isinstance(acc, dict) and acc.get("proposal") else None


def room_locks_of(e) -> list[str]:
    """The locked rooms (room characters of the design in use) of a state entry."""
    v = e.get("room_locks") if isinstance(e, dict) else None
    return sorted({x for x in v if isinstance(x, str) and x}) if isinstance(v, list) else []


def _plan_of(p, pid: str) -> dict:
    return Q.load(J.plan_path(p, pid)) or {}


def room_sig(plan: dict, ch: str) -> dict | None:
    """What a locked room keeps, comparable between two plans on the same apartment (the same grid): its type, its
    cells (row, column of the plan's grid), the doors on its border (place, whether it leads out of the apartment, the
    hand-set details) and the open pieces of its border (place). None when the plan has no room `ch`."""
    legend = plan.get("legend") or {}
    if ch not in legend:
        return None
    cells = sorted((r, c) for r, row in enumerate(plan.get("grid") or []) for c, x in enumerate(row) if x == ch)
    if not cells:
        return None
    doors = []
    for d in plan.get("doors") or []:
        if not isinstance(d, dict) or ch not in (d.get("room"), d.get("from")):
            continue
        at = tuple(round(float(v), 3) for v in d.get("at") or [])
        doors.append((at, d.get("from") == "entrance" or d.get("room") == "entrance", d.get("hinge"), d.get("opens")
                      if d.get("room") == ch else {"room": "from", "from": "room"}.get(d.get("opens"))))
    opens = sorted(tuple(round(float(v), 3) for v in o.get("at") or []) for o in plan.get("open") or []
                   if isinstance(o, dict) and ch in (o.get("rooms") or []))
    return {"type": legend[ch], "cells": cells, "doors": sorted(doors, key=repr), "open": opens}


def match_rooms(old: dict, chars, new: dict) -> dict | None:
    """{room of `old`: the same room in `new`} when every room of `chars` is in plan `new` unchanged (`room_sig`), else
    None."""
    out = {}
    for ch in chars:
        sig = room_sig(old, ch)
        if sig is None:
            return None
        hit = next((c2 for c2 in (new.get("legend") or {}) if room_sig(new, c2) == sig), None)
        if hit is None:
            return None
        out[ch] = hit
    return out


def room_name(plan: dict, ch: str) -> str:
    """The room's words: its type in lower case ("kitchen" for "Open kitchen" is not guessed; the type as it is)."""
    return str((plan.get("legend") or {}).get(ch) or ch).lower()


def kept_words(apt: str, plan: dict, chars) -> str:
    """The words of an apartment kept as it is because no other layout keeps its locked rooms."""
    names = [room_name(plan, ch) for ch in chars]
    what = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
    return T.soft(f"{apt} kept: its locked {what} {'fits' if len(names) == 1 else 'fit'} no other layout", "fill.warn.kept",
                  apt=apt, rooms=names, n=len(names))


def locked_rooms(p, sid: str, apts=None) -> dict:
    """{apartment: {design, rooms, plan}} of the apartments (of `apts`, default all) with locked rooms and a design."""
    st = _ds().read_state(p, sid).get("apartments") or {}
    out = {}
    for apt in apts if apts is not None else _apartment_ids(p, sid):
        e = st.get(apt) or {}
        pid, rooms = _design_of(e), room_locks_of(e)
        if pid and rooms:
            out[apt] = {"design": pid, "rooms": rooms, "plan": _plan_of(p, pid)}
    return out


def set_room_locks(p, sid: str, apt, changes) -> dict:
    """Lock or unlock rooms of `apt`'s design in use: `changes` {room character: true | false}. Refused without a design
    in use, for a room the design lacks, and while a fill or a structure run works. Returns {before, room_locks, state}."""
    from . import variants as VA
    p = Path(p)
    J._pj().subdivision(p, sid)
    if not isinstance(apt, str) or apt not in set(_apartment_ids(p, sid)):
        raise LockError(f"{sid} has no apartment {apt!r}")
    if not isinstance(changes, dict) or not changes or not all(isinstance(v, bool) for v in changes.values()):
        raise LockError("give the rooms as {room: true | false}")
    why = _busy(p)
    if why:
        raise LockError(f"cannot change locks now: {why}")
    DS = _ds()
    VA.ensure(p, sid)
    with DS._LOCK:
        st = DS.read_state(p, sid)
        e = st.setdefault("apartments", {}).setdefault(apt, {"accepted": None, "history": [], "edits": []})
        pid = _design_of(e)
        if not pid:
            raise LockError(f"{apt} has no interior in use: there is no room to lock")
        legend = _plan_of(p, pid).get("legend") or {}
        bad = [ch for ch in changes if ch not in legend]
        if bad:
            raise LockError(f"the design of {apt} has no room {', '.join(map(repr, bad))}")
        before = room_locks_of(e)
        now = set(before)
        for ch, v in changes.items():
            (now.add if v else now.discard)(ch)
        if now:
            e["room_locks"] = sorted(now)
        else:
            e.pop("room_locks", None)
        Q.dump(DS.state_path(p, sid), dict(st, format=DS.STATE_FORMAT))
        hand, _out = marks(st)
        rooms = room_marks(st)
    VA.set_node_locks(p, sid, hand, rooms)
    return {"before": before, "room_locks": sorted(now), "state": design_state(p, sid)}


def room_marks(st: dict) -> dict:
    """{apartment: [locked rooms]} of a state document: what an interior node keeps."""
    return {apt: room_locks_of(e) for apt, e in (st.get("apartments") or {}).items() if room_locks_of(e)}


def relock_rooms(p, sid: str, moved: dict) -> None:
    """After a fill put new designs in use: {apartment: [its rooms in the new design]} locked again (the rooms that kept
    their signature). Written into state.json only: the fill's own variant, recorded after, keeps them."""
    if not moved:
        return
    DS = _ds()
    with DS._LOCK:
        st = DS.read_state(p, sid)
        rows = st.setdefault("apartments", {})
        for apt, chars in moved.items():
            if chars and isinstance(rows.get(apt), dict):
                rows[apt]["room_locks"] = sorted(chars)
        Q.dump(DS.state_path(p, sid), dict(st, format=DS.STATE_FORMAT))


def room_furniture(p, pid: str, ch: str) -> list:
    """The furniture of room `ch` of design `pid` in the plan's metres: the architect's own pieces of the room when the plan holds
    them, else the furniture program's pieces whose centre stands in the room (computed now when not kept)."""
    from stc.floorplan import furniture as FU
    from stc.floorplan import zones as Z
    plan = _plan_of(p, pid)
    fu = plan.get("furniture")
    if isinstance(fu, dict) and isinstance((fu.get("rooms") or {}).get(ch), list):
        return [dict(pc) for pc in fu["rooms"][ch]]
    brief = J.plan_brief(p, pid) or {}
    jid, _apt, _k = J.parse_proposal(pid)
    pcs, _why = FU.pieces(brief, plan, Z.load_for(J.job_dir(p, jid) / "agent"))
    G = float(brief.get("grid_m") or 0.625)
    return [{k: v for k, v in pc.items() if k in ("name", "lines")} for pc in pcs or [] if FU.room_of(pc, plan, G) == ch]


def with_room_furniture(layout: dict, pieces: dict) -> dict:
    """The placed plan with the locked rooms' furniture as the architect's own ({room of the new plan: pieces})."""
    from . import edits as ED
    if not pieces:
        return layout
    fu = layout.get("furniture") if isinstance(layout.get("furniture"), dict) else {"format": ED.FURNITURE_FORMAT, "rooms": {}}
    return dict(layout, furniture={"format": ED.FURNITURE_FORMAT, "rooms": {**(fu.get("rooms") or {}), **pieces}})


def room_sides(p, pid: str, chars, brief: dict) -> list:
    """The world sides [x1, y1, x2, y2] of the interior walls of design `pid` on the border of rooms `chars` (for Walls)."""
    from . import candidates as C
    plan = _plan_of(p, pid)
    cells, _types = C.world_cells(brief, plan)
    present = {ch for row in plan.get("grid") or [] for ch in str(row) if ch not in "#."}
    legend = plan.get("legend") or {}
    order = [c for c in legend if c in present] + sorted(c for c in present if c not in legend)   # as world_cells numbers them
    idx = {order.index(ch) for ch in chars if ch in order}
    mine = {(round(x, 3), round(y, 3)) for x, y, k in cells if k in idx}
    G = float(brief.get("grid_m") or 0.625)
    out = []
    for w in C.world_walls(brief, plan):
        x1, y1, x2, y2 = w
        lo = (round(min(x1, x2), 3), round(min(y1, y2), 3))
        other = (round(lo[0], 3), round(lo[1] - G, 3)) if abs(y1 - y2) < 1e-9 else (round(lo[0] - G, 3), round(lo[1], 3))
        if lo in mine or other in mine:
            out.append(list(w))
    return out


# ------------------------------------------------------------------------------------------------------ routes --

def _body(body) -> tuple[Path, str]:
    body = body or {}
    p = J._project(body)
    sid = body.get("subdivision") or J._pj().current(p)
    if not isinstance(sid, str) or not sid:
        raise LockError("the project has no subdivision yet")
    J._pj().subdivision(p, sid)
    return p, sid


def _state(query, body):
    p, sid = _body(body)
    return 200, design_state(p, sid)


def _take_out(query, body):
    p, sid = _body(body)
    return 200, take_out(p, sid, (body or {}).get("apartments"))


def _lock(query, body):
    p, sid = _body(body)
    return 200, set_locks(p, sid, (body or {}).get("apartments"))


def _rooms_lock(query, body):
    p, sid = _body(body)
    b = body or {}
    return 200, set_room_locks(p, sid, b.get("apartment"), b.get("rooms"))


ROUTES = {("POST", PREFIX + "rooms_lock"): _rooms_lock,
          ("POST", PREFIX + "apartments_state"): _state,
          ("POST", PREFIX + "apartments_take_out"): _take_out,
          ("POST", PREFIX + "apartments_lock"): _lock}
