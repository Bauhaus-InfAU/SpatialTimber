// The one-button pipeline (T028, H341; IN104 to IN108; the approved proposal H337 v3, sections 02 to 04): the three
// steps (Floor, Apartments, Walls) are settings plus status, and one Run button runs whatever is out of date to the end.
// No React here: the settings and their defaults (the server's `stc_studio.pipeline`, the same shape), the
// Floor mixer (three borders over four goals), the re-sort of the kept floor plans by the shares without generating
// (`rankFloor`, program fit min-max over the options), why each step is out of date (`reasonsOf`), each step's state
// (`stepStates`), what a press runs (`planRun`, with "stop after"), the button's words and the preview (`runButton`,
// `previewWords`), and the time ranges measured in H337 (`timeOf`).
import type { Step } from "./steps";
import type { BuildingInputs } from "../building/model";
import { canon } from "./chain";
import { POOL, mixOf as checkMix, nameOf, sameMix } from "./criteria";
import type { Mix, MixItem } from "./criteria";
import { textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { BRIEF2 } from "../texts/brief2";
import { COMMON } from "../texts/common";
import { FRAME } from "../texts/frame";
import { nameSaid } from "../texts/titles";

/** the frame's texts in the language shown now (read where a sentence is worded, never kept) */
const tx = () => textsIn(FRAME);
export type { Mix, MixItem } from "./criteria";
export { sameMix } from "./criteria";

// ── the settings ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Floor's four goals before H364 (an older file's `shares`, IN105): read as a mix in this order. */
export type Goal = "furnishable" | "shape" | "structure" | "program";
export const GOALS: readonly Goal[] = ["furnishable", "shape", "structure", "program"];
export type Shares = Record<Goal, number>;
export type Place = "missing" | "unlocked";
/** Where Apartments takes its candidates from (H364, the architect on v48: a choice of several, not a switch): the archive as
 *  drawn (mirrored ones included), the archive stretched to the outline (H346; they top up an apartment with fewer than
 *  3 complying as drawn), this project's own designs (by hand or by an agent), and (G3) the layout generator for the
 *  apartments none of the others fills (off until it is ticked). */
export type Source = "archive" | "stretched" | "project" | "generated";
export const SOURCES: readonly Source[] = ["archive", "stretched", "project", "generated"];
/** The sources a project starts with (G3: the layout generator is not among them). */
export const SOURCES_DEFAULT: readonly Source[] = ["archive", "stretched", "project"];
/** Each source's name and line, in the language shown when they are read (texts/frame.ts). */
const sourceWords = (id: Source) => ({ get name() { return tx().sourceName(id); }, get line() { return tx().sourceLine(id); } });
export const SOURCE_WORDS: Readonly<Record<Source, { name: string; line: string }>> = { archive: sourceWords("archive"), stretched: sourceWords("stretched"), project: sourceWords("project"), generated: sourceWords("generated") };
/** G3: the layout generator's two numbers (the server's `pipeline.GENERATOR_DEFAULTS`, `TRIES_MAX`, `COLLECT_MAX`):
 *  "Most tries per apartment" and "Layouts to collect" (stop at that many complying ones). */
export type Generator = { tries: number; collect: number };
export const GENERATOR_DEFAULTS: Readonly<Generator> = { tries: 5, collect: 1 };
export const TRIES_MAX = 50;
export const COLLECT_MAX = 10;
/** Exactly the server's shape (`stc_studio.pipeline`; H364: each mixer a list of chosen criteria). Floor's `sameFloors`
 *  ("Same plan on every floor", off by default): the apartment mix engine plans one floor and repeats it on every
 *  storey; unlike the mix it changes the floor plans themselves, so a change of it always generates again. */
export type PipelineSettings = {
  floor: { mix: Mix; sameFloors: boolean };
  apartments: { mix: Mix; sources: Source[]; place: Place; generator: Generator };
  walls: { tolerance: number };
};
export const DEFAULT_PIPELINE: PipelineSettings = {
  floor: { mix: [{ id: "furnishable", share: 60 }, { id: "shape", share: 25 }, { id: "structure", share: 15 }, { id: "program", share: 0 }], sameFloors: false },
  apartments: { mix: [{ id: "shafts", share: 50 }, { id: "stability", share: 50 }], sources: [...SOURCES_DEFAULT], place: "missing", generator: { ...GENERATOR_DEFAULTS } },
  walls: { tolerance: 5 },
};
export const TOLERANCE_MAX = 20;
/** The fill's scope for each choice of "Place" (`fill.scope_of`). */
export const SCOPE_OF_PLACE: Readonly<Record<Place, "empty" | "unlocked">> = { missing: "empty", unlocked: "unlocked" };
/** The weighted search is built (H351; its structural goal is stability since H363, IN129; H364 weighs the chosen
 *  criteria): a run weighs the mix of Apartments' card. */
export const WEIGHTED_SEARCH_READY = true;

const whole = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** Floor's mix of an older answer's four shares (null when they are not four whole shares summing to 100). */
export function mixOfShares(sh: unknown): MixItem[] | null {
  if (!sh || typeof sh !== "object") return null;
  const got = GOALS.map((g) => whole((sh as Record<string, unknown>)[g], 0, 100));
  if (!got.every((x) => x !== null) || got.reduce((a, b) => a + (b as number), 0) !== 100) return null;
  return GOALS.map((g, i) => ({ id: g, share: got[i] as number }));
}

/** Apartments' part of an answer, an older one read as the server reads it (the shafts' share, or the other share
 *  named instead; the source switch). Null parts stay at their default. */
function aptOf(ap: Record<string, unknown>, out: PipelineSettings["apartments"]): void {
  const m = checkMix("apartments", ap.mix);
  if (m) out.mix = m;
  else if (ap.mix === undefined) {
    const s = whole(ap.shafts, 0, 100);
    const other = ap.shafts === undefined ? whole(ap.stability ?? ap.walls, 0, 100) : null;
    const n = s !== null ? s : other !== null ? 100 - other : null;
    if (n !== null) out.mix = [{ id: "shafts", share: n }, { id: "stability", share: 100 - n }];
  }
  if (ap.place === "missing" || ap.place === "unlocked") out.place = ap.place;
  if (Array.isArray(ap.sources)) {
    const src = SOURCES.filter((x) => (ap.sources as unknown[]).includes(x));
    if (src.length) out.sources = src;
  } else if (ap.source === "archive") out.sources = ["archive", "project"];
  else if (ap.source === "stretched") out.sources = [...SOURCES_DEFAULT];
  const g = ap.generator as Record<string, unknown> | undefined;
  if (g && typeof g === "object") {
    const t = whole(g.tries, 1, TRIES_MAX);
    const c = whole(g.collect, 1, COLLECT_MAX);
    out.generator = { tries: t ?? GENERATOR_DEFAULTS.tries, collect: c ?? GENERATOR_DEFAULTS.collect };
  }
}

/** The settings from the server's answer: every value checked, a bad or missing part at its default (the server refuses
 *  bad values, so this only guards against an older or broken answer). */
export function pipelineOf(raw: unknown): PipelineSettings {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: PipelineSettings = JSON.parse(JSON.stringify(DEFAULT_PIPELINE));
  const fl = r.floor as { mix?: unknown; shares?: unknown; sameFloors?: unknown } | undefined;
  if (fl && typeof fl === "object") {
    const m = checkMix("floor", fl.mix) ?? (fl.mix === undefined ? mixOfShares(fl.shares) : null);
    if (m) out.floor.mix = m;
    // an answer without it (an older file or server) reads as off
    out.floor.sameFloors = fl.sameFloors === true;
  }
  const ap = r.apartments as Record<string, unknown> | undefined;
  if (ap && typeof ap === "object") aptOf(ap, out.apartments);
  const t = whole((r.walls as Record<string, unknown> | undefined)?.tolerance, 0, TOLERANCE_MAX);
  if (t !== null) out.walls.tolerance = t;
  return out;
}

/** Apartments' settings of a fill's stamp (`made.apartments.settings`, older ones read as the server reads them). */
export const aptSettingsOf = (raw: unknown): PipelineSettings["apartments"] => pipelineOf({ apartments: raw }).apartments;

/** Two settings of Apartments do the same (mix, sources, place; the generator's numbers only while it is a source). */
export const sameApt = (a: PipelineSettings["apartments"], b: PipelineSettings["apartments"]): boolean =>
  sameMix(a.mix, b.mix) && a.place === b.place && a.sources.length === b.sources.length && a.sources.every((x) => b.sources.includes(x)) &&
  (!a.sources.includes("generated") || (a.generator.tries === b.generator.tries && a.generator.collect === b.generator.collect));

// ── the mixer: one bar, N parts that add up to 100, a border between each two (Floor and Apartments; H364: their parts
// are the criteria each card chose) ──────────────────────────────────────────────────────────────────────────────────

/** The borders (cumulative shares) of a bar of parts: one fewer than the parts. */
export function mixBorders(parts: readonly number[]): number[] {
  const out: number[] = [];
  let acc = 0;
  for (let k = 0; k < parts.length - 1; k++) out.push((acc += parts[k]));
  return out;
}

/** Border `i` moved to `to` (per cent of the bar), held between its neighbours and put on the bar's step (whole numbers
 *  for Floor, 5 for Apartments); the parts on both sides of it change, the others stay. */
export function mixMove(parts: readonly number[], i: number, to: number, step = 1): number[] {
  const c = mixBorders(parts);
  const lo = i === 0 ? 0 : c[i - 1];
  const hi = i === c.length - 1 ? 100 : c[i + 1];
  const p = Math.max(lo, Math.min(hi, Math.round(to / step) * step));
  const d = p - c[i];
  const out = [...parts];
  out[i] += d;
  out[i + 1] -= d;
  return out;
}

/** A key on border `i`: arrows by the small step, with Shift by the big one (left and down lower it), Home and End to the
 *  ends. Null: not a key of the mixer. */
export function mixKey(parts: readonly number[], i: number, key: string, shift: boolean, small = 1, big = 5): number[] | null {
  const by = shift ? big : small;
  const c = mixBorders(parts)[i];
  if (key === "ArrowLeft" || key === "ArrowDown") return mixMove(parts, i, c - by, small);
  if (key === "ArrowRight" || key === "ArrowUp") return mixMove(parts, i, c + by, small);
  if (key === "Home") return mixMove(parts, i, 0, small);
  if (key === "End") return mixMove(parts, i, 100, small);
  return null;
}

/** The border nearest a point of the bar (per cent); on a tie (borders on top of each other) the one the drag goes
 *  towards: left the first, right the last of them (`dir` -1 or 1, 0 before the pointer moved: null). */
export function mixNearest(parts: readonly number[], at: number, dir: -1 | 0 | 1): number | null {
  const c = mixBorders(parts);
  if (!c.length) return null;
  const best = Math.min(...c.map((v) => Math.abs(v - at)));
  const tied = c.map((_, k) => k).filter((k) => Math.abs(Math.abs(c[k] - at) - best) < 1e-9);
  if (tied.length === 1) return tied[0];
  if (dir === 0) return null;
  return dir < 0 ? tied[0] : tied[tied.length - 1];
}

/** Apartments' bar on steps of 5 (H352). */
export const APT_MIX_STEP = 5;

// ── Floor: the kept floor plans re-sorted by the mix, without generating ────────────────────────────────────────────

/** One floor plan as the ranking knows it: its scores from the server (0 to 1, null while missing; H364: facade per
 *  apartment, two-sided apartments and the circulation's raw share too), her penalty points (lower is better), her
 *  place in the generator's order (the last tie-break), and IN111's order: a floor plan that cuts through a locked
 *  apartment (`cut`) after every one that keeps them, then one with an apartment no interior can satisfy
 *  (`impossible`), as the server's `ranking.rank`. */
export type FloorRow = {
  key: string;
  furnishable: number | null;
  shape: number | null;
  structure: number | null;
  her: number | null;
  order: number;
  facade?: number | null;
  two_sided?: number | null;
  circulation?: number | null;
  cut?: boolean;
  impossible?: boolean;
  /** the regulation flow (server `ranking.sizes_of`; only while the criteria limit the living area): the apartments
   *  outside the area range of their type in the apartment mix; a floor plan with fewer comes first */
  outside?: number;
};
export type FloorPoints = { key: string; total: number | null; parts: Record<string, number | null>; scores: Record<string, number | null> };

/** Program fit from her penalty points, scaled over the options: the fewest points 1, the most 0 (all equal: 1). */
export function programFit(rows: readonly FloorRow[]): Map<string, number | null> {
  return scaledLow(rows, (r) => r.her);
}

/** A value where lower is better, scaled over the options: the lowest 1, the highest 0 (all equal: 1; none: null). */
function scaledLow(rows: readonly FloorRow[], val: (r: FloorRow) => number | null | undefined): Map<string, number | null> {
  const ok = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);
  const hs = rows.map(val).filter(ok);
  const lo = Math.min(...hs);
  const hi = Math.max(...hs);
  return new Map(rows.map((r) => {
    const v = val(r);
    return [r.key, ok(v) ? (hi > lo ? (hi - v) / (hi - lo) : 1) : null];
  }));
}

