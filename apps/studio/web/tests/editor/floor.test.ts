// The floor model (src/studio/editor/floor.ts; EDITOR.md 1.1, 1.2, 2.8, 2.10; P4). On hand-made floors: only the walls
// between two apartments move, one segment even where the rooms behind them change; the limits by the shrinking
// apartment's rooms, by an apartment without a design and by an apartment that would fall into parts; the band's rooms
// on both sides with the shrinking plan's doors slid or dropped and its entrance moved along its wall; a split and the
// zig-zag; type and entrance compiled to the server's ops; replay and the steps the server refused; the carry of a
// mirrored apartment with the architect's furniture, an apartment moved back, a new ring that differs; a door's hinge and
// opening side set by hand (AP30) through a move, in world terms on the floor and in the carry (H083), kept while the
// door stays and dropped when it slides or the entrance moves (AP60, H150). On the fixture
// (fixtures/editor/floor.json, written by tests/integration/test_studio_editor_floor.py on T2-core option 0 with the
// fakes' designs): the segments and limits, every move compiled to the take found from the geometry, the apartments
// after the steps equal to the rings `subedit.apply` made, and the carry equal to the one made by hand that the server
// takes. Since P3 (H120) a plan's room lines and free-standing walls follow a moved wall or drop, named, into the carry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { EditPlan, Frame, Stretch } from "../../src/studio/editor/cells";
import {
  aptCells,
  aptMapOf,
  applyFloor,
  carryOf,
  changedApartments,
  dropRefused,
  floorLimits,
  floorSegments,
  hitFloor,
  localPlan,
  replayFloor,
  startFloor,
  unitCells,
} from "../../src/studio/editor/floor";
import type { FloorDesignIn, FloorIn, FloorOp, FloorSource, FloorState, FloorStep, HerPoint } from "../../src/studio/editor/floor";
import type { FPiece } from "../../src/studio/editor/furniture";
import { partsOf, planToWorld, regionAt, roundTo } from "../../src/studio/editor/grid";
import type { XY } from "../../src/studio/editor/grid";
import { piecesOf } from "../../src/studio/editor/segments";
import type { SegRef } from "../../src/studio/editor/segments";

