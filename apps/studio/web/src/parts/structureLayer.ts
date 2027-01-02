// The Structure step on the canvas (T022, docs/integration/PLAN_steps-3-4.md Task 7; IN56): the page's half of the
// server part `structure` (stc_studio.structure). The panel (ui/StepPanel.tsx) hands it the newest structure
// run of the open subdivision and the architect's two switches; the canvas (ui/DesignCanvas.tsx) reads the walls that do not
// carry from it (`lightSegments`, drawn hollow by ui/editor/PlanSvg.tsx through studio/walls.ts), and this layer draws the
// utilisation: the slab cells and the carrying walls coloured by their value on the shared measure ramp of
// @spatialtimber/ui (request Q4: oat at 0 to clay at 0.95, ten even steps between); above 1.0 ui's over-capacity look
// (5a38f97; 2026-12-13: the earlier near-black "looks like holes"): a cell in the top clay hatched with clay-dark
// lines at 45° (UTIL_OVER_HATCH), a wall in clay-dark, the flat UTIL_OVER where no pattern can be drawn (3D); a slab cell left out of the count (`excluded`, over a support) hatched
// in grey instead. Every place above the limit is ringed. Nothing is drawn from a run that is not of the designs in use now (`current` false): an old result is
// never drawn on new walls. The numbers are a comparison between designs, not a structural proof.
// A layer that lives in Select with no tool, no key and no handlers: render only, over the plan.
import { createElement as h } from "react";
import type { ReactNode } from "react";
import { layersChanged } from "../studio/layers";
import type { CanvasLayer, LayerView } from "../studio/layers";
import type { PagePart } from "../studio/registries";
import type { StructureRead } from "../studio/steps";
import type { LiveFrame } from "../studio/live";
import { inRings } from "../studio/anchor";
import type { XY } from "../design/model";
import { MEASURE_RAMP, MeasureLegend, UTIL_OVER, UTIL_OVER_HATCH, UTIL_OVER_SWATCH } from "@spatialtimber/ui";
import { MATERIAL_LEGEND } from "../studio/perfPanel";
import { structureLoad } from "../studio/structureFigures";
import { textsIn } from "@spatialtimber/ui/lang";
import { CANVAS } from "../texts/canvas";

const tx = () => textsIn(CANVAS);

export const CELL_M = 0.625;

// ── the colours ──

/** The ramp's stops (value, colour): ui's measure ramp spread evenly from 0 to 0.95. Above 1.0 `OVER`, ui's flat
 *  colour of over capacity (UTIL_OVER), for the places that cannot draw its hatch (the 3D storeys, the panel's bar). */
export const RAMP: readonly [number, string][] = MEASURE_RAMP.map((c, i) => [(0.95 * i) / (MEASURE_RAMP.length - 1), c.toUpperCase()]);
export const OVER = UTIL_OVER.toUpperCase();
/** Over capacity on the plan (ui's UTIL_OVER_HATCH): the hatch's fill and lines, and a wall's stroke. */
export const OVER_HATCH = UTIL_OVER_HATCH;
export const OVER_WALL = UTIL_OVER_HATCH.line;
const isOver = (u: number) => u > 1.0;

const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const toHex = (v: [number, number, number]): string => "#" + v.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("").toUpperCase();

