// The German of the words several areas show (texts/shared.ts) and of the page's own lines in App (merge 10): a
// subdivision's key, an anchor's place, where a window lies and why a windows step is refused. English reads as before
// (the windows' refusals stay the server's very words: tests/windows.test.ts checks them against the golden file).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { SHARED } from "../src/texts/shared";
import { FRAME } from "../src/texts/frame";
import { OPTIONS } from "../src/texts/options";
import { PERF, lineName } from "../src/texts/performance";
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
  assert.equal(oD.appliedFloor("S5", "G1-3"), "S5 (G1-3) wird verwendet: Die Schritte Wohnungen und Wände bleiben leer, bis sie dafür berechnet werden");
  assert.equal(oE.appliedDesign("A", "F2-03"), "A is in use for F2-03, which is now locked: Walls is out of date");
  assert.equal(oD.appliedDesign("A", "F2-03"), "A ist in F2-03 eingesetzt, die Wohnung ist jetzt gesperrt: Der Schritt Wände ist veraltet");
  assert.deepEqual([textsIn(PERF, "en").panel, textsIn(PERF, "de").panel], ["Performance", "Kennwerte"]);
  assert.deepEqual([textsIn(FRAME, "en").projectOpened("Haus A"), textsIn(FRAME, "de").projectOpened("Haus A")], ["Opened Haus A", "Haus A geöffnet"]);
});

/** Every German string of the tables, with its file; a sentence with a value by the text of its function. */
async function allGerman(): Promise<string[]> {
  const dir = fileURLToPath(new URL("../src/texts/", import.meta.url));
  const german: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
    const mod = (await import(pathToFileURL(path.join(dir, f)).href)) as Record<string, unknown>;
    for (const v of Object.values(mod)) {
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      for (const e of Object.values(v as Record<string, unknown>)) if (Array.isArray(e) && e.length === 2) german.push(f + ": " + String(e[1]));
    }
  }
  assert.ok(german.length > 2000);
  return german;
}

test("the glossary review of merges 7 to 9: one word for each thing in every table", async () => {
  const german = await allGerman();
  const gone = [
    "Mixtreue", "nicht beurteilt", "Kriterienprüfung", "nahezu gleicher Grundriss", "Farbverlauf", "Farbrampe", "Wandkette", "Linienzug", "Wiederherstellen",
    "Bereich Kennwerte", "Bereich Varianten", "Entwurfsblatt", "Seitlich spiegeln", "Neu begonnen", "ist markiert", "Ctrl+",
  ];
  for (const w of gone) assert.deepEqual(german.filter((g) => g.includes(w)).map((g) => g.slice(0, 140)), [], w);
  const dT = (await import("../src/texts/tree")).TREE, dE = (await import("../src/texts/editor")).EDITOR, dO = (await import("../src/texts/editorOps")).EDITOR_OPS;
  const dD = (await import("../src/texts/designs")).DESIGNS, dC = (await import("../src/texts/chat")).CHAT, dB = (await import("../src/texts/brief2")).BRIEF2, dY = (await import("../src/texts/comply")).COMPLY;
  const de = <T extends Parameters<typeof textsIn>[0]>(t: T) => textsIn(t, "de");
  assert.equal(de(dT).programFit, "Programmerfüllung");
  assert.equal(de(PERF).fit, "Programmerfüllung");
  assert.deepEqual([de(dD).notJudged, de(PERF).notJudged, de(dO).notJudged], ["nicht bewertet", "nicht bewertet", "Nicht bewertet"]);
  assert.deepEqual([de(dY).layer, de(dC).complianceHead("MBO")], ["Regelprüfung", "Regelprüfung · MBO"]);
  assert.equal(de(dD).addAnyway, "trotzdem hinzufügen, als nahezu gleicher Entwurf verknüpft");
  assert.equal(de(dT).oneTicked("S3"), "S3 ist ausgewählt: Wählen Sie eine zweite aus, um beide zu vergleichen.");
  assert.equal(de(dT).untick("S3"), "Auswahl von S3 aufheben");
  assert.equal(de(dE).hinge("die Tür", "links"), "Bandseite wechseln: die Tür (F; jetzt links)");
  assert.equal(de(dE).flipPiece, "Horizontal spiegeln (F; Umschalt+F vertikal)");
  assert.equal(de(dE).programPlaces("Schlafzimmer 2"), "Automatisch möblieren: Schlafzimmer 2");
  assert.deepEqual([de(dE).undoKey, de(dE).redoKey], ["Rückgängig (Strg+Z)", "Wiederholen (Strg+Umschalt+Z oder Strg+Y)"]);
  assert.equal(de(dO).chainNot("Türen"), "ein Wandzug zeichnet Wände oder Raumgrenzen, nicht Türen");
  assert.equal(de(dB).bwStoreys(3, 4), "Geschosse: von 3 auf 4");
  assert.equal(de(dC).uiNoAnswer, "die Seitenleiste Kennwerte hat nicht rechtzeitig geantwortet");
  assert.equal(de(FRAME).startedOver, "Zurückgesetzt");
  assert.equal(de(dE).stops("zu schmal"), "Halt: zu schmal");      // why a drag ends there, not where it snaps
});

