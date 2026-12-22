// The job sheet (AP12, DESIGN.md section 5) as the page lays it out: one frame for every kind. The result first (plans
// to accept, brief lines to accept, a report text), then what was asked, led by the summary of the architect's instructions,
// then the general report; a plan opens its four tabs of today's design sheet. A design or archive job runs one agent
// and the tools check and measure every plan (decision DP25): a plan without a review shows the tools' check and the
// designing agent's report, and its fourth tab is "Check" (the tools' verdict per ticked line beside the designer's);
// a job proposed with a review, and every design of an earlier job that had one, shows the review as before.
import { briefLines, fileLabel, FILES, plain } from "../brief/model";
import type { FileId } from "../brief/model";
import { isPlaced, reviewRows } from "../design/model";
import type { Drawing, PlanDetails, Placed, XY } from "../design/model";
import { conditionsText } from "./archive";
import type { JobSheet, LineChange, SheetPlan } from "./contract";
import { agentLine } from "./jobs";
import { textsIn } from "@spatialtimber/ui/lang";
import { JOBS } from "../texts/jobs";
import { said } from "../texts/server";
import type { Code } from "../texts/server";
import { lineSaid } from "../texts/titles";

const tx = () => textsIn(JOBS);

export type Field = { k: string; v: string };

/** The inputs, led by the summary; then the instructions as sent, the apartments, comments, agent and its suggestion. */
export function inputsModel(sh: JobSheet): { summary: string; fields: Field[] } {
  const i = sh.inputs;
  const t = tx();
  const fields: Field[] = [];
  if (i.instructions) fields.push({ k: t.fInstructions, v: i.instructions });
  if (i.apartments?.length) fields.push({ k: t.fApartments, v: i.apartments.map((a) => t.aptStart(a.id, startText(a.start))).join(", ") });
  const cond = conditionsText(i.conditions);
  if (cond) fields.push({ k: t.fConditions, v: cond + (i.ask_first === false ? t.condAdapt : t.condAsks) });
  for (const c of i.comments ?? []) fields.push({ k: t.fComment(c.id, c.place), v: c.text });
  const used = i.agent ?? sh.head.agent;
  if (used) fields.push({ k: t.fAgent, v: agentLine(used.name, used.model, used.effort) });
  if (i.suggested) {
    const same = used && used.name === i.suggested.agent && (used.model ?? "") === (i.suggested.model ?? "") && (used.effort ?? null) === (i.suggested.effort ?? null);
    fields.push({ k: same ? t.fSuggestedKept : t.fSuggested, v: `${agentLine(i.suggested.agent, i.suggested.model, i.suggested.effort)}${i.suggested.why ? `: ${i.suggested.why}` : ""}` });
  }
  return { summary: said(i.summary ?? "", i.summary_codes ?? undefined).trim(), fields };
}

export function startText(start: string): string {
  if (start === "new") return tx().startNew;
  if (start === "differ") return tx().startDiffer;
  if (start === "accepted") return tx().startAccepted;
  return tx().startAdapt(start);
}

export type ReportRow = { k: string; v?: string; items?: string[] };

/** The general report (what the studio wrote in it itself by its codes, an agent's words as written): asked; done per apartment; what worked; what did not and why; summary. */
export function reportRows(sh: JobSheet): ReportRow[] {
  const r = sh.report ?? {};
  const t = tx();
  const rows: ReportRow[] = [];
  if (r.asked) rows.push({ k: t.rAsked, v: said(r.asked, r.asked_code) });
  if (r.done?.length) rows.push({ k: t.rDone, items: r.done.map((d) => t.rDoneItem(d.apartment, said(d.what, d.what_codes ?? undefined), d.plans)) });
  if (r.worked?.length) rows.push({ k: t.rWorked, items: r.worked });
  if (r.did_not_work?.length) rows.push({ k: t.rDidNot, items: r.did_not_work.map((d) => `${d.what}: ${d.why}`) });
  if (r.summary) rows.push({ k: t.rSummary, v: said(r.summary, r.summary_codes ?? undefined) });
  return rows;
}

