// The histogram of a Design performance line (PERFORMANCE.md 8.2, decision AP46; H123): 10 rounded bars of one width to
// the right of the line's heading, a bar's height the number of units in its tenth of the range. The units are the ones
// the server counts for the line (`PerfUnits`, `perfunits.row_units`: rooms, sleeping rooms, wet rooms, halls; the
// apartment for Circulation share, Interior wall length and the Check).
// - A number line's range runs from the line's start (`from`) to the larger of its highest value and its per-unit
//   target, widened to ten equal steps of a round size (1, 2, 2.5 or 5 times a power of ten; whole numbers at least 1,
//   no 2.5); a value on a step's edge goes into the step above, the top value into the last bar.
// - A yes/no line uses the two outer bars: left the units with the finding, right the others.
// - Colour: grey without a target; with one a bar whose units all meet it is grey, a bar with a unit that misses goes
//   from grey to the accent by the distance of its middle from the target (35 % of the way at the target, the full
//   accent at the far end of the range on the bad side; a yes/no line's left bar is that far end).
// - Words: a bar's ("50 to 60", "6 corners", "only through another room"), a unit's ("F1-04 · Living room 50"), and the
//   line's headline counting units ("1 of 11 rooms below 90 · worst F1-04 Living room: 50").
// No React here; ui/NumbersPanel.tsx draws it and lights the units on the canvas (ui/usePerfOverlay.ts).
import type { PerfUnitValue, PerfUnits } from "./contract";
import { numWords, pctWords } from "./perfStrip";
import type { Target } from "./perfMark";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF, dot, isCount, roomSaid, specWord, targetSaid, unitSaid } from "../texts/performance";
import type { End, Miss } from "../texts/performance";

/** The sizes in px (mockup E): 10 bars of 10 px, 4 px apart, at most 34 px high in a box 36 px high. */
export const HIST = { bars: 10, barW: 10, gap: 4, h: 36, maxH: 34, minH: 6, stubH: 3 } as const;
export const HIST_W = HIST.bars * HIST.barW + (HIST.bars - 1) * HIST.gap;
/** The grey of a bar on the good side (or of a line without a target), the stub of an empty bar, the default accent. */
export const GREY: [number, number, number] = [203, 195, 182];
export const STUB = "#e9e3d9";
export const ACCENT = "#b5532f";
/** How far towards the accent a bar with a miss is coloured at the target (it grows to 1 at the range's far end). */
export const RAMP_FROM = 0.35;

const EPS = 1e-9;
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export type HistBar = {
  index: number;
  /** the units in the bar, in the order the server lists them */
  units: PerfUnitValue[];
  /** the bar's span (number lines), null for a yes/no line's bar */
  lo: number | null;
  hi: number | null;
  /** the bar's words: "50 to 60", "6 corners", "only through another room" */
  words: string;
  /** a unit of the bar misses the target */
  miss: boolean;
  /** how far from grey towards the accent (0 grey) */
  t: number;
  /** its colour (rgb) and its height in px */
  colour: string;
  height: number;
};

export type Hist = {
  kind: "number" | "yesno";
  bars: HistBar[];
  /** the range of a number line and the size of one step */
  lo: number | null;
  step: number | null;
  /** where the per-unit target stands in the box (px from the left), null without one (and for a yes/no line) */
  targetX: number | null;
  /** the most units in a bar */
  max: number;
  /** the number of units */
  n: number;
};

// ── the range ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The round step of 10 bars over `span`: the smallest of 1, 2, 2.5 and 5 times a power of ten that covers a tenth of
 *  it; for whole numbers at least 1 and never 2.5 times a power of ten. */
export function niceStep(span: number, whole = false): number {
  const raw = Math.max(span, 0) / HIST.bars;
  if (raw <= 0) return whole ? 1 : 0.1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const steps = whole ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  for (const s of steps) {
    const v = s * p;
    if (v >= raw - EPS * p && (!whole || v >= 1)) return round(v);
  }
  return whole ? Math.max(1, round(10 * p)) : round(10 * p);
}

const round = (v: number) => Math.round(v * 1e9) / 1e9;

/** The per-unit target's numbers on the values' axis: [value] or [low, high]. */
function targetNums(t: PerfUnits["target"]): number[] {
  if (!t) return [];
  if (t.better === "range" && t.range) return [t.range[0], t.range[1]];
  return num(t.value) ? [t.value] : [];
}

