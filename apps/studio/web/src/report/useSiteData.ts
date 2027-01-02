// The city around the report's building, read from the studio's own server: the 3D city model (`site_area`), the map's
// ground (`site_ground`, the same box the map under the plan reads, asked once), the site's addresses. Read once per
// site and kept for the page, so a change of a step or of the language asks nothing again.
import { useEffect, useState } from "react";
import { cityOfSite, siteById } from "../site/sites";
import { loadAddresses } from "../site/addresses";
import type { Address } from "../site/addresses";
import type { AreaAnswer } from "../site/area";
import { fetchGround } from "../site/ground";
import type { GroundData } from "../site/ground";
import type { SiteRef } from "../site/plan";

export type SiteData = { area: AreaAnswer | null; ground: GroundData | null; addresses: Address[] };
export type SiteState = { state: "none" } | { state: "loading" } | { state: "failed" } | ({ state: "ready" } & SiteData);

/** How far around the building the city model is read, in metres: the sheet's half diagonal at 1:500, and the shadows of
 *  the tall buildings just outside it. */
export const AREA_R = 140;
const kept = new Map<string, Promise<SiteData>>();
export const siteKey = (s: SiteRef, at: readonly [number, number]): string => `${s.id}|${Math.round(at[0])}|${Math.round(at[1])}|${Math.round(s.anchor.x)}|${Math.round(s.anchor.z)}`;

/** The city around `at` (the middle of the extension, the site's metres). */
export function readSite(s: SiteRef, at: readonly [number, number]): Promise<SiteData> {
  const key = siteKey(s, at);
  let p = kept.get(key);
  if (!p) {
    const city = cityOfSite(s.id);
    const area = fetch(`/api/studio/site_area?x=${at[0].toFixed(2)}&z=${at[1].toFixed(2)}&r=${AREA_R}&city=${city}`).then((r) => (r.ok ? (r.json() as Promise<AreaAnswer>) : Promise.reject(new Error(`site_area: HTTP ${r.status}`))));
    const list = siteById(s.id).addresses;
    p = Promise.allSettled([area, fetchGround(city, s.anchor.x, s.anchor.z), list ? loadAddresses(list) : Promise.resolve([])]).then(([a, g, n]) => {
      const d: SiteData = { area: a.status === "fulfilled" && a.value.source !== "outside" ? a.value : null, ground: g.status === "fulfilled" ? g.value : null, addresses: n.status === "fulfilled" ? n.value : [] };
      if (!d.area && !d.ground) throw new Error("no map data");
      return d;
    });
    p.catch(() => kept.delete(key));
    kept.set(key, p);
  }
  return p;
}

/** The city as the sheet shows it, for the page the PDF is printed from: only what lies within `AREA_R` of the building
 *  and only the layers the site plan draws, so the file is made from the very data the view shows and nothing is read twice. */
export function siteForPrint(s: SiteState, at: readonly [number, number] | null): SiteState {
  if (s.state !== "ready" || !at) return s;
  const r = AREA_R, dm = [(at[0] - r) * 10, (at[1] - r) * 10, (at[0] + r) * 10, (at[1] + r) * 10];
  const near = (ring: readonly number[]) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 1 < ring.length; i += 2) { x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]); }
    return x0 <= dm[2] && x1 >= dm[0] && y0 <= dm[3] && y1 >= dm[1];
  };
  const g = s.ground;
  const polys = (ps: number[][][] | undefined) => (ps ?? []).filter((p) => p[0] && near(p[0]));
  return {
    ...s,
    ground: g && {
      ...g, bld: polys(g.bld), sb_gehweg: polys(g.sb_gehweg), sb_parkflaeche: polys(g.sb_parkflaeche), sb_fahrbahn: polys(g.sb_fahrbahn), sb_gleiskoerper: polys(g.sb_gleiskoerper), pg: polys(g.pg),
      parE: g.parE.filter(near), tr: (g.tr ?? []).filter((t) => near([t[0], t[1]])), strN: g.strN.filter((n) => near([n[1], n[2]])), parL: [], bn: [], sb_radweg: [], sb_gruenflaeche: [],
    },
    addresses: s.addresses.filter((a) => near([a.x * 10, a.z * 10])),
  };
}

/** The city for the sheets; `at` null: a building without a site. */
export function useSiteData(s: SiteRef | null, at: readonly [number, number] | null): SiteState {
  const key = s && at ? siteKey(s, at) : "";
  const [got, setGot] = useState<{ key: string; s: SiteState } | null>(null);
  useEffect(() => {
    if (!s || !at) return;
    let live = true;
    readSite(s, at).then((d) => live && setGot({ key, s: { state: "ready", ...d } }), () => live && setGot({ key, s: { state: "failed" } }));
    return () => { live = false; };
    // the site's place is the key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return { state: "none" };
  return got?.key === key ? got.s : { state: "loading" };
}
