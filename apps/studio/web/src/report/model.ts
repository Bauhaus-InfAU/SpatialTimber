// What the report is made from, and what it says of it (pure). `ReportInput` is the project as the page holds it: the
// building of the floor plan in use, the apartments with their interiors, the windows, the structure run, and which
// steps are up to date. It is plain data, so the same input draws the view and the PDF (the page hands it to the
// server, which hands it to the page Edge prints; ui: PrintPage.tsx). `factsOf` takes every figure of the sheets from
// it; a figure that is not known is null and the sheets show a dash, never a guess. No React here.
import { lightSegments, onRunDesigns } from "../parts/structureLayer";
import { isPlaced } from "../design/model";
import type { Placed, XY } from "../design/model";
import { boundingBox, polygonArea } from "../building/her";
import type { BuildingInputs } from "../building/model";
import { doorsToDraw, planDoors } from "../studio/canvasDraw";
import { frameOf } from "../studio/frame";
import type { AptDesigns, SubdivisionDoc } from "../studio/contract";
import type { Settings } from "../studio/settings";
import { typeColour } from "../studio/settings";
import type { StructureRead } from "../studio/steps";
import type { UpToDate } from "../studio/perfKnown";
import { OUTDOOR, floorShapes, panelOf } from "../studio/walls";
import type { DoorMark } from "../studio/canvasDraw";
import type { FloorInput, FloorShapes, FloorUnit, WallGrid, WallsLook } from "../studio/walls";
import { segOf } from "../studio/windows";
import type { Win } from "../studio/windows";
import { cleanRing } from "../site/plan";
import { edgesOf } from "./dims";
import type { Texts } from "@spatialtimber/ui/lang";
import type { REPORT } from "../texts/report";
import { STOREY_H } from "./size";

export const INPUT_FORMAT = "stc-studio-report-input@1";
/** The state of the structure for this design: a run of it as it stands, one of an earlier state, none yet, or none
 *  because the structure model does not take an outline of this size (the run skips Walls then). */
export type WallsState = "current" | "old" | "none" | "skipped";
export type ReportInput = {
  format: typeof INPUT_FORMAT;
  /** the project's name, for a building without an address */
  project: string;
  building: BuildingInputs;
  sub: SubdivisionDoc | null;
  sid: string | null;
  /** the interior in use of each apartment: its plan, and whether the studio's check says it misses a criterion */
  interiors: Record<string, { design: string; plan: Placed | null; fits: boolean; fails: boolean }>;
  windows: Win[] | null;
  /** the structure run, only while it is of the design as it stands (the slab left out: the report draws walls) */
  structure: StructureRead | null;
  walls: WallsState;
  /** which steps hold the design as it stands */
  upToDate: UpToDate;
  /** a step runs now */
  running: boolean;
  /** how many criteria are in force, and how many of the interiors in use have a check; null: not read */
  criteria: number | null;
  checked: number | null;
  look: { insulation: number; cladding: number };
  doors: { door: number; entrance: number };
  /** the colour of each apartment type of the building */
  colours: Record<string, string>;
};

/** The input from what the page holds. */
export function inputOf(x: {
  project: string; building: BuildingInputs; sub: SubdivisionDoc | null; sid: string | null; designs: Readonly<Record<string, AptDesigns>>; windows: Win[] | null;
  structure: StructureRead; wallsSkipped: boolean; upToDate: UpToDate; running: boolean; criteria: number | null; checked: number | null; settings: Settings;
}): ReportInput {
  const ids = new Set((x.sub?.apartments ?? []).map((a) => a.id));
  const interiors: ReportInput["interiors"] = {};
  for (const [apt, d] of Object.entries(x.designs)) {
    if (!ids.has(apt) || !d?.accepted) continue;
    const plan = isPlaced(d.drawing) && d.fits !== false ? d.drawing : null;
    interiors[apt] = { design: d.accepted, plan, fits: d.fits !== false, fails: !!d.fails && d.fails.design === d.accepted && d.fails.reasons.length > 0 };
  }
  const run = x.structure.run && x.structure.result ? x.structure : null;
  const current = !!run && run.current && x.upToDate.walls;
  const colours: Record<string, string> = {};
  for (const t of x.building.types) colours[t.name] = typeColour(x.settings, t);
  for (const a of x.sub?.apartments ?? []) colours[a.typeName] ??= typeColour(x.settings, { typeName: a.typeName });
  return {
    format: INPUT_FORMAT, project: x.project, building: x.building, sub: x.sub, sid: x.sid, interiors, windows: x.windows,
    structure: current ? { ...run!, result: { ...run!.result!, storeys: (run!.result!.storeys ?? []).map((s) => ({ ...s, slab: [] })) } } : null,
    walls: current ? "current" : x.wallsSkipped ? "skipped" : run ? "old" : "none",
    upToDate: x.upToDate, running: x.running, criteria: x.criteria, checked: x.checked,
    look: { insulation: x.settings.walls.insulation, cladding: x.settings.walls.cladding }, doors: x.settings.doors, colours,
  };
}

