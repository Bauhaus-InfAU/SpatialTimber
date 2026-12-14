// The supports placed by spacing (IN134, H367): the studio's own placement, in place of her generator
// (`generateSupportPoints`, a column on every facade corner and random gaps between, which stays untouched in her copy).
//
// The supports stand around the building's outline (its whole perimeter, the gables included), at most the Supports
// layer's span apart, measured along the outline (around its corners), on the 0.625 m grid. A corner gets no column of
// its own; a column may still land on one. The rules, in order:
// 1. Anchors: every core corner within 2.5 m of the outline (her tolerance) puts a column on the outline there (the
//    walls off the core need something to bear on). These never move.
// 2. The outline splits into its two long facades and its two gables (the sides across the building at either end of
//    its long direction). The facade with the cores' anchors (the one nearest the cores; without cores the one lower on
//    the plan, her seed's side) is filled first: between two anchors evenly, at most the span apart. Without an anchor
//    on it, its middle takes the first column, so the row is symmetric along the building.
// 3. Beyond the outermost anchor the stretch runs on around the building's corner and along the gable; it is spaced as
//    if the other facade's end were this one's mirror, so the gable's columns stand symmetric about its middle.
// 4. Every column of that facade is projected straight across the building onto the other facade (the same place
//    along the building), so the columns face each other (2026-12-09: "go for mirrored"); a projection within
//    two grid steps of a core's anchor there is left out.
// 5. A column that lands within two grid steps (1.25 m) of a corner, measured along the outline, moves onto the
//    corner when the stretches beside it then stay between half the span and the span (a projected pair moves
//    together, or not at all); otherwise it stays where the spacing put it.
// 6. Any stretch still longer than the span (a facade whose jogs make it longer than its opposite) is cut evenly.
// An outline that does not split into two facades and two gables is spaced evenly all round between its anchors.
// Deterministic: the same outline, cores and span give the same columns. No React here.
import { GRID_STEP, SUPPORT_MAX_SPACING } from "../building/her";
import type { Point2D, Shape, SupportPoint } from "../building/her";
import { coreAreaInside } from "../building/model";
import type { BuildingInputs } from "../building/model";

const G = GRID_STEP;
const EPS = 1e-6;
/** A core corner this close to the outline anchors a column on it (her CORE_ANCHOR_TOLERANCE, 2.5 m). */
export const CORE_ANCHOR_TOLERANCE = 4 * G;
/** A column this close to a corner (along the outline) moves onto it when the span allows. */
export const CORNER_SNAP = 2 * G;
/** A point further from every outline than this is no facade support (as a support clicked on the plan, 3 m). */
export const SUPPORT_REACH = 3;

type Edge = { a: Point2D; b: Point2D; len: number; dir: Point2D; s0: number };
export type Loop = { edges: Edge[]; length: number };

const dist = (p: Point2D, q: Point2D) => Math.hypot(p.x - q.x, p.y - q.y);

/** The ring as a loop of edges with their arc lengths; repeated points and points in line with their neighbours
 *  dropped, so every vertex is a real corner. Null for fewer than three corners. */
export function loopOf(ring: readonly Point2D[]): Loop | null {
  let pts = ring.filter((p, i) => dist(p, ring[(i + ring.length - 1) % ring.length]) > EPS);
  for (let changed = true; changed && pts.length > 3; ) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[(i + pts.length - 1) % pts.length], c = pts[i], n = pts[(i + 1) % pts.length];
      const l1 = dist(p, c), l2 = dist(c, n);
      const cross = (c.x - p.x) * (n.y - c.y) - (c.y - p.y) * (n.x - c.x);
      if (l1 < EPS || l2 < EPS || Math.abs(cross) < 1e-7 * l1 * l2) {
        pts = pts.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  if (pts.length < 3) return null;
  const edges: Edge[] = [];
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = dist(a, b);
    edges.push({ a, b, len, dir: { x: (b.x - a.x) / len, y: (b.y - a.y) / len }, s0: s });
    s += len;
  }
  return { edges, length: s };
}

