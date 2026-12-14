// The pre-check of the picked building (Q2, ticket T032, IN146; 2026-12-10): no three.js and no React here.
// - The outline comes from the flat roof, not from every face turned up: per picked building, its faces at most
//   FLAT_MAX_DEG from level, grouped in levels (heights within LEVEL_TOL_M); from the highest level down, as many levels
//   as hold together at least LEVEL_MIN_SHARE of the building's flat roof area (a set-back storey that covers half the
//   roof is the roof; a lift's housing or a stair tower is not, it stands on the roof below it). Before, the
//   union of every face turned up (pitched ones too, the lower roof around a set-back storey too) gave the outline,
//   which is the footprint.
// - A building without a flat roof large enough cannot be picked ("Use this building" says why).
// - An outline larger than the structure model's raster (32 x 96 nodes of 0.625 m: 19.375 x 59.375 m) is refused in the
//   brief: the Outline section is not set and says why, so nothing runs on it (the server refuses a fill and a
//   structure run on it too, stc_studio/precheck.py).
// - The building checks at selection (2026-12-14, `pickChecks`): every check is measured and returned, so the card can
//   say all that fails: the roof (at least FLAT_MIN_SHARE of the upward roof area flat), the size (MIN_SIDE_M), the
//   structure model's raster (as after the pick) and the shape (a rectangle; L shapes behind L_SHAPES_ALLOWED).
// The switch: the server's `STC_STUDIO_PRECHECK` (default on; "0" or "off" switches it off), answered by `info` as
// `precheck`; off, the studio behaves as version 53.
import type { P2 } from "./plan";

/** The switch, as `info` answered it (on until it answers). */
export const precheck = { on: true };
/** `info`'s answer read: off only when the server says false. */
export const precheckOf = (info: { precheck?: unknown } | null | undefined): boolean => info?.precheck !== false;

/** A face is flat when its normal is at most this many degrees from straight up. */
export const FLAT_MAX_DEG = 5;
/** Flat faces whose heights lie this close are one level of the roof. */
export const LEVEL_TOL_M = 1.0;
/** The roof is the levels from the highest down that hold together at least this share of a building's flat roof area. */
export const LEVEL_MIN_SHARE = 0.5;
/** The outline on the 0.625 m grid must be at least this wide each way for a building to be picked. */
export const MIN_SIDE_M = 6.25;
/** The structure model's raster (stc/structure/vendor/stbridge/encode.py: 32 x 96 nodes, the long side along the 96). */
export const RASTER = { rows: 32, cols: 96, step: 0.625 } as const;
export const RASTER_MAX = { width: (RASTER.rows - 1) * RASTER.step, length: (RASTER.cols - 1) * RASTER.step };
const LIMIT = `${RASTER_MAX.width} x ${RASTER_MAX.length} m`;

/** One triangle of a picked building's surface: its corners on the plan (or the site), its normal's up part (unit
 *  normal), its mean height and the building it belongs to. */
export type RoofFace = { t: [P2, P2, P2]; ny: number; y: number; part: string };

const area = (t: readonly P2[]) => Math.abs((t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])) / 2;

/** Version 53's roof (the switch off): every face turned up (pitched ones too), the faces turned down if there are none. */
export function roofTrianglesAll(faces: readonly RoofFace[]): [P2, P2, P2][] {
  const up = faces.filter((f) => f.ny > 0.25).map((f) => f.t);
  return up.length ? up : faces.filter((f) => f.ny < -0.5).map((f) => f.t);
}

export type FlatRoof = { tris: [P2, P2, P2][]; /** the top of the highest level taken, metres; null without one */ height: number | null };

/** The flat roof of the picked buildings: per building its levels of flat faces from the highest down, as many as hold
 *  together at least LEVEL_MIN_SHARE of its flat roof area. Empty when no building has a flat face. */
