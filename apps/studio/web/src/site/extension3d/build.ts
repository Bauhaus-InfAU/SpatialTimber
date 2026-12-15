// The extension's storeys in style A "Cardboard" (ui's EXTENSION_3D): every room a box of the storey's height in its
// colour with thin lines a darker hue of its face, every apartment outlined by the thick dashed line along its top and
// down its corners; no windows, no wall thickness, no slabs. The cores and the corridors are white card with no
// thickness: the corridors' floor, the core's floor (the stairwell open from the second storey), the stair's treads and
// landings flat (none on the topmost storey: no flight rises to the roof), the lift's shaft four see-through upright cards (core.ts). The colours come from colours.ts by the selection and
// the measure shown. Per storey the layers: the solid faces, the ghosts' faces (the rest while an apartment is selected),
// the missing boxes (no face: the hatch, Extension3D.tsx), the still hatch over the apartments without an interior, the thin lines (solid and faded, a colour per vertex) and the
// dashed apartment lines (every apartment alike, the ghosts too: they keep their outline readable). The frame is storeys.ts's: x the plan's x, z the plan's y, y up from the
// storey's floor. Pure: three only for its triangulation.
import { ShapeUtils, Vector2 } from "three";
import { hover3D, unfurnished3D } from "@spatialtimber/ui";
import type { Line3D } from "@spatialtimber/ui";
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
  /** the values outside the band lit in the panel, drawn at EXTENSION_3D analysis.dimOpacity */
  dim: ExtLayer;
  /** the lift's shafts, drawn see-through (EXTENSION_3D core.shaftOpacity) so they do not hide the stair */
  shaft: ExtLayer;
  /** the missing boxes' faces (positions only: the hatch is drawn on them) */
  missing: Float32Array;
  /** the still hatch over the apartments without an interior (EXTENSION_3D unfurnished): their faces again in the
   *  hatch's colour (unfurnished3D of the face's), over solid faces and over the ghosts' (drawn at their own opacities) */
  hatch: ExtLayer;
  hatchGhost: ExtLayer;
  /** thin lines, a colour per vertex: solid, and faded */
  lines: ExtLayer;
  fadedLines: ExtLayer;
  /** the dashed apartment lines (point pairs): the same white dash on every apartment, kept apart for the halo under
   *  it (EXTENSION_3D apartmentLine.halo; on a ghost at ghost.edgeOpacity times halo.opacity) */
  dashed: V3[];
  dashedGhost: V3[];
  /** the same line round the apartments' foot, drawn on the lowest storey shown only */
  foot: V3[];
  footGhost: V3[];
  /** the top of the storey's solids (the selection's outline lies just over it) */
  top: number;
  /** context K3 while apartments are selected (EXTENSION_3D context): the other apartments' outlines, their rooms'
   *  hairlines on the floor and the core's clay outline, as fat lines (px); the core's clay faces see-through */
  context: CtxLine[];
  coreFaces: ExtLayer;
};
/** A fat line of the context: its segments (point pairs) and its pen. */
export type CtxLine = { pts: V3[] } & Line3D;
export type ExtBuilt = { storeys: ExtStorey[]; h: number; triangles: number };

/** The style's measures (metres). */
export const EXT_M = {
  /** the white card floors (corridors, cores) stand this far over the storey's floor, so they never meet a room's bottom */
  card: 0.02,
  /** the dashed apartment line runs this far over the boxes' tops */
  dashOver: 0.06,
} as const;

