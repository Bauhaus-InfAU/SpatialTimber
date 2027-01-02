// The canvas shown now (D3 round 3): her canvas in Building and Floor, the design canvas in Apartments and Walls, each
// the host of its foot (ui CanvasFoot `foot="strip"`: host class `st-zc`, `--st-foot` the map's attribution under it). The
// chat bar stands over that row. Fit reads the shown one's size and what both take of it (ui `measureFoot`), and a foot
// that changes its height asks for a fit while the view is untouched.
import { measureFoot } from "@spatialtimber/ui";
import { TALK_BAR_PX, TALK_BOTTOM_PX } from "../studio/talkBar";

/** What the foot's row is lifted by: the line of the map's attribution under it (with ui's 12 px it stands 22 px over the
 *  lower edge), on the plan and in 3D (site/Foot3d.tsx). */
export const FOOT_PX = 10;
/** What stays free between the row and the chat bar over it where the row is higher than one line. A legend of two lines
 *  (46 px) leaves the bar where it stands, so switching a measure does not move it. */
export const TALK_GAP_PX = 4;
/** The chat bar's lower edge over a foot `foot` px high, and its upper edge with one line in the field (px from the
 *  canvas's lower edge). The stylesheet has the same rule (styles/canvas3.css `--sn-talk-bottom`). */
export const talkBottom = (foot: number): number => Math.max(TALK_BOTTOM_PX, foot + TALK_GAP_PX);
export const talkTop = (foot: number): number => talkBottom(foot) + TALK_BAR_PX;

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

/** The shown canvas's size and what its foot and the chat bar over it take, or null while none is shown (or it has no size yet). */
export function canvasHost(): { w: number; h: number; foot: number } | null {
  if (!host || !host.isConnected) return null;
  const w = host.clientWidth, h = host.clientHeight;
  if (!(w > 0) || !(h > 0)) return null;
  return { w, h, foot: talkTop(measureFoot(host, LEGEND_RESERVE_PX)) };
}

/** The foot was drawn: when its height changed, the listeners hear it (a fit while the view is untouched). */
export function footDrawn(el: HTMLElement | null): void {
  if (!el || el !== host) return;
  // what stands at the foot now (the tools, the legend where it is higher or has risen over them; no reserve), from the
  // canvas's lower edge: kept as `--sn-foot-h` on the plan area, so the chat bar stands over it (styles/canvas3.css)
  const mid = el.closest<HTMLElement>(".sn-mid");
  const top = `${Math.ceil(measureFoot(el, 0))}px`;
  if (mid && mid.style.getPropertyValue("--sn-foot-h") !== top) mid.style.setProperty("--sn-foot-h", top);
  const f = Math.round(measureFoot(el, LEGEND_RESERVE_PX));
  if (f === lastFoot) return;
  lastFoot = f;
  footListeners.forEach((l) => l());
}

/** The chat bar's upper edge now (px from the plan area's lower edge), for what stands just above it. */
export const talkTopNow = (): number => talkTop(host?.isConnected ? measureFoot(host, 0) : 0);

export function onFootChange(l: () => void): () => void {
  footListeners.add(l);
  return () => footListeners.delete(l);
}
