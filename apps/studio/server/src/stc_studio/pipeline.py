"""The one-button pipeline's settings and the archive's readiness (T028, H341; decisions IN104 to IN108;
the approved proposal H337 v3, sections 02 to 04).

The three steps (Floor, Apartments, Walls) are settings plus status; one Run button runs whatever is out of date. The
settings are stored with the project and recorded on every variant a run makes:

    pipeline.json   this module only: {format, settings, made: {floor: {...}, apartments: {...}, walls: {...}},
                    floors: {S<n>: {floor: {shares}, at}}}

`settings` has exactly this shape (H364, IN132: each mixer chooses its criteria from the pool `criteria_pool`):

    {floor: {mix: [{id, share}],                                        1 to 5 criteria of Floor, whole shares summing to 100
             sameFloors: true | false},                                 "Same plan on every floor", off by default
     apartments: {mix: [{id, share}], sources: [archive | stretched | project | generated, ...],
                  place: "missing" | "unlocked", generator: {tries: 1..50, collect: 1..10}},
     walls: {tolerance: 0..20}}                                         per cent

`sources` (H364, the architect on v48: a choice of several, not a switch): where a run of Apartments takes its candidates
from, at least one: "archive" (archive interiors as drawn, mirrored ones included), "stretched" (archive interiors
stretched to the apartment's outline, H346; they top up an apartment that has fewer than 3 complying interiors as
drawn), "project" (this project's own designs, by hand or by an agent), "generated" (G3: the layout generator, for
the apartments none of the others fills; module `generator`; off by default, so a project's run is today's until it is
ticked). `generator` (G3): "Most tries per apartment" (`tries`, default 5: G2 measured 7 of 20 apartments complying and
19 of 20 with the right room count at 5 tries, about 17 s of GPU each) and "Layouts to collect" (`collect`, default 1:
stop at the first complying one); read only when "generated" is a source.

`floor.sameFloors` ("Same plan on every floor"): the page asks the apartment mix engine for one floor plan repeated on
every storey instead of free floors (the engine's `buildCombinations({sameFloors})`); the server only keeps the value.
A file without it reads as false. Floor's `made` entry records it (`made.floor.sameFloors`) when a run takes a floor
plan, so the page can say Floor is out of date after a switch.

Older files read as before (`check`): Floor's `shares` of the four goals {furnishable, shape, structure, program}
become a mix in that order; Apartments' `shafts` n (or the other share named `stability`, or the old `walls`) becomes
[{shafts, n}, {stability, 100 - n}]; `source` "archive" becomes sources [archive, project], "stretched" [archive,
stretched, project] (the project's designs were always candidates).

Defaults (`DEFAULTS`): Floor furnishable 60, shape 25, structure 15, program fit 0 (the server's `ranking.WEIGHTS`);
Apartments fewer shafts 50 / structural stability 50 (IN106, IN114, IN129), every source, place "missing" (IN106 (3));
Walls tolerance 5 % (Patrick's rule as in every request before, `formats` `tol` 0.05).

`made` holds what each step last ran with, so the step bar can name why a step is out of date (a step's settings
changed, the criteria changed, another floor plan): Floor's is written by the page when a run takes a floor plan
(`pipeline_write` with `made.floor`: {subdivision, building, mix (H364; `shares` before), sameFloors, criteria, by, of,
decided}; `decided` is what put the floor plan first, without words: {goal (the criterion's id in the pool), lead (its
lead in points), over (the floor plan led over)}; a project of before 2026-12-18 holds the page's sentence there, which
the page reads too; the server keeps the entry as sent and reads none of this); Apartments' at the end of every fill
(`stamp_fill`: {subdivision, run, scope, criteria, settings, by}); Walls' at the start of every structure run
(`stamp_walls`: {subdivision, run, tolerance, by}). Each is the newest of its step in the project. `floors` keeps every
floor plan a Run took with Floor's shares then, for the tree's "by Run" (`variants.tree`); a fill and a structure run
keep theirs in their own logs (`fill` F<k>.json `pipeline`, `by_run`; `structure` inputs `tolerance`, `pipeline`,
`by_run`), and the variants they make say "by Run".

The archive's readiness for the project's current criteria (IN105, the ready line of the Apartments card): route
`GET archive_ready?folder=` -> {key, ready, comply, total, unchecked, computed, seconds, way}; `key` the key of the
own-shape judgement (`candidates.own_shape`: every archive interior judged on its own shape under the project's brief
files, kept per key in `<home>/scratch/own_shape/`); when no result is kept for the key, the check runs now (3 to 5 s
for 1,711 interiors, H339) and is kept (`computed` true). `ready` is false only when the home has no store of facts of
the archive (then the fill measures every interior as before H239). `unchecked`: the criteria lines no check enforces
(IN108), an empty list until H343 fills it (`unchecked_lines`, the seam).

Routes: `pipeline_read {folder}` -> {settings, defaults, made}; `pipeline_write {folder, settings?, made?}` -> {settings,
made} (a bad value is refused in words, nothing is written); `archive_ready` (GET, above).
"""
from __future__ import annotations