/** Points from 0 to 100: each share times its criterion's score, added; when a score is still missing (the structure
 *  while it is computed) the shares of the scores there are count as the whole (the server's weighted mean). `parts` are
 *  each criterion's points (its influence), null for a missing score. `scaled`: the scores scaled over the options
 *  (program fit, lean circulation). */
export function pointsOf(r: FloorRow, mix: Mix, scaled: { program: number | null; circulation?: number | null } | number | null): FloorPoints {
  const sc = typeof scaled === "object" && scaled !== null ? scaled : { program: scaled, circulation: null };
  const scores: Record<string, number | null> = {
    furnishable: r.furnishable, shape: r.shape, structure: r.structure, program: sc.program,
    facade: r.facade ?? null, two_sided: r.two_sided ?? null, circulation: sc.circulation ?? null,
  };
  const parts: Record<string, number | null> = {};
  let have = 0;
  let sum = 0;
  for (const { id, share } of mix) {
    const v = scores[id] ?? null;
    parts[id] = v === null ? null : share * v;
    if (v !== null && share > 0) {
      have += share;
      sum += share * v;
    }
  }
  return { key: r.key, total: have > 0 ? (sum * 100) / have : null, parts, scores };
}

/** The floor plans in order by the mix: IN111 first (a floor plan cutting a locked apartment last, then one with an
 *  impossible apartment), then the fewest apartments outside their type's area range (`outside`, the regulation flow;
 *  absent: none), then the most points (none last), then her points (fewer first), then her order; the points of each. */
