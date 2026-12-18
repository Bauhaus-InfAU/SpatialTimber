// Daylight as a gradient (WINDOWS.md sections 4, 5 and 7, steps D1 and D2; AP61, AP62; H152, H156, H160): pure
// functions on the drawing the page has of a plan (design/model.ts `Placed`, in the world metres of the canvas).
// - The daylight spaces as the tools form them (`stc.floorplan.tools.daylight_spaces`, the archive's `qual` family): a
//   habitable room or a separate kitchen ("dark", hatched past the threshold), an open kitchen zone counted with the
//   living room or studio it opens onto (`kitchenHosts`: an Open kitchen by the tools' rule, canvasDraw `planWalls`
//   openTo; and, H160, a kitchen whose side to the living room or studio is open, a room line of the plan editor (AP41:
//   "a kitchen opened to the living room is the open kitchen"), with the room it opens onto over the most open pieces),
//   a hall ("hall", lit by every facade run, never hatched); here also every other room of the plan ("other": a bathroom
//   or WC lit by its own facade, as the window model gives it a window there, never hatched); a loggia is outdoors and
//   has none.
// - Their light, rule A (today's daylight depth, RD4): from each spot the distance to the nearest point of a window it
//   sees inside its space (`metrics.visible_distance`: window points every G/4, ends included; the sight line inside the
//   closed union of the space's cells), the windows being the window model `wm1` (every straight facade run of the room
//   of at least 1.25 m; a hall's every run). The facade is a room's side to the outside of the building's contour or to
//   a loggia (an outdoor zone, `zones.prepare`). Equal to the tools on the golden file (tests/daylight.test.ts).
// - The field: per sub-point (n per cell side) the equivalent daylight depth in metres, the depth in front of a full
//   window (3.75 m wide, sill 0.90, head 2.25: the reference window of WINDOWS.md 4) at which a spot gets the same light;
//   rule A's value is the distance itself. Method C (the sky a spot sees through its room's windows; D2, WINDOWS.md 4)
//   gives its share of sky, turned into the same depth through the reference window's curve (`DaylightLight.windows`).
//   So one threshold (`daylight.depth_m`, 3.75) and one ramp for both: dark past the depth, the colour by the logarithm
//   of the light over the threshold's light.
// - Per wall (D2, AP65; `apartmentLight`; it was per apartment, AP61 open point 2): a room's outside wall is its straight
//   run along one outside side (the facade, or its wall to its own loggia); a wall with a placed window lets light in
//   only through its windows, a wall without one counts as glazed over its whole length at the settings' sill and head.
//   A space none of whose walls carries a window keeps rule A exactly (the archive's window model wm1: the same picture
//   and numbers as the Daylight line's, whatever the rest of its apartment has); a space with a window on one of its
//   walls takes method C through its windows and its other walls glazed (wm1's runs, a hall's every run), so placing one
//   window darkens only the room it is in. A window in front of a loggia lies on no room's wall and lights no room; a
//   loggia's side walls are no room's walls (AP62). Method C equals the H151 prototype on the golden file
//   (tests/daylight.test.ts, fixtures/daylight/methodC_f1.json).
// - What the canvas draws of it: the colour per sub-point (`rampRGB`, the shared good-to-bad gradient of every measure
//   since IN99, bright the good end and dim the bad end) as a small image (`fieldImage`, a BMP data URL, smoothed by the
//   browser and clipped to the room), and the dark area as smooth loops (`darkLoops`, marching squares on the field),
//   hatched; shown while the Design performance line Daylight (the measure `daylight-depth`, `DAYLIGHT_LINE`) is turned
//   on (AP62, ui/DaylightLayer.tsx). Nothing here changes a measure, a check or the archive (the line's number keeps
//   `qual`).
import { mullionParts } from "./mullion";
import type { Placed, XY } from "../design/model";
import { GRID_M, inRings, planWalls } from "./canvasDraw";
import type { DrawnLists } from "./canvasDraw";
import { DEFAULT_SETTINGS } from "./settings";
import { rampBlend, rampCssAll } from "./perfBrush";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";

/** The Design performance line whose turning on shows the gradient (the measure's id, unchanged: AP62), and the name it
 *  is shown by (it was "Dark area"; the server's `perfunits.SHOWN_TITLES`). */
export const DAYLIGHT_LINE = "daylight-depth";
export const DAYLIGHT_TITLE = "Daylight";

/** The fallback threshold (the setting `daylight.depth_m`, look.ts): the callers hand the value in use. */
const DAYLIGHT = DEFAULT_SETTINGS.daylight;

/** The rooms whose space is hatched past the threshold (metrics.py DAYLIGHT_ROOMS; a separate kitchen is one). */
export const DAYLIGHT_ROOMS: ReadonlySet<string> = new Set(["Living room", "Studio", "Bedroom", "Children", "Kitchen"]);      // not-text: room type ids
/** The hall (metrics.py HALL_ROOMS): lit by every facade run, never hatched. */
export const HALL_ROOMS: ReadonlySet<string> = new Set(["Corridor"]);
/** Outdoor zones: no light of their own; a room's side to one is facade (zones.py WALL_KIND, walls.ts OUTDOOR). */
export const OUTDOOR_ROOMS: ReadonlySet<string> = new Set(["Loggia"]);
/** A window of the model wm1 needs a straight facade run of 2 grids (1.25 m; rules.py FACADE_MIN_GRIDS). */
export const WINDOW_MIN_GRIDS = 2;

/** The reference window (WINDOWS.md 4): a full room width of 3.75 m, sill 0.90, head 2.25, the work plane at 0.80. */
export const REF_WINDOW = { width: 3.75, sill: 0.9, head: 2.25, plane: 0.8 } as const;

