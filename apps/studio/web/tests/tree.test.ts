// The tree of variants (T022, H278; IN76 choice 3b; src/studio/tree.ts, src/ui/TreeView.tsx): one variant per row with
// a parent before its children and the path in use first, the step as the column; what a variant stands for read
// through its parents; two variants compared row by row with the apartments whose design differs; the small plans;
// the view draws the columns, the cards, the lines of the path in use and the comparison; the step bar's arrow opens it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { columnOf, compare, factsOf, layout, numbersLine, parseTree, planOf } from "../src/studio/tree";
import type { Tree, TreeNode } from "../src/studio/tree";
import { TreeCompare, TreeView, cardActs } from "../src/ui/TreeView";
import { NOT_RECORDED, VariantPreview } from "../src/ui/VariantPreview";
import { StepBar } from "../src/ui/StepBar";

const sq = (x0: number, y0: number, x1: number, y1: number): [number, number][][] => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
const node = (n: Partial<TreeNode> & { id: string; kind: TreeNode["kind"]; step: number; parent: string | null }): TreeNode => ({ auto: n.id, name: n.id, named: false, in_use: false, ...n });

// B1 > S1 > I1 (fill) > I2 (accept, a branch) and I3 (accept, in use) > S1/R1; B1 > S2
const T: Tree = {
  current: "S1/R1",
  path: ["B1", "S1", "I1", "I3", "S1/R1"],
  brief: "b2",
  nodes: [
    node({ id: "B1", kind: "building", step: 1, parent: null, at: "2026-11-27T09:00:00", numbers: { subdivisions: 2 }, plan: { building: [{ kind: "contour", points: [[0, 0], [10, 0], [10, 5], [0, 5]] }] }, fixed: true }),
    node({ id: "S1", kind: "subdivision", step: 2, parent: "B1", at: "2026-11-27T09:10:00", building: "B1", numbers: { apartments: 2, designed: 2, key: "G1-1" }, plan: { units: [{ apartment: "A", type: "2r", rings: sq(0, 0, 5, 5) }, { apartment: "B", type: "3r", rings: sq(5, 0, 10, 5) }] } }),
    node({ id: "S2", kind: "subdivision", step: 2, parent: "B1", at: "2026-11-27T09:20:00", building: "B1", numbers: { apartments: 3, designed: 0, key: "G1-2" }, plan: { units: [] } }),
    node({ id: "I1", kind: "interiors", step: 3, parent: "S1", subdivision: "S1", at: "2026-11-27T09:30:00", designs: { A: "J1/A/A", B: "J1/B/A" }, name: "Fill, 2 of 2" }),
    node({ id: "I2", kind: "interiors", step: 5, parent: "I1", subdivision: "S1", at: "2026-11-27T09:40:00", designs: { A: "J2/A/B", B: "J1/B/A" }, brief: { stamp: "b1", older: true } }),
    node({ id: "I3", kind: "interiors", step: 5, parent: "I1", subdivision: "S1", at: "2026-11-27T09:50:00", designs: { A: "J2/A/C", B: "J1/B/A" } }),
    node({ id: "S1/R1", kind: "structure", step: 5, parent: "I3", subdivision: "S1", run: "R1", at: "2026-11-27T09:55:00", numbers: { peak: 0.84, share: 0.3 } }),
  ].map((n) => ({ ...n, in_use: ["B1", "S1", "I1", "I3", "S1/R1"].includes(n.id) })),
};

test("one variant per row, a parent before its children, the path in use first among siblings; the column is the step", () => {
  const rows = layout(T);
  assert.deepEqual(rows.map((r) => r.node.id), ["B1", "S1", "I1", "I3", "S1/R1", "I2", "S2"]);
  assert.deepEqual(rows.map((r) => r.col), [0, 1, 2, 4, 4, 4, 1]);
  const i2 = rows.find((r) => r.node.id === "I2")!;
  assert.deepEqual(i2.parent, { row: 2, col: 2 }, "I2 hangs from I1, a branch");
  assert.equal(rows[0].parent, null);
  assert.equal(columnOf(0), 0, "step 0's arrow opens at the first column");
  assert.equal(columnOf(4), 3);
});

test("what a variant stands for is read through its parents: its subdivision, its designs, its structure run's load", () => {
  assert.deepEqual(factsOf(T, "I3"), { subdivision: "S1", building: "B1", key: "G1-1", apartments: 2, designed: 2, designs: { A: "J2/A/C", B: "J1/B/A" }, peak: 0.84, share: 0.3 });
  assert.equal(factsOf(T, "S1/R1").designs?.A, "J2/A/C");
  assert.equal(factsOf(T, "I2").peak, null, "no structure run was made on I2");
  assert.equal(factsOf(T, "S2").designed, 0);
});

