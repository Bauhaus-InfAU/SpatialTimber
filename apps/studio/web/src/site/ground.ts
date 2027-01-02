// The map under the 2D top views (H326; IN92, R32: variant G of the map page of H304): the Strassenbefahrung street surfaces as a quiet ground, the Demonstrator's dashed plot lines,
// the building outlines and the plot numbers on top, the street names at every zoom. The data is the server's
// `site_ground` (apps/studio/server/src/stc_studio/ground.py) in the scene's frame as integer decimetres (x east, y south); here
// it is turned into the plan's frame (site/plan.ts: the grid with y down) and drawn on a canvas under the plan
// (GroundMap.tsx). The pure parts (the matrix, the label rules, the thinning of the street names, the layer order, the
// buckets for culling) are tested in tests/ground.test.ts; `drawGround` needs a browser.
import { sceneToPlan } from "./plan";
import type { P2, XZ } from "./plan";
import { crownPath } from "./trees";
import type { TreeForm } from "./look3d";
import type { Code } from "../texts/server";
import type { CityId } from "./sites";

type Poly = number[][];          // rings, each a flat list x0, y0, x1, y1, ... (decimetres)
export type GroundData = {
  x: number; z: number; r: number; unit: "dm"; origin: [number, number]; licence: string;
  /** the credit's sentences with their codes ("; " between them), and the message's (a server before them: absent) */
  licence_codes?: Code[]; message_codes?: Code[];
  bld: Poly[]; parE: number[][]; parL: [string, number, number, number, number][]; strN: [string, number, number, number][];
  sb_fahrbahn: Poly[]; sb_gehweg: Poly[]; sb_radweg: Poly[]; sb_parkflaeche: Poly[]; sb_gruenflaeche: Poly[]; sb_gleiskoerper: Poly[];
  /** H333 (IN97): the trees [x, y, crown diameter] (dm, Baumkataster), the benches [x, y] and the playgrounds (OSM); an
   *  answer of an older server may lack them */
  tr?: number[][]; bn?: number[][]; pg?: Poly[];
  sources: Record<string, string>; missing: string[]; message: string | null;
};

/** The order the layers are drawn in, bottom first (variant G): the street space, the playgrounds (H333), the plot
 *  lines, the tree crowns and the benches (H333: under the buildings, whose fill covers a crown reaching over a roof),
 *  the buildings, then the plot numbers and the street names on top. */
export const LAYER_ORDER = ["sb_gehweg", "sb_gruenflaeche", "sb_fahrbahn", "sb_parkflaeche", "sb_radweg", "sb_gleiskoerper", "pg", "parE", "tr", "bn", "bld", "parL", "strN"] as const;
export type LayerKey = (typeof LAYER_ORDER)[number];
export const POLY_LAYERS = ["sb_gehweg", "sb_gruenflaeche", "sb_fahrbahn", "sb_parkflaeche", "sb_radweg", "sb_gleiskoerper", "pg", "bld"] as const;

/** The radius the page asks for around the site (m): the box covers the app's farthest zoom (600 m across). */
export const GROUND_R = 500;

// ── the frame ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type PlanView = { metresAcross: number; centerX: number; centerY: number };
/** The canvas matrix [a, b, c, d, e, f] (setTransform) from scene decimetres to CSS pixels of a canvas `w` x `h` that
 *  shows the plan view `view` (her canvas: the view box of ui/fit.ts `viewBoxOf`): screen = R (scene - anchor) turned
 *  into the plan (`sceneToPlan`), then placed as `planPixel` places a plan point. */
