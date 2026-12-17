// Options (the project lead, 2026-12-16; before: T022, IN83, R49, H316): the alternatives of what is selected, in the
// second panel on the right (ui/OptionsPanel.tsx), left of the Performance. Nothing selected: the floor plans, in three
// sections of one scroll (Generated, the ranked list of the last Generate; This project, the plans the architect edited
// or an agent proposed; History, the plans used before, newest first). An apartment selected: its interiors (Archive,
// the interiors taken for its shape or a similar one and their mirrors; Generated, the layouts of the Layout Generator,
// a heading shown only while there is one; This project, the architect's edits and the agents' proposals; History,
// where every fill, edit and change is a step and every step an option). Pointing at one
// previews it on the canvas, a click picks it, and only Apply at the panel's foot makes it the design.
// No React here: what Options is about (`subjectOf`), the rows of each section (`generatedRows`, `treeFloorRows`,
// `aptRows`, `aptHistory`), their measures and their order (`floorMeasures`, `sortFloor`, `aptMeasures`, `sortApt`),
// the count on the folded strip (`optionCount`), the chat's chips (`optionChips`).
import type { OptionRef } from "../building/subdivision";
import type { OptionScore } from "../building/ranking";
import type { AptDesigns, DesignRow, SelectionItem, SubdivisionRef } from "./contract";
import { scoreWords } from "../building/ranking";
import { selectedApartment } from "./apartment";
import { versionOf } from "./project";
import type { Tree, TreeNode } from "./tree";

export type Subject = { kind: "floor" } | { kind: "apartment"; apartment: string };
export type FloorSection = "generated" | "project" | "history";
export type AptSection = "archive" | "generated" | "project" | "history";
/** The sections of each list, in their order in the one scroll. */
export const FLOOR_SECTIONS: readonly { id: FloorSection; name: string }[] = [
  { id: "generated", name: "Generated" },
  { id: "project", name: "This project" },
  { id: "history", name: "History" },
];
export const APT_SECTIONS: readonly { id: AptSection; name: string }[] = [
  { id: "archive", name: "Archive" },
  { id: "generated", name: "Generated" },
  { id: "project", name: "This project" },
  { id: "history", name: "History" },
];

/** What Options lists: the selected apartment's interiors while one apartment is selected on a plan with interiors,
 *  else the floor plans. */
export function subjectOf(selection: readonly SelectionItem[], interiorsShown: boolean): Subject {
  const a = interiorsShown ? selectedApartment([...selection]) : null;
  return a ? { kind: "apartment", apartment: a } : { kind: "floor" };
}

/** The count on the panel's folded strip: the floor plans generated (else those used before), or the apartment's
 *  interiors of the archive, of the Layout Generator and of this project (each once). */
export function optionCount(s: Subject, floor: { generated: readonly unknown[]; history: readonly unknown[] }, apt: { archive: readonly { id: string }[]; generated?: readonly { id: string }[]; project: readonly { id: string }[] } | null): number {
  if (s.kind === "floor") return floor.generated.length || floor.history.length;
  return apt ? new Set([...apt.archive, ...(apt.generated ?? []), ...apt.project].map((r) => r.id)).size : 0;
}

// ── floor plans ──

export type FloorRow = {
  /** unique in its section: the option's key (Generated) or the subdivision's id */
  id: string;
  label: string;
  line: string;
  tags: string[];
  /** Generated: the option's place in the generator's list (the canvas shows it by that index) */
  index?: number;
  score?: OptionScore;
  /** a subdivision already made of it (Apply opens it, Apartments and Walls come back at once when it was filled) */
  subdivision?: string | null;
  inUse: boolean;
  at?: string | null;
  /** This project and History: the scores recorded when the plan was taken (studio/variantRecord.ts), where there are any */
  recorded?: { total: number | null; furnishable: number | null; shape: number | null; structure: number | null } | null;
  /** This project and History: how many of its apartments have an interior */
  filled?: { designed: number; apartments: number } | null;
};

/** Generated: the options of the last Generate in their order (the rank once the server ranked them), tagged "in use"
 *  (the subdivision in use was made of it) and "filled before" (a subdivision of it on this building has interiors;
 *  Apply opens that one, Apartments and Walls come back with it). */
