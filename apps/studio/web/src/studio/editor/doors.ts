// Doors and the entrance in the editor (EDITOR.md 1.3, 2.1, 2.6). A door is a group of consecutive door entries on one
// grid line with the same two rooms (`cells.ts` doorGroups), 1 to 3 sides wide. After cells change, a door whose
// sides no longer lie between its two rooms slides along its grid line to the nearest place where they do (outward both
// ways, the lower place first on a tie) or is dropped and named; the entrance, when the cells inside it no longer belong
// to one room, moves along the entrance wall to the nearest place inside one room, keeping its width. Doors move to the
// nearest place on a wall between two rooms where their width fits, are added (2 sides, the rule of `toggleDoor`) and
// removed; `from` is the room nearer the entrance through the doors (the door tree, `doorDepth`; since N4 also
// through the openings, `reachDepth`).
// The door's direction (AP30, AP60, protocol 4): automatic unless set by hand. Automatic (AP60, `studio/doorRule.ts`):
// the leaf opens into `room` (the entrance into the apartment), hinged at the end of the opening nearer the room's
// corner along that wall, so it opens toward the larger part of the room; it is not stored but derived wherever a door
// is drawn or its swing is used (`autoDetails`, `doorDirection`, `swingsOf`, the canvas's `planDoors`), so it follows
// any change of the room's shape or of the door's place by itself. Set by hand (AP30, the two arrows, F and Shift+F,
// `setDoorDetail`; on the entrance on all its entries): both details stored on every entry of the door, `hinge` ("low"
// or "high": the end of the opening the leaf turns on, the lower or higher coordinate along its grid line) and `opens`
// ("room" or "from": the room the leaf swings into; for the entrance, out of the apartment), the entry at the door's
// low end counting. A door entry holding either detail is set by hand (`handOf`; an old plan's `hinge: "high"` or
// `opens: "from"` alone counts so, the other detail its old default); one holding neither is automatic. A hand-set
// direction is kept while the door stays where it is (its sides unchanged) and dropped, the door automatic again, once
// it moves: dragged, slid along its line after a change of the cells, carried by a wall, resized, the entrance moved
// along its wall (`keepHandInPlace`, after every step). The chip's way back (`setDoorAuto`) drops it too.
// Since N2 (walls as data, EDITOR2.md 2.2, 4.2, 4.5): a door never lies on a room line (a piece of wall that is open)
// nor in a free-standing wall (one room on both sides), and doors never slide onto a room line. The entrance trap of
// the walk-through (H113 1.3 step 6, H114): a new wall drawn into the middle of the entrance no longer moves the
// entrance along its wall by itself; it stays where it is, now opening into two rooms, the note says so and the architect
// drags it (`settleDoors` with `entrance: "stay"`, which the cut uses; a wall move keeps its announced pause and move).
// Since N4 (EDITOR2.md 3.6, 4.5; AP41): a room has any number of doors, of any width, on any wall between two rooms,
// an open kitchen's too (every refusal tied to the Open kitchen type is gone). A door is put on a marked stretch of a
// wall with the stretch's width (`doorSpan`; the doors on the stretch give way to it, its room lines become the door),
// and a selected door is widened or narrowed by dragging one of its ends (`doorEndRange`: along plain wall between its
// two rooms, never touching another door, past an open piece or across a wall meeting its line). D at a point on a
// room line makes those sides a wall with the door in it; a door dragged never lands on a room line, nor on an Open
// kitchen's side to the room it opens onto. `from` is the room nearer the entrance through doors and openings.
import { cellsOf, charAt, doorGroups, isRoom, roomNames, sideCells, sideNear, stretchSides } from "./cells";
import type { Door, DoorGroup, EditBrief, EditPlan, XYg } from "./cells";
import { OUT, aptMap, regionAt, sideKeyOf } from "./grid";
import type { XY } from "./grid";
import { arms, openToOf, piecesOf } from "./segments";
import { drawnWidth } from "../canvasDraw";
import { autoHinge } from "../doorRule";
import type { RuleOut } from "../doorRule";
import { roomLoops } from "../editDraw";
import { DOOR_DRAWN_M } from "../look";
import type { DoorWidths } from "../settings";

export const ENTRANCE = "entrance";
export const isEntranceFrom = (from: string) => from === ENTRANCE || from === "?entrance";
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

export type Hinge = "low" | "high";
export type Opens = "room" | "from";
/** A door's direction as drawn (AP30, AP60). */
export type DoorDetails = { hinge: Hinge; opens: Opens };
/** The fallback where the rule finds no wall (a door not on its room's boundary) and the tie of the rule: the plan's low
 *  end, into `room`. */
export const DEFAULT_DETAILS: DoorDetails = { hinge: "low", opens: "room" };

/** The direction set by hand on one door entry (AP60): null when it holds neither detail (automatic); an entry holding
 *  one of them (an old plan's `hinge: "high"` or `opens: "from"`) is set by hand, the other detail its old default. */
export function handOf(d: Door): DoorDetails | null {
  const x = d as Door & { hinge?: unknown; opens?: unknown };
  const h = x.hinge === "low" || x.hinge === "high";
  const o = x.opens === "room" || x.opens === "from";
  if (!h && !o) return null;
  return { hinge: x.hinge === "high" ? "high" : "low", opens: x.opens === "from" ? "from" : "room" };
}

/** The hand-set direction of a door group: that of its entry at the low end (`doorGroups` lists `idx` from the low end). */
export const groupHand = (plan: EditPlan, g: { idx: number[] }): DoorDetails | null => (g.idx.length ? handOf(plan.doors[g.idx[0]]) : null);

/** A door entry with its direction set by hand (`det`, both details written) or automatic (null: neither written). */
export function withDetails(d: Door, det: DoorDetails | null): Door {
  const { hinge: _h, opens: _o, ...rest } = d as Door & { hinge?: unknown; opens?: unknown };
  return (det ? { ...rest, hinge: det.hinge, opens: det.opens } : rest) as Door;
}
const sameSide = (a: XYg, b: XYg) => close(a[0], b[0]) && close(a[1], b[1]);
const skey = (s: XYg) => `${+s[0].toFixed(3)},${+s[1].toFixed(3)}`;