export function flatRoof(faces: readonly RoofFace[]): FlatRoof {
  const cos = Math.cos((FLAT_MAX_DEG * Math.PI) / 180);
  const parts = new Map<string, RoofFace[]>();
  for (const f of faces) if (f.ny >= cos && area(f.t) > 1e-6) (parts.get(f.part) ?? parts.set(f.part, []).get(f.part)!).push(f);
  const tris: [P2, P2, P2][] = [];
  let height: number | null = null;
  for (const flat of parts.values()) {
    const total = flat.reduce((s, f) => s + area(f.t), 0);
    const sorted = [...flat].sort((a, b) => b.y - a.y);
    const levels: { top: number; faces: RoofFace[]; area: number }[] = [];
    for (const f of sorted) {
      const lv = levels[levels.length - 1];
      if (lv && lv.top - f.y <= LEVEL_TOL_M) { lv.faces.push(f); lv.area += area(f.t); }
      else levels.push({ top: f.y, faces: [f], area: area(f.t) });
    }
    let sum = 0;
    for (const lv of levels) {
      tris.push(...lv.faces.map((f) => f.t));
      sum += lv.area;
      if (sum >= LEVEL_MIN_SHARE * total - 1e-9) break;
    }
    height = Math.max(height ?? -Infinity, levels[0].top);
  }
  return { tris, height: height === null ? null : Math.round(height * 100) / 100 };
}

/** Why a selection cannot be picked, or null: no flat roof, or a flat roof whose outline on the grid (`proposal`, the
 *  roof set back to the first full grid line, `plan.ts` setbackProposal) is missing or narrower than MIN_SIDE_M. */
export function pickRefusal(flatTris: number, proposal: readonly P2[] | null): string | null {
  if (!flatTris) return "No flat roof: only a building with a flat roof can be built on";
  if (!proposal) return `Its flat roof is too small: no outline on the 0.625 m grid fits on it`;
  const xs = proposal.map((p) => p[0]), ys = proposal.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  if (Math.min(w, h) < MIN_SIDE_M - 1e-6) return `Its flat roof is too small: the outline would be ${w.toFixed(2)} x ${h.toFixed(2)} m, at least ${MIN_SIDE_M} m each way is needed`;
  return null;
}

// ── the building checks at selection (2026-12-14): all of them measured, not only the first that fails ──────────────

/** A selection passes the roof check when at least this share of its upward roof area is flat (within FLAT_MAX_DEG). */
export const FLAT_MIN_SHARE = 0.9;

/** The share of a selection's upward roof area (faces with ny > 0.25, area on the plan) that lies within FLAT_MAX_DEG
 *  of level, over all its buildings together; 0 without an upward face. */
export function flatShare(faces: readonly RoofFace[]): number {
  const cos = Math.cos((FLAT_MAX_DEG * Math.PI) / 180);
  let up = 0, flat = 0;
  for (const f of faces) {
    if (!(f.ny > 0.25)) continue;
    const a = area(f.t);
    up += a;
    if (f.ny >= cos) flat += a;
  }
  return up > 1e-9 ? flat / up : 0;
}

/** The shape rule: the engine takes rectangles; L shapes come with its next version. Switch this to true to let an L
 *  (an outline of 6 corners) pass the shape check. */
export const L_SHAPES_ALLOWED = false;

export type PickCheckKey = "roof" | "size" | "structure" | "shape";
/** One check of a selection: passed (true), failed (false) or not measured (null: nothing to measure, as an outline
 *  when the roof has no flat part), and its words. */
export type PickCheck = { key: PickCheckKey; ok: boolean | null; words: string };

/** The share in whole percent; a failing share is never rounded up to the limit (89.6 % reads 89.6 %, not 90 %). */
function percent(share: number, ok: boolean): string {
  const p = Math.round(share * 100);
  return ok || p < FLAT_MIN_SHARE * 100 ? `${p} %` : `${(Math.floor(share * 1000) / 10).toFixed(1)} %`;
}

/** The shape check of an outline with this many corners (`allowL` is L_SHAPES_ALLOWED). */
export function shapeCheck(corners: number, allowL = L_SHAPES_ALLOWED): PickCheck {
  if (corners === 4) return { key: "shape", ok: true, words: "Rectangle" };
  if (corners === 6) return allowL ? { key: "shape", ok: true, words: "L shape" } : { key: "shape", ok: false, words: "L shape: L shapes come with the next engine version" };
  return { key: "shape", ok: false, words: `${corners} corners: only rectangles${allowL ? " and L shapes" : ""} can be built on so far` };
}

