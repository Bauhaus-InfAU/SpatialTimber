// The design report's pure parts (src/report/*): a length as on a drawn plan, the dimension chains of a rectangle and of an
// L, the scale a storey gets, where the labels stand, the roofs' tones, their shadows and the distances on the site plan,
// what the figures are taken from, and every sentence by the state of the project. The sheets themselves, drawn from
// these, are in reportSheets.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PROJECT } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/lang";
import { REPORT } from "../src/texts/report";
import type { Verdict } from "../src/texts/report";
import { barSteps, dimChains, dimText, edgesOf, figures, marginsOf, scaleFor, uniq } from "../src/report/dims";
import { placeLabels } from "../src/report/labels";
import type { LabelIn } from "../src/report/labels";
import { cadastreOnly, distancesOf, dotsIn, freerSide, houseNumbers, middleOnSite, normalOf, roofOf, roofShadow, shadowOf, sitePlanOf, thinned, toneOf, unionOf, areaOf } from "../src/report/siteGeo";
import type { OutEdge } from "../src/report/siteGeo";
import { STOREY_H } from "../src/report/size";
import { factsOf, livingArea, notesOf, shapeOf, sheetsOf, splitAddress } from "../src/report/model";
import { parseKept, readKept, reportKey, writeKept } from "../src/report/keep";
import { siteForPrint } from "../src/report/useSiteData";
import type { SiteState } from "../src/report/useSiteData";
import { STOREY_M } from "../src/site/storeys";
import { gridOf } from "../src/studio/walls";
import type { XY } from "../src/design/model";
import { L_SHAPE, RECT, blank, project } from "./fixtures/reportProject";

const en = textsIn(REPORT, "en"), de = textsIn(REPORT, "de");
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) < tol;

// ── lengths ──
test("a length: metres with two decimals, below one metre whole centimetres, what is left raised", () => {
  assert.deepEqual(dimText(3.125), { main: "3.12", half: "5" });
  assert.deepEqual(dimText(3.125, "de"), { main: "3,12", half: "5" });
  assert.deepEqual(dimText(0.625), { main: "62", half: "5" });
  assert.deepEqual(dimText(1), { main: "1.00", half: "" });
  assert.deepEqual(dimText(0.99), { main: "99", half: "" });
  assert.deepEqual(dimText(12.5), { main: "12.50", half: "" });
  assert.deepEqual(dimText(2.05, "de"), { main: "2,05", half: "" });
  assert.deepEqual(uniq([5, 0, 5.01, 2]), [0, 2, 5]);
});

// ── the chains ──
test("a rectangle: its four edges on the box; openings, wall axes and the whole length from the building outward", () => {
  const e = edgesOf([RECT]);
  assert.deepEqual(e.map((x) => [x.side, x.line, x.lo, x.hi, x.outer]), [["top", 0, 0, 10, true], ["right", 10, 0, 5, true], ["bottom", 5, 0, 10, true], ["left", 0, 0, 5, true]]);
  assert.deepEqual(edgesOf([[...RECT].reverse()]).map((x) => x.side).sort(), ["bottom", "left", "right", "top"], "whichever way the outline runs");
  // two apartments side by side: one wall between them
  const grid = gridOf({ contours: [RECT], units: [{ apt: "A", rings: [[[0, 0], [3.75, 0], [3.75, 5], [0, 5]]] }, { apt: "B", rings: [[[3.75, 0], [10, 0], [10, 5], [3.75, 5]]] }] });
  const c = dimChains([RECT], grid, [{ a: [1.25, 0], b: [2.5, 0] }], 0.25);
  const at = (side: string) => c.filter((x) => x.side === side).map((x) => [x.kind, x.pts]);
  assert.deepEqual(at("top"), [["openings", [0, 1.25, 2.5, 10]], ["axes", [0, 3.75, 10]]]);
  assert.deepEqual(at("bottom"), [["axes", [0, 3.75, 10]], ["whole", [0, 10]]]);
  assert.deepEqual(at("left"), [["whole", [0, 5]]], "no opening, no wall: the whole length alone");
  assert.deepEqual(at("right"), [], "nothing the left does not say");
  const top = c.filter((x) => x.side === "top");
  assert.ok(top[0].at < 0 && top[1].at < top[0].at, "each level farther out");
  assert.ok(top[0].ext && !top[1].ext, "the lines to the facade are the first chain's");
  const m = marginsOf([RECT], c, 0.25);
  assert.ok(m.top > m.right && m.right === 0.25);
});