/** Plans grouped per apartment, in the order the job lists its apartments. */
export function plansByApartment(sh: JobSheet): { apartment: string; plans: SheetPlan[] }[] {
  const order = (sh.inputs.apartments ?? []).map((a) => a.id);
  const groups = new Map<string, SheetPlan[]>();
  for (const p of sh.result.plans ?? []) {
    if (!groups.has(p.apartment)) groups.set(p.apartment, []);
    groups.get(p.apartment)!.push(p);
  }
  const keys = [...groups.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || a.localeCompare(b);
  });
  return keys.map((apartment) => ({ apartment, plans: groups.get(apartment)! }));
}

/** Accept all: a done design or archive job with one plan per apartment (not a candidate set), for two apartments or
 *  more, one of them still open (for one apartment its own Accept is the same act). */
export function canAcceptAll(sh: JobSheet): boolean {
  if (sh.head.state !== "done" || sh.head.candidates) return false;
  const groups = plansByApartment(sh);
  return groups.length > 1 && groups.every((g) => g.plans.length === 1) && groups.some((g) => !g.plans[0].accepted);
}

/** The key of a plan's details: "J7/F2-03/A" -> "F2-03/A". */
export const detailKey = (proposal: string) => proposal.split("/").slice(1).join("/");

export type PlanTab = { id: "plan" | "measures" | "report" | "review"; label: string; count: number | null };

/** The four tabs of a plan (today's design sheet) with their counts: measures, and on the fourth tab the lines where
 *  the reviewer disagrees (a plan with a review) or the lines the tools found not met ("Check", a plan without one). */
export function planTabs(d: PlanDetails | null | undefined): PlanTab[] {
  const reviewed = !!d?.review;
  const n = !d ? 0 : reviewed ? reviewRows(d).filter((r) => r.disagree).length : checkRows(d).filter((r) => r.tools === NOT_MET).length;
  const t = tx();
  return [
    { id: "plan", label: t.tabPlan, count: null },
    { id: "measures", label: t.tabMeasures, count: d?.measures?.length ? d.measures.length : null },
    { id: "report", label: t.tabReport, count: null },
    { id: "review", label: reviewed || !d ? t.tabReview : t.tabCheck, count: n || null },
  ];
}

// ── the tools' check, where no agent reviewed the plan (DP25) ───────────────────────────────────────────────────────

/** Fields of a plan (sheet) and of a design row (designs list) that come with DP25; older servers send none. */
export type CheckFields = {
  /** the tools' check in words: "valid, target met", "valid, target not met", "not valid"; null while not judged */
  check?: string | null;
  /** the code of `check` (the server's `check_code`) */
  check_code?: Code;
  valid?: boolean | null;
  target?: boolean | null;
  /** the plan has a review report (its job had the review option) */
  reviewed?: boolean;
  /** the designing agent's outcome: plan, best attempt, no plan */
  outcome?: string | null;
};

/** The tools' check of a plan as a chip: its words and a tone (ok: target met; warn: not valid), or null. */
export function checkChip(p: CheckFields): { text: string; tone: "ok" | "warn" | "plain" } | null {
  const t = tx();
  // a check that reaches the page as English words without a code (a design's row of the canvas's list) is said by its words
  const text = (p.check != null ? t.checkSaid(said(p.check, p.check_code)) : null) ?? (p.valid === false ? t.notValid : p.valid === true ? (p.target ? t.validMet : t.validNotMet) : null);
  if (!text) return null;
  return { text, tone: p.valid === false ? "warn" : p.target ? "ok" : "plain" };
}

/** What the sheet says of how a job's plans were judged (the server's `checked`, or the same from the plans). */
export function checkedNote(sh: JobSheet): string | null {
  const r = sh.result as JobSheet["result"] & { checked?: string | null; review?: boolean };
  if (typeof r.checked === "string" && r.checked) return tx().checkedSaid(r.checked);
  const plans = (sh.result.plans ?? []) as (SheetPlan & CheckFields)[];
  if (!plans.length || plans.some((p) => p.verdict || p.reviewed)) return null;
  return tx().checkedByTools;
}

type CheckLine = { /** "studio": the verdict is the Design Studio's own check of a line the checker does not know (server `sheet.OwnChecks`) */ by?: string | null; file?: string; id?: string; covered?: boolean; verdict?: string | null; how?: string | null; why?: string | null; why_code?: Code;
  /** the same words part by part, as "; " joins them (a rule's status line, a zone line's rows; a server before them: absent) */
  why_codes?: Code[] | null };
