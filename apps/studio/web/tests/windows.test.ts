// Windows on the facade (H153, step W1 of WINDOWS.md; src/studio/windows.ts): the page's facade, stretches and steps equal
// to the server's on the golden file (fixtures/windows/cases.json, written by
// tests/integration/studio_fakes/windows_fixture.py from `stc_studio.windows`): the facade sides, the
// core sides and the stretches of three buildings (the test building T2-core, an L with cores, a small one off the
// origin), and 48 cases of steps answered alike, the refusals in the very words; then the moves of the gestures (a press
// on the facade, a new window grown in modules with the default width, a move and an end drag stopped by a corner, a core
// and a neighbour, an end dragged onto the other), the inverse steps of the undo, the geometry and the lit window D2 takes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  WindowError, applyOps, coreSides, endSpan, facadeAt, facadeSides, floorsOf, freeAround, inverseOps, limitsOf, litOf, moveSpan, onFloor, placeSpan, segOf,
  stretchOfWin, stretchesOf, widthOf,
} from "../src/studio/windows";
import type { BuildingLike, Stretch, Win, WinOp } from "../src/studio/windows";

const here = path.dirname(fileURLToPath(import.meta.url));
type Answer = { error?: string; windows?: Win[]; next?: number; done?: string[] };
type Gold = {
  grid_m: number;
  buildings: { name: string; building: BuildingLike; floors: number; facade: [string, number, number][]; cores: [string, number, number][]; stretches: Stretch[] }[];
  cases: { name: string; building: number; before: Win[]; ops: unknown[]; answer: Answer }[];
};
const GOLD = JSON.parse(readFileSync(path.join(here, "fixtures", "windows", "cases.json"), "utf8")) as Gold;
const keys = (xs: [string, number, number][]) => new Set(xs.map(([s, l, p]) => `${s},${l},${p}`));
const strip = (ws: Win[]) => ws.map(({ at: _a, by: _b, ...w }) => w);

test("the facade, its core sides and its stretches are the server's on every building of the golden file", () => {
  assert.equal(GOLD.grid_m, 0.625);
  assert.deepEqual(GOLD.buildings.map((b) => b.name), ["T2-core", "L with cores", "small, off the origin"]);
  for (const b of GOLD.buildings) {
    assert.deepEqual(new Set(facadeSides(b.building)), keys(b.facade), b.name);
    assert.deepEqual(new Set(coreSides(b.building)), keys(b.cores), b.name);
    assert.deepEqual(stretchesOf(b.building), b.stretches, b.name);
    assert.equal(floorsOf(b.building), b.floors, b.name);
  }
  // the test building (WINDOWS.md 1): its facade sides (58 x 22 cells: 2 x 58 + 2 x 22 less the 16 sides of its two
  // cores on the north facade, 144), 16 on its two cores, six stretches (three on the north facade between the cores)
  const t2 = GOLD.buildings[0];
  assert.deepEqual([facadeSides(t2.building).size, coreSides(t2.building).size, stretchesOf(t2.building).length], [2 * 58 + 2 * 22 - 16, 16, 6]);
});

test("every step of the golden file is answered as the server answers it, the refusals in its very words", () => {
  assert.equal(GOLD.cases.length, 48);
  let refusals = 0;
  for (const c of GOLD.cases) {
    const b = GOLD.buildings[c.building].building;
    const before = { windows: c.before, next: 1 + Math.max(0, ...c.before.map((w) => Number(w.id.slice(1)))) };
    let got: Answer;
    try {
      const r = applyOps(b, before, c.ops, "2026-10-28T10:00:00");
      got = { windows: strip(r.windows), next: r.next, done: r.done };
    } catch (e) {
      assert.ok(e instanceof WindowError, `${c.name}: ${String(e)}`);
      got = { error: (e as Error).message };
      refusals++;
    }
    assert.deepEqual(got, c.answer, c.name);
  }
  assert.equal(refusals, 28);
});

