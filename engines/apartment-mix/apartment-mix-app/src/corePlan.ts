import type { Point2D, Program, Shape } from "./types";
import { GRID_STEP } from "./types";
import { boundingBox, distance } from "./geometry";

/**
 * Schematic plans of the stair / lift cores, by core type.
 *
 * Type 1 — "stair-wrap": the reference core (5.00 × 6.25 m). A lobby strip on
 * the corridor side, an L-shaped stair wrapping round one elevator, a service
 * room beside the shaft.
 *
 * Type 2 — "twin-lift": a flat core (5.625 × 3.125 m). One elevator on one
 * side, a hall in the middle that the lift and the corridor open onto, and a
 * straight two-flight stair with an eye between the flights along the long
 * side, landing at the far end. Being flat, it cannot serve apartments from
 * its flanks the way the deep core does, so it always carries a corridor
 * strip along its entry edge (see `coreAccessStrip`): apartments left, right
 * and above the strip open onto it.
 *
 * Both are drawn as labelled polylines in the core's local frame (u along the
 * entry edge, v from the entry edge to the facade) so the canvas and the JSON
 * export share one description. Only the stair width is fixed; everything
 * else scales with the core's actual outline.
 */

/** Clear stair width, m — fixed by the brief. */
export const STAIR_WIDTH = 1.2;
/** Tread depth, m — sets how many risers each run gets. */
export const TREAD = 0.28;
/** Elevator shaft wall thickness, m. */
export const SHAFT_WALL = 0.2;

export type CoreTypeId = "stair-wrap" | "twin-lift";

export type CoreType = {
  id: CoreTypeId;
  label: string;
  /** Along the corridor, m. */
  width: number;
  /** Corridor edge to facade, m. */
  depth: number;
  note: string;
};

export const CORE_TYPES: CoreType[] = [
  {
    id: "stair-wrap",
    label: "Type 1 · L-stair round one lift",
    width: 8 * GRID_STEP, // 5.00 m
    depth: 10 * GRID_STEP, // 6.25 m
    note: "Deep core: lobby on the corridor side, stair wrapping the elevator, service room beside the shaft.",
  },
  {
    id: "twin-lift",
    label: "Type 2 · flat: lift, hall, straight stair",
    width: 9 * GRID_STEP, // 5.625 m
    depth: 5 * GRID_STEP, // 3.125 m
    note: "Flat core: one elevator, a hall, a straight two-flight stair. Always carries a corridor strip along its entry edge.",
  },
];

export const DEFAULT_CORE_TYPE: CoreTypeId = "stair-wrap";

export function coreTypeOf(core: Shape): CoreType {
  return CORE_TYPES.find((t) => t.id === core.coreType) ?? CORE_TYPES[0];
}

/** Local frame of a core: u runs along the entry edge, v from entry to facade. */
export type CoreFrame = {
  origin: Point2D;
  fu: Point2D;
  fv: Point2D;
  /** Width along the entry edge, m. */
  width: number;
  /** Depth from entry edge to facade edge, m. */
  depth: number;
};

export type LocalPoint = { u: number; v: number };

/**
 * One drawn element of a core plan. Kinds:
 *   elevator-shaft, elevator-cab (closed rectangles), elevator-cross (one
 *   diagonal), elevator-door, entry-door (thick openings), service-room,
 *   stair-run (closed rectangles), tread, landing, lobby-line (thin lines),
 *   walking-line, walking-arrow (the arrowhead), walking-start (one point).
 */
export type PlanElement = { kind: string; points: LocalPoint[] };

export type CorePlan = {
  type: CoreTypeId;
  frame: CoreFrame;
  /** Where the core's label goes, local coords. */
  label: LocalPoint;
  elements: PlanElement[];
};

function distPointToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

function distToContours(p: Point2D, contours: Shape[]): number {
  let best = Infinity;
  for (const c of contours) {
    const pts = c.points;
    for (let i = 0; i < pts.length; i++) {
      best = Math.min(best, distPointToSegment(p, pts[i], pts[(i + 1) % pts.length]));
    }
  }
  return best;
}

function isRectangle(points: Point2D[]): boolean {
  if (points.length !== 4) return false;
  for (let i = 0; i < 4; i++) {
    const a = points[i];
    const b = points[(i + 1) % 4];
    const c = points[(i + 2) % 4];
    const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if (Math.abs(dot) > 1e-6) return false;
  }
  return true;
}

/**
 * The core's frame: the edge closest to a contour is the facade, the opposite
 * one the entry edge on the corridor side.
 */
