// Two cities side by side on the page (src/site/sites.ts, mapData.ts, addresses.ts, stream.ts; the server's cities.py): a
// building's site names its city, each city has its own origin, cells, boxes and requests, the search merges the cities'
// addresses, and with Berlin alone every text is the one it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as THREE from "three";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { AddressSearch } from "../src/site/AddressSearch";
import { OTHER_CITIES, mergeMatches, searchCities } from "../src/site/addresses";
import type { Address } from "../src/site/addresses";
import { fetchArea } from "../src/site/area";
import { fetchGround } from "../src/site/ground";
import { citiesIn, cityCredit, creditClass, defaultCity, homeIn, noMatchWords, offeredIds, previewLine } from "../src/site/mapData";
import type { CityData } from "../src/site/mapData";
import { hasAddress, postAddress, postHome, takeAddress, takeHome } from "../src/site/searchBus";
import { CITIES, SITES, cityOfSite, isCity, siteById, siteOfCity } from "../src/site/sites";
import type { CityId } from "../src/site/sites";
import { CityStream, cellDistance, cellOf, cellsAround, groundBoxesAround, streamIndex } from "../src/site/stream";
import { setServerTables } from "../src/texts/server";
import { BRIEF } from "../src/texts/brief";
import { HOW } from "../src/texts/how";
import { studioHow, studioStages } from "../src/how";
import { readFileSync } from "node:fs";

const BOTH: CityId[] = ["berlin", "munich"];
const M = CITIES.munich.origin, B = CITIES.berlin.origin;
const sentences = (l: "en" | "de") => (JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string> }).sentences;

/** `f` with `fetch` answering `answer(url)`, and the addresses asked for. */
async function asking(answer: (url: string) => unknown, f: () => Promise<void>): Promise<string[]> {
  const real = globalThis.fetch, asked: string[] = [];
  globalThis.fetch = (async (u: string) => { asked.push(u); return new Response(JSON.stringify(answer(u)), { status: 200 }); }) as unknown as typeof fetch;
  try { await f(); } finally { globalThis.fetch = real; }
  return asked;
}

test("a building's site names its city; without one, or with an id nobody knows, it stays Berlin", () => {
  assert.equal(siteById("berlin-demonstrator").city.id, "berlin");
  assert.equal(siteById("munich").city.id, "munich");
  for (const id of [undefined, null, "", "berlin", "atlantis"]) assert.equal(siteById(id).id, "berlin-demonstrator", String(id));
  assert.deepEqual([cityOfSite(undefined), cityOfSite("berlin-demonstrator"), cityOfSite("munich")], ["berlin", "berlin", "munich"]);
  assert.deepEqual([siteOfCity("berlin").id, siteOfCity("munich").id], ["berlin-demonstrator", "munich"]);
  assert.deepEqual([siteOfCity("munich").model, siteOfCity("munich").addresses], [null, null]);      // everything is streamed
  assert.ok(SITES[0].model && SITES[0].addresses);
  assert.deepEqual([B, M], [{ e0: 392795.9518, n0: 5825964.6534 }, { e0: 692000, n0: 5331000 }]);      // the server's cities.py
  assert.ok(isCity("munich") && !isCity("toString") && !isCity(undefined));
});

test("cells and ground boxes with two origins: the same scene point is another tile in each city", () => {
  assert.deepEqual(cellOf(B, 0, 0), { te: 392, tn: 5825, c: 15 });
  assert.deepEqual(cellOf(M, 0, 0), { te: 692, tn: 5331, c: 0 });
  // the middle of a tile of Munich: 691500, 5334500
  const x = 691_500 - M.e0, z = -(5_334_500 - M.n0);
  assert.deepEqual(cellOf(M, x, z), { te: 691, tn: 5334, c: 2 * 4 + 2 });
  const tiles = new Set(["691_5334", "392_5825"]);
  const munich = cellsAround(M, x, z, tiles), berlin = cellsAround(B, 0, 0, tiles);
  assert.ok(munich.length === 16 && munich.every((w) => w.te === 691 && w.tn === 5334));
  assert.ok(berlin.length > 0 && berlin.every((w) => w.te === 392 && w.tn === 5825));
  assert.equal(cellsAround(B, x, z, tiles).length, 0);                       // Munich's point in Berlin's scene: no tile there
  assert.equal(cellDistance(M, "691_5334_10", x, z), 0);
  assert.ok(cellDistance(B, "691_5334_10", x, z) > 100_000);
  const box = groundBoxesAround(M, x, z)[0];
  assert.deepEqual([box.key, box.x, box.z], ["s:691_5334", x, z]);
  assert.equal(groundBoxesAround(B, x, z)[0].key === box.key, false);
});