export function groundMatrix(view: PlanView, w: number, h: number, anchor: XZ, bearingDeg: number): [number, number, number, number, number, number] {
  const ppm = w / view.metresAcross;
  const sb = Math.sin((bearingDeg * Math.PI) / 180), cb = Math.cos((bearingDeg * Math.PI) / 180);
  // plan x = sb dx - cb dz, plan y = cb dx + sb dz, with (dx, dz) the scene point less the anchor, in metres
  const k = ppm / 10;
  return [k * sb, k * cb, -k * cb, k * sb,
    w / 2 + ppm * (-sb * anchor.x + cb * anchor.z - view.centerX),
    h / 2 + ppm * (-cb * anchor.x - sb * anchor.z - view.centerY)];
}
export const applyM = (m: readonly number[], x: number, y: number): P2 => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** The scene's box (decimetres) that the canvas shows: the inverse of the matrix at its four corners. */
export function visibleBox(m: readonly number[], w: number, h: number): [number, number, number, number] {
  const det = m[0] * m[3] - m[1] * m[2];
  const inv = (X: number, Y: number): P2 => {
    const x = X - m[4], y = Y - m[5];
    return [(m[3] * x - m[2] * y) / det, (-m[1] * x + m[0] * y) / det];
  };
  const c = [inv(0, 0), inv(w, 0), inv(0, h), inv(w, h)];
  return [Math.min(...c.map((p) => p[0])), Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[0])), Math.max(...c.map((p) => p[1]))];
}
/** How far a direction of the unturned map (x east, y south) turns on the plan, degrees clockwise: 90 - bearing. */
export const screenTurnDeg = (bearingDeg: number): number => 90 - bearingDeg;
/** An angle (degrees, y down) turned to read upright: in [-90, 90). */
export const uprightDeg = (a: number): number => ((((a + 90) % 180) + 180) % 180) - 90;

// ── the labels ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** The plot numbers' rule (variant G): map-sized (1.5 m tall, the area 0.9 m below once that is 6 px) from 9 px, but never
 *  taller than `mapMaxPx` (the area keeps its 0.6 of the number), so near the plan they stay quiet beside its own labels;
 *  between 1 and 6 px per metre a small fixed number (11 px) on the plots of at least `SMALL_MIN_PX2` on screen; below 1 px
 *  per metre none. */
export const PLOT = { mapM: 1.5, areaM: 0.9, mapFromPx: 9, mapMaxPx: 14, areaFromPx: 6, smallPx: 11, smallFromPpm: 1, smallMinPx2: 2500 };
export type PlotLabels = { mode: "map"; f1: number; f2: number | null } | { mode: "small"; f1: number; minPx2: number } | { mode: "none" };
export function plotLabels(ppm: number): PlotLabels {
  const f1 = PLOT.mapM * ppm;
  if (f1 >= PLOT.mapFromPx) {
    const f2 = PLOT.areaM * ppm;
    const k = Math.min(1, PLOT.mapMaxPx / f1);
    return { mode: "map", f1: f1 * k, f2: f2 >= PLOT.areaFromPx ? f2 * k : null };
  }
  if (ppm >= PLOT.smallFromPpm) return { mode: "small", f1: PLOT.smallPx, minPx2: PLOT.smallMinPx2 };
  return { mode: "none" };
}

/** The street names: 10.5 px, each name at most once per `sameNamePx`, none touching another (a circle of half its width
 *  plus 4 px), none cut by the canvas's edge. */
export const STREET_NAMES = { px: 10.5, sameNamePx: 220, pad: 4, edgeY: 12 };
export type NameCand = { name: string; X: number; Y: number; w: number };
/** The candidates kept, in their order: the first that fits wins. */
export function placeNames(cands: readonly NameCand[], W: number, H: number): number[] {
  const placed: { name: string; X: number; Y: number; r: number }[] = [];
  const out: number[] = [];
  cands.forEach((c, i) => {
    const r = c.w / 2 + STREET_NAMES.pad;
    if (c.X < r || c.Y < STREET_NAMES.edgeY || c.X > W - r || c.Y > H - STREET_NAMES.edgeY) return;
    if (placed.some((q) => Math.hypot(q.X - c.X, q.Y - c.Y) < q.r + r || (q.name === c.name && Math.hypot(q.X - c.X, q.Y - c.Y) < STREET_NAMES.sameNamePx))) return;
    placed.push({ name: c.name, X: c.X, Y: c.Y, r });
    out.push(i);
  });
  return out;
}

