// The editor's gestures (EDITOR.md 3.1 to 3.5), as pure functions the editor layer (ui/editor/EditorLayer.tsx) calls:
// what a press lands on (the order of 3.3, refined by the orchestrator after the first try-out: the grip of the selected
// wall, the selected piece of furniture, the entrance, a wall point (AP28: the end of a wall, where a new wall starts),
// a door, a movable wall within the hover tolerance, then any other piece where furniture shows, the inside of a room;
// so a wall with a piece standing flush against it is still taken at its line, and the piece away from it); what a
// click and a drag on it do (a drag inside a room does nothing since the rectangle drawing was dropped, AP29);
// the tolerances and thresholds per pointer type (mouse, pen, touch); the keys of 3.4 and the order of Esc; two-finger
// pan and pinch zoom on the canvas's transform; the view that fits an apartment. Since N1 (EDITOR2.md 3.1 to 3.4): a
// press on a wall that moves along it marks a stretch of the wall instead of moving it (the larger part of the first
// pixels along the wall), a selected stretch dragged across moves on its own, Shift+click adds walls to the selection
// (dragging one moves them all), and a dragged wall pauses at each detent for about one more step of the pointer
// (`detentSteps`). Since N3 (EDITOR2.md 4.1, 4.2, 4.6; AP42, AP44): a drag on the floor of a room draws a wall chain
// (AP29's "a drag inside a room draws nothing" superseded; on touch only after a hold of 0.5 s), and so does a drag
// from a wall point (AP28's start kept, default 12) where it leads into a room; a room's name is taken before the floor
// (a click selects the room; its drag is kept for moving rooms, N5); the end handles of a selected free-standing wall
// are taken right after the grip: dragged along the wall they lengthen or shorten it, across it they go on as a chain;
// W starts a chain at the pointer (a click per corner), Esc then ends it at its last corner and a second Esc right
// after undoes it. Since N4 (EDITOR2.md 3.4, 3.6, 4.5, 4.6): O opens the selected stretch or wall, W makes a selected
// stretch or room line a wall again (otherwise it starts a chain), D puts a door on the selected stretch (otherwise at
// the pointer); a selected door shows a handle at each end, taken right after a wall's end handles, which dragged along
// the door widens or narrows it. Since N5 (EDITOR2.md 4.4, 4.6): a room's name dragged moves the room (or the rooms
// selected, Shift+click on names adding rooms to the selection), its cursor "move", and the arrows move the selected
// rooms one step (`roommove.ts`). Chips are buttons of the page and take their press before any of this. Points are in the
// apartment's grid units unless named otherwise; world vectors are in the canvas's metres (x right, y down on the
// screen) and reach the plan through the brief's frame.
import { charAt, doorGroups, isRoom } from "./cells";
import type { EditPlan, Frame, XYg } from "./cells";
import type { WallPoint } from "./cut";
import { isEntranceFrom, spanOf } from "./doors";
import { pieceAt } from "./furniture";
import type { Shown } from "./furniture";
import { G_DEFAULT, worldVecToPlan } from "./grid";
import type { XY } from "./grid";
import { dragSteps } from "./move";
import { fixedWords, hitSegment, metres } from "./segments";
import type { Axis, Segment } from "./segments";

// ── pointers ──

export type PointerKind = "mouse" | "pen" | "touch";
/** A wall is picked (and drawn under the pointer) within this many screen pixels. */
export const PICK_PX: Record<PointerKind, number> = { mouse: 6, pen: 8, touch: 14 };
/** A press becomes a drag once it moved this many screen pixels; less is a click. */
export const DRAG_PX: Record<PointerKind, number> = { mouse: 4, pen: 6, touch: 10 };
/** After this long at rest a hovered wall shows its length (a fixed one why it is fixed). */
export const REST_MS = 600;
/** A touch held this long on a wall opens its chips there. */
export const HOLD_MS = 500;
/** Two taps within this time and distance are a double tap. */
export const DOUBLE_MS = 400;
export const DOUBLE_PX = 24;

export const pointerKind = (pointerType: string | null | undefined): PointerKind => (pointerType === "pen" ? "pen" : pointerType === "touch" ? "touch" : "mouse");

/** The press moved far enough to be a drag. */
export function isDragMove(start: { x: number; y: number }, now: { x: number; y: number }, kind: PointerKind): boolean {
  return Math.hypot(now.x - start.x, now.y - start.y) > DRAG_PX[kind];
}

/** A second tap close in time and place to the first. */
export function isDoubleTap(prev: { t: number; x: number; y: number } | null, now: { t: number; x: number; y: number }): boolean {
  return !!prev && now.t - prev.t <= DOUBLE_MS && Math.hypot(now.x - prev.x, now.y - prev.y) <= DOUBLE_PX;
}

// ── what a press lands on ──

/** What lies under the pointer, the first in the order of EDITOR.md 3.3. `fixed`: a wall that does not move (only for
 *  the hover, which says why after a rest). */
