// Step 2's ranking of the subdivisions (H274): the server's scores per option of a Generate (route subdivision_scores,
// `stc_studio.ranking`), the options in its order, and the words the small score component shows. Pure, so
// the round that moves the options into the one list on the right (IN76) reuses it as it is.
import type { OptionRef } from "./subdivision";
import { DEFAULT_PIPELINE, rankFloor, sameMix } from "../studio/pipeline";
import type { FloorRow, Mix } from "../studio/pipeline";
import { textsIn } from "@spatialtimber/ui/lang";
import { OPTIONS } from "../texts/options";
import { said } from "../texts/server";
import type { Code } from "../texts/server";

export type Furnishable =
  | { available: true; apartments: number; yes: number; maybe: number; none: number; share: number; not_yes: { storey: number; unit: string; type: string; verdict: string }[]; impossible?: { count?: number } | null }
  | { available: false; why: string; why_code?: Code };
export type ShapeParts = { compact: number; corners: number; facade: number; depth: number };
export type ShapeScore = { value: number | null; parts: ShapeParts | null; weakest: (ShapeParts & { storey: number; unit: string; type: string; value: number }) | null };
export type StructureScore =
  | { state: "done"; value: number | null; outline: { max_util: number; p99_util: number } | null; engine: string; seconds?: number }
  | { state: "pending"; value: null; queue: number }
  | { state: "not available" | "failed" | "not asked"; value: null; why?: string; error?: string };
export type OptionScore = {
  index: number;
  her: { combo: number; rank: number; score: number };
  apartments: number;
  furnishable: Furnishable;
  shape: ShapeScore;
  structure: StructureScore;
  total: number | null;
  rank: number;
  /** H342, the one lock rule: whether the option keeps every locked apartment's outline (absent: nothing locked) */
  locks?: { kept: boolean; missing: string[] };
  /** H364: the criteria from the outlines alone (server `floor_criteria.more`) */
  /** the regulation flow (server `ranking.sizes_of`): the apartments outside the area range of their type in the mix */
  sizes?: { outside: number; apartments: { storey: number; unit: string; type: string; area: number; min: number; max: number }[] };
  more?: { facade: number | null; two_sided: number | null; circulation: { share: number; corridor_m2: number; core_m2: number; gross_m2: number } | null };
};
export type ScoresAnswer = {
  format: string;
  key: string;
  options: OptionScore[];
  order: number[];
  weights: Record<string, number>;
  structure_pending: number;
  /** the first of `order` stays first whatever the pending structure runs give (server `best_certain`) */
  best_certain?: boolean;
  seconds: Record<string, number>;
};

/** The scores by option key: `sent[i]` is the option sent as index i (`optionsDocOf`). */
export function scoresByKey(sent: OptionRef[], ans: ScoresAnswer): Map<string, OptionScore> {
  const out = new Map<string, OptionScore>();
  for (const s of ans.options) {
    const o = sent[s.index];
    if (o) out.set(o.key, s);
  }
  return out;
}

/** The options in the server's order (`ans.order`, best first); options it did not score keep her order after them. */
export function inRankOrder(sent: OptionRef[], ans: ScoresAnswer): OptionRef[] {
  const seen = new Set<number>();
  const out: OptionRef[] = [];
  for (const i of ans.order) {
    if (sent[i] && !seen.has(i)) {
      out.push(sent[i]);
      seen.add(i);
    }
  }
  sent.forEach((o, i) => {
    if (!seen.has(i)) out.push(o);
  });
  return out;
}

const pct = (v: number) => `${Math.round(v * 100)}`;

/** The three scores as short words with a longer title each (why), for the score component. */
export function scoreWords(s: OptionScore | undefined): { key: "furnishable" | "shape" | "structure"; label: string; value: string; title: string; weak: boolean }[] {
  if (!s) return [];
  const t = textsIn(OPTIONS);
  const f = s.furnishable;
  const fur = f.available
    ? { value: `${f.yes}/${f.apartments}`, title: t.furnTitle(f.yes, f.apartments, f.maybe, f.none, f.not_yes), weak: f.yes < f.apartments }
    : { value: t.notAvailable, title: said(f.why, f.why_code), weak: false };
  const sh = s.shape;
  const shp =
    sh.value != null && sh.parts
      ? { value: pct(sh.value), title: t.shapeTitle(sh.value, sh.parts, sh.weakest), weak: sh.value < 0.9 }
      : { value: t.notAvailable, title: t.noApartments, weak: false };
  const st = s.structure;
  const str =
    st.state === "done" && st.value != null
      ? { value: pct(st.value), title: t.structureTitle(st.value, st.outline, st.engine === "standin"), weak: false }
      : st.state === "pending"
        ? { value: "...", title: t.structurePending(st.queue), weak: false }
        : { value: t.notAvailable, title: t.structureOff("why" in st && st.why ? st.why : "error" in st && st.error ? st.error : ""), weak: false };
  return [
    { key: "furnishable", label: t.partName("furnishable"), ...fur },
    { key: "shape", label: t.partName("shape"), ...shp },
    { key: "structure", label: t.partName("structure"), ...str },
  ];
}

/** Her own place of the option (floor group and rank, her score): the small label beside our rank. */
export function herLabel(o: OptionRef): string {
  return `her ${o.key} · group ${o.combo + 1}, rank ${o.rank + 1} · score ${o.score.toFixed(1)}`;      // not-text: no part of the page shows it (only its test reads it)
}

/** The kept floor plans as the pipeline's Floor ranks them (H341, studio/pipeline.ts `rankFloor`): the server's three
 *  scores per option key, her penalty points and her place. `options` in her order (the order sent). */
export function floorRows(options: readonly OptionRef[], scores: ReadonlyMap<string, OptionScore>): FloorRow[] {
  const herOrder = [...options].sort((a, b) => a.combo - b.combo || a.rank - b.rank);
  const pos = new Map(herOrder.map((o, i) => [o.key, i]));
  return options.map((o) => {
    const s = scores.get(o.key);
    return {
      key: o.key,
      furnishable: s && s.furnishable.available ? s.furnishable.share : null,
      shape: s?.shape.value ?? null,
      structure: s?.structure.value ?? null,
      her: typeof o.score === "number" ? o.score : null,
      order: pos.get(o.key) ?? 0,
      facade: s?.more?.facade ?? null,
      two_sided: s?.more?.two_sided ?? null,
      circulation: s?.more?.circulation?.share ?? null,
      cut: s?.locks ? !s.locks.kept : false,
      impossible: !!(s && s.furnishable.available && (s.furnishable.impossible?.count ?? 0) > 0),
      ...(s?.sizes ? { outside: s.sizes.outside } : {}),
    };
  });
}

/** The options in the order of the pipeline's mix (H341; H364 the chosen criteria): the server's order when the mix is
 *  its own weights (60 / 25 / 15, no program fit) and every score is in, else `rankFloor` over the kept scores. */
export function inShareOrder(sent: OptionRef[], ans: ScoresAnswer, shares: Mix | null): OptionRef[] {
  if (!shares || (sameMix(shares, DEFAULT_PIPELINE.floor.mix) && ans.structure_pending === 0)) return inRankOrder(sent, ans);
  const map = scoresByKey(sent, ans);
  const { order } = rankFloor(floorRows(sent, map), shares);
  const by = new Map(sent.map((o) => [o.key, o]));
  return order.map((k) => by.get(k)!).filter(Boolean);
}
