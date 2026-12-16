// Daylight as a gradient in the selected rooms (H152, step D1 of WINDOWS.md; src/studio/daylight.ts, src/ui/DaylightLayer.tsx):
// the parity of rule A with the tools on the golden file (fixtures/daylight/tryout_s2.json, floors 1 and 2 of the test
// project, written by tests/integration/studio_fakes/daylight_fixture.py from `stc.floorplan.tools.daylight_spaces`):
// the page forms the same spaces from its drawing and the building's contour (the facade from the contour and the
// loggias, the Open kitchen merged, wm1 and the halls' runs), every cell centre's distance equal, the dark cells equal at
// 3.75 m and at the sensitivities of RD4; the field (rule A on the sub-points, the equivalent depth, the dark area
// against the cells), the reference window and method C's calibration (the threshold 3.75 m in front of it, the unused
// path of D2), the ramp (its stops, lightness falling evenly), the smooth hatch (the loops on a straight facade at exactly
// the depth), the image; the setting `daylight.depth_m` (fallback, range, the hatch moving with it); the layer (in the
// registry, render only, the selected rooms' gradient replacing their colour at the rooms' and the furniture level, the
// legend). H160 (AP62): the gradient only while the Design performance line Daylight is turned on, over the apartments it
// covers (a selection alone shows nothing), the line's one view (its dark cells not drawn, nothing faded for its focus),
// its name; the open kitchen zone of the plan editor (a Kitchen opened by room lines) one daylight space with its room
// in rule A and in method C. H163 (AP65): the light per wall, not per apartment: a space with no window on its walls keeps
// rule A exactly (an apartment without windows as version 17), a space with one takes method C through its windows and
// its other walls glazed (its wall to its loggia too), the golden numbers before and after on floor 1 of the test project.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import type { Placed, XY } from "../src/design/model";
import { inRings } from "../src/studio/canvasDraw";
import type { Detail } from "../src/studio/canvasDraw";
import {
  DAYLIGHT_LINE, DAYLIGHT_ROOMS, DAYLIGHT_TITLE, REF_WINDOW, RAMP_SPAN, apartmentLight, cellDistances, cellsOfRings, darkArea, darkCells, darkLoops, daylightField, daylightSpaces,
  depthOfSky, facadeSides, fieldImage, gridOf, imageBox, kitchenHosts, fieldT, legendWords, lightAtDepth, lightLog2, litKey, rampCss, rampRGB, refSkyAt,
} from "../src/studio/daylight";
import type { DaylightSpace, LitWindow } from "../src/studio/daylight";
import type { CanvasModel } from "../src/studio/anchor";
import type { LayerView } from "../src/studio/layers";
import { DAYLIGHT } from "../src/studio/look";
import { rampBlend, rampCssAll } from "../src/studio/perfBrush";
import { MEASURE_RAMP } from "@spatialtimber/ui";
import { DEFAULT_SETTINGS, settingsOf } from "../src/studio/settings";
import {
  DaylightLegend, DaylightRooms, FINE_BUDGET_MS, GLAZED_WORDS, LIVE_MS, cachedSpace, daylightCover, daylightLayer, daylightPending, drawnSpace, floorWindows, legendTitle, liveSpace,
  settleDaylight,
} from "../src/ui/DaylightLayer";
import { canvasOverlay, litOf as litUnitsOf, overlayOf } from "../src/studio/perfOverlay";
import type { Overlay } from "../src/studio/perfOverlay";
import { SHOWN_TITLES, shownTitle } from "../src/studio/perfView";
import { pinLine, resetOverlayLine, setLine, setScope } from "../src/ui/usePerfOverlay";
import { litOf } from "../src/studio/windows";
import type { BuildingLike, Win } from "../src/studio/windows";
import { resetWindows, setWindows, windowsLayer, windowsNow } from "../src/ui/WindowsLayer";
import { PlanBody, WallsContext } from "../src/ui/editor/PlanSvg";
import type { WallsCtx } from "../src/ui/editor/PlanSvg";

const here = path.dirname(fileURLToPath(import.meta.url));
type GoldSpace = { room: string; part: string; merged: string[]; cells: [number, number][]; windows: [XY, XY][]; dist: (number | null)[] };
type Gold = { grid_m: number; contours: XY[][]; apartments: { id: string; drawing: Placed; spaces: GoldSpace[] }[] };
const GOLD = JSON.parse(readFileSync(path.join(here, "fixtures", "daylight", "tryout_s2.json"), "utf8")) as Gold;
const outside = (p: XY) => !inRings(p, GOLD.contours);
const spacesOf = (d: Placed) => daylightSpaces(d, facadeSides(d, outside));
const segKey = ([a, b]: [XY, XY]) => {
  const [p, q] = a[0] + a[1] <= b[0] + b[1] ? [a, b] : [b, a];
  return [p, q].map((x) => x.map((v) => v.toFixed(4)).join(",")).join(" ");
};
const cellKey = (c: [number, number]) => `${c[0]},${c[1]}`;
/** The windows of a space as keys, straight runs that meet end to end on one line joined into one. The tools take the
 *  windows of a space that holds an open kitchen on its whole floor (stc.evals.lightspace: a facade run across the
 *  kitchen's line is one window); the page still adds each room's own runs of at least 1.25 m, so two runs that meet at
 *  that line are two windows here with the same window points (F2-03). A run the page drops because its part in either
 *  room is shorter than 1.25 m is not joined by this and would show as a difference. */
const winKeys = (wins: [XY, XY][]) => {
  const runs = wins.map(([a, b]) => (a[0] + a[1] <= b[0] + b[1] ? [a, b] : [b, a]) as [XY, XY]).sort((p, q) => p[0][0] - q[0][0] || p[0][1] - q[0][1]);
  const out: [XY, XY][] = [];
  for (const r of runs) {
    const last = out.find((o) => Math.abs(o[1][0] - r[0][0]) < 1e-6 && Math.abs(o[1][1] - r[0][1]) < 1e-6
      && Math.abs((o[1][0] - o[0][0]) * (r[1][1] - r[0][1]) - (o[1][1] - o[0][1]) * (r[1][0] - r[0][0])) < 1e-9);
    if (last) last[1] = r[1];
    else out.push([r[0], r[1]]);
  }
  return out.map(segKey).sort();
};

// --------------------------------------------------------------------------------------------- parity: rule A --

test("the page forms the tools' daylight spaces from its drawing and the contour: rooms, parts, cells and windows equal", () => {
  let spaces = 0;
  for (const apt of GOLD.apartments) {
    const mine = spacesOf(apt.drawing).filter((s) => s.part !== "other");
    assert.deepEqual(mine.map((s) => [s.room, s.part]), apt.spaces.map((s) => [s.room, s.part]), `${apt.id}: the spaces`);
    for (const [k, g] of apt.spaces.entries()) {
      const s = mine[k];
      assert.deepEqual(s.rooms.slice(1).sort(), [...g.merged].sort(), `${apt.id} ${g.room}: the Open kitchens merged`);
      assert.deepEqual(s.cells.map(cellKey).sort(), g.cells.map(cellKey).sort(), `${apt.id} ${g.room}: the cells`);
      assert.deepEqual(winKeys(s.windows), winKeys(g.windows), `${apt.id} ${g.room}: the windows (wm1; a hall's every run)`);
      spaces++;
    }
  }
  assert.equal(GOLD.apartments.length, 9);
  assert.equal(spaces, 28);
});

test("rule A: every cell centre's distance equals the tools' (723 cells on floor 1, all of floor 2), and so the dark cells", () => {
  const counts: Record<string, { cells: number; equal: number; worst: number }> = {};
  for (const apt of GOLD.apartments) {
    const floor = apt.id.split("-")[0];
    const c = (counts[floor] ??= { cells: 0, equal: 0, worst: 0 });
    const mine = new Map(spacesOf(apt.drawing).map((s) => [s.room, s]));
    for (const g of apt.spaces) {
      const s = mine.get(g.room)!;
      const at = new Map(s.cells.map((x, k) => [cellKey(x), k]));
      const dist = cellDistances(s);
      g.cells.forEach((x, k) => {
        const v = dist[at.get(cellKey(x))!];
        const t = g.dist[k] === null ? Infinity : g.dist[k]!;
        const same = (t === Infinity && v === Infinity) || Math.abs(t - v) < 1e-6;
        c.cells++;
        c.equal += same ? 1 : 0;
        if (!same) c.worst = Math.max(c.worst, Math.abs((Number.isFinite(t) ? t : 99) - (Number.isFinite(v) ? v : 99)));
      });
      // the dark cells by the tools' own centimetre test, at today's depth and at RD4's sensitivities
      for (const depth of [3.75, 4.375, 5.625]) {
        const want = g.cells.filter((_, k) => g.dist[k] === null || Math.round(g.dist[k]! * 10000) / 100 > depth * 100 + 1e-6).map(cellKey).sort();
        assert.deepEqual(darkCells(s, depth, dist).map(cellKey).sort(), want, `${apt.id} ${g.room}: dark cells at ${depth} m`);
      }
    }
  }
  assert.deepEqual(counts.F1, { cells: 723, equal: 723, worst: 0 }, "floor 1: the prototype's parity, 723 of 723");
  assert.equal(counts.F2.cells, 576, "floor 2: every cell of its 4 designed apartments");
  assert.equal(counts.F2.equal, counts.F2.cells, `floor 2: ${counts.F2.cells - counts.F2.equal} cells differ (worst ${counts.F2.worst} m)`);
});

