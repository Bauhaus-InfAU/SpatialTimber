"""The project folder (T018; `DESIGN.md` section 1; decisions AP10, AP14).

A project folder lies outside the repository, as in the current studio: the default is `<projects root>/<name>` with the
projects root of `stc.serve.studio.projects_root` (`STC_STUDIO_PROJECTS`, else `<parent of the clone>/STC_studio_projects`).
A folder is written only when it is new or empty (`project_new`), or holds this studio's project. Every JSON file is
written atomically (a temporary file, then `os.replace`).

    project.json                         this module: format stc-studio-project@2
    brief/                               the one brief (stc_studio.brief)
    subdivisions/S<n>/subdivision.json   this module, written once at choose: the chosen subdivision, its apartments;
                                         for one the architect edited (Walls tool, `save_edited`) also `from`, `edits`, `edited`
    subdivisions/S<n>/export.json        this module, written once at choose and at a walls save: her export of the
                                         subdivision with its one option (what the briefs are derived from; STEP2.md 3)
    subdivisions/S<n>/apartments/<apt>/brief.json
                                         this module, written once at choose (id `S<n>-<apt>`, no message)
    subdivisions/S<n>/state.json         the accept routes (WP2)
    canvas/comments.json                 stc_studio.canvas
    chat/                                stc_studio.chat
    orchestrator/, desk-tools/           stc_studio.chat and .desk
    jobs/J<n>/                           the jobs (WP2)

`project.json`: `{format, version, id, name, created, updated, generator: {repo, commit}, buildings: [{id: "B1", created,
from, building}], subdivisions: [{id, key, chosen, apartments, building: "B1", from}], current, building_in_use, next: {job, comment, card, archive_card}}`.
`building_in_use` and `current` are the design in use as one chain (H300, `in_use`): the building the user set last
and the subdivision in use on it; a change of the building makes the new version the building in use with no
subdivision in use, so Floor, Apartments and Walls show nothing until they are made again (the older subdivisions and
their designs stay, as variants in the tree).
`buildings` holds the versions of the building (AP18): `building` is the page's building inputs, `from` the version it
was copied from (null for B1). A version is fixed once a subdivision is chosen on it (the subdivision's `building` names
it); to change a fixed building the architect goes back to the building step, and their first change makes the next version from
a copy (`building_new`), which they change, generates and chooses on like B1. Usually at most one version is not fixed
(the draft): a new version is made only when the building in use is fixed. One brief and one chat serve every version; the
subdivisions of an earlier version stay as they are. A project written before the versions (`building` and
`building_locked` at the top, subdivisions without `building`) reads as one version B1, fixed when it has a subdivision;
it is written in the new form at its next building change or choice. `next` holds the next free number of each id
(`next_id`).

Contracts for the other parts (DESIGN.md section 7): `check_folder`, `load`, `current`, `apartments`, `apartment_brief`,
`outline_key`; also `next_id`, `subdivision_dir`, `write_json`; the versions: `versions`, `version_of`, `fixed`,
`draft`, `current_version`.

Subdivisions the architect edited (AP14, STEP2.md section 3, WP4): a walls save (`stc_studio.subedit`) writes a new
subdivision `S<n+1>` with `from` (the subdivision it was edited from), on the same building version, its key `<key of
from>~<k>` (the k-th edit of `from`), its briefs derived again from the edited export with the same apartment ids, and
the accepted designs and histories of `from` (`state.json`; open point 1: those of a changed apartment stay, shown
faded). `lineage(p, sid)` is `[sid, its from, that one's from, ...]`: the designs, comments and sketches of a
subdivision are those of its lineage (`designs`, `jobs`, `canvas`). `edited.by` says who made the edit: `{"kind":
"architect"}` (also none, in subdivisions saved before step 3) or `{"kind": "job", "job", "option", "agent"}` for walls a
job proposed and the architect accepted (STEP3.md section 4.4).
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
import uuid
from pathlib import Path

from stc import config

from . import architect as AR
from . import formats as FM

FORMAT = FM.PROJECT                         # stc-studio-project@2 (before rebuild R7: stc-studio-project@2, read too)
OLD_FORMAT = "stc-studio-project"          # the dropped old studio's projects (T017, version 53): opened only as a source (`from_studio`)
PROJECT_FILE = "project.json"
SUBDIVISION_FILE = "subdivision.json"
STATE_FILE = "state.json"
EXPORT_FILE = "export.json"
PREFIX = "/api/studio/"
APT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$")
SUB_RE = re.compile(r"^S[1-9][0-9]{0,5}$")
VER_RE = re.compile(r"^B[1-9][0-9]{0,5}$")
NEXT_PREFIX = {"job": "J", "comment": "C", "card": "O", "archive_card": "R",                         # R: ARCHIVE.md
               "sketch": "K", "upload": "U", "tool": "T", "note": "N",   # K, U, T, N: STEP2.md section 0
               "variant": "I",                                           # I: the interior variants (variants.py, H278)
               "check": "L"}                                             # L: the checks of criteria lines (criteria_checks.py, H343)

LOCK = threading.RLock()   # every read-modify-write of project.json


class ProjectError(ValueError):
    pass


# ------------------------------------------------------------------------------------------------------- helpers --

def now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def write_bytes(path: Path, data: bytes) -> None:
    """Write atomically: a temporary file next to it, then `os.replace`."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}-{threading.get_ident()}.tmp")
    tmp.write_bytes(data)
    for k in range(20):   # Windows: a reader may hold the file for a moment
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            time.sleep(0.05 * (k + 1))
    os.replace(tmp, path)


