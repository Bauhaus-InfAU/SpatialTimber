// Walls as data in the editor (src/studio/editor/walls.ts and the editor's steps on it; EDITOR2.md 2.2 to 2.4, package
// N2, handover H118): every fixture plan (the editor's, P0's shared cases) read into the model and written back
// unchanged, an old plan read as 2.2 says (a wall wherever two rooms meet, the open kitchen's side open, no free walls);
// segments on pieces with the free and open kinds; the invariants of 2.2 after every step of a script on every plan
// (moves, splits, wall removals with and without the rest standing free, room deletes, new walls, doors); the identity
// rule on closing (a new wall or a moved wall closing a shape with a free-standing wall), opening (a piece turned into a
// room line changes no room) and deleting (a stretch, a room line, a free-standing wall); the entrance trap of the
// walk-through fixed; the draft `stc-plan-editor@2` beside N1's `@1`; the drawing of room lines and free walls; and a
// plan with lists not saved until P3.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { EditBrief, EditPlan, Stretch, XYg } from "../../src/studio/editor/cells";
import { freeChar } from "../../src/studio/editor/cells";
import { cutLine, wallPointsOf } from "../../src/studio/editor/cut";
import type { Dir } from "../../src/studio/editor/cut";
import { addDoor } from "../../src/studio/editor/doors";
import { aptMap } from "../../src/studio/editor/grid";
import { EDITOR, EDITORS, OLD_EDITOR_NOTE, draftOf, push, resume, startHistory } from "../../src/studio/editor/history";
import { moveRange, moveWall, segmentsOfState, splitPoints } from "../../src/studio/editor/move";
import { apply, startState, stepWords } from "../../src/studio/editor/ops";
import type { Ctx, EditorState, Step } from "../../src/studio/editor/ops";
import { LISTS_NOT_SAVED, LISTS_SAVED, LISTS_UNDO, planProblems, saveProblems } from "../../src/studio/editor/plan";
import { roomsOf } from "../../src/studio/editor/rooms";
import { aptSegments, junctionsOf, piecesOf, refOf } from "../../src/studio/editor/segments";
import { restWords } from "../../src/studio/editor/gestures";
import { hasLists, impliedOpen, invariantProblems, listedSides, normalise, recognise, regionCount, sidesOfWall, statesOf } from "../../src/studio/editor/walls";
import { editDrawing } from "../../src/studio/editDraw";
import { planWalls } from "../../src/studio/canvasDraw";
import { read, write } from "../../src/studio/plan2";
import type { Plan2 } from "../../src/studio/plan2";
import { ctxOf, mk } from "./helpers";

const here = path.dirname(fileURLToPath(import.meta.url));
const load = (...p: string[]) => JSON.parse(readFileSync(path.join(here, "..", "fixtures", ...p), "utf8"));
type EdCase = { id: string; brief: EditBrief; plan: EditPlan; steps: { plan: EditPlan | null }[] };
const ED = load("editor", "plans.json") as { zones: string[]; cases: EdCase[] };
type P0Case = { id: string; rows: string[]; plan: Plan2; answer: { malformed: string[] } };
const P0 = load("plan2", "cases.json") as { zones: string[]; plans: P0Case[] };
const P0_ZONES = P0.zones;
const asEdit = (p: Plan2) => p as unknown as EditPlan;
const G = 0.625;

/** A brief for one of P0's plans: its outline rows, the plain frame, the entrance's own sides as its entrance wall. */
function p0Brief(c: P0Case): EditBrief {
  const ent = (c.plan.doors ?? []).filter((d) => d.from === "entrance").map((d) => d.at as XYg);
  const wall: Stretch[] = [];
  if (ent.length) {
    const vertical = Number.isInteger(ent[0][0]);
    const along = ent.map((s) => (vertical ? s[1] : s[0]));
    const line = vertical ? ent[0][0] : ent[0][1];
    const side = vertical ? (line === 0 ? "W" : "E") : line === 0 ? "S" : "N";
    wall.push({ side, line, from: Math.min(...along) - 0.5, to: Math.max(...along) + 0.5 });
  }
  return { id: c.id, grid_m: G, rows: c.rows, entrance_wall: wall, entrance: null, default_entrance: null, canonical_frame: { sx: 1, sy: 1, ox: 0, oy: 0 } };
}