const ringXY = (r: readonly { x: number; y: number }[]): XY[] => r.map((q) => [q.x, q.y] as XY);

export type ReportApartment = { id: string; floor: number; type: string; rings: XY[][]; plan: Placed | null; hasInterior: boolean; fails: boolean; living: number | null; rooms: string[]; doors: number };
export type Storey = {
  /** from 0, as the subdivision counts; shown from 1 */
  floor: number;
  apartments: ReportApartment[];
  input: FloorInput;
  shapes: FloorShapes | null;
  doors: Record<string, DoorMark[]>;
  grid: WallGrid | null;
  windows: { a: XY; b: XY; id: string }[];
};
export type CoreShape = BuildingInputs["shapes"][number];
export type Facts = {
  outline: XY[][];
  cores: CoreShape[];
  contours: CoreShape[];
  floors: number;
  storeyH: number;
  /** the height the extension stands on, and its top; null without a site */
  base: number | null;
  top: number;
  box: { x0: number; y0: number; x1: number; y1: number; w: number; d: number } | null;
  /** the building's depth: its shortest outer side (an L's wing) */
  depth: number;
  shape: "rectangle" | "L" | "other";
  footprint: number;
  gross: number;
  facade: number;
  look: WallsLook;
  storeys: Storey[];
  apartments: ReportApartment[];
  /** the living area of the apartments with an interior; null while there is none */
  living: number | null;
  withInterior: number;
  loggias: boolean;
  /** the mix: what was asked for (% of the apartments), and what is drawn; `drawn` null without a floor plan */
  mix: { type: string; asked: number; min: number; max: number; drawn: number | null }[];
  windowCount: number | null;
  windowLength: number | null;
  doorCount: number | null;
  kitchens: number | null;
  baths: number | null;
  /** metres of carrying and of light inner wall, and the timber of the carrying ones; null without a run of this design */
  carrying: number | null;
  light: number | null;
  timber: number | null;
  failing: string[];
  unchecked: number | null;
  missing: string[];
};

/** The share of an outdoor room's area (a loggia) that counts toward the living area: half, as the studio's criterion
 *  counts it (the project lead's decision of 2026-12-18; stc.floorplan.extra_checks). */
export const OUTDOOR_SHARE = 0.5;
export const livingArea = (p: Pick<Placed, "rooms">): number => p.rooms.reduce((s, r) => s + r.area_m2 * (OUTDOOR.has(r.type) ? OUTDOOR_SHARE : 1), 0);

const KITCHENS = ["Kitchen", "Open kitchen"], BATHS = ["Bathroom", "WC"];      // not-text: room type ids

export function shapeOf(outline: readonly XY[][]): Facts["shape"] {
  if (outline.length !== 1) return "other";
  const r = cleanRing(outline[0].map((p) => [p[0], p[1]] as XY));
  const square = r.every((p, i) => { const q = r[(i + 1) % r.length]; return Math.abs(p[0] - q[0]) < 1e-6 || Math.abs(p[1] - q[1]) < 1e-6; });
  return square && r.length === 4 ? "rectangle" : square && r.length === 6 ? "L" : "other";
}

