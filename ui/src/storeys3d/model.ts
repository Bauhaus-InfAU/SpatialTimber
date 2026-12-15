// The 3D storeys' geometry, without three (so it is tested in node and the component only uploads arrays): per level
// the slab cells and the walls as triangles, positions in three's frame (x east, y up, z = -y of the plan), colours as
// sRGB hex per piece. Asked by the Structure Check (walls edited in 2D, seen in 3D beside it); the
// data is PlanLoad's, so 2D and 3D read one result alike.
import { LOAD_CELL_M, UTIL_OVER_HATCH, utilColour } from "../planLoad";
import type { LoadStorey, LoadWall } from "../planLoad";
import { WALL_M } from "../planGeom";
import { coreLandings, corePlan } from "../planGeom";
import type { CoreType, Pt } from "../planGeom";

/** How the storeys look, as material settings. The four presets are the Structure Check's looks A to D (its canvas,
 *  proposal 3); "walls" (C) is the default. */
export type Look3D = {
  /** load: every cell in the ramp; plain: the slab grey, nothing on it; over: grey, only cells over capacity hatched;
   *  hard: grey and see-through, the ramp only where a cell works over `hardFrom` */
  slab: "load" | "plain" | "over" | "hard";
  /** load: walls in the ramp (over capacity hatched); white: a white model; plain: the slab's quiet grey (the Structure
   *  Check, 2026-12-15: walls not coloured while the slab is); line: walls as coloured lines only */
  walls: "load" | "white" | "plain" | "line";
  /** the slab's opacity (1 solid) */
  slabOpacity: number;
  /** the walls' opacity (default 1, solid); below 1 the slab reads through them (the Structure Check, 2026-12-15:
   *  the walls not in focus, "plain", at 0.3) */
  wallOpacity?: number;
  /** with slab "hard": from which utilisation a cell shows its colour */
  hardFrom: number;
};
export const LOOKS_3D = {
  load: { slab: "load", walls: "load", slabOpacity: 1, hardFrom: 0 },
  model: { slab: "load", walls: "white", slabOpacity: 1, hardFrom: 0 },
  walls: { slab: "over", walls: "load", slabOpacity: 1, hardFrom: 0 },
  xray: { slab: "hard", walls: "line", slabOpacity: 0.28, hardFrom: 0.5 },
} as const satisfies Record<string, Look3D>;
export type LookName = keyof typeof LOOKS_3D;

/** Sizes, metres: the slab's thickness, the walls' (outline and inner), the gap added between levels when exploded. */
export const STOREYS_3D = { slab: 0.3, outline: WALL_M.facade, inner: WALL_M.inner, light: 0.08, gap: 6, lift: 0.012 } as const;
/** The pinned-support symbol, metres: its triangle's base and height. */
export const SUPPORT_3D = { base: 1.4, h: 1.2 } as const;

/** One tile of the hatch texture in metres: a 45° line every `pitch` measured across the lines, as PlanLoad draws it. */
export const HATCH_TILE = UTIL_OVER_HATCH.pitch * Math.SQRT2;

/** Triangles of one kind: positions (x, y, z per vertex), a colour per vertex (sRGB hex), and with `uv` texture
 *  coordinates in tiles of the over-capacity hatch (HATCH_TILE). */
export type Tris = { pos: number[]; col: string[]; uv: number[] };
const tris = (): Tris => ({ pos: [], col: [], uv: [] });
type V3 = [number, number, number];
const quad = (t: Tris, a: V3, b: V3, c: V3, d: V3, col: string, uv?: [number, number][]) => {
  for (const [p, k] of [[a, 0], [b, 1], [c, 2], [a, 0], [c, 2], [d, 3]] as [V3, number][]) {
    t.pos.push(p[0], p[1], p[2]);
    t.col.push(col);
    if (uv) t.uv.push(uv[k][0], uv[k][1]);
  }
};

/** One level built: the cells drawn in colour, the cells hatched over capacity, the walls in colour, hatched, light
 *  (not carrying) and as lines (look "line"). `y0` is the slab's top. */