export function rankFloor(rows: readonly FloorRow[], mix: Mix): { order: string[]; points: Map<string, FloorPoints> } {
  const fit = programFit(rows);
  const lean = mix.some((x) => x.id === "circulation") ? scaledLow(rows, (r) => r.circulation) : new Map<string, number | null>();
  const points = new Map(rows.map((r) => [r.key, pointsOf(r, mix, { program: fit.get(r.key) ?? null, circulation: lean.get(r.key) ?? null })]));
  const sorted = [...rows].sort((a, b) => {
    if (!!a.cut !== !!b.cut) return a.cut ? 1 : -1;
    if (!!a.impossible !== !!b.impossible) return a.impossible ? 1 : -1;
    if ((a.outside ?? 0) !== (b.outside ?? 0)) return (a.outside ?? 0) - (b.outside ?? 0);
    const ta = points.get(a.key)!.total;
    const tb = points.get(b.key)!.total;
    if ((ta === null) !== (tb === null)) return ta === null ? 1 : -1;
    if (ta !== null && tb !== null && Math.abs(ta - tb) > 1e-9) return tb - ta;
    const ha = a.her ?? Infinity;
    const hb = b.her ?? Infinity;
    if (ha !== hb) return ha - hb;
    return a.order - b.order;
  });
  return { order: sorted.map((r) => r.key), points };
}

/** "decided by Furnishable (+4.6 points over S6)": the criterion that gives the first floor plan its largest lead over
 *  the second; null with fewer than two or no lead. */
export function decidedBy(points: Map<string, FloorPoints>, order: readonly string[], names: (key: string) => string = (k) => k): (Decided & { words: string }) | null {
  if (order.length < 2) return null;
  const a = points.get(order[0]);
  const b = points.get(order[1]);
  if (!a || !b) return null;
  let best: { goal: string; lead: number } | null = null;
  for (const g of Object.keys(a.parts)) {
    const pa = a.parts[g];
    const pb = b.parts[g];
    if (pa === null || pb === null || pb === undefined) continue;
    const lead = pa - pb;
    if (lead > 1e-9 && (!best || lead > best.lead)) best = { goal: g, lead };
  }
  if (!best) return null;
  // a lead under 0.1 points keeps its size readable ("+0.04", "+<0.01") instead of "+0.0" (texts/frame.ts)
  const d: Decided = { ...best, over: names(order[1]) };
  return { ...d, words: decidedWords(d) };
}

/** What decided the first floor plan over the second, as the project's record keeps it (`made.floor.decided`): the
 *  criterion's id in the pool, its lead in points and the floor plan it leads over. No words: the sentence is worded
 *  where it is shown, in the language shown then (`decidedWords`). */
export type Decided = { goal: string; lead: number; over: string };

/** The record of what `decidedBy` found (null for nothing). */
export const decidedRecord = (d: Decided | null | undefined): Decided | null => (d ? { goal: d.goal, lead: d.lead, over: d.over } : null);

/** "decided by Shape (+4.6 points over S6)" of a record, in the language shown: the criterion by its name of the pool
 *  (studio/criteria.ts `nameOf`; a criterion the pool does not have by what the record holds). */
export function decidedWords(d: Decided): string;
export function decidedWords(d: Decided | null | undefined): string | null;
export function decidedWords(d: Decided | null | undefined): string | null {
  return d ? tx().decidedBy(nameOf("floor", d.goal), d.lead, d.over) : null;
}

// the sentence a Floor run stored before the record held ids (until 2026-12-18), in the language the page showed
const OLD_DECIDED = [/^decided by (.+) \(\+(<?\d+(?:\.\d+)?) points over (.+)\)$/, /^entschieden durch (.+) \(\+(<?\d+(?:,\d+)?) Punkte vor (.+)\)$/];

/** `made.floor.decided` as a project holds it, read: the record {goal, lead, over}; or the sentence an older project
 *  stored, English or German, taken apart (the criterion found by its name of the pool, English or as the page shows
 *  it now; a name the pool does not have is kept as written; a lead written "<0.01" reads as 0.004). Anything else:
 *  null. */