const mod = (s: number, L: number) => ((s % L) + L) % L;
/** The arc length from `a` forward to `b`. */
const fwd = (a: number, b: number, L: number) => {
  const d = mod(b - a, L);
  return d > L - EPS ? 0 : d;
};
const near = (a: number, b: number, L: number) => Math.min(fwd(a, b, L), fwd(b, a, L));

function edgeAt(loop: Loop, s: number): Edge {
  const t = mod(s, loop.length);
  for (const e of loop.edges) if (t < e.s0 + e.len - EPS) return e;
  return loop.edges[loop.edges.length - 1];
}

export function pointAt(loop: Loop, s: number): Point2D {
  const e = edgeAt(loop, s);
  const t = Math.min(e.len, Math.max(0, mod(s, loop.length) - e.s0));
  return { x: r4(e.a.x + e.dir.x * t), y: r4(e.a.y + e.dir.y * t) };
}
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;

/** The nearest point of the loop to `p`: its arc and distance. */
export function arcOf(loop: Loop, p: Point2D): { s: number; d: number } {
  let best = { s: 0, d: Infinity };
  for (const e of loop.edges) {
    const t = Math.min(e.len, Math.max(0, (p.x - e.a.x) * e.dir.x + (p.y - e.a.y) * e.dir.y));
    const d = Math.hypot(e.a.x + e.dir.x * t - p.x, e.a.y + e.dir.y * t - p.y);
    if (d < best.d - EPS) best = { s: e.s0 + t, d };
  }
  return best;
}

/** An arc moved to the 0.625 m grid along its edge (from the edge's start, which lies on the grid). */
function snapArc(loop: Loop, s: number): number {
  const e = edgeAt(loop, s);
  const t = mod(s, loop.length) - e.s0;
  return e.s0 + Math.min(e.len, Math.max(0, Math.round(t / G) * G));
}

/** The places strictly inside a stretch of length `D` that cut it evenly into pieces at most `span` long: on the grid
 *  (whole grid steps, rounded toward the stretch's middle, so the cut is symmetric) when the stretch is a whole number
 *  of steps, else exactly even. Empty when the stretch is no longer than the span. */
export function evenStops(D: number, span: number): number[] {
  const maxSteps = Math.floor(span / G + 1e-6);
  const T = D / G;
  if (maxSteps >= 1 && Math.abs(T - Math.round(T)) < 1e-6) {
    const t = Math.round(T);
    if (t <= maxSteps) return [];
    const n = Math.ceil(t / maxSteps);
    const out: number[] = [];
    for (let k = 1; k < n; k++) {
      const x = (k * t) / n;
      const f = x - Math.floor(x);
      out.push((Math.abs(f - 0.5) < 1e-9 ? (2 * k < n ? Math.ceil(x) : Math.floor(x)) : Math.round(x)) * G);
    }
    return out;
  }
  if (D <= span + EPS) return [];
  const n = Math.ceil(D / span - 1e-9);
  return Array.from({ length: n - 1 }, (_, i) => ((i + 1) * D) / n);
}

type Axis = "x" | "y";
type Chain = { edges: number[]; s: number; len: number; side: number };
type Run = { s: number; len: number };
type Parts = { k: Axis; o: Axis; chains: [Chain, Chain]; gables: { lo: Run; hi: Run }; startsAt: ["lo", "hi"] };

