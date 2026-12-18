// The Building step's tool list on the plan (H290; IN80, IN81; section 7 option A of the proposal of round 2): the
// building and its roof, the outline, the grid, the cores and the supports, in this order, each ticked when set, and
// the one status line the step bar shows ("3 of 5 set: cores next"). The storeys are not here: they belong to the
// Design Brief with the mix (IN81). No React here.
import { boundingBox } from "../building/her";
import type { BuildingInputs, Prepared } from "../building/model";
import { supportsOffOutline } from "./supportsSpaced";

export type ToolItemId = "building" | "outline" | "grid" | "cores" | "supports";
/** `refused`: why the section is not set although it is drawn, as the Run button says it (Q2, T032 set it on an outline
 *  larger than the structure model's raster; since 2026-12-15 that is a warning only, building/outlineCheck.ts, and no
 *  section is refused for it) */
export type ToolItem = { id: ToolItemId; name: string; done: boolean; value: string; refused?: string };

const f = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : "-");

/** The five items with their state and a short value each. `address` names the picked building, when known;
 *  `overSpaced` the support points too far apart. */
export function toolItems(b: BuildingInputs, p: Pick<Prepared, "contours" | "cores" | "activeCores" | "footprintArea">, address: string | null = null, overSpaced = 0): ToolItem[] {
  const site = b.site ?? null;
  const box = p.contours.length ? boundingBox(p.contours.flatMap((c) => c.points)) : null;
  const n = site?.buildings.length ?? 0;
  const out = p.cores.length - p.activeCores.length;
  const off = b.supportPoints.length ? supportsOffOutline(b).length : 0;
  // 2026-12-15: an outline too large for the structure model is set as any other (the Size row and the plan warn; only
  // the structure is skipped)
  return [
    {
      id: "building",
      name: "Building and roof",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
      done: !!site,
      value: site ? `${address ?? `${n} ${n === 1 ? "building" : "buildings"}`}, base at ${f(site.roofHeight)} m` : "find it in 3D and pick it",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
    },
    {
      id: "outline",
      name: "Outline",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
      done: p.contours.length > 0,
      value: box ? `${f(box.maxX - box.minX, 2)} x ${f(box.maxY - box.minY, 2)} m, ${f(p.footprintArea, 0)} m²${site?.setback === "first-grid-line" ? ", set back to the grid" : ""}` : "draw the footprint of the extension",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
    },
    {
      id: "grid",
      name: "Grid",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
      done: !!site,
      value: site ? `0.625 m, north ${Math.round(site.northDeg)}° from the plan's up` : "0.625 m along the plan's axes; set with the building",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
    },
    {
      id: "cores",
      name: "Cores",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
      done: p.activeCores.length > 0,
      value: p.activeCores.length || out ? `${p.activeCores.length} inside the outline${out ? `, ${out} outside` : ""}` : "draw the stair cores",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
    },
    {
      id: "supports",
      name: "Supports",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
      // 2026-12-10: a support off the outline (a project saved before the rule) leaves the supports not set,
      // so nothing runs on them; any change of the building, or + Add, Supports, places them again
      done: b.supportPoints.length > 0 && off === 0,
      // H318 (IN86): with the outline and a core set the supports can be generated at once: the line says where
      value: off ? `${off} of ${b.supportPoints.length} outside the outline: + Add, Supports places them again` : b.supportPoints.length ? `${b.supportPoints.length} points${overSpaced ? `, ${overSpaced} over 6.25 m apart` : ""}` : p.contours.length && p.activeCores.length ? "none yet: + Add, Supports" : "place the support points",      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
    },
  ];
}

/** The step bar's line for the Building step: how many of the five are set and which comes next. */
export function buildingStatus(items: readonly ToolItem[]): string {
  const done = items.filter((i) => i.done).length;
  const next = items.find((i) => !i.done);
  return next ? `${done} of ${items.length} set: ${next.name.toLowerCase()} next` : `${done} of ${items.length} set: ready for Floor`;      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
}

/** The step bar's line while the city is searched (IN81). */
export const SEARCH_STATUS = "find the building: search an address or click one";      // not-text: not drawn: the page reads only id and done of an item (studio/briefButton.ts)
