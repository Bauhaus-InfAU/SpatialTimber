"""Approved project checks of criteria lines, judged on stored facts (decision IN108; handover H343).

A project check is a script a studio agent wrote for one criteria line in the project toolbox form (DP23:
`measure(brief, plan, line)` returning a dict with `met`, run only behind the studio's guard, `sandbox/ptool.py`), tried
on the archive and approved by the architect (`stc_studio.criteria_checks`). Once approved, the line carries it
(`x["check"]`, see `linestate.project_check_of`) and the judge of stored facts (`compliance.Judge`) asks it for every
interior, so the archive check, Floor's furnishable share and the fill's `own_filter` all use it.

What the check reads (`check_input`): the brief and the plan as stored in the facts, the plan with one more key,
`measured`, the tools' measurements of that plan: per room its letter, type, floor inside the walls (`area_m2`, what the
size rules read since AP49), cells and their area on the wall centre lines, clear width, corners, aspect, facade length,
windows and doors; the apartment's type and floor inside the walls; the zones (a loggia) with area and depth.

Values are kept per check and per reading of the line (its numbers): `<values dir>/<line key>.json`,
`{format, check, line, values: {<input key>: {value, error, refused, timed_out}}}`, the input key the sha256 of the
brief and the plan as handed to the check. A value missing there is computed in one guarded batch (`RUN`, the studio's
`toolbox.run_batch`) and kept. A check that cannot give a verdict (an error, refused, no `met`) counts as not met, with
its reason: never as met.
"""
from __future__ import annotations

import hashlib
import json
import os
import threading
from pathlib import Path

VALUES_FORMAT = "stc-project-check-values@1"
G = 0.625
_LOCK = threading.RLock()


