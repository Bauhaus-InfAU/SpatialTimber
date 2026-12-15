// Plan geometry: walls, windows and doors from room polygons, by the plan drawing rules (README "Plan drawing").
// Everything here is in metres, in the plan's own coordinates (SVG, y down). Pure functions; the components in
// planDraw.tsx draw them.
import { GRID_M, roomGroup } from "./plan";

export type Pt = [number, number];

/** Which face of a wall a room's edge is, when rooms were traced over an image: its inner face (the room side, the
 *  archive's case), its mid line, or its outer face. */
export type WallSide = "inner" | "mid" | "outer";

/** The kind of a wall: the building's facade; an apartment boundary to the next apartment
 *  (party), to the stair and lift core (core) or to the access corridor (corridor); or inner, between two rooms of the
 *  apartment. The archive keeps a kind per outline side (stc.floorplan.brief KINDS); "other" there means unknown. */
export type WallKind = "facade" | "party" | "core" | "corridor" | "inner";

/** Wall thicknesses in metres, for the drawing only (the studio's model gives every wall a 0.15 m panel): facade 0.35,
 *  apartment boundary 0.25, inner the archive's 0.15 gap, each measured outward from the room's face. `outer` is the
 *  facade's older name. `probe` is how far outward an edge is searched for another room when no kind is given: none
 *  within it makes the edge a facade. `step` is the sampling along an edge. `halfPanel` is how far the wall's axis
 *  (the grid line) lies outside a room's face in the archive. */
export const WALL_M = { facade: 0.35, boundary: 0.25, inner: 0.15, outer: 0.35, probe: 0.25, step: 0.05, halfPanel: 0.075 } as const;

/** The thickness of a wall of this kind (WALL_M unless overridden). */
export function wallThickness(kind: WallKind, t: { facade?: number; boundary?: number; inner?: number } = {}): number {
  return kind === "facade" ? t.facade ?? WALL_M.facade : kind === "inner" ? t.inner ?? WALL_M.inner : t.boundary ?? WALL_M.boundary;
}

/** Windows go only in a facade (rule 3, corrected). */
export const windowAllowed = (kind: WallKind): boolean => kind === "facade";

/** Where the entrance door may go, in order of preference: the corridor or the core, else a party wall. */
export const ENTRANCE_KINDS: readonly WallKind[][] = [["corridor", "core"], ["party"]];

/** Gives a wall's kind at a point of a room's edge (room index, edge index, the point, the outward normal), or null
 *  when it does not know (the probe then decides). */
export type KindOf = (room: number, edge: number, p: Pt, normal: Pt) => WallKind | null | undefined;

/** A run of the archive's outline: a kind on a stretch of the grid line (the wall's axis), a to b, in the rooms' frame. */
export type KindRun = { kind: string; a: Pt; b: Pt; side?: string };

/** A KindOf from the archive's outline runs (the Furnisher's cases.json `walls`): the run that passes `halfPanel`
 *  outside the point, within `tol` metres. A kind of "other" or an unknown name gives null. */
export function kindFromRuns(runs: KindRun[], halfPanel: number = WALL_M.halfPanel, tol = 0.02): KindOf {
  const known: Record<string, WallKind> = { facade: "facade", party: "party", core: "core", corridor: "corridor" };
  return (_r, _e, p, n) => {
    const q: Pt = [p[0] + n[0] * halfPanel, p[1] + n[1] * halfPanel];
    let best: WallKind | null = null, bestD = tol;
    for (const r of runs) {
      const d = [r.b[0] - r.a[0], r.b[1] - r.a[1]], l2 = d[0] * d[0] + d[1] * d[1] || 1;
      const t = Math.max(0, Math.min(1, ((q[0] - r.a[0]) * d[0] + (q[1] - r.a[1]) * d[1]) / l2));
      const dist = Math.hypot(q[0] - (r.a[0] + d[0] * t), q[1] - (r.a[1] + d[1] * t));
      if (dist <= bestD && known[r.kind]) { best = known[r.kind]; bestD = dist; }
    }
    return best;
  };
}

/** Window widths in metres when the archive gives only a centre point (the engine's assumption): 1.50, and 1.00 in
 *  kitchens, bathrooms and WCs. */
export const WINDOW_M = { default: 1.5, wet: 1.0 } as const;

/** The width a window is drawn at in a room of this type (an archive or engine room type, as in ROOM_GROUP, or a group). */
export function windowWidth(roomType: string): number {
  const g = ["kitchen", "open-kitchen", "bathroom", "wc"].includes(roomType) ? roomType : roomGroup(roomType);
  return g === "kitchen" || g === "open-kitchen" || g === "bathroom" || g === "wc" ? WINDOW_M.wet : WINDOW_M.default;
}

/** Metres per screen pixel at a zoom given as one grid cell in px: multiply a size in px by it to draw it in the plan. */
export const planK = (cellPx: number): number => GRID_M / cellPx;

// ---- basics ----------------------------------------------------------------------------------------------------------
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s];
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const len = (a: Pt): number => Math.hypot(a[0], a[1]);

/** A polygon without a repeated closing point. */
export function openRing(poly: Pt[]): Pt[] {
  const n = poly.length;
  return n > 1 && poly[0][0] === poly[n - 1][0] && poly[0][1] === poly[n - 1][1] ? poly.slice(0, -1) : poly;
}

/** The signed area (shoelace); its sign gives the winding. */
export function signedArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

/** Whether a point lies inside a polygon (even-odd). */
export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** The outward unit normal of edge i (from point i to point i + 1) of a polygon. */
export function outwardNormal(poly: Pt[], i: number): Pt {
  const a = poly[i], b = poly[(i + 1) % poly.length];
  const d = sub(b, a), l = len(d) || 1;
  return signedArea(poly) > 0 ? [d[1] / l, -d[0] / l] : [-d[1] / l, d[0] / l];
}

/** The edge of a polygon nearest to a point: its index, the position along it (0 to 1) and the distance. */
export function nearestEdge(poly: Pt[], p: Pt): { i: number; t: number; dist: number } {
  let best = { i: 0, t: 0, dist: Infinity };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], d = sub(b, a), l2 = d[0] * d[0] + d[1] * d[1] || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2));
    const dist = len(sub(p, lerp(a, b, t)));
    if (dist < best.dist) best = { i, t, dist };
  }
  return best;
}

// ---- exterior or interior ------------------------------------------------------------------------------------------
/** Whether a point on the edge of room `ri` faces out: no other room within `probe` metres outward. The rule cannot
 *  tell a facade from a wall to the next apartment; both count as exterior. */
export function isExteriorAt(rooms: Pt[][], ri: number, p: Pt, normal: Pt, probe: number = WALL_M.probe, step: number = WALL_M.step): boolean {
  // the probe also looks a little to each side, so the gap between two rooms (an interior wall seen end on) does not
  // read as open air
  const side: Pt = [-normal[1], normal[0]];
  for (let s = step; s <= probe + 1e-9; s += step) {
    for (const l of [0, -0.1, 0.1, -0.2, 0.2]) {
      const q = add(add(p, mul(normal, s)), mul(side, l));
      for (let j = 0; j < rooms.length; j++) if (j !== ri && pointInPolygon(q, rooms[j])) return false;
    }
  }
  return true;
}