export type Target =
  | { kind: "grip"; seg: Segment }
  | { kind: "end"; seg: Segment; end: "from" | "to"; at: XY }
  | { kind: "door_end"; side: XYg; end: "lo" | "hi"; at: XY; axis: Axis }
  | { kind: "stretch"; seg: Segment; from: number; to: number }
  | { kind: "piece"; piece: Shown }
  | { kind: "entrance"; movable: boolean }
  | { kind: "point"; point: WallPoint; wall: { seg: Segment; along: number } | null }
  | { kind: "door"; side: XYg }
  | { kind: "wall"; seg: Segment; along: number }
  | { kind: "name"; room: string }
  | { kind: "fixed"; seg: Segment }
  | { kind: "room"; room: string; cell: XY }
  | { kind: "none" };

export type HitInput = {
  plan: EditPlan;
  /** the segments of the state (its plan with its splits) */
  segs: readonly Segment[];
  /** the pieces shown, in the plan's metres; empty while the zoom shows no furniture */
  pieces: readonly Shown[];
  /** the selected wall and its grip (the middle of the segment), or null */
  grip: { seg: Segment; at: XY } | null;
  /** the selected stretch of a wall (N1, EDITOR2.md 3.4): a press on it takes it, before anything but the grip */
  stretch?: { seg: Segment; from: number; to: number } | null;
  /** the selected piece of furniture (it keeps a press inside its box, also at a wall), or null */
  selectedPiece?: { room: string; index: number; mine: boolean } | null;
  /** the brief lets the entrance move along its entrance wall */
  entranceMovable: boolean;
  /** the wall points where a new wall can start (`cut.ts` wallPointsOf; AP28) */
  points?: readonly WallPoint[];
  /** the end handles of the selected wall (N3, EDITOR2.md 4.2): its free ends, and the end just dragged */
  ends?: readonly { seg: Segment; end: "from" | "to"; at: XY }[];
  /** the end handles of the selected door (N4, EDITOR2.md 3.6): its two ends, `side` one of its sides */
  doorEnds?: readonly { side: XYg; end: "lo" | "hi"; at: XY; axis: Axis }[];
  /** the rooms' names where the canvas draws them: their boxes' centres and half sizes, in grid units (N3, 4.6) */
  names?: readonly { room: string; c: XY; hw: number; hh: number }[];
  G?: number;
};

/** The grid point at the middle of a segment (where its grip is drawn). */
export const gripOf = (s: Pick<Segment, "axis" | "line" | "from" | "to">): XY => (s.axis === "v" ? [s.line, (s.from + s.to) / 2] : [(s.from + s.to) / 2, s.line]);

/** The distance from a point to a door group's opening, in grid units. */
function doorDistance(g: { sides: XYg[] }, p: XY): number {
  const sp = spanOf(g);
  const [u, v] = sp.axis === "v" ? [p[0], p[1]] : [p[1], p[0]];
  return Math.hypot(u - sp.line, v - Math.max(sp.lo, Math.min(sp.hi, v)));
}

/** What the press at grid point `p` lands on; `tolM` the pick tolerance in metres (PICK_PX through the zoom). With
 *  `fixed`, a fixed wall within the tolerance is named before the room (the hover). */
export function targetAt(inp: HitInput, p: XY, tolM: number, opts: { fixed?: boolean } = {}): Target {
  const G = inp.G ?? G_DEFAULT;
  const tol = tolM / G;
  if (inp.grip && Math.hypot(p[0] - inp.grip.at[0], p[1] - inp.grip.at[1]) <= tol * 1.6 + 0.15) return { kind: "grip", seg: inp.grip.seg };
  for (const e of inp.ends ?? []) if (Math.hypot(p[0] - e.at[0], p[1] - e.at[1]) <= tol * 1.6 + 0.15) return { kind: "end", seg: e.seg, end: e.end, at: e.at };
  for (const e of inp.doorEnds ?? []) if (Math.hypot(p[0] - e.at[0], p[1] - e.at[1]) <= tol * 1.6 + 0.15) return { kind: "door_end", side: e.side, end: e.end, at: e.at, axis: e.axis };
  const sr = inp.stretch;
  if (sr) {
    const [u, v] = sr.seg.axis === "v" ? [p[0], p[1]] : [p[1], p[0]];
    if (Math.abs(u - sr.seg.line) <= tol + 1e-9 && v >= sr.from - 1e-9 && v <= sr.to + 1e-9) return { kind: "stretch", seg: sr.seg, from: sr.from, to: sr.to };
  }
  const pm: XY = [p[0] * G, p[1] * G];
  const sp = inp.selectedPiece;
  if (sp && inp.pieces.length) {
    const mine = inp.pieces.find((x) => x.room === sp.room && x.index === sp.index && x.mine === sp.mine);
    if (mine && pieceAt([mine], pm)) return { kind: "piece", piece: mine };
  }
  let ent: number = Infinity;
  let door: { side: XYg; d: number } | null = null;
  for (const g of doorGroups(inp.plan)) {
    const d = doorDistance(g, p);
    if (isEntranceFrom(g.from)) ent = Math.min(ent, d);
    else if (d <= tol + 1e-9 && (!door || d < door.d)) door = { side: g.sides[0], d };
  }
  if (ent <= tol + 1e-9) return { kind: "entrance", movable: inp.entranceMovable };
  const hit = hitSegment(inp.segs, p, tolM, G, (s) => s.movable);
  const wp = nearestPoint(inp.points ?? [], p, tol);
  if (wp) return { kind: "point", point: wp, wall: hit ? { seg: hit.seg, along: hit.along } : null };
  if (door) return { kind: "door", side: door.side };
  if (hit) return { kind: "wall", seg: hit.seg, along: hit.along };
  for (const n of inp.names ?? []) if (Math.abs(p[0] - n.c[0]) <= n.hw && Math.abs(p[1] - n.c[1]) <= n.hh) return { kind: "name", room: n.room };
  if (inp.pieces.length) {
    const pc = pieceAt(inp.pieces, pm);
    if (pc) return { kind: "piece", piece: pc };
  }
  if (opts.fixed) {
    const f = hitSegment(inp.segs, p, tolM, G, (s) => !s.movable);
    if (f) return { kind: "fixed", seg: f.seg };
  }
  const cell: XY = [Math.floor(p[0]), Math.floor(p[1])];
  const ch = charAt(inp.plan, cell[0], cell[1]);
  if (isRoom(ch)) return { kind: "room", room: ch, cell };
  return { kind: "none" };
}

