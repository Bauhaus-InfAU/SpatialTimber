"""What the tools make of a set of design files (H192, task 7; the architect, chat 2026-11-22: "i want a system which is
transparent so that i do not expect my lines to be considered but in background everything is silently dropped"):
`stc floorplan status [--design <folder>] [--against <folder or git revision>] [--json]`.

Text only (no plan, no furniture, no index): per line of criteria, goals, strategies and measures whether a script
checks it (the rule or measure and the numbers it uses, a measures line's target) or the agents judge it (and why),
or it is not read (unticked); per row and cell of the table "Room types" the value read and what uses it, or why it is
not read; the file-level facts that change behaviour (a format line absent, the table absent, the zone list, the
effective rule set id); and one summary line on top, so that nothing is dropped without being named. `diff` gives only
what changed between two versions of the files.

It lives in its own module because it reads the tools' own maps (`tools.CRITERIA_RULES`, `GOAL_MEASURES`,
`MEASURE_IDS`), and `designfiles` and `roomtypes` must stay free of an import of `tools`.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

from . import designfiles as DF
from . import roomtypes as RT

# the format lines that may be absent (IN28, IN34): what then applies
FORMAT_LINES = {
    "layout-on-grid": "the grid rule still applies (a file without the line keeps it)",
    "complete-layout": "the app check parse still applies (every room of a known type)",
    "legacy-point-door": "the app check DOOR still applies",
}
RULE_WORDS = {"GRID": "the cell form on the grid", "MAXAREA": "the maxima of the room types", "OKDEF": "the open kitchen's definition",
              "ZONE": "the zone check", "ZONEPART": "the zone check", "parse": "the app check parse"}
USERS = {"counts": ("programme-rooms", "R1"), "allowed": ("programme-rooms", "R1"), "min_area": ("min-room-area", "R2"),
         "min_width": ("min-room-width", "R3"), "max_area": ("max-room-area", "MAXAREA")}


def _title(x: dict) -> str:
    return (x.get("title") or "").rstrip(".") or DF.label(x)


def _criteria_line(x: dict, TL) -> dict:
    out = {"file": "criteria", "id": DF.label(x), "title": _title(x), "ticked": x["ticked"], "state": None, "by": None, "numbers": None,
           "why": None, "target": None}
    if not x["ticked"]:
        return dict(out, state="not read", why="unticked: no rule")
    st, why = DF.line_status(x)
    if st == "judge":
        return dict(out, state="agents", why=why)
    if x["id"] in TL.CRITERIA_NO_TOOL:
        return dict(out, state="agents", why=TL.CRITERIA_NO_TOOL[x["id"]])
    rules = TL.CRITERIA_RULES.get(x["id"], ([], [], ""))[0]
    rd = DF.read_line(x)
    if rd.get("table"):
        col = RT.TABLE_LINES[x["id"]]
        nums = f"the table Room types ({'the count columns' if col == 'counts' else RT.SIZE_WORDS[col]})"
        if x["id"] == "programme-rooms":
            nums += f", exactly {rd['kitchens']} kitchen" if rd["kitchens"] is not None else ", the kitchens counted like any row"
    elif rd.get("values") is not None:
        nums = ", ".join(DF.numbers(x)) + " (the line's own)"
    else:
        nums = ", ".join(DF.TOOL_NUMBERS.get(("criteria", x["id"])) or []) or None
    if x["id"] in TL.ZONE_LINES:
        z, part = TL.ZONE_LINES[x["id"]]
        nums = f"{z}: {part}"
    by = ", ".join(RULE_WORDS.get(r, r) for r in rules)
    return dict(out, state="script", by=by, numbers=nums, why=rd.get("note"))


def _other_line(x: dict, f: str, TL) -> dict:
    out = {"file": f, "id": DF.label(x), "title": _title(x), "ticked": x["ticked"], "state": None, "by": None, "numbers": None, "why": None,
           "target": None}
    if f == "measures":
        t = DF.target_of(x)
        out["target"] = t["words"] if t else "no target"
    if not x["ticked"]:
        return dict(out, state="not read", why="unticked: not reported")
    if f == "strategies":
        return dict(out, state="agents", why="a strategy guides the design; no script reads it")
    st, why = DF.line_status(x)
    if st == "judge":
        return dict(out, state="agents", why=why)
    if f == "goals":
        ms = TL.GOAL_MEASURES.get(x["id"])
        if not ms:
            return dict(out, state="agents", why="no measure reports this goal")
        return dict(out, state="script", by="measures " + ", ".join(ms[0]), numbers=", ".join(DF.numbers(x)) or None)
    if x["id"] not in TL.MEASURE_IDS:
        return dict(out, state="agents", why="no measure computes this line")
    return dict(out, state="script", by=f"measure {x['id']}", numbers=", ".join(DF.numbers(x)) or None)


def _table_cells(files: dict, zl: dict | None) -> list[dict]:
    """[{row, column, value, used_by | None, why}] of every non-empty cell of the table (and its problems)."""
    tbl = next((x["room_types"] for x in files.get("criteria") or [] if x.get("room_types") is not None), None)
    if tbl is None:
        return []
    ticked = {x["id"] for x in DF.ticked(files, "criteria")}
    out = []
    bad = {(p["row"], p["column"]): p["text"] for p in tbl["problems"]}
    heads = [RT._heading(h) for h in tbl["columns"]]
    for r in tbl["rows"]:
        for h in heads:
            k = h["kind"]
            if k in (None, "type"):
                continue
            col = h["text"]
            if (r["name"], col) in bad:
                out.append({"row": r["name"], "column": col, "value": None, "used_by": None, "why": bad[(r["name"], col)]})
                continue
            if k == "count":
                v = r["counts"].get(h["apts"][0])
                val = RT._count_text(v) if v else None
                kind = "counts"
            elif k == "allowed":
                val, kind = ("[x]" if r["allowed"] else "[ ]"), "allowed"
            elif k in RT.SIZES:
                v = r["sizes"][k].get((h["apts"] or ["*"])[0])
                if not isinstance(v, float):
                    continue
                val, kind = f"{v:g}", k
            elif k in ("outdoor", "living_area"):
                v = r[k]
                if v is None:
                    continue
                val, kind = ("yes" if v else "no"), k
            else:
                continue
            if r["type"] is None:                  # a zone row
                if kind in ("counts", "allowed"):
                    use, why = ("programme-rooms (the zone count)" if "programme-rooms" in ticked else None), \
                               (None if "programme-rooms" in ticked else "programme-rooms is unticked: no count is checked")
                    if kind == "allowed":
                        use, why = "the zone list (a zone type not ticked is not in force)" if zl and zl.get("missing") else None, \
                                   (None if zl and zl.get("missing") else "not read: the zone list zones.md decides which zone types are in force")
                elif kind == "max_area":
                    use, why = None, "not read: the zone check has no maximum"
                elif zl and zl.get("missing"):
                    use, why = "the zone check", None
                else:
                    use, why = None, "not read: the zone check reads the zone list zones.md"
            else:
                if kind in ("outdoor", "living_area"):
                    use, why = None, "not read: a room type is indoor and counts toward the living area"
                else:
                    lid, rule = USERS[kind]
                    if lid in ticked:
                        use, why = f"{lid} ({rule})", None
                    else:
                        use, why = None, f"not read: {lid} is unticked, so no rule"
            out.append({"row": r["name"], "column": col, "value": val, "used_by": use, "why": why})
    return out


def read(files: dict, zones: dict | None = None) -> dict:
    """What the tools make of the design files `files` (`designfiles.load`) and the zone list `zones` (`zones.load`;
    None: the master copy's): {summary, facts, lines, table, ruleset}."""
    from . import tools as TL
    from . import zones as Z
    zl = TL.zone_list(zones if zones is not None else Z.load(), files)
    lines = []
    for f in DF.FILES:
        for x in files.get(f) or []:
            lines.append(_criteria_line(x, TL) if f == "criteria" else _other_line(x, f, TL))
    facts = []
    for m in files.get("missing") or []:
        facts.append(f"{m} is missing: none of its lines is read" + (" (the master copy's ticks give the rule set)" if m == "criteria.md" else ""))
    ids = {x["id"] for x in files.get("criteria") or []}
    if "criteria.md" not in (files.get("missing") or []):
        for lid, then in FORMAT_LINES.items():
            if lid not in ids:
                facts.append(f"{lid}: line absent: {then}")
        if not TL.grid_in_force(files):
            facts.append(f"{TL.GRID_LINE} is unticked: the plan need not lie on the grid, and the checker reads only the cell form, so the "
                         "agents judge every criterion")
    tbl = TL.table_of(files) if "criteria.md" not in (files.get("missing") or []) else None
    if tbl is None:
        facts.append("the table Room types is absent: the numbers come from the lines, the zone types from the zone list")
    else:
        facts += [f"table: {p['text']}" for p in tbl["problems"]] + [f"table: {n}" for n in tbl["notes"]]
    facts.append(f"zone list: {zl.get('source')}" + (" (from the table Room types)" if tbl is not None and zl.get("source", "").startswith("criteria.md") else ""))
    facts += [f"zone list note: {n}" for n in zl.get("notes") or []]
    rs = TL.effective_ruleset(files)
    facts.append(f"effective rule set: {rs['ruleset']}")
    cells = _table_cells(files, zl)
    n_s = sum(1 for x in lines if x["state"] == "script")
    n_a = sum(1 for x in lines if x["state"] == "agents")
    off = [f"{x['file']}:{x['id']}" for x in lines if x["state"] == "not read"]
    why_of = {}
    for c in cells:
        if c["used_by"] is None:
            w = (c["why"] or "").split(": ", 1)[-1]
            why_of[w] = why_of.get(w, 0) + 1
    unread = sum(why_of.values())
    summary = (f"{n_s} lines checked by scripts, {n_a} judged by the agents, {len(off)} not read"
               + (": " + ", ".join(off) if off else "")
               + (f"; {unread} table cells not read ({'; '.join(f'{n} x {w}' for w, n in why_of.items())})" if unread else ""))
    return {"summary": summary, "facts": facts, "lines": lines, "table": cells, "ruleset": rs["ruleset"]}


def text(st: dict) -> str:
    L = [st["summary"], ""]
    L += [f"- {f}" for f in st["facts"]]
    cur = None
    for x in st["lines"]:
        if x["file"] != cur:
            cur = x["file"]
            L += ["", f"{cur}.md:"]
        box = "[x]" if x["ticked"] else "[ ]"
        if x["state"] == "script":
            s = f"checked by a script: {x['by']}" + (f"; numbers: {x['numbers']}" if x["numbers"] else "")
        elif x["state"] == "agents":
            s = f"judged by the agents: {x['why']}"
        else:
            s = f"not read: {x['why']}"
        if x["target"] is not None:
            s += f"; target: {x['target']}"
        if x["state"] == "script" and x["why"]:
            s += f" ({x['why']})"
        L.append(f"  {box} {x['id']} ({x['title']}): {s}")
    if st["table"]:
        L += ["", "table Room types:"]
        for c in st["table"]:
            if c["value"] is None:
                L.append(f"  {c['row']} / {c['column']}: not read: {c['why']}")
            elif c["used_by"]:
                L.append(f"  {c['row']} / {c['column']}: {c['value']}, used by {c['used_by']}")
            else:
                L.append(f"  {c['row']} / {c['column']}: {c['value']}, {c['why']}")
    return "\n".join(L) + "\n"


# --------------------------------------------------------------------------------------------- two versions ---

def _flat(st: dict) -> dict[str, str]:
    """{key: what the tools read} for `diff`, in the order of the status."""
    out = {}
    for x in st["lines"]:
        key = x["id"] if x["file"] == "criteria" else f"{x['file']}:{x['id']}"
        key = f"{key} ({x['title']})" if x["title"] and x["title"] != x["id"] else key
        if x["state"] == "script":
            v = f"checked by a script ({x['by']}" + (f"; {x['numbers']}" if x["numbers"] else "") + ")"
        elif x["state"] == "agents":
            v = f"judged by the agents ({x['why']})"
        else:
            v = f"not read ({x['why']})"
        out[("line", x["file"], x["id"])] = (key, v)
        if x["target"] is not None:
            out[("target", x["file"], x["id"])] = (f"{x['title']}: target", x["target"])
    for c in st["table"]:
        v = (f"{c['value']}" + (f", used by {c['used_by']}" if c["used_by"] else f", {c['why']}")) if c["value"] is not None else f"not read: {c['why']}"
        out[("cell", c["row"], c["column"])] = (f"{c['row']} {c['column']}", v)
    for fct in st["facts"]:
        k = fct.split(":", 1)[0]
        if fct.startswith("zone list: "):
            out[("fact", "zones")] = ("zone list", "the table Room types" if fct.endswith("(from the table Room types)") else "zones.md")
        elif fct.startswith("effective rule set"):
            out[("fact", "ruleset")] = ("effective rule set", fct.split(": ", 1)[1])
        elif k in FORMAT_LINES:
            out[("line", "criteria", k)] = (k, "line absent: " + FORMAT_LINES[k])
        elif fct.startswith("the table Room types is absent"):
            out[("fact", "table")] = ("the table Room types", "absent: the numbers come from the lines and the zone list")
        else:
            out[("fact", fct)] = ("file", fct)
    return out


def diff(a: dict, b: dict) -> list[str]:
    """The differences in what the tools read between two statuses (`read`), as "what: before -> after"."""
    fa, fb = _flat(a), _flat(b)
    out = []
    for k in list(fa) + [k for k in fb if k not in fa]:
        va, vb = fa.get(k), fb.get(k)
        if va is not None and vb is not None and va[1] == vb[1]:
            continue
        name = (va or vb)[0]
        if k[0] == "fact" and k[1] not in ("ruleset", "table", "zones"):
            out.append(f"{'+' if va is None else '-'} {name}: {(vb or va)[1]}")
            continue
        before = va[1] if va else ("line absent" if k[0] == "line" else "none" if k[0] != "cell" else "no cell")
        after = vb[1] if vb else ("line removed" if k[0] == "line" else "no target" if k[0] == "target" else "none" if k[0] != "cell" else "no cell")
        out.append(f"{name}: {before} -> {after}")
    return out


# ----------------------------------------------------------------------------------------------- loading ---

def load_revision(rev: str, design_dir) -> tuple[dict, dict | None]:
    """(files, zones) of the design folder `design_dir` (inside the repo) as git revision `rev` holds them."""
    from .. import config
    from . import zones as Z
    root = config.library_root()
    rel = Path(design_dir).resolve().relative_to(root.resolve()).as_posix()
    out = {"missing": []}

    def show(path: str) -> str | None:
        r = subprocess.run(["git", "-C", str(root), "show", f"{rev}:./{path}"], capture_output=True)
        return r.stdout.decode("utf-8") if r.returncode == 0 else None
    for f in DF.FILES:
        t = show(f"{rel}/{f}.md")
        if t is None:
            out[f] = []
            out["missing"].append(f"{f}.md")
        else:
            out[f] = DF.parse(t, f)
    zt = show(f"{rel}/zones.md") or show(f"{Path(rel).parent.as_posix()}/zones.md")
    zl = Z.parse(zt, f"{rev}:zones.md") if zt is not None else None
    return out, zl


def zones_for(design_dir) -> dict:
    """The zone list beside a design folder: `<folder>/zones.md`, else `<folder>/../zones.md`, else the master copy."""
    from . import zones as Z
    d = Path(design_dir)
    for p in (d / "zones.md", d.parent / "zones.md"):
        if p.is_file():
            return Z.load(p)
    return Z.load()
