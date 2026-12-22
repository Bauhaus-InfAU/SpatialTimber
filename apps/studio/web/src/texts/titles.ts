// The titles of criteria, goals, strategies and measures, of their groups and of the pool's criteria, in the language
// shown. English is what the files hold and is never touched: a line of the brief (`**Title.** sentence`), a heading
// of a brief file, a criterion of the pool (apps/studio/server/src/stc_studio/criteria_pool.json). The German of a
// title lives in one place only:
//
//   criteria, goals, strategies    stc's name tables `criterion`, `goal`, `strategy`, by the line's id
//   headings of the brief's files  stc's table `briefgroup`, by the English heading
//   the pool's criteria, groups    stc's tables `pool` (by id) and `poolgroup` (by the English name)
//   lines of the measures file     this page's own table (texts/performance.ts `fileLineName`), as the Performance panel
//
// stc's tables come from the server (GET /api/texts, texts/server.ts), with the English titles of the first three
// beside them (`english`, which also holds the titles of the standard's measures file, `measureline`, for the
// Performance panel's rows). A title is shown in German only while it is the standard's: a line a project added has no
// id in the tables, and a title a user or the studio agent reworded is no longer the table's English, so both are
// shown as written. Only the title changes; a line's sentence stays as the file has it. Until the tables are in, and
// in English, every title is shown as it is.
import { getLang } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { splitTitle } from "../brief/bold";
import { fileLineName } from "./performance";
import { serverTables } from "./server";

export type LineKind = "criterion" | "goal" | "strategy";
export type NameKind = "pool" | "poolgroup" | "briefgroup" | "cellrow" | "regrule" | "regdocument";
const KIND: Readonly<Record<string, LineKind>> = { criteria: "criterion", goals: "goal", strategies: "strategy" };

/** A title without the full stop a brief file ends it with. */
const bare = (t: string): string => t.replace(/[.\s]+$/, "");

/** The title of the line `id` of `kind` as shown: German by its id while `title` is the standard's English title
 *  (its full stop kept as written), else `title` as it is. */
export function titleSaid(kind: LineKind, id: string | null | undefined, title: string, l: Lang = getLang()): string {
  if (l === "en" || !id || !title) return title;
  const t = serverTables(l);
  const en = t?.english?.[kind]?.[id];
  const own = t?.names?.[kind]?.[id];
  const b = bare(title);
  return en !== undefined && own !== undefined && b === en ? own + title.slice(b.length) : title;
}

/** The same by the brief's file ("criteria", "goals", "strategies"); a title of another file stays as it is. */
export function lineSaid(file: string, id: string | null | undefined, title: string, l: Lang = getLang()): string {
  const kind = KIND[file];
  return kind ? titleSaid(kind, id, title, l) : title;
}

/** A name of a registry no project rewords (the pool's criteria by id, its groups, the headings of the brief's files,
 *  a row of the room tables, a regulation document the studio holds and the number of one of its rules, by their
 *  English): German from the table, else `english`. */
export function nameSaid(kind: NameKind, key: string, english: string = key, l: Lang = getLang()): string {
  return l === "en" ? english : serverTables(l)?.names?.[kind]?.[key] ?? english;
}

/** The number of a rule as shown: a number with a word in it of a regulation the studio holds ("12.3 (3), bedrooms") in
 *  the language shown, any other as the document has it. The English stays the rule's key everywhere. */
export const ruleNoSaid = (rule: string, l: Lang = getLang()): string => nameSaid("regrule", rule, rule, l);
/** A document's name as shown: a regulation the studio holds by its name in the language shown ("WFB 2023 (Bayern),
 *  ..."), any other as it was given. */
export const documentSaid = (document: string, l: Lang = getLang()): string => nameSaid("regdocument", document, document, l);

/** What `entryTitle` reads of an entry of the brief. */
type Entry = { id?: string | null; text: string; origin?: "master" | "changed" | "own"; master_text?: string; titled?: boolean };

/** The title of an entry of a brief file as its row shows it: `title` (the line's own, the standard's for an untitled
 *  line, or the start of its sentence: `itemView`) in the language shown. Criteria, goals and strategies by `lineSaid`;
 *  a line of the measures file by the page's own names (`fileLineName`) while its title is the standard's, which the
 *  server says by the line's `origin` (the standard's line, or one changed whose title is still the standard's). */
export function entryTitle(file: string, it: Entry, title: string, l: Lang = getLang()): string {
  if (l === "en" || !it.id) return title;
  if (file !== "measures") return lineSaid(file, it.id, title, l);
  const standard = it.origin === "master" || (it.origin === "changed" && splitTitle(it.master_text ?? "").title === splitTitle(it.text).title && splitTitle(it.text).title !== null);
  if (!standard) return title;
  const b = bare(title);
  return fileLineName(it.id, b, l) + title.slice(b.length);
}
