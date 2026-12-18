// What the design canvas draws of a plan (H059, the architect's five adaptations of 2026-10-18), as pure functions on the
// drawings the server places (stc.serve.studio.designs.drawing; design/model.ts `Placed`), in the world metres of the
// canvas: the level of detail from the zoom (outlines, rooms, furniture), the walls of a plan (room walls; the open
// kitchen's side to the room it opens onto as a zone, dashed; since N2 the plan's room lines dashed too and its
// free-standing walls as walls, `DrawnLists`, which since P3 (H120) the server's drawings carry as well:
// `stc_studio.designs.drawing_m2`, an older plan's open kitchen read through the lift along its whole side to its living
// room), every door with the entrance marked (a room may have several), where a room's or
// an apartment's label fits, and which support points carry a wall. The zoom decides the detail; the thresholds and the
// doors' drawn widths are settings of the studio (AP31 layer 1; H087), given as arguments by the canvas, the editor and
// the try-out page, with the fallbacks of studio/look.ts.
import type { Placed, XY } from "../design/model";
import { autoHinge } from "./doorRule";
import { DOOR_DRAWN_M, ZOOM_PX } from "./look";
import type { DoorWidths, Zoom } from "./settings";
import { textsIn } from "@spatialtimber/ui/lang";
import { CANVAS } from "../texts/canvas";

export const GRID_M = 0.625;

// ------------------------------------------------------------------------------------------------ level of detail --

/** 0: apartment outlines with their ids; 1: rooms with their names and areas; 2: furniture as well. */
export type Detail = 0 | 1 | 2;
/** A level changes only once the cell is this share past its threshold, so a level does not flicker around it. */
export const DETAIL_BAND = 0.08;

/** The size of one grid cell on screen, in pixels. */
export const cellPx = (metresAcross: number, widthPx: number, grid = GRID_M): number => (metresAcross > 0 ? (grid * widthPx) / metresAcross : 0);

/** The level of detail for a cell size; `prev` (the level shown now) adds the band around each threshold. `zoom`: the
 *  settings `zoom.rooms_from_px` (rooms show once a 0.625 m cell is that many pixels on screen; 14, a 3-cell room is
 *  42 px) and `zoom.furniture_from_px` (furniture as well, and the walls in their structure; 40, 1 m is 64 px, a bed about 90 by 128 px). */
export function detailOf(cell: number, prev: Detail | null = null, zoom: Zoom = ZOOM_PX): Detail {
  const plain: Detail = cell >= zoom.furniture ? 2 : cell >= zoom.rooms ? 1 : 0;
  if (prev === null || prev === plain) return plain;
  const up = [zoom.rooms, zoom.furniture];
  let d: number = prev;
  while (d < 2 && cell >= up[d] * (1 + DETAIL_BAND)) d++;
  while (d > 0 && cell < up[d - 1] * (1 - DETAIL_BAND)) d--;
  return d as Detail;
}

// ------------------------------------------------------------------------------------------------------ geometry --

export type Seg = { a: XY; b: XY };

const EPS = 1e-6;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Is the point inside the rings (even-odd, as the canvas fills them)? */
export function inRings(p: XY, rings: XY[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i++) {
      const a = ring[i];
      const b = ring[j];
      if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  }
  return inside;
}

/** The edges of rings as segments. */
export function ringSegs(rings: XY[][]): Seg[] {
  const out: Seg[] = [];
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (Math.abs(a[0] - b[0]) > EPS || Math.abs(a[1] - b[1]) > EPS) out.push({ a, b });
    }
  return out;
}

/** The distance of a point from a segment. */
export function distToSeg(p: XY, s: Seg): number {
  const dx = s.b[0] - s.a[0];
  const dy = s.b[1] - s.a[1];
  const L = dx * dx + dy * dy;
  const t = L < EPS * EPS ? 0 : Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / L));
  return Math.hypot(p[0] - (s.a[0] + t * dx), p[1] - (s.a[1] + t * dy));
}

/** Does the segment pass through the inside of the box (its border excluded)? */
function crossesBox(s: Seg, x0: number, y0: number, x1: number, y1: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = s.b[0] - s.a[0];
  const dy = s.b[1] - s.a[1];
  const edges: [number, number][] = [[-dx, s.a[0] - x0], [dx, x1 - s.a[0]], [-dy, s.a[1] - y0], [dy, y1 - s.a[1]]];
  for (const [p, q] of edges) {
    if (Math.abs(p) < EPS) {
      if (q <= EPS) return false;   // parallel to this side and on it or outside it
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1 - EPS) return false;
  }
  return true;
}

