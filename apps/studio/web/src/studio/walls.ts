// The walls of a floor as timber panels (AP47, AP48, AP51; WALLS.md sections 2 and 5, package W1; H128;
// the rule set R133 of WALLS_RESEARCH.md 7.1, H135), pure functions in the world metres of the canvas. Every
// wall is a CLT panel centred on its grid line, the facade's too; the facade's insulation and cladding lie outside it on
// the cold side, drawn as the true offset rings of the warm floor with square corners (the floor grown by half a panel,
// by half a panel plus the insulation, and by the whole facade). How the panels come together at every grid point
// (R133 rules 2 and 3; a port of scratch/H125/panels.py `resolve` with the tie-break of scratch/H133/compare.py
// `FloorX`): the wall of the higher rank runs through (core, party wall and divider, facade, interior, free-standing; a
// non-load-bearing wall always butts), between equals the bar of a T, else the wall in the building's long direction
// (`WallGrid.longAxis`, the longer side of the floor's outline). One storey-high panel per wall between the junctions
// where it must stop; a panel longer than 13.5 m as built (R133 rule 5, `MAX_PANEL_M`) is split at the grid point
// nearest its middle where a wall meets it, else at the grid point nearest its middle that lies in no door
// (scratch/H134/r133.py `split_r133`); every door is cut through its panel (and a facade door through the layers), kept
// clear of a panel meeting its end; a loggia's railing lies in the facade's outer plane; a joint is where a panel butts
// against another or is split. The rooms' level draws the floor as one solid shape (`solid`, the union's outline, so no
// seam between its pieces) without joints, pure ink (AP51); the plan editor and the try-out page draw an apartment's own
// panels in the floor's context (`ownShapes`). From the furniture level (W2, H129) the same shapes in their structure:
// the load-bearing panels apart from the light ones (`bearing`, `light`), the railing as a thin band (`railBands`), the
// load-bearing panels as one shape with its dark outline along the faces and free ends only (`faces`, `outlineOf`), a
// joint between two of them (`seams`; H130) drawn from face to face (H131), and the 0.625 m
// grid as short ticks on the panels' room-side faces (`WallGrid.ticks`, `ticks`; R133 rule 8, H134): at every grid
// point inside a load-bearing panel, on each face no wall meets there that is not the facade's insulated face, none in
// a door's gap. The panel's thickness is the tools' number (`panel_m` in the drawing the server sends, H127; `panelOf`),
// the facade's layers are settings (look.ts WALLS_LOOK). The furniture level takes the line weights of a construction
// plan (AP57 (a), H145: `planWeights`) and draws the insulation as a wave over its straight runs (`waveRuns`, `wavePath`,
// `structureOf`). The windows on the facade (WINDOWS.md 1, W1; H153; studio/windows.ts) as an architect's plan cut at about
// 1.1 m, through the window (AP62, H161): each window the architect drew is cut through the panel (the jambs, the panel's ends
// its inner reveal, *Laibung*) and through the facade's layers, kept clear of a panel meeting its end; its frame sits on
// the panel's outer face in the insulation's plane, and the insulation and the cladding lap over the frame's outer edge
// (`WINDOW_M`); it is handed back as an opening (`openingsOf`, `FloorShapes.openings`) whose parts are drawn in its gap
// (`windowParts`: the frame and the glass cut, the parapet below the sill seen, nothing above the head). The walls
// between a room and a loggia are plain walls (AP62: no automatic windows). Nothing here changes a plan, a check, a
// measure or the archive.
import { mullionParts } from "./mullion";
import type { Placed, XY } from "../design/model";
import { GRID_M, doorsToDraw, drawnWidth, inRings, planDoors, planWalls } from "./canvasDraw";
import type { DoorMark, DrawnLists, Seg } from "./canvasDraw";
import { DEFAULT_SETTINGS } from "./settings";
import type { DoorWidths } from "./settings";

/** The doors' drawn widths while none are given (the settings' defaults, look.ts). */
const DOOR_DRAWN_M: DoorWidths = DEFAULT_SETTINGS.doors;
/**
 * The thickness of every CLT panel in metres while the drawing the server sends carries none: the tools own the one
 * number (`panel_m` in the drawing, H127; the CLT 150 mm of the structural model, WALLS.md section 1) and the page reads
 * it from there (`panelOf`). Not a setting.
 */
export const PANEL_M = 0.15;

// ------------------------------------------------------------------------------------------------- the spaces --

/** What a grid cell holds: outside the building, a core or public corridor, or an apartment (with the room of its plan
 *  drawn, if any; `hidden` an apartment another layer draws itself, `own` the apartment drawn by `ownShapes`). `hall`
 *  marks the shared circulation, a public corridor or a stair core: two of them meet without a wall (IN113, H344). */
export type Space =
  | { k: "out" }
  | { k: "core"; id: string; hall?: boolean }
  | { k: "apt"; apt: string; room: string | null; type: string | null; hidden?: boolean; own?: boolean };

const OUT: Space = { k: "out" };
/** The room types that are outdoor zones (cold): a loggia. */
export const OUTDOOR: ReadonlySet<string> = new Set(["Loggia"]);

/** A space is cold outside the building and in an outdoor zone; warm everywhere else (rooms, apartments without a plan,
 *  cores, corridors). */
export const isCold = (s: Space): boolean => s.k === "out" || (s.k === "apt" && s.type !== null && OUTDOOR.has(s.type));

/**
 * The kind of a grid side from its two spaces (WALLS.md 2.1): `f` facade (warm against cold), `r` railing (outside
 * against an outdoor zone), `q` divider (an outdoor zone against another), `c` core or corridor boundary, `p` apartment
 * boundary, `i` interior wall, `w` free-standing wall, `o` room line (open, no wall).
 */
export type WallKind = "f" | "q" | "c" | "p" | "i" | "w" | "o" | "r";
const WALL: ReadonlySet<WallKind> = new Set<WallKind>(["f", "q", "c", "p", "i", "w"]);
const RAIL_KINDS: ReadonlySet<WallKind> = new Set<WallKind>(["r"]);
const OPEN_KINDS: ReadonlySet<WallKind> = new Set<WallKind>(["o"]);
const LAYER_KINDS: ReadonlySet<WallKind> = new Set<WallKind>(["f", "q", "r"]);
/** Who runs through (WALLS.md 2.2 b): core 6, apartment boundary and divider 5, facade 4, interior 3, free-standing 2. */
export const RANK: Readonly<Record<string, number>> = { c: 6, p: 5, q: 5, f: 4, i: 3, w: 2 };

export type Dir = "E" | "W" | "N" | "S";
const DIRS: readonly Dir[] = ["E", "W", "N", "S"];
const AXIS: Readonly<Record<Dir, "x" | "y">> = { E: "x", W: "x", N: "y", S: "y" };
/** A side `h` runs along x from node (pos, line) to (pos + 1, line); a side `v` along y from (line, pos) to (line, pos + 1). */
export type Ax = "h" | "v";
/** How a panel ends at a grid point: `t` through (half a panel past it), `b` butting (half a panel short, against the
 *  through panel's face), `j` flush (a load-bearing wall going on as a light one, or a panel split for its length,
 *  R133 rule 5), `o` a divider stopping at the facade's cladding, `O` a divider reaching the facade's outer plane, 0
 *  flush (a free end). */
export type End = "t" | "b" | "j" | "o" | "O" | 0;

export const sideKey = (ax: Ax, line: number, pos: number): string => `${ax}${line}:${pos}`;

export type Side = { ax: Ax; line: number; pos: number; k: WallKind; c: number; nb: boolean; a: Space; b: Space };
export type Resolved = { ext: Partial<Record<Dir, End>>; axis: "x" | "y" | null; pass: "x" | "y" | null };
export type Panel = { ax: Ax; line: number; lo: number; hi: number; el: End; eh: End; nb: boolean; k: WallKind; kinds: Record<string, number> };
/** A railing run: its ends `d` at a facade's cladding, `q` at a divider's face, `x` meeting another railing, 0 free. */
export type Railing = { ax: Ax; line: number; lo: number; hi: number; c: number; el: "d" | "q" | "x" | 0; eh: "d" | "q" | "x" | 0 };
/** A face of a panel: -1 the low one (toward smaller y of an `h` panel, smaller x of a `v` one), 1 the high one. */
export type Face = -1 | 1;
/** A grid point inside a load-bearing panel (R133 rule 8; scratch/H134/r133.py `ticks_of`): on the line `line` of axis
 *  `ax` at grid position `q`, at `v` along the axis, the panel's axis at `at`; `free` the faces no wall meets there,
 *  `room` those of them that are not the facade's insulated (cold) face, where its tick is drawn; `sides` the panel's
 *  sides beside it, in order along the axis (the tick is drawn with the last, the one after the point where it has one). */
export type Tick = { ax: Ax; line: number; q: number; v: number; at: number; free: Face[]; room: Face[]; sides: Side[] };
/** A door's opening on a grid line (from the plans' doors and the entrances): `lo` to `hi` along the axis `ax`, the
 *  line at `at` (world metres). No panel is split inside one (R133 rule 5). */
export type DoorSpan = { ax: Ax; at: number; lo: number; hi: number };
export type Junction = { node: XY; shape: string; kinds: string[]; through: string[]; butt: string[]; envelope: string; open: number; rail: number };

function kindOf(a: Space, b: Space): [WallKind | null, number] {
  const ca = isCold(a);
  const cb = isCold(b);
  if (ca && cb) {
    if ((a.k === "out") !== (b.k === "out")) return ["r", a.k === "out" ? -1 : 1];
    if (a.k === "apt" && b.k === "apt" && (a.apt !== b.apt || a.room !== b.room)) return ["q", 0];
    return [null, 0];
  }
  if (ca !== cb) return ["f", ca ? -1 : 1];
  // IN113 (H344): a corridor opens onto the stair core's landing (and onto another corridor) with no wall and no door
  if (a.k === "core" && b.k === "core") return a.id !== b.id && !(a.hall && b.hall) ? ["c", 0] : [null, 0];
  if (a.k === "core" || b.k === "core") return ["c", 0];
  if (a.k !== "apt" || b.k !== "apt") return [null, 0];
  if (a.apt !== b.apt) return ["p", 0];
  if (a.room === b.room) return [null, 0];
  return ["i", 0];
}

/** The longest panel as built, in metres (R133 rule 5: a margin under the 13.6 m load length of a standard trailer);
 *  a longer one is split. */
export const MAX_PANEL_M = 13.5;

const cmpKeys = (a: number[], b: number[]): number => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

/**
 * A floor on the 0.625 m grid: its cells (`at`), the kinds of their sides, how the panels meet at each grid point, the
 * panels, the railings and the junctions. Node (I, J) lies at (x0 + I g, y0 + J g); cell (i, j) between nodes (i, j)
 * and (i + 1, j + 1). `light` holds the sides that are not load-bearing, `free` the sides of free-standing walls,
 * `opened` the sides opened as room lines (all by `sideKey`).
 */
