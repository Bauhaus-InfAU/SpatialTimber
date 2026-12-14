"""Furniture sets (T021, decision IN45, handover H204): the furniture library the Furnisher places from, named.

A furniture set is a name, the Furnisher commit it starts from (the pin of `deps.lock.json`), an edit list (piece,
parameter, before, after, the reason in one sentence, and the operation on the library's geometry) and the sha256 of the
resulting library and of the built CLI. The data lives in `src/stc/data/furniture_sets/`:

- `<name>.json`: the set (`format` stc-furniture-set@1): `edits`, `library_sha256`, `cli_sha256`, `built_with`;
- `<name>.furnisher-cli.cjs.gz`: the CLI built with the edited library (gzip, no name, mtime 0), so a machine uses a set
  without node's build step; `tools/furniture_set.py` builds it again from the pinned clone and gives the same bytes.

`pinned` is the set with an empty edit list: the team's clone at the pinned commit, called as before (the vendored E10
`furnish.furnish_one_with_geometry`, `E10_FURNISHER_REPO`); its engine id, versions and rule set ids are today's. Every
other set is called through its own CLI (`furnish_cli`, the same subprocess call as E10's), pinned per set in
`furniture_sets/pins.lock` (`sets.<name>`: `library_sha256`, `dist`; not in `deps.lock.json`, whose sha256 the frozen
briefs record), and carries its name and library hash into
its engine id (`engine`; so the furniture cache of one set is never read for another), the furn2 version, the tools'
stamp and the rule set id (`<base>+<overlay sha256>@<name>`, `stc.floorplan.tools.effective_ruleset`). The archive's
family `furn` (`furn.py`, its version stored in `archive/measures/`) is left as it is: it knows only the pinned set, and a
check under another set with a rule set that does not read the plan's model is refused (`tools.run_measure`).

The set in use: `use(name)` (a context; a pool of threads gets the set at its start, `run_many`), else the process
switch `set_process(name)` (the command lines' `--furniture-set`), else the environment variable `STC_FURNITURE_SET`
(how a design run's agents and tool calls inherit it), else None, which the readers take as the set in force
(`stc.floorplan.tools.FURNITURE_SET`) or, below the tools, `pinned`.

The edits (`apply_edits`) are those of H203's study (`scratch/H203/mkvar.py`, `libgeo.py`): `remap` moves every point
of the selected pieces' variants in the piece's own frame (u along the wall line, v into the room) through a piecewise
linear map of knots (before -> after); `copy_variants` gives the selected pieces the variants of another piece.
"""
from __future__ import annotations

import contextlib
import contextvars
import copy
import gzip
import hashlib
import json
import math
import os
import re
import subprocess
import threading
from pathlib import Path

from ... import config

PINNED = "pinned"
ENV = "STC_FURNITURE_SET"
FORMAT = "stc-furniture-set@1"
LIBRARY_REL = "furnisher-engine/src/library/default/furniture_library.json"


class FurnitureSetError(ValueError):
    """An unknown furniture set, or a set whose files do not match its pins."""


# ---- the set in use --------------------------------------------------------------------------------------------------

_ctx: contextvars.ContextVar = contextvars.ContextVar("furniture_set", default=None)
_process: list = [None]


def set_process(name: str | None) -> None:
    """The set of this process (a command line's `--furniture-set`); None: the set in force."""
    if name is not None:
        check_name(name)
    _process[0] = name


@contextlib.contextmanager
def use(name: str | None):
    """Use the set `name` inside the block (None: no change)."""
    if name is None:
        yield
        return
    check_name(name)
    tok = _ctx.set(name)
    try:
        yield
    finally:
        _ctx.reset(tok)


def current() -> str | None:
    """The set asked for (context, else process switch), or None when nobody asked."""
    return _ctx.get() or _process[0] or os.environ.get(ENV) or None


def effective(name: str | None = None) -> str:
    """`name`, else the set asked for, else `pinned`."""
    n = name or current() or PINNED
    check_name(n)
    return n


# ---- the set data ------------------------------------------------------------------------------------------------------

