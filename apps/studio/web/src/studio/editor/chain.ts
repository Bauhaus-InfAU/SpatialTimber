// Wall chains and the ends of free-standing walls (EDITOR2.md 4.1, 4.2; package N3, handover H119; decisions AP42,
// AP43, AP44 with the defaults of EDITOR2.md section 7). A wall chain runs on the 0.625 m grid from anywhere to anywhere,
// turning where the hand turns: every side along it that lies inside one room becomes a wall (a free-standing wall until
// something closes), a room line it runs on becomes a wall, and a wall, a door or the outline it runs on stays as it is;
// where it crosses a wall it makes a junction there (the crossed wall is then two segments, derived as ever). Then the
// rooms are recognised by the identity rule of 2.4 (`walls.ts` recognise): a room the chain divides keeps its larger
// part, each other part becomes a new room of its type ("Studio 2"), its name waiting for a click (defaults 1 and 2);
// no door is added by itself (default 3). With Shift the chain draws room lines instead (default 9): the parts it
// closes become rooms, the pieces that close nothing are left out. One chain is one step of the history
// (`{op: "chain", points, kind}`, grid units), so Undo takes it back whole.
//
// The end of a wall (`{op: "wall_end", wall, end, to}`): dragged along its line, the end lengthens the wall (the sides
// beyond it become wall, across other walls too: where it meets a wall it may close a room) or shortens it (its sides
// go; two rooms it divided join, the larger keeping its name, and the rest of the wall stands free; shortened to
// nothing, it is gone). The page offers it at the free ends of a free-standing wall (4.2) and, right after such a drag,
// at the end just dragged, so a room closed by it opens again by dragging back.
//
// The gesture is pure too (`ChainDraft`): the leg in progress follows the pointer along the axis it leads along, in
// whole steps; a corner is made where the hand turns (the leg at least one step long and the pointer more than one step
// off its line: the corner at the grid point of the leg nearest to the turn); moving back onto the leg before the last
// corner takes that corner out; the end pauses where it meets a wall or the chain's start (a detent of about half a
// step, then it goes on across). In W mode (the W key) a click fixes each corner instead.
import { cellsOfSide, charAt as charAt2, doorSides, keySide, state as state2 } from "../plan2";
import type { Side } from "../plan2";
import { cellsOf } from "./cells";
import { settleDoors } from "./doors";
import { G_DEFAULT, OUT, aptMap, sideKeyOf } from "./grid";
import type { RegionMap, XY } from "./grid";
import { keptSplits, resolveWall, segmentsOfState, unchanged } from "./move";
import type { Ctx, EditorState, Made, Outcome } from "./ops";
import { arms, metres, roomWords } from "./segments";
import type { SegRef } from "./segments";
import { listedSides, modelOf, normalise, recognise, sidesOfWall } from "./walls";
import { areaText } from "../canvasDraw";

export type ChainKind = "wall" | "open";
/** A leg runs along x (a horizontal piece of wall) or along y (a vertical one). */
export type LegAxis = "x" | "y";

const NOT_ON_GRID = "a wall runs along the grid: each leg straight across or along";
const TOO_SHORT = "a wall needs at least one step (0.625 m)";
export const NOTHING_TO_DRAW = "the new wall runs only along walls, doors and the outline: nothing to draw";
export const LINE_CLOSES_NOTHING = "a room line divides a room into two: this one closes no part of a room";

const same = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1];
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

// ── the chain's path and sides ──

/** A chain's grid points simplified: repeated points left out, a point between two legs going on in the same direction
 *  left out. Null when a point is not two whole numbers or a leg does not run along the grid. */
export function chainPath(points: readonly unknown[]): XY[] | null {
  const out: XY[] = [];
  for (const q of points) {
    if (!Array.isArray(q) || q.length !== 2 || !isInt(q[0]) || !isInt(q[1])) return null;
    const p: XY = [q[0], q[1]];
    const last = out[out.length - 1];
    if (last && same(last, p)) continue;
    if (last && last[0] !== p[0] && last[1] !== p[1]) return null;
    if (out.length >= 2) {
      const a = out[out.length - 2];
      const b = last;
      const d1 = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])];
      const d2 = [Math.sign(p[0] - b[0]), Math.sign(p[1] - b[1])];
      if (d1[0] === d2[0] && d1[1] === d2[1]) out.pop();
    }
    out.push(p);
  }
  return out;
}

