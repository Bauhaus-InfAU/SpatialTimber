import polygonClipping from "polygon-clipping";
import type { ApartmentType, Point2D, Program, Shape } from "./types";
import { GRID_STEP } from "./types";
import { boundingBox } from "./geometry";

/**
 * Unit placement engine.
 *
 * Follows the two-stage split in Apartment_mix_SPEC §9 / HOWTO §0 — the mix is
 * resolved to a fixed shopping list of apartments *before* any geometry is cut,
 * so no spatial step can alter it. The cutting itself follows the
 * nb-generative "unit division" prototype: slice the usable floor into 0.625 m
 * micro-strips, then merge runs of strips into apartments with a DP that
 * minimises Σ(area − target)² rather than a greedy scan (greedy dumps all the
 * accumulated error onto the last apartment in the run).
 *
 *   contour − cores ─▶ fragments (split by cores) ─▶ 0.625 m strips
 *                            │
 *   mix ─▶ unit list ─▶ floors (BFD) ─▶ fragments (BFD) ─▶ ordered targets
 *                            │
 *                            ▼
 *                      DP merge ─▶ clipped apartment polygons
 */

// ─── Geometry plumbing ────────────────────────────────────────────────────────

type Pair = [number, number];
type Ring = Pair[];
type Poly = Ring[];
export type MultiPoly = Poly[];

/** No part of an apartment may be narrower than this (6 grid steps, 3.75 m). */
export const MIN_UNIT_WIDTH = GRID_STEP * 6;
/**
 * A double-aspect apartment (one that reaches both facades) must be at least
 * this wide overall (7 grid steps, 4.375 m): a plain stretch-through slab
 * needs 7 grids, while an L- or T-shaped unit may have a 6-grid part beside
 * a wider one. A single-aspect unit — one row deep, up to the corridor — only
 * needs MIN_UNIT_WIDTH.
 */
export const MIN_UNIT_SPAN = GRID_STEP * 7;

/**
 * Shapes matter more than an exact mix: an apartment within this fraction of
 * its band limit is neither flagged nor re-typed (at least 1 m²).
 */
export const BAND_TOLERANCE = 0.05;
export const bandSlack = (limit: number): number => Math.max(1, limit * BAND_TOLERANCE);

/** A fragment this thin cannot hold anything. */
const MIN_FRAGMENT_WIDTH = GRID_STEP * 2;

const EPS = 1e-9;

function toRing(points: Point2D[]): Ring {
  const ring = points.map((p) => [p.x, p.y] as Pair);
  const [first] = ring;
  const last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
  return ring;
}

function ringArea(ring: Ring): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area / 2;
}

/** Signed-area sum so holes subtract. */
export function multiPolyArea(mp: MultiPoly): number {
  let area = 0;
  for (const poly of mp) for (const ring of poly) area += Math.abs(ringArea(ring)) * (ring === poly[0] ? 1 : -1);
  return area;
}

export function multiPolyToPoints(mp: MultiPoly): Point2D[][] {
  return mp.flatMap((poly) => poly.map((ring) => ring.map(([x, y]) => ({ x, y }))));
}

function bandPoly(lo: number, hi: number, across: [number, number], axis: Axis): Poly {
  const [v0, v1] = across;
  const pts: Pair[] =
    axis === "x"
      ? [
          [lo, v0],
          [hi, v0],
          [hi, v1],
          [lo, v1],
          [lo, v0],
        ]
      : [
          [v0, lo],
          [v1, lo],
          [v1, hi],
          [v0, hi],
          [v0, lo],
        ];
  return [pts];
}

function safeIntersection(a: MultiPoly, b: MultiPoly): MultiPoly {
  try {
    return polygonClipping.intersection(a, b) as MultiPoly;
  } catch {
    return [];
  }
}

// ─── Model ────────────────────────────────────────────────────────────────────

export type Axis = "x" | "y";

export type Strip = {
  /** Position along the cutting axis. */
  lo: number;
  hi: number;
  area: number;
};

export type Fragment = {
  index: number;
  lo: number;
  hi: number;
  area: number;
  strips: Strip[];
  /** Cores whose footprint touches this fragment's ends — they serve it. */
  coreIds: string[];
  capacity: number;
};