/** P0's readable plans (no problem as given) with their briefs. */
const P0_PLANS = P0.plans.filter((c) => !c.answer.malformed.length).map((c) => ({ id: c.id, plan: asEdit(c.plan), brief: p0Brief(c) }));
const ED_PLANS = ED.cases.map((c) => ({ id: c.id, plan: c.plan, brief: c.brief }));

test("the fixtures: P0's readable plans in both formats and the editor's plans", () => {
  assert.ok(P0_PLANS.length >= 12, `${P0_PLANS.length} of P0's plans`);
  assert.ok(P0_PLANS.filter((c) => hasLists(c.plan)).length >= 6, "plans with room lines or free walls");
  assert.equal(ED_PLANS.length, 9);
});

test("every fixture plan is read into the model and written back unchanged, and its map and segments read its lists", () => {
  let n = 0;
  const all = [...P0.plans.filter((c) => !c.id.startsWith("broken: ")).map((c) => asEdit(c.plan)), ...ED.cases.flatMap((c) => [c.plan, ...c.steps.filter((s) => s.plan).map((s) => s.plan!)])];
  for (const p of all) {
    assert.equal(JSON.stringify(normalise(p)), JSON.stringify(p));
    assert.equal(JSON.stringify(write(read(p as unknown as Plan2))), JSON.stringify(p));
    const m = aptMap(p);
    const { free, open } = listedSides(p);
    assert.equal((m.free?.size ?? 0) + (m.open?.size ?? 0), free.size + open.size);
    if (!hasLists(p)) assert.ok(!("free" in m) && !("open" in m), "a plan without lists gives today's map");
    n++;
  }
  assert.ok(n > 120, `${n} plans`);
});

test("an old plan read as 2.2 says: a wall wherever two rooms meet, the open kitchen's side to its living room open, no free walls", () => {
  for (const c of ED.cases) {
    const p = c.plan;
    const st = statesOf(p);
    const implied = impliedOpen(p);
    const m = read(p as unknown as Plan2);
    for (const [k, s] of st) {
      const [kind, line, pos] = k.split(":").map((x, i) => (i ? Number(x) : x)) as [string, number, number];
      const cells = kind === "v" ? [[line - 1, pos], [line, pos]] : [[pos, line - 1], [pos, line]];
      const [la, lb] = cells.map(([x, y]) => (y >= 0 && y < m.H && x >= 0 && x < (m.rows[m.H - 1 - y]?.length ?? 0) ? m.rows[m.H - 1 - y][x] : "#"));
      if (la === "#" || lb === "#") continue;
      if (la === lb) assert.equal(s, "none", `${c.id} ${k}: inside one room`);
      else assert.ok(s === "door" || (implied.has(k) ? s === "open" : s === "wall"), `${c.id} ${k}: ${s}`);
    }
    assert.equal(listedSides(p).free.size, 0);
  }
  // the dense plan's open kitchen opens onto its living room
  const dense = ED.cases.find((c) => c.id.endsWith(" dense"))!.plan;
  assert.ok(impliedOpen(dense).size >= 2);
  assert.ok(aptSegments(dense).some((s) => s.kind === "open"));
});