def data_dir() -> Path:
    return config.package_dir() / "data" / "furniture_sets"


def names() -> list[str]:
    return sorted(p.stem for p in data_dir().glob("*.json"))


_NAMES: dict = {}


def check_name(name: str) -> None:
    # the names kept per folder and its modification time: one stat instead of listing the folder (H209: the judge of
    # stored facts asks this thousands of times); a set added or removed changes the folder's time
    d = data_dir()
    try:
        key = (str(d), d.stat().st_mtime_ns)
    except OSError:
        key = None
    known = _NAMES.get(key) if key else None
    if known is None:
        known = frozenset(names())
        if key:
            _NAMES.clear()
            _NAMES[key] = known
    if name in known:
        return
    if name not in names():
        raise FurnitureSetError(f"unknown furniture set {name!r}; known: {', '.join(names())}")


_DOCS: dict = {}


def load(name: str) -> dict:
    """The set's JSON (`<name>.json`)."""
    check_name(name)
    if name not in _DOCS:
        doc = json.loads((data_dir() / f"{name}.json").read_text(encoding="utf-8"))
        if doc.get("format") != FORMAT or doc.get("name") != name:
            raise FurnitureSetError(f"furniture set file {name}.json: not {FORMAT} or another name")
        _DOCS[name] = doc
    return copy.deepcopy(_DOCS[name])


def reads_verdict(name: str | None) -> bool:
    """True for a set whose Furnisher answers carry its own verdict (`"answer": "apartment"` in the set file; H212,
    IN50): the Composer reads the apartment's score, "every room furnished" and each room's `furnished` from the answer
    (`furn2.furnisher_report`) and computes nothing. False for pinned, furnisher-8130eaf and the study sets."""
    if not name or name == PINNED:
        return False
    return load(name).get("answer") == "apartment"


PINS = "pins.lock"


def lock_pins(name: str) -> dict | None:
    """The set's pin in `furniture_sets/pins.lock` (`sets.<name>`: `library_sha256`, `dist`), None when missing. Not in
    `deps.lock.json`, whose sha256 the frozen briefs record (a change there would touch the frozen releases)."""
    p = data_dir() / PINS
    if not p.is_file():
        return None
    return (json.loads(p.read_text(encoding="utf-8")).get("sets") or {}).get(name)


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


_cli_lock = threading.Lock()


def checkout_env(name: str) -> str:
    """The environment variable that names the Furnisher checkout of a checkout set (`STC_FURNISHER_<NAME>`)."""
    return "STC_FURNISHER_" + re.sub(r"[^A-Z0-9]", "_", name.upper())


