// The side panels of the studio's frame (ui's SidePanel in a row of ui's st-frame, ui 920fff2): the Design Brief on
// the left, on the right the Options (ui's slot "right2", folded at first) and, at the row's end, the Performance. ui
// keeps each panel's width and open state in the browser under "spatialtimber.<app>.panel.<slot>"; the page reads the
// open states from there once, because it holds them itself (the Brief button opens a folded brief; opening one right
// panel folds the other, `panelsAfter`). Pure but for the one read.
export const PANEL_APP = "studio";
/** ui's slot of each panel (the key it is kept under). */
export type PanelSlot = "left" | "right" | "right2";
/** The panels' widths at first (as before: 340 and 360 px; the Options 340 px). */
export const PANEL_WIDTH = { left: 340, right: 360, right2: 340 } as const;

/** The width a panel opens at before the visitor set one: wider on a wide screen (IN81: a 27 inch screen of 2560 px gives
 *  each panel about 440 px), never below its width at first, never over 480 px. The Options keep 340 px: they share the
 *  right side with the Performance. */
export function panelWidth(side: PanelSlot, viewport = 1440): number {
  if (side === "right2") return PANEL_WIDTH.right2;
  return Math.max(PANEL_WIDTH[side], Math.min(480, Math.round(viewport * (side === "left" ? 0.165 : 0.175))));
}

/** The key ui keeps a panel under. */
export const panelStoreKey = (side: PanelSlot): string => `spatialtimber.${PANEL_APP}.panel.${side}`;

/** Whether a stored panel state says open (ui's: {open, width, base}); `first` (open, unless told) when nothing is
 *  stored or it cannot be read. */
export function openOf(raw: string | null | undefined, first = true): boolean {
  try {
    const v = JSON.parse(raw ?? "") as { open?: unknown } | null;
    if (typeof v?.open === "boolean") return v.open;
    return v && typeof v === "object" ? true : first;
  } catch {
    return first;
  }
}

/** The open state ui last kept for a panel in this browser; `first` on a first visit. */
export function panelOpenStored(side: PanelSlot, first = true): boolean {
  try {
    return openOf(globalThis.localStorage?.getItem(panelStoreKey(side)), first);
  } catch {
    return first;
  }
}

/** Which of the three panels are open. */
export type Panels = { brief: boolean; options: boolean; performance: boolean };

/** The panels after one of them is opened or folded (the project lead, 2026-12-16): opening one right panel folds the
 *  other, so the plan keeps its width; with the Design Brief folded both right panels may be open. Opening the brief
 *  while both are open folds the Options (the Performance stays). Folding never opens anything. */
export function panelsAfter(p: Panels, which: keyof Panels, open: boolean): Panels {
  const n = { ...p, [which]: open };
  if (!open || !(n.brief && n.options && n.performance)) return n;
  return which === "options" ? { ...n, performance: false } : { ...n, options: false };
}

/** The panels as the page starts: what the browser kept, the Options folded on a first visit; three kept open (two
 *  pages, an older state) start as the rule leaves them, the Options folded. */
export function panelsAtStart(kept: Panels): Panels {
  return kept.brief && kept.options && kept.performance ? { ...kept, options: false } : kept;
}

/** Keeps a panel's open state where ui keeps it, when the page folded or opened it by the rule (ui stores only what the
 *  architect did on the panel itself): a reload then shows the panels as they were left. The width kept stays; with
 *  nothing kept yet, the panel's width at first (`width`). */
export function keepPanelOpen(side: PanelSlot, open: boolean, width: number): void {
  try {
    const store = globalThis.localStorage;
    if (!store) return;
    type Kept = { open?: unknown; width?: unknown; base?: unknown } | null;
    const read = (): Kept => {
      try {
        return JSON.parse(store.getItem(panelStoreKey(side)) ?? "") as Kept;
      } catch {
        return null;
      }
    };
    const v = read();
    if (v && typeof v === "object" && typeof v.width === "number") {
      if (v.open === open) return;
      store.setItem(panelStoreKey(side), JSON.stringify({ ...v, open }));
    } else store.setItem(panelStoreKey(side), JSON.stringify({ open, width, base: width }));
  } catch {
    /* private mode: nothing is kept */
  }
}
