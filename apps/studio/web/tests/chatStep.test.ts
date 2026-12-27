// The step a chat message carries is the step's English name, whatever language the page shows: the server checks it
// against Building, Floor, Apartments, Walls and refused a German page's "Wände" (found on the copy studio, 2026-12-18).
// The chip words the step in the language shown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { buildContext, chips } from "../src/studio/context";
import { stepName, stepNameEn } from "../src/studio/steps";
import type { Step } from "../src/studio/steps";
import { CHAT, STEP_WORDS } from "../src/texts/chat";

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

test("while the studio agent works, its steps are said in plain words, never as a command", () => {
  const e = textsIn(CHAT, "en"), d = textsIn(CHAT, "de");
  assert.equal(e.stepsLine(["log", "document", "changes"]), "reading the project log · reading the document · preparing the proposed changes");
  assert.equal(d.stepsLine(["document", "changes"]), "das Dokument wird gelesen · Änderungsvorschläge werden vorbereitet");
  // a name the page does not know, or a raw command, is the general line
  for (const raw of ["step_of_tomorrow", "Bash python ../desk-tools/studio.py regulation U1 propose", "constructor"]) {
    assert.equal(e.stepsLine([raw]), "working on your request");
    assert.equal(d.stepsLine([raw]), "Ihre Anfrage wird bearbeitet");
  }
  assert.equal(e.stepsLine(["a", "b"]), "working on your request");
  assert.equal(e.stepsLine(["log", "project", "document", "changes", "view"]).split(" · ").length, 4);
});

test("every step the server names has its words in both languages", () => {
  const py = readFileSync(new URL("../../server/src/stc_studio/chatsteps.py", import.meta.url), "utf8");
  const names = [.../STEPS = \(([^)]*)\)/.exec(py)![1]!.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]!).sort();
  assert.deepEqual(Object.keys(STEP_WORDS).sort(), names);
  for (const [en, de] of Object.values(STEP_WORDS)) assert.ok(en && de && en !== de);
});