export function decidedOf(raw: unknown): Decided | null {
  if (raw && typeof raw === "object") {
    const r = raw as Record<string, unknown>;
    return typeof r.goal === "string" && r.goal && typeof r.lead === "number" && Number.isFinite(r.lead) && typeof r.over === "string" ? { goal: r.goal, lead: r.lead, over: r.over } : null;
  }
  if (typeof raw !== "string") return null;
  for (const rx of OLD_DECIDED) {
    const m = rx.exec(raw.trim());
    if (!m) continue;
    const lead = m[2].startsWith("<") ? 0.004 : Number(m[2].replace(",", "."));
    const c = POOL.floor.find((x) => x.name === m[1]) ?? POOL.floor.find((x) => nameSaid("pool", x.id, x.name, "de") === m[1]);
    return Number.isFinite(lead) ? { goal: c?.id ?? m[1], lead, over: m[3] } : null;
  }
  return null;
}

/** The options of a Generate in the order of the shares, the option shown kept on screen (its index in the new list). */
export function reorderOptions<O extends { key: string }>(options: readonly O[], rows: readonly FloorRow[], s: Mix, shownKey: string | null): { options: O[]; index: number } {
  const { order } = rankFloor(rows, s);
  const pos = new Map(order.map((k, i) => [k, i]));
  const out = [...options].sort((x, y) => (pos.get(x.key) ?? Infinity) - (pos.get(y.key) ?? Infinity) || options.indexOf(x) - options.indexOf(y));
  const i = shownKey ? out.findIndex((o) => o.key === shownKey) : 0;
  return { options: out, index: i >= 0 ? i : 0 };
}

// ── the steps: why each is out of date, and its state ───────────────────────────────────────────────────────────────

export type StepId = "floor" | "apartments" | "walls";
export const PIPE: readonly StepId[] = ["floor", "apartments", "walls"];
/** The steps' names, in the language shown when they are read (texts/frame.ts). */
export const PIPE_NAME: Readonly<Record<StepId, string>> = { get floor() { return tx().stepName("floor"); }, get apartments() { return tx().stepName("apartments"); }, get walls() { return tx().stepName("walls"); } };
/** A step's name in one language (for a line kept in both: a change card's outcome). */
export const pipeNameIn = (id: StepId, l: Lang): string => textsIn(FRAME, l).stepName(id);
/** The ids the rest of the page uses for the same steps (studio/steps.ts). */
export const STEP_OF: Readonly<Record<StepId, Step>> = { floor: "apartments", apartments: "interiors", walls: "structure" };
export const PIPE_OF: Readonly<Partial<Record<Step, StepId>>> = { apartments: "floor", interiors: "apartments", structure: "walls" };

/** What each step last ran with (the server's `pipeline.json` `made`). */
export type Made = {
  floor?: { subdivision?: string; building?: string; mix?: Mix; shares?: Shares; /** the floor plan was taken from a same-floors catalogue (absent: no) */ sameFloors?: boolean; criteria?: string | null; by?: string; of?: number; /** what decided the first floor plan over the second (a sentence in a project stored before 2026-12-18: read both with `decidedOf`) */ decided?: Decided | string | null } | null;
  apartments?: { subdivision?: string; run?: string; scope?: string; criteria?: string | null; settings?: unknown; by?: string } | null;
  walls?: { subdivision?: string; run?: string; tolerance?: number; by?: string } | null;
};

/** Everything the bar knows of the design in use. */
export type PipeFacts = {
  /** the subdivision in use (null: no floor plan yet) */
  subdivision: string | null;
  /** what the building still needs before Floor can run ("needs the supports"), or null */
  needs: string | null;
  /** the building changed after the floor plan in use was made: "mix" when only the brief's mix or types changed, else
   *  "building" (outline, cores, storeys), with the version not used yet */
  buildingChange: { kind: "building" | "mix"; version: string | null } | null;
  /** Floor: the floor plan in use was taken by a Run (not chosen by you), and the key of it among the kept options */
  floorByRun: boolean;
  /** the kept options' first by the shares now, and the key of the floor plan in use (null: unknown, no options kept) */
  firstNow: string | null;
  inUseKey: string | null;
  /** the floor plans kept of the last Generate (0: none kept in this page) */
  kept: number;
  apartments: number;
  withDesign: number;
  /** 2026-12-20: those of them whose interior in use does not comply (studio/failMarks.ts `notComplying`) */
  notComplying?: number;
  /** a fill was made on the subdivision in use */
  filled: boolean;
  /** the outlines were moved after the interiors were made (studio/outlines.ts `staleSteps`) */
  outlinesMoved: boolean;
  /** H342's seam: apartments whose interior was taken out, and the locked ones (hand and IN20) */
  takenOut: readonly string[];
  locked: readonly string[];
  /** the apartments without an interior that are not taken out, after a fill (the fill found none: a gap) */
  empty: readonly string[];
  /** the apartments without an interior while no fill was made on the floor plan in use (a run places them) */
  unplaced?: readonly string[];
  /** a structure run exists on the subdivision in use, and it is of the interiors in use */
  structureRun: boolean;
  structureCurrent: boolean;
  /** the apartments whose interior differs from the structure run's */
  interiorsChanged: readonly string[];
  /** the subdivision in use was made by a change of the supports (IN94) */
  supportsChanged: boolean;
  /** the criteria now: the key of the archive check and its count (null: not known yet) */
  criteria: { key: string | null; comply: number | null; total: number | null } | null;
  settings: PipelineSettings;
  made: Made;
  /** a step's own work that is not a run of it (the Furnisher refurnishing after an edit, IN82's busy line) */
  busy?: Partial<Record<StepId, string | null>>;
  /** IN138: the apartments of the floor plan in use an agent design job works on now; a job, not Apartments running:
   *  a calm note under Apartments, never its spinner, and nothing starts by itself when it ends */
  designing?: readonly string[];
  /** the answers of the subdivision in use (designs, fill, structure) are not read yet: Apartments and Walls are unknown */
  reading?: boolean;
  /** 2026-12-15 (building/outlineCheck.ts `skipsOf`): a step skipped with its reason, never a block: Floor on an outline
   *  that is not a rectangle (no floor plan for it, so Apartments and Walls have nothing to work on), the structure
   *  (Walls) on an outline too large for the structure model */
  skip?: { floor?: string | null; walls?: string | null };
};

