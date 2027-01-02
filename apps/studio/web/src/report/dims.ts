// The dimensions of the report's storey sheet, as pure functions: a length as on a drawn plan (`dimText`), the chains
// along the outline (`dimChains`: openings, wall axes, the whole length; an inner corner's edges with chains of their
// own), where a chain's figures stand (`figures`), and the scale a storey is drawn at (`scaleFor`). Everything is in
// the plan's metres; what has a size on paper (the gaps between the chains, the figures) is multiplied by `k`, the
// scale over 100, so a sheet at 1:200 reads like one at 1:100. No React here.
import { cleanRing } from "../site/plan";
import { OUTDOOR } from "../studio/walls";
import type { WallGrid } from "../studio/walls";
import type { XY } from "../design/model";
import type { Lang } from "@spatialtimber/ui/lang";

/** A length as on a drawn plan: metres with two decimals, below one metre whole centimetres; what is left under a
 *  centimetre (the half centimetre of the 0.625 m grid) in millimetres, set raised. */
export function dimText(m: number, l: Lang = "en"): { main: string; half: string } {
  const mm = Math.round(m * 1000);
  const half = mm % 10;
  const cm = Math.floor(mm / 10);
  const main = cm >= 100 ? `${Math.floor(cm / 100)}${l === "de" ? "," : "."}${String(cm % 100).padStart(2, "0")}` : String(cm);
  return { main, half: half ? String(half) : "" };
}

/** The values in order, each once (within 2 cm). */
export function uniq(v: readonly number[]): number[] {
  const out: number[] = [];
  for (const x of [...v].sort((a, b) => a - b)) if (!out.length || x - out[out.length - 1] > 0.02) out.push(x);
  return out;
}

export type SideId = "top" | "bottom" | "left" | "right";
/** An edge of the outline: horizontal (`dir` "h") at y = `line`, or vertical at x = `line`, from `lo` to `hi`; `side`
 *  where the outside lies; `outer` when it lies on the outline's box, else it belongs to an inner corner. */
export type Edge = { dir: "h" | "v"; line: number; lo: number; hi: number; side: SideId; outer: boolean };

