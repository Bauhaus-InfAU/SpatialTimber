// The outside frame the extension stands on (AP52, AP55, AP57 (b), AP58, AP59; T020; the canvas
// of the frame, version 4; H146, H147): pure functions in the world metres of the
// canvas, never stored. Its columns are the building's support points as step 1 (the building stage) holds them, their
// only source (AP59): exactly those points, in their number and order, none moved along the facade and none added. Each
// is drawn where step 1 put it, as the frame stands: a point on a side of the outline as a column in front of that facade,
// its centre 0.38 m out from the facade's grid line (AP57 (b): off the grid, free about 5 cm in front of the facade's
// outer face with the 168.3 mm tube, tied to the old house at every old floor), at the same place along it; a point at a
// corner of the outline as the corner column, 0.38 m out in both directions; a point off the outline where it is (an
// open point: the frame stands outside, AP52). "On the outline" within the carrying rule's tolerance (a quarter grid,
// canvasDraw `SUPPORT_TOL`). The braced bays (AP58), each between two neighbouring columns: across each gable (the
// outline's sides at both ends of its long direction) every bay between its columns, the corner columns at its ends; and
// along each long facade the bays in front of the stair halls, provisionally the new cores (the old house's stair halls
// are not in the brief's data): per core the bay overlapping its extent along the building the most (on a tie the one
// whose middle is nearer the core's), at most two a long side (the two farthest apart when there are more), the two end
// bays when no core overlaps one. A column is used on a floor when its support point carries a wall by the app's one
// carrying rule (canvasDraw `supportStates`, `carriedWalls`; the room level's marks of AP53 and measure 12 count by it),
// so step 1, the studio and the checks agree. The outline's sides are taken axis-parallel where the drawing needs it (her
// building stage snaps to the grid). Nothing here changes a brief, a plan, a check, a measure or the archive.
import type { XY } from "../design/model";
import { SUPPORT_TOL, carriedWalls, distToSeg } from "./canvasDraw";
import type { Seg } from "./canvasDraw";

/** The frame's numbers: `off` the column centre's distance from the facade's grid line (AP57 (b)), `tube` the steel
 *  tube's outer diameter and `wall` its wall (168.3 x 8 mm, tied at every old floor; study section 11.4), `bays` the
 *  braced bays per long side at most (AP58). */
export const FRAME = { off: 0.38, tube: 0.1683, wall: 0.008, bays: 2 } as const;

/** The tube's radius in metres. */
export const TUBE_R = FRAME.tube / 2;

const EPS = 1e-6;

/** One column, from one support point of step 1 (`id` the point's id, `point` where step 1 put it): `at` its centre;
 *  `facade` where it is joined to the building (the point on the outline's grid line, or the outline's corner), null for
 *  a point off the outline; `n` from `facade` to `at` per metre of `FRAME.off` (the side's outward normal; at a corner
 *  the mitre of both sides', [1, 1] long at a right angle; [0, 0] off the outline); `t` along the side (unit; [0, 0] at
 *  a corner and off the outline); `along` its centre's coordinate along the building. */
export type Column = { id: string; point: XY; at: XY; facade: XY | null; n: XY; t: XY; corner: boolean; along: number };

/** A braced bay: from the centre of column `a` to the centre of column `b` (the diagonals stand in the vertical plane
 *  through both, so in plan they lie on that line); `gable` across the building at a gable. */
export type Bay = { a: XY; b: XY; gable: boolean };

/**
 * The frame of a building: `long` its long direction, `box` the outline's box, `cols` the columns (one a support point,
 * in the points' order), `bays` the braced bays, `rings` the column lines (each outline ring moved out by `FRAME.off`),
 * `inside` the ids of the points off the outline (open points: drawn where they are).
 */
export type Frame = {
  long: "x" | "y";
  box: { x0: number; y0: number; x1: number; y1: number };
  cols: Column[];
  bays: Bay[];
  rings: XY[][];
  inside: string[];
};

/** A column's use on one floor: `used` when its support point carries a wall (canvasDraw `supportStates`); `wall` for a
 *  used column on a side of the outline, where the nearest wall it carries meets the facade's grid line (the knife
 *  plate's place at the furniture level), else null. */
export type ColumnUse = { used: boolean; wall: XY | null };

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const P6 = (p: XY): XY => [r6(p[0]), r6(p[1])];
const add = (p: XY, v: XY, k = 1): XY => [p[0] + v[0] * k, p[1] + v[1] * k];
const dot = (a: XY, b: XY) => a[0] * b[0] + a[1] * b[1];

/** A side of the outline: from `a` to `b`, `t` its direction, `n` its outward normal, `len` its length. */
type Side = { a: XY; b: XY; t: XY; n: XY; len: number };
/** A corner of the outline (sides `s0` and `s1` meet at `v`, not in line): `m` the mitre of their normals. */
type Corner = { v: XY; m: XY; s0: number; s1: number };

