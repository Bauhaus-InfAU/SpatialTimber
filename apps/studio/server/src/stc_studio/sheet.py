"""The sheet of one studio job (DESIGN.md section 5; decision AP12): one frame for every kind, so the
page has one sheet for all jobs.

- `head`: id, kind, title, state, agent, model and effort (`agent_line`: "Claude Opus, effort high", decision AP25),
  the reviewer (only for a job with the review option, decision
  DP25; else null), time (the agents' working time; the time it waited for the architect's answer apart), cost (agent and
  reviewer apart; the agent's runs before and after a question together), tokens and activity while it works, error,
  problems;
- `questions`: the questions the job's agent asked the architect while it worked, with their answers (decision AP19);
- `result`: design and archive: the plans (picture, drawing placed in the building, concept, the tools' check (valid,
  target, `check` in words), the designing agent's outcome, furniture score, accepted, whether it fits the apartment's
  current outline with the reason it cannot be accepted (AP20); with a review also its verdict and the lines where the
  two reports differ), `review` (the job had one) and `checked` (the same in a sentence: "Checked by the tools; no
  review." for a job without one, DP25); brief: the changed lines with a conflict where the
  current brief no longer has the job's starting sentence; analytics and research: `report.md` with its pictures; any
  kind: its option card;
- `inputs`: led by the summary, then the instructions as sent, the apartments with their start, the comments used, the
  agent chosen and the one suggested with its reason, the brief as used (the frozen files, the lines that differ from
  today's brief marked);
- `report`: the job report (`report.json`, or the runner's minimal report);
- `details` (design, archive and edit, per plan): today's design sheet tabs (`design`, `review`, `compare`, `measures`,
  `lines`, `rooms`), built with the current studio's `measure_rows` (each value and detail with its code beside it:
  `value_code`, `detail_code`), `measure_room_names` and `_plain_name`.

The architect's own edits (kind `edit`, STEP2.md section 2): the head says "By hand" without cost; the result is
the plan as for a design job (Accept), checked by the tools without review; `inputs.edit` gives the design it started
from and the steps in words.

Project checks (STEP2.md section 5.3, H068): per plan with its measures `project_checks`, the verdict of each tool of the
project's toolbox serving a ticked criteria line ("the project's tool bedroom_size@1: met (9.4 m²)", `toolbox.check_entry`),
or in plain words why it could not run (refused by the guard, its time limit, an error) or that it is computing; beside
the tools' check, never changing `valid`, `target` or `check`. The same holds for `plan_flags`, the lines of the
studio's parts about a plan (EXTEND.md 3.4, E0; for example windows' clashes), `[{part, words, tone}]`.

Reuse (ARCHIVE.md section 1.6): per plan its
`source` (where it came from), `source_line` (the same in words: "From the archive: drawn by gpt-6-astra for A40-3S C057,
unchanged, mirrored") and `conditions` (each condition met, not met, or judged by the agent with its reason); the inputs
show the conditions. An archive check shows the counts of its health report.

Agents move apartment walls (step 3, STEP3.md section 4.3): a job allowed to move walls has `inputs.walls_line` (the
permission line, right after the summary; no other job has the field) and, with kept walls options, `result.walls` (`walls_proposals.sheet_block`: the
answer of `walls_proposal` without drawings). A plan row of a walls option is judged against its option's outline
(`walls_proposals.sheet_fit`): `fits` for its option and `why` "accept option B first" until the architect accepts the option;
`walls_option` names the option (None for any other plan).

Attempts (2026-10-20, H085): `result.attempts` lists the design attempts per apartment in order, each with its
drawing where its plan was well formed (`attempts_of`, from the runner's `result/attempts.json`); a task before attempts
had plans lists the attempts of its design reports in words.

Inputs as pictures (H085): `inputs.pictures` per apartment of the job: its outline with the entrance wall and fixed
parts (`outline_drawing`), the designs it starts from or must differ from, drawn, and for a walls job each kept option's
new outline (`input_pictures`).
"""
from __future__ import annotations

import re
from pathlib import Path

from stc.floorplan import designfiles as DF
from . import brieffiles as BF
from stc.floorplan import drawing as SD
from . import designs as DS
from . import jobs as J
from . import measures_now as MN
from . import perfunits as PU
from . import queue as Q
from . import texts as T
from . import words as WD


def _lines(text: str, file: str) -> dict:
    return {(b["id"] or f"line {b['line']}"): b for b in BF.items(BF.parse_file(text or "", file))}


def brief_as_used(frozen: dict, now: dict) -> list[dict]:
    """The frozen four files line by line, each marked where today's brief differs (another sentence, another tick, or
    the line gone)."""
    out = []
    for f in DF.FILES:
        n = f"{f}.md"
        cur = _lines(now.get(n, ""), f)
        rows = []
        for iid, b in _lines(frozen.get(n, ""), f).items():
            c = cur.get(iid)
            rows.append({"id": iid, "ticked": b["ticked"], "text": b["text"],
                         "differs": c is None or c["text"] != b["text"] or c["ticked"] != b["ticked"],
                         "now": None if c is None else {"ticked": c["ticked"], "text": c["text"]}})
        out.append({"file": f, "lines": rows})
    return out


