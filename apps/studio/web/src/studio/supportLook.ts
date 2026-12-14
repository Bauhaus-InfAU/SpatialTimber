// The support points at the room level (zoom level 2, detail 1), option A of the H136 canvas (AP53, provisional: where the
// frame stands is still open, AP52): knocked out of the black wall. A point that carries a wall is a light square cut
// into the black, a point that stands idle a thin light ring; each centred across the wall's solid where it stands (on
// the facade the middle of the band from the panel's inner face to the cladding), so the black stays around it on both
// faces. Sizes as on the board (a square of 5.2 px, a ring of 2.2 px with a 1.2 px line, at 34 px per metre, where the
// facade's band is about 11 px), in screen pixels like the canvas's other strokes, made smaller only where the wall is
// thinner on screen than the board's reference (8 px) so the cut never reaches a face. A point off the walls (in a door's
// gap, in a room) is drawn in the ink instead: a small square where it carries, a ring where it is idle. The outline
// level and the furniture level keep their marks (DesignCanvas). Pure, in the world metres of the floor. No longer drawn
// on the design canvas (H146, H147: the support points are drawn as the frame's columns outside the old house, AP52,
// AP59; studio/frame.ts); kept with its tests.
import type { XY } from "../design/model";
import { inRings } from "./canvasDraw";

/** The board's sizes in px: the carrying square's side, the idle ring's radius and line, the wall thickness on screen
 *  from which they are drawn at full size. */
export const SP_A_PX = { square: 5.2, ring: 2.2, ringLine: 1.2, full: 8 };

/** How far the mark may move from its point to the middle of the wall's solid, in metres (more than the facade's half
 *  band of 0.16 m at the default thicknesses). */
export const SP_A_REACH = 0.3;
const STEP = 0.0025;
const EPS = 1e-9;

/** One support point's mark: where it is drawn, whether it carries a wall, whether it is cut out of the wall's solid
 *  (`onWall`) or drawn in the ink beside it, and `clear` how far its place is from the solid's edge (metres; half the
 *  wall's width there). */
export type SupportMark = { id: string; at: XY; carrying: boolean; onWall: boolean; clear: number };

/** The scale of the board's sizes for a mark (`u` screen px to metres): the solid's width there on screen over the
 *  board's 8 px, at most 1; 1 for a mark off the walls. */
export const markScale = (m: SupportMark, u: (px: number) => number): number => (m.onWall ? Math.min(1, (2 * m.clear) / u(SP_A_PX.full)) : 1);

type Edge = [number, number, number, number];

/** The Chebyshev distance from a point to an axis-parallel edge [x0, y0, x1, y1]. */
const edgeDist = (p: XY, e: Edge): number =>
  Math.max(Math.max(0, Math.min(e[0], e[2]) - p[0], p[0] - Math.max(e[0], e[2])), Math.max(0, Math.min(e[1], e[3]) - p[1], p[1] - Math.max(e[1], e[3])));

const edgesOf = (loops: readonly (readonly XY[])[]): Edge[] =>
  loops.flatMap((l) => l.map((a, i) => [a[0], a[1], l[(i + 1) % l.length][0], l[(i + 1) % l.length][1]] as Edge));

/** How far the point lies inside the solid (`loops`, the outline of its union as closed loops, outer ones and holes): its
 *  distance to the nearest edge in the maximum metric, the half side of the largest square centred on it that stays in
 *  the solid; 0 outside it. */
export function clearance(p: XY, loops: readonly (readonly XY[])[]): number {
  if (!inRings(p, loops as XY[][])) return 0;
  const es = edgesOf(loops);
  return es.length ? Math.min(...es.map((e) => edgeDist(p, e))) : 0;
}

/**
 * The marks of option A for one floor: `states` from `supportStates`, `solid` the floor's walls as one shape (the panels,
 * the insulation and the cladding: `FloorShapes.solid`). A point inside the solid moves along x or y (at most
 * `SP_A_REACH`) to where it lies deepest in the solid (`clearance`), the nearest such place, so it sits in the middle of
 * the wall across; its sizes then scale with the zoom by `markScale`.
 */
export function supportMarks(points: readonly { id: string; x: number; y: number }[], states: Record<string, string>, solid: readonly (readonly XY[])[]): SupportMark[] {
  const out: SupportMark[] = [];
  const all = edgesOf(solid);
  const R = SP_A_REACH + 0.6;
  for (const pt of points) {
    const p: XY = [pt.x, pt.y];
    const carrying = states[pt.id] === "carrying";
    if (!inRings(p, solid as XY[][])) {
      out.push({ id: pt.id, at: p, carrying, onWall: false, clear: 0 });
      continue;
    }
    // only the edges near the point matter (a candidate is at most SP_A_REACH from it; deeper than R counts as R); a
    // candidate is inside when an even number of edges cross the way to it from the point
    const near = all.filter((e) => edgeDist(p, e) <= R);
    // the edges across an axis-parallel way from a to b (perpendicular to it, spanning its line, strictly between)
    const crossings = (a: XY, b: XY): number => {
      if (a[0] === b[0] && a[1] === b[1]) return 0;
      const k = a[0] !== b[0] ? 0 : 1;
      const lo = Math.min(a[k], b[k]);
      const hi = Math.max(a[k], b[k]);
      const on = a[1 - k];
      let n = 0;
      for (const e of near) {
        if (k === 0 ? e[0] !== e[2] : e[1] !== e[3]) continue;
        const c = k === 0 ? e[0] : e[1];
        const s0 = Math.min(k === 0 ? e[1] : e[0], k === 0 ? e[3] : e[2]);
        const s1 = Math.max(k === 0 ? e[1] : e[0], k === 0 ? e[3] : e[2]);
        if (c > lo + EPS && c < hi - EPS && on > s0 + EPS && on < s1 - EPS) n++;
      }
      return n;
    };
    // how deep a place lies in the solid: 0 when the way to it from the point (along x, then along y) crosses an odd
    // number of edges
    const depth = (q: XY): number => {
      const mid: XY = [q[0], p[1]];
      if ((crossings(p, mid) + crossings(mid, q)) % 2) return 0;
      return Math.min(R, ...near.map((e) => edgeDist(q, e)));
    };
    const c0 = depth(p);
    // the deepest place along x and along y (the nearest on a tie), then the best of moving along one, the other or both
    // (a corner of the facade: into the middle of its corner square)
    const n = Math.round(SP_A_REACH / STEP);
    const along = (k: 0 | 1) => {
      let b = { t: 0, c: c0 };
      for (let i = -n; i <= n; i++) {
        const t = i * STEP;
        const c = depth(k === 0 ? [p[0] + t, p[1]] : [p[0], p[1] + t]);
        if (c > b.c + 1e-7 || (Math.abs(c - b.c) <= 1e-7 && Math.abs(t) < Math.abs(b.t) - EPS)) b = { t, c };
      }
      return b.t;
    };
    const tx = along(0);
    const ty = along(1);
    let best = { at: p, c: c0 };
    for (const q of [[p[0] + tx, p[1] + ty], [p[0] + tx, p[1]], [p[0], p[1] + ty]] as XY[]) {
      const c = depth(q);
      if (c > best.c + 1e-7) best = { at: q, c };
    }
    const at: XY = [Math.round(best.at[0] * 1e6) / 1e6, Math.round(best.at[1] * 1e6) / 1e6];
    out.push({ id: pt.id, at, carrying, onWall: c0 > EPS || best.c > EPS, clear: best.c });
  }
  return out;
}