/** [start, step] of a number line over its values (and its per-unit target). */
export function rangeOf(values: readonly number[], u: Pick<PerfUnits, "from" | "whole" | "target">): [number, number] {
  const lo = num(u.from) ? u.from : Math.min(0, ...values);
  const hi = Math.max(lo, ...values, ...targetNums(u.target));
  let step = niceStep(hi - lo, u.whole);
  // the top value must lie inside the last bar: a round step that only reaches it on the edge stays (the top value goes
  // into the last bar), a value beyond takes the next round step
  while (lo + HIST.bars * step < hi - EPS) step = niceStep(step * HIST.bars * 1.0001 + EPS, u.whole);
  return [lo, step];
}

/** The bar of a value: the step it lies in, a value on an edge in the step above, the top value in the last bar. */
export function binOf(v: number, lo: number, step: number): number {
  const b = Math.floor((v - lo) / step + 1e-7);
  return Math.max(0, Math.min(HIST.bars - 1, b));
}

// ── words ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A unit's value in words: "13.7 %", "6.3 m²", "2 doors", "1 door", "1 place", "1.5", "50". */
export function unitValueWords(v: number, u: Pick<PerfUnits, "percent" | "value_unit" | "whole" | "kind">): string {
  if (u.percent) return pctWords(v);
  const n = numWords(Math.round(v * 100) / 100);
  if (!u.value_unit) return n;
  const vu = specWord(u, "value_unit") ?? u.value_unit;
  return `${n} ${u.whole || isCount(u.value_unit) ? unitSaid(vu, v) : vu}`;
}

/** A unit as the panel names it: "F1-04 · Living room 50", "F1-05 · Bathroom", "F1-04 13.7 %". */
export function unitWords(x: PerfUnitValue, u: Pick<PerfUnits, "percent" | "value_unit" | "whole" | "kind">): string {
  const val = u.kind === "yesno" ? "" : unitValueWords(x.value, u);
  if (!x.room) return [x.apartment, val].filter(Boolean).join(" ");
  return `${x.apartment} · ${roomSaid(x.room.name)}${val ? ` ${val}` : ""}`;
}
/** The unit a headline names, its name and its value apart ("F1-01 Bedroom 1: 2 doors", "F1-04: 13.7 %"), so a room's
 *  number is not read as part of the value. */
function namedUnit(x: PerfUnitValue, u: Pick<PerfUnits, "percent" | "value_unit" | "whole" | "kind">): string {
  const name = x.room ? `${x.apartment} ${roomSaid(x.room.name)}` : x.apartment;
  return u.kind === "yesno" ? name : `${name}: ${unitValueWords(x.value, u)}`;
}

/** A number in a bar's words: as the panel writes numbers, a share in %. */
function edgeWords(v: number, u: Pick<PerfUnits, "percent">): string {
  return u.percent ? dot(String(Math.round(v * 1000) / 10)) : numWords(Math.round(v * 1e6) / 1e6);
}

/** A number line's bar in words: "50 to 60", "10 to 20 %", "2.5 to 5 m²"; a whole step of 1 its value ("6 corners"). */
export function barWords(lo: number, hi: number, u: Pick<PerfUnits, "percent" | "value_unit" | "whole" | "kind">): string {
  if (u.whole && Math.abs(hi - lo - 1) < EPS) return unitValueWords(lo, u);
  const tail = u.percent ? " %" : u.value_unit ? ` ${specWord(u, "value_unit") ?? u.value_unit}` : "";
  return `${textsIn(PERF).toRange(edgeWords(lo, u), edgeWords(hi, u))}${tail}`;
}

// ── the colour ──────────────────────────────────────────────────────────────────────────────────────────────────────

function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const h = m ? m[1] : ACCENT.slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Grey mixed towards the accent by `t` (0 grey, 1 the accent), as "rgb(r,g,b)". */
export function mixColour(t: number, accent = ACCENT): string {
  const a = rgb(accent);
  const k = Math.max(0, Math.min(1, t));
  return `rgb(${GREY.map((g, i) => Math.round(g + (a[i] - g) * k)).join(",")})`;
}

/** How far towards the accent a number line's bar with a miss goes: from `RAMP_FROM` at the target to 1 at the far end
 *  of the range on the bad side, by the distance of the bar's middle from the target. */
