// The walls as their centre lines: the centre lines are selected and adjusted, not their drawn representation; they have
// control points that can be added and removed, and each line has a context menu with its settings. The plan stays a set of rooms (the engine furnishes rooms); the network is read from them
// and every edit on it is written back into the rooms' polygons.
// A room's centre polygon is its face moved out to its walls' centre line: half a panel (the archive's grid line), or 0 on
// an open side (two rooms touching with no wall). Nodes are the corners of those polygons, merged where rooms meet;
// segments are the pieces between nodes, one per stretch of wall, shared by the rooms on both sides. Plan frame (y up).
import type { Pt } from "./engine/types";
import type { Plan, Room } from "./model";
import { outward, r4, toSeg } from "./model";

const EPS = 0.02;          // points closer than 2 cm are one
const near = (a: Pt, b: Pt, e = EPS) => Math.hypot(a[0] - b[0], a[1] - b[1]) < e;

export interface Node { at: Pt; refs: { room: string; i: number }[] }
/** A segment: from node a to node b; `refs` the room edges it lies on (room, edge index, and the stretch t0..t1 of that
 *  edge it covers, 0 at the edge's first point). `n` its normal (towards the first room's outside). */
export interface Seg { id: string; a: number; b: number; refs: { room: string; edge: number; t0: number; t1: number }[]; n: Pt }
export interface Net { nodes: Node[]; segs: Seg[]; centre: Record<string, Pt[]>; offs: Record<string, number[]> }

/** Edge i of room r touches another room's face (an open side): it gets no wall, its centre line is the face. */
function openEdge(plan: Plan, r: Room, i: number): boolean {
  const a = r.polygon[i], b = r.polygon[(i + 1) % r.polygon.length], m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return plan.rooms.some((o) => o.id !== r.id && o.polygon.some((p, j) => toSeg(m, p, o.polygon[(j + 1) % o.polygon.length]).d < 0.01));
}

/** The room's face moved out by `off[i]` along each edge's outward normal; corners where the moved lines meet. */
export function offsetPoly(poly: Pt[], off: number[]): Pt[] {
  const n = poly.length;
  return poly.map((v, i) => {
    const j = (i - 1 + n) % n, n0 = outward(poly, j), n1 = outward(poly, i), h0 = off[j], h1 = off[i];
    const det = n0[0] * n1[1] - n0[1] * n1[0];
    if (Math.abs(det) < 1e-6) return [v[0] + n1[0] * h1, v[1] + n1[1] * h1] as Pt;
    // n0·x = n0·v + h0, n1·x = n1·v + h1
    const c0 = n0[0] * v[0] + n0[1] * v[1] + h0, c1 = n1[0] * v[0] + n1[1] * v[1] + h1;
    return [(c0 * n1[1] - c1 * n0[1]) / det, (n0[0] * c1 - n1[0] * c0) / det] as Pt;
  });
}

export function netOf(plan: Plan): Net {
  const half = plan.panel / 2;
  const centre: Record<string, Pt[]> = {}, offs: Record<string, number[]> = {};
  for (const r of plan.rooms) {
    if (r.polygon.length < 3) continue;
    offs[r.id] = r.polygon.map((_, i) => (openEdge(plan, r, i) ? 0 : half));
    centre[r.id] = offsetPoly(r.polygon, offs[r.id]);
  }
  // nodes: every corner of every centre polygon, merged
  const nodes: Node[] = [];
  const nodeAt = (p: Pt) => { let k = nodes.findIndex((x) => near(x.at, p)); if (k < 0) { nodes.push({ at: p, refs: [] }); k = nodes.length - 1; } return k; };
  for (const [id, c] of Object.entries(centre)) c.forEach((p, i) => nodes[nodeAt(p)].refs.push({ room: id, i }));
  // segments: each centre edge cut at the nodes lying on it; pieces on the same two nodes are one segment
  const segs: Seg[] = [];
  for (const [id, c] of Object.entries(centre)) {
    const poly = plan.rooms.find((r) => r.id === id)!.polygon;
    c.forEach((p, i) => {
      const q = c[(i + 1) % c.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < EPS) return;
      const ts = nodes.map((nd, k) => ({ k, s: toSeg(nd.at, p, q) })).filter((x) => x.s.d < EPS).map((x) => ({ k: x.k, t: x.s.t })).sort((u, v) => u.t - v.t);
      for (let m = 0; m + 1 < ts.length; m++) {
        const A = ts[m], B = ts[m + 1]; if (A.k === B.k || (B.t - A.t) * L < EPS) continue;
        const ref = { room: id, edge: i, t0: A.t, t1: B.t };
        const s = segs.find((x) => (x.a === A.k && x.b === B.k) || (x.a === B.k && x.b === A.k));
        if (s) s.refs.push(ref); else segs.push({ id: `${A.k}-${B.k}`, a: A.k, b: B.k, refs: [ref], n: outward(poly, i) });
      }
    });
  }
  return { nodes, segs, centre, offs };
}

