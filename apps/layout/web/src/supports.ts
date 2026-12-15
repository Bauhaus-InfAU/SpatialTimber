// Support points of the Layout Generator: points on outer walls where inner walls may meet the facade, as the
// training floors marked them. Pure geometry, used by the page and tested on its own (tests/supports.test.ts).
import type { EditOutline, Pt } from "@spatialtimber/ui";

export const G = 0.625;
/** The outline with its optional support points (2026-12-14): points on outer walls where inner walls may meet the
 *  facade, the blue markers of the training floors. On the 0.625 m grid, inside a side, never at a corner. */
export type Outline = EditOutline & { supports?: Pt[] };
export const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** The outer-wall side a point lies inside (not at its ends), or -1. */
export function sideOf(o: EditOutline, q: Pt): number {
  const n = o.points.length;
  for (let i = 0; i < n; i++) {
    if ((o.kinds[i] ?? "facade") !== "facade") continue;
    const a = o.points[i], b = o.points[(i + 1) % n];
    if (near(a[0], b[0]) && near(q[0], a[0]) && q[1] > Math.min(a[1], b[1]) + 1e-6 && q[1] < Math.max(a[1], b[1]) - 1e-6) return i;
    if (near(a[1], b[1]) && near(q[1], a[1]) && q[0] > Math.min(a[0], b[0]) + 1e-6 && q[0] < Math.max(a[0], b[0]) - 1e-6) return i;
  }
  return -1;
}
/** The grid point inside an outer wall nearest to q (metres, y up), or null when the outline has no outer wall long enough. */
export function snapToFacade(o: EditOutline, q: Pt): Pt | null {
  const n = o.points.length;
  let best: Pt | null = null, bd = Infinity;
  for (let i = 0; i < n; i++) {
    if ((o.kinds[i] ?? "facade") !== "facade") continue;
    const a = o.points[i], b = o.points[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 2 * G - 1e-6) continue;
    const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const t = Math.min(L - G, Math.max(G, Math.round(((q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1]) / G) * G));
    const p: Pt = [+(a[0] + u[0] * t).toFixed(6), +(a[1] + u[1] * t).toFixed(6)], dd = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (dd < bd) { bd = dd; best = p; }
  }
  return best;
}
/** The support points carried over an edit of the outline: a point keeps its relative place along its side when the
 *  side moved or changed length (same side, same direction), snapped to the grid; a point that no longer lies inside
 *  an outer wall is dropped. A new outline (drawn, or a starting shape) clears them (Stage: onDrawn, onPlace). */
export function carrySupports(prev: Outline, next: EditOutline): Pt[] | undefined {
  if (!prev.supports?.length) return undefined;
  const out: Pt[] = [];
  for (const q of prev.supports) {
    let p = q;
    const i = sideOf(prev, q);
    if (i >= 0 && next.points.length === prev.points.length) {
      const a = prev.points[i], b = prev.points[(i + 1) % prev.points.length], na = next.points[i], nb = next.points[(i + 1) % next.points.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nL = Math.hypot(nb[0] - na[0], nb[1] - na[1]);
      const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nu: Pt = [(nb[0] - na[0]) / nL, (nb[1] - na[1]) / nL];
      if (L > 0 && nL >= 2 * G - 1e-6 && near(u[0], nu[0]) && near(u[1], nu[1])) {
        const t = Math.hypot(q[0] - a[0], q[1] - a[1]) / L, tn = Math.min(nL - G, Math.max(G, Math.round((t * nL) / G) * G));
        p = [+(na[0] + nu[0] * tn).toFixed(6), +(na[1] + nu[1] * tn).toFixed(6)];
      }
    }
    if (sideOf(next, p) >= 0 && !out.some((r) => near(r[0], p[0]) && near(r[1], p[1]))) out.push(p);
  }
  return out.length ? out : undefined;
}
/** Support points by the rule of the training floors (Suggest): on every outer wall of 2.5 m or more,
 *  n = floor(L / 5.625) points (at least 1), evenly spaced, snapped to the grid, never at a corner: about the 5 to
 *  6.25 m spacing the training floors had. The same rule as the validity comparison with and without points. */
/** Rounds a half to the even neighbour, as Python's round does: the comparison placed its points so. */
const roundHalfEven = (x: number): number => {
  const f = Math.floor(x), d = x - f;
  return Math.abs(d - 0.5) < 1e-9 ? (f % 2 === 0 ? f : f + 1) : Math.round(x);
};
export function suggestSupports(o: EditOutline): Pt[] {
  const out: Pt[] = [], n = o.points.length;
  for (let i = 0; i < n; i++) {
    if ((o.kinds[i] ?? "facade") !== "facade") continue;
    const a = o.points[i], b = o.points[(i + 1) % n], L = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    if (L < 2.5 - 1e-9) continue;
    const m = Math.max(1, Math.floor(L / 5.625 + 1e-9)), u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    for (let j = 1; j <= m; j++) {
      const t = Math.min(L - G, Math.max(G, roundHalfEven((L * j) / (m + 1) / G) * G));
      const p: Pt = [+(a[0] + u[0] * t).toFixed(6), +(a[1] + u[1] * t).toFixed(6)];
      if (!out.some((r) => near(r[0], p[0]) && near(r[1], p[1]))) out.push(p);
    }
  }
  return out;
}
