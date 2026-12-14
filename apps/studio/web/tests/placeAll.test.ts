// IN91 (H320, extra part): "Place all" on a core's bar (and Place cores in the brief's Building tab) moves the cores and
// places the supports again at once, as one step of the one undo; after it no support is further apart than the span.
// IN134 (H367): the supports are placed by spacing (site/supportsSpaced.ts), deterministic, facing each other across the
// building, at the building's span, the hand ones that still fit kept. The building is test 26-12-01's B2
// (tests/fixtures/building_261201_B2.json, copied from the project; its supports, 22, made by her generator).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import type { BuildingInputs } from "../src/building/model";
import { overSpacedFor, placeCores, placeCoresAndSupports } from "../src/site/cores";
import { fillWideGaps } from "../src/site/supportsSpaced";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";

const B: BuildingInputs = JSON.parse(readFileSync(new URL("./fixtures/building_261201_B2.json", import.meta.url), "utf8"));
const contours = (b: BuildingInputs) => b.shapes.filter((s) => s.kind === "contour");
const cores = (b: BuildingInputs) => b.shapes.filter((s) => s.kind === "core");
let n = 0;
const nextId = () => `t-${++n}`;
const red = (b: BuildingInputs, span = 6.25) => overSpacedFor(contours(b), b.supportPoints, span).size;
const places = (b: BuildingInputs) => b.supportPoints.map((p) => `${p.x},${p.y}`).sort();
/** The supports on a facade line (y), by x. */
const xsAt = (b: BuildingInputs, y: number) => b.supportPoints.filter((p) => Math.abs(p.y - y) < 0.05).map((p) => Math.round(p.x * 1000) / 1000).sort((u, v) => u - v);

test("the fixture is the case of H318: her supports are red by today's rule, and the cores' placement alone leaves red ones", () => {
  assert.equal(B.supportPoints.length, 22);
  assert.ok(red(B) > 0, `red before: ${red(B)}`);
  const moved = placeCores(B, { nextId }).building;
  assert.ok(red(moved) > 0, "the supports only following the cores (H318) stay red");
});

test("Place all: the cores placed as H318 places them, then the supports placed by spacing; none too far apart, the same every time", () => {
  const ref = placeCores(B, { nextId });
  const first = placeCoresAndSupports(B, { nextId });
  for (let k = 0; k < 5; k++) {
    const r = placeCoresAndSupports(B, { nextId });
    assert.deepEqual(cores(r.building), cores(ref.building), "the cores stand where H318's placement puts them");
    assert.equal(red(r.building), 0, `run ${k}: ${red(r.building)} red`);
    assert.equal(r.overSpaced, 0);
    assert.deepEqual(places(r.building), places(first.building), "deterministic: no random draws");
  }
});

test("Place all keeps the building's span and the supports face each other on the two long facades", () => {
  const b5: BuildingInputs = { ...B, params: { offset: 0, cores: 2, supports: { mode: "independent", span: 5 }, coreSize: { width: 5, depth: 6.25 } } };
  const r = placeCoresAndSupports(b5, { nextId });
  assert.equal(red(r.building, 5), 0, "none further apart than the building's 5 m");
  const ys = [...new Set(contours(B).flatMap((c) => c.points.map((p) => p.y)))].sort((u, v) => u - v);
  assert.deepEqual(xsAt(r.building, ys[0]), xsAt(r.building, ys[ys.length - 1]), "both long facades carry the same places");
  const none = placeCoresAndSupports({ ...B, supportPoints: [] }, { nextId });
  assert.equal(red(none.building), 0);
});

test("Place all keeps a support adjusted by hand that still fits (IN93)", () => {
  const y1 = Math.max(...contours(B)[0].points.map((p) => p.y));
  const hand = { id: "h1", x: 3.125, y: y1, by: "hand" } as BuildingInputs["supportPoints"][number];
  const r = placeCoresAndSupports({ ...B, supportPoints: [...B.supportPoints, hand] }, { nextId });
  assert.ok(r.building.supportPoints.some((p) => p.id === "h1" && p.x === 3.125), "the hand support stays");
  assert.equal(red(r.building), 0);
});

test("a stretch over the span is cut evenly along the outline, around its corners, on the grid", () => {
  const sq = [{ id: "r", kind: "contour" as const, name: "r", points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }] }];
  const pts = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 6.875, y: 0 }];
  const out = fillWideGaps(sq, pts, nextId, 6.25);
  assert.equal(overSpacedFor(sq, out, 6.25).size, 0);
  // 30 m round: 6.875 m (11 steps) between a and b, 23.125 m (37 steps) on around: 1 + 3 new ones
  assert.equal(out.length - pts.length, 4);
  assert.ok(out.every((p) => Math.abs(p.x / 0.625 - Math.round(p.x / 0.625)) < 1e-9 && Math.abs(p.y / 0.625 - Math.round(p.y / 0.625)) < 1e-9), "on the grid");
});

/** The hook with `calls` made one per render (as tests/buildingSelect.test.ts), the changes it records for the undo. */
function run(calls: ((s: Building) => void)[], records: [BuildingInputs, BuildingInputs][]): Building {
  let last: Building | null = null;
  let i = 0;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: () => undefined, onRecord: (a, b) => records.push([a, b]) });
    const [, tick] = useState(0);
    last = s;
    if (i < calls.length) {
      calls[i++](s);
      tick((t) => t + 1);
    }
    return null;
  }
  renderToString(createElement(Probe));
  return last as unknown as Building;
}

test("Place all is one step of the one undo: one record, before it the old cores and supports, after it the new ones", () => {
  const records: [BuildingInputs, BuildingInputs][] = [];
  const r = run([(s) => s.load(B), () => records.splice(0), (s) => s.placeCoresAgain()], records);
  assert.equal(records.length, 1, `one change recorded: ${records.length}`);
  const [before, after] = records[0];
  assert.deepEqual(cores(before), cores(B), "undo brings the cores back");
  assert.deepEqual(before.supportPoints, B.supportPoints, "and the supports, in the same step");
  assert.notDeepEqual(cores(after), cores(B));
  assert.equal(red(after), 0);
  assert.equal(red(r.building), 0);
  assert.equal(r.overSpacedIds.size, 0, "the page marks no support red");
});