test("the facade: a room's side to the outside of the contour or to a loggia, never to a core, a corridor or another apartment", () => {
  const f107 = GOLD.apartments.find((a) => a.id === "F1-07")!;
  const sp = spacesOf(f107.drawing).find((s) => s.room === "l")!;
  const loggia = f107.drawing.rooms.find((r) => r.type === "Loggia")!;
  // the living room's windows include its walls to the loggia (glazed, as today)
  const onLoggia = sp.windows.filter(([a, b]) => inRings([(a[0] + b[0]) / 2 + 0.01, (a[1] + b[1]) / 2 + 0.01], loggia.rings) || inRings([(a[0] + b[0]) / 2 - 0.01, (a[1] + b[1]) / 2 - 0.01], loggia.rings));
  assert.equal(onLoggia.length, 2);
  // no window inside the contour's interior lines (the halls of floor 1 that touch no facade have none)
  const h104 = spacesOf(GOLD.apartments.find((a) => a.id === "F1-04")!.drawing).find((s) => s.part === "hall")!;
  assert.equal(h104.windows.length, 0);
  // a bathroom on no facade is "other" with no window, so drawn in the dim end
  const bath = spacesOf(f107.drawing).filter((s) => s.part === "other");
  assert.ok(bath.length >= 2 && bath.every((s) => s.windows.length === 0));
  // the loggia has no space; the Open kitchen is in the living room's
  assert.ok(!spacesOf(f107.drawing).some((s) => s.rooms.includes(loggia.key)));
});

// ------------------------------------------------------------------------------------------------- the field --

/** A closed-union sight test by fine sampling (the tools' way, much finer): the check of the exact walk on sub-points. */
function seesBrute(cells: Set<string>, g: number, p: XY, q: XY): boolean {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const n = Math.max(2, Math.ceil(L / (g / 64)));
  for (let k = 0; k <= n; k++) {
    const x = (p[0] + ((q[0] - p[0]) * k) / n) / g;
    const y = (p[1] + ((q[1] - p[1]) * k) / n) / g;
    let ok = false;
    for (const dx of [-1e-7, 1e-7]) for (const dy of [-1e-7, 1e-7]) if (cells.has(`${Math.floor(x + dx)},${Math.floor(y + dy)}`)) ok = true;
    if (!ok) return false;
  }
  return true;
}

test("the field: rule A on every sub-point of an L-shaped space equals a brute-force sight test; the dark area equals the dark cells", () => {
  const f107 = GOLD.apartments.find((a) => a.id === "F1-07")!;
  const sp = spacesOf(f107.drawing).find((s) => s.room === "l")!;
  assert.equal(sp.rooms.join("+"), "l+e", "the living room with its Open kitchen");
  const f = daylightField(sp);
  const g = sp.grid.g;
  const cells = new Set(sp.cells.map(cellKey));
  const pts: XY[] = [];
  for (const [a, b] of sp.windows) {
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (g / 4)));
    for (let k = 0; k <= n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  let n = 0;
  let same = 0;
  for (let y = 0; y < f.ny; y++)
    for (let x = 0; x < f.nx; x++) {
      const v = f.depth[y * f.nx + x];
      if (Number.isNaN(v)) continue;
      const p: XY = [sp.grid.ox + (f.i0 + (x + 0.5) / f.n) * g, sp.grid.oy + (f.j0 + (y + 0.5) / f.n) * g];
      let best = Infinity;
      for (const q of pts) if (Math.hypot(q[0] - p[0], q[1] - p[1]) < best && seesBrute(cells, g, p, q)) best = Math.hypot(q[0] - p[0], q[1] - p[1]);
      n++;
      if ((best === Infinity && v === Infinity) || Math.abs(best - v) < 1e-5) same++;
    }
  assert.equal(n, sp.cells.length * 16);
  assert.equal(same, n, `${n - same} sub-points differ`);
  // the hatched floor (sub-points past 3.75 m) against the cells the measure counts dark: equal in every dark space but
  // the corner living room of F1-07, where the smooth line cuts a cell's corner (0.51 against 0.39 m², the prototype's)
  let equal = 0;
  let dark = 0;
  for (const apt of GOLD.apartments)
    for (const s of spacesOf(apt.drawing).filter((x) => x.part === "dark")) {
      const a = darkArea(daylightField(s));
      const c = darkCells(s).length * g * g;
      dark++;
      if (Math.abs(a - c) < 1e-9) equal++;
      else assert.ok(apt.id === "F1-07" && s.room === "l" && Math.abs(a - 0.5127) < 1e-3 && Math.abs(c - 0.3906) < 1e-3, `${apt.id} ${s.room}: ${a} m² hatched, ${c} m² dark cells`);
    }
  assert.deepEqual([dark, equal], [21, 20]);
  // the prototype's labels on floor 1 (WINDOWS.md 4, the facade column): F1-04 living 15.2, bedroom 4.7, children 2.0
  const f104 = new Map(spacesOf(GOLD.apartments.find((a) => a.id === "F1-04")!.drawing).map((s) => [s.room, darkArea(daylightField(s))]));
  assert.deepEqual([f104.get("l"), f104.get("b"), f104.get("c")].map((v) => Math.round(v! * 10) / 10), [15.2, 4.7, 2.0]);
});

/** A rectangle of `w` by `h` cells from the origin with one window along its bottom over the cells `win`. */
const box = (w: number, h: number, win: [number, number] = [0, w]): DaylightSpace => {
  const cells: [number, number][] = [];
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) cells.push([i, j]);
  return { room: "r", rooms: ["r"], part: "dark", cells, windows: [[[win[0] * 0.625, 0], [win[1] * 0.625, 0]]], grid: { g: 0.625, ox: 0, oy: 0 } };
};

test("the smooth hatch: on a straight facade the threshold line lies at the depth (within the window points' 2 mm), and moves with it", () => {
  for (const depth of [3.75, 4.375, 5.0]) {
    const loops = darkLoops(daylightField(box(6, 12)), depth);
    assert.equal(loops.length, 1, `${depth} m: one dark area`);
    const inner = loops[0].filter(([x, y]) => x > 0.05 && x < 3.7 && y > 0.05 && y < 7.45);
    assert.ok(inner.length >= 20, "the line runs across the room");
    for (const [, y] of inner) assert.ok(Math.abs(y - depth) < 0.002, `${depth} m: the line at ${y}`);
  }
  // a room lit to its back wall has no hatch; one with no window is all dark
  assert.deepEqual(darkLoops(daylightField(box(6, 5))), []);
  const blind = { ...box(4, 4), windows: [] };
  assert.equal(darkArea(daylightField(blind)), 4 * 4 * 0.625 * 0.625);
  assert.equal(darkLoops(daylightField(blind)).length, 1);
});

test("the reference window and method C (D2's path): 1.79 % of the sky 3.75 m in front of it, the same depth back, a full-width window's field near rule A", () => {
  assert.deepEqual(REF_WINDOW, { width: 3.75, sill: 0.9, head: 2.25, plane: 0.8 });
  assert.ok(Math.abs(refSkyAt(3.75) - 0.0179) < 0.00005, `${refSkyAt(3.75)}`);
  for (const d of [0.5, 1, 2.5, 3.75, 4.375, 5.625, 9, 14]) assert.ok(Math.abs(depthOfSky(refSkyAt(d)) - d) < 1e-3, `${d} m: ${depthOfSky(refSkyAt(d))}`);
  assert.equal(depthOfSky(0), Infinity);
  // the light falls with depth: held at its peak right at the wall (where the sill hides the window), then strictly
  for (let d = 0; d < 0.25; d += 0.01) assert.ok(lightAtDepth(d + 0.01) <= lightAtDepth(d) && lightAtDepth(d) <= lightAtDepth(0), `held at ${d}`);
  for (let d = 0.25; d < 15.9; d += 0.1) assert.ok(lightAtDepth(d + 0.1) < lightAtDepth(d), `the light falls with depth at ${d}`);
  assert.equal(lightAtDepth(Infinity), 0);
  // method C through a window as wide as the room (3.75 m, the reference) gives about the distance in its middle
  const sp = box(6, 12);
  const c = daylightField(sp, { windows: [{ a: [0, 0], b: [3.75, 0], sill: 0.9, head: 2.25 }] });
  assert.equal(c.method, "sky");
  for (let y = 4; y < 36; y++)
    for (const x of [11, 12]) {
      const py = (y + 0.5) * (0.625 / 4);
      assert.ok(Math.abs(c.depth[y * c.nx + x] - py) < 0.05, `x ${x} y ${py}: ${c.depth[y * c.nx + x]}`);
    }
  // a narrower window lights less deep (method C counts its size; rule A does not)
  const narrow = daylightField(sp, { windows: [{ a: [1.25, 0], b: [2.5, 0], sill: 0.9, head: 2.25 }] });
  assert.ok(darkArea(narrow) > darkArea(c) + 2);
});

