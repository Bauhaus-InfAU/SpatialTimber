import type { FloorLayout, PlacedUnit } from "./layout";
import type { Point2D, Shape } from "./types";
import { GRID_STEP } from "./types";
import { pointInPolygon } from "./geometry";

/**
 * The facade rule: an apartment needs enough straight facade for the rooms
 * that need a window (see inbox/2026-11-24_deep-buildings-unfurnishable-apartments).
 *
 * A type "kr" has k such rooms (studio; living room, bedroom, children's
 * rooms). Every one of them is at least ROOM_SQUARES grid squares wide and
 * has its window on a straight facade run, so it takes that many squares of
 * the run; at an open end of a run (the apartment goes on along the same line
 * beside a core, a corridor or a neighbour) a room needs only its window,
 * WINDOW_SQUARES, on the facade.
 *
 *   1. The capacities of the apartment's facade runs add up to at least k.
 *   2. An apartment whose whole facade is one straight run still passes with
 *      that run SPARE_SQUARES shorter (a shape with no square to spare rarely
 *      furnishes).
 *   3. A 1r whose one facade run is shorter than NARROW_1R_SQUARES is at least
 *      NARROW_1R_DEPTH squares deep across that facade (studio, kitchen and
 *      bathroom stand one behind the other).
 *
 * A type whose name does not start with a number is not checked. Lengths are
 * in grid squares. FACADE_RULE = false turns the whole rule off.
 */
export const FACADE_RULE = true;
/** Squares of straight facade a room with a window takes (2.35 m clear + walls). */
export const ROOM_SQUARES = 4;
/** Squares a room at an open end of a run needs: the 1.25 m window. */
export const WINDOW_SQUARES = 2;
/** Squares an apartment with one facade run keeps to spare. */
export const SPARE_SQUARES = 1;
/** A 1r with one facade run shorter than this is a narrow 1r ... */
export const NARROW_1R_SQUARES = 7;
/** ... and must be at least this deep across its facade. */
export const NARROW_1R_DEPTH = 14;

/** Every facade text starts with this, so a verdict can be found and replaced. */
export const FACADE_TAG = "facade";

const S = GRID_STEP;
/** A side is facade when the point this far beyond its midpoint lies outside the building. */
const PROBE = 0.2;

/** One straight facade run: its length in squares and how many of its ends are open (0 to 2). */
export type FacadeRun = { length: number; open: number };
/** An apartment's facade runs, and its depth in squares across the run when it has only one. */
export type Frontage = { runs: FacadeRun[]; depth: number };

/** Rooms with a window a type needs: the leading number of its name ("3r" gives 3), null when there is none. */
export function roomsNeedingWindow(typeName: string): number | null {
  const m = /^\s*(\d+)/.exec(typeName ?? "");
  return m ? Number(m[1]) : null;
}

/** Rooms with a window one run holds: the best use of its open ends. */
export function runCapacity(run: FacadeRun): number {
  let best = 0;
  for (let i = 0; i <= run.open; i++) {
    const rest = run.length - i * WINDOW_SQUARES;
    if (rest < 0) break;
    best = Math.max(best, i + Math.floor(rest / ROOM_SQUARES));
  }
  return best;
}

const m = (squares: number) => `${(squares * S).toFixed(3).replace(/\.?0+$/, "")} m`;

/** Why a facade cannot hold `k` rooms with a window, or null when it can. */
export function frontageFault(k: number, f: Frontage): string | null {
  const cap = f.runs.reduce((s, r) => s + runCapacity(r), 0);
  if (cap < k) return `${FACADE_TAG}: room for ${cap} of ${k} rooms with a window`;
  if (f.runs.length === 1) {
    const run = f.runs[0];
    if (runCapacity({ length: run.length - SPARE_SQUARES, open: run.open }) < k)
      return `${FACADE_TAG}: no square to spare on its one run of ${m(run.length)}`;
    if (k === 1 && run.length < NARROW_1R_SQUARES && f.depth < NARROW_1R_DEPTH)
      return `${FACADE_TAG}: ${m(run.length)} wide needs ${m(NARROW_1R_DEPTH)} depth, has ${m(f.depth)}`;
  }
  return null;
}

/**
 * Squares the facade is short of passing (0 when it passes): what the
 * engines pay for when they choose a seam. One run: how much longer it must
 * be; several: ROOM_SQUARES per missing room.
 */
