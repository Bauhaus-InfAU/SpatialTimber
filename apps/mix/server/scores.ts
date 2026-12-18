// The Mix's scores for its options (furnishable, shape, structure) from its own server (POST /api/scores: worker.py, stc
// and the shared structure service; no other app). The doc is the engine's options document in the optionsDocOf form
// (format "apartment-mix-layouts" v1, plans left out), as stc.floorplan.option_scores and the structure service read it.
import { exportCore } from "../../../engines/apartment-mix/apartment-mix-app/src/exportLayouts";
import type { ExportDoc, ExportedUnit } from "../../../engines/apartment-mix/apartment-mix-app/src/exportLayouts";
import type { BuildingInputs } from "./engine";

type P2 = { x: number; y: number };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const pt = (p: P2): P2 => ({ x: r3(p.x), y: r3(p.y) });

/** One option as the Mix holds it: the floors of one ranked building of the engine and its column coverage. */
export type MixOption = { combo: number; rank: number; score: number; floors: any[]; supports?: { served?: string[]; unserved?: string[]; awkward?: string[] } };

function unitOf(u: any): ExportedUnit {
  return {
    id: u.id, typeId: u.typeId, typeName: u.typeName, area: r3(u.area), geometricArea: r3(u.geometricArea ?? u.area),
    rings: u.rings.map((r: P2[]) => r.map(pt)),
    entrance: u.entrance ? { a: pt(u.entrance.a), b: pt(u.entrance.b), inward: u.entrance.inward } : null,
    violations: u.violations ?? [], plannedAs: u.retypedFrom ?? null,
  };
}

/** The options document stc and the structure service score (option `index` i = `opts[i]`). */
export function optionsDoc(b: BuildingInputs, opts: MixOption[]): ExportDoc {
  const contours = b.shapes.filter((s) => s.kind === "contour");
  const cores = b.shapes.filter((s) => s.kind === "core");
  return {
    format: "apartment-mix-layouts", version: 1, exportedAt: new Date().toISOString(), units: "m", gridStep: 0.625,
    building: {
      floors: b.program.floors,
      contours: contours.map((c) => ({ id: c.id, name: c.name, points: c.points.map(pt) })),
      cores: cores.map((c) => exportCore(c, contours, b.program)),
      supportPoints: b.supportPoints.map((p) => ({ id: p.id, x: r3(p.x), y: r3(p.y) })),
    },
    types: b.types.map((t) => ({ id: t.id, name: t.name, color: t.color, targetArea: t.targetArea, minArea: t.minArea, maxArea: t.maxArea })),
    plans: [],
    options: opts.map((o, i) => ({
      index: i, combo: o.combo, rank: o.rank, plans: [], score: r3(o.score),
      floors: o.floors.map((fl: any) => ({ floor: fl.floor, units: fl.units.map(unitOf), corridors: (fl.corridors ?? []).map((r: P2[]) => r.map(pt)) })),
      supports: { served: o.supports?.served ?? [], unserved: o.supports?.unserved ?? [], awkward: o.supports?.awkward ?? [], moved: 0, swapped: 0 },
    })),
    current: null,
  } as unknown as ExportDoc;
}

/** The scores answer (stc.floorplan.option_scores' format, structure merged in by the worker), the parts the Mix reads. */
export type StudioScore = {
  index: number; apartments: number;
  furnishable: { available: true; apartments: number; yes: number; maybe: number; none: number; share: number; not_yes?: { storey: number; unit: string; type: string; verdict: string }[]; stretched?: Stretched } | { available: false; why: string; why_code?: string | null; why_params?: Record<string, string> };
  shape: { value: number | null; weakest?: { storey: number; unit: string; type: string; value: number } | null; by_unit?: { storey: number; unit: string; type: string; value: number }[] };
  structure: { state: "done" | "pending" | "not available" | "not asked" | "failed"; value: number | null; why?: string; why_code?: string | null; why_params?: Record<string, string> };
  /** Every apartment's verdict once stretched interiors are counted (stc 41770b1): `archive` an interior of the archive
   *  fits, `maybe`, `stretched` one of another size can be stretched to it, `pending` not yet known, `none`. */
  apartment_verdicts?: { storey: number; unit: string; type: string; verdict: "archive" | "maybe" | "stretched" | "pending" | "none" }[];
  total: number | null; rank: number;
};
/** The stretched count of an option: `rescued` apartments the archive has nothing for but a stretched interior serves
 *  (each counts half in `share`), `none` those with nothing after stretching; not ready: ranked on the archive alone. */