def _local_words(lo) -> str:
    """A stretched interior's local edit in words (`parametric.local_words`); "" without one."""
    from . import parametric as PM
    return PM.local_words(lo)


def source_line(src: dict | None) -> str | None:
    """A plan's source in words, for the sheet (with its code where the sentence is one the table holds: `T.soft`)."""
    if not isinstance(src, dict) or not src.get("kind"):
        return None
    if src["kind"] == "new":
        if src.get("adapted_from"):
            return T.soft(f"A new design, adapted from {src['adapted_from']}.", "sheet.source.new.adapted", design=str(src["adapted_from"]))
        return T.soft("A new design.", "sheet.source.new")
    if src["kind"] == "stretched":   # H346, T027: an archive interior stretched to this outline
        b = src.get("bands") or {}
        n = sum(len(v or []) for v in b.values()) if isinstance(b, dict) else 0
        bits = [f"{n} band{'s' if n != 1 else ''} of 0.625 m" if n else None,
                "mirrored" if src.get("mirror") not in (None, "id") or src.get("mirrored") else None,
                _local_words(src.get("local")) or None,
                "checked in full before placing"]
        words = (f"Stretched from the archive: interior {str(src.get('drawing') or '')[:12]}, "
                 + ", ".join(x for x in bits if x) + ".")
        if bits[2]:          # (a local edit's own words: the sentence stays as it is)
            return words
        return T.soft(words, "sheet.source.stretched.bands" if n else "sheet.source.stretched", id=str(src.get("drawing") or "")[:12],
                      mirrored=int(bool(bits[1])), **({"n": n} if n else {}))
    if src["kind"] == "generated":   # G3: a layout of the layout generator
        rep = {"strict": ", repaired", "bold": ", repaired (bold)"}.get(src.get("repair_mode"), "")
        tail = "complies" if src.get("complies") else ("breaks " + ", ".join(src.get("broken") or []) if src.get("broken") else "does not comply")
        flags = {"seed": src.get("seed"), "repaired": int(bool(rep)), "bold": int(src.get("repair_mode") == "bold")}
        words = f"Generated by the layout generator: seed {src.get('seed')}{rep}; {tail}."
        if tail.startswith("breaks "):
            return T.soft(words, "sheet.source.generated.breaks", flags, lines=tail[len("breaks "):])
        return T.soft(words, "sheet.source.generated", flags, ok=int(bool(src.get("complies"))))
    bits = []
    if src["kind"] == "archive":
        pv = src.get("provenance") or {}
        who = pv.get("model") or pv.get("designer") or pv.get("tool")
        head = "From the archive"
        what = " ".join(x for x in ((f"drawn by {who}" if who else None), (f"for {pv['brief']}" if pv.get("brief") else None),
                                    pv.get("record")) if x)
        head += f": {what}" if what else ""
        code, more = "sheet.source.archive.what", {"what": what}
        if not what:
            code, more = "sheet.source.archive", {}
        elif who and not pv.get("record"):
            code, more = ("sheet.source.archive.by.for", {"who": who, "brief": pv["brief"]}) if pv.get("brief") else ("sheet.source.archive.by", {"who": who})
    else:
        d = src.get("design") or ""
        parts = d.split("/")
        head = "From this project: " + (" ".join(parts) if len(parts) == 3 else d) + (f" in {src['subdivision']}" if src.get("subdivision") else "")
        code, more = "sheet.source.project", {"design": " ".join(parts) if len(parts) == 3 else d}
        if src.get("subdivision"):
            code, more = "sheet.source.project.in", dict(more, sid=src["subdivision"])
    bits.append("adapted" if src.get("changed") else "unchanged")
    if src.get("mirrored"):
        bits.append("mirrored")
    if src.get("fit") == "similar":
        bits.append("from a similar outline")
    return T.soft(f"{head}, {', '.join(bits)}.", code, more, changed=int(bool(src.get("changed"))), mirrored=int(bool(src.get("mirrored"))),
                  similar=int(src.get("fit") == "similar"))


def _live_conditions(conditions):
    from . import reuse as RU
    return RU.live_conditions(conditions)


def _conditions(d: Path, apt: str, src: dict | None, design: dict | None) -> list[dict]:
    """The conditions of a plan's candidate (met, not met, judge, not evaluated) with the agent's judgement of the lines
    left to judge (its design report's `conditions`)."""
    from . import reuse as RU
    from . import runner as R
    cid = (src or {}).get("candidate")
    if not cid:
        return []
    cand = next((c for c in reversed(R.candidates_of(d, apt, Q.load(d / "job.json"))) if c.get("id") == cid), None)
    if cand is None:
        return []
    judged = {x.get("name"): x for x in (design or {}).get("conditions") or [] if isinstance(x, dict) and x.get("name")}
    out = []
    for c in cand.get("conditions") or []:
        if not isinstance(c, dict) or c.get("name") in RU.RETIRED_CONDITIONS:
            continue
        row = {"name": c.get("name"), "state": c.get("state"), "value": c.get("value"), "why": c.get("why"), "judged": None}
        j = judged.get(c.get("name"))
        if c.get("state") == "judge" and j:
            row["judged"] = {"state": j.get("state"), "how": j.get("how") or j.get("why")}
        out.append(row)
    return out