export class WallGrid {
  readonly light = new Set<string>();
  readonly free = new Set<string>();
  readonly opened = new Set<string>();
  /** The doors' openings: no panel is split inside one (`gridOf` fills it from the plans' doors and the entrances). */
  readonly doorSpans: DoorSpan[] = [];
  /** The panel's thickness the lengths as built are measured with (the split, R133 rule 5); `floorShapes` and
   *  `ownShapes` set the drawing's before the panels are read. */
  panel = PANEL_M;
  private longMemo: "x" | "y" | null = null;
  private sidesMemo: Map<string, Side> | null = null;
  private panelsMemo: Panel[] | null = null;
  private readonly resMemo = new Map<string, Resolved>();

  constructor(
    readonly g: number,
    readonly x0: number,
    readonly y0: number,
    readonly w: number,
    readonly h: number,
    private readonly cells: readonly Space[],
  ) {}

  at(i: number, j: number): Space {
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? OUT : this.cells[j * this.w + i];
  }

  /** The world coordinate of node index `n` along x (`h` sides' positions, `v` sides' lines) or y. */
  nx(n: number): number {
    return this.x0 + n * this.g;
  }

  ny(n: number): number {
    return this.y0 + n * this.g;
  }

  /** Along a side's axis: the coordinate of position `n`; across it: the coordinate of its line. */
  along(ax: Ax, n: number): number {
    return ax === "h" ? this.nx(n) : this.ny(n);
  }

  across(ax: Ax, line: number): number {
    return ax === "h" ? this.ny(line) : this.nx(line);
  }

  /** The building's long direction (R133 rule 3): the longer side of the box around every cell that is not outside
   *  (the floor's outline), x when both are as long. */
  get longAxis(): "x" | "y" {
    if (this.longMemo) return this.longMemo;
    let i0 = Infinity;
    let i1 = -Infinity;
    let j0 = Infinity;
    let j1 = -Infinity;
    for (let j = 0; j < this.h; j++)
      for (let i = 0; i < this.w; i++)
        if (this.cells[j * this.w + i].k !== "out") {
          i0 = Math.min(i0, i);
          i1 = Math.max(i1, i);
          j0 = Math.min(j0, j);
          j1 = Math.max(j1, j);
        }
    this.longMemo = j1 - j0 > i1 - i0 ? "y" : "x";
    return this.longMemo;
  }

  /** Every side with a kind (walls, room lines, railings). */
  sides(): Map<string, Side> {
    if (this.sidesMemo) return this.sidesMemo;
    const out = new Map<string, Side>();
    const put = (ax: Ax, line: number, pos: number, a: Space, b: Space) => {
      const key = sideKey(ax, line, pos);
      let [k, c] = kindOf(a, b);
      if (this.free.has(key)) [k, c] = ["w", 0];
      if (this.opened.has(key)) [k, c] = ["o", 0];
      if (k) out.set(key, { ax, line, pos, k, c, nb: (k === "i" || k === "w") && this.light.has(key), a, b });
    };
    for (let I = 0; I <= this.w; I++) for (let j = 0; j < this.h; j++) put("v", I, j, this.at(I - 1, j), this.at(I, j));
    for (let J = 0; J <= this.h; J++) for (let i = 0; i < this.w; i++) put("h", J, i, this.at(i, J - 1), this.at(i, J));
    this.sidesMemo = out;
    return out;
  }

  static armKey(I: number, J: number, d: Dir): string {
    return d === "E" ? sideKey("h", J, I) : d === "W" ? sideKey("h", J, I - 1) : d === "N" ? sideKey("v", I, J) : sideKey("v", I, J - 1);
  }

  /** The sides of the given kinds on the four arms of node (I, J). */
  arms(I: number, J: number, kinds: ReadonlySet<WallKind> = WALL): Partial<Record<Dir, Side>> {
    const s = this.sides();
    const out: Partial<Record<Dir, Side>> = {};
    for (const d of DIRS) {
      const x = s.get(WallGrid.armKey(I, J, d));
      if (x && kinds.has(x.k)) out[d] = x;
    }
    return out;
  }

  /** How the panels meet at node (I, J) (WALLS.md 2.2; R133 rules 2 and 3: between equals the bar of a T, else the
   *  long direction). */
  resolve(I: number, J: number): Resolved {
    const mk = `${I}:${J}`;
    const memo = this.resMemo.get(mk);
    if (memo) return memo;
    const res: Resolved = { ext: {}, axis: null, pass: null };
    this.resMemo.set(mk, res);
    const A = { ...this.arms(I, J) };
    const present = () => DIRS.filter((d) => A[d]);
    if (!present().length) return res;
    // a divider between two outdoor zones stays outside the envelope: it butts against the facade's cladding ('o'), and
    // at the outline, between two railings, it reaches the facade's outer plane ('O')
    const cold = present().filter((d) => A[d]!.k === "q");
    if (cold.length && present().some((d) => A[d]!.k === "f")) {
      for (const d of cold) {
        res.ext[d] = "o";
        delete A[d];
      }
    } else if (cold.length && cold.length === present().length && Object.keys(this.arms(I, J, RAIL_KINDS)).length) {
      for (const d of cold) res.ext[d] = "O";
      return res;
    }
    const ds = present();
    if (!ds.length) return res;
    if (ds.length === 1) {
      res.ext[ds[0]] = 0;
      return res;
    }
    const keyOf = (ax: "x" | "y"): number[] => {
      const arms = ds.filter((d) => AXIS[d] === ax);
      const lb = arms.filter((d) => !A[d]!.nb);
      const top = (xs: Dir[]) => Math.max(0, ...xs.map((d) => RANK[A[d]!.k] ?? 0));
      return [lb.length ? 1 : 0, top(lb), lb.length, arms.length, top(arms), ax === this.longAxis ? 1 : 0];
    };
    const T: "x" | "y" = cmpKeys(keyOf("x"), keyOf("y")) >= 0 ? "x" : "y";
    res.axis = T;
    const on = ds.filter((d) => AXIS[d] === T);
    const off = ds.filter((d) => AXIS[d] !== T);
    if (on.length === 2 && !off.length && A[on[0]]!.nb !== A[on[1]]!.nb) {
      for (const d of on) res.ext[d] = "j";   // a collinear change from load-bearing to light: both flush at the node
      return res;
    }
    if (on.length === 2 && A[on[0]]!.nb === A[on[1]]!.nb) {
      res.pass = T;
      for (const d of on) res.ext[d] = "t";
    } else {
      const lbOn = on.filter((e) => !A[e]!.nb);
      for (const d of on) res.ext[d] = !A[d]!.nb || !lbOn.length ? "t" : "b";
    }
    for (const d of off) res.ext[d] = "b";
    return res;
  }

  /** Warm cells among the four around node (I, J). */
  warmQuadrants(I: number, J: number): number {
    let n = 0;
    for (const di of [-1, 0]) for (const dj of [-1, 0]) if (!isCold(this.at(I + di, J + dj))) n++;
    return n;
  }

  /** The panels: a wall's sides on one line, joined through every node where the line runs through, each longer than
   *  `MAX_PANEL_M` as built split (`splitLong`). */
  panels(): Panel[] {
    if (this.panelsMemo) return this.panelsMemo;
    const lines = new Map<string, Side[]>();
    for (const s of this.sides().values()) {
      if (!WALL.has(s.k)) continue;
      const k = `${s.ax}${s.line}`;
      const l = lines.get(k);
      if (l) l.push(s);
      else lines.set(k, [s]);
    }
    const raw: { ax: Ax; line: number; lo: number; hi: number; kinds: WallKind[]; nb: boolean }[] = [];
    for (const ss of lines.values()) {
      ss.sort((p, q) => p.pos - q.pos);
      let cur: (typeof raw)[number] | null = null;
      for (const s of ss) {
        const p = s.pos;
        if (cur && cur.hi === p) {
          const r = s.ax === "h" ? this.resolve(p, s.line) : this.resolve(s.line, p);
          if (r.pass === (s.ax === "h" ? "x" : "y")) {
            cur.hi = p + 1;
            cur.kinds.push(s.k);
            continue;
          }
        }
        if (cur) raw.push(cur);
        cur = { ax: s.ax, line: s.line, lo: p, hi: p + 1, kinds: [s.k], nb: s.nb };
      }
      if (cur) raw.push(cur);
    }
    const out: Panel[] = raw.map((pn) => {
      const lo = pn.ax === "h" ? this.resolve(pn.lo, pn.line) : this.resolve(pn.line, pn.lo);
      const hi = pn.ax === "h" ? this.resolve(pn.hi, pn.line) : this.resolve(pn.line, pn.hi);
      const kinds: Record<string, number> = {};
      for (const k of pn.kinds) kinds[k] = (kinds[k] ?? 0) + 1;
      let k: WallKind = pn.kinds[0];
      for (const [x, n] of Object.entries(kinds)) if (RANK[x] > RANK[k] || (RANK[x] === RANK[k] && n > kinds[k])) k = x as WallKind;
      return { ax: pn.ax, line: pn.line, lo: pn.lo, hi: pn.hi, el: lo.ext[pn.ax === "h" ? "E" : "N"] ?? 0, eh: hi.ext[pn.ax === "h" ? "W" : "S"] ?? 0, nb: pn.nb, k, kinds };
    });
    this.panelsMemo = out.flatMap((p) => this.splitLong(p));
    return this.panelsMemo;
  }

  /** A panel's ends as built along its axis (world metres): half a panel past a grid point where it runs through, half
   *  a panel short where it butts (scratch/H133/compare.py `built`). */
  builtOf(p: Pick<Panel, "ax" | "lo" | "hi" | "el" | "eh">): [number, number] {
    const h = this.panel / 2;
    const ext = (e: End) => (e === "t" ? h : e === "b" ? -h : 0);
    return [this.along(p.ax, p.lo) - ext(p.el), this.along(p.ax, p.hi) + ext(p.eh)];
  }

  /**
   * R133 rule 5 (scratch/H134/r133.py `split_r133`): a panel longer than `MAX_PANEL_M` as built is split at the grid
   * point nearest its middle where a wall on the other axis meets it, else at the grid point nearest its middle that
   * lies in no door's opening, each piece short enough; both pieces end flush there (`j`, a real joint). A piece still
   * too long is split again; a panel with no such point stays whole.
   */
  private splitLong(p: Panel): Panel[] {
    const [lo, hi] = this.builtOf(p);
    if (hi - lo <= MAX_PANEL_M + 1e-9) return [p];
    const at = this.across(p.ax, p.line);
    const own = p.ax === "h" ? "x" : "y";
    const ok = (v: number) => v - lo <= MAX_PANEL_M + 1e-9 && hi - v <= MAX_PANEL_M + 1e-9;
    const inDoor = (v: number) => this.doorSpans.some((d) => d.ax === p.ax && Math.abs(d.at - at) < 1e-6 && d.lo - 1e-9 <= v && v <= d.hi + 1e-9);
    const meets = (q: number) => {
      const A = p.ax === "h" ? this.arms(q, p.line) : this.arms(p.line, q);
      return DIRS.some((d) => A[d] && AXIS[d] !== own);
    };
    const qs: number[] = [];
    for (let q = p.lo + 1; q < p.hi; q++) qs.push(q);
    const mid = (lo + hi) / 2;
    const fits = (q: number) => ok(this.along(p.ax, q)) && !inDoor(this.along(p.ax, q));
    const cand = qs.filter((q) => meets(q) && fits(q));
    const pool = cand.length ? cand : qs.filter(fits);
    if (!pool.length) return [p];
    // the nearest the middle; between two as near, the lower (as Python's min over the points in order)
    const q = pool.reduce((m, x) => (Math.abs(this.along(p.ax, x) - mid) < Math.abs(this.along(p.ax, m) - mid) - 1e-9 ? x : m));
    const sides = this.sides();
    const kindsOf = (a: number, b: number) => {
      const out: Record<string, number> = {};
      for (let x = a; x < b; x++) {
        const s = sides.get(sideKey(p.ax, p.line, x));
        if (s) out[s.k] = (out[s.k] ?? 0) + 1;
      }
      return out;
    };
    const a: Panel = { ...p, hi: q, eh: "j", kinds: kindsOf(p.lo, q) };
    const b: Panel = { ...p, lo: q, el: "j", kinds: kindsOf(q, p.hi) };
    return [...this.splitLong(a), ...this.splitLong(b)];
  }

