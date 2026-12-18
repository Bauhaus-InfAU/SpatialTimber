// The ensemble's language, English or German, one state for every page (the project lead, 2026-12-17: "a De/EN
// switch in each app and German version of all apps and launcher").
//
// Where it lives: a cookie `st-lang` on the host. Cookies are kept per host, not per port, so every page on
// 127.0.0.1 (the launcher on 8760, the tools on 8765 to 8775) reads the same one; localStorage could not, it is per
// port. A `?lang=de` or `?lang=en` in a page's address wins over the cookie and is stored (the launcher hands it on
// with `withLang`, which also carries the language across hosts, 127.0.0.1 to localhost). On a first visit with
// neither, English (the project lead, 2026-12-17: English by default, German when picked, on the launcher or anywhere).
//
// Texts: English is the source and the fallback. A tool keeps its texts in one table, `texts({...})`, each entry
// `[English, German]`; a German not written yet is `null`, which shows in development as the English in angle quotes
// ⟨...⟩ (and is listed by `missingGerman`, for a test), and in a build as English.
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";

export type Lang = "en" | "de";
export const LANGS: readonly Lang[] = ["en", "de"];
const COOKIE = "st-lang";
const YEAR_S = 365 * 24 * 3600;

const isLang = (v: unknown): v is Lang => v === "en" || v === "de";
const hasDom = () => typeof document !== "undefined";

function readCookie(): Lang | null {
  if (!hasDom()) return null;
  const m = document.cookie.match(/(?:^|;\s*)st-lang=(en|de)\b/);
  return m ? (m[1] as Lang) : null;
}
function writeCookie(l: Lang): void {
  if (!hasDom()) return;
  try { document.cookie = `${COOKIE}=${l}; path=/; max-age=${YEAR_S}; SameSite=Lax`; } catch { /* cookies off */ }
}
function fromAddress(): Lang | null {
  if (typeof location === "undefined") return null;
  try { const v = new URLSearchParams(location.search).get("lang"); return isLang(v) ? v : null; } catch { return null; }
}
/** The browser's language: German when its first language is German, else English. Not used for the default (English,
 *  the project lead's decision); kept for a page that wants to offer German to a German browser. */
export function browserLang(): Lang {
  if (typeof navigator === "undefined") return "en";
  const first = (navigator.languages?.[0] ?? navigator.language ?? "en").toLowerCase();
  return first.startsWith("de") ? "de" : "en";
}

let current: Lang = "en";
/** set by `fixLang`: this app shows only that language */
let fixed: Lang | null = null;
const listeners = new Set<() => void>();
function show(l: Lang): void { if (hasDom()) document.documentElement.lang = l; }

/** Reads the language once, when ui is first imported: the address, else the cookie, else the browser's. */
function init(): void {
  if (!hasDom()) return;
  const addr = fromAddress();
  current = addr ?? readCookie() ?? "en";
  if (addr) {
    writeCookie(addr);
    // the address keeps no ?lang= once it is stored, so a reload follows the switch, not the old link
    try { const u = new URL(location.href); u.searchParams.delete("lang"); history.replaceState(history.state, "", u.toString()); } catch { /* no history */ }
  }
  show(current);
  // another page (another port, another tab) may have switched: read the cookie again when this page comes back
  const again = () => { const c = readCookie(); if (!fixed && c && c !== current) { current = c; show(c); listeners.forEach((f) => f()); } };
  window.addEventListener("focus", again);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) again(); });
}
init();

/** The language now, for code outside React (a canvas label, a file name). */
export function getLang(): Lang { return current; }
/** Switches the language of this page and of every page opened after it; `<html lang>` follows. */
export function setLang(l: Lang): void {
  if (!isLang(l)) return;
  writeCookie(l);
  if (fixed || l === current) return;
  current = l; show(l);
  listeners.forEach((f) => f());
}
/** Fixes this app's language, whatever the cookie or `?lang=` say: for an app whose own texts are not translated yet
 *  (the project lead, 2026-12-18: the Design Studio stays English until its German is in). Call it once in the app's
 *  entry, before the first render: `fixLang("en")`. The header's switch hides; the cookie is left as the visitor set it,
 *  so the other tools and the home page keep their German, and the header's home link carries the visitor's choice. */
export function fixLang(l: Lang): void {
  if (!isLang(l)) return;
  fixed = l;
  if (l !== current) { current = l; listeners.forEach((f) => f()); }
  show(l);
}
/** The language fixed by `fixLang`, or null when the visitor's choice applies. */
export function fixedLang(): Lang | null { return fixed; }
/** The visitor's choice (the cookie), even in an app with a fixed language; for links to other pages. */
export function visitorLang(): Lang { return fixed ? readCookie() ?? "en" : current; }
/** Calls `f` on every switch; returns the call that stops it. */
export function onLang(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; }
/** The language now; the component draws again on a switch. */
// The server snapshot is the language now too: no page here is rendered on a server, and a node test can render a
// component in German after setLang("de") or fixLang("de") (asked by the studio, 2026-12-18).
export function useLang(): Lang { return useSyncExternalStore(onLang, getLang, getLang); }

