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
