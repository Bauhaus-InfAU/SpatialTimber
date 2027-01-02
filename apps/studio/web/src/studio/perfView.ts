// What the Design performance panel shows (PERFORMANCE.md 1.3, 2, 3, 4 and 6; AP40; H103, P2), from the answer of
// `performance` with H102's fields. No React here; ui/NumbersPanel.tsx draws it.
//
// Which line goes where is a rule, not a list (1.3): (1) a line with a target always shows in the default view; (2) the
// outline facts (net floor area, outside wall, cross-ventilation, the type as drawn) go to the header, from the briefs,
// for every apartment designed or not; (3) a line that applies to no apartment of the scope collapses into one sentence;
// (4) a line named in the setting `performance.shown` shows in the default view (the Check and the 8 kept lines unless
// The architect changes it from the chat); (5) the other basic lines are the programme, one line for one apartment, left out for
// several; (6) the rest is under More (a line no tool computes too, with its "Ask for an analytics task"). The Check
// (the tools' verdict per design) comes first.
//
// Several apartments: each row says the count that matters in words with its denominator, never a sum or a mean of a
// design measure. Since the second round (PERFORMANCE.md 8.2, AP46; H123) a row counts its units, the smallest thing the
// line has a value for ("1 of 11 rooms below 90 · worst F1-04 Living room 50", studio/perfHist.ts `unitHeadline`), and its
// histogram is drawn beside it (ui/NumbersPanel.tsx); a row without units (a line no tool computes here, an agent's
// numbers) keeps the apartments' words ("2 of 6 miss · F1-02, F2-01 · 3 do not apply"). One apartment: the value with
// the target and the rooms as references. Unfinished work is coverage ("9 of 21 designed"), never a zero; a mark is a
// ring while it rests on part of the scope.
import { roomShort } from "../design/model";
import type { PerfCheckRow, PerfCoverage, PerfIssue, PerfOutlineFacts, PerfOutlineTotal, PerfUnits, SelectionItem } from "./contract";
import type { PerfAnswer, PerfPerApartment, PerfRow } from "./perf";
import { formatValue, issueTouches } from "./perf";
import { apartmentMark, checkMark, headerMarks, isPartial, lineDot, rowMark, targetOf } from "./perfMark";
import type { Dot, Mark, Target } from "./perfMark";
import { numWords, pctWords, targetValues, valueWords, worstFirst } from "./perfStrip";
import type { ByType, StripEntry, StripSpec } from "./perfStrip";
import { unitFacts, unitFactsWords } from "./perfHist";
import type { UnitFacts } from "./perfHist";
import type { Code } from "../texts/server";
import { lookUnits } from "./measureLook";
import { PERF_SHOWN } from "./settings";
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import { PERF, dot, lineName, lineTitle, targetSaid, unitSaid } from "../texts/performance";
import type { Miss } from "../texts/performance";
import { said } from "../texts/server";

/** The four lines the outline decides (PERFORMANCE.md 1.1 point 1): shown in the header, never as rows. */
export const OUTLINE_LINES: readonly string[] = ["net-floor-area", "room-outside-wall", "window-directions", "apartment-type-drawn"];
/** The row id of the Check. */
export const CHECK = "check";