export function factsOf(x: ReportInput): Facts {
  const contours = x.building.shapes.filter((s) => s.kind === "contour" && s.points.length > 2);
  const cores = x.building.shapes.filter((s) => s.kind === "core" && s.points.length > 2);
  const outline = contours.map((s) => ringXY(s.points));
  const coreRings = cores.map((s) => ringXY(s.points));
  const bb = contours.length ? boundingBox(contours.flatMap((s) => s.points)) : null;
  const box = bb ? { x0: bb.minX, y0: bb.minY, x1: bb.maxX, y1: bb.maxY, w: bb.maxX - bb.minX, d: bb.maxY - bb.minY } : null;
  const floors = x.sub ? x.sub.floors.length : x.building.program.floors;
  const storeyH = x.building.storeyHeight ?? STOREY_H;
  const base = x.building.site ? x.building.site.roofHeight : null;
  const footprint = contours.reduce((s, c) => s + polygonArea(c.points), 0);
  const perimeter = outline.reduce((s, r) => s + r.reduce((t, p, i) => t + Math.hypot(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1]), 0), 0);
  const look: WallsLook = { panel: panelOf(Object.values(x.interiors).map((i) => i.plan)), insulation: x.look.insulation, cladding: x.look.cladding };

  const idOf = new Map((x.sub?.apartments ?? []).map((a) => [`${a.floor}|${a.unitId}`, a]));
  const sf = x.sub?.floors ?? [];
  const light = x.structure && x.sid ? lightSegments({ subdivision: x.sid, read: x.structure, light: true, util: false }, x.sid, sf.map((f) => f.floor), sf) : new Map<number, never[]>();
  const runDesigns = x.structure?.inputs?.designs ?? {};
  const columns = frameOf(outline, coreRings, x.building.supportPoints ?? []);
  const supports = (columns?.cols ?? []).flatMap((c) => (c.facade ? [[c.facade[0], c.facade[1]] as XY] : []));
  const storeys: Storey[] = sf.map((fl, i) => {
    const apartments: ReportApartment[] = [];
    const units: FloorUnit[] = [];
    for (const u of fl.units) {
      const a = idOf.get(`${fl.floor}|${u.id}`);
      if (!a) continue;
      const it = x.interiors[a.id];
      const plan = it?.plan ?? null;
      const rings = u.rings.map(ringXY);
      const e = u.entrance;
      units.push({ apt: a.id, rings, plan, entrance: e ? { a: [e.a.x, e.a.y], b: [e.b.x, e.b.y] } : null });
      apartments.push({ id: a.id, floor: fl.floor, type: a.typeName, rings, plan, hasInterior: !!plan, fails: !!it?.fails, living: plan ? livingArea(plan) : null, rooms: plan ? plan.rooms.map((r) => r.type) : [], doors: plan ? doorsToDraw(planDoors(plan)).length : 0 });
    }
    // a window on a loggia's wall stays away where the loggia's door stands (ui/WindowsLayer.tsx `windowOpen`)
    const doorAt = (a: XY, b: XY) => units.some((u) => (u.plan?.doors ?? []).some((q) => { const v = Math.abs(a[0] - b[0]) < 1e-6 ? 1 : 0, c = 1 - v; return Math.abs(q.a[c] - a[c]) < 1e-3 && Math.abs(q.b[c] - a[c]) < 1e-3 && Math.min(Math.max(a[v], b[v]), Math.max(q.a[v], q.b[v])) - Math.max(Math.min(a[v], b[v]), Math.min(q.a[v], q.b[v])) > 1e-3; }));
    const windows = (x.windows ?? []).filter((w) => w.floor === fl.floor + 1).map((w) => { const s = segOf(w); return { a: s.a, b: s.b, id: w.id, of: w.apartment ?? null }; }).filter((w) => !w.of || !doorAt(w.a, w.b)).map(({ a, b, id }) => ({ a, b, id }));
    const input: FloorInput = { contours: outline, units, corridors: (fl.corridors ?? []).map(ringXY), cores: coreRings, windows };
    if (supports.length) input.supports = supports;
    const segs = light.get(i);
    const mine = segs ? onRunDesigns(segs, units.map((q) => ({ apt: q.apt, rings: q.rings, design: q.plan ? x.interiors[q.apt]?.design ?? null : null })), runDesigns) : [];
    if (mine.length) input.light = mine;
    let drawn: ReturnType<typeof floorShapes> | null = null;
    try { drawn = floorShapes(input, look, x.doors); } catch { drawn = null; }      // an outline off the grid: the sheet draws the outlines alone
    return { floor: fl.floor, apartments, input, shapes: drawn?.shapes ?? null, doors: drawn?.doors ?? {}, grid: drawn?.grid ?? null, windows };
  });
  const apartments = storeys.flatMap((s) => s.apartments);
  const have = apartments.filter((a) => a.hasInterior);
  const sum = (v: readonly number[]) => v.reduce((s, q) => s + q, 0);
  const count = (types: readonly string[]) => (have.length ? sum(have.map((a) => a.rooms.filter((r) => types.includes(r)).length)) : null);

  // the windows as they are cut into the walls: one a wall does not take is not counted
  let windowCount: number | null = null, windowLength: number | null = null;
  if (x.windows && have.length && storeys.every((s) => s.shapes)) {
    windowCount = 0; windowLength = 0;
    for (const s of storeys) {
      const cut = new Set(s.shapes!.openings.map((o) => o.id));
      for (const w of s.windows) if (cut.has(w.id)) { windowCount++; windowLength += Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); }
    }
  }
  let carrying: number | null = null, lightM: number | null = null;
  if (x.structure?.result?.storeys) {
    carrying = 0; lightM = 0;
    for (const s of x.structure.result.storeys) for (const w of s.walls) { const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); if (w.load_bearing) carrying += l; else lightM += l; }
  }
  const asked = x.building.types.filter((t) => t.share > 0 || apartments.some((a) => a.type === t.name));
  const mix = asked.map((t) => ({ type: t.name, asked: t.share, min: t.minArea, max: t.maxArea, drawn: apartments.length ? (100 * apartments.filter((a) => a.type === t.name).length) / apartments.length : null }));
  const unchecked = x.checked === null ? null : Math.max(0, have.length - x.checked);
  return {
    outline, cores, contours, floors, storeyH, base, depth: Math.min(Infinity, ...edgesOf(outline).filter((e) => e.outer).map((e) => e.hi - e.lo), ...(box ? [Math.max(box.w, box.d)] : [])), top: (base ?? 0) + floors * storeyH, box, shape: shapeOf(outline), footprint, gross: footprint * floors, facade: perimeter * storeyH * floors, look,
    storeys, apartments, living: have.length ? sum(have.map((a) => a.living!)) : null, withInterior: have.length, loggias: have.some((a) => a.rooms.some((r) => OUTDOOR.has(r))), mix,
    windowCount, windowLength, doorCount: have.length ? sum(have.map((a) => a.doors)) : null, kitchens: count(KITCHENS), baths: count(BATHS),
    carrying, light: lightM, timber: carrying === null ? null : carrying * storeyH * look.panel,
    failing: have.filter((a) => a.fails).map((a) => a.id), unchecked, missing: apartments.filter((a) => !a.hasInterior).map((a) => a.id),
  };
}