/** The unit sides along a chain of grid points (each leg along the grid), each once, as side keys in the order drawn. */
export function chainSides(points: readonly XY[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const n = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    const dx = Math.sign(b[0] - a[0]);
    const dy = Math.sign(b[1] - a[1]);
    for (let j = 0; j < n; j++) {
      const p: XY = [a[0] + dx * j, a[1] + dy * j];
      const k = dx ? sideKeyOf("h", p[1], dx > 0 ? p[0] : p[0] - 1) : sideKeyOf("v", p[0], dy > 0 ? p[1] : p[1] - 1);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
  }
  return out;
}

/** The sides a chain of `kind` sets on the plan (side keys): inside one room every side; for a wall also a room line;
 *  never the outline, a wall or a door. */
export function chainChanges(plan: EditorState["plan"], points: readonly XY[], kind: ChainKind): string[] {
  const m = modelOf(plan);
  const ds = doorSides(m);
  const out: string[] = [];
  for (const k of chainSides(points)) {
    const s: Side = keySide(k);
    const [a, b] = cellsOfSide(s);
    if (charAt2(m, a) === OUT || charAt2(m, b) === OUT) continue;
    const st = state2(m, s, ds);
    if (st === "none" || (kind === "wall" && st === "open")) out.push(k);
  }
  return out;
}

// ── the steps ──

const madeOf = (plan: EditorState["plan"], created: readonly [string, string][]): Made[] => {
  const cells = cellsOf(plan);
  return created.map(([room, from]) => ({ room, from, cells: cells.get(room)?.length ?? 0 }));
};

/** The rooms the step made, in words: "the studio is divided: its part of 10.5 m² is now the studio 2". */
function finish(state: EditorState, rec: ReturnType<typeof recognise>, ctx: Ctx, extra: string[] = []): Outcome {
  const plan = state.plan;
  const st = settleDoors(rec.plan, plan, ctx.brief, { entrance: "stay" });
  const p = normalise(st.plan);
  return {
    state: { plan: p, splits: keptSplits(p, state.splits) },
    notes: [...rec.notes, ...extra, ...st.notes],
    changed: true,
    refused: null,
    made: madeOf(p, rec.created),
    gone: rec.gone,
    dropped: st.dropped,
  };
}

/**
 * Draw a wall chain (EDITOR2.md 4.1) through the grid points `points` (each leg along the grid; a chain shorter than
 * one step makes nothing): every side along it inside one room becomes a wall (`kind` "wall") or a room line ("open");
 * a wall chain also turns a room line it runs on into a wall; a wall, a door and the outline stay. Then the rooms are
 * recognised (2.4): a part a chain closes becomes a new room of the type of the room it came from (`made`), the larger
 * part keeping the room; no door is added. A wall that closes nothing stands free (named in the notes); a room line
 * that closes nothing is refused.
 */
export function drawChain(state: EditorState, points: readonly unknown[], kind: ChainKind, ctx: Ctx): Outcome {
  const path = chainPath(points);
  if (!path) return unchanged(state, NOT_ON_GRID);
  if (path.length < 2) return unchanged(state, TOO_SHORT);
  if (kind !== "wall" && kind !== "open") return unchanged(state, `a chain draws walls or room lines, not ${String(kind)}`);
  const plan = state.plan;
  const set = chainChanges(plan, path, kind);
  if (!set.length) return unchanged(state, NOTHING_TO_DRAW);
  const G = ctx.brief.grid_m || G_DEFAULT;
  const freeBefore = listedSides(plan).free;
  const rec = recognise(plan, { [kind]: set }, [], G);
  const extra: string[] = [];
  // room lines that close nothing are left out (P0's settle); a room line closing nothing at all is refused
  if (kind === "open" && !rec.created.length) return unchanged(state, LINE_CLOSES_NOTHING);
  if (kind === "wall") {
    // the part of the new wall that stands free (inside one room), named
    const freeNow = listedSides(normalise(rec.plan)).free;
    const mine = set.filter((k) => freeNow.has(k) && !freeBefore.has(k)).length;
    if (mine) {
      const rooms = [...new Set(set.filter((k) => freeNow.has(k)).map((k) => charAt2(modelOf(rec.plan), cellsOfSide(keySide(k))[0])))];
      const where = rooms.map(roomWords(rec.plan)).join(" and ");
      extra.push(rec.created.length ? `${metres(mine * G)} of the new wall stand${mine === 1 ? "s" : ""} free in ${where}` : `the new wall stands free in ${where} (${metres(mine * G)})`);
    }
  }
  return finish(state, rec, ctx, extra);
}

/** A wall's end moved along its line (EDITOR2.md 4.2): `wall` the segment, `end` which of its ends, `to` the new place
 *  of that end along the line (grid units). */
export type WallEndStep = { op: "wall_end"; wall: SegRef; end: "from" | "to"; to: number };

/**
 * Lengthen or shorten a wall at one end (EDITOR2.md 4.2): beyond the end the sides inside one room (and room lines)
 * become wall, across walls too (where it meets a wall a room may close: the identity rule names it); back over the
 * wall its sides go (two rooms it divided join, the larger keeping its name; the rest of the wall stands free; to
 * nothing, the wall is gone). A free-standing wall or a wall between two rooms; never the outline or a room line.
 */
export function moveEnd(state: EditorState, step: Pick<WallEndStep, "wall" | "end" | "to">, ctx: Ctx): Outcome {
  const w = resolveWall(segmentsOfState(state), step.wall);
  if (!w) return unchanged(state, "this wall is no longer there");
  const s = w.seg;
  if (s.kind !== "free" && s.kind !== "room") return unchanged(state, s.kind === "open" ? "a room line's end does not move: draw a wall over it" : "the apartment's outline: move it from outside");
  if (!isInt(step.to) || (step.end !== "from" && step.end !== "to")) return unchanged(state, "the end moves along its wall in whole steps");
  const at = step.end === "from" ? s.from : s.to;
  if (step.to === at) return unchanged(state);
  const G = ctx.brief.grid_m || G_DEFAULT;
  const plan = state.plan;
  const m = aptMap(plan);
  const H = m.y0 + m.h;
  const W = m.x0 + m.w;
  const lim = s.axis === "v" ? [m.y0, H] : [m.x0, W];
  const to = Math.max(lim[0], Math.min(lim[1], step.to));
  const outward = step.end === "from" ? to < at : to > at;
  const point = (t: number): XY => (s.axis === "v" ? [s.line, t] : [t, s.line]);
  if (outward) {
    const set = chainChanges(plan, [point(at), point(to)], "wall");
    if (!set.length) return unchanged(state, "the wall's end meets a wall there");
    const rec = recognise(plan, { wall: set }, [], G);
    return finish(state, rec, ctx);
  }
  // back over the wall: its sides between the new end and the old one go (at most the whole segment)
  const lo = step.end === "from" ? s.from : Math.max(s.from, to);
  const hi = step.end === "from" ? Math.min(s.to, to) : s.to;
  const sides = sidesOfWall({ axis: s.axis, line: s.line, from: lo, to: hi });
  const model = modelOf(plan);
  const ds = doorSides(model);
  const gone = sides.filter((k) => state2(model, keySide(k), ds) === "wall");
  if (!gone.length) return unchanged(state, "a door fills this end of the wall");
  const rec = recognise(plan, { none: gone }, [], G);
  const extra: string[] = [];
  if (gone.length === s.to - s.from && s.kind === "free") extra.push(`the free-standing wall in ${roomWords(plan)(s.low)} is gone`);
  else if (s.kind === "room" && rec.joined.length) {
    const left = listedSides(normalise(rec.plan)).free.size - listedSides(plan).free.size;
    if (left > 0) extra.push(`what is left of the wall between ${roomWords(plan)(s.low)} and ${roomWords(plan)(s.high)} stands free (${metres(left * G)})`);
  }
  return finish(state, rec, ctx, extra);
}

/** A chain in words for the edit card and the job sheet ("a new wall divides the studio: the studio 2 (10.5 m²) new",
 *  "a new wall of 1.25 m in the studio"). */
export function chainWords(before: EditorState, step: { points: readonly unknown[]; kind: ChainKind }, after: Outcome, G: number): string {
  const what = step.kind === "open" ? "a room line" : "a new wall";
  const made = after.made ?? [];
  const was = roomWords(before.plan);
  if (made.length) {
    const now = roomWords(after.state.plan);
    const froms = [...new Set(made.map((x) => x.from))].map(was).join(" and ");
    return `${what} divides ${froms}: ${made.map((x) => `${now(x.room)} (${areaText(x.cells * G * G)})`).join(" and ")} new`;
  }
  const set = chainChanges(before.plan, chainPath(step.points) ?? [], step.kind);
  const m = modelOf(before.plan);
  const rooms = [...new Set(set.map((k) => charAt2(m, cellsOfSide(keySide(k))[0])))].map(was).join(" and ");
  return `${what} of ${metres(set.length * G)}${rooms ? ` in ${rooms}` : ""}`;
}

// ── the gesture (pure) ──

/** A chain being drawn: its start, the corners fixed so far, the axis of the leg in progress and its end now; `held`:
 *  the end pauses at a wall (a detent). */
export type ChainDraft = { start: XY; corners: XY[]; axis: LegAxis | null; end: XY; held: boolean };

export const chainBegin = (p: XY): ChainDraft => ({ start: [p[0], p[1]], corners: [], axis: null, end: [p[0], p[1]], held: false });

/** The grid point nearest to `p`. */
export const gridPoint = (p: XY): XY => [Math.round(p[0]), Math.round(p[1])];

/** The chain's grid points now: the start, the corners and the end, simplified (`chainPath`). */
export function chainPoints(d: ChainDraft): XY[] {
  return chainPath([d.start, ...d.corners, d.end]) ?? [d.start];
}

const other = (a: LegAxis): LegAxis => (a === "x" ? "y" : "x");
const legAxis = (a: XY, b: XY): LegAxis => (a[1] === b[1] ? "x" : "y");
const comp = (v: XY, a: LegAxis) => (a === "x" ? v[0] : v[1]);
const along = (p: XY, a: LegAxis, n: number): XY => (a === "x" ? [p[0] + n, p[1]] : [p[0], p[1] + n]);

/** The grid points from `from` along `axis` in direction `dir` where the leg's end pauses: where a wall meets it (any
 *  piece at that point, the outline too), and `also` (the chain's own start). Steps from `from`, ascending. */
export function chainStops(m: RegionMap, from: XY, axis: LegAxis, dir: 1 | -1, also: readonly XY[] = []): number[] {
  const out: number[] = [];
  const far = m.w + m.h + 2;
  for (let n = 1; n <= far; n++) {
    const q = along(from, axis, dir * n);
    if (arms(m, q[0], q[1]).n > 0 || also.some((a) => same(a, q))) out.push(n);
  }
  return out;
}

/** The steps a leg's end makes for a pointer `a` steps along it (a >= 0, not rounded): whole steps, held at a stop
 *  while the pointer is up to half a step plus `hold` beyond it, then on. */
export function snapAlong(a: number, stops: readonly number[], hold = 0.5): { k: number; held: boolean } {
  for (const n of stops) {
    if (a < n - 0.5) break;
    if (a < n + 0.5) return { k: n, held: false };
    if (a < n + 0.5 + hold) return { k: n, held: true };
  }
  return { k: Math.max(0, Math.round(a)), held: false };
}

export type FollowOpts = {
  /** drag mode: corners where the hand turns, back over a corner takes it out (false: W mode, a click per corner) */
  auto: boolean;
  /** the apartment's map: its box clamps the chain, its walls are where the end pauses */
  map: RegionMap;
  /** how far past a wall the end stays on it, in steps (default half a step) */
  hold?: number;
};

/** The chain after the pointer moved to `p` (grid units, not rounded). */
export function chainFollow(d: ChainDraft, p: XY, opts: FollowOpts): ChainDraft {
  const m = opts.map;
  const clamp = (q: XY): XY => [Math.max(m.x0, Math.min(m.x0 + m.w, q[0])), Math.max(m.y0, Math.min(m.y0 + m.h, q[1]))];
  const corners = d.corners.map((c) => [c[0], c[1]] as XY);
  const lastOf = () => corners[corners.length - 1] ?? d.start;
  const prevOf = () => corners[corners.length - 2] ?? d.start;
  if (opts.auto) {
    // back onto the leg before the last corner (within half a step of its line, more than half a step from the corner
    // along it): the corner goes
    while (corners.length) {
      const last = lastOf();
      const ax = legAxis(prevOf(), last);
      const v: XY = [p[0] - last[0], p[1] - last[1]];
      if (Math.abs(comp(v, other(ax))) < 0.5 && Math.abs(comp(v, ax)) > 0.5) corners.pop();
      else break;
    }
  }
  let last = lastOf();
  let axis: LegAxis;
  const v0: XY = [p[0] - last[0], p[1] - last[1]];
  const lead: LegAxis = Math.abs(v0[0]) >= Math.abs(v0[1]) ? "x" : "y";
  if (opts.auto) {
    if (corners.length) axis = other(legAxis(prevOf(), last));
    else axis = d.axis && corners.length === d.corners.length && Math.abs(Math.round(comp(v0, d.axis))) >= 1 ? d.axis : lead;
    // the hand turns: a corner at the grid point of the leg nearest to the turn, the new leg across
    const n = Math.round(comp(v0, axis));
    if (Math.abs(n) >= 1 && Math.abs(comp(v0, other(axis))) > 1) {
      const c = clamp(along(last, axis, n));
      if (!same(c, last)) {
        corners.push(c);
        last = c;
        axis = other(axis);
      }
    }
  } else axis = lead;
  const a = comp([p[0] - last[0], p[1] - last[1]], axis);
  const dir: 1 | -1 = a >= 0 ? 1 : -1;
  const stops = chainStops(m, last, axis, dir, corners.length ? [d.start] : []);
  const r = snapAlong(Math.abs(a), stops, opts.hold ?? 0.5);
  const end = clamp(along(last, axis, dir * r.k));
  return { start: d.start, corners, axis, end, held: r.held && r.k > 0 };
}

/** W mode: a click fixes the end as a corner (nothing when it is the last corner already). */
export function chainCorner(d: ChainDraft): ChainDraft {
  const last = d.corners[d.corners.length - 1] ?? d.start;
  if (same(d.end, last)) return d;
  return { ...d, corners: [...d.corners, [d.end[0], d.end[1]]], axis: null, held: false };
}

/** W mode, Esc: the chain up to its last corner (the leg in progress dropped). */
export const chainToCorner = (d: ChainDraft): ChainDraft => {
  const last = d.corners[d.corners.length - 1] ?? d.start;
  return { ...d, end: [last[0], last[1]], held: false };
};

/** The end is the chain's own start (a click there closes the chain, W mode). */
export const closesAtStart = (d: ChainDraft): boolean => d.corners.length >= 2 && same(d.end, d.start);

/** Where the chain meets walls of the plan (`m`, before the chain): every grid point on it where a wall meets it, except
 *  along a wall it runs on (the junctions it makes, drawn as dots). */
export function chainCrossings(m: RegionMap, points: readonly XY[]): XY[] {
  const out: XY[] = [];
  const seen = new Set<string>();
  const sides = new Set(chainSides(points));
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const n = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    const dx = Math.sign(b[0] - a[0]);
    const dy = Math.sign(b[1] - a[1]);
    for (let j = i === 1 ? 0 : 1; j <= n; j++) {
      const q: XY = [a[0] + dx * j, a[1] + dy * j];
      const key = `${q[0]},${q[1]}`;
      if (seen.has(key)) continue;
      const am = arms(m, q[0], q[1]);
      if (!am.n) continue;
      // the pieces at q that are not the chain's own: a crossing or a touch
      const pieces: string[] = [];
      if (am.up) pieces.push(sideKeyOf("v", q[0], q[1]));
      if (am.down) pieces.push(sideKeyOf("v", q[0], q[1] - 1));
      if (am.right) pieces.push(sideKeyOf("h", q[1], q[0]));
      if (am.left) pieces.push(sideKeyOf("h", q[1], q[0] - 1));
      if (pieces.every((k) => sides.has(k))) continue;
      seen.add(key);
      out.push(q);
    }
  }
  return out;
}

/** The chain's ends that touch nothing on the plan (`m`, before the chain): drawn as open circles (a free end). */
export function freeEnds(m: RegionMap, points: readonly XY[]): XY[] {
  if (points.length < 2) return [];
  const ends = [points[0], points[points.length - 1]];
  return ends.filter((q, i) => arms(m, q[0], q[1]).n === 0 && !(i === 1 && same(q, ends[0])));
}

/** The free ends of a free-standing wall segment on map `m` (one piece meets there: the wall's own), where its end
 *  handles go (EDITOR2.md 4.2); the other ends touch a wall (a dot). */
export function wallEnds(m: RegionMap, s: SegRef): { at: XY; end: "from" | "to"; free: boolean }[] {
  const a: XY = s.axis === "v" ? [s.line, s.from] : [s.from, s.line];
  const b: XY = s.axis === "v" ? [s.line, s.to] : [s.to, s.line];
  return [
    { at: a, end: "from" as const, free: arms(m, a[0], a[1]).n === 1 },
    { at: b, end: "to" as const, free: arms(m, b[0], b[1]).n === 1 },
  ];
}