// ------------------------------------------------------------------------------------------------ the ramp --

// ten distinct steps standing in for the theme's r0 (good) to r9 (bad)
const STOPS: [number, number, number][] = Array.from({ length: 10 }, (_, k) => [200 - 10 * k, 100 + 5 * k, 20 * k]);

test("IN99 the field's colours: the shared good-to-bad gradient of every measure (perfBrush rampBlend), bright its good end, dim its bad end; AP62's own ramp gone", () => {
  assert.deepEqual(RAMP_SPAN, [-2.5, 3]);
  assert.deepEqual(rampRGB(3, STOPS), STOPS[0], "eight times the threshold's light: the good end");
  assert.deepEqual(rampRGB(9, STOPS), STOPS[0], "clamped bright");
  assert.deepEqual(rampRGB(-2.5, STOPS), STOPS[9], "a sixth: the bad end");
  assert.deepEqual(rampRGB(-Infinity, STOPS), STOPS[9], "no light: the bad end");
  for (const x of [-2, -1, 0, 0.7, 1.5, 2.9]) assert.deepEqual(rampRGB(x, STOPS), rampBlend(fieldT(x), STOPS), `${x}: the shared gradient's own blend`);
  let prev = -Infinity;
  for (let k = 0; k <= 55; k++) {
    const t = fieldT(3 - k / 10);
    assert.ok(t > prev, `dimmer is further along at ${3 - k / 10}`);
    prev = t;
  }
  assert.ok(Math.abs(fieldT(0) - 3 / 5.5) < 1e-12, "the threshold");
  // the legend's swatch is ui's ramp, oat (low, dim) to clay (high, bright)
  assert.equal(rampCss(), rampCssAll());
  assert.equal(rampCss(), `linear-gradient(90deg, ${MEASURE_RAMP.join(", ")})`);
  // the light at the threshold depth is the threshold; nearer brighter, farther dimmer
  assert.ok(Math.abs(lightLog2(3.75)) < 1e-12 && lightLog2(2) > 1.9 && lightLog2(5) < -1);
  assert.ok(Math.abs(lightLog2(4.4, 4.4)) < 1e-12, "the threshold follows the setting");
  assert.equal(lightLog2(Infinity), -Infinity);
  assert.deepEqual(legendWords(), { ramp: "bright to dim", hatch: "less light than 3.75 m from a full window" });
  assert.equal(legendWords(4.4).hatch, "less light than 4.4 m from a full window");
});

test("the image: a BMP of the padded field, each pixel the gradient's colour of its sub-point, centred on it", () => {
  const sp = box(3, 8);
  const f = daylightField(sp);
  const url = fieldImage(f, STOPS);
  assert.ok(url.startsWith("data:image/bmp;base64,"));
  const b = Buffer.from(url.slice(22), "base64");
  const w = b.readInt32LE(18);
  const h = b.readInt32LE(22);
  assert.deepEqual([b.toString("latin1", 0, 2), w, h, b.readUInt16LE(28)], ["BM", f.nx + 2, -(f.ny + 2), 24]);
  const row = (w * 3 + 3) & ~3;
  const px = (x: number, y: number) => {
    const o = 54 + y * row + x * 3;
    return [b[o + 2], b[o + 1], b[o]];
  };
  // sub-point (5, 20) of the field is pixel (6, 21) of the padded image
  assert.deepEqual(px(6, 21), rampRGB(lightLog2(f.depth[20 * f.nx + 5]), STOPS));
  // the padding takes the nearest light: the ring outside the bottom row is as bright as it
  assert.deepEqual(px(6, 0), px(6, 1));
  const bx = imageBox(f);
  const s = 0.625 / 4;
  assert.ok(Math.abs(bx.x + 1.5 * s - 0.5 * s) < 1e-12 && Math.abs(bx.w - (f.nx + 2) * s) < 1e-12, "pixel 1 centred on sub-point 0");
});

// ------------------------------------------------------------------------------------------------ the setting --

test("the setting daylight.depth_m: 3.75 by default (look.ts DAYLIGHT), 1.25 to 10 m, a bad value keeps the default; the hatch moves with it", () => {
  assert.equal(DAYLIGHT.depth, 3.75);
  assert.deepEqual(DEFAULT_SETTINGS.daylight, { depth: 3.75 });
  assert.deepEqual(settingsOf({ rev: 3, values: { "daylight.depth_m": 4.4 } }).daylight, { depth: 4.4 });
  for (const bad of [0.5, 12, "4", null]) {
    const s = settingsOf({ rev: 3, values: { "daylight.depth_m": bad } });
    assert.deepEqual([s.daylight.depth, s.bad.length], [3.75, 1], String(bad));
  }
  const f104 = spacesOf(GOLD.apartments.find((a) => a.id === "F1-04")!.drawing).find((s) => s.room === "l")!;
  const f = daylightField(f104);
  assert.ok(darkArea(f, 4.4) < darkArea(f, 3.75) - 2 && darkArea(f, 3.2) > darkArea(f, 3.75) + 2);
  assert.notEqual(drawnSpace(f104, 4.4).hatch, drawnSpace(f104, 3.75).hatch);
});

// ---------------------------------------------------------------------------------------- the layer and the plans --

const html = (el: ReactNode) => renderToString(el as Parameters<typeof renderToString>[0]);
const ctx: WallsCtx = {
  floors: [{ dy: 0, input: { contours: GOLD.contours, units: [] } }, { dy: 18.75, input: { contours: GOLD.contours, units: [] } }],
  look: { panel: 0.15, insulation: 0.12, cladding: 0.05 },
  widths: { door: 0.9, entrance: 1.0 },
};
const inCtx = (el: ReactNode) => html(createElement(WallsContext.Provider, { value: ctx }, el));
const apt = (id: string) => GOLD.apartments.find((a) => a.id === id)!;
const u = (px: number) => px / 40;

test("the gradient in the selected rooms: each space holding one drawn whole, its image clipped to its rooms, the hatch only where habitable and dark", () => {
  const d = apt("F1-04").drawing;
  assert.ok(gridOf(d).ox === 0 && gridOf(d).oy === 0, "the canvas's grid from 0");
  const all = inCtx(createElement(DaylightRooms, { d, dy: 0, rooms: new Set(d.rooms.map((r) => r.key)), u }));
  // every room: the living room with its Open kitchen, bedroom, children, hall, bathroom (5 spaces)
  assert.equal((all.match(/<image /g) ?? []).length, 5);
  assert.equal((all.match(/class="dl-dark"/g) ?? []).length, 3, "living room, bedroom and children hatched; the hall and the bathroom never");
  assert.ok(all.includes("data:image/bmp;base64,") && all.includes("clip-path=") && all.includes('patternTransform="rotate(45)"'));
  // one room: its space only; the Open kitchen brings the living room (one space)
  const kitchen = d.rooms.find((r) => r.type === "Open kitchen")!.key;
  const one = inCtx(createElement(DaylightRooms, { d, dy: 0, rooms: new Set([kitchen]), u }));
  assert.equal((one.match(/<image /g) ?? []).length, 1);
  assert.ok(one.includes('class="dl-space dark"'));
  // a bathroom alone: drawn (in the dim end, no window), never hatched
  const bath = d.rooms.find((r) => r.type === "Bathroom")!.key;
  const b = inCtx(createElement(DaylightRooms, { d, dy: 0, rooms: new Set([bath]), u }));
  assert.ok(b.includes('class="dl-space other"') && !b.includes("dl-dark"));
  assert.ok(!DAYLIGHT_ROOMS.has("Bathroom"));
  // floor 2 sits lower in the stack; nothing without a floor's contour or a room
  assert.ok(inCtx(createElement(DaylightRooms, { d: apt("F2-01").drawing, dy: 18.75, rooms: new Set(["a"]), u })).includes('transform="translate(0 18.75)"'));
  assert.equal(html(createElement(DaylightRooms, { d, dy: 0, rooms: new Set([kitchen]), u })), "");
  assert.equal(inCtx(createElement(DaylightRooms, { d, dy: 0, rooms: new Set<string>(), u })), "");
  // a loggia selected alone keeps its colour
  const f107 = apt("F1-07").drawing;
  assert.equal(inCtx(createElement(DaylightRooms, { d: f107, dy: 0, rooms: new Set([f107.rooms.find((r) => r.type === "Loggia")!.key]), u })), "");
});