export function rampOf(mid: number, t: NonNullable<PerfUnits["target"]>, lo: number, top: number): number {
  let d = 0;
  let D = 0;
  if (t.better === "range" && t.range) {
    const [a, b] = t.range;
    if (mid < a) [d, D] = [a - mid, a - lo];
    else if (mid > b) [d, D] = [mid - b, top - b];
  } else if (num(t.value)) {
    if (t.better === "higher") [d, D] = [Math.max(0, t.value - mid), t.value - lo];
    else [d, D] = [Math.max(0, mid - t.value), top - t.value];
  }
  if (D <= EPS) return 1;
  return Math.min(1, RAMP_FROM + (1 - RAMP_FROM) * Math.min(1, d / D));
}

/** Where a value stands in the box (px from the left): inside its bar by its share of the step; on a bar's edge, the
 *  middle of the gap before the bar. */
export function xOfValue(v: number, lo: number, step: number): number {
  const b = (v - lo) / step;
  const i = Math.floor(b + 1e-9);
  const f = b - i;
  if (Math.abs(f) < 1e-6) return i <= 0 ? 0 : i >= HIST.bars ? HIST_W : i * (HIST.barW + HIST.gap) - HIST.gap / 2;
  return Math.min(HIST_W, i * (HIST.barW + HIST.gap) + f * HIST.barW);
}

// ── the histogram ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The 10 bars of a line's units (`u` the row's `units`), coloured with `accent`. */
export function histOf(u: PerfUnits, accent = ACCENT): Hist {
  const n = u.values.length;
  const groups: PerfUnitValue[][] = Array.from({ length: HIST.bars }, () => []);
  let lo: number | null = null;
  let step: number | null = null;
  if (u.kind === "yesno") {
    for (const x of u.values) groups[x.yes ? 0 : HIST.bars - 1].push(x);
  } else {
    const vals = u.values.map((x) => x.value).filter(num);
    [lo, step] = rangeOf(vals.length ? vals : [num(u.from) ? u.from : 0], u);
    for (const x of u.values) if (num(x.value)) groups[binOf(x.value, lo, step)].push(x);
  }
  const max = Math.max(0, ...groups.map((g) => g.length));
  const top = lo !== null && step !== null ? lo + HIST.bars * step : null;
  const bars: HistBar[] = groups.map((g, index) => {
    const blo = lo !== null && step !== null ? round(lo + index * step) : null;
    const bhi = lo !== null && step !== null ? round(lo + (index + 1) * step) : null;
    const miss = g.some((x) => x.miss === true);
    let t = 0;
    if (miss) t = u.kind === "yesno" || !u.target || blo === null || bhi === null || top === null ? 1 : rampOf((blo + bhi) / 2, u.target, lo!, top);
    const words =
      u.kind === "yesno" ? (index === 0 ? specWord(u, "yes") ?? textsIn(PERF).yes : index === HIST.bars - 1 ? specWord(u, "no") ?? textsIn(PERF).no : "") : barWords(blo!, bhi!, u);
    const height = g.length === 0 ? HIST.stubH : Math.max(HIST.minH, Math.round((g.length / Math.max(1, max)) * HIST.maxH));
    return { index, units: g, lo: blo, hi: bhi, words, miss, t, colour: g.length === 0 ? STUB : mixColour(t, accent), height };
  });
  const tv = u.kind === "number" && u.target && lo !== null && step !== null ? (u.target.better === "range" ? null : u.target.value) : null;
  return { kind: u.kind, bars, lo, step, targetX: num(tv) ? xOfValue(tv, lo!, step!) : null, max, n };
}

/** The bar's words with its units for the line under the heading: "50 to 60: F1-04 · Living room 50"; "none" when
 *  empty; at most `limit` units named, then "and n more". */
export function barTip(b: HistBar, u: PerfUnits, limit = 12): { head: string; units: PerfUnitValue[]; more: number } {
  return { head: b.words || (u.kind === "yesno" ? "" : textsIn(PERF).noUnits), units: b.units.slice(0, limit), more: Math.max(0, b.units.length - limit) };
}

// ── the headline ────────────────────────────────────────────────────────────────────────────────────────────────────


/** The worst unit by the line's worse end (a number line), else null. */
function worstUnit(u: PerfUnits): PerfUnitValue | null {
  const xs = u.values.filter((x) => num(x.value));
  if (!xs.length || !u.worse) return null;
  return xs.reduce((a, b) => ((u.worse === "higher" ? b.value > a.value : b.value < a.value) ? b : a));
}

