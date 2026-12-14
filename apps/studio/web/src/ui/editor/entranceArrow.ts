// The entrance's arrow (H083, H080's open point c): a small triangle pointing into the apartment, beside the middle of
// the opening on the side the leaf does not swing to. By default the entrance opens into the apartment and the arrow
// lies outside, as before; an entrance that opens out (AP30) swings its leaf outside, so its arrow lies just inside,
// still pointing in, clear of the swing. The side follows the door's direction alone, not the zoom, so the arrow does
// not jump when zooming out (where no swing is drawn). Sizes on the screen: from 3.5 px to 12 px off the opening, 11 px
// wide. Drawn by `DoorMarkSvg` (PlanSvg.tsx) for the design canvas, the editor and the try-out page.
import type { XY } from "../../design/model";
import type { DoorMark } from "../../studio/canvasDraw";

/** The arrow's screen sizes: its near and far ends off the opening, and half its width (px). */
export const ARROW_PX = { near: 3.5, far: 12, half: 5.5 } as const;

/** The arrow of an entrance as drawn: its tip and the two corners of its base (the door's units; `u` turns screen
 *  pixels into them), and whether it lies inside the apartment (the entrance opens out). */
export function entranceArrow(d: Pick<DoorMark, "a" | "b" | "inward" | "toward">, u: (px: number) => number): { points: [XY, XY, XY]; inside: boolean } {
  const w = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) || 1;
  const t: XY = [(d.b[0] - d.a[0]) / w, (d.b[1] - d.a[1]) / w];
  const m: XY = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
  const n = d.inward;
  const inside = d.toward[0] * n[0] + d.toward[1] * n[1] < 0;
  const off = (px: number): XY => {
    const s = (inside ? 1 : -1) * u(px);
    return [m[0] + n[0] * s, m[1] + n[1] * s];
  };
  const tip = off(inside ? ARROW_PX.far : ARROW_PX.near);
  const base = off(inside ? ARROW_PX.near : ARROW_PX.far);
  const h = u(ARROW_PX.half);
  return { points: [tip, [base[0] + t[0] * h, base[1] + t[1] * h], [base[0] - t[0] * h, base[1] - t[1] * h]], inside };
}
