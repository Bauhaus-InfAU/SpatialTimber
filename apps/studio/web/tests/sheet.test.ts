// The sheet model (AP12, DESIGN.md section 5): the inputs led by the summary, the general report's rows, the plans per
// apartment with Accept all, a plan's four tabs, a brief job's lines with their conflicts, and the brief as used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attemptGroups, fold, fromWords, inputPictures, normOutline, planArea, briefAsUsed, canAcceptAll, checkChip, checkedNote, checkRows, detailKey, inputsModel, lineRows, planTabs, plansByApartment, reportRows } from "../src/studio/sheet";
import type { JobSheet } from "../src/studio/contract";
import { setLang } from "@spatialtimber/ui/lang";
import { setServerTables } from "../src/texts/server";

const fx = (n: string) => JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", n), "utf8")) as JobSheet;
const design = fx("sheet_design.json");
const brief = fx("sheet_brief.json");

test("the inputs are led by the summary, then the instructions as sent and the rest", () => {
  const m = inputsModel(design);
  assert.equal(m.summary, "The architect wants both bedrooms on the courtyard side and a wider entrance in F2-03 (comment C5).");
  assert.deepEqual(m.fields.map((f) => f.k), ["Instructions as sent", "Apartments", "Comment C5, F2-03, living room", "Agent", "Suggested, and kept"]);
  assert.equal(m.fields[1].v, "F2-03 (new), F2-04 (adapt the accepted design)");
  assert.equal(m.fields[4].v, "Claude Opus: two linked layouts on a hard outline");
  assert.deepEqual(inputsModel(brief).fields.slice(-2).map((f) => [f.k, f.v]), [["Agent", "Claude Sonnet"], ["Suggested", "Claude Opus: careful wording"]]);
});

test("the general report: asked, done per apartment, what worked, what did not and why, summary", () => {
  const rows = reportRows(design);
  assert.deepEqual(rows.map((r) => r.k), ["Asked", "Done", "What worked", "What did not work, and why", "Summary"]);
  assert.deepEqual(rows[1].items, ["F2-03: new plan, bedrooms on the courtyard (plan A)", "F2-04: the accepted plan adapted (plan A)"]);
  assert.deepEqual(rows[3].items, ["a 1.5 m entrance in F2-03: the core leaves only 1.25 m"]);
  assert.deepEqual(reportRows(brief).map((r) => r.k), ["Asked", "Done", "Summary"]);
  assert.deepEqual(reportRows({ ...design, report: {} }), []);
});

test("plans per apartment in the job's order, Accept all only for two or more apartments with one plan each", () => {
  assert.deepEqual(plansByApartment(design).map((g) => g.apartment), ["F2-03", "F2-04"]);
  assert.equal(canAcceptAll(design), true);
  const allIn = { ...design, result: { ...design.result, plans: design.result.plans!.map((p) => ({ ...p, accepted: true })) } };
  assert.equal(canAcceptAll(allIn), false);
  assert.equal(canAcceptAll({ ...design, head: { ...design.head, candidates: true } }), false);
  assert.equal(canAcceptAll({ ...design, head: { ...design.head, state: "working" } }), false);
  assert.equal(canAcceptAll(brief), false);
  const one = { ...design, result: { ...design.result, plans: design.result.plans!.filter((p) => p.apartment === "F2-04") } };
  assert.equal(canAcceptAll(one), false, "one apartment: its own Accept is enough");
});

test("a plan opens the four tabs of today's design sheet, with counts", () => {
  const key = detailKey("J7/F2-03/A");
  assert.equal(key, "F2-03/A");
  const tabs = planTabs(design.details![key]);
  assert.deepEqual(tabs.map((t) => [t.label, t.count]), [["Plan", null], ["Measures", 2], ["Design report", null], ["Review", 1]]);
  assert.deepEqual(planTabs(undefined).map((t) => t.count), [null, null, null, null]);
});

