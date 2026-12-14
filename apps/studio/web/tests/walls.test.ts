// The walls at the room level (AP47, AP48; WALLS.md sections 2 and 5, package W1; H128; src/studio/walls.ts):
// floor 1 of the architect's project as a fixture (fixtures/walls/floor1.json: 43 junctions of 13 kinds, the loggia beside
// F1-05's kitchen one panel on x = 3.125), the 15 floors of the junction catalogue with the corner loggia and the recess
// of one cell (scratch/H125/check_catalogue.py, ported), each at four sets of thicknesses: no two panels overlap, no hole
// at a wall's side or a junction, the facade's insulation and cladding equal to the true offset rings of the warm floor
// (computed here with polygon-clipping, independently of walls.ts), never on a panel or a warm cell; the recess of one
// cell filled with insulation, no cladding inside it; the doors (none moved at 15 cm, the entrances at 24 cm kept clear of
// the panels meeting them, an entrance between two walls narrowed where the panels leave it less than 1.00 m); the canvas's walls with an apartment left
// out plus that apartment's own walls (the plan editor) equal to the floor's.
// The panels by the rule set R133 (AP51; WALLS_RESEARCH.md 7.1; H135): on floor 1 the 40 panels of
// scratch/H134/r133_report.json (the same lengths as built, the three splits at y = -3.125 of the walls over 13.5 m),
// the 0.625 m grid as ticks on the room-side faces (355 grid points, 659 free faces, 494 on the room side, 473 drawn with
// the doors of the three designs cut, as H134 counted), none in a door's gap, on the facade's insulated face or where a
// wall meets that face; no split in a door; the rooms' level one solid shape in the ink with no light line inside it.
// The furniture level (package W2, H129): the layers around the loggia, a light wall butting against the load-bearing
// panels, the structure drawn from detail 2 (hatched and outlined panels, the joints, the ticks, the insulation with its
// wave, the light cladding, the outline of the cut, railing band), the threshold default 40.
// The joints at the furniture level (H130): the load-bearing panels are one hatched shape whose dark outline runs along the
// faces and free ends only (`faces`, checked against the union by polygon-clipping), never along a joint, and every joint
// where a load-bearing panel butts against another or is split (`seams`) is a line from face to face (H131).
// The line weights of a construction plan at the furniture level (AP57 (a), H145; planWeights): the outline of the cut
// (the solid of panels, insulation and cladding) the heaviest, 1.8 px at 66 px a metre and 2.6 px at 200; the joints,
// the panels' outline, the layers' outlines and the ticks thin and solid; the CLT hatch and the insulation's wave the
// lightest; no dots, no dashes (the wave itself in tests/wave.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import polygonClipping from "polygon-clipping";
import type { MultiPolygon, Polygon, Ring } from "polygon-clipping";
import type { Placed, XY } from "../src/design/model";
import { detailOf, doorsToDraw, planDoors } from "../src/studio/canvasDraw";
import type { DoorMark } from "../src/studio/canvasDraw";
import { MAX_PANEL_M, PANEL_M, TICK_M, WINDOW_M, WallGrid, doorsOnPanels, floorShapes, gridOf, isCold, junctionKind, linesPath, loopsPath, outlineOf, ownShapes, panelOf, planWeights, rectsPath, shapesOf, sideKey, solidPath, structureOf, wavePath, windowParts } from "../src/studio/walls";
import type { FloorInput, FloorShapes, Opening, Rect, Space, WallsLook } from "../src/studio/walls";
import { DOOR_DRAWN_M, WALLS_LOOK, ZOOM_PX } from "../src/studio/look";
import { DEFAULT_SETTINGS } from "../src/studio/settings";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { LIGHT_LOOK, LightWalls, PlanBody, PlanDoors, PlanLabels, WallsContext, WallsSvg, lightWallPx } from "../src/ui/editor/PlanSvg";
import type { LightLook } from "../src/ui/editor/PlanSvg";
import { createHash } from "node:crypto";
import type { WallsCtx } from "../src/ui/editor/PlanSvg";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = JSON.parse(readFileSync(path.join(here, "fixtures", "walls", "floor1.json"), "utf8")) as {
  contour: XY[][];
  units: { apt: string; rings: XY[][]; entrance: { a: XY; b: XY } | null }[];
  plans: Record<string, Placed>;
};
const G = 0.625;
/** The four sets of thicknesses (panel, insulation, cladding) of WALLS.md 2.4 and check_catalogue.py. */
const SETS: [number, number, number][] = [[0.15, 0.12, 0.05], [0.1, 0, 0.02], [0.24, 0.24, 0.08], [0.15, 0.2, 0.05]];
const lookOf = ([panel, insulation, cladding]: [number, number, number]): WallsLook => ({ panel, insulation, cladding });
const L15: WallsLook = { panel: 0.15, insulation: 0.12, cladding: 0.05 };
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) < e;

function floor1(hidden: string[] = []): FloorInput {
  return { contours: fx.contour, units: fx.units.map((u) => ({ apt: u.apt, rings: u.rings, plan: fx.plans[u.apt] ?? null, entrance: u.entrance, hidden: hidden.includes(u.apt) })) };
}

// ------------------------------------------------------------------------------------------ geometry helpers --

const area = (r: Rect) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const meet = (a: Rect, b: Rect) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
/** The area two lists of rectangles share (one list: its rectangles among themselves). */
function overlap(xs: readonly Rect[], ys: readonly Rect[] | null = null): number {
  let t = 0;
  if (ys === null) for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) t += meet(xs[i], xs[j]);
  else for (const x of xs) for (const y of ys) t += meet(x, y);
  return t;
}
const covered = (box: Rect, rs: readonly Rect[]) => rs.reduce((t, r) => t + meet(box, r), 0);
const poly = (r: Rect): Polygon => [[[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]], [r[0], r[1]]]];
const shoelace = (ring: Ring) => ring.reduce((t, p, i) => t + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0) / 2;
const mpArea = (m: MultiPolygon) => m.reduce((t, p) => t + p.reduce((s, ring, k) => s + (k === 0 ? 1 : -1) * Math.abs(shoelace(ring)), 0), 0);
const unionOf = (rs: readonly Rect[]): MultiPolygon => (rs.length ? polygonClipping.union(poly(rs[0]), ...rs.slice(1).map(poly)) : []);

/** The warm cells as row runs, each grown by `d` on every side (with `d` 0: the warm floor, rectangles that never
 *  overlap). */
function warmRuns(F: WallGrid, d: number): Rect[] {
  const out: Rect[] = [];
  for (let j = 0; j < F.h; j++) {
    let start: number | null = null;
    for (let i = 0; i <= F.w; i++) {
      const warm = i < F.w && !isCold(F.at(i, j));
      if (warm && start === null) start = i;
      if (!warm && start !== null) {
        out.push([F.x0 + start * G - d, F.y0 + j * G - d, F.x0 + i * G + d, F.y0 + (j + 1) * G + d]);
        start = null;
      }
    }
  }
  return out;
}

/**
 * The checks of scratch/H125/check_geometry.py on one floor at one set of thicknesses: no two panels overlap; every
 * wall side's band is covered by a panel (a divider's by a panel or the facade's layers) and every junction square where
 * two or more walls meet; the insulation and the cladding equal the true offset rings (the warm floor grown by half a
 * panel, by half a panel plus the insulation, by the whole facade; unions by polygon-clipping); the layers never on a
 * panel, on each other or on a warm cell.
 */
function check(F: WallGrid, look: WallsLook) {
  const s = shapesOf(F, look);
  const h = look.panel / 2;
  const wall = new Set(["f", "q", "c", "p", "i", "w"]);
  let missing = 0;
  for (const x of F.sides().values()) {
    if (!wall.has(x.k)) continue;
    const at = F.across(x.ax, x.line);
    const a = F.along(x.ax, x.pos);
    const core: Rect = x.ax === "h" ? [a + h, at - h, a + G - h, at + h] : [at - h, a + h, at + h, a + G - h];
    missing += area(core) - covered(core, x.k === "q" ? [...s.panels, ...s.ins, ...s.clad] : s.panels);
  }
  let squares = 0;
  for (let I = 0; I <= F.w; I++)
    for (let J = 0; J <= F.h; J++) {
      const A = Object.values(F.arms(I, J));
      if (A.length < 2 || A.some((x) => x!.k === "q")) continue;
      const sq: Rect = [F.nx(I) - h, F.ny(J) - h, F.nx(I) + h, F.ny(J) + h];
      if (area(sq) - covered(sq, s.panels) > 1e-9) squares++;
    }
  const grown = (d: number) => unionOf(warmRuns(F, d));
  const ringIns = polygonClipping.difference(grown(h + look.insulation), grown(h));
  const ringClad = polygonClipping.difference(grown(h + look.insulation + look.cladding), grown(h + look.insulation));
  const warm = warmRuns(F, 0);
  return {
    panels: F.panels().length,
    panel_overlap: overlap(s.panels),
    side_band_missing: Math.abs(missing),
    junction_squares_missing: squares,
    insulation_vs_ring: s.ins.length || ringIns.length ? mpArea(polygonClipping.xor(unionOf(s.ins), ringIns)) : 0,
    cladding_vs_ring: s.clad.length || ringClad.length ? mpArea(polygonClipping.xor(unionOf(s.clad), ringClad)) : 0,
    layers_over_panels: overlap(s.ins, s.panels) + overlap(s.clad, s.panels),
    layers_overlap: overlap(s.ins) + overlap(s.clad) + overlap(s.ins, s.clad),
    layers_in_warm: overlap(s.ins, warm) + overlap(s.clad, warm),
    ins_area: s.ins.reduce((t, r) => t + area(r), 0),
  };
}

function assertClean(r: ReturnType<typeof check>, tag: string) {
  const bad = Object.entries(r).filter(([k, v]) => k !== "panels" && k !== "ins_area" && Math.abs(v) > 1e-9);
  assert.deepEqual(bad, [], `${tag}: ${JSON.stringify(r)}`);
}

// --------------------------------------------------------------------------------------- the catalogue floors --

/** The legend of scratch/H125/boards.py `LEG`: apartment, room, type. */
const LEG: Record<string, [string, string, string]> = {
  a: ["A", "a", "Living room"], b: ["A", "b", "Bedroom"], c: ["A", "c", "Children"], d: ["A", "d", "Bathroom"],
  K: ["B", "k", "Kitchen"], B: ["B", "b", "Bedroom"], g: ["A", "g", "Loggia"], h: ["B", "h", "Loggia"],
};
/** A synthetic floor from rows of characters, top row first, each a 0.625 m cell ('.' outside, 'C' a core), as
 *  boards.py `mini`. */
function mini(rows: string[], o: { light?: string[]; free?: string[]; opened?: string[] } = {}): WallGrid {
  const nr = rows.length;
  const nc = rows[0].length;
  const cells: Space[] = new Array(nr * nc);
  rows.forEach((row, r) =>
    [...row].forEach((ch, i) => {
      const j = nr - 1 - r;
      cells[j * nc + i] = ch === "." ? { k: "out" } : ch === "C" ? { k: "core", id: "0" } : { k: "apt", apt: LEG[ch][0], room: LEG[ch][1], type: LEG[ch][2] };
    }),
  );
  const F = new WallGrid(G, 0, 0, nc, nr, cells);
  for (const k of o.light ?? []) F.light.add(k);
  for (const k of o.free ?? []) F.free.add(k);
  for (const k of o.opened ?? []) F.opened.add(k);
  return F;
}
const rep = (s: string, n: number) => Array.from({ length: n }, () => s);
const range = (a: number, b: number) => Array.from({ length: b - a }, (_, k) => a + k);

/** The 15 tiles of the board "How the panels come together" (boards.py `junction_floors`), the corner loggia and the
 *  recess of one cell (check_catalogue.py). */
