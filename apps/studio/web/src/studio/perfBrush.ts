// The brushable strip of a measure (IN95, H329; supersedes AP46's 10-bar histogram in the panel): every measure, the
// main ones and those under "More", places its units from good (0) to bad (1), one tick per unit with a value
// (a room, a sleeping room, a wet room, a hall, or the apartment where the line counts apartments), placed by its value
// on the values' own span (and the per-unit target, so the threshold always lies on the strip), coloured along one
// shared gradient (ui's measure ramp, MEASURE_RAMP, by its place: the good end clay, the bad end oat, as the Archive
// and the Apartment Mix read it; the project lead, 2026-12-15), the ticks beyond the threshold in the caution colour.
// Ticks that would touch stack upwards (at most `MAX_ROWS` rows). A yes/no line spreads its units evenly over its two
// halves: the units without the finding on the good half, those with it on the bad half.
// The brush: a drag selects the ticks in its range (`pickRange`), a click the tick under the pointer (`nearestTick`),
// Shift adds (`merge`); the selection is kept by the units' keys (`unitKey`) so it survives the answer read again, and
// said in words under the strip ("4 rooms, 61 to 74"; `pickWords`). The canvas colours every unit of the line shown
// along the same gradient (`paintOf`) and lights the selected ones by fading the rest (AP46's fading).
// No React here; ui/NumbersPanel.tsx draws the strip, ui/MeasurePaint.tsx the colours on the plan.
import { MEASURE_RAMP, rampColour as uiRampColour } from "@spatialtimber/ui";
import type { PerfUnitValue, PerfUnits } from "./contract";
import { unitValueWords } from "./perfHist";
import { numWords } from "./perfStrip";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF, dot, roomSaid, specWord } from "../texts/performance";
import { said } from "../texts/server";

/** The strip's margins at both ends (a tick at the very edge would be cut), the rows ticks stack in, and the smallest
 *  distance (a share of the strip's width) of two ticks side by side in one row. */
export const EDGE = 0.03;
export const MAX_ROWS = 4;
export const GAP = 0.016;

export type Tick = {
  /** the unit's index in `units.values` */
  i: number;
  /** its place on the strip, 0 (left, good) to 1 (right, bad) */
  x: number;
  /** its place on the gradient, 0 good to 1 bad (the colour) */
  t: number;
  /** it misses the line's target: drawn in the accent */
  miss: boolean;
  /** its row from the bottom, when ticks side by side would touch */
  row: number;
};

export type Strip = {
  kind: "number" | "yesno";
  ticks: Tick[];
  /** where the threshold stands (x), null without one */
  thr: number | null;
  /** the edges of the line's bands (Shafts: the soft and the hard reach), each with the words of the band before it */
  marks: { x: number; words: string }[];
  /** the values' span on the axis (a number line) */
  lo: number | null;
  hi: number | null;
  /** the end where the values are worse */
  worse: "higher" | "lower";
  /** the rows the ticks use */
  rows: number;
};

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const toX = (f: number) => EDGE + (1 - 2 * EDGE) * clamp01(f);

/** A unit's key, the same across answers: "F1-04|b", "F1-04|" for the apartment as a whole. */
export const unitKey = (x: Pick<PerfUnitValue, "apartment" | "room">): string => `${x.apartment}|${x.room?.key ?? ""}`;

/** Which end of a number line is worse: the per-unit target's other side, else the line's own worse end, else higher. */
export function worseOf(u: Pick<PerfUnits, "target" | "worse">): "higher" | "lower" {
  const b = u.target?.better;
  if (b === "higher") return "lower";
  if (b === "lower" || b === "range") return "higher";
  return u.worse ?? "higher";
}

/** The rows of ticks that would touch: in the order of their places, each in the lowest row with room beside the tick
 *  before it, the last row taking the rest (they overlap there). */
export function stackRows(xs: readonly number[], gap = GAP, max = MAX_ROWS): number[] {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const last: number[] = [];
  const rows = new Array<number>(xs.length).fill(0);
  for (const [x, i] of order) {
    let r = 0;
    while (r < max && last[r] !== undefined && x - last[r] < gap - 1e-9) r++;
    if (r >= max) r = max - 1;
    rows[i] = r;
    last[r] = x;
  }
  return rows;
}