/** `url` with the language in its address (`?lang=de`), for a link to another page of the ensemble: the cookie
 *  already carries it on the same host, this carries it to any host. Leaves a url with a #fragment intact. */
export function withLang(url: string, l: Lang = current): string {
  try {
    const u = new URL(url, typeof location === "undefined" ? "http://127.0.0.1/" : location.href);
    u.searchParams.set("lang", l);
    return u.toString();
  } catch { return url; }
}

// ---- texts ----------------------------------------------------------------------------------------------------------
type Fn = (...a: never[]) => ReactNode;
/** One text in both languages: `[English, German]`; German `null` while not written yet. A text with values is a
 *  function in both: `[(n: number) => \`${n} rooms\`, (n: number) => \`${n} Räume\`]`. A rich text (a bold
 *  word, a link or a component in the sentence) is a function that returns JSX in both, the slot where each language
 *  needs it: `[(b: ReactNode) => <>Pick {b} first</>, (b: ReactNode) => <>Zuerst {b} wählen</>]`; a table with JSX lives
 *  in a .tsx file. */
export type TextEntry = readonly [string, string | null] | readonly [Fn, Fn | null];
export type TextTable = Record<string, TextEntry>;
/** A table's texts in one language: strings stay strings, functions stay functions. */
export type Texts<T extends TextTable> = { [K in keyof T]: T[K][0] };

/** A tool's (or ui's) text table, typed: `const T = texts({ run: ["Run", "Berechnen"] })`. Returns it unchanged. */
export function texts<T extends TextTable>(table: T): T { return table; }

const dev = (() => { try { return !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV; } catch { return false; } })();
const warned = new Set<string>();
const mark = (s: string) => (dev ? `⟨${s}⟩` : s);
export function missing(key: string, en: string | Fn): string | Fn {
  if (dev && !warned.has(key)) { warned.add(key); console.warn(`[lang] no German yet for "${key}"`); }
  return typeof en === "function" ? (((...a: never[]) => { const r = (en as Fn)(...a); return typeof r === "string" ? mark(r) : r; }) as Fn) : mark(en);
}

const cache = new WeakMap<TextTable, Partial<Record<Lang, unknown>>>();
/** A table's texts in language `l`, for code outside React. */
export function textsIn<T extends TextTable>(table: T, l: Lang = current): Texts<T> {
  let byLang = cache.get(table);
  if (!byLang) { byLang = {}; cache.set(table, byLang); }
  const hit = byLang[l];
  if (hit) return hit as Texts<T>;
  const out: Record<string, unknown> = {};
  for (const [k, [en, de]] of Object.entries(table)) out[k] = l === "en" ? en : de === null ? missing(k, en) : de;
  byLang[l] = out;
  return out as Texts<T>;
}
/** A table's texts in the language now; the component draws again on a switch. */
export function useTexts<T extends TextTable>(table: T): Texts<T> { return textsIn(table, useLang()); }
/** The keys of a table without German yet. A tool's test: `assert.deepEqual(missingGerman(T), [])`. */
export function missingGerman(table: TextTable): string[] { return Object.entries(table).filter(([, e]) => e[1] === null).map(([k]) => k); }
/** Either word by the language now, for a one-off in ui itself (`say("Close", "Schließen")`); a tool uses a table. */
export function say(en: string, de: string, l: Lang = current): string { return l === "de" ? de : en; }

