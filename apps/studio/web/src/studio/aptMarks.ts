// Apartments selected, taken out and locked on the plan (T028, H342; IN20, IN104 to IN107; the approved proposal H337
// v3, section 06). No React here: what the plan draws per apartment (the lock, the hatch of an interior taken out),
// which apartments a box touches, what L and Delete do with a selection, and their words. The server holds the state
// (`stc_studio.locks`: routes apartments_state, apartments_take_out, apartments_lock); the designs answer
// carries per apartment `lock` {locked, by} and `taken_out`.
import { textsIn } from "@spatialtimber/ui/lang";
import { DESIGNS } from "../texts/designs";
import { pointInPolygon } from "../building/her";
import type { Point2D } from "../building/her";
import type { AptDesigns, SelectionItem } from "./contract";
import type { BuildingInputs } from "../building/model";
import type { CanvasModel } from "./anchor";
import { supportsOnly } from "./chain";

/** Who locked an apartment: the architect by hand, or IN20 (a design they chose, edited or had redesigned). */
export type LockBy = "hand" | "auto" | null;
export type AptMark = {
  locked: boolean;
  by: LockBy;
  /** its interior was taken out (Delete) and no run has placed one since */
  takenOut: boolean;
  /** no interior in use */
  empty: boolean;
  /** H350: its locked rooms (room keys of the design in use) */
  rooms: string[];
};

const NONE: AptMark = { locked: false, by: null, takenOut: false, empty: true, rooms: [] };

/** The marks of one apartment from the designs answer. */
export function markOf(d: AptDesigns | undefined): AptMark {
  if (!d) return NONE;
  const l = d.lock;
  const by: LockBy = l?.by === "hand" || l?.by === "auto" ? l.by : null;
  const rooms = d.accepted && Array.isArray(d.room_locks) ? d.room_locks.filter((x) => typeof x === "string") : [];
  return { locked: !!l?.locked, by, takenOut: !d.accepted && typeof d.taken_out === "string" && !!d.taken_out, empty: !d.accepted, rooms };
}

/** The marks of every apartment of the answer. */
export function marksOf(designs: Record<string, AptDesigns>): Record<string, AptMark> {
  return Object.fromEntries(Object.entries(designs).map(([a, d]) => [a, markOf(d)]));
}

/** The plan's drawing classes of an apartment (tested: the same lock for a hand lock and IN20's, the hatch of an
 *  interior taken out, the selection). */
export function aptClasses(m: AptMark, selected: boolean): string[] {
  const out: string[] = [];
  if (selected) out.push("dz-sel");
  if (m.locked) out.push("dz-locked", m.by === "hand" ? "dz-locked-hand" : "dz-locked-auto");
  if (m.takenOut) out.push("dz-takenout");
  else if (m.empty) out.push("dz-empty");
  return out;
}

/** The word under an empty apartment: which kind of empty it is (proposal section 06). */
export function emptyWord(m: AptMark): string | null {
  if (!m.empty) return null;
  return m.takenOut ? textsIn(DESIGNS).takenOutWord : null;
}

/** The lock's title, the same words on the plan and on the card. */
export function lockTitle(apt: string, m: AptMark): string {
  const t = textsIn(DESIGNS);
  if (m.locked && m.by === "hand") return t.lockedByHand(apt);
  if (m.locked) return t.lockedAuto(apt);
  if (m.by === "hand") return t.unlockedByHand(apt);
  return t.unlocked(apt);
}

/** The apartments a selection is about, in its order, once each (rooms count for their apartment). */
export function selectedApartments(sel: readonly SelectionItem[]): string[] {
  return [...new Set(sel.map((x) => x.apartment))];
}

/** What L does with the selected apartments: all locked -> every one unlocked by hand (false); else every unlocked one
 *  locked by hand (true). Null when nothing is selected. */
export function lockChange(apts: readonly string[], marks: Record<string, AptMark>): Record<string, boolean> | null {
  if (!apts.length) return null;
  const all = apts.every((a) => marks[a]?.locked);
  const out: Record<string, boolean> = {};
  for (const a of apts) {
    if (all) out[a] = false;
    else if (!marks[a]?.locked) out[a] = true;
  }
  return Object.keys(out).length ? out : null;
}

// ── H350: locked rooms ──

/** Whether L is about rooms: every item of the selection is a room (one or several, Shift adds). */
export function roomsSelected(sel: readonly SelectionItem[]): boolean {
  return sel.length > 0 && sel.every((x) => !!x.room);
}

/** What L does with the selected rooms, per apartment {room key: lock}: all locked -> every one unlocked; else every
 *  unlocked one locked. Rooms of an apartment without an interior in use are left out. Null when nothing changes. */