/** The wall point nearest to `p` within `tol` grid units, or null. */
export function nearestPoint(points: readonly WallPoint[], p: XY, tol: number): WallPoint | null {
  let best: { w: WallPoint; d: number } | null = null;
  for (const w of points) {
    const d = Math.hypot(w.at[0] - p[0], w.at[1] - p[1]);
    if (d <= tol + 1e-9 && (!best || d < best.d - 1e-9)) best = { w, d };
  }
  return best?.w ?? null;
}

/** The wall points within `r` grid units of `p` (the handles shown near the pointer). */
export const pointsNear = (points: readonly WallPoint[], p: XY, r: number): WallPoint[] => points.filter((w) => Math.hypot(w.at[0] - p[0], w.at[1] - p[1]) <= r);

/** The first movement of a press runs along a wall of `axis` rather than across it (the larger part along it): on the
 *  screen or in the plan's frame alike, since a frame mirrors and never turns (a vertical wall is vertical on the
 *  screen too). */
export const alongWall = (axis: Axis, dx: number, dy: number): boolean => (axis === "v" ? Math.abs(dy) > Math.abs(dx) : Math.abs(dx) > Math.abs(dy));

/** The way a first movement leads in the plan's frame ("+x", "-y", ...): its larger part. */
const leadOf = (v: { dx: number; dy: number }): string => (Math.abs(v.dx) >= Math.abs(v.dy) ? (v.dx >= 0 ? "+x" : "-x") : v.dy >= 0 ? "+y" : "-y");

/** What a drag that starts on the target does. On touch a wall moves by its grip only (a finger on a wall that is not
 *  selected does not move it); a fixed entrance and a fixed wall do not move. Since N1 (EDITOR2.md 3.4), with the
 *  press's first movement `first` in the plan's frame (the screen's pixels with the frame's signs): along a wall it
 *  marks a stretch of the wall (`stretch`), on touch too; from a wall point along the wall under it, where it leads
 *  into no room, it marks a stretch; a selected stretch dragged across moves on its own (`wall`). Since N3 (EDITOR2.md
 *  4.1, 4.2, AP44): from a wall point into a room, and on the floor of a room, it draws a wall chain (`chain`; on touch
 *  the floor only after a hold of `HOLD_MS`, `heldMs` the time the finger rested before it moved); an end handle
 *  dragged along its wall lengthens or shortens it (`end`), across it goes on as a chain; a room's name does nothing
 *  yet (moving rooms, N5). Since N4 a door's end handle widens or narrows the door (`door_end`, along its line). Since
 *  N5 (EDITOR2.md 4.4) a room's name moves the room, or the rooms selected with it (`room`), on touch too. */
export type DragKind = "wall" | "piece" | "entrance" | "door" | "stretch" | "chain" | "end" | "door_end" | "room";
export function dragOf(t: Target, kind: PointerKind, first?: { dx: number; dy: number }, heldMs: number = 0): DragKind | null {
  const along = (axis: Axis) => !!first && alongWall(axis, first.dx, first.dy);
  switch (t.kind) {
    case "grip":
      return "wall";
    case "end":
      return along(t.seg.axis) ? "end" : "chain";
    case "door_end":
      return "door_end";
    case "stretch":
      return along(t.seg.axis) ? "stretch" : "wall";
    case "piece":
      return "piece";
    case "entrance":
      return t.movable ? "entrance" : null;
    case "door":
      return "door";
    case "wall":
      if (along(t.seg.axis)) return "stretch";
      return kind === "touch" ? null : "wall";
    case "point":
      return t.wall && first && along(t.wall.seg.axis) && !t.point.dirs.includes(leadOf(first) as WallPoint["dirs"][number]) ? "stretch" : "chain";
    case "room":
      return kind === "touch" && heldMs < HOLD_MS ? null : "chain";
    case "name":
      return "room";
    default:
      return null;
  }
}

