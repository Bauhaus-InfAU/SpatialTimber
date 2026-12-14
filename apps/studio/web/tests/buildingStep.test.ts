// The Building step's interface (H290; IN80, IN81): the address search over the site's addresses (the committed file
// of the Demonstrator's block), the grid a pick gets from "Use this building", and the tool list's ticks with the step
// bar's status line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addressOf, fold, matchAddresses } from "../src/site/addresses";
import type { Address } from "../src/site/addresses";
import { defaultGrid, northDeg, sceneToGrid, setbackProposal, sceneToPlan } from "../src/site/plan";
import type { P2 } from "../src/site/plan";
import { buildingStatus, toolItems } from "../src/site/tools";
import { prepare } from "../src/building/model";
import type { BuildingInputs } from "../src/building/model";

const FILE = new URL("../public/sites/berlin-demonstrator/addresses.json", import.meta.url);
const LIST: Address[] = JSON.parse(readFileSync(FILE, "utf-8")).addresses;

test("fold: umlauts, sharp s and 'str.' read as the full street name", () => {
  assert.equal(fold("Mendelstraße 10"), "mendelstrasse 10");
  assert.equal(fold("mendelstr. 10"), "mendelstrasse 10");
  assert.equal(fold("Würtzstr 3"), "wuertzstrasse 3");
  assert.equal(fold("  Klaustaler   Strasse "), "klaustaler strasse");
});

test("the search finds a street and number of the Demonstrator's block, best first", () => {
  const m = matchAddresses(LIST, "Mendelstraße 10");
  assert.equal(m[0].a, "Mendelstraße 10");
  assert.ok(m[0].b, "it has a building of the model");
  assert.equal(matchAddresses(LIST, "mendelstr 10")[0].a, "Mendelstraße 10");
  assert.equal(matchAddresses(LIST, "mendel 10")[0].a, "Mendelstraße 10");
  // a number narrows to the numbers that start with it; an exact number comes first
  const ten = matchAddresses(LIST, "Mendelstraße 1", 20).map((a) => a.n);
  assert.equal(ten[0], "1");
  assert.ok(ten.every((n) => n.startsWith("1")), ten.join(" "));
  // two words of a street
  assert.ok(matchAddresses(LIST, "klaustaler str 28").some((a) => a.a === "Klaustaler Straße 28"));
  assert.deepEqual(matchAddresses(LIST, "no such street"), []);
  assert.deepEqual(matchAddresses(LIST, "  "), []);
  // the addresses without a building of the model are never offered
  assert.ok(matchAddresses(LIST, "stiftsweg", 200).every((a) => a.b));
});

test("addressOf names a picked building by its addresses", () => {
  const a = matchAddresses(LIST, "Mendelstraße 12")[0];
  const line = addressOf(LIST, [a.b!]);
  assert.ok(line && line.startsWith("Mendelstraße 12"), String(line));
  assert.equal(addressOf(LIST, ["not-a-mesh"]), null);
});

const rect = (x0: number, z0: number, w: number, d: number, turn = 0): P2[] => {
  const c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180);
  return ([[0, 0], [w, 0], [w, d], [0, d]] as P2[]).map(([x, z]) => [x0 + x * c - z * s, z0 + x * s + z * c]);
};

test("defaultGrid: along the long side, +u to the east, centred on the roof (R33: equal offsets from both sides in each direction)", () => {
  for (const turn of [0, 17, 63, 90, 151]) {
    const ring = rect(10, -5, 40, 13.75, turn);
    const g = defaultGrid([ring])!;
    assert.ok(g, `turn ${turn}`);
    assert.ok(g.bearingDeg >= 0 && g.bearingDeg < 180, `bearing ${g.bearingDeg}`);
    const plan = ring.map(([x, z]) => sceneToPlan(x, z, g.anchor, g.bearingDeg));
    const xs = plan.map((p) => p[0]), ys = plan.map((p) => p[1]);
    // the long side along the plan's x
    assert.ok(Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys) + 20, `turn ${turn}: ${xs} / ${ys}`);
    // R33 (H300; before: the origin at the roof's top left corner): the outline set back to the first full grid line
    // keeps the same distance from both sides in each direction (40 m = 64 cells: none; 13.75 m = 22 cells: none; so
    // the grid's lines run along the roof's sides), within the rounding of the anchor (0.1 mm) and the bearing
    const prop = setbackProposal([plan]);
    assert.ok(prop, "a proposal fits");
    const px = prop.map((p) => p[0]), py = prop.map((p) => p[1]);
    const gaps = [Math.min(...px) - Math.min(...xs), Math.max(...xs) - Math.max(...px), Math.min(...py) - Math.min(...ys), Math.max(...ys) - Math.max(...py)];
    assert.ok(Math.abs(gaps[0] - gaps[1]) < 2e-3 && Math.abs(gaps[2] - gaps[3]) < 2e-3, `turn ${turn}: gaps ${gaps}`);
    assert.ok(Math.abs(northDeg(g.bearingDeg)) <= 360);
    void sceneToGrid;
  }
  assert.equal(defaultGrid([]), null);
});