/** The plot lines: the Demonstrator's dashes (1.5 m, gaps 1 m) at 30 % ink from `dashFromPpm` px per metre; below that
 *  solid, one device pixel wide and fainter, since the dashes then cost about half again of the whole map (H326 bench:
 *  132 against 85 ms at 600 m across) and are shorter than 3 px, so they read as grey anyway. */
export const PLOT_LINES = { dash: [15, 10] as [number, number], alpha: 0.3, solidAlpha: 0.16, dashFromPpm: 2 };
export const plotLineStyle = (ppm: number): { dash: [number, number] | null; alpha: number } =>
  ppm >= PLOT_LINES.dashFromPpm ? { dash: PLOT_LINES.dash, alpha: PLOT_LINES.alpha } : { dash: null, alpha: PLOT_LINES.solidAlpha };

/** The building outlines (twice H326's, IN97): 2.8 px from `fineFromPpm` px per metre; below, a line of `fineDevicePx`
 *  device pixels (`width` null) a little darker, so it keeps its weight. */
export const BUILDING_LINES = { px: 2.8, fineFromPpm: 3, fineDevicePx: 2, alphaDark: 0.5, alphaLight: 0.55, fineAlphaDark: 0.6, fineAlphaLight: 0.66 };
export const buildingLineStyle = (ppm: number, dark: boolean): { width: number | null; alpha: number } =>
  ppm >= BUILDING_LINES.fineFromPpm
    ? { width: BUILDING_LINES.px, alpha: dark ? BUILDING_LINES.alphaDark : BUILDING_LINES.alphaLight }
    : { width: null, alpha: dark ? BUILDING_LINES.fineAlphaDark : BUILDING_LINES.fineAlphaLight };

/** The street furniture (H333, IN97): a tree is its crown, a circle of the Baumkataster's diameter, filled in the map's
 *  green with a fine rim, the crowns of a cell one shape (overlapping crowns do not darken); a bench a square of
 *  `benchM` metres, never under `benchMinPx`; a playground a light fill with a dashed rim. None of it below `fromPpm` px
 *  per metre, where a crown would be a speck. */
export const FURNITURE = { benchM: 0.9, benchMinPx: 2.5, fromPpm: 0.8, treeRimAlpha: 0.22, benchAlpha: 0.55, playRimAlpha: 0.25 };
/** The box (dm) of a tree [x, y, d]: its crown's. */
export const treeBox = (t: readonly number[]): number[] => [t[0] - t[2] / 2, t[1] - t[2] / 2, t[0] + t[2] / 2, t[1] + t[2] / 2];

// ── the picked building ─────────────────────────────────────────────────────────────────────────────────────────────
function inRings(rings: readonly P2[][], x: number, y: number): boolean {
  let inside = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}
/** The footprints that are not the picked building: the plan marks that one itself (the roof guide, site/RoofGuide.tsx),
 *  so a footprint whose middle lies on the roof (plan metres) is left out. */
export function withoutPicked(bld: readonly Poly[], roof: readonly P2[][], anchor: XZ, bearingDeg: number): Poly[] {
  if (!roof.length) return bld.slice();
  return bld.filter((poly) => {
    const r = poly[0];
    if (!r || r.length < 6) return true;
    let sx = 0, sy = 0;
    for (let i = 0; i < r.length; i += 2) { sx += r[i]; sy += r[i + 1]; }
    const n = r.length / 2;
    const [px, py] = sceneToPlan(sx / n / 10, sy / n / 10, anchor, bearingDeg);
    return !inRings(roof, px, py);
  });
}

// ── where the map leaves room for the plan ──────────────────────────────────────────────────────────────────────────
/** What the map keeps clear (plan metres): `areas`, each the rings of one area (the picked building's roof, each outline
 *  of the plan), on which no label is drawn, since a label shows through the plan's fills; `band`, the stretch of the
 *  plan's y where her canvas stacks the floors above the first (each `floorStackOffset` lower down): the map lines up
 *  with the first floor only, so nothing of it is drawn across that band. */
