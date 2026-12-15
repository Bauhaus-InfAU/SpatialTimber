// The brief holds the building (IN88, H320; src/studio/briefButton.ts, src/ui/StepBar.tsx, src/ui/BuildingTab.tsx,
// src/ui/SidePanel.tsx): the Brief button opens the brief or lets it pulse; its indicator is ready only with every
// Building section set and the programme valid; the Building tab changes nothing on the canvas (IN93, H328); Floor says what it still needs and
// links to it, its run button stays off with that reason; a click in the ribbon outside a run button starts nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement, Fragment, isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prepare } from "../src/building/model";
import type { BuildingInputs } from "../src/building/model";
import { briefClick, briefState, briefWords, changedVersion, joinAnd, needsOf, needsTitle, openingTab, programmeOk } from "../src/studio/briefButton";
import type { BuildingVersion } from "../src/studio/contract";
import { canvasStep, chainStates, groupRun } from "../src/studio/ribbon";
import { toolItems } from "../src/site/tools";
import type { ToolItem } from "../src/site/tools";
import { seedBuilding } from "../src/ui/useBuilding";
import { BriefMark, StepBar } from "../src/ui/StepBar";
import type { StepBarProps } from "../src/ui/StepBar";
import { SidePanel } from "../src/ui/SidePanel";
import { setWords } from "../src/ui/BuildingTab";

const item = (id: ToolItem["id"], done: boolean): ToolItem => ({ id, name: id, done, value: "" });
const ALL = (["building", "outline", "grid", "cores", "supports"] as const).map((id) => item(id, true));
const without = (...ids: ToolItem["id"][]) => ALL.map((i) => (ids.includes(i.id) ? { ...i, done: false } : i));

test("the Brief button: a folded brief opens on its Building tab; an open one switches to Building and pulses", () => {
  assert.deepEqual(briefClick(false), { expand: true, pulse: false, tab: "building" });
  assert.deepEqual(briefClick(true), { expand: false, pulse: true, tab: "building" });
});

test("the indicator is ready only with every Building section set and the programme valid; else it counts what is missing", () => {
  const ok = briefState(ALL, true);
  assert.deepEqual(ok, { ready: true, missing: [], programme: true, count: 0, set: 5, total: 5 });
  const two = briefState(without("cores", "supports"), true);
  assert.equal(two.ready, false);
  assert.equal(two.count, 2);
  assert.deepEqual([two.set, two.total], [3, 5]);
  const prog = briefState(ALL, false);
  assert.equal(prog.ready, false, "five of five set is not ready while the programme is not valid");
  assert.equal(prog.count, 1);
  assert.equal(briefState(without("building"), false).count, 2);
  assert.deepEqual(briefWords(ok, null).line, "ready");
  assert.equal(briefWords(two, null).line, "2 missing");
  assert.match(briefWords(two, { version: "B2", from: "B1" }).title, /the cores and the supports are missing\. Building B2 is changed from B1/);
});

test("the programme is valid when the mix sums to 100 % and gives apartments on the outline", () => {
  const b = seedBuilding();
  const p = prepare(b);
  assert.equal(programmeOk(b, p), Math.abs(b.types.reduce((s, t) => s + t.share, 0) - 100) <= 0.05 && !(p.contours.length > 0 && p.combos.length === 0));
  const off: BuildingInputs = { ...b, types: b.types.map((t, i) => (i === 0 ? { ...t, share: t.share + 10 } : t)) };
  assert.equal(programmeOk(off, prepare(off)), false, "the mix sums to 110 %");
  assert.equal(programmeOk(b, { contours: [{ points: [] }] as never, combos: [] }), false, "the mix gives no apartments for this outline");
  assert.equal(programmeOk(b, { contours: [], combos: [] }), true, "without an outline only the sum counts");
});

test("the five sections are the tool list's items: a fresh building has none of the site, the grid, the cores, the supports", () => {
  const b = seedBuilding();
  const st = briefState(toolItems(b, prepare(b)), programmeOk(b, prepare(b)));
  assert.equal(st.total, 5);
  assert.ok(st.missing.includes("building") && st.missing.includes("supports"));
  assert.equal(st.ready, false);
});

test("the Building tab's own count line names its sections", () => {
  assert.equal(setWords(without("building", "supports")), "3 of 5 set: site next");
  assert.equal(setWords(ALL), "5 of 5 set: ready for Floor");
});

