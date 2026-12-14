// Showing what a reference points at (PERFORMANCE.md 5.3; T018 H106). A click on an issue in the Design performance panel
// selects its room or apartment, and when that room or apartment is off screen, or so small on screen that nothing can
// be read in it, the canvas pans and zooms until it is in view with a margin. When it is in view and readable the view
// stays as it is. A click on a bar of a line's histogram (PERFORMANCE.md 8.2, AP46; H123) zooms to its units every
// time: the box of their apartments is fitted (`fit`). No React here: the rule (`revealView`), the boxes it takes
// (`revealBoxes`) and the one channel from the panel to the canvas (`requestReveal`, `onReveal`); ui/DesignCanvas.tsx
// draws, through the `zoomTo` seam of studio/layers.ts.
import type { SelectionItem } from "./contract";
import { fitBox } from "./editor/gestures";
import type { Box, Size, View } from "./editor/gestures";

/** The share of the canvas on each side that counts as its edge: a box touching it is not in view with a margin. */
export const REVEAL_EDGE = 0.06;
/** A box whose larger side is below this many screen pixels is very small: no name or area fits in it. */
export const REVEAL_MIN_PX = 48;
/** Zooming in must at least take this share off the metres across, else the view stays (no nudging of a zoom that is
 *  nearly right already). */
export const REVEAL_ZOOM_GAIN = 0.8;

/** What the canvas does: pan (the view's centre moves, the zoom stays) or fit a box (through `zoomTo`). */
export type Reveal = { kind: "pan"; centerX: number; centerY: number } | { kind: "zoom"; box: Box };

const union = (a: Box | null, b: Box | null): Box | null =>
  !a ? b : !b ? a : { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };

/** The box of some rings (pairs `[x, y]`) moved down by `dy` (the floor's place in the stack); null when there is no point. */
export function ringsBox(rings: ReadonlyArray<ReadonlyArray<readonly [number, number]>>, dy = 0): Box | null {
  let out: Box | null = null;
  for (const r of rings)
    for (const [x, y] of r) {
      const yy = y + dy;
      out = out ? { minX: Math.min(out.minX, x), minY: Math.min(out.minY, yy), maxX: Math.max(out.maxX, x), maxY: Math.max(out.maxY, yy) } : { minX: x, minY: yy, maxX: x, maxY: yy };
    }
  return out;
}

/** Where a room and an apartment lie on the canvas's stack (world metres, the floor's offset included); null when the
 *  canvas does not draw it. */
export type RevealGeo = { room: (apartment: string, key: string) => Box | null; apartment: (apartment: string) => Box | null };

/** The box to bring into view (the selection's rooms and apartments together) and the box to fit when the view has to
 *  zoom in: a room is seen within its apartment, so the context is the apartment's box. Null when nothing has a place. */
export function revealBoxes(items: readonly SelectionItem[], geo: RevealGeo): { target: Box; context: Box } | null {
  let target: Box | null = null;
  let context: Box | null = null;
  for (const x of items) {
    const apt = geo.apartment(x.apartment);
    const room = x.room ? geo.room(x.apartment, x.room.key) : null;
    const own = room ?? apt;
    if (!own) continue;
    target = union(target, own);
    context = union(context, union(apt, own));
  }
  return target && context ? { target, context } : null;
}

/** What the view does for a box (`target`; `context` is what to fit when zooming in), or null when it stays:
 *  - in view with a margin and not very small: nothing, the zoom stays;
 *  - very small on screen: fit the context (the room's apartment) when that zooms in by a good share;
 *  - else off screen (or at the edge): pan to centre the box when it fits the view with its margin, else fit the box. */
export function revealView(target: Box, context: Box, t: View, size: Size, minPx = REVEAL_MIN_PX): Reveal | null {
  const k = t.metresAcross / size.w;
  const tw = target.maxX - target.minX;
  const th = target.maxY - target.minY;
  const innerW = size.w * k * (1 - 2 * REVEAL_EDGE);
  const innerH = size.h * k * (1 - 2 * REVEAL_EDGE);
  const inView =
    target.minX >= t.centerX - innerW / 2 && target.maxX <= t.centerX + innerW / 2 && target.minY >= t.centerY - innerH / 2 && target.maxY <= t.centerY + innerH / 2;
  const small = Math.max(tw, th) / k < minPx;
  if (small && fitBox(context, size).metresAcross < t.metresAcross * REVEAL_ZOOM_GAIN) return { kind: "zoom", box: context };
  if (inView) return null;
  if (tw <= innerW && th <= innerH) return { kind: "pan", centerX: (target.minX + target.maxX) / 2, centerY: (target.minY + target.maxY) / 2 };
  return { kind: "zoom", box: target };
}

/** The reveal for a selection on the canvas as it is now; with `fit` the box of the items' apartments is fitted whatever
 *  the view (a click on a bar). */
export function revealFor(items: readonly SelectionItem[], geo: RevealGeo, t: View, size: Size, minPx = REVEAL_MIN_PX, fit = false): Reveal | null {
  const b = revealBoxes(items, geo);
  if (!b) return null;
  return fit ? { kind: "zoom", box: b.context } : revealView(b.target, b.context, t, size, minPx);
}

// The channel: the panel says "show these" (`fit`: zoom to them whatever the view), the canvas (when it is open and not
// in the plan editor) listens.
const listeners = new Set<(items: SelectionItem[], fit: boolean) => void>();
export function onReveal(f: (items: SelectionItem[], fit: boolean) => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
export function requestReveal(items: SelectionItem[], fit = false): void {
  if (!items.length) return;
  for (const f of listeners) f(items, fit);
}
