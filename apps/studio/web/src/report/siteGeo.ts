// The report's site plan as pure geometry (scene metres: x east, y south, as `site_area` and `site_ground` give them):
// every building's roof faces from the 3D city model with their tone by the light from the upper left, its shadow by
// its real height, the buildings only the cadastre knows, the extension and its shadow, the distances to the nearest
// building on each side, and the side each of its two measures stands on. Nothing is drawn here (SitePlan.tsx).
import polygonClipping from "polygon-clipping";
import { planToScene } from "../site/plan";
import type { SiteRef } from "../site/plan";
import type { AreaAnswer, AreaBuilding } from "../site/area";
import type { XY } from "../design/model";

/** A polygon: the outer ring, then its holes; open rings. */
export type Poly = XY[][];
export type Tone = "flat" | "lit" | "dim";
export type Roof = { id: string; outline: Poly[]; faces: { tone: Tone; polys: Poly[] }[]; /** metres from its foot to its top */ height: number; box: Box4 };
export type Box4 = [number, number, number, number];

type Ring = [number, number][];
const cm = (v: number) => Math.round(v * 100) / 100;
const closed = (r: readonly XY[]): Ring => { const p = r.map((q) => [cm(q[0]), cm(q[1])] as [number, number]); return p.length && (p[0][0] !== p[p.length - 1][0] || p[0][1] !== p[p.length - 1][1]) ? [...p, p[0]] : p; };
const opened = (r: readonly (readonly [number, number])[]): XY[] => r.slice(0, -1).map((p) => [p[0], p[1]] as XY);
const signed = (r: readonly (readonly [number, number])[]): number => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
export const areaOf = (p: Poly): number => Math.abs(signed(p[0])) - p.slice(1).reduce((s, h) => s + Math.abs(signed(h)), 0);
const areasOf = (ps: readonly Poly[]): number => ps.reduce((s, p) => s + areaOf(p), 0);

/** A ring without the points that lie within `d` metres of the line between their neighbours (the survey's points on
 *  a straight eave). */
export function thinned(r: readonly XY[], d: number): XY[] {
  let p = [...r];
  for (let go = true; go && p.length > 3; ) {
    go = false;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const off = l < 1e-9 ? 0 : Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / l;
      if (off < d) { p = p.filter((_, k) => k !== i); go = true; break; }
    }
  }
  return p;
}

/** The union of polygons, tidied: slivers and pinholes left out. Where the clipper gives up on a survey's odd shapes,
 *  the polygons as they are (one flat tone hides their seams). */
export function unionOf(ps: readonly Poly[], tidy = 0.06): Poly[] {
  if (!ps.length) return [];
  const clean = ps.map((p) => p.map(closed)).filter((p) => p[0].length > 3 && Math.abs(signed(p[0])) > 1e-4);
  if (!clean.length) return [];
  try {
    const u = polygonClipping.union(...(clean as unknown as [never, ...never[]])) as unknown as Ring[][];
    return u
      .filter((p) => Math.abs(signed(p[0])) > 0.05)
      .map((p) => [p[0], ...p.slice(1).filter((h) => Math.abs(signed(h)) > 0.3)].map((r) => thinned(opened(r), tidy)).filter((r) => r.length >= 3))
      .filter((p) => p.length);
  } catch {
    return clean.map((p) => p.map(opened));
  }
}
/** `a` without `b`. */
export function without(a: readonly Poly[], b: readonly Poly[]): Poly[] {
  const ring = (ps: readonly Poly[]) => ps.map((p) => p.map(closed)).filter((p) => p[0].length > 3);
  const [x, y] = [ring(a), ring(b)];
  if (!x.length || !y.length) return [...a];
  try {
    return (polygonClipping.difference(x as never, ...(y as never[])) as unknown as Ring[][]).map((p) => p.map(opened)).filter((p) => p[0].length >= 3);
  } catch {
    return [...a];
  }
}

