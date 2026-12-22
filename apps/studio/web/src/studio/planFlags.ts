// The lines of the studio's parts about a plan (EXTEND.md 3.4, E0; the server's `plan_flags`, through
// `extend.seams`): for example windows' clashes ("windows: the wall between Bedroom and Living room ends in W4", red)
// and information ("rooms without a window: Bedroom 2", grey). Shown beside the tools' check of a plan in the sheet,
// in an apartment's designs list and in the edit bar; they never change the check ("valid, target met") or its words.

import type { Code } from "../texts/server";

/** `words_code`: the code of the words, where the server has one. */
export type PlanFlag = { part: string; words: string; tone: "bad" | "info"; words_code?: Code };

/** A plan's `plan_flags` as the server answers them, cleaned: lines without words are left out, a tone it does not
 *  know reads "bad". */
export function normPlanFlags(v: unknown): PlanFlag[] {
  if (!Array.isArray(v)) return [];
  const out: PlanFlag[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const words = typeof o.words === "string" ? o.words.trim() : "";
    if (!words) continue;
    out.push({ part: typeof o.part === "string" ? o.part : "", words, tone: o.tone === "info" ? "info" : "bad", ...(o.words_code && typeof o.words_code === "object" ? { words_code: o.words_code as Code } : {}) });
  }
  return out;
}

/** The flags of a plan that count against it (red), for a list's small mark. */
export const badFlags = (flags: readonly PlanFlag[]): number => flags.filter((f) => f.tone === "bad").length;
