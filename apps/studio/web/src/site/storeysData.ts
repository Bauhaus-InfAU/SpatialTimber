// The designed storeys as the 2D design canvas holds them, handed to the 3D view (H298; DESIGN.md 5.2, IN16). The design
// canvas (ui/DesignCanvas.tsx) already works out per floor of its stack what the walls are made of (`wallFloors`: the
// building's contour, the apartments with the plans drawn unfaded, the corridors, the windows, the walls that do not
// carry) and how the plan is selected; it publishes those references here whenever they change, and the 3D scene
// (src/site/Storeys3D.tsx, loaded with the 3D view) builds its storeys from them. Nothing is computed here, so the 2D
// canvas pays nothing for it; no module of three is imported (tests/bundle3d.test.ts).
import { useCallback, useSyncExternalStore } from "react";
import type { CanvasModel } from "../studio/anchor";
import type { AptFails, SelectionItem } from "../studio/contract";
import type { FloorInput, FloorShapes, WallsLook } from "../studio/walls";
import type { DoorWidths } from "../studio/settings";
import type { XY } from "../design/model";

export type StoreysData = {
  /** the subdivision drawn */
  sid: string | null;
  /** the canvas's model: the floors (her layouts, with each unit's colour), the stack's offset, the apartments, the
   *  design each one shows */
  model: CanvasModel;
  /** per floor of the stack, in its order: the shift down the page and what its walls are made of */
  floors: readonly { dy: number; input: FloorInput }[];
  look: WallsLook;
  widths: DoorWidths;
  /** the walls the canvas drew per floor (from the rooms' level on; else none), with what they were made from: the 3D
   *  view takes them over instead of working them out again */
  walls?: readonly ({ input: FloorInput; look: WallsLook; widths: DoorWidths; shapes: FloorShapes; doors: Record<string, { a: XY; b: XY }[]> } | undefined)[];
  /** the cores of the building (plan metres) */
  cores: readonly XY[][];
  selection: SelectionItem[];
  /** the apartments whose interior in use does not comply, with the reasons (studio/failMarks.ts `failsOf`): their tags */
  fails?: Readonly<Record<string, AptFails>>;
  onSelect: (s: SelectionItem[]) => void;
};

let now: StoreysData | null = null;
const listeners = new Set<() => void>();

export function storeysNow(): StoreysData | null {
  return now;
}
export function publishStoreys(d: StoreysData | null): void {
  if (d === now) return;
  now = d;
  for (const f of listeners) f();
}
export function onStoreys(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
/** The storeys published; a host re-renders on a change only while `live` (the 3D view asked for): hidden, the 2D
 *  canvas's changes during a run cost the 3D view nothing, and the next look reads what is there then. */
export function useStoreys(live = true): StoreysData | null {
  const sub = useCallback((f: () => void) => (live ? onStoreys(f) : () => undefined), [live]);
  return useSyncExternalStore(sub, storeysNow, storeysNow);
}