export function generatedRows(options: readonly OptionRef[], scores: ReadonlyMap<string, OptionScore>, subs: readonly SubdivisionRef[], version: string | null, current: string | null): FloorRow[] {
  const mine = subs.filter((s) => !version || versionOf(s) === version);
  return options.map((o, i) => {
    const made = mine.filter((s) => s.key === o.key);
    const inUse = made.some((s) => s.id === current);
    const filled = made.find((s) => s.id !== current && (s.accepted ?? 0) > 0) ?? null;
    const tags = [...(inUse ? ["in use"] : []), ...(filled ? ["filled before"] : [])];
    const sub = made.find((s) => s.id === current) ?? filled ?? made[0] ?? null;
    return { id: o.key, label: o.key, line: `option ${i + 1} of ${options.length}`, tags, index: i, score: scores.get(o.key), subdivision: sub?.id ?? null, inUse, at: null };
  });
}

/** Who made a subdivision node of the tree, in words. */
function madeBy(n: TreeNode): string {
  const k = typeof n.by?.kind === "string" ? n.by.kind : "";
  if (k === "generate") return "generated";
  if (k === "walls") return "agent: walls moved";
  if (k === "edit" || k === "outline" || k === "outlines") return "your edit of the outlines";
  return n.words || k || "made";
}

const isOwn = (n: TreeNode): boolean => (typeof n.by?.kind === "string" ? n.by.kind : "generate") !== "generate";

/** This project and History of the floor plans, from the tree of variants (H278): the subdivisions on the building in
 *  use; This project those the architect edited or an agent proposed (not generated), History every one, newest first. */
export function treeFloorRows(tree: Tree | null, building: string | null, current: string | null): { project: FloorRow[]; history: FloorRow[] } {
  if (!tree) return { project: [], history: [] };
  const subs = tree.nodes.filter((n) => n.kind === "subdivision" && (!building || n.building === building));
  const row = (n: TreeNode): FloorRow => ({
    id: n.id,
    label: n.named ? `${n.id} · ${n.name}` : n.id,
    line: [madeBy(n), typeof n.numbers?.key === "string" ? n.numbers.key : null, typeof n.numbers?.designed === "number" && typeof n.numbers?.apartments === "number" ? `${n.numbers.designed} of ${n.numbers.apartments} with an interior` : null].filter(Boolean).join(" · "),
    // the tree marks every variant on the way to the one in use; in use here is only the subdivision in use
    tags: n.id === current ? ["in use"] : (typeof n.numbers?.designed === "number" && n.numbers.designed > 0 ? ["filled before"] : []),
    subdivision: n.id,
    inUse: n.id === current,
    at: n.at ?? null,
    recorded: n.recorded?.scores ? { total: n.recorded.scores.total, furnishable: n.recorded.scores.furnishable, shape: n.recorded.scores.shape, structure: n.recorded.scores.structure } : null,
    filled: typeof n.numbers?.designed === "number" && typeof n.numbers?.apartments === "number" && n.numbers.apartments > 0 ? { designed: n.numbers.designed, apartments: n.numbers.apartments } : null,
  });
  const newest = (a: TreeNode, b: TreeNode) => (b.at ?? "").localeCompare(a.at ?? "");
  return { project: subs.filter(isOwn).sort(newest).map(row), history: [...subs].sort(newest).map(row) };
}

/** The measures a floor plan's row shows and the list sorts by: the rank's total and its three parts. */
export type FloorSort = "rank" | "furnishable" | "shape" | "structure";
export const FLOOR_MEASURES: readonly { key: FloorSort; label: string; title: string }[] = [
  { key: "rank", label: "all", title: "The rank's total: furnishable, shape and structure weighted. Click for the ranked order." },
  { key: "furnishable", label: "furn.", title: "Sort by furnishable: the apartments with an interior in the archive" },
  { key: "shape", label: "shape", title: "Sort by shape" },
  { key: "structure", label: "struct.", title: "Sort by structure" },
];
export type Measure = { key: string; label: string; value: number | null; text: string; title?: string };
const pct100 = (v: number) => String(Math.round(v * 100));

/** A floor plan's measures, each 0 to 1 with the words read beside it: a generated option's scores as the server
 *  ranked them (a structure score still to come has no value yet), a plan of the project's as recorded when it was
 *  taken. A row with neither has none: [] (its row then says how many apartments are filled). */