export type Part = "dark" | "hall" | "other";
/** A cell of the world grid: [i, j] spans origin + [i, i + 1] x [j, j + 1] grid steps. */
export type Cell = [number, number];
/** The world grid of a drawing: its step and an origin on its lines. */
export type Grid = { g: number; ox: number; oy: number };
/** A straight window [a, b] on the space's boundary, in world metres. */
export type Win = [XY, XY];

/** A daylight space: `room` the plan's key of its room (the host of a merged Open kitchen), `rooms` every room of the
 *  plan it covers, its cells and its windows (the light of rule A). */
export type DaylightSpace = { room: string; rooms: string[]; part: Part; cells: Cell[]; windows: Win[]; grid: Grid };

const EPS = 1e-6;
const mod = (a: number, m: number) => ((a % m) + m) % m;

/** The world grid of a drawing: its grid step and the origin of its rooms' corners (a multiple of the step from 0 on
 *  the canvas; kept general). */
export function gridOf(d: Placed): Grid {
  const g = d.grid_m || GRID_M;
  const p = d.rooms.find((r) => r.rings.length && r.rings[0].length)?.rings[0][0] ?? [0, 0];
  const ox = mod(p[0], g);
  const oy = mod(p[1], g);
  return { g, ox: ox > g - EPS ? 0 : ox, oy: oy > g - EPS ? 0 : oy };
}

const centre = (gr: Grid, i: number, j: number): XY => [gr.ox + (i + 0.5) * gr.g, gr.oy + (j + 0.5) * gr.g];
const ck = (i: number, j: number) => `${i},${j}`;

/** The cells of rings on the grid (a cell whose centre lies inside them). */
export function cellsOfRings(rings: XY[][], gr: Grid): Cell[] {
  const pts = rings.flat();
  if (!pts.length) return [];
  const i0 = Math.floor((Math.min(...pts.map((p) => p[0])) - gr.ox) / gr.g + EPS);
  const i1 = Math.ceil((Math.max(...pts.map((p) => p[0])) - gr.ox) / gr.g - EPS);
  const j0 = Math.floor((Math.min(...pts.map((p) => p[1])) - gr.oy) / gr.g + EPS);
  const j1 = Math.ceil((Math.max(...pts.map((p) => p[1])) - gr.oy) / gr.g - EPS);
  const out: Cell[] = [];
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) if (inRings(centre(gr, i, j), rings)) out.push([i, j]);
  return out;
}

/** The four sides of a cell and the step to its neighbour (S and N along the world's y). */
const SIDES: readonly [string, number, number][] = [["S", 0, -1], ["N", 0, 1], ["W", -1, 0], ["E", 1, 0]];

/**
 * The facade sides of a plan's rooms, as "i,j,S" keys of the world grid: a room's cell side whose neighbour cell is a
 * loggia of the plan (an outdoor zone: zones.prepare marks it facade), or lies in no room of the plan and outside the
 * building (`outside`, the contour of the floor: the briefs' facade, the world raster's side flags). Equal to the briefs'
 * facade on the golden file.
 */
export function facadeSides(d: Placed, outside: (p: XY) => boolean, gr: Grid = gridOf(d)): Set<string> {
  const owner = new Map<string, string>();
  const type = new Map(d.rooms.map((r) => [r.key, r.type]));
  const cells = new Map<string, Cell[]>();
  for (const r of d.rooms) {
    const cs = cellsOfRings(r.rings, gr);
    cells.set(r.key, cs);
    for (const [i, j] of cs) owner.set(ck(i, j), r.key);
  }
  const out = new Set<string>();
  for (const r of d.rooms) {
    if (OUTDOOR_ROOMS.has(r.type)) continue;
    for (const [i, j] of cells.get(r.key) ?? [])
      for (const [s, di, dj] of SIDES) {
        const o = owner.get(ck(i + di, j + dj));
        if (o === r.key) continue;
        if (o !== undefined ? OUTDOOR_ROOMS.has(type.get(o) ?? "") : outside(centre(gr, i + di, j + dj))) out.add(`${i},${j},${s}`);
      }
  }
  return out;
}

/** The straight facade runs of a set of cells (metrics.py `facade_segments`): per side and line the consecutive cell
 *  sides on the facade, each run [a, b] in world metres with its length in grids. */
export function facadeRuns(cells: readonly Cell[], facade: ReadonlySet<string>, gr: Grid): { seg: Win; grids: number }[] {
  const by = new Map<string, number[]>();
  for (const [i, j] of cells)
    for (const [s] of SIDES) {
      if (!facade.has(`${i},${j},${s}`)) continue;
      const k = s === "S" || s === "N" ? `${s}|${j + (s === "N" ? 1 : 0)}` : `${s}|${i + (s === "E" ? 1 : 0)}`;
      by.set(k, [...(by.get(k) ?? []), s === "S" || s === "N" ? i : j]);
    }
  const out: { seg: Win; grids: number }[] = [];
  for (const [k, ps0] of by) {
    const [s, l] = k.split("|");
    const line = Number(l);
    const ps = [...new Set(ps0)].sort((a, b) => a - b);
    let start = ps[0];
    let prev = ps[0];
    const flush = (a: number, b: number) => {
      const seg: Win = s === "S" || s === "N"
        ? [[gr.ox + a * gr.g, gr.oy + line * gr.g], [gr.ox + b * gr.g, gr.oy + line * gr.g]]
        : [[gr.ox + line * gr.g, gr.oy + a * gr.g], [gr.ox + line * gr.g, gr.oy + b * gr.g]];
      out.push({ seg, grids: b - a });
    };
    for (let x = 1; x <= ps.length; x++) {
      const p = ps[x];
      if (p === undefined || p !== prev + 1) {
        flush(start, prev + 1);
        if (p !== undefined) start = p;
      }
      if (p !== undefined) prev = p;
    }
  }
  return out;
}

