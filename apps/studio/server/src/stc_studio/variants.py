"""The project as one tree of variants (T022, H278; decisions IN2 and IN76 choice 3b; docs/integration/DESIGN.md
section 5.8).

A project already is a tree (`stc_studio.project`): the building versions B<n> (each names the version it
came from), the subdivisions S<n> (each names its building and, after a walls save, the subdivision it came from), and
per subdivision its fills F<k> and its structure runs R<k>. What was missing to read it as one tree are the designs in
use: an accept or a fill changes them in place (`state.json` keeps every replaced design in its history), so an earlier
set of them could not be named, gone back to or compared. This module keeps them as nodes, made without the user doing
anything:

    variants.json   this module only: {format, names: {node: name}, interiors: {S<n>: {current: I<k> | null,
                    nodes: [{id, parent, at, by, designs: {apartment: proposal}, keys: {apartment: outline key},
                    brief}]}}}

An interior node I<k> (numbered across the project, `project.next_id("variant")`) holds the designs in use of its
subdivision after a fill (`by.kind` "fill", `by.ref` F<k>, recorded at the fill's end) or after an accept ("accept",
the jobs; every accept goes through `designs.accept`, which records it), with the brief's stamp then (`brief.stamp`,
the state of the brief it was made under). Its parent is the node in use when it was made (none: the subdivision
itself). A change that leaves the designs in use as they were makes no node. Going back to a node (`go_back`) makes it
the one in use and puts its designs in use again, the replaced ones going to the history as an accept does (nothing is
deleted), so the next change after it makes a branch. A subdivision met for the first time (a project made before this
module, or a subdivision whose designs came along from the one it was edited from) is read from what it holds
(`_seed`): one node per fill log with the designs in use at its time (from the history), then the designs in use now
when they differ, in one line.

The tree (`tree`, route `project_tree`): every node with its kind, its step (B 1, S 2, I 3 after a fill and 5 after an
accept, a structure run 4, or 5 under an interior node of step 5), its parent, when and by what it was made, a short name
made from that (or the user's own, `rename`), a few numbers, a small plan, and whether it lies on the path in use. A
structure run's parent is the newest interior node whose designs the run was made with. Routes: `project_tree {folder}`
-> {nodes, current, path, brief}; `variant_open {folder, id}` (go back to a node) -> {id, current, step, opened};
`variant_name {folder, id, name}` (an empty name gives the node its own name back) -> {id, name}.

What a variant was worth when it was made (H294; the preview beside the tree compares it with the variant in use):
every interior node keeps who made it in words (`words`: the fill, an agent, the architect) from its making on, and the page
records once per node (`variant_record {folder, id, designs?, numbers?, measures?, scores?}`, the first record stays;
`id` "current" with `subdivision`: the interiors in use there) the
numbers it showed for it (a number it could not show yet, the structure of a later run of the same designs, is filled
in later; a number once kept is never changed): for an interior node, while its designs were the ones in use (`designs` must be the node's),
the building's indicators (`numbers`: program fit, the structure's 99th percentile, the timber in m3; since 2027-01-02
also what the page shows of the structure: the floors' average load, the spots above the limit, their area and the
carrying wall above it in metres; an earlier record gets them when its designs are in use again) and the four main
measures (`measures`: per line its value, its headline as the page showed it (`words`, in the language of that
moment) and what the headline is worded from (`source`: the page's own small record of codes and values, kept as sent
when it is of a kind named in `SOURCE_KINDS` and small; the page words it again when it shows the record, in the
language shown then, and shows `words` as they are for a record without it)); for a subdivision, its step-2 scores (`scores`) as the Floor step
ranked it. They are kept in `variants.json` under `recorded` and answered with each node (`recorded`); a node made before
has none, and the preview says "not recorded". Every subdivision and interior node also carries the data to draw each
storey (`plan.floors`: per floor its units with their apartment, type and outline).
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from . import formats as FM
from . import project as PJ
from . import words as WD

FILE = "variants.json"
FORMAT = "stc-studio-variants@1"
PREFIX = PJ.PREFIX
I_RE = re.compile(r"^I[1-9][0-9]{0,6}$")
R_RE = re.compile(r"^(S[1-9][0-9]{0,5})/(R[1-9][0-9]{0,5})$")
NAME_MAX = 60
FILL_KINDS = ("fill", "found", "carried")       # interior nodes drawn in step 3; the others (accepts) in step 5
NUMBER_KEYS = ("fit", "structure_p99", "timber_m3", "structure_avg", "structure_spots", "structure_over_m2", "structure_over_wall_m")
SCORE_KEYS = ("furnishable", "shape", "structure", "total", "rank", "of")
MEASURES_MAX = 12
SOURCE_KINDS = ("coded", "units")      # what a measure's headline is worded from (the page's `HeadlineSource`)
SOURCE_MAX = 6000                      # bytes of one source as JSON; a larger one is not kept (the words stand)


class VariantError(ValueError):
    pass


# ------------------------------------------------------------------------------------------------------ the file --

def _load(p) -> dict:
    doc = PJ.read_json(Path(p) / FILE)
    if not isinstance(doc, dict) or not FM.same(doc.get("format"), FORMAT):
        doc = {"format": FORMAT, "names": {}, "interiors": {}}
    doc.setdefault("names", {})
    doc.setdefault("interiors", {})
    doc.setdefault("recorded", {})
    return doc


def _save(p, doc: dict) -> None:
    PJ.write_json(Path(p) / FILE, doc)


def _designs_mod():
    from . import designs as DS
    return DS


def _brief_stamp(p) -> str | None:
    try:
        from . import brief as BR
        return BR.stamp(p)
    except Exception:   # noqa: BLE001  (a node is made without it; the tree then cannot tell its brief)
        return None


def in_use(p, sid: str) -> tuple[dict, dict]:
    """({apartment: proposal}, {apartment: outline key}) of the designs in use in `sid` now (state.json)."""
    st = _designs_mod().read_state(p, sid)
    des, keys = {}, {}
    for apt, e in (st.get("apartments") or {}).items():
        acc = e.get("accepted") if isinstance(e, dict) else None
        if isinstance(acc, dict) and acc.get("proposal"):
            des[apt] = acc["proposal"]
            keys[apt] = acc.get("outline_key")
    return des, keys


def _at(st: dict, t: str) -> tuple[dict, dict]:
    """The designs in use at time `t` (texts "YYYY-MM-DDTHH:MM:SS" compare in order), read from the history: per
    apartment the newest entry put in use at or before `t` and not replaced by then."""
    des, keys = {}, {}
    for apt, e in (st.get("apartments") or {}).items():
        if not isinstance(e, dict):
            continue
        rows = [h for h in e.get("history") or [] if isinstance(h, dict)]
        if isinstance(e.get("accepted"), dict):
            rows.append(e["accepted"])
        best = None
        for h in rows:
            if h.get("proposal") and str(h.get("at") or "") <= t and (h.get("until") is None or str(h["until"]) > t):
                if best is None or str(h.get("at") or "") >= str(best.get("at") or ""):
                    best = h
        if best is not None:
            des[apt] = best["proposal"]
            keys[apt] = best.get("outline_key")
    return des, keys


def by_words(by: dict | None) -> str | None:
    """Who made an interior node, in words (H294): the fill, an agent (its job), the architect (their own edit, or an
    interior of a fill they picked), or what it came from; None when nothing is known. A node the one Run button made (H341, `by.run`) says so: "the fill (F3) by
    Run"."""
    by = by if isinstance(by, dict) else {}
    k = by.get("kind")
    if k == "fill":
        w = f"the fill ({by['ref']})" if by.get("ref") else "the fill"
        return f"{w} by Run" if by.get("run") else w
    if k == "carried":
        return f"carried from {by['from']}" if by.get("from") else "carried along"
    if k == "found":
        return "found in use"
    if k == "take_out":
        return "taken out by hand"
    if k == "accept":
        jobs = ", ".join(str(j) for j in by.get("jobs") or [])
        if by.get("job_kind") == "edit":
            return f"by hand ({jobs})" if jobs else "by hand"
        if by.get("fill"):          # one of the interiors a fill placed or offered (its plans A, B, C), taken in Options
            return f"picked from the fill ({by['fill']})"
        return f"an agent ({jobs})" if jobs else "an agent"
    return None


