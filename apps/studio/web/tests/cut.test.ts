// The cutting plane of the site step (the project lead, 2026-12-15; site/cut.ts): the section at the base (a gable, the
// board's mansard, a flat roof unchanged), the plane's start, snaps and limits, the card's rows and the Building tab's
// Base row, a project with and without a cut, and the cut building in the scene (its materials, its cap, the stream).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import * as THREE from "three";
import { CUT_ABOVE_FOOT, SNAP_M, baseWords, checkCut, clampBase, cutFacts, cutOf, dragBase, outlineWords, sectionTris, siteBaseWords, snapAt, stepBase } from "../src/site/cut";
import { flatRoof } from "../src/site/precheck";
import type { RoofFace } from "../src/site/precheck";
import { GRID_M, defaultGrid, outlineOfTriangles, roofDims, sceneToPlan, setbackProposal } from "../src/site/plan";
import type { P2, SiteRef } from "../src/site/plan";
import { NO_CLIP, capGeometry, cityMaterial, clipVariant, edgeMaterial, ghostEdgeMaterial, ghostFillMaterial, setTone, sharedUniforms, tonesOf } from "../src/site/ground3d";
import { palette } from "../src/site/look3d";
import { inputsFromExport } from "../src/building/io";
import { parseNextProject } from "../src/studio/project";
import { buildingChangeWords } from "../src/studio/buildingWords";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { BuildingTab } from "../src/ui/BuildingTab";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (rel: string) => readFileSync(path.join(SRC, rel), "utf8");

type V = [number, number, number];   // x, z on the plan, h the height
/** A roof triangle from its corners (x, z, height), its normal's up part measured. */
function tri(a: V, b: V, c: V, part = "b1"): RoofFace {
  const u = [b[0] - a[0], b[2] - a[2], b[1] - a[1]], v = [c[0] - a[0], c[2] - a[2], c[1] - a[1]];   // (x, y up, z)
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const ny = Math.abs(n[1]) / Math.hypot(...n);
  return { t: [[a[0], a[1]], [b[0], b[1]], [c[0], c[1]]], ny, y: (a[2] + b[2] + c[2]) / 3, part, h: [a[2], b[2], c[2]] };
}
const quad = (a: V, b: V, c: V, d: V, part = "b1"): RoofFace[] => [tri(a, b, c, part), tri(a, c, d, part)];
const box = (x0: number, z0: number, x1: number, z1: number, h: number, part = "b1") => quad([x0, z0, h], [x1, z0, h], [x1, z1, h], [x0, z1, h], part);

/** A gable 30 x 12: eaves at 16 along both long sides, the ridge at 20 in the middle. */
const gable = (part = "b1") => [...quad([0, 0, 16], [30, 0, 16], [30, 6, 20], [0, 6, 20], part), ...quad([0, 6, 20], [30, 6, 20], [30, 12, 16], [0, 12, 16], part)];
/** The board's mansard: 16.6 x 8.4 at the eaves (16 m), the flat top 13.4 x 5.2 at 19.2 m (1.6 m in on every side). */
function mansard(part = "b1"): RoofFace[] {
  const O: V[] = [[0, 0, 16], [16.6, 0, 16], [16.6, 8.4, 16], [0, 8.4, 16]];
  const I: V[] = [[1.6, 1.6, 19.2], [15, 1.6, 19.2], [15, 6.8, 19.2], [1.6, 6.8, 19.2]];
  const out: RoofFace[] = quad(I[0], I[1], I[2], I[3], part);
  for (let k = 0; k < 4; k++) out.push(...quad(O[k], O[(k + 1) % 4], I[(k + 1) % 4], I[k], part));
  return out;
}
const size = (tris: [P2, P2, P2][]) => { const d = roofDims(outlineOfTriangles(tris)); return d ? [d.along, d.across] : null; };
/** The outline the studio proposes on these triangles (site/SiteScene.tsx: the grid along the roof, set back to it). */
function proposal(tris: [P2, P2, P2][]): P2[] | null {
  const rings = outlineOfTriangles(tris);
  const g = defaultGrid(rings);
  return g ? setbackProposal(rings.map((r) => r.map(([x, z]) => sceneToPlan(x, z, g.anchor, g.bearingDeg))), GRID_M, 0) : null;
}
/** The words with their no-break spaces as plain ones. */
const sp = (w: string) => w.replace(/\u00a0/g, " ");
const key = (tris: [P2, P2, P2][]) => tris.map((t) => JSON.stringify(t)).sort();

