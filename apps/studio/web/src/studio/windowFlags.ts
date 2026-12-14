// The clash and the information flags of the windows on the facade (WINDOWS.md sections 2 and 7, step W2;
// AP34, AP58, AP61; H155): one pure function, `windowFlags`, the same as the server's
// `stc_studio.window_flags.flags` on one golden file both sides check (tests/fixtures/windows/flags.json,
// written by tests/integration/studio_fakes/windows_fixture.py). None blocks, none changes `valid`, a check, a
// measure or the tools' words: the canvas draws them (ui/WindowsLayer.tsx: the clash as a short red bar across the
// window at the wall, live while a window or a wall of the plan editor is dragged; the window's chip names its flags),
// the server answers them as `plan_flags` (the sheet, the designs list, the edit bar).
// The input is one floor in the world metres of the canvas (the windows' grid: index k is k * 0.625 m, origin 0): its
// windows, the settings' sill and head, its apartments (outline and the plan shown, or null), the braced bays across
// the gables as the frame draws them (studio/frame.ts) and the building's outline (`contour`, AP65: where a room's outside
// walls are). A cell is the grid square whose centre lies inside a ring
// (even-odd); the cell inside a window at position k is the building's cell behind that facade side. The flags, in this
// order (per window in the order given: its clashes along it, in front of a loggia, behind the gable bracing; then per
// apartment and habitable space in plan order):
// - `clash` (red): an interior wall meets the facade strictly inside the window: at a grid point between its ends the
//   two cells inside the facade lie in different apartments (or one in the public hall), or in two rooms of the plan
//   shown not joined by a room line nor an open kitchen zone opening onto its room, or a free-standing wall ends there; a
//   wall ending exactly at a window's end is fine, two windows touching are no clash. `at` the point on the facade line.
// - `loggia`: a cell inside the window lies in a loggia (open: the window lights no room; no automatic windows, AP62).
// - `gable`: the window overlaps a braced bay across a gable (a steel diagonal in front of it, AP58).
// - `wall` (H164, AP68): a window on a loggia's wall (`apartment`) whose inside lies outside the loggia's apartment (a
//   side wall to a neighbour, a core (`cores`) or the hall): placed by hand, shown and named, never refused.
// - `door` (H164, AP68): a door of the loggia's plan (`doors`) lies on the window; the next run of the automatic placement
//   cuts it back or removes it. A window on a loggia's wall counts only while its apartment's plan has that loggia.
// - Per wall (AP65, as the daylight): a room's outside wall is its straight run along one outside side (a cell side to
//   the outside of `contour`, or to a loggia of the plan); a wall with a placed window counts its windows only, a wall
//   of at least 2 modules (1.25 m, the archive's window model wm1) without one counts as glazed over its whole length at
//   the settings' sill and head.
// - `no_window`: a habitable space (living room, studio, bedroom, children's room, kitchen; an open kitchen zone counted
//   with the living room or studio it opens onto) of an apartment with windows has neither a window nor a wall without
//   one (no outside wall of 1.25 m: an inner room).
// - `eighth`: such a space's window area (width times head minus sill, its glazed walls' too) is below one eighth of its
//   floor (the rooms' `area_m2`): the model building code's rule (Musterbauordnung § 47 (2)).
// An open kitchen zone (H160): an Open kitchen with the living room or studio it shares the most cell sides with (at least
// 2), else, as a kitchen (type Kitchen) of the plan editor whose sides to a living room or studio are open (room lines,
// AP41), with the one it shares the most open sides with (at least 1; ties: the first in the plan's order).
// Not flagged: a window into a bathroom, WC or hall; a window behind a frame column; an apartment without windows.
import type { XY } from "../design/model";
import type { Side } from "./windows";