/** The line ids of the setting `performance.shown` (commas or spaces between them), each once. */
export function shownOf(setting: string | null | undefined): string[] {
  const out: string[] = [];
  for (const x of String(setting ?? PERF_SHOWN).split(/[\s,;]+/)) {
    const id = x.trim().toLowerCase();
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** A line's title without its full stop: "Walk-through rooms." -> "Walk-through rooms". */
export const titleOf = (t: string): string => t.replace(/[.\s]+$/, "");

/** The names the studio shows a line by where they differ from the brief's title (AP62; the server's
 *  `perfunits.SHOWN_TITLES`, which sends them already): the measure `daylight-depth`, "Dark area" in the briefs, is shown
 *  as "Daylight"; its id and values unchanged. */
export const SHOWN_TITLES: Readonly<Record<string, string>> = { "daylight-depth": "Daylight" };
/** A row's title as shown: its shown name, else its title without its full stop (in German the line's name by its id
 *  while the title is the standard's; a title the project reworded as written: texts/performance.ts `lineTitle`). */
export const shownTitle = (id: string, t: string): string => (SHOWN_TITLES[id] ? lineName(id, SHOWN_TITLES[id]) : lineTitle(id, titleOf(t)));

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** A basic line (the programme of a plan: rooms, areas, kitchen, sleeping places, access), by the measures file's
 *  section. */
export const isBasic = (r: Pick<PerfRow, "section">): boolean => /basic/i.test(r.section ?? "");

/** The line applies to no apartment of the scope that has a design (Rooms facing only north without a north in the
 *  brief): nothing counted, nothing measuring, at least one not applicable. */
export function appliesToNone(r: Pick<PerfRow, "counts">): boolean {
  const c = r.counts;
  return c.not_applicable > 0 && c.counted === 0 && c.computing === 0 && c.failed === 0 && c.not_computed === 0 && c.judge === 0;
}

export type Place = "default" | "header" | "na" | "programme" | "more";

/** Where a line goes (the rule of 1.3, in its order). */
export function placeOf(r: PerfRow, shown: readonly string[]): Place {
  if (targetOf(r)) return "default";
  if (OUTLINE_LINES.includes(r.id)) return "header";
  if (appliesToNone(r)) return "na";
  if (shown.includes(r.id)) return "default";
  if (r.status === "no_tool") return "more";
  if (isBasic(r)) return "programme";
  return "more";
}

// ── the strip of a row ─────────────────────────────────────────────────────────────────────────────────────────────

const LENGTH_UNIT = /^(m|m²|m2|m\/m²|m\/m2)$/;
/** Units of a count: a value in them is written without the unit where the rooms follow ("1, target 0 · Bedroom"). */
const COUNT_UNIT = /^(rooms?|doors?|apartments?|places?|kitchens?|corners?)$/;

/** The values the strip plots: every apartment with a value of its own (`strip`), its type, its mark against the row's
 *  target (on its value in the row's units), a draft or a preview. */
export function stripEntries(r: PerfRow, t: Target | null = targetOf(r)): StripEntry[] {
  return r.per_apartment
    .filter((e) => num(e.strip))
    .map((e) => ({ apartment: e.apartment, type: e.type ?? null, value: e.strip as number, mark: t ? apartmentMark(e.value, t) : "none", draft: !!e.draft, preview: !!e.preview }));
}

/** How the strip reads its values: a share in % (its label names a share), whole numbers (a count), the unit, the
 *  target, and for a line without a target which end is worse (the end of the row's worst apartment). Null: no strip. */
export function stripSpec(r: PerfRow, entries: readonly StripEntry[] = stripEntries(r), t: Target | null = targetOf(r)): StripSpec | null {
  const s = r.strip;
  if (!s) return null;
  const percent = s.unit === "" && /\bshare\b/i.test(s.label);
  const integer = !percent && s.unit !== "" && !LENGTH_UNIT.test(s.unit) && entries.every((e) => Number.isInteger(e.value));
  let worse: StripSpec["worse"] = null;
  if (!t && r.worst && entries.length) {
    const vs = entries.map((e) => e.value);
    const lo = Math.min(...vs);
    const hi = Math.max(...vs);
    const w = entries.find((e) => e.apartment === r.worst!.apartment)?.value;
    if (num(w) && hi > lo) worse = w >= hi ? "higher" : w <= lo ? "lower" : null;
    if (!worse) worse = /highest|most|largest/i.test(r.worst.label ?? "") ? "higher" : /lowest|least|shallowest|smallest|narrowest/i.test(r.worst.label ?? "") ? "lower" : null;
  }
  return { percent, integer, unit: s.unit, target: t, worse };
}

// ── words ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** "F1-02, F2-01" (at most `n`, then "+3"). */
export function idsWords(ids: readonly string[], n = 4): string {
  return ids.length <= n ? ids.join(", ") : `${ids.slice(0, n).join(", ")} +${ids.length - n}`;
}

/** The target's number in words: "90", "100 %", "0". */
function targetNumber(t: Target): string {
  const v = targetValues(t);
  if (t.better === "range" && v.length === 2) return `${textsIn(PERF).toRange(numWords(t.range![0]), numWords(t.range![1]))}${t.unit ? ` ${t.unit}` : ""}`;
  return `${numWords(t.value ?? 0)}${t.unit ? ` ${t.unit}` : ""}`;
}

/** The words of an apartment that is not counted: "no design", "does not apply (the plan has no bedroom ...)". */
export function stateWords(e: Pick<PerfPerApartment, "state" | "why" | "why_code">): string {
  const T = textsIn(PERF);
  const why = e.why ? said(e.why, e.why_code) : null;
  switch (e.state) {
    case "no design":      // not-text: a state's id
      return T.noDesignYet;
    case "not fitting":      // not-text: a state's id
      return T.stateNotFitting(why);
    case "not applicable":      // not-text: a state's id
      return T.stateNotApplicable(why);
    case "computing":
      return T.measuring;
    case "failed":
      return T.stateFailed(why);
    case "judge":
      return T.noTool;
    case "not computed":      // not-text: a state's id
      return T.notComputed;
    default:
      return e.state;
  }
}

/** From this many counted apartments that all miss a target, the row says "every designed apartment misses it" instead
 *  of naming them (a property of the building, PERFORMANCE.md 1.1 point 5). */
export const SYSTEMIC = 5;

/** A row's headline for several apartments (PERFORMANCE.md 3). */
export function headline(r: PerfRow, entries: readonly StripEntry[], spec: StripSpec | null, t: Target | null): string {
  const T = textsIn(PERF);
  const c = r.counts;
  const na = T.naTail(c.not_applicable);
  if (!entries.length) {
    if (r.status === "no_tool") return T.noTool;
    if (c.computing > 0) return T.measuringN(c.computing);
    if (c.failed > 0) return T.measuringFailedFor(c.failed);
    return T.noDesignMeasured(na);
  }
  const s: StripSpec = spec ?? { percent: false, integer: false, unit: r.unit, target: t, worse: null };
  // a count keeps its unit in a headline without a target ("worst F1-04: 2 doors"); against a target the rooms are named
  const words = (e: Pick<StripEntry, "value">) =>
    s.integer && s.unit && !t ? `${numWords(e.value)} ${unitSaid(s.unit, e.value, getLang(), r.id)}` : valueWords(e.value, s);
  const M = entries.length;
  if (t && t.factor !== null) {
    const order = worstFirst(entries, s);
    const misses = order.filter((e) => e.mark !== "good");
    if (!misses.length) return T.allMeet(M, `${order[0].apartment}: ${words(order[0])}`, na);
    const named = misses.map((e) => (s.integer ? (e.value > 1 ? `${e.apartment} (${numWords(e.value)})` : e.apartment) : `${e.apartment} ${words(e)}`));
    // a systemic miss (every counted apartment misses) is one finding, not a list of failures
    if (misses.length === M && M > 1) return T.noneMeet(M, M >= SYSTEMIC, idsWords(named), na);
    const miss: Miss = t.better === "higher" ? { kind: "below", words: targetNumber(t) } : t.better === "lower" ? ((t.value ?? 0) === 0 ? { kind: "miss" } : { kind: "above", words: s.percent && num(t.value) ? pctWords(t.value) : targetNumber(t) }) : { kind: "outside" };
    return T.someMiss(misses.length, M, miss, idsWords(named), na);
  }
  // no target: the worst and the spread; a count of rooms as rooms in apartments; a share of the floor as its ratio
  const order = worstFirst(entries, s);
  if (s.integer && /^rooms?$/.test(s.unit)) {
    const total = entries.reduce((a, e) => a + e.value, 0);
    const some = order.filter((e) => e.value > 0);
    if (!total) return T.noneInApartments(M, na);
    return T.roomsInApartments(total, some.length, idsWords(some.map((e) => e.apartment)), na);
  }
  const vs = entries.map((e) => e.value);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const worst = s.worse ? order[0] : null;
  const bare = (v: number) => (s.percent ? dot(String(Math.round(v * 1000) / 10)) : numWords(v));
  const spread = M > 1 ? (hi - lo < 1e-9 ? T.allValue(words({ value: hi } as StripEntry)) : T.spread(bare(lo), words({ value: hi } as StripEntry))) : "";
  if (s.percent && /share of the total/i.test(r.rule ?? "") && num(r.value)) return `${T.ofTheFloor(pctWords(r.value))}${worst ? ` · ${T.worstOf(worst.apartment, words(worst))}` : ""}${na}`;
  const parts = [worst ? T.worstOf(worst.apartment, words(worst)) : M === 1 ? `${entries[0].apartment}: ${words(entries[0])}` : "", spread].filter(Boolean);
  return `${parts.join(" · ")}${na}`;
}

/** A row's headline for several apartments counted in its units (PERFORMANCE.md 8.2), with the apartments where the line
 *  does not apply ("· 3 do not apply"); null when the row has no unit (then `headline` speaks of apartments). */
export function unitsLine(r: Pick<PerfRow, "counts">, units: PerfUnits | null, t: Target | null): string | null {
  const s = unitsSource(r, units, t);
  return s ? sourceWords(s) : null;
}

/** What a row's headline for several apartments is worded from, where that is a few values that can be kept: the
 *  server's own headline with its codes (`coded`), or the facts of the line's units with the row's target and the
 *  number of apartments the line does not apply to (`units`). A variant's record keeps it (studio/variantRecord.ts) and
 *  `sourceWords` says it in the language shown at that moment; the panel's own headline is the same call. */
export type HeadlineSource =
  | { kind: "coded"; text: string; codes: readonly Code[] | null }
  | { kind: "units"; facts: UnitFacts; target: Pick<Target, "better" | "value" | "range" | "unit" | "words" | "factor"> | null; na: number };

function unitsSource(r: Pick<PerfRow, "counts">, units: PerfUnits | null, t: Target | null): HeadlineSource | null {
  const facts = units ? unitFacts(units) : null;
  if (!facts) return null;
  const target = t ? { better: t.better, value: t.value, range: t.range, unit: t.unit, words: t.words, factor: t.factor } : null;
  return { kind: "units", facts, target, na: r.counts.not_applicable };
}

/** The source of a row's headline for several apartments; null where the headline is built from the apartments' own
 *  values (`headline`), which are not kept. */
export function headlineSource(r: PerfRow, units: PerfUnits | null, t: Target | null): HeadlineSource | null {
  if (r.headline) return { kind: "coded", text: r.headline, codes: r.headline_codes ?? null };
  return unitsSource(r, units, t);
}

/** A headline's source in words, in the language shown. */
export function sourceWords(s: HeadlineSource): string {
  if (s.kind === "coded") return said(s.text, s.codes ?? undefined, undefined, " · ");
  const w = unitFactsWords(s.facts, s.target);
  return s.na > 0 ? textsIn(PERF).doNotApply(w, s.na) : w;
}

/** The Check's headline for several: "7 of 9 valid · F1-05, F1-07". */
export function checkHeadline(c: PerfCheckRow): string {
  const T = textsIn(PERF);
  const k = c.counts;
  if (!k.counted) {
    if (k.computing > 0) return T.measuringN(k.computing);
    if (k.failed > 0) return T.measuringFailedFor(k.failed);
    return T.noDesignMeasured("");
  }
  const bad = c.per_apartment.filter((e) => e.valid === false).map((e) => e.apartment);
  const judged = k.valid + k.not_valid;
  return T.checkValid(k.valid, judged, bad.length ? idsWords(bad) : "", k.not_judged);
}

/** A row's value for one apartment (PERFORMANCE.md 2): "94.8, at least 90", "2.7 m² (6.4 %)", "1, target 0", "6.9 %",
 *  "does not apply (...)"; the issues follow as references. */
export function oneValue(r: PerfRow, spec: StripSpec | null, t: Target | null): string {
  const e = r.per_apartment[0];
  if (!e) return textsIn(PERF).noValue;
  if (e.state !== "ok") return stateWords(e);
  const v = e.value;
  let w: string;
  if (num(v)) {
    const s = e.strip;
    // a count's unit is left out before the target ("1, target 0 · Bedroom"), else in the singular for 1 ("1 room")
    const unit = !r.unit || (COUNT_UNIT.test(r.unit) && t) ? "" : ` ${COUNT_UNIT.test(r.unit) ? unitSaid(r.unit, v, getLang(), r.id) : r.unit}`;
    w = spec?.percent && num(s) && Math.abs(s - v) < 1e-9 ? pctWords(v) : `${numWords(v)}${unit}`;
    if (spec?.percent && num(s) && Math.abs(s - v) >= 1e-9) w += ` (${pctWords(s)})`;
  } else w = formatValue(v, r.unit);
  if (t && t.factor !== null) w += t.better === "lower" && (t.value ?? 0) === 0 ? textsIn(PERF).targetZero : `, ${targetSaid(t.words)}`;
  return w;
}

/** The Check for one apartment: "valid", "not valid", "not judged", or the apartment's state. */
export function checkOne(c: PerfCheckRow): string {
  const T = textsIn(PERF);
  const e = c.per_apartment[0];
  if (!e) return T.noValue;
  if (e.state !== "ok") return stateWords(e);
  return e.valid === true ? T.valid : e.valid === false ? T.notValid : T.notJudged;
}

// ── the lines above the rows ─────────────────────────────────────────────────────────────────────────────────────────

const typeRank = (t: string) => {
  const m = /^(\d+)/.exec(t);
  return m ? Number(m[1]) : 99;
};

/** The coverage per type in order: "1r 3/7 · 2r 3/6 · 3r 1/2 · 4r 2/4 · 5r 0/2". */
export function typeCoverage(byType: ByType): string {
  return Object.keys(byType)
    .sort((a, b) => typeRank(a) - typeRank(b) || a.localeCompare(b))
    .map((k) => `${k} ${byType[k].designed}/${byType[k].apartments}`)
    .join(" · ");
}

/** The coverage line (several): "Building · 9 of 21 designed · 0 faded · 0 measuring", a failed, preview or draft count
 *  when there is one; in Selection also the ids without a design or whose design does not fit. */
export function coverageLine(label: string, c: PerfCoverage, selection: boolean): string {
  // the panel draws no line of `lines` since 2026-12-16 (one object per analysis): these words reach no visitor
  const parts = [label, `${c.designed} of ${c.apartments} designed`, `${c.not_fitting.length} faded`, `${c.computing.length} measuring`];
  if (c.failed.length) parts.push(`${c.failed.length} failed`);
  if (c.preview) parts.push(`${c.preview} preview`);
  if (c.draft) parts.push(`${c.draft} draft`);
  if (selection) {
    for (const a of c.without_design.slice(0, 6)) parts.push(`${a} no design`);      // not-text: not drawn (see above)
    if (c.without_design.length > 6) parts.push(`${c.without_design.length - 6} more without a design`);      // not-text: not drawn
    for (const f of c.not_fitting.slice(0, 4)) parts.push(`${f.apartment} does not fit`);      // not-text: not drawn
  }
  return parts.join(" · ");
}

/** An area in words: one decimal ("114.1", "487.5"), a whole number from 1000 m² ("1457"). */
const area = (m2: number) => (m2 >= 1000 ? String(Math.round(m2)) : (Math.round(m2 * 10) / 10).toFixed(1));

/** The kinds of cross-ventilation in words: "through 8, corner 4, single 9" (the kinds with apartments). */
function kindsWords(kinds: PerfOutlineTotal["kinds"]): string {
  const k = (["through", "corner", "single", "none"] as const).filter((x) => kinds[x] > 0).map((x) => `${x === "none" ? "no facade" : x} ${kinds[x]}`);      // not-text: the outline's line, not drawn
  return k.join(", ");
}

/** The outline facts of several apartments in one line: "Outline: 1457 m² in 21 · through 8, corner 4, single 9". */
export function outlineLine(t: PerfOutlineTotal): string {
  const kinds = kindsWords(t.kinds);
  return `Outline: ${area(t.area_m2)} m² in ${t.apartments}${kinds ? ` · ${kinds}` : ""}`;
}

/** "J8/F2-01/A" -> "J8-A"; a draft stays "draft". */
export function designLabel(id: string | null | undefined): string | null {
  if (!id) return null;
  const m = /^(J\d+)\/[^/]+\/(\w+)$/.exec(id);
  return m ? `${m[1]}-${m[2]}` : id;
}

/** The apartments drawn as another type than briefed: "F1-03 3r drawn, 2r briefed". */
export function notAsBriefed(rows: readonly PerfRow[], outline: Record<string, PerfOutlineFacts> | undefined): string[] {
  const r = rows.find((x) => x.id === "apartment-type-drawn");
  if (!r || !outline) return [];
  const out: string[] = [];
  for (const e of r.per_apartment) {
    const briefed = outline[e.apartment]?.type ?? null;
    if (e.state === "ok" && typeof e.value === "string" && briefed && e.value !== briefed) out.push(`${e.apartment} ${e.value} drawn, ${briefed} briefed`);
  }
  return out;
}

/** The header of one apartment: "F2-01 · 2r as briefed · 50.8 m² · corner N W · 14.4 m facade · J8-A"; without a design
 *  the outline facts alone. The area is the outline's; a design whose net floor area differs (a loggia taken out) adds
 *  it ("114.1 m² (net 104.7)"). */
export function apartmentHead(a: PerfAnswer, id: string): string {
  const T = textsIn(PERF);
  const o = a.outline?.[id];
  const ap = (a.apartments ?? []).find((x) => x.apartment === id);
  const designed = ap?.state === "ok";
  const drawn = a.rows.find((x) => x.id === "apartment-type-drawn")?.per_apartment.find((e) => e.apartment === id);
  const parts = [id];
  if (o?.type) {
    const d = designed && drawn?.state === "ok" && typeof drawn.value === "string" ? drawn.value : null;
    parts.push(d ? (d === o.type ? T.asBriefed(o.type) : T.drawnBriefed(d, o.type)) : T.typeName(o.type));
  }
  if (o) {
    const net = a.rows.find((x) => x.id === "net-floor-area")?.per_apartment.find((e) => e.apartment === id);
    const nv = designed && net?.state === "ok" && num(net.value) ? net.value : null;
    parts.push(T.areaNet(area(o.area_m2), nv !== null && Math.abs(nv - o.area_m2) >= 0.1 ? area(nv) : null));
    parts.push(T.ventKind(o.kind as never, o.directions));
    parts.push(T.mFacade(numWords(Math.round(o.facade_m * 10) / 10)));
  }
  const d = designLabel(ap?.design);
  if (d && designed) parts.push(T.designState(d, !!ap?.draft, !!ap?.preview));
  return parts.join(" · ");
}

/** The room types in the order the programme names them. */
const ROOM_ORDER = ["Living room", "Studio", "Kitchen", "Open kitchen", "Bedroom", "Children", "Corridor", "Bathroom", "WC"];      // not-text: the server's room types, ids here

/** The programme of one apartment in one line (PERFORMANCE.md 2): "Living, Kitchen, Bedroom, Hall, Bath · sleeps 2";
 *  null when the lines that give it are not ticked or not counted. */
export function programmeLine(rows: readonly PerfRow[]): string | null {
  const by = (id: string) => rows.find((x) => x.id === id);
  const counted = (r: PerfRow | undefined) => (r && r.per_apartment[0]?.state === "ok" ? r : null);
  const rc = counted(by("room-count"));
  let types: [string, number][] = [];
  const perType = rc?.figures.find((f) => f.value && typeof f.value === "object" && !Array.isArray(f.value))?.value as Record<string, unknown> | undefined;
  if (perType) types = Object.entries(perType).filter((x): x is [string, number] => num(x[1]) && x[1] > 0);
  else {
    const ra = counted(by("room-area"))?.per_apartment[0]?.value;
    if (ra && typeof ra === "object" && !Array.isArray(ra)) types = Object.keys(ra).map((k) => [k, 1]);
  }
  if (!types.length) return null;
  const rank = (k: string) => (ROOM_ORDER.includes(k) ? ROOM_ORDER.indexOf(k) : ROOM_ORDER.length);
  const rooms = types
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([k, n]) => `${roomShort(k)}${k === "Open kitchen" ? " (open)" : ""}${n > 1 ? ` ×${n}` : ""}`);      // not-text: a room type's id; the programme's line is not drawn
  const sp = counted(by("sleeping-places"))?.per_apartment[0]?.value;
  return `${rooms.join(", ")}${num(sp) ? ` · sleeps ${sp}` : ""}`;
}

/** The lines that apply to no apartment of the scope, in one sentence: "1 line does not apply: Rooms facing only north
 *  (the brief lacks orientation)". */
export function naSentence(rows: readonly PerfRow[]): string | null {
  if (!rows.length) return null;
  const one = (r: PerfRow) => {
    const e = r.per_apartment.find((x) => x.state === "not applicable" && x.why);      // not-text: a state's id
    const why = e?.why ? said(e.why, e.why_code) : null;
    return `${shownTitle(r.id, r.title)}${why ? ` (${why})` : ""}`;
  };
  return textsIn(PERF).linesNotApply(rows.length, rows.map(one).join("; "));
}

// ── the panel ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type RowModel = {
  id: string;
  title: string;
  mark: Mark;
  /** the mark rests on part of the scope: drawn as a ring */
  ring: boolean;
  /** the dot before the name (R19, H284; `perfMark.lineDot`): the mark, or `open` (data, no threshold), and its words */
  dot: Dot;
  why: string;
  /** several: the headline; one: the value with the target */
  headline: string;
  /** several: what the headline is worded from, where it can be kept (`HeadlineSource`); else null */
  source: HeadlineSource | null;
  /** grey: nothing counted, or a line without a target */
  quiet: boolean;
  /** the row draws on the canvas (its eye) */
  overlay: boolean;
  spec: StripSpec | null;
  entries: StripEntry[];
  /** the units the line counts, for its histogram (PERFORMANCE.md 8.1, 8.2); null for a line without them */
  units: PerfUnits | null;
  issues: PerfIssue[];
  issuesTotal: number;
  target: Target | null;
  /** the measure's row (for its text and how it is computed); null for the Check */
  row: PerfRow | null;
  /** an issue of the row names a selected room */
  touches: boolean;
};

