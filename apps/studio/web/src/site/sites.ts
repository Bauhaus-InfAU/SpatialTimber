// The sites the Building step picks the existing building from (H286; DESIGN.md 5.13 stage (a): for now the one block
// of the Demonstrator). The data lies in public/sites/ (its source and licence in public/sites/README.md) and is loaded
// only when the 3D view is first opened.
export type SiteDef = {
  id: string;
  name: string;
  /** the site model: one mesh per building, named by its id, metres, y up, ground at y = 0 */
  model: string;
  /** the courtesy credit of the data */
  credit: string;
  /** the addresses of its buildings for the search (H290; tools/site_addresses.py, ALKIS, dl-de/zero-2.0) */
  addresses: string;
};

export const SITES: readonly SiteDef[] = [
  {
    id: "berlin-demonstrator",
    name: "Berlin-Pankow, the Demonstrator's block",
    model: "/sites/berlin-demonstrator/context.glb",   // the page's base (vite.config.ts) and public/
    credit: "Geodaten (c) Geoportal Berlin, dl-de/zero-2.0",   // not-text: the licence's own attribution line, the same in both languages
    addresses: "/sites/berlin-demonstrator/addresses.json",
  },
];

export const siteById = (id: string | null | undefined): SiteDef => SITES.find((s) => s.id === id) ?? SITES[0];
