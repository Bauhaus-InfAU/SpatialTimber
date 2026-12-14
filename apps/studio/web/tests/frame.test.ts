// The outside frame (H146, H147; AP52, AP55, AP57 (b), AP58, AP59; src/studio/frame.ts, src/ui/FrameSvg.tsx): the columns
// are exactly the support points of step 1, in number and order, none of the frame's own (AP59): the test building T2-core's
// 18 points (tests/fixtures/briefs/T2-core: 4 corners, 7 more on each long facade) each drawn 0.38 m out in front of its facade at the same place along
// it, the corners out in both directions; a point on a gable, at an inner corner of an L, off the outline (drawn where it
// is, an open point) and within the carrying rule's tolerance of the outline; a building standing along y; the braced
// bays of AP58 between neighbouring columns (both gables, and per long facade the bay in front of each core, at most two;
// a tie, more cores, none, a gable with a middle point, a gable without its corner points); the used state equal to the
// carrying rule (canvasDraw `supportStates`) on floor 2 of the T2-core export with and without plans
// (fixtures/plans.json) and on small hand-made floors, with the knife plate's place; the
// drawing at the three levels (the marks per state, the joint and bracket only where used and on the outline, the
// furniture level's thermal break, knife plate, gussets and, from 120 px a metre, the tube's wall and the dowels); the
// dimensions past the columns; the design canvas handing step 1's points to the frame and no rhythm of its own left.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Placed, XY } from "../src/design/model";
import { SUPPORT_TOL, floorWalls, ringSegs, supportStates } from "../src/studio/canvasDraw";
import type { Detail, Seg } from "../src/studio/canvasDraw";
import { FRAME, TUBE_R, frameOf, frameReach, frameUse } from "../src/studio/frame";
import type { ColumnUse, Frame } from "../src/studio/frame";
import { buildingDims } from "../src/studio/dims";
import { FRAME_M, FRAME_PX, FrameSvg, dimOffOf } from "../src/ui/FrameSvg";

