// Moving and splitting a wall inside an apartment (EDITOR.md 2.1, 2.2; upgraded by N1, EDITOR2.md 3.1 to 3.4). A move
// of k steps gives the band between the old line and the new one to the region on the other side; connected walls
// follow from the cells. Since N1 the band takes everything it covers: past the old stop (the squeezed room one step
// wide, now only a pause on the canvas) the wall lands on the next wall behind and the strip goes to the room that
// grows, and on from there it moves the joined wall on; only the apartment's outline stops it (`segments.ts` reachOf).
// A room the move cuts into more parts than it had keeps its largest part and each other part becomes a new room of
// its type ("Corridor 2", AP44 default 6); a room swallowed whole is gone and named. Several walls move in one step
// (Shift, 3.3): the vertical ones by one count of steps, the horizontal ones by another, the leading wall of each axis
// first so parallel walls move as one. A stretch of a wall (a run of its pieces, 3.4) moves on its own: the jog, split
// at both ends by itself. Doors on a moved wall move with it, doors on other walls slide or are dropped, the entrance
// stays inside one room (`doors.ts` settleDoors); furniture stays where it is, the architect's pieces of a cut-off part going
// with it. `moveRange` lists, for a drag, what each step on the way does (the wall meets another, a room is cut in two
// or gone, a door dropped, the entrance moved): the canvas pauses one step before each (the detents of 3.1). A split
// puts a junction at a grid point strictly inside the segment, never inside a door, and changes no cell. Since N2
// (walls as data, EDITOR2.md 2.2, 3.1): a room line moved goes with its wall as its doors do; on a plan with
// free-standing walls the rooms are recognised after the move (`walls.ts` closeRegions: a part of a room the free walls
// now close becomes a room of its own) and the lists re-read their rooms. Since N3 (EDITOR2.md 3.1, 4.2): a
// free-standing wall moves across itself (its sides only, no cell changes) until it lands on a wall, where it joins it
// (`walls.ts` freeReachOf); a free-standing wall attached at its end to a moving wall (a room wall or a free one)
// stretches with it, shorter on the side the wall moves to, longer on the other (`walls.ts` attachedFree,
// stretchFree); walls that go on in line beyond a moving wall's end stay where they are.
import { cellsOf, doorGroups, freeChar } from "./cells";
import type { EditPlan, Frame, XYg } from "./cells";
import { doorWords, entranceOf, holdsBetween, isEntranceFrom, keepHand, settleDoors } from "./doors";
import type { DoorChange } from "./doors";
import { centreOf, furnitureRooms, withFurniture } from "./furniture";
import type { FPiece } from "./furniture";
import { G_DEFAULT, OUT, aptMap, partsAll, regionAt, setCells, worldVecToPlan } from "./grid";
import type { RegionMap, XY } from "./grid";
import type { Ctx, EditorState, Made, Outcome } from "./ops";
import { aptKindOf, bandOf, endsOf, findSegment, fixedWords, hasH, hasV, liveSplits, partsWords, piecesOf, reachOf, roomOrder, roomWords, sameRef, segmentId, segmentsOf } from "./segments";
import type { Axis, SegRef, Segment, Stop } from "./segments";
import { attachedFree, closeRegions, freeReachOf, hasLists, normalise, shiftFree, stretchFree } from "./walls";
import { areaText } from "../canvasDraw";

export const unchanged = (state: EditorState, refused: string | null = null): Outcome => ({ state, notes: [], changed: false, refused });

/** The room lines (`open` entries) lying on wall `s`, moved `k` steps across with it. */
function shiftOpen(open: readonly { at: number[] }[], s: SegRef, k: number): { at: number[] }[] {
  return open.map((e) => {
    const [x, y] = e.at;
    const on = s.axis === "v" ? Math.abs(x - s.line) < 1e-9 && y - 0.5 >= s.from - 1e-9 && y + 0.5 <= s.to + 1e-9 : Math.abs(y - s.line) < 1e-9 && x - 0.5 >= s.from - 1e-9 && x + 0.5 <= s.to + 1e-9;
    return on ? { ...e, at: s.axis === "v" ? [x + k, y] : [x, y + k] } : e;
  });
}