export type PlacedUnit = {
  id: string;
  typeId: string;
  typeName: string;
  color: string;
  /** Net (usable) area, i.e. geometric area less the circulation share. */
  area: number;
  /** Net area the brief asked for (of the current type — changes when a unit is re-typed). */
  targetArea: number;
  /** Net area of the recipe unit this was placed for — stable across re-typing. */
  briefArea?: number;
  geometricArea: number;
  rings: Point2D[][];
  centroid: Point2D;
  fragmentIndex: number;
  coreIds: string[];
  /** Sits at an end of its fragment — where the heuristic wants the big units. */
  onEdge: boolean;
  violations: string[];
  /**
   * Front door: a segment on the unit's boundary (hinge at `a`) and the unit
   * direction across it. Set by engines that resolve access.
   */
  entrance?: { a: Point2D; b: Point2D; inward: Point2D };
  /**
   * The brief asked for this type, but the placed area landed in another
   * type's band, so the unit was re-typed to the band it actually fits.
   */
  retypedFrom?: string;
};

export type FloorLayout = {
  floor: number;
  units: PlacedUnit[];
  placedArea: number;
  leftoverArea: number;
  /** Circulation corridor polygons, when the placement carves them out. */
  corridors?: Point2D[][];
  /** Area of those corridors, m². */
  corridorArea?: number;
};

export type LayoutResult = {
  floors: FloorLayout[];
  axis: Axis;
  fragments: Fragment[];
  unitSpaceArea: number;
  warnings: string[];
  unplaced: number;
};

export type OrderPolicy = "edges" | "balanced" | "clustered" | "shuffled";

export const ORDER_POLICIES: { id: OrderPolicy; label: string; note: string }[] = [
  { id: "edges", label: "Large at edges", note: "Biggest units at both fragment ends, smallest in the middle" },
  { id: "balanced", label: "Balanced", note: "Largest paired with smallest along the run" },
  { id: "clustered", label: "Clustered", note: "Large units grouped at one end" },
  { id: "shuffled", label: "Shuffled", note: "Seeded shuffle, largest still held at the ends" },
];

// ─── Stage A · the fixed unit list ────────────────────────────────────────────

type UnitItem = {
  id: string;
  typeId: string;
  /** Geometric target — the net brief area grossed up by the circulation share. */
  geometricTarget: number;
  netTarget: number;
};

function buildUnitList(
  perType: { typeId: string; count: number; targetArea: number }[],
  grossFactor: number,
): UnitItem[] {
  const items: UnitItem[] = [];
  for (const t of perType) {
    for (let i = 0; i < t.count; i++) {
      items.push({
        id: `${t.typeId}-${i}`,
        typeId: t.typeId,
        netTarget: t.targetArea,
        geometricTarget: t.targetArea * grossFactor,
      });
    }
  }
  return items;
}

/**
 * How many apartments each bin should hold: proportional to its area, rounded
 * by largest remainder, then clamped to the bin's own hard cap (a fragment can
 * only hold what its cores can serve) with the surplus pushed to bins that
 * still have room.
 */
function slotCounts(capacities: number[], caps: number[], total: number): number[] {
  const sum = capacities.reduce((s, c) => s + c, 0);
  if (sum <= EPS) return capacities.map(() => 0);

  const exact = capacities.map((c) => (c / sum) * total);
  const counts = exact.map((v) => Math.floor(v));
  const order = exact.map((v, i) => ({ i, rem: v - Math.floor(v) })).sort((a, b) => b.rem - a.rem);
  let left = total - counts.reduce((s, c) => s + c, 0);
  for (let k = 0; left > 0 && order.length > 0; k++, left--) counts[order[k % order.length].i] += 1;

  for (let i = 0; i < counts.length; i++) {
    while (counts[i] > caps[i]) {
      // Hand one slot to whichever bin would still have the most room per unit.
      let best = -1;
      for (let j = 0; j < counts.length; j++) {
        if (j === i || counts[j] >= caps[j]) continue;
        if (best === -1 || capacities[j] / (counts[j] + 1) > capacities[best] / (counts[best] + 1)) best = j;
      }
      if (best === -1) break; // genuinely nowhere to put it
      counts[i] -= 1;
      counts[best] += 1;
    }
  }
  return counts;
}