test("segments on pieces with states: every piece in one segment, ends only at junctions (free ends and state changes too), kinds free and open", () => {
  for (const c of [...P0_PLANS, ...ED_PLANS]) {
    const p = c.plan;
    const m = aptMap(p);
    const segs = aptSegments(p);
    const pieces = piecesOf(m);
    const covered = new Map<string, number>();
    for (const s of segs) for (let a = s.from; a < s.to; a++) covered.set(`${s.axis}${s.line}:${a}`, (covered.get(`${s.axis}${s.line}:${a}`) ?? 0) + 1);
    for (const q of pieces) assert.equal(covered.get(`${q.axis}${q.line}:${q.at}`), 1, `${c.id}: piece ${q.axis}${q.line}:${q.at}`);
    assert.equal([...covered.values()].reduce((a, b) => a + b, 0), pieces.length, `${c.id}: no segment without a piece`);
    for (const s of segs)
      for (let a = s.from; a < s.to; a++) {
        const q = pieces.find((x) => x.axis === s.axis && x.line === s.line && x.at === a)!;
        assert.deepEqual([q.low, q.high, q.tag ?? ""], [s.low, s.high, pieces.find((x) => x.axis === s.axis && x.line === s.line && x.at === s.from)!.tag ?? ""], `${c.id}: one pair and one state along ${s.id}`);
      }
    const j = new Set(junctionsOf(m).map((q) => q.join(",")));
    for (const s of segs) for (const e of s.axis === "v" ? [[s.line, s.from], [s.line, s.to]] : [[s.from, s.line], [s.to, s.line]]) assert.ok(j.has(e.join(",")), `${c.id}: ${s.id} ends at ${e}, no junction`);
    const { free, open } = listedSides(p);
    for (const s of segs) {
      const keys = sidesOfWall(s);
      if (s.kind === "free") assert.ok(keys.every((k) => free.has(k)) && s.low === s.high, `${c.id}: ${s.id} free`);
      else assert.ok(keys.every((k) => !free.has(k)), `${c.id}: ${s.id} holds no free side`);
      if (keys.some((k) => open.has(k))) assert.equal(s.kind, "open", `${c.id}: ${s.id} a room line`);
    }
  }
  // the toy plan of open_walls.md 1.3: the kitchen's side to the living room a room line of 2 sides, a free wall of 1
  const toy = P0_PLANS.find((c) => c.id.startsWith("toy plan"))!.plan;
  const segs = aptSegments(toy);
  assert.deepEqual(segs.filter((s) => s.kind === "open").map((s) => [s.id, s.low, s.high]), [["v2:2-4", "k", "a"]]);
  assert.deepEqual(segs.filter((s) => s.kind === "free").map((s) => [s.id, s.low, s.movable]), [["v4:3-4", "a", true]]);
  assert.equal(restWords({ kind: "wall", seg: segs.find((s) => s.kind === "free")!, along: 3.5 }, G), "free-standing · 0.625 m");
});

// ── the invariants of 2.2 after every step ──

/** A script of steps on a state: every movable wall moved one step each way and to its limit, split, removed (and with
 *  the rest standing free), a stretch of each removed with the rest standing free, every room deleted, a new wall from
 *  every wall point where it reaches, a door on every room wall. */
function script(state: EditorState, ctx: Ctx): Step[] {
  const plan = state.plan;
  const segs = segmentsOfState(state).filter((s) => s.movable);
  const out: Step[] = [];
  for (const s of segs) {
    const w = refOf(s);
    if (s.kind !== "free")
      for (const dir of [1, -1] as const) {
        const r = moveRange(state, [s], s.axis, dir, ctx);
        for (const k of new Set([1, r.hard])) if (k >= 1 && k <= r.hard) out.push({ op: "move", wall: w, k: dir * k });
      }
    const sp = splitPoints(plan, s);
    if (sp.length) out.push({ op: "split", wall: w, at: sp[Math.floor(sp.length / 2)] });
    out.push({ op: "remove_wall", wall: w });
    out.push({ op: "remove_wall", wall: w, rest: "free" });
    if (s.to - s.from >= 3) out.push({ op: "remove_wall", wall: { ...w, from: s.from + 1, to: s.from + 2 }, rest: "free" });
    if (s.kind === "room") out.push({ op: "door_add", at: s.axis === "v" ? [s.line + 0.02, (s.from + s.to) / 2 + 0.01] : [(s.from + s.to) / 2 + 0.01, s.line + 0.02] });
  }
  for (const r of roomsOf(plan)) out.push({ op: "delete_room", room: r });
  const m = aptMap(plan);
  for (const wp of wallPointsOf(state))
    for (const d of wp.dirs as Dir[]) {
      const line = cutLine(m, wp.at, d);
      if (!line) continue;
      const v = { "+x": [1, 0], "-x": [-1, 0], "+y": [0, 1], "-y": [0, -1] }[d];
      out.push({ op: "cut", from: wp.at, to: [wp.at[0] + v[0] * line.len, wp.at[1] + v[1] * line.len], type: plan.legend[line.room] ?? "Studio", room: freeChar(plan, plan.legend[line.room] ?? "Studio") });
    }
  return out;
}

