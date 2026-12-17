// Walls of the plan as @spatialtimber/ui draws them (planWalls, wallRuns), with the archive's kinds and the kinds set by
// hand. The plan is in metres with y up; the drawing frame of ui is y down, so everything drawn goes through `D`.
import { WALL_M, isExteriorAt, kindFromRuns, outwardNormal, wallBand, wallRuns, wallThickness } from "@spatialtimber/ui";
import type { KindOf, KindRun, WallKind, WallRun, WallSide } from "@spatialtimber/ui";
import type { Pt } from "./engine/types";
import type { Plan, WallSet } from "./model";
import { tx } from "./texts";

/** Plan (y up) to drawing (y down) and back; the same flip both ways. */
export const D = (p: Pt): Pt => [p[0], -p[1]];
export const drawRooms = (plan: Plan): Pt[][] => plan.rooms.map((r) => r.polygon.map(D));
const flipRun = (r: KindRun): KindRun => ({ ...r, a: D(r.a), b: D(r.b) });

const KINDS: Record<string, WallKind> = { facade: "facade", party: "party", core: "core", corridor: "corridor", inner: "inner" };

/** The kind at a point of a room's face: a hand edit on that stretch of wall first (nearest within 2 cm of the grid
 *  line), then the archive's run, else null (the probe of ui then decides: facade or inner). Points in the drawing frame. */
export function kindOfPlan(plan: Plan): KindOf {
  const edits = plan.wallEdits.map(flipRun);
  const archive = kindFromRuns(plan.walls.map(flipRun), plan.panel / 2);
  const half = plan.panel / 2;
  return (ri, ei, p, n) => {
    if (edits.length) {
      const q: Pt = [p[0] + n[0] * half, p[1] + n[1] * half];
      let best: WallKind | null = null, bestD = 0.02;
      for (const r of edits) {
        const d = [r.b[0] - r.a[0], r.b[1] - r.a[1]], l2 = d[0] * d[0] + d[1] * d[1] || 1;
        const t = Math.max(0, Math.min(1, ((q[0] - r.a[0]) * d[0] + (q[1] - r.a[1]) * d[1]) / l2));
        const dist = Math.hypot(q[0] - (r.a[0] + d[0] * t), q[1] - (r.a[1] + d[1] * t));
        if (dist <= bestD && KINDS[r.kind]) { best = KINDS[r.kind]; bestD = dist; }
      }
      if (best) return best;
    }
    return archive(ri, ei, p, n);
  };
}

/** The kind of the wall at edge `ei` of room `ri` near point `p` (drawing frame), with the probe as ui's fallback. */
export function kindAt(rooms: Pt[][], kindOf: KindOf, ri: number, ei: number, p: Pt): WallKind {
  const n = outwardNormal(rooms[ri], ei);
  return kindOf(ri, ei, p, n) ?? (isExteriorAt(rooms, ri, p, n) ? "facade" : "inner");
}

/** The ui options for a wall setting. */
export function wallOpts(w: WallSet, kindOf: KindOf) {
  return { facade: w.facade, boundary: w.boundary, inner: w.inner, facadeSide: w.side, boundarySide: w.side, innerSide: w.side, kindOf };
}
/** The band (offsets along the outward normal from the room's face) of a wall of this kind. */
export const bandOf = (w: WallSet, kind: WallKind, side: WallSide = w.side): [number, number] => wallBand(wallThickness(kind, w), side);

/** The runs of the plan (drawing frame), as ui splits them. */
export const runsOf = (rooms: Pt[][], kindOf: KindOf): WallRun[] => wallRuns(rooms, WALL_M.probe, WALL_M.step, kindOf);

/** The run of room `room` nearest to `at` (a point on its face, drawing frame): how a selected wall is found again
 *  after its kind or the rooms changed (run ids are numbered per room and shift when kinds split a boundary). */
