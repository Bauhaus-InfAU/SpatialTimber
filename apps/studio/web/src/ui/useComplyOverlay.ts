// A compliance table shown on the plan (the chat's card `compliance`; studio/complyMarks.ts, ui/ComplyLayer.tsx): the
// page's one line of state, shared by the card in the chat (its switch and its rule rows), the canvas (the marks and
// the legend pill), the 3D view (the apartments' tint) and the chat's view command `analysis`.
//
// One analysis at a time, and one of the two kinds on the plan: showing a table closes the measure the Performance
// panel shows (ui/usePerfOverlay.ts `closeOverlay`), and a measure kept or opened there takes the table off the plan
// (they share the plan and the foot's one legend pill). A measure only pointed at in the panel is a preview: the
// canvas draws it in the table's place while the pointer is on it, and the table comes back after.
//
// Only the newest table of the conversation can be shown, and only while it is of the state that stands on the plan:
// the chat's poll tells the tables it holds (`complianceSeen`); a table that is no longer the newest, or that the
// server calls stale (the criteria or the interiors in use changed since), is taken off. Nothing is kept across a
// reload or another project: the analysis is off until it is switched on again.
// A plain module store (no React context), so the card, the canvas and the node tests share it.
import { useSyncExternalStore } from "react";
import type { ComplianceCard } from "../studio/compliance";
import { ruleOf } from "../studio/complyMarks";
import type { ComplyShown } from "../studio/complyMarks";
import { closeOverlay, overlayLineNow, subscribeOverlayLine } from "./usePerfOverlay";

export type ComplyState = {
  /** the project the tables belong to */
  folder: string | null;
  /** the tables of the conversation, oldest first */
  cards: ComplianceCard[];
  /** the table shown on the plan (its id), null: none */
  on: number | null;
  /** the one rule shown, null: all rules */
  rule: string | null;
  /** the apartment (and room) pointed at, on a tag of the plan or a failing row of the card: the other is lit */
  hover: { apartment: string; room: string | null } | null;
};

const EMPTY: ComplyState = { folder: null, cards: [], on: null, rule: null, hover: null };
let state: ComplyState = EMPTY;
const listeners = new Set<() => void>();
const put = (next: ComplyState) => {
  if (next === state) return;
  state = next;
  for (const f of [...listeners]) f();
};

export const complyNow = (): ComplyState => state;
export function subscribeComply(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** The newest table of the conversation, or null. */
export const newestCard = (s: ComplyState = state): ComplianceCard | null => s.cards[s.cards.length - 1] ?? null;

/** Why a table's switch is off and cannot be turned on, or null when it can be shown. */
export function offReason(card: ComplianceCard, s: ComplyState = state): string | null {
  if (card.stale) return "Made before the last change of the criteria or the interiors in use. Ask to check again.";
  const top = newestCard(s);
  if (top && top.id !== card.id) return "A newer check stands below: that one can be shown.";
  if (!card.rules.some((r) => r.checkable)) return "None of the rules was checked, so there is nothing to show.";
  return null;
}

/** What the plan shows now: the table and its rule, or null. */
export function shownNow(s: ComplyState = state): ComplyShown | null {
  if (s.on === null) return null;
  const card = s.cards.find((c) => c.id === s.on);
  return card ? { card, rule: ruleOf(card, s.rule) } : null;
}

/** The chat's poll: the tables the conversation holds now (any order). A shown table that is gone, no longer the
 *  newest or stale is taken off the plan; another project starts with nothing shown. */
export function complianceSeen(folder: string, cards: readonly ComplianceCard[]): void {
  const sorted = [...cards].sort((a, b) => a.id - b.id);
  const base = state.folder === folder ? state : { ...EMPTY, folder };
  const next: ComplyState = { ...base, cards: sorted };
  const top = newestCard(next);
  if (next.on !== null && (!top || top.id !== next.on || top.stale)) Object.assign(next, { on: null, rule: null, hover: null });
  // the same tables as before (every poll reads them anew): nothing to tell
  if (base === state && next.on === state.on && JSON.stringify(sorted) === JSON.stringify(state.cards)) return;
  put(next);
}

/** Show a table on the plan (the card's switch, a click on one of its rule rows, the view command): all its rules, or
 *  one. Returns why not when it cannot be shown. The measure the Performance panel shows is closed. */
export function showCompliance(id: number, rule: string | null = null): string | null {
  const card = state.cards.find((c) => c.id === id);
  if (!card) return "the compliance table is no longer in the chat";
  const why = offReason(card);
  if (why) return why;
  put({ ...state, on: id, rule: ruleOf(card, rule), hover: null });
  closeOverlay();
  return null;
}

/** A click on a rule row of the shown table: that rule alone, a second click on it all rules again. */
export function pickRule(id: number, rule: string): string | null {
  return showCompliance(id, state.on === id && state.rule === rule ? null : rule);
}

/** The switch turned off, the legend pill's cross, the view command. */
export function hideCompliance(): void {
  if (state.on !== null || state.hover) put({ ...state, on: null, rule: null, hover: null });
}

/** The pointer on a tag of the plan or on a failing row of the card (null: off both). */
export function hoverCompliance(h: ComplyState["hover"]): void {
  if (JSON.stringify(h) !== JSON.stringify(state.hover)) put({ ...state, hover: h });
}

/** The page's hand for a click on a failing row of the card: select the apartment as the view command `select` does
 *  (its floor rolls in, the plan moves to it). Set by ui/App.tsx; without it a click does nothing. */
let host: ((apartment: string) => void) | null = null;
export function setComplyHost(select: ((apartment: string) => void) | null): void {
  host = select;
}
export function selectFailing(apartment: string): void {
  host?.(apartment);
}

/** Back to nothing (the tests). */
export function resetCompliance(): void {
  put(EMPTY);
}

// a measure kept or opened in the Performance panel takes the table off the plan (a measure only pointed at does not)
subscribeOverlayLine(() => {
  const o = overlayLineNow();
  if (state.on !== null && (o.pinned || o.expanded)) hideCompliance();
});

/** The store for a component. */
export function useComplyOverlay(): ComplyState & { shown: ComplyShown | null } {
  const s = useSyncExternalStore(subscribeComply, complyNow, complyNow);
  return { ...s, shown: shownNow(s) };
}
