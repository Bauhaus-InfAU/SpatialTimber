// IN93 (H328, package D): the building's layers on the plan, the page's pure side (studio/buildingLayers.ts): which dimensions
// show in which state (one set per object, 2026-12-04), the rows of the Building tab, Esc, the outline's edits
// on the plan, and the entry of the apartment outlines' edit in Floor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BuildingInputs } from "../src/building/model";
import { addCorner, changeWords, coreFree, dimsShown, dragCorner, dragEdge, drawCore, edgeDrag, layerEsc, layerRow, moveCore, outlineEntry, overlayDy, removeCorner, resizeCore, storeysStep } from "../src/studio/buildingLayers";
import type { Layer, LayerDrag } from "../src/studio/buildingLayers";
import { buildingDims } from "../src/studio/dims";
import { roofLabelBoxes } from "../src/site/RoofGuide";

const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

test("one set of dimensions per object: the roof and the outline always, edges only while one is dragged, core sizes only in Cores", () => {
  const layers: (Layer | null)[] = [null, "outline", "cores", "supports"];
  const drags: LayerDrag[] = [null, "edge", "corner", "core", "support"];
  for (const layer of layers)
    for (const drag of drags) {
      const d = dimsShown({ layer, drag });
      assert.equal(d.roof, true, "the roof's, orange, top and right");
      assert.equal(d.outline, true, "the outline's overall lines");
      assert.equal(d.roofDepthSide, -1, "the roof's depth on the left (the architect's correction 2026-12-04), the outline's on the right");
      assert.equal(d.edgeLabels, layer === "outline" && drag === "edge", `edge labels in ${layer} while ${drag}`);
      assert.equal(d.coreSizes, layer === "cores", `core sizes in ${layer}`);
    }
  // the outline's overall lines: the length below, the depth right of the outline (the roof's numbers stand top and left)
  const u = (px: number) => px * 0.05;
  const [len, depth] = buildingDims([[[0, 0], [10, 0], [10, 8], [0, 8]]], 0.5, u);
  assert.equal(len.axis, "x");
  assert.ok(len.at > 8, "below");
  assert.equal(depth.axis, "y");
  assert.ok(depth.at > 10, "right of the outline");
  assert.deepEqual(depth.labels, ["8.00"]);
  const boxes = roofLabelBoxes({ roof: [[[0, 0], [12, 0], [12, 6], [0, 6]]] } as never, u);
  assert.ok(boxes[1][2] < 0, "the roof's depth number left of the roof");
  assert.ok(boxes[0][3] < 0, "the roof's length number above the roof");
});

const B: BuildingInputs = {
  shapes: [
    { id: "c", kind: "contour", name: "Contour 1", points: rect(0, 0, 31.25, 11.875) },
    { id: "k1", kind: "core", name: "Core 1", points: rect(5, 0, 10, 4.375), by: "hand" } as never,
    { id: "k2", kind: "core", name: "Core 2", points: rect(20, 0, 25, 4.375) },
  ],
  supportPoints: [{ id: "s1", x: 0, y: 0 }, { id: "s2", x: 5, y: 0, by: "hand" } as never],
  types: [],
  program: { floors: 3 } as never,
  diversifyFloors: false,
  params: { offset: 0, cores: 2, supports: { mode: "independent", span: 6.25 } },
};

test("the rows of the Building tab: the value in the architect's numbers, the hand adjustments, what a change does", () => {
  const f = { hasSubdivision: true, red: 2, nextVersion: "B6" };
  const o = layerRow("outline", B, f);
  assert.equal(o.value, "31.25 x 11.87⁵ m · offset to the first grid line");
  assert.equal(o.hand, "");
  assert.equal(o.keeps, false);
  assert.match(o.change, /starts building B6: Floor, Apartments and Walls are made again/);
  const c = layerRow("cores", B, f);
  assert.equal(c.value, "2 · least sun");
  assert.equal(c.hand, "1 adjusted by hand");
  // fewer placed than asked for (one found no room, or was removed by hand): both numbers (H328, Damerowstrasse 57)
  assert.equal(layerRow("cores", { ...B, params: { ...B.params!, cores: 3 } }, f).value, "2 of 3 · least sun");
  const s = layerRow("supports", B, f);
  assert.equal(s.value, "2 · 2 too far apart · max. span 6.25 m");
  assert.equal(s.keeps, true);
  assert.match(s.change, /keeps the floor plan, the apartments and their interiors/);
  assert.equal(layerRow("outline", { ...B, params: { ...B.params!, offset: 2 } }, f).value, "31.25 x 11.87⁵ m · offset 2 grid steps in");
  // before Floor nothing is lost: nothing to say
  assert.deepEqual(changeWords("cores", { hasSubdivision: false, nextVersion: null }), { change: "", keeps: true });
});

