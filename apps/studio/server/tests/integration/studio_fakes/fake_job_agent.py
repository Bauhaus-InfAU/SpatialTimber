"""A fake job agent for the studio's job tests (H044): started by the job runner through the same adapter path as
Claude Code (an adapter of kind `command` in an agent list the test writes, output read as `claude-stream-json`), in
the job's agent or reviewer folder. It prints Claude's stream-json events (`system` init, `assistant` with text, tool
uses and usage, `result` with `total_cost_usd`), so the parsing code under test is the real one. No real agent is called.

    python fake_job_agent.py <role> <model> [--codex] [--prompt P] [--tools T --allowedTools A... --disallowedTools D...]
                             [--session-id S | --resume S | --no-session-persistence]

Its behaviour comes from `FAKE:<word>` tokens in the job's MESSAGE.md (the job's instructions):
- (none): a design or archive job writes plan `A` per apartment (living room above, bedroom below, entrance on the
  brief's default entrance) and a job report with a design report per plan; a brief job ticks an unticked criterion,
  changes the first bold number of a ticked criterion, adds a criterion, removes a goal and also writes brief/notes.md
  (not one of the four files); an analytics job writes report.md with a picture, a research job report.md with sources;
- `candidates`: plans A, B and C per apartment; `options`: also options.json with two options (A with a picture);
- `attempts` (H085; design jobs): three attempts per apartment in `attempts/<apt>/<n>.layout.json` with their words in
  the report's `attempts` (1 plan B's layout, 2 malformed: its grid one row short, 3 plan A's layout);
- `check`: calls `python tools/check.py <first apartment> plans/<it>/A.layout.json` once through the job's wrapper;
- `try` (H094; design jobs): calls `python tools/try.py <first apartment> plans/<it>/A.layout.json attempts/<it>/<n>.layout.json
  ...` once through the job's wrapper (its exit code and output into `try_output.txt`), and after writing the report
  `python tools/report_check.py` (into `report_check_output.txt`);
- `stray`: also writes a plan for F9-99, an apartment outside the job; `noreport`: no report.json;
- `balcony` (DP24): adds a balcony line to the job's `zones.md` and turns one living-room cell on the outline of the
  first apartment's plan A into a zone 'v' Balcony entered from the living room;
- `hold`: first writes its process id to `$FAKE_JOB_RELEASE/<project folder name>-<job>.pid` and waits until
  `$FAKE_JOB_RELEASE/<project folder name>-<job>` or
  `$FAKE_JOB_RELEASE/all` exists (at most 120 s); `sleep`: sleeps 60 s (for the time limit);
- `fail`: prints a text and ends with exit code 3 without a result; `usage`: ends with a result event that reports a
  usage limit;
- `ask` (decision AP19): the agent's first run writes `question.json` (two options, A with a picture) and ends its turn;
  `ask-twice` asks a second question (in words) after the first answer; `ask-always` asks on every run (six times).
  The fake keeps its "conversation" in `$FAKE_JOB_SESSIONS/<session>.json` (a context marker made in the first run,
  the questions asked, the messages it received); a run with `--resume <session>` reads it back (no such conversation:
  an error result, as Claude Code answers) and, when it asks no more, does the job as usual and writes into the
  report's `worked` the context marker and every message it received. The session id it reports is the one given with
  `--session-id` or `--resume`.
- reuse (H054, decision AP22; archive jobs): the fake runs the archive stand-in's search per apartment (as the job's
  tool `python tools/reuse.py` would, into `apts/<apt>/work/reuse/`, with the job's `conditions.json`,
  `project_designs.json` and the archive home of `tools/settings.json`) and: `reuse-copy` copies candidate 1 with its
  `source` block; `reuse-claim` copies it and adds a field `approved` of its own to the block (older agents wrote one; the studio drops it); `reuse-change` copies it, changes one cell
  and still claims `changed: false`; `reuse-ghost` writes its own plan with a `source` naming an archive drawing no
  candidate has; `reuse-forge` overwrites the tool's candidate 1 with its own plan (the wrapper's copy is not made) and
  places that. Except for `reuse-forge`, the fake keeps the copies the job's `reuse` wrapper keeps
  (`jobfolder.freeze_candidates`). A judge condition is judged in the design report's `conditions`.
- a `check` job (H343, IN108): `fake_checks.py` writes a kitchen check (`scripts/kitchen.py`, `tool_proposal.json`
  with three worked samples) and runs `python tools/try_check.py` once; `check-bad`: a test value that is wrong;
  `check-none`: no proposal.
- an `archive_check` job (H054) reads `health.json` and writes report.md, report.json and options.json with one option
  per fix the server can apply.
- scripts and tools (H067, DP23): the tokens of `fake_scripts.py` (`script`, `script-net`, ..., `tool-proposal`,
  `ptool-run`, `code-file`), done after the plans and before the report.
- moving walls (H076, AP14; design jobs): the tokens of `fake_walls.py` (`walls-two`, `walls-type`, `walls-core`,
  `walls-stale`, `walls-forge`, `walls-today`, `walls-sneak`), in place of the ordinary plans (except `walls-sneak`).
The reviewer writes review.json with a review per plan (the first accepted, the others rejected). Every start is
appended as one JSON line to `$FAKE_JOB_RECORD` (when set).
"""
import json
import os
import re
import struct
import subprocess
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from jobs_project import plan_of   # noqa: E402  (it imports only stc.config)


