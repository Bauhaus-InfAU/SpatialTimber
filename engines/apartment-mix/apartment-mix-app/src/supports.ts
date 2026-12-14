import type { Point2D, Shape, SupportPoint } from "./types";
import { GRID_STEP } from "./types";

/**
 * External support columns carrying the rooftop add-on. They stand just
 * outside the existing facade, so they live on the contour's upper and lower
 * (horizontal-ish) edges, on the 0.625 m grid, at most 6.25 m apart.
 */
export const SUPPORT_MAX_SPACING = GRID_STEP * 10; // 6.25 m
export const SUPPORT_MIN_SPACING = GRID_STEP * 6; // 3.75 m — also the least a column stands from a building corner

export type FacadeEdge = {
  a: Point2D;
  b: Point2D;
  /** Unit vector a → b. */
  dir: Point2D;
  length: number;
};

/**
 * The upper and lower facades: contour edges that run predominantly
 * horizontally. Gable ends (vertical-ish edges) carry no supports.
 */
export function facadeEdges(contours: Shape[]): FacadeEdge[] {
  const edges: FacadeEdge[] = [];
  for (const contour of contours) {
    const pts = contour.points;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < GRID_STEP - 1e-6) continue;
      if (Math.abs(dx) < Math.abs(dy)) continue; // vertical-ish → gable end
      edges.push({ a, b, dir: { x: dx / length, y: dy / length }, length });
    }
  }
  return edges;
}

function pointAt(edge: FacadeEdge, t: number): Point2D {
  return { x: edge.a.x + edge.dir.x * t, y: edge.a.y + edge.dir.y * t };
}

/** Along-edge parameter of the closest point on the edge, clamped to it. */
function paramOn(edge: FacadeEdge, p: Point2D): number {
  const t = (p.x - edge.a.x) * edge.dir.x + (p.y - edge.a.y) * edge.dir.y;
  return Math.min(edge.length, Math.max(0, t));
}

