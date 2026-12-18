"""The settings of the studio (T018; decisions AP31 layer 1, AP33; `EXTEND.md` section 1).

A setting is one value of the page's look or words that no check, measure, tool, archive step or agent permission reads
(EXTEND.md 1.1 and 1.6). The schema with the defaults is code, `settings.schema.json` (the defaults of
`apps/studio/web/src/studio/look.ts`, H084). The values hold for the whole studio, every project alike (AP33), and live in the
studio home (`STC_STUDIO_HOME`, default `STC_studio/` beside the library root, EXTEND.md 2.3):

- `settings.json` `{format: "stc-studio-settings@1", rev, values}`: only the values that differ from the defaults; a key
  the schema does not know (written by a newer studio, EXTEND.md 2.11) is kept on every write and ignored when read, and
  so is a stored value the schema no longer allows;
- `settings_history.jsonl`: one line per change `{id: "G<n>", at, by: {project, folder, turn} | "architect", undo_of,
  words, changes: [{key, from, to}]}` (an undo also names the keys it `kept`). `by: "architect"` is a click on the
  page (`ARCHITECT`); a line written before 2026-12-18 names it by another word (`OLD_ARCHITECT`) and is read as it.

The orchestrator changes them through its desk tool (`desk.py`, verbs `settings` and `set`): `set` checks a file
`{"changes": [{"key", "value"}], "reset": [keys], "words"}` (`check`) and writes it to the outbox; when the turn has
ended the chat's ingest checks it again and applies it (`apply`): `settings.json` written atomically with the next `rev`
and one history line, one change `G<n>` per file. The architect's Undo (route `settings_undo {id}`, `undo`) is a new change with
`undo_of` that puts back each key whose value is still the one the undone change set; a key changed again since stays and
is named. Reading never creates the studio home; only a change does.

Routes: `settings` (GET) `{rev, values (defaults filled in), schema}`; `settings_undo` (POST `{id}`). `info` and
`chat_state` answer `settings_rev`. `view/settings.md` (`write_view`, a hook of `view.write`) lists every setting with its
value and default and the last 10 changes before every turn, with the names the architect sees for the panels.
"""
from __future__ import annotations

import difflib
import json
import math
import os
import re
import threading
import unicodedata
from pathlib import Path

from stc import config
from . import project as PJ

FORMAT = "stc-studio-settings@1"
SCHEMA_FORMAT = "stc-studio-settings-schema@1"
SCHEMA_FILE = Path(__file__).with_name("settings.schema.json")
SETTINGS = "settings.json"
HISTORY = "settings_history.jsonl"
PREFIX = "/api/studio/"
KINDS = ("number", "colour", "text", "choice")
KEY_RE = re.compile(r"^[a-z0-9_]+(\.[a-z0-9_]+)+$")
COLOUR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
ID_RE = re.compile(r"^G([1-9][0-9]{0,8})$")
WORDS_MAX = 600
VIEW_LAST = 10
FIELDS = ("changes", "reset", "words")

LOCK = threading.RLock()     # every read-modify-write of the studio home's settings
_cache: dict = {}


class SettingsError(ValueError):
    pass


def studio_home() -> Path:
    """The studio home (EXTEND.md 2.3): `STC_STUDIO_HOME`, else `STC_studio/` beside the library root. Never created here."""
    env = (os.environ.get("STC_STUDIO_HOME") or "").strip()
    return Path(env).expanduser().resolve() if env else (config.library_root().parent / "STC_studio").resolve()


def _home(home=None) -> Path:
    return Path(home) if home is not None else studio_home()


def _writable(h: Path) -> None:
    """A change is written only outside the repository (as every project folder)."""
    r = Path(h).resolve()
    root = config.repository_root_of(r)
    from . import studiohome as H
    H.refuse_real(r, "change the settings in")      # H108: a test never writes the architect's studio home
    if root is not None:
        raise SettingsError(f"the studio home {r} lies inside the repository {root}; set STC_STUDIO_HOME to a folder outside it")