test("every request names its city, and what is kept is kept per city", async () => {
  const ground = { bld: [] };
  const asked = await asking((u) => (u.includes("site_stream_index") ? { tiles: [[u.includes("munich") ? 691 : 392, 1, 1]] } : ground), async () => {
    await fetchArea("munich", 1, 2);
    await fetchArea("berlin", 1, 2, 100);
    // the same box of two cities is two boxes; of one city, one
    const a = fetchGround("berlin", 40, 70), b = fetchGround("munich", 40, 70);
    assert.notEqual(a, b);
    assert.equal(fetchGround("munich", 41, 70), b);
    await Promise.all([a, b]);
    const i = streamIndex("berlin", "/t/"), j = streamIndex("munich", "/t/");
    assert.equal(streamIndex("munich", "/t/"), j);
    assert.deepEqual([(await i).tiles[0][0], (await j).tiles[0][0]], [392, 691]);
  });
  assert.deepEqual(asked, [
    "/api/studio/site_area?x=1.00&z=2.00&r=220&city=munich", "/api/studio/site_area?x=1.00&z=2.00&r=100&city=berlin",
    "/api/studio/site_ground?x=40.0&z=70.0&r=500&city=berlin", "/api/studio/site_ground?x=40.0&z=70.0&r=500&city=munich",
    "/t/site_stream_index?city=berlin", "/t/site_stream_index?city=munich",
  ]);
});

test("the streamed city of one scene asks for its own cells only, and nothing more once it is gone", async () => {
  const w = globalThis as unknown as { window?: unknown };
  const had = w.window;
  w.window = { setTimeout, clearTimeout };
  const mat = new THREE.MeshBasicMaterial();
  let asked: string[] = [];
  try {
    asked = await asking((u) => (u.includes("index") ? { tiles: [[691, 5334, 1], [392, 5825, 1]] } : {}), async () => {
      const s = new CityStream({ city: mat, edge: mat }, () => undefined, CITIES.munich, "/u/");
      await s.whenReady();
      s.update(691_500 - M.e0, -(5_334_500 - M.n0));
      assert.ok(s.stats().inflight > 0);
      s.disposeAll();
      assert.deepEqual([s.stats().queued, s.stats().cells, s.stats().at], [0, 0, null]);
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(s.root.children.length, 0);
      assert.equal(s.stats().queued, 0);
    });
  } finally {
    if (had === undefined) delete w.window; else w.window = had;
  }
  const cells = asked.filter((u) => u.includes("site_cells"));
  assert.ok(cells.length > 0 && cells.every((u) => u.endsWith("&city=munich") && !u.includes("392_5825")), cells.join("\n"));
});

const list = (city: CityId, n: number, street = "Ringstraße"): Address[] => Array.from({ length: n }, (_, i) => ({ a: `${street} ${i + 1}`, s: street, n: String(i + 1), x: i, z: 0, b: null, city }));

test("the search over two cities: asked once for both, each hit with its city", async () => {
  const asked = await asking(() => ({ addresses: [{ a: "Ringstraße 1", s: "Ringstraße", n: "1", x: 1, z: 2, city: "munich" }, { a: "Ringstraße 1", s: "Ringstraße", n: "1", x: 3, z: 4, city: "berlin" }, { a: "X 1", s: "X", n: "1", x: 0, z: 0 }] }), async () => {
    const r = await searchCities("ringstr 1", "munich", true);
    assert.deepEqual(r.addresses.map((a) => a.city), ["munich", "berlin", "munich"]);      // a hit without a city is the one asked
    await searchCities("ringstr 1", "munich", false);
  });
  assert.deepEqual(asked, ["/api/studio/site_search?q=ringstr%201&city=all&first=munich", "/api/studio/site_search?q=ringstr%201&city=munich"]);
});