const CATALOGUE: [string, () => WallGrid][] = [
  ["L corner", () => mini([...rep("aaaaaaaaaa", 4), ...rep("aaaabbbbbb", 4)])],
  ["T", () => mini([...rep("aaaabbbbbb", 4), ...rep("aaaacccccc", 4)])],
  ["X", () => mini([...rep("aaaabbbbbb", 4), ...rep("ccccdddddd", 4)])],
  ["Building corner", () => mini([...rep("...aaaaa", 5), ...rep("........", 3)])],
  ["Inner corner of the outline", () => mini([...rep("aaaaaaaa", 5), ...rep("...aaaaa", 3)])],
  ["Interior wall at the facade", () => mini([...rep("aaaabbbb", 4), ...rep("........", 3)])],
  ["Party wall at the facade", () => mini([...rep("aaaaBBBB", 4), ...rep("........", 3)])],
  ["Stepped outline at a core", () => mini([...rep("aaCCCCCCC", 4), ...rep("aaaaBBBBB", 4)])],
  ["Loggia beside a kitchen", () => mini([...rep("aaaaKKKK", 5), ...rep("ggggKKKK", 2)])],
  ["Door to the loggia", () => mini([...rep("aaaaaaaa", 4), ...rep("gggggggg", 2)])],
  ["Free-standing wall", () => mini([...rep("aaaaaaaa", 5), ...rep("bbbbbbbb", 3)], { free: [sideKey("v", 4, 3), sideKey("v", 4, 4)] })],
  ["Opening beside a wall", () => mini(rep("aaaabbbb", 8), { opened: range(4, 8).map((j) => sideKey("v", 4, j)) })],
  ["Door beside a T", () => mini([...rep("aaaabbbbbb", 4), ...rep("aaaacccccc", 4)])],
  ["Non-load-bearing walls", () => mini([...rep("aaaabbbbbb", 4), ...rep("aaaacccccc", 4)], { light: [...range(4, 10).map((i) => sideKey("h", 4, i)), ...range(4, 8).map((j) => sideKey("v", 4, j))] })],
  ["Two loggias side by side", () => mini([...rep("aaaaBBBB", 3), ...rep("gggghhhh", 3)])],
  ["Corner loggia", () => mini([...rep("aaaaaa", 4), ...rep("aaaagg", 2)])],
  ["Recess of one cell", () => mini([...rep("aaaaaaaa", 5), ...rep("aaa.aaaa", 2)])],
];
/** The panels each catalogue floor has (check_catalogue.json, the same at every set). */
const CATALOGUE_PANELS: Record<string, number> = {
  "L corner": 6, T: 6, X: 7, "Building corner": 4, "Inner corner of the outline": 6, "Interior wall at the facade": 5, "Party wall at the facade": 7,
  "Stepped outline at a core": 10, "Loggia beside a kitchen": 7, "Door to the loggia": 4, "Free-standing wall": 6, "Opening beside a wall": 5,
  "Door beside a T": 6, "Non-load-bearing walls": 7, "Two loggias side by side": 8, "Corner loggia": 6, "Recess of one cell": 8,
};

// ------------------------------------------------------------------------------------------------ floor 1 --

/** The 13 kinds of junction of floor 1 and their counts (WALLS.md 2.6; scratch/H125/stats.json). */
const FLOOR1_JUNCTIONS: Record<string, number> = {
  "L f-f through f convex": 6,
  "L c-c through c": 1,
  "T c-f-f through c straight": 4,
  "T f-f-p through p straight": 5,
  "T c-c-p through c+c": 2,
  "T c-c-p through c+p": 3,
  "L p-p through p": 3,
  "T f-f-p through f+p concave": 2,
  "T i-p-p through p+p": 6,
  "T i-i-i through i+i": 3,
  "T f-f-i through f+f straight": 3,
  "T c-c-i through c+c": 2,
  "L i-i through i": 3,
};

/** The 40 panels of floor 1 under R133, their lengths as built in metres (scratch/H134/r133_report.json `floor1.lengths_m`,
 *  the same as scratch/H133/compare.json "R-x +max13.5" and WALLS_RESEARCH.md 7.2). */
const FLOOR1_R133_LENGTHS = [
  1.725, 2.35, 2.35, 2.35, 2.5, 2.5, 2.5, 3.75, 4.225, 4.85, 4.85, 4.85, 4.85, 4.85, 4.85, 4.85, 5.0, 6.25, 6.25, 6.25, 6.25, 6.4, 6.725, 6.725,
  6.8, 6.8, 6.8, 6.8, 6.8, 6.875, 6.95, 7.35, 7.5, 7.5, 7.5, 7.5, 8.125, 9.375, 10.0, 10.15,
];

test("floor 1 from the canvas's data by R133: 40 panels (17 facade, 10 interior, 6 core, 7 party), the lengths of H134, 43 junctions of 13 kinds", () => {
  const F = gridOf(floor1());
  assert.equal(F.longAxis, "x", "the building's long direction: 40 m along x");
  const P = F.panels();
  assert.equal(P.length, 40);
  const by: Record<string, number> = {};
  for (const p of P) by[p.k] = (by[p.k] ?? 0) + 1;
  // the two gables (facade) and the party wall on x = -1.875 are split, each piece keeps its kind
  assert.deepEqual(by, { f: 17, i: 10, c: 6, p: 7 });
  const lengths = P.map((p) => F.builtOf(p)).map(([a, b]) => Math.round((b - a) * 1000) / 1000).sort((a, b) => a - b);
  assert.deepEqual(lengths, FLOOR1_R133_LENGTHS, "the lengths as built of scratch/H134/r133_report.json");
  assert.equal(new Set(lengths).size, 19);
  assert.ok(Math.max(...lengths) <= MAX_PANEL_M);
  // the splits: the gables on x = -20 and 20 (13.6 m, at the grid point nearest the middle, no wall meets them there) and
  // the party wall on x = -1.875 (13.75 m, at the wall meeting it), all at y = -3.125, both pieces flush ('j')
  const splits = P.filter((p) => p.ax === "v" && p.eh === "j").map((p) => [F.nx(p.line), F.ny(p.hi)]);
  assert.deepEqual(splits, [[-20, -3.125], [-1.875, -3.125], [20, -3.125]]);
  for (const [x, y] of splits) assert.ok(P.some((p) => p.ax === "v" && near(F.nx(p.line), x) && p.el === "j" && near(F.ny(p.lo), y)), `the upper piece at x = ${x}`);
  const J: Record<string, number> = {};
  for (const j of F.junctions()) J[junctionKind(j)] = (J[junctionKind(j)] ?? 0) + 1;
  assert.deepEqual(J, FLOOR1_JUNCTIONS);
  assert.equal(Object.values(J).reduce((t, n) => t + n, 0), 43);
  // the open kitchens of F1-04 and F1-06: their room lines meet walls at 4 points (WALLS.md 2.6)
  let open = 0;
  for (let I = 0; I <= F.w; I++) for (let J = 0; J <= F.h; J++) if (Object.keys(F.arms(I, J, new Set(["o"] as const))).length && Object.keys(F.arms(I, J)).length) open++;
  assert.equal(open, 4);
});

test("R133 between equal walls: the long direction runs through at the L of the party walls of F1-02 and F1-03 (x = -5.625, y = -2.5)", () => {
  // H125 let the longer wall (along y) run through there; R133 the wall along x (WALLS_RESEARCH.md 7.2: 6.25 and 7.65 m
  // become 6.4 and 7.5 m)
  const F = gridOf(floor1());
  F.panel = 0.15;
  const I = Math.round((-5.625 - F.x0) / G);
  const J = Math.round((-2.5 - F.y0) / G);
  const r = F.resolve(I, J);
  assert.equal(r.axis, "x");
  const ends = Object.entries(r.ext).sort();
  assert.equal(ends.length, 2);
  assert.ok(ends.some(([d, e]) => (d === "E" || d === "W") && e === "t") && ends.some(([d, e]) => (d === "N" || d === "S") && e === "b"), JSON.stringify(ends));
  const len = (p: ReturnType<WallGrid["panels"]>[number]) => Math.round((F.builtOf(p)[1] - F.builtOf(p)[0]) * 1000) / 1000;
  const atNode = F.panels().filter((p) => (p.ax === "h" && p.line === J && (p.lo === I || p.hi === I)) || (p.ax === "v" && p.line === I && (p.lo === J || p.hi === J)));
  assert.deepEqual(atNode.map(len).sort((a, b) => a - b), [6.4, 7.5]);
});

test("a panel over 13.5 m is split where a wall meets it, else at the grid point nearest its middle in no door; never in a door", () => {
  // a building 20 m long (32 cells) and 2.5 m deep, one apartment: each long facade (20.15 m as built) split at its middle
  const rows = rep("a".repeat(32), 4);
  const F = mini(rows);
  const long = F.panels().filter((p) => p.ax === "h");
  assert.equal(long.length, 4, "each long facade in two");
  assert.deepEqual(long.filter((p) => p.eh === "j").map((p) => F.nx(p.hi)), [10, 10]);
  for (const p of long) assert.ok(F.builtOf(p)[1] - F.builtOf(p)[0] <= MAX_PANEL_M);
  // with a wall across at x = 7.5 (cell 12): the facades split there, where it meets them
  const F2 = mini(rep("a".repeat(12) + "b".repeat(20), 4));
  assert.deepEqual(F2.panels().filter((p) => p.ax === "h" && p.eh === "j").map((p) => F2.nx(p.hi)), [7.5, 7.5]);
  // without it, a door's opening over the middle of the south facade (x 9.375 to 10.625) moves the split to the nearest
  // grid point outside it, the lower of the two as near (8.75); the north facade still splits at 10
  const F3 = mini(rows);
  F3.doorSpans.push({ ax: "h", at: 0, lo: 9.375, hi: 10.625 });
  assert.deepEqual(F3.panels().filter((p) => p.ax === "h" && p.line === 4 && p.eh === "j").map((p) => F3.nx(p.hi)), [10]);
  assert.deepEqual(F3.panels().filter((p) => p.ax === "h" && p.line === 0 && p.eh === "j").map((p) => F3.nx(p.hi)), [8.75]);
  // on floor 1 no split lies in a door's opening
  const F1 = gridOf(floor1());
  for (const p of F1.panels().filter((q) => q.eh === "j" && q.el !== "j"))
    assert.ok(!F1.doorSpans.some((d) => d.ax === p.ax && near(d.at, F1.across(p.ax, p.line), 1e-6) && F1.along(p.ax, p.hi) >= d.lo - 1e-9 && F1.along(p.ax, p.hi) <= d.hi + 1e-9));
  assert.ok(F1.doorSpans.length >= 15, `${F1.doorSpans.length} door openings read`);
});

test("the loggia beside F1-05's kitchen: one panel on x = 3.125 from the outer facade to the wall along the core, the back wall between", () => {
  const F = gridOf(floor1());
  const on = F.panels().filter((p) => p.ax === "v" && near(F.nx(p.line), 3.125));
  assert.deepEqual(on.map((p) => [F.ny(p.lo), F.ny(p.hi), p.el, p.eh, p.kinds]), [[-10, -2.5, "b", "b", { f: 3, p: 9 }]]);
  const back = F.panels().filter((p) => p.ax === "h" && near(F.ny(p.line), -8.125) && F.nx(p.lo) < 0);
  assert.deepEqual(back.map((p) => [F.nx(p.lo), F.nx(p.hi), p.el, p.eh]), [[-1.875, 3.125, "b", "b"]]);
  // the kitchen's face is straight: the panel's band from y -10 to -2.5 is one rectangle, its face 7.5 cm off the line
  const s = floorShapes(floor1(), L15).shapes;
  const kitchen = s.panels.filter((r) => near(r[0], 3.05) && near(r[2], 3.2));
  assert.deepEqual(kitchen, [[3.05, -10 + 0.075, 3.2, -2.5 - 0.075]]);
  // the insulation and cladding run around the loggia on its cold side, none inside the warm floor (checked below at
  // four sets); the railing in the facade's outer plane between the claddings of the side walls
  assert.deepEqual(s.rails.map((r) => [r.a, r.b]), [[[-1.875 + 0.245, -10.245], [3.125 - 0.245, -10.245]]]);
  // the back wall butts at both side walls: a joint at each end, in line with their faces
  const backJoints = s.joints.filter((j) => near(j.a[1], -8.125 - 0.075) && near(j.b[1], -8.125 + 0.075) && j.a[0] > -2 && j.a[0] < 3.2).map((j) => j.a[0]).sort((a, b) => a - b);
  assert.deepEqual(backJoints, [-1.875 + 0.075, 3.125 - 0.075]);
});

test("floor 1 at four sets of thicknesses: no overlap, no hole, the layers equal to the offset rings, never on a panel or a warm cell", () => {
  const F = gridOf(floor1());
  for (const set of SETS) {
    const r = check(F, lookOf(set));
    assert.equal(r.panels, 40);
    assertClean(r, `floor 1 at ${set.join("/")}`);
  }
  // the insulation's area at the defaults as the H125 check measured it (no door gaps there)
  assert.ok(near(check(F, L15).ins_area, 13.4796, 1e-4), String(check(F, L15).ins_area));
});

test("the junction catalogue, a corner loggia and a recess of one cell: every floor clean at every set (68 cases)", () => {
  let n = 0;
  for (const [title, make] of CATALOGUE) {
    const F = make();
    assert.equal(F.panels().length, CATALOGUE_PANELS[title], title);
    for (const set of SETS) {
      assertClean(check(F, lookOf(set)), `${title} at ${set.join("/")}`);
      n++;
    }
  }
  assert.equal(n, 68);
});

test("a recess of one cell with thick layers (24/24/8 cm) is filled: panels and insulation cover it, no cladding inside", () => {
  const F = CATALOGUE.find(([t]) => t === "Recess of one cell")![1]();
  const look = lookOf([0.24, 0.24, 0.08]);
  const s = shapesOf(F, look);
  const recess: Rect = [3 * G, 0, 4 * G, 2 * G];
  assert.ok(near(covered(recess, [...s.panels, ...s.ins]), area(recess)), "the recess is filled");
  assert.ok(near(covered(recess, s.clad), 0), "no cladding inside the filled recess");
  // the cladding runs on outside the recess, along the outer plane, across its mouth
  assert.ok(covered([3 * G, -0.44, 4 * G, -0.36], s.clad) > 0.625 * 0.08 - 1e-9);
  // at the defaults the recess stays open in the middle (0.625 m wide, 0.245 m of layers each side)
  const d = shapesOf(F, L15);
  assert.ok(area(recess) - covered(recess, [...d.panels, ...d.ins, ...d.clad]) > 0.1);
});

