// The scroll wheel in the side panels (review round 2, R15, H284). Every scrolling box of the page is `.st-scroll`
// (/common/components.css): `overflow-y: auto` with `overscroll-behavior: contain`, so a panel's wheel never scrolls the
// page behind it. A box with `overflow: auto` is a scroll container even when its content fits; Chrome then takes the
// wheel there and `contain` stops it from going on to the panel around it. The criteria in the left bar (step 1, 06)
// are such a box (the brief's sheet, `.bp-sheet`, and the room types' table, `.bp-table`, inside the bar's
// `.sd-scroll`), as is the design performance (`.pf-body`) inside the right list (`.sn-list-body`): the wheel over them
// did nothing. The rule: a scrolling box inside another lets the wheel go on to it (`overscroll-behavior: auto`); only
// the outermost box of a panel contains it. Read from the style sheets as the page loads them (src/main.tsx), the
// winner by specificity and order, as the browser picks it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Para } from "../src/ui/BriefPanel";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const COMMON = resolve(root, "../server/src/stc_studio/static/common");
const UI = resolve(root, "../../../ui/src");   // the shared look (@spatialtimber/ui, request Q4), as vite.config.ts aliases it

/** The style sheets in the order src/main.tsx imports them. */
function sheets(): { file: string; text: string }[] {
  const main = readFileSync(resolve(root, "src/main.tsx"), "utf8");
  const out: { file: string; text: string }[] = [];
  for (const m of main.matchAll(/^import\s+"([^"]+\.css)";/gm)) {
    const spec = m[1];
    const file = spec.startsWith("@stc-common/") ? resolve(COMMON, spec.slice("@stc-common/".length))
      : spec.startsWith("@spatialtimber/ui/src/") ? resolve(UI, spec.slice("@spatialtimber/ui/src/".length))
      : resolve(root, "src", spec);
    out.push({ file, text: readFileSync(file, "utf8") });
  }
  return out;
}

type Decl = { selector: string; value: string; spec: number; order: number };

/** Every `overscroll-behavior` (or its -y) declaration with its selector, outside @media. */
function overscrollDecls(): Decl[] {
  const out: Decl[] = [];
  let order = 0;
  for (const s of sheets()) {
    const text = s.text.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of text.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const body = m[2];
      const d = /overscroll-behavior(?:-y)?\s*:\s*([a-z]+)/.exec(body);
      if (!d) continue;
      for (const sel of m[1].split(",").map((x) => x.trim()).filter(Boolean)) {
        const spec = (sel.match(/[.:[]/g) ?? []).length * 10 + (sel.match(/(^|[\s>+~])[a-z]/g) ?? []).length;
        out.push({ selector: sel, value: d[1], spec, order: order++ });
      }
    }
  }
  return out;
}

/** The value the browser gives an element with `classes` whose ancestors carry `outer` (each a set of classes). */
function overscrollOf(classes: string[], outer: string[][]): string {
  const has = (set: string[], compound: string) => compound.split(".").filter(Boolean).every((c) => set.includes(c));
  const matches = (sel: string) => {
    const parts = sel.split(/\s+/);
    if (!has(classes, parts[parts.length - 1])) return false;
    let i = outer.length - 1;
    for (let k = parts.length - 2; k >= 0; k--) {
      while (i >= 0 && !has(outer[i], parts[k])) i--;
      if (i < 0) return false;
      i--;
    }
    return true;
  };
  const won = overscrollDecls().filter((d) => /^[.\w\s-]+$/.test(d.selector) && matches(d.selector)).sort((a, b) => a.spec - b.spec || a.order - b.order);
  return won.length ? won[won.length - 1].value : "auto";
}

test("a panel's own scrolling box keeps the wheel from the page behind it", () => {
  assert.equal(overscrollOf(["sd-scroll", "st-scroll"], [["sd-col", "sd-left"]]), "contain");
  assert.equal(overscrollOf(["sn-list-body", "st-scroll"], [["sn-list"]]), "contain");
});

test("R15: a scrolling box inside a panel's scrolling box lets the wheel go on (the criteria in the left bar, the measures in the list)", () => {
  // the brief's sheet and the room types' table in the left bar's 06 criteria
  assert.equal(overscrollOf(["bp-sheet", "st-scroll"], [["sd-left"], ["sd-scroll", "st-scroll"], ["sd-step-body", "sn-rail-criteria"]]), "auto");
  assert.equal(overscrollOf(["bp-table", "st-scroll"], [["sd-left"], ["sd-scroll", "st-scroll"], ["bp-sheet", "st-scroll"], ["bp-tablebox"]]), "auto");
  // the design performance inside the right list
  assert.equal(overscrollOf(["pf-body", "st-scroll"], [["sn-list"], ["sn-list-body", "st-scroll"], ["pf-tab"]]), "auto");
});

test("the room types' table is a scrolling box of its own (the case the rule is for)", () => {
  const html = renderToStaticMarkup(createElement("ul", null, createElement(Para, { text: "| Type | Allowed |\n|---|---|\n| Living room | yes |" })));
  assert.match(html, /class="bp-table st-scroll"/);
});