export function runNear(runs: WallRun[], room: number, at: Pt, within = 0.3): WallRun | null {
  let best: WallRun | null = null, bestD = within;
  for (const r of runs) {
    if (r.room !== room) continue;
    const segs = r.closed ? r.points.length : r.points.length - 1;
    for (let k = 0; k < segs; k++) {
      const a = r.points[k], b = r.points[(k + 1) % r.points.length], d = [b[0] - a[0], b[1] - a[1]], l2 = d[0] * d[0] + d[1] * d[1] || 1;
      const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * d[0] + (at[1] - a[1]) * d[1]) / l2));
      const dist = Math.hypot(at[0] - a[0] - d[0] * t, at[1] - a[1] - d[1] * t);
      if (dist < bestD) { best = r; bestD = dist; }
    }
  }
  return best;
}

/** A point in the middle of a run, on the room's face (drawing frame). */
export function runMiddle(r: WallRun): Pt {
  const segs = r.closed ? r.points.length : r.points.length - 1;
  let total = 0;
  const ls: number[] = [];
  for (let k = 0; k < segs; k++) { const a = r.points[k], b = r.points[(k + 1) % r.points.length]; ls.push(Math.hypot(b[0] - a[0], b[1] - a[1])); total += ls[k]; }
  let s = total / 2;
  for (let k = 0; k < segs; k++) {
    if (s <= ls[k]) { const a = r.points[k], b = r.points[(k + 1) % r.points.length], t = ls[k] ? s / ls[k] : 0; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    s -= ls[k];
  }
  return r.points[0];
}

/** The plan with a run given a new kind: the run's stretch, moved half a panel out onto the grid line and back to the
 *  plan frame, goes into wallEdits (replacing earlier edits on the same stretch). On the grid line it holds for the
 *  rooms on both sides of the wall. */
export function setRunKind(plan: Plan, run: WallRun, kind: WallKind): Plan {
  const half = plan.panel / 2, segs = run.closed ? run.points.length : run.points.length - 1;
  const add: KindRun[] = [];
  for (let k = 0; k < segs; k++) {
    const a = run.points[k], b = run.points[(k + 1) % run.points.length], n = run.normals[k] ?? run.normals[run.normals.length - 1];
    add.push({ kind, a: D([a[0] + n[0] * half, a[1] + n[1] * half]), b: D([b[0] + n[0] * half, b[1] + n[1] * half]) });
  }
  const on = (e: KindRun) => add.some((r) => { const mx = (e.a[0] + e.b[0]) / 2, my = (e.a[1] + e.b[1]) / 2, d = [r.b[0] - r.a[0], r.b[1] - r.a[1]], l2 = d[0] * d[0] + d[1] * d[1] || 1, t = Math.max(0, Math.min(1, ((mx - r.a[0]) * d[0] + (my - r.a[1]) * d[1]) / l2)); return Math.hypot(mx - r.a[0] - d[0] * t, my - r.a[1] - d[1] * t) < 0.03; });
  return { ...plan, wallEdits: [...add, ...plan.wallEdits.filter((e) => !on(e))] };
}

/** Public names of the kinds. Three for the visitor: party, corridor and core walls draw and behave
 *  alike here (25 cm, no windows, a door in one is the entrance), so they show as one boundary wall; a plan keeps its kinds. */
/** A wall kind's name in the language now. */
export const kindName = (k: WallKind) => { const t = tx(); return k === "facade" ? t.kFacade : k === "inner" ? t.kInner : t.kBoundary; };
export const KIND_GROUP = (k: WallKind): "facade" | "boundary" | "inner" => (k === "facade" ? "facade" : k === "inner" ? "inner" : "boundary");

/** The plan with the stretch of centre line A to B (plan frame) given a kind: it goes into wallEdits, on the centre line,
 *  replacing earlier edits along the same stretch. */
export function setSegKind(plan: Plan, A: Pt, B: Pt, kind: WallKind): Plan {
  const r: KindRun = { kind, a: A, b: B };
  const d = [B[0] - A[0], B[1] - A[1]], l2 = d[0] * d[0] + d[1] * d[1] || 1;
  const on = (e: KindRun) => { const mx = (e.a[0] + e.b[0]) / 2, my = (e.a[1] + e.b[1]) / 2, t = ((mx - A[0]) * d[0] + (my - A[1]) * d[1]) / l2; return t > 0 && t < 1 && Math.hypot(mx - A[0] - d[0] * t, my - A[1] - d[1] * t) < 0.03; };
  return { ...plan, wallEdits: [...plan.wallEdits.filter((e) => !on(e)), r] };   // last wins where edits overlap (kindOfPlan)
}
