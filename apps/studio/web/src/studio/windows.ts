// Windows on the facade (WINDOWS.md sections 1 and 7, step W1; AP61; EXTEND.md 4.1; H153): pure functions
// the canvas's windows layer (ui/WindowsLayer.tsx) and the walls (studio/walls.ts) use, in the grid of the building.
// - Where a window may go, the same as the server (`stc_studio.windows`, one golden file both sides check:
//   tests/fixtures/windows/cases.json): a facade side of the building's outline, the same on every floor: the side of a
//   grid cell inside the contour (its centre inside, even-odd) whose neighbour lies outside, unless the cell lies in a
//   core. The straight facade stretches (`stretchesOf`): per side and line the runs of consecutive facade sides; a
//   window lies on one of them, from one module (0.625 m) to its length, never round a corner or onto a core.
// - The grid: grid index k is the world coordinate k * 0.625 m of the canvas (origin 0). A window's `side` is the way its
//   facade faces out (S toward smaller y, N toward larger y, W toward smaller x, E toward larger x, as studio/daylight.ts),
//   `line` the grid index of its line, `from` < `to` its ends along the line. `floor` counts from 1 (as in F1).
// - The steps (`applyOps`: add, move, set, remove; all or none, refused in the server's very words) and their inverses
//   for the canvas's undo (`inverseOps`).
// - The moves of the gestures (WINDOWS.md 1): where a press on a facade wall lies (`facadeAt`), a new window grown from
//   the press point in modules (`placeSpan`, at least the default width when dragged a little), a window moved along its
//   wall (`moveSpan`) or widened and narrowed from an end (`endSpan`), each stopped by the stretch's end (a corner, a
//   core) and by a neighbouring window.
// - What the drawing and the daylight take: a window's opening in world metres (`segOf`) and as the daylight's lit
//   window (`litOf`: a, b, sill, head; D2 passes them through `DaylightLight.windows`).
import type { XY } from "../design/model";

export const WIN_G = 0.625;
export type Side = "N" | "S" | "E" | "W";
export const SIDES: readonly Side[] = ["N", "S", "E", "W"];
/** The automatic placement's memory of a window it placed (AP66): the room's wall, where it put it, the room. */
export type Placed = { wall: [number, number]; span: [number, number]; room?: string | null };
/** A window as stored (`windows/B<n>.json`): `sill_m` and `head_m` null take the settings; `by: "auto"` an automatic
 *  window (AP66) and `placed` the script's memory of it; `apartment` a window on that apartment's loggia's wall (AP67,
 *  AP68), shown while its plan has the loggia. */
export type Win = { id: string; floor: number; side: Side; line: number; from: number; to: number; sill_m: number | null; head_m: number | null; by?: unknown; at?: string; apartment?: string | null; placed?: Placed | null };
/** A straight facade stretch of the building (every floor has the same), or a loggia's wall (`apartment`). */
export type Stretch = { side: Side; line: number; from: number; to: number; apartment?: string };
/** The building's inputs as far as the windows read them. */
export type BuildingLike = { shapes?: readonly { kind?: string; points?: readonly { x: number; y: number }[] }[]; program?: { floors?: number } };
export type WinOp =
  | { op: "add"; floor: number; side: Side; line: number; from: number; to: number; sill_m?: number | null; head_m?: number | null; id?: string; auto?: boolean; apartment?: string | null; placed?: Placed | null }
  | { op: "move"; id: string; from: number; to: number }
  | { op: "set"; id: string; sill_m?: number | null; head_m?: number | null; auto?: boolean }
  | { op: "remove"; id: string; auto?: boolean }
  | { op: "switch"; floor: number; on: boolean }
  | { op: "deleted"; floor: number; side: Side; line: number; apartment: string | null; wall: [number, number]; span: [number, number]; on: boolean };
/** The windows of a building version as the page holds them (the route `windows`). */
export type WinDoc = { windows: Win[]; next: number };

export class WindowError extends Error {}

const ID_RE = /^W[1-9][0-9]{0,5}$/;
const MAX_OPS = 200;
export const MAX_SILL_M = 3;
export const MAX_HEAD_M = 4;

// ── the facade ──

type Ring = [number, number][];

function ringsOf(b: BuildingLike, kind: string): Ring[] {
  const out: Ring[] = [];
  for (const s of b?.shapes ?? []) {
    if (!s || s.kind !== kind) continue;
    const pts = (s.points ?? []).filter((q) => q && typeof q === "object").map((q) => [Number(q.x), Number(q.y)] as [number, number]);
    if (pts.length >= 3) out.push(pts);
  }
  return out;
}

