// The rules for building cores, once for every caller (H22): where cores go on an outline, whether a core may stand
// somewhere, a core moved freely and a core turned by 90 degrees. Plain functions on plain data (an outline's corners,
// core rectangles in either orientation), no React and no engine, so the Apartment Mix and the Structure Check (through
// ui's building editor) and the Design Studio's canvas all use the same rules.
//
// placeCores has two families of placement on a rectangle (and any outline that is not an L):
// - without options, the building editor's: `count` cores against the longest facade (the one with the larger y of
//   equals), each in the middle of an equal stretch of it, allowed to touch the facade's ends;
// - with options, the Design Studio's (the plan's y pointing down): the long facade with the least sun when the site's
//   north is known, else the long facade the cores stand on, else the lower one (larger y); each core in the middle of
//   an equal stretch, kept `clearance` from the facade's ends and from each other (else equal gaps), the cores that do
//   not fit left out (last first).
// An L (six corners at right angles, one pointing in) is placed the same in both: the first core at the knee, against the
// shorter inner facade with its end at the inner corner; the others on the inner facades, alternating legs (a core whose leg in turn has no room goes to the other
// leg), the other leg first. The knee core needs no clearance at the corner; the others keep the caller's clearance.
import type { Pt } from "../planGeom";
import { num, texts, textsIn } from "../lang";

const T = texts({
  leave: ["it would leave the outline", "er würde den Umriss verlassen"],
  overlap: [(n: string) => `it would overlap ${n}`, (n: string) => `er würde ${n} überlagern`], core: [(n: number) => `Core ${n}`, (n: number) => `Kern ${n}`],
  noRoom: ["no room", "kein Platz"], close: ["Close the outline to generate", "Umriss schließen, um zu generieren"],
  deep: [(m: string) => `No room for a core: make the building at least ${m} m deep`, (m: string) => `Kein Platz für einen Kern: das Gebäude mindestens ${m} m tief machen`],
  facade: [(n: number, w: string, l: string) => `No room for ${n} cores of ${w} m on a ${l} m facade`, (n: number, w: string, l: string) => `Kein Platz für ${n} Kerne von ${w} m an einer ${l} m langen Außenwand`],
  noLong: ["No long facade for the cores", "Keine lange Außenwand für die Kerne"],
  onFacade: [(n: number, clear: boolean) => `No room for ${n} ${n === 1 ? "core" : "cores"} on this facade${clear ? " with the clearance" : ""}`, (n: number, clear: boolean) => `Kein Platz für ${n} ${n === 1 ? "Kern" : "Kerne"} an dieser Außenwand${clear ? " mit dem Abstand" : ""}`],
});

export const GRID = 0.625;
export const snap = (v: number) => Math.round(v / GRID) * GRID;
/** One apartment: the generator's narrowest apartment at a building's end, 7 grid steps (4.375 m). The studio's
 *  clearance. */
export const APARTMENT_CLEAR = 7 * GRID;

export type P2 = { x: number; y: number };
/** A core as the rules read and give it: a rectangle (four corners) with its own fields kept. */
export type CoreLike = { id: string; kind?: string; name?: string; coreType?: string; points: P2[] };
export type CoreSize = { width: number; depth: number };
export type CoreCount = { count: number; type: string; width: number; depth: number };

const EPS = 1e-6;
const DEG = Math.PI / 180;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;

