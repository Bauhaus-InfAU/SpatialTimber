// What the report's settings keep of a project, in this browser: its title in each language (only one written by hand;
// the standard title follows the building's address), the report's language (null: the page's), and the sheets left
// out. A browser that refuses storage starts from the standard every time. No React here.
import { browserStorage } from "../studio/storage";
import type { KeyStore } from "../studio/storage";
import type { Lang } from "@spatialtimber/ui/lang";

export type Kept = { title: Partial<Record<Lang, string>>; lang: Lang | null; off: string[] };
export const NOTHING_KEPT: Kept = { title: {}, lang: null, off: [] };
export const reportKey = (folder: string): string => `stc.studio.report.${folder}`;
export const TITLE_MAX = 90;

export function parseKept(raw: string | null): Kept {
  try {
    const v = JSON.parse(raw ?? "") as Partial<Kept> | null;
    const t = v?.title && typeof v.title === "object" ? v.title : {};
    const title: Kept["title"] = {};
    for (const l of ["en", "de"] as const) if (typeof t[l] === "string" && t[l]!.trim()) title[l] = t[l]!.slice(0, TITLE_MAX);
    return { title, lang: v?.lang === "en" || v?.lang === "de" ? v.lang : null, off: Array.isArray(v?.off) ? v.off.filter((x): x is string => typeof x === "string") : [] };
  } catch {
    return NOTHING_KEPT;
  }
}
export function readKept(folder: string, s: KeyStore = browserStorage()): Kept {
  try { return parseKept(s?.getItem(reportKey(folder)) ?? null); } catch { return NOTHING_KEPT; }
}
export function writeKept(folder: string, k: Kept, s: KeyStore = browserStorage()): void {
  try { s?.setItem(reportKey(folder), JSON.stringify(k)); } catch { /* storage refused: the settings hold for this visit */ }
}
