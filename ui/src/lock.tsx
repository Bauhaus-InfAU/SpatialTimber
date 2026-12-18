// The chat lock in the header (the project lead, 2026-12-18; the orchestrator's mock): a small lock, icon only; a click
// shows four thin PIN slots inside the button itself, no dialog and no keypad. The PIN is typed on the keyboard, Esc
// cancels, Backspace takes the last digit back. The component holds the digits only until the fourth is typed, then
// hands them to `onSubmit` and forgets them; it never keeps or checks a PIN. The app (its server) decides the state:
// a wrong PIN, the wait after three wrong tries and its seconds, unlocked.
import { useEffect, useRef, useState } from "react";
import { Icon } from "./brand";
import { texts, useTexts } from "./lang";

export type LockState = "locked" | "entering" | "checking" | "wrong" | "waiting" | "unlocked";
export type LockButtonProps = {
  /** locked: the lock alone; entering: the slots take digits; checking: the four digits are with the server;
   *  wrong: the slots cleared and "Wrong PIN", typing goes on; waiting: no typing for `wait` seconds; unlocked: open. */
  state: LockState;
  /** seconds left while `state` is "waiting", counted by the server */
  wait?: number;
  /** a click on the closed lock: the app sets "entering" */
  onOpen: () => void;
  /** the four digits typed */
  onSubmit: (pin: string) => void;
  /** Esc while entering, wrong or waiting: the app sets "locked" */
  onCancel: () => void;
  /** a click on the open lock: the app sets "locked" */
  onLock: () => void;
};

/** What one key does to an armed lock (pure, for the test): `take` the key from the page, and then the new digits, a
 *  cancel, or the four digits to submit. While armed the lock takes every key without Ctrl, Meta or Alt (the studio
 *  treats Delete like Backspace), except Tab and the function keys; locked or unlocked, every key is the page's. */
export type LockKey = { take: boolean; entry?: string; cancel?: true; submit?: string };
export function lockKey(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }, state: LockState, entry: string): LockKey {
  const armed = state !== "locked" && state !== "unlocked";
  const mod = !!(e.ctrlKey || e.metaKey || e.altKey), digit = /^[0-9]$/.test(e.key) && !mod;
  if (!armed || mod || e.key === "Tab" || /^F\d{1,2}$/.test(e.key)) return { take: false };
  if (!digit && e.key !== "Escape" && e.key !== "Backspace") return { take: true };
  if (e.key === "Escape") return { take: true, entry: "", cancel: true };
  if (state !== "entering" && state !== "wrong") return { take: true };
  if (e.key === "Backspace") return { take: true, entry: entry.slice(0, -1) };
  if (entry.length >= 4) return { take: true };
  const next = entry + e.key;
  return next.length === 4 ? { take: true, entry: next, submit: next } : { take: true, entry: next };
}

const T = texts({
  unlock: ["Unlock the chat", "Chat entsperren"],
  lock: ["Lock the chat", "Chat sperren"],
  pin: ["PIN, four digits", "PIN, vier Ziffern"],
  esc: ["Esc to cancel", "Esc bricht ab"],
  checking: ["Checking", "Wird geprüft"],
  wrong: ["Wrong PIN", "Falsche PIN"],
  wait: [(s: number) => `Wait ${s} s`, (s: number) => `Bitte ${s} s warten`],
});

export function LockButton({ state, wait = 0, onOpen, onSubmit, onCancel, onLock }: LockButtonProps) {
  const t = useTexts(T);
  const [entry, setEntryState] = useState("");
  const now = useRef("");
  const setEntry = (s: string) => { now.current = s; setEntryState(s); };
  const ref = useRef<HTMLButtonElement>(null);
  const open = state === "unlocked", closed = state === "locked";
  const typing = state === "entering" || state === "wrong";
  const armed = !open && !closed;

  // a new state starts with empty slots (wrong clears them), except checking, which shows the four it sent
  useEffect(() => { if (state !== "checking") setEntry(""); }, [state]);
  // armed: the lock takes the focus; after it (unlocked, locked, cancelled) it gives the focus back to the page, so the
  // open lock does not keep a focus ring it never asked for
  useEffect(() => {
    const el = ref.current;
    if (armed) el?.focus();
    else if (el && document.activeElement === el) el.blur();
  }, [armed]);
  // the keys are the lock's alone while it is armed: caught on the way down (capture, on window, before the app's own
  // handlers) and stopped there, so no key without Ctrl, Meta or Alt reaches the page (the studio: Backspace and Delete
  // take out an apartment); Tab and the function keys pass
  useEffect(() => {
    if (!armed) return;
    const key = (e: KeyboardEvent) => {
      const k = lockKey(e, state, now.current);
      if (!k.take) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (k.entry !== undefined) setEntry(k.entry);
      if (k.cancel) onCancel();
      if (k.submit) onSubmit(k.submit);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [armed, state, onCancel, onSubmit]);

  const hint = state === "wrong" ? t.wrong : state === "waiting" ? t.wait(Math.max(0, Math.ceil(wait))) : state === "checking" ? t.checking : t.esc;
  const filled = state === "checking" ? 4 : state === "waiting" ? 0 : entry.length;
  return (
    <button ref={ref} type="button" className="st-lock" data-state={state}
      aria-label={open ? t.lock : closed ? t.unlock : t.pin} title={open ? t.lock : closed ? t.unlock : undefined}
      onClick={() => (open ? onLock() : closed ? onOpen() : undefined)}>
      <Icon name={open ? "unlock" : "lock"} />
      {armed ? (
        <>
          <span className="st-lock-slots" aria-hidden>
            {[0, 1, 2, 3].map((i) => <span key={i} data-on={i < filled || undefined} data-at={(typing && i === entry.length) || undefined}><i /></span>)}
          </span>
          <span className="st-lock-hint" role="status" aria-live="polite">{hint}</span>
        </>
      ) : null}
    </button>
  );
}
