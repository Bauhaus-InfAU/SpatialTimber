// The Design Brief's leftovers in German (texts/brief2.ts): English reads as before, word for word; German says each
// sentence whole; the logic's words (a tool's line, a version's origin, a project check, the 3D view's menu line and
// storey picker, a criterion's cost word) follow the language shown at the moment they are read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang, textsIn } from "@spatialtimber/ui/src/lang";
import { ProjectChecks } from "../src/ui/ProjectChecks";
import { ToolOpenView, ToolsPart } from "../src/ui/ToolsPart";
import { BRIEF2 } from "../src/texts/brief2";
import { buildContext, chips } from "../src/studio/context";
import { menuLine } from "../src/site/pickRule";
import { storeyPicks } from "../src/site/storeys";
import { COST_WORDS } from "../src/studio/criteria";
import { barProject, noTools, normProjectChecks, servesWords, versionWords } from "../src/studio/ptools";
import { DEFAULT_SETTINGS } from "../src/studio/settings";

const en = textsIn(BRIEF2, "en"), de = textsIn(BRIEF2, "de");
const NAMES = DEFAULT_SETTINGS.names;

const inGerman = (f: () => void) => {
  try {
    setLang("de");
    f();
  } finally {
    setLang("en");
  }
};

test("brief2: English reads as before, word for word", () => {
  assert.equal(en.closeDocuments("Documents"), "Close the Documents");
  assert.equal(en.noResearchYet("task"), "None yet. A research task's report is kept here when the task is done, and so is what the studio agent saves.");
  assert.equal(en.sourcesCount(1), " · 1 source");
  assert.equal(en.sourcesCount(3), " · 3 sources");
  assert.equal(en.attach(true), "attached");
  assert.equal(en.attach(false), "attach");
  assert.equal(en.itsChecks(null), "Its checks");
  assert.equal(en.itsChecks(true), "Its checks: all passed");
  assert.equal(en.itsChecks(false), "Its checks: some failed");
  assert.equal(en.versionLine(2, "added 2026-10-19 10:00 from J3 (card T1)"), "version 2 · added 2026-10-19 10:00 from J3 (card T1)");
  assert.equal(en.versionLine(1, ""), "version 1");
  assert.equal(en.olderLine("bedroom_size@1", ""), "older: bedroom_size@1");
  assert.equal(en.bwAdded(en.bwOutline), "added the outline");
  assert.equal(en.bwMovedOne(true, en.bwCore("Core 1")), "moved Core 1");
  assert.equal(en.bwMovedOne(false, en.bwCore("Core 2")), "resized Core 2");
  assert.equal(en.bwMadeType("Core 1", "twin-lift"), "made Core 1 twin lift");
  assert.equal(en.bwMadeKind("Core 1", false), "made Core 1 an outline");
  assert.equal(en.bwPicked(null), "picked another building");
  assert.equal(en.bwBase(19.24), "set the base to 19.2 m");
  assert.equal(en.bwSupportsDeleted(1), "deleted a support");
  assert.equal(en.bwSupportsAdded(12), "added 12 supports");
  assert.equal(en.bwSupportsMoved(1), "moved a support");
  assert.equal(en.bwStoreys(3, 4), "storeys 3 to 4");
  assert.equal(en.workOn(true, 2, 12), "The outline, 2 cores and 12 supports");
  assert.equal(en.workOn(false, 1, 0), "1 core");
  assert.equal(en.workOn(false, 1, 1), "1 core and 1 support");
  assert.equal(
    en.picked({ address: "Prenzlauer Allee 1", proposed: true, dropped: "", large: null, old: true, oldAddress: null, work: "The outline and 2 cores", design: "v3" }),
    "Prenzlauer Allee 1 picked: the outline starts on the first full grid line inside the roof; Floor, Apartments and Walls start over, v3 stays in Variants. Ctrl+Z brings back the building before (the outline and 2 cores).",
  );
  assert.equal(en.picked({ address: null, proposed: false, dropped: "", large: null, old: false, oldAddress: null, work: null, design: null }), "Building picked: no grid cell fits inside its roof, so the outline stays as it was");
  assert.equal(en.subdivisionsGenerated(12), "12 subdivisions generated");
  assert.equal(en.optionsCount(12), "12 options");
  assert.equal(en.generateFailed("x"), "Generate failed: x");
});

