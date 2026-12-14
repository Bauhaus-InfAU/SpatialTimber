"""The fake check job's work (H343, IN108): what a studio agent writes for the line "Kitchen at least 8 m²".

`act(tokens, say)` in the job's agent folder: `scripts/kitchen.py` (`measure(brief, plan, line)`: the floor inside the
walls of every kitchen or open kitchen zone of `plan["measured"]` against the line's first number, `met` true without a
kitchen), `tool_proposal.json` serving the job's line with three tests worked out from the samples (the first three
samples by name, their values computed here the way the script does), then `python tools/try_check.py
scripts/kitchen.py` once (its output into `try_check_output.txt`). `check-bad`: the first test expects a wrong value;
`check-none`: no proposal, a report saying why.
"""
import json
import os
import subprocess
import sys

SCRIPT = '''def measure(brief, plan, line):
    need = float(line["params"].get("min_m2") or 8.0)
    rooms = [r for r in plan["measured"]["rooms"] if r["type"] in ("Kitchen", "Open kitchen")]
    if not rooms:
        return {"met": True, "kitchen_m2": None, "words": "no kitchen"}
    low = min(r["area_m2"] for r in rooms)
    return {"met": low >= need - 1e-9, "kitchen_m2": round(low, 3), "words": "kitchen %.2f m2, at least %g asked" % (low, need)}
'''


def value(sample, need=8.0):
    rooms = [r for r in sample["plan"]["measured"]["rooms"] if r["type"] in ("Kitchen", "Open kitchen")]
    if not rooms:
        return {"met": True}
    low = min(r["area_m2"] for r in rooms)
    return {"met": low >= need - 1e-9, "kitchen_m2": round(low, 3)}


def act(tokens, say):
    line = json.load(open("line.json", encoding="utf-8"))
    if "check-none" in tokens:
        with open("report.md", "w", encoding="utf-8") as fh:
            fh.write("The line asks for something the plan does not hold, so no check is proposed.\n")
        return
    os.makedirs("scripts", exist_ok=True)
    with open(os.path.join("scripts", "kitchen.py"), "w", encoding="utf-8") as fh:
        fh.write(SCRIPT)
    names = sorted(os.listdir("samples"))[:3]
    tests = []
    for n in names:
        s = json.load(open(os.path.join("samples", n), encoding="utf-8"))
        tests.append({"design": s["key"], "expect": value(s), "tolerance": 0.01, "why": "worked out from the kitchen's floor"})
    if "check-bad" in tokens:
        tests[0]["expect"] = {"met": not tests[0]["expect"]["met"]}
    prop = {"name": "kitchen_min", "title": "Kitchen floor", "explains": "It takes the floor inside the walls of every kitchen. "
            "It compares the smallest with the line's number.", "serves": {"file": "criteria", "id": line["id"]},
            "script": "scripts/kitchen.py", "params": [{"index": 0, "name": "min_m2", "unit": "m2", "default": 8}],
            "output": {"headline": "kitchen_m2", "unit": "m2", "kind": "number", "better": "higher"}, "aggregate": "lowest",
            "tests": tests}
    with open("tool_proposal.json", "w", encoding="utf-8") as fh:
        json.dump(prop, fh, indent=1)
    say(tool="Bash", inp={"command": "python tools/try_check.py scripts/kitchen.py"})
    r = subprocess.run([sys.executable, os.path.join("tools", "try_check.py"), "scripts/kitchen.py"], capture_output=True, text=True,
                       encoding="utf-8")
    with open("try_check_output.txt", "w", encoding="utf-8") as fh:
        fh.write(f"exit {r.returncode}\n" + r.stdout + r.stderr)
    with open("report.md", "w", encoding="utf-8") as fh:
        fh.write("The check compares the smallest kitchen's floor inside the walls with the line's number.\n")