/** The strip of a line's units. */
export function stripOf(u: PerfUnits, gap = GAP): Strip {
  const vs = u.values;
  if (u.kind === "yesno") {
    const good = vs.map((x, i) => [x, i] as const).filter(([x]) => !x.yes);
    const bad = vs.map((x, i) => [x, i] as const).filter(([x]) => x.yes);
    const place: { i: number; x: number; t: number; miss: boolean }[] = [];
    good.forEach(([x, i], k) => place.push({ i, x: EDGE + (0.47 - EDGE) * ((k + 0.5) / good.length), t: 0, miss: x.miss === true }));
    bad.forEach(([x, i], k) => place.push({ i, x: 0.53 + (1 - EDGE - 0.53) * ((k + 0.5) / bad.length), t: 1, miss: x.miss === true }));
    place.sort((a, b) => a.i - b.i);
    const rows = stackRows(place.map((p) => p.x), gap);
    const ticks = place.map((p, k) => ({ ...p, row: rows[k] }));
    return { kind: "yesno", ticks, thr: vs.some((x) => x.miss !== null) ? 0.5 : null, marks: [], lo: null, hi: null, worse: "higher", rows: Math.max(0, ...rows) + 1 };
  }
  const worse = worseOf(u);
  const t = u.target;
  const range = t?.better === "range" && t.range ? ([Math.min(...t.range), Math.max(...t.range)] as const) : null;
  // a range target: the distance outside it, worse the farther
  const score = (v: number) => (range ? (v < range[0] ? range[0] - v : v > range[1] ? v - range[1] : 0) : v);
  const tv = range ? 0 : t && num(t.value) ? t.value : null;
  const idx = vs.map((_, i) => i).filter((i) => num(vs[i].value));
  const scores = idx.map((i) => score(vs[i].value));
  let lo: number;
  let hi: number;
  if (u.axis && num(u.axis[0]) && num(u.axis[1]) && u.axis[1] > u.axis[0]) [lo, hi] = [u.axis[0], u.axis[1]];
  else {
    const all = [...scores, ...(tv !== null ? [tv] : [])];
    lo = all.length ? Math.min(...all) : 0;
    hi = all.length ? Math.max(...all) : 0;
  }
  const span = hi - lo;
  const fOf = (s: number): number => (span <= 1e-12 ? 0 : worse === "higher" ? (s - lo) / span : (hi - s) / span);
  const place = idx.map((i, k) => {
    const miss = vs[i].miss === true;
    // all values alike: at the good end, unless they miss the target
    const f = span <= 1e-12 ? (miss ? 1 : 0) : clamp01(fOf(scores[k]));
    return { i, x: toX(f), t: f, miss };
  });
  const rows = stackRows(place.map((p) => p.x), gap);
  const ticks = place.map((p, k) => ({ ...p, row: rows[k] }));
  const thr = tv !== null && !range && span > 1e-12 ? toX(fOf(tv)) : null;
  const marks = (u.bands ?? []).filter((b) => num(b.upto) && span > 1e-12).map((b) => ({ x: toX(fOf(b.upto as number)), words: bandWords(b) }));
  return { kind: "number", ticks, thr, marks, lo, hi, worse, rows: Math.max(0, ...rows) + 1 };
}

// ── the brush ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The units (indices) whose ticks lie between two places of the strip (either order), half a tick's width around. */
export function pickRange(s: Pick<Strip, "ticks">, x0: number, x1: number, slack = 0.006): number[] {
  const a = Math.min(x0, x1) - slack;
  const b = Math.max(x0, x1) + slack;
  return s.ticks.filter((k) => k.x >= a && k.x <= b).map((k) => k.i);
}

/** The unit (index) of the tick nearest to a place of the strip within `tol`, the one in `row` first when ticks stand
 *  together; null when no tick is that close. */
export function nearestTick(s: Pick<Strip, "ticks">, x: number, row: number | null = null, tol = 0.02): number | null {
  let best: Tick | null = null;
  let bestD = Infinity;
  for (const k of s.ticks) {
    const dx = Math.abs(k.x - x);
    if (dx > tol) continue;
    const d = dx + (row === null ? 0 : Math.abs(k.row - row) * 0.5 * tol);
    if (d < bestD - 1e-12) [best, bestD] = [k, d];
  }
  return best ? best.i : null;
}

/** A new pick merged into the selection: without Shift it replaces it; with Shift a range adds its units and a single
 *  unit already selected is taken out again. Keys, in the order they came. */
export function merge(cur: readonly string[], pick: readonly string[], add: boolean): string[] {
  if (!add) return [...new Set(pick)];
  if (pick.length === 1 && cur.includes(pick[0])) return cur.filter((k) => k !== pick[0]);
  return [...new Set([...cur, ...pick])];
}

/** The indices of the selected keys among the line's units now (a unit gone since is left out). */
export function indicesOf(u: Pick<PerfUnits, "values">, keys: readonly string[]): number[] {
  const want = new Set(keys);
  return u.values.map((x, i) => [unitKey(x), i] as const).filter(([k]) => want.has(k)).map(([, i]) => i);
}

// ── words ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const plural = (n: number, u: Pick<PerfUnits, "unit" | "units">) => `${n} ${(n === 1 ? specWord(u, "unit") : specWord(u, "units")) ?? ""}`;