/** The rooms an open kitchen zone can open onto (the tools' rule, canvasDraw OPEN_ONTO). */
const OPEN_ONTO: ReadonlySet<string> = new Set(["Living room", "Studio"]);      // not-text: room type ids
const mid3 = (x: number, y: number) => `${Math.round(x * 1000) / 1000},${Math.round(y * 1000) / 1000}`;

/**
 * The open kitchen zones of a plan and the room each is counted with (H160): an Open kitchen with the living room or
 * studio it opens onto by the tools' rule (canvasDraw `planWalls` openTo: the longest straight run of at least 2 cell
 * sides); a kitchen (or an Open kitchen that rule leaves alone) whose sides to a living room or studio are open, a room
 * line of the plan (the plan editor's open kitchen, AP41: a kitchen opened to the living room), with the room it shares
 * the most open sides with (ties: the first in key order). An Open kitchen opening onto none is null; a kitchen with no
 * open side is no zone (not listed).
 */
export function kitchenHosts(d: Placed & DrawnLists, gr: Grid = gridOf(d)): Record<string, string | null> {
  const openTo = planWalls(d).openTo;
  const g = gr.g;
  const lines = new Set<string>();
  for (const ln of d.room_lines ?? []) {
    if (!Array.isArray(ln) || ln.length !== 2) continue;
    const [a, b] = ln;
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / g));
    for (let k = 0; k < n; k++) lines.add(mid3(a[0] + ((b[0] - a[0]) * (k + 0.5)) / n, a[1] + ((b[1] - a[1]) * (k + 0.5)) / n));
  }
  const type = new Map(d.rooms.map((r) => [r.key, r.type]));
  const owner = new Map<string, string>();
  const cells = new Map<string, Cell[]>();
  for (const r of d.rooms) {
    const cs = cellsOfRings(r.rings, gr);
    cells.set(r.key, cs);
    for (const [i, j] of cs) owner.set(ck(i, j), r.key);
  }
  const out: Record<string, string | null> = {};
  for (const k of [...d.rooms].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
    if (k.type !== "Open kitchen" && k.type !== "Kitchen") continue;      // not-text: room type ids
    if (k.type === "Open kitchen" && openTo[k.key]) {      // not-text: a room type id
      out[k.key] = openTo[k.key];
      continue;
    }
    const n = new Map<string, number>();
    if (lines.size)
      for (const [i, j] of cells.get(k.key) ?? [])
        for (const [s, di, dj] of SIDES) {
          const o = owner.get(ck(i + di, j + dj));
          if (o === undefined || o === k.key || !OPEN_ONTO.has(type.get(o) ?? "")) continue;
          const x = gr.ox + (s === "W" ? i : s === "E" ? i + 1 : i + 0.5) * g;
          const y = gr.oy + (s === "S" ? j : s === "N" ? j + 1 : j + 0.5) * g;
          if (lines.has(mid3(x, y))) n.set(o, (n.get(o) ?? 0) + 1);
        }
    let best: string | null = null;
    for (const [o, c] of [...n].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) if (best === null || c > n.get(best)!) best = o;
    if (best !== null || k.type === "Open kitchen") out[k.key] = best;      // not-text: a room type id
  }
  return out;
}

/**
 * The daylight spaces of a plan (tools.daylight_spaces, plus the rooms the tools leave out as "other"): each habitable
 * room or separate kitchen with the open kitchen zones counted with it (`kitchenHosts`: their cells and their wm1
 * windows added), an Open kitchen opening onto none on its own, each hall with all its facade runs, each other room but
 * a loggia with its wm1 windows. In the plan's key order.
 */
export function daylightSpaces(d: Placed & DrawnLists, facade: ReadonlySet<string>, gr: Grid = gridOf(d)): DaylightSpace[] {
  const hosts = kitchenHosts(d, gr);
  const merged = new Map<string, string[]>();
  for (const [k, host] of Object.entries(hosts)) if (host) merged.set(host, [...(merged.get(host) ?? []), k]);
  const cellsOf = new Map(d.rooms.map((r) => [r.key, cellsOfRings(r.rings, gr)]));
  const wm1 = (cs: Cell[]) => facadeRuns(cs, facade, gr).filter((x) => x.grids >= WINDOW_MIN_GRIDS).map((x) => x.seg);
  const out: DaylightSpace[] = [];
  for (const r of [...d.rooms].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
    const t = r.type;
    if (OUTDOOR_ROOMS.has(t) || hosts[r.key]) continue;
    const cells = [...(cellsOf.get(r.key) ?? [])];
    const part: Part = DAYLIGHT_ROOMS.has(t) || t === "Open kitchen" ? "dark" : HALL_ROOMS.has(t) ? "hall" : "other";      // not-text: a room type id
    const windows = part === "hall" ? facadeRuns(cells, facade, gr).map((x) => x.seg) : wm1(cells);
    const rooms = [r.key];
    if (DAYLIGHT_ROOMS.has(t))
      for (const k of (merged.get(r.key) ?? []).sort()) {
        const cs = cellsOf.get(k) ?? [];
        cells.push(...cs);
        windows.push(...wm1(cs));
        rooms.push(k);
      }
    out.push({ room: r.key, rooms, part, cells, windows, grid: gr });
  }
  return out;
}

// ------------------------------------------------------------------------------------------- sight and distance --