export function boxOfPolys(ps: readonly Poly[]): Box4 {
  const b: Box4 = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of ps) for (const [x, y] of p[0]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
export const boxesMeet = (a: Box4, b: Box4, by = 0) => a[0] <= b[2] + by && b[0] <= a[2] + by && a[1] <= b[3] + by && b[1] <= a[3] + by;

/** The light falls from the upper left: a roof's tone by the level direction its face looks to. */
export const LIGHT: XY = [-0.55, -0.5];
/** The unit normal of a face that looks up (x east, y up, z south), or null for a face without an area. */
export function normalOf(f: readonly (readonly [number, number, number])[]): [number, number, number] | null {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < f.length; i++) {
    const a = f[i], b = f[(i + 1) % f.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-9) return null;
  const s = ny < 0 ? -1 : 1;
  return [(nx * s) / l, (ny * s) / l, (nz * s) / l];
}
/** A face as steep as this is a wall; one under about 7 degrees is a flat roof. */
const WALL_NY = 0.08, FLAT_NY = 0.992;
export const toneOf = (n: readonly [number, number, number]): Tone => (n[1] > FLAT_NY ? "flat" : n[0] * LIGHT[0] + n[2] * LIGHT[1] > 0.02 ? "lit" : "dim");

/** A building of the city model as the plan shows it: its roof faces joined where they lie in one slope (flat ones
 *  where they lie at one height), its outline their union; null when it has no roof. */
export function roofOf(b: AreaBuilding): Roof | null {
  const ys = b.p.flat().map((p) => p[1]);
  if (!ys.length) return null;
  const y0 = Math.min(...ys);
  const slopes = new Map<string, { tone: Tone; polys: Poly[] }>();
  let top = y0;
  for (const f of b.p) {
    const n = normalOf(f);
    const hi = Math.max(...f.map((p) => p[1]));
    if (!n || n[1] < WALL_NY || hi - y0 < 1.5) continue;      // a wall, or a face on the ground
    const tone = toneOf(n);
    const key = tone === "flat" ? `h${Math.round(f.reduce((s, p) => s + p[1], 0) / f.length / 1.5)}` : `${Math.round(n[0] * 6)},${Math.round(n[2] * 6)}`;
    const at = slopes.get(key) ?? { tone, polys: [] };
    at.polys.push([f.map((p) => [p[0], p[2]] as XY)]);
    slopes.set(key, at);
    top = Math.max(top, hi);
  }
  const faces = [...slopes.values()].map((s) => ({ tone: s.tone, polys: unionOf(s.polys) })).filter((s) => s.polys.length);
  const outline = unionOf(faces.flatMap((s) => s.polys), 0.05);
  return outline.length ? { id: b.id, outline, faces, height: top - y0, box: boxOfPolys(outline) } : null;
}

/** The shadow's length a metre of height, to the lower right. */
export const SUN: XY = [0.34, 0.3];
/** The shadow of an upright body on level ground, as pieces that overlap (drawn in one flat colour): its outline, the
 *  outline moved by the sun, and what each edge sweeps. Every piece runs the same way round, so one path holds them. */
export function shadowOf(outline: readonly Poly[], height: number, sun: XY = SUN): XY[][] {
  const v: XY = [sun[0] * height, sun[1] * height];
  const out: XY[][] = [];
  const put = (r: XY[]) => { const a = signed(r); if (Math.abs(a) > 1e-3) out.push(a > 0 ? r : [...r].reverse()); };
  for (const [r] of outline) {
    put([...r]);
    put(r.map((p) => [p[0] + v[0], p[1] + v[1]] as XY));
    r.forEach((a, i) => { const b = r[(i + 1) % r.length]; put([a, b, [b[0] + v[0], b[1] + v[1]], [a[0] + v[0], a[1] + v[1]]]); });
  }
  return out;
}

/** The shadow of a building with a shaped roof: each roof face throws its own, from its own height, so an eave's shadow is
 *  shorter than the ridge's. */
export function roofShadow(b: AreaBuilding, sun: XY = SUN): XY[][] {
  const ys = b.p.flat().map((p) => p[1]);
  const y0 = ys.length ? Math.min(...ys) : 0;
  const out: Poly[] = [];
  for (const f of b.p) {
    const n = normalOf(f);
    if (!n || n[1] < WALL_NY || Math.max(...f.map((p) => p[1])) - y0 < 1.5) continue;
    const near = f.map((p) => [p[0], p[2]] as XY);
    const r = hull([...near, ...f.map((p) => [p[0] + sun[0] * (p[1] - y0), p[2] + sun[1] * (p[1] - y0)] as XY)]);
    if (r.length > 2) out.push([r]);
  }
  // one outline a building; a court the shadow leaves free in its middle is a ring the other way round
  return unionOf(out, 0.05).flatMap((p) => p.map((r, i) => ((signed(r) > 0) === (i === 0) ? r : [...r].reverse())));
}
/** The convex hull, always the same way round (positive area). */
export function hull(p: readonly XY[]): XY[] {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (q: XY[]) => { const o: XY[] = []; for (const x of q) { while (o.length > 1) { const a = o[o.length - 2], b = o[o.length - 1]; if ((b[0] - a[0]) * (x[1] - a[1]) - (b[1] - a[1]) * (x[0] - a[0]) <= 1e-9) o.pop(); else break; } o.push(x); } return o.slice(0, -1); };
  return [...half(s), ...half([...s].reverse())];
}

/** The dots of a playground's ground: a grid `step` metres wide, turned a little, inside its outline. Points, not a
 *  pattern: a pattern becomes a picture in a PDF. */
export function dotsIn(p: Poly, step = 1.1, turn = Math.PI / 6): XY[] {
  const [x0, y0, x1, y1] = boxOfPolys([p]), c = Math.cos(turn) * step, s = Math.sin(turn) * step;
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step);
  const out: XY[] = [];
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const q: XY = [(x0 + x1) / 2 + i * c - j * s, (y0 + y1) / 2 + i * s + j * c]; if (inside(q, [p])) out.push(q); }
  return out;
}

