// The trees' forms (H356, IN125): the architect finds plain circles and spheres too plain and asks for "something more organic
// but still simple", the same in the 2D map and in 3D. Three forms, each a few base shapes of unit radius that every tree
// takes turned, a little stretched and sized by the Baumkataster's crown diameter (`treePose`, seeded by the tree's place,
// so a tree looks the same at every visit and in both views):
// - "noise": a crown whose outline wanders by a few per cent (a sum of low harmonics), smooth in 3D;
// - "lobes": three to five overlapping lobes (circles in 2D, spheres in 3D);
// - "poly": a faceted crown (an icosahedron split once, its corners pushed in or out a little) on a thin trunk.
// The 2D outline of a form is its 3D crown seen from above, so the plan and the 3D view show the same tree. No three.js
// here (the 2D map uses it); ground3d.ts makes the 3D geometry from `crown3d`.
import type { TreeForm } from "./look3d";

export const TREE_VARIANTS = 4;
/** The crown's height over its width, and the trunk: as tall as `trunkK` times the crown's diameter, at least `trunkMin`. */
/** `scale`: the trees are drawn smaller than the cadastre gives them (crown and height alike, 2D and 3D), so they do
 *  not stand over the buildings (the architect, 2026-12-15); 1 is the cadastre's size. */
export const TREE = { scale: 0.7, squash: 0.82, trunkK: 0.38, trunkMin: 1.8, trunkR: 0.11, trunkRk: 0.012, minD: 2, maxD: 22, noDataD: 5 };

/** A small deterministic generator (mulberry32) from an integer seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** The seed of a tree from its place (decimetres, integers as the server sends them). */
export const treeSeed = (x: number, y: number): number => (Math.imul(Math.round(x), 73856093) ^ Math.imul(Math.round(y), 19349663)) >>> 0;

/** How one tree stands: which base shape, its turn (radians, clockwise on the plan with y down), its stretch along its
 *  own x and y (z in 3D), its radius (m) and a small shift of its tone (-1 to 1). */
export type TreePose = { v: number; rot: number; sx: number; sy: number; r: number; tone: number };
export function treePose(x: number, y: number, dDm: number): TreePose {
  const g = rng(treeSeed(x, y));
  const d = TREE.scale * (dDm > 0 ? Math.min(TREE.maxD, Math.max(TREE.minD, dDm / 10)) : TREE.noDataD);
  return { v: Math.floor(g() * TREE_VARIANTS), rot: g() * Math.PI * 2, sx: 0.92 + g() * 0.16, sy: 0.92 + g() * 0.16, r: d / 2, tone: g() * 2 - 1 };
}
/** The trunk's height (m) for a crown radius. */
export const trunkH = (r: number): number => Math.max(TREE.trunkMin, TREE.trunkK * 2 * r);

// ── the base shapes (unit radius, x east, y south on the plan = z in 3D) ───────────────────────────────────────────────
/** "noise": the radius at the angle `a` of base shape `v`: a sum of four low harmonics (about 10 per cent at most),
 *  scaled so the widest reach is 1 (the crown keeps the cadastre's diameter). */
const NOISE = Array.from({ length: TREE_VARIANTS }, (_, v) => {
  const g = rng(1000 + v);
  const h = [2, 3, 4, 5].map((k) => ({ k, w: 0.05 / (k - 1), ph: g() * Math.PI * 2 }));
  const raw = (a: number) => 1 + h.reduce((s, x) => s + x.w * Math.cos(x.k * a + x.ph), 0);
  let max = 0;
  for (let i = 0; i < 360; i++) max = Math.max(max, raw((i / 360) * Math.PI * 2));
  return { raw, max };
});
export function noiseRadius(v: number, a: number): number {
  const n = NOISE[((v % TREE_VARIANTS) + TREE_VARIANTS) % TREE_VARIANTS];
  return Math.min(1, n.raw(a) / n.max);
}
/** "lobes": the circles [cx, cy, r] of base shape `v`, within the unit circle: 3, 4, 5 or 4 lobes. */
export function lobes(v: number): [number, number, number][] {
  const n = [3, 4, 5, 4][v % 4];
  const g = rng(2000 + v);
  const out: [number, number, number][] = [];
  const a0 = g() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2 + (g() - 0.5) * 0.5;
    const r = (n === 3 ? 0.6 : n === 4 ? 0.55 : 0.5) * (0.88 + g() * 0.18);
    const c = Math.max(0, 1 - r) * (0.85 + g() * 0.15);
    out.push([Math.cos(a) * c, Math.sin(a) * c, r]);
  }
  if (n >= 5) out.push([0, 0, 0.55]);   // a middle lobe so five do not leave a hole
  return out;
}
/** The icosahedron split `n` times (once: 42 corners on the unit sphere, 80 faces; twice: 162 and 320). */
function icosa(n: number): { v: [number, number, number][]; f: [number, number, number][] } {
  const t = (1 + Math.sqrt(5)) / 2;
  const v: [number, number, number][] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l] as [number, number, number]; });
  const f0: [number, number, number][] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const mid = new Map<string, number>();
  const m = (a: number, b: number) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    let i = mid.get(k);
    if (i === undefined) {
      const p = [(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2];
      const l = Math.hypot(p[0], p[1], p[2]);
      i = v.push([p[0] / l, p[1] / l, p[2] / l]) - 1;
      mid.set(k, i);
    }
    return i;
  };
  let f = f0;
  for (let s = 0; s < n; s++) {
    const next: [number, number, number][] = [];
    for (const [a, b, c] of f) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    f = next;
  }
  return { v, f };
}
const ICO = icosa(1);
const ICO2 = icosa(2);
/** "poly": the corners of base shape `v` (the icosahedron's, each pushed out or in by up to 12 per cent, y up). */
export function polyCorners(v: number): [number, number, number][] {
  const g = rng(3000 + v);
  return ICO.v.map((p) => { const k = 0.88 + g() * 0.12; return [p[0] * k, p[1] * k, p[2] * k] as [number, number, number]; });
}

