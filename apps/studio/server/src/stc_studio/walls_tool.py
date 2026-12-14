"""The walls tool of a job that may move apartment walls (STEP3.md section 2.1, decision AP14):

    python tools/walls.py show            (the sealed wrapper of the job; it runs the line below)
    python tools/walls.py try <A|B|C>
    <server python> -I -B -X utf8 -m stc_studio.walls_tool <agent folder> show | try <letter>

It reads only the job's frozen copies of its subdivision and her export (`frozen/walls/from/subdivision.json`,
`export.json`, outside the agent's reach), `agent/tools/settings.json` (its `walls` block: the subdivision, the project
and each apartment's floor and unit), `agent/walls/<letter>.json` and the job's apartment folders; it writes only into
`agent/walls/` (the boards, pictures and results), `agent/apts/<apartment>@<letter>/` (the option's run folders) and
`frozen/walls/written.json` (the sha256 of every option folder's `tools/settings.json` it wrote: the seal accepts those,
`jobfolder.changed_tools`).

`show` prints per floor holding an apartment of the job its frame, legend, board and shared walls (`subedit.show_text`)
and draws `walls/now/floor<n>.png`. `try B` applies `walls/B.json` exactly as the runner will (`subedit.agent_apply`,
then `subedit.derive_briefs` as `project.save_edited` derives them), prints per apartment of the job its area before
and after, its type's range of the mix and whether its outline and entrance changed, and, when every step holds,
writes `walls/B/result.json`, `walls/B/board.txt`, `walls/B/floor<n>.png` per changed floor and for every apartment
of the job `apts/<apartment>@B/` (`brief.json` derived again with the id `<job>-B-<apartment>` and the existing designs
of `apts/<apartment>/brief.json`, `design/`, `tools/settings.json` with `variant` B, `existing/`, `work/` kept across
tries). Exit codes: 0 done, 2 a wrong command or a missing file, 3 refused (each refused step with its reason; nothing
of the option is written and an earlier try's folders stay).
"""
from __future__ import annotations

import hashlib
import json
import shutil
import sys
from pathlib import Path

from . import subedit as SE

LETTERS = ("A", "B", "C")
WRITTEN = "written.json"
WRITTEN_FORMAT = "stc-studio-walls-written@1"
RESULT_FORMAT = "stc-studio-walls-try@1"


class Refused(Exception):
    def __init__(self, lines: list[str], code: int = 3):
        super().__init__("; ".join(lines))
        self.lines, self.code = lines, code


