// The server's German sentences (server/text/de.json through /api/app/texts), loaded once: the page shows a sentence
// the server sends with ui's serverText, its English as sent, its German from this table by the sentence's code.
import { useEffect, useState } from "react";
import type { CodeTable, Lang, NameTables, ServerText } from "@spatialtimber/ui";
import { serverText } from "@spatialtimber/ui";

let de: CodeTable | undefined;
let names: Record<Lang, NameTables> | null = null;
let loading: Promise<void> | null = null;
const load = () => (loading ??= fetch("/api/app/texts").then((r) => r.json()).then((j) => { de = j.de; names = j.names ?? null; }).catch(() => { loading = null; }));

/** the table now (undefined until loaded: the English shows meanwhile) */
export const serverDe = () => de;

/** a sentence of this server or of stc in the language shown, stc's names (rooms, criteria) filled in */
export const said = (m: ServerText, l: Lang) => serverText(m, de, l, names?.[l]);

/** the first part of a not-valid why in the language shown: stc's sentence when the server sent its parts */
export function whyFirst(says: ServerText[] | undefined, why: string, l: Lang): string {
  return says?.length ? said(says[0], l) : serverText({ text: why.split(";")[0] }, de, l);
}

/** the table, and a draw again once it has come */
export function useServerDe(): CodeTable | undefined {
  const [, set] = useState(0);
  useEffect(() => { if (!de) load()?.then(() => set((n) => n + 1)); }, []);
  return de;
}