/** Even-odd ray cast, the server's `_in_ring`. */
export function inRing(x: number, y: number, ring: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  const n = ring.length;
  for (let k = 0; k < n; k++) {
    const [x1, y1] = ring[k];
    const [x2, y2] = ring[(k + 1) % n];
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}
const inAny = (x: number, y: number, rings: readonly Ring[]) => rings.some((r) => inRing(x, y, r));

const ACROSS: Record<Side, { d: [number, number]; at: (i: number, j: number) => [number, number] }> = {
  S: { d: [0, -1], at: (i, j) => [j, i] },
  N: { d: [0, 1], at: (i, j) => [j + 1, i] },
  W: { d: [-1, 0], at: (i, j) => [i, j] },
  E: { d: [1, 0], at: (i, j) => [i + 1, j] },
};
const ORDER: readonly Side[] = ["S", "N", "W", "E"];
export const sideKey = (side: Side, line: number, pos: number) => `${side},${line},${pos}`;

function cellRange(contours: readonly Ring[]): [number, number, number, number] | null {
  const pts = contours.flat();
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [
    Math.floor(Math.min(...xs) / WIN_G + 1e-9) - 1,
    Math.ceil(Math.max(...xs) / WIN_G - 1e-9) + 1,
    Math.floor(Math.min(...ys) / WIN_G + 1e-9) - 1,
    Math.ceil(Math.max(...ys) / WIN_G - 1e-9) + 1,
  ];
}

const facadeCache = new WeakMap<object, { facade: Set<string>; cores: Set<string>; stretches: Stretch[] }>();

function facadeOf(b: BuildingLike): { facade: Set<string>; cores: Set<string>; stretches: Stretch[] } {
  const hit = b && typeof b === "object" ? facadeCache.get(b) : undefined;
  if (hit) return hit;
  const contours = ringsOf(b, "contour");
  const coreRings = ringsOf(b, "core");
  const facade = new Set<string>();
  const cores = new Set<string>();
  const r = cellRange(contours);
  if (r) {
    const [i0, i1, j0, j1] = r;
    const inside = new Map<string, boolean>();
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const cx = (i + 0.5) * WIN_G;
        const cy = (j + 0.5) * WIN_G;
        if (inAny(cx, cy, contours)) inside.set(`${i},${j}`, inAny(cx, cy, coreRings));
      }
    for (const [k, core] of inside) {
      const [i, j] = k.split(",").map(Number);
      for (const side of ORDER) {
        const { d, at } = ACROSS[side];
        if (inside.has(`${i + d[0]},${j + d[1]}`)) continue;
        const [line, pos] = at(i, j);
        (core ? cores : facade).add(sideKey(side, line, pos));
      }
    }
  }
  const by = new Map<string, number[]>();
  for (const k of facade) {
    const [s, l, p] = k.split(",");
    const key = `${s},${l}`;
    if (!by.has(key)) by.set(key, []);
    by.get(key)!.push(Number(p));
  }
  const stretches: Stretch[] = [];
  for (const [key, ps] of by) {
    const [s, l] = key.split(",");
    ps.sort((a, c) => a - c);
    let a = ps[0];
    for (let k = 1; k <= ps.length; k++)
      if (k === ps.length || ps[k] !== ps[k - 1] + 1) {
        stretches.push({ side: s as Side, line: Number(l), from: a, to: ps[k - 1] + 1 });
        if (k < ps.length) a = ps[k];
      }
  }
  stretches.sort((x, y) => SIDES.indexOf(x.side) - SIDES.indexOf(y.side) || x.line - y.line || x.from - y.from);
  const out = { facade, cores, stretches };
  if (b && typeof b === "object") facadeCache.set(b, out);
  return out;
}

/** The facade's cell sides of the building ("side,line,pos"), the same on every floor. */
export const facadeSides = (b: BuildingLike): ReadonlySet<string> => facadeOf(b).facade;
/** The sides of the building's outline on a core (no facade). */
export const coreSides = (b: BuildingLike): ReadonlySet<string> => facadeOf(b).cores;
/** The straight facade stretches, ordered by side (N, S, E, W), line and start, as the server orders them. */
export const stretchesOf = (b: BuildingLike): readonly Stretch[] => facadeOf(b).stretches;
/** The building's floors (its program's), at least 1. */
export function floorsOf(b: BuildingLike): number {
  const n = Math.trunc(Number(b?.program?.floors ?? 1));
  return Number.isFinite(n) ? Math.max(1, n || 1) : 1;
}

