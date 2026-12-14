"""The design report filled by the tools (H193, T021 round 2): the items of every ticked line a tool judges or reports.

Round 1 (H190) showed that writing the design report took 17 to 33 % of a run and that 69 % of its items only repeated
the checker. So the designing agent now writes only its concept, its message to the architect, the outcome and the items
of the lines it judged itself (IN30, `how` `judgement`); the items of the lines a tool covers are written by the tools
from the check and the measures of the plan handed in:

    tool_items(check)                -> the items of every ticked line of criteria and goals the check covered (`how`
                                        `tool`, its verdict or value) or found not applicable (`how` `none`)
    left_to_agent(check, files)      -> the ticked lines no tool covered: the agent's to judge (criteria, goals) and
                                        every ticked strategy
    merge(report, check, measures, files, ...)
                                     -> the design report with the tool's items added for every line the agent left
                                        out; an item the agent wrote is kept as written (`filled_by_tool` names the
                                        tools' items, `left_open` the lines nobody reported on)

The tools write an item only where the agent wrote none, so a report that already holds every line (a run of round 1,
the fake agents of the tests) is unchanged apart from the two lists. `python tools/report.py <plan>` (the run folder's
tool, `stc floorplan report`) writes the merged report into `plans/<variant>.design.json` and prints the lines left to the
agent; the run (`run._finish`) merges again on the report handed in, so an agent that did not call the tool loses nothing.
"""
from __future__ import annotations

from . import designfiles as DF

FORMAT = "floorplan-designer-design-report@1"
BY_TOOL = "tools"


def tool_items(check: dict) -> list[dict]:
    """The items the tools can write: one per ticked line of criteria and goals the check covered or found not applicable."""
    out = []
    for ln in (check or {}).get("lines") or []:
        if ln.get("covered"):
            it = {"file": ln.get("file"), "id": ln.get("id"), "status": ln.get("verdict"), "how": "tool",
                  "tool": ln.get("tool") or "check.py", "evidence": ln.get("why"), "by": BY_TOOL}
            if ln.get("value") is not None:
                it["value"] = ln["value"]
            out.append(it)
        elif ln.get("verdict") == "not applicable":
            out.append({"file": ln.get("file"), "id": ln.get("id"), "status": "not applicable", "how": "none",
                        "evidence": ln.get("why"), "by": BY_TOOL})
    return out


def left_to_agent(check: dict, files: dict) -> list[dict]:
    """The ticked lines the tools leave to the agent: criteria and goals no tool covered (with the reason and the tool's
    value as a help), and every ticked strategy."""
    done = {(x["file"], x["id"]) for x in tool_items(check)}
    out = []
    for ln in (check or {}).get("lines") or []:
        if (ln.get("file"), ln.get("id")) not in done:
            e = {"file": ln.get("file"), "id": ln.get("id"), "why": ln.get("why")}
            if ln.get("tool_value") is not None:
                e["tool_value"] = ln["tool_value"]
            out.append(e)
    for x in DF.ticked(files, "strategies"):
        out.append({"file": "strategies", "id": DF.label(x), "why": "a strategy: say whether you followed it"})
    return out


def _key(it) -> tuple | None:
    return (it.get("file"), str(it.get("id"))) if isinstance(it, dict) else None


def merge(report: dict | None, check: dict, measures: dict | None, files: dict, *, brief_id=None, variant=None,
          agent: dict | None = None) -> dict:
    """The design report with the tools' items added where the agent wrote none (see the module text). `report`: what the
    agent wrote (None or {} when it wrote nothing); `measures`: the result of `tools.measure_plan`."""
    rep = dict(report or {})
    rep.setdefault("format", FORMAT)
    if brief_id is not None:
        rep.setdefault("brief_id", brief_id)
    if variant is not None:
        rep.setdefault("variant", variant)
    if agent and not isinstance(rep.get("agent"), dict):
        rep["agent"] = agent
    if not rep.get("outcome") and check.get("valid") is not None:
        rep["outcome"] = "plan" if check.get("valid") else "best attempt"
        rep["outcome_by"] = BY_TOOL
    items = [it for it in (rep.get("items") or []) if isinstance(it, dict)]
    have = {_key(it) for it in items}
    for it in items:                      # the agent's own items: judged unless it named a tool (IN30)
        if it.get("file") in ("criteria", "goals") and not it.get("how"):
            it["how"] = "judgement"
    added = [it for it in tool_items(check) if _key(it) not in have]
    rep["items"] = items + added
    # every item the tools wrote, now or earlier (`python tools/report.py` during the run marks its items the same way)
    rep["filled_by_tool"] = [f"{it['file']}:{it['id']}" for it in rep["items"] if it.get("by") == BY_TOOL]
    ticked = [(f, DF.label(x)) for f in ("criteria", "goals", "strategies") for x in DF.ticked(files, f)]
    now = {_key(it) for it in rep["items"]}
    rep["left_open"] = [f"{f}:{i}" for f, i in ticked if (f, i) not in now]
    if measures is not None:
        m = dict(measures.get("measures") or {})
        own = rep.get("measures") if isinstance(rep.get("measures"), dict) else {}
        rep["measures"] = dict(m, **{k: v for k, v in own.items() if k not in m})
    return rep


def text(rep: dict, left: list[dict]) -> str:
    n_tool = len(rep.get("filled_by_tool") or [])
    L = [f"design report: {len(rep.get('items') or [])} items, {n_tool} written by the tools"]
    if rep.get("left_open"):
        L.append("still to write by you (one item each, `how` `judgement` for criteria and goals, with your evidence):")
        why = {(x["file"], str(x["id"])): x for x in left}
        for k in rep["left_open"]:
            f, i = k.split(":", 1)
            x = why.get((f, i)) or {}
            L.append(f"- {k}: {x.get('why') or ''}" + (f" (tool value: {x['tool_value']})" if x.get("tool_value") is not None else ""))
    else:
        L.append("every ticked line has an item")
    for k in ("concept", "message"):
        if not rep.get(k):
            L.append(f"missing: `{k}` (yours to write)")
    return "\n".join(L)