test("a plan without a review (DP25): a Check tab with the tools' verdicts beside the designer's, a chip, the sheet's sentence", () => {
  const key = detailKey("J7/F2-03/A");
  const d = {
    ...design.details![key],
    review: null,
    compare: null,
    check: {
      valid: true,
      target: false,
      failures: [],
      lines: [
        { file: "criteria", id: "min-bedroom-width", covered: true, verdict: "not met", how: "tool", why: "bedroom b is 2.5 m wide" },
        { file: "criteria", id: "bath-window", covered: false, verdict: null, how: "judgement", why: "no tool reads windows here" },
      ],
    },
  };
  const tabs = planTabs(d);
  assert.deepEqual(tabs.map((t) => [t.label, t.count]), [["Plan", null], ["Measures", 2], ["Design report", null], ["Check", 1]]);
  const rows = checkRows(d);
  assert.deepEqual(rows.map((r) => [r.name, r.tools, r.design, r.differs]), [
    ["Every bedroom is at least 2.75 m wide.", "not met", "met", true],
    ["The bathroom has a window.", "left to judge", "met", false],
  ]);
  // a plan with a review keeps its Review tab and its count of disagreements, as before
  assert.deepEqual(planTabs(design.details![key]).map((t) => t.label), ["Plan", "Measures", "Design report", "Review"]);
  // the chip: the server's words, or the same from valid and target
  assert.deepEqual(checkChip({ check: "valid, target met", valid: true, target: true }), { text: "valid, target met", tone: "ok" });
  assert.deepEqual(checkChip({ valid: true, target: false }), { text: "valid, target not met", tone: "plain" });
  assert.deepEqual(checkChip({ valid: false, target: false }), { text: "not valid", tone: "warn" });
  assert.equal(checkChip({ valid: null }), null);
  // the sentence: the server's, or the same when no plan of the job has a review; none for a job with a review
  const plain = { ...design, result: { ...design.result, plans: design.result.plans!.map((p) => ({ ...p, verdict: null, lines_differ: null })) } };
  assert.match(checkedNote(plain) ?? "", /^Checked by the tools; no review\./);
  assert.equal(checkedNote(design), null);
  const said = { ...design, result: { ...design.result, checked: "Checked by the tools; no review." } } as typeof design;
  assert.equal(checkedNote(said), "Checked by the tools; no review.");
});

test("the Check tab says the checker's words of a line by the code beside them (why a line does not apply)", () => {
  const stc = (l: string) => JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), `../../../../stc/src/stc/text/${l}.json`), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  // the check file as the server hands it over (`sheet._check_codes`): `why_code` beside every line's `why`
  const d = { proposal: "J1/F1-01/A", lines: { "criteria:loggia-on-facade": "Every loggia lies on a facade.", "criteria:bedroom-largest": "The bedroom is the largest sleeping room.", "criteria:min-room-area": "Minimum room areas." }, check: { valid: true, target: true, failures: [], lines: [
    { file: "criteria", id: "loggia-on-facade", covered: false, verdict: "not applicable", how: "none", why: "the plan has no loggia", why_code: { text: "the plan has no loggia", code: "check.why.no_zone", params: { zone: "loggia" } } },
    { file: "criteria", id: "bedroom-largest", covered: false, verdict: "not applicable", how: "none", why: "BEDL: not applicable: the plan has no bedroom or no children's room",
      why_code: { text: "BEDL: not applicable: the plan has no bedroom or no children's room", code: "check.why.na.bedl", params: { rules: "BEDL" } } },
    // a rule's status line has no code: as the checker wrote it
    { file: "criteria", id: "min-room-area", covered: true, verdict: "met", how: "tool", why: "R2: pass", why_code: { text: "R2: pass", code: null, params: {} } },
  ] } } as unknown as Parameters<typeof checkRows>[0];
  assert.deepEqual(checkRows(d).map((r) => r.why), ["the plan has no loggia", "BEDL: not applicable: the plan has no bedroom or no children's room", "R2: pass"]);
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names });
  setLang("de");
  try {
    assert.deepEqual(checkRows(d).map((r) => r.why), ["Grundriss ohne Loggia", "BEDL: nicht anwendbar, weil der Grundriss kein Schlafzimmer oder kein Kinderzimmer hat", "R2: pass"]);
  } finally {
    setLang("en");
  }
});

