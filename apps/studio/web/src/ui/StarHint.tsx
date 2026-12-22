/** @jsxRuntime automatic */
// The hint of an apartment marked with a star, where the pointer rests on it (studio/starHint.ts): in the look and after
// the rest of the plan's other hints (`.ex-tip`, a wall's length). On both plan canvases, Floor's preview and the
// design canvas, whose engine labels take no pointer. Nothing is drawn again while the pointer moves.
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useLang } from "@spatialtimber/ui/lang";
import type { ViewerTransform } from "../building/herCanvas";
import { REST_MS, worldAt } from "../studio/editor/gestures";
import { starWords, unitUnder } from "../studio/starHint";

type Props = {
  host: RefObject<HTMLElement | null>;
  transform: ViewerTransform;
  /** the floors as the canvas draws them, each `offset` metres below the last */
  layouts: Parameters<typeof unitUnder>[0] | null;
  offset: number;
  hide?: (floor: number) => boolean;
  /** no hint: the canvas is hidden, or an edit owns the pointer */
  off?: boolean;
};

export function StarHint(props: Props) {
  useLang();
  const now = useRef(props);
  now.current = props;
  const [tip, setTip] = useState<{ x: number; y: number; text: string; w: number } | null>(null);
  const { host, transform, off } = props;
  // the plan moves under a still pointer (zoom, pan, another floor): the hint goes
  useEffect(() => setTip(null), [transform, off, props.layouts]);
  useEffect(() => {
    const el = host.current;
    if (!el || off) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      setTip((t) => (t ? null : t));
    };
    const move = (e: PointerEvent) => {
      stop();
      // only over the drawing itself, not over a bar, a chip or a panel that lies on it
      if (e.pointerType === "touch" || e.buttons || !(e.target as Element | null)?.closest?.("svg.viewer-grid, svg.sd-overlay")) return;
      const box = el.getBoundingClientRect();
      const at = { x: e.clientX - box.left, y: e.clientY - box.top };
      timer = setTimeout(() => {
        const { transform: t, layouts, offset, hide } = now.current;
        const text = layouts && starWords(unitUnder(layouts, offset, worldAt(t, { w: box.width || 1, h: box.height || 1 }, at), hide));
        // the selected apartment says it under its chip already
        if (text && el.querySelector(".sn-starnote")?.textContent !== text) setTip({ ...at, text, w: box.width });
      }, REST_MS);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerdown", stop, true);
    el.addEventListener("pointerleave", stop);
    return () => {
      stop();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", stop, true);
      el.removeEventListener("pointerleave", stop);
    };
  }, [host, off]);
  if (!tip) return null;
  const right = tip.x > tip.w / 2;
  return <span className="ex-tip why sn-hit-ignore" role="status" style={{ ...(right ? { right: tip.w - tip.x + 16 } : { left: tip.x + 16 }), top: Math.max(6, tip.y - 30) }}>{tip.text}</span>;
}
