// The selected apartment at the plan's detail in 3D (the architect, 2026-12-15, point 6; ui's EXTENSION_3D detail): what
// the 2D plan draws at its furniture level, stood up. The walls are the plan's own (`floorShapes`, studio/walls.ts: the
// panels that carry and the light ones, the insulation and the cladding, with the doors and windows cut out), each part
// that belongs to the apartment a box of the storey's height, its sides in the colour of its kind (facade, boundary,
// inner) and its cut top in `cutTop`, so from above it reads as the plan. A window: its parapet and its head across the
// wall, a frame round the glass, the glass see-through. A door: its head over the gap and, on the floor, the plan's door
// mark (the leaf from the hinge, the quarter swing; the entrance in clay-dark), no door standing in it. The edges come
// from the walls' outline, not from each part: the cut line round their tops, the verticals at its corners and at the
// openings' jambs, no seam where two parts of one wall meet. The floor in each room's face colour (the room colour, or
// the measure's), the furniture's lines on it; no ceiling. How it is drawn is a DetailStyle (`defaultStyle`: ui's
// EXTENSION_3D; proto.ts: the looks proposed for the design artifact). Pure: no React; three only through build.ts.
import { hover3D, insetPolygon, roomLine3D } from "@spatialtimber/ui";
import type { Extension3DTheme } from "@spatialtimber/ui";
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

export type WallKind = "facade" | "boundary" | "inner";
export type Furn3D = "plan" | "blocks" | "both";
/** A fat line (px, as the apartment's dash): its colour (null: a darker hue of the face it edges), width, opacity. */
export type Pen = { colour: string | null; px: number; opacity: number };
/** How the detail model is drawn. */
export type DetailStyle = {
  furn: Furn3D;
  /** a wall's side by its kind; a part's top by its layer (null: the hatched CLT top, `hatch`) */
  side: (kind: WallKind) => string;
  top: (layer: "clt" | "light" | "ins" | "clad" | "other") => string | null;
  /** the CLT tops: a background with a 45 degree hatch (metres) */
  hatch: { bg: string; line: string; pitchM: number; widthM: number } | null;
  floor: (col: string) => string;
  /** the cut line round the walls' tops; the edges at the outline's corners and the openings; the apartment's
   *  silhouette; the rooms' edges on the floor (null: none) */
  cut: Pen | null;
  corners: Pen;
  silhouette: Pen | null;
  rooms: Pen | null;
  /** the furniture's lines, the wash on its closed pieces, the blocks' faces and their heights by the piece's name */
  furniture: Pen;
  wash: { colour: string; opacity: number } | null;
  block: string;
  height?: (name: string, area: number) => number;
  /** the door marks on the floor: the leaf heavier than the swing; the entrance in its own colour */
  leaf: Pen;
  swing: Pen;
  entrance: string;
};
/** A fat line's segments (point pairs) with its pen's colour resolved. */
export type FatLine = { pts: V3[]; colour: string; px: number; opacity: number };
export type DetailStorey = {
  /** the walls, the openings' frames and heads, the floors, the blocks: opaque, a colour per vertex */
  faces: ExtLayer;
  /** the windows' glass, drawn at detail.glassOpacity */
  glass: ExtLayer;
  /** the CLT tops of a hatched style (DetailStyle.hatch), a colour per vertex (the background) */
  hatched: ExtLayer;
  /** the wash on the furniture's closed pieces (DetailStyle.wash), its colour per vertex */
  wash: ExtLayer;
  /** every line, in px: the cut, the corners, the silhouette, the rooms, the furniture, the doors */
  fat: FatLine[];
  /** the door marks drawn (one per door of the plan) and the doors without one, for the tests and the report */
  doors: { drawn: number; skipped: number };
};

/** A ui CSS token of the plan in the light theme (a six digit hex), or "" without a page (the tests). The level 3
 *  model is card on either ground (ui's EXTENSION_3D detail), so it takes the plan's light values in both themes: the
 *  tokens as the page's plain :root rule sets them (the dark theme overrides them on :root[data-theme=dark]). */
export function cssVar(name: string): string {
  if (typeof document === "undefined") return "";
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const r of Array.from(rules)) {
      if (!(r instanceof CSSStyleRule) || r.selectorText.trim() !== ":root") continue;
      const v = r.style.getPropertyValue(name).trim();
      if (/^#[0-9a-fA-F]{6}$/.test(v)) return v.toUpperCase();
    }
  }
  return "";
}