test("defaultGrid: a roof that is no whole number of cells gets half the rest on each side (R33)", () => {
  // The architect's Damerowstrasse 58B to 58G was 31.64 m by 12.32 m: before, the outline lay at the roof's top left corner,
  // 30.63 by 11.88 m with the whole rest (1.01 m, 0.44 m) on the right and the bottom (review3/5.png)
  for (const turn of [0, 28, 107]) {
    const ring = rect(-40, 25, 31.64, 12.32, turn);
    const g = defaultGrid([ring])!;
    const plan = ring.map(([x, z]) => sceneToPlan(x, z, g.anchor, g.bearingDeg));
    const prop = setbackProposal([plan])!;
    const xs = plan.map((p) => p[0]), ys = plan.map((p) => p[1]);
    const px = prop.map((p) => p[0]), py = prop.map((p) => p[1]);
    const w = Math.max(...px) - Math.min(...px), h = Math.max(...py) - Math.min(...py);
    assert.ok(Math.abs(w - 31.25) < 1e-6 && Math.abs(h - 11.875) < 1e-6, `turn ${turn}: ${w} x ${h}`);
    const left = Math.min(...px) - Math.min(...xs), right = Math.max(...xs) - Math.max(...px);
    const top = Math.min(...py) - Math.min(...ys), bottom = Math.max(...ys) - Math.max(...py);
    assert.ok(Math.abs(left - 0.195) < 2e-3 && Math.abs(right - 0.195) < 2e-3, `turn ${turn}: left ${left}, right ${right}`);
    assert.ok(Math.abs(top - 0.2225) < 2e-3 && Math.abs(bottom - 0.2225) < 2e-3, `turn ${turn}: top ${top}, bottom ${bottom}`);
  }
});

const base = (over: Partial<BuildingInputs> = {}): BuildingInputs => ({
  shapes: [],
  supportPoints: [],
  types: [],
  program: { floors: 3, apartmentsPerCore: 4, corridorWidth: 1.5 } as BuildingInputs["program"],
  diversifyFloors: false,
  ...over,
});

test("the tool list: five items in order, each ticked when set, and the status line says what is next", () => {
  const empty = base();
  const items = toolItems(empty, prepare(empty));
  assert.deepEqual(items.map((i) => i.id), ["building", "outline", "grid", "cores", "supports"]);
  assert.equal(buildingStatus(items), "0 of 5 set: building and roof next");
  const contour = { id: "c1", kind: "contour" as const, name: "Contour 1", points: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 13.75 }, { x: 0, y: 13.75 }] };
  const core = { id: "k1", kind: "core" as const, name: "Core 1", points: [{ x: 5, y: 5 }, { x: 10, y: 5 }, { x: 10, y: 10 }, { x: 5, y: 10 }] };
  const site = { id: "berlin-demonstrator", buildings: ["m1"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 17.5, northDeg: 0, setback: "first-grid-line" as const, roof: [] };
  const drawn = base({ shapes: [contour, core] });
  assert.equal(buildingStatus(toolItems(drawn, prepare(drawn))), "2 of 5 set: building and roof next");
  const picked = base({ shapes: [contour, core], site });
  const it = toolItems(picked, prepare(picked), "Mendelstraße 10");
  assert.equal(buildingStatus(it), "4 of 5 set: supports next");
  assert.ok(it[0].value.startsWith("Mendelstraße 10, roof at 17.5 m"), it[0].value);
  assert.ok(it[1].value.startsWith("40.00 x 13.75 m"), it[1].value);
  const all = base({ shapes: [contour, core], site, supportPoints: [{ id: "s1", x: 0, y: 0 }] as BuildingInputs["supportPoints"] });
  assert.equal(buildingStatus(toolItems(all, prepare(all))), "5 of 5 set: ready for Floor");
});

