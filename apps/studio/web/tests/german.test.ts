// The German version of the page: what is done stays done.
//
// 1. Every text table of src/texts has its German (ui rule 27). The tables are found by reading the folder, so an
//    area that adds its file is checked without a line changed here.
// 2. DONE lists the source files whose English has moved into the tables: none of them carries a text a visitor reads
//    as a literal (tools/germanScan.ts says how that is read, and what it cannot see). THE LIST ONLY GROWS: a file
//    comes off it only when the file itself goes.
// 3. English is the source and reads as before; German says each sentence whole.
// 4. A sentence of the server is said from stc's tables by its code, and stays English where it has none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { missingGerman, setLang, textsIn } from "@spatialtimber/ui/lang";
import type { TextTable } from "@spatialtimber/ui/lang";
import { SRC, readsAsWords, scanFile, scanSource } from "../tools/germanScan";
import { COMMON } from "../src/texts/common";
import { FRAME } from "../src/texts/frame";
import { said, saidError, setServerTables } from "../src/texts/server";
import type { Code } from "../src/texts/server";
import { briefState, briefWords, needsOf, needsTitle } from "../src/studio/briefButton";
import { PIPE_NAME, SOURCE_WORDS, decidedBy, timeOf } from "../src/studio/pipeline";
import { VIEWS } from "../src/studio/steps";
import { START_OVER_ASK, startOverAsk } from "../src/studio/startOver";
import { BRIEF } from "../src/texts/brief";
import { LIMIT_WORDS, limitWords } from "../src/building/outlineCheck";
import { TOO_LARGE_NEEDS, tooLargeNeeds } from "../src/site/precheck";