const G = 0.625;
const EPS = 1e-6;
const HABITABLE: ReadonlySet<string> = new Set(["Living room", "Studio", "Bedroom", "Children", "Kitchen"]);
const OPEN_KITCHEN = "Open kitchen";
const KITCHEN = "Kitchen";
const OPEN_ONTO: ReadonlySet<string> = new Set(["Living room", "Studio"]);
const LOGGIA = "Loggia";
/** How far out from the facade's line a gable bay may stand to count as in front of it, in metres. */
const GABLE_REACH = 1.0;
/** A wall without a placed window counts as glazed from this many modules on (1.25 m: wm1, rules.py FACADE_MIN_GRIDS). */
const WALL_MIN = 2;
/** The four sides of a cell as the windows name them, and the step to the neighbour across each. */
const SIDE_STEP: readonly [Side, number, number][] = [["S", 0, -1], ["N", 0, 1], ["W", -1, 0], ["E", 1, 0]];

/** A window as the flags read it (studio/windows.ts `Win`). */
export type FlagWin = { id: string; side: Side; line: number; from: number; to: number; sill_m?: number | null; head_m?: number | null; apartment?: string | null };
type FlagRoom = { key: string; type: string; name: string; area_m2?: number; rings: XY[][] };
/** The plan shown in an apartment (a placed drawing with its room lines and free-standing walls). */
export type FlagPlan = { rooms: readonly FlagRoom[]; room_lines?: readonly (readonly XY[])[]; free_walls?: readonly (readonly XY[])[]; doors?: readonly ({ a: XY; b: XY } | readonly XY[])[] };
export type FlagApt = { id: string; rings: XY[][]; plan: FlagPlan | null };
export type FlagsInput = { windows: readonly FlagWin[]; sill: number; head: number; apartments: readonly FlagApt[]; gables: readonly { a: XY; b: XY }[]; contour?: readonly (readonly XY[])[] | null; cores?: readonly (readonly XY[])[] | null; supports?: readonly XY[] | null };

/** The glass of module `pos` of window `w` in metres: the module less a support's square standing in it (R20, H284: a
 *  support in a window is its mullion; the server's `window_flags._module_glass`). */
function moduleGlass(w: FlagWin, pos: number, supports: readonly XY[] | null | undefined): number {
  const hz = w.side === "N" || w.side === "S";
  const at = w.line * G;
  const a = pos * G;
  const b = (pos + 1) * G;
  let cover = 0;
  for (const f of supports ?? []) {
    const perp = hz ? f[1] : f[0];
    const along = hz ? f[0] : f[1];
    if (Math.abs(perp - at) <= 1e-9) cover += Math.max(0, Math.min(b, along + 0.075) - Math.max(a, along - 0.075));
  }
  return Math.max(0, G - cover);
}
export type FlagKind = "clash" | "no_window" | "eighth" | "loggia" | "gable" | "wall" | "door";
export type WindowFlag = { kind: FlagKind; tone: "bad" | "info"; windows: string[]; apartments: string[]; room: string | null; at: XY | null; words: string };

/** Rounded half up, as the server rounds (math.floor(v * 10^k + 0.5) / 10^k). */
const rnd = (v: number, k = 4) => Math.floor(v * 10 ** k + 0.5) / 10 ** k;

