// The room the chat line takes at the foot of the plan (R42, H302): its height, kept as `--sn-talk-h` on the plan area
// (`.sn-mid`), so what else stands at the lower centre of the plan (the edit card with the variants and the approvals,
// styles/editor.css `.ex-card`) stands above it and never under it, whether the chat is closed, open or carries a run.
import { useCallback, useRef } from "react";

export function useTalkRoom(): (el: HTMLElement | null) => void {
  const kept = useRef<{ o: ResizeObserver; host: HTMLElement | null } | null>(null);
  return useCallback((el: HTMLElement | null) => {
    if (kept.current) {
      kept.current.o.disconnect();
      kept.current.host?.style.removeProperty("--sn-talk-h");
      kept.current = null;
    }
    if (!el || typeof ResizeObserver === "undefined") return;
    const host = el.parentElement;
    const set = () => host?.style.setProperty("--sn-talk-h", `${Math.ceil(el.getBoundingClientRect().height)}px`);
    const o = new ResizeObserver(set);
    o.observe(el);
    set();
    kept.current = { o, host };
  }, []);
}