export type PanelView = {
  /** the scope is one apartment */
  one: boolean;
  apartment: string | null;
  /** no apartment of the scope has a design yet (nothing measuring either) */
  nothing: boolean;
  /** the closed header's words: "9/21 designed", "nothing designed yet", "measuring 3"; "" for one designed apartment */
  status: string;
  marks: ReturnType<typeof headerMarks>;
  /** the lines under the scope switch: the coverage, the types, the outline (several); the header and the programme
   *  (one) */
  lines: string[];
  rows: RowModel[];
  more: RowModel[];
  na: string | null;
  /** the apartments of the scope without a design (for "Ask for a design task") */
  without: string[];
  /** apartments whose type as drawn differs from the brief */
  notBriefed: string[];
};

function checkRow(c: PerfCheckRow, one: boolean, sel: readonly SelectionItem[]): RowModel {
  const mark = checkMark(c.counts);
  const T = textsIn(PERF);
  return {
    id: CHECK,
    title: lineName(CHECK, titleOf(c.title || T.check)),
    mark,
    dot: mark,
    why: c.counts.counted === 0 ? T.checkNoData : T.checkWhy(mark, c.counts.valid, c.counts.counted),
    ring: isPartial({ apartments: c.counts.apartments, counted: c.counts.counted }),
    headline: one ? checkOne(c) : checkHeadline(c),
    source: null,
    quiet: c.counts.counted === 0,
    overlay: true,
    spec: null,
    entries: [],
    units: c.units ?? null,
    issues: c.issues,
    issuesTotal: c.issues_total,
    target: null,
    row: null,
    touches: c.issues.some((i) => issueTouches(i, sel)),
  };
}

