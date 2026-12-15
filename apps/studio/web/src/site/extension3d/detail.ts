// The selected apartment at the plan's detail in 3D (the architect, 2026-12-15, point 6; ui's EXTENSION_3D detail): what
// the 2D plan draws at its furniture level, stood up. The walls are the plan's own (`floorShapes`, studio/walls.ts: the
// panels that carry and the light ones, the insulation and the cladding, with the doors and windows cut out), each part
// that belongs to the apartment a box of the storey's height, its sides in the colour of its kind (facade, boundary,
// inner) and its cut top in `cutTop`, so from above it reads as the plan. A window: its parapet and its head across the
// wall, a frame round the glass, the glass see-through. A door: its head over the gap and its leaf standing open as the
// plan swings it (the entrance too). The floor in each room's face colour (the room colour, or the measure's), the
// furniture's lines on it; no ceiling. Pure: no React; three only through build.ts's writers.
import { hover3D, roomLine3D } from "@spatialtimber/ui";
import type { Extension3DTheme } from "@spatialtimber/ui";
import type { XY } from "../../design/model";
import type { StoreysData } from "../storeysData";
import { floorShapes } from "../../studio/walls";
import type { FloorInput, FloorShapes, Rect } from "../../studio/walls";
import { furnitureOf } from "../../studio/canvasDraw";
import type { DoorMark } from "../../studio/canvasDraw";
import { DOOR_HEAD_M, SILL_M, WINDOW_HEAD_M } from "../storeys";
import type { Colours } from "./colours";
import { Lines, Writer, inside, open } from "./build";
import type { ExtLayer } from "./build";

export type WallKind = "facade" | "boundary" | "inner";
export type DetailStorey = {
  /** the walls, the openings' frames and heads, the door leaves and the floors: opaque, a colour per vertex */
  faces: ExtLayer;
  /** the windows' glass, drawn at detail.glassOpacity */
  glass: ExtLayer;
  /** the walls' edges, a darker hue of their faces */
  lines: ExtLayer;
  /** the furniture's lines on the floor, drawn at detail.furnitureOpacity */
  furniture: ExtLayer;
};

/** The measures of the detail model (metres). */
export const DETAIL_M = {
  /** the floor lies this far over the storey's floor (the white card floors at EXT_M.card under it) */
  floor: 0.03,
  /** the furniture's lines this far over the floor */
  furniture: 0.04,
  /** a door leaf's thickness */
  leaf: 0.04,
  /** a window frame's bar: its width in the wall's face and its depth across the wall */
  frame: 0.06,
  frameDepth: 0.08,
  /** a wall part of the floor belongs to the apartment where its middle line lies inside the outline, within `near` of
   *  it, or within `out` of it outside every other apartment (the facade's layers, the corridor's side) */
  near: 0.15,
  out: 0.5,
  /** a wall within this of the building's contour is a facade */
  facade: 0.3,
} as const;

function distSeg(p: XY, a: XY, b: XY): number {
  const ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2));
  return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey);
}
const distRings = (p: XY, rings: readonly XY[][]): number => {
  let d = Infinity;
  for (const r of rings) { const o = open(r); o.forEach((a, i) => { d = Math.min(d, distSeg(p, a, o[(i + 1) % o.length])); }); }
  return d;
};
const inRings = (p: XY, rings: readonly XY[][]): boolean => rings.reduce((c, r) => (inside(p, open(r)) ? !c : c), false);
const ringOf = (r: Rect): XY[] => {
  const x0 = Math.min(r[0], r[2]), x1 = Math.max(r[0], r[2]), y0 = Math.min(r[1], r[3]), y1 = Math.max(r[1], r[3]);
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
};

/** The parts of a wall rectangle that belong to an apartment: walked along its long axis in steps of `step`, the runs
 *  whose middle line passes `keep`. */