def _load(p: Path):
    try:
        return json.loads(Path(p).read_bytes().decode("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return None


def _dump(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(obj, indent=1, ensure_ascii=False) + "\n")


def _sha(p: Path) -> str:
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


class Job:
    """The job's folder as the tool sees it."""

    def __init__(self, agent_dir):
        self.root = Path(agent_dir).resolve()
        self.frozen = self.root.parent / "frozen" / "walls"
        s = _load(self.root / "tools" / "settings.json") or {}
        self.settings = s
        self.walls = s.get("walls") if isinstance(s.get("walls"), dict) else None
        if self.walls is None:
            raise Refused(["This job may not move apartment walls: the architect did not allow it on the job's card."], 2)
        self.job = str(s.get("job") or self.root.parent.name)
        self.frm = self.walls.get("from")
        self.project = self.walls.get("project") or "project"
        self.apartments = dict(self.walls.get("apartments") or {})
        self.sub = _load(self.frozen / "from" / "subdivision.json")
        self.doc = _load(self.frozen / "from" / "export.json")
        if not isinstance(self.sub, dict) or not isinstance(self.doc, dict):
            raise Refused(["The studio's copy of the subdivision is missing (frozen/walls/from/); this job cannot try walls. "
                           "Say so in the report and design on today's walls."], 2)


# ---------------------------------------------------------------------------------------------------- show --

def show(J: Job) -> str:
    now = J.root / "walls" / "now"
    pics = {}
    for fl in SE.job_floors(SE.job_units(J.sub, J.apartments)):
        rel = f"walls/now/floor{fl + 1}.png"
        try:
            SE.floor_picture(J.sub, J.doc, J.apartments, fl, now / f"floor{fl + 1}.png",
                             title=f"{J.frm}, floor {fl + 1}, today's walls: i to the right, j downwards")
            pics[fl] = rel
        except Exception as e:   # noqa: BLE001  (the board says it all; the picture is a help)
            pics[fl] = None
            print(f"(the picture of floor {fl + 1} could not be drawn: {e})")
    head = (f"Subdivision {J.frm}. The apartments of this job: {', '.join(J.apartments)}. Walls move only between them; the "
            f"building outline, the cores and the corridors stay; every apartment keeps its type.\n")
    tail = ("Write an option as walls/A.json, walls/B.json or walls/C.json (job_protocol.md section 10) and try it: "
            "python tools/walls.py try A\n")
    return head + "\n" + SE.show_text(J.sub, J.doc, J.apartments, pictures=pics) + "\n" + tail


# ----------------------------------------------------------------------------------------------------- try --

def _rows(J: Job, r: dict) -> list[str]:
    before = {}
    for fl in J.sub.get("floors") or []:
        for u in fl.get("units") or []:
            before[(fl.get("floor"), str(u.get("id")))] = u
    out = []
    for x in r["apartments"]:
        if x["id"] not in J.apartments:
            continue
        u0 = before.get((x["floor"], str(x["unit"]))) or {}
        a0, a1 = u0.get("area"), x.get("area")
        rng = x.get("range") or {}
        where = ("inside" if rng.get("inside") else "outside") if rng.get("inside") is not None else "unknown"
        rtext = f"range {SE._num(rng.get('min'))} to {SE._num(rng.get('max'))} m²: {where}" if rng.get("min") is not None else "no range in the mix"
        areas = f"{a0:.2f} to {a1:.2f} m²" if x["outline"] and isinstance(a0, (int, float)) and isinstance(a1, (int, float)) else (
            f"{a1:.2f} m²" if isinstance(a1, (int, float)) else "?")
        line = f"{x['id']} ({x.get('type')}): {areas} ({rtext}); " + (
            f"outline changed; entrance {'moved to the nearest place on its wall to the core or a corridor' if x['entrance_moved'] else 'kept'}"
            if x["outline"] else "unchanged")
        if rng.get("inside") is False:
            line += "; outside its type's range of the mix (keep it inside unless MESSAGE.md says otherwise)"
        out.append(line)
    others = [x for x in r["apartments"] if x["id"] not in J.apartments and x["changed"]]
    out.append("Every other apartment is unchanged." if not others else
               "Changed outside the job (this should not happen): " + ", ".join(x["id"] for x in others))
    return out


def _option_folders(J: Job, letter: str, briefs: dict) -> dict:
    """`apts/<apartment>@<letter>/` for every apartment of the job; returns {relative settings path: sha256}."""
    written = {}
    design = J.root / "design"
    for apt in J.apartments:
        src = J.root / "apts" / apt
        dst = J.root / "apts" / f"{apt}@{letter}"
        own = _load(src / "brief.json") or {}
        b = dict(briefs[apt], id=f"{J.job}-{letter}-{apt}", project=J.project)
        b.pop("message", None)
        if own.get("existing_designs"):
            b["existing_designs"] = own["existing_designs"]
        _dump(dst / "brief.json", b)
        if (dst / "design").is_dir():
            shutil.rmtree(dst / "design")
        shutil.copytree(design if design.is_dir() else src / "design", dst / "design")
        st = dict(_load(src / "tools" / "settings.json") or {}, variant=letter)
        _dump(dst / "tools" / "settings.json", st)
        written[f"apts/{apt}@{letter}/tools/settings.json"] = _sha(dst / "tools" / "settings.json")
        if (dst / "existing").is_dir():
            shutil.rmtree(dst / "existing")
        if (src / "existing").is_dir():
            shutil.copytree(src / "existing", dst / "existing")
        else:
            (dst / "existing").mkdir(parents=True, exist_ok=True)
        (dst / str(st.get("work_dir") or "work")).mkdir(parents=True, exist_ok=True)    # kept across tries: the check budget holds
    return written


def _seal(J: Job, written: dict) -> None:
    f = J.frozen / WRITTEN
    doc = _load(f) if f.is_file() else None
    files = dict((doc or {}).get("files") or {})
    files.update(written)
    _dump(f, {"format": WRITTEN_FORMAT, "job": J.job, "files": files})


def try_option(J: Job, letter: str) -> list[str]:
    """Apply `walls/<letter>.json`; the lines to print (Refused with them when a step is refused)."""
    name = f"walls/{letter}.json"
    f = J.root / "walls" / f"{letter}.json"
    if not f.is_file():
        raise Refused([f"There is no {name}: write it first (job_protocol.md section 10), then run python tools/walls.py try {letter}."], 2)
    raw = f.read_bytes()
    try:
        wd = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise Refused([f"REFUSED: {name} is not valid JSON ({e}). Nothing of option {letter} was written."])
    a = SE.agent_apply(J.sub, J.doc, wd, J.apartments, frm=J.frm, name=name)
    if a["problems"]:
        raise Refused([f"REFUSED {w}" for w in a["words"]] + [f"Nothing of option {letter} was written; an earlier try's folders stay."])
    r = a["result"]
    out = [f"Option {letter} ({name}) on {J.frm}:"] + _rows(J, r) + [f"Note: {n}" for n in a["notes"]]
    if not r["changed"]:
        return out + [f"{name} moves nothing; option {letter} keeps today's walls: draw its plans with the apartments' own ids "
                      f"({', '.join(J.apartments)}), not {list(J.apartments)[0]}@{letter}."]
    apts_from = list(J.sub.get("apartments") or [])
    had = [x["id"] for x in apts_from if x["id"] not in (J.sub.get("unassigned") or [])]
    d = SE.derive_briefs(r["doc"], apts_from, J.project, had=had, changed=r["changed"])
    if d["problems"]:
        raise Refused([f"REFUSED: {p}" for p in d["problems"]] + [f"Nothing of option {letter} was written; an earlier try's folders stay."])
    missing = [x for x in J.apartments if x not in d["briefs"]]
    if missing:
        raise Refused([f"REFUSED: {', '.join(missing)} would get no brief. Nothing of option {letter} was written."])
    written = _option_folders(J, letter, d["briefs"])
    _seal(J, written)
    wdir = J.root / "walls" / letter
    for old in wdir.glob("floor*.png") if wdir.is_dir() else []:
        old.unlink()
    changed_floors = sorted({x["floor"] for x in r["apartments"] if x["changed"]})
    job = SE.job_units(J.sub, J.apartments)
    boards = []
    for fl in SE.job_floors(job):
        v = SE._FloorView(r["sub"], r["doc"], job, fl)
        boards += [SE.frame_line(fl), ""] + SE.legend_lines(v) + ["", SE.board_text(v), ""]
    (wdir).mkdir(parents=True, exist_ok=True)
    with open(wdir / "board.txt", "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(boards).rstrip() + "\n")
    pics = []
    for fl in changed_floors:
        try:
            SE.floor_picture(r["sub"], r["doc"], J.apartments, fl, wdir / f"floor{fl + 1}.png", before=J.sub,
                             title=f"Option {letter} on {J.frm}, floor {fl + 1}: before dashed, after solid, the cells that changed hands hatched")
            pics.append(f"walls/{letter}/floor{fl + 1}.png")
        except Exception as e:   # noqa: BLE001
            out.append(f"(the picture of floor {fl + 1} could not be drawn: {e})")
    keys = {x: d["keys"][x] for x in J.apartments}
    _dump(wdir / "result.json", {"format": RESULT_FORMAT, "job": J.job, "option": letter, "from": J.frm, "steps": a["ops"],
                                 "sha256": hashlib.sha256(raw).hexdigest(), "rows": out[1:], "changed": r["changed"],
                                 "apartments": [x for x in r["apartments"] if x["id"] in J.apartments], "keys": keys,
                                 "notes": a["notes"]})
    first = list(J.apartments)[0]
    out += [f"Written: walls/{letter}/board.txt" + (", " + ", ".join(pics) if pics else "") + f" and the briefs of option {letter} in "
            + ", ".join(f"apts/{x}@{letter}/" for x in J.apartments) + ".",
            f"Design option {letter} on these briefs: python tools/board.py {first}@{letter}; write its plans as "
            f"plans/<apartment>/{letter}.layout.json. Whenever you change walls/{letter}.json, run try {letter} again: it rewrites "
            f"these briefs, and plans drawn for the old ones no longer fit."]
    return out


# ---------------------------------------------------------------------------------------------------- main --

USAGE = ("Use: python tools/walls.py show (the floors of this job's apartments as boards, with the walls they share) or "
         "python tools/walls.py try <A|B|C> (applies walls/<letter>.json as the studio will). job_protocol.md section 10.")


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else list(argv)
    if len(argv) < 2:
        print(USAGE)
        return 2
    agent, cmd, rest = argv[0], argv[1], argv[2:]
    try:
        J = Job(agent)
        if cmd == "show" and not rest:
            sys.stdout.write(show(J))
            return 0
        if cmd == "try" and len(rest) == 1 and rest[0].upper() in LETTERS:
            print("\n".join(try_option(J, rest[0].upper())))
            return 0
        print(USAGE)
        return 2
    except Refused as e:
        print("\n".join(e.lines))
        return e.code


if __name__ == "__main__":
    sys.exit(main())
