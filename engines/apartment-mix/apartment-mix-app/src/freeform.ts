import polygonClipping from "polygon-clipping";
import type { Combination, ComboUnit } from "./combinations";
import { grossUpCombination, trueUpUnits } from "./combinations";
import type { FloorLayout, PlacedUnit } from "./layout";
import { MIN_UNIT_SPAN, MIN_UNIT_WIDTH, bandSlack } from "./layout";
import { coreAccessStrip, coreObstacle } from "./corePlan";
import { middleCorridorWidth, usesMiddleCorridor } from "./middleCorridor";
import type { PlacementResult } from "./placement";
import type { Point2D, Program, Shape, SupportPoint } from "./types";
import { GRID_STEP } from "./types";
import { boundingBox, polygonCentroid } from "./geometry";
import { facadeCutCost, frontageShortfall, minFrontWidth, rectsFrontage } from "./frontage";

/**
 * Apartments-first placement ("freeform").
 *
 * Where the strip engine cuts the floor into core-bounded fragments and then
 * fills each with its share of the mix, this engine starts from the apartments
 * and carves the whole floor as one space:
 *
 *   1. The floor's two largest units take the building ends, full depth.
 *   2. A corridor band runs from the cores' inner face into the core band —
 *      sleeves left and right of each stair, not a strip above it.
 *   3. Optionally the next-largest unit drops full-depth between two cores,
 *      splitting the floor into independent sections.
 *   4. What remains is an upper band (facade side) and lower runs between the
 *      cores; the rest of the units are dealt into those and cut left→right.
 *   5. Slivers too small for any apartment are absorbed into a neighbouring
 *      unit as an L- or T-stub — outlines are allowed to be interesting.
 *   6. The corridor is pruned to what access needs: a unit with a door from
 *      a core lobby needs none, every other unit claims the shortest stretch
 *      to a core, and whatever is left over joins the hungriest neighbour.
 *
 * Every vertical seam is chosen by cost — area fidelity first, with a bonus
 * for landing on a support point (the external columns carrying the add-on) —
 * and every floor is solved from a stack of randomized attempts scored on
 * support alignment, area-band respect, and DISSIMILARITY from the floors
 * already chosen, so no two floors repeat the same walls unless nothing
 * better exists.
 */

// ─── Geometry plumbing ────────────────────────────────────────────────────────

type Pair = [number, number];
type Ring = Pair[];
type Poly = Ring[];
type MultiPoly = Poly[];

const S = GRID_STEP;
const EPS = 1e-9;
/** Tolerance for comparing clipped areas (m²) — polygon clipping is not exact. */
const AREA_EPS = 1e-6;

/** Landing a seam on a support column is worth this many m² of area error. */
const ALIGN_BONUS = 6;

/**
 * Compactness: a unit's bounding box may be at most this many times longer
 * than it is wide before the attempt score starts paying for it. Wide and
 * shallow along the facade is fine; tall and narrow is not an apartment.
 */
const MAX_ASPECT = 2.0;

const ATTEMPTS_PER_FLOOR = 20;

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

function multiPolyArea(mp: MultiPoly): number {
  let area = 0;
  for (const poly of mp) for (const ring of poly) area += Math.abs(ringArea(ring)) * (ring === poly[0] ? 1 : -1);
  return area;
}

function multiPolyToPoints(mp: MultiPoly): Point2D[][] {
  return mp.flatMap((poly) => poly.map((ring) => ring.map(([x, y]) => ({ x, y }))));
}

function safeIntersection(a: MultiPoly, b: MultiPoly): MultiPoly {
  try {
    return polygonClipping.intersection(a, b) as MultiPoly;
  } catch {
    return [];
  }
}

function safeDifference(a: MultiPoly, b: MultiPoly): MultiPoly {
  try {
    return polygonClipping.difference(a, b) as MultiPoly;
  } catch {
    return a;
  }
}

