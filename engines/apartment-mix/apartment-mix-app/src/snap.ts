import polygonClipping from "polygon-clipping";
import type { ApartmentType, Point2D, Shape, SupportPoint } from "./types";
import { GRID_STEP } from "./types";
import type { FloorLayout, PlacedUnit } from "./layout";
import { MIN_UNIT_SPAN, MIN_UNIT_WIDTH, bandSlack } from "./layout";
import { boundingBox, polygonCentroid } from "./geometry";
import { FACADE_RULE, facadeFault } from "./frontage";

/**
 * Support snapping — a post-process over the floors of one building.
 *
 * The external columns carrying the add-on stand on the facade line. A wall
 * that meets the facade should land on one of them. The engines only bias
 * their seams toward the columns; here the finished plans are corrected:
 *
 *   1. a wall ending on a facade within SNAP_REACH_CELLS of a column, and on
 *      no column itself, slides onto it — the strip between old and new
 *      position changes hands between the two flanking apartments;
 *   2. a column is "served" once any floor has a wall on it (an apartment
 *      seam, a core flank, or the building's own corner) — served columns
 *      need nothing more from the other floors;
 *   3. a wall already standing on a column that another floor serves as
 *      well may leave it for a still-unserved column within reach;
 *   4. a wall may move only from the facade down to the corridor line (or a
 *      cross wall it meets), leaving a zig-zag, when the whole wall cannot;
 *   5. two neighbouring apartments may change places when their shared wall
 *      then lands on a column — each must fit the other's band;
 *   6. last resort: a move that takes an apartment out of its band is still
 *      made when both apartments land in some type's band — the smallest
 *      such change wins, and the unit is re-typed (a 3r becomes a 2r).
 *
 * A front door in the way of a move slides along its core or corridor face
 * into the frontage the unit keeps; when that face keeps no door width, the
 * door moves to the nearest other corridor wall or core lobby face the unit
 * still touches. A move that leaves no door width anywhere is refused.
 *
 * All three are one greedy loop: every legal move is scored by the change
 * in the number of served columns, the best positive move is applied, and
 * the loop repeats until nothing improves. Moves keep every apartment part
 * at least MIN_UNIT_WIDTH wide and MIN_UNIT_SPAN overall, never push an
 * apartment out of its area band, and never touch a front door.
 */

const S = GRID_STEP;
const EPS = 1e-6;
/** A wall this many grid cells from a column may slide onto it. */
export const SNAP_REACH_CELLS = 3;
/** Two neighbours may change places when that puts their wall on a column up to this far away. */
export const SWAP_REACH_CELLS = 12;
/** An unserved column this many cells from the nearest wall has room for a partition later. */
export const FREE_CELLS = 5;
/** A wall end this close to a column counts as standing on it. */
const HIT_TOLERANCE = S / 4;
/** Parts this many grid rows deep or shallower are outline steps (corridor stubs), not rooms — exempt from the width rule. */
const STUB_ROWS = 3;
/**
 * A zig-zag (a wall moved only from the facade down to a corridor or cross
 * line) leaves a step of at most SNAP_REACH_CELLS (1.875 m) in the party
 * wall: a Z an architect redraws. Off: walls move whole or not at all.
 */
export const ALLOW_ZIGZAG = false;
/** A wall piece shorter than this at the end of a wall is a hook (a 0.625 m tooth), not a wall. */
const HOOK = 1.2;

type Pair = [number, number];
type Ring = Pair[];
type Poly = Ring[];
type MultiPoly = Poly[];

// ─── Polygon plumbing ─────────────────────────────────────────────────────────

function toRing(points: Point2D[]): Ring {
  const ring = points.map((p) => [p.x, p.y] as Pair);
  const [first] = ring;
  const last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
  return ring;
}

function ringArea(ring: Ring): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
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

function safeOp(op: "union" | "difference" | "intersection", a: MultiPoly, b: MultiPoly): MultiPoly | null {
  try {
    return polygonClipping[op](a, b) as MultiPoly;
  } catch {
    return null;
  }
}

/** A unit's rings as one multipolygon (rings are unioned; units have no holes). */
function toMulti(rings: Point2D[][]): MultiPoly {
  const polys: MultiPoly = rings.filter((r) => r.length >= 3).map((r) => [toRing(r)]);
  if (polys.length <= 1) return polys;
  let acc: MultiPoly = [polys[0]];
  for (const p of polys.slice(1)) acc = safeOp("union", acc, [p]) ?? [...acc, p];
  return acc;
}

function rectPoly(x0: number, x1: number, y0: number, y1: number): MultiPoly {
  return [
    [
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, y0],
      ],
    ],
  ];
}

function pointInRing(p: Point2D, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInMulti(p: Point2D, mp: MultiPoly): boolean {
  return mp.some((poly) => pointInRing(p, poly[0]) && !poly.slice(1).some((hole) => pointInRing(p, hole)));
}

/** Corners of a multipolygon after dropping collinear points. */
function cornerCount(mp: MultiPoly): number {
  let n = 0;
  for (const poly of mp) {
    for (const ring of poly) {
      const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[(i + pts.length - 1) % pts.length];
        const b = pts[i];
        const c = pts[(i + 1) % pts.length];
        if (Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) > EPS) n++;
      }
    }
  }
  return n;
}

