// The studio project as the page reads it (format stc-studio-project@2, before rebuild R7 stc-studio-next-project@1, read too; DESIGN.md section 1): its versions
// of the building (AP18) and its subdivisions. The server writes every file; the page only checks what it receives.
import type { BuildingInputs } from "../building/model";
import type { SiteRef } from "../site/plan";
import { checkCut } from "../site/cut";
import type { Apartment } from "../building/subdivision";
import { OLD_PROJECT_FORMATS, PROJECT_FORMAT, PROJECT_VERSION } from "./contract";
import { inUseOf } from "./chain";
import { ARCHITECT, isArchitect } from "./architect";
import { textsIn } from "@spatialtimber/ui/lang";
import { SHARED } from "../texts/shared";
import type { BuildingVersion, EditedBy, NextProject, ProjectAnswer, SubdivisionDoc, SubdivisionRef } from "./contract";

function checkBuilding(raw: unknown): BuildingInputs | null {
  if (raw === null || raw === undefined) return null;
  const b = raw as Partial<BuildingInputs>;
  if (Object.keys(b).length === 0) return null;   // an empty object: no building drawn yet
  if (!Array.isArray(b.shapes) || !Array.isArray(b.supportPoints) || !Array.isArray(b.types) || !b.program) throw new Error("the project's building inputs are not complete");
  const out: BuildingInputs = { shapes: b.shapes, supportPoints: b.supportPoints, types: b.types, program: b.program, diversifyFloors: !!b.diversifyFloors };
  const site = checkSite(b.site);   // the existing building picked in 3D (H286); kept only when it is whole
  if (site) out.site = site;
  // IN93 (H328): the layers' parameters, kept as they are (site/chain.ts `paramsOf` reads them, with today's values
  // for what is missing)
  if (b.params && typeof b.params === "object") out.params = b.params;
  return out;
}

function checkSite(raw: unknown): SiteRef | undefined {
  const s = raw as Partial<SiteRef> | null | undefined;
  if (!s || typeof s !== "object") return undefined;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  if (typeof s.id !== "string" || !Array.isArray(s.buildings) || !s.anchor || !num(s.anchor.x) || !num(s.anchor.z) || !num(s.bearingDeg) || !num(s.roofHeight) || !num(s.northDeg) || !Array.isArray(s.roof)) return undefined;
  // the cutting plane (2026-12-15): a cut that is not whole is left out, the site loads as one picked before the plane
  if (s.cut === undefined) return s as SiteRef;
  const { cut: given, ...rest } = s as SiteRef;
  const cut = checkCut(given);
  return (cut ? { ...rest, cut } : rest) as SiteRef;
}

// ── the versions of the building (AP18) ────────────────────────────────────────────────────────────────────────────
const VERSION = /^B[1-9][0-9]{0,5}$/;

/** The version of the building a subdivision was chosen on; B1 for one from before the versions. */
export const versionOf = (s: Pick<SubdivisionRef, "building"> | null | undefined): string =>
  s && typeof s.building === "string" && VERSION.test(s.building) ? s.building : "B1";

/** The versions of a project.json or of an answer's `buildings`, oldest first, with `fixed` and their subdivisions
 *  taken from `subs` (a version is fixed once a subdivision is chosen on it). A project from before the versions (one
 *  `building` at the top) reads as B1, fixed when it has a subdivision or says `building_locked`. */
export function parseVersions(raw: unknown, subs: SubdivisionRef[]): BuildingVersion[] {
  const r = (raw ?? {}) as { buildings?: unknown; building?: unknown; building_locked?: unknown; created?: unknown };
  const list: unknown[] = Array.isArray(raw) ? raw : Array.isArray(r.buildings) ? r.buildings : [{ id: "B1", from: null, created: r.created ?? null, building: r.building ?? null }];
  const out: BuildingVersion[] = [];
  for (const x of list) {
    const v = x as Partial<BuildingVersion> | null;
    if (!v || typeof v.id !== "string" || !VERSION.test(v.id)) continue;
    const mine = subs.filter((s) => versionOf(s) === v.id).map((s) => s.id);
    const oldLocked = !Array.isArray(raw) && !Array.isArray(r.buildings) && !!r.building_locked;
    out.push({ id: v.id, from: typeof v.from === "string" ? v.from : null, created: typeof v.created === "string" ? v.created : null, building: checkBuilding(v.building), fixed: mine.length > 0 || oldLocked, subdivisions: mine, ...(editOf(v) ? { edit: editOf(v) } : {}) });
  }
  if (!out.length) throw new Error("the project has no building");
  return out;
}

