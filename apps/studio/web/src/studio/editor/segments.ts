// Walls on a region map (EDITOR.md 1.2): pieces (unit cell sides between two regions, OUT counting as one), junctions
// (3 or 4 pieces meeting, 2 at a right angle, and every split point), segments (the maximal straight runs of pieces
// between two junctions: what the architect grabs), their kinds, the hit test of a point against them, and how far each can
// move either way with the reason it stops (2.1; inside an apartment since N1 only the outline stops a move, `reachOf`,
// and the old stop is a pause, EDITOR2.md 3.1). Everything is derived from the cells and the splits after every step.
// Since N2 (EDITOR2.md 2.3, AP43) the pieces carry their state: a free-standing wall is a piece with one room on both
// sides (kind `free`), a room line a piece between two rooms with no wall (kind `open`, as the open kitchen's side to
// the room it opens onto), and a segment also ends at a free end and where the state changes along its line. On a map
// without the plan's lists (`grid.ts` aptMap) every piece, junction and segment is what it was.
import { OPEN_KITCHEN, roomNames } from "./cells";
import type { EditPlan } from "./cells";
import { G_DEFAULT, OUT, aptMap, partsOf, regionAt, sideKeyOf, withRegions } from "./grid";
import type { RegionMap, XY } from "./grid";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { EDITOR_OPS } from "../../texts/editorOps";

const tx = () => textsIn(EDITOR_OPS);

export type Axis = "v" | "h";
/** room: two rooms (movable); open: a room line between two rooms, listed in the plan (N2) or an open kitchen's side
 *  to the room it opens onto (movable, drawn dashed); free: a free-standing wall, one room on both sides (N2; selected
 *  and deleted, moved with N3); outline: a room and OUT (fixed); apartment: two apartments (movable, outside); fixed: an
 *  apartment and a core, a corridor or the outside (outside). */
export type WallKind = "room" | "open" | "free" | "outline" | "apartment" | "fixed";
/** The state a piece carries beyond its two regions (N2): a free-standing wall, a room line, or "" (a wall). */
export type PieceTag = "" | "free" | "open";
/** A segment by its place: vertical segments on x = line from y = from to y = to, horizontal ones on y = line. */
export type SegRef = { axis: Axis; line: number; from: number; to: number };
/** `low`: the region left of a vertical, below a horizontal segment; `high` the other one. */
export type Segment = SegRef & { id: string; low: string; high: string; kind: WallKind; movable: boolean };
export type WallPiece = { axis: Axis; line: number; at: number; low: string; high: string; tag?: PieceTag };

const MOVABLE: ReadonlySet<WallKind> = new Set<WallKind>(["room", "open", "free", "apartment"]);
export const isMovable = (k: WallKind) => MOVABLE.has(k);
export const segmentId = (s: SegRef) => `${s.axis}${s.line}:${s.from}-${s.to}`;
const pkey = (x: number, y: number) => `${x},${y}`;

/** A vertical piece on x = X between rows y..y+1, a horizontal one on y = Y between x..x+1: the regions differ, or
 *  the side is a free-standing wall (N2). */
export const hasV = (m: RegionMap, X: number, y: number) => regionAt(m, X - 1, y) !== regionAt(m, X, y) || (!!m.free && m.free.has(sideKeyOf("v", X, y)));
export const hasH = (m: RegionMap, x: number, Y: number) => regionAt(m, x, Y - 1) !== regionAt(m, x, Y) || (!!m.free && m.free.has(sideKeyOf("h", Y, x)));

/** The state of a side of the map beyond its two regions (N2): a free-standing wall, a room line, or "". */
export function tagOf(m: RegionMap, axis: Axis, line: number, at: number): PieceTag {
  if (!m.free && !m.open) return "";
  const k = sideKeyOf(axis, line, at);
  return m.free?.has(k) ? "free" : m.open?.has(k) ? "open" : "";
}

function piece(m: RegionMap, axis: Axis, line: number, at: number, low: string, high: string): WallPiece {
  const tag = tagOf(m, axis, line, at);
  return tag ? { axis, line, at, low, high, tag } : { axis, line, at, low, high };
}

/** Every piece of the map, vertical ones first (by line, then along), then horizontal ones; a piece with a state beyond
 *  its two regions carries it (`tag`, N2). */
