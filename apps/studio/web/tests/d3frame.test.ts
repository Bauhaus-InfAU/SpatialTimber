// D3 round 1 (the architect's go 2026-12-13; boards "Frame and header", "Step card and Run", "Canvas"): the header's studio part
// is one project button (Settings gone, the theme on the sun button); while a run goes its status is in the step bar
// only (no pill over the plan, no run chip in the chat bar); every checkbox of the page is the package's switch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Header } from "../src/ui/Header";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");

test("the header: one project button with the project's name (its menu opens on a click); no Settings, no New or Open beside it", () => {
  const html = renderToStaticMarkup(createElement(Header, { name: "test 26-12-12", folder: "D:\\x\\test 26-12-12", onNew: () => {}, onOpen: () => {}, theme: "dark" }));
  assert.match(html, /<button type="button" class="st-topbtn sn-projbtn" aria-haspopup="menu" aria-expanded="false"[^>]*>[\s\S]*?<b class="sn-project-name">test 26-12-12<\/b>/);
  assert.doesNotMatch(html, /Settings|sn-settings|>New<|>Open</);
  assert.match(html, /aria-label="Light or dark"/, "the theme stays on the shared header's sun button");
  const none = renderToStaticMarkup(createElement(Header, { name: null, folder: null, onNew: () => {}, onOpen: () => {} }));
  assert.match(none, /<b class="sn-project-name">no project open<\/b>/);
  const hdr = readFileSync(path.join(src, "ui", "Header.tsx"), "utf8");
  assert.match(hdr, />\s*\{t\.newProject\}\s*</);      // the words are in the frame's text table (texts/frame.ts)
  assert.match(hdr, />\s*\{t\.openProjectItem\}\s*</);
  assert.match(hdr, /\{t\.projectFolderOf\}[\s\S]*?<code className="sd-project-folder"[^>]*>\{folder\}<\/code>/);
});

test("while a run goes its status is in the step bar only: no stage pill over the plan, no run chip in the chat bar", () => {
  const app = readFileSync(path.join(src, "ui", "App.tsx"), "utf8");
  assert.doesNotMatch(app, /sn-rs-pill/);
  assert.doesNotMatch(app, /<div className="sn-run"/);
  assert.match(app, /<TaskPill\s+run=\{null\}/);
  assert.match(app, /\{inDesign && !stageNow && <div className="sn-indesign" aria-hidden="true" \/>\}/, "the hatch of a design being made stays, without words");
  assert.match(app, /ms: runMs \}/, "the run's time goes to the Run block");
});

test("every checkbox of the page is the package's switch (st-toggle: the input, then its track)", () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".tsx")) files.push(p);
    }
  };
  walk(src);
  let n = 0;
  for (const f of files) {
    const s = readFileSync(f, "utf8");
    for (let at = s.indexOf('<input type="checkbox"'); at >= 0; at = s.indexOf('<input type="checkbox"', at + 1)) {
      n++;
      const end = s.indexOf("/>", at) + 2;
      const before = s.slice(Math.max(0, at - 400), at);
      const label = before.slice(before.lastIndexOf("<label"));
      assert.match(label, /^<label[^>]*?className=\{?[`"][^`"]*st-toggle/, `${path.relative(src, f)}: a checkbox outside a switch`);
      assert.match(s.slice(end, end + 80), /^\s*<span className="track" \/>/, `${path.relative(src, f)}: the switch's track follows its input`);
    }
  }
  // D3 round 2: the Mix tab's switch (Different mix per floor) is now the package's MixEditor's own st-toggle (ui/src/mixEditor.tsx)
  // 2026-12-15: nine since the old inputs rail went with its own switch; ten with Floor's "Same plan on every floor";
  // eleven with the compliance card's "Show on the plan" (ui/ComplianceCard.tsx)
  assert.equal(n, 12, "the page's twelve checkboxes (the report's sheets the last)");
});
