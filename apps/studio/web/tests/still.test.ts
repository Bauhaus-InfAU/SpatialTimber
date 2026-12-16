// R25 (review round 2, H284): "when moving through the steps i do not want the view on canvas to shift or to reload".
// The plan's camera is one transform for every step (ui/useBuilding.ts), but her canvas keeps `metresAcross` across its
// own width: when a step shows the left bar (steps 1 and 2) or hides it, the plan changes its size on the page and the
// drawing zoomed and slid with it. `keepPlace` (studio/still.ts) gives the transform that keeps every point of the model
// where it was on the page (the same metres per pixel, the same page position), whatever the plan's box does; the page
// applies it whenever the plan's box changes (ui/useStillView.ts). Pure; the page's box in pixels.
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepPlace, pageOf } from "../src/studio/still";
import { viewBoxOf } from "../src/ui/fit";

const T = { metresAcross: 54, centerX: 0, centerY: -3.6 };
// the plan's box in step 3 (no left bar) and in step 2 (the left bar takes 372 px and a gap of 16 on the left)
const wide = { left: 16, top: 62, width: 1700, height: 1000 };
const narrow = { left: 16 + 372 + 16, top: 62, width: 1700 - 372 - 16, height: 1000 };

test("R25: a point of the model stays where it was on the page when the left bar comes and goes", () => {
  const t2 = keepPlace(T, wide, narrow);
  for (const p of [[0, 0], [-20, -10], [20, 3.75], [7.5, -4.2]] as [number, number][]) {
    const a = pageOf(T, wide, p);
    const b = pageOf(t2, narrow, p);
    assert.ok(Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9, `${p}: ${a} then ${b}`);
  }
  assert.ok(Math.abs(t2.metresAcross / narrow.width - T.metresAcross / wide.width) < 1e-12, "the same metres per pixel: no zoom");
  const back = keepPlace(t2, narrow, wide);
  assert.ok(Math.abs(back.metresAcross - T.metresAcross) < 1e-9 && Math.abs(back.centerX - T.centerX) < 1e-9 && Math.abs(back.centerY - T.centerY) < 1e-9, "and back: the view of step 3 as it was");
});

test("R25: the chat line opening under the plan leaves the model where it is (the height only)", () => {
  const low = { ...wide, height: 600 };
  const t2 = keepPlace(T, wide, low);
  assert.equal(t2.metresAcross, T.metresAcross);
  const [x0, y0] = viewBoxOf(T, wide.width, wide.height);
  const [x1, y1] = viewBoxOf(t2, low.width, low.height);
  assert.ok(Math.abs(x0 - x1) < 1e-9 && Math.abs(y0 - y1) < 1e-9, "the top left corner of the plan shows the same point");
});

test("R25: nothing changes when the box does not, and a box without size is never kept to", () => {
  assert.equal(keepPlace(T, wide, { ...wide }), T);
  assert.equal(keepPlace(T, { left: 0, top: 0, width: 0, height: 0 }, wide), T);
  assert.equal(keepPlace(T, wide, { left: 0, top: 0, width: 0, height: 0 }), T);
});