/** The outline of a base shape seen from above, for the 2D map: circles for "lobes", else a ring of points. */
export type Crown2d = { circles: [number, number, number][] } | { ring: [number, number][] };
export function crown2d(form: TreeForm, v: number): Crown2d {
  if (form === "lobes") return { circles: lobes(v) };
  if (form === "noise") {
    const n = 28;
    return { ring: Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, r = noiseRadius(v, a); return [Math.cos(a) * r, Math.sin(a) * r] as [number, number]; }) };
  }
  return { ring: hull(polyCorners(v).map((p) => [p[0], p[2]] as [number, number])) };
}

/** The convex hull of points (monotone chain), counter-clockwise. */
export function hull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** The crown of a base shape in 3D: triangles (positions and normals, x, y, z per corner), unit radius, centred on the
 *  origin, y up (squashed by `TREE.squash` later, with the stretch of the pose). */
export function crown3d(form: TreeForm, v: number): { positions: Float32Array; normals: Float32Array } {
  const pos: number[] = [], nor: number[] = [];
  if (form === "poly") {
    const c = polyCorners(v);
    for (const [a, b, d] of ICO.f) {
      const A = c[a], B = c[b], D = c[d];
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [D[0] - A[0], D[1] - A[1], D[2] - A[2]];
      let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      n = n.map((x) => x / l);
      for (const P of [A, B, D]) { pos.push(...P); nor.push(...n); }
    }
  } else {
    // a sphere (the icosahedron split once) for each lobe, or one sphere whose radius follows `noiseRadius`
    const balls: [number, number, number][] = form === "lobes" ? lobes(v) : [[0, 0, 1]];
    const S = form === "noise" ? ICO2 : ICO;
    for (const [cx, cz, r] of balls) {
      const at = (p: [number, number, number]): [number, number, number] => {
        const k = form === "noise" ? noiseRadius(v, Math.atan2(p[2], p[0])) : 1;
        // lobes: the smaller lobes sit a little lower, so the crown is not a flat cluster
        const dy = form === "lobes" ? -(1 - r) * 0.35 : 0;
        return [cx + p[0] * r * k, dy + p[1] * r * (form === "lobes" ? 1 : k * 0.5 + 0.5), cz + p[2] * r * k];
      };
      for (const [a, b, d] of S.f) for (const i of [a, b, d]) { pos.push(...at(S.v[i])); nor.push(...S.v[i]); }
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nor) };
}

/** A tree's outline on the 2D map as a path: the base shape turned, stretched and sized by the pose, in the map's
 *  decimetres around (x, y). `moveTo`, `lineTo`, `arc`, `closePath` as a Path2D has them. */
export function crownPath(p: { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; ellipse(x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number): void; closePath(): void }, form: TreeForm, x: number, y: number, dDm: number): void {
  const q = treePose(x, y, dDm);
  const R = q.r * 10;   // decimetres
  const c = Math.cos(q.rot), s = Math.sin(q.rot);
  const T = (u: number, w: number): [number, number] => { const a = u * q.sx * R, b = w * q.sy * R; return [x + a * c - b * s, y + a * s + b * c]; };
  const shape = crown2d(form, q.v);
  if ("circles" in shape) {
    for (const [cx, cy, r] of shape.circles) {
      const [X, Y] = T(cx, cy);
      p.moveTo(X + r * q.sx * R * c, Y + r * q.sx * R * s);
      p.ellipse(X, Y, r * q.sx * R, r * q.sy * R, q.rot, 0, Math.PI * 2);
      p.closePath();
    }
    return;
  }
  shape.ring.forEach(([u, w], i) => { const [X, Y] = T(u, w); if (i) p.lineTo(X, Y); else p.moveTo(X, Y); });
  p.closePath();
}
