// The cores placed automatically (H318, IN86): when a building is picked ("Use this building", src/site/apply.ts) and on
// "Place the cores again" in a core's bar. Before H318 nothing placed them: the cores of the building open before (the
// seed's two, or another project's) stayed where they were when they lay inside the new outline. Now they are spaced
// evenly along one long facade, each core in the middle of an equal stretch of the building (each serves an equal stretch
// of apartments), and the facade is chosen by its use: the long facade that gets the least sun, the one facing north
// (from the site's north, `SiteRef.northDeg`, degrees clockwise from the plan's up; the plan's y points down), so the
// sunny facade stays free for living rooms. Without a north (no site), or with north along the building so both long
// facades get the same sun, the cores keep today's facade: the one most of them stand on, else her seed's (the
// lower one on the plan, larger y). The cores keep their number, names, types and sizes; they stay inside the outline,
// on the 0.625 m grid, and clear of the outline's ends (and of each other) by at least one apartment: her generator's
// narrowest apartment at a building's end, a full-depth unit 7 grid steps (4.375 m) wide (her layout.ts MIN_UNIT_SPAN,
// catalog.ts). A core that cannot be placed so is left out (the words say how many). No React here.
import { CORE_TYPES, GRID_STEP, SUPPORT_MAX_SPACING, polygonArea, syncCoreAnchors } from "../building/her";
import type { Point2D, Shape, SupportPoint } from "../building/her";
import { coreAreaInside } from "../building/model";
import type { BuildingInputs } from "../building/model";
import { handSupportsThatFit, overSpacedAlong, placeSupportsKeeping, supportSpanOf } from "./supportsSpaced";

/** One apartment clear of each end and between cores: her MIN_UNIT_SPAN (layout.ts), 7 grid steps. */
export const END_CLEAR = 7 * GRID_STEP;
const EPS = 1e-6;
const DEG = Math.PI / 180;

export type Side = "up" | "down" | "left" | "right";
/** The outward normal of each side of the plan (y down: "up" is -y). */
const NORMAL: Record<Side, Point2D> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** The plan's north as a unit vector (y down): `northDeg` clockwise from the plan's up. */
export const northVector = (northDeg: number): Point2D => ({ x: Math.sin(northDeg * DEG), y: -Math.cos(northDeg * DEG) });

/** The compass word for a side's outward normal, given north on the plan ("north", "north-east", ...). */
export function facing(side: Side, northDeg: number): string {
  const n = NORMAL[side];
  // the normal's bearing clockwise from the plan's up, then from north
  const planDeg = Math.atan2(n.x, -n.y) / DEG;
  const b = (((planDeg - northDeg) % 360) + 360) % 360;
  return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(b / 45) % 8];
}

type Edge = { a: Point2D; b: Point2D; side: Side; length: number };

/** The axis-parallel edges of a ring with their outward side (a point just outside the edge's middle is not inside). */
function sideEdges(ring: readonly Point2D[]): Edge[] {
  const out: Edge[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < EPS || (Math.abs(dx) > EPS && Math.abs(dy) > EPS)) continue;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const sides: Side[] = Math.abs(dy) < EPS ? ["up", "down"] : ["left", "right"];
    const side = sides.find((s) => !inside(ring, { x: mid.x + NORMAL[s].x * 0.01, y: mid.y + NORMAL[s].y * 0.01 }));
    if (side) out.push({ a, b, side, length });
  }
  return out;
}

function inside(ring: readonly Point2D[], p: Point2D): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

const boxOf = (pts: readonly Point2D[]) => ({
  x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)),
  y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)),
});

/** The side of the outline a core stands on: the side of its box nearest an outline edge of that side (within a
 *  quarter grid step), else null. */
function sideOfCore(core: Shape, edges: readonly Edge[]): Side | null {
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
    if (d <= GRID_STEP / 4 && (!best || d < best.d)) best = { side: e.side, d };
  }
  return best?.side ?? null;
}

/** A core's width along its facade and depth into the building: its type's, else its box's as it stands (along the side
 *  it stands on), else the shorter side as the width. */
function sizeOf(core: Shape, edges: readonly Edge[]): { width: number; depth: number } {
  const t = core.coreType ? CORE_TYPES.find((x) => x.id === core.coreType) : null;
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
  /** why this facade: the one facing north the most, or today's (no north, or north along the building) */
  why: "north" | "today";
  /** the facade's compass word when north is known */
  facing: string | null;
};