export function piecesOf(m: RegionMap): WallPiece[] {
  const out: WallPiece[] = [];
  for (let X = m.x0; X <= m.x0 + m.w; X++)
    for (let y = m.y0; y < m.y0 + m.h; y++) if (hasV(m, X, y)) out.push(piece(m, "v", X, y, regionAt(m, X - 1, y), regionAt(m, X, y)));
  for (let Y = m.y0; Y <= m.y0 + m.h; Y++)
    for (let x = m.x0; x < m.x0 + m.w; x++) if (hasH(m, x, Y)) out.push(piece(m, "h", Y, x, regionAt(m, x, Y - 1), regionAt(m, x, Y)));
  return out;
}

/** The pieces meeting at grid point (X, Y). */
export function arms(m: RegionMap, X: number, Y: number): { up: boolean; down: boolean; left: boolean; right: boolean; n: number } {
  const up = hasV(m, X, Y);
  const down = hasV(m, X, Y - 1);
  const right = hasH(m, X, Y);
  const left = hasH(m, X - 1, Y);
  return { up, down, left, right, n: +up + +down + +left + +right };
}

/** The point lies inside a straight run of one pair of regions (2 pieces in line): where a split can be. */
export function straightAt(m: RegionMap, p: XY): Axis | null {
  const a = arms(m, p[0], p[1]);
  if (a.n !== 2) return null;
  if (a.up && a.down) return "v";
  if (a.left && a.right) return "h";
  return null;
}

/** The splits that still lie inside a straight run (the others are forgotten, 2.2), each once. */
export function liveSplits(m: RegionMap, splits: readonly XY[]): XY[] {
  const seen = new Set<string>();
  const out: XY[] = [];
  for (const p of splits) {
    const k = pkey(p[0], p[1]);
    if (seen.has(k) || !straightAt(m, p)) continue;
    seen.add(k);
    out.push([p[0], p[1]]);
  }
  return out;
}

/** The point lies inside a straight run whose state changes there (N2: a wall going on as a room line). */
function stateChangeAt(m: RegionMap, X: number, Y: number, a: ReturnType<typeof arms>): boolean {
  if (!m.free && !m.open) return false;
  if (a.up && a.down) return tagOf(m, "v", X, Y) !== tagOf(m, "v", X, Y - 1);
  if (a.left && a.right) return tagOf(m, "h", Y, X) !== tagOf(m, "h", Y, X - 1);
  return false;
}

/** The junctions of the map: points where 3 or 4 pieces meet, 2 at a right angle, and the live splits; since N2 also
 *  a free end (one piece: the end of a free-standing wall) and a point where the state changes along a straight run. */
export function junctionsOf(m: RegionMap, splits: readonly XY[] = []): XY[] {
  const live = new Set(liveSplits(m, splits).map((p) => pkey(p[0], p[1])));
  const out: XY[] = [];
  for (let Y = m.y0; Y <= m.y0 + m.h; Y++)
    for (let X = m.x0; X <= m.x0 + m.w; X++) {
      const a = arms(m, X, Y);
      const corner = a.n === 2 && !((a.up && a.down) || (a.left && a.right));
      if (a.n >= 3 || a.n === 1 || corner || live.has(pkey(X, Y)) || (a.n === 2 && stateChangeAt(m, X, Y, a))) out.push([X, Y]);
    }
  return out;
}

/** The segments of the map: straight runs of pieces broken at every junction and split, and (N2) where the state of
 *  the pieces changes; `kindOf` names their kind from the two regions and the state. */
export function segmentsOf(m: RegionMap, splits: readonly XY[], kindOf: (low: string, high: string, tag: PieceTag) => WallKind): Segment[] {
  const split = new Set(liveSplits(m, splits).map((p) => pkey(p[0], p[1])));
  const out: Segment[] = [];
  type Run = { from: number; to: number; low: string; high: string; tag: PieceTag };
  const push = (axis: Axis, line: number, r: Run) => {
    const kind = kindOf(r.low, r.high, r.tag);
    const ref = { axis, line, from: r.from, to: r.to };
    out.push({ ...ref, id: segmentId(ref), low: r.low, high: r.high, kind, movable: isMovable(kind) });
  };
  for (let X = m.x0; X <= m.x0 + m.w; X++) {
    let run: Run | null = null;
    for (let y = m.y0; y < m.y0 + m.h; y++) {
      if (!hasV(m, X, y)) {
        if (run) push("v", X, run);
        run = null;
        continue;
      }
      const low = regionAt(m, X - 1, y);
      const high = regionAt(m, X, y);
      const tag = tagOf(m, "v", X, y);
      const joint = hasH(m, X - 1, y) || hasH(m, X, y) || split.has(pkey(X, y));
      if (run && run.to === y && run.low === low && run.high === high && run.tag === tag && !joint) run.to = y + 1;
      else {
        if (run) push("v", X, run);
        run = { from: y, to: y + 1, low, high, tag };
      }
    }
    if (run) push("v", X, run);
  }
  for (let Y = m.y0; Y <= m.y0 + m.h; Y++) {
    let run: Run | null = null;
    for (let x = m.x0; x < m.x0 + m.w; x++) {
      if (!hasH(m, x, Y)) {
        if (run) push("h", Y, run);
        run = null;
        continue;
      }
      const low = regionAt(m, x, Y - 1);
      const high = regionAt(m, x, Y);
      const tag = tagOf(m, "h", Y, x);
      const joint = hasV(m, x, Y - 1) || hasV(m, x, Y) || split.has(pkey(x, Y));
      if (run && run.to === x && run.low === low && run.high === high && run.tag === tag && !joint) run.to = x + 1;
      else {
        if (run) push("h", Y, run);
        run = { from: x, to: x + 1, low, high, tag };
      }
    }
    if (run) push("h", Y, run);
  }
  return out;
}

