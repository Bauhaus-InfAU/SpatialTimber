// The address search of the Building step (H290; DESIGN.md 5.13 b; IN80, IN81): the addresses of a site's buildings
// (public/sites/<site>/addresses.json, made by tools/site_addresses.py from ALKIS, dl-de/zero-2.0) and the match of
// what is typed against them; and the server's search over the cities it offers. No three.js and no React here.
import { isCity } from "./sites";
import type { CityId } from "./sites";

/** One address: street and house number, a point inside its footprint (metres of its city's scene), the mesh of the site
 *  model, its building in the city's data (`u`, from the server's search), and its city (the block's own file names none:
 *  its site's). */
export type Address = { a: string; s: string; n: string; x: number; z: number; b: string | null; u?: string; city?: CityId };
export type AddressFile = { format: string; site: string; licence: string; addresses: Address[] };

/** Lower case, umlauts and sharp s spelled out, "str." and "strasse" as one word, spaces folded. */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/str\.?(?=\s|\d|$)/g, "strasse")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** The addresses that match what is typed, best first: every word typed starts a word of the address (the street's
 *  words may run together, "mendelstr" finds "Mendelstraße"); a number typed must start the house number. The
 *  addresses without a building of the model are left out (nothing could be picked). */
export function matchAddresses(list: readonly Address[], query: string, max = 8): Address[] {
  const q = fold(query);
  if (!q) return [];
  const words = q.split(" ");
  const nums = words.filter((w) => /^\d/.test(w));
  const text = words.filter((w) => !/^\d/.test(w));
  const scored: { a: Address; score: number }[] = [];
  for (const a of list) {
    if (!a.b) continue;
    const street = fold(a.s);
    const sw = street.split(" ");
    const num = fold(a.n).replace(/ /g, "");
    let ok = true;
    let score = 0;
    for (const w of text) {
      if (sw.some((x) => x.startsWith(w))) score += sw.some((x) => x === w) ? 2 : 1;
      else if (street.replace(/ /g, "").startsWith(w)) score += 1;
      else { ok = false; break; }
    }
    if (!ok) continue;
    for (const n of nums) {
      if (num === n) score += 3;
      else if (num.startsWith(n)) score += 1;
      else { ok = false; break; }
    }
    if (ok) scored.push({ a, score });
  }
  const numKey = (n: string) => { const m = /^(\d+)(.*)$/.exec(n); return m ? [Number(m[1]), m[2]] as const : [1e9, n] as const; };
  scored.sort((x, y) => y.score - x.score || x.a.s.localeCompare(y.a.s, "de") || numKey(x.a.n)[0] - numKey(y.a.n)[0] || numKey(x.a.n)[1].localeCompare(numKey(y.a.n)[1]));
  return scored.slice(0, max).map((x) => x.a);
}

/** The addresses of a building of the model, as one line ("Mendelstraße 12, 14"), or null. */
export function addressOf(list: readonly Address[], meshes: readonly string[]): string | null {
  const set = new Set(meshes);
  const by = new Map<string, string[]>();
  for (const a of list) if (a.b && set.has(a.b)) by.set(a.s, [...(by.get(a.s) ?? []), a.n]);
  if (!by.size) return null;
  return [...by.entries()].map(([s, ns]) => `${s} ${ns.join(", ")}`).join("; ");
}

/** Load a site's addresses; an empty list when the file is missing (the search then says so). */
export async function loadAddresses(url: string): Promise<Address[]> {
  try {
    const r = await fetch(url);
    if (!r.ok) return [];
    const doc = (await r.json()) as AddressFile;
    return Array.isArray(doc.addresses) ? doc.addresses : [];
  } catch {
    return [];
  }
}

/** The addresses of a whole city that match (R29): the server's `site_search` over its index (the page holds only its own
 *  block's addresses; the whole city's, 380,435 of them in Berlin, stay on the server). `all`: of every city offered, those
 *  of `city`, the one in use, first. They carry no building yet (`b` null): the buildings around them are loaded when one is
 *  chosen (src/site/area.ts). An empty list when the server has no index (it says why in `error`). */
export async function searchCities(query: string, city: CityId, all: boolean, signal?: AbortSignal): Promise<{ addresses: Address[]; error: string | null; note: string | null }> {
  try {
    const r = await fetch(`/api/studio/site_search?q=${encodeURIComponent(query)}${all ? `&city=all&first=${city}` : `&city=${city}`}`, { signal });
    if (!r.ok) return { addresses: [], error: `HTTP ${r.status}`, note: null };
    // 2026-12-15: `note` on the preview map data, when nothing in its area matches (src/site/mapData.ts)
    const d = (await r.json()) as { addresses?: Address[]; error?: string; note?: string };
    return { addresses: (d.addresses ?? []).map((a) => ({ ...a, b: null, city: isCity(a.city) ? a.city : city })), error: d.error ?? null, note: d.note ?? null };
  } catch (e) {
    return { addresses: [], error: (e as Error).name === "AbortError" ? null : String(e), note: null };
  }
}

/** The places kept in the list for the other cities when the city in use fills it alone. */
export const OTHER_CITIES = 3;
/** The list the search shows: the block's own matches first (they have their building), then the server's, without
 *  the addresses the block already offers. With `first`, the city in use: its matches stand before those of the other
 *  cities, which keep up to `OTHER_CITIES` places, so a street of both cities is found in both. */
export function mergeMatches(local: readonly Address[], city: readonly Address[], max = 8, first?: CityId): Address[] {
  const key = (a: Address) => `${a.city ?? first ?? ""}|${a.a}`;
  const seen = new Set(local.map(key));
  const all = [...local, ...city.filter((a) => !seen.has(key(a)))];
  const others = first ? all.filter((a) => (a.city ?? first) !== first) : [];
  if (!others.length) return all.slice(0, max);
  const mine = all.filter((a) => (a.city ?? first) === first).slice(0, max - Math.min(others.length, OTHER_CITIES));
  return [...mine, ...others.slice(0, max - mine.length)];
}