// ---- rectangles inside the outline ----
type Box = { x0: number; y0: number; x1: number; y1: number };
const boxOf = (pts: readonly P2[]): Box => ({ x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) });
const boxPts = (r: Box): P2[] => [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }];
const signedArea = (p: readonly Pt[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; } return a / 2; };
function insidePoly(p: Pt, o: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, k = o.length - 1; i < o.length; k = i++) {
    const a = o[i], b = o[k];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
/** Does the segment a-b pass through the open box (its inside, the border excluded)? */
function cutsBox(a: Pt, b: Pt, r: Box): boolean {
  const dx = b[0] - a[0], dy = b[1] - a[1], p = [-dx, dx, -dy, dy], q = [a[0] - (r.x0 + EPS), r.x1 - EPS - a[0], a[1] - (r.y0 + EPS), r.y1 - EPS - a[1]];
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-12) { if (q[i] < 0) return false; continue; }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return t1 > t0;
}
const boxInside = (o: readonly Pt[], r: Box) => insidePoly([(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2], o) && !o.some((a, i) => cutsBox(a, o[(i + 1) % o.length], r));
const boxesOverlap = (a: Box, b: Box) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS;

/** Why core `j` cannot take the rectangle `pts` (it leaves the outline, it overlaps another core), or null. */
export function coreWhy(outline: readonly Pt[], cores: readonly CoreLike[], j: number, pts: readonly P2[]): string | null {
  const r = boxOf(pts);
  const t = textsIn(T);
  if (!boxInside(outline, r)) return t.leave;
  const k = cores.findIndex((c, i) => i !== j && boxesOverlap(r, boxOf(c.points)));
  return k >= 0 ? t.overlap(cores[k].name && !/^Core \d+$/.test(cores[k].name) ? cores[k].name : t.core(k + 1)) : null;
}

/** Core `j` (its rectangle as in `cores`) moved from offset `from` toward offset `to` (metres, on the grid): one grid
 *  step at a time, so it stops at the first wall or core in its way and slides along it. The offset reached. */
export function coreToward(outline: readonly Pt[], cores: readonly CoreLike[], j: number, from: [number, number], to: [number, number]): [number, number] {
  const pts = cores[j].points, fits = (t: [number, number]) => !coreWhy(outline, cores, j, pts.map((p) => ({ x: p.x + t[0], y: p.y + t[1] })));
  let at: [number, number] = [...from];
  for (let guard = 0; guard < 4000; guard++) {
    const sx = Math.sign(Math.round((to[0] - at[0]) / GRID)), sy = Math.sign(Math.round((to[1] - at[1]) / GRID));
    if (!sx && !sy) break;
    const steps: [number, number][] = [];
    if (sx && sy) steps.push([at[0] + sx * GRID, at[1] + sy * GRID]);
    // the axis with more to go first
    const ax: [number, number] = [at[0] + sx * GRID, at[1]], ay: [number, number] = [at[0], at[1] + sy * GRID];
    if (Math.abs(to[0] - at[0]) >= Math.abs(to[1] - at[1])) { if (sx) steps.push(ax); if (sy) steps.push(ay); } else { if (sy) steps.push(ay); if (sx) steps.push(ax); }
    const next = steps.find(fits);
    if (!next) break;
    at = [snap(next[0]), snap(next[1])];
  }
  return at;
}

/** Core `j` moved to a point: its centre as near `centre` as the grid, the outline and the other cores allow (walked
 *  there step by step from where it stands). Its new corners. */
export function coreMovedTo(outline: readonly Pt[], cores: readonly CoreLike[], j: number, centre: P2): P2[] {
  const b = boxOf(cores[j].points), to: [number, number] = [snap(centre.x - (b.x0 + b.x1) / 2), snap(centre.y - (b.y0 + b.y1) / 2)];
  const at = coreToward(outline, cores, j, [0, 0], to);
  return cores[j].points.map((p) => ({ x: p.x + at[0], y: p.y + at[1] }));
}

/** Core `j` turned by 90 degrees, on the grid: a core standing on a facade stays on it, its middle where it was along it
 *  (nudged along the facade by up to two grid steps when that does not fit); else, or failing that, about its centre
 *  (nudged by up to two grid steps). Its new corners, or the reason it cannot turn. */
export function coreRotated(outline: readonly Pt[], cores: readonly CoreLike[], j: number): { points: P2[] } | { why: string } {
  const r = boxOf(cores[j].points), w = r.x1 - r.x0, h = r.y1 - r.y0, cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  const x0 = snap(cx - h / 2), y0 = snap(cy - w / 2);
  const out = (x: number, y: number) => !insidePoly([x, y], outline);
  // the sides of the core on the outline (just beyond their middle is outside): the turned core keeps that line
  const on = { x0: out(r.x0 - 0.01, cy), x1: out(r.x1 + 0.01, cy), y0: out(cx, r.y0 - 0.01), y1: out(cx, r.y1 + 0.01) };
  const tries: [number, number][] = [];
  const along = [0, -1, 1, -2, 2];
  // a core in a corner (two sides on the outline) keeps both
  if ((on.x0 || on.x1) && (on.y0 || on.y1)) tries.push([on.x0 ? r.x0 : r.x1 - h, on.y0 ? r.y0 : r.y1 - w]);
  if (on.y0) for (const d of along) tries.push([x0 + d * GRID, r.y0]);
  if (on.y1) for (const d of along) tries.push([x0 + d * GRID, r.y1 - w]);
  if (on.x0) for (const d of along) tries.push([r.x0, y0 + d * GRID]);
  if (on.x1) for (const d of along) tries.push([r.x1 - h, y0 + d * GRID]);
  const free: [number, number][] = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) free.push([dx, dy]);
  free.sort((a, c) => Math.hypot(...a) - Math.hypot(...c));
  for (const [dx, dy] of free) tries.push([x0 + dx * GRID, y0 + dy * GRID]);
  let why: string | null = null;
  for (const [tx, ty] of tries) {
    const pts = boxPts({ x0: tx, y0: ty, x1: tx + h, y1: ty + w });
    const no = coreWhy(outline, cores, j, pts);
    if (!no) return { points: pts };
    why ??= no;
  }
  return { why: why ?? textsIn(T).noRoom };
}

