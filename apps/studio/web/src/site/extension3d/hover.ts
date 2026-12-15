// What the hover label of the extension in 3D says (ui's Tip3D; the architect, 2026-12-15): an apartment its type over its
// name and area ("4-room apartment", "F3-01 · 91.2 m²"); a room of the selected apartment the apartment's type over the
// room's name and area ("Bedroom · 14.1 m²"); with an analysis shown, the analysis and the apartment over the room or
// the apartment, its value and its colour on the ramp ("Daylight · F3-01", "Bedroom", "0.82"). Pure: no React, no three.

export type Tip = { eyebrow?: string; label: string; value?: string; swatch?: string };
export type TipApartment = { id: string; typeName: string; area: number };
export type TipRoom = { name: string; area: number };
/** the analysis shown, and this unit's value in words and its colour */
export type TipValue = { title: string; value: string; colour: string };

const m2 = (a: number) => `${a.toFixed(1)} m²`;

/** "4r" as "4-room apartment"; a type the mix names otherwise as it is. */
export function typeWords(typeName: string): string {
  const m = /^(\d+)\s*r(?:oom)?$/i.exec(typeName.trim());
  return m ? `${m[1]}-room apartment` : typeName;
}

/** The label of what is under the cursor: an apartment, or a room of it. */
export function tipOf(apt: TipApartment, room: TipRoom | null, v: TipValue | null = null): Tip {
  if (v) {
    return {
      eyebrow: `${v.title} · ${apt.id}`,
      label: room ? `${room.name} · ${m2(room.area)}` : `${typeWords(apt.typeName)} · ${m2(apt.area)}`,
      value: v.value,
      swatch: v.colour,
    };
  }
  if (room) return { eyebrow: typeWords(apt.typeName), label: `${room.name} · ${m2(room.area)}` };
  return { eyebrow: typeWords(apt.typeName), label: `${apt.id} · ${m2(apt.area)}` };
}
