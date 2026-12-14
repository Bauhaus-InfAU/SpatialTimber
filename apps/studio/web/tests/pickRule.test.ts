// H370 (the architect on v48, 2026-12-09): picking a building in 3D. One selection unless Shift; the building in use, when not
// selected, has a calm mark of its own (never a second orange building); the menu stands next to the building picked
// last; one click on "Use this building" switches the building, and one Ctrl+Z brings the old one back with the cores
// and supports set on it by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { footRoom, markOf, menuLine, menuPlace, MENU_ROOM, nextSelection, screenBox, startSelection } from "../src/site/pickRule";
import { pickedWords, withSite } from "../src/site/apply";
import type { BuildingInputs } from "../src/building/model";
import type { P2, SiteRef } from "../src/site/plan";
import { studioUndo } from "../src/studio/undo";
import { buildingStep, BUILDING_MERGE_MS } from "../src/ui/useStudioUndo";
import type { BuildingEdit } from "../src/ui/useStudioUndo";
import type { BuildingVersion } from "../src/studio/contract";

test("a click selects that building alone; Shift-click adds it or takes it out", () => {
  assert.deepEqual(nextSelection([], "a", false), ["a"]);
  assert.deepEqual(nextSelection(["a"], "b", false), ["b"], "the earlier pick is deselected");
  assert.deepEqual(nextSelection(["a", "b"], "c", false), ["c"]);
  assert.deepEqual(nextSelection(["a", "b"], "a", false), ["a"], "a click on one of several keeps that one alone");
  assert.deepEqual(nextSelection(["a"], "b", true), ["a", "b"], "Shift adds");
  assert.deepEqual(nextSelection(["a", "b"], "a", true), ["b"], "Shift on a selected one takes it out");
  assert.deepEqual(nextSelection([], "a", true), ["a"]);
});

test("the search starts with nothing selected, the focus with the building in use", () => {
  assert.deepEqual(startSelection("search", ["u1", "u2"]), []);
  assert.deepEqual(startSelection("focus", ["u1", "u2"]), ["u1", "u2"]);
  assert.deepEqual(startSelection("focus", null), []);
});

test("only the buildings selected are orange; the building in use keeps a calm mark of its own", () => {
  const s = { inUse: ["u1"], hovered: null, mode: "search" as const, phase: "pick" as const };
  // The architect's v48 case: another building clicked while the building in use stood there
  assert.equal(markOf("x", { ...s, selected: ["x"] }), "picking");
  assert.equal(markOf("u1", { ...s, selected: ["x"] }), "current", "the building in use is not a second orange building");
  assert.equal(markOf("y", { ...s, selected: ["x"] }), "base");
  // the building in use clicked: it is the selection ("Back to it")
  assert.equal(markOf("u1", { ...s, selected: ["u1"] }), "picked");
  // the building in use added to another by Shift: part of the new selection
  assert.equal(markOf("u1", { ...s, selected: ["x", "u1"] }), "picking");
  assert.equal(markOf("y", { ...s, selected: [], hovered: "y" }), "hover");
  assert.equal(markOf("u1", { ...s, selected: [], hovered: "u1" }), "hover");
  // focus: the building in use selected, the city plain
  assert.equal(markOf("u1", { ...s, mode: "focus", selected: ["u1"] }), "picked");
  assert.equal(markOf("y", { ...s, mode: "focus", selected: ["u1"], hovered: "y" }), "base");
  // counting the orange ones of a scene after a click
  const scene = ["u1", "x", "y", "z"];
  const orange = (sel: string[]) => scene.filter((id) => ["picking", "picked"].includes(markOf(id, { ...s, selected: sel })));
  assert.deepEqual(orange(nextSelection(["u1"], "x", false)), ["x"]);
  assert.deepEqual(orange(nextSelection(["x"], "y", true)), ["x", "y"]);
});

