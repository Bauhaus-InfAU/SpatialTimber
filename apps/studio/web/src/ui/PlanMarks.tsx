// The marks every step draws alike on the plan (R45, H302): the grid under the plan and the building's overall length
// and depth on each floor of the stack. Building and Floor (her canvas, ui/BuildingCanvas.tsx) and Apartments and Walls
// (ui/DesignCanvas.tsx) both call this module, and both draw the existing roof with its dimensions and the north arrow
// through site/RoofGuide.tsx, so going from one step to the next changes the content of the plan, never the look or the
// place of the grid or of the dimensions (R25). The dimensions' look is one (ui/CanvasMarks.tsx DimSvg, studio/dims.ts
// DIM_PX, the colours `--plan-dim-*` of styles/studio.css): her canvas's (apartment-mix-app Canvas.tsx BuildingDims:
// a 1 px grey line, straight ticks, 11 px numbers); her own overall dimensions are switched off on both canvases.
//
// Why the grid is drawn here: her canvas draws its grid through two SVG patterns with fixed ids (`grid-minor`,
// `grid-major`). With both canvases mounted (R25, H294) the page has every id twice, a `url(#grid-minor)` takes the first
// in the page, and that is the hidden canvas's (`visibility: hidden`), so the design canvas drew no grid at all. This
// grid has ids of its own per canvas, and her grid is switched off (styles/studio.css `.sn-pgrid-on`).
import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { GRID_STEP } from "../building/her";
import type { ViewerTransform } from "../building/herCanvas";
import type { XY } from "../design/model";
import { buildingDims, placeNumbers } from "../studio/dims";
import type { Box4, DimLine } from "../studio/dims";
import { viewBoxOf } from "./fit";
import { dimOffOf } from "./FrameSvg";
import type { Detail } from "../studio/canvasDraw";

/** A major grid line every this many grid steps (her Canvas.tsx `MAJOR_EVERY`: 8 x 0.625 m = 5 m). */
export const MAJOR_EVERY = 8;
/** The minor lines show once a grid step is more than this many pixels on screen (her Canvas.tsx `showMinorGrid`). */
export const MINOR_FROM_PX = 4;

/** The size of an element in pixels, kept up to date (her canvas measures itself the same way). */
export function useSize<T extends Element>(): [RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 1000, height: 700 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ width: el.clientWidth || 1000, height: el.clientHeight || 700 });
    const o = new ResizeObserver(read);
    o.observe(el);
    read();
    return () => o.disconnect();
  }, []);
  return [ref, size];
}

/** The grid under the plan: the 0.625 m lines (once they are far enough apart), the 5 m lines and the two axes, in her
 *  canvas's classes (`grid-minor-line`, `grid-major-line`, `axis-line`: her colours and the dark theme's), 1 px wide.
 *  Placed before her canvas in the viewer, so it lies under everything she draws. */
export function PlanGrid({ transform }: { transform: ViewerTransform }) {
  const [ref, size] = useSize<SVGSVGElement>();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const vb = viewBoxOf(transform, size.width, size.height);
  const ppm = size.width / transform.metresAcross;
  const u = (px: number) => px / ppm;
  const major = GRID_STEP * MAJOR_EVERY;
  const far = 2000;
  return (
    <svg ref={ref} className="sn-pgrid" viewBox={vb.join(" ")} aria-hidden="true">
      <defs>
        <pattern id={`${id}-minor`} width={GRID_STEP} height={GRID_STEP} patternUnits="userSpaceOnUse">
          <path className="grid-minor-line" d={`M ${GRID_STEP} 0 L 0 0 0 ${GRID_STEP}`} strokeWidth={u(1)} />
        </pattern>
        <pattern id={`${id}-major`} width={major} height={major} patternUnits="userSpaceOnUse">
          <path className="grid-major-line" d={`M ${major} 0 L 0 0 0 ${major}`} strokeWidth={u(1)} />
        </pattern>
      </defs>
      {ppm * GRID_STEP > MINOR_FROM_PX && <rect x={-far} y={-far} width={2 * far} height={2 * far} fill={`url(#${id}-minor)`} />}
      <rect x={-far} y={-far} width={2 * far} height={2 * far} fill={`url(#${id}-major)`} />
      <line className="axis-line" x1={-far} y1={0} x2={far} y2={0} strokeWidth={u(1)} />
      <line className="axis-line" x1={0} y1={-far} x2={0} y2={far} strokeWidth={u(1)} />
    </svg>
  );
}

/** The facade's outer face past its grid line: half the panel, the insulation, the cladding (studio/walls.ts WallsLook). */
export const outerOffOf = (look: { panel: number; insulation: number; cladding: number }): number => look.panel / 2 + look.insulation + look.cladding;

/** Where the dimensions outside the building start past the facade's grid line: the outer face, or past the frame's
 *  columns where there is a frame (support points; ui/FrameSvg.tsx `dimOffOf`). */
export const planDimOff = (outerOff: number, hasFrame: boolean, detail: Detail, u: (px: number) => number): number => (hasFrame ? dimOffOf(outerOff, detail, u) : outerOff);

/**
 * The building's overall length and depth on each of `floors` floors of the stack (AP56; studio/dims.ts `buildingDims`),
 * the floors `offset` apart: `dimOff` the distance of the extension lines' start past the facade's grid line, `sel` a
 * selection's own dimensions (the overall moves out beyond them on the selection's floor, `selDy`). The length gets the
 * gap down to the next floor. The one placement of both canvases.
 */
export function overallDimLines(contours: XY[][], floors: number, offset: number, dimOff: number, u: (px: number) => number, sel: readonly DimLine[] = [], selDy: number | null = null): DimLine[] {
  if (!contours.length) return [];
  const ys = contours.flat().map((q) => q[1]);
  const gap = Math.min(...ys) + offset - dimOff - (Math.max(...ys) + dimOff);
  const n = Math.max(floors, 1);
  const out: DimLine[] = [];
  for (let fi = 0; fi < n; fi++) {
    const dy = offset * fi;
    out.push(...buildingDims(contours.map((r) => r.map((q) => [q[0], q[1] + dy] as XY)), dimOff, u, selDy !== null && Math.abs(selDy - dy) < 1e-6 ? sel : [], fi < n - 1 ? gap : Infinity));
  }
  return out;
}

/** The building's overall dimensions with their numbers kept clear of `avoid` (the roof's numbers, site/RoofGuide.tsx
 *  `roofLabelBoxes`, which stand beside the same facades): a number in the way moves along its line (studio/dims.ts
 *  `placeNumbers`). */
export const placedOverall = (lines: DimLine[], u: (px: number) => number, avoid: readonly Box4[]): DimLine[] => (avoid.length ? placeNumbers(lines, u, avoid) : lines);

/** An overlay over her canvas in her view box (ui/fit.ts `viewBoxOf`), for marks drawn on top of her plan; `children`
 *  gets `u`, screen pixels in metres. */
export function PlanOverlay({ transform, className = "", children }: { transform: ViewerTransform; className?: string; children: (u: (px: number) => number, width: number) => ReactNode }) {
  const [ref, size] = useSize<SVGSVGElement>();
  const vb = viewBoxOf(transform, size.width, size.height);
  const u = (px: number) => (px * transform.metresAcross) / size.width;
  return (
    <svg ref={ref} className={`sd-overlay${className ? ` ${className}` : ""}`} viewBox={vb.join(" ")} aria-hidden="true">
      {children(u, size.width)}
    </svg>
  );
}