/** What the ground map's flat ring (decimetres: x0, y0, x1, y1, ...) is in metres. */
export const ringOf = (r: readonly number[]): XY[] => { const o: XY[] = []; for (let i = 0; i + 1 < r.length; i += 2) o.push([r[i] / 10, r[i + 1] / 10]); return o; };
export const polysOf = (ps: readonly (readonly (readonly number[])[])[] | undefined): Poly[] => (ps ?? []).map((p) => p.filter((r) => r.length >= 6).map(ringOf)).filter((p) => p.length);

/** The buildings the cadastre has and the 3D model has not (a shed, a new building): what of each footprint the model
 *  leaves free, when that is most of it. Their height is not known, so they throw no shadow. */
export function cadastreOnly(foot: readonly Poly[], model: readonly Pick<Roof, "outline" | "box">[]): Poly[][] {
  const out: Poly[][] = [];
  for (const q of foot) {
    const box = boxOfPolys([q]);
    const near = model.filter((m) => boxesMeet(m.box, box)).flatMap((m) => m.outline);
    const rest = near.length ? without([q], near) : [q];
    const a = areasOf(rest);
    if (a > 12 && a > 0.5 * areaOf(q)) out.push(rest.filter((p) => areaOf(p) > 2).map((p) => [thinned(p[0], 0.05), ...p.slice(1)]));
  }
  return out.filter((p) => p.length);
}

/** Plan metres of a building to the site's. */
export const onSite = (s: Pick<SiteRef, "anchor" | "bearingDeg">) => (p: XY): XY => { const q = planToScene(p[0], p[1], s.anchor, s.bearingDeg); return [q.x, q.z]; };