type Band = NonNullable<PerfUnits["bands"]>[number];
/** A band's words in the language shown (by their code). */
const bandWords = (b: Band): string => said(b.words, b.words_code);

/** The band a value lies in (Shafts: "within reach", "with a long pipe", "beyond reach"), null without bands. */
export function bandOf(u: Pick<PerfUnits, "bands">, v: number): string | null {
  const bs = u.bands ?? [];
  for (const b of bs) if (b.upto === null || v <= b.upto + 1e-9) return bandWords(b);
  return bs.length ? bandWords(bs[bs.length - 1]) : null;
}

/** A yes/no line's answer in words: the server's own (by its code), else yes or no. */
const answer = (u: Pick<PerfUnits, "yes" | "no">, yes: boolean): string => (yes ? specWord(u, "yes") ?? textsIn(PERF).yes : specWord(u, "no") ?? textsIn(PERF).no);

/** One unit in words: "F1-04 · Bedroom 75", "F1-04 12.3 %", "F1-05 · Bathroom: WC 3.1 m to S2, with a long pipe",
 *  "F1-02 · Bedroom only through another room". */
export function oneWords(x: PerfUnitValue, u: PerfUnits): string {
  const name = x.room ? `${x.apartment} · ${roomSaid(x.room.name)}` : x.apartment;
  if (u.kind === "yesno") return `${name} ${answer(u, !!x.yes)}`;
  const band = bandOf(u, x.value);
  if (x.words) return `${name}: ${said(x.words, x.words_code)}${band ? `, ${band}` : ""}`;
  return `${name} ${band ?? unitValueWords(x.value, u)}`;
}

/** The span of values in words: "61 to 74", "8.4 to 14.3 %", "3.6 to 7.2 m²", "100". */
export function spanWords(a: number, b: number, u: Pick<PerfUnits, "percent" | "value_unit" | "whole" | "kind">): string {
  if (Math.abs(b - a) < 1e-9) return unitValueWords(a, u);
  const e = (v: number) => (u.percent ? dot(String(Math.round(v * 1000) / 10)) : numWords(Math.round(v * 100) / 100));
  const tail = u.percent ? " %" : u.value_unit ? ` ${specWord(u, "value_unit") ?? u.value_unit}` : "";
  return `${textsIn(PERF).toRange(e(a), e(b))}${tail}`;
}

/** The selection in words under the strip: one unit by name; several counted with their span ("4 rooms, 61 to 74"), by
 *  their answers on a yes/no line ("5 rooms: 3 only through another room, 2 reached directly") or by their bands
 *  ("3 wet rooms: 2 within reach, 1 with a long pipe"); "" for none. */
export function pickWords(u: PerfUnits, idx: readonly number[]): string {
  const xs = idx.map((i) => u.values[i]).filter((x): x is PerfUnitValue => !!x);
  if (!xs.length) return "";
  if (xs.length === 1) return oneWords(xs[0], u);
  const head = plural(xs.length, u);
  const counted = (words: (x: PerfUnitValue) => string) => {
    const c = new Map<string, number>();
    for (const x of xs) c.set(words(x), (c.get(words(x)) ?? 0) + 1);
    if (c.size === 1) return `${head} ${[...c.keys()][0]}`;
    return `${head}: ${[...c.entries()].map(([w, n]) => `${n} ${w}`).join(", ")}`;
  };
  if (u.kind === "yesno") return counted((x) => (answer(u, !!x.yes)));
  if (u.bands?.length) return counted((x) => bandOf(u, x.value) ?? "");
  const vals = xs.map((x) => x.value).filter(num);
  if (!vals.length) return head;
  return `${head}, ${spanWords(Math.min(...vals), Math.max(...vals), u)}`;
}

/** A tick's title: its unit in words. */
export const tickTitle = (u: PerfUnits, i: number): string => (u.values[i] ? oneWords(u.values[i], u) : "");

// ── the plan ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A unit as the plan colours it: its apartment, its room (null: the apartment as a whole), its place on the gradient
 *  and whether it misses the target; `words` its value as the panel says it ("75", "12.3 %", "yes"), for the 3D view's
 *  hover label; `value` the unit's own number and `yes` a yes/no line's answer (true: the finding), for the analyses
 *  the plan draws as the Archive does (ui/MeasureMarks.tsx). */
export type PaintUnit = { apartment: string; room: string | null; t: number; miss: boolean; words?: string; value?: number; yes?: boolean };
/** `ends`: the ramp's two ends in words, for the plan's legend: the poor one (oat) and the good one (clay). */
export type Paint = { line: string; title: string; units: PaintUnit[]; ends?: RampEnds };
/** `one`: both ends say the same words, because every unit has the same value ("same") or values that differ less than
 *  the words show ("about"): the legend then names the value once and draws no ramp. */