test("a corner loggia: the two railings meet in the facade's outer plane", () => {
  const F = CATALOGUE.find(([t]) => t === "Corner loggia")![1]();
  for (const set of SETS) {
    const look = lookOf(set);
    const dOut = look.panel / 2 + look.insulation + look.cladding;
    const rails = shapesOf(F, look).rails;
    assert.equal(rails.length, 2);
    const corner: XY = [6 * G + dOut, -dOut];
    assert.ok(rails.every((r) => [r.a, r.b].some((p) => near(p[0], corner[0]) && near(p[1], corner[1]))), JSON.stringify(rails));
  }
});

// -------------------------------------------------------------------------------------------------- doors --

/** Every opening of floor 1's three plans, with its door as drawn on the panels. */
function floorDoors(look: WallsLook) {
  const inp = floor1();
  const F = gridOf(inp);
  const out: { apt: string; open: DoorMark; door: DoorMark }[] = [];
  for (const apt of ["F1-04", "F1-05", "F1-06"]) {
    const opens = doorsToDraw(planDoors(fx.plans[apt]));
    const r = doorsOnPanels(F, opens, look);
    opens.forEach((o, i) => out.push({ apt, open: o, door: r.doors[i] }));
  }
  return { F, out };
}
const mid = (d: { a: XY; b: XY }): XY => [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];

test("doors at 15 cm: none of the 11 doors of F1-04 to F1-06 moves or narrows; each leaf hinged on the face it opens to", () => {
  const { out } = floorDoors(L15);
  assert.equal(out.length, 11);
  for (const { apt, open, door } of out) {
    assert.ok(near(door.width, open.entrance ? 1.0 : 0.9), `${apt}: ${door.width}`);
    assert.ok(near(mid(door)[0], mid(open)[0]) && near(mid(door)[1], mid(open)[1]), `${apt}: moved`);
    const f = door.face!;
    // the leaf on the face toward the side it opens to: half a panel, the loggia's door (a facade) at the cladding
    const loggia = apt === "F1-04" && open.room === "g";
    assert.ok(near(Math.hypot(f[0], f[1]), loggia ? 0.245 : 0.075), `${apt} ${open.room}: face ${f}`);
    assert.ok(near(f[0] * open.toward[0] + f[1] * open.toward[1], Math.hypot(f[0], f[1])), "on the side it opens to");
    assert.equal(door.cut, true);
  }
});

test("the entrances at 24 cm: kept clear of the panel meeting them, their width kept; an entrance between two walls narrows only where the panels leave less than 1.00 m", () => {
  const look = lookOf([0.24, 0.12, 0.05]);
  const { out } = floorDoors(look);
  const ents = out.filter((x) => x.open.entrance);
  assert.deepEqual(ents.map((x) => x.apt), ["F1-04", "F1-05", "F1-06"]);
  const centres = ents.map((x) => (near(x.door.a[0], x.door.b[0]) ? mid(x.door)[1] : mid(x.door)[0]));
  for (const [c, want] of [[centres[0], -1.875], [centres[1], 6.25], [centres[2], 8.75]]) assert.ok(near(c, want), `${c} != ${want}`);
  assert.ok(ents.every((x) => near(x.door.width, 1.0)));
  // no gap lies on a panel of the floor: every door's gap is clear of the panels left after the cuts
  const all = floorShapes(floor1(), look).shapes.panels;
  const h = look.panel / 2;
  for (const { door } of out) {
    const gap: Rect = near(door.a[0], door.b[0]) ? [door.a[0] - h, Math.min(door.a[1], door.b[1]), door.a[0] + h, Math.max(door.a[1], door.b[1])] : [Math.min(door.a[0], door.b[0]), door.a[1] - h, Math.max(door.a[0], door.b[0]), door.a[1] + h];
    assert.ok(near(covered(gap, all), 0), `gap ${JSON.stringify(gap)} on a panel`);
  }
  // a corridor (a core) above an apartment whose hall is two cells wide between two walls: the entrance narrows
  const T = mini(["CCCCCC", "aabbcc", "aabbcc"]);
  const ent: DoorMark = { entrance: true, room: "b", from: "entrance", a: [1.25, 1.25], b: [2.5, 1.25], inward: [0, -1], toward: [0, -1], leaf: [1.25, 0], sweep: 0, width: 1.25 };
  const r = doorsOnPanels(T, [ent], look);
  // at 24 cm the 2 cells leave 1.25 - 0.24 = 1.01 m between the faces: the 1.00 m entrance (H149) now fits without narrowing
  assert.ok(near(r.doors[0].width, 1.0), String(r.doors[0].width));
  assert.ok(near(mid(r.doors[0])[0], 1.875));
  // at 30 cm panels the opening leaves 1.25 - 0.30 = 0.95 m between the faces: the entrance narrows to it, still centred
  const r30 = doorsOnPanels(T, [ent], lookOf([0.3, 0.12, 0.05]));
  assert.ok(near(r30.doors[0].width, 0.95), String(r30.doors[0].width));
  assert.ok(near(mid(r30.doors[0])[0], 1.875));
  assert.ok(near(doorsOnPanels(T, [ent], L15).doors[0].width, 1.0), "at 15 cm it keeps its 1.00 m");
});

test("the door to the loggia is cut through the panel, the insulation and the cladding", () => {
  const s = floorShapes(floor1(), L15).shapes;
  const gapLayers: Rect = [0.175, -8.125 - 0.245, 1.075, -8.125 - 0.075];
  const gapPanel: Rect = [0.175, -8.125 - 0.075, 1.075, -8.125 + 0.075];
  assert.ok(near(covered(gapLayers, [...s.ins, ...s.clad]), 0));
  assert.ok(near(covered(gapPanel, s.panels), 0));
  // beside the gap the layers go on
  assert.ok(covered([-0.5, -8.125 - 0.245, 0.175, -8.125 - 0.075], [...s.ins, ...s.clad]) > 0.675 * 0.17 - 1e-9);
});

// --------------------------------------------------------------------------------------- the canvas and the editor --

test("the canvas leaves out an apartment the editor draws; the editor's own walls and the canvas's together are the floor's", () => {
  for (const apt of ["F1-04", "F1-05"]) {
    const whole = floorShapes(floor1(), L15).shapes;
    const rest = floorShapes(floor1([apt]), L15).shapes;
    const own = ownShapes(floor1([apt]), fx.plans[apt], L15).shapes;
    assert.ok(rest.panels.length < whole.panels.length);
    assert.ok(near(overlap(rest.panels, own.panels), 0), "no wall drawn twice");
    assert.ok(near(mpArea(polygonClipping.xor(unionOf(whole.panels), unionOf([...rest.panels, ...own.panels]))), 0), `${apt}: the floor's walls`);
    // the facade's layers: the canvas's and, inside its own cells (a loggia), the apartment's, together the floor's
    for (const k of ["ins", "clad"] as const) {
      assert.ok(near(overlap(rest[k], own[k]), 0));
      assert.ok(near(mpArea(polygonClipping.xor(unionOf(whole[k]), unionOf([...rest[k], ...own[k]]))), 0), `${apt}: the floor's ${k}`);
    }
    // the joints of the floor: each on the canvas or on the apartment's own walls
    const key = (s: { a: XY; b: XY }) => `${s.a.map((v) => v.toFixed(4))}|${s.b.map((v) => v.toFixed(4))}`;
    assert.deepEqual([...rest.joints, ...own.joints].map(key).sort(), whole.joints.map(key).sort());
  }
  // F1-04's loggia: the editor draws the insulation inside it, on the loggia's side of the walls
  const own = ownShapes(floor1(["F1-04"]), fx.plans["F1-04"], L15).shapes;
  assert.ok(own.ins.length > 0 && own.ins.every((r) => r[1] >= -10 - 1e-9 && r[3] <= -8.125 + 1e-9));
});

test("the panel's thickness is the tools' number in the drawing (H127), 0.15 m while it is absent or bad; the layers are settings, the joints' zoom is gone (AP51)", () => {
  const d = fx.plans["F1-04"];
  assert.equal(panelOf([d]), PANEL_M);
  assert.equal(PANEL_M, 0.15);
  assert.equal(panelOf([null, { ...d, panel_m: 0.18 } as Placed]), 0.18);
  assert.equal(panelOf([{ ...d, panel_m: "0.2" } as unknown as Placed, { ...d, panel_m: -1 } as unknown as Placed]), 0.15);
  assert.deepEqual(WALLS_LOOK, { insulation: 0.12, cladding: 0.05 });
  assert.ok(!("joints" in DEFAULT_SETTINGS.walls), "no setting for the joints' zoom");
  // a thicker panel from the drawing thickens the walls drawn
  const a = floorShapes(floor1(), L15).shapes.panels.reduce((t, r) => t + area(r), 0);
  const b = floorShapes(floor1(), { ...L15, panel: 0.18 }).shapes.panels.reduce((t, r) => t + area(r), 0);
  assert.ok(b > a * 1.15);
});

test("one solid path per floor: the outline of the union of the panels and the layers, no edge between two pieces, no number lost; the railings as lines", () => {
  const s: FloorShapes = floorShapes(floor1(), L15).shapes;
  const d = solidPath(s, 12);
  assert.ok(!/NaN|undefined|Infinity/.test(d));
  assert.equal(d, loopsPath(s.solid, 12));
  assert.equal((d.match(/Z/g) ?? []).length, s.solid.length, "one closed loop per outline or hole");
  // the loops are the boundary of the union (polygon-clipping, independent of outlineOf): the same signed area and
  // perimeter, every edge on the union's boundary, so no edge runs between two pieces inside the solid
  const U = unionOf([...s.panels, ...s.ins, ...s.clad]);
  const rings = U.flatMap((x) => x);
  const perim = (rs: readonly (readonly XY[])[]) => rs.reduce((t, r) => t + r.reduce((u, q, i) => u + Math.hypot(r[(i + 1) % r.length][0] - q[0], r[(i + 1) % r.length][1] - q[1]), 0), 0);
  assert.ok(near(s.solid.reduce((t, l) => t + shoelace(l as Ring), 0), mpArea(U), 1e-7), "the loops enclose the union's area");
  assert.ok(near(perim(s.solid), perim(rings), 1e-7), "the loops are as long as the union's boundary");
  const ring = loopEdges(rings);
  for (const e of loopEdges(s.solid)) assert.ok(ring.some((r) => onEdge(along(e, 0.5), r)), `the edge ${e.a} to ${e.b} lies on the union's boundary`);
  assert.equal(rectsPath([[0, 0, 1, 2]], 1), "M0 1H1V3H0Z");
  assert.equal(linesPath([{ a: [0, 0], b: [0, 0.15] }], 2), "M0 2L0 2.15");
  assert.ok(s.joints.length > 0 && s.rails.length === 1);
});