def _marks(p, sid: str) -> tuple[dict, list]:
    """(hand locks, taken out apartments) of `sid` now (H342, `locks.marks`)."""
    from . import locks as LK
    return LK.marks(_designs_mod().read_state(p, sid))


def _new_node(p, parent: str | None, by: dict, des: dict, keys: dict, at: str | None = None, brief="now",
              sid: str | None = None) -> dict:
    n = {"id": PJ.next_id(p, "variant"), "parent": parent, "at": at or PJ.now(), "by": by, "words": by_words(by),
         "designs": dict(des), "keys": dict(keys), "brief": _brief_stamp(p) if brief == "now" else brief}
    if sid is not None:     # H342: the hand locks and the taken-out apartments as they are when the node is made
        n["locks"], n["taken_out"] = _marks(p, sid)
        from . import locks as LK
        n["room_locks"] = LK.room_marks(_designs_mod().read_state(p, sid))    # H350: and the locked rooms
    return n


def _seed(p, sid: str) -> dict:
    """The interior nodes of a subdivision met for the first time, read from what it holds (module docstring)."""
    from . import fill as F
    st = _designs_mod().read_state(p, sid)
    nodes: list = []
    prev = None
    for run in F.run_ids(p, sid):
        log = F.read_json(F.fill_dir(p, sid) / f"{run}.json")
        if not isinstance(log, dict) or not log.get("at"):
            continue
        des, keys = _at(st, str(log["at"]))
        if not des or (prev is not None and des == prev["designs"]):
            continue
        prev = _new_node(p, prev["id"] if prev else None, {"kind": "fill", "ref": run, "filled": log.get("filled"),
                                                            "empty": log.get("empty")}, des, keys, at=str(log["at"]), brief=None)
        nodes.append(prev)
    des, keys = in_use(p, sid)
    if des and (prev is None or des != prev["designs"]):
        sub = PJ.subdivision(p, sid)
        times = [str((e.get("accepted") or {}).get("at") or "") for e in (st.get("apartments") or {}).values() if isinstance(e, dict)]
        by = {"kind": "carried", "from": sub.get("from")} if sub.get("from") and prev is None else {"kind": "found"}
        prev = _new_node(p, prev["id"] if prev else None, by, des, keys, at=max(times) if times else None, brief=None)
        nodes.append(prev)
    return {"current": prev["id"] if prev else None, "nodes": nodes}


