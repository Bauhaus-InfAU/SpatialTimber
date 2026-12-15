// Editing in the Building step with Select always on (H308; IN82 part 2; R37, R38): a click selects an element, Shift
// adds one, a press on one of several keeps them and a drag moves them all; Delete removes every selected element;
// "+ Add" draws a core (always a rectangle) or places a support and Select comes back with the new element selected;
// the list only reports and a click selects (the roof, the outline, the grid, every core, every support); the bar's
// numbers; the canvas's tool bar has no modes, and Rect and Lines show only while an outline is drawn. The hook runs in
// react-dom/server as in tests/lock.test.ts: every call is made in its first render.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import type { BuildingInputs } from "../src/building/model";
import { moveGroup, moveOf, seedBuilding, useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { addingWords, gridGaps, selectionFacts } from "../src/site/SelectionBar";
import { selectedItem } from "../src/site/BuildingTools";
import { BuildingTab } from "../src/ui/BuildingTab";
import type { SiteRef } from "../src/site/plan";

/** The hook with `calls` made one per render, as events are (each sees the state the ones before it left). */
function run(calls: ((s: Building) => void) | ((s: Building) => void)[]): Building {
  const list = Array.isArray(calls) ? calls : [calls];
  let last: Building | null = null;
  let i = 0;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: () => undefined });
    const [, tick] = useState(0);
    last = s;
    if (i < list.length) {
      list[i++](s);
      tick((t) => t + 1);   // a render-phase update: React renders again, and the next call sees this one's state
    }
    return null;
  }
  renderToString(createElement(Probe));
  return last as unknown as Building;
}

test("a click selects, Shift adds, a click on an empty place clears; a press on one of several keeps them", () => {
  let ids: string[] = [];
  const r = run([
    (s) => {
      ids = s.building.shapes.filter((x) => x.kind === "core").map((c) => c.id);
      s.pickOnCanvas({ shape: ids[0] }, false);
    },
    (s) => s.pickOnCanvas({ shape: ids[1] }, true),
    (s) => s.pickOnCanvas({ shape: ids[1] }, true),   // her canvas calls twice for one click (press and click): no change
  ]);
  assert.deepEqual([...r.selection].sort(), [...ids].sort());
  assert.equal(r.selectedId, ids[1]);
  assert.deepEqual(r.also, [ids[0]]);
  const kept = run([
    (s) => s.pickOnCanvas({ shape: ids[0] }, false),
    (s) => s.pickOnCanvas({ shape: ids[1] }, true),
    (s) => s.pickOnCanvas({ shape: ids[0] }, false),   // a press (to drag) on one of the two
  ]);
  assert.equal(kept.selection.length, 2, "a press on one of several keeps them, so a drag moves them all");
  const cleared = run([(s) => s.pickOnCanvas({ shape: s.building.shapes[1].id }, false), (s) => s.pickOnCanvas({ grid: false }, false)]);
  assert.deepEqual([cleared.selection, cleared.picked], [[], null]);
  const grid = run((s) => s.pickOnCanvas({ grid: true }, false));
  assert.deepEqual(grid.picked, { kind: "grid" }, "an empty place on the roof selects the grid");
});

test("a drag of one of several moves them all; Delete removes every selected element", () => {
  const b = seedBuilding();
  const [c1, c2] = b.shapes.filter((s) => s.kind === "core");
  const contour = b.shapes.find((s) => s.kind === "contour")!;
  const moved = moveGroup(b, [c1.id, c2.id], { x: 1.25, y: 0 }, [contour]);
  for (const c of [c1, c2]) assert.deepEqual(moved.shapes.find((s) => s.id === c.id)!.points, c.points.map((p) => ({ x: p.x + 1.25, y: p.y })));
  assert.deepEqual(moved.shapes.find((s) => s.id === contour.id), contour, "the outline was not selected");
  assert.deepEqual(moveOf(c1.points, c1.points.map((p) => ({ x: p.x, y: p.y + 0.625 }))), { x: 0, y: 0.625 });
  assert.equal(moveOf(c1.points, c1.points.map((p, i) => (i ? p : { x: p.x + 1, y: p.y }))), null, "a handle's resize is not a move");
  // through the hook: a drag of the first sent by her canvas moves the second too
  const cores = (s: Building) => s.building.shapes.filter((x) => x.kind === "core");
  const r = run([
    (s) => s.pickOnCanvas({ shape: cores(s)[0].id }, false),
    (s) => s.pickOnCanvas({ shape: cores(s)[1].id }, true),
    (s) => s.onUpdateShape(cores(s)[1].id, cores(s)[1].points.map((p) => ({ x: p.x - 0.625, y: p.y }))),
  ]);
  const cs0 = b.shapes.filter((s) => s.kind === "core");
  const now = r.building.shapes.filter((s) => s.kind === "core");
  assert.equal(now[0].points[0].x, cs0[0].points[0].x - 0.625);
  assert.equal(now[1].points[0].x, cs0[1].points[0].x - 0.625);
  const del = run([(s) => s.selectItem("cores"), (s) => s.deleteSelected()]);
  assert.equal(del.building.shapes.filter((s) => s.kind === "core").length, 0);
  assert.equal(del.building.shapes.filter((s) => s.kind === "contour").length, 1);
  assert.deepEqual(del.selection, []);
});