def cli_path(name: str, cli_rel: str) -> tuple[Path, str]:
    """(the set's CLI on this machine, its sha256), checked against the set file and its pin (`lock_pins`).

    Two kinds of set (IN46): a library set (edits on the pinned commit's library, `<name>.furnisher-cli.cjs.gz` unpacked
    into `scratch/furniture_sets/<name>-<sha 12>/`), or a checkout set (`"kind": "checkout"`: a Furnisher commit, an empty
    edit list, its CLI built in a checkout of that commit). A checkout set reads nothing outside the repo unless the
    environment names it (H209): the checkout named by `checkout_env(name)` when that variable is set (the CLI used where
    it is, after its sha256 is checked; another CLI there is an error), else the hub's engine copy of the set
    (`config.engine_furnisher_cli`, `engines/furnisher`, rebuild R3; sha256 checked the same way), else its gzip copy
    `<name>.furnisher-cli.cjs.gz` (the same bytes, the same pin). A `checkout` field in the set file (a folder on the machine where the set was made)
    is never read."""
    if name == PINNED:
        raise FurnitureSetError("the pinned set is the clone's own CLI (furn.engine)")
    doc = load(name)
    pin = lock_pins(name)
    if not pin:
        raise FurnitureSetError(f"furniture set {name}: no pin in furniture_sets/{PINS}")
    want = pin["dist"][cli_rel]
    if want != doc["cli_sha256"] or pin.get("library_sha256") != doc.get("library_sha256"):
        raise FurnitureSetError(f"furniture set {name}: {name}.json and {PINS} disagree on its hashes")
    if doc.get("kind") == "checkout":
        if doc.get("edits"):
            raise FurnitureSetError(f"furniture set {name}: a checkout set has no edit list")
        repo = os.environ.get(checkout_env(name)) or None
        hub_cli = None if repo else config.engine_furnisher_cli(name)
        if hub_cli is not None:
            got = sha256_bytes(hub_cli.read_bytes())
            if got != want:
                raise FurnitureSetError(f"furniture set {name}: the hub's engine copy {hub_cli} has sha256 {got}, the pin is {want}")
            return hub_cli, want
        gz_ok = (data_dir() / f"{name}.furnisher-cli.cjs.gz").is_file()
        if not repo and not gz_ok:
            raise FurnitureSetError(f"furniture set {name}: set {checkout_env(name)} to the Furnisher checkout at {doc['source']['commit'][:7]} "
                                    f"(the repo holds no {name}.furnisher-cli.cjs.gz)")
        if repo:
            cli = Path(repo) / cli_rel
            if not cli.is_file():
                raise FurnitureSetError(f"furniture set {name}: no built CLI at {cli}")
            got = sha256_bytes(cli.read_bytes())
            if got != want:
                raise FurnitureSetError(f"furniture set {name}: the CLI {cli} has sha256 {got}, the pin is {want}")
            return cli, want
    out = config.scratch_dir() / "furniture_sets" / f"{name}-{want[:12]}" / "furnisher-cli.cjs"
    with _cli_lock:
        if not (out.is_file() and sha256_bytes(out.read_bytes()) == want):
            gz = data_dir() / f"{name}.furnisher-cli.cjs.gz"
            if not gz.is_file():
                raise FurnitureSetError(f"furniture set {name}: {gz.name} is missing (tools/furniture_set.py builds it)")
            raw = gzip.decompress(gz.read_bytes())
            if sha256_bytes(raw) != want:
                raise FurnitureSetError(f"furniture set {name}: the CLI in {gz.name} has sha256 {sha256_bytes(raw)}, the pin is {want}")
            out.parent.mkdir(parents=True, exist_ok=True)
            tmp = out.with_name(f"{out.name}.{os.getpid()}.{threading.get_ident()}.tmp")
            tmp.write_bytes(raw)
            os.replace(tmp, out)
    return out, want


def furnish_cli(cli: Path | str, request: dict) -> dict:
    """One request through a set's CLI: E10's `furnish.furnish_one_with_geometry` with another CLI path (same keys,
    same subprocess call, same error form). H349: a request's `selections` and `selectionMode` (the ranks of the
    placements per room and step, the Furnisher's own input) are passed on; a request without them is sent as before."""
    req = {k: v for k, v in request.items() if k in ("rooms", "doors", "aptType", "selections", "selectionMode")}
    p = subprocess.run(["node", str(cli)], input=json.dumps(req), capture_output=True, text=True)
    try:
        return json.loads(p.stdout)
    except json.JSONDecodeError:
        return {"error": p.stdout[-300:] + p.stderr[-300:]}


# ---- the edits (H203's libgeo and mkvar, as data) ------------------------------------------------------------------------

def _frame(v):
    lp = v["linePlacement"]["points"]
    o = lp[0]
    x = (lp[1][0] - o[0], lp[1][1] - o[1])
    L = math.hypot(*x)
    x = (x[0] / L, x[1] / L)
    bb = v["bboxBig"]["points"]
    c = (sum(p[0] for p in bb) / len(bb) - o[0], sum(p[1] for p in bb) / len(bb) - o[1])
    y = (-x[1], x[0])
    if y[0] * c[0] + y[1] * c[1] < 0:
        y = (-y[0], -y[1])
    return o, x, y


def _to_uv(p, f):
    o, x, y = f
    d = (p[0] - o[0], p[1] - o[1])
    return (d[0] * x[0] + d[1] * x[1], d[0] * y[0] + d[1] * y[1])