function safeUnion(parts: MultiPoly[]): MultiPoly {
  try {
    if (parts.length === 0) return [];
    return polygonClipping.union(parts[0], ...parts.slice(1)) as MultiPoly;
  } catch {
    return parts.flat().map((p) => [p[0]]) as MultiPoly;
  }
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Oriented frame (same idea as the strip engine) ───────────────────────────
// u runs along the long side, v across it and increases toward the core facade.

type Frame = {
  axis: "x" | "y";
  vSign: 1 | -1;
  U0: number;
  U1: number;
  V0: number;
  V1: number;
};

function makeFrame(floorPoints: Point2D[], corePoints: Point2D[]): Frame {
  const box = boundingBox(floorPoints);
  const axis: "x" | "y" = box.maxX - box.minX >= box.maxY - box.minY ? "x" : "y";
  const cross = (p: Point2D) => (axis === "x" ? p.y : p.x);
  const along = (p: Point2D) => (axis === "x" ? p.x : p.y);

  const crossMin = Math.min(...floorPoints.map(cross));
  const crossMax = Math.max(...floorPoints.map(cross));
  const coreCross =
    corePoints.length > 0
      ? corePoints.reduce((s, p) => s + cross(p), 0) / corePoints.length
      : (crossMin + crossMax) / 2 + 1;
  const vSign: 1 | -1 = coreCross >= (crossMin + crossMax) / 2 ? 1 : -1;

  const us = floorPoints.map(along);
  const vs = floorPoints.map((p) => vSign * cross(p));
  return { axis, vSign, U0: Math.min(...us), U1: Math.max(...us), V0: Math.min(...vs), V1: Math.max(...vs) };
}

function uOf(frame: Frame, p: Point2D): number {
  return frame.axis === "x" ? p.x : p.y;
}

function vOf(frame: Frame, p: Point2D): number {
  return frame.vSign * (frame.axis === "x" ? p.y : p.x);
}

function rectPoly(frame: Frame, u0: number, u1: number, v0: number, v1: number): Poly {
  const c0 = v0 * frame.vSign;
  const c1 = v1 * frame.vSign;
  const pts: Pair[] =
    frame.axis === "x"
      ? [
          [u0, c0],
          [u1, c0],
          [u1, c1],
          [u0, c1],
          [u0, c0],
        ]
      : [
          [c0, u0],
          [c0, u1],
          [c1, u1],
          [c1, u0],
          [c0, u0],
        ];
  return [pts];
}

// ─── Band profiles ────────────────────────────────────────────────────────────
// Free area of one v-band, resolved per 0.625 m micro-column, with prefix sums
// so any span's true area (contour jogs included) is one subtraction.

type BandProfile = {
  u0: number;
  n: number;
  /** cum[i] = free area of columns [0, i). */
  cum: number[];
};

function makeProfile(unitSpace: MultiPoly, frame: Frame, v0: number, v1: number): BandProfile {
  const n = Math.max(0, Math.round((frame.U1 - frame.U0) / S));
  const cum = [0];
  for (let i = 0; i < n; i++) {
    const strip = safeIntersection(unitSpace, [rectPoly(frame, frame.U0 + i * S, frame.U0 + (i + 1) * S, v0, v1)]);
    cum.push(cum[i] + multiPolyArea(strip));
  }
  return { u0: frame.U0, n, cum };
}

function idxOf(p: BandProfile, u: number): number {
  return Math.min(p.n, Math.max(0, Math.round((u - p.u0) / S)));
}

function areaBetween(p: BandProfile, a: number, b: number): number {
  return p.cum[idxOf(p, b)] - p.cum[idxOf(p, a)];
}

/**
 * A bay or recess of the outline that ends this close to a seam leaves a piece
 * too thin for a room (a 0.625 or 1.25 m leg reaching into the bay): three
 * grid cells (1.875 m) is the narrowest piece of a bay that still furnishes.
 */
const THIN_STEP = 3 * S;
/** What such a seam costs, in m² of area error: dearer than a 1.25 m move of the seam. */
const THIN_STEP_COST = 40;

/**
 * True when the seam at u cuts a bay of the outline (or a run beside a recess)
 * into a piece narrower than THIN_STEP: on either side, the columns next to
 * the seam keep one depth for less than THIN_STEP and then the band gets
 * shallower — the piece between is a leg.
 */
function thinStepAt(p: BandProfile, u: number): boolean {
  const g = idxOf(p, u);
  const col = (i: number) => (i < 0 || i >= p.n ? null : p.cum[i + 1] - p.cum[i]);
  const cells = Math.round(THIN_STEP / S);
  for (const dir of [-1, 1] as const) {
    const first = dir < 0 ? g - 1 : g;
    const a0 = col(first);
    if (a0 === null || a0 <= AREA_EPS) continue;
    for (let k = 1; k < cells; k++) {
      const a = col(first + dir * k);
      if (a === null) break;
      if (Math.abs(a - a0) > AREA_EPS) {
        if (a < a0) return true;
        break;
      }
    }
  }
  return false;
}

const gridKey = (u: number) => Math.round(u / S);
const snapGrid = (u: number) => Math.round(u / S) * S;

/**
 * The one seam-picking rule: walk every grid boundary in [lo, hi], take the
 * one whose enclosed area best matches the target — support columns get an
 * area-error credit, leaving the unit's band costs dearly, and near-ties are
 * broken by the attempt's own randomness so attempts genuinely differ.
 */
function pickSeam({
  areaAt,
  target,
  min,
  max,
  lo,
  hi,
  supportSet,
  rng,
  forbid,
  facade,
  profile,
}: {
  areaAt: (u: number) => number;
  target: number;
  min: number;
  max: number;
  lo: number;
  hi: number;
  supportSet: Set<number>;
  rng: () => number;
  /** Seams to skip — e.g. those that would leave a one-cell sliver beside a core. */
  forbid?: (u: number) => boolean;
  /** Squares the unit's facade would lack with the seam at u (frontage.ts); costs like leaving the band, and more. */
  facade?: (u: number) => number;
  /** The band the seam cuts: a seam that leaves a thin piece of a bay pays THIN_STEP_COST. */
  profile?: BandProfile;
}): number | null {
  const gLo = Math.ceil((lo - EPS) / S);
  const gHi = Math.floor((hi + EPS) / S);
  if (gHi < gLo) return null;

  let bestU = gLo * S;
  let bestCost = Infinity;
  const nearBest: number[] = [];

  for (let g = gLo; g <= gHi; g++) {
    const u = g * S;
    if (forbid?.(u)) continue;
    const a = areaAt(u);
    let cost = Math.abs(a - target);
    if (a < min - 0.5) cost += 40 + 3 * (min - a);
    if (a > max + 0.5) cost += 40 + 3 * (a - max);
    if (supportSet.has(g)) cost -= ALIGN_BONUS;
    if (facade) cost += facadeCutCost(facade(u));
    if (profile && thinStepAt(profile, u)) cost += THIN_STEP_COST;
    if (cost < bestCost - EPS) {
      bestCost = cost;
      bestU = u;
    }
  }
  if (bestCost === Infinity) return null;
  for (let g = gLo; g <= gHi; g++) {
    const u = g * S;
    if (forbid?.(u)) continue;
    const a = areaAt(u);
    let cost = Math.abs(a - target);
    if (a < min - 0.5) cost += 40 + 3 * (min - a);
    if (a > max + 0.5) cost += 40 + 3 * (a - max);
    if (supportSet.has(g)) cost -= ALIGN_BONUS;
    if (facade) cost += facadeCutCost(facade(u));
    if (profile && thinStepAt(profile, u)) cost += THIN_STEP_COST;
    if (cost <= bestCost + 2) nearBest.push(u);
  }
  if (nearBest.length > 1) return nearBest[Math.floor(rng() * nearBest.length)];
  return bestU;
}

// ─── Model ────────────────────────────────────────────────────────────────────

type CoreBox = { id: string; uLo: number; uHi: number; vTop: number };

type FloorGeometry = {
  frame: Frame;
  unitSpace: MultiPoly;
  /** Corridor strips the cores bring with them (flat cores) — always circulation. */
  fixedCorridors: MultiPoly;
  floorArea: number;
  coreBoxes: CoreBox[];
  /**
   * Deep building: the corridor runs in front of the cores (middleCorridor.ts)
   * and stays whole between its doors: no wraps through it, no full-depth
   * units between the cores.
   */
  middle: boolean;
  corrV0: number;
  corrV1: number;
  full: BandProfile;
  upper: BandProfile;
  lower: BandProfile;
  /** The corridor band itself — used when pruning it. */
  corr: BandProfile;
  /** Free (unit) area of an arbitrary u/v rectangle — cores and contour jogs excluded. */
  freeArea: (u0: number, u1: number, v0: number, v1: number) => number;
  /** The core obstacles (core + access strip) as drawn. */
  coreSpace: MultiPoly;
};

type URect = { u0: number; u1: number; v0: number; v1: number };

type Region = {
  r0: number;
  r1: number;
  v0: number;
  v1: number;
  profile: BandProfile;
  capacity: number;
  units: ComboUnit[];
  coreIds: string[];
  section: number;
  /** True for the facade-side band — T-stubs hang off its units. */
  isUpper: boolean;
};

type DraftUnit = {
  combo: ComboUnit;
  rects: URect[];
  estArea: number;
  section: number;
  coreIds: string[];
  onEdge: boolean;
  /** Front door once access is resolved (see pruneCorridor). */
  door?: Door;
};

/**
 * A door on a unit's boundary: a degenerate rect (u0..u1 at v0 = v1, or
 * v0..v1 at u0 = u1) plus which way the unit lies.
 */
type Door = { u0: number; u1: number; v0: number; v1: number; inward: "u+" | "u-" | "v+" | "v-" };

type Attempt = {
  drafts: DraftUnit[];
  corridorSpans: [number, number][];
  corridorHoles: [number, number][];
  cutSet: Set<number>;
  score: number;
};

/**
 * How much of a rect's side at `u` (between v = a and b) the unit really
 * holds: a full-depth rect may run into a core, and where it does the core
 * — not the unit — is what lies behind that stretch of its edge. Measured
 * on the one grid column just inside the rect.
 */
function edgeHeld(geo: FloorGeometry, r: URect, u: number, a: number, b: number): number {
  const v0 = Math.max(a, r.v0);
  const v1 = Math.min(b, r.v1);
  if (v1 - v0 <= EPS) return 0;
  if (Math.abs(u - r.u0) < EPS) return geo.freeArea(r.u0, Math.min(r.u1, r.u0 + S), v0, v1) / Math.min(S, r.u1 - r.u0);
  if (Math.abs(u - r.u1) < EPS) return geo.freeArea(Math.max(r.u0, r.u1 - S), r.u1, v0, v1) / Math.min(S, r.u1 - r.u0);
  return 0;
}

const cloneUnit = (u: ComboUnit): ComboUnit => ({ ...u });
const byAreaDesc = (a: ComboUnit, b: ComboUnit) => b.area - a.area;

function buildGeometry(
  contours: Shape[],
  drawnCores: Shape[],
  program: Program,
  coreContours: Shape[] = contours,
): FloorGeometry {
  // Flat cores carry a corridor strip along their entry edge; the engine sees
  // core + strip as one obstacle whose faces doors may open onto. The entry
  // edge is judged against coreContours: the whole building when this floor
  // is one wing of an L (wings.ts), else the floor itself.
  const cores = drawnCores.map((c) => coreObstacle(c, coreContours, program));
  const fixedCorridors: MultiPoly = drawnCores
    .map((c) => coreAccessStrip(c, coreContours, program))
    .filter((p): p is Point2D[] => !!p)
    .map((p) => [toRing(p)]);
  const frame = makeFrame(
    contours.flatMap((c) => c.points),
    cores.flatMap((c) => c.points),
  );

  const contourMP = contours.map((c) => [toRing(c.points)]) as MultiPoly;
  const unioned = safeUnion(contourMP.map((p) => [p]));
  const unitSpace =
    cores.length > 0 ? safeDifference(unioned, cores.map((c) => [toRing(c.points)]) as MultiPoly) : unioned;

  const coreBoxes: CoreBox[] = cores
    .map((core) => {
      const us = core.points.map((p) => uOf(frame, p));
      const vs = core.points.map((p) => vOf(frame, p));
      return { id: core.id, uLo: Math.min(...us), uHi: Math.max(...us), vTop: Math.min(...vs) };
    })
    .sort((a, b) => a.uLo - b.uLo);

  // Corridor band as "sleeves" left and right of the cores: it starts at the
  // cores' inner face and runs into the core band, so it sits beside the
  // stair rather than above it. Mid-depth when coreless.
  const corrW = Math.max(1, Math.ceil(program.corridorWidth / S)) * S;
  const innerFace =
    coreBoxes.length > 0 ? Math.min(...coreBoxes.map((c) => c.vTop)) : snapGrid((frame.V0 + frame.V1) / 2 - corrW / 2);
  // Deep building: the corridor lies in front of the cores' inner face instead.
  const middle = coreBoxes.length > 0 && usesMiddleCorridor(snapGrid(innerFace) - frame.V0);
  const corrV0 = middle
    ? snapGrid(innerFace) - middleCorridorWidth(program)
    : Math.max(frame.V0 + 2 * S, Math.min(frame.V1 - 2 * S - corrW, snapGrid(innerFace)));
  const corrV1 = middle ? snapGrid(innerFace) : corrV0 + corrW;

  const freeCache = new Map<string, number>();
  const freeArea = (u0: number, u1: number, v0: number, v1: number) => {
    if (u1 - u0 <= EPS || v1 - v0 <= EPS) return 0;
    const key = `${u0.toFixed(4)},${u1.toFixed(4)},${v0.toFixed(4)},${v1.toFixed(4)}`;
    let a = freeCache.get(key);
    if (a === undefined) {
      a = multiPolyArea(safeIntersection(unitSpace, [rectPoly(frame, u0, u1, v0, v1)]));
      freeCache.set(key, a);
    }
    return a;
  };

  return {
    freeArea,
    coreSpace: cores.map((c) => [toRing(c.points)]),
    frame,
    unitSpace,
    fixedCorridors,
    floorArea: multiPolyArea(unitSpace),
    coreBoxes,
    middle,
    corrV0,
    corrV1,
    full: makeProfile(unitSpace, frame, frame.V0, frame.V1),
    upper: makeProfile(unitSpace, frame, frame.V0, corrV0),
    lower: makeProfile(unitSpace, frame, corrV1, frame.V1),
    corr: makeProfile(unitSpace, frame, corrV0, corrV1),
  };
}

// ─── One randomized attempt at one floor ──────────────────────────────────────

function attemptFloor(
  geo: FloorGeometry,
  floorUnits: ComboUnit[],
  supportSet: Set<number>,
  seed: number,
  prevCutSets: Set<number>[],
): Attempt | null {
  const rng = mulberry32(seed);
  const { frame, coreBoxes, corrV0, corrV1, full, upper, lower } = geo;

  const queue = floorUnits.map(cloneUnit).sort(byAreaDesc);
  const origArea = new Map(queue.map((u) => [u.key, u.area]));
  const drafts: DraftUnit[] = [];
  const cuts: number[] = [];
  const minW = Math.ceil(MIN_UNIT_SPAN / S) * S;
  const legW = Math.ceil(MIN_UNIT_WIDTH / S) * S;

  if (queue.length === 0)
    return finishAttempt(geo, [], [], [], [], new Set(), prevCutSets, origArea);

  const firstCore = coreBoxes[0] ?? null;
  const lastCore = coreBoxes[coreBoxes.length - 1] ?? null;

  // 1 ── the two largest units take the ends, full depth (sides swap at random
  //      so identical unit lists can still produce mirrored floors)
  const first = queue.shift()!;
  const second = queue.length > 0 ? queue.shift()! : null;
  const flip = second !== null && rng() < 0.5;
  const leftUnit = flip && second ? second : first;
  const rightQueued = flip ? first : second;

  // The smallest apartment still to place decides what counts as a sliver.
  const minViable = queue.length > 0 ? Math.min(...queue.map((u) => u.min)) - 1 : Infinity;

  /** Area a leftover lower run would add to its absorbing neighbour. */
  const stubIfSliver = (lo2: number, hi2: number) => {
    const w = hi2 - lo2;
    if (w <= EPS) return 0;
    const cap = areaBetween(lower, lo2, hi2);
    // A middle corridor ends at the cores: the band in front of the stub joins the end unit too.
    const band = geo.middle ? areaBetween(geo.corr, lo2, hi2) : 0;
    return w < minW - EPS || cap < minViable ? cap + band : 0;
  };

  const leftHi = firstCore ? Math.floor(firstCore.uLo / S) * S : frame.U1 - minW;
  /** A gap beside a core narrower than a unit can hold no apartment — leave none or a full width. */
  const thinGap = (u: number, edge: number) => Math.abs(u - edge) > EPS && Math.abs(u - edge) < legW - EPS;
  let uA =
    pickSeam({
      // Counts the sliver stub the unit would inherit next to the first core.
      areaAt: (u) => areaBetween(full, frame.U0, u) + (firstCore ? stubIfSliver(u, leftHi) : 0),
      target: leftUnit.area,
      min: leftUnit.min,
      max: leftUnit.max,
      lo: frame.U0 + minW,
      hi: leftHi,
      supportSet,
      rng,
      forbid: firstCore ? (u) => thinGap(u, leftHi) : undefined,
    }) ?? frame.U0 + minW;
  const leftDraft: DraftUnit = {
    combo: leftUnit,
    rects: [{ u0: frame.U0, u1: uA, v0: frame.V0, v1: frame.V1 }],
    estArea: areaBetween(full, frame.U0, uA),
    section: 0,
    coreIds: firstCore ? [firstCore.id] : [],
    onEdge: true,
  };
  cuts.push(uA);
  drafts.push(leftDraft);

  let uB = frame.U1;
  let rightDraft: DraftUnit | null = null;
  if (rightQueued) {
    const rightUnit = rightQueued;
    const rightLo = lastCore ? Math.ceil(lastCore.uHi / S) * S : frame.U0 + minW;
    uB =
      pickSeam({
        areaAt: (u) => areaBetween(full, u, frame.U1) + (lastCore ? stubIfSliver(rightLo, u) : 0),
        target: rightUnit.area,
        min: rightUnit.min,
        max: rightUnit.max,
        lo: Math.max(uA + minW, rightLo),
        hi: frame.U1 - minW,
        supportSet,
        rng,
        forbid: lastCore ? (u) => thinGap(u, rightLo) : undefined,
      }) ?? frame.U1 - minW;
    rightDraft = {
      combo: rightUnit,
      rects: [{ u0: uB, u1: frame.U1, v0: frame.V0, v1: frame.V1 }],
      estArea: areaBetween(full, uB, frame.U1),
      section: 0,
      coreIds: lastCore ? [lastCore.id] : [],
      onEdge: true,
    };
    cuts.push(uB);
    drafts.push(rightDraft);
  }
  if (uB - uA < 2 * S) {
    return finishAttempt(geo, drafts, [], [], cuts, supportSet, prevCutSets, origArea);
  }

  // 2 ── optionally drop the next-largest unit full-depth between two cores.
  //      Only a unit wide enough to stay compact over the whole depth may do
  //      this — a narrow full-depth slab is no apartment.
  const crossBlocks: { b0: number; b1: number; draft: DraftUnit }[] = [];
  const fullDepth = frame.V1 - frame.V0;
  const crossCandidate = queue[0];
  const crossWideEnough =
    crossCandidate !== undefined && crossCandidate.area / fullDepth >= fullDepth / MAX_ASPECT - EPS;
  // A middle corridor runs unbroken between the cores: no unit crosses it there.
  if (!geo.middle && coreBoxes.length >= 2 && queue.length > 2 && crossWideEnough && rng() < 0.6) {
    const gaps: { g0: number; g1: number; cores: [CoreBox, CoreBox] }[] = [];
    for (let i = 0; i + 1 < coreBoxes.length; i++) {
      const g0 = Math.max(uA, Math.ceil(coreBoxes[i].uHi / S) * S);
      const g1 = Math.min(uB, Math.floor(coreBoxes[i + 1].uLo / S) * S);
      if (g1 - g0 >= minW) gaps.push({ g0, g1, cores: [coreBoxes[i], coreBoxes[i + 1]] });
    }
    if (gaps.length > 0) {
      const gap = gaps[Math.floor(rng() * gaps.length)];
      const unit = queue[0];
      const depth = areaBetween(full, gap.g0, gap.g1) / Math.max(S, gap.g1 - gap.g0);
      // Slide the block across the gap: the width flexes with the slivers it
      // would inherit, edges on support columns win, center breaks ties.
      let bestPick: { c0: number; c1: number; total: number } | null = null;
      let bestCost = Infinity;
      for (let c0 = gap.g0; c0 <= gap.g1 - minW + EPS; c0 += S) {
        if (thinGap(c0, gap.g0)) continue;
        const stubL = stubIfSliver(gap.g0, c0);
        let w = Math.max(minW, snapGrid((unit.area - stubL) / Math.max(1, depth)));
        if (c0 + w > gap.g1 + EPS) w = gap.g1 - c0;
        const c1 = c0 + w;
        if (thinGap(c1, gap.g1)) continue;
        const stubR = stubIfSliver(c1, gap.g1);
        const total = areaBetween(full, c0, c1) + stubL + stubR;
        let cost = Math.abs(total - unit.area);
        if (total < unit.min - 0.5) cost += 40 + 3 * (unit.min - total);
        if (total > unit.max + 0.5) cost += 40 + 3 * (total - unit.max);
        if (supportSet.has(gridKey(c0))) cost -= ALIGN_BONUS;
        if (supportSet.has(gridKey(c1))) cost -= ALIGN_BONUS;
        cost += 0.05 * Math.abs(c0 + w / 2 - (gap.g0 + gap.g1) / 2) + rng() * 0.5;
        if (cost < bestCost) {
          bestCost = cost;
          bestPick = { c0, c1, total };
        }
      }
      if (bestPick && bestPick.total >= unit.min - 1 && bestPick.total <= unit.max + 1) {
        queue.shift();
        const draft: DraftUnit = {
          combo: unit,
          rects: [{ u0: bestPick.c0, u1: bestPick.c1, v0: frame.V0, v1: frame.V1 }],
          estArea: areaBetween(full, bestPick.c0, bestPick.c1),
          section: 0,
          coreIds: [gap.cores[0].id, gap.cores[1].id],
          onEdge: false,
        };
        cuts.push(bestPick.c0, bestPick.c1);
        crossBlocks.push({ b0: bestPick.c0, b1: bestPick.c1, draft });
        drafts.push(draft);
      }
    }
  }

  // 3 ── sections between full-depth blocks
  const sections: [number, number][] = [];
  {
    let start = uA;
    for (const { b0, b1 } of crossBlocks.sort((a, b) => a.b0 - b.b0)) {
      if (b0 - start >= S) sections.push([start, b0]);
      start = Math.max(start, b1);
    }
    if (uB - start >= S) sections.push([start, uB]);
  }

  const regions: Region[] = [];
  const corridorHoles: [number, number][] = [];

  /** A lower run too small for any apartment joins a neighbouring unit as a stub. */
  function absorbRun(r0: number, r1: number, si: number) {
    const a = areaBetween(lower, r0, r1);
    if (a <= EPS) return;
    const stub: URect = { u0: r0, u1: r1, v0: corrV1, v1: frame.V1 };
    // Prefer the full-depth neighbour the run touches: end unit or cross unit.
    const touching = (d: DraftUnit) =>
      d.rects.some((r) => Math.abs(r.u1 - r0) < S / 2 + EPS || Math.abs(r.u0 - r1) < S / 2 + EPS);
    const host =
      (rightDraft && touching(rightDraft) ? rightDraft : null) ??
      (touching(leftDraft) ? leftDraft : null) ??
      crossBlocks.map((c) => c.draft).find(touching) ??
      null;
    if (host) {
      host.rects.push(stub);
      host.estArea += a;
      return;
    }
    // Interior sliver between two cores: the upper unit above it will wrap
    // down across the corridor (T-shape). Recorded on the region; resolved
    // after the upper band is cut. A middle corridor is not wrapped through:
    // the sliver is left to the final sweep.
    const upperRegion = regions.find((r) => r.isUpper && r.section === si);
    if (upperRegion && !geo.middle) {
      pendingWraps.push({ r0, r1, section: si });
    }
  }

  const pendingWraps: { r0: number; r1: number; section: number }[] = [];

  sections.forEach(([s0, s1], si) => {
    const sectionCores = coreBoxes.filter((c) => c.uHi > s0 + EPS && c.uLo < s1 - EPS);
    regions.push({
      r0: s0,
      r1: s1,
      v0: frame.V0,
      v1: corrV0,
      profile: upper,
      capacity: areaBetween(upper, s0, s1),
      units: [],
      coreIds: sectionCores.map((c) => c.id),
      section: si,
      isUpper: true,
    });
    // Lower runs: spans between cores (and section ends) below the corridor.
    let runStart = s0;
    const stops = [...sectionCores.map((c) => [c.uLo, c.uHi] as [number, number]), [s1, s1] as [number, number]];
    for (const [cLo, cHi] of stops) {
      const r0 = Math.ceil(runStart / S - EPS) * S;
      const r1 = Math.floor(Math.min(cLo, s1) / S + EPS) * S;
      if (r1 - r0 > EPS) {
        const cap = areaBetween(lower, r0, r1);
        if (r1 - r0 >= minW && cap >= minViable) {
          const flanking = coreBoxes.filter(
            (c) => Math.abs(c.uHi - r0) < S + EPS || Math.abs(c.uLo - r1) < S + EPS,
          );
          regions.push({
            r0,
            r1,
            v0: corrV1,
            v1: frame.V1,
            profile: lower,
            capacity: cap,
            units: [],
            coreIds: flanking.map((c) => c.id),
            section: si,
            isUpper: false,
          });
        } else {
          absorbRun(r0, r1, si);
        }
      }
      runStart = Math.max(runStart, cHi);
    }
  });

  if (regions.length === 0 && queue.length > 0) return null;

  // What the mix wanted and what the middle actually offers rarely agree —
  // re-true the remaining targets against the real capacity before dealing.
  const totalCap = regions.reduce((s, r) => s + r.capacity, 0);
  if (queue.length > 0 && totalCap > 0) trueUpUnits(queue, totalCap);

  // 4 ── deal the remaining units into regions, watching capacity
  for (const unit of queue) {
    let best: Region | null = null;
    let bestCost = Infinity;
    for (const r of regions) {
      const assigned = r.units.reduce((s, u) => s + u.area, 0);
      const projected = (assigned + unit.area) / Math.max(1, r.capacity);
      // Overfilling beyond ~1.2 is painful; a region too small for the unit at
      // its minimum is nearly forbidden.
      let cost = projected;
      if (projected > 1.2) cost += (projected - 1.2) * 6;
      if (r.capacity < unit.min - 1) cost += 10;
      cost += rng() * 0.15;
      if (cost < bestCost) {
        bestCost = cost;
        best = r;
      }
    }
    if (!best) return null;
    best.units.push(unit);
  }

  // Relief sweep: a region is stressed when its units' min/max bounds cannot
  // meet its capacity (one small unit alone in a wide run, three units crammed
  // where two fit). Move units between regions while that total drops.
  const stressOf = (r: Region, extra?: ComboUnit, without?: ComboUnit) => {
    let minSum = 0;
    let maxSum = 0;
    for (const u of r.units) {
      if (u === without) continue;
      minSum += u.min;
      maxSum += u.max;
    }
    if (extra) {
      minSum += extra.min;
      maxSum += extra.max;
    }
    if (r.capacity < minSum) return minSum - r.capacity;
    if (r.capacity > maxSum) return r.capacity - maxSum;
    return 0;
  };
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const from of regions) {
      for (const u of [...from.units]) {
        for (const to of regions) {
          if (to === from) continue;
          const cur = stressOf(from) + stressOf(to);
          const next = stressOf(from, undefined, u) + stressOf(to, u);
          if (next < cur - 0.5) {
            from.units.splice(from.units.indexOf(u), 1);
            to.units.push(u);
            moved = true;
            break;
          }
        }
      }
    }
    if (!moved) break;
  }

  // A viable region left empty is a hole in the plan — steal it a unit.
  for (const r of regions) {
    if (r.units.length > 0 || r.capacity < minViable) continue;
    let donor: Region | null = null;
    let pick: ComboUnit | null = null;
    let bestFit = Infinity;
    for (const d of regions) {
      if (d.units.length < 2) continue;
      for (const u of d.units) {
        const fit = Math.abs(u.area - r.capacity) + (u.min - 1 > r.capacity ? 30 : 0);
        if (fit < bestFit) {
          bestFit = fit;
          donor = d;
          pick = u;
        }
      }
    }
    if (donor && pick) {
      donor.units.splice(donor.units.indexOf(pick), 1);
      r.units.push(pick);
    }
  }

  // 5 ── cut every region left→right, seams pulled onto support columns
  const corridorSpans: [number, number][] = sections.map(([s0, s1]) => [s0, s1]);
  const upperDrafts: { draft: DraftUnit; section: number }[] = [];

  for (const region of regions) {
    if (region.units.length === 0) continue;
    // Big units at the run's ends, small in the middle, with a seeded twist.
    const ordered = [...region.units].sort(byAreaDesc);
    const arranged: ComboUnit[] = [];
    ordered.forEach((u, i) => (i % 2 === 0 ? arranged.push(u) : arranged.unshift(u)));
    if (rng() < 0.5) arranged.reverse();
    trueUpUnits(arranged, region.capacity);

    // One-row-deep units are single aspect: the 6-grid part width is their minimum.
    const rowW = region.v1 - region.v0 >= frame.V1 - frame.V0 - EPS ? minW : legW;
    // As in attemptPrescribed: one-sided units keep the facade width of their rooms.
    const oneSided = rowW === legW;
    const frontW = (x: ComboUnit) => (oneSided ? Math.max(rowW, minFrontWidth(x.name, Math.round((region.v1 - region.v0) / S))) : rowW);
    let cursor = region.r0;
    for (let i = 0; i < arranged.length; i++) {
      const unit = arranged[i];
      const isLast = i === arranged.length - 1;
      let cut = region.r1;
      if (!isLast) {
        const rest = arranged.slice(i + 1);
        const wide = rest.reduce((s, x) => s + frontW(x), 0);
        const remainingMin = region.r1 - wide >= cursor + frontW(unit) - EPS ? wide : rest.length * rowW;
        cut =
          pickSeam({
            areaAt: (u) => areaBetween(region.profile, cursor, u),
            target: unit.area,
            min: unit.min,
            max: unit.max,
            lo: cursor + rowW,
            hi: region.r1 - remainingMin,
            supportSet,
            rng,
            facade: (u) => frontageShortfall(unit.name, rectsFrontage([{ u0: cursor, u1: u, v0: region.v0, v1: region.v1 }], frame)),
          }) ?? Math.min(region.r1 - remainingMin, cursor + rowW);
        cuts.push(cut);
      }
      const draft: DraftUnit = {
        combo: unit,
        rects: [{ u0: cursor, u1: cut, v0: region.v0, v1: region.v1 }],
        estArea: areaBetween(region.profile, cursor, cut),
        section: region.section,
        coreIds: region.coreIds,
        onEdge: false,
      };
      drafts.push(draft);
      if (region.isUpper) upperDrafts.push({ draft, section: region.section });
      cursor = cut;
    }
  }

  // 6 ── resolve T-wraps: interior slivers drop from the unit above, through
  //      the corridor, down to the facade
  for (const wrap of pendingWraps) {
    const mid = (wrap.r0 + wrap.r1) / 2;
    const host =
      upperDrafts.find(
        (d) => d.section === wrap.section && d.draft.rects[0].u0 <= mid && mid <= d.draft.rects[0].u1,
      )?.draft ??
      (rightDraft && Math.abs(rightDraft.rects[0].u0 - wrap.r1) < 2 * S ? rightDraft : leftDraft);
    host.rects.push({ u0: wrap.r0, u1: wrap.r1, v0: corrV0, v1: corrV1 });
    host.rects.push({ u0: wrap.r0, u1: wrap.r1, v0: corrV1, v1: frame.V1 });
    host.estArea += (wrap.r1 - wrap.r0) * (corrV1 - corrV0) + areaBetween(lower, wrap.r0, wrap.r1);
    corridorHoles.push([wrap.r0, wrap.r1]);
  }

  // 7 ── keep only the corridor that access needs; the rest joins the units
  pruneCorridor(geo, drafts, corridorSpans, corridorHoles, origArea);

  return finishAttempt(geo, drafts, corridorSpans, corridorHoles, cuts, supportSet, prevCutSets, origArea);
}