test("an L: the outer box all round, and the inner corner's two edges in the corner", () => {
  const e = edgesOf([L_SHAPE]);
  assert.equal(e.filter((x) => x.outer).length, 4);
  const inner = e.filter((x) => !x.outer);
  assert.deepEqual(inner.map((x) => [x.side, x.line, x.lo, x.hi]), [["bottom", 5, 5, 10], ["right", 5, 5, 10]]);
  const c = dimChains([L_SHAPE], null, [{ a: [6.25, 5], b: [7.5, 5] }], 0.25);
  const corner = c.filter((x) => x.inner);
  assert.deepEqual(corner.map((x) => [x.side, x.kind, x.pts]), [["bottom", "openings", [5, 6.25, 7.5, 10]], ["bottom", "axes", [5, 10]], ["right", "axes", [5, 10]]]);
  assert.ok(corner.every((x) => x.at > 5 && x.at < 7), "in the corner, beside its edge");
  // an outer edge shorter than the box says its own length, and the whole length stands outside it
  assert.deepEqual(c.filter((x) => x.side === "bottom" && !x.inner).map((x) => [x.kind, x.pts]), [["axes", [0, 5]], ["whole", [0, 10]]]);
});

test("the figures: two short pieces beside each other do not stand on each other", () => {
  const f = figures({ pts: [0, 0.625, 1.25, 1.875, 5] }, 0.5, "en");
  assert.deepEqual(f.map((x) => x.text.main), ["62", "62", "62", "3.12"]);
  assert.deepEqual(f.map((x) => x.under), [false, true, false, false]);
  assert.deepEqual(figures({ pts: [0, 2.5, 5] }, 0.2, "en").map((x) => x.under), [false, false]);
});

test("the scale: the largest at which the drawing fits, and a bar of round metres", () => {
  const size = (w: number, h: number) => (s: number) => ({ w: (w * 1000) / s, h: (h * 1000) / s });
  assert.equal(scaleFor(size(35, 16), { w: 384, h: 167 }), 100);
  assert.equal(scaleFor(size(46, 16), { w: 384, h: 167 }), 125);
  assert.equal(scaleFor(size(46, 24), { w: 384, h: 167 }), 150);
  assert.equal(scaleFor(size(70, 24), { w: 384, h: 167 }), 200);
  assert.equal(scaleFor(size(9000, 24), { w: 384, h: 167 }), 1000, "the smallest there is");
  assert.deepEqual(barSteps(100), [0, 1, 2, 5]);
  assert.deepEqual(barSteps(200), [0, 2, 4, 10]);
  for (const s of [100, 125, 150, 200, 250, 300, 400, 500, 750, 1000]) { const mm = (barSteps(s)[3] * 1000) / s; assert.ok(mm >= 40 && mm <= 95, `1:${s}: ${mm} mm`); }
});