test("the menu's second line: the size, the height, Shift or how many are selected", () => {
  assert.equal(menuLine({ dims: [10.27, 35.88], height: 20.4, inUse: false, count: 1, cadastre: false }), "10.27 x 35.88 m · 20.4 m high · Shift-click adds roofs");
  assert.equal(menuLine({ dims: null, height: 18, inUse: false, count: 3, cadastre: false }), "18.0 m high · 3 buildings selected");
  assert.equal(menuLine({ dims: [10, 20], height: 18, inUse: true, count: 1, cadastre: false }), "10.00 x 20.00 m · 18.0 m high · the building in use");
});

test("the menu stands beside the building on screen, never over it, kept in the free room", () => {
  const view = { w: 1000, h: 760 }, menu = { w: 320, h: 56 };
  const free = (p: ReturnType<typeof menuPlace>) => p.at === "beside" && p.left >= MENU_ROOM.side && p.left + menu.w <= view.w - MENU_ROOM.side && p.top >= MENU_ROOM.top && p.top + menu.h <= view.h - MENU_ROOM.bottom;
  const overlaps = (p: ReturnType<typeof menuPlace>, b: { x0: number; y0: number; x1: number; y1: number }) => p.at === "beside" && p.left < b.x1 && p.left + menu.w > b.x0 && p.top < b.y1 && p.top + menu.h > b.y0;
  // room on the right: right of the outline, at its middle height
  const b1 = { x0: 300, y0: 300, x1: 420, y1: 420 };
  const p1 = menuPlace(b1, menu, view);
  assert.deepEqual(p1, { at: "beside", side: "right", left: 434, top: 332 });
  assert.ok(free(p1) && !overlaps(p1, b1));
  // near the right edge: left of it
  const b2 = { x0: 700, y0: 300, x1: 900, y1: 400 };
  const p2 = menuPlace(b2, menu, view);
  assert.equal(p2.at === "beside" && p2.side, "left");
  assert.ok(free(p2) && !overlaps(p2, b2));
  // as wide as the view: above, else below
  const b3 = { x0: 20, y0: 300, x1: 980, y1: 420 };
  const p3 = menuPlace(b3, menu, view);
  assert.equal(p3.at === "beside" && p3.side, "above");
  assert.ok(free(p3) && !overlaps(p3, b3));
  const b4 = { x0: 20, y0: 70, x1: 980, y1: 420 };
  const p4 = menuPlace(b4, menu, view);
  assert.equal(p4.at === "beside" && p4.side, "below");
  assert.ok(free(p4) && !overlaps(p4, b4));
  // high up: kept under the top's room
  const p5 = menuPlace({ x0: 300, y0: 0, x1: 400, y1: 40 }, menu, view);
  assert.ok(p5.at === "beside" && p5.top >= MENU_ROOM.top);
  // the whole view: nowhere beside it; off screen; phone width: the foot of the view
  assert.deepEqual(menuPlace({ x0: 0, y0: 0, x1: 1000, y1: 760 }, menu, view), { at: "bottom" });
  assert.deepEqual(menuPlace({ x0: 1200, y0: 300, x1: 1300, y1: 400 }, menu, view), { at: "bottom" });
  assert.deepEqual(menuPlace(null, menu, view), { at: "bottom" });
  assert.deepEqual(menuPlace(b1, menu, { w: 400, h: 760 }), { at: "bottom" });
});