def _canon(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def measured_of(facts: dict) -> dict:
    """The tools' measurements of a plan as a project check reads them (module docstring)."""
    m = ((facts.get("meas") or {}).get("m")) or {}
    rooms = []
    for r in m.get("rooms") or []:
        p2 = r.get("plan2") or {}
        rooms.append({"letter": r.get("char"), "type": r.get("type"),
                      "area_m2": p2.get("clear_area_m2", r.get("area_m2")),
                      "cells": r.get("cells"), "cell_area_m2": r.get("area_m2"),
                      "width_m": p2.get("clear_width_m"), "corners": r.get("corners"), "aspect": p2.get("clear_aspect", r.get("aspect")),
                      "facade_m": round((r.get("facade_grids") or 0) * G, 6), "windows": r.get("windows_wm1"),
                      "n_doors": r.get("n_doors"), "entered_from": r.get("entered_from"), "kitchen_kind": p2.get("kitchen_kind")})
    a = m.get("apartment") or {}
    zones = []
    for z in ((facts.get("zones") or {}).get("judged") or []):
        zones.append({"letter": z.get("char"), "type": z.get("type"), "area_m2": z.get("area_m2"), "depth_m": z.get("depth_m")})
    return {"note": ("the tools' measurements of this plan: area_m2 is the floor inside the walls (what the size rules read), "
                     "cell_area_m2 the cells on the wall centre lines; widths in m"),
            "apartment": {"type": a.get("type"), "n_rooms": a.get("n_rooms"),
                          "area_m2": round(sum(x["area_m2"] or 0 for x in rooms), 6)},
            "rooms": rooms, "zones": zones}


def check_input(facts: dict) -> tuple[dict, dict]:
    """(brief, plan with `measured`) a project check gets for stored facts."""
    plan = dict(facts.get("plan") or {})
    plan["measured"] = measured_of(facts)
    return facts.get("brief") or {}, plan


def line_key(line: dict) -> str:
    return hashlib.sha256(_canon(line)).hexdigest()[:16]


def input_key(brief: dict, plan: dict) -> str:
    return hashlib.sha256(_canon([brief, plan])).hexdigest()[:24]


def line_arg(x: dict, params: list) -> dict:
    """The `line` a check's `measure` gets (as `toolbox.line_of`): {title, numbers, params}."""
    from . import designfiles as DF
    import re
    nums = DF.numbers(x) if x else []
    out = {}
    for prm in params or []:
        i = prm.get("index")
        v = None
        if isinstance(i, int) and 0 <= i < len(nums):
            m = re.search(r"-?\d+(?:[.,]\d+)?", str(nums[i]))
            v = float(m.group(0).replace(",", ".")) if m else None
        out[prm.get("name")] = v if v is not None else prm.get("default")
    return {"title": (x or {}).get("title"), "numbers": nums, "params": out}


def verdict(doc: dict | None, output: dict | None) -> tuple[bool | None, str]:
    """(met, words) of one value document: met True or False from the answer's `met` (or a flag headline); None with the
    reason when the check gave no verdict."""
    if doc is None:
        return None, "no value"
    if doc.get("error") or doc.get("refused") or doc.get("timed_out"):
        return None, "the check could not run: " + str(doc.get("error") or ("refused by the guard" if doc.get("refused") else "time limit"))[:200]
    v = doc.get("value")
    if isinstance(v, dict) and isinstance(v.get("met"), bool):
        return v["met"], _shown(v, output)
    h = (output or {}).get("headline")
    hv = v.get(h) if isinstance(v, dict) and h else v
    if (output or {}).get("kind") == "flag" and isinstance(hv, bool):
        return hv, _shown(v, output)
    return None, "the check gave no verdict (no field met)"


def _shown(v, output) -> str:
    h = (output or {}).get("headline")
    if isinstance(v, dict) and h and h != "met" and h in v and not isinstance(v[h], (dict, list)):
        x = v[h]
        x = f"{round(x, 2):g}" if isinstance(x, float) else str(x)
        return f"{h} {x}{(' ' + output['unit']) if (output or {}).get('unit') else ''}"
    if isinstance(v, dict) and isinstance(v.get("words"), str):
        return v["words"][:160]
    return ""


def run_batch(tool_file, items: list[dict], work_dir) -> dict:
    """The guarded run of a check on `items` ({key, brief, plan, line}): the studio's `toolbox.run_batch`."""
    from stc_studio import toolbox as TB
    return TB.run_batch(tool_file, items, work_dir, timeout_s=TB.BATCH_S + 0.05 * len(items) + 60.0)


RUN = run_batch     # tests may put a fake here


class Values:
    """The kept values of one check under one reading of its line (module docstring)."""

    def __init__(self, check: dict, line: dict):
        self.check, self.line = check, line
        self.path = Path(check["values"]) / f"{line_key(line)}.json"
        self.values: dict = {}
        try:
            doc = json.loads(self.path.read_bytes().decode("utf-8"))
            if doc.get("check") == check.get("sha256"):
                self.values = dict(doc.get("values") or {})
        except (OSError, ValueError):
            pass

    def get(self, key: str):
        return self.values.get(key)

    def compute(self, items: list[dict]) -> int:
        """Compute the values of `items` ({key, brief, plan}) not kept yet, in one guarded batch; returns how many."""
        todo = [dict(it, line=self.line) for it in items if it["key"] not in self.values]
        todo = list({it["key"]: it for it in todo}.values())
        if not todo:
            return 0
        f = Path(self.check["file"])
        if not f.is_file() or (self.check.get("sha256") and hashlib.sha256(f.read_bytes()).hexdigest() != self.check["sha256"]):
            for it in todo:
                self.values[it["key"]] = {"value": None, "error": "the check's file is missing or differs from the approved one"}
            return len(todo)
        work = (Path(self.check["values"]) / "work" / f"{os.getpid()}_{threading.get_ident()}").resolve()
        ans = RUN(f, todo, work)
        got = {it.get("key"): it for it in ans.get("items") or []}
        for it in todo:
            r = got.get(it["key"])
            if r is None:
                r = {"value": None, "error": "; ".join(ans.get("problems") or []) or "the check gave no answer",
                     "timed_out": bool(ans.get("timed_out"))}
            self.values[it["key"]] = {k: r.get(k) for k in ("value", "error", "refused", "timed_out")}
        self.save()
        return len(todo)

    def save(self) -> None:
        with _LOCK:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(f".{os.getpid()}.tmp")
            tmp.write_bytes(json.dumps({"format": VALUES_FORMAT, "check": self.check.get("sha256"), "tag": self.check.get("tag"),
                                        "line": self.line, "values": self.values}, ensure_ascii=False).encode("utf-8"))
            os.replace(tmp, self.path)
