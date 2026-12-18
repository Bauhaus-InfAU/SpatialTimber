// The designed storeys in 3D (H298; DESIGN.md 5.2, IN16): built from what the 2D design canvas already computes
// (src/site/storeysData.ts): per floor of the stack the walls with their thickness and kind (`floorShapes`,
// studio/walls.ts: the load-bearing panels, the light walls, the insulation and the cladding, the doors and windows cut
// through), the rooms of the designs in use, the apartments and corridors of the floor, the cores and the deck. Walls
// become boxes, rooms and apartments flat plates in their colour, the deck a prism of the outline. Everything of one
// storey is merged into ONE geometry with a colour per vertex, so a storey is one draw call; the floor selector swaps
// the storey's material (grey, ghost) and never builds again.
//
// The frame: x is the plan's x, z the plan's y (both metres, the plan's own frame; the stack's shift down the page is
// NOT in the geometry, the 2D to 3D move puts it on the storey's group), y up from the storey's base (the roof under
// it, or the deck of the storey below). The scene turns this frame onto the site (`frameMatrix`). Pure: no React, no
// renderer; three only for its triangulation and colour conversion. Built once per change of what it is made of.
import { Color, ShapeUtils, Vector2 } from "three";
import type { XY } from "../design/model";
import { roomColour, roomGroup } from "../design/model";
import { floorShapes } from "../studio/walls";
import { minusShared, ringSegs } from "../studio/canvasDraw";
import type { FloorInput, FloorShapes, Rect } from "../studio/walls";
import type { StoreysData } from "./storeysData";
import type { StructureRead } from "../studio/steps";
import { alignToInteriors, storeyIndex, utilColour } from "../parts/structureLayer";
import { pickWords } from "../studio/floorView";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { BRIEF2 } from "../texts/brief2";

export const STOREY_M = 2.8;      // the briefs' storey height (DESIGN.md 5.2), when the building inputs give none
export const DECK_M = 0.26;       // the timber deck's thickness
export const DOOR_HEAD_M = 2.1;
export const SILL_M = 0.9;
export const WINDOW_HEAD_M = 2.3;
const THIN_M = 0.07;
const FACADE_M = 0.3;             // Floor: the facade and the walls between apartments, before any interior is drawn
const PARTITION_M = 0.12;              // a wall that does not carry, drawn thin (Walls)
const PLATE_M = 0.006;            // a plate floats this much over the deck's top

/** The steps that show storeys in 3D; their overlay (DESIGN.md 5.2 "Overlays in 3D"). */
export type StoreyStep = "apartments" | "interiors" | "structure";

/** The colours (sRGB hex). Wall tops are the plan's ink, so from straight above the storeys read like the 2D plan. */
export const LOOK3D = {
  ink: "#34312C",
  clt: "#D8BE98",          // a load-bearing panel's sides (cross-laminated timber)
  light: "#F1EEE7",        // a light wall's sides
  envelope: "#CFC8BA",     // the insulation and the cladding
  deck: "#E6DFD2",
  deckTop: "#F4F0E7",
  core: "#B9B2A5",
  corridor: "#ECE7DD",
  empty: "#A9A49B",        // an apartment without an interior (Apartments)
  glass: "#B9CDD6",
  thin: "#8A867E",         // a wall that does not carry (Walls)
  grey: "#C9C5BD",
} as const;

/** A room's plate: its shared plan colour (@spatialtimber/ui ROOM_COLOUR_DARK, request Q4: ui exports the dark
 *  theme's values only); a hall, a core or an unknown room in the model's own neutrals, as the 3D model is not themed. */
export function plateColour(type: string): string {
  const g = roomGroup(type);
  return g === "corridor" ? LOOK3D.corridor : g === "core" ? LOOK3D.core : g === "other" ? LOOK3D.grey : roomColour(type);
}

export type BuiltStorey = {
  /** the index in the stack, the floor's number, its shift down the page in 2D */
  index: number;
  floor: number;
  dy: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  /** the plan box of the storey (x, z), for the camera */
  box: [number, number, number, number];
};
export type BuiltStoreys = {
  storeys: BuiltStorey[]; roof: Omit<BuiltStorey, "index" | "floor" | "dy" | "box"> | null; h: number; box: [number, number, number, number]; ms: number; triangles: number;
  /** Walls: per storey (index in the stack) the carrying walls of the structure run with their utilisation, in the
   *  floor's plan metres; empty without a run (the extension in Cardboard draws them, extension3d/build.ts) */
  loads: { a: XY; b: XY; util: number; kind: "outline" | "interior" }[][];
  /** per floor the interior walls the run took out (not load-bearing), for the Material analysis */
  light: { a: XY; b: XY }[][];
};