// ---- the facades (the Design Studio's names: the plan's y pointing down, "up" is -y) ----
export type Side = "up" | "down" | "left" | "right";
const NORMAL: Record<Side, P2> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
/** The plan's north as a unit vector (y down): `northDeg` clockwise from the plan's up. */
export const northVector = (northDeg: number): P2 => ({ x: Math.sin(northDeg * DEG), y: -Math.cos(northDeg * DEG) });
/** The compass words in German, by the English word facing() gives: "Norden", "Nordosten", ... (as in "nach Norden"). */
export const COMPASS_DE: Record<string, string> = { north: "Norden", "north-east": "Nordosten", east: "Osten", "south-east": "Südosten", south: "Süden", "south-west": "Südwesten", west: "Westen", "north-west": "Nordwesten" };
/** The compass word for a side's outward normal, given north on the plan ("north", "north-east", ...). With `l` "de"
 *  the German word ("Nordosten"); without `l` always the English, which callers also use as an id. */
export function facing(side: Side, northDeg: number, l?: "en" | "de"): string {
  const w = facingEn(side, northDeg);
  return l === "de" ? COMPASS_DE[w] ?? w : w;
}
function facingEn(side: Side, northDeg: number): string {
  const n = NORMAL[side];
  const planDeg = Math.atan2(n.x, -n.y) / DEG;
  const b = (((planDeg - northDeg) % 360) + 360) % 360;
  return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(b / 45) % 8];
}
export type Edge = { a: P2; b: P2; side: Side; length: number };
const insideP = (ring: readonly P2[], p: P2) => insidePoly([p.x, p.y], ring.map((q) => [q.x, q.y] as Pt));
/** The axis-parallel edges of a ring with their outward side (a point just outside the edge's middle is not inside). */
export function sideEdges(ring: readonly P2[]): Edge[] {
  const out: Edge[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < EPS || (Math.abs(dx) > EPS && Math.abs(dy) > EPS)) continue;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const sides: Side[] = Math.abs(dy) < EPS ? ["up", "down"] : ["left", "right"];
    const side = sides.find((s) => !insideP(ring, { x: mid.x + NORMAL[s].x * 0.01, y: mid.y + NORMAL[s].y * 0.01 }));
    if (side) out.push({ a, b, side, length });
  }
  return out;
}
/** The side of the outline a core stands on: the side of its box nearest an outline edge of that side (within a
 *  quarter grid step), else null. */
export function sideOfCore(core: CoreLike, edges: readonly Edge[]): Side | null {
  const k = boxOf(core.points);
  let best: { side: Side; d: number } | null = null;
  for (const e of edges) {
    const horiz = e.side === "up" || e.side === "down";
    const line = horiz ? e.a.y : e.a.x;
    const face = e.side === "up" ? k.y0 : e.side === "down" ? k.y1 : e.side === "left" ? k.x0 : k.x1;
    const [lo, hi] = horiz ? [Math.min(e.a.x, e.b.x), Math.max(e.a.x, e.b.x)] : [Math.min(e.a.y, e.b.y), Math.max(e.a.y, e.b.y)];
    const [c0, c1] = horiz ? [k.x0, k.x1] : [k.y0, k.y1];
    if (c1 < lo - EPS || c0 > hi + EPS) continue;
    const d = Math.abs(face - line);
    if (d <= GRID / 4 && (!best || d < best.d)) best = { side: e.side, d };
  }
  return best?.side ?? null;
}
/** A core's width along its facade and depth into the building: its type's (`typeSizes`), else its box's as it stands
 *  (along the side it stands on), else the shorter side as the width. */
