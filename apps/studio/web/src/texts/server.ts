// A sentence the studio's server sent, in the language shown (ui rule 32).
//
// The server keeps every English field `X` as it was and sends beside it `X_code` (one sentence: {text, code, params},
// `code` null where the sentence has none yet) or `X_codes` (the sentences of an `X` joined with "; ", or one per item
// of a list `X`); see apps/studio/server/src/stc_studio/texts.py. The German lives with the server, in stc's tables
// (stc/src/stc/text/de.json), never in this page.
//
// How the tables reach the page: the server hands them out at GET /api/texts?lang=de (stc's own sentences of that
// language and its name tables: rooms, criteria, furniture pieces, ...), read once, the first time German is shown.
// So the page always fills the codes of the server it talks to, an English page asks for nothing, and until the answer
// is in (or on a server without the route) a sentence shows in English, as sent. The name tables also hold the titles
// the page shows by id (criteria, goals, strategies, their groups, the pool's criteria): texts/titles.ts.
import { useEffect, useState } from "react";
import { serverText, getLang, useLang } from "@spatialtimber/ui/lang";
import type { CodeParam, CodeTable, NameTables } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";

/** A sentence's code as the server sends it beside the English (`X_code`, an item of `X_codes`). */
export type Code = { text?: string | null; code?: string | null; params?: Record<string, CodeParam> | null } | null | undefined;
/** What GET /api/texts answers for one language. */
export type ServerTables = { lang: Lang; sentences: CodeTable; names: NameTables;
  /** the English titles of the lines a project may reword, by kind and id (texts/titles.ts; `measureline`: the
   *  standard's measures file, texts/performance.ts `lineTitle`) */
  english?: NameTables;
  /** the long texts (a line's sentence, a file's paragraphs, the pool's words): the English and the German by key,
   *  and the room types table's words (texts/long.ts); German only */
  long?: LongTexts | null };
/** What GET /api/texts hands over as `long`. */
export type LongTexts = { en: Readonly<Record<string, string>>; de?: Readonly<Record<string, string>>; cells?: Readonly<Record<string, string>> };

const SEP = "; ";      // how stc and the studio join whole sentences (`stc.text.joined`)
const tables: Partial<Record<Lang, ServerTables>> = {};
const asking: Partial<Record<Lang, Promise<void>>> = {};
const waiting = new Set<() => void>();

/** Hands the page a language's tables (the loader below, and the tests). */
export function setServerTables(t: ServerTables): void {
  tables[t.lang] = t;
  for (const f of [...waiting]) f();
}
/** The tables of `l` once they are in; undefined before. */
export const serverTables = (l: Lang): ServerTables | undefined => tables[l];

/** Asks the server for the tables of `l`, once; English needs none. A failed call may be asked again. */
export function loadServerTexts(l: Lang = getLang()): Promise<void> {
  if (l === "en" || tables[l]) return Promise.resolve();
  return (asking[l] ??= fetch(`/api/texts?lang=${l}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j: ServerTables) => setServerTables({ lang: l, sentences: j.sentences ?? {}, names: j.names ?? {}, english: j.english ?? {}, long: j.long ?? null }))
    .catch(() => { delete asking[l]; }));
}

const one = (text: string, c: Code, l: Lang): string | null => {
  const t = tables[l];
  if (!c?.code || !t || !(c.code in t.sentences)) return null;
  return serverText({ text, code: c.code, params: c.params }, t.sentences, l, t.names);
};

/** The server's sentence `text` in language `l`: given the English field and what stood beside it, `X_code` (one
 *  code) or `X_codes` (the codes of a sentence joined with "; "). English, no code, a code without German, or the
 *  tables not in yet: the English as sent. A joined sentence is German only when every part is. `sep`: what the
 *  server joined the parts with, when not "; " (a headline's " · "); whole sentences that follow each other with a
 *  blank (a plan's concept, a job's summary) are told by the English and need none. */
export function said(text: string | null | undefined, code?: Code | readonly Code[], l: Lang = getLang(), sep: string = SEP): string {
  if (text == null) return "";
  if (l === "en" || code == null) return text;
  if (!Array.isArray(code)) return one(text, code as Code, l) ?? text;
  if (!code.length) return text;
  const parts = (code as readonly Code[]).map((c) => (c?.text == null ? null : one(c.text, c, l)));
  const by = (code as readonly Code[]).map((c) => c?.text).join(" ") === text ? " " : sep;
  return parts.every((x): x is string => x !== null) ? parts.join(by) : text;
}

/** The words of a failed call in language `l`: the server's refusal by its `error_code` (an ApiError carries the
 *  answer in `data`), else the error's own message. */
export function saidError(e: unknown, l: Lang = getLang()): string {
  const text = e instanceof Error ? e.message : String(e);
  const data = (e as { data?: { error?: unknown; error_code?: Code } } | null)?.data;
  return data && typeof data.error === "string" && data.error === text ? said(text, data.error_code, l) : text;
}

/** In a component: `const say = useSaid()`, then `say(x.note, x.note_code)`. It asks for the tables when German is
 *  shown and draws again once they are in. */
export function useSaid(): (text: string | null | undefined, code?: Code | readonly Code[]) => string {
  const l = useServerTexts();
  return (text, code) => said(text, code, l);
}

/** In a component that shows a name of the server's tables (a title: texts/titles.ts): asks for the tables when
 *  German is shown and draws again once they are in. Gives the language shown. */
export function useServerTexts(): Lang {
  const l = useLang();
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    waiting.add(f);
    void loadServerTexts(l);
    return () => { waiting.delete(f); };
  }, [l]);
  return l;
}