test("what a run still needs, in words, and the tab that holds it", () => {
  assert.equal(joinAnd(["a"]), "a");
  assert.equal(joinAnd(["a", "b", "c"]), "a, b and c");
  const n = needsOf(briefState(without("outline", "cores", "supports"), true))!;
  assert.deepEqual(n, { words: "needs the outline, the cores and the supports", tab: "building", label: "Building" });
  assert.equal(needsTitle(n), "needs the outline, the cores and the supports: Brief, Building");
  // IN144 (2026-12-10): nothing runs without supports
  assert.deepEqual(needsOf(briefState(without("supports"), true)), { words: "needs the supports", tab: "building", label: "Building" });
  // the site and the grid make the brief ready but never hold a run back (a hand-drawn building runs)
  assert.equal(needsOf(briefState(without("building", "grid"), true)), null);
  assert.equal(briefState(without("building"), true).ready, false);
  assert.deepEqual(needsOf(briefState(ALL, false)), { words: "needs a valid programme", tab: "mix", label: "Programme" });
  assert.equal(needsOf(briefState(ALL, true)), null);
});

test("Floor's line takes over the Building block: what it needs (its run blocked with that reason), else out of date with the changed version", () => {
  const st = (made: number, floor: { needs?: string | null; changed?: string | null }, stale = {}) => chainStates(made, stale, {}, null, null, null, {}, floor).map((x) => [x.id, x.state, x.line]);
  assert.deepEqual(st(0, { needs: "needs the supports" })[0], ["apartments", "needs", "needs the supports"]);
  assert.deepEqual(st(0, { changed: "B2" }), [["apartments", "stale", "out of date: the building changed (B2)"], ["interiors", "ahead", "after Floor"], ["structure", "ahead", "after Apartments"]]);
  assert.deepEqual(st(0, { needs: "needs the supports", changed: "B2" })[0][1], "needs", "what is missing comes first: Floor cannot run");
  assert.deepEqual(st(0, {})[0], ["apartments", "next", "not made yet"], "nothing missing, nothing changed: as before");
  assert.deepEqual(st(1, { needs: "needs the supports" })[0], ["apartments", "done", "done"], "a made Floor keeps its line");
  const why = "needs the supports: Brief, Building";
  assert.equal(groupRun(["apartments", "interiors", "structure"], 0, {}, null, why).blocked, why);
  assert.equal(groupRun(["apartments"], 3, {}, null, why).title, why, "the run button's title is the reason");
  assert.equal(groupRun(["interiors", "structure"], 1, {}, null, why).blocked, null, "a group without Floor does not wait for the building");
  assert.equal(groupRun(["apartments"], 0, {}, "interiors", why).blocked, "Apartments is running: stop it first");
});

