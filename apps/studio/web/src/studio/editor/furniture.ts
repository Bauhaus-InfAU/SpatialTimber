// Furniture in the editor (EDITOR.md 1.4, 1.5, 2.7). The furniture program places the pieces of each room; the architect
// places them per room: the first time they touch a piece of a room, every piece the program placed there is copied into
// the plan (`take`, carried in the step so a replay gives the same pieces) and is their from then on. Their pieces are kept
// in the plan as the optional part `furniture` = {format: "stc-plan-furniture@1", rooms: {<char>: [{name, lines}]}} in
// the plan's metres (x right, y up, grid point (i, j) at (i G, j G)), only the rooms they placed. Pieces move (snapped to
// 0.05 m, then a side of the box within 0.15 m of a wall of its room flush to the wall's face on the room's side: half
// a panel from the grid line, the brief's `panel_m` the walls are drawn with, the facade's too; a room line on its
// line; H148), turn by 90 degrees and flip as seen on the screen (turned into the plan's frame through sx, sy), are
// removed, or go back to the program's for their room. A move saved before H148 (no `snap: "face"`) replays to the
// centre lines as it was made. Flags: a piece of their crossing a wall of its room (past a face into a panel as drawn),
// overlapping another piece's box by more than 0.01 m², or standing in a door's swing (hinged on the wall's face).
import { charAt, isRoom } from "./cells";
import type { EditPlan, Frame } from "./cells";
import { impliedOpenSides, swingsOf } from "./doors";
import { DOOR_DRAWN_M } from "../look";
import { PANEL_M } from "../plan2";
import type { DoorWidths } from "../settings";
import type { Swing } from "./doors";
import { G_DEFAULT, aptMap, regionAt, roundTo, sideKeyOf, worldToPlan } from "./grid";
import type { RegionMap, XY } from "./grid";
import { unchanged } from "./move";
import type { Ctx, EditorState, Outcome } from "./ops";
import { roomWords } from "./segments";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { EDITOR_OPS } from "../../texts/editorOps";

const tx = () => textsIn(EDITOR_OPS);

export const FURNITURE_FORMAT = "stc-plan-furniture@1";
export const SNAP_M = 0.05;
export const FLUSH_M = 0.15;
export const OVERLAP_M2 = 0.01;
const EPS = 0.01;

export type FLine = { closed: boolean; points: XY[] };
export type FPiece = { name: string; lines: FLine[] };
/** A piece of the program's placement with the room character under the centre of its box (null: none). */
export type ProgramPiece = FPiece & { room: string | null };
export type PlanFurniture = { format: string; rooms: Record<string, FPiece[]> };

const clonePiece = (p: FPiece): FPiece => ({ name: p.name, lines: p.lines.map((l) => ({ closed: !!l.closed, points: l.points.map((q) => [q[0], q[1]] as XY) })) });
export const clonePieces = (ps: readonly FPiece[]): FPiece[] => ps.map(clonePiece);

/** The architect's rooms of the plan (char -> their pieces), or null when they placed none. */
export function furnitureRooms(plan: EditPlan): Record<string, FPiece[]> | null {
  const f = plan.furniture as PlanFurniture | undefined;
  return f && typeof f === "object" && f.rooms && typeof f.rooms === "object" ? f.rooms : null;
}

/** The plan with the architect's rooms set; without any the part is left out (the plan as without furniture). */
export function withFurniture(plan: EditPlan, rooms: Record<string, FPiece[]>): EditPlan {
  const out: EditPlan = { ...plan };
  if (!Object.keys(rooms).length) {
    delete out.furniture;
    return out;
  }
  out.furniture = { format: FURNITURE_FORMAT, rooms } satisfies PlanFurniture;
  return out;
}

export type Box = [number, number, number, number];

