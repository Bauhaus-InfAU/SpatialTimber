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
import { BriefSheet } from "../src/ui/BriefPanel";
import { CriteriaRows } from "../src/ui/CriteriaRows";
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
  renderToString(createElement(BuildingTab, { s, shown: null, buildings: [], changed: null, onFind: () => undefined, layer, onLayer: () => undefined, facts: { hasSubdivision: true, nextVersion: "B2" } }));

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
  assert.match(read("ui/CriteriaMix.tsx"), /type="search" placeholder="Search measures"/);
  const scene = read("site/SiteScene.tsx");
  assert.ok(!/<AddressSearch|<input/.test(scene), "the 3D scene draws no search box of its own");
  assert.match(scene, /takeAddress\(\)/, "the scene takes the address chosen in the tab (site/searchBus.ts)");
});

test("all three layers at once, each with its parameters (IN120, 1A)", () => {
  const html = tab(run(), null);
  assert.deepEqual([...html.matchAll(/<section class="ly-sec[^"]*" data-layer="(\w+)"/g)].map((m) => m[1]), [...LAYERS]);
  const want: Record<Layer, string[]> = { outline: ["Size", "Offset to the grid"], cores: ["Count", "Placement", "Width", "Depth"], supports: ["Max. span", "Points"] };
  for (const l of LAYERS) {
    const h = section(html, l);
    for (const label of want[l]) assert.ok(h.includes(`<span class="ly-pl">${label}</span>`), `${l}: ${label}`);
  }
  // IN134 (H367): one placement of the supports, by spacing; the independent/mirrored row is gone
  assert.ok(!section(html, "supports").includes(`<span class="ly-pl">Placement</span>`), "supports: no Placement row");
  assert.ok(!/independent|mirrored/.test(section(html, "supports")), "supports: no mode");
  assert.equal((html.match(/class="ly-stepper"/g) ?? []).length, 5, "offset, count, width, depth, max. span");
  assert.ok(!/aria-expanded="false"[^>]*class="ly-h/.test(html), "no section is folded");
});

test("the layer edited on the plan: one active section, its class per layer, 'editing on the plan' (IN93, IN120, 2-1)", () => {
  const s = run();
  assert.equal((tab(s, null).match(/ly-sec sel/g) ?? []).length, 0, "none active");
  for (const l of LAYERS) {
    const html = tab(s, l);
    assert.deepEqual([...html.matchAll(/<section class="ly-sec sel" data-layer="(\w+)"/g)].map((m) => m[1]), [l], `only ${l} active`);
    assert.equal((html.match(/editing on the plan/g) ?? []).length, 1);
    assert.match(section(html, l), /aria-pressed="true"/);
    for (const o of LAYERS.filter((x) => x !== l)) assert.match(section(html, o), /aria-pressed="false"/);
  }
});

test("the active section carries no error colours: an accent bar and the title in the accent, no fill, no border colour, no red", () => {
  const css = readdirSync(path.join(SRC, "styles")).filter((f) => f.endsWith(".css")).map((f) => read(`styles/${f}`)).join("\n");
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const active = rules.filter((r) => /\.ly-sec\.sel\b/.test(r.sel));
  assert.ok(active.length >= 2, "the active section has its rules");
  for (const r of active) {
    assert.ok(!/(^|;)\s*background/.test(r.body), `no fill: ${r.sel}`);
    assert.ok(!/border(-color|-left)?\s*:/.test(r.body), `no border colour: ${r.sel}`);
    assert.ok(!/#(C0392B|D9534F|F08A7A|D6A03C)|--ly-tint|--ly-orange|rgba\(\s*224,\s*137,\s*107/i.test(r.body), `no error or warning tokens: ${r.sel}`);
  }
  assert.ok(active.some((r) => /box-shadow:\s*inset 3px 0 0 var\(--st-clay\)/.test(r.body)), "the accent bar on the left edge");
  // D3 round 2 (board "Left panel: Design Brief"): the edited step keeps its title in ink; the rail, "editing on the plan"
  // and the other steps at half strength say which one is edited
  assert.ok(!active.some((r) => /\.ly-ht b/.test(r.sel) && /color:\s*var\(--st-clay-dark\)/.test(r.body)), "the title stays in ink");
  assert.ok(rules.some((r) => /\.ly-sec\.dim\b/.test(r.sel) && /opacity:\s*\.5/.test(r.body)), "the other steps at half strength");
  assert.ok(rules.some((r) => r.sel === ".ly-mark.set" && /background:\s*var\(--st-clay\)/.test(r.body)), "done: a clay mark, not green");
  const tag = rules.find((r) => r.sel === ".ly-tag");
  assert.ok(tag && /color:\s*var\(--st-gray\)/.test(tag.body), "'editing on the plan' in a neutral tone");
  assert.ok(!rules.some((r) => /\.ly-row/.test(r.sel)), "the old rows' orange border and tint are gone");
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
    const html = renderToString(createElement(BriefSheet, { b: ctl(file, "follows"), files: [file], touched: new Set<string>() }));
    assert.match(html, new RegExp(`Add a ${one}<`), `${file}: Add a ${one}`);
    assert.ok(!LINE.test(visible(html)), `${file}: no "line" a user reads`);
  }
  const crit = renderToString(createElement(CriteriaRows, { b: ctl("criteria", "follows"), touched: new Set<string>(), metBy: null }));
  assert.match(crit, /1 criterion not checked yet/);
  assert.ok(!LINE.test(visible(crit)), "the criteria's state speaks of criteria");
  // the words the components hold but do not render here (confirmations, the editor, errors, the chat's list of changes)
  const strings = (src: string) => {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    const lits = [...code.matchAll(/"([^"\n]*)"|`([^`]*)`/g)].map((m) => (m[1] ?? m[2] ?? "").replace(/\$\{[^}]*\}/g, " "));
    const jsx = [...code.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)].map((m) => m[1]);
    return [...lits, ...jsx];
  };
  for (const f of ["ui/BriefPanel.tsx", "ui/DesignBrief.tsx", "ui/CriteriaRows.tsx", "ui/CheckBadge.tsx"]) {
    const bad = strings(read(f)).filter((t) => LINE.test(t));
    assert.deepEqual(bad, [], `${f}: no user-facing "line"`);
  }
  assert.ok(!/brief \{list\.length === 1 \? "line" : "lines"\}/.test(read("ui/Chat.tsx")), "the chat's list of brief changes");
  assert.match(read("ui/Chat.tsx"), /"change" : "changes"\} to the brief/);
});

test("no band over a file that follows the standard; one plain sentence with 'Use the standard' where it differs (IN121)", () => {
  const follows = renderToString(createElement(BriefSheet, { b: ctl("goals", "follows"), files: ["goals"], touched: new Set<string>() }));
  assert.ok(!/sn-standard|bp-copy|Follows the standard|A line may name|back to the standard/i.test(follows), "nothing needs saying");
  const differs = renderToString(createElement(BriefSheet, { b: ctl("goals", "changed"), files: ["goals"], touched: new Set<string>() }));
  assert.match(differs, /This project&#x27;s goals differ from the standard \(1 change\)\./);
  assert.match(differs, />Use the standard</);
  assert.ok(!/text-transform|bp-copy-label/.test(differs));
  assert.ok(!/A line may name|bp-copy-label/.test(read("ui/DesignBrief.tsx") + read("ui/BriefPanel.tsx")), "the grey band is gone");
  const css = read("styles/brief.css");
  assert.ok(!/\.bp-sheet\s*\{[^}]*linear-gradient/.test(css), "no ruled margin (the red vertical line through the text)");
});

test("an entry is switched on and off by a small switch, the off ones muted (IN124 3a)", () => {
  const html = renderToString(createElement(BriefSheet, { b: ctl("goals", "follows"), files: ["goals"], touched: new Set<string>() }));
  assert.equal((html.match(/role="switch"/g) ?? []).length, 2);
  assert.equal((html.match(/class="st-toggle bp-tick bp-switch"/g) ?? []).length, 2);
  assert.ok(!html.includes('class="box"'), "no checkbox square");
  assert.match(html, /aria-label="Little dark area\.: on"/);
  assert.match(html, /<li class="bp-item [^"]*o-own"/);
  assert.match(html, /<li class="bp-item on /, "the one switched on");
  assert.match(html, /<li class="bp-item o-own"/, "the one switched off carries no .on (muted text)");
  // the light theme's grey track must not cover the clay of a switch that is on (found in the proof, H355)
  const css = read("styles/briefui.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (/data-theme/.test(m[1]) && /\.track\s*$/.test(m[1].trim()) && /background/.test(m[2])) assert.match(m[1], /:not\(:checked\)/, `a theme rule on the track leaves the on state alone: ${m[1].trim()}`);
  }
});