def _entry(p, doc: dict, sid: str) -> tuple[dict, bool]:
    """The interior entry of `sid` in `doc`, seeded when it has none; (entry, seeded)."""
    e = doc["interiors"].get(sid)
    if isinstance(e, dict) and isinstance(e.get("nodes"), list):
        return e, False
    e = _seed(p, sid)
    doc["interiors"][sid] = e
    return e, True


def _node_of(entry: dict, nid: str | None) -> dict | None:
    return next((n for n in entry.get("nodes") or [] if n.get("id") == nid), None) if nid else None


# -------------------------------------------------------------------------------------------- making the nodes --

def ensure(p, sid: str) -> None:
    """Before a change of the designs in use of `sid`: its nodes as they stand (seeded when it has none yet), so the
    change is a node of its own and not part of the seed."""
    with PJ.LOCK:
        doc = _load(p)
        _e, seeded = _entry(p, doc, sid)
        if seeded:
            _save(p, doc)


def record(p, sid: str, by: dict) -> str | None:
    """After a change of the designs in use of `sid` (`by`: what made it): a new node, the child of the node in use,
    which becomes the node in use; none when the designs are those of the node in use. Returns the node in use."""
    with PJ.LOCK:
        doc = _load(p)
        entry, seeded = _entry(p, doc, sid)
        des, keys = in_use(p, sid)
        cur = _node_of(entry, entry.get("current"))
        if des == (cur["designs"] if cur else {}):
            if seeded:
                _save(p, doc)
            return entry.get("current")
        node = _new_node(p, cur["id"] if cur else None, by, des, keys, sid=sid)
        entry["nodes"].append(node)
        entry["current"] = node["id"]
        _save(p, doc)
        return node["id"]


def current_node(p, sid: str) -> str | None:
    """The interior node in use of `sid` (seeded when it has none yet)."""
    with PJ.LOCK:
        doc = _load(p)
        entry, seeded = _entry(p, doc, sid)
        if seeded:
            _save(p, doc)
        return entry.get("current")


def set_node_locks(p, sid: str, hand: dict, rooms: dict | None = None) -> None:
    """H342: the hand locks changed: written onto the interior node in use (a lock alone makes no node), so going back
    to it brings them back; H350: with `rooms`, the locked rooms {apartment: [rooms]} too."""
    with PJ.LOCK:
        doc = _load(p)
        entry, _s = _entry(p, doc, sid)
        node = _node_of(entry, entry.get("current"))
        if node is not None:
            node["locks"] = dict(hand)
            if rooms is not None:
                node["room_locks"] = {k: list(v) for k, v in rooms.items()}
        _save(p, doc)


def record_safe(p, sid: str, by: dict) -> None:
    """`record` for the writers of the designs in use: the change stands whatever happens here."""
    try:
        record(p, sid, by)
    except Exception:   # noqa: BLE001
        pass


def ensure_safe(p, sid: str) -> None:
    try:
        ensure(p, sid)
    except Exception:   # noqa: BLE001
        pass


