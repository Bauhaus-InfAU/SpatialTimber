// The Building step's site in plain numbers (H286; DESIGN.md 5.2, 5.3): no three.js here, so the 2D page can use it
// without loading the 3D packages. Ported from the Demonstrator (SpatialTimber_Demonstrator src/geo/frame.ts, grid.ts,
// viewer/draw.ts `roofGridSegments`, commit c17cebc) and changed only to plain numbers.
//
// Frames. The site model is in scene metres: x east, z south (north is -z), y up, ground at y = 0. The 0.625 m grid is
// placed on the roof by the user: its origin is the anchor (a roof corner), +u runs at the compass bearing (0 north, 90
// east), +v is 90 degrees left of +u. The plan of her canvas is the grid directly with y pointing down: x = u, y = -v.
// North on the plan (clockwise from the plan's up): north_deg = (90 - bearing) mod 360 (IN18).
import polygonClipping from "polygon-clipping";
import type { ViewerTransform } from "../building/herCanvas";
import type { SiteCut } from "./cut";

export const GRID_M = 0.625;
/** One millimetre: how far a roof edge may come into a grid cell that still counts as whole (`setbackProposal`). */
export const SETBACK_TOL = 1e-3;
const DEG = Math.PI / 180;

export type XZ = { x: number; z: number };
export type P2 = [number, number];

/** What a building version keeps of its site (DESIGN.md 5.3, the optional `site` of the building inputs). */
export type SiteRef = {
  /** the site's id (src/site/sites.ts) */
  id: string;
  /** the picked existing buildings: the ids of their meshes in the site model (CityGML gml:id) */
  buildings: string[];
  /** the grid's anchor in the site model's metres (x east, z south) */
  anchor: XZ;
  /** the compass bearing of the grid's +u axis, degrees (0 north, 90 east) */
  bearingDeg: number;
  /** the roof the extension stands on, metres above the ground: the base of the cut (`cut`); a site picked before the
   *  cutting plane keeps the height of its flat roof */
  roofHeight: number;
  /** north on the plan, degrees clockwise from the plan's up: (90 - bearingDeg) mod 360 */
  northDeg: number;
  /** how the proposed outline was set back from the roof (5.3, IN7) */
  setback: "first-grid-line";
  /** the existing roof outline on the plan (metres, y down): one ring per part, outer rings only; since the cutting
   *  plane the section of the picked buildings at the base (site/cut.ts sectionTris) */
  roof: P2[][];
  /** the cutting plane (2026-12-15): the base the building is cut at and its highest point; absent in a site picked
   *  before it (drawn uncut, as then) */
  cut?: SiteCut;
  /** the picked building's address, when the search knows it (H290) */
  address?: string;
};

/** Grid metres (u, v) to the site model (x, z). */
export function gridToScene(u: number, v: number, anchor: XZ, bearingDeg: number): XZ {
  const s = Math.sin(bearingDeg * DEG);
  const c = Math.cos(bearingDeg * DEG);
  const east = u * s - v * c;
  const north = u * c + v * s;
  return { x: anchor.x + east, z: anchor.z - north };
}

/** The exact inverse of `gridToScene`. */
export function sceneToGrid(x: number, z: number, anchor: XZ, bearingDeg: number): P2 {
  const s = Math.sin(bearingDeg * DEG);
  const c = Math.cos(bearingDeg * DEG);
  const east = x - anchor.x;
  const north = -(z - anchor.z);
  return [east * s + north * c, -east * c + north * s];
}

/** Site model (x, z) to the plan (x right, y down). */
export const sceneToPlan = (x: number, z: number, anchor: XZ, bearingDeg: number): P2 => {
  const [u, v] = sceneToGrid(x, z, anchor, bearingDeg);
  return [u, -v === 0 ? 0 : -v];
};

/** The plan (x right, y down) to the site model (x, z). */
export const planToScene = (px: number, py: number, anchor: XZ, bearingDeg: number): XZ => gridToScene(px, -py, anchor, bearingDeg);

/** North on the plan, clockwise from the plan's up (IN18). */
export const northDeg = (bearingDeg: number): number => {
  const n = (((90 - bearingDeg) % 360) + 360) % 360;
  return Math.round(n * 1e9) / 1e9;
};

/** North on the screen of a view of the site model, clockwise from the screen's up: 0 when it looks north. From the
 *  camera's rotation (a unit quaternion): its right always lies level, also where it looks straight down and has no
 *  heading of its own; so the view turned onto the plan gives the plan's `northDeg`. */
export const viewNorthDeg = (q: { x: number; y: number; z: number; w: number }): number =>
  northDeg(bearingTo({ x: 0, z: 0 }, { x: 1 - 2 * (q.y * q.y + q.z * q.z), z: 2 * (q.x * q.z - q.w * q.y) }));

