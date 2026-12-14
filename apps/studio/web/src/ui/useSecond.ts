// One clock for every counter that shows whole seconds (H310: the refurnishing badges, the task pill): a single
// interval while at least one counter is shown, none otherwise; no per-frame work. `useSecond(on)` gives
// performance.now() at the last whole tick and re-renders only the components that ask for it.
import { useSyncExternalStore } from "react";

let now = typeof performance !== "undefined" ? performance.now() : 0;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function subscribe(f: () => void): () => void {
  listeners.add(f);
  if (!timer) {
    now = performance.now();
    timer = setInterval(() => {
      now = performance.now();
      for (const g of listeners) g();
    }, 1000);
  }
  return () => {
    listeners.delete(f);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}
const noSubscribe = () => () => undefined;
const read = () => now;

/** performance.now() of the shared clock's last tick while `on` (fresh when the first counter appears), else 0. */
export function useSecond(on: boolean): number {
  const t = useSyncExternalStore(on ? subscribe : noSubscribe, on ? read : () => 0, () => 0);
  return on ? Math.max(t, 0) : 0;
}

/** For tests: how many counters the clock serves, and whether it runs. */
export const secondClock = () => ({ listeners: listeners.size, running: timer !== null });
