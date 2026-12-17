"""A fake agent for the fast adapt task's tests (`stc_studio/adaptfast.py`): started by the job runner through the
adapter path like Claude Code, in the job's agent folder, printing Claude's stream-json events. No real agent is called.

    python fake_adapt_agent.py <role> <model> --prompt P [--session-id S | --resume S | --no-session-persistence] ...

It does what the fast adapt task asks: two drawings of the job's apartment in `attempts/<apt>/`, drawing 1 without the
bedroom's door (not valid), drawing 2 a whole valid plan of the test building's F2-02; one `python tools/try.py` call
through the job's wrapper; drawing 2 handed in as `plans/<apt>/A.layout.json`; two sentences at the end. Its behaviour
changes with `FAKE:<word>` tokens in the job's instructions (they reach it in its first message):

- `nohandin`: tries the drawings and ends without handing one in;
- `untried`: writes the drawings and ends, no try and no plan;
- `handbad`: hands in drawing 1 (not valid); when the runner resumes it with the check's failures it hands in drawing 2
  as attempt 3; with `stubborn` it hands in drawing 1 again;
- `stall`: after the try it sleeps for 60 s (the task's time limit ends it); `stall-first`: it sleeps before it
  writes anything;
- `report`: also writes a `report.json` of its own (the studio's report replaces it).

Every start is appended as one JSON line to `$FAKE_JOB_RECORD` (when set): {job, role, argv, prompt, resumed}.
"""
import json
import os
import re
import subprocess
import sys
import time

role, model = sys.argv[1], sys.argv[2]
rest = sys.argv[3:]


def arg(name):
    return rest[rest.index(name) + 1] if name in rest and rest.index(name) + 1 < len(rest) else None


PROMPT = arg("--prompt") or ""
RESUMED = arg("--resume")
SESSION = RESUMED or arg("--session-id") or f"fake-{os.getpid()}"
job = json.load(open(os.path.join("..", "job.json"), encoding="utf-8"))
APT = job["apartments"][0]["id"]
tokens = set(re.findall(r"FAKE:([a-z-]+)", job.get("instructions") or ""))
n_msg = [0]


def emit(ev):
    print(json.dumps(ev), flush=True)


def say(text=None, tool=None, inp=None):
    n_msg[0] += 1
    content = [{"type": "text", "text": text}] if text else [{"type": "tool_use", "id": f"t{n_msg[0]}", "name": tool, "input": inp or {}}]
    emit({"type": "assistant", "message": {"id": f"msg_{n_msg[0]}", "content": content, "usage": {"input_tokens": 100, "output_tokens": 10}}})


def result(text):
    emit({"type": "result", "subtype": "success", "is_error": False, "total_cost_usd": 0.02, "duration_ms": 900, "num_turns": 3,
          "result": text, "usage": {"input_tokens": 1000, "output_tokens": 100}, "session_id": SESSION})


def dump(path, obj):
    if os.path.dirname(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, indent=1)
    say(tool="Write", inp={"file_path": os.path.abspath(path)})


def door(room, frm, a, b):
    return [{"room": room, "from": frm, "at": a}, {"room": room, "from": frm, "at": b}]


def good(concept):
    b = json.load(open(os.path.join("apts", APT, "brief.json"), encoding="utf-8"))
    return {"shape_id": b["id"], "variant": "A", "adapted_from": "J1-A", "concept": concept,
            "legend": {"c": "Corridor", "d": "Bathroom", "k": "Open kitchen", "l": "Living room", "b": "Bedroom"},
            "grid": ["ccddddkkkkkkk"] * 4 + ["cccccclllllll"] * 2 + ["bbbbbblllllll"] * 6,
            "doors": door("c", "entrance", [0.5, 12], [1.5, 12]) + door("d", "c", [2.5, 8], [3.5, 8]) + door("b", "c", [0.5, 6], [1.5, 6]),
            "open": [{"rooms": ["c", "l"], "at": [6, 6.5]}, {"rooms": ["c", "l"], "at": [6, 7.5]}]
            + [{"rooms": ["k", "l"], "at": [x + 0.5, 8]} for x in range(6, 13)]}


def bad():
    p = good("the bedroom without its door")
    p["doors"] = [d for d in p["doors"] if d["room"] != "b"]
    return p


rec = os.environ.get("FAKE_JOB_RECORD")
if rec:
    with open(rec, "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"job": job["id"], "role": role, "model": model, "argv": rest, "prompt": PROMPT, "resumed": bool(RESUMED)}) + "\n")
emit({"type": "system", "subtype": "init", "session_id": SESSION, "model": model, "cwd": os.getcwd()})

att = os.path.join("attempts", APT)
if RESUMED:                                   # the repair round: the check's failures came as the next message
    n = 3
    plan = bad() if "stubborn" in tokens else good("the bedroom's door put back on the hall")
    dump(os.path.join(att, f"{n}.layout.json"), plan)
    cmd = f"python tools/try.py {APT} attempts/{APT}/{n}.layout.json"
    say(tool="Bash", inp={"command": cmd})
    subprocess.run(cmd.split(), capture_output=True, text=True, encoding="utf-8")
    dump(os.path.join("plans", APT, "A.layout.json"), plan)
    result("Repaired: the bedroom has its door again. Nothing else changed.")
    sys.exit(0)

if "stall-first" in tokens:
    say("I think first.")
    time.sleep(60)
dump(os.path.join(att, "1.layout.json"), bad())
dump(os.path.join(att, "2.layout.json"), good("hall at the entrance, bedroom and living room on the facade"))
if "untried" in tokens:
    result("I wrote two drawings.")
    sys.exit(0)
cmd = f"python tools/try.py {APT} attempts/{APT}/1.layout.json attempts/{APT}/2.layout.json"
say(tool="Bash", inp={"command": cmd})
r = subprocess.run(cmd.split(), capture_output=True, text=True, encoding="utf-8")
with open("try_output.txt", "w", encoding="utf-8") as fh:
    fh.write(f"exit {r.returncode}\n{r.stdout}\n{r.stderr}")
if "stall" in tokens:
    say("I think about it for a long time.")
    time.sleep(60)
if "report" in tokens:
    dump("report.json", {"asked": "my own report", "done": [], "worked": [], "did_not_work": [], "summary": "The agent's own summary."})
if "nohandin" in tokens:
    result("Both drawings are tried.")
    sys.exit(0)
dump(os.path.join("plans", APT, "A.layout.json"), bad() if "handbad" in tokens else good("hall at the entrance, bedroom and living room on the facade"))
result("The apartment now has a hall, a bathroom and an open kitchen. The living room gave four rows to the kitchen.")
