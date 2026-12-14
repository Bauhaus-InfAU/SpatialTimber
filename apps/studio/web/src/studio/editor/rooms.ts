// Rooms in the editor (EDITOR.md 1.3, 2.3 to 2.5): delete a room (its floor joins the neighbour it shares the most wall
// with; on a tie the larger since N1, EDITOR2.md 3.5), remove a wall (the smaller room joins the larger; an open side
// makes the open kitchen part of its living room; a stretch of a wall removes the wall, since on today's cell model the
// rest cannot stand free), change a room's type; the door rule of a new room (its automatic door), which the cut of AP28
// uses (`cut.ts`; the rectangle drawing of 2.4 was dropped, AP29). A room joining another never leaves a door into an
// open kitchen (N1 fixes the slip H113 found). No operation here raises the number of parts of any room (counted
// 4-connected); a wall move may, and makes the part cut off a room of its own (`move.ts`). Since N2 (walls as data,
// EDITOR2.md 2.4, 3.5, 7.8): Delete on a free-standing wall removes it; on a room line (listed in the plan) it joins the
// two rooms; on a room wall or a stretch of one with `rest` (the page asks for it once the studio saves plans with
// lists, `plan.ts` LISTS_SAVED) only its own pieces go: the two rooms join by the identity rule (the larger keeps its
// name) and what is left of the wall between them stands free (`walls.ts` recognise). The lists follow every change.
// Since N4 (EDITOR2.md 3.4, 3.6, 4.5; AP41): a wall or a marked stretch of one is opened (its pieces become a room
// line: no wall, no door; the two rooms stay two rooms), made a wall again, or given a door of its width (`setSides`,
// `doorStretch`); every refusal tied to the Open kitchen type is gone (a room joining an open kitchen keeps its doors, a
// room retyped to one keeps its doors): a kitchen opened to the living room is an open kitchen. An existing Open
// kitchen reads as before (its side to its living room or studio open by its type); a piece of that side made a wall
// makes it a Kitchen whose other pieces of that side are listed room lines (P0's lift, `lift@1`, on the editor's
// reading). Plans with room lines are saved once the studio stores them (`plan.ts` LISTS_SAVED, P3).
import { OPEN_KITCHEN, ROOM_TYPES, cellsOf, doorGroups } from "./cells";
import type { DoorGroup, EditPlan, XYg } from "./cells";
import { doorSpan, doorWords, impliedOpenSides, isEntranceFrom, settleDoors, spanOf } from "./doors";
import type { Span } from "./doors";
import { furnitureRooms, withFurniture } from "./furniture";
import { G_DEFAULT, OUT, aptMap, partsOf, setCells } from "./grid";
import type { RegionMap } from "./grid";
import { keptSplits, resolveWall, segmentsOfState, unchanged } from "./move";
import type { Ctx, EditorState, Outcome } from "./ops";
import { fixedWords, metres, piecesOf, roomOrder, roomWords } from "./segments";
import type { SegRef, Segment, WallPiece } from "./segments";
import { LISTS_SAVED } from "./plan";
import { listedSides, normalise, recognise, sidesOfWall } from "./walls";

const CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** The types a room can have: the nine room types and the ticked zone types (DP24). */
export const typesOf = (ctx: Pick<Ctx, "zones">): string[] => [...ROOM_TYPES, ...(ctx.zones ?? [])];
export const knownType = (ctx: Pick<Ctx, "zones">, t: string) => ROOM_TYPES.includes(t) || (ctx.zones ?? []).some((z) => z.toLowerCase() === t.toLowerCase());

/** The rooms present in the grid, in the drawing's order. */
export const roomsOf = (plan: EditPlan): string[] => roomOrder(plan, cellsOf(plan).keys());

/** The number of wall pieces room `r` shares with each other room (the outline not counted). */
export function sharedWith(pieces: readonly WallPiece[], r: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of pieces) {
    const o = p.low === r ? p.high : p.high === r ? p.low : null;
    if (o === null || o === OUT || o === r) continue;
    out.set(o, (out.get(o) ?? 0) + 1);
  }
  return out;
}

const parts = (m: RegionMap, r: string) => partsOf(m, r);

/** Room `r` joins room `n`: its cells, its doors to other rooms (doors between the two removed), the entrance into it;
 *  its legend entry and its furniture go. Refused when `n` would get more parts than it has. Since N4 (AP41) a door of
 *  `r` that then lies between `n` and an open kitchen stays (N1 removed it, H113 walk-through step 13: an open kitchen
 *  got no door). */
