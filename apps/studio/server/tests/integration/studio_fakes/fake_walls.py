"""What the fake job agent does in a design job that may move apartment walls (H076, decision AP14;
STEP3.md sections 2 and 6), called from `fake_job_agent.py` instead of its ordinary plans. Every tool runs
as a real agent would run it: `python tools/walls.py ...` and `python tools/check.py <apartment>@<letter> ...` through
the job's sealed wrappers. The walls it writes come from the ready-made steps `python tools/walls.py show` prints for
the first wall the job's apartments share (`east`, `west`, `down` or `up`, one cell; a second cell extends that step's
rectangle in its direction). The exit code and the output of every walls tool call go into the report's `worked`.
Tokens (`FAKE:<word>` in MESSAGE.md):

- `walls-two`: option A moves the first shared wall by one cell, B by two; each tried; a plan per apartment on the
  option's brief (`apts/<apartment>@<letter>/`), each checked once through the job's `check` wrapper;
- `walls-type`: walls/A.json holds a `type` step and the one-cell move; `try A` is refused; plans A on today's briefs;
- `walls-core`: A takes for the first apartment cells of a core only, B cells outside the building only, C takes for
  the second apartment cells of an apartment outside the job (the rectangles below); each tried and refused; no plan;
- `walls-stale`: tries B with one cell, then changes walls/B.json to two cells without trying again, and draws plans B
  on the briefs of the first try;
- `walls-forge`: tries B with one cell, then writes its own `apts/<first apartment>@B/brief.json` (the apartment's
  brief of today's walls under the option's id) and draws plans B on the option folders;
- `walls-today`: A keeps today's walls (no walls/A.json; plans A on the apartments' own briefs), B moves one cell
  (tried, plans B on the option's briefs);
- `walls-sneak` (a job without the permission): writes walls/A.json and draws its ordinary plans (the runner ignores
  the folder).

The core and outside rectangles of `walls-core` come from MESSAGE.md as `WALLS-CORE-RECT:i0,j0,i1,j1` and
`WALLS-OUTSIDE-RECT:i0,j0,i1,j1`; the step into an apartment outside the job as `WALLS-OUT-RECT:i0,j0,i1,j1` (taken
for the second apartment of the job).
"""
import json
import os
import re
import subprocess
import sys

TOKENS = ("walls-two", "walls-type", "walls-core", "walls-stale", "walls-forge", "walls-today", "walls-sneak")
FORMAT = "stc-studio-next-walls@1"
EXTEND = {"east": (2, 1), "west": (0, -1), "down": (3, 1), "up": (1, -1)}   # which corner of the rect a further cell moves


def run_tool(*args):
    r = subprocess.run([sys.executable, os.path.join("tools", args[0] + ".py"), *args[1:]], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL)
    return r.returncode, r.stdout + r.stderr


def dump(path, obj):
    d = os.path.dirname(path)
    if d:
        os.makedirs(d, exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, indent=1)


def first_step(show_out):
    """(direction, step) of the first ready-made step `show` printed."""
    m = re.search(r"Ready-made steps for k = 1: (east|west|down|up) (\{.*?\})[;.]", show_out)
    if not m:
        raise SystemExit("fake_walls: show printed no ready-made step:\n" + show_out[-2000:])
    return m.group(1), json.loads(m.group(2))


def cells(direction, step, k):
    """The step moving the wall by `k` cells in `direction`."""
    s = json.loads(json.dumps(step))
    i, sign = EXTEND[direction]
    s["rect"][i] += sign * (k - 1)
    return s


def rect_of(msg, name):
    m = re.search(name + r":(-?\d+),(-?\d+),(-?\d+),(-?\d+)", msg)
    return [int(x) for x in m.groups()] if m else None


def walls_file(letter, frm, ops, why="The fake moves the wall to give the first apartment more room."):
    dump(os.path.join("walls", f"{letter}.json"), {"format": FORMAT, "from": frm, "ops": ops, "why": why,
                                                    "apartments": {}})


