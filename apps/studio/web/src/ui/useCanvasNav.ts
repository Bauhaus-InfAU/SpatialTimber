// The plan's navigation (D3 round 3; ui APP_RULES.md 15; studio/canvasNav.ts) on the box that holds both canvases (her
// canvas, the design canvas, the building's layers over them): the wheel zooms at the pointer, a press on the empty canvas
// (outside the plan, studio/canvasNav.ts `pressPans`; Select only, nothing being drawn) pans once it moved 4 px, and
// the click that ends a pan selects nothing. Every zoom or pan marks the view touched, so it is no longer fitted by
// itself (Fit, a new building or floor shown, and the end of a run fit it again). Her own pan with the right or middle
// button stays (her canvas), and marks the view touched too.
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { ViewerTransform } from "../building/herCanvas";
import { isPan, panBy, pressPans, refitDue, wheelFactor, zoomAt } from "../studio/canvasNav";
import { canvasHost, onFootChange } from "./canvasHost";
import type { Box } from "../studio/canvasNav";

/** What keeps its own wheel and clicks over the plan: the floating controls, lists, popups and fields. */
export const NAV_IGNORE = "[data-ui], .sn-hit-ignore, .sd-toolbar, .fl-pick, .sn-designs, .sn-pop, .sn-talk, .op-panel, .sn-opt, input, textarea, select, button";      // not-text: a selector

/** The press that pans now (the design canvas reads it, so the same press draws no box). */
export const navPress = { panning: false };

export type NavCtl = {
  /** the view (the camera every step shares) */
  transform: () => ViewerTransform;
  setTransform: (t: ViewerTransform) => void;
  /** the visitor zoomed or panned */
  touch: () => void;
  /** the plan's box in the camera's frame (the stack shown), null without a plan */
  planBox: () => Box | null;
  /** whether a press may pan now: Select, nothing being drawn */
  canPan: (target: Element) => boolean;
  /** off: the 3D view or the tree in place of the plan */
  off: () => boolean;
};

export function useCanvasNav(ref: RefObject<HTMLElement | null>, ctl: NavCtl): void {
  const c = useRef(ctl);
  c.current = ctl;
  useEffect(() => {
    // the box is looked up at each event: it mounts once a project is open
    // on the window, in the capture phase: before React's handlers (the design canvas's box, her canvas), so a pan is
    // known before they see the press, and its moves reach none of them
    let el = ref.current as HTMLElement;
    const mine = (t: EventTarget | null) => {
      const e = ref.current;
      if (!e || !(t instanceof Node) || !e.contains(t)) return false;
      el = e;
      return true;
    };
    const ignored = (t: EventTarget | null) => !(t instanceof Element) || !!t.closest(NAV_IGNORE);
    const sizeOf = () => ({ w: el.clientWidth, h: el.clientHeight });
    const onWheel = (e: WheelEvent) => {
      if (!mine(e.target) || c.current.off() || ignored(e.target) || e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();   // her canvas would zoom about the middle
      const r = el.getBoundingClientRect();
      c.current.touch();
      c.current.setTransform(zoomAt(c.current.transform(), sizeOf(), { x: e.clientX - r.left, y: e.clientY - r.top }, wheelFactor(e.deltaY)));
    };
    let press: { id: number; x: number; y: number; t: ViewerTransform; on: boolean } | null = null;
    let swallow = false;
    const onDown = (e: PointerEvent) => {
      press = null;
      navPress.panning = false;
      if (!mine(e.target) || c.current.off()) return;
      if (e.button === 1 || e.button === 2) {
        c.current.touch();   // her own pan
        return;
      }
      if (e.button !== 0 || ignored(e.target) || !c.current.canPan(e.target as Element)) return;
      const r = el.getBoundingClientRect();
      const t = c.current.transform();
      const k = t.metresAcross / Math.max(1, r.width);
      const at = { x: t.centerX + (e.clientX - r.left - r.width / 2) * k, y: t.centerY + (e.clientY - r.top - r.height / 2) * k };
      if (!pressPans(at, c.current.planBox(), e.shiftKey)) return;
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, t, on: false };
      navPress.panning = true;
    };
    const onMove = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      const dx = e.clientX - press.x, dy = e.clientY - press.y;
      if (!press.on && !isPan(dx, dy)) return;
      if (!press.on) {
        press.on = true;
        c.current.touch();
        el.classList.add("sn-panning");
        try { el.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
      }
      e.stopPropagation();
      c.current.setTransform(panBy(press.t, sizeOf(), dx, dy));
    };
    const onUp = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      if (press.on) {
        swallow = true;
        el.classList.remove("sn-panning");
        try { el.releasePointerCapture(e.pointerId); } catch { /* released */ }
      }
      press = null;
      navPress.panning = false;
    };
    const onClick = (e: MouseEvent) => {
      if (!swallow) return;
      swallow = false;
      e.stopPropagation();
      e.preventDefault();
    };
    const w = window;
    w.addEventListener("wheel", onWheel, { capture: true, passive: false });
    w.addEventListener("pointerdown", onDown, true);
    w.addEventListener("pointermove", onMove, true);
    w.addEventListener("pointerup", onUp, true);
    w.addEventListener("pointercancel", onUp, true);
    w.addEventListener("click", onClick, true);
    return () => {
      w.removeEventListener("wheel", onWheel, true);
      w.removeEventListener("pointerdown", onDown, true);
      w.removeEventListener("pointermove", onMove, true);
      w.removeEventListener("pointerup", onUp, true);
      w.removeEventListener("pointercancel", onUp, true);
      w.removeEventListener("click", onClick, true);
    };
  }, [ref]);
}

/** The view fitted by itself while untouched (APP_RULES.md 15): when `key` (what is shown: the project, the building's
 *  version, the floors shown) changes, when the plan's box settles its size, and when the canvas's foot changes height
 *  (a legend appears or goes; ui/canvasHost.ts). Once the visitor zoomed or panned, nothing fits until Fit. */
export function useAutoFit(ref: RefObject<HTMLElement | null>, key: string, touched: { current: boolean }, fit: () => void): void {
  const fitRef = useRef(fit);
  fitRef.current = fit;
  const last = useRef<string | null>(null);
  const [size, setSize] = useState("");
  const [foot, setFoot] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new ResizeObserver(() => setSize(`${el.clientWidth}x${el.clientHeight}`));
    o.observe(el);
    return () => o.disconnect();
  }, [ref, key]);
  useEffect(() => onFootChange(() => setFoot((n) => n + 1)), []);
  useEffect(() => {
    const k = `${key}|${size}|${foot}`;
    if (!refitDue(touched.current, k, last.current)) {
      last.current = k;
      return;
    }
    last.current = k;
    const id = requestAnimationFrame(() => {
      if (!touched.current && canvasHost()) fitRef.current();
    });
    return () => cancelAnimationFrame(id);
  }, [key, size, foot, touched]);
}
