// D3 round 3 part C (board Generated, GL-P and GL-A): the selected apartment's chip says where its layout comes from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { originWidth } from "../src/ui/editor/OriginChip";
import type { AptOrigin } from "../src/studio/layoutSource";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { EDITOR } from "../src/texts/editor";

const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("the origin widens the chip by its words, its steps and its count", () => {
  const o: AptOrigin = { source: "Generated", n: 2, of: 4, prev: "a", next: "c", unmet: null, shown: "b" };
  const one = { ...o, of: 1, n: 1, prev: null, next: null };
  assert.equal(originWidth(null), 0);
  assert.ok(originWidth(o) > originWidth(one), "previous and next take room");
  assert.ok(originWidth({ ...o, unmet: [{ id: "c1", name: "Bathroom area" }] }) > originWidth(o), "the count takes room");
});

test("the chip carries the count, the source and the variant with previous and next; a step previews as the list does", () => {
  const fl = src("ui/editor/FloorLevel.tsx");
  assert.ok(fl.includes("const origin = view.originFor?.(selApt) ?? null;"));
  assert.ok(fl.includes("{origin && <UnmetBadge origin={origin} />}"));
  assert.ok(fl.includes("{origin && <OriginPill origin={origin} />}"));
  assert.ok(fl.includes("+ originWidth(origin)"));
  const dc = src("ui/DesignCanvas.tsx");
  assert.ok(dc.includes("const o = aptOrigin(designs[apt], shown[apt]?.design ?? null);"));
  assert.ok(dc.includes("onStep: (id: string) => setPreview(clickRow(designs[apt], apt, id).preview)"));
  const oc = src("ui/editor/OriginChip.tsx");
  // the two steps' words are in the editor's text table since the page's German (texts/editor.ts)
  assert.ok(oc.includes("aria-label={t.previousVariant}") && oc.includes("aria-label={t.nextVariant}"));
  assert.deepEqual([textsIn(EDITOR, "en").previousVariant, textsIn(EDITOR, "en").nextVariant], ["Previous variant", "Next variant"]);
  const css = src("styles/canvas3.css");
  assert.match(css, /\.sn-chipunmet-n \{[^}]*background: var\(--st-clay\)/, "the count in clay");
  assert.match(css, /\.sn-chipunmet:hover \.sn-chipunmet-list, \.sn-chipunmet\.on \.sn-chipunmet-list \{ display: flex; \}/, "hover or click lists them");
});

test("the design sheet lists the task's apartments with the designs answer and the types", () => {
  const app = src("ui/App.tsx");
  assert.ok(app.includes("designs={designs.map}"));
  assert.ok(app.includes("typeOf={(apt) => opened?.subdivision?.apartments.find((x) => x.id === apt)?.typeName ?? null}"));
});
