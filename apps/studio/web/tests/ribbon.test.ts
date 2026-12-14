// The ribbon (IN83, R49, H316; src/studio/ribbon.ts, src/ui/StepBar.tsx): the steps are buttons that call functions,
// never views. The links make the groups (all three linked at the start, kept per project), a group's button runs its
// steps in order, a click anywhere else in the ribbon starts nothing, and the canvas stands for the design in use as
// far as it exists, never for the step clicked last.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, Fragment, isValidElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ALL_LINKED, canvasStep, chainStates, groupRun, groupsOf, keepLinks, linksKey, readLinks, runLabel, toggleLink } from "../src/studio/ribbon";
import type { Links } from "../src/studio/ribbon";
import type { Step } from "../src/studio/steps";
import { StepBar } from "../src/ui/StepBar";
import type { StepBarProps } from "../src/ui/StepBar";

test("the links make the groups: all three linked at the start, a broken link splits the frame, each part keeps its own button", () => {
  assert.deepEqual(ALL_LINKED, [true, true]);
  assert.deepEqual(groupsOf([true, true]), [["apartments", "interiors", "structure"]]);
  assert.deepEqual(groupsOf([true, false]), [["apartments", "interiors"], ["structure"]]);
  assert.deepEqual(groupsOf([false, true]), [["apartments"], ["interiors", "structure"]]);
  assert.deepEqual(groupsOf([false, false]), [["apartments"], ["interiors"], ["structure"]]);
  assert.deepEqual(toggleLink([true, true], 1), [true, false]);
  assert.deepEqual(toggleLink(toggleLink([true, true], 0), 0), [true, true], "a second click joins it again");
  assert.equal(runLabel(["apartments", "interiors", "structure"]), "Run all three");
  assert.equal(runLabel(["interiors", "structure"]), "Run both");
  assert.equal(runLabel(["apartments"]), "Generate");
  assert.equal(runLabel(["interiors"]), "Fill");
  assert.equal(runLabel(["structure"]), "Optimise");
});

test("the links are kept per project: another project has its own, a broken entry or no storage reads as all linked", () => {
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  assert.deepEqual(readLinks(store, "P1"), [true, true]);
  keepLinks(store, "P1", [true, false]);
  assert.deepEqual(readLinks(store, "P1"), [true, false]);
  assert.deepEqual(readLinks(store, "P2"), [true, true], "the other project starts linked");
  mem.set(linksKey("P3"), "{broken");
  assert.deepEqual(readLinks(store, "P3"), [true, true]);
  assert.deepEqual(readLinks(null, "P1"), [true, true]);
  const refusing = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
  assert.doesNotThrow(() => keepLinks(refusing, "P1", [false, false]));
});

test("a group's button runs its steps in order; the first again when it is made; blocked while a step before it is missing or out of date, or something runs", () => {
  const all: Step[] = ["apartments", "interiors", "structure"];
  assert.deepEqual(groupRun(all, 0, {}), { steps: all, arrive: "structure", again: false, lit: true, blocked: null, title: "Run Floor, Apartments, Walls in order (Floor takes its top-ranked plan)" });
  assert.equal(groupRun(all, 3, {}).again, true, "made: run all three again");
  assert.equal(groupRun(all, 3, {}).lit, false, "nothing out of date: the button is not lit");
  assert.equal(groupRun(["structure"], 2, {}).lit, true);
  assert.equal(groupRun(["structure"], 3, { structure: true }).lit, true, "out of date: lit");
  assert.equal(groupRun(["interiors", "structure"], 0, {}).blocked, "Floor first: it is not made yet");
  assert.equal(groupRun(["structure"], 1, {}).blocked, "Apartments first: it is not made yet");
  assert.equal(groupRun(["structure"], 3, { interiors: true }).blocked, "Apartments first: it is out of date");
  assert.equal(groupRun(["structure"], 3, {}, "interiors").blocked, "Apartments is running: stop it first");
  assert.equal(groupRun(["apartments"], 3, {}).blocked, null, "Floor can always run");
});

test("each step's state and line: done with what it holds, amber out of date with why, the next, ahead after its step, running, waited for", () => {
  const s = (made: number, stale: Partial<Record<Step, boolean>> = {}, running: Step | null = null) =>
    chainStates(made, stale, { apartments: "S3 · 20 apartments", interiors: "20 of 20 furnished" }, running ? { step: running } : null, running ? { steps: ["interiors", "structure"], arrive: "structure", at: 0 } : null, "placing 5 of 20").map((x) => [x.id, x.state, x.line]);
  assert.deepEqual(s(1), [["apartments", "done", "S3 · 20 apartments"], ["interiors", "next", "not made yet"], ["structure", "ahead", "after Apartments"]]);
  assert.deepEqual(s(3, { structure: true }).at(2), ["structure", "stale", "out of date: an interior changed"]);
  assert.deepEqual(s(2, { interiors: true }).at(1), ["interiors", "stale", "out of date: the floor changed"]);
  assert.deepEqual(s(1, {}, "interiors").slice(1), [["interiors", "run", "placing 5 of 20"], ["structure", "wait", "waits for the run"]]);
});

test("the canvas stands for the design in use as far as it exists, never for a step clicked: the building while it is open or nothing is in use, then the floor plan, the interiors, the walls", () => {
  const f = { buildingOpen: false, hasSubdivision: true, interiors: true, structureCurrent: true };
  assert.equal(canvasStep(f), "structure");
  assert.equal(canvasStep({ ...f, structureCurrent: false }), "interiors");
  assert.equal(canvasStep({ ...f, interiors: false, structureCurrent: false }), "apartments");
  assert.equal(canvasStep({ ...f, hasSubdivision: false }), "building", "H300: a changed building has no floor plan in use");
  assert.equal(canvasStep({ ...f, buildingOpen: true }), "building", "the brief's Building tab opens it (IN88)");
});

