// The plan the page edits, and the Furnisher request made from it. Coordinates in metres, y up, rooms counter-clockwise
// in the clear room (inside the walls), as the studio sends them (stc furn2: request_of, clear_input).
import type { Answer, Pt, Request, RoomOut } from "./engine/types";
import type { KindRun, WallSide } from "@spatialtimber/ui";
import type { Moves } from "./pieces";
import { dropCollinear } from "./network";

/** A room; `widths` holds a drawn width per window (null: the engine's assumed width for the room type). The width is
 *  for the drawing only: the engine takes a window as its centre point. */
export interface Room { id: string; type: string; polygon: Pt[]; windows: Pt[]; widths?: (number | null)[]; area?: number }
/** `walls` are the archive's outline runs with their kind (cases.json), `wallEdits` the kinds set by hand on the
 *  canvas (they win over the archive's, and may say "inner"); both on the grid line, half a panel outside the rooms. */
export interface Plan { rooms: Room[]; doors: Pt[]; aptType: number | null; panel: number; walls: KindRun[]; wallEdits: KindRun[] }
export interface Backdrop { src: string; w: number; h: number; x: number; y: number; m: number; opacity: number }
/** How the walls are drawn (drawing only, the engine does not see walls): a thickness per kind, and which face of the
 *  wall the room outlines follow (the archive's rooms follow the inner face; a plan traced over an image may not). */
export interface WallSet { facade: number; boundary: number; inner: number; side: WallSide }
export const WALL_SET: WallSet = { facade: 0.35, boundary: 0.25, inner: 0.15, side: "inner" };
/** `moves`: pieces placed by hand (pieces.ts), by room, step and piece. */
export interface Doc { plan: Plan; image: Backdrop | null; walls: WallSet; moves?: Moves }
export interface Case { id: string; type: string; panel_m: number; rooms: { id: string; type: string; furnisher: string | null; area: number; polygon: Pt[]; windows: Pt[]; score?: number }[]; doors: Pt[]; aptType: number; walls?: KindRun[]; score?: number | null; failed?: number }

export const PANEL = 0.15;           // the wall panel of the archive cases (stc plan2 PANEL_M), the gap between two rooms
export const SNAP = 0.05;            // drawing snaps to 5 cm

// ---- room types ---------------------------------------------------------------------------------------------------
/** The room types a plan may hold, with the Furnisher's name for each (null: not furnished). As the studio maps them. */
export const ROOM_TYPES: { type: string; furnisher: string | null }[] = [
  { type: "Living room", furnisher: "Living room" }, { type: "Bedroom", furnisher: "Bedroom" },
  { type: "Children", furnisher: "Children" }, { type: "Kitchen", furnisher: "Kitchen" },
  { type: "Open kitchen", furnisher: "Kitchen" }, { type: "Bathroom", furnisher: "Bathroom" },
  { type: "WC", furnisher: "WC" }, { type: "Studio", furnisher: "Living room" }, { type: "Corridor", furnisher: null },
];
export const furnisherName = (type: string) => ROOM_TYPES.find((t) => t.type === type)?.furnisher ?? null;
export const roomLabel = (type: string) => (type === "Children" ? "Children's room" : type);

/** The pieces' public names (the library's names are working names). */
const PIECE: Record<string, string> = {
  Bed: "Bed", Bed160: "Double bed 1.60 m", Bed295: "Bed, shorter free strip", Wardrobe: "Wardrobe", Sofa: "Sofa",
  Dining: "Dining table", Kitchen: "Kitchen", Kitchen220: "Kitchen 2.20 m", Kitchen230: "L kitchen 2.30 m",
  Bathtube: "Bathtub", Bathtube160: "Bathtub 1.60 m", Shower: "Shower", Toilet: "Toilet", Sinc: "Washbasin",
  Sinc112: "Washbasin, smaller free area", Desk: "Desk",
};
export const pieceName = (n: string) => PIECE[n] ?? n.replace(/([a-z])([A-Z0-9])/g, "$1 $2");