/** The stretch of segment `seg` a drag along it marks from `a0` to `a1` (grid units along the wall): the whole cell
 *  sides it covers, at least one, inside the segment. */
export function stretchOf(seg: Pick<Segment, "from" | "to">, a0: number, a1: number): { from: number; to: number } {
  const lo = Math.min(a0, a1);
  const hi = Math.max(a0, a1);
  const from = Math.max(seg.from, Math.min(seg.to - 1, Math.floor(lo + 1e-9)));
  const to = Math.min(seg.to, Math.max(from + 1, Math.ceil(hi - 1e-9)));
  return { from, to };
}

/** Where a dragged wall stands for a pointer `a` steps along the drag (a >= 0, not rounded; EDITOR2.md 3.1): whole
 *  steps, held at each detent (`detents`, ascending) while the pointer goes `hold` steps further (about one step, at
 *  least 12 px on the screen), then following again, `hold` behind for each detent passed; never beyond `hard`.
 *  `held`: the detent the wall pauses at (the pointer past it, the next step not made); `stopped`: the pointer is past
 *  the hard limit. */
export function detentSteps(a: number, detents: readonly number[], hard: number, hold: number): { k: number; held: number | null; stopped: boolean } {
  let off = 0;
  for (const d of detents) {
    if (d >= hard) break;
    const x = a - off;
    if (x < d + 0.5) return clampHard(Math.round(x), hard);
    if (x < d + 0.5 + hold) return { k: d, held: d, stopped: false };
    off += hold;
  }
  return clampHard(Math.round(a - off), hard);
}
const clampHard = (k: number, hard: number) => (k > hard ? { k: hard, held: null, stopped: true } : { k: Math.max(0, k), held: null, stopped: false });

/** What a click on the target selects (a wall at the point clicked, where its chips go). A wall's `also`: the walls
 *  Shift+click added before the last one (N1, EDITOR2.md 3.3: dragging any moves them all); a stretch: a run of a
 *  wall's pieces marked by a drag along it (3.4). A room's `also`: the rooms Shift+click added before the last one (N5,
 *  EDITOR2.md 4.4: dragging the name of any of them moves them all as one block). */
/** `fixed` (H139, AP53): a wall of the apartment's outline (the facade, a party or core wall) selected by a click on it,
 *  for its dimensions only: it does not move, has no chips and Delete leaves it. */
export type Sel =
  | { kind: "wall"; seg: Segment; at: XY; also?: Segment[]; handle?: XY }
  | { kind: "fixed"; seg: Segment }
  | { kind: "stretch"; seg: Segment; from: number; to: number }
  | { kind: "room"; room: string; also?: string[] }
  | { kind: "door"; side: XYg }
  | { kind: "entrance" }
  | { kind: "piece"; room: string; index: number; mine: boolean };

export function clickOf(t: Target, p: XY, current: Sel | null): Sel | null {
  switch (t.kind) {
    case "grip":
    case "stretch":
    case "end":
    case "door_end":
      return current;
    case "name":
      return { kind: "room", room: t.room };
    case "point":
      return t.wall ? clickOf({ kind: "wall", seg: t.wall.seg, along: t.wall.along }, p, current) : current;
    case "piece":
      return { kind: "piece", room: t.piece.room, index: t.piece.index, mine: t.piece.mine };
    case "entrance":
      return { kind: "entrance" };
    case "door":
      return { kind: "door", side: t.side };
    case "wall": {
      const at: XY = t.seg.axis === "v" ? [t.seg.line, Math.max(t.seg.from, Math.min(t.seg.to, p[1]))] : [Math.max(t.seg.from, Math.min(t.seg.to, p[0])), t.seg.line];
      return { kind: "wall", seg: t.seg, at };
    }
    case "room":
      return { kind: "room", room: t.room };
    default:
      return null;
  }
}

/** Shift+click (N1, EDITOR2.md 3.3): a wall joins the walls selected (the last clicked carries the chips); a wall
 *  already selected leaves the selection; since N5 (EDITOR2.md 4.4) a room (its name or its floor) joins the rooms
 *  selected the same way; anything else is a plain click. */
export function shiftClickOf(t: Target, p: XY, current: Sel | null): Sel | null {
  if ((t.kind === "name" || t.kind === "room") && current?.kind === "room") {
    const all = [...(current.also ?? []), current.room];
    const rest = all.includes(t.room) ? all.filter((r) => r !== t.room) : [...all, t.room];
    if (!rest.length) return null;
    const last = rest[rest.length - 1];
    return { kind: "room", room: last, ...(rest.length > 1 ? { also: rest.slice(0, -1) } : {}) };
  }
  const seg = t.kind === "wall" ? t.seg : t.kind === "point" && t.wall ? t.wall.seg : null;
  if (!seg || current?.kind !== "wall") return clickOf(t, p, current);
  const all = [...(current.also ?? []), current.seg];
  if (all.some((s) => s.id === seg.id)) {
    const rest = all.filter((s) => s.id !== seg.id);
    if (!rest.length) return null;
    const last = rest[rest.length - 1];
    return { kind: "wall", seg: last, at: gripOf(last), ...(rest.length > 1 ? { also: rest.slice(0, -1) } : {}) };
  }
  const one = clickOf({ kind: "wall", seg, along: 0 }, p, null) as Extract<Sel, { kind: "wall" }>;
  return { ...one, also: all };
}

