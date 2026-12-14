// The Building step's site (H286; src/site/plan.ts; DESIGN.md 5.2, 5.3): the grid frame on the roof (the Demonstrator's
// own round-trip tests, ported from its src/geo/frame.test.ts), north on the plan (IN18), the roof outline from the roof
// faces, the proposed outline set back to the first full grid line (IN7), and the camera bridge `orthoFor`: a point of
// the 2D plan lands on the same pixel in the 3D picture within half a pixel, for several bearings, views and sizes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { OrthographicCamera, Vector3 } from "three";
import { GRID_M, bearingTo, gridToScene, northDeg, orthoFor, outlineOfTriangles, planPixel, planToScene, sceneToGrid, sceneToPlan, setbackProposal } from "../src/site/plan";
import type { P2 } from "../src/site/plan";
import { viewBoxOf } from "../src/ui/fit";

const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) < tol;

test("the grid frame: scene to grid and back, for four bearings", () => {
  const anchor = { x: 12.5, z: -8.25 };
  const points: P2[] = [[0, 0], [5, 0], [0, 5], [-3.75, 11.25], [34, -8]];
  for (const bearing of [0, 30, 90, 217.5])
    for (const p of points) {
      const s = gridToScene(p[0], p[1], anchor, bearing);
      const back = sceneToGrid(s.x, s.z, anchor, bearing);
      assert.ok(near(back[0], p[0]) && near(back[1], p[1]), `${p} at ${bearing}: ${back}`);
    }
  const o = gridToScene(0, 0, anchor, 137);
  assert.ok(near(o.x, anchor.x) && near(o.z, anchor.z), "the origin is the anchor");
});

test("bearing 0: +u is north (-z), +v is west (-x); bearing 90: +u is east", () => {
  const a = { x: 0, z: 0 };
  const u1 = gridToScene(1, 0, a, 0), v1 = gridToScene(0, 1, a, 0);
  assert.ok(near(u1.x, 0) && near(u1.z, -1));
  assert.ok(near(v1.x, -1) && near(v1.z, 0));
  const e = gridToScene(1, 0, a, 90);
  assert.ok(near(e.x, 1) && near(e.z, 0));
  assert.ok(near(bearingTo(a, { x: 1, z: 0 }), 90) && near(bearingTo(a, { x: 0, z: -1 }), 0));
});

test("the plan is the grid with y down, and north on the plan is (90 - bearing) mod 360", () => {
  const a = { x: 3, z: 4 };
  for (const bearing of [0, 33, 90, 200]) {
    const p = sceneToPlan(10, -2, a, bearing);
    const s = planToScene(p[0], p[1], a, bearing);
    assert.ok(near(s.x, 10) && near(s.z, -2));
  }
  assert.equal(northDeg(90), 0);
  assert.equal(northDeg(0), 90);
  assert.equal(northDeg(180), 270);
  assert.equal(northDeg(120), 330);
  // the direction north on the plan, measured: a point north of the anchor
  for (const bearing of [0, 17, 90, 145, 250]) {
    const [x, y] = sceneToPlan(a.x, a.z - 10, a, bearing);   // 10 m north
    const clockwiseFromUp = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    assert.ok(Math.abs(clockwiseFromUp - northDeg(bearing)) < 1e-6, `${bearing}: ${clockwiseFromUp} vs ${northDeg(bearing)}`);
  }
});

