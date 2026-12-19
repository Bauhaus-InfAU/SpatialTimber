// Agents move apartment walls (step 3, STEP3.md section 6, W3): the page's model of a job's walls proposal. The route's
// answer read and cleaned; the gained cells of an option against the job's subdivision; the rows' words (areas, signs,
// the mix range); the switch A, B, Today and its keys; which apartments show the option's designs and which are faded;
// the card's actions per state; the job card's permission line; the strip's label of a subdivision a job's walls made;
// the cells that changed hands and the floors as a preview changed them (kept from the Walls tool's model, studio/walls.ts,
// when the plan editor replaced that tool, EDITOR.md P6).
// W2's golden answer (tests/fixtures/walls/proposal.json) is read when present, else this file's own sample.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AptDesigns, SubdivisionDoc, SubdivisionRef } from "../src/studio/contract";
import { wallsPermission } from "../src/studio/jobs";
import { keyLabel, subLabel, withEditedBy } from "../src/studio/project";
import {
  afterAccept, barRows, cameNote, cardActions, cardHead, checkWords, choiceForKey, designWords, firstSentence, floorsNow, gainedCells, keepsToday, normProposal,
  optionOf, pictureUrl, placeWallsCards, proposalSub, signed, switchItems, tile, viewDrawn, viewMarks, viewTags, viewTitle, wallsCard,
} from "../src/studio/wallsProposal";
import type { WallsFloor, WallsUnit } from "../src/studio/wallsProposal";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, "fixtures", "walls", "proposal.json");