// ── the checks, in the server's words ──

/** Metres of a grid index, two decimals or three where the grid gives a half centimetre (the server's `_m`). */
function mOf(k: number): string {
  const s = (k * WIN_G).toFixed(3);
  return s.endsWith("0") ? s.slice(0, -1) : s;
}
const fmt = (v: number) => String(v);

function where(w: { floor: number; side: Side; line: number; from: number; to: number; apartment?: string | null }): string {
  const [a, b] = w.side === "N" || w.side === "S" ? ["y", "x"] : ["x", "y"];
  if (w.apartment) return `floor ${w.floor}, the wall at ${a} ${mOf(w.line)} m from ${b} ${mOf(w.from)} to ${mOf(w.to)} m`;
  return `floor ${w.floor}, the facade at ${a} ${mOf(w.line)} m from ${b} ${mOf(w.from)} to ${mOf(w.to)} m`;
}

function intOf(v: unknown, what: string): number {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new WindowError(`${what} must be a whole number of grid steps (0.625 m)`);
  return v;
}

function heightOf(v: unknown, what: string, top: number): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "number" || Number.isNaN(v)) throw new WindowError(`${what} must be a number of metres or null (the setting)`);
  const r = Math.round(v * 1e4) / 1e4;
  if (r < 0 || r > top) throw new WindowError(`${what} must lie between 0 and ${fmt(top)} m`);
  return r;
}

/** A window in place among the others of its version, else a WindowError in the server's words. A window on a loggia's
 *  wall (`apartment`, AP67, AP68) lies on that apartment's loggia's sides of `loggias` (per floor, `loggiaSides` of the
 *  plans shown; null: not checked), never across its door; it overlaps only windows of the same loggia's apartment. */
export function check(w: Win, facade: ReadonlySet<string>, cores: ReadonlySet<string>, floors: number, others: readonly Win[], loggias: LoggiaFloors | null = null): void {
  if (!SIDES.includes(w.side)) throw new WindowError(`side must be one of ${SIDES.join(", ")} (the way the facade faces out)`);
  if (!(w.floor >= 1 && w.floor <= Math.max(1, floors))) throw new WindowError(`floor must be 1 to ${floors} (the floors of the building)`);
  if (w.to <= w.from) throw new WindowError("a window is at least one module (0.625 m) wide: `to` must be past `from`");
  const apt = w.apartment ?? null;
  if (apt === null) {
    const off: number[] = [];
    for (let k = w.from; k < w.to; k++) if (!facade.has(sideKey(w.side, w.line, k))) off.push(k);
    if (off.length) {
      const onCore = off.some((k) => cores.has(sideKey(w.side, w.line, k)));
      throw new WindowError(`windows go on the facade only: ${where(w)} ` + (onCore ? "runs onto a core" : "is not all on one straight facade stretch of the building's outline"));
    }
  } else if (loggias) {
    const ls = loggias.get(w.floor);
    const mods: (LoggiaSide | undefined)[] = [];
    for (let k = w.from; k < w.to; k++) mods.push(ls?.get(sideKey(w.side, w.line, k)));
    if (mods.some((m) => !m || m.apartment !== apt)) throw new WindowError(`a window on a loggia's wall goes on a wall of the loggia of ${apt} in the plan shown: ${where(w)} is not all on one`);
    if (mods.some((m) => m!.kind === "door")) throw new WindowError(`${where(w)} runs across the door to the loggia of ${apt}`);
  }
  if (w.sill_m !== null && w.head_m !== null && w.sill_m >= w.head_m) throw new WindowError(`the sill (${fmt(w.sill_m)} m) must lie below the head (${fmt(w.head_m)} m)`);
  for (const o of others)
    if (o.id !== w.id && o.floor === w.floor && o.side === w.side && o.line === w.line && (o.apartment ?? null) === apt && o.from < w.to && w.from < o.to)
      throw new WindowError(`${where(w)} overlaps window ${o.id}`);
}

export type Applied = { windows: Win[]; next: number; done: string[] };

const isBool = (v: unknown, what: string): boolean => {
  if (typeof v !== "boolean") throw new WindowError(`${what} must be true or false`);
  return v;
};

