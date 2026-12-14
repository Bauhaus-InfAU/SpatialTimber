// The insulation's wave at the furniture level (AP57 (a), H145; the board "Line weights" of H144, scratch/H144/gen.py
// `ins_runs` and `wave_path`; src/studio/walls.ts `waveRuns`, `wavePath`, `structureOf`; ui/editor/PlanSvg.tsx `waveMinPer`):
// the period is the band's thickness t (at least 6 px on screen), the amplitude 0.42 t about the band's middle, each
// straight run holds whole half-waves (the period stretched or shrunk by under half a wave) so the line starts and ends
// at a face; at a corner the run along the building's long direction goes through the corner square and the other stops
// at its face, however the rectangles are cut; a door's gap ends a run; the loggia's side and back walls get runs of
// their own (floor 1 of the architect's project, tests/fixtures/walls/floor1.json, the board's floor).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Placed, XY } from "../src/design/model";
import { WAVE, floorShapes, structureOf, wavePath, waveRuns } from "../src/studio/walls";
import type { FloorInput, Rect, WaveRun } from "../src/studio/walls";
import { waveMinPer } from "../src/ui/editor/PlanSvg";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = JSON.parse(readFileSync(path.join(here, "fixtures", "walls", "floor1.json"), "utf8")) as {
  contour: XY[][];
  units: { apt: string; rings: XY[][]; entrance: { a: XY; b: XY } | null }[];
  plans: Record<string, Placed>;
};
const L15 = { panel: 0.15, insulation: 0.12, cladding: 0.05 };
const T = 0.12;
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) < e;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** A run as [axis, a0, a1, b0, b1] rounded to the millimetre. */
const flat = (r: WaveRun) => [r.ax, r3(r.a0), r3(r.a1), r3(r.b0), r3(r.b1)].join(" ");
/** The numbers of a path's points in order (x y pairs). */
const pts = (d: string): XY[] => {
  const n = (d.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(Number);
  const out: XY[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]]);
  return out;
};

test("the period is the band's thickness and the amplitude 0.42 of it: a run ten thicknesses long holds 20 half-waves between the crests", () => {
  const run: WaveRun = { ax: "x", a0: 2, a1: 2 + 10 * T, b0: 1, b1: 1 + T };
  const d = wavePath([run]);
  assert.equal((d.match(/C/g) ?? []).length, 20, "20 half-waves, a period of t");
  const p = pts(d);
  assert.equal(p.length, 1 + 20 * 3);
  const m = 1 + T / 2;
  const A = WAVE.amp * T;
  assert.equal(WAVE.amp, 0.42);
  // every end point of a half-wave on a crest, alternating sides, the first at the lower face's side
  const ends = [p[0], ...p.slice(1).filter((_, i) => i % 3 === 2)];
  ends.forEach((e, i) => {
    assert.ok(near(e[0], 2 + (i * T) / 2, 1e-4), `crest ${i} at x ${e[0]}`);
    assert.ok(near(e[1], m + (i % 2 ? A : -A), 1e-4), `crest ${i} at y ${e[1]}`);
  });
  // the wave stays inside the band: 0.08 t from each face at its crests
  for (const q of p) assert.ok(q[1] >= 1 + 0.08 * T - 1e-4 && q[1] <= 1 + 0.92 * T + 1e-4);
  // along y the same, mirrored; dy shifts it down
  const dv = wavePath([{ ax: "y", a0: 0, a1: 10 * T, b0: 5, b1: 5 + T }], 0, 3);
  const pv = pts(dv);
  assert.ok(near(pv[0][0], 5 + T / 2 - A, 1e-4) && near(pv[0][1], 3, 1e-4));
  assert.ok(near(pv[pv.length - 1][1], 3 + 10 * T, 1e-4));
});

