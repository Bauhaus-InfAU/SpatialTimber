// Structure Check's own logic, no React: the building as the service's question, the plans' frame (floor 1 on top, as
// the Apartment Mix), the walls a visitor draws and takes out, what is under the pointer, the numbers of an element,
// and the two measures with a range on their ramp. World metres are y up (the engine's); the canvas is y down.
import { pct, textsIn, unit } from "@spatialtimber/ui";
import type { LoadStorey, LoadWall, Pt } from "@spatialtimber/ui";
import type { Building } from "@spatialtimber/ui/building";
import { boxOf, floorDy } from "@spatialtimber/ui/building";
import type { CheckBuilding, CheckResult, Piece, Storey, Wall } from "./api";
import { T } from "./texts";

export const G = 0.625;
/** what the structure model takes: 1 to 5 floors, an envelope within 19.375 x 59.375 m */
export const LIMITS = { maxFloors: 5, maxSize: [19.375, 59.375] as [number, number] };
export type Measure = "util" | "defl";
/** the element under the pointer: a wall on a floor, or one slab spot (its lower-left corner) */
export type Pick = { kind: "wall"; storey: number; a: Pt; b: Pt; role: "facade" | "interior" | "core" } | { kind: "slab"; storey: number; x: number; y: number };

const EPS = 1e-6;
export const snapG = (v: number) => Math.round(v / G) * G;
const near = (a: number, b: number) => Math.abs(a - b) < EPS;
/** a share as percent in the language shown ("277 %"); a length in metres ("40,00 m" in German) */
export const pc = (u: number) => pct(u);
export const metres = (v: number, digits = 2) => unit(v, digits, "m");

// ---------------------------------------------------------------- the question
export function requestOf(b: Building, floors: number, facade = false): CheckBuilding {
  return {
    outline: b.outline.points.map((p) => [p[0], p[1]] as Pt), floors, facade,
    supports: b.columns.map((c) => [c.x, c.y] as Pt),
    cores: b.cores.map((s) => s.points.map((p) => [p.x, p.y] as Pt)),
  };
}

// ---------------------------------------------------------------- the cores
export type Box = { x0: number; y0: number; x1: number; y1: number };
export const coreBoxes = (b: Building): Box[] => b.cores.map((s) => {
  const xs = s.points.map((p) => p.x), ys = s.points.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
});
/** the walls a building starts with (the project lead, 2026-12-15: a few inner walls in place of the facade, a little
 *  different on every floor): a corridor wall along the cores' inner side and cross walls from the cores to the far
 *  facade, in three patterns that turn floor by floor. Every point on the 0.625 m grid. */
export function defaultWalls(b: Building, floors: number): Wall[] {
  const o = b.outline.points, cs = coreBoxes(b).sort((p, q) => p.x0 - q.x0);
  if (o.length < 3 || !cs.length) return [];
  const X0 = Math.min(...o.map((p) => p[0])), X1 = Math.max(...o.map((p) => p[0])), Y0 = Math.min(...o.map((p) => p[1])), Y1 = Math.max(...o.map((p) => p[1]));
  const first = cs[0], last = cs[cs.length - 1];
  const top = Math.abs(first.y1 - Y1) <= Math.abs(first.y0 - Y0);       // the cores stand on the facade with the larger y
  const yc = top ? first.y0 : first.y1, far = top ? Y0 : Y1;
  const H = (k: number, xa: number, xb: number): Wall[] => (xb - xa >= 1 ? [{ storey: k, a: [xa, yc], b: [xb, yc] }] : []);
  const V = (k: number, x: number): Wall[] => [{ storey: k, a: [x, Math.min(yc, far)], b: [x, Math.max(yc, far)] }];
  const mid = snapG((first.x1 + (cs.length > 1 ? last.x0 : X1)) / 2);
  const out: Wall[] = [];
  for (let k = 0; k < floors; k++) {
    const p = k % 3;
    if (p === 0) out.push(...H(k, X0, first.x0), ...H(k, last.x1, X1));
    else if (p === 1) out.push(...H(k, X0, first.x0), ...V(k, first.x1), ...V(k, cs.length > 1 ? last.x0 : first.x0));
    else out.push(...H(k, first.x1, cs.length > 1 ? last.x0 : X1), ...(cs.length > 1 ? H(k, last.x1, X1) : []), ...V(k, first.x1), ...V(k, mid));
  }
  return out;
}
/** a slab cell (lower-left x, y) inside a core */
export const inCore = (boxes: Box[], x: number, y: number) => boxes.some((c) => x >= c.x0 - EPS && x + G <= c.x1 + EPS && y >= c.y0 - EPS && y + G <= c.y1 + EPS);
/** the cores as PlanCore and Storeys3D take them (canvas frame, y down), the entry towards the middle (the Mix's rule) */
export function coresCanvas(b: Building) {
  const boxes = coreBoxes(b);
  if (!boxes.length) return [];
  const all = boxOf(boxes.flatMap((c) => [[c.x0, -c.y1], [c.x1, -c.y0]] as Pt[]));
  return boxes.map((c, j) => {
    const y = -c.y1, h = c.y1 - c.y0;
    return { x: c.x0, y, w: c.x1 - c.x0, h, entry: (y + h / 2 < all.y + all.h / 2 ? "bottom" : "top") as "top" | "bottom", type: (b.cores[j].coreType === "twin-lift" ? "twin-lift" : "stair-wrap") as "twin-lift" | "stair-wrap" };
  });
}