type CheckDoc = { valid?: boolean | null; target?: boolean | null; failures?: string[];
  /** the same failures in plain sentences, each part by part (`stc.text.failures`: `text` is the English a page shows,
   *  the checker's own line stays in `failures`); a server before them: absent */
  failures_codes?: Code[][] | null; lines?: CheckLine[] };

const NOT_MET = "not met";            // not-text: a verdict's value as the check file writes it; `verdictWord` says it
const LEFT_TO_JUDGE = "left to judge";   // not-text: the value of a line no tool covers; `verdictWord` says it
/** A verdict of a check row ("met", "not met", "left to judge": the values the rows carry) in the language shown. */
export const verdictWord = (v: string): string => tx().verdict(v);

/** `why`: the checker's words of the line, in the language shown where the server names them by their codes (why a line
 *  does not apply, why it could not be judged, a rule's status line with the words after it: "R2: nicht erfüllt: Bad „c“:
 *  3,1 m², Mindestwert 3,42 m²"); words without a code stay as the checker wrote them. */
export type CheckRow = { key: string; file: string; id: string; name: string; tools: string; why: string | null; design: string | null; differs: boolean;
  /** the verdict comes from the Design Studio's own check, not from the checker the column is headed by */
  own: boolean };

/** The tools' verdict on every ticked line of criteria and goals (the plan's check file) with the designing agent's
 *  status beside it; `differs` where both judged a criterion and say otherwise. "left to judge": no tool covers the
 *  line, the agent's report is its judgement. `own`: a line the checker does not know, judged by the Design Studio's own
 *  check when the sheet is served ("not measured" where no measurements are stored). */
export function checkRows(d: (PlanDetails & { check?: CheckDoc | null }) | null | undefined): CheckRow[] {
  const items = ((d?.design?.items as { file?: string; id?: string; status?: string }[] | undefined) ?? []).filter((x) => x && x.file && x.id);
  const status = new Map(items.map((x) => [`${x.file}:${x.id}`, x.status ?? null]));
  const judged = (v: string | null) => v === "met" || v === NOT_MET;
  return (d?.check?.lines ?? [])
    .filter((l) => l.file && l.id)
    .map((l) => {
      const key = `${l.file}:${l.id}`;
      const tools = l.verdict ?? LEFT_TO_JUDGE;
      const design = status.get(key) ?? null;
      return { key, file: l.file!, id: l.id!, name: lineSaid(l.file!, l.id, d?.lines?.[key] ?? l.id!), tools, why: l.why ? said(l.why, l.why_codes?.length ? l.why_codes : l.why_code) : null, design, differs: judged(tools) && judged(design) && tools !== design, own: l.by === "studio" };
    });
}

/** What the check found wrong, a sentence each, in the language shown: the server's plain sentences ("Furniture score
 *  83.82, at least 90 required; not every room is fully furnished"), never the checker's rule ids and variables; from a
 *  server before them the checker's lines as they are. */
export function failureLines(c: CheckDoc | null | undefined): string[] {
  if (!c?.failures_codes) return c?.failures ?? [];
  return c.failures_codes.map((parts) => said(parts.map((p) => p?.text ?? "").join("; "), parts));
}

/** The check file of a plan's details, if the server sent it. */
export function checkOf(d: PlanDetails | null | undefined): CheckDoc | null {
  const c = (d as (PlanDetails & { check?: CheckDoc | null }) | null | undefined)?.check;
  return c && typeof c === "object" ? c : null;
}

/** `change`: the change in words ("reworded"); `kind`: the change as the server names it ("text") */
export type LineRow = { key: string; file: FileId; fileLabel: string; id: string; change: string; kind: string; before: string; after: string; conflict: boolean; accepted: boolean };

/** A brief job's changed lines, with their conflicts (the current line no longer reads as the job's starting text). */
export function lineRows(lines: LineChange[] | undefined): LineRow[] {
  return (lines ?? []).map((l) => ({
    key: `${l.file}:${l.id}`,
    file: l.file,
    fileLabel: fileLabel(l.file),
    id: l.id,
    change: tx().change(l.change),
    kind: l.change,
    before: plain(l.before),
    after: plain(l.after),
    conflict: !!l.conflict,
    accepted: !!l.accepted,
  }));
}

