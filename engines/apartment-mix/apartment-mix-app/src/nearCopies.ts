import type { FloorLayout } from "./layout";
import type { Point2D, Shape } from "./types";
import { GRID_STEP } from "./types";

/**
 * Near copies among the ranked buildings.
 *
 * Two buildings are near copies when, storey by storey, almost every square
 * metre of apartment stays in the same apartment of the same type. Per
 * storey the apartments of the two plans are matched one to one (each pair
 * of the same type, weighted by the floor they share; the best matching),
 * and the distance is the share of apartment floor that is not kept:
 *
 *   d = 1 - kept / max(apartment floor of plan A, of plan B)
 *
 * A building's distance is the mean over its storeys. A wall moved by one
 * grid step over a 12 m deep building costs about 0.02; a different order of
 * two apartments about 0.2 to 0.4.
 *
 * The filter walks the buildings best first and keeps one unless a kept one
 * lies within the threshold; the best building is always kept, and at most
 * `cap` are kept. Each distinct storey plan is rasterised once on the 0.625 m
 * grid (cell centres), each pair of plans compared once.
 */

/** Default threshold: mean over storeys of the share of apartment floor not kept. */
export const NEAR_COPY_THRESHOLD = 0.2;

type Raster = { label: Int16Array; types: string[]; cells: number };

function inRings(rings: Point2D[][], x: number, y: number): boolean {
  let c = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if (r[i].y > y !== r[j].y > y && x < ((r[j].x - r[i].x) * (y - r[i].y)) / (r[j].y - r[i].y) + r[i].x) c = !c;
  return c;
}

/** A storey plan's identity: every apartment's type and outline. */
export function planSignature(layout: FloorLayout): string {
  return layout.units
    .map((u) => `${u.typeName}:${u.rings.flat().map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(";")}`)
    .sort()
    .join("|");
}

/** Best one-to-one matching weight of a small rectangular matrix (rows <= cols after transposing). */
function bestMatching(W: number[][]): number {
  let M = W;
  if (M.length > (M[0]?.length ?? 0)) M = M[0].map((_c, j) => M.map((row) => row[j]));
  const n = M.length;
  const m = M[0]?.length ?? 0;
  if (n === 0 || m === 0) return 0;
  if (m > 16) {
    // Never met in practice (a storey of more than 16 apartments): greedy.
    const used = new Set<number>();
    let s = 0;
    for (const row of M) {
      let bj = -1;
      for (let j = 0; j < m; j++) if (!used.has(j) && (bj < 0 || row[j] > row[bj])) bj = j;
      if (bj >= 0) {
        used.add(bj);
        s += row[bj];
      }
    }
    return s;
  }
  // dp over the set of columns used by the first rows.
  let dp = new Map<number, number>([[0, 0]]);
  for (let i = 0; i < n; i++) {
    const next = new Map<number, number>();
    for (const [mask, v] of dp) {
      for (let j = 0; j < m; j++) {
        if (mask & (1 << j)) continue;
        const k = mask | (1 << j);
        const w = v + M[i][j];
        if ((next.get(k) ?? -1) < w) next.set(k, w);
      }
    }
    dp = next;
  }
  let best = 0;
  for (const v of dp.values()) best = Math.max(best, v);
  return best;
}

export type NearCopyResult = {
  /** Per item, in the order given: kept or not. */
  keep: boolean[];
  /** Items dropped as a near copy of a kept one. */
  nearCopies: number;
  /** Items dropped only because the cap was reached. */
  capped: number;
  ms: number;
};

/**
 * `items` are buildings (their storeys, all of equal count) with a score,
 * lower is better. Returns which to keep.
 */
export function filterNearCopies(
  items: { floors: FloorLayout[]; score: number }[],
  contours: Shape[],
  threshold: number = NEAR_COPY_THRESHOLD,
  cap: number = Infinity,
): NearCopyResult {
  const t0 = performance.now();
  const S = GRID_STEP;
  const pts = contours.flatMap((c) => c.points);
  const keep = items.map(() => false);
  if (items.length === 0 || pts.length === 0) return { keep, nearCopies: 0, capped: 0, ms: 0 };
  const x0 = Math.floor(Math.min(...pts.map((p) => p.x)) / S + 1e-9) * S;
  const y0 = Math.floor(Math.min(...pts.map((p) => p.y)) / S + 1e-9) * S;
  const W = Math.ceil((Math.max(...pts.map((p) => p.x)) - x0) / S - 1e-9);
  const H = Math.ceil((Math.max(...pts.map((p) => p.y)) - y0) / S - 1e-9);

  const rasters = new Map<string, Raster>();
  const rasterOf = (fl: FloorLayout): string => {
    const sig = planSignature(fl);
    if (rasters.has(sig)) return sig;
    const label = new Int16Array(W * H);
    let cells = 0;
    fl.units.forEach((u, k) => {
      const xs = u.rings.flat().map((p) => p.x);
      const ys = u.rings.flat().map((p) => p.y);
      const i0 = Math.max(0, Math.floor((Math.min(...xs) - x0) / S));
      const i1 = Math.min(W, Math.ceil((Math.max(...xs) - x0) / S));
      const j0 = Math.max(0, Math.floor((Math.min(...ys) - y0) / S));
      const j1 = Math.min(H, Math.ceil((Math.max(...ys) - y0) / S));
      for (let i = i0; i < i1; i++)
        for (let j = j0; j < j1; j++)
          if (label[i * H + j] === 0 && inRings(u.rings, x0 + (i + 0.5) * S, y0 + (j + 0.5) * S)) {
            label[i * H + j] = k + 1;
            cells++;
          }
    });
    rasters.set(sig, { label, types: fl.units.map((u) => u.typeName), cells });
    return sig;
  };
  const pairCache = new Map<string, number>();
  const planDistance = (a: string, b: string): number => {
    if (a === b) return 0;
    const key = a < b ? `${a}\n${b}` : `${b}\n${a}`;
    const hit = pairCache.get(key);
    if (hit !== undefined) return hit;
    const A = rasters.get(a)!;
    const B = rasters.get(b)!;
    let d = 1;
    if (A.types.length > 0 && B.types.length > 0) {
      const Wm = A.types.map(() => B.types.map(() => 0));
      for (let c = 0; c < W * H; c++) {
        const la = A.label[c];
        const lb = B.label[c];
        if (la > 0 && lb > 0 && A.types[la - 1] === B.types[lb - 1]) Wm[la - 1][lb - 1]++;
      }
      const tot = Math.max(A.cells, B.cells);
      d = tot > 0 ? 1 - bestMatching(Wm) / tot : 1;
    }
    pairCache.set(key, d);
    return d;
  };
  const sigs = items.map((it) => it.floors.map(rasterOf));
  const distance = (i: number, k: number) => {
    const n = Math.min(sigs[i].length, sigs[k].length);
    if (n === 0 || sigs[i].length !== sigs[k].length) return 1;
    let s = 0;
    for (let f = 0; f < n; f++) s += planDistance(sigs[i][f], sigs[k][f]);
    return s / n;
  };

  const order = items.map((_it, i) => i).sort((a, b) => items[a].score - items[b].score || a - b);
  const kept: number[] = [];
  let nearCopies = 0;
  let capped = 0;
  for (const i of order) {
    if (kept.length > 0 && kept.some((k) => distance(i, k) <= threshold)) {
      nearCopies++;
      continue;
    }
    if (kept.length >= cap) {
      capped++;
      continue;
    }
    kept.push(i);
    keep[i] = true;
  }
  return { keep, nearCopies, capped, ms: performance.now() - t0 };
}