// ─── Prescribed attempt: follow a given grouping and order ────────────────────

/**
 * Place a floor exactly as a recipe says. `groups` holds one row per core,
 * left → right; each row lists the units in the order they take around the
 * core, read as a loop: the fragment's outer end first (full depth at a floor
 * edge), then the facade-side run left of the core outward, the corridor-side
 * band left → right, and the facade-side run right of the core coming back —
 * the same walk the fragment engine makes. Seams are still chosen by area and
 * pulled onto support columns; no randomness, so the same recipe always
 * yields the same plan.
 */
function attemptPrescribed(geo: FloorGeometry, groups: ComboUnit[][], supportSet: Set<number>): Attempt | null {
  const { frame, coreBoxes, corrV0, corrV1, full, upper, lower } = geo;
  const rng = mulberry32(7);
  const rows = groups.map((g) => g.map(cloneUnit));
  const all = rows.flat();
  if (all.length === 0) return finishAttempt(geo, [], [], [], [], supportSet, [], new Map());
  const origArea = new Map(all.map((u) => [u.key, u.area]));
  const minW = Math.ceil(MIN_UNIT_SPAN / S) * S;
  const legW = Math.ceil(MIN_UNIT_WIDTH / S) * S;
  const minViable = Math.min(...all.map((u) => u.min)) - 1;
  const thinGap = (u: number, edge: number) => Math.abs(u - edge) > EPS && Math.abs(u - edge) < legW - EPS;

  const drafts: DraftUnit[] = [];
  const cuts: number[] = [];
  const corridorHoles: [number, number][] = [];

  // 1 ── fragment splits between neighbouring cores, placed so each fragment's
  //      usable area matches what its row of units asks for
  const totalArea = areaBetween(full, frame.U0, frame.U1);
  const demands = rows.map((r) => r.reduce((s, u) => s + u.area, 0));
  const totalDemand = demands.reduce((s, d) => s + d, 0);
  const splits: number[] = [frame.U0];
  let cum = 0;
  for (let i = 0; i + 1 < coreBoxes.length; i++) {
    cum += demands[i];
    const target = totalDemand > EPS ? (totalArea * cum) / totalDemand : areaBetween(full, frame.U0, (coreBoxes[i].uHi + coreBoxes[i + 1].uLo) / 2);
    const gLo = Math.ceil(coreBoxes[i].uHi / S - EPS);
    const gHi = Math.floor(coreBoxes[i + 1].uLo / S + EPS);
    let best = gLo * S;
    let bestErr = Infinity;
    for (let g = gLo; g <= gHi; g++) {
      // The runs the split leaves beside each core must be empty or a unit wide.
      if (thinGap(g * S, gLo * S) || thinGap(g * S, gHi * S)) continue;
      const err = Math.abs(areaBetween(full, frame.U0, g * S) - target);
      if (err < bestErr) {
        bestErr = err;
        best = g * S;
      }
    }
    splits.push(Math.max(best, splits[splits.length - 1] + S));
  }
  splits.push(frame.U1);

  // Under a middle corridor the far band may change fragment elsewhere than
  // the core side does: anywhere from the one core's far flank to the
  // other's. The split between two cores alone can leave a fragment more (or
  // less) floor than its units can take, e.g. an end unit alone in its
  // fragment above its type's maximum. Where it does, the far split follows
  // the demand instead; elsewhere it stays with the split.
  const farSplits = [...splits];
  if (geo.middle) {
    const cLo = coreBoxes[0].uLo;
    const cHi = coreBoxes[coreBoxes.length - 1].uHi;
    const span = (p: BandProfile, a: number, b: number) => (b > a + EPS ? areaBetween(p, a, b) : 0);
    /** Floor of fragment i with the far band [f0, f1]: both bands, and the corridor band beyond the cores (the end units take it). */
    const fragArea = (i: number, f0: number, f1: number) =>
      span(upper, f0, f1) +
      span(lower, splits[i], splits[i + 1]) +
      span(geo.corr, splits[i], Math.min(splits[i + 1], cLo)) +
      span(geo.corr, Math.max(splits[i], cHi), splits[i + 1]);
    const misfit = (i: number, area: number) => {
      const lo = rows[i].reduce((s, u) => s + u.min, 0);
      const hi = rows[i].reduce((s, u) => s + u.max, 0);
      return Math.max(0, lo - area, area - hi);
    };
    const scale = coreBoxes.reduce((s, _c, i) => s + fragArea(i, splits[i], splits[i + 1]), 0) / Math.max(EPS, totalDemand);
    for (let i = 0; i + 1 < coreBoxes.length; i++) {
      if (rows[i].length === 0 || rows[i + 1].length === 0) continue;
      const last = i + 2 === coreBoxes.length;
      const cost = (f: number) =>
        misfit(i, fragArea(i, farSplits[i], f)) + (last ? misfit(i + 1, fragArea(i + 1, f, frame.U1)) : 0);
      if (cost(splits[i + 1]) <= EPS) continue;
      const gLo = Math.max(Math.ceil(coreBoxes[i].uLo / S - EPS), Math.round(farSplits[i] / S) + 1);
      const gHi = Math.floor(coreBoxes[i + 1].uHi / S + EPS);
      let bestErr = Infinity;
      for (let g = gLo; g <= gHi; g++) {
        // No strip of far band narrower than a room left over a core's far flank.
        if (thinGap(g * S, Math.ceil(coreBoxes[i].uLo / S - EPS) * S) || thinGap(g * S, Math.floor(coreBoxes[i + 1].uHi / S + EPS) * S)) continue;
        const err = 1000 * cost(g * S) + Math.abs(fragArea(i, farSplits[i], g * S) - demands[i] * scale);
        if (err < bestErr) {
          bestErr = err;
          farSplits[i + 1] = g * S;
        }
      }
    }
  }

  const lastFrag = coreBoxes.length - 1;
  const endDrafts: DraftUnit[] = [];
  type Pending = { r0: number; r1: number; fragment: number };
  const pendingLower: Pending[] = [];
  const pendingUpper: Pending[] = [];
  const upperDrafts: DraftUnit[] = [];

  const cutRegion = (
    units: ComboUnit[],
    r0: number,
    r1: number,
    v0: number,
    v1: number,
    profile: BandProfile,
    coreId: string,
    fragment: number,
    isUpper: boolean,
  ) => {
    if (units.length === 0) return;
    // Units the run cannot hold at the minimum width are left out (the
    // smallest first) — a sliver is worse than a missing unit, and the
    // ranking drops such recipes anyway.
    // One-row-deep units are single aspect: the 6-grid part width is their minimum.
    const rowW = v1 - v0 >= frame.V1 - frame.V0 - EPS ? minW : legW;
    const fit = Math.max(0, Math.floor((r1 - r0) / rowW + EPS));
    let placedUnits = units;
    if (units.length > fit) {
      const keep = new Set([...units].sort((x, y) => y.area - x.area).slice(0, fit));
      placedUnits = units.filter((u) => keep.has(u));
    }
    if (placedUnits.length === 0) return;
    trueUpUnits(placedUnits, areaBetween(profile, r0, r1));
    // A one-sided unit needs the facade width of its rooms (frontage.ts):
    // the units still to come keep that much of the run when it allows.
    const oneSided = v1 - v0 < frame.V1 - frame.V0 - EPS;
    const frontW = (x: ComboUnit) => (oneSided ? Math.max(rowW, minFrontWidth(x.name, Math.round((v1 - v0) / S))) : rowW);
    let cursor = r0;
    for (let i = 0; i < placedUnits.length; i++) {
      const unit = placedUnits[i];
      const isLast = i === placedUnits.length - 1;
      let cut = r1;
      if (!isLast) {
        const rest = placedUnits.slice(i + 1);
        const wide = rest.reduce((s, x) => s + frontW(x), 0);
        const remainingMin = r1 - wide >= cursor + frontW(unit) - EPS ? wide : rest.length * rowW;
        cut =
          pickSeam({
            areaAt: (u) => areaBetween(profile, cursor, u),
            target: unit.area,
            min: unit.min,
            max: unit.max,
            lo: cursor + rowW,
            hi: r1 - remainingMin,
            supportSet,
            rng,
            facade: (u) => frontageShortfall(unit.name, rectsFrontage([{ u0: cursor, u1: u, v0, v1 }], frame)),
            profile,
          }) ?? Math.min(r1 - remainingMin, cursor + rowW);
        cut = Math.min(r1, Math.max(cut, cursor + S));
        cuts.push(cut);
      }
      const draft: DraftUnit = {
        combo: unit,
        rects: [{ u0: cursor, u1: cut, v0, v1 }],
        estArea: areaBetween(profile, cursor, cut),
        section: fragment,
        coreIds: [coreId],
        onEdge: false,
      };
      drafts.push(draft);
      if (isUpper) upperDrafts.push(draft);
      cursor = cut;
    }
  };

  /**
   * Seam for an end unit's deep-band extension: null when the unit already
   * has `enough`, or when no seam between `lo` and `hi` is available.
   * `areaAt(u)` is the extension's area up to seam u.
   */
  const extendEnd = (
    unit: ComboUnit,
    have: number,
    areaAt: (u: number) => number,
    lo: number,
    hi: number,
    enough: number,
  ): number | null => {
    if (have >= enough - EPS || hi - lo < -EPS) return null;
    const need = unit.area - have;
    return pickSeam({
      areaAt,
      target: need,
      min: Math.max(0, unit.min - have),
      max: Math.max(0, unit.max - have),
      lo,
      hi,
      supportSet,
      rng,
      profile: upper,
    });
  };

  /**
   * Deep-band room an end unit's extension leaves for the rest of its row:
   * their minimum widths, and enough area for the smallest of them. A
   * leftover below every minimum fits no apartment and would be handed out
   * as excess; one grid step borrowed back from the end unit makes it a real
   * one. Returns how far from `edge` the extension must stop.
   */
  const restReserve = (rest: ComboUnit[], edge: number, dir: 1 | -1, limit: number): number => {
    let reserve = rest.length * minW;
    if (rest.length === 0) return reserve;
    const need = Math.min(...rest.map((u) => u.min));
    const bandArea = (r: number) => (dir === 1 ? areaBetween(upper, edge, edge + r) : areaBetween(upper, edge - r, edge));
    while (reserve + S <= limit + EPS && bandArea(reserve) < need - EPS) reserve += S;
    return reserve;
  };

  // 2 ── walk every fragment's loop
  let uA = frame.U0;
  let uB = frame.U1;
  for (let i = 0; i < coreBoxes.length; i++) {
    const core = coreBoxes[i];
    const seq = rows[i];
    const fragStart = splits[i];
    const fragEnd = splits[i + 1];
    if (seq.length === 0) continue;

    let lo = fragStart;
    let hi = fragEnd;
    /** Deep-band region bounds — an end unit that wraps under its core claims part of the band. */
    let upLo = farSplits[i];
    let upHi = farSplits[i + 1];
    /** Where the fragment's far band ends (its own split, or the far split of a middle corridor). */
    const farEnd = upHi;
    let middle = [...seq];

    // Outer ends: full-depth units at the floor edges.
    if (i === 0 && middle.length > 0) {
      const unit = middle.shift()!;
      const edge = Math.floor(core.uLo / S) * S;
      if (middle.length === 0 && i === lastFrag) {
        // Whole building is one unit.
        uA = frame.U1;
      } else if (middle.length === 0 && i !== lastFrag) {
        // Alone in its fragment it takes all of it; a middle corridor's lobby
        // in front of the core stays: the unit stops at the core's flank and
        // takes the far band beyond it (below).
        uA = geo.middle ? edge : fragEnd;
      } else {
        uA =
          pickSeam({
            areaAt: (u) => areaBetween(full, frame.U0, u),
            target: unit.area,
            min: unit.min,
            max: unit.max,
            lo: frame.U0 + minW,
            hi: Math.min(edge, hi - minW),
            supportSet,
            rng,
            forbid: (u) => thinGap(u, edge),
            profile: full,
          }) ?? Math.min(edge, frame.U0 + minW);
        cuts.push(uA);
      }
      const d: DraftUnit = {
        combo: unit,
        rects: [{ u0: frame.U0, u1: uA, v0: frame.V0, v1: frame.V1 }],
        estArea: areaBetween(full, frame.U0, uA),
        section: i,
        coreIds: [core.id],
        onEdge: true,
      };
      drafts.push(d);
      endDrafts.push(d);
      lo = uA;
      upLo = uA;
      // The core flank caps the end unit. When that leaves it clearly short
      // of its target, it continues along the deep band under the core — an
      // L-shape, as the strips engine's wrap does — leaving the rest of the
      // row its minimum widths there, and room enough for one of them.
      const reserve = restReserve(middle, farEnd, -1, farEnd - (uA + legW));
      const alone = geo.middle && middle.length === 0 && i !== lastFrag;
      const ext = alone
        ? farEnd > uA + EPS ? farEnd : null
        : extendEnd(unit, d.estArea, (u) => areaBetween(upper, uA, u), uA + legW, farEnd - reserve, unit.area * 0.92);
      if (ext !== null) {
        d.rects.push({ u0: uA, u1: ext, v0: frame.V0, v1: corrV0 });
        d.estArea += areaBetween(upper, uA, ext);
        cuts.push(ext);
        upLo = ext;
      }
    }
    if (i === lastFrag && middle.length > 0) {
      const unit = middle.pop()!;
      const edge = Math.ceil(core.uHi / S) * S;
      if (middle.length === 0 && i !== 0) {
        uB = geo.middle ? edge : fragStart;
      } else {
        uB =
          pickSeam({
            areaAt: (u) => areaBetween(full, u, frame.U1),
            target: unit.area,
            min: unit.min,
            max: unit.max,
            lo: Math.max(edge, lo + (middle.length > 0 ? minW : 0)),
            hi: frame.U1 - minW,
            supportSet,
            rng,
            forbid: (u) => thinGap(u, edge),
            profile: full,
          }) ?? Math.max(edge, frame.U1 - minW);
        cuts.push(uB);
      }
      const d: DraftUnit = {
        combo: unit,
        rects: [{ u0: uB, u1: frame.U1, v0: frame.V0, v1: frame.V1 }],
        estArea: areaBetween(full, uB, frame.U1),
        section: i,
        coreIds: [core.id],
        onEdge: true,
      };
      drafts.push(d);
      endDrafts.push(d);
      hi = uB;
      upHi = uB;
      const restLo = geo.middle ? upLo : Math.max(lo, upLo);
      const reserve = restReserve(middle, restLo, 1, uB - legW - restLo);
      const alone = geo.middle && middle.length === 0 && i !== 0;
      const ext = alone
        ? uB > upLo + EPS ? upLo : null
        : extendEnd(unit, d.estArea, (u) => areaBetween(upper, u, uB), restLo + reserve, uB - legW, unit.area * 0.92);
      if (ext !== null) {
        d.rects.push({ u0: ext, u1: uB, v0: frame.V0, v1: corrV0 });
        d.estArea += areaBetween(upper, ext, uB);
        cuts.push(ext);
        upHi = ext;
      }
    }
    if (middle.length === 0) continue;

    // Loop regions inside the fragment: facade-side run left of the core
    // (walked outward from the core), corridor-side band, facade-side run
    // right of the core (walked back toward the core).
    const llR: [number, number] = [Math.ceil(lo / S - EPS) * S, Math.floor(Math.min(core.uLo, hi) / S + EPS) * S];
    const lrR: [number, number] = [Math.ceil(Math.max(core.uHi, lo) / S - EPS) * S, Math.floor(hi / S + EPS) * S];
    const capLL = llR[1] - llR[0] >= minW - EPS ? areaBetween(lower, llR[0], llR[1]) : 0;
    const upR: [number, number] = geo.middle ? [upLo, upHi] : [Math.max(lo, upLo), Math.min(hi, upHi)];
    const capUP = areaBetween(upper, upR[0], upR[1]);
    const capLR = lrR[1] - lrR[0] >= minW - EPS ? areaBetween(lower, lrR[0], lrR[1]) : 0;
    const viableLL = capLL >= minViable;
    const viableLR = capLR >= minViable;

    // Split the ordered middle into consecutive chunks (LL | UP | LR) that
    // best match the three capacities; the band always gets a unit.
    let bestSplit: [number, number] = [0, middle.length];
    let bestErr = Infinity;
    const areaOf = (arr: ComboUnit[]) => arr.reduce((s, u) => s + u.area, 0);
    for (let k1 = 0; k1 <= middle.length; k1++) {
      if (k1 > 0 && !viableLL) continue;
      for (let k2 = k1; k2 <= middle.length; k2++) {
        if (k2 < middle.length && !viableLR) continue;
        if (k2 === k1 && capUP > minViable) continue; // band must not stay empty
        const err =
          Math.abs(areaOf(middle.slice(0, k1)) - capLL) +
          Math.abs(areaOf(middle.slice(k1, k2)) - capUP) +
          Math.abs(areaOf(middle.slice(k2)) - capLR);
        if (err < bestErr) {
          bestErr = err;
          bestSplit = [k1, k2];
        }
      }
    }
    const [k1, k2] = bestSplit;
    // Walked outward from the core → spatially right-to-left.
    const llUnits = middle.slice(0, k1).reverse();
    const upUnits = middle.slice(k1, k2);
    // Walked back toward the core from the fragment end → spatially right-to-left.
    const lrUnits = middle.slice(k2).reverse();

    // A run that ends up with no unit — none dealt to it, or none fits its
    // width — is left for a neighbour to take over below; never a hole.
    const placeRun = (units: ComboUnit[], r: [number, number], isUpper: boolean) => {
      const before = drafts.length;
      if (isUpper) cutRegion(units, r[0], r[1], frame.V0, corrV0, upper, core.id, i, true);
      else cutRegion(units, r[0], r[1], corrV1, frame.V1, lower, core.id, i, false);
      if (drafts.length === before && r[1] - r[0] > EPS) (isUpper ? pendingUpper : pendingLower).push({ r0: r[0], r1: r[1], fragment: i });
    };
    placeRun(llUnits, llR, false);
    placeRun(upUnits, upR, true);
    placeRun(lrUnits, lrR, false);
  }

  // 3 ── facade-side runs nobody took join a neighbour. First choice: the
  //      facade-side unit next to them, which simply grows wider; then a
  //      full-depth end unit they touch; last, the band unit above them
  //      (T-shape through the corridor) — never for a run narrower than a unit.
  /**
   * A unit really borders the run [r0, r1] between v = a and b: one of its
   * rects ends at the run's side and holds floor there (not a core it was
   * clipped by) for at least a door's width.
   */
  const touchesRun = (d: DraftUnit, r0: number, r1: number, a: number, b: number) => {
    const need = Math.min(DOOR, b - a);
    return d.rects.some(
      (r) =>
        (Math.abs(r.u1 - r0) < S / 2 + EPS && edgeHeld(geo, r, r.u1, a, b) >= need - AREA_EPS) ||
        (Math.abs(r.u0 - r1) < S / 2 + EPS && edgeHeld(geo, r, r.u0, a, b) >= need - AREA_EPS),
    );
  };
  const target = (d: DraftUnit) => origArea.get(d.combo.key) ?? d.combo.area;
  /** Cost of handing `a` m² to a unit: overshooting its maximum is dear, then distance from its target. */
  const absorbCost = (d: DraftUnit, a: number) =>
    3 * Math.max(0, d.estArea + a - d.combo.max) + Math.abs(d.estArea + a - target(d));

  /**
   * The units that can reach a core: by a lobby door, or along corridor
   * cells connected to a core flank. A wrap through the corridor must not
   * shrink this set — it would cut a neighbour off from its stair.
   */
  const served = (): Set<DraftUnit> => {
    const g0 = Math.round(uA / S);
    const g1 = Math.round(uB / S);
    const open = (g: number) => {
      const u0 = g * S;
      const u1 = u0 + S;
      if (g < g0 || g >= g1) return false;
      if (coreBoxes.some((c) => c.uLo <= u0 + EPS && c.uHi >= u1 - EPS)) return false;
      if (corridorHoles.some(([h0, h1]) => h0 <= u0 + EPS && h1 >= u1 - EPS)) return false;
      return areaBetween(geo.corr, u0, u1) >= S * (corrV1 - corrV0) * 0.5;
    };
    const reached = new Set<number>();
    for (const c of coreBoxes)
      for (const [start, step] of [[Math.round(c.uHi / S), 1], [Math.round(c.uLo / S) - 1, -1]] as const)
        for (let g = start; open(g) && !reached.has(g); g += step) reached.add(g);
    return new Set(
      drafts.filter(
        (d) => directDoor(geo, d) !== null || [...reached].some((g) => cellContact(geo, d, g * S, g * S + S) !== null),
      ),
    );
  };
  /** Apply a wrap through the corridor; undo it when it cuts any unit off. */
  const tryWrap = (host: DraftUnit, n0: number, n1: number, leg: URect, legArea: number): boolean => {
    const before = served();
    const nRects = host.rects.length;
    host.rects.push({ u0: n0, u1: n1, v0: corrV0, v1: corrV1 }, leg);
    corridorHoles.push([n0, n1]);
    const after = served();
    if ([...before].every((d) => after.has(d))) {
      host.estArea += geo.freeArea(n0, n1, corrV0, corrV1) + legArea;
      return true;
    }
    host.rects.length = nRects;
    corridorHoles.pop();
    return false;
  };

  for (const p of pendingLower) {
    const a = areaBetween(lower, p.r0, p.r1);
    if (a <= EPS) continue;
    const touching = (d: DraftUnit) => touchesRun(d, p.r0, p.r1, corrV1, frame.V1);
    const sideRect = drafts
      .filter((d) => !endDrafts.includes(d))
      .flatMap((d) => d.rects.map((r) => ({ d, r })))
      .find(
        ({ r }) =>
          Math.abs(r.v0 - corrV1) < EPS &&
          Math.abs(r.v1 - frame.V1) < EPS &&
          (Math.abs(r.u1 - p.r0) < EPS || Math.abs(r.u0 - p.r1) < EPS),
      );
    if (sideRect) {
      sideRect.r.u0 = Math.min(sideRect.r.u0, p.r0);
      sideRect.r.u1 = Math.max(sideRect.r.u1, p.r1);
      sideRect.d.estArea += a;
      continue;
    }
    const endHost = endDrafts
      .filter(touching)
      .sort((x, y) => absorbCost(x, a) - absorbCost(y, a))[0];
    if (endHost) {
      endHost.rects.push({ u0: p.r0, u1: p.r1, v0: corrV1, v1: frame.V1 });
      endHost.estArea += a;
      continue;
    }
    // Last, the band unit above wraps down through the corridor. Only the
    // neck under its own band rect leaves the corridor, so the corridor in
    // front of its neighbours — their way to a core — stays open. A leg
    // thinner than a room is no room: such a run is left to the final sweep,
    // and so is every run under a middle corridor, which is never wrapped through.
    if (p.r1 - p.r0 < legW - EPS || geo.middle) continue;
    const mid = (p.r0 + p.r1) / 2;
    const above = upperDrafts.find((d) => d.rects[0].u0 <= mid + EPS && mid <= d.rects[0].u1 + EPS);
    if (above) {
      const n0 = Math.max(p.r0, above.rects[0].u0);
      const n1 = Math.min(p.r1, above.rects[0].u1);
      // Too narrow a neck, or one that cuts a neighbour off: left for the final sweep.
      if (n1 - n0 < DOOR - EPS) continue;
      tryWrap(above, n0, n1, { u0: p.r0, u1: p.r1, v0: corrV1, v1: frame.V1 }, a);
    }
  }

  // Facade-side band runs nobody took (too small for the unit dealt there,
  // or none dealt): a neighbour in the band grows into them — a band unit
  // simply grows wider, an end unit gains an L — else the unit below wraps
  // up through the corridor.
  for (const p of pendingUpper) {
    const a = areaBetween(upper, p.r0, p.r1);
    if (a <= EPS) continue;
    const hosts = drafts
      .filter((d) => touchesRun(d, p.r0, p.r1, frame.V0, corrV0))
      .sort((x, y) => absorbCost(x, a) - absorbCost(y, a));
    const host = hosts[0];
    if (host) {
      const bandRect = host.rects.find(
        (r) =>
          Math.abs(r.v0 - frame.V0) < EPS &&
          Math.abs(r.v1 - corrV0) < EPS &&
          (Math.abs(r.u1 - p.r0) < EPS || Math.abs(r.u0 - p.r1) < EPS),
      );
      if (bandRect) {
        bandRect.u0 = Math.min(bandRect.u0, p.r0);
        bandRect.u1 = Math.max(bandRect.u1, p.r1);
      } else {
        host.rects.push({ u0: p.r0, u1: p.r1, v0: frame.V0, v1: corrV0 });
      }
      host.estArea += a;
      continue;
    }
    if (p.r1 - p.r0 < legW - EPS || geo.middle) continue;
    const mid = (p.r0 + p.r1) / 2;
    const below = drafts.find((d) =>
      d.rects.some((r) => Math.abs(r.v0 - corrV1) < EPS && r.u0 <= mid + EPS && mid <= r.u1 + EPS),
    );
    const belowRect = below?.rects.find((r) => Math.abs(r.v0 - corrV1) < EPS && r.u0 <= mid + EPS && mid <= r.u1 + EPS);
    if (below && belowRect) {
      const n0 = Math.max(p.r0, belowRect.u0);
      const n1 = Math.min(p.r1, belowRect.u1);
      if (n1 - n0 < DOOR - EPS) continue;
      tryWrap(below, n0, n1, { u0: p.r0, u1: p.r1, v0: frame.V0, v1: corrV0 }, a);
    }
  }

  // 4 ── the corridor runs between the two end units; prune it to what access needs
  const corridorSpans: [number, number][] = uB - uA > EPS ? [[uA, uB]] : [];
  pruneCorridor(geo, drafts, corridorSpans, corridorHoles, origArea);

  return finishAttempt(geo, drafts, corridorSpans, corridorHoles, cuts, supportSet, [], origArea);
}