export type UsedLine = { text: string; ticked: boolean | null; heading: boolean; differs: boolean };

/** The brief as the job used it, file by file, with the lines that differ from today's brief marked. */
export function briefAsUsed(sh: JobSheet): { file: FileId; label: string; lines: UsedLine[]; differ: number }[] {
  const b = sh.inputs.brief;
  if (!b) return [];
  if (b.rows)
    return b.rows
      .filter((f) => (FILES as readonly string[]).includes(f.file))
      .map((f) => {
        const lines: UsedLine[] = f.lines.map((l) => ({ text: plain(l.text), ticked: l.ticked, heading: false, differs: l.differs }));
        return { file: f.file, label: fileLabel(f.file), lines, differ: lines.filter((l) => l.differs).length };
      });
  const differ = new Set(b.differ ?? []);
  const out = [];
  for (const f of FILES) {
    const md = b.files?.[f];
    if (typeof md !== "string") continue;
    const lines: UsedLine[] = briefLines(md).map((l) =>
      l.kind === "item"
        ? { text: plain(l.text), ticked: l.ticked, heading: false, differs: !!l.id && differ.has(`${f}:${l.id}`) }
        : { text: l.text, ticked: null, heading: l.kind === "heading", differs: false },
    );
    out.push({ file: f, label: fileLabel(f), lines, differ: lines.filter((l) => l.differs).length });
  }
  return out;
}

// ── the design attempts (2026-10-20, H085; job_protocol.md section 11) ────────────────────────────────────────

/** One design attempt as the sheet shows it: its number, what was tried, what worked and what did not, and its drawing
 *  (null for a malformed attempt, with `problem`, or for a task before attempts had plans, with `variant`: the plan
 *  whose design report lists it). */
export type SheetAttempt = { n: number; tried: string | null; worked: string | null; didNot: string | null; drawing: Placed | null; problem: string | null; variant: string | null };
export type AttemptGroup = { key: string; apartment: string; option: string | null; rows: SheetAttempt[] };

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The sheet's `result.attempts` per apartment (and walls option, `F2-03@B`), in the order the job lists its apartments,
 *  each apartment's attempts by their numbers; empty for a job without attempts. */
export function attemptGroups(sh: JobSheet): AttemptGroup[] {
  const raw = (sh.result as { attempts?: unknown }).attempts;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const order = (sh.inputs.apartments ?? []).map((a) => a.id);
  const out: AttemptGroup[] = [];
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const [apartment, option] = key.split("@");
    const rows: SheetAttempt[] = list
      .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
      .map((r) => ({
        n: typeof r.n === "number" ? r.n : 0,
        tried: text(r.tried),
        worked: text(r.worked),
        didNot: text(r.did_not_work),
        drawing: isPlaced(r.drawing as Drawing | null) ? (r.drawing as Placed) : null,
        problem: text(r.problem),
        variant: text(r.variant),
      }))
      .sort((a, b) => (a.variant ?? "").localeCompare(b.variant ?? "") || a.n - b.n);
    if (rows.length) out.push({ key, apartment, option: option ?? null, rows });
  }
  const at = (a: string) => (order.indexOf(a) < 0 ? 1e9 : order.indexOf(a));
  return out.sort((a, b) => at(a.apartment) - at(b.apartment) || a.key.localeCompare(b.key));
}

// ── the inputs as pictures (H085) ────────────────────────────────────────────────────────────────────────────────────

type Seg = { a: XY; b: XY };
/** An apartment's outline as the server draws it (sheet.py `outline_drawing`), in world units like a plan's drawing. */
export type OutlineDrawing = {
  placed: true;
  rings: XY[][];
  edges: (Seg & { kind: string | null })[];
  entrance_wall: Seg[];
  entrance: (Seg & { fixed?: boolean })[];
  fixed: { shafts: { kind: string | null; rings: XY[][] }[]; walls: (Seg & { keep?: string | null })[]; supports: { at: XY; kind?: string | null }[] };
  grid_m: number;
  area_m2: number | null;
  type: string | null;
};
export type InputFrom = { name: string; role: "adapt" | "differ" | "edit" | string; concept: string | null; drawing: Placed | null };
export type InputPictures = { apartment: string; start: string | null; outline: OutlineDrawing | null; from: InputFrom[]; options: { option: string; outline: OutlineDrawing }[] };

