// Moving whole rooms (EDITOR2.md 4.4, 4.6, default 7 of its section 7; package N5, handover H122; AP42: "the ability
// to move entire room shape around with other rooms making place as we move it"). A room dragged by its name (or moved
// with the arrow keys when selected) slides on the 0.625 m grid, one axis at a time; several rooms selected with Shift
// move together as one block. One move is one step of the history: `{op: "room_move", rooms, legs: [[dx, dy], ...]}`
// in grid units, each leg along one axis (the hand turning during a drag adds a leg).
//
// How the others make place: they flow. The move goes one grid step at a time; in every row along the move each run of
// the block's cells shifts one step and the cell in front of it goes to the place it leaves behind, so the moving rooms
// keep their shapes and every room they move into keeps its area. Where that would cut a room in two (its parts would
// grow), the room is pushed instead: it joins the block for that step and moves along whole, and the cells in front of
// it flow behind the block. The canvas pauses one step before the first push of a room with its words ("one more step
// cuts the kitchen in two: drag on to push it along"), then dragging on pushes it. The move stops where a moving or a
// pushed room would leave the apartment's outline.
//
// Doors stay in their rooms: a door of a moving (or pushed) room moves with it; where its wall has become the outline or
// lies against another room, it goes to the run of that room's wall to its other room nearest to where it stood before
// the move (so the kitchen slides under its door, which stays where it was), else it settles as after a wall move
// (`doors.ts` settleDoors: slid along its line, or dropped and named). The entrance is never taken: when the cells
// inside it no longer belong to the room it opened into, it moves along the brief's entrance wall to the nearest place
// inside that room, keeping its width (N1's rules; the note says so); where none is, or the brief fixes the entrance, the
// move stops there. Room lines and free-standing walls of the moving rooms move with them; a free-standing wall of
// another room stays where it stands (the canvas pauses where the block first meets it; afterwards it may stand inside
// the moved room), and where it would cut a moving room the move stops. A room line not moved whose two rooms change
// is a wall again. The architect's furniture of a moved room moves with it; the program's is placed again after the check.
import { charAt, doorGroups, isRoom, stretchSides } from "./cells";
import type { Door, EditPlan, XYg } from "./cells";
import { doorWords, holdsBetween, impliedOpenSides, insideRoom, isEntranceFrom, keepHand, settleDoors } from "./doors";
import type { DoorChange } from "./doors";
import { furnitureRooms, mapPiece, withFurniture } from "./furniture";
import { G_DEFAULT, OUT, sideKeyOf } from "./grid";
import type { XY } from "./grid";
import { keptSplits, unchanged } from "./move";
import type { Ctx, EditorState, Made, Outcome } from "./ops";
import { metres, roomOrder, roomWords } from "./segments";
import type { Stop } from "./segments";
import { closeRegions, hasLists, listedSides, normalise } from "./walls";
import { detentSteps } from "./gestures";

/** A leg runs along x or along y. */
export type LegAxis = "x" | "y";

export const NOT_ALONG = "a room moves along the grid: each leg straight along x or along y, in whole steps";
export const NO_ROOM = "this room is no longer there";

/** A room move's outcome: as any step's, and the rooms it pushed and how far each room went (grid units). */
export type RoomOutcome = Outcome & { pushed?: string[]; shifted?: Record<string, XY> };

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const and = (xs: readonly string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The legs of a step, each a unit direction and a count; null when a leg does not run along the grid. */
export function legsOf(legs: readonly unknown[]): { d: XY; n: number }[] | null {
  const out: { d: XY; n: number }[] = [];
  for (const l of legs) {
    if (!Array.isArray(l) || l.length !== 2 || !isInt(l[0]) || !isInt(l[1])) return null;
    const [dx, dy] = l as [number, number];
    if ((dx !== 0) === (dy !== 0)) return null;
    out.push({ d: [Math.sign(dx), Math.sign(dy)], n: Math.abs(dx) + Math.abs(dy) });
  }
  return out;
}

// ── the walk: the plan as the move goes, one grid step at a time ──

/** The plan during a move: each cell's room (OUT outside the outline), the door entries with their `at` moved with
 *  their rooms, the free-standing wall sides with the room they stood in and the room-line sides with their two rooms
 *  (at the start of the step), how far each room went, the rooms pushed and the door entries moved. */
type Walk = {
  W: number;
  H: number;
  cells: string[];
  doors: Door[];
  free: { key: string; room: string }[];
  open: { key: string; rooms: [string, string] }[];
  shift: Map<string, XY>;
  pushed: string[];
  moved: Set<number>;
};

const at = (w: Pick<Walk, "W" | "H" | "cells">, x: number, y: number) => (x < 0 || y < 0 || x >= w.W || y >= w.H ? OUT : w.cells[y * w.W + x]);

function walkOf(plan: EditPlan): Walk {
  const H = plan.grid.length;
  const W = Math.max(0, ...plan.grid.map((r) => r.length));
  const cells: string[] = new Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const ch = charAt(plan, x, y);
      cells[y * W + x] = isRoom(ch) ? ch : OUT;
    }
  const w: Walk = { W, H, cells, doors: plan.doors.map((d) => ({ ...d, at: [d.at[0], d.at[1]] as XYg })), free: [], open: [], shift: new Map(), pushed: [], moved: new Set() };
  const ls = listedSides(plan);
  for (const key of ls.free) {
    const [a] = cellsOfKey(key);
    w.free.push({ key, room: at(w, a[0], a[1]) });
  }
  for (const key of ls.open) {
    const [a, b] = cellsOfKey(key);
    w.open.push({ key, rooms: [at(w, a[0], a[1]), at(w, b[0], b[1])] });
  }
  return w;
}

