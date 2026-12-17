import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { missingCodes, missingGerman } from "@spatialtimber/ui";
import { T } from "../src/texts";

// Every word of the page has its German (ui rule 27).
test("every text of the page has German", () => {
  assert.deepEqual(missingGerman(T), []);
});

// Every sentence the server can send has its German (ui rule 32).
test("every server sentence has German", () => {
  const read = (l: string) => JSON.parse(readFileSync(new URL(`../../server/text/${l}.json`, import.meta.url), "utf8"));
  assert.deepEqual(missingCodes(read("en"), read("de")), []);
});
