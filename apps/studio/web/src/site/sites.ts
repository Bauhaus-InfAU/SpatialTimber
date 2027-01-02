// The cities and the sites the Building step picks the existing building from (H286; DESIGN.md 5.13). A city is what the
// server's `cities.py` knows by the same id: its map data, streamed around the 3D view, its addresses, and the origin of
// its scene. A site is what a building version keeps (`site.id`, site/plan.ts) and names the city the building stands in:
// Berlin's has a model of its own, the one block of the Demonstrator, whose data lies in public/sites/ (its source and
// licence in public/sites/README.md) and is loaded only when the 3D view is first opened; Munich's has none, there
// everything comes from the streamed cells and `site_area`. The credits are texts of the page (texts/site.ts `credit`) and of
// the server (site/mapData.ts `cityCredit`).

export type CityId = "berlin" | "munich";
/** The origin of a city's scene, in metres of its own UTM zone: x = E - e0, z = -(N - n0) (cities.py). */
export type Origin = { readonly e0: number; readonly n0: number };
export type City = { readonly id: CityId; readonly origin: Origin };

export const CITIES: Readonly<Record<CityId, City>> = {
  berlin: { id: "berlin", origin: { e0: 392795.9518, n0: 5825964.6534 } },   // EPSG:25833
  munich: { id: "munich", origin: { e0: 692000, n0: 5331000 } },             // EPSG:25832
};
export const isCity = (id: unknown): id is CityId => typeof id === "string" && Object.prototype.hasOwnProperty.call(CITIES, id);

export type SiteDef = {
  id: string;
  name: string;
  /** the city its buildings stand in */
  city: City;
  /** the site model: one mesh per building, named by its id, metres, y up, ground at y = 0; null: none, the scene starts
   *  empty */
  model: string | null;
  /** the addresses of its buildings for the search (H290; tools/site_addresses.py, ALKIS, dl-de/zero-2.0); null: none of
   *  its own, the server's search has the city's */
  addresses: string | null;
};

export const SITES: readonly SiteDef[] = [
  {
    id: "berlin-demonstrator",
    name: "Berlin-Pankow, the Demonstrator's block",
    city: CITIES.berlin,
    model: "/sites/berlin-demonstrator/context.glb",   // the page's base (vite.config.ts) and public/
    addresses: "/sites/berlin-demonstrator/addresses.json",
  },
  { id: "munich", name: "Munich", city: CITIES.munich, model: null, addresses: null },
];

/** The site a building version names; one without a site, or with an id nobody knows, stands in Berlin as before. */
export const siteById = (id: string | null | undefined): SiteDef => SITES.find((s) => s.id === id) ?? SITES[0];
/** The site a building picked anywhere in a city belongs to. */
export const siteOfCity = (c: CityId): SiteDef => SITES.find((s) => s.city.id === c) ?? SITES[0];
/** The city a building's site lies in. */
export const cityOfSite = (id: string | null | undefined): CityId => siteById(id).city.id;