export type Level3D = { y0: number; cells: Tris; hatchCells: Tris; walls: Tris; hatchWalls: Tris; light: Tris; out: Tris; lines: { a: V3; b: V3; col: string; over: boolean }[] };

/** A box over a wall from a to b (plan metres), `w` thick, from y0 to y1, as four sides and the top. */
export function wallBox(t: Tris, a: Pt, b: Pt, w: number, y0: number, y1: number, col: string, hatch = false) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (w / 2), ny = (dx / len) * (w / 2);
  // stretch along the wall by half its thickness, so walls meet at corners without a notch
  const ex = (dx / len) * (w / 2), ey = (dy / len) * (w / 2);
  const P = (x: number, y: number, h: number): V3 => [x, h, -y];
  const a0: Pt = [a[0] - ex, a[1] - ey], b0: Pt = [b[0] + ex, b[1] + ey];
  const c = [[a0[0] + nx, a0[1] + ny], [b0[0] + nx, b0[1] + ny], [b0[0] - nx, b0[1] - ny], [a0[0] - nx, a0[1] - ny]] as Pt[];
  const p = HATCH_TILE, L = (len + w) / p, H = (y1 - y0) / p, W = w / p;
  const sides: [number, number, number][] = [[0, 1, L], [1, 2, W], [2, 3, L], [3, 0, W]];
  for (const [i, j, u] of sides) {
    quad(t, P(c[i][0], c[i][1], y0), P(c[j][0], c[j][1], y0), P(c[j][0], c[j][1], y1), P(c[i][0], c[i][1], y1), col, hatch ? [[0, 0], [u, 0], [u, H], [0, H]] : undefined);
  }
  quad(t, P(c[0][0], c[0][1], y1), P(c[1][0], c[1][1], y1), P(c[2][0], c[2][1], y1), P(c[3][0], c[3][1], y1), col, hatch ? [[0, 0], [L, 0], [L, W], [0, W]] : undefined);
}

/** The level's height (the slab's top) in compact (`spread` 0) or exploded (1) mode, and anything between. */
export const levelY = (k: number, storeyH: number, spread: number) => k * (storeyH + spread * STOREYS_3D.gap);

/** Build one level of the result. `whiteCol`, `plainCol` are the theme's model white and slab grey. */
export function buildLevel(st: LoadStorey, k: number, storeyH: number, look: Look3D, cols: { white: string; light: string; slab?: string }, range?: [number, number] | null): Level3D {
  const inR = (u: number | null | undefined) => !range || (typeof u === "number" && u >= range[0] && u <= range[1]);
  const S = STOREYS_3D, G = LOAD_CELL_M, y0 = 0, top = y0 + S.lift;
  const L: Level3D = { y0, cells: tris(), hatchCells: tris(), walls: tris(), hatchWalls: tris(), light: tris(), out: tris(), lines: [] };
  void k;
  for (const c of st.slab) {
    if (c.excluded || typeof c.util !== "number") continue;
    const u = c.util, over = u > 1.0;
    // with a range (brushed on the measure's card): every cell in it in its colour, whatever the look; the rest not
    const show = range ? inR(u) : look.slab === "load" || (look.slab === "over" && over) || (look.slab === "hard" && u >= look.hardFrom);
    if (!show) continue;
    const a: V3 = [c.x, top, -c.y], b: V3 = [c.x + G, top, -c.y], d: V3 = [c.x + G, top, -(c.y + G)], e: V3 = [c.x, top, -(c.y + G)];
    if (over) {
      const p = HATCH_TILE, u0 = c.x / p, v0 = c.y / p, g = G / p;
      quad(L.hatchCells, a, b, d, e, UTIL_OVER_HATCH.fill, [[u0, v0], [u0 + g, v0], [u0 + g, v0 + g], [u0, v0 + g]]);
    } else quad(L.cells, a, b, d, e, utilColour(u));
  }
  const h0 = y0, h1 = y0 + storeyH - S.slab;
  for (const w of st.walls) {
    if (range && w.load_bearing && !inR(w.util)) wallBox(L.out, w.a, w.b, w.kind === "outline" ? S.outline : S.inner, h0, h1, cols.light);
    else addWall(L, w, h0, h1, look, cols);
  }
  return L;
}

