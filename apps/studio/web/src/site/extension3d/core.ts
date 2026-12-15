// The open core in 3D, style A "Cardboard": all white, its stair flat card (treads only, no risers, no slab thickness),
// its turn landing flat card, the lift's shaft as four see-through cards, the stairwell left open in the floor above.
// All of it is ui's `buildCore(c, h, EXTENSION_3D[t].core, { risers: false, landings: true })`, the plan of ui's
// corePlan, which draws the same stair as the design canvas. The floor landing at the entry is left out: the core's own
// white floor card (build.ts) is that floor. Plan metres (x, y); heights from the storey's floor (0) to the next floor
// (h). Pure: no three (ui's storeys3d model is plain arrays).
import { EXTENSION_3D } from "@spatialtimber/ui";
import { STOREYS_3D, buildCore } from "@spatialtimber/ui/storeys3d";
import type { Core3D } from "@spatialtimber/ui/storeys3d";
import { CORE_TYPES, coreFrame, corePlan } from "../../building/her";
import type { Shape } from "../../building/her";
import type { XY } from "../../design/model";

export type V3 = [number, number, number];
/** A flat or upright card: four corners in order (x, height, y of the plan). */
export type Quad = [V3, V3, V3, V3];
export type Core3d = {
  /** the core's outline */
  ring: XY[];
  /** the stair's treads and its turn landing, flat */
  treads: Quad[];
  landings: Quad[];
  /** the lift's shaft: four upright cards */
  shaft: Quad[];
  /** the stairwell: the hole the flights rise through in the floor above */
  well: XY[] | null;
};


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
  if (!corePlan(shape, cs)) return null;     // a core the canvas draws no stair for stays its floor
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const c: Core3D = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), entry: entryOf(frame.fv), type };
  const b = buildCore(c, h, EXTENSION_3D.light.core, { risers: false, landings: true });
  const treads = quadsOf(b.steps.pos);
  const shaft = quadsOf(b.shaft.pos);
  // the turn landing (the floor landing, at the storey's level, is the core's floor card)
  const landings = quadsOf(b.landings.pos).filter((q) => q.some((p) => Math.abs(p[1] - STOREYS_3D.lift) > 1e-6));
  // the stairwell: the box of the treads and the turn landing, a little inside the core so it never touches its outline
  const all = [...treads, ...landings].flat();
  let well: XY[] | null = null;
  if (all.length) {
    const e = 0.03;
    const x0 = Math.max(c.x + e, Math.min(...all.map((p) => p[0])) + e), x1 = Math.min(c.x + c.w - e, Math.max(...all.map((p) => p[0])) - e);
    const z0 = Math.max(c.y + e, Math.min(...all.map((p) => p[2])) + e), z1 = Math.min(c.y + c.h - e, Math.max(...all.map((p) => p[2])) - e);
    if (x1 > x0 && z1 > z0) well = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  }
  return { ring: pts, treads, landings, shaft, well };
}