  /** The railings: runs of railing sides on one line with the same cold side, and how each ends. */
  railings(): Railing[] {
    const groups = new Map<string, Side[]>();
    for (const s of this.sides().values()) {
      if (s.k !== "r") continue;
      const k = `${s.ax}${s.line}:${s.c}`;
      const l = groups.get(k);
      if (l) l.push(s);
      else groups.set(k, [s]);
    }
    const out: Railing[] = [];
    for (const ss of groups.values()) {
      ss.sort((p, q) => p.pos - q.pos);
      const endAt = (ax: Ax, line: number, q: number): Railing["el"] => {
        const node = ax === "h" ? this.arms(q, line, LAYER_KINDS) : this.arms(line, q, LAYER_KINDS);
        const kinds = new Set(DIRS.filter((d) => node[d] && AXIS[d] !== (ax === "h" ? "x" : "y")).map((d) => node[d]!.k));
        return kinds.has("f") ? "d" : kinds.has("q") ? "q" : kinds.has("r") ? "x" : 0;
      };
      let start = ss[0];
      let prev = ss[0];
      for (let n = 1; n <= ss.length; n++) {
        const s = ss[n];
        if (s && s.pos === prev.pos + 1) {
          prev = s;
          continue;
        }
        out.push({ ax: start.ax, line: start.line, lo: start.pos, hi: prev.pos + 1, c: start.c, el: endAt(start.ax, start.line, start.pos), eh: endAt(start.ax, start.line, prev.pos + 1) });
        if (s) start = prev = s;
      }
    }
    return out;
  }

  /** Every node with a wall on an arm, classified (WALLS.md 2.6): the shape, the kinds of its walls, which run through
   *  and which butt, and where the envelope turns (one warm quadrant convex, three concave). */
  junctions(): Junction[] {
    const out: Junction[] = [];
    for (let I = 0; I <= this.w; I++)
      for (let J = 0; J <= this.h; J++) {
        const A = this.arms(I, J);
        const ds = DIRS.filter((d) => A[d]);
        if (!ds.length) continue;
        const axes = new Set(ds.map((d) => AXIS[d]));
        const shape = ds.length === 1 ? "end" : ds.length === 2 ? (axes.size === 1 ? "straight" : "L") : ds.length === 3 ? "T" : "X";
        const kinds = ds.map((d) => A[d]!.k + (A[d]!.nb ? "-nb" : "")).sort();
        if (shape === "straight" && new Set(kinds).size === 1) continue;
        const r = this.resolve(I, J);
        const through = ds.filter((d) => r.ext[d] === "t").map((d) => A[d]!.k).sort();
        const butt = ds.filter((d) => r.ext[d] === "b").map((d) => A[d]!.k).sort();
        const wq = this.warmQuadrants(I, J);
        const env = ds.some((d) => A[d]!.k === "f") ? (wq === 1 ? "convex" : wq === 3 ? "concave" : "straight") : "";
        out.push({ node: [this.nx(I), this.ny(J)], shape, kinds, through, butt, envelope: env, open: Object.keys(this.arms(I, J, OPEN_KINDS)).length, rail: Object.keys(this.arms(I, J, RAIL_KINDS)).length });
      }
    return out;
  }

  /**
   * The grid points of the load-bearing panels (R133 rule 8; scratch/H134/r133.py `ticks_of`): every grid point strictly
   * inside a panel's extent as built (an end where it runs through included), with the faces no wall on the other axis
   * meets there (`free`) and those of them that are not the facade's insulated face (`room`). Light walls have none.
   * Doors are not considered here (`shapesOf` leaves out the ticks in a door's gap).
   */
  ticks(): Tick[] {
    const out: Tick[] = [];
    const sides = this.sides();
    for (const p of this.panels()) {
      if (p.nb) continue;
      const own = p.ax === "h" ? "x" : "y";
      const qs: number[] = [];
      if (p.el === "t" || p.el === "O") qs.push(p.lo);
      for (let q = p.lo + 1; q < p.hi; q++) qs.push(q);
      if (p.eh === "t" || p.eh === "O") qs.push(p.hi);
      for (const q of qs) {
        const A = p.ax === "h" ? this.arms(q, p.line) : this.arms(p.line, q);
        const blocked = new Set<Face>(DIRS.filter((d) => A[d] && AXIS[d] !== own).map((d) => (d === "N" || d === "E" ? 1 : -1)));
        const free = ([-1, 1] as Face[]).filter((f) => !blocked.has(f));
        const beside = [q - 1, q].filter((x) => x >= p.lo && x < p.hi).map((x) => sides.get(sideKey(p.ax, p.line, x))!).filter(Boolean);
        const cold = new Set(beside.filter((s) => s.k === "f" && s.c).map((s) => s.c));
        out.push({ ax: p.ax, line: p.line, q, v: this.along(p.ax, q), at: this.across(p.ax, p.line), free, room: free.filter((f) => !cold.has(f)), sides: beside });
      }
    }
    return out;
  }

  /** The sides a straight segment on a grid line covers (none for a segment off the grid). */
  sidesOfSeg(a: XY, b: XY): string[] {
    const g = this.g;
    const out: string[] = [];
    if (Math.abs(a[0] - b[0]) < 1e-6) {
      const I = Math.round((a[0] - this.x0) / g);
      if (Math.abs(this.nx(I) - a[0]) > 1e-6) return out;
      const p0 = Math.round((Math.min(a[1], b[1]) - this.y0) / g);
      const p1 = Math.round((Math.max(a[1], b[1]) - this.y0) / g);
      for (let p = p0; p < p1; p++) out.push(sideKey("v", I, p));
    } else if (Math.abs(a[1] - b[1]) < 1e-6) {
      const J = Math.round((a[1] - this.y0) / g);
      if (Math.abs(this.ny(J) - a[1]) > 1e-6) return out;
      const p0 = Math.round((Math.min(a[0], b[0]) - this.x0) / g);
      const p1 = Math.round((Math.max(a[0], b[0]) - this.x0) / g);
      for (let p = p0; p < p1; p++) out.push(sideKey("h", J, p));
    }
    return out;
  }
}

/** One junction's kind as WALLS.md 2.6 counts them ("T f-f-p through p straight"). */
export const junctionKind = (j: Junction): string => `${j.shape} ${j.kinds.join("-")} through ${j.through.join("+")} ${j.envelope}`.trim();

// ------------------------------------------------------------------------------------------------ the floor --

/** One apartment of a floor: its outline, and the plan drawn in it (none: an apartment without a design shown, or one
 *  drawn faded, as an apartment without a plan); `hidden` when another layer draws it (the plan editor inside it, the
 *  walls being moved): its walls are left out, while its plan still says which cells are warm and where its walls
 *  meet the others; `entrance` her entrance, cut through the wall where no plan of ours draws the doors. */
export type FloorUnit = { apt: string; rings: XY[][]; hidden?: boolean; plan?: (Placed & DrawnLists) | null; entrance?: { a: XY; b: XY } | null };
/** A window on a floor's facade (studio/windows.ts `segOf`): its ends on the facade's grid line, in world metres of the
 *  floor (its place in the stack not added). */
export type FloorWindow = { a: XY; b: XY; id?: string };
/** A floor as the canvas has it: the building's contour, the apartments, the public corridors (each a ring), the windows
 *  The architect drew on its facade, and the interior walls that do not carry (`light`: segments on the grid lines in world
 *  metres of the floor, from the Structure step's run, T022 Task 7; their sides are marked `light` in the grid, drawn
 *  hollow). `cores` the building's stair cores (its shapes of kind core): a piece of the floor that is neither an
 *  apartment nor a corridor is a stair core where it overlaps one, and the corridor opens onto it (IN113); without
 *  `cores` every such piece counts as one. */
export type FloorInput = { contours: XY[][]; units: FloorUnit[]; corridors?: XY[][]; cores?: XY[][]; g?: number; windows?: readonly FloorWindow[]; light?: readonly (readonly [XY, XY])[]; supports?: readonly XY[] };


const boxOf = (rings: XY[][]) => {
  const pts = rings.flat();
  return pts.length
    ? { x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) }
    : null;
};
const inBox = (b: { x0: number; x1: number; y0: number; y1: number } | null, p: XY) => !!b && p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1;

/**
 * The floor's grid: each cell's space from the cell's centre (an apartment's room, else the apartment, else a public
 * corridor, else inside the contour a core, one per connected piece, else outside), the room lines and free-standing
 * walls of the plans drawn. `self` (with `selfApt`) is a plan drawn over the floor in its own place (`ownShapes`): its
 * rooms take the cells they cover, marked `own`.
 */