/** The steps `ops` on the windows `wd` of building `b`, all or none (the server's `apply_ops`): the new list ordered by
 *  floor, side, line and start, the next free number and the ids each step touched; else a WindowError. The automatic
 *  placement's steps (AP66): `add` with `auto` (automatic, `by: "auto"`), `placed` and `apartment`; `move` and the
 *  heights of `set` make an automatic window the caller's (`by`); `set {auto}` makes it automatic again or the
 *  caller's; `remove` with `auto`; `switch` and `deleted` change no window (the server keeps them). */
export function applyOps(b: BuildingLike, wd: WinDoc, ops: unknown, at = "", by: unknown = "martin", loggias: LoggiaFloors | null = null): Applied {
  if (!Array.isArray(ops) || !ops.length) throw new WindowError("ops must be a list of steps (add, move, set, remove)");
  if (ops.length > MAX_OPS) throw new WindowError(`at most ${MAX_OPS} steps at once`);
  const { facade, cores } = facadeOf(b);
  const floors = floorsOf(b);
  let wins: Win[] = (wd.windows ?? []).map((w) => ({ ...w }));
  let nxt = Number(wd.next ?? 1) || 1;
  const done: string[] = [];
  ops.forEach((raw, k) => {
    const op = raw as Record<string, unknown>;
    if (!op || typeof op !== "object" || Array.isArray(op) || !["add", "move", "set", "remove", "switch", "deleted"].includes(op.op as string))
      throw new WindowError(`step ${k + 1}: op must be add, move, set or remove`);
    const kind = op.op as WinOp["op"];
    if (kind === "switch" || kind === "deleted") {
      const f = intOf(op.floor, "floor");
      if (!(f >= 1 && f <= Math.max(1, floors))) throw new WindowError(`step ${k + 1}: floor must be 1 to ${floors} (the floors of the building)`);
      isBool(op.on, "on");
      return;
    }
    let wid: string;
    if (kind === "add") {
      const given = op.id;
      if (given !== undefined && given !== null) {
        if (typeof given !== "string" || !ID_RE.test(given)) throw new WindowError(`step ${k + 1}: a window's id is W and a number`);
        if (wins.some((w) => w.id === given)) throw new WindowError(`step ${k + 1}: window ${given} exists already`);
        nxt = Math.max(nxt, Number(given.slice(1)) + 1);
        wid = given;
      } else {
        wid = `W${nxt}`;
        nxt += 1;
      }
      const automatic = op.auto !== undefined && op.auto !== null && isBool(op.auto, "auto");
      const w: Win = {
        id: wid,
        floor: intOf(op.floor, "floor"),
        side: op.side as Side,
        line: intOf(op.line, "line"),
        from: intOf(op.from, "from"),
        to: intOf(op.to, "to"),
        sill_m: heightOf(op.sill_m, "sill_m", MAX_SILL_M),
        head_m: heightOf(op.head_m, "head_m", MAX_HEAD_M),
        by: automatic ? "auto" : by,
        at,
      };
      if (typeof op.apartment === "string") w.apartment = op.apartment;
      if (op.placed && typeof op.placed === "object") w.placed = op.placed as Placed;
      check(w, facade, cores, floors, wins, loggias);
      wins.push(w);
    } else {
      const id = op.id;
      const w = wins.find((x) => x.id === id);
      if (!w) throw new WindowError(typeof id === "string" ? `step ${k + 1}: there is no window ${id}` : `step ${k + 1}: a step on a window names its id`);
      wid = w.id;
      if (kind === "remove") wins = wins.filter((x) => x.id !== wid);
      else {
        const n: Win = { ...w, at };
        const mine = by !== "auto" && n.by === "auto";
        if (kind === "move") {
          n.from = intOf(op.from, "from");
          n.to = intOf(op.to, "to");
          if (mine) n.by = by;
        } else {
          if ("sill_m" in op) {
            n.sill_m = heightOf(op.sill_m, "sill_m", MAX_SILL_M);
            if (mine) n.by = by;
          }
          if ("head_m" in op) {
            n.head_m = heightOf(op.head_m, "head_m", MAX_HEAD_M);
            if (mine) n.by = by;
          }
          if ("auto" in op) n.by = isBool(op.auto, "auto") ? "auto" : by !== "auto" ? by : "martin";
        }
        check(n, facade, cores, floors, wins, loggias);
        wins = wins.map((x) => (x.id === wid ? n : x));
      }
    }
    done.push(wid);
  });
  wins.sort((x, y) => x.floor - y.floor || SIDES.indexOf(x.side) - SIDES.indexOf(y.side) || x.line - y.line || x.from - y.from || (x.apartment ?? "").localeCompare(y.apartment ?? ""));
  return { windows: wins, next: nxt, done };
}

