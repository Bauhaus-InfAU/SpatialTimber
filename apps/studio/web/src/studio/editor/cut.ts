// A room divided by a new wall drawn from a wall point (AP28, refines EDITOR.md 2.4; the rectangle drawing was dropped,
// AP29). The wall points are the end points of every wall segment (junctions, corners) and the points where the architect
// split a wall, never strictly inside a door. From such a point a new wall line runs along the grid, perpendicular to a
// wall it starts from, into the room on that side (the directions in which the first step has the same room on both
// sides). It ends at the first grid point where it meets a wall; when it reaches that point it cuts the room in two:
// the larger part keeps the room, the smaller becomes a new room of the type the architect picks, and a door of 2 sides goes in
// the middle of the new wall when it is long enough (the door rule of 2.4, `rooms.ts` autoDoor). Refused with its
// reason: a line that does not reach the opposite wall, a wall that would not divide the room, a start that is no wall
// point. One step of the history (`ops.ts`); the plan stays one `planProblems` accepts. Since N2 (walls as data,
// EDITOR2.md 2.2, 2.4): a free-standing wall is a wall the new wall cannot run along and may end on, and it divides a
// room as any wall does, so a new wall that closes a shape with free walls divides the room; the lists follow the new
// room. The entrance trap of the walk-through (H113 1.3 step 6): a new wall ending in the middle of the entrance leaves
// the entrance where it is, opening into both rooms, and says so (`doors.ts` settleDoors with `entrance: "stay"`).
import { OPEN_KITCHEN, doorGroups } from "./cells";
import type { EditPlan } from "./cells";
import { fromOf, holdsBetween, isEntranceFrom, settleDoors, spanOf } from "./doors";
import { centreOf, furnitureRooms, withFurniture } from "./furniture";
import type { FPiece } from "./furniture";
import { G_DEFAULT, OUT, aptMap, regionAt, setCells, sideKeyOf } from "./grid";
import type { RegionMap, XY } from "./grid";
import { keptSplits, segmentsOfState, unchanged } from "./move";
import type { Ctx, EditorState, Outcome } from "./ops";
import { autoDoor, charFree, knownType } from "./rooms";
import { arms, endsOf, liveSplits, roomWords } from "./segments";
import { normalise } from "./walls";

export type Dir = "+x" | "-x" | "+y" | "-y";
export const DIRS: readonly Dir[] = ["+x", "-x", "+y", "-y"];
export const VEC: Record<Dir, XY> = { "+x": [1, 0], "-x": [-1, 0], "+y": [0, 1], "-y": [0, -1] };

const pkey = (p: XY) => `${p[0]},${p[1]}`;

/** The two cells on either side of the unit from grid point `p` one step along `d`. */
export function unitCells(p: XY, d: Dir): [XY, XY] {
  const [x, y] = p;
  switch (d) {
    case "+x":
      return [[x, y - 1], [x, y]];
    case "-x":
      return [[x - 1, y - 1], [x - 1, y]];
    case "+y":
      return [[x - 1, y], [x, y]];
    case "-y":
      return [[x - 1, y - 1], [x, y - 1]];
  }
}

/** The side key of the unit from grid point `p` one step along `d` (P0's notation). */
export function unitKey(p: XY, d: Dir): string {
  const [x, y] = p;
  switch (d) {
    case "+x":
      return sideKeyOf("h", y, x);
    case "-x":
      return sideKeyOf("h", y, x - 1);
    case "+y":
      return sideKeyOf("v", x, y);
    case "-y":
      return sideKeyOf("v", x, y - 1);
  }
}

/** The room on both sides of the unit from `p` one step along `d`, or null when that unit is a wall (a free-standing
 *  one too, N2) or lies outside. */
export function freeUnit(m: RegionMap, p: XY, d: Dir): string | null {
  const [a, b] = unitCells(p, d);
  const ra = regionAt(m, a[0], a[1]);
  if (ra === OUT || ra !== regionAt(m, b[0], b[1])) return null;
  return m.free && m.free.has(unitKey(p, d)) ? null : ra;
}

