// The needles of the city model: buildings of their own with a few square metres of ground, raised over many storeys. They
// read as an error in the 3D view and are left out of it, in the streamed cells and among the buildings drawn as meshes
// of their own. Each is a closed body in the LoD2 data, so the house it may stand against is complete without it. One
// that fills the gap between two houses stays: without it the row would show a slit.
// Pure: points and triangles in, ids out; tested in tests/slender.test.ts.

export const SLENDER = {
  /** the ground it covers (the hull of its corners seen from above), at most, m² */
  area: 30,
  /** its height, at least, m */
  height: 8,
  /** its height over the side of a square of the same area, at least */
  ratio: 2.5,
  /** nearer than this to another building's wall it touches it, m */
  touch: 0.4,
} as const;

/** A building's triangles: three corners each, as (x, y, z) in metres, y up. */
export type Solid = { id: string; tri: ArrayLike<number> };
type P = [number, number];

/** The area of the convex hull of points seen from above. */
export function hullArea(pts: readonly P[]): number {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (s.length < 3) return 0;
  const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: P[]) => {
    const h: P[] = [];
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  const h = [...half(s), ...half(s.reverse())];
  let a = 0;
  for (let i = 0; i < h.length; i++) { const p = h[i], q = h[(i + 1) % h.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}

const toSegment = (p: P, a: P, b: P): number => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};

type Box = { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number };
function boxOf(t: ArrayLike<number>): Box {
  const b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, y0: Infinity, y1: -Infinity };
  for (let i = 0; i + 2 < t.length; i += 3) {
    b.x0 = Math.min(b.x0, t[i]); b.x1 = Math.max(b.x1, t[i]);
    b.y0 = Math.min(b.y0, t[i + 1]); b.y1 = Math.max(b.y1, t[i + 1]);
    b.z0 = Math.min(b.z0, t[i + 2]); b.z1 = Math.max(b.z1, t[i + 2]);
  }
  return b;
}
const sidesOf = (t: ArrayLike<number>): [P, P][] => {
  const out: [P, P][] = [];
  for (let i = 0; i + 8 < t.length; i += 9) {
    const c = [0, 3, 6].map((k) => [t[i + k], t[i + k + 2]] as P);
    for (let k = 0; k < 3; k++) out.push([c[k], c[(k + 1) % 3]]);
  }
  return out;
};

/** The ids of the needles among `all` (the module's text). */
export function slenderIds(all: readonly Solid[]): Set<string> {
  const boxes = all.map((s) => boxOf(s.tri)), d = SLENDER.touch;
  const thin = new Map<number, P[]>();
  all.forEach((s, i) => {
    const b = boxes[i], h = b.y1 - b.y0;
    if (!(h >= SLENDER.height)) return;
    if ((b.x1 - b.x0) * (b.z1 - b.z0) > SLENDER.area * 4) return;   // far too large, or a long strip: no needle
    const pts: P[] = [];
    for (let k = 0; k + 2 < s.tri.length; k += 3) pts.push([s.tri[k], s.tri[k + 2]]);
    const area = hullArea(pts);
    if (area > 0 && area <= SLENDER.area && h / Math.sqrt(area) >= SLENDER.ratio) thin.set(i, pts);
  });
  const out = new Set<string>();
  for (const [i, pts] of thin) {
    const b = boxes[i], own = sidesOf(all[i].tri);
    let houses = 0;
    for (let j = 0; j < all.length && houses < 2; j++) {
      const c = boxes[j];
      if (thin.has(j) || c.y1 - c.y0 < (b.y1 - b.y0) / 2 || c.x0 > b.x1 + d || c.x1 < b.x0 - d || c.z0 > b.z1 + d || c.z1 < b.z0 - d) continue;
      if (sidesOf(all[j].tri).some(([p, q]) => pts.some((w) => toSegment(w, p, q) < d) || own.some(([u, v]) => toSegment(p, u, v) < d || toSegment(q, u, v) < d))) houses++;
    }
    if (houses < 2) out.add(all[i].id);
  }
  return out;
}