function sizeOf(core: CoreLike, edges: readonly Edge[], typeSizes?: Record<string, CoreSize>): CoreSize {
  const t = core.coreType ? typeSizes?.[core.coreType] : undefined;
  if (t) return { width: t.width, depth: t.depth };
  const k = boxOf(core.points);
  const w = k.x1 - k.x0, h = k.y1 - k.y0;
  const side = sideOfCore(core, edges);
  if (side === "up" || side === "down") return { width: w, depth: h };
  if (side === "left" || side === "right") return { width: h, depth: w };
  return { width: Math.min(w, h), depth: Math.max(w, h) };
}

export type CoreFacade = {
  side: Side;
  /** why this facade: the one facing north the most, today's (no north, or north along the building), or (an L) its
   *  inner facades, `side` then the knee core's */
  why: "north" | "today" | "inner";
  /** the facade's compass word when north is known */
  facing: string | null;
};
/** The long facade the cores go against with the studio's options (see the file's head). */
export function coreFacade(outline: readonly P2[], cores: readonly CoreLike[], northDeg: number | null): CoreFacade | null {
  const edges = sideEdges(outline);
  if (!edges.length) return null;
  const k = boxOf(outline);
  const long: [Side, Side] = k.x1 - k.x0 >= k.y1 - k.y0 ? ["up", "down"] : ["left", "right"];
  const has = long.filter((s) => edges.some((e) => e.side === s));
  if (!has.length) return null;
  const word = (s: Side) => (northDeg === null ? null : facing(s, northDeg));
  if (northDeg !== null && has.length === 2) {
    const n = northVector(northDeg);
    const dot = (s: Side) => NORMAL[s].x * n.x + NORMAL[s].y * n.y;
    const [a, b] = has;
    // north within about 3 degrees of the building's long axis: both long facades get the same sun
    if (Math.abs(dot(a) - dot(b)) > 0.1) {
      const side = dot(a) > dot(b) ? a : b;
      return { side, why: "north", facing: word(side) };
    }
  }
  const count = (s: Side) => cores.filter((c) => sideOfCore(c, edges) === s).length;
  const side = has.length === 1 ? has[0] : count(long[0]) > count(long[1]) ? long[0] : long[1];
  return { side, why: "today", facing: word(side) };
}

/** Where cores of the given widths stand along a facade from `t0` to `t1` (their left ends on the grid), or null when
 *  they do not fit: first each core in the middle of an equal stretch of the whole facade; when that brings a core nearer
 *  an end or another core than `clear`, equal gaps at the ends and between the cores. */
export function stations(t0: number, t1: number, widths: readonly number[], clear = APARTMENT_CLEAR): number[] | null {
  const n = widths.length;
  if (!n) return [];
  // to the grid; a core halfway between two grid places goes toward the facade's middle, so the row stays symmetric
  const mid = (t0 + t1) / 2;
  const sn = (v: number, centre: number) => {
    const q = v / GRID, f = q - Math.floor(q);
    const k = Math.abs(f - 0.5) < 1e-6 ? (centre > mid + EPS ? Math.floor(q) : Math.ceil(q)) : Math.round(q);
    return k * GRID;
  };
  const lay = (a: number, b: number) => widths.map((w, i) => { const c = a + ((i + 0.5) * (b - a)) / n; return sn(c - w / 2, c); });
  const gaps = () => {
    const g = (t1 - t0 - widths.reduce((x, w) => x + w, 0)) / (n + 1);
    let at = t0;
    return widths.map((w) => { const x = at + g; at = x + w; return sn(x, x + w / 2); });
  };
  const ok = (xs: number[]) => xs.every((x, i) => x >= t0 + clear - EPS && x + widths[i] <= t1 - clear + EPS && (i === 0 || x >= xs[i - 1] + widths[i - 1] + clear - EPS));
  const whole = lay(t0, t1);
  if (ok(whole)) return whole;
  const even = gaps();
  return ok(even) ? even : null;
}