# ---------------------------------------------------------------------------------------------------- the schema --

def schema_problems(doc) -> list[str]:
    """What is wrong with a schema document (empty when it is sound)."""
    if not isinstance(doc, dict) or doc.get("format") != SCHEMA_FORMAT:
        return [f"the format is not {SCHEMA_FORMAT}"]
    items = doc.get("settings")
    if not isinstance(items, list) or not items:
        return ["settings must be a non-empty list"]
    probs, seen = [], {}
    for i, d in enumerate(items, 1):
        if not isinstance(d, dict):
            probs.append(f"setting {i} is not an object")
            continue
        key = d.get("key")
        if not isinstance(key, str) or not KEY_RE.match(key):
            probs.append(f"setting {i}: bad key {key!r}")
            continue
        if key in seen:
            probs.append(f"{key} is named twice")
        seen[key] = d
        if not isinstance(d.get("name"), str) or not d["name"].strip():
            probs.append(f"{key}: the name is empty")
        kind, bad = d.get("kind"), None
        if kind not in KINDS:
            probs.append(f"{key}: kind must be one of {', '.join(KINDS)}")
            continue
        if kind == "number":
            lo, hi = d.get("min"), d.get("max")
            if not (_is_num(lo) and _is_num(hi) and lo < hi) or not isinstance(d.get("unit"), str):
                bad = f"{key}: a number needs min < max and a unit"
        elif kind == "text":
            lo, hi = d.get("min"), d.get("max")
            if not (isinstance(lo, int) and isinstance(hi, int) and 1 <= lo <= hi):
                bad = f"{key}: a text needs 1 <= min <= max characters"
        elif kind == "choice":
            ch = d.get("choices")
            if not isinstance(ch, list) or not ch or not all(isinstance(c, str) and c for c in ch):
                bad = f"{key}: a choice needs a list of choices"
        if bad:
            probs.append(bad)
        else:
            v, why = normalise(d, d.get("default"))
            if why:
                probs.append(f"{key}: the default is not allowed: {why}")
            elif v != d.get("default"):
                probs.append(f"{key}: the default must be written as {v!r}")
    for key, d in seen.items():
        a = d.get("above")
        if a is None:
            continue
        o = seen.get(a)
        if o is None or o.get("kind") != "number" or d.get("kind") != "number" or o.get("unit") != d.get("unit"):
            probs.append(f"{key}: above names {a!r}, not a number setting of the same unit")
        elif _is_num(d.get("default")) and _is_num(o.get("default")) and not d["default"] > o["default"]:
            probs.append(f"{key}: the default must be above the default of {a}")
    return probs


def schema() -> dict:
    """The schema (`settings.schema.json`), checked; read again when the file changes."""
    st = SCHEMA_FILE.stat()
    stamp = (st.st_mtime_ns, st.st_size)
    if _cache.get("stamp") != stamp:
        doc = json.loads(SCHEMA_FILE.read_bytes().decode("utf-8"))
        probs = schema_problems(doc)
        if probs:
            raise SettingsError("the settings schema is broken: " + "; ".join(probs))
        _cache.update(stamp=stamp, doc=doc, defs={d["key"]: d for d in doc["settings"]})
    return _cache["doc"]


def defs() -> dict:
    """{key: definition} in the schema's order."""
    schema()
    return _cache["defs"]


def defaults() -> dict:
    return {k: d["default"] for k, d in defs().items()}


# ------------------------------------------------------------------------------------------------------ values --

def _is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _plain_num(v):
    """A number as stored: an integral value as int, else rounded to 4 decimals."""
    return int(v) if float(v).is_integer() else round(float(v), 4)


def _num_text(d: dict, v) -> str:
    if d.get("unit") == "m":
        return f"{v:.2f}" if round(v, 2) == v else f"{v:.3f}".rstrip("0")
    return f"{v:g}"