test("the roof outline is the union of the roof faces", () => {
  // a 10 x 6 roof in four triangles, and an L-shaped wing next to it sharing an edge
  const tris: [P2, P2, P2][] = [
    [[0, 0], [10, 0], [10, 6]], [[0, 0], [10, 6], [0, 6]],
    [[10, 0], [14, 0], [14, 3]], [[10, 0], [14, 3], [10, 3]],
    [[0, 0], [0, 0], [5, 5]],   // no area: left out
  ];
  const rings = outlineOfTriangles(tris);
  assert.equal(rings.length, 1);
  const area = Math.abs(rings[0].reduce((s, p, i) => { const q = rings[0][(i + 1) % rings[0].length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  assert.ok(near(area, 72, 1e-6), String(area));
  assert.equal(rings[0].length, 6, JSON.stringify(rings[0]));
});

test("the proposed outline: the roof moved inward to the first full grid line on each side", () => {
  const g = GRID_M;
  // a roof on the grid from the anchor along two edges: no setback on those sides, the others to the line inside
  const roof: P2[][] = [[[0, 0], [20.3, 0], [20.3, 12.9], [0, 12.9]]];
  const p = setbackProposal(roof)!;
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  assert.equal(p.length, 4);
  assert.equal(Math.min(...xs), 0);
  assert.equal(Math.min(...ys), 0);
  assert.equal(Math.max(...xs), Math.floor(20.3 / g) * g);   // 20.0
  assert.equal(Math.max(...ys), Math.floor(12.9 / g) * g);   // 12.5
  // a roof not on the grid lines: every side moves in
  const off = setbackProposal([[[0.2, -0.3], [9.9, -0.3], [9.9, 6.1], [0.2, 6.1]]])!;
  const ox = off.map((q) => q[0]), oy = off.map((q) => q[1]);
  assert.deepEqual([Math.min(...ox), Math.max(...ox), Math.min(...oy), Math.max(...oy)], [0.625, 9.375, 0, 5.625]);
  // every proposed point lies on the grid and inside the roof; right angles only
  for (const [x, y] of [...p, ...off]) assert.ok(near(x / g, Math.round(x / g)) && near(y / g, Math.round(y / g)));
  for (const ring of [p, off]) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    assert.ok(a[0] === b[0] || a[1] === b[1], "an edge that is not along the grid");
  }
  // an L-shaped roof stays an L; a slanted edge becomes steps inside it
  const l = setbackProposal([[[0, 0], [10, 0], [10, 5], [5, 5], [5, 10], [0, 10]]])!;
  assert.equal(l.length, 6);
  const slanted = setbackProposal([[[0, 0], [10, 0], [10, 4], [0, 6]]])!;
  assert.ok(slanted.length > 4);
  for (const [x, y] of slanted) assert.ok(y >= 0 && x >= 0 && x <= 10 && y <= 6 - 0.2 * x + 1e-9, `${x},${y} outside`);
  assert.equal(setbackProposal([[[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]]]), null);
});

test("orthoFor: a point of the 2D plan lands on the same pixel in 3D, within half a pixel", () => {
  const cases = [
    { view: { metresAcross: 70, centerX: 0, centerY: 0 }, w: 1000, h: 700, bearing: 90 },
    { view: { metresAcross: 54.3, centerX: 12.4, centerY: -6.1 }, w: 1283, h: 811, bearing: 23.7 },
    { view: { metresAcross: 140, centerX: -30, centerY: 22 }, w: 640, h: 980, bearing: 211.4 },
    { view: { metresAcross: 12, centerX: 3.1, centerY: 2.2 }, w: 1920, h: 1080, bearing: 359.9 },
  ];
  const anchor = { x: -41.7, z: 18.3 };
  let worst = 0;
  for (const c of cases) {
    const o = orthoFor(c.view, c.w, c.h, anchor, c.bearing, 14.6);
    const cam = new OrthographicCamera(o.left, o.right, o.top, o.bottom, o.near, o.far);
    cam.position.set(...o.position);
    cam.up.set(...o.up);
    cam.lookAt(new Vector3(...o.target));
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    for (const [x, y] of [[0, 0], [c.view.centerX, c.view.centerY], [7.5, -3.125], [-20, 11.25], [c.view.centerX + c.view.metresAcross / 2 - 0.1, c.view.centerY]] as P2[]) {
      const s = planToScene(x, y, anchor, c.bearing);
      const ndc = new Vector3(s.x, 14.6, s.z).project(cam);
      const px = ((ndc.x + 1) / 2) * c.w, py = ((1 - ndc.y) / 2) * c.h;
      const [ex, ey] = planPixel(c.view, c.w, c.h, x, y);
      const vb = viewBoxOf(c.view, c.w, c.h);   // her canvas's view box (ui/fit.ts after Canvas.tsx)
      assert.ok(near(ex, ((x - vb[0]) * c.w) / vb[2], 1e-6) && near(ey, ((y - vb[1]) * c.h) / vb[3], 1e-6), "planPixel is not her view box");
      worst = Math.max(worst, Math.abs(px - ex), Math.abs(py - ey));
    }
  }
  assert.ok(worst < 0.5, `worst ${worst} px`);
  assert.ok(worst < 1e-3, `worst ${worst} px: more than rounding`);
});

test("the building inputs keep their site; a building without one reads as before", async () => {
  const { parseVersions } = await import("../src/studio/project");
  const base = { shapes: [], supportPoints: [], types: [], program: { floors: 3 }, diversifyFloors: false };
  const site = { id: "berlin-demonstrator", buildings: ["DEBE03YY70003XyE"], anchor: { x: 1, z: 2 }, bearingDeg: 33, roofHeight: 14.6, northDeg: 57, setback: "first-grid-line", roof: [[[0, 0], [10, 0], [10, 6]]] };
  const [withSite, without, broken] = parseVersions([
    { id: "B1", building: { ...base, site } },
    { id: "B2", building: base },
    { id: "B3", building: { ...base, site: { id: "x" } } },
  ], []);
  assert.deepEqual(withSite.building?.site, site);
  assert.ok(without.building && !("site" in without.building));
  assert.ok(broken.building && !("site" in broken.building), "a site that is not whole is not kept");
});

// H318 (IN86): the cores are placed again on the new outline (tests/coresPlace.test.ts); on this 20 m outline there is
// room for one with an apartment at each end, so the first stays and the second is left out
// IN93 (H328): the pick places everything from the parameters, the supports too (before: the old supports went and none came)
test("a pick: the site is kept, the outline is the proposal, the cores placed again (one without room left out), the supports placed anew", async () => {
  const { withSite, viewOfSite } = await import("../src/site/apply");
  const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const b = {
    shapes: [
      { id: "c0", kind: "contour" as const, name: "Contour 1", points: rect(-20, -10, 20, 3.75) },
      { id: "k1", kind: "core" as const, name: "Core 1", points: rect(2.5, 2.5, 6.25, 6.25) },
      { id: "k2", kind: "core" as const, name: "Core 2", points: rect(-11.875, -2.5, -6.875, 3.75) },
    ],
    supportPoints: [{ id: "s1", x: 0, y: 0 }] as never[],
    types: [],
    program: { floors: 3 } as never,
    diversifyFloors: false,
  };
  const site = { id: "berlin-demonstrator", buildings: ["a"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 15, northDeg: 0, setback: "first-grid-line" as const, roof: [[[0, 0], [20.3, 0], [20.3, 12.9], [0, 12.9]] as P2[]] };
  const r = withSite(b, site);
  assert.equal(r.building.site, site);
  assert.ok(r.proposed);
  const contours = r.building.shapes.filter((s) => s.kind === "contour");
  assert.equal(contours.length, 1);
  assert.deepEqual(contours[0].points.map((p) => [p.x, p.y]).sort(), [[0, 0], [0, 12.5], [20, 0], [20, 12.5]]);
  assert.deepEqual(r.building.shapes.filter((s) => s.kind === "core").map((s) => s.id), ["k1"]);
  assert.equal(r.coresDropped, 1);
  assert.ok(r.building.supportPoints.length > 0 && !r.building.supportPoints.some((q) => q.id === "s1"), "the old support goes, new ones are placed");
  assert.equal(r.building.program, b.program);
  const v = viewOfSite(r.building);
  assert.ok(near(v.centerX, 10, 1e-9) && near(v.centerY, 6.25, 1e-9), JSON.stringify(v));   // the outline and the core inside it
});

test("the grid's direction snaps to the roof's edges", async () => {
  const { snapBearing, edgeBearings } = await import("../src/site/plan");
  // a roof whose long edges run at bearing 70 (and 160 at right angles), in site points (x east, z south)
  const at = (b: number, d: number): P2 => [Math.sin((b * Math.PI) / 180) * d, -Math.cos((b * Math.PI) / 180) * d];
  const a: P2 = [0, 0], b2 = at(70, 30), c: P2 = [b2[0] + at(160, 12)[0], b2[1] + at(160, 12)[1]], d = at(160, 12);
  const edges = edgeBearings([[a, b2, c, d]]);
  assert.equal(edges.length, 1);
  assert.ok(near(edges[0], 70, 1e-9), String(edges[0]));
  assert.ok(near(snapBearing(63, edges), 70, 1e-9));
  assert.ok(near(snapBearing(155, edges), 160, 1e-9));
  assert.ok(near(snapBearing(-18, edges), 340, 1e-9));
  assert.equal(snapBearing(25, edges), 25);   // 45 degrees off: left as it is
});

test("R46 (H302): the 3D view's city for a design on a version without a site is the newest version's site", async () => {
  const { citySiteOf } = await import("../src/site/apply");
  const site = (id: string) => ({ id, buildings: [], anchor: { x: 0, z: 0 }, bearingDeg: 0, roofHeight: 10, northDeg: 90, roof: [] }) as never;
  assert.equal(citySiteOf([]), null);
  assert.equal(citySiteOf([{ building: null }, { building: { site: undefined } as never }]), null, "no version has a site");
  const b2 = site("b2"), b3 = site("b3");
  assert.equal(citySiteOf([{ building: null }, { building: { site: b2 } as never }]), b2, "B1 without, B2 with");
  assert.equal(citySiteOf([{ building: { site: b2 } as never }, { building: { site: b3 } as never }, { building: null }]), b3, "the newest that has one");
});