test("the foot of the view stays free above the chat bar, which grows to three rows in a narrow view", () => {
  const view = { left: 340, top: 104, right: 740, bottom: 900 };
  // one row at a wide view: the bar's top 70 px above the view's foot; the least room 86 px holds
  assert.equal(footRoom(view, [{ left: 360, top: 830, right: 720, bottom: 886 }], 10, 86), 86);
  // three rows at 400 px (the H370 proof: the bar from 760 to 880): the menu and the pill stand above it
  assert.equal(footRoom(view, [{ left: 356, top: 760, right: 724, bottom: 882 }], 10, 86), 150);
  // a bar not over the view (another pane, or hidden with no size) changes nothing
  assert.equal(footRoom(view, [{ left: 760, top: 700, right: 1080, bottom: 880 }], 10, 86), 86);
  assert.equal(footRoom(view, [{ left: 0, top: 0, right: 0, bottom: 0 }], 10, 86), 86);
  assert.equal(footRoom(view, [], 10, 86), 86);
  // the menu beside a building then ends above the bar
  const p = menuPlace({ x0: 100, y0: 600, x1: 200, y1: 700 }, { w: 150, h: 60 }, { w: 400, h: 796 }, { ...MENU_ROOM, narrow: 0, bottom: 150 });
  assert.equal(p.at, "beside");
  if (p.at === "beside") assert.ok(p.top + 60 <= 796 - 150, `the menu ends above the bar: ${JSON.stringify(p)}`);
});

test("screenBox: the outline on screen from device coordinates, only the points in front of the camera", () => {
  assert.deepEqual(screenBox([{ x: -1, y: 1, z: 0.5 }, { x: 0, y: 0, z: 0.9 }], 200, 100), { x0: 0, y0: 0, x1: 100, y1: 50 });
  assert.deepEqual(screenBox([{ x: 0.5, y: -1, z: 0.5 }, { x: 9, y: 9, z: 1.2 }], 200, 100), { x0: 150, y0: 100, x1: 150, y1: 100 });
  assert.equal(screenBox([{ x: 0, y: 0, z: 1.5 }], 200, 100), null);
});

// ── one approval: one click switches the building, one Ctrl+Z brings the old one back with its cores and supports ──

const base = (over: Partial<BuildingInputs> = {}): BuildingInputs => ({
  shapes: [], supportPoints: [], types: [],
  program: { floors: 3, apartmentsPerCore: 4, corridorWidth: 1.5 } as BuildingInputs["program"],
  diversifyFloors: false, ...over,
});
const siteOf = (address: string, roof: P2[][], ids: string[]): SiteRef => ({ id: "berlin-demonstrator", buildings: ids, anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 20.4, northDeg: 0, setback: "first-grid-line", roof, address });
const oldSite = siteOf("Stiftsweg 14, 16, 18", [[[0, 0], [40, 0], [40, 12.5], [0, 12.5]]], ["s14", "s16", "s18"]);
const newSite = siteOf("Stiftsweg 36, 38", [[[0, 0], [35.88, 0], [35.88, 10.27], [0, 10.27]]], ["s36", "s38"]);

/** The architect's state: the old building with 3 cores and 23 supports set by hand (moved off where the chain put them). */
function handSet(): BuildingInputs {
  const placed = withSite(base(), oldSite).building;
  const contour = placed.shapes.find((s) => s.kind === "contour")!;
  const core = (i: number, x: number) => ({ id: `core-${i}`, kind: "core" as const, name: `Core ${i}`, points: [{ x, y: 2.5 }, { x: x + 5, y: 2.5 }, { x: x + 5, y: 8.75 }, { x, y: 8.75 }] });
  const supports = Array.from({ length: 23 }, (_, i) => ({ id: `support-${i}`, x: (i % 12) * 3.125, y: i < 12 ? 0.625 : 11.25 }));
  return { ...placed, shapes: [contour, core(1, 3.125), core(2, 16.25), core(3, 28.125)], supportPoints: supports as BuildingInputs["supportPoints"] };
}

test("one click: the message line says what was placed and that Ctrl+Z brings the old building back", () => {
  const before = handSet();
  const a = withSite(before, newSite);
  assert.equal(a.building.site?.address, "Stiftsweg 36, 38");
  const w = pickedWords(before, a, newSite);
  assert.match(w, /^Stiftsweg 36, 38 picked: the outline starts on the first full grid line inside the roof/);
  assert.match(w, /\. Ctrl\+Z brings back Stiftsweg 14, 16, 18 \(3 cores and 23 supports\)\.$/);
  assert.ok(!/Use this one instead\?/.test(w), "no question");
  // with a design in use: it stays in Variants
  assert.match(pickedWords(before, a, newSite, "S7: 17 apartments, 7 with an interior"), /Floor, Apartments and Walls start over, S7 stays in Variants\. Ctrl\+Z brings back Stiftsweg 14, 16, 18/);
  // a first pick (no building before): nothing to bring back
  const first = withSite(base(), oldSite);
  assert.ok(!/Ctrl\+Z/.test(pickedWords(base(), first, oldSite)));
});