/** A canvas's view with floors 1 and 2 of the golden file shown. */
const viewOf = (selection: LayerView["selection"], detail: Detail, depth = 3.75): LayerView => {
  const shown: CanvasModel["shown"] = Object.fromEntries(GOLD.apartments.map((a) => [a.id, { design: "x", drawing: a.drawing }]));
  const apartments = GOLD.apartments.map((a) => ({ id: a.id, floor: Number(a.id[1]), unitId: a.id }));
  const model = { layouts: [{ floor: 1 }, { floor: 2 }], offset: 18.75, apartments, shown, box: null } as unknown as CanvasModel;
  return { model, selection, detail, u, settings: { ...DEFAULT_SETTINGS, daylight: { depth } } } as unknown as LayerView;
};

test("the layer (AP62): nothing while the Daylight line is off, whatever is selected; turned on (expanded or pinned) the apartments it covers, every room, in its floor; nothing zoomed out", () => {
  const sel = (a: string, room: string | null = null) => ({ apartment: a, room: room ? { key: room, name: room } : null, design: null }) as LayerView["selection"][number];
  const allKeys = (id: string) => apt(id).drawing.rooms.map((r) => r.key).sort();
  resetOverlayLine();
  // off: a selected apartment or room alone shows nothing
  assert.equal(daylightLayer.render!(viewOf([], 1))!.rooms, undefined);
  assert.equal(daylightLayer.render!(viewOf([sel("F1-04")], 1))!.rooms, undefined);
  assert.equal(daylightLayer.render!(viewOf([sel("F2-06", "l")], 2))!.rooms, undefined);
  // another line turned on: still nothing
  setLine("walk-through-rooms");
  assert.equal(daylightLayer.render!(viewOf([sel("F1-04")], 1))!.rooms, undefined);
  // the Daylight line expanded: until the panel says a scope, the selection's apartments, every room of each
  setLine(DAYLIGHT_LINE);
  assert.equal(daylightLayer.render!(viewOf([sel("F1-04")], 0))!.rooms, undefined, "zoomed out: nothing");
  for (const level of [1, 2] as Detail[]) {
    const r = daylightLayer.render!(viewOf([sel("F1-04"), sel("F2-06", "l")], level))!.rooms!;
    assert.deepEqual(Object.keys(r).sort(), ["F1-04", "F2-06"]);
    const el = r["F2-06"] as ReactElement<{ dy: number; rooms: Set<string>; depth: number }>;
    assert.deepEqual([el.props.dy, [...el.props.rooms].sort(), el.props.depth], [18.75, allKeys("F2-06"), 3.75], "a room selected: its whole apartment");
  }
  assert.equal((daylightLayer.render!(viewOf([sel("F1-04")], 1, 4.4))!.rooms!["F1-04"] as ReactElement<{ depth: number }>).props.depth, 4.4);
  // nothing selected and no scope said: the building
  assert.deepEqual(Object.keys(daylightLayer.render!(viewOf([], 1))!.rooms!).sort(), GOLD.apartments.map((a) => a.id).sort());
  // the panel's scope: a floor or its apartments, whatever the canvas selects (this test's model counts the apartments'
  // floors from 1, the canvas from 0: the panel's floor 3 is this model's floor 2)
  setScope({ floor: 3 });
  assert.deepEqual(Object.keys(daylightLayer.render!(viewOf([sel("F1-04")], 1))!.rooms!).sort(), ["F2-01", "F2-03", "F2-06", "F2-07"]);
  setScope({ apartments: ["F1-05"] });
  assert.deepEqual(Object.keys(daylightLayer.render!(viewOf([], 1))!.rooms!), ["F1-05"]);
  // collapsed but pinned: still on; unpinned: off
  setLine(null);
  pinLine(DAYLIGHT_LINE);
  assert.deepEqual(Object.keys(daylightLayer.render!(viewOf([], 1))!.rooms!), ["F1-05"]);
  pinLine(null);
  assert.equal(daylightLayer.render!(viewOf([sel("F1-05")], 1))!.rooms, undefined);
  // the cover as the editor asks it
  const apts = GOLD.apartments.map((a) => ({ id: a.id, floor: Number(a.id[1]) - 1 }));
  assert.equal(daylightCover({ expanded: null, pinned: null, scope: null }, [sel("F1-04")], apts), null);
  assert.deepEqual([...daylightCover({ expanded: DAYLIGHT_LINE, pinned: null, scope: { floor: 1 } }, [], apts)!].sort(), ["F1-02", "F1-04", "F1-05", "F1-06", "F1-07"]);
  assert.deepEqual([...daylightCover({ expanded: null, pinned: DAYLIGHT_LINE, scope: null }, [sel("F2-07", "k")], apts)!], ["F2-07"]);
  assert.equal(daylightCover({ expanded: "check", pinned: DAYLIGHT_LINE, scope: null }, [], apts), null, "another row expanded hides the pinned one");
  resetOverlayLine();
  // the legend: one line, the ramp and the hatch at the threshold
  const leg = html(createElement(DaylightLegend, { depth: 4.4, shown: true }));
  assert.ok(leg.includes("daylight") && leg.includes("dim to bright") && leg.includes("less light than 4.4 m from a full window"), leg);
  assert.equal(html(createElement(DaylightLegend, {})), "", "no legend while no gradient is drawn");
});

test("the plan as drawn takes the gradient over its rooms' colours and under its furniture and walls (PlanBody over)", () => {
  const d = apt("F1-04").drawing;
  const s = html(createElement(PlanBody, { d, dy: 0, u, detail: 2, furniture: "M 0 0 L 1 1", walls: "thin", over: createElement("g", { id: "OVER" }) }));
  const room = s.lastIndexOf('class="dz-room"');
  const over = s.indexOf('id="OVER"');
  assert.ok(room >= 0 && over > room && s.indexOf("dz-furniture") > over && s.indexOf("dz-wall") > over);
  assert.ok(!html(createElement(PlanBody, { d, dy: 0, u, detail: 0, over: createElement("g", { id: "OVER" }) })).includes("OVER"), "zoomed out: no rooms, no gradient");
});

// --------------------------------------------------------------------- D2: method C through the windows (H156) --

/** The golden file of method C (fixtures/daylight/methodC_f1.json, from the H151 prototype's numbers): floor 1 with its
 *  10 hand-placed windows, per space of the three apartments with windows the sky at each cell centre, the lit windows,
 *  the dark sub-points and m²; the F1-05 studio's sky at every sub-point. */
type GoldC = {
  grid_m: number; n_sub: number; sill_m: number; head_m: number; ref_sky: number;
  windows: (Win & { apt: string })[];
  spaces: { apt: string; room: string; part: string; cells: [number, number][]; sky_centre: number[]; lit: [XY, XY][]; dark_sub: number; dark_m2: number; sky_sub?: number[] }[];
};
const GC = JSON.parse(readFileSync(path.join(here, "fixtures", "daylight", "methodC_f1.json"), "utf8")) as GoldC;
const HEIGHTS = { sill: 0.9, head: 2.25 };
const F1_WINS: LitWindow[] = GC.windows.map((w) => litOf(w, HEIGHTS));
/** The modules (one grid step each) of segments, as keys. */
const modulesOf = (segs: readonly [XY, XY][]): string[] =>
  segs.flatMap(([a, b]) => {
    const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.625);
    return Array.from({ length: n }, (_, k) => segKey([[a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n]]));
  }).sort();
const lightOfApt = (id: string, wins: readonly LitWindow[] = F1_WINS) => {
  const d = apt(id).drawing;
  const sps = spacesOf(d);
  return { d, sps, light: apartmentLight(d, sps, wins) };
};

test("D2 calibration: the threshold is the sky 3.75 m in front of the middle of the reference window (3.75 m wide, sill 0.90, head 2.25), the prototype's 1.79 %, and follows daylight.depth_m", () => {
  assert.ok(Math.abs(refSkyAt(3.75) - GC.ref_sky) < 1e-12, `${refSkyAt(3.75)} against the prototype's ${GC.ref_sky}`);
  assert.equal(Math.round(GC.ref_sky * 10000) / 100, 1.79);
  // a spot is hatched exactly when it sees less sky than the reference window gives at the threshold, at 3.75 m and at
  // RD4's sensitivities
  const { sps, light } = lightOfApt("F1-04");
  const l = sps.find((s) => s.room === "l")!;
  const f = daylightField(l, { windows: light!.get("l")! });
  for (const depth of [3.75, 4.375, 5.625]) {
    const ref = refSkyAt(depth);
    let n = 0;
    for (const v of f.depth) if (!Number.isNaN(v) && !(v <= depth + 1e-9)) n++;
    assert.equal(darkArea(f, depth), n * (0.625 / 4) ** 2);
    assert.ok(Math.abs(depthOfSky(ref) - depth) < 1e-9, `${depth}`);
  }
  assert.ok(darkArea(f, 4.375) < darkArea(f, 3.75) && darkArea(f, 3.75) < darkArea(f, 3.2), "a deeper threshold hatches less");
});