/** The line of Apartments and Walls while the project's answers are read: this constant marks it (a step's `busy`
 *  words and the button compare with it); the bar shows the sentence of the language shown, `busyWords`. */
export const READING = "reading the project";   // not-text: a mark, shown through busyWords
/** H372: Apartments' line between the end of a fill and the read of the designs it put in use (the designs held until
 *  then are the ones from before the fill; never "0 of 12 placed" for them). */
export const PLACED_READING = "reading the placed interiors";   // not-text: a mark, shown through busyWords
/** A step's busy words as the bar shows them: the two marks above in the language shown, any other line as it came. */
export const busyWords = (line: string): string => (line === READING ? tx().stateReading : line === PLACED_READING ? tx().statePlacedReading : line);

const names = (xs: readonly string[], max = 3): string => tx().namesMore(xs, max);
const criteriaWords = (c: PipeFacts["criteria"]): string => (c && c.comply !== null && c.total !== null ? tx().whyCriteriaCount(c.comply, c.total) : tx().whyCriteria);

/** "Same plan on every floor" differs from what the Run that took the floor plan in use ran with (its stamp
 *  `made.floor.sameFloors`, absent: off): the floor plan is of the other kind, and so is every floor plan kept with it.
 *  Only for a floor plan a Run took (one chosen by you stays yours). */
export function floorKindChanged(f: PipeFacts): boolean {
  const mf = f.made.floor;
  return !!f.subdivision && f.floorByRun && !!mf && mf.subdivision === f.subdivision && (mf.sameFloors === true) !== f.settings.floor.sameFloors;
}

/** Why each step is out of date, in the bar's words (empty: it is not). The reasons of the proposal, section 02:
 *  Floor: the building or cores changed, the brief's mix changed, its ordering settings changed (only while the floor
 *  plan in use is the automatic first one and another now comes first), "Same plan on every floor" switched since the
 *  Run that took the floor plan in use (always: it changes the floor plans themselves), the criteria changed. Apartments: another floor
 *  plan, the outlines moved, interiors taken out, its settings changed, the criteria changed. Walls: the interiors
 *  changed, its tolerance changed, the supports changed, another floor plan. */
export function reasonsOf(f: PipeFacts): Record<StepId, string[]> {
  const out: Record<StepId, string[]> = { floor: [], apartments: [], walls: [] };
  const t = tx();
  const sid = f.subdivision;
  // Floor
  if (sid && f.buildingChange) out.floor.push(f.buildingChange.kind === "mix" ? t.whyMix : t.whyBuilding(f.buildingChange.version));
  const mf = f.made.floor;
  const floorAuto = !!sid && f.floorByRun && !!mf && mf.subdivision === sid;
  const madeMix = mf ? (checkMix("floor", mf.mix) ?? mixOfShares(mf.shares)) : null;
  if (floorKindChanged(f)) out.floor.push(t.whySettings);
  else if (floorAuto && madeMix && !sameMix(madeMix, f.settings.floor.mix)) {
    // with the options kept, only when another floor plan now comes first; without them the shares alone say it
    if (f.kept > 0 ? !!f.firstNow && !!f.inUseKey && f.firstNow !== f.inUseKey : true) out.floor.push(t.whySettings);
  }
  if (floorAuto && mf?.criteria && f.criteria?.key && mf.criteria !== f.criteria.key) out.floor.push(criteriaWords(f.criteria));
  // Apartments
  const ma = f.made.apartments;
  const hasInteriors = f.withDesign > 0 || f.filled;
  if (sid && !hasInteriors && ma?.subdivision && ma.subdivision !== sid) out.apartments.push(t.whyOtherFloorPlan);
  if (f.outlinesMoved) out.apartments.push(t.whyOutlines);
  const missing = f.takenOut.length + (f.withDesign > 0 ? (f.unplaced ?? []).length : 0);
  if (missing) out.apartments.push(t.whyMissing(missing));
  const here = !!sid && ma?.subdivision === sid;
  if (here && ma?.settings && !sameApt(f.settings.apartments, aptSettingsOf(ma.settings))) out.apartments.push(t.whySettings);
  if (here && ma?.criteria && f.criteria?.key && ma.criteria !== f.criteria.key) out.apartments.push(criteriaWords(f.criteria));
  // Walls
  const mw = f.made.walls;
  if (f.structureRun && !f.structureCurrent) {
    const n = f.interiorsChanged.length;
    out.walls.push(n === 1 ? t.whyOneInterior(f.interiorsChanged[0]) : n > 1 ? t.whyInteriors(n) : t.whyInteriorsAny);
  }
  if (f.structureRun && f.structureCurrent && mw?.subdivision === sid && typeof mw?.tolerance === "number" && mw.tolerance !== f.settings.walls.tolerance) out.walls.push(t.whyTolerance);
  if (!f.structureRun && sid && f.supportsChanged && f.withDesign > 0) out.walls.push(t.whySupports);
  else if (!f.structureRun && sid && mw?.subdivision && mw.subdivision !== sid && !f.supportsChanged) out.walls.push(t.whyOtherFloorPlan);
  return out;
}

export type StepState = "none" | "done" | "gaps" | "stale" | "needs" | "wait" | "run" | "stopped" | "failed" | "busy";
/** `skipped` (2026-12-15): the step is not run, for this reason; its state is "done" (a Run has nothing to do for it). */
export type PipeStep = { id: StepId; n: number; name: string; state: StepState; line: string; reasons: string[]; locks: number; fraction: number | null; skipped?: string; /** busy because the project's answers are read (the button offers nothing then) */ reading?: boolean };

/** What a run is doing now, for the bar: the plan, the step running (index), its words and fraction; the step that
 *  failed or was stopped after the last run, with its words. */
export type RunView = {
  plan: readonly StepId[];
  at: number;
  words: string | null;
  fraction: number | null;
  /** D3 round 1: how long the whole run has gone (ms), for the run block's "step i of n · t s"; absent: not known */
  ms?: number | null;
} | null;
export type RunAfter = { step: StepId; kind: "failed" | "stopped"; words: string } | null;

/** What each step holds, in one line, when it is done (the page's words: "S5 · first of 125", "13 of 13 placed"). */
export type DoneLines = Partial<Record<StepId, string | null>>;