/** The directions in which a new wall can start at `p`: into a room, along no wall. */
export const dirsAt = (m: RegionMap, p: XY): Dir[] => DIRS.filter((d) => freeUnit(m, p, d) !== null);

/** A wall point: where a new wall can start, and the directions it can take. */
export type WallPoint = { at: XY; dirs: Dir[] };

/** The point lies strictly inside a door's opening (on its line, between its ends). */
export function insideDoor(plan: EditPlan, p: XY): boolean {
  return doorGroups(plan).some((g) => {
    const sp = spanOf(g);
    const [u, v] = sp.axis === "v" ? [p[0], p[1]] : [p[1], p[0]];
    return Math.abs(u - sp.line) < 1e-9 && v > sp.lo + 1e-9 && v < sp.hi - 1e-9;
  });
}

/** The wall points of the state: the end points of every segment and the live splits, never strictly inside a door,
 *  each with at least one direction into a room (in the order of the segments, each point once). */
export function wallPointsOf(state: EditorState): WallPoint[] {
  const m = aptMap(state.plan);
  const seen = new Set<string>();
  const out: WallPoint[] = [];
  const add = (p: XY) => {
    const k = pkey(p);
    if (seen.has(k)) return;
    seen.add(k);
    if (insideDoor(state.plan, p)) return;
    const dirs = dirsAt(m, p);
    if (dirs.length) out.push({ at: [p[0], p[1]], dirs });
  };
  for (const s of segmentsOfState(state)) for (const e of endsOf(s)) add(e);
  for (const p of liveSplits(m, state.splits)) add(p);
  return out;
}

/** The wall point at `p`, or null. */
export const wallPointAt = (state: EditorState, p: XY): WallPoint | null => wallPointsOf(state).find((w) => w.at[0] === p[0] && w.at[1] === p[1]) ?? null;

// ── the line ──

/** The new wall from `p` along `d`: the room it runs in, the grid point where it first meets a wall (`end`) and its
 *  length in steps; null when `d` does not start into a room. */
export function cutLine(m: RegionMap, p: XY, d: Dir): { room: string; end: XY; len: number } | null {
  const room = freeUnit(m, p, d);
  if (room === null) return null;
  const v = VEC[d];
  const far = m.w + m.h + 2;
  for (let n = 1; n <= far; n++) {
    const q: XY = [p[0] + v[0] * n, p[1] + v[1] * n];
    if (arms(m, q[0], q[1]).n > 0) return { room, end: q, len: n };
  }
  return null;
}

/** The direction from `a` to `b` when they lie on one grid line (and differ), else null. */
export function dirOf(a: XY, b: XY): Dir | null {
  if (a[0] === b[0] && a[1] !== b[1]) return b[1] > a[1] ? "+y" : "-y";
  if (a[1] === b[1] && a[0] !== b[0]) return b[0] > a[0] ? "+x" : "-x";
  return null;
}

/** Where the new wall from wall point `w` goes for a pointer at grid point `at` (any point of the plan's grid): the
 *  direction among the point's that the pointer leads furthest along (null before it leads along any by a quarter
 *  step), the whole steps it follows (rounded, from 0 to the length to the wall it meets), the end now and whether the
 *  line reaches that wall. */
export type CutDraft = { dir: Dir; room: string; steps: number; len: number; to: XY; end: XY; reached: boolean };
export function cutTo(m: RegionMap, w: WallPoint, at: XY): CutDraft | null {
  let best: { d: Dir; t: number } | null = null;
  for (const d of w.dirs) {
    const v = VEC[d];
    const t = (at[0] - w.at[0]) * v[0] + (at[1] - w.at[1]) * v[1];
    if (t > 0.25 && (!best || t > best.t)) best = { d, t };
  }
  if (!best) return null;
  const line = cutLine(m, w.at, best.d);
  if (!line) return null;
  const steps = Math.max(0, Math.min(line.len, Math.round(best.t)));
  const v = VEC[best.d];
  const to: XY = [w.at[0] + v[0] * steps, w.at[1] + v[1] * steps];
  return { dir: best.d, room: line.room, steps, len: line.len, to, end: line.end, reached: steps === line.len };
}

