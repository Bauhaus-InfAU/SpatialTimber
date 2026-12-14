// The mark of a Design performance line (H085, H093; studio/perfMark.ts): the target is the one the row's measures line
// states in the Design Knowledge now (sent by the server as `target`); good when the value meets it, ok when it misses
// by at most a tenth of it, bad beyond; no target or no value gives none (a grey dot, not counted in the header); a
// scope of several apartments is checked by the apartment that does worst.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as PM from "../src/studio/perfMark";
import { MARK_SLACK, checked, markCounts, markOf, rowMark, targetOf, targetWords } from "../src/studio/perfMark";
import type { Target } from "../src/studio/perfMark";

const at = (better: "lower" | "higher", value: number, extra: Partial<Target> = {}): Target =>
  ({ better, value, range: null, unit: "", words: `${better === "lower" ? "at most" : "at least"} ${value}`, factor: 1, ...extra });
const range = (lo: number, hi: number, extra: Partial<Target> = {}): Target =>
  ({ better: "range", value: null, range: [lo, hi], unit: "", words: `between ${lo} and ${hi}`, factor: 1, ...extra });
const per = (...xs: [string, unknown][]) => xs.map(([apartment, value]) => ({ apartment, value }));

test("higher is better: at or above the target good, within a tenth below ok, further below bad", () => {
  const t = at("higher", 90);
  assert.equal(MARK_SLACK, 0.1);
  assert.equal(markOf(95, t), "good");
  assert.equal(markOf(90, t), "good");
  assert.equal(markOf(89.9, t), "ok");
  assert.equal(markOf(81, t), "ok");
  assert.equal(markOf(80.99, t), "bad");
  assert.equal(markOf(0, t), "bad");
});

test("lower is better: at or below the target good, within a tenth above ok, further above bad; a target of 0 has no slack", () => {
  const t = at("lower", 2.5);
  assert.equal(markOf(2, t), "good");
  assert.equal(markOf(2.5, t), "good");
  assert.equal(markOf(2.75, t), "ok");
  assert.equal(markOf(2.76, t), "bad");
  const z = at("lower", 0);
  assert.equal(markOf(0, z), "good");
  assert.equal(markOf(1, z), "bad");
});

test("a range: inside good, outside within a tenth of the bound it misses ok, further bad", () => {
  const t = range(50, 65);
  assert.equal(markOf(50, t), "good");
  assert.equal(markOf(60, t), "good");
  assert.equal(markOf(65, t), "good");
  assert.equal(markOf(45, t), "ok");
  assert.equal(markOf(44.9, t), "bad");
  assert.equal(markOf(71.5, t), "ok");
  assert.equal(markOf(71.6, t), "bad");
});

test("a target in % of a share is turned into the row's units; units that do not match give none", () => {
  const pct = at("lower", 12, { unit: "%", words: "at most 12 %", factor: 0.01 });
  assert.equal(markOf(0.11, pct), "good");
  assert.equal(markOf(0.12, pct), "good");
  assert.equal(markOf(0.13, pct), "ok");
  assert.equal(markOf(0.14, pct), "bad");
  assert.equal(markOf(0.11, { ...pct, factor: null, why: "the target is in % but the line's value is in m²" }), "none");
});

test("no target or no value: none, a grey dot", () => {
  assert.equal(markOf(12, null), "none");
  assert.equal(markOf(null, at("higher", 1)), "none");
  assert.equal(markOf(Number.NaN, at("higher", 1)), "none");
  assert.equal(rowMark({ value: 1200 }).mark, "none", "a line without a target");
  assert.equal(rowMark({ value: 1200, target: null }).mark, "none");
  assert.equal(rowMark({ value: null, target: at("higher", 90) }).mark, "none", "a line without a value");
  assert.equal(rowMark({ value: { Hall: 3 }, target: at("lower", 1) }).mark, "none", "counts per kind are not one number");
  assert.equal(targetOf({ target: { better: "sideways", value: 3 } }), null);
  assert.equal(targetOf({ target: { better: "range", range: [1] } }), null);
  assert.equal(Object.keys(PM).includes("PERF_TARGETS"), false, "the fixed table is gone");
});

