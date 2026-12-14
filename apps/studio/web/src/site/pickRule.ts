// Picking a building in the 3D view (H370; the architect on v48, 2026-12-09): the rules without three.js or React, tested in
// tests/pickRule.test.ts.
// - One selection unless Shift: a click selects that building alone (any earlier pick goes), Shift-click (also Ctrl or
//   Cmd) adds a building or takes it out again; the selection's last building is the one picked last.
// - The marks: the buildings selected are the only orange ones; the building in use, when it is not selected, keeps a
//   calm mark of its own ("current": its edges in the accent and a label, its walls as the city's), so it never reads as
//   a second selection.
// - The menu (the address, the size, "Use this building") stands next to the building picked last: beside its outline
//   on screen, not over it, kept on screen; at phone width (or when nothing fits) at the foot of the view, above the chat
//   bar (footRoom).

/** The selection after a click on building `id`; `multi`: Shift (or Ctrl, Cmd) held. */
export function nextSelection(selected: readonly string[], id: string, multi: boolean): string[] {
  if (!multi) return [id];
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

/** How a building of the scene is drawn. "picking": selected (orange); "refused": selected, but the selection fails the
 *  building checks (variant A, 2026-12-14: a warm grey, its roof hatched; every building of the selection alike, the
 *  checks are for the whole selection); "picked": the building in use, selected as it is (orange, the focus view and
 *  "Back to it"); "current": the building in use while another is looked for (a calm mark, not orange); "hover": under
 *  the pointer; "base": the city. */
export type Mark = "picking" | "refused" | "picked" | "current" | "hover" | "base";

export function markOf(id: string, s: { selected: readonly string[]; inUse: readonly string[]; hovered: string | null; mode: "search" | "focus"; phase: "pick" | "grid"; refused?: boolean }): Mark {
  const inUse = s.inUse.includes(id);
  if (s.selected.includes(id)) return inUse && sameSet(s.inUse, s.selected) ? "picked" : s.refused ? "refused" : "picking";
  if (s.mode === "focus") return "base";
  if (s.phase === "pick" && id === s.hovered) return "hover";
  return inUse ? "current" : "base";
}

export function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

/** What the search starts with: nothing selected (the building in use keeps its own mark); in focus, the building in
 *  use. */
export function startSelection(mode: "search" | "focus", inUse: readonly string[] | null | undefined): string[] {
  return mode === "search" ? [] : [...(inUse ?? [])];
}

/** The second line of the menu: the size, the height, and what Shift does or how many are selected. */
export function menuLine(s: { dims: [number, number] | null; height: number; inUse: boolean; count: number; cadastre: boolean }): string {
  const dims = s.dims ? `${s.dims[0].toFixed(2)} x ${s.dims[1].toFixed(2)} m` : "";
  const what = s.inUse ? "the building in use" : s.count > 1 ? `${s.count} buildings selected` : "Shift-click adds roofs";
  return [dims, `${s.height.toFixed(1)} m high`, what, s.cadastre ? "no 3D model here: its footprint raised by its storeys (cadastre)" : ""].filter(Boolean).join(" · ");
}

export type Rect = { x0: number; y0: number; x1: number; y1: number };
/** Where the menu stands: beside the building (`left`, `top` in pixels of the view) or at the foot of the view. */
export type MenuPlace = { at: "beside"; side: "right" | "left" | "above" | "below"; left: number; top: number } | { at: "bottom" };

/** The room the view keeps free: the top (the search, "Find another building"), the foot (the chat bar), the sides. */
export const MENU_ROOM = { top: 60, bottom: 112, side: 14, gap: 14, narrow: 420 } as const;

/** The menu's place for the building's outline on screen `box` (null: not on screen), the menu's size and the view's.
 *  Right of the building first, then left, above, below, each only where the whole menu fits in the free room without
 *  covering the outline; else the foot of the view. At phone width the foot always. */
export function menuPlace(box: Rect | null, menu: { w: number; h: number }, view: { w: number; h: number }, room: { top: number; bottom: number; side: number; gap: number; narrow: number } = MENU_ROOM): MenuPlace {
  if (!box || view.w <= room.narrow) return { at: "bottom" };
  const minX = room.side, maxX = view.w - room.side, minY = room.top, maxY = view.h - room.bottom;
  if (box.x1 < 0 || box.x0 > view.w || box.y1 < 0 || box.y0 > view.h) return { at: "bottom" };   // off screen
  const clampY = (y: number) => Math.min(Math.max(y, minY), maxY - menu.h);
  const clampX = (x: number) => Math.min(Math.max(x, minX), maxX - menu.w);
  const cy = (box.y0 + box.y1) / 2, cx = (box.x0 + box.x1) / 2;
  if (maxY - minY >= menu.h) {
    if (box.x1 + room.gap + menu.w <= maxX) return { at: "beside", side: "right", left: Math.round(box.x1 + room.gap), top: Math.round(clampY(cy - menu.h / 2)) };
    if (box.x0 - room.gap - menu.w >= minX) return { at: "beside", side: "left", left: Math.round(box.x0 - room.gap - menu.w), top: Math.round(clampY(cy - menu.h / 2)) };
  }
  if (maxX - minX >= menu.w) {
    if (box.y0 - room.gap - menu.h >= minY) return { at: "beside", side: "above", left: Math.round(clampX(cx - menu.w / 2)), top: Math.round(box.y0 - room.gap - menu.h) };
    if (box.y1 + room.gap + menu.h <= maxY) return { at: "beside", side: "below", left: Math.round(clampX(cx - menu.w / 2)), top: Math.round(box.y1 + room.gap) };
  }
  return { at: "bottom" };
}

type Side4 = { left: number; top: number; right: number; bottom: number };
/** The room the foot of the view keeps free, in pixels from its bottom edge: above the chat bar where the bar stands over
 *  the view (it grows to two or three rows in a narrow view), at least `min`. `bars`: the chat bars on the page. */
export function footRoom(view: Side4, bars: readonly Side4[], gap: number, min: number): number {
  let room = min;
  for (const b of bars) {
    if (b.bottom - b.top <= 0 || b.right - b.left <= 0) continue;   // not shown
    if (b.right <= view.left || b.left >= view.right || b.bottom <= view.top || b.top >= view.bottom) continue;   // not over the view
    room = Math.max(room, Math.round(view.bottom - b.top + gap));
  }
  return room;
}

/** The box on screen of points given in normalised device coordinates (x, y in -1..1, z < 1 in front of the camera),
 *  in pixels of a view `w` x `h`; null when none is in front. */
export function screenBox(ndc: readonly { x: number; y: number; z: number }[], w: number, h: number): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
  for (const p of ndc) {
    if (!(p.z < 1) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const x = ((p.x + 1) / 2) * w, y = ((1 - p.y) / 2) * h;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    n++;
  }
  return n ? { x0, y0, x1, y1 } : null;
}
