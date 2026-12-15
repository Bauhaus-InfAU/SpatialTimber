// The extension's storeys in style A "Cardboard" (ui's EXTENSION_3D): every room a box of the storey's height in its
// colour with thin lines a darker hue of its face, every apartment outlined by the thick dashed line along its top and
// down its corners; no windows, no wall thickness, no slabs. The cores and the corridors are white card with no
// thickness: the corridors' floor, the core's floor (the stairwell open from the second storey), the stair's treads and
// landings flat, the lift's shaft four see-through upright cards (core.ts). The colours come from colours.ts by the selection and
// the measure shown. Per storey the layers: the solid faces, the ghosts' faces (the rest while an apartment is selected),
// the missing boxes (no face: the hatch, Extension3D.tsx), the thin lines (solid and faded, a colour per vertex) and the
// dashed apartment lines (every apartment alike, the ghosts too: they keep their outline readable). The frame is storeys.ts's: x the plan's x, z the plan's y, y up from the
// storey's floor. Pure: three only for its triangulation.
import { ShapeUtils, Vector2 } from "three";
import type { XY } from "../../design/model";
import type { StoreysData } from "../storeysData";
import type { Colours, Face } from "./colours";
import { shade } from "./colours";
import { core3d } from "./core";
import type { Core3d, Quad, V3 } from "./core";

export type ExtLayer = { positions: Float32Array; colors: Float32Array };
export type ExtStorey = {
  index: number;
  /** opaque faces, a colour per vertex (the flat light baked in) */
  solid: ExtLayer;
  /** the ghosts' faces, drawn near transparent (EXTENSION_3D ghost.faceOpacity) */
  faded: ExtLayer;
  /** the lift's shafts, drawn see-through (EXTENSION_3D core.shaftOpacity) so they do not hide the stair */
  shaft: ExtLayer;
  /** the missing boxes' faces (positions only: the hatch is drawn on them) */
  missing: Float32Array;
  /** thin lines, a colour per vertex: solid, and faded */
  lines: ExtLayer;
  fadedLines: ExtLayer;
  /** the dashed apartment lines (point pairs), every apartment alike: the selected ones and the ghosts */
  dashed: V3[];
  /** the same line round the apartments' foot, drawn on the lowest storey shown only */
  foot: V3[];
  /** the top of the storey's solids (the selection's outline lies just over it) */
  top: number;
};
export type ExtBuilt = { storeys: ExtStorey[]; h: number; triangles: number };

/** The style's measures (metres). */
export const EXT_M = {
  /** the white card floors (corridors, cores) stand this far over the storey's floor, so they never meet a room's bottom */
  card: 0.02,
  /** the dashed apartment line runs this far over the boxes' tops */
  dashOver: 0.06,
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
const hexLin = (h: string): V3 => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255)) as V3;