export function mergeInto(state: EditorState, r: string, n: string, ctx: Ctx): Outcome {
  const plan = state.plan;
  const words = roomWords(plan);
  const cells = cellsOf(plan).get(r) ?? [];
  const before = aptMap(plan);
  let p = setCells(plan, cells.map(([x, y]) => [x, y, n] as [number, number, string]));
  const after = aptMap(p);
  const p0 = parts(before, n);
  const p1 = parts(after, n);
  if (p1 > p0) return unchanged(state, `${words(n)} would be in ${p1 === 2 ? "two" : p1} parts`);
  const legend = { ...p.legend };
  delete legend[r];
  const notes: string[] = [];
  const drop = new Set<number>();
  for (const g of doorGroups(plan)) {
    if (isEntranceFrom(g.from)) continue;
    if ((g.room === r && g.from === n) || (g.room === n && g.from === r)) g.idx.forEach((i) => drop.add(i));
  }
  const doors = p.doors
    .filter((_, i) => !drop.has(i))
    .map((d) => (isEntranceFrom(d.from) ? (d.room === r ? { ...d, room: n } : d) : { ...d, room: d.room === r ? n : d.room, from: d.from === r ? n : d.from }));
  p = { ...p, legend, doors };
  const fr = furnitureRooms(p);
  if (fr && r in fr) {
    const rest = { ...fr };
    delete rest[r];
    p = withFurniture(p, rest);
  }
  const st = settleDoors(p, plan, ctx.brief);
  const q = normalise(st.plan);
  return { state: { plan: q, splits: keptSplits(q, state.splits) }, notes: [...notes, ...st.notes], changed: true, refused: null, dropped: st.dropped };
}

/** Delete room `r`: its cells go to the neighbouring room it shares the most wall pieces with (outline pieces not
 *  counted); on a tie the larger, then the room with a door to it, then the first in the legend (N1, EDITOR2.md 3.5:
 *  before, the door came first, which gave an old kitchen to a new kitchen whose cut had taken its door). */
export function deleteRoom(state: EditorState, r: string, ctx: Ctx): Outcome {
  const plan = state.plan;
  const rooms = roomsOf(plan);
  if (!rooms.includes(r)) return unchanged(state, "no such room");
  if (rooms.length === 1) return unchanged(state, "the only room cannot go");
  const shared = sharedWith(piecesOf(aptMap(plan)), r);
  if (!shared.size) return unchanged(state, `${roomWords(plan)(r)} touches no other room`);
  const n = neighbourFor(plan, r, shared);
  return mergeInto(state, r, n, ctx);
}

/** The neighbour a deleted room joins (open point 1 of EDITOR.md: the longest shared wall; on a tie the larger, then
 *  a door to it, then the legend's order). */
export function neighbourFor(plan: EditPlan, r: string, shared: Map<string, number>): string {
  const cells = cellsOf(plan);
  const order = roomsOf(plan);
  const door = new Set<string>();
  for (const g of doorGroups(plan)) {
    if (isEntranceFrom(g.from)) continue;
    if (g.room === r) door.add(g.from);
    if (g.from === r) door.add(g.room);
  }
  const cand = [...shared.keys()];
  cand.sort((a, b) =>
    shared.get(b)! - shared.get(a)! ||
    (cells.get(b)?.length ?? 0) - (cells.get(a)?.length ?? 0) ||
    +door.has(b) - +door.has(a) ||
    order.indexOf(a) - order.indexOf(b),
  );
  return cand[0];
}

/** Remove a wall (a segment between two rooms, or a stretch of one): the smaller room (cells; on a tie the later in the
 *  legend) joins the larger, which keeps its name and type, every wall between them going; removing an open kitchen's
 *  open side makes the open kitchen part of its living room. Since N2: a free-standing wall (or a stretch of it) just
 *  goes; a room line listed in the plan, and a room wall with `restFree`, lose only their own pieces (`removePieces`). */
