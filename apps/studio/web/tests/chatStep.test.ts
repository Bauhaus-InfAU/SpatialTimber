// The step a chat message carries is the step's English name, whatever language the page shows: the server checks it
// against Building, Floor, Apartments, Walls and refused a German page's "Wände" (found on the copy studio, 2026-12-18).
// The chip words the step in the language shown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setLang } from "@spatialtimber/ui/lang";
import { buildContext, chips } from "../src/studio/context";
import { stepName, stepNameEn } from "../src/studio/steps";
import type { Step } from "../src/studio/steps";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const STEPS: [Step, string, string][] = [["building", "Building", "Gebäude"], ["apartments", "Floor", "Geschoss"], ["interiors", "Apartments", "Wohnungen"], ["structure", "Walls", "Wände"]];
const input = (step: string) => ({ selection: [], sheet: null, comments: [], excluded: new Set<string>(), attached: new Set<string>(), step, subdivision: "S1" });

test("a German page sends the step by its English name and shows it in German", () => {
  try {
    setLang("de");
    for (const [id, en, de] of STEPS) {
      assert.equal(stepName(id), de);
      assert.equal(stepNameEn(id), en);
      const list = chips(input(stepNameEn(id)));
      assert.equal(list[0].kind, "step");
      assert.equal(list[0].label, de, "the chip says the step in German");
      assert.equal(buildContext("S1", list).step, en, "the context names it as the server knows it");
    }
  } finally {
    setLang("en");
  }
  for (const [id, en] of STEPS) {
    assert.equal(stepNameEn(id), en);
    assert.equal(stepName(id), en);
    assert.equal(buildContext("S1", chips(input(stepNameEn(id)))).step, en);
  }
  const app = readFileSync(path.join(src, "ui", "App.tsx"), "utf8");
  assert.match(app, /step: opened \? stepNameEn\(step\) : null/, "the chat's chips get the English name");
  assert.doesNotMatch(app, /step: opened \? stepName\(step\)/);
});