/** A run of a room's boundary of one kind: points along its edges in order, and the outward normal of each piece.
 *  `id` is "room.n" (the n-th run of that room), stable while the rooms and kinds stay; `exterior` is kind !== "inner". */
export type WallRun = { id: string; room: number; kind: WallKind; exterior: boolean; points: Pt[]; normals: Pt[]; closed: boolean };

/** The other room this side of room `ri` opens onto without a wall: one that touches it at `p` (lies within 2 cm outward),
 *  as an open kitchen touches the living room in the archive. -1 if none. */
function openTo(rooms: Pt[][], ri: number, p: Pt, nrm: Pt): number {
  const q = add(p, mul(nrm, 0.02));
  return rooms.findIndex((r, j) => j !== ri && r.length > 2 && pointInPolygon(q, r));
}

/** The open sides of a plan: where two rooms touch without the wall's gap,
 *  as an open kitchen and its living room. Each once, as segments along the touching faces. */
export function openSides(roomsIn: Pt[][], step: number = WALL_M.step): [Pt, Pt][] {
  const rooms = roomsIn.map(openRing), out: [Pt, Pt][] = [];
  rooms.forEach((poly, ri) => {
    const n = poly.length;
    if (n < 3) return;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n], nrm = outwardNormal(poly, i), k = Math.max(1, Math.ceil(len(sub(b, a)) / step));
      let t0 = -1;
      for (let j = 0; j <= k; j++) {
        const on = j < k && openTo(rooms, ri, lerp(a, b, (j + 0.5) / k), nrm) > ri;
        if (on && t0 < 0) t0 = j / k;
        if (!on && t0 >= 0) { out.push([lerp(a, b, t0), lerp(a, b, j / k)]); t0 = -1; }
      }
    }
  });
  return out;
}

/** Splits every room's boundary into runs of one kind (sampled every `step` metres), split wherever the kind changes,
 *  also along a straight wall. An open side (another room touching, openSides) gets no wall. `kindOf` gives the kind where it is known (kindFromRuns for archive plans); elsewhere
 *  the probe decides: no other room within `probe` outward makes a facade, anything else is inner. */
export function wallRuns(roomsIn: Pt[][], probe: number = WALL_M.probe, step: number = WALL_M.step, kindOf?: KindOf): WallRun[] {
  const rooms = roomsIn.map(openRing);
  const out: WallRun[] = [];
  rooms.forEach((poly, ri) => {
    const n = poly.length;
    if (n < 3) return;
    // pieces: [edge, t0, t1, exterior] in boundary order
    const pieces: { i: number; t0: number; t1: number; kind: WallKind }[] = [];
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n], nrm = outwardNormal(poly, i);
      const k = Math.max(1, Math.ceil(len(sub(b, a)) / step));
      for (let j = 0; j < k; j++) {
        const p = lerp(a, b, (j + 0.5) / k);
        if (openTo(rooms, ri, p, nrm) >= 0) continue; // an open side (a room touching without a gap): no wall
        const kind: WallKind = kindOf?.(ri, i, p, nrm) ?? (isExteriorAt(rooms, ri, p, nrm, probe, step) ? "facade" : "inner");
        const last = pieces[pieces.length - 1];
        if (last && last.i === i && last.kind === kind && Math.abs(last.t1 - j / k) < 1e-9) last.t1 = (j + 1) / k;
        else pieces.push({ i, t0: j / k, t1: (j + 1) / k, kind });
      }
    }
    // join pieces into runs of one kind, across corners
    const joins = (p: (typeof pieces)[number], q: (typeof pieces)[number]) => p.kind === q.kind && (p.i === q.i ? p.t1 === q.t0 : p.t1 === 1 && q.t0 === 0 && q.i === (p.i + 1) % n);
    const m = pieces.length;
    let start = pieces.findIndex((p, k) => !joins(pieces[(k - 1 + m) % m], p));
    const closed = start < 0;
    if (closed) start = 0;
    let run: WallRun | null = null, count = 0;
    for (let c = 0; c < m; c++) {
      const p = pieces[(start + c) % m];
      const a = poly[p.i], b = poly[(p.i + 1) % n], nrm = outwardNormal(poly, p.i);
      const p0 = lerp(a, b, p.t0), p1 = lerp(a, b, p.t1);
      if (run && joins(pieces[(start + c - 1 + m) % m], p)) {
        const lastN = run.normals[run.normals.length - 1];
        if (lastN[0] === nrm[0] && lastN[1] === nrm[1]) run.points[run.points.length - 1] = p1;
        else { run.points.push(p1); run.normals.push(nrm); }
      } else {
        if (run) out.push(run);
        run = { id: `${ri}.${count++}`, room: ri, kind: p.kind, exterior: p.kind !== "inner", points: [p0, p1], normals: [nrm], closed: false };
      }
    }
    if (run) { if (closed) { run.closed = true; run.points.pop(); } out.push(run); }
  });
  return out;
}

/** The band a wall takes, as offsets along the outward normal from the room's edge, for its thickness and side. */
export function wallBand(thickness: number, side: WallSide): [number, number] {
  return side === "inner" ? [0, thickness] : side === "mid" ? [-thickness / 2, thickness / 2] : [-thickness, 0];
}

function intersect(p: Pt, d: Pt, q: Pt, e: Pt): Pt | null {
  const den = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den;
  return add(p, mul(d, t));
}

/** A polygon with each edge moved inward by `d` (one distance, or one per edge), corners mitred: rooms given on their
 *  walls' centre lines brought to their faces. Collinear neighbours keep the moved point. */
export function insetPolygon(polyIn: Pt[], d: number | number[]): Pt[] {
  const poly = openRing(polyIn), n = poly.length, ds = typeof d === "number" ? poly.map(() => d) : d;
  const line = (i: number): [Pt, Pt] => { const a = poly[i], b = poly[(i + 1) % n], nrm = outwardNormal(poly, i); return [add(a, mul(nrm, -(ds[i] ?? 0))), sub(b, a)]; };
  return poly.map((v, j) => { const [p, dp] = line((j - 1 + n) % n), [q, dq] = line(j); return intersect(p, dp, q, dq) ?? add(v, mul(outwardNormal(poly, j), -(ds[j] ?? 0))); });
}

/** A label's point in a polygon: of a grid of points inside it, the one farthest from its edges (an L's centroid can
 *  lie outside it or on a wall). */
export function labelPoint(polyIn: Pt[]): Pt {
  const p = openRing(polyIn), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let best: Pt = [(x0 + x1) / 2, (y0 + y1) / 2], bd = -1;
  for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) {
    const c: Pt = [x0 + ((x1 - x0) * i) / 16, y0 + ((y1 - y0) * j) / 16];
    if (!pointInPolygon(c, p)) continue;
    const e = nearestEdge(p, c).dist;
    if (e > bd + 1e-6) { bd = e; best = c; }
  }
  return best;
}

/** A run's points shifted by `off` along its normals, with mitred joints. */
function offsetRun(pts: Pt[], normals: Pt[], off: number, closed: boolean): Pt[] {
  const segs = closed ? pts.length : pts.length - 1;
  const seg = (k: number): [Pt, Pt] => { const a = pts[k % pts.length], b = pts[(k + 1) % pts.length], s = mul(normals[k], off); return [add(a, s), sub(b, a)]; };
  const res: Pt[] = [];
  if (!closed) res.push(seg(0)[0]);
  for (let k = closed ? 0 : 1; k < segs; k++) {
    const [p, d] = seg((k - 1 + segs) % segs), [q, e] = seg(k);
    res.push(intersect(p, d, q, e) ?? q);
  }
  if (!closed) { const [p, d] = seg(segs - 1); res.push(add(p, d)); }
  return res;
}