test("two variants compared: the rows that differ marked, the apartments whose design differs named", () => {
  const c = compare(T, "I2", "I3");
  assert.deepEqual(c.differ, ["A"]);
  const load = c.rows.find((r) => r.label === "Highest load")!;
  assert.equal(load.a, "-");
  assert.equal(load.b, "84 %");
  assert.ok(load.differs);
  assert.equal(c.rows.find((r) => r.label === "Subdivision")!.differs, false);
  const s = compare(T, "S1", "S2");
  assert.equal(s.differ, null, "two subdivisions: no designs to compare");
  assert.ok(s.rows.find((r) => r.label === "Apartments")!.differs);
});

test("the small plans: a building's outline; a subdivision's first floor, an apartment filled when it has a design, marked when it differs from the variant in use", () => {
  assert.equal(planOf(T, "B1")?.kind, "building");
  const p = planOf(T, "I2");
  assert.ok(p && p.kind === "units");
  if (p && p.kind === "units") {
    assert.deepEqual(p.units.map((u) => [u.apartment, u.filled, u.differs]), [["A", true, true], ["B", true, false]]);
  }
  assert.equal(planOf(T, "S2"), null, "a subdivision without units has no plan");
  assert.equal(numbersLine(T, T.nodes.find((n) => n.id === "I2")!), "2 of 2 designed · brief changed since");
  assert.equal(numbersLine(T, T.nodes.find((n) => n.id === "S1/R1")!), "highest 84 % · 30 % need not carry");
  // H341: a variant the Run button made says so
  const byRun = { ...T.nodes.find((n) => n.id === "S1/R1")!, by: { kind: "structure", run: true, tolerance: 10 } };
  assert.equal(numbersLine(T, byRun), "highest 84 % · 30 % need not carry · by Run");
});

test("an answer the page cannot read is an empty tree", () => {
  assert.deepEqual(parseTree(null), { nodes: [], current: null, path: [], brief: null });
  assert.equal(parseTree({ nodes: [{ id: "B1" }, 3, null], current: 4 }).nodes.length, 1);
});