/**
 * Hand items to bins one at a time, largest first, each going to the bin whose
 * *ideal next item* — remaining area ÷ remaining slots — it matches best.
 *
 * This replaces the Best-Fit-Decreasing pass the HOWTO describes (§2). BFD
 * fills each bin to the brim before moving on, which on identical floors
 * produced 7 / 9 / 11 units per floor and forced whole fragments below their
 * minimum area. Matching each item to a bin's ideal size instead keeps every
 * bin's assigned total close to the area it actually has, which is what the
 * true-up and the DP need to land inside the type bands.
 */
function distributeBySlots<T extends { geometricTarget: number }>(
  items: T[],
  bins: { capacity: number; slots: number }[],
): { assigned: T[][]; overflow: T[] } {
  const assigned: T[][] = bins.map(() => []);
  const remainingArea = bins.map((b) => b.capacity);
  const remainingSlots = bins.map((b) => b.slots);
  const overflow: T[] = [];

  for (const item of [...items].sort((a, b) => b.geometricTarget - a.geometricTarget)) {
    let best = -1;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < bins.length; i++) {
      if (remainingSlots[i] <= 0) continue;
      const ideal = remainingArea[i] / remainingSlots[i];
      const score = Math.abs(ideal - item.geometricTarget);
      if (score < bestScore - EPS || (Math.abs(score - bestScore) < EPS && remainingArea[i] > remainingArea[best])) {
        bestScore = score;
        best = i;
      }
    }
    if (best === -1) {
      overflow.push(item);
      continue;
    }
    assigned[best].push(item);
    remainingArea[best] -= item.geometricTarget;
    remainingSlots[best] -= 1;
  }
  return { assigned, overflow };
}

// ─── Fragments and strips ─────────────────────────────────────────────────────

/** Cut perpendicular to the building's long side. */
export function pickAxis(points: Point2D[]): Axis {
  const box = boundingBox(points);
  return box.maxX - box.minX >= box.maxY - box.minY ? "x" : "y";
}

function projectInterval(points: Point2D[], axis: Axis): [number, number] {
  const box = boundingBox(points);
  return axis === "x" ? [box.minX, box.maxX] : [box.minY, box.maxY];
}

/**
 * Cores divide the slab. Each core's projection onto the cutting axis is a
 * divider; the gaps between dividers are the fragments that hold apartments.
 */