test("roofDims: the width and length of a roof along the grid, to the centimetre", async () => {
  const { roofDims } = await import("../src/site/plan");
  const d = roofDims([[[0, 0], [19.964, 0], [19.964, 13.118], [0, 13.118]], [[25, 2], [27, 2], [27, 4]]])!;
  assert.equal(d.along, 27);
  assert.equal(d.across, 13.12);
  assert.equal(d.width, 13.12);
  assert.equal(d.length, 27);
  assert.equal(roofDims([]), null);
});

test("workOn: what a change of building would redo, nothing for the proposal alone", async () => {
  const { workOn, withSite } = await import("../src/site/apply");
  const roof: P2[][] = [[[0, 0], [20, 0], [20, 12], [0, 12]]];
  const site = { id: "berlin-demonstrator", buildings: ["m1"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 17.5, northDeg: 0, setback: "first-grid-line" as const, roof };
  const picked = withSite(base(), site).building;
  assert.equal(workOn(picked), null, "the proposed outline alone is no work");
  const core = { id: "k1", kind: "core" as const, name: "Core 1", points: [{ x: 5, y: 5 }, { x: 8, y: 5 }, { x: 8, y: 8 }, { x: 5, y: 8 }] };
  const withWork = { ...picked, shapes: [...picked.shapes, core], supportPoints: [{ id: "s1", x: 0, y: 0 }, { id: "s2", x: 5, y: 0 }] as BuildingInputs["supportPoints"] };
  assert.equal(workOn(withWork), "1 core and 2 supports");
  const moved = { ...withWork, shapes: withWork.shapes.map((s) => (s.kind === "contour" ? { ...s, points: s.points.map((p) => ({ x: p.x + 0.625, y: p.y })) } : s)) };
  assert.equal(workOn(moved), "The outline, 1 core and 2 supports");
  assert.equal(workOn(base()), null);
});

test("the city's matches follow the block's own, without repeats", async () => {
  const { mergeMatches } = await import("../src/site/addresses");
  const own = matchAddresses(LIST, "Mendelstraße 1", 3);
  const city: Address[] = [{ ...own[0], b: null }, { a: "Mendelstraße 100", s: "Mendelstraße", n: "100", x: 0, z: 0, b: null }];
  const m = mergeMatches(own, city, 8);
  assert.deepEqual(m.map((a) => a.a), [...own.map((a) => a.a), "Mendelstraße 100"]);
  assert.ok(m.slice(0, own.length).every((a) => a.b), "the block's own keep their building");
});

test("buildingTriangles: a box's six faces become twelve triangles with their area kept", async () => {
  const { buildingTriangles } = await import("../src/site/area");
  const P = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
  const box = [
    [P(0, 0, 0), P(4, 0, 0), P(4, 0, 3), P(0, 0, 3)], [P(0, 5, 0), P(0, 5, 3), P(4, 5, 3), P(4, 5, 0)],
    [P(0, 0, 0), P(0, 5, 0), P(4, 5, 0), P(4, 0, 0)], [P(0, 0, 3), P(4, 0, 3), P(4, 5, 3), P(0, 5, 3)],
    [P(0, 0, 0), P(0, 0, 3), P(0, 5, 3), P(0, 5, 0)], [P(4, 0, 0), P(4, 5, 0), P(4, 5, 3), P(4, 0, 3)],
  ];
  const t = buildingTriangles(box);
  assert.equal(t.length, 12 * 9);
  let area = 0;
  for (let i = 0; i < t.length; i += 9) {
    const ax = t[i + 3] - t[i], ay = t[i + 4] - t[i + 1], az = t[i + 5] - t[i + 2];
    const bx = t[i + 6] - t[i], by = t[i + 7] - t[i + 1], bz = t[i + 8] - t[i + 2];
    area += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
  }
  assert.ok(Math.abs(area - 2 * (4 * 3 + 5 * 3 + 4 * 5)) < 1e-6, String(area));
  // an L-shaped roof (not convex) keeps its area too
  const L = buildingTriangles([[P(0, 9, 0), P(6, 9, 0), P(6, 9, 2), P(2, 9, 2), P(2, 9, 6), P(0, 9, 6)]]);
  let la = 0;
  for (let i = 0; i < L.length; i += 9) la += Math.abs((L[i + 3] - L[i]) * (L[i + 8] - L[i + 2]) - (L[i + 5] - L[i + 2]) * (L[i + 6] - L[i])) / 2;
  assert.ok(Math.abs(la - 20) < 1e-6, String(la));
});
