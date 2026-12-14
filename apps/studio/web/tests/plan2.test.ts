// The plan's model M2 on the page (src/studio/plan2.ts, package P0, handover H115) against the shared cases of
// fixtures/plan2/cases.json (written by tests/unit/plan2_fixture.py from src/stc/plan2.py): the same malformed words,
// written plans, lifted plans, rooms, doors, openings, free walls, segments and lines; the same rooms after `settle`
// (the identity rule of EDITOR2.md 2.4); the path J22-A to J27-A step by step; the same mirror images. On the editor's
// fixture (fixtures/editor/plans.json, the server's `edits.malformed` answers): a plan without `open` and `walls` gets
// today's words, and every plan is read and written back unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Cell, Plan2 } from "../src/studio/plan2";
import {
  boundary, clearRoom, clearRooms, doorPieces, formProblems, freeWalls, lift, lines, malformed, mirror, openings, PANEL_M, pointDoors, read, regions,
  rooms, segments, settle, sidesBetween, sideKey, withStates, write,
} from "../src/studio/plan2";

const here = path.dirname(fileURLToPath(import.meta.url));
const load = (...p: string[]) => JSON.parse(readFileSync(path.join(here, "fixtures", ...p), "utf8"));

type PlanCase = { id: string; rows: string[]; plan: Plan2; answer: Record<string, unknown> };
type SettleCase = { id: string; plan: Plan2; set: Record<string, string[]>; swept: Cell[]; answer: { plan: Plan2; notes: unknown } };
type Step = { op: "states" | "retype" | "doors"; set?: Record<string, string[]>; swept?: Cell[]; room?: string; type?: string; remove_from?: string | null; add?: Plan2["doors"] };
type PathCase = { id: string; plan: Plan2; steps: Step[]; answer: { plan: Plan2; notes: unknown }[] };
type MirrorCase = { id: string; plan: Plan2; sym: string; W: number; H: number; answer: Plan2 };
const fx = load("plan2", "cases.json") as { zones: string[]; panel_m: number; plans: PlanCase[]; settle: SettleCase[]; paths: PathCase[]; mirror: MirrorCase[] };

const view = (p: Plan2) => {
  const m = read(p);
  return { rooms: rooms(m), doors: doorPieces(m), point_doors: pointDoors(m), openings: openings(m), free_walls: freeWalls(m), segments: segments(m), lines: lines(m) };
};

test("the fixture: plans in both formats and broken ones, settle cases, the path, mirror images", () => {
  assert.ok(fx.plans.length >= 30, `${fx.plans.length} plans`);
  assert.ok(fx.plans.filter((c) => c.id.startsWith("broken: ")).length >= 15);
  assert.ok(fx.settle.length >= 8);
  assert.equal(fx.paths.length, 1);
  assert.ok(fx.mirror.length >= 4);
});

test("malformed: the same words as the Python model on every plan of the fixture", () => {
  for (const c of fx.plans) assert.deepEqual(malformed(c.rows, c.plan, fx.zones), c.answer.malformed, c.id);
});

test("read and written back, lifted, and the lifted plan's rooms, doors, openings, free walls, segments and lines as in Python", () => {
  let n = 0;
  for (const c of fx.plans) {
    if (formProblems(c.plan).length) {
      assert.ok(!("written" in c.answer), c.id);
      continue;
    }
    assert.deepEqual(write(read(c.plan)), c.answer.written, `${c.id}: written`);
    const L = lift(c.plan);
    assert.deepEqual(L === c.plan ? null : L, c.answer.lifted, `${c.id}: lifted`);
    assert.deepEqual(view(L), c.answer.view, `${c.id}: view`);
    n++;
  }
  assert.ok(n >= 25, `${n} plans`);
});

test("a readable plan is written back exactly as it came, format 1 and format 2", () => {
  for (const c of fx.plans) {
    if (c.id.startsWith("broken: ")) continue;
    assert.equal(JSON.stringify(write(read(c.plan))), JSON.stringify(c.plan), c.id);
  }
});

test("settle: the rooms recognised after walls close and open, as in Python (EDITOR2.md 2.4)", () => {
  for (const c of fx.settle) {
    const [q, notes] = settle(withStates(read(c.plan), c.set), c.swept);
    assert.deepEqual({ plan: write(q), notes }, c.answer, c.id);
  }
});

function runStep(plan: Plan2, st: Step): { plan: Plan2; notes: unknown } {
  if (st.op === "states") {
    const [q, notes] = settle(withStates(read(plan), st.set!), st.swept!);
    return { plan: write(q), notes };
  }
  const p = structuredClone(plan);
  if (st.op === "retype") p.legend[st.room!] = st.type!;
  else p.doors = [...(p.doors ?? []).filter((d) => st.remove_from === null || d.from !== st.remove_from), ...(st.add ?? [])];
  return { plan: p, notes: null };
}

test("the path J22-A to J27-A by wall chains, step by step as in Python, ends at J27-A lifted", () => {
  const c = fx.paths[0];
  let plan = c.plan;
  c.steps.forEach((st, i) => {
    const r = runStep(plan, st);
    assert.deepEqual(r, c.answer[i], `step ${i + 1} (${st.op})`);
    plan = r.plan;
  });
  const j27 = fx.plans.find((x) => x.id === "J27-A of F1-05")!;
  const goal = lift(j27.plan);
  const types = (p: Plan2) => p.grid.map((row) => Array.from(row).map((ch) => (ch === "#" ? ch : p.legend[ch])));
  assert.deepEqual(types(plan), types(goal));
  assert.deepEqual([...read(plan).open].sort(), [...read(goal).open].sort());
  const doors = (p: Plan2) => (p.doors ?? []).map((d) => [d.at, p.legend[d.room], d.from === "entrance" ? "entrance" : p.legend[d.from], d.hinge ?? null]).map((x) => JSON.stringify(x)).sort();
  assert.deepEqual(doors(plan), doors(goal));
});