import copy
import threading
from pathlib import Path

from . import formats as FM
from . import project as PJ

PREFIX = PJ.PREFIX
FILE = "pipeline.json"
FORMAT = "stc-studio-pipeline@1"
GOALS = ("furnishable", "shape", "structure", "program")       # the four goals of the old Floor shares
PLACES = ("missing", "unlocked")
SOURCES = ("archive", "stretched", "project", "generated")
SOURCES_DEFAULT = ("archive", "stretched", "project")     # G3: the layout generator is off until it is ticked
GENERATOR_DEFAULTS = {"tries": 5, "collect": 1}
TRIES_MAX = 50                  # the service's most samples per apartment (apps/layout/INTERFACE.md)
COLLECT_MAX = 10
STEPS = ("floor", "apartments", "walls")
DEFAULTS = {"floor": {"mix": [{"id": "furnishable", "share": 60}, {"id": "shape", "share": 25},
                              {"id": "structure", "share": 15}, {"id": "program", "share": 0}],
                      "sameFloors": False},
            "apartments": {"mix": [{"id": "shafts", "share": 50}, {"id": "stability", "share": 50}],
                           "sources": list(SOURCES_DEFAULT), "place": "missing", "generator": dict(GENERATOR_DEFAULTS)},
            "walls": {"tolerance": 5}}
TOLERANCE_MAX = 20
SCOPE_OF_PLACE = {"missing": "empty", "unlocked": "unlocked"}       # the fill's two scopes (`fill.scope_of`)


class PipelineError(ValueError):
    pass


def defaults() -> dict:
    return copy.deepcopy(DEFAULTS)


def _whole(v, lo: int, hi: int, what: str) -> int:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or int(v) != v or not lo <= v <= hi:
        raise PipelineError(f"{what} must be a whole number from {lo} to {hi}, is {v!r}")
    return int(v)


def _flag(v, what: str) -> bool:
    if not isinstance(v, bool):
        raise PipelineError(f"{what} must be true or false, is {v!r}")
    return v


def _mix(step: str, v, where: str) -> list:
    from . import criteria_pool as CP
    try:
        return CP.check_mix(step, v, where)
    except CP.MixError as e:
        raise PipelineError(str(e)) from None


def check(settings) -> dict:
    """`settings` checked and completed: a missing part takes its default, a bad value is refused in words (no value is
    silently changed). Shares must sum to 100. An older file's shape is read as before (module docstring)."""
    if not isinstance(settings, dict):
        raise PipelineError("settings must be an object {floor, apartments, walls}")
    unknown = sorted(set(settings) - set(STEPS))
    if unknown:
        raise PipelineError(f"settings has parts it does not know: {', '.join(unknown)}")
    out = defaults()
    fl = settings.get("floor")
    if fl is not None:
        if not isinstance(fl, dict):
            raise PipelineError("floor must be {mix: [{id, share}], sameFloors}")
        if fl.get("sameFloors") is not None:
            out["floor"]["sameFloors"] = _flag(fl["sameFloors"], "floor.sameFloors")
        if fl.get("mix") is not None:
            out["floor"]["mix"] = _mix("floor", fl["mix"], "floor.mix")
        elif fl.get("shares") is not None:          # an older file: the four goals' shares
            sh = fl["shares"]
            if not isinstance(sh, dict) or set(sh) != set(GOALS):
                raise PipelineError(f"floor.shares must have exactly {', '.join(GOALS)}")
            got = {g: _whole(sh[g], 0, 100, f"floor.shares.{g}") for g in GOALS}
            if sum(got.values()) != 100:
                raise PipelineError(f"floor.shares must sum to 100, sum to {sum(got.values())}")
            out["floor"]["mix"] = [{"id": g, "share": got[g]} for g in GOALS]
    ap = settings.get("apartments")
    if ap is not None:
        if not isinstance(ap, dict):
            raise PipelineError("apartments must be {mix, sources, place, generator}")
        if ap.get("mix") is not None:
            out["apartments"]["mix"] = _mix("apartments", ap["mix"], "apartments.mix")
        else:                       # an older file: the shafts' share, or the other share named instead (H363)
            n = None
            if "shafts" in ap:
                n = _whole(ap["shafts"], 0, 100, "apartments.shafts")
            else:
                other = next((k for k in ("stability", "walls") if k in ap), None)
                if other is not None:
                    n = 100 - _whole(ap[other], 0, 100, f"apartments.{other}")
            if n is not None:
                out["apartments"]["mix"] = [{"id": "shafts", "share": n}, {"id": "stability", "share": 100 - n}]
        if "place" in ap:
            if ap["place"] not in PLACES:
                raise PipelineError(f"apartments.place must be one of {', '.join(PLACES)}, is {ap['place']!r}")
            out["apartments"]["place"] = ap["place"]
        if ap.get("sources") is not None:
            src = ap["sources"]
            if not isinstance(src, list) or not src or any(x not in SOURCES for x in src) or len(set(src)) != len(src):
                raise PipelineError(f"apartments.sources must list at least one of {', '.join(SOURCES)}, each once")
            out["apartments"]["sources"] = [x for x in SOURCES if x in src]
        elif "source" in ap:        # an older file: the switch
            if ap["source"] not in ("archive", "stretched"):
                raise PipelineError(f"apartments.source must be archive or stretched, is {ap['source']!r}")
            out["apartments"]["sources"] = ["archive", "project"] if ap["source"] == "archive" else list(SOURCES_DEFAULT)
        if ap.get("generator") is not None:
            g = ap["generator"]
            if not isinstance(g, dict) or set(g) - set(GENERATOR_DEFAULTS):
                raise PipelineError("apartments.generator must be {tries, collect}")
            if "tries" in g:
                out["apartments"]["generator"]["tries"] = _whole(g["tries"], 1, TRIES_MAX, "apartments.generator.tries")
            if "collect" in g:
                out["apartments"]["generator"]["collect"] = _whole(g["collect"], 1, COLLECT_MAX, "apartments.generator.collect")
    wl = settings.get("walls")
    if wl is not None:
        if not isinstance(wl, dict):
            raise PipelineError("walls must be {tolerance}")
        if "tolerance" in wl:
            out["walls"]["tolerance"] = _whole(wl["tolerance"], 0, TOLERANCE_MAX, "walls.tolerance")
    return out