/** A space prepared for many points: its cells as a set, whether it is a rectangle (every sight line inside), its
 *  window points of rule A (every G/4 along each window, ends included) in grid units from the origin. */
type Prepared = { has: Set<number>; rect: boolean; pts: Float64Array; g: number; ox: number; oy: number };
/** A cell as one small whole number (a V8 small integer, so the sets hash fast): cells within 8192 steps of the origin. */
const KEY = (i: number, j: number) => (i + 8192) * 16384 + (j + 8192);

function prepare(sp: DaylightSpace): Prepared {
  const { g, ox, oy } = sp.grid;
  const has = new Set(sp.cells.map(([i, j]) => KEY(i, j)));
  let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
  for (const [i, j] of sp.cells) {
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  const rect = has.size === (i1 - i0 + 1) * (j1 - j0 + 1);
  const pts: number[] = [];
  for (const [a, b] of sp.windows) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(L / (g / 4)));
    for (let k = 0; k <= n; k++) pts.push((a[0] + ((b[0] - a[0]) * k) / n - ox) / g, (a[1] + ((b[1] - a[1]) * k) / n - oy) / g);
  }
  return { has, rect, pts: Float64Array.from(pts), g, ox, oy };
}

/** Does the straight line from p to q (grid units) stay inside the closed union of the cells? An exact walk through
 *  the cells it crosses; through a grid corner it goes on into the diagonal cell (the corner itself is on the closure
 *  of the cell it leaves). The end lies on the space's boundary (a window point). */
function sees(has: Set<number>, px: number, py: number, qx: number, qy: number): boolean {
  const dx = qx - px;
  const dy = qy - py;
  let i = Math.floor(px);
  let j = Math.floor(py);
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  let tx = dx > 0 ? (i + 1 - px) / dx : dx < 0 ? (px - i) / -dx : Infinity;
  let ty = dy > 0 ? (j + 1 - py) / dy : dy < 0 ? (py - j) / -dy : Infinity;
  const ddx = dx !== 0 ? 1 / Math.abs(dx) : Infinity;
  const ddy = dy !== 0 ? 1 / Math.abs(dy) : Infinity;
  const E = 1e-9;
  for (let guard = 0; guard < 4000; guard++) {
    if (!has.has(KEY(i, j))) return false;
    const t = Math.min(tx, ty);
    if (t >= 1 - E) return true;
    if (Math.abs(tx - ty) < E) {
      i += sx;
      j += sy;
      tx += ddx;
      ty += ddy;
    } else if (tx < ty) {
      i += sx;
      tx += ddx;
    } else {
      j += sy;
      ty += ddy;
    }
  }
  return false;
}

/** Rule A at one point (grid units): metres to the nearest window point it sees, Infinity when it sees none. The
 *  nearest points are tried first, so a sight test is made only until one is seen. */
function distanceAt(P: Prepared, px: number, py: number, scratch: Float64Array): number {
  const m = P.pts.length / 2;
  if (!m) return Infinity;
  for (let k = 0; k < m; k++) {
    const ex = P.pts[2 * k] - px;
    const ey = P.pts[2 * k + 1] - py;
    scratch[k] = ex * ex + ey * ey;
  }
  if (P.rect) {
    let best = Infinity;
    for (let k = 0; k < m; k++) if (scratch[k] < best) best = scratch[k];
    return Math.sqrt(best) * P.g;
  }
  for (let left = m; left > 0; left--) {
    let kb = -1;
    let best = Infinity;
    for (let k = 0; k < m; k++) if (scratch[k] < best) {
      best = scratch[k];
      kb = k;
    }
    if (kb < 0) return Infinity;
    if (sees(P.has, px, py, P.pts[2 * kb], P.pts[2 * kb + 1])) return Math.sqrt(best) * P.g;
    scratch[kb] = Infinity;
  }
  return Infinity;
}

/** Rule A at each cell centre of a space, in the order of its cells (the tools' `dist`; Infinity: no window seen). */
export function cellDistances(sp: DaylightSpace): number[] {
  const P = prepare(sp);
  const scratch = new Float64Array(P.pts.length / 2);
  return sp.cells.map(([i, j]) => distanceAt(P, i + 0.5, j + 0.5, scratch));
}

/** The cells past the depth by the tools' own test (qual `_cm`, tools `_beyond`: the distance in centimetres rounded to
 *  2 decimals, beyond `depth` x 100 + 1e-6; no window seen is beyond). */
export function darkCells(sp: DaylightSpace, depth: number = DAYLIGHT.depth, dist: number[] = cellDistances(sp)): Cell[] {
  return sp.cells.filter((_, k) => {
    const v = dist[k];
    return !Number.isFinite(v) || Math.round(v * 100 * 100) / 100 > depth * 100 + 1e-6;
  });
}

// ----------------------------------------------------------------------------- method C and the reference window --

/** A window with its heights, for method C (D2): [a, b] on the space's boundary, sill and head in metres. */
export type LitWindow = { a: XY; b: XY; sill: number; head: number };

const a2 = (h: number) => (h - REF_WINDOW.plane) * (h - REF_WINDOW.plane);
/** The share of the sky a spot on the work plane sees through one window piece (plan angle `dphi`, distance squared
 *  `r2` to its middle), between sill and head: dphi (sin^2 head elevation - sin^2 sill elevation) / 2 pi. */
const skyPiece = (dphi: number, r2: number, sill: number, head: number) => {
  const top2 = a2(head);
  const bot2 = sill > REF_WINDOW.plane ? a2(sill) : 0;
  return (dphi * (top2 / (top2 + r2) - bot2 / (bot2 + r2))) / (2 * Math.PI);
};