/** The prototype's lit windows of a space (its placed windows' modules and, as the prototype took them, its walls to a
 *  loggia), as method C's windows at the settings' heights: the golden of the method itself. */
const goldLit = (g: GoldC["spaces"][number]): LitWindow[] => g.lit.map(([a, b]) => ({ a, b, sill: 0.9, head: 2.25 }));
/** Is a segment a side between a room and the loggia of a plan? */
const onLoggiaOf = (d: Placed) => {
  const lg = d.rooms.filter((r) => r.type === "Loggia");
  return ([a, b]: [XY, XY]) => lg.some((r) => inRings([(a[0] + b[0]) / 2 + 0.01, (a[1] + b[1]) / 2 + 0.01], r.rings) || inRings([(a[0] + b[0]) / 2 - 0.01, (a[1] + b[1]) / 2 - 0.01], r.rings));
};

test("D2 golden: method C on floor 1 with the prototype's 10 windows equals the prototype: the lit windows (its glazed loggia walls too: a wall without a window is glazed, AP65), the sky at every cell centre, the dark sub-points; section 4's table within 0.05 m²", () => {
  let spaces = 0;
  let centres = 0;
  let loggiaModules = 0;
  for (const g of GC.spaces) {
    const { d, sps, light } = lightOfApt(g.apt);
    assert.ok(light, `${g.apt} has windows`);
    const sp = sps.find((s) => s.room === g.room)!;
    assert.deepEqual([sp.part, sp.cells.map(cellKey).sort()], [g.part, g.cells.map(cellKey).sort()], `${g.apt} ${g.room}: the space`);
    // its windows' modules exactly the prototype's: its placed windows and its walls without one glazed (on floor 1
    // only F1-07's living room has such a wall, its wall to the loggia, as the prototype glazed it; AP65)
    const onLoggia = onLoggiaOf(d);
    loggiaModules += modulesOf(g.lit).length - modulesOf(g.lit.filter((s) => !onLoggia(s))).length;
    // (a hall with no outside wall has no window on a wall of its own: rule A, which gives it no light either)
    if (light.get(g.room) === null) assert.deepEqual([g.lit.length, sp.windows.length], [0, 0], `${g.apt} ${g.room}: no window, no facade`);
    const own = light.get(g.room) ?? [];
    assert.deepEqual(modulesOf(own.map((w) => [w.a, w.b] as [XY, XY])), modulesOf(g.lit), `${g.apt} ${g.room}: its windows' modules and its glazed walls`);
    assert.ok(own.every((w) => w.sill === 0.9 && w.head === 2.25), `${g.apt} ${g.room}: the settings' heights`);
    // the method on the prototype's own windows: exactly its numbers
    const lit = goldLit(g);
    // the sky at every cell centre (one sub-point per cell side: the centre), as an equivalent depth
    const c = daylightField(sp, { windows: lit }, 1);
    const at = new Map(g.cells.map((x, k) => [cellKey(x), k]));
    for (const [i, j] of sp.cells) {
      const want = depthOfSky(g.sky_centre[at.get(`${i},${j}`)!]);
      const got = c.depth[(j - c.j0) * c.nx + (i - c.i0)];
      assert.ok((want === Infinity && got === Infinity) || Math.abs(want - got) < 1e-6, `${g.apt} ${g.room} cell ${i},${j}: ${got} m against ${want} m`);
      centres++;
    }
    // the dark sub-points, exactly the prototype's
    const f = daylightField(sp, { windows: lit });
    let dark = 0;
    for (const v of f.depth) if (!Number.isNaN(v) && !(v <= 3.75 + 1e-9)) dark++;
    assert.equal(dark, g.dark_sub, `${g.apt} ${g.room}: dark sub-points`);
    assert.ok(Math.abs(darkArea(f) - g.dark_m2) < 1e-4, `${g.apt} ${g.room}: ${darkArea(f)} m² against ${g.dark_m2} (written to 4 decimals)`);
    spaces++;
  }
  assert.deepEqual([spaces, centres, loggiaModules], [10, 523, 10], "the prototype glazed only F1-07's living room's 10 modules to its loggia");
  // every sub-point of the L-shaped studio of F1-05 (its back arm behind the bathroom's corner)
  const g = GC.spaces.find((s) => s.apt === "F1-05" && s.room === "s")!;
  const { sps, light } = lightOfApt("F1-05");
  assert.deepEqual(modulesOf(light!.get("s")!.map((w) => [w.a, w.b] as [XY, XY])), modulesOf(g.lit), "F1-05 has no loggia: its windows as the prototype's");
  const f = daylightField(sps.find((s) => s.room === "s")!, { windows: light!.get("s")! });
  let k = 0;
  for (const [i, j] of g.cells)
    for (let a = 0; a < 4; a++)
      for (let b = 0; b < 4; b++) {
        const want = depthOfSky(g.sky_sub![k++]);
        const got = f.depth[((j - f.j0) * 4 + b) * f.nx + (i - f.i0) * 4 + a];
        assert.ok((want === Infinity && got === Infinity) || Math.abs(want - got) < 1e-6, `sub-point ${k}: ${got} against ${want}`);
      }
  assert.equal(k, 72 * 16);
  // WINDOWS.md 4, the method C column (dark m² per space, rounded to 0.1)
  const m2 = (id: string, room: string) => GC.spaces.find((s) => s.apt === id && s.room === room)!.dark_m2;
  const table: [string, string, number][] = [["F1-04", "l", 23.6], ["F1-04", "b", 9.0], ["F1-04", "c", 6.9], ["F1-05", "s", 20.0], ["F1-07", "l", 2.3], ["F1-07", "b", 3.7], ["F1-07", "c", 4.9], ["F1-07", "d", 4.9]];
  for (const [id, room, want] of table) {
    const { sps: s2 } = lightOfApt(id);
    const got = darkArea(daylightField(s2.find((s) => s.room === room)!, { windows: goldLit(GC.spaces.find((s) => s.apt === id && s.room === room)!) }));
    assert.ok(Math.abs(got - want) < 0.05, `${id} ${room}: ${got} m² against the table's ${want}`);
    assert.ok(Math.abs(got - m2(id, room)) < 1e-4, `${id} ${room}: ${got} against ${m2(id, room)}`);
  }
  // the same table with the app's windows: equal everywhere, F1-07's living room too (its wall to the loggia glazed
  // again, AP65; 13.11 m² dark by its two windows alone before)
  for (const [id, room] of table) {
    const { sps: s2, light: l2 } = lightOfApt(id);
    const got = darkArea(daylightField(s2.find((s) => s.room === room)!, { windows: l2!.get(room)! }));
    assert.ok(Math.abs(got - m2(id, room)) < 1e-4, `${id} ${room}: ${got} against ${m2(id, room)}`);
  }
});

/** The dark m² of each habitable space of an apartment under `wins` (the fine field), by its room. */
const darkOfApt = (id: string, wins: readonly LitWindow[]) => {
  const { sps, light } = lightOfApt(id, wins);
  return Object.fromEntries(sps.filter((s) => s.part === "dark").map((s) => [s.room, Math.round(darkArea(daylightField(s, { windows: light?.get(s.room) ?? null })) * 100) / 100]));
};
const winsOf = (...ids: string[]) => F1_WINS.filter((_, k) => ids.includes(GC.windows[k].id));