// ── a sample: floor 1 (F2) of two apartments side by side; option A one column to F2-03, B two columns, C today's ──
const rect = (x0: number, y0: number, x1: number, y1: number) => [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]];
const unit = (id: string, typeId: string, typeName: string, area: number, x0: number, x1: number) => ({
  id, typeId, typeName, area, geometricArea: area, rings: rect(x0, 0, x1, 10), entrance: { a: { x: x0 + 1, y: 0 }, b: { x: x0 + 2.25, y: 0 }, inward: { x: 0, y: 1 } }, violations: [], plannedAs: null,
});
const floor0 = { floor: 0, units: [unit("u1", "t2", "2r", 50, 0, 5)], corridors: [] };
const floor1 = { floor: 1, units: [unit("u3", "t3", "3r", 80.16, 0, 5), unit("u4", "t2", "2r", 60.6, 5, 10)], corridors: [] };
const S2 = {
  key: "G1-3", combo: 0, rank: 2, score: 1, selection: { combo: 0, floors: [] }, supports: { served: [], unserved: [], awkward: [] }, generator: { commit: null }, chosenAt: "2026-10-19T09:00:00",
  floors: [floor0, floor1],
  apartments: [
    { id: "F1-01", floor: 0, unitId: "u1", typeName: "2r", area: 50, plannedAs: null },
    { id: "F2-03", floor: 1, unitId: "u3", typeName: "3r", area: 80.16, plannedAs: null },
    { id: "F2-04", floor: 1, unitId: "u4", typeName: "2r", area: 60.6, plannedAs: null },
  ],
} as unknown as SubdivisionDoc;
const drawing = (n: string) => ({ placed: true, storey: 1, rooms: [{ key: n, name: n, type: "living", rings: [] }], doors: [], grid_m: 0.625 });
const floorWith = (split: number) => ({ floor: 1, units: [unit("u3", "t3", "3r", split === 5.625 ? 87.92 : 95.7, 0, split), unit("u4", "t2", "2r", split === 5.625 ? 52.72 : 44.8, split, 10)], corridors: [] });
const row = (id: string, type: string, before: number, after: number, inside: boolean, min: number, max: number, outline = true) => ({
  id, floor: 1, type, area_before: before, area_after: after, range: { min, max, inside }, outline, entrance_moved: false,
  design_before: { proposal: `J4/${id}/A`, check: "valid, target met", furniture_score: 88.4, net_area_m2: before },
  design_after: { proposal: `J9/${id}/X`, check: "valid, target met", furniture_score: 93.2, net_area_m2: after },
});
const SAMPLE = {
  job: "J9", from: "S2", title: "Larger living room for F2-03",
  options: [
    { option: "B", moves: [{ op: "take", floor: 1, unit: "u3", cells: [[8, 0], [9, 0]] }], why: "F2-03 takes two columns of F2-04. Its living room grows to 31 m².",
      reasons: { "F2-03": "Gains two columns for the living room.", "F2-04": "Gives two columns; still a good 2r." },
      apartments: [row("F2-03", "3r", 80.16, 95.7, false, 60, 80), row("F2-04", "2r", 60.6, 44.8, true, 40, 60)],
      floors: [floorWith(6.25)], pictures: ["walls/B/floor1.png"],
      plans: [{ proposal: "J9/F2-03/B", apartment: "F2-03", drawing: drawing("b3"), check: "valid, target met", furniture_score: 93 },
              { proposal: "J9/F2-04/B", apartment: "F2-04", drawing: drawing("b4"), check: "valid, target not met", furniture_score: 81 }],
      faded: [] },
    { option: "A", moves: [{ op: "take", floor: 1, unit: "u3", cells: [[8, 0]] }], why: "F2-03 takes one column of F2-04.",
      reasons: [{ apartment: "F2-03", why: "One column more." }],
      apartments: [row("F2-03", "3r", 80.16, 87.92, false, 60, 80), row("F2-04", "2r", 60.6, 52.72, true, 40, 60)],
      floors: [floorWith(5.625)], pictures: [{ path: "walls/A/floor1.png" }],
      plans: [{ proposal: "J9/F2-03/A", apartment: "F2-03", drawing: drawing("a3"), check: "valid, target met", furniture_score: 90 }],
      faded: [{ apartment: "F2-04", design: "J4/F2-04/A", drawing: drawing("old4") }] },
    { option: "C", moves: [], why: "Today's walls, designed again.", reasons: {},
      apartments: [row("F2-03", "3r", 80.16, 80.16, false, 60, 80, false), row("F2-04", "2r", 60.6, 60.6, true, 40, 60, false)],
      floors: [], pictures: [], plans: [{ proposal: "J9/F2-03/C", apartment: "F2-03", drawing: drawing("c3"), check: "valid, target met", furniture_score: 85 },
                                         { proposal: "J9/F2-04/C", apartment: "F2-04", drawing: drawing("c4"), check: "valid, target met", furniture_score: 84 }], faded: [] },
    { option: "D", moves: [], apartments: [] },
    { option: "B", moves: [], apartments: [] },
  ],
  choice: { state: "open" },
};
const DESIGNS = {
  "F1-01": { accepted: "J4/F1-01/A", drawing: drawing("f1") },
  "F2-03": { accepted: "J4/F2-03/A", drawing: drawing("old3") },
  "F2-04": { accepted: "J4/F2-04/A", drawing: drawing("old4") },
} as unknown as Record<string, AptDesigns>;
const job = { finished: "2026-10-19T11:00:00", apartments: [{ id: "F2-03", start: "accepted" }, { id: "F2-04", start: "accepted" }] };

const card = () => wallsCard(normProposal(SAMPLE, "C:/p"), job)!;