/** The window pieces of method C, every G/`div` (8: 0.078 m, the prototype's; 4 while a change is live), in grid
 *  units: [x0, y0, x1, y1, mx, my, sill, head]. */
function pieces(wins: readonly LitWindow[], g: number, ox: number, oy: number, div = 8): Float64Array {
  const out: number[] = [];
  for (const w of wins) {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const n = Math.max(1, Math.round(L / (g / div)));
    for (let k = 0; k < n; k++) {
      const x0 = (w.a[0] + ((w.b[0] - w.a[0]) * k) / n - ox) / g;
      const y0 = (w.a[1] + ((w.b[1] - w.a[1]) * k) / n - oy) / g;
      const x1 = (w.a[0] + ((w.b[0] - w.a[0]) * (k + 1)) / n - ox) / g;
      const y1 = (w.a[1] + ((w.b[1] - w.a[1]) * (k + 1)) / n - oy) / g;
      out.push(x0, y0, x1, y1, (x0 + x1) / 2, (y0 + y1) / 2, w.sill, w.head);
    }
  }
  return Float64Array.from(out);
}

/** Method C at one point (grid units): the share of the sky it sees through the pieces, walls blocking (a piece counts
 *  when its middle is seen); a rectangle needs no sight test. */
function skyAtPrepared(has: Set<number> | null, pcs: Float64Array, g: number, px: number, py: number): number {
  let sky = 0;
  for (let k = 0; k < pcs.length; k += 8) {
    const mx = pcs[k + 4];
    const my = pcs[k + 5];
    if (has && !sees(has, px, py, mx, my)) continue;
    const ux = pcs[k] - px, uy = pcs[k + 1] - py, vx = pcs[k + 2] - px, vy = pcs[k + 3] - py;
    const dphi = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
    const r2 = ((mx - px) * (mx - px) + (my - py) * (my - py)) * g * g;
    sky += skyPiece(dphi, r2, pcs[k + 6], pcs[k + 7]);
  }
  return sky;
}

/** The sky in front of the middle of the reference window at a depth (metres; no wall in the way). */
export function refSkyAt(depth: number): number {
  const g = GRID_M;
  const w = REF_WINDOW.width;
  const pcs = pieces([{ a: [-w / 2, 0], b: [w / 2, 0], sill: REF_WINDOW.sill, head: REF_WINDOW.head }], g, 0, 0);
  return skyAtPrepared(null, pcs, g, 0, depth / g);
}

/** The reference window's curve: the sky every 0.025 m of depth up to 16 m (computed once), held at its peak nearer
 *  the window than about 0.2 m (right at the wall the sill hides the window: there the light is taken as the peak's, so
 *  the curve falls monotonically and a depth and a sky share map one to one). */
const CURVE_STEP = 0.025;
const CURVE_MAX = 16;
let curve: Float64Array | null = null;
function refCurve(): Float64Array {
  if (curve) return curve;
  const n = Math.round(CURVE_MAX / CURVE_STEP);
  const c = new Float64Array(n + 1);
  for (let k = 0; k <= n; k++) c[k] = refSkyAt(Math.max(k * CURVE_STEP, CURVE_STEP / 2));
  for (let k = n - 1; k >= 0; k--) c[k] = Math.max(c[k], c[k + 1]);
  curve = c;
  return c;
}

/** The light at an equivalent depth: the reference window's sky there (interpolated; beyond the curve falling as 1/d^2;
 *  none for an infinite depth). */
export function lightAtDepth(d: number): number {
  if (!Number.isFinite(d)) return 0;
  const c = refCurve();
  if (d <= 0) return c[0];
  const x = d / CURVE_STEP;
  const k = Math.floor(x);
  if (k >= c.length - 1) return c[c.length - 1] * (CURVE_MAX / d) ** 2;
  return c[k] + (c[k + 1] - c[k]) * (x - k);
}

/** The equivalent depth of a sky share (method C): where in front of the reference window the sky is the same (the
 *  curve falls monotonically); Infinity for no sky. */
export function depthOfSky(sky: number): number {
  if (!(sky > 0)) return Infinity;
  const c = refCurve();
  if (sky >= c[0]) return 0;
  let lo = 0;
  let hi = c.length - 1;
  if (sky < c[hi]) return CURVE_MAX * Math.sqrt(c[hi] / sky);
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (c[m] > sky) lo = m;
    else hi = m;
  }
  return (lo + (c[lo] - sky) / (c[lo] - c[hi])) * CURVE_STEP;
}

// -------------------------------------------------------------------------------- method C per wall (D2, AP65) --

/** Is the middle of [a, b] on the segment [p, q], the two along one line (EPS)? */
function onRun(a: XY, b: XY, [p, q]: Win): boolean {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  if (Math.abs(p[1] - q[1]) < EPS && Math.abs(a[1] - b[1]) < EPS)
    return Math.abs(my - p[1]) < EPS && mx > Math.min(p[0], q[0]) - EPS && mx < Math.max(p[0], q[0]) + EPS;
  if (Math.abs(p[0] - q[0]) < EPS && Math.abs(a[0] - b[0]) < EPS)
    return Math.abs(mx - p[0]) < EPS && my > Math.min(p[1], q[1]) - EPS && my < Math.max(p[1], q[1]) + EPS;
  return false;
}

/** The heights of a wall without a placed window (the settings `windows.sill_m`, `windows.head_m`). */
const GLAZED = { sill: DEFAULT_SETTINGS.windows.sill, head: DEFAULT_SETTINGS.windows.head };