/** Walls a box keeps clear of by `inset` on every side (the half panel: the label inside the clear room, AP48). */
export type Clear = { walls: readonly Seg[]; inset: number };

/** Does a box (centre, width, height) lie inside the rings, no edge of them crossing it (and, with `clear`, no wall
 *  within `clear.inset` of it)? */
export function boxInside(c: XY, w: number, h: number, rings: XY[][], clear: Clear | null = null): boolean {
  if (!inRings(c, rings)) return false;
  const x0 = c[0] - w / 2;
  const x1 = c[0] + w / 2;
  const y0 = c[1] - h / 2;
  const y1 = c[1] + h / 2;
  if (ringSegs(rings).some((s) => crossesBox(s, x0, y0, x1, y1))) return false;
  const i = clear?.inset ?? 0;
  return !clear || i <= 0 || !clear.walls.some((s) => crossesBox(s, x0 - i, y0 - i, x1 + i, y1 + i));
}

// --------------------------------------------------------------------------------------------- walls of a plan --

type Piece = Seg & { axis: "h" | "v" | null; line: number; lo: number; hi: number; rooms: Set<string> };

/** The room rings cut into grid-cell sides, one piece per side, each with the rooms it bounds (one or two). */
function piecesOf(d: Placed): Piece[] {
  const G = d.grid_m || GRID_M;
  const out = new Map<string, Piece>();
  for (const r of d.rooms)
    for (const s of ringSegs(r.rings)) {
      const n = Math.max(1, Math.round(Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) / G));
      for (let k = 0; k < n; k++) {
        const a: XY = [s.a[0] + ((s.b[0] - s.a[0]) * k) / n, s.a[1] + ((s.b[1] - s.a[1]) * k) / n];
        const b: XY = [s.a[0] + ((s.b[0] - s.a[0]) * (k + 1)) / n, s.a[1] + ((s.b[1] - s.a[1]) * (k + 1)) / n];
        const key = `${r3((a[0] + b[0]) / 2)},${r3((a[1] + b[1]) / 2)}`;
        let pc = out.get(key);
        if (!pc) {
          const axis = Math.abs(a[1] - b[1]) < EPS ? "h" : Math.abs(a[0] - b[0]) < EPS ? "v" : null;
          const lo = axis === "h" ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]);
          const hi = axis === "h" ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
          pc = { a, b, axis, line: axis === "h" ? r3(a[1]) : r3(a[0]), lo, hi, rooms: new Set() };
          out.set(key, pc);
        }
        pc.rooms.add(r.key);
      }
    }
  return [...out.values()];
}

/** Pieces on one line, in order, joined where they meet: the runs as segments (a piece off the grid stays alone). */
function runs(pieces: Piece[]): { seg: Seg; length: number }[] {
  const lines = new Map<string, Piece[]>();
  const out: { seg: Seg; length: number }[] = [];
  for (const p of pieces) {
    if (!p.axis) {
      out.push({ seg: { a: p.a, b: p.b }, length: Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) });
      continue;
    }
    const k = `${p.axis}${p.line}`;
    lines.set(k, [...(lines.get(k) ?? []), p]);
  }
  for (const ps of lines.values()) {
    ps.sort((x, y) => x.lo - y.lo);
    let lo = ps[0].lo;
    let hi = ps[0].hi;
    const flush = (p: Piece) => {
      const seg: Seg = p.axis === "h" ? { a: [lo, p.line], b: [hi, p.line] } : { a: [p.line, lo], b: [p.line, hi] };
      out.push({ seg, length: hi - lo });
    };
    for (let i = 1; i < ps.length; i++) {
      if (ps[i].lo <= hi + EPS) hi = Math.max(hi, ps[i].hi);
      else {
        flush(ps[i - 1]);
        lo = ps[i].lo;
        hi = ps[i].hi;
      }
    }
    flush(ps[ps.length - 1]);
  }
  return out;
}

/** What a drawing of a plan with the lists of drawing format 2 adds (N2, EDITOR2.md 2.2; `editDraw.editDrawing`): its
 *  room lines (open pieces between two rooms) and its free-standing walls, each a straight run [a, b] in world metres. */
export type DrawnLists = { room_lines?: XY[][]; free_walls?: XY[][] };

export type PlanWalls = {
  /** every side between two cells of different rooms or at the plan's edge, joined into straight runs */
  walls: Seg[];
  /** the sides an open kitchen shares with the room it opens onto: a zone's edge, drawn dashed */
  open: Seg[];
  /** per open kitchen, the room it opens onto (null: none found) */
  openTo: Record<string, string | null>;
};