/** The sides and corners of the outline's rings (each ring's outward side from its orientation), and the rings moved
 *  out by `off` (the column lines). */
function outlineOf(contours: readonly (readonly XY[])[], off: number): { sides: Side[]; corners: Corner[]; rings: XY[][] } {
  const sides: Side[] = [];
  const corners: Corner[] = [];
  const rings: XY[][] = [];
  for (const ring of contours) {
    // drop repeated points
    const pts = ring.filter((p, i) => Math.hypot(p[0] - ring[(i + 1) % ring.length][0], p[1] - ring[(i + 1) % ring.length][1]) > EPS);
    if (pts.length < 3) continue;
    let area = 0;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      area += p[0] * q[1] - q[0] * p[1];
    });
    if (Math.abs(area) < EPS) continue;
    const sg = area > 0 ? 1 : -1;
    const first = sides.length;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const t: XY = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
      sides.push({ a: p, b: q, t, n: [sg * t[1], -sg * t[0]], len });
    });
    const k = pts.length;
    const out: XY[] = [];
    for (let i = 0; i < k; i++) {
      // the corner at the start of side i: the previous side ends there
      const s0 = first + ((i - 1 + k) % k);
      const s1 = first + i;
      const n0 = sides[s0].n;
      const n1 = sides[s1].n;
      const c = 1 + dot(n0, n1);
      const m: XY = [(n0[0] + n1[0]) / c, (n0[1] + n1[1]) / c];
      out.push(P6(add(pts[i], m, off)));
      if (Math.abs(sides[s0].t[0] * sides[s1].t[1] - sides[s0].t[1] * sides[s1].t[0]) > EPS) corners.push({ v: pts[i], m, s0, s1 });
    }
    rings.push(out);
  }
  return { sides, corners, rings };
}

/**
 * The frame from the building's outline (`contours`, the old house's outline: the new storeys stand flush on it), its
 * cores (each a ring; only their extent along the building matters) and its support points of step 1 (`points`), the
 * columns `off` metres out. Null without an outline or without a support point (no column of its own, AP59).
 */
