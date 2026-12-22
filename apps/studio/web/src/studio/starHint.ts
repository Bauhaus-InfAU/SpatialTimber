// What the star beside an apartment's type means ("3r*", "3 Zi.*"): the floor plan generator planned it as another type
// than its area fits now. The sentence (texts/canvas.ts `plannedAs`) shows where the pointer rests on the apartment
// (ui/StarHint.tsx) and under the chip of a selected one (ui/editor/FloorLevel.tsx). Pure: no React.
import { pointInPolygon } from "../building/her";
import type { Point2D } from "../building/her";
import { CANVAS } from "../texts/canvas";
import { textsIn } from "@spatialtimber/ui/lang";

export type Starred = { typeName?: string | null; retypedFrom?: string | null };
type Unit = Starred & { rings: readonly Point2D[][] };

/** The star's sentence for an apartment, in the language shown; null for one without a star. */
export const starWords = (u: Starred | null | undefined): string | null => (u?.retypedFrom && u.typeName ? textsIn(CANVAS).plannedAs(u.retypedFrom, u.typeName) : null);

/** The apartment under the world point `p` of the stacked floors (each `offset` metres below the last); `hide`: a floor
 *  that is not shown. A ring inside another is a hole. */
export function unitUnder<U extends Unit>(floors: readonly ({ units: readonly U[] } | undefined)[], offset: number, p: Point2D, hide?: (floor: number) => boolean): U | null {
  for (let i = 0; i < floors.length; i++) {
    if (!floors[i] || hide?.(i)) continue;
    const q = { x: p.x, y: p.y - offset * i };
    const hit = floors[i]!.units.find((u) => u.rings.filter((r) => pointInPolygon(q, r)).length % 2 === 1);
    if (hit) return hit;
  }
  return null;
}