// ── the parts ──

/** The cells of `room` in the parts the line from `from` to `to` divides it into (4-connected, never across the line
 *  nor, since N2, across a free-standing wall), each part's cells in grid order. */
export function partsAcross(m: RegionMap, room: string, from: XY, to: XY): XY[][] {
  const d = dirOf(from, to);
  const cut = new Set<string>();   // the cell pairs the line separates, "x,y|x,y" (lower cell first)
  if (d) {
    const v = VEC[d];
    const n = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
    for (let i = 0; i < n; i++) {
      const [a, b] = unitCells([from[0] + v[0] * i, from[1] + v[1] * i], d);
      cut.add(`${pkey(a)}|${pkey(b)}`);
      cut.add(`${pkey(b)}|${pkey(a)}`);
    }
  }
  const seen = new Set<string>();
  const out: XY[][] = [];
  for (let j = 0; j < m.h; j++)
    for (let i = 0; i < m.w; i++) {
      const c: XY = [m.x0 + i, m.y0 + j];
      if (m.cells[j * m.w + i] !== room || seen.has(pkey(c))) continue;
      const part: XY[] = [];
      const stack = [c];
      seen.add(pkey(c));
      while (stack.length) {
        const q = stack.pop()!;
        part.push(q);
        const sides = [sideKeyOf("v", q[0] + 1, q[1]), sideKeyOf("v", q[0], q[1]), sideKeyOf("h", q[1] + 1, q[0]), sideKeyOf("h", q[1], q[0])];
        const next = [[q[0] + 1, q[1]], [q[0] - 1, q[1]], [q[0], q[1] + 1], [q[0], q[1] - 1]] as XY[];
        for (let i = 0; i < 4; i++) {
          const n = next[i];
          if (seen.has(pkey(n)) || regionAt(m, n[0], n[1]) !== room || cut.has(`${pkey(q)}|${pkey(n)}`) || (m.free && m.free.has(sides[i]))) continue;
          seen.add(pkey(n));
          stack.push(n);
        }
      }
      part.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      out.push(part);
    }
  return out;
}

// ── the cut ──

export const REACH = "reach the opposite wall to divide the room";
export const NOT_A_POINT = "start the new wall at the end of a wall: a corner, a junction or a split point";

/** The door entries of room `r` (the entrance's included) whose side lies on a cell of `cells`. */
function doorSidesIn(plan: EditPlan, r: string, cells: readonly XY[]): number {
  const set = new Set(cells.map(pkey));
  let n = 0;
  for (const d of plan.doors) {
    if (d.room !== r && d.from !== r) continue;
    const [x, y] = d.at;
    const near: XY[] = Number.isInteger(x) ? [[x - 1, Math.floor(y)], [x, Math.floor(y)]] : [[Math.floor(x), y - 1], [Math.floor(x), y]];
    if (near.some((c) => set.has(pkey(c)))) n++;
  }
  return n;
}

/** Where a cut from wall point `from` to `to` goes: its direction, the room it divides, the part that becomes the new
 *  room (the smaller in cells; on a tie the one with fewer door sides of the room, then the one right of or above the
 *  line) and the part that keeps the room; or why there is no cut there. */