test("the rooms' level is pure ink: one filled shape edged in the same ink, no joint, no tick, no line of the paper's colour inside the walls (AP51); no wall is glazed by itself (AP62), only a window lays the paper", () => {
  const css = readFileSync(path.join(here, "..", "src", "styles", "studio.css"), "utf8");
  const rule = (sel: string) => css.match(new RegExp(`\\${sel} \\{([^}]*)\\}`))?.[1] ?? "";
  assert.match(rule(".dz-walls"), /fill: var\(--st-ink\)/);
  assert.match(rule(".dz-walls"), /stroke: var\(--st-ink\)/, "edged in the ink, so two shapes meeting leave no light seam");
  assert.doesNotMatch(css, /\.dz-joint/, "no joint hairline style left");
  for (const [tag, s] of [["floor 1", floorShapes(floor1(), L15).shapes], ["floor 1 without F1-04", floorShapes(floor1(["F1-04"]), L15).shapes], ["F1-04's own walls", ownShapes(floor1(["F1-04"]), fx.plans["F1-04"], L15).shapes]] as const) {
    for (const px of [16, 24, 31, 39]) {
      const u = (q: number) => (q * G) / px;
      const all = renderToString(createElement("svg", null, createElement(WallsSvg, { s, dy: 0, u, detail: 1 })) as Parameters<typeof renderToString>[0]);
      // no window on these floors: no opening at all, the walls between the rooms and the loggias plain (AP62)
      assert.equal(s.openings.length, 0, `${tag}: no automatic windows`);
      assert.doesNotMatch(all, /dz-openings|dz-win-/);
      const out = all;
      const classes = [...out.matchAll(/class="([^"]+)"/g)].map((m) => m[1]).sort();
      assert.deepEqual(classes, ["dz-rail", "dz-walls", "dz-walls-g "].filter((c) => c !== "dz-rail" || s.rails.length > 0).sort(), `${tag} at ${px} px: only the solid and the railing`);
      assert.equal((out.match(/<path /g) ?? []).length, s.rails.length ? 2 : 1);
      assert.match(out, new RegExp(`class="dz-walls" stroke-width="${u(0.5)}"`));
      assert.doesNotMatch(out, /paper|#fff|white|dz-joint|dz-tick|dz-seam/);
    }
  }
});

test("a plan inside a canvas (the editor) draws its own panels as one solid shape without joints, its doors on the faces; elsewhere thin walls as before", () => {
  const d = fx.plans["F1-04"];
  const ctx: WallsCtx = { floors: [{ dy: 0, input: floor1(["F1-04"]) }], look: L15, widths: DOOR_DRAWN_M };
  const html = (el: ReactNode, c: WallsCtx | null = ctx) => renderToString(createElement(WallsContext.Provider, { value: c }, createElement("svg", null, el)) as Parameters<typeof renderToString>[0]);
  const close = (px: number) => px * 0.02;   // a cell of 31 px
  const mid = (px: number) => px * 0.035;    // a cell of 18 px: rooms, no joints
  const body = html(createElement(PlanBody, { d, dy: 0, u: close, detail: 1 }));
  assert.equal((body.match(/class="dz-walls"/g) ?? []).length, 1, "one solid path");
  assert.doesNotMatch(body, /class="dz-joint"/, "no joints at the rooms' level, close up either");
  assert.match(body, /class="dz-rail"/, "the loggia's railing");
  assert.doesNotMatch(body, /class="dz-wall"/, "no thin walls");
  assert.doesNotMatch(html(createElement(PlanBody, { d, dy: 0, u: mid, detail: 1 })), /class="dz-joint"/, "no joints");
  const thin = html(createElement(PlanBody, { d, dy: 0, u: close, detail: 1 }), null);
  assert.match(thin, /class="dz-wall"/);
  assert.doesNotMatch(thin, /class="dz-walls"/, "no floor handed down: thin walls (the design sheet's pictures)");
  assert.doesNotMatch(html(createElement(PlanBody, { d, dy: 0, u: close, detail: 1, walls: "none" })), /dz-wall/, "the canvas draws the floor's walls itself");
  assert.doesNotMatch(html(createElement(PlanBody, { d, dy: 12, u: close, detail: 1 })), /dz-walls/, "another floor's place: none handed down there");
  // the doors: on the panels no line of the paper's colour across the gap, the leaf from the face
  const doors = html(createElement(PlanDoors, { d, dy: 0, u: close, detail: 1 }));
  assert.doesNotMatch(doors, /class="dz-gap"/);
  // the bedroom's door (x 0.625 to 1.875 on its bottom wall, the bedroom's corner at 1.875): hinged at that end by the
  // automatic rule (AP60), 0.175 m in (0.90 m centred on 1.25 m), on the face 7.5 cm off its grid line
  assert.match(doors, /class="dz-leaf" x1="1.7" y1="-0.55"/, "the bedroom's door hinged on the face 7.5 cm off its grid line");
  assert.match(html(createElement(PlanDoors, { d, dy: 0, u: close, detail: 1 }), null), /class="dz-gap"/);
  // the labels inside the clear rooms: never within half a panel of a wall
  const labels = html(createElement(PlanLabels, { d, dy: 0, u: close }));
  assert.match(labels, /Bedroom/);
});

// ----------------------------------------------------------------------------------- the furniture level (W2) --

/** The door gaps of floor 1 as drawn: the three designs' doors, and (`entrances`) the entrance cut at each apartment
 *  without a design, as `floorShapes` cuts them. */
function floorCuts(F: WallGrid, entrances: boolean) {
  const cuts: ReturnType<typeof doorsOnPanels>["cuts"] = [];
  for (const u of fx.units) {
    const plan = fx.plans[u.apt];
    if (plan) cuts.push(...doorsOnPanels(F, doorsToDraw(planDoors(plan)), L15).cuts);
    else if (entrances && u.entrance) {
      const w = Math.hypot(u.entrance.b[0] - u.entrance.a[0], u.entrance.b[1] - u.entrance.a[1]) || 1;
      const n: XY = [-(u.entrance.b[1] - u.entrance.a[1]) / w, (u.entrance.b[0] - u.entrance.a[0]) / w];
      const door: DoorMark = { entrance: true, room: "", from: "", a: u.entrance.a, b: u.entrance.b, inward: n, toward: n, leaf: u.entrance.a, sweep: 0, width: w };
      cuts.push(...doorsOnPanels(F, [door], L15).cuts);
    }
  }
  return cuts;
}
const inGapOf = (cuts: ReturnType<typeof floorCuts>, m: { ax: string; at: number; v: number }, tol = 0.02) => cuts.some((c) => c.ax === m.ax && near(c.at, m.at, 1e-6) && m.v > c.g0 - tol && m.v < c.g1 + tol);
/** A tick (a short segment across one face of a panel): its place along the panel's axis, the axis's coordinate and the
 *  face it marks (-1 low, 1 high). */
const tickOf = (b: { a: XY; b: XY }) => {
  const alongY = near(b.a[0], b.b[0]);   // a tick across a horizontal panel runs along y
  const mid = alongY ? (b.a[1] + b.b[1]) / 2 : (b.a[0] + b.b[0]) / 2;
  return { ax: alongY ? "h" : "v", v: alongY ? b.a[0] : b.a[1], mid, len: alongY ? Math.abs(b.b[1] - b.a[1]) : Math.abs(b.b[0] - b.a[0]) };
};

test("the grid ticks on floor 1 (R133 rule 8): 355 grid points inside the load-bearing panels, 659 free faces, 494 on the room side, 473 drawn with the three designs' doors (H134), 461 with the entrances cut as well", () => {
  const F = gridOf(floor1());
  const T = F.ticks();
  assert.equal(T.length, 355, "grid points inside the load-bearing panels (H133: 355)");
  assert.equal(T.reduce((t, x) => t + x.free.length, 0), 659, "on every free face (H133: 659)");
  assert.equal(T.reduce((t, x) => t + x.room.length, 0), 494, "on the room side, the facade's insulated face left out (H134: 494)");
  // H134's boards cut the doors of the three designs only: with no entrance cut, the same 473 (21 in the doors' gaps)
  const bare: FloorInput = { ...floor1(), units: floor1().units.map((u) => (u.plan ? u : { ...u, entrance: null })) };
  assert.equal(floorShapes(bare, L15).shapes.ticks.length, 473);
  assert.equal(T.filter((t) => inGapOf(floorCuts(F, false), t)).reduce((n, t) => n + t.room.length, 0), 21, "21 ticks in the gaps of the 11 doors of the three designs");
  // as the canvas draws the floor, the entrances of F1-01, F1-02, F1-03 and F1-07 are cut as well (H128): 12 more ticks
  // lie in those 4 gaps, so 461 are drawn
  const full = floorShapes(floor1(), L15).shapes;
  assert.equal(full.ticks.length, 461);
  assert.equal(T.filter((t) => inGapOf(floorCuts(F, true), t)).reduce((n, t) => n + t.room.length, 0), 494 - 461);
  // no tick where a panel ends or is split, none on a light wall (floor 1 has none), a panel of n cells has at most n + 1
  for (const p of F.panels()) assert.ok(T.filter((t) => t.ax === p.ax && t.line === p.line && t.q >= p.lo && t.q <= p.hi).length <= p.hi - p.lo + 1);
  for (const p of F.panels().filter((q) => q.el === "j")) assert.ok(!T.some((t) => t.ax === p.ax && t.line === p.line && t.q === p.lo), "no tick at a split");
});

test("the grid ticks: on the grid, across one room-side face, none on the facade's insulated face, none in a door's gap, none where a wall meets that face", () => {
  const F = gridOf(floor1());
  const s = floorShapes(floor1(), L15).shapes;
  const cuts = floorCuts(F, true);
  const h = 0.075;
  const sides = F.sides();
  for (const t of s.ticks) {
    const { ax, v, mid, len } = tickOf(t);
    assert.ok(near(len, Math.min(TICK_M, 0.6 * h) + TICK_M), `the tick's length at ${t.a}`);
    const q = (v - (ax === "h" ? F.x0 : F.y0)) / G;
    assert.ok(near(q, Math.round(q), 1e-9), `${v} on the 0.625 m grid`);
    // the panel's axis and the face: the tick crosses the face at at +- h
    const line = Math.round((mid - (ax === "h" ? F.y0 : F.x0)) / G);
    const at = ax === "h" ? F.ny(line) : F.nx(line);
    const face = mid > at ? 1 : -1;
    const lo = Math.min(ax === "h" ? t.a[1] : t.a[0], ax === "h" ? t.b[1] : t.b[0]);
    const hi = Math.max(ax === "h" ? t.a[1] : t.a[0], ax === "h" ? t.b[1] : t.b[0]);
    assert.ok(lo < at + face * h && at + face * h < hi, `the tick at ${t.a} crosses the face`);
    assert.ok(face > 0 ? lo > at - 1e-9 : hi < at + 1e-9, `the tick at ${t.a} stays on its side of the axis`);
    const Q = Math.round(q);
    // no wall on the other axis meets that face at that grid point
    const A = ax === "h" ? F.arms(Q, line) : F.arms(line, Q);
    const meet = Object.keys(A).filter((d) => (ax === "h" ? (face > 0 ? d === "N" : d === "S") : face > 0 ? d === "E" : d === "W"));
    assert.deepEqual(meet, [], `a wall meets the face of the tick at ${t.a}`);
    // not the facade's insulated face
    for (const pos of [Q - 1, Q]) {
      const x = sides.get(sideKey(ax as "h" | "v", line, pos));
      if (x && x.k === "f") assert.notEqual(x.c, face, `a tick on the insulated face at ${t.a}`);
    }
    assert.ok(!inGapOf(cuts, { ax, at, v }), `a tick in a door's gap at ${t.a}`);
    // on a load-bearing panel piece
    const onPiece = s.bearing.some((r) => (ax === "h" ? near(r[1], at - h) && v >= r[0] - 1e-6 && v <= r[2] + 1e-6 : near(r[0], at - h) && v >= r[1] - 1e-6 && v <= r[3] + 1e-6));
    assert.ok(onPiece, `${t.a} not on a load-bearing panel`);
  }
  // no tick is a joint, none lies on a seam
  assert.ok(s.ticks.every((t) => !s.seams.some((j) => near(j.a[0], t.a[0]) && near(j.a[1], t.a[1]))));
});

// ------------------------------------------------------------------- the joints at the furniture level (H130) --

/** The straight edges of closed loops. */
const loopEdges = (loops: readonly (readonly XY[])[]): { a: XY; b: XY }[] => loops.flatMap((l) => l.map((p, i) => ({ a: p, b: l[(i + 1) % l.length] })));
/** Whether a point lies on an axis-aligned edge (within a nanometre). */
const onEdge = (p: XY, e: { a: XY; b: XY }) =>
  near(e.a[0], e.b[0]) ? near(p[0], e.a[0]) && p[1] >= Math.min(e.a[1], e.b[1]) - 1e-9 && p[1] <= Math.max(e.a[1], e.b[1]) + 1e-9
    : near(p[1], e.a[1]) && p[0] >= Math.min(e.a[0], e.b[0]) - 1e-9 && p[0] <= Math.max(e.a[0], e.b[0]) + 1e-9;
/** The point `t` (0 to 1) along a segment. */
const along = (s: { a: XY; b: XY }, t: number): XY => [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t];
const inside = (p: XY, rs: readonly Rect[]) => rs.some((r) => p[0] > r[0] + 1e-7 && p[0] < r[2] - 1e-7 && p[1] > r[1] + 1e-7 && p[1] < r[3] - 1e-7);
/** Whether a load-bearing panel lies on both sides of a point of a joint (the joint is a straight segment). A point on
 *  the edge between two panels across the joint (a split meeting a butting wall's joint, R133) counts as inside their
 *  union when the panels lie on both sides of it along the joint. */
const bothSides = (s: { a: XY; b: XY }, t: number, rs: readonly Rect[]) => {
  const p = along(s, t);
  const vertical = near(s.a[0], s.b[0]);
  const n: XY = vertical ? [1e-4, 0] : [0, 1e-4];
  const tg: XY = vertical ? [0, 1e-6] : [1e-6, 0];
  const inU = (q: XY) => inside(q, rs) || (inside([q[0] - tg[0], q[1] - tg[1]], rs) && inside([q[0] + tg[0], q[1] + tg[1]], rs));
  return inU([p[0] - n[0], p[1] - n[1]]) && inU([p[0] + n[0], p[1] + n[1]]);
};
const TS = Array.from({ length: 19 }, (_, k) => (k + 1) / 20);

/**
 * The checks of H130 on one floor, independent of `outlineOf`: the faces are the union's boundary by polygon-clipping (the
 * loops' signed area is the union's area, their perimeter the union's, every edge on the union's boundary), no dark edge
 * lies on a seam, the seams are the joints with a load-bearing panel on both sides (each whole), and a joint with one
 * side open (a light wall, the cladding, a gap) is no seam.
 */
function checkJoints(s: FloorShapes, tag: string) {
  const U = unionOf(s.bearing);
  const rings = U.flatMap((p) => p);
  const perim = (rs: readonly (readonly XY[])[]) => rs.reduce((t, r) => t + r.reduce((u, p, i) => u + Math.hypot(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1]), 0), 0);
  assert.ok(near(s.faces.reduce((t, l) => t + shoelace(l as Ring), 0), mpArea(U), 1e-7), `${tag}: the loops enclose the union's area`);
  assert.ok(near(perim(s.faces), perim(rings), 1e-7), `${tag}: the loops are as long as the union's boundary`);
  const dark = loopEdges(s.faces);
  const ring = loopEdges(rings);
  for (const e of dark) assert.ok(ring.some((r) => onEdge(along(e, 0.5), r)), `${tag}: the dark edge ${e.a} to ${e.b} lies on the union's boundary`);
  for (const l of s.faces) assert.ok(l.length >= 4, `${tag}: a loop of ${l.length} corners`);
  // the joints of the load-bearing panels
  const joint = (j: { a: XY; b: XY }) => TS.map((t) => bothSides(j, t, s.bearing));
  for (const q of s.seams) {
    assert.ok(s.joints.some((j) => onEdge(q.a, j) && onEdge(q.b, j)), `${tag}: the seam ${q.a} to ${q.b} lies on a joint`);
    for (const t of TS) {
      assert.ok(bothSides(q, t, s.bearing), `${tag}: a load-bearing panel on both sides of the seam at ${along(q, t)}`);
      assert.ok(!dark.some((e) => onEdge(along(q, t), e)), `${tag}: a dark edge on the seam at ${along(q, t)}`);
    }
  }
  const shared = s.joints.filter((j) => joint(j).every(Boolean));
  const open = s.joints.filter((j) => joint(j).every((x) => !x));
  const seamOf = (j: { a: XY; b: XY }) => s.seams.filter((q) => onEdge(q.a, j) && onEdge(q.b, j));
  const same = (q: { a: XY; b: XY }, j: { a: XY; b: XY }) =>
    (near(q.a[0], j.a[0]) && near(q.a[1], j.a[1]) && near(q.b[0], j.b[0]) && near(q.b[1], j.b[1])) || (near(q.a[0], j.b[0]) && near(q.a[1], j.b[1]) && near(q.b[0], j.a[0]) && near(q.b[1], j.a[1]));
  for (const j of shared) assert.ok(seamOf(j).some((q) => same(q, j)), `${tag}: the joint ${j.a} to ${j.b} has its dashed line`);
  for (const j of open) assert.equal(seamOf(j).length, 0, `${tag}: no seam on the joint ${j.a} to ${j.b} against a light wall, the cladding or a gap`);
  return { shared: shared.length, open: open.length, partial: s.joints.length - shared.length - open.length };
}