/** Faces, a colour per vertex (or none: the missing boxes). */
class Writer {
  p: number[] = [];
  c: number[] = [];
  /** the hover's lift (linear light) added to the faces written while it is set: the old demonstrator's emissive glow */
  lift: V3 | null = null;
  constructor(private side: number, private coloured = true) {}
  private tri(a: number[], b: number[], cc: number[], col: [number, number, number]) {
    const l = this.lift ?? [0, 0, 0];
    for (const q of [a, b, cc]) { this.p.push(q[0], q[1], q[2]); if (this.coloured) this.c.push(lin(col[0]) + l[0], lin(col[1]) + l[1], lin(col[2]) + l[2]); }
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
  /** A card in 3D (a tread, a landing, a wall of the shaft), lit by its normal. */
  quad(q: Quad, hex: string) {
    const [a, b, c, d] = q;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    const col = shade(hex, [n[0] / l, Math.abs(n[1] / l), n[2] / l], this.side);
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }
  out(): ExtLayer {
    return { positions: new Float32Array(this.p), colors: new Float32Array(this.c) };
  }
}

/** Line segments, each drawn once (a shared edge of two rooms is one line, in the colour of the first). */
class Lines {
  v: number[] = [];
  c: number[] = [];
  private seen = new Set<string>();
  seg(a: V3, b: V3, hex: string) {
    const k = (p: number[]) => p.map((x) => Math.round(x * 100)).join(",");
    const ka = k(a), kb = k(b);
    const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    if (ka === kb || this.seen.has(key)) return;
    this.seen.add(key);
    const col = hexLin(hex);
    this.v.push(...a, ...b);
    this.c.push(...col, ...col);
  }
  /** A ring at height y. */
  ring(r: readonly XY[], y: number, hex: string) {
    const o = open(r);
    o.forEach((p, i) => { const q = o[(i + 1) % o.length]; this.seg([p[0], y, p[1]], [q[0], y, q[1]], hex); });
  }
  /** The vertical edges at a ring's corners (where it turns) from y0 to y1. */
  risers(r: readonly XY[], y0: number, y1: number, hex: string) {
    const o = open(r);
    o.forEach((p, i) => {
      const a = o[(i - 1 + o.length) % o.length], b = o[(i + 1) % o.length];
      const cr = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
      if (Math.abs(cr) > 1e-6) this.seg([p[0], y0, p[1]], [p[0], y1, p[1]], hex);
    });
  }
  box(r: readonly XY[], y0: number, y1: number, bottom: boolean, hex: string) {
    this.ring(r, y1, hex);
    if (bottom) this.ring(r, y0, hex);
    this.risers(r, y0, y1, hex);
  }
  quad(q: Quad, hex: string) {
    q.forEach((p, i) => this.seg(p, q[(i + 1) % 4], hex));
  }
  out(): ExtLayer {
    return { positions: new Float32Array(this.v), colors: new Float32Array(this.c) };
  }
  pairs(): V3[] {
    const out: V3[] = [];
    for (let i = 0; i < this.v.length; i += 3) out.push([this.v[i], this.v[i + 1], this.v[i + 2]]);
    return out;
  }
}

/** The storeys of the subdivision in Cardboard, with the colours of the moment. `h` the storey's height (today's),
 *  `side` how much darker a wall turned from the light is (the city's palette). */
export function buildExtension(data: StoreysData, c: Colours, h: number, side: number, hover: { apt: string; room: string | null } | null = null): ExtBuilt {
  // the hover's lift: EXTENSION_3D hover, its glow times its intensity added in linear light (as an emissive)
  const glow = hexLin(c.T.hover.glow).map((v) => v * c.T.hover.intensity) as V3;
  const contours = data.floors[0]?.input.contours ?? [];
  const cores: (Core3d | { ring: XY[]; treads: []; landings: []; shaft: []; well: null })[] = data.cores.map(
    (r) => core3d(r, contours, h) ?? { ring: open(r), treads: [], landings: [], shaft: [], well: null },
  );
  let triangles = 0;
  const storeys = data.floors.map((fl, fi): ExtStorey => {
    const W = { solid: new Writer(side), faded: new Writer(side), shaft: new Writer(side), missing: new Writer(side, false) };
    const L = { solid: new Lines(), faded: new Lines() };
    const D = new Lines(), F = new Lines();
    const first = fi === 0;
    const top = h;
    const put = (rings: readonly XY[][], f: Face, lit = false) => {
      // the box: its faces in its look, its thin lines in its face's darker hue; a bottom only on the first storey
      if (f.look === "missing") W.missing.prism(rings, 0, top, f.col, first);
      else {
        W[f.look].lift = lit ? glow : null;
        W[f.look].prism(rings, 0, top, f.col, first);
        W[f.look].lift = null;
      }
      for (const ring of rings) L[f.look === "faded" ? "faded" : "solid"].box(ring, 0, top, first, f.line);
    };
    for (const u of fl.input.units) {
      const rooms = u.plan?.rooms ?? [];
      const box = c.apartment(u.apt);
      const on = hover?.apt === u.apt;
      if (rooms.length && box.look !== "missing") for (const r of rooms) put(r.rings, c.room(u.apt, { key: r.key, type: r.type }), on && (hover!.room === null || hover!.room === r.key));
      else put(u.rings, box, on && hover!.room === null);
      // the apartment's dashed line: along its top, down its corners, round its foot (drawn on the lowest storey shown)
      for (const ring of u.rings) {
        const y = top + EXT_M.dashOver;
        D.ring(ring, y, c.T.apartmentLine.colour);
        D.risers(ring, 0, y, c.T.apartmentLine.colour);
        F.ring(ring, EXT_M.card, c.T.apartmentLine.colour);
      }
    }
    // the shared floors and the cores: white card, faded with the rest while an apartment is selected; the shaft's faces
    // see-through (its edges full)
    const sh = c.shared(), tr = c.shared("tread"), sf = c.shared("shaft");
    const faded = sh.look === "faded";
    const wf = W[faded ? "faded" : "solid"], lf = L[faded ? "faded" : "solid"], ws = faded ? W.faded : W.shaft;
    for (const r of fl.input.corridors ?? []) {
      wf.flat([r], EXT_M.card, sh.col);
      lf.ring(r, EXT_M.card, sh.line);
    }
    for (const k of cores) {
      wf.flat(!first && k.well ? [k.ring, k.well] : [k.ring], EXT_M.card, sh.col);
      lf.ring(k.ring, EXT_M.card, sh.line);
      for (const q of [...k.treads, ...k.landings]) {
        wf.quad(q, tr.col);
        lf.quad(q, tr.line);
      }
      for (const q of k.shaft) {
        ws.quad(q, sf.col);
        lf.quad(q, sf.line);
      }
    }
    const solid = W.solid.out(), fadedFaces = W.faded.out(), shaft = W.shaft.out(), missing = W.missing.out().positions;
    triangles += (solid.positions.length + fadedFaces.positions.length + shaft.positions.length + missing.length) / 9;
    return { index: fi, solid, faded: fadedFaces, shaft, missing, lines: L.solid.out(), fadedLines: L.faded.out(), dashed: D.pairs(), foot: F.pairs(), top };
  });
  return { storeys, h, triangles };
}

/** The storeys drawn (indices in the stack): the one picked in the floor selector alone; else, with apartments
 *  selected, only their storeys; else all of them. The others are not drawn at all (the architect, 2026-12-15). */
export function storeysShown(n: number, sel: number | null, selected: readonly number[]): Set<number> {
  if (sel !== null && sel >= 0 && sel < n) return new Set([sel]);
  const s = new Set(selected.filter((i) => i >= 0 && i < n));
  return s.size ? s : new Set(Array.from({ length: n }, (_, i) => i));
}