function measureRow(r: PerfRow, one: boolean, sel: readonly SelectionItem[]): RowModel {
  const t = targetOf(r);
  const entries = stripEntries(r, t);
  const spec = stripSpec(r, entries, t);
  const rm = rowMark(r);
  const issues = r.issues ?? [];
  const units = lookUnits(r.id, r.units && Array.isArray(r.units.values) ? r.units : null);
  // R19 (H284): data is a counted apartment with a value on the strip or with counted units; the dot by `lineDot`
  const data = (r.counts?.counted ?? 0) > 0 && (entries.length > 0 || (units?.values.length ?? 0) > 0);
  const d = lineDot(entries.length ? rm : { ...rm, mark: "none" }, data, units);
  const source = one ? null : headlineSource(r, units, t);
  return {
    id: r.id,
    title: shownTitle(r.id, r.title),
    mark: d.mark,
    ring: d.mark !== "none" && isPartial(r.counts),
    dot: d.dot,
    why: d.why,
    headline: r.headline ? said(r.headline, r.headline_codes ?? undefined, undefined, " · ") : one ? oneValue(r, spec, t) : source ? sourceWords(source) : headline(r, entries, spec, t),
    source,
    quiet: d.dot === "none" || d.dot === "open",
    overlay: !!r.overlay,
    spec,
    entries,
    units,
    issues,
    issuesTotal: r.issues_total ?? issues.length,
    target: t,
    row: r,
    touches: issues.some((i) => issueTouches(i, sel)),
  };
}