export type CutWhere = { dir: Dir; room: string; part: XY[]; keep: XY[] };
export function cutWhere(state: EditorState, from: XY, to: XY): CutWhere | { why: string } {
  const plan = state.plan;
  const d = dirOf(from, to);
  if (!d) return { why: "a new wall runs straight along the grid from a wall point" };
  const w = wallPointAt(state, from);
  if (!w) return { why: NOT_A_POINT };
  if (!w.dirs.includes(d)) return { why: "no room to divide in that direction" };
  const m = aptMap(plan);
  const line = cutLine(m, from, d)!;
  const n = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
  if (n < line.len) return { why: REACH };
  if (n > line.len) return { why: "the new wall ends at the first wall it meets" };
  const R = line.room;
  const words = roomWords(plan);
  const p0 = partsAcross(m, R, from, from).length;
  const parts = partsAcross(m, R, from, to);
  const [lo, hi] = unitCells(from, d);
  const has = (part: XY[], c: XY) => part.some((q) => q[0] === c[0] && q[1] === c[1]);
  const pLo = parts.find((pt) => has(pt, lo))!;
  const pHi = parts.find((pt) => has(pt, hi))!;
  if (parts.length <= p0 || pLo === pHi) return { why: `${words(R)} would stay in one piece: the new wall must reach its opposite wall` };
  if (parts.length > p0 + 1) return { why: `${words(R)} would fall into ${parts.length} parts` };
  const dl = doorSidesIn(plan, R, pLo);
  const dh = doorSidesIn(plan, R, pHi);
  const part = pLo.length < pHi.length ? pLo : pHi.length < pLo.length ? pHi : dl < dh ? pLo : pHi;
  return { dir: d, room: R, part, keep: part === pLo ? pHi : pLo };
}

/** Divide a room by a new wall from wall point `from` to `to`, where it meets the first wall on its way (`cutWhere`): the
 *  new part becomes room `room` (the page takes `freeChar`) of `type`, the other keeps the room; the room's doors that
 *  now lie between the new room and another become the new room's, the others settle (`settleDoors`), the architect's
 *  furniture of the room standing in the new part goes with it, and a door of 2 sides goes in the middle of the new wall
 *  (`autoDoor`; none for an open kitchen). */
export function cutRoom(state: EditorState, from: XY, to: XY, type: string, room: string, ctx: Ctx): Outcome {
  const plan = state.plan;
  if (!charFree(plan, room)) return unchanged(state, `the character ${room} is taken`);
  if (!knownType(ctx, type)) return unchanged(state, `unknown room type ${type}`);
  const where = cutWhere(state, from, to);
  if ("why" in where) return unchanged(state, where.why);
  const { dir: d, room: R, part } = where;
  const words = roomWords(plan);
  let p = setCells({ ...plan, legend: { ...plan.legend, [room]: type } }, part.map(([x, y]) => [x, y, room] as [number, number, string]));
  // the room's doors now wholly between the new room and another become the new room's
  const relabel = new Set<number>();
  for (const g of doorGroups(plan)) {
    if (isEntranceFrom(g.from)) continue;
    const other = g.room === R ? g.from : g.from === R ? g.room : null;
    if (other !== null && holdsBetween(p, g.sides, room, other)) g.idx.forEach((i) => relabel.add(i));
  }
  p = { ...p, doors: p.doors.map((x, i) => (relabel.has(i) ? { ...x, room: x.room === R ? room : x.room, from: x.from === R ? room : x.from } : x)) };
  // The architect's furniture of the room standing in the new part goes with it
  const fr = furnitureRooms(p);
  if (fr && fr[R]) {
    const G = ctx.brief.grid_m || G_DEFAULT;
    const inPart = new Set(part.map(pkey));
    const inNew = (pc: FPiece) => {
      const c = centreOf(pc);
      return inPart.has(pkey([Math.floor(c[0] / G), Math.floor(c[1] / G)]));
    };
    const moved = fr[R].filter(inNew);
    if (moved.length) p = withFurniture(p, { ...fr, [R]: fr[R].filter((pc) => !inNew(pc)), [room]: moved });
  }
  const st = settleDoors(p, plan, ctx.brief, { entrance: "stay" });
  p = st.plan;
  const notes = [...st.notes];
  const axis = d === "+x" || d === "-x" ? "h" : "v";
  const opener = fromOf(p, R, room, axis, axis === "h" ? from[1] : from[0], null);
  const withDoor = type === OPEN_KITCHEN ? null : autoDoor(p, R, room, opener);
  if (withDoor) {
    p = withDoor;
    notes.push(opener === R ? `a door between ${words(R)} and the new ${type.toLowerCase()}` : `a door between the new ${type.toLowerCase()} and ${words(R)}`);
  }
  p = normalise(p);
  return { state: { plan: p, splits: keptSplits(p, state.splits) }, notes, changed: true, refused: null, dropped: st.dropped };
}