/** Which light each space of an apartment takes, per wall (WINDOWS.md 4, AP65): `wins` the windows placed on its floor,
 *  in the floor's world metres with their sill and head; per space (by `room`) null when no module (one grid step) of
 *  them lies between a cell of the space and one outside it, so it keeps rule A from its facade exactly; else method C
 *  through its windows: those modules, and every one of its walls without one (`sp.windows`, the runs of wm1, a hall's
 *  every run) glazed over its whole length at `heights` (the settings' sill and head). A window in front of a loggia, on
 *  another apartment or off the floor lies on no wall of the space. Null for the whole apartment when no space has a
 *  window (every space by rule A). */
export function apartmentLight(
  d: Placed,
  spaces: readonly DaylightSpace[],
  wins: readonly LitWindow[],
  heights: { sill: number; head: number } = GLAZED,
  gr: Grid = spaces[0]?.grid ?? gridOf(d),
  supports?: readonly XY[],
  half = 0.075,
): Map<string, LitWindow[] | null> | null {
  if (!wins.length) return null;
  const { g, ox, oy } = gr;
  const owner = new Map<string, string>();
  for (const r of d.rooms) for (const [i, j] of cellsOfRings(r.rings, gr)) owner.set(ck(i, j), r.key);
  // the placed windows' modules on the apartment: each with the two cells it lies between
  const mods: { w: LitWindow; c: [string, string] }[] = [];
  for (const w of wins) {
    const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const n = Math.round(L / g);
    if (n < 1) continue;
    const h = Math.abs(w.a[1] - w.b[1]) < EPS;
    if (!h && Math.abs(w.a[0] - w.b[0]) >= EPS) continue;
    for (let k = 0; k < n; k++) {
      const a: XY = [w.a[0] + ((w.b[0] - w.a[0]) * k) / n, w.a[1] + ((w.b[1] - w.a[1]) * k) / n];
      const b: XY = [w.a[0] + ((w.b[0] - w.a[0]) * (k + 1)) / n, w.a[1] + ((w.b[1] - w.a[1]) * (k + 1)) / n];
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      const c: [string, string] = h
        ? [ck(Math.floor((mx - ox) / g), Math.round((my - oy) / g)), ck(Math.floor((mx - ox) / g), Math.round((my - oy) / g) - 1)]
        : [ck(Math.round((mx - ox) / g), Math.floor((my - oy) / g)), ck(Math.round((mx - ox) / g) - 1, Math.floor((my - oy) / g))];
      if (!(owner.has(c[0]) || owner.has(c[1]))) continue;
      // a support standing in the window is its mullion (R20, H284): no light through its square
      const ax = h ? "h" : "v";
      const at = h ? a[1] : a[0];
      const [u0, u1] = h ? [Math.min(a[0], b[0]), Math.max(a[0], b[0])] : [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
      for (const [p0, p1] of mullionParts(ax, at, u0, u1, supports, half)) {
        const pa: XY = h ? [p0, at] : [at, p0];
        const pb: XY = h ? [p1, at] : [at, p1];
        mods.push({ w: { a: pa, b: pb, sill: w.sill, head: w.head }, c });
      }
    }
  }
  if (!mods.length) return null;
  const out = new Map<string, LitWindow[] | null>();
  let any = false;
  for (const sp of spaces) {
    const mine = new Set(sp.cells.map(([i, j]) => ck(i, j)));
    const own = mods.filter((m) => mine.has(m.c[0]) !== mine.has(m.c[1])).map((m) => m.w);
    if (!own.length) {
      out.set(sp.room, null);
      continue;
    }
    any = true;
    const glazed = sp.windows
      .filter((run) => !own.some((m) => onRun(m.a, m.b, run)))
      .map(([a, b]) => ({ a, b, sill: heights.sill, head: heights.head }));
    out.set(sp.room, [...own, ...glazed]);
  }
  return any ? out : null;
}

/** A list of lit windows as a key (the drawing's cache). */
export const litKey = (lit: readonly LitWindow[] | null | undefined): string =>
  lit ? lit.map((w) => `${w.a[0]},${w.a[1]},${w.b[0]},${w.b[1]},${w.sill},${w.head}`).join(";") || "none" : "facade";

// ------------------------------------------------------------------------------------------------------ the field --

/** The light of a space: rule A from its own windows (D1; `windows` null or left out), or method C through `windows`
 *  (D2: `apartmentLight`, its placed windows and its other walls glazed; an empty list is no light at all). */
export type DaylightLight = { windows?: readonly LitWindow[] | null };

/** A space's field on its sub-points: `n` per cell side over the cells' box from cell [i0, j0], `nx` by `ny` values
 *  (x fastest, both along the world's axes); each the equivalent daylight depth in metres (Infinity: no light; NaN:
 *  outside the space). Sub-point (x, y) lies at origin + (i0 + (x + 0.5) / n, j0 + (y + 0.5) / n) grid steps. */
export type DaylightField = { grid: Grid; n: number; i0: number; j0: number; nx: number; ny: number; depth: Float32Array; method: "facade" | "sky" };

/** The field of a space (rule A, or method C with `light.windows`), `n` sub-points per cell side (4: every 0.156 m; 2,
 *  every 0.31 m, while a change is live, WINDOWS.md 4 "Speed"), method C's window pieces every G/`div`. */
export function daylightField(sp: DaylightSpace, light: DaylightLight = {}, n = 4, div = 8): DaylightField {
  const gr = sp.grid;
  let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
  for (const [i, j] of sp.cells) {
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  if (!sp.cells.length) return { grid: gr, n, i0: 0, j0: 0, nx: 0, ny: 0, depth: new Float32Array(0), method: "facade" };
  const nx = (i1 - i0 + 1) * n;
  const ny = (j1 - j0 + 1) * n;
  const out = new Float32Array(nx * ny).fill(NaN);
  const P = prepare(sp);
  const sky = light.windows ? pieces(light.windows, gr.g, gr.ox, gr.oy, div) : null;
  const scratch = new Float64Array(P.pts.length / 2);
  for (const [i, j] of sp.cells)
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        const px = i + (a + 0.5) / n;
        const py = j + (b + 0.5) / n;
        const v = sky ? depthOfSky(skyAtPrepared(P.rect ? null : P.has, sky, gr.g, px, py)) : distanceAt(P, px, py, scratch);
        out[((j - j0) * n + b) * nx + (i - i0) * n + a] = v;
      }
  return { grid: gr, n, i0, j0, nx, ny, depth: out, method: sky ? "sky" : "facade" };
}

/** The floor past the depth, in m²: the sub-points of the space beyond it (no light counts as beyond). */
export function darkArea(f: DaylightField, depth: number = DAYLIGHT.depth): number {
  let k = 0;
  for (const v of f.depth) if (!Number.isNaN(v) && !(v <= depth + 1e-9)) k++;
  return k * (f.grid.g / f.n) ** 2;
}

// ------------------------------------------------------------------------------------------------------- the ramp --

/** The field's span of light (WINDOWS.md 5): light over the threshold's light as log2, from very dim (a sixth) to bright
 *  (eight times). Its colours are the shared good-to-bad gradient of every measure (IN99, studio/perfBrush.ts): bright
 *  the gradient's good end, dim its bad end. */
export const RAMP_SPAN: readonly [number, number] = [-2.5, 3.0];

/** A light ratio's (log2) place on the shared gradient: 0 (good) at the bright end, 1 (bad) at the dim end, clamped; no
 *  light the bad end. */
export const fieldT = (l2: number): number => {
  const [lo, hi] = RAMP_SPAN;
  const x = Math.max(lo, Math.min(hi, Number.isNaN(l2) ? lo : l2));
  return (hi - x) / (hi - lo);
};

/** The steps of the shared gradient as RGB, r0 to r9 (perfBrush `RAMP_TOKENS`, read from the theme by the canvas). */
export type RampStops = readonly (readonly [number, number, number])[];

/** log2 of the light at an equivalent depth over the light at the threshold depth (0 at the threshold, below 0 dark). */
export const lightLog2 = (eq: number, depth: number = DAYLIGHT.depth): number => {
  const l = lightAtDepth(eq);
  return l > 0 ? Math.log2(l / lightAtDepth(depth)) : -Infinity;
};

/** The colour of a light ratio (log2) on the shared gradient (IN99): `stops` the gradient's steps. */
export const rampRGB = (l2: number, stops: RampStops): [number, number, number] => rampBlend(fieldT(l2), stops);

/** The legend's swatch: the shared gradient, bright (good) to dim (bad). */
export const rampCss = (): string => rampCssAll();

// --------------------------------------------------------------------------------------- the field as drawn --

/** The field with every sub-point outside the space given its nearest inside values (rings of 4-neighbours, as the
 *  prototype), and one ring more around the box: what is smoothed and contoured, so the edge of the room shows the
 *  room's own light. Values are equivalent depths, capped at `cap` metres (no light). [values, width, height]; the
 *  padded grid starts one sub-point before the field's. */
export function padded(f: DaylightField, cap = 40): { v: Float32Array; w: number; h: number } {
  const w = f.nx + 2;
  const h = f.ny + 2;
  let v = new Float32Array(w * h).fill(NaN);
  for (let y = 0; y < f.ny; y++)
    for (let x = 0; x < f.nx; x++) {
      const d = f.depth[y * f.nx + x];
      v[(y + 1) * w + x + 1] = Number.isNaN(d) ? NaN : Math.min(d, cap);
    }
  for (let pass = 0; pass < w + h; pass++) {
    let missing = 0;
    const nv = v.slice();
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (!Number.isNaN(v[k])) continue;
        let s = 0;
        let c = 0;
        if (x > 0 && !Number.isNaN(v[k - 1])) { s += v[k - 1]; c++; }
        if (x < w - 1 && !Number.isNaN(v[k + 1])) { s += v[k + 1]; c++; }
        if (y > 0 && !Number.isNaN(v[k - w])) { s += v[k - w]; c++; }
        if (y < h - 1 && !Number.isNaN(v[k + w])) { s += v[k + w]; c++; }
        if (c) nv[k] = s / c;
        else missing++;
      }
    v = nv;
    if (!missing) break;
  }
  return { v, w, h };
}