export type KeepOut = { areas: P2[][][]; band: [number, number] | null };
export const NO_KEEP_OUT: KeepOut = { areas: [], band: null };

/** The band of the floors stacked below the first: from the middle of the gap under the first floor to the middle of the
 *  gap under the last. `minY`, `maxY` the plan's outline on y (her canvas's points), `offset` her `floorStackOffset`,
 *  `floors` the floors she draws; null for one floor. */
export function stackBand(minY: number, maxY: number, offset: number, floors: number): [number, number] | null {
  if (!(floors > 1) || !(offset > 0) || !(maxY >= minY)) return null;
  const half = (offset - (maxY - minY)) / 2;
  return [maxY + half, maxY + offset * (floors - 1) + half];
}

/** A plan point of a screen pixel (CSS px) of a view `w` x `h`: the inverse of `planPixel`. */
export function planOfPixel(view: PlanView, w: number, h: number, X: number, Y: number): P2 {
  const ppm = w / view.metresAcross;
  return [view.centerX + (X - w / 2) / ppm, view.centerY + (Y - h / 2) / ppm];
}

/** Does a label's box on screen (CSS px, `X0 <= X1`, `Y0 <= Y1`) meet what the map keeps clear? Its corners and middle
 *  on an area, a corner of an area in the box, or the box across the band. */
export function labelBlocked(X0: number, Y0: number, X1: number, Y1: number, view: PlanView, w: number, h: number, k: KeepOut): boolean {
  const [ax, ay] = planOfPixel(view, w, h, X0, Y0), [bx, by] = planOfPixel(view, w, h, X1, Y1);
  if (k.band && by >= k.band[0] && ay <= k.band[1]) return true;
  const pts: P2[] = [[ax, ay], [bx, ay], [bx, by], [ax, by], [(ax + bx) / 2, (ay + by) / 2]];
  for (const area of k.areas) {
    if (pts.some(([x, y]) => inRings(area, x, y))) return true;
    for (const r of area) for (const [x, y] of r) if (x >= ax && x <= bx && y >= ay && y <= by) return true;
  }
  return false;
}

// ── buckets: each layer cut into cells, so a view draws only the cells it sees ──────────────────────────────────────
export const CELL_DM = 1000;        // 100 m
export type Bucket = { items: number[]; box: [number, number, number, number] };
/** The items (each a list of flat coordinate lists) by the cell of their box's middle; each cell's box is the union of
 *  its items' boxes, so a cell is drawn exactly when one of its items may be seen. */
export function bucketize(items: readonly (readonly number[][])[], cell = CELL_DM): Bucket[] {
  const cells = new Map<string, Bucket>();
  items.forEach((it, i) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const l of it) for (let k = 0; k < l.length; k += 2) {
      if (l[k] < x0) x0 = l[k];
      if (l[k] > x1) x1 = l[k];
      if (l[k + 1] < y0) y0 = l[k + 1];
      if (l[k + 1] > y1) y1 = l[k + 1];
    }
    if (!(x0 <= x1)) return;
    const key = `${Math.floor((x0 + x1) / 2 / cell)},${Math.floor((y0 + y1) / 2 / cell)}`;
    const b = cells.get(key);
    if (b) {
      b.items.push(i);
      b.box = [Math.min(b.box[0], x0), Math.min(b.box[1], y0), Math.max(b.box[2], x1), Math.max(b.box[3], y1)];
    } else cells.set(key, { items: [i], box: [x0, y0, x1, y1] });
  });
  return [...cells.values()];
}
export const boxesMeet = (a: readonly number[], b: readonly number[]): boolean => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

// ── the request ─────────────────────────────────────────────────────────────────────────────────────────────────────
const asked = new Map<string, Promise<GroundData>>();
/** The ground of the box around a point of a city's scene, asked once per city and box for the page (both canvases share it); a failed
 *  request is asked again the next time. */
