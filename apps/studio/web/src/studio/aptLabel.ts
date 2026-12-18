// An apartment's label on the design canvas where no plan is drawn in it (H085, the fix seen in H084's screenshots:
// zoomed out, her canvas drew the type "1r" over the area "34.1 m²"). Her own labels (apartment-mix-app Canvas.tsx
// UnitsLayer, type and area at the centre) are switched off on our canvas (styles/studio.css, `.sd-viewer .unit-label-*`)
// and ours are drawn instead: the id in its tag, the type beside the tag, the area below it, all in screen pixels, so
// the three never overlap at any zoom. Where the whole label does not fit in the outline, the id tag alone (as before);
// where not even the tag fits, nothing. No React here.
import type { XY } from "../design/model";
import { fitPoint, GRID_M, LABEL } from "./canvasDraw";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";

/** Sizes of the label in screen pixels (the id tag's from LABEL). */
export const APT_LABEL = { type: 10.5, area: 9.5, gap: 4 };

export type AptLabel = {
  /** the centre of the id tag */
  id: XY;
  /** the type, its left end (text-anchor start) beside the tag */
  type: { at: XY; text: string } | null;
  /** the area, centred under the tag; `warn` when the apartment is outside its type's area band */
  area: { at: XY; text: string; warn: boolean } | null;
};

/** The area in words with her mark of a violation of the type's band: ▲ above, ▼ below, ! another. */
export function areaWords(area: number, violations: string[] = []): { text: string; warn: boolean } {
  const mark = violations.some((v) => /over|above/.test(v)) ? " ▲" : violations.some((v) => /under|below/.test(v)) ? " ▼" : violations.length ? " !" : "";
  return { text: `${textsIn(CANVAS).area(area)}${mark}`, warn: violations.length > 0 };
}

/** The tag's width and height in pixels for an id. */
export const tagPx = (id: string) => ({ w: id.length * LABEL.id * LABEL.charMono + 2 * LABEL.pad, h: LABEL.id + 2 * LABEL.pad });

/**
 * Where an apartment's label goes: the block of the id tag with the type beside it and the area below, at the centre
 * of the outline or the nearest point where the block fits; else the id tag alone where it fits; else null. `u` turns
 * screen pixels into world metres.
 */
export function aptLabelAt(id: string, type: string | null, area: { text: string; warn: boolean } | null, rings: XY[][], centre: XY, u: (px: number) => number): AptLabel | null {
  if (!rings.length || !rings[0].length) return null;
  const tag = tagPx(id);
  const typeW = type ? type.length * APT_LABEL.type * LABEL.charSans : 0;
  const areaW = area ? area.text.length * APT_LABEL.area * LABEL.charMono : 0;
  const rowW = tag.w + (type ? APT_LABEL.gap + typeW : 0);
  const w = Math.max(rowW, areaW) + 2 * LABEL.pad;
  const h = tag.h + (area ? APT_LABEL.gap + APT_LABEL.area : 0) + 2 * LABEL.pad;
  const at = (type || area) ? fitPoint(rings, centre, u(w), u(h), GRID_M) : null;
  if (at) {
    // the block's top row: the tag and the type, centred as a row; the area under it
    const top = at[1] - u(h / 2) + u(LABEL.pad);
    const left = at[0] - u(rowW / 2);
    const idAt: XY = [left + u(tag.w / 2), top + u(tag.h / 2)];
    return {
      id: idAt,
      type: type ? { at: [left + u(tag.w + APT_LABEL.gap), idAt[1]], text: type } : null,
      area: area ? { at: [at[0], top + u(tag.h + APT_LABEL.gap + APT_LABEL.area / 2)], text: area.text, warn: area.warn } : null,
    };
  }
  const only = fitPoint(rings, centre, u(tag.w), u(tag.h), GRID_M);
  return only ? { id: only, type: null, area: null } : null;
}
