// The open core in 3D (proposal "3D view of the extension: styles"): no closed box; the stair of the plan as a simple
// abstract stair, its flights as stepped blocks rising along the walking line and its landing flat, the lift's shaft
// drawn as its edges only, the stairwell left open in the floor above. Built from the same core plan the design canvas
// draws (the engine's `corePlan` through building/her.ts), so the stair in 3D is the stair of the plan: its type (the
// deep "stair-wrap" or the flat "twin-lift") from the core's proportions, as ui's corePlan picks it. Plan metres (x, y);
// heights from the storey's floor (0) to the next floor (h). Pure: no three.
import { CORE_TYPES, coreFrame, corePlan, toWorld } from "../../building/her";
import type { Shape } from "../../building/her";
import type { XY } from "../../design/model";

/** A block over a plan quad from y0 to y1 (a step, a landing). */
export type Block = { ring: XY[]; y0: number; y1: number };
/** A line in 3D: x, height, y of the plan. */
export type Seg3 = [[number, number, number], [number, number, number]];
export type Core3d = {
  /** the core's outline */
  ring: XY[];
  /** the steps and the landing */
  blocks: Block[];
  /** the stairwell: the hole the flights rise through in the floor above */
  well: XY[] | null;
  /** the lift's shaft as edges */
  shaft: Seg3[];
};

const TREAD = 0.28;
const STEP_DEPTH = 0.32;    // how deep a step block reaches below its tread (an abstract flight, not a slab)

type Rect = { u0: number; v0: number; u1: number; v1: number };
const rectOf = (pts: { u: number; v: number }[]): Rect => ({ u0: Math.min(...pts.map((p) => p.u)), v0: Math.min(...pts.map((p) => p.v)), u1: Math.max(...pts.map((p) => p.u)), v1: Math.max(...pts.map((p) => p.v)) });
const inRect = (r: Rect, u: number, v: number, e = 1e-6) => u >= r.u0 - e && u <= r.u1 + e && v >= r.v0 - e && v <= r.v1 + e;

/** The core's type by its proportions, as ui's corePlan picks it: flat and wide a "twin-lift", else a "stair-wrap". */
export function coreTypeFor(width: number, depth: number): "stair-wrap" | "twin-lift" {
  return width >= 4.5 && depth < 0.75 * width ? "twin-lift" : "stair-wrap";
}

/** The core of a ring in 3D for a storey of height h; null where the engine draws no plan for it (not a rectangle, too
 *  small), then the core is its floor only. */