// ---- the L ----
/** An L: six corners at right angles, one of them reflex (pointing in). Its index, or -1. */
function kneeOf(o: readonly Pt[]): number {
  const n = o.length;
  if (n !== 6) return -1;
  if (!o.every((p, i) => { const q = o[(i + 1) % n]; return Math.abs(p[0] - q[0]) < EPS || Math.abs(p[1] - q[1]) < EPS; })) return -1;
  const sa = Math.sign(signedArea(o)), reflex: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = o[(i + n - 1) % n], p = o[i], b = o[(i + 1) % n];
    const cr = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
    if (Math.sign(cr) === -sa) reflex.push(i);
  }
  return reflex.length === 1 ? reflex[0] : -1;
}
/** Without repeated corners and corners in the middle of a straight side (a drawn outline may carry them). */
function cornersOf(o: readonly Pt[]): Pt[] {
  let pts = o.filter((p, i) => { const q = o[(i + 1) % o.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) > EPS; });
  for (let changed = true; changed && pts.length > 3; ) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], p = pts[i], b = pts[(i + 1) % pts.length];
      if (Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) < 1e-9) { pts = pts.filter((_, j) => j !== i); changed = true; break; }
    }
  }
  return pts;
}
/** Is the outline an L (six corners at right angles, one pointing in)? */
export const isL = (outline: readonly Pt[]) => kneeOf(cornersOf(outline)) >= 0;

/** The rectangles of cores of `sizes` on an L (see the file's head), or null when not all of them fit. */
function onL(outline: readonly Pt[], sizes: readonly CoreSize[], clear: number): { pts: P2[][]; side: Side } | null {
  const o = cornersOf(outline), r = kneeOf(o);
  if (r < 0 || !sizes.length) return null;
  const n = o.length, R = o[r];
  const legs = [o[(r + n - 1) % n], o[(r + 1) % n]].map((far) => {
    const L = Math.hypot(far[0] - R[0], far[1] - R[1]), u = [(far[0] - R[0]) / L, (far[1] - R[1]) / L];
    const m: Pt = [R[0] + (u[0] * L) / 2, R[1] + (u[1] * L) / 2];
    const v = insidePoly([m[0] - u[1] * 0.01, m[1] + u[0] * 0.01], o) ? [-u[1], u[0]] : [u[1], -u[0]];   // inward
    return { L, u, v, idx: [] as number[] };
  }).sort((a, b) => a.L - b.L);
  const knee = legs.find((g) => g.L >= sizes[0].width - EPS);
  if (!knee) return null;
  const other = legs.find((g) => g !== knee)!;
  knee.idx.push(0);
  // the others alternate legs, the other leg first; a core whose leg in turn has no room goes to the other leg if that
  // has room, and the cores do not fit when neither has
  const room = (g: typeof knee, idx: number[]) => stations(g === knee ? sizes[0].width : 0, g.L, (g === knee ? idx.slice(1) : idx).map((i) => sizes[i].width), clear) !== null;
  for (let k = 1; k < sizes.length; k++) {
    const first = k % 2 ? other : knee, second = first === knee ? other : knee;
    const g = room(first, [...first.idx, k]) ? first : room(second, [...second.idx, k]) ? second : null;
    if (!g) return null;
    g.idx.push(k);
  }
  const out: P2[][] = [];
  for (const g of [knee, other]) {
    const isKnee = g === knee, rest = isKnee ? g.idx.slice(1) : g.idx;
    const a = isKnee ? sizes[0].width : 0;
    const at = stations(a, g.L, rest.map((i) => sizes[i].width), clear);
    if (!at) return null;
    const place = (i: number, s0: number) => {
      const { width, depth } = sizes[i];
      const P = (s: number, t: number) => ({ x: r4(snap(R[0] + g.u[0] * s + g.v[0] * t)), y: r4(snap(R[1] + g.u[1] * s + g.v[1] * t)) });
      out[i] = [P(s0, 0), P(s0 + width, 0), P(s0 + width, depth), P(s0, depth)];
    };
    if (isKnee) place(0, 0);
    rest.forEach((i, k) => place(i, at[k]));
  }
  const shapes = out.map((points, i) => ({ id: `c${i}`, points }));
  if (!shapes.every((s, j) => !coreWhy(outline, shapes, j, s.points))) return null;
  const kn = legs.find((g) => g === knee)!, side: Side = Math.abs(kn.v[1]) > Math.abs(kn.v[0]) ? (kn.v[1] > 0 ? "up" : "down") : (kn.v[0] > 0 ? "left" : "right");
  return { pts: out, side };
}