def _chain(entry: dict) -> list[dict]:
    """The node in use and its ancestors, the node in use first."""
    out, x = [], _node_of(entry, entry.get("current"))
    while x is not None and x not in out and len(out) < 10000:
        out.append(x)
        x = _node_of(entry, x.get("parent"))
    return out


def fill_shown(p, sid: str, runs: list[str]) -> str | None:
    """The fill the steps show for the variant in use: "" for the newest (as before: no variant is recorded, or the
    newest fill lies on the path in use or made no variant of its own); after going back to a variant before the newest
    fill, the nearest fill on its path, None when it has none."""
    if not runs:
        return ""
    e = (_load(p).get("interiors") or {}).get(sid)
    if not isinstance(e, dict):
        return ""
    chain = _chain(e)
    on = {n["id"] for n in chain}
    newest = runs[-1]
    made = [n for n in e.get("nodes") or [] if (n.get("by") or {}).get("kind") == "fill" and (n.get("by") or {}).get("ref") == newest]
    if not made or any(n["id"] in on for n in made):
        return ""
    return next(((n.get("by") or {}).get("ref") for n in chain if (n.get("by") or {}).get("kind") == "fill"), None)


# ---------------------------------------------------------------------------------------------------- the tree --

def _peak(result: dict | None) -> tuple[float | None, float | None]:
    """(the highest utilisation of a rated slab cell or a carrying wall, as the page says it; a result without its storeys:
    the engine's own peak; the share of the interior wall length that does not carry)."""
    m = (result or {}).get("measures") or {}
    last = m.get("thinned") or m.get("relooped") or m.get("filled") or m.get("outline") or {}
    t = (result or {}).get("thinning") or {}
    share = t["removed_m"] / t["interior_m"] if t.get("interior_m") else None
    seen = [x.get("util") for st in (result or {}).get("storeys") or []
            for x in [*(c for c in st.get("slab") or [] if not c.get("excluded")), *(w for w in st.get("walls") or [] if w.get("load_bearing"))]]
    rated = [u for u in seen if isinstance(u, (int, float)) and not isinstance(u, bool)]
    return max(rated) if rated else last.get("max_util"), share


def _sub_floors(sub: dict) -> list:
    """Every storey of a subdivision (H294): per floor its units with their apartment, type and outline."""
    out = []
    for f in sorted(sub.get("floors") or [], key=lambda f: f.get("floor", 0)):
        fl = f.get("floor", 0)
        apt = {a.get("unitId"): a.get("id") for a in sub.get("apartments") or [] if a.get("floor") == fl}
        units = [{"apartment": apt.get(u.get("id")), "type": u.get("typeName"),
                  "rings": [[[round(float(q["x"]), 3), round(float(q["y"]), 3)] for q in r] for r in u.get("rings") or []]}
                 for u in f.get("units") or []]
        out.append({"floor": fl, "units": units})
    return out


def _sub_plan(sub: dict) -> list:
    """The small plan of a subdivision: the units of its first floor with their apartment, outlines and types."""
    floors = sorted(sub.get("floors") or [], key=lambda f: f.get("floor", 0))
    if not floors:
        return []
    fl = floors[0].get("floor", 0)
    apt = {a.get("unitId"): a.get("id") for a in sub.get("apartments") or [] if a.get("floor") == fl}
    out = []
    for u in floors[0].get("units") or []:
        rings = [[[round(float(q["x"]), 3), round(float(q["y"]), 3)] for q in r] for r in u.get("rings") or []]
        out.append({"apartment": apt.get(u.get("id")), "type": u.get("typeName"), "rings": rings})
    return out


def _building_plan(b: dict | None) -> list:
    out = []
    for s in (b or {}).get("shapes") or []:
        if isinstance(s, dict) and s.get("kind") in ("contour", "core") and s.get("points"):
            out.append({"kind": s["kind"], "points": [[round(float(q["x"]), 3), round(float(q["y"]), 3)] for q in s["points"]]})
    return out


def _sub_name(ref: dict, sub: dict) -> str:
    if ref.get("supports_of"):
        return f"{ref.get('key') or sub.get('key')}, supports changed (from {ref['supports_of']})"
    ed = sub.get("edited") if isinstance(sub.get("edited"), dict) else None
    if ed is not None:
        by = ed.get("by") or {}
        changed = list(ed.get("changed") or [])
        what = f"walls of {', '.join(changed[:3])}{' ...' if len(changed) > 3 else ''}" if changed else "walls"
        return f"{'Proposed' if by.get('kind') == 'job' else 'Moved'} {what}"
    opt = sub.get("option") if isinstance(sub.get("option"), dict) else None
    if opt and opt.get("n") and opt.get("of"):
        return f"Generate, option {opt['n']} of {opt['of']}"
    return f"Generate, {ref.get('key') or sub.get('key')}"


