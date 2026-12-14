"""A fake design agent for the studio's design-run tests (H038): started by `stc floorplan start` through the same
adapter path as Claude Code and Codex (an adapter of kind `command` in an agent list the test writes), in its run folder.
No real agent is ever called.

    python fake_design_agent.py <role> <behaviour> [<release folder>]

Behaviours:
- `ok`: the designer writes a plan on the brief's own outline (the rows above the middle a living room, the rows below a
  bedroom, the entrance on the brief's default entrance, one door between the two rooms) and a design report that
  records what the run gave it (`seen`: the message, the existing designs with their roles and instructions); the
  reviewer writes a review report whose verdict on the first ticked criterion differs from the designer's on purpose.
- `hold`: as `ok`, but the designer first waits until `<release folder>/<brief id>` or `<release folder>/all` exists
  (at most 120 s), so a test can hold runs in their slots; it writes its process id to `<release folder>/<brief id>.<variant>.pid`.
- `nothing`: the designer writes nothing and ends with exit code 1.
The last line of its output is a JSON line with cost and time, as a plain adapter reads it.
"""
import json
import os
import re
import sys
import time

role, behaviour = sys.argv[1], sys.argv[2]
release = sys.argv[3] if len(sys.argv) > 3 else None
S = json.load(open(os.path.join("tools", "settings.json"), encoding="utf-8"))
V = S["variant"]
brief = json.load(open("brief.json", encoding="utf-8"))
BID = brief["id"]


def ticked(f):
    out = []
    for line in open(os.path.join("design", f + ".md"), encoding="utf-8"):
        m = re.match(r"^- \[[xX]\].*<!--\s*id:\s*([A-Za-z0-9_.:-]+)\s*-->", line)
        if m:
            out.append(m.group(1))
    return out


def plan_of(b):
    rows = b["outline"]["rows"]
    H, W = len(rows), len(rows[0])
    inside = [(x, H - 1 - k) for k, r in enumerate(rows) for x, ch in enumerate(r) if ch == "."]
    ys = sorted({y for _, y in inside})
    mid = ys[len(ys) // 2]
    room = {c: ("l" if c[1] >= mid else "b") for c in inside}
    if len(set(room.values())) < 2:
        room = {c: "l" for c in inside}
    grid = []
    for k in range(H):
        y = H - 1 - k
        grid.append("".join(room.get((x, y), "#") for x in range(W)))
    doors = []
    for s in b.get("default_entrance") or []:
        ax, ay = s
        if float(ax).is_integer():          # a side on the line x = ax: the inside cell lies left or right
            cells = [(int(ax) - 1, int(ay - 0.5)), (int(ax), int(ay - 0.5))]
        else:
            cells = [(int(ax - 0.5), int(ay) - 1), (int(ax - 0.5), int(ay))]
        c = next((c for c in cells if c in room), None)
        if c is not None:
            doors.append({"room": room[c], "from": "entrance", "at": [ax, ay]})
    for (x, y), r in sorted(room.items()):
        if r == "b" and room.get((x, y + 1)) == "l":
            doors.append({"room": "b", "from": "l", "at": [x + 0.5, y + 1]})
            break
    legend = {"l": "Living room", "b": "Bedroom"} if "b" in room.values() else {"l": "Living room"}
    return {"shape_id": BID, "variant": V, "concept": f"fake plan {V}: living room above, bedroom below", "legend": legend,
            "grid": grid, "doors": doors}


if role == "designer":
    if behaviour == "nothing":
        sys.exit(1)
    if behaviour == "hold":
        with open(os.path.join(release, f"{BID}.{V}.pid"), "w") as fh:
            fh.write(str(os.getpid()))
        t0 = time.time()
        while not (os.path.exists(os.path.join(release, BID)) or os.path.exists(os.path.join(release, "all"))):
            if time.time() - t0 > 120:
                sys.exit(2)
            time.sleep(0.2)
    plan = plan_of(brief)
    if any(e.get("role") == "adapt" for e in brief.get("existing_designs") or []):
        plan["adapted_from"] = next(e["name"] for e in brief["existing_designs"] if e.get("role") == "adapt")
    with open(os.path.join("plans", f"{V}.layout.json"), "w", encoding="utf-8") as fh:
        json.dump(plan, fh, indent=1)
    seen = {"message": open("MESSAGE.md", encoding="utf-8").read(),
            "existing": [{"name": e.get("name"), "role": e.get("role"), "instructions": e.get("instructions")}
                         for e in brief.get("existing_designs") or []]}
    report = {"format": "floorplan-designer-design-report@1", "brief_id": BID, "variant": V,
              "agent": {"kind": "fake", "model": None}, "outcome": "plan", "message_read": "The message was read.",
              "concept": plan["concept"], "strategy": "fake strategy: split the outline at its middle row",
              "worked": ["the split is simple"], "did_not_work": [{"what": "a hall", "why": "the fake draws none"}],
              "attempts": [{"n": 1, "idea": "split", "result": "fake", "changed": "-"}], "seen": seen, "items": []}
    for f, st in (("criteria", "met"), ("goals", "reported"), ("strategies", "followed")):
        report["items"] += [{"file": f, "id": i, "status": st, "how": "judgement", "evidence": "fake"} for i in ticked(f)]
    with open(os.path.join("plans", f"{V}.design.json"), "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=1)
else:
    items = []
    for f in ("criteria", "goals"):
        for k, i in enumerate(ticked(f)):
            v = ("met" if f == "criteria" else "reported")
            if f == "criteria" and k == 0:
                v = "not met"      # a deliberate disagreement with the designer
            items.append({"file": f, "id": i, "verdict": v, "how": "judgement", "evidence": "fake review"})
    rep = {"format": "floorplan-designer-review-report@1", "brief_id": BID, "variant": V, "agent": {"kind": "fake"},
           "verdict": "rejected", "message": {"answered": "yes", "how": "judgement", "evidence": "fake"}, "items": items,
           "measures": {}, "summary": "fake review: the first criterion is not met"}
    with open(os.path.join("plans", f"{V}.review.json"), "w", encoding="utf-8") as fh:
        json.dump(rep, fh, indent=1)
print(json.dumps({"cost_usd": 0.01 if role == "designer" else 0.02, "duration_s": 1.5, "tokens": 1234}))