/** The segments of the state (its plan with its splits). */
export function segmentsOfState(state: EditorState): Segment[] {
  const m = aptMap(state.plan);
  return segmentsOf(m, state.splits, aptKindOf(state.plan, m, piecesOf(m)));
}

/** A drag from world point `a` to `b` across a wall of `axis`, in steps (not rounded): the distance along the wall's
 *  normal in the plan's frame (its sign through sx, sy), divided by G. */
export function dragAmount(axis: Axis, a: XY, b: XY, frame: Pick<Frame, "sx" | "sy">, G: number = G_DEFAULT): number {
  const d = worldVecToPlan({ sx: frame.sx, sy: frame.sy, ox: 0, oy: 0 }, [b[0] - a[0], b[1] - a[1]]);
  return (axis === "v" ? d[0] : d[1]) / G || 0;
}

/** The steps of a drag of a segment from world point `a` to `b`: the distance along the segment's normal in the plan's
 *  frame (its sign through sx, sy), divided by G and rounded (snap 0.625 m), before the limits clamp it. Outside, on
 *  the floor's own frame, `frame` is {sx: 1, sy: 1, ox: 0, oy: 0}. */
export function dragSteps(s: SegRef, a: XY, b: XY, frame: Pick<Frame, "sx" | "sy">, G: number = G_DEFAULT): number {
  return Math.round(dragAmount(s.axis, a, b, frame, G)) || 0;
}

/** The indexes of the door entries that lie on the segment (interior doors between its two regions). */
export function doorsOnSegment(plan: EditPlan, s: Segment): number[] {
  const out: number[] = [];
  for (const g of doorGroups(plan)) {
    if (isEntranceFrom(g.from)) continue;
    const pair = (g.room === s.low && g.from === s.high) || (g.room === s.high && g.from === s.low);
    if (!pair) continue;
    const on = g.sides.every((at) => {
      const [u, v] = s.axis === "v" ? [at[0], at[1]] : [at[1], at[0]];
      return Math.abs(u - s.line) < 1e-9 && v - 0.5 >= s.from - 1e-9 && v + 0.5 <= s.to + 1e-9;
    });
    if (on) out.push(...g.idx);
  }
  return out;
}

/** The splits after a step: those still inside a straight run. */
export const keptSplits = (plan: EditPlan, splits: readonly XY[]) => liveSplits(aptMap(plan), splits);

/** The wall a step names: a segment, or a stretch of one (a run of whole pieces strictly inside it, EDITOR2.md 3.4),
 *  which is then a segment of its own with the same two rooms. Null: no such wall. */
export function resolveWall(segs: readonly Segment[], ref: SegRef): { seg: Segment; stretch: boolean } | null {
  const s = findSegment(segs, ref);
  if (s) return { seg: s, stretch: false };
  if (!(ref.from < ref.to) || !Number.isInteger(ref.from) || !Number.isInteger(ref.to)) return null;
  const host = segs.find((x) => x.axis === ref.axis && x.line === ref.line && x.from <= ref.from && ref.to <= x.to);
  return host ? { seg: { ...host, from: ref.from, to: ref.to, id: segmentId(ref) }, stretch: true } : null;
}

/** A wall found again after other walls of the same step moved: the same segment; a stretch inside a segment of the
 *  same two rooms; else the segment on its line with its two rooms overlapping its run the most (it may have grown at
 *  a corner, so a room resized at its corner stays a rectangle). */
function refind(segs: readonly Segment[], w: Segment, stretch: boolean): Segment | null {
  const exact = segs.find((s) => sameRef(s, w));
  if (exact) return exact.movable ? exact : null;
  const same = segs.filter((s) => s.axis === w.axis && s.line === w.line && s.movable && s.low === w.low && s.high === w.high);
  if (stretch) {
    const host = same.find((s) => s.from <= w.from && w.to <= s.to);
    if (host) return { ...host, from: w.from, to: w.to, id: segmentId(w) };
  }
  let best: { s: Segment; o: number } | null = null;
  for (const s of same) {
    const o = Math.min(s.to, w.to) - Math.max(s.from, w.from);
    if (o > 0 && (!best || o > best.o)) best = { s, o };
  }
  return best?.s ?? null;
}

