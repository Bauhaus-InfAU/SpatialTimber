// The page's German as it is drawn: two or three components of each area that had no German render test (the frame,
// the Design Brief, the tasks, the designs, the canvas, Performance, the site view). Each is rendered with the page set
// to German and read by its words (text, aria-label, title, placeholder): the German is there and the English it
// replaces is not. The words themselves are checked per table in the other german*.test.ts files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, useState } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang } from "@spatialtimber/ui/lang";
import { prepare } from "../src/building/model";
import { DEFAULT_PIPELINE, runButton, stepStates } from "../src/studio/pipeline";
import type { PipeFacts } from "../src/studio/pipeline";
import { DEFAULT_SETTINGS } from "../src/studio/settings";
import { AddressSearch } from "../src/site/AddressSearch";
import { AddMenu } from "../src/site/SelectionBar";
import { CoreMenu } from "../src/ui/CoreMenu";
import { HatchMark } from "../src/ui/HatchMark";
import { JobsPanel } from "../src/ui/JobsPanel";
import { InfoButton } from "../src/ui/MeasureInfo";
import { MixTab } from "../src/ui/MixTab";
import { PerfPanel } from "../src/ui/PerfPanel";
import { PipelineBar } from "../src/ui/PipelineBar";
import { PlanFlags } from "../src/ui/PlanFlags";
import { ResearchSheet } from "../src/ui/ResearchSheet";
import { seedBuilding, useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { SettingsContext } from "../src/ui/useSettings";
import { LOAD } from "./fixtures/load";

const no = () => undefined;

/** The building's state as the page holds it, read once from the hook. */
function building(): Building {
  let last: Building | null = null;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: no, say: no });
    useState(0);
    last = s;
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return last as unknown as Building;
}

/** What a visitor reads or hears of a drawn component: its labels, titles and placeholders, then its text. */
function words(el: ReactNode): string {
  const html = renderToStaticMarkup(createElement(SettingsContext.Provider, { value: DEFAULT_SETTINGS }, el));
  const said = [...html.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g)].map((m) => m[1]);
  return [...said, html.replace(/<[^>]+>/g, " ")].join(" | ").replace(/\s+/g, " ");
}

/** Renders in German and sets the page back to English, also when a check fails. */
function inGerman(run: () => void): void {
  setLang("de");
  try {
    run();
  } finally {
    setLang("en");
  }
}

const has = (w: string, german: string[], english: RegExp, what: string) => {
  for (const g of german) assert.ok(w.includes(g), `${what}: "${g}" in: ${w.slice(0, 600)}`);
  assert.doesNotMatch(w, english, what);
};

test("the frame in German: the steps' bar with its Run button", () => {
  const facts: PipeFacts = {
    subdivision: "S5", needs: null, buildingChange: null, floorByRun: true, firstNow: "k5", inUseKey: "k5", kept: 125,
    apartments: 13, withDesign: 10, filled: true, outlinesMoved: false, takenOut: ["F1-05"], locked: [], empty: [],
    structureRun: true, structureCurrent: false, interiorsChanged: ["F1-05"], supportsChanged: false,
    criteria: { key: "c1", comply: 1711, total: 1711 },
    settings: JSON.parse(JSON.stringify(DEFAULT_PIPELINE)),
    made: {
      floor: { subdivision: "S5", shares: { furnishable: 60, shape: 25, structure: 15, program: 0 }, criteria: "c1", by: "run" },
      apartments: { subdivision: "S5", run: "F1", scope: "empty", criteria: "c1", settings: { ...DEFAULT_PIPELINE.apartments }, by: "run" },
      walls: { subdivision: "S5", run: "R1", tolerance: 5, by: "run" },
    },
  } as PipeFacts;
  inGerman(() => {
    const steps = stepStates(facts, {}, null, null);
    const brief = { ready: true, missing: 0, changed: null, line: "", title: "", onClick: no };
    const w = words(createElement(PipelineBar, { brief, steps, will: {}, preview: "", button: runButton(steps, "end", null, null), stopAfter: "end" as const, onStopAfter: no, onRun: no, onStop: no, open: null, onOpen: no } as never));
    has(w, ["Geschoss", "Wohnungen", "Wände"], /\b(Floor|Apartments|Walls|out of date|Run)\b/, "the bar");
  });
});

