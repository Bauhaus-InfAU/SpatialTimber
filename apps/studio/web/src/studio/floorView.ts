// The top view's floor selector (IN97, H333; 2026-12-04: "I want a top view with map and floor selector, if the
// floor selector is set to show all the map will fade out and all floors will roll out"). Her canvas and the design
// canvas draw floor f of the stack `offset * f` lower down (her floorStackOffset); the map lines up with the first floor
// only, so floors 2 and 3 used to lie over the street. With one floor picked, that floor alone is shown at its true place
// over the map: the plan's camera (one for every step, ui/useBuilding.ts) then means "the floor shown sits where the first
// floor would", the design canvas looks at the stack `offset * f` lower down (`shiftView`) and hides the other floors
// (`bandOf`, `clipOf`); her canvas draws the floor's layout as its only floor (BuildingCanvas). With "all", the map fades
// out and the floors roll out as before. A change of floor is shown as a short move of a pose (`FloorPose`, eased) from
// the one before to the one picked. Pure; no React here.
import type { ViewerTransform } from "../building/herCanvas";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";

/** What the selector holds: a floor (0 the first) or every floor. */
export type FloorPick = number | "all";

/** What is shown, a number for each part, so a change can be eased: `f` the floor the view looks at (the stack moved up
 *  by `offset * f`), `a` to `b` the floors shown (the band between them; fractions while it moves), `map` the map's
 *  opacity (0 to 1). */
export type FloorPose = { f: number; a: number; b: number; map: number };

/** The duration of a change (ms): short (IN97, "animated, short"). */
export const ROLL_MS = 320;

/** The pick kept within the floors there are (`n`): a floor beyond the top is the top one; with one floor, floor 0. */
export function clampPick(pick: FloorPick, n: number): FloorPick {
  if (pick === "all") return n > 1 ? "all" : 0;
  return Math.max(0, Math.min(Math.max(1, n) - 1, Math.round(pick)));
}

/** The pose of a pick among `n` floors: one floor at the first floor's place with the map; every floor with no map. */
export function poseOf(pick: FloorPick, n: number): FloorPose {
  const p = clampPick(pick, n);
  if (p === "all") return { f: 0, a: 0, b: Math.max(0, n - 1), map: 0 };
  return { f: p, a: p, b: p, map: 1 };
}

/** Ease in and out (cubic), t in [0, 1]. */
export const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** The pose at `t` (0 to 1, eased) of the move from `p` to `q`. */
export function lerpPose(p: FloorPose, q: FloorPose, t: number): FloorPose {
  const k = ease(t), l = (x: number, y: number) => x + (y - x) * k;
  return { f: l(p.f, q.f), a: l(p.a, q.a), b: l(p.b, q.b), map: l(p.map, q.map) };
}

export const samePose = (p: FloorPose, q: FloorPose): boolean => p.f === q.f && p.a === q.a && p.b === q.b && p.map === q.map;

/** The view of the stack for a camera that means "the floor shown at the first floor's place": `dy` metres lower. */
export const shiftView = (t: ViewerTransform, dy: number): ViewerTransform => (dy ? { ...t, centerY: t.centerY + dy } : t);
/** The camera of a view of the stack that was moved by `dy` (a pan or zoom made on the design canvas). */
export const unshiftView = (t: ViewerTransform, dy: number): ViewerTransform => (dy ? { ...t, centerY: t.centerY - dy } : t);

/** The stretch of plan y (the stack's frame) of floors `a` to `b`: from the middle of the gap above floor `a` to the
 *  middle of the gap under floor `b`. `minY`, `maxY` the plan's outline on y, `offset` her floorStackOffset. Null when
 *  nothing is hidden (`all`, one floor in the stack, or no outline). With `gapAbove`, the band starts at the bottom of the
 *  floor above `a` instead: the gap above a floor holds the selection's chips, which the plan's layers put there. */
export function bandOf(pose: FloorPose, n: number, minY: number, maxY: number, offset: number, gapAbove = false): [number, number] | null {
  if (!(n > 1) || !(offset > 0) || !(maxY >= minY)) return null;
  if (pose.a <= 0 && pose.b >= n - 1) return null;
  const half = Math.max(0, offset - (maxY - minY)) / 2;
  return [gapAbove ? maxY + offset * (pose.a - 1) : minY - half + offset * pose.a, maxY + half + offset * pose.b];
}

/** The band on a canvas `w` x `h` (CSS px) that shows `view`: how far its top lies below the canvas's top and its bottom
 *  above the canvas's bottom (px, never below 0), for `clip-path: inset(top 0 bottom 0)`. */
export function clipOf(band: [number, number], view: ViewerTransform, w: number, h: number): { top: number; bottom: number } {
  const ppm = w / view.metresAcross;
  const y = (v: number) => h / 2 + (v - view.centerY) * ppm;
  return { top: Math.max(0, y(band[0])), bottom: Math.max(0, h - y(band[1])) };
}

/** The floors (0 the first) that a pose shows, wholly or in part. */
export function floorsShown(pose: FloorPose, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (i > pose.a - 1 + 1e-6 && i < pose.b + 1 - 1e-6) out.push(i);
  return out;
}

/** A key of the selector: PageUp the floor above (past the top floor: all), PageDown the floor below (from all: the top
 *  floor); null for any other key or one floor. Digits stay the walls proposal's (wallsProposal.ts). */
export function floorKey(key: string, pick: FloorPick, n: number): FloorPick | null {
  if (n < 2 || (key !== "PageUp" && key !== "PageDown")) return null;
  const p = clampPick(pick, n);
  if (key === "PageUp") return p === "all" ? null : p + 1 >= n ? "all" : p + 1;
  return p === "all" ? n - 1 : p > 0 ? p - 1 : null;
}

/** The floor to switch to for a selection made while one floor is shown (IN97: "a selection on a hidden floor switches
 *  to its floor"): null while every floor is shown, when nothing selected lies on a floor (`floorOf` an apartment's floor
 *  index), or when something selected lies on the floor shown; else the floor of the last item selected. */
export function floorForSelection(items: readonly { apartment?: string | null }[], floorOf: (apartment: string) => number | null, pick: FloorPick): number | null {
  if (pick === "all") return null;
  let last: number | null = null;
  for (const it of items) {
    if (!it.apartment) continue;
    const g = floorOf(it.apartment);
    if (g === null) continue;
    if (g === pick) return null;
    last = g;
  }
  return last;
}

/** The words of a pick on the selector's buttons. */
export const pickWords = (pick: FloorPick): string => (pick === "all" ? textsIn(CANVAS).floorAll : `${pick + 1}`);

/** What a canvas is told of the selector: the pick, the pose shown now and whether it moves. */
export type FloorShown = { pick: FloorPick; pose: FloorPose; rolling: boolean };
