import polygonClipping from "polygon-clipping";
import type { Point2D, Shape } from "./types";
import { GRID_STEP } from "./types";
import { boundingBox } from "./geometry";

/**
 * L-shaped buildings: two wings.
 *
 * Every other module plans a floor in one frame along the bounding box's long
 * side, which suits a bar but not an L: the bounding box of an L is deep, so
 * the frame, the corridor, the building ends and the middle corridor all come
 * out wrong. Here an L is cut at its inner corner into two rectangles, the
 * wings, and each wing is planned by the Apartments-first engine as the bar it
 * is: its own frame, its own ends, its corridor along the cores' inner face
 * (with the cores on the inner edges, along the inner facade at an offset,
 * the deeper row on the outer side), its own middle corridor if it is deep.
 * The corner square stays with the longer leg, so the corner apartment is an
 * end unit with two facades.
 *
 * Each wing needs its own core, wholly inside it, or a core of the other wing
 * standing against the seam with a face: that core serves both wings. Its
 * side opens through a passage (a stretch of corridor as deep as a core) into
 * the wing without a core, which is planned around the passage as around a
 * core of its own; the passage's apartments belong to the serving core.
 *
 * Each core keeps its group of
 * apartments; its entry side is judged against the whole L, so the cut between
 * the wings never counts as a facade (the facade check after placement uses
 * the whole L as well).
 *
 * Only a right-angled six-corner outline with one inner corner is an L here;
 * every other outline, rectangles included, never reaches this module.
 */

export const EPS = 1e-6;

export type Rect = { x0: number; y0: number; x1: number; y1: number };

export type Wing = {
  /** The wing as a rectangular contour. */
  contour: Shape;
  rect: Rect;
  /** The cores standing wholly inside it, in the wing's own order along its long side. */
  cores: Shape[];
  /**
   * A wing without a core of its own: the passage from the other wing's core
   * that serves it, a corridor rectangle against the seam carrying that
   * core's id. It is its only entry in `cores`.
   */
  passage?: Shape;
};

export type Wings = {
  /** The whole L. */
  contour: Shape;
  /** The wing with the corner square first. */
  wings: [Wing, Wing];
};

/** The outline's corners: repeated and collinear points dropped. */
function corners(points: Point2D[]): Point2D[] {
  const pts = points.filter((p, i) => {
    const q = points[(i + points.length - 1) % points.length];
    return Math.abs(p.x - q.x) > EPS || Math.abs(p.y - q.y) > EPS;
  });
  return pts.filter((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length];
    const b = pts[(i + 1) % pts.length];
    return Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > EPS;
  });
}

function signedArea(pts: Point2D[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** The inner corner of a right-angled six-corner outline with exactly one, or null. */
export function lCorner(contours: Shape[]): Point2D | null {
  if (contours.length !== 1) return null;
  const pts = corners(contours[0].points);
  if (pts.length !== 6) return null;
  for (let i = 0; i < 6; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % 6];
    if (Math.abs(p.x - q.x) > EPS && Math.abs(p.y - q.y) > EPS) return null;
  }
  const sign = Math.sign(signedArea(pts));
  const reflex = pts.filter((p, i) => {
    const a = pts[(i + 5) % 6];
    const b = pts[(i + 1) % 6];
    const cross = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x);
    return Math.sign(cross) === -sign;
  });
  return reflex.length === 1 ? reflex[0] : null;
}

export const rectArea = (r: Rect) => (r.x1 - r.x0) * (r.y1 - r.y0);
const rectLong = (r: Rect) => Math.max(r.x1 - r.x0, r.y1 - r.y0);
export const inRect = (r: Rect, p: Point2D) =>
  p.x >= r.x0 - EPS && p.x <= r.x1 + EPS && p.y >= r.y0 - EPS && p.y <= r.y1 + EPS;
const rectShape = (base: Shape, r: Rect, tag: string): Shape => ({
  id: `${base.id}-${tag}`,
  kind: "contour",
  name: `${base.name} ${tag}`,
  points: [
    { x: r.x0, y: r.y0 },
    { x: r.x1, y: r.y0 },
    { x: r.x1, y: r.y1 },
    { x: r.x0, y: r.y1 },
  ],
});

/**
 * The L's part on one side of a cut line through the inner corner: a
 * rectangle. Clipped as areas, so a corner of the outline that only lies on
 * the cut line does not widen it.
 */