/** The source files that are done, as paths from src. It only grows (see above). */
export const DONE: readonly string[] = [
  // merge 5: the page frame
  "api.ts",
  "studio/briefButton.ts",
  "studio/pipeline.ts",
  "studio/startOver.ts",
  "ui/Header.tsx",
  "ui/PipelineBar.tsx",
  "ui/ProjectDialog.tsx",
  "ui/Root.tsx",
  "ui/usePipeline.ts",
  "ui/useProject.ts",
  // merge 7: the canvas of the plan view
  "parts/structureLayer.ts",
  "studio/aptLabel.ts",
  "studio/buildingLayers.ts",
  "studio/canvasDraw.ts",
  "studio/coreMenu.ts",
  "studio/daylight.ts",
  "studio/dims.ts",
  "studio/floorView.ts",
  "studio/sketch.ts",
  "studio/supportsMid.ts",
  "studio/windowFlags.ts",
  "ui/BuildingCanvas.tsx",
  "ui/CoreMenu.tsx",
  "ui/DaylightLayer.tsx",
  "ui/DesignCanvas.tsx",
  "ui/FloorPicker.tsx",
  "ui/FullScreen.tsx",
  "ui/HatchMark.tsx",
  "ui/LayerOverlay.tsx",
  "ui/SketchLayer.tsx",
  "ui/WindowsLayer.tsx",
  "ui/useCanvasData.ts",
  "ui/useCanvasNav.ts",
  // merge 7: the Options panel
  "building/ranking.ts",
  "studio/options.ts",
  "ui/OptionsPanel.tsx",
  // merge 7: the step cards and the run's stages
  "studio/floorKept.ts",
  "studio/floorTrial.ts",
  "studio/live.ts",
  "studio/placeScope.ts",
  "studio/runStage.ts",
  "studio/scoringLive.ts",
  "studio/steps.ts",
  "ui/CriteriaMix.tsx",
  "ui/MixBar.tsx",
  "ui/StepCard.tsx",
  "ui/StepPanel.tsx",
  "ui/useRun.ts",
  // merge 7: the Performance panel
  "studio/measureLook.ts",
  "studio/perf.ts",
  "studio/perfBrush.ts",
  "studio/perfHist.ts",
  "studio/perfKnown.ts",
  "studio/perfMark.ts",
  "studio/perfOverlay.ts",
  "studio/perfPanel.ts",
  "studio/perfRange.ts",
  "studio/perfStrip.ts",
  "studio/perfView.ts",
  "ui/MeasureInfo.tsx",
  "ui/MeasureMarks.tsx",
  "ui/MeasurePaint.tsx",
  "ui/PerfLayer.tsx",
  "ui/PerfPanel.tsx",
  // merge 7: the compliance marks on the plan
  "studio/complyMarks.ts",
  "ui/ComplyLayer.tsx",
  // merge 7: the 3D and site view
  "site/GroundMap.tsx",
  "site/RoofGuide.tsx",
  "site/SelectionBar.tsx",
  "site/SiteLayer.tsx",
  "site/SiteScene.tsx",
  "site/crowns.ts",
  "site/extension3d/Extension3D.tsx",
  "site/extension3d/hover.ts",
  "site/ground3d.ts",
  "site/look3d.ts",
  "site/storeyAsk.ts",
  "site/stream.ts",
  // merge 6: the Design Brief
  "brief/model.ts",
  "building/model.ts",
  "building/outlineCheck.ts",
  "site/AddressSearch.tsx",
  "site/chain.ts",
  "site/cores.ts",
  "site/cut.ts",
  "site/mapData.ts",
  "site/precheck.ts",
  "studio/stages.ts",
  "studio/stepStates.ts",
  "ui/BriefPanel.tsx",
  "ui/BuildingTab.tsx",
  "ui/CheckBadge.tsx",
  "ui/DesignBrief.tsx",
  "ui/MixTab.tsx",
  "ui/useBrief.ts",
  // merge 8: jobs and proposals
  "studio/jobs.ts",
  "studio/sheet.ts",
  "studio/wallsProposal.ts",
  "ui/JobSheet.tsx",
  "ui/JobsPanel.tsx",
  "ui/PictureZoom.tsx",
  "ui/ResearchSheet.tsx",
  "ui/SheetAttempts.tsx",
  "ui/SheetPictures.tsx",
  "ui/SheetTask.tsx",
  "ui/WallsCard.tsx",
  "ui/WallsProposalLayer.tsx",
  "ui/useJobs.ts",
  "ui/useSheet.ts",
  // merge 8: designs and archive cards
  "design/model.ts",
  "studio/apartment.ts",
  "studio/aptMarks.ts",
  "studio/archive.ts",
  "studio/layoutSource.ts",
  "studio/plan2.ts",
  "ui/ArchiveAdd.tsx",
  "ui/ArchiveCards.tsx",
  "ui/NumbersPanel.tsx",
  "ui/PartCard.tsx",
  "ui/PlanFlags.tsx",
  "ui/PlanTabs.tsx",
  "ui/useAptActions.ts",
  // merge 8: the tree of variants
  "studio/tree.ts",
  "studio/variantRecord.ts",
  "ui/TreeView.tsx",
  "ui/VariantPreview.tsx",
  "ui/useTree.ts",
  // merge 8: the plan editor
  "editor/Shell.tsx",
  "editor/main.tsx",
  "studio/editor/cells.ts",
  "studio/editor/chain.ts",
  "studio/editor/check.ts",
  "studio/editor/cut.ts",
  "studio/editor/doors.ts",
  "studio/editor/floor.ts",
  "studio/editor/furniture.ts",
  "studio/editor/gestures.ts",
  "studio/editor/grid.ts",
  "studio/editor/history.ts",
  "studio/editor/move.ts",
  "studio/editor/ops.ts",
  "studio/editor/outside.ts",
  "studio/editor/plan.ts",
  "studio/editor/refurnish.ts",
  "studio/editor/roommove.ts",
  "studio/editor/rooms.ts",
  "studio/editor/segments.ts",
  "studio/editor/walls.ts",
  "studio/nameTag.ts",
  "studio/outlines.ts",
  "studio/undo.ts",
  "ui/NameTag.tsx",
  "ui/editor/Chips.tsx",
  "ui/editor/EditCard.tsx",
  "ui/editor/EditorLayer.tsx",
  "ui/editor/FloorLevel.tsx",
  "ui/editor/OriginChip.tsx",
  "ui/editor/PlanSvg.tsx",
  "ui/editor/entranceArrow.ts",
  "ui/useOutlineEdit.ts",
  "ui/useStudioUndo.ts",
  // merge 9: the chat (the talk bar, the history, the cards under a reply, the documents of a message)
  "studio/chat.ts",
  "studio/compliance.ts",
  "studio/context.ts",
  "studio/documents.ts",
  "studio/panel.ts",
  "studio/sendDraft.ts",
  "studio/settings.ts",
  "studio/talkBar.ts",
  "studio/toolcard.ts",
  "studio/uiCommands.ts",
  "ui/ChangeCards.tsx",
  "ui/Chat.tsx",
  "ui/ComplianceCard.tsx",
  "ui/SettingsLine.tsx",
  "ui/TaskPill.tsx",
  "ui/ToolCard.tsx",
  "ui/UiLines.tsx",
  "ui/useComplyOverlay.ts",
  // merge 9, part B: the Design Brief's leftovers (the Documents panel, the project's tools, the undo note of the
  // building, picking a building in the city, the 3D view's menu line and storey picker, what Generate says)
  "site/apply.ts",
  "site/pickRule.ts",
  "site/sites.ts",
  "site/storeys.ts",
  "site/tools.ts",
  "studio/buildingWords.ts",
  "studio/criteria.ts",
  "studio/ptools.ts",
  "ui/DocumentsPanel.tsx",
  "ui/ProjectChecks.tsx",
  "ui/ToolsPart.tsx",
  "ui/useBuilding.ts",
  // merge 10: How it works and the studio's links, the page's own lines in App, the words of the logic that several
  // areas show (a subdivision's key, an anchor's place, the windows' places and refusals). Not here, on purpose:
  // studio/ribbon.ts and ui/StepBar.tsx (the page draws neither the old step bar nor its Brief button any more: only
  // `canvasStep`, `BriefMark` and a type are read; their English is dead code), and studio/changeCommands.ts.
  "how.tsx",
  "howExample.ts",
  "howFigures.tsx",
  "links.ts",
  "studio/anchor.ts",
  "studio/look.ts",
  "studio/project.ts",
  "studio/registries.ts",
  "studio/windows.ts",
  "ui/App.tsx",
  // the design report: its view, its sheets, the page its PDF is printed from
  "report/PrintPage.tsx",
  "report/ReportView.tsx",
  "report/Sheets.tsx",
  "report/SitePlan.tsx",
  "report/StoreyPlan.tsx",
  "report/dims.ts",
  "report/keep.ts",
  "report/labels.ts",
  "report/light.tsx",
  "report/model.ts",
  "report/parts.tsx",
  "report/pdf.ts",
  "report/siteGeo.ts",
  "report/size.ts",
  "report/useSiteData.ts",
];