const G = 0.625;
const ck = (c: readonly number[]) => `${c[0]},${c[1]}`;
const sortCells = (cs: readonly (readonly number[])[]) => cs.map((c) => [c[0], c[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

// ── hand-made floors ──

/** The outline of a set of cells (4-connected, no holes, no pinch) as her ring: counter-clockwise, closed, metres. */
function ringOf(cells: readonly XY[]): HerPoint[] {
  const has = new Set(cells.map(ck));
  const next = new Map<string, XY>();
  for (const [i, j] of cells) {
    if (!has.has(ck([i, j - 1]))) next.set(ck([i, j]), [i + 1, j]);
    if (!has.has(ck([i + 1, j]))) next.set(ck([i + 1, j]), [i + 1, j + 1]);
    if (!has.has(ck([i, j + 1]))) next.set(ck([i + 1, j + 1]), [i, j + 1]);
    if (!has.has(ck([i - 1, j]))) next.set(ck([i, j + 1]), [i, j]);
  }
  const start = [...cells].sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
  const out: XY[] = [[start[0], start[1]]];
  let p = next.get(ck(start))!;
  while (ck(p) !== ck(start)) {
    out.push(p);
    p = next.get(ck(p))!;
  }
  out.push([start[0], start[1]]);
  return out.map(([x, y]) => ({ x: x * G, y: y * G }));
}

/** A floor from rows (top first): each letter an apartment (her unit `u<letter>`, type 2r), `.` a core or the outside. */
function floorOf(rows: string[], floor = 0): { fl: FloorIn; cells: Record<string, XY[]> } {
  const H = rows.length;
  const cells: Record<string, XY[]> = {};
  rows.forEach((row, r) => Array.from(row).forEach((ch, i) => {
    if (ch === ".") return;
    (cells[ch] ??= []).push([i, H - 1 - r]);
  }));
  const units = Object.keys(cells).sort().map((a) => ({ id: `u${a}`, typeName: "2r", rings: [ringOf(cells[a])], entrance: null }));
  return { fl: { floor, units }, cells };
}

/** A design of an apartment from rows in world orientation (top first) over the apartment's box, `#` for cells of the
 *  box that are not the apartment's; the plan is written in the frame's grid (mirrored for sx or sy -1). Doors, the
 *  entrance wall and furniture: doors and the entrance wall in world grid units, furniture in plan metres. */
function designOf(id: string, cells: readonly XY[], worldRows: string[], opts: { sx?: 1 | -1; sy?: 1 | -1; doors?: { room: string; from: string; at: XY; hinge?: string; opens?: string }[]; wall?: Stretch[]; furniture?: Record<string, FPiece[]> } = {}): FloorDesignIn {
  const sx = opts.sx ?? 1;
  const sy = opts.sy ?? 1;
  const i0 = Math.min(...cells.map((c) => c[0]));
  const i1 = Math.max(...cells.map((c) => c[0]));
  const j0 = Math.min(...cells.map((c) => c[1]));
  const j1 = Math.max(...cells.map((c) => c[1]));
  const W = i1 - i0 + 1;
  const H = j1 - j0 + 1;
  assert.equal(worldRows.length, H);
  const frame: Frame = { sx, sy, ox: sx > 0 ? i0 * G : -(i1 + 1) * G, oy: sy > 0 ? j0 * G : -(j1 + 1) * G };
  // plan cell (x, y) <-> world cell (i, j)
  const wi = (x: number) => (sx > 0 ? i0 + x : i1 - x);
  const wj = (y: number) => (sy > 0 ? j0 + y : j1 - y);
  const charW = (i: number, j: number) => worldRows[j1 - j][i - i0];
  const grid: string[] = [];
  for (let y = H - 1; y >= 0; y--) {
    let row = "";
    for (let x = 0; x < W; x++) row += charW(wi(x), wj(y));
    grid.push(row);
  }
  const pu = (u: number) => (sx > 0 ? u - i0 : i1 + 1 - u);
  const pv = (v: number) => (sy > 0 ? v - j0 : j1 + 1 - v);
  // a door's details (AP30) are written as given, in the plan's terms
  const doors = (opts.doors ?? []).map((d) => ({ ...d, at: [pu(d.at[0]), pv(d.at[1])] as XY }));
  const wall = (opts.wall ?? []).map((st): Stretch => {
    const horizontal = st.side === "N" || st.side === "S";
    const [a, b] = horizontal ? [pu(st.from), pu(st.to)] : [pv(st.from), pv(st.to)];
    return { side: st.side, line: horizontal ? pv(st.line) : pu(st.line), from: Math.min(a, b), to: Math.max(a, b) };
  });
  const legendAll: Record<string, string> = { l: "Living room", b: "Bedroom", d: "Bedroom", w: "WC", t: "Bathroom", h: "Corridor", k: "Kitchen" };
  const legend: Record<string, string> = {};
  for (const ch of grid.join("")) if (ch !== "#" && !(ch in legend)) legend[ch] = legendAll[ch] ?? "Bedroom";
  const plan: EditPlan = { grid, legend, doors };
  if (opts.furniture) plan.furniture = { format: "stc-plan-furniture@1", rooms: opts.furniture };
  return { id: `J1/${id}/A`, plan, brief: { grid_m: G, canonical_frame: frame, entrance_wall: wall, entrance: null } };
}

// The main floor: A (4 x 4) beside B (4 x 4), C below both (8 x 1, no design); outside all round.
const MAIN = ["..........", ".AAAABBBB.", ".AAAABBBB.", ".AAAABBBB.", ".AAAABBBB.", ".CCCCCCCC.", ".........."];
const B_ROWS = ["hhhh", "wwhh", "wwtt", "dddd"];
const B_DOORS = [
  { room: "h", from: "entrance", at: [5.5, 6] as XY },
  { room: "h", from: "entrance", at: [6.5, 6] as XY },
  { room: "w", from: "h", at: [5.5, 5] as XY },
  { room: "w", from: "h", at: [6.5, 5] as XY },
  { room: "d", from: "w", at: [5.5, 3] as XY },
  { room: "t", from: "h", at: [7.5, 4] as XY },
];
function mainFloor(opts: { aSx?: 1 | -1; furniture?: Record<string, FPiece[]>; aDoor?: Record<string, string>; bDoors?: typeof B_DOORS } = {}): { src: FloorSource; state: FloorState } {
  const { fl, cells } = floorOf(MAIN);
  const designs = {
    A: designOf("A", cells.A, ["llll", "llll", "bbbb", "bbbb"], { sx: opts.aSx ?? 1, doors: [{ room: "b", from: "l", at: [2.5, 4], ...opts.aDoor }], furniture: opts.furniture }),
    B: designOf("B", cells.B, B_ROWS, { doors: opts.bDoors ?? B_DOORS, wall: [{ side: "N", line: 6, from: 5, to: 9 }] }),
  };
  const src: FloorSource = { floors: [fl], apartments: Object.keys(cells).map((a) => ({ id: a, floor: 0, unitId: `u${a}` })), designs };
  return { src, state: startFloor(src) };
}

const AB: SegRef = { axis: "v", line: 5, from: 2, to: 6 };
const AC: SegRef = { axis: "h", line: 2, from: 1, to: 5 };
const roomAt = (s: FloorState, i: number, j: number) => regionAt(s.floors[0].rooms, i, j).replace("\u0001", "/");
const move = (wall: SegRef, k: number, floor = 0): FloorStep => ({ op: "move", floor, wall, k });

test("a floor's segments: only the walls between two apartments move, one segment even where the rooms behind it change", () => {
  const { state } = mainFloor();
  const segs = floorSegments(state, 0);
  const movable = segs.filter((s) => s.movable).map((s) => `${s.id} ${s.low}|${s.high}`).sort();
  assert.deepEqual(movable, ["h2:1-5 C|A", "h2:5-9 C|B", "v5:2-6 A|B"]);
  assert.ok(segs.filter((s) => !s.movable).every((s) => s.kind === "fixed" && (s.low === "#" || s.high === "#")));
  // every piece of the map of apartments lies in exactly one segment
  const m = aptMapOf(state.floors[0].rooms);
  for (const p of piecesOf(m)) assert.equal(segs.filter((s) => s.axis === p.axis && s.line === p.line && s.from <= p.at && p.at < s.to).length, 1);
  // the rooms of A and B change along the wall (l and b; h, w and d): still one segment
  assert.deepEqual([2, 3, 4, 5].map((j) => roomAt(state, 4, j)), ["A/b", "A/b", "A/l", "A/l"]);
  assert.deepEqual([2, 3, 4, 5].map((j) => roomAt(state, 5, j)), ["B/d", "B/w", "B/w", "B/h"]);
  assert.equal(roomAt(state, 3, 1), "C/");
  // a fixed wall says why
  const fixed = segs.find((s) => !s.movable)!;
  const r = applyFloor(state, move(fixed, 1));
  assert.equal(r.refused, "fixed: the building's outline, a core or a corridor");
  assert.equal(r.op, null);
  assert.equal(floorLimits(state, 0, fixed).plus.stop.why, "fixed");
  // the hit test in world metres
  assert.equal(hitFloor(state, 0, [5 * G + 0.05, 3.3 * G], 0.1)!.seg.id, "v5:2-6");
  assert.equal(hitFloor(state, 0, [5 * G + 0.3, 3.3 * G], 0.1), null);
});

test("the limits by the shrinking apartment's rooms and by an apartment without a design", () => {
  const { state } = mainFloor();
  const segs = floorSegments(state, 0);
  const ab = floorLimits(state, 0, segs.find((s) => s.id === "v5:2-6")!);
  assert.equal(ab.plus.k, 1);
  assert.equal(ab.plus.stop.words, "the WC of B would be one grid step (0.625 m) wide");
  assert.equal(ab.minus.k, 3);
  assert.equal(ab.minus.stop.words, "the bedroom of A would be one grid step (0.625 m) wide");
  const ac = floorLimits(state, 0, segs.find((s) => s.id === "h2:1-5")!);
  assert.deepEqual([ac.minus.k, ac.minus.stop.words], [0, "C would be one grid step (0.625 m) wide"]);
  assert.deepEqual([ac.plus.k, ac.plus.stop.words], [1, "the bedroom of A would be one grid step (0.625 m) wide"]);
  // beyond the limit: refused with the reason, nothing compiled
  const r = applyFloor(state, move(AB, 2));
  assert.equal(r.refused, "the WC of B would be one grid step (0.625 m) wide");
  assert.equal(r.stop!.row, 3);
  assert.equal(r.op, null);
  assert.equal(applyFloor(state, move(AC, -1)).refused, "C would be one grid step (0.625 m) wide");
});

test("no room and no apartment gets more parts: the living room of A, or A itself, would fall into two parts", () => {
  const rows = ["......", "..AD..", ".AABB.", ".AABB.", ".AABB.", "......"];
  const { fl, cells } = floorOf(rows);
  const apartments = Object.keys(cells).map((a) => ({ id: a, floor: 0, unitId: `u${a}` }));
  const wall: SegRef = { axis: "v", line: 3, from: 1, to: 4 };
  for (const [top, words] of [["l", "the living room of A would fall into two parts"], ["w", "A would fall into two parts"]] as const) {
    const A = designOf("A", cells.A, [`#${top}`, "ll", "ll", "ll"]);
    const state = startFloor({ floors: [fl], apartments, designs: { A } });
    const seg = floorSegments(state, 0).find((s) => s.id === "v3:1-4")!;
    assert.deepEqual([seg.low, seg.high, seg.movable], ["A", "B", true]);
    const lim = floorLimits(state, 0, seg);
    assert.equal(lim.minus.k, 0, top);
    assert.equal(lim.minus.stop.words, words);
    assert.equal(applyFloor(state, move(wall, -1)).refused, words);
    assert.equal(lim.plus.k, 1, "B has no design: it keeps one cell");
    assert.equal(lim.plus.stop.words, "B would be one grid step (0.625 m) wide");
  }
});

test("the band: the growing rooms take it row by row, the shrinking plan's doors slide or drop, its entrance moves along its wall", () => {
  const { state } = mainFloor();
  const r = applyFloor(state, move(AB, 1));
  assert.equal(r.refused, null);
  assert.deepEqual(r.op, { op: "take", floor: 0, unit: "uA", cells: [[5, 2], [5, 3], [5, 4], [5, 5]] });
  const s = r.state;
  assert.deepEqual([2, 3, 4, 5].map((j) => roomAt(s, 5, j)), ["A/b", "A/b", "A/l", "A/l"]);
  assert.deepEqual([2, 3, 4, 5].map((j) => roomAt(s, 6, j)), ["B/d", "B/w", "B/w", "B/h"]);
  assert.equal(aptCells(s.floors[0].rooms, "A").length, 20);
  assert.equal(aptCells(s.floors[0].rooms, "B").length, 12);
  const doors = s.plans.B.doors.map((d) => `${d.from}>${d.room}@${d.at.join(",")}`).sort();
  assert.deepEqual(doors, ["entrance>h@6.5,6", "entrance>h@7.5,6", "h>t@7.5,4", "w>d@6.5,3"]);
  assert.deepEqual(r.notes, ["B: the door between the corridor and the wc dropped: no room left for it", "B: the entrance moved along the entrance wall into the corridor"]);
  assert.deepEqual(s.plans.A.doors, state.plans.A.doors, "A's doors stay");
  assert.equal(partsOf(aptMapOf(s.floors[0].rooms), "B"), 1);
  // the plans as the page draws and edits them (a grid of their own aligned to the floor)
  const lp = localPlan(s, s.floors[0].rooms, "B");
  assert.deepEqual(lp.plan.grid, ["hhh", "whh", "wtt", "ddd"]);
  assert.deepEqual(lp.brief.canonical_frame, { sx: 1, sy: 1, ox: 6 * G, oy: 2 * G });
  assert.deepEqual(changedApartments(state, s), ["A", "B"]);
});

test("a split puts a junction in an apartment wall; moving a part makes the zig-zag and takes only its rows", () => {
  const { state } = mainFloor();
  const sp = applyFloor(state, { op: "split", floor: 0, wall: AB, at: 3.6 });
  assert.equal(sp.op, null);
  assert.deepEqual(sp.state.splits["0"], [[5, 4]]);
  const parts = floorSegments(sp.state, 0).filter((s) => s.movable && s.axis === "v").map((s) => s.id);
  assert.deepEqual(parts.sort(), ["v5:2-4", "v5:4-6"]);
  const r = applyFloor(sp.state, move({ axis: "v", line: 5, from: 2, to: 4 }, 1));
  assert.deepEqual(r.op, { op: "take", floor: 0, unit: "uA", cells: [[5, 2], [5, 3]] });
  const ids = floorSegments(r.state, 0).filter((s) => s.movable).map((s) => s.id).sort();
  assert.deepEqual(ids, ["h2:1-6", "h2:6-9", "h4:5-6", "v5:4-6", "v6:2-4"]);
  assert.deepEqual(r.state.splits["0"], [], "the split is a real corner now");
  assert.equal(applyFloor(state, { op: "split", floor: 0, wall: { axis: "v", line: 5, from: 2, to: 3 }, at: 2 }).refused, "this wall is no longer there");
});

test("type and entrance compile to the server's ops; the same type or place again changes nothing", () => {
  const { state } = mainFloor();
  const t = applyFloor(state, { op: "type", apartment: "C", type: "3r" });
  assert.deepEqual(t.op, { op: "type", floor: 0, unit: "uC", type: "3r" });
  assert.equal(applyFloor(t.state, { op: "type", apartment: "C", type: "3r" }).refused, "C is a 3r already");
  assert.equal(applyFloor(state, { op: "type", apartment: "C", type: "2r" }).changed, false);
  const at: [XY, XY] = [[6.25, 3.75], [5, 3.75]];
  const e = applyFloor(state, { op: "entrance", apartment: "B", at });
  assert.deepEqual(e.op, { op: "entrance", floor: 0, unit: "uB", at });
  assert.equal(applyFloor(e.state, { op: "entrance", apartment: "B", at: [at[1], at[0]] }).refused, "the entrance of B is there already");
  assert.equal(applyFloor(state, { op: "type", apartment: "Z", type: "3r" }).refused, "no apartment Z");
});

test("replay compiles the steps in order; a step the server refused is dropped, and the steps that then no longer apply", () => {
  const { state } = mainFloor();
  const steps: FloorStep[] = [move(AB, 1), { op: "type", apartment: "C", type: "3r" }, move({ axis: "v", line: 6, from: 2, to: 6 }, -1)];
  const r = replayFloor(state, steps);
  assert.deepEqual(r.refused, []);
  assert.deepEqual(r.ops.map((o: FloorOp) => o.op), ["take", "type", "take"]);
  assert.deepEqual(r.opStep, [0, 1, 2]);
  assert.deepEqual(changedApartments(state, r.state), [], "moved and moved back");
  assert.deepEqual(carryOf(state, r.state).carry, {}, "an outline as it was carries nothing");
  const d = dropRefused(state, steps, [0], { 0: "B would have no wall of 2 cells to the core or a corridor left" });
  assert.deepEqual(d.steps, [steps[1]], "the type stays; the move back no longer applies");
  assert.deepEqual(d.dropped.map((x) => [x.step, x.why]), [[steps[0], "B would have no wall of 2 cells to the core or a corridor left"], [steps[2], "this wall is no longer there"]]);
  assert.deepEqual(replayFloor(state, d.steps).ops, [{ op: "type", floor: 0, unit: "uC", type: "3r" }]);
});

test("the carry of a mirrored apartment: world cells and doors, the architect's furniture where it stood; a new ring that differs is not carried", () => {
  const piece: FPiece = { name: "Table", lines: [{ closed: true, points: [[0.3, 1.4], [1.1, 1.4], [1.1, 2.0], [0.3, 2.0]] }] };
  const { state, src } = mainFloor({ aSx: -1, furniture: { l: [piece] } });
  const fA = src.designs!.A!.brief.canonical_frame!;
  assert.equal(fA.sx, -1);
  // the plan is written mirrored: its first column is the world's right column of A; its door, automatic (AP60), carries
  // no details on the floor: its direction is derived where it is drawn
  assert.deepEqual(src.designs!.A!.plan.grid, ["llll", "llll", "bbbb", "bbbb"]);
  assert.deepEqual(state.plans.A.doors, [{ room: "b", from: "l", at: [2.5, 4] }]);
  const r = replayFloor(state, [move(AB, 1)]);
  const c = carryOf(state, r.state);
  assert.deepEqual(Object.keys(c.carry).sort(), ["A", "B"]);
  const a = c.carry.A;
  assert.equal(a.from, "J1/A/A");
  assert.deepEqual(a.legend, { l: "Living room", b: "Bedroom" });
  const want: [number, number, string][] = [];
  for (let i = 1; i <= 5; i++) for (let j = 2; j <= 5; j++) want.push([i, j, j >= 4 ? "l" : "b"]);
  assert.deepEqual(a.cells, want);
  assert.deepEqual(a.doors, [{ room: "b", from: "l", at: [2.5 * G, 4 * G] }]);
  assert.deepEqual(a.furniture, { format: "stc-plan-furniture@1", rooms: { l: [{ name: "Table", lines: [{ closed: true, points: piece.lines[0].points.map((q) => planToWorld(fA, q).map((v) => roundTo(v, 3)) as XY) }] }] } });
  assert.deepEqual(a.furniture!.rooms.l[0].lines[0].points[0], [2.825, 2.65], "the piece stays where it stood in the building");
  const b = c.carry.B;
  assert.deepEqual(b.doors, [
    { room: "d", from: "w", at: [4.0625, 1.875] },
    { room: "t", from: "h", at: [4.6875, 2.5] },
    { room: "h", from: "entrance", at: [4.0625, 3.75] },
    { room: "h", from: "entrance", at: [4.6875, 3.75] },
  ]);
  assert.deepEqual(b.cells.map((x) => x[2]).join(""), "dwwhdthhdthh", "by i, then j: B after losing its west column");
  assert.deepEqual(c.notCarried, []);
  // the server's preview gives B a ring one cell short: B is not carried, A is
  const { fl } = floorOf(MAIN);
  const short = sortCells(aptCells(r.state.floors[0].rooms, "B")).slice(1) as XY[];
  const movedA = aptCells(r.state.floors[0].rooms, "A");
  const pv: FloorIn = { floor: 0, units: fl.units.map((u) => (u.id === "uB" ? { ...u, rings: [ringOf(short)] } : u.id === "uA" ? { ...u, rings: [ringOf(movedA)] } : u)) };
  const c2 = carryOf(state, r.state, [pv]);
  assert.deepEqual(c2.notCarried, [{ apartment: "B", why: "its new outline is not the moved cells (an edge off the 0.625 m grid)" }]);
  assert.deepEqual(Object.keys(c2.carry), ["A"]);
});

test("a door's direction set by hand through a walls move: kept while the door stays, dropped when it slides or the entrance moves (AP60), in world terms", () => {
  // B (frame +1 +1): the door from the wc into the bedroom (slides from x 5..6 to 6..7) hinged high and opening into
  // the wc; the wc's door from the corridor (dropped: the band takes its cells) hinged high; the bathroom's door (stays)
  // opening into the corridor; the entrance (moves along its wall) hinged high and opening out. A mirrored (sx -1): its
  // door hinged at the plan's high end, which is the world's low end, and opening into the living room. Set by hand:
  // both details held, in world terms; "-" below: automatic (neither held)
  const bDoors = B_DOORS.map((d) =>
    d.from === "entrance" ? { ...d, hinge: "high", opens: "from" } : d.room === "d" ? { ...d, hinge: "high", opens: "from" } : d.room === "w" ? { ...d, hinge: "high" } : d.room === "t" ? { ...d, opens: "from" } : d,
  );
  const { state, src } = mainFloor({ aSx: -1, aDoor: { hinge: "high", opens: "from" }, bDoors: bDoors as typeof B_DOORS });
  assert.equal(src.designs!.A!.brief.canonical_frame!.sx, -1);
  assert.deepEqual(state.plans.A.doors, [{ room: "b", from: "l", at: [2.5, 4], hinge: "low", opens: "from" }], "the plan's high end is the world's low end");
  const key = (d: { room: string; from: string; at: readonly number[]; hinge?: string; opens?: string }) => `${d.from}>${d.room}@${d.at.join(",")}|${d.hinge ?? "-"}|${d.opens ?? "-"}`;
  assert.deepEqual(state.plans.B.doors.map(key).sort(), [
    "entrance>h@5.5,6|high|from", "entrance>h@6.5,6|high|from", "h>t@7.5,4|low|from", "h>w@5.5,5|high|room", "h>w@6.5,5|high|room", "w>d@5.5,3|high|from",
  ], "an old plan's single detail: set by hand, the other its old default");
  const r = applyFloor(state, move(AB, 1));
  assert.equal(r.refused, null);
  const s = r.state;
  assert.deepEqual(s.plans.B.doors.map(key).sort(), ["entrance>h@6.5,6|-|-", "entrance>h@7.5,6|-|-", "h>t@7.5,4|low|from", "w>d@6.5,3|-|-"],
    "the door that stayed keeps its direction; the slid door and the moved entrance are automatic again; the dropped door's go with it");
  assert.deepEqual(s.plans.A.doors, state.plans.A.doors);
  // the plan as the page draws it outside (a grid of its own, aligned to the world) holds them as they are
  const lp = localPlan(s, s.floors[0].rooms, "B");
  assert.deepEqual(lp.plan.doors.map(key).sort(), ["entrance>h@0.5,4|-|-", "entrance>h@1.5,4|-|-", "h>t@1.5,2|low|from", "w>d@0.5,1|-|-"]);
  // the carry: world metres, a hand-set direction in world terms (both details), none where automatic
  const c = carryOf(state, s).carry;
  assert.deepEqual(c.A.doors, [{ room: "b", from: "l", at: [2.5 * G, 4 * G], hinge: "low", opens: "from" }]);
  assert.deepEqual([...c.B.doors].sort((x, y) => key(x).localeCompare(key(y))), [
    { room: "h", from: "entrance", at: [6.5 * G, 6 * G] },
    { room: "h", from: "entrance", at: [7.5 * G, 6 * G] },
    { room: "t", from: "h", at: [7.5 * G, 4 * G], hinge: "low", opens: "from" },
    { room: "d", from: "w", at: [6.5 * G, 3 * G] },
  ]);
  // the same design without details: nothing written
  const plain = carryOf(mainFloor().state, applyFloor(mainFloor().state, move(AB, 1)).state).carry;
  assert.ok([...plain.A.doors, ...plain.B.doors].every((d) => !("hinge" in d) && !("opens" in d)));
});

test("a design whose frame is off the 0.625 m lattice is not on the map and not carried", () => {
  const { fl, cells } = floorOf(MAIN);
  const A = designOf("A", cells.A, ["llll", "llll", "bbbb", "bbbb"]);
  A.brief = { ...A.brief, canonical_frame: { ...A.brief.canonical_frame!, ox: A.brief.canonical_frame!.ox + 0.3 } };
  const state = startFloor({ floors: [fl], apartments: Object.keys(cells).map((a) => ({ id: a, floor: 0, unitId: `u${a}` })), designs: { A } });
  assert.equal(state.plans.A.off, "its plan is not on the floor's 0.625 m grid");
  assert.equal(roomAt(state, 2, 2), "A/");
  const r = replayFloor(state, [move(AB, -1)]);
  assert.deepEqual(carryOf(state, r.state).notCarried, [{ apartment: "A", why: "its plan is not on the floor's 0.625 m grid" }]);
});

// ── the fixture: T2-core option 0 with the fakes' designs ──

type Lim = { k: number; why: string; region: string; row: number | null; words: string; server: string[] | null };
type SegRow = { wall: SegRef; low: string; high: string; kind: string; movable: boolean; plus: Lim | null; minus: Lim | null };
type FxCase = {
  id: string;
  steps: FloorStep[];
  take: FloorOp[];
  problems: { op: number; why: string }[];
  rings: Record<string, { id: string; rings: HerPoint[][] }[]>;
  cells: Record<string, [number, number][]>;
  carry: Record<string, unknown>;
  stuck: string[];
  moved: string[];
};
const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "editor", "floor.json"), "utf8")) as {
  source: FloorSource;
  segments: Record<string, SegRow[]>;
  cases: FxCase[];
};