// ── a click anywhere in the ribbon except a run button starts nothing ──

type Clickable = { tag: string; className: string; onClick: () => void; disabled: boolean };

/** Every element of a rendered tree with an onClick, function components called to their output (no hooks in them). */
function clickables(node: ReactNode, out: Clickable[] = []): Clickable[] {
  if (Array.isArray(node)) {
    node.forEach((n) => clickables(n, out));
    return out;
  }
  if (!isValidElement(node)) return out;
  const el = node as ReactElement<Record<string, unknown>>;
  if (typeof el.type === "function") return clickables((el.type as (p: unknown) => ReactNode)(el.props), out);
  const props = el.props;
  if (typeof props.onClick === "function" && (el.type as unknown) !== Fragment) out.push({ tag: String(el.type), className: String(props.className ?? ""), onClick: props.onClick as () => void, disabled: !!props.disabled });
  clickables(props.children as ReactNode, out);
  return out;
}

function bar(links: Links, extra: Partial<StepBarProps> = {}) {
  const calls: string[] = [];
  const props: StepBarProps = {
    made: 3,
    running: null,
    run: null,
    links,
    onLink: (i) => calls.push(`link ${i}`),
    onRun: (steps) => calls.push(`run ${steps.join("+")}`),
    onStop: () => calls.push("stop"),
    brief: { ready: false, missing: 2, changed: null, line: "2 missing", title: "", onClick: () => calls.push("brief") },
    view: "plan",
    onView: (v) => calls.push(`view ${v}`),
    ...extra,
  };
  return { list: clickables(StepBar(props)), calls };
}

test("a click on the ribbon starts nothing except through a run button: the steps' names and lines are not buttons; the links only link; the Brief button only opens the brief", () => {
  for (const links of [[true, true], [true, false], [false, false]] as Links[]) {
    const { list, calls } = bar(links);
    assert.ok(list.every((c) => c.tag === "button"), "only buttons take a click");
    assert.ok(!list.some((c) => /sn-st/.test(c.className)), "a step's name and line take no click");
    for (const c of list.filter((x) => !/sn-run/.test(x.className))) c.onClick();
    assert.ok(!calls.some((c) => c.startsWith("run") || c === "stop"), `no run from links, the Brief button or the view switch (${calls.join(", ")})`);
    assert.ok(calls.includes("brief"));
    assert.equal(calls.filter((c) => c.startsWith("link")).length, 2, "both links answer");
    const runs = list.filter((x) => /sn-run/.test(x.className));
    assert.equal(runs.length, groupsOf(links).length, "one run button per group");
    runs.forEach((r) => r.onClick());
    assert.deepEqual(calls.filter((c) => c.startsWith("run")), groupsOf(links).map((g) => `run ${g.join("+")}`));
  }
});

test("while a group runs its button is Stop and the other groups' buttons are blocked; the link icons say linked or not", () => {
  const { list, calls } = bar([true, false], { running: { step: "interiors", fraction: 0.5 }, run: { steps: ["apartments", "interiors"], arrive: "interiors", at: 1 } });
  const stop = list.find((c) => /stop/.test(c.className))!;
  stop.onClick();
  assert.deepEqual(calls, ["stop"]);
  const other = list.find((c) => /sn-run/.test(c.className) && !/stop/.test(c.className))!;
  assert.equal(other.disabled, true, "Optimise waits while the run goes");
  const html = renderToStaticMarkup(createElement(StepBar, { made: 1, running: null, run: null, links: [true, false], onLink: () => {}, onRun: () => {}, onStop: () => {}, brief: { ready: true, missing: 0, changed: { version: "B2", from: "B1" }, line: "ready", title: "", onClick: () => {} } }));
  assert.match(html, /class="sn-lk on" aria-pressed="true" aria-label="Floor and Apartments are linked/);
  assert.match(html, /class="sn-lk off" aria-pressed="false" aria-label="Apartments and Walls are not linked/);
  assert.match(html, /class="sn-briefb ready changed"/);
  assert.match(html, /<span class="sn-bmark ready" aria-hidden="true">✓<i class="dot"><\/i><\/span>/, "the tick and the amber dot of a change not used yet");
  assert.match(html, /> Run both<\/button>/);
  assert.match(html, /> Optimise<\/button>/);
  assert.doesNotMatch(html, /Options|layer/i, "no Options count and no layer labels in the ribbon");
});

// 2026-12-03: a floor plan chosen in a new project (no interiors yet: the page stays in its building stage) and
// Apartments run: the run waited for a key that needed the design stage, gave up after 60 s and filled nothing
test("a run's later steps find the subdivision open whatever the stage", async () => {
  const { openKeyOf } = await import("../src/studio/chain");
  assert.equal(openKeyOf("p", "S2", "S2"), "p|S2");
  assert.equal(openKeyOf("p", "S2", "S1"), "");
  assert.equal(openKeyOf("p", null, "S2"), "");
  assert.equal(openKeyOf(null, "S2", "S2"), "");
  // the step the canvas shows for that subdivision is Floor (no interiors), and the key is there all the same
  assert.equal(canvasStep({ buildingOpen: false, hasSubdivision: true, interiors: false, structureCurrent: false }), "apartments");
});
