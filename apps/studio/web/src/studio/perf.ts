// The Numbers (decision AP16; STEP2.md section 4, WP1): the measures of the brief for the selection, a floor or the
// building, from the server's `performance` route. This file holds the logic the panel draws (ui/NumbersPanel.tsx): the
// scope from the canvas selection, the body of the request, the row model (the value in words, the rule, the worst
// apartment, who computed it) and the text an analytics request puts into the chat box. No React here.
//
// P2 (PERFORMANCE.md 7.2, AP40) adds the fields of H102 to the answer's types (optional, so an older server's answer
// still reads), what a reference selects (an issue's room, a dot's apartment, Select all) and the words the panel puts
// into the chat box for a design task. The panel's rows, headlines and lines are in studio/perfView.ts; the strips in
// studio/perfStrip.ts.
import type {
  PerfAnswerOverlayFields,
  PerfIssue,
  PerfPerApartmentOverlayFields,
  PerfRowOverlayFields,
  SelectionItem,
} from "./contract";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF, dot } from "../texts/performance";
import type { Code } from "../texts/server";

// ── the answer of `performance` ─────────────────────────────────────────────────────────────────────────────────────

export type PerfFigure = { label: string | null; rule: string; value: unknown; unit?: string; apartment?: string };
export type PerfPerApartment = {
  apartment: string;
  design: string | null;
  state: string;
  value: unknown;
  from: "tool" | "project tool" | "agent" | null;
  version: string | null;
  why: string | null;
  why_code?: Code;
  preview: boolean;
  draft: boolean;
  stale: boolean;
  how?: "script" | "judgement";
  job?: string;
  script?: string;
  tool_value?: unknown;
} & Partial<PerfPerApartmentOverlayFields>;
export type PerfCounts = {
  apartments: number;
  with_design: number;
  without_design: number;
  not_fitting: number;
  counted: number;
  not_applicable: number;
  not_computed: number;
  judge: number;
  computing: number;
  failed: number;
  stale: number;
  preview: number;
  draft: number;
  agent: number;
};
export type PerfRow = {
  id: string;
  title: string;
  section: string | null;
  /** `tool`: a tool computes the line; `judge`: its numbers differ from the tools' own; `no_tool`: no tool knows it */
  status: "tool" | "judge" | "no_tool";
  why: string | null;
  why_code?: Code;
  unit: string;
  rule: string | null;
  value: unknown;
  figures: PerfFigure[];
  worst: { apartment: string; value: unknown; label: string | null } | null;
  range: [number, number] | null;
  from: "tool" | "project tool" | "agent" | null;
  per_apartment: PerfPerApartment[];
  counts: PerfCounts;
  note: string;
  no_tool?: string;
  no_tool_code?: Code;
  help?: { figures: PerfFigure[]; value: unknown; unit: string; label: string };
  /** the line's text in the Design Knowledge (markup), and its target as the server read it (`perfMark.Target`) */
  text?: string | null;
  target?: unknown;
  tool?: string | null;
  /** the row's headline in words when the server writes it (the Shafts line, H312, IN84: "8 shafts for 20 apartments ·
   *  22 if every apartment had its own"), shown for several apartments in place of the one the page builds */
  headline?: string | null;
  /** the headline's parts with their codes (the server joins them with " · "), for the language shown */
  headline_codes?: readonly Code[] | null;
  /** a line of words for the expanded row, before its issues (the Shafts line: each apartment's own number) */
  detail?: string | null;
} & Partial<PerfRowOverlayFields>;
/** One apartment of the scope as the answer lists it (H102): its design and state. */
export type PerfApartment = {
  apartment: string;
  floor: number | null;
  design: string | null;
  state: string;
  fits: boolean | null;
  preview: boolean;
  draft: boolean;
  stale: boolean;
  why: string | null;
  why_code?: Code;
  area: number | null;
};
export type PerfAnswer = {
  subdivision: string;
  scope: { kind: "apartments" | "floor" | "building"; label: string; apartments: string[]; floor?: number };
  rows: PerfRow[];
  computing: number;
  stale: number;
  stamp: string;
  tools: string | null;
  floors: { floor: number; label: string; apartments: number }[];
  missing_measures?: boolean;
  apartments?: PerfApartment[];
} & Partial<PerfAnswerOverlayFields>;

// ── the scope ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** What the panel shows: the selection, one floor (1 for the apartments F1-..), or the building. `keep`: the
 *  apartments of the selection as they were when the panel itself selected something (a reference), so the list stays. */