test("the section of a gable: the whole footprint at the eaves, a strip along the ridge higher up, nothing at the ridge", () => {
  const f = gable();
  assert.deepEqual(size(sectionTris(f, 16)), [30, 12], "at the eaves");
  assert.deepEqual(size(sectionTris(f, 18)), [30, 6], "half way up: 3 m in from each eave");
  assert.deepEqual(size(sectionTris(f, 19)), [30, 3]);
  assert.equal(outlineOfTriangles(sectionTris(f, 20)).length, 0, "at the ridge only a line is left");
  // the clipped corners lie on the base: interpolated along the faces' edges
  for (const t of sectionTris(f, 18)) for (const [, z] of t) assert.ok(z >= 3 - 1e-9 && z <= 9 + 1e-9);
});

test("the section of the board's mansard: 16.6 x 8.4 at the eaves, 15.0 x 6.8 at 17.6 m, the flat top 13.4 x 5.2", () => {
  const f = mansard();
  assert.deepEqual(size(sectionTris(f, 16)), [16.6, 8.4]);
  assert.deepEqual(size(sectionTris(f, 17.6)), [15, 6.8]);
  assert.deepEqual(size(sectionTris(f, 19.2)), [13.4, 5.2]);
  // faces turned down (an overhang's soffit) and below the base are not in it
  const soffit: RoofFace = { ...tri([-1, 0, 15.5], [0, 0, 16], [0, 8.4, 16]), ny: -0.9 };
  assert.deepEqual(size(sectionTris([...f, soffit], 16)), [16.6, 8.4]);
});

test("a flat roof whose base sits at its top: the very triangles and the very outline proposal of the flat roof (the proof)", () => {
  const cases: Record<string, RoofFace[]> = {
    box: box(0, 0, 30, 12.5, 18),
    // a lift's housing 3 m above the main roof (with a hole where it stands), as tests/precheck.test.ts
    housing: [...box(0, 0, 30, 4, 18), ...box(0, 4, 10, 7, 18), ...box(13, 4, 30, 7, 18), ...box(0, 7, 30, 12, 18), ...box(10, 4, 13, 7, 21)],
    // a set-back storey covering more than half the roof: the base is its top, the lower roof is cut away
    setback: [...box(0, 0, 30, 2, 15), ...box(0, 2, 30, 12, 18)],
    // a slight slope within 5 degrees, one level
    slight: quad([0, 0, 18], [30, 0, 18], [30, 12, 18.6], [0, 12, 18.6]),
    // two buildings, their flat roofs 1.5 m apart: the plane at the lower, both in the section
    two: [...box(0, 0, 15, 12, 18, "a"), ...box(15, 0, 30, 12, 16.5, "b")],
    // the faces as the research data and the old tests give them: no corner heights, the mean height for all three
    noHeights: box(0, 0, 30, 12.5, 18).map(({ h: _h, ...f }) => f),
  };
  for (const [name, faces] of Object.entries(cases)) {
    const f = cutFacts(faces, 0)!;
    const sec = sectionTris(faces, f.start);
    assert.deepEqual(key(sec), key(flatRoof(faces).tris), `${name}: the flat roof's triangles`);
    assert.deepEqual(proposal(sec), proposal(flatRoof(faces).tris), `${name}: the same outline proposal`);
    assert.equal(snapAt(f.start, f)?.kind, "flat", `${name}: starts on a flat top`);
  }
  assert.equal(cutFacts(cases.housing, 0)!.start, 18, "the housing is cut away: the plane on the main roof");
  assert.equal(cutFacts(cases.setback, 0)!.start, 18);
  assert.equal(cutFacts(cases.two, 0)!.start, 16.5, "several buildings share the plane at the lowest start");
});