/** The long facade the cores go against (see the file's head). `outline` is the building's outline ring; `cores` the
 *  cores as they stand (for today's facade); `northDeg` null when the site gives no north. */
export function coreFacade(outline: readonly Point2D[], cores: readonly Shape[], northDeg: number | null): CoreFacade | null {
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
  // today's facade: the long side most of the cores stand on, else her seed's (down, or right on an upright outline)
  const count = (s: Side) => cores.filter((c) => sideOfCore(c, edges) === s).length;
  const side = has.length === 1 ? has[0] : count(long[0]) > count(long[1]) ? long[0] : long[1];
  return { side, why: "today", facing: word(side) };
}

export type CoresPlaced = {
  building: BuildingInputs;
  facade: CoreFacade | null;
  /** cores placed */
  placed: number;
  /** cores left out (no room for them with an apartment's clearance) */
  dropped: number;
};

/** Where `n` cores of the given widths stand along a facade from `t0` to `t1` (their left ends on the grid), or null
 *  when they do not fit: first each core in the middle of an equal stretch of the whole facade; when that brings a core
 *  nearer an end or another core than one apartment, equal gaps at the ends and between the cores. */
export function stations(t0: number, t1: number, widths: readonly number[]): number[] | null {
  const n = widths.length;
  if (!n) return [];
  // to the grid; a core halfway between two grid places goes toward the facade's middle, so the row stays symmetric
  const mid = (t0 + t1) / 2;
  const snap = (v: number, centre: number) => {
    const q = v / GRID_STEP, f = q - Math.floor(q);
    const k = Math.abs(f - 0.5) < 1e-6 ? (centre > mid + EPS ? Math.floor(q) : Math.ceil(q)) : Math.round(q);
    return k * GRID_STEP;
  };
  const lay = (a: number, b: number) => widths.map((w, i) => { const c = a + ((i + 0.5) * (b - a)) / n; return snap(c - w / 2, c); });
  const gaps = () => {
    const g = (t1 - t0 - widths.reduce((x, w) => x + w, 0)) / (n + 1);
    let at = t0;
    return widths.map((w) => { const x = at + g; at = x + w; return snap(x, x + w / 2); });
  };
  const ok = (xs: number[]) =>
    xs.every((x, i) => x >= t0 + END_CLEAR - EPS && x + widths[i] <= t1 - END_CLEAR + EPS && (i === 0 || x >= xs[i - 1] + widths[i - 1] + END_CLEAR - EPS));
  const whole = lay(t0, t1);
  if (ok(whole)) return whole;
  const even = gaps();
  return ok(even) ? even : null;
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;

/** The building with its cores placed along the facade `coreFacade` chooses (see the file's head). Unchanged when there
 *  is no outline or no core. The supports, if any, follow the cores (her `syncCoreAnchors`, as a moved core's do).
 *  `sizesOn`: the shapes the cores stood among before (a pick replaces the outline), to read their sizes there. */
/** IN103: `size` places every core at that size (the Cores layer's width along the facade and depth into the building). */
export function placeCores(b: BuildingInputs, opts: { nextId?: () => string; sizesOn?: readonly Shape[]; size?: { width: number; depth: number } } = {}): CoresPlaced {
  const nextId = opts.nextId ?? (() => `support-${Math.random().toString(36).slice(2, 10)}`);
  const contours = b.shapes.filter((s) => s.kind === "contour");
  const cores = b.shapes.filter((s) => s.kind === "core");
  const same: CoresPlaced = { building: b, facade: null, placed: 0, dropped: 0 };
  if (!contours.length || !cores.length) return same;
  // the largest outline holds the cores
  const outline = contours.reduce((a, c) => (polygonArea(c.points) > polygonArea(a.points) ? c : a));
  const ring = outline.points;
  const facade = coreFacade(ring, cores, b.site?.northDeg ?? null);
  if (!facade) return same;
  const edges = sideEdges(ring);
  // a core's size read where it stood: on the outline before a pick (`sizesOn`), else on this one
  const sizeEdges = opts.sizesOn?.length ? opts.sizesOn.filter((s) => s.kind === "contour").flatMap((c) => sideEdges(c.points)) : edges;
  const sizes = cores.map((c) => opts.size ?? sizeOf(c, sizeEdges));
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
    at = stations(t0, t1, sizes.slice(0, n).map((s) => s.width));
    if (at) break;
  }
  if (!at) return { ...same, facade, dropped: cores.length };
  let placed: Shape[] = [];
  for (let i = 0; i < n; i++) {
    const { width, depth } = sizes[i];
    const u0 = at[i], u1 = at[i] + width;
    const v0 = line, v1 = line + inward * depth;
    // the facade edge first, as her cores are drawn
    const pts: Point2D[] = horiz
      ? [{ x: u0, y: v0 }, { x: u1, y: v0 }, { x: u1, y: v1 }, { x: u0, y: v1 }]
      : [{ x: v0, y: u0 }, { x: v0, y: u1 }, { x: v1, y: u1 }, { x: v1, y: u0 }];
    const core: Shape = { ...cores[i], points: pts.map((p) => ({ x: r4(p.x), y: r4(p.y) })) };
    // inside the outline, wholly
    if (coreAreaInside([outline], [core]) >= polygonArea(core.points) * 0.999) placed.push(core);
  }
  const keepIds = new Set(placed.map((c) => c.id));
  const byId = new Map(placed.map((c) => [c.id, c] as const));
  const shapes = b.shapes.filter((s) => s.kind !== "core" || keepIds.has(s.id)).map((s) => byId.get(s.id) ?? s);
  // the supports follow the cores, one core after the other (her rule for a moved core)
  let supportPoints: SupportPoint[] = b.supportPoints;
  if (supportPoints.length) {
    let now = cores.slice();
    for (const before of cores) {
      const after = byId.get(before.id) ?? null;
      now = now.flatMap((c) => (c.id === before.id ? (after ? [after] : []) : [c]));
      supportPoints = syncCoreAnchors(supportPoints, contours, now, before, after, nextId);
    }
  }
  placed = shapes.filter((s) => s.kind === "core");
  return { building: { ...b, shapes, supportPoints }, facade, placed: placed.length, dropped: cores.length - placed.length };
}