// ─── Corridor pruning ─────────────────────────────────────────────────────────

/** Shared edge a door straight from a core lobby needs: two grid cells (1.25 m). */
const DOOR = 2 * S;
/**
 * Shared edge a unit reached through the corridor needs: three grid cells
 * (1.875 m) — room for the door plus an entrance zone that furnishes well.
 */
const CORRIDOR_EDGE = 3 * S;
/** Drawn door leaf, m. */
const DOOR_LEAF = 1.0;
/**
 * A unit may swallow its own access stretch when it is at most this many grid
 * cells long — it then reaches the core flank itself instead of via a corridor.
 */
const MAX_GRAB_CELLS = 4;

type CorridorCell = { g: number; u0: number; u1: number; area: number; need: Set<number> };

/** A door leaf centred on a shared edge that runs along u, at height v. */
function doorAlongU(o0: number, o1: number, v: number, inward: "v+" | "v-"): Door {
  const half = Math.min(DOOR_LEAF, o1 - o0) / 2;
  const m = (o0 + o1) / 2;
  return { u0: m - half, u1: m + half, v0: v, v1: v, inward };
}

/** A door leaf centred on a shared edge that runs along v, at position u. */
function doorAlongV(u: number, o0: number, o1: number, inward: "u+" | "u-"): Door {
  const half = Math.min(DOOR_LEAF, o1 - o0) / 2;
  const m = (o0 + o1) / 2;
  return { u0: u, u1: u, v0: m - half, v1: m + half, inward };
}