test("the Design Brief in German: the Mix tab and the address search", () => {
  const s = building();
  inGerman(() => {
    const mix = words(createElement(MixTab, { s, drawn: { "1r": [33, 35] }, mixOpen: true, onMixOpen: no } as never));
    has(mix, ["Geschosse", "Wohnungen je Kern", "1 Zi.", "gezeichnet: 33,0 m²", "die Zielfläche"], /\b(Storeys|per core|drawn|target|[1-5] rooms?)\b/, "the Mix tab");
    const search = words(createElement(AddressSearch, { addresses: [], onChoose: no }));
    has(search, ["Adresse in Berlin suchen", "Straße und Hausnummer"], /\b(Search|address|street)\b/i, "the address search");
  });
});

test("the tasks in German: the list with its counts, the research sheet", () => {
  const job = (id: string, state: string) => ({ id, kind: "design", title: id, apartments: [{ id: "F1-02", start: "new" }], summary: "", suggested: null, agent: null, state });
  const j = { jobs: [job("J1", "done"), job("J2", "failed"), job("J3", "working"), job("J4", "waiting"), job("J5", "asking")], queue: null, error: null, busy: false, setLimit: no, stop: no };
  inGerman(() => {
    const list = words(createElement(JobsPanel, { j, sheet: null, onOpenSheet: no, open: true, onToggle: no } as never));
    has(list, ["Aufträge", "1 wartet auf Antwort", "1 in Arbeit", "2 beendet", "J5: Auftragsblatt öffnen", "fehlgeschlagen", "abgeschlossen"], /\b(Tasks|waiting|working|ended|failed|done|sheet)\b/, "the tasks");
    const sheet = words(createElement(ResearchSheet, { folder: "F", doc: { kind: "research", id: "N1" }, onClose: no } as never));
    has(sheet, ["Recherche N1", "Schließen (Esc)", "Quellen", "N1 wird gelesen"], /\b(Research|Close|Sources|reading)\b/, "the research sheet");
  });
});

test("the designs in German: the lines of the studio's parts about a plan", () => {
  inGerman(() => {
    const w = words(createElement(PlanFlags, { flags: [{ part: "daylight", words: "x", tone: "bad" }], where: "sheet" }));
    has(w, ["Hinweise der Studio-Bausteine zu diesem Grundriss", "vom Studio-Baustein daylight"], /\b(part|plan|from)\b/, "the plan's flags");
  });
});

test("the canvas in German: the hatch mark and a core's menu", () => {
  const s = building();
  inGerman(() => {
    has(words(createElement(HatchMark, { way: "a" } as never)), ["Schraffur des ersten Kennwerts"], /\b(hatch|measure)\b/i, "the hatch mark");
    const core = s.building.shapes.find((k) => k.kind === "core");
    assert.ok(core, "the seed building has a core");
    const menu = words(createElement(CoreMenu, { s, core, svg: { current: null }, dy: 0, onClose: no, say: no } as never));
    assert.doesNotMatch(menu, /\b(Rotate|Delete|Type|Close|core)\b/, menu.slice(0, 600));
    assert.match(menu, /Kern/, menu.slice(0, 600));
  });
});

test("Performance in German: the panel of a design, the button of a measure's explanation", () => {
  const seed = seedBuilding();
  const s = { building: seed, prepared: prepare(seed), overSpacedIds: new Set<string>(), options: [], scores: new Map(), browsing: null };
  const facts = {
    drawn: { "1r": 4, "2r": 6, "3r": 4, "4r": 4, "5r": 2 },
    goal: seed.types.map((t) => ({ name: t.name, share: t.share })),
    check: { counted: 20, valid: 19, apartments: 20 },
    structure: { stage: "after walls left out", load: LOAD, p99: 0.64, wallM: 778.8, removedM: 182.5, interiorM: 404, current: true },
  };
  inGerman(() => {
    const w = words(createElement(PerfPanel, { step: "building", facts, upToDate: { floor: true, apartments: true, walls: true }, s, shown: null, subdivisions: [], current: "S3", choosing: false, onChoose: no, onOpenSubdivision: no, measures: null, opened: ["general", "fit"] } as never));
    has(w, ["Allgemein", "Variante S3", "Bruttogrundfläche, 3 Geschosse", "Programmerfüllung", "Tragwerk 16 % Ausnutzung im Mittel", "Architektonische Qualität", "Möblierbarkeit", "Belichtung", "6,25 m"], /\b(General|Gross floor area|Program fit|Structure|Architectural quality|Furnishability|Daylight|storeys|average|spot|limit)\b/, "the panel");
    has(words(createElement(InfoButton, { open: false, onToggle: no })), ["So wird gemessen"], /\bmeasured\b/, "the explanation's button");
  });
});

test("the site view in German: the Add menu of the Building step", () => {
  const s = building();
  inGerman(() => {
    has(words(createElement(AddMenu, { s })), ["Hinzufügen"], /\bAdd\b/, "the Add menu");
  });
});