test("+ Add: a core is a rectangle, then Select comes back with it selected; a support likewise; supports at once", () => {
  const r = run((s) => {
    s.setDrawMode("lines");
    s.add("core");
  });
  assert.deepEqual([r.tool, r.drawMode], ["core", "rectangle"]);
  // a core drawn: two corners, then Select is back with the new core selected
  const placed = run([(s) => s.add("core"), (s) => s.onDraftPoint({ x: -2.5, y: -5 }), (s) => s.onDraftPoint({ x: 2.5, y: 1.25 })]);
  const added = placed.building.shapes.filter((x) => x.kind === "core");
  assert.equal(added.length, 3);
  assert.deepEqual([placed.tool, placed.selectedId], ["select", added[2].id]);
  const outlineAdd = run((s) => s.add("outline"));
  assert.equal(outlineAdd.tool, "select", "an outline is offered only while there is none: the seed has one");
  const sup = run([
    (s) => s.add("support"),
    (s) => {
      const c = s.building.shapes.find((x) => x.kind === "contour")!;
      s.onAddSupport({ x: c.points[0].x + 2, y: c.points[0].y });
    },
  ]);
  assert.equal(sup.tool, "select", "Select comes back after a support is placed");
  assert.equal(sup.building.supportPoints.length, 1);
  assert.deepEqual(sup.selection, [sup.building.supportPoints[0].id], "the new support is selected");
  const gen = run((s) => s.add("supports"));
  assert.ok(gen.building.supportPoints.length > 4, "supports along the facades placed at once");
  assert.equal(gen.tool, "select");
  assert.equal(addingWords("core", "rectangle"), "Core: click two corners");
  assert.equal(addingWords("contour", "lines"), "Outline: click its corners, Enter closes it");
  assert.equal(addingWords("select", "rectangle"), null);
});

