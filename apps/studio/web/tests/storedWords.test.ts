// Words the page makes and the project keeps (2026-12-18, the audit after the language switch): a sentence that is
// stored is written in English whatever the page shows, with its German beside it where the page shows it again, and
// a sentence the page reads back is read in either language.
//   - a step of the plan editor (`words` English, `words_de` German; history.ts `push`, opsTexts.ts `stepShown`);
//   - the notes of a carried plan (floor.ts `carryOf`): English;
//   - what a change card did (`outcome` English, `outcome_de` German; changeCommands.ts `outcomeShown`);
//   - the count a Floor run's words start with (pipeline.ts `doneWords`): "42 options" and "42 Varianten".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setLang } from "@spatialtimber/ui/lang";
import { push, resume, startHistory, stepsOf } from "../src/studio/editor/history";
import type { History } from "../src/studio/editor/history";
import type { Step } from "../src/studio/editor/ops";
import { inLang, opsLang, opsTexts, stepShown } from "../src/studio/editor/opsTexts";
import { aptSegments, refOf } from "../src/studio/editor/segments";
import { applied, changeCardOf, outcomeShown } from "../src/studio/changeCommands";
import { doneWords } from "../src/studio/pipeline";
import { ctxOf, mk } from "./editor/helpers";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (f: string) => readFileSync(path.join(src, f), "utf8");
const german = <T,>(f: () => T): T => {
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};

const P = mk(
  ["hhhhll", "hhhhll", "bbbbbb", "bbbbbb"],
  [{ room: "h", from: "entrance", at: [1.5, 4] }, { room: "h", from: "entrance", at: [2.5, 4] }, { room: "b", from: "h", at: [0.5, 2] }, { room: "b", from: "h", at: [1.5, 2] }, { room: "l", from: "h", at: [4, 3.5] }],
  { h: "Corridor", l: "Living room", b: "Bedroom" },
);
const CTX = ctxOf(P, { entrance_wall: [{ side: "N", line: 4, from: 0, to: 6 }], frame: { sx: -1, sy: 1, ox: 5, oy: 0 } });

/** Steps of several kinds, each made from the state of that moment (as tests/editor/history.test.ts). */
function run(): History {
  let h = startHistory(P, CTX);
  let i = 0;
  const step = (make: (h: History) => Step) => {
    const r = push(h, make(h), CTX, `2026-12-18T10:00:${String(i++).padStart(2, "0")}`);
    assert.ok(r.outcome.changed, `step ${i} changed nothing: ${r.outcome.refused}`);
    h = r.history;
  };
  const wall = (h: History, low: string, high: string) => refOf(aptSegments(h.state.plan, h.state.splits).find((s) => s.low === low && s.high === high && s.movable)!);
  step((h) => ({ op: "split", wall: wall(h, "b", "h"), at: 2 }));
  step((h) => ({ op: "move", wall: refOf(aptSegments(h.state.plan, h.state.splits).find((s) => s.id === "h2:2-4")!), k: 1 }));
  step((h) => ({ op: "move", wall: wall(h, "h", "l"), k: 1 }));
  step(() => ({ op: "cut", from: [4, 2], to: [4, 0], type: "WC", room: "w" }));
  step(() => ({ op: "retype", room: "l", type: "Studio" }));
  step(() => ({ op: "door_add", at: [2.6, 3.02] }));
  step(() => ({ op: "entrance", at: [0.4, 4] }));
  return h;
}

test("a step's words are stamped in English and in German, the same whatever language the page shows", () => {
  const en = stepsOf(run());
  const de = german(() => stepsOf(run()));
  assert.deepEqual(de, en, "a German page stamps what an English page stamps");
  for (const s of en as (Step & { words_de?: string })[]) {
    assert.equal(typeof s.words, "string");
    assert.equal(typeof s.words_de, "string");
    assert.notEqual(s.words_de, s.words, `${s.op}: the German differs from the English`);
    assert.doesNotMatch(s.words!, /[äöüß]|Wand|Tür|Eingang/, `${s.op}: English in words`);
  }
  assert.match(en[2].words!, /^the wall between the .*moved 1 step/);
  assert.match((en[2] as { words_de: string }).words_de, /^Wand zwischen .*verschoben/);
});