/** Whether a window is the automatic placement's now (AP66). */
export const isAuto = (w: { by?: unknown }): boolean => w.by === "auto";

/** The steps that undo `ops` applied to `before` (in reverse order): an add removed, a move moved back, a set set back,
 *  a removal added again with its id and heights. `ids` the ids `applyOps` gave the steps (`done`). An automatic window
 *  The architect moved, resized or set is made automatic again, one they removed is put back automatic (and forgotten as
 *  deleted: the server's `add` with `placed`). */
export function inverseOps(before: readonly Win[], ops: readonly WinOp[], ids: readonly string[]): WinOp[] {
  let cur = before.map((w) => ({ ...w }));
  const inv: WinOp[] = [];
  ops.forEach((op, k) => {
    if (op.op === "switch" || op.op === "deleted") return;
    const id = ids[k];
    if (op.op === "add") {
      inv.push(op.auto ? { op: "remove", id, auto: true } : { op: "remove", id });
      cur.push({ id, floor: op.floor, side: op.side, line: op.line, from: op.from, to: op.to, sill_m: op.sill_m ?? null, head_m: op.head_m ?? null, by: op.auto ? "auto" : "martin", ...(op.apartment ? { apartment: op.apartment } : {}), ...(op.placed ? { placed: op.placed } : {}) });
      return;
    }
    const w = cur.find((x) => x.id === id);
    if (!w) return;
    const wasAuto = isAuto(w);
    if (op.op === "remove") {
      const back: WinOp = { op: "add", id: w.id, floor: w.floor, side: w.side, line: w.line, from: w.from, to: w.to, sill_m: w.sill_m, head_m: w.head_m };
      if (wasAuto) back.auto = true;
      if (w.apartment) back.apartment = w.apartment;
      if (w.placed) back.placed = w.placed;
      inv.push(back);
      cur = cur.filter((x) => x.id !== id);
    } else if (op.op === "move") {
      if (wasAuto) inv.push({ op: "set", id, auto: true });
      inv.push({ op: "move", id, from: w.from, to: w.to });
      w.from = op.from;
      w.to = op.to;
      if (wasAuto) w.by = "martin";
    } else {
      const back: WinOp = { op: "set", id };
      if ("sill_m" in op || "head_m" in op) {
        back.sill_m = w.sill_m;
        back.head_m = w.head_m;
      }
      if ("auto" in op) back.auto = wasAuto;
      else if (wasAuto) back.auto = true;
      inv.push(back);
      if ("sill_m" in op) w.sill_m = op.sill_m ?? null;
      if ("head_m" in op) w.head_m = op.head_m ?? null;
      if ("auto" in op) w.by = op.auto ? "auto" : "martin";
      else if (wasAuto) w.by = "martin";
    }
  });
  return inv.reverse();
}

// ── the walls of the loggias (AP67, AP68) ──

/** A grid side on a loggia's wall: the loggia's apartment, `back` (a room of its own apartment, `room`), `side` (another
 *  apartment `other`, a core or the hall) or `door` (a door of the plan lies on it). Keyed `sideKey(side, line, pos)`,
 *  `side` the way it faces the loggia. */
export type LoggiaSide = { apartment: string; kind: "back" | "side" | "door"; room: string | null; other: string | null };
export type LoggiaMap = ReadonlyMap<string, LoggiaSide>;
/** Per floor (from 1) the loggias' walls of the plans shown. */
export type LoggiaFloors = ReadonlyMap<number, LoggiaMap>;
type LoggiaPlan = { rooms?: readonly { key?: string; type?: string | null; name?: string | null; rings?: readonly (readonly (readonly number[])[])[] }[]; doors?: readonly unknown[] };

const OUTDOOR_TYPES: ReadonlySet<string> = new Set(["Loggia"]);
const STEP: readonly [Side, number, number][] = [["S", 0, -1], ["N", 0, 1], ["W", -1, 0], ["E", 1, 0]];
const OPP: Record<Side, Side> = { S: "N", N: "S", W: "E", E: "W" };