export type Stretched = { ready: boolean; why?: string; rescued?: number; share_archive?: number; asked?: number; certain?: number; pending?: number; none?: number };
type Furn = Extract<StudioScore["furnishable"], { available: true }>;
/** The three counts the page shows, agreeing with `share`: with the stretched count the rescued apartments are in
 *  `maybe` and `none` is what stays without an interior. */
export function furnCounts(f: Furn): { yes: number; maybe: number; none: number; rescued: number } {
  const st = f.stretched;
  if (!st?.ready) return { yes: f.yes, maybe: f.maybe, none: f.none, rescued: 0 };
  const rescued = st.rescued ?? 0;
  return { yes: f.yes, maybe: f.maybe + rescued, none: st.none ?? Math.max(0, f.none - rescued), rescued };
}
/** One apartment's verdict as the page paints it: yes, maybe (stretched and pending with it) or none. */
export function verdictsOf(sc: Pick<StudioScore, "furnishable" | "apartment_verdicts">): (storey: number, unit: string) => "yes" | "maybe" | "none" {
  const f = sc.furnishable;
  if (f.available && f.stretched?.ready && sc.apartment_verdicts) {
    const m = new Map(sc.apartment_verdicts.map((x) => [`${x.storey}:${x.unit}`, x.verdict]));
    return (s, u) => { const v = m.get(`${s}:${u}`) ?? "archive"; return v === "archive" ? "yes" : v === "none" ? "none" : "maybe"; };
  }
  const m = new Map(((f.available && f.not_yes) || []).map((x) => [`${x.storey}:${x.unit}`, x.verdict]));
  return (s, u) => { const v = m.get(`${s}:${u}`) ?? "yes"; return v === "yes" || v === "maybe" ? v : "none"; };
}
export type StudioScores = { format: string; key: string; options: StudioScore[]; order: number[]; weights: Record<string, number>; structure_pending: number; texts?: { de?: Record<string, string> } };
/** `why` is the English sentence; `code` and `params` say it in the page's language (server/text/de.json). */
export type ScoresResult = { ok: true; scores: StudioScores } | { ok: false; why: string; code?: string; params?: Record<string, string> };

async function post(url: string, body: unknown, timeoutMs: number): Promise<Response> {
  return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
}

/** The Mix's scores, independent of the studio: furnishable, shape, structure, total and rank
 *  from the Mix's own scores worker (`${base}/api/scores`): stc.floorplan.option_scores for furnishable and shape, the
 *  shared structure service (8775) for structure, stc's total_of and rank. No other app is asked. Without the worker the
 *  result says why (the page shows not available and ranks by the mix match); a structure the service did not give says
 *  not available on its own. Never throws. */
export async function mixScores(base: string, doc: ExportDoc, onUpdate?: (s: StudioScores) => void): Promise<ScoresResult> {
  try {
    const r = await post(`${base}/api/scores`, { doc }, 120000);
    if (!r.ok) { const m = (await r.json().catch(() => null)) as { why?: string; code?: string; params?: Record<string, string> } | null; return m?.why ? { ok: false, why: m.why, code: m.code, params: m.params } : { ok: false, why: `the scores answered ${r.status}`, code: "scores_status", params: { status: String(r.status) } }; }
    const s = (await r.json()) as StudioScores;
    onUpdate?.(s);
    return { ok: true, scores: s };
  } catch (e) {
    const detail = (e as Error).name === "TimeoutError" ? "timeout" : (e as Error).message;
    return { ok: false, why: `the Mix's server did not answer (${detail})`, code: "no_server", params: { detail } };
  }
}