const isSeg = (s: unknown): s is Seg => !!s && typeof s === "object" && Array.isArray((s as Seg).a) && Array.isArray((s as Seg).b);

/** An outline drawing as sent, or null when it is missing or not placed. */
export function normOutline(v: unknown): OutlineDrawing | null {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  if (!o || o.placed !== true || !Array.isArray(o.rings) || !o.rings.length) return null;
  const f = (o.fixed && typeof o.fixed === "object" ? o.fixed : {}) as Record<string, unknown>;
  const arr = <T,>(x: unknown, ok: (y: unknown) => boolean) => (Array.isArray(x) ? (x.filter(ok) as T[]) : []);
  return {
    placed: true,
    rings: o.rings as XY[][],
    edges: arr(o.edges, isSeg),
    entrance_wall: arr(o.entrance_wall, isSeg),
    entrance: arr(o.entrance, isSeg),
    fixed: {
      shafts: arr(f.shafts, (s) => !!s && Array.isArray((s as { rings?: unknown }).rings)),
      walls: arr(f.walls, isSeg),
      supports: arr(f.supports, (s) => !!s && Array.isArray((s as { at?: unknown }).at)),
    },
    grid_m: typeof o.grid_m === "number" && o.grid_m > 0 ? o.grid_m : 0.625,
    area_m2: typeof o.area_m2 === "number" ? o.area_m2 : null,
    type: typeof o.type === "string" ? o.type : null,
  };
}

/** What the "from" of an input says in words: "starts from i0", "a different idea from i0", "The architect started from J2/F1-02/A". */
export function fromWords(f: Pick<InputFrom, "name" | "role">): string {
  if (f.role === "adapt") return tx().fromAdapt(f.name);
  if (f.role === "differ") return tx().fromDiffer(f.name);
  if (f.role === "edit") return tx().fromEdit(f.name);
  return f.name;
}

/** The inputs as pictures per apartment of the job, in its order (the server's `inputs.pictures`; the apartments of the
 *  job without pictures keep their place with none). */
export function inputPictures(sh: JobSheet): InputPictures[] {
  const raw = ((sh.inputs as { pictures?: unknown }).pictures ?? {}) as Record<string, unknown>;
  const pics = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const ids = [...(sh.inputs.apartments ?? []).map((a) => a.id), ...Object.keys(pics).filter((k) => !(sh.inputs.apartments ?? []).some((a) => a.id === k))];
  return ids.map((apartment) => {
    const r = (pics[apartment] && typeof pics[apartment] === "object" ? pics[apartment] : {}) as Record<string, unknown>;
    const start = (sh.inputs.apartments ?? []).find((a) => a.id === apartment)?.start ?? null;
    const from: InputFrom[] = (Array.isArray(r.from) ? r.from : [])
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x) => ({ name: String(x.name ?? ""), role: String(x.role ?? ""), concept: text(x.concept), drawing: isPlaced(x.drawing as Drawing | null) ? (x.drawing as Placed) : null }));
    const opts = r.options && typeof r.options === "object" ? (r.options as Record<string, unknown>) : {};
    const options = Object.keys(opts)
      .sort()
      .map((option) => ({ option, outline: normOutline(opts[option]) }))
      .filter((x): x is { option: string; outline: OutlineDrawing } => !!x.outline);
    return { apartment, start, outline: normOutline(r.outline), from, options };
  });
}

/** Long text folded to its first `max` characters at a word end ("..." added), and whether it was cut. */
export function fold(s: string, max = 240): { head: string; cut: boolean } {
  const t = s.trim();
  if (t.length <= max) return { head: t, cut: false };
  const at = t.lastIndexOf(" ", max);
  return { head: `${t.slice(0, at > max * 0.6 ? at : max).trimEnd()} ...`, cut: true };
}

/** A plan's area: the sum of its drawn rooms (m²), or null without a placed drawing. */
export function planArea(p: Pick<SheetPlan, "drawing">): number | null {
  const d = p.drawing;
  if (!isPlaced(d ?? null)) return null;
  const a = (d as Placed).rooms.reduce((s, r) => s + (Number.isFinite(r.area_m2) ? r.area_m2 : 0), 0);
  return a > 0 ? a : null;
}