test("the route's answer is read: options A to C in order and each once, pictures as URLs, reasons on the rows", () => {
  const p = normProposal(SAMPLE, "C:/p")!;
  assert.deepEqual(p.options.map((o) => o.option), ["A", "B", "C"]);
  assert.equal(p.choice.state, "open");
  const [a, b] = p.options;
  assert.equal(b.pictures[0], "/api/studio/job_picture?folder=C%3A%2Fp&job=J9&path=walls%2FB%2Ffloor1.png");
  assert.equal(a.pictures[0], "/api/studio/job_picture?folder=C%3A%2Fp&job=J9&path=walls%2FA%2Ffloor1.png");
  assert.equal(a.apartments[0].why, "One column more.");
  assert.equal(b.apartments[1].why, "Gives two columns; still a good 2r.");
  assert.equal(pictureUrl("f", "J9", "/api/studio/job_picture?x=1"), "/api/studio/job_picture?x=1");
  assert.equal(pictureUrl("f", "J9", "result/walls/B/floor1.png"), "/api/studio/job_picture?folder=f&job=J9&path=walls%2FB%2Ffloor1.png");
  assert.equal(normProposal({ options: [] }, "f"), null);
  assert.equal(normProposal({ job: "J1", choice: { state: "weird", option: "Q" } }, "f")!.choice.state, "open");
  // a job whose agent left no walls is an ordinary design job: no card
  assert.equal(wallsCard(normProposal({ job: "J1", from: "S2", options: [] }, "f"), job), null);
});

test("the card: its head, one tile per option with the areas before and after, the reason folded, the designs' check", () => {
  const c = card();
  assert.equal(cardHead(c), "J9 proposes new walls · F2-03, F2-04 · 3 options");
  assert.equal(c.at, "2026-10-19T11:00:00");
  const [a, b, t] = c.options.map(tile);
  assert.equal(b.line, "B · F2-03 95.7 m² (+15.5) · F2-04 44.8 m² (−15.8)");
  assert.equal(a.line, "A · F2-03 87.9 m² (+7.8) · F2-04 52.7 m² (−7.9)");
  assert.equal(t.line, "C · today's walls");
  assert.equal(t.today, true);
  assert.equal(b.why, "F2-03 takes two columns of F2-04.");
  assert.equal(b.check, "2 designs, both valid, 1 meets the target");
  assert.equal(a.check, "1 design, valid, target met");
  assert.equal(t.check, "2 designs, both valid, both meet the target");
  assert.equal(b.outside, "F2-03 outside the mix range");
  assert.equal(t.outside, null);   // today's walls: nothing moved, nothing to mark
  assert.equal(b.picture?.endsWith("floor1.png"), true);
});

test("words: signs, the first sentence, the check of several designs", () => {
  assert.equal(signed(15.54), "+15.5");
  assert.equal(signed(-15.8), "−15.8");
  assert.equal(signed(0.01), "±0.0");
  assert.equal(signed(null), "");
  assert.equal(firstSentence("F2-03 has 80.2 m² now. It grows."), "F2-03 has 80.2 m² now.");
  assert.equal(firstSentence("No full stop"), "No full stop");
  assert.equal(firstSentence(""), null);
  assert.equal(checkWords([]), "no designs");
  assert.equal(checkWords([{ check: "not valid" }, { check: "not valid" }]), "2 designs, none valid");
  assert.equal(checkWords([{ check: "valid, target not met" }, { check: "not valid" }, { check: null }]), "3 designs, 1 valid, none meets the target, 1 not checked yet");
  assert.equal(checkWords([{ check: "valid, target met" }, { check: "valid, target met" }, { check: "valid, target met" }]), "3 designs, all valid, 3 meet the target");
  assert.equal(designWords({ proposal: "J9/F2-03/B", check: "valid, target met", furniture_score: 92.6, net_area_m2: 1 }), "valid, target met · furniture 93");
  assert.equal(designWords({ proposal: "J9/F2-03/B", check: null, furniture_score: null, net_area_m2: null }), "J9/F2-03/B");
  assert.equal(designWords(null), null);
});