/** IN138: the note under Apartments while agent design jobs work on apartments ("F2-03 being designed"); null: none. */
export function designingWords(apts: readonly string[] | undefined): string | null {
  if (!apts?.length) return null;
  return tx().designing(apts);
}

/** The states a note of a design job stands beside (a step that runs, waits, is read or busy keeps its own line). */
const NOTED: readonly StepState[] = ["done", "gaps", "stale", "none"];

/** Each step with its state and line (the proposal's section 02): running with its stage, waiting for the run, failed
 *  or stopped by you (after the last run, until the next), needs (Floor while the building is not complete), out of date
 *  with its reason, not made, done with gaps, done. Locks are counted on Apartments. With the note of a design job under Apartments (IN138). */
export function stepStates(f: PipeFacts, lines: DoneLines, run: RunView, after: RunAfter): PipeStep[] {
  const note = designingWords(f.designing);
  const out = stepStatesBare(f, lines, run, after);
  if (!note) return out;
  return out.map((s) => (s.id === "apartments" && NOTED.includes(s.state) ? { ...s, line: tx().withNote(s.line, note) } : s));
}

function stepStatesBare(f: PipeFacts, lines: DoneLines, run: RunView, after: RunAfter): PipeStep[] {
  const reasons = reasonsOf(f);
  const madeFloor = !!f.subdivision;
  const madeApts = madeFloor && (f.withDesign > 0 || f.filled);
  const madeWalls = madeApts && f.structureRun;
  const made: Record<StepId, boolean> = { floor: madeFloor, apartments: madeApts, walls: madeWalls };
  const t = tx();
  return PIPE.map((id, i) => {
    const base = { id, n: i + 1, name: PIPE_NAME[id], reasons: reasons[id], locks: id === "apartments" ? f.locked.length : 0, fraction: null as number | null };
    const k = run ? run.plan.indexOf(id) : -1;
    if (run && k === run.at) return { ...base, state: "run" as const, line: run.words || t.stateStarting, fraction: run.fraction };
    if (run && k > run.at) return { ...base, state: "wait" as const, line: t.stateWaits(PIPE_NAME[run.plan[run.at]]) };
    if (!run && after?.step === id) return { ...base, state: after.kind, line: after.kind === "failed" ? t.stateFailed(after.words) : t.stateStopped(after.words) };
    if (f.reading && id !== "floor" && madeFloor) return { ...base, state: "busy" as const, line: t.stateReading, reading: true };
    const busy = f.busy?.[id];
    if (busy) return { ...base, state: "busy" as const, line: busyWords(busy), ...(busy === READING ? { reading: true } : {}) };
    // IN144: what the brief lacks holds every run back, also once a floor plan is made (supports taken away after it)
    if (id === "floor" && f.needs) return { ...base, state: "needs" as const, line: f.needs };
    // 2026-12-15: skipped with the reason: Floor (unless a floor plan of this building is in use), and with it the steps
    // after it while no floor plan is; Walls once the apartments are placed (before, a Run skips it at its turn)
    const sk = f.skip ?? {};
    const floorSkip = !!sk.floor && (!madeFloor || reasons.floor.length > 0);
    if (floorSkip && id === "floor") return { ...base, reasons: [], state: "done" as const, line: t.stateSkipped(sk.floor!), skipped: sk.floor! };
    if (floorSkip && !madeFloor) return { ...base, state: "done" as const, line: t.stateSkipped(t.noFloorPlan), skipped: t.noFloorPlan };
    if (id === "walls" && sk.walls && madeApts && !f.structureRun) return { ...base, reasons: [], state: "done" as const, line: t.stateSkipped(sk.walls), skipped: sk.walls };
    if (reasons[id].length) return { ...base, state: "stale" as const, line: t.stateStale(reasons[id]) };
    if (!made[id]) return { ...base, state: "none" as const, line: t.stateNone };
    if (id === "apartments" && f.empty.length) {
      const have = f.withDesign;
      return { ...base, state: "gaps" as const, line: t.stateGaps(have, f.apartments, f.empty.length, f.notComplying ?? 0) };
    }
    return { ...base, state: "done" as const, line: lines[id] || t.stateDone };
  });
}

export type StopAfter = "end" | "floor" | "apartments";
/** "Run again from" (2026-12-17): the step a press makes again though it is current, with the steps after it; null: none. */
export type Again = StepId | null;

/** The steps "Run again from" offers: made and current (done, or done with gaps), not skipped, and every step before
 *  it made too (a step runs on what the earlier ones made). */
export function againChoices(states: readonly PipeStep[]): StepId[] {
  const made = (s: PipeStep) => (s.state === "done" || s.state === "gaps") && !s.skipped;
  return states.filter((s, i) => made(s) && states.slice(0, i).every((x) => x.state === "done" || x.state === "gaps")).map((s) => s.id);
}
const canAgain = (states: readonly PipeStep[], again: Again): again is StepId => !!again && againChoices(states).includes(again);

/** What a press runs: from the first step not made or out of date (or failed, or stopped) to the end, every step after
 *  it too (a later step works on what the earlier one makes), cut after `stop`. Empty: up to date. A Floor that needs
 *  the building runs nothing (the button says why). */
export function planRun(states: readonly PipeStep[], stop: StopAfter = "end", again: Again = null): StepId[] {
  const due = states.findIndex((s) => s.state === "none" || s.state === "stale" || s.state === "failed" || s.state === "stopped" || s.state === "needs");
  // 2026-12-17, "Run again from": a step that is current runs again, with every step after it (a step that is due
  // before it still starts the run); the choice of where to stop does not apply to it
  const from = canAgain(states, again) ? states.findIndex((s) => s.id === again) : -1;
  if (from >= 0) return states.slice(due >= 0 ? Math.min(due, from) : from).map((s) => s.id);
  const first = due;
  if (first < 0) return [];
  const plan = states.slice(first).map((s) => s.id);
  const cut = stop === "floor" ? plan.indexOf("floor") : stop === "apartments" ? plan.indexOf("apartments") : -1;
  return cut >= 0 ? plan.slice(0, cut + 1) : plan;
}

// ── the button ────────────────────────────────────────────────────────────────────────────────────────────────────

/** The measured time of each step in seconds (H337, section 01: Floor 40 to 80 s, Apartments 21 to 64 s, Walls 2 to 7 s
 *  with the model loaded). */