export function clipRect(r: Rect, keep: (p: XY) => boolean, step = 0.05): Rect[] {
  const x0 = Math.min(r[0], r[2]), x1 = Math.max(r[0], r[2]), y0 = Math.min(r[1], r[3]), y1 = Math.max(r[1], r[3]);
  const horiz = x1 - x0 >= y1 - y0;
  const lo = horiz ? x0 : y0, hi = horiz ? x1 : y1, m = horiz ? (y0 + y1) / 2 : (x0 + x1) / 2;
  const n = Math.max(1, Math.ceil((hi - lo) / step));
  const out: Rect[] = [];
  let start: number | null = null;
  for (let i = 0; i <= n; i++) {
    const s0 = lo + ((hi - lo) * i) / n, s1 = lo + ((hi - lo) * Math.min(n, i + 1)) / n;
    const c = (s0 + s1) / 2;
    const ok = i < n && keep(horiz ? [c, m] : [m, c]);
    if (ok && start === null) start = s0;
    if (!ok && start !== null) {
      out.push(horiz ? [start, y0, s0, y1] : [x0, start, x1, s0]);
      start = null;
    }
  }
  return out.filter((q) => Math.abs(q[2] - q[0]) > 1e-6 && Math.abs(q[3] - q[1]) > 1e-6);
}

/** A wall part's kind: a facade on the building's contour (and every layer of the envelope), a boundary on the
 *  apartment's outline, else an inner wall. */
export function kindOf(r: Rect, layer: "panel" | "envelope", contours: readonly XY[][], outline: readonly XY[][]): WallKind {
  if (layer === "envelope") return "facade";
  const m: XY = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
  if (distRings(m, contours) <= DETAIL_M.facade) return "facade";
  return distRings(m, outline) <= DETAIL_M.near + Math.min(Math.abs(r[2] - r[0]), Math.abs(r[3] - r[1])) / 2 ? "boundary" : "inner";
}

// the plan's walls of a floor, worked out once per floor input, look and door widths (tens of milliseconds a floor)
const kept = new WeakMap<object, { look: StoreysData["look"]; widths: StoreysData["widths"]; w: { shapes: FloorShapes; doors: Record<string, DoorMark[]> } | null }>();
function wallsOf(input: FloorInput, data: StoreysData): { shapes: FloorShapes; doors: Record<string, DoorMark[]> } | null {
  const k = kept.get(input);
  if (k && k.look === data.look && k.widths === data.widths) return k.w;
  let w: { shapes: FloorShapes; doors: Record<string, DoorMark[]> } | null;
  try {
    const r = floorShapes({ ...input, units: input.units.map((u) => ({ ...u, hidden: false })) }, data.look, data.widths);
    w = { shapes: r.shapes, doors: r.doors };
  } catch {
    w = null;
  }
  kept.set(input, { look: data.look, widths: data.widths, w });
  return w;
}

/** The apartments drawn at the plan's detail: the selected ones with an interior, while the walls' utilisation is not
 *  shown. */
export function detailedOf(data: Pick<StoreysData, "selection" | "model">, walls: boolean): Set<string> {
  if (walls) return new Set();
  return new Set(data.selection.map((s) => s.apartment).filter((a) => !!data.model.shown[a]?.drawing));
}

/** The detail model of the apartments `apts` on storey `fi`, `h` high; `side` the flat light's darkening; `hover` a room
 *  under the cursor (its floor lighter). */