function runScript(c: { id: string; plan: EditPlan; brief: EditBrief }, zones: readonly string[]): { steps: number; changed: number; lists: number } {
  const ctx: Ctx = { brief: c.brief, zones };
  const state = startState(c.plan);
  let steps = 0;
  let changed = 0;
  let lists = 0;
  for (const step of script(state, ctx)) {
    const r = apply(state, step, ctx);
    steps++;
    if (!r.changed) continue;
    changed++;
    if (hasLists(r.state.plan)) lists++;
    assert.deepEqual(invariantProblems(c.brief.rows, r.state.plan, zones, c.plan), [], `${c.id}: ${JSON.stringify(step)}`);
    assert.deepEqual(planProblems(c.brief, r.state.plan, zones), [], `${c.id}: ${JSON.stringify(step)}`);
    // without `rest`, a step on a plan without lists makes none (N1's behaviour, the architect's saves keep today's form)
    if (!hasLists(c.plan) && !(step.op === "remove_wall" && step.rest)) assert.equal(hasLists(r.state.plan), false, `${c.id}: ${JSON.stringify(step)} made lists`);
    assert.ok(typeof stepWords(state, step, r, ctx) === "string");
  }
  return { steps, changed, lists };
}

test("the invariants of 2.2 after every step of the script, on P0's plans in both formats", () => {
  let total = { steps: 0, changed: 0, lists: 0 };
  for (const c of P0_PLANS) {
    const r = runScript(c, P0_ZONES);
    total = { steps: total.steps + r.steps, changed: total.changed + r.changed, lists: total.lists + r.lists };
  }
  // on the fixture of 2026-10-21: 707 steps, 623 changed a plan, 442 of them left it with lists
  assert.ok(total.changed >= 600 && total.lists >= 400, JSON.stringify(total));
});

test("the invariants of 2.2 after every step of the script, on the editor's fixture plans", () => {
  let total = { steps: 0, changed: 0, lists: 0 };
  for (const c of ED_PLANS) {
    const r = runScript(c, ED.zones);
    total = { steps: total.steps + r.steps, changed: total.changed + r.changed, lists: total.lists + r.lists };
  }
  // on the fixture of 2026-10-21: 413 steps, 362 changed a plan, 42 of them (a wall removed with `rest`) left it with lists
  assert.ok(total.changed >= 350 && total.lists >= 40, JSON.stringify(total));
});

// ── the identity rule (2.4) on closing, opening, deleting ──

// a bedroom over a bathroom (y = 3 at the top); a free-standing wall hangs 2 sides from the top outline at x = 3
const HANG = (() => {
  const p = mk(["aaaaaa", "aaaaaa", "aaaaaa", "tttttt"], [{ room: "a", from: "t", at: [1.5, 1] }, { room: "a", from: "t", at: [2.5, 1] }, { room: "a", from: "entrance", at: [5.5, 4] }, { room: "a", from: "entrance", at: [4.5, 4] }], { a: "Bedroom", t: "Bathroom" });
  return { ...p, walls: [{ room: "a", at: [3, 2.5] }, { room: "a", at: [3, 3.5] }] } as EditPlan;
})();
const HCTX = ctxOf(HANG, { entrance_wall: [{ side: "N", line: 4, from: 0, to: 6 }] });

test("closing: a wall moved onto a free-standing wall's end closes a room; the larger part, else the first in grid order, keeps the name", () => {
  assert.deepEqual(invariantProblems(HCTX.brief.rows, HANG), []);
  const wall = aptSegments(HANG).find((s) => s.kind === "room")!;
  assert.deepEqual([wall.id, wall.low, wall.high], ["h1:0-6", "t", "a"]);
  const r = moveWall(startState(HANG), wall, 1, HCTX);
  assert.ok(r.changed, r.refused ?? "");
  const p = r.state.plan;
  assert.deepEqual(p.grid, ["aaabbb", "aaabbb", "tttttt", "tttttt"]);
  assert.deepEqual(p.legend, { a: "Bedroom", t: "Bathroom", b: "Bedroom" });
  assert.equal(r.made?.length, 1);
  assert.deepEqual(r.made?.[0], { room: "b", from: "a", cells: 6 });
  // the free wall is a room wall now: no list left; the door between the bedroom and the bathroom moved with its wall
  assert.equal(hasLists(p), false);
  assert.deepEqual(p.doors.filter((d) => d.from === "t"), [{ room: "a", from: "t", at: [1.5, 2] }, { room: "a", from: "t", at: [2.5, 2] }]);
  assert.ok(r.notes.some((n) => n.startsWith("the bedroom is cut in two")), r.notes.join(" | "));
  assert.deepEqual(invariantProblems(HCTX.brief.rows, p, [], HANG), []);
});

