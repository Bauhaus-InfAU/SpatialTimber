import test from "node:test";
import assert from "node:assert/strict";
import { missingGerman, textsIn, unit } from "@spatialtimber/ui";
import { T } from "../src/texts";

// Every word of the page has its German (APP_RULES 27): no entry left null.
test("every text has its German", () => {
  assert.deepEqual(missingGerman(T), []);
});

// The German is not a copy of the English (a text that reads the same in both is a slip, except names).
test("no German entry copies its English", () => {
  const same = Object.entries(T).filter(([, [en, de]]) => typeof en === "string" && en === de).map(([k]) => k);
  assert.deepEqual(same, []);
});

// Sentences with values read whole in German, with the decimal comma.
test("German sentences with values", () => {
  const de = textsIn(T, "de"), en = textsIn(T, "en");
  assert.equal(de.along(unit(40, 2, "m", "de"), de.floorNs("1")), "40,00 m längs, Geschoss 1");
  assert.equal(en.along(unit(40, 2, "m", "en"), en.floorNs("1")), "40.00 m along, floor 1");
  assert.equal(de.bTag(3, 1), "3 Geschosse · 1 Stütze");
  assert.equal(de.underAfter("100 %", 1), "Unter 100 % nach 1 Wand: angehalten.");
  assert.equal(en.errService("network", "x"), "The structure service did not answer: x");
  assert.equal(de.errService("model_failed", "x"), "Das Tragwerksmodell konnte nicht geladen werden.");
});

// How it works is one document per language (APP_RULES 31): the same sections, each said in German.
test("How it works has a German document with the same sections", async () => {
  const { HOW, HOW_DE } = await import("../src/how");
  assert.equal(HOW_DE.sections.length, HOW.sections.length);
  HOW.sections.forEach((s, i) => assert.notEqual(HOW_DE.sections[i].title, s.title, s.title));
  assert.notEqual(HOW_DE.lead, HOW.lead);
});