test("mirror images of plans with doors, room lines and free walls, as in Python", () => {
  for (const c of fx.mirror) assert.deepEqual(mirror(c.plan, c.sym, c.W, c.H), c.answer, c.id);
});

test("the toy plan of open_walls.md 1.3: the states of its sides, one opening, one free wall, four rooms", () => {
  const toy = fx.plans.find((c) => c.id.startsWith("toy plan"))!.plan;
  const m = read(toy);
  const st = Object.fromEntries(boundary(m).map((b) => [b.side, b.state]));
  assert.equal(st["v:2:2"], "open");
  assert.equal(st["v:2:3"], "open");
  assert.equal(st["v:4:3"], "wall");
  assert.equal(st["v:4:2"], "none");
  assert.equal(st["h:2:2"], "door");
  assert.equal(st["h:0:0"], "door");
  assert.equal(st["h:0:2"], "wall");
  assert.equal(st["h:2:4"], "wall");
  assert.deepEqual(openings(m).map((o) => [o.rooms, o.sides]), [[["a", "k"], 2]]);
  assert.deepEqual(freeWalls(m), [{ room: "a", a: [4, 3], b: [4, 4], sides: 1 }]);
  assert.equal(regions(m).length, 4);
  assert.deepEqual(rooms(m).map((r) => [r.room, r.cells]), [["k", 4], ["a", 8], ["h", 8], ["b", 4]]);
});

test("a free wall chain closing part of a room makes it a new room of the same type; the larger part keeps the name", () => {
  const toy = fx.plans.find((c) => c.id.startsWith("toy plan"))!.plan;
  const keys = [...sidesBetween([2, 0], [2, 2])].map(sideKey);
  const [q, notes] = settle(withStates(read(toy), { wall: keys }));
  assert.deepEqual(notes.created, [["c", "h"]]);
  assert.equal(q.legend.c, "Corridor");
  assert.deepEqual(write(q).grid, ["kkaaaa", "kkaaaa", "hhccbb", "hhccbb"]);
});

type EdCase = { id: string; brief: { rows: string[] }; plan: Plan2; malformed: string[]; steps: { plan: Plan2 | null; malformed: string[] | null }[]; broken?: { name: string; plan: unknown; malformed: string[] }[] };

test("on the editor's fixture (the server's edits.malformed answers) a plan without lists gets today's words", () => {
  const ed = load("editor", "plans.json") as { zones: string[]; cases: EdCase[] };
  let n = 0;
  for (const c of ed.cases) {
    assert.deepEqual(malformed(c.brief.rows, c.plan, ed.zones), c.malformed, c.id);
    n++;
    for (const s of c.steps)
      if (s.plan) {
        assert.deepEqual(malformed(c.brief.rows, s.plan, ed.zones), s.malformed, c.id);
        n++;
      }
    for (const k of c.broken ?? []) {
      assert.deepEqual(malformed(c.brief.rows, k.plan, ed.zones), k.malformed, `${c.id}: ${k.name}`);
      n++;
    }
  }
  assert.ok(n > 150, `${n} plans compared`);
});

test("on the editor's fixture every plan and every step's plan is read and written back unchanged", () => {
  const ed = load("editor", "plans.json") as { cases: EdCase[] };
  let n = 0;
  for (const c of ed.cases)
    for (const p of [c.plan, ...c.steps.filter((s) => s.plan).map((s) => s.plan!)]) {
      assert.equal(JSON.stringify(write(read(p))), JSON.stringify(p), c.id);
      n++;
    }
  assert.ok(n > 100, `${n} plans`);
});

test("the clear room (AP49): every room inside the walls as in Python, at the tools' panel, at 0 and at 0.1 m; the page's panel is the tools'", () => {
  assert.equal(PANEL_M, fx.panel_m);
  let n = 0;
  for (const c of fx.plans) {
    const want = c.answer.clear as { panel_m: number; rooms: unknown }[] | undefined;
    if (!want) continue;
    const m = read(lift(c.plan));
    for (const w of want) assert.deepEqual(clearRooms(m, w.panel_m), w.rooms, `${c.id} at ${w.panel_m} m`);
    n++;
  }
  assert.ok(n >= 25, `${n} plans`);
});

test("the clear room: walled sides in by half a panel, an open side kept, a free-standing wall's footprint taken out, a panel of 0 the cells", () => {
  const toy = fx.plans.find((c) => c.id.startsWith("toy plan"))!;
  const m = read(lift(toy.plan));
  const a = clearRoom(m, "a");
  // the living room: 4 x 2 cells, open to the kitchen on x = 2, a free wall from the outline down to (4, 3) ending square there
  assert.deepEqual(a.loops, [[[2, 3.88], [2, 2.12], [5.88, 2.12], [5.88, 3.88], [4.12, 3.88], [4.12, 3], [3.88, 3], [3.88, 3.88]]]);
  assert.equal(a.area_m2, 2.585);
  const flat = read({ grid: ["aaaa", "aaaa", "aaaa", "aaaa"], legend: { a: "Bedroom" }, doors: [] });
  assert.equal(clearRoom(flat, "a").area_m2, 5.5225);
  assert.equal(clearRoom(flat, "a", 0).area_m2, 6.25);
  assert.deepEqual(clearRoom(flat, "a", 0).loops, [[[0, 4], [0, 0], [4, 0], [4, 4]]]);
});