export function gridOf(inp: FloorInput, self: (Placed & DrawnLists) | null = null, selfApt = "\u0001"): WallGrid {
  const g = inp.g ?? GRID_M;
  const all: XY[][] = [...inp.contours, ...inp.units.flatMap((u) => u.rings), ...(inp.corridors ?? []), ...(self ? self.rooms.flatMap((r) => r.rings) : [])];
  const bb = boxOf(all) ?? { x0: 0, x1: 0, y0: 0, y1: 0 };
  const M = 3;   // cells of margin, more than the facade's layers reach
  const i0 = Math.floor(bb.x0 / g + 1e-9) - M;
  const j0 = Math.floor(bb.y0 / g + 1e-9) - M;
  const w = Math.ceil(bb.x1 / g - 1e-9) + M - i0;
  const h = Math.ceil(bb.y1 / g - 1e-9) + M - j0;
  const x0 = i0 * g;
  const y0 = j0 * g;
  const units = inp.units.map((u) => ({ u, box: boxOf(u.rings), rooms: u.plan ? u.plan.rooms.map((r) => ({ r, box: boxOf(r.rings) })) : [] }));
  const corr = (inp.corridors ?? []).map((r) => ({ r, box: boxOf([r]) }));
  const cont = inp.contours.map((r) => ({ r, box: boxOf([r]) }));
  const selfRooms = self ? self.rooms.map((r) => ({ r, box: boxOf(r.rings) })) : [];
  const cells: Space[] = new Array(w * h);
  const pending: number[] = [];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const p: XY = [x0 + (i + 0.5) * g, y0 + (j + 0.5) * g];
      let s: Space = OUT;
      const own = selfRooms.find((x) => inBox(x.box, p) && inRings(p, x.r.rings));
      const un = own ? null : units.find((x) => inBox(x.box, p) && inRings(p, x.u.rings));
      if (own) s = { k: "apt", apt: selfApt, room: own.r.key, type: own.r.type, own: true };
      else if (un) {
        const room = un.rooms.find((x) => inBox(x.box, p) && inRings(p, x.r.rings))?.r;
        s = { k: "apt", apt: un.u.apt, room: room?.key ?? null, type: room?.type ?? null, hidden: !!un.u.hidden };
      } else {
        const c = corr.findIndex((x) => inBox(x.box, p) && inRings(p, [x.r]));
        if (c >= 0) s = { k: "core", id: `corridor${c}`, hall: true };
        else if (cont.some((x) => inBox(x.box, p) && inRings(p, [x.r]))) pending.push(j * w + i);
      }
      cells[j * w + i] = s;
    }
  // the rest of the contour: cores, one per connected piece (4-neighbours); a piece over one of the building's stair
  // cores (every piece while none are given) is circulation the corridors open onto (IN113, H344)
  const left = new Set(pending);
  const stairs = inp.cores?.filter((r) => r.length > 2).map((r) => ({ r, box: boxOf([r]) })) ?? null;
  const isStair = (q: number) => {
    if (!stairs) return true;
    const i = q % w;
    const p: XY = [x0 + (i + 0.5) * g, y0 + ((q - i) / w + 0.5) * g];
    return stairs.some((x) => inBox(x.box, p) && inRings(p, [x.r]));
  };
  let n = 0;
  for (const start of pending) {
    if (!left.has(start)) continue;
    const id = `core${n++}`;
    const stack = [start];
    const piece: number[] = [];
    left.delete(start);
    while (stack.length) {
      const q = stack.pop()!;
      piece.push(q);
      const i = q % w;
      const j = (q - i) / w;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + di;
        const jj = j + dj;
        const r = jj * w + ii;
        if (ii >= 0 && jj >= 0 && ii < w && jj < h && left.has(r)) {
          left.delete(r);
          stack.push(r);
        }
      }
    }
    const hall = piece.some(isStair);
    for (const q of piece) cells[q] = hall ? { k: "core", id, hall } : { k: "core", id };
  }
  const F = new WallGrid(g, x0, y0, w, h, cells);
  const lists = (d: Placed & DrawnLists) => {
    for (const s of planWalls(d).open) for (const k of F.sidesOfSeg(s.a, s.b)) F.opened.add(k);
    for (const [a, b] of d.free_walls ?? []) for (const k of F.sidesOfSeg(a, b)) F.free.add(k);
  };
  for (const x of units) if (x.u.plan) lists(x.u.plan);
  if (self) lists(self);
  // the interior walls that do not carry (the Structure step): only a wall's side (`i`, `w`) is drawn light (`sides`)
  for (const [a, b] of inp.light ?? []) for (const k of F.sidesOfSeg(a, b)) F.light.add(k);
  // the doors' openings, where no panel is split (R133 rule 5): the plans' doors and the entrances
  const span = (a: XY, b: XY) => {
    if (Math.abs(a[0] - b[0]) < 1e-6) F.doorSpans.push({ ax: "v", at: a[0], lo: Math.min(a[1], b[1]), hi: Math.max(a[1], b[1]) });
    else if (Math.abs(a[1] - b[1]) < 1e-6) F.doorSpans.push({ ax: "h", at: a[1], lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]) });
  };
  for (const x of units) {
    for (const dr of x.u.plan?.doors ?? []) span(dr.a, dr.b);
    if (x.u.entrance) span(x.u.entrance.a, x.u.entrance.b);
  }
  for (const dr of self?.doors ?? []) span(dr.a, dr.b);
  return F;
}

// ---------------------------------------------------------------------------------------------- the doors --

/** A door's gap in a wall: on the line of axis `ax` at `at`, from `g0` to `g1`; `facade` the cold side's sign when the
 *  wall is a facade (the gap then goes through the insulation and cladding there too), else 0. A window's gap (`lap`):
 *  the layers are cut over the whole width only as deep as its frame (to `lap.at` off the line toward the cold side);
 *  further out they lap over the frame's edge by `lap.by` on each side. */
export type DoorCut = { ax: Ax; at: number; g0: number; g1: number; facade: number; lap?: { at: number; by: number } };
/** A door as drawn on the panels: the gap's ends `a` (the hinge) and `b` on the grid line, the leaf and its swing
 *  moved by `face` onto the face of the wall on the side it opens to. */
export type FaceDoor = DoorMark & { face: XY; cut: true };

/** How far an opening on the line `line` of axis `ax` keeps clear of grid point `p` at its low end (`lowEnd`) or its high
 *  end: half a panel (`h`) from a panel meeting it there, the whole facade (`dOut`) from a facade's layers turning toward
 *  the opening, 0 where nothing meets it (a door's and a window's rule, WALLS.md 2.5). */
function endClear(F: WallGrid, ax: Ax, line: number, p: number, lowEnd: boolean, h: number, dOut: number): number {
  const A = ax === "h" ? F.arms(p, line) : F.arms(line, p);
  let c = 0;
  for (const d of DIRS) {
    const x = A[d];
    if (!x || AXIS[d] === (ax === "h" ? "x" : "y")) continue;
    const toward = lowEnd ? x.c > 0 : x.c < 0;
    c = Math.max(c, x.k === "f" && toward ? dOut : h);
  }
  return c;
}

/** A window as drawn in its gap (WINDOWS.md 1, W1; H153; AP62, H161): on the line of axis `ax` at `at` from `g0` to `g1`
 *  (after the clearances), `c` the cold side's sign; across the line the wall spans from `at - c * inner` (the panel's
 *  room face) to `at + c * outer` (the cladding's face). Its parts: `windowParts`. */
export type Opening = { ax: Ax; at: number; g0: number; g1: number; c: number; inner: number; outer: number; kind: "window"; id?: string };

/**
 * How a window sits in the facade wall as drawn, in metres (AP62, H161; the boards "Windows in the plan" of the walls
 * canvas): its frame is fixed on the panel's outer face, in the insulation's plane, `frame` deep across the wall and
 * `face` wide at each jamb; the insulation and the cladding lap over the frame's outer edge by `lap` on each side; the
 * inside sill board reaches `sillIn` into the room past the panel's room face, the outside sill `sillOut` past the
 * cladding's face. Drawing only: no check, measure or tool reads them.
 */
export const WINDOW_M = { frame: 0.09, face: 0.07, lap: 0.02, sillIn: 0.025, sillOut: 0.03 } as const;

/** The frame's outer face off the line toward the cold side (within the facade's layers) and the layers' lap over it
 *  (none where the frame fills the layers or the window is too narrow for it). */
function frameOf(inner: number, outer: number, width: number): { f: number; lap: number } {
  const f = Math.min(inner + WINDOW_M.frame, outer);
  const lap = f < outer - 1e-9 && width > 2 * (WINDOW_M.face + WINDOW_M.lap) ? WINDOW_M.lap : 0;
  return { f, lap };
}

/**
 * A window drawn as an architect's plan cut at about 1.1 m above the floor, through the window (AP62, H161), in world
 * metres shifted down by `dy`. Cut: the wall's jambs (drawn by the walls themselves, the gap of `openingsOf`), the frame
 * at each jamb (`frames`, closed rectangles, `face` wide, from the panel's outer face `frame` deep) and the glass along
 * the frame's middle between them (`glass`). Seen below the cut, the parapet under the sill (`seen`): the frame's bottom
 * member's two faces between the jambs' frames, the inside sill board's edge with its two ends, the outside sill's edge
 * with its two ends. Nothing above the head: the lintel lies over the jambs and the cut does not reach it. `paper` is the
 * opening as seen from above, from the inside sill board's edge to the outside sill's edge, leaving the layers' lap over
 * the frame. At the rooms' level (the scale of a 1:100 plan) the window inside the wall's thickness: `paperIn` the
 * opening from the panel's room face to the cladding's face, `line` the window's one line along the frame's middle over
 * the whole opening, `faces` the parapet's two faces seen below (the panel's room face, the cladding's face).
 */
export type WindowParts = { paper: XY[]; frames: XY[][]; glass: Seg; seen: Seg[]; paperIn: XY[]; line: Seg; faces: Seg[] };

export function windowParts(o: Opening, dy = 0): WindowParts {
  const P = (along: number, across: number): XY => (o.ax === "h" ? [along, o.at + o.c * across + dy] : [o.at + o.c * across, along + dy]);
  const S = (a0: number, a1: number, across: number): Seg => ({ a: P(a0, across), b: P(a1, across) });
  const X = (along: number, c0: number, c1: number): Seg => ({ a: P(along, c0), b: P(along, c1) });
  const { g0, g1 } = o;
  const { f, lap } = frameOf(o.inner, o.outer, g1 - g0);
  const face = Math.min(WINDOW_M.face, (g1 - g0) / 3);
  const inS = -(o.inner + WINDOW_M.sillIn);
  const outS = o.outer + WINDOW_M.sillOut;
  const mid = (o.inner + f) / 2;
  const open = (c0: number, c1: number): XY[] => [P(g0, c0), P(g1, c0), P(g1, f), P(g1 - lap, f), P(g1 - lap, c1), P(g0 + lap, c1), P(g0 + lap, f), P(g0, f)];
  const rect = (a0: number, a1: number): XY[] => [P(a0, o.inner), P(a1, o.inner), P(a1, f), P(a0, f)];
  return {
    paper: open(inS, outS),
    frames: [rect(g0, g0 + face), rect(g1 - face, g1)],
    glass: S(g0 + face, g1 - face, mid),
    seen: [
      S(g0 + face, g1 - face, o.inner),
      S(g0 + face, g1 - face, f),
      S(g0, g1, inS),
      X(g0, -o.inner, inS),
      X(g1, -o.inner, inS),
      S(g0 + lap, g1 - lap, outS),
      X(g0 + lap, o.outer, outS),
      X(g1 - lap, o.outer, outS),
    ],
    paperIn: open(-o.inner, o.outer),
    line: S(g0, g1, mid),
    faces: [S(g0, g1, -o.inner), S(g0 + lap, g1 - lap, o.outer)],
  };
}

/**
 * The windows of a floor's facade and their gaps (H153; AP62, H161): every window of `wins` on facade sides that `keep`
 * takes, each cut from end to end, kept clear of a panel meeting its end as a door is (a window off the facade's sides is
 * left out). The panel is cut over the window's width; the insulation and the cladding over its width as deep as the
 * frame and, further out, short of it by their lap over the frame's edge (`WINDOW_M`). A wall between a room and its
 * loggia is a facade side too: a window drawn on it is cut and drawn the same way. No wall is glazed by itself (AP62).
 */