test("brief2: German says each sentence whole", () => {
  assert.equal(de.closeDocuments("Documents"), "Dokumente schließen");
  assert.equal(de.sourcesCount(1), " · 1 Quelle");
  assert.equal(de.sourcesCount(3), " · 3 Quellen");
  assert.equal(de.itsChecks(false), "Seine Prüfungen: einige fehlgeschlagen");
  assert.equal(de.versionLine(2, "hinzugefügt 2026-10-19 10:00 aus J3 (Karte T1)"), "Version 2 · hinzugefügt 2026-10-19 10:00 aus J3 (Karte T1)");
  assert.equal(de.bwMovedOne(true, de.bwCore("Core 1")), "Kern 1 verschoben");
  assert.equal(de.bwAdded(de.bwOutline), "Umriss hinzugefügt");
  assert.equal(de.bwMadeType("Core 1", "twin-lift"), "Kern 1 als gerade Treppe festgelegt");
  assert.equal(de.bwBase(19.24), "Basis auf 19,2 m gesetzt");
  assert.equal(de.bwSupportsDeleted(1), "ein Auflager gelöscht");
  assert.equal(de.bwSupportsAdded(12), "12 Auflager hinzugefügt");
  assert.equal(de.bwStoreys(3, 4), "Geschosse: von 3 auf 4");
  assert.equal(de.workOn(true, 2, 12), "Der Umriss, 2 Kerne und 12 Auflager");
  assert.equal(de.workOn(false, 1, 0), "1 Kern");
  assert.equal(
    de.picked({ address: "Prenzlauer Allee 1", proposed: true, dropped: "", large: null, old: true, oldAddress: null, work: "Der Umriss und 2 Kerne", design: "v3" }),
    "Prenzlauer Allee 1 gewählt: Der Umriss beginnt auf der ersten vollen Rasterlinie innerhalb des Dachs; Geschoss, Wohnungen und Wände beginnen neu, v3 bleibt im Variantenbaum. Strg+Z holt das vorherige Gebäude zurück (der Umriss und 2 Kerne).",
  );
  assert.equal(de.subdivisionsGenerated(1), "1 Aufteilung generiert");
  assert.equal(de.optionsCount(12), "12 Varianten");
  assert.equal(de.projectCheckWords("bedroom_size@1", "not met"), "Werkzeug des Projekts bedroom_size@1: nicht erfüllt");
});