test("the fixture: three floors, 20 apartment walls, ten cases on T2-core option 0", () => {
  assert.equal(fx.source.floors.length, 3);
  // the walls two apartments share on T2-core option 0 (the old test building had 22): pinned from the segments the page derived
  assert.equal(Object.values(fx.segments).flat().filter((s) => s.movable).length, 20);
  assert.equal(fx.cases.length, 10);
});

test("on T2-core the segments and their limits are the fixture's; only apartment walls move", () => {
  const start = startFloor(fx.source);
  for (const [f, rows] of Object.entries(fx.segments)) {
    const segs = floorSegments(start, Number(f));
    assert.equal(segs.length, rows.length, f);
    segs.forEach((s, n) => {
      const row = rows[n];
      assert.deepEqual({ wall: { axis: s.axis, line: s.line, from: s.from, to: s.to }, low: s.low, high: s.high, kind: s.kind, movable: s.movable }, { wall: row.wall, low: row.low, high: row.high, kind: row.kind, movable: row.movable });
      assert.equal(s.movable, s.kind === "apartment");
      if (!s.movable) return;
      const l = floorLimits(start, Number(f), s);
      for (const [mine, theirs] of [[l.plus, row.plus!], [l.minus, row.minus!]] as const) assert.deepEqual([mine.k, mine.stop.why, mine.stop.words], [theirs.k, theirs.why, theirs.words], `${f} ${s.id}`);
    });
  }
});

