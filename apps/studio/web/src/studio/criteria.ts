// The pool of criteria the mixers of Step 1 (Floor) and Step 2 (Apartments) choose from (T028, H364; IN132, option A
// of the page "Mixer Criteria Picker"): the one registry the server reads too (`apps/studio/server/src/stc_studio/
// criteria_pool.json`), and the pure moves of the card: add a criterion (it starts at 15, taken from the others in
// proportion), take one out (its share goes back the same way), at most five, the search of "+ Add criterion" with its
// groups. No React here.
import POOL_JSON from "../../../server/src/stc_studio/criteria_pool.json";
import { textsIn } from "@spatialtimber/ui/lang";
import { BRIEF2 } from "../texts/brief2";
import { nameSaid } from "../texts/titles";
import { poolSaid } from "../texts/long";

export type Cost = "stored" | "run" | "build";
export type Criterion = { id: string; group: string; name: string; line: string; how: string; cost: Cost; listed: boolean; kind?: "building" | "interior"; measure?: string; floor?: number };
export type MixStep = "floor" | "apartments";
export type MixItem = { id: string; share: number };
export type Mix = readonly MixItem[];

const RAW = POOL_JSON as unknown as { max: number; add_at: number; costs: Record<Cost, string>; floor: Criterion[]; apartments: Criterion[] };

/** At most this many criteria in one mixer (IN132). */
export const MAX_CRITERIA = RAW.max;
/** An added criterion starts at this share (IN132). */
export const ADD_AT = RAW.add_at;
/** What a criterion costs, in the language shown when a word is read (texts/brief2.ts). */
export const COST_WORDS: Readonly<Record<Cost, string>> = {
  get stored() { return textsIn(BRIEF2).costWord("stored"); },
  get run() { return textsIn(BRIEF2).costWord("run"); },
  get build() { return textsIn(BRIEF2).costWord("build"); },
};
/** What a cost means (the badge's tooltip): the registry's English, in German stc's long text of it (texts/long.ts). */
export const COST_TITLES: Readonly<Record<Cost, string>> = {
  get stored() { return poolSaid("cost", "stored", RAW.costs.stored); },
  get run() { return poolSaid("cost", "run", RAW.costs.run); },
  get build() { return poolSaid("cost", "build", RAW.costs.build); },
};
/** A criterion's one line on what it measures, and how it is measured, as shown: the registry's English, in German
 *  stc's long texts by the criterion's id. The registry's own `line` and `how` stay English. */
export const lineOf = (c: Criterion): string => poolSaid("line", c.id, c.line);
export const howOf = (c: Criterion): string => poolSaid("how", c.id, c.how);
/** Each step's criteria in the registry's order (those not built yet included; `listed` false). */
export const POOL: Readonly<Record<MixStep, readonly Criterion[]>> = { floor: RAW.floor, apartments: RAW.apartments };
/** The colours of the bar: each criterion keeps its place in the registry's order. */
export const COLOURS = 7;

export const criterionOf = (step: MixStep, id: string): Criterion | undefined => POOL[step].find((c) => c.id === id);
/** A criterion's name as shown: the registry's English, in German the name of its id in stc's table `pool`
 *  (texts/titles.ts); an id the registry does not have as it is. The registry's own `name` stays English. */
export const nameOf = (step: MixStep, id: string): string => { const c = criterionOf(step, id); return c ? nameSaid("pool", c.id, c.name) : id; };
/** A group's name as shown (the registry's English; German from stc's table `poolgroup`). */
export const groupName = (group: string): string => nameSaid("poolgroup", group);
/** The bar's colour class of a criterion: g1 to g7 by its place in the registry. */
export const colourOf = (step: MixStep, id: string): string => `g${(Math.max(0, POOL[step].findIndex((c) => c.id === id)) % COLOURS) + 1}`;

/** A mix checked against the registry: 1 to 5 distinct listed criteria of the step, whole shares summing to 100; null
 *  when it is not one. */
