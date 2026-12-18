// Walls as data in the editor (EDITOR2.md 2.2 to 2.4, AP41, AP43; package N2, handover H118): the editor's side of the
// plan's model M2 (P0, `studio/plan2.ts`). Every unit side inside the apartment is a wall, a room line (open: no wall, no
// door), a door or nothing; a free-standing wall is a wall with one room on both sides; rooms are the regions that
// walls, room lines and doors enclose. The editor keeps the plan in its stored form (drawing format 2: today's `grid`,
// `legend` and `doors`, plus `open` and `walls` only where a room line or a free wall exists, `plan2.write`), so a plan
// without them is today's plan byte for byte and every step on it does what it did (N1).
//
// Old plans are read as 2.2 says: a wall wherever two rooms meet, no free walls, and an Open kitchen's side to the room
// it opens onto open (`segments.ts` openToOf, the side today's drawing dashes). The Open kitchen stays a type of the
// editor, its open side implied by its type and never written into `open`, until the studio stores plans with lists
// (P3): so every save keeps today's form (`plan.ts` saveProblems). P0's `lift@1` (a Kitchen with room lines) is the
// studio's reading for the check and the measures, not the editor's.
//
// After a step that changes sides, the rooms are recognised by the identity rule of 2.4 (`plan2.settle`): a region
// keeps the room whose cells it holds most (the cells a step swept vote for nobody); a room divided keeps its larger
// part and the others become new rooms of its type; rooms joined keep the larger one's name; a room left without cells
// is gone. Doors and lists re-read their rooms; the architect's furniture goes with the cells it stands on.
import {
  atOf, cellsOfSide, charAt as charAt2, doorSides, isFormat2, keySide, malformed, read, regions, settle, sideAt, sideKey, sidesIn, state as stateOf2, withStates, write,
} from "../plan2";
import type { Cell, Model, Plan2, State } from "../plan2";
import { cellsOf } from "./cells";
import type { EditPlan } from "./cells";
import { centreOf, furnitureRooms, withFurniture } from "./furniture";
import type { FPiece } from "./furniture";
import { G_DEFAULT, OUT, aptMap, regionAt, sideKeyOf } from "./grid";
import type { XY } from "./grid";
import { openToOf, piecesOf, roomOrder, roomWords } from "./segments";
import type { SegRef, Segment, Stop } from "./segments";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { EDITOR_OPS } from "../../texts/editorOps";
import type { Touched } from "../../texts/editorOps";

const tx = () => textsIn(EDITOR_OPS);

const asPlan2 = (p: EditPlan) => p as unknown as Plan2;
const asEdit = (p: Plan2) => p as unknown as EditPlan;
const ckey = (c: readonly number[]) => `${c[0]},${c[1]}`;

/** The plan holds a room line or a free-standing wall (drawing format 2): until P3 it cannot be saved. */
export const hasLists = (plan: unknown): boolean => isFormat2(plan);

/** P0's model of a plan (`plan2.read`): the room map, the doors, the listed room lines and every wall side. */
export const modelOf = (plan: EditPlan): Model => read(asPlan2(plan));

/** The plan in its stored form after its cells, legend or doors changed: each entry of `open` and `walls` named again
 *  by the rooms beside it, an entry that no longer applies left out (a room line now inside one room, a free wall now
 *  between two rooms, which is then a room wall), a list left empty dropped (`plan2.write`). A plan without the lists
 *  comes back as it is. */
export function normalise(plan: EditPlan): EditPlan {
  if (!("open" in plan) && !("walls" in plan)) return plan;
  return asEdit(write(read(asPlan2(plan))));
}

/** The listed sides of a plan, as side keys: its free-standing walls and its room lines (those that apply). */
export function listedSides(plan: EditPlan): { free: Set<string>; open: Set<string> } {
  const m = aptMap(plan);
  return { free: new Set(m.free ?? []), open: new Set(m.open ?? []) };
}

/** The sides an Open kitchen opens by its type (2.2): every side it shares with the living room or studio it opens
 *  onto (`openToOf`), as side keys. */
export function impliedOpen(plan: EditPlan): Set<string> {
  const m = aptMap(plan);
  const pieces = piecesOf(m);
  const to = openToOf(plan, m, pieces);
  const out = new Set<string>();
  for (const p of pieces) if (p.low !== OUT && p.high !== OUT && p.low !== p.high && (to[p.low] === p.high || to[p.high] === p.low)) out.add(sideKeyOf(p.axis, p.line, p.at));
  return out;
}

