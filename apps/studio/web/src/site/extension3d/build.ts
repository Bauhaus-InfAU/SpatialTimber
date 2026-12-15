// The extension's storeys in one of the proposed styles (proposal "3D view of the extension: styles"; style.ts): no
// windows, no wall thickness, no slab stripes; the core open with its stair (core.ts); the colours by the selection and
// the measure shown (colours.ts). Per storey four layers: the solid faces (one geometry, a colour per vertex, the flat
// light baked in as the city's), the translucent skin (Plates and skin), the thin lines (rooms, outlines, the shaft) and
// the thick dashed apartment lines. The frame is storeys.ts's: x the plan's x, z the plan's y, y up from the storey's
// floor. Pure: three only for its triangulation.
import { ShapeUtils, Vector2 } from "three";
import { insetPolygon } from "@spatialtimber/ui";
import type { XY } from "../../design/model";
import type { StoreysData } from "../storeysData";
import type { Colours } from "./colours";
import { shade } from "./colours";
import { core3d } from "./core";
import type { Core3d } from "./core";
import type { ExtStyle } from "./style";

export type ExtLayer = { positions: Float32Array; colors: Float32Array };
export type ExtStorey = {
  index: number;
  solid: ExtLayer;
  skin: Float32Array | null;
  /** thin lines in the line colour (rooms, apartments' volumes) and in the edge colour (the building's outline, the shaft) */
  lines: Float32Array;
  edges: Float32Array;
  /** thick dashed apartment lines: point pairs */
  dashed: [number, number, number][];
  /** the top of the storey's solids (the selection's outline lies just over it) */
  top: number;
};
export type ExtBuilt = { storeys: ExtStorey[]; style: ExtStyle; h: number; triangles: number };

/** The style's measures (metres). */
export const EXT_M = {
  /** Massing: the shadow gap under each storey's volumes, and how far its slab stands back from the facade */
  gap: 0.28,
  gapInset: 0.35,
  /** Plates and skin: the floor plate and the room plates on it */
  plate: 0.12,
  roomPlate: 0.34,
  /** Line drawing: the coloured floor */
  floor: 0.06,
  /** a corridor's plate (every style): the circulation stays open, as the core */
  corridor: 0.14,
  /** the core's floor */
  coreFloor: 0.12,
  /** the storeys lifted apart (`explode`) */
  explode: 2.4,
} as const;

// ── geometry helpers (as storeys.ts) ──
const open = (r: readonly XY[]): XY[] => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : [...r]);
function area(r: readonly XY[]): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; }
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
const mid = (r: readonly XY[]): XY => [(r[0][0] + r[1][0]) / 2 + (r[2][0] - r[1][0]) * 1e-4, (r[0][1] + r[1][1]) / 2 + (r[2][1] - r[1][1]) * 1e-4];
function polygons(rings: readonly XY[][]): { outer: XY[]; holes: XY[][] }[] {
  const rs = rings.map(open).filter((r) => r.length >= 3);
  const depth = rs.map((r, i) => rs.filter((o, j) => j !== i && inside(mid(r), o)).length);
  const outers = rs.map((r, i) => ({ r, i })).filter((x) => depth[x.i] % 2 === 0);
  const out = outers.map((o) => ({ outer: o.r, holes: [] as XY[][] }));
  rs.forEach((r, i) => {
    if (depth[i] % 2 === 0) return;
    let best = -1, bestA = Infinity;
    outers.forEach((o, k) => { const a = Math.abs(area(o.r)); if (inside(mid(r), o.r) && a < bestA) { best = k; bestA = a; } });
    if (best >= 0) out[best].holes.push(r);
  });
  return out;
}
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