/** IN94 (H328): how a version was made when a change of the supports made it (`edit: {kind: "supports", sub}`). */
function editOf(v: unknown): BuildingVersion["edit"] {
  const e = (v as { edit?: { kind?: unknown; sub?: unknown } } | null)?.edit;
  return e && e.kind === "supports" && typeof e.sub === "string" ? { kind: "supports", sub: e.sub } : undefined;
}

/** The version not fixed yet (at most one: the server makes a new version only when every one is fixed). */
export const draftOf = (vs: BuildingVersion[]): BuildingVersion | null => [...vs].reverse().find((v) => !v.fixed) ?? null;

/** The version a subdivision the architect works on belongs to; before the first choice the newest version. */
export function currentVersion(vs: BuildingVersion[], subs: SubdivisionRef[], current: string | null): string {
  const s = current ? subs.find((x) => x.id === current) : undefined;
  return s ? versionOf(s) : vs[vs.length - 1]?.id ?? "B1";
}

/** The strip's groups: each version with its subdivisions, oldest first; the version not fixed yet comes last, empty. */
export function stripGroups(vs: BuildingVersion[], subs: SubdivisionRef[]): { version: BuildingVersion; subdivisions: SubdivisionRef[] }[] {
  return vs.map((v) => ({ version: v, subdivisions: subs.filter((s) => versionOf(s) === v.id) })).filter((g) => g.subdivisions.length > 0 || !g.version.fixed);
}

/** The next free version id (what the first change in the building step will make). */
export const nextVersionId = (vs: BuildingVersion[]): string => `B${1 + Math.max(0, ...vs.map((v) => Number(v.id.slice(1)) || 0))}`;

/** The versions with `fixed` and their subdivisions taken again from `subs` (after a choice); the buildings stay as they are. */
export function refix(vs: BuildingVersion[], subs: SubdivisionRef[]): BuildingVersion[] {
  return vs.map((v) => {
    const mine = subs.filter((s) => versionOf(s) === v.id).map((s) => s.id);
    return { ...v, fixed: v.fixed || mine.length > 0, subdivisions: mine };
  });
}

/** The versions with one version's building replaced (a saved change). */
export function withBuilding(vs: BuildingVersion[], id: string, building: BuildingInputs): BuildingVersion[] {
  return vs.map((v) => (v.id === id ? { ...v, building } : v));
}

/** A project.json read from the server, typed, or an error naming why it is not a studio project. */
export function parseNextProject(raw: unknown): NextProject {
  const p = raw as Partial<NextProject> | null;
  const format = String((p as { format?: unknown } | null)?.format);
  if (!p || (format !== PROJECT_FORMAT && !OLD_PROJECT_FORMATS.includes(format))) {
    const f = String((p as { format?: unknown } | null)?.format);
    throw new Error(f === "stc-studio-project" ? "a project of the current studio: start a new project from it (it does not open here)" : `not a studio project (format ${f})`);
  }
  if (p.version !== PROJECT_VERSION) throw new Error(`project version ${String(p.version)} is not ${PROJECT_VERSION}`);
  if (typeof p.id !== "string" || typeof p.name !== "string") throw new Error("project has no id or name");
  const subs = Array.isArray(p.subdivisions) ? p.subdivisions.filter((s): s is SubdivisionRef => !!s && typeof s.id === "string") : [];
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id: p.id,
    name: p.name,
    created: p.created ?? "",
    ...(p.updated ? { updated: p.updated } : {}),
    generator: p.generator ?? { repo: null, commit: null },
    buildings: parseVersions(p, subs),
    subdivisions: subs,
    current: typeof p.current === "string" ? p.current : null,
  };
}

/** A subdivision.json: the chosen subdivision's geometry and apartments; null when it is not usable. */
export function parseSubdivision(raw: unknown): SubdivisionDoc | null {
  const s = raw as Partial<SubdivisionDoc> | null;
  if (!s || !Array.isArray(s.floors) || typeof s.key !== "string") return null;
  return { ...(s as SubdivisionDoc), apartments: Array.isArray(s.apartments) ? (s.apartments as Apartment[]) : [] };
}

