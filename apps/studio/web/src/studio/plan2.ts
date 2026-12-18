// The plan's model M2 (docs/open_walls.md section 1; decisions AP41, AP43, AP44; package P0, handover H115), the page's
// twin of `src/stc/plan2.py`: the same functions with the same answers, kept equal by the shared cases of
// `tests/fixtures/plan2/cases.json` (written by `tests/unit/plan2_fixture.py`, read by `tests/plan2.test.ts`).
//
// Every unit cell side of the 0.625 m grid inside the apartment has one state: none (inside one room), wall (between two
// rooms, or inside one room: a free-standing wall), open (a room line: between two rooms, no wall, no door) or door
// (between two rooms; the entrance on the outline). Outline sides are walls except the entrance. Rooms are derived: a
// room is a region of cells connected across sides of state none. The stored form is drawing format 2: today's `grid`,
// `legend` and `doors`, plus `open` (one entry {rooms: [a, b], at} per room-line side) and `walls` (one entry {room, at}
// per side of a free-standing wall); a plan without either list is written exactly as today.
//
// Coordinates as protocol 3.1: `grid` top row first, cell (x, y) covers x..x+1, y..y+1, y up. A side is ["v", X, y] (on
// x = X from y to y + 1) or ["h", Y, x] (on y = Y from x to x + 1), its key "v:X:y"; its midpoint `at` is the doors'
// notation. Orders: sides by (kind "h" before "v", line, position); cells in grid order (top row first, then x). Nothing
// in the page calls this module yet (the editor's N2 and the studio's P3 will); the hash stays in Python.

export type Kind = "h" | "v";
export type Side = [Kind, number, number];
export type Cell = [number, number];
export type DoorEntry = { room: string; from: string; at: number[]; [key: string]: unknown };
export type OpenEntry = { rooms: string[]; at: number[]; [key: string]: unknown };
export type WallEntry = { room: string; at: number[]; [key: string]: unknown };
export type Plan2 = { grid: string[]; legend: Record<string, unknown>; doors?: DoorEntry[]; open?: OpenEntry[]; walls?: WallEntry[]; [key: string]: unknown };
export type State = "none" | "wall" | "open" | "door" | "outside";

export const TYPES9 = ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor"];   // not-text: the room types by their ids
export const OPEN_KITCHEN = "Open kitchen";   // not-text: the room types by their ids
export const HOSTS = ["Living room", "Studio"];   // not-text: the room types by their ids
export const LIFT = "lift@1";
const MNEMONIC = new Map<string, string>([["Living room", "l"], ["Studio", "s"], ["Bedroom", "b"], ["Children", "c"], ["Kitchen", "k"], ["Open kitchen", "o"], ["Bathroom", "t"], ["WC", "w"], ["Corridor", "h"]]);   // not-text: the room types by their ids
export const CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const ENTRANCE = "entrance";
const OUT = "#";
const FURNITURE_FORMAT = "stc-plan-furniture@1";
const MAX_PIECES = 200;
const DOOR_DETAILS = { hinge: ["low", "high"], opens: ["room", "from"] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number";
const has = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const chars = (s: string) => Array.from(s);
const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);

// ── Python's way of writing values in words (`repr`, `json.dumps`), as `editor/plan.ts` writes them ──

function pyNum(n: number): string {
  if (Number.isNaN(n)) return "NaN";
  if (!Number.isFinite(n)) return n > 0 ? "Infinity" : "-Infinity";
  if (Number.isInteger(n) && Math.abs(n) < 1e16) return String(n);
  const a = Math.abs(n);
  if (a >= 1e-4 && a < 1e16) return String(n);
  const [mant, exp] = n.toExponential().split("e");
  const e = Number(exp);
  return `${mant}e${e < 0 ? "-" : "+"}${String(Math.abs(e)).padStart(2, "0")}`;
}

