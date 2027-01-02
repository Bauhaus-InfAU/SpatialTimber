// A measure's units as ui's range bar reads them (the Performance panel, 2026-12-15; ui RangeBar, the template the
// Apartment Mix and the Archive use): the opened card shows the measure's ramp with the histogram of its units (rooms
// or apartments), a marker at the selected apartment's value and two handles. The range picks the units whose value
// lies in it; the panel brushes them (ui/usePerfOverlay.ts `setBrush`), so the plan and the 3D view keep their colours
// and everything else steps back, as the strip's brush did before (studio/perfBrush.ts, IN95).
// The ramp runs from the bad end (oat, left) to the good end (clay, right), the way ui's range bar reads in the Archive
// and the Apartment Mix (a domain may run reversed so better stays at the clay end; the project lead, 2026-12-15), as
// the plan colours the same units (studio/perfBrush.ts `paintOf`, ui/MeasurePaint.tsx): a value's colour on the card is
// its colour on the plan.
// Pure: no React.
import type { PerfUnits, PerfUnitValue } from "./contract";
import { stripOf, unitKey } from "./perfBrush";
import type { Strip } from "./perfBrush";
import { unitValueWords } from "./perfHist";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF, specWord } from "../texts/performance";

/** A range of values, low to high; Infinity when the upper handle stands at the ramp's end (ui's MeasureRange). */
export type Range = [number, number];

/** What ui's RangeBar takes of a measure, without the range itself and its setter. */
export type RangeScale = {
  /** the ramp's ends, the bad one first (left, oat) and the good one last (right, clay): reversed ([6, 0]) when lower
   *  is better */
  domain: [number, number];
  ticks: { v: number; label?: string; strong?: boolean }[];
  bins: number;
  format: (v: number) => string;
  series: { label: string; values: number[] }[];
};

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
/** A unit's value on the ramp: a yes/no line counts 0 (the good answer, at the clay end) or 1. */
export const rangeValue = (x: PerfUnitValue, u: Pick<PerfUnits, "kind">): number | null => (u.kind === "yesno" ? (x.yes ? 1 : 0) : num(x.value) ? x.value : null);

/** The two ends of a number line's scale, low to high: the strip's own (its fixed axis, else its values and its target);
 *  a range target is placed by its distance on the strip, so here the values' own span. */
function endsOnRamp(u: PerfUnits, s: Strip, values: readonly number[]): [number, number] {
  return u.target?.better === "range" || s.lo === null || s.hi === null ? [Math.min(...values), Math.max(...values)] : [s.lo, s.hi];
}

/** The one value of a measure whose scale has no length: every unit has the same value (and the target, where there is
 *  one, is that value too), or values that differ by less than the words show ("rund 0,3"). `words` names it once, as the
 *  plan's legend does ("überall 2 Türen", perfBrush.ts `endsOf`); null for a measure with a scale. A scale with an end of
 *  its own making would set the value at the poor end where lower is better, while the plan colours it good. */
export function oneValue(u: PerfUnits): { words: string; lo: number; hi: number } | null {
  if (u.kind === "yesno") return null;
  const values = u.values.map((x) => rangeValue(x, u)).filter(num);
  if (!values.length) return null;
  const [lo, hi] = endsOnRamp(u, stripOf(u), values);
  const said = unitValueWords(hi, u);
  return unitValueWords(lo, u) === said ? { words: textsIn(PERF).rampOne(said, hi - lo > 1e-9), lo, hi } : null;
}

/** The scale of a measure's units; null without a unit that has a value, and for a measure with one value (`oneValue`). */
export function rangeScale(u: PerfUnits): RangeScale | null {
  const values = u.values.map((x) => rangeValue(x, u)).filter(num);
  if (!values.length) return null;
  const T = textsIn(PERF);
  const units = specWord(u, "units") ?? u.units;
  if (u.kind === "yesno") {
    const yes = specWord(u, "yes") ?? T.yes;
    const no = specWord(u, "no") ?? T.no;
    return { domain: [1, 0], ticks: [{ v: 1, label: yes }, { v: 0, label: no }], bins: 2, format: (v) => (v < 0.5 ? no : yes), series: [{ label: units, values }] };
  }
  const s = stripOf(u);
  if (oneValue(u)) return null;
  const [lo, hi] = endsOnRamp(u, s, values);
  const domain: [number, number] = s.worse === "higher" ? [hi, lo] : [lo, hi];
  const format = (v: number) => unitValueWords(Math.max(lo, Math.min(hi, v)), u);
  const t = u.target && u.target.better !== "range" && num(u.target.value) && u.target.value > lo && u.target.value < hi ? u.target.value : null;
  const bands = (u.bands ?? []).map((b) => b.upto).filter((v): v is number => num(v) && v > lo && v < hi);
  const mid = t !== null ? [{ v: t, label: T.limitTick(format(t)), strong: true }] : bands.length ? bands.map((v) => ({ v })) : [{ v: (lo + hi) / 2 }];
  const ticks = [{ v: domain[0] }, ...mid, { v: domain[1] }].sort((a, b) => (domain[0] < domain[1] ? a.v - b.v : b.v - a.v));
  const whole = u.whole && Number.isInteger(lo) && Number.isInteger(hi) && hi - lo <= 12;
  return { domain, ticks, bins: whole ? hi - lo + 1 : 24, format, series: [{ label: units, values }] };
}

/** Whether a value lies in a range (ui's `inRange`). */
export const within = (v: number | null, r: Range): boolean => v !== null && v >= r[0] - 1e-9 && v <= r[1] + 1e-9;

/** The units (their keys) whose value lies in the range: what the range brushes on the plan. */
export function keysIn(u: PerfUnits, r: Range): string[] {
  // a fixed axis (the furniture score from 70, as the Archive's) holds values beyond its low end at that end: a range
  // that starts there takes them in, as ui's range bar does at the high end
  if (u.kind === "yesno") {
    // two answers, each over its half of the ramp: a range takes in the answers whose half it touches (by the values 0
    // and 1 alone, a range dragged inside one half lit nothing)
    const has = (v: number) => (v ? r[1] > 0.5 : r[0] < 0.5);
    return u.values.filter((x) => has(rangeValue(x, u) ?? 0)).map(unitKey);
  }
  const lo = stripOf(u).lo;
  const from: Range = lo !== null && r[0] <= lo + 1e-9 ? [-Infinity, r[1]] : r;
  return u.values.filter((x) => within(rangeValue(x, u), from)).map(unitKey);
}

/** The value of one apartment on the ramp: its own unit's, else the mean of its rooms'; null when it has none. */
export function apartmentValue(u: PerfUnits, apartment: string): number | null {
  const own = u.values.filter((x) => x.apartment === apartment).map((x) => rangeValue(x, u)).filter(num);
  return own.length ? own.reduce((a, b) => a + b, 0) / own.length : null;
}

/** How good the units are together, 0 to 1 (the folded card's one bar, longer is better): the mean of the units'
 *  places on the measure's own scale, read from the good end. */
export function figureShare(u: PerfUnits): number | null {
  const s = stripOf(u);
  if (!s.ticks.length) return null;
  return 1 - s.ticks.reduce((a, k) => a + k.t, 0) / s.ticks.length;
}

/** The section Architectural quality while it is folded: how far the designs are and how many analyses it holds. */
export function qualitySummary(rows: readonly unknown[], status: string): string {
  return textsIn(PERF).qualitySummary(status, rows.length);
}