/** One wall piece to fill: one ring, or two (outer and hole) for a room walled all round. `id` and `kind` are its run's. */
export type WallShape = { id: string; kind: WallKind; exterior: boolean; room: number; rings: Pt[][] };

/** Wall drawing settings: a thickness and a side per kind (facade, boundary for party, core and corridor, inner), the
 *  kinds where known, and the probe. `outer` and `outerSide` are the facade's older names. */
export type WallOpts = {
  facade?: number; boundary?: number; inner?: number; outer?: number;
  facadeSide?: WallSide; boundarySide?: WallSide; innerSide?: WallSide; outerSide?: WallSide;
  kindOf?: KindOf; probe?: number; step?: number;
};

/** The walls of a plan as filled shapes: each run at its kind's thickness, drawn
 *  from the room's face by its side setting. Open runs other than inner are lengthened by the inner thickness at both
 *  ends, so they close over the gap where an inner wall meets them.
 *  Plans whose rooms run along the axes (every archive plan) are drawn exactly instead (rectBands, 2026-12-11): each
 *  piece of a run as its band, every convex corner of a room filled with the rectangle the two walls' bands span there
 *  (no notch, no step where walls of different thickness meet), an inner wall clipped where it would reach into another
 *  room (no stub at a jog); rings are non-overlapping rectangles. */
export function planWalls(rooms: Pt[][], opts: WallOpts = {}): WallShape[] {
  const rb = rectBands(rooms, opts, false);
  if (rb) return rb.map((x) => ({ id: x.id, kind: x.kind, exterior: x.exterior, room: x.room, rings: x.rects.map(boxRing) }));
  const t = { facade: opts.facade ?? opts.outer ?? WALL_M.facade, boundary: opts.boundary ?? WALL_M.boundary, inner: opts.inner ?? WALL_M.inner };
  const sideOf = (k: WallKind): WallSide => (k === "facade" ? opts.facadeSide ?? opts.outerSide : k === "inner" ? opts.innerSide : opts.boundarySide) ?? "inner";
  return wallRuns(rooms, opts.probe, opts.step, opts.kindOf).map((r) => {
    const [a, b] = wallBand(wallThickness(r.kind, t), sideOf(r.kind));
    let pts = r.points;
    if (r.exterior && !r.closed) {
      const ext = t.inner, n = pts.length;
      const d0 = sub(pts[0], pts[1]), d1 = sub(pts[n - 1], pts[n - 2]);
      pts = [add(pts[0], mul(d0, ext / (len(d0) || 1))), ...pts.slice(1, -1), add(pts[n - 1], mul(d1, ext / (len(d1) || 1)))];
    }
    const lo = offsetRun(pts, r.normals, a, r.closed), hi = offsetRun(pts, r.normals, b, r.closed);
    return { id: r.id, kind: r.kind, exterior: r.exterior, room: r.room, rings: r.closed ? [lo, hi] : [[...lo, ...hi.reverse()]] };
  });
}

/** The run of a plan nearest to a point, for a window or door tool: its id, kind and room (null if none within
 *  `within` metres of a run's face). */
export function runAt(runs: WallRun[], p: Pt, within = 0.5): WallRun | null {
  let best: WallRun | null = null, bestD = within;
  for (const r of runs) {
    const segs = r.closed ? r.points.length : r.points.length - 1;
    for (let k = 0; k < segs; k++) {
      const a = r.points[k], b = r.points[(k + 1) % r.points.length], d = sub(b, a), l2 = d[0] * d[0] + d[1] * d[1] || 1;
      const tt = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2));
      const dist = len(sub(p, lerp(a, b, tt)));
      if (dist < bestD) { best = r; bestD = dist; }
    }
  }
  return best;
}

/** SVG path data for rings (use fill-rule evenodd for a ring with a hole). */
export const ringsPath = (rings: Pt[][]): string => rings.map((r) => "M" + r.map((p) => `${+p[0].toFixed(4)} ${+p[1].toFixed(4)}`).join("L") + "Z").join("");

// ---- openings: windows and doors -------------------------------------------------------------------------------------
/** A rectangle across a wall band along edge i of a room, from s0 to s1 metres along the edge. */
function across(poly: Pt[], i: number, s0: number, s1: number, band: [number, number]): Pt[] {
  const a = poly[i], b = poly[(i + 1) % poly.length], d = sub(b, a), l = len(d) || 1, u = mul(d, 1 / l), n = outwardNormal(poly, i);
  const at = (s: number, o: number) => add(add(a, mul(u, s)), mul(n, o));
  return [at(s0, band[0]), at(s1, band[0]), at(s1, band[1]), at(s0, band[1])];
}

/** A window (rule 3): an opening through the wall at the edge of `room` nearest to `centre`, `width` wide, and two
 *  glass lines along it at 40 % and 60 % of the wall's depth. `band` is the wall's (wallBand of the outer wall). */
export function windowShape(room: Pt[], centre: Pt, width: number, band: [number, number]): { opening: Pt[]; glass: [Pt, Pt][]; edge: number } {
  const poly = openRing(room), e = nearestEdge(poly, centre);
  const a = poly[e.i], b = poly[(e.i + 1) % poly.length], l = len(sub(b, a)), c = e.t * l;
  const s0 = Math.max(0, c - width / 2), s1 = Math.min(l, c + width / 2);
  const line = (f: number): [Pt, Pt] => { const q = across(poly, e.i, s0, s1, [band[0] + (band[1] - band[0]) * f, 0]); return [q[0], q[1]]; };
  return { opening: across(poly, e.i, s0, s1, band), glass: [line(0.4), line(0.6)], edge: e.i };
}

/** A door (rule 4): the opening exactly as deep as the wall, at the edge of `room` nearest to `at`, swinging into the
 *  room. `hinge` "start" or "end" picks the jamb along the edge. Returns the opening, the leaf (hinge to its open end)
 *  and the quarter swing as SVG path data, with the opening's middle on the edge and the outward normal (for an arrow). */
export function doorShape(room: Pt[], at: Pt, width: number, band: [number, number], hinge: "start" | "end" = "start"): { opening: Pt[]; leaf: [Pt, Pt]; swing: string; middle: Pt; normal: Pt; edge: number } {
  const poly = openRing(room), e = nearestEdge(poly, at);
  const a = poly[e.i], b = poly[(e.i + 1) % poly.length], d = sub(b, a), l = len(d) || 1, u = mul(d, 1 / l), n = outwardNormal(poly, e.i);
  const c = Math.max(width / 2, Math.min(l - width / 2, e.t * l));
  const face = (s: number): Pt => add(add(a, mul(u, s)), mul(n, band[0]));
  const h = face(hinge === "start" ? c - width / 2 : c + width / 2), j = face(hinge === "start" ? c + width / 2 : c - width / 2);
  const tip = add(h, mul(n, -width));
  const cross = (tip[0] - h[0]) * (j[1] - h[1]) - (tip[1] - h[1]) * (j[0] - h[0]);
  const f = (p: Pt) => `${+p[0].toFixed(4)} ${+p[1].toFixed(4)}`;
  return {
    opening: across(poly, e.i, c - width / 2, c + width / 2, band),
    leaf: [h, tip],
    swing: `M${f(tip)}A${+width.toFixed(4)} ${+width.toFixed(4)} 0 0 ${cross > 0 ? 1 : 0} ${f(j)}`,
    middle: add(a, mul(u, c)),
    normal: n,
    edge: e.i,
  };
}