function addWall(L: Level3D, w: LoadWall, h0: number, h1: number, look: Look3D, cols: { white: string; light: string; slab?: string }) {
  const S = STOREYS_3D;
  const u = typeof w.util === "number" ? w.util : null, over = u !== null && u > 1.0;
  if (!w.load_bearing) { wallBox(L.light, w.a, w.b, S.light, h0, h1, cols.light); return; }
  const th = w.kind === "outline" ? S.outline : S.inner;
  if (look.walls === "line") {
    for (const h of [h0, h1]) L.lines.push({ a: [w.a[0], h, -w.a[1]], b: [w.b[0], h, -w.b[1]], col: u === null ? cols.light : over ? UTIL_OVER_HATCH.fill : utilColour(u), over });
    return;
  }
  if (look.walls === "white") { wallBox(L.walls, w.a, w.b, th, h0, h1, cols.white); return; }
  if (look.walls === "plain") { wallBox(L.walls, w.a, w.b, th, h0, h1, cols.slab ?? cols.white); return; }
  if (over) wallBox(L.hatchWalls, w.a, w.b, th, h0, h1, UTIL_OVER_HATCH.fill, true);
  else wallBox(L.walls, w.a, w.b, th, h0, h1, u === null ? cols.white : utilColour(u));
}

/** The building's footprint centre and size (plan metres), for the camera. */
export function extent(outline: Pt[], levels: number, storeyH: number, spread: number) {
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const h = levelY(Math.max(0, levels - 1), storeyH, spread) + storeyH;
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, d: y1 - y0, h };
}

/** sRGB hex to linear channels (three's vertex colours are linear). */
export function linear(hex: string): [number, number, number] {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return v.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
}

/** A core as PlanCore takes it, in the canvas frame (y down), so one value serves 2D and 3D. */
export type Core3D = { x: number; y: number; w: number; h: number; entry?: "top" | "bottom" | "left" | "right"; type?: CoreType };
/** A core built for one level (from its slab's top at 0 to the next slab's top at `storeyH`): the lift's shaft, the
 *  stair's treads and risers rising along the walking line (the corner landing flat), the opening's ring on the slab. */
/** `landings`: the stair's landings as flat plates (only with `buildCore`'s `landings` option, else empty). */
export type CoreLevel3D = { shaft: Tris; steps: Tris; ring: V3[]; landings: Tris };

/** Three's frame from the canvas frame (y down): x, height, z = the canvas's y. */
const C3 = (p: Pt, h: number): V3 => [p[0], h, p[1]];

/** Build a core for one level from ui's corePlan, as the 2D drawing has it (stairs exactly as
 *  in 2D). `col` the shaft's and the steps' colour. */
