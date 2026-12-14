// The windows' clash and information flags (H155, step W2 of WINDOWS.md; src/studio/windowFlags.ts): the page's flags equal
// to the server's on the golden file (fixtures/windows/flags.json, written by
// tests/integration/studio_fakes/windows_fixture.py from `stc_studio.window_flags`): the braced bays
// across the gables of the frame the page draws (studio/frame.ts `frameOf`) equal to the server's port on three buildings,
// and on 26 floors every flag in the very words (hand-made floors for each rule, floor 1 of the test project with the
// windows H153 drew and five more placed to clash on purpose); then the moves a drag makes (a window slid onto a wall
// and back, a wall of a plan moved under a window), the helpers of the chip and the red bars, and the rounding. H160
// (AP62): the plan editor's open kitchen (a Kitchen opened by room lines) counted with its room. H163 (AP65): per wall, a
// room's outside wall without a placed window counts as glazed (its wall to its loggia too), so "no window" and "less
// than an eighth" fire only where a room's own walls fall short.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { XY } from "../src/design/model";
import { frameOf } from "../src/studio/frame";
import { clashesOf, flagsOfWindow, m2, windowFlags } from "../src/studio/windowFlags";
import type { FlagApt, FlagWin, FlagsInput, WindowFlag } from "../src/studio/windowFlags";

const here = path.dirname(fileURLToPath(import.meta.url));
type Shape = { kind: string; points: { x: number; y: number }[] };
type Gold = {
  grid_m: number;
  gables: { name: string; building: { shapes: Shape[]; supportPoints: { id: string; x: number; y: number }[] }; bays: { a: XY; b: XY }[] }[];
  cases: (FlagsInput & { name: string; flags: WindowFlag[] })[];
};
const GOLD = JSON.parse(readFileSync(path.join(here, "fixtures", "windows", "flags.json"), "utf8")) as Gold;

test("the braced bays across the gables are the frame's the page draws, on every building of the golden file", () => {
  assert.equal(GOLD.grid_m, 0.625);
  assert.deepEqual(GOLD.gables.map((g) => g.bays.length), [2, 3, 0]);
  for (const g of GOLD.gables) {
    const ofKind = (k: string) => g.building.shapes.filter((s) => s.kind === k).map((s) => s.points.map((q) => [q.x, q.y] as XY));
    const f = frameOf(ofKind("contour"), ofKind("core"), g.building.supportPoints);
    const bays = f ? f.bays.filter((b) => b.gable).map((b) => ({ a: b.a, b: b.b })) : [];
    assert.deepEqual(bays, g.bays, g.name);
  }
});

test("every floor of the golden file gives the server's flags, in its very words", () => {
  assert.equal(GOLD.cases.length, 26);
  let n = 0;
  for (const c of GOLD.cases) {
    const got = windowFlags(c);
    assert.deepEqual(got, c.flags, c.name);
    n += got.length;
  }
  const kinds = new Set(GOLD.cases.flatMap((c) => c.flags.map((f) => f.kind)));
  assert.deepEqual([...kinds].sort(), ["clash", "eighth", "gable", "loggia", "no_window"]);
  assert.equal(n, 27);
});

const byName = (name: string) => GOLD.cases.find((c) => c.name === name)!;
const W = (id: string, side: FlagWin["side"], line: number, from: number, to: number): FlagWin => ({ id, side, line, from, to, sill_m: null, head_m: null });

test("a window slid along the facade: the clash comes and goes with the wall inside it, live", () => {
  const c = byName("a wall between two rooms ends in a window");
  const at = (from: number) => clashesOf(windowFlags({ ...c, windows: [W("W1", "S", 0, from, from + 2)] }));
  // the wall between the living room and the bedroom meets the south facade at x 2.5 (grid 4)
  assert.deepEqual(at(1).length, 0, "the window left of the wall");
  assert.deepEqual(at(2).length, 0, "its end at the wall: fine");
  assert.deepEqual(at(3).map((f) => [f.at, f.words]), [[[2.5, 0], "the wall between Living room and Bedroom ends in W1"]]);
  assert.deepEqual(at(4).length, 0, "its start at the wall: fine");
});

test("a wall of the plan moved under a window (the plan editor's drag): the clash follows the plan shown", () => {
  const c = byName("a wall between two rooms ends in a window");
  const win = [W("W1", "S", 0, 0, 4)];
  const plan = (x: number) => ({
    rooms: [
      { key: "l", type: "Living room", name: "Living room", area_m2: x * 5, rings: [[[0, 0], [x, 0], [x, 5], [0, 5]]] as XY[][] },
      { key: "b", type: "Bedroom", name: "Bedroom", area_m2: (5 - x) * 2.5, rings: [[[x, 0], [5, 0], [5, 2.5], [x, 2.5]]] as XY[][] },
      { key: "k", type: "Open kitchen", name: "Open kitchen", area_m2: (5 - x) * 2.5, rings: [[[x, 2.5], [5, 2.5], [5, 5], [x, 5]]] as XY[][] },
    ],
  });
  const apts = (x: number): FlagApt[] => c.apartments.map((a) => (a.id === "A1" ? { ...a, plan: plan(x) } : a));
  assert.deepEqual(clashesOf(windowFlags({ ...c, windows: win, apartments: apts(2.5) })).length, 0, "the wall at the window's end");
  assert.deepEqual(clashesOf(windowFlags({ ...c, windows: win, apartments: apts(1.875) })).map((f) => f.at), [[1.875, 0]]);
  assert.deepEqual(clashesOf(windowFlags({ ...c, windows: win, apartments: apts(3.125) })).length, 0, "the wall past the window");
});