// ── the labels ──
test("labels: clear of the walls and of each other; a number with no room in its hall stands in another room", () => {
  const room: XY[][] = [[[0, 0], [4, 0], [4, 4], [0, 4]]];
  const walls = [[0, 1.9, 4, 2.1]] as [number, number, number, number][];
  const l = (key: string, at: XY, more: Partial<LabelIn> = {}): LabelIn => ({ key, at, rings: room, rows: [{ text: "Bedroom", size: 0.2, kind: "name" }, { text: "10.7 m²", size: 0.2, kind: "area" }], ...more });
  const hits = (o: { x: number; y: number; w: number; h: number; turn: boolean }, b: readonly number[]) => { const [w, h] = o.turn ? [o.h, o.w] : [o.w, o.h]; return o.x - w / 2 < b[2] && o.x + w / 2 > b[0] && o.y - h / 2 < b[3] && o.y + h / 2 > b[1]; };
  const out = placeLabels([l("a", [2, 1.7]), l("b", [2, 1.4])], walls);
  assert.equal(out.length, 2);
  for (const o of out) assert.ok(!hits(o, walls[0]), `${o.key} stands on a wall`);
  const [a, b] = out;
  assert.ok(!hits(a, [b.x - b.w / 2, b.y - b.h / 2, b.x + b.w / 2, b.y + b.h / 2]), "one label on another");
  // the place it was given, when nothing is in its way
  const free = placeLabels([l("a", [2, 3])], walls)[0];
  assert.deepEqual([free.x, free.y, free.turn], [2, 3, false]);
  // a hall 0.5 m wide and high: its number goes into the room beside it
  const hall: XY[][] = [[[4, 0], [4.5, 0], [4.5, 0.5], [4, 0.5]]];
  const tight = [[3.9, 0, 4, 4], [4.5, 0, 4.6, 4], [4, 0.5, 4.5, 0.6]] as [number, number, number, number][];
  const n = placeLabels([{ key: "h", at: [4.25, 0.25], rings: hall, rows: [{ text: "F1-08", size: 0.27, kind: "number" }, { text: "Hall", size: 0.2, kind: "name" }], spare: [{ at: [2, 2], rings: room }] }], tight);
  const num = n.find((o) => o.rows[0].text === "F1-08")!;
  assert.ok(num.x < 3.9 && num.rows.length === 1);
  assert.ok(n.some((o) => o.rows[0].text === "Hall"));
});

// ── the site ──
/** a gabled house 10 x 8 m, eaves 6 m, ridge 9 m along x, standing at y = 2 */
const gable = (id: string, x: number, z: number) => ({ id, p: [
  [[x, 8, z], [x + 10, 8, z], [x + 10, 11, z + 4], [x, 11, z + 4]], [[x, 11, z + 4], [x + 10, 11, z + 4], [x + 10, 8, z + 8], [x, 8, z + 8]],
  [[x, 2, z], [x + 10, 2, z], [x + 10, 8, z], [x, 8, z]], [[x, 2, z], [x + 10, 2, z], [x + 10, 2, z + 8], [x, 2, z + 8]],
] as [number, number, number][][] });

test("roofs: walls and the ground face left out, one face a slope, lit from the upper left, as high as the building", () => {
  const r = roofOf(gable("g", 0, 0))!;
  assert.equal(r.height, 9);
  assert.deepEqual(r.faces.map((f) => f.tone).sort(), ["dim", "lit"]);
  assert.equal(r.faces.find((f) => f.tone === "lit")!.polys[0][0].every((p) => p[1] <= 4), true, "the slope that looks north is the lit one");
  assert.ok(near(areaOf(r.outline[0]), 80, 1e-6));
  assert.deepEqual(r.outline[0][0].length, 4, "the ridge's ends leave no point on the outline");
  assert.equal(toneOf([0, 1, 0]), "flat");
  assert.ok(normalOf([[0, 0, 0], [0, 0, 1], [1, 0, 0]])![1] > 0, "a normal looks up, whichever way the face runs");
  // the survey's triangles of a flat roof are one face
  const flat = roofOf({ id: "f", p: [[[0, 10, 0], [5, 10.1, 0], [5, 10, 5]], [[0, 10, 0], [5, 10, 5], [0, 10.1, 5]], [[0, 0, 0], [5, 0, 0], [5, 10, 0]]] })!;
  assert.deepEqual(flat.faces.map((f) => [f.tone, f.polys.length, f.polys[0][0].length]), [["flat", 1, 4]]);
  assert.equal(roofOf({ id: "none", p: [] }), null);
});

