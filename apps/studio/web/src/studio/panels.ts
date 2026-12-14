// The two side panels that stay (IN79, H288; sections 2 and 5 of the proposal): the Design Brief on the left and the
// Performance on the right, in every step. Each is resizable by one handle on its inner edge, collapses to a strip with
// its name (a double click on the handle, the small arrow in its head, or dragging it to the edge) and opens again by a
// click on the strip; its width and whether it is collapsed are remembered per browser. Dragged past `DOCK_MAX` the
// panel lays itself over the plan (2A: it widens over the plan when it needs room) while its column keeps `DOCK_MAX`.
// No React here.

export type PanelId = "brief" | "perf";
export type PanelState = { width: number; collapsed: boolean };

/** The width of the strip a collapsed panel leaves. */
export const STRIP_W = 36;
/** The narrowest a panel opens at; dragged below `COLLAPSE_AT` it collapses. */
export const MIN_W = 240;
export const COLLAPSE_AT = 150;
/** The widest a panel takes as a column; wider, it lies over the plan. */
export const DOCK_MAX = 520;
/** The widest a panel opens at, never more than this share of the window. */
export const MAX_W = 900;
export const MAX_SHARE = 0.7;
export const DEFAULTS: Record<PanelId, PanelState> = { brief: { width: 340, collapsed: false }, perf: { width: 360, collapsed: false } };

/** A width clamped to what the panel may take in a window of `viewport` pixels. */
export function clampWidth(w: number, viewport: number): number {
  const max = Math.max(MIN_W, Math.min(MAX_W, Math.round(viewport * MAX_SHARE)));
  return Math.round(Math.max(MIN_W, Math.min(max, Number.isFinite(w) ? w : MIN_W)));
}

/** Where a drag of the handle leaves the panel: collapsed when dragged below `COLLAPSE_AT`, else the clamped width. */
export function dragTo(w: number, viewport: number, prev: PanelState): PanelState {
  if (w < COLLAPSE_AT) return { width: prev.width, collapsed: true };
  return { width: clampWidth(w, viewport), collapsed: false };
}

/** The widest column in a window of `viewport` pixels: `DOCK_MAX`, or a quarter of a wide screen (640 px on a 27 inch
 *  screen of 2560 px, IN81: plenty of room for the panels). */
export const dockMax = (viewport: number): number => Math.max(DOCK_MAX, Math.round(viewport * 0.25));

/** The width of the panel's column, and whether the panel lies over the plan. */
export function layoutOf(s: PanelState, viewport = 1440): { column: number; over: boolean } {
  if (s.collapsed) return { column: STRIP_W, over: false };
  const dock = dockMax(viewport);
  return { column: Math.min(s.width, dock), over: s.width > dock };
}

/** The width a panel opens at before the user set one: wider on a wide screen (IN81: a 27 inch screen of 2560 px gives
 *  each panel about 440 px), never below the default. */
export function defaultFor(id: PanelId, viewport = 1440): PanelState {
  const d = DEFAULTS[id];
  return { width: Math.max(d.width, Math.min(480, Math.round(viewport * (id === "brief" ? 0.165 : 0.175)))), collapsed: false };
}

/** A stored state read back: anything broken is the default. */
export function parsePanel(raw: string | null | undefined, id: PanelId, viewport = 1440): PanelState {
  const d = defaultFor(id, viewport);
  if (!raw) return d;
  try {
    const v = JSON.parse(raw) as Partial<PanelState>;
    const width = typeof v.width === "number" && Number.isFinite(v.width) ? Math.max(MIN_W, Math.min(MAX_W, Math.round(v.width))) : d.width;
    return { width, collapsed: typeof v.collapsed === "boolean" ? v.collapsed : d.collapsed };
  } catch {
    return d;
  }
}

export { panelKey } from "./storage";   // the key a panel's state is kept under in this browser (old name taken over)
