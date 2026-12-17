// Drawing helpers for the Apartment Mix's "How it works" page: one real engine run on the start building (data.json,
// scripts/howdata.ts), drawn in the page's sketch units. Plans are y down; the engine's metres are y up.
import type { ReactNode } from "react";
import { TYPE_COLOUR, inkOn, utilColour } from "@spatialtimber/ui";
import D from "./data.json";

export const data = D as any;
export type XY = [number, number];
export const TYPE_NAMES = ["1r", "2r", "3r", "4r", "5r"] as const;
export const typeFill = (t: string) => `var(--st-type-${t})`;
export const typeInk = (t: string) => inkOn(TYPE_COLOUR[t as keyof typeof TYPE_COLOUR] ?? "#888888");

// the building's frame: x from -20 to 20, y from -10 to 3.75 (y up, the cores on the top edge)
const X0 = -20, Y1 = 3.75;
export type Frame = { ox: number; oy: number; s: number };
export const at = (f: Frame, p: XY): XY => [f.ox + (p[0] - X0) * f.s, f.oy + (Y1 - p[1]) * f.s];
export const pathOf = (f: Frame, ring: XY[]) => "M" + ring.map((p) => at(f, p).map((v) => v.toFixed(1)).join(" ")).join("L") + "Z";
const centre = (f: Frame, ring: XY[]): XY => {
  // the label point: the middle of the ring's largest box-like part, approximated by the mean of its corners
  const pts = ring.slice(0, ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? -1 : undefined);
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], k = p[0] * q[1] - q[0] * p[1]; a += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; }
  return a ? at(f, [cx / (3 * a), cy / (3 * a)]) : at(f, pts[0]);
};

export type Unit = { name: string; area: number; ring: XY[]; id?: string };
/** One floor plan: the corridors, the apartments in their type colours (or `fill`), the cores, the outline, the
 *  columns (`col` their state), labels when `labels`. `ring` marks units with a heavy outline. */
export function FloorSketch({ f, units, corridors = [], labels = true, area = false, fill, ring, cols, col, size = 9, name = (n) => n }: {
  /** the type's label in the page's language (ui's aptType) */
  name?: (type: string) => string;
  f: Frame; units: Unit[]; corridors?: XY[][]; labels?: boolean; area?: boolean; fill?: (u: Unit, i: number) => string; ring?: (u: Unit, i: number) => boolean;
  cols?: { id: string; x: number; y: number }[]; col?: (id: string) => "served" | "unserved" | "plain"; size?: number;
}) {
  const b = data.building;
  return (
    <g>
      {corridors.map((c, i) => <path key={"c" + i} d={pathOf(f, c)} fill="color-mix(in srgb, var(--st-ink) 10%, transparent)" stroke="none" />)}
      {units.map((u, i) => <path key={"u" + i} d={pathOf(f, u.ring)} fill={fill ? fill(u, i) : typeFill(u.name)} stroke="var(--st-bg, #fff)" strokeWidth={1} />)}
      {b.cores.map((c: XY[], i: number) => <path key={"k" + i} d={pathOf(f, c)} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" strokeWidth={1} />)}
      <path d={pathOf(f, b.outline)} fill="none" stroke="var(--st-ink)" strokeWidth={1.2} />
      {units.map((u, i) => (ring && ring(u, i) ? <path key={"r" + i} d={pathOf(f, u.ring)} fill="none" stroke="var(--st-ink)" strokeWidth={2.4} /> : null))}
      {labels ? units.map((u, i) => { const [x, y] = centre(f, u.ring); return (
        <text key={"t" + i} x={x} y={y + (area ? -1 : 3)} textAnchor="middle" style={{ font: `600 ${size}px var(--st-sans)`, fill: fill ? "var(--st-ink)" : typeInk(u.name) }}>
          {name(u.name)}{area ? <tspan x={x} dy={size + 1} style={{ font: `${size - 1}px var(--st-mono)` }}>{Math.round(u.area)}</tspan> : null}
        </text>); }) : null}
      {cols ? cols.map((c) => { const [x, y] = at(f, [c.x, c.y]), st = col ? col(c.id) : "plain"; return <rect key={c.id} x={x - 2.5} y={y - 2.5} width={5} height={5} fill={st === "unserved" ? "var(--st-bg, #fff)" : "var(--st-ink)"} stroke="var(--st-ink)" strokeWidth={1} />; }) : null}
    </g>
  );
}

/** A slab's load, cell by cell (0.625 m cells, lower-left corners in metres), in the load colours of the Structure Check. */
export function LoadSketch({ f, cells, walls }: { f: Frame; cells: [number, number, number][]; walls: [XY, XY, number, string][] }) {
  const c = 0.625 * f.s;
  return (
    <g>
      {cells.map(([x, y, u], i) => { const [px, py] = at(f, [x, y + 0.625]); return <rect key={i} x={px} y={py} width={c + 0.2} height={c + 0.2} fill={utilColour(u)} />; })}
      {walls.map(([a, b, , role], i) => { const [x1, y1] = at(f, a), [x2, y2] = at(f, b); return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--st-ink)" strokeWidth={role === "facade" ? 2 : 1.3} />; })}
      {data.building.cores.map((k: XY[], i: number) => <path key={"k" + i} d={pathOf(f, k)} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" />)}
    </g>
  );
}

/** A row of apartment chips, width by area (`perM2` units a m²), in type colours, from (x, y). */
export function Chips({ x, y, names, areas, perM2, h = 16, gap = 2, label = true, name = (n) => n }: { name?: (type: string) => string; x: number; y: number; names: string[]; areas: number[]; perM2: number; h?: number; gap?: number; label?: boolean }) {
  let cx = x;
  const out: ReactNode[] = [];
  names.forEach((n, i) => {
    const w = Math.max(6, areas[i] * perM2);
    out.push(<g key={i}><rect x={cx} y={y} width={w} height={h} fill={typeFill(n)} />{label && w > 4.6 * name(n).length + 3.8 ? <text x={cx + w / 2} y={y + h / 2 + 3.5} textAnchor="middle" style={{ font: "600 9px var(--st-sans)", fill: typeInk(n) }}>{name(n)}</text> : null}</g>);
    cx += w + gap;
  });
  return <g>{out}</g>;
}

export const T = ({ x, y, children, anchor = "start", ink = false, size = 10 }: { x: number; y: number; children: ReactNode; anchor?: "start" | "middle" | "end"; ink?: boolean; size?: number }) =>
  <text className={"st-sk-t" + (ink ? " st-sk-t--ink" : "")} x={x} y={y} textAnchor={anchor} style={size !== 10 ? { fontSize: size } : undefined}>{children}</text>;
