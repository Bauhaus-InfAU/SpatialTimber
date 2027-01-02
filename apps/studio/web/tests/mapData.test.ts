// The preview map data on the page (2026-12-15, src/site/mapData.ts): the picker's line only on the preview, the
// search's words when nothing matches (the server's note outside the preview area first), and the note carried through.
import { test } from "node:test";
import assert from "node:assert/strict";
import { noMatchWords, previewLine } from "../src/site/mapData";
import { searchCities } from "../src/site/addresses";

const WORDS = "Map data: a preview of the site's surroundings (1 x 1 km, 2026-12-15). All of Berlin: see setup/README.md.";

test("the picker's line shows only on the preview map data", () => {
  assert.equal(previewLine({ kind: "preview", built: "2026-12-15", extent: [0, 0, 1000, 1000], words: WORDS }), WORDS);
  assert.equal(previewLine({ kind: "full" }), null);
  assert.equal(previewLine({ kind: "none" }), null);
  assert.equal(previewLine(null), null);
});

test("no match: the preview's note, else the server's error, else the plain words", () => {
  assert.equal(noMatchWords("No address in the preview area matches. All of Berlin: see setup/README.md.", "x"), "No address in the preview area matches. All of Berlin: see setup/README.md.");
  assert.equal(noMatchWords(null, "the address index is missing"), "the address index is missing");
  assert.equal(noMatchWords(null, null), "No address in Berlin matches");
});

test("the search carries the server's note through", async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response(JSON.stringify({ q: "Unter den Linden", addresses: [], note: "outside" }), { status: 200 })) as typeof fetch;
    assert.deepEqual(await searchCities("Unter den Linden", "berlin", false), { addresses: [], error: null, note: "outside" });
    globalThis.fetch = (async () => new Response(JSON.stringify({ addresses: [{ a: "Damerowstraße 53", x: 1, z: 2 }] }), { status: 200 })) as typeof fetch;
    const r = await searchCities("Damerow", "berlin", false);
    assert.equal(r.note, null);
    assert.equal(r.addresses[0].b, null);
  } finally {
    globalThis.fetch = real;
  }
});
