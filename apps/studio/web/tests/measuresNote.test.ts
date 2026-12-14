// A plan's measures on the design sheet after the measures fix (T018 H106): when the server shows the values of the
// current tools instead of the job's own record (`measures_note`), the Measures tab says so in small type; a plan of the
// current tools shows no note. The server side is tests/integration/test_studio_measures_again.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { MeasureRow, PlanDetails } from "../src/design/model";
import { MeasuresTab } from "../src/ui/PlanTabs";

const rows: MeasureRow[] = [{ id: "net-floor-area", name: "Net floor area", section: "Basic", value: "37.50 m²", detail: null, state: "computed" }];
const details = (note: PlanDetails["measures_note"]): PlanDetails => ({ design: null, review: null, compare: null, measures: rows, lines: {}, rooms: {}, measures_note: note });
const html = (d: PlanDetails | undefined) => renderToString(createElement(MeasuresTab, { d }));

test("measured again with the current tools: the line in small type above the rows", () => {
  const h = html(details({ state: "again", words: "Measured again with the current tools." }));
  assert.match(h, /<p class="ds-mnote again">Measured again with the current tools\.<\/p>/);
  assert.ok(h.indexOf("ds-mnote") < h.indexOf("Net floor area"), "the note comes before the rows");
  assert.match(h, /37\.50 m²/);
});

test("being measured again: the job's values stand with the line that says so", () => {
  const h = html(details({ state: "computing", words: "Measured by the tools of the run; being measured again with the current tools." }));
  assert.match(h, /ds-mnote computing/);
  assert.match(h, /being measured again with the current tools/);
});

test("a plan of the current tools shows no note, and neither does an older server's answer", () => {
  for (const note of [null, undefined]) assert.doesNotMatch(html(details(note)), /ds-mnote/);
  assert.doesNotMatch(html(details({ state: "again", words: "" })), /ds-mnote/);
});