def _interior_name(p, n: dict, apartments: int) -> str:
    by = n.get("by") or {}
    have = len(n.get("designs") or {})
    of = f"{have} of {apartments}"
    k = by.get("kind")
    if k == "fill":
        kept = by.get("kept") or 0
        return f"Fill, {of}" + (f", {kept} locked kept" if kept else "")
    if k == "take_out":
        apts = list(by.get("apartments") or [])
        return (f"Taken out: {', '.join(apts)}" if len(apts) <= 4 else f"Taken out: {len(apts)} apartments")[:NAME_MAX]
    if k == "carried":
        if by.get("locked"):
            return f"Locked carried from {by.get('from')}, {of}"[:NAME_MAX]
        return f"Carried from {by.get('from')}, {of}"
    if k == "found":
        return f"In use, {of}"
    if k == "accept":
        apts = list(by.get("apartments") or [])
        title = (by.get("title") or "").strip()
        if len(apts) == 1:
            return (f"{apts[0]}: {title}" if title else f"{apts[0]} from {', '.join(by.get('jobs') or [])}")[:NAME_MAX]
        return f"{len(apts)} designs from {', '.join(by.get('jobs') or [])}"[:NAME_MAX]
    return of


def _numbers_designed(n: dict, apartments: int) -> dict:
    return {"designed": len(n.get("designs") or {}), "apartments": apartments}


def tree(p) -> dict:
    """The whole tree of the project (module docstring)."""
    from . import structure as ST
    p = Path(p)
    with PJ.LOCK:
        proj = PJ.load(p)
        doc = _load(p)
        names = doc.get("names") or {}
        now = _brief_stamp(p)
        nodes: list = []
        seeded = False
        for v in PJ.versions(proj):
            nodes.append({"id": v["id"], "kind": "building", "step": 1, "parent": v.get("from"), "at": v.get("created"),
                          "by": {"kind": "building"}, "auto": (f"Supports changed from {v['from']}" if (v.get("edit") or {}).get("kind") == "supports" else f"Changed from {v['from']}") if v.get("from") else "As drawn",
                          "numbers": {"subdivisions": sum(1 for s in proj.get("subdivisions") or [] if PJ.version_of(s) == v["id"])},
                          "plan": {"building": _building_plan(v.get("building"))}, "fixed": PJ.fixed(proj, v["id"])})
        deepest = {}
        from . import pipeline as PL
        floors_by_run = PL.floors_made(p)       # H341: the floor plans a Run took, with the shares it used
        for ref in proj.get("subdivisions") or []:
            sid = ref["id"]
            try:
                sub = PJ.subdivision(p, sid)
            except PJ.ProjectError:
                continue
            n_apts = len(sub.get("apartments") or [])
            plan = _sub_plan(sub)
            floors_all = _sub_floors(sub)
            # IN94 (H328): a subdivision a change of the supports made hangs under its new building version
            sup = bool(ref.get("supports_of"))
            sby = {"kind": "supports" if sup else "walls" if ref.get("from") else "generate"}
            if sid in floors_by_run:
                sby.update(run=True, pipeline={"floor": floors_by_run[sid].get("floor")})
            nodes.append({"id": sid, "kind": "subdivision", "step": 2, "parent": PJ.version_of(ref) if sup else ref.get("from") or PJ.version_of(ref),
                          "at": ref.get("chosen"), "by": sby, **({"words": "by Run"} if sby.get("run") else {}),
                          "auto": _sub_name(ref, sub), "building": PJ.version_of(ref),
                          "numbers": {"apartments": n_apts, "designed": PJ.accepted_count(p, sid), "key": ref.get("key")},
                          "plan": {"units": plan, "floors": floors_all}})
            entry, s0 = _entry(p, doc, sid)
            seeded = seeded or s0
            steps = {}
            for n in entry["nodes"]:
                step = 3 if (n.get("by") or {}).get("kind") in FILL_KINDS else 5
                steps[n["id"]] = step
                nodes.append({"id": n["id"], "kind": "interiors", "step": step, "parent": n.get("parent") or sid,
                              "subdivision": sid, "at": n.get("at"), "by": n.get("by"), "auto": _interior_name(p, n, n_apts),
                              "numbers": _numbers_designed(n, n_apts), "designs": n.get("designs") or {},
                              "words": n.get("words") or by_words(n.get("by")), "plan": {"floors": floors_all},
                              "locks": n.get("locks") or {}, "taken_out": n.get("taken_out") or [], "room_locks": n.get("room_locks") or {},
                              "brief": {"stamp": n.get("brief"), "older": bool(n.get("brief") and now and n["brief"] != now)}})
            use, _k = in_use(p, sid)
            cur_struct = None
            for run in ST.run_ids(p, sid):
                try:
                    r = ST.finalize(p, sid, run)
                except Exception:   # noqa: BLE001
                    r = None
                if not isinstance(r, dict):
                    continue
                inputs = r.get("inputs") or {}
                des = dict(inputs.get("designs") or {})
                at = str(inputs.get("at") or r.get("at") or "")
                match = [n for n in entry["nodes"] if n.get("designs") == des]
                before = [n for n in match if str(n.get("at") or "") <= at] or match
                parent = before[-1]["id"] if before else sid
                peak, share = _peak(r.get("result"))
                rid = f"{sid}/{run}"
                rby = {"kind": "structure", "ref": run, **({"tolerance": inputs["tolerance"]} if "tolerance" in inputs else {})}
                if inputs.get("by_run"):
                    rby.update(run=True, **({"pipeline": inputs["pipeline"]} if inputs.get("pipeline") else {}))
                nodes.append({"id": rid, "kind": "structure", "step": 5 if steps.get(parent) == 5 else 4, "parent": parent,
                              "subdivision": sid, "run": run, "at": r.get("at"), "by": rby, **({"words": "by Run"} if rby.get("run") else {}),
                              "auto": f"Structure, highest {round(peak * 100)} %" if isinstance(peak, (int, float)) else f"Structure {run}",
                              "numbers": {"peak": peak, "share": share}})
                if des == use and parent == entry.get("current"):
                    cur_struct = rid
            deepest[sid] = cur_struct or entry.get("current") or sid
        if seeded:
            _save(p, doc)
    rec = doc.get("recorded") or {}
    for n in nodes:
        if isinstance(rec.get(n["id"]), dict):
            n["recorded"] = rec[n["id"]]
        own = names.get(n["id"])
        n["name"] = own if isinstance(own, str) and own.strip() else n["auto"]
        n["named"] = bool(isinstance(own, str) and own.strip())
        # the node's own name and who made it, by their codes (the German version, merge 3); a name the architect gave has none
        n["auto_code"] = WD.TX.message_of(WD.variant_name(n["auto"]))
        if "words" in n:
            n["words_code"] = WD.TX.message_of(WD.variant_by(n["words"]))
    use = PJ.in_use(proj)   # H300: the design in use as one chain; no subdivision in use: the path ends at the building
    cur_sub = use["subdivision"]
    current = deepest.get(cur_sub) if cur_sub else use["building"]
    by_id = {n["id"]: n for n in nodes}
    path: list = []
    x = current
    while x and x in by_id and x not in path:
        path.append(x)
        x = by_id[x].get("parent")
    path.reverse()
    on = set(path)
    for n in nodes:
        n["in_use"] = n["id"] in on
    return {"nodes": nodes, "current": current, "path": path, "brief": now}


