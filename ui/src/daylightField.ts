// Lifted from the archive (apps/archive/web/src/daylight.ts, 6ad6d27), unchanged but for its import. Daylight of the selected plan as a smooth gradient, based on the
// windows' positions as in the studio. The studio's method (apps/studio/web/src/studio/daylight.ts, rule A), redone
// here for the archive's measures: the distance from each spot of a daylight space to the nearest window point it sees
// (window points every G/4, the sight line kept inside the space's cells), at 4 sub-points per cell; the field padded
// past the space's edge, coloured along the measure ramp and handed to the browser as a small image it smooths; the
// floor past the threshold as smooth loops (marching squares) for the hatch. Plans are y up in metres, grid origin 0.
import { MEASURE_RAMP } from "./plan";

type Pt = [number, number];
export type Space = { windows: [Pt, Pt][]; cells: [number, number, number | null][] };
export type Field = { n: number; i0: number; j0: number; nx: number; ny: number; d: Float32Array };

const G = 0.625;
const KEY = (i: number, j: number) => (i + 8192) * 16384 + (j + 8192);

function sees(has: Set<number>, px: number, py: number, qx: number, qy: number): boolean {
  const dx = qx - px, dy = qy - py;
  let i = Math.floor(px), j = Math.floor(py);
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  let tx = dx > 0 ? (i + 1 - px) / dx : dx < 0 ? (px - i) / -dx : Infinity;
  let ty = dy > 0 ? (j + 1 - py) / dy : dy < 0 ? (py - j) / -dy : Infinity;
  const ddx = dx !== 0 ? 1 / Math.abs(dx) : Infinity, ddy = dy !== 0 ? 1 / Math.abs(dy) : Infinity, E = 1e-9;
  for (let guard = 0; guard < 4000; guard++) {
    if (!has.has(KEY(i, j))) return false;
    const t = Math.min(tx, ty);
    if (t >= 1 - E) return true;
    if (Math.abs(tx - ty) < E) { i += sx; j += sy; tx += ddx; ty += ddy; }
    else if (tx < ty) { i += sx; tx += ddx; }
    else { j += sy; ty += ddy; }
  }
  return false;
}

/** Rule A over the space at `n` sub-points per cell side: metres to the nearest window point seen (Infinity: none;
 *  NaN: outside the space). */
export function field(sp: Space, n = 4): Field {
  let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
  for (const [i, j] of sp.cells) { i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
  if (!sp.cells.length) return { n, i0: 0, j0: 0, nx: 0, ny: 0, d: new Float32Array(0) };
  const nx = (i1 - i0 + 1) * n, ny = (j1 - j0 + 1) * n;
  const out = new Float32Array(nx * ny).fill(NaN);
  const has = new Set(sp.cells.map(([i, j]) => KEY(i, j)));
  const rect = has.size === (i1 - i0 + 1) * (j1 - j0 + 1);
  const pts: number[] = [];
  for (const [a, b] of sp.windows) {
    const m = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (G / 4)));
    for (let k = 0; k <= m; k++) pts.push((a[0] + ((b[0] - a[0]) * k) / m) / G, (a[1] + ((b[1] - a[1]) * k) / m) / G);
  }
  const m = pts.length / 2, d2 = new Float64Array(m);
  const at = (px: number, py: number): number => {
    if (!m) return Infinity;
    for (let k = 0; k < m; k++) { const ex = pts[2 * k] - px, ey = pts[2 * k + 1] - py; d2[k] = ex * ex + ey * ey; }
    if (rect) { let b = Infinity; for (let k = 0; k < m; k++) if (d2[k] < b) b = d2[k]; return Math.sqrt(b) * G; }
    for (let left = m; left > 0; left--) {
      let kb = -1, b = Infinity;
      for (let k = 0; k < m; k++) if (d2[k] < b) { b = d2[k]; kb = k; }
      if (kb < 0) return Infinity;
      if (sees(has, px, py, pts[2 * kb], pts[2 * kb + 1])) return Math.sqrt(b) * G;
      d2[kb] = Infinity;
    }
    return Infinity;
  };
  for (const [i, j] of sp.cells)
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) out[((j - j0) * n + b) * nx + (i - i0) * n + a] = at(i + (a + 0.5) / n, j + (b + 0.5) / n);
  return { n, i0, j0, nx, ny, d: out };
}

/** The field one sub-point wider all round, every point outside the space given its nearest inside values, capped. */
function padded(f: Field, cap = 12): { v: Float32Array; w: number; h: number } {
  const w = f.nx + 2, h = f.ny + 2;
  let v = new Float32Array(w * h).fill(NaN);
  for (let y = 0; y < f.ny; y++) for (let x = 0; x < f.nx; x++) { const d = f.d[y * f.nx + x]; v[(y + 1) * w + x + 1] = Number.isNaN(d) ? NaN : Math.min(d, cap); }
  for (let pass = 0; pass < w + h; pass++) {
    let missing = 0;
    const nv = v.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (!Number.isNaN(v[k])) continue;
      let s = 0, c = 0;
      if (x > 0 && !Number.isNaN(v[k - 1])) { s += v[k - 1]; c++; }
      if (x < w - 1 && !Number.isNaN(v[k + 1])) { s += v[k + 1]; c++; }
      if (y > 0 && !Number.isNaN(v[k - w])) { s += v[k - w]; c++; }
      if (y < h - 1 && !Number.isNaN(v[k + w])) { s += v[k + w]; c++; }
      if (c) nv[k] = s / c; else missing++;
    }
    v = nv;
    if (!missing) break;
  }
  return { v, w, h };
}