class Writer {
  p: number[] = [];
  c: number[] = [];
  constructor(private side: number) {}
  private tri(a: number[], b: number[], cc: number[], col: [number, number, number]) {
    for (const q of [a, b, cc]) { this.p.push(q[0], q[1], q[2]); this.c.push(lin(col[0]), lin(col[1]), lin(col[2])); }
  }
  flat(rings: readonly XY[][], y: number, hex: string, up = true) {
    const col = shade(hex, [0, up ? 1 : -1, 0], this.side);
    for (const g of polygons(rings)) {
      const outer = g.outer.map(([x, z]) => new Vector2(x, z));
      const holes = g.holes.map((h) => h.map(([x, z]) => new Vector2(x, z)));
      const pts = [...outer, ...holes.flat()];
      for (const [i, j, k] of ShapeUtils.triangulateShape(outer, holes)) {
        const a = pts[i], b = pts[j], c = pts[k];
        this.tri([a.x, y, a.y], [b.x, y, b.y], [c.x, y, c.y], col);
      }
    }
  }
  /** A prism over plan rings from y0 to y1: its top, its sides (and its bottom when asked). */
  prism(rings: readonly XY[][], y0: number, y1: number, hex: string, bottom = false) {
    if (y1 - y0 < 1e-6) return;
    this.flat(rings, y1, hex, true);
    if (bottom) this.flat(rings, y0, hex, false);
    for (const g of polygons(rings))
      for (const ring of [g.outer, ...g.holes]) {
        const sgn = (area(ring) > 0 ? 1 : -1) * (ring === g.outer ? 1 : -1);
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          const ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez);
          if (l < 1e-9) continue;
          const col = shade(hex, [(ez / l) * sgn, 0, (-ex / l) * sgn], this.side);
          this.tri([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], col);
          this.tri([a[0], y0, a[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], col);
        }
      }
  }
  out(): ExtLayer {
    return { positions: new Float32Array(this.p), colors: new Float32Array(this.c) };
  }
}

/** Line segments, each drawn once (a shared edge of two rooms is one line). */
class Lines {
  v: number[] = [];
  private seen = new Set<string>();
  seg(a: [number, number, number], b: [number, number, number]) {
    const k = (p: number[]) => p.map((x) => Math.round(x * 100)).join(",");
    const ka = k(a), kb = k(b);
    const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    if (ka === kb || this.seen.has(key)) return;
    this.seen.add(key);
    this.v.push(...a, ...b);
  }
  /** A ring at height y. */
  ring(r: readonly XY[], y: number) {
    const o = open(r);
    o.forEach((p, i) => { const q = o[(i + 1) % o.length]; this.seg([p[0], y, p[1]], [q[0], y, q[1]]); });
  }
  /** The vertical edges at a ring's corners (where it turns) from y0 to y1. */
  risers(r: readonly XY[], y0: number, y1: number) {
    const o = open(r);
    o.forEach((p, i) => {
      const a = o[(i - 1 + o.length) % o.length], b = o[(i + 1) % o.length];
      const cr = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
      if (Math.abs(cr) > 1e-6) this.seg([p[0], y0, p[1]], [p[0], y1, p[1]]);
    });
  }
  box(r: readonly XY[], y0: number, y1: number, bottom = true) {
    this.ring(r, y1);
    if (bottom) this.ring(r, y0);
    this.risers(r, y0, y1);
  }
  pairs(): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (let i = 0; i < this.v.length; i += 3) out.push([this.v[i], this.v[i + 1], this.v[i + 2]]);
    return out;
  }
}

/** The storeys of the subdivision in a style, with the colours of the moment. `h` the storey's height (today's), `side`
 *  how much darker a wall turned from the light is (the city's palette). */
