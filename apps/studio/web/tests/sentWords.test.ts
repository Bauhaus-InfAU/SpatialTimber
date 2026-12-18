// The whole class at once (2026-12-18): with German shown, the bodies the page sends to the server carry every word
// the server checks as the server knows it. The server's own lists are in tests/fixtures/accepted_words.json, written
// from its constants and kept current by the server's test tests/unit/test_studio_page_words.py; nothing is copied here
// by hand.
//
// Covered: chat_send (the context's step, the language, a selected room's name), change_card (the acts, the outcome's
// words), pipeline_write (the settings' mix ids, place and sources, the steps of `made`, who made a step), fill_start
// (the scope of each place), job_windows, windows_auto, windows_edit (the steps' kinds and sides), variant_record (the
// keys of the numbers and scores), criteria_check_decide, comment_add (the anchor's room), edit_check and edit_save (a
// step's `words`), walls_save (the carried notes are English: see storedWords.test.ts).
// Not covered: a component's own call that only a browser makes (the route names and bodies in ui/*.tsx are read from
// the source here, not run); the words of a measure in a variant's record (`variant_record` `measures.*.words`), which
// are the panel's sentence in the language shown at the recording: no list of the server checks them, and the record
// keeps beside them what the sentence is worded from, so the page words it again when it shows it
// (variantRecord.test.ts); the reason of a change card that did not apply (`change_card`
// `failed`), which is the page's or the server's refusal in the language shown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLang, setLang } from "@spatialtimber/ui/lang";
import { buildContext, chips } from "../src/studio/context";
import { stepNameEn } from "../src/studio/steps";
import type { Step } from "../src/studio/steps";
import { CHANGE_ACTS, applied, applyCards, forgetChanges } from "../src/studio/changeCommands";
import type { ChangeCard, ChangeHost } from "../src/studio/changeCommands";
import { DEFAULT_PIPELINE, PIPE, SCOPE_OF_PLACE, SOURCES, pipelineOf } from "../src/studio/pipeline";
import { WINDOWS_CHOICES } from "../src/studio/jobs";
import { inverseOps } from "../src/studio/windows";
import type { Win, WinOp } from "../src/studio/windows";
import { subdivisionScores } from "../src/studio/variantRecord";
import { anchorAt } from "../src/studio/anchor";
import { push, startHistory, draftOf } from "../src/studio/editor/history";
import { aptSegments, refOf } from "../src/studio/editor/segments";
import { ctxOf, mk } from "./editor/helpers";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const OK = JSON.parse(readFileSync(path.join(here, "fixtures", "accepted_words.json"), "utf8")) as Record<string, Record<string, unknown>>;
const list = (route: string, field: string): string[] => {
  const v = OK[route]?.[field];
  assert.ok(Array.isArray(v) && v.length, `the server's list ${route} ${field}`);
  return v as string[];
};
const within = (got: readonly string[], route: string, field: string) => {
  const ok = list(route, field);
  for (const g of got) assert.ok(ok.includes(g), `${route} ${field}: the page sends ${JSON.stringify(g)}, the server takes ${ok.join(", ")}`);
};
const read = (f: string) => readFileSync(path.join(src, f), "utf8");
const german = async (f: () => void | Promise<void>) => {
  setLang("de");
  try {
    assert.equal(getLang(), "de");
    await f();
  } finally {
    setLang("en");
  }
};

test("German shown: chat_send names the step, the language and a selected room as the server knows them", () =>
  german(() => {
    const steps: Step[] = ["building", "apartments", "interiors", "structure"];
    const sent = steps.map((id) => {
      const room = { key: "b1", name: "Bedroom 1" };
      const cs = chips({ selection: [{ apartment: "F1-02", room, design: "D4" }], sheet: null, comments: [], excluded: new Set<string>(), attached: new Set<string>(), step: stepNameEn(id), subdivision: "S1" });
      assert.notEqual(cs.find((c) => c.kind === "selection")!.label, "F1-02 · Bedroom 1", "the chip names the room in German");
      const ctx = buildContext("S1", cs);
      assert.deepEqual(ctx.selection[0].room, room, "the room goes as the plan names it");
      return ctx.step!;
    });
    within(sent, "chat_send", "context.step");
    assert.deepEqual([...sent].sort(), [...list("chat_send", "context.step")].sort(), "every step of the server has its step of the page");
    within([getLang()], "chat_send", "lang");
    assert.match(read("api.ts"), /post<\{ turn: Turn \}>\("chat_send", \{ folder, text, context, lang: getLang\(\) \}\)/);
    assert.match(read("ui/App.tsx"), /step: opened \? stepNameEn\(step\) : null/);
  }));

