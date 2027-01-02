// What a variant was worth when it was made (H294; the server's `variant_record`, stc_studio.variants): the
// page records once per variant the numbers it showed for it, so the preview beside the tree (ui/VariantPreview.tsx) can
// compare it with the variant in use. For interiors (I<k>) the building's indicators (program fit, the structure's
// average and what of it is above the limit, the timber) and the four main measures, once the measures of the whole building are complete for the
// designs of that variant; for a subdivision (S<n>) its step-2 scores when it is chosen. A variant made before has no
// record, and the preview says "not recorded".
//
// A measure's headline is kept as what it is worded from (`source`: perfView.ts `HeadlineSource`, the facts of the
// line's units or the server's coded sentence), and the preview words it when it is shown, in the language shown then
// (`recordedWords`): a variant recorded on a German page reads English on an English page, and the reverse. `words` is
// the sentence as the page showed it at the recording: all a record made before has, and shown as it is. No React here.
import { CLT_T, MAIN_NAMES, RECORDED_MEASURES, STOREY_H, mixFit } from "./perfPanel";
import type { IndicatorFacts } from "./perfPanel";
import type { PerfAnswer } from "./perf";
import { panelView, sourceWords } from "./perfView";
import type { HeadlineSource } from "./perfView";
import type { OptionScore } from "../building/ranking";
import type { TreeNode } from "./tree";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF } from "../texts/performance";
import { TREE } from "../texts/tree";
import { upTo } from "./structureFigures";

export type Recorded = {
  at?: string;
  /** the structure as the page shows it (studio/structureFigures.ts): the floors' average, the spots above the limit with
   *  their area, the carrying wall above it. A record made before 2027-01-02 has only `structure_p99`, the value 99 of
   *  100 places stay below; it is still kept, and shown only where the others are missing. */
  numbers?: { fit: number | null; structure_p99: number | null; timber_m3: number | null; structure_avg?: number | null; structure_spots?: number | null; structure_over_m2?: number | null; structure_over_wall_m?: number | null };
  measures?: Record<string, { value: number | null; words: string | null; source?: HeadlineSource | null }>;
  scores?: { furnishable: number | null; shape: number | null; structure: number | null; total: number | null; rank: number | null; of: number | null };
};

/** The longest headline a record keeps and the preview shows. */
const WORDS_MAX = 120;

/** A recorded measure's headline as shown: worded now from its source, in the language shown; a record without one
 *  (made before, or a headline that has none) its sentence as recorded; null when it has neither. */
export function recordedWords(m: { words?: string | null; source?: HeadlineSource | null } | null | undefined): string | null {
  const s = m?.source;
  if (s && (s.kind === "coded" || s.kind === "units")) {
    try {
      return sourceWords(s).slice(0, WORDS_MAX);
    } catch {
      /* a source of another form than this page's: the sentence as recorded */
    }
  }
  return m?.words ?? null;
}

/** How long the designs read must stand, with no fill or structure run working, before the page records them (H352). */
export const REC_SETTLE_MS = 1500;

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** The numbers of the interiors in use as the panel shows them: null until the measures of the whole building are in
 *  for subdivision `sid` (none computing, none stale). The structure and the timber only from a run of these designs. */
