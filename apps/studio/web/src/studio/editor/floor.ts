// The floor model (EDITOR.md 1.1, 1.2, 2.8, 2.10; P4): the architect moves the walls between apartments outside, on the
// floor's own world grid (cell (i, j) = [i G, (i+1) G] x [j G, (j+1) G], as `subedit.py` uses it). The floor's map holds
// per cell the region `apartment SEP room`: the room of the apartment's accepted design that fits (its plan cell through
// its brief's canonical frame), `apartment SEP` for an apartment without one (her ring tested at the cell's centre),
// and FIXED (OUT) for cores, corridors and the outside. Walls between apartments are found on the map of apartments only
// (rooms ignored), so a wall between two apartments is one segment even where the rooms behind it change; only they
// move. Their limits are measured on the map of rooms: in every row the squeezed room of the shrinking apartment (or
// the apartment itself without a design) keeps at least one cell, and no room or apartment gets more parts. A move gives
// the band to the growing apartment, each band cell taking the room of its cell next to the old wall in that row (the
// room grows into the band), the shrinking apartment's rooms lose them, and the doors and the entrance of both plans
// settle as inside an apartment (2.1, `doors.ts` settleDoors), a door keeping a direction set by hand (AP30) only while
// it stays where it is (AP60: a door that slides, or the entrance moved along its wall, is automatic again, its
// direction derived where it is drawn). On the floor a hand-set direction is held in world terms (`FloorDoor`), so a
// mirrored frame and a new frame after the move both read it right. Each step compiles to the op the server applies
// (`subedit.apply`: `take`, `type`, `entrance`); the server decides the outlines (`walls_preview`). The rooms that follow:
// `carryOf` gives, for every apartment whose outline changed and whose design fitted, its plan in world cells and world
// metres in the form `walls_save` takes as `carry` (EDITOR.md section 5, `subedit.carry_form`). Nothing is stored here.
// A plan of drawing format 2 (P3 of docs/open_walls.md, H120) keeps its room lines and free-standing walls on the floor
// (`FloorPlan.open`, `walls`, world grid units): a piece meeting the moved wall follows it through the band as the rooms
// do (each band side takes the state of its side next to the old wall in that row), a piece that no longer lies where
// it may (between its two rooms, inside its room) is dropped, and both are named, in the step's notes and in the carry's
// `notes` (`listWords`), never silently.
import { doorGroups, roomNames, stretchSides } from "./cells";
import type { EditBrief, EditPlan, Frame, Stretch, XYg } from "./cells";
import { inRings } from "../canvasDraw";
import { entranceNear, entranceOf, groupHand, handOf, isEntranceFrom, keepHandInPlace, settleDoors, sideAxis, withDetails } from "./doors";
import type { DoorDetails, Hinge, Opens } from "./doors";
import type { FPiece } from "./furniture";
import { G_DEFAULT, OUT, gridToWorld, partsOf, planToWorld, regionAt, roundTo, withRegions } from "./grid";
import type { RegionMap, XY } from "./grid";
import { bandOf, findSegment, fixedWords, hitSegment, limitOf, liveSplits, partsWords, roomWords, segmentsOf } from "./segments";
import type { Hit, Limit, SegRef, Segment, Stop, WallKind } from "./segments";

/** FIXED: cores, corridors and the outside (the same region as off the map). */
export const FIXED = OUT;
/** Between the apartment and the room in a region of the floor's map of rooms. */
export const SEP = "\u0001";
export const regionOf = (apt: string, room = "") => `${apt}${SEP}${room}`;
export const aptOfRegion = (r: string) => {
  const k = r.indexOf(SEP);
  return k < 0 ? r : r.slice(0, k);
};
export const roomOfRegion = (r: string) => {
  const k = r.indexOf(SEP);
  return k < 0 ? "" : r.slice(k + 1);
};

// ── the inputs ──

export type HerPoint = { x: number; y: number };
export type HerEntrance = { a: HerPoint; b: HerPoint; inward?: HerPoint };
/** A unit of a floor as the server holds it (her ExportedUnit: rings in the floor's own frame, metres). */
export type FloorUnitIn = { id: string; rings: HerPoint[][]; typeName?: string | null; entrance?: HerEntrance | null };
export type FloorIn = { floor: number; units: FloorUnitIn[] };
/** An apartment of the subdivision: its id and her unit on its floor (`subdivision.json` `apartments`). */
export type FloorAptIn = { id: string; floor: number; unitId: string };
/** The accepted design of an apartment that fits it (D4): its id, its plan (protocol 4) and its brief (`edits.brief_view`). */
export type FloorDesignIn = { id: string; plan: EditPlan; brief: Pick<EditBrief, "grid_m" | "canonical_frame" | "entrance_wall" | "entrance"> };
export type FloorSource = { floors: FloorIn[]; apartments: FloorAptIn[]; designs?: Record<string, FloorDesignIn | null | undefined>; G?: number };

// ── the state ──

/** The architect's furniture of a plan (EDITOR.md 1.5), its points in world metres. */
export type FloorFurniture = { format: string; rooms: Record<string, FPiece[]> };
/** A door of a plan on the floor: its side's midpoint in world grid units (metres / G), and its direction when set by
 *  hand (AP30, AP60; both details, else neither: automatic) in world terms: `hinge` "high" when the leaf turns on the
 *  end of the opening with the higher world coordinate along its line (x for a door in a horizontal wall, y in a
 *  vertical one), else "low"; `opens` as in the plan. */
export type FloorDoor = { room: string; from: string; at: XY; hinge?: Hinge; opens?: Opens };
/** A room-line side of a plan on the floor (drawing format 2, `open`): the two rooms and its side's midpoint in world
 *  grid units. */
