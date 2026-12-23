"""The orchestrator's desk tool (T018; decisions AP11, AP15; `DESIGN.md` section 2).

The orchestrator runs, from its folder `<project>/orchestrator/`, the one command its Bash rule allows:

    python ../desk-tools/studio.py propose <file.json>     a job proposal: validated, then written to outbox/job-<time>.json
    python ../desk-tools/studio.py options <file.json>     an option card for the architect: validated, written to outbox/options-<time>.json
    python ../desk-tools/studio.py similar <apt> [--n 5]   the archive search (H041) on an apartment of the current subdivision,
                                                           written to view/similar/<apt>-<k>/, its plain summary printed
    python ../desk-tools/studio.py answer <file.json>      the architect's answer, given in the chat, to the open question of a job's
                                                           agent (decision AP19): {job, key, text}, written to outbox/answer-<time>.json
    python ../desk-tools/studio.py reuse <apt> [<apt> ...] | --floor <n> [--conditions <file.json>] [--n 3]
                                                           the quick look of the reuse search (AP22) in the archive and this
                                                           project's designs, at most 4 apartments, into view/reuse/<apt>-<k>/;
                                                           places and proposes nothing
    python ../desk-tools/studio.py archive-add <file.json> a card for the architect to add designs to the archive (AR34): {designs:
                                                           "accepted" | [ids], apartments, floors, subdivision, note}, pre-checked,
                                                           written to outbox/archive-<time>.json; nothing is added before their click
    python ../desk-tools/studio.py archive-fix <job> <fix id> [...]
                                                           a card with fixes an archive check found that the studio can apply,
                                                           written to outbox/fix-<time>.json; applied only on the architect's click
    python ../desk-tools/studio.py research-save <file.md> --title "<title>"
                                                           what the orchestrator found on the web, saved as research of the
                                                           project (STEP2.md section 6): written to outbox/research-<time>.json,
                                                           taken by the server as N<k>, available at once to every agent
    python ../desk-tools/studio.py settings                every setting of the studio (EXTEND.md section 1): key, plain name,
                                                           value, default, unit and range, and the last change with its id
    python ../desk-tools/studio.py set <file.json>         a change of the settings on the architect's request: {changes: [{key, value}],
                                                           reset: [keys], words}, checked against the schema and the values
                                                           (with the changes already waiting in the outbox), written to
                                                           outbox/settings-<time>.json; the server applies it for the whole
                                                           studio when the turn has ended (`settings.apply`), with Undo
    python ../desk-tools/studio.py card <part> <file.json> a card of a part of the studio (EXTEND.md 3.4, E0; for example
                                                           windows an agent suggests): checked by the part's `validate_card`,
                                                           written to outbox/card-<time>.json, shown in the chat as O<n>
                                                           with the part's picture and action; only the architect's click on it
                                                           runs the action (route `card_act`), Not now closes it
    python ../desk-tools/studio.py windows auto place|on|off|clear [<floor>]
                                                           the automatic windows on the architect's words (AP66, H164;
                                                           `window_auto.py`): place them now, switch the placement on or
                                                           off (off removes the automatic ones), or delete the automatic
                                                           ones (clear, the architect's stay); every floor or one; written to
                                                           outbox/windows-<time>.json and done when the turn has ended,
                                                           one step the architect undoes with Ctrl+Z on the canvas
    python ../desk-tools/studio.py ui <file.json>          what the architect sees, set up for them (`uicmd.py`): {commands: [...]}
                                                           of a closed list (view, floor, zoom, select, panel, performance,
                                                           options, analysis), checked against the project and the page's own list
                                                           of measures, written to outbox/ui-<time>.json; the page runs
                                                           them once when the turn has ended. Never changes the project
    python ../desk-tools/studio.py change <file.json>      a change of the project offered to the architect (`changecmd.py`):
                                                           {changes: [...]} of a closed list (run, building, floor_plan,
                                                           option, step_setting, criterion, room_type, mix_area, lock), checked against the
                                                           project, written to outbox/change-<time>.json; each becomes a
                                                           card under the reply when the turn has ended. Nothing changes
                                                           before the architect presses Apply on a card
    python ../desk-tools/studio.py comply <file.json>      the design in use judged against rules read in a document
                                                           (`comply.py`): {document, rules: [{rule, source, criterion,
                                                           value} | {rule, source, criterion: null, why}]}, each rule a
                                                           line of criteria.md judged by the studio's own checks on the
                                                           stored facts of the interiors in use, with the rule's number;
                                                           printed, and written to outbox/comply-<time>.json: a table
                                                           under the reply when the turn has ended. Changes nothing
    python ../desk-tools/studio.py regulation [<id> | U<n>] [propose | comply]
                                                           the regulation documents the studio holds (`regulations.py`):
                                                           alone the list; with an id (or "bavaria", "berlin") the document's
                                                           rules, each binding or should, applied, check off or not checked
                                                           yet; with an upload id whether the upload is a held document;
                                                           `propose` puts its criteria cards and its apartment mix cards
                                                           under the reply, `comply` the compliance table. Nothing is
                                                           fetched from the internet; the rules were checked by the studio

Calling it: one command per call, from the orchestrator's folder (every command starts there, no `cd` is needed), with the
JSON file written by the Write tool first.

No verb adds to the archive, applies a fix or runs a part's action: each only posts a card that waits
for the architect's click.
`windows auto` changes the automatic windows on the architect's words when the turn has ended, as `set` changes the settings;
they undo it on the canvas.
`ui` changes only what the architect's screen shows (the view, the floor, the zoom, the selection, the panels, the measure
drawn): nothing of the project, and nothing a command of another list could do.
`change` changes nothing by itself: each change is a card, and the architect's click on it runs the page's own control.
A setting changes only how the page draws and names things, never what is checked or measured, and the architect can undo it.

`desk-tools/studio.py` (standard library only) runs this module with the server's interpreter named in
`desk-tools/settings.json`, in isolated mode (`-I`: neither the working folder nor the environment's paths are read), so
the agent cannot change what its allowed command runs: `desk-tools/` lies outside the folders it may write. The module is
the server's own code: `settings.json` names the server's `src` folder too, put first on `sys.path` (`owncode.BOOT`;
H110: isolated, `-m` found the main checkout's code through the venv's editable install, whichever copy served).

`propose` prints `RECORDED: <title> (waits for the architect's confirmation)` or `REFUSED: <problem>` lines with exit code 2.
The server ingests the outbox at every `chat_state` while a turn runs and once after it (`stc_studio.chat`),
validating each file again. A file named on the command line must lie inside the orchestrator's folder.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from . import agentenv as AE
from . import owncode as OC
from . import project as PJ

WRAPPER = '''"""The desk tool of this studio project, written by the studio (do not edit; it is rewritten).