// ---- geometry -----------------------------------------------------------------------------------------------------
export const signedArea = (p: Pt[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return a / 2; };
export const area = (p: Pt[]) => Math.abs(signedArea(p));
export const ccw = (p: Pt[]): Pt[] => (signedArea(p) < 0 ? [...p].reverse() : p);
export const snap = (v: number, s = SNAP) => Math.round(v / s) * s;
export const r4 = (v: number) => Math.round(v * 10000) / 10000;
export function centroid(p: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; const f = x1 * y2 - x2 * y1; a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f; }
  return a ? [cx / (3 * a), cy / (3 * a)] : p[0];
}
export function bounds(pts: Pt[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}
export function inside([x, y]: Pt, p: Pt[]) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; }
  return c;
}
/** Distance from q to segment ab, and the foot point. */
export function toSeg(q: Pt, a: Pt, b: Pt): { d: number; foot: Pt; t: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L));
  const foot: Pt = [a[0] + t * dx, a[1] + t * dy];
  return { d: Math.hypot(q[0] - foot[0], q[1] - foot[1]), foot, t };
}
/** The outward normal of edge i of a counter-clockwise polygon. */
export function outward(p: Pt[], i: number): Pt {
  const a = p[i], b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
}
/** The nearest edge of any room to q within `tol` metres. */
export function nearestEdge(plan: Plan, q: Pt, tol: number, only?: string) {
  let best: { room: string; edge: number; d: number; foot: Pt } | null = null;
  for (const r of plan.rooms) {
    if (only && r.id !== only) continue;
    r.polygon.forEach((a, i) => { const s = toSeg(q, a, r.polygon[(i + 1) % r.polygon.length]); if (s.d <= tol && (!best || s.d < best.d)) best = { room: r.id, edge: i, d: s.d, foot: s.foot }; });
  }
  return best as { room: string; edge: number; d: number; foot: Pt } | null;
}
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) <= e;

/** The edges that move with edge `edge` of room `id`: the edge itself and, across a wall up to `panel + 2 cm` thick,
 *  every parallel edge of another room facing it with some overlap (both faces of one wall move together). */
export function linkedEdges(plan: Plan, id: string, edge: number): { room: string; edge: number }[] {
  const r = plan.rooms.find((x) => x.id === id)!;
  const a = r.polygon[edge], b = r.polygon[(edge + 1) % r.polygon.length], n = outward(r.polygon, edge);
  const out = [{ room: id, edge }];
  const along = (p: Pt) => p[0] * -n[1] + p[1] * n[0], across = (p: Pt) => p[0] * n[0] + p[1] * n[1];
  const lo = Math.min(along(a), along(b)), hi = Math.max(along(a), along(b)), c = across(a);
  for (const o of plan.rooms) {
    if (o.id === id) continue;
    o.polygon.forEach((p, i) => {
      const q = o.polygon[(i + 1) % o.polygon.length], m = outward(o.polygon, i);
      if (!near(m[0], -n[0], 1e-3) || !near(m[1], -n[1], 1e-3)) return;
      const gap = across(p) - c;
      if (gap < -1e-3 || gap > plan.panel + 0.02) return;
      const l2 = Math.min(along(p), along(q)), h2 = Math.max(along(p), along(q));
      if (Math.min(hi, h2) - Math.max(lo, l2) > 0.1) out.push({ room: o.id, edge: i });
    });
  }
  return out;
}

/** Moves the given edges by `d` metres along the first edge's outward normal; doors and windows on a moved edge go
 *  with it. Returns a new plan (rooms that did not move keep their objects, so their request stays the studio's). */
export function moveEdges(plan: Plan, edges: { room: string; edge: number }[], n: Pt, d: number): Plan {
  if (!d) return plan;
  const dv: Pt = [n[0] * d, n[1] * d];
  const segs: [Pt, Pt][] = [];
  const rooms = plan.rooms.map((r) => {
    const mine = edges.filter((e) => e.room === r.id);
    if (!mine.length) return r;
    const poly = r.polygon.map((p) => [...p] as Pt);
    const moved = new Set<number>();
    for (const e of mine) { segs.push([r.polygon[e.edge], r.polygon[(e.edge + 1) % r.polygon.length]]); moved.add(e.edge); moved.add((e.edge + 1) % poly.length); }
    for (const i of moved) poly[i] = [r4(poly[i][0] + dv[0]), r4(poly[i][1] + dv[1])];
    const onMoved = (w: Pt) => segs.some(([a, b]) => toSeg(w, a, b).d < 0.02);
    return { ...r, polygon: poly, windows: r.windows.map((w) => (onMoved(w) ? [r4(w[0] + dv[0]), r4(w[1] + dv[1])] as Pt : w)), area: undefined };
  });
  const doors = plan.doors.map((p) => (segs.some(([a, b]) => toSeg(p, a, b).d < 0.02) ? [r4(p[0] + dv[0]), r4(p[1] + dv[1])] as Pt : p));
  return { ...plan, rooms, doors };
}