const isTable = (v: unknown): v is TextTable =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0 && Object.values(v).every((e) => Array.isArray(e) && e.length === 2 && (typeof e[0] === "string" || typeof e[0] === "function"));

test("every text table of the page has its German", async () => {
  const dir = path.join(SRC, "texts");
  let tables = 0;
  for (const f of readdirSync(dir).filter((x) => /\.tsx?$/.test(x)).sort()) {
    const mod = (await import(pathToFileURL(path.join(dir, f)).href)) as Record<string, unknown>;
    for (const [name, v] of Object.entries(mod)) {
      if (!isTable(v)) continue;
      tables++;
      assert.deepEqual(missingGerman(v), [], `${f}: ${name} lacks German`);
      for (const [k, [en, de]] of Object.entries(v)) assert.equal(typeof de, typeof en, `${f}: ${name}.${k} is a ${typeof en} in English and a ${typeof de} in German`);
    }
  }
  assert.ok(tables >= 2, "the tables of src/texts were not found");
});

test("the files that are done carry no English of their own", () => {
  assert.equal(new Set(DONE).size, DONE.length, "a file is listed twice");
  for (const f of DONE) {
    const file = path.join(SRC, f);
    assert.ok(existsSync(file), `${f} is listed as done and is not there`);
    assert.deepEqual(scanFile(file).map((x) => `${f}:${x.line} ${x.rule}: ${x.text}`), []);
  }
});

test("the scan finds a text a visitor reads, and nothing in ids, classes and marked lines", () => {
  const finds = (code: string) => scanSource(code).map((x) => `${x.rule}: ${x.text}`);
  assert.deepEqual(finds(`const a = <b title="Open a project">New project</b>;`), ["attr: Open a project", "text: New project"]);
  assert.deepEqual(finds("const a = <b title={`${n} locked`} aria-label={on ? \"Stop\" : t.run}>{busy ? \"Working ...\" : t.start}</b>;"), ["attr: ${}locked", "attr: Stop", "child: Working ..."]);
  assert.deepEqual(finds(`const line = made ? done : "not made yet";`), ["words: not made yet"]);
  assert.deepEqual(finds("const line = `${n} of ${all} placed`;"), []);      // a limit: no two plain words side by side
  assert.deepEqual(finds("const line = `waits for ${step}`;"), ["words: waits for${}"]);
  assert.deepEqual(finds(`const a = <div className="sd-dialog st-card" data-run="lit" key="a b">{t.x}{" · "}{n === 1 ? "" : "s"}</div>;`), []);
  assert.deepEqual(finds(`const cls = \`sn-pst sb-step k-\${s.state}\`; const d = "M5 12h14 a2 2"; type K = "not made yet"; throw new Error("the answer has no id");`), []);
  assert.deepEqual(finds(`const MARK = "reading the project";   // not-text: a mark`), []);
  assert.deepEqual(finds(`const one = "Stop";`), []);      // a limit: one word outside JSX is not found
  assert.ok(readsAsWords("every step is current") && !readsAsWords("sb-step k-done") && !readsAsWords("Stop"));
});