// ---- placing ----
export type CorePlaceOptions<C extends CoreLike = CoreLike> = {
  /** The cores as they stand, placed in their order with their own fields (ids, names, types) kept; also read for the
   *  facade they stand on. Default: `count` new cores of the settings' type and size. */
  keep?: readonly C[];
  /** Clearance from the facade's ends and between cores, metres (the studio: APARTMENT_CLEAR). Default 0. */
  clearance?: number;
  /** The site's north, degrees clockwise from the plan's up (y down); null or left out: no north. */
  north?: number | null;
  /** Every core at this size (width along its facade, depth into the building). */
  size?: CoreSize;
  /** The outlines the kept cores stood on before (a new outline picked), to read their sizes there. */
  sizesOn?: readonly (readonly P2[])[];
  /** The sizes of the core types, by type id (a typed core takes its type's size). */
  typeSizes?: Record<string, CoreSize>;
  /** Leave out the cores that do not fit, last first, rather than giving a reason. Default false. */
  leaveOut?: boolean;
};
/** `unchanged`: the studio's rule leaves the cores where they stand (no long facade, or no room for any core); `cores`
 *  then as given (no facade) or empty (no room), `dropped` as the studio counts them. */
export type CoresPlacement<C> = { cores: C[]; facade: CoreFacade | null; dropped: number; unchanged?: boolean } | { why: string };

const newCores = (c: CoreCount): CoreLike[] => Array.from({ length: c.count }, (_, k) => ({ id: `core-${k + 1}`, kind: "core", name: `Core ${k + 1}`, coreType: c.type, points: [] }));

/** Cores placed on an outline (see the file's head): without `opts` the building editor's placement, with them the
 *  Design Studio's. The reason when they do not fit (with `leaveOut`, those that fit). */
export function placeCores<C extends CoreLike = CoreLike>(outline: readonly Pt[], c: CoreCount, opts?: CorePlaceOptions<C>): CoresPlacement<C> {
  const n0 = outline.length;
  if (n0 < 3) return { why: textsIn(T).close };
  const cores = (opts?.keep ?? newCores(c)) as C[];
  const ring = outline.map((p) => ({ x: p[0], y: p[1] }));
  const sizeEdges = opts?.sizesOn?.length ? opts.sizesOn.flatMap((r) => sideEdges(r)) : sideEdges(ring);
  const sizes = cores.map((k) => opts?.size ?? (opts?.keep ? sizeOf(k, sizeEdges, opts.typeSizes) : { width: c.width, depth: c.depth }));
  const clear = opts?.clearance ?? 0;
  // the L: in both families, all or (leaving out) as many as fit
  for (let n = cores.length; n > 0 && cores.length; n--) {
    const l = onL(outline, sizes.slice(0, n), clear);
    if (l) return { cores: l.pts.map((points, i) => ({ ...cores[i], points })), facade: { side: l.side, why: "inner", facing: opts?.north != null ? facing(l.side, opts.north) : null }, dropped: cores.length - n };
    if (!opts?.leaveOut) break;
  }
  if (!opts) { const r = editorPlacement(outline, c); return ("why" in r ? r : { ...r, facade: null, dropped: 0 }) as CoresPlacement<C>; }
  return studioPlacement(ring, cores, sizes, clear, opts);
}

