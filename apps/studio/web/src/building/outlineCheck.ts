// The outline against the engines' limits (2026-12-15, the board "The outline's size check in 2D"): no React here.
// - The structure model's frame: the surrogate's raster of 32 x 96 nodes of 0.625 m, the long side along the 96, so at
//   most 19.375 x 59.375 m, and at most 5 storeys. Counted exactly as the structure code counts it
//   (stc/src/stc/structure/vendor/stbridge/encode.py `make_frame`: every contour's points together, the long side the one
//   strictly longer in metres, cells = round(side / 0.625) with Python's rounding, half to even; nodes = cells + 1). The
//   test tests/outlineCheck.test.ts and the server's test_outline_check.py check the same table of cases against it.
// - Too large is a warning, never a block: the outline can still be drawn and every step but the structure runs; the
//   structure is then skipped as "outline too large" (the Walls step, the Performance panel's Structure row).
// - The apartment mix engine at its pin (6691678) plans a rectangle as one bar along its bounding box (`makeFrame`,
//   `pickAxis`) and a right-angled L (six corners, one inner corner: its own `lCorner`) as two wings. Any other outline
//   would be planned as its bounding box, a wrong plan: Floor is skipped with ONLY_RECT_OR_L instead. An L the engine
//   then declines (a core missing in a leg) gives the engine's own warning as Floor's reason (`engineReason`).

import { lCorner, wingsOf } from "./her";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { BRIEF } from "../texts/brief";

/** the brief's texts in the language shown now (read where a sentence is worded, never kept) */
const tx = () => textsIn(BRIEF);
const EN = textsIn(BRIEF, "en");

/** The structure model's raster (encode.py H, W, GRID) and its most storeys (MAX_FLOORS). */
export const MODEL = { rows: 32, cols: 96, step: 0.625, storeys: 5 } as const;
/** The longest and the deepest outline the structure model takes, metres (59.375 and 19.375). */
export const MAX_LONG = (MODEL.cols - 1) * MODEL.step;
export const MAX_SHORT = (MODEL.rows - 1) * MODEL.step;

// The words below as constants are the English (the source, texts/brief.ts), kept for the parts that still read them;
// the functions beside them say the same in the language shown.
/** "at most 59.38 x 19.38 m" */
export const LIMIT_WORDS = EN.limitWords(MAX_LONG, MAX_SHORT);
export const limitWords = (): string => tx().limitWords(MAX_LONG, MAX_SHORT);
/** The Building tab's Size row under an outline too large (the board's words). */
export const SIZE_ROW_WORDS = EN.sizeRow(MAX_LONG, MAX_SHORT);
export const sizeRowWords = (): string => tx().sizeRow(MAX_LONG, MAX_SHORT);
/** The Structure row of the Performance panel, and the Walls step's reason, while the outline is too large. */
export const STRUCTURE_SKIPPED = EN.structureSkipped;
export const structureSkipped = (): string => tx().structureSkipped;
/** Floor's reason on an outline the apartment mix engine cannot take (neither a rectangle nor an L). */
export const ONLY_RECT_OR_L = EN.onlyRectOrL;
/** Floor's reason on an L whose cores the engine at its pin cannot split into its two wings (2026-12-15). */
export const L_NEEDS_CORES = EN.lNeedsCores;

/** Python's round(): to the nearest whole number, a half to the even one (numpy's float64 rounds so too). */
export function roundHalfEven(v: number): number {
  const f = Math.floor(v);
  const d = v - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

export type SizeCheck = {
  /** the outline's extent along the plan's x and y, metres */
  w: number;
  h: number;
  /** the long side runs along y (encode.py `swap`: y strictly longer than x) */
  swap: boolean;
  /** the long and the short side, metres */
  long: number;
  short: number;
  /** the cells the structure code counts along the long and the short side */
  cellsLong: number;
  cellsShort: number;
  /** the outline fits the structure model's frame */
  fits: boolean;
  longOver: boolean;
  shortOver: boolean;
};

/** The outline (every contour's points together) against the structure model's frame, as `make_frame` measures it; null
 *  without points. */
export function sizeCheck(points: readonly { x: number; y: number }[]): SizeCheck | null {
  if (!points.length) return null;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const swap = h > w;
  const long = swap ? h : w, short = swap ? w : h;
  const cellsLong = roundHalfEven(long / MODEL.step), cellsShort = roundHalfEven(short / MODEL.step);
  const longOver = cellsLong + 1 > MODEL.cols, shortOver = cellsShort + 1 > MODEL.rows;
  return { w, h, swap, long, short, cellsLong, cellsShort, fits: !longOver && !shortOver, longOver, shortOver };
}

/** The outline's contours' points, flattened. */
export const outlinePoints = (contours: readonly { points: readonly { x: number; y: number }[] }[]) => contours.flatMap((c) => c.points);

/** Too large for the structure model (false without an outline). */
export const tooLarge = (contours: readonly { points: readonly { x: number; y: number }[] }[]): boolean => {
  const c = sizeCheck(outlinePoints(contours));
  return !!c && !c.fits;
};

/** The plan's line under an outline too large: by how much, each side over its limit ("64.38 m long: the structure model
 *  takes at most 59.38 m"); empty when it fits. */
export function sizeLines(c: SizeCheck | null): string[] {
  if (!c || c.fits) return [];
  const out: string[] = [];
  if (c.longOver) out.push(tx().tooLong(c.long, MAX_LONG));
  if (c.shortOver) out.push(tx().tooDeep(c.short, MAX_SHORT));
  return out;
}

/** The storeys over the structure model's most, in words, or null. */
export function storeysOver(floors: number): string | null {
  return floors > MODEL.storeys ? tx().storeysOver(floors, MODEL.storeys) : null;
}

// ── the apartment mix engine's slab ─────────────────────────────────────────────────────────────────────────────────

const ringArea = (pts: readonly { x: number; y: number }[]) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
};