function buildFragments(
  unitSpace: MultiPoly,
  cores: Shape[],
  axis: Axis,
  span: [number, number],
  across: [number, number],
  apartmentsPerCore: number,
): Fragment[] {
  const dividers = cores
    .map((core) => ({ id: core.id, interval: projectInterval(core.points, axis) }))
    .sort((a, b) => a.interval[0] - b.interval[0]);

  // Merge overlapping core projections so two side-by-side cores read as one divider.
  const merged: { ids: string[]; lo: number; hi: number }[] = [];
  for (const d of dividers) {
    const last = merged[merged.length - 1];
    if (last && d.interval[0] <= last.hi + EPS) {
      last.hi = Math.max(last.hi, d.interval[1]);
      last.ids.push(d.id);
    } else {
      merged.push({ ids: [d.id], lo: d.interval[0], hi: d.interval[1] });
    }
  }

  const gaps: { lo: number; hi: number; coreIds: string[] }[] = [];
  let cursor = span[0];
  merged.forEach((d, i) => {
    if (d.lo - cursor > MIN_FRAGMENT_WIDTH) {
      gaps.push({
        lo: cursor,
        hi: d.lo,
        coreIds: [...(merged[i - 1]?.ids ?? []), ...d.ids],
      });
    }
    cursor = Math.max(cursor, d.hi);
  });
  if (span[1] - cursor > MIN_FRAGMENT_WIDTH) {
    gaps.push({ lo: cursor, hi: span[1], coreIds: [...(merged[merged.length - 1]?.ids ?? [])] });
  }
  if (gaps.length === 0) gaps.push({ lo: span[0], hi: span[1], coreIds: [] });

  const fragments: Fragment[] = [];
  for (const gap of gaps) {
    const strips: Strip[] = [];
    // Strips are cut on the global 0.625 m grid, not from the fragment start,
    // so every wall lands on a real grid line.
    let lo = Math.floor(gap.lo / GRID_STEP) * GRID_STEP;
    while (lo < gap.hi - EPS) {
      const hi = Math.min(lo + GRID_STEP, gap.hi);
      const clipLo = Math.max(lo, gap.lo);
      if (hi - clipLo > EPS) {
        const area = multiPolyArea(safeIntersection(unitSpace, [bandPoly(clipLo, hi, across, axis)]));
        if (area > EPS) strips.push({ lo: clipLo, hi, area });
      }
      lo += GRID_STEP;
    }

    // A gap in the strip run means empty ground — two separate buildings, or a
    // notch that cuts right through. Never let one apartment span that.
    const runs: Strip[][] = [];
    for (const strip of strips) {
      const current = runs[runs.length - 1];
      const last = current?.[current.length - 1];
      if (last && Math.abs(last.hi - strip.lo) < EPS) current.push(strip);
      else runs.push([strip]);
    }

    const coreIds = [...new Set(gap.coreIds)];
    for (const run of runs) {
      const area = run.reduce((s, st) => s + st.area, 0);
      const runLo = run[0].lo;
      const runHi = run[run.length - 1].hi;
      if (runHi - runLo < MIN_FRAGMENT_WIDTH || area <= EPS) continue;
      fragments.push({
        index: fragments.length,
        lo: runLo,
        hi: runHi,
        area,
        strips: run,
        coreIds,
        capacity: coreIds.length > 0 ? coreIds.length * apartmentsPerCore : Number.POSITIVE_INFINITY,
      });
    }
  }
  return fragments;
}

// ─── Ordering heuristics ──────────────────────────────────────────────────────

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Sequence the units along a fragment. The house heuristic is `edges`: the
 * largest apartments take the fragment ends (best facade exposure, and the
 * corners are where the depth is most awkward for a small unit), and sizes
 * step down towards the middle.
 */
function orderUnits(units: UnitItem[], policy: OrderPolicy, seed: number): UnitItem[] {
  const desc = [...units].sort((a, b) => b.geometricTarget - a.geometricTarget);
  const k = desc.length;
  if (k <= 2) return desc;

  if (policy === "clustered") return desc;

  if (policy === "balanced") {
    // Largest, smallest, next largest, next smallest, … along the run.
    const out: UnitItem[] = [];
    let lo = 0;
    let hi = k - 1;
    while (lo <= hi) {
      out.push(desc[lo++]);
      if (lo <= hi) out.push(desc[hi--]);
    }
    return out;
  }

  // "edges" and "shuffled" both build the V: big ends, small middle.
  const out = new Array<UnitItem>(k);
  let left = 0;
  let right = k - 1;
  const body = policy === "shuffled" ? shuffleMiddle(desc, seed) : desc;
  body.forEach((unit, i) => {
    if (i % 2 === 0) out[left++] = unit;
    else out[right--] = unit;
  });
  return out;
}

/** Keep the two biggest units as the ends; shuffle everything inside them. */
function shuffleMiddle(desc: UnitItem[], seed: number): UnitItem[] {
  const rand = mulberry32(seed);
  const head = desc.slice(0, 2);
  const rest = desc.slice(2);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [...head, ...rest];
}

// ─── Stage C · true-up ────────────────────────────────────────────────────────

/**
 * Scale a fragment's targets so they sum to the fragment's real area, clamped
 * to each type's own min/max band. Without this the DP leaves a sliver at the
 * end of every fragment (HOWTO §3 — "pack roughly, then true-up").
 */