/** The colour of a utilisation: the ramp between its stops, its last stop up to 1.0, the flat `OVER` above. */
export function utilColour(u: number): string {
  if (!Number.isFinite(u)) return RAMP[0][1];
  if (u > 1.0) return OVER;
  if (u <= RAMP[0][0]) return RAMP[0][1];
  for (let i = 1; i < RAMP.length; i++) {
    const [v1, c1] = RAMP[i];
    if (u <= v1) {
      const [v0, c0] = RAMP[i - 1];
      const t = (u - v0) / (v1 - v0);
      const a = hex(c0);
      const b = hex(c1);
      return toHex([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return RAMP[RAMP.length - 1][1];
}

// ── the state the panel hands over ──

export type StructureView = {
  /** the subdivision the run is of */
  subdivision: string | null;
  read: StructureRead | null;
  /** the switches of the panel: the walls that do not carry drawn hollow, the utilisation colours */
  light: boolean;
  util: boolean;
  /** the range of utilisation set on the Structure card (ui's range bar): what lies outside it is greyed; null: all */
  range?: [number, number] | null;
  /** Material kept on the Performance panel: the interior walls taken out in clay, the ones kept in ink (not with `util`) */
  material?: boolean;
  /** the Structure step is open (a click on an interior wall then shows its note) */
  active?: boolean;
  /** the note at the wall clicked last: where (the stack's frame) and its words */
  note?: { at: [number, number]; words: string } | null;
  /** a run shown while it runs (H280, studio/live.ts): drawn in place of `read`, the load always on */
  live?: LiveFrame | null;
};
let state: StructureView = { subdivision: null, read: null, light: true, util: false, active: false, note: null, live: null };
const listeners = new Set<() => void>();
export function structureNow(): StructureView {
  return state;
}
export function setStructure(next: Partial<StructureView>): void {
  state = { ...state, ...next };
  for (const f of listeners) f();
  layersChanged();
}
export function onStructure(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** The run that may be drawn on the subdivision open now: of that subdivision and of the designs in use now. */
export function drawable(s: StructureView, subdivision: string | null): StructureRead | null {
  if (s.live?.read && subdivision && s.subdivision === subdivision) return s.live.read;
  const r = s.read;
  if (!r || !r.result || !r.current || !subdivision || s.subdivision !== subdivision) return null;
  return r;
}

/** Storey index (the floors sorted by number, as the request numbers them) to the index of the floor in the canvas's
 *  stack. */
export function storeyIndex(floors: readonly number[]): Map<number, number> {
  const sorted = [...new Set(floors)].sort((a, b) => a - b);
  const out = new Map<number, number>();
  sorted.forEach((fl, s) => out.set(s, floors.indexOf(fl)));
  return out;
}

/** The floors of the canvas with their units' outlines (her `FloorLayout`, only what the alignment reads). */
export type LayoutRings = readonly { floor: number; units: readonly { id: string; rings: readonly (readonly { x: number; y: number }[])[] }[] }[];
const inPts = (p: { x: number; y: number }, rings: readonly (readonly { x: number; y: number }[])[]): boolean => inRings(p, rings.map((r) => r.map((q) => [q.x, q.y] as XY)));
const aligned = new WeakMap<StructureRead, { layouts: LayoutRings; out: StructureRead }>();

/** The run with the interior sides of each unit the engine moved onto its grid (H276: `units[].moved`, the world move
 *  [x, y] in metres of the chosen interior, a quarter metre in the few apartments whose own grid sits off the
 *  building's) moved back by that amount, so they are drawn where the unit's interior is drawn (H278). A side is the
 *  unit's when its middle, moved back or as it is, lies in the unit's outline on the canvas. The engine's numbers stay
 *  as they are; the outline sides and the slab cells stay on the building's grid. The same run with nothing moved. */
export function alignToInteriors(read: StructureRead, layouts: LayoutRings): StructureRead {
  const moved = (read.result?.units ?? []).filter((u) => Array.isArray(u.moved) && (Math.abs(u.moved[0]) > 1e-9 || Math.abs(u.moved[1]) > 1e-9));
  if (!moved.length || !read.result?.storeys) return read;
  const hit = aligned.get(read);
  if (hit && hit.layouts === layouts) return hit.out;
  const idx = storeyIndex(layouts.map((l) => l.floor));
  const storeys = read.result.storeys.map((st) => {
    const f = idx.get(st.storey);
    const lay = f === undefined || f < 0 ? null : layouts[f];
    const mine = moved.filter((u) => u.storey === st.storey).map((u) => ({ move: u.moved as [number, number], rings: lay?.units.find((x) => x.id === u.unit)?.rings ?? null })).filter((u) => !!u.rings);
    if (!mine.length) return st;
    const walls = st.walls.map((w) => {
      if (w.kind !== "interior") return w;
      const mx = (w.a[0] + w.b[0]) / 2;
      const my = (w.a[1] + w.b[1]) / 2;
      const u = mine.find((x) => inPts({ x: mx - x.move[0], y: my - x.move[1] }, x.rings!) || inPts({ x: mx, y: my }, x.rings!));
      if (!u) return w;
      return { ...w, a: [w.a[0] - u.move[0], w.a[1] - u.move[1]] as [number, number], b: [w.b[0] - u.move[0], w.b[1] - u.move[1]] as [number, number] };
    });
    return { ...st, walls };
  });
  const out: StructureRead = { ...read, result: { ...read.result, storeys } };
  aligned.set(read, { layouts, out });
  return out;
}

export type Seg = [[number, number], [number, number]];
/** The interior sides that do not carry, per floor of the stack (the index in `floors`), in the floor's own frame;
 *  none when the switch is off or the run is not drawable. With `layouts`, the sides of a unit the engine moved onto
 *  its grid are drawn where its interior is (`alignToInteriors`). */
export function lightSegments(s: StructureView, subdivision: string | null, floors: readonly number[], layouts?: LayoutRings): Map<number, Seg[]> {
  const out = new Map<number, Seg[]>();
  const r0 = drawable(s, subdivision);
  const r = r0 && layouts ? alignToInteriors(r0, layouts) : r0;
  if (!r || !s.light) return out;
  const idx = storeyIndex(floors);
  for (const st of r.result?.storeys ?? []) {
    const f = idx.get(st.storey);
    if (f === undefined || f < 0) continue;
    const segs = st.walls.filter((w) => w.kind === "interior" && w.load_bearing === false).map((w) => [[w.a[0], w.a[1]], [w.b[0], w.b[1]]] as Seg);
    if (segs.length) out.set(f, segs);
  }
  return out;
}

/** The sides of `segs` that lie in an apartment showing the design the run was made with (`designs`, the run's
 *  inputs): a previewed or proposed design shown instead keeps its walls as drawn today. */
export function onRunDesigns(segs: readonly Seg[], units: readonly { apt: string; rings: XY[][]; design: string | null }[], designs: Readonly<Record<string, string>>): Seg[] {
  const ok = units.filter((x) => !!x.design && designs[x.apt] === x.design);
  if (!ok.length) return [];
  return segs.filter(([a, b]) => {
    const m = { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
    return ok.some((x) => inRings(m, x.rings));
  });
}

// ── the layer ──

/** The utilisation drawn into the overlay: per floor of the stack (shifted by `offset * index`) the slab cells and the
 *  carrying walls coloured by value, the excluded cells hatched. `u` turns screen pixels into world units. The colours are
 *  the scale's own (the project lead, 2027-01-02: the apartments' colours shone through): every cell drawn opaque over a
 *  ground in the ramp's first step that closes the seams between the cells; the walls lie on a dark casing so they read on
 *  any load; with `rings` every place above the limit has a ring (studio/structureFigures.ts: cells that touch are one).
 *  The ground is light in both themes, so the marks on it take ui's .st-on-neutral turned round: its canvas is the dark,
 *  its ink the light. */
export function utilDrawing(read: StructureRead, floors: readonly number[], offset: number, u: (px: number) => number, hatchId = "st-util-hatch", range: readonly [number, number] | null = null, rings = true): ReactNode {
  // outside the range set on the card: a cell is left out (the plan shows through), a wall is drawn in the line grey
  const inR = (v: number) => !range || (v >= range[0] && v <= range[1]);
  const idx = storeyIndex(floors);
  const ground: ReactNode[] = [];
  const cells: ReactNode[] = [];
  const casing: ReactNode[] = [];
  const walls: ReactNode[] = [];
  const out: ReactNode[] = [];
  const marks: ReactNode[] = [];
  let hatched = false;
  let overs = false;
  const seam = u(0.6);
  for (const st of read.result?.storeys ?? []) {
    const f = idx.get(st.storey);
    if (f === undefined || f < 0) continue;
    const dy = offset * f;
    for (const c of st.slab) {
      const key = `s${st.storey}:${c.x},${c.y}`;
      if (c.excluded) {
        hatched = true;
        cells.push(h("rect", { key, x: c.x, y: c.y + dy, width: CELL_M, height: CELL_M, fill: `url(#${hatchId})`, className: "st-util-excluded" }));
      } else if (typeof c.util === "number" && inR(c.util)) {
        if (isOver(c.util)) overs = true;
        ground.push(h("rect", { key, x: c.x - seam, y: c.y + dy - seam, width: CELL_M + 2 * seam, height: CELL_M + 2 * seam }));
        cells.push(h("rect", { key, x: c.x, y: c.y + dy, width: CELL_M, height: CELL_M, fill: isOver(c.util) ? `url(#${hatchId}-over)` : utilColour(c.util), className: isOver(c.util) ? "st-util-cell st-util-over" : "st-util-cell" }));
      }
    }
    for (const w of st.walls) {
      if (!w.load_bearing || typeof w.util !== "number") continue;
      const at = { key: `w${st.storey}:${w.a.join(",")}:${w.b.join(",")}`, x1: w.a[0], y1: w.a[1] + dy, x2: w.b[0], y2: w.b[1] + dy, strokeLinecap: "square" as const };
      if (!inR(w.util)) out.push(h("line", { ...at, style: { stroke: "var(--st-line)" }, strokeWidth: u(1.5), className: "st-util-wall st-util-out" }));
      else {
        casing.push(h("line", { ...at, style: { stroke: "var(--st-canvas)" }, strokeWidth: u(7) }));
        walls.push(h("line", { ...at, stroke: isOver(w.util) ? OVER_WALL : utilColour(w.util), strokeWidth: u(3.5), className: "st-util-wall" }));
      }
    }
  }
  if (rings) {
    const load = structureLoad(read.result?.storeys);
    for (const p of load ? [...load.spots, ...load.overWalls] : []) {
      const f = idx.get(p.storey);
      if (f === undefined || f < 0 || !p.values.some(inR)) continue;
      const m = u(5);
      const box = { x: p.box[0] - m, y: p.box[1] - m + offset * f, width: p.box[2] - p.box[0] + 2 * m, height: p.box[3] - p.box[1] + 2 * m, rx: u(6), fill: "none" };
      const key = `${p.storey}:${p.box.join(",")}`;
      marks.push(h("rect", { ...box, key: `h${key}`, style: { stroke: "var(--st-ink)" }, strokeWidth: u(5) }), h("rect", { ...box, key, style: { stroke: "var(--st-canvas)" }, strokeWidth: u(2.4), className: "st-util-ring" }));
    }
  }
  const sp = u(6);
  const pi = OVER_HATCH.pitch;   // metres: two lines to a cell, each a third of the pitch wide
  const defs = hatched || overs
    ? h(
        "defs",
        { key: "defs" },
        hatched ? h("pattern", { key: "x", id: hatchId, patternUnits: "userSpaceOnUse", width: sp, height: sp, patternTransform: "rotate(45)" }, h("rect", { width: sp, height: sp, style: { fill: "var(--st-ink)" } }), h("line", { x1: 0, y1: 0, x2: 0, y2: sp, style: { stroke: "var(--st-gray)" }, strokeWidth: u(3) })) : null,
        overs ? h("pattern", { key: "o", id: `${hatchId}-over`, patternUnits: "userSpaceOnUse", width: pi, height: pi, patternTransform: "rotate(45)" }, h("rect", { width: pi, height: pi, fill: OVER_HATCH.fill }), h("rect", { width: pi / 3, height: pi, fill: OVER_HATCH.line })) : null,
      )
    : null;
  return h(
    "g",
    { className: "st-util st-on-neutral", pointerEvents: "none" },
    defs,
    h("g", { key: "ground", className: "st-util-ground", fill: RAMP[0][1] }, ground),
    h("g", { key: "cells", className: "st-util-cells" }, cells),
    h("g", { key: "out" }, out),
    h("g", { key: "casing", className: "st-util-casing" }, casing),
    h("g", { key: "walls" }, walls),
    marks.length ? h("g", { key: "rings", className: "st-util-rings" }, marks) : null,
  );
}

/** Half the widest note's width in screen pixels ("carries, used 100 %"), its margin from the canvas edge. */
export const NOTE_HALF = 70;
export const LIGHT_LINE = { carries: "#1A1917", not: "#8A867E" } as const;

/** Whether the load is drawn on the subdivision open now because its switch is on (not a run playing by itself). */
export function utilShown(s: StructureView, subdivision: string | null): boolean {
  return s.util && !!drawable(s, subdivision);
}

/** The legend of the load, one line in the foot's row (ui/DesignCanvas.tsx), where every plan legend stands: ui's ramp
 *  from 0 to 100 %, the limit; a ringed place above it; the hatch of a cell at a support; a carrying wall on its casing. */
export function utilLegend(): ReactNode {
  const t = tx();
  const key = (k: string, mark: ReactNode, words: string) => h("span", { key: k }, mark, words);
  return h(
    "div",
    { className: "sn-fr-legend st-util-legend", key: "legend", "aria-label": t.utilLegendAria },
    h("b", null, t.load),
    h("span", { key: "ramp" }, "0", h("span", { className: "st-ramp-bar" }, ...MEASURE_RAMP.map((c) => h("span", { key: c, style: { background: c } }))), t.loadLimit),
    key("over", h("i", { className: "st-ul-over", style: { background: UTIL_OVER_SWATCH } }), t.utilOver),
    key("excluded", h("i", { className: "st-ul-support st-on-neutral" }), t.utilExcluded),
    key("wall", h("i", { className: "st-ul-wall st-on-neutral", style: { background: RAMP[2][1] } }), t.utilWall),
  );
}

/** Material on the plan (the Performance panel's Material kept): the interior walls of the run, the ones taken out (not
 *  load-bearing) in ui's highlight clay, the ones kept in ink, at every level. From the rooms' level on they lie on the
 *  neutral ground (`onNeutral`: ui's .st-on-neutral, the ink that reads on that one dark neutral in both themes). */
export function materialDrawing(read: StructureRead, floors: readonly number[], offset: number, u: (px: number) => number, onNeutral = false): ReactNode {
  const idx = storeyIndex(floors);
  const out: string[] = [];
  const kept: string[] = [];
  for (const st of read.result?.storeys ?? []) {
    const f = idx.get(st.storey);
    if (f === undefined || f < 0) continue;
    const dy = offset * f;
    for (const w of st.walls) {
      if (w.kind !== "interior") continue;
      (w.load_bearing ? kept : out).push(`M ${w.a[0]} ${w.a[1] + dy} L ${w.b[0]} ${w.b[1] + dy}`);
    }
  }
  return h(
    "g",
    { className: onNeutral ? "st-material st-on-neutral" : "st-material", pointerEvents: "none", key: "material" },
    kept.length ? h("path", { d: kept.join(" "), style: { stroke: "var(--st-ink)" }, strokeWidth: u(3), fill: "none", strokeLinecap: "square", className: "st-material-kept" }) : null,
    out.length ? h("path", { d: out.join(" "), style: { stroke: "var(--st-clay)" }, strokeWidth: u(3), fill: "none", strokeLinecap: "square", className: "st-material-out" }) : null,
  );
}

/** Whether Material is drawn on the subdivision open now: kept on the panel, not with the utilisation or a run shown
 *  while it runs, and of a run that may be drawn. */
export function materialShown(s: StructureView, subdivision: string | null): boolean {
  return !!s.material && !s.util && !s.live && !!drawable(s, subdivision);
}

/** The legend of Material: ui's marks, a clay line for a wall taken out and an ink line for a wall kept, in words
 *  which way is good. The canvas puts it at the left of its foot's row (ui/DesignCanvas.tsx), where every plan legend
 *  stands. */
export function materialLegend(): ReactNode {
  return h("div", { className: "sn-fr-legend", key: "material-legend", "aria-label": tx().materialLegendAria }, h("b", null, tx().material), h(MeasureLegend, { items: [{ mark: "through", label: MATERIAL_LEGEND.out }, { mark: "window", label: MATERIAL_LEGEND.kept }] }));
}

/** At the outline level (no interior walls are drawn there): the interior walls of the run as thin lines, the carrying
 *  ones solid in ink, the others dashed in a mid grey. */
export function outlineLevelWalls(read: StructureRead, floors: readonly number[], offset: number, u: (px: number) => number): ReactNode {
  const idx = storeyIndex(floors);
  const solid: string[] = [];
  const dashed: string[] = [];
  for (const st of read.result?.storeys ?? []) {
    const f = idx.get(st.storey);
    if (f === undefined || f < 0) continue;
    const dy = offset * f;
    for (const w of st.walls) {
      if (w.kind !== "interior") continue;
      (w.load_bearing ? solid : dashed).push(`M ${w.a[0]} ${w.a[1] + dy} L ${w.b[0]} ${w.b[1] + dy}`);
    }
  }
  return h(
    "g",
    { className: "st-walls-outline", pointerEvents: "none", key: "outline-walls" },
    solid.length ? h("path", { d: solid.join(" "), stroke: LIGHT_LINE.carries, strokeWidth: u(1.1), fill: "none", strokeLinecap: "square", className: "st-wall-carries" }) : null,
    dashed.length ? h("path", { d: dashed.join(" "), stroke: LIGHT_LINE.not, strokeWidth: u(1.1), fill: "none", strokeDasharray: `${u(3)} ${u(2)}`, className: "st-wall-not" }) : null,
  );
}

/** The interior wall side of the run nearest a point of the stack (within `tol` world units), with its note's words. */
export function wallAt(read: StructureRead, floors: readonly number[], offset: number, p: { x: number; y: number }, tol: number): { at: [number, number]; words: string } | null {
  const idx = storeyIndex(floors);
  let best: { d: number; at: [number, number]; words: string } | null = null;
  for (const st of read.result?.storeys ?? []) {
    const f = idx.get(st.storey);
    if (f === undefined || f < 0) continue;
    const dy = offset * f;
    const q = { x: p.x, y: p.y - dy };
    for (const w of st.walls) {
      if (w.kind !== "interior") continue;
      const [ax, ay] = w.a;
      const [bx, by] = w.b;
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((q.x - ax) * (bx - ax) + (q.y - ay) * (by - ay)) / len2));
      const cx = ax + t * (bx - ax);
      const cy = ay + t * (by - ay);
      const d = Math.hypot(q.x - cx, q.y - cy);
      if (d <= tol && (!best || d < best.d)) {
        const words = !w.load_bearing ? tx().wallNot : typeof w.util === "number" ? tx().wallCarriesUsed(Math.round(w.util * 100)) : tx().wallCarries;
        best = { d, at: [(ax + bx) / 2, (ay + by) / 2 + dy], words };
      }
    }
  }
  return best ? { at: best.at, words: best.words } : null;
}

export const structureLayer: CanvasLayer = {
  tool: "part:structure",
  key: "",
  get label() { return tx().structureTool; },
  get title() { return tx().structureToolTitle; },
  enabled: true,
  inSelect: true,
  // a click on an interior wall while the Structure step is open shows its note; the click goes on to the canvas
  onPointerDown: (e, view) => {
    const s = state;
    const r0 = drawable(s, view.subdivision);
    if (!r0 || !s.active) return false;
    const r = alignToInteriors(r0, view.model.layouts);
    const p = view.worldOf(e);
    const hit = p ? wallAt(r, view.model.layouts.map((l) => l.floor), view.model.offset, p, Math.max(view.u(6), 0.12)) : null;
    if (hit || s.note) setStructure({ note: hit });
    return false;
  },
  render: (view: LayerView) => {
    const s = state;
    const r0 = drawable(s, view.subdivision);
    if (!r0) return null;
    const r = alignToInteriors(r0, view.model.layouts);
    const floors = view.model.layouts.map((l) => l.floor);
    const svg: ReactNode[] = [];
    const html: ReactNode[] = [];
    const material = materialShown(s, view.subdivision);
    if (s.light && view.detail === 0 && !material) svg.push(outlineLevelWalls(r, floors, view.model.offset, view.u));
    if (material) svg.push(materialDrawing(r, floors, view.model.offset, view.u, (view.detail ?? 0) >= 1));
    if (s.util || s.live) {
      svg.push(h("g", { key: "util" }, utilDrawing(r, floors, view.model.offset, view.u, undefined, s.range ?? null, !s.live)));
    }
    if (s.live) svg.push(liveMarks(s.live, view));
    if (s.active && s.note) {
      const at = view.toScreen({ x: s.note.at[0], y: s.note.at[1] });
      // kept inside the canvas: a wall at its edge has its note beside it, never cut off
      const x = Math.min(Math.max(at.x, NOTE_HALF), Math.max(NOTE_HALF, view.size.w - NOTE_HALF));
      const y = Math.max(at.y, 34);
      html.push(h("div", { key: "note", className: "st-wall-note", style: { left: x, top: y } }, s.note.words));
    }
    if (!svg.length && !html.length) return null;
    return { svg: svg.length ? h("g", null, ...svg) : undefined, html: html.length ? h("div", null, ...html) : undefined };
  },
};

/** The marks of a run shown while it runs (H280): the apartment that has just got its interior outlined in clay, and
 *  the walls the newest batch took out drawn in clay; both fade out (styles: `.st-live-mark`, `.st-live-batch`), keyed by
 *  the step so each new step draws them afresh. */
export function liveMarks(f: LiveFrame, view: LayerView): ReactNode {
  const out: ReactNode[] = [];
  const floors = view.model.layouts.map((l) => l.floor);
  const off = view.model.offset;
  if (f.mark) {
    const a = view.model.apartments.find((x) => x.id === f.mark!.apartment);
    const fi = a ? floors.indexOf(a.floor) : -1;
    const unit = a && fi >= 0 ? view.model.layouts[fi].units.find((x) => x.id === a.unitId) : null;
    if (unit) {
      const dy = off * fi;
      const d = unit.rings.map((r) => "M " + r.map((q) => `${q.x} ${q.y + dy}`).join(" L ") + " Z").join(" ");
      out.push(h("path", { key: `m${f.mark.seq}`, d, className: "st-live-mark", fill: "none", strokeWidth: view.u(3), fillRule: "evenodd" }));
    }
  }
  if (f.batch && f.batch.walls.length) {
    const idx = storeyIndex(floors);
    const d = f.batch.walls
      .map((w) => {
        const fi = idx.get(w.storey);
        return fi === undefined || fi < 0 ? "" : `M ${w.a[0]} ${w.a[1] + off * fi} L ${w.b[0]} ${w.b[1] + off * fi}`;
      })
      .join(" ");
    out.push(h("path", { key: `b${f.batch.seq}`, d, className: "st-live-batch", fill: "none", strokeWidth: view.u(3), strokeLinecap: "square" }));
  }
  return h("g", { key: "live", className: "st-live", pointerEvents: "none" }, ...out);
}

/** The page's half of the server part `structure`. */
export const structurePart: PagePart = { name: "structure", layers: [structureLayer] };
