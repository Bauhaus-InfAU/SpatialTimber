/** @jsxRuntime automatic */
// The mixer of a step's card (T028; H341 built it for Floor, H352 made it one component for N parts, IN106): one bar
// whose parts add up to 100, each in its goal's colour with its name and share inside when there is room, a handle on
// each border. Drag anywhere on the bar: the nearest border follows the pointer (on borders on top of each other, the
// one the drag goes towards); keys on a handle: arrows by the small step, Shift by the big one, Home and End. The pure
// moves are `mixMove`, `mixKey`, `mixNearest` (studio/pipeline.ts).
import type { PointerEvent as RPointerEvent } from "react";
import { useRef } from "react";
import { mixBorders, mixKey, mixMove, mixNearest } from "../studio/pipeline";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { STEPS as T } from "../texts/steps";

/** One part of the bar; `nameAt` overrides the bar's for a long name (shown from that share on, the number below it). */
export type MixPart = { key: string; name: string; value: number; cls: string; nameAt?: number };

export function MixBar({ parts, onChange, step = 1, big = 5, nameAt = 16 }: {
  parts: readonly MixPart[];
  onChange: (values: number[]) => void;
  /** the smallest move (Floor 1, Apartments 5) and the move with Shift */
  step?: number;
  big?: number;
  /** a part shows its name from this share on (only the number below it, nothing under 5) */
  nameAt?: number;
}) {
  const t = useTexts(T);
  const bar = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ i: number | null; x0: number } | null>(null);
  const v = parts.map((x) => x.value);
  const c = mixBorders(v);
  const at = (e: RPointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * 100;
  };
  return (
    <div
      className="mixbar"
      ref={bar}
      onPointerDown={(e) => {
        const x = at(e);
        drag.current = { i: mixNearest(v, x, 0), x0: x };
        try {
          bar.current?.setPointerCapture(e.pointerId);
        } catch {
          /* a pointer the bar cannot capture still drags while over it */
        }
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const x = at(e);
        if (d.i === null) {
          if (Math.abs(x - d.x0) < 0.5) return;
          d.i = mixNearest(v, d.x0, x < d.x0 ? -1 : 1);
        }
        if (d.i !== null) {
          const n = mixMove(v, d.i, x, step);
          if (n.some((y, k) => y !== v[k])) onChange(n);
        }
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {parts.map((g) => (
        <span key={g.key} className={`seg ${g.cls}`} style={{ flex: `0 0 ${g.value}%` }}>
          {g.value >= (g.nameAt ?? nameAt) ? `${g.name} ${g.value}` : g.value >= 5 ? g.value : ""}
        </span>
      ))}
      {c.map((b, i) => (
        <span
          key={i}
          className="hd"
          role="slider"
          tabIndex={0}
          aria-label={t.borderAria(parts[i].name, parts[i + 1].name)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={b}
          aria-valuetext={`${parts[i].name} ${parts[i].value}, ${parts[i + 1].name} ${parts[i + 1].value}`}
          style={{ left: `${b}%` }}
          onKeyDown={(e) => {
            const x = mixKey(v, i, e.key, e.shiftKey, step, big);
            if (!x) return;
            e.preventDefault();
            onChange(x);
          }}
        />
      ))}
    </div>
  );
}
