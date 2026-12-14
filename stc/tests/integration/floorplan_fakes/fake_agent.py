"""A fake design agent for the tests of `stc floorplan` (no real agent is ever called).

    python fake_agent.py <role> <behaviour>

Runs in its run folder (the current folder), as an adapter of kind `command` starts it. Behaviours:

- `ok`: the designer copies the known plan of C243 (`two_room_valid.layout.json` next to this file; valid on the wall centre
  lines, not inside the walls since AP49) to
  `plans/<V>.layout.json`, checks it with the folder's own `python tools/check.py` and `tools/picture.py`, and writes a
  design report with one item per ticked line (the checker's verdict where it gives one); the reviewer checks the plan with `tools/check.py --json` and writes a
  review report whose verdict on `min-room-area` differs on purpose (so the comparison has one difference).
- `encodings`: as `ok`, but the plan is written with a UTF-8 byte-order mark and the design report in Windows code page 1252 (with m2 as the superscript character).
- `badjson`: as `ok`, but the plan is no JSON in any encoding.
- `noplan`: the designer writes only a design report with outcome `no plan`.
- `nothing`: the designer writes nothing.
- `sleep`: the agent starts a child process that sleeps and sleeps itself (for the stop test); it writes its own and its
  child's process id to `pids.txt`.

The last line of its output is a JSON line with cost and time, as a plain adapter reads it.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
role, behaviour = sys.argv[1], sys.argv[2]
S = json.load(open(os.path.join("tools", "settings.json"), encoding="utf-8"))
V = S["variant"]


def ticked(f):
    out = []
    for line in open(os.path.join("design", f + ".md"), encoding="utf-8"):
        m = re.match(r"^- \[[xX]\].*<!--\s*id:\s*([A-Za-z0-9_.:-]+)\s*-->", line)
        if m:
            out.append(m.group(1))
    return out


def tool(*args):
    r = subprocess.run([sys.executable, *args], capture_output=True, text=True, encoding="utf-8", errors="replace")
    print(r.stdout[-3000:])
    return r


if behaviour == "sleep":
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(300)"])
    with open("pids.txt", "w") as fh:
        fh.write(f"{os.getpid()} {child.pid}\n")
    time.sleep(300)
    sys.exit(0)

if role == "designer":
    if behaviour == "nothing":
        sys.exit(1)
    report = {"format": "floorplan-designer-design-report@1", "brief_id": json.load(open("brief.json", encoding="utf-8"))["id"],
              "variant": V, "agent": {"kind": "fake", "model": None}, "message_read": "The message was read.",
              "concept": "fake", "strategy": "fake", "worked": [], "did_not_work": [], "attempts": [], "items": []}
    if behaviour == "noplan":
        report["outcome"] = "no plan"
    else:
        plan = json.load(open(os.path.join(HERE, "two_room_valid.layout.json"), encoding="utf-8"))
        plan["variant"] = V
        with open(os.path.join("work", "a1.json"), "w", encoding="utf-8") as fh:
            json.dump(plan, fh)
        tool(os.path.join("tools", "check.py"), os.path.join("work", "a1.json"))
        verdicts = {(x["file"], x["id"]): x["verdict"] for x in json.loads(tool(os.path.join("tools", "check.py"), os.path.join("work", "a1.json"), "--json").stdout)["lines"]}
        tool(os.path.join("tools", "picture.py"), os.path.join("work", "a1.json"))
        shutil.copyfile(os.path.join("work", "a1.json"), os.path.join("plans", f"{V}.layout.json"))
        report["outcome"] = "plan"
        for f, st in (("criteria", "met"), ("goals", "reported"), ("strategies", "followed")):
            report["items"] += [{"file": f, "id": i, "status": verdicts.get((f, i)) or st, "how": "tool", "evidence": "fake"} for i in ticked(f)]
    with open(os.path.join("plans", f"{V}.design.json"), "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=1)
    if behaviour == "encodings":     # H183: what some Codex models wrote: the plan with a byte-order mark, the report in Windows code page 1252
        lay = os.path.join("plans", f"{V}.layout.json")
        with open(lay, "rb") as fh:
            raw = fh.read()
        with open(lay, "wb") as fh:
            fh.write(bytes([0xEF, 0xBB, 0xBF]) + raw)
        report["concept"] = "Wohnraum 21 m" + chr(0xB2) + ", Bad 7 m" + chr(0xB2) + " (caf" + chr(0xE9) + ")"
        with open(os.path.join("plans", f"{V}.design.json"), "wb") as fh:
            fh.write(json.dumps(report, indent=1, ensure_ascii=False).replace(chr(10), chr(13) + chr(10)).encode("cp1252"))
    if behaviour == "badjson":
        with open(os.path.join("plans", f"{V}.layout.json"), "wb") as fh:
            fh.write(bytes([0xEF, 0xBB, 0xBF]) + b"{ not json at all")
else:
    r = tool(os.path.join("tools", "check.py"), os.path.join("plans", f"{V}.layout.json"), "--json")
    c = json.loads(r.stdout)
    items = []
    for x in c["lines"]:
        v = x["verdict"] or ("reported" if x["file"] == "goals" else "met")
        if x["id"] == "min-room-area":
            v = "met" if v == "not met" else "not met"      # a deliberate difference, whatever the tools say
        items.append({"file": x["file"], "id": x["id"], "verdict": v, "how": x["how"], "evidence": x["why"] or ""})
    rep = {"format": "floorplan-designer-review-report@1", "brief_id": c["brief_id"], "variant": V, "agent": {"kind": "fake"},
           "verdict": "rejected", "message": {"answered": "yes", "how": "judgement", "evidence": "fake"}, "items": items,
           "measures": {}, "summary": "fake review"}
    with open(os.path.join("plans", f"{V}.review.json"), "w", encoding="utf-8") as fh:
        json.dump(rep, fh, indent=1)
print(json.dumps({"cost_usd": 0.01 if role == "designer" else 0.02, "duration_s": 1.5, "tokens": 1234}))