function trueUp(
  targets: number[],
  fragmentArea: number,
  bands: { min: number; max: number }[],
): number[] {
  const out = [...targets];
  for (let pass = 0; pass < 4; pass++) {
    const sum = out.reduce((s, v) => s + v, 0);
    if (sum <= EPS) break;
    const drift = fragmentArea - sum;
    if (Math.abs(drift) < 0.01) break;
    const flexible = out
      .map((v, i) => ({ i, v }))
      .filter(({ i, v }) => (drift > 0 ? v < bands[i].max - EPS : v > bands[i].min + EPS));
    if (flexible.length === 0) break;
    const flexSum = flexible.reduce((s, f) => s + f.v, 0);
    for (const f of flexible) {
      const share = flexSum > EPS ? f.v / flexSum : 1 / flexible.length;
      out[f.i] = Math.min(bands[f.i].max, Math.max(bands[f.i].min, f.v + drift * share));
    }
  }
  return out;
}

// ─── Stage E · DP merge ───────────────────────────────────────────────────────

/**
 * Weight on breaking a type's min/max band, relative to plain area error.
 * High enough that the DP will take a worse area fit to keep a unit legal, but
 * finite so an impossible fragment still returns something rather than nothing.
 */
const BAND_PENALTY = 60;

/**
 * Partition `strips` into exactly `targets.length` consecutive runs minimising
 * Σ(runArea − target)², plus a penalty for any run that falls outside its
 * type's allowed band. Returns the strip index where each run ends.
 *
 * O(k·n²) — a 100 m fragment is 160 strips and a dozen units, so ~300k steps.
 */
export function dpPartition(
  strips: Strip[],
  targets: number[],
  minStrips: number,
  bands?: { min: number; max: number }[],
): number[] | null {
  const n = strips.length;
  const k = targets.length;
  if (k === 0 || n === 0) return null;
  if (n < k * minStrips) return null;

  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + strips[i].area;

  const INF = Number.POSITIVE_INFINITY;
  const cost = Array.from({ length: k + 1 }, () => new Float64Array(n + 1).fill(INF));
  const from = Array.from({ length: k + 1 }, () => new Int32Array(n + 1).fill(-1));
  cost[0][0] = 0;

  for (let p = 1; p <= k; p++) {
    const target = targets[p - 1];
    const band = bands?.[p - 1];
    // Leave room for the runs that still have to follow.
    const tail = (k - p) * minStrips;
    for (let i = p * minStrips; i <= n - tail; i++) {
      let best = INF;
      let bestJ = -1;
      for (let j = (p - 1) * minStrips; j <= i - minStrips; j++) {
        const prev = cost[p - 1][j];
        if (prev === INF) continue;
        const area = prefix[i] - prefix[j];
        const diff = area - target;
        let total = prev + diff * diff;
        if (band) {
          const outside = Math.max(0, band.min - area, area - band.max);
          if (outside > 0) total += BAND_PENALTY * outside * outside;
        }
        if (total < best) {
          best = total;
          bestJ = j;
        }
      }
      cost[p][i] = best;
      from[p][i] = bestJ;
    }
  }

  if (cost[k][n] === INF) return null;

  const ends: number[] = [];
  let i = n;
  for (let p = k; p >= 1; p--) {
    ends.unshift(i);
    i = from[p][i];
    if (i < 0) return null;
  }
  return ends;
}

// ─── Fragment pre-pass ────────────────────────────────────────────────────────

export type FragmentInfo = {
  fragments: Fragment[];
  axis: Axis;
  span: [number, number];
  across: [number, number];
  unitSpace: MultiPoly;
  /** Usable floor area per floor: contour minus cores. */
  unitSpaceArea: number;
};

/**
 * Geometry pre-pass shared by the layout solver and the combinations preview:
 * usable floor (contour − cores) cut into fragments by the core projections.
 */
