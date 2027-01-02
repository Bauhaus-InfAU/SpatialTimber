// The Design Brief redesigned (IN118, IN120, IN121; the architect's picks IN124 1A, 2-1, 3a; H355): the one address search of
// the page stands in the Building tab; the three layers are stacked sections, all with their parameters at once; the
// layer edited on the plan is marked by an accent bar and its title in the accent colour, never by an error's colours;
// the other tabs speak of what they hold ("Add a goal"), never of "a line"; an entry is switched by a small switch; no
// band over a file that follows the standard. The components render in react-dom/server as in tests/buildingSelect.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { BuildingTab } from "../src/ui/BuildingTab";
import { BriefFile } from "../src/ui/BriefPanel";
import type { BriefCtl } from "../src/ui/useBrief";
import type { DesignFile, FileId, Item, StandardFile } from "../src/brief/model";
import { LAYERS } from "../src/site/chain";
import type { Layer } from "../src/site/chain";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (rel: string) => readFileSync(path.join(SRC, rel), "utf8");

function run(calls: ((s: Building) => void)[] = []): Building {
  let last: Building | null = null;
  let i = 0;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: () => undefined });
    const [, tick] = useState(0);
    last = s;
    if (i < calls.length) {
      calls[i++](s);
      tick((t) => t + 1);
    }
    return null;
  }
  renderToString(createElement(Probe));
  return last as unknown as Building;
}

const tab = (s: Building, layer: Layer | null) =>
  renderToString(createElement(BuildingTab, { s, onFind: () => undefined, layer, onLayer: () => undefined, facts: { hasSubdivision: true, nextVersion: "B2" } }));

/** The html of one layer's section. */
function section(html: string, l: Layer): string {
  const a = html.indexOf(`data-layer="${l}"`);
  assert.ok(a > 0, `the ${l} section is rendered`);
  return html.slice(a, html.indexOf("</section>", a));
}

// ── the Building tab ──

test("one address search in the page: in the Building tab, none on the 3D canvas (IN100, IN118)", () => {
  const html = tab(run(), null);
  assert.equal((html.match(/type="search"/g) ?? []).length, 1, "the tab holds the search");
  assert.ok(html.indexOf('type="search"') < html.indexOf('data-layer="outline"'), "the search stands above the layers");
  // every file of the page: one search field only, in site/AddressSearch.tsx
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx$/.test(f)) files.push(p); } };
  walk(SRC);
  const holders = files.filter((f) => /type="search"/.test(readFileSync(f, "utf8"))).map((f) => path.relative(SRC, f).replace(/\\/g, "/"));
  // H364: the search of "+ Add criterion" (ui/CriteriaMix.tsx) looks for measures, not addresses
  assert.deepEqual(holders.filter((h) => h !== "ui/CriteriaMix.tsx"), ["site/AddressSearch.tsx"]);
  assert.match(read("ui/CriteriaMix.tsx"), /type="search" placeholder=\{t\.searchMeasures\}/);
  const scene = read("site/SiteScene.tsx");
  assert.ok(!/<AddressSearch|<input/.test(scene), "the 3D scene draws no search box of its own");
  assert.match(scene, /takeAddress\(props\.site\.city\.id\)/, "the scene takes the address chosen in the tab, of its own city (site/searchBus.ts)");
});