function cellsIn(rings: readonly (readonly (readonly number[])[])[] | undefined): Set<string> {
  const out = new Set<string>();
  const pts = (rings ?? []).flat();
  if (!pts.length) return out;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const i0 = Math.floor(Math.min(...xs) / WIN_G + 1e-6);
  const i1 = Math.ceil(Math.max(...xs) / WIN_G - 1e-6);
  const j0 = Math.floor(Math.min(...ys) / WIN_G + 1e-6);
  const j1 = Math.ceil(Math.max(...ys) / WIN_G - 1e-6);
  const rs = (rings ?? []) as unknown as (readonly [number, number])[][];
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) if (inRingsEO((i + 0.5) * WIN_G, (j + 0.5) * WIN_G, rs)) out.add(`${i},${j}`);
  return out;
}

/** Even-odd over every ring together (the flags' `in_rings`). */
function inRingsEO(x: number, y: number, rings: readonly (readonly (readonly number[])[])[]): boolean {
  let inside = false;
  for (const ring of rings) {
    const n = ring.length;
    for (let k = 0; k < n; k++) {
      const [x1, y1] = ring[k];
      const [x2, y2] = ring[(k + 1) % n];
      if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
    }
  }
  return inside;
}

function doorSides(doors: readonly unknown[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const d of doors ?? []) {
    const o = d as { a?: readonly number[]; b?: readonly number[] } | readonly (readonly number[])[];
    const a = Array.isArray(o) ? o[0] : (o as { a?: readonly number[] }).a;
    const b = Array.isArray(o) ? o[1] : (o as { b?: readonly number[] }).b;
    if (!a || !b) continue;
    if (Math.abs(a[1] - b[1]) < 1e-6) {
      const line = Math.round(a[1] / WIN_G);
      for (let k = Math.round(Math.min(a[0], b[0]) / WIN_G); k < Math.round(Math.max(a[0], b[0]) / WIN_G); k++) out.add(`h|${line}|${k}`);
    } else if (Math.abs(a[0] - b[0]) < 1e-6) {
      const line = Math.round(a[0] / WIN_G);
      for (let k = Math.round(Math.min(a[1], b[1]) / WIN_G); k < Math.round(Math.max(a[1], b[1]) / WIN_G); k++) out.add(`v|${line}|${k}`);
    }
  }
  return out;
}

/** Whether two answers of the loggias' walls say the same (the same floors, sides and what each side is), whatever
 *  their objects: the page asks again whenever a plan is handed anew, and only a change of the walls is news (H166). */
export function sameLoggias(a: LoggiaFloors | null, b: LoggiaFloors | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.size !== b.size) return false;
  for (const [floor, sa] of a) {
    const sb = b.get(floor);
    if (!sb || sb.size !== sa.size) return false;
    for (const [k, x] of sa) {
      const y = sb.get(k);
      if (!y || y.apartment !== x.apartment || y.kind !== x.kind || y.room !== x.room || y.other !== x.other) return false;
    }
  }
  return true;
}

/** The walls of the loggias of one floor (the server's `windows.loggia_sides`): every grid side between a cell of a
 *  loggia of the plans shown and a warm cell inside the building's outline (`contour`); a side to another loggia or to
 *  the outside is none. */
export function loggiaSides(plans: readonly { id: string; plan: LoggiaPlan | null }[], contour: readonly (readonly (readonly number[])[])[]): Map<string, LoggiaSide> {
  const owner = new Map<string, { apt: string; type: string | null; name: string | null }>();
  const cellsOfRoom = new Map<object, Set<string>>();
  for (const { id, plan } of plans)
    for (const r of plan?.rooms ?? []) {
      const cs = cellsIn(r.rings);
      cellsOfRoom.set(r, cs);
      for (const c of cs) owner.set(c, { apt: id, type: r.type ?? null, name: r.name ?? null });
    }
  const out = new Map<string, LoggiaSide>();
  for (const { id, plan } of [...plans].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const doors = doorSides(plan?.doors);
    for (const r of plan?.rooms ?? []) {
      if (!OUTDOOR_TYPES.has(r.type ?? "")) continue;
      const mine = cellsOfRoom.get(r)!;
      for (const c of [...mine].sort()) {
        const [i, j] = c.split(",").map(Number);
        for (const [s, di, dj] of STEP) {
          const n = `${i + di},${j + dj}`;
          if (mine.has(n) || !inRingsEO((i + di + 0.5) * WIN_G, (j + dj + 0.5) * WIN_G, contour)) continue;
          const o = owner.get(n);
          if (o && OUTDOOR_TYPES.has(o.type ?? "")) continue;
          const ws = OPP[s];
          const [line, pos] = ACROSS[ws].at(i + di, j + dj);
          const own = !!o && o.apt === id;
          const ax = ws === "N" || ws === "S" ? "h" : "v";
          const kind = doors.has(`${ax}|${line}|${pos}`) ? "door" : own ? "back" : "side";
          out.set(sideKey(ws, line, pos), { apartment: id, kind, room: own ? o!.name : null, other: o && !own ? o.apt : null });
        }
      }
    }
  }
  return out;
}