test("the card's actions per state: open, accepted, set aside; today's walls only takes its designs", () => {
  const c = card();
  const open = cardActions(c);
  assert.equal(open.notNow, true);
  assert.equal(open.status, null);
  assert.deepEqual(open.accept.map((x) => x.label), ["Accept A", "Accept B", "Accept C"]);
  assert.equal(open.accept[1].title, "Makes a new subdivision from S2 with these walls and takes B's 2 designs");
  assert.equal(open.accept[0].title, "Makes a new subdivision from S2 with these walls and takes A's 1 design");
  assert.equal(open.accept[2].title, "Takes C's 2 designs");
  const acc = cardActions(afterAccept(c, "B", { subdivision: "S3" }));
  assert.equal(acc.status, "Accepted B: S3 (from S2)");
  assert.equal(acc.opens, "S3");
  assert.equal(acc.notNow, false);
  assert.deepEqual(acc.accept.map((x) => [x.label, x.opens]), [["Accept A", null], ["Open S3", "S3"], ["Accept C", null]]);   // another option may still be accepted
  const today = cardActions({ ...c, choice: { state: "accepted", option: "C", subdivision: "S2" } });
  assert.equal(today.status, "Accepted C: its designs are taken");
  assert.equal(today.opens, null);
  const aside = cardActions({ ...c, choice: { state: "set_aside", at: "x" } });
  assert.equal(aside.status, "Set aside: you can still accept an option here");
  assert.equal(aside.notNow, false);
  assert.deepEqual(aside.accept.map((x) => x.label), ["Accept A", "Accept B", "Accept C"]);
});

test("the switch: A, B, C by keys 1, 2, 3 and Today by 0; the title and where the view is shown", () => {
  const c = card();
  assert.deepEqual(switchItems(c).map((s) => [s.key, s.label]), [["1", "A"], ["2", "B"], ["3", "C"], ["0", "Today"]]);
  assert.equal(choiceForKey(c, "2"), "B");
  assert.equal(choiceForKey(c, "0"), "today");
  assert.equal(choiceForKey(c, "4"), null);
  assert.equal(viewTitle(c, "B"), "J9 · new walls · option B of 3");
  assert.equal(viewTitle(c, "C"), "J9 · new walls · option C of 3 (today's walls)");
  assert.equal(viewTitle(c, "today"), "J9 · new walls · today's walls and designs");
  assert.equal(cameNote(c, "S3"), "shown on S2, where J9 worked; you came from S3");
  assert.equal(cameNote(c, "S2"), null);
  assert.equal(cameNote(c, null), null);
  const two = { options: c.options.slice(0, 2) };
  assert.deepEqual(switchItems(two).map((s) => s.label), ["A", "B", "Today"]);
});

test("the option over the plan: its floors in place of the subdivision's, the areas after; Today and today's walls change nothing", () => {
  const c = card();
  const b = optionOf(c, "B")!;
  const sub = proposalSub(S2, b);
  assert.equal(sub.floors[0], S2.floors[0]);                       // floor 1 (F1) untouched
  assert.equal(sub.floors[1].units[0].rings[0][1].x, 6.25);        // F2-03 reaches x = 6.25 m
  assert.deepEqual(sub.floors[1].units[0].violations, []);
  assert.equal(sub.apartments.find((a) => a.id === "F2-03")!.area, 95.7);
  assert.equal(sub.apartments.find((a) => a.id === "F1-01")!.area, 50);
  assert.equal(proposalSub(S2, optionOf(c, "today")), S2);
  assert.equal(proposalSub(S2, optionOf(c, "C")), S2);
  assert.equal(keepsToday(optionOf(c, "C")!), true);
  assert.equal(keepsToday(b), false);
});