/** The panel for an answer: the rows by the rule of 1.3, the Check first, More, the lines above, the header's marks. */
export function panelView(a: PerfAnswer, opts: { shown?: string | null; selection?: readonly SelectionItem[]; main?: readonly string[] | null } = {}): PanelView {
  const shown = shownOf(opts.shown);
  const sel = opts.selection ?? [];
  const one = a.scope.apartments.length === 1;
  const id = one ? a.scope.apartments[0] : null;
  const cov = a.coverage ?? null;
  const designed = cov ? cov.designed : a.rows[0]?.counts.with_design ?? 0;
  const measuring = cov ? cov.computing.length : a.computing;
  const nothing = designed === 0 && measuring === 0;
  const without = cov ? cov.without_design : [];

  const placed = a.rows.map((r) => ({ r, place: placeOf(r, shown) }));
  const check = a.check ? checkRow(a.check, one, sel) : null;
  const rows: RowModel[] = [];
  const more: RowModel[] = [];
  if (check) (shown.includes(CHECK) ? rows : more).push(check);
  for (const { r, place } of placed) {
    if (place === "default") rows.push(measureRow(r, one, sel));
    else if (place === "more") more.push(measureRow(r, one, sel));
  }
  // round 2 (R19, H288): `main` names the rows of the main section in their order; every other row, the Check and the
  // lines with a target among them, folds under "more" in the order it had
  if (opts.main) {
    const all = [...rows, ...more];
    const mainRows = opts.main.flatMap((id) => all.filter((r) => r.id === id));
    const rest = all.filter((r) => !opts.main!.includes(r.id));
    rows.splice(0, rows.length, ...mainRows);
    more.splice(0, more.length, ...rest);
  }
  // one apartment with a room selected: the rows naming that room come first (as the edit card filters by it)
  if (one && sel.some((x) => x.room && x.apartment === id)) rows.sort((x, y) => Number(y.touches) - Number(x.touches));
  const na = naSentence(placed.filter((x) => x.place === "na").map((x) => x.r));

  const marks = headerMarks(rows.filter((x) => x.mark !== "none").map((x) => ({ mark: x.mark, ring: x.ring })));
  let status: string;
  const T = textsIn(PERF);
  if (one) status = nothing ? T.noDesignYet : measuring ? T.measuring : "";
  else status = nothing ? T.nothingDesignedYet : T.statusSeveral(designed, cov?.apartments ?? a.scope.apartments.length, measuring);

  const lines: string[] = [];
  const notBriefed = notAsBriefed(a.rows, a.outline);
  if (one && id) {
    lines.push(apartmentHead(a, id));
    const ap = (a.apartments ?? []).find((x) => x.apartment === id);
    if (ap && ap.state !== "ok" && ap.state !== "no design") lines.push(stateWords(ap));      // not-text: a state's id
    else if (!nothing) {
      const p = programmeLine(a.rows);
      if (p) lines.push(p);
    }
  } else {
    if (cov) {
      lines.push(coverageLine(a.scope.label, cov, a.scope.kind === "apartments"));
      const types = typeCoverage(cov.by_type);
      if (types) lines.push(types);
    }
    if (a.outline_total) lines.push(outlineLine(a.outline_total));
    if (notBriefed.length) lines.push(`Not as briefed: ${notBriefed.join(" · ")}`);      // not-text: not drawn
  }
  return { one, apartment: id, nothing, status, marks, lines, rows, more, na, without, notBriefed };
}