export function buildExtension(data: StoreysData, style: Exclude<ExtStyle, "today">, c: Colours, h: number, side: number): ExtBuilt {
  const contours = data.floors[0]?.input.contours ?? [];
  const cores: (Core3d | { ring: XY[]; blocks: []; well: null; shaft: [] })[] = data.cores.map((r) => core3d(r, contours, h) ?? { ring: open(r), blocks: [], well: null, shaft: [] });
  const wells = cores.flatMap((k) => (k.well ? [k.well] : []));
  const N = c.N;
  let triangles = 0;
  const storeys = data.floors.map((fl, fi): ExtStorey => {
    const m = new Writer(side);
    const lines = new Lines();
    const edges = new Lines();
    const dashed = new Lines();
    const first = fi === 0;
    const units = fl.input.units;
    // where a style's volumes start and end on this storey
    const base = style === "massing" ? EXT_M.gap : style === "plates" ? EXT_M.plate : 0;
    const top = style === "cardboard" || style === "massing" ? h : style === "plates" ? EXT_M.plate + EXT_M.roomPlate : EXT_M.floor;
    // the floor plates under everything (Plates and skin, Massing's inset slab); the stairwell open from the second storey
    const holes = first ? [] : wells;
    if (style === "plates") m.prism([...contours, ...holes], 0, EXT_M.plate, N.corridor, true);
    if (style === "massing") {
      const inset = contours.map((r) => insetPolygon(open(r), EXT_M.gapInset) as XY[]);
      m.prism([...inset, ...holes], 0, EXT_M.gap, N.gapTone, true);
    }
    for (const u of units) {
      const rooms = u.plan?.rooms ?? [];
      // a room by room picture: Cardboard, Plates and Line drawing always (the rooms carry the apartment's colour by
      // default); Massing only for an apartment opened (selected, or measured room by room)
      const split = rooms.length > 0 && (style !== "massing" || c.opened(u.apt));
      if (split) {
        for (const r of rooms) {
          const col = c.room(u.apt, { key: r.key, type: r.type });
          m.prism(r.rings, base, top, col, style !== "cardboard" || first);
          for (const ring of r.rings) lines.box(ring, base, top, style !== "cardboard" || first);
        }
      } else {
        m.prism(u.rings, base, top, c.apartment(u.apt), style !== "cardboard" || first);
        for (const ring of u.rings) lines.box(ring, base, top, style !== "cardboard" || first);
      }
      // the apartment's thick dashed line: along its top (and down its corners in Cardboard)
      if (style !== "massing")
        for (const ring of u.rings) {
          const y = top + 0.03;
          dashed.ring(ring, y);
          if (style === "cardboard") {
            dashed.risers(ring, 0, y);
            if (first) dashed.ring(ring, 0.02);
          }
        }
    }
    // the corridors: a low plate, open as the core
    const cy = style === "massing" ? EXT_M.gap : style === "plates" ? EXT_M.plate : 0;
    for (const r of fl.input.corridors ?? []) {
      m.prism([r], cy, cy + EXT_M.corridor, N.corridor, true);
      lines.box(r, cy, cy + EXT_M.corridor);
    }
    // the cores: their floor (the stairwell open from the second storey), the stair, the shaft's edges
    for (const k of cores) {
      const cy0 = style === "plates" ? EXT_M.plate : style === "massing" ? EXT_M.gap : 0;
      m.prism(!first && k.well ? [k.ring, k.well] : [k.ring], cy0, cy0 + EXT_M.coreFloor, N.core, true);
      // the stair rises to the next storey; on the top one it reaches the roof (a question: end it at the top floor)
      for (const b of k.blocks) {
        m.prism([b.ring], b.y0 + cy0, Math.min(h, b.y1 + cy0), N.stair, true);
        lines.box(b.ring, b.y0 + cy0, Math.min(h, b.y1 + cy0));
      }
      for (const [a, b] of k.shaft) edges.seg(a, b);
      edges.ring(k.ring, cy0 + EXT_M.coreFloor);
    }
    // the building's outline: in the Line drawing and under the skin, its rings and corners in the city's edge colour
    if (style === "lines" || style === "plates") for (const r of contours) edges.box(r, 0, h);
    // the Line drawing: each apartment as the edges of its volume (its rings at the floor and the ceiling, its corners)
    if (style === "lines") for (const u of units) for (const ring of u.rings) { edges.ring(ring, h); edges.risers(ring, EXT_M.floor, h); }
    // the translucent skin (Plates and skin): the outline's sides from the floor to the next
    let skin: Float32Array | null = null;
    if (style === "plates") {
      const s: number[] = [];
      for (const g of polygons(contours))
        for (const ring of [g.outer, ...g.holes])
          for (let i = 0; i < ring.length; i++) {
            const a = ring[i], b = ring[(i + 1) % ring.length];
            s.push(a[0], 0, a[1], b[0], 0, b[1], b[0], h, b[1], a[0], 0, a[1], b[0], h, b[1], a[0], h, a[1]);
          }
      skin = new Float32Array(s);
    }
    const out = m.out();
    triangles += out.positions.length / 9;
    return { index: fi, solid: out, skin, lines: new Float32Array(lines.v), edges: new Float32Array(edges.v), dashed: dashed.pairs(), top };
  });
  return { storeys, style, h, triangles };
}
