// The supports as part of the load-bearing structure (R12, H280; 2026-11-26: "the integrated support can be also
// squared to fit better the structure"): from step 3 on (the design canvas) each support point of step 1 is drawn inside
// the plan as a filled square of the panel's width, centred on the panel's grid line where the point stands: a point on
// a side of the outline at its place along that side (studio/frame.ts `Column.facade`), a point at a corner of the outline
// at the corner, a point off the outline where it is. It is drawn in the ink of the walls that carry, so a wall that lands
// on it reads as one piece with it; a support no wall lands on stays visible as the same square on the outline. One look
// for both: no legend. Steps 0 to 2 (her canvas) keep the points as the user sets them. Pure, in world metres.
import type { XY } from "../design/model";
import type { Frame } from "./frame";

/** The least side of a square on screen in px (zoomed out the panel is thinner than a pixel), and the paper hairline
 *  that keeps it readable inside the solid black wall of the rooms' level. */
export const SUPPORT_SQ_PX = { min: 5, edge: 0.8 } as const;

/** One support's square: `at` its centre, `side` its side in metres (the panel's width). */
export type SupportSquare = { id: string; at: XY; side: number };

/** The squares of the frame's support points (in the points' order), `panel` the walls' panel width in metres. */
export function supportSquares(f: Frame | null, panel: number): SupportSquare[] {
  if (!f || !(panel > 0)) return [];
  return f.cols.map((c) => ({ id: c.id, at: (c.facade ?? c.point).slice(0, 2) as XY, side: panel }));
}

/** A square's side on screen: the panel's width, at least `SUPPORT_SQ_PX.min` px (`u` px to metres). */
export const squareSide = (s: SupportSquare, u: (px: number) => number): number => Math.max(s.side, u(SUPPORT_SQ_PX.min));