test("shadows fall to the lower right, as long as the body is high, every piece the same way round", () => {
  const sq: XY[] = [[0, 0], [4, 0], [4, 4], [0, 4]];
  const s = shadowOf([[sq]], 10, [0.5, 0.25]);
  const pts = s.flat();
  assert.equal(Math.max(...pts.map((p) => p[0])), 9);
  assert.equal(Math.max(...pts.map((p) => p[1])), 6.5);
  assert.equal(Math.min(...pts.map((p) => p[0])), 0);
  const area = (r: XY[]) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  assert.ok(s.every((r) => area(r) > 0));
  // the eaves' shadow is shorter than the ridge's
  const g = roofShadow(gable("g", 0, 0), [0, 1]);
  assert.ok(near(Math.max(...g.flat().map((p) => p[1])), 14, 0.06), "the eave at 8 + 6 m; the ridge at 4 + 9 m lies behind it");
});

test("a union tidies slivers; what only the cadastre knows is what the model leaves free", () => {
  assert.equal(unionOf([[[[0, 0], [2, 0], [2, 2], [0, 2]]], [[[2, 0], [4, 0], [4, 2], [2, 2]]]]).length, 1);
  assert.deepEqual(thinned([[0, 0], [2, 0.01], [4, 0], [4, 4], [0, 4]], 0.05).length, 4);
  const house = roofOf(gable("g", 0, 0))!;
  const same: XY[][] = [[[0, 0], [10, 0], [10, 8], [0, 8]]], shed: XY[][] = [[[20, 0], [25, 0], [25, 5], [20, 5]]];
  const only = cadastreOnly([same, shed], [house]);
  assert.equal(only.length, 1);
  assert.ok(near(areaOf(only[0][0]), 25, 1e-6));
  assert.ok(dotsIn(shed, 1).length > 15 && dotsIn(shed, 1).every((p) => p[0] >= 20 && p[0] <= 25));
});

test("distances: square to each side, the nearest, none to a building that stands against it", () => {
  const edge = (a: XY, b: XY, out: XY, side: OutEdge["side"]): OutEdge => ({ a, b, out, side });
  const edges = [edge([0, 0], [10, 0], [0, -1], "top"), edge([10, 0], [10, 5], [1, 0], "right"), edge([0, 5], [10, 5], [0, 1], "bottom"), edge([0, 0], [0, 5], [-1, 0], "left")];
  const others: XY[][][] = [[[[20, 1], [30, 1], [30, 4], [20, 4]]], [[[0, 5.5], [10, 5.5], [10, 9], [0, 9]]], [[[4, -30], [6, -30], [6, -12.345], [4, -12.345]]]];
  const d = distancesOf(edges, others);
  assert.deepEqual(d.map((x) => [x.side, x.m]), [["top", 12.35], ["right", 10]]);
  assert.equal(freerSide([edges[2], edges[0]], others).side, "top", "the measure goes where nothing stands");
});

test("the whole plan: the picked building lies under the extension, drawn only where the extension leaves it", () => {
  const ext: XY[] = [[0, 0], [10, 0], [10, 8], [0, 8]];
  const area = { buildings: [gable("own", 0, 0), gable("next", 30, 0)] };
  const p = sitePlanOf(area, [], ["own"], [[ext]], [], 15, [-20, -20, 60, 40]);
  assert.deepEqual(p.roofs.map((r) => r.id), ["next"]);
  assert.equal(p.own.length, 0, "covered: nothing of it to draw");
  const half = sitePlanOf(area, [], ["own"], [[[[0, 0], [5, 0], [5, 8], [0, 8]]]], [], 15, [-20, -20, 60, 40]);
  assert.deepEqual(half.own.map((r) => r.id), ["own"]);
  const at = middleOnSite({ anchor: { x: 100, z: 50 }, bearingDeg: 90 } as never, { x0: 0, y0: 0, x1: 10, y1: 4 })!;
  assert.ok(near(at[0], 105) && near(at[1], 52));
  assert.equal(middleOnSite(undefined, { x0: 0, y0: 0, x1: 1, y1: 1 }), null);
});