const here = path.dirname(fileURLToPath(import.meta.url));
type Brief = { outline: { polygon_m: XY[] }; cores: { polygon_m: XY[] }[]; supports: { id: string; x_m: number; y_m: number }[] };
const brief = (id: string) => JSON.parse(readFileSync(path.join(here, "fixtures", "briefs", id, "brief.json"), "utf8")) as Brief;
const T2 = brief("T2-core");
const T1 = brief("T1-bar");
const pointsOf = (b: Brief) => b.supports.map((s) => ({ id: s.id, x: s.x_m, y: s.y_m }));
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) < e;
const LOOK = { panel: 0.15, insulation: 0.12, cladding: 0.05 };
const frameT2 = () => frameOf([T2.outline.polygon_m], T2.cores.map((c) => c.polygon_m), pointsOf(T2))!;
/** A brief's outline box: its extent along x and y. */
const boxOf = (b: Brief) => {
  const xs = b.outline.polygon_m.map((p) => p[0]), ys = b.outline.polygon_m.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
/** A coordinate moved out by the frame's 0.38 m (sign s), to the frame's 1e-6. */
const out38 = (v: number, s: number) => Math.round((v + s * 0.38) * 1e6) / 1e6;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const B2 = boxOf(T2);
/** The cores' extents along x, sorted: their walls across the long facades. */
const coreXs = (b: Brief) => b.cores.map((c) => [Math.min(...c.polygon_m.map((p) => p[0])), Math.max(...c.polygon_m.map((p) => p[0]))]).sort((p, q) => p[0] - q[0]);
const BOX: XY[] = [[-20, -10], [20, -10], [20, 3.75], [-20, 3.75]];
const pt = (id: string, x: number, y: number) => ({ id, x, y });
/** The long facades' braced bays as [the column line's y, from x, to x], sorted. */
const baysOf = (f: Frame) => f.bays.filter((b) => !b.gable).map((b) => [b.a[1], Math.min(b.a[0], b.b[0]), Math.max(b.a[0], b.b[0])]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
const gablesOf = (f: Frame) => f.bays.filter((b) => b.gable).map((b) => [b.a[0], Math.min(b.a[1], b.b[1]), Math.max(b.a[1], b.b[1])]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
/** Points along both long facades of BOX at these x, the four corners first. */
const onBox = (xs: number[]) => [pt("c1", -20, -10), pt("c2", 20, -10), pt("c3", 20, 3.75), pt("c4", -20, 3.75), ...xs.flatMap((x) => [pt(`s${x}`, x, -10), pt(`n${x}`, x, 3.75)])];

// ------------------------------------------------------------------------------------------------ the columns --

test("T2-core: the 18 support points of step 1 are the 18 columns, in their order, 0.38 m out in front of their facade", () => {
  const pts = pointsOf(T2);
  assert.equal(pts.length, 18, "the brief's 18 points");
  const f = frameT2();
  assert.equal(f.long, "x");
  assert.equal(f.cols.length, pts.length, "one column a point, none of the frame's own");
  assert.deepEqual(f.cols.map((c) => c.id), pts.map((p) => p.id), "in step 1's order");
  assert.deepEqual(f.inside, []);
  for (const [i, c] of f.cols.entries()) {
    const p = pts[i];
    assert.deepEqual(c.point, [p.x, p.y]);
    const face = p.y;
    const out = face < 0 ? -1 : 1;
    if (p.x === B2.x0 || p.x === B2.x1) {
      assert.ok(c.corner, `${c.id} at a corner`);
      assert.deepEqual(c.at, [p.x + Math.sign(p.x) * 0.38, face + out * 0.38], `${c.id} out in both directions`);
      assert.deepEqual(c.facade, [p.x, face], "joined to the outline's corner");
    } else {
      assert.ok(!c.corner);
      assert.equal(c.at[0], p.x, `${c.id} at the same place along the facade (not shifted)`);
      assert.ok(near(c.at[1], face + out * FRAME.off, 1e-9), `${c.id} 0.38 m out from the grid line`);
      assert.deepEqual(c.facade, [p.x, face], "joined to the facade at the point");
      assert.deepEqual(c.n, [0, out]);
    }
  }
  assert.equal(f.cols.filter((c) => c.corner).length, 4);
  const { x0, x1, y0, y1 } = B2;
  assert.deepEqual(f.rings, [[[out38(x0, -1), out38(y0, -1)], [out38(x1, 1), out38(y0, -1)], [out38(x1, 1), out38(y1, 1)], [out38(x0, -1), out38(y1, 1)]]], "the column lines through the axes");
  // the free gap in front of the facade's outer face with the 168.3 mm tube: about 5 cm (AP57 (b))
  const gap = FRAME.off - TUBE_R - (LOOK.panel / 2 + LOOK.insulation + LOOK.cladding);
  assert.ok(near(gap, 0.05085, 1e-6), `free gap ${gap}`);
  assert.ok(near(frameReach(), 0.38 + 0.08415, 1e-9));
});

test("T1-bar: 12 points, 12 columns at their places; no point, no outline: no frame", () => {
  const f = frameOf([T1.outline.polygon_m], T1.cores.map((c) => c.polygon_m), pointsOf(T1))!;
  const B1 = boxOf(T1);
  assert.equal(pointsOf(T1).length, 12, "the brief's 12 points");
  assert.equal(f.cols.length, pointsOf(T1).length);
  // the south facade's columns in step 1's order: the corners 0.38 m out along x, the others where the points are
  const south = pointsOf(T1).filter((p) => p.y < 0).map((p) => (p.x === B1.x0 ? out38(p.x, -1) : p.x === B1.x1 ? out38(p.x, 1) : p.x));
  assert.equal(south.length, 6);
  assert.deepEqual(f.cols.filter((c) => c.at[1] < 0).map((c) => c.at[0]), south);
  assert.deepEqual(f.cols.filter((c) => !c.corner).map((c) => c.at[0]), pointsOf(T1).filter((p) => p.x !== B1.x0 && p.x !== B1.x1).map((p) => p.x));
  assert.equal(frameOf([T1.outline.polygon_m], [], []), null, "no column of its own without step 1's points");
  assert.equal(frameOf([], [], pointsOf(T1)), null);
  assert.equal(frameOf([[[0, 0], [5, 0], [5, 0]]], [], [pt("a", 0, 0)]), null);
});

test("a point on a gable, at an inner corner of an L, off the outline, within the tolerance", () => {
  // on the gable x 20: in front of it, 0.38 m out along x, at the same y
  const g = frameOf([BOX], [], [pt("g", 20, -2.5)])!;
  assert.deepEqual(g.cols.map((c) => [c.at, c.facade, c.corner]), [[[20.38, -2.5], [20, -2.5], false]]);
  // an L (the notch at the north-east): the inner corner's column in the notch, 0.38 m from both facades
  const L: XY[] = [[0, 0], [20, 0], [20, 6], [10, 6], [10, 12], [0, 12]];
  const l = frameOf([L], [], [pt("in", 10, 6), pt("out", 20, 6), pt("top", 5, 12)])!;
  assert.deepEqual(l.cols.map((c) => [c.id, c.at, c.corner]), [["in", [10.38, 6.38], true], ["out", [20.38, 6.38], true], ["top", [5, 12.38], false]]);
  assert.deepEqual(l.rings, [[[-0.38, -0.38], [20.38, -0.38], [20.38, 6.38], [10.38, 6.38], [10.38, 12.38], [-0.38, 12.38]]], "the column lines the outline moved out");
  // the same ring in the other orientation gives the same columns
  const r = frameOf([[...L].reverse()], [], [pt("in", 10, 6), pt("out", 20, 6), pt("top", 5, 12)])!;
  assert.deepEqual(r.cols.map((c) => c.at), l.cols.map((c) => c.at));
  // off the outline: drawn where it is, an open point; the others keep their number and order
  const o = frameOf([BOX], [], [pt("a", -20, -10), pt("mid", 0, -3), pt("b", 0, -10)])!;
  assert.deepEqual(o.cols.map((c) => [c.id, c.at, c.facade]), [["a", [-20.38, -10.38], [-20, -10]], ["mid", [0, -3], null], ["b", [0, -10.38], [0, -10]]]);
  assert.deepEqual(o.inside, ["mid"]);
  // within the carrying rule's tolerance (a quarter grid) of the facade: on it, moved onto the grid line only across it
  assert.ok(near(SUPPORT_TOL, 0.15625));
  const t = frameOf([BOX], [], [pt("in", 3.125, -9.9), pt("off", 3.125, -9.8), pt("corner", 19.9, -10)])!;
  assert.deepEqual(t.cols.map((c) => [c.id, c.at, c.corner]), [["in", [3.125, -10.38], false], ["off", [3.125, -9.8], false], ["corner", [20.38, -10.38], true]]);
  assert.deepEqual(t.inside, ["off"]);
});

test("a building standing along y: the columns in front of its long sides (x), the bays across at the gables", () => {
  const out: XY[] = [[-5, -20], [5, -20], [5, 20], [-5, 20]];
  const pts = [pt("a", -5, -20), pt("b", 5, -20), pt("c", 5, 20), pt("d", -5, 20), ...[-15, -10, -5, 0, 5, 10, 15].flatMap((y) => [pt(`l${y}`, -5, y), pt(`r${y}`, 5, y)])];
  const f = frameOf([out], [[[-5, 3], [0, 3], [0, 9], [-5, 9]]], pts)!;
  assert.equal(f.long, "y");
  assert.equal(f.cols.length, 18);
  const left = f.cols.filter((c) => !c.corner && c.point[0] < 0);
  assert.ok(left.every((c) => near(c.at[0], -5.38, 1e-9) && c.at[1] === c.point[1]));
  assert.deepEqual(f.bays.filter((b) => !b.gable).map((b) => [b.a[0], Math.min(b.a[1], b.b[1]), Math.max(b.a[1], b.b[1])]).sort((p, q) => p[0] - q[0]), [[-5.38, 5, 10], [5.38, 5, 10]], "in front of the core on both long sides");
  assert.deepEqual(f.bays.filter((b) => b.gable).map((b) => [Math.min(b.a[0], b.b[0]), Math.max(b.a[0], b.b[0]), b.a[1]]).sort((p, q) => p[2] - q[2]), [[-5.38, 5.38, -20.38], [-5.38, 5.38, 20.38]], "across at the gables");
});

// ---------------------------------------------------------------------------------------------- the braced bays --

test("T2-core and T1-bar braced bays (AP58): both gables, and per long facade the bay in front of each core", () => {
  const f = frameT2();
  assert.equal(T2.cores.length, 2);
  assert.equal(f.bays.length, 2 + 2 * T2.cores.length);
  const { x0, x1, y0, y1 } = B2;
  assert.deepEqual(gablesOf(f), [[out38(x0, -1), out38(y0, -1), out38(y1, 1)], [out38(x1, 1), out38(y0, -1), out38(y1, 1)]], "one crossed bay at each gable, corner column to corner column");
  // step 1's points stand at the cores' walls (T2-core: x -10.625, -5.625, 4.375, 9.375): the bays exactly in front of the cores
  const inFront = (b: Brief) => [out38(boxOf(b).y0, -1), out38(boxOf(b).y1, 1)].flatMap((y) => coreXs(b).map(([a, z]) => [y, a, z]));
  assert.deepEqual(baysOf(f), inFront(T2));
  const b = frameOf([T1.outline.polygon_m], T1.cores.map((c) => c.polygon_m), pointsOf(T1))!;
  assert.equal(T1.cores.length, 1);
  assert.deepEqual(baysOf(b), inFront(T1));
  // every bay between two neighbouring columns of step 1
  const cs = (fr: Frame) => fr.cols.map((c) => c.at.join(","));
  for (const fr of [f, b]) assert.ok(fr.bays.every((x) => cs(fr).includes(x.a.join(",")) && cs(fr).includes(x.b.join(","))));
});

test("braced bays: the most overlap, a tie to the nearer middle, more than two cores the outer two, no core the end bays", () => {
  const core = (x0: number, x1: number): XY[] => [[x0, -2.5], [x1, -2.5], [x1, 3.75], [x0, 3.75]];
  const pts = onBox([-15, -10, -5, 0, 2.5, 4.5, 10, 15]);
  // core 1 to 4 (its middle 2.5): 0 to 2.5 and 2.5 to 4.5 overlap it 1.5 m each; the second's middle (3.5) is nearer
  const tie = frameOf([BOX], [core(1, 4)], pts)!;
  assert.deepEqual(baysOf(tie), [[-10.38, 2.5, 4.5], [4.13, 2.5, 4.5]]);
  // core -9 to -4: overlaps -10 to -5 by 4 m, -5 to 0 by 1 m
  assert.deepEqual(baysOf(frameOf([BOX], [core(-9, -4)], pts)!).filter((x) => x[0] < 0), [[-10.38, -10, -5]]);
  const three = frameOf([BOX], [core(-17, -16), core(1, 4), core(16, 17)], pts)!;
  assert.deepEqual(baysOf(three).filter((x) => x[0] < 0), [[-10.38, -20.38, -15], [-10.38, 15, 20.38]], "at most two: the outer ones");
  const none = frameOf([BOX], [], pts)!;
  assert.deepEqual(baysOf(none).filter((x) => x[0] < 0), [[-10.38, -20.38, -15], [-10.38, 15, 20.38]], "no core: the end bays");
});

test("braced bays at a gable: every bay between its columns; none without its corner points", () => {
  // a point in the middle of the east gable: two bays across it, each between neighbouring columns
  const mid = frameOf([BOX], [], [...onBox([0]), pt("g", 20, -2.5)])!;
  assert.deepEqual(gablesOf(mid), [[-20.38, -10.38, 4.13], [20.38, -10.38, -2.5], [20.38, -2.5, 4.13]]);
  // no corner points: the gables have no column, so no bay across them; along the facades between the points there are
  const bare = frameOf([BOX], [], [-10, 0, 10].flatMap((x) => [pt(`s${x}`, x, -10), pt(`n${x}`, x, 3.75)]))!;
  assert.equal(bare.cols.length, 6);
  assert.deepEqual(gablesOf(bare), []);
  assert.deepEqual(baysOf(bare), [[-10.38, -10, 0], [-10.38, 0, 10], [4.13, -10, 0], [4.13, 0, 10]]);
});

// ------------------------------------------------------------------------------------------------- used or not --

const states = (f: Frame, walls: Seg[], contour: Seg[]) => supportStates(f.cols.map((c) => ({ id: c.id, x: c.point[0], y: c.point[1] })), walls, contour);
const usedIds = (u: Record<string, ColumnUse>) => Object.keys(u).filter((k) => u[k].used).sort();
const carrying = (s: Record<string, string>) => Object.keys(s).filter((k) => s[k] === "carrying").sort();

test("used on floor 2 of the T2-core export with its two plans: exactly the points the carrying rule counts (the corners, the core walls)", () => {
  const fx = JSON.parse(readFileSync(path.join(here, "fixtures", "plans.json"), "utf8")) as { contours: XY[][]; cores: XY[][]; floor: { units: { rings: XY[][] }[] }; drawings: Record<string, Placed> };
  const f = frameT2();
  assert.deepEqual(fx.contours, [T2.outline.polygon_m], "the floor of the brief's building");
  const walls = floorWalls({ contours: fx.contours, cores: T2.cores.map((c) => c.polygon_m), units: fx.floor.units.map((x) => x.rings), plans: Object.values(fx.drawings) });
  const use = frameUse(f, walls, ringSegs(fx.contours));
  assert.deepEqual(usedIds(use), carrying(states(f, walls, ringSegs(fx.contours))), "the one carrying rule");
  // pinned from one run, reviewed: the 4 corners (1, 9, 10, 18), the 4 core-wall points of the north facade (3, 4, 6, 7)
  // and support-16 on the south facade, where an apartment wall meets it
  assert.deepEqual(usedIds(use), ["support-1", "support-10", "support-16", "support-18", "support-3", "support-4", "support-6", "support-7", "support-9"]);
  // the knife plate at the wall carried, on the facade's grid line; none for a corner or an unused column
  const at = (id: string) => pointsOf(T2).find((p) => p.id === id)!;
  assert.deepEqual(["support-3", "support-4", "support-6", "support-7"].map((id) => at(id).x), coreXs(T2).flat(), "the north points at the cores' walls");
  assert.deepEqual(["support-3", "support-4", "support-6", "support-7", "support-16"].map((id) => use[id].wall), ["support-3", "support-4", "support-6", "support-7", "support-16"].map((id) => [at(id).x, at(id).y]));
  assert.ok(f.cols.filter((c) => c.corner || !use[c.id].used).every((c) => use[c.id].wall === null));
});

test("used on the T2-core export with and without two plans drawn (fixtures/plans.json): the carrying rule", () => {
  const fx = JSON.parse(readFileSync(path.join(here, "fixtures", "plans.json"), "utf8"));
  const f = frameOf(fx.contours, fx.cores, fx.supportPoints)!;
  assert.equal(f.cols.length, fx.supportPoints.length);
  const units: XY[][][] = fx.floor.units.map((x: { rings: XY[][] }) => x.rings);
  const contour = ringSegs(fx.contours);
  for (const plans of [[], Object.values(fx.drawings) as Placed[]]) {
    const walls = floorWalls({ contours: fx.contours, cores: fx.cores, units, plans });
    assert.deepEqual(usedIds(frameUse(f, walls, contour)), carrying(states(f, walls, contour)), `${plans.length} plans`);
  }
  const bare = frameUse(f, floorWalls({ contours: fx.contours, cores: fx.cores, units, plans: [] }), contour);
  assert.deepEqual(usedIds(bare), [...fx.floor.hit].sort(), "the columns her generator counts as carried");
});

test("used on hand-made floors: as the carrying rule, a wall within a quarter grid, the outline only at a corner", () => {
  const f = frameOf([BOX], [], [pt("s5", 5, -10), pt("n5", 5, 3.75), pt("c", 20, -10), pt("mid", 0, -3)])!;
  const contour = ringSegs([BOX]);
  const at = (walls: Seg[]) => {
    const u = frameUse(f, walls, contour);
    assert.deepEqual(usedIds(u), carrying(states(f, walls, contour)));
    return usedIds(u);
  };
  assert.deepEqual(at([]), []);
  assert.deepEqual(at(contour), ["c"], "the outline carries only at the corner");
  assert.deepEqual(at([{ a: [5.15, -10], b: [5.15, -4] }]), ["s5"], "0.15 off: within a quarter grid");
  assert.deepEqual(at([{ a: [5.16, -10], b: [5.16, -4] }]), [], "0.16 off: not");
  assert.deepEqual(at([{ a: [5, 3.75], b: [5, 0] }]), ["n5"], "the other facade");
  assert.deepEqual(at([{ a: [4, -10], b: [6, -10] }]), [], "a wall along the facade does not count");
  assert.deepEqual(at([{ a: [-1, -3], b: [1, -3] }]), ["mid"], "a point off the outline carries a wall through it");
  const u = frameUse(f, [{ a: [5.1, -10], b: [5.1, -4] }, { a: [4.95, -10], b: [4.95, -4] }], contour);
  assert.deepEqual(u.s5.wall, [4.95, -10], "the knife plate at the nearest wall carried");
  assert.equal(frameUse(f, [{ a: [-1, -3], b: [1, -3] }], contour).mid.wall, null, "off the outline no plate");
});

// ------------------------------------------------------------------------------------------------ the drawing --

/** T2-core with the 4 corners and the 4 core-wall points of the north facade used (from its brief). */
const USED = new Set(pointsOf(T2).filter((p) => p.x === B2.x0 || p.x === B2.x1 || (p.y === B2.y1 && coreXs(T2).flat().includes(p.x))).map((p) => p.id));
/** The north facade's point at the second core's west wall (a used inner column), its x. */
const XIN = coreXs(T2)[1][0];
const render = (detail: Detail, k: number, use?: Record<string, ColumnUse>, f = frameT2()) => {
  const u = (px: number) => px / k;
  const uses = use ?? Object.fromEntries(f.cols.map((c) => [c.id, { used: USED.has(c.id), wall: USED.has(c.id) && !c.corner ? c.facade : null }]));
  return { f, html: renderToString(createElement("svg", null, createElement(FrameSvg, { f, use: uses, u, detail, look: LOOK }))) };
};
const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;
const segsIn = (html: string, cls: string) => {
  const m = html.match(new RegExp(`<path d="([^"]*)" class="${cls}"`));
  return m ? count(m[1], /M/g) : 0;
};

test("outline level: thin column lines, a used column a dark dot joined to the building, the others light rings, the bays' X", () => {
  assert.equal(USED.size, 8, "4 corners and 4 core-wall points");
  assert.ok(USED.has(pointsOf(T2).find((p) => p.x === XIN && p.y === B2.y1)!.id));
  const { html } = render(0, 19);
  assert.match(html, /<g class="fr-frame l0">/);
  assert.equal(count(html, /class="fr-col used l0"/g), 8);
  assert.equal(count(html, /class="fr-col free l0"/g), pointsOf(T2).length - USED.size, "18 columns in all, as step 1's points");
  assert.equal(segsIn(html, "fr-join l0"), 8, "each used column joined: 4 to the facade, 4 diagonals to the corners");
  assert.equal(segsIn(html, "fr-bay l0"), 6, "a rod a bay");
  assert.equal(segsIn(html, "fr-x l0"), 12, "an X a bay (two strokes)");
  assert.equal(count(html, /class="fr-axis l0"[^>]*stroke-dasharray/g), 0, "a solid thin line zoomed out");
  const r = Number(html.match(/class="fr-col used l0"[^>]*r="([\d.]+)"/)![1]);
  assert.ok(near(r, (2.6 + 0.3) / 19, 1e-4), `${r}`);
  assert.ok(!/fr-bracket|fr-break|fr-steel/.test(html), "no bracket zoomed out");
  // the joint of a facade column from its centre to the point on the facade
  assert.ok(html.match(/<path d="([^"]*)" class="fr-join l0"/)![1].includes(`M${XIN} ${out38(B2.y1, 1)}L${XIN} ${B2.y1}`));
});

test("room level: the tubes at true size, a bracket only where used, dash-dot column lines", () => {
  const { html } = render(1, 36);
  assert.equal(count(html, /class="fr-col used l1"[^>]*r="0\.0842"/g), 8, "used: the tube at 168.3 mm");
  assert.equal(count(html, /class="fr-col free l1"/g), pointsOf(T2).length - USED.size);
  assert.equal(segsIn(html, "fr-bracket l1"), 8, "a black bracket a used column, none for the others");
  assert.match(html, /class="fr-axis l1"[^>]*stroke-dasharray="[\d.]+ [\d.]+ [\d.]+ [\d.]+"/);
  // a used inner column's bracket runs from its centre into the facade's black (0.6 px inside its outer face)
  const d = html.match(/<path d="([^"]*)" class="fr-bracket l1"/)![1];
  const into = r4(B2.y1 + 0.245 - 0.6 / 36);
  assert.ok(d.includes(`M${XIN} ${out38(B2.y1, 1)}L${XIN} ${into}`), d);
  assert.ok(d.includes(`M${out38(B2.x1, 1)} ${out38(B2.y1, 1)}L${r4(B2.x1 + 0.245 - 0.6 / 36)} ${into}`), "the corner's along the mitre");
});

test("furniture level: the tube cut, the bracket through a thermal break into the wall end, gussets, dowels from 120 px a metre", () => {
  const at66 = render(2, 66).html;
  assert.equal(count(at66, /class="fr-col used l2"/g), 8);
  assert.equal(count(at66, /class="fr-col used l2 rim"/g), 0, "the tube's wall only from 120 px a metre");
  assert.equal(count(at66, /class="fr-col free l2"/g), pointsOf(T2).length - USED.size);
  assert.equal(count(at66, /class="fr-break"/g), 8, "a thermal break a used column (the corners' in the insulation's corner square)");
  assert.equal(count(at66, /class="fr-steel"/g), 8, "the body and the knife plate of each used inner column");
  assert.equal(count(at66, /class="fr-bracket l2"/g), 4, "the corner columns' diagonal brackets");
  assert.equal(segsIn(at66, "fr-gusset"), 12, "two gusset plates a braced bay");
  assert.equal(count(at66, /fr-dowel/g), 0, "no dowels at the level's start");
  const at200 = render(2, 200).html;
  assert.equal(count(at200, /class="fr-col used l2 rim"/g), 8);
  assert.equal(segsIn(at200, "fr-dowel"), 12, "three dowels a knife plate, dashed");
  assert.match(at200, /class="fr-dowel"[^>]*stroke-dasharray/);
  // the knife plate slotted 0.40 m into the wall from the facade's outer layer: from the insulation's outer face
  // (y1 + 0.075 + 0.12) to 0.325 m inside the grid line; the body from the tube's inner face to the insulation's
  const steel = [...at200.matchAll(/<rect class="fr-steel" x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
  const Y = B2.y1;
  assert.ok(steel.some(([x, y, w, h]) => near(x + w / 2, XIN, 1e-4) && near(y, Y - (FRAME_M.slot - 0.075), 1e-4) && near(y + h, Y + 0.075 + 0.12, 1e-4)), JSON.stringify(steel));
  assert.ok(steel.some(([x, y, w, h]) => near(x + w / 2, XIN, 1e-4) && near(y, Y + 0.075 + 0.12, 1e-4) && near(y + h, Y + FRAME.off - TUBE_R, 1e-4)));
  // an unused column draws no bracket at any level
  const f = frameT2();
  const none = Object.fromEntries(f.cols.map((c) => [c.id, { used: false, wall: null }]));
  for (const d of [0, 1, 2] as Detail[]) {
    const h = render(d, [19, 36, 200][d], none).html;
    assert.ok(!/fr-join|fr-bracket|fr-break|fr-steel|fr-dowel|fr-col used/.test(h), `level ${d}`);
    assert.equal(count(h, /class="fr-col free/g), pointsOf(T2).length);
  }
});

test("a point off the outline is drawn where it is, with no joint and no bracket even when used", () => {
  const f = frameOf([BOX], [], [pt("c", 20, -10), pt("mid", 0, -3)])!;
  const use = { c: { used: true, wall: null }, mid: { used: true, wall: null } };
  for (const [d, k] of [[0, 19], [1, 36], [2, 200]] as [Detail, number][]) {
    const h = render(d, k, use, f).html;
    assert.match(h, new RegExp(`class="fr-col used l${d}[^"]*" cx="0" cy="-3"`), `level ${d}: at its place`);
    assert.ok(!/L0 -3|M0 -3/.test(h), `level ${d}: nothing joins it`);
  }
  assert.equal(segsIn(render(0, 19, use, f).html, "fr-join l0"), 1, "only the corner column joined");
});

test("the dimensions outside the building stand past the columns", () => {
  const outer = LOOK.panel / 2 + LOOK.insulation + LOOK.cladding;
  for (const [detail, k] of [[0, 19], [1, 36], [2, 66], [2, 200]] as [Detail, number][]) {
    const u = (px: number) => px / k;
    const off = dimOffOf(outer, detail, u);
    const edge = FRAME.off + (detail === 0 ? Math.max(TUBE_R, u(FRAME_PX.dot + 0.3)) : TUBE_R);
    assert.ok(off > edge, `level ${detail} at ${k}: ${off} past ${edge}`);
    const [len, depth] = buildingDims([BOX], off, u);
    assert.ok(len.ext.every((e) => e !== null && e > 3.75 + edge), "the extension lines start past the columns");
    assert.ok(depth.ext.every((e) => e !== null && e > 20 + edge));
  }
});

test("the design canvas hands step 1's points to the frame; no rhythm of its own; the building stage keeps the points", () => {
  const canvas = readFileSync(path.join(here, "..", "src", "ui", "DesignCanvas.tsx"), "utf8");
  assert.match(canvas, /<FrameSvg /);
  assert.match(canvas, /frameOf\(ofKind\("contour"\), ofKind\("core"\), building\.supportPoints \?\? \[\]\)/, "the frame's columns from step 1");
  assert.match(canvas, /frameUse\(frame, floorWalls\(\{ contours, cores, units, plans, corridors \}\), outer\)/, "used by the carrying rule's tolerance; the corridors open the cores (IN113)");
  assert.match(canvas, /supportPoints=\{NO_SUPPORTS\}/, "her canvas is handed none (the frame draws them)");
  assert.ok(!/SupportsSvg|supportMarks|dz-sp\b|className="dz-supports/.test(canvas), "none of the earlier marks");
  // since R45 (H302) the offset and the building's overall come from ui/PlanMarks.tsx, which Building and Floor call too
  assert.match(canvas, /const dimOff = planDimOff\(outerOff, !!frame, detail, u\);/);
  const marks = readFileSync(path.join(here, "..", "src", "ui", "PlanMarks.tsx"), "utf8");
  assert.match(marks, /\(hasFrame \? dimOffOf\(outerOff, detail, u\) : outerOff\)/);
  assert.match(marks, /buildingDims\(.*, dimOff, u,/, "the overall past the columns");
  assert.equal((canvas.match(/aptChains\(rings, contourHere, dimOff,|roomChains\(.*, dimOff, u,|overallDimLines\(.*, dimOff, u,/g) ?? []).length, 3, "every dimension outside the building past the columns");
  const frame = readFileSync(path.join(here, "..", "src", "studio", "frame.ts"), "utf8");
  assert.ok(!/every|Math\.round\(\(a0 \+ a1\)|step\b/.test(frame.replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "")), "no rhythm or column of the frame's own in the code");
  assert.ok(!/every/.test(JSON.stringify(FRAME)));
  const stage = readFileSync(path.join(here, "..", "src", "ui", "BuildingCanvas.tsx"), "utf8");
  assert.match(stage, /supportPoints=\{b\.supportPoints\}/, "the building stage still shows them");
});