def _from_uv(q, f):
    o, x, y = f
    return [round(o[0] + q[0] * x[0] + q[1] * y[0], 6), round(o[1] + q[0] * x[1] + q[1] * y[1], 6)]


def _pw(knots_old, knots_new):
    """Piecewise linear map through the knots (extrapolated linearly at the ends)."""
    ko, kn = list(knots_old), list(knots_new)

    def f(t):
        for i in range(len(ko) - 1):
            if t <= ko[i + 1] + 1e-9 or i == len(ko) - 2:
                a, b, A, B = ko[i], ko[i + 1], kn[i], kn[i + 1]
                return A + (t - a) * (B - A) / (b - a) if b != a else A
        return t
    return f


def _ident(t):
    return t


def _remap(v, fu, fv):
    f = _frame(v)
    v = copy.deepcopy(v)

    def m(p):
        u, w = _to_uv(p, f)
        return _from_uv((fu(u), fv(w)), f)
    v["linePlacement"]["points"] = [m(p) for p in v["linePlacement"]["points"]]
    for k in ("bboxSmall", "bboxBig"):
        v[k]["points"] = [m(p) for p in v[k]["points"]]
        xs = [p[0] for p in v[k]["points"]]
        v[k]["width"] = round(max(xs) - min(xs), 6) if v[k].get("rotation", 0) % 180 == 0 else v[k]["width"]
    for g in v["geometry"]:
        g["points"] = [m(p) for p in g["points"]]
    return v


def _entries(lib, sel):
    apt = sel.get("apartment_types")
    return [e for e in lib["furniture"] if (apt is None or e["apartmentType"] in apt)
            and (sel.get("category") is None or e["category"] == sel["category"])
            and (sel.get("furniture") is None or e["furnitureName"] == sel["furniture"])]


def apply_edit(lib: dict, ed: dict) -> dict:
    """One edit of a set's list on the library `lib` (changed in place and returned)."""
    sel = ed["select"]
    es = _entries(lib, sel)
    if ed["op"] == "remap":
        fu = _pw(*ed["u"]) if ed.get("u") else _ident
        fv = _pw(*ed["v"]) if ed.get("v") else _ident
        vis = sel.get("variants")
        n = 0
        for e in es:
            vs = e["pieces"][0]["variants"]
            for i, v in enumerate(vs):
                if vis is None or i in vis:
                    vs[i] = _remap(v, fu, fv)
                    n += 1
        if not n:
            raise FurnitureSetError(f"edit {ed['id']}: selects no variant")
        return lib
    if ed["op"] == "copy_variants":
        src = _entries(lib, ed["from"])
        if not src or not es:
            raise FurnitureSetError(f"edit {ed['id']}: selects no piece")
        for e in es:
            e["pieces"][0]["variants"] = json.loads(json.dumps(src[0]["pieces"][0]["variants"]))
        return lib
    raise FurnitureSetError(f"edit {ed.get('id')}: unknown op {ed.get('op')!r}")


def apply_edits(lib: dict, edits: list[dict]) -> dict:
    lib = copy.deepcopy(lib)
    for ed in edits:
        lib = apply_edit(lib, ed)
    return lib


def library_bytes(base_bytes: bytes, edits: list[dict]) -> bytes:
    """The library file of a set: the pinned library's bytes for an empty edit list, else the edited library written as
    H203 wrote it (`json.dumps(lib, indent=1)`, UTF-8)."""
    if not edits:
        return base_bytes
    lib = apply_edits(json.loads(base_bytes.decode("utf-8")), edits)
    return json.dumps(lib, indent=1).encode("utf-8")


# ---- the engine of a set (furn.py stays as it is: the archive's family furn keeps its version) -------------------------

_engines: dict = {}
_engine_lock = threading.Lock()


