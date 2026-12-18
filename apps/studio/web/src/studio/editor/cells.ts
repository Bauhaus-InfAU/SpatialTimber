// A plan in the protocol's cell form (protocol 4: `grid` top row first, `legend`, `doors` of one cell side each, two per
// door), the helpers the architect's plan editor builds on: cells and rooms, names, the first free character, door groups and
// the door tree, the entrance wall and the entrance moved along it, and a plan's stamp. They came from `studio/edit.ts`,
// the helpers of the old paint edit (WP3), when the editor moved into the app (EDITOR.md P6, H081, H083).
// Coordinates: a cell (x, y) covers x..x+1, y..y+1 in grid units, y upward from the outline's bottom row (protocol 3.1).
import { textsIn } from "@spatialtimber/ui/src/lang";
import { EDITOR_OPS } from "../../texts/editorOps";

const tx = () => textsIn(EDITOR_OPS);

export type Cell = [number, number];
export type XYg = [number, number];
export type Door = { room: string; from: string; at: XYg };
export type EditPlan = { grid: string[]; legend: Record<string, string>; doors: Door[]; [key: string]: unknown };
export type Stretch = { side: "N" | "S" | "E" | "W"; line: number; from: number; to: number };
export type Frame = { sx: number; sy: number; ox: number; oy: number };
export type EditBrief = {
  id?: string | null;
  grid_m: number;
  rows: string[];
  edges?: unknown[];
  entrance_wall: Stretch[];
  entrance: XYg[] | null;
  default_entrance: XYg[] | null;
  canonical_frame: Frame | null;
  apartment_type?: string | null;
  /** the panel of the walls (the tools' number, AP49; `plan2.PANEL_M` where the server sent none) */
  panel_m?: number | null;
};

/** A plan after a change, the doors it dropped (in words) and a note when it changed nothing. */
export type Applied = { plan: EditPlan; dropped: string[]; note: string | null; changed: boolean };

export const ROOM_TYPES = ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor"];   // not-text: room type ids
export const OPEN_KITCHEN = "Open kitchen";   // not-text: a room type id
const MNEMONIC: Record<string, string> = { "Living room": "l", Studio: "s", Bedroom: "b", Children: "c", Kitchen: "k", "Open kitchen": "o", Bathroom: "t", WC: "w", Corridor: "h" };   // not-text: room type ids
const CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const ENTRANCE = "entrance";

// ── the grid ──

/** The character of cell (x, y): a room's, "#" outside the outline or off the grid. */
export function charAt(plan: { grid: string[] }, x: number, y: number): string {
  const H = plan.grid.length;
  const row = plan.grid[H - 1 - y];
  if (row === undefined || x < 0 || x >= row.length) return "#";
  return row[x];
}

export const isRoom = (ch: string) => ch !== "#" && ch !== ".";

/** The cells of every room: char -> [cells]. */
export function cellsOf(plan: EditPlan): Map<string, Cell[]> {
  const out = new Map<string, Cell[]>();
  const H = plan.grid.length;
  plan.grid.forEach((row, k) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (!isRoom(ch)) continue;
      if (!out.has(ch)) out.set(ch, []);
      out.get(ch)!.push([x, H - 1 - k]);
    }
  });
  return out;
}

/** The two cells beside a cell side written by its midpoint, or null for a point that is no cell side. */
export function sideCells(at: XYg): [Cell, Cell] | null {
  const [ax, ay] = at;
  const half = (v: number) => Math.abs(v - Math.floor(v) - 0.5) < 1e-9;
  const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-9;
  if (whole(ax) && half(ay)) {
    const y = Math.floor(ay);
    return [[Math.round(ax) - 1, y], [Math.round(ax), y]];
  }
  if (whole(ay) && half(ax)) {
    const x = Math.floor(ax);
    return [[x, Math.round(ay) - 1], [x, Math.round(ay)]];
  }
  return null;
}

const sameSide = (a: XYg, b: XYg) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

// ── names ──