test("the gained cells of an option against the job's subdivision, and the outlines before and after", () => {
  const c = card();
  const [m] = viewMarks(S2, optionOf(c, "B"));
  assert.equal(m.floor, 1);
  assert.equal(m.fi, 1);
  assert.equal(m.gained.length, 1);
  assert.equal(m.gained[0].apartment, "F2-03");
  assert.equal(m.gained[0].typeId, "t3");
  assert.equal(m.gained[0].cells.length, 2 * 16);                 // two columns of 16 cells (10 m / 0.625)
  assert.deepEqual([...new Set(m.gained[0].cells.map((x) => x[0]))].sort(), [8, 9]);
  assert.deepEqual(m.before.map((x) => x.apartment).sort(), ["F2-03", "F2-04"]);
  assert.equal(m.before.find((x) => x.apartment === "F2-03")!.rings[0][1].x, 5);
  assert.equal(m.after.find((x) => x.apartment === "F2-03")!.rings[0][1].x, 6.25);
  const [a] = viewMarks(S2, optionOf(c, "A"));
  assert.equal(a.gained[0].cells.length, 16);
  assert.deepEqual(viewMarks(S2, optionOf(c, "C")), []);
  assert.deepEqual(viewMarks(S2, null), []);
  const tags = viewTags(S2, optionOf(c, "B"), 30);
  assert.deepEqual(tags.map((t) => [t.apartment, t.text, t.outside, t.at.y]), [["F2-03", "F2-03 95.7 m² +15.5", true, 30], ["F2-04", "F2-04 44.8 m² −15.8", false, 30]]);
});

test("which apartments show the option's designs and which are faded", () => {
  const c = card();
  const b = viewDrawn(optionOf(c, "B"), DESIGNS);
  assert.deepEqual(Object.keys(b).sort(), ["F2-03", "F2-04"]);
  assert.deepEqual([b["F2-03"].design, b["F2-03"].faded], ["J9/F2-03/B", false]);
  assert.deepEqual([b["F2-04"].design, b["F2-04"].faded], ["J9/F2-04/B", false]);
  // A redesigns F2-03 only: F2-04's accepted design no longer fits its new outline and is drawn faded
  const a = viewDrawn(optionOf(c, "A"), DESIGNS);
  assert.deepEqual([a["F2-03"].design, a["F2-03"].faded], ["J9/F2-03/A", false]);
  assert.deepEqual([a["F2-04"].design, a["F2-04"].faded], ["J4/F2-04/A", true]);
  // a changed apartment the route did not name: its accepted design is faded all the same
  const noFaded = viewDrawn({ ...optionOf(c, "A")!, faded: [] }, DESIGNS);
  assert.deepEqual([noFaded["F2-04"].design, noFaded["F2-04"].faded], ["J4/F2-04/A", true]);
  // today's walls: the option's plans, nothing faded; Today: nothing drawn instead
  const t = viewDrawn(optionOf(c, "C"), DESIGNS);
  assert.deepEqual(Object.values(t).map((x) => [x.design, x.faded]), [["J9/F2-03/C", false], ["J9/F2-04/C", false]]);
  assert.deepEqual(viewDrawn(null, DESIGNS), {});
  assert.equal("F1-01" in b, false);
});

test("the bar's rows: areas before and after with the mix range, outside marked, the designs before and after, the reasons", () => {
  const c = card();
  const rows = barRows(optionOf(c, "B")!);
  assert.deepEqual(rows.map((r) => [r.text, r.outside]), [
    ["F2-03 3r · 80.2 → 95.7 m² (mix 60 to 80 m²)", true],
    ["F2-04 2r · 60.6 → 44.8 m² (mix 40 to 60 m²)", false],
  ]);
  assert.equal(rows[0].before, "valid, target met · furniture 88");
  assert.equal(rows[0].after, "valid, target met · furniture 93");
  assert.equal(rows[0].why, "Gains two columns for the living room.");
  const today = barRows(optionOf(c, "C")!);
  assert.deepEqual(today.map((r) => [r.text, r.outside]), [["F2-03 3r · 80.2 m²", false], ["F2-04 2r · 60.6 m²", false]]);
});

test("the cards are placed among the chat's messages at their job's end", () => {
  const c = card();
  type It = { kind: "turn"; at: string };
  const items: It[] = [{ kind: "turn", at: "2026-10-19T10:00:00" }, { kind: "turn", at: "2026-10-19T12:00:00" }];
  const out = placeWallsCards(items, [c, { ...c, job: "J10", at: null }], (x) => Date.parse(x.at));
  assert.deepEqual(out.map((x) => (x.kind === "walls" ? x.card.job : x.at)), ["2026-10-19T10:00:00", "J9", "2026-10-19T12:00:00", "J10"]);
});