/** A side key (`v:X:y`, `h:Y:x`) as the key of the side's midpoint (`skey`). */
function midKey(k: string): string {
  const [kind, line, pos] = k.split(":");
  const L = Number(line);
  const t = Number(pos);
  return skey(kind === "v" ? [L, t + 0.5] : [t + 0.5, L]);
}

/** The sides an Open kitchen opens by its type (EDITOR2.md 2.2, an old plan's reading): every side it shares with the
 *  living room or studio it opens onto (`segments.ts` openToOf), as side keys; a side holding a door left out (a door
 *  wins, as in P0's lift). The same as `walls.ts` impliedOpen but for the doors. */
export function impliedOpenSides(plan: EditPlan): Set<string> {
  const m = aptMap(plan);
  const pieces = piecesOf(m);
  const to = openToOf(plan, m, pieces);
  const doors = new Set(plan.doors.map((d) => skey(d.at)));
  const out = new Set<string>();
  for (const p of pieces) {
    if (p.low === OUT || p.high === OUT || p.low === p.high || p.tag) continue;
    if (to[p.low] !== p.high && to[p.high] !== p.low) continue;
    const k = sideKeyOf(p.axis, p.line, p.at);
    if (!doors.has(midKey(k))) out.add(k);
  }
  return out;
}

/** The plan's room lines (N2) as keys of their midpoints (`skey`), none for a plan without them; with `implied` also
 *  an Open kitchen's side to the room it opens onto (N4). */
function openKeys(plan: EditPlan, implied: boolean = false): Set<string> {
  const out = new Set<string>();
  for (const k of aptMap(plan).open ?? []) out.add(midKey(k));
  if (implied) for (const k of impliedOpenSides(plan)) out.add(midKey(k));
  return out;
}

/** Rooms reached from the entrance through the doors and the openings (room lines, listed or an Open kitchen's side):
 *  char -> the number of doors and openings passed (the entrance room 0). Without openings it is `doorDepth`. */
export function reachDepth(plan: EditPlan): Map<string, number> {
  const adj = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!adj.has(x)) adj.set(x, new Set());
      adj.get(x)!.add(y);
    }
  };
  const starts: string[] = [];
  for (const g of doorGroups(plan)) {
    if (isEntranceFrom(g.from)) starts.push(g.room);
    else link(g.room, g.from);
  }
  const m = aptMap(plan);
  for (const k of [...(m.open ?? []), ...impliedOpenSides(plan)]) {
    const [kind, line, pos] = k.split(":");
    const L = Number(line);
    const t = Number(pos);
    const a = kind === "v" ? regionAt(m, L - 1, t) : regionAt(m, t, L - 1);
    const b = kind === "v" ? regionAt(m, L, t) : regionAt(m, t, L);
    if (a !== OUT && b !== OUT && a !== b) link(a, b);
  }
  const dist = new Map<string, number>();
  const q: string[] = [];
  for (const s of starts)
    if (!dist.has(s)) {
      dist.set(s, 0);
      q.push(s);
    }
  while (q.length) {
    const a = q.shift()!;
    for (const b of adj.get(a) ?? [])
      if (!dist.has(b)) {
        dist.set(b, dist.get(a)! + 1);
        q.push(b);
      }
  }
  return dist;
}

/** The side is a free-standing wall of the plan (N2). */
function freeWallAt(plan: EditPlan, s: XYg): boolean {
  const free = aptMap(plan).free;
  if (!free) return false;
  const v = close(s[0], Math.round(s[0]));
  return free.has(v ? `v:${Math.round(s[0])}:${Math.floor(s[1])}` : `h:${Math.round(s[1])}:${Math.floor(s[0])}`);
}

/** A side on a vertical grid line (x whole) or a horizontal one (y whole). */
export const sideAxis = (s: XYg): "v" | "h" => (close(s[0], Math.round(s[0])) ? "v" : "h");

/** Where a door group lies: its line, its axis and its span along the line (grid units). */
export function spanOf(g: { sides: XYg[] }): { axis: "v" | "h"; line: number; lo: number; hi: number } {
  const axis = sideAxis(g.sides[0]);
  const along = g.sides.map((s) => (axis === "v" ? s[1] : s[0]));
  return { axis, line: axis === "v" ? g.sides[0][0] : g.sides[0][1], lo: Math.min(...along) - 0.5, hi: Math.max(...along) + 0.5 };
}

/** Every side lies between rooms `a` and `b` (either way round). */
export function holdsBetween(plan: EditPlan, sides: readonly XYg[], a: string, b: string): boolean {
  return sides.every((s) => {
    const c = sideCells(s);
    if (!c) return false;
    const p = charAt(plan, ...c[0]);
    const q = charAt(plan, ...c[1]);
    return (p === a && q === b) || (p === b && q === a);
  });
}

/** The room inside an entrance side (the cell of the apartment beside it), or null. */
export function insideRoom(plan: EditPlan, s: XYg): string | null {
  const c = sideCells(s);
  if (!c) return null;
  const a = charAt(plan, ...c[0]);
  const b = charAt(plan, ...c[1]);
  if (isRoom(a) && !isRoom(b)) return a;
  if (isRoom(b) && !isRoom(a)) return b;
  return isRoom(a) ? a : null;
}

const shift = (s: XYg, d: number): XYg => (sideAxis(s) === "v" ? [s[0], s[1] + d] : [s[0] + d, s[1]]);
const lower = (s: string) => s.toLowerCase();

/** "the door between the living room and the bedroom", named as in the plan `names` come from. */
export function doorWords(plan: EditPlan, g: { room: string; from: string }): string {
  const names = roomNames(plan);
  const n = (ch: string) => lower(names[ch] ?? plan.legend[ch] ?? ch);
  return `the door between the ${n(g.from)} and the ${n(g.room)}`;
}

/** The entrance's direction as drawn (AP30, AP60): that of its first door group (the one the canvas draws the entrance
 *  by), set by hand or automatic. */
export function entranceDetails(plan: EditPlan): DoorDetails {
  const g = doorGroups(plan).find((x) => isEntranceFrom(x.from));
  return g ? groupDetails(plan, g) : DEFAULT_DETAILS;
}

/** The entrance's sides and the rooms inside them. */
export function entranceOf(plan: EditPlan): { idx: number[]; sides: XYg[]; rooms: (string | null)[] } {
  const idx: number[] = [];
  plan.doors.forEach((d, i) => {
    if (isEntranceFrom(d.from)) idx.push(i);
  });
  const sides = idx.map((i) => plan.doors[i].at);
  return { idx, sides, rooms: sides.map((s) => insideRoom(plan, s)) };
}