/** The compass bearing from the anchor to a point (degrees, 0 north, 90 east). */
export const bearingTo = (anchor: XZ, p: XZ): number => Math.atan2(p.x - anchor.x, -(p.z - anchor.z)) / DEG;

/** The grid's lines over a footprint (site points x, z), as segment pairs in the site model at height `y`: minor every
 *  cell, major every `majorEvery`; `margin` cells beyond the footprint. Flat arrays of x, y, z per end. */
export function roofGridSegments(footprint: XZ[], anchor: XZ, bearingDeg: number, y: number, moduleM = GRID_M, majorEvery = 10, margin = 1): { minor: number[]; major: number[] } {
  const minor: number[] = [];
  const major: number[] = [];
  if (!footprint.length) return { minor, major };
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (const p of footprint) {
    const [u, v] = sceneToGrid(p.x, p.z, anchor, bearingDeg);
    uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); vMin = Math.min(vMin, v); vMax = Math.max(vMax, v);
  }
  const i0 = Math.floor(uMin / moduleM) - margin, i1 = Math.ceil(uMax / moduleM) + margin;
  const j0 = Math.floor(vMin / moduleM) - margin, j1 = Math.ceil(vMax / moduleM) + margin;
  const seg = (arr: number[], u0: number, v0: number, u1: number, v1: number) => {
    const a = gridToScene(u0, v0, anchor, bearingDeg);
    const b = gridToScene(u1, v1, anchor, bearingDeg);
    arr.push(a.x, y, a.z, b.x, y, b.z);
  };
  for (let i = i0; i <= i1; i++) seg(i % majorEvery === 0 ? major : minor, i * moduleM, j0 * moduleM, i * moduleM, j1 * moduleM);
  for (let j = j0; j <= j1; j++) seg(j % majorEvery === 0 ? major : minor, i0 * moduleM, j * moduleM, i1 * moduleM, j * moduleM);
  return { minor, major };
}

// ── the roof outline and the proposed outline ─────────────────────────────────────────────────────────────────────
type Ring = P2[];
type MultiPoly = Ring[][];

const mm = (v: number) => Math.round(v * 1000) / 1000;

function ringArea(r: Ring): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** A closed ring without its repeated last point and without points on a straight line between their neighbours. */
export function cleanRing(r: Ring, tol = 1e-6): Ring {
  let pts = r.slice();
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const same = Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol;
      if (same || Math.abs(cross) < tol) {
        pts = pts.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** The outline of a set of triangles (plan points) as the outer rings of their union, largest first; triangles of
 *  (almost) no area are left out. The roof faces of the picked buildings give the roof outline. */
export function outlineOfTriangles(tris: [P2, P2, P2][]): Ring[] {
  const polys = tris
    .map((t) => t.map(([x, y]) => [mm(x), mm(y)] as P2))
    .filter((t) => Math.abs(ringArea(t)) > 1e-4)
    .map((t) => [[...t, t[0]]]);
  if (!polys.length) return [];
  const u = polygonClipping.union(...(polys as [never, ...never[]])) as MultiPoly;
  return u
    .map((poly) => cleanRing(poly[0]))
    .filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > 0.5)
    .sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)));
}

function inRings(rings: Ring[], x: number, y: number): boolean {
  let inside = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}