test("house numbers: one range a building, its own left out", () => {
  const a = (n: string, b: string | null) => ({ n, x: 1, z: 2, b });
  assert.deepEqual(houseNumbers([a("20", "h"), a("9A", "h"), a("14", "h"), a("3", "own"), a("7", null), a("5", "k")], new Set(["own"])).map((x) => x.text), ["9A\u201320", "5"]);
});

test("the map for the PDF: the drawn layers near the building, nothing else", () => {
  const ring = (x: number) => [[x, 0, x + 50, 0, x + 50, 50]];
  const ground = { bld: [ring(0), ring(90000)], parE: [[0, 0, 10, 10], [90000, 0, 90010, 0]], parL: [["1", 0, 0, 1, 1]], strN: [["A", 0, 0, 0], ["B", 90000, 0, 0]], tr: [[0, 0, 50], [90000, 0, 50]], bn: [[0, 0]], sb_fahrbahn: [], sb_gehweg: [], sb_radweg: [ring(0)], sb_parkflaeche: [], sb_gruenflaeche: [ring(0)], sb_gleiskoerper: [], licence: "x" };
  const s = siteForPrint({ state: "ready", area: null, ground, addresses: [{ a: "", s: "", n: "1", x: 0, z: 0, b: null }, { a: "", s: "", n: "2", x: 9000, z: 0, b: null }] } as never, [0, 0]) as Extract<SiteState, { state: "ready" }>;
  assert.deepEqual([s.ground!.bld.length, s.ground!.parE.length, s.ground!.parL.length, s.ground!.strN.length, s.ground!.tr!.length, s.ground!.sb_radweg.length, s.addresses.length], [1, 1, 0, 1, 1, 0, 1]);
  assert.equal(s.ground!.licence, "x");
  assert.deepEqual(siteForPrint({ state: "none" }, null), { state: "none" });
});

// ── the figures ──
test("the storey height is the 3D view's", () => assert.equal(STOREY_H, STOREY_M));

test("the figures come from the interiors, the windows cut into the walls and the structure run", () => {
  const f = factsOf(project());
  assert.deepEqual([f.floors, f.footprint, f.gross, f.depth], [2, 50, 100, 5]);
  assert.ok(near(f.facade, 30 * 2.8 * 2));
  assert.deepEqual(f.apartments.map((a) => [a.id, a.hasInterior, a.living]), [["F1-01", true, 20], ["F1-02", false, null], ["F2-01", true, 20], ["F2-02", false, null]]);
  assert.equal(f.living, 40);
  assert.deepEqual(f.missing, ["F1-02", "F2-02"]);
  assert.equal(f.loggias, true);
  assert.deepEqual([f.kitchens, f.baths], [0, 2]);
  assert.deepEqual([f.windowCount, f.windowLength], [1, 1.25], "the window off the facade is not counted");
  assert.deepEqual([f.carrying, f.light], [30, 5]);
  assert.ok(near(f.timber!, 30 * 2.8 * 0.15));
  assert.deepEqual(f.mix.map((m) => [m.type, m.asked, m.drawn]), [["1r", 50, 50], ["2r", 50, 50]]);
  assert.deepEqual(sheetsOf(f), ["site", "figures", "storey-0", "storey-1"]);
  assert.equal(livingArea({ rooms: [{ type: "Loggia", area_m2: 4 }, { type: "Studio", area_m2: 20 }] } as never), 22, "half a loggia");
});

test("what is not known stays unknown: nothing designed, no run, a run of an earlier state", () => {
  const f = factsOf(blank());
  assert.deepEqual([f.living, f.windowCount, f.doorCount, f.kitchens, f.carrying, f.timber], [null, null, null, null, null, null]);
  assert.deepEqual(sheetsOf(f), ["site", "figures"]);
  assert.ok(f.mix.every((m) => m.drawn === null));
  assert.deepEqual(sheetsOf(factsOf(blank({ building: { ...blank().building, shapes: [] } }))), [], "no outline, no report");
  const old = factsOf(project({ structure: null, walls: "old" }));
  assert.deepEqual([old.carrying, old.light, old.timber], [null, null, null]);
  assert.equal(factsOf(project({ interiors: {} })).windowCount, null, "the windows follow the interiors");
});