// ---- numbers --------------------------------------------------------------------------------------------------------
const nf = new Map<string, Intl.NumberFormat>();
function format(l: Lang, digits: number, group: boolean): Intl.NumberFormat {
  const key = `${l}${digits}${group ? "g" : ""}`;
  let f = nf.get(key);
  if (!f) { f = new Intl.NumberFormat(l === "de" ? "de-DE" : "en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: group }); nf.set(key, f); }
  return f;
}
/** A number in language `l`: `digits` after the point (decimal comma in German). Thousands: English groups from
 *  1,000 on ("2,136"; the project lead, 2026-12-18), German from 10 000 on ("2136", "12.500", as DIN 5008 allows). Units are written after it by the caller, as before:
 *  `${num(a, 1)} m²`. NaN and Infinity give "–". */
export function num(v: number, digits = 0, l: Lang = current): string {
  if (!Number.isFinite(v)) return "–";
  return format(l, digits, Math.abs(v) >= (l === "en" ? 1000 : 10000)).format(v);
}
/** A share 0..1 as a percentage, `digits` after the point, a space before the sign as ui writes it in both languages:
 *  "42 %", "37,5 %". */
export function pct(share: number, digits = 0, l: Lang = current): string {
  if (!Number.isFinite(share)) return "–";
  return num(share * 100, digits, l) + " %";
}
/** One of two words by count: `plural(n, "room", "rooms")`. German has the same two forms for counts ("1 Raum",
 *  "2 Räume"): a table entry with a count is `[(n: number) => en, (n: number) => de]`, each using plural. */
export function plural(n: number, one: string, other: string): string { return n === 1 ? one : other; }
/** Items as one list: "A, B and C" / "A, B und C" (`or`: "A, B or C" / "A, B oder C"). */
export function list(items: string[], l: Lang = current, or = false): string {
  if (items.length < 2) return items[0] ?? "";
  const last = l === "de" ? (or ? " oder " : " und ") : or ? " or " : " and ";
  return items.slice(0, -1).join(", ") + last + items[items.length - 1];
}
/** A value with its unit, the space kept: `unit(40, 2, "m")` "40,00 m"; `unit(72.45, 1, "m²")` "72,5 m²". */
export function unit(v: number, digits: number, u: string, l: Lang = current): string { return Number.isFinite(v) ? `${num(v, digits, l)} ${u}` : "–"; }
/** A duration in seconds, rounded to what reads: "45 s", "3 min", "2 min 30 s" under 10 min, "1 h 20 min". */
export function duration(seconds: number, l: Lang = current): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "–";
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 600) { const m = Math.floor(s / 60), r = s % 60; return r ? `${m} min ${r} s` : `${m} min`; }
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${num(h, 0, l)} h ${r} min` : `${num(h, 0, l)} h`;
}
/** Money in euro, whole euros unless `digits`: "1.250 €" in German, "€1,250" in English. */
export function money(v: number, digits = 0, l: Lang = current): string {
  if (!Number.isFinite(v)) return "–";
  return new Intl.NumberFormat(l === "de" ? "de-DE" : "en-GB", { style: "currency", currency: "EUR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}

/** `num` and `pct` bound to the language now; the component draws again on a switch. */
export function useNumbers(): {
  lang: Lang; num: (v: number, digits?: number) => string; pct: (share: number, digits?: number) => string; when: (d: Date | number, kind?: "time" | "date" | "datetime") => string;
  list: (items: string[], or?: boolean) => string; unit: (v: number, digits: number, u: string) => string; duration: (seconds: number) => string; money: (v: number, digits?: number) => string;
} {
  const l = useLang();
  return { lang: l, num: (v, d = 0) => num(v, d, l), pct: (s, d = 0) => pct(s, d, l), when: (d, k) => when(d, k, l), list: (x, or) => list(x, l, or), unit: (v, d, u) => unit(v, d, u, l), duration: (s) => duration(s, l), money: (v, d) => money(v, d, l) };
}

// ---- dates and times ------------------------------------------------------------------------------------------------
const df = new Map<string, Intl.DateTimeFormat>();
function dateFormat(l: Lang, kind: "time" | "date" | "datetime"): Intl.DateTimeFormat {
  const key = l + kind;
  let f = df.get(key);
  if (!f) {
    const o: Intl.DateTimeFormatOptions = kind === "time" ? { hour: "2-digit", minute: "2-digit" } : kind === "date" ? { day: "numeric", month: "long", year: "numeric" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" };
    f = new Intl.DateTimeFormat(l === "de" ? "de-DE" : "en-GB", o); df.set(key, f);
  }
  return f;
}
/** A moment in language `l`: "time" 14:05 in both; "date" 17 December 2026 / 17. Dezember 2026; "datetime" 17 Dec, 14:05 / 17. Dez., 14:05. */
export function when(d: Date | number, kind: "time" | "date" | "datetime" = "time", l: Lang = current): string {
  const t = typeof d === "number" ? new Date(d) : d;
  return Number.isFinite(t.getTime()) ? dateFormat(l, kind).format(t) : "–";
}

/** Gives an exported object (a measure, a menu action) its German in place: each field named in `de` reads German
 *  while German is on, else its own value. The object keeps its type and its English, so code that reads `m.label`
 *  needs no change. Returns the object. (A copy made with {...o} keeps the language of the moment it was made.) */
export function withGerman<T extends object>(o: T, de: { [K in keyof T]?: T[K] }): T {
  for (const k of Object.keys(de) as (keyof T)[]) {
    const en = o[k], d = de[k];
    Object.defineProperty(o, k, { get: () => (current === "de" ? d : en), enumerable: true, configurable: true });
  }
  return o;
}
