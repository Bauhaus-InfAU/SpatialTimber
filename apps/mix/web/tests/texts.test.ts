import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { missingCodes, missingGerman } from "@spatialtimber/ui";
import { T } from "../src/texts";
import { H } from "../src/howTexts";

// German version (ui APP_RULES 27 and 32): no text of the page and no sentence of the server without its German.
test("every text of the page has its German", () => {
  assert.deepEqual(missingGerman(T), []);
  assert.deepEqual(missingGerman(H), []);
});

test("every sentence of the server has its German, and no German is left over", () => {
  const table = (l: string) => JSON.parse(readFileSync(new URL(`../../server/text/${l}.json`, import.meta.url), "utf8"));
  const en = table("en"), de = table("de");
  assert.deepEqual(missingCodes(en, de), []);
  assert.deepEqual(missingCodes(de, en), []);
});