/**
 * Edges of a unit's outline shorter than HOOK, collinear points merged, that
 * lie on no exterior or core wall: the hooks and teeth a move may not add.
 */
function hookCount(mp: MultiPoly, exterior: Wall[]): number {
  let n = 0;
  for (const poly of mp) {
    for (const ring of poly) {
      const raw = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
      const pts = raw.filter((b, i) => {
        const a = raw[(i + raw.length - 1) % raw.length];
        const c = raw[(i + 1) % raw.length];
        return Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) > EPS;
      });
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= HOOK - EPS) continue;
        const m = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
        if (exterior.some((w) => onWall(m, w))) continue;
        n++;
      }
    }
  }
  return n;
}

// ─── Walls and facades ────────────────────────────────────────────────────────

/** An axis-aligned segment: `axis` is the coordinate that stays constant. */
type Wall = { axis: "x" | "y"; c: number; lo: number; hi: number; everywhere?: boolean };

function wallsOf(rings: Point2D[][]): Wall[] {
  const out: Wall[] = [];
  for (const ring of rings) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % n];
      if (Math.abs(p.x - q.x) < EPS && Math.abs(p.y - q.y) < EPS) continue;
      if (Math.abs(p.x - q.x) < EPS) out.push({ axis: "x", c: p.x, lo: Math.min(p.y, q.y), hi: Math.max(p.y, q.y) });
      else if (Math.abs(p.y - q.y) < EPS) out.push({ axis: "y", c: p.y, lo: Math.min(p.x, q.x), hi: Math.max(p.x, q.x) });
    }
  }
  return out;
}

/** Is `p` on the wall (within tolerance)? */
function onWall(p: Point2D, w: Wall, tol = EPS): boolean {
  const fixed = w.axis === "x" ? p.x : p.y;
  const along = w.axis === "x" ? p.y : p.x;
  return Math.abs(fixed - w.c) < tol && along >= w.lo - tol && along <= w.hi + tol;
}

function endpoints(w: Wall): Point2D[] {
  return w.axis === "x"
    ? [
        { x: w.c, y: w.lo },
        { x: w.c, y: w.hi },
      ]
    : [
        { x: w.lo, y: w.c },
        { x: w.hi, y: w.c },
      ];
}

function midpoint(w: Wall): Point2D {
  const m = (w.lo + w.hi) / 2;
  return w.axis === "x" ? { x: w.c, y: m } : { x: m, y: w.c };
}

/**
 * A seam: a wall between two apartments with at least one end on a facade
 * (a contour edge perpendicular to it). `ends` lists those facade ends.
 */
type Seam = { wall: Wall; ends: Point2D[] };