/** Does the segment a-b meet the open box (x0, x1) x (y0, y1)? (Liang-Barsky) */
function segMeetsBox(a: P2, b: P2, x0: number, x1: number, y0: number, y1: number): boolean {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const clip = (p: number, q: number) => {
    if (p === 0) return q > 0;
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  return clip(-dx, a[0] - x0) && clip(dx, x1 - a[0]) && clip(-dy, a[1] - y0) && clip(dy, y1 - a[1]) && t0 < t1;
}

/** The proposed outline (5.3, IN7, the meeting of 2026-11-11: the maximum inward setback): the roof outline moved
 *  inward to the first full grid line on each side, i.e. the grid cells (measured from the anchor, the plan's origin)
 *  that lie wholly inside the roof, as one polygon with right angles only. Of several parts the largest; a courtyard
 *  is not kept (her outline has no holes). Null when no cell fits. `inset` (IN93, the Outline layer's offset): that
 *  many grid steps further in on every side. */
export function setbackProposal(roof: Ring[], g = GRID_M, inset = 0): Ring | null {
  // a cell is whole when no roof edge comes into it by more than this (the roof's outline is not mm-exact, H300)
  const eps = SETBACK_TOL;
  if (!roof.length) return null;
  const xs = roof.flat().map((p) => p[0]), ys = roof.flat().map((p) => p[1]);
  const i0 = Math.floor(Math.min(...xs) / g), i1 = Math.ceil(Math.max(...xs) / g);
  const j0 = Math.floor(Math.min(...ys) / g), j1 = Math.ceil(Math.max(...ys) / g);
  const edges: [P2, P2][] = roof.flatMap((r) => r.map((p, k) => [p, r[(k + 1) % r.length]] as [P2, P2]));
  // the whole cells, row by row (j) and column by column (i)
  let full: boolean[][] = [];
  for (let j = j0; j < j1; j++) {
    const y0 = j * g, y1 = (j + 1) * g;
    const rowEdges = edges.filter(([a, b]) => Math.max(a[1], b[1]) > y0 && Math.min(a[1], b[1]) < y1);
    const row: boolean[] = [];
    for (let i = i0; i < i1; i++) {
      const x0 = i * g, x1 = (i + 1) * g;
      row.push(inRings(roof, (x0 + x1) / 2, (y0 + y1) / 2) && !rowEdges.some(([a, b]) => segMeetsBox(a, b, x0 + eps, x1 - eps, y0 + eps, y1 - eps)));
    }
    full.push(row);
  }
  // IN93 (H328): the outline's offset, `inset` grid steps further in than the first grid line: every side moves in by
  // that many cells (a cell stays when the cells around it, corners included, are whole)
  for (let k = 0; k < Math.max(0, Math.floor(inset)); k++) {
    const was = full;
    full = was.map((row, j) => row.map((c, i) => c && [-1, 0, 1].every((dj) => [-1, 0, 1].every((di) => !!was[j + dj]?.[i + di]))));
  }
  const runs: Ring[][] = [];
  for (let j = j0; j < j1; j++) {
    const y0 = j * g, y1 = (j + 1) * g;
    let start: number | null = null;
    for (let i = i0; i <= i1; i++) {
      const isFull = i < i1 && full[j - j0][i - i0];
      if (isFull && start === null) start = i;
      if (!isFull && start !== null) {
        const a = start * g, b = i * g;
        runs.push([[[a, y0], [b, y0], [b, y1], [a, y1], [a, y0]]]);
        start = null;
      }
    }
  }
  if (!runs.length) return null;
  const u = polygonClipping.union(...(runs as [never, ...never[]])) as MultiPoly;
  const best = u.map((poly) => cleanRing(poly[0])).sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
  return best && best.length >= 4 ? best.map(([x, y]) => [mm(x), mm(y)] as P2) : null;
}

// ── the camera bridge (5.2) ─────────────────────────────────────────────────────────────────────────────────────────
export type V3 = [number, number, number];
/** An orthographic camera (frustum in metres, zoom 1) looking straight down. */
export type OrthoPose = { position: V3; target: V3; up: V3; left: number; right: number; top: number; bottom: number; near: number; far: number };

/** The 3D camera that shows exactly the picture of her 2D canvas: looking straight down on the plane at height
 *  `planeY`, the plan's x to the right and its y down the screen, one metre the same number of pixels. Her canvas draws
 *  the view box of `viewBoxOf` (ui/fit.ts) into `width` x `height` pixels; this frustum has the same extent. */
export function orthoFor(view: ViewerTransform, width: number, height: number, anchor: XZ, bearingDeg: number, planeY: number, lift = 400): OrthoPose {
  const ppm = width / view.metresAcross;
  const halfW = view.metresAcross / 2;
  const halfH = height / ppm / 2;
  const c = planToScene(view.centerX, view.centerY, anchor, bearingDeg);
  // the screen's up is the plan's -y, which is the grid's +v
  const b = bearingDeg * DEG;
  const up: V3 = [-Math.cos(b), 0, -Math.sin(b)];
  return { position: [c.x, planeY + lift, c.z], target: [c.x, planeY, c.z], up, left: -halfW, right: halfW, top: halfH, bottom: -halfH, near: 1, far: lift + 2000 };
}

/** Where her canvas draws a plan point, in pixels from the canvas's top left (Canvas.tsx: the view box, aspect kept). */
export function planPixel(view: ViewerTransform, width: number, height: number, x: number, y: number): P2 {
  const ppm = width / view.metresAcross;
  return [width / 2 + (x - view.centerX) * ppm, height / 2 + (y - view.centerY) * ppm];
}

/** The bearing turned to the nearest direction of a roof edge (or one at right angles to it) when that is within `tol`
 *  degrees, so the grid lies along the building; else as it is. `edges` are the bearings of the roof's edges. */
export function snapBearing(bearingDeg: number, edges: number[], tol = 15): number {
  let best = bearingDeg, bestD = tol;
  for (const e of edges)
    for (let k = 0; k < 4; k++) {
      const c = e + k * 90;
      const d = Math.abs(((((bearingDeg - c) % 360) + 540) % 360) - 180);
      if (d < bestD) { bestD = d; best = ((c % 360) + 360) % 360; }
    }
  return best;
}

/** The bearings of the edges of rings of site points (x, z), longest edges first, without repeats (to 0.1 degree, mod 90). */
export function edgeBearings(rings: P2[][]): number[] {
  const out: { b: number; len: number }[] = [];
  for (const r of rings)
    for (let i = 0; i < r.length; i++) {
      const a = r[i], c = r[(i + 1) % r.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 1) continue;
      const b = ((bearingTo({ x: a[0], z: a[1] }, { x: c[0], z: c[1] }) % 90) + 90) % 90;
      const same = out.find((o) => Math.abs(o.b - b) < 0.1 || Math.abs(Math.abs(o.b - b) - 90) < 0.1);
      if (same) same.len += len;
      else out.push({ b, len });
    }
  return out.sort((x, y) => y.len - x.len).map((o) => o.b);
}

/** The grid's origin that centres the grid on a roof (R33, H300): in each direction of the grid the roof's extent less
 *  its whole cells is split equally between the two sides, so the outline set back to the first full grid line
 *  (`setbackProposal`) keeps the same distance from both sides of the roof. The origin is the plan's top left of the
 *  centred grid (the least u and the greatest v of the roof, moved inward by half the rest). `pts` the roof's points in
 *  site points (x, z). */
export function centredAnchor(pts: P2[], bearingDeg: number, g = GRID_M): XZ | null {
  if (pts.length < 3) return null;
  const uv = pts.map(([x, z]) => sceneToGrid(x, z, { x: 0, z: 0 }, bearingDeg));
  const u0 = Math.min(...uv.map((p) => p[0])), u1 = Math.max(...uv.map((p) => p[0]));
  const v0 = Math.min(...uv.map((p) => p[1])), v1 = Math.max(...uv.map((p) => p[1]));
  // the rest beyond the whole cells; a length within a millimetre of a whole number of cells counts as that number (its
  // rest, down to -1 mm, puts the grid's lines at most 0.5 mm beyond the sides, which `setbackProposal` accepts)
  const rest = (len: number) => len - Math.floor((len + SETBACK_TOL) / g) * g;
  const ru = rest(u1 - u0), rv = rest(v1 - v0);
  const a = gridToScene(u0 + ru / 2, v1 - rv / 2, { x: 0, z: 0 }, bearingDeg);
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return { x: r(a.x), z: r(a.z) };
}

/** The grid a pick gets without placing it by hand ("Use this building", H290): along the roof's longest direction
 *  (`edgeBearings`), turned so the building's long side runs along +u (the plan's x) and +u points east rather than
 *  west (north stays near the plan's up), centred on the roof (R33, H300: `centredAnchor`; before, its origin was the
 *  roof corner nearest the top left of the plan). `rings` are the roof's outline in site points (x, z), largest first. */
export function defaultGrid(rings: P2[][]): { anchor: XZ; bearingDeg: number } | null {
  const pts = rings.flat();
  if (pts.length < 3) return null;
  const b0 = edgeBearings(rings)[0] ?? 0;
  const extent = (b: number) => {
    const us = pts.map(([x, z]) => sceneToGrid(x, z, { x: 0, z: 0 }, b)[0]);
    return Math.max(...us) - Math.min(...us);
  };
  let b = extent(b0) >= extent(b0 + 90) - 1e-6 ? b0 : b0 + 90;
  b = ((b % 360) + 360) % 360;
  if (b >= 180) b -= 180;             // +u east of north-south: bearings 0 to 180
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  b = r(b);
  const anchor = centredAnchor(pts, b);
  return anchor ? { anchor, bearingDeg: b } : null;
}

/** The width and length of a roof along the grid (R29): its outline's bounding rectangle in plan metres (the plan is
 *  the grid, so this is the oriented rectangle along the grid's direction); `width` the shorter side, `length` the
 *  longer, both to the centimetre. */
export type RoofDims = { x0: number; y0: number; x1: number; y1: number; along: number; across: number; width: number; length: number };
export function roofDims(rings: P2[][]): RoofDims | null {
  const pts = rings.flat();
  if (pts.length < 3) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const c = (v: number) => Math.round(v * 100) / 100;
  const along = c(x1 - x0), across = c(y1 - y0);
  return { x0, y0, x1, y1, along, across, width: Math.min(along, across), length: Math.max(along, across) };
}
