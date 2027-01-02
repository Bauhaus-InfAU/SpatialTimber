// Exploring a pool of designs: the parallel coordinate plot, the canvas pills of a result viewer (pager, zoom, ramp legend), option cards
// with a switch, shape tiles for presets, the large count of a search, the legend of outline kinds. Colours and type
// only from tokens (var(--st-*)), the measure ramp and the apartment types' colours.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { MEASURE_RAMP, rampColour } from "./plan";
import { num as fnum, texts, useTexts } from "./lang";

const T = texts({
  plot: [(n: number, k: number) => `Parallel coordinates of ${n}, ${k} in range`, (n: number, k: number) => `Parallele Koordinaten von ${n}, davon ${k} im Bereich`],
  remove: [(a: string) => `Remove ${a}`, (a: string) => `${a} entfernen`],
  add: ["Add a measure", "Kennwert hinzufügen"], allOn: ["All measures are on the plot", "Alle Kennwerte sind im Diagramm"],
  of: [(i: number, n: number) => `${i} of ${n}`, (i: number, n: number) => `${i} von ${n}`],
  prev: ["Previous", "Zurück"], next: ["Next", "Weiter"], zoomOut: ["Zoom out", "Verkleinern"], zoomIn: ["Zoom in", "Vergrößern"], fit: ["Fit", "Einpassen"],
  scale: [(m: string) => `Scale: the bar is ${m} m`, (m: string) => `Maßstab: der Balken ist ${m} m`],
  north: [(d: number) => `North, ${d} degrees clockwise from up`, (d: number) => `Norden, ${d} Grad im Uhrzeigersinn von oben`],
  facade: ["facade", "Außenwand"], party: ["party or core wall", "Wohnungstrenn- oder Kernwand"], core: ["core", "Kern"], corridor: ["corridor", "Flur"],
  entrance: ["entrance zone", "Eingangszone"], inner: ["inner wall", "Innenwand"],
});
import { Icon } from "./brand";
import { ContextMenu } from "./menu";
import type { IconName } from "./brand";
import type { Pt } from "./planGeom";

// ---------- the parallel coordinate plot ----------

/** One axis: numeric from `lo` to `hi` (bottom to top), or categorical with `categories` (top to bottom, each a block in
 *  its colour). `fmt` formats a value for ticks, handles and badges. */
export type PlotAxis = { id: string; label: string; unit?: string; lo?: number; hi?: number; fmt?: (v: number) => string; categories?: { id: string; label?: string; colour: string }[] };
/** Ranges set by the visitor: [lo, hi] on a numeric axis, the chosen category ids on a categorical one. */
export type PlotRanges = Record<string, [number, number] | string[] | undefined>;
/** A row's value on an axis: a number, a category id, or null (no value: the line skips that axis). */
export type PlotValue<R> = (row: R, axis: string) => number | string | null;

/** Whether a row lies in every range set. */
export function inRanges<R>(row: R, axes: PlotAxis[], value: PlotValue<R>, ranges: PlotRanges): boolean {
  for (const a of axes) {
    const g = ranges[a.id]; if (!g) continue;
    const v = value(row, a.id);
    if (a.categories) { if ((g as string[]).length && !(g as string[]).includes(String(v))) return false; continue; }
    if (v === null || typeof v !== "number" || v < (g as [number, number])[0] || v > (g as [number, number])[1]) return false;
  }
  return true;
}

const TOP = 62, BOT = 30, PADX = 64;

/** The parallel coordinate plot (archive round 2): each axis a rail with its name and unit above, its range's ends as
 *  ticks and a histogram of the pool beside it; a categorical axis as colour blocks with counts. Every row is a smooth
 *  line: out of range faint, in range on the measure ramp by `colour` (0 to 1). Drag along a rail to set a range (its
 *  handles show the values), drag a handle to move one end, click a rail to clear it, click a block to toggle a
 *  category; click a line to pick it: the picked row is drawn bright with a value pill on every axis. The width follows
 *  the container unless `width` is given (boards, static renders). Text in true pixels (classes st-pcp-*). */