/** The rooms an open kitchen can open onto, and the shortest straight run they must share (the tools' rule,
 *  stc.floorplan.tools `_opens_onto`: the living room or studio sharing the longest straight run of 2 cell sides or
 *  more). */
const OPEN_ONTO = ["Living room", "Studio"];      // not-text: room type ids

export function planWalls(d: Placed & DrawnLists): PlanWalls {
  const G = d.grid_m || GRID_M;
  const pieces = piecesOf(d);
  const openTo: Record<string, string | null> = {};
  const open = new Set<Piece>();
  for (const k of d.rooms.filter((r) => r.type === "Open kitchen")) {      // not-text: a room type id
    let best: { key: string; run: number; n: number; shared: Piece[] } | null = null;
    for (const o of d.rooms) {
      if (o.key === k.key || !OPEN_ONTO.includes(o.type)) continue;
      const shared = pieces.filter((p) => p.rooms.has(k.key) && p.rooms.has(o.key));
      if (!shared.length) continue;
      const run = Math.max(...runs(shared).map((x) => x.length));
      if (run < 2 * G - EPS) continue;
      if (!best || run > best.run + EPS || (Math.abs(run - best.run) <= EPS && shared.length > best.n)) best = { key: o.key, run, n: shared.length, shared };
    }
    openTo[k.key] = best?.key ?? null;
    for (const p of best?.shared ?? []) open.add(p);
  }
  // N2: the plan's room lines dashed, its free-standing walls drawn as walls
  const lines = new Set<string>();
  for (const ln of d.room_lines ?? []) {
    const [a, b] = ln;
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / G));
    for (let k = 0; k < n; k++) lines.add(`${r3(a[0] + ((b[0] - a[0]) * (k + 0.5)) / n)},${r3(a[1] + ((b[1] - a[1]) * (k + 0.5)) / n)}`);
  }
  if (lines.size) for (const p of pieces) if (lines.has(`${r3((p.a[0] + p.b[0]) / 2)},${r3((p.a[1] + p.b[1]) / 2)}`)) open.add(p);
  const free: Seg[] = (d.free_walls ?? []).map(([a, b]) => ({ a, b }));
  return { walls: [...runs(pieces.filter((p) => !open.has(p))).map((x) => x.seg), ...free], open: runs([...open]).map((x) => x.seg), openTo };
}

// ------------------------------------------------------------------------------------------------------- doors --

export type DoorMark = {
  entrance: boolean;
  room: string;
  from: string;
  /** the end of the opening the leaf turns on (the hinge) */
  a: XY;
  /** the other end of the opening */
  b: XY;
  /** the unit normal into `room` (the entrance: into the apartment; its arrow points along it) */
  inward: XY;
  /** the unit normal to the side the leaf opens to: `inward`, or its opposite for a door that opens into `from` */
  toward: XY;
  /** the free end of the leaf, swung 90 degrees from `a` to the side it opens to */
  leaf: XY;
  /** the SVG sweep flag of the swing from `leaf` to `b` */
  sweep: 0 | 1;
  width: number;
  /** on the panels (studio/walls.ts `doorsOnPanels`, WALLS.md 2.5): the shift that puts the leaf and its swing on the
   *  wall's face on the side it opens to (`a` and `b` stay on the grid line, the sill and the arrow with them) */
  face?: XY;
  /** the gap is cut out of the panels, so no line of the paper's colour is drawn across it */
  cut?: boolean;
  /** the direction is set by hand (AP30), not automatic (AP60) */
  hand?: boolean;
};

/** The SVG sweep flag of the quarter circle about `a` from `leaf` to `b`. */
const sweepOf = (a: XY, b: XY, leaf: XY): 0 | 1 => ((leaf[0] - a[0]) * (b[1] - a[1]) - (leaf[1] - a[1]) * (b[0] - a[0]) > 0 ? 1 : 0);

/**
 * Every door of the plan, the entrance included, as drawn: a door whose plan sets its direction by hand (AP30,
 * `designs.with_door_details`, `editDraw`: `hinge` "high" at `b`, else at `a`, the lower end of the opening in the plan;
 * `opens` "from" into `from`, the entrance out of the apartment, else into its room) as set; every other door in its
 * automatic direction (AP60, `doorRule.autoHinge`, the same rule the editor uses on the plan): into its room, hinged at
 * the end with the shorter stretch of its room's wall. `hand` says which.
 */