// ── the mesh writer ──
class Mesh {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  private tri(a: number[], b: number[], cc: number[], nx: number, ny: number, nz: number, col: Color) {
    // the winding faces the normal (front faces outward, so the lighting and a one-sided ghost are right)
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
    const d = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
    const pts = d >= 0 ? [a, b, cc] : [a, cc, b];
    for (const q of pts) {
      this.p.push(q[0], q[1], q[2]);
      this.n.push(nx, ny, nz);
      this.c.push(col.r, col.g, col.b);
    }
  }
  quad(a: number[], b: number[], cc: number[], d: number[], n: [number, number, number], col: Color) {
    this.tri(a, b, cc, n[0], n[1], n[2], col);
    this.tri(a, cc, d, n[0], n[1], n[2], col);
  }
  /** An axis-aligned box over the plan rectangle from y0 to y1: its top and four sides (no bottom: never seen). */
  box(r: Rect, y0: number, y1: number, side: Color, top: Color = side) {
    const [x0, z0, x1, z1] = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
    if (x1 - x0 < 1e-6 || z1 - z0 < 1e-6 || y1 - y0 < 1e-6) return;
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], top);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], side);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], side);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], side);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], side);
  }
  /** A flat face over plan rings at height y, facing up (`up`) or down. */
  flat(rings: readonly XY[][], y: number, col: Color, up = true) {
    for (const g of polygons(rings)) {
      const outer = open(g.outer).map(([x, z]) => new Vector2(x, z));
      const holes = g.holes.map((h) => open(h).map(([x, z]) => new Vector2(x, z)));
      if (outer.length < 3) continue;
      const pts = [...outer, ...holes.flat()];
      for (const [i, j, k] of ShapeUtils.triangulateShape(outer, holes)) {
        const a = pts[i], b = pts[j], c = pts[k];
        this.tri([a.x, y, a.y], [b.x, y, b.y], [c.x, y, c.y], 0, up ? 1 : -1, 0, col);
      }
    }
  }
  /** A prism over plan rings from y0 to y1: top, bottom and sides. */
  prism(rings: readonly XY[][], y0: number, y1: number, side: Color, top: Color = side, bottom = true) {
    this.flat(rings, y1, top, true);
    if (bottom) this.flat(rings, y0, side, false);
    for (const g of polygons(rings))
      for (const ring of [g.outer, ...g.holes]) {
        const r = open(ring);
        // outward: for a counter-clockwise outer ring (in x, z) the right of each edge; holes the other way round
        const sgn = (area(r) > 0 ? 1 : -1) * (ring === g.outer ? 1 : -1);
        for (let i = 0; i < r.length; i++) {
          const a = r[i], b = r[(i + 1) % r.length];
          const ex = b[0] - a[0], ez = b[1] - a[1];
          const len = Math.hypot(ex, ez);
          if (len < 1e-9) continue;
          const nx = (ez / len) * sgn, nz = (-ex / len) * sgn;
          this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], [nx, 0, nz], side);
        }
      }
  }
  /** A wall of thickness t along the plan segment a to b (any direction), from y0 to y1: its top and four sides. */
  seg(a: XY, b: XY, t: number, y0: number, y1: number, side: Color, top: Color = side) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    const ux = dx / len, uz = dz / len, nx = -uz * (t / 2), nz = ux * (t / 2);
    // lengthened by half the thickness at each end, so the corners close
    const ax = a[0] - ux * (t / 2), az = a[1] - uz * (t / 2), bx = b[0] + ux * (t / 2), bz = b[1] + uz * (t / 2);
    const c = [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]];
    this.quad([c[0][0], y1, c[0][1]], [c[1][0], y1, c[1][1]], [c[2][0], y1, c[2][1]], [c[3][0], y1, c[3][1]], [0, 1, 0], top);
    for (let i = 0; i < 4; i++) {
      const p = c[i], q = c[(i + 1) % 4];
      const ex = q[0] - p[0], ez = q[1] - p[1];
      const l = Math.hypot(ex, ez) || 1;
      // outward: away from the wall's middle
      const mx = (p[0] + q[0]) / 2 - (a[0] + b[0]) / 2, mz = (p[1] + q[1]) / 2 - (a[1] + b[1]) / 2;
      let n0 = ez / l, n1 = -ex / l;
      if (n0 * mx + n1 * mz < 0) { n0 = -n0; n1 = -n1; }
      this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], [n0, 0, n1], side);
    }
  }
  get triangles() {
    return this.p.length / 9;
  }
  out() {
    return { positions: new Float32Array(this.p), normals: new Float32Array(this.n), colors: new Float32Array(this.c) };
  }
}