/** The box round rings. */
export function boxOf(rings: readonly (readonly XY[])[]): { x0: number; y0: number; x1: number; y1: number } | null {
  const p = rings.flat();
  if (!p.length) return null;
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** The outline's edges along the axes, with the side their outside lies on. Slanted edges carry no chain. */
export function edgesOf(outline: readonly (readonly XY[])[]): Edge[] {
  const box = boxOf(outline);
  if (!box) return [];
  const out: Edge[] = [];
  for (const raw of outline) {
    const r = cleanRing(raw.map((p) => [p[0], p[1]] as XY));
    let a = 0;
    r.forEach((p, i) => { const q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; });
    const ccw = a > 0 ? 1 : -1;      // y down: a positive area runs clockwise on the page, its outside on the left of each edge
    r.forEach((p, i) => {
      const q = r[(i + 1) % r.length];
      const dx = q[0] - p[0], dy = q[1] - p[1];
      if (Math.abs(dy) < 1e-6 && Math.abs(dx) > 1e-6) {
        const side: SideId = dx * ccw > 0 ? "top" : "bottom";
        out.push({ dir: "h", line: p[1], lo: Math.min(p[0], q[0]), hi: Math.max(p[0], q[0]), side, outer: Math.abs(p[1] - (side === "top" ? box.y0 : box.y1)) < 1e-3 });
      } else if (Math.abs(dx) < 1e-6 && Math.abs(dy) > 1e-6) {
        const side: SideId = dy * ccw > 0 ? "right" : "left";
        out.push({ dir: "v", line: p[0], lo: Math.min(p[1], q[1]), hi: Math.max(p[1], q[1]), side, outer: Math.abs(p[0] - (side === "left" ? box.x0 : box.x1)) < 1e-3 });
      }
    });
  }
  return out;
}

const on = (e: Edge, a: XY, b: XY): [number, number] | null => {
  const across = e.dir === "h" ? 1 : 0, along = 1 - across;
  if (Math.abs(a[across] - e.line) > 1e-3 || Math.abs(b[across] - e.line) > 1e-3) return null;
  const lo = Math.max(e.lo, Math.min(a[along], b[along])), hi = Math.min(e.hi, Math.max(a[along], b[along]));
  return hi - lo > 1e-3 ? [lo, hi] : null;
};

/** The ends of the openings on an edge: its windows, and the open fronts of the loggias behind it (the railings). */
export function openingsOn(e: Edge, windows: readonly { a: XY; b: XY }[], grid: WallGrid | null): number[] {
  const out: number[] = [];
  for (const w of windows) { const s = on(e, w.a, w.b); if (s) out.push(...s); }
  // an open front runs over its loggia alone: two loggias side by side are two fronts
  const fronts = new Map<string, [number, number]>();
  for (const s of grid?.sides().values() ?? []) {
    if (s.k !== "r" || (s.ax === "h") !== (e.dir === "h") || Math.abs(grid!.across(s.ax, s.line) - e.line) > 1e-3) continue;
    const v0 = grid!.along(s.ax, s.pos), v1 = grid!.along(s.ax, s.pos + 1);
    if (v0 < e.lo - 1e-3 || v1 > e.hi + 1e-3) continue;
    const z = [s.a, s.b].find((c) => c.k === "apt" && c.type !== null && OUTDOOR.has(c.type));
    const key = z && z.k === "apt" ? `${z.apt}|${z.room}` : "";
    const f = fronts.get(key);
    fronts.set(key, f ? [Math.min(f[0], v0), Math.max(f[1], v1)] : [v0, v1]);
  }
  for (const f of fronts.values()) out.push(...f);
  return out;
}

/** Where the axes of the inner walls meet an edge, in metres along it (its ends left out). */
export function axesOn(e: Edge, grid: WallGrid | null): number[] {
  if (!grid) return [];
  const out: number[] = [];
  const line = Math.round((e.line - (e.dir === "h" ? grid.y0 : grid.x0)) / grid.g);
  const org = e.dir === "h" ? grid.x0 : grid.y0;
  // the arm that leads from the edge into the building
  const into = ({ top: "N", bottom: "S", left: "E", right: "W" } as const)[e.side];
  for (let n = Math.round((e.lo - org) / grid.g) + 1; n < Math.round((e.hi - org) / grid.g); n++) {
    const arms = e.dir === "h" ? grid.arms(n, line) : grid.arms(line, n);
    if (arms[into]) out.push(org + n * grid.g);
  }
  return out;
}

/** One chain: along x at y = `at` (`dir` "h") or along y at x = `at`, its points, and the side it stands on. `ext`: the
 *  extension lines from the facade to the chain, drawn by the chain nearest the building. `whole`: the length of the
 *  building, in the stronger ink. */
export type Chain = { dir: "h" | "v"; side: SideId; at: number; pts: number[]; ext: [number, number] | null; whole: boolean; kind: "openings" | "axes" | "whole"; inner: boolean };

/** The gaps of the chains in metres at 1:100: from the facade's face to the first chain, from chain to chain; on the two
 *  sides where a chain's figures stand toward the building (bottom, right) the first is wider. */
export const GAP = { first: 0.38, more: 0.12, next: 0.5, ext: 0.16 } as const;

/**
 * The chains of a storey. On each side of the outline's box, from the building outward: the openings of the edges lying
 * on that side, the axes of the inner walls meeting them, and at the bottom and on the left the whole length. A level
 * that would say nothing is left out. An edge of an inner corner gets its own, in the corner: its openings, its axes,
 * else its length. `face`: from the outline to the facade's outer face.
 */
export function dimChains(outline: readonly (readonly XY[])[], grid: WallGrid | null, windows: readonly { a: XY; b: XY }[], face: number, k = 1): Chain[] {
  const box = boxOf(outline);
  if (!box) return [];
  const out: Chain[] = [];
  const edges = edgesOf(outline);
  const sign = (s: SideId) => (s === "top" || s === "left" ? -1 : 1);
  const far = (s: SideId, level: number) => face + (GAP.first + (sign(s) > 0 ? GAP.more : 0) + level * GAP.next) * k;
  const both = (e: Edge) => {
    const op = openingsOn(e, windows, grid), ax = axesOn(e, grid);
    const o = uniq([e.lo, e.hi, ...op]), a = uniq([e.lo, e.hi, ...ax]);
    const same = o.length === a.length && o.every((v, i) => Math.abs(v - a[i]) < 0.02);
    return { op: op.length && !same ? o : null, ax: ax.length ? a : null };
  };
  const put = (e: Edge, level: number, pts: number[], kind: Chain["kind"], inner: boolean, ext: boolean) => {
    const at = e.line + sign(e.side) * far(e.side, level);
    out.push({ dir: e.dir, side: e.side, at, pts, kind, inner, whole: false, ext: ext ? [e.line + sign(e.side) * (face + GAP.ext * k), at] : null });
  };
  for (const side of ["top", "bottom", "left", "right"] as const) {
    const mine = edges.filter((e) => e.side === side && e.outer).sort((a, b) => a.lo - b.lo);
    const got = mine.map(both);
    const whole = side === "bottom" || side === "left";
    const short = (e: Edge) => e.hi - e.lo < (e.dir === "h" ? box.x1 - box.x0 : box.y1 - box.y0) - 1e-3;
    let level = 0;
    if (got.some((g) => g.op)) {
      mine.forEach((e, i) => got[i].op && put(e, level, got[i].op!, "openings", false, true));
      level++;
    }
    // the axes; an edge shorter than the building without any says its own length
    const axes = mine.map((e, i) => got[i].ax ?? (short(e) ? [e.lo, e.hi] : null));
    if (axes.some(Boolean)) {
      mine.forEach((e, i) => axes[i] && put(e, level, axes[i]!, "axes", false, level === 0));
      level++;
    }
    if (whole && mine.length) {
      const h = mine[0].dir === "h";
      const line = side === "bottom" ? box.y1 : box.x0;
      const at = line + sign(side) * far(side, level);
      out.push({ dir: mine[0].dir, side, at, pts: h ? [box.x0, box.x1] : [box.y0, box.y1], kind: "whole", inner: false, whole: true, ext: level === 0 ? [line + sign(side) * (face + GAP.ext * k), at] : null });
    }
  }
  for (const e of edges.filter((x) => !x.outer)) {
    const g = both(e);
    let level = 0;
    if (g.op) put(e, level++, g.op, "openings", true, true);
    put(e, level, g.ax ?? [e.lo, e.hi], "axes", true, level === 0);
  }
  return out;
}

/** How far the chains reach beyond the outline's box on each side, figures included (metres). */
export function marginsOf(outline: readonly (readonly XY[])[], chains: readonly Chain[], face: number, k = 1): { left: number; right: number; top: number; bottom: number } {
  const b = boxOf(outline)!;
  const m = { left: face, right: face, top: face, bottom: face };
  const text = 0.3 * k;      // the figures above a chain, and the ends of its line
  for (const c of chains) {
    if (c.inner) continue;
    if (c.side === "top") m.top = Math.max(m.top, b.y0 - c.at + text);
    else if (c.side === "left") m.left = Math.max(m.left, b.x0 - c.at + text);
    else if (c.side === "bottom") m.bottom = Math.max(m.bottom, c.at - b.y1 + 0.15 * k);
    else m.right = Math.max(m.right, c.at - b.x1 + 0.15 * k);
  }
  return m;
}

/** The size of a chain's figures in metres at 1:100 (2 mm on paper). */
export const FIGURE_M = 0.2;
/** The width of a figure: the mono type's 0.6 of the size a character, the raised one at two thirds. */
export const figureWidth = (t: { main: string; half: string }, size: number): number => (t.main.length + 0.66 * t.half.length) * 0.6 * size;

/** A chain's figures: the middle of each piece, its text, and whether it stands beyond the line (`under`) because its
 *  piece is shorter than it and so is the one before it. */
export function figures(c: Pick<Chain, "pts">, size: number, l: Lang): { mid: number; text: { main: string; half: string }; under: boolean }[] {
  const out: { mid: number; text: { main: string; half: string }; under: boolean }[] = [];
  let end = -Infinity;      // where the last figure above the line ends
  for (let i = 0; i + 1 < c.pts.length; i++) {
    const a = c.pts[i], b = c.pts[i + 1];
    if (b - a <= 0.01) continue;
    const text = dimText(b - a, l), mid = (a + b) / 2, w = figureWidth(text, size);
    const under = mid - w / 2 < end + 0.15 * size;
    if (!under) end = mid + w / 2;
    out.push({ mid, text, under });
  }
  return out;
}

/** The scales a storey may be drawn at, the largest first. */
export const SCALES = [100, 125, 150, 200, 250, 300, 400, 500, 750, 1000] as const;
/** The largest scale at which `size(scale)` (the drawing with its chains, in millimetres of paper) fits `room`; the
 *  smallest there is when none does. */
export function scaleFor(size: (scale: number) => { w: number; h: number }, room: { w: number; h: number }, scales: readonly number[] = SCALES): number {
  return scales.find((s) => { const z = size(s); return z.w <= room.w + 1e-6 && z.h <= room.h + 1e-6; }) ?? scales[scales.length - 1];
}

/** The marks of a scale bar for a scale: round metres, 40 to 90 mm of paper long. */
export function barSteps(scale: number): number[] {
  const mm = 1000 / scale;      // paper millimetres a metre
  for (const u of [1, 2, 5, 10, 20, 50]) if (5 * u * mm >= 40) return [0, u, 2 * u, 5 * u].filter((x) => x * mm <= 95);
  return [0, 100];
}
