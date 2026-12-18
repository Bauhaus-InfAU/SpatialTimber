// Sentences a server sends, in either language (agreed with the studio, 2026-12-17). A server keeps its English words
// as ever (`text`, byte for byte) and sends beside them a `code` and its `params`: raw values, never formatted. The
// sentences themselves live with their server, one table per language (stc/text/en.json and de.json); ui fills them.
// The template syntax is a contract shared with stc's Python `say(code, params, lang)`; tests/lang-golden.json holds
// the examples both must give (README, "Templates of a server's sentences").
//
//   {name}              the value as sent: a string as it is, a number with as many digits as sent
//   {name:kind}         the value through a kind: num, m, m2, pct, duration, list, room, apt, or a name table's kind
//   {name:kind:2}       the same with 2 digits (num, m, m2, pct)
//   {name:kind:~1}      at most 1 digit, none when the value is whole at that precision: "9 m²", "9,5 m²"
//   {name:list:kind}    a list of ids, each named through kind (room, apt or a name table's kind), then joined
//   {name:commas}       a list joined by commas alone, no "and"; {name:commas:kind} names each id first
//   {name}              with a whole sentence as the value ({text, code, params}): that sentence, filled in turn
//   a numbered id without a name of its own ("Bedroom 2") takes its base's name and keeps the number
//   {name|one|other}    the word for one or for many, by the number in `name`
import { duration, getLang, list, missing, num, pct, unit } from "./lang";
import type { Lang } from "./lang";
import { ROOM_NAME_DE, aptType, roomName } from "./plan";

/** A slot's value as a server sends it: a string, a number, a list of strings (for `:list`), or a whole sentence. */
export type CodeParam = string | number | string[] | ServerText;
/** A server's sentence: its English as ever, and beside it its code and the code's values. */
/** `code` and `params` may come as null from a server (stc sends `code: null` for a sentence without one). */
export type ServerText = { text: string; code?: string | null; params?: Record<string, CodeParam> | null };
/** One language's sentences by code: templates in the syntax above. */
export type CodeTable = Record<string, string>;
/** Names by id for a slot of that kind (`{c:criterion}`): `{ criterion: { daylight: "Belichtung" } }`, in the language shown. */
export type NameTables = Record<string, Record<string, string>>;

const DIGITS: Record<string, number> = { m: 2, m2: 1, pct: 0 };
const UNIT: Record<string, string> = { m: "m", m2: "m²" };
const SLOT = /\{(\w+)(?:\|([^|{}]*)\|([^|{}]*)|:(\w+)(?::(~?\d+|\w+))?)?\}/g;

function asNumber(v: CodeParam): number { return typeof v === "number" ? v : Number(v); }
function isSentence(v: CodeParam): v is ServerText { return typeof v === "object" && !Array.isArray(v); }
function sent(v: number): number { return Math.min((String(v).split(".")[1] ?? "").length, 6); }
/** digits for `v`: "2" is 2; "~1" is 1 unless `v` rounded to 1 digit is whole, then 0 */
function digitsOf(dg: string | undefined, v: number): number | undefined {
  if (dg === undefined || !/^~?\d+$/.test(dg)) return undefined;
  if (dg[0] !== "~") return Number(dg);
  const n = Number(dg.slice(1)), r = Number(v.toFixed(n));
  return Number.isInteger(r) ? 0 : n;
}
function named1(kind: string, v: string, l: Lang, names?: NameTables): string | undefined {
  if (kind === "room") { const n = roomName(v, l); return n === v && l === "de" && !(v in ROOM_NAME_DE) ? undefined : n; }
  if (kind === "apt") return aptType(v, l);
  return names?.[kind]?.[v];
}
/** an id by its kind; a numbered id without its own name ("Bedroom 2") is its base's name and the number */
function named(kind: string, v: string, l: Lang, names?: NameTables): string {
  const n = named1(kind, v, l, names);
  if (n !== undefined) return n;
  const m = /^(.*\S)\s+(\d+)$/.exec(v);
  const b = m ? named1(kind, m[1], l, names) : undefined;
  return b !== undefined && m ? `${b} ${m[2]}` : v;
}

/** A template filled with `params` in language `l` (the syntax above). A slot without a value stays as written.
 *  `table` holds language `l`'s sentences by code, for a slot whose value is a sentence of its own: that sentence is
 *  its code's template, filled; its English `text` when the table has no such code. */
export function fillTemplate(tpl: string, params: Record<string, CodeParam> = {}, l: Lang = getLang(), names?: NameTables, table?: CodeTable): string {
  return tpl.replace(SLOT, (all, key: string, one?: string, other?: string, kind?: string, dg?: string) => {
    const v = params[key];
    if (v === undefined) return all;
    if (isSentence(v)) {
      const t = v.code ? table?.[v.code] : undefined;
      return t === undefined ? v.text : fillTemplate(t, v.params ?? {}, l, names, table);
    }
    if (one !== undefined) return asNumber(v) === 1 ? one : other ?? "";
    const d = digitsOf(dg, asNumber(v));
    if (!kind) return typeof v === "number" ? num(v, sent(v), l) : Array.isArray(v) ? list(v, l) : v;
    switch (kind) {
      case "num": return num(asNumber(v), d ?? sent(asNumber(v)), l);
      case "m": case "m2": return unit(asNumber(v), d ?? DIGITS[kind], UNIT[kind], l);
      case "pct": return pct(asNumber(v), d ?? DIGITS.pct, l);
      case "duration": return duration(asNumber(v), l);
      case "list": {
        const items = Array.isArray(v) ? v : [String(v)];
        return list(dg && !/^~?\d+$/.test(dg) ? items.map((x) => named(dg, x, l, names)) : items, l);
      }
      case "commas": {
        const items = Array.isArray(v) ? v : [String(v)];
        return (dg && !/^~?\d+$/.test(dg) ? items.map((x) => named(dg, x, l, names)) : items).join(", ");
      }
      default: return named(kind, String(v), l, names);
    }
  });
}

/** A server's sentence in language `l`. English: its `text` as sent (a record stored before codes existed has only
 *  that). German: the template of its `code` in `de`, filled. A code without German, or no code, shows the English
 *  (marked ⟨...⟩ in development). */
export function serverText(m: ServerText | string, de: CodeTable | undefined, l: Lang = getLang(), names?: NameTables): string {
  const msg = typeof m === "string" ? { text: m } : m;
  if (l === "en") return msg.text;
  const tpl = msg.code ? de?.[msg.code] : undefined;
  return tpl === undefined ? (missing(msg.code ?? msg.text, msg.text) as string) : fillTemplate(tpl, msg.params ?? {}, l, names, de);
}

/** The codes of `en` without a German in `de`, for a test over a server's tables. */
export function missingCodes(en: CodeTable, de: CodeTable): string[] { return Object.keys(en).filter((k) => !(k in de)); }
