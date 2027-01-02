// A measure's range, picked on its card and brushed onto the canvas: the
// plan shows only what is in the range. The picked card's bar opens into the measure's ramp with
// rounded ends, a histogram of how much of the building sits at each value over it, a triangle at the card's own value
// and two handles for the range; outside the range the ramp and histogram dim. Everything with a value in the range
// keeps its colour on the plans and in 3D, the rest steps back (PlanLoad `range`, Storeys3D `range`).
import { useEffect, useId, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { MEASURE_RAMP } from "./plan";
import { num, texts, textsIn, useTexts, withGerman } from "./lang";

const T = texts({
  aria: ["Range of the measure", "Bereich des Kennwerts"], to: [(a: string, b: string) => `${a} to ${b}`, (a: string, b: string) => `${a} bis ${b}`], none: ["no range", "kein Bereich"],
  thisDesign: ["this design", "dieser Entwurf"], clear: ["Clear range", "Bereich aufheben"], drag: ["drag on the ramp for a range", "auf der Skala ziehen für einen Bereich"],
  building: ["the building", "das Gebäude"], slab: ["slab area", "Deckenfläche"], wall: ["wall length", "Wandlänge"],
  selected: [(a: string, b: string) => `${a} to ${b} selected`, (a: string, b: string) => `Auswahl ${a} bis ${b}`],
});
import { UTIL_OVER_HATCH, utilColour } from "./planLoad";
import type { LoadStorey } from "./planLoad";

/** A range of a measure, [lo, hi]; hi = Infinity when the upper handle is at the ramp's end ("150+"). */
export type MeasureRange = [number, number];

/** Whether a value lies in a range (no range: everything does; no value: nothing does). */
export function inRange(v: number | null | undefined, r: MeasureRange | null | undefined): boolean {
  if (!r) return true;
  return typeof v === "number" && Number.isFinite(v) && v >= r[0] && v <= r[1];
}

/** One histogram over the ramp: either raw `values` (with optional `weights`, e.g. m² or metres) binned here, or
 *  `counts` already binned in `bins` over the domain. `look` "area" (wide, grey) or "line" (narrow, ink). */
export type RangeSeries = { label: string; values?: number[]; weights?: number[]; counts?: number[]; look?: "area" | "line" };

/** What a measure's range bar shows. `ramp` "util": utilColour from 0 to 1.0 and the over-capacity hatch above 1.0;
 *  "measure": MEASURE_RAMP across the domain. */
export type RangeSpec = {
  /** the ramp's left and right ends; may run reversed ([7, 0]) so a fewer-is-better measure has better at the clay end */
  domain: [number, number];
  ramp?: "util" | "measure";
  /** tick values; `label` overrides the text, `strong` inks it (the limit) */
  ticks?: { v: number; label?: string; strong?: boolean }[];
  /** the card's own value (the building's number), a small ink triangle on the ramp */
  marker?: number | null;
  markerLabel?: string;
  series?: RangeSeries[];
  /** the range set, null for none */
  value: MeasureRange | null;
  onChange: (r: MeasureRange | null) => void;
  /** a value as text (handles), default a percentage */
  format?: (v: number) => string;
  bins?: number;
  /** a row of 2 or 3 figures under the bar (label small in gray, value in mono), spread over the width, wrapping in a
   *  narrow panel; while a range is set a line above them names it in clay ("25 to 150+ selected"). The caller passes
   *  the figures of the whole or of the range; the bar only draws them. Leave out for none. */
  figures?: { label: string; value: string }[];
  /** the line over the figures while a range is set, instead of "a to b selected" */
  figuresHead?: string;
};

/** Utilisation's ticks: 0, 50, "100 limit", "150+". */
export const UTIL_TICKS: RangeSpec["ticks"] = [{ v: 0 }, { v: 0.5 }, { v: 1, label: "100 limit", strong: true }, { v: 1.5, label: "150+" }];
withGerman(UTIL_TICKS![2], { label: "100 Grenze" });
const pct = (v: number) => num(Math.round(v * 100));

/** Bin a series over the domain (values past either end go to the end bins). */
export function binSeries(s: RangeSeries, domain: [number, number], n: number): number[] {
  if (s.counts) return s.counts.slice(0, n).concat(Array(Math.max(0, n - s.counts.length)).fill(0));
  const out = Array(n).fill(0), [a, b] = domain;
  (s.values ?? []).forEach((v, i) => { if (!Number.isFinite(v)) return; const k = Math.min(n - 1, Math.max(0, Math.floor(((v - a) / (b - a)) * n))); out[k] += s.weights?.[i] ?? 1; });
  return out;
}

/** The measure's ramp with its histogram, marker and range handles; drag on it for a range, drag a handle to move one
 *  end. Fills its width. */
export function RangeBar({ spec }: { spec: RangeSpec }) {
  const { domain: [d0, d1], ramp = "measure", ticks, marker, value, onChange, format, bins = 30 } = spec;
  const t = useTexts(T);
  const host = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(300);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const o = new ResizeObserver(() => setW(Math.max(120, el.clientWidth)));
    o.observe(el);
    setW(Math.max(120, el.clientWidth));
    return () => o.disconnect();
  }, []);
  const uid = useId().replace(/:/g, "");
  const HH = 26, RB = 10, top = 16, rampY = top + HH + 2, H = rampY + RB + 16, n = bins, bw = W / n;
  // a domain may run reversed ([7, 0]: fewer is better, so better stays at the clay end, right)
  const hi_ = Math.max(d0, d1);
  const X = (v: number) => Math.max(0, Math.min(1, (v - d0) / (d1 - d0))) * W;
  const V = (x: number) => d0 + (Math.max(0, Math.min(W, x)) / W) * (d1 - d0);
  const end = (v: number) => (v >= hi_ - 1e-9 ? Infinity : v);
  const fmt = (v: number) => (format ? format(v) : `${ramp === "util" && v >= hi_ ? pct(hi_) + "+" : pct(v)} %`);
  const colour = (v: number) => (ramp === "util" ? utilColour(Math.min(0.999, v)) : MEASURE_RAMP[Math.max(0, Math.min(MEASURE_RAMP.length - 1, Math.floor(((v - d0) / (d1 - d0)) * MEASURE_RAMP.length)))]);
  const series = (spec.series ?? []).map((s) => ({ s, h: binSeries(s, [d0, d1], n) }));
  const tk = ticks ?? [{ v: d0 }, { v: (d0 + d1) / 2 }, { v: d1 }];

  // dragging: on the ramp a new range from where it starts; on a handle, that end
  const drag = useRef<{ fixed: number; x0: number; fresh: boolean; moved: boolean } | null>(null);
  const xOf = (e: ReactPointerEvent) => e.clientX - (host.current?.getBoundingClientRect().left ?? 0);
  const set = (a: number, b: number) => { const lo = Math.min(a, b), hi = Math.max(a, b); onChange([lo, end(hi)]); };
  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    const v = V(xOf(e));
    const r = value ? [value[0], Math.min(value[1], hi_)] : null;
    const near = r ? (Math.abs(X(r[0]) - X(v)) <= 9 ? 0 : Math.abs(X(r[1]) - X(v)) <= 9 ? 1 : -1) : -1;
    drag.current = { fixed: r && near >= 0 ? r[1 - near] : v, x0: e.clientX, fresh: near < 0, moved: false };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (near < 0) set(v, v);
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current; if (!d) return;
    if (Math.abs(e.clientX - d.x0) >= 2) d.moved = true;
    set(d.fixed, V(xOf(e)));
  };
  // a click on the ramp, not a drag: no range (measured from the pointer, not from value, which may not have re-rendered yet)
  const up = () => {
    if (drag.current?.fresh && !drag.current.moved) onChange(null);
    drag.current = null;
  };
  const r = value ? [value[0], Math.min(value[1], hi_)] as const : null;
  return (
    <div ref={host} className="st-range" onClick={(e) => e.stopPropagation()}>
      <svg width={W} height={H} className="st-range-svg" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="slider" aria-label={t.aria} aria-valuemin={d0} aria-valuemax={d1} aria-valuetext={r ? t.to(fmt(r[0]), fmt(value![1])) : t.none}>
        <defs>
          <pattern id={uid + "o"} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={5} height={5} fill={UTIL_OVER_HATCH.fill} /><rect width={1.7} height={5} fill={UTIL_OVER_HATCH.line} /></pattern>
          <clipPath id={uid + "c"}><rect x={0} y={rampY} width={W} height={RB} rx={RB / 2} /></clipPath>
        </defs>
        {series.map(({ s, h }, j) => {
          const m = Math.max(...h, 1e-9), line = (s.look ?? (j === 0 ? "area" : "line")) === "line";
          return <g key={j} className="st-range-hist" data-look={line ? "line" : "area"}>{h.map((a, i) => {
            if (!a) return null;
            const hh = Math.sqrt(a / m) * HH;
            return <rect key={i} x={line ? i * bw + bw * 0.3 : i * bw + 0.5} y={top + HH - hh} width={line ? bw * 0.4 : bw - 1} height={hh} rx={line ? 1 : 1.5} />;
          })}</g>;
        })}
        <g clipPath={`url(#${uid}c)`}>{Array.from({ length: n }, (_, i) => {
          const v = d0 + ((i + 0.5) / n) * (d1 - d0);
          return <rect key={i} x={i * bw} y={rampY} width={bw + 0.4} height={RB} fill={ramp === "util" && v > 1 ? `url(#${uid}o)` : colour(v)} />;
        })}</g>
        {r ? (() => { const a = Math.min(X(r[0]), X(r[1])), b = Math.max(X(r[0]), X(r[1])); return <g className="st-range-out">
          <rect x={0} y={top - 2} width={a} height={rampY + RB - top + 2} />
          <rect x={b} y={top - 2} width={W - b} height={rampY + RB - top + 2} />
        </g>; })() : null}
        {typeof marker === "number" ? <path className="st-range-marker" d={`M${X(marker)} ${rampY - 1}l-4 -6h8z`} /> : null}
        {r ? r.map((v, j) => (
          <g key={j} className="st-range-handle">
            <line x1={X(v)} y1={top - 2} x2={X(v)} y2={rampY + RB + 2} />
            <circle cx={X(v)} cy={rampY + RB / 2} r={6.5} />
            <text x={X(v)} y={top - 5} textAnchor={X(v) < 24 ? "start" : X(v) > W - 24 ? "end" : "middle"}>{j === 1 ? fmt(value![1] === Infinity ? hi_ : v) : fmt(v)}</text>
          </g>
        )) : null}
        {tickLabels(tk, X, W, format).map((t, i) => <text key={i} className="st-range-tick" data-strong={t.strong ? "" : undefined} x={t.x} y={rampY + RB + 13} textAnchor={t.anchor}>{t.text}</text>)}
      </svg>
      <span className="st-range-foot">
        {(spec.series ?? []).map((s, j) => <span key={j} className="st-range-key"><i data-look={(s.look ?? (j === 0 ? "area" : "line"))} />{s.label}</span>)}
        {typeof marker === "number" ? <span className="st-range-key"><svg width={8} height={6} aria-hidden="true"><path d="M0 0h8l-4 6z" /></svg>{spec.markerLabel ?? t.thisDesign}</span> : null}
        <span className="st-range-act">{value ? <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={() => onChange(null)}>{t.clear}</button> : t.drag}</span>
      </span>
      {spec.figures?.length ? (
        <div className="st-range-figs">
          {r ? <p className="st-range-sel">{spec.figuresHead ?? t.selected(fmt(r[0]).replace(/\s*%$/, ""), fmt(value![1] === Infinity ? hi_ : r[1]).replace(/\s*%$/, ""))}</p> : null}
          <dl className="st-range-figrow">{spec.figures.map((f, i) => <div key={i}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
        </div>
      ) : null}
    </div>
  );
}

/** What of a load result lies in a range: wall metres (carrying walls), slab m² (counted cells), and the levels with
 *  anything in it; for the panel's count under the card. */
export function loadInRange(storeys: LoadStorey[], r: MeasureRange | null, cell = 0.625): { wallM: number; slabM2: number; levels: number[] } {
  let wallM = 0, slabM2 = 0;
  const levels: number[] = [];
  storeys.forEach((st, k) => {
    let any = false;
    for (const w of st.walls) if (w.load_bearing && inRange(w.util, r)) { wallM += Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); any = true; }
    for (const c of st.slab) if (!c.excluded && inRange(c.util, r)) { slabM2 += cell * cell; any = true; }
    if (any) levels.push(k);
  });
  return { wallM, slabM2, levels };
}