test("each run holds whole half-waves: the period stretched or shrunk by under half a wave, the line ending at the run's far end", () => {
  for (const L of [0.05, 0.3, 0.61, 1, 1.755, 3.333, 13.9, 40.39]) {
    const d = wavePath([{ ax: "x", a0: 0, a1: L, b0: 0, b1: T }]);
    const n = (d.match(/C/g) ?? []).length;
    assert.equal(n, Math.max(1, Math.round((2 * L) / T)), `L ${L}`);
    assert.ok(n === 1 || Math.abs((n * T) / 2 - L) <= T / 4 + 1e-12, `L ${L}: under half a half-wave off`);
    const p = pts(d);
    assert.ok(near(p[0][0], 0, 1e-4) && near(p[p.length - 1][0], L, 1e-4), `L ${L}: from end to end`);
    // it ends on a crest, near a face
    assert.ok(near(Math.abs(p[p.length - 1][1] - T / 2), WAVE.amp * T, 1e-4));
  }
  // at least 6 px a period: zoomed out (below 50 px a metre for 12 cm) the period grows, in quarter steps of a power of two
  assert.equal(waveMinPer(T, 64), 0, "7.7 px at the level's start: the thickness");
  assert.equal(waveMinPer(T, 50), 0, "6 px exactly");
  const mp = waveMinPer(T, 40);
  assert.ok(mp >= 6 / 40 && mp < (6 / 40) * 2 ** 0.25 + 1e-12, `${mp}`);
  assert.equal(waveMinPer(T, 39), mp, "the same step a little further out: the path is not drawn again");
  assert.equal(waveMinPer(0.06, 64), 2 ** (Math.ceil(Math.log2(6 / 64) * 4) / 4), "a thin insulation");
  const d = wavePath([{ ax: "x", a0: 0, a1: 1.2, b0: 0, b1: T }], mp);
  assert.equal((d.match(/C/g) ?? []).length, Math.round(2.4 / mp));
});

test("at a corner the run along the long direction goes through the corner square and the other stops at its face, however the rectangles are cut", () => {
  // an L of the band: along x from 0 to 5 at y 0..t, along y from 0 to 3 at x 0..t; the corner square [0, 0, t, t]
  const cuts: [string, Rect[]][] = [
    ["square in the x band", [[0, 0, 5, T], [0, T, T, 3]]],
    ["square in the y band", [[T, 0, 5, T], [0, 0, T, 3]]],
    ["square apart", [[T, 0, 5, T], [0, T, T, 3], [0, 0, T, T]]],
    ["bands cut in pieces", [[T, 0, 2, T], [2, 0, 5, T], [0, 0, T, 1], [0, 1, T, 3]]],
  ];
  for (const [name, rs] of cuts) {
    assert.deepEqual(waveRuns(rs, T, "x").map(flat), ["x 0 5 0 0.12", "y 0.12 3 0 0.12"], `${name}, long x`);
    assert.deepEqual(waveRuns(rs, T, "y").map(flat), ["x 0.12 5 0 0.12", "y 0 3 0 0.12"], `${name}, long y`);
  }
  // a whole ring of a building 10 by 5 (long x) and 5 by 10 (long y), from the walls themselves
  const ring = (w: number, h: number) => {
    const inp: FloorInput = { contours: [[[0, 0], [w, 0], [w, h], [0, h]]], units: [{ apt: "A", rings: [[[0, 0], [w, 0], [w, h], [0, h]]] }] };
    return floorShapes(inp, L15).shapes;
  };
  const o = 0.075 + T;
  for (const [w, h] of [[10, 5], [5, 10]] as const) {
    const s = ring(w, h);
    const runs = structureOf(s).runs;
    assert.equal(s.long, w > h ? "x" : "y");
    assert.equal(runs.length, 4, `${w} by ${h}: four runs, one per side`);
    const through = runs.filter((r) => r.ax === s.long);
    const stops = runs.filter((r) => r.ax !== s.long);
    const span = s.long === "x" ? w : h;
    const other = s.long === "x" ? h : w;
    for (const r of through) assert.ok(near(r.a0, -o, 1e-9) && near(r.a1, span + o, 1e-9), `${w} by ${h}: through the corners ${flat(r)}`);
    for (const r of stops) assert.ok(near(r.a0, -0.075, 1e-9) && near(r.a1, other + 0.075, 1e-9), `${w} by ${h}: stops at the faces ${flat(r)}`);
    for (const r of runs) assert.ok(near(r.b1 - r.b0, T, 1e-9), "each run as thick as the insulation");
  }
});