export function openingsOf(F: WallGrid, wins: readonly FloorWindow[], look: WallsLook, keep: (s: Side) => boolean = () => true, supports?: readonly XY[]): { cuts: DoorCut[]; openings: Opening[] } {
  const h = Math.max(0, look.panel) / 2;
  const dOut = h + Math.max(0, look.insulation) + Math.max(0, look.cladding);
  const sides = F.sides();
  const cuts: DoorCut[] = [];
  const openings: Opening[] = [];
  for (const w of wins) {
    const ss = F.sidesOfSeg(w.a, w.b).map((k) => sides.get(k));
    const first = ss[0];
    if (!first || ss.some((x) => !x || x.k !== "f" || x.c !== first.c || !keep(x))) continue;
    const lo = first.pos;
    const hi = ss[ss.length - 1]!.pos + 1;
    const g0 = F.along(first.ax, lo) + endClear(F, first.ax, first.line, lo, true, h, dOut);
    const g1 = F.along(first.ax, hi) - endClear(F, first.ax, first.line, hi, false, h, dOut);
    if (!(g1 - g0 > 1e-6)) continue;
    const at = F.across(first.ax, first.line);
    // a support standing in the window is its mullion (R20, H284): the opening is split there, the panel kept
    for (const [p0, p1] of mullionParts(first.ax, at, g0, g1, supports, h)) {
      const { f, lap } = frameOf(h, dOut, p1 - p0);
      cuts.push({ ax: first.ax, at, g0: p0, g1: p1, facade: first.c, lap: { at: f, by: lap } });
      openings.push({ ax: first.ax, at, g0: p0, g1: p1, c: first.c, inner: h, outer: dOut, kind: "window", ...(w.id ? { id: w.id } : {}) });
    }
  }
  return { cuts, openings };
}

/** The panel's thickness the drawings carry (`panel_m`, the tools' number, H127), else `PANEL_M`. */
export function panelOf(drawings: readonly (Placed | null | undefined)[]): number {
  for (const d of drawings) {
    const v = (d as { panel_m?: unknown } | null | undefined)?.panel_m;
    if (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 0.5) return v;
  }
  return PANEL_M;
}

/** The thicknesses of the walls as drawn, in metres: the panel (the tools'), the insulation and the cladding (settings). */
export type WallsLook = { panel: number; insulation: number; cladding: number };

const sweepOf = (a: XY, b: XY, leaf: XY): 0 | 1 => ((leaf[0] - a[0]) * (b[1] - a[1]) - (leaf[1] - a[1]) * (b[0] - a[0]) > 0 ? 1 : 0);

/**
 * Where each opening's door goes in the panels (WALLS.md 2.5): at its drawn width, centred on its opening, kept clear of
 * a panel meeting the opening's end by half a panel (and of a facade's layers turning toward it by the whole facade),
 * narrowed only where it no longer fits; the leaf hinged at the face of the wall on the side it opens to (a facade
 * door opening to the cold side at the cladding's face). An opening off the grid or in no wall is drawn as before.
 */
export function doorsOnPanels(F: WallGrid, marks: readonly DoorMark[], look: WallsLook, widths: DoorWidths = DOOR_DRAWN_M): { cuts: DoorCut[]; doors: DoorMark[] } {
  const h = Math.max(0, look.panel) / 2;
  const dOut = h + Math.max(0, look.insulation) + Math.max(0, look.cladding);
  const sides = F.sides();
  const cuts: DoorCut[] = [];
  const doors: DoorMark[] = [];
  for (const m of marks) {
    const ax: Ax | null = Math.abs(m.a[0] - m.b[0]) < 1e-6 ? "v" : Math.abs(m.a[1] - m.b[1]) < 1e-6 ? "h" : null;
    const keys = ax ? F.sidesOfSeg(m.a, m.b) : [];
    const first = keys.length ? sides.get(keys[0]) : undefined;
    if (!ax || !first || !WALL.has(first.k)) {
      const w = drawnWidth(m.entrance, m.width, widths);
      const t: XY = [(m.b[0] - m.a[0]) / (m.width || 1), (m.b[1] - m.a[1]) / (m.width || 1)];
      const c: XY = [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2];
      const a: XY = [c[0] - (t[0] * w) / 2, c[1] - (t[1] * w) / 2];
      const b: XY = [c[0] + (t[0] * w) / 2, c[1] + (t[1] * w) / 2];
      const leaf: XY = [a[0] + m.toward[0] * w, a[1] + m.toward[1] * w];
      doors.push({ ...m, a, b, leaf, sweep: sweepOf(a, b, leaf), width: w });
      continue;
    }
    const along = (p: XY) => (ax === "h" ? p[0] : p[1]);
    const at = ax === "h" ? m.a[1] : m.a[0];
    const lo = Math.min(along(m.a), along(m.b));
    const hi = Math.max(along(m.a), along(m.b));
    const line = first.line;
    const plo = Math.round((lo - (ax === "h" ? F.x0 : F.y0)) / F.g);
    const phi = Math.round((hi - (ax === "h" ? F.x0 : F.y0)) / F.g);
    // the clearance at each end: half a panel from a panel meeting it, the whole facade from a facade's layers turning
    // toward the opening
    const cl = lo + endClear(F, ax, line, plo, true, h, dOut);
    const ch = hi - endClear(F, ax, line, phi, false, h, dOut);
    const dw = drawnWidth(m.entrance, hi - lo, widths);
    const w = Math.max(0, Math.min(dw, ch - cl));
    const mid = Math.min(Math.max((lo + hi) / 2, cl + w / 2), ch - w / 2);
    const g0 = mid - w / 2;
    const g1 = mid + w / 2;
    const facade = first.k === "f" ? first.c : 0;
    cuts.push({ ax, at, g0, g1, facade });
    const P = (v: number): XY => (ax === "h" ? [v, at] : [at, v]);
    const hingeLow = along(m.a) <= along(m.b);
    const a = P(hingeLow ? g0 : g1);
    const b = P(hingeLow ? g1 : g0);
    const leaf: XY = [a[0] + m.toward[0] * w, a[1] + m.toward[1] * w];
    const normal = ax === "h" ? m.toward[1] : m.toward[0];
    const f = facade !== 0 && Math.sign(normal) === facade ? dOut : h;
    const door: FaceDoor = { ...m, a, b, leaf, sweep: sweepOf(a, b, leaf), width: w, face: [m.toward[0] * f, m.toward[1] * f], cut: true };
    doors.push(door);
  }
  return { cuts, doors };
}

// -------------------------------------------------------------------------------------------- the geometry --

/** An axis-aligned rectangle [x0, y0, x1, y1] in world metres. */
export type Rect = [number, number, number, number];
/**
 * What a floor draws from the rooms' level on: the panels (cut at the doors), the insulation and the cladding (the
 * offset rings, cut at facade doors), `solid` the outline of their union as closed loops (outer ones counter-clockwise,
 * holes clockwise; the rooms' level fills it in the ink, one shape without a seam between its pieces, AP51), the joints
 * (a segment across a panel's end where it butts or is split, each place once) and the railings. For the furniture level
 * (WALLS.md 5, W2) the panels come apart as well: `bearing` the load-bearing ones (hatched as CLT) and `light` the
 * non-load-bearing ones (white, outlined); `panels` holds both. `ticks` are the 0.625 m grid (R133 rule 8): a short
 * segment across each room-side face of a load-bearing panel at every grid point inside it (`WallGrid.ticks`), from
 * `TICK_M` inside the face (at most 0.6 of half the panel) to `TICK_M` outside it, none in or within 2 cm of a door's
 * gap; `railBands` the railings as thin rectangles in the facade's outer plane. The load-bearing panels' dark outline
 * (H130) is `faces`: the boundary of the union of `bearing` as closed loops, so it runs along the panels' faces and free
 * ends only and never along a joint; `seams` are the joints where a load-bearing panel butts against another
 * load-bearing one or is split, drawn as a thin black dashed line over the whole depth (H131). A joint against a light
 * wall, the cladding or a gap is no seam: its edge is a face and stays dark. `long` is the building's long direction
 * (`WallGrid.longAxis`) and `insT` the insulation's thickness, for the insulation's wave (AP57, `structureOf`).
 */
export type FloorShapes = { panels: Rect[]; bearing: Rect[]; light: Rect[]; ins: Rect[]; clad: Rect[]; solid: XY[][]; joints: Seg[]; ticks: Seg[]; rails: Seg[]; railBands: Rect[]; faces: XY[][]; seams: Seg[]; long: "x" | "y"; insT: number; openings: Opening[] };

/** The thickness of a railing as drawn at the furniture level, in metres (a thin rail in the facade's outer plane). */
export const RAIL_M = 0.06;

/** How far a grid tick reaches past a panel's face into the room, and at most into the panel, in metres (the boards of
 *  H134: 4.5 cm each way). */
export const TICK_M = 0.045;

const EPS = 1e-9;
/** A grid point this close to a door's gap (m) counts as lying in it: no tick there. */
const TICK_GAP_TOL = 0.02;

/**
 * The outline of a set of rectangles and the joints lying inside them (H130). `faces` is the boundary of their union as
 * closed loops without the collinear corner points (outer loops counter-clockwise, holes clockwise in the y-up
 * reading), so an edge two rectangles share is not on it; `seams` are the parts of `joints` (straight segments on the
 * rectangles' edges) with a rectangle on both sides. Exact: it works on the grid of the rectangles' own coordinates.
 */