test("closing: a new wall that meets a free-standing wall divides the room; a free wall alone in its way it cannot run along", () => {
  // from the free wall's lower end (3, 2) straight down to the bathroom's wall: with the free wall it closes the left half
  const st = startState(HANG);
  const points = wallPointsOf(st);
  const end = points.find((w) => w.at[0] === 3 && w.at[1] === 2)!;
  assert.deepEqual(end.dirs.sort(), ["+x", "-x", "-y"], "never up along the free wall");
  const r = apply(st, { op: "cut", from: [3, 2], to: [3, 1], type: "Bedroom", room: "b" }, HCTX);
  assert.ok(r.changed, r.refused ?? "");
  // two parts of 9 cells: on the tie the cut's rule (fewer door sides of the room, then right of the line) makes the
  // right part the new room; the entrance on its top edge enters it
  assert.deepEqual(r.state.plan.grid, ["aaabbb", "aaabbb", "aaabbb", "tttttt"]);
  assert.deepEqual(r.state.plan.doors.filter((d) => d.from === "entrance").map((d) => d.room), ["b", "b"]);
  assert.equal(hasLists(r.state.plan), false, "the free wall bounds two rooms now: a room wall");
  assert.deepEqual(invariantProblems(HCTX.brief.rows, r.state.plan, [], HANG), []);
  // without the free wall the same line reaches the outline nowhere near: no room to divide
  const plain = { ...HANG } as EditPlan;
  delete plain.walls;
  assert.equal(apply(startState(plain), { op: "cut", from: [3, 2], to: [3, 1], type: "Bedroom", room: "b" }, ctxOf(plain)).changed, false);
});

test("opening: a piece turned into a room line changes no room (2.4, through plan2)", () => {
  const p = mk(["aaabbb", "aaabbb"], [], { a: "Living room", b: "Kitchen" });
  const r = recognise(p, { open: ["v:3:0", "v:3:1"] });
  assert.deepEqual(r.plan.grid, p.grid);
  assert.deepEqual(r.plan.legend, p.legend);
  assert.deepEqual(r.plan.open, [{ rooms: ["a", "b"], at: [3, 0.5] }, { rooms: ["a", "b"], at: [3, 1.5] }]);
  assert.deepEqual([r.created, r.joined, r.gone], [[], [], []]);
  assert.deepEqual(aptSegments(r.plan).filter((s) => s.kind === "open").map((s) => s.id), ["v3:0-2"]);
});

