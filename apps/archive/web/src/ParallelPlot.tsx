// The archive's axes on the shared parallel coordinate plot (ui ParallelPlot), the visitor
// choosing them on the plot itself, with drag to reorder.
import { ParallelPlot as Plot, TYPE_COLOUR, inRanges, rampColour } from "@spatialtimber/ui";
import type { PlotAxis, PlotRanges, RangeSpec } from "@spatialtimber/ui";
import type { Row } from "./api";
import { TYPES } from "./api";

export type Ranges = PlotRanges;
export type Measure = "furn" | "eff" | "day" | "win" | "walk" | "kitchen" | "wet" | "shafts";

const pct = (v: number) => `${Math.round(v * 100)} %`;
/** Every axis the plot can show. Counts where fewer is better run downwards (lo above hi), so up is always better. */
export const AXES: PlotAxis[] = [
  { id: "type", label: "Type", unit: "apartment", categories: [...TYPES].reverse().map((t) => ({ id: t, colour: TYPE_COLOUR[t] })) },
  { id: "area", label: "Area", unit: "m²", lo: 25, hi: 150, fmt: (v) => `${Math.round(v)}` },
  { id: "rooms", label: "Rooms", unit: "count", lo: 3, hi: 9, fmt: (v) => `${Math.round(v)}` },
  { id: "furn", label: "Furniture", unit: "score", lo: 90, hi: 100, fmt: (v) => `${+v.toFixed(1)}` },
  { id: "eff", label: "Efficiency", unit: "rooms, not hall", lo: 0.7, hi: 1, fmt: pct },
  { id: "win", label: "Windows", unit: "per 10 m²", lo: 0, hi: 1.2, fmt: (v) => `${+v.toFixed(2)}` },
  { id: "day", label: "Daylight", unit: "daylit floor", lo: 0.3, hi: 1, fmt: pct },
  { id: "walk", label: "Walk-through", unit: "rooms, fewer up", lo: 7, hi: 0, fmt: (v) => `${Math.round(v)}` },
  { id: "kitchen", label: "Kitchen", unit: "open or separate", categories: [{ id: "open", colour: rampColour(0.85) }, { id: "separate", colour: rampColour(0.25) }] },
  { id: "wet", label: "Wet on facade", unit: "share", lo: 0, hi: 1, fmt: pct },
  { id: "shafts", label: "Shafts", unit: "fewer up", lo: 4, hi: 1, fmt: (v) => `${Math.round(v)}` },
];
/** The axes the plot opens with. */
export const DEFAULT_AXES = ["type", "area", "rooms", "furn", "eff", "win", "day"];
const BY = new Map(AXES.map((a) => [a.id, a]));

export const value = (r: Row, id: string): number | string | null => (id === "type" ? r.type : ((r[id as keyof Row] as number | string | null) ?? null));
/** In every range set; a range on an axis that is not on the plot does not count. */
export const inRange = (r: Row, ranges: Ranges, axes: string[] = AXES.map((a) => a.id)) => inRanges(r, axes.map((id) => BY.get(id)!).filter(Boolean), value, ranges);

/** Where a row stands on the chosen measure's ramp, 0 (low) to 1 (high, the better end). */
const clamp = (v: number) => Math.max(0, Math.min(1, v));
export const LINE: Record<Measure, (r: Row) => number | null> = {
  furn: (r) => (r.furn === null ? null : clamp((r.furn - 90) / 10)),
  eff: (r) => (r.eff === null ? null : clamp((r.eff - 0.7) / 0.3)),
  day: (r) => (r.day === null ? null : clamp((r.day - 0.3) / 0.7)),
  win: (r) => clamp(r.win / 1.2),
  walk: (r) => (r.walk === null ? null : clamp(1 - r.walk / 7)),
  kitchen: (r) => (r.kitchen === null ? null : r.kitchen === "open" ? 0.85 : 0.25),
  wet: (r) => r.wet,
  shafts: (r) => (r.shafts === null ? null : clamp((4 - r.shafts) / 3)),
};

/** Without a measure the lines in range stay in the highlight (the picked one white). */
const CLAY = () => 1;

/** The plot with its axes chosen on the plot itself (ui ParallelPlot `onAxes`, design system f812e3c): × on a head
 *  removes the axis (and lets its range go), its grip drags it elsewhere, the + slot adds one of the others. */
export function ParallelPlot({ rows, ranges, onRanges, picked, onPick, measure, axes, onAxes, height = 300 }: {
  rows: Row[]; ranges: Ranges; onRanges: (r: Ranges) => void; picked: Row | null; onPick: (r: Row) => void; measure: Measure | null;
  axes: string[]; onAxes: (ids: string[]) => void; height?: number;
}) {
  const shown = axes.map((id) => BY.get(id)!).filter(Boolean);
  return <Plot rows={rows} axes={shown} spare={AXES.filter((a) => !axes.includes(a.id))} onAxes={onAxes} value={value} ranges={ranges} onRanges={onRanges}
    colour={measure ? LINE[measure] : CLAY} picked={picked} onPick={onPick} height={height} accent={measure ?? undefined}
    label={`Parallel coordinates of ${rows.length.toLocaleString("en")} interiors`} />;
}

/** A measure card's range (ui RangeBar, the template of 6596e05): its ramp spans the plot axis, the histogram is the
 *  interiors of the picked one's type, the triangle the picked one. The range is the plot's own range on that axis, so
 *  the plot and the grid of plans step back together; picking a range on a measure not on the plot adds its axis. */
export function measureRange(id: string, row: Row, rows: Row[], ranges: Ranges, onRanges: (r: Ranges) => void, axes: string[], onAxes: (ids: string[]) => void): RangeSpec | undefined {
  const a = BY.get(id);
  if (!a || a.categories || a.lo === undefined || a.hi === undefined) return undefined;
  // the axis's own direction: fewer-is-better runs reversed (ui 328cceb), better at the clay end, as on the plot
  const d0 = a.lo, d1 = a.hi, top = Math.max(d0, d1);
  const num = (r: Row) => { const v = value(r, id); return typeof v === "number" ? v : null; };
  const same = rows.filter((r) => r.type === row.type).map(num).filter((v): v is number => v !== null);
  const g = ranges[id] as [number, number] | undefined;
  const whole = Number.isInteger(d0) && Number.isInteger(d1) && Math.abs(d1 - d0) <= 12;
  return {
    domain: [d0, d1],
    ticks: [d0, whole ? Math.round((d0 + d1) / 2) : (d0 + d1) / 2, d1].map((v) => ({ v, label: a.fmt!(v) })),
    marker: num(row), markerLabel: "this interior",
    series: [{ label: `all ${row.type}`, values: same }],
    bins: whole ? Math.abs(d1 - d0) + 1 : 30,
    value: g ? [g[0], g[1] >= top ? Infinity : g[1]] : null,
    onChange: (r) => {
      onRanges({ ...ranges, [id]: r ? [r[0], Math.min(r[1], top)] : undefined });
      if (r && !axes.includes(id)) onAxes([...axes, id]);
    },
    format: (v) => a.fmt!(Math.min(v, top)),
  };
}