export function planDoors(d: Placed & DrawnLists): DoorMark[] {
  const G = d.grid_m || GRID_M;
  const rings = new Map(d.rooms.map((r) => [r.key, r.rings]));
  const out: DoorMark[] = [];
  let rule: { open: [XY, XY][]; free: [XY, XY][] } | null = null;
  for (const dr of d.doors) {
    const w = Math.hypot(dr.b[0] - dr.a[0], dr.b[1] - dr.a[1]);
    if (w < EPS) continue;
    let n: XY = [-(dr.b[1] - dr.a[1]) / w, (dr.b[0] - dr.a[0]) / w];
    const m: XY = [(dr.a[0] + dr.b[0]) / 2, (dr.a[1] + dr.b[1]) / 2];
    const into = rings.get(dr.room);
    const off = G / 2;
    if (into && !inRings([m[0] + n[0] * off, m[1] + n[1] * off], into) && inRings([m[0] - n[0] * off, m[1] - n[1] * off], into)) n = [-n[0], -n[1]];
    const hand = dr.hinge === "low" || dr.hinge === "high" || dr.opens === "room" || dr.opens === "from";
    let high = dr.hinge === "high";
    if (!hand) {
      if (!rule) {
        const pw = planWalls(d);
        rule = { open: pw.open.map((s) => [s.a, s.b] as [XY, XY]), free: (d.free_walls ?? []).map((f) => [f[0], f[1]] as [XY, XY]) };
      }
      const others = d.doors.filter((o) => o !== dr).map((o) => [o.a, o.b] as [XY, XY]);
      high = autoHinge({ rings: into ?? [], a: dr.a, b: dr.b, n, doors: others, open: rule.open, free: rule.free, unit: G }).hinge === "high";
    }
    const [a, b] = high ? [dr.b, dr.a] : [dr.a, dr.b];
    const toward: XY = hand && dr.opens === "from" ? [-n[0], -n[1]] : n;
    const leaf: XY = [a[0] + toward[0] * w, a[1] + toward[1] * w];
    out.push({ entrance: !!dr.entrance, room: dr.room, from: dr.from, a, b, inward: n, toward, leaf, sweep: sweepOf(a, b, leaf), width: w, hand });
  }
  return out;
}

/**
 * The doors as the canvas draws them: each door between rooms as it is, and the entrance as one door, its pieces
 * that lie on one line and touch (an entrance opening onto two rooms comes as two pieces) joined into one opening,
 * hinged and opening as its first piece.
 */
export function doorsToDraw(doors: DoorMark[]): DoorMark[] {
  const inner = doors.filter((x) => !x.entrance);
  const ent: DoorMark[] = [];
  for (const e of doors.filter((x) => x.entrance)) {
    const w = e.width;
    const dir: XY = [(e.b[0] - e.a[0]) / w, (e.b[1] - e.a[1]) / w];
    const t = (p: XY, o: DoorMark) => (p[0] - o.a[0]) * dir[0] + (p[1] - o.a[1]) * dir[1];
    const host = ent.find((o) => {
      const od: XY = [(o.b[0] - o.a[0]) / o.width, (o.b[1] - o.a[1]) / o.width];
      const parallel = Math.abs(od[0] * dir[1] - od[1] * dir[0]) < 1e-6;
      const onLine = distToLine(e.a, o) < 1e-6;
      const sameSide = o.inward[0] * e.inward[0] + o.inward[1] * e.inward[1] > 0.99;
      if (!parallel || !onLine || !sameSide) return false;
      const [lo, hi] = [Math.min(t(o.a, o), t(o.b, o)), Math.max(t(o.a, o), t(o.b, o))];
      const [elo, ehi] = [Math.min(t(e.a, o), t(e.b, o)), Math.max(t(e.a, o), t(e.b, o))];
      return elo <= hi + 1e-6 && ehi >= lo - 1e-6;
    });
    if (!host) {
      ent.push({ ...e });
      continue;
    }
    const hd: XY = [(host.b[0] - host.a[0]) / host.width, (host.b[1] - host.a[1]) / host.width];
    const ts = [host.a, host.b, e.a, e.b].map((p) => (p[0] - host.a[0]) * hd[0] + (p[1] - host.a[1]) * hd[1]);
    const lo = Math.min(...ts);
    const hi = Math.max(...ts);
    const a: XY = [host.a[0] + hd[0] * lo, host.a[1] + hd[1] * lo];
    const b: XY = [host.a[0] + hd[0] * hi, host.a[1] + hd[1] * hi];
    const width = hi - lo;
    const leaf: XY = [a[0] + host.toward[0] * width, a[1] + host.toward[1] * width];
    Object.assign(host, { a, b, width, leaf, sweep: sweepOf(a, b, leaf), room: host.room === e.room ? host.room : `${host.room}+${e.room}` });
  }
  return [...inner, ...ent];
}