export type FloorOpen = { rooms: [string, string]; at: XY };
/** A side of a free-standing wall of a plan on the floor (drawing format 2, `walls`): its room and its side's midpoint in
 *  world grid units. */
export type FloorFree = { room: string; at: XY };
/** The plan of an apartment whose design fits, in world terms (its cells are the map's): the design it came from, the
 *  legend, the doors, the brief's entrance wall and fixed entrance in world grid units, the architect's furniture in world
 *  metres; `off`: why the plan is not on the floor's map (its frame off the 0.625 m lattice, cells outside its unit). */
export type FloorPlan = {
  design: string;
  legend: Record<string, string>;
  doors: FloorDoor[];
  /** its room lines and free-standing walls (drawing format 2; empty for a plan without them) */
  open: FloorOpen[];
  walls: FloorFree[];
  entranceWall: Stretch[];
  entrance: XY[] | null;
  furniture: FloorFurniture | null;
  off: string | null;
};
export type FloorMap = { floor: number; rooms: RegionMap };
export type FloorAptState = { floor: number; unit: string; type: string | null; entrance: [XY, XY] | null };
/** The editor's state outside: the floors' maps of rooms, the plans that follow, the splits per floor, the apartments. */
export type FloorState = { G: number; floors: FloorMap[]; plans: Record<string, FloorPlan>; splits: Record<string, XY[]>; apts: Record<string, FloorAptState> };

/** One edit as the server applies it (`subedit.apply`; the ops of `walls_preview`, `walls_save` and `walls.json`). */
export type FloorOp =
  | { op: "take"; floor: number; unit: string; cells: [number, number][] }
  | { op: "type"; floor: number; unit: string; type: string }
  | { op: "entrance"; floor: number; unit: string; at: [XY, XY] };

type Stamp = { t?: string; words?: string };
/** The architect's steps outside: move an apartment wall k steps (k > 0 toward larger x for a vertical, larger y for a
 *  horizontal wall), split one, change an apartment's type, move its entrance (2 cell sides on its wall to a core or a
 *  corridor, world metres). */
export type FloorStep = (
  | { op: "move"; floor: number; wall: SegRef; k: number }
  | { op: "split"; floor: number; wall: SegRef; at: number }
  | { op: "type"; apartment: string; type: string }
  | { op: "entrance"; apartment: string; at: [XY, XY] }
) &
  Stamp;

/** A step's result: the new state, the notes to show, whether it changed anything, why it was refused, where a move
 *  stopped, and the op it compiles to (null for a split or a refused step). */
export type FloorOutcome = { state: FloorState; notes: string[]; changed: boolean; refused: string | null; stop?: Stop | null; op: FloorOp | null };

const fkey = (floor: number) => String(floor);
const ckey = (i: number, j: number) => `${i},${j}`;

// ── building the map ──

const ringsXY = (u: FloorUnitIn): XY[][] => (u.rings ?? []).map((r) => r.map((q) => [q.x, q.y] as XY));

/** The world cells whose centre lies in the unit's rings (even-odd). */
export function unitCells(u: FloorUnitIn, G: number = G_DEFAULT): XY[] {
  const rings = ringsXY(u);
  const pts = rings.flat();
  if (!pts.length) return [];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const out: XY[] = [];
  for (let i = Math.floor(Math.min(...xs) / G) - 1; i <= Math.ceil(Math.max(...xs) / G); i++)
    for (let j = Math.floor(Math.min(...ys) / G) - 1; j <= Math.ceil(Math.max(...ys) / G); j++) if (inRings([(i + 0.5) * G, (j + 0.5) * G], rings)) out.push([i, j]);
  return out;
}

const onLattice = (v: number, G: number) => Math.abs(v / G - Math.round(v / G)) < 1e-6;

/** The world cell of a plan cell through the frame (the cell its centre lies in). */
export function worldCellOf(f: Frame, G: number, x: number, y: number): XY {
  const c = gridToWorld(f, G, [x + 0.5, y + 0.5]);
  return [Math.floor(c[0] / G + 1e-9), Math.floor(c[1] / G + 1e-9)];
}

const half = (v: number) => {
  const h = Math.round(v * 2) / 2;
  return Object.is(h, -0) ? 0 : h;
};
/** A point of the plan in grid units in world grid units (on the half grid, as a side midpoint is). */
const worldUnits = (f: Frame, G: number, p: XY): XY => {
  const w = gridToWorld(f, G, p);
  return [half(w[0] / G), half(w[1] / G)];
};

/** A stretch of the brief's entrance wall in world grid units (its sides mapped through the frame). */
function worldStretch(f: Frame, G: number, st: Stretch): Stretch | null {
  const sides = stretchSides(st).map((s) => worldUnits(f, G, s));
  if (!sides.length) return null;
  const horizontal = st.side === "N" || st.side === "S";
  const along = sides.map((s) => (horizontal ? s[0] : s[1]));
  const line = horizontal ? sides[0][1] : sides[0][0];
  const flip: Record<string, Stretch["side"]> = horizontal ? { N: "S", S: "N" } : { E: "W", W: "E" };
  const side = (horizontal ? f.sy : f.sx) < 0 ? flip[st.side] : st.side;
  return { side, line, from: Math.min(...along) - 0.5, to: Math.max(...along) + 0.5 };
}

/** The editor's state of a subdivision's floors: the map of rooms of every floor and the plans of the apartments whose
 *  accepted design fits (`designs`, the page passes only those). */