test("the three layers as ui's layer sections, folded with what is placed; the one edited on the plan open with its parameters (proposal C)", () => {
  const s = run();
  const idle = tab(s, null);
  assert.deepEqual([...idle.matchAll(/<div data-layer="(\w+)"/g)].map((m) => m[1]), [...LAYERS]);
  assert.equal((idle.match(/<section class="st-ly-sec"/g) ?? []).length, 3, "ui's LayerSection, no local copy");
  assert.ok(!/class="ly-(sec|stepper|pr|pl|mark|div|done|link)\b/.test(idle), "none of the studio's own row classes");
  assert.ok(!idle.includes("st-ly-stepper"), "folded: no parameter is shown");
  assert.match(section(idle, "outline"), /<span class="st-ly-tag">[\d.]+[⁵]? × [\d.]+[⁵]? m<\/span>/, "the outline's size as its summary");
  assert.match(section(idle, "cores"), /<span class="st-ly-tag">\d+ · [^<]+ · [\d.]+ × [\d.]+<\/span>/);
  const want: Record<Layer, string[]> = { outline: ["Size", "Offset to the grid"], cores: ["Count", "Placement", "Type", "Width", "Depth"], supports: ["Max. span", "Points"] };
  for (const l of LAYERS) {
    const h = section(tab(s, l), l);
    for (const label of want[l]) assert.ok(new RegExp(`<span class="st-ly-label"[^>]*>${label.replace(".", "\\.")}</span>`).test(h), `${l}: ${label}`);
  }
  // IN134 (H367): one placement of the supports, by spacing; the independent/mirrored row is gone
  assert.ok(!/independent|mirrored/.test(section(tab(s, "supports"), "supports")), "supports: no mode");
  const steppers = LAYERS.map((l) => (section(tab(s, l), l).match(/class="st-ly-stepper"/g) ?? []).length);
  assert.deepEqual(steppers, [1, 3, 1], "offset; count, width, depth; max. span");
});

test("the layer edited on the plan: one selected section, 'editing on the plan' (IN93, IN120, 2-1; ui APP_RULES 20)", () => {
  const s = run();
  assert.equal((tab(s, null).match(/data-selected=""/g) ?? []).length, 0, "none selected");
  for (const l of LAYERS) {
    const html = tab(s, l);
    assert.equal((html.match(/data-selected=""/g) ?? []).length, 1, `only ${l} carries the selected mark`);
    assert.match(section(html, l), /data-selected=""/);
    assert.equal((html.match(/editing on the plan/g) ?? []).length, 1);
    assert.match(section(html, l), /aria-pressed="true"/);
    for (const o of LAYERS.filter((x) => x !== l)) assert.match(section(html, o), /aria-pressed="false"/);
  }
});

test("the selected mark is ui's: the studio's sheets hold no rule for a selected row, a clay border or a wash in the panels", () => {
  const css = readdirSync(path.join(SRC, "styles")).filter((f) => f.endsWith(".css")).map((f) => read(`styles/${f}`)).join("\n");
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  assert.ok(!rules.some((r) => /\.ly-(sec|row|mark|ht|tag)\b/.test(r.sel)), "the old layer rows' rules are gone");
  assert.ok(!rules.some((r) => /\.st-(ly-sec|row|perf)\b[^,{]*\[data-selected\]/.test(r.sel)), "ui marks the selected row; no local rule on it");
  assert.ok(!rules.some((r) => /^\.ms\.on\b/.test(r.sel)), "the kept measure has no wash of its own");
  const panels = read("styles/panels.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(panels), "the panels' sheet holds no colour of its own");
});

// ── the other tabs ──

const item = (id: string, text: string, ticked = true, origin: Item["origin"] = "master"): Item => ({ kind: "item", id, ticked, text, segments: [], line: 1, origin });
const goals: DesignFile = {
  title: "Goals",
  intro: ["A goal is a direction."],
  counts: { ticked: 1, total: 2 },
  blocks: [
    { kind: "heading", level: 2, text: "A good layout" },
    item("dark", "**Little dark area.** Little floor area far from a window."),
    item("hall", "**Little hall area.** At most **15 %** of the apartment is hall.", false, "own"),
  ],
};
const std = (file: FileId, state: StandardFile["state"]): StandardFile => ({ file, state, standard_date: "2026-12-01", base_date: "2026-12-01", current: state === "follows", standard_changed_since: false, differs: state === "changed" ? [{ file, id: "hall", change: "added", before: null, after: "x", words: "hall added" }] : [] });
const ctl = (file: FileId, state: StandardFile["state"]): BriefCtl => ({
  view: { files: { criteria: { ...goals, title: "Criteria" }, goals, strategies: { ...goals, title: "Strategies" }, measures: { ...goals, title: "Measures" } }, standard: { files: { [file]: std(file, state) }, notices: [], measuring: false }, checks: { lines: {}, state: { stamp: "", words: "", unchecked: [{ id: "hall", title: "Little hall area." }] } } },
  error: null, tab: file, setTab: () => undefined, edit: async () => true, reset: async () => undefined, takeOver: async () => undefined, running: false, reload: () => undefined, folder: "x",
} as unknown as BriefCtl);

/** "line" or "lines" as a word (not a class name such as sn-standard-lines). */
const LINE = /(?<![-\w])lines?(?![-\w])/i;

/** What a user reads: the text between the tags and the words of titles, labels and placeholders. */
const visible = (html: string) => [...html.matchAll(/(?:title|aria-label|placeholder)="([^"]*)"/g)].map((m) => m[1]).join(" | ") + " | " + html.replace(/<[^>]+>/g, " ");

test("the actions name what they add, never 'a line' (IN121)", () => {
  for (const [file, one] of [["goals", "goal"], ["strategies", "strategy"], ["measures", "measure"], ["criteria", "criterion"]] as const) {
    const html = renderToString(createElement(BriefFile, { b: ctl(file, "follows"), file, touched: new Set<string>() }));
    assert.match(html, new RegExp(`Add a ${one}<`), `${file}: Add a ${one}`);
    assert.ok(!LINE.test(visible(html)), `${file}: no "line" a user reads`);
  }
  // the words the components hold but do not render here (confirmations, the editor, errors, the chat's list of changes)
  const strings = (src: string) => {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    const lits = [...code.matchAll(/"([^"\n]*)"|`([^`]*)`/g)].map((m) => (m[1] ?? m[2] ?? "").replace(/\$\{[^}]*\}/g, " "));
    const jsx = [...code.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)].map((m) => m[1]);
    return [...lits, ...jsx];
  };
  for (const f of ["ui/BriefPanel.tsx", "ui/DesignBrief.tsx", "ui/CheckBadge.tsx"]) {
    const bad = strings(read(f)).filter((t) => LINE.test(t));
    assert.deepEqual(bad, [], `${f}: no user-facing "line"`);
  }
  assert.ok(!/brief \{list\.length === 1 \? "line" : "lines"\}/.test(read("ui/Chat.tsx")), "the chat's list of brief changes");
  assert.match(read("ui/Chat.tsx"), /t\.changesHead\(list\.length\)/);
  assert.match(read("texts/chat.ts"), /"change" : "changes"\} to the brief/);
});

test("no band over a file that follows the standard; one plain sentence with 'Use the standard' where it differs (IN121)", () => {
  const follows = renderToString(createElement(BriefFile, { b: ctl("goals", "follows"), file: "goals", touched: new Set<string>() }));
  assert.ok(!/sn-standard|bp-copy|Follows the standard|A line may name|back to the standard/i.test(follows), "nothing needs saying");
  const differs = renderToString(createElement(BriefFile, { b: ctl("goals", "changed"), file: "goals", touched: new Set<string>() }));
  assert.match(differs, /This project&#x27;s goals differ from the standard \(1 change\)\./);
  assert.match(differs, /<button type="button" class="st-btn st-btn--secondary st-btn--sm"><svg[^>]*>.*?<\/svg>\s*(?:<!-- -->)?Use the standard<\/button>/, "an action with ui's look and a leading icon");
  assert.ok(!/text-transform|bp-copy-label/.test(differs));
  assert.ok(!/A line may name|bp-copy-label/.test(read("ui/DesignBrief.tsx") + read("ui/BriefPanel.tsx")), "the grey band is gone");
});

test("an entry is a fold row with ui's switch in its head; the off ones muted (IN124 3a; proposal C)", () => {
  const html = renderToString(createElement(BriefFile, { b: ctl("goals", "follows"), file: "goals", touched: new Set<string>() }));
  assert.equal((html.match(/role="switch"/g) ?? []).length, 2);
  assert.equal((html.match(/<span class="st-row-ctl"><label class="st-toggle bp-switch"/g) ?? []).length, 2, "the switch stands in the row's head, outside its fold button");
  assert.ok(!html.includes('class="box"'), "no checkbox square");
  assert.match(html, /aria-label="Little dark area\.: on"/);
  assert.match(html, /<div class="bp-entry" data-entry="dark"/, "the one switched on");
  assert.match(html, /<div class="bp-entry off" data-entry="hall"/, "the one switched off is muted");
  assert.match(html, /<span class="st-row-sum">15 %<\/span>/, "a folded entry says its numbers");
  assert.match(read("styles/panels.css"), /\.bp-entry\.off \.st-row-title \{ color: var\(--st-gray\); \}/);
});