const open = (r: readonly XY[]): XY[] => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : [...r]);
function area(r: readonly XY[]): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
function inside(p: XY, r: readonly XY[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
/** Rings as even-odd polygons: each ring inside an odd number of others is a hole of the smallest one holding it. */
function polygons(rings: readonly XY[][]): { outer: XY[]; holes: XY[][] }[] {
  const rs = rings.map(open).filter((r) => r.length >= 3);
  const depth = rs.map((r, i) => rs.filter((o, j) => j !== i && inside(mid(r), o)).length);
  const outers = rs.map((r, i) => ({ r, i })).filter((x) => depth[x.i] % 2 === 0);
  const out = outers.map((o) => ({ outer: o.r, holes: [] as XY[][] }));
  rs.forEach((r, i) => {
    if (depth[i] % 2 === 0) return;
    let best = -1, bestA = Infinity;
    outers.forEach((o, k) => {
      const a = Math.abs(area(o.r));
      if (inside(mid(r), o.r) && a < bestA) { best = k; bestA = a; }
    });
    if (best >= 0) out[best].holes.push(r);
  });
  return out;
}
/** A point just inside a ring's first edge (a ring's first corner can lie on another ring's edge). */
function mid(r: readonly XY[]): XY {
  return [(r[0][0] + r[1][0]) / 2 + (r[2][0] - r[1][0]) * 1e-4, (r[0][1] + r[1][1]) / 2 + (r[2][1] - r[1][1]) * 1e-4];
}

// The walls of a floor are the costly part (`floorShapes`, tens of milliseconds a floor): the ones the design canvas
// drew for the same floor are taken over (`StoreysData.walls`, only where no apartment is left to a layer), and the ones
// worked out here are kept per floor input, look and kind (with the plans or without), so a change of step, of the
// structure run or of one floor works out only what changed.
type Walls = { shapes: FloorShapes; doors: Record<string, { a: XY; b: XY }[]> };
const kept = new WeakMap<object, { plans: boolean; look: StoreysData["look"]; widths: StoreysData["widths"]; w: Walls | null }[]>();
function wallsOf(input: FloorInput, units: FloorInput["units"], plans: boolean, data: StoreysData, fi: number): Walls | null {
  const drawn = plans && !input.units.some((u) => u.hidden) ? data.walls?.[fi] : undefined;
  if (drawn && drawn.input === input && drawn.look === data.look && drawn.widths === data.widths) return drawn;
  const list = kept.get(input) ?? [];
  const hit = list.find((x) => x.plans === plans && x.look === data.look && x.widths === data.widths);
  if (hit) return hit.w;
  let w: Walls | null;
  try {
    const r = floorShapes({ ...input, units }, data.look, data.widths);
    w = { shapes: r.shapes, doors: r.doors };
  } catch {
    w = null;
  }
  list.push({ plans, look: data.look, widths: data.widths, w });
  kept.set(input, list.slice(-2));
  return w;
}

/** The distance from p to the segment a b. */
function nearSeg(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}
/** The outline's outer rings grown by d (each corner moved along its two edges' outward normals; right angles and
 *  slants alike), so a deck reaches a facade wall's outer face. */
function grownOutline(rings: readonly XY[][], d: number): XY[][] {
  return polygons(rings).map((g) => {
    const r = g.outer;
    const s = area(r) > 0 ? 1 : -1;   // counter-clockwise in (x, z): outward is the right of each edge
    return r.map((p, i) => {
      const a = r[(i - 1 + r.length) % r.length], b = r[(i + 1) % r.length];
      const n1 = norm([(p[1] - a[1]) * s, -(p[0] - a[0]) * s]), n2 = norm([(b[1] - p[1]) * s, -(b[0] - p[0]) * s]);
      const m = norm([n1[0] + n2[0], n1[1] + n2[1]]);
      const k = Math.max(0.5, m[0] * n1[0] + m[1] * n1[1]);
      return [p[0] + (m[0] * d) / k, p[1] + (m[1] * d) / k] as XY;
    });
  });
}
const norm = (v: XY): XY => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

/** The outer loops of an even-odd ring list (the holes left out). */
const outerLoops = (rings: readonly XY[][]): XY[][] => polygons(rings).map((g) => g.outer);

const colours = new Map<string, Color>();
const col = (hex: string): Color => {
  let c = colours.get(hex);
  if (!c) { c = new Color(hex); colours.set(hex, c); }
  return c;
};

// ── the utilisation of the walls (Walls) ──
type UWall = { horiz: boolean; line: number; lo: number; hi: number; util: number };
/** The highest utilisation of the run's carrying sides lying in a load-bearing panel (null: none, or no run). */
function utilOf(r: Rect, walls: readonly UWall[]): number | null {
  const horiz = Math.abs(r[2] - r[0]) >= Math.abs(r[3] - r[1]);
  const line = horiz ? (r[1] + r[3]) / 2 : (r[0] + r[2]) / 2;
  const half = (horiz ? Math.abs(r[3] - r[1]) : Math.abs(r[2] - r[0])) / 2 + 0.02;
  const lo = horiz ? Math.min(r[0], r[2]) : Math.min(r[1], r[3]);
  const hi = horiz ? Math.max(r[0], r[2]) : Math.max(r[1], r[3]);
  let u: number | null = null;
  for (const w of walls) {
    if (w.horiz !== horiz || Math.abs(w.line - line) > half) continue;
    if (Math.min(hi, w.hi) - Math.max(lo, w.lo) <= 0.05) continue;
    u = u === null ? w.util : Math.max(u, w.util);
  }
  return u;
}

/** A light wall's rectangle shrunk to `t` across its line (the Walls step draws the walls that do not carry thin). */
function thinned(r: Rect, t: number): Rect {
  const horiz = Math.abs(r[2] - r[0]) >= Math.abs(r[3] - r[1]);
  if (horiz) { const m = (r[1] + r[3]) / 2; return [r[0], m - t / 2, r[2], m + t / 2]; }
  const m = (r[0] + r[2]) / 2;
  return [m - t / 2, r[1], m + t / 2, r[3]];
}

export type BuildInput = {
  data: StoreysData;
  step: StoreyStep;
  /** the structure run that may be drawn on this subdivision (parts/structureLayer.ts `drawable`), or null */
  run: StructureRead | null;
  storeyH: number;
};

/** The storeys of the subdivision as one vertex-coloured triangle list each, and the roof over the top one. */
export function buildStoreys({ data, step, run, storeyH }: BuildInput): BuiltStoreys {
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  const h = storeyH > DECK_M + 1 ? storeyH : STOREY_M;
  const layouts = data.model.layouts;
  const contours = data.floors[0]?.input.contours ?? [];
  const aligned = run && step === "structure" ? alignToInteriors(run, layouts) : null;
  const sIdx = aligned ? storeyIndex(layouts.map((l) => l.floor)) : null;
  const utilByFloor = new Map<number, UWall[]>();
  for (const st of aligned?.result?.storeys ?? []) {
    const f = sIdx!.get(st.storey);
    if (f === undefined || f < 0) continue;
    utilByFloor.set(f, st.walls.filter((w) => w.load_bearing && typeof w.util === "number").map((w) => {
      const horiz = Math.abs(w.a[1] - w.b[1]) < 1e-6;
      return { horiz, line: horiz ? w.a[1] : w.a[0], lo: Math.min(horiz ? w.a[0] : w.a[1], horiz ? w.b[0] : w.b[1]), hi: Math.max(horiz ? w.a[0] : w.a[1], horiz ? w.b[0] : w.b[1]), util: w.util as number };
    }));
  }
  let triangles = 0;
  let roofRings: XY[][] = [];
  const all: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (b: [number, number, number, number], x: number, z: number) => {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z);
  };
  const storeys: BuiltStorey[] = data.floors.map((fl, fi) => {
    const m = new Mesh();
    const lay = layouts[fi];
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of contours) for (const p of r) grow(box, p[0], p[1]);
    // the plates: per apartment its rooms in their colours (a design in use), else the apartment in its type's colour;
    // in Floor only the apartments; in Apartments a grey block where an apartment has no interior
    const plans = step !== "apartments";
    const units = fl.input.units.map((u) => ({ ...u, hidden: false, plan: plans ? u.plan : null }));
    const colourOf = new Map<string, string>();
    if (lay) for (const u of lay.units) {
      const a = data.model.apartments.find((x) => x.floor === lay.floor && x.unitId === u.id);
      if (a) colourOf.set(a.id, u.color);
    }
    const yPlate = DECK_M + PLATE_M;
    for (const u of units) {
      if (u.plan) for (const room of u.plan.rooms) m.flat(room.rings, yPlate, col(plateColour(room.type)));
      else if (step === "interiors") m.prism(u.rings, DECK_M, DECK_M + Math.min(2.2, h - 2 * DECK_M), col(LOOK3D.empty), col(LOOK3D.empty), false);
      else m.flat(u.rings, yPlate, col(colourOf.get(u.apt) ?? LOOK3D.grey));
    }
    for (const c of fl.input.corridors ?? []) m.flat([c], yPlate, col(LOOK3D.corridor));
    for (const c of data.cores) m.prism([c], DECK_M, h, col(LOOK3D.core), col(LOOK3D.core), false);
    // the walls, as the 2D canvas draws them from the rooms' level on
    // Floor shows the apartments as her canvas does: their outlines as plain walls (the facade thick, the walls between
    // apartments and corridors thin), cheap to build; the walls as designed (`floorShapes`) from Apartments on
    if (!plans) {
      const ink = col(LOOK3D.ink);
      const onFacade = (a: XY, b: XY) => contours.some((r) => r.some((p, i) => { const q = r[(i + 1) % r.length]; return nearSeg(a, p, q) < 0.05 && nearSeg(b, p, q) < 0.05; }));
      for (const r of contours) { const o = open(r); o.forEach((p, i) => m.seg(p, o[(i + 1) % o.length], FACADE_M, DECK_M, h, col(LOOK3D.envelope), ink)); }
      for (const ring of units.flatMap((u) => u.rings)) {
        const o = open(ring);
        o.forEach((p, i) => { const q = o[(i + 1) % o.length]; if (!onFacade(p, q)) m.seg(p, q, PARTITION_M, DECK_M, h, col(LOOK3D.light), ink); });
      }
      // a corridor's outline without its sides on a core: it opens onto the landing (IN113, H344)
      const coreSegs = ringSegs(data.cores.map((c) => open(c)));
      for (const s of minusShared(ringSegs((fl.input.corridors ?? []).map(open)), coreSegs)) if (!onFacade(s.a, s.b)) m.seg(s.a, s.b, PARTITION_M, DECK_M, h, col(LOOK3D.light), ink);
    }
    const w = plans ? wallsOf(fl.input, units, plans, data, fi) : null;
    const shapes: FloorShapes | null = w?.shapes ?? null;   // null: a floor whose walls cannot be worked out shows its plates and deck
    const doors: Record<string, { a: XY; b: XY }[]> = w?.doors ?? {};
    // the deck: a prism of the building's outer face (the walls' union without its holes; the outline without walls)
    const deck = shapes ? outerLoops(shapes.solid) : grownOutline(contours, FACADE_M / 2);
    m.prism(deck.length ? deck : contours, 0, DECK_M, col(LOOK3D.deck), col(LOOK3D.deckTop));
    for (const r of deck) for (const p of r) grow(box, p[0], p[1]);
    if (shapes) {
      const util = utilByFloor.get(fi) ?? null;
      const ink = col(LOOK3D.ink);
      for (const r of shapes.bearing) {
        const u = util ? utilOf(r, util) : null;
        const c = u === null ? null : col(utilColour(u));
        m.box(r, DECK_M, h, c ?? col(LOOK3D.clt), c ?? ink);
      }
      for (const r of shapes.light) {
        if (aligned) m.box(thinned(r, THIN_M), DECK_M, h, col(LOOK3D.thin));
        else m.box(r, DECK_M, h, col(LOOK3D.light), ink);
      }
      for (const r of [...shapes.ins, ...shapes.clad]) m.box(r, DECK_M, h, col(LOOK3D.envelope), ink);
      for (const r of shapes.railBands) m.box(r, DECK_M, DECK_M + 1.0, col(LOOK3D.ink));
      // a window: its parapet and its head across the whole wall, the glass between them; a door: its head
      for (const o of shapes.openings) {
        const a0 = o.at - o.c * o.inner, a1 = o.at + o.c * o.outer;
        const rect = (lo: number, hi: number, p: number, q: number): Rect => (o.ax === "h" ? [lo, Math.min(p, q), hi, Math.max(p, q)] : [Math.min(p, q), lo, Math.max(p, q), hi]);
        const wall = rect(o.g0, o.g1, a0, a1);
        m.box(wall, DECK_M, DECK_M + SILL_M, col(LOOK3D.envelope), ink);
        m.box(wall, DECK_M + WINDOW_HEAD_M, h, col(LOOK3D.envelope), ink);
        const g = o.at + o.c * (o.inner + 0.04);
        m.box(rect(o.g0, o.g1, g - 0.015, g + 0.015), DECK_M + SILL_M, DECK_M + WINDOW_HEAD_M, col(LOOK3D.glass));
      }
      const half = data.look.panel / 2;
      for (const list of Object.values(doors))
        for (const d of list) {
          const horiz = Math.abs(d.a[1] - d.b[1]) < 1e-6;
          const r: Rect = horiz ? [Math.min(d.a[0], d.b[0]), d.a[1] - half, Math.max(d.a[0], d.b[0]), d.a[1] + half] : [d.a[0] - half, Math.min(d.a[1], d.b[1]), d.a[0] + half, Math.max(d.a[1], d.b[1])];
          m.box(r, DECK_M + DOOR_HEAD_M, h, col(LOOK3D.clt), ink);
        }
    }
    if (fi === data.floors.length - 1) roofRings = deck;
    triangles += m.triangles;
    grow(all, box[0], box[1]);
    grow(all, box[2], box[3]);
    return { index: fi, floor: lay?.floor ?? fi, dy: fl.dy, box, ...m.out() };
  });
  // the roof over the top storey: a deck of the outer face (the closed building)
  const rm = new Mesh();
  rm.prism(roofRings.length ? roofRings : contours, 0, DECK_M, col(LOOK3D.deck), col(LOOK3D.deckTop));
  triangles += rm.triangles;
  const ms = (typeof performance !== "undefined" ? performance.now() : 0) - t0;
  const loads = data.floors.map(() => [] as { a: XY; b: XY; util: number; kind: "outline" | "interior" }[]);
  const light = data.floors.map(() => [] as { a: XY; b: XY }[]);
  for (const st of aligned?.result?.storeys ?? []) {
    const f = sIdx!.get(st.storey);
    if (f === undefined || f < 0 || !loads[f]) continue;
    for (const w of st.walls) if (w.load_bearing && typeof w.util === "number") loads[f].push({ a: [w.a[0], w.a[1]], b: [w.b[0], w.b[1]], util: w.util, kind: w.kind });
    for (const w of st.walls) if (w.kind === "interior" && w.load_bearing === false) light[f].push({ a: [w.a[0], w.a[1]], b: [w.b[0], w.b[1]] });
  }
  return { storeys, roof: storeys.length ? rm.out() : null, h, box: all, ms, triangles, loads, light };
}

/** The rotation about y and the place that put the storeys' frame (x the plan's x, z the plan's y) onto the site: the
 *  same map as `planToScene` (src/site/plan.ts) for a grid anchored at `anchor` with bearing `bearingDeg`. */
export function frameAngle(bearingDeg: number): number {
  const b = (bearingDeg * Math.PI) / 180;
  return Math.atan2(Math.cos(b), Math.sin(b));
}

/** One button of the 3D view's storey picker (D3 round 3, board Views): on the left with the plan's floor picker's words
 *  and look (ui/FloorPicker.tsx, studio/floorView.ts `pickWords`): All, then the top storey down to 1. `index` the
 *  storey's place in the built stack, null for All. */
export type StoreyPick = { index: number | null; label: string; title: string; on: boolean };

export function storeyPicks(storeys: readonly { index: number; floor: number }[], sel: number | null): StoreyPick[] {
  const t = textsIn(BRIEF2);
  const all: StoreyPick = { index: null, label: pickWords("all"), title: t.closedBuilding, on: sel === null };
  return [all, ...[...storeys].reverse().map((x) => ({ index: x.index, label: pickWords(x.floor), title: t.storeyTitle(x.floor + 1), on: sel === x.index }))];
}