// ---------- the walls at the closest zoom (level 2), the studio's way ----------

/** The walls' build-up at level 3, after the studio (look.ts WALLS_LOOK, walls.ts): a facade is the timber panel from
 *  the room's face, the insulation, the cladding outside (the insulation takes what the facade's thickness leaves). An
 *  apartment boundary is the panel between two fire linings of `fire` each, the
 *  encapsulation that separates two fire compartments: 0.05 + 0.15 + 0.05 = 0.25 m, symmetric, so it reads the same
 *  from either side. An inner wall is one panel. */
export const WALL_BUILDUP_M = { panel: 0.15, cladding: 0.05, fire: 0.05, waveAmp: 0.42 } as const;

/** One layer of a wall: `panel` (the CLT, hatched), `insulation` (white, with its wave), `cladding` (a light band) or
 *  `fire` (a boundary's fire lining, dotted).
 *  `wave` is the insulation's wave as svg path data. */
export type WallLayer = { id: string; kind: WallKind; layer: "panel" | "insulation" | "cladding" | "fire"; rings: Pt[][]; wave?: string };

const f4 = (v: number) => +v.toFixed(4);
const isBoundaryKind = (k: WallKind) => k !== "facade" && k !== "inner"; // party, core, corridor
const buildOf = (k: WallKind) => (isBoundaryKind(k) ? "boundary" : k);

/** The walls of a plan in their layers (PlanWalls detail "buildup"): a facade as panel, insulation and cladding within
 *  its band, every other wall as one panel. Same runs, kinds and options as planWalls. */
export function wallLayers(rooms: Pt[][], opts: WallOpts = {}): WallLayer[] {
  const rb = rectBands(rooms, opts, true);
  if (rb) {
    // the wave follows the insulation as drawn (not stopping short at the corners or where two
    // runs meet): one wave over the union of every insulation band, so it reaches each end and keeps its phase along a
    // whole facade; it rides on the first insulation layer
    const ins = rb.filter((x) => x.layer === "insulation");
    const wave = ins.length ? boxUnion(ins.flatMap((x) => x.rects), []).map((b) => waveInBox(b, Math.min(...ins.map((x) => x.o1 - x.o0)))).join("") : "";
    return rb.map((x) => ({ id: x.id, kind: x.kind, layer: x.layer, rings: x.rects.map(boxRing), wave: x === ins[0] ? wave : undefined }));
  }
  const t = { facade: opts.facade ?? opts.outer ?? WALL_M.facade, boundary: opts.boundary ?? WALL_M.boundary, inner: opts.inner ?? WALL_M.inner };
  const sideOf = (k: WallKind): WallSide => (k === "facade" ? opts.facadeSide ?? opts.outerSide : k === "inner" ? opts.innerSide : opts.boundarySide) ?? "inner";
  const out: WallLayer[] = [];
  for (const r of wallRuns(rooms, opts.probe, opts.step, opts.kindOf)) {
    const [a, b] = wallBand(wallThickness(r.kind, t), sideOf(r.kind));
    let pts = r.points;
    if (r.exterior && !r.closed) {
      const ext = t.inner, n = pts.length;
      const d0 = sub(pts[0], pts[1]), d1 = sub(pts[n - 1], pts[n - 2]);
      pts = [add(pts[0], mul(d0, ext / (len(d0) || 1))), ...pts.slice(1, -1), add(pts[n - 1], mul(d1, ext / (len(d1) || 1)))];
    }
    const ring = (o0: number, o1: number): Pt[][] => { const lo = offsetRun(pts, r.normals, o0, r.closed), hi = offsetRun(pts, r.normals, o1, r.closed); return r.closed ? [lo, hi] : [[...lo, ...hi.reverse()]]; };
    const P = WALL_BUILDUP_M.panel, C = WALL_BUILDUP_M.cladding, F = WALL_BUILDUP_M.fire;
    if (isBoundaryKind(r.kind) && b - a >= 2 * F + 0.05) {
      out.push({ id: r.id, kind: r.kind, layer: "fire", rings: [...ring(a, a + F), ...ring(b - F, b)] });
      out.push({ id: r.id, kind: r.kind, layer: "panel", rings: ring(a + F, b - F) });
      continue;
    }
    if (r.kind !== "facade" || b - a < P + C + 0.02) { out.push({ id: r.id, kind: r.kind, layer: "panel", rings: ring(a, b) }); continue; }
    const i0 = a + P, i1 = b - C, wave = waveOf(r, i0, i1);
    out.push({ id: r.id, kind: r.kind, layer: "cladding", rings: ring(i1, b) });
    out.push({ id: r.id, kind: r.kind, layer: "insulation", rings: ring(i0, i1), wave });
    out.push({ id: r.id, kind: r.kind, layer: "panel", rings: ring(a, i0) });
  }
  return out;
}

/** The cut's outline (the studio's heaviest line): the boundary of the union of the wall shapes, with `openings` (door
 *  and window openings, doorShape / windowShape .opening) cut out, so it runs along the faces and the jambs and never
 *  between two pieces. Exact for walls along the axes; null if a wall is not (draw each shape's outline instead). */
export function wallOutline(shapes: { rings: Pt[][] }[], openings: Pt[][] = []): string | null {
  const all = [...shapes.flatMap((s) => s.rings), ...openings];
  for (const r of all) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; if (Math.abs(a[0] - b[0]) > 1e-6 && Math.abs(a[1] - b[1]) > 1e-6) return null; }
  const q = (v: number) => Math.round(v * 1e5) / 1e5;
  const xs = [...new Set(all.flat().map((p) => q(p[0])))].sort((a, b) => a - b), ys = [...new Set(all.flat().map((p) => q(p[1])))].sort((a, b) => a - b);
  const nx = xs.length - 1, ny = ys.length - 1;
  if (nx < 1 || ny < 1) return "";
  const cell = new Uint8Array(nx * ny);
  // mark the cells inside a set of rings (even-odd), column by column
  const mark = (rings: Pt[][], v: number) => {
    for (let i = 0; i < nx; i++) {
      const xm = (xs[i] + xs[i + 1]) / 2, cut: number[] = [];
      for (const r of rings) for (let k = 0; k < r.length; k++) { const a = r[k], b = r[(k + 1) % r.length]; if ((a[0] - xm) * (b[0] - xm) < 0) cut.push(a[1]); }
      if (cut.length < 2) continue;
      cut.sort((a, b) => a - b);
      for (let c = 0; c + 1 < cut.length; c += 2) for (let j = 0; j < ny; j++) { const ym = (ys[j] + ys[j + 1]) / 2; if (ym > cut[c] && ym < cut[c + 1]) cell[j * nx + i] = v; }
    }
  };
  shapes.forEach((s) => mark(s.rings, 1));
  openings.forEach((o) => mark([o], 0));
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && cell[j * nx + i] === 1;
  let d = "";
  // horizontal edges, merged along x; then vertical ones along y
  for (let j = 0; j <= ny; j++) { let s = -1; for (let i = 0; i <= nx; i++) { const e = i < nx && on(i, j - 1) !== on(i, j); if (e && s < 0) s = i; if (!e && s >= 0) { d += `M${xs[s]} ${ys[j]}H${xs[i]}`; s = -1; } } }
  for (let i = 0; i <= nx; i++) { let s = -1; for (let j = 0; j <= ny; j++) { const e = j < ny && on(i - 1, j) !== on(i, j); if (e && s < 0) s = j; if (!e && s >= 0) { d += `M${xs[i]} ${ys[s]}V${ys[j]}`; s = -1; } } }
  return d;
}