const ckey = (c: XY) => `${c[0]},${c[1]}`;

/** The parts of a region (4-connected), each part's cells, in the order a scan from the lowest row meets them. */
function partsCells(m: RegionMap, region: string): XY[][] {
  const seen = new Uint8Array(m.w * m.h);
  const out: XY[][] = [];
  for (let s = 0; s < m.cells.length; s++) {
    if (seen[s] || m.cells[s] !== region) continue;
    const part: XY[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      const i = c % m.w;
      const j = (c - i) / m.w;
      part.push([m.x0 + i, m.y0 + j]);
      const next = [i > 0 ? c - 1 : -1, i < m.w - 1 ? c + 1 : -1, j > 0 ? c - m.w : -1, j < m.h - 1 ? c + m.w : -1];
      for (const n of next)
        if (n >= 0 && !seen[n] && m.cells[n] === region) {
          seen[n] = 1;
          stack.push(n);
        }
    }
    out.push(part);
  }
  return out;
}

/** The door entries of room `r` (the entrance's included) beside a cell of `cells`. */
function doorSidesIn(plan: EditPlan, r: string, cells: readonly XY[]): number {
  const set = new Set(cells.map(ckey));
  let n = 0;
  for (const d of plan.doors) {
    if (d.room !== r && d.from !== r) continue;
    const [x, y] = d.at;
    const near: XY[] = Number.isInteger(x) ? [[x - 1, Math.floor(y)], [x, Math.floor(y)]] : [[Math.floor(x), y - 1], [Math.floor(x), y]];
    if (near.some((c) => set.has(ckey(c)))) n++;
  }
  return n;
}

/** Move a wall (a segment or a stretch of one) `k` steps (k > 0 toward larger x for a vertical, larger y for a
 *  horizontal wall). */
export function moveWall(state: EditorState, ref: SegRef, k: number, ctx: Ctx): Outcome {
  return moveWalls(state, [ref], ref.axis === "v" ? k : 0, ref.axis === "h" ? k : 0, ctx);
}

/**
 * Move walls in one step: the vertical ones `kv` steps, the horizontal ones `kh` (k > 0 toward larger x or y). Each
 * wall's band (everything between its old line and its new one) goes to the room on its other side; the vertical walls
 * move first, then the horizontal ones, and within an axis the leading wall first, so parallel walls move as one; a
 * wall after the first is found again on the plan the earlier moves made (`refind`). Refused only where a band would
 * take a cell outside the outline (with that stop). Then a room in more parts than it had keeps its largest part(s)
 * (on a tie the part with more of its doors, then the first found) and each other part becomes a new room of its type,
 * the doors of the room now between that part and another room and the architect's furniture standing in it going with it; a
 * room left without cells is gone (its legend entry, its doors and its furniture with it); the doors settle.
 */