/** The width a door is drawn at (the settings `doors.inside_drawn_m` and `doors.entrance_drawn_m`; fallback look.ts
 *  `DOOR_DRAWN_M`): the entrance's or an interior door's, never wider than its opening. */
export const drawnWidth = (entrance: boolean, opening: number, widths: DoorWidths = DOOR_DRAWN_M): number =>
  Math.min(opening, entrance ? widths.entrance : widths.door);

/**
 * A door as drawn (H084): narrower than its opening (0.90 m inside, 1.00 m the entrance), centred on it, hinged at the
 * same end and opening to the same side; its leaf and swing at the drawn width, and so the gap in the wall. The plan,
 * the check, the measures and the archive keep the opening (`planDoors`, `doorsToDraw`).
 */
export function drawnDoor(d: DoorMark, widths: DoorWidths = DOOR_DRAWN_M): DoorMark {
  const w = drawnWidth(d.entrance, d.width, widths);
  if (d.width < EPS || Math.abs(w - d.width) < EPS) return d;
  const t: XY = [(d.b[0] - d.a[0]) / d.width, (d.b[1] - d.a[1]) / d.width];
  const m: XY = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
  const a: XY = [m[0] - (t[0] * w) / 2, m[1] - (t[1] * w) / 2];
  const b: XY = [m[0] + (t[0] * w) / 2, m[1] + (t[1] * w) / 2];
  const leaf: XY = [a[0] + d.toward[0] * w, a[1] + d.toward[1] * w];
  return { ...d, a, b, leaf, sweep: sweepOf(a, b, leaf), width: w };
}

/** Every door of a plan as the studio draws it: the openings joined (`doorsToDraw`), each at its drawn width. */
export const drawnDoors = (d: Placed, widths: DoorWidths = DOOR_DRAWN_M): DoorMark[] => doorsToDraw(planDoors(d)).map((x) => drawnDoor(x, widths));

/** Her canvas's entrance of an apartment (apartment-mix-app `PlacedUnit.entrance`, the opening of 2 cells, hinged at `a`
 *  and swung `inward`) at the entrance's drawn width, centred on it: what her canvas is handed to draw. */
export function drawnEntrance<P extends { x: number; y: number }>(e: { a: P; b: P; inward: P }, widths: DoorWidths = DOOR_DRAWN_M): { a: P; b: P; inward: P } {
  const L = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
  const w = drawnWidth(true, L, widths);
  if (L < EPS || Math.abs(w - L) < EPS) return e;
  const t = { x: (e.b.x - e.a.x) / L, y: (e.b.y - e.a.y) / L };
  const m = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
  return { ...e, a: { ...e.a, x: m.x - (t.x * w) / 2, y: m.y - (t.y * w) / 2 }, b: { ...e.b, x: m.x + (t.x * w) / 2, y: m.y + (t.y * w) / 2 } };
}

function distToLine(p: XY, o: DoorMark): number {
  const dx = o.b[0] - o.a[0];
  const dy = o.b[1] - o.a[1];
  return Math.abs(dy * (p[0] - o.a[0]) - dx * (p[1] - o.a[1])) / Math.hypot(dx, dy);
}

// ---------------------------------------------------------------------------------------------- support points --

export type SupportState = "carrying" | "idle";

/** A wall reaches a support point within a quarter cell (her snap tolerance, apartment-mix-app src/snap.ts). */
export const SUPPORT_TOL = GRID_M / 4;

/**
 * Which support points carry a wall on one floor. A point carries when a wall (an apartment's outline, a room wall of a
 * drawn plan, a core wall or the building's outer wall) touches it or it lies on one; the outer wall a point merely
 * stands along does not count (a point inside a facade's span, on that facade), so a point on the facade carries only
 * where a wall meets it there (an apartment's or a room's side wall, the gable at a corner). Every other point is idle.
 */
export function supportStates(points: readonly { id: string; x: number; y: number }[], walls: readonly Seg[], contour: readonly Seg[], tol = SUPPORT_TOL): Record<string, SupportState> {
  const out: Record<string, SupportState> = {};
  for (const pt of points) out[pt.id] = carriedWalls([pt.x, pt.y], walls, contour, tol).length ? "carrying" : "idle";
  return out;
}

/** The walls a support point at `p` carries by `supportStates`' rule (the one rule; the frame's columns use it too,
 *  studio/frame.ts): those touching it within `tol`, except the outer walls it merely stands along. */
export function carriedWalls(p: XY, walls: readonly Seg[], contour: readonly Seg[], tol = SUPPORT_TOL): Seg[] {
  const along = contour.filter((e) => distToSeg(p, e) <= tol && Math.hypot(p[0] - e.a[0], p[1] - e.a[1]) > tol && Math.hypot(p[0] - e.b[0], p[1] - e.b[1]) > tol);
  return walls.filter((s) => distToSeg(p, s) <= tol && !along.some((e) => distToSeg(s.a, e) <= tol && distToSeg(s.b, e) <= tol));
}