/** The two cells beside a side key: (left, right) of "v:X:y", (below, above) of "h:Y:x". */
function cellsOfKey(key: string): [XY, XY] {
  const [k, l, p] = key.split(":");
  const line = Number(l);
  const pos = Number(p);
  return k === "v" ? [[line - 1, pos], [line, pos]] : [[pos, line - 1], [pos, line]];
}

/** The midpoint of a side key (the doors' notation). */
function atOfKey(key: string): XY {
  const [k, l, q] = key.split(":");
  return k === "v" ? [Number(l), Number(q) + 0.5] : [Number(q) + 0.5, Number(l)];
}

/** A side key moved one step along `d`. */
function shiftKey(key: string, d: XY): string {
  const [k, l, p] = key.split(":");
  return k === "v" ? sideKeyOf("v", Number(l) + d[0], Number(p) + d[1]) : sideKeyOf("h", Number(l) + d[1], Number(p) + d[0]);
}

/** The number of parts of every room: its cells joined across a side that is no free-standing wall (`free`). */
function partsOf(w: Pick<Walk, "W" | "H">, cells: readonly string[], free: ReadonlySet<string>): Map<string, number> {
  const seen = new Uint8Array(w.W * w.H);
  const out = new Map<string, number>();
  for (let s = 0; s < cells.length; s++) {
    const r = cells[s];
    if (seen[s] || r === OUT) continue;
    out.set(r, (out.get(r) ?? 0) + 1);
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      const x = c % w.W;
      const y = (c - x) / w.W;
      const next: [number, number, string][] = [
        [x + 1, y, sideKeyOf("v", x + 1, y)],
        [x - 1, y, sideKeyOf("v", x, y)],
        [x, y + 1, sideKeyOf("h", y + 1, x)],
        [x, y - 1, sideKeyOf("h", y, x)],
      ];
      for (const [nx, ny, key] of next) {
        if (nx < 0 || ny < 0 || nx >= w.W || ny >= w.H) continue;
        const n = ny * w.W + nx;
        if (seen[n] || cells[n] !== r || free.has(key)) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
  }
  return out;
}

/** One grid step of the block's cells along `d` with the others flowing: each run of the block along a row shifts one
 *  step and the cell in front of it goes to the place behind it. `out`: the block room whose run would leave the
 *  outline. */
function flow(w: Walk, block: ReadonlySet<string>, d: XY): { cells: string[] } | { out: string } {
  const [dx, dy] = d;
  const s = dx || dy;
  const cells = w.cells.slice();
  const lines = dx ? w.H : w.W;
  const len = dx ? w.W : w.H;
  const idx = (line: number, p: number) => (dx ? line * w.W + p : p * w.W + line);
  for (let line = 0; line < lines; line++) {
    let p = 0;
    while (p < len) {
      if (!block.has(w.cells[idx(line, p)])) {
        p++;
        continue;
      }
      const a = p;
      while (p < len && block.has(w.cells[idx(line, p)])) p++;
      const b = p - 1;
      const front = s > 0 ? b + 1 : a - 1;
      const back = s > 0 ? a : b;
      if (front < 0 || front >= len || w.cells[idx(line, front)] === OUT) return { out: w.cells[idx(line, s > 0 ? b : a)] };
      cells[idx(line, back)] = w.cells[idx(line, front)];
      for (let q = a; q <= b; q++) cells[idx(line, q + s)] = w.cells[idx(line, q)];
    }
  }
  return { cells };
}

/** Why a grid step is not made: a moving or pushed room would leave the outline (`room`), or a free-standing wall would
 *  cut a moving room (`torn`); `pushed` the rooms the step would have pushed. */
type Halt = { why: "outline" | "torn"; room: string; pushed: string[] };

/**
 * One grid step of the rooms `rooms` along `d`: the others flow (`flow`); a room the flow would cut in two (more parts
 * than before) is pushed (joins the block for this step), again until none would be; then the block's doors, room lines
 * and free-standing walls move with it.
 */
function unit(w: Walk, rooms: readonly string[], d: XY, order: (rs: Iterable<string>) => string[]): { walk: Walk; pushed: string[] } | Halt {
  const before = partsOf(w, w.cells, new Set(w.free.map((e) => e.key)));
  const block = new Set(rooms);
  const pushed: string[] = [];
  for (;;) {
    const f = flow(w, block, d);
    if ("out" in f) return { why: "outline", room: f.out, pushed };
    const free = w.free.map((e) => (block.has(e.room) ? { ...e, key: shiftKey(e.key, d) } : e));
    const after = partsOf(w, f.cells, new Set(free.map((e) => e.key)));
    const cut = order([...after.keys()].filter((r) => !block.has(r) && after.get(r)! > (before.get(r) ?? 1)));
    if (cut.length) {
      for (const r of cut) {
        block.add(r);
        pushed.push(r);
      }
      continue;
    }
    const torn = order([...block].filter((r) => (after.get(r) ?? 0) > (before.get(r) ?? 1)));
    if (torn.length) return { why: "torn", room: torn[0], pushed };
    const moved = new Set(w.moved);
    const doors = w.doors.map((e, i) => {
      if (isEntranceFrom(e.from) || !(block.has(e.room) || block.has(e.from))) return e;
      moved.add(i);
      return { ...e, at: [e.at[0] + d[0], e.at[1] + d[1]] as XYg };
    });
    const open = w.open.map((e) => (block.has(e.rooms[0]) || block.has(e.rooms[1]) ? { ...e, key: shiftKey(e.key, d) } : e));
    const shift = new Map(w.shift);
    for (const r of block) {
      const v = shift.get(r) ?? [0, 0];
      shift.set(r, [v[0] + d[0], v[1] + d[1]]);
    }
    const all = [...w.pushed, ...pushed.filter((r) => !w.pushed.includes(r))];
    return { walk: { ...w, cells: f.cells, doors, free, open, shift, pushed: all, moved }, pushed };
  }
}

/** The plan of a walk: its cells, door entries and lists written into a copy of `start` (a room line kept only where
 *  its two rooms are still the two rooms it lay between; a free-standing wall side kept where one room lies on both
 *  sides; `normalise` later names them again). */
function planOf(start: EditPlan, w: Walk): EditPlan {
  const grid = start.grid.map((row, r) => {
    const y = start.grid.length - 1 - r;
    let s = "";
    for (let x = 0; x < row.length; x++) s += row[x] === "#" || !isRoom(row[x]) ? row[x] : at(w, x, y);
    return s;
  });
  const p: EditPlan = { ...start, grid, doors: w.doors.map((d) => ({ ...d })) };
  if ("walls" in start || w.free.length) {
    const walls: { room: string; at: XY }[] = [];
    for (const e of w.free) {
      const [a, b] = cellsOfKey(e.key);
      const la = at(w, a[0], a[1]);
      if (la !== OUT && la === at(w, b[0], b[1])) walls.push({ room: la, at: atOfKey(e.key) });
    }
    p.walls = walls;
  }
  if ("open" in start || w.open.length) {
    const open: { rooms: string[]; at: XY }[] = [];
    for (const e of w.open) {
      const [a, b] = cellsOfKey(e.key);
      const pair = [at(w, a[0], a[1]), at(w, b[0], b[1])].sort();
      const was = [...e.rooms].sort();
      if (pair[0] === was[0] && pair[1] === was[1] && pair[0] !== pair[1]) open.push({ rooms: pair, at: atOfKey(e.key) });
    }
    p.open = open;
  }
  return p;
}

// ── the step ──

const keyOf = (s: readonly number[]) => `${+s[0].toFixed(3)},${+s[1].toFixed(3)}`;
const doorKey = (d: DoorChange) => `${d.room}|${d.from}|${d.sides.map((s) => s.join(",")).join(";")}`;

/** The sides of the plan between rooms `a` and `b` as runs of `n` consecutive sides on one grid line, each side free of
 *  `taken` (other doors, room lines). */
function runsBetween(plan: EditPlan, a: string, b: string, n: number, taken: ReadonlySet<string>): XYg[][] {
  const H = plan.grid.length;
  const W = Math.max(0, ...plan.grid.map((r) => r.length));
  const ok = (s: XYg) => !taken.has(keyOf(s)) && holdsBetween(plan, [s], a, b);
  const out: XYg[][] = [];
  for (let X = 0; X <= W; X++)
    for (let y = 0; y + n <= H; y++) {
      const run: XYg[] = Array.from({ length: n }, (_, i) => [X, y + i + 0.5] as XYg);
      if (run.every(ok)) out.push(run);
    }
  for (let Y = 0; Y <= H; Y++)
    for (let x = 0; x + n <= W; x++) {
      const run: XYg[] = Array.from({ length: n }, (_, i) => [x + i + 0.5, Y] as XYg);
      if (run.every(ok)) out.push(run);
    }
  return out;
}

const midOf = (sides: readonly XYg[]): XY => [sides.reduce((s, q) => s + q[0], 0) / sides.length, sides.reduce((s, q) => s + q[1], 0) / sides.length];

/** `n` consecutive sides of the brief's entrance wall nearest to `mid` whose inside cells are all room `room`. */
function entranceIn(plan: EditPlan, brief: Ctx["brief"], mid: XY, n: number, room: string): XYg[] | null {
  let best: { sides: XYg[]; d: number } | null = null;
  for (const st of brief.entrance_wall ?? []) {
    const ss = stretchSides(st);
    for (let k = 0; k + n <= ss.length; k++) {
      const part = ss.slice(k, k + n);
      if (!part.every((s) => insideRoom(plan, s) === room)) continue;
      const m = midOf(part);
      const d = Math.hypot(m[0] - mid[0], m[1] - mid[1]);
      if (!best || d < best.d - 1e-9) best = { sides: part, d };
    }
  }
  return best?.sides ?? null;
}

/** The rooms of a step in the drawing's order, those present in the plan; null when one is not there. */
function roomsOf(plan: EditPlan, rooms: readonly unknown[]): string[] | null {
  const present = new Set(plan.grid.join(""));
  const rs: string[] = [];
  for (const r of rooms) {
    if (typeof r !== "string" || r.length !== 1 || !isRoom(r) || !present.has(r)) return null;
    if (!rs.includes(r)) rs.push(r);
  }
  return roomOrder(plan, rs);
}

/** The step's walk: the legs made one grid step at a time from the state's plan, or why it stops (after `done` steps). */
function walkLegs(plan: EditPlan, rooms: readonly string[], legs: readonly { d: XY; n: number }[]): { walk: Walk; pushedAt: string[][] } | { halt: Halt; walk: Walk } {
  const order = (rs: Iterable<string>) => roomOrder(plan, rs);
  let w = walkOf(plan);
  const pushedAt: string[][] = [];
  for (const leg of legs)
    for (let i = 0; i < leg.n; i++) {
      const r = unit(w, rooms, leg.d, order);
      if ("why" in r) return { halt: r, walk: w };
      w = r.walk;
      pushedAt.push(r.pushed);
    }
  return { walk: w, pushedAt };
}

/** The words of a halt: "the bath reaches the apartment's outline"; "the kitchen would be cut in two, and pushed along
 *  it reaches the apartment's outline"; "a free-standing wall would cut the bath". */
function haltWords(plan: EditPlan, h: Halt): string {
  const words = roomWords(plan);
  if (h.why === "torn") return `a free-standing wall would cut ${words(h.room)} in two`;
  if (!h.pushed.length) return `${words(h.room)} reaches the apartment's outline`;
  const who = h.pushed.length === 1 && h.pushed[0] === h.room ? "it" : words(h.room);
  return `${and(h.pushed.map(words))} would be cut in two, and pushed along ${who} reaches the apartment's outline`;
}

const haltStop = (plan: EditPlan, h: Halt): Stop => ({ why: h.why === "torn" ? "parts" : "outline", region: h.room, row: null, words: haltWords(plan, h) });

/**
 * The plan after a walk, finished: the doors of the moved rooms that no longer lie between their two rooms go to the
 * nearest place on the wall between them (from where they stood before the step), the entrance stays in its room
 * (refused where it cannot), the other doors settle, the architect's furniture moves with its rooms, and on a plan with lists
 * the rooms are recognised (a part a free-standing wall now closes becomes a room).
 */
function finish(state: EditorState, w: Walk, ctx: Ctx): RoomOutcome {
  const start = state.plan;
  const G = ctx.brief.grid_m || G_DEFAULT;
  const words0 = roomWords(start);
  let p = planOf(start, w);
  const notes: string[] = [];
  // the doors of the moved rooms: where they no longer lie between their two rooms, to the nearest run of the wall
  // between them, from where they stood before the step
  const groups = doorGroups(start);
  const taken = new Set<string>();
  for (const e of p.doors) taken.add(keyOf(e.at));
  for (const e of (p.open as { at: number[] }[] | undefined) ?? []) taken.add(keyOf(e.at));
  for (const k of impliedOpenSides(p)) taken.add(keyOf(atOfKey(k)));
  for (const g of groups) {
    if (isEntranceFrom(g.from) || !g.idx.some((i) => w.moved.has(i))) continue;
    const now = g.idx.map((i) => p.doors[i].at);
    if (holdsBetween(p, now, g.room, g.from)) continue;
    for (const s of now) taken.delete(keyOf(s));
    const mid = midOf(g.sides);
    let best: { run: XYg[]; d: number } | null = null;
    for (const run of runsBetween(p, g.room, g.from, g.sides.length, taken)) {
      const m = midOf(run);
      const d = Math.hypot(m[0] - mid[0], m[1] - mid[1]);
      if (!best || d < best.d - 1e-9) best = { run, d };
    }
    if (!best) {
      for (const s of now) taken.add(keyOf(s));
      continue;   // it settles below: slid along its line, or dropped and named
    }
    const run = best.run;
    const sorted = [...g.idx].sort((a, b) => (start.doors[a].at[0] - start.doors[b].at[0]) || (start.doors[a].at[1] - start.doors[b].at[1]));
    const place = new Map(sorted.map((i, j) => [i, run[j]] as const));
    p = { ...p, doors: p.doors.map((e, i) => (place.has(i) ? { ...e, at: [place.get(i)![0], place.get(i)![1]] as XYg } : e)) };
    for (const s of run) taken.add(keyOf(s));
    notes.push(best.d < 1e-9 ? `${doorWords(start, g)} stays where it was` : `${doorWords(start, g)} goes to the wall between them nearest to where it was`);
  }
  // the entrance stays in the room it opened into
  const e0 = groups.find((g) => isEntranceFrom(g.from));
  if (e0) {
    const was = e0.sides.map((s) => insideRoom(start, s));
    const E = was[0];
    const now = e0.sides.map((s) => insideRoom(p, s));
    if (E && was.every((r) => r === E) && !now.every((r) => r === E)) {
      const covers = [...new Set(now.filter((r): r is string => !!r && r !== E))];
      const lead = covers.length ? `${and(covers.map(words0))} would cover the entrance` : `${words0(E)} would leave the entrance`;
      if (ctx.brief.entrance && ctx.brief.entrance.length) return refusal(state, `${lead}: the brief fixes it`);
      const to = entranceIn(p, ctx.brief, midOf(e0.sides), e0.sides.length, E);
      if (!to) return refusal(state, `${lead}: no place on the entrance wall inside ${words0(E)}`);
      const sorted = [...e0.idx].sort((a, b) => (start.doors[a].at[0] - start.doors[b].at[0]) || (start.doors[a].at[1] - start.doors[b].at[1]));
      const place = new Map(sorted.map((i, j) => [i, to[j]] as const));
      p = { ...p, doors: p.doors.map((d, i) => (place.has(i) ? { ...d, room: E, at: [place.get(i)![0], place.get(i)![1]] as XYg } : d)) };
      notes.push(`the entrance moved along the entrance wall, staying in ${words0(E)}`);
    }
  }
  const st = settleDoors(p, start, ctx.brief, { entrance: "stay" });
  p = st.plan;
  // The architect's furniture of the rooms that moved goes with them
  const fr = furnitureRooms(p);
  if (fr) {
    let changed = false;
    const out: Record<string, typeof fr[string]> = {};
    for (const [r, pcs] of Object.entries(fr)) {
      const v = w.shift.get(r);
      if (v && (v[0] || v[1])) {
        changed = true;
        out[r] = pcs.map((pc) => mapPiece(pc, (q) => [q[0] + v[0] * G, q[1] + v[1] * G]));
      } else out[r] = pcs;
    }
    if (changed) p = withFurniture(p, out);
  }
  // the free-standing walls of other rooms the moved rooms now stand over
  const overrun = new Set<string>();
  for (const e of w.free) {
    if (w.shift.has(e.room)) continue;
    const [a, b] = cellsOfKey(e.key);
    const la = at(w, a[0], a[1]);
    if (la !== e.room && la === at(w, b[0], b[1]) && w.shift.has(la)) overrun.add(`${e.room}|${la}`);
  }
  for (const k of overrun) {
    const [r, into] = k.split("|");
    notes.push(`the free-standing wall of ${words0(r)} stays where it stood, now in ${words0(into)}`);
  }
  // pushed rooms, in words
  for (const r of w.pushed) {
    const v = w.shift.get(r) ?? [0, 0];
    notes.push(`${words0(r)} is pushed along ${metres((Math.abs(v[0]) + Math.abs(v[1])) * G)}`);
  }
  const made: Made[] = [];
  if (hasLists(p)) {
    const rec = closeRegions(p, [], G);
    for (const [ch, from] of rec.created) made.push({ room: ch, from, cells: rec.plan.grid.join("").split(ch).length - 1 });
    notes.push(...rec.notes);
    p = rec.plan;
  }
  p = normalise(p);
  const shifted: Record<string, XY> = {};
  for (const [r, v] of w.shift) shifted[r] = [v[0], v[1]];
  return { state: { plan: p, splits: keptSplits(p, state.splits) }, notes: [...notes, ...st.notes], changed: true, refused: null, stop: null, dropped: st.dropped, made, gone: [], pushed: [...w.pushed], shifted };
}

const refusal = (state: EditorState, words: string, why: Stop["why"] = "outline"): RoomOutcome => ({ ...unchanged(state, words), stop: { why, region: OUT, row: null, words } });

/**
 * Move the rooms `rooms` along the legs `legs` (grid units; each leg along one axis) as one step: the others flow into
 * the place they leave, a room that would be cut in two is pushed along, doors and the entrance stay in their rooms
 * (see the head of this file). Refused, with the words of the stop, where a moving or pushed room would leave the
 * outline, a free-standing wall would cut a moving room, or the entrance could not stay in its room.
 */
export function roomMove(state: EditorState, rooms: readonly unknown[], legs: readonly unknown[], ctx: Ctx): RoomOutcome {
  const rs = Array.isArray(rooms) ? roomsOf(state.plan, rooms) : null;
  if (!rs || !rs.length) return unchanged(state, NO_ROOM);
  const ls = Array.isArray(legs) ? legsOf(legs) : null;
  if (!ls) return unchanged(state, NOT_ALONG);
  if (!ls.length || ls.every((l) => l.n === 0)) return unchanged(state);
  const r = walkLegs(state.plan, rs, ls);
  if ("halt" in r) return { ...unchanged(state, haltWords(state.plan, r.halt)), stop: haltStop(state.plan, r.halt) };
  return finish(state, r.walk, ctx);
}

/** The step's few words: "the kitchen moved 2.5 m"; "the bath moved 2.5 m, then 1.25 m, pushing the kitchen";
 *  "the kitchen and the bath moved together 0.625 m". */
export function roomMoveWords(before: EditorState, step: { rooms: readonly unknown[]; legs: readonly unknown[] }, after: Outcome, G: number): string {
  const rs = roomsOf(before.plan, step.rooms) ?? [];
  const words = roomWords(before.plan);
  const ls = legsOf(step.legs) ?? [];
  const by = ls.map((l) => metres(l.n * G)).join(", then ");
  const who = rs.length ? and(rs.map(words)) : "a room";
  const pushed = ((after as RoomOutcome).pushed ?? []).filter((r) => !rs.includes(r));
  return `${who} moved${rs.length > 1 ? " together" : ""} ${by}${pushed.length ? `, pushing ${and(pushed.map(words))} along` : ""}`;
}

// ── a drag's range one way (the detents of EDITOR2.md 4.4) ──

/** What the step to `k` does that the step before did not: it pushes a room for the first time (`push`), a door is
 *  dropped (`door`), the block first meets a free-standing wall of another room (`free`), the entrance first moves
 *  (`entrance`). `ahead` reads one step before it (the pause), `now` at the step. */
export type RoomEvent = { k: number; kind: "push" | "door" | "free" | "entrance"; ahead: string; now: string };
/** A room drag's range along `axis` one way (`dir`) after the legs before it: the hard limit and why, the outcome of
 *  every step up to it (index k - 1), the events on the way and the detents (one step before each event). */
export type RoomRange = { axis: LegAxis; dir: 1 | -1; hard: number; stop: Stop | null; outcomes: RoomOutcome[]; events: RoomEvent[]; detents: number[] };

const unitOf = (axis: LegAxis, dir: 1 | -1): XY => (axis === "x" ? [dir, 0] : [0, dir]);
const entranceKey = (plan: EditPlan) => plan.doors.filter((d) => isEntranceFrom(d.from)).map((d) => keyOf(d.at)).sort().join(";");

/** The free-standing walls of rooms that did not move which a moved room's cell touches: [the wall's room, the moved
 *  room], once each pair, in the order of the walls. */
function freeContacts(w: Walk): [string, string][] {
  const out: [string, string][] = [];
  for (const e of w.free) {
    if (w.shift.has(e.room)) continue;
    const [a, b] = cellsOfKey(e.key);
    for (const c of [a, b]) {
      const r = at(w, c[0], c[1]);
      if (w.shift.has(r) && !out.some((x) => x[0] === e.room && x[1] === r)) out.push([e.room, r]);
    }
  }
  return out;
}

/** The range of rooms `rooms` moved along `axis` one way after the legs `legs`: every step up to the hard limit made,
 *  and what each does. */
export function roomRange(state: EditorState, rooms: readonly string[], legs: readonly XY[], axis: LegAxis, dir: 1 | -1, ctx: Ctx): RoomRange {
  const out: RoomRange = { axis, dir, hard: 0, stop: null, outcomes: [], events: [], detents: [] };
  const rs = roomsOf(state.plan, rooms);
  const ls = legsOf(legs);
  if (!rs || !rs.length || !ls) {
    out.stop = { why: "fixed", region: OUT, row: null, words: NO_ROOM };
    return out;
  }
  const first = walkLegs(state.plan, rs, ls);
  if ("halt" in first) {
    out.stop = haltStop(state.plan, first.halt);
    return out;
  }
  const order = (xs: Iterable<string>) => roomOrder(state.plan, xs);
  const words0 = roomWords(state.plan);
  const d = unitOf(axis, dir);
  let w = first.walk;
  let prev: { plan: EditPlan; dropped: DoorChange[] } = ls.length ? (() => {
    const o = finish(state, w, ctx);
    return { plan: o.state.plan, dropped: o.dropped ?? [] };
  })() : { plan: state.plan, dropped: [] };
  const pushedSeen = new Set<string>();
  let entranceSeen = false;
  let contacts = freeContacts(w).length;
  const far = w.W + w.H + 2;
  for (let k = 1; k <= far; k++) {
    const r = unit(w, rs, d, order);
    if ("why" in r) {
      out.stop = haltStop(state.plan, r);
      break;
    }
    // as the step gives it (`ops.apply`): a door it moves loses a direction set by hand (AP60)
    const o = keepHand(state.plan, finish(state, r.walk, ctx));
    if (!o.changed) {
      out.stop = o.stop ?? { why: "outline", region: OUT, row: null, words: o.refused ?? "the room stops here" };
      break;
    }
    out.outcomes.push(o);
    out.hard = k;
    const fresh = r.pushed.filter((x) => !pushedSeen.has(x));
    if (fresh.length) {
      for (const x of fresh) pushedSeen.add(x);
      const who = and(fresh.map(words0));
      out.events.push({ k, kind: "push", ahead: `one more step cuts ${who} in two: drag on to push ${fresh.length > 1 ? "them" : "it"} along`, now: `pushes ${who} along` });
    }
    const was = new Set(prev.dropped.map(doorKey));
    for (const x of o.dropped ?? []) {
      if (was.has(doorKey(x))) continue;
      const dw = doorWords(state.plan, x);
      out.events.push({ k, kind: "door", ahead: `one more step and ${dw} is dropped`, now: `${dw} is dropped` });
    }
    const c = freeContacts(r.walk);
    if (c.length > 0 && contacts === 0) {
      const [of, by] = c[0];
      out.events.push({ k, kind: "free", ahead: `one more step and ${words0(by)} meets the free-standing wall of ${words0(of)}: it stays where it stands`, now: `the free-standing wall of ${words0(of)} stays where it stands` });
    }
    contacts = c.length;
    if (!entranceSeen && entranceKey(o.state.plan) !== entranceKey(prev.plan)) {
      entranceSeen = true;
      const note = o.notes.find((x) => x.startsWith("the entrance moved"));
      const e = note ? note.replace("the entrance moved", "the entrance moves") : "the entrance goes back to where it was";
      out.events.push({ k, kind: "entrance", ahead: `one more step and ${e}`, now: e });
    }
    prev = { plan: o.state.plan, dropped: o.dropped ?? [] };
    w = r.walk;
  }
  out.detents = [...new Set(out.events.map((e) => e.k - 1))].sort((a, b) => a - b);
  return out;
}

// ── the gesture (pure): the legs follow the pointer ──

/** A room drag in progress: the legs made (`legs`, each along one axis), the leg in progress along `axis` the way `dir`
 *  (`k` steps, signed, after the pauses and the limit), `held` the detent it pauses at (null: none), `stopped` the
 *  pointer is past the limit. */
export type RoomDraft = { legs: XY[]; axis: LegAxis | null; dir: 1 | -1; k: number; held: number | null; stopped: boolean };

export const roomBegin = (): RoomDraft => ({ legs: [], axis: null, dir: 1, k: 0, held: null, stopped: false });

const other = (a: LegAxis): LegAxis => (a === "x" ? "y" : "x");
const comp = (v: XY, a: LegAxis) => (a === "x" ? v[0] : v[1]);
const vec = (a: LegAxis, n: number): XY => (a === "x" ? [n, 0] : [0, n]);
const axisOfLeg = (l: XY): LegAxis => (l[0] !== 0 ? "x" : "y");
const endOf = (legs: readonly XY[]): XY => legs.reduce<XY>((s, l) => [s[0] + l[0], s[1] + l[1]], [0, 0]);

/** The legs of the step the draft would make: the legs made and the leg in progress. */
export const draftLegs = (d: RoomDraft): XY[] => (d.k && d.axis ? [...d.legs, vec(d.axis, d.k)] : d.legs.map((l) => [l[0], l[1]] as XY));

/**
 * The draft after the pointer moved to `v` (the pointer's way from the press, in grid units of the plan's frame, not
 * rounded). The leg in progress follows the pointer along the axis it leads along, in whole steps, pausing at the
 * detents of its range (`range`, for the legs before it) and never past its limit; where the hand turns (the leg at
 * least one step long and the pointer more than one step off its line) the leg is made and a new one starts across;
 * back onto the line of the leg before (within half a step of it, more than half a step along it) that leg is taken up
 * again. `hold`: how many steps of the pointer a detent holds (`gestures.ts` detentSteps).
 */
export function roomFollow(d: RoomDraft, v: XY, range: (legs: XY[], axis: LegAxis, dir: 1 | -1) => { hard: number; detents: readonly number[] }, hold = 1): RoomDraft {
  const legs = d.legs.map((l) => [l[0], l[1]] as XY);
  while (legs.length) {
    const ax = axisOfLeg(legs[legs.length - 1]);
    const E = endOf(legs);
    const r: XY = [v[0] - E[0], v[1] - E[1]];
    if (Math.abs(comp(r, other(ax))) < 0.5 && Math.abs(comp(r, ax)) > 0.5) legs.pop();
    else break;
  }
  const count = (ls: XY[], axis: LegAxis) => {
    const E = endOf(ls);
    const u = comp([v[0] - E[0], v[1] - E[1]], axis);
    const dir: 1 | -1 = u >= 0 ? 1 : -1;
    const rg = range(ls, axis, dir);
    const r = detentSteps(Math.abs(u), rg.detents, rg.hard, hold);
    return { k: dir * r.k, dir, held: r.held, stopped: r.stopped };
  };
  let E = endOf(legs);
  let rel: XY = [v[0] - E[0], v[1] - E[1]];
  let axis: LegAxis;
  if (legs.length) axis = other(axisOfLeg(legs[legs.length - 1]));
  else {
    const lead: LegAxis = Math.abs(rel[0]) >= Math.abs(rel[1]) ? "x" : "y";
    axis = d.axis && !d.legs.length && d.k !== 0 && Math.abs(Math.round(comp(rel, d.axis))) >= 1 ? d.axis : lead;
  }
  let c = count(legs, axis);
  if (Math.abs(c.k) >= 1 && Math.abs(comp(rel, other(axis))) > 1) {
    legs.push(vec(axis, c.k));
    E = endOf(legs);
    rel = [v[0] - E[0], v[1] - E[1]];
    axis = other(axis);
    c = count(legs, axis);
  }
  return { legs, axis, dir: c.dir, k: c.k, held: c.held, stopped: c.stopped };
}
