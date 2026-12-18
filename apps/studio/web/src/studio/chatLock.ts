// The chat's lock as the page holds it (server: stc_studio/chatlock.py; the control: ui's LockButton in the header).
// One person shows the studio at a fair; while they are away the chat is locked by a PIN and nothing of it is on the
// canvas. The server decides everything: whether a PIN is set, whether the chat is locked, whether a PIN is right and
// how long to wait after three wrong ones. The page keeps only what it shows: the control's state and when the wait
// ends. No PIN set: no lock in the header, and the chat is on the canvas as ever.
import type { LockState } from "@spatialtimber/ui";

/** What the server says of the lock (`lock` of chat_lock_state, chat_unlock, chat_lock and chat_state). */
/** `all_agents`: the server's switch `chat.lock_all_agents` (the locked chat also refuses the routes that start a job's agent). */
export type LockInfo = { set: boolean; locked: boolean; wait: number; all_agents?: boolean };
/** What the page shows: `known` false until the server has answered once (the chat stays off the canvas until then);
 *  `set` a PIN is set; `state` the control's; `until` when the wait ends (ms of the page's clock, 0 for none). */
export type LockView = { known: boolean; set: boolean; state: LockState; until: number };

export const LOCK_START: LockView = { known: false, set: false, state: "locked", until: 0 };
/** A server without the lock's routes (an older one): no lock. */
export const NO_LOCK: LockInfo = { set: false, locked: false, wait: 0 };

const armed = (s: LockState) => s === "entering" || s === "checking" || s === "wrong" || s === "waiting";
/** The slots are open in the header: the keys typed are the PIN's. */
export const pinOpen = (v: LockView): boolean => v.known && v.set && armed(v.state);

const info = (raw: unknown): LockInfo => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<LockInfo>;
  const wait = typeof r.wait === "number" && Number.isFinite(r.wait) ? Math.max(0, Math.ceil(r.wait)) : 0;
  // an answer that cannot be read says locked: the page never shows the chat on a guess
  return { set: r.set !== false, locked: r.set !== false && r.locked !== false, wait };
};
/** The `lock` of an answer, read strictly; null when the answer has none. */
export const lockOf = (answer: unknown): LockInfo | null => {
  const l = (answer as { lock?: unknown } | null | undefined)?.lock;
  return l && typeof l === "object" ? info(l) : null;
};

/** After the server said how the lock stands (the page's regular look, a click on the closed lock). Slots that are
 *  open stay open: a look does not close what is being typed; a wait the server counts shows, and ends with it. */
export function afterState(v: LockView, s: LockInfo, now: number): LockView {
  if (!s.set) return { known: true, set: false, state: "unlocked", until: 0 };
  if (!s.locked) return { known: true, set: true, state: "unlocked", until: 0 };
  const until = s.wait > 0 ? now + s.wait * 1000 : 0;
  if (!v.known || !v.set || !armed(v.state)) return { known: true, set: true, state: "locked", until };
  if (s.wait > 0) return { known: true, set: true, state: v.state === "checking" ? "checking" : "waiting", until };
  return { known: true, set: true, state: v.state === "waiting" ? "entering" : v.state, until: 0 };
}

/** A click on the closed lock: the slots, or the wait the server still counts. */
export function afterOpen(v: LockView, now: number): LockView {
  if (!v.known || !v.set || v.state !== "locked") return v;
  return { ...v, state: v.until > now ? "waiting" : "entering" };
}

/** After the server looked at a PIN (chat_unlock): open, wrong (the slots clear, typing goes on) or the wait. */
export function afterUnlock(v: LockView, answer: unknown, now: number): LockView {
  const s = lockOf(answer) ?? info(null);
  if (!s.set || !s.locked) return afterState(v, s, now);
  if (s.wait > 0) return { known: true, set: true, state: "waiting", until: now + s.wait * 1000 };
  return { known: true, set: true, state: "wrong", until: 0 };
}

/** The seconds of the wait left, as the control shows them. */
export const waitLeft = (v: LockView, now: number): number => (v.until > now ? Math.ceil((v.until - now) / 1000) : 0);

/** The wait ran out on the page's clock: typing goes on. */
export function afterTick(v: LockView, now: number): LockView {
  return v.state === "waiting" && v.until <= now ? { ...v, state: "entering", until: 0 } : v;
}

/** The chat is on the canvas: the server has answered, and no PIN is set or the chat is open. */
export const chatShown = (v: LockView): boolean => v.known && (!v.set || v.state === "unlocked");

// ---- the page's two small hand-overs -----------------------------------------------------------------------------

const refusedListeners = new Set<() => void>();
/** A route answered "the chat is locked" (HTTP 423; api.ts): whoever shows the lock reads it again. */
export function lockRefused(): void {
  for (const f of [...refusedListeners]) f();
}
export function onLockRefused(f: () => void): () => void {
  refusedListeners.add(f);
  return () => void refusedListeners.delete(f);
}

const typing = { on: false };
/** While the PIN's slots are open the digits and Backspace are the PIN's: the canvases' own keys (Backspace takes an
 *  apartment out, a digit flips a walls option) stand back. Set by ui/useChatLock.ts. */
export const setPinTyping = (on: boolean): void => void (typing.on = on);
export const pinTyping = (): boolean => typing.on;