export function floorMeasures(r: FloorRow): Measure[] {
  const sc = r.score;
  if (sc) {
    const by = Object.fromEntries(scoreWords(sc).map((x) => [x.key, x]));
    return [
      { key: "rank", label: "all", value: sc.total ?? null, text: sc.total != null ? sc.total.toFixed(2) : "-", title: "the rank's total: furnishable, shape and structure weighted" },
      { key: "furnishable", label: "furn.", value: sc.furnishable.available ? sc.furnishable.share : null, text: by.furnishable?.value ?? "-", title: by.furnishable?.title },
      { key: "shape", label: "shape", value: sc.shape.value ?? null, text: by.shape?.value ?? "-", title: by.shape?.title },
      { key: "structure", label: "struct.", value: sc.structure.state === "done" ? sc.structure.value : null, text: by.structure?.value ?? "-", title: by.structure?.title },
    ];
  }
  const rec = r.recorded;
  if (rec && [rec.total, rec.furnishable, rec.shape, rec.structure].some((v) => typeof v === "number"))
    return [
      { key: "rank", label: "all", value: rec.total, text: rec.total != null ? rec.total.toFixed(2) : "-", title: "the rank's total when this floor plan was taken" },
      { key: "furnishable", label: "furn.", value: rec.furnishable, text: rec.furnishable != null ? pct100(rec.furnishable) : "-", title: "furnishable when it was taken, of 100" },
      { key: "shape", label: "shape", value: rec.shape, text: rec.shape != null ? pct100(rec.shape) : "-", title: "shape when it was taken, of 100" },
      { key: "structure", label: "struct.", value: rec.structure, text: rec.structure != null ? pct100(rec.structure) : "-", title: "structure when it was taken, of 100" },
    ];
  return [];
}

/** The rows sorted by a measure, the highest first, those without a value last; "rank" leaves the order they came in
 *  (the ranked order of Generated, newest first elsewhere). */
export function sortFloor(rows: readonly FloorRow[], by: FloorSort): FloorRow[] {
  if (by === "rank") return [...rows];
  const v = (r: FloorRow): number => floorMeasures(r).find((m) => m.key === by)?.value ?? -1;
  return rows.map((r, i) => ({ r, i, v: v(r) })).sort((a, b) => b.v - a.v || a.i - b.i).map((x) => x.r);
}

// ── an apartment's interiors ──

export type AptRow = {
  /** the design's id ("J7/F1-04/A") */
  id: string;
  label: string;
  line: string;
  tags: string[];
  inUse: boolean;
  /** it can be drawn on its apartment now (the canvas previews it) */
  drawable: boolean;
  /** why it cannot be used now, or null */
  why: string | null;
  mirrored: boolean;
  score: number | null;
  /** the share of its floor in daylight and the share of its floor that is rooms, not hall (0 to 1; the measures the
   *  design was stored with), null where they were not measured */
  daylight: number | null;
  efficiency: number | null;
  /** the criteria check: lines not met (0: all met), null never checked */
  unmet: number | null;
  at?: string | null;
  /** a history step's dot: the step in use now */
  now?: boolean;
};

const drawable = (d: AptDesigns | undefined, r: DesignRow): boolean => r.fits !== false && !r.why && (d?.accepted === r.id ? !!d?.drawing : !!d?.proposals?.some((p) => p.id === r.id && !!p.drawing));

/** Whether a design came from the archive (or was reused from another subdivision by a fill): an archive job's plan. */
export const fromArchive = (r: DesignRow): boolean => r.kind === "archive" || r.source?.kind === "archive" || r.source?.kind === "stretched";
/** Whether a design is a layout of the Layout Generator (a fill placed or offered it): it has its own section. */
export const fromGenerator = (r: DesignRow): boolean => r.source?.kind === "generated";