// ---------- the core's plan, the studio's (its stair and lift types, apartment-mix corePlan.ts) ----------

/** The core types of the studio: "stair-wrap" (Type 1, an L-stair round one lift, 5.00 x 6.25 m) and "twin-lift"
 *  (Type 2, flat: a lift, a hall and a straight two-flight stair, 5.625 x 3.125 m). */
export type CoreType = "stair-wrap" | "twin-lift";
/** One drawn element of a core's plan in world metres: `shaft` the lift's shaft (heavier), `line` the cab, runs,
 *  treads, landings and lobby lines, `cross` the cab's diagonals, `door` the lift's and the hall's door (cut in the
 *  canvas colour), `walk` the walking line and its arrow, `start` its first point. */
export type CoreElement = { kind: "shaft" | "line" | "cross" | "door" | "walk" | "start"; points: Pt[]; closed?: boolean };

/** The plan of a rectangular core (x, y, w, h in metres): its stair and lift as the studio draws them. `entry` is the
 *  side the corridor is on (the stair hall's entry edge), `type` the studio's core type, by default the one that fits
 *  its proportions. Only the stair is 1.20 m wide (less in a small core); the rest scales with the core. */
export function corePlan(x: number, y: number, w: number, h: number, entry: "top" | "bottom" | "left" | "right" = "bottom", type?: CoreType): CoreElement[] {
  // the local frame: u along the entry edge, v from the entry edge into the core
  const W = entry === "top" || entry === "bottom" ? w : h, D = entry === "top" || entry === "bottom" ? h : w;
  const P = (u: number, v: number): Pt => entry === "top" ? [x + u, y + v] : entry === "bottom" ? [x + w - u, y + h - v] : entry === "left" ? [x + v, y + h - u] : [x + w - v, y + u];
  const ty: CoreType = type ?? (W >= 4.5 && D < 0.75 * W ? "twin-lift" : "stair-wrap");
  type R = { u0: number; v0: number; u1: number; v1: number };
  const out: CoreElement[] = [];
  const rect = (kind: CoreElement["kind"], r: R) => out.push({ kind, closed: true, points: [P(r.u0, r.v0), P(r.u1, r.v0), P(r.u1, r.v1), P(r.u0, r.v1)] });
  const seg = (kind: CoreElement["kind"], a: [number, number], b: [number, number]) => out.push({ kind, points: [P(...a), P(...b)] });
  const lift = (sh: R, door: "v-" | "u+") => {
    const t = Math.min(0.2, (sh.u1 - sh.u0) / 6, (sh.v1 - sh.v0) / 6), cab = { u0: sh.u0 + t, v0: sh.v0 + t, u1: sh.u1 - t, v1: sh.v1 - t };
    rect("shaft", sh); rect("line", cab);
    seg("cross", [cab.u0, cab.v0], [cab.u1, cab.v1]); seg("cross", [cab.u1, cab.v0], [cab.u0, cab.v1]);
    if (door === "v-") { const dw = Math.min(0.9, (cab.u1 - cab.u0) * 0.6), m = (sh.u0 + sh.u1) / 2; seg("door", [m - dw / 2, sh.v0], [m + dw / 2, sh.v0]); }
    else { const dw = Math.min(0.9, (cab.v1 - cab.v0) * 0.6), m = (sh.v0 + sh.v1) / 2; seg("door", [sh.u1, m - dw / 2], [sh.u1, m + dw / 2]); }
  };
  const treads = (r: R, along: "u" | "v", n: number) => { for (let i = 1; i < n; i++) along === "v" ? seg("line", [r.u0, r.v0 + ((r.v1 - r.v0) * i) / n], [r.u1, r.v0 + ((r.v1 - r.v0) * i) / n]) : seg("line", [r.u0 + ((r.u1 - r.u0) * i) / n, r.v0], [r.u0 + ((r.u1 - r.u0) * i) / n, r.v1]); };
  const walk = (pts: [number, number][]) => {
    const e = pts[pts.length - 1], p = pts[pts.length - 2], l = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1, du = (e[0] - p[0]) / l, dv = (e[1] - p[1]) / l;
    const L = 0.3, H = 0.13, base: [number, number] = [e[0] - du * L, e[1] - dv * L];
    out.push({ kind: "start", points: [P(...pts[0])] });
    out.push({ kind: "walk", points: pts.map((q) => P(...q)) });
    out.push({ kind: "walk", points: [P(base[0] - dv * H, base[1] + du * H), P(...e), P(base[0] + dv * H, base[1] - du * H)] });
  };
  if (ty === "twin-lift") {
    const s = Math.min(1.2, D / 2.2), shW = Math.min(2, W / 3), shD = Math.min(2.1, D * 0.7), hallW = Math.min(1.5, W * 0.22), landW = Math.max(0.9, 0.16 * W);
    lift({ u0: 0, v0: (D - shD) / 2, u1: shW, v1: (D + shD) / 2 }, "u+");
    const su0 = shW + hallW, su1 = W - landW, eye = Math.min(0.3, Math.max(0.15, D - 2 * s - 0.3)), m = Math.max(0, (D - 2 * s - eye) / 2);
    const fa = { u0: su0, v0: m, u1: su1, v1: m + s }, fb = { u0: su0, v0: m + s + eye, u1: su1, v1: m + 2 * s + eye }, n = Math.max(3, Math.round((su1 - su0) / 0.28)), dw = Math.min(1.2, hallW * 0.8);
    seg("line", [su0, 0], [su0, D]); seg("door", [shW + hallW / 2 - dw / 2, 0], [shW + hallW / 2 + dw / 2, 0]);
    rect("line", fa); rect("line", fb); treads(fa, "u", n); treads(fb, "u", n); rect("line", { u0: su1, v0: 0, u1: W, v1: D });
    walk([[su0 + 0.15, (fa.v0 + fa.v1) / 2], [su1 + landW / 2, (fa.v0 + fa.v1) / 2], [su1 + landW / 2, (fb.v0 + fb.v1) / 2], [su0 + 0.15, (fb.v0 + fb.v1) / 2]]);
    return out;
  }
  // stair-wrap: a lobby strip on the entry side, an L-stair round the lift, a service room beside the shaft
  const s = Math.min(1.2, W / 2.5, D / 2.5), shW = 0.4 * W, shD = 0.45 * D, top = D - s - shD, lobby = Math.max(top, 0);
  const run1 = { u0: 0, v0: top, u1: s, v1: D - s }, run2 = { u0: s, v0: D - s, u1: s + shW, v1: D };
  seg("line", [0, lobby], [W, lobby]);
  lift({ u0: s, v0: top, u1: s + shW, v1: top + shD }, "v-");
  rect("line", { u0: s + shW, v0: top, u1: W, v1: D - s });
  rect("line", run1); rect("line", run2);
  treads(run1, "v", Math.max(3, Math.round(shD / 0.28))); treads(run2, "u", Math.max(3, Math.round(shW / 0.28)));
  seg("line", [run1.u0, run1.v1], [run1.u1, run1.v1]); seg("line", [run2.u0, run2.v0], [run2.u0, run2.v1]); seg("line", [run2.u1, run2.v0], [run2.u1, D]); seg("line", [run1.u0, run1.v0], [run1.u1, run1.v0]);
  walk([[(run1.u0 + run1.u1) / 2, run1.v0 + 0.15], [(run1.u0 + run1.u1) / 2, (run2.v0 + run2.v1) / 2], [run2.u1 - 0.15, (run2.v0 + run2.v1) / 2]]);
  return out;
}