test("English reads as before; German says the sentence whole", () => {
  const en = textsIn(FRAME, "en"), de = textsIn(FRAME, "de");
  assert.equal(textsIn(COMMON, "en").cancel, "Cancel");
  assert.equal(textsIn(COMMON, "de").cancel, "Abbrechen");
  assert.equal(en.stepName("floor"), "Floor");
  assert.equal(de.stepName("apartments"), "Wohnungen");
  assert.equal(en.runSteps(2), "Run 2 steps");
  assert.equal(de.runSteps(1), "1 Schritt berechnen");
  assert.equal(en.whyCriteriaCount(2136, 12500), "the criteria changed (2,136 of 12,500 archive interiors comply)");
  assert.equal(de.whyCriteriaCount(2136, 12500), "Kriterien geändert (Archiv: bei 2136 von 12.500 erfüllt)");
  assert.equal(en.timeMinutes(1, 2.5), "about 1 to 2.5 minutes");
  assert.equal(de.timeMinutes(1, 2.5), "etwa 1 bis 2,5 Minuten");
  assert.equal(en.needsSections(["outline", "supports"]), "needs the outline and the supports");
  assert.equal(de.needsSections(["outline", "supports"]), "braucht den Umriss und die Auflager");
  assert.equal(en.preview(["Apartments (3 of 13 apartments: F1-05)", "Walls"], " Floor stays (S5).", "about 25 to 70 s"), "Will run: Apartments (3 of 13 apartments: F1-05), then Walls. Floor stays (S5). About 25 to 70 s.");
  assert.equal(de.preview(["Wohnungen (3 von 13 Wohnungen: F1-05)", "Wände"], de.floorStays("S5"), de.timeSeconds(25, 70)), "Berechnet wird: Wohnungen (3 von 13 Wohnungen: F1-05), dann Wände. Geschoss bleibt (S5). Etwa 25 bis 70 s.");
  assert.equal(en.decidedBy("Furnishable", 4.62, "S6"), "decided by Furnishable (+4.6 points over S6)");
  assert.equal(de.decidedBy("Möblierbarkeit", 0.04, "S6"), "entschieden durch Möblierbarkeit (+0,04 Punkte vor S6)");
  assert.equal(START_OVER_ASK, "This project closes and stays saved in its folder; the studio goes back to its start and the undo history is cleared.");
  // the tools' public names stay English in German
  assert.equal(de.sourceName("generated"), "Layout Generator");
});

test("the logic's words follow the language shown at the moment they are read", () => {
  const items = (done: string[]) => (["building", "outline", "grid", "cores", "supports"] as const).map((id) => ({ id, done: done.includes(id) })) as never;
  const state = briefState(items(["building", "grid"]), true);
  try {
    assert.deepEqual([PIPE_NAME.floor, VIEWS[2].name, SOURCE_WORDS.archive.name, timeOf(["walls"])], ["Floor", "Variants", "Archive as drawn", "about 2 to 7 s"]);
    assert.equal(needsTitle(needsOf(state)!), "needs the outline, the cores and the supports: Brief, Building");
    assert.equal(briefWords(state, null).line, "3 missing");
    assert.equal(briefWords(state, null).title, "The brief is not ready: the outline, the cores and the supports are missing. Click: open the brief on its Building tab.");
    setLang("de");
    assert.deepEqual([PIPE_NAME.floor, VIEWS[2].name, SOURCE_WORDS.archive.name, timeOf(["walls"])], ["Geschoss", "Variantenbaum", "Archiv wie gezeichnet", "etwa 2 bis 7 s"]);
    assert.equal(needsTitle(needsOf(state)!), "braucht den Umriss, die Kerne und die Auflager: Vorgaben, Gebäude");
    assert.equal(briefWords(state, null).line, "3 fehlen");
    assert.equal(briefWords(state, { version: "B2", from: "B1" }).title, "Die Vorgaben sind unvollständig: Es fehlen der Umriss, die Kerne und die Auflager. Gebäude B2 wurde gegenüber B1 geändert; der Entwurf verwendet es erst, wenn Geschoss erneut berechnet wird. Klick: Vorgaben im Abschnitt Gebäude öffnen.");
    assert.equal(startOverAsk().startsWith("Dieses Projekt wird geschlossen"), true);
    const points = new Map([["S5", { total: 80, parts: { furnishable: 50 } }], ["S6", { total: 75, parts: { furnishable: 45.4 } }]]) as never;
    assert.match(decidedBy(points, ["S5", "S6"])!.words, /^entschieden durch .+ \(\+4,6 Punkte vor S6\)$/);
  } finally {
    setLang("en");
  }
  assert.equal(PIPE_NAME.walls, "Walls");
});