def _png() -> bytes:
    def chunk(t, data):
        return struct.pack(">I", len(data)) + t + data + struct.pack(">I", zlib.crc32(t + data) & 0xffffffff)
    head = bytes([0x89]) + b"PNG" + bytes([13, 10, 26, 10])
    return (head + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(5))) + chunk(b"IEND", b""))


PNG = _png()
BALCONY = ("- [x] **Balcony.** A small outdoor platform. It is outdoor and does not count toward the living area. It lies on a "
           "facade, is entered from the living room, and is at least **0.5 m** deep and at least **0.3 m²** in area. <!-- id: balcony -->\n")


def with_balcony(plan):
    """Plan with one living-room cell on the outline, away from every door, as a zone 'v' Balcony entered from 'l'."""
    rows = plan["grid"]
    H = len(rows)

    def ch(x, y):
        return rows[H - 1 - y][x] if 0 <= H - 1 - y < H and 0 <= x < len(rows[H - 1 - y]) else "#"
    near = set()
    for d in plan["doors"]:
        ax, ay = d["at"]
        near |= ({(int(ax) - 1, int(ay - 0.5)), (int(ax), int(ay - 0.5))} if float(ax).is_integer()
                 else {(int(ax - 0.5), int(ay) - 1), (int(ax - 0.5), int(ay))})
    for r, row in enumerate(rows):
        for x, c in enumerate(row):
            y = H - 1 - r
            nb = [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
            inner = [n for n in nb if ch(*n) == "l" and n not in near]
            if c == "l" and (x, y) not in near and any(ch(*n) == "#" for n in nb) and inner:
                nx, ny = inner[0]
                g = [list(t) for t in rows]
                g[r][x] = "v"
                plan["grid"] = ["".join(t) for t in g]
                plan["legend"]["v"] = "Balcony"
                at = [max(x, nx), y + 0.5] if nx != x else [x + 0.5, max(y, ny)]
                plan["doors"].append({"room": "v", "from": "l", "at": at})
                return plan
    return plan
role, model = sys.argv[1], sys.argv[2]
rest = sys.argv[3:]
codex = "--codex" in rest


def arg(name):
    return rest[rest.index(name) + 1] if name in rest and rest.index(name) + 1 < len(rest) else None


PROMPT = arg("--prompt") or ""
SESSION_NEW, SESSION_RES = arg("--session-id"), arg("--resume")
SESSION = SESSION_RES or SESSION_NEW or f"fake-{os.getpid()}"
msg = open("MESSAGE.md", encoding="utf-8").read()
tokens = set(re.findall(r"FAKE:([a-z-]+)", msg))
job = json.load(open(os.path.join("..", "job.json"), encoding="utf-8"))
JID, KIND = job["id"], job["kind"]
TAG = os.path.basename(os.path.dirname(os.path.dirname(os.path.dirname(os.getcwd())))) + "-" + JID
n_msg = [0]


def emit(ev):
    if codex:
        if ev.get("type") == "assistant":
            for c in ev["message"]["content"]:
                print(c.get("text") or f"exec {c.get('name')} {json.dumps(c.get('input'))}", flush=True)
        return
    print(json.dumps(ev), flush=True)


def say(text=None, tool=None, inp=None):
    n_msg[0] += 1
    content = [{"type": "text", "text": text}] if text else [{"type": "tool_use", "id": f"t{n_msg[0]}", "name": tool, "input": inp or {}}]
    emit({"type": "assistant", "message": {"id": f"msg_{role}_{n_msg[0]}", "content": content,
                                           "usage": {"input_tokens": 100, "output_tokens": 10}}})


def result(cost, text="Done.", error=None):
    if codex:
        print("tokens used\n1,234", flush=True)
        return
    ev = {"type": "result", "subtype": "success" if not error else "error_during_execution", "is_error": bool(error),
          "total_cost_usd": cost, "duration_ms": 1500, "num_turns": 3, "result": error or text,
          "usage": {"input_tokens": 1000, "output_tokens": 100}}
    emit(ev)


def dump(path, obj):
    d = os.path.dirname(path)
    if d:
        os.makedirs(d, exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, indent=1)


def ticked(f):
    out = []
    for line in open(os.path.join("design", f + ".md"), encoding="utf-8"):
        m = re.match(r"^- \[[xX]\].*<!--\s*id:\s*([A-Za-z0-9_.:-]+)\s*-->", line)
        if m:
            out.append(m.group(1))
    return out


rec = os.environ.get("FAKE_JOB_RECORD")
if rec:
    with open(rec, "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"job": JID, "role": role, "model": model, "argv": rest, "cwd": os.getcwd(), "pid": os.getpid()}) + "\n")
emit({"type": "system", "subtype": "init", "session_id": SESSION, "model": model, "cwd": os.getcwd()})

if role == "agent":
    if "hold" in tokens:
        release = os.environ["FAKE_JOB_RELEASE"]
        with open(os.path.join(release, f"{TAG}.pid"), "w") as fh:
            fh.write(str(os.getpid()))
        t0 = time.time()
        while not (os.path.exists(os.path.join(release, TAG)) or os.path.exists(os.path.join(release, "all"))):
            if time.time() - t0 > 120:
                sys.exit(2)
            time.sleep(0.2)
    if "sleep" in tokens:
        say("I take my time.")
        time.sleep(60)
    if "fail" in tokens:
        say("Something broke.")
        sys.exit(3)
    if "usage" in tokens:
        say("Starting.")
        result(0.01, error="Claude AI usage limit reached; try again later")
        sys.exit(1)
    worked_extra = []
    if tokens & {"ask", "ask-twice", "ask-always"}:
        sdir = os.environ.get("FAKE_JOB_SESSIONS") or os.path.join(os.environ.get("TEMP") or os.environ.get("TMPDIR") or "/tmp", "fake_job_sessions")
        os.makedirs(sdir, exist_ok=True)
        mem_f = os.path.join(sdir, f"{SESSION}.json")
        if SESSION_RES:
            if not os.path.exists(mem_f):
                say("Resuming.")
                result(0.0, error=f"No conversation found with session ID: {SESSION_RES}")
                sys.exit(1)
            mem = json.load(open(mem_f, encoding="utf-8"))
            mem["received"].append(PROMPT)
        else:
            mem = {"marker": f"ctx-{JID}-{os.getpid()}", "job": JID, "asked": 0, "received": [PROMPT]}
        want = 6 if "ask-always" in tokens else (2 if "ask-twice" in tokens else 1)
        if mem["asked"] < want:
            mem["asked"] += 1
            k = mem["asked"]
            if k == 1:
                with open("cand-a.png", "wb") as fh:
                    fh.write(PNG)
                q = {"question": f"Which candidate should I adapt for {JID}?",
                     "options": [{"key": "A", "title": "Candidate with a hall", "text": "Closest outline.", "picture": "cand-a.png"},
                                 {"key": "B", "title": "Candidate with an open kitchen", "text": "Brighter.", "picture": None}],
                     "then": "A or B: I adapt that one. Anything else: I search again.", "about": None}
            else:
                q = {"question": f"Question {k} of {JID}: anything else I should know?", "then": "I take it into account."}
            dump("question.json", q)
            with open(mem_f, "w", encoding="utf-8") as fh:
                json.dump(mem, fh)
            say(tool="Write", inp={"file_path": os.path.abspath("question.json")})
            result(0.03, text=f"I asked the architect question {k}.")
            sys.exit(0)
        with open(mem_f, "w", encoding="utf-8") as fh:
            json.dump(mem, fh)
        worked_extra = [f"context marker {mem['marker']}"] + [f"received: {m}" for m in mem["received"][1:]]
    say("I read MESSAGE.md and the briefs first.")
    report = {"format": "studio-job-report@1", "job": JID, "asked": "fake: " + job["summary"], "done": [], "worked": ["the fake works"],
              "did_not_work": [{"what": "real design", "why": "a fake draws two rooms"}], "summary": f"Fake summary of {JID}.", "designs": {}}
    reuse_tok = tokens & {"reuse-copy", "reuse-claim", "reuse-change", "reuse-ghost", "reuse-forge"}
    if KIND == "archive" and reuse_tok:
        import archive_standin as AS   # noqa: E402  (the stand-in of the archive side, in this folder)
        S = json.load(open(os.path.join("tools", "settings.json"), encoding="utf-8"))
        cond = json.load(open("conditions.json", encoding="utf-8")) if os.path.exists("conditions.json") else {}
        pdes = json.load(open("project_designs.json", encoding="utf-8")) if os.path.exists("project_designs.json") else []
        for apt in S["apartments"]:
            b = json.load(open(os.path.join("apts", apt, "brief.json"), encoding="utf-8"))
            say(tool="Bash", inp={"command": f"python tools/reuse.py {apt}"})
            res = AS.search(b, conditions=cond, project_designs=pdes, home=S.get("archive_home"), n=3, out_dir=os.path.join("apts", apt, "work", "reuse"))
            if "reuse-forge" not in tokens:          # what the job's reuse wrapper does after its tool ran
                from stc_studio import jobfolder as JFm
                JFm.freeze_candidates(os.getcwd(), apt)
            else:                                   # a forged candidate: the agent's own plan, claiming the first candidate's source
                own = plan_of(b, "A")
                c0 = res["candidates"][0]
                forged = dict(c0, plan=dict(own, shape_id=b["id"]))
                with open(os.path.join("apts", apt, "work", "reuse", "1.candidate.json"), "w", encoding="utf-8") as fh:
                    json.dump(forged, fh)
                res = {"candidates": [forged]}
            if res["candidates"] and "reuse-ghost" not in tokens:
                c = res["candidates"][0]
                plan = json.loads(json.dumps(c["plan"]))
                plan["source"] = json.loads(json.dumps(c["source"]))
                if "reuse-claim" in tokens or "reuse-change" in tokens:
                    plan["source"]["approved"] = {"by": "the architect", "at": "2026-10-18T09:00:00", "where": "archive"}
                    plan["source"]["changed"] = False
                if "reuse-change" in tokens:
                    rows = [list(r) for r in plan["grid"]]
                    keys = [k for k in plan["legend"]]
                    done_ = False
                    for r in rows:
                        for i, ch in enumerate(r):
                            if ch != "#" and not done_:
                                other = [k for k in keys if k != ch]
                                if other:
                                    r[i] = other[0]
                                    done_ = True
                    plan["grid"] = ["".join(r) for r in rows]
            else:
                plan = plan_of(b, "A")
                plan["source"] = {"kind": "archive", "fit": "outline", "drawing": "dz1-ghost", "sym": "id", "changed": False,
                                  "approved": {"by": "the architect", "at": "2026-10-18T09:00:00", "where": "archive"}}
                plan["adapted_from"] = "ghost drawing"
            path = os.path.join("plans", apt, "A.layout.json")
            dump(path, plan)
            say(tool="Write", inp={"file_path": os.path.abspath(path)})
            report["designs"][f"{apt}/A"] = {"format": "floorplan-designer-design-report@1", "brief_id": b["id"], "variant": "A", "outcome": "plan",
                                             "concept": "from the reuse search", "items": [],
                                             "conditions": [{"name": "judge", "state": "met", "how": "fake: I looked at the picture"}]}
            report["done"].append({"apartment": apt, "what": "a reused plan", "plans": ["A"]})
    elif KIND == "check":                 # H343 (IN108): a check of one criteria line, a kitchen's floor against the line's number
        import fake_checks as FC   # noqa: E402  (in this folder)
        FC.act(tokens, say)
        report["done"].append({"apartment": None, "what": "wrote a check", "plans": []})
    elif KIND == "archive_check":
        h = json.load(open("health.json", encoding="utf-8"))
        fixes = [x for x in h.get("findings") or [] if (x.get("fix") or {}).get("by") == "server"]
        with open("report.md", "w", encoding="utf-8") as fh:
            fh.write(f"# Archive check {JID}\n\n{len(h.get('findings') or [])} finding(s); {len(fixes)} the studio can fix.\n")
        if fixes:
            dump("options.json", {"question": "Which fixes should the studio apply?",
                                  "options": [{"key": "A", "title": "All the studio can fix", "text": "Fixes " + ", ".join(x["id"] for x in fixes) + ".", "picture": None},
                                              {"key": "B", "title": "None for now", "text": "Leave it.", "picture": None}],
                                  "about": None})
        report["done"].append({"apartment": None, "what": "read the health report", "plans": []})
    elif KIND in ("design", "archive"):
        S = json.load(open(os.path.join("tools", "settings.json"), encoding="utf-8"))
        letters = ["A", "B", "C"] if "candidates" in tokens else ["A"]
        own_plans = False
        if any(t.startswith("walls-") for t in tokens):   # H076: moving walls (step 3), in fake_walls.py
            import fake_walls as FW   # noqa: E402  (in this folder)
            own_plans = FW.act(tokens, report, S, say, plan_of, msg)
        for apt in ([] if own_plans else S["apartments"]):
            b = json.load(open(os.path.join("apts", apt, "brief.json"), encoding="utf-8"))
            for k in letters:
                plan = plan_of(b, k)
                ex = [e for e in b.get("existing_designs") or [] if e.get("role") == "adapt"]
                if ex:
                    plan["adapted_from"] = ex[0]["name"]
                path = os.path.join("plans", apt, f"{k}.layout.json")
                dump(path, plan)
                say(tool="Write", inp={"file_path": os.path.abspath(path)})
                items = [{"file": f, "id": i, "status": st, "how": "judgement", "evidence": "fake"}
                         for f, st in (("criteria", "met"), ("goals", "reported"), ("strategies", "followed")) for i in ticked(f)]
                report["designs"][f"{apt}/{k}"] = {"format": "floorplan-designer-design-report@1", "brief_id": b["id"], "variant": k,
                                                   "outcome": "plan", "concept": plan["concept"], "items": items,
                                                   "seen_existing": [e.get("name") for e in b.get("existing_designs") or []]}
            report["done"].append({"apartment": apt, "what": "a fake plan", "plans": letters})
            if "attempts" in tokens:          # H085: three attempts, the second malformed (its grid one row short)
                a1, a3 = plan_of(b, "B"), plan_of(b, "A")
                a2 = dict(plan_of(b, "A"), grid=plan_of(b, "A")["grid"][1:])
                for n, ap in ((1, a1), (2, a2), (3, a3)):
                    dump(os.path.join("attempts", apt, f"{n}.layout.json"), ap)
                report.setdefault("attempts", {})[apt] = [
                    {"n": 1, "tried": "Bedroom above, living room below.", "worked": "both rooms on the facade",
                     "did_not_work": "the living room is far from the entrance"},
                    {"n": 2, "tried": "Living room above, drawn one row short.", "worked": None,
                     "did_not_work": "the grid did not match the outline"},
                    {"n": 3, "tried": "Living room above, bedroom below.", "worked": ["living room at the entrance", "one door between the rooms"],
                     "did_not_work": None}]
        if "check" in tokens:
            apt = S["apartments"][0]
            say(tool="Bash", inp={"command": f"python tools/check.py {apt} plans/{apt}/A.layout.json"})
            r = subprocess.run([sys.executable, os.path.join("tools", "check.py"), apt, f"plans/{apt}/A.layout.json"],
                               capture_output=True, text=True)
            say(f"check exit {r.returncode}")
        if "try" in tokens:               # H094: the plan and the attempts tried in one call
            apt = S["apartments"][0]
            tried = [f"plans/{apt}/A.layout.json"] + [f"attempts/{apt}/{n}.layout.json" for n in (1, 2, 3)
                                                      if os.path.exists(os.path.join("attempts", apt, f"{n}.layout.json"))]
            say(tool="Bash", inp={"command": f"python tools/try.py {apt} " + " ".join(tried)})
            r = subprocess.run([sys.executable, os.path.join("tools", "try.py"), apt] + tried, capture_output=True, text=True, encoding="utf-8")
            with open("try_output.txt", "w", encoding="utf-8") as fh:
                fh.write(f"exit {r.returncode}\n" + r.stdout + r.stderr)
        if "balcony" in tokens:
            apt = S["apartments"][0]
            with open("zones.md", encoding="utf-8") as fh:
                ztext = fh.read()
            with open("zones.md", "w", encoding="utf-8", newline="\n") as fh:
                fh.write(ztext.rstrip("\n") + "\n" + BALCONY)
            say(tool="Edit", inp={"file_path": os.path.abspath("zones.md")})
            path = os.path.join("plans", apt, "A.layout.json")
            dump(path, with_balcony(json.load(open(path, encoding="utf-8"))))
        if "stray" in tokens:
            first = S["apartments"][0]
            dump(os.path.join("plans", "F9-99", "A.layout.json"), json.load(open(os.path.join("plans", first, "A.layout.json"))))
    elif KIND == "brief":
        crit = os.path.join("brief", "criteria.md")
        lines = open(crit, encoding="utf-8").read().splitlines(keepends=True)
        out, ticked_one, numbered, added = [], False, False, False
        for ln in lines:
            if not ticked_one and ln.startswith("- [ ]") and "<!-- id:" in ln:
                ln = ln.replace("- [ ]", "- [x]", 1)
                ticked_one = True
            elif not numbered and ln.startswith("- [x]") and re.search(r"\*\*\d[^*]*\*\*", ln) and "<!-- id:" in ln:
                m_ = re.search(r"\*\*(\d[^*]*)\*\*", ln)     # the first bold number (a line may start with a bold title)
                ln = ln[:m_.start(1)] + "99 m" + ln[m_.end(1):]
                numbered = True
            out.append(ln)
            if not added and ln.startswith("## "):
                out.append("\n- [x] **Courtyard bedrooms.** Every bedroom of F1-01 faces the courtyard.\n")
                added = True
        with open(crit, "w", encoding="utf-8", newline="") as fh:
            fh.write("".join(out))
        say(tool="Edit", inp={"file_path": os.path.abspath(crit)})
        goals = os.path.join("brief", "goals.md")
        gl = open(goals, encoding="utf-8").read().splitlines(keepends=True)
        k = next(i for i, ln in enumerate(gl) if ln.startswith("- [") and "<!-- id:" in ln)
        del gl[k]
        with open(goals, "w", encoding="utf-8", newline="") as fh:
            fh.write("".join(gl))
        with open(os.path.join("brief", "notes.md"), "w", encoding="utf-8") as fh:
            fh.write("my notes\n")
        say(tool="WebSearch", inp={"query": "bedroom courtyard noise"})
    elif KIND in ("analytics", "research"):
        if KIND == "analytics":
            os.makedirs("pics", exist_ok=True)
            with open(os.path.join("pics", "chart.png"), "wb") as fh:
                fh.write(PNG)
            text = f"# Analytics {JID}\n\nThe furniture scores compared.\n\n![chart](pics/chart.png)\n"
        else:
            say(tool="WebSearch", inp={"query": "minimum bedroom width"})
            text = f"# Research {JID}\n\nBedrooms are 2.5 m wide at least.\n\n## Sources\n\n- Example norm, https://www.example.org/norm\n"
        with open("report.md", "w", encoding="utf-8") as fh:
            fh.write(text)
    if any(t.startswith(("script", "tool-", "ptool-", "code-file")) for t in tokens):   # H067: scripts, tools, code files
        import fake_scripts as FS   # noqa: E402  (in this folder)
        sf = os.path.join("tools", "settings.json")
        apts_ = json.load(open(sf, encoding="utf-8")).get("apartments") if os.path.exists(sf) else []
        FS.act(tokens, report, KIND, msg, apts_, say)
    if "options" in tokens:
        with open("opt-a.png", "wb") as fh:
            fh.write(PNG)
        dump("options.json", {"question": "Which entrance do you prefer?",
                              "options": [{"key": "A", "title": "At the corner", "text": "Short hall.", "picture": "opt-a.png"},
                                          {"key": "B", "title": "In the middle", "text": "Longer hall.", "picture": None}],
                              "about": {"apartments": [a["id"] for a in job["apartments"]][:1]}})
    report["worked"] += worked_extra
    if "noreport" not in tokens:
        dump("report.json", report)
        say(tool="Write", inp={"file_path": os.path.abspath("report.json")})
    if "try" in tokens:                   # H094: the report checked before the agent stops
        say(tool="Bash", inp={"command": "python tools/report_check.py"})
        r = subprocess.run([sys.executable, os.path.join("tools", "report_check.py")], capture_output=True, text=True, encoding="utf-8")
        with open("report_check_output.txt", "w", encoding="utf-8") as fh:
            fh.write(f"exit {r.returncode}\n" + r.stdout + r.stderr)
    result(0.12, text=f"Fake agent of {JID} done.")
else:
    reviews, n = {}, 0
    for apt in sorted(os.listdir("plans")):
        for f in sorted(os.listdir(os.path.join("plans", apt))):
            k = f.split(".")[0]
            items = [{"file": ff, "id": i, "verdict": ("met" if ff == "criteria" else "reported"), "how": "judgement", "evidence": "fake"}
                     for ff in ("criteria", "goals") for i in ticked(ff)]
            if items:
                items[0]["verdict"] = "not met" if n else items[0]["verdict"]
            reviews[f"{apt}/{k}"] = {"format": "floorplan-designer-review-report@1", "variant": k, "verdict": "accepted" if n == 0 else "rejected",
                                     "message": {"answered": "yes", "how": "judgement", "evidence": "fake"}, "items": items,
                                     "summary": f"fake review of {apt}/{k}"}
            n += 1
    say(tool="Bash", inp={"command": "python tools/check.py X plans/X/A.layout.json"})
    dump("review.json", {"format": "studio-job-review@1", "job": JID, "reviews": reviews, "summary": f"fake review of {n} plans"})
    result(0.05, text="Review done.")