/** A corner of a room moved to `v`. */
export function moveVertex(plan: Plan, id: string, i: number, v: Pt): Plan {
  return { ...plan, rooms: plan.rooms.map((r) => (r.id === id ? { ...r, polygon: r.polygon.map((p, j) => (j === i ? v : p)), area: undefined } : r)) };
}
/** A corner added on edge `edge` of a room (after its point `edge`); null if it falls on an existing corner. */
export function addVertex(plan: Plan, id: string, edge: number, v: Pt): Plan | null {
  const r = plan.rooms.find((x) => x.id === id)!;
  if (r.polygon.some((p) => Math.hypot(p[0] - v[0], p[1] - v[1]) < 0.05)) return null;
  const poly = [...r.polygon.slice(0, edge + 1), v, ...r.polygon.slice(edge + 1)];
  return { ...plan, rooms: plan.rooms.map((x) => (x.id === id ? { ...x, polygon: poly, area: undefined } : x)) };
}
/** A corner removed (a room keeps at least three). */
export function removeVertex(plan: Plan, id: string, i: number): Plan | null {
  const r = plan.rooms.find((x) => x.id === id)!;
  if (r.polygon.length <= 3) return null;
  return { ...plan, rooms: plan.rooms.map((x) => (x.id === id ? { ...x, polygon: x.polygon.filter((_, j) => j !== i), area: undefined } : x)) };
}

/** A room moved as a whole, with its windows and the doors on its edges. */
export function moveRoom(plan: Plan, id: string, dv: Pt): Plan {
  const r = plan.rooms.find((x) => x.id === id)!;
  const on = (p: Pt) => r.polygon.some((a, i) => toSeg(p, a, r.polygon[(i + 1) % r.polygon.length]).d < 0.02);
  const sh = (p: Pt): Pt => [r4(p[0] + dv[0]), r4(p[1] + dv[1])];
  return { ...plan, rooms: plan.rooms.map((x) => (x.id === id ? { ...x, polygon: x.polygon.map(sh), windows: x.windows.map(sh) } : x)), doors: plan.doors.map((p) => (on(p) ? sh(p) : p)) };
}

/** A door at the point nearest q on a room edge, and its twin on the facing edge across the wall when there is one. */
export function addDoor(plan: Plan, q: Pt): Plan | null {
  const e = nearestEdge(plan, q, 0.4);
  if (!e) return null;
  const r = plan.rooms.find((x) => x.id === e.room)!;
  const n = outward(r.polygon, e.edge);
  const pts: Pt[] = [[r4(e.foot[0]), r4(e.foot[1])]];
  const across: Pt = [e.foot[0] + n[0] * (plan.panel / 2 + 0.01), e.foot[1] + n[1] * (plan.panel / 2 + 0.01)];
  const twin = nearestEdge({ ...plan, rooms: plan.rooms.filter((x) => x.id !== r.id) }, across, plan.panel / 2 + 0.05);
  if (twin) pts.push([r4(twin.foot[0]), r4(twin.foot[1])]);
  return { ...plan, doors: [...plan.doors, ...pts] };
}

/** The doors as drawn: a door is one point or a pair across one wall (the studio's two faces). */
export function doorGroups(plan: Plan): { pts: number[] }[] {
  const used = new Set<number>(), out: { pts: number[] }[] = [];
  plan.doors.forEach((p, i) => {
    if (used.has(i)) return;
    used.add(i);
    const g = [i];
    plan.doors.forEach((q, j) => { if (!used.has(j) && Math.hypot(p[0] - q[0], p[1] - q[1]) <= plan.panel + 0.03) { used.add(j); g.push(j); } });
    out.push({ pts: g });
  });
  return out;
}

export function newId(plan: Plan) {
  const used = new Set(plan.rooms.map((r) => r.id));
  for (let i = 0; ; i++) { const id = i < 26 ? String.fromCharCode(97 + i) : "r" + i; if (!used.has(id)) return id; }
}

