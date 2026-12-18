// Which Berlin map data the server reads (2026-12-15): the whole city on this computer, or the preview pack bundled in
// the repository, the square around the site (apps/studio/server/data/berlin_preview). The server's `site_map_data`
// says which, with the words the picker shows while on the preview (stc_studio/site.py `map_data`).
import { useEffect, useState } from "react";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { BRIEF } from "../texts/brief";
import { said } from "../texts/server";
import type { Code } from "../texts/server";

export type MapData =
  | { kind: "preview"; built: string | null; extent: [number, number, number, number] | null; words: string; /** the code of the server's sentence, once it sends one */ words_code?: Code }
  | { kind: "full" | "none" };

/** The line the picker shows, or null with the full data (or when the server does not say). */
export function previewLine(md: MapData | null): string | null {
  return md && md.kind === "preview" ? said(md.words, md.words_code) : null;
}

/** The words under the address search when nothing matches: the server's note on the preview (an address outside the
 *  preview area), else its error, else the plain words. */
export function noMatchWords(note: string | null, error: string | null): string {
  return note ?? error ?? textsIn(BRIEF).noAddress;
}

let asked: Promise<MapData | null> | null = null;

/** The server's answer, asked once per page (it does not change while the server runs). */
export function fetchMapData(): Promise<MapData | null> {
  asked ??= fetch("/api/studio/site_map_data").then(
    (r) => (r.ok ? (r.json() as Promise<MapData>) : null),
    () => null,
  );
  return asked;
}

export function useMapData(): MapData | null {
  const [md, setMd] = useState<MapData | null>(null);
  useEffect(() => {
    let on = true;
    void fetchMapData().then((d) => { if (on) setMd(d); });
    return () => { on = false; };
  }, []);
  return md;
}