export function frameOf(contours: readonly (readonly XY[])[], cores: readonly (readonly XY[])[], points: readonly { id: string; x: number; y: number }[], off: number = FRAME.off, tol = SUPPORT_TOL): Frame | null {
  const all = contours.flat();
  if (all.length < 3 || !points.length) return null;
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  if (box.x1 - box.x0 < EPS || box.y1 - box.y0 < EPS) return null;
  const long: "x" | "y" = box.y1 - box.y0 > box.x1 - box.x0 ? "y" : "x";
  const k = long === "x" ? 0 : 1;   // the coordinate along the building
  const [a0, a1] = long === "x" ? [box.x0, box.x1] : [box.y0, box.y1];
  const { sides, corners, rings } = outlineOf(contours, off);
  if (!sides.length) return null;

  // the columns: each point as a corner column, a column in front of its side, or where it is
  const cols: Column[] = [];
  const onSide: number[] = [];      // the side of each column (-1: a corner or off the outline)
  const atCorner: number[] = [];    // the corner of each column (-1: none)
  for (const pt of points) {
    const p: XY = [pt.x, pt.y];
    let ci = -1;
    let best = Infinity;
    corners.forEach((c, i) => {
      const d = Math.hypot(p[0] - c.v[0], p[1] - c.v[1]);
      if (d <= tol + EPS && d < best) [ci, best] = [i, d];
    });
    if (ci >= 0) {
      const c = corners[ci];
      const at = P6(add(c.v, c.m, off));
      cols.push({ id: pt.id, point: p, at, facade: c.v, n: c.m, t: [0, 0], corner: true, along: at[k] });
      onSide.push(-1);
      atCorner.push(ci);
      continue;
    }
    let si = -1;
    best = Infinity;
    sides.forEach((s, i) => {
      const d = distToSeg(p, s);
      if (d <= tol + EPS && d < best) [si, best] = [i, d];
    });
    if (si >= 0) {
      const s = sides[si];
      const along = Math.max(0, Math.min(s.len, dot([p[0] - s.a[0], p[1] - s.a[1]], s.t)));
      const facade = P6(add(s.a, s.t, along));
      const at = P6(add(facade, s.n, off));
      cols.push({ id: pt.id, point: p, at, facade, n: s.n, t: s.t, corner: false, along: at[k] });
      onSide.push(si);
    } else {
      cols.push({ id: pt.id, point: p, at: P6(p), facade: null, n: [0, 0], t: [0, 0], corner: false, along: r6(p[k]) });
      onSide.push(-1);
    }
    atCorner.push(-1);
  }

  // the column lines of each side: its own columns and the corner columns at its ends, in order along it; their
  // neighbouring pairs are the bays
  const pairsOf = (si: number): [Column, Column][] => {
    const s = sides[si];
    const line = cols
      .map((c, i) => ({ c, i }))
      .filter(({ i }) => onSide[i] === si || (atCorner[i] >= 0 && (corners[atCorner[i]].s0 === si || corners[atCorner[i]].s1 === si)))
      .map(({ c }) => ({ c, s: dot([c.at[0] - s.a[0], c.at[1] - s.a[1]], s.t) }))
      .sort((p, q) => p.s - q.s);
    return line.slice(1).map((x, i) => [line[i].c, x.c] as [Column, Column]);
  };
  const bays: Bay[] = [];
  const isAlong = (s: Side) => Math.abs(Math.abs(s.t[k]) - 1) < EPS;
  const isAcross = (s: Side) => Math.abs(Math.abs(s.t[1 - k]) - 1) < EPS;
  // the gables: the sides across the building at either end of it
  for (const end of [a0, a1])
    sides.forEach((s, i) => {
      if (!isAcross(s) || Math.abs(s.a[k] - end) > EPS) return;
      for (const [p, q] of pairsOf(i)) bays.push({ a: p.at, b: q.at, gable: true });
    });
  // the long facades, per side of the building (its outward normal across it)
  const spans = cores
    .map((r) => r.map((p) => p[k]))
    .filter((v) => v.length)
    .map((v) => [Math.min(...v), Math.max(...v)] as [number, number])
    .sort((p, q) => p[0] - q[0]);
  for (const side of [-1, 1]) {
    const pairs = sides
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => isAlong(s) && Math.sign(s.n[1 - k]) === side)
      .flatMap(({ i }) => pairsOf(i))
      .map((p) => (p[0].along <= p[1].along ? p : ([p[1], p[0]] as [Column, Column])))
      .sort((p, q) => p[0].along + p[1].along - q[0].along - q[1].along);
    const overlap = (p: [Column, Column], s: [number, number]) => Math.min(p[1].along, s[1]) - Math.max(p[0].along, s[0]);
    const miss = (p: [Column, Column], s: [number, number]) => Math.abs(p[0].along + p[1].along - s[0] - s[1]) / 2;
    let pick: number[] = [];
    for (const s of spans) {
      let b = -1;
      pairs.forEach((p, i) => {
        if (overlap(p, s) <= EPS) return;
        const d = b < 0 ? Infinity : overlap(p, s) - overlap(pairs[b], s);
        if (b < 0 || d > EPS || (Math.abs(d) <= EPS && miss(p, s) < miss(pairs[b], s) - EPS)) b = i;
      });
      if (b >= 0 && !pick.includes(b)) pick.push(b);
    }
    pick.sort((p, q) => p - q);
    if (pick.length > FRAME.bays) pick = [pick[0], pick[pick.length - 1]];
    if (!pick.length && pairs.length) pick = pairs.length > 1 ? [0, pairs.length - 1] : [0];
    for (const i of pick) bays.push({ a: pairs[i][0].at, b: pairs[i][1].at, gable: false });
  }
  const inside = cols.filter((c) => !c.facade).map((c) => c.id);
  return { long, box, cols, bays, rings, inside };
}

/**
 * Which columns a floor uses (`walls` its walls, `floorWalls`; `contour` the outline's sides): a column is used when its
 * support point carries a wall by `supportStates`' rule (the same tolerance); for a used column on a side, `wall` where
 * the nearest wall it carries meets the facade's grid line.
 */
export function frameUse(f: Frame, walls: readonly Seg[], contour: readonly Seg[], tol = SUPPORT_TOL): Record<string, ColumnUse> {
  const out: Record<string, ColumnUse> = {};
  for (const c of f.cols) {
    const ws = carriedWalls(c.point, walls, contour, tol);
    if (!ws.length) {
      out[c.id] = { used: false, wall: null };
      continue;
    }
    let wall: XY | null = null;
    if (!c.corner && c.facade) {
      const w = ws.reduce((p, q) => (distToSeg(c.point, q) < distToSeg(c.point, p) - EPS ? q : p));
      // the wall's point nearest the support point, carried along the side onto the facade's grid line
      const d: XY = [w.b[0] - w.a[0], w.b[1] - w.a[1]];
      const L2 = dot(d, d);
      const s = L2 < EPS * EPS ? 0 : Math.max(0, Math.min(1, dot([c.point[0] - w.a[0], c.point[1] - w.a[1]], d) / L2));
      const q = add(w.a, d, s);
      wall = P6(add(c.facade, c.t, dot([q[0] - c.facade[0], q[1] - c.facade[1]], c.t)));
    }
    out[c.id] = { used: true, wall };
  }
  return out;
}

/** How far out from the facade's grid line the frame reaches on screen (the column's outer edge, at least `minR` metres
 *  of radius): what a dimension outside the building must clear. */
export const frameReach = (minR = 0): number => FRAME.off + Math.max(TUBE_R, minR);