test("a square only as long as it is thick inside a longer run across it is no run of its own; a lone square keeps one in the long direction", () => {
  assert.deepEqual(waveRuns([[0, 0, T, T], [0, T, T, 2]], T, "x").map(flat), ["y 0 2 0 0.12"], "the end square of a y run, no x stub");
  assert.deepEqual(waveRuns([[0, 0, T, T]], T, "y").map(flat), ["y 0 0.12 0 0.12"]);
  assert.deepEqual(waveRuns([], T, "x"), []);
  assert.deepEqual(waveRuns([[0, 0, 1, T]], 0, "x"), [], "no insulation, no wave");
});

test("a door's gap ends a run: the loggia's back wall on floor 1 holds two runs, none across the door", () => {
  // two pieces of a band with a gap between them: two runs
  assert.deepEqual(waveRuns([[0, 0, 2, T], [3, 0, 6, T]], T, "x").map(flat), ["x 0 2 0 0.12", "x 3 6 0 0.12"]);
  const inp: FloorInput = { contours: fx.contour, units: fx.units.map((u) => ({ apt: u.apt, rings: u.rings, plan: fx.plans[u.apt] ?? null, entrance: u.entrance })) };
  const s = floorShapes(inp, L15).shapes;
  const runs = structureOf(s).runs;
  const back = runs.filter((r) => r.ax === "x" && near(r.b0, -8.32, 1e-6));
  assert.deepEqual(back.map(flat), ["x -1.8 0.175 -8.32 -8.2", "x 1.075 3.05 -8.32 -8.2"], "the loggia's door between 0.175 and 1.075");
  // the wave's path has a gap there too: no point of it between the two runs on the back wall's band
  const d = wavePath(runs);
  for (const p of pts(d)) assert.ok(!(p[0] > 0.175 + 1e-4 && p[0] < 1.075 - 1e-4 && p[1] > -8.32 - 1e-4 && p[1] < -8.2 + 1e-4), `a point in the door: ${p}`);
});

test("the loggia on floor 1 (the board's floor): its side walls and its back wall have runs of their own, the facade runs go through its corners", () => {
  const inp: FloorInput = { contours: fx.contour, units: fx.units.map((u) => ({ apt: u.apt, rings: u.rings, plan: fx.plans[u.apt] ?? null, entrance: u.entrance })) };
  const s = floorShapes(inp, L15).shapes;
  assert.equal(s.long, "x");
  assert.deepEqual(structureOf(s).runs.map(flat), [
    "x -20.195 -1.68 -10.195 -10.075",
    "x 2.93 20.195 -10.195 -10.075",
    "x -1.8 0.175 -8.32 -8.2",
    "x 1.075 3.05 -8.32 -8.2",
    "x -20.195 20.195 3.825 3.945",
    "y -10.075 3.825 -20.195 -20.075",
    "y -10.075 -8.32 -1.8 -1.68",
    "y -10.075 -8.32 2.93 3.05",
    "y -10.075 3.825 20.075 20.195",
  ]);
  // the runs cover the insulation exactly, none overlapping another
  const area = (r: WaveRun) => (r.a1 - r.a0) * (r.b1 - r.b0);
  const runs = structureOf(s).runs;
  const insArea = s.ins.reduce((n, r) => n + (r[2] - r[0]) * (r[3] - r[1]), 0);
  assert.ok(near(runs.reduce((n, r) => n + area(r), 0), insArea, 1e-9), "the runs fill the band, the corner squares once");
  // 1858 half-waves over the floor at a period of 12 cm, computed once per shapes
  assert.equal((wavePath(runs).match(/C/g) ?? []).length, runs.reduce((n, r) => n + Math.max(1, Math.round((2 * (r.a1 - r.a0)) / T)), 0));
  assert.equal(structureOf(s), structureOf(s));
});