def engine(name: str | None = None) -> dict:
    """The Furnisher of the set `name` (default `effective()`). `pinned`: `furn.engine()` itself (today's engine id,
    the clone the vendored E10 config points to). Another set: its own CLI (`cli_path`, checked against its pin), with
    `set`, `library_sha256` and its commit, and an engine id over the dist, node, the wrapper code, the set's name, library
    and commit, so its result cache never meets another set's."""
    from . import furn as FN
    from . import versioning as V
    from ...archive.store import canonical_bytes
    n = effective(name)
    if n == PINNED:
        return FN.engine()
    with _engine_lock:
        if n not in _engines:
            cli, sha = cli_path(n, FN.CLI_REL)
            doc = load(n)
            lib, commit = doc.get("library_sha256"), doc["source"]["commit"]
            lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))
            try:
                node = subprocess.run(["node", "--version"], capture_output=True, text=True, timeout=60).stdout.strip()
            except FileNotFoundError as e:
                raise FN.FurnisherError("node is not on PATH (the Furnisher CLI runs on Node v20.11.0, deps.lock.json)") from e
            wrapper = FN.wrapper_pins()
            eid = hashlib.sha256(canonical_bytes({"dist": {FN.CLI_REL: sha}, "node": node, "wrapper": wrapper, "cache_format": FN.CACHE_FORMAT,
                                                  "furniture_set": n, "library_sha256": lib, "commit": commit})).hexdigest()[:16]
            _engines[n] = {"repo": None, "cli": str(cli), "dist": {FN.CLI_REL: sha}, "commit_pinned": commit, "node": node,
                           "node_pinned": lock["runtime"]["node"], "engine_id": eid, "set": n, "library_sha256": lib}
        return _engines[n]


def furnisher_pins(e: dict) -> dict:
    """The Furnisher part of a measure family's pins: today's for the pinned set; another set adds its name and library."""
    out = {"commit": e["commit_pinned"], "dist": e["dist"], "node": e["node"]}
    if e.get("set"):
        out.update({"set": e["set"], "library_sha256": e["library_sha256"]})
    return out


def furnish_one(req: dict, name: str | None = None) -> dict:
    """The Furnisher's answer to one request: the pinned set through E10's own `furnish_one_with_geometry` (as before),
    another set through its CLI (`furnish_cli`, the same call)."""
    e = engine(name)
    if not e.get("set"):
        from ...core import furnisher_wrapper
        return furnisher_wrapper.furnish_one_with_geometry(req)
    return furnish_cli(e["cli"], req)


def cache_dir(name: str | None = None) -> Path:
    """The result cache of the set: `furn.cache_dir()` for pinned, `scratch/furn_cache/<the set's engine id>` else."""
    from . import furn as FN
    n = effective(name)
    if n == PINNED:
        return FN.cache_dir()
    return config.scratch_dir() / "furn_cache" / engine(n)["engine_id"]


def cache_get(sha: str, name: str | None = None) -> dict | None:
    """`furn.cache_get` in the set's cache."""
    from . import furn as FN
    n = effective(name)
    if n == PINNED:
        return FN.cache_get(sha)
    p = cache_dir(n) / sha[:2] / f"{sha}.json"
    if not p.is_file():
        return None
    try:
        e = json.loads(p.read_bytes())
    except (OSError, ValueError):
        return None
    if e.get("request_sha256") != sha or e.get("cache_format") != FN.CACHE_FORMAT:
        return None
    return e["report"]


def cache_put(sha: str, req: dict, rep: dict, seconds: float, name: str | None = None) -> None:
    """`furn.cache_put` in the set's cache."""
    from . import furn as FN
    from ...archive.store import canonical_bytes
    n = effective(name)
    if n == PINNED:
        return FN.cache_put(sha, req, rep, seconds)
    p = cache_dir(n) / sha[:2] / f"{sha}.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    e = engine(n)
    tmp = p.with_name(f"{p.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_bytes(canonical_bytes({"cache_format": FN.CACHE_FORMAT, "request_sha256": sha, "request": req, "report": rep,
                                     "engine": {k: e[k] for k in ("dist", "node", "engine_id")}, "seconds": round(seconds, 3)}) + b"\n")
    os.replace(tmp, p)