export function coreFrame(core: Shape, contours: Shape[]): CoreFrame | null {
  const pts = core.points;
  if (!isRectangle(pts)) return null;
  let facade = 0;
  let bestScore = Infinity;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const d = contours.length ? distToContours(mid, contours) : 0;
    // Tie-break by screen-down y (larger y = lower on screen).
    const score = Math.round(d * 1000) - mid.y * 1e-3;
    if (score < bestScore) {
      bestScore = score;
      facade = i;
    }
  }
  const fa = pts[facade];
  const fb = pts[(facade + 1) % 4];
  const ea = pts[(facade + 2) % 4];
  const eb = pts[(facade + 3) % 4];
  const facadeMid = { x: (fa.x + fb.x) / 2, y: (fa.y + fb.y) / 2 };
  const entryMid = { x: (ea.x + eb.x) / 2, y: (ea.y + eb.y) / 2 };
  const depth = distance(entryMid, facadeMid);
  const width = distance(ea, eb);
  if (depth < 1e-6 || width < 1e-6) return null;
  const fv = { x: (facadeMid.x - entryMid.x) / depth, y: (facadeMid.y - entryMid.y) / depth };
  // u is v rotated so that, with the facade at the bottom of the screen, u runs left→right.
  const fu = { x: fv.y, y: -fv.x };
  const origin = { x: entryMid.x - (fu.x * width) / 2, y: entryMid.y - (fu.y * width) / 2 };
  return { origin, fu, fv, width, depth };
}

export function toWorld(frame: CoreFrame, u: number, v: number): Point2D {
  return {
    x: frame.origin.x + frame.fu.x * u + frame.fv.x * v,
    y: frame.origin.y + frame.fu.y * u + frame.fv.y * v,
  };
}

/**
 * The outline a core takes when it switches to `type`: the type's width and
 * depth, the facade edge kept in place, centred on the old core along it.
 * Falls back to the old outline when the core is not a rectangle.
 */
export function resizeCoreToType(core: Shape, contours: Shape[], type: CoreType): Point2D[] {
  const frame = coreFrame(core, contours);
  if (!frame) return core.points;
  const snap = (v: number) => Math.round(v / GRID_STEP) * GRID_STEP;
  const { fu, fv } = frame;
  // The core's edges must sit on the grid (the engines start their stripes at
  // the flanks, and support columns are grid points): snap the left edge and
  // the facade edge, then lay the type's width and depth out from there.
  const facadeLeft = toWorld(frame, frame.width / 2 - type.width / 2, frame.depth);
  const corner = { x: snap(facadeLeft.x), y: snap(facadeLeft.y) };
  const P = (u: number, v: number): Point2D => ({
    x: corner.x + fu.x * u + fv.x * v,
    y: corner.y + fu.y * u + fv.y * v,
  });
  // From the facade edge (v = 0 here) back toward the corridor by the depth.
  return [P(0, -type.depth), P(type.width, -type.depth), P(type.width, 0), P(0, 0)];
}

type Rect = { u0: number; v0: number; u1: number; v1: number };

const rectEl = (kind: string, r: Rect): PlanElement => ({
  kind,
  points: [
    { u: r.u0, v: r.v0 },
    { u: r.u1, v: r.v0 },
    { u: r.u1, v: r.v1 },
    { u: r.u0, v: r.v1 },
    { u: r.u0, v: r.v0 },
  ],
});
const segEl = (kind: string, a: LocalPoint, b: LocalPoint): PlanElement => ({ kind, points: [a, b] });

/** Elevator: outer shaft wall, inner cab, crossed diagonals, door on the side `door` faces. */
function elevator(shaft: Rect, door: "v-" | "v+" | "u-" | "u+"): PlanElement[] {
  const t = Math.min(SHAFT_WALL, (shaft.u1 - shaft.u0) / 6, (shaft.v1 - shaft.v0) / 6);
  const cab: Rect = { u0: shaft.u0 + t, v0: shaft.v0 + t, u1: shaft.u1 - t, v1: shaft.v1 - t };
  const out: PlanElement[] = [rectEl("elevator-shaft", shaft), rectEl("elevator-cab", cab)];
  out.push(segEl("elevator-cross", { u: cab.u0, v: cab.v0 }, { u: cab.u1, v: cab.v1 }));
  out.push(segEl("elevator-cross", { u: cab.u1, v: cab.v0 }, { u: cab.u0, v: cab.v1 }));
  const alongU = door === "v-" || door === "v+";
  const span = alongU ? cab.u1 - cab.u0 : cab.v1 - cab.v0;
  const doorW = Math.min(0.9, span * 0.6);
  const mid = alongU ? (shaft.u0 + shaft.u1) / 2 : (shaft.v0 + shaft.v1) / 2;
  const at = door === "v-" ? shaft.v0 : door === "v+" ? shaft.v1 : door === "u-" ? shaft.u0 : shaft.u1;
  out.push(
    alongU
      ? segEl("elevator-door", { u: mid - doorW / 2, v: at }, { u: mid + doorW / 2, v: at })
      : segEl("elevator-door", { u: at, v: mid - doorW / 2 }, { u: at, v: mid + doorW / 2 }),
  );
  return out;
}