/** Utilisation's spec for a load result: slab area (grey) and wall length (ink) as the two series. */
export function utilRangeSpec(storeys: LoadStorey[], value: MeasureRange | null, onChange: (r: MeasureRange | null) => void, marker?: number | null, cell = 0.625): RangeSpec {
  const sv: number[] = [], sw: number[] = [], wv: number[] = [], ww: number[] = [];
  for (const st of storeys) {
    for (const c of st.slab) if (!c.excluded && typeof c.util === "number") { sv.push(c.util); sw.push(cell * cell); }
    for (const w of st.walls) if (w.load_bearing && typeof w.util === "number") { wv.push(w.util); ww.push(Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])); }
  }
  const t = textsIn(T);
  return { domain: [0, 1.5], ramp: "util", ticks: UTIL_TICKS, marker, markerLabel: t.building, value, onChange,
    series: [{ label: t.slab, values: sv, weights: sw, look: "area" }, { label: t.wall, values: wv, weights: ww, look: "line" }] };
}


/** The scale's labels that fit: a strong one (the limit) first, then the others in order; a label that would touch one
 *  already placed is left out (the studio: "100" at the end and "90 limit" read as "190 limit"). Widths are estimated
 *  for the 10.5 px mono of .st-range-tick. */
export function tickLabels(tk: NonNullable<RangeSpec["ticks"]>, X: (v: number) => number, W: number, format?: (v: number) => string): { x: number; anchor: "start" | "middle" | "end"; text: string; strong: boolean }[] {
  const CH = 6.4, GAP = 6;
  const all = tk.map((t, i) => {
    const x = X(t.v), text = t.label ?? (format ? format(t.v) : pct(t.v)), w = text.length * CH;
    const anchor: "start" | "middle" | "end" = x <= 0.5 ? "start" : x >= W - 0.5 ? "end" : "middle";
    const a = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
    return { i, x, anchor, text, strong: !!t.strong, a, b: a + w };
  });
  const kept: typeof all = [];
  for (const t of [...all.filter((t) => t.strong), ...all.filter((t) => !t.strong)])
    if (!kept.some((k) => t.a < k.b + GAP && k.a < t.b + GAP)) kept.push(t);
  return kept.sort((p, q) => p.i - q.i).map(({ x, anchor, text, strong }) => ({ x, anchor, text, strong }));
}
