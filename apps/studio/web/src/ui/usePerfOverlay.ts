// The one overlay line of Design performance (PERFORMANCE.md 5.2, AP40), shared by the panel (ui/NumbersPanel.tsx, P2)
// and the canvas (ui/PerfLayer.tsx, P3). One overlay at a time: the row expanded in the panel shows its overlay; a row
// whose eye is on is pinned and stays when the row or the whole panel is closed; a pinned row gives way while another
// row is expanded and comes back after; the legend chip's cross on the canvas closes both. The overlay covers the
// panel's scope (Selection, a floor, the building); until the panel has said one, the canvas takes the selection, else
// the building, as the panel opens with.
//
// The second round (PERFORMANCE.md 8.2 and 8.3, AP46; H123): the units a hovered or held bar of a line's histogram
// counts are lit on the canvas (they keep their colour, everything else fades), in place of the shown line's focus.
// Hovering lights them while the pointer is on the bar; a click holds the bar (its units stay lit when the pointer
// leaves) until a second click on it, a click on another bar, Esc or the cross.
//
// The panel calls:
// - `setLine(id)` when a row is expanded, `setLine(null)` when it is collapsed (the id is the row's: "check" or a
//   measure id such as "walk-through-rooms");
// - `pinLine(id)` / `pinLine(null)` or `togglePin(id)` for the eye;
// - `setScope(body)` whenever its scope's request body changes (`{apartments}`, `{floor}`, `{building: true}`; null
//   for an empty selection), so the overlay covers the same apartments;
// - `hoverBar(bar, units)` / `hoverBar(null)` and `holdBar(bar, units)` (a second time: release) for the histograms;
//   `releaseBar()` on Esc;
// and reads `usePerfOverlay()` (`line` shown, `expanded`, `pinned`, `lit`, `held`) to draw its eye and its bars.
// Two measures at once (IN79 3B, H294): in round 2 a click on a measure selects it (`pinned`, drawn with the hatch at
// 45 degrees); Shift and a click adds a second one (`also`, drawn with the hatch the other way), and the legend names
// both. A plain click on any measure leaves it the only one; a click on the first takes it off and the second becomes
// the first; Shift and a click on the second takes only the second off.
// The brush (IN95, H329; studio/perfBrush.ts): a drag over a measure's strip or a click on a tick picks units (`setBrush`,
// kept by their keys, its line one of the measures shown), the pointer over the strip previews units (`previewUnits`);
// the plan lights the preview, else the brushed units, else a held bar's (`litNow`), and colours every unit of the line
// shown along the strip's gradient (`paint`, set by the panel). Esc, a click on the empty strip, another measure or the
// cross let the brush go.
// D3 round 2 (the architect's go 2026-12-13, board "Right panel: Performance"): measures select with the rail. Pointing at a
// measure previews it on the plan (`pointMeasure`, the faint clay rail in the panel) in place of the one kept; leaving it
// brings the kept one back. A click keeps it (`pickMeasure`, the full rail), a second click clears it.
// The range set on a measure's ramp (ui's range bar; the Performance panel, 2026-12-15) is kept here beside the brush it
// makes (`brushRange`), no longer in the panel: the chat's view commands set it too (studio/uiCommands.ts), and the
// panel's handles show it. It goes with its brush (let go, or another measure shown).
// A plain module store (no React context), so the canvas, the panel and the node tests share it.
import { useSyncExternalStore } from "react";
import type { Paint } from "../studio/perfBrush";

/** The scope the overlay covers: the panel's request body for `performance` (as `PerfOverlayBody.scope`). */
export type OverlayScope = { apartments: string[] } | { floor: number } | { building: true };

/** A unit lit on the canvas: a room of an apartment (its plan letter), or the whole apartment (`room` null). */
export type LitUnit = { apartment: string; room: string | null };
/** A bar of a line's histogram: the row's id and the bar's index (0 to 9). */
export type BarKey = { line: string; bar: number };

export type OverlayLine = {
  /** the row expanded in the panel: its overlay shows while it is expanded */
  expanded: string | null;
  /** the row whose eye is on: its overlay stays when the row or the panel is closed */
  pinned: string | null;
  /** the second measure drawn beside the first (Shift and a click, IN79 3B; H294): the hatch the other way */
  also: string | null;
  /** D3 round 2: the measure the pointer is on in the panel, previewed on the plan in place of the one kept */
  pointed: string | null;
  /** the panel's scope, null until the panel has said one (or for an empty selection) */
  scope: OverlayScope | null;
  /** the bar the pointer is on, and the bar held by a click */
  hovered: BarKey | null;
  held: BarKey | null;
  /** the units lit on the canvas: the hovered bar's, else the held bar's; null when no bar lights anything */
  lit: LitUnit[] | null;
  /** the held bar's units (they come back when the pointer leaves another bar) */
  heldUnits: LitUnit[] | null;
  /** the units under the pointer on a strip (IN95), null when it is off every tick */
  preview: LitUnit[] | null;
  /** the units brushed on a strip: its line, their keys (studio/perfBrush.ts `unitKey`) and the units lit */
  brush: { line: string; keys: string[] } | null;
  brushUnits: LitUnit[] | null;
  /** the range on a measure's ramp that made the brush (low to high, Infinity at the ramp's end); null without one */
  range: { line: string; value: [number, number] } | null;
  /** what the plan colours: every unit of the measure shown along its strip's gradient (set by the panel) */
  paint: Paint | null;
};

