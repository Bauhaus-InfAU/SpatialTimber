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
  useEffect(() => { if (armed) ref.current?.focus(); }, [armed]);
  useEffect(() => {
    if (!armed) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); setEntry(""); onCancel(); return; }
      if (!typing) return;
      if (e.key === "Backspace") { e.preventDefault(); setEntry(now.current.slice(0, -1)); return; }
      if (!/^[0-9]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (now.current.length >= 4) return;
      const next = now.current + e.key;
      setEntry(next);
      if (next.length === 4) onSubmit(next);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [armed, typing, onCancel, onSubmit]);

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