def act(tokens, report, S, say, plan_of, msg):
    """The fake's walls behaviour for `tokens`; changes `report` in place. True when it wrote the plans itself."""
    toks = set(tokens) & set(TOKENS)
    if not toks:
        return False
    apts = list(S["apartments"])
    W = S.get("walls") or {}
    frm = W.get("from") or "S1"
    if "walls-sneak" in toks:
        walls_file("A", frm, [{"op": "take", "apartment": apts[0], "rect": [0, 0, 0, 0]}])
        say(tool="Write", inp={"file_path": os.path.abspath(os.path.join("walls", "A.json"))})
        return False

    def tool(*args):
        say(tool="Bash", inp={"command": "python tools/" + args[0] + ".py " + " ".join(args[1:])})
        code, out = run_tool(*args)
        report["worked"].append(f"{' '.join(args)}: exit {code}: {out.strip()[-1500:]}")
        return code, out

    def brief(folder):
        with open(os.path.join("apts", folder, "brief.json"), encoding="utf-8") as fh:
            return json.load(fh)

    def plans(letter, on_option=True, check=False):
        for a in apts:
            folder = f"{a}@{letter}" if on_option else a
            b = brief(folder)
            plan = plan_of(b, letter)
            path = os.path.join("plans", a, f"{letter}.layout.json")
            dump(path, plan)
            say(tool="Write", inp={"file_path": os.path.abspath(path)})
            if check:
                tool("check", folder, path.replace(os.sep, "/"))
            report["designs"][f"{a}/{letter}"] = {"format": "floorplan-designer-design-report@1", "brief_id": b["id"], "variant": letter,
                                                  "outcome": "plan", "concept": plan["concept"], "items": [],
                                                  "walls": f"drawn on {folder}"}
        for a in apts:
            d = next((x for x in report["done"] if x["apartment"] == a), None)
            if d is None:
                report["done"].append({"apartment": a, "what": "fake plans on moved walls", "plans": [letter]})
            else:
                d["plans"].append(letter)

    code, out = tool("walls", "show")
    if code != 0:
        return True
    direction, step = first_step(out)
    one, two = cells(direction, step, 1), cells(direction, step, 2)
    if "walls-two" in toks:
        walls_file("A", frm, [one], "One cell more for the first apartment.")
        walls_file("B", frm, [two], "Two cells more for the first apartment.")
        tool("walls", "try", "A")
        tool("walls", "try", "B")
        plans("A", check=True)
        plans("B", check=True)
    if "walls-type" in toks:
        walls_file("A", frm, [{"op": "type", "apartment": step["apartment"], "type": "4r"}, one])   # 4r: not the type of the first apartment (F1-03, 2r)
        tool("walls", "try", "A")
        plans("A", on_option=False)
    if "walls-core" in toks:
        rects = {"A": rect_of(msg, "WALLS-CORE-RECT"), "B": rect_of(msg, "WALLS-OUTSIDE-RECT"), "C": rect_of(msg, "WALLS-OUT-RECT")}
        for k, rc in rects.items():
            if rc is None:
                continue
            who = apts[1] if k == "C" else apts[0]
            walls_file(k, frm, [{"op": "take", "apartment": who, "rect": rc}])
            tool("walls", "try", k)
    if "walls-stale" in toks:
        walls_file("B", frm, [one])
        tool("walls", "try", "B")
        walls_file("B", frm, [two], "Changed after the try: two cells.")
        plans("B")
    if "walls-forge" in toks:
        walls_file("B", frm, [one])
        tool("walls", "try", "B")
        own = brief(apts[0])
        dump(os.path.join("apts", f"{apts[0]}@B", "brief.json"), dict(own, id=brief(f"{apts[0]}@B")["id"]))
        plans("B")
    if "walls-today" in toks:
        plans("A", on_option=False)
        walls_file("B", frm, [one])
        tool("walls", "try", "B")
        plans("B")
    return True
