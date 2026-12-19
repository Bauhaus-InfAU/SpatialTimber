// The canvas shown now (D3 round 3): her canvas in Building and Floor, the design canvas in Apartments and Walls, each
// the host of its foot (ui CanvasFoot: host class `st-zc`, `--st-foot` the chat bar). Fit reads the shown one's size and
// its foot (ui `measureFoot`), and a foot that changes its height asks for a fit while the view is untouched.
import { measureFoot } from "@spatialtimber/ui";
import { TALK_BAR_PX, TALK_BOTTOM_PX } from "../studio/talkBar";

/** What the foot is lifted by: the chat bar and the gap under it (the attribution's line). */
export const FOOT_PX = TALK_BAR_PX + TALK_BOTTOM_PX;

/** The legend's room Fit always keeps (ui 06ea9dd, APP_RULES 18): the tallest legend's, so switching a measure, or its
 *  legend appearing, never moves the plan. */
export const LEGEND_RESERVE_PX = 52;

let host: HTMLElement | null = null;
const footListeners = new Set<() => void>();
let lastFoot = -1;

/** The shown canvas says it is the one (null when it hides). */
export function setCanvasHost(el: HTMLElement | null, was?: HTMLElement | null): void {
  if (el) host = el;
  else if (!was || host === was) host = null;
}

/** The shown canvas's size and foot, or null while none is shown (or it has no size yet). */
export function canvasHost(): { w: number; h: number; foot: number } | null {
  if (!host || !host.isConnected) return null;
  const w = host.clientWidth, h = host.clientHeight;
  if (!(w > 0) || !(h > 0)) return null;
  return { w, h, foot: measureFoot(host, LEGEND_RESERVE_PX) };
}

/** The foot was drawn: when its height changed, the listeners hear it (a fit while the view is untouched). */
export function footDrawn(el: HTMLElement | null): void {
  if (!el || el !== host) return;
  // what stands at the foot now (the zoom row, the legend where it has risen over it; no reserve), from the canvas's
  // lower edge: kept as `--sn-foot-h` on the plan area, so the edit card and the designs list stand above the foot
  // and never under the scale bar (styles/round2.css)
  const mid = el.closest<HTMLElement>(".sn-mid");
  const top = `${Math.ceil(measureFoot(el, 0))}px`;
  if (mid && mid.style.getPropertyValue("--sn-foot-h") !== top) mid.style.setProperty("--sn-foot-h", top);
  const f = Math.round(measureFoot(el, LEGEND_RESERVE_PX));
  if (f === lastFoot) return;
  lastFoot = f;
  footListeners.forEach((l) => l());
}

export function onFootChange(l: () => void): () => void {
  footListeners.add(l);
  return () => footListeners.delete(l);
}