// ── geometry helpers (as storeys.ts) ──
export const open = (r: readonly XY[]): XY[] => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : [...r]);
function area(r: readonly XY[]): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
export function inside(p: XY, r: readonly XY[]): boolean {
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
export class Writer {
  p: number[] = [];
  c: number[] = [];
  constructor(private side: number, private coloured = true) {}
  private tri(a: number[], b: number[], cc: number[], col: [number, number, number]) {
    for (const q of [a, b, cc]) { this.p.push(q[0], q[1], q[2]); if (this.coloured) this.c.push(lin(col[0]), lin(col[1]), lin(col[2])); }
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
  /** A prism over plan rings from y0 to y1: its top (in `topHex` when given), its sides (and its bottom when asked). */
  prism(rings: readonly XY[][], y0: number, y1: number, hex: string, bottom = false, topHex = hex) {
    if (y1 - y0 < 1e-6) return;
    this.flat(rings, y1, topHex, true);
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
export class Lines {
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

/** An apartment without an interior: no design shown in it, the 2D canvas's test for its no-design hatch
 *  (ui/DesignCanvas.tsx, `shown[id].drawing`; the taken out ones and those no run has reached yet included). */
export const unfurnishedOf = (data: Pick<StoreysData, "model">, apt: string): boolean => !data.model.shown[apt]?.drawing;

/** The storeys of the subdivision in Cardboard, with the colours of the moment. `h` the storey's height (today's),
 *  `side` how much darker a wall turned from the light is (the city's palette). */
export function buildExtension(data: StoreysData, c: Colours, h: number, side: number, hover: { apt: string; room: string | null } | null = null, detailed: ReadonlySet<string> = new Set()): ExtBuilt {
  const contours = data.floors[0]?.input.contours ?? [];
  const cores: (Core3d | { ring: XY[]; treads: []; landings: []; shaft: []; well: null })[] = data.cores.map(
    (r) => core3d(r, contours, h) ?? { ring: open(r), treads: [], landings: [], shaft: [], well: null },
  );
  let triangles = 0;
  const storeys = data.floors.map((fl, fi): ExtStorey => {
    const W = { solid: new Writer(side), faded: new Writer(side), dim: new Writer(side), shaft: new Writer(side), missing: new Writer(side, false), hatch: new Writer(side), hatchGhost: new Writer(side), core: new Writer(side) };
    // context K3 while apartments are selected: the rest steps back behind the detail (no dash, no halo, no room volumes)
    // (not under the Walls utilisation: the walls carry that picture, Extension3D.tsx)
    const k3 = c.selected.size > 0 && c.mode !== "walls";
    const X = c.T.context;
    const ctx = new Map<string, CtxLine>();
    const cpen = (l: Line3D) => { const k = `${l.colour}|${l.px}|${l.opacity}`; let x = ctx.get(k); if (!x) ctx.set(k, (x = { pts: [], ...l })); return x; };
    const outlineBox = (L: CtxLine, r: readonly XY[], y0: number, y1: number) => {
      const o = open(r);
      o.forEach((p, i) => {
        const q = o[(i + 1) % o.length], a = o[(i - 1 + o.length) % o.length];
        L.pts.push([p[0], y1, p[1]], [q[0], y1, q[1]], [p[0], y0, p[1]], [q[0], y0, q[1]]);
        if (Math.abs((p[0] - a[0]) * (q[1] - p[1]) - (p[1] - a[1]) * (q[0] - p[0])) > 1e-6) L.pts.push([p[0], y0, p[1]], [p[0], y1, p[1]]);
      });
    };
    const L = { solid: new Lines(), faded: new Lines() };
    const D = new Lines(), F = new Lines(), DG = new Lines(), FG = new Lines();
    const first = fi === 0;
    const top = h;
    const put = (rings: readonly XY[][], f: Face, lit = false, unfurnished = false) => {
      // the box: its faces in its look, its thin lines in its face's darker hue; a bottom only on the first storey
      if (f.look === "missing") W.missing.prism(rings, 0, top, f.col, first);
      else {
        // under the cursor: a lighter hue of its own colour (ui's hover3D), whatever the colour says (type, room, value)
        const col = lit ? hover3D(f.col, c.T.hover) : f.col;
        W[f.look].prism(rings, 0, top, col, first);
        // without an interior: the still hatch over every face, a darker tone of the face's own colour
        if (unfurnished) W[f.look === "solid" ? "hatch" : "hatchGhost"].prism(rings, 0, top, unfurnished3D(col, c.T.unfurnished), first);
      }
      for (const ring of rings) L[f.look === "solid" ? "solid" : "faded"].box(ring, 0, top, first, f.line);
    };
    for (const u of fl.input.units) {
      const rooms = u.plan?.rooms ?? [];
      const box = c.apartment(u.apt);
      const on = hover?.apt === u.apt;
      // an apartment drawn at the plan's detail keeps only its dashed line here: its walls, openings, floor and
      // furniture come from detail.ts
      const ghost = !detailed.has(u.apt) && box.look === "faded";
      if (detailed.has(u.apt)) { /* drawn by detail.ts */ }
      else if (k3 && ghost) {
        // an apartment of the context: one see-through volume in its colour outlined thin along its top, its foot and
        // its corners; its rooms only as hairlines on the floor
        const col = on && hover!.room === null ? hover3D(box.col, c.T.hover) : box.col;
        W.faded.prism(u.rings, 0, top, col, first);
        if (c.typed(u.apt) && unfurnishedOf(data, u.apt)) W.hatchGhost.prism(u.rings, 0, top, unfurnished3D(col, c.T.unfurnished), first);
        for (const ring of u.rings) outlineBox(cpen(X.apartment.outline), ring, 0.003, top + 0.003);
        const dr = data.model.shown[u.apt]?.drawing;
        const rr = dr && dr.placed ? dr.rooms : rooms;
        for (const r of rr) for (const ring of r.rings) { const o = open(ring); o.forEach((p2, i) => { const q = o[(i + 1) % o.length]; cpen(X.room).pts.push([p2[0], 0.025, p2[1]], [q[0], 0.025, q[1]]); }); }
        continue;
      }
      else if (rooms.length && box.look !== "missing") for (const r of rooms) put(r.rings, c.room(u.apt, { key: r.key, type: r.type }), on && (hover!.room === null || hover!.room === r.key));
      else put(u.rings, box, on && hover!.room === null, c.typed(u.apt) && unfurnishedOf(data, u.apt));
      // the apartment's dashed line: along its top, down its corners, round its foot (drawn on the lowest storey shown)
      // a ghost's line apart (its halo fainter); an apartment at detail is never a ghost; in context K3 the apartment
      // at detail has none (its cut line carries it)
      if (k3 && detailed.has(u.apt)) continue;
      const [d, f] = ghost ? [DG, FG] : [D, F];
      for (const ring of u.rings) {
        const y = top + EXT_M.dashOver;
        d.ring(ring, y, c.T.apartmentLine.colour);
        d.risers(ring, 0, y, c.T.apartmentLine.colour);
        f.ring(ring, EXT_M.card, c.T.apartmentLine.colour);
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
      if (k3) {
        // the core in context K3: a see-through clay volume outlined in clay
        W.core.prism([k.ring], 0, top, X.core.face, first);
        outlineBox(cpen(X.core.outline), k.ring, 0.003, top + 0.003);
        continue;
      }
      wf.flat(!first && k.well ? [k.ring, k.well] : [k.ring], EXT_M.card, sh.col);
      lf.ring(k.ring, EXT_M.card, sh.line);
      // the topmost storey: no flight rising to the roof (no treads, no turn landing), only the arriving floor and the shaft
      for (const q of fi === data.floors.length - 1 ? [] : [...k.treads, ...k.landings]) {
        wf.quad(q, tr.col);
        lf.quad(q, tr.line);
      }
      for (const q of k.shaft) {
        ws.quad(q, sf.col);
        lf.quad(q, sf.line);
      }
    }
    const solid = W.solid.out(), fadedFaces = W.faded.out(), dim = W.dim.out(), shaft = W.shaft.out(), missing = W.missing.out().positions;
    const hatch = W.hatch.out(), hatchGhost = W.hatchGhost.out(), coreFaces = W.core.out();
    triangles += (solid.positions.length + fadedFaces.positions.length + dim.positions.length + shaft.positions.length + missing.length + hatch.positions.length + hatchGhost.positions.length) / 9;
    return { index: fi, solid, faded: fadedFaces, dim, shaft, missing, hatch, hatchGhost,lines: L.solid.out(), fadedLines: L.faded.out(), dashed: D.pairs(), dashedGhost: DG.pairs(), foot: F.pairs(), footGhost: FG.pairs(), top, context: [...ctx.values()].filter((x) => x.pts.length > 1), coreFaces };
  });
  return { storeys, h, triangles };
}

/** The storeys drawn (indices in the stack): the one picked in the floor selector alone; else all of them, also while
 *  apartments are selected (the architect, 2026-12-15: a selection hides no storey). */
export function storeysShown(n: number, sel: number | null): Set<number> {
  if (sel !== null && sel >= 0 && sel < n) return new Set([sel]);
  return new Set(Array.from({ length: n }, (_, i) => i));
}


/** A carrying wall of the structure run in 3D: its kind (a facade on the building's contour, a boundary on another
 *  apartment outline, an inner wall), its thickness and its utilisation. */
export type LoadWall = { a: XY; b: XY; util: number; kind: "facade" | "boundary" | "inner"; thick: number };

/** The carrying walls of a storey as the old demonstrator drew them (its wallGeometry and heat): each a slab of its
 *  kind's thickness (ui's WALL_M) centred on its line, the storey's height, its faces in its utilisation's colour
 *  (`colourOf`: utilColour3D, UTIL_OVER over 1.0), lit when hovered. Twelve triangles a wall, in order, so a hit's
 *  face index over 12 is the wall. Walls that do not carry are not in the run's list. */
export function wallSlabs(loads: readonly { a: XY; b: XY; util: number; kind: "outline" | "interior" }[], contours: readonly XY[][], h: number, side: number, colourOf: (u: number) => string, thick: { facade: number; boundary: number; inner: number }, hover: { lighten: number } | null = null, lit = -1): { faces: ExtLayer; facade: ExtLayer; walls: LoadWall[]; solidIdx: number[]; facadeIdx: number[] } {
  const onContour = (p: XY, q: XY) => contours.some((r) => open(r).some((c0, k, o) => {
    const c1 = o[(k + 1) % o.length];
    const d = (x: XY) => { const ex = c1[0] - c0[0], ey = c1[1] - c0[1], l2 = ex * ex + ey * ey || 1; const t = Math.max(0, Math.min(1, ((x[0] - c0[0]) * ex + (x[1] - c0[1]) * ey) / l2)); return Math.hypot(x[0] - c0[0] - t * ex, x[1] - c0[1] - t * ey); };
    return d(p) < 0.3 && d(q) < 0.3;
  }));
  // the facade's slabs in their own layer (drawn see-through, EXTENSION_3D analysis.facadeOpacity), the inner and
  // boundary ones solid; per layer the walls in the order of their triangles
  const w = new Writer(side), wf = new Writer(side);
  const walls: LoadWall[] = [];
  const solidIdx: number[] = [], facadeIdx: number[] = [];
  for (const x of loads) {
    const kind = x.kind === "interior" ? "inner" : onContour(x.a, x.b) ? "facade" : "boundary";
    const t = thick[kind];
    const dx = x.b[0] - x.a[0], dy = x.b[1] - x.a[1], l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const nx = (-dy / l) * (t / 2), ny = (dx / l) * (t / 2);
    const ring: XY[] = [[x.a[0] + nx, x.a[1] + ny], [x.b[0] + nx, x.b[1] + ny], [x.b[0] - nx, x.b[1] - ny], [x.a[0] - nx, x.a[1] - ny]];
    const col = colourOf(x.util);
    (kind === "facade" ? facadeIdx : solidIdx).push(walls.length);
    (kind === "facade" ? wf : w).prism([ring], 0, h, hover && walls.length === lit ? hover3D(col, hover) : col, true);
    walls.push({ a: x.a, b: x.b, util: x.util, kind, thick: t });
  }
  return { faces: w.out(), facade: wf.out(), walls, solidIdx, facadeIdx };
}