/** The loop's two long facades (chains from gable to gable) and its two gables, or null when it does not split so. */
function partsOf(loop: Loop): Parts | null {
  const E = loop.edges, n = E.length;
  const xs = E.map((e) => e.a.x), ys = E.map((e) => e.a.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const k: Axis = w >= h ? "x" : "y", o: Axis = k === "x" ? "y" : "x";
  const lo = Math.min(...E.map((e) => e.a[k])), hi = Math.max(...E.map((e) => e.a[k]));
  const across = (e: Edge) => Math.abs(e.dir[k]) < Math.abs(e.dir[o]);
  const at = (v: number) => E.map((e, i) => (across(e) && Math.abs(e.a[k] - v) < G / 4 && Math.abs(e.b[k] - v) < G / 4 ? i : -1)).filter((i) => i >= 0);
  const runOf = (m: number[]): number[] | null => {
    if (!m.length) return null;
    // the shortest stretch of edges holding all of them: the loop without its largest gap between two of them
    let gapAt = m.length - 1, gap = m[0] + n - m[m.length - 1];
    for (let j = 0; j + 1 < m.length; j++) if (m[j + 1] - m[j] > gap) { gap = m[j + 1] - m[j]; gapAt = j; }
    const first = m[(gapAt + 1) % m.length], count = (m[gapAt] - first + n) % n + 1;
    return Array.from({ length: count }, (_, i) => (first + i) % n);
  };
  const rl = runOf(at(lo)), rh = runOf(at(hi));
  if (!rl || !rh || rl.some((i) => rh.includes(i))) return null;
  const run = (r: number[]): Run => ({ s: E[r[0]].s0, len: r.reduce((x, i) => x + E[i].len, 0) });
  const gl = run(rl), gh = run(rh);
  const chain = (from: number[], to: number[]): Chain | null => {
    const a = (from[from.length - 1] + 1) % n, b = to[0];
    const count = (b - a + n) % n;
    if (count < 1) return null;
    const edges = Array.from({ length: count }, (_, i) => (a + i) % n);
    const len = edges.reduce((x, i) => x + E[i].len, 0);
    const side = edges.reduce((x, i) => x + ((E[i].a[o] + E[i].b[o]) / 2) * E[i].len, 0) / len;
    return { edges, s: E[a].s0, len, side };
  };
  const A = chain(rl, rh), B = chain(rh, rl);
  if (!A || !B) return null;
  return { k, o, chains: [A, B], gables: { lo: gl, hi: gh }, startsAt: ["lo", "hi"] };
}

const within = (c: Chain | Run, s: number, L: number) => fwd(c.s, s, L) <= c.len + EPS;

/** The point of chain `q` straight across from `p` (the same place along the building), as an arc on the grid, or null
 *  where `q` does not reach that far. */
function across(loop: Loop, parts: Parts, q: Chain, p: Point2D): number | null {
  const { k, o } = parts;
  let best: { s: number; d: number } | null = null;
  for (const i of q.edges) {
    const e = loop.edges[i];
    if (Math.abs(e.dir[k]) < Math.abs(e.dir[o])) continue;
    const [u0, u1] = [Math.min(e.a[k], e.b[k]), Math.max(e.a[k], e.b[k])];
    if (p[k] < u0 - EPS || p[k] > u1 + EPS) continue;
    const t = Math.min(e.len, Math.max(0, (p[k] - e.a[k]) / e.dir[k]));
    const d = Math.abs(e.a[o] + e.dir[o] * t - p[o]);
    if (!best || d < best.d - EPS) best = { s: e.s0 + t, d };
  }
  return best ? snapArc(loop, best.s) : null;
}

type Col = { s: number; fixed: boolean; role: "p" | "q" | "gable" | "fill"; partner?: Col };

/** Sorted arcs of the columns and the cyclic stretch after each. */
function gapsOf(cols: readonly Col[], L: number): number[] {
  const s = cols.map((c) => c.s);
  return s.map((x, i) => (s.length === 1 ? L : fwd(x, s[(i + 1) % s.length], L)));
}
const sortCols = (cols: Col[], L: number) => cols.sort((a, b) => mod(a.s, L) - mod(b.s, L));

/** Rule 6: every stretch longer than the span cut evenly. */
function repair(loop: Loop, cols: Col[], span: number): Col[] {
  const L = loop.length;
  if (!cols.length) return cols;
  sortCols(cols, L);
  const add: Col[] = [];
  const gaps = gapsOf(cols, L);
  cols.forEach((c, i) => {
    if (gaps[i] <= span + EPS) return;
    for (const off of evenStops(gaps[i], span)) add.push({ s: mod(c.s + off, L), fixed: false, role: "fill" });
  });
  return sortCols([...cols, ...add], L);
}

/** Rule 5: columns within CORNER_SNAP of a corner moved onto it when the stretches beside them stay between half the
 *  span and the span. */
function snapCorners(loop: Loop, parts: Parts | null, q: Chain | null, cols: Col[], span: number): Col[] {
  const L = loop.length;
  const corners = loop.edges.map((e) => e.s0);
  for (const c of sortCols(cols.slice(), L)) {
    if (c.fixed || c.role === "q") continue;
    const corner = corners.filter((v) => near(v, c.s, L) > EPS && near(v, c.s, L) <= CORNER_SNAP + EPS).sort((u, v) => near(u, c.s, L) - near(v, c.s, L))[0];
    if (corner === undefined || cols.some((x) => x !== c && near(x.s, corner, L) < G / 4)) continue;
    const moves = new Map<Col, number>([[c, corner]]);
    if (c.partner) {
      const t = parts && q ? across(loop, parts, q, pointAt(loop, corner)) : null;
      if (t === null || cols.some((x) => x !== c.partner && near(x.s, t, L) < G / 4)) continue;
      moves.set(c.partner, t);
    }
    const trial = sortCols(cols.map((x) => ({ ...x, s: moves.get(x) ?? x.s, was: x })), L) as (Col & { was: Col })[];
    const gaps = gapsOf(trial, L);
    const ok = trial.every((x, i) => {
      const prev = (i + trial.length - 1) % trial.length;
      const moved = moves.has(x.was) || moves.has(trial[(i + 1) % trial.length].was);
      const fits = (g: number) => g <= span + EPS && g >= span / 2 - EPS;
      return !moved || (fits(gaps[i]) && fits(gaps[prev]));
    });
    if (!ok) continue;
    for (const [x, s] of moves) x.s = s;
  }
  return sortCols(cols, L);
}

/** The columns of one outline loop (arcs), given its anchors (arcs on the grid). */
function placeOnLoop(loop: Loop, anchors: number[], span: number): number[] {
  const L = loop.length;
  const parts = partsOf(loop);
  if (!parts) {
    // evenly all round between the anchors; without one, from the middle of the longest edge
    const longest = loop.edges.reduce((a, e) => (e.len > a.len + EPS ? e : a));
    const fixed = anchors.length ? anchors : [snapArc(loop, longest.s0 + longest.len / 2)];
    let cols: Col[] = fixed.map((s) => ({ s, fixed: anchors.length > 0, role: "p" as const }));
    cols = repair(loop, cols, span);
    return repair(loop, snapCorners(loop, null, null, cols, span), span).map((c) => c.s);
  }
  const [A, B] = parts.chains;
  const count = (c: Chain) => anchors.filter((a) => within(c, a, L)).length;
  const pi = count(A) !== count(B) ? (count(A) > count(B) ? 0 : 1) : A.side >= B.side ? 0 : 1;
  const P = parts.chains[pi], Q = parts.chains[1 - pi];
  // the gable before P's start and after its end
  const gBefore = parts.startsAt[pi] === "lo" ? parts.gables.lo : parts.gables.hi;
  const gAfter = parts.startsAt[pi] === "lo" ? parts.gables.hi : parts.gables.lo;
  const onP = anchors.filter((a) => within(P, a, L)).sort((a, b) => fwd(P.s, a, L) - fwd(P.s, b, L));
  // without an anchor on it, the facade's middle takes the first column
  const base = onP.length ? onP : [snapArc(loop, P.s + P.len / 2)];
  const pCols: Col[] = base.map((s) => ({ s, fixed: onP.length > 0, role: "p" as const }));
  const gable: Col[] = [];
  // between two anchors: evenly
  for (let i = 0; i + 1 < base.length; i++) {
    for (const off of evenStops(fwd(base[i], base[i + 1], L), span)) pCols.push({ s: mod(base[i] + off, L), fixed: false, role: "p" });
  }
  // beyond the outermost ones: on around the corner and along the gable, the other facade's end taken as this one's mirror
  const first = base[0], last = base[base.length - 1];
  const ends: { from: number; E: number; g: Run; sign: 1 | -1 }[] = [
    { from: first, E: fwd(P.s, first, L), g: gBefore, sign: -1 },
    { from: last, E: P.len - fwd(P.s, last, L), g: gAfter, sign: 1 },
  ];
  for (const { from, E, g, sign } of ends) {
    for (const off of evenStops(2 * E + g.len, span)) {
      if (off <= E + EPS) pCols.push({ s: mod(from + sign * off, L), fixed: false, role: "p" });
      else if (off < E + g.len - EPS) gable.push({ s: mod(from + sign * off, L), fixed: false, role: "gable" });
    }
  }
  // straight across onto the other facade, clear of the anchors there
  const others = anchors.filter((a) => !onP.some((b) => near(a, b, L) < G / 4));
  const qCols: Col[] = [];
  for (const c of pCols) {
    const t = across(loop, parts, Q, pointAt(loop, c.s));
    if (t === null || others.some((a) => near(a, t, L) < 2 * G - EPS) || qCols.some((x) => near(x.s, t, L) < G / 4)) continue;
    const qc: Col = { s: t, fixed: false, role: "q", partner: c };
    c.partner = qc;
    qCols.push(qc);
  }
  let cols: Col[] = [];
  for (const c of [...pCols, ...others.map((s) => ({ s, fixed: true, role: "p" as const })), ...gable, ...qCols]) {
    const dup = cols.find((x) => near(x.s, c.s, L) < G / 4);
    if (!dup) cols.push(c);
    else if (c.fixed && !dup.fixed) cols = cols.map((x) => (x === dup ? c : x));
  }
  // a partner dropped as a duplicate no longer moves with its column
  const kept = new Set(cols);
  for (const c of cols) if (c.partner && !kept.has(c.partner)) c.partner = undefined;
  cols = snapCorners(loop, parts, Q, sortCols(cols, L), span);
  cols = repair(loop, cols, span);
  cols = snapCorners(loop, parts, Q, cols, span);
  return repair(loop, cols, span).map((c) => c.s);
}

const ringsOf = (contours: readonly Shape[]) => contours.filter((c) => c.kind === "contour").map((c) => loopOf(c.points)).filter((l): l is Loop => !!l);

/** The loop a point belongs to (the nearest within `reach`), with its arc there. */
function homeOf(loops: readonly Loop[], p: Point2D, reach = SUPPORT_REACH): { i: number; s: number; d: number } | null {
  let best: { i: number; s: number; d: number } | null = null;
  loops.forEach((l, i) => {
    const a = arcOf(l, p);
    if (a.d <= reach + EPS && (!best || a.d < best.d - EPS)) best = { i, s: a.s, d: a.d };
  });
  return best;
}

/** IN134: the supports of an outline placed by spacing (see the file's head): at most `span` apart along the outline,
 *  the cores' anchors kept, facing each other across the building. `cores`: the cores standing in the outline. */
export function spacedSupports(contours: readonly Shape[], cores: readonly Shape[], span: number, nextId: () => string): SupportPoint[] {
  const loops = ringsOf(contours);
  const anchors: number[][] = loops.map(() => []);
  for (const core of cores) {
    for (const corner of core.points) {
      const h = homeOf(loops, corner, CORE_ANCHOR_TOLERANCE);
      if (!h) continue;
      const s = snapArc(loops[h.i], h.s);
      if (!anchors[h.i].some((a) => near(a, s, loops[h.i].length) < G / 4)) anchors[h.i].push(s);
    }
  }
  const out: SupportPoint[] = [];
  loops.forEach((loop, i) => {
    for (const s of placeOnLoop(loop, anchors[i], span)) {
      const p = pointAt(loop, s);
      if (!out.some((q) => dist(p, q) < G / 4)) out.push({ id: nextId(), x: p.x, y: p.y });
    }
  });
  return out;
}

/** The supports further apart than `span` along the outline (around its corners, the gables included): both ends of
 *  every such stretch. A point further than 3 m from every outline is no facade support and is left out; a lone support
 *  on an outline longer than the span is too far from itself all round. */
export function overSpacedAlong(contours: readonly Shape[], points: readonly SupportPoint[], span: number): Set<string> {
  const loops = ringsOf(contours);
  const over = new Set<string>();
  const per = loops.map(() => [] as { id: string; s: number }[]);
  for (const p of points) {
    const h = homeOf(loops, p);
    if (h) per[h.i].push({ id: p.id, s: h.s });
  }
  per.forEach((list, i) => {
    const L = loops[i].length;
    list.sort((a, b) => a.s - b.s);
    list.forEach((x, j) => {
      const y = list[(j + 1) % list.length];
      const gap = list.length === 1 ? L : fwd(x.s, y.s, L);
      if (gap > span + 1e-4) {
        over.add(x.id);
        over.add(y.id);
      }
    });
  });
  return over;
}

/** `points` with every stretch along the outline longer than `span` cut evenly by new supports (on the grid when the
 *  stretch is a whole number of grid steps). An outline without a support gets none. */
export function fillWideGaps(contours: readonly Shape[], points: readonly SupportPoint[], nextId: () => string, span: number): SupportPoint[] {
  const loops = ringsOf(contours);
  const out = points.slice();
  const per = loops.map(() => [] as number[]);
  for (const p of points) {
    const h = homeOf(loops, p);
    if (h) per[h.i].push(h.s);
  }
  per.forEach((arcs, i) => {
    const loop = loops[i];
    if (!arcs.length) return;
    const cols = repair(loop, arcs.map((s) => ({ s, fixed: true, role: "p" as const })), span);
    for (const c of cols) {
      if (c.role !== "fill") continue;
      const p = pointAt(loop, c.s);
      out.push({ id: nextId(), x: p.x, y: p.y });
    }
  });
  return out;
}

/** The point of the outline (any side, the gables included) nearest `p`, on the 0.625 m grid along its side: where a
 *  support clicked or dragged on the plan goes. Null without an outline. */
export function projectToOutline(contours: readonly Shape[], p: Point2D): { point: Point2D; distance: number } | null {
  const loops = ringsOf(contours);
  let best: { point: Point2D; distance: number } | null = null;
  for (const loop of loops) {
    const a = arcOf(loop, p);
    const q = pointAt(loop, snapArc(loop, a.s));
    const d = dist(p, q);
    if (!best || d < best.distance - EPS) best = { point: q, distance: d };
  }
  return best;
}

// ── the building's supports: the span it keeps, the hand ones that stay, the placement with them ──

/** The largest span the Supports layer offers: her generator's 6.25 m; the smallest: her 3.75 m minimum gap. */
export const SPAN_MAX = SUPPORT_MAX_SPACING;
export const SPAN_MIN = 6 * G;
/** The span stored with the building (the Supports layer's), on the grid between SPAN_MIN and SPAN_MAX; else 6.25 m. */
export function supportSpanOf(b: { params?: { supports?: { span?: unknown } } }): number {
  const v = b.params?.supports?.span;
  return typeof v === "number" && Number.isFinite(v) ? Math.min(SPAN_MAX, Math.max(SPAN_MIN, Math.round(v / G) * G)) : SPAN_MAX;
}

const boxOf = (pts: readonly Point2D[]) => ({ x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) });
/** A point in a core: inside its box or on its sides, but not at one of its corners (where a core's anchor stands). */
export const insideCore = (p: Point2D, cores: readonly Shape[]) =>
  cores.some((c) => {
    const k = boxOf(c.points);
    const inBox = p.x > k.x0 - 1e-3 && p.x < k.x1 + 1e-3 && p.y > k.y0 - 1e-3 && p.y < k.y1 + 1e-3;
    return inBox && !c.points.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.05);
  });

