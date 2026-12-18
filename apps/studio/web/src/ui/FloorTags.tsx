/** @jsxRuntime automatic */
// The caption over each floor of the stack ("FLOOR 1 · 5 units", German "GESCHOSS 1 · 5 Wohnungen"). Her canvas (the
// Apartment Mix's Canvas.tsx, unchanged) writes it in English only (`text.floor-tag`), so the studio hides hers
// (styles/studio.css) and draws its own at the same place, in the language shown: at the plan box's left, 12 px over
// its top, 11 px high, a floor of the stack moved down by the stack's step; shown as hers, with more than one floor.
// A floor her canvas does not draw is not captioned either (`hide`), and a floor the studio moves by its style
// (ui/herFloors.ts) is moved the same way (`move`); `clip` is the drawing's clip-path while the floor selector moves.
import type { CSSProperties } from "react";
import { useTexts } from "@spatialtimber/ui/lang";
import { boundingBox, floorStackOffset } from "../building/her";
import type { Point2D } from "../building/her";
import type { ViewerTransform } from "../building/herCanvas";
import { CANVAS } from "../texts/canvas";
import { viewBoxOf } from "./fit";
import { useSize } from "./PlanMarks";

export function FloorTags({ transform, shapes, floors, layouts, clip = null, hide, move }: {
  transform: ViewerTransform;
  shapes: readonly { points: Point2D[] }[];
  /** the floors her canvas draws (as given to it) */
  floors: number;
  /** her floor layouts (as given to her canvas): a floor with one says how many apartments it has */
  layouts: readonly ({ units: readonly unknown[] } | undefined)[] | null;
  clip?: string | null;
  hide?: (floor: number) => boolean;
  move?: (floor: number) => string | null;
}) {
  const t = useTexts(CANVAS);
  const [ref, size] = useSize<SVGSVGElement>();
  const vb = viewBoxOf(transform, size.width, size.height);
  const u = (px: number) => (px * transform.metresAcross) / size.width;
  const points = shapes.flatMap((s) => s.points);
  const on = points.length > 0 && floors > 1;
  const box = on ? boundingBox(points) : null;
  const step = on ? floorStackOffset(points) : 0;
  return (
    <svg ref={ref} className="sd-overlay sn-floor-tags" viewBox={vb.join(" ")} aria-hidden="true" style={clip ? ({ clipPath: clip } as CSSProperties) : undefined}>
      {box && Array.from({ length: floors }, (_, floor) => {
        if (hide?.(floor)) return null;
        const moved = move?.(floor) ?? null;
        return (
          <text key={floor} className="sn-floor-tag" x={box.minX} y={box.minY - u(12) + (moved === null ? step * floor : 0)} fontSize={u(11)} style={moved === null ? undefined : { transform: moved }}>
            {t.floorTag(floor + 1, layouts?.[floor] ? layouts[floor]!.units.length : null)}
          </text>
        );
      })}
    </svg>
  );
}
