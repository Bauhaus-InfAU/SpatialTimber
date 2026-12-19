// The page's own names the studio agent is given in German (the chat on a German page: the agent answers in German and
// must name a step, a panel, a file of the brief or a measure as the page shows it, never in a German of its own).
// The names whose German lives in stc's tables (criteria, goals, strategies, the groups, the pool, the rooms) the server
// reads there itself; the ones whose German lives in this page's tables are written from those tables, by this test,
// into the server's package (apps/studio/server/src/stc_studio/chat_names_page.json), which the server reads
// (stc_studio.chatnames). Nothing is copied by hand: the test fails when a table here changed and the file did not.
// Write it again with STC_WRITE_FIXTURES=1 set, then run the server's test tests/unit/test_studio_chat_names.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { textsIn } from "@spatialtimber/ui/lang";
import { BRIEF } from "../src/texts/brief";
import { CHAT } from "../src/texts/chat";
import { FRAME } from "../src/texts/frame";
import { OPTIONS } from "../src/texts/options";
import { LINE_IDS, MAIN_IDS, PERF, QUALITY_IDS, fileLineName, lineName } from "../src/texts/performance";
import { NAMES } from "../src/studio/look";
import { SHOWN_TITLES } from "../src/studio/perfView";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "server", "src", "stc_studio", "chat_names_page.json");
type Pairs = Record<string, string>;

/** {kind: {the English the page shows: its German}}; `measureline` {a measures line's id: the German of its title in
 *  the file's list} (the server knows the English title, the standard's file). */
function pageNames(): Record<string, Pairs> {
  const F = [textsIn(FRAME, "en"), textsIn(FRAME, "de")] as const;
  const B = [textsIn(BRIEF, "en"), textsIn(BRIEF, "de")] as const;
  const P = [textsIn(PERF, "en"), textsIn(PERF, "de")] as const;
  const O = [textsIn(OPTIONS, "en"), textsIn(OPTIONS, "de")] as const;
  const C = [textsIn(CHAT, "en"), textsIn(CHAT, "de")] as const;
  const by = <K extends string>(ids: readonly K[], f: (i: 0 | 1, id: K) => string): Pairs => Object.fromEntries(ids.map((id) => [f(0, id), f(1, id)]));
  const step = { ...by(["floor", "apartments", "walls"] as const, (i, id) => F[i].stepName(id)), [F[0].brief]: F[1].brief, [F[0].tabBuilding]: F[1].tabBuilding, [F[0].tabProgramme]: F[1].tabProgramme };
  const names = by(Object.keys(NAMES) as (keyof typeof NAMES)[], (i, k) => C[i].name(NAMES, k));
  const panel = { [B[0].panelTitle]: B[1].panelTitle, [O[0].panel]: O[1].panel, [P[0].panel]: P[1].panel, ...names };
  const shown = by(Object.keys(SHOWN_TITLES), (i, id) => lineName(id, SHOWN_TITLES[id], i ? "de" : "en"));
  return {
    step,
    view: by(["plan", "3d", "variants"] as const, (i, id) => F[i].viewName(id)),
    section: by(["building", "outline", "grid", "cores", "supports"] as const, (i, id) => F[i].sectionName(id)),
    panel,
    file: { ...by(["criteria", "goals", "strategies"], (i, f) => B[i].fileLabel(f)), [P[0].measures]: P[1].measures },
    measureline: Object.fromEntries(LINE_IDS.map((id) => [id, fileLineName(id, "", "de")])),
    measureshown: { ...shown, ...by(MAIN_IDS, (i, id) => P[i].mainName(id)), ...by(QUALITY_IDS, (i, id) => P[i].qualityName(id)) },
  };
}

test("the page's names for the studio agent's German are the ones of the page's tables, and the server's file of them is current", () => {
  const names = pageNames();
  for (const [kind, pairs] of Object.entries(names)) {
    assert.ok(Object.keys(pairs).length, `${kind}: names`);
    for (const [en, de] of Object.entries(pairs)) assert.ok(en && de && typeof de === "string", `${kind} ${en}: a German name`);
  }
  // what the page shows, spot-checked against the tables' own words
  assert.equal(names.step.Floor, "Geschoss");
  assert.equal(names.panel["Design Brief"], textsIn(BRIEF, "de").panelTitle);
  assert.equal(names.measureline["daylight-depth"], "Unbelichtete Fläche", "the file's title, not the row's shown name");
  assert.equal(names.measureshown.Daylight, "Belichtung");
  const doc = { format: "stc-studio-chat-names@1", about: "The page's own names in German for the studio agent, written from the page's text tables by apps/studio/web/tests/agentNames.test.ts (STC_WRITE_FIXTURES=1). Never edit by hand.", lang: "de", names };
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  if (process.env.STC_WRITE_FIXTURES === "1") writeFileSync(OUT, text, "utf8");
  assert.ok(existsSync(OUT), `${OUT} is missing: run this test once with STC_WRITE_FIXTURES=1`);
  assert.deepEqual(JSON.parse(readFileSync(OUT, "utf8")), doc, "chat_names_page.json is not current: a table of the page changed. Run this test once with STC_WRITE_FIXTURES=1, then the server's tests/unit/test_studio_chat_names.py");
});
