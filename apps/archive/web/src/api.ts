// The server's JSON (server/server.py). Plans are in metres with y up (the engine's frame); the drawing flips them.
import { getLang, roomName } from "@spatialtimber/ui";
import type { CodeParam, CodeTable, NameTables, Pt, ServerText } from "@spatialtimber/ui";

export type AptType = "1r" | "2r" | "3r" | "4r" | "5r";
export const TYPES: AptType[] = ["1r", "2r", "3r", "4r", "5r"];

/** One measured interior of the archive, as the plot reads it. */
export interface Row {
  id: string; type: AptType; area: number; rooms: number; furn: number | null;
  hall: number; win: number; fac: number | null; outline: string | null; w: number; h: number; studio: boolean;
  // the new measures (server/measures.py), null while they are being built or where the engine could not measure
  /** the share of the floor that is rooms, not hall (1 minus the hall share) */
  eff: number | null;
  /** the daylit share of the day rooms' floor (living, studio, bedroom, child: within 3.75 m of a window) */
  day: number | null; dark_m2?: number; dark_rooms?: Record<string, number>;
  /** rooms reached through another room (the engine's door tree) */
  walk: number | null; walk_rooms?: string[];
  kitchen: "open" | "separate" | null; kitchen_rooms?: string[];
  /** the share of bathrooms and WCs with an outside wall */
  wet: number | null; wet_n?: number | null; wet_fac?: number | null; wet_rooms?: Record<string, boolean>;
  /** the fewest shafts the interior needs on its own */
  shafts: number | null;
  /** the criteria sets the interior meets and those it was judged under (stc.archive.criteria_sets): a set absent from
   *  `judged` was not judged, which never reads as "not met"; `under` names the set whose zone list its measures were
   *  taken with when the project standard cannot read the plan (null: the standard) */
  meets?: string[]; judged?: string[]; under?: string | null;
  /** set when the interior came into the archive from the Design Studio (its provenance event, server/data.py studio_made) */
  made?: Made;
}

/** One criteria set of the archive (GET /api/interiors meta.sets): its id names it in stc's names table `criteriaset`. */
export interface CriteriaSet { id: string; criteria: number; judged: boolean }

/** How an interior added from the Design Studio was made: by a design agent or drawn by a person, and when it was added. */
export interface Made { designer: "agent" | "human"; model: string | null; time: string | null }

/** What the selected plan draws for each measure (GET /api/measures/<id>), metres, y up. */
export interface MeasureDetail {
  id: string; dark_m: number;
  /** per day room: its cells (x, y on the 0.625 m grid) with the distance to the nearest window it sees (null: none) */
  daylight: { room: string; windows: [Pt, Pt][]; cells: [number, number, number | null][] }[];
  walk: { rooms: string[]; entered_from: Record<string, string>; routes: Record<string, Pt[]>; points: Record<string, Pt>; entrance: Pt | null };
  kitchens: { room: string; kind: string; opens_onto?: string | null; side?: [Pt, Pt][] }[];
  wet: Record<string, boolean>;
  hall_m2: number | null;
  shafts: { count: number; at: Pt[]; beyond: number; fixtures: { kind: string; room: string; at: Pt; shaft: number | null }[] } | null;
}

export interface PlanRoom { id: string; type: string; name: string; polygon: Pt[]; windows: Pt[]; area: number; area_drawn: number | null; score: number | null }
export interface PlanDoor { at: Pt; into: string; from?: string | null; entrance: boolean }
export interface KindRunJ { kind: string; a: Pt; b: Pt }
export interface Plan {
  w: number; h: number; rooms: PlanRoom[]; doors: PlanDoor[]; walls: KindRunJ[]; entrance_wall: KindRunJ[];
  type: string | null; area: number | null; furn: number | null; summary?: Row | null;
}

