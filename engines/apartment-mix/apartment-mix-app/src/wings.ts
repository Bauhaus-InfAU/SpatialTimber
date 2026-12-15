import type { Combination, ComboUnit, FloorCombo } from "./combinations";
import type { FloorLayout } from "./layout";
import type { PlacementResult } from "./placement";
import type { Program, Shape, SupportPoint } from "./types";
import { solveFreeform } from "./freeform";
import type { Rect, Wing, Wings } from "./lshape";
import { inRect, rectArea } from "./lshape";

/**
 * Apartments-first on an L-shaped floor: the recipe split between the two
 * wings (lshape.ts), each wing planned as a bar, the floors merged. Both cuts
 * through the inner corner that work are planned, and each floor keeps the
 * plan with fewer faults: which cut suits an L depends on where its cores stand.
 */

/** m² of area error one m² that the apartments of a wing cannot reach is worth. */
const REACH_WEIGHT = 4;

const sum = (us: ComboUnit[]) => us.reduce((s, u) => s + u.area, 0);

/** A wing's room for apartments: its rectangle less its cores. */
function wingRoom(w: Wing): number {
  return rectArea(w.rect) - w.cores.reduce((s, c) => s + rectArea(boxOf(c)), 0);
}

function boxOf(c: Shape): Rect {
  const xs = c.points.map((p) => p.x);
  const ys = c.points.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/**
 * A run of apartments cut into `n` consecutive rows (at least one apartment
 * each) whose areas come closest to `want`: the cut after which the running
 * total best meets each share in turn.
 */
function cutRun(run: ComboUnit[], want: number[]): ComboUnit[][] {
  const rows: ComboUnit[][] = [];
  let i = 0;
  let acc = 0;
  let goal = 0;
  for (let r = 0; r < want.length; r++) {
    const left = want.length - r - 1;
    if (left === 0) {
      rows.push(run.slice(i));
      break;
    }
    goal += want[r];
    let j = i + 1;
    let best = j;
    let bestErr = Infinity;
    let s = acc;
    for (; j <= run.length - left; j++) {
      s += run[j - 1].area;
      const err = Math.abs(s - goal);
      if (err < bestErr) {
        bestErr = err;
        best = j;
      }
    }
    acc += sum(run.slice(i, best));
    rows.push(run.slice(i, best));
    i = best;
  }
  return rows;
}

/**
 * One floor's recipe split between the two wings. The order the apartments
 * were dealt in (the prescribed rows, one after the other; or largest first)
 * is kept and cut where the share of each wing best matches its room, then
 * each wing's share again between its cores: a core's row follows the room
 * around it, not the dealing, so no wing is left half empty or overfilled.
 */
function splitFloor(floor: FloorCombo, w: Wings): [FloorCombo, FloorCombo] {
  const run = floor.groups?.length ? floor.groups.flat() : [...floor.units].sort((p, q) => q.area - p.area);
  if (run.length < 2) return [{ ...floor, units: run, groups: undefined }, { ...floor, units: [], groups: undefined }];
  const room = w.wings.map(wingRoom);
  const total = sum(run);
  // What each wing must hold, in the recipe's terms; a cut is judged on how
  // far its two shares miss that, and dearly on what the apartments on each
  // side cannot stretch or shrink to (their max and min): one apartment left
  // alone in a leg too big for it is the fault this avoids.
  const want = room.map((r) => (total * r) / (room[0] + room[1]));
  const reach = (us: ComboUnit[], need: number) => {
    const lo = us.reduce((s, u) => s + u.min, 0);
    const hi = us.reduce((s, u) => s + u.max, 0);
    return Math.max(0, need - hi) + Math.max(0, lo - need);
  };
  // The second wing takes one consecutive stretch of the run, the first wing
  // the rest in order: the dealing puts the large apartments at the ends, so
  // a stretch from the middle can be what a short leg needs.
  let parts: [ComboUnit[], ComboUnit[]] = [run.slice(0, 1), run.slice(1)];
  let bestCost = Infinity;
  for (let i = 0; i < run.length; i++) {
    for (let j = i + 1; j <= run.length; j++) {
      if (j - i === run.length) continue;
      const b = run.slice(i, j);
      const a = [...run.slice(0, i), ...run.slice(j)];
      const cost = Math.abs(sum(a) - want[0]) + REACH_WEIGHT * (reach(a, want[0]) + reach(b, want[1]));
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        parts = [a, b];
      }
    }
  }
  const groupsOf = (part: ComboUnit[], wing: Wing): ComboUnit[][] | undefined => {
    if (!floor.groups?.length) return undefined;
    const n = Math.min(wing.cores.length, part.length);
    if (n !== wing.cores.length) return undefined;
    const t = sum(part);
    return cutRun(part, wing.cores.map(() => t / n));
  };
  const groups = [groupsOf(parts[0], w.wings[0]), groupsOf(parts[1], w.wings[1])];
  const share = (us: ComboUnit[]) => (floor.unitArea > 0 ? sum(us) / floor.unitArea : 0.5);
  const make = (us: ComboUnit[], g: ComboUnit[][] | undefined): FloorCombo => {
    const targetArea = floor.targetArea * share(us);
    const unitArea = sum(us);
    return {
      ...floor,
      units: [...us].sort((p, q) => q.area - p.area),
      groups: g,
      targetArea,
      unitArea,
      leftover: targetArea - unitArea,
      rawLeftover: floor.rawLeftover * share(us),
    };
  };
  return [make(parts[0], groups[0]), make(parts[1], groups[1])];
}