test("Esc in a layer: the selection first, then the layer; nothing while typing or with no layer open", () => {
  assert.equal(layerEsc({ layer: "supports", selected: true, typing: false }), "clear");
  assert.equal(layerEsc({ layer: "supports", selected: false, typing: false }), "close");
  assert.equal(layerEsc({ layer: "cores", selected: false, typing: true }), null);
  assert.equal(layerEsc({ layer: null, selected: false, typing: false }), null);
});

test("the outline edited on the plan: an edge moves across itself, a corner keeps its edges' directions, both on the grid", () => {
  const r = rect(0, 0, 20, 10);
  // the bottom edge (point 2 to 3, y = 10) dragged to y 11.3: snapped to 11.25
  assert.deepEqual(dragEdge(r, 2, { x: 7, y: 11.3 }), rect(0, 0, 20, 11.25));
  // the right edge (1 to 2, x = 20) to x 18.1: 18.125
  assert.deepEqual(dragEdge(r, 1, { x: 18.1, y: 3 }), rect(0, 0, 18.125, 10));
  // onto the opposite edge: folded, refused
  assert.equal(dragEdge(r, 1, { x: 0, y: 3 }), null);
  // the corner (20, 10) to (22.4, 8.1): its neighbours follow on the shared coordinates
  assert.deepEqual(dragCorner(r, 2, { x: 22.4, y: 8.1 }), rect(0, 0, 22.5, 8.125));
  assert.deepEqual(moveCore(rect(5, 0, 10, 4.375), { x: 6, y: 1 }, { x: 7.3, y: 1.1 }), rect(6.25, 0, 11.25, 4.375));
});

// H365 (2026-12-09, test 26-12-04, building B12 with the Outline layer open): "aligning two lines does not work, it
// might be good to be able add control point by double clicking on existing line and removing them by double clicking on
// them". B12's outline as saved in that project (y down): a step at the lower left, a bump at the top.
const B12 = [[0, 0.625], [6.25, 0.625], [6.25, 0], [9.375, 0], [9.375, 1.25], [15.625, 1.25], [15.625, 12.5], [0.625, 12.5], [0.625, 10], [0, 10]].map(([x, y]) => ({ x, y }));
// what the architect marked: the left notch gone (the long left edge in at x 0.625), the top bump gone (down to y 0.625)
const LEFT_ALIGNED = [[0.625, 0.625], [6.25, 0.625], [6.25, 0], [9.375, 0], [9.375, 1.25], [15.625, 1.25], [15.625, 12.5], [0.625, 12.5]];
const TOP_ALIGNED = [[0, 0.625], [9.375, 0.625], [9.375, 1.25], [15.625, 1.25], [15.625, 12.5], [0.625, 12.5], [0.625, 10], [0, 10]];
const BOTH = [[0.625, 0.625], [9.375, 0.625], [9.375, 1.25], [15.625, 1.25], [15.625, 12.5], [0.625, 12.5]];
/** the same closed outline, whichever corner it starts at */
const ringOf = (pts: readonly { x: number; y: number }[] | null | undefined) => {
  assert.ok(pts, "an outline, not a refusal");
  const k = pts.map((p) => `${+p.x.toFixed(6)},${+p.y.toFixed(6)}`);
  const i = k.indexOf([...k].sort()[0]);
  return [...k.slice(i), ...k.slice(0, i)];
};
const want = (xy: number[][]) => ringOf(xy.map(([x, y]) => ({ x, y })));

test("H365: lining an edge up with a parallel one takes the step between them away (the architect's two cases on B12)", () => {
  // the long left edge (corner 9 to corner 0, x 0) dragged right to x 0.65: snapped to 0.625, the step at the lower left goes
  assert.deepEqual(ringOf(dragEdge(B12, 9, { x: 0.65, y: 5 })), want(LEFT_ALIGNED));
  // the top bump's edge (corner 2 to 3, y 0) dragged down to y 0.6: the bump goes, the top edge runs on to the next step
  assert.deepEqual(ringOf(dragEdge(B12, 2, { x: 7, y: 0.6 })), want(TOP_ALIGNED));
  // both, one after the other: six corners
  assert.deepEqual(ringOf(dragEdge(dragEdge(B12, 9, { x: 0.65, y: 5 })!, 2, { x: 7, y: 0.6 })), want(BOTH));
  // the same by a corner: the step's outer corner (0, 10) dragged onto its inner one
  assert.deepEqual(ringOf(dragCorner(B12, 9, { x: 0.6, y: 10.1 })), want(LEFT_ALIGNED));
  // an edge dragged past its neighbour's line is still a valid outline (the short edge turns round), not refused
  assert.equal(edgeDrag(B12, 9, { x: 1.25, y: 5 }).points?.length, 10);
});

