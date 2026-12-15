// The open core in 3D, style A "Cardboard": all white, its stair flat card (treads only, no risers, no slab thickness),
// its landings flat card, the lift's shaft as four white walls, the stairwell left open in the floor above. The treads
// and the shaft are ui's `buildCore(c, h, EXTENSION_3D[t].core, { risers: false })`, the plan of ui's corePlan, which
// draws the same stair as the design canvas (the engine's corePlan through building/her.ts). ui's buildCore has no
// landings (TODO(ui): a landing quad per turn); they are taken here from the engine's plan of the same core: its
// "landing" rectangle (the flat core's far end), else the corner between two runs at right angles (the deep core's L),
// at the height halfway across the stair's turn. Plan metres (x, y); heights from the storey's floor (0) to the next
// floor (h). Pure: no three (ui's storeys3d model is plain arrays).
import { EXTENSION_3D } from "@spatialtimber/ui";
import { buildCore } from "@spatialtimber/ui/storeys3d";
import type { Core3D } from "@spatialtimber/ui/storeys3d";
import { CORE_TYPES, coreFrame, corePlan, toWorld } from "../../building/her";
import type { Shape } from "../../building/her";
import type { XY } from "../../design/model";

export type V3 = [number, number, number];
/** A flat or upright card: four corners in order (x, height, y of the plan). */
export type Quad = [V3, V3, V3, V3];
export type Core3d = {
  /** the core's outline */
  ring: XY[];
  /** the stair's treads and landings, flat */
  treads: Quad[];
  landings: Quad[];
  /** the lift's shaft: four upright cards */
  shaft: Quad[];
  /** the stairwell: the hole the flights rise through in the floor above */
  well: XY[] | null;
};

type Rect = { u0: number; v0: number; u1: number; v1: number };
const rectOf = (pts: { u: number; v: number }[]): Rect => ({ u0: Math.min(...pts.map((p) => p.u)), v0: Math.min(...pts.map((p) => p.v)), u1: Math.max(...pts.map((p) => p.u)), v1: Math.max(...pts.map((p) => p.v)) });

/** The core's type by its proportions, as ui's corePlan picks it: flat and wide a "twin-lift", else a "stair-wrap". */
export function coreTypeFor(width: number, depth: number): "stair-wrap" | "twin-lift" {
  return width >= 4.5 && depth < 0.75 * width ? "twin-lift" : "stair-wrap";
}

/** The side of a core the corridor is on (ui's `entry`), from the engine's frame in the studio's plan (y down): the
 *  frame's v runs from the entry to the facade. */
export function entryOf(fv: { x: number; y: number }): "top" | "bottom" | "left" | "right" {
  return Math.abs(fv.y) >= Math.abs(fv.x) ? (fv.y > 0 ? "top" : "bottom") : fv.x > 0 ? "left" : "right";
}

/** Quads of a buildCore triangle list (six corners a quad: a b c, a c d). */
function quadsOf(pos: readonly number[]): Quad[] {
  const out: Quad[] = [];
  const v = (i: number): V3 => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  for (let i = 0; i + 5 < pos.length / 3; i += 6) out.push([v(i), v(i + 1), v(i + 2), v(i + 5)]);
  return out;
}

/** The core of a ring in 3D for a storey of height h; null where no plan is drawn for it (not a rectangle, too small),
 *  then the core is its floor only. */
export function core3d(ring: XY[], contours: XY[][], h: number): Core3d | null {
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  const shape: Shape = { id: "core", kind: "core", name: "", points: pts.map(([x, y]) => ({ x, y })) };
  const cs: Shape[] = contours.map((c, i) => ({ id: `c${i}`, kind: "contour", name: "", points: c.map(([x, y]) => ({ x, y })) }));
  const frame = coreFrame(shape, cs);
  if (!frame) return null;
  const type = coreTypeFor(frame.width, frame.depth);
  shape.coreType = type;
  if (!CORE_TYPES.some((t) => t.id === type)) return null;
  const plan = corePlan(shape, cs);
  if (!plan) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const c: Core3D = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), entry: entryOf(frame.fv), type };
  const b = buildCore(c, h, EXTENSION_3D.light.core, { risers: false });
  const treads = quadsOf(b.steps.pos);
  const shaft = quadsOf(b.shaft.pos);
  // the landings: the engine plan's rectangle, else the corner of an L between its two runs
  const W = (u: number, v: number): XY => { const p = toWorld(plan.frame, u, v); return [p.x, p.y]; };
  const runs = plan.elements.filter((e) => e.kind === "stair-run").map((e) => rectOf(e.points));
  const lands: Rect[] = plan.elements.filter((e) => e.kind === "landing" && e.points.length >= 4).map((e) => rectOf(e.points));
  if (!lands.length && runs.length === 2) {
    const [r1, r2] = runs;
    const tall = (r: Rect) => r.v1 - r.v0 > r.u1 - r.u0;
    if (tall(r1) !== tall(r2)) {
      const [a, bb] = tall(r1) ? [r1, r2] : [r2, r1];      // a runs along v, bb along u
      lands.push({ u0: a.u0, u1: a.u1, v0: bb.v0, v1: bb.v1 });
    }
  }
  // the turn's height: the middle of the largest step between the treads' heights
  const hs = [...new Set(treads.map((q) => Math.round(q[0][1] * 1000) / 1000))].sort((p, q) => p - q);
  let y = h / 2, gap = 0;
  for (let i = 1; i < hs.length; i++) if (hs[i] - hs[i - 1] > gap) { gap = hs[i] - hs[i - 1]; y = (hs[i] + hs[i - 1]) / 2; }
  const landings: Quad[] = lands.map((r) => [W(r.u0, r.v0), W(r.u1, r.v0), W(r.u1, r.v1), W(r.u0, r.v1)].map(([x, z]) => [x, y, z]) as Quad);
  // the stairwell: the box of the runs and landings, a little inside the core so it never touches its outline
  const all = [...runs, ...lands];
  let well: XY[] | null = null;
  if (all.length) {
    const bx = { u0: Math.min(...all.map((r) => r.u0)), v0: Math.min(...all.map((r) => r.v0)), u1: Math.max(...all.map((r) => r.u1)), v1: Math.max(...all.map((r) => r.v1)) };
    const e = 0.03;
    well = [W(bx.u0 + e, bx.v0 + e), W(bx.u1 - e, bx.v0 + e), W(bx.u1 - e, bx.v1 - e), W(bx.u0 + e, bx.v1 - e)];
  }
  return { ring: pts, treads, landings, shaft, well };
}
