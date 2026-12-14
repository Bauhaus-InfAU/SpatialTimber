// The Numbers panel's logic (STEP2.md section 4, WP1): the scope from the selection, the row model, the analytics
// request text.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SelectionItem } from "../src/studio/contract";
import {
  analyticsRequest,
  defaultScope,
  followSelection,
  formatValue,
  pollMs,
  rowView,
  scopeBody,
  scopeOptions,
  scopeWords,
  sections,
  selectionApartments,
  statusLine,
} from "../src/studio/perf";
import type { PerfAnswer, PerfCounts, PerfPerApartment, PerfRow } from "../src/studio/perf";

const sel = (...apts: (string | [string, string])[]): SelectionItem[] =>
  apts.map((a) => (Array.isArray(a) ? { apartment: a[0], room: { key: a[1], name: a[1] }, design: null } : { apartment: a, room: null, design: null }));

const counts = (over: Partial<PerfCounts> = {}): PerfCounts => ({
  apartments: 2, with_design: 2, without_design: 0, not_fitting: 0, counted: 2, not_applicable: 0, not_computed: 0, judge: 0,
  computing: 0, failed: 0, stale: 0, preview: 0, draft: 0, agent: 0, ...over,
});
const per = (over: Partial<PerfPerApartment>): PerfPerApartment => ({
  apartment: "F1-02", design: "J1/F1-02/A", state: "ok", value: 34.5, from: "tool", version: "0123456789abcdef", why: null,
  preview: false, draft: false, stale: false, ...over,
});
const row = (over: Partial<PerfRow>): PerfRow => ({
  id: "net-floor-area", title: "Net floor area.", section: "Basic measures", status: "tool", why: null, unit: "m²", rule: "sum",
  value: 69.25, figures: [{ label: "total", rule: "sum", value: 69.25 }, { label: "mean", rule: "mean", value: 34.625 }],
  worst: { apartment: "F1-02", value: 34.5, label: "smallest" }, range: [34.5, 34.75], from: "tool",
  per_apartment: [per({}), per({ apartment: "F2-02", design: "J1/F2-02/A", value: 34.75 })], counts: counts(), note: "2 of 2 apartments counted", ...over,
});

test("the scope comes from the selection: its apartments once each, else the building", () => {
  assert.deepEqual(selectionApartments(sel("F1-02", ["F1-02", "l"], "F2-03")), ["F1-02", "F2-03"]);
  assert.deepEqual(defaultScope(sel("F1-02")), { kind: "selection" });
  assert.deepEqual(defaultScope([]), { kind: "building" });
  assert.deepEqual(scopeBody({ kind: "selection" }, sel(["F2-03", "b"], "F1-02")), { apartments: ["F2-03", "F1-02"] });
  assert.equal(scopeBody({ kind: "selection" }, []), null);
  assert.deepEqual(scopeBody({ kind: "floor", floor: 2 }, sel("F1-02")), { floor: 2 });
  assert.deepEqual(scopeBody({ kind: "building" }, sel("F1-02")), { building: true });
  // a new selection is shown; an emptied one falls back to the building; a floor chosen by hand stays without one
  assert.deepEqual(followSelection({ kind: "floor", floor: 2 }, sel("F1-02")), { kind: "selection" });
  assert.deepEqual(followSelection({ kind: "selection" }, []), { kind: "building" });
  assert.deepEqual(followSelection({ kind: "floor", floor: 2 }, []), { kind: "floor", floor: 2 });
  const opts = scopeOptions([{ floor: 1, label: "Floor 1" }, { floor: 2, label: "Floor 2" }], sel("F1-02", "F2-02"));
  assert.deepEqual(opts.map((o) => o.label), ["Selection (2 apartments)", "Floor 1", "Floor 2", "Building"]);
  assert.deepEqual(scopeOptions([{ floor: 1, label: "Floor 1" }], []).map((o) => o.key), ["floor:1", "building"]);
  assert.equal(scopeOptions([], sel("F1-02"))[0].label, "Selection (F1-02)");
});

test("the analytics request names the line and the scope", () => {
  assert.equal(scopeWords({ kind: "building" }, []), "the building");
  assert.equal(scopeWords({ kind: "floor", floor: 3 }, []), "floor 3");
  assert.equal(scopeWords({ kind: "selection" }, sel("F2-03")), "F2-03");
  assert.equal(scopeWords({ kind: "selection" }, sel("F2-03", "F2-04")), "F2-03 and F2-04");
  assert.equal(scopeWords({ kind: "selection" }, sel("F1-02", "F1-03", "F2-01")), "F1-02, F1-03 and F2-01");
  assert.equal(analyticsRequest("Storage.", "the building"), "Please compute 'Storage' for the building (an analytics task).");
  assert.equal(analyticsRequest("Storage area", scopeWords({ kind: "selection" }, sel("F2-03", "F2-04"))),
    "Please compute 'Storage area' for F2-03 and F2-04 (an analytics task).");
});