test("the load-bearing panels' dark outline runs along the faces and free ends only: on floor 1 none on a joint, every joint a dashed line (54: H131's 51 and the 3 splits of R133)", () => {
  const s = floorShapes(floor1(), L15).shapes;
  const r = checkJoints(s, "floor 1");
  assert.equal(s.joints.length, 55, "55 joints: the 51 where a panel butts, the 3 splits (H134) and the 5 cm stub the 1.00 m entrance of F1-04 leaves beside the wall it meets (H149), each once");
  assert.equal(s.seams.length, 55, "every one of them a joint of two load-bearing panels: 55 dashed lines");
  assert.deepEqual(r, { shared: 55, open: 0, partial: 0 });
  // the splits on the gables and the party wall at y = -3.125: one dashed line each, across the whole panel
  for (const x of [-20, -1.875, 20]) assert.equal(s.seams.filter((q) => near(q.a[1], -3.125) && near(q.b[1], -3.125) && near((q.a[0] + q.b[0]) / 2, x)).length, 1, `the split on x = ${x}`);
  // the 51 pieces are one shape: the corners of its loops, not 4 per piece
  assert.ok(s.faces.length >= 1 && s.faces.reduce((t, l) => t + l.length, 0) < 4 * s.bearing.length, `${s.faces.length} loops`);
  // an apartment apart (its walls drawn by the editor): the rest of the floor holds the same
  checkJoints(floorShapes(floor1(["F1-05"]), L15).shapes, "floor 1 without F1-05");
  checkJoints(ownShapes(floor1(["F1-05"]), fx.plans["F1-05"], L15).shapes, "F1-05's own walls");
});

test("the dark outline and the light joints hold on the 15 catalogue floors at the four sets of thicknesses; a joint against a light wall, the cladding or a gap stays dark", () => {
  let seams = 0;
  let open = 0;
  for (const [name, mk] of CATALOGUE)
    for (const set of SETS) {
      const s = shapesOf(mk(), lookOf(set));
      const r = checkJoints(s, `${name} ${set}`);
      seams += s.seams.length;
      open += r.open;
      assert.equal(s.seams.length, s.joints.filter((j) => TS.every((t) => bothSides(j, t, s.bearing))).length, `${name} ${set}: one dashed line per shared joint`);
    }
  assert.ok(seams > 100, `${seams} seams in all`);
  assert.ok(open > 0, "some joints lie against a light wall or the cladding and are no seam");
  // a light wall butting against the load-bearing panels: its end is a joint at the room level but no seam, it keeps its outline
  const rows = [...rep("aaaabbbbbb", 4), ...rep("aaaacccccc", 4)];
  const stem = range(4, 10).map((i) => sideKey("h", 4, i));
  const sl = shapesOf(mini(rows, { light: stem }), L15);
  const sb = shapesOf(mini(rows), L15);
  assert.equal(sl.joints.length, sb.joints.length, "light: the same joints at the room level");
  assert.equal(sl.seams.length, sb.seams.length - 2, "light: the stem's two ends, against the wall and against the facade, are no seams");
  assert.equal(sl.light.length, 1);
});

test("outlineOf: the union's outline of rectangles, the joints with a rectangle on both sides", () => {
  // two squares sharing an edge: one rectangle outline, the shared edge a seam; the corners between are dropped
  const two = outlineOf([[0, 0, 1, 1], [1, 0, 2, 1]], [{ a: [1, 0], b: [1, 1] }, { a: [2, 0], b: [2, 1] }]);
  assert.deepEqual(two.faces, [[[0, 0], [2, 0], [2, 1], [0, 1]]]);
  assert.deepEqual(two.seams, [{ a: [1, 0], b: [1, 1] }]);
  // a T: a stem on a bar, its foot the joint
  const T = outlineOf([[0, 0, 3, 1], [1, 1, 2, 3]], [{ a: [1, 1], b: [2, 1] }]);
  assert.equal(T.faces.length, 1);
  assert.equal(T.faces[0].length, 8);
  assert.deepEqual(T.seams, [{ a: [1, 1], b: [2, 1] }]);
  assert.ok(!loopEdges(T.faces).some((e) => onEdge([1.5, 1], e)), "no dark edge across the stem's foot");
  // a ring of four rectangles: the outer outline counter-clockwise, the hole clockwise
  const ringR = outlineOf([[0, 0, 3, 1], [0, 2, 3, 3], [0, 1, 1, 2], [2, 1, 3, 2]]);
  assert.equal(ringR.faces.length, 2);
  assert.deepEqual(ringR.faces.map((l) => Math.sign(shoelace(l as Ring))).sort(), [-1, 1]);
  // a joint with a rectangle on both sides along part of its length: only that run
  const part = outlineOf([[0, 0, 1, 1], [1, 0, 2, 2]], [{ a: [1, 0], b: [1, 2] }]);
  assert.deepEqual(part.seams, [{ a: [1, 0], b: [1, 1] }], "the left rectangle reaches only the lower half of the line");
  // nothing, a degenerate rectangle, squares touching at a corner stay apart, the path of a loop
  assert.deepEqual(outlineOf([]), { faces: [], seams: [] });
  assert.deepEqual(outlineOf([[0, 0, 0, 1]]), { faces: [], seams: [] });
  assert.equal(outlineOf([[0, 0, 1, 1], [1, 1, 2, 2]]).faces.length, 2);
  assert.equal(loopsPath([[[0, 0], [2, 0], [2, 1]]], 5), "M0 5L2 5L2 6Z");
});

test("the ticks and the joints of an apartment's own walls and of the canvas without it make the floor's (the editor)", () => {
  const key = (s: { a: XY; b: XY }) => `${s.a.map((v) => v.toFixed(4))}|${s.b.map((v) => v.toFixed(4))}`;
  for (const apt of ["F1-04", "F1-05", "F1-06"]) {
    const whole = floorShapes(floor1(), L15).shapes;
    const rest = floorShapes(floor1([apt]), L15).shapes;
    const own = ownShapes(floor1([apt]), fx.plans[apt], L15).shapes;
    assert.ok(own.ticks.length > 0 && rest.ticks.length < whole.ticks.length);
    assert.deepEqual([...rest.ticks, ...own.ticks].map(key).sort(), whole.ticks.map(key).sort(), `${apt}: the floor's ticks`);
    // the load-bearing panels: a panel along the apartment's edge is drawn in two pieces, the same area as one
    assert.ok(near(overlap(rest.bearing, own.bearing), 0));
    assert.ok(near(mpArea(polygonClipping.xor(unionOf(whole.bearing), unionOf([...rest.bearing, ...own.bearing]))), 0), `${apt}: the load-bearing panels`);
    assert.ok(near(overlap(rest.railBands, own.railBands), 0));
  }
});

test("load-bearing and light panels partition the panels; floor 1 has none light (the list comes in W3)", () => {
  const s = floorShapes(floor1(), L15).shapes;
  assert.equal(s.light.length, 0);
  assert.equal(s.bearing.length, s.panels.length);
  assert.equal(s.bearing.length, 55, "40 panels, cut at the doors' gaps, and the 5 cm stub beside F1-04's entrance (H149)");
});

test("a light wall butts against the load-bearing panels, shows no grid ticks; the same wall load-bearing has them", () => {
  // the T tile: a wall along x = 2.5 (a | b and c), the stem along y = 2.5 (b | c) from x = 2.5 to the east facade at 6.25
  const rows = [...rep("aaaabbbbbb", 4), ...rep("aaaacccccc", 4)];
  const stem = range(4, 10).map((i) => sideKey("h", 4, i));
  const bear = mini(rows);
  const lite = mini(rows, { light: stem });
  const h = 0.075;
  const sb = shapesOf(bear, L15);
  const sl = shapesOf(lite, L15);
  assert.equal(sl.light.length, 1);
  // the light panel: from the through panel's face (x = 2.5 + h) to the facade's face (x = 6.25 - h), 15 cm thick on y = 2.5
  assert.deepEqual(sl.light[0].map((v) => Math.round(v * 1e6) / 1e6), [2.5 + h, 2.5 - h, 6.25 - h, 2.5 + h]);
  // it touches the load-bearing panels (the wall on x = 2.5 and the facade on x = 6.25) along their faces, overlapping none
  assert.ok(near(overlap(sl.light, sl.bearing), 0));
  const touches = (a: Rect, b: Rect) => (near(a[0], b[2]) || near(a[2], b[0])) && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.1;
  assert.equal(sl.bearing.filter((r) => touches(sl.light[0], r)).length, 2, "the vertical panel at its west end, the facade at its east end");
  // the same walls either way, only the hatch differs
  assert.equal(sl.panels.length, sb.panels.length);
  assert.equal(sl.bearing.length, sb.bearing.length - 1);
  // 5 grid points along the stem when load-bearing (x = 3.125 to 5.625), a tick on each of its two room faces; none when
  // light; the rest of the floor alike
  const onStem = (b: { a: XY; b: XY }) => near(b.a[0], b.b[0]) && b.a[0] > 2.6 && b.a[0] < 6.2 && Math.abs((b.a[1] + b.b[1]) / 2 - 2.5) < 0.2;
  assert.equal(sb.ticks.filter(onStem).length, 10);
  assert.equal(sl.ticks.filter(onStem).length, 0);
  assert.equal(sl.ticks.length, sb.ticks.length - 10);
  // the light panel butts at both ends as the load-bearing one did: the joints are the same
  assert.equal(sl.joints.length, sb.joints.length);
});

test("light and load-bearing walls in line end flush at the grid point (the catalogue's non-load-bearing tile); no tick on a light panel", () => {
  const F = CATALOGUE.find(([t]) => t === "Non-load-bearing walls")![1]();
  const s = shapesOf(F, L15);
  assert.equal(s.light.length, 2);
  assert.ok(near(overlap(s.light, s.bearing), 0), "light and load-bearing panels never overlap");
  assert.ok(near(overlap(s.panels), 0));
  assert.ok(s.ticks.length > 0);
  for (const b of s.ticks) assert.ok(!s.light.some((r) => covered([Math.min(b.a[0], b.b[0]) - 0.001, Math.min(b.a[1], b.b[1]) - 0.001, Math.max(b.a[0], b.b[0]) + 0.001, Math.max(b.a[1], b.b[1]) + 0.001], [r]) > 1e-9), `a tick on a light panel at ${b.a}`);
});