/** An axis title's size so it fits `room` px: its own size, smaller down to `min`, and below that pressed to the room
 *  (a title never runs into its neighbour's, 2026-12-18). */
function fitAxisText(s: string, size: number, min: number, room: number): { style?: { fontSize: number }; textLength?: number; lengthAdjust?: "spacingAndGlyphs" } {
  const w = (f: number) => s.length * 0.58 * f;
  if (!(room < Infinity) || w(size) <= room) return {};
  const f = Math.max(min, room / (s.length * 0.58));
  return w(f) <= room ? { style: { fontSize: f } } : { style: { fontSize: min }, textLength: Math.max(10, room), lengthAdjust: "spacingAndGlyphs" };
}

export function ParallelPlot<R>({ rows, axes, value, ranges, onRanges, colour, picked, onPick, height = 300, width, smooth = true, label, accent, bins = 24, spare, onAxes, active }: {
  rows: R[]; axes: PlotAxis[]; value: PlotValue<R>; ranges: PlotRanges; onRanges?: (r: PlotRanges) => void; colour?: (row: R) => number | null;
  picked?: R | null; onPick?: (row: R) => void; height?: number; width?: number; smooth?: boolean; label?: string; accent?: string; bins?: number;
  spare?: PlotAxis[]; onAxes?: (ids: string[]) => void; active?: string;
}) {
  const t = useTexts(T);
  // `onAxes` (the plot's measures chosen on the plot itself, dragged to
  // rearrange): pointing at an axis head shows × (remove) and a grip (drag the axis elsewhere); a dashed + slot at the
  // right end adds one of `spare` (while an axis is dragged a dashed ghost line marks its drop slot), the measures not on the plot. A range on a removed axis is let go. On touch a tap on
  // a head shows its × and grip; the + slot is always there. `active`: the axis whose head shows them at first.
  // `accent`: the axis of the measure shown on the plans, its rail in the highlight. Without `colour` the lines in range
  // are a neutral ink (no measure chosen). `bins`: the histograms' bars.
  const host = useRef<HTMLDivElement>(null);
  const [mw, setW] = useState(width ?? 900);
  useLayoutEffect(() => {
    if (width !== undefined) return;
    const el = host.current; if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, [width]);
  const w = width ?? mw, H = height, y0 = TOP, y1 = H - BOT;
  const ADD = onAxes ? 36 : 0, ADDX = w - 18, ADDY = 18;   // the add button: a small + after the last axis head
  const xs = axes.map((_, i) => PADX + (i * (w - 2 * PADX - ADD)) / Math.max(1, axes.length - 1));
  const [head, setHead] = useState<number | null>(() => { const i = axes.findIndex((a) => a.id === active); return i < 0 ? null : i; });
  const [axDrag, setAxDragS] = useState<{ i: number; x: number } | null>(null);
  const axRef = useRef<{ i: number; x: number } | null>(null);   // the latest, for a drag faster than a render (a flick)
  const setAxDrag = (v: { i: number; x: number } | null) => { axRef.current = v; setAxDragS(v); };
  const [adding, setAdding] = useState<{ x: number; y: number } | null>(null);
  const slotOf = (x: number) => xs.reduce((b, xx, j) => (Math.abs(xx - x) < Math.abs(xs[b] - x) ? j : b), 0);
  const headAt = (x: number, y: number): number | null => { if (!onAxes || y > TOP - 14) return null; for (let i = 0; i < axes.length; i++) if (Math.abs(x - xs[i]) < 54) return i; return null; };
  const xOf = (i: number) => (axDrag && axDrag.i === i ? axDrag.x : xs[i]);
  const removeAxis = (i: number) => {
    const id = axes[i].id; onAxes?.(axes.filter((a) => a.id !== id).map((a) => a.id));
    if (ranges[id] && onRanges) { const next = { ...ranges }; delete next[id]; onRanges(next); }
    setHead(null);
  };
  const num = (a: PlotAxis, v: number | string | null): number | null => {
    if (v === null) return null;
    if (a.categories) { const k = a.categories.findIndex((c) => c.id === String(v)); return k < 0 ? null : k; }
    return typeof v === "number" ? Math.min(a.hi ?? 1, Math.max(a.lo ?? 0, v)) : null;
  };
  const ypos = (a: PlotAxis, v: number) => (a.categories ? y0 + ((v + 0.5) / a.categories.length) * (y1 - y0) : y1 - ((v - (a.lo ?? 0)) / ((a.hi ?? 1) - (a.lo ?? 0))) * (y1 - y0));
  const toVal = (a: PlotAxis, y: number) => (a.lo ?? 0) + ((y1 - Math.min(y1, Math.max(y0, y))) / (y1 - y0)) * ((a.hi ?? 1) - (a.lo ?? 0));
  const fmt = (a: PlotAxis, v: number) => (a.fmt ? a.fmt(v) : fnum(+v.toFixed(2), (String(+v.toFixed(2)).split(".")[1] ?? "").length));
  const pts = (r: R): (Pt | null)[] => axes.map((a, i) => { const v = num(a, value(r, a.id)); return v === null ? null : [xs[i], ypos(a, v)] as Pt; });
  const lineOf = (p: (Pt | null)[]) => {
    let d = "", prev: Pt | null = null;
    for (const q of p) {
      if (!q) { prev = null; continue; }
      if (!prev) d += `M${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
      else if (smooth) { const m = (q[0] - prev[0]) / 2; d += `C${(prev[0] + m).toFixed(1)} ${prev[1].toFixed(1)} ${(q[0] - m).toFixed(1)} ${q[1].toFixed(1)} ${q[0].toFixed(1)} ${q[1].toFixed(1)}`; }
      else d += `L${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
      prev = q;
    }
    return d;
  };
  const paths = useMemo(() => {
    const dim: string[] = [], plain: string[] = [], by: string[][] = MEASURE_RAMP.map(() => []);
    let n = 0;
    for (const r of rows) {
      const d = lineOf(pts(r));
      if (inRanges(r, axes, value, ranges)) { n++; if (!colour) { plain.push(d); continue; } const c = colour(r) ?? 1; by[Math.min(by.length - 1, Math.max(0, Math.floor(c * by.length)))].push(d); }
      else dim.push(d);
    }
    return { dim: dim.join(""), plain: plain.join(""), by: by.map((b) => b.join("")), n };
  }, [rows, axes, ranges, w, H, smooth, colour]); // eslint-disable-line react-hooks/exhaustive-deps
  const hist = useMemo(() => axes.map((a) => {
    const nb = a.categories ? a.categories.length : bins, c = new Array(nb).fill(0) as number[];
    for (const r of rows) { const v = num(a, value(r, a.id)); if (v === null) continue; const b = a.categories ? v : Math.min(nb - 1, Math.floor(((v - (a.lo ?? 0)) / ((a.hi ?? 1) - (a.lo ?? 0))) * nb)); c[b]++; }
    return c;
  }), [rows, axes, bins]); // eslint-disable-line react-hooks/exhaustive-deps

  // What lies under the pointer (grab the handle of an existing range, or drag to define a new
  // one): a range's end (its handle or its value beside it, within 12 px), the range's bar (drag to move it whole), a
  // rail (drag for a new range), a category block. The cursor says which.
  type Hit = { i: number; kind: "lo" | "hi" | "bar" | "rail" | "block" };
  const hitAt = (x: number, y: number): Hit | null => {
    if (!onRanges) return null;
    for (let i = 0; i < axes.length; i++) {
      const a = axes[i], ax = xs[i], g = ranges[a.id];
      if (a.categories) { if (Math.abs(x - ax) < 24 && y >= y0 - 4 && y <= y1 + 4) return { i, kind: "block" }; continue; }
      if (g && x > ax - 64 && x < ax + 16) {
        const [lo, hi] = g as [number, number], yh = ypos(a, hi), yl = ypos(a, lo);
        if (Math.abs(y - yh) < 12 && Math.abs(y - yh) <= Math.abs(y - yl)) return { i, kind: "hi" };
        if (Math.abs(y - yl) < 12) return { i, kind: "lo" };
        if (Math.abs(x - ax) < 16 && y > yh && y < yl) return { i, kind: "bar" };
      }
      if (Math.abs(x - ax) < 16 && y >= y0 - 6 && y <= y1 + 6) return { i, kind: "rail" };
    }
    return null;
  };
  const [hover, setHover] = useState<Hit | null>(null);
  const drag = useRef<{ axis: PlotAxis; start: number; end?: "lo" | "hi"; move?: { from: number; g: [number, number] }; moved?: boolean } | null>(null);
  const CURSOR: Record<Hit["kind"], string> = { lo: "ns-resize", hi: "ns-resize", bar: "grab", rail: "crosshair", block: "pointer" };
  const local = (e: ReactPointerEvent<SVGSVGElement>): Pt => { const b = e.currentTarget.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const pickAt = (x: number, y: number) => {
    if (!onPick) return;
    let best: R | null = null, bd = 9;
    for (const r of rows) {
      if (!inRanges(r, axes, value, ranges)) continue;
      const p = pts(r);
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i], b = p[i + 1]; if (!a || !b || x < a[0] || x > b[0]) continue;
        const t = (x - a[0]) / (b[0] - a[0]), s = smooth ? t * t * (3 - 2 * t) : t, d = Math.abs(a[1] + (b[1] - a[1]) * s - y);
        if (d < bd) { bd = d; best = r; }
      }
    }
    if (best !== null) onPick(best);
  };
  const pp = picked ? pts(picked) : null;
  const set = (next: PlotRanges) => onRanges?.(next);
  return (
    <div ref={host} className="st-pcp">
      <svg width={w} height={H} role="img" aria-label={label ?? t.plot(rows.length, paths.n)}
        style={{ cursor: axDrag || drag.current?.move ? "grabbing" : head !== null ? "grab" : hover ? CURSOR[hover.kind] : onPick ? "pointer" : "default" }}
        onPointerLeave={() => { if (!drag.current) setHover(null); if (!axDrag) setHead(null); }}
        onPointerDown={(e) => {
          const [x, y] = local(e), h = hitAt(x, y);
          if (onAxes) {
            const hi = headAt(x, y);
            if (hi !== null) {
              if (Math.hypot(x - (xs[hi] + 47), y - 9) < 10) { removeAxis(hi); return; }
              e.currentTarget.setPointerCapture(e.pointerId);
              setHead(hi); setAxDrag({ i: hi, x: xs[hi] }); return;
            }
            if (Math.hypot(x - ADDX, y - ADDY) < 13) { setAdding({ x: ADDX - 8, y: ADDY + 12 }); return; }
          }
          if (!h) { pickAt(x, y); return; }
          const i = h.i, a = axes[i];
          e.currentTarget.setPointerCapture(e.pointerId);
          if (a.categories) {
            const c = a.categories[Math.min(a.categories.length - 1, Math.max(0, Math.floor(((y - y0) / (y1 - y0)) * a.categories.length)))].id;
            const cur = (ranges[a.id] as string[] | undefined) ?? [], next = cur.includes(c) ? cur.filter((x2) => x2 !== c) : [...cur, c];
            set({ ...ranges, [a.id]: next.length ? next : undefined });
            return;
          }
          const g = ranges[a.id] as [number, number] | undefined;
          if (g && h.kind === "hi") { drag.current = { axis: a, start: g[0], end: "hi" }; return; }
          if (g && h.kind === "lo") { drag.current = { axis: a, start: g[1], end: "lo" }; return; }
          if (g && h.kind === "bar") { drag.current = { axis: a, start: toVal(a, y), move: { from: toVal(a, y), g } }; setHover(h); return; }
          drag.current = { axis: a, start: toVal(a, y) };
        }}
        onPointerMove={(e) => {
          const [x, y] = local(e), d = drag.current;
          if (axRef.current) { setAxDrag({ i: axRef.current.i, x: Math.max(xs[0] - 20, Math.min(xs[xs.length - 1] + 20, x)) }); return; }
          if (onAxes && !d) { const hi = headAt(x, y); if (hi !== head) setHead(hi); }
          if (!d) { const h = hitAt(x, y); if (h?.i !== hover?.i || h?.kind !== hover?.kind) setHover(h); return; }
          const v = toVal(d.axis, y), alo = d.axis.lo ?? 0, ahi = d.axis.hi ?? 1, span = ahi - alo;
          if (d.move) {
            // the whole range moves, its span kept, clamped to the axis
            const w0 = d.move.g[1] - d.move.g[0], dv = v - d.move.from;
            if (!d.moved && Math.abs(dv) < span * 0.01) return;
            d.moved = true;
            const lo = Math.min(ahi - w0, Math.max(alo, d.move.g[0] + dv));
            set({ ...ranges, [d.axis.id]: [lo, lo + w0] });
            return;
          }
          const lo = Math.min(d.start, v), hi = Math.max(d.start, v);
          if (hi - lo < span * 0.01) return;
          d.moved = true;
          set({ ...ranges, [d.axis.id]: [lo, hi] });
        }}
        onPointerUp={() => {
          const ad = axRef.current;
          if (ad) {
            const to = slotOf(ad.x), ids = axes.map((a) => a.id), [m] = ids.splice(ad.i, 1);
            ids.splice(to, 0, m); setAxDrag(null);
            if (to !== ad.i) onAxes?.(ids);
            return;
          }
          const d = drag.current; drag.current = null; if (!d) return;
          setHover(null);
          if (!d.end && !d.moved) { const next = { ...ranges }; delete next[d.axis.id]; set(next); } // a click on a rail or inside a range clears it
        }}>
        <path className="st-pcp-dim" d={paths.dim} />
        {paths.plain ? <path className="st-pcp-line st-pcp-line--plain" d={paths.plain} /> : null}
        {paths.by.map((d, i) => (d ? <path key={i} className="st-pcp-line" d={d} stroke={rampColour((i + 0.5) / paths.by.length)} /> : null))}
        {axes.map((a, i) => {
          const room = (xs.length > 1 ? Math.abs(xs[1] - xs[0]) : Infinity) - 10; // an axis's title keeps clear of its neighbours'
          const x = xs[i], c = hist[i], mx = Math.max(...c, 1), g = ranges[a.id];
          const near = (y: number) => !a.categories && !!g && (Math.abs(y - ypos(a, (g as [number, number])[0])) < 12 || Math.abs(y - ypos(a, (g as [number, number])[1])) < 12); // a tick under a range value is left out
          return (
            <g key={a.id} transform={axDrag?.i === i ? `translate(${xOf(i) - x} 0)` : undefined} className={axDrag?.i === i ? "st-pcp-moving" : undefined}>
              {onAxes && (head === i || axDrag?.i === i) ? <g className="st-pcp-headctl">
                <rect className="st-pcp-headbox" x={x - 54} y={2} width={108} height={TOP - 18} rx={8} />
                {[0, 1, 2].map((q) => [0, 1].map((p) => <circle key={`${q}${p}`} className="st-pcp-grip" cx={x - 46 + p * 4} cy={18 + q * 4} r={1.2} />))}
                <g className="st-pcp-x" role="button" aria-label={t.remove(a.label)}><circle cx={x + 47} cy={9} r={8} /><path d={`M${x + 44} 6L${x + 50} 12M${x + 50} 6L${x + 44} 12`} /></g>
              </g> : null}
              <text x={x} y={22} textAnchor="middle" className="st-pcp-name" {...fitAxisText(a.label, 14, 10, room)}>{a.label}</text>
              {a.unit ? <text x={x} y={39} textAnchor="middle" className="st-pcp-unit" {...fitAxisText(a.unit, 11, 9, room)}>{a.unit}</text> : null}
              {a.categories ? a.categories.map((cat, k) => {
                const yy = y0 + (k / a.categories!.length) * (y1 - y0), hh = (y1 - y0) / a.categories!.length - 4, on = !(g as string[] | undefined)?.length || (g as string[]).includes(cat.id);
                return (
                  <g key={cat.id}>
                    <rect x={x - 22} y={yy + 2} width={14} height={hh} rx={3} fill={cat.colour} fillOpacity={on ? 0.9 : 0.25} />
                    <line x1={x} x2={x} y1={yy + 2} y2={yy + 2 + hh} className="st-pcp-rail" />
                    <text x={x + 8} y={yy + 2 + hh / 2} dominantBaseline="middle" className="st-pcp-tick st-pcp-cat">{cat.label ?? cat.id}</text>
                  </g>
                );
              }) : <>
                {c.map((n, k) => { const hb = (y1 - y0) / c.length; return <rect key={k} className="st-pcp-hist" x={x - 6 - (n / mx) * 30} y={y1 - (k + 1) * hb + 1} width={(n / mx) * 30} height={hb - 2} rx={1} />; })}
                <line x1={x} x2={x} y1={y0} y2={y1} className="st-pcp-rail" data-accent={accent === a.id ? "" : undefined} />
                {[y0, (y0 + y1) / 2, y1].map((ty, q) => <line key={q} className="st-pcp-mark" x1={x - 6} x2={x - 3} y1={ty} y2={ty} />)}
                {near(y0) ? null : <text x={x - 9} y={y0 + 4} textAnchor="end" className="st-pcp-tick">{fmt(a, a.hi ?? 1)}</text>}
                {near((y0 + y1) / 2) ? null : <text x={x - 9} y={(y0 + y1) / 2 + 4} textAnchor="end" className="st-pcp-tick">{fmt(a, ((a.hi ?? 1) + (a.lo ?? 0)) / 2)}</text>}
                {near(y1) ? null : <text x={x - 9} y={y1 + 4} textAnchor="end" className="st-pcp-tick">{fmt(a, a.lo ?? 0)}</text>}
                {g ? (() => { const [lo, hi] = g as [number, number], yh = ypos(a, hi), yl = ypos(a, lo); return <>
                  <rect className="st-pcp-range" x={x - 5} y={yh} width={10} height={Math.max(2, yl - yh)} rx={5} />
                  <rect className="st-pcp-handle" data-hover={hover?.i === i && (hover.kind === "hi" || hover.kind === "bar") ? "" : undefined} x={x - 9} y={yh - 3} width={18} height={6} rx={3} />
                  <rect className="st-pcp-handle" data-hover={hover?.i === i && (hover.kind === "lo" || hover.kind === "bar") ? "" : undefined} x={x - 9} y={yl - 3} width={18} height={6} rx={3} />
                  <text x={x - 14} y={yh + 4} textAnchor="end" className="st-pcp-val">{fmt(a, hi)}</text>
                  <text x={x - 14} y={yl + 4} textAnchor="end" className="st-pcp-val">{fmt(a, lo)}</text>
                </>; })() : null}
              </>}
            </g>
          );
        })}
        {picked && pp ? <>
          <path className="st-pcp-picked-halo" d={lineOf(pp)} />
          <path className="st-pcp-picked" d={lineOf(pp)} />
          {axes.map((a, i) => {
            const p = pp[i], v = value(picked, a.id); if (!p || v === null) return null;
            const t = a.categories ? (a.categories.find((c) => c.id === String(v))?.label ?? String(v)) : fmt(a, v as number), bw = Math.max(30, 8 + t.length * 7.2);
            return <g key={i}><rect className="st-pcp-pill" x={p[0] + 8} y={p[1] - 9} width={bw} height={18} rx={9} /><text x={p[0] + 8 + bw / 2} y={p[1] + 4} textAnchor="middle" className="st-pcp-badge">{t}</text></g>;
          })}
        </> : null}
        {axDrag ? <line className="st-pcp-ghost" x1={xs[slotOf(axDrag.x)]} x2={xs[slotOf(axDrag.x)]} y1={4} y2={y1 + 6} /> : null}
        {onAxes ? <g className="st-pcp-add" data-open={adding ? "" : undefined}>
          <title>{t.add}</title>
          <circle className="st-pcp-plus" cx={ADDX} cy={ADDY} r={8} />
          <path className="st-pcp-plus-x" d={`M${ADDX - 4} ${ADDY}H${ADDX + 4}M${ADDX} ${ADDY - 4}V${ADDY + 4}`} />
        </g> : null}
      </svg>
      {adding && onAxes ? <ContextMenu x={adding.x} y={adding.y} title={t.add} look="list"
        entries={(spare ?? []).length ? (spare ?? []).map((a) => ({ id: a.id, label: a.unit ? `${a.label} · ${a.unit}` : a.label })) : [{ id: "-none", label: t.allOn, disabled: true }]}
        onPick={(id) => { setAdding(null); onAxes([...axes.map((a) => a.id), id]); }} onClose={() => setAdding(null)} /> : null}
    </div>
  );
}

// ---------- canvas pills of a result viewer ----------

/** The pager over a result shown on the canvas: its name, "n of N", previous and next. */
export function PlanPager({ title, index, count, onPrev, onNext }: { title: ReactNode; index: number; count: number; onPrev?: () => void; onNext?: () => void }) {
  const t = useTexts(T);
  return (
    <span className="st-pager">
      <b>{title}</b>
      <span className="st-pager-n">{t.of(index + 1, count)}</span>
      <button type="button" aria-label={t.prev} onClick={onPrev} disabled={!onPrev || index <= 0}>‹</button>
      <button type="button" aria-label={t.next} onClick={onNext} disabled={!onNext || index >= count - 1}>›</button>
    </span>
  );
}

/** Zoom on the canvas: out, the level or percentage shown (a plan level's name, "100 %"), in, Fit. */
export function ZoomPill({ level, onOut, onIn, onFit }: { level: ReactNode; onOut?: () => void; onIn?: () => void; onFit?: () => void }) {
  const t = useTexts(T);
  return (
    <span className="st-zoom">
      <button type="button" aria-label={t.zoomOut} onClick={onOut}>−</button>
      <span className="st-zoom-level">{level}</span>
      <button type="button" aria-label={t.zoomIn} onClick={onIn}>+</button>
      <button type="button" className="st-zoom-fit" onClick={onFit}>{t.fit}</button>
    </span>
  );
}

/** The scale of a plan canvas: a bar of a round length (0.5, 1, 2, 5, 10, 20 or 50 m), the shortest
 *  that is at least `min` px at `pxPerM`, ticked at its ends and middle, its first half filled, the length in mono beside
 *  it; in a pill like ZoomPill, to sit left of it (wrap both in `st-zoomrow`). */
export function ScaleBar({ pxPerM, min = 48 }: { pxPerM: number; min?: number }) {
  const t = useTexts(T);
  const steps = [0.5, 1, 2, 5, 10, 20, 50];
  const L = steps.find((m) => m * pxPerM >= min) ?? steps[steps.length - 1];
  const w = Math.round(L * pxPerM);
  return (
    <span className="st-scale" role="img" aria-label={t.scale(fnum(L, L < 1 ? 1 : 0))}>
      <svg width={w + 2} height={10} aria-hidden="true">
        <path d={`M1 1V9H${w + 1}V1M${w / 2 + 1} 5V9`} />
        <rect x={1} y={6} width={w / 2} height={3} />
      </svg>
      <span>{fnum(L, L < 1 ? 1 : 0)} m</span>
    </span>
  );
}

/** Where north is on a plan or in a view (APP_RULES.md 16): a circle and one line from its centre to the rim, turned
 *  `deg` clockwise from up (the plan's up, or the camera's in 3D), no letter, no arrowhead (the project lead,
 *  2027-01-02). In a pill like ScaleBar, first in the zoom row. */
export function NorthMark({ deg, size = 18 }: { deg: number; size?: number }) {
  const t = useTexts(T);
  const d = Math.round((((deg % 360) + 360) % 360));
  return (
    <span className="st-north" role="img" aria-label={t.north(d)} title={t.north(d)}>
      <svg width={size} height={size} viewBox="-10 -10 20 20" aria-hidden="true">
        <circle r={9.25} />
        <path d="M0 0V-9.25" transform={`rotate(${deg})`} />
      </svg>
    </span>
  );
}

/** What the colours on the plan mean: a measure's name and the ramp between its two ends. */
export function RampLegend({ label, lo, hi, steps = MEASURE_RAMP.length, wide = false }: { label: ReactNode; lo: ReactNode; hi: ReactNode; steps?: number; wide?: boolean }) {
  // `wide`: across the foot of a canvas, the ramp stretching between its ends (archive round 2)
  return (
    <span className="st-ramp-legend" data-wide={wide ? "" : undefined}>
      <b>{label}</b>
      <span className="st-ramp-end">{lo}</span>
      <span className="st-ramp-bar">{Array.from({ length: steps }, (_, i) => <span key={i} style={{ background: rampColour((i + 0.5) / steps) }} />)}</span>
      <span className="st-ramp-end">{hi}</span>
    </span>
  );
}

/** The legend of the outline's wall kinds under a drawn outline: facade (thick), party or core wall, corridor (dashed),
 *  entrance zone (clay). `kinds` picks and orders them; `labels` renames any (the archive: "outer wall", "inner wall"). */
export type LegendKind = "facade" | "party" | "corridor" | "core" | "entrance" | "inner";
export function KindLegend({ kinds = ["facade", "party", "corridor", "entrance"], labels }: { kinds?: LegendKind[]; labels?: Partial<Record<LegendKind, ReactNode>> }) {
  const L: Record<LegendKind, string> = useTexts(T);
  return <span className="st-kind-legend">{kinds.map((k) => <span key={k}><i data-kind={k} />{labels?.[k] ?? L[k]}</span>)}</span>;
}

// ---------- panel pieces ----------

/** An option with a switch (archive "Look for"): an icon, a title and a line of text, a count, the switch. On, it takes
 *  the highlight's border and wash. */
export function OptionCard({ icon, title, text, count, checked, onChange }: { icon?: IconName | ReactNode; title: ReactNode; text?: ReactNode; count?: ReactNode; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="st-option" data-on={checked ? "" : undefined}>
      {icon ? <span className="st-option-icon">{typeof icon === "string" ? <Icon name={icon as IconName} /> : icon}</span> : null}
      <span className="st-option-body"><b>{title}</b>{text ? <span>{text}</span> : null}</span>
      {count !== undefined ? <span className="st-option-count">{count}</span> : null}
      <span className="st-toggle"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span className="track" /></span>
    </label>
  );
}

/** A preset shape to start from (archive "Start from a preset"): its outline as a small grey shape, its name and a line
 *  (size, area); the chosen one in the highlight. `shape` in any units, y down. */
export function ShapeTile({ shape, title, sub, selected, onClick }: { shape?: Pt[]; title: ReactNode; sub?: ReactNode; selected?: boolean; onClick?: () => void }) {
  let thumb: ReactNode = null;
  if (shape?.length) {
    const xs = shape.map((p) => p[0]), ys = shape.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, s = 38 / Math.max(w, h, 1e-6);
    thumb = <svg className="st-tile-shape" width={Math.round(w * s) + 2} height={Math.round(h * s) + 2} viewBox={`${x0 - 1 / s} ${y0 - 1 / s} ${w + 2 / s} ${h + 2 / s}`} aria-hidden="true"><path d={"M" + shape.map((p) => `${p[0]} ${p[1]}`).join("L") + "Z"} /></svg>;
  }
  return (
    <button type="button" className="st-tile" aria-pressed={!!selected} onClick={onClick}>
      <span className="st-tile-thumb">{thumb}</span>
      <b>{title}</b>
      {sub ? <span>{sub}</span> : null}
    </button>
  );
}

/** The large count at the head of a search's results: the total in display mono, its words, then its parts (a number
 *  and a word each; `accent` in the highlight), and a note on the right (how they are ranked). */
export function BigCount({ value, label, parts = [], note }: { value: ReactNode; label: ReactNode; parts?: { value: ReactNode; label: ReactNode; accent?: boolean }[]; note?: ReactNode }) {
  return (
    <div className="st-bigcount">
      <span className="st-bigcount-n">{value}</span>
      <span className="st-bigcount-label">{label}</span>
      {parts.map((p, i) => <span key={i} className="st-bigcount-part" data-accent={p.accent ? "" : undefined}><b>{p.value}</b><span>{p.label}</span></span>)}
      {note ? <span className="st-bigcount-note">{note}</span> : null}
    </div>
  );
}
