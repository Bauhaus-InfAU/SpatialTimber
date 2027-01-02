// The structure's figures as the page says them (the project lead, 2027-01-02: "0.49", the value 99 of 100 places stay
// below, was not understood): how hard the floors and the carrying walls work on average, and the spots above the limit.
// One function for every place that shows them: the Structure card, folded and opened, its range, the run's headline,
// the run's numbers (ui/StepPanel.tsx), a variant's record and the rings on the plan (parts/structureLayer.ts).
//
// - The average of the floors is over their area: every rated slab cell of every storey with its area; a cell at a
//   support (`excluded`) is not rated and not counted. Not the engine's own `mean_util`, which counts other cells.
// - The average of the walls is over their length: every carrying side with a value.
// - A spot is the slab cells above 1.0 of one storey that touch each other, at a side or at a corner. Carrying walls
//   above 1.0 are counted by their length; sides that touch make one place on the plan.
// - "small" is said of the spots only while each is at most `SMALL_SPOT_M2` and together they are at most
//   `SMALL_SHARE` of the rated floor; else the area is said instead.
// Pure: no React.
import { LOAD_CELL_M, inRange } from "@spatialtimber/ui";
import type { MeasureRange } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF } from "../texts/performance";
import type { Over } from "../texts/performance";

/** What the figures read of a run's storeys (studio/steps.ts `StructureResult["storeys"]`). */
export type LoadStoreys = readonly {
  storey: number;
  slab: readonly { x: number; y: number; util: number | null; excluded?: boolean }[];
  walls: readonly { a: readonly number[]; b: readonly number[]; load_bearing: boolean; util: number | null }[];
}[];

const CELL_M2 = LOAD_CELL_M * LOAD_CELL_M;
/** The limit: 100 % of what a place can carry; above it, not at it. */
export const LIMIT = 1;
/** A small spot: at most four cells, 1.25 x 1.25 m. */
export const SMALL_SPOT_M2 = 4 * CELL_M2;
/** Small spots together: at most a hundredth of the rated floor. */
export const SMALL_SHARE = 0.01;

/** A place above the limit: its storey, its box in metres [x0, y0, x1, y1], its area (slab) or length (walls). */
export type Place = { storey: number; box: [number, number, number, number]; size: number; values: number[] };
export type StructureLoad = {
  /** the average of the rated floor by area, and that area (m2) */
  floors: number;
  floorM2: number;
  /** the average of the carrying walls by length (null without one), and that length (m) */
  walls: number | null;
  wallM: number;
  /** the highest value of a rated cell or a carrying wall */
  highest: number;
  /** above the limit: the spots of the floors and their area together, the walls and their length together */
  spots: Place[];
  overM2: number;
  overWalls: Place[];
  overWallM: number;
};

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const length = (w: { a: readonly number[]; b: readonly number[] }) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);

/** The boxes that touch each other (at a side or a corner), as one place each. */
function together(storey: number, items: readonly { box: Place["box"]; size: number; value: number }[]): Place[] {
  const E = 1e-6;
  const touch = (p: Place["box"], q: Place["box"]) => p[0] <= q[2] + E && q[0] <= p[2] + E && p[1] <= q[3] + E && q[1] <= p[3] + E;
  const left = [...items];
  const out: Place[] = [];
  while (left.length) {
    const group = [left.shift()!];
    for (let i = 0; i < group.length; i++)
      for (let k = left.length - 1; k >= 0; k--) if (touch(group[i].box, left[k].box)) group.push(...left.splice(k, 1));
    out.push({
      storey,
      box: [Math.min(...group.map((g) => g.box[0])), Math.min(...group.map((g) => g.box[1])), Math.max(...group.map((g) => g.box[2])), Math.max(...group.map((g) => g.box[3]))],
      size: group.reduce((a, g) => a + g.size, 0),
      values: group.map((g) => g.value),
    });
  }
  return out;
}

const known = new WeakMap<object, StructureLoad | null>();