/** `n` consecutive sides of one stretch of the brief's entrance wall nearest to `at` (their middle) whose inside cells
 *  are one room; null when the brief fixes the entrance or no place fits (for n = 2 the place of `entranceSidesNear`). */
export function entranceNear(plan: EditPlan, brief: EditBrief, at: XY, n: number): { sides: XYg[]; room: string } | null {
  if (brief.entrance && brief.entrance.length) return null;
  let best: { sides: XYg[]; room: string; d: number } | null = null;
  for (const st of brief.entrance_wall ?? []) {
    const ss = stretchSides(st);
    for (let k = 0; k + n <= ss.length; k++) {
      const part = ss.slice(k, k + n);
      const rooms = part.map((s) => insideRoom(plan, s));
      const r = rooms[0];
      if (!r || rooms.some((x) => x !== r)) continue;
      const m: XY = [(part[0][0] + part[n - 1][0]) / 2, (part[0][1] + part[n - 1][1]) / 2];
      const d = Math.hypot(m[0] - at[0], m[1] - at[1]);
      if (!best || d < best.d - 1e-9) best = { sides: part, room: r, d };
    }
  }
  return best ? { sides: best.sides, room: best.room } : null;
}

export type DoorChange = { room: string; from: string; sides: XYg[] };
export type Settled = { plan: EditPlan; notes: string[]; dropped: DoorChange[]; slid: { door: DoorChange; to: XYg[] }[]; entrance: "kept" | "moved" | "stuck" };

/**
 * After the cells changed (`plan`, from `before`): legend entries without cells removed; each door whose sides no
 * longer lie between its two rooms slid to the nearest place on its line where they do and that no other door takes,
 * else dropped and named; a door naming a room that is gone dropped and named; the entrance's room set to the room
 * inside it, and when its inside cells no longer belong to one room (they did before), moved along the entrance wall
 * to the nearest place inside one room with its width (stuck where none is or the brief fixes it: the check reports
 * it). `names` of dropped doors come from `before`. With `entrance: "stay"` (a new wall drawn into it, N2's fix of the
 * walk-through's trap) the entrance stays where it is, each of its sides opening into the room inside it, and the note
 * says so. A door never slides onto a room line (N2).
 */
export function settleDoors(plan: EditPlan, before: EditPlan, brief: EditBrief, opts: { entrance?: "move" | "stay" } = {}): Settled {
  const present = new Set(plan.grid.join(""));
  const legend: Record<string, string> = {};
  for (const [k, v] of Object.entries(plan.legend)) if (present.has(k)) legend[k] = v;
  let p: EditPlan = { ...plan, legend };
  const notes: string[] = [];
  const dropped: DoorChange[] = [];
  const slid: { door: DoorChange; to: XYg[] }[] = [];
  const groups = doorGroups(p);
  const taken = openKeys(p);
  for (const g of groups) for (const s of g.sides) taken.add(skey(s));
  const at = p.doors.map((d) => d.at);
  const drop = new Set<number>();
  const H = p.grid.length;
  const W = Math.max(0, ...p.grid.map((r) => r.length));
  const reach = Math.max(W, H) + 1;
  for (const g of groups) {
    if (isEntranceFrom(g.from)) continue;
    const gone = !(g.room in legend) || !(g.from in legend);
    if (!gone && holdsBetween(p, g.sides, g.room, g.from)) continue;
    for (const s of g.sides) taken.delete(skey(s));
    let to: XYg[] | null = null;
    if (!gone)
      for (let d = 1; d <= reach && !to; d++)
        for (const dd of [-d, d]) {
          const cand = g.sides.map((s) => shift(s, dd));
          if (cand.every((s) => !taken.has(skey(s))) && holdsBetween(p, cand, g.room, g.from)) {
            to = cand;
            break;
          }
        }
    const door = { room: g.room, from: g.from, sides: g.sides.map((s) => [s[0], s[1]] as XYg) };
    if (to) {
      g.idx.forEach((i, j) => (at[i] = to![j]));
      for (const s of to) taken.add(skey(s));
      slid.push({ door, to });
    } else {
      g.idx.forEach((i) => drop.add(i));
      dropped.push(door);
      notes.push(`${doorWords(before, g)} dropped: no room left for it`);
    }
  }
  p = { ...p, doors: p.doors.map((d, i) => ({ ...d, at: at[i] })).filter((_, i) => !drop.has(i)) };
  // the entrance
  let entrance: Settled["entrance"] = "kept";
  const e = entranceOf(p);
  if (e.idx.length) {
    const inside = new Set(e.rooms);
    const one = inside.size === 1 && !inside.has(null);
    const was = new Set(entranceOf(before).rooms);
    const wasOne = was.size === 1 && !was.has(null);
    if (one) {
      const r = e.rooms[0]!;
      p = { ...p, doors: p.doors.map((d) => (isEntranceFrom(d.from) && d.room !== r ? { ...d, room: r } : d)) };
    } else {
      const mid: XY = [(e.sides[0][0] + e.sides[e.sides.length - 1][0]) / 2, (e.sides[0][1] + e.sides[e.sides.length - 1][1]) / 2];
      const near = wasOne && opts.entrance !== "stay" ? entranceNear(p, brief, mid, e.sides.length) : null;
      if (near) {
        const first = p.doors.find((d) => isEntranceFrom(d.from))!;
        // moved along its wall: automatic again (AP60)
        p = { ...p, doors: [...p.doors.filter((d) => !isEntranceFrom(d.from)), ...near.sides.map((s) => ({ room: near.room, from: first.from, at: [s[0], s[1]] as XYg }))] };
        entrance = "moved";
        notes.push(`the entrance moved along the entrance wall into ${roomWordsOf(p, near.room)}`);
      } else {
        p = { ...p, doors: p.doors.map((d) => {
          if (!isEntranceFrom(d.from)) return d;
          const r = insideRoom(p, d.at);
          return r && r !== d.room ? { ...d, room: r } : d;
        }) };
        if (wasOne && opts.entrance === "stay") {
          entrance = "stuck";
          const into = [...new Set(entranceOf(p).rooms.filter((r): r is string => !!r))].map((r) => roomWordsOf(p, r));
          notes.push(`the entrance now opens into ${into.join(" and ")}: drag it along its wall`);
        } else if (wasOne) {
          entrance = "stuck";
          notes.push("the entrance now opens into two rooms: no place on the entrance wall inside one room");
        }
      }
    }
  }
  return { plan: p, notes, dropped, slid, entrance };
}