test("the layers around F1-04's loggia at the furniture level: insulation then cladding on the cold side of each wall, the railing a band in the outer plane", () => {
  const s = floorShapes(floor1(), L15).shapes;
  const h = 0.075;
  // the loggia: x from -1.875 to 3.125, y from -10 to -8.125; its side walls on x = -1.875 and 3.125 (cold side inside),
  // the back wall y = -8.125 (cold side toward y = -10); measured between y -9.8 and -8.4, clear of the corners
  const y0 = -9.8;
  const y1 = -8.4;
  const H = y1 - y0;
  assert.ok(near(covered([-1.875 + h, y0, -1.875 + h + 0.12, y1], s.ins), 0.12 * H), "insulation inside the west side wall");
  assert.ok(near(covered([-1.875 + h + 0.12, y0, -1.875 + h + 0.17, y1], s.clad), 0.05 * H), "cladding inside it");
  assert.ok(near(covered([3.125 - h - 0.12, y0, 3.125 - h, y1], s.ins), 0.12 * H), "insulation inside the east side wall");
  assert.ok(near(covered([3.125 - h - 0.17, y0, 3.125 - h - 0.12, y1], s.clad), 0.05 * H), "cladding inside it");
  // the back wall, clear of the door's gap (x 0.175 to 1.075) and the corners: cold side toward y = -10
  const x0 = 1.2;
  const x1 = 2.8;
  assert.ok(near(covered([x0, -8.125 - h - 0.12, x1, -8.125 - h], s.ins), 0.12 * (x1 - x0)));
  assert.ok(near(covered([x0, -8.125 - h - 0.17, x1, -8.125 - h - 0.12], s.clad), 0.05 * (x1 - x0)));
  // none on the warm side of the back wall (the living room), none on a panel
  assert.ok(near(covered([x0, -8.125 + h, x1, -8.125 + 0.3], [...s.ins, ...s.clad]), 0));
  assert.ok(near(overlap(s.ins, s.panels) + overlap(s.clad, s.panels), 0));
  // the layers end at the facade's outer plane y = -10.245 and nowhere outside it within the loggia's width
  const loggia: Rect = [-1.875, -11, 3.125, -8.125];
  for (const r of [...s.ins, ...s.clad]) if (meet(r, loggia) > 0) assert.ok(r[1] >= -10.245 - 1e-9, `${r} reaches past the outer plane`);
  // the railing: one thin band in the outer plane between the claddings of the side walls
  assert.equal(s.railBands.length, 1);
  const want = [-1.875 + 0.245, -10.245 - 0.03, 3.125 - 0.245, -10.245 + 0.03];
  assert.ok(s.railBands[0].every((v, i) => near(v, want[i])), JSON.stringify(s.railBands[0]));
});

