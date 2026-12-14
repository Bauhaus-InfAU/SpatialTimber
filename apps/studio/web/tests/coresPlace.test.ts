// The cores placed automatically on a meaningful facade (H318, IN86; src/site/cores.ts): evenly spaced along the long
// facade that gets the least sun, the one facing north, from the site's north (`northDeg`, clockwise from the plan's up;
// the plan's y points down); without a north, the facade they stood on (else her seed's, the lower one). They keep
// their number, types and sizes, stay inside the outline, on the 0.625 m grid, one apartment (4.375 m) clear of the
// ends and of each other; a pick ("Use this building") places them so.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Shape } from "../src/building/her";
import { overSpacedSupportIds } from "../src/building/her";
import { coreAreaInside } from "../src/building/model";
import type { BuildingInputs } from "../src/building/model";
import { END_CLEAR, coreFacade, facing, placeCores, placedWords, stations } from "../src/site/cores";
import { withSite } from "../src/site/apply";
import type { P2, SiteRef } from "../src/site/plan";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import { seedBuilding, useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { placeAgainWords, selectionFacts } from "../src/site/SelectionBar";
import { buildingChangeWords } from "../src/studio/buildingWords";

const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const G = 0.625;
const onGrid = (v: number) => Math.abs(v / G - Math.round(v / G)) < 1e-6;
const box = (s: Shape) => ({ x0: Math.min(...s.points.map((p) => p.x)), x1: Math.max(...s.points.map((p) => p.x)), y0: Math.min(...s.points.map((p) => p.y)), y1: Math.max(...s.points.map((p) => p.y)) });
const site = (northDeg: number, roof: P2[][] = []): SiteRef => ({ id: "berlin-demonstrator", buildings: ["a"], anchor: { x: 0, z: 0 }, bearingDeg: (((90 - northDeg) % 360) + 360) % 360, roofHeight: 17.65, northDeg, setback: "first-grid-line", roof });

/** The architect's "test 26-12-01", building B2 (Stiftsweg 14, 16, 18): the outline, their three cores on the lower facade, north. */
const B2: BuildingInputs = {
  shapes: [
    { id: "contour-mx7ftrmgs5", kind: "contour", name: "Contour 1", points: rect(0, 0, 52.5, 9.375) },
    { id: "core-mx7ftzqt1v", kind: "core", name: "Core 1", points: [{ x: 10, y: 9.375 }, { x: 14.375, y: 9.375 }, { x: 14.375, y: 4.375 }, { x: 10, y: 4.375 }] },
    { id: "core-mx7fu3dh1w", kind: "core", name: "Core 2", points: [{ x: 26.25, y: 9.375 }, { x: 30.625, y: 9.375 }, { x: 30.625, y: 4.375 }, { x: 26.25, y: 4.375 }] },
    { id: "core-mx7fu5di1x", kind: "core", name: "Core 3", points: [{ x: 41.875, y: 9.375 }, { x: 46.25, y: 9.375 }, { x: 46.25, y: 4.375 }, { x: 41.875, y: 4.375 }] },
  ],
  supportPoints: [],
  types: [],
  program: { floors: 3, apartmentsPerCore: 4, corridorWidth: 1.5 },
  diversifyFloors: false,
  site: site(317.6794, [[[0, 0], [53.082, -0.006], [53.082, 9.864], [0, 9.862]]]),
};

/** The cores of `b` stand evenly along the facade at `line` (each in the middle of an equal stretch, to the grid), on
 *  the grid, inside the outline, one apartment clear of the ends and of each other. */
function assertPlaced(b: BuildingInputs, side: "up" | "down", line: number, x0: number, x1: number, n: number) {
  const outline = b.shapes.find((s) => s.kind === "contour")!;
  const cores = b.shapes.filter((s) => s.kind === "core").map((c) => ({ c, k: box(c) }));
  assert.equal(cores.length, n);
  const L = x1 - x0;
  cores.forEach(({ c, k }, i) => {
    assert.ok(Math.abs((side === "up" ? k.y0 : k.y1) - line) < 1e-9, `${c.name} stands on the ${side} facade: ${JSON.stringify(k)}`);
    assert.ok([k.x0, k.x1, k.y0, k.y1].every(onGrid), `${c.name} on the grid: ${JSON.stringify(k)}`);
    assert.ok(coreAreaInside([outline], [c]) > (k.x1 - k.x0) * (k.y1 - k.y0) * 0.999, `${c.name} inside the outline`);
    assert.ok(k.x0 - x0 >= END_CLEAR - 1e-9 && x1 - k.x1 >= END_CLEAR - 1e-9, `${c.name} one apartment clear of the ends`);
    if (i) assert.ok(k.x0 - cores[i - 1].k.x1 >= END_CLEAR - 1e-9, `${c.name} one apartment clear of the one before`);
    const mid = (k.x0 + k.x1) / 2, want = x0 + ((i + 0.5) * L) / n;
    assert.ok(Math.abs(mid - want) <= G / 2 + 1e-9, `${c.name} in the middle of its equal stretch: ${mid} vs ${want}`);
  });
}

test("north known: the architect's test 26-12-01 (B2): the three cores move from the lower facade to the upper one, which faces north-east", () => {
  const f = coreFacade(B2.shapes[0].points, B2.shapes.slice(1), 317.6794);
  assert.deepEqual(f, { side: "up", why: "north", facing: "north-east" });
  const r = placeCores(B2);
  assert.deepEqual([r.placed, r.dropped], [3, 0]);
  assertPlaced(r.building, "up", 0, 0, 52.5, 3);
  // number, names, ids and sizes kept (4.375 m along the facade, 5 m deep)
  const cores = r.building.shapes.filter((s) => s.kind === "core");
  assert.deepEqual(cores.map((c) => c.id), B2.shapes.slice(1).map((c) => c.id));
  assert.deepEqual(cores.map((c) => { const k = box(c); return [k.x0, k.x1 - k.x0, k.y1 - k.y0]; }), [[6.875, 4.375, 5], [24.375, 4.375, 5], [41.25, 4.375, 5]]);
  assert.equal(placedWords(r), "the 3 cores on the north-east facade, the one with the least sun, evenly spaced");
});

test("north known: north pointing down the plan puts the cores on the lower facade; a pick places them so", () => {
  const down = placeCores({ ...B2, site: site(180) });
  assert.equal(down.facade?.side, "down");
  assertPlaced(down.building, "down", 9.375, 0, 52.5, 3);
  // a new building (her seed: two Type 1 cores) picked on a roof whose north is up the plan
  const roof: P2[][] = [[[0, 0], [31.4, 0], [31.4, 12.0], [0, 12.0]]];
  const a = withSite(seedBuilding(), site(10, roof));
  assert.ok(a.proposed);
  const outline = a.building.shapes.find((s) => s.kind === "contour")!;
  assert.deepEqual(box(outline), { x0: 0, x1: 31.25, y0: 0, y1: 11.875 });
  assertPlaced(a.building, "up", 0, 0, 31.25, 2);
  // Type 1 cores keep their size: 5 m along the facade, 6.25 m deep
  assert.ok(a.building.shapes.filter((s) => s.kind === "core").every((c) => { const k = box(c); return k.x1 - k.x0 === 5 && k.y1 - k.y0 === 6.25; }));
  assert.equal(a.coresDropped, 0);
  assert.match(a.cores, /^the 2 cores on the north facade, the one with the least sun, evenly spaced$/);
  // IN93 (H328): the pick places the supports too, in the Supports layer's mode and span (independent, 6.25 m)
  assert.ok(a.building.supportPoints.length > 0, "the supports are placed with the building");
  assert.equal(overSpacedSupportIds(a.building.shapes.filter((s) => s.kind === "contour"), a.building.supportPoints).size, 0);
});

test("north unknown: the cores keep the facade they stood on, evenly spaced; her seed's lower facade otherwise", () => {
  const noSite = { ...B2, site: undefined };
  const r = placeCores(noSite);
  assert.deepEqual(r.facade, { side: "down", why: "today", facing: null });
  assertPlaced(r.building, "down", 9.375, 0, 52.5, 3);
  // cores on the upper facade stay on it
  const up = placeCores(r.building.shapes.length ? { ...noSite, shapes: placeCores(B2).building.shapes } : noSite);
  assert.equal(up.facade?.side, "up");
  assertPlaced(up.building, "up", 0, 0, 52.5, 3);
  // her seed (no site): two cores on the lower facade, spread evenly over its 40 m
  const seed = placeCores(seedBuilding());
  assert.deepEqual(seed.facade, { side: "down", why: "today", facing: null });
  assertPlaced(seed.building, "down", 3.75, -20, 20, 2);
  assert.equal(placedWords(seed), "the 2 cores on the facade they stood on, evenly spaced");
  // north along the building: both long facades get the same sun, so the cores keep theirs
  assert.equal(coreFacade(B2.shapes[0].points, B2.shapes.slice(1), 90)?.why, "today");
  assert.equal(coreFacade(B2.shapes[0].points, B2.shapes.slice(1), 90)?.side, "down");
});

test("the rules at the edges: too many cores for the length, an upright outline, compass words", () => {
  // 20 m: one apartment at each end and between two 5 m cores needs 23.125 m, so the second core is left out
  const short: BuildingInputs = { ...seedBuilding(), shapes: [{ id: "c", kind: "contour", name: "Contour 1", points: rect(0, 0, 20, 12.5) }, ...seedBuilding().shapes.filter((s) => s.kind === "core")], site: site(0) };
  const r = placeCores(short);
  assert.deepEqual([r.placed, r.dropped], [1, 1]);
  assertPlaced(r.building, "up", 0, 0, 20, 1);
  assert.match(placedWords(r), /1 core left out/);
  // an upright outline: the long facades are left and right; north to the right puts the cores on the right facade
  const tall: BuildingInputs = { ...seedBuilding(), shapes: [{ id: "c", kind: "contour", name: "Contour 1", points: rect(0, 0, 12.5, 40) }, ...seedBuilding().shapes.filter((s) => s.kind === "core")], site: site(90) };
  const t = placeCores(tall);
  assert.equal(t.facade?.side, "right");
  t.building.shapes.filter((s) => s.kind === "core").forEach((c) => {
    const k = box(c);
    assert.equal(k.x1, 12.5);
    assert.deepEqual([k.x1 - k.x0, k.y1 - k.y0], [6.25, 5], "a Type 1 core turned: 5 m along the facade, 6.25 m deep");
  });
  // stations: equal stretches of the whole facade when the ends allow it, else equal gaps
  assert.deepEqual(stations(0, 52.5, [4.375, 4.375, 4.375]), [6.875, 24.375, 41.25], "6.875 m clear of both ends");
  assert.deepEqual(stations(0, 25, [5, 5]), [5, 15], "equal gaps of 5 m when the equal stretches bring a core too near an end");
  assert.equal(stations(0, 20, [5, 5]), null);
  assert.deepEqual([facing("up", 0), facing("down", 0), facing("up", 317.6794), facing("right", 90)], ["north", "south", "north-east", "north"]);
  // nothing to place: no outline or no core
  const bare = { ...seedBuilding(), shapes: seedBuilding().shapes.filter((s) => s.kind === "contour") };
  assert.equal(placeCores(bare).building, bare);
});

test("a core's bar places them all again: one step of the one undo; its words name the facade", () => {
  assert.equal(placeAgainWords(B2), "Place all on the north-east facade");
  assert.equal(placeAgainWords(seedBuilding()), "Space all evenly", "no north: spaced evenly where they stand");
  const records: [BuildingInputs, BuildingInputs][] = [];
  let last: Building | null = null;
  const calls = [(s: Building) => s.load(B2), (s: Building) => s.pickOnCanvas({ shape: "core-mx7ftzqt1v" }, false), (s: Building) => s.placeCoresAgain()];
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
  const s = last as unknown as Building;
  assert.equal(selectionFacts(B2, ["core-mx7ftzqt1v"], null).cores, "Place all on the north-east facade");
  assert.equal(records.length, 1, "one step of the one undo");
  assert.equal(buildingChangeWords(records[0][0], records[0][1]), "moved 3 cores");
  assertPlaced(s.building, "up", 0, 0, 52.5, 3);
});