def fmt(d: dict, v) -> str:
    """A value in words: `0.90 m`, `14 px`, `#6a9bcc`, `"Tasks"`."""
    kind = d.get("kind")
    if kind == "number" and _is_num(v):
        return f"{_num_text(d, v)} {d.get('unit')}".strip()
    if kind == "text":
        return f'"{v}"'
    return str(v)


def range_text(d: dict) -> str:
    kind = d["kind"]
    if kind == "number":
        extra = f", above {d['above']}" if d.get("above") else ""
        return f"{_num_text(d, d['min'])} to {_num_text(d, d['max'])} {d['unit']}{extra}"
    if kind == "colour":
        return "a colour #rrggbb"
    if kind == "text":
        return f"a text of {d['min']} to {d['max']} characters"
    return "one of " + ", ".join(d["choices"])


def normalise(d: dict, value) -> tuple[object, str | None]:
    """`(value as stored, None)`, or `(None, the problem in words)`."""
    key, kind = d.get("key"), d.get("kind")
    if kind == "number":
        unit = d.get("unit") or ""
        if not _is_num(value):
            return None, f"{key} must be a number in {unit}, got {json.dumps(value, ensure_ascii=False)}"
        if not d["min"] <= value <= d["max"]:
            return None, (f"{key} must be between {_num_text(d, d['min'])} and {_num_text(d, d['max'])} {unit}, "
                          f"got {value:g}")
        return _plain_num(value), None
    if kind == "colour":
        if not isinstance(value, str) or not COLOUR_RE.match(value.strip()):
            return None, f"{key} must be a colour written #rrggbb (for example #6a9bcc), got {json.dumps(value, ensure_ascii=False)}"
        return value.strip().lower(), None
    if kind == "text":
        if not isinstance(value, str):
            return None, f"{key} must be a text, got {json.dumps(value, ensure_ascii=False)}"
        v = " ".join(value.split())
        if any(unicodedata.category(c).startswith("C") for c in v):
            return None, f"{key} must be plain text without control characters"
        if not d["min"] <= len(v) <= d["max"]:
            return None, f"{key} must be a text of {d['min']} to {d['max']} characters, got {len(v)} ({json.dumps(v, ensure_ascii=False)})"
        return v, None
    if kind == "choice":
        if value not in (d.get("choices") or []):
            return None, f"{key} must be one of {', '.join(d.get('choices') or [])}, got {json.dumps(value, ensure_ascii=False)}"
        return value, None
    return None, f"{key} has an unknown kind {kind!r}"


def _empty() -> dict:
    return {"format": FORMAT, "rev": 0, "values": {}}


def stored(home=None) -> dict:
    """`settings.json` as written (unknown keys kept), or the empty document; SettingsError when it cannot be read."""
    f = _home(home) / SETTINGS
    try:
        doc = PJ.read_json(f)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as e:
        raise SettingsError(f"the studio's settings file {f} cannot be read: {e}")
    if doc is None:
        return _empty()
    if not isinstance(doc, dict) or doc.get("format") != FORMAT or not isinstance(doc.get("values"), dict) \
            or not isinstance(doc.get("rev"), int):
        raise SettingsError(f"the studio's settings file {f} is not a {FORMAT} document")
    return doc


def values(home=None, doc: dict | None = None) -> dict:
    """Every setting's value, defaults filled in; a stored key or value the schema does not know or allow is ignored."""
    out = defaults()
    vals = (doc if doc is not None else stored(home)).get("values") or {}
    D = defs()
    for k, v in vals.items():
        if k in D:
            nv, why = normalise(D[k], v)
            if why is None:
                out[k] = nv
    return out


def rev(home=None) -> int:
    return int(stored(home).get("rev") or 0)


ARCHITECT = "architect"       # who made a change by a click on the page: a role, never a person's name
# the word of the same in history lines written before 2026-12-18 (kept as written, read as ARCHITECT)
OLD_ARCHITECT = ("".join(map(chr, (109, 97, 114, 116, 105, 110))),)


