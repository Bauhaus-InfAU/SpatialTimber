import type { Point2D } from "./types";
import { GRID_STEP } from "./types";

export function distance(a: Point2D, b: Point2D) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function snapToGrid(p: Point2D, step: number = GRID_STEP): Point2D {
  return { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
}

export function constrainToOrthogonal(point: Point2D, anchor: Point2D): Point2D {
  const dx = Math.abs(point.x - anchor.x);
  const dy = Math.abs(point.y - anchor.y);
  return dx >= dy ? { x: point.x, y: anchor.y } : { x: anchor.x, y: point.y };
}

export function polygonSignedArea(points: Point2D[]) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

export function polygonArea(points: Point2D[]) {
  return Math.abs(polygonSignedArea(points));
}

export function polygonCentroid(points: Point2D[]): Point2D {
  let cx = 0;
  let cy = 0;
  let area = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  area /= 2;
  if (Math.abs(area) < 0.0001) {
    return { x: points.reduce((s, p) => s + p.x, 0) / n, y: points.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

export function pointInPolygon(point: Point2D, polygon: Point2D[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crossesY = (a.y > point.y) !== (b.y > point.y);
    if (crossesY) {
      const xAtY = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
      if (point.x < xAtY) inside = !inside;
    }
  }
  return inside;
}

export function boundingBox(points: Point2D[]) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/**
 * Every vertex lying on the same straight wall as `edgeIndex`, so dragging a
 * segment moves the whole wall rather than tearing one collinear piece off it.
 * Returns the wall's outward-ish normal too.
 */
export function findWallGroup(points: Point2D[], edgeIndex: number): { wallSet: Set<number>; normal: Point2D } {
  const n = points.length;
  const a = points[edgeIndex];
  const b = points[(edgeIndex + 1) % n];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return { wallSet: new Set([edgeIndex, (edgeIndex + 1) % n]), normal: { x: 0, y: 1 } };

  const ex = dx / len;
  const ey = dy / len;
  const normal = { x: -ey, y: ex };

  /** True when segment p→q runs along the dragged edge (within ~1°). */
  function sameDirection(pIdx: number, qIdx: number): boolean {
    const p = points[pIdx];
    const q = points[qIdx];
    const sdx = q.x - p.x;
    const sdy = q.y - p.y;
    const slen = Math.hypot(sdx, sdy);
    if (slen < 0.001) return true;
    return Math.abs(ex * sdy - ey * sdx) / slen < 0.02;
  }

  const wallSet = new Set<number>([edgeIndex, (edgeIndex + 1) % n]);

  let cur = edgeIndex;
  for (;;) {
    const prev = (cur - 1 + n) % n;
    if (wallSet.has(prev) || !sameDirection(prev, cur)) break;
    wallSet.add(prev);
    cur = prev;
  }

  cur = (edgeIndex + 1) % n;
  for (;;) {
    const next = (cur + 1) % n;
    if (wallSet.has(next) || !sameDirection(cur, next)) break;
    wallSet.add(next);
    cur = next;
  }

  return { wallSet, normal };
}

/** Vertical distance between stacked floor copies: the plan's own height plus a gutter. */
export function floorStackOffset(points: Point2D[]): number {
  if (points.length === 0) return 0;
  const box = boundingBox(points);
  const gutter = GRID_STEP * 8;
  return Math.ceil(((box.maxY - box.minY) + gutter) / GRID_STEP) * GRID_STEP;
}

export function rectanglePoints(a: Point2D, c: Point2D): Point2D[] {
  return [a, { x: c.x, y: a.y }, c, { x: a.x, y: c.y }];
}

export function pointsToPath(points: Point2D[], closed: boolean) {
  if (!points.length) return "";
  const [first, ...rest] = points;
  return [`M ${first.x} ${first.y}`, ...rest.map((p) => `L ${p.x} ${p.y}`), closed ? "Z" : ""].join(" ");
}

/** Angle of an edge in degrees, folded into [-90, 90] so text never reads upside down. */
export function edgeAngleDeg(a: Point2D, b: Point2D): number {
  let angle = Math.atan2(b.y - a.y, b.x - a.x) * (180 / Math.PI);
  if (angle >= 90) angle -= 180;
  if (angle < -90) angle += 180;
  return angle;
}