/**
 * A door straight from a core lobby: the unit shares the core's inner face
 * for a door's width, or touches a core flank within the lobby zone (the
 * corridor band's depth measured from the inner face). Returns the door, or
 * null when the unit has no such contact.
 */
function directDoor(geo: FloorGeometry, d: DraftUnit): Door | null {
  const { coreBoxes, corrV1 } = geo;
  for (const c of coreBoxes) {
    const lobby = Math.min(DOOR, corrV1 - c.vTop);
    for (const r of d.rects) {
      // Inner face: the rect ends at it, or runs past it (a full-depth unit
      // wrapping the core) — either way the floor just below the face is the unit's.
      if (r.v0 < c.vTop - EPS && r.v1 >= c.vTop - EPS) {
        const o0 = Math.max(r.u0, c.uLo);
        const o1 = Math.min(r.u1, c.uHi);
        if (o1 - o0 >= DOOR - EPS && geo.freeArea(o0, o1, Math.max(r.v0, c.vTop - S), c.vTop) >= (o1 - o0) * Math.min(S, c.vTop - r.v0) - AREA_EPS)
          return doorAlongU(o0, o1, c.vTop, "v-");
      }
      // Flanks within the lobby zone: the rect reaches the flank from outside the core.
      const f0 = Math.max(r.v0, c.vTop);
      const f1 = Math.min(r.v1, corrV1);
      if (f1 - f0 >= lobby - EPS) {
        if (r.u0 <= c.uLo - S + EPS && r.u1 >= c.uLo - EPS && geo.freeArea(c.uLo - S, c.uLo, f0, f1) >= S * (f1 - f0) - AREA_EPS)
          return doorAlongV(c.uLo, f0, f1, "u-");
        if (r.u0 <= c.uHi + EPS && r.u1 >= c.uHi + S - EPS && geo.freeArea(c.uHi, c.uHi + S, f0, f1) >= S * (f1 - f0) - AREA_EPS)
          return doorAlongV(c.uHi, f0, f1, "u+");
      }
    }
  }
  return null;
}

/** How a corridor cell touches a unit: along its top/bottom edge, or at a full-depth side. */
type CellContact =
  | { kind: "above" | "below"; o0: number; o1: number }
  | { kind: "side"; u: number; inward: "u+" | "u-" };

function cellContact(geo: FloorGeometry, d: DraftUnit, u0: number, u1: number): CellContact | null {
  const { corrV0, corrV1 } = geo;
  const isFullDepth = (r: URect) => r.v0 <= corrV0 + EPS && r.v1 >= corrV1 - EPS;
  // An edge shared along the band beats a side touch — a unit that already
  // owns a stub under the cell is a "below" neighbour, not a side one.
  for (const r of d.rects) {
    if (isFullDepth(r)) continue;
    const above = Math.abs(r.v1 - corrV0) < EPS;
    const below = Math.abs(r.v0 - corrV1) < EPS;
    if (above || below) {
      const o0 = Math.max(r.u0, u0);
      const o1 = Math.min(r.u1, u1);
      if (o1 - o0 > EPS) return { kind: above ? "above" : "below", o0, o1 };
    }
  }
  // A side touch counts only where the unit really holds the band height
  // behind its edge — a full-depth rect clipped by a core does not.
  const band = corrV1 - corrV0;
  for (const r of d.rects) {
    if (!isFullDepth(r)) continue;
    if (Math.abs(r.u1 - u0) < EPS && edgeHeld(geo, r, r.u1, corrV0, corrV1) >= band - AREA_EPS) return { kind: "side", u: r.u1, inward: "u-" };
    if (Math.abs(r.u0 - u1) < EPS && edgeHeld(geo, r, r.u0, corrV0, corrV1) >= band - AREA_EPS) return { kind: "side", u: r.u0, inward: "u+" };
  }
  return null;
}

/** Any contact at all — used when handing leftover cells to a neighbour. */
function cellServes(geo: FloorGeometry, d: DraftUnit, u0: number, u1: number): boolean {
  return cellContact(geo, d, u0, u1) !== null;
}

/**
 * Keep only the corridor that access needs, and place every front door.
 *
 *   1. Every unit without a lobby door claims the shortest run of corridor
 *      cells from a core flank that gives it a two-cell door edge.
 *   2. A short run claimed by exactly one unit is handed to that unit — it
 *      then touches the core flank itself, so no corridor is needed.
 *   3. Cells nobody claims join a touching unit: pieces are cut at unit
 *      seams and the unit furthest below its target takes each piece.
 *   4. Each unit gets its door: from the lobby where it touches a core,
 *      otherwise onto the corridor stretch it claimed.
 *
 * Mutates the drafts (extra rects, estArea, door) and `corridorHoles`.
 */