def checked_sentence(asked: bool, ran: bool) -> str:
    """How the plans of a design or archive job were judged, in plain words (DP25)."""
    if not asked:
        return T.coded("Checked by the tools; no review. The studio's tools checked and measured every plan; no second agent reviewed them.",
                       "sheet.checked.no_review")
    if ran:
        return T.coded("Checked by the tools and reviewed by a second agent, as asked for this job.", "sheet.checked.reviewed")
    return T.coded("Checked by the tools; the review asked for this job did not run.", "sheet.checked.review_not_run")


def agent_line(label: str | None, effort: str | None) -> str | None:
    """The sheet's agent line (decision AP25): "Claude Opus, effort high"; the label alone for an agent without a level
    (the direct placement) or a job confirmed before levels were recorded."""
    if not label:
        return None
    return T.soft(f"{label}, effort {effort}", "sheet.agent_line", label=label, effort=effort) if effort else label


NO_FACTS = "no measurements are stored for this plan, so the line has not been measured"


class OwnChecks:
    """The Design Studio's own checks on a job's sheet (`stc.floorplan.extra_checks`: the living area, the largest
    loggia, walk-through bedrooms, ...). The checker does not know these lines (its table is part of the tools' stamp), so
    a plan's stored check file leaves them to the designing agent; the studio judges them from the stored facts wherever
    it says whether an interior complies (`compliance.Judge`, the compliance table). The sheet does the same, as it is
    served: `lines_of(pid, chk)` gives a copy of the check whose lines of these ids carry the studio's verdict and its
    words, with `by: "studio"` beside them, so a page can say that this verdict is not the checker's. Judged under the
    job's own files (the numbers the line had then) on the facts already stored: nothing is measured, nothing is written.
    Only for a check file written before the check carried the studio's verdict (`verdict.check`): a newer one has these
    verdicts itself. A plan without stored facts: the verdict "not measured"."""

    def __init__(self, p, d: Path):
        self.p, self.d, self._jd = p, Path(d), None

    def _judge(self):
        if self._jd is None:
            from stc.floorplan import compliance as CO
            from . import candidates as C
            files = DF.load(self.d / "agent" / "design")
            self._jd = (CO.Judge(files), C._inputs_key(files, C.zones_of()))
        return self._jd

    def _facts(self, pid: str, plan) -> dict | None:
        """The stored facts of the plan with its zones as the job's files judge them (as `Judge.judge` reads them)."""
        from . import candidates as C
        jd, ik = self._judge()
        brief = J.plan_brief(self.p, pid)
        f = C.stored_facts(self.p, brief, plan, ik) if isinstance(brief, dict) and isinstance(plan, dict) else None
        if f is None or f.get("zones_key") == jd.zkey:
            return f
        return jd._rezone(f) if f.get("zones_key") == jd.store_zkey else None

    def lines_of(self, pid: str, chk, plan):
        from stc.floorplan import extra_checks as EX
        if not isinstance(chk, dict) or not any(isinstance(x, dict) and x.get("file") == "criteria" and EX.known(x.get("id")) for x in chk.get("lines") or []):
            return chk
        try:
            jd, _ik = self._judge()
            lines = {x["id"]: x for x, _rd in jd.lines if EX.known(x.get("id")) and x["id"] not in jd.lost}
            facts = self._facts(pid, plan)
        except Exception:   # noqa: BLE001  (the sheet must not fail on it: the lines then read as the check file has them)
            return chk
        out = []
        for ln in chk["lines"]:
            x = lines.get(ln.get("id")) if isinstance(ln, dict) and ln.get("file") == "criteria" and ln.get("verdict") is None else None
            if x is None:           # another line, or one whose words the check no longer stands for
                out.append(ln)
                continue
            v = EX.judge(x, facts) if facts is not None else {"met": None, "why": NO_FACTS}
            word = {True: "met", False: "not met"}.get(v.get("met"), "not measured" if facts is None else "no verdict")
            out.append(dict(ln, verdict=word, why=v.get("why"), how="studio", by="studio"))
        return dict(chk, lines=out)


def _plan_details(p, d: Path, pid: str, own: OwnChecks | None = None) -> dict:
    jid, apt, k = J.parse_proposal(pid)
    res = d / "result" / "plans" / apt
    files = DF.load(d / "agent" / "design")
    plan = Q.load(res / f"{k}.layout.json")
    # the values of the tools in use now where the job's tools differ (T018 H106; the job's own files stay as they are),
    # with a note for the page's small type
    measures, note = MN.measures_now(p, pid, files, Q.load(res / f"{k}.measures.json"))
    drawing = DS.proposal_drawing(p, pid)
    names = SD.measure_room_names(plan, measures, (drawing or {}).get("rooms") or [], (Q.load(res / f"{k}.values.json") or {}).get("letters"))
    lines = {f"{f}:{x['id']}": (PU.SHOWN_TITLES.get(x["id"]) if f == "measures" else None) or SD._plain_name(x["text"])
             for f in DF.FILES for x in files.get(f) or [] if x.get("id")}
    rows = [dict(r, name=PU.SHOWN_TITLES[r["id"]]) if r.get("id") in PU.SHOWN_TITLES else r for r in SD.measure_rows(files, measures, names)]
    design = Q.load(res / f"{k}.design.json")
    said = design if isinstance(design, dict) else {}
    # the report's words the studio wrote itself (a plan a run placed): its concept and its strategy (the job's summary)
    codes = {"concept": WD.codes_of(WD.concept(said.get("concept"))), "strategy": WD.codes_of(WD.summary(said.get("strategy")))}
    return {"proposal": pid, "design": design, "design_codes": codes, "review": Q.load(res / f"{k}.review.json"),
            "compare": Q.load(res / f"{k}.compare.json"), "measures": rows, "measures_note": note,
            "measures_problems": {x: (measures or {}).get(x) for x in ("brief_fit", "plan_problems", "parse_errors") if (measures or {}).get(x)},
            "check": _check_codes((own or OwnChecks(p, d)).lines_of(pid, Q.load(res / f"{k}.check.json"), plan)), "lines": lines, "rooms": names}