test("on T2-core every move compiles to the take found from the geometry", () => {
  const start = startFloor(fx.source);
  let takes = 0;
  for (const c of fx.cases) {
    const r = replayFloor(start, c.steps);
    assert.deepEqual(r.refused, [], c.id);
    assert.equal(r.ops.length, c.take.length, c.id);
    r.ops.forEach((op, n) => {
      const want = c.take[n];
      if (op.op === "take" && want.op === "take") {
        takes++;
        assert.deepEqual({ ...op, cells: sortCells(op.cells) }, { ...want, cells: sortCells(want.cells) }, c.id);
      } else assert.deepEqual(op, want, c.id);
    });
  }
  assert.equal(takes, 12);
});

test("on T2-core the apartments after the steps are the rings subedit.apply made (the refused step dropped)", () => {
  const start = startFloor(fx.source);
  for (const c of fx.cases) {
    const why = Object.fromEntries(c.problems.map((p) => [p.op, p.why]));
    const kept = dropRefused(start, c.steps, c.problems.map((p) => p.op), why);
    assert.equal(kept.dropped.length, c.problems.length, c.id);
    const r = replayFloor(start, kept.steps);
    for (const [f, units] of Object.entries(c.rings))
      for (const u of units) {
        const apt = fx.source.apartments.find((a) => a.floor === Number(f) && a.unitId === u.id)!.id;
        const mine = sortCells(aptCells(floorMapOrThrow(r.state, Number(f)), apt));
        assert.deepEqual(mine, c.cells[apt], `${c.id}: ${apt}`);
        assert.deepEqual(sortCells(unitCells(u, G)), c.cells[apt], `${c.id}: ${apt}'s ring read by the page`);
      }
    const carried = carryOf(start, r.state);
    assert.deepEqual(carried.carry, c.carry, c.id);
    assert.deepEqual(carried.notCarried, [], c.id);
  }
});