/** Every check of a selection, in this order: roof (the flat share of its roof, FLAT_MIN_SHARE), size (an outline on
 *  the grid at least MIN_SIDE_M each way), structure (the outline fits the structure model's raster, as `rasterFit`)
 *  and shape (a rectangle). `share` is `flatShare` of its faces; `proposal` the outline on the grid (`plan.ts`
 *  setbackProposal of the flat roof, in the grid's frame), null when none fits. */
export function pickChecks(share: number, proposal: readonly P2[] | null, allowL = L_SHAPES_ALLOWED): PickCheck[] {
  const roofOk = share >= FLAT_MIN_SHARE - 1e-9;
  const roof: PickCheck = share > 0
    ? { key: "roof", ok: roofOk, words: roofOk ? `Roof ${percent(share, true)} flat` : `Roof ${percent(share, false)} flat: at least ${FLAT_MIN_SHARE * 100} % must be flat` }
    : { key: "roof", ok: false, words: "No flat roof: only a building with a flat roof can be built on" };
  if (!(share > 0)) {
    const no = "not measured: no flat roof";
    return [roof, { key: "size", ok: null, words: no }, { key: "structure", ok: null, words: no }, { key: "shape", ok: null, words: no }];
  }
  if (!proposal || !proposal.length) {
    const no = "not measured: no outline";
    return [roof, { key: "size", ok: false, words: pickRefusal(1, null)! }, { key: "structure", ok: null, words: no }, { key: "shape", ok: null, words: no }];
  }
  const small = pickRefusal(1, proposal);
  const r = rasterFit(proposal.map(([x, y]) => ({ x, y })))!;
  const size: PickCheck = small ? { key: "size", ok: false, words: small } : { key: "size", ok: true, words: `Outline ${r.w.toFixed(2)} x ${r.h.toFixed(2)} m on the grid` };
  const structure: PickCheck = r.fits
    ? { key: "structure", ok: true, words: "Fits the structure model" }
    : { key: "structure", ok: false, words: `Too large for the structure model: ${r.w.toFixed(2)} x ${r.h.toFixed(2)} m, at most ${LIMIT}` };
  return [roof, size, structure, shapeCheck(proposal.length, allowL)];
}

/** What the selection card shows (variant A, the project lead's pick of 2026-12-14): a row per check measured (ok
 *  null is left out), and whether the selection cannot be built on (any check failed: the card says so above the rows
 *  and has no "Use this building"). */
export const CANNOT_BUILD = "Cannot be built on here";
export function checkRows(checks: readonly PickCheck[]): { refused: boolean; rows: (PickCheck & { ok: boolean })[] } {
  const rows = checks.filter((c): c is PickCheck & { ok: boolean } => c.ok !== null);
  return { refused: rows.some((c) => !c.ok), rows };
}

/** The words of the failed checks, one per line, or null when none failed. */
export function refusalOf(checks: readonly PickCheck[]): string | null {
  const failed = checks.filter((c) => c.ok === false).map((c) => c.words);
  return failed.length ? failed.join("\n") : null;
}

/** The outline's size along the plan's axes, and whether it fits the structure model's raster as the structure code
 *  fits it (nodes = cells + 1, the long side along the 96 columns). Null without points. */
export function rasterFit(points: readonly { x: number; y: number }[]): { w: number; h: number; fits: boolean } | null {
  if (!points.length) return null;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const a = Math.round(w / RASTER.step), b = Math.round(h / RASTER.step);
  const fits = Math.min(a, b) + 1 <= RASTER.rows && Math.max(a, b) + 1 <= RASTER.cols;
  return { w, h, fits };
}

/** The Outline section's words for an outline the structure model cannot take, or null when it fits (or the switch
 *  is off). */
export function tooLargeWords(points: readonly { x: number; y: number }[], on = precheck.on): string | null {
  if (!on) return null;
  const r = rasterFit(points);
  if (!r || r.fits) return null;
  return `${r.w.toFixed(2)} x ${r.h.toFixed(2)} m: larger than the structure model takes (at most ${LIMIT})`;
}

/** What a run needs instead (the Run button's words). */
export const TOO_LARGE_NEEDS = `needs a smaller outline: the structure model takes at most ${LIMIT}`;