/** The loggias' walls as stretches a window may be drawn on by hand (AP68): per apartment, side and line the runs of
 *  consecutive sides that are no door, each with its apartment; with `doors` the doors' sides too (where a window a door
 *  now crosses is still picked, to move or remove it). */
export function loggiaStretches(ls: LoggiaMap, doors = false): Stretch[] {
  const by = new Map<string, number[]>();
  for (const [k, v] of ls) {
    if (v.kind === "door" && !doors) continue;
    const [s, l, p] = k.split(",");
    const key = `${v.apartment}|${s}|${l}`;
    if (!by.has(key)) by.set(key, []);
    by.get(key)!.push(Number(p));
  }
  const out: Stretch[] = [];
  for (const [key, ps] of by) {
    const [apt, s, l] = key.split("|");
    ps.sort((a, c) => a - c);
    let a = ps[0];
    for (let k = 1; k <= ps.length; k++)
      if (k === ps.length || ps[k] !== ps[k - 1] + 1) {
        out.push({ side: s as Side, line: Number(l), from: a, to: ps[k - 1] + 1, apartment: apt });
        if (k < ps.length) a = ps[k];
      }
  }
  out.sort((x, y) => SIDES.indexOf(x.side) - SIDES.indexOf(y.side) || x.line - y.line || x.from - y.from);
  return out;
}

/** Whether a window shows on the plans shown (the server's `windows.active`): a facade window always, one on a
 *  loggia's wall while that apartment's plan has the loggia's wall under its every module. */
export function windowShown(w: Win, loggias: LoggiaFloors | null): boolean {
  if (!w.apartment) return true;
  const ls = loggias?.get(w.floor);
  if (!ls) return false;
  for (let k = w.from; k < w.to; k++) if (ls.get(sideKey(w.side, w.line, k))?.apartment !== w.apartment) return false;
  return true;
}

// ── geometry ──

/** The axis a side's line runs along: "h" (N and S: the line is y = line, the window runs along x), else "v". */
export const axisOf = (side: Side): "h" | "v" => (side === "N" || side === "S" ? "h" : "v");
/** The outward unit normal of a side. */
export const outwardOf = (side: Side): XY => (side === "S" ? [0, -1] : side === "N" ? [0, 1] : side === "W" ? [-1, 0] : [1, 0]);

/** A window's or a stretch's ends in world metres of its floor (the floor's place in the stack not added). */
export function segOf(w: { side: Side; line: number; from: number; to: number }, g = WIN_G): { a: XY; b: XY } {
  return axisOf(w.side) === "h" ? { a: [w.from * g, w.line * g], b: [w.to * g, w.line * g] } : { a: [w.line * g, w.from * g], b: [w.line * g, w.to * g] };
}

/** The window as the daylight's lit window (studio/daylight.ts `LitWindow`): its ends, sill and head (the settings where
 *  it keeps none). */
export function litOf(w: Win, defaults: { sill: number; head: number }, g = WIN_G): { a: XY; b: XY; sill: number; head: number } {
  const s = segOf(w, g);
  return { a: s.a, b: s.b, sill: w.sill_m ?? defaults.sill, head: w.head_m ?? defaults.head };
}

/** The windows of one floor (from 1). */
export const onFloor = (wins: readonly Win[], floor: number): Win[] => wins.filter((w) => w.floor === floor);

/** The stretch a window lies on. */
export const stretchOfWin = (stretches: readonly Stretch[], w: Win): Stretch | null =>
  stretches.find((s) => s.side === w.side && s.line === w.line && s.from <= w.from && w.to <= s.to) ?? null;

/** Where a world point of a floor lies on a facade stretch: the stretch, the position along it in grid steps (a
 *  fraction) and the distance out from its line in metres (negative inward). Taken within `band` [inward, outward]
 *  metres of the line (the wall's room face to its cladding, with the pick tolerance) and along the stretch. The
 *  nearest line wins. */