/** The middle of a building's box on its site; null without a site. */
export function middleOnSite(s: SiteRef | undefined, box: { x0: number; y0: number; x1: number; y1: number } | null): XY | null {
  return s && box ? onSite(s)([(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]) : null;
}

const inside = (p: XY, ps: readonly Poly[]): boolean => ps.some((q) => { let c = false; for (const r of q) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; });
/** The distance along the ray from `o` in the unit direction `d` to the first edge of the polygons, up to `far`. */
function rayTo(o: XY, d: XY, ps: readonly Poly[], far: number): number | null {
  let best: number | null = null;
  for (const q of ps) for (const r of q) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den, u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
    if (t >= 0 && t <= far && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  }
  return best;
}

/** An edge of the extension on the site, with the unit normal leading out of the building. */
export type OutEdge = { a: XY; b: XY; out: XY; side: "top" | "bottom" | "left" | "right" };
export type Distance = { from: XY; to: XY; m: number; side: OutEdge["side"] };
/** The distance to the nearest building on each side, square to the facade: the shortest from any point of the edges that
 *  look to that side, none where a building stands against it (under 1 m) or none stands within `far`. */
export function distancesOf(edges: readonly OutEdge[], others: readonly Poly[], far = 70): Distance[] {
  const out: Distance[] = [];
  for (const side of ["top", "right", "bottom", "left"] as const) {
    let best: Distance | null = null;
    for (const e of edges.filter((x) => x.side === side))
      for (let k = 1; k < 40; k++) {
        const p: XY = [e.a[0] + ((e.b[0] - e.a[0]) * k) / 40, e.a[1] + ((e.b[1] - e.a[1]) * k) / 40];
        const t = rayTo(p, e.out, others, far);
        if (t !== null && (!best || t < best.m - 0.01)) best = { from: p, to: [p[0] + e.out[0] * t, p[1] + e.out[1] * t], m: Math.round(t * 100) / 100, side };
      }
    if (best && best.m > 1) out.push(best);
  }
  return out;
}

/** Of two opposite sides the one to set a measure on: the one with less built beside it (`off` metres out). */
export function freerSide(pair: readonly [OutEdge, OutEdge], others: readonly Poly[], off = 2.4): OutEdge {
  const busy = (e: OutEdge) => { let n = 0; for (let i = 0; i <= 20; i++) for (const o of [off * 0.5, off, off * 1.5]) if (inside([e.a[0] + ((e.b[0] - e.a[0]) * i) / 20 + e.out[0] * o, e.a[1] + ((e.b[1] - e.a[1]) * i) / 20 + e.out[1] * o], others)) n++; return n; };
  return busy(pair[1]) < busy(pair[0]) ? pair[1] : pair[0];
}

/** The house numbers of each building beside the site's own: "14-18" over its own point, in the order of the street. */
export function houseNumbers(list: readonly { n: string; x: number; z: number; b: string | null }[], own: ReadonlySet<string>): { at: XY; text: string }[] {
  const by = new Map<string, { at: XY; ns: Set<string> }>();
  for (const a of list) {
    if (!a.b || own.has(a.b)) continue;
    const e = by.get(a.b) ?? { at: [a.x, a.z] as XY, ns: new Set<string>() };
    e.ns.add(a.n);
    by.set(a.b, e);
  }
  const key = (n: string) => Number(/^\d+/.exec(n)?.[0] ?? 1e9);
  return [...by.values()].map(({ at, ns }) => { const s = [...ns].sort((a, b) => key(a) - key(b) || a.localeCompare(b)); return { at, text: s.length > 1 ? `${s[0]}\u2013${s[s.length - 1]}` : s[0] }; });
}

export type SitePlan = { roofs: Roof[]; flat: Poly[][]; /** what of the picked building the extension leaves free */ own: Roof[]; extension: Poly[]; shadows: XY[][]; distances: Distance[]; /** the feet of every other building */ feet: Poly[] };
/** The whole plan round the extension. `outline` and `edges` its outline on the site, `top` its height over the ground. */
export function sitePlanOf(area: Pick<AreaAnswer, "buildings">, cadastre: readonly Poly[], ownIds: readonly string[], outline: readonly Poly[], edges: readonly OutEdge[], top: number, view: Box4): SitePlan {
  const mine = new Set(ownIds);
  const roofs: Roof[] = [], own: Roof[] = [];
  const shadows: XY[][] = [];
  const extBox = boxOfPolys(outline);
  for (const b of area.buildings) {
    const r = roofOf(b);
    if (!r || !boxesMeet(r.box, view, 30)) continue;
    if (mine.has(b.id)) {
      // the picked building: under the extension, drawn only where that leaves more of its roof than a strip
      const free = without(r.outline, outline).filter((p) => areaOf(p) > 2);
      if (areasOf(free) > 6) { own.push(r); shadows.push(...roofShadow(b)); }
      continue;
    }
    roofs.push(r);
    shadows.push(...roofShadow(b));
  }
  const flat = cadastreOnly(cadastre.filter((q) => { const b = boxOfPolys([q]); return boxesMeet(b, view, 5) && !(boxesMeet(b, extBox) && areasOf(without([q], outline)) < 0.5 * areaOf(q)); }), [...roofs, ...own]);
  const feet = [...roofs.flatMap((r) => r.outline), ...flat.flat()];
  shadows.push(...shadowOf(outline, top));
  return { roofs, flat, own, extension: [...outline], shadows, distances: distancesOf(edges, feet), feet };
}