export function buildCore(c: Core3D, storeyH: number, col: { shaft: string; tread: string; riser: string; floor?: string }, opts: { risers?: boolean; landings?: boolean } = {}): CoreLevel3D {
  const els = corePlan(c.x, c.y, c.w, c.h, c.entry ?? "bottom", c.type);
  const out: CoreLevel3D = { shaft: tris(), steps: tris(), ring: [], landings: tris() };
  const top = storeyH;
  const shaft = els.find((e) => e.kind === "shaft")?.points;
  if (shaft) for (let i = 0; i < 4; i++) {
    const a = shaft[i], b = shaft[(i + 1) % 4];
    quad(out.shaft, C3(a, 0), C3(b, 0), C3(b, top), C3(a, top), col.shaft);
  }
  // the walking line (the first "walk", not its arrowhead) and the share of its length at each tread's middle
  const walk = els.find((e) => e.kind === "walk")?.points ?? [];
  const segL = walk.slice(1).map((p, i) => Math.hypot(p[0] - walk[i][0], p[1] - walk[i][1])), total = segL.reduce((s, l) => s + l, 0) || 1;
  const share = (p: Pt) => {
    let best = Infinity, at = 0, acc = 0;
    for (let i = 0; i < segL.length; i++) {
      const a = walk[i], b = walk[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)), d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
      if (d < best) { best = d; at = acc + t * segL[i]; }
      acc += segL[i];
    }
    return at / total;
  };
  const len = (q: Pt[]) => Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]);
  const treads = els.filter((e) => e.kind === "line" && !e.closed && e.points.length === 2 && len(e.points) < 1.3)
    .map((e) => ({ p: e.points, t: share([(e.points[0][0] + e.points[1][0]) / 2, (e.points[0][1] + e.points[1][1]) / 2]) }))
    .sort((a, b) => a.t - b.t);
  for (let i = 1; i < treads.length; i++) {
    const A = treads[i - 1], B = treads[i], pa = A.p, pb = B.p;
    const cross = (pa[1][0] - pa[0][0]) * (pb[1][1] - pb[0][1]) - (pa[1][1] - pa[0][1]) * (pb[1][0] - pb[0][0]);
    if (Math.abs(cross) > 1e-6) continue;                                   // a turn: the landing stays flat
    const mid = (q: Pt[]): Pt => [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2], ma = mid(pa), mb = mid(pb);
    if (Math.hypot(ma[0] - mb[0], ma[1] - mb[1]) > 0.6) continue;           // not neighbours on one flight
    const same = Math.hypot(pa[0][0] - pb[0][0], pa[0][1] - pb[0][1]) < Math.hypot(pa[0][0] - pb[1][0], pa[0][1] - pb[1][1]);
    const qb = same ? pb : [pb[1], pb[0]];
    const za = A.t * top, zb = B.t * top;
    if (opts.risers !== false) quad(out.steps, C3(pa[0], za), C3(pa[1], za), C3(pa[1], zb), C3(pa[0], zb), col.riser);    // the riser at A (none: flat card treads, style A)
    quad(out.steps, C3(pa[0], zb), C3(pa[1], zb), C3(qb[1], zb), C3(qb[0], zb), col.tread);    // the tread from A to B
  }
  // the landings (asked): the floor landing at the storey's level, the turn landing where the walking line has got to
  if (opts.landings) for (const l of coreLandings(c.x, c.y, c.w, c.h, c.entry ?? "bottom", c.type)) {
    const z = l.floor ? STOREYS_3D.lift : share(l.at) * top, q = l.points;
    quad(out.landings, C3(q[0], z), C3(q[1], z), C3(q[2], z), C3(q[3], z), l.floor ? col.floor ?? col.tread : col.tread);
  }
  const r: Pt[] = [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]];
  out.ring = [...r, r[0]].map((p) => C3(p, STOREYS_3D.lift * 2));
  return out;
}

/** The preview mark in 3D (the studio's Variants, 2026-12-16): the twelve edges of the box round `points` (plan metres,
 *  y down as in the plan) from height `y0` to `y1`, `pad` metres clear, in this module's frame ([x, height, -y]). Draw
 *  them as dashed ink lines with the 3D of your own (a LineDashedMaterial); a tag over the top corner is the app's. */
export function previewBox3D(points: Pt[], y0: number, y1: number, pad = 0.3): [V3, V3][] {
  if (!points.length) return [];
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const a = Math.min(...xs) - pad, b = Math.max(...xs) + pad, c = Math.min(...ys) - pad, d = Math.max(...ys) + pad;
  const ring = (h: number): V3[] => [[a, h, -c], [b, h, -c], [b, h, -d], [a, h, -d]];
  const lo = ring(y0), hi = ring(y1), e: [V3, V3][] = [];
  for (let i = 0; i < 4; i++) { e.push([lo[i], lo[(i + 1) % 4]], [hi[i], hi[(i + 1) % 4]], [lo[i], hi[i]]); }
  return e;
}
