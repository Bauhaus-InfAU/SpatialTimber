// The tags of the apartments that do not comply in the 3D view (src/site/extension3d/failTags.ts, FailTags3D.tsx;
// 2026-12-23): the plan's test and the plan's words in both languages, one short tag or one a reason for a selected
// apartment; where a tag may stand (over the top first, then on a facade, never on a wall between apartments); and that
// the view marks them with the tag alone: no line, colour or face of the extension knows of them.
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setLang } from "@spatialtimber/ui/lang";
import { fails3d } from "../src/site/extension3d/failTags";
import type { StoreysData } from "../src/site/storeysData";
import type { AptFails } from "../src/studio/contract";
import type { XY } from "../src/design/model";

const H = 3;
const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const why = (criterion: string, title: string) => ({ criterion, title, title_code: null, room: null, name: null, measured: null, limit: null, unit: null, words: null });
const fail = (design: string, ...reasons: ReturnType<typeof why>[]): AptFails => ({ design, reasons }) as unknown as AptFails;
// two storeys of 20 × 8 m, two apartments side by side on each
const DATA = {
  model: {
    layouts: [{ floor: 0, units: [] }, { floor: 1, units: [] }],
    apartments: [{ id: "F1-01", floor: 0, unitId: "a" }, { id: "F1-02", floor: 0, unitId: "b" }, { id: "F2-01", floor: 1, unitId: "c" }, { id: "F2-02", floor: 1, unitId: "d" }],
    shown: { "F1-01": { design: "J1/F1-01/A" }, "F1-02": { design: "J1/F1-02/B" }, "F2-01": { design: "J1/F2-01/A" }, "F2-02": { design: "J1/F2-02/A" } },
  },
  floors: [["F1-01", "F1-02"], ["F2-01", "F2-02"]].map(([a, b]) => ({ input: { contours: [rect(0, 0, 20, 8)], units: [{ apt: a, rings: [rect(0, 0, 10, 8)] }, { apt: b, rings: [rect(10, 0, 20, 8)] }] } })),
  selection: [],
  fails: {
    "F1-02": fail("J1/F1-02/A", why("wc", "No second WC.")),                                  // of another design than the one shown
    "F2-01": fail("J1/F2-01/A", why("entrance", "The entrance opens into the hall."), why("loggia", "Loggia.")),
  },
} as unknown as StoreysData;
const sel = (apartment: string) => ({ ...DATA, selection: [{ apartment, room: null, design: null }] }) as StoreysData;

test("a tag for every apartment whose reasons are of the design shown, in the plan's words", () => {
  setLang("en");
  const [t, ...more] = fails3d(DATA, H);
  assert.equal(more.length, 0);
  assert.deepEqual([t.apartment, t.storey, t.design, t.picked], ["F2-01", 1, "J1/F2-01/A", false]);
  assert.deepEqual(t.words, ["F2-01 · 2 fail"]);
  assert.match(t.title, /^F2-01 does not comply: /);
  setLang("de");
  assert.deepEqual(fails3d(DATA, H)[0].words, ["F2-01 · 2 nicht erfüllt"]);
  setLang("en");
  assert.deepEqual(fails3d({ ...DATA, fails: undefined }, H), []);
  assert.deepEqual(fails3d({ ...DATA, fails: {} }, H), []);
});

test("a selected apartment says its reasons, one a tag, over it", () => {
  setLang("en");
  const [t] = fails3d(sel("F2-01"), H);
  assert.equal(t.picked, true);
  assert.deepEqual(t.words, ["F2-01 · The entrance opens into the hall", "F2-01 · Loggia"]);
  assert.equal(t.anchors.length, 1);
  assert.ok(t.anchors[0][1] > H);
  // another one selected: the short tag stays
  assert.deepEqual(fails3d(sel("F2-02"), H)[0].words, ["F2-01 · 2 fail"]);
});

test("where a tag may stand: over the top, then just outside each facade, never on the wall to the neighbour", () => {
  const [t] = fails3d(DATA, H);
  const [top, ...sides] = t.anchors;
  assert.deepEqual([top[0], top[2]], [5, 4]);
  assert.ok(top[1] > H);
  const at = sides.map((a) => [Math.round(a[0]), Math.round(a[2])].join(",")).sort();
  assert.deepEqual(at, ["0,4", "5,0", "5,8"]);
  for (const a of sides) assert.ok(a[1] > 0 && a[1] < H);
});

test("the tag is the only mark: the extension's boxes, lines and colours do not know the failing apartments", () => {
  for (const f of ["build.ts", "colours.ts"]) assert.doesNotMatch(readFileSync(new URL(`../src/site/extension3d/${f}`, import.meta.url), "utf8"), /fails|failTags/i, f);
});
