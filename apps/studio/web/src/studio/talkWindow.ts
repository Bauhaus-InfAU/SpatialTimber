// The open chat window over the plan: its size and the place of the tasks beside the chat, without React. It stands
// centred over the canvas, TALK_BOTTOM_PX above its foot, and is made larger or smaller by its top edge and its two top
// corners (ui/TalkWindow.tsx). The size chosen and the tasks' fold are kept in this browser under one key for the page,
// so they hold over closing, a reload and another project. What is kept is what the architect chose: a canvas that is
// smaller now shows less of it, and the chosen size is there again when the canvas has the room.
import { TALK_BOTTOM_PX, TALK_TOP_FREE_PX } from "./talkBar";
import { browserStorage, readKey, TALK_WINDOW_KEY } from "./storage";
import type { KeyStore } from "./storage";

export type Box = { w: number; h: number };
/** What this browser keeps: a width or a height only where the architect set it, and whether the tasks are folded. */
export type TalkKept = { w: number | null; h: number | null; folded: boolean };
/** What is pulled: the top edge (the height), or a top corner (the height and the width, which grows on both sides). */
export type Grip = "top" | "left" | "right";

/** The canvas left free beside the window, left and right. */
export const TALK_SIDE_PX = 16;
export const TALK_MIN: Box = { w: 480, h: 280 };
/** The default: 980 px wide, and 62 % of the canvas's height but at least 420 px. */
export const TALK_DEFAULT_W = 980;
const DEFAULT_SHARE = 0.62;
const DEFAULT_MIN_H = 420;
/** The tasks' column, and the least the chat keeps beside it. */
export const TASKS_W = 340;
export const CHAT_MIN_W = 380;
/** One press of an arrow key on the grip. */
export const KEY_STEP_PX = 24;

const NOTHING: TalkKept = { w: null, h: null, folded: false };

/** The largest window on a canvas: its sides' margins and the toolbar at its top stay free. */
export const talkMax = (canvas: Box): Box => ({ w: Math.max(0, canvas.w - 2 * TALK_SIDE_PX), h: Math.max(0, canvas.h - TALK_BOTTOM_PX - TALK_TOP_FREE_PX) });

/** A size within the least and the most; on a canvas too small for the least, all it has. */
export function clampTalk(size: Box, canvas: Box): Box {
  const max = talkMax(canvas);
  const one = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
  return { w: one(size.w, TALK_MIN.w, max.w), h: one(size.h, TALK_MIN.h, max.h) };
}

export const talkDefault = (canvas: Box): Box => clampTalk({ w: TALK_DEFAULT_W, h: Math.max(DEFAULT_MIN_H, canvas.h * DEFAULT_SHARE) }, canvas);

/** The size shown: what was chosen, else the default, within what the canvas has room for now. */
export function talkSize(kept: Pick<TalkKept, "w" | "h">, canvas: Box): Box {
  const d = talkDefault(canvas);
  return clampTalk({ w: kept.w ?? d.w, h: kept.h ?? d.h }, canvas);
}

/** The size while a grip is pulled by `dx`, `dy` from where it was pressed. The window is centred, so a corner moves its
 *  side by `dx` only when the width grows by twice that. */
export function dragTalk(from: Box, grip: Grip, dx: number, dy: number, canvas: Box): Box {
  const w = grip === "top" ? from.w : from.w + (grip === "right" ? 2 : -2) * dx;
  return clampTalk({ w, h: from.h - dy }, canvas);
}

/** The size after an arrow key on the grip: up and down the height, right and left the width; null for another key. */
export function keyTalk(from: Box, key: string, canvas: Box): Box | null {
  const d = ({ ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] } as Record<string, [number, number]>)[key];
  return d ? clampTalk({ w: from.w + d[0] * KEY_STEP_PX, h: from.h + d[1] * KEY_STEP_PX }, canvas) : null;
}

/** What is kept after a change from `was` to `now`: only the side that changed, so pulling the top edge in a small
 *  browser window does not take the width shown there for a choice. */
export const keepSize = (kept: TalkKept, was: Box, now: Box): TalkKept => ({ ...kept, w: now.w === was.w ? kept.w : now.w, h: now.h === was.h ? kept.h : now.h });

// ── the tasks beside the chat ────────────────────────────────────────────────────────────────────────────────────────

/** Where the tasks are in the open window: their column beside the chat, a narrow strip, or (in a window too narrow for
 *  two columns, when the strip was clicked) over the chat. */
export type TasksPlace = "column" | "strip" | "over";

export const twoColumnsFit = (w: number): boolean => w >= TASKS_W + CHAT_MIN_W;

/** `folded`: the fold the architect left them in; `over`: the strip was clicked where two columns do not fit. */
export const tasksPlace = (fits: boolean, folded: boolean, over: boolean): TasksPlace => (fits ? (folded ? "strip" : "column") : over ? "over" : "strip");

// ── kept in the browser ──────────────────────────────────────────────────────────────────────────────────────────────

/** The kept text as sizes; anything else (nothing, broken, from another version) is as if nothing was kept. */
export function parseTalk(text: string | null): TalkKept {
  if (!text) return NOTHING;
  try {
    const v = JSON.parse(text) as { w?: unknown; h?: unknown; folded?: unknown } | null;
    const px = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.round(x) : null);
    return { w: px(v?.w), h: px(v?.h), folded: v?.folded === true };
  } catch {
    return NOTHING;
  }
}

export const readTalk = (s: KeyStore = browserStorage()): TalkKept => parseTalk(readKey(TALK_WINDOW_KEY, s));

export function keepTalk(k: TalkKept, s: KeyStore = browserStorage()): void {
  try {
    s?.setItem(TALK_WINDOW_KEY, JSON.stringify(k));
  } catch {
    /* storage refused: the size holds for this visit */
  }
}
