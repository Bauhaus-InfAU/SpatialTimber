// The brushable strip of a measure (IN95, H329; supersedes AP46's 10-bar histogram in the panel): every measure, the
// main ones and those under "More", shows the same strip from good (left) to bad (right), one tick per unit with a value
// (a room, a sleeping room, a wet room, a hall, or the apartment where the line counts apartments), placed by its value
// on the values' own span (and the per-unit target, so the threshold always lies on the strip), coloured along one
// shared gradient (the ramp r0 to r9 of styles/round2.css by its place), the ticks beyond the threshold in the accent.
// Ticks that would touch stack upwards (at most `MAX_ROWS` rows). A yes/no line spreads its units evenly over its two
// halves: the units without the finding on the good half, those with it on the bad half.
// The brush: a drag selects the ticks in its range (`pickRange`), a click the tick under the pointer (`nearestTick`),
// Shift adds (`merge`); the selection is kept by the units' keys (`unitKey`) so it survives the answer read again, and
// said in words under the strip ("4 rooms, 61 to 74"; `pickWords`). The canvas colours every unit of the line shown
// along the same gradient (`paintOf`) and lights the selected ones by fading the rest (AP46's fading).
// No React here; ui/NumbersPanel.tsx draws the strip, ui/MeasurePaint.tsx the colours on the plan.
import type { PerfUnitValue, PerfUnits } from "./contract";
import { unitValueWords } from "./perfHist";
import { numWords } from "./perfStrip";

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
  const marks = (u.bands ?? []).filter((b) => num(b.upto) && span > 1e-12).map((b) => ({ x: toX(fOf(b.upto as number)), words: b.words }));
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

const plural = (n: number, u: Pick<PerfUnits, "unit" | "units">) => `${n} ${n === 1 ? u.unit : u.units}`;

/** The band a value lies in (Shafts: "within reach", "with a long pipe", "beyond reach"), null without bands. */
export function bandOf(u: Pick<PerfUnits, "bands">, v: number): string | null {
  const bs = u.bands ?? [];
  for (const b of bs) if (b.upto === null || v <= b.upto + 1e-9) return b.words;
  return bs.length ? bs[bs.length - 1].words : null;
}

/** One unit in words: "F1-04 · Bedroom 75", "F1-04 12.3 %", "F1-05 · Bathroom: WC 3.1 m to S2, with a long pipe",
 *  "F1-02 · Bedroom only through another room". */
export function oneWords(x: PerfUnitValue, u: PerfUnits): string {
  const name = x.room ? `${x.apartment} · ${x.room.name}` : x.apartment;
  if (u.kind === "yesno") return `${name} ${x.yes ? u.yes ?? "yes" : u.no ?? "no"}`;
  const band = bandOf(u, x.value);
  if (x.words) return `${name}: ${x.words}${band ? `, ${band}` : ""}`;
  return `${name} ${band ?? unitValueWords(x.value, u)}`;
}

/** The span of values in words: "61 to 74", "8.4 to 14.3 %", "3.6 to 7.2 m²", "100". */
export function spanWords(a: number, b: number, u: Pick<PerfUnits, "percent" | "value_unit" | "whole" | "kind">): string {
  if (Math.abs(b - a) < 1e-9) return unitValueWords(a, u);
  const e = (v: number) => (u.percent ? String(Math.round(v * 1000) / 10) : numWords(Math.round(v * 100) / 100));
  const tail = u.percent ? " %" : u.value_unit ? ` ${u.value_unit}` : "";
  return `${e(a)} to ${e(b)}${tail}`;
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
  if (u.kind === "yesno") return counted((x) => (x.yes ? u.yes ?? "yes" : u.no ?? "no"));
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
 *  hover label. */
export type PaintUnit = { apartment: string; room: string | null; t: number; miss: boolean; words?: string };
export type Paint = { line: string; title: string; units: PaintUnit[] };

/** What the plan colours of a line: every unit with a value, along the strip's gradient. */
export function paintOf(line: string, title: string, u: PerfUnits, s: Strip = stripOf(u)): Paint {
  return {
    line,
    title,
    units: s.ticks.map((k) => {
      const x = u.values[k.i];
      const words = u.kind === "yesno" ? (x.yes ? u.yes ?? "yes" : u.no ?? "no") : num(x.value) ? unitValueWords(x.value, u) : undefined;
      return { apartment: x.apartment, room: x.room?.key ?? null, t: Math.round(k.t * 1000) / 1000, miss: k.miss, ...(words !== undefined ? { words } : {}) };
    }),
  };
}

/** The shared gradient's ten steps, r0 (good) to r9 (bad), as the stylesheet's tokens (styles/theme.css, round2.css). */
export const RAMP_TOKENS: readonly string[] = Array.from({ length: 10 }, (_, k) => `--sn-r${k}`);

/** The step of the ten-step ramp of a place on the gradient (0 good to 1 bad). */
export const rampStep = (t: number): number => Math.max(0, Math.min(RAMP_TOKENS.length - 1, Math.round(clamp01(t) * (RAMP_TOKENS.length - 1))));

/** The step of the ten-step ramp (r0 pale, r9 dark) of a place on the gradient, as a CSS colour. */
export function rampColour(t: number, miss = false): string {
  if (miss) return "var(--sn-over)";
  return `var(${RAMP_TOKENS[rampStep(t)]})`;
}

/** A place on the same gradient blended between its steps, for a drawing that shades continuously (the daylight field,
 *  IN99): `stops` the steps' colours as RGB, r0 to r9, as the theme gives them (`RAMP_TOKENS`). */
export function rampBlend(t: number, stops: readonly (readonly [number, number, number])[]): [number, number, number] {
  if (stops.length < 2) return stops.length ? [stops[0][0], stops[0][1], stops[0][2]] : [128, 128, 128];
  const x = clamp01(Number.isNaN(t) ? 1 : t) * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(x));
  const f = x - k;
  return [0, 1, 2].map((c) => Math.round(stops[k][c] * (1 - f) + stops[k + 1][c] * f)) as [number, number, number];
}

/** The gradient as a CSS background, good (left) to bad: a legend's swatch. */
export const rampCssAll = (): string => `linear-gradient(90deg, ${RAMP_TOKENS.map((v) => `var(${v})`).join(", ")})`;

/** What keeps its colour on the plan while the rest fades (AP46): the units under the pointer, else those brushed, else
 *  a held bar's; null when nothing is picked (the plan shows the line's colours, nothing faded). */
export function litNow<T>(preview: readonly T[] | null, brushed: readonly T[] | null, held: readonly T[] | null = null): T[] | null {
  const x = preview ?? brushed ?? held;
  return x ? [...x] : null;
}