const roomWordsOf = (plan: EditPlan, ch: string) => `the ${lower(roomNames(plan)[ch] ?? plan.legend[ch] ?? ch)}`;

/** The door group with a side at `s` (a side midpoint), or null. */
export function groupAt(plan: EditPlan, s: XYg): DoorGroup | null {
  return doorGroups(plan).find((g) => g.sides.some((x) => sameSide(x, s))) ?? null;
}

/** The door group nearest to point `p` (grid units) within `tol` grid units of its opening, or null. */
export function doorAt(plan: EditPlan, p: XY, tol: number): DoorGroup | null {
  let best: { g: DoorGroup; d: number } | null = null;
  for (const g of doorGroups(plan)) {
    const sp = spanOf(g);
    const [u, v] = sp.axis === "v" ? [p[0], p[1]] : [p[1], p[0]];
    const along = Math.max(sp.lo, Math.min(sp.hi, v));
    const d = Math.hypot(u - sp.line, v - along);
    if (d <= tol + 1e-9 && (!best || d < best.d - 1e-9)) best = { g, d };
  }
  return best?.g ?? null;
}

/** The room a new or moved door between rooms `a` and `b` opens from: the one nearer the entrance through the doors
 *  and, since N4, the openings (`a` on a tie), else the one on the side of `side` (a point; `a` lies left of a
 *  vertical, below a horizontal line). */
export function fromOf(plan: EditPlan, a: string, b: string, axis: "v" | "h", line: number, side: XY | null): string {
  const depth = reachDepth(plan);
  const da = depth.get(a);
  const db = depth.get(b);
  if (da !== undefined && db !== undefined) return da <= db ? a : b;
  if (da !== undefined) return a;
  if (db !== undefined) return b;
  if (!side) return a;
  return (axis === "v" ? side[0] : side[1]) <= line ? a : b;
}

export type DoorResult = { plan: EditPlan; changed: boolean; refused: string | null; note: string | null };
const refuse = (plan: EditPlan, why: string): DoorResult => ({ plan, changed: false, refused: why, note: null });

/** The plan with a door of `sides` (in order along its line) between `room` and `from`, its details `det`, added after
 *  the other doors; a room line listed on one of its sides goes (the door hangs in a wall there, EDITOR2.md 4.5), and
 *  the list with it when it is left empty. */
function putDoor(plan: EditPlan, sides: readonly XYg[], room: string, from: string, det: DoorDetails | null = null): EditPlan {
  const p: EditPlan = { ...plan, doors: [...plan.doors, ...sides.map((x) => withDetails({ room, from, at: [x[0], x[1]] as XYg }, det))] };
  const open = plan.open;
  if (!Array.isArray(open)) return p;
  const mine = new Set(sides.map(skey));
  const kept = (open as { at: XYg }[]).filter((e) => !mine.has(skey(e.at)));
  if (kept.length === open.length) return p;
  if (kept.length) return { ...p, open: kept };
  const { open: _o, ...rest } = p;
  return rest as EditPlan;
}

/** A door of 2 sides centred at `at` (grid units) on the wall between two rooms under it (`toggleDoor`'s rule: the
 *  side nearest, and the next one toward the point's half, else the other way); refused on the outline, in a
 *  free-standing wall, on a door, or where the wall is shorter than 2 sides there. Since N4 (AP41) an open kitchen's
 *  walls take doors like any other, and on a room line the door's sides become a wall with the door in it. */
export function addDoor(plan: EditPlan, at: XY): DoorResult {
  const s = sideNear(at);
  const hit = groupAt(plan, s);
  if (hit) return refuse(plan, isEntranceFrom(hit.from) ? "the entrance is here" : "there is a door here already");
  const c = sideCells(s)!;
  const a = charAt(plan, ...c[0]);
  const b = charAt(plan, ...c[1]);
  if (isRoom(a) && a === b && freeWallAt(plan, s)) return refuse(plan, FREE_DOOR);
  if (!isRoom(a) || !isRoom(b) || a === b) return refuse(plan, "a door goes on a wall between two rooms");
  const axis = sideAxis(s);
  const along = axis === "v" ? at[1] - Math.floor(at[1]) : at[0] - Math.floor(at[0]);
  const step = along >= 0.5 ? 1 : -1;
  const taken = new Set(plan.doors.map((d) => skey(d.at)));
  const fits = (x: XYg) => !taken.has(skey(x)) && holdsBetween(plan, [x], a, b);
  const other = fits(shift(s, step)) ? shift(s, step) : fits(shift(s, -step)) ? shift(s, -step) : null;
  if (!other) return refuse(plan, "the wall between these rooms is too short here for a door of 2 sides");
  const line = axis === "v" ? s[0] : s[1];
  const from = fromOf(plan, a, b, axis, line, at);
  const room = from === a ? b : a;
  const pair = [s, other].sort((u, v) => (axis === "v" ? u[1] - v[1] : u[0] - v[0]));
  return { plan: putDoor(plan, pair, room, from), changed: true, refused: null, note: null };
}

const FREE_DOOR = "a door goes in a wall between two rooms; this wall stands free";

/** A run of cell sides on one grid line: `axis` v (x = line, along y) or h (y = line, along x), from `from` to `to`
 *  (grid units, whole numbers). */
export type Span = { axis: "v" | "h"; line: number; from: number; to: number };

/** The sides of a span, in order along its line. */
export const spanSides = (sp: Span): XYg[] => {
  const out: XYg[] = [];
  for (let t = sp.from; t < sp.to; t++) out.push(sp.axis === "v" ? [sp.line, t + 0.5] : [t + 0.5, sp.line]);
  return out;
};

/** The doors with a side on the span (the entrance never lies there: it is on the outline). */
export const doorsOnSpan = (plan: EditPlan, sp: Span): DoorGroup[] => {
  const mine = new Set(spanSides(sp).map(skey));
  return doorGroups(plan).filter((g) => g.sides.some((x) => mine.has(skey(x))));
};