export function moveWalls(state: EditorState, refs: readonly SegRef[], kv: number, kh: number, ctx: Ctx): Outcome {
  const plan0 = state.plan;
  const m0 = aptMap(plan0);
  const segs0 = segmentsOf(m0, state.splits, aptKindOf(plan0, m0, piecesOf(m0)));
  const walls: { seg: Segment; stretch: boolean }[] = [];
  for (const ref of refs) {
    const w = resolveWall(segs0, ref);
    if (!w) return unchanged(state, "this wall is no longer there");
    if (!w.seg.movable) return unchanged(state, fixedWords(w.seg));
    if (!walls.some((x) => sameRef(x.seg, w.seg))) walls.push(w);
  }
  const kOf = (s: SegRef) => Math.trunc(s.axis === "v" ? kv : kh) || 0;
  const moving = walls.filter((w) => kOf(w.seg) !== 0);
  if (!moving.length) return unchanged(state);
  const G = ctx.brief.grid_m || G_DEFAULT;
  const words0 = roomWords(plan0);
  const order = [...moving].sort((a, b) =>
    a.seg.axis !== b.seg.axis ? (a.seg.axis === "v" ? -1 : 1) : kOf(a.seg) > 0 ? b.seg.line - a.seg.line : a.seg.line - b.seg.line,
  );
  let p = plan0;
  const swept: XY[] = [];
  for (const w of order) {
    const k = kOf(w.seg);
    let s: Segment | null = w.seg;
    let m = m0;
    if (p !== plan0) {
      m = aptMap(p);
      s = refind(segmentsOf(m, state.splits, aptKindOf(p, m, piecesOf(m))), w.seg, w.stretch);
      if (!s) return unchanged(state, `${between(words0, w.seg)} has no place to go`);
    }
    // the free-standing walls attached to this wall stretch with it (N3)
    const att = hasLists(p) ? attachedFree(segmentsOf(m, state.splits, aptKindOf(p, m, piecesOf(m))), s).filter((a) => !sameRef(a.seg, s)) : [];
    if (s.kind === "free") {
      // a free-standing wall: its sides move, no cell changes; it joins the first wall it lands on (N3, EDITOR2.md 4.2)
      const reach = freeReachOf(p, s, k > 0 ? 1 : -1, words0);
      if (Math.abs(k) > reach.k) return { ...unchanged(state, reach.stop.words), stop: reach.stop };
      p = stretchFree(shiftFree(p, s, k), att, s.line + k);
      continue;
    }
    const reach = reachOf(m, s, k > 0 ? 1 : -1, words0(k > 0 ? s.low : s.high));
    if (Math.abs(k) > reach.k) return { ...unchanged(state, reach.stop.words), stop: reach.stop };
    const to = k > 0 ? s.low : s.high;
    const on = new Set(doorsOnSegment(p, s));
    const axis = s.axis;
    const band = bandOf(s, k);
    swept.push(...band);
    p = setCells(p, band.map(([x, y]) => [x, y, to] as [number, number, string]));
    p = { ...p, doors: p.doors.map((d, i) => (on.has(i) ? { ...d, at: (axis === "v" ? [d.at[0] + k, d.at[1]] : [d.at[0], d.at[1] + k]) as XYg } : d)) };
    if (Array.isArray(p.open) && p.open.length) p = { ...p, open: shiftOpen(p.open as { at: number[] }[], s, k) };
    if (att.length) p = stretchFree(p, att, s.line + k);
  }
  // a room in more parts than it had: its largest part(s) keep it, each other part becomes a new room of its type
  const before = partsAll(m0);
  const m1 = aptMap(p);
  const made: Made[] = [];
  const present = new Set(m1.cells.filter((c) => c !== OUT));
  for (const r of roomOrder(p, present)) {
    const parts = partsCells(m1, r);
    const keep = Math.max(1, before.get(r) ?? 1);
    if (parts.length <= keep) continue;
    const ranked = parts.map((cells, i) => ({ cells, i, doors: doorSidesIn(p, r, cells) })).sort((a, b) => b.cells.length - a.cells.length || b.doors - a.doors || a.i - b.i);
    for (const part of ranked.slice(keep).sort((a, b) => a.i - b.i)) {
      const type = p.legend[r];
      const ch = freeChar(p, type);
      p = setCells({ ...p, legend: { ...p.legend, [ch]: type } }, part.cells.map(([x, y]) => [x, y, ch] as [number, number, string]));
      // the room's doors now wholly between the new room and another become the new room's
      const relabel = new Set<number>();
      for (const g of doorGroups(p)) {
        if (isEntranceFrom(g.from)) continue;
        const other = g.room === r ? g.from : g.from === r ? g.room : null;
        if (other !== null && other !== ch && holdsBetween(p, g.sides, ch, other)) g.idx.forEach((i) => relabel.add(i));
      }
      if (relabel.size) p = { ...p, doors: p.doors.map((x, i) => (relabel.has(i) ? { ...x, room: x.room === r ? ch : x.room, from: x.from === r ? ch : x.from } : x)) };
      // The architect's furniture of the room standing in the part goes with it
      const fr = furnitureRooms(p);
      if (fr && fr[r]) {
        const inPart = new Set(part.cells.map(ckey));
        const inNew = (pc: FPiece) => {
          const c = centreOf(pc);
          return inPart.has(ckey([Math.floor(c[0] / G), Math.floor(c[1] / G)]));
        };
        const moved = fr[r].filter(inNew);
        if (moved.length) p = withFurniture(p, { ...fr, [r]: fr[r].filter((pc) => !inNew(pc)), [ch]: moved });
      }
      made.push({ room: ch, from: r, cells: part.cells.length });
    }
  }
  const st = settleDoors(p, plan0, ctx.brief);
  p = st.plan;
  // rooms gone: their legend entries went with their cells (settleDoors), their furniture goes too
  const had = cellsOf(plan0);
  const gone = roomOrder(plan0, had.keys()).filter((r) => !(r in p.legend));
  const fr = furnitureRooms(p);
  if (fr && Object.keys(fr).some((r) => !(r in p.legend))) p = withFurniture(p, Object.fromEntries(Object.entries(fr).filter(([r]) => r in p.legend)));
  // N2: on a plan with lists, a part of a room the free-standing walls now close becomes a room (the identity rule), and
  // the lists re-read their rooms
  if (hasLists(p)) {
    const rec = closeRegions(p, swept, G);
    for (const [ch, from] of rec.created) made.push({ room: ch, from, cells: rec.plan.grid.join("").split(ch).length - 1 });
    p = normalise(rec.plan);
  }
  const now = roomWords(p);
  const notes: string[] = gone.map((r) => `${words0(r)} is gone`);
  for (const r of [...new Set(made.map((x) => x.from))]) {
    const mine = made.filter((x) => x.from === r);
    if (mine.length === 1) notes.push(`${words0(r)} is cut in two: its part of ${areaText(mine[0].cells * G * G)} is now ${now(mine[0].room)}`);
    else notes.push(`${words0(r)} is cut in ${partsWords(mine.length + 1)}: ${mine.map((x) => `${now(x.room)} (${areaText(x.cells * G * G)})`).join(" and ")} are new rooms`);
  }
  return { state: { plan: p, splits: keptSplits(p, state.splits) }, notes: [...notes, ...st.notes], changed: true, refused: null, stop: null, dropped: st.dropped, made, gone };
}