/** The words of a placement, for the step's note ("the cores on the north-east facade, evenly spaced"). */
export function placedWords(p: CoresPlaced): string {
  if (!p.facade || (!p.placed && !p.dropped)) return "";
  const where = p.facade.why === "north" && p.facade.facing ? `the ${p.facade.facing} facade, the one with the least sun` : "the facade they stood on";
  const left = p.dropped ? `; ${p.dropped} ${p.dropped === 1 ? "core" : "cores"} left out (no room with an apartment at each end)` : "";
  return p.placed ? `${p.placed === 1 ? "the core" : `the ${p.placed} cores`} on ${where}, evenly spaced${left}` : `no room for the cores${left}`;
}

// ── IN91 (H320): "Place all" moves the cores and places the supports again at once (IN134: by spacing) ──

/** The supports further apart than `span` along the outline (IN93: the Supports layer's largest span; IN134: measured
 *  along the outline, around its corners, the gables included; `overSpacedAlong`). */
export function overSpacedFor(contours: readonly Shape[], points: readonly SupportPoint[], span = SUPPORT_MAX_SPACING): Set<string> {
  return overSpacedAlong(contours, points, span);
}

/** The supports placed again on `b` by spacing (IN134, `site/supportsSpaced.ts`; deterministic, no draws), at most
 *  `span` apart (default: the span stored with the building), keeping the hand supports that still fit (IN93). Without
 *  an outline the hand ones only. */
export function regenerateSupports(b: BuildingInputs, nextId: () => string, span = supportSpanOf(b)): { building: BuildingInputs; overSpaced: number } {
  const contours = b.shapes.filter((s) => s.kind === "contour");
  const pts = placeSupportsKeeping(b, handSupportsThatFit(b), span, nextId);
  return { building: { ...b, supportPoints: pts }, overSpaced: overSpacedFor(contours, pts, span).size };
}

/** "Place all" (IN91): the cores placed again (`placeCores`) and right after it the supports placed again by spacing
 *  at the building's span (IN134; the hand ones that still fit stay, IN93), as one change of the building, so one undo
 *  brings both back. Unchanged when the cores were not placed. */