/**
 * A door whose opening is the span (EDITOR2.md 3.6, 4.5; AP41: any width, any number per room): on a wall between two
 * rooms, its sides becoming door sides (a room line there becomes the wall the door hangs in). The doors with a side on
 * the span give way to it: the door keeps the first one's `room` and `from`, so a door whose end is dragged stays the
 * same door, its direction automatic (AP60: a door resized is a door moved); with none, `from` is the room nearer the
 * entrance (`fromOf`). Refused on
 * the outline, in a free-standing wall, along more than the two rooms' wall, or where it would touch another door
 * between the same two rooms (the two would be one door: drag that door's end instead). Unchanged when the span is a
 * door already.
 */
export function doorSpan(plan: EditPlan, sp: Span): DoorResult & { was: DoorGroup[] } {
  const no = (why: string) => ({ ...refuse(plan, why), was: [] as DoorGroup[] });
  if (!(sp.to > sp.from) || !Number.isInteger(sp.from) || !Number.isInteger(sp.to) || !Number.isInteger(sp.line)) return no("a door spans whole cell sides");
  const sides = spanSides(sp);
  const c = sideCells(sides[0]);
  if (!c) return no("a door goes on a wall between two rooms");
  const a = charAt(plan, ...c[0]);
  const b = charAt(plan, ...c[1]);
  if (isRoom(a) && a === b) return no(freeWallAt(plan, sides[0]) ? FREE_DOOR : "a door goes on a wall between two rooms");
  if (!isRoom(a) || !isRoom(b)) return no("a door goes on a wall between two rooms");
  if (!holdsBetween(plan, sides, a, b)) return no(`a door lies on the wall between two rooms: this piece runs past the wall between ${roomWordsOf(plan, a)} and ${roomWordsOf(plan, b)}`);
  const was = doorsOnSpan(plan, sp);
  const before: XYg = sp.axis === "v" ? [sp.line, sp.from - 0.5] : [sp.from - 0.5, sp.line];
  const after: XYg = sp.axis === "v" ? [sp.line, sp.to + 0.5] : [sp.to + 0.5, sp.line];
  for (const x of [before, after]) {
    const g = groupAt(plan, x);
    if (g && !was.some((x) => x.idx[0] === g.idx[0]) && !isEntranceFrom(g.from) && ((g.room === a && g.from === b) || (g.room === b && g.from === a)))
      return no(`the door would touch ${doorWords(plan, g)}: the two would be one door (drag that door's end to widen it)`);
  }
  if (was.length === 1 && was[0].sides.length === sides.length && sides.every((x) => was[0].sides.some((y) => sameSide(x, y))))
    return { plan, changed: false, refused: "this piece is a door already", note: null, was };
  const first = [...was].sort((g, h) => spanOf(g).lo - spanOf(h).lo)[0] ?? null;
  const from = first ? first.from : fromOf(plan, a, b, sp.axis, sp.line, null);
  const room = first ? first.room : from === a ? b : a;
  const drop = new Set(was.flatMap((g) => g.idx));
  const rest: EditPlan = { ...plan, doors: plan.doors.filter((_, i) => !drop.has(i)) };
  return { plan: putDoor(rest, sides, room, from), changed: true, refused: null, note: null, was };
}

/** How far one end (`lo` or `hi`) of the door with a side at `side` can be dragged along its line (EDITOR2.md 3.6):
 *  between one side from its other end and the last side of plain wall between its two rooms, stopping before a side
 *  that is not plain wall (another door, a room line, an Open kitchen's open side, the end of the two rooms' wall),
 *  before a point where another wall meets its line, and one side short of another door between the same two rooms (the
 *  two would touch and be one door). `min`, `max`: the end's range in grid units along the line; `why`: the words of
 *  the stop at each, null where the door's other end stops it. Null: no door there, or the entrance (its width is the
 *  brief's). */
export function doorEndRange(plan: EditPlan, side: XYg, end: "lo" | "hi"): { min: number; max: number; why: string | null; span: Span; group: DoorGroup } | null {
  const g = groupAt(plan, side);
  if (!g || isEntranceFrom(g.from)) return null;
  const sp = spanOf(g);
  const span: Span = { axis: sp.axis, line: sp.line, from: Math.round(sp.lo), to: Math.round(sp.hi) };
  const c = sideCells(g.sides[0])!;
  const a = charAt(plan, ...c[0]);
  const b = charAt(plan, ...c[1]);
  const doors = new Set(plan.doors.map((d) => skey(d.at)));
  const open = openKeys(plan, true);
  const m = aptMap(plan);
  const sideAtT = (t: number): XYg => (sp.axis === "v" ? [sp.line, t + 0.5] : [t + 0.5, sp.line]);
  const plain = (t: number) => {
    const s = sideAtT(t);
    return !doors.has(skey(s)) && !open.has(skey(s)) && holdsBetween(plan, [s], a, b);
  };
  const samePairDoor = (t: number) => {
    const h = groupAt(plan, sideAtT(t));
    return !!h && !isEntranceFrom(h.from) && ((h.room === a && h.from === b) || (h.room === b && h.from === a));
  };
  // a wall meeting the line at grid point t (a piece across it on either side)
  const meets = (t: number) => {
    const p = sp.axis === "v" ? arms(m, sp.line, t) : arms(m, t, sp.line);
    return sp.axis === "v" ? p.left || p.right : p.up || p.down;
  };
  const why = (t: number, dir: 1 | -1): string => {
    const s = sideAtT(dir > 0 ? t : t - 1);
    if (!holdsBetween(plan, [s], a, b)) return `the wall between ${roomWordsOf(plan, a)} and ${roomWordsOf(plan, b)} ends here`;
    if (doors.has(skey(s))) return "another door is here";
    if (open.has(skey(s))) return "the wall is open here";
    if (meets(t)) return "a wall meets the door's line here";
    return `one more side and it touches the next door between ${roomWordsOf(plan, a)} and ${roomWordsOf(plan, b)}`;
  };
  if (end === "hi") {
    let t = span.to;
    while (!meets(t) && plain(t) && !samePairDoor(t + 1)) t++;
    return { min: span.from + 1, max: t, why: why(t, 1), span, group: g };
  }
  let t = span.from;
  while (!meets(t) && plain(t - 1) && !samePairDoor(t - 2)) t--;
  return { min: t, max: span.to - 1, why: why(t, -1), span, group: g };
}