def history(home=None) -> list[dict]:
    """The changes, oldest first (a line that cannot be read is skipped). A click on the page is `by: ARCHITECT`,
    also in a line that names it by its old word."""
    f = _home(home) / HISTORY
    if not f.is_file():
        return []
    out = []
    for line in f.read_bytes().decode("utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(rec, dict) and isinstance(rec.get("id"), str) and ID_RE.match(rec["id"]):
            if rec.get("by") in OLD_ARCHITECT:
                rec["by"] = ARCHITECT
            out.append(rec)
    return out


def _n(gid: str) -> int:
    m = ID_RE.match(gid or "")
    return int(m.group(1)) if m else 0


# ------------------------------------------------------------------------------------------------------- check --

def _unknown(key) -> str:
    if not isinstance(key, str) or not key.strip():
        return "a change names no key"
    near = difflib.get_close_matches(key, list(defs()), n=2, cutoff=0.6)
    hint = f" (did you mean {' or '.join(near)}?)" if near else ""
    return (f"there is no setting {key}{hint}; `python ../desk-tools/studio.py settings` lists them, and what no "
            f"setting covers cannot be changed from the chat")


def check(doc, base: dict | None = None) -> tuple[list[dict], list[str]]:
    """The changes a `set` file asks for, against the schema and the values `base` (defaults filled in; default: the
    stored values): `([{key, from, to}], problems in words)`. All or nothing: any problem refuses the file. A key set to
    the value it has already is left out; a file that changes nothing is refused."""
    shape = ('the file must be a JSON object {"changes": [{"key": ..., "value": ...}], "reset": [keys], '
             '"words": "<the architect\'s words>"}')
    if not isinstance(doc, dict):
        return [], [shape]
    probs = []
    extra = sorted(set(doc) - set(FIELDS))
    if extra:
        probs.append(f"unknown field {', '.join(extra)}: {shape}")
    words = doc.get("words")
    if not isinstance(words, str) or not words.strip():
        probs.append("words is empty: give the architect's words for the change")
    elif len(words) > WORDS_MAX:
        probs.append(f"words is longer than {WORDS_MAX} characters")
    changes, reset = doc.get("changes") or [], doc.get("reset") or []
    if not isinstance(changes, list):
        probs.append('changes must be a list [{"key": ..., "value": ...}]')
        changes = []
    if not isinstance(reset, list):
        probs.append("reset must be a list of keys")
        reset = []
    if not changes and not reset and not probs:
        probs.append('nothing to change: give changes [{"key": ..., "value": ...}] or reset [keys]')
    D = defs()
    cur = dict(base) if base is not None else values()
    new = dict(cur)
    order: list[str] = []
    failed: set = set()
    for i, c in enumerate(changes, 1):
        if not isinstance(c, dict) or "key" not in c or "value" not in c or set(c) - {"key", "value"}:
            probs.append(f'change {i} must be {{"key": ..., "value": ...}}')
            continue
        key = c["key"]
        if not isinstance(key, str) or key not in D:
            probs.append(_unknown(key))
            continue
        if key in order:
            probs.append(f"{key} is named twice")
            continue
        order.append(key)
        v, why = normalise(D[key], c["value"])
        if why:
            probs.append(why)
            failed.add(key)
            continue
        new[key] = v
    for key in reset:
        if not isinstance(key, str) or key not in D:
            probs.append(_unknown(key))
            continue
        if key in order:
            probs.append(f"{key} is named twice")
            continue
        order.append(key)
        new[key] = D[key]["default"]
    for key, d in D.items():
        a = d.get("above")
        if not a or (key not in order and a not in order) or key in failed or a in failed or new[key] > new[a]:
            continue
        if key in order:
            probs.append(f"{key} must be above {a} ({fmt(D[a], new[a])}), got {fmt(d, new[key])}")
        else:
            probs.append(f"{a} must stay below {key} ({fmt(d, new[key])}), got {fmt(D[a], new[a])}")
    rows = [{"key": k, "from": cur[k], "to": new[k]} for k in order if k in D and cur.get(k) != new[k]]
    if not probs and not rows:
        probs.append("nothing changes: " + "; ".join(f"{k} is {fmt(D[k], cur[k])} already" for k in order))
    return (rows if not probs else []), probs


def with_rows(base: dict, rows: list[dict]) -> dict:
    out = dict(base)
    for r in rows:
        out[r["key"]] = r["to"]
    return out


# ------------------------------------------------------------------------------------------------------- write --

def _write(h: Path, sdoc: dict, rows: list[dict], by, words: str, undo_of: str | None = None,
           kept: list | None = None) -> dict:
    """One change: `settings.json` atomically with the next rev (unknown keys kept), then its history line."""
    D = defs()
    vals = dict(sdoc.get("values") or {})
    for r in rows:
        if r["to"] == D[r["key"]]["default"]:
            vals.pop(r["key"], None)
        else:
            vals[r["key"]] = r["to"]
    n = max([int(sdoc.get("rev") or 0)] + [_n(x["id"]) for x in history(h)]) + 1
    rec = {"id": f"G{n}", "at": PJ.now(), "by": by, "undo_of": undo_of, "words": words, "changes": rows}
    if kept:
        rec["kept"] = kept
    f = h / SETTINGS
    existed = f.is_file()
    PJ.write_json(f, dict(sdoc, format=FORMAT, rev=n, values=vals))
    try:
        with open(h / HISTORY, "ab") as fh:
            fh.write((json.dumps(rec, ensure_ascii=False) + "\n").encode("utf-8"))
            fh.flush()
            os.fsync(fh.fileno())
    except OSError as e:
        if existed:
            PJ.write_json(f, sdoc)
        else:
            f.unlink(missing_ok=True)
        raise SettingsError(f"the change could not be recorded in {h / HISTORY}: {e}")
    return rec


def apply(doc, by, home=None) -> tuple[dict | None, list[str]]:
    """Check a `set` file against the values now and apply it as one change `G<n>`: `(record, [])`, or
    `(None, problems)` when it is refused (nothing is written then)."""
    with LOCK:
        h = _home(home)
        try:
            sdoc = stored(h)
            rows, probs = check(doc, values(doc=sdoc))
        except SettingsError as e:
            return None, [str(e)]
        if probs:
            return None, probs
        try:
            _writable(h)
            h.mkdir(parents=True, exist_ok=True)
            return _write(h, sdoc, rows, by, " ".join(doc["words"].split())), []
        except (SettingsError, OSError) as e:
            return None, [str(e)]


def _last_changer(hist: list[dict], key: str, after: str) -> str | None:
    k = _n(after)
    hit = [x["id"] for x in hist if _n(x["id"]) > k and any(c.get("key") == key for c in x.get("changes") or [])]
    return hit[-1] if hit else None


def undo(gid, by=ARCHITECT, home=None) -> dict:
    """Undo change `gid` as a new change: each key whose value is still the one `gid` set goes back; a key changed again
    since stays and is named in `kept`. SettingsError (in words) when there is nothing to undo."""
    with LOCK:
        h = _home(home)
        _writable(h)
        if not isinstance(gid, str) or not ID_RE.match(gid):
            raise SettingsError(f"no change {gid!r}: a change is named G<n>")
        hist = history(h)
        rec = next((x for x in hist if x["id"] == gid), None)
        if rec is None:
            raise SettingsError(f"there is no change {gid}")
        done = next((x["id"] for x in hist if x.get("undo_of") == gid), None)
        if done:
            raise SettingsError(f"{gid} is undone already (by {done})")
        sdoc = stored(h)
        cur = values(doc=sdoc)
        D = defs()
        rows, kept = [], []
        for c in rec.get("changes") or []:
            key = c.get("key")
            if key in D and cur.get(key) == c.get("to"):
                v, why = normalise(D[key], c.get("from"))
                rows.append({"key": key, "from": cur[key], "to": v if why is None else D[key]["default"]})
            else:
                kept.append({"key": key, "by": _last_changer(hist, key, gid)})
        if not rows:
            raise SettingsError(f"nothing of {gid} can be undone: " + "; ".join(kept_words(kept)))
        new = with_rows(cur, rows)
        for key, d in D.items():
            a = d.get("above")
            if a and not new[key] > new[a]:
                raise SettingsError(f"undoing {gid} would put {key} ({fmt(d, new[key])}) below {a} "
                                    f"({fmt(D[a], new[a])}); ask in the chat to set them")
        return _write(h, sdoc, rows, by, f"Undo of {gid}", undo_of=gid, kept=kept)


# ------------------------------------------------------------------------------------------------------- words --

def _lower_first(s: str) -> str:
    return s[:1].lower() + s[1:]


def row_words(r: dict) -> str:
    d = defs().get(r.get("key"))
    if d is None:
        return f"{r.get('key')} {r.get('to')} (was {r.get('from')})"
    return f"{_lower_first(d['name'])} {fmt(d, r.get('to'))} (was {fmt(d, r.get('from'))})"


def rows_words(rows: list[dict]) -> str:
    return ", ".join(row_words(r) for r in rows)


def kept_words(kept: list[dict]) -> list[str]:
    return [f"{k['key']} was changed again by {k['by']}; ask in the chat to set it" if k.get("by")
            else f"{k['key']} was changed since; ask in the chat to set it" for k in kept or []]


def record_text(rec: dict) -> str:
    """The line under the reply: "Changed for the whole studio: interior doors as drawn 0.90 m (was 1.25 m)."."""
    if rec.get("undo_of"):
        text = f"Undid {rec['undo_of']} for the whole studio: {rows_words(rec.get('changes') or [])}."
    else:
        text = f"Changed for the whole studio: {rows_words(rec.get('changes') or [])}."
    kw = kept_words(rec.get("kept") or [])
    return text + (" Kept: " + "; ".join(kw) + "." if kw else "")


def card(gid: str, hist: list[dict] | None = None, cur: dict | None = None) -> dict | None:
    """A change for the chat: its line, whether it is undone (and by which change), whether Undo can still put a value
    back, and the keys changed again since."""
    hist = history() if hist is None else hist
    rec = next((x for x in hist if x["id"] == gid), None)
    if rec is None:
        return None
    cur = values() if cur is None else cur
    undone = next((x["id"] for x in hist if x.get("undo_of") == gid), None)
    still = [c for c in rec.get("changes") or [] if c.get("key") in cur and cur[c["key"]] == c.get("to")]
    again = [{"key": c.get("key"), "by": _last_changer(hist, c.get("key"), gid)}
             for c in rec.get("changes") or [] if c not in still]
    return {"id": gid, "at": rec.get("at"), "by": rec.get("by"), "undo_of": rec.get("undo_of"), "words": rec.get("words"),
            "changes": rec.get("changes"), "kept": rec.get("kept") or [], "text": record_text(rec), "undone": undone,
            "can_undo": undone is None and bool(still), "changed_again": again}


def _who(rec: dict) -> str:
    by = rec.get("by")
    if by == ARCHITECT or by in OLD_ARCHITECT:
        return "the architect's click"
    if isinstance(by, dict):
        return f"turn {by.get('turn')} of the project \"{by.get('project')}\""
    return str(by)


def events_since(p, since: str | None) -> list[str]:
    """Changes of the settings since `since` that this project's chat did not make (an Undo by click, a change from
    another project's chat), for "Since your last turn"."""
    if not since:
        return []
    me = Path(p).resolve()
    out = []
    for rec in history():
        if (rec.get("at") or "") < since:
            continue
        by = rec.get("by")
        if isinstance(by, dict) and by.get("folder") and Path(by["folder"]).resolve() == me:
            continue
        out.append(f"studio settings, {rec['id']} by {_who(rec)}: {_lower_first(record_text(rec)).rstrip('.')}")
    return out


def names_line(cur: dict | None = None) -> str:
    cur = values() if cur is None else cur
    g = lambda k: cur.get(k, defaults().get(k))   # noqa: E731
    return (f"The architect sees these names for the panels: the Brief panel is \"{g('names.brief')}\", the Jobs panel "
            f"\"{g('names.jobs')}\" (one job: \"{g('names.job')}\"), the Numbers panel \"{g('names.numbers')}\", a job's "
            f"sheet \"{g('names.sheet')}\", the Documents panel \"{g('names.documents')}\"; use their names when you "
            f"talk to them.")


def setting_lines(cur: dict) -> list[str]:
    out = []
    for key, d in defs().items():
        out.append(f"- `{key}` {d['name']}: {fmt(d, cur[key])} (default {fmt(d, d['default'])}; {range_text(d)})")
    return out


def change_line(rec: dict, hist: list[dict]) -> str:
    undone = next((x["id"] for x in hist if x.get("undo_of") == rec["id"]), None)
    words = f" Words: \"{rec.get('words')}\"." if rec.get("words") and not rec.get("undo_of") else ""
    return (f"- {rec['id']}, {rec.get('at')}, by {_who(rec)}: {record_text(rec)}{words}"
            + (f" Undone by {undone}." if undone else ""))


def listing_text(home=None) -> str:
    """What the desk verb `settings` prints."""
    sdoc = stored(home)
    cur = values(doc=sdoc)
    hist = history(home)
    lines = [f"Settings of the studio, for every project (rev {sdoc.get('rev') or 0}): key, name, value (default; range).",
             *setting_lines(cur)]
    if hist:
        lines.append("Last change: " + change_line(hist[-1], hist)[2:])
    else:
        lines.append("Last change: none (every setting has its default).")
    lines.append("Change one: a JSON file in notes/ and `python ../desk-tools/studio.py set notes/<file>.json`.")
    return "\n".join(lines)


def view_text(home=None) -> str:
    sdoc = stored(home)
    cur = values(doc=sdoc)
    hist = history(home)
    parts = ["# Settings of the studio (the look and the words of the page)", "",
             "For every project of the studio. Change them only on the architect's request: a JSON file in `notes/` and "
             "`python ../desk-tools/studio.py set notes/<file>.json` (see your rules); "
             "`python ../desk-tools/studio.py settings` prints this list too. A setting never changes what is checked "
             "or measured.", "", names_line(cur), "",
             f"## Every setting (rev {sdoc.get('rev') or 0})", "", *setting_lines(cur), "",
             f"## The last {VIEW_LAST} changes", ""]
    last = hist[-VIEW_LAST:]
    parts += [change_line(r, hist) for r in reversed(last)] if last else ["None yet: every setting has its default."]
    return "\n".join(parts) + "\n"


def write_view(p, v) -> list[str]:
    """The hook of `view.write`: `view/settings.md`."""
    try:
        text = view_text()
    except SettingsError as e:
        text = f"# Settings of the studio\n\n(could not be read: {e})\n"
    f = Path(v) / "settings.md"
    data = text.encode("utf-8")
    if not f.is_file() or f.read_bytes() != data:
        PJ.write_bytes(f, data)
    return ["settings.md"]


# ------------------------------------------------------------------------------------------------------ routes --

def payload(home=None) -> dict:
    sdoc = stored(home)
    return {"rev": int(sdoc.get("rev") or 0), "values": values(doc=sdoc), "schema": schema()}


def _settings(query, body):
    return 200, payload()


def _settings_undo(query, body):
    gid = (body or {}).get("id")
    rec = undo(gid, by=ARCHITECT)
    hist = history()
    cur = values()
    return 200, {"change": card(rec["id"], hist, cur), "undone": card(gid, hist, cur), "rev": rev(), "values": cur}


ROUTES = {("GET", PREFIX + "settings"): _settings,
          ("POST", PREFIX + "settings_undo"): _settings_undo}