/** The cursor over a target: a wall shows its direction (left and right for a vertical wall, up and down for a
 *  horizontal one). */
export function cursorOf(t: Target): string {
  switch (t.kind) {
    case "grip":
    case "stretch":
    case "wall":
      return t.seg.axis === "v" ? "ew-resize" : "ns-resize";
    case "piece":
    case "door":
      return "move";
    case "entrance":
      return t.movable ? "move" : "not-allowed";
    case "end":
      return t.seg.axis === "v" ? "ns-resize" : "ew-resize";
    case "door_end":
      return t.axis === "v" ? "ns-resize" : "ew-resize";
    case "point":
    case "room":
      return "crosshair";
    case "name":
      return "move";
    default:
      return "default";
  }
}

/** What a wall at rest under the pointer says: its length when it moves, why not when it is fixed; a free-standing wall
 *  (N2, EDITOR2.md 4.2) "free-standing · 1.25 m"; a room line (N4) "open · 2.5 m". */
export function restWords(t: Target, G: number = G_DEFAULT): string | null {
  if ((t.kind === "wall" || t.kind === "grip") && t.seg.kind === "free") return `free-standing · ${metres((t.seg.to - t.seg.from) * G)}`;
  if ((t.kind === "wall" || t.kind === "grip") && t.seg.kind === "open") return `open · ${metres((t.seg.to - t.seg.from) * G)}`;
  if (t.kind === "wall" || t.kind === "grip") return metres((t.seg.to - t.seg.from) * G);
  if (t.kind === "stretch") return metres((t.to - t.from) * G);
  if (t.kind === "fixed") return fixedWords(t.seg);
  if (t.kind === "entrance" && !t.movable) return "the entrance is fixed by the brief";
  if (t.kind === "point") return "drag to draw a wall from here (with Shift a room line)";
  if (t.kind === "end") return "drag along the wall to lengthen or shorten it, across to go on";
  if (t.kind === "door_end") return "drag to widen or narrow the door";
  if (t.kind === "name") return "drag to move the room (Shift+click adds rooms to move together)";
  return null;
}

// ── keys (EDITOR.md 3.4) ──

export type KeyLike = { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };
/** `v`: the screen direction of an arrow as a world unit vector (y down); `big`: Shift held. */
export type KeyAction =
  | { do: "undo" }
  | { do: "redo" }
  | { do: "save" }
  | { do: "delete" }
  | { do: "nudge"; v: XY; big: boolean }
  | { do: "turn"; dir: 1 | -1 }
  | { do: "flip"; axis: "x" | "y" }
  | { do: "swing"; what: "hinge" | "opens" }
  | { do: "door" }
  | { do: "open" }
  | { do: "wall" }
  | { do: "chain" }
  | { do: "enter" }
  | { do: "escape" };

const ARROWS: Record<string, XY> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The key's action for the level and the selection: `sel` the selected object's kind and, for a wall, its axis and
 *  whether it carries a door (`door`, for F and Shift+F) or is a room line (`open`, N4: W makes it a wall); for several
 *  walls (N1) `axes`, the axes among them (an arrow across any of them moves those); a stretch moves like a wall. N4:
 *  O opens a selected wall or stretch; W on a selected stretch or room line makes it a wall, else starts a chain. N5:
 *  an arrow moves the selected rooms one step (`roomKeyLeg`).
 *  Outside (P5): Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y and Ctrl+S act on the apartment walls, Enter enters the selected
 *  apartment, the arrows move a selected apartment wall one step across itself, Delete says what is not offered. Null:
 *  the key is not the editor's. */