test("the view: the steps as columns (named as the four steps of IN78, edits last), one card per variant with its small plan, the path's lines marked, no toolbar", () => {
  const html = renderToStaticMarkup(createElement(TreeView, { tree: T, error: null, focus: 2, busy: null, ticked: ["I2"], onTick: () => {}, onGoBack: () => {}, onRename: () => {}, onClose: () => {} }));
  for (const w of ["Building", "Floor", "Apartments", "Walls", "Edits"]) assert.ok(html.includes(w), w);
  assert.equal((html.match(/class="sn-tnode[ "]/g) ?? []).length, 7);
  assert.equal((html.match(/class="sn-tplan"/g) ?? []).length, 7);
  assert.equal((html.match(/<path d="M [^"]*" class="on"/g) ?? []).length, 4, "B1-S1, S1-I1, I1-I3, I3-R1");
  assert.ok(html.includes('class="sn-tree-col on"'), "the column of the step it was opened at");
  assert.ok(/sn-tnode used now/.test(html) && html.includes(">in use"), "the variant in use");
  assert.ok(/sn-tnode ticked/.test(html), "I2 picked for the preview (6B)");
  assert.ok(!html.includes('type="checkbox"'), "no tick boxes: a click picks the variant (6B)");
  assert.ok(!/toolbar|<select/.test(html));
  assert.ok(html.includes("Click a variant to see it beside the tree"));
});

test("H294 finding B: a click anywhere on a variant picks it for the preview; the name is renamed by a double click or the pencil", () => {
  const html = renderToStaticMarkup(createElement(TreeView, { tree: T, error: null, focus: 2, busy: null, ticked: [], onTick: () => {}, onGoBack: () => {}, onRename: () => {}, onClose: () => {} }));
  assert.ok(!/<button[^>]*class="sn-tnode-name"/.test(html), "the name is no button a single click would press");
  assert.equal((html.match(/<span class="sn-tnode-name" title="[^"]*Double-click to change/g) ?? []).length, 7, "every name says how to change it");
  assert.equal((html.match(/<button type="button" class="sn-tnode-pen" aria-label="Change the name of /g) ?? []).length, 7, "a pencil on every card");
  assert.ok(html.includes("Double-click a name, or its pencil, to change it"));
  // the card's acts, pressed as the page presses them
  const ticks: string[] = [];
  let edits = 0;
  let stopped = 0;
  const ev = { stopPropagation: () => void stopped++ };
  const free = cardActs("I2", false, (id) => ticks.push(id), () => void edits++);
  free.card();
  assert.deepEqual(ticks, ["I2"], "a single click on the card (its plan, its name, its numbers) picks it");
  assert.equal(edits, 0, "and starts no renaming");
  const picked = cardActs("I2", true, (id) => ticks.push(id), () => void edits++);
  picked.card();
  assert.deepEqual(ticks, ["I2"], "a second click leaves it picked (a double click on the name does not drop it)");
  picked.nameDouble(ev);
  assert.equal(edits, 1, "a double click on the name starts renaming");
  free.pencil(ev);
  assert.equal(edits, 2, "so does the pencil");
  assert.equal(stopped, 2, "neither reaches the card");
});

test("H294 finding A: the 3D scene is hidden whenever the view is not 3D (Variants after 3D showed the city over the tree)", async () => {
  const { sceneHidden, VIEWS } = await import("../src/studio/steps");
  assert.equal(sceneHidden("variants"), true, "the tree is never under the city");
  assert.equal(sceneHidden("3d"), false);
  assert.equal(sceneHidden("plan"), false, "the plan: the scene fades into it by itself (site/SiteScene.tsx)");
  assert.deepEqual(VIEWS.map((v) => v.id).filter(sceneHidden), ["variants", "report"]);
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /<div className=\{`sn-scene\$\{sceneHidden\(shownView\) \? " sn-off" : ""\}`\}><SiteLayer /, "the page wraps the scene and hides it by the view shown");
  const css = readFileSync(new URL("../src/styles/round2.css", import.meta.url), "utf8");
  assert.match(css, /\.sn-scene\.sn-off, \.sn-scene\.sn-off \* \{ visibility: hidden !important; pointer-events: none !important; \}/, "over the scene's own inline visibility");
});

test("the list while the tree is open: the comparison of the two ticked, else how to compare", () => {
  const c = compare(T, "I2", "I3");
  const two = renderToStaticMarkup(createElement(TreeCompare, { tree: T, ticked: ["I2", "I3"], rows: c.rows, differ: c.differ, onUntick: () => {} }));
  assert.ok(two.includes("Comparing two variants") && two.includes("The design differs in 1 apartment: A."));
  assert.ok(/sn-cmp-row differs/.test(two));
  const one = renderToStaticMarkup(createElement(TreeCompare, { tree: T, ticked: ["I2"], rows: null, differ: null, onUntick: () => {} }));
  assert.ok(one.includes("tick a second one") && one.includes("S1/R1"));
});

test("the tree opens from the view switch at the step bar's end (IN79 6B, R28: the per-step arrows went), Variants with the number of variants, marked while open", () => {
  // H316 (IN83): the ribbon's props; the view switch stays at its end (IN88, H320: the Brief button in place of Building)
  const rib = { made: 3, running: null, run: null, links: [true, true] as const, onLink: () => {}, onRun: () => {}, onStop: () => {}, brief: { ready: true, missing: 0, changed: null, line: "ready", title: "", onClick: () => undefined } };
  const html = renderToStaticMarkup(createElement(StepBar, { ...rib, view: "variants", onView: () => {}, variants: 7 }));
  assert.ok(!html.includes("sn-step-var"), "no arrow on any step");
  assert.match(html, /aria-selected="true" class="on">Variants<span class="c">7<\/span>/);
  const none = renderToStaticMarkup(createElement(StepBar, rib));
  assert.ok(!none.includes("sn-views"));
});

test("6B: the variant picked beside the tree: its numbers against the variant in use, those that differ marked, the numbers not recorded yet said so, Use and Compare", () => {
  const html = renderToStaticMarkup(createElement(VariantPreview, { tree: T, id: "I2", busy: null, onUse: () => {}, onClose: () => {} }));
  assert.match(html, /<b class="id">I2<\/b>/);
  assert.ok(html.includes("Use this variant"));
  assert.ok(html.includes(`Compare with ${T.current}`));
  assert.match(html, /<tr class="differs">/);
  for (const k of NOT_RECORDED) assert.ok(html.includes(`<td>${k}</td><td>not recorded</td>`), k);
  const cur = renderToStaticMarkup(createElement(VariantPreview, { tree: T, id: T.current, busy: null, onUse: () => {}, onClose: () => {} }));
  assert.ok(!cur.includes("Use this variant") && cur.includes("in use"), "the variant in use is not offered again");
  const none = renderToStaticMarkup(createElement(VariantPreview, { tree: T, id: null, busy: null, onUse: () => {}, onClose: () => {} }));
  assert.ok(none.includes("Click a variant in the tree"));
});