test("a long list goes on on a sheet of its own", () => {
  const p = project();
  const f = { ...factsOf(p), apartments: Array.from({ length: 31 }, () => factsOf(p).apartments[0]) };
  assert.deepEqual(sheetsOf(f).slice(0, 3), ["site", "figures", "list"]);
});

test("the outline's shape and the address", () => {
  assert.equal(shapeOf([RECT]), "rectangle");
  assert.equal(shapeOf([L_SHAPE]), "L");
  assert.equal(shapeOf([RECT, RECT]), "other");
  assert.deepEqual(splitAddress("Damerowstraße 58B to 58G"), { street: "Damerowstraße", numbers: "58B to 58G" });
  assert.deepEqual(splitAddress("Mendelstraße 12, 14; Nebenweg 3"), { street: "Mendelstraße", numbers: "12, 14" });
  assert.deepEqual(splitAddress("Straße des 17. Juni 135"), { street: "Straße des 17. Juni", numbers: "135" });
  assert.deepEqual(splitAddress("Am Hof"), { street: "Am Hof", numbers: "" });
  assert.equal(splitAddress(undefined), null);
  assert.equal(de.numbers("58B to 58G"), "58B bis 58G");
});

// ── the sentences by state ──
test("the verdict says what the studio's check says, and no more", () => {
  const v = (x: Partial<Verdict>): Verdict => ({ total: 15, withInterior: 15, failing: [], unchecked: 0, criteria: 24, old: false, ...x });
  assert.equal(en.verdict(v({})), "All of them meet the 24 criteria in force for the design.");
  assert.equal(de.verdict(v({})), "Alle erfüllen die 24 Kriterien, die für den Entwurf gelten.");
  assert.equal(en.verdict(v({ failing: ["F2-03"] })), "14 of 15 meet the 24 criteria in force for the design; F2-03 does not.");
  assert.equal(de.verdict(v({ failing: ["F2-03", "F3-04"] })), "13 von 15 erfüllen die 24 Kriterien, die für den Entwurf gelten; F2-03 und F3-04 erfüllen sie nicht.");
  assert.equal(en.verdict(v({ withInterior: 0 })), "No apartment has an interior yet.");
  assert.equal(en.verdict(v({ withInterior: 12 })), "The 12 with an interior meet the 24 criteria in force for the design. 3 apartments have no interior yet.");
  for (const x of [{ unchecked: 2 }, { unchecked: null }, { old: true }, { unchecked: 1, failing: ["F1-01"] }, { withInterior: 0 }])
    for (const t of [en, de]) assert.ok(!/All of them|Alle erfüllen/.test(t.verdict(v(x))), `${JSON.stringify(x)}: ${t.verdict(v(x))}`);
  assert.equal(en.verdict(v({ unchecked: 2 })), "2 interiors are not checked against the criteria yet.");
  assert.equal(en.verdict(v({ criteria: null })), "All of them meet the criteria in force for the design.");
  assert.match(en.verdict(v({ failing: ["a", "b", "c", "d", "e", "f", "g"] })), /; the other 7 do not\.$/);
});