const between = (w: (r: string) => string, s: Segment) => `the wall between ${w(s.low)} and ${w(s.high)}`;

/** The wall the end `e` of free-standing wall `s`, moved `k` steps across itself, touches on map `m` (the plan before
 *  the move), in words, or null: a piece meeting the moved end other than the wall's own (EDITOR2.md 4.2). */
function touching(m: RegionMap, s: Segment, e: XY, k: number, words: (r: string) => string): string | null {
  const [X, Y] = s.axis === "v" ? [e[0] + k, e[1]] : [e[0], e[1] + k];
  const own = (axis: Axis, line: number, at: number) => k === 0 && axis === s.axis && line === s.line && at >= s.from && at < s.to;
  const cand: { axis: Axis; line: number; at: number; a: XY; b: XY }[] = [
    { axis: "v", line: X, at: Y, a: [X - 1, Y], b: [X, Y] },
    { axis: "v", line: X, at: Y - 1, a: [X - 1, Y - 1], b: [X, Y - 1] },
    { axis: "h", line: Y, at: X, a: [X, Y - 1], b: [X, Y] },
    { axis: "h", line: Y, at: X - 1, a: [X - 1, Y - 1], b: [X - 1, Y] },
  ];
  for (const c of cand) {
    if (own(c.axis, c.line, c.at)) continue;
    const has = c.axis === "v" ? hasV(m, c.line, c.at) : hasH(m, c.at, c.line);
    if (!has) continue;
    const la = regionAt(m, c.a[0], c.a[1]);
    const lb = regionAt(m, c.b[0], c.b[1]);
    return la === OUT || lb === OUT ? "the apartment's outline" : la === lb ? `the free-standing wall in ${words(la)}` : `the wall between ${words(la)} and ${words(lb)}`;
  }
  return null;
}

// ── what each step of a drag does (the detents of EDITOR2.md 3.1) ──

/** What the step to `k` does that the step before did not: the moving wall meets another (`meets`), a room is cut in
 *  two (`cut`) or gone (`gone`), a door is dropped (`door`), the entrance moves along its wall (`entrance`), a
 *  free-standing wall's end comes away from the wall it touched (`free`, N3). `what` reads after "one more step and"
 *  (the pause before it) and on its own (the step made); `more` says where the floor goes. */