const EMPTY: OverlayLine = { expanded: null, pinned: null, also: null, pointed: null, scope: null, hovered: null, held: null, lit: null, heldUnits: null, preview: null, brush: null, brushUnits: null, range: null, paint: null };
let state: OverlayLine = EMPTY;
const listeners = new Set<() => void>();
const emit = () => {
  for (const f of listeners) f();
};
const sameBar = (a: BarKey | null, b: BarKey | null) => (a === null || b === null ? a === b : a.line === b.line && a.bar === b.bar);
/** A brush stays only while its line is one of the measures shown (the first or the second). */
const keepBrush = (given: OverlayLine): OverlayLine => {
  // a range lives only with the brush it made
  const next = given.range && (!given.brush || given.brush.line !== given.range.line) ? { ...given, range: null } : given;
  const b = next.brush;
  if (!b || b.line === next.pinned || b.line === next.also || b.line === next.expanded) return next;
  return { ...next, brush: null, brushUnits: null, range: null };
};
const put = (given: OverlayLine) => {
  const next = keepBrush(given);
  if (
    next.expanded === state.expanded &&
    next.pinned === state.pinned &&
    next.also === state.also &&
    next.pointed === state.pointed &&
    sameScope(next.scope, state.scope) &&
    sameBar(next.hovered, state.hovered) &&
    sameBar(next.held, state.held) &&
    JSON.stringify(next.lit) === JSON.stringify(state.lit) &&
    JSON.stringify(next.heldUnits) === JSON.stringify(state.heldUnits) &&
    JSON.stringify(next.preview) === JSON.stringify(state.preview) &&
    JSON.stringify(next.brush) === JSON.stringify(state.brush) &&
    JSON.stringify(next.brushUnits) === JSON.stringify(state.brushUnits) &&
    sameRange(next.range, state.range) &&
    JSON.stringify(next.paint) === JSON.stringify(state.paint)
  )
    return;
  state = next;
  emit();
};

/** Two ranges are the same (JSON has no Infinity, so the ends are compared as numbers). */
const sameRange = (a: OverlayLine["range"], b: OverlayLine["range"]): boolean =>
  a === null || b === null ? a === b : a.line === b.line && a.value[0] === b.value[0] && a.value[1] === b.value[1];