export type ScopeChoice = { kind: "selection"; keep?: string[] } | { kind: "floor"; floor: number } | { kind: "building" };
export type ScopeBody = { apartments: string[] } | { floor: number } | { building: true };

/** The apartments of the selection (of the selected apartments and rooms), each once, in the order selected. */
export function selectionApartments(sel: SelectionItem[]): string[] {
  const out: string[] = [];
  for (const x of sel) if (x.apartment && !out.includes(x.apartment)) out.push(x.apartment);
  return out;
}

/** The scope the panel opens with: the selection when something is selected, else the building. */
export function defaultScope(sel: SelectionItem[]): ScopeChoice {
  return selectionApartments(sel).length ? { kind: "selection" } : { kind: "building" };
}

/** The scope after the selection changed: a new selection is shown; an emptied one falls back to the building; a
 *  floor or the building chosen by hand stays while nothing is selected. A selection the panel made itself (a click on
 *  an issue, a dot or Select all: `byPanel`) leaves the scope as it is, so the list the architect clicked in stays in view; the
 *  selection still becomes the chat's context. */
export function followSelection(cur: ScopeChoice, sel: SelectionItem[], byPanel = false): ScopeChoice {
  if (byPanel) return cur;
  if (selectionApartments(sel).length) return { kind: "selection" };
  return cur.kind === "selection" ? { kind: "building" } : cur;
}

/** The scope to keep while the panel selects something itself: the selection's apartments as they are now (a floor or
 *  the building stays as it is). */
export function keepScope(cur: ScopeChoice, sel: SelectionItem[]): ScopeChoice {
  if (cur.kind !== "selection") return cur;
  const apts = cur.keep ?? selectionApartments(sel);
  return apts.length ? { kind: "selection", keep: apts } : cur;
}

/** The apartments a Selection scope shows: those kept, else the selection's. */
export function choiceApartments(choice: ScopeChoice, sel: SelectionItem[]): string[] {
  return choice.kind === "selection" ? choice.keep ?? selectionApartments(sel) : [];
}

/** A selection as a key (its apartments and rooms in order): the panel remembers the one it made. */
export function selectionKey(sel: SelectionItem[]): string {
  return JSON.stringify(sel.map((x) => [x.apartment, x.room?.key ?? null]));
}

// ── references (PERFORMANCE.md 5.3, AP13): what a click in the panel selects on the canvas ──────────────────────────────

const sameRef = (a: SelectionItem, b: SelectionItem) => a.apartment === b.apartment && (a.room?.key ?? null) === (b.room?.key ?? null);

/** The selection item an issue points to: its room, or the apartment as a whole (an issue without a room). A draft's
 *  issue names no stored design. */
export function issueItem(i: Pick<PerfIssue, "apartment" | "design" | "room">): SelectionItem {
  return { apartment: i.apartment, room: i.room ? { key: i.room.key, name: i.room.name } : null, design: i.design && i.design !== "draft" ? i.design : null };
}

/** The selection after a click on a reference (an issue's room, a room word, a dot's apartment): that item alone; with
 *  Shift it is added, or taken away when it is selected already (as Shift on the canvas). */
export function refSelect(sel: SelectionItem[], item: SelectionItem, shift: boolean): SelectionItem[] {
  if (!shift) return [item];
  return sel.some((x) => sameRef(x, item)) ? sel.filter((x) => !sameRef(x, item)) : [...sel, item];
}

/** Select all of a row: every issue's room (or apartment), each once, worst first as the issues come; with Shift they
 *  are added to the selection. */
export function selectAll(sel: SelectionItem[], issues: readonly Pick<PerfIssue, "apartment" | "design" | "room">[], shift = false): SelectionItem[] {
  const out: SelectionItem[] = shift ? [...sel] : [];
  for (const i of issues) {
    const it = issueItem(i);
    if (!out.some((x) => sameRef(x, it))) out.push(it);
  }
  return out;
}

/** Whether an issue names a room of the selection (its own room or a room on its path or beside it): such an issue
 *  is highlighted, and its row comes first when one apartment is shown (as the edit card filters by the selected room). */
export function issueTouches(i: Pick<PerfIssue, "apartment" | "room" | "rooms">, sel: readonly SelectionItem[]): boolean {
  return sel.some((x) => x.room && x.apartment === i.apartment && (i.room?.key === x.room.key || (i.rooms ?? []).some((r) => r.key === x.room!.key)));
}