export function startFloor(src: FloorSource): FloorState {
  const G = src.G ?? G_DEFAULT;
  const byUnit = new Map(src.apartments.map((a) => [`${a.floor}/${a.unitId}`, a.id]));
  const apts: Record<string, FloorAptState> = {};
  const plans: Record<string, FloorPlan> = {};
  const floors: FloorMap[] = [];
  const splits: Record<string, XY[]> = {};
  for (const fl of src.floors) {
    const cells: [number, number, string][] = [];
    const own = new Map<string, XY[]>();
    for (const u of fl.units) {
      const apt = byUnit.get(`${fl.floor}/${u.id}`) ?? u.id;
      const e = u.entrance ? ([[u.entrance.a.x, u.entrance.a.y], [u.entrance.b.x, u.entrance.b.y]] as [XY, XY]) : null;
      apts[apt] = { floor: fl.floor, unit: u.id, type: u.typeName ?? null, entrance: e };
      const cs = unitCells(u, G);
      own.set(apt, cs);
      for (const [i, j] of cs) cells.push([i, j, regionOf(apt)]);
    }
    // the floor's cells with a margin of one FIXED cell all round
    const b = boxOf(cells.map((c) => [c[0], c[1]] as XY));
    const blank: RegionMap = { x0: b.i0 - 1, y0: b.j0 - 1, w: b.w + 2, h: b.h + 2, cells: new Array((b.w + 2) * (b.h + 2)).fill(FIXED) };
    let rooms = withRegions(blank, cells);
    // the rooms of the designs that fit, through their frames
    const roomCells: [number, number, string][] = [];
    for (const [apt, cs] of own) {
      const d = src.designs?.[apt];
      if (!d) continue;
      const p = planOnFloor(d, G, new Set(cs.map(([i, j]) => ckey(i, j))));
      plans[apt] = p.plan;
      if (!p.plan.off) for (const [i, j, ch] of p.cells) roomCells.push([i, j, regionOf(apt, ch)]);
    }
    rooms = withRegions(rooms, roomCells);
    floors.push({ floor: fl.floor, rooms });
    splits[fkey(fl.floor)] = [];
  }
  return { G, floors, plans, splits, apts };
}

/** A design's plan on the floor: its cells as world cells, its doors and entrance wall in world grid units, the architect's
 *  furniture in world metres; `off` when its frame is off the 0.625 m lattice or its cells differ from the unit's. */
function planOnFloor(d: FloorDesignIn, G: number, unit: Set<string>): { plan: FloorPlan; cells: [number, number, string][] } {
  const f = d.brief.canonical_frame;
  const legend = { ...d.plan.legend };
  const empty: FloorPlan = { design: d.id, legend, doors: [], open: [], walls: [], entranceWall: [], entrance: null, furniture: null, off: null };
  if (!f) return { plan: { ...empty, off: "its brief has no canonical frame" }, cells: [] };
  if (!onLattice(f.ox, G) || !onLattice(f.oy, G)) return { plan: { ...empty, off: "its plan is not on the floor's 0.625 m grid" }, cells: [] };
  const cells: [number, number, string][] = [];
  const H = d.plan.grid.length;
  d.plan.grid.forEach((row, r) => {
    const y = H - 1 - r;
    Array.from(row).forEach((ch, x) => {
      if (ch === "#" || ch === ".") return;
      const [i, j] = worldCellOf(f, G, x, y);
      cells.push([i, j, ch]);
    });
  });
  const seen = new Set(cells.map(([i, j]) => ckey(i, j)));
  const outside = cells.filter(([i, j]) => !unit.has(ckey(i, j))).length;
  const missing = [...unit].filter((k) => !seen.has(k)).length;
  const off = outside || missing ? `its plan does not cover its outline (${outside} cell(s) outside, ${missing} without a room)` : null;
  const det = worldDetails(d.plan, f);
  const doors = (d.plan.doors ?? []).map((x, i) => floorDoor(x.room, x.from, worldUnits(f, G, x.at as XY), det[i] ?? null));
  const listed = (k: "open" | "walls"): Record<string, unknown>[] => (Array.isArray(d.plan[k]) ? (d.plan[k] as Record<string, unknown>[]) : []);
  const open: FloorOpen[] = listed("open").map((e) => ({ rooms: [...(e.rooms as [string, string])] as [string, string], at: worldUnits(f, G, e.at as XY) }));
  const walls: FloorFree[] = listed("walls").map((e) => ({ room: e.room as string, at: worldUnits(f, G, e.at as XY) }));
  const entranceWall = (d.brief.entrance_wall ?? []).map((st) => worldStretch(f, G, st)).filter((s): s is Stretch => !!s);
  const entrance = d.brief.entrance && d.brief.entrance.length ? d.brief.entrance.map((s) => worldUnits(f, G, s as XY)) : null;
  const fu = d.plan.furniture as FloorFurniture | undefined | null;
  const furniture =
    fu && typeof fu === "object" && fu.rooms
      ? { format: fu.format, rooms: Object.fromEntries(Object.entries(fu.rooms).map(([ch, ps]) => [ch, ps.map((pc) => mapPoints(pc, (q) => planToWorld(f, q)))])) }
      : null;
  return { plan: { design: d.id, legend, doors, open, walls, entranceWall, entrance, furniture, off }, cells: off ? [] : cells };
}

/** A door entry on the floor with its direction set by hand (both details), or automatic (null: neither). */
const floorDoor = (room: string, from: string, at: XY, det: DoorDetails | null): FloorDoor => withDetails({ room, from, at }, det) as FloorDoor;

/** The hand-set direction of every door entry of a plan in world terms (`FloorDoor`; null where automatic): each door's
 *  own (its entry at the low end counting), the hinge turned to the other end where the frame mirrors the axis the door
 *  runs along (`sy` -1 for a door in a vertical wall, `sx` -1 in a horizontal one): the plan's low end lies at the
 *  world's high end there. */
export function worldDetails(plan: EditPlan, f: Frame): (DoorDetails | null)[] {
  const out: (DoorDetails | null)[] = [];
  for (const g of doorGroups(plan)) {
    const det = groupHand(plan, g);
    const mirrored = (sideAxis(g.sides[0]) === "v" ? f.sy : f.sx) < 0;
    for (const i of g.idx) out[i] = det && mirrored ? { ...det, hinge: det.hinge === "high" ? "low" : "high" } : det;
  }
  return out;
}