/** The style of ui's EXTENSION_3D: walls by kind with their cut tops, edges a darker hue of the wall, the furniture in
 *  its ink at its opacity, the door marks in ink, the entrance in the plan's clay-dark (ui's --st-plan-entrance token,
 *  --st-clay-dark; without a page in ink). */
export function defaultStyle(T: Extension3DTheme, furn: Furn3D = "plan", entrance: string = cssVar("--st-clay-dark") || T.detail.furniture): DetailStyle {
  const D = T.detail;
  return {
    furn,
    side: (k) => D.wall[k],
    top: () => D.cutTop,
    hatch: null,
    floor: (c) => c,
    cut: { colour: roomLine3D(D.wall.inner), px: 1, opacity: 1 },
    corners: { colour: null, px: 1, opacity: 1 },
    silhouette: null,
    rooms: null,
    furniture: { colour: D.furniture, px: 1, opacity: D.furnitureOpacity },
    wash: null,
    block: D.wall.inner,
    leaf: { colour: D.furniture, px: 1.4, opacity: 0.85 },
    swing: { colour: D.furniture, px: 0.75, opacity: 0.6 },
    entrance,
  };
}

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
 *  under the cursor (its floor lighter); `style` how it is drawn. */
export function buildDetail(data: StoreysData, fi: number, apts: ReadonlySet<string>, c: Colours, h: number, side: number, hover: { apt: string; room: string | null } | null = null, style: DetailStyle = defaultStyle(c.T)): DetailStorey | null {
  const fl = data.floors[fi];
  if (!fl) return null;
  const units = fl.input.units.filter((u) => apts.has(u.apt) && u.plan);
  if (!units.length) return null;
  const T: Extension3DTheme = c.T;
  const D = T.detail;
  const S0 = style;
  const contours = fl.input.contours;
  const W = new Writer(side), G = new Writer(side), Hh = new Writer(side), Wa = new Writer(side);
  // the fat lines by pen (one drei Line each)
  const pens = new Map<string, FatLine>();
  const pen = (p: Pen, edgeOf: string) => {
    const colour = p.colour ?? roomLine3D(edgeOf);
    const k = `${colour}|${p.px}|${p.opacity}`;
    let x = pens.get(k);
    if (!x) pens.set(k, (x = { pts: [], colour, px: p.px, opacity: p.opacity }));
    return x;
  };
  const seg = (L: FatLine, a: V3, b: V3) => { if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 1e-6) L.pts.push(a, b); };
  const ringAt = (L: FatLine, r: readonly XY[], y: number) => { const o = open(r); o.forEach((p, i) => { const q = o[(i + 1) % o.length]; seg(L, [p[0], y, p[1]], [q[0], y, q[1]]); }); };
  let drawn = 0, skipped = 0;
  const w = wallsOf(fl.input, data);
  const others = fl.input.units.filter((u) => !apts.has(u.apt)).flatMap((u) => u.rings);
  for (const u of units) {
    const outline = u.rings;
    const keep = keepOf(outline, others);
    // the floor: each room in its face colour (the room's, or the measure's), the one under the cursor lighter; its edges
    // just inside the walls (the room's line on the grid lies under them)
    const inset = Math.max(0, data.look.panel) / 2 + 0.02;
    for (const r of u.plan!.rooms) {
      const f = c.room(u.apt, { key: r.key, type: r.type });
      const col0 = S0.floor(f.col);
      const col = hover?.apt === u.apt && hover.room === r.key ? hover3D(col0, T.hover) : col0;
      W.flat(r.rings, DETAIL_M.floor, col);
      if (S0.rooms) for (const ring of r.rings) { const o = open(ring); if (o.length >= 3) ringAt(pen(S0.rooms, col0), insetPolygon(o as [number, number][], inset) as XY[], DETAIL_M.floor + 0.004); }
    }
    // the furniture: its lines on the floor (and the wash on its closed pieces), or its closed pieces as blocks
    const fl0 = DETAIL_M.furniture;
    const fpen = pen(S0.furniture, S0.block);
    for (const pc of furnitureOf(u.plan!)) {
      const closed = pc.lines.filter((l) => l.closed && Array.isArray(l.points) && l.points.length >= 3);
      const big = closed.map((l) => ({ l, a: Math.abs(polyArea(l.points)) })).sort((x, y) => y.a - x.a)[0];
      let y: number = fl0;
      if (S0.furn !== "plan" && big && S0.height) {
        y = S0.height(pc.name ?? "", big.a);
        W.prism([big.l.points as XY[]], DETAIL_M.floor, y, S0.block, false);
        const e = pen(S0.corners, S0.block);
        ringAt(e, big.l.points as XY[], y + 0.002);
        ringAt(e, big.l.points as XY[], DETAIL_M.floor + 0.002);
        for (const p of open(big.l.points as XY[])) seg(e, [p[0], DETAIL_M.floor, p[1]], [p[0], y, p[1]]);
        if (S0.furn === "blocks") continue;
        y += 0.004;
      }
      if (S0.wash && S0.furn === "plan") for (const l of closed) Wa.flat([l.points as XY[]], fl0 - 0.004, S0.wash.colour);
      for (const l of pc.lines) {
        const pts = l.points;
        if (!Array.isArray(pts) || pts.length < 2) continue;
        for (let i = 0; i + 1 < pts.length + (l.closed ? 1 : 0); i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          seg(fpen, [a[0], y, a[1]], [b[0], y, b[1]]);
        }
      }
    }
    if (!w) continue;
    const S = w.shapes;
    // the walls' parts: the boxes, their tops by layer; the parts reaching the top (for the cut line) and the bodies
    const tops: Rect[] = [], bodies: Rect[] = [];
    const part = (r: Rect, kind: WallKind, layer: "clt" | "light" | "ins" | "clad" | "other", y0: number, y1: number) => {
      const ring = ringOf(r);
      const t = S0.top(layer);
      W.prism([ring], y0, y1, S0.side(kind), false, t ?? S0.side(kind));
      if (t === null && S0.hatch && y1 >= h - 1e-6) Hh.flat([ring], y1 + 0.002, S0.hatch.bg);
      if (y1 >= h - 1e-6) tops.push(r);
    };
    for (const [list, layer] of [[S.bearing, "clt"], [S.light, "light"], [S.ins, "ins"], [S.clad, "clad"]] as const)
      for (const r of list)
        for (const q of clipRect(r, keep)) {
          part(q, kindOf(q, layer === "ins" || layer === "clad" ? "envelope" : "panel", contours, outline), layer, 0, h);
          bodies.push(q);
        }
    // a window: the parapet and the head across the whole wall, the frame round the glass, the glass
    const wins: Rect[] = [];
    for (const o of S.openings) {
      const a0 = o.at - o.c * o.inner, a1 = o.at + o.c * o.outer;
      const rect = (lo: number, hi: number, p: number, q: number): Rect => (o.ax === "h" ? [lo, Math.min(p, q), hi, Math.max(p, q)] : [Math.min(p, q), lo, Math.max(p, q), hi]);
      const mid: XY = o.ax === "h" ? [(o.g0 + o.g1) / 2, (a0 + a1) / 2] : [(a0 + a1) / 2, (o.g0 + o.g1) / 2];
      if (!keep(mid)) continue;
      const full = rect(o.g0, o.g1, a0, a1);
      wins.push(full);
      part(full, "facade", "other", 0, SILL_M);
      part(full, "facade", "other", WINDOW_HEAD_M, h);
      const g = o.at + o.c * (o.inner + 0.04);
      const fd = DETAIL_M.frameDepth / 2, fw = DETAIL_M.frame;
      const bar = (r: Rect, y0: number, y1: number) => W.prism([ringOf(r)], y0, y1, D.frame, false);
      bar(rect(o.g0, o.g0 + fw, g - fd, g + fd), SILL_M, WINDOW_HEAD_M);
      bar(rect(o.g1 - fw, o.g1, g - fd, g + fd), SILL_M, WINDOW_HEAD_M);
      bar(rect(o.g0, o.g1, g - fd, g + fd), SILL_M, SILL_M + fw);
      bar(rect(o.g0, o.g1, g - fd, g + fd), WINDOW_HEAD_M - fw, WINDOW_HEAD_M);
      G.prism([ringOf(rect(o.g0 + fw, o.g1 - fw, g - 0.01, g + 0.01))], SILL_M + fw, WINDOW_HEAD_M - fw, D.glass, false);
    }
    // a door: its head over the gap; on the floor the plan's mark: the leaf from the hinge, the quarter swing from the
    // leaf's free end to the other end of the opening (the entrance in its own colour)
    const heads: Rect[] = [];
    const half = data.look.panel / 2;
    for (const d of w.doors[u.apt] ?? []) {
      const horiz = Math.abs(d.a[1] - d.b[1]) < 1e-6;
      const head: Rect = horiz ? [Math.min(d.a[0], d.b[0]), d.a[1] - half, Math.max(d.a[0], d.b[0]), d.a[1] + half] : [d.a[0] - half, Math.min(d.a[1], d.b[1]), d.a[0] + half, Math.max(d.a[1], d.b[1])];
      if (Math.abs(head[2] - head[0]) > 1e-6 && Math.abs(head[3] - head[1]) > 1e-6) {
        part(head, kindOf(head, "panel", contours, outline), "clt", DOOR_HEAD_M, h);
        heads.push(head);
      }
      const mark = doorMark(d);
      if (!mark) { skipped++; continue; }
      drawn++;
      const y = DETAIL_M.furniture + 0.002;
      const lp = d.entrance ? { ...S0.leaf, colour: S0.entrance } : S0.leaf, sp = d.entrance ? { ...S0.swing, colour: S0.entrance } : S0.swing;
      seg(pen(lp, S0.block), [mark.leaf[0][0], y, mark.leaf[0][1]], [mark.leaf[1][0], y, mark.leaf[1][1]]);
      const L = pen(sp, S0.block);
      for (let i = 0; i + 1 < mark.swing.length; i++) seg(L, [mark.swing[i][0], y, mark.swing[i][1]], [mark.swing[i + 1][0], y, mark.swing[i + 1][1]]);
    }
    // the edges from the walls' outline: the cut line round the tops; the verticals at the bodies' corners (a corner of
    // the cut too: floor to top; else a jamb: the window's sill to its head, the door's floor to its head); the
    // openings' sill and head lines
    const top = outlineOf(tops).faces;
    if (S0.cut) for (const r of top) ringAt(pen(S0.cut, S0.side("inner")), r, h + 0.003);
    const cornersTop = new Set(top.flatMap((r) => open(r).map(key)));
    const E = pen(S0.corners, S0.side("inner"));
    const within = (p: XY, r: Rect) => p[0] >= Math.min(r[0], r[2]) - 1e-4 && p[0] <= Math.max(r[0], r[2]) + 1e-4 && p[1] >= Math.min(r[1], r[3]) - 1e-4 && p[1] <= Math.max(r[1], r[3]) + 1e-4;
    for (const r of outlineOf(bodies).faces)
      for (const p of open(r)) {
        let y0 = 0, y1 = h;
        if (!cornersTop.has(key(p))) {
          if (wins.some((x) => within(p, x))) [y0, y1] = [SILL_M, WINDOW_HEAD_M];
          else if (heads.some((x) => within(p, x))) [y0, y1] = [0, DOOR_HEAD_M];
        }
        seg(E, [p[0], y0, p[1]], [p[0], y1, p[1]]);
      }
    for (const x of wins) { ringAt(E, ringOf(x), SILL_M); ringAt(E, ringOf(x), WINDOW_HEAD_M); }
    for (const x of heads) ringAt(E, ringOf(x), DOOR_HEAD_M);
    // the apartment's silhouette: the outer loops of the cut, at the top and the foot, and down their corners
    if (S0.silhouette) {
      const P = pen(S0.silhouette, S0.side("inner"));
      for (const r of top) {
        if (polyArea(r) <= 0) continue;
        ringAt(P, r, h + 0.004);
        ringAt(P, r, 0.004);
        for (const p of open(r)) seg(P, [p[0], 0, p[1]], [p[0], h, p[1]]);
      }
    }
  }
  return { faces: W.out(), glass: G.out(), hatched: Hh.out(), wash: Wa.out(), fat: [...pens.values()].filter((x) => x.pts.length > 1), doors: { drawn, skipped } };
}

const key = (p: XY) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
function polyArea(r: readonly XY[]): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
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
