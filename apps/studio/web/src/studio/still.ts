// The plan stays still across the steps (review round 2, R25, H284: "when moving through the steps i do not want the
// view on canvas to shift or to reload, that should be an experience of still working on the same model just refining
// it"). The camera is one transform for every step (ui/useBuilding.ts), read by her canvas as `metresAcross` of its own
// width around a centre (vendor Canvas.tsx; ui/fit.ts `viewBoxOf`). When the plan's box on the page changes (the left
// bar of steps 1 and 2 comes or goes, the chat line opens), the same transform zoomed and slid the drawing. `keepPlace`
// gives the transform that keeps every point of the model at its place on the page: the same metres per pixel, the
// view's corner moved by what the box moved. Pure; boxes in page pixels, the transform in metres. No React here.
import type { ViewerTransform } from "../building/herCanvas";

/** The plan's box on the page in pixels (as `getBoundingClientRect` gives it). */
export type Box = { left: number; top: number; width: number; height: number };

const sized = (b: Box) => b.width > 0 && b.height > 0;

/** Where a point of the model (metres) lies on the page with transform `t` in box `b`. */
export function pageOf(t: ViewerTransform, b: Box, p: readonly [number, number]): [number, number] {
  const ppm = b.width / t.metresAcross;
  const x0 = t.centerX - t.metresAcross / 2;
  const y0 = t.centerY - b.height / ppm / 2;
  return [b.left + (p[0] - x0) * ppm, b.top + (p[1] - y0) * ppm];
}

/** The transform that shows the model in box `after` where `t` showed it in box `before`; `t` itself when the box did
 *  not change or either box has no size. */
export function keepPlace(t: ViewerTransform, before: Box, after: Box): ViewerTransform {
  if (!sized(before) || !sized(after)) return t;
  if (before.left === after.left && before.top === after.top && before.width === after.width && before.height === after.height) return t;
  const ppm = before.width / t.metresAcross;
  const x0 = t.centerX - t.metresAcross / 2 + (after.left - before.left) / ppm;
  const y0 = t.centerY - before.height / ppm / 2 + (after.top - before.top) / ppm;
  const across = after.width / ppm;
  return { ...t, metresAcross: across, centerX: x0 + across / 2, centerY: y0 + after.height / ppm / 2 };
}

// The plan fades in once per page load (`.st-reveal`, /common/components.css), not at every step: steps 0 to 2 and 3 to
// 5 are two canvases (ui/BuildingCanvas.tsx, ui/DesignCanvas.tsx), and each mount played the reveal again, the plan
// gone for a moment and back, as if it were reloaded (R25).
const revealed = new Set<string>();
/** The reveal's classes the first time `key` asks in this page, "" every later time (a mount keeps what it got). */
export function revealOnce(key: string, classes: string): string {
  if (revealed.has(key)) return "";
  revealed.add(key);
  return classes;
}

// One plan across the four steps (R25, H294). Her canvas draws Building and Floor (ui/BuildingCanvas.tsx), the design
// canvas Apartments and Walls (ui/DesignCanvas.tsx). They used to swap, so the plan was mounted anew between Floor and
// Apartments: the design canvas's state, its overlays and its measured size came back from nothing. Both now stay
// mounted, stacked in one box with the one camera, and a step change only shows the one and hides the other. The design
// canvas needs a subdivision: it mounts when the first one is chosen (in Floor, hidden), and from then on stays.
export type PlanLayers = {
  /** her canvas: always mounted; shown in Building and Floor */
  her: { on: boolean };
  /** the design canvas: mounted while a subdivision is open; shown in Apartments and Walls */
  design: { on: boolean } | null;
  /** the note that the server sent no drawing (Apartments or Walls without a subdivision) */
  missing: boolean;
  /** the third state (H296, studio/outlines.ts): in Floor the design canvas's floor editor is shown over her place, the
   *  same box and camera, while the outlines of the subdivision in use are moved */
  outlines: boolean;
};
/** `run` (H334, `runOnPlan`): a fill or a structure run works or plays on the subdivision in use; the design canvas,
 *  which draws it (R10, ui/useLive.ts), is shown in any step, Floor included, until it is over. */
export function planLayers(design: boolean, hasSubdivision: boolean, outlines = false, run = false): PlanLayers {
  const edit = outlines && !design && hasSubdivision;
  const live = run && hasSubdivision;
  return { her: { on: !design && !edit && !live }, design: hasSubdivision ? { on: design || edit || live } : null, missing: design && !hasSubdivision, outlines: edit };
}

// The run shown while it runs, in Floor too (H334; 2026-12-08). Since the steps became functions (IN83, H316)
// the canvas shows what is in use (studio/ribbon.ts `canvasStep`): a first fill starts in Floor, where her canvas is
// shown, and nothing is in use until the fill ends, so its placements were played onto the design canvas hidden under
// her canvas and the architect saw the plain floor plan, then the result. While a fill or a structure run works (or was asked
// for) or its lines still play, the plan shows the design canvas; once it is over the step decides again.
export function runOnPlan(r: { subdivision: boolean; fill: boolean; structure: boolean; playing: boolean }): boolean {
  return r.subdivision && (r.fill || r.structure || r.playing);
}