const mapPoints = (pc: FPiece, fn: (q: XY) => XY): FPiece => ({
  ...pc,
  lines: pc.lines.map((l) => ({ ...l, points: l.points.map((q) => fn(q).map((v) => roundTo(v, 3)) as XY) })),
});

// ── the two maps of a floor ──

export function floorMapOf(state: FloorState, floor: number): FloorMap {
  const fm = state.floors.find((f) => f.floor === floor);
  if (!fm) throw new Error(`the subdivision has no floor ${floor}`);
  return fm;
}

/** The map of apartments of a floor (rooms ignored). */
export function aptMapOf(rooms: RegionMap): RegionMap {
  return { ...rooms, cells: rooms.cells.map(aptOfRegion) };
}

/** The kind of a wall on the floor: two apartments (movable), or an apartment and FIXED. */
export const floorKindOf = (low: string, high: string): WallKind => (low !== FIXED && high !== FIXED ? "apartment" : "fixed");

/** The segments of a floor: on its map of apartments, with its splits. */
export function floorSegments(state: FloorState, floor: number): Segment[] {
  const fm = floorMapOf(state, floor);
  return segmentsOf(aptMapOf(fm.rooms), state.splits[fkey(floor)] ?? [], floorKindOf);
}

/** The world cells of an apartment on the map. */
export function aptCells(rooms: RegionMap, apt: string): XY[] {
  const out: XY[] = [];
  for (let j = 0; j < rooms.h; j++) for (let i = 0; i < rooms.w; i++) if (aptOfRegion(rooms.cells[j * rooms.w + i]) === apt) out.push([rooms.x0 + i, rooms.y0 + j]);
  return out;
}

const caseOf = (n: string) => (n === n.toUpperCase() ? n : n.toLowerCase());

/** The words of a region of the map of rooms: "the WC of F2-04", "the bedroom 2 of F2-04", or "F2-04" without a design. */
export function regionWords(state: FloorState, rooms: RegionMap): (region: string) => string {
  const names = new Map<string, Record<string, string>>();
  return (r) => {
    if (r === FIXED) return "the core, a corridor or the outside";
    const apt = aptOfRegion(r);
    const ch = roomOfRegion(r);
    const plan = state.plans[apt];
    if (!ch || !plan) return apt;
    if (!names.has(apt)) names.set(apt, roomNames(localPlan(state, rooms, apt).plan));
    return `the ${caseOf(names.get(apt)![ch] ?? plan.legend[ch] ?? ch)} of ${apt}`;
  };
}

// ── a plan in a grid of its own (world-aligned) ──

type Box = { i0: number; j0: number; w: number; h: number };

function boxOf(cells: readonly XY[]): Box {
  if (!cells.length) return { i0: 0, j0: 0, w: 1, h: 1 };
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  const i0 = Math.min(...xs);
  const j0 = Math.min(...ys);
  return { i0, j0, w: Math.max(...xs) - i0 + 1, h: Math.max(...ys) - j0 + 1 };
}

/** An apartment's plan in a grid of its own, aligned to the floor (frame {sx 1, sy 1, ox i0 G, oy j0 G}), with a brief
 *  of that grid: what the plan editor's functions and the drawing (`editDrawing`) read. A cell of the apartment without
 *  a room is `.`. `box`: the grid's world cells (default: the apartment's cells). */