export function outlineOf(rects: readonly Rect[], joints: readonly Seg[] = []): { faces: XY[][]; seams: Seg[] } {
  const Q = 1e7;
  const kq = (v: number) => Math.round(v * Q);
  const xv = new Map<number, number>();
  const yv = new Map<number, number>();
  for (const r of rects) {
    if (!(r[2] > r[0] && r[3] > r[1])) continue;
    for (const v of [r[0], r[2]]) if (!xv.has(kq(v))) xv.set(kq(v), v);
    for (const v of [r[1], r[3]]) if (!yv.has(kq(v))) yv.set(kq(v), v);
  }
  if (xv.size < 2 || yv.size < 2) return { faces: [], seams: [] };
  const xk = [...xv.keys()].sort((a, b) => a - b);
  const yk = [...yv.keys()].sort((a, b) => a - b);
  const xs = xk.map((k) => xv.get(k)!);
  const ys = yk.map((k) => yv.get(k)!);
  const xi = new Map(xk.map((k, i) => [k, i] as const));
  const yi = new Map(yk.map((k, i) => [k, i] as const));
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const cell = new Uint8Array(nx * ny);
  for (const r of rects) {
    if (!(r[2] > r[0] && r[3] > r[1])) continue;
    const i0 = xi.get(kq(r[0]))!;
    const i1 = xi.get(kq(r[2]))!;
    const j0 = yi.get(kq(r[1]))!;
    const j1 = yi.get(kq(r[3]))!;
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) cell[j * nx + i] = 1;
  }
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && cell[j * nx + i] === 1;
  // the unit edges of the boundary, directed with the filled cell on the left
  const W = nx + 1;
  const V = W * (ny + 1);
  const vid = (i: number, j: number) => j * W + i;
  const out = new Map<number, number[]>();
  const edge = (a: number, b: number) => {
    const l = out.get(a);
    if (l) l.push(b);
    else out.set(a, [b]);
  };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      if (!on(i, j)) continue;
      if (!on(i, j - 1)) edge(vid(i, j), vid(i + 1, j));
      if (!on(i + 1, j)) edge(vid(i + 1, j), vid(i + 1, j + 1));
      if (!on(i, j + 1)) edge(vid(i + 1, j + 1), vid(i, j + 1));
      if (!on(i - 1, j)) edge(vid(i, j + 1), vid(i, j));
    }
  const at = (v: number): XY => [xs[v % W], ys[Math.floor(v / W)]];
  const faces: XY[][] = [];
  const used = new Set<number>();
  for (const [from, tos] of out)
    for (const first of tos) {
      if (used.has(from * V + first)) continue;
      const ring: number[] = [from];
      let a = from;
      let b = first;
      for (;;) {
        used.add(a * V + b);
        ring.push(b);
        if (b === from) break;
        const nexts = (out.get(b) ?? []).filter((c) => !used.has(b * V + c));
        if (!nexts.length) break;
        // at a pinch point (two cells meeting at a corner) turn left, so the two stay apart
        const [dx, dy] = [at(b)[0] - at(a)[0], at(b)[1] - at(a)[1]];
        const turn = (c: number) => dx * (at(c)[1] - at(b)[1]) - dy * (at(c)[0] - at(b)[0]);
        a = b;
        b = nexts.length === 1 ? nexts[0] : nexts.reduce((m, c) => (turn(c) > turn(m) ? c : m));
      }
      ring.pop();
      // drop the corner points that lie on a straight line
      const pts = ring.map(at);
      const keep = pts.filter((p, k) => {
        const q = pts[(k + pts.length - 1) % pts.length];
        const n = pts[(k + 1) % pts.length];
        return !((q[0] === p[0] && p[0] === n[0]) || (q[1] === p[1] && p[1] === n[1]));
      });
      if (keep.length >= 3) faces.push(keep);
    }
  // the joints with a rectangle on both sides, in runs
  const seams: Seg[] = [];
  for (const jt of joints) {
    const vertical = Math.abs(jt.a[0] - jt.b[0]) < 1e-9;
    const along = vertical ? 1 : 0;
    const ci = (vertical ? xi : yi).get(kq(jt.a[1 - along]));
    const lo = Math.min(jt.a[along], jt.b[along]);
    const hi = Math.max(jt.a[along], jt.b[along]);
    const k0 = (vertical ? yi : xi).get(kq(lo));
    const k1 = (vertical ? yi : xi).get(kq(hi));
    if (ci === undefined || k0 === undefined || k1 === undefined) continue;
    const grid = vertical ? ys : xs;
    const both = (k: number) => (vertical ? on(ci - 1, k) && on(ci, k) : on(k, ci - 1) && on(k, ci));
    let start = -1;
    for (let k = k0; k <= k1; k++) {
      const yes = k < k1 && both(k);
      if (yes && start < 0) start = k;
      if (!yes && start >= 0) {
        if (start === k0 && k === k1) seams.push(jt);
        else {
          const p = start === k0 ? lo : grid[start];
          const q = k === k1 ? hi : grid[k];
          seams.push(vertical ? { a: [jt.a[0], p], b: [jt.a[0], q] } : { a: [p, jt.a[1]], b: [q, jt.a[1]] });
        }
        start = -1;
      }
    }
  }
  return { faces, seams };
}

/** The rectangle minus another: up to four pieces. */
export function cutRect(r: Rect, c: Rect): Rect[] {
  if (c[0] >= r[2] - EPS || c[2] <= r[0] + EPS || c[1] >= r[3] - EPS || c[3] <= r[1] + EPS) return [r];
  const out: Rect[] = [];
  if (c[1] > r[1] + EPS) out.push([r[0], r[1], r[2], c[1]]);
  if (c[3] < r[3] - EPS) out.push([r[0], c[3], r[2], r[3]]);
  const y0 = Math.max(r[1], c[1]);
  const y1 = Math.min(r[3], c[3]);
  if (c[0] > r[0] + EPS) out.push([r[0], y0, c[0], y1]);
  if (c[2] < r[2] - EPS) out.push([c[2], y0, r[2], y1]);
  return out;
}

/** Rectangles joined where two share a whole edge (first along x in each row, then along y). */
export function mergeRects(rs: readonly Rect[]): Rect[] {
  const q = (v: number) => Math.round(v * 1e7);
  const pass = (xs: Rect[], horizontal: boolean): Rect[] => {
    const groups = new Map<string, Rect[]>();
    for (const r of xs) {
      const k = horizontal ? `${q(r[1])}|${q(r[3])}` : `${q(r[0])}|${q(r[2])}`;
      const l = groups.get(k);
      if (l) l.push([...r] as Rect);
      else groups.set(k, [[...r] as Rect]);
    }
    const out: Rect[] = [];
    for (const l of groups.values()) {
      l.sort((a, b) => (horizontal ? a[0] - b[0] : a[1] - b[1]));
      let cur = l[0];
      for (let i = 1; i < l.length; i++) {
        const r = l[i];
        if (horizontal ? q(r[0]) <= q(cur[2]) : q(r[1]) <= q(cur[3])) {
          if (horizontal) cur[2] = Math.max(cur[2], r[2]);
          else cur[3] = Math.max(cur[3], r[3]);
        } else {
          out.push(cur);
          cur = r;
        }
      }
      out.push(cur);
    }
    return out;
  };
  return pass(pass([...rs], true), false);
}

/**
 * The true offset ring of the warm floor between `dIn` and `dOut` (square corners): every point whose distance from
 * the warm cells, measured as the larger of its distances along x and y, lies above `dIn` and at most `dOut`; that is
 * the warm floor grown by `dOut` (each warm cell grown by `dOut` on every side, as a mitred buffer of a rectilinear
 * shape) minus the floor grown by `dIn`. Computed exactly on the breakpoints of the grown cells, only in the cold cells
 * near the warm floor; `keep` limits it to some cells.
 */
export function ringRects(F: WallGrid, dIn: number, dOut: number, keep: (s: Space) => boolean = () => true): Rect[] {
  if (!(dOut - dIn > 1e-9)) return [];
  const g = F.g;
  const k = Math.ceil(dOut / g) + 1;
  // the warm cells with a margin of k cells, and the cells with a warm one within k (the ring can only lie there)
  const W = F.w + 2 * k;
  const Hh = F.h + 2 * k;
  const warmA = new Uint8Array(W * Hh);
  for (let j = 0; j < F.h; j++) for (let i = 0; i < F.w; i++) if (!isCold(F.at(i, j))) warmA[(j + k) * W + i + k] = 1;
  const warm = (i: number, j: number) => i >= -k && j >= -k && i < F.w + k && j < F.h + k && warmA[(j + k) * W + i + k] === 1;
  const inU = (x: number, y: number, d: number): boolean => {
    const i0 = Math.floor((x - F.x0 - d) / g) - 1;
    const i1 = Math.floor((x - F.x0 + d) / g) + 1;
    const j0 = Math.floor((y - F.y0 - d) / g) - 1;
    const j1 = Math.floor((y - F.y0 + d) / g) + 1;
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++)
        if (warm(i, j) && x >= F.x0 + i * g - d && x <= F.x0 + (i + 1) * g + d && y >= F.y0 + j * g - d && y <= F.y0 + (j + 1) * g + d) return true;
    return false;
  };
  const breaks = (c0: number, c1: number, o: number, n: number): number[] => {
    const s = [c0, c1];
    for (let I = n - k; I <= n + k + 1; I++)
      for (const d of [dIn, dOut])
        for (const v of [o + I * g - d, o + I * g + d]) if (v > c0 + 1e-9 && v < c1 - 1e-9) s.push(v);
    s.sort((a, b) => a - b);
    return s.filter((v, i) => i === 0 || v - s[i - 1] > 1e-9);
  };
  const out: Rect[] = [];
  for (let i = -k; i < F.w + k; i++)
    for (let j = -k; j < F.h + k; j++) {
      if (warm(i, j)) continue;
      let near = false;
      for (let di = -k; di <= k && !near; di++) for (let dj = -k; dj <= k && !near; dj++) if (warm(i + di, j + dj)) near = true;
      if (!near || !keep(F.at(i, j))) continue;
      const xs = breaks(F.x0 + i * g, F.x0 + (i + 1) * g, F.x0, i);
      const ys = breaks(F.y0 + j * g, F.y0 + (j + 1) * g, F.y0, j);
      for (let a = 0; a + 1 < xs.length; a++)
        for (let b = 0; b + 1 < ys.length; b++) {
          const mx = (xs[a] + xs[a + 1]) / 2;
          const my = (ys[b] + ys[b + 1]) / 2;
          if (inU(mx, my, dOut) && !inU(mx, my, dIn)) out.push([xs[a], ys[b], xs[a + 1], ys[b + 1]]);
        }
    }
  return mergeRects(out);
}

/**
 * The floor's walls as rectangles at the given thicknesses (WALLS.md 2.2 to 2.5): each panel from where it ends or
 * butts to where it ends or butts, minus the door gaps and the sides not `drawn`; the facade's layers as offset rings
 * (only in the cells `layersIn` keeps; none when null), minus the facade doors' gaps; a joint across each panel end
 * that butts; the railings in the facade's outer plane.
 */