export type MoveEvent = { k: number; kind: "meets" | "cut" | "gone" | "door" | "entrance" | "free"; what: string; more: string | null };
/** A drag's range one way (`dir`): the hard limit and why (the outline), the outcome of every step up to it (index
 *  k - 1), the events on the way and the detents (one step before each event). */
export type MoveRange = { dir: 1 | -1; hard: number; stop: Stop; outcomes: Outcome[]; events: MoveEvent[]; detents: number[] };

const doorKey = (d: DoorChange) => `${d.room}|${d.from}|${d.sides.map((s) => s.join(",")).join(";")}`;
const sidesKey = (plan: EditPlan) => entranceOf(plan).sides.map((s) => s.join(",")).sort().join(";");

/** The range of the walls `refs` of `axis` moved together `dir` (+1 toward larger x or y): every step up to the
 *  nearest outline made, and what each does. Walls of the other axis are left where they are. */
export function moveRange(state: EditorState, refs: readonly SegRef[], axis: Axis, dir: 1 | -1, ctx: Ctx): MoveRange {
  const plan0 = state.plan;
  const m0 = aptMap(plan0);
  const segs0 = segmentsOf(m0, state.splits, aptKindOf(plan0, m0, piecesOf(m0)));
  const words0 = roomWords(plan0);
  const walls = refs.map((r) => resolveWall(segs0, r)?.seg ?? null).filter((s): s is Segment => !!s && s.axis === axis && s.movable);
  let hard = walls.length ? Infinity : 0;
  let stop: Stop = { why: "fixed", region: "", row: null, words: "this wall does not move" };
  for (const s of walls) {
    const r = s.kind === "free" ? freeReachOf(plan0, s, dir, words0) : reachOf(m0, s, dir, words0(dir > 0 ? s.low : s.high));
    if (r.k < hard) {
      hard = r.k;
      stop = r.stop;
    }
  }
  if (!Number.isFinite(hard)) hard = 0;
  const G = ctx.brief.grid_m || G_DEFAULT;
  const outcomes: Outcome[] = [];
  const events: MoveEvent[] = [];
  let prev: { plan: EditPlan; made: Made[]; gone: string[]; dropped: DoorChange[] } = { plan: plan0, made: [], gone: [], dropped: [] };
  for (let k = 1; k <= hard; k++) {
    // as the step gives it (`ops.apply`): a door it moves loses a direction set by hand (AP60)
    const o = keepHand(plan0, moveWalls(state, walls, axis === "v" ? dir * k : 0, axis === "h" ? dir * k : 0, ctx));
    if (!o.changed) {
      hard = k - 1;
      stop = o.stop ?? { why: "outline", region: OUT, row: null, words: o.refused ?? "the wall stops here" };
      break;
    }
    outcomes.push(o);
    const now = roomWords(o.state.plan);
    // the wall meets another wall: in a row the cell this step takes (on the plan before it) was the last of its room
    // there, and past the new line (on the plan after it) lies another room or the outline; the rooms named as each plan
    // names them, the strips grouped by the room met
    const mPrev = aptMap(prev.plan);
    const mNow = aptMap(o.state.plan);
    const before = roomWords(prev.plan);
    const meets = new Map<string, { grow: string; beyond: string; strips: Map<string, number> }>();
    for (const s of walls) {
      const grow = dir > 0 ? s.low : s.high;
      const at = (m: RegionMap, i: number, r: number) => (s.axis === "v" ? regionAt(m, dir > 0 ? s.line + i : s.line - 1 - i, r) : regionAt(m, r, dir > 0 ? s.line + i : s.line - 1 - i));
      for (let r = s.from; r < s.to; r++) {
        const strip = at(mPrev, k - 1, r);
        const beyond = at(mNow, k, r);
        if (strip === beyond || strip === grow) continue;
        const key = `${grow}|${beyond}`;
        const e = meets.get(key) ?? { grow, beyond, strips: new Map<string, number>() };
        e.strips.set(strip, (e.strips.get(strip) ?? 0) + 1);
        meets.set(key, e);
      }
    }
    for (const e of meets.values()) {
      const to = e.beyond === OUT ? "the apartment's outline" : e.beyond === e.grow ? "itself" : now(e.beyond);
      const strips = [...e.strips].map(([r, n]) => `${before(r)}'s strip (${areaText(n * G * G)})`);
      events.push({ k, kind: "meets", what: `${words0(e.grow)} meets ${to}`, more: `${strips.join(" and ")} ${strips.length > 1 ? "go" : "goes"} to ${words0(e.grow)}` });
    }
    // a free-standing wall (N3, EDITOR2.md 4.2): it lands on a wall and joins it; an end comes away from the wall it
    // touched (from there it stands free)
    for (const s of walls) {
      if (s.kind !== "free") continue;
      if (k === hard && stop.why === "meets") events.push({ k, kind: "meets", what: stop.words.replace("joins", "meets"), more: "it joins that wall" });
      for (const e of endsOf(s)) {
        const was = touching(m0, s, e, dir * (k - 1), words0);
        if (was && !touching(m0, s, e, dir * k, words0)) events.push({ k, kind: "free", what: `the free-standing wall's end comes away from ${was}`, more: "it stands free there" });
      }
    }
    const made = o.made ?? [];
    for (const r of [...new Set(made.map((x) => x.from))]) {
      const n = made.filter((x) => x.from === r).length;
      if (n <= prev.made.filter((x) => x.from === r).length) continue;
      const last = made.filter((x) => x.from === r)[n - 1];
      events.push({ k, kind: "cut", what: `${words0(r)} is cut in ${n === 1 ? "two" : partsWords(n + 1)}`, more: `its part of ${areaText(last.cells * G * G)} becomes ${now(last.room)}` });
    }
    for (const r of o.gone ?? []) if (!prev.gone.includes(r)) events.push({ k, kind: "gone", what: `${words0(r)} is gone`, more: null });
    const was = new Set(prev.dropped.map(doorKey));
    for (const d of o.dropped ?? []) if (!was.has(doorKey(d))) events.push({ k, kind: "door", what: `${doorWords(plan0, d)} is dropped`, more: null });
    if (sidesKey(o.state.plan) !== sidesKey(prev.plan)) {
      const e = entranceOf(o.state.plan);
      const into = e.rooms[0];
      events.push({ k, kind: "entrance", what: `the entrance moves along its wall${into ? ` into ${now(into)}` : ""}`, more: null });
    }
    prev = { plan: o.state.plan, made, gone: o.gone ?? [], dropped: o.dropped ?? [] };
  }
  const detents = [...new Set(events.map((e) => e.k - 1))].sort((a, b) => a - b);
  return { dir, hard, stop, outcomes, events, detents };
}

