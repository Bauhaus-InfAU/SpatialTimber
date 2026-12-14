/** @jsxRuntime automatic */
// One side panel that stays (IN79, H288; studio/panels.ts): the Design Brief on the left, the Performance on the right.
// Open: its head (the name, `extra`, the small arrow that collapses it) over its body, and one handle on its inner edge:
// drag it to resize, double-click it to collapse. Collapsed: a strip with its name (and `count`), a click opens it.
// Dragged past the column's widest the panel lies over the plan (2A). Width and state are remembered per browser.
// IN88 (H320): the strip may carry a mark (`mark`, the brief's ready indicator), and the panel pulses its border for
// about a second when `pulse` changes (the Brief button pressed while the brief is open); with reduced motion the
// border is only lit for that second.
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as RPointerEvent, ReactNode } from "react";
import { dragTo, layoutOf, panelKey, parsePanel, STRIP_W } from "../studio/panels";
import { readKey } from "../studio/storage";
import type { PanelId, PanelState } from "../studio/panels";

/** The state of a panel, remembered in this browser. */
export function usePanel(id: PanelId) {
  const [s, setS] = useState<PanelState>(() => {
    try {
      return parsePanel(readKey(panelKey(id)), id, typeof window === "undefined" ? 1440 : window.innerWidth);
    } catch {
      return parsePanel(null, id);
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(panelKey(id), JSON.stringify(s));
    } catch {
      /* storage refused: the state holds for this visit */
    }
  }, [id, s]);
  const [vw, setVw] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return { state: s, set: setS, layout: layoutOf(s, vw), toggle: useCallback(() => setS((x) => ({ ...x, collapsed: !x.collapsed })), []) };
}
export type PanelCtl = ReturnType<typeof usePanel>;

/** How long the panel pulses after the Brief button was pressed (IN88). */
export const PULSE_MS = 1000;

export function SidePanel({ id, side, title, ctl, count, extra, mark, pulse = 0, children }: { id: PanelId; side: "left" | "right"; title: string; ctl: PanelCtl; count?: string | number | null; extra?: ReactNode; mark?: ReactNode; pulse?: number; children: ReactNode }) {
  const { state, set, layout, toggle } = ctl;
  const [pulsing, setPulsing] = useState(false);
  useEffect(() => {
    if (!pulse) return;
    setPulsing(true);
    const t = setTimeout(() => setPulsing(false), PULSE_MS);
    return () => clearTimeout(t);
  }, [pulse]);
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const onDown = (e: RPointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, w: ref.current?.getBoundingClientRect().width ?? state.width };
    setDragging(true);
  };
  const onMove = (e: RPointerEvent<HTMLSpanElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = side === "left" ? e.clientX - d.x : d.x - e.clientX;
    set((p) => dragTo(d.w + dx, window.innerWidth, p));
  };
  const onUp = () => {
    drag.current = null;
    setDragging(false);
  };
  if (state.collapsed)
    return (
      <aside className={`sn-panel sn-panel-${side} collapsed`} style={{ width: STRIP_W }} aria-label={title}>
        <button type="button" className="sn-strip" onClick={toggle} title={`Open the ${title}`} aria-expanded={false}>
          {mark}
          <span className="vn">{title}</span>
          {count !== undefined && count !== null && <span className="c">{count}</span>}
        </button>
      </aside>
    );
  const style = { width: state.width } as CSSProperties;
  return (
    <aside ref={ref} className={`sn-panel sn-panel-${side}${layout.over ? " over" : ""}${dragging ? " dragging" : ""}${pulsing ? " pulse" : ""}`} style={style} aria-label={title} data-panel={id}>
      <div className="sn-ph">
        <span className="t">{title}</span>
        <span className="sp" />
        {extra}
        <button type="button" className="sn-px" onClick={toggle} title={`Collapse the ${title} to a strip`} aria-label={`collapse the ${title}`} aria-expanded={true}>
          {side === "left" ? "‹" : "›"}
        </button>
      </div>
      <div className="sn-pb st-scroll">{children}</div>
      <span
        className="sn-grip"
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize the ${title}; double-click to collapse it`}
        title="Drag to resize, double-click to collapse"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={toggle}
      />
    </aside>
  );
}