# ------------------------------------------------------------------------------------------------ going back --

def _restore(p, sid: str, node: dict) -> None:
    """The designs of `node` put in use in `sid` again; a replaced design goes to the history (as `designs.accept`)."""
    from . import jobs as J
    from . import queue as Q
    DS = _designs_mod()
    with DS._LOCK:
        st = DS.read_state(p, sid)
        apts = st.setdefault("apartments", {})
        want = node.get("designs") or {}
        keys = node.get("keys") or {}
        hand = node.get("locks") if isinstance(node.get("locks"), dict) else {}
        out = set(node.get("taken_out") or [])
        rooms = node.get("room_locks") if isinstance(node.get("room_locks"), dict) else {}
        t = J.now()
        changed = False
        for apt in sorted(set(apts) | set(want) | set(hand) | out | set(rooms)):
            e = apts.setdefault(apt, {"accepted": None, "history": [], "edits": []})
            # H350: the node's locked rooms come back with its designs
            rl = sorted(rooms.get(apt) or []) if want.get(apt) else []
            if (e.get("room_locks") or []) != rl:
                if rl:
                    e["room_locks"] = rl
                else:
                    e.pop("room_locks", None)
                changed = True
            # H342: the node's hand locks and taken-out apartments come back with its designs
            lk = hand.get(apt) if isinstance(hand.get(apt), bool) else None
            if e.get("lock") != lk:
                if lk is None:
                    e.pop("lock", None)
                else:
                    e["lock"] = lk
                changed = True
            if apt in out and not want.get(apt):
                if not e.get("taken_out"):
                    e["taken_out"] = t
                    changed = True
            elif "taken_out" in e:
                e.pop("taken_out", None)
                changed = True
            old = e.get("accepted") if isinstance(e.get("accepted"), dict) else None
            if (old or {}).get("proposal") == want.get(apt):
                continue
            if old and old.get("proposal"):
                e.setdefault("history", []).append(dict(old, until=t))
            e["accepted"] = {"proposal": want[apt], "at": t, "outline_key": keys.get(apt)} if want.get(apt) else None
            changed = True
        if changed:
            Q.dump(DS.state_path(p, sid), dict(st, format=DS.STATE_FORMAT))


