// The selected apartment at the plan's detail in 3D, look A "Plan on top" (the architect's choice from the drawings;
// ui's EXTENSION_3D level3): what the 2D plan draws at level 3, stood up. The walls are the plan's own (`floorShapes`,
// studio/walls.ts: the panels that carry and the light ones, the insulation and the cladding, with the doors and windows
// cut out), each part the apartment owns a box from the floor to the cut (the storey's height; `cutM` lower for a cut
// through the windows), its sides plain paper, its top the plan's level 3 build-up: the CLT white with the 45 degree
// hatch, the insulation white, the cladding a band, each layer outlined thin, one heavy ink cut line round them all. A
// window: its parapet and its head across the wall (the head in its layers), the glass see-through in a thin frame
// line. A door: its head over the gap, and on the floor the plan's mark (the leaf from the hinge, the quarter swing; the
// entrance in clay-dark), no door standing in it; the entrance's doorway closed by a leaf panel at the wall's outer face.
// Cut below the heads (level3.cut.heightM, 1.5 m): the windows open in the cut (the parapet to the sill, the glass up to
// the cut, its top edge in the cut line), the doorways gaps; the cut outline and the hatch from the walls' parts only.
// The furniture "modelled" (furniture3d.ts: each piece in parts), a part above the cut cut at it, its top hatched.
// Every line is a fat line in px by its class (EXTENSION_3D level3): the cut, the door leaf, the room edge (a darker hue of the
// room), the wall's foot, the corners (only real corners and the openings' jambs, never a seam between two parts of one
// wall), the furniture, the swing and the layers. The floor in each room's face colour (the room colour, or the
// measure's), the furniture's lines on it with a light wash; no ceiling. Pure: no React; three only through build.ts.
import { hover3D, insetPolygon, roomGroup } from "@spatialtimber/ui";
import type { Level3D, Line3D } from "@spatialtimber/ui";
import type { XY } from "../../design/model";
import type { StoreysData } from "../storeysData";
import { floorShapes, outlineOf } from "../../studio/walls";
import type { FloorInput, FloorShapes, Rect } from "../../studio/walls";
import { furnitureOf } from "../../studio/canvasDraw";
import type { DoorMark } from "../../studio/canvasDraw";
import { DOOR_HEAD_M, SILL_M, WINDOW_HEAD_M } from "../storeys";
import type { Colours } from "./colours";
import { Writer, inside, open } from "./build";
import type { ExtLayer } from "./build";
import type { V3 } from "./core";
import { bbox, modelPiece } from "./furniture3d";
import type { Box } from "./furniture3d";