test("a flat roof with a pitched part above it: the section takes the pitched part too (the flat roof alone did not)", () => {
  const ny = 6 / Math.hypot(6, 2);
  const faces = [...box(0, 0, 20, 12, 18), ...quad([20, 0, 18], [30, 0, 18], [30, 6, 20], [20, 6, 20]), ...quad([20, 6, 20], [30, 6, 20], [30, 12, 18], [20, 12, 18])];
  assert.ok(faces.slice(2).every((x) => Math.abs(x.ny - ny) < 1e-9));
  const f = cutFacts(faces, 0)!;
  assert.equal(f.start, 18);
  assert.deepEqual(size(flatRoof(faces).tris), [20, 12]);
  assert.deepEqual(size(sectionTris(faces, f.start)), [30, 12]);
});

test("the plane's start, snaps and limits: a flat top, else the eaves; 3 m above the foot up to the highest point", () => {
  const m = cutFacts(mansard(), 0)!;
  assert.deepEqual(m.snaps, [{ y: 16, kind: "eaves" }, { y: 19.2, kind: "flat" }], "the flat top that is also the highest point is the flat top");
  assert.deepEqual([m.start, m.top, m.min, m.max], [19.2, 19.2, CUT_ABOVE_FOOT, 19.2]);
  const g = cutFacts(gable(), 2)!;
  assert.deepEqual(g.snaps, [{ y: 16, kind: "eaves" }, { y: 20, kind: "top" }]);
  assert.deepEqual([g.start, g.min, g.max], [16, 5, 20], "a roof with no flat part starts at its eaves");
  // a building lower than 3 m: the plane stays at its highest point
  const low = cutFacts(box(0, 0, 10, 10, 2.5), 0)!;
  assert.deepEqual([low.min, low.max, low.start], [2.5, 2.5, 2.5]);
  // no roof turned up: no plane
  assert.equal(cutFacts([{ ...tri([0, 0, 0], [1, 0, 0], [0, 1, 0]), ny: -1 }], 0), null);
  // the snaps of several buildings: each one's eaves and flat tops; the plane at the lowest start
  const two = cutFacts([...mansard("a"), ...gable("b")], 0)!;
  assert.deepEqual(two.snaps.map((s) => [s.y, s.kind]), [[16, "eaves"], [19.2, "flat"], [20, "top"]]);
  assert.equal(two.start, 16);
});

test("dragging snaps to the known heights within 0.4 m, else to the 0.1 m; Alt moves freely; never past the limits", () => {
  const f = cutFacts(mansard(), 0)!;
  assert.equal(SNAP_M, 0.4);
  assert.equal(dragBase(18.9, f), 19.2);
  assert.equal(dragBase(16.3, f), 16);
  assert.equal(dragBase(17.64, f), 17.6);
  assert.equal(dragBase(18.9, f, true), 18.9, "Alt: no snap");
  assert.equal(dragBase(17.637, f, true), 17.64, "Alt: to the centimetre");
  assert.equal(dragBase(40, f), 19.2);
  assert.equal(dragBase(-5, f), 3);
  assert.equal(clampBase(1, f), 3);
});

test("the arrow keys move 0.1 m, Shift and an arrow jump to the next snap (the limit beyond the last)", () => {
  const f = cutFacts(mansard(), 0)!;
  assert.equal(stepBase(19.2, -1, f), 19.1);
  assert.equal(stepBase(19.2, 1, f), 19.2, "not past the highest point");
  assert.equal(stepBase(17.6, 1, f), 17.7);
  assert.equal(stepBase(19.2, -1, f, true), 16);
  assert.equal(stepBase(17.6, 1, f, true), 19.2);
  assert.equal(stepBase(16, -1, f, true), 3, "below the eaves: the lowest base");
  assert.equal(stepBase(3, -1, f), 3);
});