test("H365: a refused edit says why: no floor, crossing itself, inside out; the outline stays", () => {
  const r = rect(0, 0, 20, 10);
  assert.match(edgeDrag(r, 1, { x: 0, y: 3 }).why ?? "", /leaves no floor: the outline stays as it was/);
  assert.match(edgeDrag(r, 1, { x: -5, y: 3 }).why ?? "", /turns the outline inside out/);
  // a U: the bottom of its notch dragged down past the outline's far edge makes the outline cross itself
  const U = [[0, 0], [5, 0], [5, 6], [10, 6], [10, 0], [15, 0], [15, 10], [0, 10]].map(([x, y]) => ({ x, y }));
  assert.match(edgeDrag(U, 2, { x: 7, y: 12.5 }).why ?? "", /That move makes the outline cross itself: the outline stays as it was/);
  assert.equal(dragEdge(U, 2, { x: 7, y: 12.5 }), null, "the drag keeps the last allowed outline");
  // touching counts too: the notch's bottom onto the far edge pinches the outline
  assert.match(edgeDrag(U, 2, { x: 7, y: 10 }).why ?? "", /cross itself/);
  assert.ok(edgeDrag(U, 2, { x: 7, y: 8.1 }).points, "a deeper notch is fine");
});

test("H365: a double-click on an edge adds a corner on the grid; dragging one part of the split edge makes a step", () => {
  const r = rect(0, 0, 20, 10);
  const a = addCorner(r, 0, { x: 7.4, y: 0.2 });
  assert.deepEqual(a.points, [{ x: 0, y: 0 }, { x: 7.5, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 0, y: 10 }]);
  // on a corner: refused in words
  assert.match(addCorner(r, 0, { x: 0.1, y: 0 }).why ?? "", /Too close to a corner/);
  // the left part of the top edge (corner 0 to the new corner 1) dragged up: a step at x 7.5, no sloping edge
  const up = dragEdge(a.points!, 0, { x: 3, y: -1.3 })!;
  assert.deepEqual(ringOf(up), want([[0, -1.25], [7.5, -1.25], [7.5, 0], [20, 0], [20, 10], [0, 10]]));
  // the right part dragged down instead
  assert.deepEqual(ringOf(dragEdge(a.points!, 1, { x: 15, y: 2.5 })), want([[0, 0], [7.5, 0], [7.5, 2.5], [20, 2.5], [20, 10], [0, 10]]));
  // a drag elsewhere keeps the added corner (it is not tidied away until it is used)
  assert.deepEqual(ringOf(dragEdge(a.points!, 2, { x: 22.5, y: 4 })), want([[0, 0], [7.5, 0], [22.5, 0], [22.5, 10], [0, 10]]));
  // the added corner itself slides along its line (the drag across it is ignored)
  assert.deepEqual(ringOf(dragCorner(a.points!, 1, { x: 11.2, y: 3 })), want([[0, 0], [11.25, 0], [20, 0], [20, 10], [0, 10]]));
  // a corner beside an added one: the neighbour on the straight line stays and a step is made there
  assert.deepEqual(ringOf(dragCorner(a.points!, 0, { x: 1.25, y: -1.25 })), want([[1.25, -1.25], [7.5, -1.25], [7.5, 0], [20, 0], [20, 10], [1.25, 10]]));
});