export function boxOf(p: FPiece): Box {
  const pts = p.lines.flatMap((l) => l.points);
  if (!pts.length) return [0, 0, 0, 0];
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export const centreOf = (p: FPiece): XY => {
  const b = boxOf(p);
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
};

/** The room character of the cell under a point of the plan's metres (`furniture.room_of`: a point on a grid line
 *  belongs to the cell above or to the right), or null outside the rooms. */
export function roomUnder(plan: EditPlan, G: number, p: XY): string | null {
  const ch = charAt(plan, Math.floor(p[0] / G), Math.floor(p[1] / G));
  return isRoom(ch) ? ch : null;
}

/** The program's pieces given in the plan's metres, each with the room under the centre of its box (the server's
 *  `char` where `edit_state` gives it, `edits.program_furniture`). */
export function programInPlan(plan: EditPlan, G: number, pieces: readonly { name?: string | null; lines: FLine[]; char?: string | null }[]): ProgramPiece[] {
  return pieces.map((pc) => {
    const p: FPiece = clonePiece({ name: pc.name ?? "", lines: pc.lines });
    return { ...p, room: "char" in pc ? (pc.char ?? null) : roomUnder(plan, G, centreOf(p)) };
  });
}

/** The program's pieces given in world metres (`drawing.furniture`) in the plan's metres, through the frame. */
export function programFromWorld(plan: EditPlan, frame: Frame, G: number, pieces: readonly { name?: string | null; lines: FLine[] }[]): ProgramPiece[] {
  const inPlan = pieces.map((pc) => ({ name: pc.name ?? "", lines: pc.lines.map((l) => ({ closed: !!l.closed, points: l.points.map((q) => worldToPlan(frame, q).map((v) => roundTo(v)) as XY) })) }));
  return programInPlan(plan, G, inPlan);
}

/** The program's pieces of one room (without their room), as a `take` carries them. */
export const programOfRoom = (program: readonly ProgramPiece[], room: string): FPiece[] => program.filter((p) => p.room === room).map(({ name, lines }) => clonePiece({ name, lines }));

/** One piece shown in the plan: the architect's (`index` in their list of the room) or the program's (index among its pieces of
 *  the room). */
export type Shown = { room: string; index: number; mine: boolean; piece: FPiece };

/** What the canvas shows: the architect's pieces in their rooms, the program's in the others. */
export function shownPieces(plan: EditPlan, program: readonly ProgramPiece[]): Shown[] {
  const mine = furnitureRooms(plan) ?? {};
  const out: Shown[] = [];
  for (const [room, list] of Object.entries(mine)) list.forEach((piece, index) => out.push({ room, index, mine: true, piece }));
  const n = new Map<string, number>();
  for (const p of program) {
    if (!p.room || p.room in mine) continue;
    const i = n.get(p.room) ?? 0;
    n.set(p.room, i + 1);
    out.push({ room: p.room, index: i, mine: false, piece: { name: p.name, lines: p.lines } });
  }
  return out;
}

/** The shown piece under a point (plan metres): the smallest box containing it. */
export function pieceAt(shown: readonly Shown[], p: XY, tol = 0): Shown | null {
  let best: { s: Shown; a: number } | null = null;
  for (const s of shown) {
    const b = boxOf(s.piece);
    if (p[0] < b[0] - tol || p[0] > b[2] + tol || p[1] < b[1] - tol || p[1] > b[3] + tol) continue;
    const a = (b[2] - b[0]) * (b[3] - b[1]);
    if (!best || a < best.a) best = { s, a };
  }
  return best?.s ?? null;
}

// ── moving, turning, flipping ──

export const mapPiece = (p: FPiece, f: (q: XY) => XY): FPiece => ({ name: p.name, lines: p.lines.map((l) => ({ closed: l.closed, points: l.points.map((q) => f(q).map((v) => roundTo(v)) as XY) })) });

/** A turn by 90 degrees as seen on the screen (dir 1 clockwise, -1 anticlockwise) in the plan's frame: the screen's y
 *  runs down the world's y, and the frame's signs mirror it, so the plan turns by (x, y) -> (-d s y, d s x) with
 *  s = sx sy. */
export function turnInPlan(frame: Pick<Frame, "sx" | "sy">, dir: 1 | -1): (v: XY) => XY {
  const k = dir * frame.sx * frame.sy;
  return (v) => [-k * v[1], k * v[0]];
}

export function turnPiece(p: FPiece, frame: Pick<Frame, "sx" | "sy">, dir: 1 | -1): FPiece {
  const c = centreOf(p);
  const t = turnInPlan(frame, dir);
  return mapPiece(p, (q) => {
    const v = t([q[0] - c[0], q[1] - c[1]]);
    return [c[0] + v[0], c[1] + v[1]];
  });
}

/** A flip as seen on the screen: "x" left to right, "y" top to bottom (the frame keeps the axes, so the plan flips the
 *  same axis about the centre of the box). */
export function flipPiece(p: FPiece, axis: "x" | "y"): FPiece {
  const c = centreOf(p);
  return mapPiece(p, (q) => (axis === "x" ? [2 * c[0] - q[0], q[1]] : [q[0], 2 * c[1] - q[1]]));
}

/** The walls of a room in the plan's metres on their centre lines, as the cells give them: vertical ones {x, lo, hi}
 *  and horizontal ones {y, lo, hi}, the room lines among them. What a step saved before H148 snaps to (`snapLegacy`). */
export function roomWalls(plan: EditPlan, G: number, room: string): { v: { at: number; lo: number; hi: number }[]; h: { at: number; lo: number; hi: number }[] } {
  const v: { at: number; lo: number; hi: number }[] = [];
  const h: { at: number; lo: number; hi: number }[] = [];
  const H = plan.grid.length;
  const W = Math.max(0, ...plan.grid.map((r) => r.length));
  const is = (x: number, y: number) => charAt(plan, x, y) === room;
  for (let y = 0; y < H; y++) for (let X = 0; X <= W; X++) if (is(X - 1, y) !== is(X, y)) v.push({ at: X * G, lo: y * G, hi: (y + 1) * G });
  for (let Y = 0; Y <= H; Y++) for (let x = 0; x < W; x++) if (is(x, Y - 1) !== is(x, Y)) h.push({ at: Y * G, lo: x * G, hi: (x + 1) * G });
  return { v, h };
}

/** The panel's thickness the editor draws its walls with: the brief's `panel_m` (the tools' number, as `editDrawing`
 *  draws the plan), else `plan2.PANEL_M`. */
export function panelOfBrief(brief: { panel_m?: number | null } | null | undefined): number {
  const v = brief?.panel_m;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : PANEL_M;
}

/**
 * A wall side of a room as the walls are drawn (`studio/walls.ts` `shapesOf`, WALLS.md 2.2): a CLT panel 2 `half`
 * thick centred on its grid line, the facade's too (its insulation and cladding lie outside, on the cold side); a room
 * line (an open side: no panel) has `half` 0. On axis `ax` ("v": the line x = `at`, running along y; "h": y = `at`),
 * from `lo` to `hi` along it, grown by `half` at an end where another wall meets it (the panels' corner there); `low`,
 * `high`: the room lies on that side of the line (both for a free-standing wall inside the room). Its faces toward the
 * room: `at - half` on the low side, `at + half` on the high side.
 */
export type FaceWall = { ax: "v" | "h"; at: number; lo: number; hi: number; half: number; low: boolean; high: boolean };

/** The apartment's map with its room lines (listed, and an Open kitchen's sides by its type) and free-standing walls. */
export type SideInfo = { m: RegionMap; open: ReadonlySet<string>; free: ReadonlySet<string> };
export const sideInfoOf = (plan: EditPlan): SideInfo => {
  const m = aptMap(plan);
  return { m, open: new Set([...(m.open ?? []), ...impliedOpenSides(plan)]), free: m.free ?? new Set<string>() };
};

/** A wall stands on the unit side: a free-standing wall, or two regions (a room and another, or the outside) not
 *  joined by a room line. */
function wallOn(I: SideInfo, ax: "v" | "h", line: number, pos: number): boolean {
  const k = sideKeyOf(ax, line, pos);
  if (I.free.has(k)) return true;
  const a = ax === "v" ? regionAt(I.m, line - 1, pos) : regionAt(I.m, pos, line - 1);
  const b = ax === "v" ? regionAt(I.m, line, pos) : regionAt(I.m, pos, line);
  return a !== b && !I.open.has(k);
}

/** The walls of `room` with their faces (`FaceWall`) for a panel `panel` thick: its sides to other rooms and to the
 *  outside, and the free-standing walls inside it. */
export function faceWalls(plan: EditPlan, G: number, room: string, panel: number = PANEL_M, info?: SideInfo): FaceWall[] {
  const I = info ?? sideInfoOf(plan);
  const h = Math.max(0, panel) / 2;
  const out: FaceWall[] = [];
  const H = plan.grid.length;
  const W = Math.max(0, ...plan.grid.map((r) => r.length));
  const is = (x: number, y: number) => charAt(plan, x, y) === room;
  const put = (ax: "v" | "h", line: number, pos: number, a: boolean, b: boolean, meets: (q: number) => boolean) => {
    if (a === b && !(a && I.free.has(sideKeyOf(ax, line, pos)))) return;
    const half = wallOn(I, ax, line, pos) ? h : 0;
    const lo = pos * G - (half > 0 && meets(pos) ? half : 0);
    const hi = (pos + 1) * G + (half > 0 && meets(pos + 1) ? half : 0);
    out.push({ ax, at: line * G, lo, hi, half, low: a, high: b });
  };
  // a vertical side's end at node (X, q) meets a wall when a horizontal side at that node is one, and the other way round
  for (let y = 0; y < H; y++) for (let X = 0; X <= W; X++) put("v", X, y, is(X - 1, y), is(X, y), (q) => wallOn(I, "h", q, X - 1) || wallOn(I, "h", q, X));
  for (let Y = 0; Y <= H; Y++) for (let x = 0; x < W; x++) put("h", Y, x, is(x, Y - 1), is(x, Y), (q) => wallOn(I, "v", q, Y - 1) || wallOn(I, "v", q, Y));
  return out;
}

/** The move of a side of the box on the axis of `ax` walls (x for "v") that puts it flush to the nearest face of a
 *  wall within `FLUSH_M` whose run overlaps the box's span [lo, hi] across (the low side first on a tie), or null. */
function toFace(walls: readonly FaceWall[], ax: "v" | "h", s0: number, s1: number, lo: number, hi: number): number | null {
  let best: number | null = null;
  for (const w of walls) {
    if (w.ax !== ax || !(w.hi > lo + 1e-9 && w.lo < hi - 1e-9)) continue;
    const ds: number[] = [];
    if (w.high) ds.push(w.at + w.half - s0);
    if (w.low) ds.push(w.at - w.half - s1);
    for (const d of ds) if (Math.abs(d) <= FLUSH_M + 1e-9 && (best === null || Math.abs(d) < Math.abs(best) - 1e-9)) best = d;
  }
  return best;
}

/** A nudge's move on one axis (k 0: x, 1: y) of the box `b` where it was: the corner moved by `by` to 0.05 m (on a tie
 *  the nearer to where it was, so a step off a face is never longer than the key's step), and stopped at a face of the
 *  room that a side would pass from the room's side; a side already on the face goes on into the wall (shown, not
 *  stopped). */
function nudgeAxis(walls: readonly FaceWall[], b: Box, k: 0 | 1, by: number): number {
  if (Math.abs(by) < 1e-12) return 0;
  const s0 = b[k];
  const s1 = b[k + 2];
  const q = (s0 + by) / SNAP_M;
  const f = Math.floor(q);
  const n = (Math.abs(q - f - 0.5) < 1e-6 ? (by > 0 ? f : f + 1) : Math.round(q)) * SNAP_M;
  let d = n - s0;
  const ax = k === 0 ? "v" : "h";
  const [lo, hi] = k === 0 ? [b[1], b[3]] : [b[0], b[2]];
  for (const w of walls) {
    if (w.ax !== ax || !(w.hi > lo + 1e-9 && w.lo < hi - 1e-9)) continue;
    if (w.low && d > 0) {
      const face = w.at - w.half;
      if (s1 < face - 1e-9 && s1 + d > face + 1e-9) d = Math.min(d, face - s1);
    }
    if (w.high && d < 0) {
      const face = w.at + w.half;
      if (s0 > face + 1e-9 && s0 + d < face - 1e-9) d = Math.max(d, face - s0);
    }
  }
  return d;
}

/**
 * A moved piece snapped (EDITOR.md 1.5): the corner of its box to 0.05 m, then a side of the box within 0.15 m of a
 * face of a wall of `room` flush to that face (the nearer side first, the lower side on a tie). The face is the
 * panel's on the room's side, half a panel (`panel` / 2, the tools' number the walls are drawn with) from the grid
 * line; a room line has no panel, so its face is the line. The face comes last and so wins over the 0.05 m: a piece
 * flush to a face and dragged along it stays on it. A nudge by the arrow keys (`flush` false; `p` already moved by
 * `by`) moves only along the axis it moves: that axis to 0.05 m, stopped at a face it would pass (`nudgeAxis`); the
 * other axis keeps its place, so a piece on a face stays on it.
 */
export function snapPiece(plan: EditPlan, G: number, room: string, p: FPiece, flush = true, panel: number = PANEL_M, by: XY | null = null, info?: SideInfo): FPiece {
  const walls = faceWalls(plan, G, room, panel, info);
  const b0 = boxOf(p);
  if (!flush) {
    const m: XY = by ?? [0, 0];
    const was: Box = [b0[0] - m[0], b0[1] - m[1], b0[2] - m[0], b0[3] - m[1]];
    const dx = nudgeAxis(walls, was, 0, m[0]);
    const dy = nudgeAxis(walls, was, 1, m[1]);
    return mapPiece(p, (q) => [q[0] - m[0] + dx, q[1] - m[1] + dy]);
  }
  let dx = Math.round(b0[0] / SNAP_M) * SNAP_M - b0[0];
  let dy = Math.round(b0[1] / SNAP_M) * SNAP_M - b0[1];
  const b = [b0[0] + dx, b0[1] + dy, b0[2] + dx, b0[3] + dy];
  const fx = toFace(walls, "v", b[0], b[2], b[1], b[3]);
  if (fx !== null) {
    dx += fx;
    b[0] += fx;
    b[2] += fx;
  }
  const fy = toFace(walls, "h", b[1], b[3], b[0], b[2]);
  if (fy !== null) dy += fy;
  return mapPiece(p, (q) => [q[0] + dx, q[1] + dy]);
}

/** The snap of a step saved before H148 (without `snap: "face"`), kept so an old draft replays as it was made: the
 *  corner to 0.05 m, then (unless `flush` is false) a side within 0.15 m of a centre line of the room's walls
 *  (`roomWalls`) flush to that line. */
export function snapLegacy(plan: EditPlan, G: number, room: string, p: FPiece, flush = true): FPiece {
  const b0 = boxOf(p);
  let dx = Math.round(b0[0] / SNAP_M) * SNAP_M - b0[0];
  let dy = Math.round(b0[1] / SNAP_M) * SNAP_M - b0[1];
  if (!flush) return mapPiece(p, (q) => [q[0] + dx, q[1] + dy]);
  const walls = roomWalls(plan, G, room);
  const b = [b0[0] + dx, b0[1] + dy, b0[2] + dx, b0[3] + dy];
  const toWall = (ws: { at: number; lo: number; hi: number }[], s0: number, s1: number, lo: number, hi: number): number | null => {
    let best: number | null = null;
    for (const w of ws) {
      if (!(w.hi > lo + 1e-9 && w.lo < hi - 1e-9)) continue;
      for (const side of [s0, s1]) {
        const d = w.at - side;
        if (Math.abs(d) <= FLUSH_M + 1e-9 && (best === null || Math.abs(d) < Math.abs(best) - 1e-9)) best = d;
      }
    }
    return best;
  };
  const fx = toWall(walls.v, b[0], b[2], b[1], b[3]);
  if (fx !== null) {
    dx += fx;
    b[0] += fx;
    b[2] += fx;
  }
  const fy = toWall(walls.h, b[1], b[3], b[0], b[2]);
  if (fy !== null) dy += fy;
  return mapPiece(p, (q) => [q[0] + dx, q[1] + dy]);
}

// ── the steps ──

export type PieceStep =
  | { op: "piece_move"; room: string; index: number; by: XY; take?: FPiece[]; take_into?: FPiece[]; flush?: boolean; snap?: "face" }
  | { op: "piece_turn"; room: string; index: number; dir: 1 | -1; take?: FPiece[] }
  | { op: "piece_flip"; room: string; index: number; axis: "x" | "y"; take?: FPiece[] }
  | { op: "piece_remove"; room: string; index: number; take?: FPiece[] }
  | { op: "furniture_back"; room: string };

const changedPlan = (a: EditPlan, b: EditPlan) => JSON.stringify(a.furniture ?? null) !== JSON.stringify(b.furniture ?? null);

/** One step on a piece of furniture. A step on a room still the program's carries the program's pieces of the room
 *  (`take`) and takes the room over; a piece dropped in another room joins it (taking it over with `take_into`);
 *  dropped outside the apartment it goes back. A move the editor makes since H148 carries `snap: "face"` and snaps to
 *  the walls' faces (`snapPiece`, the brief's panel); one saved before, without it, replays to the centre lines as it
 *  was made (`snapLegacy`), so an old draft resumes with its steps where the architect left its pieces. */
export function pieceStep(state: EditorState, step: PieceStep, ctx: Ctx): Outcome {
  const plan = state.plan;
  const G = ctx.brief.grid_m || G_DEFAULT;
  const rooms: Record<string, FPiece[]> = Object.fromEntries(Object.entries(furnitureRooms(plan) ?? {}).map(([k, v]) => [k, clonePieces(v)]));
  const words = roomWords(plan);
  if (!(step.room in plan.legend)) return unchanged(state, tx().noSuchRoom);
  if (step.op === "furniture_back") {
    if (!(step.room in rooms)) return unchanged(state);
    delete rooms[step.room];
    return done(state, withFurniture(plan, rooms));
  }
  if (!(step.room in rooms)) {
    if (!step.take) return unchanged(state, tx().programNotGiven(words(step.room)));
    rooms[step.room] = clonePieces(step.take);
  }
  const list = rooms[step.room];
  const piece = list[step.index];
  if (!piece) return unchanged(state, tx().noSuchPiece);
  switch (step.op) {
    case "piece_move": {
      const moved = mapPiece(piece, (q) => [q[0] + step.by[0], q[1] + step.by[1]]);
      const target = roomUnder(plan, G, centreOf(moved));
      if (!target) return unchanged(state, tx().pieceOutside);
      const snapped = step.snap === "face"
        ? snapPiece(plan, G, target, moved, step.flush !== false, panelOfBrief(ctx.brief), step.by)
        : snapLegacy(plan, G, target, moved, step.flush !== false);
      if (target === step.room) list[step.index] = snapped;
      else {
        list.splice(step.index, 1);
        if (!(target in rooms)) rooms[target] = clonePieces(step.take_into ?? []);
        rooms[target].push(snapped);
      }
      break;
    }
    case "piece_turn":
      list[step.index] = turnPiece(piece, ctx.brief.canonical_frame ?? { sx: 1, sy: 1 }, step.dir);
      break;
    case "piece_flip":
      list[step.index] = flipPiece(piece, step.axis);
      break;
    case "piece_remove":
      list.splice(step.index, 1);
      break;
  }
  return done(state, withFurniture(plan, rooms));
}

function done(state: EditorState, plan: EditPlan): Outcome {
  if (!changedPlan(state.plan, plan)) return unchanged(state);
  return { state: { plan, splits: state.splits }, notes: [], changed: true, refused: null };
}

// ── flags (shown, not checked) ──

export type Flag = { room: string; index: number; why: string[] };

const overlapArea = (a: Box, b: Box) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/** The box crosses a wall of its room: shrunk by 1 cm, it covers a cell that is not the room's, or it reaches past a
 *  face into a wall's panel as drawn (`faceWalls` for a panel `panel` thick: centred on its grid line, grown by half a
 *  panel where another wall meets its end; a free-standing wall inside the room too). A box flush to a face does not
 *  cross it. */
export function crossesWall(plan: EditPlan, G: number, room: string, b: Box, panel: number = PANEL_M, info?: SideInfo): boolean {
  const x0 = Math.floor((b[0] + EPS) / G);
  const x1 = Math.floor((b[2] - EPS) / G);
  const y0 = Math.floor((b[1] + EPS) / G);
  const y1 = Math.floor((b[3] - EPS) / G);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (charAt(plan, x, y) !== room) return true;
  const s = [b[0] + EPS, b[1] + EPS, b[2] - EPS, b[3] - EPS];
  for (const w of faceWalls(plan, G, room, panel, info)) {
    if (w.half <= 0) continue;
    const r = w.ax === "v" ? [w.at - w.half, w.lo, w.at + w.half, w.hi] : [w.lo, w.at - w.half, w.hi, w.at + w.half];
    if (s[0] < r[2] && s[2] > r[0] && s[1] < r[3] && s[3] > r[1]) return true;
  }
  return false;
}

/** The box (shrunk by 1 cm) meets the door's quarter circle. */
export function inSwing(b: Box, s: Swing): boolean {
  let [x0, y0, x1, y1] = [b[0] + EPS, b[1] + EPS, b[2] - EPS, b[3] - EPS];
  // the quadrant between the opening (dir) and the normal into the room (n), both along the axes
  for (const v of [s.dir, s.n]) {
    if (v[0] > 0) x0 = Math.max(x0, s.c[0]);
    if (v[0] < 0) x1 = Math.min(x1, s.c[0]);
    if (v[1] > 0) y0 = Math.max(y0, s.c[1]);
    if (v[1] < 0) y1 = Math.min(y1, s.c[1]);
  }
  if (x0 > x1 || y0 > y1) return false;
  const px = Math.max(x0, Math.min(s.c[0], x1));
  const py = Math.max(y0, Math.min(s.c[1], y1));
  return Math.hypot(px - s.c[0], py - s.c[1]) < s.r - 1e-9;
}

/** The flags of the architect's pieces: crossing a wall of its room (past a face of a panel `panel` thick, the tools' number
 *  the walls are drawn with), overlapping another shown piece's box by more than 0.01 m², standing in a door's swing
 *  (as drawn: `widths`, the settings of the studio, the leaf hinged on the face of the wall). */
export function flagsOf(plan: EditPlan, G: number, program: readonly ProgramPiece[] = [], widths: DoorWidths = DOOR_DRAWN_M, panel: number = PANEL_M): Flag[] {
  const shown = shownPieces(plan, program);
  const swings = swingsOf(plan, G, widths, panel);
  const info = sideInfoOf(plan);
  const words = roomWords(plan);
  const out: Flag[] = [];
  shown.forEach((s, i) => {
    if (!s.mine) return;
    const b = boxOf(s.piece);
    const why: string[] = [];
    if (crossesWall(plan, G, s.room, b, panel, info)) why.push(tx().crossesWall(words(s.room)));
    shown.forEach((o, j) => {
      if (j !== i && overlapArea(b, boxOf(o.piece)) > OVERLAP_M2) why.push(tx().overlaps(o.piece.name || ""));
    });
    for (const sw of swings) if (inSwing(b, sw)) why.push(sw.door.from === "entrance" || sw.door.from === "?entrance" ? tx().inEntranceSwing : tx().inDoorSwing(words(sw.door.from), words(sw.door.room)));
    if (why.length) out.push({ room: s.room, index: s.index, why });
  });
  return out;
}