export function frontageShortfall(typeName: string, f: Frontage): number {
  const k = roomsNeedingWindow(typeName);
  if (!FACADE_RULE || k === null || frontageFault(k, f) === null) return 0;
  if (f.runs.length === 1) {
    const run = f.runs[0];
    for (let extra = 1; extra <= ROOM_SQUARES * (k + 2); extra++)
      if (frontageFault(k, { runs: [{ ...run, length: run.length + extra }], depth: f.depth }) === null) return extra;
  }
  const cap = f.runs.reduce((s, r) => s + runCapacity(r), 0);
  return ROOM_SQUARES * Math.max(1, k - cap);
}

/** Narrowest one-sided apartment of this type that passes in a band `depth` squares deep, m (0 when not checked). */
export function minFrontWidth(typeName: string, depth: number): number {
  const k = roomsNeedingWindow(typeName);
  if (!FACADE_RULE || k === null) return 0;
  for (let length = 1; length <= ROOM_SQUARES * (k + 2) + NARROW_1R_SQUARES; length++)
    if (frontageFault(k, { runs: [{ length, open: 0 }], depth }) === null) return length * S;
  return 0;
}

// ─── The exact verdict on a placed unit ───────────────────────────────────────

/**
 * The facade of a placed outline: cut into squares from its own lower-left
 * corner (a square belongs to it when its centre lies inside), a square side
 * is facade when the point PROBE beyond its midpoint lies outside every
 * contour. Runs are the straight stretches of facade sides; an end is open
 * when the next square along the same line belongs to the apartment.
 */
export function unitFrontage(rings: Point2D[][], contours: Point2D[][]): Frontage {
  const pts = rings.flat();
  if (pts.length === 0) return { runs: [], depth: 0 };
  const x0 = Math.min(...pts.map((p) => p.x));
  const y0 = Math.min(...pts.map((p) => p.y));
  const W = Math.round((Math.max(...pts.map((p) => p.x)) - x0) / S + 0.5) + 1;
  const H = Math.round((Math.max(...pts.map((p) => p.y)) - y0) / S + 0.5) + 1;
  const grid = new Uint8Array(W * H);
  const has = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H && grid[i * H + j] === 1;
  let iMin = Infinity, iMax = -Infinity, jMin = Infinity, jMax = -Infinity;
  // Row by row: a square centre is inside when an odd number of edges of all
  // rings cross its row to its left (even-odd, as a point-in-polygon test).
  for (let j = 0; j < H; j++) {
    const y = y0 + (j + 0.5) * S;
    const xs: number[] = [];
    for (const r of rings)
      for (let k = 0, l = r.length - 1; k < r.length; l = k++)
        if (r[k].y > y !== r[l].y > y) xs.push(r[k].x + ((y - r[k].y) * (r[l].x - r[k].x)) / (r[l].y - r[k].y));
    xs.sort((a, b) => a - b);
    for (let i = 0; i < W; i++) {
      const x = x0 + (i + 0.5) * S;
      let n = 0;
      while (n < xs.length && xs[n] < x) n++;
      if (n % 2 === 0) continue;
      grid[i * H + j] = 1;
      iMin = Math.min(iMin, i);
      iMax = Math.max(iMax, i);
      jMin = Math.min(jMin, j);
      jMax = Math.max(jMax, j);
    }
  }
  const outside = (x: number, y: number) => !contours.some((c) => c.length >= 3 && pointInPolygon({ x, y }, c));
  const runs: (FacadeRun & { across: number })[] = [];
  // Per side (dx, dy points outward), walk each line of squares along it:
  // a facade side is one whose neighbour square is not the apartment's and
  // whose probe point lies outside the building; consecutive ones form a run.
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
    const horizontal = dy !== 0;
    const lines = horizontal ? H : W;
    const along = horizontal ? W : H;
    const cell = (line: number, k: number) => (horizontal ? has(k, line) : has(line, k));
    for (let line = 0; line < lines; line++) {
      let start = -1;
      for (let k = 0; k <= along; k++) {
        let facade = false;
        if (k < along && cell(line, k)) {
          const i = horizontal ? k : line;
          const j = horizontal ? line : k;
          facade = !has(i + dx, j + dy) && outside(x0 + (i + 0.5) * S + dx * (S / 2 + PROBE), y0 + (j + 0.5) * S + dy * (S / 2 + PROBE));
        }
        if (facade && start < 0) start = k;
        if (!facade && start >= 0) {
          runs.push({
            length: k - start,
            open: (cell(line, start - 1) ? 1 : 0) + (cell(line, k) ? 1 : 0),
            across: horizontal ? jMax - jMin + 1 : iMax - iMin + 1,
          });
          start = -1;
        }
      }
    }
  }
  return { runs: runs.map(({ length, open }) => ({ length, open })), depth: runs.length === 1 ? runs[0].across : 0 };
}