def _busy(p) -> str | None:
    from . import chat as CH
    from . import fill as F
    from . import structure as ST
    if CH.busy(p):
        return "the orchestrator is answering"
    return F.busy(p) or ST.busy(p)


def go_back(p, nid: str) -> dict:
    """Make node `nid` the one in use: a building version (its subdivision in use, else its newest), a subdivision, an
    interior node (its designs in use again) or a structure run (the interior node it was run on). Refused while a
    fill, a structure run or the orchestrator works. Returns {id, current, subdivision, step}."""
    p = Path(p)
    if not isinstance(nid, str) or not nid:
        raise VariantError("give the node to go back to")
    why = _busy(p)
    if why:
        raise VariantError(f"cannot go back now: {why}; wait until it has ended")
    with PJ.LOCK:
        proj = PJ.load(p)
        subs = proj.get("subdivisions") or []
        m = R_RE.match(nid)
        if PJ.VER_RE.match(nid):
            PJ._version(proj, nid)
            on = [s for s in subs if PJ.version_of(s) == nid]
            if not on:   # H300: a version without a subdivision is the building in use, the steps after it empty
                PJ.save(p, PJ._use(proj, nid, None))
                return {"id": nid, "current": None, "subdivision": None, "step": "building"}
            cur = next((s for s in on if s["id"] == proj.get("current")), None) or on[-1]
            PJ.open_subdivision(p, cur["id"])
            return {"id": nid, "current": cur["id"], "subdivision": cur["id"], "step": "brief"}
        if PJ.SUB_RE.match(nid):
            PJ.open_subdivision(p, nid)
            return {"id": nid, "current": nid, "subdivision": nid, "step": "apartments"}
        if m:
            sid, run = m.group(1), m.group(2)
            t = {n["id"]: n for n in tree(p)["nodes"]}
            if nid not in t:
                raise VariantError(f"the project has no structure run {nid}")
            par = t[nid]["parent"]
            out = go_back(p, par) if I_RE.match(str(par)) else go_back(p, sid)
            return dict(out, id=nid, step="structure")
        if I_RE.match(nid):
            doc = _load(p)
            for sid, entry in (doc.get("interiors") or {}).items():
                node = _node_of(entry, nid)
                if node is None:
                    continue
                PJ.open_subdivision(p, sid)
                _restore(p, sid, node)
                entry["current"] = nid
                _save(p, doc)
                step = "interiors" if (node.get("by") or {}).get("kind") in FILL_KINDS else "refine"
                return {"id": nid, "current": sid, "subdivision": sid, "step": step}
            raise VariantError(f"the project has no variant {nid}")
    raise VariantError(f"{nid!r} is no node of the tree (B<n>, S<n>, I<k> or S<n>/R<k>)")


def rename(p, nid: str, name) -> dict:
    """The user's name for node `nid` (at most 60 letters); an empty name gives the node its own name back."""
    p = Path(p)
    if not isinstance(nid, str) or not (PJ.VER_RE.match(nid) or PJ.SUB_RE.match(nid) or I_RE.match(nid) or R_RE.match(nid)):
        raise VariantError(f"{nid!r} is no node of the tree")
    if name is not None and not isinstance(name, str):
        raise VariantError("the name must be a text")
    name = " ".join((name or "").split())[:NAME_MAX]
    with PJ.LOCK:
        if nid not in {n["id"] for n in tree(p)["nodes"]}:
            raise VariantError(f"the project has no node {nid}")
        doc = _load(p)
        if name:
            doc["names"][nid] = name
        else:
            doc["names"].pop(nid, None)
        _save(p, doc)
    return {"id": nid, "name": name or None}


# ------------------------------------------------------------------------------------- what a variant was worth --

def _num(x) -> float | None:
    return float(x) if isinstance(x, (int, float)) and not isinstance(x, bool) and x == x and abs(x) != float("inf") else None