From the orchestrator's folder: python ../desk-tools/studio.py propose <file.json> | options <file.json> | similar <apt> [--n 5] | answer <file.json>
 | reuse <apt> ... [--floor <n>] [--conditions <file.json>] [--n 3] | archive-add <file.json> | archive-fix <job> <fix id> ...
 | research-save <file.md> --title "<title>" | settings | set <file.json> | card <part> <file.json>
 | windows auto place|on|off|clear [<floor>] | ui <file.json> | change <file.json> | comply <file.json>
 | regulation [<id> | U<n>] [propose | comply]
It runs stc_studio.desk of the studio's code (src of settings.json) with the interpreter of settings.json,
isolated. Standard library only."""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, "settings.json"), encoding="utf-8") as fh:
    S = json.load(fh)
for _a in sys.argv[1:]:
    _n = _a.partition("=")[0]
    if len(_n) > 2 and "--project".startswith(_n):
        print("REFUSED: the desk tool works on this project only")
        sys.exit(2)
BOOT = {boot}
cmd = [S["python"], "-I", "-c", BOOT, S["src"], "stc_studio.desk", "--project", os.path.dirname(HERE)] + sys.argv[1:]
{env}env = dict(_ENV, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
if S.get("regulations"):
    env["STC_STUDIO_REGULATIONS"] = S["regulations"]
p = subprocess.Popen(cmd, env=env, stdin=subprocess.DEVNULL)
try:
    sys.exit(p.wait(timeout=S["timeout_s"]))
except subprocess.TimeoutExpired:
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
    else:
        p.kill()
    print("TIME LIMIT: the desk tool took longer than %s s and was stopped" % S["timeout_s"])
    sys.exit(4)
'''.replace("{boot}", repr(OC.BOOT)).replace("{env}", AE.WRAPPER_ENV)
TIMEOUT_S = 600
MAX_OPTIONS = 6


def install(p) -> None:
    """Write (again) `settings.json` (the server's interpreter, its own `src` folder, H110, and its regulations folder) and `desk-tools/studio.py`,
    in this order, so the wrapper never runs without the folder it reads."""
    d = Path(p) / "desk-tools"
    d.mkdir(parents=True, exist_ok=True)
    from . import regulations as RG
    settings = {"python": sys.executable, "src": OC.src(), "timeout_s": TIMEOUT_S,
                "regulations": str(RG.folder())}     # the server's folder of held regulation files, whatever the agent's environment
    if PJ.read_json(d / "settings.json") != settings:
        PJ.write_json(d / "settings.json", settings)
    wrapper = d / "studio.py"
    data = WRAPPER.encode("utf-8")
    if not wrapper.is_file() or wrapper.read_bytes() != data:
        PJ.write_bytes(wrapper, data)


def orchestrator_dir(p) -> Path:
    return Path(p) / "orchestrator"


def outbox_dir(p) -> Path:
    return orchestrator_dir(p) / "outbox"


# ---------------------------------------------------------------------------------------------------- checks --

def picture_path(p, picture) -> Path | None:
    """An option's picture: a PNG file inside the orchestrator's folder, given relative to it."""
    if picture is None:
        return None
    if not isinstance(picture, str) or not picture.strip():
        raise ValueError("a picture must be a path relative to the orchestrator's folder, or null")
    root = orchestrator_dir(p).resolve()
    f = (root / picture.strip()).resolve()
    if root not in f.parents:
        raise ValueError(f"the picture {picture!r} lies outside the orchestrator's folder")
    if f.suffix.lower() != ".png" or not f.is_file():
        raise ValueError(f"the picture {picture!r} is not a PNG file of the orchestrator's folder")
    return f


def validate_options(p, doc) -> list[str]:
    """The problems of an option card: {question, options: [{key, title, text, picture}], about: {apartments} | null}."""
    probs = []
    if not isinstance(doc, dict):
        return ["the card must be a JSON object {question, options, about}"]
    if not isinstance(doc.get("question"), str) or not doc["question"].strip():
        probs.append("question is empty")
    opts = doc.get("options")
    if not isinstance(opts, list) or not 2 <= len(opts) <= MAX_OPTIONS:
        probs.append(f"options must be a list of 2 to {MAX_OPTIONS} options")
        opts = []
    keys = set()
    for i, o in enumerate(opts, 1):
        if not isinstance(o, dict):
            probs.append(f"option {i} is not an object {{key, title, text, picture}}")
            continue
        k = o.get("key")
        if not isinstance(k, str) or not k.strip() or len(k) > 12:
            probs.append(f"option {i}: key must be a short text such as A")
        elif k in keys:
            probs.append(f"option {i}: key {k!r} is used twice")
        keys.add(k)
        if not isinstance(o.get("title"), str) or not o["title"].strip():
            probs.append(f"option {i}: title is empty")
        if o.get("text") is not None and not isinstance(o.get("text"), str):
            probs.append(f"option {i}: text must be text")
        try:
            picture_path(p, o.get("picture"))
        except ValueError as e:
            probs.append(f"option {i}: {e}")
    about = doc.get("about")
    if about is not None:
        if not isinstance(about, dict) or not isinstance(about.get("apartments", []), list):
            probs.append("about must be {apartments: [ids]} or null")
        else:
            sid = PJ.current(p)
            known = {a["id"] for a in PJ.apartments(p, sid)} if sid else set()
            bad = [a for a in about.get("apartments") or [] if a not in known]
            if bad:
                probs.append(f"about: no apartment {', '.join(map(str, bad))} in the current subdivision")
    return probs


def validate_proposal(p, doc) -> tuple[dict | None, list[str]]:
    """The jobs part's validation (`jobs.validate_proposal`); refused when that part is not installed."""
    try:
        from . import jobs as J
        fn = J.validate_proposal
    except (ImportError, AttributeError) as e:
        return None, [f"the studio cannot take job proposals yet (its jobs part is missing: {e})"]
    if not isinstance(doc, dict):
        return None, ["the proposal must be a JSON object"]
    return fn(Path(p), doc)


def validate_answer(p, doc) -> list[str]:
    """The jobs part's check of an answer to a job's question (`jobs.validate_answer`)."""
    try:
        from . import jobs as J
        fn = J.validate_answer
    except (ImportError, AttributeError) as e:
        return [f"the studio cannot take answers to jobs' questions yet (its jobs part is missing: {e})"]
    return fn(Path(p), doc)


def _read_named(p, name: str):
    root = orchestrator_dir(p).resolve()
    f = Path(name)
    f = (f if f.is_absolute() else Path.cwd() / f).resolve()
    if root not in f.parents:
        raise ValueError(f"{name} lies outside the orchestrator's folder; write the file in notes/")
    if not f.is_file():
        raise ValueError(f"{name} does not exist")
    try:
        return json.loads(f.read_bytes().decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise ValueError(f"{name} is not JSON: {e}")


def _outbox_name(p, kind: str) -> Path:
    d = outbox_dir(p)
    base = time.strftime("%Y%m%d-%H%M%S") + f"-{time.time_ns() // 1000 % 1000000:06d}"
    f, k = d / f"{kind}-{base}.json", 2
    while f.exists() or (d / "done" / f.name).exists():
        f, k = d / f"{kind}-{base}_{k}.json", k + 1
    return f


# ------------------------------------------------------------------------------------------------------ verbs --

def propose(p, name: str) -> int:
    try:
        doc = _read_named(p, name)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    job, probs = validate_proposal(p, doc)
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    f = _outbox_name(p, "job")
    PJ.write_json(f, doc)
    print(f"RECORDED: {doc.get('title') or (job or {}).get('title') or 'the job'} (waits for the architect's confirmation)")
    return 0


def options(p, name: str) -> int:
    try:
        doc = _read_named(p, name)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    probs = validate_options(p, doc)
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    PJ.write_json(_outbox_name(p, "options"), doc)
    print(f"RECORDED: the options on \"{doc['question'].strip()}\" (the architect chooses in the chat)")
    return 0


def answer(p, name: str) -> int:
    try:
        doc = _read_named(p, name)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    probs = validate_answer(p, doc)
    for f in sorted(outbox_dir(p).glob("answer-*.json")) if not probs else []:
        other = PJ.read_json(f)
        if isinstance(other, dict) and other.get("job") == doc.get("job"):
            probs.append(f"an answer to {doc['job']} is passed on already ({f.name}); the studio takes it after this step")
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    PJ.write_json(_outbox_name(p, "answer"), doc)
    print(f"RECORDED: the architect's answer to the question of {doc['job']} (the job goes on when an agent is free)")
    return 0


def similar(p, apt: str, n: int = 5) -> int:
    from stc.floorplan import similar as SM
    sid = PJ.current(p)
    if not sid:
        print("REFUSED: no subdivision is chosen yet")
        return 2
    try:
        b = PJ.apartment_brief(p, sid, apt)
    except ValueError:
        known = ", ".join(a["id"] for a in PJ.apartments(p, sid))
        print(f"REFUSED: subdivision {sid} has no apartment {apt!r} (its apartments: {known})")
        return 2
    root = orchestrator_dir(p) / "view" / "similar"
    k = 1
    while (root / f"{apt}-{k}").exists():
        k += 1
    out = root / f"{apt}-{k}"
    try:
        res = SM.search(b, n=max(1, min(int(n), 20)), out_dir=out)
    except SM.SimilarError as e:
        print(f"REFUSED: {e}")
        return 2
    print(f"Archive search for {apt} of {sid}, written to view/similar/{apt}-{k}/:")
    print(SM.text(res))
    return 0


def reuse(p, apts: list[str], floor: int | None, conditions: str | None, n: int = 3) -> int:
    from . import reuse as RU
    cond = None
    if conditions:
        try:
            cond = _read_named(p, conditions)
        except ValueError as e:
            print(f"REFUSED: {e}")
            return 2
    code, text = RU.quick_look(p, apts, floor, cond, n)
    print(text)
    return code


def archive_add(p, name: str) -> int:
    from . import archive_add as AA
    try:
        doc = _read_named(p, name)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    card, probs = AA.request(p, doc)
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    PJ.write_json(_outbox_name(p, "archive"), doc)
    rows = card["rows"]
    print(f"RECORDED: card for {len(rows)} designs (waits for the architect's confirmation): {AA.describe(rows)}")
    for r in rows:
        extra = ""
        if r["status"] == "near" and r.get("near"):
            extra = f" ({round(100 * float(r['near'].get('agreement') or 0))} % like an existing design; added only if the architect ticks it)"
        elif r["status"] == "refused":
            extra = f" ({r.get('why')})"
        print(f"- {r['design']}: {r['status']}{extra}")
    return 0


def archive_fix(p, job: str, fixes: list[str]) -> int:
    from . import archive_add as AA
    doc = {"job": job, "fixes": list(fixes)}
    card, probs = AA.fix_request(p, doc)
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    PJ.write_json(_outbox_name(p, "fix"), doc)
    print(f"RECORDED: fix card for {len(card['rows'])} fix(es) of {job} (applied only when the architect clicks Add)")
    return 0


RESEARCH_MAX = 400_000


def research_save(p, name: str, title: str | None) -> int:
    """Save a Markdown file of the orchestrator's folder (its notes) as research of the project: the server takes it from
    the outbox as N<k> (research.save_note)."""
    root = orchestrator_dir(p).resolve()
    f = Path(name)
    f = (f if f.is_absolute() else Path.cwd() / f).resolve()
    if root not in f.parents:
        print(f"REFUSED: {name} lies outside the orchestrator's folder; write the file in notes/")
        return 2
    if not f.is_file() or f.suffix.lower() not in (".md", ".txt"):
        print(f"REFUSED: {name} is not a Markdown file of the orchestrator's folder")
        return 2
    try:
        text = f.read_bytes().decode("utf-8")
    except UnicodeDecodeError as e:
        print(f"REFUSED: {name} is not UTF-8: {e}")
        return 2
    if not text.strip():
        print(f"REFUSED: {name} is empty")
        return 2
    if len(text) > RESEARCH_MAX:
        print(f"REFUSED: {name} is longer than {RESEARCH_MAX} characters")
        return 2
    t = " ".join(str(title or "").split())
    if not t:
        print('REFUSED: give the research a title: --title "<a few words>"')
        return 2
    PJ.write_json(_outbox_name(p, "research"), {"title": t[:200], "text": text, "file": f.relative_to(root).as_posix()})
    print(f"RECORDED: research \"{t[:200]}\" (saved in the project when your turn ends; every agent of the project may "
          f"read it, as data)")
    return 0


def settings_list(p) -> int:
    """Every setting of the studio with its value, default and range, and the last change."""
    from . import settings as ST
    try:
        print(ST.listing_text())
    except ST.SettingsError as e:
        print(f"REFUSED: {e}")
        return 2
    return 0


def pending_settings(p, base: dict) -> dict:
    """The values once the `set` files waiting in the outbox are applied in order (each checked; a refused one is
    skipped, as the server will refuse it)."""
    from . import settings as ST
    for f in sorted(outbox_dir(p).glob("settings-*.json")):
        try:
            doc = PJ.read_json(f)
        except (OSError, ValueError):
            continue
        rows, probs = ST.check(doc, base)
        if not probs:
            base = ST.with_rows(base, rows)
    return base


def set_settings(p, name: str) -> int:
    """A change of the settings: checked at once against the schema and the values (with the changes already waiting),
    written to the outbox; applied by the server when the turn has ended."""
    from . import settings as ST
    try:
        doc = _read_named(p, name)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    try:
        rows, probs = ST.check(doc, pending_settings(p, ST.values()))
    except ST.SettingsError as e:
        rows, probs = [], [str(e)]
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    PJ.write_json(_outbox_name(p, "settings"), doc)
    print(f"RECORDED: {ST.rows_words(rows)} (for the whole studio, every project, when your turn has ended; the architect can "
          f"undo it with one click)")
    return 0


def card(p, part: str, name: str) -> int:
    """A card of a part of the studio (EXTEND.md 3.4, E0): the part's `validate_card` checks the file, which is written
    to the outbox as `{part, card}`; the server shows it in the chat (`extend.cards`), and only the architect's click runs the
    part's action."""
    from . import seams as SM
    try:
        doc = _read_named(p, name)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    probs = SM.validate_card(p, part, doc)
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    PJ.write_json(_outbox_name(p, "card"), {"part": part, "card": doc})
    c = SM.card_content(p, part, doc)
    acts = " or ".join(a["label"] for a in c["actions"])
    print(f"RECORDED: card \"{c['title']}\" of the part {part} (waits for the architect's click: {acts}, or Not now; nothing is "
          f"applied before it)")
    return 0


WINDOWS_ACTIONS = ("place", "on", "off", "clear")
WINDOWS_WORDS = {"place": "place the automatic windows now (on, the windows you deleted placed again)",
                 "on": "switch the automatic windows on and place them",
                 "off": "switch the automatic windows off and remove them (the architect's stay)",
                 "clear": "delete the automatic windows (the architect's stay; they do not come back while their walls stay)"}


def windows_auto(p, action: str, floor: int | None) -> int:
    """The automatic windows on the architect's words (AP66, H164): checked at once (a current subdivision on a fixed building,
    the floor), written to the outbox; the server runs `window_auto.run` when the turn has ended."""
    if action not in WINDOWS_ACTIONS:
        print(f"REFUSED: the action must be one of {', '.join(WINDOWS_ACTIONS)}")
        return 2
    doc = PJ.load(p)
    sid = PJ.in_use(doc)["subdivision"]
    ref = next((s for s in doc.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)
    if ref is None:
        print("REFUSED: the automatic windows follow the designs of a subdivision: the architect has not chosen one yet")
        return 2
    vid = PJ.version_of(ref)
    b = next((v.get("building") or {} for v in PJ.versions(doc) if v["id"] == vid), {})
    try:
        floors = max(1, int(((b or {}).get("program") or {}).get("floors") or 1))
    except (TypeError, ValueError):
        floors = 1
    if floor is not None and not 1 <= floor <= floors:
        print(f"REFUSED: floor must be 1 to {floors} (the floors of building {vid})")
        return 2
    PJ.write_json(_outbox_name(p, "windows"), {"action": action, "floor": floor, "subdivision": sid})
    where = f"floor {floor}" if floor is not None else ("every floor" if floors > 1 else "the floor")
    print(f"RECORDED: {WINDOWS_WORDS[action]}, on {where} of {vid} (subdivision {sid}), when your turn has ended; "
          f"The architect undoes it with Ctrl+Z on the canvas")
    return 0


def ui(p, name: str) -> int:
    """What the architect sees, set up by the agent (`uicmd.py`): the file's commands checked against the closed list, the
    project and what the page showed with the turn's message, written to the outbox; the page runs them when the turn has
    ended. Nothing of the project changes."""
    from . import uicmd as UC
    try:
        doc = _read_named(p, name)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    cmds, probs = UC.check(p, doc, UC.screen_of(p))
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    PJ.write_json(_outbox_name(p, "ui"), {"commands": doc["commands"]})
    print("RECORDED: " + "; ".join(c["words"] for c in cmds) + " (on the architect's screen when your turn has ended; nothing of the "
          "project changes)")
    return 0


def change(p, name: str) -> int:
    """Changes of the project offered to the architect (`changecmd.py`): the file's changes checked against the closed list and
    the project, written to the outbox; each becomes a card under the reply when the turn has ended. Nothing changes
    before the architect presses a card."""
    from . import changecmd as CC
    from . import uicmd as UC
    try:
        doc = _read_named(p, name)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    cards, groups, probs = CC.offer(p, doc, UC.screen_of(p))
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    PJ.write_json(_outbox_name(p, "change"), {"changes": doc["changes"], **({"document": doc["document"]} if doc.get("document") else {})})
    for c in cards:
        cnt = ((c.get("card") or {}).get("count") or {}).get("words")
        print(f"RECORDED: a card \"{c['title']}\": {c['words']} {c['effect']}" + (f" {cnt}" if cnt else ""))
    for g in groups:
        what = "mix area" if g.get("kind") == "mix" else "criteria"
        print(f"GROUP \"{g['title']}\": {len(g['members'])} {what} card(s) under one heading with Apply all. {(g.get('count') or {}).get('words') or ''}".rstrip())
    print(f"{len(cards)} card(s) under your reply when your turn has ended. NOTHING is changed until the architect presses Apply on a "
          "card: say that you have put the card(s) there, never that the change was made")
    return 0


def comply(p, name: str) -> int:
    """The design in use judged against the rules of a document as the agent mapped them to criteria lines
    (`comply.py`): printed for the agent, and written to the outbox so the table stands under the reply when the turn has
    ended. Reads the project, changes nothing."""
    from . import comply as CP
    try:
        doc = _read_named(p, name)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    try:
        rep, probs = CP.report(p, doc)
    except Exception as e:   # noqa: BLE001  (said to the agent in words, never a traceback it might read as a result)
        rep, probs = None, [f"the design could not be judged: {type(e).__name__}: {e}"]
    if probs:
        for x in probs:
            print(f"REFUSED: {x}")
        return 2
    PJ.write_json(_outbox_name(p, "comply"), {"document": doc.get("document"), "rules": doc["rules"], "file": str(name).replace("\\", "/")[:200]})
    print(CP.text_of(rep))
    print("RECORDED: this table stands under your reply when your turn has ended. These are the studio's own checks on the "
          "interiors in use; nothing was changed")
    return 0


def regulation(p, rid: str | None, act: str | None) -> int:
    """The regulation documents the studio holds (`regulations.py`): the list, one document's rules, whether an upload is a
    held document, and the outbox files of a document's card groups (`propose`) and compliance table (`comply`), which
    the server builds from the registry when the turn has ended."""
    from . import changecmd as CC
    from . import comply as CP
    from . import regulations as RG
    from . import uicmd as UC
    try:
        if not rid:
            print(RG.list_text())
            return 0
        said, how, uid = "", None, None
        from . import uploads as UP
        if UP.ID_RE.match(rid):
            u, d, how = RG.upload_of(p, rid)
            if d is None:
                print(f"{rid} ({u.get('name')}) is NOT a document the studio holds. Read it yourself and map its rules with change "
                      "and comply as for any document (\"A document with rules\"; a size of the table Room types by a room_type card, an "
                      "area of an apartment type by a mix_area card); say to the architect that these rules are your reading of the "
                      "document, not verified by the studio")
                f = UP.upload_dir(p, rid) / "text.md"
                near = RG.not_in_summary(f.read_text(encoding="utf-8", errors="replace")) if f.is_file() else None
                if near:
                    print(f"It looks like SpatialTimber's own summary of the {near[0]['short']}, but these rules read differently in it: "
                          f"{', '.join(near[1])}. Tell the architect which, with both numbers; the studio's: "
                          + "; ".join(f"{r['rule']} {r['words']}" for r in near[0]["rules"] if r["rule"] in near[1]))
                print(f"SAY TO THE ARCHITECT: \"{RG.OWN_READING}\"")
                print(RG.document_text(p, rid))
                return 0
            uid = rid
            said = f"{rid} ({u.get('name')}) is a document the studio holds ({how}): its checked rules are used.\n"
        else:
            d = RG.get(rid)
            uid, how = RG.attached(p, d)        # the architect's own document, also when it is asked for by its id
        if uid is not None and act != "comply":     # the chat reports from the document itself, compared with the checked rules
            print(RG.document_text(p, uid, d))
            print("Report the rules as you read them in this document. Compare them with the studio's rules (12.2 and the like): name "
                  "every difference, a number or a rule that is missing or added, or say that you found none. The cards follow the "
                  "studio's checked rules.")
            if act == "propose":
                print(RG.show_text(p, d, how))
        if act is None:
            print(said + RG.show_text(p, d, how))
            return 0
        if act == "comply":
            rep, probs = CP.report(p, RG.comply_of(d))
            if probs:
                for x in probs:
                    print(f"REFUSED: {x}")
                return 2
            PJ.write_json(_outbox_name(p, "comply"), {"regulation": d["id"]})
            print(said + CP.text_of(rep))
            print("RECORDED: this table stands under your reply when your turn has ended, marked as the studio's checked rules. "
                  "Nothing was changed")
            return 0
        done = 0
        for part in RG.PARTS:
            try:
                doc = RG.changes_of(d, part, p)
            except RG.RegulationError as e:
                print(f"NO CARDS ({part}): {e}")
                continue
            cards, groups, probs = CC.offer(p, doc, UC.screen_of(p), CC.MAX_HELD)
            if probs:
                for x in probs:
                    print(f"REFUSED ({part}): {x}")
                continue
            PJ.write_json(_outbox_name(p, "change"), {"regulation": d["id"], "part": part})
            done += len(cards)
            for c in cards:
                card_ = c.get("card") or {}
                print(f"CARD: {card_.get('name') or c['title']}: {card_.get('before')} -> {card_.get('after')}"
                      + (f" (rule {(card_.get('source') or {}).get('rule')})" if card_.get("source") else ""))
            for g in groups:
                what = "apartment mix" if g.get("kind") == "mix" else "criteria"
                print(f"GROUP of {len(g['members'])} {what} cards with Apply all. {(g.get('count') or {}).get('words') or ''}".rstrip())
        if not done:
            return 2
        print(said + f"SAY TO THE ARCHITECT: \"{RG.source_words(d, how)}\"")
        print(f"Validity: {d['validity']['words']}")
        print(f"{d['mix_note']}")
        print("In a German reply the page's words: the button of a group is \"Alle übernehmen\", of the run card \"Übernehmen\"; "
              "an interior is \"Grundriss\", a floor plan \"Geschossgrundriss\"")
        print(f"{done} card(s) under your reply when your turn has ended. NOTHING is changed until the architect presses Apply: say "
              "that the cards are there, never that the change was made")
        return 0
    except RG.RegulationError as e:
        print(f"REFUSED: {e}")
        return 2


def main(argv=None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")   # -I ignores PYTHONIOENCODING
    ap = argparse.ArgumentParser(prog="python ../desk-tools/studio.py", description="The orchestrator's desk tool (the studio).")
    ap.add_argument("--project", required=True, help=argparse.SUPPRESS)
    sub = ap.add_subparsers(dest="verb", required=True)
    a1 = sub.add_parser("propose", help="propose a job: a JSON file in notes/")
    a1.add_argument("file")
    a2 = sub.add_parser("options", help="post an option card for the architect: a JSON file in notes/")
    a2.add_argument("file")
    a3 = sub.add_parser("similar", help="search the archive for one apartment of the current subdivision")
    a3.add_argument("apartment")
    a3.add_argument("--n", type=int, default=5)
    a4 = sub.add_parser("answer", help="pass on the architect's answer to a job's question: a JSON file {job, key, text} in notes/")
    a4.add_argument("file")
    a5 = sub.add_parser("reuse", help="quick look: search the archive and this project's designs for up to 4 apartments")
    a5.add_argument("apartments", nargs="*")
    a5.add_argument("--floor", type=int, default=None)
    a5.add_argument("--conditions", default=None, help="a JSON file of conditions in notes/")
    a5.add_argument("--n", type=int, default=3)
    a6 = sub.add_parser("archive-add", help="a card for the architect to add designs to the archive: a JSON file in notes/")
    a6.add_argument("file")
    a8 = sub.add_parser("archive-fix", help="a card with the fixes of an archive check the studio can apply")
    a8.add_argument("job")
    a8.add_argument("fixes", nargs="+")
    a9 = sub.add_parser("research-save", help="save what you found as research of the project: a Markdown file in notes/")
    a9.add_argument("file")
    a9.add_argument("--title", default=None)
    sub.add_parser("settings", help="every setting of the studio: value, default, range, and the last change")
    a10 = sub.add_parser("set", help="change settings of the studio on the architect's request: a JSON file in notes/")
    a10.add_argument("file")
    a11 = sub.add_parser("card", help="post a card of a part of the studio for the architect's click: the part and a JSON file in notes/")
    a11.add_argument("part")
    a11.add_argument("file")
    a12 = sub.add_parser("windows", help="the automatic windows on the architect's words: windows auto place|on|off|clear [floor]")
    a12.add_argument("what", choices=["auto"])
    a12.add_argument("action", choices=list(WINDOWS_ACTIONS))
    a12.add_argument("floor", nargs="?", type=int, default=None)
    a13 = sub.add_parser("ui", help="set up what the architect sees (view, floor, zoom, selection, panels, the measure drawn): a JSON "
                                    "file {commands: [...]} in notes/; never changes the project")
    a13.add_argument("file")
    a14 = sub.add_parser("change", help="offer changes of the project as cards the architect presses (run, building, floor plan, option, "
                                        "step setting, criterion, lock): a JSON file {changes: [...]} in notes/; changes nothing by itself")
    a14.add_argument("file")
    a15 = sub.add_parser("comply", help="judge the design in use against rules read in a document, each mapped to a line of criteria.md: "
                                        "a JSON file {document, rules: [...]} in notes/; changes nothing")
    a15.add_argument("file")
    a16 = sub.add_parser("regulation", help="the regulation documents the studio holds: alone the list; <id> or an upload id its rules; "
                                            "<id> propose its cards; <id> comply the compliance table. Nothing is fetched")
    a16.add_argument("id", nargs="?", default=None)
    a16.add_argument("act", nargs="?", default=None, choices=["propose", "comply"])
    a = ap.parse_args(argv)
    try:
        p = PJ.check_folder(a.project)
    except ValueError as e:
        print(f"REFUSED: {e}")
        return 2
    if a.verb == "propose":
        return propose(p, a.file)
    if a.verb == "options":
        return options(p, a.file)
    if a.verb == "answer":
        return answer(p, a.file)
    if a.verb == "reuse":
        return reuse(p, a.apartments, a.floor, a.conditions, a.n)
    if a.verb == "archive-add":
        return archive_add(p, a.file)
    if a.verb == "archive-fix":
        return archive_fix(p, a.job, a.fixes)
    if a.verb == "research-save":
        return research_save(p, a.file, a.title)
    if a.verb == "settings":
        return settings_list(p)
    if a.verb == "set":
        return set_settings(p, a.file)
    if a.verb == "card":
        return card(p, a.part, a.file)
    if a.verb == "windows":
        return windows_auto(p, a.action, a.floor)
    if a.verb == "ui":
        return ui(p, a.file)
    if a.verb == "change":
        return change(p, a.file)
    if a.verb == "comply":
        return comply(p, a.file)
    if a.verb == "regulation":
        return regulation(p, a.id, a.act)
    return similar(p, a.apartment, a.n)


if __name__ == "__main__":
    sys.exit(main())