// ---- case, request, verdict -----------------------------------------------------------------------------------------
export const planOfCase = (c: Case): Plan => ({
  rooms: c.rooms.map((r) => ({ id: r.id, type: r.type, polygon: r.polygon, windows: r.windows, area: r.area })),
  doors: c.doors, aptType: c.aptType, panel: c.panel_m ?? PANEL, walls: c.walls ?? [], wallEdits: [],
});
export const emptyPlan = (): Plan => ({ rooms: [], doors: [], aptType: null, panel: PANEL, walls: [], wallEdits: [] });

// ---- windows ----------------------------------------------------------------------------------------------------------
/** The rooms with one window changed: `f` gets the room and the window's index and returns the room. */
const withRoom = (plan: Plan, id: string, f: (r: Room) => Room): Plan => ({ ...plan, rooms: plan.rooms.map((r) => (r.id === id ? f(r) : r)) });
const widthsOf = (r: Room) => r.windows.map((_, i) => r.widths?.[i] ?? null);
export const addWindow = (plan: Plan, id: string, at: Pt): Plan => withRoom(plan, id, (r) => ({ ...r, windows: [...r.windows, [r4(at[0]), r4(at[1])]], widths: [...widthsOf(r), null] }));
export const moveWindow = (plan: Plan, id: string, i: number, at: Pt): Plan => withRoom(plan, id, (r) => ({ ...r, windows: r.windows.map((w, j) => (j === i ? [r4(at[0]), r4(at[1])] as Pt : w)) }));
export const setWindowWidth = (plan: Plan, id: string, i: number, w: number | null): Plan => withRoom(plan, id, (r) => ({ ...r, widths: widthsOf(r).map((x, j) => (j === i ? w : x)) }));
export const deleteWindow = (plan: Plan, id: string, i: number): Plan => withRoom(plan, id, (r) => ({ ...r, windows: r.windows.filter((_, j) => j !== i), widths: widthsOf(r).filter((_, j) => j !== i) }));

/** The request as the studio builds it (stc furn2.request_of): the furnished rooms in plan order with name, polygon,
 *  windows, area and subtype; the door points; the apartment type. `ids` maps the request's rooms back to the plan. */
export function requestOf(plan: Plan): { req: Request; ids: string[] } {
  const rooms = plan.rooms.filter((r) => furnisherName(r.type) && r.polygon.length >= 3);
  const req: Request = {
    rooms: rooms.map((r) => ({ name: furnisherName(r.type)!, polygon: ccw(r.area === undefined ? dropCollinear(r.polygon) : r.polygon).map(([x, y]) => [r4(x), r4(y)] as Pt), windows: r.windows, area: r.area ?? Math.round(area(r.polygon) * 1000) / 1000, subtype: r.type })),
    doors: plan.doors,
  };
  if (plan.aptType) req.aptType = plan.aptType;
  return { req, ids: rooms.map((r) => r.id) };
}

/** `broken`: pieces placed by hand that break a rule of the engine's checkPlacement, with the rules in words. */
export interface RoomVerdict { id: string; out: RoomOut; ok: boolean; score: number; missing: string[]; broken?: { name: string; rules: string[] }[] }
/** The verdict as the studio judges an answer of this set (stc furn2.own_report): a room is furnished when it has no
 *  error, steps, and every step placed; the apartment's score is the rooms' scores weighted by area, 2 decimals. */
export function verdictOf(plan: Plan, ids: string[], ans: Answer | null) {
  const rooms: Record<string, RoomVerdict> = {};
  if (!ans || !ans.rooms) return { rooms, score: null as number | null, complete: false };
  let w = 0, a = 0, complete = true;
  ids.forEach((id, i) => {
    const out = ans.rooms[i]; if (!out) return;
    const room = plan.rooms.find((r) => r.id === id)!;
    const ok = !out.error && out.steps.length > 0 && out.steps.every((s) => s.optionCount >= 1);
    const score = out.score ?? 0;
    rooms[id] = { id, out, ok, score, missing: out.steps.filter((s) => s.optionCount < 1).map((s) => s.furnitureName) };
    complete = complete && ok;
    const ar = room.area ?? area(room.polygon);
    w += score * ar; a += ar;
  });
  return { rooms, score: a ? Math.round((w / a) * 100) / 100 : null, complete };
}

export const aptTypeOf = (plan: Plan) => plan.aptType ?? null;