def _agree(row: dict, chk, d: Path) -> None:
    """A plan's row under the verdict its Check tab shows: a check file of before `verdict.check` left the studio's own
    lines open, and `OwnChecks` judges them for the tab, so the row does not say "target met" above a line not met."""
    from . import verdict as VD
    if not isinstance(chk, dict):
        return
    valid, target, _missed = VD.of(chk)
    if target == row.get("target"):
        return
    words = J.check_words(valid, target)
    row.update(target=target, check=words, check_code=T.message_of(words), unmet=J.unmet_lines(d, chk, row.get("source")))


def _studio_words(what: str):
    """What a job's report says was done for an apartment: a plan's concept (a run of Apartments) or an edit's summary."""
    got = WD.concept(what)
    return got if isinstance(got, T.Coded) else WD.summary(what)


def _check_codes(chk):
    """A plan's check file with `why_code` beside the `why` of every line (the checker's own words, named by their
    pattern, `stc.text.checkwords`: why a line does not apply, why it could not be judged) and `why_codes`, the same
    words part by part as "; " joins them (`checkwords.why_codes`: a rule's status line with the words after it, a
    zone line's rows, a goal's measures; every part has a code or the one message has none), and `failures_codes`, the
    FAIL lines in plain sentences without a rule's id or a variable of the checker (`stc.text.failures`: per failure its
    parts, `text` the English a page shows): a copy, the file stays as it is, the checker's English, which the designing
    agent reads."""
    if not isinstance(chk, dict) or not isinstance(chk.get("lines"), list):
        return chk
    from stc.text import checkwords as CW
    from stc.text import failures as FA
    return dict(chk, failures_codes=FA.failure_codes(chk.get("failures")), lines=[dict(ln, why_code=CW.line_why_code(ln.get("why")), why_codes=CW.why_codes(ln.get("why")), why=CW.shown(ln.get("why")))
                            if isinstance(ln, dict) else ln
                            for ln in chk["lines"]])


def edit_inputs(d: Path) -> dict | None:
    """What the architect's edit started from and its steps in words (`edits.json`, STEP2.md section 2). A step's
    `words` are English; `words_de` is its German when the page stamped one (since 2026-12-18), for a page that shows
    German. A step stamped before holds the words of the language shown then in `words`."""
    e = Q.load(Path(d) / "edits.json")
    if not isinstance(e, dict):
        return None
    steps = [{"n": i + 1, "op": o.get("op"), "words": o.get("words") or o.get("op"), "t": o.get("t"),
              **({"words_de": o["words_de"]} if isinstance(o.get("words_de"), str) and o["words_de"] else {})}
             for i, o in enumerate(e.get("steps") or []) if isinstance(o, dict)]
    return {"from": e.get("from"), "variant": e.get("from_variant"), "note": e.get("note") or "", "started": e.get("started"),
            "saved": e.get("saved"), "steps": steps}


def _criteria_tools(p) -> tuple[list, str | None]:
    """The project's tools serving a ticked criteria line (WP5's toolbox part; none without it) and, when they cannot
    be read, why."""
    try:
        from . import toolbox as TB
    except ImportError:
        return [], None
    try:
        return TB.criteria_tools(p), None
    except Exception as e:   # noqa: BLE001  (the sheet must not fail on the toolbox part)
        return [], f"{type(e).__name__}: {e}"


def project_checks(p, pid: str, tools: list, problem: str | None, measured: bool) -> list[dict]:
    """The verdict of each project tool serving a criteria line on a plan (STEP2.md 5.3: a project check, shown beside
    the tools' check; `valid` and the check's words stay the floorplan tools'). Only for a plan with its measures
    (the tools run on every design with measures)."""
    if not measured:
        return []
    if problem:
        return [T.beside({"tool": None, "state": "could not run", "reason": "error",
                          "words": T.soft(f"the project's tools could not be read: {problem}", "sheet.project_tools", why=problem)}, "words")]
    if not tools:
        return []
    from . import toolbox as TB
    try:
        return TB.project_checks(p, pid, True, tools)
    except Exception as e:   # noqa: BLE001
        why = f"{type(e).__name__}: {e}"
        return [T.beside({"tool": None, "state": "could not run", "reason": "error",
                          "words": T.soft(f"the project's tools could not be read: {why}", "sheet.project_tools", why=why)}, "words")]


