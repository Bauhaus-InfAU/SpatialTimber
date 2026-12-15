// The two side panels of the studio's frame (ui's SidePanel in a row of ui's st-frame, ui 920fff2): the Design Brief on
// the left, the Performance on the right. ui keeps each panel's width and open state in the browser under
// "spatialtimber.<app>.panel.<side>"; the page reads the brief's open state from there once, because it holds that
// state itself (the Brief button opens a folded brief). Pure but for the one read.
export const PANEL_APP = "studio";
/** The panels' widths at first (as before: 340 and 360 px). */
export const PANEL_WIDTH = { left: 340, right: 360 } as const;

/** The width a panel opens at before the visitor set one: wider on a wide screen (IN81: a 27 inch screen of 2560 px gives
 *  each panel about 440 px), never below its width at first, never over 480 px. */
export function panelWidth(side: "left" | "right", viewport = 1440): number {
  return Math.max(PANEL_WIDTH[side], Math.min(480, Math.round(viewport * (side === "left" ? 0.165 : 0.175))));
}

/** The key ui keeps a panel under. */
export const panelStoreKey = (side: "left" | "right"): string => `spatialtimber.${PANEL_APP}.panel.${side}`;

/** Whether a stored panel state says open (ui's: {open, width, base}); open when nothing is stored or it cannot be read. */
export function openOf(raw: string | null | undefined): boolean {
  try {
    const v = JSON.parse(raw ?? "") as { open?: unknown } | null;
    return v?.open !== false;
  } catch {
    return true;
  }
}

/** The open state ui last kept for a panel in this browser. */
export function panelOpenStored(side: "left" | "right"): boolean {
  try {
    return openOf(globalThis.localStorage?.getItem(panelStoreKey(side)));
  } catch {
    return true;
  }
}