export type RampEnds = { poor: string; good: string; one?: "same" | "about" };

/** The two ends of a line's ramp in words: a yes/no line's two answers, a number line's worst and best value on its
 *  axis (Shafts: its last and first band); null without a unit. */
export function endsOf(u: PerfUnits, s: Strip = stripOf(u)): RampEnds | null {
  if (!s.ticks.length) return null;
  const T = textsIn(PERF);
  if (u.kind === "yesno") return { poor: specWord(u, "yes") ?? T.yes, good: specWord(u, "no") ?? T.no };
  const bs = u.bands ?? [];
  if (bs.length > 1) return { poor: bandWords(bs[bs.length - 1]), good: bandWords(bs[0]) };
  if (s.lo === null || s.hi === null) return null;
  const [poor, good] = s.worse === "higher" ? [s.hi, s.lo] : [s.lo, s.hi];
  // a range target is placed by its distance from the range: its good end is "in the range"
  if (u.target?.better === "range") return { poor: T.farFromTarget, good: T.inTargetRange };
  const ends = { poor: unitValueWords(poor, u), good: unitValueWords(good, u) };
  return ends.poor === ends.good ? { ...ends, one: s.hi - s.lo <= 1e-9 ? "same" : "about" } : ends;
}

/** What the plan colours of a line: every unit with a value, along the strip's gradient. */
export function paintOf(line: string, title: string, u: PerfUnits, s: Strip = stripOf(u)): Paint {
  const ends = endsOf(u, s);
  return {
    line,
    title,
    ...(ends ? { ends } : {}),
    units: s.ticks.map((k) => {
      const x = u.values[k.i];
      const words = u.kind === "yesno" ? (answer(u, !!x.yes)) : num(x.value) ? unitValueWords(x.value, u) : undefined;
      const own = u.kind === "yesno" ? { yes: !!x.yes } : num(x.value) ? { value: x.value } : {};
      return { apartment: x.apartment, room: x.room?.key ?? null, t: Math.round(k.t * 1000) / 1000, miss: k.miss, ...(words !== undefined ? { words } : {}), ...own };
    }),
  };
}

/** How good a place on the gradient is, 0 (the bad end, oat) to 1 (the good end, clay): the value ui's ramp takes. The
 *  ramp runs the way the Archive and the Apartment Mix read it (the project lead, 2026-12-15): low and poor pale, high
 *  and good clay. */
export const goodness = (t: number): number => 1 - clamp01(Number.isNaN(t) ? 1 : t);

/** The colour of a place on the gradient (0 good to 1 bad) on ui's measure ramp (`rampColour`, MEASURE_RAMP: the same
 *  in both themes): good clay, bad oat; a unit that misses its target in the caution colour. */
export function rampColour(t: number, miss = false): string {
  if (miss) return "var(--sn-over)";
  return uiRampColour(goodness(t));
}

/** ui's measure ramp as RGB, oat (low, poor) to clay (high, good): the stops of a drawing that shades continuously. */
export const RAMP_RGB: readonly (readonly [number, number, number])[] = MEASURE_RAMP.map((c) => [1, 3, 5].map((j) => parseInt(c.slice(j, j + 2), 16)) as [number, number, number]);

/** A place on the same gradient blended between its steps, for a drawing that shades continuously (the daylight field,
 *  IN99): `stops` the steps' colours as RGB in the order of `t` (the daylight field hands ui's ramp from clay to oat,
 *  so bright is clay and dim is oat). */
export function rampBlend(t: number, stops: readonly (readonly [number, number, number])[]): [number, number, number] {
  if (stops.length < 2) return stops.length ? [stops[0][0], stops[0][1], stops[0][2]] : [128, 128, 128];
  const x = clamp01(Number.isNaN(t) ? 1 : t) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(x));
  const f = x - k;
  return [0, 1, 2].map((c) => Math.round(stops[k][c] * (1 - f) + stops[k + 1][c] * f)) as [number, number, number];
}

/** The gradient as a CSS background, ui's ramp as it runs everywhere: oat (left, low and poor) to clay (right, high and
 *  good). */
export const rampCssAll = (): string => `linear-gradient(90deg, ${MEASURE_RAMP.join(", ")})`;

/** What keeps its colour on the plan while the rest fades (AP46): the units under the pointer, else those brushed, else
 *  a held bar's; null when nothing is picked (the plan shows the line's colours, nothing faded). */
export function litNow<T>(preview: readonly T[] | null, brushed: readonly T[] | null, held: readonly T[] | null = null): T[] | null {
  const x = preview ?? brushed ?? held;
  return x ? [...x] : null;
}