export const sameRef = (a: SegRef, b: SegRef) => a.axis === b.axis && a.line === b.line && a.from === b.from && a.to === b.to;
export const findSegment = (segs: readonly Segment[], ref: SegRef): Segment | null => segs.find((s) => sameRef(s, ref)) ?? null;
export const refOf = (s: SegRef): SegRef => ({ axis: s.axis, line: s.line, from: s.from, to: s.to });

/** The segment a piece lies in. */
export function segmentOfPiece(segs: readonly Segment[], p: WallPiece): Segment | null {
  return segs.find((s) => s.axis === p.axis && s.line === p.line && s.from <= p.at && p.at < s.to) ?? null;
}

/** The segment's end points in map units. */
export function endsOf(s: SegRef): [XY, XY] {
  return s.axis === "v" ? [[s.line, s.from], [s.line, s.to]] : [[s.from, s.line], [s.to, s.line]];
}

// ── the hit test ──

export type Hit = { seg: Segment; d: number; along: number };

/** The segment nearest to point `p` (map units) within `tolM` metres (a map unit is `G` metres), among those `accept`
 *  takes; on equal distance a movable one, then the first. */
export function hitSegment(segs: readonly Segment[], p: XY, tolM: number, G: number = G_DEFAULT, accept: (s: Segment) => boolean = () => true): Hit | null {
  const tol = tolM / G;
  let best: Hit | null = null;
  for (const s of segs) {
    if (!accept(s)) continue;
    const [u, v] = s.axis === "v" ? [p[0], p[1]] : [p[1], p[0]];
    const along = Math.max(s.from, Math.min(s.to, v));
    const d = Math.hypot(u - s.line, v - along);
    if (d > tol + 1e-9) continue;
    if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && s.movable && !best.seg.movable)) best = { seg: s, d, along };
  }
  return best;
}

// ── moving: the band and the limits ──

/** The cells between the old line and the new one, row by row (rows are y for a vertical, x for a horizontal segment). */
export function bandOf(s: SegRef, k: number): XY[] {
  const out: XY[] = [];
  const [a, b] = k > 0 ? [s.line, s.line + k] : [s.line + k, s.line];
  for (let r = s.from; r < s.to; r++) for (let c = a; c < b; c++) out.push(s.axis === "v" ? [c, r] : [r, c]);
  return out;
}

/** The map after the segment moved k steps: the band goes to the region on the other side (`low` for k > 0). */
export function moveRegions(m: RegionMap, s: Segment, k: number): RegionMap {
  if (!k) return m;
  const to = k > 0 ? s.low : s.high;
  return withRegions(m, bandOf(s, k).map(([x, y]) => [x, y, to] as [number, number, string]));
}

/** Why a segment stops: `narrow` (the squeezed region keeps one cell in `row`), `parts` (it would fall into parts),
 *  `fixed` (the segment does not move), `outline` (inside an apartment since N1: the band would take a cell outside the
 *  outline in `row`; the only hard stop of a wall move, EDITOR2.md 3.1), `meets` (N3: a free-standing wall lands on a
 *  wall in `row` and joins it there, EDITOR2.md 4.2). */
export type Stop = { why: "narrow" | "parts" | "fixed" | "outline" | "meets"; region: string; row: number | null; words: string };
/** How many steps a segment can move one way (0: none) and why it stops there. */
export type Limit = { k: number; stop: Stop };
/** `depthMap`: the map the squeezed side is measured on when it is not the segment's own (outside, P4: the walls are
 *  found on the map of apartments, the limits on the map of their rooms); in each row the squeezed region is then the
 *  region of the cell next to the line on the squeezed side. */