test("the wording review of merge 10b: the words it replaced are gone from every table", async () => {
  const german = await allGerman();
  const gone = [
    // A: How it works
    "riegelförmig",
    // B: one wording each. A wall that is out "entfällt" (the action is "herausnehmen"), Apply is "übernehmen", add is
    // "hinzufügen", n/a is "entfällt", a control that shows something says "anzeigen"
    "Wandabschnitten heraus", "Wandabschnitte heraus", "Wände heraus:", "m Wand heraus", "angewendet", "anwenden", "Ergänzen", "im Archiv ergänz", "ergänzt werden", "ergänzbar",
    "aufgenommen", "k. A.", "keine Auswahl ${", "eine Auswahl oder", "Ihre Bearbeitung von", "Ihre Bearbeitung,", "Baum zeigen", "Grundriss zeigen", "Zeichenfläche zeigen",
  ];
  for (const w of gone) assert.deepEqual(german.filter((g) => g.includes(w)).map((g) => g.slice(0, 140)), [], w);
  const de = <T extends Parameters<typeof textsIn>[0]>(t: T) => textsIn(t, "de");
  const dH = (await import("../src/texts/how")).HOW;
  // A: a building that stands is "Standsicherheit"; a slab-like building is "zeilenförmig"; a proof stays a proof
  assert.equal(de(dH).limSlab, "Nur zeilenförmige Gebäude");
  assert.match(de(dH).s5Step6, /Schächten \(50 %\) und Standsicherheit \(50 %\)/);
  assert.deepEqual([de(dH).pipeline, de(dH).limProof], ["Entwurfsablauf", "Kein Standsicherheitsnachweis"]);
  // B: the word pairs
  const dD = (await import("../src/texts/designs")).DESIGNS, dC = (await import("../src/texts/chat")).CHAT, dJ = (await import("../src/texts/jobs")).JOBS, dE = (await import("../src/texts/editor")).EDITOR;
  const dK = (await import("../src/texts/canvas")).CANVAS, dB = (await import("../src/texts/brief")).BRIEF, dT = (await import("../src/texts/tree")).TREE;
  assert.deepEqual([de(STEPS).piecesOutLine(30, 74), de(STEPS).piecesOutHead, de(STEPS).wallsOutHead, de(STEPS).wallsTakenOut], ["30 von 74 Wandabschnitten entfallen", "Wandabschnitte entfallen", "Wände entfallen", "Wände herausgenommen"]);
  assert.deepEqual([de(PERF).wallsOutUnit, de(STEPS).wallsDoes], ["Wände entfallen", "nimmt die Wände heraus, die nicht tragen müssen"]);
  assert.deepEqual([lineName("daylight-depth", "x", "de"), lineName("hall-daylight", "x", "de"), lineName("wet-rooms-outside-wall", "x", "de")], ["Belichtung", "Belichtung des Flurs", "Belichtung von Bädern und WCs"]);
  assert.deepEqual([de(dK).daylight, de(dK).daylightTool], ["Tageslicht", "Tageslicht"]);      // on the canvas it is daylight
  assert.deepEqual([de(dD).apply, de(dD).applyingFixes, de(dD).fixesApplied, de(dD).askFix], ["Übernehmen", "Korrekturen werden übernommen ...", "Die Korrekturen sind übernommen.", "Diese Korrekturen in das Archiv übernehmen?"]);
  assert.deepEqual([de(dD).add, de(dD).addToArchive, de(dD).addAnyway, de(dB).add, de(dC).addToToolbox], ["Hinzufügen", "Zum Archiv hinzufügen", "trotzdem hinzufügen, als nahezu gleicher Entwurf verknüpft", "Hinzufügen", "Zum Werkzeugkasten hinzufügen"]);
  assert.deepEqual([de(OPTIONS).notAvailable, de(PERF).notApplicableShort], ["entfällt", "entfällt"]);
  assert.deepEqual([de(dJ).noOption("D"), de(dJ).chooseOrWrite], ["Es gibt keine Variante D.", "Wählen Sie eine Variante oder schreiben Sie Ihre Antwort."]);
  assert.deepEqual([de(dC).showOnPlan, de(dC).scriptToggle(false), de(dE).showNotes, de(dJ).showOnCanvas, de(dK).showAccepted, de(dT).show("S3")], ["Im Grundriss anzeigen", "Skript anzeigen", "Hinweise anzeigen", "Auf der Zeichenfläche anzeigen", "übernommenen anzeigen", "S3 neben dem Baum anzeigen"]);
  assert.deepEqual([de(dJ).yourEdit, de(OPTIONS).yourEdit, de(dD).editFromRoom, de(dD).editOf("J7-A")], ["Von Hand bearbeitet", "von Hand bearbeitet", "Von Hand bearbeitet, aus einem Raum", "J7-A, von Hand bearbeitet"]);
  assert.deepEqual([de(dB).differs, de(dD).differs, de(dJ).nDiffer(2)], ["abweichend", "abweichend", "2 abweichend"]);
  // the two that stay as they are: the button stops, a tool mode ends
  assert.equal(textsIn((await import("../src/texts/common")).COMMON, "de").stop, "Stopp");
});