test("a stored step is shown in the language shown; one stamped before keeps the words it has", () => {
  const s = { words: "the wall between the hall and the living moved 1 step (0.625 m)", words_de: "Wand zwischen Flur und Wohnzimmer um 1 Schritt (0,625 m) verschoben" };
  assert.equal(stepShown(s), s.words);
  assert.equal(stepShown(s, "de"), s.words_de);
  assert.equal(german(() => stepShown(s)), s.words_de);
  // a draft of before 2026-12-18: one sentence, in the language shown then (English, or German since the switch)
  assert.equal(stepShown({ words: "Wand entfernt" }, "en"), "Wand entfernt");
  assert.equal(stepShown({ words: "a wall removed" }, "de"), "a wall removed");
  assert.equal(stepShown({ op: "move" } as never, "de"), undefined);
  assert.equal(stepShown(null), undefined);
  // such a draft still replays: the words are not read by the replay
  const h = run();
  const old = stepsOf(h).map((x) => { const { words_de: _d, ...rest } = x as Step & { words_de?: string }; return { ...rest, words: "ein Schritt" }; });
  const r = resume({ editor: "stc-plan-editor@2", base: P, plan: h.state.plan, ops: old, at: old.length }, P, CTX);
  assert.equal(r.note, null);
  assert.equal(stepsOf(r.history).length, old.length);
  // the edit card's undo notes and the job sheet's steps read a step through stepShown
  assert.match(read("ui/editor/EditorLayer.tsx"), /stepNote\(s, stepShown\(made\)\)/);
  assert.match(read("ui/editor/EditorLayer.tsx"), /stepsOf\(h\)\.map\(\(x\) => stepNote\(s, stepShown\(x\)\)\)/);
  assert.match(read("ui/SheetTask.tsx"), /edit\.steps\.map\(\(x\) => <li key=\{x\.n\}>\{stepShown\(x\) \?\? x\.words\}<\/li>\)/);
});

test("the editor's words follow inLang, and the carried notes are written in English", () => {
  german(() => {
    assert.equal(opsLang(), "de");
    const de = opsTexts().aWall;
    const en = inLang("en", () => { assert.equal(opsLang(), "en"); return opsTexts().aWall; });
    assert.notEqual(de, en);
    assert.equal(inLang("en", () => inLang("de", () => opsTexts().aWall) + "|" + opsTexts().aWall), `${de}|${en}`, "nested: the outer language comes back");
    assert.equal(opsTexts().aWall, de, "and the language shown after it");
    assert.throws(() => inLang("en", () => { throw new Error("x"); }));
    assert.equal(opsLang(), "de", "also after a throw");
  });
  assert.match(read("studio/editor/floor.ts"), /const words = inLang\("en", \(\) => listWords\(p0, p, localPlan\(start, before, apt\)\.plan\)\);\s+if \(words\.length\) c\.notes = words;/);
  // no module of the editor's logic reads its texts past opsTexts
  for (const f of ["cells", "chain", "check", "cut", "doors", "floor", "furniture", "gestures", "history", "move", "ops", "plan", "refurnish", "roommove", "rooms", "segments", "walls"])
    assert.match(read(`studio/editor/${f}.ts`), /^const tx = opsTexts;$/m, f);
});

test("what a change card did: English kept, German beside it, each shown in its language; an older card as it is", () => {
  assert.deepEqual(applied("Started: Walls.", "Gestartet: Wände."), { ok: true, words: "Started: Walls.", de: "Gestartet: Wände." });
  assert.deepEqual(applied("Done."), { ok: true, words: "Done." });
  const raw = { type: "change", id: 3, title: "T", words: "W.", effect: "E.", state: "applied", outcome: "Started: Walls.", outcome_de: "Gestartet: Wände.", command: { do: "run", from: "walls" } };
  const c = changeCardOf(raw)!;
  assert.equal(c.outcome, "Started: Walls.");
  assert.equal(c.outcomeDe, "Gestartet: Wände.");
  assert.equal(outcomeShown(c), "Started: Walls.");
  assert.equal(german(() => outcomeShown(c)), "Gestartet: Wände.");
  const old = changeCardOf({ ...raw, outcome: "Gestartet: Wände.", outcome_de: undefined })!;
  assert.equal(old.outcomeDe, undefined);
  assert.equal(outcomeShown(old, "en"), "Gestartet: Wände.", "a card applied before 2026-12-18 keeps the one sentence it has");
  assert.equal(outcomeShown(old, "de"), "Gestartet: Wände.");
  assert.match(read("ui/ChangeCards.tsx"), /\{outcomeShown\(card\) \?\? t\.appliedDot\}/);
});

test("the count a Floor run's words start with is read in German as in English", () => {
  assert.deepEqual(doneWords(28000, "42 options; S2 (G4-2) in use"), { label: "Done in 28 s · 42 options", sub: "S2 (G4-2) in use" });
  assert.deepEqual(doneWords(5000, "42 options"), { label: "Done in 5 s · 42 options", sub: "every step is current" });
  german(() => {
    const d = doneWords(28000, "42 Varianten; S2 (G4-2) verwendet");
    assert.match(d.label, /42 Varianten$/, "the count stands in the title");
    assert.equal(d.sub, "S2 (G4-2) verwendet");
    const one = doneWords(5000, "1 Variante");
    assert.match(one.label, /1 Variante$/);
    assert.notEqual(one.sub, "1 Variante");
    assert.equal(doneWords(5000, "angehalten").sub, "angehalten", "other words stay whole under the title");
  });
});
