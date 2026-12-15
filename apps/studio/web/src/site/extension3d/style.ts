// The extension's look in 3D: "Cardboard" (style A of the proposal "3D view of the extension: styles", chosen by the
// architect on 2026-12-15) is the view. The look before it ("today": walls with their thickness, windows, slabs, the
// closed core; src/site/Storeys3D.tsx with src/site/storeys.ts) stays reachable with `?ext3d=today` in the page's address
// only, as a way back until the architect has seen the finished Cardboard; then it goes with this switch. Nothing is
// kept in the browser's storage. No three.js here (the tests read it).

export type ExtStyle = "cardboard" | "today";

/** The proposal kept its pick here; it is cleared, so an old pick (a style that is gone) cannot come back. */
export const EXT3D_KEY = "stc.studio.ext3d";

/** The look from an address's query: Cardboard unless it asks for `ext3d=today`. */
export function readExtStyle(search: string): ExtStyle {
  return new URLSearchParams(search).get("ext3d") === "today" ? "today" : "cardboard";
}

let now: ExtStyle | null = null;
/** The look of this page (read once from the address). */
export function extStyle(): ExtStyle {
  if (now) return now;
  if (typeof window === "undefined") return "cardboard";
  now = readExtStyle(window.location.search);
  try {
    window.localStorage.removeItem(EXT3D_KEY);
  } catch {
    /* no storage */
  }
  return now;
}