test("H365: a double-click on a corner removes it: a step goes and its edges meet; a rectangle has none to spare", () => {
  // the step's outer corner (0, 10): the long left edge comes in to line up with the short one (the architect's left case)
  assert.deepEqual(ringOf(removeCorner(B12, 9).points), want(LEFT_ALIGNED));
  // the bump's corner (6.25, 0): the bump goes (the architect's top case)
  assert.deepEqual(ringOf(removeCorner(B12, 2).points), want(TOP_ALIGNED));
  // the step's inner corner (0.625, 10): the short edge goes out instead, the left edge runs down to the bottom
  assert.deepEqual(ringOf(removeCorner(B12, 8).points), want([[0, 0.625], [6.25, 0.625], [6.25, 0], [9.375, 0], [9.375, 1.25], [15.625, 1.25], [15.625, 12.5], [0, 12.5]]));
  // an L: its inner corner fills the notch
  const L = [[0, 0], [10, 0], [10, 5], [6, 5], [6, 10], [0, 10]].map(([x, y]) => ({ x, y }));
  assert.deepEqual(ringOf(removeCorner(L, 3).points), want([[0, 0], [10, 0], [10, 10], [0, 10]]));
  // a corner added on a straight edge simply goes again
  const r = rect(0, 0, 20, 10);
  assert.deepEqual(removeCorner(addCorner(r, 0, { x: 7.4, y: 0 }).points!, 1).points, r);
  // a rectangle: no corner to spare
  assert.match(removeCorner(r, 2).why ?? "", /Removing that corner leaves no floor: the outline stays as it was/);
  // never a sloping edge on an axis-parallel outline
  for (let i = 0; i < B12.length; i++) {
    const o = removeCorner(B12, i);
    if (!o.points) continue;
    const pts = o.points;
    assert.ok(pts.every((p, k) => { const q = pts[(k + 1) % pts.length]; return Math.abs(p.x - q.x) < 1e-9 || Math.abs(p.y - q.y) < 1e-9; }), `corner ${i}: axis-parallel`);
  }
});

test("H365: a sloping edge keeps today's behaviour: not dragged itself, its corners move as before, a corner can be added on it", () => {
  const s = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 12.5, y: 10 }, { x: 0, y: 10 }];
  assert.equal(dragEdge(s, 1, { x: 15, y: 5 }), null);
  assert.match(edgeDrag(s, 1, { x: 15, y: 5 }).why ?? "", /sloping edge/);
  // the bottom edge dragged down: the sloping edge's lower corner follows, the slope changes
  assert.deepEqual(dragEdge(s, 2, { x: 5, y: 11.25 }), [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 12.5, y: 11.25 }, { x: 0, y: 11.25 }]);
  // the corner (12.5, 10) moved: its horizontal neighbour follows in y, the sloping edge turns
  assert.deepEqual(dragCorner(s, 2, { x: 13.7, y: 11.3 }), [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 13.75, y: 11.25 }, { x: 0, y: 11.25 }]);
  // a corner on the sloping edge, at the nearest point of it; removing it joins its neighbours again
  const a = addCorner(s, 1, { x: 12, y: 4 });
  assert.equal(a.points?.length, 5);
  assert.deepEqual(removeCorner(a.points!, 2).points, s);
  // removing a corner at a sloping edge joins its neighbours (a triangle)
  assert.deepEqual(removeCorner(s, 1).points, [{ x: 0, y: 0 }, { x: 12.5, y: 10 }, { x: 0, y: 10 }]);
});

test("Edit apartment outlines: shown in Floor with a floor plan, on the plan, while not editing; refused in words with a layer open", () => {
  const ok = { hasSubdivision: true, floorStep: true, layerOpen: false, editing: false, plan: true };
  assert.deepEqual(outlineEntry(ok), { show: true, refuse: null });
  assert.match(outlineEntry({ ...ok, layerOpen: true }).refuse ?? "", /Close the building layer first/);
  assert.equal(outlineEntry({ ...ok, floorStep: false }).show, false, "Apartments and Walls: not here");
  assert.equal(outlineEntry({ ...ok, hasSubdivision: false }).show, false);
  assert.equal(outlineEntry({ ...ok, editing: true }).show, false);
  assert.equal(outlineEntry({ ...ok, plan: false }).show, false, "3D or Variants");
});

// IN100 (H328b): in v44 (the architect's project test 26-12-04, S8 in Apartments) "Pick another building" opened the city in
// 3D with the search, but the designed storeys stayed on the roof: a click on a neighbour coloured it and no card with
// "Use this building" came, so no building could be picked. While another building is searched for there are no storeys.
test("picking another building in 3D: no designed storeys while the city is searched, so a click picks a building", () => {
  for (const step of ["floor", "apartments", "walls"]) {
    assert.equal(storeysStep(step, "search"), null, `${step}: searching, the storeys go`);
    assert.equal(storeysStep(step, "focus"), step, `${step}: the building in use shows its storeys`);
  }
  assert.equal(storeysStep("building", "focus"), null);
  assert.equal(storeysStep(undefined, "focus"), null);
});