function pruneCorridor(
  geo: FloorGeometry,
  drafts: DraftUnit[],
  corridorSpans: [number, number][],
  corridorHoles: [number, number][],
  origArea: Map<string, number>,
): void {
  const { coreBoxes, corrV0, corrV1, corr } = geo;
  if (coreBoxes.length === 0 || drafts.length === 0) return;
  if (geo.middle) return keepMiddleCorridor(geo, drafts, corridorSpans, corridorHoles, origArea);
  // 4 (also when there is no corridor to prune) ── doors: from the lobby
  //   where the unit touches a core (grabbed stretches count), otherwise
  //   onto the corridor it claimed
  const assignDoors = (paths: Map<number, { door: Door }>) =>
    drafts.forEach((d, di) => {
      d.door = directDoor(geo, d) ?? paths.get(di)?.door;
    });
  const bandDepth = corrV1 - corrV0;
  if (bandDepth <= EPS) return assignDoors(new Map());

  const cells = new Map<number, CorridorCell>();
  for (const [a, b] of corridorSpans) {
    for (let g = Math.round(a / S); g < Math.round(b / S); g++) {
      const u0 = g * S;
      const u1 = u0 + S;
      if (coreBoxes.some((c) => c.uLo <= u0 + EPS && c.uHi >= u1 - EPS)) continue;
      if (corridorHoles.some(([h0, h1]) => h0 <= u0 + EPS && h1 >= u1 - EPS)) continue;
      const area = areaBetween(corr, u0, u1);
      if (area < S * bandDepth * 0.5) continue;
      cells.set(g, { g, u0, u1, area, need: new Set() });
    }
  }
  if (cells.size === 0) return assignDoors(new Map());

  // 1 ── access paths: walk from a core flank until the unit has a door's
  //      worth of shared edge with the corridor
  const KEEP_ALL = -1;
  const paths = new Map<number, { cells: number[]; door: Door }>();
  drafts.forEach((d, di) => {
    if (directDoor(geo, d)) return;
    let best: { cells: number[]; door: Door } | null = null;
    for (const c of coreBoxes) {
      for (const dir of [1, -1] as const) {
        const path: number[] = [];
        let g = dir === 1 ? Math.round(c.uHi / S) : Math.round(c.uLo / S) - 1;
        let door: Door | null = null;
        let edge = 0;
        let e0 = Infinity;
        let e1 = -Infinity;
        while (cells.has(g)) {
          path.push(g);
          const cell = cells.get(g)!;
          const ct = cellContact(geo, d, cell.u0, cell.u1);
          if (ct) {
            if (ct.kind === "side") {
              door = doorAlongV(ct.u, corrV0, corrV1, ct.inward);
              break;
            }
            edge += ct.o1 - ct.o0;
            e0 = Math.min(e0, ct.o0);
            e1 = Math.max(e1, ct.o1);
            if (edge >= CORRIDOR_EDGE - EPS) {
              door = ct.kind === "above" ? doorAlongU(e0, e1, corrV0, "v-") : doorAlongU(e0, e1, corrV1, "v+");
              break;
            }
          }
          g += dir;
        }
        if (door && (!best || path.length < best.cells.length)) best = { cells: path, door };
      }
    }
    if (!best) {
      // No route through the band — do not guess; keep the whole corridor.
      for (const cell of cells.values()) cell.need.add(KEEP_ALL);
      return;
    }
    paths.set(di, best);
    for (const g of best.cells) cells.get(g)!.need.add(di);
  });

  const target = (d: DraftUnit) => origArea.get(d.combo.key) ?? d.combo.area;
  const serversOf = (cell: CorridorCell) =>
    drafts.map((d, di) => (cellServes(geo, d, cell.u0, cell.u1) ? di : -1)).filter((di) => di >= 0);
  const alignedAt = (d: DraftUnit, uu: number) =>
    d.rects.some((r) => Math.abs(r.u0 - uu) < EPS || Math.abs(r.u1 - uu) < EPS) ||
    coreBoxes.some((c) => Math.abs(c.uLo - uu) < EPS || Math.abs(c.uHi - uu) < EPS);
  const jogsFor = (d: DraftUnit, p0: number, p1: number) =>
    (alignedAt(d, p0) ? 0 : 1) + (alignedAt(d, p1) ? 0 : 1);

  const graft = (di: number, gs: number[]) => {
    const d = drafts[di];
    const u0 = Math.min(...gs.map((g) => cells.get(g)!.u0));
    const u1 = Math.max(...gs.map((g) => cells.get(g)!.u1));
    d.rects.push({ u0, u1, v0: corrV0, v1: corrV1 });
    d.estArea += gs.reduce((s, g) => s + cells.get(g)!.area, 0);
    corridorHoles.push([u0, u1]);
    for (const g of gs) cells.delete(g);
  };

  // 2 ── short exclusive paths become part of their unit — but only when
  //      the stretch continues an edge the unit already has, so it reads as
  //      a step in the outline rather than a tooth
  for (const [di, path] of paths) {
    if (path.cells.length > MAX_GRAB_CELLS) continue;
    const exclusive = path.cells.every((g) => {
      const c = cells.get(g);
      return c !== undefined && c.need.size === 1 && c.need.has(di);
    });
    if (!exclusive) continue;
    // Paths walked leftwards from a core come in descending order.
    const p0 = Math.min(...path.cells.map((g) => cells.get(g)!.u0));
    const p1 = Math.max(...path.cells.map((g) => cells.get(g)!.u1));
    if (jogsFor(drafts[di], p0, p1) <= 1) graft(di, path.cells);
  }

  // 3 ── leftovers join a touching unit. Pieces are cut where the set of
  //      touching units changes, then any piece thinner than a door is merged
  //      into a neighbour it shares a unit with, so no one-cell teeth are
  //      handed out. Hosts are ranked by three rules in order:
  //        a. the SHALLOWER band gets it — the corridor runs through the core
  //           band, so the units on one side are always less deep than on
  //           the other, and the extra depth evens them out (here: cores
  //           short of mid-depth → the facade-side units below take it);
  //        b. the outline stays straightest — a piece edge that lines up with
  //           an edge the unit (or a core) already has costs nothing, any
  //           other edge is a new jog;
  //        c. the bigger apartment takes it.
  const upperDepth = corrV0 - geo.frame.V0;
  const lowerDepth = geo.frame.V1 - corrV1;
  const preferred: CellContact["kind"] = lowerDepth <= upperDepth ? "below" : "above";
  const bandRank = (d: DraftUnit, u0: number, u1: number) => {
    const kind = cellContact(geo, d, u0, u1)?.kind;
    return kind === preferred ? 0 : kind === "side" ? 2 : 1;
  };
  const free = [...cells.values()].filter((c) => c.need.size === 0).sort((a, b) => a.g - b.g);
  type Piece = { cells: number[]; servers: number[] };
  const stretches: Piece[][] = [];
  for (let i = 0; i < free.length; i++) {
    const cell = free[i];
    const servers = serversOf(cell);
    const prev = free[i - 1];
    if (prev === undefined || cell.g !== prev.g + 1) stretches.push([]);
    const stretch = stretches[stretches.length - 1];
    const last = stretch[stretch.length - 1];
    if (last && last.servers.join(",") === servers.join(",")) last.cells.push(cell.g);
    else stretch.push({ cells: [cell.g], servers });
  }
  const minCells = Math.round(CORRIDOR_EDGE / S);
  for (const stretch of stretches) {
    let merged = true;
    while (merged && stretch.length > 1) {
      merged = false;
      for (let k = 0; k < stretch.length; k++) {
        if (stretch[k].cells.length >= minCells) continue;
        const options = [k - 1, k + 1]
          .filter((n) => n >= 0 && n < stretch.length)
          .map((n) => ({ n, shared: stretch[n].servers.filter((di) => stretch[k].servers.includes(di)) }))
          .filter((o) => o.shared.length > 0)
          .sort((a, b) => b.shared.length - a.shared.length);
        if (options.length === 0) continue;
        const lo = Math.min(k, options[0].n);
        stretch.splice(lo, 2, { cells: [...stretch[lo].cells, ...stretch[lo + 1].cells], servers: options[0].shared });
        merged = true;
        break;
      }
    }
  }
  for (const piece of stretches.flat()) {
    if (piece.servers.length === 0) continue; // touches no unit — stays as corridor
    const p0 = cells.get(piece.cells[0])!.u0;
    const p1 = cells.get(piece.cells[piece.cells.length - 1])!.u1;
    const pieceArea = piece.cells.reduce((sum, g) => sum + cells.get(g)!.area, 0);
    let host = piece.servers[0];
    let bestKey = Infinity;
    for (const di of piece.servers) {
      const rank = bandRank(drafts[di], p0, p1);
      const jogs = jogsFor(drafts[di], p0, p1);
      const over = drafts[di].estArea + pieceArea > drafts[di].combo.max + 1 ? 1 : 0;
      const size = target(drafts[di]);
      // Lexicographic: band, then jogs, then staying within the maximum, then
      // bigger unit (size enters negatively). Overshooting a maximum by a few
      // m² is cheaper than a tooth on someone else's outline.
      const key = rank * 1e6 + jogs * 1e4 + over * 1e3 - Math.min(999, size);
      if (key < bestKey) {
        bestKey = key;
        host = di;
      }
    }
    graft(host, piece.cells);
  }

  assignDoors(paths);
}

/**
 * The corridor of a deep building (middleCorridor.ts), which lies in front of
 * the cores and stays whole from the first door it serves to the last, so the
 * apartments on either side of it stay plain rectangles.
 *
 *   1. Every unit but the two at the building ends opens onto it on the
 *      stretch of its corridor edge (CORRIDOR_EDGE long) that needs the least
 *      corridor beyond the cores; the corridor runs over every core face and
 *      out to the outermost of these doors.
 *   2. Beyond them, the band joins the end unit when that unit runs along all
 *      of it (its stub under the band): the end unit then opens onto the
 *      corridor's end, and the corridor stops at it.
 *   3. Any other end unit opens onto the corridor where it touches it, and
 *      where it does not, the corridor runs out to it.
 *   4. Band left beyond the doors joins a neighbour as in pruneCorridor: the
 *      shallower band, then the straighter outline, then the bigger unit.
 *
 * Mutates the drafts (extra rects, estArea, door) and `corridorHoles`.
 */
function keepMiddleCorridor(
  geo: FloorGeometry,
  drafts: DraftUnit[],
  corridorSpans: [number, number][],
  corridorHoles: [number, number][],
  origArea: Map<string, number>,
): void {
  const { frame, coreBoxes, corrV0, corrV1, corr } = geo;
  const bandDepth = corrV1 - corrV0;
  const cells = new Map<number, { u0: number; u1: number; area: number }>();
  for (const [a, b] of corridorSpans) {
    for (let g = Math.round(a / S); g < Math.round(b / S); g++) {
      const u0 = g * S;
      const u1 = u0 + S;
      if (corridorHoles.some(([h0, h1]) => h0 <= u0 + EPS && h1 >= u1 - EPS)) continue;
      const area = areaBetween(corr, u0, u1);
      if (area >= S * bandDepth * 0.5) cells.set(g, { u0, u1, area });
    }
  }
  drafts.forEach((d) => (d.door = undefined));
  const gs = [...cells.keys()].sort((a, b) => a - b);
  if (gs.length === 0) return;
  const gFirst = gs[0];
  const gEnd = gs[gs.length - 1] + 1;
  const need = Math.round(CORRIDOR_EDGE / S);
  // The stretch in front of the cores, in cells [cLo, cHi): always corridor.
  const cLo = Math.max(gFirst, Math.floor(Math.min(...coreBoxes.map((c) => c.uLo)) / S + EPS));
  const cHi = Math.min(gEnd, Math.ceil(Math.max(...coreBoxes.map((c) => c.uHi)) / S - EPS));

  type Run = { g0: number; g1: number; kind: "above" | "below" };
  /** The cell runs a unit borders along one edge of the band. */
  const runsOf = (d: DraftUnit): Run[] => {
    const runs: Run[] = [];
    for (const g of gs) {
      const c = cells.get(g);
      const ct = c ? cellContact(geo, d, c.u0, c.u1) : null;
      if (!ct || ct.kind === "side" || ct.o1 - ct.o0 < S - EPS) continue;
      const last = runs[runs.length - 1];
      if (last && last.kind === ct.kind && last.g1 === g) last.g1 = g + 1;
      else runs.push({ g0: g, g1: g + 1, kind: ct.kind });
    }
    return runs;
  };
  /**
   * The unit's door stretch: CORRIDOR_EDGE of its edge (all of it when
   * shorter) that reaches least beyond the corridor [lo, hi), centred on
   * what it has inside; `ext` is how many cells the corridor must grow.
   */
  const doorStretch = (d: DraftUnit, lo: number, hi: number): (Run & { ext: number }) | null => {
    let best: (Run & { ext: number }) | null = null;
    let bestKey = Infinity;
    for (const r of runsOf(d)) {
      const len = Math.min(need, r.g1 - r.g0);
      const i0 = Math.max(r.g0, lo);
      const i1 = Math.min(r.g1, hi);
      const centre = i1 > i0 ? (i0 + i1) / 2 : (r.g0 + r.g1) / 2;
      for (let w0 = r.g0; w0 + len <= r.g1; w0++) {
        const ext = Math.max(0, lo - w0) + Math.max(0, w0 + len - hi);
        const key = (need - len) * 1e6 + ext * 1e3 + Math.abs(w0 + len / 2 - centre);
        if (key < bestKey) {
          bestKey = key;
          best = { g0: w0, g1: w0 + len, kind: r.kind, ext };
        }
      }
    }
    return best;
  };
  const doorOn = (r: Run): Door =>
    r.kind === "above" ? doorAlongU(r.g0 * S, r.g1 * S, corrV0, "v-") : doorAlongU(r.g0 * S, r.g1 * S, corrV1, "v+");
  const sideDoor = (d: DraftUnit, g: number): Door | undefined => {
    const c = cells.get(g);
    const ct = c ? cellContact(geo, d, c.u0, c.u1) : null;
    return ct?.kind === "side" ? doorAlongV(ct.u, corrV0, corrV1, ct.inward) : undefined;
  };
  const graftCells = (d: DraftUnit, gList: number[]) => {
    if (gList.length === 0) return;
    const u0 = cells.get(gList[0])!.u0;
    const u1 = cells.get(gList[gList.length - 1])!.u1;
    d.rects.push({ u0, u1, v0: corrV0, v1: corrV1 });
    d.estArea += gList.reduce((s, g) => s + cells.get(g)!.area, 0);
    corridorHoles.push([u0, u1]);
    for (const g of gList) cells.delete(g);
  };

  // 1 ── doors of the units between the ends; the corridor reaches them all
  const endAt = (side: -1 | 1) =>
    drafts.find(
      (d) =>
        d.onEdge &&
        d.rects.some(
          (r) => r.v0 <= frame.V0 + EPS && r.v1 >= frame.V1 - EPS && (side < 0 ? r.u0 <= frame.U0 + EPS : r.u1 >= frame.U1 - EPS),
        ),
    );
  const ends = [endAt(-1), endAt(1)] as const;
  let k0 = cLo;
  let k1 = cHi;
  for (const d of drafts) {
    if (d === ends[0] || d === ends[1]) continue;
    const r = doorStretch(d, cLo, cHi);
    if (!r) continue;
    d.door = doorOn(r);
    k0 = Math.min(k0, r.g0);
    k1 = Math.max(k1, r.g1);
  }

  // 2, 3 ── the end units
  ([-1, 1] as const).forEach((side, i) => {
    const end = ends[i];
    if (!end) return;
    const outside = [...cells.keys()].filter((g) => (side < 0 ? g < k0 : g >= k1)).sort((a, b) => a - b);
    const alongAll =
      outside.length > 0 &&
      outside.every((g) => {
        const ct = cellContact(geo, end, cells.get(g)!.u0, cells.get(g)!.u1);
        return ct !== null && ct.kind !== "side";
      });
    if (alongAll) {
      graftCells(end, outside);
      end.door = doorAlongV((side < 0 ? k0 : k1) * S, corrV0, corrV1, side < 0 ? "u-" : "u+");
      return;
    }
    if (outside.length === 0) {
      end.door = sideDoor(end, side < 0 ? k0 : k1 - 1);
      if (end.door) return;
    }
    const r = doorStretch(end, k0, k1);
    if (r) {
      end.door = doorOn(r);
      k0 = Math.min(k0, r.g0);
      k1 = Math.max(k1, r.g1);
      return;
    }
    // Only its full-depth side touches the band: the corridor runs out to it.
    if (side < 0) k0 = gFirst;
    else k1 = gEnd;
    end.door = sideDoor(end, side < 0 ? k0 : k1 - 1);
  });

  // 4 ── the band beyond the doors that no end unit took joins a neighbour
  const target = (d: DraftUnit) => origArea.get(d.combo.key) ?? d.combo.area;
  const preferred: CellContact["kind"] = frame.V1 - corrV1 <= corrV0 - frame.V0 ? "below" : "above";
  const alignedAt = (d: DraftUnit, uu: number) =>
    d.rects.some((r) => Math.abs(r.u0 - uu) < EPS || Math.abs(r.u1 - uu) < EPS) ||
    coreBoxes.some((c) => Math.abs(c.uLo - uu) < EPS || Math.abs(c.uHi - uu) < EPS);
  const serversOf = (g: number) =>
    drafts.filter((d) => cellServes(geo, d, cells.get(g)!.u0, cells.get(g)!.u1));
  const left = [...cells.keys()].filter((g) => g < k0 || g >= k1).sort((a, b) => a - b);
  type Piece = { cells: number[]; servers: DraftUnit[] };
  const pieces: Piece[] = [];
  for (const g of left) {
    const servers = serversOf(g);
    const last = pieces[pieces.length - 1];
    const sameSet = last && last.servers.length === servers.length && last.servers.every((d) => servers.includes(d));
    if (last && sameSet && last.cells[last.cells.length - 1] === g - 1) last.cells.push(g);
    else pieces.push({ cells: [g], servers });
  }
  // A piece thinner than a door edge joins a neighbouring piece it shares a unit with.
  for (let merged = true; merged; ) {
    merged = false;
    for (let k = 0; k < pieces.length && !merged; k++) {
      if (pieces[k].cells.length >= need) continue;
      for (const n of [k - 1, k + 1]) {
        const p = pieces[n];
        const lo = Math.min(k, n);
        if (!p || pieces[lo].cells[pieces[lo].cells.length - 1] + 1 !== pieces[lo + 1].cells[0]) continue;
        const shared = p.servers.filter((d) => pieces[k].servers.includes(d));
        if (shared.length === 0) continue;
        pieces.splice(lo, 2, { cells: [...pieces[lo].cells, ...pieces[lo + 1].cells], servers: shared });
        merged = true;
        break;
      }
    }
  }
  for (const piece of pieces) {
    if (piece.servers.length === 0) continue; // touches no unit: stays as corridor
    const p0 = cells.get(piece.cells[0])!.u0;
    const p1 = cells.get(piece.cells[piece.cells.length - 1])!.u1;
    const pieceArea = piece.cells.reduce((s, g) => s + cells.get(g)!.area, 0);
    let host = piece.servers[0];
    let bestKey = Infinity;
    for (const d of piece.servers) {
      const kind = cellContact(geo, d, p0, p1)?.kind;
      const rank = kind === preferred ? 0 : kind === "side" ? 2 : 1;
      const jogs = (alignedAt(d, p0) ? 0 : 1) + (alignedAt(d, p1) ? 0 : 1);
      const over = d.estArea + pieceArea > d.combo.max + 1 ? 1 : 0;
      const key = rank * 1e6 + jogs * 1e4 + over * 1e3 - Math.min(999, target(d));
      if (key < bestKey) {
        bestKey = key;
        host = d;
      }
    }
    graftCells(host, piece.cells);
  }
}