export function computeFragments(
  contours: Shape[],
  cores: Shape[],
  apartmentsPerCore: number,
): FragmentInfo | null {
  if (contours.length === 0) return null;

  const contourMP = contours.map((c) => [toRing(c.points)]) as MultiPoly;
  const unionedContours = polygonClipping.union(contourMP) as MultiPoly;
  const coreMP = cores.map((c) => [toRing(c.points)]) as MultiPoly;
  const unitSpace = (
    cores.length > 0 ? polygonClipping.difference(unionedContours, coreMP) : unionedContours
  ) as MultiPoly;
  const unitSpaceArea = multiPolyArea(unitSpace);

  const allPoints = contours.flatMap((c) => c.points);
  const axis = pickAxis(allPoints);
  const box = boundingBox(allPoints);
  const span: [number, number] = axis === "x" ? [box.minX, box.maxX] : [box.minY, box.maxY];
  const across: [number, number] =
    axis === "x" ? [box.minY - 1, box.maxY + 1] : [box.minX - 1, box.maxX + 1];

  const fragments = buildFragments(unitSpace, cores, axis, span, across, apartmentsPerCore);
  return { fragments, axis, span, across, unitSpace, unitSpaceArea };
}

// ─── The solver ───────────────────────────────────────────────────────────────