test("German shown: a change card's acts are the server's, and what it did goes in English with the German beside it", () =>
  german(async () => {
    within(CHANGE_ACTS, "change_card", "act");
    forgetChanges();
    const told: unknown[][] = [];
    const card: ChangeCard = { id: 1, title: "T", words: "W.", effect: "E.", state: "open", outcome: null, command: { do: "step_setting", step: "walls", tolerance: 10 } };
    const host: ChangeHost = { folder: "F", wait: null, run: async () => applied("Walls allows 10 % from now on.", "Wände lässt ab jetzt 10 % zu.") };
    await applyCards("F", [card], { act: async (_f, id, act, words, de) => { told.push([id, act, words, de]); return {}; }, host: () => host });
    within(told.map((x) => String(x[1])), "change_card", "act");
    assert.deepEqual(told, [[1, "start", undefined, undefined], [1, "applied", "Walls allows 10 % from now on.", "Wände lässt ab jetzt 10 % zu."]]);
    // every outcome of the page's own changes is worded in both languages (ui/App.tsx), never from the texts shown
    const app = read("ui/App.tsx");
    assert.doesNotMatch(app, /return applied\(/, "an outcome goes through appliedSaid");
    assert.equal((app.match(/appliedSaid\(\(t/g) ?? []).length, 10);
    assert.match(read("api.ts"), /"change_card", \{ folder, id, act, \.\.\.\(words === undefined \? \{\} : \{ words \}\), \.\.\.\(wordsDe === undefined \? \{\} : \{ words_de: wordsDe \}\) \}/);
  }));

test("German shown: the pipeline's settings, its steps and the fill's scope are the server's ids", () =>
  german(() => {
    for (const s of [DEFAULT_PIPELINE, pipelineOf({ apartments: { place: "unlocked", sources: [...SOURCES] } })]) {
      within(s.floor.mix.map((m) => m.id), "pipeline_write", "settings.floor.mix.id");
      within(s.apartments.mix.map((m) => m.id), "pipeline_write", "settings.apartments.mix.id");
      within([s.apartments.place], "pipeline_write", "settings.apartments.place");
      within(s.apartments.sources, "pipeline_write", "settings.apartments.sources");
    }
    assert.deepEqual([...SOURCES], list("pipeline_write", "settings.apartments.sources"));
    assert.deepEqual([...PIPE], list("pipeline_write", "made"));
    assert.deepEqual({ ...SCOPE_OF_PLACE }, OK.fill_start.scope_of_place, "the scope of each place");
    within(Object.values(SCOPE_OF_PLACE), "fill_start", "scope");
    // who made a step is the id "run" (ui/App.tsx), never a word of the texts
    const app = read("ui/App.tsx");
    assert.equal((app.match(/by: "run"/g) ?? []).length >= 2, true);
    assert.doesNotMatch(app, /noteMade\([^\n]*by: t[A-Z]/);
  }));

test("German shown: the windows' choices, automatic actions and steps are the server's", () =>
  german(() => {
    within(WINDOWS_CHOICES.map((c) => c.value), "job_windows", "windows");
    assert.equal(WINDOWS_CHOICES.length, list("job_windows", "windows").length);
    assert.notEqual(WINDOWS_CHOICES[0].label, WINDOWS_CHOICES[0].value, "the label is a text, the value the id");
    const layer = read("ui/WindowsLayer.tsx");
    const actions = [...layer.matchAll(/runAuto\("([a-z]+)"/g)].map((m) => m[1]).concat([...layer.matchAll(/api\.windowsAuto\(folder, subdivision, "([a-z]+)"\)/g)].map((m) => m[1]));
    assert.ok(actions.length >= 4);
    within(actions, "windows_auto", "action");
    const typed = /function runAuto\(action: ([^,]+),/.exec(layer)![1].split("|").map((x) => x.trim().replace(/"/g, ""));
    within(typed, "windows_auto", "action");
    const w: Win = { id: "W1", floor: 0, side: "S", line: 0, from: 2, to: 4, sill_m: 0.9, head_m: 2.2 } as Win;
    const ops: WinOp[] = [{ op: "add", floor: 0, side: "N", line: 16, from: 0, to: 2 }, { op: "move", id: "W1", from: 4, to: 6 }, { op: "set", id: "W1", sill_m: 1 }, { op: "remove", id: "W1" }, { op: "switch", floor: 0, on: false }];
    const all = [...ops, ...inverseOps([w], [{ op: "remove", id: "W1" }], ["W1"])];
    within(all.map((o) => o.op), "windows_edit", "ops.op");
    within(all.flatMap((o) => ("side" in o ? [o.side] : [])), "windows_edit", "ops.side");
    // the page's own reading of a step takes exactly the server's kinds
    for (const k of list("windows_edit", "ops.op")) assert.match(read("studio/windows.ts"), new RegExp(`"${k}"`));
  }));

test("German shown: a variant's record, a criteria check's decision and a comment's anchor carry ids and numbers", () =>
  german(() => {
    const sc = subdivisionScores({ furnishable: { available: true, share: 0.5 }, shape: { value: 0.4 }, structure: { value: 0.3 }, total: 0.45, rank: 2 } as never, 12)!;
    within(Object.keys(sc), "variant_record", "scores");
    const numbers = /const numbers = \{([^}]+)\}/.exec(read("studio/variantRecord.ts"))![1];
    within([...numbers.matchAll(/^\s*([a-z0-9_]+):/gm)].map((m) => m[1]), "variant_record", "numbers");
    const decide = /const decide = async \(decision: ([^)]+)\)/.exec(read("ui/CheckBadge.tsx"))![1].split("|").map((x) => x.trim().replace(/"/g, ""));
    assert.deepEqual(decide, list("criteria_check_decide", "decision"));
    const a = anchorAt({ x: 500, y: 500 }, { layouts: [], offset: 0, apartments: [], shown: {}, box: null });
    assert.deepEqual(a, { x: 500, y: 500, floor: null, apartment: null, room: null, design: null, outline_key: null }, "an anchor holds no word of the page");
  }));

test("German shown: the editor's check and save send a step's words in English, the German beside them", () => {
  const P = mk(["hhhhll", "hhhhll", "bbbbbb", "bbbbbb"], [{ room: "h", from: "entrance", at: [1.5, 4] }, { room: "b", from: "h", at: [0.5, 2] }, { room: "l", from: "h", at: [4, 3.5] }], { h: "Corridor", l: "Living room", b: "Bedroom" });
  const CTX = ctxOf(P, { entrance_wall: [{ side: "N", line: 4, from: 0, to: 6 }] });
  const one = () => {
    const h = startHistory(P, CTX);
    const wall = refOf(aptSegments(h.state.plan, h.state.splits).find((s) => s.low === "h" && s.high === "l" && s.movable)!);
    return draftOf(push(h, { op: "move", wall, k: 1 }, CTX, "2026-12-18T10:00:00").history);
  };
  const en = one();
  return german(() => {
    const de = one();
    assert.deepEqual(de.ops, en.ops, "the draft a German page sends is the one an English page sends");
    const o = de.ops[0] as { words: string; words_de: string };
    assert.match(o.words, /^the wall between the .* moved 1 step/);
    assert.match(o.words_de, /^Wand zwischen /);
    assert.match(read("ui/editor/EditorLayer.tsx"), /"edit_save", \{[^\n]*ops: stepsOf\(h\)\.map\(shownStep\)/);
  });
});