def flags_of(p, pid: str) -> list[dict]:
    """The lines of the studio's parts about a plan (EXTEND.md 3.4, E0: `plan_flags` of every registered part, through
    `extend.seams`), `[{part, words, tone}]`, beside the tools' check; `valid`, `target` and `check` stay the tools'."""
    try:
        from . import seams as SM
        return SM.plan_flags(p, pid)
    except Exception:   # noqa: BLE001  (the sheet must not fail on the parts)
        return []


def _walls_fit(p, pid: str, f: dict) -> dict:
    """A plan row of a job allowed to move walls, judged against its option (`walls_proposals.sheet_fit`, STEP3.md 4.3):
    `fits` for its option's outline, Accept off ("accept option B first") until the architect accepts the option."""
    fn = J.walls_part("sheet_fit")
    if not fn:
        return dict(f, walls_option=None)
    try:
        return fn(p, pid, f)
    except Exception:   # noqa: BLE001  (the sheet must not fail on the walls part: judged as any plan)
        return dict(f, walls_option=None)


def _walls_line(job: dict) -> str | None:
    """The permission line of a job allowed to move walls ("May move the walls between F2-03 and F2-04; ..."), else None."""
    fn = J.walls_part("permission_line")
    try:
        return fn(job) if fn else None
    except Exception:   # noqa: BLE001
        return None


ATTEMPT_DRAWING_RE = re.compile(r"^attempts/[A-Za-z0-9@_-]+/[1-9][0-9]?\.drawing\.json$")


def attempts_of(d: Path, details: dict) -> dict:
    """The design attempts per apartment for the sheet (2026-10-20, H085), in the order of their numbers:
    `{<apt>: [{n, tried, worked, did_not_work, drawing, problem, variant}]}`, the key `<apt>@<letter>` for attempts on a
    walls option's outline. From the runner's `result/attempts.json` (job_protocol.md section 11), each with its drawing
    (`drawing`, as the canvas draws a plan; None for a malformed attempt, with `problem`); for a task before attempts
    had plans, the attempts of the design reports in words (`tried` the idea, `did_not_work` the result, `variant` the
    plan whose report lists it), without pictures."""
    res = Path(d) / "result"
    doc = Q.load(res / "attempts.json")
    out: dict = {}
    if isinstance(doc, dict) and isinstance(doc.get("apartments"), dict):
        for folder, rows in doc["apartments"].items():
            keep = []
            for r in rows if isinstance(rows, list) else []:
                if not isinstance(r, dict):
                    continue
                rel = r.get("drawing")
                dr = Q.load(res / rel) if isinstance(rel, str) and ATTEMPT_DRAWING_RE.match(rel) else None
                keep.append({"n": r.get("n"), "tried": r.get("tried"), "worked": r.get("worked"), "did_not_work": r.get("did_not_work"),
                             "drawing": dr if isinstance(dr, dict) else None, "problem": r.get("problem"), "variant": None})
            if keep:
                out[str(folder)] = keep
        return out
    for pid, det in sorted((details or {}).items()):
        des = (det or {}).get("design") if isinstance(det, dict) else None
        atts = des.get("attempts") if isinstance(des, dict) else None
        if not isinstance(atts, list):
            continue
        parts = pid.split("/")
        if len(parts) != 3:
            continue
        for a in atts:
            if isinstance(a, dict):
                out.setdefault(parts[1], []).append({"n": a.get("n"), "tried": a.get("idea"), "worked": None,
                                                     "did_not_work": a.get("result"), "drawing": None, "problem": None,
                                                     "variant": parts[2]})
    return out


def _side_seg(s: dict):
    """A wall stretch of a brief (`{side, line, from, to}`) as its two ends in grid points, or None."""
    try:
        line, a, b = float(s["line"]), float(s["from"]), float(s["to"])
    except (KeyError, TypeError, ValueError):
        return None
    if s.get("side") in ("N", "S"):
        return ((a, line), (b, line))
    if s.get("side") in ("E", "W"):
        return ((line, a), (line, b))
    return None


def _point_seg(at):
    """A cell side given by its midpoint (`[x, y]`, one coordinate whole) as its two ends, or None."""
    try:
        x, y = float(at[0]), float(at[1])
    except (TypeError, ValueError, IndexError):
        return None
    return ((x, y - 0.5), (x, y + 0.5)) if x.is_integer() else ((x - 0.5, y), (x + 0.5, y))