/** The segments `segs` without the parts that lie on any of `cut` (collinear and overlapping, within `tol`): what is
 *  left of a core's outline where a corridor opens onto it (IN113, H344). */
export function minusShared(segs: readonly Seg[], cut: readonly Seg[], tol = 1e-6): Seg[] {
  const out: Seg[] = [];
  for (const s of segs) {
    const dx = s.b[0] - s.a[0];
    const dy = s.b[1] - s.a[1];
    const len = Math.hypot(dx, dy);
    if (len <= tol) continue;
    const t = (p: XY) => ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / len;
    const off = (p: XY) => Math.abs((p[0] - s.a[0]) * dy - (p[1] - s.a[1]) * dx) / len;
    let keep: [number, number][] = [[0, len]];
    for (const c of cut) {
      if (off(c.a) > tol || off(c.b) > tol) continue;
      const lo = Math.min(t(c.a), t(c.b));
      const hi = Math.max(t(c.a), t(c.b));
      if (hi - lo <= tol) continue;
      keep = keep.flatMap(([u, v]): [number, number][] => (hi <= u + tol || lo >= v - tol ? [[u, v]] : [...(lo > u + tol ? [[u, lo] as [number, number]] : []), ...(hi < v - tol ? [[hi, v] as [number, number]] : [])]));
    }
    for (const [u, v] of keep) out.push(u === 0 && v === len ? s : { a: [s.a[0] + (dx * u) / len, s.a[1] + (dy * u) / len], b: [s.a[0] + (dx * v) / len, s.a[1] + (dy * v) / len] });
  }
  return out;
}

/** The walls of one floor: the outer walls and cores of the building, the apartments' outlines and the room walls of
 *  the plans drawn on it (an open kitchen's open side and a room line are no wall; a free-standing wall is one). Where a
 *  public corridor (`corridors`) meets a core the core has no wall: the corridor opens onto its landing (IN113, H344). */
export function floorWalls(f: { contours: XY[][]; cores: XY[][]; units: XY[][][]; plans: Placed[]; corridors?: XY[][] }): Seg[] {
  const cores = f.corridors?.length ? minusShared(ringSegs(f.cores), ringSegs(f.corridors)) : ringSegs(f.cores);
  return [...ringSegs(f.contours), ...cores, ...f.units.flatMap((u) => ringSegs(u)), ...f.plans.flatMap((d) => planWalls(d).walls)];
}

// ------------------------------------------------------------------------------------------------------ labels --

/** Text sizes on screen (px) and the share of the font size one character takes, for the fit of a label. */
// D3 round 3 (board PlanLevels, ui PLAN_TEXT_PX): room names 12 px, areas 10 px
// a name on two lines: the second line 1.12 of the font size below the first; a name made smaller: down to 75 %, in
// steps of 5 % (ui PLAN_SPEC rule 7a, ui's PlanLabel)
export const LABEL = { name: 12, area: 10, id: 10.5, gap: 2, pad: 3, charSans: 0.58, charMono: 0.62, lineH: 1.12, minScale: 0.75, scaleStep: 0.05 };

export const areaText = (m2: number) => textsIn(CANVAS).area(m2);

/** A room's label: `name` as one string, `lines` as it is set (one line, or two), `scale` the factor on the name's font
 *  size (1 down to LABEL.minScale; the area keeps its size), `area` the line under the name or null. */
export type RoomLabel = { key: string; at: XY; name: string; lines: string[]; scale: number; area: string | null };

/** A name on two lines: broken at a space (the space dropped) or after a hyphen (the hyphen kept), where the longer of
 *  the two lines is shortest ("Wohn- und | Schlafraum"); null for a name with no such place. */
export function twoLines(name: string): [string, string] | null {
  let best: [string, string] | null = null;
  for (let i = 1; i < name.length; i++) {
    const cut: [string, string] | null = name[i] === " " ? [name.slice(0, i), name.slice(i + 1)] : name[i - 1] === "-" ? [name.slice(0, i), name.slice(i)] : null;
    if (!cut || !cut[0].trim() || !cut[1].trim()) continue;
    if (!best || Math.max(cut[0].length, cut[1].length) < Math.max(best[0].length, best[1].length)) best = cut;
  }
  return best;
}

