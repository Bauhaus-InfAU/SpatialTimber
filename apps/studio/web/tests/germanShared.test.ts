// The German of the words several areas show (texts/shared.ts) and of the page's own lines in App (merge 10): a
// subdivision's key, an anchor's place, where a window lies and why a windows step is refused. English reads as before
// (the windows' refusals stay the server's very words: tests/windows.test.ts checks them against the golden file).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setLang, textsIn } from "@spatialtimber/ui/src/lang";
import { SHARED } from "../src/texts/shared";
import { FRAME } from "../src/texts/frame";
import { OPTIONS } from "../src/texts/options";
import { PERF } from "../src/texts/performance";
import { STEPS } from "../src/texts/steps";
import { anchorPlace } from "../src/studio/anchor";
import { keyLabel, subLabel } from "../src/studio/project";
import { WindowError, applyOps } from "../src/studio/windows";
import type { BuildingLike, Win } from "../src/studio/windows";
import type { SubdivisionRef } from "../src/studio/contract";

const german = <R,>(f: () => R): R => {
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};

test("the shared table: English as it was written in the files, German whole", () => {
  const en = textsIn(SHARED, "en"), de = textsIn(SHARED, "de");
  assert.equal(en.winAtFacade(2, "y", "6.25", "x", "-3.125", "1.25"), "floor 2, the facade at y 6.25 m from x -3.125 to 1.25 m");
  assert.equal(de.winAtFacade(2, "y", "6.25", "x", "-3.125", "1.25"), "Geschoss 2, die Fassade bei y 6,25 m von x -3,125 bis 1,25 m");
  assert.equal(de.winAtWall(1, "x", "5", "y", "0", "0.625"), "Geschoss 1, die Wand bei x 5 m von y 0 bis 0,625 m");
  assert.equal(en.winFacadeOnly("W", true), "windows go on the facade only: W runs onto a core");
  assert.equal(de.winFacadeOnly("W", false), "Fenster liegen nur in der Fassade: W liegt nicht ganz auf einem geraden Fassadenabschnitt des Gebäudeumrisses");
  assert.equal(en.winSillHead("1.2", "0.9"), "the sill (1.2 m) must lie below the head (0.9 m)");
  assert.equal(de.winSillHead("1.2", "0.9"), "die Brüstung (1,2 m) muss unter dem Sturz (0,9 m) liegen");
  assert.equal(en.winStepNone(2, "W9"), "step 2: there is no window W9");
  assert.equal(de.winStepNone(2, "W9"), "Schritt 2: Es gibt kein Fenster W9");
});

test("a subdivision's key and an anchor's place follow the language shown", () => {
  const s3 = { id: "S3", key: "G1-3~1", apartments: 21, from: "S2" } as SubdivisionRef;
  const byJob = { ...s3, by: { kind: "job", job: "J9", option: "B" } } as SubdivisionRef;
  assert.equal(keyLabel(s3), "G1-3 edited (from S2)");
  assert.equal(keyLabel(byJob), "G1-3 walls by J9 (from S2)");
  const room = { x: 0, y: 0, floor: 1, apartment: "F2-01", room: { key: "a", name: "bedroom 2" } } as never;
  const floor = { x: 0, y: 0, floor: 0, apartment: null } as never, out = { x: 0, y: 0, floor: null, apartment: null } as never;
  assert.deepEqual([anchorPlace(room), anchorPlace(floor), anchorPlace(out)], ["F2-01, bedroom 2", "floor 1", "outside the building"]);
  german(() => {
    assert.equal(subLabel(s3), "S3 · G1-3 bearbeitet (aus S2)");
    assert.equal(keyLabel(byJob), "G1-3 Wände von J9 (aus S2)");
    assert.deepEqual([anchorPlace(room), anchorPlace(floor), anchorPlace(out)], ["F2-01, Schlafzimmer 2", "Geschoss 1", "außerhalb des Gebäudes"]);
  });
});

test("a windows step is refused in German while German is shown, in the server's words in English", () => {
  const gold = JSON.parse(readFileSync(new URL("./fixtures/windows/cases.json", import.meta.url), "utf8")) as { buildings: { building: BuildingLike }[]; cases: { name: string; building: number; before: Win[]; ops: unknown[]; answer: { error?: string } }[] };
  const refused = gold.cases.filter((c) => c.answer.error);
  const words = (c: (typeof refused)[number]): string => {
    const before = { windows: c.before, next: 1 + Math.max(0, ...c.before.map((w) => Number(w.id.slice(1)))) };
    try {
      applyOps(gold.buildings[c.building].building, before, c.ops, "2026-10-28T10:00:00");
    } catch (e) {
      assert.ok(e instanceof WindowError);
      return (e as Error).message;
    }
    return "";
  };
  assert.ok(refused.length >= 20);
  for (const c of refused) assert.equal(words(c), c.answer.error, c.name);
  german(() => {
    for (const c of refused) {
      const w = words(c);
      assert.ok(w && w !== c.answer.error, `${c.name}: still English: ${w}`);
      assert.ok(!/\b(must|window|floor|the|step|at most)\b/.test(w.replace(/`[^`]*`/g, "").replace(/\b(floor|side) muss\b/g, "")), `${c.name}: ${w}`);
    }
    const overlap = refused.map(words).find((w) => /überschneidet/.test(w));
    assert.match(overlap ?? "", /^Geschoss \d+, die Fassade bei [xy] -?[\d,]+ m von [xy] -?[\d,]+ bis -?[\d,]+ m überschneidet sich mit Fenster W\d+$/);
  });
});

test("the page's own lines in App: the run's words, what Apply says, the panel's name, a project opened", () => {
  const sE = textsIn(STEPS, "en"), sD = textsIn(STEPS, "de"), oE = textsIn(OPTIONS, "en"), oD = textsIn(OPTIONS, "de");
  assert.equal(sE.genNow(null, 40), "Generating 40 %");
  assert.equal(sE.genNow("Placing apartments", 40), "Placing apartments 40 %");
  assert.equal(sD.genNow(undefined, 40), "Wird generiert 40 %");
  assert.equal(sE.rankingNow(30, true), "ranking the 30 options (the structure scores)");
  assert.equal(sE.rankingNow(30, false), "ranking the 30 options");
  assert.equal(sD.rankingNow(30, true), "30 Varianten werden nach Rang geordnet (die Tragwerksbewertungen)");
  assert.equal(sE.takingFirstOption, "taking the first option");
  assert.equal(sD.takingFirstOption, "die erste Variante wird übernommen");
  assert.equal(oE.appliedFloor("S5", "G1-3"), "S5 (G1-3) is in use: Apartments and Walls are empty until they run for it");
  assert.equal(oD.appliedFloor("S5", "G1-3"), "S5 (G1-3) wird verwendet: Wohnungen und Wände bleiben leer, bis sie dafür berechnet werden");
  assert.equal(oE.appliedDesign("A", "F2-03"), "A is in use for F2-03: Walls is out of date");
  assert.equal(oD.appliedDesign("A", "F2-03"), "A wird für F2-03 verwendet: Wände ist veraltet");
  assert.deepEqual([textsIn(PERF, "en").panel, textsIn(PERF, "de").panel], ["Performance", "Kennwerte"]);
  assert.deepEqual([textsIn(FRAME, "en").projectOpened("Haus A"), textsIn(FRAME, "de").projectOpened("Haus A")], ["Opened Haus A", "Haus A geöffnet"]);
});
