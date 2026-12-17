// The structure service's own question (server/check.py, format structure-check@1): a building as drawn, its loads and
// deflection for every 0.625 m spot, and, when asked, the walls the gradient suggests, each checked exactly.
import type { Pt } from "@spatialtimber/ui";

export type Wall = { storey: number; a: Pt; b: Pt };
export type CheckBuilding = { outline: Pt[]; floors: number; supports: Pt[]; cores: Pt[][]; facade?: boolean };
export type Measures = { max_util: number; p99_util: number; mean_util: number; overloaded_px: number; max_disp_mm: number; wall_m: number; smooth: number; over_m: number; feasible?: boolean };
export type Cell = { x: number; y: number; u: number; d: number };
export type OutWall = { a: Pt; b: Pt; u: number; role: "facade" | "core" | "interior" };
export type Storey = { storey: number; slab: Cell[]; walls: OutWall[] };
export type Piece = { storeys: number[]; a: Pt; b: Pt; m: number; est: number; exact: number; measures: Pick<Measures, "max_util" | "p99_util" | "overloaded_px" | "over_m" | "max_disp_mm" | "wall_m"> };
/** a rated wall side: storey, ax, ay, bx, by, the gradient's value, present (1) or not (0) */
export type FieldRow = [number, number, number, number, number, number, number];
export type Suggest = { add: Piece[]; remove: Piece[]; candidates: { add: number; remove: number }; field: FieldRow[]; seconds: { gradient: number; add: number; remove: number } };
export type CheckResult = {
  format: string; floors: number; supports: Pt[]; measures: Measures; storeys: Storey[]; warnings: string[];
  suggest?: Suggest; seconds: { encode: number; predict: number; all: number };
};

/** an answer that is not a result: the service's error code ("network" when it did not answer at all) and its English message */
export class ApiError extends Error { constructor(public code: string, message: string) { super(message); } }

/** POST /api/structure/check. `signal` stops a question a newer one replaced. */
export async function check(building: CheckBuilding, walls: Wall[], suggest?: { add: number; remove: number }, signal?: AbortSignal): Promise<CheckResult> {
  const r = await fetch("/api/structure/check", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ client: "structure-page", building, walls, ...(suggest ? { suggest } : {}) }),
  });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(body?.error?.code ?? "network", body?.error?.message ?? body?.message ?? `the service answered ${r.status}`);
  return body as CheckResult;
}