/** Two scopes are the same request (the same apartments in the same order, the same floor, the building). */
export function sameScope(a: OverlayScope | null, b: OverlayScope | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The row whose overlay shows: the expanded one, else the one pointed at (a preview, D3 round 2), else the pinned one,
 *  else none (one overlay at a time). */
export function shownLine(s: OverlayLine = state): string | null {
  return s.expanded ?? s.pointed ?? s.pinned;
}

/** The state now (for the canvas's layer and the tests). */
export const overlayLineNow = (): OverlayLine => state;

/** The second measure shown beside the first: `also`, unless it is the row shown (null when none). */
export function secondLine(s: OverlayLine = state): string | null {
  const first = shownLine(s);
  return first && s.also && s.also !== first ? s.also : null;
}

/** A click on a measure of round 2 (IN79 3B, H294); `add` with Shift: a second measure beside the first. */
export function pickMeasure(line: string, add = false): void {
  const s = state;
  if (!add) {
    if (s.pinned === line) return put({ ...s, pinned: s.also, also: null });
    return put({ ...s, pinned: line, also: null });
  }
  if (!s.pinned) return put({ ...s, pinned: line, also: null });
  if (s.pinned === line) return put({ ...s, pinned: s.also, also: null });
  if (s.also === line) return put({ ...s, also: null });
  put({ ...s, also: line });
}

/** The pointer on a measure of the panel (its preview on the plan), or off every measure (null: the kept one shows
 *  again). D3 round 2. */
export function pointMeasure(line: string | null): void {
  put({ ...state, pointed: line || null });
}

/** A row expanded in the panel (its overlay shows), or null when the expanded row is collapsed. */
export function setLine(line: string | null): void {
  put({ ...state, expanded: line || null });
}

/** The eye of a row: pin its overlay (it stays when the row or the panel closes), or null to unpin. */
export function pinLine(line: string | null): void {
  put({ ...state, pinned: line || null, also: line && state.also !== line ? state.also : null });
}

/** The eye clicked: pins the row, or unpins it when it is the pinned one. */
export function togglePin(line: string): void {
  pinLine(state.pinned === line ? null : line);
}

/** The panel's scope changed (its request body), or null for an empty selection. */
export function setScope(scope: OverlayScope | null): void {
  put({ ...state, scope });
}

/** The pointer on a bar (its units lit), or off every bar (`bar` null: the held bar's units come back, else none). */
export function hoverBar(bar: BarKey | null, units: readonly LitUnit[] = []): void {
  if (!bar) put({ ...state, hovered: null, lit: state.heldUnits });
  else put({ ...state, hovered: bar, lit: [...units] });
}

/** A click on a bar: holds it (its units stay lit when the pointer leaves); a click on the held bar releases it.
 *  Returns whether the bar is held now. */
export function holdBar(bar: BarKey, units: readonly LitUnit[]): boolean {
  if (sameBar(state.held, bar)) {
    put({ ...state, held: null, heldUnits: null, lit: state.hovered ? state.lit : null });
    return false;
  }
  put({ ...state, held: bar, heldUnits: [...units], lit: [...units] });
  return true;
}

/** The held bar let go (Esc, the cross, another scope): nothing lit unless the pointer is on a bar. */
export function releaseBar(): void {
  put({ ...state, held: null, heldUnits: null, lit: state.hovered ? state.lit : null });
}

/** The held bar's units again (the answer was read again: the same bar may count other units now). */
export function refreshHeld(units: readonly LitUnit[] | null): void {
  if (!state.held) return;
  if (units === null) return releaseBar();
  put({ ...state, heldUnits: [...units], lit: state.hovered ? state.lit : [...units] });
}

/** The legend chip's cross on the canvas: the overlay closes (the expanded row's and the pinned one) and a held bar is
 *  let go. */
export function closeOverlay(): void {
  put({ ...state, expanded: null, pinned: null, also: null, pointed: null, held: null, heldUnits: null, lit: state.hovered ? state.lit : null, preview: null, brush: null, brushUnits: null, range: null });
}

/** The pointer over a strip: the units it previews on the plan, or null when it leaves (IN95). */
export function previewUnits(units: readonly LitUnit[] | null): void {
  put({ ...state, preview: units ? [...units] : null });
}

/** A brush on a strip (IN95): the line's units picked, by key and as lit units; an empty pick lets the brush go. The
 *  line becomes the measure shown when it is neither the first nor the second. */
export function setBrush(line: string, keys: readonly string[], units: readonly LitUnit[]): void {
  const shown = state.pinned === line || state.also === line || state.expanded === line;
  const base = shown ? state : { ...state, pinned: line, also: null };
  if (!keys.length) return put({ ...base, brush: null, brushUnits: null, range: null });
  put({ ...base, brush: { line, keys: [...keys] }, brushUnits: [...units], range: null });
}

/** A range on a measure's ramp and the brush it makes (the units whose value lies in it): the panel's range bar, and
 *  the chat's view command. The line becomes the measure shown as with `setBrush`; an empty pick lets both go. */
export function brushRange(line: string, value: readonly [number, number], keys: readonly string[], units: readonly LitUnit[]): void {
  const shown = state.pinned === line || state.also === line || state.expanded === line;
  const base = shown ? state : { ...state, pinned: line, also: null };
  if (!keys.length) return put({ ...base, brush: null, brushUnits: null, range: null });
  put({ ...base, brush: { line, keys: [...keys] }, brushUnits: [...units], range: { line, value: [value[0], value[1]] } });
}

/** The brush let go (Esc, a click on the empty strip). */
export function clearBrush(): void {
  put({ ...state, brush: null, brushUnits: null, range: null, preview: null });
}

/** The brushed units again, from the answer read again (a unit gone is left out; none left: the brush goes). */
export function refreshBrush(keys: readonly string[], units: readonly LitUnit[]): void {
  if (!state.brush) return;
  if (!keys.length) return clearBrush();
  put({ ...state, brush: { line: state.brush.line, keys: [...keys] }, brushUnits: [...units] });
}

/** What the plan colours (the panel's strip of the measure shown), or null. */
export function setPaint(paint: Paint | null): void {
  put({ ...state, paint });
}

/** Back to nothing shown (another project opens; the tests). */
export function resetOverlayLine(): void {
  put(EMPTY);
}

export function subscribeOverlayLine(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** The overlay line for a component: the state, the row shown, and the setters. */
export function usePerfOverlay(): OverlayLine & {
  line: string | null;
  /** the second measure drawn (H294) */
  second: string | null;
  pickMeasure: typeof pickMeasure;
  pointMeasure: typeof pointMeasure;
  setLine: typeof setLine;
  pinLine: typeof pinLine;
  togglePin: typeof togglePin;
  setScope: typeof setScope;
  close: typeof closeOverlay;
  hoverBar: typeof hoverBar;
  holdBar: typeof holdBar;
  releaseBar: typeof releaseBar;
  refreshHeld: typeof refreshHeld;
  previewUnits: typeof previewUnits;
  setBrush: typeof setBrush;
  brushRange: typeof brushRange;
  clearBrush: typeof clearBrush;
  refreshBrush: typeof refreshBrush;
  setPaint: typeof setPaint;
} {
  const s = useSyncExternalStore(subscribeOverlayLine, overlayLineNow, overlayLineNow);
  return { ...s, line: shownLine(s), second: secondLine(s), pickMeasure, pointMeasure, setLine, pinLine, togglePin, setScope, close: closeOverlay, hoverBar, holdBar, releaseBar, refreshHeld, previewUnits, setBrush, brushRange, clearBrush, refreshBrush, setPaint };
}