export function solveLayout({
  contours,
  cores,
  drawnCoreCount,
  types,
  program,
  corridorAreaPerFloor,
  perType,
  policy,
  seed,
}: {
  contours: Shape[];
  cores: Shape[];
  drawnCoreCount?: number;
  types: ApartmentType[];
  program: Program;
  /** Corridor allowance per floor, m² — subtracted from the net just like cores. */
  corridorAreaPerFloor: number;
  perType: { typeId: string; count: number; targetArea: number }[];
  policy: OrderPolicy;
  seed: number;
}): LayoutResult {
  const warnings: string[] = [];
  const empty: LayoutResult = {
    floors: [],
    axis: "x",
    fragments: [],
    unitSpaceArea: 0,
    warnings,
    unplaced: 0,
  };

  const info = computeFragments(contours, cores, program.apartmentsPerCore);
  if (!info) {
    warnings.push("Draw a building contour first.");
    return empty;
  }
  const totalUnits = perType.reduce((s, t) => s + t.count, 0);
  if (totalUnits === 0) {
    warnings.push("The programme yields no apartments — check the areas and the mix.");
    return empty;
  }

  const { fragments, axis, across, unitSpace, unitSpaceArea } = info;
  const fragmentArea = fragments.reduce((s, f) => s + f.area, 0);
  if (fragmentArea <= EPS) {
    warnings.push("The cores leave no usable floor area.");
    return { ...empty, axis, unitSpaceArea };
  }

  const typeById = new Map(types.map((t) => [t.id, t]));
  // Units are drawn over the whole usable floor, but the corridor share of it
  // is not theirs — so each unit's geometric footprint is grossed up, and its
  // reported net area scaled back down by the same factor.
  const netPerFloor = Math.max(unitSpaceArea * 0.2, unitSpaceArea - corridorAreaPerFloor);
  const grossFactor = unitSpaceArea / netPerFloor;
  const netFactor = 1 / grossFactor;

  const units = buildUnitList(perType, grossFactor);

  // Stage B — spread the fixed list across floors. Floors are identical copies,
  // so the per-floor cap is the whole floor's core capacity.
  const floorCap = fragments.reduce((s, f) => s + f.capacity, 0);
  const floorSlots = slotCounts(
    Array.from({ length: program.floors }, () => fragmentArea),
    Array.from({ length: program.floors }, () => floorCap),
    units.length,
  );
  const byFloor = distributeBySlots(
    units,
    floorSlots.map((slots) => ({ capacity: fragmentArea, slots })),
  );
  let unplaced = byFloor.overflow.length;

  const floors: FloorLayout[] = [];
  let idCounter = 0;

  byFloor.assigned.forEach((floorUnits, floorIndex) => {
    // Stage B' — spread that floor's units across the fragments.
    const fragSlots = slotCounts(
      fragments.map((f) => f.area),
      fragments.map((f) => f.capacity),
      floorUnits.length,
    );
    const byFragment = distributeBySlots(
      floorUnits,
      fragments.map((f, i) => ({ capacity: f.area, slots: fragSlots[i] })),
    );
    unplaced += byFragment.overflow.length;
    if (byFragment.overflow.length > 0) {
      warnings.push(
        `Floor ${floorIndex + 1}: ${byFragment.overflow.length} unit(s) exceed what the cores can serve ` +
          `(${program.apartmentsPerCore} per core per floor).`,
      );
    }

    const placed: PlacedUnit[] = [];

    byFragment.assigned.forEach((fragUnits, fragIndex) => {
      const fragment = fragments[fragIndex];
      if (fragUnits.length === 0) return;

      const ordered = orderUnits(fragUnits, policy, seed * 7919 + floorIndex * 131 + fragIndex);
      const bands = ordered.map((u) => {
        const type = typeById.get(u.typeId);
        return {
          min: (type?.minArea ?? u.netTarget * 0.7) * grossFactor,
          max: (type?.maxArea ?? u.netTarget * 1.3) * grossFactor,
        };
      });
      const targets = trueUp(
        ordered.map((u) => u.geometricTarget),
        fragment.area,
        bands,
      );

      const minStrips = Math.max(1, Math.round(MIN_UNIT_WIDTH / GRID_STEP));
      let ends = dpPartition(fragment.strips, targets, minStrips, bands);
      if (!ends) ends = dpPartition(fragment.strips, targets, 1, bands);
      if (!ends) {
        warnings.push(
          `Floor ${floorIndex + 1}, fragment ${fragIndex + 1}: too narrow for ${ordered.length} units.`,
        );
        unplaced += ordered.length;
        return;
      }

      let start = 0;
      ends.forEach((end, i) => {
        const unit = ordered[i];
        const type = typeById.get(unit.typeId);
        const lo = fragment.strips[start].lo;
        const hi = fragment.strips[end - 1].hi;
        const clipped = safeIntersection(unitSpace, [bandPoly(lo, hi, across, axis)]);
        const geometricArea = multiPolyArea(clipped);
        const area = geometricArea * netFactor;
        const rings = multiPolyToPoints(clipped);

        const violations: string[] = [];
        if (type && area < type.minArea - 0.5) violations.push(`below ${type.minArea} m² minimum`);
        if (type && area > type.maxArea + 0.5) violations.push(`above ${type.maxArea} m² maximum`);
        if (hi - lo < MIN_UNIT_WIDTH - EPS) violations.push(`only ${(hi - lo).toFixed(2)} m wide`);

        placed.push({
          id: `f${floorIndex}-${idCounter++}`,
          typeId: unit.typeId,
          typeName: type?.name ?? unit.typeId,
          color: type?.color ?? "#999",
          area,
          targetArea: unit.netTarget,
          geometricArea,
          rings,
          centroid: ringsCentroid(rings, lo, hi, across, axis),
          fragmentIndex: fragIndex,
          coreIds: fragment.coreIds,
          onEdge: i === 0 || i === ends.length - 1,
          violations,
        });
        start = end;
      });
    });

    const placedArea = placed.reduce((s, u) => s + u.geometricArea, 0);
    floors.push({
      floor: floorIndex,
      units: placed,
      placedArea: placed.reduce((s, u) => s + u.area, 0),
      leftoverArea: fragmentArea - placedArea,
    });
  });

  if (cores.length === 0) {
    if ((drawnCoreCount ?? 0) > 0) {
      warnings.push("Cores were drawn, but none overlaps the building contour — the whole floor was treated as one fragment.");
    } else {
      warnings.push("No cores placed — the whole floor was treated as one fragment.");
    }
  }
  if (unplaced > 0) {
    warnings.push(`${unplaced} apartment(s) from the mix could not be placed.`);
  }

  return { floors, axis, fragments, unitSpaceArea, warnings, unplaced };
}

/** Label anchor: centroid of the largest ring, nudged to stay inside the band. */
function ringsCentroid(
  rings: Point2D[][],
  lo: number,
  hi: number,
  across: [number, number],
  axis: Axis,
): Point2D {
  let best: Point2D[] | null = null;
  let bestArea = -1;
  for (const ring of rings) {
    const area = Math.abs(ringArea(toRing(ring)));
    if (area > bestArea) {
      bestArea = area;
      best = ring;
    }
  }
  if (!best || best.length === 0) {
    const mid = (lo + hi) / 2;
    const cross = (across[0] + across[1]) / 2;
    return axis === "x" ? { x: mid, y: cross } : { x: cross, y: mid };
  }
  const sum = best.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / best.length, y: sum.y / best.length };
}