type BySupport = SupportPoint & { by?: "auto" | "hand" };

/** The supports adjusted by hand that still fit the building (IN93): on its outline (any side, the gables included) and
 *  outside every core. */
export function handSupportsThatFit(b: Pick<BuildingInputs, "shapes" | "supportPoints">): SupportPoint[] {
  const contours = b.shapes.filter((s) => s.kind === "contour");
  const cores = b.shapes.filter((s) => s.kind === "core");
  return (b.supportPoints as BySupport[]).filter((p) => {
    if (p.by !== "hand") return false;
    const on = projectToOutline(contours, p);
    return !!on && on.distance < 0.05 && !insideCore(p, cores);
  });
}

/** The building's supports placed by spacing (`spacedSupports`, the cores standing in the outline), keeping `keep`
 *  (hand supports): a placed one within two grid steps of a kept one is left out, then every stretch over the span is
 *  cut evenly. A placed support where one of the building's stands already keeps that one's id. */
export function placeSupportsKeeping(b: Pick<BuildingInputs, "shapes" | "supportPoints">, keep: readonly SupportPoint[], span: number, nextId: () => string): SupportPoint[] {
  const contours = b.shapes.filter((s) => s.kind === "contour");
  if (!contours.length) return keep.slice();
  const cores = b.shapes.filter((s) => s.kind === "core" && coreAreaInside(contours, [s]) > 1e-6);
  const was = (b.supportPoints as BySupport[]).filter((p) => !keep.includes(p));
  const used = new Set<string>();
  const idAt = (p: Point2D) => {
    const q = was.find((x) => !used.has(x.id) && dist(x, p) < 1e-3);
    if (q) used.add(q.id);
    return q?.id ?? nextId();
  };
  const placed = spacedSupports(contours, cores, span, () => "").filter((p) => !keep.some((h) => dist(h, p) < 2 * G - EPS));
  const merged = [...keep, ...placed.map((p) => ({ id: idAt(p), x: p.x, y: p.y }))];
  const out = keep.length ? fillWideGaps(contours, merged, () => "", span) : merged;
  return out.map((p) => (p.id ? p : { id: idAt(p), x: p.x, y: p.y }));
}