/** {char: name} as the drawing names rooms ("Bedroom 2" where a type repeats), in the legend's order. */
export function roomNames(plan: EditPlan): Record<string, string> {
  const cells = cellsOf(plan);
  const legend = plan.legend;
  const keys = Object.keys(legend);
  const count: Record<string, number> = {};
  for (const ch of cells.keys()) count[legend[ch] ?? "?"] = (count[legend[ch] ?? "?"] ?? 0) + 1;
  const seen: Record<string, number> = {};
  const out: Record<string, string> = {};
  const order = [...cells.keys()].sort((a, b) => (keys.includes(a) ? keys.indexOf(a) : 99) - (keys.includes(b) ? keys.indexOf(b) : 99) || (a < b ? -1 : a > b ? 1 : 0));
  for (const ch of order) {
    const t = legend[ch] ?? "?";
    seen[t] = (seen[t] ?? 0) + 1;
    out[ch] = count[t] > 1 ? `${t} ${seen[t]}` : t;
  }
  return out;
}

const lower = (s: string) => s.toLowerCase();

/** The first free character for a new room of `type`: its usual letter when free, else the first free one. */
export function freeChar(plan: EditPlan, type: string): string {
  const used = new Set([...Object.keys(plan.legend), ...plan.grid.join("")]);
  const m = MNEMONIC[type] ?? lower(type)[0];
  if (m && !used.has(m) && CHARS.includes(m)) return m;
  for (const c of CHARS) if (!used.has(c)) return c;
  return "?";
}

// ── doors ──

export type DoorGroup = { room: string; from: string; idx: number[]; sides: XYg[] };

/** The plan's doors as groups of consecutive sides on one grid line with the same two rooms (a door of 2 sides is
 *  one group), in the order of the plan; the entrance is the group whose `from` is "entrance". */
export function doorGroups(plan: EditPlan): DoorGroup[] {
  const byKey = new Map<string, { room: string; from: string; items: { i: number; at: XYg; pos: number }[] }>();
  plan.doors.forEach((d, i) => {
    const vertical = Math.abs(d.at[0] - Math.round(d.at[0])) < 1e-9;
    const key = `${d.room}|${d.from}|${vertical ? "v" : "h"}|${vertical ? d.at[0] : d.at[1]}`;
    if (!byKey.has(key)) byKey.set(key, { room: d.room, from: d.from, items: [] });
    byKey.get(key)!.items.push({ i, at: d.at, pos: vertical ? d.at[1] : d.at[0] });
  });
  const out: DoorGroup[] = [];
  for (const g of byKey.values()) {
    const items = [...g.items].sort((a, b) => a.pos - b.pos);
    let cur: DoorGroup | null = null;
    let last = -Infinity;
    for (const it of items) {
      if (!cur || Math.abs(it.pos - last - 1) > 1e-9) {
        cur = { room: g.room, from: g.from, idx: [], sides: [] };
        out.push(cur);
      }
      cur.idx.push(it.i);
      cur.sides.push(it.at);
      last = it.pos;
    }
  }
  return out;
}

const isEntrance = (from: string) => from === ENTRANCE || from === "?entrance";

/** The cell of the apartment beside an entrance side (the other one lies outside), or null. */
function insideOf(plan: EditPlan, at: XYg): Cell | null {
  const c = sideCells(at);
  if (!c) return null;
  const a = isRoom(charAt(plan, ...c[0]));
  const b = isRoom(charAt(plan, ...c[1]));
  return a && !b ? c[0] : b && !a ? c[1] : a ? c[0] : null;
}

/** Rooms reached from the entrance through the doors: char -> number of doors passed (the entrance room 0). */
export function doorDepth(plan: EditPlan): Map<string, number> {
  const adj = new Map<string, Set<string>>();
  const starts: string[] = [];
  for (const g of doorGroups(plan)) {
    if (isEntrance(g.from)) {
      starts.push(g.room);
      continue;
    }
    for (const [a, b] of [[g.room, g.from], [g.from, g.room]]) {
      if (!adj.has(a)) adj.set(a, new Set());
      adj.get(a)!.add(b);
    }
  }
  const dist = new Map<string, number>();
  const q: string[] = [];
  for (const s of starts) if (!dist.has(s)) {
    dist.set(s, 0);
    q.push(s);
  }
  while (q.length) {
    const a = q.shift()!;
    for (const b of adj.get(a) ?? []) if (!dist.has(b)) {
      dist.set(b, dist.get(a)! + 1);
      q.push(b);
    }
  }
  return dist;
}

