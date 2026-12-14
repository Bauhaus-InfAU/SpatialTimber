// The words of numbers of Design performance and the order of apartments, worst first (PERFORMANCE.md 3, AP40; H103).
// The strip these served (one dot per apartment in lanes by type) is superseded by the histogram of each line
// (PERFORMANCE.md 8.2, AP46; H123: studio/perfHist.ts); what stays is used by the headlines and the one-apartment rows
// (studio/perfView.ts) and by the histogram's words. No React here.
import { missBy } from "./perfMark";
import type { Mark, Target } from "./perfMark";

/** An apartment with a value of its own on a line (the value the server plots per apartment, `per_apartment[].strip`). */
export type StripEntry = {
  apartment: string;
  /** the briefed type ("2r"); null when the brief gives none */
  type: string | null;
  value: number;
  mark: Mark;
  draft: boolean;
  preview: boolean;
};

/** How a line's values read: a share in %, whole numbers, their unit, the target, the worse end without one. */
export type StripSpec = {
  /** the values are shares from 0 to 1, written in % */
  percent: boolean;
  /** whole numbers (a count of rooms or doors) */
  integer: boolean;
  /** the unit written after a value ("m²", "m/m²"; "" for a share, a score or a ratio) */
  unit: string;
  /** the row's target; its numbers times `factor` are in the values' units */
  target: Target | null;
  /** which end is worse for a line without a target (from the row's worst apartment); null: not known */
  worse: "higher" | "lower" | null;
};

/** The apartments of the scope and those designed, per briefed type. */
export type ByType = Record<string, { apartments: number; designed: number }>;

// ── numbers in words ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A number as the panel writes it: a whole number as it is, else one decimal from 1 up ("87.0", "2.4", "14.4"), two
 *  below ("0.32"). */
export function numWords(v: number): string {
  if (Number.isInteger(v)) return String(v);
  return Math.abs(v) >= 1 ? v.toFixed(1) : String(Math.round(v * 100) / 100);
}

/** A share in %, with one decimal at most: "41.7 %", "2 %", "100 %". */
export function pctWords(v: number): string {
  return `${Math.round(v * 1000) / 10} %`;
}

/** A value in words, with its unit: "41.7 %", "87.0", "3.5 m²", "2". */
export function valueWords(v: number, spec: Pick<StripSpec, "percent" | "unit" | "integer">): string {
  if (spec.percent) return pctWords(v);
  return spec.unit && !spec.integer ? `${numWords(v)} ${spec.unit}` : numWords(v);
}

/** The target's numbers in the values' units: [value] for at most / at least, [low, high] for a range; none without a
 *  target or when its unit does not match. */
export function targetValues(t: Target | null): number[] {
  if (!t || t.factor === null) return [];
  const f = t.factor ?? 1;
  if (t.better === "range" && t.range) return [t.range[0] * f, t.range[1] * f];
  return t.value === null ? [] : [t.value * f];
}

// ── the worst first ──────────────────────────────────────────────────────────────────────────────────────────────────

/** The entries worst first: against the target the one that misses most (when all meet it, the one closest to
 *  missing); without a target by the worse end; in their own order when that is not known. */
export function worstFirst<E extends { value: number }>(entries: readonly E[], spec: Pick<StripSpec, "target" | "worse">): E[] {
  const t = spec.target && spec.target.factor !== null ? spec.target : null;
  const out = [...entries];
  if (t) {
    const closer = (a: E, b: E) => (t.better === "higher" ? a.value - b.value : t.better === "lower" ? b.value - a.value : 0);
    return out.sort((a, b) => missBy(b.value, t) - missBy(a.value, t) || closer(a, b));
  }
  if (spec.worse === "higher") return out.sort((a, b) => b.value - a.value);
  if (spec.worse === "lower") return out.sort((a, b) => a.value - b.value);
  return out;
}

/** Whether the order of `worstFirst` means anything (a target, or a known worse end). */
export const hasOrder = (spec: Pick<StripSpec, "target" | "worse">): boolean => (!!spec.target && spec.target.factor !== null) || spec.worse !== null;