// ---------------------------------------------------------------- the plans' frame
/** the outline's box on the canvas (y down) */
export const canvasBox = (outline: Pt[]) => boxOf(outline.map((p) => [p[0], -p[1]] as Pt));
/** a world point on level i, on the canvas */
export const toCanvas = (i: number, p: Pt, h: number): Pt => [p[0], -p[1] + floorDy(i, h)];
export function pointInPolygon(p: Pt, poly: Pt[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** the level under a canvas point (0 = floor 1 .. levels - 1) and the point in world metres, with `pad` metres round the box */
export function levelAt(c: Pt, outline: Pt[], levels: number, pad = 0.4): { level: number; p: Pt } | null {
  if (outline.length < 3) return null;
  const bb = canvasBox(outline);
  for (let i = 0; i < levels; i++) {
    const y = c[1] - floorDy(i, bb.h);
    if (c[0] >= bb.x - pad && c[0] <= bb.x + bb.w + pad && y >= bb.y - pad && y <= bb.y + bb.h + pad) return { level: i, p: [c[0], -y] };
  }
  return null;
}

// ---------------------------------------------------------------- walls
/** a wall drawn from p to q on a storey: on the grid, along its longer direction, a before b; null if under one cell */
export function wallFrom(storey: number, p: Pt, q: Pt): Wall | null {
  const x0 = snapG(p[0]), y0 = snapG(p[1]), x1 = snapG(q[0]), y1 = snapG(q[1]);
  if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) {
    if (Math.abs(x1 - x0) < G - EPS) return null;
    return { storey, a: [Math.min(x0, x1), y0], b: [Math.max(x0, x1), y0] };
  }
  return { storey, a: [x0, Math.min(y0, y1)], b: [x0, Math.max(y0, y1)] };
}
export const horizontal = (w: { a: Pt; b: Pt }) => near(w.a[1], w.b[1]);
export const wallLength = (w: { a: Pt; b: Pt }) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
export const sameWall = (u: Wall, v: Wall) => u.storey === v.storey && near(u.a[0], v.a[0]) && near(u.a[1], v.a[1]) && near(u.b[0], v.b[0]) && near(u.b[1], v.b[1]);
export function distToSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
/** the drawn wall nearest to p on a storey, within tol metres */
export function wallAt(walls: Wall[], storey: number, p: Pt, tol: number): Wall | null {
  let best: Wall | null = null, bd = tol;
  for (const w of walls) if (w.storey === storey) { const d = distToSeg(p, w.a, w.b); if (d <= bd) { bd = d; best = w; } }
  return best;
}
/** the walls with `piece` (from a to b, on its storeys) cut out of them: a wall it overlaps is split round it */
export function cutOut(walls: Wall[], piece: { storeys: number[]; a: Pt; b: Pt }): Wall[] {
  const hor = horizontal(piece), ax = hor ? 0 : 1, line = hor ? piece.a[1] : piece.a[0];
  const lo = Math.min(piece.a[ax], piece.b[ax]), hi = Math.max(piece.a[ax], piece.b[ax]);
  const out: Wall[] = [];
  for (const w of walls) {
    const wl = hor ? w.a[1] : w.a[0];
    if (!piece.storeys.includes(w.storey) || horizontal(w) !== hor || !near(wl, line) || Math.max(w.a[ax], w.b[ax]) <= lo + EPS || Math.min(w.a[ax], w.b[ax]) >= hi - EPS) { out.push(w); continue; }
    const w0 = Math.min(w.a[ax], w.b[ax]), w1 = Math.max(w.a[ax], w.b[ax]);
    const at = (v: number): Pt => (hor ? [v, line] : [line, v]);
    if (w0 < lo - EPS) out.push({ storey: w.storey, a: at(w0), b: at(lo) });
    if (w1 > hi + EPS) out.push({ storey: w.storey, a: at(hi), b: at(w1) });
  }
  return out;
}
/** the walls with a piece added on each of its storeys */
export const addPiece = (walls: Wall[], piece: { storeys: number[]; a: Pt; b: Pt }): Wall[] => [...walls, ...piece.storeys.map((k) => ({ storey: k, a: piece.a, b: piece.b }))];
/** walls that leave the outline (after the building changed) are dropped */
export const wallsInside = (walls: Wall[], outline: Pt[], floors: number) => walls.filter((w) => w.storey < floors && pointInPolygon([(w.a[0] + w.b[0]) / 2 + 1e-3, (w.a[1] + w.b[1]) / 2 + 1e-3], outline));

/** a piece in words: "7.50 m across, floor 2" ("7,50 m quer, Geschoss 2") */
export function words(p: { storeys: number[]; a: Pt; b: Pt }, floors: number) {
  const t = textsIn(T);
  const where = p.storeys.length === floors && floors > 1 ? t.everyFloorW : t.floorNs(p.storeys.map((k) => k + 1).join(", "));
  return (horizontal(p) ? t.along : t.across)(metres(wallLength(p)), where);
}

// ---------------------------------------------------------------- what is under the pointer
/** a drawn wall, else a side of the facade, else the slab spot under p on a level */
export function pickAt(res: CheckResult, walls: Wall[], outline: Pt[], level: number, p: Pt, tol: number, only?: "wall" | "slab", cores: Box[] = []): Pick | null {
  const st = res.storeys[level];
  if (!st) return null;
  if (level < res.floors && only !== "slab") {
    const w = wallAt(walls, level, p, tol);
    if (w) return { kind: "wall", storey: level, a: w.a, b: w.b, role: "interior" };
    // a core's side: walls on every floor, in the analysis as any wall
    for (const c of cores) {
      const sides: [Pt, Pt][] = [[[c.x0, c.y0], [c.x1, c.y0]], [[c.x1, c.y0], [c.x1, c.y1]], [[c.x0, c.y1], [c.x1, c.y1]], [[c.x0, c.y0], [c.x0, c.y1]]];
      const s = sides.find(([a, b]) => distToSeg(p, a, b) <= tol);
      if (s) return { kind: "wall", storey: level, a: s[0], b: s[1], role: "core" };
    }
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i], b = outline[(i + 1) % outline.length];
      if ((near(a[0], b[0]) || near(a[1], b[1])) && distToSeg(p, a, b) <= tol) {
        const lo: Pt = a[0] + a[1] <= b[0] + b[1] ? a : b, hi = lo === a ? b : a;
        return { kind: "wall", storey: level, a: lo, b: hi, role: "facade" };
      }
    }
  }
  if (only === "wall") return null;
  const c = st.slab.find((q) => p[0] >= q.x - EPS && p[0] < q.x + G && p[1] >= q.y - EPS && p[1] < q.y + G);
  return c ? { kind: "slab", storey: level, x: c.x, y: c.y } : null;
}