test("the chip's flags of a window, the red bars, and what is never flagged", () => {
  const t = byName("test project, floor 1: and five more placed to clash on purpose");
  const f = windowFlags(t);
  assert.deepEqual(flagsOfWindow(f, "W13").map((x) => x.kind), ["clash", "loggia"]);
  assert.deepEqual(flagsOfWindow(f, "W7").map((x) => x.words), ["W7 lies behind the gable bracing (a steel diagonal in front of it)"]);
  // F1-04's living room: W3 alone gives less than an eighth; with W9 (half of it over the living room) enough
  const drawn = windowFlags(byName("test project, floor 1: the windows H153 drew"));
  assert.deepEqual(flagsOfWindow(drawn, "W3").map((x) => x.words), ["Living room has 3.38 m² of window for 34.38 m² of floor, less than one eighth"]);
  assert.deepEqual(flagsOfWindow(f, "W3"), []);
  assert.deepEqual(flagsOfWindow(f, "W1"), []);
  assert.deepEqual(clashesOf(f).map((x) => x.windows[0]), ["W9", "W10", "W11", "W13"]);
  // a window behind a frame column is no flag: W3 on the test project stands behind the column at x 0 (y -10)
  assert.ok(!flagsOfWindow(f, "W3").some((x) => x.kind === "clash" || x.kind === "gable"));
  // none of the flags blocks: they are lines of words, red only for the clash
  for (const x of f) assert.equal(x.tone, x.kind === "clash" ? "bad" : "info");
});

test("square metres rounded half up, the same on both sides", () => {
  assert.equal(m2(3.125), "3.13");
  assert.equal(m2(0.84375), "0.84");
  assert.equal(m2(34.381875), "34.38");
  assert.equal(m2(0), "0.00");
  assert.equal(m2(12.5), "12.50");
});

test("H160 and H163 (AP65): per wall, a wall without a placed window counts as glazed; the plan editor's open kitchen is counted with its room", () => {
  const words = (name: string) => windowFlags(byName(name)).map((f) => f.words);
  // the window in front of the loggia lights no room; the studio behind it keeps its walls without a window glazed
  assert.deepEqual(words("in front of the loggia"), ["W1 lies in front of the loggia, which is open: it lights no room"]);
  assert.deepEqual(words("a kitchen opened by room lines is one space with its living room (H160)"), []);
  assert.deepEqual(words("the same kitchen walled is a space of its own (H160)"), []);
  // the rules where they still fire: no outside wall, a small window on the only one, walls under 1.25 m
  assert.deepEqual(words("a room with no outside wall has no window (AP65)"), ["Bedroom has no window"]);
  assert.deepEqual(words("a small window on a room's only outside wall: less than an eighth (AP65)"), ["Bedroom has 0.84 m² of window for 14.06 m² of floor, less than one eighth"]);
  assert.deepEqual(words("outside walls shorter than 1.25 m without a window are not glazed (AP65)"), ["Bedroom has no window"]);
  // the glazed walls count toward the eighth: one module of window on the kitchen's north wall, and the living room's
  // three walls without one (16 modules of 1.35 m) for 18.75 m² of floor, enough
  const c = byName("a kitchen opened by room lines is one space with its living room (H160)");
  assert.deepEqual(windowFlags({ ...c, windows: [W("W1", "N", 8, 7, 8)] }).map((f) => f.words), []);
  // without the building's outline only a room's walls to a loggia count as outside walls
  assert.deepEqual(windowFlags({ ...c, contour: null, windows: [W("W1", "N", 8, 7, 8)] }).map((f) => f.words), [
    "Living room has 0.84 m² of window for 18.75 m² of floor, less than one eighth", "Bedroom has no window"]);
  // a window on the slim bedroom's south module: a window of its own, 0.84 m² for 3.13 m² of floor, enough
  const slim = byName("outside walls shorter than 1.25 m without a window are not glazed (AP65)");
  assert.deepEqual(windowFlags({ ...slim, windows: [...slim.windows, W("W2", "S", 0, 7, 8)] }).map((f) => f.words), []);
  // the room lines alone make the kitchen a zone: no clash where a room line meets the facade inside a window
  assert.ok(!windowFlags({ ...c, windows: [W("W1", "N", 8, 3, 5)] }).some((f) => f.kind === "clash"));
});