/** Square metres with two decimals, rounded half up the same on both sides. */
export function m2(v: number): string {
  let c = Math.floor(v * 100 + 0.5);
  const s = c < 0 ? "-" : "";
  c = Math.abs(c);
  return `${s}${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;
}

export function inRingsXY(x: number, y: number, rings: readonly (readonly XY[])[] | null | undefined): boolean {
  let inside = false;
  for (const ring of rings ?? []) {
    const n = ring.length;
    for (let k = 0; k < n; k++) {
      const [x1, y1] = ring[k];
      const [x2, y2] = ring[(k + 1) % n];
      if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
    }
  }
  return inside;
}

const ck = (i: number, j: number) => `${i},${j}`;

/** The grid cells ("i,j") whose centre lies inside `rings`. */
export function cellsOf(rings: readonly (readonly XY[])[] | null | undefined): Set<string> {
  const pts = (rings ?? []).flat();
  const out = new Set<string>();
  if (!pts.length) return out;
  const i0 = Math.floor(Math.min(...pts.map((p) => p[0])) / G + EPS);
  const i1 = Math.ceil(Math.max(...pts.map((p) => p[0])) / G - EPS);
  const j0 = Math.floor(Math.min(...pts.map((p) => p[1])) / G + EPS);
  const j1 = Math.ceil(Math.max(...pts.map((p) => p[1])) / G - EPS);
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) if (inRingsXY((i + 0.5) * G, (j + 0.5) * G, rings)) out.add(ck(i, j));
  return out;
}

const isH = (side: Side) => side === "N" || side === "S";
const outSign = (side: Side) => (side === "S" || side === "W" ? -1 : 1);
const cellPt = (w: FlagWin, pos: number): XY => {
  const across = (w.line - outSign(w.side) * 0.5) * G;
  const along = (pos + 0.5) * G;
  return isH(w.side) ? [along, across] : [across, along];
};
const cellIJ = (w: FlagWin, pos: number): string => {
  const across = outSign(w.side) < 0 ? w.line : w.line - 1;
  return isH(w.side) ? ck(pos, across) : ck(across, pos);
};
const edgeMid = (w: FlagWin, k: number): XY => {
  const across = (w.line - outSign(w.side) * 0.5) * G;
  return isH(w.side) ? [k * G, across] : [across, k * G];
};
/** The cell on the window's outside (outside the building, or the loggia of a window on a loggia's wall). */
const outIJ = (w: FlagWin, pos: number): string => {
  const across = outSign(w.side) < 0 ? w.line - 1 : w.line;
  return isH(w.side) ? ck(pos, across) : ck(across, pos);
};
/** The grid sides doors lie on ([{a, b}] or [[a, b]] in world metres), as "h|line|pos" or "v|line|pos" (the server's
 *  `door_keys`). */
export function doorKeys(doors: readonly ({ a: XY; b: XY } | readonly XY[])[] | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const d of doors ?? []) {
    const [a, b] = Array.isArray(d) ? [d[0], d[1]] : [(d as { a: XY }).a, (d as { b: XY }).b];
    if (!a || !b) continue;
    if (Math.abs(a[1] - b[1]) < EPS) {
      const line = Math.round(a[1] / G);
      for (let k = Math.round(Math.min(a[0], b[0]) / G); k < Math.round(Math.max(a[0], b[0]) / G); k++) out.add(`h|${line}|${k}`);
    } else if (Math.abs(a[0] - b[0]) < EPS) {
      const line = Math.round(a[0] / G);
      for (let k = Math.round(Math.min(a[1], b[1]) / G); k < Math.round(Math.max(a[1], b[1]) / G); k++) out.add(`v|${line}|${k}`);
    }
  }
  return out;
}
const facadePt = (w: FlagWin, k: number): XY => (isH(w.side) ? [rnd(k * G), rnd(w.line * G)] : [rnd(w.line * G), rnd(k * G)]);

function onSeg(p: XY, a: readonly number[], b: readonly number[]): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L < EPS * EPS ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)) < EPS;
}

const NB: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

class Plan {
  rooms: FlagRoom[];
  lines: (readonly XY[])[];
  free: (readonly XY[])[];
  cells = new Map<string, Set<string>>();
  host = new Map<string, string | null>();
  doors: Set<string>;
  constructor(p: FlagPlan) {
    this.doors = doorKeys(p.doors);
    this.rooms = (p.rooms ?? []).filter((r) => r && typeof r === "object");
    this.lines = (p.room_lines ?? []).filter((l) => Array.isArray(l) && l.length === 2);
    this.free = (p.free_walls ?? []).filter((l) => Array.isArray(l) && l.length === 2);
    for (const r of this.rooms) this.cells.set(r.key, cellsOf(r.rings));
    for (const k of this.rooms) {
      if (k.type !== OPEN_KITCHEN && k.type !== KITCHEN) continue;
      let best: string | null = null;
      if (k.type === OPEN_KITCHEN) {
        let nBest = 1;
        for (const o of this.rooms) {
          if (o.key === k.key || !OPEN_ONTO.has(o.type)) continue;
          const oc = this.cells.get(o.key)!;
          let n = 0;
          for (const c of this.cells.get(k.key)!) {
            const [i, j] = c.split(",").map(Number);
            for (const d of NB) if (oc.has(ck(i + d[0], j + d[1]))) n++;
          }
          if (n > nBest) [best, nBest] = [o.key, n];
        }
      }
      if (best === null) best = this.openHost(k);
      if (best !== null || k.type === OPEN_KITCHEN) this.host.set(k.key, best);
    }
  }
  /** The living room or studio a kitchen shares the most open sides (room lines) with, null when it has none. */
  openHost(k: FlagRoom): string | null {
    if (!this.lines.length) return null;
    let best: string | null = null;
    let nBest = 0;
    for (const o of this.rooms) {
      if (o.key === k.key || !OPEN_ONTO.has(o.type)) continue;
      const oc = this.cells.get(o.key)!;
      let n = 0;
      for (const c of this.cells.get(k.key)!) {
        const [i, j] = c.split(",").map(Number);
        for (const d of NB) {
          if (!oc.has(ck(i + d[0], j + d[1]))) continue;
          const mid: XY = [(i + 0.5 + d[0] * 0.5) * G, (j + 0.5 + d[1] * 0.5) * G];
          if (this.lines.some((ln) => onSeg(mid, ln[0], ln[1]))) n++;
        }
      }
      if (n > nBest) [best, nBest] = [o.key, n];
    }
    return best;
  }
  roomAt(p: XY): FlagRoom | null {
    return this.rooms.find((r) => inRingsXY(p[0], p[1], r.rings)) ?? null;
  }
  opens(a: FlagRoom, b: FlagRoom): boolean {
    return this.host.get(a.key) === b.key || this.host.get(b.key) === a.key;
  }
}

const heightOf = (w: FlagWin, sill: number, head: number) => Math.max(0, (w.head_m ?? head) - (w.sill_m ?? sill));

/** The outside walls of a room (AP65): its cell sides to a loggia of the plan or to the outside of `contour` (none
 *  without a contour), as straight runs (per side and line the consecutive positions), each a list of side keys
 *  "i,j,S". */
function wallsOf(pl: Plan, r: FlagRoom, contour: readonly (readonly XY[])[]): string[][] {
  const mine = pl.cells.get(r.key)!;
  const by = new Map<string, [number, string][]>();
  for (const c of mine) {
    const [i, j] = c.split(",").map(Number);
    for (const [s, di, dj] of SIDE_STEP) {
      const n = ck(i + di, j + dj);
      if (mine.has(n)) continue;
      const o = pl.rooms.find((q) => pl.cells.get(q.key)!.has(n));
      const out = o ? o.type === LOGGIA : contour.length > 0 && !inRingsXY((i + di + 0.5) * G, (j + dj + 0.5) * G, contour);
      if (!out) continue;
      const k = isH(s) ? `${s}|${j}` : `${s}|${i}`;
      const pos = isH(s) ? i : j;
      by.set(k, [...(by.get(k) ?? []), [pos, `${c},${s}`]]);
    }
  }
  const runs: string[][] = [];
  for (const ps of by.values()) {
    ps.sort((a, b) => a[0] - b[0]);
    let run: string[] = [];
    let prev = NaN;
    for (const [pos, key] of ps) {
      if (pos !== prev + 1 && run.length) {
        runs.push(run);
        run = [];
      }
      run.push(key);
      prev = pos;
    }
    if (run.length) runs.push(run);
  }
  return runs;
}

/** The flags of one floor (see the text above), the server's `window_flags.flags`. */
export function windowFlags(inp: FlagsInput): WindowFlag[] {
  let wins = (inp.windows ?? []).filter((w) => w && typeof w === "object");
  const sill = Number(inp.sill ?? 0.9);
  const head = Number(inp.head ?? 2.25);
  const apts = (inp.apartments ?? []).filter((a) => a && typeof a === "object");
  const plans = new Map<string, Plan>();
  for (const a of apts) if (a.plan && typeof a.plan === "object") plans.set(a.id, new Plan(a.plan));
  const gables = (inp.gables ?? []).filter((g) => g && typeof g === "object");
  const contour = (inp.contour ?? []).filter((r) => Array.isArray(r));
  const cores = (inp.cores ?? []).filter((r) => Array.isArray(r));
  const out: WindowFlag[] = [];
  // a window on a loggia's wall (AP67, AP68) counts while the plan shown has that loggia under its every module
  const loggiaOf = (w: FlagWin): FlagRoom | null => {
    const pl = w.apartment ? plans.get(w.apartment) : undefined;
    if (!pl) return null;
    let first: FlagRoom | null = null;
    for (let pos = w.from; pos < w.to; pos++) {
      const c = outIJ(w, pos);
      const r = pl.rooms.find((q) => q.type === LOGGIA && pl.cells.get(q.key)!.has(c)) ?? null;
      if (!r) return null;
      first = first ?? r;
    }
    return first;
  };
  wins = wins.filter((w) => !w.apartment || loggiaOf(w));
  const flag = (kind: FlagKind, tone: "bad" | "info", windows: string[], apartments: string[], room: string | null, at: XY | null, words: string) =>
    out.push({ kind, tone, windows, apartments, room, at, words });
  const aptAt = (p: XY) => apts.find((a) => inRingsXY(p[0], p[1], a.rings)) ?? null;

  type Behind = { a: FlagApt | null; r: FlagRoom | null };
  const behind = new Map<string, Behind[]>();
  for (const w of wins) {
    const cells: Behind[] = [];
    for (let pos = w.from; pos < w.to; pos++) {
      const p = cellPt(w, pos);
      const a = aptAt(p);
      const pl = a ? plans.get(a.id) : undefined;
      cells.push({ a, r: pl ? pl.roomAt(p) : null });
    }
    behind.set(w.id, cells);
  }
  for (const w of wins) {
    const wid = w.id;
    const cells = behind.get(wid)!;
    for (let k = w.from + 1; k < w.to; k++) {
      const { a: a0, r: r0 } = cells[k - 1 - w.from];
      const { a: a1, r: r1 } = cells[k - w.from];
      const at = facadePt(w, k);
      if ((a0?.id ?? null) !== (a1?.id ?? null)) {
        const names = ([[a0, k - 1], [a1, k]] as const).map(([a, q]) => {
          if (a) return a.id;
          const p = cellPt(w, q);
          return cores.length && inRingsXY(p[0], p[1], cores) ? "a core" : "the hall";
        });
        flag("clash", "bad", [wid], [a0, a1].filter((a): a is FlagApt => !!a).map((a) => a.id), null, at, `the wall between ${names[0]} and ${names[1]} ends in ${wid}`);
        continue;
      }
      const pl = a0 ? plans.get(a0.id) : undefined;
      if (!pl || !r0 || !r1) continue;
      const mid = edgeMid(w, k);
      if (r0.key !== r1.key) {
        if (pl.opens(r0, r1) || pl.lines.some((ln) => onSeg(mid, ln[0], ln[1]))) continue;
        flag("clash", "bad", [wid], [a0!.id], null, at, `the wall between ${r0.name} and ${r1.name} ends in ${wid}`);
      } else if (pl.free.some((ln) => onSeg(mid, ln[0], ln[1]))) flag("clash", "bad", [wid], [a0!.id], null, at, `a free-standing wall in ${r0.name} ends in ${wid}`);
    }
    const on: string[] = [];
    for (const c of cells) if (c.a && !on.includes(c.a.id)) on.push(c.a.id);
    if (cells.some((c) => c.r?.type === LOGGIA))
      flag("loggia", "info", [wid], on, null, null, `${wid} lies in front of the loggia, which is open: it lights no room`);
    const lo = w.from * G;
    const hi = w.to * G;
    const line = w.line * G;
    const c = outSign(w.side);
    const [ax, ac] = isH(w.side) ? [0, 1] : [1, 0];
    for (const g of gables) {
      const { a, b } = g;
      if (Math.abs(a[ac] - b[ac]) > EPS) continue;
      const outM = (a[ac] - line) * c;
      if (outM < -EPS || outM > GABLE_REACH) continue;
      if (Math.min(Math.max(a[ax], b[ax]), hi) - Math.max(Math.min(a[ax], b[ax]), lo) > EPS) {
        flag("gable", "info", [wid], on, null, null, `${wid} lies behind the gable bracing (a steel diagonal in front of it)`);
        break;
      }
    }
    const apt = w.apartment;
    if (apt) {
      // by hand on a loggia's side wall (AP68): shown, and named
      const names: string[] = [];
      cells.forEach((x, n) => {
        if (x.a && x.a.id === apt) return;
        const p = cellPt(w, w.from + n);
        const nm = x.a ? x.a.id : cores.length && inRingsXY(p[0], p[1], cores) ? "a core" : "the hall";
        if (!names.includes(nm)) names.push(nm);
      });
      if (names.length)
        flag("wall", "info", [wid], [apt, ...names.filter((n) => on.includes(n))], null, null, `${wid} lies on the wall between the loggia of ${apt} and ${names.join(" and ")}`);
      const pl = plans.get(apt)!;
      const ax = isH(w.side) ? "h" : "v";
      let door = false;
      for (let k = w.from; k < w.to; k++) if (pl.doors.has(`${ax}|${w.line}|${k}`)) door = true;
      if (door) flag("door", "info", [wid], [apt], null, null, `a door to the loggia of ${apt} takes part of ${wid}: it is cut back to the part beside the door, or removed, when the plan is saved`);
    }
  }

  for (const a of apts) {
    const pl = plans.get(a.id);
    if (!pl) continue;
    const mine = wins.filter((w) => behind.get(w.id)!.some((x) => x.a?.id === a.id));
    if (!mine.length) continue;
    const spaces: { host: FlagRoom; rooms: FlagRoom[] }[] = [];
    const idx = new Map<string, number>();
    for (const r of pl.rooms)
      if ((HABITABLE.has(r.type) || r.type === OPEN_KITCHEN) && !pl.host.get(r.key)) {
        idx.set(r.key, spaces.length);
        spaces.push({ host: r, rooms: [r] });
      }
    for (const r of pl.rooms) {
      const hk = r.type === OPEN_KITCHEN || r.type === KITCHEN ? pl.host.get(r.key) : null;
      if (hk && idx.has(hk)) spaces[idx.get(hk)!].rooms.push(r);
    }
    for (const { host, rooms } of spaces) {
      const cells = new Set<string>();
      for (const r of rooms) for (const x of pl.cells.get(r.key)!) cells.add(x);
      const floor = rooms.reduce((s, r) => s + Number(r.area_m2 ?? 0), 0);
      let glass = 0;
      const lit: string[] = [];
      const placed = new Set<string>();
      for (const w of mine) {
        let n = 0;
        for (let pos = w.from; pos < w.to; pos++)
          if (cells.has(cellIJ(w, pos))) {
            n++;
            placed.add(`${cellIJ(w, pos)},${w.side}`);
            glass += moduleGlass(w, pos, inp.supports) * heightOf(w, sill, head);
          }
        if (n) lit.push(w.id);
      }
      // its walls without a placed window, glazed (AP65)
      let glazed = 0;
      for (const r of rooms)
        for (const run of wallsOf(pl, r, contour)) if (run.length >= WALL_MIN && !run.some((k) => placed.has(k))) glazed += run.length;
      glass += glazed * G * Math.max(0, head - sill);
      if (!lit.length && !glazed) flag("no_window", "info", [], [a.id], host.key, null, `${host.name} has no window`);
      else if (glass < floor / 8 - 1e-9)
        flag("eighth", "info", lit, [a.id], host.key, null, `${host.name} has ${m2(glass)} m² of window for ${m2(floor)} m² of floor, less than one eighth`);
    }
  }
  return out;
}

/** The flags that name a window (its chip). */
export const flagsOfWindow = (flags: readonly WindowFlag[], id: string): WindowFlag[] => flags.filter((f) => f.windows.includes(id));
/** The clashes, each with its window and its point on the facade line (the red bars). */
export const clashesOf = (flags: readonly WindowFlag[]): (WindowFlag & { at: XY })[] => flags.filter((f): f is WindowFlag & { at: XY } => f.kind === "clash" && !!f.at);