export function shapesOf(F: WallGrid, look: WallsLook, cuts: readonly DoorCut[] = [], drawn: (s: Side) => boolean = () => true, layersIn: ((s: Space) => boolean) | null = () => true): FloorShapes {
  const h = Math.max(0, look.panel) / 2;
  const ti = Math.max(0, look.insulation);
  const tc = Math.max(0, look.cladding);
  const dOut = h + ti + tc;
  const E = (f: End) => (f === "t" ? h : f === "b" ? -h : f === "o" ? -dOut : f === "O" ? dOut : 0);
  const sides = F.sides();
  const gapsOn = (ax: Ax, at: number) => cuts.filter((c) => c.ax === ax && Math.abs(c.at - at) < 1e-6);
  const minus = (iv: [number, number][], gs: readonly DoorCut[]): [number, number][] => {
    let cur = iv;
    for (const c of gs) {
      const next: [number, number][] = [];
      for (const [a, b] of cur) {
        if (c.g1 <= a + EPS || c.g0 >= b - EPS) next.push([a, b]);
        else {
          if (c.g0 > a + EPS) next.push([a, c.g0]);
          if (c.g1 < b - EPS) next.push([c.g1, b]);
        }
      }
      cur = next;
    }
    return cur.filter(([a, b]) => b - a > 1e-7);
  };
  const band = (ax: Ax, at: number, a0: number, a1: number, lo: number, hi: number): Rect => (ax === "h" ? [lo, at + a0, hi, at + a1] : [at + a0, lo, at + a1, hi]);
  const across = (ax: Ax, at: number, v: number): Seg => (ax === "h" ? { a: [v, at - h], b: [v, at + h] } : { a: [at - h, v], b: [at + h, v] });
  const panels: Rect[] = [];
  const bearing: Rect[] = [];
  const light: Rect[] = [];
  const joints: Seg[] = [];
  const bearingJoints: Seg[] = [];
  // a joint once per place: a split's two pieces, or a load-bearing panel going on as a light one, end at the same point
  const seen = new Set<string>();
  const seenB = new Set<string>();
  const once = (S: Set<string>, j: Seg) => {
    const k = [j.a[0], j.a[1], j.b[0], j.b[1]].map((v) => Math.round(v * 1e6)).join(",");
    if (S.has(k)) return false;
    S.add(k);
    return true;
  };
  for (const p of F.panels()) {
    const at = F.across(p.ax, p.line);
    const loW = F.along(p.ax, p.lo) - E(p.el);
    const hiW = F.along(p.ax, p.hi) + E(p.eh);
    const iv: [number, number][] = [];
    let start: number | null = null;
    for (let q = p.lo; q <= p.hi; q++) {
      const s = q < p.hi ? sides.get(sideKey(p.ax, p.line, q)) : undefined;
      const on = !!s && drawn(s);
      if (on && start === null) start = q;
      if (!on && start !== null) {
        iv.push([start === p.lo ? loW : F.along(p.ax, start), q === p.hi ? hiW : F.along(p.ax, q)]);
        start = null;
      }
    }
    const gs = gapsOn(p.ax, at);
    for (const [a, b] of minus(iv, gs)) {
      const r = band(p.ax, at, -h, h, a, b);
      panels.push(r);
      (p.nb ? light : bearing).push(r);
    }
    const inGap = (v: number) => gs.some((c) => v > c.g0 - 1e-6 && v < c.g1 + 1e-6);
    const loSide = sides.get(sideKey(p.ax, p.line, p.lo));
    const hiSide = sides.get(sideKey(p.ax, p.line, p.hi - 1));
    if ((p.el === "b" || p.el === "j" || p.el === "o") && loSide && drawn(loSide) && !inGap(loW) && h > 0) {
      const j = across(p.ax, at, loW);
      if (once(seen, j)) joints.push(j);
      if (!p.nb && once(seenB, j)) bearingJoints.push(j);
    }
    if ((p.eh === "b" || p.eh === "j" || p.eh === "o") && hiSide && drawn(hiSide) && !inGap(hiW) && h > 0) {
      const j = across(p.ax, at, hiW);
      if (once(seen, j)) joints.push(j);
      if (!p.nb && once(seenB, j)) bearingJoints.push(j);
    }
  }
  // the grid ticks: at each grid point of a load-bearing panel, not in (or within 2 cm of) a door's gap, across each
  // room-side face; drawn with the panel's side after the point (the one before it at a through end), so a canvas and an
  // apartment's own walls drawn apart draw each tick once
  const ticks: Seg[] = [];
  const tIn = Math.min(TICK_M, 0.6 * h);
  if (h > 0)
    for (const t of F.ticks()) {
      const owner = t.sides[t.sides.length - 1];
      if (!t.room.length || !owner || !drawn(owner)) continue;
      if (gapsOn(t.ax, t.at).some((c) => t.v > c.g0 - TICK_GAP_TOL && t.v < c.g1 + TICK_GAP_TOL)) continue;
      for (const f of t.room) {
        const a0 = t.at + f * (h - tIn);
        const a1 = t.at + f * (h + TICK_M);
        ticks.push(t.ax === "h" ? { a: [t.v, a0], b: [t.v, a1] } : { a: [a0, t.v], b: [a1, t.v] });
      }
    }
  let ins: Rect[] = [];
  let clad: Rect[] = [];
  if (layersIn) {
    ins = ringRects(F, h, h + ti, layersIn);
    clad = ringRects(F, h + ti, dOut, layersIn);
    for (const c of cuts) {
      if (!c.facade) continue;
      // a door through the whole facade; a window as deep as its frame over its width, further out short of it by the
      // layers' lap over the frame's edge (WINDOW_M)
      const deep = c.lap ? Math.min(Math.max(c.lap.at, h), dOut) : dOut;
      const by = c.lap && deep < dOut - 1e-9 ? c.lap.by : 0;
      const zone = (p: number, q: number, g0: number, g1: number) => band(c.ax, c.at, Math.min(c.facade * p, c.facade * q), Math.max(c.facade * p, c.facade * q), g0, g1);
      const gaps = [zone(h, deep, c.g0, c.g1)];
      if (deep < dOut - 1e-9 && c.g1 - by > c.g0 + by + 1e-9) gaps.push(zone(deep, dOut, c.g0 + by, c.g1 - by));
      for (const gap of gaps) {
        ins = ins.flatMap((r) => cutRect(r, gap));
        clad = clad.flatMap((r) => cutRect(r, gap));
      }
    }
  }
  const rails: Seg[] = [];
  for (const r of F.railings()) {
    const off = (e: Railing["el"]) => (e === "d" ? dOut : e === "q" ? h : e === "x" ? -dOut : 0);
    const iv: [number, number][] = [];
    let start: number | null = null;
    for (let q = r.lo; q <= r.hi; q++) {
      const s = q < r.hi ? sides.get(sideKey(r.ax, r.line, q)) : undefined;
      const on = !!s && drawn(s);
      if (on && start === null) start = q;
      if (!on && start !== null) {
        iv.push([start === r.lo ? F.along(r.ax, r.lo) + off(r.el) : F.along(r.ax, start), q === r.hi ? F.along(r.ax, r.hi) - off(r.eh) : F.along(r.ax, q)]);
        start = null;
      }
    }
    const at = F.across(r.ax, r.line) + r.c * dOut;
    for (const [a, b] of iv) if (b - a > 1e-7) rails.push(r.ax === "h" ? { a: [a, at], b: [b, at] } : { a: [at, a], b: [at, b] });
  }
  const railBands: Rect[] = rails.map((s) => (s.a[1] === s.b[1] ? [Math.min(s.a[0], s.b[0]), s.a[1] - RAIL_M / 2, Math.max(s.a[0], s.b[0]), s.a[1] + RAIL_M / 2] : [s.a[0] - RAIL_M / 2, Math.min(s.a[1], s.b[1]), s.a[0] + RAIL_M / 2, Math.max(s.a[1], s.b[1])]));
  const { faces, seams } = outlineOf(bearing, bearingJoints);
  const solid = outlineOf([...panels, ...ins, ...clad]).faces;
  return { panels, bearing, light, ins, clad, solid, joints, ticks, rails, railBands, faces, seams, long: F.longAxis, insT: ti, openings: [] };
}

// --------------------------------------------------------------------------------------------- what is drawn --

const DOOR_OF_ENTRANCE = (e: { a: XY; b: XY }): DoorMark => {
  const w = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) || 1;
  const n: XY = [-(e.b[1] - e.a[1]) / w, (e.b[0] - e.a[0]) / w];
  return { entrance: true, room: "", from: "", a: e.a, b: e.b, inward: n, toward: n, leaf: e.a, sweep: 0, width: w };
};

/**
 * A floor as the canvas draws it from the rooms' level on: every apartment's walls (a plan's rooms where one is drawn),
 * the facade's layers around the floor, each plan's doors cut through and drawn on the faces (by apartment), her
 * entrance cut where no plan is drawn; except where an apartment is `hidden`: its walls and the layers in its cells (a
 * loggia's) are left to its own drawer (`ownShapes`).
 */
export function floorShapes(inp: FloorInput, look: WallsLook, widths: DoorWidths = DOOR_DRAWN_M): { shapes: FloorShapes; doors: Record<string, DoorMark[]>; grid: WallGrid } {
  const F = gridOf(inp);
  F.panel = Math.max(0, look.panel);
  const cuts: DoorCut[] = [];
  const doors: Record<string, DoorMark[]> = {};
  for (const u of inp.units) {
    if (u.hidden) continue;
    if (u.plan) {
      const r = doorsOnPanels(F, doorsToDraw(planDoors(u.plan)), look, widths);
      cuts.push(...r.cuts);
      doors[u.apt] = r.doors;
    } else if (u.entrance) cuts.push(...doorsOnPanels(F, [DOOR_OF_ENTRANCE(u.entrance)], look, widths).cuts);
  }
  const hiddenSpace = (s: Space) => s.k === "apt" && !!s.hidden;
  const drawn = (s: Side) => !hiddenSpace(s.a) && !hiddenSpace(s.b);
  const op = openingsOf(F, inp.windows ?? [], look, drawn, inp.supports);
  const shapes = shapesOf(F, look, [...cuts, ...op.cuts], drawn, (s) => !hiddenSpace(s));
  shapes.openings = op.openings;
  return { shapes, doors, grid: F };
}

