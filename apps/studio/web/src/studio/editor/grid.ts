// The editor's two maps (EDITOR.md 1.1): a region per grid cell, from which walls, rooms and their limits are derived
// after every step (nothing of the model is stored). Inside an apartment the map is the plan's `grid` in its brief's
// frame (cell (x, y) covers x..x+1, y..y+1, y upward; the region of a cell is its room's character, `#` and anything
// off the grid OUT). Outside, the floor's map (P4, `floor.ts`) uses the same type with its own region names. Also the
// conversions between cells, the plan's metres and the floor's world metres through the brief's canonical frame. Since
// N2 (EDITOR2.md 2.2, AP43) an apartment's map also carries the sides the plan lists in drawing format 2 (P0,
// `plan2.ts`): the free-standing walls (`free`: wall sides with one room on both sides) and the room lines (`open`:
// sides between two rooms with no wall), as side keys in P0's notation ("v:X:y", "h:Y:x"); a plan without the lists
// gives a map without them, so everything derived from it is what it was.
import { charAt, isRoom } from "./cells";
import type { EditPlan, Frame } from "./cells";
import { sideAt, sideKey } from "../plan2";

export type XY = [number, number];

/** The region of every cell outside the outline (and off the map). */
export const OUT = "#";
export const G_DEFAULT = 0.625;

/** A region per cell: `cells[(y - y0) * w + (x - x0)]`; every cell off the map is OUT. Inside an apartment (N2) the
 *  sides of the plan's free-standing walls (`free`) and room lines (`open`), as side keys, where the plan lists any. */
export type RegionMap = { x0: number; y0: number; w: number; h: number; cells: string[]; free?: ReadonlySet<string>; open?: ReadonlySet<string> };

export function regionAt(m: RegionMap, x: number, y: number): string {
  const i = x - m.x0;
  const j = y - m.y0;
  if (i < 0 || j < 0 || i >= m.w || j >= m.h) return OUT;
  return m.cells[j * m.w + i];
}

/** The apartment's map of a plan: each cell its room's character, OUT for `#`, `.` and anything not a room; with the
 *  sides of the plan's lists (N2): a free wall only where one room lies on both sides, a room line only between two
 *  rooms (an entry that no longer applies is left out, as P0's `write` leaves it out). */
export function aptMap(plan: Pick<EditPlan, "grid"> & { open?: unknown; walls?: unknown }): RegionMap {
  const h = plan.grid.length;
  const w = Math.max(0, ...plan.grid.map((r) => r.length));
  const cells: string[] = new Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const ch = charAt(plan, x, y);
      cells[y * w + x] = isRoom(ch) ? ch : OUT;
    }
  const m: RegionMap = { x0: 0, y0: 0, w, h, cells };
  const listed = (list: unknown, same: boolean): Set<string> | null => {
    if (!Array.isArray(list) || !list.length) return null;
    const out = new Set<string>();
    for (const e of list) {
      const s = sideAt((e as { at?: unknown } | null)?.at);
      if (!s) continue;
      const [a, b] = s[0] === "v" ? [[s[1] - 1, s[2]], [s[1], s[2]]] : [[s[2], s[1] - 1], [s[2], s[1]]];
      const ra = regionAt(m, a[0], a[1]);
      const rb = regionAt(m, b[0], b[1]);
      if (ra === OUT || rb === OUT || (ra === rb) !== same) continue;
      out.add(sideKey(s));
    }
    return out.size ? out : null;
  };
  const free = listed(plan.walls, true);
  const open = listed(plan.open, false);
  if (free) m.free = free;
  if (open) m.open = open;
  return m;
}

/** The key of a unit side in P0's notation: a vertical side on x = X from y to y + 1 is "v:X:y", a horizontal one on
 *  y = Y from x to x + 1 is "h:Y:x" (`plan2.sideKey`). */
export const sideKeyOf = (axis: "v" | "h", line: number, at: number) => `${axis}:${line}:${at}`;