// IN93 (H328) changed this test: the Building tab no longer puts the canvas into a building mode (`buildingMode`,
// `leaveTab` and `escLeaves` went with it); the canvas shows the design in use whatever tab is open
test("the Building tab changes nothing on the canvas: it shows the design in use whatever tab is open; the building only without a floor plan", () => {
  const f = { hasSubdivision: true, interiors: true, structureCurrent: true };
  assert.equal(canvasStep({ ...f, buildingOpen: false }), "structure");
  assert.equal(canvasStep({ ...f, hasSubdivision: false, buildingOpen: false }), "building", "no floor plan yet: the building");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.ok(!/buildingMode\(|escLeaves\(|sn-bmode/.test(app), "no building mode, no banner, no Esc out of it");
  assert.match(app, /canvasStep\(\{ buildingOpen: false,/);
  assert.equal(openingTab(0), "building", "a new project opens on the Building tab");
  assert.equal(openingTab(3), "mix");
});

test("the version changed but not used yet: a version not fixed yet made from another", () => {
  const v = (id: string, from: string | null, fixed: boolean): BuildingVersion => ({ id, from, building: null, fixed, subdivisions: [] });
  const vs = [v("B1", null, true), v("B2", "B1", false)];
  assert.deepEqual(changedVersion(vs, "B2"), { version: "B2", from: "B1" });
  assert.equal(changedVersion(vs, "B1"), null, "a fixed version is no change");
  assert.equal(changedVersion([v("B1", null, false)], "B1"), null, "a new project's first version is no change");
  assert.equal(changedVersion(vs, null), null);
});

// ── the ribbon: a click outside a run button starts nothing (the needs link opens the tab) ──

type Clickable = { className: string; onClick: () => void; disabled: boolean; title: string };
function clickables(node: ReactNode, out: Clickable[] = []): Clickable[] {
  if (Array.isArray(node)) {
    node.forEach((n) => clickables(n, out));
    return out;
  }
  if (!isValidElement(node)) return out;
  const el = node as ReactElement<Record<string, unknown>>;
  if (typeof el.type === "function") return clickables((el.type as (p: unknown) => ReactNode)(el.props), out);
  const props = el.props;
  if (typeof props.onClick === "function" && (el.type as unknown) !== Fragment) out.push({ className: String(props.className ?? ""), onClick: props.onClick as () => void, disabled: !!props.disabled, title: String(props.title ?? "") });
  clickables(props.children as ReactNode, out);
  return out;
}

test("with the building not complete Floor says what it needs and links to the brief's tab; the run is off with that reason; nothing but a run button runs", () => {
  const calls: string[] = [];
  const needs = needsOf(briefState(without("cores"), true))!;
  const props: StepBarProps = {
    made: 0,
    running: null,
    run: null,
    links: [true, true],
    onLink: (i) => calls.push(`link ${i}`),
    onRun: (s) => calls.push(`run ${s.join("+")}`),
    onStop: () => calls.push("stop"),
    brief: { ready: false, missing: 1, changed: null, line: "1 missing", title: "", onClick: () => calls.push("brief") },
    needs,
    onNeeds: (t) => calls.push(`needs ${t}`),
    view: "plan",
    onView: (v) => calls.push(`view ${v}`),
  };
  const list = clickables(StepBar(props));
  for (const c of list.filter((x) => !/sn-run/.test(x.className))) c.onClick();
  assert.ok(!calls.some((c) => c.startsWith("run") || c === "stop"), `no run outside a run button (${calls.join(", ")})`);
  assert.ok(calls.includes("brief") && calls.includes("needs building"), "the Brief button and the link answer");
  const run = list.find((x) => /sn-run/.test(x.className))!;
  assert.equal(run.disabled, true, "Run all three stays off");
  assert.equal(run.title, "needs the cores: Brief, Building");
  const html = renderToStaticMarkup(createElement(StepBar, props));
  assert.match(html, /class="sn-st is-needs"[^>]*>.*?<span class="st">needs the cores: <button type="button" class="sn-needs"[^>]*>Brief, Building<\/button><\/span>/);
  assert.match(html, /<span class="sn-bmark" aria-hidden="true">1<\/span>/);
});

test("the folded brief shows the same indicator as the Brief button; the pulse respects reduced motion", () => {
  const ctl = { state: { width: 320, collapsed: true }, set: () => undefined, layout: { column: 36, over: false }, toggle: () => undefined };
  const mark = createElement(BriefMark, { ready: false, missing: 2, changed: true });
  const html = renderToStaticMarkup(createElement(SidePanel, { id: "brief", side: "left", title: "Design Brief", ctl, count: 24, mark, children: null }));
  assert.match(html, /<button type="button" class="st-side-strip"[^>]*><svg[^>]*>.*?<\/svg><span class="st-side-strip-mark"><span class="sn-bmark" aria-hidden="true">2<i class="dot"><\/i><\/span><\/span><span class="st-side-strip-title">Design Brief<\/span><span class="st-side-strip-badge">24<\/span>/);
  // the pulse is ui's side panel's (data-pulse, st-side-pulse), its reduced-motion rule with it
  const pulsing = renderToStaticMarkup(createElement(SidePanel, { id: "brief", side: "left", title: "Design Brief", ctl: { ...ctl, state: { width: 320, collapsed: false } }, pulse: 1, children: null }));
  assert.match(pulsing, /<aside class="st-side sn-panel sn-panel-left" data-side="left"/);
  const ui = readFileSync(new URL("../../../../ui/src/styles/app.css", import.meta.url), "utf8");
  assert.match(ui, /\.st-side\[data-pulse\] \{ animation: st-side-pulse 1s/);
  assert.match(ui, /@media \(prefers-reduced-motion: reduce\) \{ \.st-side\[data-pulse\] \{ animation: none;/);
  const css = readFileSync(new URL("../src/styles/brieftab.css", import.meta.url), "utf8") + readFileSync(new URL("../src/styles/panels.css", import.meta.url), "utf8");
  assert.ok(!/sn-brief-pulse|\.sn-panel\.pulse/.test(css), "no pulse of the studio's own");
});

// IN93 (H328) changed this test: the tab no longer drives a building mode (see above)
test("App wires it: the Brief button, the strip's mark, no floating tool list", () => {
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /brief=\{\{ ready: bState\.ready, missing: bState\.count, changed,/);
  assert.match(app, /mark=\{briefMark\} pulse=\{briefPulse\}/);
  assert.ok(!/<BuildingTools/.test(app) && !/setBuildingOpen/.test(app), "the floating list and the Building button's state are gone");
});
