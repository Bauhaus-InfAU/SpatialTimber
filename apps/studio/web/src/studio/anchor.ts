// Points on the design canvas resolved to what lies there (AP13): the floor of the stack, the apartment, the room of
// the design drawn in it and that design. The canvas draws floor f of the stack shifted down by `offset * f` (her
// floorStackOffset); designs are drawn in their floor's own frame. Anchors are stored in the floor's own frame, so a pin
// stays on its apartment whatever the stack's offset.
import { pointInPolygon } from "../building/her";
import type { FloorLayout, Point2D } from "../building/her";
import type { Apartment } from "../building/subdivision";
import type { Placed, XY } from "../design/model";
import type { Anchor, RoomRef } from "./contract";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { SHARED } from "../texts/shared";

/** What the canvas draws per apartment now: the accepted design, or the open sheet's proposal instead. */
export type Shown = { design: string | null; drawing: Placed | null };

export type CanvasModel = {
  layouts: FloorLayout[];
  offset: number;
  apartments: Apartment[];
  shown: Record<string, Shown>;
  outlineKeys?: Record<string, string | null | undefined>;
  /** the box of the building's outline (contours), for points between the apartments */
  box: { minX: number; minY: number; maxX: number; maxY: number } | null;
  /** the one floor of the stack shown (the floor selector, IN97, H333): a point resolves on it only; null or absent:
   *  every floor */
  only?: number | null;
};

/** Even-odd test over a ring list (rooms may have holes). */
export function inRings(p: Point2D, rings: XY[][]): boolean {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i];
      const [xj, yj] = r[j];
      if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** The floor copy a point lies in: inside an apartment of it, else inside its outline box (1 m margin). */
function floorOf(p: Point2D, m: CanvasModel): { index: number; dy: number; apt: Apartment | null } | null {
  const off = (f: number) => m.only !== null && m.only !== undefined && f !== m.only;
  for (let f = 0; f < m.layouts.length; f++) {
    if (off(f)) continue;
    const dy = m.offset * f;
    const q = { x: p.x, y: p.y - dy };
    const unit = m.layouts[f].units.find((u) => u.rings.length > 0 && pointInPolygon(q, u.rings[0]));
    if (unit) {
      const apt = m.apartments.find((a) => a.floor === m.layouts[f].floor && a.unitId === unit.id) ?? null;
      return { index: f, dy, apt };
    }
  }
  if (m.box) {
    for (let f = 0; f < m.layouts.length; f++) {
      if (off(f)) continue;
      const dy = m.offset * f;
      const y = p.y - dy;
      if (p.x >= m.box.minX - 1 && p.x <= m.box.maxX + 1 && y >= m.box.minY - 1 && y <= m.box.maxY + 1) return { index: f, dy, apt: null };
    }
  }
  return null;
}

function roomAt(q: Point2D, s: Shown | undefined): RoomRef | null {
  const r = s?.drawing?.rooms.find((x) => inRings(q, x.rings));
  return r ? { key: r.key, name: r.name } : null;
}

/** The apartment under a point with the room under it (when a design is drawn there): what a Select click hits. */
export function hitAt(p: Point2D, m: CanvasModel): { apartment: string; room: RoomRef | null; design: string | null } | null {
  const f = floorOf(p, m);
  if (!f?.apt) return null;
  const s = m.shown[f.apt.id];
  return { apartment: f.apt.id, room: roomAt({ x: p.x, y: p.y - f.dy }, s), design: s?.design ?? null };
}

/** A Comment click resolved: floor, apartment, room and design where they exist, in the floor's own frame. */
export function anchorAt(p: Point2D, m: CanvasModel): Anchor {
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const f = floorOf(p, m);
  if (!f) return { x: r3(p.x), y: r3(p.y), floor: null, apartment: null, room: null, design: null, outline_key: null };
  const q = { x: p.x, y: p.y - f.dy };
  const floor = m.layouts[f.index].floor;
  if (!f.apt) return { x: r3(q.x), y: r3(q.y), floor, apartment: null, room: null, design: null, outline_key: null };
  const s = m.shown[f.apt.id];
  const room = roomAt(q, s);
  return { x: r3(q.x), y: r3(q.y), floor, apartment: f.apt.id, room, design: s?.design ?? null, outline_key: m.outlineKeys?.[f.apt.id] ?? null };
}

/** Where a stored anchor is drawn on the canvas (its floor's copy of the stack). */
export function anchorPoint(a: Anchor, m: Pick<CanvasModel, "layouts" | "offset">): Point2D {
  if (a.floor === null || a.floor === undefined) return { x: a.x, y: a.y };
  const f = m.layouts.findIndex((l) => l.floor === a.floor);
  return { x: a.x, y: a.y + (f >= 0 ? m.offset * f : 0) };
}

/** A plain place of an anchor for the chips and pins: "F2-03, bedroom 2" or "floor 2" or "outside the building", in
 *  the language shown (texts/shared.ts). */
export function anchorPlace(a: Anchor): string {
  const t = textsIn(SHARED);
  if (a.apartment) return a.room ? t.placeRoom(a.apartment, a.room.name) : a.apartment;
  if (a.floor !== null && a.floor !== undefined) return t.placeFloor(a.floor + 1);
  return t.placeOutside;
}
