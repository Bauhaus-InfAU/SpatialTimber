// The plan the architect edits, drawn on the page at every step without the server (AP14; STEP2.md section 2, WP3): a port of
// `stc.serve.studio.designs.drawing`, the server's drawing of a plan placed on its apartment's outline in the building.
// Rooms from cells (their boundary loops: outer loops counter-clockwise, holes clockwise, corners only), doors and the
// entrance from their side midpoints (consecutive sides of one door merged), through the brief's canonical frame:
// world = (sx (x G + ox), sy (y G + oy)) in the floor's frame (metres). The result has the form of the designs answer's
// drawing (design/model.ts `Placed`), so the canvas's own drawing helpers (studio/canvasDraw.ts) draw it unchanged.
// Numbers are rounded as Python's `round` does (half to even), so the drawing equals the server's; the golden files
// in tests/fixtures/edit/ are written by tests/integration/test_studio_edits.py. Since AP49 (H127) a room's
// `area_m2` is its floor inside the walls (`plan2.clearRooms` on the plan read in the model M2, an older plan through
// the lift; the panel the brief's `panel_m`, as the server's `stc_studio.designs.with_clear_areas`), and the drawing
// carries `panel_m`; a plan the model cannot read keeps the areas of its cells. Since N2 (walls as data,
// EDITOR2.md 2.2): a plan with room lines or free-standing walls (drawing format 2, `studio/plan2.ts`) adds them to its
// drawing, `room_lines` and `free_walls`, each a straight run in world metres (`canvasDraw.planWalls` draws them); a
// plan without them is drawn exactly as before.
import type { DrawnDoor, DrawnRoom, Placed, XY } from "../design/model";
import type { DrawnLists } from "./canvasDraw";
import type { EditBrief, EditPlan } from "./editor/cells";
import { clearRooms, freeWalls, isFormat2, lift, openings, PANEL_M, read } from "./plan2";
import type { Plan2 } from "./plan2";

/** Python's round(v, n) for the doubles a drawing produces (ties to even). */
export function pyRound(v: number, n: number): number {
  const m = 10 ** n;
  const s = v * m;
  const f = Math.floor(s);
  const d = s - f;
  let r: number;
  if (Math.abs(d - 0.5) < 1e-9 * Math.max(1, Math.abs(s))) r = f % 2 === 0 ? f : f + 1;
  else r = Math.round(s);
  return r / m;
}

type P = [number, number];

/** The boundary loops of a set of cells (counter-clockwise outer loops, clockwise holes), corners only. */
export function roomLoops(cells: P[]): P[][] {
  const has = new Set(cells.map(([x, y]) => `${x},${y}`));
  const nxt = new Map<string, P[]>();
  const add = (a: P, b: P) => {
    const k = `${a[0]},${a[1]}`;
    if (!nxt.has(k)) nxt.set(k, []);
    nxt.get(k)!.push(b);
  };
  for (const [x, y] of cells) {
    if (!has.has(`${x},${y - 1}`)) add([x, y], [x + 1, y]);
    if (!has.has(`${x + 1},${y}`)) add([x + 1, y], [x + 1, y + 1]);
    if (!has.has(`${x},${y + 1}`)) add([x + 1, y + 1], [x, y + 1]);
    if (!has.has(`${x - 1},${y}`)) add([x, y + 1], [x, y]);
  }
  const loops: P[][] = [];
  while (nxt.size) {
    const sk = nxt.keys().next().value as string;
    const start = sk.split(",").map(Number) as P;
    const loop: P[] = [start];
    let cur = start;
    for (;;) {
      const k = `${cur[0]},${cur[1]}`;
      const outs = nxt.get(k)!;
      const n = outs.pop()!;
      if (!outs.length) nxt.delete(k);
      if (n[0] === start[0] && n[1] === start[1]) break;
      loop.push(n);
      cur = n;
    }
    const simple: P[] = [];
    loop.forEach((p, i) => {
      const a = loop[(i - 1 + loop.length) % loop.length];
      const b = loop[(i + 1) % loop.length];
      if ((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1])) return;
      simple.push(p);
    });
    loops.push(simple);
  }
  return loops;
}

/** The plan placed on the apartment's outline in the floor's frame, as the server's `designs.drawing` places it; a
 *  brief without a canonical frame cannot be placed. */