/** The verdict on one placed outline of a type: null when it passes (or is not checked), else why not. */
export function facadeFault(rings: Point2D[][], typeName: string, contours: Point2D[][]): string | null {
  const k = roomsNeedingWindow(typeName);
  if (!FACADE_RULE || k === null) return null;
  return frontageFault(k, unitFrontage(rings, contours));
}

export const isFacadeViolation = (v: string) => v.startsWith(`${FACADE_TAG}:`);
export const failsFacade = (u: PlacedUnit) => u.violations.some(isFacadeViolation);

/**
 * Judge every unit of a floor as it now stands (after re-typing and the
 * snap): an old facade verdict is dropped, a failing unit gets the new one.
 */
export function checkFacades(layout: FloorLayout, contours: Shape[]): FloorLayout {
  const outlines = contours.map((c) => c.points);
  let changed = false;
  const units = layout.units.map((u) => {
    const fault = facadeFault(u.rings, u.typeName, outlines);
    const kept = u.violations.filter((v) => !isFacadeViolation(v));
    const violations = fault ? [...kept, fault] : kept;
    if (violations.length === u.violations.length && violations.every((v, i) => v === u.violations[i])) return u;
    changed = true;
    return { ...u, violations };
  });
  return changed ? { ...layout, units } : layout;
}

// ─── The engines' estimate while they cut ─────────────────────────────────────

/**
 * What a seam costs the apartments-first engine, in m² of area error, when
 * the unit's facade would be `short` squares short of passing: more than
 * leaving the area band (40 + 3 per m²), so the engine widens a unit before
 * it lets its facade fail.
 */
export const FACADE_CUT_COST = 60;
export const FACADE_CUT_COST_PER_SQUARE = 10;
export const facadeCutCost = (short: number) => (short > 0 ? FACADE_CUT_COST + FACADE_CUT_COST_PER_SQUARE * short : 0);

/** An axis-aligned rectangle in the engines' frame (u along the building, v across). */
type URect = { u0: number; u1: number; v0: number; v1: number };

/**
 * The facade an apartment made of `rects` would have, read off the frame's
 * outer lines (the contour's bounding box): what an engine can know before
 * the outline exists. Runs are taken as closed at both ends.
 */
export function rectsFrontage(rects: URect[], frame: { U0: number; U1: number; V0: number; V1: number }): Frontage {
  const eps = 1e-6;
  const on: Record<"V0" | "V1" | "U0" | "U1", [number, number][]> = { V0: [], V1: [], U0: [], U1: [] };
  for (const r of rects) {
    if (r.u1 - r.u0 <= eps || r.v1 - r.v0 <= eps) continue;
    if (Math.abs(r.v0 - frame.V0) < eps) on.V0.push([r.u0, r.u1]);
    if (Math.abs(r.v1 - frame.V1) < eps) on.V1.push([r.u0, r.u1]);
    if (Math.abs(r.u0 - frame.U0) < eps) on.U0.push([r.v0, r.v1]);
    if (Math.abs(r.u1 - frame.U1) < eps) on.U1.push([r.v0, r.v1]);
  }
  const runs: (FacadeRun & { along: "u" | "v" })[] = [];
  for (const [side, spans] of Object.entries(on)) {
    spans.sort((a, b) => a[0] - b[0]);
    let cur: [number, number] | null = null;
    const flush = () => cur && runs.push({ length: Math.round((cur[1] - cur[0]) / S), open: 0, along: side[0] === "V" ? "u" : "v" });
    for (const s of spans) {
      if (cur && s[0] <= cur[1] + eps) cur[1] = Math.max(cur[1], s[1]);
      else {
        flush();
        cur = [s[0], s[1]];
      }
    }
    flush();
  }
  const live = rects.filter((r) => r.u1 - r.u0 > eps && r.v1 - r.v0 > eps);
  const extent = (along: "u" | "v") =>
    live.length === 0
      ? 0
      : along === "u"
        ? Math.round((Math.max(...live.map((r) => r.v1)) - Math.min(...live.map((r) => r.v0))) / S)
        : Math.round((Math.max(...live.map((r) => r.u1)) - Math.min(...live.map((r) => r.u0))) / S);
  return { runs: runs.map(({ length, open }) => ({ length, open })), depth: runs.length === 1 ? extent(runs[0].along) : 0 };
}
