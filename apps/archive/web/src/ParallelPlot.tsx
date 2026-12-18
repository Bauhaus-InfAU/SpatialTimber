// The archive's axes on the shared parallel coordinate plot (ui ParallelPlot), the visitor
// choosing them on the plot itself, with drag to reorder.
import { ParallelPlot as Plot, TYPE_COLOUR, aptType, inRanges, num, pct, rampColour, textsIn, useLang, useTexts } from "@spatialtimber/ui";
import type { Lang, PlotAxis, PlotRanges, RangeSpec } from "@spatialtimber/ui";
import { useMemo } from "react";
import { T, count } from "./texts";
import type { Row } from "./api";
import { TYPES } from "./api";

export type Ranges = PlotRanges;
export type Measure = "furn" | "eff" | "day" | "win" | "walk" | "kitchen" | "wet" | "shafts";

/** Every axis the plot can show, in language `l`. Counts where fewer is better run downwards (lo above hi), so up is
 *  always better. */
export function axesIn(l: Lang): PlotAxis[] {
  const t = textsIn(T, l), n = (v: number, d = 0) => num(v, d, l), p = (v: number) => pct(v, 0, l);
  return [
    { id: "type", label: t.axType, unit: t.axTypeU, categories: [...TYPES].reverse().map((ty) => ({ id: ty, label: aptType(ty, l), colour: TYPE_COLOUR[ty] })) },
    { id: "area", label: t.axArea, unit: "m²", lo: 25, hi: 150, fmt: (v) => n(Math.round(v)) },
    { id: "rooms", label: t.axRooms, unit: t.axRoomsU, lo: 3, hi: 9, fmt: (v) => n(Math.round(v)) },
    { id: "furn", label: t.axFurn, unit: t.axFurnU, lo: 90, hi: 100, fmt: (v) => n(v, Number.isInteger(+v.toFixed(1)) ? 0 : 1) },
    { id: "eff", label: t.axEff, unit: t.axEffU, lo: 0.7, hi: 1, fmt: p },
    { id: "win", label: t.axWin, unit: t.axWinU, lo: 0, hi: 1.2, fmt: (v) => n(v, (String(+v.toFixed(2)).split(".")[1] ?? "").length) },
    { id: "day", label: t.axDay, unit: t.axDayU, lo: 0.3, hi: 1, fmt: p },
    { id: "walk", label: t.axWalk, unit: t.axWalkU, lo: 7, hi: 0, fmt: (v) => n(Math.round(v)) },
    { id: "kitchen", label: t.axKitchen, unit: t.axKitchenU, categories: [{ id: "open", label: t.kOpen, colour: rampColour(0.85) }, { id: "separate", label: t.kSeparate, colour: rampColour(0.25) }] },
    { id: "wet", label: t.axWet, unit: t.axWetU, lo: 0, hi: 1, fmt: p },
    { id: "shafts", label: t.axShafts, unit: t.axShaftsU, lo: 4, hi: 1, fmt: (v) => n(Math.round(v)) },
  ];
}
export const AXES = axesIn("en");
/** The axes the plot opens with. */
export const DEFAULT_AXES = ["type", "area", "rooms", "furn", "eff", "win", "day"];
/** The axes the plot opens with when it is `w` px wide: ui keeps 64 px each side and 36 for the + (explore.tsx), and a
 *  head (title and unit, either language) needs about 80 px between axes, so a narrow plot opens with fewer: daylight
 *  goes first, then rooms (no starting case sets a range on either, so the interiors in range stay the same). The
 *  visitor still adds them with the +. */
export function defaultAxes(w: number): string[] {
  const n = w > 0 ? Math.max(5, Math.min(DEFAULT_AXES.length, 1 + Math.floor((w - 164) / 80))) : DEFAULT_AXES.length;
  const drop = ["day", "rooms"].slice(0, DEFAULT_AXES.length - n);
  return DEFAULT_AXES.filter((id) => !drop.includes(id));
}
const byIn = (l: Lang) => new Map(axesIn(l).map((a) => [a.id, a]));
const BY = byIn("en");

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
  const lang = useLang(), t = useTexts(T);
  const all = useMemo(() => axesIn(lang), [lang]), by = useMemo(() => new Map(all.map((a) => [a.id, a])), [all]);
  const shown = axes.map((id) => by.get(id)!).filter(Boolean);
  return <Plot rows={rows} axes={shown} spare={all.filter((a) => !axes.includes(a.id))} onAxes={onAxes} value={value} ranges={ranges} onRanges={onRanges}
    colour={measure ? LINE[measure] : CLAY} picked={picked} onPick={onPick} height={height} accent={measure ?? undefined}
    label={t.plotLabel(count(rows.length, lang))} />;
}

/** A measure card's range (ui RangeBar, the template of 6596e05): its ramp spans the plot axis, the histogram is the
 *  interiors of the picked one's type, the triangle the picked one. The range is the plot's own range on that axis, so
 *  the plot and the grid of plans step back together; picking a range on a measure not on the plot adds its axis. */
export function measureRange(id: string, row: Row, rows: Row[], ranges: Ranges, onRanges: (r: Ranges) => void, axes: string[], onAxes: (ids: string[]) => void, l: Lang = "en"): RangeSpec | undefined {
  const a = byIn(l).get(id), t = textsIn(T, l);
  if (!a || a.categories || a.lo === undefined || a.hi === undefined) return undefined;
  // the axis's own direction: fewer-is-better runs reversed (ui 328cceb), better at the clay end, as on the plot
  const d0 = a.lo, d1 = a.hi, top = Math.max(d0, d1);
  const val = (r: Row) => { const v = value(r, id); return typeof v === "number" ? v : null; };
  const same = rows.filter((r) => r.type === row.type).map(val).filter((v): v is number => v !== null);
  const g = ranges[id] as [number, number] | undefined;
  const whole = Number.isInteger(d0) && Number.isInteger(d1) && Math.abs(d1 - d0) <= 12;
  return {
    domain: [d0, d1],
    ticks: [d0, whole ? Math.round((d0 + d1) / 2) : (d0 + d1) / 2, d1].map((v) => ({ v, label: a.fmt!(v) })),
    marker: val(row), markerLabel: t.thisInterior,
    series: [{ label: t.allOfType(aptType(row.type, l)), values: same }],
    bins: whole ? Math.abs(d1 - d0) + 1 : 30,
    value: g ? [g[0], g[1] >= top ? Infinity : g[1]] : null,
    onChange: (r) => {
      onRanges({ ...ranges, [id]: r ? [r[0], Math.min(r[1], top)] : undefined });
      if (r && !axes.includes(id)) onAxes([...axes, id]);
    },
    format: (v) => a.fmt!(Math.min(v, top)),
  };
}
