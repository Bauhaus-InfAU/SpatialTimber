// Which Berlin map data the server reads (2026-12-15): the whole city on this computer, or the preview pack bundled in
// the repository, the square around the site (apps/studio/server/data/berlin_preview). The server's `site_map_data`
// says which, with the words the picker shows while on the preview (stc_studio/site.py `map_data`). Since there are
// several cities it lists those whose map data is on the server's computer (`cities_data`): the page offers these.
import { useEffect, useState } from "react";
import { textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { BRIEF } from "../texts/brief";
import { SITE } from "../texts/site";
import { said } from "../texts/server";
import type { Code } from "../texts/server";
import { CITIES, isCity } from "./sites";
import type { CityId } from "./sites";

export type MapData =
  | { kind: "preview"; built: string | null; extent: [number, number, number, number] | null; words: string; /** the code of the server's sentence, once it sends one */ words_code?: Code }
  /** the data covers only a part of the city (the `extent` of its city.json) */
  | { kind: "part"; extent: [number, number, number, number]; words: string; words_code?: Code }
  | { kind: "full" | "none" };

/** The line the picker shows, or null with the full data (or when the server does not say). */
export function previewLine(md: MapData | null): string | null {
  return md && (md.kind === "preview" || md.kind === "part") ? said(md.words, md.words_code) : null;
}

/** The words under the address search when nothing matches: the server's note on the preview (an address outside the
 *  preview area), else its error, else the plain words, which name the cities searched. */
export function noMatchWords(note: string | null, error: string | null, cities: readonly CityId[] = ["berlin"]): string {
  return note ?? error ?? textsIn(BRIEF).noAddress(cities);
}

/** A city the server offers (`site_map_data?city=all`): its map data, where its 3D view opens when no building is picked
 *  there (`home`, metres of its UTM zone), and the credit its data asks for, with the codes of its sentences. */
export type CityData = MapData & { id: CityId; home?: [number, number] | null; credit?: string; credit_codes?: Code[] };

/** The cities in the server's answer that this page knows; a server that knows only Berlin answers with Berlin's map data. */
export function citiesIn(doc: unknown): CityData[] {
  const d = doc as { cities?: CityData[]; kind?: string } | null;
  if (!d) return [];
  if (!Array.isArray(d.cities)) return d.kind ? [{ ...(d as MapData), id: "berlin" }] : [];
  return d.cities.filter((c) => isCity(c?.id));
}

let asked: Promise<CityData[]> | null = null;

/** The cities, asked once per page (they do not change while the server runs); empty when the server does not say. */
export function fetchCities(): Promise<CityData[]> {
  asked ??= fetch("/api/studio/site_map_data?city=all").then(
    (r) => (r.ok ? r.json().then(citiesIn) : []),
    () => [],
  );
  return asked;
}

const NONE: CityData[] = [];
export function useCities(): CityData[] {
  const [cities, setCities] = useState<CityData[]>(NONE);
  useEffect(() => {
    let on = true;
    void fetchCities().then((d) => { if (on) setCities(d); });
    return () => { on = false; };
  }, []);
  return cities;
}

/** The ids of the cities offered, Berlin alone while (or where) the server names none. */
export const offeredIds = (cities: readonly CityData[]): CityId[] => (cities.length ? cities.map((c) => c.id) : ["berlin"]);
/** The city of a building without a site: Berlin, unless only another one is offered. */
export const defaultCity = (cities: readonly CityData[]): CityId => { const ids = offeredIds(cities); return ids.includes("berlin") ? "berlin" : ids[0]; };

/** Where a city's 3D view opens when no building is picked there, in its scene; its origin when the server names none. */
export function homeIn(cities: readonly CityData[], city: CityId): { x: number; z: number } {
  const h = cities.find((c) => c.id === city)?.home, o = CITIES[city].origin;
  return h ? { x: h[0] - o.e0, z: o.n0 - h[1] } : { x: 0, z: 0 };
}

/** A credit longer than this does not fit on one line under the view: it takes two (styles/site.css, canvas3.css `long`), so
 *  no part of it is cut off. Berlin's fits. */
export const creditClass = (name: string, text: string): string => (text.length > 120 ? `${name} long` : name);

/** The credit under a city's 3D view: Berlin's is a text of the page (texts/site.ts), another city's the server's, in the
 *  language shown. */
export function cityCredit(cities: readonly CityData[], city: CityId, lang: Lang): string {
  if (city === "berlin") return textsIn(SITE, lang).credit;
  const c = cities.find((x) => x.id === city);
  return said(c?.credit, c?.credit_codes, lang);
}