const T2 = GOLD.buildings[0].building;
// T2-core: 58 x 22 cells, x -29 to 29 and y -16 to 6; the stretch between its cores on the north facade runs x -9 to 7
const S_LONG = stretchesOf(T2).find((s) => s.side === "S")!;
const N_MID = stretchesOf(T2).find((s) => s.side === "N" && s.from === -9)!;
const [X0, X1] = [S_LONG.from, S_LONG.to];   // the corners of the long facade (-29 and 29)
const w = (id: string, from: number, to: number, s: Stretch = S_LONG, floor = 1): Win => ({ id, floor, side: s.side, line: s.line, from, to, sill_m: null, head_m: null });

test("a press on the facade wall: within the wall's band, along its stretch, the nearest line", () => {
  const band = { inward: 0.1, outward: 0.4 };
  assert.deepEqual([X0, X1, N_MID.to], [-29, 29, 7]);
  // the long facade at y -10 (S faces toward smaller y): 0.2 m outside it, at x 1.0
  const a = facadeAt(stretchesOf(T2), [1.0, -10.2], band)!;
  assert.equal(a.stretch, S_LONG);
  assert.ok(Math.abs(a.along - 1.6) < 1e-9 && Math.abs(a.out - 0.2) < 1e-9);
  assert.equal(facadeAt(stretchesOf(T2), [1.0, -9.85], band), null, "inside the room, past the panel's face");
  assert.equal(facadeAt(stretchesOf(T2), [1.0, -10.6], band), null, "too far out");
  // on the cores' side: the stretch between the cores, not the cores themselves
  assert.equal(facadeAt(stretchesOf(T2), [-9.0, 3.9], band), null, "in front of a core");
  assert.equal(facadeAt(stretchesOf(T2), [0, 3.9], band)!.stretch, N_MID);
  // the corner (x -18.125, y -10): both stretches are near; the nearer line wins
  assert.equal(facadeAt(stretchesOf(T2), [-18.075, -10.2], band)!.stretch.side, "S");
  assert.equal(facadeAt(stretchesOf(T2), [-18.325, -9.95], band)!.stretch.side, "W");
});

test("a new window grows from the press point in modules, at least the default width, stopped by a corner and a neighbour", () => {
  // a press and a little drag: the default 2 modules in the drag's direction
  assert.deepEqual(placeSpan(S_LONG, [], 4.2, 4.6, 2), { from: 4, to: 6 });
  assert.deepEqual(placeSpan(S_LONG, [], 4.2, 3.9, 2), { from: 2, to: 4 });
  // dragged further: to the grid point nearest the pointer
  assert.deepEqual(placeSpan(S_LONG, [], 4.2, 9.7, 2), { from: 4, to: 10 });
  assert.deepEqual(placeSpan(S_LONG, [], 4.2, -1.4, 2), { from: -1, to: 4 });
  // a corner: the stretch's end stops it; there it still gets its default width inward
  assert.deepEqual(placeSpan(S_LONG, [], X1 - 0.2, 40, 2), { from: X1 - 2, to: X1 });
  assert.deepEqual(placeSpan(S_LONG, [], -10, -50, 2), { from: X0, to: -10 });
  // a neighbour stops it; next to one only what is free (one module)
  const others = [w("W1", 6, 8), w("W2", 9, 12)];
  assert.deepEqual(placeSpan(S_LONG, others, 4.1, 20, 2), { from: 4, to: 6 });
  assert.deepEqual(placeSpan(S_LONG, others, 8.4, 8.6, 2), { from: 8, to: 9 });
  assert.equal(placeSpan(S_LONG, others, 7, 9, 2), null, "inside a window: nothing");
  assert.deepEqual(freeAround(S_LONG, others, 8.5), [8, 9]);
  // on the stretch between the cores: the core stops it, and it keeps its default width inward from there
  assert.deepEqual(placeSpan(N_MID, [], -8.4, -20, 2), { from: -9, to: -7 });
  assert.deepEqual(placeSpan(N_MID, [], -8.4, -10, 4), { from: -9, to: -5 });
  assert.deepEqual(placeSpan(N_MID, [], -7.4, -8.6, 1), { from: -9, to: -7 }, "dragged past the core's edge: up to it");
  // what the gesture places is accepted by the checks
  const r = applyOps(T2, { windows: others, next: 3 }, [{ op: "add", floor: 1, side: "S", line: -16, ...placeSpan(S_LONG, others, 8.4, 8.6, 2)! }]);
  assert.deepEqual(r.done, ["W3"]);
});