export function fetchGround(city: CityId, x: number, z: number, r = GROUND_R): Promise<GroundData> {
  const key = `${city}_${Math.round(x / 10)}_${Math.round(z / 10)}_${r}`;
  let p = asked.get(key);
  if (!p) {
    p = fetch(`/api/studio/site_ground?x=${x.toFixed(1)}&z=${z.toFixed(1)}&r=${r}&city=${city}`).then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as GroundData;
    });
    p.catch(() => asked.delete(key));
    asked.set(key, p);
  }
  return p;
}

// ── the drawing (a browser's canvas) ────────────────────────────────────────────────────────────────────────────────
export type GroundTheme = { bg: string; ink: string; street: string; walk: string; green: string; tree: string; play: string; dark: boolean; sans: string; mono: string; treeSolid?: string };
type Cells = { box: [number, number, number, number]; path: Path2D; pts?: number[][] }[];
export type GroundPaths = Record<Exclude<LayerKey, "parL" | "strN">, Cells>;

function polyPath(list: readonly Poly[], idx: readonly number[]): Path2D {
  const p = new Path2D();
  for (const i of idx) for (const r of list[i]) {
    p.moveTo(r[0], r[1]);
    for (let k = 2; k < r.length; k += 2) p.lineTo(r[k], r[k + 1]);
    p.closePath();
  }
  return p;
}
function linePath(list: readonly number[][], idx: readonly number[]): Path2D {
  const p = new Path2D();
  for (const i of idx) {
    const l = list[i];
    p.moveTo(l[0], l[1]);
    for (let k = 2; k < l.length; k += 2) p.lineTo(l[k], l[k + 1]);
  }
  return p;
}
/** The cached paths of every layer, by cell. `bld` the footprints without the picked building; `tree` the crowns' form
 *  (H356, IN125: site/trees.ts; "circle" the plain circle of H333). */
export function groundPaths(d: GroundData, bld: readonly Poly[], tree: TreeForm | "circle" = "circle"): GroundPaths {
  const out = {} as GroundPaths;
  for (const k of POLY_LAYERS) {
    const list = (k === "bld" ? bld : d[k]) ?? [];
    out[k] = bucketize(list).map((b) => ({ box: b.box, path: polyPath(list, b.items) }));
  }
  out.parE = bucketize(d.parE.map((l) => [l])).map((b) => ({ box: b.box, path: linePath(d.parE, b.items) }));
  const tr = d.tr ?? [], bn = d.bn ?? [];
  out.tr = bucketize(tr.map((t) => [treeBox(t)])).map((b) => {
    const p = new Path2D();
    for (const i of b.items) {
      const [x, y, dm] = tr[i];
      if (tree !== "circle") { crownPath(p, tree, x, y, dm); continue; }
      p.moveTo(x + dm / 2, y);
      p.arc(x, y, dm / 2, 0, Math.PI * 2);
    }
    return { box: b.box, path: p };
  });
  // the benches: their points only; the square is drawn at the scale of the moment (it has a smallest size on screen)
  out.bn = bucketize(bn.map((q) => [[q[0], q[1]]])).map((b) => ({ box: b.box, path: new Path2D(), pts: b.items.map((i) => bn[i]) }));
  return out;
}

const widths = new Map<string, number>();
const inkOf = (T: GroundTheme) => (a: number) => `rgba(${T.ink},${a})`;

/** The map's shapes (variant G, without the labels) as steps, bottom first: each step draws one layer's cell, so a
 *  caller can spread the drawing over frames (groundRender.ts). `ctx`'s pixels are `dpr` times the CSS pixels; `m` the
 *  matrix of `groundMatrix`; only the cells that meet the box `vis` (scene decimetres) are drawn. */