test("the card's rows follow the plane: the base and what it removes, the outline the studio would propose there", () => {
  const f = cutFacts(mansard(), 0)!;
  assert.equal(sp(baseWords(19.2, f)), "19.2 m, the flat top");
  assert.equal(sp(baseWords(17.6, f)), "17.6 m · 1.6 m of roof removed");
  assert.equal(sp(baseWords(16, f)), "16.0 m, the eaves · 3.2 m of roof removed");
  const g = cutFacts(gable(), 0)!;
  assert.equal(sp(baseWords(20, g)), "20.0 m, the highest point");
  assert.equal(sp(baseWords(19.98, g)), "20.0 m", "nothing to speak of removed");
  assert.equal(outlineWords([[0, 0], [15, 0], [15, 6.875], [0, 6.875]]), "up to 15.00 x 6.88 m");
  assert.equal(outlineWords(null), "no outline fits at this base");
  // the outline row on the mansard: the proposal on the section, smaller the higher the base
  const at = (b: number) => outlineWords(proposal(sectionTris(mansard(), b)));
  assert.match(at(16), /^up to 16\.\d\d x [78]\.\d\d m$/);
  assert.ok(proposal(sectionTris(mansard(), 19.2))!.length === 4);
  assert.doesNotMatch(baseWords(16, f), /\d m/, "number and unit on one line");
  for (const w of [baseWords(17.6, f), at(17.6)]) assert.doesNotMatch(w, /\u2014/, "no em dash");
});

test("what Use keeps of the cut, and the Building tab's Base row", () => {
  const f = cutFacts(mansard(), 0)!;
  assert.deepEqual(cutOf(19.2, f), { base: 19.2, top: 19.2, at: "flat" });
  assert.deepEqual(cutOf(16, f), { base: 16, top: 19.2, at: "eaves" });
  assert.deepEqual(cutOf(17.6123456, f), { base: 17.612, top: 19.2 });
  assert.equal(sp(siteBaseWords({ roofHeight: 19.2 })), "19.2 m, flat roof", "a site picked before the plane was a flat roof");
  assert.equal(sp(siteBaseWords({ roofHeight: 19.2, cut: cutOf(19.2, f) })), "19.2 m, flat roof");
  assert.equal(sp(siteBaseWords({ roofHeight: 16, cut: cutOf(16, f) })), "16.0 m, pitched roof removed");
  assert.equal(sp(siteBaseWords({ roofHeight: 17.6, cut: cutOf(17.6, f) })), "17.6 m, 1.6 m of roof removed");
  // the same building used again at another base: one step of the undo, in words
  const site: SiteRef = { id: "berlin", buildings: ["x"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 19.2, northDeg: 0, setback: "first-grid-line", roof: [[[0, 0], [13.4, 0], [13.4, 5.2], [0, 5.2]]], cut: cutOf(19.2, f) };
  const b = inputsFromExport(JSON.parse(readFileSync(path.join(REF, "inputs", "bar-25x12.json"), "utf8")), { shares: [30, 30, 10, 20, 10], apartmentsPerCore: 4, corridorWidth: 1.5 });
  assert.equal(buildingChangeWords({ ...b, site }, { ...b, site: { ...site, roofHeight: 16, cut: cutOf(16, f) } }), "set the base to 16.0 m");
});

const REF = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "engines", "apartment-mix", "reference");