/** The two wings' floors as one; a passage from a core serving both wings is corridor. */
function mergeFloors(
  a: FloorLayout | undefined,
  b: FloorLayout | undefined,
  fragmentOffset: number,
  passages: Shape[],
): FloorLayout | undefined {
  if (!a || !b) return undefined;
  const corridors = [...(a.corridors ?? []), ...(b.corridors ?? []), ...passages.map((p) => p.points)];
  const passageArea = passages.reduce((s, p) => s + rectArea(boxOf(p)), 0);
  return {
    floor: a.floor,
    units: [...a.units, ...b.units.map((u) => ({ ...u, fragmentIndex: u.fragmentIndex + fragmentOffset }))],
    placedArea: a.placedArea + b.placedArea,
    leftoverArea: a.leftoverArea + b.leftoverArea,
    ...(a.corridors || b.corridors || passages.length ? { corridors } : {}),
    ...(a.corridorArea !== undefined || b.corridorArea !== undefined || passages.length
      ? { corridorArea: (a.corridorArea ?? 0) + (b.corridorArea ?? 0) + passageArea }
      : {}),
  };
}

/**
 * Apartments-first for an L: each wing planned as a bar, the floors merged.
 * A floor one wing cannot plan is left out of the result, as the engine leaves
 * out a floor it cannot plan.
 */
export function solveFreeformWings({
  cuts,
  program,
  combination,
  supportPoints,
}: {
  /** The cuts that work (lshape.ts), preferred first: each is planned, and every floor keeps the better plan. */
  cuts: Wings[];
  program: Program;
  combination: Combination;
  supportPoints: SupportPoint[];
}): PlacementResult {
  const results = cuts.map((wings) => solveCut(wings, program, combination, supportPoints));
  // Per floor: fewest faulty apartments, then fewest left out, then least floor left over; ties keep the preferred cut.
  const faults = (f: FloorLayout | undefined, i: number): [number, number, number] =>
    f
      ? [f.units.filter((u) => u.violations.length > 0).length, combination.floors[i].units.length - f.units.length, f.leftoverArea]
      : [Infinity, Infinity, Infinity];
  const better = (p: [number, number, number], q: [number, number, number]) =>
    p[0] !== q[0] ? p[0] < q[0] : p[1] !== q[1] ? p[1] < q[1] : p[2] < q[2] - 1e-6;
  const pick = combination.floors.map((_f, i) => {
    let k = 0;
    for (let j = 1; j < results.length; j++) if (better(faults(results[j].floors[i], i), faults(results[k].floors[i], i))) k = j;
    return k;
  });
  const floors = pick.map((k, i) => results[k].floors[i]).filter((f): f is FloorLayout => !!f);
  const used = [...new Set(pick)].map((k) => results[k].result);
  return {
    floors,
    axis: used[0]?.axis ?? "x",
    fragmentCount: Math.max(0, ...used.map((r) => r.fragmentCount)),
    corridorArea: floors.length ? floors.reduce((s, f) => s + (f.corridorArea ?? 0), 0) / floors.length : 0,
    warnings: [...new Set(used.flatMap((r) => r.warnings))],
    unplaced: combination.floors.reduce((s, f, i) => s + Math.max(0, f.units.length - (results[pick[i]].floors[i]?.units.length ?? 0)), 0),
  };
}

/** One cut planned: each wing as a bar, the floors merged (undefined where a wing has no floor). */
function solveCut(
  wings: Wings,
  program: Program,
  combination: Combination,
  supportPoints: SupportPoint[],
): { floors: (FloorLayout | undefined)[]; result: Omit<PlacementResult, "floors"> } {
  const split = combination.floors.map((f) => splitFloor(f, wings));
  const solve = (k: 0 | 1) => {
    const wing = wings.wings[k];
    return solveFreeform({
      contours: [wing.contour],
      cores: wing.cores,
      coreContours: [wings.contour],
      program,
      combination: { ...combination, floors: split.map((s) => s[k]) },
      supportPoints: supportPoints.filter((p) => inRect(wing.rect, p)),
    });
  };
  const a = solve(0);
  const b = solve(1);
  const offset = Math.max(0, ...a.floors.flatMap((f) => f.units.map((u) => u.fragmentIndex + 1)));
  const passages = wings.wings.flatMap((w) => (w.passage ? [w.passage] : []));
  const floors = combination.floors.map((_f, i) => mergeFloors(a.floors[i], b.floors[i], offset, passages));
  return {
    floors,
    result: {
      axis: a.axis,
      fragmentCount: a.fragmentCount + b.fragmentCount,
      corridorArea: a.corridorArea + b.corridorArea + passages.reduce((s, p) => s + rectArea(boxOf(p)), 0),
      warnings: [...new Set([...a.warnings, ...b.warnings])],
      unplaced: a.unplaced + b.unplaced,
    },
  };
}
