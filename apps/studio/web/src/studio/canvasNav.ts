// The canvas's navigation and places (D3 round 3; ui APP_RULES.md 15 to 19, the architect's one canvas for every app): the wheel
// zooms at the pointer (6 to 400 px a metre), a drag on the empty canvas pans (after 4 px), Fit frames the plan in the
// part of the canvas the overlays leave free (Options and Select at the top, the floor picker on the left, the foot:
// the legend, the zoom row and the chat bar), and the view fits whenever what is shown changes until the visitor zooms
// or pans. The plan's level of detail is named in the zoom row. Pure; the page wires it (ui/useCanvasNav.ts).
import type { ViewerTransform } from "../building/herCanvas";
import type { Detail } from "./canvasDraw";
import { GRID_M } from "./canvasDraw";

/** The zoom's bounds in px a metre (APP_RULES.md 15). */
export const PX_PER_M = { min: 6, max: 400 } as const;
/** A press moves this far (px) before it pans. */
export const PAN_PX = 4;
/** One wheel notch or one press of + or − zooms by this factor. */
export const ZOOM_STEP = 1.2;

/** The places over the canvas (Canvas.dc.html), in px from its edges, that Fit leaves free: the Options pill and the
 *  Select pill at the top, the floor picker on the left. The foot is measured (ui `measureFoot`). The left is the
 *  floor picker (14 + 42 px) and, beside it, the roof's depth number (site/RoofGuide.tsx: it ends 28 px left of the
 *  roof and is some 50 px wide, of which FIT_PAD_PX holds 28): with 64 px the number stood under the picker. */
export const OVERLAY_PX = { top: 64, left: 112, right: 20 } as const;
/** What Fit adds round the plan (its dimensions and the roof's numbers stand outside the outline), px. */
export const FIT_PAD_PX = 28;

/** The size of a canvas in px. */
export type Size = { w: number; h: number };
/** A box in plan metres (y down, as her canvas draws). */
export type Box = { minX: number; minY: number; maxX: number; maxY: number };
/** The px each side of the canvas the overlays take. */
export type Margins = { top: number; right: number; bottom: number; left: number };

/** px a metre of a view on a canvas `w` px wide. */
export const pxPerM = (t: ViewerTransform, w: number): number => (t.metresAcross > 0 ? w / t.metresAcross : 0);

const clampAcross = (across: number, w: number) => Math.min(w / PX_PER_M.min, Math.max(w / PX_PER_M.max, across));

/** The view zoomed by `factor` (above 1 closer) keeping the plan point under the pointer `at` (px from the canvas's top
 *  left) where it is; within 6 to 400 px a metre. */
export function zoomAt(t: ViewerTransform, size: Size, at: { x: number; y: number }, factor: number): ViewerTransform {
  if (!(size.w > 0) || !(size.h > 0) || !(factor > 0)) return t;
  const k = t.metresAcross / size.w;   // metres a px
  const wx = t.centerX + (at.x - size.w / 2) * k;
  const wy = t.centerY + (at.y - size.h / 2) * k;
  const across = clampAcross(t.metresAcross / factor, size.w);
  const k2 = across / size.w;
  return { metresAcross: across, centerX: wx - (at.x - size.w / 2) * k2, centerY: wy - (at.y - size.h / 2) * k2 };
}

/** The factor of a wheel event's step (deltaY down: away, out). */
export const wheelFactor = (deltaY: number): number => (deltaY > 0 ? 1 / ZOOM_STEP : deltaY < 0 ? ZOOM_STEP : 1);

/** The view moved by a drag of `dx`, `dy` px (the plan follows the pointer). */
export function panBy(t: ViewerTransform, size: Size, dx: number, dy: number): ViewerTransform {
  const k = size.w > 0 ? t.metresAcross / size.w : 0;
  return { ...t, centerX: t.centerX - dx * k, centerY: t.centerY - dy * k };
}

/** Whether a press that moved `dx`, `dy` px is a drag (a pan) and no longer a click. */
export const isPan = (dx: number, dy: number): boolean => Math.hypot(dx, dy) >= PAN_PX;

/** The margins Fit keeps free: the overlays' places and the foot (`foot`, px: ui measureFoot of the canvas host). */
export function fitMargins(foot: number): Margins {
  return { top: OVERLAY_PX.top, right: OVERLAY_PX.right, bottom: Math.max(0, foot), left: OVERLAY_PX.left };
}

/** The view that frames `box` in the part of the canvas the margins leave free, padded by `pad` px all round; with no
 *  room left (a tiny canvas) the whole canvas. */
export function fitInto(box: Box, size: Size, m: Margins, pad = FIT_PAD_PX): ViewerTransform {
  const bw = Math.max(box.maxX - box.minX, 1), bh = Math.max(box.maxY - box.minY, 1);
  let fw = size.w - m.left - m.right - 2 * pad, fh = size.h - m.top - m.bottom - 2 * pad;
  let mm = m;
  if (fw < 80 || fh < 60) {
    mm = { top: 0, right: 0, bottom: 0, left: 0 };
    fw = Math.max(40, size.w - 2 * pad);
    fh = Math.max(40, size.h - 2 * pad);
  }
  const ppm = Math.min(fw / bw, fh / bh);
  const across = clampAcross(size.w / ppm, size.w);
  const k = across / size.w;
  // the free area's centre in px, and the box's centre put there
  const fx = mm.left + (size.w - mm.left - mm.right) / 2, fy = mm.top + (size.h - mm.top - mm.bottom) / 2;
  const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
  return { metresAcross: across, centerX: cx - (fx - size.w / 2) * k, centerY: cy - (fy - size.h / 2) * k };
}

/** The plan's level as the zoom row names it (APP_RULES.md 16): apartments (level 0), rooms (1), furniture (2). */
export const LEVEL_NAME: Record<Detail, string> = { 0: "apartments", 1: "rooms", 2: "furniture" };

/** The levels' thresholds in px a metre from the cell sizes of the settings (`zoom.rooms_from_px`, 14 px a 0.625 m cell
 *  is 22.4 px a metre; `zoom.furniture_from_px`, 40 is 64). */
export const levelPxPerM = (zoom: { rooms: number; furniture: number }): { rooms: number; furniture: number } => ({ rooms: zoom.rooms / GRID_M, furniture: zoom.furniture / GRID_M });

/** Whether a press on the plan pans rather than draws a box (Select): outside the plan's box grown by `grow` metres, and
 *  without Shift (Shift draws a box anywhere, adding to the selection as before). */
export function pressPans(at: { x: number; y: number } | null, box: Box | null, shift: boolean, grow = 1): boolean {
  if (shift || !at) return false;
  if (!box) return true;
  return at.x < box.minX - grow || at.x > box.maxX + grow || at.y < box.minY - grow || at.y > box.maxY + grow;
}

/** Whether the view is to be fitted again: the canvas is untouched (no zoom or pan since the last fit) and what it shows
 *  (its key: the building, the floor shown, the canvas's size, the foot's height) changed. */
export const refitDue = (touched: boolean, key: string, lastKey: string | null): boolean => !touched && key !== lastKey;