export const TIMES: Readonly<Record<StepId, [number, number]>> = { floor: [40, 80], apartments: [21, 64], walls: [2, 7] };
/** Floor taking the first of the kept floor plans (no Generate; measured 4.6 s with 125 kept, H341). */
export const FLOOR_KEPT_TIME: [number, number] = [2, 8];

/** Floor is out of date only by its shares and the page keeps the floor plans of the building in use: a Run takes the
 *  first of them without generating. Never after a switch of "Same plan on every floor": the kept ones are of the
 *  other kind then, and Floor generates. */
export const floorFromKept = (f: PipeFacts): boolean => {
  const r = reasonsOf(f).floor;
  return f.kept > 0 && !floorKindChanged(f) && r.length > 0 && r.every((x) => x === tx().whySettings);
};

/** "about 25 to 70 s", "about 1 to 2.5 minutes": the sum of the steps' ranges, to 5 s (to half a minute above 90 s). */
export function timeOf(plan: readonly StepId[], floorKept = false): string {
  if (!plan.length) return "";
  const t = (s: StepId) => (s === "floor" && floorKept ? FLOOR_KEPT_TIME : TIMES[s]);
  const lo = plan.reduce((a, s) => a + t(s)[0], 0);
  const hi = plan.reduce((a, s) => a + t(s)[1], 0);
  if (hi <= 90) {
    const r = (x: number) => Math.max(1, Math.round(x / 5) * 5);
    const a = lo < 10 ? Math.max(1, Math.round(lo)) : r(lo);
    const b = hi < 10 ? Math.max(1, Math.round(hi)) : r(hi);
    return tx().timeSeconds(a, b);
  }
  const m = (x: number) => Math.max(0.5, Math.round(x / 30) / 2);
  return tx().timeMinutes(m(lo), m(hi));
}

export type ButtonState =
  | { kind: "idle"; label: string; sub: string; title: string }
  | { kind: "done"; label: string; sub: string; title: string }
  | { kind: "reading"; label: string; sub: string; title: string }
  | { kind: "lit"; label: string; sub: string; title: string; plan: StepId[] }
  | { kind: "blocked"; label: string; sub: string; title: string; plan: StepId[] }
  | { kind: "running"; label: string; sub: string; title: string; fraction: number | null; overall: number | null }
  | { kind: "failed"; label: string; sub: string; title: string; plan: StepId[] };

/** The button's words (section 03): up to date; "Run 2 steps" with the steps and the time; blocked with the reason;
 *  Stop with the progress while it runs; Retry after a failure. */