function seamsOf(units: MultiPoly[], facades: Wall[], exterior: Wall[]): Seam[] {
  const seen = new Set<string>();
  const seams: Seam[] = [];
  for (const mp of units) {
    for (const w of wallsOf(multiPolyToPoints(mp))) {
      const key = `${w.axis}:${w.c.toFixed(4)}:${w.lo.toFixed(4)}:${w.hi.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // Exterior and core walls are not seams — nothing to slide.
      if (exterior.some((e) => e.axis === w.axis && onWall(midpoint(w), e))) continue;
      const ends = endpoints(w).filter((e) => facades.some((f) => f.axis !== w.axis && onWall(e, f)));
      if (ends.length > 0) seams.push({ wall: w, ends });
    }
  }
  return seams;
}

// ─── Coverage ─────────────────────────────────────────────────────────────────

export type SupportCoverage = {
  /** Per floor: ids of the columns a wall of that floor stands on. */
  hitOnFloor: Set<string>[];
  /** Columns with a wall on at least one floor (corners and core flanks count everywhere). */
  served: Set<string>;
  /** Columns no floor serves. */
  unserved: Set<string>;
  /**
   * Unserved columns with an apartment wall closer than FREE_CELLS along the
   * facade on every floor — too near for a room, too far to snap. The other
   * unserved columns have room for a partition wall later on some floor.
   */
  awkward: Set<string>;
};

const near = (a: Point2D, b: Point2D) => Math.abs(a.x - b.x) < HIT_TOLERANCE && Math.abs(a.y - b.y) < HIT_TOLERANCE;

function coverage(
  floors: MultiPoly[][],
  points: SupportPoint[],
  fixedPoints: Point2D[],
  facades: Wall[],
  exterior: Wall[],
  /** Seams per floor when the caller already has them. */
  seams?: Seam[][],
): SupportCoverage {
  // Structure every floor shares: the building's corners and the core flanks.
  const always = new Set(points.filter((p) => fixedPoints.some((q) => near(p, q))).map((p) => p.id));
  const endsOnFloor = floors.map((units, f) => [...fixedPoints, ...(seams?.[f] ?? seamsOf(units, facades, exterior)).flatMap((s) => s.ends)]);
  const hitOnFloor = endsOnFloor.map((ends) => {
    const hit = new Set(always);
    for (const e of ends) for (const p of points) if (near(p, e)) hit.add(p.id);
    return hit;
  });
  const served = new Set<string>();
  for (const h of hitOnFloor) for (const id of h) served.add(id);
  const unserved = new Set(points.filter((p) => !served.has(p.id)).map((p) => p.id));
  const awkward = new Set<string>();
  for (const p of points) {
    if (!unserved.has(p.id)) continue;
    const facade = facades.find((f) => onWall(p, f, HIT_TOLERANCE));
    if (!facade) continue;
    const along = (q: Point2D) => (facade.axis === "y" ? q.x : q.y);
    const roomOn = (ends: Point2D[]) =>
      Math.min(...ends.filter((e) => onWall(e, facade, HIT_TOLERANCE)).map((e) => Math.abs(along(e) - along(p)))) >= FREE_CELLS * S - EPS;
    if (!endsOnFloor.some(roomOn)) awkward.add(p.id);
  }
  return { hitOnFloor, served, unserved, awkward };
}

// ─── Moves ────────────────────────────────────────────────────────────────────

type MoveKind = "slide" | "zigzag" | "swap" | "slide-retype" | "zigzag-retype";

type Move = {
  floor: number;
  seam: Seam;
  kind: MoveKind;
  /** Signed shift across the wall, m. */
  d: number;
  loser: number;
  gainer: number;
  loserNew: MultiPoly;
  gainerNew: MultiPoly;
  /** Served columns gained minus lost. */
  delta: number;
  /** Corners added to the two outlines together. */
  corners: number;
  /** Area that changes hands, m². */
  cost: number;
  /** Front doors relocated by the move (unit index → new entrance). */
  doors: Map<number, PlacedUnit["entrance"]>;
};

type Entrance = NonNullable<PlacedUnit["entrance"]>;

/**
 * The door of `u`, moved along its face so it sits on the frontage `mp` (the
 * unit after the move) still shares with that face. `faces` are the core and
 * corridor walls of the floor. Null when no stretch of DOOR_WIDTH remains.
 */
function relocateDoor(door: Entrance, mp: MultiPoly, faces: Wall[]): Entrance | null {
  const horizontal = Math.abs(door.a.y - door.b.y) < EPS;
  const faceAxis: "x" | "y" = horizontal ? "y" : "x";
  const mid = { x: (door.a.x + door.b.x) / 2, y: (door.a.y + door.b.y) / 2 };
  const face = faces.find((w) => w.axis === faceAxis && onWall(mid, w, HIT_TOLERANCE));
  if (!face) return null;
  const width = Math.hypot(door.b.x - door.a.x, door.b.y - door.a.y);
  // The unit's extent along the face, sampled just inside it.
  const probe = face.c + (horizontal ? door.inward.y : door.inward.x) * (S / 2);
  const along = (p: Point2D) => (horizontal ? p.x : p.y);
  const spans = rowIntervals(mp, horizontal ? "x" : "y", probe)
    .map(([a, b]): [number, number] => [Math.max(a, face.lo), Math.min(b, face.hi)])
    .filter(([a, b]) => b - a >= width - EPS);
  if (spans.length === 0) return null;
  const m = along(mid);
  spans.sort((p, q) => Math.abs((p[0] + p[1]) / 2 - m) - Math.abs((q[0] + q[1]) / 2 - m));
  const [lo, hi] = spans[0];
  const start = Math.min(hi - width, Math.max(lo, Math.min(along(door.a), along(door.b))));
  const flip = along(door.a) > along(door.b);
  const p0 = start;
  const p1 = start + width;
  const at = (t: number): Point2D => (horizontal ? { x: t, y: door.a.y } : { x: door.a.x, y: t });
  return { a: at(flip ? p1 : p0), b: at(flip ? p0 : p1), inward: door.inward };
}

/**
 * When the door's own face keeps no door width, the door moves to another
 * entrance face `mp` still touches — a corridor wall or a core's lobby face
 * (`faces`) — at the stretch nearest to where it was. Null when the unit
 * keeps no door width on any of them.
 */
function relocateDoorToFace(door: Entrance, mp: MultiPoly, faces: Wall[]): Entrance | null {
  const width = Math.hypot(door.b.x - door.a.x, door.b.y - door.a.y);
  const mid = { x: (door.a.x + door.b.x) / 2, y: (door.a.y + door.b.y) / 2 };
  let best: { dist: number; entrance: Entrance } | null = null;
  for (const face of faces) {
    const along = face.axis === "y" ? mid.x : mid.y;
    // The unit lies on one side of the face; the other side is circulation.
    for (const side of [1, -1] as const) {
      const spans = rowIntervals(mp, face.axis === "y" ? "x" : "y", face.c + (side * S) / 2)
        .map(([a, b]): [number, number] => [Math.max(a, face.lo), Math.min(b, face.hi)])
        .filter(([a, b]) => b - a >= width - EPS);
      for (const [lo, hi] of spans) {
        const start = Math.min(hi - width, Math.max(lo, along - width / 2));
        const at = (t: number): Point2D => (face.axis === "y" ? { x: t, y: face.c } : { x: face.c, y: t });
        const a = at(start);
        const b = at(start + width);
        const dist = Math.hypot((a.x + b.x) / 2 - mid.x, (a.y + b.y) / 2 - mid.y);
        if (!best || dist < best.dist) {
          best = { dist, entrance: { a, b, inward: face.axis === "y" ? { x: 0, y: side } : { x: side, y: 0 } } };
        }
      }
    }
  }
  return best?.entrance ?? null;
}

const KIND_RANK: Record<MoveKind, number> = { slide: 0, swap: 1, zigzag: 2, "slide-retype": 3, "zigzag-retype": 4 };
const isRetype = (k: MoveKind) => k === "slide-retype" || k === "zigzag-retype";

function bandStateOf(typeId: string, wf: number, geoArea: number, types: ApartmentType[]): { under: number; over: number } | null {
  const t = types.find((x) => x.id === typeId);
  if (!t) return null;
  const net = geoArea / wf;
  return { under: Math.max(0, t.minArea - bandSlack(t.minArea) - net), over: Math.max(0, net - t.maxArea - bandSlack(t.maxArea)) };
}

const wallFactorOf = (u: PlacedUnit) => (u.area > EPS ? u.geometricArea / u.area : 1);

function bandState(u: PlacedUnit, geoArea: number, types: ApartmentType[]) {
  return bandStateOf(u.typeId, wallFactorOf(u), geoArea, types);
}

/**
 * The type a unit of this area will carry once the catalog re-types it
 * (catalog.ts, retypeUnits): its own while inside its band, else the
 * nearest band's.
 */
function typeAfterRetype(u: PlacedUnit, geoArea: number, types: ApartmentType[]): string {
  const st = bandState(u, geoArea, types);
  if (!st || (st.under <= EPS && st.over <= EPS)) return u.typeName;
  const net = geoArea / wallFactorOf(u);
  const distance = (t: ApartmentType) => Math.max(0, t.minArea - bandSlack(t.minArea) - net, net - t.maxArea - bandSlack(t.maxArea));
  const fits = [...types].sort((a, b) => distance(a) - distance(b) || Math.abs(a.targetArea - net) - Math.abs(b.targetArea - net));
  return fits[0]?.name ?? u.typeName;
}

/**
 * Inside intervals of `mp` along `axis` on the line through `at` (rectilinear
 * polygons: sorted crossings pair up). axis "x" scans a horizontal line.
 */
function rowIntervals(mp: MultiPoly, axis: "x" | "y", at: number): [number, number][] {
  const xs: number[] = [];
  for (const poly of mp) {
    for (const ring of poly) {
      for (let i = 0; i < ring.length - 1; i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[i + 1];
        // Edges perpendicular to the scan line: constant along `axis`.
        const c = axis === "x" ? ax : ay;
        const c2 = axis === "x" ? bx : by;
        if (Math.abs(c - c2) > EPS) continue;
        const lo = Math.min(axis === "x" ? ay : ax, axis === "x" ? by : bx);
        const hi = Math.max(axis === "x" ? ay : ax, axis === "x" ? by : bx);
        if (lo <= at && at < hi) xs.push(c);
      }
    }
  }
  xs.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > EPS) out.push([xs[i], xs[i + 1]]);
  return out;
}

/**
 * Total depth (m) of room-deep parts narrower than MIN_UNIT_WIDTH: the unit
 * is scanned one grid row at a time across `axis`; a narrow interval that
 * persists over more than STUB_ROWS consecutive rows is a narrow room, a
 * shorter one is a step in the outline.
 */
function narrowDepth(mp: MultiPoly, axis: "x" | "y"): number {
  const pts = multiPolyToPoints(mp).flat();
  if (pts.length === 0) return 0;
  const box = boundingBox(pts);
  const from = axis === "x" ? box.minY : box.minX;
  const to = axis === "x" ? box.maxY : box.maxX;
  const runs = new Map<string, number>();
  let total = 0;
  const close = (key: string) => {
    const n = runs.get(key) ?? 0;
    if (n > STUB_ROWS) total += n * S;
    runs.delete(key);
  };
  for (let r = from; r < to - EPS; r += S) {
    const seen = new Set<string>();
    for (const [a, b] of rowIntervals(mp, axis, r + S / 2)) {
      if (b - a >= MIN_UNIT_WIDTH - EPS) continue;
      const key = `${a.toFixed(3)}:${b.toFixed(3)}`;
      seen.add(key);
      runs.set(key, (runs.get(key) ?? 0) + 1);
    }
    for (const key of [...runs.keys()]) if (!seen.has(key)) close(key);
  }
  for (const key of [...runs.keys()]) close(key);
  return total;
}

function spanOf(mp: MultiPoly, axis: "x" | "y"): number {
  const box = boundingBox(multiPolyToPoints(mp).flat());
  return axis === "x" ? box.maxX - box.minX : box.maxY - box.minY;
}

/**
 * The seams of a floor plus their zig-zag variants: a seam with a facade end
 * may move only from that end down to a `level` — a corridor or core line,
 * or a cross wall that meets it — leaving the rest of the wall in place.
 */
function moveCandidates(_units: MultiPoly[], seams: Seam[], levels: Wall[]): { seam: Seam; kind: MoveKind }[] {
  const out: { seam: Seam; kind: MoveKind }[] = [];
  for (const seam of seams) {
    out.push({ seam, kind: "slide" });
    const w = seam.wall;
    const cuts = new Set<number>();
    for (const l of levels) {
      if (l.axis === w.axis) continue;
      // Corridor and core lines cut anywhere; a cross wall only where it meets the seam.
      if ((l.lo - HIT_TOLERANCE > w.c || l.hi + HIT_TOLERANCE < w.c) && !l.everywhere) continue;
      // Both the part that moves and the part that stays must be room-deep:
      // a stub shorter than STUB_ROWS left behind is a tooth, not a wall.
      if (l.c >= w.lo + STUB_ROWS * S - EPS && l.c <= w.hi - STUB_ROWS * S + EPS) cuts.add(Math.round(l.c / S) * S);
    }
    if (!ALLOW_ZIGZAG) continue;
    for (const cut of cuts) {
      for (const e of seam.ends) {
        const atLo = Math.abs((w.axis === "x" ? e.y : e.x) - w.lo) < EPS;
        const part: Wall = atLo ? { ...w, hi: cut } : { ...w, lo: cut };
        out.push({ seam: { wall: part, ends: [e] }, kind: "zigzag" });
      }
    }
  }
  return out;
}

// ─── Entry point ──────────────────────────────────────────────────────────────

export type SnapResult = {
  floors: FloorLayout[];
  coverage: SupportCoverage;
  /** Walls moved onto a column. */
  moved: number;
  /** Neighbouring apartments that changed places so their wall meets a column. */
  swapped: number;
};

export function snapToSupports(
  floors: FloorLayout[],
  points: SupportPoint[],
  contours: Shape[],
  cores: Shape[],
  types: ApartmentType[],
  /** Diagnostics: called with a line per candidate move that scored but was refused. */
  trace?: (line: string) => void,
): SnapResult {
  const contourWalls = contours.flatMap((c) => wallsOf([c.points]));
  const exterior = [...contourWalls, ...cores.flatMap((c) => wallsOf([c.points]))];
  // Facades: the contour edges that carry columns.
  const facades = contourWalls.filter((w) => points.some((p) => onWall(p, w, HIT_TOLERANCE)));
  const geos = floors.map((fl) => fl.units.map((u) => toMulti(u.rings)));
  const metas = floors.map((fl) => fl.units.map((u) => ({ ...u })));
  /** Polygon area of every unit as it came in — reported areas move by the difference. */
  const area0 = geos.map((units) => units.map(multiPolyArea));
  const touched = floors.map((fl) => fl.units.map(() => false));
  /** Units a band-relaxing move changed — their band flags are re-derived so re-typing picks them up. */
  const relaxed = floors.map((fl) => fl.units.map(() => false));
  const fixedPoints = [...contours.flatMap((c) => c.points), ...cores.flatMap((c) => c.points)];
  // Lines a zig-zag may turn on: corridor and core edges (anywhere along the
  // floor), and the cross walls of the units themselves (where they meet).
  const coreLines = cores.flatMap((c) => wallsOf([c.points])).map((w) => ({ ...w, everywhere: true }));
  const levelsOf = (f: number): Wall[] => [
    ...coreLines,
    ...wallsOf(floors[f].corridors ?? []).map((w) => ({ ...w, everywhere: true })),
    ...geos[f].flatMap((mp) => wallsOf(multiPolyToPoints(mp))),
  ];
  /** Faces a front door can sit on: core and corridor edges. */
  const faceWalls = (f: number): Wall[] => [...coreLines, ...wallsOf(floors[f].corridors ?? [])];
  /**
   * Faces a door may move to when its own face is lost: the corridor walls
   * and each core's lobby face — the core edges off the contour that run
   * parallel to the facade the core stands on (not its flanks, which back
   * onto the stair).
   */
  const lobbyFaces = cores.flatMap((c) => {
    const ws = wallsOf([c.points]);
    const onContour = ws.filter((w) => contourWalls.some((cw) => cw.axis === w.axis && Math.abs(cw.c - w.c) < EPS));
    return ws.filter((w) => !onContour.includes(w) && onContour.some((o) => o.axis === w.axis));
  });
  const entranceFaces = (f: number): Wall[] => [...wallsOf(floors[f].corridors ?? []), ...lobbyFaces];
  let moved = 0;
  let swapped = 0;
  // The facade rule (frontage.ts): whether each unit passes as it stands,
  // judged once and forgotten when a move changes the unit.
  const outlines = contours.map((c) => c.points);
  const passing: (boolean | undefined)[][] = floors.map((fl) => fl.units.map(() => undefined));
  const passesNow = (f: number, i: number): boolean =>
    (passing[f][i] ??= facadeFault(multiPolyToPoints(geos[f][i]), metas[f][i].typeName, outlines) === null);

  const empty = (): SupportCoverage => ({
    hitOnFloor: floors.map(() => new Set()),
    served: new Set(),
    unserved: new Set(),
    awkward: new Set(),
  });
  if (points.length === 0 || facades.length === 0 || floors.length === 0) {
    return { floors, coverage: empty(), moved: 0, swapped: 0 };
  }

  const columnAt = (p: Point2D) => points.find((q) => near(p, q)) ?? null;

  /** Build and validate one move; null when it is illegal. */
  /** Seams of every floor, recomputed once per pass. */
  let seamsNow: Seam[][] = [];
  const tryMove = (f: number, seam: Seam, kind: MoveKind, d: number, cov: SupportCoverage, minDelta = 1): Move | null => {
    const w = seam.wall;
    const shifted = (p: Point2D): Point2D => (w.axis === "x" ? { x: p.x + d, y: p.y } : { x: p.x, y: p.y + d });
    // Score: columns gained vs. columns left without a wall on any floor.
    let delta = 0;
    for (const e of seam.ends) {
      const to = columnAt(shifted(e));
      if (to && !cov.served.has(to.id)) delta += 1;
      const from = columnAt(e);
      if (from) {
        // Lost unless something else serves it: another floor, or another wall of this floor.
        const elsewhere = cov.hitOnFloor.some((h, g) => g !== f && h.has(from.id));
        const sameWall = (s: Seam) => s.wall.axis === w.axis && Math.abs(s.wall.c - w.c) < EPS && s.ends.some((x) => near(x, e));
        const ownOther = seamsNow[f].some((s) => !sameWall(s) && s.ends.some((x) => near(x, from)));
        const fixedPt = fixedPoints.some((q) => near(q, from));
        if (!elsewhere && !ownOther && !fixedPt) delta -= 1;
      }
    }
    if (delta < minDelta) return null;
    const refuse = (why: string): null => {
      trace?.(`floor ${f + 1} ${kind} d=${d} wall ${w.axis}=${w.c} [${w.lo},${w.hi}] delta ${delta}: ${why}`);
      return null;
    };

    const units = geos[f];
    const mid = midpoint(w);
    const probeIn = w.axis === "x" ? { x: w.c + (Math.sign(d) * S) / 2, y: mid.y } : { x: mid.x, y: w.c + (Math.sign(d) * S) / 2 };
    const back = (Math.sign(d) * S) / 2;
    const probeOut = w.axis === "x" ? { x: w.c - back, y: mid.y } : { x: mid.x, y: w.c - back };
    const loser = units.findIndex((mp) => pointInMulti(probeIn, mp));
    const gainer = units.findIndex((mp) => pointInMulti(probeOut, mp));
    if (loser < 0 || gainer < 0 || loser === gainer) return refuse(`no two units across (loser ${loser}, gainer ${gainer})`);

    const strip =
      w.axis === "x" ? rectPoly(Math.min(w.c, w.c + d), Math.max(w.c, w.c + d), w.lo, w.hi) : rectPoly(w.lo, w.hi, Math.min(w.c, w.c + d), Math.max(w.c, w.c + d));
    const stripArea = multiPolyArea(strip);
    const owned = safeOp("intersection", units[loser], strip);
    if (!owned || multiPolyArea(owned) < stripArea - 1e-4) return refuse("strip not wholly the loser's");

    const loserNew = safeOp("difference", units[loser], strip);
    const gainerNew = safeOp("union", units[gainer], strip);
    if (!loserNew || !gainerNew || loserNew.length !== units[loser].length || gainerNew.length !== units[gainer].length) return refuse("outline would split");

    // A front door in the way slides along its face into the frontage the
    // unit keeps; when the strip swallows a door's face or no door width is
    // left, the move is off.
    const doors = new Map<number, PlacedUnit["entrance"]>();
    // A door stays valid only while its whole opening lies on the new outline.
    const doorClash = (u: PlacedUnit, mp: MultiPoly) => {
      if (!u.entrance) return false;
      const walls = wallsOf(multiPolyToPoints(mp));
      const m = { x: (u.entrance.a.x + u.entrance.b.x) / 2, y: (u.entrance.a.y + u.entrance.b.y) / 2 };
      return ![u.entrance.a, m, u.entrance.b].every((p) => walls.some((wl) => onWall(p, wl, HIT_TOLERANCE)));
    };
    for (const [idx, mp] of [[loser, loserNew], [gainer, gainerNew]] as [number, MultiPoly][]) {
      const u = metas[f][idx];
      if (!doorClash(u, mp)) continue;
      const moved =
        relocateDoor(u.entrance as Entrance, mp, faceWalls(f)) ?? relocateDoorToFace(u.entrance as Entrance, mp, entranceFaces(f));
      if (!moved) return refuse(`door of unit ${idx} cannot move`);
      doors.set(idx, moved);
    }

    // Width rules: neither outline may gain a room-deep part narrower than
    // MIN_UNIT_WIDTH — the loser by shrinking, the gainer by a sliver stuck on.
    if (narrowDepth(loserNew, w.axis) > narrowDepth(units[loser], w.axis) + EPS) return refuse("loser gets a narrow part");
    if (narrowDepth(gainerNew, w.axis) > narrowDepth(units[gainer], w.axis) + EPS) return refuse("gainer gets a narrow part");
    // Nor a hook: a move that leaves a wall piece under HOOK at a wall end
    // (a 0.625 m tooth in a party or corridor wall) is off.
    if (hookCount(loserNew, exterior) + hookCount(gainerNew, exterior) > hookCount(units[loser], exterior) + hookCount(units[gainer], exterior))
      return refuse("leaves a hook");
    // A double-aspect unit (touching both facades) needs MIN_UNIT_SPAN overall; a one-row unit only the part width.
    const sides = contourWalls.filter((cw) => cw.axis !== w.axis && multiPolyToPoints(loserNew).flat().some((p) => onWall(p, cw, HIT_TOLERANCE)));
    const twoSided = new Set(sides.map((cw) => cw.c.toFixed(4))).size >= 2;
    if (spanOf(loserNew, w.axis) < (twoSided ? MIN_UNIT_SPAN : MIN_UNIT_WIDTH) - EPS) return refuse("loser too narrow overall");

    const L = metas[f][loser];
    const G = metas[f][gainer];
    if (isRetype(kind)) {
      // Out of its own band is allowed; out of every band is not.
      const fitsAny = (wf: number, geo: number) => types.some((t) => {
        const st = bandStateOf(t.id, wf, geo, types);
        return !!st && st.under <= EPS && st.over <= EPS;
      });
      if (!fitsAny(wallFactorOf(L), multiPolyArea(loserNew)) || !fitsAny(wallFactorOf(G), multiPolyArea(gainerNew))) return refuse("no band fits");
    } else if (kind === "swap") {
      // The two apartments change places: each must sit inside the other's band.
      const a = bandStateOf(G.typeId, wallFactorOf(L), multiPolyArea(loserNew), types);
      const b = bandStateOf(L.typeId, wallFactorOf(G), multiPolyArea(gainerNew), types);
      if (!a || !b || a.under > EPS || a.over > EPS || b.under > EPS || b.over > EPS) return refuse("swap leaves a band");
      // Only whole rooms swap: both must be plain neighbours across this one wall.
      if (G.typeId === L.typeId) return null;
    } else {
      // Area bands: no new violation, no worse one.
      const worse = (u: PlacedUnit, before: MultiPoly, after: MultiPoly) => {
        const b = bandState(u, multiPolyArea(before), types);
        const a = bandState(u, multiPolyArea(after), types);
        if (!a || !b) return false;
        return a.under > b.under + EPS || a.over > b.over + EPS;
      };
      if (worse(L, units[loser], loserNew) || worse(G, units[gainer], gainerNew)) return refuse("band worse");
    }

    // No move turns an apartment whose facade holds its rooms into one whose
    // facade does not, judged with the type it carries after the move.
    if (FACADE_RULE) {
      const typeAfter = (u: PlacedUnit, mp: MultiPoly, other: PlacedUnit) =>
        kind === "swap" ? other.typeName : isRetype(kind) ? typeAfterRetype(u, multiPolyArea(mp), types) : u.typeName;
      if (passesNow(f, loser) && facadeFault(multiPolyToPoints(loserNew), typeAfter(L, loserNew, G), outlines)) return refuse("loser loses its facade");
      if (passesNow(f, gainer) && facadeFault(multiPolyToPoints(gainerNew), typeAfter(G, gainerNew, L), outlines)) return refuse("gainer loses its facade");
    }

    const corners = cornerCount(loserNew) + cornerCount(gainerNew) - cornerCount(units[loser]) - cornerCount(units[gainer]);
    return { floor: f, seam, kind, d, loser, gainer, loserNew, gainerNew, delta, corners, cost: stripArea, doors };
  };

  const better = (m: Move, b: Move | null) => {
    if (!b) return true;
    if (m.delta !== b.delta) return m.delta > b.delta;
    if (KIND_RANK[m.kind] !== KIND_RANK[b.kind]) return KIND_RANK[m.kind] < KIND_RANK[b.kind];
    // Among re-typing moves the smallest change wins; otherwise the cleaner outline.
    if (isRetype(m.kind) && Math.abs(m.cost - b.cost) > EPS) return m.cost < b.cost;
    if (m.corners !== b.corners) return m.corners < b.corners;
    return Math.abs(m.d) < Math.abs(b.d);
  };

  const slides: number[] = [];
  for (let k = 1; k <= SNAP_REACH_CELLS; k++) slides.push(k * S, -k * S);
  const swaps: number[] = [];
  for (let k = 1; k <= SWAP_REACH_CELLS; k++) swaps.push(k * S, -k * S);

  for (let pass = 0; pass < 60; pass++) {
    const cov = coverage(geos, points, fixedPoints, facades, exterior);
    if (cov.unserved.size === 0) break;
    let best: Move | null = null;
    seamsNow = geos.map((units) => seamsOf(units, facades, exterior));
    geos.forEach((units, f) => {
      for (const { seam, kind } of moveCandidates(units, seamsNow[f], levelsOf(f))) {
        for (const d of slides) {
          const m = tryMove(f, seam, kind, d, cov);
          if (m && better(m, best)) best = m;
          // Last resort: the same move with the band rule relaxed to "some band".
          const r = tryMove(f, seam, kind === "slide" ? "slide-retype" : "zigzag-retype", d, cov);
          if (r && better(r, best)) best = r;
        }
        // A whole wall may also land on a column by the two rooms swapping —
        // at any distance: a short slide can fail on the bands (one room too
        // big, the other too small) where the swap keeps both in band.
        if (kind === "slide") {
          for (const d of swaps) {
            const m = tryMove(f, seam, "swap", d, cov);
            if (m && better(m, best)) best = m;
          }
        }
      }
    });
    if (!best) break;
    const m: Move = best;
    geos[m.floor][m.loser] = m.loserNew;
    geos[m.floor][m.gainer] = m.gainerNew;
    touched[m.floor][m.loser] = true;
    touched[m.floor][m.gainer] = true;
    passing[m.floor][m.loser] = passing[m.floor][m.gainer] = undefined;
    for (const [idx, entrance] of m.doors) metas[m.floor][idx] = { ...metas[m.floor][idx], entrance };
    if (isRetype(m.kind)) {
      relaxed[m.floor][m.loser] = true;
      relaxed[m.floor][m.gainer] = true;
    }
    if (m.kind === "swap") {
      const L = metas[m.floor][m.loser];
      const G = metas[m.floor][m.gainer];
      const label = (u: PlacedUnit) => ({ typeId: u.typeId, typeName: u.typeName, color: u.color, targetArea: u.targetArea, briefArea: u.briefArea });
      metas[m.floor][m.loser] = { ...L, ...label(G), retypedFrom: undefined };
      metas[m.floor][m.gainer] = { ...G, ...label(L), retypedFrom: undefined };
      swapped++;
    }
    moved++;
  }

  // Second pass: columns still amber — no wall can reach them, yet a wall
  // sits within 4 grids on every floor. Moving that wall away to 5 grids on
  // one floor makes the column white (room for a partition later). Each
  // candidate is judged by the coverage it actually produces, so nothing
  // served is given up for it.
  const objective = (c: SupportCoverage) => 2 * c.served.size - c.awkward.size;
  for (let pass = 0; pass < 30; pass++) {
    const cov = coverage(geos, points, fixedPoints, facades, exterior);
    if (cov.awkward.size === 0) break;
    const base = objective(cov);
    seamsNow = geos.map((units) => seamsOf(units, facades, exterior));
    let best: { m: Move; gain: number } | null = null;
    const amber = points.filter((p) => cov.awkward.has(p.id));
    geos.forEach((units, f) => {
      for (const { seam, kind } of moveCandidates(units, seamsNow[f], levelsOf(f))) {
        // Only walls that crowd an amber column on their facade.
        const crowds = seam.ends.some((e) =>
          amber.some((p) => {
            const facade = facades.find((fw) => onWall(p, fw, HIT_TOLERANCE));
            if (!facade || !onWall(e, facade, HIT_TOLERANCE)) return false;
            const along = (q: Point2D) => (facade.axis === "y" ? q.x : q.y);
            return Math.abs(along(e) - along(p)) < FREE_CELLS * S - EPS;
          }),
        );
        if (!crowds) continue;
        for (const d of slides) {
          for (const k of [kind, kind === "slide" ? "slide-retype" : "zigzag-retype"] as MoveKind[]) {
            const m = tryMove(f, seam, k, d, cov, 0);
            if (!m) continue;
            const trial = geos.map((u) => u.slice());
            trial[m.floor][m.loser] = m.loserNew;
            trial[m.floor][m.gainer] = m.gainerNew;
            // Only the moved floor's seams change.
            const trialSeams = seamsNow.map((sm, g) => (g === m.floor ? seamsOf(trial[g], facades, exterior) : sm));
            const gain = objective(coverage(trial, points, fixedPoints, facades, exterior, trialSeams)) - base;
            if (gain > 0 && (!best || gain > best.gain || (gain === best.gain && better(m, best.m)))) best = { m, gain };
          }
        }
      }
    });
    if (!best) break;
    const m: Move = (best as { m: Move }).m;
    geos[m.floor][m.loser] = m.loserNew;
    geos[m.floor][m.gainer] = m.gainerNew;
    touched[m.floor][m.loser] = true;
    touched[m.floor][m.gainer] = true;
    passing[m.floor][m.loser] = passing[m.floor][m.gainer] = undefined;
    for (const [idx, entrance] of m.doors) metas[m.floor][idx] = { ...metas[m.floor][idx], entrance };
    if (isRetype(m.kind)) {
      relaxed[m.floor][m.loser] = true;
      relaxed[m.floor][m.gainer] = true;
    }
    moved++;
  }

  // Materialise the changed units.
  const out = floors.map((fl, f) => {
    let changed = false;
    const units = fl.units.map((u0, i) => {
      if (!touched[f][i]) return u0;
      const u = metas[f][i];
      const mp = geos[f][i];
      changed = true;
      // The engines' own area accounting, shifted by what changed hands.
      const geo = u0.geometricArea + multiPolyArea(mp) - area0[f][i];
      const wf = wallFactorOf(u0);
      const rings = multiPolyToPoints(mp);
      const net = geo / wf;
      const state = bandStateOf(u.typeId, wf, geo, types);
      let violations: string[];
      if (u.typeId !== u0.typeId || relaxed[f][i]) {
        // Swapped or moved out of band on purpose: judge the label from
        // scratch — a flag here makes the catalog re-type the unit.
        const t = types.find((x) => x.id === u.typeId);
        violations = u0.violations.filter((v) => !/minimum|maximum/.test(v));
        if (t && state && state.under > EPS) violations.push(`under its ${t.minArea.toFixed(0)} m² net minimum`);
        if (t && state && state.over > EPS) violations.push(`over its ${t.maxArea.toFixed(0)} m² net maximum`);
      } else {
        // A move never worsens a band (checked above); one that brings the
        // unit back inside its band clears the engine's flag.
        violations = u0.violations.filter(
          (v) => !(state && ((/minimum/.test(v) && state.under <= EPS) || (/maximum/.test(v) && state.over <= EPS))),
        );
      }
      return { ...u, rings, area: net, geometricArea: geo, centroid: polygonCentroid(rings[0] ?? [{ x: 0, y: 0 }]), violations };
    });
    return changed ? { ...fl, units } : fl;
  });

  return { floors: out, coverage: coverage(geos, points, fixedPoints, facades, exterior), moved, swapped };
}