export function placeCoresAndSupports(b: BuildingInputs, opts: { nextId?: () => string } = {}): CoresPlaced & { overSpaced: number } {
  const nextId = opts.nextId ?? (() => `support-${Math.random().toString(36).slice(2, 10)}`);
  const span = supportSpanOf(b);
  const r = placeCores(b, { nextId });
  if (!r.placed && !r.dropped) return { ...r, overSpaced: overSpacedFor(b.shapes.filter((s) => s.kind === "contour"), b.supportPoints, span).size };
  const g = regenerateSupports(r.building, nextId, span);
  return { ...r, building: g.building, overSpaced: g.overSpaced };
}

/** Whether a core adjusted by hand still fits a changed outline (IN93, H328: the layers after a change keep what still
 *  fits): wholly inside it, standing on one of its sides, and clear of that side's ends by one apartment (END_CLEAR). */
export function coreFits(core: Shape, outline: readonly Point2D[], clear = END_CLEAR): boolean {
  const ring = { id: "", kind: "contour" as const, name: "", points: outline.slice() };
  if (coreAreaInside([ring], [core]) < polygonArea(core.points) * 0.999) return false;
  const edges = sideEdges(outline);
  const side = sideOfCore(core, edges);
  if (!side) return false;
  const k = boxOf(core.points);
  const horiz = side === "up" || side === "down";
  const [c0, c1] = horiz ? [k.x0, k.x1] : [k.y0, k.y1];
  return edges.some((e) => {
    if (e.side !== side) return false;
    const [lo, hi] = horiz ? [Math.min(e.a.x, e.b.x), Math.max(e.a.x, e.b.x)] : [Math.min(e.a.y, e.b.y), Math.max(e.a.y, e.b.y)];
    const line = horiz ? e.a.y : e.a.x;
    const face = side === "up" ? k.y0 : side === "down" ? k.y1 : side === "left" ? k.x0 : k.x1;
    return Math.abs(face - line) <= GRID_STEP / 4 && c0 >= lo + clear - EPS && c1 <= hi - clear + EPS;
  });
}

// ── H366 (asked with IN133, following IN93): the cores after a hand edit of the outline ──

/** Wholly inside a ring. */
const insideRing = (core: Shape, ring: readonly Point2D[]) => coreAreaInside([{ id: "", kind: "contour", name: "", points: ring.slice() }], [core]) >= polygonArea(core.points) * 0.999;
const overlapBox = (a: readonly Point2D[], b: readonly Point2D[]) => {
  const p = boxOf(a), q = boxOf(b);
  return p.x0 < q.x1 - EPS && q.x0 < p.x1 - EPS && p.y0 < q.y1 - EPS && q.y0 < p.y1 - EPS;
};

export type Refit = {
  building: BuildingInputs;
  /** the cores placed again (they no longer fitted), by name */
  moved: string[];
  /** the cores that no longer fit and found no room: they stay where they were */
  stuck: string[];
};

/** The cores after the outline changed by hand from `before` (the shapes before the edit) to `b` (IN93: the layers after
 *  a change keep what still fits). A core still fits when it stays wholly inside the new outline and, if it stood as
 *  placement stands a core before (`coreFits`: on a side, an apartment clear of its ends), still does; such a core stays
 *  where it is (a core drawn away from a facade is not moved just because the outline changed elsewhere). A core that no
 *  longer fits is placed again, keeping its type and its size (along the side it stood on): on the nearest place on the
 *  grid against a side of the new outline where it fits (`coreFits`) clear of the other cores, else (a small building:
 *  no side has room for an apartment at each end) the nearest place against a side wholly inside the outline; it then
 *  counts as placed from the parameters. One that finds no such place stays where it was (`stuck`, for the words). The supports follow a
 *  moved core as they follow a core moved by hand (her `syncCoreAnchors`). Unchanged (the same object) when every core
 *  still fits. */