export function buildDetail(data: StoreysData, fi: number, apts: ReadonlySet<string>, c: Colours, h: number, side: number, hover: { apt: string; room: string | null } | null = null): DetailStorey | null {
  const fl = data.floors[fi];
  if (!fl) return null;
  const units = fl.input.units.filter((u) => apts.has(u.apt) && u.plan);
  if (!units.length) return null;
  const T: Extension3DTheme = c.T;
  const D = T.detail;
  const contours = fl.input.contours;
  const W = new Writer(side), G = new Writer(side), L = new Lines(), F = new Lines();
  const w = wallsOf(fl.input, data);
  const others = fl.input.units.filter((u) => !apts.has(u.apt)).flatMap((u) => u.rings);
  for (const u of units) {
    const outline = u.rings;
    const keep = (p: XY) => {
      if (inRings(p, outline)) return true;
      const d = distRings(p, outline);
      return d <= DETAIL_M.near || (d <= DETAIL_M.out && !inRings(p, others));
    };
    // the floor: each room in its face colour (the room's, or the measure's), the one under the cursor lighter
    for (const r of u.plan!.rooms) {
      const f = c.room(u.apt, { key: r.key, type: r.type });
      const col = hover?.apt === u.apt && hover.room === r.key ? hover3D(f.col, T.hover) : f.col;
      W.flat(r.rings, DETAIL_M.floor, col);
    }
    // the furniture's lines on the floor
    for (const pc of furnitureOf(u.plan!))
      for (const l of pc.lines) {
        const pts = l.points;
        if (!Array.isArray(pts) || pts.length < 2) continue;
        for (let i = 0; i + 1 < pts.length + (l.closed ? 1 : 0); i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          F.seg([a[0], DETAIL_M.furniture, a[1]], [b[0], DETAIL_M.furniture, b[1]], D.furniture);
        }
      }
    if (!w) continue;
    const S = w.shapes;
    const wall = (r: Rect, kind: WallKind, y0: number, y1: number) => {
      const ring = ringOf(r);
      W.prism([ring], y0, y1, D.wall[kind], false, D.cutTop);
      L.box(ring, y0, y1, true, roomLine3D(D.wall[kind]));
    };
    for (const [list, layer] of [[S.bearing, "panel"], [S.light, "panel"], [S.ins, "envelope"], [S.clad, "envelope"]] as const)
      for (const r of list) for (const q of clipRect(r, keep)) wall(q, kindOf(q, layer, contours, outline), 0, h);
    // a window: the parapet and the head across the whole wall, the frame round the glass, the glass
    for (const o of S.openings) {
      const a0 = o.at - o.c * o.inner, a1 = o.at + o.c * o.outer;
      const rect = (lo: number, hi: number, p: number, q: number): Rect => (o.ax === "h" ? [lo, Math.min(p, q), hi, Math.max(p, q)] : [Math.min(p, q), lo, Math.max(p, q), hi]);
      const mid: XY = o.ax === "h" ? [(o.g0 + o.g1) / 2, (a0 + a1) / 2] : [(a0 + a1) / 2, (o.g0 + o.g1) / 2];
      if (!keep(mid)) continue;
      const full = rect(o.g0, o.g1, a0, a1);
      wall(full, "facade", 0, SILL_M);
      wall(full, "facade", WINDOW_HEAD_M, h);
      const g = o.at + o.c * (o.inner + 0.04);
      const fd = DETAIL_M.frameDepth / 2, fw = DETAIL_M.frame;
      const bar = (r: Rect, y0: number, y1: number) => W.prism([ringOf(r)], y0, y1, D.frame, false);
      bar(rect(o.g0, o.g0 + fw, g - fd, g + fd), SILL_M, WINDOW_HEAD_M);
      bar(rect(o.g1 - fw, o.g1, g - fd, g + fd), SILL_M, WINDOW_HEAD_M);
      bar(rect(o.g0, o.g1, g - fd, g + fd), SILL_M, SILL_M + fw);
      bar(rect(o.g0, o.g1, g - fd, g + fd), WINDOW_HEAD_M - fw, WINDOW_HEAD_M);
      G.prism([ringOf(rect(o.g0 + fw, o.g1 - fw, g - 0.01, g + 0.01))], SILL_M + fw, WINDOW_HEAD_M - fw, D.glass, false);
    }
    // a door: its head over the gap, its leaf standing open as the plan swings it
    const half = data.look.panel / 2;
    for (const d of w.doors[u.apt] ?? []) {
      const horiz = Math.abs(d.a[1] - d.b[1]) < 1e-6;
      const head: Rect = horiz ? [Math.min(d.a[0], d.b[0]), d.a[1] - half, Math.max(d.a[0], d.b[0]), d.a[1] + half] : [d.a[0] - half, Math.min(d.a[1], d.b[1]), d.a[0] + half, Math.max(d.a[1], d.b[1])];
      wall(head, kindOf(head, "panel", contours, outline), DOOR_HEAD_M, h);
      const sh = d.face ?? [0, 0];
      const a: XY = [d.a[0] + sh[0], d.a[1] + sh[1]], b: XY = [d.leaf[0] + sh[0], d.leaf[1] + sh[1]];
      const ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey);
      if (l < 1e-6) continue;
      const nx = (-ey / l) * (DETAIL_M.leaf / 2), ny = (ex / l) * (DETAIL_M.leaf / 2);
      const leaf: XY[] = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
      W.prism([leaf], DETAIL_M.floor, DOOR_HEAD_M - 0.02, D.door, false);
      L.box(leaf, DETAIL_M.floor, DOOR_HEAD_M - 0.02, false, roomLine3D(D.door));
    }
  }
  return { faces: W.out(), glass: G.out(), lines: L.out(), furniture: F.out() };
}