test("R25: the plan fades in once per page, not again at every step's canvas", async () => {
  const { revealOnce } = await import("../src/studio/still");
  assert.equal(revealOnce("test-plan", "st-reveal d3"), "st-reveal d3");
  assert.equal(revealOnce("test-plan", "st-reveal d3"), "", "the other step's canvas mounts without the reveal");
  const { readFileSync } = await import("node:fs");
  for (const f of ["BuildingCanvas.tsx", "DesignCanvas.tsx"]) {
    const src = readFileSync(new URL(`../src/ui/${f}`, import.meta.url), "utf8");
    assert.ok(!/className="sd-col sd-centre st-reveal/.test(src), `${f}: the plan's section reveals once (revealOnce), not at each mount`);
    assert.match(src, /revealOnce\("plan"/);
  }
});

// H294: one plan across the four steps. Her canvas (Building, Floor) and the design canvas (Apartments, Walls) used to
// swap, so the plan was mounted anew between Floor and Apartments. Both now stay mounted in one box (studio/still.ts
// `planLayers`, ui/App.tsx `.sn-stack`); a step change only shows one and hides the other, the camera untouched.
test("H294: through every step change both canvases stay mounted, one shown, and the camera is the same", async () => {
  const { planLayers } = await import("../src/studio/still");
  const { stageReducer, initialWorkspace } = await import("../src/studio/stages");
  const { STEPS, stepN } = await import("../src/studio/steps");
  const mounted = (l: ReturnType<typeof planLayers>) => ["her", ...(l.design ? ["design"] : []), ...(l.missing ? ["missing"] : [])].join(",");
  const shownOf = (l: ReturnType<typeof planLayers>) => [l.her.on ? "her" : "", l.design?.on ? "design" : ""].filter(Boolean);
  // a project opened at its subdivision S1, then every step after every step (the stage follows the step as in App.tsx)
  const ids = STEPS.map((s) => s.id);
  for (const from of ids) {
    for (const to of ids) {
      let w = stageReducer(initialWorkspace, { type: "opened", current: "S1" });
      w = stageReducer(w, { type: "step", building: stepN(from) <= 1, changing: true });
      const before = planLayers(w.stage === "design", true);
      w = stageReducer(w, { type: "step", building: stepN(to) <= 1, changing: true });
      const after = planLayers(w.stage === "design", true);
      assert.equal(mounted(after), mounted(before), `${from} to ${to}: the same canvases mounted`);
      assert.equal(mounted(after), "her,design");
      assert.deepEqual(shownOf(after), [stepN(to) <= 1 ? "her" : "design"], `${to}: exactly its canvas shown`);
      // one box for both canvases: the plan's box does not change with the step, so the camera is kept as it is
      assert.equal(keepPlace(T, wide, { ...wide }), T, `${from} to ${to}: the camera unchanged`);
    }
  }
  // before the first subdivision only her canvas; the design canvas mounts (hidden) when one is chosen in Floor
  assert.equal(mounted(planLayers(false, false)), "her");
  assert.deepEqual(planLayers(false, true), { her: { on: true }, design: { on: false }, missing: false, outlines: false });
  assert.deepEqual(planLayers(true, false), { her: { on: false }, design: null, missing: true, outlines: false });
});

test("H294: the page stacks both canvases in one box and never swaps one for the other", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.ok(!/\?\s*\(\s*<BuildingCanvas/.test(app) && !/!design \? \(/.test(app), "no ternary between the two canvases");
  const box = app.slice(app.indexOf('<div ref={stackRef} className="sn-stack"'));
  assert.ok(app.includes('<div ref={stackRef} className="sn-stack"'), "one box for the plan");
  assert.ok(box.indexOf("<BuildingCanvas hidden={!plans.her.on}") > 0 && box.indexOf("<DesignCanvas") > box.indexOf("<BuildingCanvas"), "her canvas, then the design canvas, in that box");
  assert.match(box, /hidden=\{!plans\.design\.on\}/);
  for (const f of ["BuildingCanvas.tsx", "DesignCanvas.tsx"]) {
    const src = readFileSync(new URL(`../src/ui/${f}`, import.meta.url), "utf8");
    assert.match(src, /= memo\(\w+Drawn, \(a, b\) => !!a\.hidden && !!b\.hidden\)/, `${f}: not drawn again while it stays hidden`);
    assert.match(src, /sn-planlayer\$\{hidden \? " sn-off" : ""\}/, `${f}: hidden by a class, still laid out`);
  }
  const dc = readFileSync(new URL("../src/ui/DesignCanvas.tsx", import.meta.url), "utf8");
  assert.match(dc, /if \(now\.hidden\) return;/, "the hidden design canvas is deaf to keys");
  assert.match(dc, /enabled: !wallsView && !hidden/, "and asks no performance overlay");
  const css = readFileSync(new URL("../src/styles/round2.css", import.meta.url), "utf8");
  assert.match(css, /\.sn-stack > \.sn-planlayer \{ grid-area: 1 \/ 1;/, "stacked in one grid cell");
  // the two class names are the stack's own: no other stylesheet gives them a look (H294 met `.sn-plan` of table.css)
  const { readdirSync } = await import("node:fs");
  for (const f of readdirSync(new URL("../src/styles/", import.meta.url)).filter((x) => x.endsWith(".css") && x !== "round2.css")) {
    const other = readFileSync(new URL(`../src/styles/${f}`, import.meta.url), "utf8");
    assert.ok(!/\.sn-(stack|planlayer)\b/.test(other), `${f} styles .sn-stack or .sn-planlayer`);
  }
  assert.match(css, /\.sn-stack > \.sn-planlayer\.sn-off \{ visibility: hidden; pointer-events: none; \}/, "hidden by visibility, so it keeps its size");
});

// H294, the coordinator's finding E: the Building step's tool list lies over the plan's left part, and Fit the view
// ignored it. A fit asked for (the first one of a building, Fit the view) now centres the building in the free area
// beside the list (ui/fit.ts `fitBeside`, ui/useBuilding.ts `fitted`); a step change still never fits (R25).
test("H294 finding E: a fit leaves the tool list's part of the plan free: the building centred and as large in the free area", async () => {
  const { fitBeside } = await import("../src/ui/fit");
  const t = { metresAcross: 54, centerX: 0, centerY: -3.6 };
  const box = { left: 0, top: 0, width: 1600, height: 1000 };
  const f = fitBeside(t, 1600, 280);
  // the model's left and right edges of the old fit (x = -27 and 27) now span the free area 280 to 1600 px
  const [l] = pageOf(f, box, [-27, 0]);
  const [r] = pageOf(f, box, [27, 0]);
  assert.ok(Math.abs(l - 280) < 1e-9 && Math.abs(r - 1600) < 1e-9, `${l} .. ${r}`);
  assert.equal(pageOf(f, box, [0, -3.6])[1], pageOf(t, box, [0, -3.6])[1], "the height is centred as before");
  assert.equal(fitBeside(t, 1600, 0), t, "no list: the fit as it was");
  assert.equal(fitBeside(t, 600, 500), t, "a free area too narrow: the fit as it was");
  const { readFileSync } = await import("node:fs");
  const ub = readFileSync(new URL("../src/ui/useBuilding.ts", import.meta.url), "utf8");
  // D3 round 3: each fit goes through fitOf (the shown canvas's free area, studio/canvasNav.ts fitInto), which falls back
  // to `fitted` (this fit beside a panel) where no canvas is shown
  assert.equal((ub.match(/setTransform\(fitOf\(/g) ?? []).length, 4, "the first fit of a building, of the seed, Fit the view and the options browsed");
  assert.match(ub, /return fitted\(fitTransform\(shapes, floors\)\);/);
  // browsing the options fits every floor as before (Floor, no list); H300: when they go because the building was
  // changed, the camera stays (before, a fit of one floor in the middle of the drag that changed it)
  // IN97 (H333): the floors the page's floor selector shows (one floor over the map, or the stack), else every floor
  assert.match(ub, /if \(!browsingOn\) return;\s*const cur = buildingRef\.current;\s*if \(!touchedRef\.current\) setTransform\(fitOf\(cur\.shapes, fitFloors\.current \?\? cur\.program\.floors\)\);/, "browsing the options fits the floors shown; their end fits nothing");
  // IN88 (H320): the tool list no longer floats on the plan (its rows are the brief's Building tab, in the docked
  // panel beside the plan), so the page hands no free area to the fit: `fitBeside` stays for a host that has one
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.ok(!/toolListArea|\.bt-list|fitArea:/.test(app), "nothing floats over the plan's left part: the fit uses the whole plan");
});

test("H294 finding D: in 3D the plan's drawing tools and meta line are not drawn over the city", async () => {
  const { readFileSync } = await import("node:fs");
  const bc = readFileSync(new URL("../src/ui/BuildingCanvas.tsx", import.meta.url), "utf8");
  assert.match(bc, /const planOff = !!outer && v3\.want === "3d";/);
  assert.match(bc, /\{!planOff && \(\n\s*<div className="sd-toolbar"/);
  assert.match(bc, /\{!planOff && <div className="sd-meta">/);
});

// 2026-12-16: Options is a panel on the right and no click on the plan folds it. A click on the plan lets a picked
// floor plan go (the plan shows the design in use again, the next click selects in it); a drag that pans is not a
// click, and the controls over the plan (the floor selector, the zoom) keep the pick.
test("a click on the plan lets a picked floor plan go; a drag and the plan's controls keep it; no click folds the Options", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.ok(app.includes('<div ref={stackRef} className="sn-stack" onDoubleClick={outline.onDoubleClick} onPointerDownCapture={(e) => (downAt.current = { x: e.clientX, y: e.clientY })} onClickCapture={planClick}>'), "the plan's box takes the click, before the canvas does");
  const fn = app.slice(app.indexOf("const planClick"), app.indexOf("const planClick") + 600);
  assert.match(fn, /if \(!optPicked \|\| optPicked\.kind === "design" \|\| !d \|\| Math\.hypot\(e\.clientX - d\.x, e\.clientY - d\.y\) > 4\) return;/, "only a picked floor plan, and a drag is not a click");
  assert.match(fn, /closest\?\.\("button, input, \[data-ui\]"\)\) return;/, "the controls over the plan keep the pick");
  assert.match(fn, /setOptNote\(`The pick of \$\{optPicked\.label\} was let go\.`\);\s*letGoOption\(\);/);
  assert.ok(!/panelsAfter\(x, "options", false\)/.test(app), "the page never folds the Options by a click on the plan");
});