export type WallKind = "facade" | "boundary" | "inner";
/** A wall part's layer of the plan's build-up: the panels (CLT, carrying or light), the insulation, the cladding. */
export type Layer3 = "panel" | "ins" | "clad";
/** A fat line's segments (point pairs) with its pen. */
export type FatLine = { pts: V3[]; colour: string; px: number; opacity: number };
export type DetailStorey = {
  /** the walls, the openings' heads and parapets, the entrance's panel, the floors: opaque, a colour per vertex */
  faces: ExtLayer;
  /** the windows' glass, drawn at detail.glassOpacity */
  glass: ExtLayer;
  /** the CLT tops, drawn with the plan's hatch over their colour (Extension3D's planHatchMaterial) */
  hatched: ExtLayer;
  /** the wash on the furniture's closed pieces, its colour per vertex */
  wash: ExtLayer;
  /** every line, in px: the cut, the layers, the corners, the foot, the openings, the rooms, the furniture, the doors */
  fat: FatLine[];
  /** the door marks drawn (one per door of the plan) and the doors without one, for the tests and the report */
  doors: { drawn: number; skipped: number };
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

/** Whether a point of the floor belongs to the apartment of `outline` (its wall parts and openings): inside it, within
 *  `near` of it, or within `out` of it outside every other apartment (`others`' rings). */
export function keepOf(outline: readonly XY[][], others: readonly XY[][]): (p: XY) => boolean {
  return (p: XY) => {
    if (inRings(p, outline)) return true;
    const d = distRings(p, outline);
    return d <= DETAIL_M.near || (d <= DETAIL_M.out && !inRings(p, others));
  };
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
export function wallsOf(input: FloorInput, data: StoreysData): { shapes: FloorShapes; doors: Record<string, DoorMark[]> } | null {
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
 *  under the cursor (its floor lighter); `cutM` where the walls are cut (the storey's height; lower, the cut goes through
 *  the openings and their heads are left out; by default level3.cut.heightM, null the full height). */
export function buildDetail(data: StoreysData, fi: number, apts: ReadonlySet<string>, c: Colours, h: number, side: number, hover: { apt: string; room: string | null } | null = null, cutM: number | null = c.T.level3.cut.heightM): DetailStorey | null {
  const fl = data.floors[fi];
  if (!fl) return null;
  const units = fl.input.units.filter((u) => apts.has(u.apt) && u.plan);
  if (!units.length) return null;
  const T = c.T;
  const K: Level3D = T.level3;
  void side;
  const top = Math.min(cutM ?? h, h);
  const paper = K.side.paper;
  // the walls' sides paper darkened by up to shadeMax away from the light
  const W = new Writer(K.side.shadeMax), G = new Writer(K.side.shadeMax), Hh = new Writer(K.side.shadeMax), Wa = new Writer(K.side.shadeMax);
  // the fat lines by pen (one drei Line each)
  const pens = new Map<string, FatLine>();
  const pen = (p: Line3D) => {
    const k = `${p.colour}|${p.px}|${p.opacity}`;
    let x = pens.get(k);
    if (!x) pens.set(k, (x = { pts: [], colour: p.colour, px: p.px, opacity: p.opacity }));
    return x;
  };
  const seg = (L: FatLine, a: V3, b: V3) => { if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 1e-6) L.pts.push(a, b); };
  const ringAt = (L: FatLine, r: readonly XY[], y: number) => { const o = open(r); o.forEach((p, i) => { const q = o[(i + 1) % o.length]; seg(L, [p[0], y, p[1]], [q[0], y, q[1]]); }); };
  const up = (L: FatLine, p: XY, y0: number, y1: number) => { if (y1 - y0 > 1e-6) seg(L, [p[0], y0, p[1]], [p[0], y1, p[1]]); };
  let drawn = 0, skipped = 0;
  const w = wallsOf(fl.input, data);
  const others = fl.input.units.filter((u) => !apts.has(u.apt)).flatMap((u) => u.rings);
  const topOf = (l: Layer3) => (l === "panel" ? K.cut.clt : l === "ins" ? K.cut.insulation : K.cut.cladding);
  for (const u of units) {
    const outline = u.rings;
    const keep = keepOf(outline, others);
    // the floor: each room in its face colour (the room's, or the measure's), the one under the cursor lighter; its edge
    // just inside the walls in a darker hue of its own colour (the room's line on the grid lies under them)
    const inset = Math.max(0, data.look.panel) / 2 + 0.02;
    for (const r of u.plan!.rooms) {
      const col0 = c.room(u.apt, { key: r.key, type: r.type }).col;
      const col = hover?.apt === u.apt && hover.room === r.key ? hover3D(col0, T.hover) : col0;
      W.flat(r.rings, DETAIL_M.floor, col);
      const rp = pen({ px: K.roomEdge.px, colour: T.roomLine[roomGroup(r.type)], opacity: K.roomEdge.opacity });
      for (const ring of r.rings) { const o = open(ring); if (o.length >= 3) ringAt(rp, insetPolygon(o as [number, number][], inset) as XY[], DETAIL_M.floor + 0.004); }
    }
    // the furniture "drawn": its lines on the floor, a light wash on its closed pieces; "modelled": each piece in parts
    // (furniture3d.ts) with their edges and the symbol's detail lines on their tops; a part above the cut cut at it, its
    // top hatched as the walls' CLT, its edges the ordinary ones
    const F3 = K.furniture;
    const fpen = pen(F3.line);
    if (F3.style === "modelled") {
      const be = pen(F3.block.edge), dl = pen(F3.block.detail);
      const roomBox = (at: XY): Box => {
        const r = u.plan!.rooms.find((x) => inRings(at, x.rings)) ?? null;
        return bbox(open((r?.rings ?? outline)[0]));
      };
      for (const pc of furnitureOf(u.plan!)) {
        const all = pc.lines.filter((l) => l.closed && Array.isArray(l.points) && l.points.length >= 3).flatMap((l) => l.points);
        if (!all.length) continue;
        const b = bbox(all);
        for (const q of modelPiece(pc, roomBox([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]))) {
          const y0 = Math.max(q.y0, DETAIL_M.floor);
          if (y0 >= top - 0.005) continue;
          const cut = q.y1 > top - 0.005;
          const y1 = Math.min(q.y1, top - 0.005);
          W.prism([q.ring], y0, y1, F3.block.side, y0 > DETAIL_M.floor, cut ? K.cut.clt : F3.block.top);
          if (cut) Hh.flat([q.ring], y1 + 0.002, K.cut.clt);
          ringAt(be, q.ring, y1 + 0.002);
          if (y0 > DETAIL_M.floor + 1e-6) ringAt(be, q.ring, y0);
          // a curved part (the WC's bowl) keeps its rings only: no edge up its facets
          if (!q.smooth) for (const p of cornersOf(q.ring)) up(be, p, y0, y1);
          for (const l of q.lines) if (Math.max(l.y, l.yb ?? l.y) < top - 0.005) seg(dl, [l.a[0], l.y, l.a[1]], [l.b[0], l.yb ?? l.y, l.b[1]]);
        }
      }
    }
    else for (const pc of furnitureOf(u.plan!)) {
      const fy = DETAIL_M.furniture as number;
      for (const l of pc.lines) {
        const pts = l.points;
        if (!Array.isArray(pts) || pts.length < 2) continue;
        if (l.closed && pts.length >= 3 && F3.wash > 0) Wa.flat([pts as XY[]], DETAIL_M.furniture - 0.004, F3.line.colour);
        for (let i = 0; i + 1 < pts.length + (l.closed ? 1 : 0); i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          seg(fpen, [a[0], fy, a[1]], [b[0], fy, b[1]]);
        }
      }
    }
    if (!w) continue;
    const S = w.shapes;
    // the walls' parts: boxes from y0 to y1 with plain sides; a part reaching the cut gets its layer's top (the CLT's
    // hatched) and joins the cut's outline and its layer's
    const tops: Rect[] = [];
    const layerTops: Record<Layer3, Rect[]> = { panel: [], ins: [], clad: [] };
    const part = (r: Rect, layer: Layer3 | null, y0: number, y1: number) => {
      if (y1 - y0 < 1e-6) return;
      const ring = ringOf(r);
      const atCut = y1 >= top - 1e-6;
      W.prism([ring], y0, y1, paper, false, atCut && layer ? topOf(layer) : paper);
      if (!atCut || !layer) return;
      if (layer === "panel") Hh.flat([ring], y1 + 0.002, K.cut.clt);
      tops.push(r);
      layerTops[layer].push(r);
    };
    for (const [list, layer] of [[S.bearing, "panel"], [S.light, "panel"], [S.ins, "ins"], [S.clad, "clad"]] as const)
      for (const r of list) for (const q of clipRect(r, keep)) part(q, layer, 0, top);
    // a window: the parapet and the head across the whole wall (the head in its layers), the glass in a thin frame
    const wins: Rect[] = [];
    const ins = Math.max(0, data.look.insulation);
    for (const o of S.openings) {
      const a0 = o.at - o.c * o.inner, a1 = o.at + o.c * o.outer;
      const rect = (lo: number, hi: number, p: number, q: number): Rect => (o.ax === "h" ? [lo, Math.min(p, q), hi, Math.max(p, q)] : [Math.min(p, q), lo, Math.max(p, q), hi]);
      const mid: XY = o.ax === "h" ? [(o.g0 + o.g1) / 2, (a0 + a1) / 2] : [(a0 + a1) / 2, (o.g0 + o.g1) / 2];
      if (!keep(mid)) continue;
      const full = rect(o.g0, o.g1, a0, a1);
      wins.push(full);
      part(full, null, 0, Math.min(SILL_M, top));
      if (top > WINDOW_HEAD_M) {
        const p0 = o.at - o.c * o.inner, p1 = o.at + o.c * o.inner, i1 = o.at + o.c * (o.inner + ins), c1 = a1;
        part(rect(o.g0, o.g1, p0, p1), "panel", WINDOW_HEAD_M, top);
        if (Math.abs(i1 - p1) > 1e-6) part(rect(o.g0, o.g1, p1, i1), "ins", WINDOW_HEAD_M, top);
        if (Math.abs(c1 - i1) > 1e-6) part(rect(o.g0, o.g1, i1, c1), "clad", WINDOW_HEAD_M, top);
      }
      // below the window's head the cut goes through the window: no head, the glass up to the cut, its top edge in the cut line
      const g = o.at + o.c * (o.inner + 0.04), fw = DETAIL_M.frame;
      const low = top < WINDOW_HEAD_M - 1e-6;
      const y1 = low ? top : WINDOW_HEAD_M - fw;
      if (y1 > SILL_M + fw) {
        G.prism([ringOf(rect(o.g0 + fw, o.g1 - fw, g - 0.01, g + 0.01))], SILL_M + fw, y1, K.glass.colour, false);
        const P = (s: number): XY => (o.ax === "h" ? [s, g] : [g, s]);
        const F = pen(K.frame);
        const A = P(o.g0 + fw), B = P(o.g1 - fw);
        seg(F, [A[0], SILL_M + fw, A[1]], [B[0], SILL_M + fw, B[1]]);
        if (low) seg(pen(K.cut.outline), [A[0], top + 0.003, A[1]], [B[0], top + 0.003, B[1]]);
        else if (y1 < top - 1e-6) seg(F, [A[0], y1, A[1]], [B[0], y1, B[1]]);
        up(F, A, SILL_M + fw, y1);
        up(F, B, SILL_M + fw, y1);
      }
    }
    // a door: its head over the gap; on the floor the plan's mark: the leaf from the hinge, the quarter swing from the
    // leaf's free end to the other end of the opening (the entrance in its own colour); the entrance's doorway closed by a
    // leaf panel at the wall's outer face
    const heads: Rect[] = [];
    const half = data.look.panel / 2;
    for (const d of w.doors[u.apt] ?? []) {
      const horiz = Math.abs(d.a[1] - d.b[1]) < 1e-6;
      const head: Rect = horiz ? [Math.min(d.a[0], d.b[0]), d.a[1] - half, Math.max(d.a[0], d.b[0]), d.a[1] + half] : [d.a[0] - half, Math.min(d.a[1], d.b[1]), d.a[0] + half, Math.max(d.a[1], d.b[1])];
      const real = Math.abs(head[2] - head[0]) > 1e-6 && Math.abs(head[3] - head[1]) > 1e-6;
      if (real) {
        heads.push(head);
        part(head, "panel", DOOR_HEAD_M, top);
        if (d.entrance) {
          const pr = entrancePanel(head, horiz, outline);
          const E3 = K.door.entrance;
          W.prism([ringOf(pr)], DETAIL_M.floor, Math.min(DOOR_HEAD_M, top) - 0.005, darken(paper, E3.panelDarken), false);
          const F = pen(E3.panelEdge);
          ringAt(F, ringOf(pr), Math.min(DOOR_HEAD_M, top) - 0.004);
          for (const p of ringOf(pr)) up(F, p, DETAIL_M.floor, Math.min(DOOR_HEAD_M, top) - 0.005);
        }
      }
      const mark = doorMark(d);
      if (!mark) { skipped++; continue; }
      drawn++;
      const y = DETAIL_M.furniture + 0.002;
      const D3 = K.door;
      seg(pen(d.entrance ? { ...D3.leaf, colour: D3.entrance.colour, px: D3.entrance.leafPx } : D3.leaf), [mark.leaf[0][0], y, mark.leaf[0][1]], [mark.leaf[1][0], y, mark.leaf[1][1]]);
      const sp = pen(d.entrance ? { ...D3.swing, colour: D3.entrance.colour } : D3.swing);
      for (let i = 0; i + 1 < mark.swing.length; i++) seg(sp, [mark.swing[i][0], y, mark.swing[i][1]], [mark.swing[i + 1][0], y, mark.swing[i + 1][1]]);
    }
    // the edges, from the walls' outline (the union of the parts reaching the cut), never from each part: the cut line
    // round it, each layer's outline on the tops; the corners at its corners only, floor to cut; the foot along it
    // (not across a doorway); at the openings the sill and head lines round their rects and the jambs
    const cut = outlineOf(tops).faces;
    for (const r of cut) ringAt(pen(K.cut.outline), r, top + 0.003);
    for (const l of ["panel", "ins", "clad"] as const) for (const r of outlineOf(layerTops[l]).faces) ringAt(pen(K.cut.layerLine), r, top + 0.0025);
    const E = pen(K.side.corner), Fo = pen(K.side.foot), O = pen(K.side.opening);
    const doorways = heads.map((r) => ({ r, ax: Math.abs(r[2] - r[0]) >= Math.abs(r[3] - r[1]) ? ("h" as const) : ("v" as const) }));
    for (const r of cut) {
      const o = open(r);
      o.forEach((p, i) => {
        up(E, p, 0, top);
        const q = o[(i + 1) % o.length];
        for (const [s0, s1] of footRuns(p, q, doorways)) seg(Fo, [s0[0], 0.004, s0[1]], [s1[0], 0.004, s1[1]]);
      });
    }
    for (const x of wins) {
      const R = ringOf(x);
      ringAt(O, R, Math.min(SILL_M, top));
      if (top < WINDOW_HEAD_M - 1e-6) {
        // the cut through the window: the parapet's long faces meet the ground (its ends are the walls' ends, the cut's
        // corners draw them)
        const [x0, y0, x1, y1] = [Math.min(x[0], x[2]), Math.min(x[1], x[3]), Math.max(x[0], x[2]), Math.max(x[1], x[3])];
        const along = x1 - x0 >= y1 - y0;
        for (const [a, b] of along ? [[[x0, y0], [x1, y0]], [[x0, y1], [x1, y1]]] : [[[x0, y0], [x0, y1]], [[x1, y0], [x1, y1]]]) seg(Fo, [a[0], 0.004, a[1]], [b[0], 0.004, b[1]]);
        continue;
      }
      if (top > WINDOW_HEAD_M) ringAt(O, R, WINDOW_HEAD_M);
      for (const p of R) {
        up(O, p, 0, Math.min(SILL_M, top));
        up(E, p, SILL_M, Math.min(WINDOW_HEAD_M, top));
        if (top > WINDOW_HEAD_M) up(O, p, WINDOW_HEAD_M, top);
      }
    }
    for (const { r: x, ax } of doorways) {
      // below the door's head the doorway is a gap in the cut: its sides are the walls' ends, drawn with the cut's corners
      if (top <= DOOR_HEAD_M + 1e-6) continue;
      const R = ringOf(x);
      if (top > DOOR_HEAD_M) ringAt(O, R, DOOR_HEAD_M);
      for (const p of R) {
        up(E, p, 0, Math.min(DOOR_HEAD_M, top));
        if (top > DOOR_HEAD_M) up(O, p, DOOR_HEAD_M, top);
      }
      // the threshold's ends: the jambs' foot across the wall
      const [x0, y0, x1, y1] = [Math.min(x[0], x[2]), Math.min(x[1], x[3]), Math.max(x[0], x[2]), Math.max(x[1], x[3])];
      if (ax === "h") { seg(Fo, [x0, 0.004, y0], [x0, 0.004, y1]); seg(Fo, [x1, 0.004, y0], [x1, 0.004, y1]); }
      else { seg(Fo, [x0, 0.004, y0], [x1, 0.004, y0]); seg(Fo, [x0, 0.004, y1], [x1, 0.004, y1]); }
    }
  }
  return { faces: W.out(), glass: G.out(), hatched: Hh.out(), wash: Wa.out(), fat: [...pens.values()].filter((x) => x.pts.length > 1), doors: { drawn, skipped } };
}

/** The entrance's leaf panel: a 4 cm slab inside the doorway's head rect `r`, on the face away from the apartment. */
export function entrancePanel(r: Rect, horiz: boolean, outline: readonly XY[][]): Rect {
  const [x0, y0, x1, y1] = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  const t = DETAIL_M.leaf;
  if (horiz) {
    const lowOut = !inRings([(x0 + x1) / 2, y0 - 0.1], outline);
    return lowOut ? [x0, y0, x1, y0 + t] : [x0, y1 - t, x1, y1];
  }
  const lowOut = !inRings([x0 - 0.1, (y0 + y1) / 2], outline);
  return lowOut ? [x0, y0, x0 + t, y1] : [x1 - t, y0, x1, y1];
}

/** The runs of the outline's edge p-q outside the doorways (a doorway's long side lying on it): where the wall's foot
 *  is drawn. */
export function footRuns(p: XY, q: XY, doorways: readonly { r: Rect; ax: "h" | "v" }[]): [XY, XY][] {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (L < 1e-9) return [];
  const u: XY = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
  const horiz = Math.abs(u[1]) < 1e-9, vert = Math.abs(u[0]) < 1e-9;
  const gaps: [number, number][] = [];
  for (const { r, ax } of doorways) {
    const [x0, y0, x1, y1] = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
    if (horiz && ax === "h" && (Math.abs(p[1] - y0) < 1e-4 || Math.abs(p[1] - y1) < 1e-4)) gaps.push([(x0 - p[0]) * u[0], (x1 - p[0]) * u[0]]);
    if (vert && ax === "v" && (Math.abs(p[0] - x0) < 1e-4 || Math.abs(p[0] - x1) < 1e-4)) gaps.push([(y0 - p[1]) * u[1], (y1 - p[1]) * u[1]]);
  }
  const g = gaps.map(([a, b]) => [Math.max(0, Math.min(a, b)), Math.min(L, Math.max(a, b))] as [number, number]).filter(([a, b]) => b - a > 1e-6).sort((a, b) => a[0] - b[0]);
  const out: [XY, XY][] = [];
  let s = 0;
  const at = (t: number): XY => [p[0] + u[0] * t, p[1] + u[1] * t];
  for (const [a, b] of g) { if (a - s > 1e-6) out.push([at(s), at(a)]); s = Math.max(s, b); }
  if (L - s > 1e-6) out.push([at(s), at(L)]);
  return out;
}

/** A door's mark on the floor as the plan draws it: the leaf from the hinge `a` (shifted onto the wall's face as the plan
 *  shifts it) to its free end, swung 90 degrees, and the quarter swing from there to the opening's other end; null for a
 *  door of no width (its gap closed by the clearance at its ends). */
export function doorMark(d: Pick<DoorMark, "a" | "b" | "leaf" | "face" | "width">): { leaf: [XY, XY]; swing: XY[] } | null {
  const sh = d.face ?? [0, 0];
  const a: XY = [d.a[0] + sh[0], d.a[1] + sh[1]], l: XY = [d.leaf[0] + sh[0], d.leaf[1] + sh[1]], b: XY = [d.b[0] + sh[0], d.b[1] + sh[1]];
  const r = Math.hypot(l[0] - a[0], l[1] - a[1]);
  if (r < 1e-3) return null;
  const t0 = Math.atan2(l[1] - a[1], l[0] - a[0]);
  let t1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
  while (t1 - t0 > Math.PI) t1 -= 2 * Math.PI;
  while (t1 - t0 < -Math.PI) t1 += 2 * Math.PI;
  const n = 12;
  const swing: XY[] = Array.from({ length: n + 1 }, (_, i) => { const t = t0 + ((t1 - t0) * i) / n; return [a[0] + Math.cos(t) * r, a[1] + Math.sin(t) * r] as XY; });
  return { leaf: [a, l], swing };
}

/** A colour darkened toward black by `k` (0..1), as the drawing darkens the entrance's panel. */
export function darken(hex: string, k: number): string {
  return "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** The corners of a part's outline: the vertices where it turns by more than 30 degrees (a curved bowl keeps its few
 *  real corners, not a line at every vertex). */
export function cornersOf(r: readonly XY[]): XY[] {
  const o = open(r);
  return o.filter((p, i) => {
    const a = o[(i - 1 + o.length) % o.length], b = o[(i + 1) % o.length];
    const u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]];
    const lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
    if (lu < 1e-9 || lv < 1e-9) return false;
    return Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)))) > Math.PI / 6;
  });
}

/** The hover preview while apartments are selected (context K3): the apartment under the pointer, when it is not one
 *  of those at detail and has an interior, shown at the same detail until the pointer leaves it; else null. */
export function previewOf(data: Pick<StoreysData, "model">, k3: boolean, hoverApt: string | null, detailed: ReadonlySet<string>): string | null {
  return k3 && hoverApt && !detailed.has(hoverApt) && data.model.shown[hoverApt]?.drawing ? hoverApt : null;
}

/** The colours of a preview: `C` with it among the selected (its rooms in the room colours), each a lighter hue
 *  (ui's hover3D at the theme's hover), so it tells itself apart from the selected apartment. */
export function previewColours(C: Colours, withIt: Colours): Colours {
  return { ...withIt, room: (apt, r) => { const f = withIt.room(apt, r); return { ...f, col: hover3D(f.col, C.T.hover) }; } };
}