export function removeWall(state: EditorState, ref: SegRef, ctx: Ctx, restFree: boolean = false): Outcome {
  const w = resolveWall(segmentsOfState(state), ref);
  const s = w?.seg ?? null;
  if (!s) return unchanged(state, "this wall is no longer there");
  if (!s.movable) return unchanged(state, fixedWords(s));
  const plan = state.plan;
  if (s.kind === "free") return removePieces(state, s, ctx);
  const listedOpen = listedSides(plan).open;
  if (s.kind === "open" && sidesOfWall(s).every((k) => listedOpen.has(k))) return removePieces(state, s, ctx);
  if (restFree && s.kind === "room") return removePieces(state, s, ctx);
  if (s.kind === "open") {
    const k = plan.legend[s.low] === OPEN_KITCHEN ? s.low : s.high;
    return mergeInto(state, k, k === s.low ? s.high : s.low, ctx);
  }
  const cells = cellsOf(plan);
  const order = roomsOf(plan);
  const nl = cells.get(s.low)?.length ?? 0;
  const nh = cells.get(s.high)?.length ?? 0;
  const smaller = nl < nh ? s.low : nh < nl ? s.high : order.indexOf(s.low) > order.indexOf(s.high) ? s.low : s.high;
  return mergeInto(state, smaller, smaller === s.low ? s.high : s.low, ctx);
}

/** The pieces of a wall (a segment or a stretch, `s` with its run) removed (EDITOR2.md 2.4, 3.5): a free-standing wall
 *  just goes; between two rooms they join by the identity rule (the larger keeps its name and type; the doors between
 *  them go, the others stay), and what is left of the wall between them stands free, named in the notes. */
export function removePieces(state: EditorState, s: Segment, ctx: Ctx): Outcome {
  const plan = state.plan;
  const G = ctx.brief.grid_m || G_DEFAULT;
  const freeBefore = listedSides(plan).free.size;
  const rec = recognise(plan, { none: sidesOfWall(s) }, [], G);
  const st = settleDoors(rec.plan, plan, ctx.brief);
  const p = normalise(st.plan);
  const notes = [...rec.notes];
  const left = listedSides(p).free.size - freeBefore;
  if (s.kind !== "free" && left > 0) {
    const words = roomWords(plan);
    notes.push(`what is left of the wall between ${words(s.low)} and ${words(s.high)} stands free (${metres(left * G)})`);
  }
  return { state: { plan: p, splits: keptSplits(p, state.splits) }, notes: [...notes, ...st.notes], changed: true, refused: null, dropped: st.dropped };
}

/** The character is free for a new room (one character of the plan's alphabet, in no legend entry and no cell). */
export const charFree = (plan: EditPlan, room: string) => room.length === 1 && CHARS.includes(room) && !(room in plan.legend) && !plan.grid.some((r) => r.includes(room));

/** The door rule of a new room (EDITOR.md 2.4, kept by the cut of AP28): a door of 2 sides in the middle of the
 *  longest straight wall rooms `a` and `b` share, when that wall is at least 2 sides long, neither room is an open
 *  kitchen and no door takes those sides; `from` the room it opens from. The plan with the door, or null. */
export function autoDoor(plan: EditPlan, a: string, b: string, from: string): EditPlan | null {
  if (plan.legend[a] === OPEN_KITCHEN || plan.legend[b] === OPEN_KITCHEN) return null;
  const shared = piecesOf(aptMap(plan)).filter((q) => !q.tag && ((q.low === a && q.high === b) || (q.low === b && q.high === a)));
  const run = longestRunOf(shared);
  if (!run || run.len < 2) return null;
  const start = run.start + Math.floor((run.len - 2) / 2);
  const sides: XYg[] = [0, 1].map((i) => (run.axis === "v" ? [run.line, start + i + 0.5] : [start + i + 0.5, run.line]) as XYg);
  const taken = new Set(plan.doors.map((d) => `${d.at[0]},${d.at[1]}`));
  if (!sides.every((s) => !taken.has(`${s[0]},${s[1]}`))) return null;
  const room = from === a ? b : a;
  return { ...plan, doors: [...plan.doors, ...sides.map((s) => ({ room, from, at: s }))] };
}

/** The longest straight run of pieces (the first on a tie: vertical lines first, by line, then along). */
export function longestRunOf(pieces: readonly WallPiece[]): { axis: "v" | "h"; line: number; start: number; len: number } | null {
  const sorted = [...pieces].sort((a, b) => (a.axis === b.axis ? 0 : a.axis === "v" ? -1 : 1) || a.line - b.line || a.at - b.at);
  let best: { axis: "v" | "h"; line: number; start: number; len: number } | null = null;
  let cur: { axis: "v" | "h"; line: number; start: number; len: number } | null = null;
  for (const q of sorted) {
    if (cur && cur.axis === q.axis && cur.line === q.line && cur.start + cur.len === q.at) cur.len++;
    else cur = { axis: q.axis, line: q.line, start: q.at, len: 1 };
    if (!best || cur.len > best.len) best = { ...cur };
  }
  return best;
}