/** Treads across a run: `along` is the direction of travel. */
function treads(run: Rect, along: "u" | "v", count: number): PlanElement[] {
  const out: PlanElement[] = [];
  for (let i = 1; i < count; i++) {
    if (along === "v") {
      const v = run.v0 + ((run.v1 - run.v0) * i) / count;
      out.push(segEl("tread", { u: run.u0, v }, { u: run.u1, v }));
    } else {
      const u = run.u0 + ((run.u1 - run.u0) * i) / count;
      out.push(segEl("tread", { u, v: run.v0 }, { u, v: run.v1 }));
    }
  }
  return out;
}

/** Walking line with start dot and arrowhead at the last point. */
function walk(points: LocalPoint[]): PlanElement[] {
  const n = points.length;
  const end = points[n - 1];
  const prev = points[n - 2];
  const len = Math.hypot(end.u - prev.u, end.v - prev.v) || 1;
  const du = (end.u - prev.u) / len;
  const dv = (end.v - prev.v) / len;
  const L = 0.3;
  const H = 0.13;
  const base = { u: end.u - du * L, v: end.v - dv * L };
  const a1 = { u: base.u - dv * H, v: base.v + du * H };
  const a2 = { u: base.u + dv * H, v: base.v - du * H };
  return [
    { kind: "walking-start", points: [points[0]] },
    { kind: "walking-line", points },
    { kind: "walking-arrow", points: [a1, end, a2] },
  ];
}

/** Type 1: lobby strip, L-stair round the elevator, service room. */
function stairWrapPlan(frame: CoreFrame): { label: LocalPoint; elements: PlanElement[] } | null {
  const { width: W, depth: D } = frame;
  const s = STAIR_WIDTH;
  if (W < s * 2.5 || D < s * 2.5) return null;
  const shaftW = 0.4 * W; // 2.0 m on the 5 m core
  const shaftD = 0.45 * D; // 2.8 m on the 6.25 m core
  const stairTop = D - s - shaftD;
  const lobbyDepth = Math.max(stairTop, 0);
  const shaft: Rect = { u0: s, v0: stairTop, u1: s + shaftW, v1: stairTop + shaftD };
  const room: Rect = { u0: s + shaftW, v0: stairTop, u1: W, v1: D - s };
  const run1: Rect = { u0: 0, v0: stairTop, u1: s, v1: D - s };
  const run2: Rect = { u0: s, v0: D - s, u1: s + shaftW, v1: D };
  const n1 = Math.max(3, Math.round(shaftD / TREAD));
  const n2 = Math.max(3, Math.round(shaftW / TREAD));
  const elements: PlanElement[] = [
    segEl("lobby-line", { u: 0, v: lobbyDepth }, { u: W, v: lobbyDepth }),
    ...elevator(shaft, "v-"),
    rectEl("service-room", room),
    rectEl("stair-run", run1),
    rectEl("stair-run", run2),
    ...treads(run1, "v", n1),
    ...treads(run2, "u", n2),
    // Landing edges: corner landing between the runs, the upper landing beyond
    // run 2, and the stair's open edge toward the lobby.
    segEl("landing", { u: run1.u0, v: run1.v1 }, { u: run1.u1, v: run1.v1 }),
    segEl("landing", { u: run2.u0, v: run2.v0 }, { u: run2.u0, v: run2.v1 }),
    segEl("landing", { u: run2.u1, v: run2.v0 }, { u: run2.u1, v: D }),
    segEl("landing", { u: run1.u0, v: run1.v0 }, { u: run1.u1, v: run1.v0 }),
    ...walk([
      { u: (run1.u0 + run1.u1) / 2, v: run1.v0 + 0.15 },
      { u: (run1.u0 + run1.u1) / 2, v: (run2.v0 + run2.v1) / 2 },
      { u: run2.u1 - 0.15, v: (run2.v0 + run2.v1) / 2 },
    ]),
  ];
  return { label: { u: W / 2, v: lobbyDepth / 2 }, elements };
}