test("D2 per wall (AP65): a space with no window on its walls keeps rule A exactly; one with a window takes method C through it and its other walls glazed; the golden numbers before and after", () => {
  // F1-02 and F1-06 have no window: rule A exactly as D1 (version 17), the Daylight line's own numbers
  for (const id of ["F1-02", "F1-06"]) {
    const { sps, light } = lightOfApt(id);
    assert.equal(light, null, `${id}: no window, the facade`);
    for (const sp of sps) assert.equal(daylightField(sp, { windows: null }).method, "facade");
  }
  assert.deepEqual([darkOfApt("F1-02", F1_WINS), darkOfApt("F1-06", F1_WINS)], [{ a: 14.06, b: 0 }, { s: 12.5 }]);
  // F1-04, a window on every outside wall of its rooms: by its windows exactly as before AP65 (nothing glazed); the hall
  // and the bathroom have no window on a wall of theirs: rule A
  const { d, sps, light } = lightOfApt("F1-04");
  assert.deepEqual(sps.map((s) => [s.room, light!.get(s.room) === null ? "facade" : light!.get(s.room)!.length]), [["b", 3], ["c", 2], ["h", "facade"], ["l", 4], ["t", "facade"]]);
  assert.deepEqual(darkOfApt("F1-04", F1_WINS), { b: 8.96, c: 6.93, l: 23.61 });
  // a habitable room whose window is taken away keeps its facade (rule A, 1.95 m² dark), not dark throughout as before
  // AP65 (13.67 m²); its neighbours keep their windows
  const c = sps.find((s) => s.room === "c")!;
  const noChildren = F1_WINS.filter((_, k) => GC.windows[k].id !== "W3");
  const l3 = apartmentLight(d, sps, noChildren)!;
  assert.equal(l3.get("c"), null);
  assert.equal(darkArea(daylightField(c, { windows: l3.get("c") })), darkArea(daylightField(c, {})));
  assert.deepEqual(darkOfApt("F1-04", noChildren), { b: 8.96, c: 1.95, l: 23.61 });
  // every window of F1-04 taken away: rule A everywhere; one window back on its children's room: that room by it
  const others = F1_WINS.filter((_, k) => GC.windows[k].apt !== "F1-04");
  assert.equal(apartmentLight(d, sps, others), null);
  const one = apartmentLight(d, sps, [...others, F1_WINS[2]])!;
  assert.deepEqual(sps.map((s) => one.get(s.room) === null), [true, false, true, true, true], "one window back: only its room by windows");
  // a window on another apartment's facade or off the floor does nothing here
  assert.equal(apartmentLight(d, sps, [{ a: [30, -10], b: [31.25, -10], sill: 0.9, head: 2.25 }]), null);
  // a window's own heights count: a French window (sill 0) lights deeper than the setting's
  const w1 = F1_WINS[0];
  const high = apartmentLight(d, sps, [w1])!.get("l")!;
  const french = apartmentLight(d, sps, [{ ...w1, sill: 0, head: 2.5 }])!.get("l")!;
  const l = sps.find((s) => s.room === "l")!;
  assert.ok(darkArea(daylightField(l, { windows: french })) < darkArea(daylightField(l, { windows: high })) - 1, "a French window lights deeper");
  // a wall without a window is glazed at the heights handed (the settings'), a placed window keeps its own
  const tall = apartmentLight(d, sps, noChildren, { sill: 0.5, head: 2.6 })!;
  assert.deepEqual(tall.get("b")!.map((w) => [w.sill, w.head]), [[0.9, 2.25], [0.9, 2.25], [0.9, 2.25]], "the bedroom: its window's modules only");
  // F1-07: one window on one wall (W8, the bedroom's east wall): before AP65 every other room went dark throughout; now
  // only the bedroom is by method C (W8 and its north wall glazed), the rest keeps its facade
  const before1 = { b: 8.69, c: 13.67, d: 13.67, l: 38.67 };
  const after1 = darkOfApt("F1-07", winsOf("W8"));
  assert.deepEqual(after1, { b: 2.25, c: 1.95, d: 1.95, l: 0.51 });
  assert.ok(after1.l < before1.l && after1.c < before1.c, "the rooms without a window lit by their facade again");
  const f7 = lightOfApt("F1-07", winsOf("W8"));
  assert.deepEqual(f7.sps.filter((s) => s.part === "dark").map((s) => [s.room, f7.light!.get(s.room) === null]), [["b", false], ["c", true], ["d", true], ["l", true]]);
  // F1-07 with its six windows (the H160 render): the living room behind its loggia lit through its two windows and its
  // wall to the loggia, glazed (2.34 m², H151's table: 2.3) instead of 13.11 m² dark
  assert.deepEqual(darkOfApt("F1-07", winsOf("W5", "W6", "W7", "W8", "W9", "W10")), { b: 3.74, c: 4.93, d: 4.93, l: 2.34 });
  // a window in front of the loggia lies on no room's wall: it lights no room and darkens none (the apartment's facade)
  const front = apartmentLight(f7.d, f7.sps, [{ a: [17.5, -10], b: [18.75, -10], sill: 0.9, head: 2.25 }]);
  assert.equal(front, null, "a window in front of the loggia: every space keeps its facade");
  const l7 = f7.sps.find((s) => s.room === "l")!;
  assert.equal(Math.round(darkArea(daylightField(l7, {})) * 100) / 100, 0.51, "the living room behind the loggia by its facade, its wall to the loggia among it");
  // a window on the living room's wall to the loggia (its back wall): that wall lets light in only through it, the
  // living room's other walls stay glazed
  const onLoggia = onLoggiaOf(f7.d);
  const loggia = f7.d.rooms.find((r) => r.type === "Loggia")!;
  const lgCells = new Set(cellsOfRings(loggia.rings, gridOf(f7.d)).map(([i, j]) => `${i},${j}`));
  const back = l7.cells.flatMap(([i, j]) => (lgCells.has(`${i},${j - 1}`) ? [[i * 0.625, j * 0.625] as XY] : [])).sort((p, q) => p[0] - q[0]);
  assert.ok(back.length >= 2, "the living room's wall to the loggia, on its south side");
  const bw: LitWindow = { a: back[0], b: [back[0][0] + 1.25, back[0][1]], sill: 0.9, head: 2.25 };
  const viaBack = apartmentLight(f7.d, f7.sps, [bw])!.get("l")!;
  // on the living room's wall to the loggia only the window's two modules; the open kitchen's own wall to the loggia (a
  // room of its own, its own wall) stays glazed, as the living room's other walls
  const kitchen = f7.d.rooms.find((r) => r.key === "e")!;
  const eCells = new Set(cellsOfRings(kitchen.rings, gridOf(f7.d)).map(([i, j]) => `${i},${j}`));
  const onL = (w: LitWindow) => Math.abs(w.a[1] - back[0][1]) < 1e-9 && Math.abs(w.b[1] - back[0][1]) < 1e-9;
  assert.deepEqual(modulesOf(viaBack.filter(onL).map((w) => [w.a, w.b] as [XY, XY])), modulesOf([[bw.a, bw.b]]), "on the living room's loggia wall only the window");
  const eLoggia = [...eCells].filter((c) => {
    const [i, j] = c.split(",").map(Number);
    return lgCells.has(`${i + 1},${j}`);
  }).length;
  assert.equal(eLoggia, 4, "the open kitchen's wall to the loggia, 2.5 m");
  assert.equal(modulesOf(viaBack.filter((w) => onLoggia([w.a, w.b])).map((w) => [w.a, w.b] as [XY, XY])).length, 2 + eLoggia, "and the kitchen's wall to the loggia, glazed");
  assert.ok(viaBack.length > 2, "and the living room's other walls glazed");
  const allGlazed = l7.windows.map(([a, b]) => ({ a, b, sill: 0.9, head: 2.25 }));
  assert.ok(darkArea(daylightField(l7, { windows: viaBack })) > darkArea(daylightField(l7, { windows: allGlazed })), "the loggia wall's glazing narrowed to one window: darker than every wall glazed");
  assert.equal(litKey(null), "facade");
  assert.equal(litKey([]), "none");
});

test("D2 live: while a change is live the coarse field (every 0.31 m, pieces 0.156 m) within 0.25 m² of the fine one; the fine one follows once it settles", async () => {
  for (const id of ["F1-04", "F1-05", "F1-07"]) {
    const { sps, light } = lightOfApt(id);
    for (const sp of sps.filter((s) => s.part === "dark" && light!.get(s.room))) {
      const lit = light!.get(sp.room)!;
      const fine = drawnSpace(sp, 3.75, lit, "fine");
      const live = drawnSpace(sp, 3.75, lit, "live");
      assert.deepEqual([fine.quality, live.quality, fine.method, live.method], ["fine", "live", "sky", "sky"]);
      assert.ok(Math.abs(fine.dark - live.dark) <= 0.25, `${id} ${sp.room}: ${live.dark} live against ${fine.dark} fine`);
    }
  }
  // a slot: drawn fine the first time; changed again within LIVE_MS (a drag) the coarse field and a fine one pending;
  // settled, the fine one from the cache
  const { sps, light } = lightOfApt("F1-04");
  const l = sps.find((s) => s.room === "l")!;
  const lit = light!.get("l")!;
  const moved = lit.map((w) => ({ ...w, a: [w.a[0] + 0.625, w.a[1]] as XY, b: [w.b[0] + 0.625, w.b[1]] as XY }));
  const moved2 = lit.map((w) => ({ ...w, a: [w.a[0] + 1.25, w.a[1]] as XY, b: [w.b[0] + 1.25, w.b[1]] as XY }));
  assert.ok(LIVE_MS >= 200 && FINE_BUDGET_MS > 0, "the live window and the budget");
  // nothing left from the plans drawn before, and a new task (a render's budget afresh)
  settleDaylight();
  await new Promise((ok) => setTimeout(ok, 0));
  assert.equal(liveSpace("t|l", l, 3.75, lit).quality, "fine");
  assert.equal(liveSpace("t|l", l, 3.75, moved).quality, "live", "a change right after another is live");
  assert.equal(daylightPending(), 1);
  assert.equal(liveSpace("t|l", l, 3.75, moved2).quality, "live");
  assert.equal(daylightPending(), 1, "the slot's newer change replaces the older");
  settleDaylight();
  assert.equal(daylightPending(), 0);
  assert.ok(cachedSpace(l, 3.75, moved2, "fine"), "the fine field of the last change cached");
  assert.equal(liveSpace("t|l", l, 3.75, moved2).quality, "fine");
  assert.equal(liveSpace("t|l", l, 3.75, lit).quality, "fine", "back where it was: from the cache");
});