test("the Design Brief: its English constants stay English, its words follow the language shown", () => {
  const en = textsIn(BRIEF, "en"), de = textsIn(BRIEF, "de");
  assert.deepEqual([en.panelTitle, en.programme, en.onOf(2, 5), en.coresNoRoom(1)], ["Design Brief", "Programme", "2 of 5 on", "1 core found no room"]);
  assert.deepEqual([de.panelTitle, de.programme, de.onOf(2, 5), de.coresNoRoom(2)], ["Entwurfsvorgaben", "Programm", "2 von 5 aktiv", "2 Kerne fanden keinen Platz"]);
  assert.deepEqual([en.onOfShort(3, 4), de.onOfShort(3, 4)], ["3 of 4 on", "3/4 aktiv"]);
  assert.equal(limitWords(), LIMIT_WORDS);
  assert.equal(tooLargeNeeds(), TOO_LARGE_NEEDS);
  try {
    setLang("de");
    assert.match(limitWords(), /^höchstens \d+,\d\d x \d+,\d\d m$/);
    assert.match(LIMIT_WORDS, /^at most \d+\.\d\d x \d+\.\d\d m$/);
    assert.notEqual(tooLargeNeeds(), TOO_LARGE_NEEDS);
  } finally {
    setLang("en");
  }
});

test("a sentence of the server is said from stc's tables by its code, and stays English where it has none", () => {
  const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  const en = stc("en"), de = stc("de");
  const code = "refuse.no_subdivision.id";
  assert.ok(en.sentences[code] && de.sentences[code], "stc's tables have changed: pick another code for this test");
  const text = en.sentences[code].replace("{sid}", "S3");
  const c = { text, code, params: { sid: "S3" } };
  // before the tables are in, and in English: the English as sent
  assert.equal(said(text, c, "de"), text);
  setServerTables({ lang: "de", sentences: de.sentences, names: { ...en.names, ...de.names } });
  assert.equal(said(text, c, "en"), text);
  assert.equal(said(text, c, "de"), de.sentences[code].replace("{sid}", "S3"));
  assert.equal(said(text, { text, code: null, params: {} }, "de"), text, "no code: English");
  assert.equal(said(text, { text, code: "no.such.code", params: {} }, "de"), text, "a code without German: English");
  assert.equal(said(null, c, "de"), "");
  assert.equal(said(text, null, "de"), text);
  // X_codes: a sentence joined from several is German only when every part is
  const two = [c, { ...c, params: { sid: "S4" }, text: text.replace("S3", "S4") }];
  const joined = two.map((x) => x.text).join("; ");
  assert.equal(said(joined, two, "de"), two.map((x) => de.sentences[code].replace("{sid}", String(x.params.sid))).join("; "));
  assert.equal(said(joined, [c, { text: "something else", code: null }], "de"), joined);
  assert.equal(said(joined, [], "de"), joined);
  // a headline's parts (the Shafts line of the panel) are joined with " · "
  const head: Code[] = [
    { text: "10 shafts for 14 apartments", code: "shafts.head.building", params: { n: 10, a: 14 } },
    { text: "22 if every apartment had its own", code: "shafts.head.own_all", params: { n: 22 } },
    { text: "optimal", code: "shafts.head.optimal", params: {} },
  ];
  const headline = head.map((x) => x?.text).join(" · ");
  assert.equal(said(headline, head, "de", " · "), "10 Schächte für 14 Wohnungen · 22, wenn jede Wohnung eigene Schächte hätte · optimal");
  assert.equal(said(headline, head, "en", " · "), headline);
  // a refused call: the answer's error_code beside its error
  const refused = Object.assign(new Error(text), { status: 400, data: { error: text, error_code: c } });
  assert.equal(saidError(refused, "de"), de.sentences[code].replace("{sid}", "S3"));
  assert.equal(saidError(refused, "en"), text);
  assert.equal(saidError(new Error("Failed to fetch"), "de"), "Failed to fetch");
});

// the chat's own tests of its German (run with this file, so the list of test files in package.json stays as it is)
import "./germanChat.test";
import "./germanBrief2.test";
import "./germanHow.test";
import "./germanShared.test";
import "./germanRender.test";