test("each layer row says whether it is set (IN100)", () => {
  const f = { hasSubdivision: false, red: 0, nextVersion: null };
  assert.deepEqual((["outline", "cores", "supports"] as const).map((l) => layerRow(l, B, f).set), [true, true, true]);
  const empty = { ...B, shapes: [], supportPoints: [] };
  assert.deepEqual((["outline", "cores", "supports"] as const).map((l) => layerRow(l, empty, f).set), [false, false, false]);
});

// IN101 (H328b): on v44 with Floor 3 shown alone, the Cores and the Outline layers were drawn on every storey's stacked
// place (two orange squares under floor 3, over the map). The layer is drawn once: on the floor shown, at its true place.
test("the open layer is drawn once, on the floor the plan shows (IN101)", () => {
  const off = 18.75;
  const src = readFileSync(new URL("../src/ui/LayerOverlay.tsx", import.meta.url), "utf8");
  assert.ok(!/Array\.from\(\{ length: Math\.max\(1, floors\) \}/.test(src), "no copy of the layer per storey");
  assert.equal((src.match(/className="ly-line"/g) ?? []).length, 1, "the outline drawn once");
  assert.equal((src.match(/className=\{`ly-core\$/g) ?? []).length, 1, "the cores drawn once");
  // the floor selector: one floor picked sits at the first floor's place (the camera moved), so the layer is there
  assert.equal(overlayDy({ pick: 2, pose: { f: 2 } }, off), 0, "Floor 3 alone");
  assert.equal(overlayDy({ pick: 0, pose: { f: 0 } }, off), 0, "Floor 1 alone");
  assert.equal(overlayDy({ pick: "all", pose: { f: 0 } }, off), 0, "All: on floor 1");
  assert.equal(overlayDy(null, off), 0, "no selector: floor 1");
  // while the selector rolls from floor 1 to floor 3, the layer goes with floor 3
  assert.equal(overlayDy({ pick: 2, pose: { f: 1 } }, off), off);
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<LayerOverlay [^\n]*floor=\{floorShown\}/, "the overlay follows the floor selector's state");
});

// IN102 (H328c): the architect on v44, "I cannot draw or edit cores, they are only placed automatically". With the Cores layer
// open a core is resized by its edges and corners, and a new one drawn as a rectangle on free floor; on the grid, as her
// cores drawn by hand ("+ Add" before IN93) snapped.
test("cores by hand: resize by an edge or a corner, draw a new one on free floor, on the grid (IN102)", () => {
  const k = [{ x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6.25 }, { x: 5, y: 6.25 }];
  // the right edge dragged out by 1.3 m: snapped to 1.25
  assert.deepEqual(resizeCore(k, { x: 1 }, { x: 11.3, y: 3 }), [{ x: 5, y: 0 }, { x: 11.25, y: 0 }, { x: 11.25, y: 6.25 }, { x: 5, y: 6.25 }]);
  // the lower left corner
  assert.deepEqual(resizeCore(k, { x: 0, y: 1 }, { x: 4.1, y: 7.4 }), [{ x: 4.375, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 7.5 }, { x: 4.375, y: 7.5 }]);
  // never smaller than two grid steps, never turned inside out
  assert.deepEqual(resizeCore(k, { x: 1 }, { x: 2, y: 3 }), [{ x: 5, y: 0 }, { x: 6.25, y: 0 }, { x: 6.25, y: 6.25 }, { x: 5, y: 6.25 }]);
  // a rectangle dragged from one corner to the other, either way round
  assert.deepEqual(drawCore({ x: 12.4, y: 0.1 }, { x: 16.3, y: 5.2 }), [{ x: 12.5, y: 0 }, { x: 16.25, y: 0 }, { x: 16.25, y: 5 }, { x: 12.5, y: 5 }]);
  assert.deepEqual(drawCore({ x: 16.3, y: 5.2 }, { x: 12.4, y: 0.1 }), drawCore({ x: 12.4, y: 0.1 }, { x: 16.3, y: 5.2 }));
  assert.equal(drawCore({ x: 1, y: 1 }, { x: 1.5, y: 6 }), null, "too thin to be a core");
  // where it may go: inside the outline, clear of the other cores
  const outline = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 0, y: 10 }];
  assert.equal(coreFree(drawCore({ x: 12.5, y: 0 }, { x: 16.25, y: 5 })!, outline, [k]), null);
  assert.match(coreFree(drawCore({ x: 17.5, y: 0 }, { x: 22.5, y: 5 })!, outline, [k]) ?? "", /inside the outline/);
  assert.match(coreFree(drawCore({ x: 8.75, y: 0 }, { x: 12.5, y: 5 })!, outline, [k]) ?? "", /another core/);
});