/** The apartment a plan lies in: the unit holding most of its rooms' label points (null: none). */
export function aptOfPlan(inp: FloorInput, d: Placed): string | null {
  const votes = new Map<string, number>();
  for (const r of d.rooms) {
    const u = inp.units.find((x) => inRings(r.label, x.rings));
    if (u) votes.set(u.apt, (votes.get(u.apt) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [a, n] of votes) if (best === null || n > (votes.get(best) ?? 0)) best = a;
  return best;
}

/**
 * One plan's own walls in its floor (the plan editor, the walls being moved, the try-out page): the plan takes the
 * cells its rooms cover, and its panels are those of the sides touching them, with every junction resolved in the
 * floor as it is; the facade's layers only inside its own cells (the floor draws the rest); its doors cut and on the
 * faces.
 */
export function ownShapes(inp: FloorInput, d: Placed & DrawnLists, look: WallsLook, widths: DoorWidths = DOOR_DRAWN_M): { shapes: FloorShapes; doors: DoorMark[] } {
  const apt = aptOfPlan(inp, d) ?? "\u0001";
  const base: FloorInput = { ...inp, units: inp.units.map((u) => (u.apt === apt ? { ...u, plan: null, hidden: false } : u)) };
  const F = gridOf(base, d, apt);
  F.panel = Math.max(0, look.panel);
  const own = (s: Space) => s.k === "apt" && !!s.own;
  const r = doorsOnPanels(F, doorsToDraw(planDoors(d)), look, widths);
  const mine = (s: Side) => own(s.a) || own(s.b);
  const op = openingsOf(F, inp.windows ?? [], look, mine, inp.supports);
  const shapes = shapesOf(F, look, [...r.cuts, ...op.cuts], mine, own);
  shapes.openings = op.openings;
  return { shapes, doors: r.doors };
}

const ownCache = new WeakMap<FloorInput, Map<string, ReturnType<typeof ownShapes>>>();

/** `ownShapes`, kept per floor while the plan, the thicknesses and the doors' widths stay the same (the editor draws a
 *  plan's walls and its doors from one result, and draws again at every move of the pointer). */
export function ownShapesOf(inp: FloorInput, d: Placed & DrawnLists, look: WallsLook, widths: DoorWidths = DOOR_DRAWN_M): ReturnType<typeof ownShapes> {
  const key = JSON.stringify([look.panel, look.insulation, look.cladding, widths.door, widths.entrance, d.rooms.map((r) => [r.key, r.type, r.rings]), d.doors, d.room_lines ?? null, d.free_walls ?? null, inp.windows ?? null]);
  let per = ownCache.get(inp);
  if (!per) ownCache.set(inp, (per = new Map()));
  const hit = per.get(key);
  if (hit) return hit;
  const value = ownShapes(inp, d, look, widths);
  per.set(key, value);
  if (per.size > 24) per.delete(per.keys().next().value as string);
  return value;
}

// ------------------------------------------------------------------------------------------------- the paths --

const num = (v: number) => String(Math.round(v * 1e4) / 1e4);

/** SVG path data of rectangles (all wound alike, so one path fills their union), shifted down by `dy`. */
export function rectsPath(rects: readonly Rect[], dy = 0): string {
  return rects.map((r) => `M${num(r[0])} ${num(r[1] + dy)}H${num(r[2])}V${num(r[3] + dy)}H${num(r[0])}Z`).join("");
}

/** SVG path data of closed loops (the load-bearing panels' faces, `FloorShapes.faces`), shifted down by `dy`. */
export function loopsPath(loops: readonly (readonly XY[])[], dy = 0): string {
  return loops.map((l) => `${l.map((p, i) => `${i ? "L" : "M"}${num(p[0])} ${num(p[1] + dy)}`).join("")}Z`).join("");
}

/** The solid of the walls: panels, insulation and cladding as one path, the outline of their union (`solid`), so no
 *  edge between two of its pieces is drawn (AP51). */
export const solidPath = (s: FloorShapes, dy = 0): string => loopsPath(s.solid, dy);

/** SVG path data of short straight lines (the joints, the railings), shifted down by `dy`. */
export function linesPath(segs: readonly Seg[], dy = 0): string {
  return segs.map((s) => `M${num(s.a[0])} ${num(s.a[1] + dy)}L${num(s.b[0])} ${num(s.b[1] + dy)}`).join("");
}

// ------------------------------------------------------------------------ the furniture level as a plan (AP57) --

/**
 * The line weights of the furniture level as in a construction plan (AP57 (a), DIN 1356; the board "Line weights" of
 * H144), in screen pixels at a zoom of `k` px a metre: `cut` the outline of the cut (panels, insulation and cladding
 * together, its inner and outer face the same weight), `div` the lines between a wall's layers and between its panels
 * (and the grid ticks), `light` the timber hatch and the insulation's wave. 1.8, 0.55 and 0.43 px at 66 px a metre;
 * 2.6, 0.8 and 0.6 px at 200 (about 1 : 0.3 : 0.24 at every zoom).
 */
export function planWeights(k: number): { cut: number; div: number; light: number } {
  return { cut: 1.4 + 0.006 * k, div: 0.42 + 0.0019 * k, light: 0.35 + 0.00125 * k };
}

/** The insulation's wave (AP57 (a), H142, H144): its amplitude as a share of the band's thickness (the period is the
 *  thickness) and the shortest period on screen in pixels. */
export const WAVE = { amp: 0.42, minPx: 6 } as const;

/** A straight run of the insulation band: along `ax` from `a0` to `a1`, across it from `b0` to `b1` (the band's two
 *  faces), in world metres. */
export type WaveRun = { ax: "x" | "y"; a0: number; a1: number; b0: number; b1: number };

type Band = { b0: number; b1: number; iv: [number, number][] };

/**
 * The insulation's straight runs, each from face to face (AP57 (a); the board's rule of H144, scratch/H144/gen.py
 * `ins_runs`): the insulation's rectangles cut where a touching one has an edge, each piece as thick as the insulation
 * (`t`) across x or y joined with its neighbours in the same band into runs; at a corner the run along the building's
 * long direction (`long`) goes through the corner square and the other stops at its face (as the panels: the long
 * direction wins); a piece only as long as it is thick that lies inside a longer run across it is no run of its own. A
 * door's gap (cut out of the rectangles already) ends a run, so do the loggia's corners: its side and back walls get
 * runs of their own. A piece thicker than `t` both ways (none on a plain facade) gets no wave.
 */
export function waveRuns(ins: readonly Rect[], t: number, long: "x" | "y"): WaveRun[] {
  const tol = 1e-6;
  if (!(t > tol) || !ins.length) return [];
  const q = (v: number) => Math.round(v * 1e6);
  const uniq = (vs: number[]) => {
    const seen = new Map<number, number>();
    for (const v of vs) if (!seen.has(q(v))) seen.set(q(v), v);
    return [...seen.values()].sort((a, b) => a - b);
  };
  // the pieces: each rectangle cut at the edges of the rectangles touching it
  const pieces: Rect[] = [];
  for (const r of ins) {
    const xs = [r[0], r[2]];
    const ys = [r[1], r[3]];
    for (const o of ins) {
      if (o === r || o[0] > r[2] + tol || o[2] < r[0] - tol || o[1] > r[3] + tol || o[3] < r[1] - tol) continue;
      for (const x of [o[0], o[2]]) if (x > r[0] + tol && x < r[2] - tol) xs.push(x);
      for (const y of [o[1], o[3]]) if (y > r[1] + tol && y < r[3] - tol) ys.push(y);
    }
    const ux = uniq(xs);
    const uy = uniq(ys);
    for (let i = 0; i + 1 < ux.length; i++) for (let j = 0; j + 1 < uy.length; j++) pieces.push([ux[i], uy[j], ux[i + 1], uy[j + 1]]);
  }
  // the bands: pieces as thick as the insulation across y (runs along x) or across x (runs along y), joined
  const groups: Record<"x" | "y", Map<string, Band>> = { x: new Map(), y: new Map() };
  const add = (ax: "x" | "y", b0: number, b1: number, a0: number, a1: number) => {
    const k = `${q(b0)}|${q(b1)}`;
    const g = groups[ax].get(k);
    if (g) g.iv.push([a0, a1]);
    else groups[ax].set(k, { b0, b1, iv: [[a0, a1]] });
  };
  for (const p of pieces) {
    if (Math.abs(p[3] - p[1] - t) < tol) add("x", p[1], p[3], p[0], p[2]);
    if (Math.abs(p[2] - p[0] - t) < tol) add("y", p[0], p[2], p[1], p[3]);
  }
  let runs: WaveRun[] = [];
  for (const ax of ["x", "y"] as const)
    for (const g of groups[ax].values()) {
      g.iv.sort((a, b) => a[0] - b[0]);
      let cur: [number, number] = [g.iv[0][0], g.iv[0][1]];
      for (const iv of g.iv.slice(1)) {
        if (iv[0] <= cur[1] + tol) cur[1] = Math.max(cur[1], iv[1]);
        else {
          runs.push({ ax, a0: cur[0], a1: cur[1], b0: g.b0, b1: g.b1 });
          cur = [iv[0], iv[1]];
        }
      }
      runs.push({ ax, a0: cur[0], a1: cur[1], b0: g.b0, b1: g.b1 });
    }
  // a run's box in world x0, y0, x1, y1
  const box = (r: WaveRun): Rect => (r.ax === "x" ? [r.a0, r.b0, r.a1, r.b1] : [r.b0, r.a0, r.b1, r.a1]);
  const inside = (a: Rect, b: Rect) => a[0] >= b[0] - tol && a[1] >= b[1] - tol && a[2] <= b[2] + tol && a[3] <= b[3] + tol;
  const len = (r: WaveRun) => r.a1 - r.a0;
  // a run lying inside a run across it that is longer (or as long and in the long direction) is that run's corner
  runs = runs.filter((r) => !runs.some((o) => o.ax !== r.ax && inside(box(r), box(o)) && (len(o) > len(r) + tol || (Math.abs(len(o) - len(r)) <= tol && o.ax === long))));
  // the runs across the long direction stop at the faces of the long runs they meet
  const longRuns = runs.filter((r) => r.ax === long);
  const out: WaveRun[] = [...longRuns];
  for (const r of runs) {
    if (r.ax === long) continue;
    let iv: [number, number][] = [[r.a0, r.a1]];
    for (const L of longRuns) {
      // L runs across r: along r it covers L's b-range, across r its a-range
      if (Math.min(r.b1, L.a1) - Math.max(r.b0, L.a0) <= tol || Math.min(r.a1, L.b1) - Math.max(r.a0, L.b0) <= tol) continue;
      iv = iv.flatMap(([a, b]): [number, number][] => {
        const res: [number, number][] = [];
        if (L.b0 > a + tol) res.push([a, Math.min(b, L.b0)]);
        if (L.b1 < b - tol) res.push([Math.max(a, L.b1), b]);
        return res;
      });
    }
    for (const [a, b] of iv) if (b - a > tol) out.push({ ax: r.ax, a0: a, a1: b, b0: r.b0, b1: r.b1 });
  }
  return out.sort((a, b) => (a.ax === b.ax ? a.b0 - b.b0 || a.a0 - b.a0 : a.ax === "x" ? -1 : 1));
}

/**
 * SVG path data of the insulation's wave over its runs, shifted down by `dy`: in each run a smooth line from face to
 * face, its period the band's thickness (at least `minPer` world units, the 6 px of `WAVE.minPx` at the zoom), its
 * amplitude `WAVE.amp` of the thickness about the band's middle, fitted so the run holds whole half-waves (the period
 * stretched or shrunk by under half a wave), so the line starts and ends at a face. Each half-wave one cubic curve
 * from one crest to the next (the control points at 0.38 and 0.62 of it, as on the board).
 */
export function wavePath(runs: readonly WaveRun[], minPer = 0, dy = 0): string {
  const out: string[] = [];
  for (const r of runs) {
    const t = r.b1 - r.b0;
    const L = r.a1 - r.a0;
    if (!(t > 0) || !(L > 0)) continue;
    const n = Math.max(1, Math.round((2 * L) / Math.max(t, minPer)));
    const hh = L / n;
    const m = (r.b0 + r.b1) / 2;
    const A = WAVE.amp * t;
    const P = (al: number, ac: number) => (r.ax === "x" ? `${num(al)} ${num(ac + dy)}` : `${num(ac)} ${num(al + dy)}`);
    let sgn = -1;
    const d = [`M${P(r.a0, m + sgn * A)}`];
    for (let i = 0; i < n; i++) {
      const a = r.a0 + i * hh;
      d.push(`C${P(a + 0.38 * hh, m + sgn * A)} ${P(a + 0.62 * hh, m - sgn * A)} ${P(a + hh, m - sgn * A)}`);
      sgn = -sgn;
    }
    out.push(d.join(""));
  }
  return out.join("");
}

/** What the furniture level draws beyond the shapes (AP57): the outlines of the insulation and of the cladding (their
 *  division lines, one loop per band, no line inside it) and the insulation's straight runs (`waveRuns`). */
export type Structure = { insLoops: XY[][]; cladLoops: XY[][]; runs: WaveRun[] };

const structureCache = new WeakMap<FloorShapes, Structure>();

/** `Structure` of a floor's shapes, kept per shapes object: computed once per change of the geometry, not at every
 *  frame (the shapes are kept by the canvas and by `ownShapesOf`). */
export function structureOf(s: FloorShapes): Structure {
  const hit = structureCache.get(s);
  if (hit) return hit;
  const value: Structure = { insLoops: outlineOf(s.ins).faces, cladLoops: outlineOf(s.clad).faces, runs: waveRuns(s.ins, s.insT, s.long) };
  structureCache.set(s, value);
  return value;
}
