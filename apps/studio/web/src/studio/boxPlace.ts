// Where the context box of a selected room or apartment goes (AP51, H135): its name, dimensions and design sheet sit
// above the object's outline on screen, centred on it, a small gap off; where there is no room above it on screen
// (zoomed in) the box is pinned to the top of the visible canvas, horizontally over the object as far as it fits; never
// over the object's middle. Screen pixels of the canvas; pure, no React.

/** An object's box on screen (pixels, y down). */
export type ScreenBox = { x0: number; y0: number; x1: number; y1: number };
/** Where the box goes: its top-left corner, and how it came there (`above` the object, `top` pinned to the canvas's
 *  top, `below` the object where the pinned box would cover its middle). */
export type BoxPlace = { left: number; top: number; at: "above" | "top" | "below" };

/** The gap between the object's outline and the box, in pixels. */
export const BOX_GAP = 10;
/** The margin the box keeps from the canvas's edges, in pixels (as the chips, `chipPlace`). */
export const BOX_PAD = 8;
/** The height of one row of chips, in pixels (`Chips.tsx` CHIP). */
export const BOX_H = 30;

/** The box of two screen points (any two opposite corners). */
export const screenBox = (a: { x: number; y: number }, b: { x: number; y: number }): ScreenBox => ({
  x0: Math.min(a.x, b.x),
  y0: Math.min(a.y, b.y),
  x1: Math.max(a.x, b.x),
  y1: Math.max(a.y, b.y),
});

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The place of a context box `width` by `height` pixels for the object `obj` on a canvas of `size`: above the object,
 * centred on the part of it on screen, `gap` pixels off; when that would leave the canvas's top, pinned there (at
 * `BOX_PAD`); when the pinned box would cover the object's middle (its centre point), below the object if it fits
 * there, else at the top beside the middle (left or right of it, whichever has room). Always inside the canvas as far
 * as it fits.
 */
export function boxAbove(obj: ScreenBox, size: { w: number; h: number }, width: number, height = BOX_H, gap = BOX_GAP): BoxPlace {
  const P = BOX_PAD;
  const maxLeft = Math.max(P, size.w - width - P);
  const maxTop = Math.max(P, size.h - height - P);
  // the part of the object on screen across (all of it when none is)
  const vx0 = Math.max(obj.x0, 0);
  const vx1 = Math.min(obj.x1, size.w);
  const cx = vx1 >= vx0 ? (vx0 + vx1) / 2 : (obj.x0 + obj.x1) / 2;
  const left = clamp(cx - width / 2, P, maxLeft);
  const above = obj.y0 - gap - height;
  if (above >= P) return { left, top: Math.min(above, maxTop), at: "above" };
  const mid = { x: (obj.x0 + obj.x1) / 2, y: (obj.y0 + obj.y1) / 2 };
  const covers = (l: number, t: number) => mid.x >= l && mid.x <= l + width && mid.y >= t && mid.y <= t + height;
  if (!covers(left, P)) return { left, top: P, at: "top" };
  const below = obj.y1 + gap;
  if (below <= maxTop) return { left, top: below, at: "below" };
  // the object fills the canvas and its middle lies in the top row: beside the middle at the top
  const toLeft = mid.x - gap - width;
  const toRight = mid.x + gap;
  const side = toRight <= maxLeft ? toRight : toLeft >= P ? toLeft : left;
  return { left: clamp(side, P, maxLeft), top: P, at: "top" };
}

/** Whether a box placed at `p` covers the object's middle (the centre of its box). */
export const coversMiddle = (p: { left: number; top: number }, width: number, height: number, obj: ScreenBox): boolean => {
  const x = (obj.x0 + obj.x1) / 2;
  const y = (obj.y0 + obj.y1) / 2;
  return x >= p.left && x <= p.left + width && y >= p.top && y <= p.top + height;
};