test("a row's mark follows the target its line states: higher, lower, a range, and a changed number changes the mark", () => {
  const server = (t: object) => ({ value: 0.14, target: { unit: "", factor: 1, ...t } });
  assert.equal(rowMark({ value: 93.2, target: { better: "higher", value: 90, range: null, unit: "", words: "at least 90", factor: 1 } }).mark, "good");
  assert.equal(rowMark({ value: 70, target: { better: "higher", value: 90, range: null, unit: "", words: "at least 90", factor: 1 } }).mark, "bad");
  assert.equal(rowMark({ value: 58, target: { better: "range", value: null, range: [50, 65], unit: "m²", words: "between 50 m² and 65 m²", factor: 1 } }).mark, "good");
  const before = rowMark(server({ better: "lower", value: 12, unit: "%", factor: 0.01, words: "at most 12 %" }));
  const after = rowMark(server({ better: "lower", value: 15, unit: "%", factor: 0.01, words: "at most 15 %" }));
  assert.equal(before.mark, "bad");
  assert.equal(after.mark, "good", "The architect changed 12 % into 15 % in the Design Knowledge");
  assert.equal(rowMark(server({ better: "lower", value: 13, unit: "%", factor: 0.01, words: "at most 13 %" })).mark, "ok");
});

test("several apartments: the one that does worst is checked; one apartment: its own value", () => {
  const t = at("lower", 0.12);
  const r = { value: 0.11, target: t, per_apartment: per(["F1-01", 0.08], ["F1-02", 0.16], ["F1-03", null], ["F1-04", 0.1]) };
  assert.deepEqual(checked(r, t), { value: 0.16, apartment: "F1-02", of: 3 });
  const m = rowMark(r);
  assert.equal(m.mark, "bad", "the building's mean meets the target, F1-02 does not");
  assert.equal(m.apartment, "F1-02");
  const hi = at("higher", 90);
  assert.equal(checked({ value: 95, per_apartment: per(["A", 96], ["B", 92]) }, hi).apartment, "B", "all meet it: the closest to missing it");
  assert.equal(rowMark({ value: 95, target: hi, per_apartment: per(["A", 96], ["B", 92]) }).mark, "good");
  const one = rowMark({ value: 0.1, target: t, per_apartment: per(["F1-01", 0.1]) });
  assert.equal(one.mark, "good");
  assert.equal(one.apartment, null);
  const inRange = range(50, 65);
  assert.equal(checked({ value: 120, per_apartment: per(["A", 52], ["B", 47], ["C", 66]) }, inRange).apartment, "B");
});

test("the header counts good, ok and bad, the grey dots apart", () => {
  const marks = [
    rowMark({ value: 95, target: at("higher", 90) }),
    rowMark({ value: 2.6, target: at("lower", 2.5) }),
    rowMark({ value: 3, target: at("lower", 0) }),
    rowMark({ value: 1200 }),
    rowMark({ value: null, target: at("higher", 90) }),
  ].map((m) => m.mark);
  assert.deepEqual(marks, ["good", "ok", "bad", "none", "none"]);
  assert.deepEqual(markCounts(marks), { good: 1, ok: 1, bad: 1, none: 2 });
});

test("the target in words", () => {
  const pct = at("lower", 12, { unit: "%", words: "at most 12 %", factor: 0.01 });
  assert.equal(targetWords(rowMark({ value: 0.1, target: pct })), "Target: at most 12 % (Design Knowledge); a miss of at most a tenth of it is ok.");
  assert.match(targetWords(rowMark({ value: 0.13, target: pct, per_apartment: per(["F1-01", 0.1], ["F1-02", 0.16]) })), /is ok\. Checked per apartment, the worst: F1-02 \(0\.16\)\.$/);
  assert.match(targetWords(rowMark({ value: 1200 })), /^No target: the line in the Design Knowledge states none/);
  assert.match(targetWords(rowMark({ value: null, target: pct })), /no value to check yet/);
  assert.match(targetWords(rowMark({ value: 40, target: { ...pct, factor: null, why: "the target is in % but the line's value is in m²" } })), /but the target is in % .*; not marked\.$/);
});