/** The text "Ask for a design task" puts into the chat box (the architect sends or changes it): for one apartment, or for the
 *  apartments of a scope that have no design yet. */
export function designRequest(words: string, without: readonly string[]): string {
  const T = textsIn(PERF);
  if (without.length === 1 && words === without[0]) return T.designRequestOne(words);
  return T.designRequest(words, without);
}

/** The `scope` of the request, or null for an empty selection (nothing to ask). */
export function scopeBody(choice: ScopeChoice, sel: SelectionItem[]): ScopeBody | null {
  if (choice.kind === "floor") return { floor: choice.floor };
  if (choice.kind === "building") return { building: true };
  const apts = choiceApartments(choice, sel);
  return apts.length ? { apartments: apts } : null;
}

export function scopeKey(choice: ScopeChoice, sel: SelectionItem[]): string {
  return JSON.stringify(scopeBody(choice, sel));
}

/** The scope in words, for the analytics request: "the building", "floor 2", "F2-03", "F2-03 and F2-04",
 *  "F1-02, F1-03 and F2-01". */
export function scopeWords(choice: ScopeChoice, sel: SelectionItem[]): string {
  const T = textsIn(PERF);
  if (choice.kind === "building") return T.theBuilding;
  if (choice.kind === "floor") return T.floorN(choice.floor);
  const a = choiceApartments(choice, sel);
  if (a.length <= 1) return a[0] ?? T.theSelection;
  return T.idsAnd(a);
}

/** The options of the scope switch: Selection (when something is selected), Floor 1 to n, Building. */
export function scopeOptions(floors: { floor: number; label: string }[], sel: SelectionItem[], cur?: ScopeChoice): { key: string; label: string; choice: ScopeChoice }[] {
  const kept = cur?.kind === "selection" && cur.keep ? cur : null;
  const apts = kept ? choiceApartments(kept, sel) : selectionApartments(sel);
  const n = apts.length;
  const out: { key: string; label: string; choice: ScopeChoice }[] = [];
  if (n) out.push({ key: "selection", label: n === 1 ? `Selection (${apts[0]})` : `Selection (${n} apartments)`, choice: kept ?? { kind: "selection" } });      // not-text: the scope switch is not drawn (no caller on the page)
  for (const f of floors) out.push({ key: `floor:${f.floor}`, label: f.label, choice: { kind: "floor", floor: f.floor } });
  out.push({ key: "building", label: "Building", choice: { kind: "building" } });      // not-text: not drawn, as above
  return out;
}

export function choiceKey(c: ScopeChoice): string {
  return c.kind === "floor" ? `floor:${c.floor}` : c.kind;
}

/** The text "Ask for an analytics job" puts into the chat box; the architect sends or changes it. */
export function analyticsRequest(title: string, words: string): string {
  const t = title.replace(/[.\s]+$/, "");
  return textsIn(PERF).analyticsRequest(t, words);
}

// ── the row model ───────────────────────────────────────────────────────────────────────────────────────────────────

function num(x: number): string {
  return String(Math.round(x * 1000) / 1000);
}

/** A value of the answer in a few words: a number with its unit, the counts or sums per kind, yes or no. */
export function formatValue(v: unknown, unit = ""): string {
  const T = textsIn(PERF);
  const u = unit ? ` ${unit}` : "";
  if (v === null || v === undefined) return T.noValue;
  if (typeof v === "boolean") return v ? T.yes : T.no;
  if (typeof v === "number") return `${dot(num(v))}${u}`;
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.length ? v.map((x) => formatValue(x)).join(", ") : T.none;
  if (typeof v === "object") {
    const e = Object.entries(v as Record<string, unknown>);
    return e.length ? `${e.map(([k, x]) => `${k} ${formatValue(x)}`).join(", ")}${u}` : T.none;
  }
  return String(v);
}

export type RowView = {
  id: string;
  title: string;
  section: string;
  /** the headline value in words, or null when the line has none for the scope */
  value: string | null;
  /** the other figures of the row: "mean 51.6 m²" */
  more: string[];
  /** the rule in small words: "sum", "mean weighted by area", "share of the total" */
  rule: string | null;
  worst: string | null;
  /** "18 of 24 apartments counted; ..." when not every apartment of the scope counted, else null */
  note: string | null;
  noTool: boolean;
  /** the line's numbers differ from the tools' own; the tools' value with their own numbers as a help */
  help: string | null;
  /** "computed by an agent" when an agent's numbers make the value */
  by: string | null;
  stale: boolean;
  perApartment: { apartment: string; value: string; design: string; from: string; state: string; why: string | null }[];
};