test("a window moves along its wall and its ends widen and narrow it, stopped by the stretch's end and its neighbours", () => {
  const ws = [w("W1", 2, 4), w("W2", 8, 10), w("W3", 2, 4, S_LONG, 2)];
  const w1 = ws[0];
  assert.deepEqual(limitsOf(w1, S_LONG, ws), [X0, 8], "the window of floor 2 is no neighbour");
  assert.deepEqual(moveSpan(w1, S_LONG, ws, 2.4), { from: 4, to: 6 });
  assert.deepEqual(moveSpan(w1, S_LONG, ws, 9), { from: 6, to: 8 }, "stops at W2");
  assert.deepEqual(moveSpan(w1, S_LONG, ws, -60), { from: X0, to: X0 + 2 }, "stops at the corner");
  assert.deepEqual(endSpan(w1, "to", S_LONG, ws, 6.6), { from: 2, to: 7 });
  assert.deepEqual(endSpan(w1, "to", S_LONG, ws, 30), { from: 2, to: 8 }, "the end stops at W2");
  assert.deepEqual(endSpan(w1, "from", S_LONG, ws, -40), { from: X0, to: 4 });
  assert.deepEqual(endSpan(w1, "from", S_LONG, ws, 9), { from: 4, to: 4 }, "an end dragged onto the other: width 0, the window goes");
  assert.deepEqual(endSpan(w1, "to", S_LONG, ws, 0), { from: 2, to: 2 });
  assert.equal(stretchOfWin(stretchesOf(T2), w1), S_LONG);
  assert.deepEqual(onFloor(ws, 2).map((x) => x.id), ["W3"]);
});

test("the inverse steps undo every kind of step, and redo is the steps again", () => {
  const before: Win[] = [w("W1", 2, 4), { ...w("W2", 8, 10), sill_m: 0.5, head_m: 2 }];
  const steps: WinOp[][] = [
    [{ op: "add", floor: 1, side: "S", line: -16, from: 12, to: 14, id: "W3" }],
    [{ op: "move", id: "W1", from: 3, to: 6 }],
    [{ op: "set", id: "W2", sill_m: null }],
    [{ op: "remove", id: "W2" }],
    [{ op: "remove", id: "W1" }, { op: "add", floor: 1, side: "S", line: -16, from: 1, to: 5, id: "W3" }],
  ];
  for (const ops of steps) {
    const doc = { windows: before, next: 3 };
    const r = applyOps(T2, doc, ops);
    const inv = inverseOps(before, ops, r.done);
    const back = applyOps(T2, { windows: r.windows, next: r.next }, inv);
    assert.deepEqual(strip(back.windows), strip(before), JSON.stringify(ops));
    const again = applyOps(T2, { windows: back.windows, next: back.next }, ops);
    assert.deepEqual(strip(again.windows), strip(r.windows), "redo");
  }
});

test("a window's opening in world metres, its width and the lit window the daylight takes (D2)", () => {
  const s = w("W1", 2, 5);
  assert.deepEqual(segOf(s), { a: [1.25, -10], b: [3.125, -10] });
  assert.deepEqual(segOf({ side: "E", line: 32, from: -4, to: -2 }), { a: [20, -2.5], b: [20, -1.25] });
  assert.equal(widthOf(s), 1.875);
  assert.deepEqual(litOf(s, { sill: 0.9, head: 2.25 }), { a: [1.25, -10], b: [3.125, -10], sill: 0.9, head: 2.25 });
  assert.deepEqual(litOf({ ...s, sill_m: 0, head_m: 2.4 }, { sill: 0.9, head: 2.25 }), { a: [1.25, -10], b: [3.125, -10], sill: 0, head: 2.4 });
});
