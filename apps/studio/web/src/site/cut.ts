// The cutting plane of the site step (the project lead, 2026-12-15; boards "Pick, cut, draw" and "The cutting plane in
// 3D"): the architect sets the height the extension stands on by dragging a horizontal plane on the picked building; the
// existing building is cut there. No three.js and no React here (tests/cut.test.ts).
// - The section: the region of the plan where the roof surface lies at or above the base. Every upward roof triangle is
//   clipped to height >= base (its corners' heights interpolated along its edges); the parts kept, projected to the
//   plan, are the section's triangles. A flat face counts at the top of its level (site/precheck.ts `flatLevels`), so a
//   flat roof whose base sits at its top keeps exactly the triangles `flatRoof` takes: the outline proposed on it is
//   the same as before the plane (the proof in tests/cut.test.ts, and over 181 buildings of Berlin in the report).
// - The plane's start: the flat roof as `flatRoof` takes it (the lowest of its levels taken, so a lift's housing is cut
//   away and a set-back storey covering half the roof is the base); without a flat face, the eaves; several buildings
//   share one plane, at the lowest of their starts.
// - The snaps: the eaves (the lowest corner of the pitched upward roof faces), the top of each flat level, the highest
//   point. The limits: from 3 m above the building's foot up to its highest point.
import type { P2 } from "./plan";
import { FLAT_COS, flatLevels } from "./precheck";
import type { RoofFace } from "./precheck";

/** The lowest base: this far above the building's foot (one storey). */
export const CUT_ABOVE_FOOT = 3;
/** A drag snaps to a known height this near (metres); Alt held moves freely. */
export const SNAP_M = 0.4;
/** The arrow keys move the plane this far. */
export const STEP_M = 0.1;
/** A roof corner this close below the base still counts as on it (the base is kept to the millimetre). */
export const SECTION_TOL = 0.005;
/** Two snaps this close are one (the flat top that is also the highest point is the flat top). */
const SNAP_MERGE = 0.05;
/** A base this close to a snap is at it. */
const AT = 0.005;

export type SnapKind = "flat" | "eaves" | "top";
export type Snap = { y: number; kind: SnapKind };
/** What the plane knows of a selection: where it starts, the highest point, its limits and its snaps (within the
 *  limits, lowest first), all in metres above the scene's ground. */
export type CutFacts = { start: number; top: number; min: number; max: number; snaps: Snap[] };
/** What a picked building keeps of its cut (SiteRef `cut`): the base, the highest point, and the snap the base was set
 *  on (for the Building tab's words). */
export type SiteCut = { base: number; top: number; at?: SnapKind };

const mm = (v: number) => Math.round(v * 1000) / 1000;
const heights = (f: RoofFace): [number, number, number] => f.h ?? [f.y, f.y, f.y];
const PRIORITY: Record<SnapKind, number> = { flat: 0, eaves: 1, top: 2 };

/** The plane's facts for a selection's faces (site/SiteScene.tsx roofFaces: roofs turned up and down, no walls) and
 *  the lowest foot of its buildings; null without an upward roof face. */
export function cutFacts(faces: readonly RoofFace[], foot: number): CutFacts | null {
  const up = faces.filter((f) => f.ny > 0.25);
  if (!up.length) return null;
  const levels = flatLevels(up);
  const all: Snap[] = [];
  const starts: number[] = [];
  let top = -Infinity;
  for (const part of new Set(up.map((f) => f.part))) {
    let eaves = Infinity, high = -Infinity;
    for (const f of up) {
      if (f.part !== part) continue;
      for (const h of heights(f)) {
        high = Math.max(high, h);
        if (f.ny < FLAT_COS) eaves = Math.min(eaves, h);
      }
    }
    top = Math.max(top, high);
    const fl = levels.get(part);
    if (Number.isFinite(eaves)) all.push({ y: mm(eaves), kind: "eaves" });
    if (fl) for (const lv of fl.levels) all.push({ y: mm(lv.top), kind: "flat" });
    starts.push(fl ? fl.levels[fl.taken - 1].top : Number.isFinite(eaves) ? eaves : high);
  }
  top = mm(top);
  all.push({ y: top, kind: "top" });
  const max = top, min = Math.min(mm(foot + CUT_ABOVE_FOOT), max);
  const snaps: Snap[] = [];
  for (const s of all.filter((x) => x.y >= min - AT && x.y <= max + AT).sort((a, b) => a.y - b.y || PRIORITY[a.kind] - PRIORITY[b.kind])) {
    const last = snaps[snaps.length - 1];
    if (last && s.y - last.y < SNAP_MERGE) { if (PRIORITY[s.kind] < PRIORITY[last.kind]) snaps[snaps.length - 1] = { y: last.y, kind: s.kind }; continue; }
    snaps.push(s);
  }
  const start = clampBase(mm(Math.min(...starts)), { min, max });
  return { start, top, min, max, snaps };
}

/** A height kept within the limits. */
export const clampBase = (y: number, f: Pick<CutFacts, "min" | "max">): number => Math.min(f.max, Math.max(f.min, y));

/** The snap a base sits at, or null. */
export function snapAt(base: number, f: Pick<CutFacts, "snaps">): Snap | null {
  return f.snaps.find((s) => Math.abs(s.y - base) <= AT) ?? null;
}

/** Where a drag to height `y` puts the plane: within the limits; on the nearest snap within SNAP_M, else to the 0.1 m;
 *  `free` (Alt held): to the centimetre, no snap. */