test("values in words", () => {
  assert.equal(formatValue(69.25, "m²"), "69.25 m²");
  assert.equal(formatValue(0.16666666, ""), "0.167");
  assert.equal(formatValue(null, "m²"), "no value");
  assert.equal(formatValue({ through: 1, single: 2 }, "apartments"), "through 1, single 2 apartments");
  assert.equal(formatValue({}, "m²"), "none");
  assert.equal(formatValue(true), "yes");
  assert.equal(formatValue(["a", "b"]), "a, b");
});

test("the row model: a tool line counted over every apartment", () => {
  const v = rowView(row({}));
  assert.equal(v.value, "69.25 m²");
  assert.deepEqual(v.more, ["mean 34.625 m²"]);
  assert.equal(v.rule, "sum");
  assert.equal(v.worst, "smallest: F1-02 (34.5)");
  assert.equal(v.note, null, "every apartment counted: no note");
  assert.equal(v.noTool, false);
  assert.equal(v.by, null);
  assert.deepEqual(v.perApartment[0], { apartment: "F1-02", value: "34.5 m²", design: "J1/F1-02/A", from: "the tools (01234567)", state: "", why: null });
});

test("the row model: apartments counted apart, a preview, an older tool version", () => {
  const r = row({
    counts: counts({ apartments: 3, counted: 1, without_design: 1, not_fitting: 1, stale: 1, preview: 1 }),
    note: "1 of 3 apartments counted; 1 without a design; 1 design does not fit",
    per_apartment: [per({ preview: true, stale: true, design: "J2/F1-02/B" }), per({ apartment: "F1-03", design: null, state: "no design", value: null }),
      per({ apartment: "F1-04", state: "not fitting", value: null, from: null, why: "the outline of F1-04 has changed since J1 drew it" })],
  });
  const v = rowView(r);
  assert.equal(v.note, "1 of 3 apartments counted; 1 without a design; 1 design does not fit");
  assert.equal(v.stale, true);
  assert.equal(v.worst, null, "a worst apartment only among several counted");
  assert.equal(v.perApartment[0].design, "J2/F1-02/B (preview)");
  assert.equal(v.perApartment[0].from, "the tools (01234567), older tool version");
  assert.deepEqual([v.perApartment[1].state, v.perApartment[1].value], ["no design", ""]);
  assert.equal(v.perApartment[2].why, "the outline of F1-04 has changed since J1 drew it");
});

test("the row model: a line no tool computes, a changed number, an agent's values", () => {
  const none = rowView(row({ id: "storage-area", title: "Storage.", status: "no_tool", rule: null, value: null, figures: [], worst: null, range: null, from: null,
    no_tool: "No tool computes this line", counts: counts({ counted: 0, judge: 2 }), note: "0 of 2 apartments counted; 2 to judge",
    per_apartment: [per({ state: "judge", value: null, from: null, why: "no tool knows this line" })] }));
  assert.equal(none.noTool, true);
  assert.equal(none.value, null);
  assert.equal(none.perApartment[0].state, "no tool computes it");
  const judge = rowView(row({ id: "daylight-depth", status: "judge", value: null, figures: [], from: null, counts: counts({ counted: 0, judge: 2 }),
    help: { figures: [], value: 1.5, unit: "m²", label: "the tools' value with their own numbers" } }));
  assert.equal(judge.noTool, true);
  assert.equal(judge.help, "the tools' value with their own numbers: 1.5 m²");
  const agent = rowView(row({ id: "storage-area", status: "no_tool", unit: "", rule: "mean", value: 3, from: "agent",
    figures: [{ label: "mean", rule: "mean", value: 3 }, { label: "sum", rule: "sum", value: 6 }], worst: null,
    counts: counts({ counted: 0, judge: 2, agent: 2 }), note: "0 of 2 apartments counted; 2 to judge",
    per_apartment: [per({ state: "judge", value: 2.5, from: "agent", version: "J12", job: "J12", how: "script" }),
      per({ apartment: "F2-02", state: "judge", value: 3.5, from: "agent", version: "J12", job: "J12", how: "judgement" })] }));
  assert.equal(agent.value, "3");
  assert.equal(agent.by, "computed by an agent");
  assert.equal(agent.note, null, "every apartment has an agent's number");
  assert.deepEqual(agent.more, ["sum 6"]);
  assert.equal(agent.perApartment[0].from, "from J12, the agent's script");
  assert.equal(agent.perApartment[1].from, "from J12, the agent's judgement");
});

test("rows grouped by section, the status line, asking again soon while computing", () => {
  const rs = [row({ id: "a" }), row({ id: "b" }), row({ id: "c", section: "Quality measures" })].map(rowView);
  assert.deepEqual(sections(rs).map((s) => [s.section, s.rows.map((r) => r.id)]), [["Basic measures", ["a", "b"]], ["Quality measures", ["c"]]]);
  const a: PerfAnswer = { subdivision: "S1", scope: { kind: "building", label: "Building", apartments: ["F1-01", "F1-02"] }, rows: [], computing: 2, stale: 0,
    stamp: "x", tools: "y", floors: [] };
  assert.equal(statusLine(a), "Building: 2 apartments · computing the values of 2 designs");
  assert.equal(pollMs(a), 1200);
  assert.equal(pollMs({ ...a, computing: 0 }), 5000);
  assert.equal(pollMs({ ...a, computing: 0, stale: 1 }), 1200);
  assert.equal(pollMs(null), 5000);
});