def write_json(path: Path, obj) -> None:
    write_bytes(path, (json.dumps(obj, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))


def read_json(path: Path, default=None):
    from . import queue as Q
    path = Path(path)
    kept = Q.once_get(path)      # H374: read once inside `queue.reading_once`
    if kept is Q._MISSING:
        return default
    if kept is not None:
        return json.loads(kept)
    for k in range(20):   # Windows: a writer may be replacing the file at this moment (as in write_bytes)
        if not path.is_file():
            Q.once_put(path, Q._MISSING)
            return default
        try:
            text = path.read_bytes().decode("utf-8")
            out = json.loads(text)
            Q.once_put(path, text)
            return out
        except PermissionError:
            time.sleep(0.05 * (k + 1))
    return json.loads(path.read_bytes().decode("utf-8"))


def projects_root() -> Path:
    from .folders import projects_root as root
    return root()


def shown_folder(folder) -> str:
    """A folder as a refusal names it: from the projects folder on, never the machine's path (`folders.shown_folder`)."""
    from .folders import shown_folder as shown
    return shown(folder)


def dist_dir() -> Path:
    from .paths import DIST_DIR
    return DIST_DIR


# ------------------------------------------------------------------------------------------------- the contracts --

def check_folder(folder, must_exist: bool = True) -> Path:
    """The resolved project folder (a relative name lies under the projects root); ValueError when it lies inside the
    repository, and, with `must_exist`, when it holds no studio project."""
    from .folders import check_folder as base
    p = base(folder)
    if must_exist:
        doc = read_json(p / PROJECT_FILE)
        if doc is None:
            raise ProjectError(f"{shown_folder(p)} holds no studio project")
        if not FM.same(doc.get("format"), FORMAT):
            what = "a project of the current studio (open it there, or start a new project from it)" \
                if doc.get("format") == OLD_FORMAT else f"no project of this studio (format {doc.get('format')!r})"
            raise ProjectError(f"{shown_folder(p)} holds {what}")
    return p


def load(p) -> dict:
    doc = read_json(Path(p) / PROJECT_FILE)
    if doc is None or not FM.same(doc.get("format"), FORMAT):
        raise ProjectError(f"{shown_folder(p)} holds no studio project")
    return doc


def save(p, doc: dict) -> dict:
    doc = dict(doc, updated=now())
    write_json(Path(p) / PROJECT_FILE, doc)
    return doc


def current(p) -> str | None:
    """The subdivision in use (`in_use`): None before the first choice and after a change of the building."""
    return in_use(load(p))["subdivision"]


def subdivision_dir(p, sid: str) -> Path:
    if not isinstance(sid, str) or not SUB_RE.match(sid):
        raise ProjectError(f"bad subdivision id {sid!r}")
    return Path(p) / "subdivisions" / sid


def subdivision(p, sid: str) -> dict:
    d = read_json(subdivision_dir(p, sid) / SUBDIVISION_FILE)
    if d is None:
        raise ProjectError(f"the project has no subdivision {sid}")
    return d


def lineage(p, sid: str | None, doc: dict | None = None) -> list[str]:
    """`[sid, the subdivision it was edited from, that one's, ...]` (AP14, STEP2.md section 3): the subdivisions whose
    designs, comments and sketches show in `sid`. A subdivision chosen in the browser has no `from`: `[sid]`. From the
    entries of project.json (`doc`, read when not given); [] for None."""
    if not sid:
        return []
    doc = doc if doc is not None else load(p)
    frm = {s.get("id"): s.get("from") for s in doc.get("subdivisions") or [] if isinstance(s, dict)}
    out = [sid]
    while len(out) < 1000:
        nxt = frm.get(out[-1])
        if not isinstance(nxt, str) or nxt in out:
            break
        out.append(nxt)
    return out


def apartments(p, sid: str) -> list[dict]:
    """The apartments of subdivision `sid`: [{id, floor, unitId, typeName, area, plannedAs}] (floor from 0)."""
    return list(subdivision(p, sid).get("apartments") or [])


def apartment_dir(p, sid: str, apt: str) -> Path:
    if not isinstance(apt, str) or not APT_RE.match(apt):
        raise ProjectError(f"bad apartment id {apt!r}")
    return subdivision_dir(p, sid) / "apartments" / apt


def apartment_brief(p, sid: str, apt: str) -> dict:
    b = read_json(apartment_dir(p, sid, apt) / "brief.json")
    if b is None:
        raise ProjectError(f"subdivision {sid} has no apartment {apt}")
    return b


def outline_key(brief: dict) -> str:
    """The first 16 hex digits of sha256 over the canonical JSON of the outline rows, the edges, the entrance wall and
    the canonical frame (its value) of a brief: equal for two briefs whose designs fit each other."""
    obj = {"rows": (brief.get("outline") or {}).get("rows"), "edges": brief.get("edges"),
           "entrance_wall": brief.get("entrance_wall"),
           "canonical_frame": ((brief.get("extra") or {}).get("canonical_frame") or {}).get("value")}
    s = json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(s.encode("utf-8")).hexdigest()[:16]


def next_id(p, kind: str) -> str:
    """The next free id of `kind` (job J<n>, comment C<n>, card O<n>, archive card R<n>, sketch K<n>,
    upload U<n>, tool card T<n>, research note N<n>, interior variant I<n>), counted in project.json."""
    if kind not in NEXT_PREFIX:
        raise ProjectError(f"unknown id kind {kind!r}")
    with LOCK:
        doc = load(p)
        nx = dict({"job": 1, "comment": 1, "card": 1}, **(doc.get("next") or {}))   # R, K, U, T and N are added when first drawn
        n = int(nx.get(kind, 1))
        nx[kind] = n + 1
        save(p, dict(doc, next=nx))
    return f"{NEXT_PREFIX[kind]}{n}"


def accepted_count(p, sid: str) -> int:
    st = read_json(subdivision_dir(p, sid) / STATE_FILE) or {}
    return sum(1 for v in (st.get("apartments") or {}).values() if isinstance(v, dict) and v.get("accepted"))


def accepted_of(p, sid: str) -> dict:
    """{apartment: accepted proposal id} from the subdivision's state.json (written by the accept routes)."""
    st = read_json(subdivision_dir(p, sid) / STATE_FILE) or {}
    out = {}
    for apt, v in (st.get("apartments") or {}).items():
        acc = (v or {}).get("accepted") if isinstance(v, dict) else None
        if isinstance(acc, dict) and acc.get("proposal"):
            out[apt] = acc["proposal"]
    return out


# ------------------------------------------------------------------------------------- the versions of the building --

def versions(doc: dict) -> list[dict]:
    """The versions of the building, oldest first: [{id, created, from, building}]. A project written before the
    versions (one building at the top of project.json) reads as B1."""
    vs = doc.get("buildings")
    if isinstance(vs, list):
        return [dict(v) for v in vs if isinstance(v, dict) and VER_RE.match(str(v.get("id")))]
    return [{"id": "B1", "created": doc.get("created"), "from": None, "building": doc.get("building")}]


def version_of(s: dict) -> str:
    """The building version a subdivision (its entry in project.json) belongs to; B1 for one written before the versions."""
    v = s.get("building") if isinstance(s, dict) else None
    return v if isinstance(v, str) and VER_RE.match(v) else "B1"


def fixed(doc: dict, vid: str) -> bool:
    """A version is fixed once a subdivision is chosen on it (AP18)."""
    if any(version_of(s) == vid for s in doc.get("subdivisions") or []):
        return True
    return vid == "B1" and not isinstance(doc.get("buildings"), list) and bool(doc.get("building_locked"))


def draft(doc: dict) -> dict | None:
    """The newest version not fixed yet, or None. Usually there is at most one: a new version is made while one is not
    fixed only when the user went back to an older version's subdivision and changed that building (H300)."""
    return next((v for v in reversed(versions(doc)) if not fixed(doc, v["id"])), None)


def in_use(doc: dict) -> dict:
    """The design in use as one chain (H300, R35, R44): `{"building": B<n>, "subdivision": S<n> | None}`. The building
    in use is the one the user set last: `building_in_use` (written by every change and choice below); in a project
    written before it, the version not fixed yet when there is one (a change of the building was begun after the
    choice), else the version of the subdivision `current` names, else the newest. The subdivision in use is `current`
    only while it lies on the building in use: a change of the building leaves the steps after it empty (the
    subdivisions and their designs stay, as variants in the tree)."""
    vs = versions(doc)
    ids = {v["id"] for v in vs}
    subs = {s.get("id"): s for s in doc.get("subdivisions") or [] if isinstance(s, dict)}
    sid = doc.get("current") if doc.get("current") in subs else None
    b = doc.get("building_in_use")
    if not (isinstance(b, str) and b in ids):
        d = draft(doc)
        b = d["id"] if d else (version_of(subs[sid]) if sid else vs[-1]["id"])
    if sid and version_of(subs[sid]) != b:
        sid = None
    return {"building": b, "subdivision": sid}


def _use(doc: dict, building: str, subdivision: str | None) -> dict:
    """`doc` with the design in use set: the building, and the subdivision on it (None: the steps after it empty)."""
    return dict(doc, building_in_use=building, current=subdivision)


def current_version(doc: dict) -> str:
    """The building in use (`in_use`): what the Building step shows and what a choice is made on."""
    return in_use(doc)["building"]


def version_list(doc: dict) -> list[dict]:
    """The versions as the page reads them: [{id, created, from, building, fixed, subdivisions: [ids]}]."""
    subs = doc.get("subdivisions") or []
    return [dict(v, fixed=fixed(doc, v["id"]), subdivisions=[s["id"] for s in subs if version_of(s) == v["id"]])
            for v in versions(doc)]


def _with_versions(doc: dict, vs: list[dict]) -> dict:
    """`doc` in the form with versions: `buildings` takes the place of `building`, `building_locked` goes (a version is
    fixed by its subdivisions), and every subdivision names its version."""
    out = {}
    for k, v in doc.items():
        if k in ("building", "buildings"):
            out["buildings"] = vs
        elif k != "building_locked":
            out[k] = v
    out["buildings"] = vs
    out["subdivisions"] = [dict(s, building=version_of(s)) for s in doc.get("subdivisions") or []]
    return out


def _version(doc: dict, vid) -> dict:
    if not isinstance(vid, str) or not VER_RE.match(vid):
        raise ProjectError(f"bad building version {vid!r}")
    v = next((x for x in versions(doc) if x["id"] == vid), None)
    if v is None:
        raise ProjectError(f"the project has no building {vid}")
    return v


# ------------------------------------------------------------------------------------------------- the project --

def _generator() -> dict:
    try:
        from . import vendor as V
        man = V.load_manifest() or {}
    except Exception:   # noqa: BLE001
        man = {}
    return {"repo": man.get("repo"), "commit": man.get("commit")}


def _folder_name(name: str) -> str:
    s = re.sub(r"[^A-Za-z0-9 ._-]+", "_", name.strip()).strip(" .")
    return s[:80] or "project"


def new(name: str, folder=None, from_studio=None) -> dict:
    """Make a new project: project.json, the brief from the master copy, the empty canvas and chat, the orchestrator's
    folder and the desk tool. With `from_studio` (a folder of the current studio), its building inputs and its chosen
    subdivision (as S1, with its apartment briefs) are taken; the old folder is only read."""
    from . import brief as BR
    from . import canvas as CV
    from . import chat as CH
    from . import desk as DK
    if not isinstance(name, str) or not name.strip():
        raise ProjectError("the project needs a name")
    p = check_folder(folder if folder else _folder_name(name), must_exist=False)
    pf = p / PROJECT_FILE
    if pf.is_file():
        doc = read_json(pf) or {}
        raise ProjectError(f"{shown_folder(p)} already holds a project ({doc.get('name')!r}); open it, or choose a new or empty folder")
    if p.is_dir() and any(p.iterdir()):
        raise ProjectError(f"{shown_folder(p)} is not empty and holds no project; choose a new or empty folder")
    old = _read_old_project(from_studio) if from_studio else None
    p.mkdir(parents=True, exist_ok=True)
    doc = {"format": FORMAT, "version": 1, "id": f"p-{uuid.uuid4().hex[:12]}", "name": name.strip(), "created": now(),
           "updated": now(), "generator": _generator(),
           "buildings": [{"id": "B1", "created": now(), "from": None, "building": None}], "subdivisions": [],
           "current": None, "next": {"job": 1, "comment": 1, "card": 1}}
    if old:
        doc["buildings"][0]["building"] = old["project"].get("building")
        doc["generator"] = old["project"].get("generator") or doc["generator"]
        doc["from_studio"] = {"folder": str(old["folder"]), "id": old["project"].get("id"), "name": old["project"].get("name")}
    with LOCK:
        save(p, doc)
    BR.install(p)
    CV.install(p)
    CH.install(p)
    DK.install(p)
    (p / "jobs").mkdir(exist_ok=True)
    (p / "subdivisions").mkdir(exist_ok=True)
    if old and old["project"].get("subdivision"):
        _choose_from_old(p, old)
    doc = load(p)
    return {"folder": str(p), "project": doc, "buildings": version_list(doc), "subdivision": current_subdivision(p, doc),
            "building_in_use": in_use(doc)["building"]}


def current_subdivision(p, doc: dict | None = None) -> dict | None:
    """The subdivision in use's subdivision.json (what the page draws), or None (`in_use`)."""
    sid = in_use(doc or load(p))["subdivision"]
    return subdivision(p, sid) if sid else None


def _read_old_project(folder) -> dict:
    from .folders import check_folder as base
    q = base(folder)
    doc = read_json(q / PROJECT_FILE)
    if doc is None or doc.get("format") != OLD_FORMAT:
        raise ProjectError(f"{shown_folder(q)} holds no project of the current studio")
    briefs = {}
    bd = q / "briefs"
    for a in doc.get("apartments") or []:
        aid = a.get("id") if isinstance(a, dict) else None
        if not aid:
            continue
        b = read_json(bd / aid / "brief.json") if APT_RE.match(aid) else None
        if b is None and APT_RE.match(aid):
            b = read_json(bd / f"{aid}.json")   # the first form of the current studio (H032)
        if b is not None:
            briefs[aid] = b
    return {"folder": q, "project": doc, "briefs": briefs}


def _choose_from_old(p: Path, old: dict) -> dict:
    """The old project's chosen subdivision as S1. Its apartment briefs are the ones the current studio derived at its
    choice (`stc.serve.studio.briefs.apartment_briefs`, the same function `subdivision_choose` uses); the old project
    keeps no export of the choice, which only her browser code can rebuild."""
    sub = old["project"]["subdivision"]
    apts = old["project"].get("apartments") or apartments_of(sub)
    missing = [a["id"] for a in apts if a["id"] not in old["briefs"]]
    if missing:
        raise ProjectError(f"the old project has no brief for {', '.join(missing[:6])}; save it in the current studio first")
    return _write_subdivision(p, sub, apts, old["briefs"], unassigned=[])


def set_building(p, building, version=None) -> dict:
    """Save the building inputs into `version` (default: the building in use). A fixed version is refused (AP18): a
    change of a fixed building goes into a new version (`building_new`). The version saved becomes the building in use;
    the subdivision in use stays only when it lies on it (H300: a change of the building empties the steps after it)."""
    from . import chat as CH
    if not isinstance(building, dict):
        raise ProjectError("building must be the building inputs (an object)")
    if CH.busy(p):
        raise ProjectError("the orchestrator is answering; the building waits until it has answered (or stop it)")
    with LOCK:
        doc = load(p)
        if version is None:
            version = in_use(doc)["building"]
            if fixed(doc, version):
                raise ProjectError("the building is fixed once a subdivision is chosen (AP18); go back to the building "
                                   "step to start a new version of it")
        _version(doc, version)
        if fixed(doc, version):
            raise ProjectError(f"building {version} is fixed: a subdivision was chosen on it (AP18); go back to the "
                               f"building step to start a new version of it")
        vs = [dict(v, building=building) if v["id"] == version else v for v in versions(doc)]
        u = in_use(doc)
        doc = save(p, _with_versions(_use(doc, version, u["subdivision"] if u["building"] == version else None), vs))
    return {"saved": True, "updated": doc["updated"], "version": version}


def building_new(p, frm=None, building=None) -> dict:
    """The next version of the building, a copy of version `frm` (default: the building in use) or, when given, the
    changed `building`; refused while the building in use is not fixed (change that one instead). It becomes the
    building in use, with no subdivision in use (`in_use`)."""
    from . import chat as CH
    if building is not None and not isinstance(building, dict):
        raise ProjectError("building must be the building inputs (an object)")
    if CH.busy(p):
        raise ProjectError("the orchestrator is answering; the building waits until it has answered (or stop it)")
    with LOCK:
        doc = load(p)
        d = draft(doc)
        # H300: refused while the building in use is not fixed (change it instead); a version not fixed that is not in
        # use (the user went back to a subdivision of an older one) stays as it is, and the change starts another
        if d is not None and in_use(doc)["building"] == d["id"]:
            raise ProjectError(f"building {d['id']} is not fixed yet: change it instead of starting another version")
        src = _version(doc, frm if frm is not None else current_version(doc))
        vs = versions(doc)
        vid = f"B{1 + max(int(v['id'][1:]) for v in vs)}"
        inputs = building if building is not None else src.get("building")
        v = {"id": vid, "created": now(), "from": src["id"], "building": json.loads(json.dumps(inputs))}
        doc = save(p, _with_versions(_use(doc, vid, None), vs + [v]))   # H300: the steps after the building empty
    return {"version": vid, "from": src["id"], "updated": doc["updated"], "buildings": version_list(doc)}


# ------------------------------------------------- IN94 (H328, package A): a change of the supports keeps the design --
#
# A change of the building inputs in which only the supports differ (their points, and the supports' parameters
# `params.supports`) leaves every apartment's brief as it was: a support is part of no brief (`outline_key`). So it
# writes the next version of the building and, on it, a subdivision derived from the one in use with the same floors,
# briefs, `state.json` (the interiors in use and their histories), the editor's drafts and the windows of the version
# (copied to the new one), and `export.json` with the new supports; nothing is emptied. The new subdivision names the one
# it came from (`from`, so the designs, comments and sketches of that one show in it, `lineage`) and `supports_of` (it
# was made by a change of the supports, not by a walls save); the new version names it (`edit: {kind: "supports", sub}`).
# Edits in a row merge: while the version in use is one made so and its subdivision is still the one in use, the next
# change of the supports is written into both in place. Inputs equal to those of an existing version (support ids and
# the record of what was adjusted by hand left out, `inputs_key`) go back to it, with its subdivision of the same floors
# and the same designs in use. Any other change (the outline, the cores, the programme, a new building) is today's
# `building_new`: the next version with the steps after it empty (H300), until packages B and C of H327.

SUPPORT_PARAMS = "supports"


def _plain(b) -> dict:
    return json.loads(json.dumps(b)) if isinstance(b, dict) else {}


def without_supports(b) -> dict:
    """The building inputs without the supports: no `supportPoints`, no `params.supports`."""
    d = _plain(b)
    d.pop("supportPoints", None)
    if isinstance(d.get("params"), dict):
        d["params"] = {k: v for k, v in d["params"].items() if k != SUPPORT_PARAMS}
    return d


def supports_only(a, b) -> bool:
    """Whether building inputs `b` differ from `a` in the supports only (and differ at all)."""
    if not isinstance(a, dict) or not isinstance(b, dict):
        return False
    ka = json.dumps(without_supports(a), sort_keys=True)
    kb = json.dumps(without_supports(b), sort_keys=True)
    return ka == kb and inputs_key(a) != inputs_key(b)


def inputs_key(b) -> str:
    """The building inputs as compared for "equal to an existing version": the support points as their places (rounded
    to the millimetre, sorted; ids and `by` left out), the shapes without the record of hand adjustments (`by`,
    `cornersBy`)."""
    d = _plain(b)
    pts = [(round(float(q.get("x", 0)), 3) + 0.0, round(float(q.get("y", 0)), 3) + 0.0)
           for q in d.get("supportPoints") or [] if isinstance(q, dict)]
    d["supportPoints"] = sorted(pts)
    d["shapes"] = [{k: v for k, v in s.items() if k not in ("by", "cornersBy")} if isinstance(s, dict) else s
                   for s in d.get("shapes") or []]
    return hashlib.sha256(json.dumps(d, sort_keys=True).encode("utf-8")).hexdigest()


def _sub_ref(doc: dict, sid: str | None) -> dict | None:
    return next((s for s in doc.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)


def _equal_version(p: Path, doc: dict, building: dict, vid_now: str, sid_now: str | None) -> tuple[str, str] | None:
    """(version, subdivision) of an existing version other than `vid_now` whose inputs equal `building`, with a
    subdivision of the same floors and the same designs in use as `sid_now`; the one `sid_now` came from first, else
    the newest. None when there is none (or no subdivision is in use)."""
    if not sid_now:
        return None
    key = inputs_key(building)
    try:
        floors = _floors_key(subdivision(p, sid_now))
    except ProjectError:
        return None
    acc = accepted_of(p, sid_now)
    lin = lineage(p, sid_now, doc)
    found = []
    for v in versions(doc):
        if v["id"] == vid_now or inputs_key(v.get("building")) != key:
            continue
        for s in doc.get("subdivisions") or []:
            if version_of(s) != v["id"]:
                continue
            try:
                same = _floors_key(subdivision(p, s["id"])) == floors and accepted_of(p, s["id"]) == acc
            except ProjectError:
                same = False
            if same:
                found.append((v["id"], s["id"]))
    if not found:
        return None
    return next((x for x in found if x[1] in lin), found[-1])


def _with_new_supports(export: dict, building: dict) -> dict:
    """Her export with the building's support points replaced (what the structure run reads, channel 16)."""
    out = _plain(export)
    pts = [{"id": q.get("id"), "x": q.get("x"), "y": q.get("y")} for q in building.get("supportPoints") or [] if isinstance(q, dict)]
    if isinstance(out.get("building"), dict):
        out["building"]["supportPoints"] = pts
    return out


def _derive_for_supports(p: Path, doc: dict, v_now: dict, sid: str, building: dict) -> tuple[dict, str, str]:
    """Write the next version (inputs `building`) and on it the subdivision derived from `sid` (see above). Returns
    (project document to save, new version, new subdivision). Called under LOCK."""
    import shutil
    vs = versions(doc)
    vid = f"B{1 + max(int(v['id'][1:]) for v in vs)}"
    n = 1 + max([int(s["id"][1:]) for s in doc.get("subdivisions") or []] + [0])
    new = f"S{n}"
    src, dst = subdivision_dir(p, sid), subdivision_dir(p, new)
    if dst.exists():
        raise ProjectError(f"{shown_folder(dst)} exists already; the project file and the folder disagree")
    sub = subdivision(p, sid)
    keep = list(sub.get("apartments") or [])
    for a in keep:
        b = read_json(apartment_dir(p, sid, a["id"]) / "brief.json")
        if b is not None:
            write_json(apartment_dir(p, new, a["id"]) / "brief.json", dict(b, id=f"{new}-{a['id']}"))
    exp = read_json(src / EXPORT_FILE)
    if isinstance(exp, dict):
        write_json(dst / EXPORT_FILE, _with_new_supports(exp, building))
    st = read_json(src / STATE_FILE)
    if st is not None:
        write_json(dst / STATE_FILE, st)
    if (src / "drafts").is_dir():
        shutil.copytree(src / "drafts", dst / "drafts")
    # the fill's runs (the step bar's "Apartments made" and the fill's numbers read them): the same apartments
    if (src / "fill").is_dir():
        shutil.copytree(src / "fill", dst / "fill")
    wsrc = Path(p) / "windows" / f"{v_now['id']}.json"
    w = read_json(wsrc)
    if isinstance(w, dict):
        write_json(Path(p) / "windows" / f"{vid}.json", dict(w, building=vid))
    chosen = now()
    base = sub.get("chosen_supports")
    if not isinstance(base, list):
        base = [{"id": q.get("id"), "x": q.get("x"), "y": q.get("y")} for q in (v_now.get("building") or {}).get("supportPoints") or []
                if isinstance(q, dict)]
    write_json(dst / SUBDIVISION_FILE, dict(sub, id=new, chosen=chosen, building=vid, chosen_supports=base,
                                            supports_of=sid, **{"from": sid}))
    ref = _sub_ref(doc, sid) or {}
    subs = list(doc.get("subdivisions") or []) + [{"id": new, "key": ref.get("key") or sub.get("key"), "chosen": chosen,
                                                   "apartments": len(keep), "building": vid, "from": sid, "supports_of": sid}]
    v = {"id": vid, "created": chosen, "from": v_now["id"], "building": _plain(building), "edit": {"kind": "supports", "sub": new}}
    return _with_versions(_use(dict(doc, subdivisions=subs), vid, new), vs + [v]), vid, new


def _rerun_structure(p: Path, sid: str, frm: str | None) -> dict:
    """The structure found again on `sid` when Walls was made (a structure run of `sid` or of `frm`, the subdivision it
    came from): {run} or {error}; {} when Walls was not made."""
    from . import structure as STR
    try:
        made = bool(STR.run_ids(p, sid)) or bool(frm and STR.run_ids(p, frm))
    except Exception:   # noqa: BLE001
        made = False
    if not made:
        return {}
    try:
        return STR.start(p, sid)
    except Exception as e:   # noqa: BLE001  (the change is saved; the run is reported, Walls can run it again)
        return {"error": str(e)}


def building_edit(p, frm=None, building=None) -> dict:
    """A change of the building in use made after it was fixed (IN94, H328 package A; see above): a change of the supports
    keeps the design (`kept` True: a new version with a derived subdivision, or written in place into the one a change of
    the supports made, `merged`); inputs equal to an existing version go back to it (`returned`); any other change is
    `building_new`. Answers {version, from, subdivision, kept, merged, returned, structure, buildings, subdivisions}."""
    from . import chat as CH
    if not isinstance(building, dict):
        raise ProjectError("building must be the building inputs (an object)")
    if CH.busy(p):
        raise ProjectError("the orchestrator is answering; the building waits until it has answered (or stop it)")
    p = Path(p)
    out = None
    with LOCK:
        doc = load(p)
        u = in_use(doc)
        v_now = _version(doc, u["building"])
        sid = u["subdivision"]
        if sid and inputs_key(v_now.get("building")) == inputs_key(building):
            out = {"version": v_now["id"], "from": v_now.get("from"), "subdivision": sid, "kept": True, "merged": False,
                   "returned": False, "unchanged": True}
        elif sid and (back := _equal_version(p, doc, building, v_now["id"], sid)):
            doc = save(p, _use(doc, back[0], back[1]))
            out = {"version": back[0], "from": _version(doc, back[0]).get("from"), "subdivision": back[1], "kept": True,
                   "merged": False, "returned": True}
        elif sid and supports_only(v_now.get("building"), building):
            ed = v_now.get("edit") if isinstance(v_now.get("edit"), dict) else {}
            if ed.get("kind") == "supports" and ed.get("sub") == sid:
                vs = [dict(v, building=_plain(building)) if v["id"] == v_now["id"] else v for v in versions(doc)]
                exp = read_json(subdivision_dir(p, sid) / EXPORT_FILE)
                if isinstance(exp, dict):
                    write_json(subdivision_dir(p, sid) / EXPORT_FILE, _with_new_supports(exp, building))
                doc = save(p, _with_versions(doc, vs))
                out = {"version": v_now["id"], "from": v_now.get("from"), "subdivision": sid, "kept": True, "merged": True,
                       "returned": False, "came": (_sub_ref(doc, sid) or {}).get("from")}
            else:
                d2, vid, new = _derive_for_supports(p, doc, v_now, sid, building)
                doc = save(p, d2)
                out = {"version": vid, "from": v_now["id"], "subdivision": new, "kept": True, "merged": False,
                       "returned": False, "came": sid}
    if out is None:
        r = building_new(p, frm, building)
        doc = load(p)
        return dict(r, subdivision=None, kept=False, merged=False, returned=False, structure={},
                    subdivisions=_sub_list(p, doc))
    structure = {} if out.get("returned") or out.get("unchanged") else _rerun_structure(p, out["subdivision"], out.get("came"))
    out.pop("came", None)
    doc = load(p)
    return dict(out, structure=structure, updated=doc["updated"], buildings=version_list(doc), subdivisions=_sub_list(p, doc),
                doc=subdivision(p, out["subdivision"]))


def _sub_list(p, doc: dict) -> list[dict]:
    """The subdivisions as `open_project` lists them."""
    return [{"id": s["id"], "key": s.get("key"), "apartments": s.get("apartments"), "chosen": s.get("chosen"),
             "accepted": accepted_count(p, s["id"]), "building": version_of(s), "from": s.get("from"),
             "export": (subdivision_dir(p, s["id"]) / EXPORT_FILE).is_file(),
             "by": _edited_by(p, s["id"]) if s.get("from") and not s.get("supports_of") else None,
             **({"supports_of": s["supports_of"]} if s.get("supports_of") else {})}
            for s in doc.get("subdivisions") or []]


def apartments_of(sub: dict, ids: dict | None = None) -> list[dict]:
    """The apartments of a chosen subdivision, as the page lists them (`studio/src/building/subdivision.ts`
    `apartmentsOf`): id `F<storey>-<nn>` in the order of the units on each floor, unless `ids` maps "<floor>/<unit id>"."""
    out = []
    for fl in sub.get("floors") or []:
        for i, u in enumerate(fl.get("units") or []):
            aid = (ids or {}).get(f"{fl['floor']}/{u['id']}") or f"F{fl['floor'] + 1}-{i + 1:02d}"
            if not APT_RE.match(str(aid)):
                raise ProjectError(f"bad apartment id {aid!r}")
            out.append({"id": aid, "floor": fl["floor"], "unitId": u["id"], "typeName": u.get("typeName"),
                        "area": u.get("area"), "plannedAs": u.get("plannedAs")})
    return out


def _choice_version(doc: dict, version) -> str:
    """The building version a subdivision is chosen on: `version` as the page names it, else the building in use."""
    if version is None:
        version = current_version(doc)
    return _version(doc, version)["id"]


def _write_subdivision(p: Path, sub: dict, apts: list, briefs: dict, unassigned: list, version=None, export=None) -> dict:
    with LOCK:
        doc = load(p)
        vid = _choice_version(doc, version)
        same = next((s for s in doc.get("subdivisions") or []
                     if version_of(s) == vid and s.get("key") == sub.get("key")
                     and _floors_key(subdivision(p, s["id"])) == _floors_key(sub)), None)
        if same is not None:   # the same subdivision of the same building chosen again: it becomes current
            if export is not None and not (subdivision_dir(p, same["id"]) / EXPORT_FILE).is_file():
                write_json(subdivision_dir(p, same["id"]) / EXPORT_FILE, export)   # chosen before step 2: its export now
            save(p, _use(doc, vid, same["id"]))
            return {"id": same["id"], "apartments": apartments(p, same["id"]), "again": True, "building": vid}
        n = 1 + max([int(s["id"][1:]) for s in doc.get("subdivisions") or []] + [0])
        sid = f"S{n}"
        sd = subdivision_dir(p, sid)
        if sd.exists():
            raise ProjectError(f"{shown_folder(sd)} exists already; the project file and the folder disagree")
        keep = [a for a in apts if a["id"] in briefs]
        for a in keep:
            b = dict(briefs[a["id"]], id=f"{sid}-{a['id']}", project=doc["id"])
            b.pop("message", None)
            write_json(apartment_dir(p, sid, a["id"]) / "brief.json", b)
        chosen = now()
        if export is not None:
            write_json(sd / EXPORT_FILE, export)
        write_json(sd / SUBDIVISION_FILE, dict(sub, id=sid, apartments=keep, unassigned=unassigned, chosen=chosen,
                                                building=vid, **{"from": None}))
        subs = list(doc.get("subdivisions") or []) + [{"id": sid, "key": sub.get("key"), "chosen": chosen,
                                                       "apartments": len(keep), "building": vid}]
        doc = _use(dict(doc, subdivisions=subs), vid, sid)
        save(p, _with_versions(doc, versions(doc)))
    return {"id": sid, "apartments": keep, "again": False, "building": vid}


def _floors_key(sub: dict) -> str:
    return hashlib.sha256(json.dumps(sub.get("floors"), sort_keys=True).encode("utf-8")).hexdigest()


def choose(p, sub, doc, ids=None, version=None) -> dict:
    """Choose a subdivision: `sub` the page's chosen subdivision (`ChosenSubdivision`), `doc` her app export of it
    (one option), `ids` the id map "<floor>/<unit id>" -> apartment id, `version` the building version it was generated
    on (default `_choice_version`). Derives every apartment's brief (`stc.serve.studio.briefs.apartment_briefs`), writes
    `subdivisions/S<n>/`, makes it current and fixes its building version."""
    from stc.floorplan.apartment_briefs import apartment_briefs
    if not isinstance(sub, dict) or not isinstance(sub.get("floors"), list) or not sub.get("key"):
        raise ProjectError("subdivision must be the chosen subdivision (key, floors with units)")
    if not isinstance(doc, dict):
        raise ProjectError("doc must be the app export of the chosen subdivision")
    if ids is not None and not isinstance(ids, dict):
        raise ProjectError("ids must map '<floor>/<unit id>' to an apartment id")
    apts = apartments_of(sub, ids or None)
    idmap = {f"{a['floor']}/{a['unitId']}": a["id"] for a in apts}
    proj = load(p)
    if version is not None:
        _version(proj, version)
    r = apartment_briefs(doc, idmap, proj["id"])
    unassigned = [a["id"] for a in apts if a["id"] not in r["briefs"]]
    export = dict(doc, options=[dict(doc["options"][0], floors=sub["floors"])], plans=[], current=None)
    return _write_subdivision(Path(p), sub, apts, r["briefs"], unassigned, version, export)


def _on_entrance_wall(brief: dict) -> bool:
    """Every side of the brief's default entrance lies on its entrance wall (the stretches, in grid units)."""
    ents = brief.get("default_entrance") or []
    walls = brief.get("entrance_wall") or []
    if not ents or not walls:
        return False
    for mx, my in ents:
        if not any((abs(my - w["line"]) < 1e-6 and w["from"] - 1e-6 <= mx <= w["to"] + 1e-6) if w.get("side") in ("S", "N")
                   else (abs(mx - w["line"]) < 1e-6 and w["from"] - 1e-6 <= my <= w["to"] + 1e-6) for w in walls):
            return False
    return True


def _edit_words(changed: list, retyped: list, entrances: list, not_fitting: list, carried=(), why=None) -> str:
    bits = []
    if changed:
        bits.append(f"{', '.join(changed)} changed {'its outline' if len(changed) == 1 else 'their outlines'}")
    if retyped:
        bits.append(", ".join(f"{a} is now a {t}" for a, t in retyped))
    if entrances:
        bits.append(f"the entrance of {', '.join(entrances)} moved")
    if carried:
        bits.append(f"the design{'s' if len(carried) > 1 else ''} of {', '.join(carried)} followed the moved walls (carried as "
                    f"the architect's edit{'s' if len(carried) > 1 else ''}, accepted once measured)")
    if not_fitting:
        bits.append(f"the accepted design{'s' if len(not_fitting) > 1 else ''} of {', '.join(not_fitting)} no longer "
                    f"fit{'s' if len(not_fitting) == 1 else ''} (shown faded; adapt through a job or choose another)")
        bits += [f"{a} not carried: {(why or {})[a]}" for a in not_fitting if (why or {}).get(a)]
    return "; ".join(bits)


def record_carry(p, sid: str, carried: list, not_carried: list) -> dict:
    """After a walls save with `carry` (`subedit.carry_designs`, EDITOR.md 2.8): the apartments whose design was carried
    into `sid` leave `edited.not_fitting` of its subdivision.json, `edited` gains `carried` [{apartment, design}] and
    `not_carried` [{apartment, why}], and its words (read by the orchestrator's events and project.md) name both, an
    apartment still not fitting with the reason it was not carried. Returns the corrected `edited`."""
    with LOCK:
        f = subdivision_dir(p, sid) / SUBDIVISION_FILE
        sub = read_json(f)
        if not isinstance(sub, dict) or not isinstance(sub.get("edited"), dict):
            raise ProjectError(f"{sid} is no subdivision the architect edited")
        ed = dict(sub["edited"])
        done = [x["apartment"] for x in carried]
        why = {x["apartment"]: x["why"] for x in not_carried}
        ed["not_fitting"] = [a for a in ed.get("not_fitting") or [] if a not in done]
        ed["carried"] = [{"apartment": x["apartment"], "design": x["design"]} for x in carried]
        ed["not_carried"] = [{"apartment": x["apartment"], "why": x["why"]} for x in not_carried]
        retyped = [(x["apartment"], x["type"]) for x in ed.get("retyped") or []]
        ed["words"] = _edit_words(ed.get("outline_changed") or [], retyped, ed.get("entrances_moved") or [], ed["not_fitting"], done, why)
        write_json(f, dict(sub, edited=ed))
    return ed


def save_edited(p, frm: str, r: dict, ops: list, by: dict | None = None, keep_designs: bool = True) -> dict:
    """Save the architect's walls edit of subdivision `frm` (`r` = `subedit.apply(...)` without problems) as a new subdivision
    (STEP2.md section 3): every apartment's brief derived again from the edited export with the same apartment ids;
    refused when an apartment of `frm` gets no brief or a changed apartment's entrance is not on its entrance wall.
    Written: `subdivision.json` with `from`, `edits` (the ops) and `edited` (what changed), `export.json`, the briefs,
    `state.json` with the accepted designs and histories of `frm`; the open comments and sketches on apartments whose
    outline changed are archived as outdated (`canvas.outdate_outline`); the new subdivision becomes current. The same
    floors as a subdivision of the same building already has make that one current instead (`again`). The briefs are
    derived by `subedit.derive_briefs` (pure). `by` says who made the edit and is stored as `edited.by`: `{"kind":
    "architect"}` when None, else `{"kind": "job", "job", "option", "agent"}` for walls a job proposed and the architect accepted
    (STEP3.md section 4.4). `keep_designs` False (the outlines moved in the Floor step, H300): `state.json` is not
    copied, so the new subdivision has no interior in use and Apartments and Walls are empty until they are made again.
    Returns `{id, from, key, apartments, changed, outline_changed, retyped, entrances_moved, not_fitting, outdated:
    {comments, sketches}, again, building}`."""
    from . import canvas as CV
    from . import subedit as SE
    p = Path(p)
    if by is None:
        by = {"kind": AR.ARCHITECT}
    elif not isinstance(by, dict) or not isinstance(by.get("kind"), str) or not by["kind"]:
        raise ProjectError('by must say who edited: {"kind": "architect"} or {"kind": "job", "job", "option", "agent"}')
    proj = load(p)
    ref = next((s for s in proj.get("subdivisions") or [] if s.get("id") == frm), None)
    if ref is None:
        raise ProjectError(f"the project has no subdivision {frm!r}")
    apts_from = apartments(p, frm)
    had = [a["id"] for a in apts_from if (apartment_dir(p, frm, a["id"]) / "brief.json").is_file()]
    d = SE.derive_briefs(r["doc"], apts_from, proj["id"], had=had, changed=r["changed"])
    if d["problems"]:
        raise ProjectError(d["problems"][0])
    rows = {a["id"]: a for a in r["apartments"]}
    old_keys = {a: outline_key(apartment_brief(p, frm, a)) for a in had}
    new_keys = d["keys"]
    outline_changed = [a for a in had if old_keys.get(a) != new_keys.get(a)]
    retyped = [(a, rows[a]["type"]) for a in r["changed"] if rows.get(a, {}).get("retyped")]
    entrances = [a for a in r["changed"] if rows.get(a, {}).get("entrance_moved")]
    st_from = read_json(subdivision_dir(p, frm) / STATE_FILE) or {}
    accepted = {a for a, v in (st_from.get("apartments") or {}).items() if isinstance(v, dict) and v.get("accepted")}
    not_fitting = [a for a in outline_changed if a in accepted] if keep_designs else []
    sub_new = r["sub"]
    with LOCK:
        doc = load(p)
        vid = version_of(ref)
        same = next((s for s in doc.get("subdivisions") or []
                     if version_of(s) == vid and _floors_key(subdivision(p, s["id"])) == _floors_key(sub_new)), None)
        if same is not None:
            save(p, _use(doc, vid, same["id"]))
            return {"id": same["id"], "from": same.get("from"), "key": same.get("key"), "apartments": apartments(p, same["id"]),
                    "changed": [], "outline_changed": [], "retyped": [], "entrances_moved": [], "not_fitting": [],
                    "outdated": {"comments": [], "sketches": []}, "again": True, "building": vid}
        n = 1 + max([int(s["id"][1:]) for s in doc.get("subdivisions") or []] + [0])
        sid = f"S{n}"
        sd = subdivision_dir(p, sid)
        if sd.exists():
            raise ProjectError(f"{shown_folder(sd)} exists already; the project file and the folder disagree")
        k = 1 + sum(1 for s in doc.get("subdivisions") or [] if s.get("from") == frm)
        key = f"{ref.get('key')}~{k}"
        keep = [a for a in sub_new.get("apartments") or [] if a["id"] in d["briefs"]]
        for a in keep:
            b = dict(d["briefs"][a["id"]], id=f"{sid}-{a['id']}", project=doc["id"])
            b.pop("message", None)
            write_json(apartment_dir(p, sid, a["id"]) / "brief.json", b)
        chosen = now()
        edited = {"at": chosen, "from": frm, "by": by, "changed": list(r["changed"]), "outline_changed": outline_changed,
                  "retyped": [{"apartment": a, "type": t} for a, t in retyped], "entrances_moved": entrances,
                  "not_fitting": not_fitting, "words": _edit_words(outline_changed, retyped, entrances, not_fitting)}
        write_json(sd / EXPORT_FILE, r["doc"])
        if st_from and keep_designs:
            write_json(sd / STATE_FILE, st_from)   # open point 1: the accepted designs and histories go along
        write_json(sd / SUBDIVISION_FILE, dict(sub_new, id=sid, key=key, apartments=keep, unassigned=[a["id"] for a in apts_from
                                                                                                    if a["id"] not in d["briefs"]],
                                                chosen=chosen, building=vid, edits=list(ops), edited=edited, **{"from": frm}))
        subs = list(doc.get("subdivisions") or []) + [{"id": sid, "key": key, "chosen": chosen, "apartments": len(keep),
                                                       "building": vid, "from": frm}]
        save(p, _with_versions(_use(dict(doc, subdivisions=subs), vid, sid), versions(doc)))
    outdated = CV.outdate_outline(p, sid, outline_changed)
    with_sketch = {c["id"] for c in CV.comments(p) if c.get("sketch")}
    return {"id": sid, "from": frm, "key": key, "apartments": keep, "changed": list(r["changed"]), "outline_changed": outline_changed,
            "retyped": [a for a, _ in retyped], "entrances_moved": entrances, "not_fitting": not_fitting,
            "outdated": {"comments": outdated, "sketches": [c for c in outdated if c in with_sketch]}, "again": False, "building": vid}


def open_subdivision(p, sid) -> dict:
    with LOCK:
        doc = load(p)
        ref = next((s for s in doc.get("subdivisions") or [] if s.get("id") == sid), None)
        if ref is None:
            raise ProjectError(f"the project has no subdivision {sid!r}")
        save(p, _use(doc, version_of(ref), sid))
    return {"current": sid, "building": version_of(ref), "subdivision": subdivision(p, sid)}


def _edited_by(p, sid: str) -> dict | None:
    """`edited.by` of a subdivision made by a walls save (the architect, or a job whose walls they accepted); None for one chosen
    (and `{"kind": "architect"}` for one edited before step 3 recorded it; a record of before 2026-12-20 is read as the
    same, `architect.read_by`)."""
    try:
        sub = read_json(subdivision_dir(p, sid) / SUBDIVISION_FILE) or {}
    except (OSError, ValueError):
        return None
    ed = sub.get("edited")
    if not isinstance(ed, dict):
        return None
    by = ed.get("by")
    return AR.read_by(by) if isinstance(by, dict) else {"kind": AR.ARCHITECT}


def store_export(p, sid, doc) -> dict:
    """`subdivision_export` (STEP3.md section 4.8): store her export `doc` of subdivision `sid` as its `export.json` when
    it has none (a subdivision chosen before step 2), in the form `choose` stores it (its one option's floors those of
    the subdivision). Validated as `subedit.export_of` validates it; refused when it is the export of another
    subdivision (another option of the mix, or other units on a floor). Never overwrites: `{stored: false}` when the
    subdivision has its export already. Returns `{id, stored}`."""
    from . import subedit as SE
    p = Path(p)
    sd = subdivision_dir(p, sid)
    sub = subdivision(p, sid)
    with LOCK:
        if (sd / EXPORT_FILE).is_file():
            return {"id": sid, "stored": False}
        if not isinstance(doc, dict) or doc.get("format") != "apartment-mix-layouts" or not isinstance(doc.get("options"), list) \
                or len(doc["options"]) != 1 or not isinstance(doc["options"][0], dict):
            raise SE.WallsError("doc must be her export of the subdivision with its one option (format apartment-mix-layouts)")
        o = doc["options"][0]
        for k in ("combo", "rank"):
            if sub.get(k) is not None and o.get(k) is not None and sub[k] != o[k]:
                raise ProjectError(f"doc is the export of another subdivision (option {k} {o[k]}), not of {sid} ({k} {sub[k]})")

        def units(floors) -> set:
            return {(fl.get("floor"), u.get("id"), u.get("typeName")) for fl in floors or [] if isinstance(fl, dict)
                    for u in fl.get("units") or [] if isinstance(u, dict)}
        if not isinstance(o.get("floors"), list) or units(o["floors"]) != units(sub.get("floors")):
            raise ProjectError(f"doc is not the export of {sid}: its floors hold other apartments")
        d = SE.export_of(p, sid, doc)       # her export's own checks; its one option's floors those of the subdivision
        write_json(sd / EXPORT_FILE, dict(d, plans=[], current=None))
    return {"id": sid, "stored": True}


def open_project(folder) -> dict:
    p = check_folder(folder)
    doc = load(p)
    from . import desk as DK
    DK.install(p)   # the desk tool names the server's interpreter, which may have moved
    try:            # the brief's files that follow the standard move to its current version, with a notice (IN75)
        from . import standard as SD
        SD.follow(p)
    except Exception:   # noqa: BLE001  (opening must not fail on it; the brief read tries again and shows the error)
        pass
    subs = _sub_list(p, doc)   # the walls edits name who made them (step 3); a change of the supports `supports_of` (IN94)
    try:   # the jobs part may adopt the project's queue (WP2)
        from . import jobs as J
        hook = getattr(J, "on_open", None)
        if callable(hook):
            hook(p)
    except ImportError:
        pass
    from . import start_state as SS
    u = in_use(doc)
    return {"folder": str(p), "project": dict(doc, current=u["subdivision"], building_in_use=u["building"]), "subdivisions": subs,
            "can_start_over": SS.has(p),
            "current": u["subdivision"], "building_in_use": u["building"], "buildings": version_list(doc),
            "subdivision": current_subdivision(p, doc)}


def list_projects() -> dict:
    """The projects of the projects folder by folder name; `start`: a start is kept in it (start_state.py), so the page lists
    it first."""
    from . import start_state as SS
    root = projects_root()
    out = []
    if root.is_dir():
        for d in sorted(root.iterdir()):
            try:
                doc = read_json(d / PROJECT_FILE) if d.is_dir() else None
            except (OSError, ValueError):
                continue
            if not doc or not FM.same(doc.get("format"), FORMAT):
                continue
            if doc.get("started_over"):     # another project follows it (`start_state.start_over`): kept, not listed
                continue
            out.append({"folder": str(d), "name": doc.get("name"), "updated": doc.get("updated"),
                        "subdivisions": len(doc.get("subdivisions") or []), "current": in_use(doc)["subdivision"],
                        **({"start": True} if SS.has(d) else {})})
    return {"root": str(root), "projects": out}


# ------------------------------------------------------------------------------------------------------- routes --

def body_project(body) -> Path:
    """The project folder of a route's body (`folder`), checked."""
    return check_folder((body or {}).get("folder"))


def _info(query, body):
    from . import vendor as V
    from . import PARTS
    man = V.load_manifest() or {}
    try:
        from . import settings as ST
        settings_rev = ST.rev()      # the page reloads the settings when it changes (EXTEND.md 1.4)
    except Exception:   # noqa: BLE001  (info must not fail on the settings)
        settings_rev = None
    return 200, {"vendor": {k: man.get(k) for k in ("repo", "commit", "commit_date", "commit_subject")},
                 "projects_root": str(projects_root()), "built": (dist_dir() / "index.html").is_file(), "parts": dict(PARTS),
                 "settings_rev": settings_rev, "precheck": _precheck_on()}


def _precheck_on() -> bool:
    """Q2 (T032): the pre-check's switch, for the page (`precheck.on`)."""
    from . import precheck as PC
    return PC.on()


def _projects(query, body):
    return 200, list_projects()


def _project_new(query, body):
    body = body or {}
    return 200, new(body.get("name"), body.get("folder") or None, body.get("from_studio") or None)


def _project_open(query, body):
    return 200, open_project((body or {}).get("folder"))


def _project_building(query, body):
    body = body or {}
    return 200, set_building(body_project(body), body.get("building"), body.get("version"))


def _building_new(query, body):
    body = body or {}
    return 200, building_new(body_project(body), body.get("from"), body.get("building"))


def _building_edit(query, body):
    body = body or {}
    return 200, building_edit(body_project(body), body.get("from"), body.get("building"))


def _subdivision_choose(query, body):
    body = body or {}
    p = body_project(body)
    old = current(p)
    r = choose(p, body.get("subdivision"), body.get("doc"), body.get("ids"), body.get("building"))
    came, why = [], None
    if not r["again"]:   # H342: the locked apartments the new floor plan keeps come along with their design and lock
        from . import locks as LK
        try:
            came = LK.carry_locked(p, old, r["id"])
        except Exception as e:   # noqa: BLE001  (the choice stands; the page says what did not come along)
            why = f"the locked apartments did not come along: {e}"
    return 200, {"id": r["id"], "apartments": r["apartments"], "again": r["again"], "current": r["id"],
                 "building": r["building"], "buildings": version_list(load(p)), "carried_locked": came,
                 **({"carry_error": why} if why else {})}


def _subdivision_open(query, body):
    body = body or {}
    return 200, open_subdivision(body_project(body), body.get("id"))


def _subdivision_export(query, body):
    body = body or {}
    return 200, store_export(body_project(body), body.get("id"), body.get("doc"))


ROUTES = {("GET", PREFIX + "info"): _info,
          ("GET", PREFIX + "projects"): _projects,
          ("POST", PREFIX + "project_new"): _project_new,
          ("POST", PREFIX + "project_open"): _project_open,
          ("POST", PREFIX + "project_building"): _project_building,
          ("POST", PREFIX + "building_new"): _building_new,
          ("POST", PREFIX + "building_edit"): _building_edit,
          ("POST", PREFIX + "subdivision_choose"): _subdivision_choose,
          ("POST", PREFIX + "subdivision_open"): _subdivision_open,
          ("POST", PREFIX + "subdivision_export"): _subdivision_export}