/** The supports that stand where no support may: off the outline (further than 5 cm from every side) or inside a core
 *  (2026-12-10: "the supports are placed outside the outline, this should not be possible"). */
export function supportsOffOutline(b: Pick<BuildingInputs, "shapes" | "supportPoints">): SupportPoint[] {
  const contours = b.shapes.filter((s) => s.kind === "contour");
  if (!contours.length) return b.supportPoints.slice();
  const cores = b.shapes.filter((s) => s.kind === "core");
  return b.supportPoints.filter((p) => {
    const on = projectToOutline(contours, p);
    return !on || on.distance >= 0.05 || insideCore(p, cores);
  });
}

/** The building with its supports on its outline: unchanged (the same object) when every support stands on it and
 *  outside every core, else the supports placed again by spacing at the building's span, the hand ones that still fit
 *  kept (IN93, IN134). No outline: no supports. Every change of the building passes through it (ui/useBuilding.ts
 *  `setBuilding`), so no edit of the outline or the cores can leave a support behind. */
export function supportsOnOutline(b: BuildingInputs, nextId: () => string): BuildingInputs {
  if (!b.supportPoints.length || !supportsOffOutline(b).length) return b;
  if (!b.shapes.some((s) => s.kind === "contour")) return { ...b, supportPoints: [] };
  return { ...b, supportPoints: placeSupportsKeeping(b, handSupportsThatFit(b), supportSpanOf(b), nextId) };
}