/** "1 min 52 s", "5 s": how long a run took, for the button's Done state. */
export const tookWords = (ms: number): string => {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`;
};

/** How long the button says "Done in ..." after a run before it goes back to "Up to date" (section 03: about four seconds). */
export const DONE_MS = 4000;

/** "40 s", "1 min 05 s": how long a run has gone, as the stage words count it (runStage.ts `withElapsed`). */
export const elapsedWords = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
};

// The count a Floor run's words start with, as the page words it in either language (texts/brief2.ts `optionsCount`:
// "42 options", "42 Varianten", "1 Variante"): the run's words are made in the language shown, so both are read.
const COUNT_UNITS = [...new Set((["en", "de"] as const).flatMap((l) => [1, 2].map((n) => textsIn(BRIEF2, l).optionsCount(n).replace(/^\d+\s*/, ""))))];
const DONE_COUNT = new RegExp(`^(\\d[\\d.,]* (?:${COUNT_UNITS.join("|")}))(?:(?:; | · )([\\s\\S]+))?$`);

/** D3 round 1 (the run block in the step bar): a Floor run's words "42 options; S2 (G4-2) in use, ..." say the number of
 *  options in the title ("Done in 28 s · 42 options") and the rest under it; other words stay whole under "Done in t". */
export function doneWords(ms: number, words: string): { label: string; sub: string } {
  const m = DONE_COUNT.exec(words);
  const t = tx();
  if (m && m[2]) return { label: t.doneInWith(tookWords(ms), m[1]), sub: m[2] };
  if (m) return { label: t.doneInWith(tookWords(ms), words), sub: t.everyStepCurrent };
  return { label: t.doneIn(tookWords(ms)), sub: words || t.everyStepCurrent };
}

export function runButton(states: readonly PipeStep[], stop: StopAfter, run: RunView, after: RunAfter, lastDone: string | null = null, justDone: { ms: number; words: string } | null = null, floorKept = false, again: Again = null): ButtonState {
  const t = tx();
  if (run) {
    // D3 round 1: the step's own words stand on the running step in the bar; the run block says which step of how many
    // and how long the run has gone, its progress line the whole run's
    const cur = run.plan[run.at];
    const f = run.fraction !== null ? Math.max(0, Math.min(1, run.fraction)) : null;
    const overall = run.plan.length ? (run.at + (f ?? 0)) / run.plan.length : null;
    return { kind: "running", label: textsIn(COMMON).stop, sub: t.runningSub(PIPE_NAME[cur], run.at + 1, run.plan.length, typeof run.ms === "number" ? elapsedWords(run.ms) : null), title: t.stopTitle, fraction: run.fraction, overall };
  }
  // while the answers are read nothing is offered: a press could fill apartments that have interiors
  if (states.some((s) => s.state === "busy" && (s.reading || s.line === READING))) return { kind: "reading", label: t.reading, sub: t.readingSub, title: t.readingTitle };
  const plan = planRun(states, stop, again);
  // "Run again from" is armed: the button is lit and says from where
  if (canAgain(states, again) && plan.length) {
    const names = plan.map((s) => PIPE_NAME[s]).join(", ");
    return { kind: "lit", label: t.runAgainFrom(PIPE_NAME[plan[0]]), sub: t.runSub(names, timeOf(plan, false)), title: t.runAgainTitle(names, plan.length), plan };
  }
  if (!plan.length && justDone) return { kind: "done", ...doneWords(justDone.ms, justDone.words), title: t.doneTitle(justDone.words) };
  if (!plan.length) return { kind: "idle", label: t.upToDate, sub: t.everyStepCurrent, title: lastDone ? t.upToDateSince(lastDone) : t.upToDateTitle };
  const names = plan.map((s) => PIPE_NAME[s]).join(", ");
  const floor = states.find((s) => s.id === "floor");
  if (plan[0] === "floor" && floor?.state === "needs") return { kind: "blocked", label: t.runSteps(plan.length), sub: t.blockedSub(floor.line), title: t.blockedTitle(floor.line), plan };
  if (after?.kind === "failed" && plan[0] === after.step) return { kind: "failed", label: t.retryStep(PIPE_NAME[after.step]), sub: after.words, title: t.retryTitle(names, after.words), plan };
  return { kind: "lit", label: t.runSteps(plan.length), sub: t.runSub(names, timeOf(plan, floorKept)), title: t.runTitle(names, stop !== "end" ? PIPE_NAME[stop] : null), plan };
}

/** What Apartments will place, in words: "the 3 missing apartments" ("F1-05, F1-06, F1-07"), or with "the missing and
 *  every unlocked one" the missing and the unlocked (up to the apartments not locked). */
export function placeWords(f: PipeFacts): { line: string; detail: string } {
  const missing = [...f.takenOut, ...(f.unplaced ?? []), ...f.empty].filter((a, i, xs) => xs.indexOf(a) === i);
  const all = f.apartments;
  const t = tx();
  if (!f.withDesign && !f.takenOut.length) return { line: t.placeAll(all), detail: t.placeAllDetail(all) };
  if (f.settings.apartments.place === "unlocked") {
    const n = Math.max(missing.length, all - f.locked.length);
    return { line: t.placeUnlocked, detail: t.placeUnlockedDetail(n, all, f.locked.length) };
  }
  if (!missing.length) return { line: t.placeNothing, detail: t.placeNothingDetail };
  return { line: t.placeMissing(missing.length), detail: t.placeMissingDetail(missing.length, all, names(missing, 6)) };
}

/** The one line under Apartments' "Also redo apartments that are not locked" (H364, the architect on v48: no pill): what a run
 *  will do on the current state with `place` ("places the 1 empty apartment", "redoes 11 apartments, keeps 2 locked");
 *  null before a floor plan is in use. */
export function placeLine(f: Pick<PipeFacts, "subdivision" | "apartments" | "withDesign" | "takenOut" | "unplaced" | "empty" | "locked">, place: Place): string | null {
  if (!f.subdivision || !f.apartments) return null;
  const all = f.apartments;
  const t = tx();
  if (!f.withDesign && !f.takenOut.length) return t.placesAll(all);
  const missing = [...f.takenOut, ...(f.unplaced ?? []), ...f.empty].filter((a, i, xs) => xs.indexOf(a) === i);
  if (place === "unlocked") {
    const n = Math.max(missing.length, all - f.locked.length);
    return t.redoes(n, f.locked.length);
  }
  if (!missing.length) return t.placesNothing;
  return t.placesEmpty(missing.length, names(missing, 4));
}

/** The line under the bar while the pointer rests on the button (or it has the keyboard focus): "Will run: Apartments
 *  (3 of 13 apartments: F1-05, F1-06, F1-07), then Walls. Floor stays (S5). About 25 to 70 s." */
export function previewWords(plan: readonly StepId[], f: PipeFacts, floorLine: string | null): string {
  const t = tx();
  if (!plan.length) return t.previewNothing;
  const kept = floorFromKept(f);
  const part = (s: StepId) => (s === "apartments" ? t.previewApartments(placeWords(f).detail) : s === "floor" ? (kept ? t.previewFloorKept(f.kept) : t.previewFloorBest) : PIPE_NAME.walls);
  const stays = PIPE.filter((s) => !plan.includes(s) && PIPE.indexOf(s) < PIPE.indexOf(plan[0]));
  const stay = stays.includes("floor") && floorLine ? t.floorStays(floorLine) : stays.length ? t.stepsStay(stays.map((s) => PIPE_NAME[s])) : "";
  return t.preview(plan.map(part), stay, timeOf(plan, kept));
}

/** The line a step will say while the pointer rests on the button (null: it does not run). */
export function willLine(id: StepId, plan: readonly StepId[], f: PipeFacts): string | null {
  if (!plan.includes(id)) return null;
  // one line in the step (2026-12-13); the line under the bar keeps the full words
  if (id === "floor") return floorFromKept(f) ? tx().willFloorKept(f.kept) : tx().willFloorBest;
  if (id === "apartments") return placeWords(f).line;
  return tx().willWalls;
}

// ── H342's seam: taken out and locked apartments ─────────────────────────────────────────────────────────────────────

/** The apartments taken out and the locked ones, read from the designs answer per apartment (`taken_out: true`,
 *  `locked`: true or a kind); none while the server does not send them (H342 adds them). */
export function seamOf(map: Readonly<Record<string, unknown>>, apartments: readonly string[]): { takenOut: string[]; locked: string[] } {
  const takenOut: string[] = [];
  const locked: string[] = [];
  for (const a of apartments) {
    const d = map[a] as { taken_out?: unknown; locked?: unknown } | undefined;
    if (d && d.taken_out === true) takenOut.push(a);
    if (d && (d.locked === true || (typeof d.locked === "string" && d.locked !== ""))) locked.push(a);
  }
  return { takenOut, locked };
}

/** The apartments whose interior in use differs from a structure run's inputs. */
export function changedSince(run: Readonly<Record<string, string>> | null | undefined, inUse: Readonly<Record<string, string>>): string[] {
  if (!run) return [];
  const all = new Set([...Object.keys(run), ...Object.keys(inUse)]);
  return [...all].filter((a) => run[a] !== inUse[a]).sort();
}

// ── the building changed: the whole building, or only the brief's mix ──────────────────────────────────────────────

const mixOf = (b: BuildingInputs) => ({ types: b.types, program: b.program, diversifyFloors: b.diversifyFloors });
const restOf = (b: BuildingInputs) => {
  const { types: _t, program: _p, diversifyFloors: _d, ...rest } = b;
  return rest;
};

/** How the building in use differs from the one the floor plan was made on: "mix" when only the brief's mix (the
 *  types, the programme, diversify) changed, else "building"; null when they are the same or one is unknown. */
export function changeKind(was: BuildingInputs | null | undefined, now: BuildingInputs | null | undefined): "building" | "mix" | null {
  if (!was || !now) return null;
  if (canon(restOf(was)) !== canon(restOf(now))) return "building";
  return canon(mixOf(was)) !== canon(mixOf(now)) ? "mix" : null;
}