/** The test project's building (the windows' golden file: contour -20..20 by -10..3.75 and its two cores). */
const BUILDING = (JSON.parse(readFileSync(path.join(here, "fixtures", "windows", "cases.json"), "utf8")) as { buildings: { building: BuildingLike }[] }).buildings[0].building;

test("D2 the live windows: the floor's windows of the open version with the settings' heights, the one being dragged at its live place, none of another version", () => {
  resetWindows();
  assert.deepEqual(floorWindows(1, HEIGHTS, "F|S1"), []);
  const wins: Win[] = GC.windows.map(({ apt: _a, ...w }) => ({ ...w }));
  wins[1] = { ...wins[1], sill_m: 0, head_m: 2.5 };
  setWindows({ key: "F|S1", folder: "F", subdivision: "S1", building: "B1", fixed: true, windows: wins, next: 11 });
  const f1 = floorWindows(1, HEIGHTS, "F|S1");
  assert.equal(f1.length, 10);
  assert.deepEqual(f1[0], { a: [-1.25, -10], b: [1.25, -10], sill: 0.9, head: 2.25 });
  assert.deepEqual([f1[1].sill, f1[1].head], [0, 2.5], "a window's own heights");
  assert.equal(floorWindows(1, HEIGHTS, "F|S1"), f1, "the same list while nothing changes");
  assert.deepEqual(floorWindows(2, HEIGHTS, "F|S1"), [], "floor 2 has none");
  assert.deepEqual(floorWindows(1, HEIGHTS, "F|S2"), [], "the windows of another version");
  // a new window being dragged out along the facade at y -10 (from x 7.5): in the list at its live place
  const K = 50;
  const view = {
    model: { layouts: [0, 1, 2].map((floor) => ({ floor, units: [], corridors: [] })), offset: 20, apartments: [], shown: {}, box: null },
    settings: DEFAULT_SETTINGS, subdivision: "S1", selection: [], tool: "select", size: { w: 1600, h: 1000 }, detail: 1, folder: "F",
    worldOf: (e: { clientX: number; clientY: number }) => ({ x: e.clientX / K, y: e.clientY / K }), toScreen: (p: { x: number; y: number }) => ({ x: p.x * K, y: p.y * K }),
    u: (px: number) => px / K, building: BUILDING, claimPress: () => undefined, setCursor: () => undefined,
  } as unknown as LayerView;
  const ptr = (x: number, y: number) => ({ clientX: x * K, clientY: y * K, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", shiftKey: false, preventDefault: () => undefined }) as unknown as Parameters<NonNullable<typeof windowsLayer.onPointerDown>>[0];
  windowsLayer.onPointerDown!(ptr(7.5, -10.1), view);
  windowsLayer.onPointerMove!(ptr(7.8, -10.1), view);
  windowsLayer.onPointerMove!(ptr(9.4, -10.1), view);
  assert.equal(windowsNow().drag?.kind, "place");
  const during = floorWindows(1, HEIGHTS, "F|S1");
  assert.equal(during.length, 11);
  assert.deepEqual(during[10], { a: [7.5, -10], b: [9.375, -10], sill: 0.9, head: 2.25 });
  windowsLayer.onPointerCancel!();
  assert.equal(floorWindows(1, HEIGHTS, "F|S1").length, 10);
  resetWindows();
});

test("D2 display: the rooms lit through a window say so (the legend, each hatched space's title), the rest keep their facade; the legend says walls without a placed window count as fully glazed; the layer hands each plan its floor", () => {
  const d = apt("F1-04").drawing;
  const all = new Set(d.rooms.map((r) => r.key));
  // drawn once (past a render's budget a space is drawn coarse first), settled, drawn again: every space fine
  const settled = (el: ReactNode) => {
    inCtx(el);
    settleDaylight();
    return inCtx(el);
  };
  const lit = settled(createElement(DaylightRooms, { d, dy: 0, rooms: all, u, windows: F1_WINS, heights: HEIGHTS }));
  assert.equal((lit.match(/data-quality="fine"/g) ?? []).length, 5);
  assert.equal((lit.match(/class="dl-space [a-z]+ windows"/g) ?? []).length, 3, "the living room, bedroom and children's room by their windows; the hall and the bathroom by their facade (AP65)");
  assert.ok(lit.includes("<title>dark 23.6 m² with your windows</title>") && lit.includes("<title>dark 9.0 m² with your windows</title>") && lit.includes("<title>dark 6.9 m² with your windows</title>"), lit.slice(0, 400));
  assert.equal((lit.match(/class="dl-dark"/g) ?? []).length, 3, "living room, bedroom, children hatched; the hall and the bathroom never");
  // the same plan with no windows: the facade (D1's numbers), no "with your windows"
  const facade = settled(createElement(DaylightRooms, { d, dy: 0, rooms: all, u, windows: [] }));
  assert.ok(!facade.includes("with your windows") && facade.includes("<title>dark 15.2 m²</title>"), facade.slice(0, 600));
  // F1-02 beside it has no window on its facade: the facade, though the floor has windows
  const f102 = settled(createElement(DaylightRooms, { d: apt("F1-02").drawing, dy: 0, rooms: new Set(apt("F1-02").drawing.rooms.map((r) => r.key)), u, windows: F1_WINS }));
  assert.ok(!f102.includes(" windows\"") && !f102.includes("with your windows"), "F1-02: the facade");
  // the legend's words
  assert.deepEqual([legendTitle(null), legendTitle("facade"), legendTitle("windows"), legendTitle("both")], ["daylight", "daylight", "daylight with your windows", "daylight with your windows"]);
  const leg = html(createElement(DaylightLegend, { shown: true, by: "windows" }));
  assert.ok(leg.includes("daylight with your windows") && leg.includes("less light than 3.75 m from a full window") && leg.includes("walls without a placed window count as fully glazed"), leg);
  assert.equal(GLAZED_WORDS, "walls without a placed window count as fully glazed");
  assert.ok(html(createElement(DaylightLegend, { shown: true, by: "facade" })).includes(GLAZED_WORDS), "said without windows too");
  // the layer hands each plan its floor as the windows count it (its layout's floor + 1; the canvas counts layouts from
  // 0, this test's model from 1)
  const sel = (a: string) => ({ apartment: a, room: null, design: null }) as LayerView["selection"][number];
  setLine(DAYLIGHT_LINE);
  const r = daylightLayer.render!(viewOf([sel("F1-04"), sel("F2-06")], 1))!.rooms!;
  resetOverlayLine();
  assert.deepEqual([(r["F1-04"] as ReactElement<{ floor: number }>).props.floor, (r["F2-06"] as ReactElement<{ floor: number }>).props.floor], [2, 3]);
});

// ------------------------------------------------------------------- H160: open kitchens, the line, the name --

/** A plan with its Open kitchen as the plan editor saves it (AP41, `LISTS_SAVED`): a Kitchen whose sides to its room
 *  are room lines; `walled` drops the room lines (a closed kitchen). */
const asEditorKitchen = (d: Placed, walled = false): Placed => {
  const out = { ...d, rooms: d.rooms.map((r) => (r.type === "Open kitchen" ? { ...r, type: "Kitchen" } : r)) } as Placed & { room_lines?: XY[][] };
  if (walled) out.room_lines = [];
  return out;
};

test("H160 open kitchens, rule A (golden): every open kitchen of floors 1 and 2 saved as the plan editor saves it (a Kitchen opened by room lines) is one space with its room, its cells, windows and every distance the tools'", () => {
  let kitchens = 0;
  let cells = 0;
  for (const a of GOLD.apartments) {
    const k = a.drawing.rooms.find((r) => r.type === "Open kitchen");
    if (!k) continue;
    kitchens++;
    const host = kitchenHosts(a.drawing)[k.key];
    assert.ok(host, `${a.id}: the Open kitchen opens onto a room`);
    const ed = asEditorKitchen(a.drawing);
    assert.deepEqual(kitchenHosts(ed), { [k.key]: host }, `${a.id}: the Kitchen opened by room lines opens onto the same room`);
    const mine = new Map(spacesOf(ed).map((s) => [s.room, s]));
    for (const g of a.spaces) {
      const s = mine.get(g.room)!;
      assert.deepEqual(s.rooms.slice(1).sort(), [...g.merged].sort(), `${a.id} ${g.room}: the kitchen counted with its room`);
      assert.deepEqual(s.cells.map(cellKey).sort(), g.cells.map(cellKey).sort());
      assert.deepEqual(winKeys(s.windows), winKeys(g.windows));
      const at = new Map(s.cells.map((x, i) => [cellKey(x), i]));
      const dist = cellDistances(s);
      g.cells.forEach((x, i) => {
        const v = dist[at.get(cellKey(x))!];
        const t = g.dist[i] === null ? Infinity : g.dist[i]!;
        assert.ok((t === Infinity && v === Infinity) || Math.abs(t - v) < 1e-6, `${a.id} ${g.room} ${cellKey(x)}: ${v} against the tools' ${t}`);
        cells++;
      });
    }
    // walled (no room line), the kitchen is a space of its own
    assert.deepEqual(kitchenHosts(asEditorKitchen(a.drawing, true)), {}, `${a.id}: a closed kitchen is no zone`);
    assert.ok(spacesOf(asEditorKitchen(a.drawing, true)).some((s) => s.room === k.key && s.rooms.length === 1));
  }
  const want = GOLD.apartments.filter((a) => a.drawing.rooms.some((r) => r.type === "Open kitchen")).reduce((n, a) => n + a.spaces.reduce((m, s) => m + s.cells.length, 0), 0);
  assert.deepEqual([kitchens, cells], [8, want], "8 open kitchens on floors 1 and 2, every cell of their apartments' spaces");
  assert.equal(want, 723 + 458, "floor 1's 723 cells and F2-03, F2-06 and F2-07's 458");
});

test("H160 open kitchens, method C (the architect's F1-05): the kitchen zone inside the studio, behind its facade window, is lit with the studio, not all hatched", () => {
  const d0 = apt("F1-05").drawing;
  const k = d0.rooms.find((r) => r.type === "Open kitchen")!;
  // a window on the facade in front of the kitchen zone (x 3.75 to 5.625 at y -10; the studio's strip lies between)
  const win: LitWindow = { a: [3.75, -10], b: [5.625, -10], sill: 0.9, head: 2.25 };
  const darkOf = (d: Placed) => {
    const sps = spacesOf(d);
    const light = apartmentLight(d, sps, [win])!;
    return sps.filter((s) => s.part === "dark").map((s) => ({ room: s.room, rooms: s.rooms, cells: s.cells, f: daylightField(s, { windows: light.get(s.room) ?? null }) }));
  };
  const kCells = new Set(cellsOfRings(k.rings, gridOf(d0)).map(cellKey));
  /** The dark share of the kitchen's own sub-points. */
  const kitchenDark = (x: { cells: [number, number][]; f: ReturnType<typeof daylightField> }) => {
    let n = 0;
    let dark = 0;
    const { f } = x;
    for (let y = 0; y < f.ny; y++)
      for (let xx = 0; xx < f.nx; xx++) {
        const v = f.depth[y * f.nx + xx];
        if (Number.isNaN(v)) continue;
        const c = `${f.i0 + Math.floor(xx / f.n)},${f.j0 + Math.floor(y / f.n)}`;
        if (!kCells.has(c)) continue;
        n++;
        if (!(v <= 3.75 + 1e-9)) dark++;
      }
    return { n, dark };
  };
  const fields: Float32Array[] = [];
  for (const [name, d] of [["Open kitchen", d0], ["the plan editor's Kitchen opened by room lines", asEditorKitchen(d0)]] as const) {
    const sp = darkOf(d);
    assert.equal(sp.length, 1, `${name}: one habitable space, the studio with its kitchen`);
    assert.deepEqual(sp[0].rooms.sort(), ["k", "s"]);
    const kd = kitchenDark(sp[0]);
    // the 1.875 m window lights the kitchen's front third (it lies 1.875 to 5 m behind the facade): 80 of its 240
    // sub-points lit, the rest past the threshold, as method C has it for a small window
    assert.deepEqual(kd, { n: kCells.size * 16, dark: 160 }, `${name}: the kitchen's sub-points past the threshold`);
    fields.push(sp[0].f.depth);
  }
  assert.deepEqual([...fields[1]], [...fields[0]], "the editor's open kitchen is lit exactly as the Open kitchen");
  // what the architect saw: the kitchen saved by the editor read as a space of its own, no window of its own: all hatched
  const walled = darkOf(asEditorKitchen(d0, true));
  const own = walled.find((s) => s.room === "k")!;
  assert.deepEqual(kitchenDark(own), { n: kCells.size * 16, dark: kCells.size * 16 }, "a kitchen counted alone behind the studio: dark throughout");
});

test("H160 the line's one view and its name: the Daylight line draws no dark cells and fades nothing for its focus; shown as Daylight, its id and values unchanged", () => {
  const item = (draw: string, extra: Record<string, unknown> = {}) => ({ draw, apartment: "F1-04", room: { key: "l", name: "Living room" }, kind: "warn", issue: 0, ...extra });
  const base = {
    line: DAYLIGHT_LINE, title: "Daylight", overlay: true, apartments: [], issues: [{ apartment: "F1-04" }], legend: "Daylight: 1 apartment", computing: 0, stale: 0, draft: null,
    items: [item("area", { rings: [[[0, 0], [1, 0], [1, 1]]], text: "15.2 m²", at: [0.5, 0.5], area_m2: 15.2 }), item("label", { text: "x", at: [0, 0], angle: 0 })],
    focus: [{ apartment: "F1-04", room: { key: "l", name: "Living room" } }],
  } as unknown as Overlay;
  const v = canvasOverlay(base);
  assert.deepEqual(v.items.map((x) => x.draw), ["label"], "the measure's dark cells not drawn over the gradient");
  assert.equal(v.legend, "Daylight: 1 apartment", "the legend chip stays");
  assert.equal(litUnitsOf(null, v), null, "nothing fades for the line's focus");
  assert.deepEqual(litUnitsOf([{ apartment: "F1-04", room: "l" }], v), [{ apartment: "F1-04", room: "l" }], "a hovered bar still lights its rooms");
  // every other line as it was
  const other = { ...base, line: "room-elongation" } as Overlay;
  assert.equal(canvasOverlay(other), other);
  // the lines ui's marks draw as the Archive does: their own lines, dots and entrance are left out, the rest stays
  const walk = { ...base, line: "walk-through-rooms", items: [...base.items, item("line", { points: [[0, 0], [1, 1]] }), item("node", { at: [0, 0] }), item("entrance", { at: [0, 0] })] } as Overlay;
  assert.deepEqual(canvasOverlay(walk).items.map((x) => x.draw), ["area", "label"]);
  assert.deepEqual(canvasOverlay(walk, false).items.length, 5, "as a second measure it keeps its own drawing");
  assert.deepEqual(litUnitsOf(null, other), [{ apartment: "F1-04", room: "l" }]);
  assert.equal(overlayOf({ ...base, focus: undefined, scope: { kind: "building", label: "", apartments: [] }, target: null, unit: "", tools: null } as never).focus.length, 0);
  // the name: the panel's row, the line that does not apply; the id and the briefs keep "daylight-depth" and "Dark area"
  assert.deepEqual([DAYLIGHT_LINE, DAYLIGHT_TITLE, SHOWN_TITLES[DAYLIGHT_LINE]], ["daylight-depth", "Daylight", "Daylight"]);
  assert.equal(shownTitle(DAYLIGHT_LINE, "Dark area."), "Daylight");
  assert.equal(shownTitle("walk-through-rooms", "Walk-through rooms."), "Walk-through rooms");
  assert.equal(daylightLayer.label, "Daylight");
  assert.ok(daylightLayer.title.startsWith("Daylight while its line"));
});

// R20 (review round 2, H284): a support standing in a window is its mullion: no light through its square.
test("R20: the light through a window leaves out a support standing in it (0.15 m), the rest as before", () => {
  const len = (ws: readonly LitWindow[]) => ws.reduce((s, w) => s + Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), 0);
  for (const id of [...new Set(GC.windows.map((w) => w.apt))]) {
    const a = { id };
    const d = apt(a.id).drawing;
    const sps = spacesOf(d);
    const base = apartmentLight(d, sps, F1_WINS);
    if (!base) continue;
    const room = [...base.entries()].find(([, ws]) => ws && ws.some((w) => F1_WINS.some((f) => Math.abs(f.a[1] - w.a[1]) < 1e-9 && Math.abs(f.b[1] - w.b[1]) < 1e-9 && Math.abs(f.a[1] - f.b[1]) < 1e-9)));
    if (!room) continue;
    const w = room[1]!.find((x) => Math.abs(x.a[1] - x.b[1]) < 1e-9 && F1_WINS.some((f) => Math.abs(f.a[1] - x.a[1]) < 1e-9 && Math.abs(f.a[1] - f.b[1]) < 1e-9))!;
    const sup: XY = [(w.a[0] + w.b[0]) / 2, w.a[1]];
    const cut = apartmentLight(d, sps, F1_WINS, HEIGHTS, undefined, [sup], 0.075)!;
    assert.ok(Math.abs(len(room[1]!) - len(cut.get(room[0])!) - 0.15) < 1e-9, `${a.id} ${room[0]}: 0.15 m less light`);
    for (const [k, ws] of base) if (k !== room[0] && ws) assert.equal(len(cut.get(k) ?? []), len(ws), `${k}: as before`);
    return;
  }
  assert.fail("no apartment with a placed window in the fixture");
});
