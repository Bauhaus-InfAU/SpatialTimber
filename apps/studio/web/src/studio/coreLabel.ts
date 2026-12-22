// The labels of the design canvas that a dimension's numbers keep clear of (H143; studio/dims.ts `placeNumbers`), as boxes
// in world metres: where the Apartment Mix's canvas writes a core's label (apartment-mix-app Canvas.tsx ShapeView: the name over
// the area, in the lobby of a core with a plan, else at its centroid; her sizes in screen pixels: the name 11 px bold
// with 0.06 em letter spacing 3 px above the anchor, the area 10 px 10 px below it, 13 and 12 px, 8 and 9 px for a core
// without a plan), an apartment's id tag with its type and area (studio/aptLabel.ts) and a room's name and area
// (studio/canvasDraw.ts `roomLabels`, drawn in ui/DesignCanvas.tsx), and at the furniture level each piece of furniture.
// The text widths are estimates per character, with a margin. No React here.
import { corePlan, pointInPolygon, polygonArea, polygonCentroid, toWorld } from "../building/her";
import type { Shape } from "../building/her";
import type { Box4 } from "./dims";
import { APT_LABEL, tagPx } from "./aptLabel";
import type { AptLabel } from "./aptLabel";
import { LABEL, furnitureOf, roomLabelPx } from "./canvasDraw";
import type { RoomLabel } from "./canvasDraw";
import type { Placed } from "../design/model";

/** The width of a character of her labels as a share of the font size: the bold name with its letter spacing, the area. */
const CHAR = { name: 0.68, area: 0.58 };
/** The margin around the label's box, px. */
const MARGIN = 2;
/** The least scale, in px a metre, at which a core's name and area stand clear of the door arrows and the wall in its
 *  lobby; the label is not drawn below it (styles/studio.css `.sn-core-small`). */
export const CORE_LABEL_PX = 18;

/** The box [x0, y0, x1, y1] in world metres of a core's label as her canvas draws it, moved down by `dy` (the floor's
 *  place in the stack); null where she draws none (the core's centroid outside it, or no core). */
export function coreLabelBox(core: Shape, contours: Shape[], u: (px: number) => number, dy = 0): Box4 | null {
  if (core.kind !== "core" || core.points.length < 3) return null;
  const centroid = polygonCentroid(core.points);
  if (!pointInPolygon(centroid, core.points)) return null;
  const plan = corePlan(core, contours);
  const at = plan ? toWorld(plan.frame, plan.label.u, plan.label.v) : centroid;
  const nameFs = plan ? 11 : 13;
  const areaFs = plan ? 10 : 12;
  const area = `${polygonArea(core.points).toFixed(1)} m²`;
  const half = Math.max(core.name.length * nameFs * CHAR.name, area.length * areaFs * CHAR.area) / 2 + MARGIN;
  const nameY = at.y - u(plan ? 3 : 8);
  const areaY = at.y + u(plan ? 10 : 9);
  const box: Box4 = [at.x - u(half), nameY - u(nameFs / 2 + MARGIN) + dy, at.x + u(half), areaY + u(areaFs / 2 + MARGIN) + dy];
  return box;
}

/** The box of an apartment's label (its id tag, the type beside it, the area under it), in world metres. */
export function aptLabelBox(id: string, l: AptLabel, u: (px: number) => number): Box4 {
  const t = tagPx(id);
  const xs = [l.id[0] - u(t.w / 2), l.id[0] + u(t.w / 2)];
  const ys = [l.id[1] - u(t.h / 2), l.id[1] + u(t.h / 2)];
  if (l.type) {
    xs.push(l.type.at[0] + u(l.type.text.length * APT_LABEL.type * LABEL.charSans));
    ys.push(l.type.at[1] - u(APT_LABEL.type / 2), l.type.at[1] + u(APT_LABEL.type / 2));
  }
  if (l.area) {
    const w = u((l.area.text.length * APT_LABEL.area * LABEL.charMono) / 2);
    xs.push(l.area.at[0] - w, l.area.at[0] + w);
    ys.push(l.area.at[1] - u(APT_LABEL.area / 2), l.area.at[1] + u(APT_LABEL.area / 2));
  }
  const m = u(MARGIN);
  return [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m];
}

/** The box of a room's label (its name, the area under it) as the design canvas draws it, moved down by `dy`. */
export function roomLabelBox(l: RoomLabel, u: (px: number) => number, dy = 0): Box4 {
  const px = roomLabelPx(l);
  const w = px.w / 2 + MARGIN;
  const h = px.h / 2 + MARGIN;
  return [l.at[0] - u(w), l.at[1] + dy - u(h), l.at[0] + u(w), l.at[1] + dy + u(h)];
}

/** The box of each piece of a plan's furniture (its lines' extent), moved down by `dy`. */
export function furnitureBoxes(d: Placed, dy = 0): Box4[] {
  return furnitureOf(d).flatMap((pc) => {
    const pts = pc.lines.flatMap((l) => l.points);
    if (!pts.length) return [];
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    return [[Math.min(...xs), Math.min(...ys) + dy, Math.max(...xs), Math.max(...ys) + dy] as Box4];
  });
}