/** A copy of the map with some cells given to other regions ([x, y, region]); cells off the map are left out. */
export function withRegions(m: RegionMap, changes: readonly [number, number, string][]): RegionMap {
  const cells = m.cells.slice();
  for (const [x, y, r] of changes) {
    const i = x - m.x0;
    const j = y - m.y0;
    if (i < 0 || j < 0 || i >= m.w || j >= m.h) continue;
    cells[j * m.w + i] = r;
  }
  return { ...m, cells };
}

/** The plan with some cells given to other rooms; a cell outside the outline (`#`) never changes. */
export function setCells(plan: EditPlan, changes: readonly [number, number, string][]): EditPlan {
  const H = plan.grid.length;
  const rows = plan.grid.map((r) => r.split(""));
  for (const [x, y, ch] of changes) {
    const row = rows[H - 1 - y];
    if (!row || x < 0 || x >= row.length || row[x] === "#") continue;
    row[x] = ch;
  }
  return { ...plan, grid: rows.map((r) => r.join("")) };
}

/** The cells of one region. */
export function cellsOfRegion(m: RegionMap, region: string): XY[] {
  const out: XY[] = [];
  for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) if (m.cells[j * m.w + i] === region) out.push([m.x0 + i, m.y0 + j]);
  return out;
}

/** The number of parts of a region, cells joined across a side (4-connected). */
export function partsOf(m: RegionMap, region: string): number {
  const seen = new Uint8Array(m.w * m.h);
  let parts = 0;
  for (let s = 0; s < m.cells.length; s++) {
    if (seen[s] || m.cells[s] !== region) continue;
    parts++;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      const i = c % m.w;
      const j = (c - i) / m.w;
      const next = [i > 0 ? c - 1 : -1, i < m.w - 1 ? c + 1 : -1, j > 0 ? c - m.w : -1, j < m.h - 1 ? c + m.w : -1];
      for (const n of next) if (n >= 0 && !seen[n] && m.cells[n] === region) {
        seen[n] = 1;
        stack.push(n);
      }
    }
  }
  return parts;
}

/** The number of parts of every region of the map (OUT left out). */
export function partsAll(m: RegionMap): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of new Set(m.cells)) if (r !== OUT) out.set(r, partsOf(m, r));
  return out;
}

// ── frames ──

/** The floor's world metres of a point of the plan in grid units: (sx (x G + ox), sy (y G + oy)). */
export function gridToWorld(f: Frame, G: number, p: XY): XY {
  return [f.sx * (p[0] * G + f.ox), f.sy * (p[1] * G + f.oy)];
}

/** The plan's grid units of a world point: x = (sx X - ox) / G, y = (sy Y - oy) / G. */
export function worldToGrid(f: Frame, G: number, p: XY): XY {
  return [(f.sx * p[0] - f.ox) / G, (f.sy * p[1] - f.oy) / G];
}

/** The plan's metres (x right, y up, grid point (i, j) at (i G, j G); the frame of the furniture) to world metres. */
export function planToWorld(f: Frame, p: XY): XY {
  return [f.sx * (p[0] + f.ox), f.sy * (p[1] + f.oy)];
}

export function worldToPlan(f: Frame, p: XY): XY {
  return [f.sx * p[0] - f.ox, f.sy * p[1] - f.oy];
}

/** A world vector (a drag) in the plan's frame: the axes keep their direction up to the frame's signs. */
export function worldVecToPlan(f: Frame, v: XY): XY {
  return [f.sx * v[0], f.sy * v[1]];
}

/** The world box of a cell of the plan: [xmin, ymin, xmax, ymax]. */
export function cellWorldBox(f: Frame, G: number, x: number, y: number): [number, number, number, number] {
  const a = gridToWorld(f, G, [x, y]);
  const b = gridToWorld(f, G, [x + 1, y + 1]);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

/** The cell of the plan under a world point. */
export function cellAtWorld(f: Frame, G: number, p: XY): XY {
  const g = worldToGrid(f, G, p);
  return [Math.floor(g[0]), Math.floor(g[1])];
}

/** Rounded to `d` decimals (furniture is kept to 1 mm). */
export const roundTo = (v: number, d = 3) => {
  const k = 10 ** d;
  const r = Math.round(v * k) / k;
  return Object.is(r, -0) ? 0 : r;
};
