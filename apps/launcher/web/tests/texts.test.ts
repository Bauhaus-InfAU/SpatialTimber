// Every word of the home page has its German (APP_RULES 27): no entry of texts.ts is null.
import { test } from "node:test";
import assert from "node:assert/strict";
import { missingGerman } from "@spatialtimber/ui/lang";
import { T } from "../src/texts";

test("every text of the home page has its German", () => {
  assert.deepEqual(missingGerman(T), []);
});