/** Change a room's type; the architect's furniture of the room goes back to the program's. Since N4 (AP41) a room that becomes
 *  an open kitchen keeps its doors (before, they were removed and named: an open kitchen got no door). */
export function retypeRoom(state: EditorState, room: string, type: string, ctx: Ctx): Outcome {
  const plan = state.plan;
  if (!(room in plan.legend)) return unchanged(state, "no such room");
  if (!knownType(ctx, type)) return unchanged(state, `unknown room type ${type}`);
  if (plan.legend[room] === type) return unchanged(state);
  let p: EditPlan = { ...plan, legend: { ...plan.legend, [room]: type } };
  const notes: string[] = [];
  const fr = furnitureRooms(p);
  if (fr && room in fr) {
    const rest = { ...fr };
    delete rest[room];
    p = withFurniture(p, rest);
    notes.push(`your furniture of ${roomWords(plan)(room)} goes back to the program's`);
  }
  return { state: { plan: p, splits: keptSplits(p, state.splits) }, notes, changed: true, refused: null };
}

// ── a wall or a stretch of one opened, made a wall again, given a door (N4, EDITOR2.md 3.4, 4.5) ──

/** The side key (`v:X:y`, `h:Y:x`) of a door entry's side. */
const keyOfAt = (at: readonly number[]) => (Math.abs(at[0] - Math.round(at[0])) < 1e-9 ? `v:${Math.round(at[0])}:${Math.floor(at[1])}` : `h:${Math.round(at[1])}:${Math.floor(at[0])}`);

/** The doors with a side among `keys` (side keys), each with how many of its sides lie outside them. */
function doorsOnKeys(plan: EditPlan, keys: ReadonlySet<string>): { g: DoorGroup; left: number }[] {
  const out: { g: DoorGroup; left: number }[] = [];
  for (const g of doorGroups(plan)) {
    if (isEntranceFrom(g.from)) continue;
    const on = g.sides.filter((x) => keys.has(keyOfAt(x))).length;
    if (on) out.push({ g, left: g.sides.length - on });
  }
  return out;
}

/** What becomes of the doors on a stretch whose sides change: gone, or narrower (in words). */
function doorNotes(plan: EditPlan, hit: readonly { g: DoorGroup; left: number }[], G: number): string[] {
  return hit.map(({ g, left }) => (left ? `${doorWords(plan, g)} is now ${metres(left * G)} wide` : `${doorWords(plan, g)} goes`));
}

/**
 * The sides of a wall (a segment or a stretch of one, `ref`) between two rooms set to `to` (EDITOR2.md 3.4, 4.5):
 * `open`, a room line (no wall, no door: the two rooms stay two rooms, the check reads the opening; a kitchen opened to
 * the living room is the open kitchen of AP41), or `wall` again. A door on the stretch goes with the sides it loses (a
 * door partly on it keeps its other sides), named. On an Open kitchen's side to the room it opens onto (open by its
 * type, an old plan's reading) `wall` makes the kitchen a Kitchen whose other pieces of that side stay open as room
 * lines (P0's lift on the editor's reading); when none stays open it is a closed Kitchen. Refused on the outline and on
 * a free-standing wall (one room on both sides: it can only go); unchanged where the sides are so already.
 */