test("the job card's permission line: two apartments, three, more than three", () => {
  assert.equal(wallsPermission([{ id: "F2-03" }, { id: "F2-04" }]), "May move the walls between F2-03 and F2-04; their types, the building outline and the cores stay.");
  assert.equal(wallsPermission([{ id: "F2-01" }, { id: "F2-02" }, { id: "F2-03" }]), "May move the walls between F2-01, F2-02 and F2-03; their types, the building outline and the cores stay.");
  assert.equal(
    wallsPermission(["F2-06", "F2-01", "F2-02", "F2-03", "F2-04", "F2-05"].map((id) => ({ id }))),
    "May move the walls between the apartments of this task (F2-01 to F2-06); their types, the building outline and the cores stay.",
  );
});

test("the strip's label: walls by J9 for a subdivision made from a job's walls, edited for the architect's own", () => {
  const s3 = { id: "S3", key: "G1-3~1", apartments: 21, from: "S2" } as SubdivisionRef;
  assert.equal(subLabel(s3), "S3 · G1-3 edited (from S2)");
  assert.equal(subLabel({ ...s3, by: { kind: "job", job: "J9", option: "B" } }), "S3 · G1-3 walls by J9 (from S2)");
  assert.equal(keyLabel({ ...s3, edited: { by: { kind: "job", job: "J9", option: "B" } } }), "G1-3 walls by J9 (from S2)");
  assert.equal(keyLabel({ ...s3, by: { kind: "architect" } }), "G1-3 edited (from S2)");
  // a subdivision saved before 2026-12-20 names the architect by another word (studio/architect.ts)
  assert.equal(keyLabel({ ...s3, by: { kind: String.fromCharCode(109, 97, 114, 116, 105, 110) } as never }), "G1-3 edited (from S2)");
  assert.equal(keyLabel({ id: "S2", key: "G1-3", apartments: 21 } as SubdivisionRef), "G1-3");
  const doc = { ...S2, from: "S2", edited: { by: { kind: "job", job: "J9", option: "B" } } } as SubdivisionDoc;
  const listed = withEditedBy([{ id: "S2", key: "G1-3", apartments: 21 }, s3], { S3: doc });
  assert.equal(subLabel(listed[1]), "S3 · G1-3 walls by J9 (from S2)");
  assert.equal(listed[0].by, undefined);
});

test("W2's golden answer of walls_proposal is read when present (else this file's sample stands)", { skip: existsSync(FIXTURE) ? false : "tests/fixtures/walls/proposal.json not written yet (W2)" }, () => {
  const raw = JSON.parse(readFileSync(FIXTURE, "utf-8"));
  const p = normProposal(raw, "C:/p");
  assert.ok(p, "the fixture names its job");
  assert.ok(p!.options.length >= 1, "the fixture has an option");
  const c = wallsCard(p, null)!;
  assert.match(cardHead(c), /^J\d+ proposes new walls/);
  for (const o of c.options) {
    const t = tile(o);
    assert.ok(t.line.startsWith(`${o.option} · `), t.line);
    assert.ok(o.apartments.length > 0, `option ${o.option} has rows`);
    if (!keepsToday(o)) {
      assert.ok(o.floors.length > 0, `option ${o.option} names its floors`);
      for (const r of o.apartments.filter((x) => x.outline)) assert.ok(r.area_before !== null && r.area_after !== null, `${o.option} ${r.id} areas`);
      assert.ok(barRows(o).length > 0);
    }
    for (const pl of o.plans) assert.equal(pl.proposal.split("/")[1], pl.apartment);
  }
  assert.ok(["open", "accepted", "set_aside"].includes(c.choice.state));
  // the example of STEP3.md on T2-core (F1-03 takes one column of F1-04, or two; on the old building F2-03 and F2-04):
  // the card's words as the design gives them (the areas are the golden's area_before and area_after, to one decimal)
  const lines = Object.fromEntries(c.options.map((o) => [o.option, tile(o).line]));
  if (lines.A?.includes("F1-03")) assert.equal(lines.A, "A · F1-03 59.9 m² (+7.9) · F1-04 65.0 m² (−7.8)");
  if (lines.B?.includes("F1-03")) assert.equal(lines.B, "B · F1-03 67.8 m² (+15.8) · F1-04 57.2 m² (−15.6)");
});