test("brief2: the logic's words follow the language shown", () => {
  const tool = { serves: { file: "criteria" as const, id: "c1", inBrief: true, ticked: false, title: null, text: "Every **bedroom** has at least 8 m²." } };
  const version = { added: "2026-10-19T10:00:00", job: "J3", card: "T1" };
  const line = { dims: [12.5, 20] as [number, number], height: 19.24, inUse: false, count: 2, cadastre: true };
  const raw = [{ tool: "bedroom_size@1", state: "not met" }];

  assert.equal(servesWords(tool, NAMES), "Criteria: Every bedroom has at least 8 m². (not ticked, so not used)");
  assert.equal(versionWords(version), "added 2026-10-19 10:00 from J3 (card T1)");
  assert.equal(versionWords({ added: null, job: null, card: null }), "");
  assert.match(noTools(NAMES), /^None yet\. When a .+'s agent proposes a tool that computes a line of the .+, its card in the chat offers "Add to toolbox"; the tools you add are listed here\.$/);
  assert.equal(normProjectChecks(raw)[0].words, "the project's tool bedroom_size@1: not met");
  assert.equal(normProjectChecks(raw)[0].state, "not met");
  assert.equal(barProject(null, { seq: 4, state: "failed", checks: [], error: null }, 4).error, "the measure worker stopped");
  assert.equal(menuLine(line), "12.50 x 20.00 m · 19.2 m high · 2 buildings selected · no 3D model here: its footprint raised by its storeys (cadastre)");
  assert.equal(menuLine({ ...line, dims: null, count: 1, cadastre: false }), "19.2 m high · Shift-click adds roofs");
  assert.deepEqual(storeyPicks([{ index: 0, floor: 0 }, { index: 1, floor: 1 }], null).map((p) => p.title), ["The closed building", "Storey 2: in full, the ones above lifted away", "Storey 1: in full, the ones above lifted away"]);
  assert.deepEqual([COST_WORDS.stored, COST_WORDS.run, COST_WORDS.build], ["stored", "per run", "to build"]);
  assert.ok("run" in COST_WORDS);

  // the step chip: its label in the language shown, the name sent to the server always the English one it checks
  const stepChips = () => chips({ selection: [], sheet: null, comments: [], excluded: new Set(), attached: new Set(), step: "Floor", subdivision: null });
  assert.equal(stepChips()[0].label, "Floor");

  inGerman(() => {
    assert.equal(stepChips()[0].label, "Geschoss");
    assert.equal(buildContext(null, stepChips()).step, "Floor");
    assert.match(servesWords(tool, NAMES), /: Every bedroom has at least 8 m²\. \(nicht aktiviert, daher nicht verwendet\)$/);
    assert.equal(versionWords(version), "hinzugefügt 2026-10-19 10:00 aus J3 (Karte T1)");
    assert.match(noTools(NAMES), /^Noch keine\. .+„In den Werkzeugkasten“/);
    assert.equal(normProjectChecks(raw)[0].words, "Werkzeug des Projekts bedroom_size@1: nicht erfüllt");
    assert.equal(normProjectChecks(raw)[0].state, "not met");
    assert.equal(barProject(null, { seq: 4, state: "failed", checks: [], error: null }, 4).error, "die Messung wurde abgebrochen");
    assert.equal(menuLine(line), "12,50 x 20,00 m · 19,2 m hoch · 2 Gebäude gewählt · hier kein 3D-Modell: die Grundfläche um ihre Geschosse angehoben (Kataster)");
    assert.equal(storeyPicks([{ index: 0, floor: 0 }], null)[1].title, "Geschoss 1: vollständig, die Geschosse darüber abgehoben");
    assert.deepEqual([COST_WORDS.stored, COST_WORDS.run, COST_WORDS.build], ["gespeichert", "je Durchlauf", "noch zu erstellen"]);
  });
});

test("brief2: the components render German when German is shown", () => {
  const check = { tool: "bedroom_size@1", state: "not met" as const, reason: null, value: null, unit: "", stale: false, words: "x", line: { id: "c1", title: "Bedroom size" } };
  const opened = { explains: null, checks: [{ id: "a", title: "A", ok: false, detail: "" }], ok: false, script: null };
  const enChecks = renderToStaticMarkup(createElement(ProjectChecks, { checks: [check], error: "boom", where: "sheet" }));
  assert.match(enChecks, /aria-label="Checks by the project&#x27;s tools"/);
  assert.match(enChecks, /the project&#x27;s tools could not be run: boom/);
  inGerman(() => {
    const deChecks = renderToStaticMarkup(createElement(ProjectChecks, { checks: [check], error: "boom", where: "sheet" }));
    assert.match(deChecks, /aria-label="Prüfungen durch die Werkzeuge des Projekts"/);
    assert.match(deChecks, /title="die Zeile „Bedroom size“ der Kriterien"/);
    assert.match(deChecks, /die Werkzeuge des Projekts konnten nicht ausgeführt werden: boom/);
    const deTool = renderToStaticMarkup(createElement(ToolOpenView, { o: opened, tag: "bedroom_size@1" }));
    assert.match(deTool, /Was es tut/);
    assert.match(deTool, /Zu dieser Version wurde keine Erklärung gespeichert\./);
    assert.match(deTool, /Seine Prüfungen: einige fehlgeschlagen/);
    assert.match(deTool, /fehlgeschlagen<\/span>A/);
    assert.match(deTool, /Das Skript konnte nicht gelesen werden\./);
    const deParts = renderToStaticMarkup(createElement(ToolsPart, { folder: "f", tools: [] }));
    assert.match(deParts, /Werkzeuge dieses Projekts/);
    assert.match(deParts, /Noch keine\./);
  });
});