def _source(s) -> dict | None:
    """A measure's `source` as kept: the page's dict when its kind is known and it is small, else None."""
    if not isinstance(s, dict) or s.get("kind") not in SOURCE_KINDS:
        return None
    try:
        size = len(json.dumps(s, ensure_ascii=False, allow_nan=False).encode("utf-8"))
    except (TypeError, ValueError):
        return None
    return s if size <= SOURCE_MAX else None


def record_numbers(p, nid: str, designs=None, numbers=None, measures=None, scores=None, subdivision=None) -> dict:
    """The numbers the page showed for node `nid` when it was made (module docstring); the first record stays.
    `nid` "current" with `subdivision`: the interiors node in use there. Returns {id, recorded: the record kept, new:
    whether this call made it}."""
    p = Path(p)
    if nid == "current":
        if not (isinstance(subdivision, str) and PJ.SUB_RE.match(subdivision)):
            raise VariantError("the subdivision is needed for the interiors in use")
        with PJ.LOCK:
            doc = _load(p)
            entry, seeded = _entry(p, doc, subdivision)
            if seeded:
                _save(p, doc)
        nid = entry.get("current")
        if not nid:
            raise VariantError(f"{subdivision} has no interiors in use")
    if not isinstance(nid, str) or not (PJ.SUB_RE.match(nid) or I_RE.match(nid)):
        raise VariantError(f"{nid!r}: numbers are recorded for a subdivision (S<n>) or interiors (I<k>)")
    rec: dict = {"at": PJ.now()}
    if I_RE.match(nid):
        if not isinstance(numbers, dict) and not isinstance(measures, dict):
            raise VariantError("numbers or measures are needed for interiors")
        if isinstance(numbers, dict):
            rec["numbers"] = {k: _num(numbers.get(k)) for k in NUMBER_KEYS}
        if isinstance(measures, dict):
            ms = {}
            for lid, m in list(measures.items())[:MEASURES_MAX]:
                if isinstance(lid, str) and isinstance(m, dict):
                    w = m.get("words")
                    ms[lid] = {"value": _num(m.get("value")), "words": w[:120] if isinstance(w, str) else None}
                    src = _source(m.get("source"))
                    if src is not None:
                        ms[lid]["source"] = src
            rec["measures"] = ms
    else:
        if not isinstance(scores, dict):
            raise VariantError("scores are needed for a subdivision")
        rec["scores"] = {k: _num(scores.get(k)) for k in SCORE_KEYS}
    with PJ.LOCK:
        doc = _load(p)
        if I_RE.match(nid):
            node = next((n for e in (doc.get("interiors") or {}).values() for n in (e.get("nodes") or []) if n.get("id") == nid), None)
            if node is None:
                raise VariantError(f"the project has no variant {nid}")
            if not isinstance(designs, dict) or dict(designs) != (node.get("designs") or {}):
                raise VariantError(f"the numbers are not of {nid}: its designs are not the ones measured")
        elif nid not in {s.get("id") for s in PJ.load(p).get("subdivisions") or []}:
            raise VariantError(f"the project has no subdivision {nid}")
        kept = doc["recorded"].get(nid)
        if isinstance(kept, dict):
            # the first record stays; a number it could not have yet (the structure run of these designs came after)
            # is filled in, never changed
            filled = False
            for part in ("numbers", "scores"):
                for k, v in (rec.get(part) or {}).items():
                    if v is not None and isinstance(kept.get(part), dict) and kept[part].get(k) is None:
                        kept[part][k] = v
                        filled = True
            if filled:
                _save(p, doc)
            return {"id": nid, "recorded": kept, "new": False}
        doc["recorded"][nid] = rec
        _save(p, doc)
    return {"id": nid, "recorded": rec, "new": True}


# ------------------------------------------------------------------------------------------------------ routes --

def _project_tree(query, body):
    return 200, tree(PJ.body_project(body))


def _variant_open(query, body):
    body = body or {}
    p = PJ.body_project(body)
    r = go_back(p, body.get("id"))
    return 200, dict(r, opened=PJ.open_project(p))


def _variant_name(query, body):
    body = body or {}
    return 200, rename(PJ.body_project(body), body.get("id"), body.get("name"))


def _variant_record(query, body):
    body = body or {}
    return 200, record_numbers(PJ.body_project(body), body.get("id"), designs=body.get("designs"), numbers=body.get("numbers"),
                               measures=body.get("measures"), scores=body.get("scores"), subdivision=body.get("subdivision"))


ROUTES = {("POST", PREFIX + "project_tree"): _project_tree,
          ("POST", PREFIX + "variant_record"): _variant_record,
          ("POST", PREFIX + "variant_open"): _variant_open,
          ("POST", PREFIX + "variant_name"): _variant_name}
