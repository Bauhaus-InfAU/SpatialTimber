// Every word of the Layout Generator has its German (APP_RULES 27 and 32): no entry of texts.ts is null, and every
// sentence the server sends has its German template (server/text/en.json and de.json).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fillTemplate, missingCodes, missingGerman } from "@spatialtimber/ui";
import { T } from "../src/texts";

const table = (lang: string) => JSON.parse(readFileSync(new URL(`../../server/text/${lang}.json`, import.meta.url), "utf8"));

test("every text of the page has its German", () => {
  assert.deepEqual(missingGerman(T), []);
});

test("every sentence of the server has its German", () => {
  assert.deepEqual(missingCodes(table("en"), table("de")), []);
});

test("the server's German sentences fill as ui fills them", () => {
  const de = table("de");
  assert.equal(fillTemplate(de["raw.bedrooms"], { n: 2, of: 3 }, "de"), "2 von 3 Schlafzimmern");
  assert.equal(fillTemplate(de["activity.processing"], { n: 1 }, "de"), "Verarbeitet und möbliert 1 Grundriss");
  assert.equal(fillTemplate(de["outline.off_grid"], { v: 0.3, g: 0.625 }, "de"), "Der Punkt 0,3 m liegt nicht auf dem Raster von 0,625 m");
});
