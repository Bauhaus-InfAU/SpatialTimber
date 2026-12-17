// The load layer of a structure estimate (asked by the Structure Check, 2026-12-13, so it and the studio draw it the same
// way; lifted from the studio's parts/structureLayer.ts, its colours kept): per storey the slab cells and the walls
// coloured by their utilisation on the measure ramp (oat at 0 to clay at 0.95), a value over 1.0 hatched (the top clay
// with clay-dark lines; near-black would read as holes),
// slab cells over a support hatched, walls that do not carry thin and dashed, walls the visitor took out in clay dashed,
// a selected wall in clay. The numbers are a comparison between designs, not a structural proof.
import { useId } from "react";
import { MEASURE_RAMP } from "./plan";
import { texts, useTexts } from "./lang";

const T = texts({
  used: ["Load used", "Ausnutzung"], over: ["over capacity", "überlastet"], notCarry: ["does not carry", "trägt nicht"], out: ["taken out", "herausgenommen"], support: ["over a support", "über einem Auflager"],
});
import type { Pt } from "./planGeom";

/** The slab's cell, metres (the engine's grid). */
export const LOAD_CELL_M = 0.625;
/** The ramp's stops (value, colour): the measure ramp spread evenly from 0 to 0.95. */
const RAMP: readonly [number, string][] = MEASURE_RAMP.map((c, i) => [(0.95 * i) / (MEASURE_RAMP.length - 1), c]);
/** A utilisation over 1.0 as one flat colour, for places that cannot draw a pattern (clay-dark of the light theme).
 *  PlanLoad and LoadLegend draw it as UTIL_OVER_HATCH instead. */
export const UTIL_OVER = "#9E4A30";
/** Over capacity as drawn: the ramp's top clay with lines in clay-dark at 45°, `pitch` metres apart, a third of it wide. */
export const UTIL_OVER_HATCH = { fill: MEASURE_RAMP[MEASURE_RAMP.length - 1], line: "var(--st-clay-dark)", pitch: LOAD_CELL_M / 2 } as const;
/** The legend swatch of over capacity (a CSS background). */
export const UTIL_OVER_SWATCH = `repeating-linear-gradient(45deg, ${UTIL_OVER_HATCH.fill} 0 3px, ${UTIL_OVER_HATCH.line} 3px 4.5px)`;
const over = (u: number | null | undefined) => typeof u === "number" && u > 1.0;
/** The hatch of a slab cell left out of the count (over a support). */
export const UTIL_EXCLUDED = "#B2AEA7";

const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const toHex = (v: [number, number, number]): string => "#" + v.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("");