function aptRow(d: AptDesigns | undefined, r: DesignRow): AptRow {
  const src = r.source;
  const mirrored = !!src?.mirrored;
  // where it comes from, in the words of its source: an archive interior as drawn (own shape, similar shape), one
  // stretched to this outline, a layout of the Layout Generator, a design of this project
  const generated = src?.kind === "generated";
  const fit = generated ? "generated" : src?.fit === "shape" ? "own shape" : src?.fit === "stretched" ? "stretched" : src?.fit ? "similar shape" : null;
  const where = generated ? "Layout Generator" : src?.kind === "archive" || src?.kind === "stretched" ? "archive" : src?.kind === "project" ? `this project${src.subdivision ? `, ${src.subdivision}` : ""}` : null;
  const who = r.kind === "edit" ? "your edit" : r.kind === "archive" ? (r.title ?? "the fill") : r.agent?.name ? `agent ${r.agent.name}` : r.title ?? r.job;
  const inUse = !!r.accepted || d?.accepted === r.id;
  const tags = [...(inUse ? ["in use"] : []), ...((r.accepted_before?.length ?? 0) > 0 && !inUse ? ["used before"] : []), ...(mirrored ? ["mirrored"] : [])];
  return {
    id: r.id,
    label: r.variant || r.id,
    line: [fit, where, who].filter(Boolean).join(" · "),
    tags,
    inUse,
    drawable: drawable(d, r),
    why: r.fits === false ? r.why ?? "drawn for another outline" : r.why ?? null,
    mirrored,
    score: typeof r.furniture_score === "number" ? r.furniture_score : null,
    ...measured(r),
  };
}

const share = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, 1 - v)) : null);
/** What a design's row carries of its stored measures: the floor in daylight (1 less the dark share), the floor that
 *  is rooms (1 less the hall's share), the criteria lines it does not meet. */
const measured = (r: DesignRow | undefined): Pick<AptRow, "daylight" | "efficiency" | "unmet"> => ({ daylight: share(r?.dark_share), efficiency: share(r?.hall_share), unmet: Array.isArray(r?.unmet) ? r.unmet.length : null });

/** The measures an interior's card shows and its section sorts by, as the Archive names them. */
export type AptSort = "furnishability" | "daylight" | "efficiency";
export const APT_MEASURES: readonly { key: AptSort; label: string; short: string; title: string }[] = [
  { key: "furnishability", label: "Furnishability", short: "furn.", title: "Sort by furnishability: the furniture score, 0 to 100" },
  { key: "daylight", label: "Daylight", short: "daylight", title: "Sort by daylight: the share of the floor in daylight" },
  { key: "efficiency", label: "Efficiency", short: "effic.", title: "Sort by efficiency: the share of the floor that is rooms, not hall" },
];
const pc = (v: number) => `${Math.round(v * 100)} %`;

/** An interior's measures, each 0 to 1 (longer is better on every line) with the words read beside it. */
export function aptMeasures(r: AptRow): Measure[] {
  return [
    { key: "furnishability", label: "Furnishability", value: r.score !== null ? Math.max(0, Math.min(1, r.score / 100)) : null, text: r.score !== null ? `${Math.round(r.score)} / 100` : "-", title: "the furniture score of its rooms, 0 to 100" },
    { key: "daylight", label: "Daylight", value: r.daylight, text: r.daylight !== null ? `${pc(r.daylight)} daylit` : "-", title: "the share of its floor within reach of daylight" },
    { key: "efficiency", label: "Efficiency", value: r.efficiency, text: r.efficiency !== null ? `${pc(r.efficiency)} rooms` : "-", title: "the share of its floor that is rooms, not hall" },
  ];
}

/** The cards of one section sorted by a measure: the design in use first, then the highest first, those without a
 *  value last; a history keeps its steps in their order of time (`keep`). */
export function sortApt(rows: readonly AptRow[], by: AptSort, keep = false): AptRow[] {
  if (keep) return [...rows];
  const v = (r: AptRow): number => aptMeasures(r).find((m) => m.key === by)?.value ?? -1;
  return rows.map((r, i) => ({ r, i, v: v(r) })).sort((a, b) => Number(b.r.inUse) - Number(a.r.inUse) || b.v - a.v || a.i - b.i).map((x) => x.r);
}

/** Archive: the interiors the fills took for this apartment's shape or a similar one (from the archive or reused from
 *  another subdivision), mirrors included; Generated: the layouts of the Layout Generator the fills placed or offered;
 *  This project: the architect's edits and the agents' proposals for it. Every design is in one of the three. In use
 *  first, then by furnishability. */