export function facadeAt(stretches: readonly Stretch[], p: XY, band: { inward: number; outward: number }, g = WIN_G): { stretch: Stretch; along: number; out: number } | null {
  let best: { stretch: Stretch; along: number; out: number } | null = null;
  for (const s of stretches) {
    const h = axisOf(s.side) === "h";
    const n = outwardOf(s.side);
    const across = h ? p[1] - s.line * g : p[0] - s.line * g;
    const out = across * (h ? n[1] : n[0]);
    const along = (h ? p[0] : p[1]) / g;
    if (out < -band.inward || out > band.outward || along < s.from - 1e-9 || along > s.to + 1e-9) continue;
    if (!best || Math.abs(out) < Math.abs(best.out)) best = { stretch: s, along, out };
  }
  return best;
}

/** The free stretch of the line around a grid position: from the stretch's start or the end of the window before it to
 *  the stretch's end or the start of the window after it; null when the position lies inside a window. */
export function freeAround(s: Stretch, others: readonly Win[], pos: number): [number, number] | null {
  let lo = s.from;
  let hi = s.to;
  for (const w of others) {
    if (w.side !== s.side || w.line !== s.line || w.to <= s.from || w.from >= s.to) continue;
    if (pos > w.from + 1e-9 && pos < w.to - 1e-9) return null;
    if (w.to <= pos + 1e-9) lo = Math.max(lo, w.to);
    if (w.from >= pos - 1e-9) hi = Math.min(hi, w.from);
  }
  return hi > lo ? [lo, hi] : null;
}

/** A new window dragged along a stretch from `a0` to `a1` (grid steps, fractions): from the grid point nearest the press
 *  to the grid point nearest the pointer, at least `min` modules (the default width, WINDOWS.md open point 5) in the
 *  drag's direction, kept inside the free stretch around the press (a corner, a core, a neighbouring window stop it);
 *  null when no module is free there. */
export function placeSpan(s: Stretch, others: readonly Win[], a0: number, a1: number, min: number): { from: number; to: number } | null {
  const free = freeAround(s, others, Math.min(Math.max(a0, s.from), s.to));
  if (!free) return null;
  const [lo, hi] = free;
  const p0 = Math.min(Math.max(Math.round(a0), lo), hi);
  const p1 = Math.min(Math.max(Math.round(a1), lo), hi);
  const dir = a1 >= a0 ? 1 : -1;
  let from = Math.min(p0, p1);
  let to = Math.max(p0, p1);
  const m = Math.max(1, Math.round(min));
  if (to - from < m) {
    if (dir > 0) {
      from = p0;
      to = Math.min(hi, p0 + m);
      if (to - from < m) from = Math.max(lo, to - m);
    } else {
      to = p0;
      from = Math.max(lo, p0 - m);
      if (to - from < m) to = Math.min(hi, from + m);
    }
  }
  return to > from ? { from, to } : null;
}

/** The limits a window may move or grow within on its stretch: the stretch's ends and its neighbours'. */
export function limitsOf(w: Win, s: Stretch, others: readonly Win[]): [number, number] {
  let lo = s.from;
  let hi = s.to;
  for (const o of others) {
    if (o.id === w.id || o.floor !== w.floor || o.side !== w.side || o.line !== w.line) continue;
    if (o.to <= w.from) lo = Math.max(lo, o.to);
    if (o.from >= w.to) hi = Math.min(hi, o.from);
  }
  return [lo, hi];
}

/** A window moved along its wall by `delta` grid steps (rounded), stopped at its limits. */
export function moveSpan(w: Win, s: Stretch, others: readonly Win[], delta: number): { from: number; to: number } {
  const [lo, hi] = limitsOf(w, s, others);
  const d = Math.min(Math.max(Math.round(delta), lo - w.from), hi - w.to);
  return { from: w.from + d, to: w.to + d };
}

/** A window's end dragged to `pos` (grid steps): the end at the grid point nearest it, stopped at its limits and at the
 *  other end (width 0: dragged onto the other end, the window goes, WINDOWS.md 1). */
export function endSpan(w: Win, end: "from" | "to", s: Stretch, others: readonly Win[], pos: number): { from: number; to: number } {
  const [lo, hi] = limitsOf(w, s, others);
  const p = Math.round(pos);
  return end === "from" ? { from: Math.min(Math.max(p, lo), w.to), to: w.to } : { from: w.from, to: Math.max(Math.min(p, hi), w.from) };
}

/** A window's width in metres. */
export const widthOf = (w: { from: number; to: number }, g = WIN_G): number => (w.to - w.from) * g;
