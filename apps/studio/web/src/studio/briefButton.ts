// The brief holds the building (IN88, H320; option B of its proposal page): the header
// keeps the three steps that compute (Floor, Apartments, Walls) and a Brief button at its left; the building's inputs
// (site, outline, grid, cores, supports) are the brief's first tab Building. IN93 (H328): opening it no longer puts the
// canvas into a building mode (`buildingMode`, `escLeaves`, `leaveTab` and the mode's banner went; the building is
// edited in its layers over every step, studio/buildingLayers.ts). No React here: whether the brief is ready
// (`briefState`: every Building section set and the programme valid), what Floor still needs and where (`needsOf`),
// what a click on the Brief button does (`briefClick`), the tab a project opens on (`openingTab`), and the version of
// the building changed but not used yet (`changedVersion`).
import type { BuildingInputs, Prepared } from "../building/model";
import type { BuildingVersion } from "./contract";
import type { ToolItem, ToolItemId } from "../site/tools";

/** The tabs of the Design Brief: Building, Programme (`mix`), then the four files of the brief. */
export type BriefTab = "building" | "mix" | "criteria" | "goals" | "strategies" | "measures";

/** The five sections of the Building tab, by the ids of the tool list (`site/tools.ts`): the site is its "building". */
export const SECTION_NAME: Readonly<Record<ToolItemId, string>> = { building: "Site", outline: "Outline", grid: "Grid", cores: "Cores", supports: "Supports" };
const SECTION_WORDS: Readonly<Record<ToolItemId, string>> = { building: "the site", outline: "the outline", grid: "the grid", cores: "the cores", supports: "the supports" };

/** The programme is valid when the mix sums to 100 % and, on an outline, gives apartments (the mix's lines of
 *  `building/model.ts` `readiness`). */
export function programmeOk(b: Pick<BuildingInputs, "types">, p: Pick<Prepared, "contours" | "combos">): boolean {
  const sum = b.types.reduce((s, t) => s + t.share, 0);
  if (Math.abs(sum - 100) > 0.05) return false;
  return !(p.contours.length > 0 && p.combos.length === 0);
}

export type BriefState = {
  /** every Building section set and the programme valid */
  ready: boolean;
  /** the sections not set, in their order */
  missing: ToolItemId[];
  programme: boolean;
  /** how many things are missing: the sections not set, and the programme when it is not valid */
  count: number;
  /** the Building tab's count: sections set of all ("5/5") */
  set: number;
  total: number;
  /** Q2 (T032): the sections drawn but refused, with what a run needs instead */
  refused?: Partial<Record<ToolItemId, string>>;
};

/** Whether the brief is ready (IN88): every Building section set and the programme valid. */
export function briefState(items: readonly ToolItem[], programme: boolean): BriefState {
  const missing = items.filter((i) => !i.done).map((i) => i.id);
  const count = missing.length + (programme ? 0 : 1);
  const refused: Partial<Record<ToolItemId, string>> = {};
  for (const i of items) if (!i.done && i.refused) refused[i.id] = i.refused;
  return { ready: count === 0, missing, programme, count, set: items.length - missing.length, total: items.length, ...(Object.keys(refused).length ? { refused } : {}) };
}

/** "a", "a and b", "a, b and c". */
export const joinAnd = (xs: readonly string[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export type Needs = { words: string; tab: "building" | "mix"; label: "Building" | "Programme" };

/** The sections a run needs: the outline and a core (the generator's own, `building/model.ts` `readiness`) and the
 *  supports (IN144, 2026-12-10: nothing runs without supports). The site and the grid make the brief ready (the
 *  Brief button's tick) but never hold a run back, so a building drawn by hand without a site still runs (IN88). */
export const FLOOR_NEEDS: readonly ToolItemId[] = ["outline", "cores", "supports"];

/** What a run still needs, and the tab that holds it: the outline, the cores or the supports not set (Brief,
 *  Building), else a programme that is not valid (Brief, Programme); null when Floor can run. */
export function needsOf(s: BriefState): Needs | null {
  const missing = s.missing.filter((id) => FLOOR_NEEDS.includes(id));
  // Q2 (T032): a section drawn but refused (an outline too large for the structure model) says what it needs instead
  const refused = missing.filter((id) => s.refused?.[id]);
  const unset = missing.filter((id) => !s.refused?.[id]);
  if (missing.length) {
    const words = [unset.length ? `needs ${joinAnd(unset.map((id) => SECTION_WORDS[id]))}` : "", ...refused.map((id) => s.refused![id]!)].filter(Boolean).join("; ");
    return { words, tab: "building", label: "Building" };
  }
  if (!s.programme) return { words: "needs a valid programme", tab: "mix", label: "Programme" };
  return null;
}

/** The whole reason, as the run button's title says it. */
export const needsTitle = (n: Needs): string => `${n.words}: Brief, ${n.label}`;

/** The Brief button's state line and title. */
export function briefWords(s: BriefState, changed: { version: string; from: string } | null): { line: string; title: string } {
  const what = [...s.missing.map((id) => (s.refused?.[id] ? `a smaller ${SECTION_NAME[id].toLowerCase()} (${s.refused[id]!.replace(/^needs a smaller [a-z]+: /, "")})` : SECTION_WORDS[id])), ...(s.programme ? [] : ["a valid programme"])];
  const line = s.ready ? "ready" : `${s.count} missing`;
  const state = s.ready ? "The brief is ready: every Building section is set and the programme is valid." : `The brief is not ready: ${joinAnd(what)} ${s.count === 1 ? "is" : "are"} missing.`;
  const ch = changed ? ` Building ${changed.version} is changed from ${changed.from}; the design does not use it until Floor runs again.` : "";
  return { line, title: `${state}${ch} Click: open the brief on its Building tab.` };
}

/** A click on the Brief button: a folded panel opens on its Building tab; an open one switches to it and pulses. */
export function briefClick(panelOpen: boolean): { expand: boolean; pulse: boolean; tab: BriefTab } {
  return { expand: !panelOpen, pulse: panelOpen, tab: "building" };
}

/** The tab a project opens on: Building while it has no floor plan yet (a new project starts there), else Programme. */
export const openingTab = (subdivisions: number): BriefTab => (subdivisions === 0 ? "building" : "mix");

/** The version of the building in use when it is a change the design does not use yet (H300: a version not fixed yet,
 *  made from another), with the version it came from; null otherwise. */
export function changedVersion(vs: readonly BuildingVersion[], buildingInUse: string | null | undefined): { version: string; from: string } | null {
  const v = buildingInUse ? vs.find((x) => x.id === buildingInUse) ?? null : null;
  return v && !v.fixed && v.from ? { version: v.id, from: v.from } : null;
}