export function editDrawing(brief: Pick<EditBrief, "grid_m" | "canonical_frame" | "panel_m">, plan: Pick<EditPlan, "grid" | "legend" | "doors"> & { open?: unknown; walls?: unknown }, storey: number | null = null): (Placed & DrawnLists) | null {
  const fr = brief.canonical_frame;
  if (!fr) return null;
  const G = brief.grid_m || 0.625;
  const panel = typeof brief.panel_m === "number" ? brief.panel_m : PANEL_M;
  let clear: Map<string, number> | null = null;
  try {
    clear = new Map(clearRooms(read(lift(plan as unknown as Plan2)), panel).map((r) => [r.room, r.area_m2]));
  } catch {
    clear = null;
  }
  const W = (x: number, y: number): XY => [pyRound(fr.sx * (x * G + fr.ox), 4), pyRound(fr.sy * (y * G + fr.oy), 4)];
  const grid = plan.grid ?? [];
  const legend = plan.legend ?? {};
  const H = grid.length;
  const cells = new Map<string, P[]>();
  grid.forEach((row, k) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === "#" || ch === ".") continue;
      if (!cells.has(ch)) cells.set(ch, []);
      cells.get(ch)!.push([x, H - 1 - k]);
    }
  });
  const count: Record<string, number> = {};
  for (const ch of cells.keys()) count[legend[ch] ?? "?"] = (count[legend[ch] ?? "?"] ?? 0) + 1;
  const keys = Object.keys(legend);
  const order = [...cells.keys()].sort((a, b) => (keys.includes(a) ? keys.indexOf(a) : 99) - (keys.includes(b) ? keys.indexOf(b) : 99) || (a < b ? -1 : a > b ? 1 : 0));
  const seen: Record<string, number> = {};
  const rooms: DrawnRoom[] = [];
  for (const ch of order) {
    const cs = cells.get(ch)!;
    const t = legend[ch] ?? "?";
    seen[t] = (seen[t] ?? 0) + 1;
    const name = count[t] > 1 ? `${t} ${seen[t]}` : t;
    const cx = cs.reduce((s, [x]) => s + x + 0.5, 0) / cs.length;
    const cy = cs.reduce((s, [, y]) => s + y + 0.5, 0) / cs.length;
    let best = cs[0];
    let bd = Infinity;
    for (const c of cs) {
      const d = (c[0] + 0.5 - cx) ** 2 + (c[1] + 0.5 - cy) ** 2;
      if (d < bd - 1e-12 || (Math.abs(d - bd) <= 1e-12 && (c[0] < best[0] || (c[0] === best[0] && c[1] < best[1])))) {
        best = c;
        bd = d;
      }
    }
    rooms.push({ key: ch, type: t, name, area_m2: clear?.get(ch) ?? pyRound(cs.length * G * G, 3), cells: cs.length, rings: roomLoops(cs).map((loop) => loop.map(([x, y]) => W(x, y))), label: W(best[0] + 0.5, best[1] + 0.5) });
  }
  // a span carries its entry's details when set by hand (AP30, AP60: either detail, as written); a merged door takes
  // those of its span at the low end, as the server's designs.with_door_details does
  type Span = [number, number, { hinge?: unknown; opens?: unknown }];
  const groups = new Map<string, { room: string; from: string; kind: "v" | "h"; line: number; spans: Span[] }>();
  for (const d of plan.doors ?? []) {
    const at = d?.at;
    if (!Array.isArray(at) || at.length !== 2) continue;
    const ax = Number(at[0]);
    const ay = Number(at[1]);
    const seg: ["v" | "h", number, number, number] = Number.isInteger(ax) ? ["v", ax, ay - 0.5, ay + 0.5] : ["h", ay, ax - 0.5, ax + 0.5];
    const k = JSON.stringify([d.room, d.from, seg[0], seg[1]]);
    if (!groups.has(k)) groups.set(k, { room: d.room, from: d.from, kind: seg[0], line: seg[1], spans: [] });
    groups.get(k)!.spans.push([seg[2], seg[3], d as { hinge?: unknown; opens?: unknown }]);
  }
  const doors: DrawnDoor[] = [];
  for (const g of groups.values()) {
    const spans = [...g.spans].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged: Span[] = [[spans[0][0], spans[0][1], spans[0][2]]];
    for (const [a, b, d] of spans.slice(1)) {
      if (Math.abs(a - merged[merged.length - 1][1]) < 1e-9) merged[merged.length - 1][1] = b;
      else merged.push([a, b, d]);
    }
    for (const [a, b, d] of merged) {
      const [p, q]: [P, P] = g.kind === "v" ? [[g.line, a], [g.line, b]] : [[a, g.line], [b, g.line]];
      doors.push({ room: g.room, from: g.from, entrance: g.from === "entrance" || g.from === "?entrance", a: W(...p), b: W(...q),
        ...(d.hinge === "low" || d.hinge === "high" ? { hinge: d.hinge } : {}), ...(d.opens === "room" || d.opens === "from" ? { opens: d.opens } : {}) });
    }
  }
  const out: Placed & DrawnLists = { placed: true, storey, rooms, doors, grid_m: G, panel_m: panel };
  if (isFormat2(plan)) {
    const m = read(plan as unknown as Plan2);
    const lines = openings(m).map((o) => [W(...o.a), W(...o.b)]);
    const free = freeWalls(m).map((f) => [W(...f.a), W(...f.b)]);
    if (lines.length) out.room_lines = lines;
    if (free.length) out.free_walls = free;
  }
  return out;
}