export function setSides(state: EditorState, ref: SegRef, to: "wall" | "open", ctx: Ctx): Outcome {
  const w = resolveWall(segmentsOfState(state), ref);
  const s = w?.seg ?? null;
  if (!s) return unchanged(state, "this wall is no longer there");
  if (!s.movable) return unchanged(state, fixedWords(s));
  if (s.kind === "free") return unchanged(state, to === "open" ? "a free-standing wall stands inside one room: it cannot be opened, only removed (Delete)" : "this is a wall already");
  const plan = state.plan;
  const G = ctx.brief.grid_m || G_DEFAULT;
  const words = roomWords(plan);
  const keys = sidesOfWall(s);
  const mine = new Set(keys);
  const listed = listedSides(plan).open;
  const implied = impliedOpenSides(plan);
  const hit = doorsOnKeys(plan, mine);
  const doorKeys = new Set(hit.flatMap(({ g }) => g.sides.map(keyOfAt)).filter((k) => mine.has(k)));
  let base = plan;
  const changes: Record<string, string[]> = {};
  const notes: string[] = [];
  if (to === "open") {
    const change = keys.filter((k) => !listed.has(k) && !implied.has(k));
    if (!change.length) return unchanged(state, "this piece of the wall is open already");
    changes.open = change;
  } else {
    const lifted = keys.filter((k) => implied.has(k));
    const change = keys.filter((k) => listed.has(k) || doorKeys.has(k) || implied.has(k));
    if (!change.length) return unchanged(state, "this piece is a wall already");
    changes.wall = change;
    if (lifted.length) {
      // an Open kitchen's side: the kitchen becomes a Kitchen, the rest of the side it opens by its type a listed room line
      const k = plan.legend[s.low] === OPEN_KITCHEN ? s.low : s.high;
      const host = k === s.low ? s.high : s.low;
      const kc = new Set((cellsOf(plan).get(k) ?? []).map(([x, y]) => `${x},${y}`));
      const touches = (key: string) => {
        const [ax, line, at] = key.split(":");
        const L = Number(line);
        const t = Number(at);
        const cells = ax === "v" ? [`${L - 1},${t}`, `${L},${t}`] : [`${t},${L - 1}`, `${t},${L}`];
        return cells.some((c) => kc.has(c));
      };
      const rest = [...implied].filter((x) => touches(x) && !mine.has(x));
      if (rest.length) changes.open = rest;
      base = { ...plan, legend: { ...plan.legend, [k]: "Kitchen" } };
      notes.push(rest.length ? `${words(k)}'s side to ${words(host)} is now a wall here and open beside it: a kitchen with an opening` : `${words(k)}'s side to ${words(host)} is now a wall: a closed kitchen`);
    }
  }
  const rec = recognise(base, changes, [], G);
  const p = normalise(rec.plan);
  return { state: { plan: p, splits: keptSplits(p, state.splits) }, notes: [...doorNotes(plan, hit, G), ...notes, ...rec.notes], changed: true, refused: null };
}

/** A door on a wall (a segment, a stretch of one, or any run of sides between two rooms, `ref`) whose width is the
 *  run (EDITOR2.md 3.6, 4.5; `doors.ts` doorSpan): the doors on it give way, the first one's direction kept, so a door
 *  whose end is dragged stays the same door. */
export function doorStretch(state: EditorState, ref: SegRef, ctx: Ctx): Outcome {
  const r = doorSpan(state.plan, { axis: ref.axis, line: ref.line, from: ref.from, to: ref.to });
  if (!r.changed) return unchanged(state, r.refused);
  const G = ctx.brief.grid_m || G_DEFAULT;
  const p = normalise(r.plan);
  const gone = r.was.slice(1).map((g) => `${doorWords(state.plan, g)} joins it`);
  return { state: { plan: p, splits: keptSplits(p, state.splits) }, notes: r.was.length > 1 ? [`one door of ${metres((ref.to - ref.from) * G)}: ${gone.join(", ")}`] : [], changed: true, refused: null };
}

/** The door a door step made or changed, as the selection follows it: the door with a side on the span. */
export function doorOnSpan(plan: EditPlan, sp: Span): XYg | null {
  const g = doorGroups(plan).find((x) => !isEntranceFrom(x.from) && x.sides.some((y) => {
    const q = spanOf({ sides: [y] });
    return q.axis === sp.axis && Math.abs(q.line - sp.line) < 1e-9 && q.lo >= sp.from - 1e-9 && q.hi <= sp.to + 1e-9;
  }));
  return g ? g.sides[0] : null;
}

/** The types a room's list offers (EDITOR2.md 3.6, AP41): once the studio saves plans with room lines (`LISTS_SAVED`,
 *  P3) the Open kitchen is no longer offered (a kitchen with an opened wall is an open kitchen), except as the type a
 *  room has (an old plan reads as before); until then it is, as the way to an open kitchen the studio can save. */
export function typesToOffer(types: readonly string[], current: string | null, listsSaved: boolean = LISTS_SAVED): string[] {
  return listsSaved ? types.filter((t) => t !== OPEN_KITCHEN || t === current) : [...types];
}