/** The landings of a core's stair, the same frame as corePlan: the floor landing at the entry (the lobby strip or the
 *  hall, `floor` true: at the storey's level) and the turn landing between the flights (at the height the walking line
 *  has reached there). Each as a closed rectangle in world metres and the point the walking line passes on it. */
export function coreLandings(x: number, y: number, w: number, h: number, entry: "top" | "bottom" | "left" | "right" = "bottom", type?: CoreType): { points: Pt[]; at: Pt; floor: boolean }[] {
  const W = entry === "top" || entry === "bottom" ? w : h, D = entry === "top" || entry === "bottom" ? h : w;
  const P = (u: number, v: number): Pt => entry === "top" ? [x + u, y + v] : entry === "bottom" ? [x + w - u, y + h - v] : entry === "left" ? [x + v, y + h - u] : [x + w - v, y + u];
  const ty: CoreType = type ?? (W >= 4.5 && D < 0.75 * W ? "twin-lift" : "stair-wrap");
  const rect = (u0: number, v0: number, u1: number, v1: number, floor: boolean) => ({ points: [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], at: P((u0 + u1) / 2, (v0 + v1) / 2), floor });
  if (ty === "twin-lift") {
    const shW = Math.min(2, W / 3), hallW = Math.min(1.5, W * 0.22), landW = Math.max(0.9, 0.16 * W), su1 = W - landW;
    return [rect(shW, 0, shW + hallW, D, true), rect(su1, 0, W, D, false)];
  }
  const s = Math.min(1.2, W / 2.5, D / 2.5), shD = 0.45 * D, top = D - s - shD, lobby = Math.max(top, 0);
  const out = [rect(0, D - s, s, D, false)];
  if (lobby > 1e-6) out.unshift(rect(0, 0, W, lobby, true));
  return out;
}

/** Whether a point (a door's position) lies on an open side of the plan (within `tol` metres): the studio draws no door
 *  where two rooms meet without a wall, so skip it. */
export function onOpenSide(rooms: Pt[][], p: Pt, tol = 0.1): boolean {
  return openSides(rooms).some(([a, b]) => {
    const d = sub(b, a), l2 = d[0] * d[0] + d[1] * d[1] || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2));
    return len(sub(p, lerp(a, b, t))) <= tol;
  });
}

/** The insulation's wave in one rectangle of the band (along its long side, on its middle line), the period the
 *  insulation's thickness `ti`, the amplitude WALL_BUILDUP_M.waveAmp of it; it starts and ends on the middle line. */
function waveInBox(b: Box, ti: number): string {
  const w = b[2] - b[0], h = b[3] - b[1], along = w >= h, L = along ? w : h;
  if (L < 1e-6 || ti < 1e-6) return "";
  const amp = WALL_BUILDUP_M.waveAmp * Math.min(ti, along ? h : w), n = Math.max(1, Math.round(L / (ti / 2))), st = L / n;
  const at = (q: number, o: number): Pt => (along ? [b[0] + q, (b[1] + b[3]) / 2 + o] : [(b[0] + b[2]) / 2 + o, b[1] + q]);
  const s0 = at(0, 0), c = at(st / 2, 2 * amp), e = at(st, 0);
  let d = `M${f4(s0[0])} ${f4(s0[1])}Q${f4(c[0])} ${f4(c[1])} ${f4(e[0])} ${f4(e[1])}`;
  for (let j = 2; j <= n; j++) { const e2 = at(j * st, 0); d += `T${f4(e2[0])} ${f4(e2[1])}`; }
  return d;
}

/** The insulation's wave along a run (between offsets i0 and i1 from its face): along each straight piece of the run's
 *  own face, the period the insulation's thickness, the amplitude WALL_BUILDUP_M.waveAmp of it. */
function waveOf(r: WallRun, i0: number, i1: number): string {
  const ti = i1 - i0, amp = WALL_BUILDUP_M.waveAmp * ti;
  let wave = "";
  const segs = r.closed ? r.points.length : r.points.length - 1;
  for (let k = 0; k < segs; k++) {
    const p0 = r.points[k], p1 = r.points[(k + 1) % r.points.length], nrm = r.normals[k], d = sub(p1, p0), L = len(d);
    if (L < ti) continue;
    const u = mul(d, 1 / L), n = Math.max(1, Math.round(L / (ti / 2))), h = L / n, c = (i0 + i1) / 2;
    const at = (q: number, o: number): Pt => add(add(p0, mul(u, q)), mul(nrm, c + o));
    const q = at(h / 2, 2 * amp), e = at(h, 0), s0 = at(0, 0);
    wave += `M${f4(s0[0])} ${f4(s0[1])}Q${f4(q[0])} ${f4(q[1])} ${f4(e[0])} ${f4(e[1])}`;
    for (let j = 2; j <= n; j++) { const e2 = at(j * h, 0); wave += `T${f4(e2[0])} ${f4(e2[1])}`; }
  }
  return wave;
}

// ---------- walls of a plan along the axes, exactly (Furnisher's report, 2026-12-11: notches, steps and stubs) ----------