// ── the entrance and the door side under a point ──

const same = (plan: EditPlan, note: string | null): Applied => ({ plan, dropped: [], note, changed: false });

/** The cell side nearest to a point in grid units: on the nearer grid line, the side the point lies along. */
export function sideNear(p: XYg): XYg {
  const dx = Math.abs(p[0] - Math.round(p[0]));
  const dy = Math.abs(p[1] - Math.round(p[1]));
  return dx <= dy ? [Math.round(p[0]), Math.floor(p[1]) + 0.5] : [Math.floor(p[0]) + 0.5, Math.round(p[1])];
}

/** The sides of an entrance wall stretch, in order along it. */
export function stretchSides(st: Stretch): XYg[] {
  const a = Math.round(Math.min(st.from, st.to));
  const b = Math.round(Math.max(st.from, st.to));
  const out: XYg[] = [];
  for (let k = a; k < b; k++) out.push(st.side === "N" || st.side === "S" ? [k + 0.5, st.line] : [st.line, k + 0.5]);
  return out;
}

/** The entrance placed on 2 consecutive sides of the brief's entrance wall nearest to `at` whose inside cells are one
 *  room; null when the brief fixes the entrance or has no entrance wall. */
export function entranceSidesNear(plan: EditPlan, brief: EditBrief, at: XYg): { sides: [XYg, XYg]; room: string } | null {
  if (brief.entrance && brief.entrance.length) return null;
  let best: { sides: [XYg, XYg]; room: string; d: number } | null = null;
  for (const st of brief.entrance_wall ?? []) {
    const ss = stretchSides(st);
    for (let k = 0; k + 1 < ss.length; k++) {
      const c1 = insideOf(plan, ss[k]);
      const c2 = insideOf(plan, ss[k + 1]);
      if (!c1 || !c2) continue;
      const r1 = charAt(plan, ...c1);
      if (!isRoom(r1) || r1 !== charAt(plan, ...c2)) continue;
      const m: XYg = [(ss[k][0] + ss[k + 1][0]) / 2, (ss[k][1] + ss[k + 1][1]) / 2];
      const d = Math.hypot(m[0] - at[0], m[1] - at[1]);
      if (!best || d < best.d - 1e-9) best = { sides: [ss[k], ss[k + 1]], room: r1, d };
    }
  }
  return best ? { sides: best.sides, room: best.room } : null;
}

export function moveEntrance(plan: EditPlan, brief: EditBrief, at: XYg): Applied {
  if (brief.entrance && brief.entrance.length) return same(plan, tx().briefFixesEntrance);
  if (!(brief.entrance_wall ?? []).length) return same(plan, tx().noEntranceWall);
  const e = entranceSidesNear(plan, brief, at);
  if (!e) return same(plan, tx().noEntrancePlace);
  const cur = plan.doors.filter((d) => isEntrance(d.from));
  if (cur.length === 2 && e.sides.every((s) => cur.some((d) => sameSide(d.at, s)))) return same(plan, null);
  const doors = [...plan.doors.filter((d) => !isEntrance(d.from)), ...e.sides.map((s) => ({ room: e.room, from: ENTRANCE, at: [s[0], s[1]] as XYg }))];
  return { plan: { ...plan, doors }, dropped: [], note: null, changed: true };
}

/** The plan's content as one key (cells, legend, doors, and since N2 its room lines and free-standing walls where it
 *  lists any), to tell a changed plan. */
export const planStamp = (p: EditPlan) => JSON.stringify("open" in p || "walls" in p ? [p.grid, p.legend, p.doors, p.open ?? [], p.walls ?? []] : [p.grid, p.legend, p.doors]);