// ── splits ──

/** The grid points along a segment where a split may go: strictly inside it, never strictly inside a door on it. */
export function splitPoints(plan: EditPlan, s: Segment): number[] {
  const doors = doorGroups(plan).filter((g) =>
    g.sides.every((at) => {
      const u = s.axis === "v" ? at[0] : at[1];
      return Math.abs(u - s.line) < 1e-9;
    }),
  );
  const spans = doors.map((g) => {
    const along = g.sides.map((at) => (s.axis === "v" ? at[1] : at[0]));
    return [Math.min(...along) - 0.5, Math.max(...along) + 0.5] as [number, number];
  });
  const out: number[] = [];
  for (let t = s.from + 1; t < s.to; t++) if (!spans.some(([lo, hi]) => lo < t - 1e-9 && t < hi - 1e-9)) out.push(t);
  return out;
}

/** Split a wall at the allowed grid point nearest to `at` (along the segment; the lower one on a tie). */
export function splitWall(state: EditorState, ref: SegRef, at: number): Outcome {
  const s = findSegment(segmentsOfState(state), ref);
  if (!s) return unchanged(state, "this wall is no longer there");
  if (!s.movable) return unchanged(state, fixedWords(s));
  let best: number | null = null;
  for (const t of splitPoints(state.plan, s)) if (best === null || Math.abs(t - at) < Math.abs(best - at) - 1e-9) best = t;
  if (best === null) return unchanged(state, "no place to split this wall (too short, or a door fills it)");
  const p: XY = s.axis === "v" ? [s.line, best] : [best, s.line];
  return { state: { plan: state.plan, splits: [...state.splits, p] }, notes: [], changed: true, refused: null };
}