export function interiorRecord(facts: IndicatorFacts, perf: PerfAnswer | null, sid: string | null): Pick<Recorded, "numbers" | "measures"> | null {
  if (!perf || !sid || perf.subdivision !== sid || perf.scope.kind !== "building" || perf.computing > 0 || perf.stale > 0) return null;
  const s = facts.structure && facts.structure.current ? facts.structure : null;
  const numbers = {
    fit: facts.drawn ? mixFit(facts.drawn, facts.goal) : null,
    structure_p99: s ? s.p99 : null,
    structure_avg: s?.load ? r4(s.load.floors) : null,
    structure_spots: s?.load ? s.load.spots.length : null,
    structure_over_m2: s?.load ? r4(s.load.overM2) : null,
    structure_over_wall_m: s?.load ? r4(s.load.overWallM) : null,
    timber_m3: s && s.wallM !== null ? Math.round(s.wallM * STOREY_H * CLT_T * 10) / 10 : null,
  };
  // the words the panel shows for each (its headline: "39 of 61 rooms with dark areas"), the value beside them
  const v = panelView(perf, { main: RECORDED_MEASURES });
  const shown = [...v.rows, ...v.more];
  const measures: Recorded["measures"] = {};
  for (const id of RECORDED_MEASURES) {
    const r = perf.rows.find((x) => x.id === id);
    const m = shown.find((x) => x.id === id);
    const h = m?.headline ?? null;
    if (r) measures[id] = { value: num(r.value), words: h ? h.slice(0, WORDS_MAX) : null, ...(m?.source ? { source: m.source } : {}) };
  }
  return { numbers, measures };
}

/** A subdivision's step-2 scores as the Floor step ranked it (`of` the options ranked). */
export function subdivisionScores(o: OptionScore | null | undefined, of: number): Recorded["scores"] | null {
  if (!o) return null;
  return { furnishable: o.furnishable.available ? num(o.furnishable.share) : null, shape: num(o.shape.value), structure: num(o.structure.value), total: num(o.total), rank: num(o.rank), of };
}

const pct = (x: number | null | undefined) => (typeof x === "number" ? textsIn(TREE).pct(x) : null);

/** The structure of a record in words: the floors' average and what is above the limit. A record made before these were
 *  kept says what it has, the value 99 of 100 places stay below; what is above the limit was not recorded then. */
function structureRows(x: NonNullable<Recorded["numbers"]> | undefined, notRun: string): [string, string] {
  const t = textsIn(TREE);
  const avg = num(x?.structure_avg);
  if (avg !== null) {
    const spots = num(x?.structure_spots) ?? 0;
    const wallM = num(x?.structure_over_wall_m) ?? 0;
    const size = textsIn(PERF).overSize({ spots, m2: num(x?.structure_over_m2) ?? 0, small: false, wallM });
    return [t.usedOnAverage(avg), spots ? t.spotsSize(spots, size) : size];
  }
  const p99 = num(x?.structure_p99);
  return p99 !== null ? [t.mostBelow(upTo(p99)), t.notRecorded] : [notRun, notRun];
}

/** The preview's rows of a node's record (label, value); a value the record lacks, or a node without one, says so. */
export function recordRows(n: TreeNode | null | undefined): { label: string; value: string }[] {
  const r = n?.recorded;
  const t = textsIn(TREE);
  const nr = t.notRecorded;
  if (n?.kind === "subdivision") {
    const s = r?.scores;
    return [
      { label: t.rankInFloor, value: s && s.rank !== null ? t.rankOf(s.rank, s.of) : nr },
      { label: t.totalScore, value: pct(s?.total) ?? nr },
      { label: t.furnishable, value: pct(s?.furnishable) ?? nr },
      { label: t.shape, value: pct(s?.shape) ?? nr },
      { label: t.structureScore, value: pct(s?.structure) ?? nr },
    ];
  }
  if (n?.kind !== "interiors") return [];
  const x = r?.numbers;
  const m = r?.measures;
  const notRun = r ? t.noRun : nr;
  const [load, over] = structureRows(x, notRun);
  return [
    { label: t.programFit, value: r ? pct(x?.fit) ?? "-" : nr },
    { label: t.structureLoad, value: load },
    { label: t.aboveLimit, value: over },
    { label: t.timber, value: r ? (typeof x?.timber_m3 === "number" ? t.timberM3(x.timber_m3) : notRun) : nr },
    ...RECORDED_MEASURES.map((id) => ({ label: MAIN_NAMES[id], value: r ? recordedWords(m?.[id]) ?? (typeof m?.[id]?.value === "number" ? String(m[id].value) : "-") : nr })),
  ];
}