/** The size of a room's label on screen (px, without the padding of the fit) and where its lines sit: `w` and `h` of
 *  the block (the name's lines, the area under them), `size` the name's font size, `step` from one line of the name to
 *  the next, `nameY` the centre of the name's first line and `areaY` the centre of the area, both from the label point
 *  (the block is centred on it). The one measure of the fit, the three drawings and the boxes kept clear of it. */
export function roomLabelPx(l: Pick<RoomLabel, "lines" | "scale" | "area">): { w: number; h: number; size: number; step: number; nameY: number; areaY: number } {
  const size = LABEL.name * l.scale;
  const step = size * LABEL.lineH;
  const wName = Math.max(...l.lines.map((s) => s.length)) * size * LABEL.charSans;
  const hName = size + (l.lines.length - 1) * step;
  const w = Math.max(wName, l.area ? l.area.length * LABEL.area * LABEL.charMono : 0);
  const h = hName + (l.area ? LABEL.gap + LABEL.area : 0);
  return { w, h, size, step, nameY: -h / 2 + size / 2, areaY: h / 2 - LABEL.area / 2 };
}

/**
 * The first point where a box fits inside the rings (no edge of them crossing it, clear of `avoid`): `prefer`, else the
 * nearest to it of the points half a cell apart, on the grid of the rings' corners. Null when the box fits nowhere.
 */
export function fitPoint(rings: XY[][], prefer: XY, w: number, h: number, grid = GRID_M, avoid: { c: XY; w: number; h: number } | null = null, walls: Clear | null = null): XY | null {
  const clear = (p: XY) => !avoid || Math.abs(p[0] - avoid.c[0]) >= (w + avoid.w) / 2 || Math.abs(p[1] - avoid.c[1]) >= (h + avoid.h) / 2;
  if (clear(prefer) && boxInside(prefer, w, h, rings, walls)) return prefer;
  const pts = rings.flat();
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (w > x1 - x0 || h > y1 - y0) return null;
  const step = grid / 2;
  const cand: XY[] = [];
  for (let x = pts[0][0] + Math.ceil((x0 + w / 2 - pts[0][0]) / step - EPS) * step; x <= x1 - w / 2 + EPS; x += step)
    for (let y = pts[0][1] + Math.ceil((y0 + h / 2 - pts[0][1]) / step - EPS) * step; y <= y1 - h / 2 + EPS; y += step) cand.push([x, y]);
  cand.sort((a, b) => Math.hypot(a[0] - prefer[0], a[1] - prefer[1]) - Math.hypot(b[0] - prefer[0], b[1] - prefer[1]));
  return cand.find((p) => clear(p) && boxInside(p, w, h, rings, walls)) ?? null;
}

/**
 * Where each room's label goes: its name and area at the room's label point, else at the nearest point of the room
 * where both lines fit, else its name alone, else none. A label inside its own room never meets another room's, so
 * labels never overlap. `u` turns screen pixels into world metres; `short` shortens a room's name for the canvas.
 * A name too long for its room (a storage room, a German name) then tries, in this order (ui PLAN_SPEC rule 7a, here
 * on the same box test, since the label may move inside its room): the name on two lines with the area, on two lines
 * alone, then made smaller down to 75 %: on one line with the area, on one line alone, on two lines with the area, on
 * two lines alone, each at the largest size that fits. Every label of the first two steps stays as it was.
 * `inset` (the half panel, from the rooms' level on: AP48, WALLS.md 5) keeps the label inside the clear room: that far
 * from every wall of the plan (a free-standing one too), while a room line's side stays open to it. The area is the
 * server's (`area_m2`), never computed here.
 */
export function roomLabels(d: Placed & DrawnLists, u: (px: number) => number, short: (name: string) => string = (n) => n, inset = 0): RoomLabel[] {
  const out: RoomLabel[] = [];
  const G = d.grid_m || GRID_M;
  const clear: Clear | null = inset > 0 ? { walls: planWalls(d).walls, inset } : null;
  for (const r of d.rooms) {
    const name = short(r.name);
    const area = areaText(r.area_m2);
    const fit = (lines: string[], scale: number, withArea: boolean): RoomLabel | null => {
      const l = { key: r.key, name, lines, scale, area: withArea ? area : null };
      const px = roomLabelPx(l);
      const at = fitPoint(r.rings, r.label, u(px.w + 2 * LABEL.pad), u(px.h + 2 * LABEL.pad), G, null, clear);
      return at ? { ...l, at } : null;
    };
    // the largest size under 100 % at which it fits: none when it does not fit at the smallest
    const shrunk = (lines: string[], withArea: boolean): RoomLabel | null => {
      let best = fit(lines, LABEL.minScale, withArea);
      if (!best) return null;
      for (let s = 1 - LABEL.scaleStep; s > LABEL.minScale + 1e-9; s -= LABEL.scaleStep) {
        const l = fit(lines, Math.round(s * 100) / 100, withArea);
        if (l) { best = l; break; }
      }
      return best;
    };
    const broken = twoLines(name);
    const l =
      fit([name], 1, true) ?? fit([name], 1, false) ??
      (broken ? fit(broken, 1, true) ?? fit(broken, 1, false) : null) ??
      shrunk([name], true) ?? shrunk([name], false) ??
      (broken ? shrunk(broken, true) ?? shrunk(broken, false) : null);
    if (l) out.push(l);
  }
  return out;
}