/** The words of a missed target on a number line: "below 90", "above 2.5", "outside 1 to 2"; a share as its units are
 *  said, "above 15 %". */
function missVerb(t: Target, u: UnitSpec): Miss {
  const f = t.factor ?? 1;
  if (t.better === "range" && t.range) return { kind: "outside", words: textsIn(PERF).toRange(numWords(t.range[0] * f), numWords(t.range[1] * f)) };
  return { kind: t.better === "higher" ? "below" : "above", words: u.percent ? unitValueWords((t.value ?? 0) * f, u) : numWords((t.value ?? 0) * f) };
}

/** What a units headline is worded from (the numbers behind "1 of 11 rooms below 90 · worst F1-04 Living room: 50"): the
 *  line's unit spec without its values, how many units it counts, how many miss and how many have the finding, whether
 *  any unit is judged against a target, and the three units a headline may name. A variant's record keeps this
 *  (studio/variantRecord.ts), so its headline is worded when it is shown, in the language shown then. */
export type UnitSpec = Omit<PerfUnits, "values" | "axis" | "bands">;
export type UnitFacts = {
  spec: UnitSpec;
  n: number;
  misses: number;
  yes: number;
  judged: boolean;
  worst: PerfUnitValue | null;
  worstMiss: PerfUnitValue | null;
  worstYes: PerfUnitValue | null;
};

/** The facts of a line's units for its headline; null when the line counts no unit. */
export function unitFacts(u: PerfUnits): UnitFacts | null {
  const N = u.values.length;
  if (!N) return null;
  const misses = u.values.filter((x) => x.miss === true);
  const yes = u.values.filter((x) => x.yes);
  const { values: _values, axis: _axis, bands: _bands, ...spec } = u;
  return {
    spec,
    n: N,
    misses: misses.length,
    yes: yes.length,
    judged: u.values.some((x) => x.miss !== null),
    worst: worstUnit(u),
    worstMiss: misses.length ? worstUnit({ ...u, values: misses }) ?? misses[0] : null,
    worstYes: yes.length ? worstUnit({ ...u, values: yes }) : null,
  };
}

/** The headline of `unitFacts` in the language shown (the wording of `unitHeadline`, the one place it is written). */
export function unitFactsWords(f: UnitFacts, t: Target | null): string {
  const T = textsIn(PERF);
  const u = f.spec;
  const N = f.n;
  const name = (N === 1 ? specWord(u, "unit") : specWord(u, "units")) ?? "";
  const one = (x: PerfUnitValue) => namedUnit(x, u);
  const named = (x: PerfUnitValue | null, end: End) => (x ? T.namedTail(end, one(x)) : "");
  const marked = t && t.factor !== null && f.judged;
  if (u.kind === "yesno") return T.unitsYes(marked ? f.misses : f.yes, N, name, specWord(u, "yes") ?? "");
  const hi: End = u.worse === "higher" ? "highest" : "lowest";
  if (marked) {
    if (!f.misses) return T.unitsAllMeet(N, name, targetSaid(t!.words), named(f.worst, hi));
    const found = specWord(u, "finding");
    const miss: Miss = u.compare === "value" ? missVerb(t!, u) : found ? { kind: "words", words: found } : { kind: "miss" };
    return T.unitsMiss(f.misses, N, name, miss, named(f.worstMiss, "worst"));
  }
  if (u.finding) {
    const most: End = u.worse === "lower" ? "least" : "most";
    return `${T.unitsYes(f.yes, N, name, specWord(u, "finding") ?? "")}${f.yes ? named(f.worstYes, most) : ""}`;
  }
  return T.unitsEnd(hi, f.worst ? one(f.worst) : "", `${N} ${name}`);
}

/** A line's headline for several apartments, counting units (PERFORMANCE.md 8.2): with a target the misses ("1 of 11
 *  rooms below 90 · worst F1-04 Living room: 50"; a yes/no line "3 of 12 rooms only through another room"; none missing
 *  "all 6 rooms meet at most 2.5 · highest F1-05 Studio: 1.5"); without a target the finding ("5 of 6 rooms with dark
 *  floor · most F1-06 Studio: 22.3 m²") or the worse end ("lowest F1-04 Bedroom: 2 doors · 2 sleeping rooms"). Null
 *  when the line counts no unit. */
export function unitHeadline(u: PerfUnits, t: Target | null): string | null {
  const f = unitFacts(u);
  return f ? unitFactsWords(f, t) : null;
}