/** a wall's 0.625 m pieces in the answer and the slab beside it: its highest and average utilisation, the metres over
 *  100 %, how far the slab along it bends (relative to d0) */
export function wallStats(st: Storey, w: { a: Pt; b: Pt }, d0: number) {
  const hor = horizontal(w), ax = hor ? 0 : 1, line = hor ? w.a[1] : w.a[0];
  const lo = Math.min(w.a[ax], w.b[ax]), hi = Math.max(w.a[ax], w.b[ax]);
  const segs = st.walls.filter((s) => horizontal(s) === hor && near(hor ? s.a[1] : s.a[0], line) && Math.min(s.a[ax], s.b[ax]) >= lo - EPS && Math.max(s.a[ax], s.b[ax]) <= hi + EPS);
  const us = segs.map((s) => s.u);
  const beside = st.slab.filter((c) => { const m = [c.x + G / 2, c.y + G / 2]; return Math.abs(m[1 - ax] - line) < 0.7 && m[ax] >= lo && m[ax] <= hi; });
  return {
    len: hi - lo, hor, n: us.length,
    max: us.length ? Math.max(...us) : 0, mean: us.length ? us.reduce((a, b) => a + b, 0) / us.length : 0,
    overM: us.filter((u) => u > 1).length * G, defl: beside.length ? Math.max(...beside.map((c) => Math.abs(c.d) / d0)) : 0,
  };
}