def outline_drawing(brief: dict) -> dict:
    """The apartment's outline as the sheet draws it (H085: the inputs as pictures), in the world coordinates of the
    canvas through the brief's frame, as `studio.designs.drawing` places a plan: `rings` (the outline on the grid of
    `grid_m`), `edges` (each wall stretch with its kind: facade, core, corridor, party), `entrance_wall` (where the
    entrance may go), `entrance` (a fixed entrance, or the building's own door where the brief has no entrance wall),
    `fixed` (shafts as rings, walls that must stay as segments, supports as points), its area and type; or
    `{placed: False, why}`."""
    fr = SD._frame(brief) if isinstance(brief, dict) else None
    if fr is None:
        return {"placed": False, "why": "the brief does not say where the outline sits in the building"}
    G = float(brief.get("grid_m") or 0.625)
    sx, sy, ox, oy = fr["sx"], fr["sy"], fr["ox"], fr["oy"]

    def W(x, y):
        return [round(sx * (x * G + ox), 4), round(sy * (y * G + oy), 4)]

    def seg(ab, **kw):
        return dict(kw, a=W(*ab[0]), b=W(*ab[1])) if ab else None

    rows = list((brief.get("outline") or {}).get("rows") or [])
    H = len(rows)
    cells = {(x, H - 1 - r) for r, row in enumerate(rows) for x, ch in enumerate(row) if ch != "#"}
    if not cells:
        return {"placed": False, "why": "the brief has no outline"}
    edges = [e for e in (seg(_side_seg(s), kind=s.get("kind")) for s in brief.get("edges") or [] if isinstance(s, dict)) if e]
    wall = [e for e in (seg(_side_seg(s)) for s in brief.get("entrance_wall") or [] if isinstance(s, dict)) if e]
    fixed_ent = brief.get("entrance") or []
    ent_pts = fixed_ent or ([] if wall else brief.get("default_entrance") or [])
    entrance = [e for e in (seg(_point_seg(at), fixed=bool(fixed_ent)) for at in ent_pts) if e]
    shafts = []
    for s in brief.get("shafts") or []:
        cs = {(int(c[0]), int(c[1])) for c in (s.get("cells") or []) if isinstance(c, (list, tuple)) and len(c) == 2} if isinstance(s, dict) else set()
        if cs:
            shafts.append({"kind": s.get("kind"), "rings": [[W(x, y) for x, y in loop] for loop in SD._room_loops(cs)]})
    walls = []
    for w in brief.get("inside_walls") or []:
        if isinstance(w, dict) and isinstance(w.get("from"), (list, tuple)) and isinstance(w.get("to"), (list, tuple)):
            walls.append(seg(((float(w["from"][0]), float(w["from"][1])), (float(w["to"][0]), float(w["to"][1]))), keep=w.get("keep")))
    supports = [{"at": W(float(s["at"][0]), float(s["at"][1])), "kind": s.get("kind")} for s in brief.get("supports") or []
                if isinstance(s, dict) and isinstance(s.get("at"), (list, tuple)) and len(s["at"]) == 2]
    pos = brief.get("position_in_building") or {}
    return {"placed": True, "storey": pos.get("storey"), "grid_m": G, "rings": [[W(x, y) for x, y in loop] for loop in SD._room_loops(cells)],
            "edges": edges, "entrance_wall": wall, "entrance": entrance,
            "fixed": {"shafts": shafts, "walls": walls, "supports": supports},
            "area_m2": round(len(cells) * G * G, 2), "type": brief.get("apartment_type")}


def _plan_drawing(brief: dict, plan) -> dict | None:
    """A plan of a brief drawn as the canvas draws it (`designs._drawing` with its doors' details), or None."""
    if not isinstance(plan, dict) or not isinstance(brief, dict):
        return None
    try:
        dr = DS.with_door_details(plan, DS._drawing(brief, plan))
    except Exception:   # noqa: BLE001  (a drawing that fails is left out)
        return None
    return dr if dr.get("placed") else None


def input_pictures(p, jid: str, job: dict, d: Path) -> dict:
    """The inputs of a job as pictures (H085), per apartment of the job: `outline` (the outline the agent got, with its
    entrance wall and fixed parts, `outline_drawing`), `from` (the designs it starts from or must differ from, drawn:
    the brief's `existing_designs` with their `role` "adapt" or "differ", and for the architect's edit the design they started
    from, role "edit"), and for a job that may move walls `options` (per kept option its new outline). The brief is the
    job's (`agent/apts/<apt>/brief.json`), else, before the job was written, the apartment's brief in the job's
    subdivision."""
    out: dict = {}
    for a in job.get("apartments") or []:
        apt = a.get("id") if isinstance(a, dict) else None
        if not apt:
            continue
        brief = DS._job_brief(p, jid, apt)
        if not isinstance(brief, dict) and job.get("subdivision"):
            try:
                brief = J._pj().apartment_brief(p, job["subdivision"], apt)
            except Exception:   # noqa: BLE001
                brief = None
        if not isinstance(brief, dict):
            continue
        frm = []
        for e in brief.get("existing_designs") or []:
            if isinstance(e, dict) and e.get("role") in ("adapt", "differ"):
                frm.append({"name": e.get("name"), "role": e["role"], "concept": e.get("concept"), "drawing": _plan_drawing(brief, e.get("layout"))})
        row = {"outline": outline_drawing(brief), "from": frm}
        wd = d / "result" / "walls"
        opts = {}
        for k in sorted(x.name for x in wd.iterdir() if x.is_dir()) if wd.is_dir() else []:
            ob = Q.load(wd / k / "briefs" / f"{apt}.json")
            if isinstance(ob, dict):
                opts[k] = outline_drawing(ob)
        if opts:
            row["options"] = opts
        out[apt] = row
    if job.get("kind") == "edit":
        src = (edit_inputs(d) or {}).get("from")
        if isinstance(src, str) and src.count("/") == 2:
            try:
                apt = J.parse_proposal(src)[1]
                dr = _plan_drawing(J.plan_brief(p, src) or {}, Q.load(J.plan_path(p, src)))
            except Exception:   # noqa: BLE001
                apt, dr = None, None
            if apt:
                out.setdefault(apt, {"outline": None, "from": []})["from"].append({"name": src, "role": "edit", "concept": None, "drawing": dr})
    return out