/** A padded sub-point (x, y from its corner) in plan metres, y up. */
const padXY = (f: Field, x: number, y: number): Pt => [(f.i0 + (x - 0.5) / f.n) * G, (f.j0 + (y - 0.5) / f.n) * G];

/** How dim the floor is at a distance (0 at the window, 1 the dim end): as the studio's light ramp, the threshold a
 *  little past the middle, twice the threshold the dim end. On the ramp the light is 1 − t: lit clay (high), dim oat
 *  (low), as the ramp means everywhere (the project lead, 2026-12-15). */
export const dayT = (d: number, reach: number): number => !Number.isFinite(d) ? 1 : d <= reach ? 0.55 * (d / reach) : Math.min(1, 0.55 + 0.45 * (d - reach) / reach);

const RGB = MEASURE_RAMP.map((c) => [1, 3, 5].map((j) => parseInt(c.slice(j, j + 2), 16)));
function rampRGB(t: number): number[] {
  const x = Math.max(0, Math.min(1, t)) * (RGB.length - 1), i = Math.min(RGB.length - 2, Math.floor(x)), u = x - i;
  return [0, 1, 2].map((c) => Math.round(RGB[i][c] * (1 - u) + RGB[i + 1][c] * u));
}

/** The field's colours as a PNG data URL, row 0 at the top of the drawing (the highest y), and its box in the drawing's
 *  frame (y down): what an SVG <image> stretches and the browser smooths. */
export function fieldImage(f: Field, reach: number): { href: string; x: number; y: number; w: number; h: number } | null {
  if (!f.nx || typeof document === "undefined") return null;
  const { v, w, h } = padded(f);
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = rampRGB(1 - dayT(v[y * w + x], reach));
    const o = ((h - 1 - y) * w + x) * 4;
    img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const s = G / f.n, [x0, y0] = padXY(f, 0, 0);
  return { href: cv.toDataURL("image/png"), x: x0 - s / 2, y: -(y0 - s / 2 + h * s), w: w * s, h: h * s };
}

/** The floor past `reach` as smooth loops in plan metres (y up): marching squares on the padded field, the crossings
 *  interpolated, a saddle split by its centre (the studio's `darkLoops`). */
export function darkLoops(f: Field, reach: number): Pt[][] {
  if (!f.nx) return [];
  const p = padded(f);
  const w = p.w + 2, h = p.h + 2;
  const val = new Float32Array(w * h).fill(-1);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) val[(y + 1) * w + x + 1] = p.v[y * p.w + x] - reach;
  const at = (x: number, y: number) => val[y * w + x];
  const pt = (x: number, y: number) => padXY(f, x - 1, y - 1);
  const cross = new Map<string, Pt>();
  const crossing = (kind: "h" | "v", x: number, y: number): string => {
    const k = `${kind}${x},${y}`;
    if (!cross.has(k)) {
      const a = at(x, y), b = kind === "h" ? at(x + 1, y) : at(x, y + 1);
      const t = Math.abs(a - b) < 1e-12 ? 0.5 : a / (a - b);
      const pa = pt(x, y), pb = kind === "h" ? pt(x + 1, y) : pt(x, y + 1);
      cross.set(k, [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]);
    }
    return k;
  };
  const links = new Map<string, string[]>();
  const link = (a: string, b: string) => { links.set(a, [...(links.get(a) ?? []), b]); links.set(b, [...(links.get(b) ?? []), a]); };
  const inside = (v: number) => v > 1e-9;
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const code = (inside(at(x, y)) ? 1 : 0) | (inside(at(x + 1, y)) ? 2 : 0) | (inside(at(x + 1, y + 1)) ? 4 : 0) | (inside(at(x, y + 1)) ? 8 : 0);
    if (code === 0 || code === 15) continue;
    const S = () => crossing("h", x, y), E = () => crossing("v", x + 1, y), N = () => crossing("h", x, y + 1), W = () => crossing("v", x, y);
    switch (code) {
      case 1: case 14: link(W(), S()); break;
      case 2: case 13: link(S(), E()); break;
      case 3: case 12: link(W(), E()); break;
      case 4: case 11: link(E(), N()); break;
      case 6: case 9: link(S(), N()); break;
      case 7: case 8: link(W(), N()); break;
      case 5: case 10: {
        const mid = inside((at(x, y) + at(x + 1, y) + at(x + 1, y + 1) + at(x, y + 1)) / 4);
        if ((code === 5) === mid) { link(W(), N()); link(S(), E()); } else { link(W(), S()); link(E(), N()); }
        break;
      }
    }
  }
  const loops: Pt[][] = [], used = new Set<string>();
  for (const start of links.keys()) {
    if (used.has(start)) continue;
    const loop: Pt[] = [];
    let prev = "", cur = start;
    for (let guard = 0; guard < links.size + 2; guard++) {
      used.add(cur);
      loop.push(cross.get(cur)!);
      const next = (links.get(cur) ?? []).find((k) => k !== prev && !used.has(k));
      if (!next) break;
      prev = cur; cur = next;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

/** The dark floor of a field in m² (sub-points past the reach). */
export const darkArea = (f: Field, reach: number): number => { let k = 0; for (const v of f.d) if (!Number.isNaN(v) && !(v <= reach + 1e-9)) k++; return k * (G / f.n) ** 2; };