export type LimitOpts = { G?: number; name?: (region: string) => string; fixedWords?: (s: Segment) => string; depthMap?: RegionMap };
const BAND = "\u0000band";

/** "two parts", "12 parts", in the language shown. */
export const partsWords = (n: number) => tx().parts(n);
/** A length in metres, in the language shown: "0.625 m", "0,625 m". */
export const metres = (v: number) => tx().metres(v);

export function fixedWords(s: Segment): string {
  if (s.kind === "outline") return tx().outlineFromOutside;
  if (s.kind === "fixed") return tx().fixedOutline;
  return tx().wallFixed;
}

/** How far the segment can move in direction `dir` (+1 toward larger x or y): in every row the squeezed region keeps
 *  at least one cell next to the band, and it never gets more parts than it has (the first such k ends the range one
 *  step earlier). The growing region has no limit of its own. Outside (the apartment walls, `floor.ts`) this is the
 *  limit; inside an apartment since N1 it is only where the wall pauses first (`move.ts` moveRange, EDITOR2.md 3.1). */
export function limitOf(m: RegionMap, s: Segment, dir: 1 | -1, opts: LimitOpts = {}): Limit {
  const G = opts.G ?? G_DEFAULT;
  const name = opts.name ?? ((r: string) => r);
  if (!s.movable) return { k: 0, stop: { why: "fixed", region: "", row: null, words: (opts.fixedWords ?? fixedWords)(s) } };
  const dm = opts.depthMap ?? m;
  const at = (c: number, r: number) => (s.axis === "v" ? regionAt(dm, c, r) : regionAt(dm, r, c));
  const sqOf = (r: number) => at(dir > 0 ? s.line : s.line - 1, r);
  let narrow = Infinity;
  let row = s.from;
  const squeezed: string[] = [];
  for (let r = s.from; r < s.to; r++) {
    const sq = sqOf(r);
    if (!squeezed.includes(sq)) squeezed.push(sq);
    let d = 0;
    while (d <= dm.w + dm.h && at(dir > 0 ? s.line + d : s.line - 1 - d, r) === sq) d++;
    if (d - 1 < narrow) {
      narrow = d - 1;
      row = r;
    }
  }
  if (!Number.isFinite(narrow)) narrow = 0;
  const p0 = squeezed.map((sq) => partsOf(dm, sq));
  for (let k = 1; k <= narrow; k++) {
    const moved = withRegions(dm, bandOf(s, dir * k).map(([x, y]) => [x, y, BAND] as [number, number, string]));
    for (let i = 0; i < squeezed.length; i++) {
      const p = partsOf(moved, squeezed[i]);
      if (p > p0[i]) return { k: k - 1, stop: { why: "parts", region: squeezed[i], row: null, words: tx().fallInto(name(squeezed[i]), partsWords(p)) } };
    }
  }
  const sq = sqOf(row);
  return { k: narrow, stop: { why: "narrow", region: sq, row, words: tx().oneStepWide(name(sq), metres(G)) } };
}

/** How far a segment can move one way before its band would take a cell outside the outline (OUT never changes): in
 *  every row the cells from the line up to the first OUT one; the row nearest to the outline stops it (the first such
 *  row on a tie). Inside an apartment since N1 this is the only hard limit of a wall move; the old stop (`limitOf`)
 *  became a pause (EDITOR2.md 3.1, AP44). `grows`: the words of the region that grows ("the bathroom"). */
export function reachOf(m: RegionMap, s: Segment, dir: 1 | -1, grows: string = tx().theWall): Limit {
  if (!s.movable) return { k: 0, stop: { why: "fixed", region: "", row: null, words: fixedWords(s) } };
  const at = (c: number, r: number) => (s.axis === "v" ? regionAt(m, c, r) : regionAt(m, r, c));
  let k = Infinity;
  let row = s.from;
  for (let r = s.from; r < s.to; r++) {
    let d = 0;
    while (d <= m.w + m.h && at(dir > 0 ? s.line + d : s.line - 1 - d, r) !== OUT) d++;
    if (d < k) {
      k = d;
      row = r;
    }
  }
  if (!Number.isFinite(k)) k = 0;
  return { k, stop: { why: "outline", region: OUT, row, words: tx().reachesOutline(grows) } };
}

export function limitsOf(m: RegionMap, s: Segment, opts: LimitOpts = {}): { plus: Limit; minus: Limit } {
  return { plus: limitOf(m, s, 1, opts), minus: limitOf(m, s, -1, opts) };
}