/** The door with a side at `side` removed; the entrance is not removed. */
export function removeDoor(plan: EditPlan, side: XYg): DoorResult {
  const g = groupAt(plan, side);
  if (!g) return refuse(plan, "no door here");
  if (isEntranceFrom(g.from)) return refuse(plan, "the entrance stays: drag it along the entrance wall");
  const drop = new Set(g.idx);
  return { plan: { ...plan, doors: plan.doors.filter((_, i) => !drop.has(i)) }, changed: true, refused: null, note: `${doorWords(plan, g)} removed` };
}

/** Every place a door `n` sides wide fits: on a wall between two rooms (never the outline), on sides no other door
 *  takes (`ignore`: the door being moved), never on a room line nor (since N4, which dropped the refusal at an open
 *  kitchen's walls) on an Open kitchen's side to the room it opens onto. */
export function doorSpots(plan: EditPlan, n: number, ignore: readonly number[] = []): { sides: XYg[]; a: string; b: string; axis: "v" | "h"; line: number }[] {
  const skip = new Set(ignore);
  const taken = new Set([...plan.doors.filter((_, i) => !skip.has(i)).map((d) => skey(d.at)), ...openKeys(plan, true)]);
  const H = plan.grid.length;
  const W = Math.max(0, ...plan.grid.map((r) => r.length));
  const out: { sides: XYg[]; a: string; b: string; axis: "v" | "h"; line: number }[] = [];
  const tryRun = (axis: "v" | "h", line: number, start: number) => {
    const sides: XYg[] = [];
    for (let i = 0; i < n; i++) sides.push(axis === "v" ? [line, start + i + 0.5] : [start + i + 0.5, line]);
    const c0 = sideCells(sides[0])!;
    const a = charAt(plan, ...c0[0]);
    const b = charAt(plan, ...c0[1]);
    if (!isRoom(a) || !isRoom(b) || a === b) return;
    if (sides.some((s) => taken.has(skey(s)))) return;
    // every side between a (left or below) and b
    for (const s of sides) {
      const c = sideCells(s)!;
      if (charAt(plan, ...c[0]) !== a || charAt(plan, ...c[1]) !== b) return;
    }
    out.push({ sides, a, b, axis, line });
  };
  for (let X = 1; X < W; X++) for (let y = 0; y + n <= H; y++) tryRun("v", X, y);
  for (let Y = 1; Y < H; Y++) for (let x = 0; x + n <= W; x++) tryRun("h", Y, x);
  return out;
}

/** The door with a side at `side` moved to the nearest place to `to` (grid units; its middle) where its width fits;
 *  its rooms become the rooms of that wall, `from` the one nearer the entrance (the door itself left out), else the
 *  one on the side the door came from; its direction automatic (AP60). The entrance moves with `moveEntrance` instead. */
export function moveDoor(plan: EditPlan, side: XYg, to: XY): DoorResult {
  const g = groupAt(plan, side);
  if (!g) return refuse(plan, "no door here");
  if (isEntranceFrom(g.from)) return refuse(plan, "drag the entrance along the entrance wall");
  const n = g.sides.length;
  let best: { spot: ReturnType<typeof doorSpots>[number]; d: number } | null = null;
  for (const spot of doorSpots(plan, n, g.idx)) {
    const m: XY = [(spot.sides[0][0] + spot.sides[n - 1][0]) / 2, (spot.sides[0][1] + spot.sides[n - 1][1]) / 2];
    const d = Math.hypot(m[0] - to[0], m[1] - to[1]);
    if (!best || d < best.d - 1e-9) best = { spot, d };
  }
  if (!best) return refuse(plan, `no wall between two rooms takes a door of ${n} side${n === 1 ? "" : "s"}`);
  const spot = best.spot;
  if (spot.sides.every((s) => g.sides.some((x) => sameSide(x, s)))) return { plan, changed: false, refused: null, note: null };
  const drop = new Set(g.idx);
  const rest: EditPlan = { ...plan, doors: plan.doors.filter((_, i) => !drop.has(i)) };
  const sp = spanOf(g);
  const came: XY = sp.axis === "v" ? [sp.line, (sp.lo + sp.hi) / 2] : [(sp.lo + sp.hi) / 2, sp.line];
  const from = fromOf(rest, spot.a, spot.b, spot.axis, spot.line, came);
  const room = from === spot.a ? spot.b : spot.a;
  return { plan: { ...rest, doors: [...rest.doors, ...spot.sides.map((s) => ({ room, from, at: [s[0], s[1]] as XYg }))] }, changed: true, refused: null, note: null };
}

/** Set one detail of the door with a side at `side` by hand (AP30, AP60): `hinge` or `opens` to `value`, the other
 *  detail as the door is drawn now (automatic or set), both written on every entry of the door (on the entrance on
 *  every entry of the entrance). Unchanged when every entry holds that direction by hand already. */
export function setDoorDetail(plan: EditPlan, side: XYg, key: "hinge" | "opens", value: string): DoorResult {
  const g = groupAt(plan, side);
  if (!g) return refuse(plan, "no door here");
  const values = key === "hinge" ? ["low", "high"] : ["room", "from"];
  if (!values.includes(value)) return refuse(plan, `a door's ${key} is ${values.join(" or ")}`);
  const ent = isEntranceFrom(g.from);
  const idx = new Set(ent ? entranceOf(plan).idx : g.idx);
  const now = ent ? entranceDetails(plan) : groupDetails(plan, g);
  const det = { ...now, [key]: value } as DoorDetails;
  const same = (d: Door) => {
    const x = d as Door & { hinge?: unknown; opens?: unknown };
    return x.hinge === det.hinge && x.opens === det.opens;
  };
  if ([...idx].every((i) => same(plan.doors[i]))) return { plan, changed: false, refused: null, note: null };
  const doors = plan.doors.map((d, i) => (idx.has(i) ? withDetails(d, det) : d));
  return { plan: { ...plan, doors }, changed: true, refused: null, note: null };
}

/** The door's direction is set by hand on any of its entries (on the entrance on any entry of the entrance). */
export function isHandSet(plan: EditPlan, g: DoorGroup): boolean {
  const idx = isEntranceFrom(g.from) ? entranceOf(plan).idx : g.idx;
  return idx.some((i) => !!handOf(plan.doors[i]));
}