/** The colour of a utilisation: the ramp between its stops from 0 to 0.95, its last stop up to 1.0, UTIL_OVER above. */
export function utilColour(u: number): string {
  if (!Number.isFinite(u)) return RAMP[0][1];
  if (u > 1.0) return UTIL_OVER;
  if (u <= RAMP[0][0]) return RAMP[0][1];
  for (let i = 1; i < RAMP.length; i++) {
    const [v1, c1] = RAMP[i];
    if (u <= v1) {
      const [v0, c0] = RAMP[i - 1], t = (u - v0) / (v1 - v0), a = hex(c0), b = hex(c1);
      return toHex([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return RAMP[RAMP.length - 1][1];
}

/** A wall of the engine's result (metres, y up): the outline or an interior side, whether it carries, its utilisation. */
export type LoadWall = { a: [number, number]; b: [number, number]; kind: "outline" | "interior"; load_bearing: boolean; util: number | null };
/** A slab cell: its lower-left corner (metres, y up, LOAD_CELL_M square), its utilisation, left out over a support. */
export type LoadCell = { x: number; y: number; util: number | null; excluded?: boolean };
/** One storey of the engine's result. */
export type LoadStorey = { walls: LoadWall[]; slab: LoadCell[] };
export type LoadSeg = [[number, number], [number, number]];

const segKey = (a: readonly number[], b: readonly number[]) => `${a[0]},${a[1]}|${b[0]},${b[1]}`;
const sameSeg = (set: Set<string>, a: readonly number[], b: readonly number[]) => set.has(segKey(a, b)) || set.has(segKey(b, a));

/** The load layer of one storey. `k` is metres per screen px. `yUp`: the result is y up (the engine's) and the drawing y
 *  down, so y is turned (as flipY); leave it false on a canvas that turns y itself (ZoomCanvas yUp). `selected` walls
 *  are drawn in clay, `removed` (taken out by the visitor) in clay dashed, distinct from the walls the model itself
 *  leaves out (thin, dashed, ink). Carrying inner walls get a thin casing in the canvas colour under their colour, so they stay visible
 *  on a slab of the same colour. */
/** A carrying wall's stroke: its ramp colour, clay-dark over capacity, ink without a value. */
const wallStroke = (u: number | null) => (typeof u !== "number" ? "var(--st-ink)" : over(u) ? UTIL_OVER_HATCH.line : utilColour(u));

export function PlanLoad({ storey, k, yUp = false, selected, removed, cellOpacity = 0.78, range }: {
  storey: LoadStorey; k: number; yUp?: boolean; selected?: LoadSeg[]; removed?: LoadSeg[]; cellOpacity?: number;
  /** a range brushed on the measure's card (range.tsx; hi may be Infinity): cells outside draw nothing, carrying
   *  walls outside thin grey */
  range?: [number, number] | null;
}) {
  const inR = (u: number | null | undefined) => !range || (typeof u === "number" && u >= range[0] && u <= range[1]);
  const uid = useId().replace(/:/g, "");
  const P = (p: readonly [number, number]): Pt => (yUp ? [p[0], -p[1]] : [p[0], p[1]]);
  const G = LOAD_CELL_M, sel = new Set((selected ?? []).map(([a, b]) => segKey(a, b))), out = new Set((removed ?? []).map(([a, b]) => segKey(a, b)));
  const sp = 6 * k;
  const line = (w: { a: [number, number]; b: [number, number] }) => { const [x1, y1] = P(w.a), [x2, y2] = P(w.b); return { x1, y1, x2, y2 }; };
  const walls = storey.walls.filter((w) => !sameSeg(out, w.a, w.b) && (!w.load_bearing || inR(w.util) || sameSeg(sel, w.a, w.b)));
  const outside = range ? storey.walls.filter((w) => w.load_bearing && !sameSeg(out, w.a, w.b) && !inR(w.util) && !sameSeg(sel, w.a, w.b)) : [];
  const carrying = walls.filter((w) => w.load_bearing && w.kind === "interior" && !sameSeg(sel, w.a, w.b));
  return (
    <g className="st-load" pointerEvents="none">
      <defs>
        <pattern id={uid + "x"} patternUnits="userSpaceOnUse" width={sp} height={sp} patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={sp} stroke={UTIL_EXCLUDED} strokeWidth={1.2 * k} />
        </pattern>
        <pattern id={uid + "o"} patternUnits="userSpaceOnUse" width={UTIL_OVER_HATCH.pitch} height={UTIL_OVER_HATCH.pitch} patternTransform="rotate(45)">
          <rect width={UTIL_OVER_HATCH.pitch} height={UTIL_OVER_HATCH.pitch} fill={UTIL_OVER_HATCH.fill} />
          <rect width={UTIL_OVER_HATCH.pitch / 3} height={UTIL_OVER_HATCH.pitch} fill={UTIL_OVER_HATCH.line} />
        </pattern>
      </defs>
      <g className="st-load-cells" opacity={cellOpacity}>
        {storey.slab.map((c) => {
          const [x, y] = P([c.x, yUp ? c.y + G : c.y]);
          if (range && !inR(c.util)) return null;
          if (c.excluded) return <rect key={`${c.x},${c.y}`} x={x} y={y} width={G} height={G} fill={`url(#${uid}x)`} />;
          return typeof c.util === "number" ? <rect key={`${c.x},${c.y}`} x={x} y={y} width={G} height={G} fill={over(c.util) ? `url(#${uid}o)` : utilColour(c.util)} /> : null;
        })}
      </g>
      {outside.map((w, i) => <line key={"x" + i} {...line(w)} stroke="var(--st-gray)" strokeOpacity={0.4} strokeWidth={1.4 * k} strokeLinecap="square" />)}
      {walls.filter((w) => !w.load_bearing && !sameSeg(sel, w.a, w.b)).map((w, i) => (
        <line key={"n" + i} {...line(w)} className="st-load-light" strokeWidth={1.2 * k} strokeDasharray={`${3 * k} ${2.5 * k}`} />
      ))}
      {walls.filter((w) => w.load_bearing && w.kind === "outline" && !sameSeg(sel, w.a, w.b)).map((w, i) => (
        <line key={"o" + i} {...line(w)} stroke={wallStroke(w.util)} strokeWidth={4 * k} strokeLinecap="square" />
      ))}
      {carrying.map((w, i) => <line key={"c" + i} {...line(w)} className="st-load-case" strokeWidth={5.5 * k} strokeLinecap="square" />)}
      {carrying.map((w, i) => <line key={"w" + i} {...line(w)} stroke={wallStroke(w.util)} strokeWidth={3.5 * k} strokeLinecap="square" />)}
      {walls.filter((w) => sameSeg(sel, w.a, w.b)).map((w, i) => <line key={"s" + i} {...line(w)} stroke="var(--st-clay)" strokeWidth={6 * k} strokeLinecap="square" />)}
      {(removed ?? []).map(([a, b], i) => <line key={"r" + i} {...line({ a, b })} stroke="var(--st-clay)" strokeWidth={2.2 * k} strokeDasharray={`${4 * k} ${3 * k}`} />)}
    </g>
  );
}

/** The legend of the load layer (a canvas's foot legend): the ramp from 0 % to 95 %, over capacity hatched, a wall the
 *  model leaves out, and with `removed` a wall taken out by the visitor, with `excluded` the hatch over a support. */
export function LoadLegend({ removed = false, excluded = true, label: label0 }: { removed?: boolean; excluded?: boolean; label?: string }) {
  const steps = RAMP.length, t = useTexts(T), label = label0 ?? t.used;
  return (
    <span className="st-ramp-legend st-load-legend" data-wide="">
      <b>{label}</b>
      <span className="st-ramp-end">0 %</span>
      <span className="st-ramp-bar">{Array.from({ length: steps }, (_, i) => <span key={i} style={{ background: utilColour((0.95 * (i + 0.5)) / steps) }} />)}</span>
      <span className="st-ramp-end">95 %</span>
      <span className="st-load-key"><i style={{ background: UTIL_OVER_SWATCH }} />{t.over}</span>
      <span className="st-load-key"><svg width={18} height={8} aria-hidden="true"><line x1={1} y1={4} x2={17} y2={4} className="st-load-light" strokeWidth={1.2} strokeDasharray="3 2.5" /></svg>{t.notCarry}</span>
      {removed ? <span className="st-load-key"><svg width={18} height={8} aria-hidden="true"><line x1={1} y1={4} x2={17} y2={4} stroke="var(--st-clay)" strokeWidth={2.2} strokeDasharray="4 3" /></svg>{t.out}</span> : null}
      {excluded ? <span className="st-load-key"><i style={{ backgroundImage: `repeating-linear-gradient(45deg, ${UTIL_EXCLUDED} 0 1.5px, transparent 1.5px 5px)` }} />{t.support}</span> : null}
    </span>
  );
}