test("the task, the spread and the lead for any project", () => {
  const t = { floors: 3, w: 31.875, d: 12.5, shape: "rectangle" as const, cores: 2, types: ["1r", "2r", "5r"], onRoof: true };
  const plain = (s: string) => s.replace(/\u00a0/g, " ");
  assert.equal(plain(en.taskText(t)), "Add three storeys to the existing roof, 31.9 by 12.5 m, with two stairs and a mix of apartments from one to five rooms.");
  assert.equal(plain(de.taskText(t)), "Drei Geschosse auf dem vorhandenen Dach (31,9 × 12,5 m) mit zwei Treppenhäusern und einem Wohnungsmix von einem bis fünf Zimmern.");
  assert.equal(plain(en.taskText({ ...t, floors: 1, shape: "L", d: 30, cores: 1, types: ["2r"], onRoof: false })), "Design one storey in timber, L-shaped within 31.9 by 30 m, with one stair and apartments of two rooms.");
  assert.equal(plain(de.taskText({ ...t, floors: 1, cores: 0, types: ["1r"] })), "Ein Geschoss auf dem vorhandenen Dach (31,9 × 12,5 m) mit Wohnungen mit einem Zimmer.");
  assert.equal(plain(en.taskText({ ...t, cores: 0, types: [] })), "Add three storeys to the existing roof, 31.9 by 12.5 m.");
  assert.equal(en.spread([5, 5, 5]), "15 apartments, five on each storey.");
  assert.equal(de.spread([9, 7, 6]), "22 Wohnungen: 9, 7 und 6 in den Geschossen von unten nach oben.");
  assert.equal(en.spread([1]), "1 apartment on one storey.");
  assert.equal(plain(en.lead(3, true, 15, 920.3)), "Three new storeys in timber on an existing building: 15 apartments, 920 m² of living area.");
  assert.equal(plain(de.lead(1, false, 3, null)), "Ein Geschoss in Holzbauweise: 3 Wohnungen.");
  assert.equal(en.lead(2, true, null, null), "Two new storeys in timber on an existing building.");
  assert.deepEqual([1, 2, 3].map((n) => en.storeySub(n, 3, true)), ["First new storey, on the existing roof", "Second new storey", "Third new storey, under the new roof"]);
  assert.equal(de.storeySub(1, 1, true), "Das neue Geschoss, auf dem vorhandenen Dach");
});

test("what is missing or old is said, the first step first", () => {
  const say = (x: Parameters<typeof project>[0], site: "none" | "loading" | "failed" | "ready" = "ready") => { const p = project(x); return notesOf(p, factsOf(p), site, en); };
  assert.deepEqual(notesOf(blank(), factsOf(blank()), "none", en), [en.noteNoSite, en.noteNoFloor]);
  assert.deepEqual(say({ interiors: {} }), [en.noteNoInteriors]);
  assert.deepEqual(say({}), ["2 of 4 apartments have no interior yet."]);
  assert.deepEqual(say({ running: true, upToDate: { floor: false, apartments: false, walls: false }, walls: "old" }), [en.noteRunning, en.noteOldFloor, en.noteSomeInteriors(2, 4), en.noteOldWalls]);
  assert.deepEqual(say({ walls: "skipped" }, "failed").slice(-1), [en.noteSkippedWalls]);
  assert.ok(say({}, "failed").includes(en.noteNoMap));
});

test("no dash of the long kind, no name of a person, in either language", () => {
  const src = readFileSync(new URL("../src/texts/report.ts", import.meta.url), "utf8");
  assert.ok(!src.includes("\u2014"));
  const people = PROJECT.research.flatMap((r) => r.authors.map((a) => a.name.split(" ").pop()!));
  assert.ok(people.length > 0);
  for (const name of people) assert.ok(!src.includes(name));
});

// ── what the browser keeps ──
test("the settings are kept per project; anything else in the store is the standard", () => {
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  writeKept("A", { title: { de: "Haus" }, lang: "de", off: ["figures"] }, s);
  assert.deepEqual(readKept("A", s), { title: { de: "Haus" }, lang: "de", off: ["figures"] });
  assert.deepEqual(readKept("B", s), { title: {}, lang: null, off: [] });
  assert.equal([...m.keys()][0], reportKey("A"));
  for (const bad of ["", "null", "[1]", '{"title":3,"lang":"fr","off":"x"}']) assert.deepEqual(parseKept(bad), { title: {}, lang: null, off: [] });
  assert.equal(parseKept(JSON.stringify({ title: { en: "  " } })).title.en, undefined);
});