/** The building editor's placement on a rectangle (see the file's head). */
function editorPlacement(outline: readonly Pt[], c: CoreCount): { cores: CoreLike[] } | { why: string } {
  const n = outline.length;
  let best = -1, bestL = -1, bestY = -Infinity;
  for (let i = 0; i < n; i++) {
    const a = outline[i], b = outline[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), my = (a[1] + b[1]) / 2;
    if (L > bestL + 1e-6 || (Math.abs(L - bestL) < 1e-6 && my > bestY)) { best = i; bestL = L; bestY = my; }
  }
  const a = outline[best], b = outline[(best + 1) % n], L = bestL, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const ccw = signedArea(outline) > 0, v = ccw ? [-u[1], u[0]] : [u[1], -u[0]];   // inward
  const xs = outline.map((q) => q[0]), ys = outline.map((q) => q[1]);
  const depthRoom = Math.min(Math.max(...ys) - Math.min(...ys), Math.max(...xs) - Math.min(...xs));
  if (c.depth > depthRoom - 2 * GRID) return { why: textsIn(T).deep(num(c.depth + 2 * GRID, 2)) };
  if (c.count * c.width > L - 2 * GRID) return { why: textsIn(T).facade(c.count, num(c.width, 2), num(L, 2)) };
  const cores: CoreLike[] = [];
  for (let k = 0; k < c.count; k++) {
    const s0 = Math.max(0, Math.min(L - c.width, snap((L * (k + 0.5)) / c.count - c.width / 2)));
    const P = (s: number, t: number) => ({ x: snap(a[0] + u[0] * s + v[0] * t), y: snap(a[1] + u[1] * s + v[1] * t) });
    cores.push({ id: `core-${k + 1}`, kind: "core", name: `Core ${k + 1}`, coreType: c.type, points: [P(s0, 0), P(s0 + c.width, 0), P(s0 + c.width, c.depth), P(s0, c.depth)] } as CoreLike);
  }
  return { cores };
}

/** The Design Studio's placement on a rectangle (see the file's head). */
function studioPlacement<C extends CoreLike>(ring: readonly P2[], cores: C[], sizes: readonly CoreSize[], clear: number, opts: CorePlaceOptions<C>): CoresPlacement<C> {
  const facade = coreFacade(ring, cores, opts.north ?? null);
  if (!cores.length) return { cores: [], facade: null, dropped: 0, unchanged: true };
  if (!facade) return opts.leaveOut ? { cores: [...cores], facade: null, dropped: 0, unchanged: true } : { why: textsIn(T).noLong };
  const edges = sideEdges(ring);
  const horiz = facade.side === "up" || facade.side === "down";
  // the facade: the longest edge of that side
  const e = edges.filter((x) => x.side === facade.side).reduce((a, x) => (x.length > a.length ? x : a));
  const [t0, t1] = horiz ? [Math.min(e.a.x, e.b.x), Math.max(e.a.x, e.b.x)] : [Math.min(e.a.y, e.b.y), Math.max(e.a.y, e.b.y)];
  const line = horiz ? e.a.y : e.a.x;
  const inward = facade.side === "up" || facade.side === "left" ? 1 : -1;
  // as many as fit, in their order; the last ones are left out first
  let n = cores.length;
  let at: number[] | null = null;
  for (; n > 0; n--) {
    at = stations(t0, t1, sizes.slice(0, n).map((s) => s.width), clear);
    if (at || !opts.leaveOut) break;
  }
  if (!at) return opts.leaveOut ? { cores: [], facade, dropped: cores.length, unchanged: true } : { why: textsIn(T).onFacade(cores.length, !!clear) };
  const outline = ring.map((p) => [p.x, p.y] as Pt);
  const placed: C[] = [];
  for (let i = 0; i < n; i++) {
    const { width, depth } = sizes[i];
    const u0 = at[i], u1 = at[i] + width;
    const v0 = line, v1 = line + inward * depth;
    // the facade edge first
    const pts: P2[] = horiz
      ? [{ x: u0, y: v0 }, { x: u1, y: v0 }, { x: u1, y: v1 }, { x: u0, y: v1 }]
      : [{ x: v0, y: u0 }, { x: v0, y: u1 }, { x: v1, y: u1 }, { x: v1, y: u0 }];
    const core = { ...cores[i], points: pts.map((p) => ({ x: r4(p.x), y: r4(p.y) })) };
    // inside the outline, wholly
    if (boxInside(outline, boxOf(core.points))) placed.push(core);
  }
  const dropped = cores.length - placed.length;
  if (dropped && !opts.leaveOut) return { why: textsIn(T).onFacade(cores.length, !!clear) };
  return { cores: placed, facade, dropped };
}