/**
 * Where an apartment's id goes, or null: at the centre of its outline, or, where her canvas labels the apartment itself
 * (type and area at the centre, when the outline is wider than 46 px and taller than 28 px on screen; apartment-mix-app
 * src/Canvas.tsx UnitsLayer), below her label; else at the nearest point inside the outline where it fits, clear of her
 * label.
 */
export function aptIdAt(id: string, rings: XY[][], centre: XY, u: (px: number) => number, herLabel: boolean): XY | null {
  if (!rings.length || !rings[0].length) return null;
  const w = u(id.length * LABEL.id * LABEL.charMono + 2 * LABEL.pad);
  const h = u(LABEL.id + 2 * LABEL.pad);
  const xs = rings[0].map((p) => p[0]);
  const ys = rings[0].map((p) => p[1]);
  const hers = herLabel && Math.max(...xs) - Math.min(...xs) > u(46) && Math.max(...ys) - Math.min(...ys) > u(28);
  const at: XY = hers ? [centre[0], centre[1] + u(21)] : centre;
  return fitPoint(rings, at, w, h, GRID_M, hers ? { c: centre, w: u(72), h: u(30) } : null);
}

/**
 * How an apartment shows at a level of detail (H084, backlog item 20i): every apartment keeps its type's colour (her
 * canvas fills each with it) until its plan is drawn over it, from the rooms' level on; its id shows in a tag, solid
 * when the apartment has an interior (a plan drawn in it) and outlined when it has none, until its rooms are labelled.
 */
export function aptLook(detail: Detail, interior: boolean): { typeColour: boolean; plan: boolean; tag: "solid" | "outlined" | null } {
  const plan = interior && detail > 0;
  return { typeColour: !plan, plan, tag: plan ? null : interior ? "solid" : "outlined" };
}

// --------------------------------------------------------------------------------------------------- furniture --

/** One placed piece of furniture: its outlines (the furniture program's drawing), in world metres. */
export type FurniturePiece = { room: string; name: string; lines: { closed: boolean; points: XY[] }[] };

/** The furniture the server placed for a plan (drawing.furniture), or none. */
export function furnitureOf(d: Placed): FurniturePiece[] {
  const f = (d as Placed & { furniture?: unknown }).furniture;
  return Array.isArray(f) ? (f as FurniturePiece[]).filter((x) => x && Array.isArray(x.lines)) : [];
}

/** SVG path data of a plan's furniture, shifted down by `dy` (its floor's place in the stack). */
export function furniturePath(pieces: FurniturePiece[], dy = 0): string {
  const parts: string[] = [];
  for (const pc of pieces)
    for (const l of pc.lines) {
      if (!Array.isArray(l.points) || l.points.length < 2) continue;
      parts.push("M " + l.points.map(([x, y]) => `${x} ${y + dy}`).join(" L ") + (l.closed ? " Z" : ""));
    }
  return parts.join(" ");
}

/** D3 round 3 (board PlanLevels, level 2; ui plan rule 5): the library's closed pieces apart from its open lines, so the
 *  closed ones take ui's furniture look (ink lines over a light wash, `st-plan-furniture`) and the open ones its detail
 *  lines (`st-plan-furniture-detail`). */
export function furniturePaths(pieces: FurniturePiece[], dy = 0): { closed: string; open: string } {
  const closed: string[] = [], open: string[] = [];
  for (const pc of pieces)
    for (const l of pc.lines) {
      if (!Array.isArray(l.points) || l.points.length < 2) continue;
      (l.closed ? closed : open).push("M " + l.points.map(([x, y]) => `${x} ${y + dy}`).join(" L ") + (l.closed ? " Z" : ""));
    }
  return { closed: closed.join(" "), open: open.join(" ") };
}

/** SVG path data of segments, shifted down by `dy`. */
export function segsPath(segs: readonly Seg[], dy = 0): string {
  return segs.map((s) => `M ${s.a[0]} ${s.a[1] + dy} L ${s.b[0]} ${s.b[1] + dy}`).join(" ");
}
