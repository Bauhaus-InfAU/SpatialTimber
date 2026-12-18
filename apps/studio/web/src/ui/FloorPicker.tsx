// The floor selector on the top view (IN97, H333; studio/floorView.ts): a short column at the plan's left edge, the top
// floor first, "All" above it. PageUp and PageDown step through it (floorKey).
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ViewerTransform } from "../building/herCanvas";
import type { Shape } from "../building/her";
import type { FloorPick, FloorShown } from "../studio/floorView";
import { bandOf, clipOf, pickWords, shiftView } from "../studio/floorView";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";

export function FloorPicker({ n, pick, onPick }: { n: number; pick: FloorPick; onPick: (p: FloorPick) => void }) {
  const picks: FloorPick[] = ["all", ...Array.from({ length: n }, (_, i) => n - 1 - i)];
  const t = useTexts(CANVAS);
  return (
    <div className="fl-pick sn-hit-ignore" role="radiogroup" aria-label={t.floorShown}>
      {picks.map((p) => (
        <button
          key={String(p)}
          type="button"
          role="radio"
          aria-checked={pick === p}
          className={pick === p ? "active" : ""}
          title={p === "all" ? t.floorAllTitle : t.floorOneTitle(p + 1)}
          onClick={() => onPick(p)}
        >
          {pickWords(p)}
        </button>
      ))}
    </div>
  );
}

/** A layer of the stack drawn by the page over the plan (the Options preview of a subdivision, IN83) under the floor
 *  selector: it gets the view of the stack the design canvas has, and is cut to the floors shown. */
export function FloorCut({ floor, n, shapes, offset, camera, children }: { floor: FloorShown | null; n: number; shapes: Shape[]; offset: number; camera: ViewerTransform; children: (view: ViewerTransform) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 700 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth || 1000, h: el.clientHeight || 700 });
    const o = new ResizeObserver(read);
    o.observe(el);
    read();
    return () => o.disconnect();
  }, []);
  const view = floor ? shiftView(camera, offset * floor.pose.f) : camera;
  const ys = shapes.flatMap((x) => x.points.map((q) => q.y));
  const band = floor && ys.length ? bandOf(floor.pose, n, Math.min(...ys), Math.max(...ys), offset) : null;
  const c = band ? clipOf(band, view, size.w, size.h) : null;
  return (
    <div ref={ref} className="fl-cut" style={c ? { clipPath: `inset(${c.top.toFixed(1)}px 0 ${c.bottom.toFixed(1)}px 0)` } : undefined}>
      {children(view)}
    </div>
  );
}
