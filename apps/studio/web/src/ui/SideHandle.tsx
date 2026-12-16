/** @jsxRuntime automatic */
// The handle of a wall or an outline side that is dragged across itself: the shared look of the demo apps
// (@spatialtimber/ui), as the Apartment Mix's building outline shows a selected side: the running clay dash along the
// side and the white capsule across its middle. It is drawn by ui's PlanCentreLines on one selected segment (ui has no
// handle of its own outside PlanOutline, PlanCentreLines and PlanCore); its end points are not shown (styles/editor.css
// `.sd-handle`). It never takes the pointer: every place that uses it keeps its own press and its own cursor (the
// interior editor's grip, the wall between apartments, the building layers' edges).
import { PlanCentreLines } from "@spatialtimber/ui";

type P = readonly [number, number];

/** `a` and `b` the side's ends in the drawing's units, `k` units per screen pixel; `line` false: the capsule alone. */
export function SideHandle({ a, b, k, line = true }: { a: P; b: P; k: number; line?: boolean }) {
  return (
    <g className="sd-handle" data-line={line ? undefined : "off"}>
      <PlanCentreLines net={{ nodes: [{ at: [a[0], a[1]] }, { at: [b[0], b[1]] }], segs: [{ id: "side", a: 0, b: 1 }] }} k={k} selectedSeg={0} />
    </g>
  );
}