export function aptRows(d: AptDesigns | undefined, tab: "archive" | "generated" | "project"): AptRow[] {
  const of = (r: DesignRow): "archive" | "generated" | "project" => (fromGenerator(r) ? "generated" : fromArchive(r) ? "archive" : "project");
  const rows = (d?.designs ?? []).filter((r) => of(r) === tab).map((r) => aptRow(d, r));
  return rows.sort((a, b) => Number(b.inUse) - Number(a.inUse) || (b.score ?? -1) - (a.score ?? -1));
}

/** History: the apartment's steps, newest on top, from the tree's interiors variants of the subdivision in use and those
 *  it came from (`lineage`): each fill, each edit by the architect, each change by an agent that gave the apartment another
 *  design is a step; the newest is the design in use now. Every step is an option (Apply adds a new step). */
export function aptHistory(tree: Tree | null, d: AptDesigns | undefined, apartment: string, lineage: readonly string[]): AptRow[] {
  if (!tree) return [];
  const subs = new Set(lineage);
  const nodes = tree.nodes.filter((n) => n.kind === "interiors" && !!n.subdivision && subs.has(n.subdivision) && !!n.designs?.[apartment]).sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  const steps: { n: TreeNode; design: string }[] = [];
  for (const n of nodes) {
    const design = n.designs![apartment];
    if (!steps.length || steps[steps.length - 1].design !== design) steps.push({ n, design });
  }
  const inUse = d?.accepted ?? null;
  const rows = steps.reverse().map(({ n, design }, i): AptRow => {
    const r = d?.designs?.find((x) => x.id === design);
    const byKind = typeof n.by?.kind === "string" ? n.by.kind : "";
    const who = byKind === "fill" ? `fill ${typeof n.by?.ref === "string" ? n.by.ref : ""}`.trim() : byKind === "accept" && n.by?.job_kind === "edit" ? "your edit" : byKind === "carried" ? `carried from ${String(n.by?.from ?? "")}` : n.words || byKind || "change";
    const now = i === 0 && design === inUse;
    return {
      id: design,
      label: now ? "Now" : design,
      line: `${who} · ${design}`,
      tags: now ? ["in use"] : [],
      inUse: design === inUse,
      drawable: r ? drawable(d, r) : false,
      why: r ? (r.fits === false ? r.why ?? "drawn for another outline" : r.why ?? null) : "not listed for this outline",
      mirrored: !!r?.source?.mirrored,
      score: typeof r?.furniture_score === "number" ? r.furniture_score : null,
      ...measured(r),
      at: n.at ?? null,
      now,
    };
  });
  return rows;
}

/** The subdivision in use and those it came from (`from`, an edit of the outlines or moved walls), newest first. */
export function lineageOf(subs: readonly Pick<SubdivisionRef, "id" | "from">[], id: string | null): string[] {
  const out: string[] = [];
  let at = id;
  while (at && !out.includes(at)) {
    out.push(at);
    at = subs.find((s) => s.id === at)?.from ?? null;
  }
  return out;
}

// ── the chat's context chips show what Options has selected ──

export type OptionChip = { key: string; kind: "part"; label: string; title: string; part: string; partKey: string; words: string };

/** The chips of Options while its panel is open (IN83: the chat's context chips show what Options has selected): what
 *  the list is about and the option previewed or picked; the studio agent reads their words with the next message
 *  (`context.parts`). A cross leaves one out of that message, as any part's chip. */
export function optionChips(open: boolean, subject: Subject, pick: { label: string } | null, picked = false): OptionChip[] {
  if (!open) return [];
  const what = subject.kind === "floor" ? "Floor plans" : `Options ${subject.apartment}`;
  const list = subject.kind === "floor" ? "the floor plan options of the building in use" : `the interior options of apartment ${subject.apartment}`;
  const out: OptionChip[] = [{ key: "part:options:list", kind: "part", label: what, title: `Options is open on ${list}`, part: "options", partKey: "list", words: `The architect has Options open on ${list}.` }];
  if (pick) out.push({ key: "part:options:pick", kind: "part", label: pick.label.replace(/^floor plan /, "plan "), title: `${picked ? "Picked" : "Previewed"} in Options, not applied: ${pick.label}`, part: "options", partKey: "pick", words: `They ${picked ? "picked" : "preview"} ${pick.label} in Options; it is shown on the canvas as a preview and is not the design in use.` });
  return out;
}
