// The report's sheets drawn to markup from a small made-up project (src/report/Sheets.tsx), in both languages and in every
// state the project can be in; and how the view, the print page and the print style hang together in the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PROJECT } from "@spatialtimber/ui";
import { Sheets, creditOf, miniFit, placeOf } from "../src/report/Sheets";
import { storeyScale } from "../src/report/StoreyPlan";
import { factsOf, sheetsOf } from "../src/report/model";
import type { ReportInput } from "../src/report/model";
import type { SiteState } from "../src/report/useSiteData";
import { reportFileUrl } from "../src/studio/urls";
import { VIEWS, sceneHidden } from "../src/studio/steps";
import { L_SHAPE, RECT, blank, project } from "./fixtures/reportProject";

const SITE = { id: "berlin-demonstrator", buildings: ["own"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 10.7, northDeg: 18, setback: "first-grid-line", roof: [RECT], address: "Teststraße 1 to 3" };
const onSite = (x: Partial<ReportInput> = {}) => { const p = project(x); return { ...p, building: { ...p.building, site: SITE } } as ReportInput; };
const map = (x: object = {}): SiteState => ({ state: "ready", area: { source: "lod2", x: 0, z: 0, r: 100, ground: 0, hit: null, licence: "Geodata (c) City", buildings: [{ id: "n", p: [[[30, 9, 0], [40, 9, 0], [40, 9, 8], [30, 9, 8]], [[30, 0, 0], [40, 0, 0], [40, 9, 0], [30, 9, 0]]] }] },
  ground: { licence: "Geodata (c) City; trees (c) Forest", bld: [], parE: [], parL: [], strN: [["Teststraße", 0, 250, 0]], tr: [[0, -200, 60]], sb_fahrbahn: [], sb_gehweg: [], sb_radweg: [], sb_parkflaeche: [], sb_gruenflaeche: [], sb_gleiskoerper: [] }, addresses: [{ a: "", s: "Teststraße", n: "5", x: 35, z: 4, b: "n" }], ...x }) as unknown as SiteState;
const draw = (input: ReportInput, lang: "en" | "de" = "en", site: SiteState = { state: "none" }, ids = sheetsOf(factsOf(input)), title = "My title") => renderToStaticMarkup(createElement(Sheets, { input, site, lang, title, ids }));
const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\u00a0/g, " ").replace(/\s+/g, " ");