/** The figures of a run; null without a rated slab cell (no run, or a result without its storeys). */
export function structureLoad(storeys: LoadStoreys | null | undefined): StructureLoad | null {
  if (!storeys) return null;
  const hit = known.get(storeys);
  if (hit !== undefined) return hit;
  let cells = 0;
  let cellSum = 0;
  let wallM = 0;
  let wallSum = 0;
  let highest = -Infinity;
  const spots: Place[] = [];
  const overWalls: Place[] = [];
  for (const st of storeys) {
    const over: { box: Place["box"]; size: number; value: number }[] = [];
    const overW: typeof over = [];
    for (const c of st.slab) {
      if (c.excluded || !num(c.util)) continue;
      cells++;
      cellSum += c.util;
      highest = Math.max(highest, c.util);
      if (c.util > LIMIT) over.push({ box: [c.x, c.y, c.x + LOAD_CELL_M, c.y + LOAD_CELL_M], size: CELL_M2, value: c.util });
    }
    for (const w of st.walls) {
      if (!w.load_bearing || !num(w.util)) continue;
      const m = length(w);
      wallM += m;
      wallSum += m * w.util;
      highest = Math.max(highest, w.util);
      if (w.util > LIMIT) overW.push({ box: [Math.min(w.a[0], w.b[0]), Math.min(w.a[1], w.b[1]), Math.max(w.a[0], w.b[0]), Math.max(w.a[1], w.b[1])], size: m, value: w.util });
    }
    spots.push(...together(st.storey, over));
    overWalls.push(...together(st.storey, overW));
  }
  const sum = (ps: readonly Place[]) => ps.reduce((a, p) => a + p.size, 0);
  const out: StructureLoad | null = cells
    ? { floors: cellSum / cells, floorM2: cells * CELL_M2, walls: wallM > 0 ? wallSum / wallM : null, wallM, highest, spots, overM2: sum(spots), overWalls, overWallM: sum(overWalls) }
    : null;
  known.set(storeys, out);
  return out;
}

/** The figures of a range set on the card: the average of the floors and of the walls in it (null: none), the floor in
 *  it and its share of the rated floor. */
export type RangeLoad = { floors: number | null; walls: number | null; m2: number; share: number };
export function rangeLoad(storeys: LoadStoreys, r: MeasureRange): RangeLoad {
  let all = 0;
  let n = 0;
  let sum = 0;
  let m = 0;
  let wallSum = 0;
  for (const st of storeys) {
    for (const c of st.slab) {
      if (c.excluded || !num(c.util)) continue;
      all++;
      if (!inRange(c.util, r)) continue;
      n++;
      sum += c.util;
    }
    for (const w of st.walls) {
      if (!w.load_bearing || !num(w.util) || !inRange(w.util, r)) continue;
      m += length(w);
      wallSum += length(w) * w.util;
    }
  }
  return { floors: n ? sum / n : null, walls: m > 0 ? wallSum / m : null, m2: n * CELL_M2, share: all ? n / all : 0 };
}

/** What is above the limit, for its words (texts/performance.ts `overLimit`). */
export const overOf = (l: Pick<StructureLoad, "spots" | "overM2" | "floorM2" | "overWallM">): Over => ({
  spots: l.spots.length,
  m2: l.overM2,
  small: l.spots.length > 0 && l.spots.every((s) => s.size <= SMALL_SPOT_M2 + 1e-9) && l.overM2 <= SMALL_SHARE * l.floorM2 + 1e-9,
  wallM: l.overWallM,
});
/** "3 small spots above the limit", "12.5 m² in 5 spots above the limit", "nothing above the limit". */
export const overWords = (l: StructureLoad): string => textsIn(PERF).overLimit(overOf(l));

/** A row of ui's range bar (`RangeSpec.figures`). */
export type Figure = { label: string; value: string };
/** The row of the opened Structure card: the averages of the floors and of the walls and the floor above the limit;
 *  with a range set the averages in it and the floor in it with its share. */
export function structureFigures(storeys: LoadStoreys, r: MeasureRange | null): Figure[] {
  const t = textsIn(PERF);
  const avg = (v: number | null) => (v === null ? t.none : t.percent(v));
  if (r) {
    const x = rangeLoad(storeys, r);
    return [{ label: t.figFloors, value: avg(x.floors) }, { label: t.figWalls, value: avg(x.walls) }, { label: t.figFloorArea, value: t.areaShare(x.m2, x.share) }];
  }
  const l = structureLoad(storeys);
  if (!l) return [];
  return [{ label: t.figFloors, value: avg(l.floors) }, { label: t.figWalls, value: avg(l.walls) }, { label: t.figOver, value: t.overSize(overOf(l)) }];
}

/** The explanation behind the card's i, with this building's numbers. `p99`: what 99 of 100 places stay below. */
export function structureHow(l: StructureLoad, p99: number | null): string {
  return textsIn(PERF).structureHow({ floors: l.floors, walls: l.walls, highest: l.highest, p99: p99 === null ? null : upTo(p99), over: overOf(l) });
}

/** A share rounded up, for "stay below": 0.492 stays below 50 %. */
export const upTo = (x: number): number => Math.ceil(x * 100 - 1e-6) / 100;