/** The state of every side of the apartment as the editor reads it (2.2): P0's state, an Open kitchen's side to the
 *  room it opens onto open. Keyed by side key, in P0's order of sides. */
export function statesOf(plan: EditPlan): Map<string, State> {
  const m = modelOf(plan);
  const implied = impliedOpen(plan);
  const ds = doorSides(m);
  const out = new Map<string, State>();
  for (const s of sidesIn(m)) {
    const k = sideKey(s);
    const st = stateOf2(m, s, ds);
    out.set(k, st === "wall" && implied.has(k) ? "open" : st);
  }
  return out;
}

/** The regions of the plan (cells connected across sides of state none), each in grid order (`plan2.regions`). */
export const regionsOf = (plan: EditPlan): Cell[][] => regions(modelOf(plan));

/** The number of regions each room's letter covers. */
export function regionCount(plan: EditPlan): Map<string, number> {
  const m = modelOf(plan);
  const out = new Map<string, number>();
  for (const reg of regions(m)) {
    const ch = charAt2(m, reg[0]);
    out.set(ch, (out.get(ch) ?? 0) + 1);
  }
  return out;
}

/** The sides of a wall (a segment or a stretch of one) as side keys. */
export function sidesOfWall(w: { axis: "v" | "h"; line: number; from: number; to: number }): string[] {
  const out: string[] = [];
  for (let t = w.from; t < w.to; t++) out.push(sideKeyOf(w.axis, w.line, t));
  return out;
}

// ── the rooms recognised (EDITOR2.md 2.4) ──

/** What recognising the rooms did: the rooms made (`[new, from]`), joined (`[gone, into]`) and gone, the doors it
 *  dropped (a door now inside one room) and the notes to show. */
export type Recognised = { plan: EditPlan; created: [string, string][]; joined: [string, string][]; gone: string[]; dropped: { room: string; from: string; at: number[] }[]; notes: string[] };

/**
 * Sides set to a state ({none | wall | open: side keys}; an outline side never changes; a side set loses its door
 * entries) and the rooms recognised by the identity rule of 2.4 (`plan2.withStates`, `plan2.settle`; `swept`: the
 * cells the step swept, which vote for nobody). The plan comes back in its stored form; the doors re-read their rooms
 * (one now inside a room is dropped); the architect's furniture of a room that is gone goes with it, and their pieces standing in
 * a room made from their room go with that room. Notes in words, the rooms named as the plan before the step names them.
 */
export function recognise(plan: EditPlan, changes: Record<string, string[]> = {}, swept: readonly XY[] = [], G: number = G_DEFAULT): Recognised {
  const m0 = modelOf(plan);
  const m1 = Object.keys(changes).length ? withStates(m0, changes) : m0;
  const [q, notes] = settle(m1, swept.map((c) => [c[0], c[1]] as Cell));
  let p = asEdit(write(q));
  const dropped = notes.doors_dropped.map((i) => m1.doors[i]).map((d) => ({ room: d.room, from: d.from, at: [...d.at] }));
  // The architect's furniture: a room gone takes its pieces; a room made takes the pieces of its room standing in it
  const fr = furnitureRooms(p);
  if (fr) {
    const rooms: Record<string, FPiece[]> = {};
    for (const [r, pcs] of Object.entries(fr)) if (r in p.legend) rooms[r] = pcs;
    const cells = cellsOf(p);
    for (const [ch, from] of notes.created) {
      const mine = rooms[from];
      if (!mine) continue;
      const inNew = new Set((cells.get(ch) ?? []).map(ckey));
      const at = (pc: FPiece) => {
        const c = centreOf(pc);
        return inNew.has(ckey([Math.floor(c[0] / G), Math.floor(c[1] / G)]));
      };
      const moved = mine.filter(at);
      if (moved.length) {
        rooms[from] = mine.filter((pc) => !at(pc));
        if (!rooms[from].length) delete rooms[from];
        rooms[ch] = moved;
      }
    }
    if (JSON.stringify(rooms) !== JSON.stringify(fr)) p = withFurniture(p, rooms);
  }
  const before = roomWords(plan);
  const after = roomWords(p);
  const out: string[] = [];
  for (const [g, into] of notes.joined) out.push(tx().roomJoins(before(g), before(into)));
  for (const g of notes.gone) out.push(tx().isGone(before(g)));
  for (const [ch, from] of notes.created) out.push(tx().dividedNow(before(from), areaWords(p, ch, G), after(ch)));
  return { plan: p, created: notes.created, joined: notes.joined, gone: notes.gone, dropped, notes: out };
}