function pyDumps(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (v === true) return "true";
  if (v === false) return "false";
  if (isNum(v)) return pyNum(v);
  if (typeof v === "string") return JSON.stringify(v).replace(/[\u007f-￿]/g, (c) => (c === "\u007f" ? c : `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));
  if (Array.isArray(v)) return `[${v.map(pyDumps).join(", ")}]`;
  if (isObj(v)) return `{${Object.entries(v).map(([k, x]) => `${pyDumps(k)}: ${pyDumps(x)}`).join(", ")}}`;
  return "null";
}

const PRINTABLE_NOT = /[\p{C}\p{Z}]/u;

function pyRepr(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (v === true) return "True";
  if (v === false) return "False";
  if (isNum(v)) return pyNum(v);
  if (typeof v === "string") {
    const q = v.includes("'") && !v.includes('"') ? '"' : "'";
    let out = q;
    for (const c of chars(v)) {
      const code = c.codePointAt(0)!;
      if (c === "\\") out += "\\\\";
      else if (c === q) out += `\\${q}`;
      else if (c === "\n") out += "\\n";
      else if (c === "\r") out += "\\r";
      else if (c === "\t") out += "\\t";
      else if (c !== " " && (code < 0x20 || code === 0x7f || PRINTABLE_NOT.test(c)))
        out += code < 0x100 ? `\\x${code.toString(16).padStart(2, "0")}` : code < 0x10000 ? `\\u${code.toString(16).padStart(4, "0")}` : `\\U${code.toString(16).padStart(8, "0")}`;
      else out += c;
    }
    return out + q;
  }
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(", ")}]`;
  if (isObj(v)) return `{${Object.entries(v).map(([k, x]) => `${pyRepr(k)}: ${pyRepr(x)}`).join(", ")}}`;
  return "None";
}

// ── sides ──

/** The side whose midpoint is `at`, or null for a point that is no cell side (exact halves). */
export function sideAt(at: unknown): Side | null {
  if (!Array.isArray(at) || at.length < 2 || !isNum(at[0]) || !isNum(at[1])) return null;
  const [ax, ay] = at as number[];
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return null;
  if (Number.isInteger(ax) && !Number.isInteger(ay) && Number.isInteger(ay - 0.5)) return ["v", ax, ay - 0.5];
  if (Number.isInteger(ay) && !Number.isInteger(ax) && Number.isInteger(ax - 0.5)) return ["h", ay, ax - 0.5];
  return null;
}

export const atOf = (s: Side): [number, number] => (s[0] === "v" ? [s[1], s[2] + 0.5] : [s[2] + 0.5, s[1]]);

/** The two cells beside a side: (left, right) of a vertical side, (below, above) of a horizontal one. */
export const cellsOfSide = (s: Side): [Cell, Cell] =>
  s[0] === "v" ? [[s[1] - 1, s[2]], [s[1], s[2]]] : [[s[2], s[1] - 1], [s[2], s[1]]];

export const sideKey = (s: Side) => `${s[0]}:${s[1]}:${s[2]}`;

export function keySide(k: string): Side {
  const [kind, line, pos] = k.split(":");
  return [kind as Kind, Number(line), Number(pos)];
}

const asSide = (s: Side | string): Side => (typeof s === "string" ? keySide(s) : s);
const sideCmp = (a: Side, b: Side) => cmp(a[0], b[0]) || a[1] - b[1] || a[2] - b[2];

/** The unit sides along a straight grid line from grid point p to grid point q. */
export function sidesBetween(p: [number, number], q: [number, number]): Side[] {
  const [x0, y0] = p;
  const [x1, y1] = q;
  const out: Side[] = [];
  if (x0 === x1) for (let y = Math.min(y0, y1); y < Math.max(y0, y1); y++) out.push(["v", x0, y]);
  else if (y0 === y1) for (let x = Math.min(x0, x1); x < Math.max(x0, x1); x++) out.push(["h", y0, x]);
  else throw new Error("a straight piece runs along the grid");
  return out;
}

const isEntrance = (d: { from?: unknown }) => d.from === ENTRANCE || d.from === "?" + ENTRANCE;

// ── the model ──

/** A plan read into side states: the room map (`grid`, `legend`, as stored), the door entries as stored, `open` (the
 *  room-line sides) and `walls` (every interior side of state wall), as side keys; `plan` the plan it was read from. */
export type Model = { plan: Plan2; grid: string[]; legend: Record<string, unknown>; doors: DoorEntry[]; open: Set<string>; walls: Set<string>; rows: string[][]; H: number; W: number };

function model(plan: Plan2, grid: string[], legend: Record<string, unknown>, doors: DoorEntry[], open: Iterable<string>, walls: Iterable<string>): Model {
  const rows = grid.map(chars);
  return { plan, grid: [...grid], legend: { ...legend }, doors: doors.map((d) => ({ ...d })), open: new Set(open), walls: new Set(walls), rows, H: grid.length, W: rows.reduce((w, r) => Math.max(w, r.length), 0) };
}

export const copyModel = (m: Model): Model => model(m.plan, m.grid, m.legend, m.doors, m.open, m.walls);

/** The character of cell c: a room's letter ('.' a cell of no room), '#' outside the outline or off the grid. */
export function charAt(m: Model, c: Cell): string {
  const r = m.H - 1 - c[1];
  if (r < 0 || r >= m.H) return OUT;
  const row = m.rows[r];
  return c[0] >= 0 && c[0] < row.length ? row[c[0]] : OUT;
}

const inside = (m: Model, c: Cell) => charAt(m, c) !== OUT;

/** Every cell of the apartment in grid order. */
export function cellsIn(m: Model): Cell[] {
  const out: Cell[] = [];
  m.rows.forEach((row, r) => row.forEach((ch, x) => {
    if (ch !== OUT) out.push([x, m.H - 1 - r]);
  }));
  return out;
}

/** Every side with at least one cell of the apartment beside it, in side order. */
export function sidesIn(m: Model): Side[] {
  const out: Side[] = [];
  for (let Y = 0; Y <= m.H; Y++)
    for (let x = 0; x < m.W; x++) {
      const s: Side = ["h", Y, x];
      const [a, b] = cellsOfSide(s);
      if (inside(m, a) || inside(m, b)) out.push(s);
    }
  for (let X = 0; X <= m.W; X++)
    for (let y = 0; y < m.H; y++) {
      const s: Side = ["v", X, y];
      const [a, b] = cellsOfSide(s);
      if (inside(m, a) || inside(m, b)) out.push(s);
    }
  return out;
}

export function doorSides(m: Model): Set<string> {
  const out = new Set<string>();
  for (const d of m.doors) {
    const s = sideAt(d.at);
    if (s) out.add(sideKey(s));
  }
  return out;
}

/** A plan (format 1 or 2, as stored, not lifted) read into side states; throws only on the form problems of protocol 4. */
export function read(plan: Plan2): Model {
  const probs = formProblems(plan);
  if (probs.length) throw new Error(probs.join("; "));
  const m = model(plan, plan.grid.map(String), plan.legend, plan.doors ?? [], [], []);
  const ds = doorSides(m);
  const op = new Set<string>();
  for (const e of plan.open ?? []) {
    const s = sideAt(e.at);
    if (s) op.add(sideKey(s));
  }
  const walls = new Set<string>();
  for (const e of plan.walls ?? []) {
    const s = sideAt(e.at);
    if (s) walls.add(sideKey(s));
  }
  for (const s of sidesIn(m)) {
    const [a, b] = cellsOfSide(s);
    const la = charAt(m, a);
    const lb = charAt(m, b);
    const k = sideKey(s);
    if (la !== OUT && lb !== OUT && la !== lb && !ds.has(k) && !op.has(k)) walls.add(k);
  }
  m.open = op;
  m.walls = walls;
  return m;
}

/** The state of side s; `outside` for a side with no cell of the apartment beside it. A side listed twice: the door
 *  wins, then the room line, then the wall. */
export function state(m: Model, s: Side, ds: Set<string> = doorSides(m)): State {
  const [a, b] = cellsOfSide(s);
  const la = charAt(m, a);
  const lb = charAt(m, b);
  const k = sideKey(s);
  if (la === OUT && lb === OUT) return "outside";
  if (ds.has(k)) return "door";
  if (la === OUT || lb === OUT) return "wall";
  if (m.open.has(k)) return "open";
  if (m.walls.has(k)) return "wall";
  return "none";
}

/** The state of every side of the apartment, in side order, `rooms` the two cells' characters ('#' outside). */
export function boundary(m: Model): { side: string; at: [number, number]; state: State; rooms: [string, string] }[] {
  const ds = doorSides(m);
  return sidesIn(m).map((s) => {
    const [a, b] = cellsOfSide(s);
    return { side: sideKey(s), at: atOf(s), state: state(m, s, ds), rooms: [charAt(m, a), charAt(m, b)] };
  });
}

const atCmp = (a: Side, b: Side) => atOf(a)[0] - atOf(b)[0] || atOf(a)[1] - atOf(b)[1];

/** The model in its stored form (`plan2.write`): the plan's keys in their order, `grid`, `legend` and `doors` from the
 *  model, `open` and `walls` only when not empty (at their place in the plan, else after `doors`), each sorted by `at`. */
export function write(m: Model): Plan2 {
  const open: OpenEntry[] = [];
  for (const s of [...m.open].map(keySide).sort(atCmp)) {
    const [a, b] = cellsOfSide(s);
    const la = charAt(m, a);
    const lb = charAt(m, b);
    if (la !== OUT && lb !== OUT && la !== lb) open.push({ rooms: [la, lb].sort(), at: atOf(s) });
  }
  const walls: WallEntry[] = [];
  for (const s of [...m.walls].map(keySide).sort(atCmp)) {
    const [a, b] = cellsOfSide(s);
    const la = charAt(m, a);
    if (la !== OUT && la === charAt(m, b)) walls.push({ room: la, at: atOf(s) });
  }
  const src: Record<string, unknown> = isObj(m.plan) ? m.plan : {};
  const mine: Record<string, unknown> = { grid: [...m.grid], legend: { ...m.legend }, doors: m.doors.map((d) => ({ ...d })), open, walls };
  const nonEmpty = (k: string) => (k === "open" ? open.length > 0 : k === "walls" ? walls.length > 0 : true);
  const keys = Object.keys(src).filter((k) => !(k === "open" || k === "walls") || nonEmpty(k));
  for (const k of ["grid", "legend"]) if (!keys.includes(k)) keys.push(k);
  if (!keys.includes("doors") && m.doors.length) keys.push("doors");
  const put = (k: string, after: string) => {
    if (nonEmpty(k) && !keys.includes(k)) keys.splice(keys.includes(after) ? keys.indexOf(after) + 1 : keys.length, 0, k);
  };
  put("open", "doors");
  put("walls", keys.includes("open") ? "open" : "doors");
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = has(mine, k) ? mine[k] : src[k];
  return out as Plan2;
}

export const isFormat2 = (plan: unknown) => isObj(plan) && ((Array.isArray(plan.open) && plan.open.length > 0) || (Array.isArray(plan.walls) && plan.walls.length > 0));

// ── derived rooms and pieces ──

const gridIndex = (m: Model, c: Cell): [number, number] => [m.H - 1 - c[1], c[0]];
const cellCmp = (m: Model) => (a: Cell, b: Cell) => {
  const ia = gridIndex(m, a);
  const ib = gridIndex(m, b);
  return ia[0] - ib[0] || ia[1] - ib[1];
};

/** The cells connected across sides of state none, each region in grid order, the regions in the order of their first
 *  cell. */
export function regions(m: Model): Cell[][] {
  const ds = doorSides(m);
  const seen = new Set<string>();
  const out: Cell[][] = [];
  const ck = (c: Cell) => `${c[0]},${c[1]}`;
  for (const c of cellsIn(m)) {
    if (seen.has(ck(c))) continue;
    seen.add(ck(c));
    const reg: Cell[] = [];
    const stack: Cell[] = [c];
    while (stack.length) {
      const q = stack.pop()!;
      reg.push(q);
      const [x, y] = q;
      const next: [Cell, Side][] = [[[x + 1, y], ["v", x + 1, y]], [[x - 1, y], ["v", x, y]], [[x, y + 1], ["h", y + 1, x]], [[x, y - 1], ["h", y, x]]];
      for (const [n, s] of next) {
        if (seen.has(ck(n)) || !inside(m, n) || state(m, s, ds) !== "none") continue;
        seen.add(ck(n));
        stack.push(n);
      }
    }
    out.push(reg.sort(cellCmp(m)));
  }
  return out;
}

export type RoomPart = { room: string | null; letters: string[]; type: unknown; cells: number; first: Cell };

/** The derived rooms: one entry per region (a letter in two regions is a room in two parts, app check S1 2). */
export function rooms(m: Model): RoomPart[] {
  return regions(m).map((reg) => {
    const letters = [...new Set(reg.map((c) => charAt(m, c)))].sort();
    const room = letters.length === 1 ? letters[0] : null;
    return { room, letters, type: room !== null && has(m.legend, room) ? m.legend[room] : null, cells: reg.length, first: reg[0] };
  });
}

type Run<G> = { g: G; kind: Kind; line: number; lo: number; hi: number; sides: Side[] };

/** Maximal straight runs of consecutive sides of one group, sorted by (kind, line, lo, group). */
function runsOf<G>(items: [G, Side][]): Run<G>[] {
  const by = new Map<string, { g: G; gk: string; kind: Kind; line: number; ps: Set<number> }>();
  for (const [g, s] of items) {
    const gk = JSON.stringify(g);
    const key = `${gk}|${s[0]}|${s[1]}`;
    if (!by.has(key)) by.set(key, { g, gk, kind: s[0], line: s[1], ps: new Set() });
    by.get(key)!.ps.add(s[2]);
  }
  const out: (Run<G> & { gk: string })[] = [];
  for (const { g, gk, kind, line, ps } of by.values()) {
    const sorted = [...ps].sort((a, b) => a - b);
    let lo = sorted[0];
    let prev = sorted[0];
    const flush = () => {
      const sides: Side[] = [];
      for (let t = lo; t <= prev; t++) sides.push([kind, line, t]);
      out.push({ g, gk, kind, line, lo, hi: prev + 1, sides });
    };
    for (const p of sorted.slice(1)) {
      if (p === prev + 1) {
        prev = p;
        continue;
      }
      flush();
      lo = prev = p;
    }
    flush();
  }
  out.sort((a, b) => cmp(a.kind, b.kind) || a.line - b.line || a.lo - b.lo || cmp(a.gk, b.gk));
  return out.map(({ gk: _gk, ...r }) => r);
}

const ends = (kind: Kind, line: number, lo: number, hi: number): [[number, number], [number, number]] =>
  kind === "v" ? [[line, lo], [line, hi]] : [[lo, line], [hi, line]];

export type DoorPiece = { room: string; from: string; rooms: string[]; entrance: boolean; a: [number, number]; b: [number, number]; sides: number; entries: number[] };

/** The doors: maximal straight runs of consecutive door sides with the same entry room and `from` between the same two
 *  cells' rooms, in the order of their first entry. */
export function doorPieces(m: Model): DoorPiece[] {
  const items: [[string, string, string[]], Side][] = [];
  const idx = new Map<string, number[]>();
  m.doors.forEach((d, i) => {
    const s = sideAt(d.at);
    if (!s) return;
    const [a, b] = cellsOfSide(s);
    const frm = isEntrance(d) ? ENTRANCE : d.from;
    const g: [string, string, string[]] = [d.room, frm, [charAt(m, a), charAt(m, b)].sort()];
    items.push([g, s]);
    const k = `${JSON.stringify(g)}|${sideKey(s)}`;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k)!.push(i);
  });
  const out: DoorPiece[] = runsOf(items).map((r) => {
    const entries = r.sides.flatMap((s) => idx.get(`${JSON.stringify(r.g)}|${sideKey(s)}`) ?? []).sort((a, b) => a - b);
    const [a, b] = ends(r.kind, r.line, r.lo, r.hi);
    return { room: r.g[0], from: r.g[1], rooms: r.g[2], entrance: r.g[1] === ENTRANCE, a, b, sides: r.hi - r.lo, entries };
  });
  return out.sort((p, q) => p.entries[0] - q.entries[0]);
}

/** Indices of the door entries that lie on no cell side (legacy point doors, open_walls.md 1.4). */
export const pointDoors = (m: Model): number[] => m.doors.flatMap((d, i) => (sideAt(d.at) ? [] : [i]));

type SegKind = "outline" | "wall" | "free" | "open" | "door";

function stateRuns<G>(m: Model, want: (kind: SegKind, pair: string[]) => G | null): Run<G>[] {
  const ds = doorSides(m);
  const items: [G, Side][] = [];
  for (const s of sidesIn(m)) {
    const st = state(m, s, ds);
    if (st === "none" || st === "outside") continue;
    const [a, b] = cellsOfSide(s);
    const la = charAt(m, a);
    const lb = charAt(m, b);
    const kind: SegKind = st === "wall" ? (la === OUT || lb === OUT ? "outline" : la === lb ? "free" : "wall") : st;
    const g = want(kind, [la, lb].sort());
    if (g !== null) items.push([g, s]);
  }
  return runsOf(items);
}

export type Segment = { kind: SegKind; rooms: string[]; a: [number, number]; b: [number, number]; sides: number };

/** Every side of state wall, open or door joined into maximal straight runs of one kind between the same two rooms. */
export function segments(m: Model): Segment[] {
  return stateRuns(m, (k, pair) => [k, pair] as [SegKind, string[]]).map((r) => {
    const [a, b] = ends(r.kind, r.line, r.lo, r.hi);
    return { kind: r.g[0], rooms: r.g[1], a, b, sides: r.hi - r.lo };
  });
}

export type Opening = { rooms: string[]; a: [number, number]; b: [number, number]; sides: number; wall_before: number; wall_after: number };

/** The openings, each with the wall left beside its two ends (the sides of the wall run between the same two rooms
 *  continuing its line there, 0 where none). */
export function openings(m: Model): Opening[] {
  const segs = segments(m);
  const axis = (sg: Segment) => (sg.a[0] === sg.b[0] ? "v" : "h");
  const key = (sg: Segment, p: [number, number]) => `${JSON.stringify(sg.rooms)}|${axis(sg)}|${p[0]},${p[1]}`;
  const endAt = new Map<string, number>();
  const startAt = new Map<string, number>();
  for (const sg of segs)
    if (sg.kind === "wall") {
      endAt.set(key(sg, sg.b), sg.sides);
      startAt.set(key(sg, sg.a), sg.sides);
    }
  return segs
    .filter((sg) => sg.kind === "open")
    .map((sg) => ({ rooms: sg.rooms, a: sg.a, b: sg.b, sides: sg.sides, wall_before: endAt.get(key(sg, sg.a)) ?? 0, wall_after: startAt.get(key(sg, sg.b)) ?? 0 }));
}

/** The free-standing walls: maximal straight runs of wall sides inside one room. */
export const freeWalls = (m: Model) => segments(m).filter((sg) => sg.kind === "free").map((sg) => ({ room: sg.rooms[0], a: sg.a, b: sg.b, sides: sg.sides }));

/** What a drawing draws, in grid units: `walls` every wall or door side, `open` every room-line side, joined into
 *  maximal straight runs. */
export function lines(m: Model): { walls: [number, number][][]; open: [number, number][][] } {
  const draw = (keep: SegKind[]) => stateRuns(m, (k) => (keep.includes(k) ? "x" : null)).map((r) => ends(r.kind, r.line, r.lo, r.hi) as [number, number][]);
  return { walls: draw(["outline", "wall", "free", "door"]), open: draw(["open"]) };
}

// ── the lift of older plans (open_walls.md 1.4) ──

/** `lift@1`: every Open kitchen becomes a Kitchen whose every side to a Living room or Studio is a room line (a side
 *  holding a door stays a door); the plan itself when it holds no Open kitchen. */
export function lift(plan: Plan2): Plan2 {
  const legend = plan.legend ?? {};
  const oks = new Set(Object.keys(legend).filter((c) => legend[c] === OPEN_KITCHEN));
  if (!oks.size) return plan;
  const hosts = new Set(Object.keys(legend).filter((c) => HOSTS.includes(legend[c] as string)));
  const m = read(plan);
  const ds = doorSides(m);
  for (const s of sidesIn(m)) {
    const [a, b] = cellsOfSide(s);
    const la = charAt(m, a);
    const lb = charAt(m, b);
    const k = sideKey(s);
    if (ds.has(k) || la === OUT || lb === OUT) continue;
    if ((oks.has(la) && hosts.has(lb)) || (oks.has(lb) && hosts.has(la))) {
      m.open.add(k);
      m.walls.delete(k);
    }
  }
  const lg: Record<string, unknown> = {};
  for (const [c, t] of Object.entries(m.legend)) lg[c] = oks.has(c) ? "Kitchen" : t;
  m.legend = lg;
  return write(m);
}

// ── the readable plan (open_walls.md 2.1, rule `parse` 2) ──

const numPair = (at: unknown) => Array.isArray(at) && at.length === 2 && at.every(isNum);

/** The form of protocol 4 (`tools.plan_problems`, word for word) and of the two lists of format 2. */
export function formProblems(plan: unknown): string[] {
  if (!isObj(plan)) return ["the plan is not a JSON object"];   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  if (plan.form === "polygons_m" || ("rooms" in plan && !("grid" in plan))) return ["the plan is in the polygon form (room polygons in metres); no tool reads it yet, so draw the plan in grid cells"];   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  const out: string[] = [];
  const grid = plan.grid;
  const gridOrNone = Array.isArray(grid) && grid.length ? grid : [null];
  if (!Array.isArray(grid) || !gridOrNone.every((r) => typeof r === "string")) out.push("the plan needs `grid` (a list of strings)");   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  if (!isObj(plan.legend)) out.push("the plan needs `legend` (an object)");   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  const doors = "doors" in plan ? plan.doors : [];
  if (!Array.isArray(doors)) out.push("`doors` must be a list");   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  else
    doors.forEach((d, k) => {
      if (!(isObj(d) && typeof d.room === "string" && typeof d.from === "string" && numPair(d.at)))
        out.push(`doors[${k}] must be {"room": <char>, "from": <char or "entrance">, "at": [x, y]}, got ${pyDumps(d).slice(0, 80)}`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    });
  const open = "open" in plan ? plan.open : [];
  if (!Array.isArray(open)) out.push("`open` must be a list");   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  else
    open.forEach((e, k) => {
      const rs = isObj(e) ? e.rooms : undefined;
      if (!(isObj(e) && Array.isArray(rs) && rs.length === 2 && rs.every((r) => typeof r === "string") && numPair(e.at)))
        out.push(`open[${k}] must be {"rooms": [<char>, <char>], "at": [x, y]}, got ${pyDumps(e).slice(0, 80)}`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    });
  const walls = "walls" in plan ? plan.walls : [];
  if (!Array.isArray(walls)) out.push("`walls` must be a list");   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  else
    walls.forEach((e, k) => {
      if (!(isObj(e) && typeof e.room === "string" && numPair(e.at))) out.push(`walls[${k}] must be {"room": <char>, "at": [x, y]}, got ${pyDumps(e).slice(0, 80)}`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    });
  return out;
}

const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v);

function pieceProblem(pc: unknown): string | null {
  const ls = isObj(pc) ? pc.lines : undefined;
  if (!Array.isArray(ls) || !ls.length) return "has no lines";   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  for (const ln of ls) {
    const pts = isObj(ln) ? ln.points : undefined;
    if (!Array.isArray(pts) || pts.length < 2) return "has a line of fewer than two points";   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    if (!pts.every((q) => Array.isArray(q) && q.length === 2 && q.every(finite))) return "has a point that is not two numbers";   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  }
  return null;
}

/** `edits.furniture_problems`, word for word. */
export function furnitureProblems(f: unknown, legend: Record<string, unknown>): string[] {
  if (f === undefined || f === null) return [];
  if (!isObj(f) || f.format !== FURNITURE_FORMAT) return [`the furniture is not in the form ${FURNITURE_FORMAT}`];   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  if (!isObj(f.rooms)) return ["the furniture has no rooms (an object by room character)"];   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  const out: string[] = [];
  let n = 0;
  for (const [ch, pieces] of Object.entries(f.rooms)) {
    if (!has(legend, ch)) out.push(`the furniture names the room ${pyRepr(ch)}, which the legend lacks`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    else if (!Array.isArray(pieces)) out.push(`the furniture of room ${pyRepr(ch)} is not a list of pieces`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    else {
      n += pieces.length;
      pieces.forEach((pc, k) => {
        const why = pieceProblem(pc);
        if (why) out.push(`piece ${k + 1} of the furniture of room ${pyRepr(ch)} ${why}`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
      });
    }
  }
  if (n > MAX_PIECES) out.push(`the furniture has ${n} pieces, more than ${MAX_PIECES}`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  return out;
}

/** `edits.door_detail_problems`, word for word. */
export function doorDetailProblems(d: Record<string, unknown>, k: number): string[] {
  const out: string[] = [];
  const h = d.hinge;
  const o = d.opens;
  if (h !== undefined && h !== null && !(typeof h === "string" && DOOR_DETAILS.hinge.includes(h))) out.push(`door ${k + 1} has the hinge ${pyRepr(h)}: "low" or "high"`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  if (o !== undefined && o !== null && !(typeof o === "string" && DOOR_DETAILS.opens.includes(o))) out.push(`door ${k + 1} opens to ${pyRepr(o)}: "room" or "from"`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  return out;
}

/** Where side s lies; "unknown" where a cell beside it is of no room of the legend (a cell problem named already). */
function where(m: Model, s: Side): ["unknown" | "outside" | "outline" | "one" | "two", string, string] {
  const [a, b] = cellsOfSide(s);
  const la = charAt(m, a);
  const lb = charAt(m, b);
  if ([la, lb].some((ch) => ch !== OUT && !has(m.legend, ch))) return ["unknown", la, lb];
  if (la === OUT && lb === OUT) return ["outside", la, lb];
  if (la === OUT || lb === OUT) return ["outline", la, lb];
  return [la === lb ? "one" : "two", la, lb];
}

/** Why `plan` is not a readable plan of the apartment whose outline rows are `rows`, with the zone types `zones` allowed
 *  as room types (`plan2.malformed`): for a plan without `open` and `walls` the words of the server's `edits.malformed`
 *  and of `editor/plan.ts` `planProblems`, plus where a door lies; format 2 adds the room lines, the free walls and no
 *  side listed in two states. */
export function malformed(rows: readonly string[], plan: unknown, zones: readonly string[] = []): string[] {
  const probs = formProblems(plan);
  if (probs.length) return probs;
  const p = plan as Plan2;
  const grid = p.grid;
  const legend = p.legend;
  const zoneNames = new Set(zones.map((z) => z.toLowerCase()));
  for (const [ch, t] of Object.entries(legend)) {
    if (chars(ch).length !== 1 || "#. ".includes(ch)) probs.push(`the legend key ${pyRepr(ch)} is not one character for a room`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    else if (typeof t !== "string" || (!TYPES9.includes(t) && !zoneNames.has(t.toLowerCase()))) probs.push(`the room ${pyRepr(ch)} has the unknown type ${pyRepr(t)}`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  }
  if (grid.length !== rows.length || grid.some((g, i) => chars(g).length !== chars(rows[i]).length)) {
    probs.push(`the grid is not the outline's size (${rows.length} rows of ${rows.length ? chars(rows[0]).length : 0} cells)`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    return probs;
  }
  let changed = 0;
  let empty = 0;
  const unknown = new Set<string>();
  grid.forEach((g, i) => {
    const rc = chars(rows[i]);
    chars(g).forEach((c, x) => {
      if ((rc[x] === "#") !== (c === "#")) changed++;
      else if (c === ".") empty++;
      else if (c !== "#" && !has(legend, c)) unknown.add(c);
    });
  });
  if (changed) probs.push(`${changed} cell(s) changed against the outline (a # added or removed)`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  if (empty) probs.push(`${empty} cell(s) of the apartment belong to no room`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  if (unknown.size) probs.push(`unknown character(s) ${[...unknown].sort().join(", ")} in the grid (not in the legend)`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  const present = grid.some((g) => chars(g).some((c) => c !== "#" && c !== "."));
  if (!present) probs.push("the plan has no room");   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  const cellsOk = !(changed || empty || unknown.size || !present); // where a piece lies is judged on a sound room map
  const m = model(p, grid, legend, [], [], []);
  const listed = new Map<string, string>();
  const twice: [Side, string, string][] = [];
  const note = (s: Side | null, label: string, isDoor: boolean) => {
    if (!s) return;
    const k = sideKey(s);
    if (listed.has(k) && !(isDoor && listed.get(k)!.startsWith("door"))) twice.push([s, listed.get(k)!, label]);
    if (!listed.has(k)) listed.set(k, label);
  };
  (p.doors ?? []).forEach((d, k) => {
    const s = sideAt(d.at);
    if (!has(legend, d.room) || (d.from !== "entrance" && !has(legend, d.from))) probs.push(`door ${k + 1} names a room the legend lacks`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    else if (!s) probs.push(`door ${k + 1} is not on a cell side (${pyRepr(d.at)})`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    else if (cellsOk) {
      const [w, la] = where(m, s);
      if (w === "outside") probs.push(`door ${k + 1} lies outside the apartment`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
      else if (w === "outline" && d.from !== "entrance") probs.push(`door ${k + 1} lies on the apartment's outline, where only the entrance may be`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
      else if (w === "one") probs.push(`door ${k + 1} lies inside room ${pyRepr(la)}: a door joins two rooms`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    }
    note(s, `door ${k + 1}`, true);
    probs.push(...doorDetailProblems(d, k));
  });
  (p.open ?? []).forEach((e, k) => {
    const s = sideAt(e.at);
    const [r0, r1] = e.rooms;
    if (!has(legend, r0) || !has(legend, r1)) probs.push(`open ${k + 1} names a room the legend lacks`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    else if (!s) probs.push(`open ${k + 1} is not on a cell side (${pyRepr(e.at)})`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    else if (cellsOk) {
      const [w, la, lb] = where(m, s);
      if (w === "outside" || w === "outline") probs.push(`open ${k + 1} lies on the apartment's outline: a room line lies between two rooms`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
      else if (w === "one") probs.push(`open ${k + 1} lies inside room ${pyRepr(la)}: a room line lies between two rooms`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
      else if (w === "two" && [r0, r1].sort().join("|") !== [la, lb].sort().join("|"))
        probs.push(`open ${k + 1} names the rooms ${pyRepr(r0)} and ${pyRepr(r1)}, but its side lies between ${pyRepr(la)} and ${pyRepr(lb)}`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    }
    note(s, `open ${k + 1}`, false);
  });
  (p.walls ?? []).forEach((e, k) => {
    const s = sideAt(e.at);
    const r = e.room;
    if (!has(legend, r)) probs.push(`free wall ${k + 1} names a room the legend lacks`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    else if (!s) probs.push(`free wall ${k + 1} is not on a cell side (${pyRepr(e.at)})`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    else if (cellsOk) {
      const [w, la, lb] = where(m, s);
      if (w === "outside" || w === "outline") probs.push(`free wall ${k + 1} lies on the apartment's outline: a free-standing wall stands inside one room`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
      else if (w === "two") probs.push(`free wall ${k + 1} lies between the rooms ${pyRepr(la)} and ${pyRepr(lb)}: a free-standing wall stands inside one room`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
      else if (w === "one" && r !== la) probs.push(`free wall ${k + 1} names the room ${pyRepr(r)}, but its side lies inside ${pyRepr(la)}`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
    }
    note(s, `free wall ${k + 1}`, false);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  });
  for (const [s, first, second] of twice) probs.push(`the side at ${pyRepr(atOf(s))} is listed twice: ${first} and ${second}`);   // not-text: the words of the plan protocol, the twin of the server's (agents and tests read them, no page shows them)
  probs.push(...furnitureProblems(p.furniture, legend));
  return probs;
}

// ── rooms recognised as walls close and open (EDITOR2.md 2.4) ──

/** The first free character for a new room of `type`: its usual letter when free, else the first free one. */
export function freeChar(used: Set<string>, type: unknown): string {
  const m = (typeof type === "string" && MNEMONIC.get(type)) || (typeof type === "string" ? type.slice(0, 1).toLowerCase() : "");
  if (m && !used.has(m) && CHARS.includes(m)) return m;
  for (const c of CHARS) if (!used.has(c)) return c;
  return "?";
}

export type Identity = { cells: Map<string, string>; legend: Record<string, unknown>; created: [string, string][]; joined: [string, string][]; gone: string[] };

/** The identity rule of EDITOR2.md 2.4 (`plan2.identity`): each region votes by the rooms its cells held before the step
 *  (cells not swept; all its cells when every one was swept), its best room the most voted, ties to the room listed
 *  first in the legend; regions claim their best room in the order most votes for it, most cells, first cell in grid
 *  order; the first claimant keeps the room, every later one becomes a new room of the same type (`freeChar`). `cells`
 *  is keyed "x,y". */
export function identity(grid: string[], legend: Record<string, unknown>, regs: Cell[][], swept: Cell[] = []): Identity {
  const H = grid.length;
  const old = new Map<string, string>();
  const had: string[] = [];
  grid.forEach((row, r) => chars(row).forEach((ch, x) => {
    if (ch === OUT) return;
    old.set(`${x},${H - 1 - r}`, ch);
    if (!had.includes(ch)) had.push(ch);
  }));
  const order = Object.keys(legend);
  const rankCmp = (a: string, b: string) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    const ra: [number, string] = ia >= 0 ? [ia, ""] : [order.length, a];
    const rb: [number, string] = ib >= 0 ? [ib, ""] : [order.length, b];
    return ra[0] - rb[0] || cmp(ra[1], rb[1]);
  };
  const sw = new Set(swept.map((c) => `${c[0]},${c[1]}`));
  type Info = { i: number; reg: Cell[]; votes: Map<string, number>; best: string };
  const info: Info[] = regs.map((reg, i) => {
    const count = (cells: Cell[]) => {
      const v = new Map<string, number>();
      for (const c of cells) {
        const ch = old.get(`${c[0]},${c[1]}`) ?? OUT;
        v.set(ch, (v.get(ch) ?? 0) + 1);
      }
      return v;
    };
    let votes = count(reg.filter((c) => !sw.has(`${c[0]},${c[1]}`)));
    if (!votes.size) votes = count(reg);
    const best = [...votes.keys()].sort((a, b) => votes.get(b)! - votes.get(a)! || rankCmp(a, b))[0];
    return { i, reg, votes, best };
  });
  info.sort((p, q) => q.votes.get(q.best)! - p.votes.get(p.best)! || q.reg.length - p.reg.length || p.i - q.i);
  const used = new Set([...Object.keys(legend), ...old.values()]);
  const taken = new Set<string>();
  const created: [string, string][] = [];
  const final = new Map<number, string>();
  const leg: Record<string, unknown> = { ...legend };
  for (const t of info) {
    if (!taken.has(t.best)) {
      taken.add(t.best);
      final.set(t.i, t.best);
    } else {
      const ty = has(legend, t.best) ? legend[t.best] : "?";
      const ch = freeChar(used, ty);
      used.add(ch);
      leg[ch] = ty;
      created.push([ch, t.best]);
      final.set(t.i, ch);
    }
  }
  const cells = new Map<string, string>();
  for (const t of info) for (const c of t.reg) cells.set(`${c[0]},${c[1]}`, final.get(t.i)!);
  const present = new Set(final.values());
  const joined: [string, string][] = [];
  const seen = new Set<string>();
  for (const t of info)
    for (const ch of [...t.votes.keys()].sort((a, b) => t.votes.get(b)! - t.votes.get(a)! || rankCmp(a, b)))
      if (!present.has(ch) && !seen.has(ch) && ch !== OUT) {
        seen.add(ch);
        joined.push([ch, final.get(t.i)!]);
      }
  const gone = had.filter((ch) => !present.has(ch) && !seen.has(ch)).sort(rankCmp);
  const newLegend: Record<string, unknown> = {};
  for (const [ch, t] of Object.entries(leg)) if (present.has(ch) && has(legend, ch)) newLegend[ch] = t;
  for (const [ch] of created) newLegend[ch] = leg[ch];
  return { cells, legend: newLegend, created, joined, gone };
}

/** A copy of the model with sides set to a state: {wall | open | none: [sides or side keys]}; a side set loses its door
 *  entries; sides on the outline cannot change. */
export function withStates(m: Model, changes: Record<string, (Side | string)[]>): Model {
  const q = copyModel(m);
  for (const [st, ss] of Object.entries(changes)) {
    if (!["wall", "open", "none"].includes(st)) throw new Error(`a side is set to wall, open or none, not ${pyRepr(st)}`);
    for (const s0 of ss) {
      const s = asSide(s0);
      const k = sideKey(s);
      const [a, b] = cellsOfSide(s);
      if (!(inside(q, a) && inside(q, b))) throw new Error(`the side ${k} lies on the outline or outside the apartment`);
      q.walls.delete(k);
      q.open.delete(k);
      q.doors = q.doors.filter((d) => {
        const ds = sideAt(d.at);
        return !ds || sideKey(ds) !== k;
      });
      if (st === "wall") q.walls.add(k);
      else if (st === "open") q.open.add(k);
    }
  }
  return q;
}

export type SettleNotes = { created: [string, string][]; joined: [string, string][]; gone: string[]; doors_dropped: number[]; open_dropped: string[] };

/** The rooms recognised after sides changed (`plan2.settle`, EDITOR2.md 2.2 and 2.4). */
export function settle(m: Model, swept: Cell[] = []): [Model, SettleNotes] {
  const idt = identity(m.grid, m.legend, regions(m), swept);
  const grid = m.rows.map((row, r) => row.map((ch, x) => (ch === OUT ? ch : idt.cells.get(`${x},${m.H - 1 - r}`) ?? ch)).join(""));
  const q = model(m.plan, grid, idt.legend, [], m.open, m.walls);
  const openDropped: string[] = [];
  for (const s of [...m.open].map(keySide).sort(sideCmp)) {
    const [a, b] = cellsOfSide(s);
    if (inside(q, a) && inside(q, b) && charAt(q, a) === charAt(q, b)) {
      q.open.delete(sideKey(s));
      openDropped.push(sideKey(s));
    }
  }
  const doors: DoorEntry[] = [];
  const dropped: number[] = [];
  m.doors.forEach((d, i) => {
    const s = sideAt(d.at);
    if (!s) {
      doors.push({ ...d });
      return;
    }
    const [a, b] = cellsOfSide(s);
    const la = charAt(q, a);
    const lb = charAt(q, b);
    if (isEntrance(d)) {
      const inner = la !== OUT ? la : lb;
      doors.push(inner !== OUT ? { ...d, room: inner } : { ...d });
      return;
    }
    if (la === lb) {
      dropped.push(i);
      return;
    }
    if (la === OUT || lb === OUT) {
      doors.push({ ...d });
      return;
    }
    const aWasRoom = charAt(m, a) === d.room;
    doors.push({ ...d, room: aWasRoom ? la : lb, from: aWasRoom ? lb : la });
  });
  q.doors = doors;
  return [q, { created: idt.created, joined: idt.joined, gone: idt.gone, doors_dropped: dropped, open_dropped: openDropped }];
}

// ── the clear room: the room inside the walls (decision AP49; WALLS_FURNITURE.md 4.2) ──

/** The panel: every wall a timber panel of this thickness centred on its grid line (AP47 to AP49). The tools own the
 *  number (`stc.plan2.PANEL_M`) and hand it to the page as `panel_m` in the drawing and the editor's brief; this one is
 *  used only where none came, and the shared cases check that the two are equal. A panel of 0 gives the centre lines. */
export const PANEL_M = 0.15;
const GRID_M = 0.625;
const WALLED: ReadonlySet<State> = new Set<State>(["wall", "door"]);

/** The two grid points a side runs between, the lower first. */
export const sideEnds = (s: Side): [Cell, Cell] => (s[0] === "v" ? [[s[1], s[2]], [s[1], s[2] + 1]] : [[s[2], s[1]], [s[2] + 1, s[1]]]);

/** The grid points ("x,y") where two or more walled sides meet (state wall or door): one panel fills the joint's square
 *  there (WALLS.md 2.2); a wall alone at a grid point ends square on it. */
export function joints(m: Model, ds: Set<string> = doorSides(m)): Set<string> {
  const n = new Map<string, number>();
  for (const s of sidesIn(m)) {
    if (!WALLED.has(state(m, s, ds))) continue;
    for (const q of sideEnds(s)) {
      const k = `${q[0]},${q[1]}`;
      n.set(k, (n.get(k) ?? 0) + 1);
    }
  }
  return new Set([...n].filter(([, k]) => k >= 2).map(([q]) => q));
}

/** Half a panel in grid units (0.075 m: 0.12); a panel must be thinner than the grid. */
export function halfGrids(panelM: number): number {
  const h = panelM / 2 / GRID_M;
  if (!(Number.isFinite(h) && h >= 0 && h < 0.5)) throw new Error(`a panel of ${panelM} m does not fit the ${GRID_M} m grid`);
  return h;
}

export type ClearParts = { n: number; h: number; parts: Cell[] };

/** The clear room of room `ch` on a grid of three parts per cell (the band of half a panel at each side, the inside;
 *  one part per cell for a panel of 0), as `stc.plan2.clear_parts`: the parts inside, part [a, b] of cell
 *  [a / n, b / n], top row first, then left to right. A part lies inside unless the band of a walled side of its cell
 *  (a wall or door to another room, the outline, a free-standing wall inside the room) or a joint's square covers it. */
export function clearParts(m: Model, ch: string, panelM: number = PANEL_M, ds: Set<string> = doorSides(m), jn: Set<string> = joints(m, ds)): ClearParts {
  const h = halfGrids(panelM);
  const n = h > 0 ? 3 : 1;
  const parts: Cell[] = [];
  const walled = (s: Side) => WALLED.has(state(m, s, ds));
  const joint = (x: number, y: number) => jn.has(`${x},${y}`);
  for (const [x, y] of cellsIn(m)) {
    if (charAt(m, [x, y]) !== ch) continue;
    if (n === 1) {
      parts.push([x, y]);
      continue;
    }
    const lf = walled(["v", x, y]);
    const rt = walled(["v", x + 1, y]);
    const bt = walled(["h", y, x]);
    const tp = walled(["h", y + 1, x]);
    const cut: [number, number, boolean][] = [
      [0, 0, lf || bt || joint(x, y)], [1, 0, bt], [2, 0, rt || bt || joint(x + 1, y)],
      [0, 1, lf], [1, 1, false], [2, 1, rt],
      [0, 2, lf || tp || joint(x, y + 1)], [1, 2, tp], [2, 2, rt || tp || joint(x + 1, y + 1)],
    ];
    for (const [i, j, out] of cut) if (!out) parts.push([3 * x + i, 3 * y + j]);
  }
  parts.sort((p, q) => q[1] - p[1] || p[0] - q[0]);
  return { n, h, parts };
}

/** The coordinate (grid units) of line k of the parts' grid. */
export function partLine(k: number, n: number, h: number): number {
  if (n === 1) return k;
  const c = Math.floor(k / 3);
  const t = k - 3 * c;
  return c + [0, h, 1 - h][t];
}

/** The width (grid units) of part column or row k. */
export const partSize = (k: number, n: number, h: number): number => (n === 1 ? 1 : k % 3 === 1 ? 1 - 2 * h : h);

/** The boundary loops of grid squares given in order (outer loops counter-clockwise, holes clockwise, corners only), as
 *  `stc.plan2.trace`. */
export function trace(parts: Cell[]): Cell[][] {
  const has = new Set(parts.map(([x, y]) => `${x},${y}`));
  const nxt = new Map<string, { at: Cell; outs: Cell[] }>();
  const add = (a: Cell, b: Cell) => {
    const k = `${a[0]},${a[1]}`;
    if (!nxt.has(k)) nxt.set(k, { at: a, outs: [] });
    nxt.get(k)!.outs.push(b);
  };
  for (const [x, y] of parts) {
    if (!has.has(`${x},${y - 1}`)) add([x, y], [x + 1, y]);
    if (!has.has(`${x + 1},${y}`)) add([x + 1, y], [x + 1, y + 1]);
    if (!has.has(`${x},${y + 1}`)) add([x + 1, y + 1], [x, y + 1]);
    if (!has.has(`${x - 1},${y}`)) add([x, y + 1], [x, y]);
  }
  const loops: Cell[][] = [];
  while (nxt.size) {
    const first = nxt.values().next().value as { at: Cell; outs: Cell[] };
    const start = first.at;
    const loop: Cell[] = [start];
    let cur = start;
    for (;;) {
      const k = `${cur[0]},${cur[1]}`;
      const e = nxt.get(k)!;
      const q = e.outs.pop()!;
      if (!e.outs.length) nxt.delete(k);
      if (q[0] === start[0] && q[1] === start[1]) break;
      loop.push(q);
      cur = q;
    }
    const n = loop.length;
    loops.push(loop.filter((p, i) => {
      const a = loop[(i - 1 + n) % n];
      const b = loop[(i + 1) % n];
      return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
    }));
  }
  return loops;
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;

export type ClearRoom = { room: string; panel_m: number; area_m2: number; loops: [number, number][][]; bbox: [number, number, number, number] | null };

/** The clear room of room `ch`, as `stc.plan2.clear_room`: its floor inside the walls in m² (6 decimals), its outline in
 *  grid units (outer loops counter-clockwise, holes clockwise, corners only) and its bounding box [x0, y0, x1, y1]. */
export function clearRoom(m: Model, ch: string, panelM: number = PANEL_M, ds: Set<string> = doorSides(m), jn: Set<string> = joints(m, ds)): ClearRoom {
  const { n, h, parts } = clearParts(m, ch, panelM, ds, jn);
  let tot = 0;
  for (const [a, b] of parts) tot += partSize(a, n, h) * partSize(b, n, h);
  const loops = trace(parts).map((lp) => lp.map(([a, b]) => [r6(partLine(a, n, h)), r6(partLine(b, n, h))] as [number, number]));
  const pts = loops.flat();
  const bbox: ClearRoom["bbox"] = pts.length
    ? [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))]
    : null;
  return { room: ch, panel_m: panelM, area_m2: r6(tot * GRID_M * GRID_M), loops, bbox };
}

/** The clear room of every room with cells, in letter order. */
export function clearRooms(m: Model, panelM: number = PANEL_M): ClearRoom[] {
  const ds = doorSides(m);
  const jn = joints(m, ds);
  const letters = [...new Set(cellsIn(m).map((c) => charAt(m, c)))].filter((ch) => ch !== ".").sort(cmp);
  return letters.map((ch) => clearRoom(m, ch, panelM, ds, jn));
}

// ── mirror images ──

const SYM: Record<string, [number, number]> = { id: [1, 1], mx: [-1, 1], my: [1, -1], mxy: [-1, -1] };

/** The plan mirrored by `sym` inside a W x H frame: grid and doors as the vendored `transform_layout`, and the two
 *  lists alike. */
export function mirror(plan: Plan2, sym: string, W: number, H: number): Plan2 {
  const [fx, fy] = SYM[sym];
  const at = (p: number[]) => [fx < 0 ? W - p[0] : p[0], fy < 0 ? H - p[1] : p[1]];
  let grid = [...plan.grid];
  if (fx < 0) grid = grid.map((r) => chars(r).reverse().join(""));
  if (fy < 0) grid = [...grid].reverse();
  const out: Record<string, unknown> = { ...plan, grid, doors: (plan.doors ?? []).map((d) => ({ ...d, at: at(d.at) })) };
  if ("open" in plan) out.open = (plan.open ?? []).map((e) => ({ ...e, at: at(e.at) }));
  if ("walls" in plan) out.walls = (plan.walls ?? []).map((e) => ({ ...e, at: at(e.at) }));
  return out as Plan2;
}