/** The door with a side at `side` back to its automatic direction (AP60, the chip's way back): its details dropped on
 *  every entry (on the entrance on every entry of the entrance). Unchanged when none is set by hand. */
export function setDoorAuto(plan: EditPlan, side: XYg): DoorResult {
  const g = groupAt(plan, side);
  if (!g) return refuse(plan, "no door here");
  const idx = new Set(isEntranceFrom(g.from) ? entranceOf(plan).idx : g.idx);
  if (![...idx].some((i) => handOf(plan.doors[i]))) return { plan, changed: false, refused: null, note: null };
  return { plan: { ...plan, doors: plan.doors.map((d, i) => (idx.has(i) ? withDetails(d, null) : d)) }, changed: true, refused: null, note: null };
}

/** The plan after a step (`after`, from `before`) with every hand-set direction kept only on a door that stayed where
 *  it is (AP60): a door whose sides are not exactly those of a door before (it moved, slid, was carried by a wall, was
 *  resized; the entrance moved) is automatic again. A door that stayed with its `room` and `from` changing places keeps
 *  its leaf on the same side. */
export function keepHandInPlace(before: EditPlan, after: EditPlan): EditPlan {
  if (!after.doors.some((d) => handOf(d))) return after;
  const key = (g: { sides: XYg[] }) => g.sides.map(skey).sort().join(" ");
  const was = new Map<string, DoorGroup>();
  for (const g of doorGroups(before)) was.set(key(g), g);
  const fix = new Map<number, DoorDetails | null>();
  for (const g of doorGroups(after)) {
    const det = groupHand(after, g);
    if (!g.idx.some((i) => handOf(after.doors[i]))) continue;
    const w = was.get(key(g));
    if (!w || !det) {
      for (const i of g.idx) fix.set(i, null);
      continue;
    }
    if (w.room === g.from && w.from === g.room && !isEntranceFrom(g.from) && !isEntranceFrom(w.from)) {
      const turned: DoorDetails = { hinge: det.hinge, opens: det.opens === "from" ? "room" : "from" };
      for (const i of g.idx) fix.set(i, turned);
    }
  }
  if (!fix.size) return after;
  return { ...after, doors: after.doors.map((d, i) => (fix.has(i) ? withDetails(d, fix.get(i)!) : d)) };
}

/** A step's outcome (`ops.Outcome`, a range's preview) with `keepHandInPlace` applied to its plan. */
export function keepHand<O extends { changed: boolean; state: { plan: EditPlan } }>(before: EditPlan, o: O): O {
  if (!o.changed) return o;
  const plan = keepHandInPlace(before, o.state.plan);
  return plan === o.state.plan ? o : { ...o, state: { ...o.state, plan } };
}

/** What the rule of AP60 needs of a plan, once per plan (grid units): each room's rings, the open pieces (room lines
 *  and an open kitchen's side to the room it opens onto) and the free-standing walls as unit segments, the doors. */
export type RuleCtx = { loops: Map<string, XY[][]>; open: [XY, XY][]; free: [XY, XY][]; groups: DoorGroup[] };

const sideSeg = (k: string): [XY, XY] => {
  const [kind, line, pos] = k.split(":");
  const L = Number(line);
  const t = Number(pos);
  return kind === "v" ? [[L, t], [L, t + 1]] : [[t, L], [t + 1, L]];
};

export function ruleCtx(plan: EditPlan): RuleCtx {
  const loops = new Map<string, XY[][]>();
  for (const [ch, cs] of cellsOf(plan)) loops.set(ch, roomLoops(cs) as XY[][]);
  const m = aptMap(plan);
  const open = [...(m.open ?? []), ...impliedOpenSides(plan)].map(sideSeg);
  const free = [...(m.free ?? [])].map(sideSeg);
  return { loops, open, free, groups: doorGroups(plan) };
}

/** The opening of a door group as the rule takes it: `a` its low end, `b` its high end, `n` the unit normal into the
 *  room `into` (grid units). */
function openingOf(plan: EditPlan, g: DoorGroup, into: string): { a: XY; b: XY; n: XY } {
  const sp = spanOf(g);
  const a: XY = sp.axis === "v" ? [sp.line, sp.lo] : [sp.lo, sp.line];
  const b: XY = sp.axis === "v" ? [sp.line, sp.hi] : [sp.hi, sp.line];
  const c = sideCells(g.sides[0])!;
  const s = charAt(plan, ...c[0]) === into ? -1 : 1;
  return { a, b, n: sp.axis === "v" ? [s, 0] : [0, s] };
}

/** The automatic direction of a door group (AP60, `studio/doorRule.ts`): into `room` (the entrance into the apartment),
 *  hinged at the end of its opening with the shorter stretch of its room's wall. `ctx` from `ruleCtx` (once per plan). */
export function autoDetails(plan: EditPlan, g: DoorGroup, ctx: RuleCtx = ruleCtx(plan)): DoorDetails & { rule: RuleOut } {
  const o = openingOf(plan, g, g.room);
  const mine = new Set(g.idx);
  const doors = ctx.groups
    .filter((h) => !h.idx.some((i) => mine.has(i)))
    .map((h) => {
      const sp = spanOf(h);
      return (sp.axis === "v" ? [[sp.line, sp.lo], [sp.line, sp.hi]] : [[sp.lo, sp.line], [sp.hi, sp.line]]) as [XY, XY];
    });
  const rule = autoHinge({ rings: ctx.loops.get(g.room) ?? [], a: o.a, b: o.b, n: o.n, doors, open: ctx.open, free: ctx.free, unit: 1 });
  return { hinge: rule.hinge, opens: "room", rule };
}

/** A door group's direction as drawn: set by hand (AP30) or automatic (AP60); `hand` says which. */
export function doorDirection(plan: EditPlan, g: DoorGroup, ctx?: RuleCtx): DoorDetails & { hand: boolean } {
  const h = groupHand(plan, g);
  if (h) return { ...h, hand: true };
  const a = autoDetails(plan, g, ctx);
  return { hinge: a.hinge, opens: a.opens, hand: false };
}

