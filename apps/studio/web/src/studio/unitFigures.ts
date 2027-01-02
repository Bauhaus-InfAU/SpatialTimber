// The row of figures under an opened measure's scale (the project lead, 2027-01-02: plain figures for every measure,
// "build it this way for all measures"; ui's `RangeSpec.figures`): for the whole building, or for the range set on it.
// - A number line (Furnishability, Daylight, Efficiency, ...): the average over the units it counts, the worst value by
//   its own word (lowest, highest, most, fewest), and how many units miss the target; without a target how many have
//   the line's finding ("with dark floor"); a line with no worse end and neither: its lowest and its highest value.
//   With a range: the average in it, and how many of the units lie in it.
// - A yes/no line (Walk-through rooms, Wet rooms ventilation, the Check, ...): how many units have the finding and their
//   share; an average of yes and no says nothing. With a range: the units in it and their share.
//   So is a count that is 0 or 1 in every unit (Open hall, Wall jogs): "0.4 halls" on average says nothing.
// - A line in bands (Shafts: each wet room by its pipe's reach; the number behind it is a place on the axis, not a
//   unit anyone reads): how many apartments share a shaft, the wet rooms within reach, and those in the worst band that
//   holds one. With a range: the units in it and their share.
// Values are said in the measure's own unit and format (studio/perfHist.ts `unitValueWords`). The units of a range are the
// ones it lights on the plan (studio/perfRange.ts `keysIn`). Pure: no React.
import type { PerfUnits, PerfUnitValue } from "./contract";
import { bandOf, unitKey } from "./perfBrush";
import { unitValueWords } from "./perfHist";
import { keysIn } from "./perfRange";
import type { Range } from "./perfRange";
import type { Figure } from "./structureFigures";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF, isCount, specWord, upperFirst } from "../texts/performance";
import type { FigEnd, Miss } from "../texts/performance";

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
/** An average to one decimal before it is worded, so 95.97 reads "96" and not "96.0"; a share and a value below 1 keep
 *  the measure's own two places. */
const tidy = (v: number, u: PerfUnits): number => (u.percent || Math.abs(v) < 1 ? v : Math.round(v * 10) / 10);

/** What the Shafts line knows of the building beside its wet rooms (`row.shafts`). */
export type ShaftCounts = { count?: unknown; apartments_known?: unknown } | null | undefined;

/** The word of a line's far value: "most" and "fewest" of things, "most" and "least" of an area, else "highest" and
 *  "lowest". */
function endWord(u: PerfUnits, high: boolean): FigEnd {
  if (isCount(u.value_unit)) return high ? "most" : "fewest";
  if (u.value_unit === "m²") return high ? "most" : "least";
  return high ? "highest" : "lowest";
}

/** How a unit misses the target of a number line, or has its finding; null when the line has neither. */
function missed(u: PerfUnits): { miss: Miss; n: number } | null {
  const judged = u.values.some((x) => x.miss !== null);
  const t = u.target;
  if (judged && t && u.compare === "value") {
    const n = u.values.filter((x) => x.miss === true).length;
    if (t.better === "range" && t.range) return { n, miss: { kind: "outside", words: textsIn(PERF).toRange(unitValueWords(t.range[0], u), unitValueWords(t.range[1], u)) } };
    if (num(t.value)) return { n, miss: { kind: t.better === "higher" ? "below" : "above", words: unitValueWords(t.value, u) } };
  }
  const found = specWord(u, "finding");
  return found ? { n: u.values.filter((x) => x.yes).length, miss: { kind: "words", words: found } } : null;
}

/** The figures of a measure's units, 2 or 3; [] without a unit. `line` is the measure's id. */
export function unitFigures(line: string, u: PerfUnits, r: Range | null, shafts?: ShaftCounts): Figure[] {
  const t = textsIn(PERF);
  const all = u.kind === "yesno" ? u.values : u.values.filter((x) => num(x.value));
  const n = all.length;
  if (!n) return [];
  const of = (k: number) => t.nOfM(k, n);
  const units = upperFirst(specWord(u, "units") ?? u.units);
  const values = (xs: readonly PerfUnitValue[]) => xs.map((x) => x.value);
  const counted = (label: string, k: number): Figure[] => [{ label, value: of(k) }, { label: t.figShare, value: t.percent(k / n) }];
  const words = (v: number) => unitValueWords(v, u);
  const average = (v: number | null) => (v === null ? t.none : words(tidy(v, u)));
  const bands = u.bands ?? [];
  const oneOrNone = isCount(u.value_unit) && !u.target && all.every((x) => x.value === 0 || x.value === 1);
  if (r) {
    const keys = new Set(keysIn(u, r));
    const inside = all.filter((x) => keys.has(unitKey(x)));
    if (u.kind === "yesno" || bands.length || oneOrNone) return counted(units, inside.length);
    return [{ label: t.figAverage(line), value: average(mean(values(inside))) }, { label: units, value: of(inside.length) }];
  }
  if (u.kind === "yesno") return counted(upperFirst(specWord(u, "yes") ?? t.yes), all.filter((x) => x.yes).length);
  if (bands.length) {
    const names = bands.map((b) => bandOf(u, b.upto ?? Infinity) ?? "");
    const inBand = names.map((w) => all.filter((x) => bandOf(u, x.value) === w).length);
    const far = Math.max(1, inBand.reduce((a, k, i) => (k ? i : a), 1));
    const per = num(shafts?.count) && shafts.count > 0 && num(shafts.apartments_known) ? shafts.apartments_known / shafts.count : null;
    return [
      ...(per === null ? [] : [{ label: t.figPerShaft, value: t.oneDecimal(per) }]),
      ...[0, far].filter((i) => i < names.length).map((i) => ({ label: upperFirst(names[i]), value: of(inBand[i]) })),
    ];
  }
  if (oneOrNone) return counted(t.figWith(words(1)), all.filter((x) => x.value === 1).length);
  const vs = values(all);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const end = (high: boolean): Figure => ({ label: t.figEnd(endWord(u, high)), value: words(high ? hi : lo) });
  const miss = missed(u);
  const ranged = u.target?.better === "range";
  const ends = u.worse && !ranged ? [end(u.worse === "higher")] : miss ? [end(true)] : [end(false), end(true)];
  return [{ label: t.figAverage(line), value: average(mean(vs)) }, ...ends, ...(miss ? [{ label: t.figMiss(miss.miss), value: of(miss.n) }] : [])];
}

/** The line over the figures of a range whose ends are words (a yes/no line, a line in bands), or null: ui then names the
 *  two numbers itself. */
export function rangeHead(u: PerfUnits, r: Range | null): string | null {
  if (!r) return null;
  const t = textsIn(PERF);
  const keys = new Set(keysIn(u, r));
  if (u.kind === "yesno") {
    const has = (yes: boolean) => u.values.some((x) => !!x.yes === yes && keys.has(unitKey(x)));
    const said = [has(true) ? specWord(u, "yes") ?? t.yes : null, has(false) ? specWord(u, "no") ?? t.no : null].filter((x): x is string => !!x);
    return t.selectedWords(said.join(", ") || t.none);
  }
  const bands = u.bands ?? [];
  if (!bands.length) return null;
  const [a, b] = [bandOf(u, r[0]), bandOf(u, r[1])];
  return t.selectedWords(a === b || !b ? a ?? t.none : t.toRange(a ?? "", b));
}