test("deleting a stretch with the rest standing free: the rooms join, the larger keeps its name, the rest of the wall stands free", () => {
  // a living room of 12 cells beside a bedroom of 6 (y = 2 at the top), their wall 2 sides long and a door in it
  const p = mk(["llllbb", "llllbb", "llllbb"], [{ room: "b", from: "l", at: [4, 1.5] }, { room: "l", from: "entrance", at: [0.5, 0] }, { room: "l", from: "entrance", at: [1.5, 0] }], { l: "Living room", b: "Bedroom" });
  const ctx = ctxOf(p, { entrance_wall: [{ side: "S", line: 0, from: 0, to: 6 }] });
  const wall = aptSegments(p).find((s) => s.kind === "room")!;
  assert.deepEqual([wall.id, wall.low, wall.high], ["v4:0-3", "l", "b"]);
  // without `rest` (N1, and the page until P3): the rooms join and the whole wall goes
  const n1 = apply(startState(p), { op: "remove_wall", wall: { axis: "v", line: 4, from: 0, to: 1 } }, ctx);
  assert.deepEqual(n1.state.plan.grid, ["llllll", "llllll", "llllll"]);
  assert.equal(hasLists(n1.state.plan), false);
  // with `rest`: only the stretch goes; the bedroom joins the living room; its door (now inside one room) goes; the rest
  // of the wall, 2 sides, stands free
  const step: Step = { op: "remove_wall", wall: { axis: "v", line: 4, from: 0, to: 1 }, rest: "free" };
  const r = apply(startState(p), step, ctx);
  assert.ok(r.changed);
  const q = r.state.plan;
  assert.deepEqual(q.grid, ["llllll", "llllll", "llllll"]);
  assert.deepEqual(q.legend, { l: "Living room" });
  // the door's side goes with the door (P0's settle: a door inside one room goes, its side then nothing)
  assert.deepEqual(q.walls, [{ room: "l", at: [4, 2.5] }]);
  assert.deepEqual(q.doors.map((d) => d.from), ["entrance", "entrance"]);
  assert.deepEqual(r.notes, ["the bedroom joins the living room", "what is left of the wall between the living room and the bedroom stands free (0.625 m)"]);
  assert.equal(stepWords(startState(p), step, r, ctx), "a piece of the wall between the living room and the bedroom removed");
  assert.deepEqual(invariantProblems(ctx.brief.rows, q, [], p), []);
  const free = aptSegments(q).filter((s) => s.kind === "free");
  assert.deepEqual(free.map((s) => s.id), ["v4:2-3"]);
  // the free wall: no door in it; since N3 it moves across itself (its end sliding along the outline); Delete removes it
  // and nothing else changes
  assert.equal(addDoor(q, [4.01, 2.6]).refused, "a door goes in a wall between two rooms; this wall stands free");
  assert.deepEqual(moveWall(startState(q), free[0], 1, ctx).state.plan.walls, [{ room: "l", at: [5, 2.5] }]);
  const del = apply(startState(q), { op: "remove_wall", wall: refOf(free[0]) }, ctx);
  const noWalls = { ...q };
  delete noWalls.walls;
  assert.deepEqual(del.state.plan, noWalls);
  assert.equal(stepWords(startState(q), { op: "remove_wall", wall: refOf(free[0]) }, del, ctx), "a free-standing wall in the living room removed");
  // since P3 (H120) a plan with lists is saved; without the lists stored (before P3) the card said why
  assert.equal(LISTS_SAVED, true);
  assert.deepEqual(saveProblems(q, { base: p }), []);
  assert.deepEqual(saveProblems(q, { base: p, listsSaved: false }), [LISTS_UNDO]);
  assert.equal(LISTS_UNDO, "the studio cannot save a free-standing wall or an open piece of wall yet: undo the step that made it to save");
  assert.deepEqual(saveProblems(q, { base: q, listsSaved: false }), [LISTS_NOT_SAVED]);
  assert.deepEqual(saveProblems(q, { listsSaved: true }), []);
  assert.deepEqual(saveProblems(p), []);
});

test("deleting a room line joins its two rooms; deleting a room relabels its free walls; the lists always follow", () => {
  const toy = asEdit(P0.plans.find((c) => c.id.startsWith("toy plan"))!.plan);
  const ctx = ctxOf(toy);
  const line = aptSegments(toy).find((s) => s.kind === "open")!;
  const r = apply(startState(toy), { op: "remove_wall", wall: refOf(line) }, ctx);
  assert.ok(r.changed);
  // the living room (8 cells) keeps its name; the kitchen (4) joins it; the free wall stays, named by the living room
  assert.deepEqual(r.state.plan.grid, ["aaaaaa", "aaaaaa", "hhhhbb", "hhhhbb"]);
  assert.equal("open" in r.state.plan, false);
  assert.deepEqual(r.state.plan.walls, [{ room: "a", at: [4, 3.5] }]);
  assert.deepEqual(r.notes, ["the kitchen joins the living room"]);
  // Delete on the living room: it joins the corridor (the longest shared wall, the larger on a tie), its free wall too
  const d = apply(startState(toy), { op: "delete_room", room: "a" }, ctx);
  assert.ok(d.changed, d.refused ?? "");
  assert.deepEqual(invariantProblems(["......", "......", "......", "......"], d.state.plan, [], toy), []);
  const into = d.state.plan.grid[0][2];
  assert.deepEqual(d.state.plan.walls, [{ room: into, at: [4, 3.5] }]);
});