const SITE: SiteRef = { id: "x", buildings: ["b1"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 15.2, northDeg: 0, setback: "first-grid-line", roof: [[[-0.3125, -0.3], [12.8125, -0.3], [12.8125, 10.3], [-0.3125, 10.3]]], address: "Damerowstrasse 58B" };

test("the bar's numbers: the grid's gaps to the roof's edges, a core's size and place, several selected", () => {
  assert.deepEqual(gridGaps(-0.3125, 12.8125), [0.31, 0.31]);
  assert.deepEqual(gridGaps(0, 1.3), [0, 0.05]);
  const b: BuildingInputs = { ...seedBuilding(), site: SITE };
  const g = selectionFacts(b, [], { kind: "grid" });
  assert.equal(g.kind, "grid");
  assert.deepEqual(g.numbers, ["0.625 m", "to the roof's edges: 0.31 m at both ends along, 0.30 m at both ends across", "north 0°"]);
  const roof = selectionFacts(b, [], { kind: "roof" });
  assert.deepEqual([roof.title, roof.numbers[1]], ["Damerowstrasse 58B", "base at 15.2 m"]);
  const core = b.shapes.find((s) => s.kind === "core")!;
  const c = selectionFacts(b, [core.id], null);
  assert.deepEqual([c.title, c.kind, c.deletable, c.core?.id], ["Core 1", "core", true, core.id]);
  assert.deepEqual(c.numbers, ["5.00 m x 6.25 m", "8.13 m from the left, 7.50 m from the top"]);
  const out = selectionFacts(b, [b.shapes[0].id], null);
  assert.deepEqual(out.numbers, ["40.00 m x 13.75 m", "550 m²"]);
  const sev = selectionFacts(b, b.shapes.filter((s) => s.kind === "core").map((s) => s.id), null);
  assert.deepEqual([sev.title, sev.numbers[0]], ["2 selected", "2 cores"]);
  assert.equal(selectionFacts(b, [], null).kind, "none");
  assert.equal(selectionFacts({ ...b, site: undefined }, [], { kind: "grid" }).kind, "none", "no grid to select without a building picked");
});

// IN93 (H328) changed this test: the Building tab's five sections (Site, Outline, Grid, Cores, Supports, with Select on
// the plan, Select all, Generate, Clear all, Add by hand) became the address search, the building's card and three
// layer rows; a row opens its layer (its parameters here, its elements in orange on the plan). IN100 (H328b) changed it
// again: the locks gave way to a mark per layer, set or not yet, as on the step bar. IN118, IN120 (H355) changed it
// once more: the one address search of the page stands at the top of the tab (a real field now, the 3D canvas has none),
// and the three layers are stacked sections, all open at once, the active one marked (tests/briefRedesign.test.ts)
test("the Building tab (IN93, IN100, IN120): the search on top, three layer sections each marked set or not yet, no locks; the active one says what a change does; today's buttons are gone", () => {
  const r = run((s) => s.selectItem("cores"));
  assert.equal(selectedItem(r), "cores");
  const html = renderToString(createElement(BuildingTab, { s: r, onFind: () => undefined, layer: "cores", onLayer: () => undefined, facts: { hasSubdivision: true, nextVersion: "B2" } }));
  assert.equal((html.match(/type="search"/g) ?? []).length, 1, "one address search in the tab (IN118)");
  assert.match(html, /pick the building in the city in 3D/, "without a building yet the tab also offers the city in 3D");
  assert.deepEqual([...html.matchAll(/<b>(Outline|Cores|Supports)<\/b>/g)].map((x) => x[1]), ["Outline", "Cores", "Supports"]);
  assert.ok(!html.includes("ly-lock"), "no locks (IN100)");
  assert.equal((html.match(/<div data-layer="\w+"( data-set="")?>/g) ?? []).length, 3, "every layer says whether it is set (its summary says what is placed)");
  assert.match(html, /Count/);
  assert.match(html, /<div data-layer="cores"[^>]*><section class="st-ly-sec"[^>]* data-selected=""/, "the active layer");
  assert.match(html, /starts building B2: Floor, Apartments and Walls are made again/, "said before the edit");
  for (const gone of [">Undo<", ">Select on the plan<", ">Select all<", ">Generate<", ">Clear all<", ">+ Add by hand<", "<b>Grid</b>"]) assert.ok(!html.includes(gone), `${gone} is gone`);
  const grid = run((s) => s.selectItem("grid"));
  assert.equal(selectedItem(grid), "grid");
  const sup = run([(s) => s.add("supports"), (s) => s.selectItem("supports")]);
  assert.equal(selectedItem(sup), "supports");
  assert.equal(sup.selection.length, sup.building.supportPoints.length);
});

test("the canvas's tool bar: no modes, one + Add, Rect and Lines only while an outline is drawn, no Undo button anywhere", () => {
  const bc = readFileSync(new URL("../src/ui/BuildingCanvas.tsx", import.meta.url), "utf8");
  assert.ok(!/\["Select", "Outline", "Core", "Supports"\]/.test(bc), "the mode buttons are gone");
  assert.match(bc, /<AddMenu s=\{s\} \/>/);
  assert.match(bc, /\{s\.tool === "contour" && \(\s*<div className="st-seg">/);
  for (const f of ["../src/site/BuildingTools.tsx", "../src/ui/BuildingTab.tsx", "../src/ui/BuildingCanvas.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.ok(!/>Undo</.test(src), `${f} has an Undo button`);
  }
  const ub = readFileSync(new URL("../src/ui/useBuilding.ts", import.meta.url), "utf8");
  assert.ok(!/e\.key === "[1-4]"/.test(ub), "no mode keys");
});