export function* groundSteps(ctx: CanvasRenderingContext2D, P: GroundPaths, m: readonly number[], vis: readonly number[], dpr: number, T: GroundTheme): Generator<void, void, void> {
  const ppm = Math.hypot(m[0], m[1]) * 10;                 // CSS px per metre
  const px = (n: number) => n / (ppm / 10);               // CSS px as decimetres
  const ink = inkOf(T);
  const setM = () => ctx.setTransform(dpr * m[0], dpr * m[1], dpr * m[2], dpr * m[3], dpr * m[4], dpr * m[5]);
  const pl = plotLineStyle(ppm), bl = buildingLineStyle(ppm, T.dark);
  const fur = ppm >= FURNITURE.fromPpm;
  const bench = px(Math.max(FURNITURE.benchMinPx, FURNITURE.benchM * ppm));
  const layers: { k: keyof GroundPaths; style: () => void; draw: "fill" | "stroke" | "points" }[] = [
    { k: "sb_gehweg", draw: "fill", style: () => { ctx.fillStyle = T.walk; } },
    { k: "sb_gruenflaeche", draw: "fill", style: () => { ctx.fillStyle = T.green; } },
    { k: "sb_fahrbahn", draw: "fill", style: () => { ctx.fillStyle = T.street; } },
    { k: "sb_parkflaeche", draw: "fill", style: () => { ctx.fillStyle = ink(0.07); } },
    { k: "sb_radweg", draw: "fill", style: () => { ctx.fillStyle = ink(0.07); } },
    { k: "sb_gleiskoerper", draw: "fill", style: () => { ctx.fillStyle = ink(0.14); } },
    ...(fur ? [
      { k: "pg" as const, draw: "fill" as const, style: () => { ctx.fillStyle = T.play; } },
      { k: "pg" as const, draw: "stroke" as const, style: () => { ctx.strokeStyle = ink(FURNITURE.playRimAlpha); ctx.lineWidth = px(1); ctx.setLineDash([px(4), px(3)]); } },
    ] : []),
    { k: "parE", draw: "stroke", style: () => { ctx.strokeStyle = ink(pl.alpha); ctx.lineWidth = pl.dash ? px(1) : px(0.95 / dpr); ctx.setLineDash(pl.dash ?? []); } },
    ...(fur ? [
      // H356: the rim first, twice as wide, and the fill over it: only the outer half of the rim shows, so the lobes of
      // a crown and crowns that touch read as one canopy (no rims inside)
      { k: "tr" as const, draw: "stroke" as const, style: () => { ctx.setLineDash([]); ctx.strokeStyle = ink(FURNITURE.treeRimAlpha); ctx.lineWidth = px(1.6); } },
      { k: "tr" as const, draw: "fill" as const, style: () => { ctx.setLineDash([]); ctx.fillStyle = T.treeSolid ?? T.tree; } },
      { k: "bn" as const, draw: "points" as const, style: () => { ctx.setLineDash([]); ctx.fillStyle = ink(FURNITURE.benchAlpha); } },
    ] : []),
    { k: "bld", draw: "fill", style: () => { ctx.setLineDash([]); ctx.fillStyle = T.bg; } },
    { k: "bld", draw: "stroke", style: () => { ctx.setLineDash([]); ctx.strokeStyle = ink(bl.alpha); ctx.lineWidth = px(bl.width ?? (BUILDING_LINES.fineDevicePx * 0.95) / dpr); } },
  ];
  for (const L of layers)
    for (const c of P[L.k] ?? []) {
      if (!boxesMeet(c.box, vis)) continue;
      // the state is set again at every step: a caller may draw something else between two steps
      setM();
      ctx.lineJoin = "round";
      L.style();
      if (L.draw === "points") {
        const h = bench / 2;
        for (const q of c.pts ?? []) ctx.fillRect(q[0] - h, q[1] - h, 2 * h, 2 * h);
      } else if (L.draw === "fill") ctx.fill(c.path, L.k === "tr" ? "nonzero" : "evenodd");
      else ctx.stroke(c.path);
      yield;
    }
  ctx.setLineDash([]);
}

/** The plot numbers and the street names (in CSS pixels, drawn at every frame so they stay sharp, upright and apart),
 *  `turn` the plan's turn of the map (`screenTurnDeg`); a label whose box `blocked` names (`labelBlocked`) is left out. */