function finishAttempt(
  geo: FloorGeometry,
  drafts: DraftUnit[],
  corridorSpans: [number, number][],
  corridorHoles: [number, number][],
  cuts: number[],
  supportSet: Set<number>,
  prevCutSets: Set<number>[],
  origArea: Map<string, number>,
): Attempt {
  const cutSet = new Set(cuts.map(gridKey));

  const aligned = cuts.filter((c) => supportSet.has(gridKey(c))).length;
  const alignScore = cuts.length > 0 ? aligned / cuts.length : supportSet.size > 0 ? 0 : 1;

  const targetSum = Math.max(1, [...origArea.values()].reduce((s, a) => s + a, 0));
  let areaDev = 0;
  let bandPen = 0;
  for (const d of drafts) {
    areaDev += Math.abs(d.estArea - (origArea.get(d.combo.key) ?? d.combo.area));
    bandPen += Math.max(0, d.combo.min - d.estArea, d.estArea - d.combo.max);
  }
  areaDev /= targetSum;
  bandPen /= targetSum;

  let similarity = 0;
  for (const prev of prevCutSets) {
    let shared = 0;
    for (const c of cutSet) if (prev.has(c)) shared++;
    similarity += shared / Math.max(1, Math.min(cutSet.size, prev.size));
  }
  similarity = prevCutSets.length > 0 ? similarity / prevCutSets.length : 0;

  // Compactness: how much of each unit's bounding box it fails to fill
  // (L- and T-shapes), plus how far past MAX_ASPECT its box is stretched.
  let compactPen = 0;
  for (const d of drafts) {
    const u0 = Math.min(...d.rects.map((r) => r.u0));
    const u1 = Math.max(...d.rects.map((r) => r.u1));
    const v0 = Math.min(...d.rects.map((r) => r.v0));
    const v1 = Math.max(...d.rects.map((r) => r.v1));
    const w = Math.max(S, u1 - u0);
    const h = Math.max(S, v1 - v0);
    const boxArea = w * h;
    const rectArea = d.rects.reduce((s, r) => s + (r.u1 - r.u0) * (r.v1 - r.v0), 0);
    const hollow = Math.max(0, 1 - rectArea / boxArea);
    const aspect = Math.max(w, h) / Math.min(w, h);
    compactPen += hollow + 0.5 * Math.max(0, aspect - MAX_ASPECT);
  }
  compactPen /= Math.max(1, drafts.length);

  // Unclaimed floor space is dead area — punish it.
  const placedEst = drafts.reduce((s, d) => s + d.estArea, 0);
  const corridorEst =
    corridorSpans.reduce((s, [a, b]) => s + (b - a), 0) * (geo.corrV1 - geo.corrV0) -
    corridorHoles.reduce((s, [a, b]) => s + (b - a), 0) * (geo.corrV1 - geo.corrV0);
  const unfilled = Math.max(0, geo.floorArea - corridorEst - placedEst) / Math.max(1, geo.floorArea);

  const score =
    2.2 * alignScore - 1.2 * areaDev - 8.0 * bandPen - 3.0 * similarity - 3.0 * unfilled - 2.5 * compactPen;
  return { drafts, corridorSpans, corridorHoles, cutSet, score };
}

// ─── Materialize the winning attempt into real polygons ──────────────────────

/** Length of boundary two shapes share (collinear, overlapping edges). */
/** Length of boundary two multipolygons share (collinear overlapping edges). */
export function sharedLength(a: MultiPoly, b: MultiPoly): number {
  let len = 0;
  for (const pa of a)
    for (const ra of pa)
      for (let i = 0; i + 1 < ra.length; i++) {
        const [px, py] = ra[i];
        const dx = ra[i + 1][0] - px;
        const dy = ra[i + 1][1] - py;
        const L = Math.hypot(dx, dy);
        if (L < EPS) continue;
        for (const pb of b)
          for (const rb of pb)
            for (let j = 0; j + 1 < rb.length; j++) {
              const [rx, ry] = rb[j];
              const [sx, sy] = rb[j + 1];
              if (Math.abs(dx * (ry - py) - dy * (rx - px)) / L > 1e-6) continue;
              if (Math.abs(dx * (sy - py) - dy * (sx - px)) / L > 1e-6) continue;
              const t1 = ((rx - px) * dx + (ry - py) * dy) / L;
              const t2 = ((sx - px) * dx + (sy - py) * dy) / L;
              const o = Math.min(L, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2));
              if (o > EPS) len += o;
            }
      }
  return len;
}

/** Even-odd point test over every ring of a multipolygon. */
function pointIn(mp: MultiPoly, x: number, y: number): boolean {
  let c = false;
  for (const poly of mp)
    for (const ring of poly)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
  return c;
}

// ─── Thin parts ───────────────────────────────────────────────────────────────

/** A part of a unit narrower than this many grid cells (1.875 m) is a strip, not a room. */
const THIN_CELLS = 3;
/** A part narrower than this many grid cells (2.5 m) and smaller than LEG_AREA is a leg. */
const LEG_CELLS = 4;
const LEG_AREA = 3;

/**
 * The thin parts of a unit, each as a polygon: grid cells of the unit that no
 * THIN_CELLS x THIN_CELLS square inside the unit covers (a 0.625 or 1.25 m
 * leg into a bay of the outline, a strip beside a step), grouped by
 * 4-connection. Cells are tested at their centres on the 0.625 m grid.
 */
export function thinParts(mp: MultiPoly, k: number = THIN_CELLS, maxArea: number = Infinity): MultiPoly[] {
  const pts = mp.flatMap((poly) => poly[0] ?? []);
  if (pts.length === 0) return [];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs) / S + EPS) * S;
  const y0 = Math.floor(Math.min(...ys) / S + EPS) * S;
  const W = Math.ceil((Math.max(...xs) - x0) / S - EPS);
  const H = Math.ceil((Math.max(...ys) - y0) / S - EPS);
  if (W <= 0 || H <= 0) return [];
  const inside = new Uint8Array(W * H);
  for (let i = 0; i < W; i++)
    for (let j = 0; j < H; j++) inside[i * H + j] = pointIn(mp, x0 + (i + 0.5) * S, y0 + (j + 0.5) * S) ? 1 : 0;
  const at = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H && inside[i * H + j] === 1;
  const covered = new Uint8Array(W * H);
  for (let i = 0; i + k <= W; i++)
    for (let j = 0; j + k <= H; j++) {
      let full = true;
      for (let a = 0; a < k && full; a++) for (let b = 0; b < k && full; b++) if (!at(i + a, j + b)) full = false;
      if (full) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) covered[(i + a) * H + j + b] = 1;
    }
  const seen = new Uint8Array(W * H);
  const out: MultiPoly[] = [];
  for (let c = 0; c < W * H; c++) {
    if (inside[c] !== 1 || covered[c] === 1 || seen[c] === 1) continue;
    const cells: number[] = [];
    const stack = [c];
    seen[c] = 1;
    while (stack.length) {
      const q = stack.pop() as number;
      cells.push(q);
      const i = Math.floor(q / H);
      const j = q % H;
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (!at(a, b)) continue;
        const n = a * H + b;
        if (covered[n] === 1 || seen[n] === 1) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    const squares = cells.map((q) => {
      const i = Math.floor(q / H);
      const j = q % H;
      const ax = x0 + i * S;
      const ay = y0 + j * S;
      return [[[ax, ay], [ax + S, ay], [ax + S, ay + S], [ax, ay + S], [ax, ay]]] as Poly;
    });
    const piece = safeIntersection(mp, safeUnion(squares.map((sq) => [sq])));
    const a = multiPolyArea(piece);
    if (a > AREA_EPS && a < maxArea - AREA_EPS) out.push(piece);
  }
  return out;
}

/** Thin parts of a unit as the ranking counts them: strips under 1.875 m, and legs under 2.5 m and 3 m². */
export function thinCount(mp: MultiPoly): number {
  return thinParts(mp).length + thinParts(mp, LEG_CELLS, LEG_AREA).length;
}

/** The most floor (m²) one hand-over may move between two units. */
const HAND_OVER_MAX = 10;

/**
 * Thin parts (strips and legs, `thinCount`) are cleaned up between
 * neighbours. For a thin part P of unit X and a neighbour Y it touches,
 * three hand-overs are tried, and the one that removes the most thin parts
 * is made (ties: the smaller move):
 *
 *   - P itself goes to Y (a leg into a bay joins the unit filling the bay);
 *   - X's column under P goes to Y (the wall moves onto the bay's edge and
 *     stays straight), within Y's extent across;
 *   - Y's column beside P goes to X (X widens to the bay's edge).
 *
 * A move keeps both units one piece, moves at most HAND_OVER_MAX m², is
 * not one grid cell wide when only P moves (that leaves a 0.625 m hook), and
 * passes `allow(from, to, region, fromArea, toArea)` (front doors, area bands).
 */