export function dragBase(y: number, f: CutFacts, free = false): number {
  const c = clampBase(y, f);
  if (free) return clampBase(Math.round(c * 100) / 100, f);
  let best: Snap | null = null;
  for (const s of f.snaps) if (Math.abs(s.y - c) <= SNAP_M && (!best || Math.abs(s.y - c) < Math.abs(best.y - c))) best = s;
  return best ? best.y : clampBase(Math.round(c * 10) / 10, f);
}

/** The arrow keys: `dir` 1 up, -1 down; STEP_M, or with `jump` (Shift) to the next snap that way (the limit when there is
 *  none). */
export function stepBase(base: number, dir: 1 | -1, f: CutFacts, jump = false): number {
  if (!jump) return clampBase(mm(base + dir * STEP_M), f);
  const next = dir > 0 ? f.snaps.find((s) => s.y > base + AT) : [...f.snaps].reverse().find((s) => s.y < base - AT);
  return next ? next.y : dir > 0 ? f.max : f.min;
}

/** The section at `base`: the parts of the upward roof faces at or above it, as triangles on the plan (the faces'
 *  corners as given). A face wholly kept is its own triangle, untouched; a face crossed by the base is clipped along its
 *  edges at the base (a corner up to 5 mm below it still counts as on it); flat faces count at the top of their level. */
export function sectionTris(faces: readonly RoofFace[], base: number): [P2, P2, P2][] {
  const c = base - SECTION_TOL;
  const atLevel = new Map<RoofFace, number>();
  for (const { levels } of flatLevels(faces).values()) for (const lv of levels) for (const f of lv.faces) atLevel.set(f, lv.top);
  const out: [P2, P2, P2][] = [];
  for (const f of faces) {
    if (!(f.ny > 0.25)) continue;
    const l = atLevel.get(f);
    const h = l !== undefined ? [l, l, l] : heights(f);
    const inside = h.map((v) => v >= c);
    if (inside.every(Boolean)) { out.push(f.t); continue; }
    if (!inside.some(Boolean)) continue;
    const poly: P2[] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, a = f.t[i], b = f.t[j];
      if (inside[i]) poly.push(a);
      if (inside[i] !== inside[j]) {
        const k = Math.min(1, Math.max(0, (base - h[i]) / (h[j] - h[i])));   // a corner within the tolerance is kept, the edge cut at the base itself
        poly.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
      }
    }
    for (let i = 1; i + 1 < poly.length; i++) out.push([poly[0], poly[i], poly[i + 1]]);
  }
  return out;
}

/** A height in metres; the number and its unit kept on one line (a no-break space). */
const m1 = (v: number) => `${v.toFixed(1)}\u00a0m`;

/** The card's "base" row: "19.2 m, the flat top", "17.6 m · 1.6 m of roof removed", "16.0 m, the eaves · 3.2 m of
 *  roof removed", "21.4 m, the highest point". */
export function baseWords(base: number, f: CutFacts): string {
  const at = snapAt(base, f)?.kind ?? null;
  if (at === "flat") return `${m1(base)}, the flat top`;
  if (at === "top") return `${m1(base)}, the highest point`;
  const removed = f.top - base;
  const rm = removed >= 0.05 ? `${m1(removed)} of roof removed` : "";
  if (at === "eaves") return `${m1(base)}, the eaves${rm ? ` · ${rm}` : ""}`;
  return rm ? `${m1(base)} · ${rm}` : m1(base);
}

/** The card's "outline" row: the size of the outline the studio would propose at the base (plan.ts setbackProposal on
 *  the section), along the plan's x first; or that none fits. */
export function outlineWords(proposal: readonly P2[] | null): string {
  if (!proposal || proposal.length < 3) return "no outline fits at this base";
  const xs = proposal.map((p) => p[0]), ys = proposal.map((p) => p[1]);
  return `up to ${(Math.max(...xs) - Math.min(...xs)).toFixed(2)} x ${(Math.max(...ys) - Math.min(...ys)).toFixed(2)} m`;
}

/** The cut a pick keeps: the base (to the millimetre), the highest point and the snap the base sits at. */
export function cutOf(base: number, f: CutFacts): SiteCut {
  const at = snapAt(base, f)?.kind;
  return { base: mm(base), top: f.top, ...(at ? { at } : {}) };
}

/** The Building tab's Base row for a site: "19.2 m, flat roof", "16.0 m, pitched roof removed", "17.6 m, 1.6 m of roof
 *  removed"; a site picked before the plane (no cut) was a flat roof. */
export function siteBaseWords(site: { roofHeight: number; cut?: SiteCut }): string {
  const c = site.cut;
  if (!c) return `${m1(site.roofHeight)}, flat roof`;
  const removed = c.top - c.base;
  if (c.at === "flat" || removed < 0.05) return `${m1(c.base)}, flat roof`;
  if (c.at === "eaves") return `${m1(c.base)}, pitched roof removed`;
  return `${m1(c.base)}, ${m1(removed)} of roof removed`;
}

/** A cut as a project file holds it, checked: null when it is not whole (the site then loads as one without a cut). */
export function checkCut(raw: unknown): SiteCut | null {
  const c = raw as Partial<SiteCut> | null | undefined;
  if (!c || typeof c !== "object") return null;
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (!num(c.base) || !num(c.top) || c.base > c.top + 1e-6) return null;
  const at = c.at === "flat" || c.at === "eaves" || c.at === "top" ? c.at : undefined;
  return { base: c.base, top: c.top, ...(at ? { at } : {}) };
}