export function drawLabels(ctx: CanvasRenderingContext2D, d: GroundData, m: readonly number[], turn: number, w: number, h: number, dpr: number, T: GroundTheme, blocked: (X0: number, Y0: number, X1: number, Y1: number) => boolean = () => false): void {
  const ppm = Math.hypot(m[0], m[1]) * 10;
  const ink = inkOf(T);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const rule = plotLabels(ppm);
  if (rule.mode !== "none") {
    for (const [lab, x, y, afl, area] of d.parL) {
      if (rule.mode === "small" && area * ppm * ppm < rule.minPx2) continue;
      const [X, Y] = applyM(m, x, y);
      if (X < -40 || Y < -20 || X > w + 40 || Y > h + 20) continue;
      // the box of the number (and the area under it), the type monospaced: 0.6 of its size a character
      const two = rule.mode === "map" && rule.f2 !== null;
      const hw = 0.3 * Math.max(lab.length * rule.f1, two && rule.mode === "map" ? `${afl} m²`.length * (rule.f2 ?? 0) : 0);
      const top = two && rule.mode === "map" ? Y - rule.f1 * 0.95 : Y - rule.f1 / 2;
      const bottom = two && rule.mode === "map" ? Y + (rule.f2 ?? 0) * 1.25 : Y + rule.f1 / 2;
      if (blocked(X - hw, top, X + hw, bottom)) continue;
      if (rule.mode === "map") {
        const two = rule.f2 !== null;
        ctx.fillStyle = ink(0.85);
        ctx.font = `500 ${rule.f1}px ${T.mono}`;
        ctx.fillText(lab, X, two ? Y - rule.f1 * 0.45 : Y);
        if (rule.f2 !== null) {
          ctx.fillStyle = ink(0.6);
          ctx.font = `400 ${rule.f2}px ${T.mono}`;
          ctx.fillText(`${afl} m²`, X, Y + rule.f2 * 0.75);
        }
      } else {
        ctx.fillStyle = ink(0.7);
        ctx.font = `500 ${rule.f1}px ${T.mono}`;
        ctx.fillText(lab, X, Y);
      }
    }
  }
  ctx.font = `500 ${STREET_NAMES.px}px ${T.sans}`;
  const cands: NameCand[] = [];
  for (const [name, x, y] of d.strN) {
    const [X, Y] = applyM(m, x, y);
    if (X < -200 || Y < -50 || X > w + 200 || Y > h + 50) { cands.push({ name, X: -1e9, Y: -1e9, w: 0 }); continue; }
    let tw = widths.get(name);
    if (tw === undefined) { tw = ctx.measureText(name).width; widths.set(name, tw); }
    cands.push({ name, X, Y, w: tw });
  }
  ctx.fillStyle = ink(0.65);
  ctx.strokeStyle = T.bg;
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  for (const i of placeNames(cands, w, h)) {
    const c = cands[i];
    const a = uprightDeg(d.strN[i][3] + turn);
    const ca = Math.abs(Math.cos((a * Math.PI) / 180)), sa = Math.abs(Math.sin((a * Math.PI) / 180));
    const hx = (ca * c.w) / 2 + (sa * STREET_NAMES.px) / 2, hy = (sa * c.w) / 2 + (ca * STREET_NAMES.px) / 2;
    if (blocked(c.X - hx, c.Y - hy, c.X + hx, c.Y + hy)) continue;
    ctx.save();
    ctx.translate(c.X, c.Y);
    ctx.rotate((a * Math.PI) / 180);
    ctx.strokeText(c.name, 0, 0);
    ctx.fillText(c.name, 0, 0);
    ctx.restore();
  }
}

/** The whole map at once (shapes and labels): for a still picture or a measurement. */
export function drawGround(ctx: CanvasRenderingContext2D, d: GroundData, P: GroundPaths, m: readonly number[], turn: number, w: number, h: number, dpr: number, T: GroundTheme): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (const _ of groundSteps(ctx, P, m, visibleBox(m, w, h), dpr, T)) void _;
  drawLabels(ctx, d, m, turn, w, h, dpr, T);
}
