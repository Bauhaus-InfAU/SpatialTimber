// The plan stays still across the steps (review round 2, R25, H284; studio/still.ts): whenever the plan's box on the page
// changes (the left bar of steps 1 and 2 comes or goes, the chat line opens, the canvas of steps 0 to 2 gives way to
// the design canvas of steps 3 to 5, or back), the camera is moved so every point of the model stays where it was on
// the page. The box is the plan's svg (`svg.viewer-grid`, her canvas's, in both canvases); it is looked up after every
// render under `root`, so a new svg (the other canvas) is measured against the last box of the one before. A wheel, a
// drag or Fit the view changes the transform, not the box: those are left as they are.
import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import type { ViewerTransform } from "../building/herCanvas";
import { keepPlace } from "../studio/still";
import type { Box } from "../studio/still";

export function useStillView(root: RefObject<HTMLElement | null>, transform: ViewerTransform, setTransform: (t: ViewerTransform) => void): void {
  const t = useRef(transform);
  t.current = transform;
  const set = useRef(setTransform);
  set.current = setTransform;
  const last = useRef<Box | null>(null);
  const svg = useRef<Element | null>(null);
  const ro = useRef<ResizeObserver | null>(null);

  const measure = () => {
    const el = svg.current;
    if (!el || !el.isConnected) return;
    const r = el.getBoundingClientRect();
    const now: Box = { left: r.left, top: r.top, width: r.width, height: r.height };
    const prev = last.current;
    if (now.width > 0 && now.height > 0) last.current = now;
    if (!prev) return;
    const next = keepPlace(t.current, prev, now);
    if (next !== t.current) {
      t.current = next;
      set.current(next);
    }
  };

  useLayoutEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const host = root.current;
    const now = host ? host.querySelector("svg.viewer-grid") : null;
    if (!ro.current) ro.current = new ResizeObserver(() => measure());
    if (now !== svg.current) {
      if (svg.current) ro.current.unobserve(svg.current);
      svg.current = now;
      if (now) {
        ro.current.observe(now);
        measure();
      }
    } else if (now) {
      // the box may have moved without a change of size (the bar beside it): measured after each render too
      measure();
    }
  });
  useEffect(() => () => ro.current?.disconnect(), []);
}