const areaWords = (p: EditPlan, ch: string, G: number) => tx().area((cellsOf(p).get(ch)?.length ?? 0) * G * G);

/** The rooms recognised after a step that changed cells on a plan with free-standing walls (a wall move, N2): where the
 *  free walls now close a part of a room, it becomes a room of its own (the identity rule, `recognise`); `swept` the
 *  cells the step swept. A plan without free walls comes back as it is (its rooms are its letters' pieces, N1). */
export function closeRegions(plan: EditPlan, swept: readonly XY[] = [], G: number = G_DEFAULT): Recognised {
  const none: Recognised = { plan, created: [], joined: [], gone: [], dropped: [], notes: [] };
  if (!Array.isArray(plan.walls) || !plan.walls.length) return none;
  return recognise(plan, {}, swept, G);
}

// ── the invariants the editor keeps (EDITOR2.md 2.2) ──

/**
 * Why a plan breaks what the editor keeps after every step (EDITOR2.md 2.2), empty when it keeps it: a readable plan
 * (P0's `malformed`: the outline's cells, rooms of the legend, every listed side and door where it may lie); every
 * region holds exactly one room's letter; two cells of different rooms never meet across nothing (a wall, a room line
 * or a door between them); room lines and doors only between two rooms; the plan in its stored form (its lists as
 * `plan2.write` writes them). With `before`, the plan the step started from: nothing outside the outline changed, and
 * no room covers more regions than it did (a new room one region).
 */
