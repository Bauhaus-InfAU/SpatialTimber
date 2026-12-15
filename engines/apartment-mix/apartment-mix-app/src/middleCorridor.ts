import { wingsOf } from "./lshape";
import type { Point2D, Program, Shape } from "./types";
import { GRID_STEP } from "./types";
import { boundingBox } from "./geometry";
import { coreObstacle } from "./corePlan";

/**
 * The middle corridor: a second layout for deep buildings.
 *
 * Both engines lay the corridor band beside the stairs, inside the depth of
 * the cores, so the band of apartments on the far side of the stairs is the
 * building depth minus the cores (10 m in a 16.25 m deep building with
 * 6.25 m cores). An apartment there has one facade and is cut to its area,
 * so a deep band makes it narrow along the facade: too narrow for its rooms
 * with a window (2.5 m of straight facade each).
 *
 * Where that far band would be deeper than MIDDLE_CORRIDOR_FROM, the corridor
 * moves out of the core band and runs in front of the cores' inner face
 * instead, MIDDLE_CORRIDOR_CELLS grid squares wide (or the programme's own
 * corridor width where that is larger). The far band shrinks by that width
 * (8.125 m in the 16.25 m building), the side of the stairs keeps the whole
 * core depth, and the stairs open onto the corridor. The corridor stays whole
 * from the first door it serves to the last, so the apartments on both sides
 * are plain rectangles. Buildings at or below the limit keep today's layout.
 */

/** Off switch for the layout: false gives every building today's corridor beside the stairs. */
export const MIDDLE_CORRIDOR = true;
/** Far band depth (far facade to the cores' inner face), m, above which the middle corridor is used. */
export const MIDDLE_CORRIDOR_FROM = 8.75;
/**
 * Width of the middle corridor in grid squares (3 × 0.625 = 1.875 m between
 * wall axes, about the 1.50 m clear width usual for a shared corridor in
 * housing). 4 squares (2.5 m) give a far band of 7.5 m instead.
 */
export const MIDDLE_CORRIDOR_CELLS = 3;

const S = GRID_STEP;
const EPS = 1e-6;

/** Width of the middle corridor, m: MIDDLE_CORRIDOR_CELLS squares or the programme's corridor width, whichever is wider. */
export function middleCorridorWidth(program: Program): number {
  return Math.max(MIDDLE_CORRIDOR_CELLS, Math.ceil(program.corridorWidth / S - 1e-9)) * S;
}

/** Whether a far band this deep (m, far facade to the cores' inner face) gets the middle corridor. */
export function usesMiddleCorridor(farBandDepth: number): boolean {
  return MIDDLE_CORRIDOR && farBandDepth > MIDDLE_CORRIDOR_FROM + EPS;
}

/**
 * The middle corridor of a building, in world terms: null when the building
 * keeps today's layout. `along` is the axis of the long side, `span` the
 * stretch from the first core's flank to the last core's along it.
 */
export function middleCorridorOf(
  contours: Shape[],
  cores: Shape[],
  program: Program,
): { width: number; span: [number, number] } | null {
  if (contours.length === 0 || cores.length === 0) return null;
  // The engines' frame: u along the long side, v across it, growing toward the cores.
  const floorPoints = contours.flatMap((c) => c.points);
  const corePoints: Point2D[] = cores.map((c) => coreObstacle(c, contours, program)).flatMap((c) => c.points);
  const box = boundingBox(floorPoints);
  const axis: "x" | "y" = box.maxX - box.minX >= box.maxY - box.minY ? "x" : "y";
  const cross = (p: Point2D) => (axis === "x" ? p.y : p.x);
  const along = (p: Point2D) => (axis === "x" ? p.x : p.y);
  const crossMin = Math.min(...floorPoints.map(cross));
  const crossMax = Math.max(...floorPoints.map(cross));
  const coreCross = corePoints.reduce((s, p) => s + cross(p), 0) / corePoints.length;
  const vSign = coreCross >= (crossMin + crossMax) / 2 ? 1 : -1;
  const v = (p: Point2D) => vSign * cross(p);
  const farFace = Math.min(...floorPoints.map(v));
  const innerFace = Math.min(...corePoints.map(v));
  if (!usesMiddleCorridor(Math.round(innerFace / S) * S - farFace)) return null;
  return { width: middleCorridorWidth(program), span: [Math.min(...corePoints.map(along)), Math.max(...corePoints.map(along))] };
}

/**
 * Corridor allowance per floor, m², for the programme: 15 % of the floor's
 * long side × corridor width (with corridors pruned to what access needs,
 * most units open straight off a core and only short stubs remain). A
 * building with the middle corridor instead keeps a corridor in front of all
 * its cores: their span along the building × the corridor width.
 */
export function corridorAllowancePerFloor(contours: Shape[], cores: Shape[], program: Program): number {
  if (contours.length === 0) return 0;
  // An L-shaped floor: each wing as the bar it is planned as (lshape.ts).
  const wings = wingsOf(contours, cores);
  if (wings && "wings" in wings) {
    return wings.wings.wings.reduce((s, w) => s + corridorAllowancePerFloor([w.contour], w.cores, program), 0);
  }
  const middle = middleCorridorOf(contours, cores, program);
  if (middle) return (middle.span[1] - middle.span[0]) * middle.width;
  const box = boundingBox(contours.flatMap((c) => c.points));
  const longSide = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  return 0.15 * longSide * program.corridorWidth;
}