// ── the address ───────────────────────────────────────────────────────────────────────────────────────────────────
/** An address as the search writes it, in its street and its numbers: "Mendelstraße 12, 14" gives the two, "Straße des 17.
 *  Juni 135" keeps the street's own number. Several streets: the first names the building. */
export function splitAddress(a: string | null | undefined): { street: string; numbers: string } | null {
  const first = (a ?? "").split(";")[0].trim();
  if (!first) return null;
  const words = first.split(/\s+/);
  const at = words.findIndex((w, i) => i > 0 && /^\d+[a-zA-Z]?,?$/.test(w));
  return at < 0 ? { street: first, numbers: "" } : { street: words.slice(0, at).join(" "), numbers: words.slice(at).join(" ") };
}

// ── the sheets ────────────────────────────────────────────────────────────────────────────────────────────────────
/** A sheet: the site plan, the task and the figures, a continued list of apartments, a storey (from 0). */
export type SheetId = "site" | "figures" | "list" | `storey-${number}`;
/** The most rows the apartments' table takes on the sheet of the figures; a longer list goes on on a sheet of its own. */
export const TABLE_ROWS = 30;
export function sheetsOf(f: Facts): SheetId[] {
  if (!f.outline.length) return [];
  return ["site", "figures", ...(f.apartments.length > TABLE_ROWS ? ["list" as const] : []), ...f.storeys.map((s) => `storey-${s.floor}` as const)];
}

/** What is missing or old, in the page's words, the first step first. */
export function notesOf(input: ReportInput, f: Facts, site: "none" | "loading" | "failed" | "ready", t: Texts<typeof REPORT>): string[] {
  const out: string[] = [];
  if (input.running) out.push(t.noteRunning);
  if (site === "none") out.push(t.noteNoSite);
  if (site === "loading") out.push(t.noteMapLoading);
  if (site === "failed") out.push(t.noteNoMap);
  if (!f.apartments.length) return [...out, t.noteNoFloor];
  if (!input.upToDate.floor) out.push(t.noteOldFloor);
  if (!f.withInterior) return [...out, t.noteNoInteriors];
  if (f.missing.length) out.push(t.noteSomeInteriors(f.missing.length, f.apartments.length));
  else if (input.upToDate.floor && !input.upToDate.apartments) out.push(t.noteOldInteriors);
  if (input.walls !== "current") out.push(input.walls === "old" ? t.noteOldWalls : input.walls === "skipped" ? t.noteSkippedWalls : t.noteNoWalls);
  return out;
}
