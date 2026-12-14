// IN140, IN141 (H375, finished in H376): the Floor step names only the floor plans kept ("32 floor plans"); what her
// generator made and dropped sits in a tooltip only, from her catalog's report().
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { keptTip, keptWords } from "../src/studio/floorKept";
import type { GenerateReport } from "../src/building/her";
import { StepCard } from "../src/ui/StepCard";
import { DEFAULT_PIPELINE } from "../src/studio/pipeline";

const rep = (over: Partial<GenerateReport> = {}): GenerateReport => ({ generated: 125, kept: 32, nearCopies: 93, overCap: 0, unclean: 0, nearCopyMs: 210, ...over });

test("the kept number in words: 32 floor plans, 1 floor plan, thousands grouped", () => {
  assert.equal(keptWords(32), "32 floor plans");
  assert.equal(keptWords(1), "1 floor plan");
  assert.equal(keptWords(1250), "1,250 floor plans");
});

test("the tooltip names made, kept and dropped; the defects only when there are some", () => {
  assert.equal(keptTip(rep()), "The generator made 125 floor plans and kept 32; dropped 93 as near copies of a better one.");
  assert.equal(keptTip(rep({ generated: 300, kept: 100, nearCopies: 150, overCap: 50, unclean: 3 })), "The generator made 300 floor plans and kept 100; dropped 150 as near copies of a better one and 50 over its limit. 3 of the kept still show a shape defect.");
  assert.equal(keptTip(rep({ kept: 125, nearCopies: 0 })), "The generator made 125 floor plans and kept 125.");
});

test("no report (a catalog not made by Generate, an older snapshot): no tooltip", () => {
  assert.equal(keptTip(null), null);
  assert.equal(keptTip(undefined), null);
  assert.equal(keptTip({} as GenerateReport), null);
});

test("Floor's card says the kept number only; the made number is in its tooltip, not in the text", () => {
  const html = renderToStaticMarkup(createElement(StepCard, {
    step: "floor", settings: DEFAULT_PIPELINE, set: () => undefined, onClose: () => undefined,
    floor: { kept: 32, tip: keptTip(rep()), first: null, decided: null },
    apartments: { ready: null, checking: false, candidates: null },
  }));
  assert.match(html, /takes the best of 32 floor plans/);
  assert.match(html, /title="The generator made 125 floor plans and kept 32; dropped 93 as near copies of a better one\."/);
  const text = html.replace(/<[^>]*>/g, " ");
  assert.doesNotMatch(text, /125/);
});