def shares_of(settings: dict, step: str) -> dict:
    """{criterion id: share} of a step's mix in checked settings."""
    return {x["id"]: x["share"] for x in ((settings or {}).get(step) or {}).get("mix") or []}


# ------------------------------------------------------------------------------------------------------ the file --

def _load(p) -> dict:
    doc = PJ.read_json(Path(p) / FILE)
    if not isinstance(doc, dict) or not FM.same(doc.get("format"), FORMAT):
        return {"format": FORMAT, "settings": defaults(), "made": {}, "floors": {}}
    try:
        st = check(doc.get("settings") or {})
    except PipelineError:
        st = defaults()
    made = doc.get("made") if isinstance(doc.get("made"), dict) else {}
    floors = doc.get("floors") if isinstance(doc.get("floors"), dict) else {}
    return {"format": FORMAT, "settings": st, "made": {k: v for k, v in made.items() if k in STEPS and isinstance(v, dict)},
            "floors": {k: v for k, v in floors.items() if isinstance(v, dict)}}


def _save(p, doc: dict) -> None:
    PJ.write_bytes(Path(p) / FILE, (PJ.json.dumps(doc, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))


def read(p) -> dict:
    """{settings, defaults, made} of project `p` (the defaults when it has none yet)."""
    with PJ.LOCK:
        doc = _load(p)
    return {"settings": doc["settings"], "defaults": defaults(), "made": doc["made"]}


def floors_made(p) -> dict:
    """{S<n>: {floor: {shares}, at}}: the floor plans the one Run button took, with Floor's shares then (the tree's "by
    Run" on a subdivision node)."""
    try:
        with PJ.LOCK:
            return _load(p)["floors"]
    except Exception:   # noqa: BLE001
        return {}


def settings_of(p) -> dict:
    return read(p)["settings"]


def write(p, settings=None, made=None) -> dict:
    """Store new settings (checked whole, `check`) and/or Floor's `made` entry; returns {settings, made}."""
    st = check(settings) if settings is not None else None
    if made is not None:
        if not isinstance(made, dict) or set(made) - {"floor"}:
            raise PipelineError("made may only hold floor (Apartments and Walls are stamped by their runs)")
        if not isinstance(made.get("floor"), dict):
            raise PipelineError("made.floor must be an object")
        if made["floor"].get("sameFloors") is not None:
            _flag(made["floor"]["sameFloors"], "made.floor.sameFloors")
    with PJ.LOCK:
        doc = _load(p)
        if st is not None:
            doc["settings"] = st
        if made is not None:
            entry = dict(made["floor"], at=PJ.now())
            doc["made"]["floor"] = entry
            sid = entry.get("subdivision")
            if isinstance(sid, str) and entry.get("by") == "run":
                fm = {"mix": entry["mix"]} if entry.get("mix") is not None else {"shares": entry.get("shares")}
                if entry.get("sameFloors") is True:
                    fm["sameFloors"] = True
                doc.setdefault("floors", {})[sid] = {"floor": fm, "at": entry["at"]}
        _save(p, doc)
    return {"settings": doc["settings"], "made": doc["made"]}


def _stamp(p, step: str, entry: dict) -> None:
    try:
        with PJ.LOCK:
            doc = _load(p)
            doc["made"][step] = dict(entry, at=PJ.now())
            _save(p, doc)
    except Exception:   # noqa: BLE001  (a stamp never takes a run down)
        pass


def stamp_fill(p, sid: str, run: str, scope: str, criteria: str | None, settings: dict | None, by_run: bool) -> None:
    """At the end of a fill: what Apartments last ran with (module docstring)."""
    _stamp(p, "apartments", {"subdivision": sid, "run": run, "scope": scope, "criteria": criteria,
                             "settings": (settings or {}).get("apartments"), "by": "run" if by_run else "step"})


def stamp_walls(p, sid: str, run: str, tolerance: int, by_run: bool) -> None:
    """At the start of a structure run: what Walls last ran with."""
    _stamp(p, "walls", {"subdivision": sid, "run": run, "tolerance": tolerance, "by": "run" if by_run else "step"})


def body_settings(body) -> tuple[dict | None, bool]:
    """(the pipeline settings a route's body carries, checked; None when none), and whether a Run sent it (`by_run`)."""
    b = body or {}
    raw = b.get("pipeline")
    return (check(raw) if raw is not None else None), b.get("by_run") is True


# ------------------------------------------------------------------------------------- the archive's readiness --

def unchecked_lines(p) -> list:
    """The criteria lines no check enforces (IN108). The seam for H343: an empty list until it is built."""
    return []


def archive_ready(p) -> dict:
    """{key, ready, comply, total, unchecked, computed, seconds, way} for the project's current criteria (module
    docstring)."""
    from . import candidates as C
    files, zones = C.files_of(p), C.zones_of()
    own = C.own_shape(p, files, zones)
    counts = own.get("counts") or {}
    judged = own.get("way") == C.OWN_JUDGED and isinstance(own.get("key"), str)
    return {"key": own.get("key") if judged else None, "ready": bool(judged),
            "comply": counts.get("complies") if judged else None, "total": counts.get("interiors") if judged else None,
            "unchecked": unchecked_lines(p), "computed": bool(own.get("computed")), "seconds": own.get("seconds"),
            "way": own.get("way")}


def criteria_key(p) -> str | None:
    """The key of the own-shape judgement now, without judging (None when it cannot be had cheaply): for the stamps."""
    try:
        return archive_ready(p).get("key")
    except Exception:   # noqa: BLE001
        return None


# ------------------------------------------------------------------------------------------------------ routes --

def _pipeline_read(query, body):
    return 200, read(PJ.body_project(body))


def _pipeline_write(query, body):
    b = body or {}
    p = PJ.body_project(b)
    return 200, write(p, b.get("settings"), b.get("made"))


_PRIME: dict = {"thread": None}
_PRIME_LOCK = threading.Lock()


def prime_floor(p) -> bool:
    """H369: Floor's lookup of the archive (`ranking.index_of`) for the project's criteria built in the background when
    the page reads the archive's readiness (the project opens, the criteria change, the Apartments card opens), so the
    first scoring of Floor's options after a server start does not build it (8.7 s on Test_26-12-09, the first Floor
    then took 18 to 19 s, of which the options' own work was 7). Only in a server (it keeps the fill's pool; tests do
    not); one at a time; a lookup already built returns at once. True when one was started."""
    from . import candidates as C
    if not C._KEPT.get("on"):
        return False
    with _PRIME_LOCK:
        t = _PRIME["thread"]
        if t is not None and t.is_alive():
            return False

        def go():
            try:
                from . import ranking as RK
                RK.index_of(p)
            except Exception:   # noqa: BLE001  (Floor builds it itself when it asks)
                pass
        th = threading.Thread(target=go, daemon=True, name="floor lookup")
        _PRIME["thread"] = th
        th.start()
    return True


def _archive_ready(query, body):
    q = query or {}
    p = PJ.check_folder(q.get("folder"))
    r = archive_ready(p)
    if r.get("ready"):
        prime_floor(p)
    return 200, r


ROUTES = {("POST", PREFIX + "pipeline_read"): _pipeline_read,
          ("POST", PREFIX + "pipeline_write"): _pipeline_write,
          ("GET", PREFIX + "archive_ready"): _archive_ready}