export function core3d(ring: XY[], contours: XY[][], h: number): Core3d | null {
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  const shape: Shape = { id: "core", kind: "core", name: "", points: pts.map(([x, y]) => ({ x, y })) };
  const cs: Shape[] = contours.map((c, i) => ({ id: `c${i}`, kind: "contour", name: "", points: c.map(([x, y]) => ({ x, y })) }));
  const frame = coreFrame(shape, cs);
  if (!frame) return null;
  shape.coreType = coreTypeFor(frame.width, frame.depth);
  if (!CORE_TYPES.some((t) => t.id === shape.coreType)) return null;
  const plan = corePlan(shape, cs);
  if (!plan) return null;
  const W = (u: number, v: number): XY => { const p = toWorld(plan.frame, u, v); return [p.x, p.y]; };
  const quad = (r: Rect): XY[] => [W(r.u0, r.v0), W(r.u1, r.v0), W(r.u1, r.v1), W(r.u0, r.v1)];
  const runs = plan.elements.filter((e) => e.kind === "stair-run").map((e) => rectOf(e.points));
  const walk = plan.elements.find((e) => e.kind === "walking-line")?.points ?? [];
  const blocks: Block[] = [];
  // the runs in the order the walking line passes them, each with its direction of travel (+1 or -1 along u or v)
  const order: { r: Rect; axis: "u" | "v"; dir: number }[] = [];
  for (let k = 0; k + 1 < walk.length; k++) {
    const a = walk[k], b = walk[k + 1];
    const m = { u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 };
    const axis = Math.abs(b.u - a.u) >= Math.abs(b.v - a.v) ? "u" : "v";
    const dir = Math.sign(axis === "u" ? b.u - a.u : b.v - a.v) || 1;
    for (const r of runs) {
      if (order.some((o) => o.r === r)) continue;
      // a run the segment passes through (its middle, or most of it, inside)
      const probe = [m, { u: a.u + (b.u - a.u) * 0.25, v: a.v + (b.v - a.v) * 0.25 }];
      if (probe.some((p) => inRect(r, p.u, p.v))) order.push({ r, axis, dir });
    }
  }
  // the height climbs along the runs only: the landings between them stay flat
  const lens = order.map((o) => (o.axis === "u" ? o.r.u1 - o.r.u0 : o.r.v1 - o.r.v0));
  const total = lens.reduce((s, l) => s + l, 0) || 1;
  let done = 0;
  const landingY: number[] = [];
  order.forEach((o, i) => {
    const y0 = (done / total) * h;
    done += lens[i];
    const y1 = (done / total) * h;
    if (i < order.length - 1) landingY.push(y1);
    const n = Math.max(3, Math.round(lens[i] / TREAD));
    for (let s = 0; s < n; s++) {
      const f0 = s / n, f1 = (s + 1) / n;
      const at = (f: number) => (o.dir > 0 ? (o.axis === "u" ? o.r.u0 : o.r.v0) + f * lens[i] : (o.axis === "u" ? o.r.u1 : o.r.v1) - f * lens[i]);
      const p0 = at(f0), p1 = at(f1);
      const r: Rect = o.axis === "u" ? { u0: Math.min(p0, p1), u1: Math.max(p0, p1), v0: o.r.v0, v1: o.r.v1 } : { v0: Math.min(p0, p1), v1: Math.max(p0, p1), u0: o.r.u0, u1: o.r.u1 };
      const top = y0 + f1 * (y1 - y0);
      blocks.push({ ring: quad(r), y0: Math.max(0, top - STEP_DEPTH), y1: top });
    }
  });
  // the landings: a "landing" rectangle of the plan (the flat core's far end), else the corner between two runs at
  // right angles (the deep core's L)
  const landRects = plan.elements.filter((e) => e.kind === "landing" && e.points.length >= 4).map((e) => rectOf(e.points));
  const lands: Rect[] = [...landRects];
  if (!lands.length && order.length === 2 && order[0].axis !== order[1].axis) {
    const [a, b] = order;
    lands.push(a.axis === "v" ? { u0: a.r.u0, u1: a.r.u1, v0: b.r.v0, v1: b.r.v1 } : { u0: b.r.u0, u1: b.r.u1, v0: a.r.v0, v1: a.r.v1 });
  }
  lands.forEach((r, i) => {
    const y = landingY[Math.min(i, landingY.length - 1)] ?? h / 2;
    blocks.push({ ring: quad(r), y0: Math.max(0, y - 0.2), y1: y });
  });
  // the stairwell: the box of the runs and landings, a little inside the core so it never touches its outline
  const all = [...runs, ...lands];
  let well: XY[] | null = null;
  if (all.length) {
    const b = { u0: Math.min(...all.map((r) => r.u0)), v0: Math.min(...all.map((r) => r.v0)), u1: Math.max(...all.map((r) => r.u1)), v1: Math.max(...all.map((r) => r.v1)) };
    const e = 0.03;
    well = quad({ u0: b.u0 + e, v0: b.v0 + e, u1: b.u1 - e, v1: b.v1 - e });
  }
  // the lift's shaft: its four corners up and its rings at the floor and the top
  const shaftEl = plan.elements.find((e) => e.kind === "elevator-shaft");
  const shaft: Seg3[] = [];
  if (shaftEl) {
    const q = quad(rectOf(shaftEl.points));
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      shaft.push([[a[0], 0.02, a[1]], [a[0], h, a[1]]]);
      shaft.push([[a[0], 0.02, a[1]], [b[0], 0.02, b[1]]]);
      shaft.push([[a[0], h, a[1]], [b[0], h, b[1]]]);
    }
  }
  return { ring: pts, blocks, well, shaft };
}