// ---- edits: written into the rooms' polygons -------------------------------------------------------------------------
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const add = (a: Pt, d: Pt): Pt => [r4(a[0] + d[0]), r4(a[1] + d[1])];
/** Where a point of the centre line falls on face edge ab, 0 to 1. */
const faceT = (a: Pt, b: Pt, p: Pt) => { const u = [b[0] - a[0], b[1] - a[1]], l2 = u[0] * u[0] + u[1] * u[1] || 1; return Math.max(0, Math.min(1, ((p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]) / l2)); };
const withRooms = (plan: Plan, f: (r: Room) => Room): Plan => ({ ...plan, rooms: plan.rooms.map(f) });
/** Consecutive equal points dropped (a move back to where it started). */
const clean = (p: Pt[]) => p.filter((q, i) => !near(q, p[(i + 1) % p.length], 1e-4));

/** Node k moved by d: every room corner on it moves; a room whose edge runs through it (a T) gets a corner there first
 *  when the move leaves its line. Windows and doors stay. */
export function moveNode(plan: Plan, net: Net, k: number, d: Pt): Plan {
  const nd = net.nodes[k]; if (!nd || (!d[0] && !d[1])) return plan;
  const cornerOf = new Map<string, number[]>();
  for (const r of nd.refs) cornerOf.set(r.room, [...(cornerOf.get(r.room) ?? []), r.i]);
  // the T's: rooms whose centre edge runs through the node
  const tees: { room: string; edge: number; t: number }[] = [];
  for (const s of net.segs) for (const ref of s.refs) {
    if (cornerOf.has(ref.room)) continue;
    const c = net.centre[ref.room], p = c[ref.edge], q = c[(ref.edge + 1) % c.length], f = toSeg(nd.at, p, q);
    if (f.d < EPS && f.t > 1e-3 && f.t < 1 - 1e-3 && !tees.some((x) => x.room === ref.room)) {
      const u = [q[0] - p[0], q[1] - p[1]], L = Math.hypot(u[0], u[1]) || 1, across = Math.abs((d[0] * -u[1] + d[1] * u[0]) / L);
      if (across > 1e-4) tees.push({ room: ref.room, edge: ref.edge, t: f.t });
    }
  }
  return withRooms(plan, (r) => {
    const cs = cornerOf.get(r.id), tee = tees.find((x) => x.room === r.id);
    if (cs) return { ...r, polygon: clean(r.polygon.map((p, i) => (cs.includes(i) ? add(p, d) : p))), area: undefined };
    if (tee) { const a = r.polygon[tee.edge], b = r.polygon[(tee.edge + 1) % r.polygon.length], v = add(lerp(a, b, tee.t), d); const poly = [...r.polygon]; poly.splice(tee.edge + 1, 0, v); return { ...r, polygon: poly, area: undefined }; }
    return r;
  });
}

/** Segment s moved by `dist` along its normal: in every room on it, the stretch of edge it covers moves; where the stretch
 *  ends inside an edge, the edge gets two corners there (a step), so the rest of that wall stays. Doors and windows on the
 *  stretch move with it. */
