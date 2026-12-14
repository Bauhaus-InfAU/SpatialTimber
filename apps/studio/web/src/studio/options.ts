// Options (T022, IN83, R49; H316): the alternatives of what is selected, reachable at any time from a button at the top
// left of the plan that rolls out into a list over the plan's left third. Nothing selected: the floor plans (Generated,
// the ranked list of the last Generate; This project, the plans the architect edited or an agent proposed; History, the plans
// used before, newest first). An apartment selected: its interiors (Archive, the interiors taken for its shape or a
// similar one and their mirrors; This project, the architect's edits and the agents' proposals; History, a timeline where every
// fill, edit and change is a step and every step an option). Hover or the arrow keys preview on the canvas, Use this or
// Enter takes it, Esc goes back. With the chat open too, Options keeps the left third at full height and the chat moves
// into the space to its right; below about 900 px of plan, opening one rolls the other in (`sideBySide`).
// No React here: what Options is about (`subjectOf`), the button's words (`buttonWords`), the rows of each tab
// (`generatedRows`, `treeFloorRows`, `aptRows`, `aptHistory`), the keys (`keyStep`), the layout with the chat.
import type { OptionRef } from "../building/subdivision";
import type { OptionScore } from "../building/ranking";
import type { AptDesigns, DesignRow, SelectionItem, SubdivisionRef } from "./contract";
import { selectedApartment } from "./apartment";
import { versionOf } from "./project";
import type { Tree, TreeNode } from "./tree";

export type Subject = { kind: "floor" } | { kind: "apartment"; apartment: string };
export type FloorTab = "generated" | "project" | "history";
export type AptTab = "archive" | "project" | "history";
export type Tab = FloorTab | AptTab;
export const FLOOR_TABS: readonly { id: FloorTab; name: string }[] = [
  { id: "generated", name: "Generated" },
  { id: "project", name: "This project" },
  { id: "history", name: "History" },
];
export const APT_TABS: readonly { id: AptTab; name: string }[] = [
  { id: "archive", name: "Archive" },
  { id: "project", name: "This project" },
  { id: "history", name: "History" },
];

/** What Options lists: the selected apartment's interiors while one apartment is selected on a plan with interiors,
 *  else the floor plans. */
export function subjectOf(selection: readonly SelectionItem[], interiorsShown: boolean): Subject {
  const a = interiorsShown ? selectedApartment([...selection]) : null;
  return a ? { kind: "apartment", apartment: a } : { kind: "floor" };
}

/** The button's words: "Options · Floor plans · 125", "Options · F1-04 · 5". */
export const buttonWords = (s: Subject, n: number): string => `Options · ${s.kind === "floor" ? "Floor plans" : s.apartment} · ${n}`;

// ── floor plans ──

export type FloorRow = {
  /** unique in its tab: the option's key (Generated) or the subdivision's id */
  id: string;
  label: string;
  line: string;
  tags: string[];
  /** Generated: the option's place in the generator's list (the canvas shows it by that index) */
  index?: number;
  score?: OptionScore;
  /** a subdivision already made of it (Use this opens it, Apartments and Walls come back at once when it was filled) */
  subdivision?: string | null;
  inUse: boolean;
  at?: string | null;
};

/** Generated: the options of the last Generate in their order (the rank once the server ranked them), tagged "in use"
 *  (the subdivision in use was made of it) and "filled before" (a subdivision of it on this building has interiors). */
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
  });
  const newest = (a: TreeNode, b: TreeNode) => (b.at ?? "").localeCompare(a.at ?? "");
  return { project: subs.filter(isOwn).sort(newest).map(row), history: [...subs].sort(newest).map(row) };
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
  at?: string | null;
  /** a history step's dot: the step in use now */
  now?: boolean;
};

const drawable = (d: AptDesigns | undefined, r: DesignRow): boolean => r.fits !== false && !r.why && (d?.accepted === r.id ? !!d?.drawing : !!d?.proposals?.some((p) => p.id === r.id && !!p.drawing));

/** Whether a design came from the archive (or was reused from another subdivision by a fill): an archive job's plan. */
export const fromArchive = (r: DesignRow): boolean => r.kind === "archive" || r.source?.kind === "archive" || r.source?.kind === "stretched";