test("a brief job's lines with their conflicts", () => {
  const rows = lineRows(brief.result.lines);
  assert.deepEqual(rows.map((r) => [r.key, r.change, r.conflict]), [["criteria:loggia", "ticked", false], ["criteria:min-bedroom-width", "number", true], ["goals:loggia-south", "added", false]]);
  assert.equal(rows[1].before, "Every bedroom is at least 2.5 m wide.");
  assert.equal(rows[0].after, "A loggia for every apartment.");
  assert.equal(rows[2].before, "");
});

test("the brief as used, with the lines that differ from today's brief marked", () => {
  const used = briefAsUsed(design);
  assert.deepEqual(used.map((f) => [f.file, f.differ]), [["criteria", 1], ["goals", 0]]);
  const crit = used[0].lines.filter((l) => !l.heading);
  assert.deepEqual(crit.map((l) => [l.text, l.ticked, l.differs]), [
    ["Every bedroom is at least 2.75 m wide.", true, true],
    ["A loggia for every apartment.", false, false],
    ["The bathroom has a window.", true, false],
  ]);
  assert.deepEqual(briefAsUsed(brief), []);
});

test("the attempts per apartment in the job's order, by number, with their drawings or the reason (H085)", () => {
  const dr = { placed: true, storey: 1, grid_m: 0.625, rooms: [{ key: "l", type: "Living room", name: "Living room", area_m2: 10, cells: 4, rings: [[[0, 0], [1, 0], [1, 1], [0, 1]]], label: [0.5, 0.5] }], doors: [] };
  const s = {
    ...design,
    result: {
      ...design.result,
      attempts: {
        "F2-04": [{ n: 1, tried: "hall first", worked: null, did_not_work: "too long", drawing: dr, problem: null }],
        "F2-03": [
          { n: 2, tried: "row short", worked: "", did_not_work: "grid", drawing: null, problem: "the grid is not the outline's size" },
          { n: 1, tried: " bedrooms south ", worked: "quiet", did_not_work: null, drawing: dr, problem: null },
        ],
        "F2-03@B": [{ n: 1, tried: "on B", drawing: { placed: false, why: "x" } }],
        junk: "not a list",
      },
    },
  } as unknown as JobSheet;
  const g = attemptGroups(s);
  assert.deepEqual(g.map((x) => [x.key, x.apartment, x.option]), [["F2-03", "F2-03", null], ["F2-03@B", "F2-03", "B"], ["F2-04", "F2-04", null]]);
  assert.deepEqual(g[0].rows.map((r) => [r.n, r.tried, r.worked, r.didNot, !!r.drawing, r.problem]), [
    [1, "bedrooms south", "quiet", null, true, null],
    [2, "row short", null, "grid", false, "the grid is not the outline's size"],
  ]);
  assert.equal(g[1].rows[0].drawing, null, "a drawing that is not placed is no picture");
  assert.deepEqual(attemptGroups(design), [], "a sheet without attempts");
});

test("an older task's attempts in words: grouped per plan letter, then by number (H085)", () => {
  const s = { ...design, result: { ...design.result, attempts: { "F2-03": [
    { n: 2, tried: "b2", did_not_work: "r", drawing: null, problem: null, variant: "B" },
    { n: 1, tried: "a1", did_not_work: "r", drawing: null, problem: null, variant: "A" },
    { n: 1, tried: "b1", did_not_work: "r", drawing: null, problem: null, variant: "B" },
  ] } } } as unknown as JobSheet;
  assert.deepEqual(attemptGroups(s)[0].rows.map((r) => `${r.variant}${r.n} ${r.tried}`), ["A1 a1", "B1 b1", "B2 b2"]);
});