/** The world point of a sub-point of the padded grid (x, y from its corner). */
const padXY = (f: DaylightField, x: number, y: number): XY => [
  f.grid.ox + (f.i0 + (x - 0.5) / f.n) * f.grid.g,
  f.grid.oy + (f.j0 + (y - 0.5) / f.n) * f.grid.g,
];

/** The padded grid's box in world metres (where its image lies: each pixel centred on its sub-point). */
export function imageBox(f: DaylightField): { x: number; y: number; w: number; h: number } {
  const s = f.grid.g / f.n;
  const [x, y] = padXY(f, 0, 0);
  return { x: x - s / 2, y: y - s / 2, w: (f.nx + 2) * s, h: (f.ny + 2) * s };
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64(b: Uint8Array): string {
  let s = "";
  for (let k = 0; k < b.length; k += 3) {
    const x = (b[k] << 16) | ((b[k + 1] ?? 0) << 8) | (b[k + 2] ?? 0);
    s += B64[(x >> 18) & 63] + B64[(x >> 12) & 63] + (k + 1 < b.length ? B64[(x >> 6) & 63] : "=") + (k + 2 < b.length ? B64[x & 63] : "=");
  }
  return s;
}

/** The field's colours as an image (a 24-bit BMP data URL, the padded grid's pixels, row 0 at the box's top in the
 *  world's y): the browser smooths it between the sub-points when it is drawn larger. `stops` the shared gradient's
 *  steps (IN99), `depth` the threshold. */
export function fieldImage(f: DaylightField, stops: RampStops, depth: number = DAYLIGHT.depth): string {
  const { v, w, h } = padded(f);
  const row = (w * 3 + 3) & ~3;
  const size = 54 + row * h;
  const b = new Uint8Array(size);
  const dv = new DataView(b.buffer);
  b[0] = 0x42;
  b[1] = 0x4d;
  dv.setUint32(2, size, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, w, true);
  dv.setInt32(22, -h, true);   // top-down rows: row 0 first, as the world's y grows down the canvas
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, row * h, true);
  const ref = lightAtDepth(depth);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const e = v[y * w + x];
      const l = lightAtDepth(e);
      const [r, g, bl] = rampRGB(l > 0 && ref > 0 ? Math.log2(l / ref) : -Infinity, stops);
      const o = 54 + y * row + x * 3;
      b[o] = bl;
      b[o + 1] = g;
      b[o + 2] = r;
    }
  return `data:image/bmp;base64,${base64(b)}`;
}