test("a project loads with its cut, and as before without one; a cut that is not whole is left out", () => {
  const building = inputsFromExport(JSON.parse(readFileSync(path.join(REF, "inputs", "bar-25x12.json"), "utf8")), { shares: [30, 30, 10, 20, 10], apartmentsPerCore: 4, corridorWidth: 1.5 });
  const site = { id: "berlin", buildings: ["DEBE1"], anchor: { x: 1, z: 2 }, bearingDeg: 90, roofHeight: 16, northDeg: 0, setback: "first-grid-line", roof: [[[0, 0], [16.6, 0], [16.6, 8.4], [0, 8.4]]] };
  const project = (s: unknown) => ({ format: "stc-studio-project@2", version: 1, id: "p-1", name: "Haus A", created: "2026-12-15T10:00:00", updated: "2026-12-15T10:00:00", generator: { repo: "r", commit: "c" }, building: { ...building, site: s }, building_locked: false, subdivisions: [], current: null, next: { job: 1, comment: 1, card: 1 } });
  const siteOf = (s: unknown) => parseNextProject(JSON.parse(JSON.stringify(project(s)))).buildings[0].building?.site;
  assert.deepEqual(siteOf({ ...site, cut: { base: 16, top: 19.2, at: "eaves" } })?.cut, { base: 16, top: 19.2, at: "eaves" });
  assert.deepEqual(siteOf({ ...site, cut: { base: 17.6, top: 19.2 } })?.cut, { base: 17.6, top: 19.2 });
  const old = siteOf(site);
  assert.deepEqual(old, site, "without a cut: as before");
  assert.equal(old && "cut" in old, false);
  for (const bad of [{ base: "16", top: 19.2 }, { base: 20, top: 19.2 }, { top: 19.2 }, null, 3]) {
    const s = siteOf({ ...site, cut: bad });
    assert.ok(s, "the site still loads");
    assert.equal(s && "cut" in s, false, JSON.stringify(bad));
  }
  assert.equal(checkCut({ base: 16, top: 19.2, at: "somewhere" })?.at, undefined);
});

function run(calls: ((s: Building) => void)[] = []): Building {
  let last: Building | null = null;
  let i = 0;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: () => undefined });
    const [, tick] = useState(0);
    last = s;
    if (i < calls.length) { calls[i++](s); tick((t) => t + 1); }
    return null;
  }
  renderToString(createElement(Probe));
  return last as unknown as Building;
}