function aptRow(d: AptDesigns | undefined, r: DesignRow): AptRow {
  const src = r.source;
  const mirrored = !!src?.mirrored;
  const fit = src?.fit === "shape" ? "own shape" : src?.fit === "stretched" ? "stretched" : src?.fit ? "similar shape" : null;
  const where = src?.kind === "archive" || src?.kind === "stretched" ? "archive" : src?.kind === "project" ? `this project${src.subdivision ? `, ${src.subdivision}` : ""}` : null;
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
  };
}

/** Archive: the interiors the fills took for this apartment's shape or a similar one (from the archive or reused from
 *  another subdivision), mirrors included; This project: the architect's edits and the agents' proposals for it. In use first,
 *  then by furnishability. */
export function aptRows(d: AptDesigns | undefined, tab: "archive" | "project"): AptRow[] {
  const rows = (d?.designs ?? []).filter((r) => (tab === "archive" ? fromArchive(r) : !fromArchive(r))).map((r) => aptRow(d, r));
  return rows.sort((a, b) => Number(b.inUse) - Number(a.inUse) || (b.score ?? -1) - (a.score ?? -1));
}

/** History: the apartment's steps, newest on top, from the tree's interiors variants of the subdivision in use and those
 *  it came from (`lineage`): each fill, each edit by the architect, each change by an agent that gave the apartment another
 *  design is a step; the newest is the design in use now. Every step is an option (Use this adds a new step). */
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
      at: n.at ?? null,
      now,
    };
  });
  return rows;
}

// ── the keys ──

/** The row previewed after an arrow key: down to the next, up to the one before, held at the ends; from none the first
 *  (down) or the last (up). */
export function keyStep(n: number, at: number | null, key: "ArrowDown" | "ArrowUp"): number | null {
  if (n <= 0) return null;
  if (at === null) return key === "ArrowDown" ? 0 : n - 1;
  return key === "ArrowDown" ? Math.min(n - 1, at + 1) : Math.max(0, at - 1);
}

// ── Options and the chat side by side ──

/** Below this plan width the two do not fit side by side: opening one rolls the other in. */
export const NARROW_PLAN = 900;
/** The gap at the plan's edges and between the two. */
export const GAP = 14;

/** The width of the Options list: a third of the plan (at least 340 px, at most 560 px). */
export const panelWidth = (plan: number): number => Math.round(Math.max(340, Math.min(560, plan / 3)));

export type SideBySide = { options: boolean; chat: boolean; chatLeft: number | null };

/** Where the chat stands with Options open (IN83): Options keeps the left third at full height and the chat bar and its
 *  history move into the space to its right (left edge = the panel's right edge plus the gap); closed Options gives the
 *  chat its full width back. Below `NARROW_PLAN` the one opened last stays open and the other rolls in. */
export function sideBySide(plan: number, optionsOpen: boolean, chatOpen: boolean, last: "options" | "chat"): SideBySide {
  if (optionsOpen && chatOpen && plan < NARROW_PLAN) return last === "options" ? { options: true, chat: false, chatLeft: GAP + panelWidth(plan) + GAP } : { options: false, chat: true, chatLeft: null };
  return { options: optionsOpen, chat: chatOpen, chatLeft: optionsOpen ? GAP + panelWidth(plan) + GAP : null };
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

/** The chips of Options while it is open (IN83: the chat's context chips show what Options has selected): what the list
 *  is about and the option previewed; the studio agent reads their words with the next message (`context.parts`). A
 *  cross leaves one out of that message, as any part's chip. */
export function optionChips(open: boolean, subject: Subject, tab: string | null, pick: { label: string } | null): OptionChip[] {
  if (!open) return [];
  const what = subject.kind === "floor" ? "Floor plans" : `Options ${subject.apartment}`;
  const list = subject.kind === "floor" ? `the floor plan options of the building in use${tab ? ` (${tab})` : ""}` : `the interior options of apartment ${subject.apartment}${tab ? ` (${tab})` : ""}`;
  const out: OptionChip[] = [{ key: "part:options:list", kind: "part", label: what, title: `Options is open on ${list}`, part: "options", partKey: "list", words: `The architect has Options open on ${list}.` }];
  if (pick) out.push({ key: "part:options:pick", kind: "part", label: pick.label.replace(/^floor plan /, "plan "), title: `Previewed in Options, not in use: ${pick.label}`, part: "options", partKey: "pick", words: `They preview ${pick.label} on the canvas; it is not in use.` });
  return out;
}