test("on T2-core the page names the entrances the band moved", () => {
  const start = startFloor(fx.source);
  for (const c of fx.cases) {
    let state = start;
    const notes: string[] = [];
    for (const st of c.steps) {
      const r = applyFloor(state, st);
      notes.push(...r.notes);
      state = r.state;
    }
    if (c.problems.length) continue;
    const moved = [...new Set(notes.filter((n) => / the entrance moved along the entrance wall/.test(n)).map((n) => n.split(":")[0]))].sort();
    assert.deepEqual(moved, c.moved, c.id);
    assert.deepEqual(c.stuck, [], c.id);
  }
  // the case whose band moves the shrinking apartment's entrance: on T2-core F1-01 taking two columns of F1-02 (on the
  // old building the dense plan's F1-07 taking three columns of F1-06)
  const withMove = fx.cases.filter((c) => c.moved.length);
  assert.deepEqual(withMove.map((c) => [c.id, c.moved]), [["F1-01 (sy -1) takes two columns of F1-02", ["F1-02"]]]);
  const r = replayFloor(start, withMove[0].steps);
  assert.deepEqual(r.notes, ["F1-02: the entrance moved along the entrance wall into the living room, now 2 sides wide"]);
});

function floorMapOrThrow(state: FloorState, floor: number) {
  const fm = state.floors.find((x) => x.floor === floor);
  if (!fm) throw new Error(`no floor ${floor}`);
  return fm.rooms;
}