/** A door group's direction as drawn (set by hand or automatic), without the flag. */
export const groupDetails = (plan: EditPlan, g: DoorGroup, ctx?: RuleCtx): DoorDetails => {
  const d = doorDirection(plan, g, ctx);
  return { hinge: d.hinge, opens: d.opens };
};

/** The door (or the entrance) lying on a wall segment (`axis`, `line`, `from` to `to`, grid units) nearest to the point
 *  `at` along it (a tie: the lower one), or null when the segment carries none: the door a selected wall's two arrows
 *  turn (AP30, the architect's addition of 2026-10-19). */
export function doorOnWall(plan: EditPlan, seg: { axis: "v" | "h"; line: number; from: number; to: number }, at: XY): DoorGroup | null {
  let best: { g: DoorGroup; d: number; lo: number } | null = null;
  const along = seg.axis === "v" ? at[1] : at[0];
  for (const g of doorGroups(plan)) {
    const sp = spanOf(g);
    if (sp.axis !== seg.axis || !close(sp.line, seg.line) || sp.lo < seg.from - 1e-9 || sp.hi > seg.to + 1e-9) continue;
    const d = along < sp.lo ? sp.lo - along : along > sp.hi ? along - sp.hi : 0;
    if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && sp.lo < best.lo)) best = { g, d, lo: sp.lo };
  }
  return best?.g ?? null;
}

/** The door a detail is set on, in words ("the door between the hall and the bedroom", "the entrance"). */
export const detailDoorWords = (plan: EditPlan, g: { room: string; from: string }) => (isEntranceFrom(g.from) ? "the entrance" : doorWords(plan, g));

/** The quarter circle a door sweeps as it is drawn (plan metres; H084, `canvasDraw.drawnDoor`): the door at its drawn
 *  width (`widths`, the settings of the studio, H087: 0.90 m, the entrance 1.00 m by default; an opening narrower than
 *  that at its own width) centred on its opening,
 *  its hinge at the end its direction names (set by hand, else automatic: AP60, `doorDirection`), the radius its drawn
 *  width, between the opening (`dir`, from the hinge along it) and the normal into the room the leaf opens to (`n`: into
 *  `room`, or into `from` when it `opens` there). The entrance's pieces on one line that touch are one door, as drawn (`doorsToDraw`). With
 *  a panel `panel` thick (the tools' number the walls are drawn with, H148) the door is placed as `studio/walls.ts`
 *  `doorsOnPanels` places it: kept half a panel clear of a wall meeting an end of its opening (narrowed only where it
 *  no longer fits), its hinge moved by half a panel along `n` onto the face of the wall on the side it opens to; a
 *  panel of 0 gives the door on the centre line. */
export type Swing = { c: XY; dir: XY; n: XY; r: number; door: { room: string; from: string } };

export function swingsOf(plan: EditPlan, G: number, widths: DoorWidths = DOOR_DRAWN_M, panel: number = 0): Swing[] {
  const out: Swing[] = [];
  const doors: { g: DoorGroup; sp: ReturnType<typeof spanOf> }[] = [];
  for (const g of doorGroups(plan)) {
    const sp = spanOf(g);
    const host = isEntranceFrom(g.from)
      ? doors.find((x) => isEntranceFrom(x.g.from) && x.sp.axis === sp.axis && close(x.sp.line, sp.line) && sp.lo <= x.sp.hi + 1e-9 && sp.hi >= x.sp.lo - 1e-9)
      : undefined;
    if (host) host.sp = { ...host.sp, lo: Math.min(host.sp.lo, sp.lo), hi: Math.max(host.sp.hi, sp.hi) };
    else doors.push({ g, sp });
  }
  const h = Math.max(0, panel) / 2;
  const rc = ruleCtx(plan);
  const m0 = h > 0 ? aptMap(plan) : null;
  const open = h > 0 ? new Set([...(m0!.open ?? []), ...impliedOpenSides(plan)]) : null;
  // a wall stands on a unit side: a free-standing wall, or two regions not joined by a room line
  const wallOn = (ax: "v" | "h", line: number, pos: number): boolean => {
    const k = sideKeyOf(ax, line, pos);
    if (m0!.free?.has(k)) return true;
    const a = ax === "v" ? regionAt(m0!, line - 1, pos) : regionAt(m0!, pos, line - 1);
    const b = ax === "v" ? regionAt(m0!, line, pos) : regionAt(m0!, pos, line);
    return a !== b && !open!.has(k);
  };
  // half a panel of clearance at an end of the opening (grid point `q` along its line) where a wall meets it across
  const clear = (sp: ReturnType<typeof spanOf>, q: number): number => {
    if (h <= 0 || Math.abs(q - Math.round(q)) > 1e-9) return 0;
    const Q = Math.round(q);
    const meets = sp.axis === "v" ? wallOn("h", Q, sp.line - 1) || wallOn("h", Q, sp.line) : wallOn("v", Q, sp.line - 1) || wallOn("v", Q, sp.line);
    return meets ? h : 0;
  };
  for (const { g, sp } of doors) {
    const det = groupDetails(plan, g, rc);
    const dw = drawnWidth(isEntranceFrom(g.from), (sp.hi - sp.lo) * G, widths);
    const cl = sp.lo * G + clear(sp, sp.lo);
    const ch = sp.hi * G - clear(sp, sp.hi);
    const w = h > 0 ? Math.max(0, Math.min(dw, ch - cl)) : dw;
    const m = h > 0 ? Math.min(Math.max(((sp.lo + sp.hi) / 2) * G, cl + w / 2), ch - w / 2) : ((sp.lo + sp.hi) / 2) * G;
    const at = det.hinge === "high" ? m + w / 2 : m - w / 2;
    const c0: XY = sp.axis === "v" ? [sp.line * G, at] : [at, sp.line * G];
    const along = det.hinge === "high" ? -1 : 1;
    const dir: XY = sp.axis === "v" ? [0, along] : [along, 0];
    const cells = sideCells(g.sides[0])!;
    const lowRoom = charAt(plan, ...cells[0]);
    const into = (lowRoom === g.room ? -1 : 1) * (det.opens === "from" ? -1 : 1);
    const n: XY = sp.axis === "v" ? [into, 0] : [0, into];
    const c: XY = [c0[0] + n[0] * h, c0[1] + n[1] * h];
    out.push({ c, dir, n, r: w, door: { room: g.room, from: g.from } });
  }
  return out;
}