// kept from tests/walls.test.ts (the Walls tool's model, H066) with the helpers it tested: T2-core option 0, storey 1
// (floor index 0; the units as stc/tests/fixtures/T2-core/export.json has them): F1-03 the L x -5.625 to -1.25, F1-04 the
// rectangle east of it (on the old building storey 2's F2-03 and F2-04)
test("the cells that changed hands on a floor, and the floors as a preview changed them; an edited subdivision's label", () => {
  const P = (pts: [number, number][]) => pts.map(([x, y]) => ({ x, y }));
  const F103: WallsUnit = { id: "f0-237", typeId: "t2", typeName: "2r", area: 51.943,
    rings: [P([[-5.625, -2.5], [-5, -2.5], [-5, -10], [-1.25, -10], [-1.25, 3.75], [-5.625, 3.75], [-5.625, -2.5]])],
    entrance: { a: { x: -5.625, y: -2.25 }, b: { x: -5.625, y: -1.25 }, inward: { x: 1, y: 0 } } };
  const F104: WallsUnit = { id: "f0-238", typeId: "t3", typeName: "3r", area: 72.827, rings: [P([[-1.25, -10], [4.375, -10], [4.375, 3.75], [-1.25, 3.75], [-1.25, -10]])],
    entrance: { a: { x: 4.375, y: -2.25 }, b: { x: 4.375, y: -1.25 }, inward: { x: -1, y: 0 } } };
  const FLOORS: WallsFloor[] = [{ floor: 0, units: [F103, F104] }, { floor: 1, units: [] }];
  const moved: WallsFloor = { floor: 0, units: [{ ...F103, rings: [P([[-5.625, -2.5], [-5, -2.5], [-5, -10], [-0.625, -10], [-0.625, 3.75], [-5.625, 3.75], [-5.625, -2.5]])] }, F104] };
  const now = floorsNow(FLOORS, [moved]);
  assert.equal(now[1], FLOORS[1]);
  assert.equal(now[0], moved);
  assert.deepEqual(floorsNow(FLOORS, null), FLOORS);
  // the cells that changed hands: F1-04's west column (x -1.25 to -0.625, 22 cells) is F1-03's now
  const shrunk = { ...F104, rings: [P([[-0.625, -10], [4.375, -10], [4.375, 3.75], [-0.625, 3.75], [-0.625, -10]])] };
  const g = gainedCells(FLOORS[0], { floor: 0, units: [moved.units[0], shrunk] });
  assert.equal(g.length, 1);
  assert.equal(g[0].unit, "f0-237");
  assert.deepEqual(g[0].cells, Array.from({ length: 22 }, (_, k) => [-2, -16 + k]));
  assert.deepEqual(gainedCells(FLOORS[0], FLOORS[0]), []);
  assert.equal(keyLabel({ key: "G1-3", from: null }), "G1-3");
  assert.equal(keyLabel({ key: "G1-3~1", from: "S2" }), "G1-3 edited (from S2)");
  assert.equal(subLabel({ id: "S3", key: "G1-3~1", from: "S2" }), "S3 · G1-3 edited (from S2)");
  assert.equal(subLabel({ id: "S4", key: "G1-3~1~2", from: "S3" }), "S4 · G1-3 edited (from S3)");
});