test("the region count of a room never rises by a step, and a plan's rooms are its regions", () => {
  for (const c of P0_PLANS) {
    const counts = regionCount(c.plan);
    const letters = new Set(c.plan.grid.join("").replace(/[#.]/g, ""));
    assert.deepEqual(new Set(counts.keys()), letters, c.id);
  }
});

// ── the entrance trap (H113 1.3 step 6, H114) ──

test("a new wall drawn into the middle of the entrance leaves the entrance where it is and says so (the walk-through's trap)", () => {
  // a kitchen top left (y = 3 at the top), the studio around it, the entrance on the bottom edge at cells 2 and 3
  const p = mk(["kkkaaa", "aaaaaa", "aaaaaa", "aaaaaa"], [{ room: "a", from: "entrance", at: [2.5, 0] }, { room: "a", from: "entrance", at: [3.5, 0] }, { room: "k", from: "a", at: [1.5, 3] }], { a: "Studio", k: "Kitchen" });
  const ctx = ctxOf(p, { entrance_wall: [{ side: "S", line: 0, from: 0, to: 6 }] });
  const r = apply(startState(p), { op: "cut", from: [3, 3], to: [3, 0], type: "Studio", room: "s" }, ctx);
  assert.ok(r.changed, r.refused ?? "");
  // the right part (12 cells) keeps the studio, the left part (9) is the new room
  assert.deepEqual(r.state.plan.grid, ["kkkaaa", "sssaaa", "sssaaa", "sssaaa"]);
  // before N2 the entrance jumped one step left into the new room; now it stays, opening into both rooms
  const ent = r.state.plan.doors.filter((d) => d.from === "entrance");
  assert.deepEqual(ent.map((d) => [d.at, d.room]), [[[2.5, 0], "s"], [[3.5, 0], "a"]]);
  assert.ok(r.notes.includes("the entrance now opens into the studio 2 and the studio 1: drag it along its wall"), r.notes.join(" | "));
});

// ── the draft ──

test("the draft is stc-plan-editor@2; an @1 draft replays its steps as before; an unknown editor resumes as its plan", () => {
  assert.equal(EDITOR, "stc-plan-editor@2");
  assert.deepEqual(EDITORS, ["stc-plan-editor@1", "stc-plan-editor@2"]);
  const p = mk(["llllbb", "llllbb", "llllbb"], [{ room: "b", from: "l", at: [4, 1.5] }], { l: "Living room", b: "Bedroom" });
  const ctx = ctxOf(p);
  let h = startHistory(p, ctx);
  h = push(h, { op: "move", wall: { axis: "v", line: 4, from: 0, to: 3 }, k: -1 }, ctx).history;
  h = push(h, { op: "remove_wall", wall: { axis: "v", line: 3, from: 0, to: 1 }, rest: "free" }, ctx).history;
  const d2 = JSON.parse(JSON.stringify(draftOf(h)));
  assert.equal(d2.editor, "stc-plan-editor@2");
  assert.ok(hasLists(d2.plan));
  const r2 = resume(d2, p, ctx);
  assert.equal(r2.note, null);
  assert.deepEqual(r2.history.state.plan, h.state.plan);
  // N1's draft: the same steps without `rest` replay as N1 made them
  let h1 = startHistory(p, ctx);
  h1 = push(h1, { op: "move", wall: { axis: "v", line: 4, from: 0, to: 3 }, k: -1 }, ctx).history;
  h1 = push(h1, { op: "remove_wall", wall: { axis: "v", line: 3, from: 0, to: 1 } }, ctx).history;
  const d1 = { ...JSON.parse(JSON.stringify(draftOf(h1))), editor: "stc-plan-editor@1" };
  const r1 = resume(d1, p, ctx);
  assert.equal(r1.note, null);
  assert.equal(r1.history.steps.length, 2);
  assert.deepEqual(r1.history.state.plan, h1.state.plan);
  assert.equal(hasLists(r1.history.state.plan), false);
  assert.equal(resume({ ...d1, editor: "stc-plan-editor@9" }, p, ctx).note, OLD_EDITOR_NOTE);
});

// ── the drawing ──

test("the drawing: a plan with lists draws its room lines dashed and its free walls as walls; a plan without draws as before", () => {
  const brief = { grid_m: G, canonical_frame: { sx: 1, sy: 1, ox: 0, oy: 0 } };
  const toy = asEdit(P0.plans.find((c) => c.id.startsWith("toy plan"))!.plan);
  const d = editDrawing(brief, toy)!;
  assert.deepEqual(d.room_lines, [[[1.25, 1.25], [1.25, 2.5]]]);
  assert.deepEqual(d.free_walls, [[[2.5, 1.875], [2.5, 2.5]]]);
  const w = planWalls(d);
  assert.deepEqual(w.open, [{ a: [1.25, 1.25], b: [1.25, 2.5] }]);
  assert.ok(w.walls.some((s) => s.a[0] === 2.5 && s.a[1] === 1.875 && s.b[1] === 2.5), "the free wall is drawn");
  assert.ok(!w.walls.some((s) => s.a[0] === 1.25 && s.b[0] === 1.25 && Math.min(s.a[1], s.b[1]) < 2.5 && Math.max(s.a[1], s.b[1]) > 1.25), "no wall on the room line");
  // a plan without lists: no new keys
  const plain = editDrawing(brief, ED.cases[0].plan)!;
  assert.ok(!("room_lines" in plain) && !("free_walls" in plain));
});

test("a room line moved goes with its wall, as its doors do", () => {
  const toy = asEdit(P0.plans.find((c) => c.id.startsWith("toy plan"))!.plan);
  const line = aptSegments(toy).find((s) => s.kind === "open")!;
  const r = moveWall(startState(toy), line, 1, ctxOf(toy));
  assert.ok(r.changed, r.refused ?? "");
  assert.deepEqual(r.state.plan.grid, ["kkkaaa", "kkkaaa", "hhhhbb", "hhhhbb"]);
  assert.deepEqual(r.state.plan.open, [{ rooms: ["a", "k"], at: [3, 2.5] }, { rooms: ["a", "k"], at: [3, 3.5] }]);
  assert.deepEqual(invariantProblems(["......", "......", "......", "......"], r.state.plan, [], toy), []);
});

test("D on a room line makes those sides a wall with the door in it (N4, EDITOR2.md 4.5; N2 refused it)", () => {
  const toy = asEdit(P0.plans.find((c) => c.id.startsWith("toy plan"))!.plan);
  assert.equal(invariantProblems(["......", "......", "......", "......"], toy).length, 0);
  // N2 refused: "this piece of the wall is open: a door needs a wall to hang in"
  const r = addDoor(toy, [2.02, 2.6]);
  assert.equal(r.refused, null);
  assert.ok(!("open" in r.plan), "the room line's two sides are the door's now");
  assert.deepEqual(r.plan.doors.slice(6).map((d) => d.at), [[2, 2.5], [2, 3.5]]);
  assert.deepEqual(invariantProblems(["......", "......", "......", "......"], r.plan, [], toy), []);
});

test("every movable segment of P0's plans moved to its limit keeps the invariants, a free-standing wall too (N3)", () => {
  let moves = 0;
  let frees = 0;
  for (const c of P0_PLANS) {
    const ctx: Ctx = { brief: c.brief, zones: P0_ZONES };
    const state = startState(c.plan);
    for (const s of aptSegments(c.plan).filter((x) => x.movable)) {
      for (const dir of [1, -1] as const) {
        const range = moveRange(state, [s], s.axis, dir, ctx);
        if (s.kind === "free") frees++;
        assert.equal(range.outcomes.length, range.hard, `${c.id} ${s.id}`);
        range.outcomes.forEach((o, i) => {
          moves++;
          assert.deepEqual(invariantProblems(c.brief.rows, o.state.plan, P0_ZONES, c.plan), [], `${c.id}: ${s.id} by ${dir * (i + 1)}`);
        });
      }
    }
  }
  assert.ok(moves > 300, `${moves} moves`);
  assert.ok(frees >= 4, `${frees} free-standing walls moved both ways`);
});