/** The outline is the slab the apartment mix engine assumes: one contour that fills its bounding box (a rectangle along
 *  the plan's axes; corners on a straight edge do not count). False without an outline or with more than one contour. */
export function isRectangle(contours: readonly { points: readonly { x: number; y: number }[] }[]): boolean {
  if (contours.length !== 1) return false;
  const pts = contours[0].points;
  if (pts.length < 4) return false;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const box = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  return box > 1e-9 && Math.abs(ringArea(pts) - box) <= 1e-6 * Math.max(1, box);
}

type Ring = { points: readonly { x: number; y: number }[] };

/** The outline is an L as the apartment mix engine sees one: one right-angled contour of six corners with one inner
 *  corner (the engine's own `lCorner`, so the two cannot disagree; corners on a straight edge do not count). */
export function isLShape(contours: readonly Ring[]): boolean {
  return lCorner(contours as unknown as Parameters<typeof lCorner>[0]) !== null;
}

/** THE rule of what the apartment mix engine at its pin declines, in one place: why it is not asked for this outline,
 *  or null when it is. A rectangle (`isRectangle`) or an L (`isLShape`) goes to the engine. 2026-12-15: an L with
 *  cores is asked only when the engine's own `wingsOf` can split it into two wings with its cores (it declines
 *  otherwise, "An L-shaped floor needs a core in each leg, wholly inside it, or a core against the seam between the legs to serve both"; since the pin 15b671a a core against the seam serves both wings): Floor is skipped before the run with L_NEEDS_CORES instead
 *  of failing after it. Without cores the studio's own blocker says so. Never a block: Floor is skipped with the
 *  reason. */
export function mixDeclines(contours: readonly Ring[], cores: readonly Ring[] = []): string | null {
  if (!contours.length) return null;
  if (isRectangle(contours)) return null;
  if (!isLShape(contours)) return tx().onlyRectOrL;
  if (!cores.length) return null;
  type S = Parameters<typeof wingsOf>[0];
  const w = wingsOf(contours as unknown as S, cores as unknown as S);
  return w && "why" in w ? tx().lNeedsCores : null;
}

/** The engine's own reason when Generate gave no floor plan (its warnings, per engine, as the worker hands them back:
 *  the catalog's `warnings`), the per-floor lines left out and the bar engine's standing note on an L (it plans bars
 *  only and leaves every L to the other engine, so it is no reason); null without one. Shown as Floor's reason, never
 *  an empty plan. */
export function engineReason(warnings: Readonly<Record<string, readonly string[]>> | null | undefined): string | null {
  const seen = new Set<string>();
  for (const ws of Object.values(warnings ?? {})) for (const w of ws ?? []) if (w && !/^Floor \d/.test(w) && !/plans bars only/.test(w)) seen.add(w.trim());
  return seen.size ? [...seen].join(" ") : null;
}

/** The steps skipped on this outline, with their reasons (null: the step runs): Floor on an outline the apartment mix
 *  engine declines (`mixDeclines`), the structure (Walls) on one too large for the structure model (`on`: the
 *  pre-check's switch, off as version 53). Never a block: every other step runs. */
export function skipsOf(contours: readonly Ring[], cores: readonly Ring[] = [], on = true): { floor: string | null; walls: string | null } {
  if (!contours.length) return { floor: null, walls: null };
  return { floor: mixDeclines(contours, cores), walls: on && tooLarge(contours) ? tx().structureSkipped : null };
}