/**
 * The dark area as smooth loops in world metres (marching squares on the padded field at the depth, the crossings
 * interpolated along each square's sides, a saddle split by its centre's value): the loops enclose where the field is
 * past `depth`; filled even-odd and clipped to the space's rooms they are its hatch. On a straight facade the line lies
 * exactly at the depth (the distance is linear across it).
 */
export function darkLoops(f: DaylightField, depth: number = DAYLIGHT.depth): XY[][] {
  const p = padded(f);
  // one more ring of light around the padded grid closes every loop
  const w = p.w + 2;
  const h = p.h + 2;
  const val = new Float32Array(w * h).fill(-1);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) val[(y + 1) * w + x + 1] = p.v[y * p.w + x] - depth;
  const at = (x: number, y: number) => val[y * w + x];
  const pt = (x: number, y: number): XY => padXY(f, x - 1, y - 1);
  // the crossing on a side: "h x y" between (x, y) and (x + 1, y); "v x y" between (x, y) and (x, y + 1)
  const cross = new Map<string, XY>();
  const crossing = (kind: "h" | "v", x: number, y: number): string => {
    const k = `${kind}${x},${y}`;
    if (!cross.has(k)) {
      const a = at(x, y);
      const b = kind === "h" ? at(x + 1, y) : at(x, y + 1);
      const t = Math.abs(a - b) < 1e-12 ? 0.5 : a / (a - b);
      const pa = pt(x, y);
      const pb = kind === "h" ? pt(x + 1, y) : pt(x, y + 1);
      cross.set(k, [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]);
    }
    return k;
  };
  const links = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    links.set(a, [...(links.get(a) ?? []), b]);
    links.set(b, [...(links.get(b) ?? []), a]);
  };
  const inside = (v: number) => v > 1e-9;
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const c0 = inside(at(x, y));
      const c1 = inside(at(x + 1, y));
      const c2 = inside(at(x + 1, y + 1));
      const c3 = inside(at(x, y + 1));
      const code = (c0 ? 1 : 0) | (c1 ? 2 : 0) | (c2 ? 4 : 0) | (c3 ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const S = () => crossing("h", x, y);
      const E = () => crossing("v", x + 1, y);
      const N = () => crossing("h", x, y + 1);
      const W = () => crossing("v", x, y);
      switch (code) {
        case 1: case 14: link(W(), S()); break;
        case 2: case 13: link(S(), E()); break;
        case 3: case 12: link(W(), E()); break;
        case 4: case 11: link(E(), N()); break;
        case 6: case 9: link(S(), N()); break;
        case 7: case 8: link(W(), N()); break;
        case 5: case 10: {
          const mid = inside((at(x, y) + at(x + 1, y) + at(x + 1, y + 1) + at(x, y + 1)) / 4);
          // code 5: corners 0 and 2 inside; joined through the centre when it is inside too
          if ((code === 5) === mid) {
            link(W(), N());
            link(S(), E());
          } else {
            link(W(), S());
            link(E(), N());
          }
          break;
        }
      }
    }
  const loops: XY[][] = [];
  const used = new Set<string>();
  for (const start of links.keys()) {
    if (used.has(start)) continue;
    const loop: XY[] = [];
    let prev = "";
    let cur = start;
    for (let guard = 0; guard < links.size + 2; guard++) {
      used.add(cur);
      loop.push(cross.get(cur)!);
      const next = (links.get(cur) ?? []).find((k) => k !== prev && !used.has(k)) ?? null;
      if (!next) break;
      prev = cur;
      cur = next;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

/** SVG path data of loops, shifted down by `dy`. */
export const loopsPathOf = (loops: readonly XY[][], dy = 0): string =>
  loops.map((l) => "M " + l.map(([x, y]) => `${Math.round(x * 10000) / 10000} ${Math.round((y + dy) * 10000) / 10000}`).join(" L ") + " Z").join(" ");

/** The legend's line (WINDOWS.md 5): the ramp, then what the hatch means at the threshold depth. */
export const legendWords = (depth: number = DAYLIGHT.depth): { ramp: string; hatch: string } => ({
  ramp: textsIn(CANVAS).daylightRampShort,
  hatch: textsIn(CANVAS).daylightHatch(depthText(depth)),
});

/** A depth as the legend writes it: 3.75, 4.4, 5 (no trailing zeros). */
export const depthText = (d: number): string => String(Math.round(d * 1000) / 1000);