export interface OutlineReq { points: Pt[]; kinds: string[]; entrance: { seg: number; t0: number; t1: number } | null; type: AptType }
export interface OutlineInfo {
  key: string; area: number; cells: number; notes: string[]; same: number; same_type: number;
  by_type: Record<AptType, number>; placed_job: string | null;
  /** each interior already placed on the outline by the engine (entrance in the zone), null when it could not be */
  items: { id: string; type: AptType; furn: number | null; area: number; placed: { rid: string; plan: Plan } | null }[];
  /** stretched to fit: the archive interiors the engine's fast check finds certain on every plan rule once stretched by
   *  whole bands, or with one room edited at a step or notch (the outline's own type); the other types by whole bands,
   *  or, when the own type has none at all, as the studio's floor count asks (0 none, else at least one, a step or notch
   *  row a maybe); null while the index loads. Those of the outline's type built and placed (at most 24);
   *  furn is the source's stored score as drawn, dx and dy the metres added across and along (net) */
  stretched: number | null; stretched_by_type: Record<AptType, number | null>; stretched_error: string | null;
  stretched_items: StretchItem[];
}
/** One room grown (add) or shrunk (cut) by a block of cells at the outline, after the bands: the engine's second pass for a step or a notch. */
export interface LocalEdit { kind: "add" | "cut"; room: string; m2: number }
export interface StretchItem { id: string; drawing: string; type: AptType; furn: number | null; area: number; dx: number; dy: number; t?: number; local?: LocalEdit; placed: { rid: string; plan: Plan } }
/** One chosen interior fitted to the outline (POST /api/fit): as drawn (same), stretched by whole bands, or not (reason). */
export interface FitResult { ok: boolean; drawing: string; type: AptType; reason?: string; reason_code?: string; reason_params?: Record<string, CodeParam>; fit?: "same" | "stretched"; rid?: string; job?: string; plan?: Plan; dx?: number; dy?: number; t?: number | null; local?: LocalEdit }
export interface Found { id: string; drawing: string; sym: string; furn: number | null; meets: boolean; valid: boolean | null; failed: string[]; stored: number | null; plan: Plan; fit?: "same" | "stretched"; dx?: number; dy?: number; local?: LocalEdit }
export interface SearchView { id: string; state: "queued" | "running" | "done" | "failed"; designs: number; seconds: number; progress: number; error: string | null; results: Found[]; stretched_results?: Found[] }

/** A failed request: its English words as ever, and the server's code and params beside them when it sent them. */
export class ApiError extends Error {
  code?: string; params?: Record<string, CodeParam>;
  constructor(text: string, code?: string, params?: Record<string, CodeParam>) { super(text); this.code = code; this.params = params; }
}
/** Any error as a server's sentence (ui `serverText` says it in the language shown). */
export const asServerText = (e: unknown): ServerText => (e instanceof ApiError ? { text: e.message, code: e.code, params: e.params } : { text: String((e as Error)?.message ?? e) });

/** The room names of every plan in an answer said in the language shown: the server sends the archive's short English
 *  names ("Living", "Bath"); in German a room reads its type's name (ui `roomName`, the glossary). The English stays. */
function named(v: unknown): void {
  if (Array.isArray(v)) { for (const x of v) named(x); return; }
  if (!v || typeof v !== "object") return;
  const o = v as Record<string, unknown>;
  if (Array.isArray(o.rooms)) for (const r of o.rooms as Record<string, unknown>[]) {
    if (r && typeof r.type === "string" && typeof r.name === "string" && Array.isArray(r.polygon)) {
      const en = r.name, type = r.type;
      Object.defineProperty(r, "name", { get: () => (getLang() === "de" ? roomName(type, "de") : en), enumerable: true, configurable: true });
    }
  }
  for (const x of Object.values(o)) if (x && typeof x === "object") named(x);
}

async function j<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) { const b = body as { error?: string; code?: string; params?: Record<string, CodeParam> }; throw new ApiError(b.error ?? `${r.status} ${r.statusText}`, b.code, b.params); }
  named(body);
  return body as T;
}

export const api = {
  interiors: () => fetch("/api/interiors").then((r) => j<{ meta: unknown; rows: Row[] }>(r)),
  interior: (id: string) => fetch(`/api/interior/${id}`).then((r) => j<Plan>(r)),
  furniture: (id: string) => fetch(`/api/furniture/${id}`).then((r) => j<Furniture>(r)),
  measures: (id: string) => fetch(`/api/measures/${id}`).then((r) => j<MeasureDetail>(r)),
  outline: (o: OutlineReq, signal?: AbortSignal) => fetch("/api/outline", { method: "POST", body: JSON.stringify(o), signal }).then((r) => j<OutlineInfo>(r)),
  fit: (o: OutlineReq & { drawing: string; t?: number | null }, signal?: AbortSignal) => fetch("/api/fit", { method: "POST", body: JSON.stringify(o), signal }).then((r) => j<FitResult>(r)),
  search: (o: OutlineReq) => fetch("/api/search", { method: "POST", body: JSON.stringify(o) }).then((r) => j<SearchView>(r)),
  searchFurniture: (job: string, id: string) => fetch(`/api/search/${job}/furniture/${id}`).then((r) => j<Furniture>(r)),
  searchState: (id: string) => fetch(`/api/search/${id}`).then((r) => j<SearchView>(r)),
  /** the server's sentences by code, English and German (server/text/*.json) */
  texts: () => fetch("/api/texts").then((r) => j<{ en: CodeTable; de: CodeTable; names: Record<"en" | "de", NameTables> }>(r)),
};

/** One interior's furniture: the Furnisher's pieces per room, their linework in the plan's metres (y up). */
export interface Furniture {
  id: string; score: number | null; stored_score: number | null;
  /** the clear rooms the Furnisher was given, by room id (an open side kept on the room line) */
  clear: Record<string, [number, number][]>;
  rooms: { id: string | null; name: string; pieces: { name: string; fallback: boolean; lines: { closed: boolean; points: [number, number][] }[] }[] }[];
}