export function refitCores(b: BuildingInputs, before: readonly Shape[], nextId: () => string = () => `support-${Math.random().toString(36).slice(2, 10)}`): Refit {
  const same: Refit = { building: b, moved: [], stuck: [] };
  const largest = (shapes: readonly Shape[]) => shapes.filter((s) => s.kind === "contour").reduce<Shape | null>((a, c) => (!a || polygonArea(c.points) > polygonArea(a.points) ? c : a), null);
  const outline = largest(b.shapes), old = largest(before);
  if (!outline) return same;
  const ring = outline.points, oldRing = old?.points ?? ring;
  const cores = b.shapes.filter((s) => s.kind === "core");
  const fits = (c: Shape) => insideRing(c, ring) && (!coreFits(c, oldRing) || coreFits(c, ring));
  const misfits = cores.filter((c) => !fits(c));
  if (!misfits.length) return same;
  const edges = sideEdges(ring), oldEdges = sideEdges(oldRing);
  const occupied: Point2D[][] = cores.filter((c) => !misfits.includes(c)).map((c) => c.points);
  const placed = new Map<string, Shape>();
  const moved: string[] = [], stuck: string[] = [];
  for (const c of misfits) {
    const k = boxOf(c.points);
    const w0 = k.x1 - k.x0, h0 = k.y1 - k.y0;
    const side = sideOfCore(c, oldEdges) ?? sideOfCore(c, edges);
    // its size along the side it stood on (width) and into the building (depth)
    const { width, depth } = side === "up" || side === "down" ? { width: w0, depth: h0 } : side ? { width: h0, depth: w0 } : { width: Math.min(w0, h0), depth: Math.max(w0, h0) };
    const cx = (k.x0 + k.x1) / 2, cy = (k.y0 + k.y1) / 2;
    let best: { pts: Point2D[]; d: number } | null = null;
    for (const clear of [END_CLEAR, 0]) {
    if (best) break;
    for (const e of edges) {
      const horiz = e.side === "up" || e.side === "down";
      const [lo, hi] = horiz ? [Math.min(e.a.x, e.b.x), Math.max(e.a.x, e.b.x)] : [Math.min(e.a.y, e.b.y), Math.max(e.a.y, e.b.y)];
      const line = horiz ? e.a.y : e.a.x;
      const inward = e.side === "up" || e.side === "left" ? 1 : -1;
      for (let u = Math.ceil((lo + clear - EPS) / GRID_STEP) * GRID_STEP; u + width <= hi - clear + EPS; u += GRID_STEP) {
        const v0 = line, v1 = line + inward * depth;
        const raw = horiz ? [{ x: u, y: v0 }, { x: u + width, y: v0 }, { x: u + width, y: v1 }, { x: u, y: v1 }] : [{ x: v0, y: u }, { x: v0, y: u + width }, { x: v1, y: u + width }, { x: v1, y: u }];
        const pts = raw.map((p) => ({ x: r4(p.x), y: r4(p.y) }));
        const q = boxOf(pts);
        const d = Math.hypot((q.x0 + q.x1) / 2 - cx, (q.y0 + q.y1) / 2 - cy);
        if (best && d >= best.d - EPS) continue;
        if (occupied.some((o) => overlapBox(pts, o))) continue;
        if (!coreFits({ ...c, points: pts }, ring, clear)) continue;
        best = { pts, d };
      }
    }
    }
    if (!best) {
      stuck.push(c.name);
      continue;
    }
    const { by: _by, ...rest } = c as Shape & { by?: string };
    placed.set(c.id, { ...rest, points: best.pts });
    occupied.push(best.pts);
    moved.push(c.name);
  }
  if (!placed.size) return { ...same, stuck };
  const shapes = b.shapes.map((s) => placed.get(s.id) ?? s);
  // the supports follow each moved core, one after the other (as a core moved by hand: her rule)
  let supportPoints = b.supportPoints;
  if (supportPoints.length) {
    const contours = shapes.filter((s) => s.kind === "contour");
    let now = cores.slice();
    for (const c of cores) {
      const after = placed.get(c.id);
      if (!after) continue;
      now = now.map((x) => (x.id === c.id ? after : x));
      supportPoints = syncCoreAnchors(supportPoints, contours, now, c, after, nextId);
    }
  }
  return { building: { ...b, shapes, supportPoints }, moved, stuck };
}

/** The words of a refit for the plan's message line, or "". */
export function refitWords(r: Pick<Refit, "moved" | "stuck">): string {
  const list = (n: string[]) => (n.length === 1 ? n[0] : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`);
  const out: string[] = [];
  if (r.moved.length) out.push(`${list(r.moved)} no longer fitted the outline: placed again at ${r.moved.length === 1 ? "its" : "their"} type and size`);
  if (r.stuck.length) out.push(`${list(r.stuck)} no longer ${r.stuck.length === 1 ? "fits" : "fit"} the outline and found no room: left where ${r.stuck.length === 1 ? "it was" : "they were"}, move ${r.stuck.length === 1 ? "it" : "them"} by hand or change the outline`);
  return out.join("; ");
}