// ── drawing format 2 on the floor (P3 of docs/open_walls.md, H120): room lines and free-standing walls ──

/** The main floor with lists: in A a room line between the bedroom and the living room and a free-standing wall in the
 *  living room, each one side next to the wall to B (world (4.5, 4) and (4.5, 5)); in B a free-standing wall in the WC in
 *  B's west column (world (5.5, 4)), the column A takes when the wall moves +1. */
function listsFloor(): { src: FloorSource; state: FloorState } {
  const { src } = mainFloor();
  const a = src.designs!.A!;
  const b = src.designs!.B!;
  const designs = {
    A: { ...a, plan: { ...a.plan, open: [{ rooms: ["b", "l"], at: [3.5, 2] }], walls: [{ room: "l", at: [3.5, 3] }] } },
    B: { ...b, plan: { ...b.plan, walls: [{ room: "w", at: [0.5, 2] }] } },
  };
  const s2: FloorSource = { ...src, designs };
  return { src: s2, state: startFloor(s2) };
}

test("format 2 on the floor: a room line and a free wall meeting the moved wall follow it; a piece in the band B loses is dropped, named", () => {
  const { state } = listsFloor();
  assert.deepEqual(state.plans.A.open, [{ rooms: ["b", "l"], at: [4.5, 4] }]);
  assert.deepEqual(state.plans.A.walls, [{ room: "l", at: [4.5, 5] }]);
  assert.deepEqual(state.plans.B.walls, [{ room: "w", at: [5.5, 4] }]);
  // the local plans hold them (the walls editor draws them)
  const lp = localPlan(state, state.floors[0].rooms, "A");
  assert.deepEqual([lp.plan.open, lp.plan.walls], [[{ rooms: ["b", "l"], at: [3.5, 2] }], [{ room: "l", at: [3.5, 3] }]]);
  const r = applyFloor(state, move(AB, 1));
  assert.equal(r.refused, null);
  const s = r.state;
  assert.deepEqual(s.plans.A.open, [{ rooms: ["b", "l"], at: [4.5, 4] }, { rooms: ["b", "l"], at: [5.5, 4] }], "the room line follows into the band");
  assert.deepEqual(s.plans.A.walls, [{ room: "l", at: [4.5, 5] }, { room: "l", at: [5.5, 5] }], "the free wall follows to the moved wall");
  assert.deepEqual(s.plans.B.walls, [], "B's free wall lay in the column A took");
  for (const x of [
    "A: the room line between the bedroom and the living room follows the moved wall (0.63 m longer)",
    "A: the free-standing wall in the living room follows the moved wall (0.63 m longer)",
    "B: the free-standing wall in the wc dropped: no place left for it",
  ]) assert.ok(r.notes.includes(x), `${x}\n${r.notes.join("\n")}`);
  // moved back: A's band goes to B again, A's pieces there are dropped (shorter), B takes none (its column had none)
  const back = applyFloor(s, move({ axis: "v", line: 6, from: 2, to: 6 }, -1));
  assert.equal(back.refused, null);
  assert.deepEqual(back.state.plans.A.open, state.plans.A.open);
  assert.deepEqual(back.state.plans.A.walls, state.plans.A.walls);
  assert.ok(back.notes.includes("A: the room line between the bedroom and the living room is 0.63 m shorter: its piece where the wall moved dropped"), back.notes.join("\n"));
  // the carry: the lists at their side's midpoint in world metres, and the words of what they did since the start
  const c = carryOf(state, s);
  assert.deepEqual(c.carry.A.open, [{ rooms: ["b", "l"], at: [4.5 * G, 4 * G] }, { rooms: ["b", "l"], at: [5.5 * G, 4 * G] }]);
  assert.deepEqual(c.carry.A.walls, [{ room: "l", at: [4.5 * G, 5 * G] }, { room: "l", at: [5.5 * G, 5 * G] }]);
  assert.deepEqual(c.carry.A.notes, ["the room line between the bedroom and the living room follows the moved wall (0.63 m longer)",
    "the free-standing wall in the living room follows the moved wall (0.63 m longer)"]);
  assert.equal(c.carry.B.walls, undefined);
  assert.deepEqual(c.carry.B.notes, ["the free-standing wall in the wc dropped: no place left for it"]);
  // a plan without lists carries none and no notes (as before)
  const plain = carryOf(mainFloor().state, applyFloor(mainFloor().state, move(AB, 1)).state);
  assert.ok(!("open" in plain.carry.A) && !("walls" in plain.carry.A) && !("notes" in plain.carry.A));
});