test("the structure is drawn from detail 2 only, with the line weights of a plan (AP57): the cut outlined heaviest, the layers and joints thin and solid, the hatch and the wave lightest; the rooms' level stays the solid shape", () => {
  const s = floorShapes(floor1(), L15).shapes;
  const html = (detail: 1 | 2) => renderToString(createElement("svg", null, createElement(WallsSvg, { s, dy: 12, u: (px: number) => px / 64, detail })) as Parameters<typeof renderToString>[0]);
  const furn = html(2);
  assert.ok(!/NaN|undefined|Infinity/.test(furn));
  assert.equal((furn.match(/class="dz-clt"/g) ?? []).length, 1);
  for (const cls of ["dz-ins", "dz-ins-wave", "dz-clad", "dz-tick", "dz-seam", "dz-cut", "dz-railband"]) assert.equal((furn.match(new RegExp(`class="${cls}"`, "g")) ?? []).length, 1, cls);
  assert.doesNotMatch(furn, /dz-mod/, "no full-depth module lines (R133)");
  assert.doesNotMatch(furn, /dz-walls"|dz-joint|dz-rail"|dz-ins-dot|dz-ins-bg|<circle/, "not the solid shape, no hairlines, no dots");
  assert.doesNotMatch(furn, /dz-lightwall/, "floor 1 has no light wall");
  const d = (cls: string) => furn.match(new RegExp(`<path d="([^"]*)" class="${cls}"`))?.[1] ?? "";
  const width = (cls: string) => Number(furn.match(new RegExp(`class="${cls}"[^>]*stroke-width="([^"]*)"`))?.[1]);
  assert.equal((d("dz-clt").match(/Z/g) ?? []).length, s.faces.length, "the load-bearing panels one shape: its loops, no panel outlined on its own");
  assert.equal(d("dz-clt"), loopsPath(s.faces, 12));
  // the cut: panels, insulation and cladding together, the outline of their union (the rooms' level's solid), heaviest
  assert.equal(d("dz-cut"), solidPath(s, 12), "the outline of the cut is the solid's");
  const w = planWeights(64);
  assert.ok(near(width("dz-cut"), w.cut / 64, 1e-12), "the cut's weight at 64 px a metre");
  for (const cls of ["dz-clt", "dz-seam", "dz-tick", "dz-ins", "dz-clad"]) assert.ok(near(width(cls), w.div / 64, 1e-12), `${cls}: the thin weight`);
  assert.ok(near(width("dz-ins-wave"), w.light / 64, 1e-12), "the wave the light weight");
  assert.ok(width("dz-cut") > 3 * width("dz-seam") && width("dz-seam") > width("dz-ins-wave"), "cut > divisions > wave");
  // the joints (H131, R133): their own path from face to face, solid now (AP57); the grid: short light ticks
  assert.equal(s.seams.length, 55);
  assert.equal(d("dz-seam"), linesPath(s.seams, 12), "the joints in their own path, from face to face");
  assert.ok(s.seams.every((b) => near(Math.abs(b.b[0] - b.a[0]) + Math.abs(b.b[1] - b.a[1]), 0.15)), "each joint the whole panel's thickness");
  assert.doesNotMatch(furn, /stroke-dasharray/, "no dashed line at the furniture level's walls");
  assert.equal((d("dz-tick").match(/M/g) ?? []).length, 461, "the ticks as drawn on floor 1");
  assert.equal(d("dz-tick"), linesPath(s.ticks, 12));
  const css = readFileSync(path.join(here, "..", "src", "styles", "studio.css"), "utf8");
  const rule = (sel: string) => css.match(new RegExp(`\\${sel} \\{([^}]*)\\}`))?.[1] ?? "";
  assert.match(rule(".dz-cut"), /stroke: var\(--st-ink\)/, "the cut in the ink");
  assert.match(rule(".dz-cut"), /fill: none/);
  for (const sel of [".dz-clt", ".dz-seam", ".dz-ins", ".dz-clad"]) assert.match(rule(sel), /stroke: #45423d/i, `${sel}: the divisions dark grey`);
  assert.match(rule(".dz-tick"), /stroke: #bfb6a6/i, "the ticks light, as the hatch");
  assert.match(rule(".dz-clt-line"), /stroke: #bfb6a6/i, "the hatch light grey");
  assert.match(rule(".dz-ins-wave"), /stroke: #a79e8f/i, "the wave light grey");
  assert.match(rule(".dz-clad"), /fill: #e9e3d9/i, "the cladding a light band");
  assert.ok(furn.indexOf('class="dz-clt"') < furn.indexOf('class="dz-tick"') && furn.indexOf('class="dz-tick"') < furn.indexOf('class="dz-seam"') && furn.indexOf('class="dz-seam"') < furn.indexOf('class="dz-cut"'), "the hatch, the ticks, the joints, then the cut over them");
  assert.ok(furn.indexOf('class="dz-ins"') < furn.indexOf('class="dz-ins-wave"') && furn.indexOf('class="dz-ins-wave"') < furn.indexOf('class="dz-clad"'), "the wave over the insulation's ground");
  // the insulation and the cladding: one outline per band (no line inside it); the wave over the runs of `structureOf`
  const st = structureOf(s);
  assert.equal(d("dz-ins"), loopsPath(st.insLoops, 12));
  assert.equal(d("dz-clad"), loopsPath(st.cladLoops, 12));
  assert.equal(d("dz-ins-wave"), wavePath(st.runs, 0, 12), "the period the insulation's thickness (7.7 px at 64 px a metre)");
  assert.equal(structureOf(s), st, "computed once per shapes");
  // the pattern: the CLT hatch only, 3 px apart at the level's start, used by the fill
  const ids = [...furn.matchAll(/<pattern id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 1);
  assert.ok(furn.includes(`url(#${ids[0]})`));
  assert.match(furn, new RegExp(`<pattern[^>]*width="${3 / 64}"[^>]*patternTransform="rotate\\(45\\)"`), "the CLT hatch 3 px apart at 45 degrees");
  // the rooms' level (detail 1) is the solid shape, without hairlines (AP51)
  const room = html(1);
  assert.match(room, /class="dz-walls"/);
  assert.doesNotMatch(room, /dz-joint|dz-clt|dz-tick|dz-seam|dz-cut|dz-ins-wave|<pattern/);
});

test("a light wall is drawn white with its own thin outline under the load-bearing hatch; the editor's plan body draws the structure at detail 2", () => {
  const rows = [...rep("aaaabbbbbb", 4), ...rep("aaaacccccc", 4)];
  const s = shapesOf(mini(rows, { light: range(4, 10).map((i) => sideKey("h", 4, i)) }), L15);
  const u = (px: number) => px / 64;
  const out = renderToString(createElement("svg", null, createElement(WallsSvg, { s, dy: 0, u, detail: 2 })) as Parameters<typeof renderToString>[0]);
  const at = (cls: string) => out.indexOf(`class="${cls}"`);
  assert.ok(at("dz-lightwall") >= 0 && at("dz-lightwall") < at("dz-clt"), "light walls first, the hatch over them");
  assert.match(out, new RegExp(`class="dz-lightwall" stroke-width="${planWeights(64).div / 64}"`), "outlined at the thin weight");
  // the plan editor and the try-out page: a plan inside a canvas at detail 2
  const d = fx.plans["F1-04"];
  const ctx: WallsCtx = { floors: [{ dy: 0, input: floor1(["F1-04"]) }], look: L15, widths: DOOR_DRAWN_M };
  const html = (detail: 1 | 2) => renderToString(createElement(WallsContext.Provider, { value: ctx }, createElement("svg", null, createElement(PlanBody, { d, dy: 0, u, detail }))) as Parameters<typeof renderToString>[0]);
  const f = html(2);
  assert.match(f, /class="dz-clt"/);
  assert.match(f, /class="dz-tick"/);
  assert.match(f, /class="dz-cut"/);
  assert.match(f, /class="dz-ins-wave"/, "F1-04's loggia: its own insulation's wave");
  assert.match(f, /class="dz-railband"/);
  assert.doesNotMatch(f, /class="dz-walls"|class="dz-joint"/);
  assert.match(html(1), /class="dz-walls"/);
});

test("the weights scale with the zoom as on the board (the cut 1.8 px at 66 px a metre, 2.6 px at 200; divisions 0.55 and 0.8; light 0.43 and 0.6) and the joints run the whole depth", () => {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  assert.deepEqual(Object.values(planWeights(66)).map(r2), [1.8, 0.55, 0.43]);
  assert.deepEqual(Object.values(planWeights(200)).map(r2), [2.6, 0.8, 0.6]);
  const s = shapesOf(mini(rep("aaaaaaaa", 4)), L15);
  const at = (px: number) => renderToString(createElement("svg", null, createElement(WallsSvg, { s, dy: 5, u: (p: number) => p / px, detail: 2 })) as Parameters<typeof renderToString>[0]);
  for (const px of [64, 128, 200]) {
    const out = at(px);
    const w = planWeights(px);
    assert.match(out, new RegExp(`class="dz-seam" stroke-width="${w.div / px}"`), `the joints at ${px} px per metre`);
    assert.match(out, new RegExp(`class="dz-tick" stroke-width="${w.div / px}"`), `the ticks at ${px} px per metre`);
    assert.match(out, new RegExp(`class="dz-cut" stroke-width="${w.cut / px}"`), `the cut at ${px} px per metre`);
    assert.match(out, new RegExp(`class="dz-ins-wave" stroke-width="${w.light / px}"`), `the wave at ${px} px per metre`);
    assert.match(out, new RegExp(`<pattern[^>]*width="${Math.max(3, 0.03 * px) / px}"`), `the hatch's spacing at ${px} px per metre`);
  }
  const one = at(64).match(/class="dz-seam"/g) ?? [];
  assert.ok(s.seams.length > 0);
  assert.equal(one.length, 1);
  assert.equal(linesPath([{ a: [1, 0], b: [1, 0.15] }], 5), "M1 5L1 5.15", "the whole depth");
});


test("the furniture level starts at a cell of 40 px (zoom.furniture_from_px 40), held within the band against flicker", () => {
  assert.equal(DEFAULT_SETTINGS.zoom.furniture, 40);
  assert.equal(ZOOM_PX.furniture, 40);
  assert.equal(detailOf(39.9), 1);
  assert.equal(detailOf(40), 2);
  // a 1100 px wide canvas shows about 17 m at this level (WALLS.md 5)
  assert.ok(Math.abs((G * 1100) / 40 - 17.2) < 0.1);
  // the band: coming from the furniture level it stays down to 8 % below, coming from the rooms' level it waits for 8 % above
  assert.equal(detailOf(37.5, 2), 2);
  assert.equal(detailOf(36.7, 2), 1);
  assert.equal(detailOf(42, 1), 1);
  assert.equal(detailOf(43.3, 1), 2);
});

test("a window drawn on the facade (WINDOWS.md 1, W1; H153; AP62, H161) cuts its panel from end to end and its layers as deep as its frame, the layers lapping 2 cm over the frame further out, clear of a wall meeting its end; in front of a loggia nothing is cut", () => {
  const h = L15.panel / 2;
  const dOut = h + L15.insulation + L15.cladding;
  const f = h + WINDOW_M.frame;
  const lap = WINDOW_M.lap;
  // floor 1: F1-04's facade at y 3.75 (its cold side +y): one window inside the bedroom, one from the wall between the
  // bedroom and the children's room, one from the party wall to F1-03; one in front of F1-04's loggia at y -10
  const windows = [
    { a: [-1.25, 3.75] as XY, b: [0.625, 3.75] as XY, id: "W1" },
    { a: [1.875, 3.75] as XY, b: [3.75, 3.75] as XY, id: "W2" },
    { a: [-1.875, 3.75] as XY, b: [-1.25, 3.75] as XY, id: "W3" },
    { a: [0, -10] as XY, b: [1.25, -10] as XY, id: "W4" },
  ];
  const none = floorShapes(floor1(), L15).shapes;
  const s = floorShapes({ ...floor1(), windows }, L15).shapes;
  assert.deepEqual(none.openings, [], "without windows no opening: the walls to the loggias are plain walls (AP62)");
  const wins = s.openings;
  assert.ok(wins.every((o) => o.kind === "window"));
  assert.deepEqual(wins.map((o) => [o.id, o.ax, o.at, +o.g0.toFixed(4), +o.g1.toFixed(4), o.c]), [
    ["W1", "h", 3.75, -1.25, 0.625, 1],
    ["W2", "h", 3.75, 1.875 + h, 3.75, 1],
    ["W3", "h", 3.75, -1.875 + h, -1.25, 1],
  ], "the window in front of the loggia is not cut (the loggia's railing is there; W2 notes it)");
  const layers = [...s.ins, ...s.clad];
  for (const o of wins) {
    assert.equal(o.inner, h);
    assert.ok(near(o.outer, dOut));
    const panelBand: Rect = [o.g0 + 1e-6, o.at - h + 1e-6, o.g1 - 1e-6, o.at + h - 1e-6];
    const frameBand: Rect = [o.g0 + 1e-6, o.at + h + 1e-6, o.g1 - 1e-6, o.at + f - 1e-6];
    const outerBand: Rect = [o.g0 + lap + 1e-6, o.at + f + 1e-6, o.g1 - lap - 1e-6, o.at + dOut - 1e-6];
    const laps: Rect[] = [[o.g0, o.at + f, o.g0 + lap, o.at + dOut], [o.g1 - lap, o.at + f, o.g1, o.at + dOut]];
    assert.ok(near(covered(panelBand, s.panels), 0, 1e-9), `${o.id}: no panel in the gap`);
    assert.ok(near(covered(frameBand, layers), 0, 1e-9), `${o.id}: the layers cut over the whole width as deep as the frame`);
    assert.ok(near(covered(outerBand, layers), 0, 1e-9), `${o.id}: further out cut short of the window's ends by the lap`);
    for (const r of laps) assert.ok(near(covered(r, layers), area(r), 1e-9), `${o.id}: the insulation and the cladding lap over the frame's edge`);
    assert.ok(covered(panelBand, none.panels) > 0.9 * area(panelBand), `${o.id}: the panel was there without the window`);
  }
  // the rest of the walls as before: the windows take only their gaps
  const removed = (a: readonly Rect[], b: readonly Rect[]) => a.reduce((t, r) => t + area(r), 0) - b.reduce((t, r) => t + area(r), 0);
  const gaps = wins.reduce((t, o) => t + (o.g1 - o.g0) * 2 * h, 0);
  assert.ok(near(removed(none.panels, s.panels), gaps, 1e-6), "the panels lose exactly the gaps");
  const layerGaps = wins.reduce((t, o) => t + (o.g1 - o.g0) * (f - h) + (o.g1 - o.g0 - 2 * lap) * (dOut - f), 0);
  assert.ok(near(removed([...none.ins, ...none.clad], layers), layerGaps, 1e-6), "the layers lose exactly the frame's zone and the opening in front of it");
  // the editor's apartment: its own walls carry its windows, the canvas's floor without it none of them
  const own = ownShapes({ ...floor1(["F1-04"]), windows }, fx.plans["F1-04"], L15).shapes;
  assert.deepEqual(own.openings.map((o) => o.id), ["W1", "W2", "W3"]);
  assert.deepEqual(floorShapes({ ...floor1(["F1-04"]), windows }, L15).shapes.openings, []);
  // drawn: the paper under the walls' outline (so the jambs' heavy line stays whole), the lines over it; at the rooms'
  // level the window and the parapet's two faces, at the furniture level the frames, the glass and what is seen below
  const groups = (html: string) => [...html.matchAll(/<g class="(dz-openings[^"]*)">(.*?)<\/g>/g)].map((m) => [m[1], [...m[2].matchAll(/class="([^"]+)"/g)].map((x) => x[1])]);
  const u = (q: number) => (q * G) / 31;
  const at1 = renderToString(createElement("svg", null, createElement(WallsSvg, { s, dy: 0, u, detail: 1 })) as Parameters<typeof renderToString>[0]);
  assert.deepEqual(groups(at1), [["dz-openings d1 paper", ["dz-win-gap"]], ["dz-openings d1 lines", ["dz-win-seen", "dz-win-line"]]]);
  assert.ok(at1.indexOf("dz-openings d1 paper") < at1.indexOf('class="dz-walls"') && at1.indexOf('class="dz-walls"') < at1.indexOf("dz-openings d1 lines"), "the paper under the solid, the lines over it");
  const at2 = renderToString(createElement("svg", null, createElement(WallsSvg, { s, dy: 0, u: (q: number) => q / 120, detail: 2 })) as Parameters<typeof renderToString>[0]);
  assert.deepEqual(groups(at2), [["dz-openings d2 paper", ["dz-win-gap"]], ["dz-openings d2 lines", ["dz-win-seen", "dz-win-frame", "dz-win-line"]]]);
  assert.ok(at2.indexOf("dz-openings d2 paper") < at2.indexOf('class="dz-cut"') && at2.indexOf('class="dz-cut"') < at2.indexOf("dz-openings d2 lines"));
  const w = planWeights(1 / (1 / 120));
  assert.match(at2, new RegExp(`class="dz-win-seen" stroke-width="${w.light / 120}"`), "seen below the cut: the lightest weight");
  assert.match(at2, new RegExp(`class="dz-win-frame" stroke-width="${w.div / 120}"`), "the frame cut: the thin weight");
  assert.match(at2, new RegExp(`class="dz-win-line" stroke-width="${w.div / 120}"`), "the glass cut: the thin weight");
  const css = readFileSync(path.join(here, "..", "src", "styles", "studio.css"), "utf8");
  assert.match(css, /\.dz-win-gap \{ fill: var\(--st-paper\)/);
  assert.match(css, /\.dz-win-frame \{ fill: var\(--st-paper\); stroke: var\(--st-ink\)/);
  assert.match(css, /\.dz-win-seen \{ fill: none; stroke: #45423d/);
  assert.doesNotMatch(css, /dz-win-glass/);
});

test("a window's parts as an architect's plan cut (AP62, H161): the frame on the panel's outer face, the glass along its middle, the parapet seen below, nothing above the head", () => {
  const h = 0.075;
  const dOut = 0.245;
  const fr = h + WINDOW_M.frame;
  const mid = (h + fr) / 2;
  const nearXY = (a: XY, b: XY) => near(a[0], b[0], 1e-9) && near(a[1], b[1], 1e-9);
  const seg = (a: XY, b: XY) => ({ a, b });
  const eqSeg = (x: { a: XY; b: XY }, y: { a: XY; b: XY }) => nearXY(x.a, y.a) && nearXY(x.b, y.b);
  // a facade at y 3.75 whose cold side is +y, a window from 1 to 2.5
  const o: Opening = { ax: "h", at: 3.75, g0: 1, g1: 2.5, c: 1, inner: h, outer: dOut, kind: "window" };
  const p = windowParts(o);
  assert.deepEqual(p.frames.map((r) => r.map((q) => q.map((v) => +v.toFixed(6)))), [
    [[1, 3.825], [1.07, 3.825], [1.07, 3.915], [1, 3.915]],
    [[2.43, 3.825], [2.5, 3.825], [2.5, 3.915], [2.43, 3.915]],
  ], "the frame at each jamb, 7 cm wide, 9 cm deep from the panel's outer face");
  assert.ok(eqSeg(p.glass, seg([1.07, 3.75 + mid], [2.43, 3.75 + mid])), "the glass along the frame's middle, between the jambs' frames");
  const inS = 3.75 - h - WINDOW_M.sillIn;
  const outS = 3.75 + dOut + WINDOW_M.sillOut;
  const want = [
    seg([1.07, 3.825], [2.43, 3.825]), seg([1.07, 3.915], [2.43, 3.915]),          // the frame's bottom member, seen
    seg([1, inS], [2.5, inS]), seg([1, 3.675], [1, inS]), seg([2.5, 3.675], [2.5, inS]),          // the inside sill board
    seg([1.02, outS], [2.48, outS]), seg([1.02, 3.995], [1.02, outS]), seg([2.48, 3.995], [2.48, outS]),   // the outside sill
  ];
  assert.equal(p.seen.length, want.length);
  for (const [i, x] of want.entries()) assert.ok(eqSeg(p.seen[i], x), `seen ${i}: ${JSON.stringify(p.seen[i])}`);
  const ys = [...p.seen, p.glass].flatMap((x) => [x.a[1], x.b[1]]);
  assert.ok(Math.min(...ys) > 3.75 - h - 0.03 && Math.max(...ys) < 3.75 + dOut + 0.031, "nothing drawn beyond the sills: no line of the lintel above the head");
  // the paper: from the inside sill board's edge to the outside sill's edge, short of the window's ends by the lap in
  // front of the frame (the layers lapping over it are not covered)
  const shoe = (r: XY[]) => Math.abs(r.reduce((t, q, i) => t + q[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * q[1], 0) / 2);
  assert.ok(near(shoe(p.paper), 1.5 * (fr - (-h - WINDOW_M.sillIn)) + (1.5 - 2 * WINDOW_M.lap) * (dOut + WINDOW_M.sillOut - fr), 1e-9));
  // at the rooms' level: inside the wall's thickness, the window's line and the parapet's two faces
  assert.ok(near(shoe(p.paperIn), 1.5 * (fr + h) + (1.5 - 2 * WINDOW_M.lap) * (dOut - fr), 1e-9));
  assert.ok(eqSeg(p.line, seg([1, 3.75 + mid], [2.5, 3.75 + mid])));
  assert.ok(eqSeg(p.faces[0], seg([1, 3.675], [2.5, 3.675])) && eqSeg(p.faces[1], seg([1.02, 3.995], [2.48, 3.995])));
  // mirrored: a facade whose cold side is -x (a west gable), shifted down by dy
  const q = windowParts({ ...o, ax: "v", at: -20, c: -1 }, 10);
  assert.ok(eqSeg(q.glass, seg([-20 - mid, 11.07], [-20 - mid, 12.43])));
  assert.ok(eqSeg(q.seen[5], seg([-20 - outS + 3.75, 11.02], [-20 - outS + 3.75, 12.48])), "the outside sill on the cold side");
  // thin layers (insulation 0, cladding 2 cm): the frame fills them, no lap
  const t = windowParts({ ...o, outer: h + 0.02 });
  assert.ok(near(t.frames[0][2][1], 3.75 + h + 0.02) && eqSeg(t.seen[5], seg([1, 3.75 + h + 0.02 + WINDOW_M.sillOut], [2.5, 3.75 + h + 0.02 + WINDOW_M.sillOut])));
});

test("a loggia's walls are plain walls (AP62); a window drawn on a loggia's back wall is cut and drawn like a facade window, its outside toward the loggia", () => {
  const h = L15.panel / 2;
  const dOut = h + L15.insulation + L15.cladding;
  // F1-04's loggia (y -10 to -8.125) behind its living room; its back wall on y -8.125 with the door from 0 to 1.25
  const plain = floorShapes(floor1(), L15).shapes;
  assert.deepEqual(plain.openings, []);
  const win = { a: [-1.25, -8.125] as XY, b: [0, -8.125] as XY, id: "W9" };
  const s = floorShapes({ ...floor1(), windows: [win] }, L15).shapes;
  assert.deepEqual(s.openings.map((o) => [o.id, o.ax, o.at, +o.g0.toFixed(4), +o.g1.toFixed(4), o.c]), [["W9", "h", -8.125, -1.25, 0, -1]], "the cold side is the loggia's");
  const o = s.openings[0];
  assert.ok(near(covered([o.g0 + 1e-6, o.at - h + 1e-6, o.g1 - 1e-6, o.at + h - 1e-6], s.panels), 0, 1e-9), "the panel cut");
  assert.ok(near(covered([o.g0 + 1e-6, o.at - dOut + 1e-6, o.g1 - 1e-6, o.at - h - 1e-6], [...s.ins, ...s.clad]), WINDOW_M.lap * 2 * (L15.insulation + L15.cladding - WINDOW_M.frame), 1e-6), "the layers on the loggia's side cut, lapping over the frame (the band's 1e-6 margins aside)");
  const p = windowParts(o);
  assert.ok(p.seen[5].a[1] < o.at - dOut, "the outside sill toward the loggia");
});

// ------------------------------------------------------------------------- the walls that do not carry (T022) --
// The Structure step (docs/integration/PLAN_steps-3-4.md Task 7, H226): `FloorInput.light` lists interior segments that
// do not carry; `gridOf` marks exactly their sides light; a floor without the list is drawn exactly as before (the
// fingerprints are of `shapesOf` and `floorShapes` of floor 1 computed with walls.ts of the base commit 979a859b); the
// rooms' level draws a light wall hollow (#FBF9F4 inside, #1A1917 outline, 0.7 px below a cell of 25 px, 0.9 px above).

/** Two collinear interior sides in a row on floor 1 (a wall of 1.25 m) as one segment, and their keys. */
function interiorPair(): { seg: [XY, XY]; keys: string[] } {
  const F = gridOf(floor1());
  const sides = F.sides();
  for (const [key, s] of sides) {
    if (s.k !== "i") continue;
    const next = sideKey(s.ax, s.line, s.pos + 1);
    if (sides.get(next)?.k !== "i") continue;
    const a: XY = s.ax === "v" ? [F.nx(s.line), F.ny(s.pos)] : [F.nx(s.pos), F.ny(s.line)];
    const b: XY = s.ax === "v" ? [F.nx(s.line), F.ny(s.pos + 2)] : [F.nx(s.pos + 2), F.ny(s.line)];
    return { seg: [a, b], keys: [key, next] };
  }
  throw new Error("floor 1 has no interior wall of two sides");
}
const sha = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

test("a light segment of 1.25 m marks exactly its two sides light; a floor without `light` is drawn byte-equal to before", () => {
  const { seg, keys } = interiorPair();
  assert.ok(near(Math.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]), 1.25));
  const F = gridOf({ ...floor1(), light: [seg] });
  assert.deepEqual([...F.light].sort(), [...keys].sort());
  const nb = [...F.sides()].filter(([, s]) => s.nb).map(([k]) => k).sort();
  assert.deepEqual(nb, [...keys].sort(), "only those two sides count as not load-bearing");
  const s = shapesOf(F, L15);
  assert.ok(s.light.length >= 1, "the light panel is drawn apart");
  assert.ok(near(s.light.reduce((t, r) => t + Math.max(r[2] - r[0], r[3] - r[1]), 0), 1.25, 0.2), "about 1.25 m of light panel");
  // before (walls.ts at 979a859b): the same floor without the list, as `shapesOf` and as `floorShapes`
  assert.equal(sha(shapesOf(gridOf(floor1()), L15)), "7963de70019c8272705ab61f25f87be1da1e30070126d0a21f6b332635ace4c9");
  assert.equal(sha(floorShapes(floor1(), L15).shapes), "bb3ebbaa850f52f5967b09e2a2193709812374ceff9b7b3bd2d3ef994366cdb6");
  assert.equal(sha(shapesOf(gridOf({ ...floor1(), light: [] }), L15)), "7963de70019c8272705ab61f25f87be1da1e30070126d0a21f6b332635ace4c9", "an empty list is no list");
  // a segment on an outline or off the grid marks nothing that is drawn light
  const off = gridOf({ ...floor1(), light: [[[0.1, 0.1], [0.1, 1.35]]] });
  assert.equal(off.light.size, 0);
});

test("the rooms' level draws a light wall as a band in the theme's mid grey outlined in the ink, its colours the theme's tokens and never attributes, so it reads in the dark theme too (H335; was hollow with a dark outline, H226)", () => {
  const { seg } = interiorPair();
  const withLight = floorShapes({ ...floor1(), light: [seg] }, L15).shapes;
  const without = floorShapes(floor1(), L15).shapes;
  assert.equal(LIGHT_LOOK, "tone", "the look built is the mid tone");
  for (const px of [16, 24, 25, 39]) {
    const u = (q: number) => (q * G) / px;
    const out = renderToString(createElement("svg", null, createElement(WallsSvg, { s: withLight, dy: 0, u, detail: 1 })) as Parameters<typeof renderToString>[0]);
    assert.match(out, new RegExp(`<path d="[^"]+" class="dz-walls-light tone" stroke-width="${u(px < 25 ? 0.7 : 0.9)}"(?:/>|></path>)`), `${px} px a cell: the tone, the outline ${px < 25 ? 0.7 : 0.9} px, no colour attribute`);
    assert.equal(lightWallPx(px / G), px < 25 ? 0.7 : 0.9);
    assert.doesNotMatch(out, /#FBF9F4|#1A1917|#FFFFFF|dz-walls-light-centre/, "no literal colour, no centre line");
    const plain = renderToString(createElement("svg", null, createElement(WallsSvg, { s: without, dy: 0, u, detail: 1 })) as Parameters<typeof renderToString>[0]);
    assert.doesNotMatch(plain, /dz-walls-light/, "no light wall without a structure run");
  }
  // the colours from the theme's tokens: the ink outline as the load-bearing walls' fill, the mid grey inside
  const css = readFileSync(path.join(here, "..", "src", "styles", "studio.css"), "utf8");
  const rule = (sel: string) => css.match(new RegExp(`^${sel.replace(/\./g, "\.")} \{([^}]*)\}`, "m"))?.[1] ?? "";
  assert.match(rule(".dz-walls"), /fill: var\(--st-ink\)/, "the load-bearing walls solid in the ink");
  assert.match(rule(".dz-walls-light"), /stroke: var\(--st-ink\)/, "a light wall outlined in the ink");
  assert.match(rule(".dz-walls-light.tone"), /fill: var\(--st-gray-2\)/, "filled in the theme's mid grey");
  assert.match(rule(".dz-walls-light.outline"), /fill: var\(--st-paper\)/);
  const theme = readFileSync(path.join(here, "..", "src", "styles", "theme.css"), "utf8");
  assert.doesNotMatch(theme, /dz-walls-light/, "no literal colour for the dark theme: the tokens carry it");
  // the two looks kept as alternatives draw too
  const u = (q: number) => (q * G) / 30;
  const one = (look: LightLook) => renderToString(createElement("svg", null, createElement(LightWalls, { rects: withLight.light, dy: 0, u, look })) as Parameters<typeof renderToString>[0]);
  assert.match(one("outline"), /class="dz-walls-light outline"/);
  assert.match(one("hatch"), /<pattern id="[^"]+lw"[^>]*><rect[^>]*class="dz-lw-bg"[^>]*><\/rect><line[^>]*class="dz-lw-line"/);
  assert.match(one("hatch"), /class="dz-walls-light hatch" fill="url\(#[^"]+lw\)"/);
});

// R20 (review round 2, H284): a support standing in a window is its mullion: the opening is split at the support's
// square (the panel's width) and the panel stays there; a window no support stands in is drawn as before.
test("R20: a support standing in a window splits its opening at the support's square; the panel stays there", async () => {
  const { mullionParts } = await import("../src/studio/mullion");
  assert.deepEqual(mullionParts("h", 3.75, 0, 2.5, [[1.25, 3.75]], 0.075), [[0, 1.175], [1.325, 2.5]]);
  assert.deepEqual(mullionParts("h", 3.75, 0, 2.5, [[1.25, -10]], 0.075), [[0, 2.5]], "a support on another line");
  assert.deepEqual(mullionParts("v", 1, 0, 2.5, [[1, 0]], 0.075), [[0.075, 2.5]], "at the window's end: the support is its jamb");
  const h = L15.panel / 2;
  const win = { a: [-1.25, -8.125] as XY, b: [0, -8.125] as XY, id: "W9" };
  const one = floorShapes({ ...floor1(), windows: [win] }, L15).shapes;
  const two = floorShapes({ ...floor1(), windows: [win], supports: [[-0.625, -8.125]] }, L15).shapes;
  assert.deepEqual(two.openings.map((o) => [o.id, +o.g0.toFixed(4), +o.g1.toFixed(4)]), [["W9", -1.25, -0.7], ["W9", -0.55, 0]]);
  assert.ok(near(covered([-0.7 + 1e-6, -8.125 - h + 1e-6, -0.55 - 1e-6, -8.125 + h - 1e-6], two.panels), 0.15 * L15.panel - 4e-6 * (0.15 + L15.panel) + 4e-12, 1e-6), "the panel under the support");
  assert.deepEqual(floorShapes({ ...floor1(), windows: [win], supports: [[5, 3.75]] }, L15).shapes.openings, one.openings, "no support in it: as before");
});

// ------------------------------------------------------------------ IN113: the corridor opens onto the stair core --

/** Floor 3 of the architect's project "test 26-12-04" (S13, 2026-12-04): F3-02 (f2-26) beside Core 2, its corridor (x 18.125 to
 *  20.625, y 4.75 to 6.25) ending on the core at x = 20.625 (H344). */
const SC = JSON.parse(readFileSync(path.join(here, "fixtures", "walls", "stair_corridor.json"), "utf8")) as {
  contour: XY[][]; cores: XY[][]; corridors: XY[][]; units: { apt: string; rings: XY[][]; entrance: { a: XY; b: XY } | null }[];
};
const stairFloor = (cores: XY[][] | undefined = SC.cores): FloorInput => ({ contours: SC.contour, units: SC.units.map((u) => ({ apt: u.apt, rings: u.rings, entrance: u.entrance })), corridors: SC.corridors, ...(cores ? { cores } : {}) });
/** The kinds of the wall sides on the vertical grid line at x between y0 and y1. */
function kindsOnV(F: WallGrid, x: number, y0: number, y1: number): (string | null)[] {
  const out: (string | null)[] = [];
  const I = Math.round((x - F.x0) / G);
  for (let J = Math.round((y0 - F.y0) / G); J < Math.round((y1 - F.y0) / G); J++) out.push(F.sides().get(sideKey("v", I, J))?.k ?? null);
  return out;
}
const covers = (rs: readonly Rect[], p: XY) => rs.some((r) => p[0] > r[0] + 1e-9 && p[0] < r[2] - 1e-9 && p[1] > r[1] + 1e-9 && p[1] < r[3] - 1e-9);

test("IN113 (H344): where F3-02's corridor meets the stair core there is no wall and no door; the core keeps its wall to the apartments", () => {
  const F = gridOf(stairFloor());
  // the corridor's cells (y 5.0 to 6.25 on the grid) against the core's: open, no side at all
  assert.deepEqual(kindsOnV(F, 20.625, 5, 6.25), [null, null]);
  const a = F.at(Math.floor((20.3 - F.x0) / G), Math.floor((5.6 - F.y0) / G));
  const b = F.at(Math.floor((20.9 - F.x0) / G), Math.floor((5.6 - F.y0) / G));
  assert.ok(a.k === "core" && a.hall && a.id.startsWith("corridor"), JSON.stringify(a));
  assert.ok(b.k === "core" && b.hall && b.id.startsWith("core"), JSON.stringify(b));
  // F3-02 against the core on the same line, and the corridor's walls to the apartments, stay core walls
  assert.deepEqual(kindsOnV(F, 20.625, 0, 5), Array(8).fill("c"));
  assert.deepEqual(kindsOnV(F, 18.125, 5, 6.25), ["c", "c"]);
  // the drawing: no panel in the opening, panels beside it; no door anywhere on that line
  const { shapes, doors } = floorShapes(stairFloor(), L15);
  assert.ok(!covers(shapes.panels, [20.625, 5.3]) && !covers(shapes.panels, [20.625, 5.9]), "no panel across the opening");
  assert.ok(covers(shapes.panels, [20.625, 2.5]), "the core's wall to F3-02");
  assert.ok(covers(shapes.panels, [20.2, 6.25]), "the corridor's wall to the apartment below it, beside its entrance");
  const onLine = Object.values(doors).flat().filter((d) => Math.abs(d.a[0] - 20.625) < 1e-6 && Math.abs(d.b[0] - 20.625) < 1e-6);
  assert.deepEqual(onLine, [], "no door between the corridor and the core");
  for (const look of SETS.map(lookOf)) check(F, look);
});

test("IN113 (H344): without the cores given every leftover piece counts as a stair core (open); a piece over no stair core keeps its wall to the corridor", () => {
  assert.deepEqual(kindsOnV(gridOf(stairFloor(undefined)), 20.625, 5, 6.25), [null, null]);
  assert.deepEqual(kindsOnV(gridOf(stairFloor([])), 20.625, 5, 6.25), ["c", "c"]);
});
