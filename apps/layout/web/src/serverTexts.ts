// The server's German sentences (server/text/de.json through /api/app/texts), loaded once: the page shows a sentence
// the server sends with ui's serverText, its English as sent, its German from this table by the sentence's code.
import { useEffect, useState } from "react";
import type { CodeTable } from "@spatialtimber/ui";

let de: CodeTable | undefined;
let loading: Promise<void> | null = null;
const load = () => (loading ??= fetch("/api/app/texts").then((r) => r.json()).then((j) => { de = j.de; }).catch(() => { loading = null; }));

/** the table now (undefined until loaded: the English shows meanwhile) */
export const serverDe = () => de;

/** the table, and a draw again once it has come */
export function useServerDe(): CodeTable | undefined {
  const [, set] = useState(0);
  useEffect(() => { if (!de) load()?.then(() => set((n) => n + 1)); }, []);
  return de;
}