type Box = [number, number, number, number]; // x0, y0, x1, y1
const boxRing = (b: Box): Pt[] => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
/** the axis box of the points p + d1 * s + d2 * u, s in [s0, s1], u in [u0, u1] */
function sweep(p: Pt, d1: Pt, s0: number, s1: number, d2: Pt, u0: number, u1: number): Box {
  const q = [add(add(p, mul(d1, s0)), mul(d2, u0)), add(add(p, mul(d1, s1)), mul(d2, u0)), add(add(p, mul(d1, s0)), mul(d2, u1)), add(add(p, mul(d1, s1)), mul(d2, u1))];
  return [Math.min(...q.map((v) => v[0])), Math.min(...q.map((v) => v[1])), Math.max(...q.map((v) => v[0])), Math.max(...q.map((v) => v[1]))];
}
/** the union of boxes minus the polygons `cut`, as non-overlapping rectangles (on the grid of their own coordinates) */
function boxUnion(boxes: Box[], cut: Pt[][]): Box[] {
  const ok = boxes.filter((b) => b[2] - b[0] > 1e-9 && b[3] - b[1] > 1e-9);
  if (!ok.length) return [];
  const q = (v: number) => Math.round(v * 1e6) / 1e6;
  const bx0 = Math.min(...ok.map((b) => b[0])), bx1 = Math.max(...ok.map((b) => b[2])), by0 = Math.min(...ok.map((b) => b[1])), by1 = Math.max(...ok.map((b) => b[3]));
  const xs = new Set<number>(), ys = new Set<number>();
  ok.forEach((b) => { xs.add(q(b[0])); xs.add(q(b[2])); ys.add(q(b[1])); ys.add(q(b[3])); });
  const near = cut.filter((c) => c.some((v) => v[0] >= bx0 - 1e-9 && v[0] <= bx1 + 1e-9) && c.some((v) => v[1] >= by0 - 1e-9 && v[1] <= by1 + 1e-9));
  near.forEach((c) => c.forEach((v) => { if (v[0] > bx0 && v[0] < bx1) xs.add(q(v[0])); if (v[1] > by0 && v[1] < by1) ys.add(q(v[1])); }));
  const X = [...xs].sort((a, b) => a - b), Y = [...ys].sort((a, b) => a - b);
  const out: Box[] = [];
  let open: { y0: number; y1: number; x0: number }[] = [];
  for (let i = 0; i + 1 < X.length; i++) {
    const xm = (X[i] + X[i + 1]) / 2, iv: [number, number][] = [];
    for (let j = 0; j + 1 < Y.length; j++) {
      const ym = (Y[j] + Y[j + 1]) / 2, c: Pt = [xm, ym];
      const on = ok.some((b) => xm > b[0] && xm < b[2] && ym > b[1] && ym < b[3]) && !near.some((p) => pointInPolygon(c, p));
      if (!on) continue;
      const last = iv[iv.length - 1];
      if (last && Math.abs(last[1] - Y[j]) < 1e-9) last[1] = Y[j + 1]; else iv.push([Y[j], Y[j + 1]]);
    }
    const next: typeof open = [];
    for (const [y0, y1] of iv) {
      const k = open.findIndex((o) => Math.abs(o.y0 - y0) < 1e-9 && Math.abs(o.y1 - y1) < 1e-9);
      if (k >= 0) { next.push(open[k]); open.splice(k, 1); } else next.push({ y0, y1, x0: X[i] });
    }
    open.forEach((o) => out.push([o.x0, o.y0, X[i], o.y1]));
    open = next;
  }
  open.forEach((o) => out.push([o.x0, o.y0, X[X.length - 1], o.y1]));
  return out;
}

type BandPiece = { id: string; kind: WallKind; exterior: boolean; room: number; layer: "panel" | "insulation" | "cladding" | "fire"; o0: number; o1: number; rects: Box[] };
/** The walls of a plan whose rooms run along the axes, as rectangles per run (and per layer when `layered`: a
 *  facade as panel, insulation and cladding). Null when a room has an edge off the axes. */
function rectBands(roomsIn: Pt[][], opts: WallOpts, layered: boolean): BandPiece[] | null {
  const rooms = roomsIn.map(openRing);
  for (const r of rooms) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; if (Math.abs(a[0] - b[0]) > 1e-9 && Math.abs(a[1] - b[1]) > 1e-9) return null; }
  const t = { facade: opts.facade ?? opts.outer ?? WALL_M.facade, boundary: opts.boundary ?? WALL_M.boundary, inner: opts.inner ?? WALL_M.inner };
  const sideOf = (k: WallKind): WallSide => (k === "facade" ? opts.facadeSide ?? opts.outerSide : k === "inner" ? opts.innerSide : opts.boundarySide) ?? "inner";
  const runs = wallRuns(rooms, opts.probe, opts.step, opts.kindOf);
  const P = WALL_BUILDUP_M.panel, C = WALL_BUILDUP_M.cladding, F = WALL_BUILDUP_M.fire;
  type L = { layer: BandPiece["layer"]; o0: number; o1: number };
  const bandOf = (r: WallRun): [number, number] => wallBand(wallThickness(r.kind, t), sideOf(r.kind));
  const layersOf = (r: WallRun): L[] => {
    const [a, b] = bandOf(r);
    if (layered && isBoundaryKind(r.kind) && b - a >= 2 * F + 0.05) return [{ layer: "fire", o0: a, o1: a + F }, { layer: "panel", o0: a + F, o1: b - F }, { layer: "fire", o0: b - F, o1: b }];
    if (!layered || r.kind !== "facade" || b - a < P + C + 0.02) return [{ layer: "panel", o0: a, o1: b }];
    return [{ layer: "panel", o0: a, o1: a + P }, { layer: "insulation", o0: a + P, o1: b - C }, { layer: "cladding", o0: b - C, o1: b }];
  };
  const isLayered = (r: WallRun) => layersOf(r).length > 1;
  // each run's pieces (segments), and per room vertex the segment that ends there and the one that starts there
  const key = (ri: number, v: Pt) => `${ri}|${v[0].toFixed(6)}|${v[1].toFixed(6)}`;
  const ends = new Map<string, { run: WallRun; n: Pt; d: Pt }>(), starts = new Map<string, { run: WallRun; n: Pt; d: Pt }>();
  for (const r of runs) {
    const segs = r.closed ? r.points.length : r.points.length - 1;
    for (let k = 0; k < segs; k++) {
      const a = r.points[k], b = r.points[(k + 1) % r.points.length], d = sub(b, a), l = len(d) || 1;
      starts.set(key(r.room, a), { run: r, n: r.normals[k], d: mul(d, 1 / l) });
      ends.set(key(r.room, b), { run: r, n: r.normals[k], d: mul(d, 1 / l) });
    }
  }
  const boxes = new Map<string, Box[]>(); // run id + layer
  const put = (r: WallRun, layer: string, b: Box) => { const k = r.id + "#" + layer; boxes.set(k, [...(boxes.get(k) ?? []), b]); };
  for (const r of runs) {
    const segs = r.closed ? r.points.length : r.points.length - 1;
    for (let k = 0; k < segs; k++) {
      const a = r.points[k], b = r.points[(k + 1) % r.points.length], n = r.normals[k], d = sub(b, a);
      for (const L of layersOf(r)) put(r, L.layer, sweep(a, d, 0, 1, n, L.o0, L.o1));
    }
  }
  // the convex corners of each room: the rectangle the two walls' bands span, per layer. Two walls of the same build-up
  // wrap the corner layer by layer; a facade runs through the corner past any other wall; a layered boundary runs
  // through past an inner wall (its fire lining unbroken); a wall of one panel meeting a facade fills only the facade's
  // panel depth; a boundary meeting a facade and an inner wall meeting a layered boundary stop at its face.
  rooms.forEach((poly, ri) => poly.forEach((v) => {
    const A = ends.get(key(ri, v)), B = starts.get(key(ri, v));
    if (!A || !B) return; // an open side on one of them: nothing to fill
    if (B.d[0] * A.n[0] + B.d[1] * A.n[1] > -1e-9) return; // not convex
    const corner = (X: typeof A, Y: typeof A) => {
      const [ya0, ya1] = bandOf(Y.run), yl = isLayered(Y.run), xl = isLayered(X.run), xk = buildOf(X.run.kind), yk = buildOf(Y.run.kind);
      if (yl && ((yk === "facade" && xk === "boundary" && xl) || (yk === "boundary" && xk === "inner"))) return; // Y runs through
      for (const L of layersOf(X.run)) {
        let u0 = ya0, u1 = ya1;
        if (xl && yl && xk === yk) { u1 = ya0 + (L.o1 - bandOf(X.run)[0]); } // the same build-up: the layer's own depth
        else if (!xl && yl && yk === "facade") { u1 = ya0 + P; } // one panel meeting a facade: its panel only
        put(X.run, L.layer, sweep(v, X.n, L.o0, L.o1, Y.n, u0, u1));
      }
    };
    corner(A, B); corner(B, A);
  }));
  const out: BandPiece[] = [];
  for (const r of runs) for (const L of layersOf(r)) {
    const bx = boxes.get(r.id + "#" + L.layer) ?? [];
    const cut = r.kind === "inner" ? rooms.filter((_, j) => j !== r.room) : []; // an inner wall never reaches into another room
    out.push({ id: r.id, kind: r.kind, exterior: r.exterior, room: r.room, layer: L.layer, o0: L.o0, o1: L.o1, rects: boxUnion(bx, cut) });
  }
  return out;
}