export function keyAction(e: KeyLike, level: "inside" | "outside", sel: { kind: Sel["kind"] | "apartment"; axis?: Axis; axes?: readonly Axis[]; door?: boolean; open?: boolean } | null): KeyAction | null {
  const k = e.key;
  const mod = e.ctrlKey || e.metaKey;
  if (k === "Escape") return { do: "escape" };
  if (level === "outside") {
    if (mod) {
      const l = k.toLowerCase();
      if (l === "z") return e.shiftKey ? { do: "redo" } : { do: "undo" };
      if (l === "y") return { do: "redo" };
      if (l === "s") return { do: "save" };
      return null;
    }
    if (k === "Enter") return { do: "enter" };
    if (k === "Delete" || k === "Backspace") return sel ? { do: "delete" } : null;
    if (k in ARROWS && sel?.kind === "wall" && sel.axis) {
      const v = ARROWS[k];
      return (sel.axis === "v" ? v[0] !== 0 : v[1] !== 0) ? { do: "nudge", v, big: false } : null;
    }
    return null;
  }
  if (mod) {
    const l = k.toLowerCase();
    if (l === "z") return e.shiftKey ? { do: "redo" } : { do: "undo" };
    if (l === "y") return { do: "redo" };
    if (l === "s") return { do: "save" };
    return null;
  }
  if (k === "Delete" || k === "Backspace") return sel && sel.kind !== "entrance" && sel.kind !== "fixed" ? { do: "delete" } : null;
  if (k in ARROWS) {
    const v = ARROWS[k];
    if (sel?.kind === "piece") return { do: "nudge", v, big: e.shiftKey };
    if (sel?.kind === "room") return { do: "nudge", v, big: false };
    if ((sel?.kind === "wall" || sel?.kind === "stretch") && (sel.axis || sel.axes)) {
      const axes = sel.axes ?? [sel.axis!];
      const across = axes.some((a) => (a === "v" ? v[0] !== 0 : v[1] !== 0));
      return across ? { do: "nudge", v, big: false } : null;
    }
    return null;
  }
  const l = k.toLowerCase();
  if (l === "r" && sel?.kind === "piece") return { do: "turn", dir: e.shiftKey ? -1 : 1 };
  if (l === "f" && sel?.kind === "piece") return { do: "flip", axis: e.shiftKey ? "y" : "x" };
  // a door or the entrance, or a wall that carries one (`door`) (AP30): F hinges the door at its other end, Shift+F
  // opens it to the other side
  if (l === "f" && (sel?.kind === "door" || sel?.kind === "entrance" || (sel?.kind === "wall" && sel.door))) return { do: "swing", what: e.shiftKey ? "opens" : "hinge" };
  if (l === "d") return { do: "door" };
  if (l === "o") return sel?.kind === "wall" || sel?.kind === "stretch" ? { do: "open" } : null;
  if (l === "w") return sel?.kind === "stretch" || (sel?.kind === "wall" && sel.open) ? { do: "wall" } : { do: "chain" };
  if (k === "Enter") return { do: "enter" };
  return null;
}

/** Esc, in order: in W mode ends the chain at its last corner (N3, EDITOR2.md 4.1), right after that undoes it, else
 *  cancels a drag (a chain drawn by dragging too), else closes the type chooser or list, else clears the selection,
 *  else leaves the apartment. */
export function escapeAction(s: { dragging: boolean; open: boolean; selected: boolean; inside: boolean; wmode?: boolean; justEnded?: boolean }): "end" | "undo" | "cancel" | "close" | "clear" | "leave" | null {
  if (s.wmode) return "end";
  if (s.justEnded) return "undo";
  if (s.dragging) return "cancel";
  if (s.open) return "close";
  if (s.selected) return "clear";
  if (s.inside) return "leave";
  return null;
}

/** The steps an arrow moves a wall: one step across it, its sign through the frame (Left and Right for a vertical
 *  wall, Up and Down for a horizontal one; 0 for the other two). */
export function wallKeySteps(seg: Pick<Segment, "axis" | "line" | "from" | "to">, v: XY, frame: Pick<Frame, "sx" | "sy">, G: number = G_DEFAULT): number {
  return dragSteps(seg, [0, 0], [v[0] * G, v[1] * G], frame, G);
}

/** The leg an arrow moves the selected rooms (N5, EDITOR2.md 4.4): one step in the screen's direction, in the plan's
 *  frame (its signs through sx, sy). */
export function roomKeyLeg(v: XY, frame: Pick<Frame, "sx" | "sy">): XY {
  const p = worldVecToPlan({ sx: frame.sx, sy: frame.sy, ox: 0, oy: 0 }, v);
  return [Math.sign(p[0]) || 0, Math.sign(p[1]) || 0];
}

/** The arrow's move of a piece in the plan's metres: 0.05 m, with Shift 0.625 m, in the screen's direction. */
export const NUDGE_M = 0.05;
export function pieceKeyMove(v: XY, big: boolean, frame: Pick<Frame, "sx" | "sy">, G: number = G_DEFAULT): XY {
  const d = big ? G : NUDGE_M;
  const p = worldVecToPlan({ sx: frame.sx, sy: frame.sy, ox: 0, oy: 0 }, [v[0] * d, v[1] * d]);
  return [p[0] || 0, p[1] || 0];   // never -0
}

// ── outside: the subdivision's level (EDITOR.md 2.8, 3.1 to 3.4; P5) ──

/** What lies under the pointer outside, the first of: the grip of the selected apartment wall, an apartment's entrance
 *  (to its core or corridor), a movable apartment wall within the tolerance, (for the hover) a fixed wall, the apartment,
 *  nothing. Points are in the floor's grid units (its world metres / G). */
export type FloorTarget =
  | { kind: "grip"; seg: Segment }
  | { kind: "entrance"; apt: string }
  | { kind: "wall"; seg: Segment; along: number }
  | { kind: "fixed"; seg: Segment }
  | { kind: "apartment"; apt: string }
  | { kind: "none" };