export function mixOf(step: MixStep, raw: unknown): MixItem[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_CRITERIA) return null;
  const seen = new Set<string>();
  const out: MixItem[] = [];
  for (const x of raw) {
    const r = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
    const id = typeof r.id === "string" ? r.id : "";
    const c = criterionOf(step, id);
    const s = r.share;
    if (!c || !c.listed || seen.has(id) || typeof s !== "number" || !Number.isInteger(s) || s < 0 || s > 100) return null;
    seen.add(id);
    out.push({ id, share: s });
  }
  return out.reduce((a, x) => a + x.share, 0) === 100 ? out : null;
}

export const sameMix = (a: Mix, b: Mix): boolean => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.share === b[i].share);
export const sharesOfMix = (m: Mix): number[] => m.map((x) => x.share);
export const shareOf = (m: Mix, id: string): number => m.find((x) => x.id === id)?.share ?? 0;

/** Whole shares on the bar's step that add up to 100, as near to `raw` (any non-negative numbers) as they can be: each
 *  rounded down to the step, the rest given in steps to the largest remainders (ties: the earlier). */
export function settle(raw: readonly number[], step = 1): number[] {
  const n = raw.length;
  if (!n) return [];
  const sum = raw.reduce((a, b) => a + Math.max(0, b), 0);
  const units = 100 / step;
  const want = raw.map((v) => (sum > 0 ? (Math.max(0, v) / sum) * units : units / n));
  const out = want.map((w) => Math.floor(w + 1e-9));
  let left = units - out.reduce((a, b) => a + b, 0);
  const order = want.map((w, i) => ({ i, r: w - Math.floor(w + 1e-9) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % n, left--) out[order[k].i]++;
  return out.map((u) => u * step);
}

/** Criterion `id` added at the end of the mix at `ADD_AT` (100 when the mix is empty), the others giving it up in
 *  proportion, on the bar's step; unchanged when it is in already, the mix is full or `id` is no listed criterion. */
export function addCriterion(step: MixStep, m: Mix, id: string, barStep = 1): MixItem[] {
  const c = criterionOf(step, id);
  if (!c || !c.listed || m.some((x) => x.id === id) || m.length >= MAX_CRITERIA) return [...m];
  if (!m.length) return [{ id, share: 100 }];
  const add = Math.round(ADD_AT / barStep) * barStep;
  const rest = 100 - add;
  const sum = m.reduce((a, x) => a + x.share, 0);
  // the others keep their proportions among themselves (all at 0: they share the rest equally)
  const kept = settle(m.map((x) => (sum > 0 ? x.share : 1)), barStep).map((v) => (v * rest) / 100);
  const all = settle([...kept, add], barStep);
  return [...m.map((x, i) => ({ id: x.id, share: all[i] })), { id, share: all[all.length - 1] }];
}

/** Criterion `id` taken out, its share given back to the others in proportion (all at 0: equally), on the bar's step;
 *  the last criterion is never taken out. */
export function dropCriterion(m: Mix, id: string, barStep = 1): MixItem[] {
  if (m.length <= 1 || !m.some((x) => x.id === id)) return [...m];
  const rest = m.filter((x) => x.id !== id);
  const sum = rest.reduce((a, x) => a + x.share, 0);
  const got = settle(rest.map((x) => (sum > 0 ? x.share : 1)), barStep);
  return rest.map((x, i) => ({ id: x.id, share: got[i] }));
}

/** The list "+ Add criterion" opens: the listed criteria not in the mix whose name, line or group holds the search
 *  words (case ignored; the names as the registry has them and as they are shown), by group in the registry's order. */
export function addList(step: MixStep, m: Mix, q: string): { group: string; items: Criterion[] }[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const left = POOL[step].filter((c) => c.listed && !m.some((x) => x.id === c.id) && words.every((w) => `${c.name} ${c.line} ${c.group} ${nameOf(step, c.id)} ${groupName(c.group)} ${lineOf(c)}`.toLowerCase().includes(w)));
  const groups = [...new Set(left.map((c) => c.group))];
  return groups.map((g) => ({ group: g, items: left.filter((c) => c.group === g) }));
}

/** The criteria of the registry not built yet for a step (shown nowhere in the list; named in "How it is measured"). */
export const notBuilt = (step: MixStep): Criterion[] => POOL[step].filter((c) => !c.listed);
