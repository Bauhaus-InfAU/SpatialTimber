// The design in use as one chain (T022, H300; the architect's review round 3, R35, R36, R44, R47: "after selecting or changing
// previous steps all subsequent steps should be empty"). The server's rule (stc_studio.project `in_use`) and
// the page's are the same: the building in use is the one the user set last (`building_in_use`; in a project written
// before it, the version not fixed yet when there is one, else the version of the current subdivision, else the newest),
// and the subdivision in use is `current` only while it lies on that building. A change of the building (a new pick,
// the outline, the grid, cores, supports, storeys: every change of the building inputs) makes its version the building
// in use with no subdivision in use, so Floor, Apartments and Walls show nothing until they are made again; the older
// subdivisions and their designs stay, as variants in the tree.
// No React here: the rule (`inUseOf`), the state after a change of the building (`afterBuildingChange`), and the
// version the Building step shows and how a change of it is saved (`shownInUse`).
import type { BuildingInputs } from "../building/model";
import type { BuildingVersion, SubdivisionRef } from "./contract";
import { versionOf } from "./project";
import type { Shown } from "./stages";

export type InUse = { building: string; subdivision: string | null };

const newestUnfixed = (vs: readonly BuildingVersion[]): BuildingVersion | null => [...vs].reverse().find((v) => !v.fixed) ?? null;

/** The design in use: the server's `in_use` on the page's copy of the project. */
export function inUseOf(vs: readonly BuildingVersion[], subs: readonly SubdivisionRef[], current: string | null, buildingInUse: string | null | undefined): InUse {
  const sub = current ? subs.find((s) => s.id === current) ?? null : null;
  let building = buildingInUse && vs.some((v) => v.id === buildingInUse) ? buildingInUse : null;
  if (!building) building = newestUnfixed(vs)?.id ?? (sub ? versionOf(sub) : vs[vs.length - 1]?.id ?? "B1");
  return { building, subdivision: sub && versionOf(sub) === building ? sub.id : null };
}

/** The design in use once a change of the building is saved into `version` (the version not fixed yet, or a new one
 *  made from a fixed one): that version in use, the subdivision in use only when it lies on it (it never does on a new
 *  version: nothing is chosen on it yet). */
export function afterBuildingChange(u: InUse, version: string, subs: readonly SubdivisionRef[]): InUse {
  const sub = u.subdivision ? subs.find((s) => s.id === u.subdivision) ?? null : null;
  return { building: version, subdivision: sub && versionOf(sub) === version ? sub.id : null };
}

/** The version of the building the page shows and how a change of it goes to the server: always the building in use
 *  (R36: the Building step shows the building's own canvas and tools in every case). In Building and Floor it can be
 *  changed: into it while it is not fixed (`draft`), else as the first change of a new version from it (`new`). In
 *  Apartments and Walls (`design`) it is shown fixed. */
export function shownInUse(design: boolean, u: InUse, vs: readonly BuildingVersion[]): Shown {
  const v = vs.find((x) => x.id === u.building) ?? null;
  if (!v) return { version: u.building, edit: null, from: null };
  if (design) return { version: v.id, edit: null, from: null };
  return v.fixed ? { version: v.id, edit: "new", from: v.id } : { version: v.id, edit: "draft", from: v.from };
}

/** The key (`folder|sid`) of the subdivision open for a run's later steps, "" for none. It does not ask for the design
 *  stage: since IN83 a floor plan without interiors keeps the page in the building stage (Floor is its furthest step),
 *  and a run of Apartments on it must still start (2026-12-03: "doing something for a while then stops"). */
export function openKeyOf(folder: string | null, wsCurrent: string | null, openedCurrent: string | null | undefined): string {
  return folder && wsCurrent && openedCurrent === wsCurrent ? `${folder}|${wsCurrent}` : "";
}

// ── IN94 (H328, package A): a change of the supports keeps the design (the server's `project.supports_only`) ──

/** JSON with the keys of every object sorted, so two inputs built in another order compare equal. */
export function canon(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canon).join(",")}]`;
  if (x && typeof x === "object") return `{${Object.keys(x as object).sort().filter((k) => (x as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon((x as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(x ?? null);
}

const withoutSupports = (b: BuildingInputs) => {
  const { supportPoints: _s, params, ...rest } = b;
  const p = params ? (({ supports: _x, ...r }) => r)(params) : undefined;
  return { ...rest, ...(p ? { params: p } : {}) };
};
const placesOf = (b: BuildingInputs) => b.supportPoints.map((q) => [Math.round(q.x * 1000) / 1000, Math.round(q.y * 1000) / 1000]).sort((u, v) => u[0] - v[0] || u[1] - v[1]);

/** Whether `b` differs from `a` in the supports only (their points and the Supports layer's parameters): such a change
 *  keeps the floor plan, the interiors and the walls (IN94); any other change of the building still empties the steps
 *  after it until packages B and C (H327). */
export function supportsOnly(a: BuildingInputs | null | undefined, b: BuildingInputs | null | undefined): boolean {
  if (!a || !b) return false;
  if (canon(withoutSupports(a)) !== canon(withoutSupports(b))) return false;
  return canon(placesOf(a)) !== canon(placesOf(b)) || canon(a.params?.supports ?? null) !== canon(b.params?.supports ?? null);
}

/** The version a chain of changes of the supports started from (following `from` while a version was made by one). */
export function supportsRoot(id: string | null, vs: readonly BuildingVersion[]): string | null {
  let cur = id;
  for (let i = 0; i < 1000 && cur; i++) {
    const v = vs.find((x) => x.id === cur);
    if (!v || v.edit?.kind !== "supports" || !v.from) return cur;
    cur = v.from;
  }
  return cur;
}
