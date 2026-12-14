// Where a layout comes from (D3 round 3, Generated.dc.html; src/studio/layoutSource.ts): the source in the board's words,
// the place among the outline's variants with the neighbours to step to, the criteria not met and their words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aptOrigin, criteriaWords, sourceWord, unmetTitle, variantWords } from "../src/studio/layoutSource";
import type { AptDesigns, DesignRow } from "../src/studio/contract";

const placed = (n: number) => ({ placed: true, storey: 0, rooms: [{ key: `r${n}`, name: "Living", type: "living", rings: [], label: [0, 0] }], doors: [], grid_m: 0.625 });
const row = (id: string, o: Partial<DesignRow> = {}): DesignRow => {
  const [job, , letter] = id.split("/");
  return { id, job, letter, variant: `${job}-${letter}`, accepted: false, fits: true, ...o } as DesignRow;
};

/** F1-03 with four drawable variants (B accepted, C generated with two lines broken), one that no longer fits and one
 *  without a drawing. */
function apt(): AptDesigns {
  return {
    accepted: "J2/F1-03/B",
    drawing: placed(2) as never,
    designs: [
      row("J2/F1-03/A", { source: { kind: "archive" }, unmet: [] }),
      row("J2/F1-03/B", { accepted: true, source: { kind: "archive" }, unmet: [] }),
      row("J2/F1-03/C", { source: { kind: "generated" }, unmet: [{ id: "bath-area", name: "Bathroom area" }, { id: "window-bedroom", name: "Window in bedroom" }] }),
      row("J1/F1-03/A", { fits: false, why: "drawn for an earlier outline" }),
      row("J1/F1-03/B"),
      row("J0/F1-03/A", { source: { kind: "stretched" }, unmet: null }),
    ],
    proposals: [
      { id: "J2/F1-03/A", job: "J2", drawing: placed(1) as never },
      { id: "J2/F1-03/C", job: "J2", drawing: placed(3) as never },
      { id: "J1/F1-03/A", job: "J1", drawing: placed(4) as never },
      { id: "J0/F1-03/A", job: "J0", drawing: placed(5) as never },
    ],
  };
}

test("the source in the board's words", () => {
  assert.equal(sourceWord({ kind: "archive" }), "Archive");
  assert.equal(sourceWord({ kind: "stretched" }), "Stretched");
  assert.equal(sourceWord({ kind: "generated" }), "Generated");
  assert.equal(sourceWord({ kind: "project" }), "Project");
  assert.equal(sourceWord({ kind: "new" }), "Project");
  assert.equal(sourceWord(null), null);
  assert.equal(sourceWord({ kind: "" }), null);
});

test("the shown design's place among the drawable variants, its neighbours, source and criteria", () => {
  const d = apt();
  // the accepted one when nothing else is shown: B is the 2nd of 4 (A, B, C, J0-A; the one that no longer fits and the
  // one without a drawing are not variants)
  const o = aptOrigin(d, null)!;
  assert.deepEqual(o, { source: "Archive", n: 2, of: 4, prev: "J2/F1-03/A", next: "J2/F1-03/C", unmet: [], shown: "J2/F1-03/B" });
  assert.equal(variantWords(o), "Variant 2 of 4");
  const c = aptOrigin(d, "J2/F1-03/C")!;
  assert.equal(c.source, "Generated");
  assert.equal(c.n, 3);
  assert.equal(c.unmet!.length, 2);
  assert.equal(unmetTitle(c.unmet!), "2 criteria not met");
  const first = aptOrigin(d, "J2/F1-03/A")!;
  assert.equal(first.prev, null);
  const last = aptOrigin(d, "J0/F1-03/A")!;
  assert.deepEqual([last.n, last.next, last.source, last.unmet], [4, null, "Stretched", null]);
  // a design that is not a variant: n 0, next the first variant
  const off = aptOrigin(d, "J1/F1-03/A")!;
  assert.deepEqual([off.n, off.prev, off.next], [0, null, "J2/F1-03/A"]);
  assert.equal(variantWords(off), "4 variants");
});

test("no drawable design: no origin", () => {
  assert.equal(aptOrigin(undefined, null), null);
  assert.equal(aptOrigin({ accepted: null, designs: [row("J1/F1-01/A", { fits: false })] }, null), null);
});

test("the criteria words", () => {
  assert.equal(criteriaWords([]), "all met");
  assert.equal(criteriaWords([{ id: "a", name: "A" }]), "1 not met");
  assert.equal(criteriaWords([{ id: "a", name: "A" }, { id: "b", name: "B" }]), "2 not met");
  assert.equal(criteriaWords(null), "not checked");
  assert.equal(criteriaWords(undefined), "not checked");
  assert.equal(unmetTitle([{ id: "a", name: "A" }]), "1 criterion not met");
});
