// The long texts in the language shown: a line's sentence in the brief's lists (criteria, goals, strategies,
// measures), the paragraphs of those files ("about this file", the paragraph over the room types table), the words of
// that table, how a measure is worked out behind its info button, and the pool's words on the step cards (a
// criterion's one line, "How it is measured", what it costs).
//
// English is what the files hold and is never touched. The German comes from the server (GET /api/texts `long`,
// texts/server.ts): by key the German of a text and the English it was written for (stc's long_de.json and the
// standard's own files: apps/studio/server/src/stc_studio/longtexts.py). A text is shown in German only while it is
// that English, spaces aside: a line a project added has no key, and a sentence a user or the studio agent reworded
// is no longer the standard's, so both are shown as written. The numbers in bold are a line's values, not its words:
// a line whose numbers alone were changed keeps its German sentence, with the line's own numbers in it (the bold
// pieces stand in the same order in both languages, so the n-th number of the German is the n-th of the file).
// Until the tables are in, and in English, every text is shown as it is. The line editor shows and saves the file's
// English.
import { getLang } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { BOLD_RE } from "../brief/bold";
import { serverTables } from "./server";
import type { LongTexts } from "./server";

const NBSP = "\u00a0";
const norm = (s: string): string => s.replace(/\s+/g, " ").trim();
const bolds = (s: string): string[] => [...s.matchAll(BOLD_RE)].map((m) => m[1]);
/** A text with its bold pieces emptied: its words without its numbers. */
const mask = (s: string): string => norm(s).replace(BOLD_RE, "****");
/** A number as the file writes it ("3.75 m", "15 %") in German: a decimal comma, the unit kept on its line. */
export const numberDe = (v: string): string => v.replace(/(\d)\.(\d)/g, "$1,$2").replace(/(\d) (?=\S)/g, `$1${NBSP}`);

const long = (l: Lang): LongTexts | undefined => (l === "en" ? undefined : serverTables(l)?.long ?? undefined);

function fill(en: string, de: string, text: string): string {
  const [was, now, to] = [bolds(en), bolds(text), bolds(de)];
  if (was.length !== now.length || was.length !== to.length) return text;      // a German that lost a number is not shown
  let i = -1;
  return de.replace(BOLD_RE, (m) => {
    i += 1;
    return now[i] === was[i] ? m : `**${numberDe(now[i])}**`;
  });
}

/** The text of `key` as shown: its German while `text` is the English the German was written for (spaces aside, the
 *  bold numbers aside, which are put into the German as the text has them); else `text` as it is. Bold marks stay. */
export function longSaid(key: string, text: string, l: Lang = getLang()): string {
  const t = long(l);
  const en = t?.en?.[key];
  const de = t?.de?.[key];
  if (!text || en === undefined || de === undefined || mask(en) !== mask(text)) return text;
  return fill(en, de, text);
}

/** A line's sentence (after its title, bold marks kept) of a file of the brief, by the line's id. */
export function sentenceSaid(file: string, id: string | null | undefined, sentence: string, l: Lang = getLang()): string {
  return id ? longSaid(`${file}/${id}`, sentence, l) : sentence;
}

/** A paragraph of a file of the brief (`kind` "intro": before its first heading; "paras": between its lines), found by
 *  its words among the standard's paragraphs of that file. */
export function paraSaid(file: string, kind: "intro" | "paras", text: string, l: Lang = getLang()): string {
  const t = long(l);
  if (!t || !text) return text;
  const want = mask(text);
  const pre = `${kind}/${file}/`;
  for (const k of Object.keys(t.en)) if (k.startsWith(pre) && mask(t.en[k]) === want) return longSaid(k, text, l);
  return text;
}

/** A cell of the room types table: a word by the table's own German, a number with a decimal comma; any other cell
 *  (a project's own type or column) as written. */
export function cellSaid(cell: string, l: Lang = getLang()): string {
  if (l === "en") return cell;
  const de = long(l)?.cells?.[cell];
  return de ?? (/^\d+\.\d+$/.test(cell) ? cell.replace(".", ",") : cell);
}

/** A text of the pool of criteria (`kind` "line": a criterion's one line; "how": how it is measured; "cost": what a
 *  cost means), by the criterion's id or the cost's. */
export function poolSaid(kind: "line" | "how" | "cost", id: string, english: string, l: Lang = getLang()): string {
  return longSaid(`pool/${kind}/${id}`, english, l);
}