function half(pts: Point2D[], axis: "x" | "y", at: number, side: 1 | -1): Rect {
  const b = boundingBox(pts);
  const far = 1 + Math.max(b.maxX - b.minX, b.maxY - b.minY);
  const lo = side > 0 ? at : (axis === "x" ? b.minX : b.minY) - far;
  const hi = side > 0 ? (axis === "x" ? b.maxX : b.maxY) + far : at;
  const box: [number, number][] =
    axis === "x"
      ? [[lo, b.minY - far], [hi, b.minY - far], [hi, b.maxY + far], [lo, b.maxY + far], [lo, b.minY - far]]
      : [[b.minX - far, lo], [b.maxX + far, lo], [b.maxX + far, hi], [b.minX - far, hi], [b.minX - far, lo]];
  const ring: [number, number][] = pts.map((p) => [p.x, p.y]);
  ring.push([pts[0].x, pts[0].y]);
  let parts: [number, number][][][] = [];
  try {
    parts = polygonClipping.intersection([ring], [box]) as [number, number][][][];
  } catch {
    parts = [];
  }
  const xy = parts.flatMap((poly) => poly[0] ?? []);
  if (xy.length === 0) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  const xs = xy.map((p) => p[0]);
  const ys = xy.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Along a wing's long side: the order the Apartments-first engine sorts its cores in. */
function wingOrder(r: Rect, cores: Shape[]): Shape[] {
  const axis: "x" | "y" = r.x1 - r.x0 >= r.y1 - r.y0 ? "x" : "y";
  const lo = (c: Shape) => Math.min(...c.points.map((p) => (axis === "x" ? p.x : p.y)));
  return [...cores].sort((a, b) => lo(a) - lo(b));
}

/** `wings`: the preferred cut; `cuts`: every cut that works, preferred first. */
export type WingsOrWhy = { wings: Wings; cuts: Wings[] } | { why: string } | null;

/**
 * The two wings of an L-shaped floor; null for any other outline. Of the two
 * cuts through the inner corner, the one that leaves a core wholly inside
 * each wing; of two such, the one with no core standing against the seam,
 * then the one that keeps the longer leg whole.
 */
export function wingsOf(contours: Shape[], cores: Shape[]): WingsOrWhy {
  const knee = lCorner(contours);
  if (!knee) return null;
  const contour = contours[0];
  const pts = corners(contour.points);
  const box = boundingBox(pts);
  const options: { w: Wings; touching: number }[] = [];
  const served: { w: Wings; touching: number }[] = [];
  for (const axis of ["y", "x"] as const) {
    const at = axis === "x" ? knee.x : knee.y;
    const a = half(pts, axis, at, 1);
    const b = half(pts, axis, at, -1);
    if (rectArea(a) <= EPS || rectArea(b) <= EPS) continue;
    const coresIn = (r: Rect) => cores.filter((c) => c.points.every((p) => inRect(r, p)));
    const ca = coresIn(a);
    const cb = coresIn(b);
    if (ca.length + cb.length !== cores.length || (ca.length === 0 && cb.length === 0)) continue;
    let wa: Wing = { contour: rectShape(contour, a, "a"), rect: a, cores: wingOrder(a, ca) };
    let wb: Wing = { contour: rectShape(contour, b, "b"), rect: b, cores: wingOrder(b, cb) };
    // The wing that spans the whole building across the cut holds the corner square: it goes first.
    const across = (r: Rect) => (axis === "y" ? r.x1 - r.x0 : r.y1 - r.y0);
    const whole = axis === "y" ? box.maxX - box.minX : box.maxY - box.minY;
    const cornerFirst = Math.abs(across(a) - whole) < EPS;
    // The seam: the stretch of the cut line the two wings share.
    const lo = Math.max(axis === "y" ? a.x0 : a.y0, axis === "y" ? b.x0 : b.y0);
    const hi = Math.min(axis === "y" ? a.x1 : a.y1, axis === "y" ? b.x1 : b.y1);
    // Cores standing against the seam: a wing's end the engine never has a core at.
    const touching = cores.filter((c) => {
      const k = c.points.map((p) => (axis === "y" ? p.y : p.x));
      const t = c.points.map((p) => (axis === "y" ? p.x : p.y));
      const onLine = Math.abs(Math.min(...k) - at) < EPS || Math.abs(Math.max(...k) - at) < EPS;
      return onLine && Math.min(hi, Math.max(...t)) - Math.max(lo, Math.min(...t)) > EPS;
    }).length;
    if (ca.length === 0 || cb.length === 0) {
      // One wing has no core: a core of the other against the seam serves it.
      const empty = ca.length === 0 ? wa : wb;
      const passage = passageInto(empty.rect, ca.length === 0 ? cb : ca, axis, at, lo, hi);
      if (!passage) continue;
      const fed: Wing = { ...empty, cores: [passage], passage };
      if (ca.length === 0) wa = fed;
      else wb = fed;
      served.push({ w: { contour, wings: cornerFirst ? [wa, wb] : [wb, wa] }, touching });
      continue;
    }
    options.push({ w: { contour, wings: cornerFirst ? [wa, wb] : [wb, wa] }, touching });
  }
  // A core serving both wings only where no cut gives each wing its own.
  if (options.length === 0) options.push(...served);
  if (options.length === 0) {
    return {
      why: "An L-shaped floor needs a core in each leg, wholly inside it, or a core against the seam between the legs to serve both.",
    };
  }
  // No core against the seam first; then the cut that keeps the longer leg whole.
  options.sort((p, q) => p.touching - q.touching || rectLong(q.w.wings[0].rect) - rectLong(p.w.wings[0].rect));
  return { wings: options[0].w, cuts: options.map((o) => o.w) };
}

/** Passage width along the seam, m: three grid cells. */
const PASSAGE_WIDTH = 3 * GRID_STEP;
/** Deepest passage, m: as deep as the reference core (stair-wrap, 6.25 m). */
const PASSAGE_DEPTH = 10 * GRID_STEP;

/**
 * The passage from a core standing against the seam into the wing `r` that
 * has none: a corridor rectangle on the seam, centred on the stretch of the
 * core's face along the seam (at least the passage's width), reaching into the
 * wing half its depth, rounded up to the grid and at most a core's depth. It
 * carries the serving core's id. Null when no core has such a face.
 */
function passageInto(r: Rect, cores: Shape[], axis: "x" | "y", at: number, lo: number, hi: number): Shape | null {
  const S = GRID_STEP;
  const depth = Math.min(PASSAGE_DEPTH, Math.ceil(Math.min(r.x1 - r.x0, r.y1 - r.y0) / 2 / S - EPS) * S);
  // Which way the wing lies from the cut line.
  const into = (axis === "y" ? (r.y0 + r.y1) / 2 : (r.x0 + r.x1) / 2) > at ? 1 : -1;
  let best: { core: Shape; t0: number; t1: number } | null = null;
  for (const c of cores) {
    const k = c.points.map((p) => (axis === "y" ? p.y : p.x));
    const t = c.points.map((p) => (axis === "y" ? p.x : p.y));
    const onLine = into > 0 ? Math.abs(Math.max(...k) - at) < EPS : Math.abs(Math.min(...k) - at) < EPS;
    if (!onLine) continue;
    const t0 = Math.max(lo, Math.min(...t));
    const t1 = Math.min(hi, Math.max(...t));
    if (t1 - t0 < PASSAGE_WIDTH - EPS) continue;
    if (!best || t1 - t0 > best.t1 - best.t0 + EPS) best = { core: c, t0, t1 };
  }
  if (!best) return null;
  const mid = (best.t0 + best.t1) / 2;
  let p0 = Math.round((mid - PASSAGE_WIDTH / 2) / S) * S;
  p0 = Math.max(best.t0, Math.min(best.t1 - PASSAGE_WIDTH, p0));
  const p1 = p0 + PASSAGE_WIDTH;
  const k0 = into > 0 ? at : at - depth;
  const k1 = into > 0 ? at + depth : at;
  const box: Rect = axis === "y" ? { x0: p0, y0: k0, x1: p1, y1: k1 } : { x0: k0, y0: p0, x1: k1, y1: p1 };
  return { ...rectShape(best.core, box, "passage"), id: best.core.id, kind: best.core.kind, coreType: undefined };
}

/** The usable depth of the L's legs: the deeper of the two (what a full-depth end unit spans). */
export function wingDepth(w: Wings): number {
  return Math.max(...w.wings.map((x) => Math.min(x.rect.x1 - x.rect.x0, x.rect.y1 - x.rect.y0)));
}

/** All cores of the L in the order the groups of a prescribed floor are dealt to them: the first wing's, then the second's. */
export function wingCoreOrder(w: Wings): Shape[] {
  return [...w.wings[0].cores, ...w.wings[1].cores];
}