test("every sheet once, in its order, numbered as shown; only the ones asked for", () => {
  const html = draw(project());
  assert.deepEqual([...html.matchAll(/data-sheet="([^"]+)"/g)].map((m) => m[1]), ["site", "figures", "storey-0", "storey-1"]);
  assert.ok(text(html).includes("4 / 4") && !html.includes("5 / 4"));
  const two = draw(project(), "en", { state: "none" }, ["figures", "storey-1"]);
  assert.deepEqual([...two.matchAll(/data-sheet="([^"]+)"/g)].map((m) => m[1]), ["figures", "storey-1"]);
  assert.ok(text(two).includes("1 / 2") && text(two).includes("2 / 2"));
});

test("the first sheet names the project, its partners and its funding from ui, in the report's language; nobody by name", () => {
  for (const lang of ["en", "de"] as const) {
    const t = text(draw(onSite(), lang, map()));
    for (const x of ["My title", PROJECT.fundingDe, PROJECT.research[0].institution, PROJECT.practice[0].name, lang === "de" ? PROJECT.titleDe : PROJECT.title]) assert.ok(t.includes(x), `${lang}: ${x}`);
    for (const r of PROJECT.research) for (const a of r.authors) assert.ok(!t.includes(a.name.split(" ").pop()!), a.name);
    assert.ok(t.includes(lang === "de" ? "Nur zur Demonstration." : "For demonstration only."));
  }
  assert.ok(draw(onSite(), "de", map()).includes('lang="de"'));
});

test("a building in Munich: the city in the report's language, no partner beside its address, the funding as ever", () => {
  const p = onSite(), there = { ...p, building: { ...p.building, site: { ...p.building.site, id: "munich" } } } as ReportInput;
  assert.deepEqual([placeOf(there, map(), "en").city, placeOf(there, map(), "de").city], ["Munich", "München"]);
  for (const lang of ["en", "de"] as const) {
    const t = text(draw(there, lang, map()));
    for (const x of [...PROJECT.research.map((r) => r.institution), ...PROJECT.practice.map((r) => r.name)]) assert.ok(!t.replace(PROJECT.fundingDe, "").includes(x), `${lang}: ${x}`);
    assert.ok(t.includes(PROJECT.fundingDe) && !t.includes(lang === "de" ? "Partner" : "Partners"));
  }
});

test("the site plan: the neighbour with its number, the distance to it, the credit as the server words it", () => {
  const html = draw(onSite(), "en", map()), t = text(html);
  assert.match(html, /class="rp-site"/);
  assert.match(html, />5<\/text>/);
  assert.ok(t.includes("20.00"), "from the extension at 10 m to the neighbour at 30 m");
  assert.ok(t.includes("Map data: Geodata © City; trees © Forest"));
  assert.ok(t.includes("1 to 3, Berlin") && !t.includes("Berlin-Pankow"), "the city: the building is none of the site's own");
  assert.equal(placeOf(onSite(), map({ addresses: [{ a: "", s: "", n: "1", x: 0, z: 0, b: "own" }] }), "en").city, "Berlin-Pankow");
  assert.equal(placeOf(onSite(), map(), "de").line, "Teststraße 1 bis 3");
  assert.equal(creditOf({ state: "none" }, "en"), "");
  assert.ok(text(draw(onSite(), "de", { state: "failed" })).includes("konnte nicht gelesen werden"));
});

test("without a site the outline stands in its place, and no north and no map is made up", () => {
  const html = draw(project());
  assert.ok(!/class="rp-site"/.test(html) && /rp-outline/.test(html) && !/rp-north/.test(html));
  assert.ok(!text(html).includes("Map data") && !/existing (roof|building)/.test(text(html)));
  assert.ok(/rp-north/.test(draw(onSite(), "en", map())));
});

test("the walls in two tones only with a structure run of this design", () => {
  const now = draw(project()), old = draw(project({ walls: "old", structure: null })), none = draw(project({ walls: "none", structure: null })), big = draw(project({ walls: "skipped", structure: null }));
  assert.ok(text(now).includes("carrying wall") && !/one-tone/.test(now));
  for (const [html, words] of [[old, "an earlier state"], [none, "not been calculated yet"], [big, "too large for the structure model"]] as const) {
    assert.ok(!text(html).includes("carrying wall light wall") && /one-tone/.test(html));
    assert.ok(text(html).includes(words), words);
  }
});

test("nothing designed: the task is there, every unknown figure is a dash", () => {
  const html = draw(blank()), t = text(html);
  assert.deepEqual([...html.matchAll(/data-sheet="([^"]+)"/g)].map((m) => m[1]), ["site", "figures"]);
  assert.ok(t.includes("There is no floor plan yet."));
  assert.ok(t.includes("Windows –") && t.includes("Kitchens –") && t.includes("Carrying walls –"));
  assert.ok(!/NaN|undefined|null|Infinity/.test(t));
});

test("an apartment without an interior: its outline with its number, and the list says so", () => {
  const html = draw(project(), "de");
  assert.ok(html.includes(">F1-02</text>") && text(html).includes("noch kein Grundriss"));
  assert.ok(text(html).includes("Wohnfläche von 2 der 4 Wohnungen"), "the living area says whose it is");
  for (const lang of ["en", "de"] as const) assert.ok(!/NaN|undefined|Infinity/.test(draw(project(), lang)));
});

test("an L, six storeys, several cores: drawn, at a scale its sheet holds", () => {
  const P = (r: [number, number][]) => r.map(([x, y]) => ({ x, y }));
  const big = L_SHAPE.map(([x, y]) => [x * 4, y * 3]) as [number, number][];
  const p = project();
  const input = { ...p, interiors: {}, windows: [], structure: null, walls: "none", building: { ...p.building, shapes: [{ id: "c", kind: "contour", name: "", points: P(big) }, ...[0, 20].map((x, i) => ({ id: `k${i}`, kind: "core", name: "", points: P([[x, 0], [x + 5, 0], [x + 5, 6.25], [x, 6.25]]) }))] }, sub: { ...p.sub!, floors: [0, 1, 2, 3, 4, 5].map((floor) => ({ ...p.sub!.floors[0], floor })), apartments: [0, 1, 2, 3, 4, 5].flatMap((floor) => p.sub!.apartments.slice(0, 2).map((a) => ({ ...a, floor, unitId: p.sub!.floors[0].units[Number(a.id.slice(-1)) - 1].id, id: `F${floor + 1}-${a.id.slice(3)}` }))) } } as unknown as ReportInput;
  const f = factsOf(input);
  assert.equal(f.shape, "L");
  assert.equal(f.depth, 15);
  const scale = storeyScale(f);
  assert.ok(scale >= 200 && (30 * 1000) / scale <= 167, `1:${scale}`);
  const fit = miniFit(f);
  assert.ok(fit.cols >= 2, "six small plans stand in columns");
  const html = draw(input);
  assert.equal([...html.matchAll(/data-sheet="storey-/g)].length, 6);
  assert.ok(html.includes(`data-scale="${scale}"`) && text(html).includes(`1:${scale}`));
  assert.ok(text(html).includes("with two stairs"));
});

// ── the page ──
const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

test("the report is the fourth view, in the plan's place, loaded when it is opened; the scene is hidden under it", () => {
  assert.deepEqual(VIEWS.map((v) => v.id), ["plan", "3d", "variants", "report"]);
  assert.equal(sceneHidden("report"), true);
  const app = src("ui/App.tsx");
  assert.match(app, /lazy\(\(\) => import\("\.\.\/report\/ReportView"\)\)/);
  assert.ok(!/import .* from "\.\.\/report\//.test(app), "no part of it in the page's first load");
  assert.match(src("styles/round2.css"), /\.sn-mid\.report-open > \.sn-stack, \.sn-mid\.report-open > \.sn-talk/);
});

test("the PDF: the tab opens in the click, the print page holds its loading and says when it is ready", () => {
  const view = src("report/ReportView.tsx");
  assert.ok(view.indexOf('window.open("/?report=wait"') < view.indexOf("await makePdf"), "before anything is waited for");
  const main = src("main.tsx");
  assert.ok(main.indexOf("new Image().src = reportHoldUrl(id)") < main.indexOf('import("./report/PrintPage")'), "asked for before the sheets load");
  assert.match(src("report/PrintPage.tsx"), /settled\(\)\.then\(\(\) => api\.reportReady\(id\)\)/);
  assert.equal(reportFileUrl("a b"), "/api/studio/report_file?id=a%20b");
  assert.equal(reportFileUrl("a", true), "/api/studio/report_file?id=a&save=1");
});

test("the sheets' look is ui's: no colour of their own, no pattern (a picture in a PDF), A3 in print", () => {
  const css = src("styles/report.css");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), "a colour that is no token");
  for (const f of ["report/Sheets.tsx", "report/SitePlan.tsx", "report/StoreyPlan.tsx", "report/parts.tsx"]) assert.ok(!/#[0-9a-fA-F]{6}\b|<pattern/.test(src(f)), f);
  assert.match(css, /@page rp-sheet \{ size: 420mm 297mm; margin: 0; \}/);
  assert.match(src("report/light.tsx"), /styles\/tokens\.css\?inline/);
});