/** Where one apartment's number comes from, in words. (No part of the page reads the row view below, `sourceWords`,
 *  `STATE_WORDS`, `rowView` and `statusLine`, since the panel shows one object per analysis: their words reach no
 *  visitor and stay as they are.) */
export function sourceWords(e: PerfPerApartment): string {
  if (e.from === "agent") return `from ${e.job ?? e.version ?? "an analytics task"}, ${e.how === "script" ? "the agent's script" : "the agent's judgement"}`;      // not-text: not drawn
  if (e.from === "tool") return `the tools${e.version ? ` (${e.version.slice(0, 8)})` : ""}${e.stale ? ", older tool version" : ""}`;      // not-text: not drawn
  if (e.from === "project tool") return `a project tool${e.version ? ` (${e.version})` : ""}`;      // not-text: not drawn
  return "";
}

const STATE_WORDS: Record<string, string> = {
  "no design": "no design",      // not-text: not drawn
  "not fitting": "design does not fit",      // not-text: not drawn
  "not applicable": "does not apply",      // not-text: not drawn
  "not computed": "not computed",      // not-text: not drawn
  judge: "no tool computes it",      // not-text: not drawn
  computing: "computing",      // not-text: not drawn
  failed: "failed",      // not-text: not drawn
};

export function rowView(r: PerfRow): RowView {
  const unitOf = (f: PerfFigure) => f.unit ?? r.unit;
  const figs = r.figures ?? [];
  const has = r.value !== null && r.value !== undefined;
  const all = r.counts.counted === r.counts.apartments || (r.from === "agent" && r.counts.agent === r.counts.apartments);
  return {
    id: r.id,
    title: r.title,
    section: r.section ?? "",
    value: has ? formatValue(r.value, figs[0] ? unitOf(figs[0]) : r.unit) : null,
    more: figs.slice(1).map((f) => `${f.label ?? f.rule} ${formatValue(f.value, unitOf(f))}`),
    rule: r.rule,
    worst: r.worst && r.counts.counted > 1 ? `${r.worst.label ?? "worst"}: ${r.worst.apartment} (${formatValue(r.worst.value)})` : null,
    note: all ? null : r.note,
    noTool: r.status !== "tool",
    help: r.help && r.help.value !== null && r.help.value !== undefined ? `${r.help.label}: ${formatValue(r.help.value, r.help.unit)}` : null,
    by: r.from === "agent" ? "computed by an agent" : null,      // not-text: not drawn
    stale: r.counts.stale > 0,
    perApartment: r.per_apartment.map((e) => ({
      apartment: e.apartment,
      value: e.value !== null && e.value !== undefined ? formatValue(e.value, figs[0] ? unitOf(figs[0]) : r.unit) : "",
      design: e.design ? `${e.design}${e.preview ? " (preview)" : ""}${e.draft ? " (draft)" : ""}` : "",
      from: sourceWords(e),
      state: e.state === "ok" ? "" : STATE_WORDS[e.state] ?? e.state,
      why: e.state === "ok" ? null : e.why,
    })),
  };
}

/** The rows grouped by the section of the measures file, in the file's order. */
export function sections(rows: RowView[]): { section: string; rows: RowView[] }[] {
  const out: { section: string; rows: RowView[] }[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.section === r.section) last.rows.push(r);
    else out.push({ section: r.section, rows: [r] });
  }
  return out;
}

/** How long the panel waits before it asks again: soon while designs are computed, else a slow refresh that picks up
 *  changes of the brief made in the chat. */
export function pollMs(a: PerfAnswer | null): number {
  if (!a) return 5000;
  return a.computing > 0 || a.stale > 0 ? 1200 : 5000;
}

/** The status line under the header: what is computed, what is older, how many apartments have a design. */
export function statusLine(a: PerfAnswer): string {
  const parts: string[] = [];
  const n = a.scope.apartments.length;
  parts.push(`${a.scope.label}: ${n} apartment${n === 1 ? "" : "s"}`);
  if (a.computing > 0) parts.push(`computing the values of ${a.computing} design${a.computing === 1 ? "" : "s"}`);      // not-text: not drawn
  if (a.stale > 0) parts.push(`${a.stale} with values of an older tool version, computed again`);      // not-text: not drawn
  return parts.join(" · ");
}