/** Type 2: one elevator, a hall, a straight two-flight stair with an eye between the flights and the landing at the far end. */
function twinLiftPlan(frame: CoreFrame): { label: LocalPoint; elements: PlanElement[] } | null {
  const { width: W, depth: D } = frame;
  const s = STAIR_WIDTH;
  if (W < 4.5 || D < s * 2) return null;
  const shaftW = Math.min(2.0, W / 3); // 1.875 m on the 5.625 m core
  const shaftD = Math.min(2.1, D * 0.7);
  const hallW = Math.min(1.5, W * 0.22); // the hall the lift and the corridor open onto
  const landW = Math.max(0.9, 0.16 * W); // landing at the far end
  const lift: Rect = { u0: 0, v0: (D - shaftD) / 2, u1: shaftW, v1: (D + shaftD) / 2 };
  const stairU0 = shaftW + hallW;
  const stairU1 = W - landW;
  const eye = Math.min(0.3, Math.max(0.15, D - 2 * s - 0.3)); // gap between the flights
  const margin = Math.max(0, (D - 2 * s - eye) / 2);
  const flightA: Rect = { u0: stairU0, v0: margin, u1: stairU1, v1: margin + s }; // out toward the landing
  const flightB: Rect = { u0: stairU0, v0: margin + s + eye, u1: stairU1, v1: margin + 2 * s + eye }; // back
  const landing: Rect = { u0: stairU1, v0: 0, u1: W, v1: D };
  const n = Math.max(3, Math.round((stairU1 - stairU0) / TREAD));
  const doorW = Math.min(1.2, hallW * 0.8);
  const elements: PlanElement[] = [
    ...elevator(lift, "u+"),
    // The hall: lift door on the left, stair on the right, entry from the corridor.
    segEl("hall-line", { u: stairU0, v: 0 }, { u: stairU0, v: D }),
    segEl("entry-door", { u: shaftW + hallW / 2 - doorW / 2, v: 0 }, { u: shaftW + hallW / 2 + doorW / 2, v: 0 }),
    rectEl("stair-run", flightA),
    rectEl("stair-run", flightB),
    ...treads(flightA, "u", n),
    ...treads(flightB, "u", n),
    rectEl("landing", landing),
    ...walk([
      { u: stairU0 + 0.15, v: (flightA.v0 + flightA.v1) / 2 },
      { u: stairU1 + landW / 2, v: (flightA.v0 + flightA.v1) / 2 },
      { u: stairU1 + landW / 2, v: (flightB.v0 + flightB.v1) / 2 },
      { u: stairU0 + 0.15, v: (flightB.v0 + flightB.v1) / 2 },
    ]),
  ];
  return { label: { u: shaftW + hallW / 2, v: D / 2 }, elements };
}

/** Whether a core of this type needs a corridor strip along its entry edge to serve any apartment. */
export function needsAccessStrip(core: Shape): boolean {
  return coreTypeOf(core).id === "twin-lift";
}

/** The corridor width the strip takes: the program's, rounded up to whole grid cells. */
export function accessStripDepth(program: Program): number {
  return Math.max(2, Math.ceil(program.corridorWidth / GRID_STEP - 1e-9)) * GRID_STEP;
}

/**
 * The corridor strip a flat core carries along its entry edge: the core's
 * width, one corridor width deep, on the corridor side. Null for cores that
 * serve apartments from their flanks and inner face directly.
 */
export function coreAccessStrip(core: Shape, contours: Shape[], program: Program): Point2D[] | null {
  if (!needsAccessStrip(core)) return null;
  const frame = coreFrame(core, contours);
  if (!frame) return null;
  const d = accessStripDepth(program);
  return [toWorld(frame, 0, -d), toWorld(frame, frame.width, -d), toWorld(frame, frame.width, 0), toWorld(frame, 0, 0)];
}

/**
 * What the engines treat as the core: the outline plus its access strip, so
 * the strip is kept free of apartments and its edges count as core faces
 * that doors can open onto.
 */
export function coreObstacle(core: Shape, contours: Shape[], program: Program): Shape {
  if (!needsAccessStrip(core)) return core;
  const frame = coreFrame(core, contours);
  if (!frame) return core;
  const d = accessStripDepth(program);
  return {
    ...core,
    points: [toWorld(frame, 0, -d), toWorld(frame, frame.width, -d), toWorld(frame, frame.width, frame.depth), toWorld(frame, 0, frame.depth)],
  };
}

export function corePlan(core: Shape, contours: Shape[]): CorePlan | null {
  const frame = coreFrame(core, contours);
  if (!frame) return null;
  const type = coreTypeOf(core).id;
  const body = type === "twin-lift" ? twinLiftPlan(frame) : stairWrapPlan(frame);
  if (!body) return null;
  return { type, frame, label: body.label, elements: body.elements };
}

/** The plan's elements in world coordinates. */
export function corePlanWorld(plan: CorePlan): { kind: string; points: Point2D[] }[] {
  return plan.elements.map((e) => ({ kind: e.kind, points: e.points.map((p) => toWorld(plan.frame, p.u, p.v)) }));
}

/** Bounding box of a core in world space — handy for label placement. */
export function coreBox(core: Shape) {
  return boundingBox(core.points);
}