export type FloorHitInput = {
  /** the floor's segments on its map of apartments (`floor.ts` floorSegments) */
  segs: readonly Segment[];
  /** her entrances of the floor's apartments, their two ends in the floor's grid units */
  entrances: readonly { apt: string; a: XY; b: XY }[];
  /** the selected apartment wall and its grip, or null */
  grip: { seg: Segment; at: XY } | null;
  /** the apartment a cell belongs to, or null (a core, a corridor, the outside) */
  aptAt: (cell: XY) => string | null;
  G?: number;
};

const toSegment = (p: XY, a: XY, b: XY) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};

export function floorTargetAt(inp: FloorHitInput, p: XY, tolM: number, opts: { fixed?: boolean } = {}): FloorTarget {
  const G = inp.G ?? G_DEFAULT;
  const tol = tolM / G;
  if (inp.grip && Math.hypot(p[0] - inp.grip.at[0], p[1] - inp.grip.at[1]) <= tol * 1.6 + 0.15) return { kind: "grip", seg: inp.grip.seg };
  let ent: { apt: string; d: number } | null = null;
  for (const e of inp.entrances) {
    const d = toSegment(p, e.a, e.b);
    if (d <= tol + 1e-9 && (!ent || d < ent.d)) ent = { apt: e.apt, d };
  }
  if (ent) return { kind: "entrance", apt: ent.apt };
  const hit = hitSegment(inp.segs, p, tolM, G, (s) => s.movable);
  if (hit) return { kind: "wall", seg: hit.seg, along: hit.along };
  if (opts.fixed) {
    const f = hitSegment(inp.segs, p, tolM, G, (s) => !s.movable);
    if (f) return { kind: "fixed", seg: f.seg };
  }
  const apt = inp.aptAt([Math.floor(p[0]), Math.floor(p[1])]);
  return apt ? { kind: "apartment", apt } : { kind: "none" };
}

/** H350: whether the outside level takes a press on `t`: a wall between apartments, its grip or an entrance, and only
 *  while wall editing is the open layer (`wallsOpen`: Floor's edit of the outlines, or the try-out page). Otherwise, as
 *  for a press on an apartment or on nothing, the canvas's own selection gets the click: an apartment, the same in a
 *  single floor and in All (IN93, IN100: only the open layer is editable). */
export function floorTakes(t: FloorTarget, wallsOpen: boolean): boolean {
  if (t.kind === "apartment" || t.kind === "none") return false;
  return wallsOpen;
}

/** Q1 (T033 item 4; the architect on v53: "the apartment partition walls cannot be moved", Walls step, floor plan view). Found:
 *  no bug and no missing handle, a rule: since H350 the walls between apartments take a press only in Floor's edit of the
 *  outlines, which is offered only while the floor plan in use has no interiors; in Apartments and Walls a press on one
 *  selected the apartment and a drag drew a selection box, without a word. Q1 on: a press on such a wall while the walls
 *  are not the open layer is held back (its click still selects the apartment, H350); once it moves as a drag it takes
 *  the wall: the move of P5, the rooms of both apartments follow, kept as a new floor plan by the walls card. */
export function closedWallPress(t: FloorTarget, f: { wallsOpen: boolean; q1: boolean }): boolean {
  return f.q1 && !f.wallsOpen && t.kind === "wall";
}

/** Why a held-back wall press may not move its wall (Q1): an apartment beside it is locked (IN105: a lock leaves it
 *  exactly as it is). Null: it may move. */
export function closedWallRefusal(seg: { low: string; high: string }, locked: (apt: string) => boolean): string | null {
  const l = [seg.low, seg.high].filter((a, i, xs) => !!a && xs.indexOf(a) === i && locked(a));
  if (!l.length) return null;
  return `the wall between ${seg.low} and ${seg.high} stays: ${l.join(" and ")} ${l.length === 1 ? "is" : "are"} locked (unlock to move it)`;
}

/** Q7 (the architect on the rebuilt studio, 2026-12-11: "i want to move this partition wall, but i do not see the handle"): the
 *  handles of the walls between apartments that Q1's drag moves, one at the middle of each movable wall of a floor, only
 *  while the walls are not the open layer and Q1 is on (version 53: none). `cursor` the wall's resize direction; a wall
 *  beside a locked apartment keeps its handle, muted, with Q1's refusal as its title and the cursor of a disabled
 *  control. A press on a handle is a press on its wall (the handle lies on the wall line, within its pick tolerance). */
export type WallHandle = { seg: Segment; at: XY; cursor: string; refusal: string | null };
/** The handles drawn (the architect, 2026-12-15: not permanently): the one of the wall under the pointer, of the wall
 *  selected, and those of the walls round a selected apartment. */