test("the Building tab: a Base row with the base in words and its Set in 3D", () => {
  const site = (cut?: SiteRef["cut"]): SiteRef => ({ id: "berlin", buildings: ["x"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 16, northDeg: 0, setback: "first-grid-line", roof: [[[0, 0], [16.6, 0], [16.6, 8.4], [0, 8.4]]], address: "Mendelstraße 13", ...(cut ? { cut } : {}) });
  const tab = (st: SiteRef) => renderToString(createElement(BuildingTab, { s: run([(s) => s.setBuilding((b) => ({ ...b, site: st }))]), onFind: () => undefined, siteOpen: true }));
  const html = tab(site({ base: 16, top: 19.2, at: "eaves" }));
  assert.match(html, /<span class="st-ly-label">Base<\/span><span class="st-ly-val" data-row="base">16\.0\sm, pitched roof removed<\/span>/);
  assert.match(html, /<button type="button" class="st-btn st-btn--secondary st-btn--sm"[^>]*><svg[^>]*>.*?<\/svg>\s*Set in 3D<\/button>/, "an action with ui's look and a leading icon");
  const folded = renderToString(createElement(BuildingTab, { s: run([(s) => s.setBuilding((b) => ({ ...b, site: site() }))]), onFind: () => undefined, siteOpen: false }));
  assert.match(folded, /<span class="st-row-title">Site<\/span><span class="st-row-sum">Mendelstraße 13<\/span>/, "folded: the address as the summary");
  assert.ok(!folded.includes("Set in 3D"));
  assert.match(tab({ ...site(), roofHeight: 19.2 }), /data-row="base">19\.2\sm, flat roof</);
  assert.doesNotMatch(html, /m high/, "the building's line no longer says the roof's height");
});

test("the cut building in the scene: its materials draw nothing above the base, the ghost only above, the cap at the base", () => {
  const U = sharedUniforms();
  const t = tonesOf(palette("A", true));
  const city = cityMaterial(U, t.picking);
  const edge = edgeMaterial(U, { color: [0, 0, 0], a: 0.5, backA: 0.5, cut: false, outline: [0, 0, 0], outlineA: 0.5 });
  for (const m of [city, edge]) {
    assert.match(m.fragmentShader, /if \(vW\.y > uClipY\) discard;/);
    assert.equal(m.uniforms.uClipY.value, NO_CLIP, "the city is not cut");
  }
  const cut = clipVariant(city, 16.02);
  assert.equal(cut.uniforms.uClipY.value, 16.02);
  assert.equal(city.uniforms.uClipY.value, NO_CLIP, "its own height: the city's material stays whole");
  assert.equal(cut.uniforms.uWall, city.uniforms.uWall, "the colours shared");
  assert.equal(cut.fragmentShader, city.fragmentShader);
  setTone(city, tonesOf(palette("A", false)).picking);
  const light = tonesOf(palette("A", false)).picking.wall;
  assert.deepEqual(cut.uniforms.uWall.value.toArray(), light, "a change of theme reaches the cut one");
  assert.equal(clipVariant(edge).transparent, true);
  for (const g of [ghostFillMaterial(U, { color: [1, 1, 1], a: 0.06 }), ghostEdgeMaterial(U, { color: [1, 1, 1], a: 0.5, dash: 0.6, gap: 0.45 })]) {
    assert.match(g.fragmentShader, /if \(vW\.y < uClipY\) discard;/, "the ghost: only above the plane");
    assert.equal(g.transparent && !g.depthWrite, true);
  }
  // the cap: the section's triangles at the base, its outline as eave edges
  const tris = sectionTris(mansard(), 17.6);
  const rings = outlineOfTriangles(tris);
  const { cap, edges } = capGeometry(tris, rings, 17.6);
  assert.equal(cap.attributes.position.count, tris.length * 3);
  for (let i = 0; i < cap.attributes.position.count; i++) assert.equal(cap.attributes.position.getY(i), Math.fround(17.6));
  assert.equal(edges.attributes.position.count, rings[0].length * 2);
  assert.ok([...(edges.attributes.kind.array as Float32Array)].every((k) => k === 1));
  const area = new THREE.Box3().setFromBufferAttribute(cap.attributes.position as THREE.BufferAttribute);
  assert.ok(Math.abs(area.max.x - area.min.x - 15) < 1e-6 && Math.abs(area.max.z - area.min.z - 6.8) < 1e-6);
});

test("the scene: the building in use is blanked in the streamed city, saved with its cut, the extension on the cut", () => {
  const s = read("site/SiteScene.tsx");
  assert.match(s, /stream\.setHidden\(new Set\(\[\.\.\.names\(\), \.\.\.\(picked\?\.buildings \?\? \[\]\)\]\)\)/, "never the uncut original, also before its area is loaded");
  assert.match(s, /roofHeight: cut \? cut\.base : geo\.height/, "Use: the roof the extension stands on is the base");
  assert.match(s, /\.\.\.\(cut \? \{ cut \} : \{\}\)/);
  assert.match(s, /baseY: frameRef\.current\.roofHeight \+ 0\.02/, "the storeys on the cut");
  assert.match(s, /const planY = picked\?\.roofHeight \?\? 0;/, "the outline's lines on the cut");
  assert.match(s, /const slot = planeOn && selected\.includes\(mesh\.name\) \? "sel" : savedCut && inUse\.includes\(mesh\.name\) \? "use" : null;/, "the selection cut at the plane, the building in use at its base");
  assert.match(s, /aria-label=\{t\.baseHeight\}/);
  assert.doesNotMatch(s, /SITE_3D\[[^\]]+\]\.unavailable|refused|pickChecks|pickRefusal/, "picking refuses nothing");
});