const OUT = { placed: true, rings: [[[0, 0], [5, 0], [5, 7.5], [0, 7.5]]], edges: [{ kind: "facade", a: [0, 0], b: [5, 0] }, { kind: "core", a: "x" }], entrance_wall: [{ a: [0, 7.5], b: [5, 7.5] }], entrance: [], fixed: { shafts: [], walls: [], supports: [] }, grid_m: 0.625, area_m2: 37.5, type: "1r" };

test("the inputs as pictures per apartment in the job's order: outline, the design it starts from, the options' outlines (H085)", () => {
  const dr = { placed: true, storey: 1, grid_m: 0.625, rooms: [{ key: "l", type: "Living room", name: "Living room", area_m2: 20, cells: 4, rings: [[[0, 0], [1, 0], [1, 1], [0, 1]]], label: [0.5, 0.5] }], doors: [] };
  const s = { ...design, inputs: { ...design.inputs, pictures: {
    "F2-04": { outline: OUT, from: [{ name: "J2/F2-04/A", role: "adapt", concept: null, drawing: dr }, { name: "i0", role: "differ", drawing: { placed: false, why: "x" } }] },
    "F2-03": { outline: { placed: false, why: "no frame" }, from: [], options: { B: OUT, A: OUT, C: { placed: false } } },
  } } } as unknown as JobSheet;
  const r = inputPictures(s);
  assert.deepEqual(r.map((x) => [x.apartment, x.start]), [["F2-03", "new"], ["F2-04", "accepted"]]);
  assert.equal(r[0].outline, null, "an outline that is not placed is no picture");
  assert.deepEqual(r[0].options.map((o) => o.option), ["A", "B"]);
  assert.equal(r[1].outline?.edges.length, 1, "a malformed edge is left out");
  assert.deepEqual(r[1].from.map((f) => [fromWords(f), !!f.drawing]), [["starts from J2/F2-04/A", true], ["a different idea from i0", false]]);
  assert.deepEqual(inputPictures(design).map((x) => [x.apartment, x.outline, x.from.length]), [["F2-03", null, 0], ["F2-04", null, 0]], "a sheet without pictures keeps its apartments");
  assert.equal(fromWords({ name: "J1/F1-02/A", role: "edit" }), "you started from J1/F1-02/A");
});

test("normOutline keeps a placed outline with its parts and a default grid (H085)", () => {
  const o = normOutline({ ...OUT, grid_m: 0, fixed: { shafts: [{ kind: "plumbing", rings: [] }, { kind: "x" }], walls: [{ a: [0, 0], b: [1, 0] }], supports: [{ at: [1, 1] }, {}] } })!;
  assert.equal(o.grid_m, 0.625);
  assert.deepEqual([o.fixed.shafts.length, o.fixed.walls.length, o.fixed.supports.length], [1, 1, 1]);
  assert.equal(normOutline(null), null);
  assert.equal(normOutline({ placed: true, rings: [] }), null);
});

test("long text folds at a word end; a plan's area is the sum of its rooms (H085)", () => {
  assert.deepEqual(fold("short"), { head: "short", cut: false });
  const long = "word ".repeat(80).trim();
  const f = fold(long, 50);
  assert.equal(f.cut, true);
  assert.ok(f.head.endsWith(" ...") && f.head.length <= 54 && !f.head.includes("wor ..."), f.head);
  const dr = { placed: true, storey: 1, grid_m: 0.625, rooms: [{ area_m2: 12.5 }, { area_m2: 7.25 }], doors: [] };
  assert.equal(planArea({ drawing: dr as never }), 19.75);
  assert.equal(planArea({ drawing: { placed: false, why: "x" } }), null);
  assert.equal(planArea({ drawing: null }), null);
});