/** `buildings`: the versions of the building, kept up to date by the page as it saves (the project's copy stays as read).
 *  `current` the subdivision in use and `buildingInUse` the building in use (H300, studio/chain.ts: one chain; the
 *  subdivision in use always lies on the building in use, and is null after a change of the building). */
export type OpenedProject = { folder: string; project: NextProject; subdivisions: SubdivisionRef[]; current: string | null; subdivision: SubdivisionDoc | null; buildings: BuildingVersion[]; buildingInUse: string; /** a start is kept: Start over makes it empty again */ canStartOver?: boolean };

/** The answer of project_new or project_open. */
export function parseProjectAnswer(raw: unknown): OpenedProject {
  const a = raw as Partial<ProjectAnswer> | null;
  if (!a || typeof a.folder !== "string") throw new Error("the server named no project folder");
  const project = parseNextProject(a.project);
  const subdivisions = (Array.isArray(a.subdivisions) ? a.subdivisions : project.subdivisions).map((s) => ({ ...s, building: versionOf(s) }));
  const current0 = a.current !== undefined ? a.current ?? null : project.current;
  const buildings = Array.isArray(a.buildings) ? parseVersions(a.buildings, subdivisions) : parseVersions(a.project, subdivisions);
  // H300: the design in use as the server's rule names it (an older server sends no `building_in_use`: the same rule here)
  const inUseRaw = (a as { building_in_use?: unknown }).building_in_use ?? (a.project as { building_in_use?: unknown } | undefined)?.building_in_use;
  const u = inUseOf(buildings, subdivisions, current0, typeof inUseRaw === "string" ? inUseRaw : null);
  const current = u.subdivision;
  return { folder: a.folder, project: { ...project, current }, subdivisions, current, subdivision: current ? parseSubdivision(a.subdivision) : null, buildings, buildingInUse: u.building, canStartOver: (a as { can_start_over?: unknown }).can_start_over === true };
}

/** Number of apartments of a subdivision entry (a count or the list). */
export const aptCount = (s: SubdivisionRef) => (Array.isArray(s.apartments) ? s.apartments.length : Number(s.apartments) || 0);

/** Who edited a subdivision (`edited.by` of its subdivision.json, or `by` where the project's list names it): the architect by
 *  hand, or a job whose walls the architect accepted (step 3); null when it is not said (older subdivisions: the architect). */
export function editedBy(s: Pick<SubdivisionRef, "by" | "edited"> | null | undefined): EditedBy | null {
  const by = s?.by ?? s?.edited?.by ?? null;
  if (!by || typeof by !== "object") return null;
  if (isArchitect(by.kind)) return { kind: ARCHITECT };
  return by.kind === "job" && typeof by.job === "string" ? by : null;
}

/** The key as the strip shows it: `G1-3`; for a subdivision the architect edited (Walls, STEP2.md section 3; its key is
 *  `<key of from>~<k>`) `G1-3 edited (from S2)`; for one made from a job's walls they accepted (STEP3.md section 4.7)
 *  `G1-3 walls by J9 (from S2)`. */
export const keyLabel = (s: Pick<SubdivisionRef, "key" | "from" | "by" | "edited">) => {
  if (!s.from) return s.key;
  const by = editedBy(s);
  const base = String(s.key).split("~")[0];
  return by?.kind === "job" ? textsIn(SHARED).keyWallsBy(base, by.job, s.from) : textsIn(SHARED).keyEdited(base, s.from);
};

/** `S2 · G1-3`, `S3 · G1-3 edited (from S2)`, `S3 · G1-3 walls by J9 (from S2)` */
export const subLabel = (s: Pick<SubdivisionRef, "id" | "key" | "from" | "by" | "edited"> | null | undefined) => (s ? `${s.id} · ${keyLabel(s)}` : "");

/** The project's subdivisions with who edited them taken from the subdivision.json the page holds (`docs` by id; the
 *  list of the project may not name it). */
export function withEditedBy(subs: SubdivisionRef[], docs: Record<string, SubdivisionDoc | null | undefined>): SubdivisionRef[] {
  return subs.map((s) => {
    if (editedBy(s)) return s;
    const by = editedBy(docs[s.id] ?? null);
    return by ? { ...s, by } : s;
  });
}

/** A folder-safe project name (as the current studio). */
export function slug(name: string): string {
  return (name.trim().replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "project").slice(0, 60);
}