export function roomLockChange(sel: readonly SelectionItem[], marks: Record<string, AptMark>): Record<string, Record<string, boolean>> | null {
  const rooms = sel.filter((x) => x.room && marks[x.apartment] && !marks[x.apartment].empty);
  if (!rooms.length) return null;
  const on = (x: SelectionItem) => marks[x.apartment].rooms.includes(x.room!.key);
  const all = rooms.every(on);
  const out: Record<string, Record<string, boolean>> = {};
  for (const x of rooms) {
    if (all) (out[x.apartment] ??= {})[x.room!.key] = false;
    else if (!on(x)) (out[x.apartment] ??= {})[x.room!.key] = true;
  }
  return Object.keys(out).length ? out : null;
}

/** The title of a room's lock. */
export function roomLockTitle(apt: string, name: string, locked: boolean): string {
  return locked ? textsIn(DESIGNS).roomLocked(name, apt) : textsIn(DESIGNS).roomLock(name, apt);
}

/** The apartments Delete takes out: those of the selection with an interior in use. */
export function takeOutOf(apts: readonly string[], marks: Record<string, AptMark>): string[] {
  return apts.filter((a) => marks[a] && !marks[a].empty);
}

/** "F1-05, F1-06, F1-07" (more than four: "5 apartments"). */
export function aptList(apts: readonly string[]): string {
  return apts.length > 4 ? textsIn(DESIGNS).nApartments(apts.length) : apts.join(", ");
}

/** The words of the action bar for a selection of several apartments. */
export function selectionWords(apts: readonly string[], marks: Record<string, AptMark>): { head: string; lock: string; takeOut: string | null } {
  const all = apts.length > 0 && apts.every((a) => marks[a]?.locked);
  const n = takeOutOf(apts, marks).length;
  const t = textsIn(DESIGNS);
  return { head: t.nSelected(apts.length), lock: all ? t.unlockAll : t.lockAll, takeOut: n ? (n === apts.length ? t.takeOut : t.takeOutN(n)) : null };
}

/** How many apartments lose a lock when the building changes from `before` to `after`: those locked, whole or with one of
 *  their rooms. None when only the supports change (that keeps the design, studio/chain.ts `supportsOnly`). */
export function locksLost(before: BuildingInputs, after: BuildingInputs, marks: Record<string, AptMark>): number {
  const n = Object.values(marks).filter((m) => m.locked || m.rooms.length > 0).length;
  return n && !supportsOnly(before, after) ? n : 0;
}

// ── the box ──

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** The box between two world points. */
export function boxOf(a: Point2D, b: Point2D): Box {
  return { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) };
}

function segCross(p1: Point2D, p2: Point2D, q1: Point2D, q2: Point2D): boolean {
  const d = (a: Point2D, b: Point2D, c: Point2D) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const d1 = d(q1, q2, p1);
  const d2 = d(q1, q2, p2);
  const d3 = d(p1, p2, q1);
  const d4 = d(p1, p2, q2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Whether a ring touches a box: a corner of one inside the other, or two edges crossing. */
export function ringTouches(ring: readonly Point2D[], b: Box): boolean {
  if (!ring.length) return false;
  const inBox = (p: Point2D) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
  if (ring.some(inBox)) return true;
  const corners = [
    { x: b.minX, y: b.minY },
    { x: b.maxX, y: b.minY },
    { x: b.maxX, y: b.maxY },
    { x: b.minX, y: b.maxY },
  ];
  if (corners.some((c) => pointInPolygon(c, ring as Point2D[]))) return true;
  for (let i = 0; i < ring.length; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % ring.length];
    for (let k = 0; k < 4; k++) if (segCross(p1, p2, corners[k], corners[(k + 1) % 4])) return true;
  }
  return false;
}

/** Every apartment a box drawn on the canvas touches (in the floors shown: the one floor of the selector, or every
 *  floor of the stack, each shifted down by `offset` times its place), in the subdivision's order. */
export function boxPick(b: Box, m: Pick<CanvasModel, "layouts" | "offset" | "apartments" | "only">): string[] {
  const hit = new Set<string>();
  m.layouts.forEach((fl, f) => {
    if (m.only !== null && m.only !== undefined && f !== m.only) return;
    const dy = m.offset * f;
    const local = { minX: b.minX, maxX: b.maxX, minY: b.minY - dy, maxY: b.maxY - dy };
    for (const u of fl.units) {
      if (!u.rings.length || !ringTouches(u.rings[0], local)) continue;
      const a = m.apartments.find((x) => x.floor === fl.floor && x.unitId === u.id);
      if (a) hit.add(a.id);
    }
  });
  return m.apartments.filter((a) => hit.has(a.id)).map((a) => a.id);
}

/** The selection after a box: the apartments it touches; with Shift added to the selection as it was. */
export function boxSelection(sel: readonly SelectionItem[], picked: readonly string[], shift: boolean, designOf: (apt: string) => string | null): SelectionItem[] {
  const items = picked.map((a) => ({ apartment: a, room: null, design: designOf(a) }));
  if (!shift) return items;
  const have = new Set(sel.filter((x) => !x.room).map((x) => x.apartment));
  return [...sel, ...items.filter((x) => !have.has(x.apartment))];
}

/** A press that moved this far (screen px) is a box, not a click. */
export const BOX_PX = 6;
