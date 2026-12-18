// What the hover label of the extension in 3D says (ui's Tip3D; the architect, 2026-12-15): an apartment its type over its
// name and area ("4-room apartment", "F3-01 · 91.2 m²"); a room of the selected apartment the apartment's type over the
// room's name and area ("Bedroom · 14.1 m²"); with an analysis shown, the analysis and the apartment over the room or
// the apartment, its value and its colour on the ramp ("Daylight · F3-01", "Bedroom", "0.82"); and what a pointer hits
// (`hitAlong`). Pure: no React, no three.
import { hitAt } from "../../studio/anchor";
import type { CanvasModel } from "../../studio/anchor";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { SITE } from "../../texts/site";

export type Tip = { eyebrow?: string; label: string; value?: string; swatch?: string };
export type TipApartment = { id: string; typeName: string; area: number };
export type TipRoom = { name: string; area: number };
/** the analysis shown, and this unit's value in words and its colour */
export type TipValue = { title: string; value: string; colour: string };

const m2 = (a: number) => textsIn(SITE).tipArea(a);
const roomOf = (name: string) => textsIn(SITE).tipRoom(name);

/** "4r" as "4-room apartment"; a type the mix names otherwise as it is. */
export function typeWords(typeName: string): string {
  return textsIn(SITE).typeWords(typeName);
}

/** The label of what is under the cursor: an apartment, or a room of it. */
export function tipOf(apt: TipApartment, room: TipRoom | null, v: TipValue | null = null): Tip {
  if (v) {
    return {
      eyebrow: `${v.title} · ${apt.id}`,
      label: room ? `${roomOf(room.name)} · ${m2(room.area)}` : `${typeWords(apt.typeName)} · ${m2(apt.area)}`,
      value: v.value,
      swatch: v.colour,
    };
  }
  if (room) return { eyebrow: typeWords(apt.typeName), label: `${roomOf(room.name)} · ${m2(room.area)}` };
  return { eyebrow: typeWords(apt.typeName), label: `${apt.id} · ${m2(apt.area)}` };
}

/** What a pointer's ray hits on a storey (hover and click alike, so what lights up is what a click selects): the
 *  apartment, and its room, whose box the ray enters at `p`, the nearest hit on any face of a drawn storey (its top or a
 *  side). A hit on a side lies on the apartment's outline, where a point-in-plan test could go either way; one step of
 *  `step` metres along the ray, into the box, settles it. A hit on the outer face of an apartment at detail lies out
 *  of its outline by the facade's layers: further steps (to 0.45 m, more than panel, insulation and cladding) reach it.
 *  `p` and `dir` in the storey's frame (x the plan's x, z its y), `dy` the storey's shift in the plan's stack. */
export function hitAlong(p: readonly [number, number, number], dir: readonly [number, number, number], dy: number, model: CanvasModel, step = 0.05): ReturnType<typeof hitAt> {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  for (const s of [step, 0.15, 0.3, 0.45]) {
    const h = hitAt({ x: p[0] + (dir[0] / l) * s, y: p[2] + (dir[2] / l) * s + dy }, model);
    if (h) return h;
  }
  return null;
}

/** A hit of the pointer's ray in the ray's order: on something see-through (a facade slab in the Walls analysis, a
 *  ghost while apartments are selected), something solid (a wall slab, the selected apartment's walls and rooms, a
 *  box), or anything else. */
export type See = "through" | "solid" | null;

/** What the pointer means (hover and click alike): along the ray the first solid hit, looking through the see-through
 *  ones before it; the first see-through hit only when nothing solid lies behind it. Anything else in between ends the
 *  walk; null when the ray meets neither first. */
export function firstSolid<H>(hits: readonly H[], see: (h: H) => See, storeyOf?: (h: H) => number): H | null {
  let through: H | null = null;
  for (const h of hits) {
    const s = see(h);
    // a solid behind a see-through hit wins only on the ghost's own storey: a ghost of another storey in front of the
    // selected apartment is what the pointer means (every storey shown)
    if (s === "solid") return through && storeyOf && storeyOf(h) !== storeyOf(through) ? through : h;
    if (s === "through") { through ??= h; continue; }
    break;
  }
  return through;
}

/** A hit of the pointer's ray in the Walls analysis, in the ray's order: on a see-through facade slab, a solid wall slab
 *  (inner or boundary), or anything else. */
export type SlabHit = { slab: "facade" | "solid" | null };

/** The wall the pointer means (firstSolid with the facade slabs see-through). */
export function pickSlab<H extends SlabHit>(hits: readonly H[]): H | null {
  return firstSolid(hits, (h) => (h.slab === "solid" ? "solid" : h.slab === "facade" ? "through" : null));
}

/** Whether a pointer's press and release lie close enough for a click (an orbit's drag is none). */
export const isClick = (down: readonly [number, number] | null, up: readonly [number, number], px = 4): boolean => !!down && Math.hypot(up[0] - down[0], up[1] - down[1]) <= px;
