// Undo and redo over the whole document (plan and background image). A drag shows every step live (`preview`) and is
// one step in the history when it ends (`commit`); a click that changes something is `apply`. `reset` starts a new
// project: an archive apartment or an empty drawing replaces everything, history included. Changes `apply`d in one go (one
// click that changes the rules and their weights) are one step: the first opens it, the others in the same task join it.
// State updaters stay pure (React may call them twice); the drag's starting document is kept in a ref beside them.
import { useCallback, useRef, useState } from "react";

type St<T> = { past: T[]; now: T; future: T[] };
const KEEP = 200;

export function useHistory<T>(initial: T) {
  const [st, setSt] = useState<St<T>>({ past: [], now: initial, future: [] });
  const cur = useRef(st); cur.current = st;
  const base = useRef<T | null>(null);
  const open = useRef(false);   // a step of this task is open: a further apply joins it
  const apply = useCallback((next: T | ((now: T) => T)) => {
    base.current = null;
    const join = open.current;
    if (!join) { open.current = true; queueMicrotask(() => { open.current = false; }); }
    setSt((s) => { const n = typeof next === "function" ? (next as (now: T) => T)(s.now) : next; return n === s.now ? s : join ? { ...s, now: n, future: [] } : { past: [...s.past.slice(-KEEP), s.now], now: n, future: [] }; });
  }, []);
  const preview = useCallback((next: T) => { if (base.current === null) base.current = cur.current.now; setSt((s) => ({ ...s, now: next })); }, []);
  const commit = useCallback(() => {
    const b = base.current; base.current = null;
    if (b === null) return;
    setSt((s) => (b === s.now ? s : { past: [...s.past.slice(-KEEP), b], now: s.now, future: [] }));
  }, []);
  const cancel = useCallback(() => { const b = base.current; base.current = null; if (b !== null) setSt((s) => ({ ...s, now: b })); }, []);
  const undo = useCallback(() => { base.current = null; setSt((s) => (s.past.length ? { past: s.past.slice(0, -1), now: s.past[s.past.length - 1], future: [s.now, ...s.future] } : s)); }, []);
  const redo = useCallback(() => { base.current = null; setSt((s) => (s.future.length ? { past: [...s.past, s.now], now: s.future[0], future: s.future.slice(1) } : s)); }, []);
  const reset = useCallback((n: T) => { base.current = null; setSt({ past: [], now: n, future: [] }); }, []);
  return { now: st.now, canUndo: st.past.length > 0, canRedo: st.future.length > 0, dirty: st.past.length > 0, apply, preview, commit, cancel, undo, redo, reset };
}