function distanceToEdge(edge: FacadeEdge, p: Point2D): number {
  const q = pointAt(edge, paramOn(edge, p));
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/** A core corner this close to a facade anchors a support point on it. */
const CORE_ANCHOR_TOLERANCE = GRID_STEP * 4; // 2.5 m

/**
 * Random-ish column positions along every facade edge: one column at each end,
 * one at every core corner near the facade (walls landing on the facade need
 * something to bear on), the gaps between filled with 6–10 grid steps
 * (3.75–6.25 m) — never nearer a corner than a room is wide. Real placements will dodge the windows of the building
 * below — this stands in until those plans exist.
 */
export function generateSupportPoints(
  contours: Shape[],
  cores: Shape[],
  nextId: () => string,
  /**
   * "independent": each facade gets its own random spacing. "mirrored": the
   * facade nearest the cores is filled, and every other facade takes the
   * same positions across the building, so columns face each other.
   */
  mode: "independent" | "mirrored" = "independent",
): SupportPoint[] {
  const MIN_STEPS = 6; // never closer than the minimum room width to a corner or another column
  const MAX_STEPS = 10;
  const points: SupportPoint[] = [];
  const seen = new Set<string>();

  const push = (p: Point2D) => {
    // Two facade edges can meet at a vertex — one column there, not two.
    const key = `${Math.round(p.x / GRID_STEP)}:${Math.round(p.y / GRID_STEP)}`;
    if (seen.has(key)) return;
    seen.add(key);
    points.push({ id: nextId(), x: p.x, y: p.y });
  };

  const coreCorners = cores.flatMap((c) => c.points);
  const edges = facadeEdges(contours);

  // Mirrored: fill one facade (the cores' side, where the corner anchors are)
  // and copy its columns across to the others by their position along the building.
  let primary: FacadeEdge[] = edges;
  if (mode === "mirrored" && edges.length > 1) {
    const nearCores = (e: FacadeEdge) => (coreCorners.length ? Math.min(...coreCorners.map((c) => distanceToEdge(e, c))) : 0);
    primary = [edges.reduce((best, e) => (nearCores(e) < nearCores(best) ? e : best))];
  }

  for (const edge of primary) {
    const total = Math.floor(edge.length / GRID_STEP + 1e-6); // grid steps on this edge

    // Fixed columns first: edge ends, plus every nearby core corner projected
    // onto the facade — the walls off those corners must find a support.
    const anchors = new Set<number>([0, total]);
    for (const corner of coreCorners) {
      if (distanceToEdge(edge, corner) > CORE_ANCHOR_TOLERANCE) continue;
      const g = Math.round(paramOn(edge, corner) / GRID_STEP);
      if (g >= 0 && g <= total) anchors.add(g);
    }

    const fixed = [...anchors].sort((a, b) => a - b);
    for (const g of fixed) push(pointAt(edge, g * GRID_STEP));
    if (total * GRID_STEP < edge.length - 1e-6) push(edge.b);

    // Fill each span between fixed columns with random 6–10 step gaps. Every
    // gap, including the tail before the next fixed column, keeps at least
    // MIN_STEPS; a span that cannot be split that way (11 steps, say) is left
    // as one over-wide gap and flagged rather than closed with a short one.
    for (let i = 0; i + 1 < fixed.length; i++) {
      let pos = fixed[i];
      const end = fixed[i + 1];
      while (end - pos > MAX_STEPS) {
        const valid: number[] = [];
        for (let step = MIN_STEPS; step <= MAX_STEPS; step++) {
          const rest = end - pos - step;
          if (rest === 0 || rest >= MIN_STEPS) valid.push(step);
        }
        if (valid.length === 0) break;
        pos += valid[Math.floor(Math.random() * valid.length)];
        push(pointAt(edge, pos * GRID_STEP));
      }
    }
  }

  if (mode === "mirrored" && edges.length > 1) {
    const source = [...points];
    for (const edge of edges) {
      if (edge === primary[0]) continue;
      // Ends of this facade, then every primary column at the same position along the building.
      push(edge.a);
      push(edge.b);
      const along = Math.abs(edge.dir.x) >= Math.abs(edge.dir.y) ? "x" : "y";
      for (const p of source) {
        const t = along === "x" ? (p.x - edge.a.x) / edge.dir.x : (p.y - edge.a.y) / edge.dir.y;
        if (!Number.isFinite(t) || t < -1e-6 || t > edge.length + 1e-6) continue;
        push(pointAt(edge, Math.round(t / GRID_STEP) * GRID_STEP));
      }
    }
  }
  return points;
}

/** Facade points (grid-snapped) that a core's corners anchor, in order of the corners. */
function coreAnchors(core: Shape, contours: Shape[]): Point2D[] {
  const out: Point2D[] = [];
  for (const corner of core.points) {
    for (const edge of facadeEdges(contours)) {
      if (distanceToEdge(edge, corner) > CORE_ANCHOR_TOLERANCE) continue;
      const total = Math.floor(edge.length / GRID_STEP + 1e-6);
      const g = Math.round(paramOn(edge, corner) / GRID_STEP);
      if (g >= 0 && g <= total) out.push(pointAt(edge, g * GRID_STEP));
    }
  }
  return out;
}

const samePoint = (a: Point2D, b: Point2D) => Math.abs(a.x - b.x) < GRID_STEP / 4 && Math.abs(a.y - b.y) < GRID_STEP / 4;

/**
 * Support points after a core changed (retyped, moved or reshaped): the
 * columns its old corners anchored go, columns appear at its new corners, and
 * filler columns nearer than the minimum spacing to a new corner column go
 * too — a wall could never land on those. Building corners and the anchors
 * of other cores stay.
 */
export function syncCoreAnchors(
  points: SupportPoint[],
  contours: Shape[],
  cores: Shape[],
  before: Shape | null,
  after: Shape | null,
  nextId: () => string,
): SupportPoint[] {
  const keep = new Set<string>();
  const fixed = [...contours.flatMap((c) => c.points), ...cores.filter((c) => c.id !== before?.id && c.id !== after?.id).flatMap((c) => coreAnchors(c, contours))];
  const oldAnchors = before ? coreAnchors(before, contours) : [];
  const newAnchors = after ? coreAnchors(after, contours) : [];
  const facadeOf = (p: Point2D) => facadeEdges(contours).findIndex((e) => distanceToEdge(e, p) < GRID_STEP / 4);
  const along = (p: Point2D, edgeIndex: number) => paramOn(facadeEdges(contours)[edgeIndex], p);
  let out = points.filter((p) => {
    const isFixed = fixed.some((q) => samePoint(p, q));
    if (isFixed) keep.add(p.id);
    if (isFixed) return true;
    if (oldAnchors.some((q) => samePoint(p, q))) return false;
    // Filler columns crowding a new corner column.
    const f = facadeOf(p);
    if (f >= 0) {
      for (const a of newAnchors) {
        if (facadeOf(a) !== f) continue;
        const gap = Math.abs(along(a, f) - along(p, f));
        if (gap > GRID_STEP / 4 && gap < SUPPORT_MIN_SPACING - 1e-6) return false;
      }
    }
    return true;
  });
  for (const a of newAnchors) if (!out.some((p) => samePoint(p, a))) out = [...out, { id: nextId(), x: a.x, y: a.y }];
  return out;
}

/**
 * The closest facade point to `p`, snapped to the 0.625 m grid along its edge.
 * Null when there is no facade at all.
 */
export function projectToFacade(
  contours: Shape[],
  p: Point2D,
): { point: Point2D; distance: number } | null {
  let best: { point: Point2D; distance: number } | null = null;
  for (const edge of facadeEdges(contours)) {
    const raw = paramOn(edge, p);
    const maxT = Math.floor(edge.length / GRID_STEP + 1e-6) * GRID_STEP;
    const t = Math.min(maxT, Math.max(0, Math.round(raw / GRID_STEP) * GRID_STEP));
    const q = pointAt(edge, t);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (!best || d < best.distance) best = { point: q, distance: d };
  }
  return best;
}

/**
 * Ids of every support point whose gap to a neighbour on the same facade edge
 * exceeds the 6.25 m maximum — both ends of an over-wide gap turn red.
 */
export function overSpacedSupportIds(contours: Shape[], points: SupportPoint[]): Set<string> {
  const over = new Set<string>();
  const edges = facadeEdges(contours);
  if (edges.length === 0) return over;

  // Assign each point to its nearest facade edge, then walk each edge in order.
  const perEdge = new Map<number, { id: string; t: number }[]>();
  for (const p of points) {
    let bestEdge = -1;
    let bestDist = Infinity;
    for (let i = 0; i < edges.length; i++) {
      const d = distanceToEdge(edges[i], p);
      if (d < bestDist) {
        bestDist = d;
        bestEdge = i;
      }
    }
    if (bestEdge < 0) continue;
    const list = perEdge.get(bestEdge) ?? [];
    list.push({ id: p.id, t: paramOn(edges[bestEdge], p) });
    perEdge.set(bestEdge, list);
  }

  for (const list of perEdge.values()) {
    list.sort((a, b) => a.t - b.t);
    for (let i = 0; i + 1 < list.length; i++) {
      if (list[i + 1].t - list[i].t > SUPPORT_MAX_SPACING + 1e-4) {
        over.add(list[i].id);
        over.add(list[i + 1].id);
      }
    }
  }
  return over;
}