export function handlesShown(hs: readonly WallHandle[], f: { hover: string | null; sel: string | null; apartments: ReadonlySet<string> }): WallHandle[] {
  return hs.filter((h) => h.seg.id === f.hover || h.seg.id === f.sel || f.apartments.has(h.seg.low) || f.apartments.has(h.seg.high));
}
export function wallHandles(segs: readonly Segment[], locked: (apt: string) => boolean, f: { wallsOpen: boolean; q1: boolean }): WallHandle[] {
  if (!f.q1 || f.wallsOpen) return [];
  return segs
    .filter((s) => s.movable)
    .map((s) => {
      const refusal = closedWallRefusal(s, locked);
      return { seg: s, at: gripOf(s), cursor: closedWallCursor(s, refusal), refusal };
    });
}

/** Q7: the cursor over a wall between apartments while the walls are closed (Q1 on): its resize direction, or
 *  "not-allowed" when an apartment beside it is locked. */
export function closedWallCursor(seg: Pick<Segment, "axis">, refusal: string | null): string {
  if (refusal) return "not-allowed";
  return seg.axis === "v" ? "ew-resize" : "ns-resize";
}

/** Q7: the title of a locked wall's handle: Q1's refusal as a sentence. */
export const handleTitle = (refusal: string): string => refusal.charAt(0).toUpperCase() + refusal.slice(1);

/** What a drag outside does: an apartment wall moves (on touch by its grip only), an entrance moves along its wall; a
 *  drag inside an apartment does nothing (an apartment never moves by accident). */
export function floorDragOf(t: FloorTarget, kind: PointerKind): "wall" | "entrance" | null {
  if (t.kind === "grip") return "wall";
  if (t.kind === "wall") return kind === "touch" ? null : "wall";
  if (t.kind === "entrance") return "entrance";
  return null;
}

export function floorCursorOf(t: FloorTarget): string {
  if (t.kind === "grip" || t.kind === "wall") return t.seg.axis === "v" ? "ew-resize" : "ns-resize";
  if (t.kind === "entrance") return "move";
  return "default";
}

/** What an apartment wall at rest under the pointer says: its length; a fixed one why it does not move. */
export function floorRestWords(t: FloorTarget, G: number = G_DEFAULT): string | null {
  if (t.kind === "wall" || t.kind === "grip") return metres((t.seg.to - t.seg.from) * G);
  if (t.kind === "fixed") return fixedWords(t.seg);
  if (t.kind === "entrance") return "drag the entrance along its wall to the core or the corridor";
  return null;
}

// ── the view: two fingers, and the apartment fitted ──

/** Her canvas's view (`ViewerTransform`): the metres across the canvas and the world point at its centre. */
export type View = { metresAcross: number; centerX: number; centerY: number };
export type Size = { w: number; h: number };
export type Pt = { x: number; y: number };
export const ZOOM_MIN_M = 6;
export const ZOOM_MAX_M = 600;

/** The world point under a screen point of the canvas (pixels from its top left). */
export function worldAt(t: View, size: Size, p: Pt): Pt {
  const k = t.metresAcross / size.w;
  return { x: t.centerX + (p.x - size.w / 2) * k, y: t.centerY + (p.y - size.h / 2) * k };
}

/** Two fingers from (a0, b0) to (a1, b1): the view zooms by the change of their distance and pans so the world point
 *  under their first midpoint stays under their midpoint now (her zoom limits kept). */
export function pinchView(t0: View, size: Size, a0: Pt, b0: Pt, a1: Pt, b1: Pt): View {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
  const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
  const s = d0 > 1 && d1 > 1 ? d1 / d0 : 1;
  const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
  const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
  const w0 = worldAt(t0, size, m0);
  const across = Math.min(ZOOM_MAX_M, Math.max(ZOOM_MIN_M, t0.metresAcross / s));
  const k = across / size.w;
  return { metresAcross: across, centerX: w0.x - (m1.x - size.w / 2) * k, centerY: w0.y - (m1.y - size.h / 2) * k };
}

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** The apartment fills less than half of the canvas (in its larger proportion). */
export function fillsLessThanHalf(box: Box, t: View, size: Size): boolean {
  const k = t.metresAcross / size.w;
  const fx = (box.maxX - box.minX) / (size.w * k);
  const fy = (box.maxY - box.minY) / (size.h * k);
  return Math.max(fx, fy) < 0.5;
}

/** The box lies wholly inside the canvas's view. */
export function boxInView(box: Box, t: View, size: Size): boolean {
  const k = t.metresAcross / size.w;
  const hw = (size.w * k) / 2;
  const hh = (size.h * k) / 2;
  return box.minX >= t.centerX - hw && box.maxX <= t.centerX + hw && box.minY >= t.centerY - hh && box.maxY <= t.centerY + hh;
}

/** The view that fits the box with a margin (a share of the box on each side). */
export function fitBox(box: Box, size: Size, margin = 0.18): View {
  const w = Math.max(box.maxX - box.minX, 1) * (1 + 2 * margin);
  const h = Math.max(box.maxY - box.minY, 1) * (1 + 2 * margin);
  const across = Math.min(ZOOM_MAX_M, Math.max(ZOOM_MIN_M, Math.max(w, (h * size.w) / Math.max(1, size.h))));
  return { metresAcross: across, centerX: (box.minX + box.maxX) / 2, centerY: (box.minY + box.maxY) / 2 };
}