test("the list: the city in use first, the other keeps its places, the same address in both cities is two", () => {
  const found = [...list("berlin", 10), ...list("munich", 10)];
  const m = mergeMatches([], found, 8, "berlin");
  assert.deepEqual(m.map((a) => a.city), [...Array(8 - OTHER_CITIES).fill("berlin"), ...Array(OTHER_CITIES).fill("munich")]);
  assert.deepEqual(mergeMatches([], found, 8, "munich").slice(0, 2).map((a) => `${a.city} ${a.a}`), ["munich Ringstraße 1", "munich Ringstraße 2"]);
  // few of the city in use: the others fill the rest
  assert.equal(mergeMatches([], [...list("berlin", 2), ...list("munich", 10)], 8, "berlin").filter((a) => a.city === "munich").length, 6);
  // the block's own address (no city in its file: the one in use) hides the server's same one, not the other city's
  const own: Address[] = [{ ...list("berlin", 1)[0], b: "mesh", city: undefined }];
  assert.deepEqual(mergeMatches(own, [...list("berlin", 1), ...list("munich", 1)], 8, "berlin").map((a) => [a.b, a.city]), [["mesh", undefined], [null, "munich"]]);
  // with one city the list is as it was
  assert.deepEqual(mergeMatches(own, list("berlin", 12), 8, "berlin"), [own[0], ...list("berlin", 8).slice(1)]);
});

test("the cities the server offers: Berlin alone while it names none, an older server's answer is Berlin's", () => {
  const two = citiesIn({ cities: [{ id: "berlin", kind: "full", home: [B.e0, B.n0] }, { id: "munich", kind: "part", home: [691602.18, 5334783.34], words: "Map data: only a part of Munich (2 x 2 km)." }, { id: "atlantis", kind: "full" }] });
  assert.deepEqual(offeredIds(two), BOTH);
  assert.equal(defaultCity(two), "berlin");
  const old = citiesIn({ kind: "preview", built: null, extent: null, words: "w" });
  assert.deepEqual([offeredIds(old), previewLine(old[0])], [["berlin"], "w"]);
  assert.deepEqual([offeredIds([]), defaultCity([]), citiesIn(null), citiesIn({})], [["berlin"], "berlin", [], []]);
  assert.equal(defaultCity(citiesIn({ cities: [{ id: "munich", kind: "full" }] })), "munich");
  assert.deepEqual(homeIn(two, "berlin"), { x: 0, z: 0 });
  const h = homeIn(two, "munich");
  assert.ok(Math.abs(h.x + 397.82) < 0.01 && Math.abs(h.z + 3783.34) < 0.01);
  assert.deepEqual(homeIn([], "munich"), { x: 0, z: 0 });
  assert.equal(previewLine(two[1]), "Map data: only a part of Munich (2 x 2 km).");
});

test("an address waits for the scene of its own city; a city chosen without a building opens at its home once", () => {
  const [a] = list("munich", 1);
  postAddress(a);
  assert.equal(hasAddress("berlin"), false);
  assert.equal(takeAddress("berlin"), null);
  assert.equal(takeAddress("munich"), a);
  assert.equal(takeAddress("munich"), null);
  postHome("munich");
  assert.deepEqual([takeHome("berlin"), takeHome("munich"), takeHome("munich")], [false, true, false]);
});

test("the credit under the 3D view: Berlin's as it was, Munich's by the server's sentences, in both languages", () => {
  const en = sentences("en"), de = sentences("de");
  const codes = ["ground.licence.munich", "ground.licence.osm.munich"].map((code) => ({ text: en[code], code, params: {} }));
  const cities: CityData[] = [{ id: "berlin", kind: "full", credit: "not read" }, { id: "munich", kind: "full", credit: codes.map((c) => c.text).join("; "), credit_codes: codes }];
  setServerTables({ lang: "de", sentences: de, names: {} });
  assert.equal(cityCredit(cities, "berlin", "en"), "Geodata (c) Geoportal Berlin, dl-de/zero-2.0");
  assert.equal(cityCredit([], "berlin", "de"), "Geodaten (c) Geoportal Berlin, dl-de/zero-2.0");
  assert.equal(cityCredit(cities, "munich", "en"), "Geodata: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, edited; street names, cycle paths, benches, playgrounds (c) OpenStreetMap contributors, ODbL");
  assert.equal(cityCredit(cities, "munich", "de"), "Geodaten: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, bearbeitet; Straßennamen, Radwege, Bänke, Spielplätze (c) OpenStreetMap-Mitwirkende, ODbL");
  assert.equal(cityCredit([], "munich", "en"), "");
  // two lines for the long one only: Berlin's, also with its OpenStreetMap sentence, keeps its one line and its class
  for (const l of [en, de]) {
    assert.equal(creditClass("gm-credit", `${l["ground.licence.berlin"]}; ${l["ground.licence.osm"]}`), "gm-credit");
    assert.equal(creditClass("gm-credit", `${l["ground.licence.munich"]}; ${l["ground.licence.osm.munich"]}`), "gm-credit long");
  }
});