test("one Ctrl+Z after the pick brings back the old building with its hand-set cores and supports", async () => {
  studioUndo.clear();
  const before = handSet();
  const snapshot = JSON.parse(JSON.stringify(before));
  const after = withSite(before, newSite).building;
  assert.notDeepEqual(after.shapes.filter((s) => s.kind === "core"), before.shapes.filter((s) => s.kind === "core"), "the pick placed the cores anew");
  // the pick is one change of the building (useBuilding's setBuilding records it as ui/useStudioUndo.ts does)
  const vs: BuildingVersion[] = [{ id: "B2", from: "B1", created: null, building: null, fixed: false, subdivisions: [] }];
  const edit: BuildingEdit = { before: { b: before, on: "B2", leave: null }, after };
  let put: BuildingInputs | null = null;
  const off = studioUndo.register("building", {
    undo: (e) => {
      const st = buildingStep("undo", e.data as BuildingEdit, { buildingInUse: "B2", current: null, buildings: vs }, null);
      if (st.kind !== "put") return { refused: st.kind };
      put = st.b;
      return "done";
    },
    redo: () => "done",
  });
  try {
    studioUndo.record("building", null, "Stiftsweg 36, 38 picked", edit, BUILDING_MERGE_MS, 1000);
    assert.equal(studioUndo.now().done.length, 1, "one step of the undo");
    const e = await studioUndo.undo();
    assert.equal(e?.words, "Stiftsweg 36, 38 picked");
    assert.ok(put, "one Ctrl+Z put a building back");
    const back = put as unknown as BuildingInputs;
    assert.deepEqual(JSON.parse(JSON.stringify(back)), snapshot, "the old building, as it was");
    assert.equal(back.site?.address, "Stiftsweg 14, 16, 18");
    assert.equal(back.shapes.filter((s) => s.kind === "core").length, 3);
    assert.equal(back.supportPoints.length, 23);
    assert.equal(studioUndo.now().done.length, 0);
  } finally {
    off();
    studioUndo.clear();
  }
});

// Variant A (2026-12-14): a selection that fails the building checks is drawn refused (grey, its roof hatched), every
// building of it alike (the checks are for the whole selection); a passing one stays orange.
test("a selection that fails the building checks: every building of it refused, the rest as before", () => {
  const s = { inUse: ["u1"], hovered: "y", mode: "search" as const, phase: "pick" as const };
  assert.equal(markOf("x", { ...s, selected: ["x"], refused: true }), "refused");
  assert.equal(markOf("x", { ...s, selected: ["x"], refused: false }), "picking");
  assert.equal(markOf("x", { ...s, selected: ["x"] }), "picking", "no checks: orange as before");
  // Shift: two buildings, one selection, one state
  const sel = ["x", "z"];
  assert.deepEqual(sel.map((id) => markOf(id, { ...s, selected: sel, refused: true })), ["refused", "refused"]);
  assert.deepEqual(sel.map((id) => markOf(id, { ...s, selected: sel, refused: false })), ["picking", "picking"]);
  // the others: the building in use keeps its calm mark, the hovered one lights up, the city is the city
  assert.equal(markOf("u1", { ...s, selected: sel, refused: true }), "current");
  assert.equal(markOf("y", { ...s, selected: sel, refused: true }), "hover");
  assert.equal(markOf("w", { ...s, selected: sel, refused: true }), "base");
  // the building in use selected as it is stays "picked" (it is not checked again)
  assert.equal(markOf("u1", { ...s, selected: ["u1"], refused: true }), "picked");
});