export function moveSeg(plan: Plan, net: Net, s: Seg, dist: number): Plan {
  if (!dist) return plan;
  const dv: Pt = [s.n[0] * dist, s.n[1] * dist];
  const moved: [Pt, Pt][] = [];
  const rooms = plan.rooms.map((r) => {
    const refs = s.refs.filter((x) => x.room === r.id); if (!refs.length) return r;
    let poly = [...r.polygon];
    // highest edge first, so the indices of the others stay
    for (const ref of [...refs].sort((u, v) => v.edge - u.edge)) {
      const a = poly[ref.edge], b = poly[(ref.edge + 1) % poly.length];
      const ta = faceT(a, b, net.nodes[s.a].at), tb = faceT(a, b, net.nodes[s.b].at), t0 = Math.min(ta, tb), t1 = Math.max(ta, tb);
      const p0 = lerp(a, b, t0), p1 = lerp(a, b, t1);
      moved.push([p0, p1]);
      const startIn = t0 > 1e-3, endIn = t1 < 1 - 1e-3;
      const mid: Pt[] = [...(startIn ? [p0, add(p0, dv)] : []), ...(endIn ? [add(p1, dv), p1] : [])];
      const next = [...poly];
      next.splice(ref.edge + 1, 0, ...mid);
      // the edge's own end points move when the stretch reaches them
      if (!startIn) next[ref.edge] = add(next[ref.edge], dv);
      if (!endIn) { const j = (ref.edge + 1 + mid.length) % next.length; next[j] = add(next[j], dv); }
      poly = next.map((p) => [r4(p[0]), r4(p[1])] as Pt);
    }
    const onMoved = (w: Pt) => moved.some(([a, b]) => toSeg(w, a, b).d < 0.02);
    return { ...r, polygon: clean(poly), windows: r.windows.map((w) => (onMoved(w) ? add(w, dv) : w)), area: undefined };
  });
  const onMoved = (p: Pt) => moved.some(([a, b]) => toSeg(p, a, b).d < plan.panel / 2 + 0.03);
  return { ...plan, rooms, doors: plan.doors.map((p) => (onMoved(p) ? add(p, dv) : p)) };
}

/** A control point at q (on segment s): each room on it gets a corner there. */
export function addPoint(plan: Plan, net: Net, s: Seg, q: Pt): Plan {
  const A = net.nodes[s.a].at, B = net.nodes[s.b].at, t = toSeg(q, A, B).t;
  if (t < 0.02 || t > 0.98) return plan;
  return withRooms(plan, (r) => {
    const refs = s.refs.filter((x) => x.room === r.id).sort((u, v) => v.edge - u.edge); if (!refs.length) return r;
    let poly = [...r.polygon];
    for (const ref of refs) {
      const a = poly[ref.edge], b = poly[(ref.edge + 1) % poly.length], v = lerp(a, b, faceT(a, b, lerp(A, B, t)));
      poly = [...poly.slice(0, ref.edge + 1), [r4(v[0]), r4(v[1])] as Pt, ...poly.slice(ref.edge + 1)];
    }
    return { ...r, polygon: poly, area: undefined };
  });
}

/** Control point k taken out: the rooms with a corner there lose it (a room keeps three). */
export function removePoint(plan: Plan, net: Net, k: number): Plan | null {
  const nd = net.nodes[k]; if (!nd) return null;
  if (nd.refs.some((ref) => (plan.rooms.find((r) => r.id === ref.room)?.polygon.length ?? 0) <= 3)) return null;
  return withRooms(plan, (r) => { const is = nd.refs.filter((x) => x.room === r.id).map((x) => x.i); return is.length ? { ...r, polygon: r.polygon.filter((_, i) => !is.includes(i)), area: undefined } : r; });
}

/** Corners on a straight line (control points added on a wall) are left out of what the engine gets. */
export function dropCollinear(p: Pt[]): Pt[] {
  if (p.length <= 3) return p;
  const keep = p.filter((v, i) => {
    const a = p[(i - 1 + p.length) % p.length], b = p[(i + 1) % p.length];
    const cr = (v[0] - a[0]) * (b[1] - a[1]) - (v[1] - a[1]) * (b[0] - a[0]);
    return Math.abs(cr) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1) > 1e-4;
  });
  return keep.length >= 3 ? keep : p;
}