test("the texts follow the cities offered; with Berlin alone they are what they were", () => {
  const en = textsIn(BRIEF, "en"), de = textsIn(BRIEF, "de"), B1: CityId[] = ["berlin"];
  assert.deepEqual([en.searchAddress(B1), en.searching(B1), en.noAddress(B1)], ["Search an address in Berlin", "Searching Berlin ...", "No address in Berlin matches"]);
  assert.deepEqual([de.searchAddress(B1), de.searching(B1), de.noAddress(B1)], ["Adresse in Berlin suchen", "Berlin wird durchsucht ...", "Keine passende Adresse in Berlin"]);
  assert.deepEqual([en.searchAddress(BOTH), en.searching(BOTH), en.noAddress(BOTH)], ["Search an address in Berlin or Munich", "Searching Berlin and Munich ...", "No address in Berlin or Munich matches"]);
  assert.deepEqual([de.searchAddress(BOTH), de.searching(BOTH), de.noAddress(BOTH)], ["Adresse in Berlin oder München suchen", "Berlin und München werden durchsucht ...", "Keine passende Adresse in Berlin oder München"]);
  assert.deepEqual([en.cityName("munich"), de.cityName("munich"), de.cityName("berlin"), en.city, de.city], ["Munich", "München", "Berlin", "City", "Stadt"]);
  assert.equal(noMatchWords(null, null, BOTH), "No address in Berlin or Munich matches");
  const h = textsIn(HOW, "en"), d = textsIn(HOW, "de");
  assert.deepEqual([h.limCities(B1), h.limCitiesText(1)], ["Only buildings in Berlin", "The site picker knows one city model; anywhere else the building is drawn by hand."]);
  assert.deepEqual([d.limCities(B1), d.limCitiesText(1)], ["Nur Gebäude in Berlin", "Die Wahl des Grundstücks kennt ein einziges Stadtmodell; anderswo wird das Gebäude von Hand gezeichnet."]);
  assert.deepEqual([h.limCities(BOTH), h.limCitiesText(2)], ["Only buildings in Berlin and Munich", "The site picker knows two city models; anywhere else the building is drawn by hand."]);
  assert.deepEqual([d.limCities(BOTH), d.limCitiesText(2)], ["Nur Gebäude in Berlin und München", "Die Wahl des Grundstücks kennt zwei Stadtmodelle; anderswo wird das Gebäude von Hand gezeichnet."]);
  assert.match(h.s1Text(20.4), /^Pick an existing building on the 3D city model of Berlin and drag /);
  assert.match(d.s1Text(20.4), /^Wählen Sie im 3D-Stadtmodell von Berlin ein Bestandsgebäude und /);
  for (const l of ["en", "de"] as const) {
    const s = studioStages(l, BOTH);
    assert.match(s[0].text, l === "en" ? /3D city model of Berlin or Munich and drag/ : /3D-Stadtmodell von Berlin oder München ein Bestandsgebäude/);
    for (const st of s) { assert.ok(st.text.length <= 500, `${l} ${st.title}: ${st.text.length}`); for (const x of st.steps ?? []) assert.ok(x.length <= 120, x); }
    assert.equal(studioHow(l, BOTH).sections.length, studioHow(l).sections.length);
    const licence = (cs?: typeof BOTH) => studioHow(l, cs).sources.some((x) => x.url === "https://creativecommons.org/licenses/by/4.0/");
    assert.deepEqual([licence(BOTH), licence()], [true, false], "the licence of Munich's map data stands among the sources where Munich is offered");
  }
});

test("the search field names the cities; with Berlin alone it is the same markup as without the new props", () => {
  const no = () => undefined;
  const one = renderToStaticMarkup(createElement(AddressSearch, { addresses: [], onChoose: no }));
  assert.equal(renderToStaticMarkup(createElement(AddressSearch, { addresses: [], onChoose: no, city: "berlin", cities: ["berlin"] })), one);
  assert.match(one, /placeholder="Search an address in Berlin"/);
  setLang("de");
  try {
    assert.match(renderToStaticMarkup(createElement(AddressSearch, { addresses: [], onChoose: no, city: "munich", cities: BOTH })), /placeholder="Adresse in Berlin oder München suchen"/);
  } finally {
    setLang("en");
  }
});