export function invariantProblems(rows: readonly string[], plan: EditPlan, zones: readonly string[] = [], before: EditPlan | null = null): string[] {
  const probs = malformed(rows, plan, zones);
  if (probs.length) return probs;
  const m = modelOf(plan);
  const ds = doorSides(m);
  for (const reg of regions(m)) {
    const letters = [...new Set(reg.map((c) => charAt2(m, c)))];
    if (letters.length !== 1) probs.push(tx().regionHolds(ckey(reg[0]), letters.sort().join(", ")));
  }
  for (const s of sidesIn(m)) {
    const [a, b] = cellsOfSide(s);
    const la = charAt2(m, a);
    const lb = charAt2(m, b);
    const st = stateOf2(m, s, ds);
    if (la !== OUT && lb !== OUT && la !== lb && st === "none") probs.push(tx().meetAcrossNothing(la, lb, String(atOf(s))));
    if (st === "open" && (la === OUT || lb === OUT || la === lb)) probs.push(tx().lineMayNot(String(atOf(s))));
  }
  for (const k of m.open) {
    const [a, b] = cellsOfSide(keySide(k));
    if (charAt2(m, a) === charAt2(m, b)) probs.push(tx().lineInside(String(atOf(keySide(k)))));
  }
  if (JSON.stringify(normalise(plan)) !== JSON.stringify(plan)) probs.push(tx().notStoredForm);
  if (before) {
    const out = (p: EditPlan) => p.grid.map((r) => r.replace(/[^#]/g, "."));
    if (JSON.stringify(out(plan)) !== JSON.stringify(out(before))) probs.push(tx().cellOutsideChanged);
    const was = regionCount(before);
    for (const [ch, n] of regionCount(plan)) {
      const max = Math.max(1, was.get(ch) ?? 1);
      if (n > max) probs.push(`${roomWords(plan)(ch)} covers ${n} regions, ${max} before`);
    }
  }
  return probs;
}

/** The rooms of the plan in the drawing's order (for notes). */
export const roomsInOrder = (plan: EditPlan): string[] => roomOrder(plan, cellsOf(plan).keys());

// ── free-standing walls that move, lengthen and follow (N3, EDITOR2.md 3.1, 4.2) ──

/** The plan's free-standing wall sides with `drop` taken out and `add` put in (side keys), as `walls` entries named by
 *  the room beside each; `normalise` afterwards keeps those that stand inside one room (a side now between two rooms
 *  is a room wall, one on the outline is the outline). */
export function withWallSides(plan: EditPlan, drop: Iterable<string>, add: Iterable<string>): EditPlan {
  const out = new Set(drop);
  const kept = ((plan.walls as { room: string; at: number[] }[] | undefined) ?? []).filter((e) => {
    const s = sideAt(e.at);
    return !s || !out.has(sideKey(s));
  });
  const have = new Set(kept.map((e) => sideAt(e.at)).filter((s): s is NonNullable<typeof s> => !!s).map(sideKey));
  const m = aptMap(plan);
  for (const k of add) {
    if (have.has(k)) continue;
    have.add(k);
    const s = keySide(k);
    const [a] = cellsOfSide(s);
    const ch = regionAt(m, a[0], a[1]);
    kept.push({ room: ch, at: atOf(s) });
  }
  const p: EditPlan = { ...plan, walls: kept };
  if (!kept.length) delete p.walls;
  return p;
}

/** A free-standing wall attached to another wall: a free segment across it whose end (`end`) lies on its line within
 *  its run, its two ends included (EDITOR2.md 3.1: it stretches when that wall moves). */
export type Attached = { seg: Segment; end: "from" | "to" };

/** The free-standing walls attached to wall `s` (a segment or a stretch of one), among the segments `segs`. */
export function attachedFree(segs: readonly Segment[], s: SegRef): Attached[] {
  const out: Attached[] = [];
  for (const f of segs) {
    if (f.kind !== "free" || f.axis === s.axis || f.line < s.from || f.line > s.to) continue;
    if (f.from === s.line) out.push({ seg: f, end: "from" });
    else if (f.to === s.line) out.push({ seg: f, end: "to" });
  }
  return out;
}

/** The plan with the attached free-standing walls `att` stretched to the new line `line` of the wall they hang on: the
 *  end on it follows, the other end stays; on the side the wall moves to they shorten (to nothing: gone), on the other
 *  side they lengthen. */
export function stretchFree(plan: EditPlan, att: readonly Attached[], line: number): EditPlan {
  if (!att.length) return plan;
  const drop: string[] = [];
  const add: string[] = [];
  for (const a of att) {
    drop.push(...sidesOfWall(a.seg));
    const lo = a.end === "from" ? line : a.seg.from;
    const hi = a.end === "to" ? line : a.seg.to;
    for (let t = lo; t < hi; t++) add.push(sideKeyOf(a.seg.axis, a.seg.line, t));
  }
  return withWallSides(plan, drop, add);
}

/** The plan with the free-standing wall `s` moved `k` steps across itself (its sides only; `normalise` drops those that
 *  land on a wall or the outline: there it joins that wall). */
export function shiftFree(plan: EditPlan, s: SegRef, k: number): EditPlan {
  const mine = sidesOfWall(s);
  return withWallSides(plan, mine, mine.map((key) => {
    const [ax, line, at] = keySide(key);
    return sideKeyOf(ax, line + k, at);
  }));
}

/** How far a free-standing wall can move one way (`dir`): until one of its sides lands on a side that is not open floor
 *  (a wall, a room line, a door, the outline), where it joins that wall (EDITOR2.md 4.2: the detent before it, then it
 *  joins and is no longer free). `name`: a room in words. */
export function freeReachOf(plan: EditPlan, s: SegRef, dir: 1 | -1, name: (r: string) => string = (r) => r): { k: number; stop: Stop } {
  const m = modelOf(plan);
  const ds = doorSides(m);
  const far = m.W + m.H + 2;
  let best: { k: number; key: string } | null = null;
  for (let t = s.from; t < s.to; t++)
    for (let d = 1; d <= far; d++) {
      const key = sideKeyOf(s.axis, s.line + dir * d, t);
      if (stateOf2(m, keySide(key), ds) === "none") continue;
      if (!best || d < best.k) best = { k: d, key };
      break;
    }
  if (!best) return { k: 0, stop: { why: "outline", region: OUT, row: null, words: tx().freeReachesOutline } };
  const [a, b] = cellsOfSide(keySide(best.key));
  const la = charAt2(m, a);
  const lb = charAt2(m, b);
  const what: Touched = la === OUT || lb === OUT ? { kind: "outline" } : la === lb ? { kind: "free", room: name(la) } : { kind: "between", a: name(la), b: name(lb) };
  const at = keySide(best.key)[2];
  return { k: best.k, stop: { why: "meets", region: la === OUT ? lb : la, row: at, words: tx().freeJoins(what) } };
}