export function handOverThinParts(
  shapes: (MultiPoly | null)[],
  allow: (from: number, to: number, region: MultiPoly, fromArea: number, toArea: number) => boolean = () => true,
): number {
  const bbox = (mp: MultiPoly) => {
    const pp = mp.flatMap((poly) => poly[0] ?? []);
    return {
      x0: Math.min(...pp.map((p) => p[0])),
      x1: Math.max(...pp.map((p) => p[0])),
      y0: Math.min(...pp.map((p) => p[1])),
      y1: Math.max(...pp.map((p) => p[1])),
    };
  };
  const box = (x0: number, x1: number, y0: number, y1: number): MultiPoly => [[[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]];
  let moved = 0;
  for (let i = 0; i < shapes.length; i++) {
    for (let round = 0; round < 4; round++) {
      const own = shapes[i];
      if (!own) break;
      const parts = [...thinParts(own), ...thinParts(own, LEG_CELLS, LEG_AREA)];
      let best: { from: number; to: number; region: MultiPoly; gain: number; area: number } | null = null;
      for (const piece of parts) {
        const b = bbox(piece);
        const alongX = b.x1 - b.x0 <= b.y1 - b.y0; // thin across x: the column runs along y
        shapes.forEach((sh, j) => {
          if (j === i || !sh || sharedLength(piece, sh) <= EPS) return;
          const bj = bbox(sh);
          const bi = bbox(own);
          const cands: { from: number; to: number; region: MultiPoly; single: boolean }[] = [
            { from: i, to: j, region: piece, single: true },
            {
              from: i,
              to: j,
              region: safeIntersection(own, alongX ? box(b.x0, b.x1, bj.y0, bj.y1) : box(bj.x0, bj.x1, b.y0, b.y1)),
              single: false,
            },
            {
              from: j,
              to: i,
              region: safeIntersection(sh, alongX ? box(b.x0, b.x1, bi.y0, bi.y1) : box(bi.x0, bi.x1, b.y0, b.y1)),
              single: false,
            },
          ];
          for (const c of cands) {
            const a = multiPolyArea(c.region);
            if (a <= AREA_EPS || a > HAND_OVER_MAX + AREA_EPS) continue;
            if (c.single) {
              const rb = bbox(c.region);
              if (Math.min(rb.x1 - rb.x0, rb.y1 - rb.y0) < 2 * S - EPS) continue;
            }
            const from = shapes[c.from]!;
            const to = shapes[c.to]!;
            const rest = safeDifference(from, c.region);
            const grown = safeUnion([to, c.region]);
            if (rest.length !== 1 || grown.length !== 1 || multiPolyArea(rest) <= AREA_EPS) continue;
            const gain = thinCount(from) + thinCount(to) - thinCount(rest) - thinCount(grown);
            if (gain <= 0) continue;
            if (best && (gain < best.gain || (gain === best.gain && a >= best.area))) continue;
            if (!allow(c.from, c.to, c.region, multiPolyArea(rest), multiPolyArea(grown))) continue;
            best = { from: c.from, to: c.to, region: c.region, gain, area: a };
          }
        });
      }
      // (assigned inside the forEach above, which TypeScript does not follow)
      const pick = best as { from: number; to: number; region: MultiPoly } | null;
      if (!pick) break;
      shapes[pick.from] = safeDifference(shapes[pick.from]!, pick.region);
      shapes[pick.to] = safeUnion([shapes[pick.to]!, pick.region]);
      moved++;
    }
  }
  return moved;
}

function materializeFloor(geo: FloorGeometry, attempt: Attempt, floorIndex: number): FloorLayout {
  const { frame, unitSpace } = geo;
  const units: PlacedUnit[] = [];
  const drafts = attempt.drafts;
  const toPtEarly = (uu: number, vv: number): Point2D =>
    frame.axis === "x" ? { x: uu, y: vv * frame.vSign } : { x: vv * frame.vSign, y: uu };

  // Every unit as one polygon, clipped to the floor and to what earlier units
  // already hold. A unit is one room: pieces cut off from its main body (a
  // corridor cell touching it only at a corner, a stub behind a core) stay
  // unheld and are handed out in the final sweep below.
  const shapes: (MultiPoly | null)[] = [];
  let claimed: MultiPoly = [];
  for (const d of drafts) {
    const shape = safeUnion(d.rects.map((r) => [rectPoly(frame, r.u0, r.u1, r.v0, r.v1)]));
    let clipped = safeIntersection(unitSpace, shape);
    if (claimed.length > 0) clipped = safeDifference(clipped, claimed);
    clipped = clipped.filter((poly) => multiPolyArea([poly]) > EPS);
    if (clipped.length === 0) {
      shapes.push(null);
      continue;
    }
    if (clipped.length > 1) {
      const main = clipped.reduce((m, poly) => (multiPolyArea([poly]) > multiPolyArea([m]) ? poly : m));
      clipped = [main];
    }
    shapes.push(clipped);
    claimed = claimed.length > 0 ? safeUnion([claimed, clipped]) : clipped;
  }

  // Corridor: the section spans minus every wrapped-through hole.
  const segments: [number, number][] = [];
  for (const [a, b] of attempt.corridorSpans) {
    let parts: [number, number][] = [[a, b]];
    for (const [h0, h1] of attempt.corridorHoles) {
      parts = parts.flatMap(([p0, p1]) => {
        if (h1 <= p0 + EPS || h0 >= p1 - EPS) return [[p0, p1] as [number, number]];
        const out: [number, number][] = [];
        if (h0 - p0 > EPS) out.push([p0, h0]);
        if (p1 - h1 > EPS) out.push([h1, p1]);
        return out;
      });
    }
    segments.push(...parts);
  }
  const corridorParts = segments
    .map(([a, b]) => safeIntersection(unitSpace, [rectPoly(frame, a, b, geo.corrV0, geo.corrV1)]))
    .filter((mp) => mp.length > 0);
  let corridorMP = safeUnion([...corridorParts, ...geo.fixedCorridors.map((p) => [p])]);
  if (claimed.length > 0 && corridorMP.length > 0) corridorMP = safeDifference(corridorMP, claimed);

  // Final sweep: every piece of floor no unit and no corridor holds — the
  // loose pieces and whatever the attempt left open — joins whichever
  // neighbour shares the longest wall with it (a unit wins a tie with the
  // corridor). Pieces touching only other open pieces wait a round.
  const held = [claimed, corridorMP].filter((mp) => mp.length > 0);
  const open = held.length > 0 ? safeDifference(unitSpace, safeUnion(held)) : unitSpace;
  let pending: MultiPoly[] = open.map((poly) => [poly] as MultiPoly).filter((mp) => multiPolyArea(mp) > AREA_EPS);
  for (let round = 0; round < 8 && pending.length > 0; round++) {
    const next: MultiPoly[] = [];
    for (const piece of pending) {
      let best = -1;
      let bestLen = EPS;
      shapes.forEach((sh, i) => {
        if (!sh) return;
        const len = sharedLength(piece, sh);
        if (len > bestLen + EPS) {
          bestLen = len;
          best = i;
        }
      });
      const corrLen = corridorMP.length > 0 ? sharedLength(piece, corridorMP) : 0;
      if (best >= 0 && bestLen >= corrLen - EPS) shapes[best] = safeUnion([shapes[best]!, piece]);
      else if (corrLen > EPS) corridorMP = safeUnion([corridorMP, piece]);
      else next.push(piece);
    }
    if (next.length === pending.length) {
      // Nothing borders them at all: circulation rather than a hole.
      corridorMP = safeUnion([corridorMP, ...next].filter((mp) => mp.length > 0));
      pending = [];
      break;
    }
    pending = next;
  }
  // Anything still open after the last round: circulation, never a hole.
  if (pending.length > 0) corridorMP = safeUnion([corridorMP, ...pending].filter((mp) => mp.length > 0));

  // A leg of a unit reaching into a bay of the outline joins the neighbour
  // that fills the rest of the bay, so the party wall stays straight. Not a
  // piece holding the unit's front door.
  handOverThinParts(shapes, (from, to, region, fromArea, toArea) => {
    // Not a piece with a front door on it, nor one that touches the corridor.
    for (const k of [from, to]) {
      const door = drafts[k].door;
      if (!door) continue;
      const m = toPtEarly((door.u0 + door.u1) / 2, (door.v0 + door.v1) / 2);
      const pp = region.flatMap((poly) => poly[0] ?? []);
      const inBox =
        m.x >= Math.min(...pp.map((p) => p[0])) - EPS &&
        m.x <= Math.max(...pp.map((p) => p[0])) + EPS &&
        m.y >= Math.min(...pp.map((p) => p[1])) - EPS &&
        m.y <= Math.max(...pp.map((p) => p[1])) + EPS;
      if (inBox) return false;
    }
    if (corridorMP.length > 0 && sharedLength(region, corridorMP) > EPS) return false;
    // Neither unit may leave its area band.
    const inBand = (k: number, a: number) => {
      const c = drafts[k].combo;
      return a >= c.min - bandSlack(c.min) - EPS && a <= c.max + bandSlack(c.max) + EPS;
    };
    return inBand(from, fromArea) && inBand(to, toArea);
  });

  const toPt = (uu: number, vv: number): Point2D =>
    frame.axis === "x" ? { x: uu, y: vv * frame.vSign } : { x: vv * frame.vSign, y: uu };
  const inwardOf = (dir: Door["inward"]): Point2D => {
    const du = dir === "u+" ? 1 : dir === "u-" ? -1 : 0;
    const dv = dir === "v+" ? 1 : dir === "v-" ? -1 : 0;
    return frame.axis === "x" ? { x: du, y: dv * frame.vSign } : { x: dv * frame.vSign, y: du };
  };
  /** A door counts only where it really opens from a core or the corridor into its own unit. */
  const doorOpens = (door: Door, shape: MultiPoly) => {
    const m = toPt((door.u0 + door.u1) / 2, (door.v0 + door.v1) / 2);
    const n = inwardOf(door.inward);
    const t = S / 4;
    const outX = m.x - n.x * t;
    const outY = m.y - n.y * t;
    return (
      pointIn(shape, m.x + n.x * t, m.y + n.y * t) &&
      (pointIn(corridorMP, outX, outY) || pointIn(geo.coreSpace, outX, outY))
    );
  };

  drafts.forEach((d, i) => {
    const clipped = shapes[i];
    if (!clipped) return;
    const rings = multiPolyToPoints(clipped);
    const area = multiPolyArea(clipped);
    // Every room-height part must be MIN_UNIT_WIDTH wide and a double-aspect
    // unit (reaching both facades) MIN_UNIT_SPAN as a whole; band-deep stubs
    // (corridor pieces taken over) are steps in the outline, not rooms.
    const bandDepth = geo.corrV1 - geo.corrV0;
    const roomRects = d.rects.filter((r) => r.v1 - r.v0 > bandDepth + EPS);
    const narrowPart = roomRects.some((r) => r.u1 - r.u0 < MIN_UNIT_WIDTH - EPS);
    const span = roomRects.length ? Math.max(...roomRects.map((r) => r.u1)) - Math.min(...roomRects.map((r) => r.u0)) : 0;
    const doubleAspect = roomRects.some((r) => r.v0 <= frame.V0 + EPS) && roomRects.some((r) => r.v1 >= frame.V1 - EPS);
    const minSpan = doubleAspect ? MIN_UNIT_SPAN : MIN_UNIT_WIDTH;
    const narrowSpan = roomRects.length > 0 && span < minSpan - EPS;
    const door = d.door && doorOpens(d.door, clipped) ? d.door : undefined;

    const wf = d.combo.wallFactor ?? 1;
    const violations: string[] = [];
    if (area < d.combo.min - bandSlack(d.combo.min)) violations.push(`under its ${(d.combo.min / wf).toFixed(0)} m² net minimum`);
    if (area > d.combo.max + bandSlack(d.combo.max)) violations.push(`over its ${(d.combo.max / wf).toFixed(0)} m² net maximum`);
    if (narrowPart) violations.push(`a part narrower than ${MIN_UNIT_WIDTH.toFixed(3)} m`);
    else if (narrowSpan) violations.push(`narrower than ${minSpan.toFixed(3)} m overall`);
    if (!door && geo.coreBoxes.length > 0) violations.push("no entrance from a core");

    const entrance = door
      ? { a: toPt(door.u0, door.v0), b: toPt(door.u1, door.v1), inward: inwardOf(door.inward) }
      : undefined;

    units.push({
      id: `f${floorIndex}-${d.combo.key}`,
      typeId: d.combo.typeId,
      typeName: d.combo.name,
      color: d.combo.color,
      // Reported net of walls — what the brief and the label talk about.
      area: area / wf,
      targetArea: d.combo.baseArea / wf,
      briefArea: d.combo.baseArea / wf,
      geometricArea: area,
      rings,
      centroid: polygonCentroid(rings[0] ?? [{ x: 0, y: 0 }]),
      fragmentIndex: d.section,
      coreIds: d.coreIds,
      onEdge: d.onEdge,
      violations,
      entrance,
    });
  });

  const corridorArea = multiPolyArea(corridorMP);
  const placedArea = units.reduce((s, u) => s + u.geometricArea, 0);
  return {
    floor: floorIndex,
    units,
    placedArea,
    leftoverArea: Math.max(0, geo.floorArea - placedArea - corridorArea),
    corridors: multiPolyToPoints(corridorMP),
    corridorArea,
  };
}

// ─── Entry point ──────────────────────────────────────────────────────────────

export function solveFreeform({
  contours,
  cores,
  program,
  combination,
  supportPoints,
  coreContours,
}: {
  contours: Shape[];
  cores: Shape[];
  program: Program;
  combination: Combination | null;
  supportPoints: SupportPoint[];
  /** The outline the cores' entry sides are judged against, when it is not `contours` (one wing of an L, wings.ts). */
  coreContours?: Shape[];
}): PlacementResult {
  const warnings: string[] = [];
  const empty: PlacementResult = {
    floors: [],
    axis: "x",
    fragmentCount: 0,
    corridorArea: 0,
    warnings,
    unplaced: 0,
  };

  if (contours.length === 0) {
    warnings.push("Draw a building contour first.");
    return empty;
  }
  if (!combination || combination.floors.length === 0) {
    warnings.push("No combination selected — check the mix and the Combinations step.");
    return empty;
  }
  if (cores.length === 0) {
    warnings.push("No cores drawn — corridor assumed mid-depth, units are not tied to a stair.");
  }
  if (supportPoints.length === 0) {
    warnings.push("No support points — seams are unanchored. Generate them in step 03.");
  }

  const geo = buildGeometry(contours, cores, program, coreContours);
  // The brief is net; the plan is wall-to-wall. Work in geometric terms.
  const grossCombination = grossUpCombination(combination);

  // Support columns as seam anchors: their grid coordinate along the building.
  const supportSet = new Set(supportPoints.map((p) => gridKey(uOf(geo.frame, p))));

  const floors: FloorLayout[] = [];
  const chosenCutSets: Set<number>[] = [];
  let corridorTotal = 0;
  let unplaced = 0;

  for (const floorCombo of grossCombination.floors) {
    let best: Attempt | null = null;
    if (floorCombo.groups && floorCombo.groups.length === geo.coreBoxes.length && geo.coreBoxes.length > 0) {
      // Prescribed grouping and order (variant space): one deterministic pass.
      best = attemptPrescribed(geo, floorCombo.groups, supportSet);
    } else {
      for (let k = 0; k < ATTEMPTS_PER_FLOOR; k++) {
        const attempt = attemptFloor(
          geo,
          floorCombo.units,
          supportSet,
          (combination.index + 1) * 100003 + floorCombo.floor * 1009 + k * 97,
          chosenCutSets,
        );
        if (attempt && (!best || attempt.score > best.score)) best = attempt;
      }
    }
    if (!best) {
      warnings.push(`Floor ${floorCombo.floor + 1}: no valid layout found.`);
      floors.push({
        floor: floorCombo.floor,
        units: [],
        placedArea: 0,
        leftoverArea: geo.floorArea,
        corridors: [],
        corridorArea: 0,
      });
      unplaced += floorCombo.units.length;
      continue;
    }
    chosenCutSets.push(best.cutSet);
    const layout = materializeFloor(geo, best, floorCombo.floor);
    unplaced += Math.max(0, floorCombo.units.length - layout.units.length);
    corridorTotal += layout.corridorArea ?? 0;
    floors.push(layout);
  }

  if (unplaced > 0) warnings.push(`${unplaced} unit(s) could not be placed.`);

  return {
    floors,
    axis: geo.frame.axis,
    fragmentCount: Math.max(1, geo.coreBoxes.length + 1),
    corridorArea: floors.length > 0 ? corridorTotal / floors.length : 0,
    warnings,
    unplaced,
    passes: 1,
  };
}