/** A drag's step count clamped to the limits: the steps it makes and, when it was clamped, the reason. */
export function clampSteps(lim: { plus: Limit; minus: Limit }, k: number): { k: number; stop: Stop | null } {
  const n = Math.round(k) || 0;
  if (n > lim.plus.k) return { k: lim.plus.k, stop: lim.plus.stop };
  if (n < -lim.minus.k) return { k: -lim.minus.k || 0, stop: lim.minus.stop };
  return { k: n, stop: null };
}

// ── inside an apartment ──

export const OPEN_ONTO = ["Living room", "Studio"];   // not-text: room type ids

/** The rooms of the plan in the drawing's order (the legend's order, then the others by character). */
export function roomOrder(plan: Pick<EditPlan, "legend">, present: Iterable<string>): string[] {
  const keys = Object.keys(plan.legend);
  return [...new Set(present)].sort((a, b) => (keys.includes(a) ? keys.indexOf(a) : 99) - (keys.includes(b) ? keys.indexOf(b) : 99) || (a < b ? -1 : a > b ? 1 : 0));
}

/** The longest straight run of pieces (in sides), pieces in line and touching joined. */
export function longestRun(pieces: readonly WallPiece[]): number {
  const lines = new Map<string, number[]>();
  for (const p of pieces) {
    const k = `${p.axis}${p.line}`;
    if (!lines.has(k)) lines.set(k, []);
    lines.get(k)!.push(p.at);
  }
  let best = 0;
  for (const ats of lines.values()) {
    ats.sort((a, b) => a - b);
    let run = 1;
    best = Math.max(best, 1);
    for (let i = 1; i < ats.length; i++) {
      run = ats[i] === ats[i - 1] + 1 ? run + 1 : 1;
      best = Math.max(best, run);
    }
  }
  return best;
}

const pairOf = (p: { low: string; high: string }, a: string, b: string) => (p.low === a && p.high === b) || (p.low === b && p.high === a);

/** Per open kitchen, the living room or studio it opens onto (`canvasDraw.planWalls`, the tools' rule): the one sharing
 *  the longest straight run of at least 2 cell sides, on a tie the one sharing more sides; null: none. */
export function openToOf(plan: Pick<EditPlan, "legend">, m: RegionMap, pieces: readonly WallPiece[] = piecesOf(m)): Record<string, string | null> {
  const present = new Set(m.cells.filter((c) => c !== OUT));
  const order = roomOrder(plan, present);
  const out: Record<string, string | null> = {};
  for (const k of order) {
    if (plan.legend[k] !== OPEN_KITCHEN) continue;
    let best: { o: string; run: number; n: number } | null = null;
    for (const o of order) {
      if (o === k || !OPEN_ONTO.includes(plan.legend[o])) continue;
      const shared = pieces.filter((p) => pairOf(p, k, o));
      if (!shared.length) continue;
      const run = longestRun(shared);
      if (run < 2) continue;
      if (!best || run > best.run || (run === best.run && shared.length > best.n)) best = { o, run, n: shared.length };
    }
    out[k] = best?.o ?? null;
  }
  return out;
}

/** The kind of a wall inside an apartment: the outline (a room and OUT), a free-standing wall (one room on both sides,
 *  N2), a room line (listed in the plan, N2, or an open kitchen's side to the room it opens onto), or a room wall. */
export function aptKindOf(plan: Pick<EditPlan, "legend">, m: RegionMap, pieces?: readonly WallPiece[]): (low: string, high: string, tag?: PieceTag) => WallKind {
  const open = openToOf(plan, m, pieces);
  return (low, high, tag = "") => {
    if (low === OUT || high === OUT) return "outline";
    if (tag === "free" || low === high) return "free";
    if (tag === "open") return "open";
    if (open[low] === high || open[high] === low) return "open";
    return "room";
  };
}

/** "the bathroom", "the bedroom 2": a room as the words of a step or a stop name it. */
export function roomWords(plan: EditPlan): (region: string) => string {
  const names = roomNames(plan);
  return (r) => (r === OUT ? tx().outside : tx().theRoom((names[r] ?? plan.legend[r] ?? r).toLowerCase()));
}

/** The segments of a plan with its splits. */
export function aptSegments(plan: EditPlan, splits: readonly XY[] = []): Segment[] {
  const m = aptMap(plan);
  const pieces = piecesOf(m);
  return segmentsOf(m, splits, aptKindOf(plan, m, pieces));
}

/** The limits of a segment of a plan, with the rooms named. */
export function aptLimits(plan: EditPlan, s: Segment, G: number = G_DEFAULT): { plus: Limit; minus: Limit } {
  return limitsOf(aptMap(plan), s, { G, name: roomWords(plan) });
}