def job_sheet(p, jid: str) -> dict:
    p = Path(p)
    job = J.load_job(p, jid)
    d = J.job_dir(p, jid)
    v = J.job_view(p, jid, job)
    run = Q.load(d / "run.json") or {}
    steps = run.get("steps") or {}
    res = d / "result"
    kind = job.get("kind")
    state = v["state"]
    rstep = steps.get("reviewer") or {}
    acost = [s.get("cost_usd") for k, s in steps.items() if k.split(".")[0] == "agent" and isinstance(s.get("cost_usd"), (int, float))]
    effort = (job.get("agent") or job.get("suggested") or {}).get("effort")
    head = {"id": jid, "kind": kind, "title": job.get("title"), "state": state, "agent": job.get("agent"), "agent_label": v.get("agent_label"),
            "effort": effort, "agent_line": agent_line(v.get("agent_label"), effort),
            "reviewer": {"name": rstep.get("agent"), "model": rstep.get("model"), "effort": rstep.get("effort")} if rstep else None,
            "seconds": v.get("seconds"), "asking_s": v.get("asking_s"), "cost_usd": v.get("cost_usd"),
            "cost": {"agent": round(sum(acost), 4) if acost else None, "reviewer": rstep.get("cost_usd") if rstep else None},
            "tokens": v.get("tokens"), "activity": v.get("activity"), "error": v.get("error"),
            "steps": {k: {x: s.get(x) for x in ("agent", "model", "effort", "cost_usd", "wall_s", "tokens", "error", "timed_out", "stopped", "exit")}
                      for k, s in steps.items()},
            "running": state in ("waiting", Q.ASKING) + Q.RUNNING, "problems": run.get("problems") or [],
            "started": v.get("started"), "finished": v.get("finished")}
    result: dict = {"kind": kind}
    details: dict = {}
    if kind == "edit":       # the architect's own edit (STEP2.md section 2): no agent, no cost, no review
        head.update(agent_line=T.coded("By hand", "sheet.by_hand"), agent_label=T.coded("the architect", "sheet.by_hand.who"), cost_usd=None,
                    cost={"agent": None, "reviewer": None})
    if kind in DS.PLAN_KINDS:
        # judged against the subdivision the architect works on when it was edited from the job's (STEP2.md section 3, WP4)
        sid = DS.target_subdivision(p, job.get("subdivision"))
        acc = {a: (e or {}).get("accepted") for a, e in (DS.read_state(p, sid).get("apartments") or {}).items()} if sid else {}
        plans = []
        walls_job = job.get("walls") is True        # step 3: a plan of a walls option is judged against its option
        letters = J.plan_letters(p, jid) if state == "done" else {}
        ctools, cproblem = _criteria_tools(p) if letters else ([], None)
        own = OwnChecks(p, d)       # the studio's own checks of the lines the checker does not know, read once for the job
        for apt, ks in letters.items():
            key_now = DS.current_outline_key(p, sid, apt) if sid else None
            for k in ks:
                pid = f"{jid}/{apt}/{k}"
                s = J.plan_summary(p, pid)
                f = DS.fit_of(p, pid, sid, apt, key_now, job) if sid else {"fits": None, "why": None}
                f = _walls_fit(p, pid, f) if walls_job else dict(f, walls_option=None)
                plans.append(dict(s, picture={"job": jid, "path": s["picture"]} if s.get("picture") else None,
                                  drawing=DS.proposal_drawing(p, pid),
                                  accepted=isinstance(acc.get(apt), dict) and acc[apt].get("proposal") == pid,
                                  fits=f["fits"], why=f["why"], why_code=T.message_of(f["why"]), walls_option=f["walls_option"],
                                  source_line=source_line(s.get("source")), source_line_code=T.message_of(source_line(s.get("source"))),
                                  conditions=_conditions(d, apt, s.get("source"), Q.load(res / "plans" / apt / f"{k}.design.json")),
                                  project_checks=project_checks(p, pid, ctools, cproblem, bool(s.get("measured"))),
                                  plan_flags=flags_of(p, pid)))
                details[pid] = _plan_details(p, d, pid, own)
                _agree(plans[-1], details[pid]["check"], d)
        result["plans"] = plans
        result["attempts"] = attempts_of(d, details) if state in Q.FINAL else {}
        result["accept_all"] = bool(letters) and all(len(ks) == 1 for ks in letters.values())
        result["review"] = bool(job.get("review")) or bool(rstep)
        result["checked"] = checked_sentence(result["review"], bool(rstep)) if letters else None
        if kind == "edit" and letters:
            result["checked"] = T.coded("Checked and measured by the tools; drawn by you, no agent and no review.", "sheet.checked.edit")
        result["checked_code"] = T.message_of(result["checked"])

        head["candidates"] = any(len(ks) > 1 for ks in letters.values())
    elif kind == "brief":
        ch = (Q.load(res / "brief_changes.json") or {}).get("changes") or [] if state == "done" else []
        now = J._brief().snapshot(p)
        taken = DS.accepted_lines(p, jid)
        cur = {f: _lines(now.get(f"{f}.md", ""), f) for f in DF.FILES}
        rows = []
        for c in ch:
            line = cur.get(c.get("file"), {}).get(c.get("id"))
            if c.get("change") == "added":
                conflict = line is not None
            else:
                conflict = line is None or line["text"] != (c.get("before") or "")
            rows.append(dict(c, conflict=conflict and f"{c.get('file')}:{c.get('id')}" not in taken,
                             accepted=f"{c.get('file')}:{c.get('id')}" in taken))
        result["lines"] = rows
    elif kind == "archive_check":
        h = Q.load(res / "health.json") if state in Q.FINAL else None
        if isinstance(h, dict):
            fs = [f for f in h.get("findings") or [] if isinstance(f, dict)]
            result["health"] = {"checked": h.get("checked"), "counts": h.get("counts"),
                                "findings": [{k: f.get(k) for k in ("id", "check", "severity", "what", "fix")} for f in fs]}
    if kind in ("analytics", "research") or (res / "report.md").is_file():
        md = res / "report.md"
        result["report_md"] = md.read_text(encoding="utf-8", errors="replace") if md.is_file() and state == "done" else None
        result["pictures"] = sorted(f.relative_to(res).as_posix() for f in res.rglob("*.png")
                                    if not f.relative_to(res).as_posix().startswith(("plans/", "options/", "questions/"))) if res.is_dir() else []
    walls_block = J.walls_part("sheet_block")        # step 3 (W2): a job's walls options, none without the part
    if walls_block:
        try:
            blk = walls_block(p, jid)
        except Exception as e:   # noqa: BLE001  (the sheet must not fail on the walls part)
            blk = None
            why = f"{type(e).__name__}: {e}"
            head["problems"] = list(head["problems"]) + [T.soft(f"the walls proposals could not be read: {why}", "job.note.sheet.walls", why=why)]
        if blk is not None:
            result["walls"] = blk
    card = next((c for c in J.option_cards(p) if c["job"] == jid), None)
    result["options"] = card
    frozen_dir = d / ("brief.start" if kind == "brief" else "agent/design")
    try:
        frozen = J._brief().snapshot_dir(frozen_dir) if frozen_dir.is_dir() else {}
        now_files = J._brief().snapshot(p)
    except Exception:   # noqa: BLE001
        frozen, now_files = {}, {}
    cids = job.get("comments") or []
    comments = [c for c in J._canvas().comments(p) if c.get("id") in set(cids)] if cids else []
    wline = _walls_line(job)                          # step 3: only a job with walls has the permission line (STEP3.md 1)
    inputs = {"summary": job.get("summary"), **({"walls_line": wline, "walls_line_code": T.message_of(wline)} if wline else {}),
              "summary_codes": v.get("summary_codes"),          # (the walls line stays right after the summary)
              "instructions": job.get("instructions"), "apartments": job.get("apartments") or [],
              "comments": [{"id": c.get("id"), "text": c.get("text"), "anchor": c.get("anchor"), "status": c.get("status")} for c in comments],
              "agent": job.get("agent"), "agent_label": v.get("agent_label"), "suggested": job.get("suggested"),
              "review": job.get("review"), "brief": brief_as_used(frozen, now_files) if frozen else None,
              "conditions": _live_conditions(job.get("conditions")) if kind == "archive" else None,
              "ask_first": job.get("ask_first") if kind == "archive" else None,
              "edit": edit_inputs(d) if kind == "edit" else None}
    try:
        inputs["pictures"] = input_pictures(p, jid, job, d)
    except Exception as e:   # noqa: BLE001  (the sheet must not fail on its pictures)
        inputs["pictures"] = {}
        why = f"{type(e).__name__}: {e}"
        head["problems"] = list(head["problems"]) + [T.soft(f"the pictures of the inputs could not be drawn: {why}", "job.note.sheet.pictures", why=why)]
    report = Q.load(res / "report.json") if state in Q.FINAL else None
    if isinstance(report, dict):
        report = {k: report.get(k) for k in ("asked", "done", "worked", "did_not_work", "summary", "written_by")}
        # what the studio itself wrote there (a fill, an edit by hand) with its codes; an agent's words stay as they are
        report["asked_code"] = T.message_of(WD.asked(report["asked"])) if isinstance(report.get("asked"), str) else None
        report["summary_codes"] = WD.codes_of(WD.summary(report["summary"])) if isinstance(report.get("summary"), str) else None
        report["done"] = [dict(x, what_codes=WD.codes_of(_studio_words(x["what"]))) if isinstance(x, dict) and isinstance(x.get("what"), str) else x
                          for x in report.get("done") or []]
    # the codes of the head's sentences beside them: the title, the lines, the runner's notes (named by their pattern)
    head["problems"] = [x if isinstance(x, T.Coded) else WD.note(x) for x in head["problems"]]
    T.beside_list(head, "problems")
    T.beside(head, "agent_line", "agent_label")
    head.update(title_code=v.get("title_code"), activity_code=v.get("activity_code"), error_code=v.get("error_code"))
    return {"head": head, "result": result, "inputs": inputs, "report": report, "details": details, "questions": v.get("questions") or []}