// ---------------------------------------------------------------- the measures
/** the largest deflection of a slab spot in an answer (the empty building's is the 100 % of Deflection) */
export const maxDefl = (res: CheckResult) => Math.max(1e-9, ...res.storeys.flatMap((s) => s.slab.map((c) => Math.abs(c.d))));

/** a wall of the drawn storeys; `core` marks a core's side (drawn over the core in 2D) */
export type CoreWall = LoadWall & { core?: boolean };
/** the storeys as PlanLoad and Storeys3D take them, coloured by the measure: utilisation, or a slab's deflection against
 *  d0 (walls then neutral); the cores' walls are walls as any other (the project lead, 2026-12-15: in the analysis, and
 *  drawn), the slab inside a core left out (the core's opening), the roof's slab kept */
export function loadStoreys(res: CheckResult, measure: Measure, d0: number, cores: Box[]): LoadStorey[] {
  return res.storeys.map((st, k) => ({
    slab: st.slab.filter((c) => k === res.floors || !inCore(cores, c.x, c.y)).map((c) => ({ x: c.x, y: c.y, util: measure === "util" ? c.u : Math.min(0.999, Math.abs(c.d) / d0) })),
    walls: st.walls.map((w): CoreWall => ({ a: w.a, b: w.b, kind: w.role === "facade" ? "outline" : "interior", load_bearing: true, util: measure === "util" ? w.u : null, ...(w.role === "core" ? { core: true } : {}) })),
  }));
}

/** a piece's effect on the typical high load, for its label */
export const pieceLabel = (p: Piece, kind: "add" | "remove") => (kind === "add" ? textsIn(T).recAdd : textsIn(T).recOut)(pc(p.measures.p99_util));
/** an element's name: a wall by its role, a slab spot (the roof above the top floor) */
export const wallName = (role: "facade" | "core" | "interior") => { const t = textsIn(T); return role === "facade" ? t.facadeWall : role === "core" ? t.coreWall : t.innerWall; };

/** which elements carry the colours on the plans and in 3D (the project lead, 2026-12-15: slabs and walls each on or
 *  off, at least one on; an element turned off is plain and see-through, in 2D and 3D alike); Deflection is a slab
 *  value, so it shows the slabs and never the walls */
export type Shown = { slabs: boolean; walls: boolean };
export const shownOf = (measure: Measure, on: Shown): Shown => (measure === "defl" ? { slabs: true, walls: false } : on);
export const onlyShown = (ss: LoadStorey[], on: Shown): LoadStorey[] => ss.map((s) => ({
  slab: on.slabs ? s.slab : s.slab.map((c) => ({ ...c, util: null })),
  walls: on.walls ? s.walls : s.walls.map((w) => ({ ...w, util: null })),
}));
/** what the pointer picks: the elements turned on (both: a wall before the slab under it) */
export const pickOnly = (on: Shown): "wall" | "slab" | undefined => (on.slabs && on.walls ? undefined : on.walls ? "wall" : "slab");

/** the hover label of an element: its name and the shown measure's value (a wall: its highest utilisation, or the
 *  slab beside it bending at most) */
export function tipOf(res: CheckResult, pick: Pick, measure: Measure, d0: number): { label: string; value: number } | null {
  const st = res.storeys[pick.storey];
  if (!st) return null;
  if (pick.kind === "wall") {
    const w = wallStats(st, pick, d0);
    return { label: wallName(pick.role), value: measure === "util" ? w.max : w.defl };
  }
  const c = st.slab.find((q) => near(q.x, pick.x) && near(q.y, pick.y));
  return c ? { label: pick.storey < res.floors ? textsIn(T).slab : textsIn(T).roof, value: measure === "util" ? c.u : Math.abs(c.d) / d0 } : null;
}