export function localPlan(state: FloorState, rooms: RegionMap, apt: string, box?: Box): { plan: EditPlan; brief: EditBrief; box: Box } {
  const G = state.G;
  const b = box ?? boxOf(aptCells(rooms, apt));
  const p = state.plans[apt];
  const grid: string[] = [];
  for (let y = b.h - 1; y >= 0; y--) {
    let row = "";
    for (let x = 0; x < b.w; x++) {
      const r = regionAt(rooms, b.i0 + x, b.j0 + y);
      row += aptOfRegion(r) === apt ? roomOfRegion(r) || "." : "#";
    }
    grid.push(row);
  }
  const at = (q: XY): XYg => [q[0] - b.i0, q[1] - b.j0];
  const doors = (p?.doors ?? []).map((d) => ({ ...d, at: at(d.at) }));   // the details kept: this grid is world-aligned
  const shift = (st: Stretch): Stretch =>
    st.side === "N" || st.side === "S" ? { ...st, line: st.line - b.j0, from: st.from - b.i0, to: st.to - b.i0 } : { ...st, line: st.line - b.i0, from: st.from - b.j0, to: st.to - b.j0 };
  const plan: EditPlan = { grid, legend: { ...(p?.legend ?? {}) }, doors };
  if (p?.open?.length) plan.open = p.open.map((e) => ({ rooms: [...e.rooms], at: at(e.at) }));
  if (p?.walls?.length) plan.walls = p.walls.map((e) => ({ room: e.room, at: at(e.at) }));
  const brief: EditBrief = {
    id: null,
    grid_m: G,
    rows: grid.map((r) => r.replace(/[^#]/g, ".")),
    entrance_wall: (p?.entranceWall ?? []).map(shift),
    entrance: p?.entrance ? p.entrance.map(at) : null,
    default_entrance: null,
    canonical_frame: { sx: 1, sy: 1, ox: b.i0 * G, oy: b.j0 * G },
  };
  return { plan, brief, box: b };
}

// ── limits ──

const BAND = "\u0000band";

/** How far an apartment wall can move in direction `dir` (+1 toward larger x or y): measured on the map of rooms (in
 *  every row the squeezed room of the shrinking apartment, or the apartment without a design, keeps at least one cell
 *  next to the band, and none of them gets more parts), and the shrinking apartment never falls into parts. */
export function floorLimit(state: FloorState, floor: number, s: Segment, dir: 1 | -1): Limit {
  const fm = floorMapOf(state, floor);
  const apts = aptMapOf(fm.rooms);
  if (!s.movable) return { k: 0, stop: { why: "fixed", region: "", row: null, words: fixedWords(s) } };
  const lim = limitOf(apts, s, dir, { G: state.G, name: regionWords(state, fm.rooms), depthMap: fm.rooms });
  const shrinker = dir > 0 ? s.high : s.low;
  const p0 = partsOf(apts, shrinker);
  for (let k = 1; k <= lim.k; k++) {
    const moved = withRegions(apts, bandOf(s, dir * k).map(([x, y]) => [x, y, BAND] as [number, number, string]));
    const p = partsOf(moved, shrinker);
    if (p > p0) return { k: k - 1, stop: { why: "parts", region: shrinker, row: null, words: `${shrinker} would fall into ${partsWords(p)}` } };
  }
  return lim;
}

export function floorLimits(state: FloorState, floor: number, s: Segment): { plus: Limit; minus: Limit } {
  return { plus: floorLimit(state, floor, s, 1), minus: floorLimit(state, floor, s, -1) };
}

/** The apartment wall nearest to a world point (metres) within `tolM` metres; the fixed walls are found too (they say
 *  why they do not move). */
export function hitFloor(state: FloorState, floor: number, p: XY, tolM: number): Hit | null {
  return hitSegment(floorSegments(state, floor), [p[0] / state.G, p[1] / state.G], tolM, state.G);
}

// ── the steps ──

const same = (state: FloorState, refused: string | null = null): FloorOutcome => ({ state, notes: [], changed: false, refused, op: null });

/** The cells of the band of a move, each with the region it takes: the room of the growing apartment's cell next to the
 *  old wall in its row (the room grows into the band). */
export function bandRegions(rooms: RegionMap, s: SegRef, k: number): [number, number, string][] {
  const src = (r: number): string => (s.axis === "v" ? regionAt(rooms, k > 0 ? s.line - 1 : s.line, r) : regionAt(rooms, r, k > 0 ? s.line - 1 : s.line));
  return bandOf(s, k).map(([x, y]) => [x, y, src(s.axis === "v" ? y : x)] as [number, number, string]);
}

/** The cells beside a side written by its midpoint in world grid units (protocol 3.1), or null. */
function sideCellsW(at: XY): [XY, XY] | null {
  const [u, v] = at;
  if (Number.isInteger(u) && Math.abs(v - Math.floor(v) - 0.5) < 1e-9) return [[u - 1, Math.floor(v)], [u, Math.floor(v)]];
  if (Number.isInteger(v) && Math.abs(u - Math.floor(u) - 0.5) < 1e-9) return [[Math.floor(u), v - 1], [Math.floor(u), v]];
  return null;
}
const akey = (at: XY) => `${at[0]},${at[1]}`;

/** An apartment's room lines and free-standing walls after its cells changed (P3, H120). With the move that changed
 *  them (`move`: the wall `s` moved `k` steps), the growing apartment's band takes, side by side, the state of the side
 *  next to the old wall in that row (as each band cell takes the room of its cell there): a room line or a free wall
 *  that meets the moved wall follows it through the band. Then every piece is kept only where it may lie: a room line
 *  between its two rooms of this apartment, a free wall inside its room; the others (in the band the apartment lost, on
 *  its new outline, between rooms it no longer separates) are dropped. */
function settleLists(p: FloorPlan, after: RegionMap, apt: string, move?: { s: SegRef; k: number }): { open: FloorOpen[]; walls: FloorFree[] } {
  const roomOf = (m: RegionMap, c: XY): string | null => {
    const r = regionAt(m, c[0], c[1]);
    return aptOfRegion(r) === apt && roomOfRegion(r) ? roomOfRegion(r) : null;
  };
  const open = new Map<string, FloorOpen>((p.open ?? []).map((e) => [akey(e.at), e]));
  const walls = new Map<string, FloorFree>((p.walls ?? []).map((e) => [akey(e.at), e]));
  if (move && (open.size || walls.size)) {
    const { s, k } = move;
    const band = bandOf(s, k);
    const grows = band.some((c) => roomOf(after, c) !== null);
    if (grows) {
      const src = k > 0 ? s.line - 1 : s.line;            // the column (or row) of cells next to the old wall
      const sides = new Map<string, { at: XY; from: XY }>();
      for (const [x, y] of band) {
        if (s.axis === "v") for (const Y of [y, y + 1]) sides.set(akey([x + 0.5, Y]), { at: [x + 0.5, Y], from: [src + 0.5, Y] });
        else for (const X of [x, x + 1]) sides.set(akey([X, y + 0.5]), { at: [X, y + 0.5], from: [X, src + 0.5] });
      }
      for (const { at, from } of sides.values()) {
        const o = open.get(akey(from));
        const w = walls.get(akey(from));
        if (o && !open.has(akey(at))) open.set(akey(at), { rooms: [...o.rooms] as [string, string], at });
        else if (w && !walls.has(akey(at))) walls.set(akey(at), { room: w.room, at });
      }
    }
  }
  const keepOpen = [...open.values()].filter((e) => {
    const cs = sideCellsW(e.at);
    const ra = cs && roomOf(after, cs[0]);
    const rb = cs && roomOf(after, cs[1]);
    return !!ra && !!rb && ra !== rb && [ra, rb].sort().join() === [...e.rooms].sort().join();
  });
  const keepFree = [...walls.values()].filter((e) => {
    const cs = sideCellsW(e.at);
    return !!cs && roomOf(after, cs[0]) === e.room && roomOf(after, cs[1]) === e.room;
  });
  const order = (a: { at: XY }, b: { at: XY }) => a.at[0] - b.at[0] || a.at[1] - b.at[1];
  return { open: keepOpen.sort(order), walls: keepFree.sort(order) };
}

/** The words of what the lists of a plan did between two of its states (`before`, `now`), by the rooms' names in
 *  `names` (the plan before): "the room line between the kitchen and the living room follows the moved wall (0.63 m
 *  longer)", "... is 0.63 m shorter: its piece where the wall moved dropped", "... dropped: no place left for it", and
 *  the same of "the free-standing wall in the living room"; none where nothing changed. */
export function listWords(before: Pick<FloorPlan, "open" | "walls">, now: Pick<FloorPlan, "open" | "walls">, names: EditPlan): string[] {
  const w = roomWords(names);
  const count = <T,>(xs: readonly T[] | undefined, key: (x: T) => string) => {
    const m = new Map<string, number>();
    for (const x of xs ?? []) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
    return m;
  };
  const len = (n: number) => `${Math.round(n * G_DEFAULT * 100) / 100} m`;
  const out: string[] = [];
  const say = (what: string, a: number, b: number) => {
    if (b > a) out.push(`${what} follows the moved wall (${len(b - a)} longer)`);
    else if (b === 0 && a > 0) out.push(`${what} dropped: no place left for it`);
    else if (b < a) out.push(`${what} is ${len(a - b)} shorter: its piece where the wall moved dropped`);
  };
  const pair = (e: FloorOpen) => [...e.rooms].sort().join("\u0000");
  const ob = count(before.open, pair);
  const on = count(now.open, pair);
  for (const k of [...new Set([...ob.keys(), ...on.keys()])].sort()) {
    const [x, y] = k.split("\u0000");
    say(`the room line between ${w(x)} and ${w(y)}`, ob.get(k) ?? 0, on.get(k) ?? 0);
  }
  const fb = count(before.walls, (e: FloorFree) => e.room);
  const fn = count(now.walls, (e: FloorFree) => e.room);
  for (const k of [...new Set([...fb.keys(), ...fn.keys()])].sort()) say(`the free-standing wall in ${w(k)}`, fb.get(k) ?? 0, fn.get(k) ?? 0);
  return out;
}

/** The doors and the entrance of an apartment's plan settled after its cells changed (2.1): doors no longer between
 *  their two rooms slide along their line or are dropped and named; the entrance moves along its entrance wall when its
 *  inside cells no longer belong to one room. */
function settlePlan(state: FloorState, before: RegionMap, after: RegionMap, apt: string, move?: { s: SegRef; k: number }): { plan: FloorPlan; notes: string[] } {
  const p0 = state.plans[apt];
  const box = boxOf([...aptCells(before, apt), ...aptCells(after, apt)]);
  const b = localPlan(state, before, apt, box);
  const lists = settleLists(p0, after, apt, move);
  const p: FloorPlan = { ...p0, ...lists };
  const listNotes = listWords(p0, p, b.plan);
  const a = localPlan({ ...state, plans: { ...state.plans, [apt]: p } }, after, apt, box);
  const st = settleDoors(a.plan, b.plan, b.brief);
  let plan = keepHandInPlace(b.plan, st.plan);
  let notes = [...st.notes, ...listNotes];
  // Outside, the band can take the cells inside the entrance, so that it would lie outside its apartment (also one
  // that did not open into one room before): it moves along its entrance wall to the nearest place inside one room,
  // with its width, else 2 sides (an entrance's width, 2.6); with no such place it stays and the page says so.
  const e = entranceOf(plan);
  if (e.idx.length && e.rooms.some((r) => r === null)) {
    const n = e.sides.length;
    const mid: XY = [(e.sides[0][0] + e.sides[n - 1][0]) / 2, (e.sides[0][1] + e.sides[n - 1][1]) / 2];
    const near = entranceNear(plan, a.brief, mid, n) ?? (n > 2 ? entranceNear(plan, a.brief, mid, 2) : null);
    notes = notes.filter((x) => !x.startsWith("the entrance"));
    if (near) {
      const from = plan.doors[e.idx[0]].from;
      // moved along its wall: automatic again (AP60)
      plan = { ...plan, doors: [...plan.doors.filter((d) => !isEntranceFrom(d.from)), ...near.sides.map((s) => ({ room: near.room, from, at: [s[0], s[1]] as XYg }))] };
      const k = near.sides.length;
      notes.push(`the entrance moved along the entrance wall into the ${caseOf(roomNames(plan)[near.room] ?? plan.legend[near.room] ?? near.room)}${k !== n ? `, now ${k} sides wide` : ""}`);
    } else notes.push(`the entrance now lies partly outside the apartment: no place for it on its entrance wall inside one room`);
  }
  const doors = plan.doors.map((d) => floorDoor(d.room, d.from, [d.at[0] + box.i0, d.at[1] + box.j0], handOf(d)));
  return { plan: { ...p, legend: { ...plan.legend }, doors }, notes: notes.map((x) => `${apt}: ${x}`) };
}

/** Move an apartment wall `k` steps: refused beyond its limit with the reason; the band goes to the growing apartment,
 *  its rooms growing into it; the plans of both settle; compiled to `{op: "take", floor, unit: <growing>, cells}`. */
export function moveFloorWall(state: FloorState, floor: number, ref: SegRef, k: number): FloorOutcome {
  const fm = state.floors.find((f) => f.floor === floor);
  if (!fm) return same(state, `the subdivision has no floor ${floor}`);
  const s = findSegment(floorSegments(state, floor), ref);
  if (!s) return same(state, "this wall is no longer there");
  if (!s.movable) return same(state, fixedWords(s));
  const n = Math.trunc(k);
  if (!n) return same(state);
  const lim = floorLimit(state, floor, s, n > 0 ? 1 : -1);
  if (Math.abs(n) > lim.k) return { ...same(state, lim.stop.words), stop: lim.stop };
  const grower = n > 0 ? s.low : s.high;
  const shrinker = n > 0 ? s.high : s.low;
  const band = bandRegions(fm.rooms, s, n);
  const rooms = withRegions(fm.rooms, band);
  const floors = state.floors.map((f) => (f.floor === floor ? { floor, rooms } : f));
  const plans = { ...state.plans };
  const notes: string[] = [];
  for (const apt of [grower, shrinker]) {
    if (!plans[apt] || plans[apt].off) continue;
    const r = settlePlan(state, fm.rooms, rooms, apt, { s, k: n });
    plans[apt] = r.plan;
    notes.push(...r.notes);
  }
  const splits = { ...state.splits, [fkey(floor)]: liveSplits(aptMapOf(rooms), state.splits[fkey(floor)] ?? []) };
  const unit = state.apts[grower]?.unit ?? grower;
  const cells = band.map(([x, y]) => [x, y] as [number, number]);
  return { state: { ...state, floors, plans, splits }, notes, changed: true, refused: null, stop: null, op: { op: "take", floor, unit, cells } };
}

/** The grid points where an apartment wall can be split: strictly inside it (no doors lie on apartment walls). */
export const floorSplitPoints = (s: SegRef): number[] => Array.from({ length: Math.max(0, s.to - s.from - 1) }, (_, i) => s.from + 1 + i);

/** Split an apartment wall at the grid point nearest to `at` (along it; the lower one on a tie). */
export function splitFloorWall(state: FloorState, floor: number, ref: SegRef, at: number): FloorOutcome {
  const s = findSegment(floorSegments(state, floor), ref);
  if (!s) return same(state, "this wall is no longer there");
  if (!s.movable) return same(state, fixedWords(s));
  let best: number | null = null;
  for (const t of floorSplitPoints(s)) if (best === null || Math.abs(t - at) < Math.abs(best - at) - 1e-9) best = t;
  if (best === null) return same(state, "no place to split this wall (too short)");
  const p: XY = s.axis === "v" ? [s.line, best] : [best, s.line];
  const key = fkey(floor);
  return { state: { ...state, splits: { ...state.splits, [key]: [...(state.splits[key] ?? []), p] } }, notes: [], changed: true, refused: null, op: null };
}

const samePlace = (a: [XY, XY] | null, b: [XY, XY]) => {
  if (!a) return false;
  const k = (q: XY) => `${Math.round(q[0] * 1000)},${Math.round(q[1] * 1000)}`;
  return [k(a[0]), k(a[1])].sort().join(" ") === [k(b[0]), k(b[1])].sort().join(" ");
};

/** One step applied to the state. */
export function applyFloor(state: FloorState, step: FloorStep): FloorOutcome {
  switch (step.op) {
    case "move":
      return moveFloorWall(state, step.floor, step.wall, step.k);
    case "split":
      return splitFloorWall(state, step.floor, step.wall, step.at);
    case "type": {
      const a = state.apts[step.apartment];
      if (!a) return same(state, `no apartment ${step.apartment}`);
      if (a.type === step.type) return same(state, `${step.apartment} is a ${step.type} already`);
      return {
        state: { ...state, apts: { ...state.apts, [step.apartment]: { ...a, type: step.type } } },
        notes: [],
        changed: true,
        refused: null,
        op: { op: "type", floor: a.floor, unit: a.unit, type: step.type },
      };
    }
    case "entrance": {
      const a = state.apts[step.apartment];
      if (!a) return same(state, `no apartment ${step.apartment}`);
      const at: [XY, XY] = [[step.at[0][0], step.at[0][1]], [step.at[1][0], step.at[1][1]]];
      if (samePlace(a.entrance, at)) return same(state, `the entrance of ${step.apartment} is there already`);
      return {
        state: { ...state, apts: { ...state.apts, [step.apartment]: { ...a, entrance: at } } },
        notes: [],
        changed: true,
        refused: null,
        op: { op: "entrance", floor: a.floor, unit: a.unit, at },
      };
    }
  }
}

// ── the history: steps replayed, compiled to the server's ops ──

/** The steps replayed from the start state: the state after them, the ops they compile to (in order) with the step
 *  each came from, and the steps that no longer apply (refused, with the reason; they compile to nothing). */
export function replayFloor(start: FloorState, steps: readonly FloorStep[]): { state: FloorState; ops: FloorOp[]; opStep: number[]; refused: { step: number; why: string }[]; notes: string[] } {
  let state = start;
  const ops: FloorOp[] = [];
  const opStep: number[] = [];
  const refused: { step: number; why: string }[] = [];
  let notes: string[] = [];
  steps.forEach((st, i) => {
    const r = applyFloor(state, st);
    if (r.refused) refused.push({ step: i, why: r.refused });
    state = r.state;
    if (r.op) {
      ops.push(r.op);
      opStep.push(i);
    }
    notes = r.notes;
  });
  return { state, ops, opStep, refused, notes };
}

/** The steps without those whose ops the server refused (`refusedOps`: indices into the compiled list) and without the
 *  steps that then no longer apply, each dropped one named with its reason. */
export function dropRefused(start: FloorState, steps: readonly FloorStep[], refusedOps: readonly number[], why: Record<number, string> = {}): { steps: FloorStep[]; dropped: { step: FloorStep; why: string }[] } {
  const first = replayFloor(start, steps);
  const out = new Set(refusedOps.map((n) => first.opStep[n]).filter((i) => i !== undefined));
  const dropped: { step: FloorStep; why: string }[] = [];
  refusedOps.forEach((n) => {
    const i = first.opStep[n];
    if (i !== undefined) dropped.push({ step: steps[i], why: why[n] ?? "refused by the server" });
  });
  let kept = steps.filter((_, i) => !out.has(i));
  for (;;) {
    const r = replayFloor(start, kept);
    if (!r.refused.length) break;
    const bad = new Set(r.refused.map((x) => x.step));
    r.refused.forEach((x) => dropped.push({ step: kept[x.step], why: x.why }));
    kept = kept.filter((_, i) => !bad.has(i));
  }
  return { steps: kept, dropped };
}

// ── the rooms that follow: the carry of a walls save ──

/** One apartment's plan after the moved walls as `walls_save` takes it (`subedit.carry_form`): the design it came from,
 *  the legend, the cells as world cells [i, j, char] (by i, then j), the doors at their side's midpoint in world metres
 *  with a direction set by hand in world terms (`FloorDoor`: both details, `hinge` "high" at the higher world coordinate
 *  along the wall; none where automatic; the server turns them into the new brief's frame, `subedit.carried_plan`),
 *  The architect's furniture in world metres (when they placed any). */
export type Carried = {
  from: string;
  legend: Record<string, string>;
  cells: [number, number, string][];
  doors: { room: string; from: string; at: XY; hinge?: Hinge; opens?: Opens }[];
  furniture?: FloorFurniture;
  /** drawing format 2 (P3): its room lines and free-standing walls at their side's midpoint in world metres, and the
   *  words of what they did through the moves (`listWords`), which the server keeps with the carried design */
  open?: { rooms: [string, string]; at: XY }[];
  walls?: { room: string; at: XY }[];
  notes?: string[];
};
export type CarryResult = { carry: Record<string, Carried>; notCarried: { apartment: string; why: string }[] };

const sameCells = (a: readonly XY[], b: readonly XY[]) => {
  if (a.length !== b.length) return false;
  const s = new Set(a.map(([i, j]) => ckey(i, j)));
  return b.every(([i, j]) => s.has(ckey(i, j)));
};

/** The carry of a walls save (EDITOR.md 2.8, section 5): for every apartment whose cells changed between `start` and
 *  `now` and whose design fitted, its plan in world cells and world metres. Not carried (named, its design shows faded
 *  as before): a plan not on the floor's map, a cell of the apartment without a room, and, when the server's preview
 *  of the new outlines is given (`previewed`, its floors' units), an apartment whose new ring does not cover exactly
 *  the moved cells (an edge off the 0.625 m grid). */
export function carryOf(start: FloorState, now: FloorState, previewed?: readonly FloorIn[] | null): CarryResult {
  const carry: Record<string, Carried> = {};
  const notCarried: { apartment: string; why: string }[] = [];
  const G = now.G;
  for (const fm of now.floors) {
    const before = floorMapOf(start, fm.floor).rooms;
    const pv = previewed?.find((f) => f.floor === fm.floor) ?? null;
    const apts = Object.keys(now.apts).filter((a) => now.apts[a].floor === fm.floor).sort();
    for (const apt of apts) {
      const cs = aptCells(fm.rooms, apt);
      if (sameCells(aptCells(before, apt), cs)) continue;
      const p = now.plans[apt];
      if (!p) continue;
      if (p.off) {
        notCarried.push({ apartment: apt, why: p.off });
        continue;
      }
      const cells: [number, number, string][] = cs.map(([i, j]) => [i, j, roomOfRegion(regionAt(fm.rooms, i, j))] as [number, number, string]);
      const empty = cells.filter((c) => !c[2]).length;
      if (empty) {
        notCarried.push({ apartment: apt, why: `${empty} cell${empty === 1 ? "" : "s"} of its new outline ${empty === 1 ? "has" : "have"} no room` });
        continue;
      }
      if (pv) {
        const u = pv.units.find((x) => x.id === now.apts[apt].unit);
        if (u && !sameCells(unitCells(u, G), cs)) {
          notCarried.push({ apartment: apt, why: "its new outline is not the moved cells (an edge off the 0.625 m grid)" });
          continue;
        }
      }
      cells.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const present = new Set(cells.map((c) => c[2]));
      const legend: Record<string, string> = {};
      for (const [k, v] of Object.entries(p.legend)) if (present.has(k)) legend[k] = v;
      const doors = p.doors.map((d) => floorDoor(d.room, d.from, [roundTo(d.at[0] * G, 4), roundTo(d.at[1] * G, 4)], handOf(d)));
      const c: Carried = { from: p.design, legend, cells, doors };
      const metres = (q: XY): XY => [roundTo(q[0] * G, 4), roundTo(q[1] * G, 4)];
      if (p.open?.length) c.open = p.open.map((e) => ({ rooms: [...e.rooms] as [string, string], at: metres(e.at) }));
      if (p.walls?.length) c.walls = p.walls.map((e) => ({ room: e.room, at: metres(e.at) }));
      const p0 = start.plans[apt];
      if (p0) {
        const words = listWords(p0, p, localPlan(start, before, apt).plan);
        if (words.length) c.notes = words;
      }
      if (p.furniture) {
        const rooms = Object.fromEntries(Object.entries(p.furniture.rooms).filter(([ch]) => ch in legend));
        if (Object.keys(rooms).length) c.furniture = { format: p.furniture.format, rooms };
      }
      carry[apt] = c;
    }
  }
  return { carry, notCarried };
}

/** The apartments whose cells differ between two states (their outlines changed). */
export function changedApartments(start: FloorState, now: FloorState): string[] {
  const out: string[] = [];
  for (const fm of now.floors) {
    const before = floorMapOf(start, fm.floor).rooms;
    for (const apt of Object.keys(now.apts).filter((a) => now.apts[a].floor === fm.floor).sort())
      if (!sameCells(aptCells(before, apt), aptCells(fm.rooms, apt))) out.push(apt);
  }
  return out;
}