// ---------- level 3, the detail, from the studio's closest zoom ----------

/** The line weights of level 3 in screen px at `ppm` px a metre, the studio's (walls.ts planWeights, DIN 1356): `cut` the
 *  outline of the cut walls, `div` the lines between layers, frames, glass, grid ticks, door swings, `light` the CLT hatch,
 *  the insulation's wave and what is seen below the cut. 1.8, 0.55, 0.43 px at 66 px a metre; 2.6, 0.8, 0.6 at 200. */
export function planWeights(ppm: number): { cut: number; div: number; light: number } {
  return { cut: 1.4 + 0.006 * ppm, div: 0.42 + 0.0019 * ppm, light: 0.35 + 0.00125 * ppm };
}

/** How a window sits in the facade at level 3, in metres (the studio's WINDOW_M): the frame fixed on the panel's outer
 *  face, `frame` deep into the insulation and `face` wide at each jamb; the insulation and the cladding lap `lap` over the
 *  frame's edge; the inside sill board `sillIn` into the room, the outside sill `sillOut` past the cladding. */
export const PLAN_WINDOW_M = { frame: 0.09, face: 0.07, lap: 0.02, sillIn: 0.025, sillOut: 0.03 } as const;

/** A window at level 3 as an architect's plan cut at about 1.1 m through it (the studio's windowParts): `opening` the
 *  wall cut away (give it to PlanWalls `openings` so the cut's outline turns at the jambs), `paper` the opening seen from
 *  above (inside sill edge to outside sill edge, in the canvas colour), `frames` the frame cut at each jamb, `glass` along
 *  the frame's middle, `seen` below the cut (the frame's bottom member, the sill board's and the sill's edges and ends).
 *  `band` is the facade's (wallBand), `panel` the timber panel from the room's face. */
export function windowDetail(room: Pt[], centre: Pt, width: number, band: [number, number], panel: number = WALL_BUILDUP_M.panel): { opening: Pt[]; paper: Pt[]; frames: Pt[][]; glass: [Pt, Pt]; seen: [Pt, Pt][]; edge: number } {
  const poly = openRing(room), e = nearestEdge(poly, centre);
  const a = poly[e.i], b = poly[(e.i + 1) % poly.length], l = len(sub(b, a)) || 1, u = mul(sub(b, a), 1 / l), n = outwardNormal(poly, e.i);
  const c = e.t * l, s0 = Math.max(0, c - width / 2), s1 = Math.min(l, c + width / 2);
  const P = (s: number, o: number): Pt => add(add(a, mul(u, s)), mul(n, o));
  const S = (t0: number, t1: number, o: number): [Pt, Pt] => [P(t0, o), P(t1, o)];
  const X = (s: number, o0: number, o1: number): [Pt, Pt] => [P(s, o0), P(s, o1)];
  const M = PLAN_WINDOW_M, face0 = band[0], outer = band[1], pOut = face0 + panel;
  const f = Math.min(pOut + M.frame, outer), lap = f < outer - 1e-9 && s1 - s0 > 2 * (M.face + M.lap) ? M.lap : 0;
  const fw = Math.min(M.face, (s1 - s0) / 3), inS = face0 - M.sillIn, outS = outer + M.sillOut, mid = (pOut + f) / 2;
  const open = (o0: number, o1: number): Pt[] => [P(s0, o0), P(s1, o0), P(s1, f), P(s1 - lap, f), P(s1 - lap, o1), P(s0 + lap, o1), P(s0 + lap, f), P(s0, f)];
  const rect = (t0: number, t1: number): Pt[] => [P(t0, pOut), P(t1, pOut), P(t1, f), P(t0, f)];
  return {
    opening: open(face0, outer),
    paper: open(inS, outS),
    frames: [rect(s0, s0 + fw), rect(s1 - fw, s1)],
    glass: S(s0 + fw, s1 - fw, mid),
    seen: [S(s0 + fw, s1 - fw, pOut), S(s0 + fw, s1 - fw, f), S(s0, s1, inS), X(s0, face0, inS), X(s1, face0, inS), S(s0 + lap, s1 - lap, outS), X(s0 + lap, outer, outS), X(s1 - lap, outer, outS)],
    edge: e.i,
  };
}

/** The grid ticks of level 3 (the studio's, R133 rule 8): at every point of the 0.625 m grid along a room's walled edge,
 *  a short line across the wall's room face, `TICK` into the room and as far into the panel; none on an open side, in or
 *  within 2 cm of an opening (pass the doors' and windows' `opening`s), or on an edge off the axes. `origin` is where the
 *  grid's lines cross (the canvas's grid). */
export const PLAN_TICK_M = 0.045;
export function gridTicks(roomsIn: Pt[][], openings: Pt[][] = [], origin: Pt = [0, 0], grid: number = GRID_M): [Pt, Pt][] {
  const rooms = roomsIn.map(openRing), out: [Pt, Pt][] = [], T = PLAN_TICK_M, open = openSides(roomsIn);
  const onOpen = (p: Pt) => open.some(([a, b]) => { const d = sub(b, a), l2 = d[0] * d[0] + d[1] * d[1] || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2)); return len(sub(p, lerp(a, b, t))) <= 0.05; });
  rooms.forEach((poly) => poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length], d = sub(b, a), l = len(d);
    const axis = Math.abs(d[1]) < 1e-9 ? 0 : Math.abs(d[0]) < 1e-9 ? 1 : -1;
    if (axis < 0 || l < 1e-6) return;
    const ax = axis as 0 | 1;
    const u = mul(d, 1 / l), n = outwardNormal(poly, i), o = origin[ax], lo = Math.min(a[ax], b[ax]), hi = Math.max(a[ax], b[ax]);
    for (let g = Math.ceil((lo - o) / grid - 1e-6) * grid + o; g < hi - 1e-6; g += grid) {
      if (g <= lo + 1e-6) continue;
      const s = (g - a[ax]) / (u[ax] || 1), at = (t: number, off: number): Pt => add(add(a, mul(u, t)), mul(n, off));
      if (onOpen(at(s, 0))) continue;
      if (openings.some((op) => [-0.02, 0, 0.02].some((ds) => pointInPolygon(at(s + ds, 0.01), op) || pointInPolygon(at(s + ds, -0.01), op)))) continue;
      out.push([at(s, T), at(s, -T)]);
    }
  }));
  return out;
}
