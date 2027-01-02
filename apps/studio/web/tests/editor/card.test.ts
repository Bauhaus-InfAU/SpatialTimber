// The edit card's words (src/studio/editor/check.ts, EDITOR.md 3.6, 3.7): one line with the apartment, where the edit
// started, the steps, the verdict and the numbers; the last numbers kept while a newer step is checked; an older answer
// ignored and an older poll stopped (latest wins); the second line only for notes, the old draft's note among them;
// every room named as the canvas labels it (the Hall, the Child; never the legend's "corridor", "children"), in the
// words and in the type lists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Checker, OUTSIDE_RANGE, Previewer, answeredView, askedView, asShown, aptChip, cardHead, cardNotes, cardTone, flagWords, furnitureNotes, problemLines, savedWords, typeChoices, typeItems, wallsHead, wallsRows } from "../../src/studio/editor/check";
import type { Failure, Verdict } from "../../src/studio/editor/check";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { EditCard } from "../../src/ui/editor/EditCard";
import type { CardProps } from "../../src/ui/editor/EditCard";
import { roomNames } from "../../src/studio/editor/cells";
import type { EditPlan } from "../../src/studio/editor/cells";
import { roomShort } from "../../src/design/model";
import { ROOM_TYPES } from "../../src/studio/editor/cells";
import { aptLimits, aptSegments, findSegment } from "../../src/studio/editor/segments";
import { apply } from "../../src/studio/editor/ops";
import { moveRange } from "../../src/studio/editor/move";
import type { CheckView, PreviewApt, StateAnswer } from "../../src/studio/editor/check";
import { OLD_EDITOR_NOTE, draftOf, resume, startHistory } from "../../src/studio/editor/history";
import { setLang } from "@spatialtimber/ui/lang";
import { setServerTables } from "../../src/texts/server";
import { ctxOf, mk, st } from "./helpers";

const done = (seq: number, over: Partial<StateAnswer> = {}): StateAnswer => ({
  seq,
  state: "done",
  check: { valid: true, target_met: true, failed: [] },
  bar: { net_area_m2: 71.94, type_drawn: "3r", type_briefed: "3r", furniture_score: 91.6, circulation_share: 0.114 },
  plan_problems: [],
  error: null,
  project: null,
  furniture: { pieces: [], why: null },
  ...over,
});

test("the card's one line: apartment, source, steps, verdict and the four numbers", () => {
  assert.deepEqual(cardHead({ apartment: "F2-03", variant: "J7-A", steps: 0, view: null }), ["F2-03", "from J7-A", "0 steps", "Not checked yet"]);
  assert.deepEqual(cardHead({ apartment: "F2-03", variant: null, steps: 1, view: null }), ["F2-03", "from one room", "1 step", "Not checked yet"]);
  const v = answeredView(askedView(null, 4), done(4), 4)!.view;
  assert.deepEqual(cardHead({ apartment: "F2-03", variant: "J7-A", steps: 4, view: v }), ["F2-03", "from J7-A", "4 steps", "Valid, target met", "71.9 m²", "3r", "furniture 92", "hall 11 %"]);
  assert.equal(cardTone(v), "ok");
  const notMet = answeredView(null, done(5, { check: { valid: false, target_met: false, failed: [{ id: "c1", title: "Bedroom size", why: null }] }, bar: { type_drawn: "2r", type_briefed: "3r" } }), 5)!.view;
  assert.deepEqual(cardHead({ apartment: "F2-03", variant: "J7-A", steps: 5, view: notMet }).slice(3), ["Not valid: 1 line not met", "2r (brief 3r)"]);
  assert.equal(cardTone(notMet), "bad");
  const problems = answeredView(null, done(6, { plan_problems: ["the entrance opens into two rooms"] }), 6)!.view;
  assert.equal(cardHead({ apartment: "F2-03", variant: null, steps: 6, view: problems })[3], "Not a plan yet: the entrance opens into two rooms");
});

test("while a newer step is checked the card says Checking beside the last numbers; an older answer is ignored", () => {
  const v1 = answeredView(askedView(null, 1), done(1), 1)!.view;
  const asked = askedView(v1, 2);
  assert.equal(asked.state, "queued");
  assert.deepEqual(cardHead({ apartment: "F1-07", variant: "J1-A", steps: 2, view: asked }).slice(3), ["Checking", "71.9 m²", "3r", "furniture 92", "hall 11 %"]);
  assert.equal(cardTone(asked), "wait");
  assert.equal(asked.furniture, null);
  // the answer of step 1 arriving late changes nothing
  assert.equal(answeredView(asked, done(1, { bar: { net_area_m2: 10 } }), 2), null);
  // running: still the last numbers
  const running = answeredView(asked, { ...done(2), state: "running", check: null, bar: {} }, 2)!;
  assert.equal(running.ended, false);
  assert.equal(running.view.bar.net_area_m2, 71.94);
  const fin = answeredView(running.view, done(2, { bar: { net_area_m2: 65.2 } }), 2)!;
  assert.equal(fin.ended, true);
  assert.equal(fin.view.bar.net_area_m2, 65.2);
  assert.deepEqual(fin.view.furniture, { pieces: [], why: null });
});

test("latest wins: the poll of an older step stops, only the newest step's answer is shown", async () => {
  const plan = mk(["llbb", "llbb"]);
  const ctx = ctxOf(plan);
  const h = startHistory(plan, ctx);
  const asked: number[] = [];
  let checks = 0;
  const views: CheckView[] = [];
  // the server answers the newest asked step, done on the second read of it
  const reads = new Map<number, number>();
  const io = {
    call: async <T,>(name: string, body: unknown): Promise<T> => {
      const b = body as { seq?: number };
      if (name === "edit_check") {
        checks++;
        asked.push(b.seq!);
        return { seq: b.seq, state: "queued" } as T;
      }
      const seq = asked[asked.length - 1];
      const n = (reads.get(seq) ?? 0) + 1;
      reads.set(seq, n);
      return (n >= 2 ? done(seq) : { ...done(seq), state: "running" }) as T;
    },
    sleep: async () => {
      await new Promise((r) => setTimeout(r, 1));
    },
  };
  const c = new Checker(io, { folder: "p", subdivision: "S1", apartment: "F1-02", from: null }, (v) => views.push(v));
  const first = c.ask(draftOf(h));
  const second = c.ask(draftOf(h));
  await Promise.all([first, second]);
  assert.equal(checks, 2);
  assert.deepEqual(asked, [1, 2]);
  const last = views[views.length - 1];
  assert.equal(last.seq, 2);
  assert.equal(last.state, "done");
  assert.ok(!views.some((v) => v.seq === 1 && v.state === "done"), "the first step's answer was never shown");
  assert.equal(reads.get(1) ?? 0, 0, "the first step's poll stopped before it read");
  // stopped: nothing more is shown
  c.stop();
  const n = views.length;
  await c.ask(draftOf(h));
  assert.equal(views.length, n);
});

test("the second line: what the step said, the old draft's note, the flags, a failed check", () => {
  const plan = mk(["llbb", "llbb"]);
  const r = resume({ plan }, plan, ctxOf(plan));
  assert.equal(r.note, OLD_EDITOR_NOTE);
  assert.equal(r.history.steps.length, 0);
  assert.deepEqual(cardNotes({ resumed: r.note, notes: [], refused: null, flags: [], error: null }), ["Earlier steps were made with the old editor and cannot be undone."]);
  assert.deepEqual(cardNotes({ resumed: null, notes: [], refused: null, flags: [], error: null }), []);
  assert.deepEqual(
    cardNotes({
      resumed: null,
      notes: ["the door between the hall and the wc dropped: no room left for it"],
      refused: "the bathroom would be one grid step (0.625 m) wide",
      flags: [flagWords("Bed", "the bedroom", ["crosses a wall of the bedroom", "overlaps the wardrobe"])],
      error: "the measure worker stopped",
    }),
    [
      "Not done: the bath would be one grid step (0.625 m) wide.",
      "The door between the hall and the WC dropped: no room left for it.",
      "The bed in the bedroom crosses a wall of the bedroom, overlaps the wardrobe.",
      "The check failed: the measure worker stopped",
    ],
  );
});

test("a stop reason for a Hall reads \"the hall\": every word the architect reads names rooms as the canvas does", () => {
  // a hall h (legend type Corridor) of 2 rows under a living room; its wall to the living room moved down stopped at 1
  // row before N1 (now it pauses there)
  const plan = mk(["llll", "llll", "hhhh", "hhhh", "cccc"], [], { l: "Living room", h: "Corridor", c: "Children" });
  const ctx = ctxOf(plan);
  const seg = findSegment(aptSegments(plan), { axis: "h", line: 3, from: 0, to: 4 })!;
  assert.ok(seg, "the wall between the living room and the hall");
  const lim = aptLimits(plan, seg);
  assert.equal(lim.minus.stop.words, "the corridor would be one grid step (0.625 m) wide", "P1's words name the legend type");
  assert.equal(asShown(lim.minus.stop.words), "the hall would be one grid step (0.625 m) wide");
  // since N1 (AP44, EDITOR2.md 3.1, 3.7) that stop is a pause whose words say what one more step does, and only the
  // outline stops the wall (this test refused the move of 2 steps before N1)
  const range = moveRange(st(plan), [seg], "h", -1, ctx);
  assert.deepEqual(range.events.filter((e) => e.k === 2).map((e) => asShown(`one more step and ${e.what}`)), ["one more step and the living meets the child", "one more step and the hall is gone"]);
  const r = apply(st(plan), { op: "move", wall: seg, k: -4 }, ctx);
  assert.equal(r.changed, false);
  assert.deepEqual(cardNotes({ resumed: null, notes: [], refused: r.refused, flags: [], error: null }), ["Not done: the living reaches the apartment's outline."]);
  assert.deepEqual(cardNotes({ resumed: null, notes: apply(st(plan), { op: "move", wall: seg, k: -2 }, ctx).notes, refused: null, flags: [], error: null }), ["The hall is gone."]);
  // the other rooms the canvas names differently, numbered names, a new room, a retyped room
  assert.equal(asShown("the door between the corridor and the wc dropped: no room left for it"), "the door between the hall and the WC dropped: no room left for it");
  assert.equal(asShown("the children 2 would fall into two parts"), "the child 2 would fall into two parts");
  assert.equal(asShown("a door between the living room and the new bathroom"), "a door between the living and the new bath");
  assert.equal(asShown("the corridor made a open kitchen"), "the hall made a kitchen");
  assert.equal(asShown("your furniture of the open kitchen goes back to the program's"), "your furniture of the kitchen goes back to the program's");
  // words that are not a room's name stay
  assert.equal(asShown("the door between the bedroom and the wc removed: an open kitchen zone gets no door"), "the door between the bedroom and the WC removed: an open kitchen zone gets no door");
  assert.equal(asShown("fixed: the building's outline, a core or a corridor"), "fixed: the building's outline, a core or a corridor");
  assert.deepEqual(cardNotes({ resumed: null, notes: ["the entrance moved along the entrance wall into the corridor"], refused: null, flags: [flagWords("Desk", "the children", ["crosses a wall of the children"])], error: null }), [
    "The entrance moved along the entrance wall into the hall.",
    "The desk in the child crosses a wall of the child.",
  ]);
});

test("the type lists name each type as the canvas labels it", () => {
  const items = typeItems(ROOM_TYPES, ["Loggia"]);
  assert.deepEqual(items.map((x) => x.value), [...ROOM_TYPES, "Loggia"]);
  for (const x of items.slice(0, ROOM_TYPES.length)) assert.equal(x.label, roomShort(x.value), x.value);
  const by = Object.fromEntries(items.map((x) => [x.value, x]));
  assert.deepEqual(by["Corridor"], { value: "Corridor", label: "Hall", tag: null });
  assert.deepEqual(by["Children"], { value: "Children", label: "Child", tag: null });
  assert.deepEqual(by["Living room"], { value: "Living room", label: "Living", tag: null });
  assert.deepEqual(by["Open kitchen"], { value: "Open kitchen", label: "Kitchen", tag: "open" });
  assert.deepEqual(by["Kitchen"], { value: "Kitchen", label: "Kitchen", tag: null });
  assert.deepEqual(by["Loggia"], { value: "Loggia", label: "Loggia", tag: "zone" });
  assert.ok(!items.some((x) => /Corridor|Children/.test(x.label)), "no legend word in a label");
});

// ── outside: the walls card and the walls preview (P5) ──

const row = (over: Partial<PreviewApt>): PreviewApt => ({
  id: "F2-03", floor: 1, unit: "u3", type: "3r", area: 71.94, range: { min: 60, max: 80, inside: true }, outline: true, retyped: false, entrance_moved: false, changed: true, ...over,
});

test("the walls card: per changed apartment its type, area and the mix range; outside the range allowed; whose rooms follow", () => {
  const apts = [row({}), row({ id: "F2-04", area: 52.3, range: { min: 60, max: 80, inside: false } }), row({ id: "F2-05", changed: false }), row({ id: "F2-06", range: { min: null, max: null, inside: null } })];
  const carry = { carry: { "F2-03": {} }, notCarried: [{ apartment: "F2-04", why: "1 cell of its new outline has no room" }] };
  assert.deepEqual(wallsRows(apts, carry), [
    { id: "F2-03", text: "F2-03 3r · 71.9 m² (mix 60 to 80 m²)", outside: false, follow: "its rooms follow" },
    { id: "F2-04", text: "F2-04 3r · 52.3 m² (mix 60 to 80 m²)", outside: true, follow: "its design stays as it was, shown faded: 1 cell of its new outline has no room" },
    { id: "F2-06", text: "F2-06 3r · 71.9 m²", outside: false, follow: null },
  ]);
  assert.equal(OUTSIDE_RANGE, "outside the mix range: allowed after an edit");
  assert.deepEqual(wallsHead("S1", 3), ["Walls of S1", "3 steps"]);
  assert.deepEqual(wallsHead("S2", 1), ["Walls of S2", "1 step"]);
  assert.deepEqual(aptChip({ id: "F2-03", type: "3r", area: 71.94 }), ["F2-03", "3r", "71.9 m²"]);
  assert.deepEqual(typeChoices([{ id: "t2", name: "2r", minArea: 45, maxArea: 60 }, { id: "t3", name: "3r", minArea: 60, maxArea: 80 }], "3r"), [
    { name: "2r", range: "45 to 60 m²", on: false },
    { name: "3r", range: "60 to 80 m²", on: true },
  ]);
  assert.equal(
    savedWords({ id: "S2", from: "S1", carried: [{ apartment: "F2-03" }, { apartment: "F2-04" }], not_carried: [{ apartment: "F2-05", why: "x" }], not_fitting: ["F2-04", "F2-05"] }),
    "Saved as S2 (from S1); the rooms of F2-03 and F2-04 followed (being measured); the designs of F2-05 did not follow; F2-05 has no design that fits now",
  );
  assert.equal(savedWords({ id: "S2", from: "S1", again: true }), "S2 has these walls already: opened again");
});

test("the walls preview: one request in flight, a newer list waits and replaces the one waiting; every answer handed back with its tag; her export sent once asked for", async () => {
  const sent: { ops: unknown[]; doc: boolean }[] = [];
  const gates: (() => void)[] = [];
  const io = {
    call: async <T,>(name: string, body: unknown): Promise<T> => {
      assert.equal(name, "walls_preview");
      const b = body as { ops: unknown[]; doc?: unknown };
      sent.push({ ops: b.ops, doc: "doc" in b });
      if (!("doc" in b) && sent.length === 1) throw new Error("S1 has no export.json (it was chosen before the walls could be moved): send doc, her export of it");
      await new Promise<void>((ok) => gates.push(ok));
      return { from: "S1", floors: [], apartments: [], problems: [], refused: [], notes: [], changed: [], entrances: {}, types: [], tag: b.ops.length } as unknown as T;
    },
  };
  const got: unknown[] = [];
  const errors: string[] = [];
  const p = new Previewer(io, { folder: "f", from: "S1", doc: () => ({ format: "apartment-mix-layouts" }) }, (tag) => got.push(tag), (_t, e) => errors.push(e));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  p.ask([1], "k1");
  await tick();
  p.ask([1, 2], "k2");
  p.ask([1, 2, 3], "k3");   // replaces k2, which never goes
  await tick();
  assert.deepEqual(sent.map((x) => x.ops.length), [1, 1], "the first asked without her export, then again with it");
  assert.equal(sent[1].doc, true);
  gates.shift()!();
  await tick();
  await tick();
  assert.deepEqual(got, ["k1"]);
  assert.deepEqual(sent.map((x) => x.ops.length), [1, 1, 3], "the latest list only");
  assert.equal(sent[2].doc, true, "her export with every request from then on");
  gates.shift()!();
  await tick();
  await tick();
  assert.deepEqual(got, ["k1", "k3"]);
  assert.deepEqual(errors, []);
  p.stop();
  p.ask([9], "late");
  assert.equal(sent.length, 3, "nothing after stop");
});

// ── the problems to fix (H091): the server's answers on the editor's fixture plans (problems.json, written and kept
// current by tests/integration/test_studio_problems.py), worded as the card shows them; since H127 (AP49) the
// areas, widths and furniture of the room inside the walls, since H132 (AP50) against the minimums less the wall
// allowance (9.04 m2 for a bedroom's 10, worded to one decimal; 2.35 m for 2.5) ──

type Case = { apartment: string; plan: EditPlan; check: Verdict };
const CASES: Record<string, Case> = JSON.parse(readFileSync(new URL("../fixtures/edit/problems.json", import.meta.url), "utf-8"));
const shown = (plan: EditPlan) => {
  const names = roomNames(plan);
  return (ch: string) => (names[ch] ? roomShort(names[ch]) : null);
};
const lines = (c: string) => problemLines(CASES[c].check, shown(CASES[c].plan));
const texts = (c: string) => lines(c).map((p) => p.text);

test("the problems name the room as the canvas does, what is wrong and the numbers, most specific first", () => {
  const ps = lines("F1-05 dense");
  assert.deepEqual(ps.map((p) => [p.room, p.text, p.title]), [
    ["d", "Bedroom 2: 8.5 m², at least 9.0 m²", "Minimum room areas"],
    ["c", "Child: 7.0 m², at least 7.2 m²", "Minimum room areas"],
    ["c", "Child: no window, it has no facade; at least 1.25 m of facade", "Window in every habitable room"],
    // one furniture line since IN29, titled Furniture score (before: Minimum furniture score and Furniture quality threshold);
    // under the furniture set in force (IN46, IN47) Bedroom 2 takes its bed; on T2-core's F1-05 (rebuild R4, pinned from the
    // server's answer in problems.json) the score was 77.1 and the living room found no place for its sofa (on the old
    // building's F1-07: 74.7, no place for Dining); since 2026-12-20, under furnisher-8b81e91, the living room takes a
    // fallback (a table for 4 and the sofa without armchairs, 15 points off) and the score is 85.7
    ["w", "WC: the furniture does not fit: no place for Sinc", "Furniture score"],
    ["c", "Child: the furniture does not fit: no place for Bed", "Furniture score"],
    [null, "The entrance is 3 cell sides wide (1.88 m), at most 2 (1.25 m)", "Entrance position and width"],
    // F1-05 is a 4-room type (the old F1-07 a 3-room one): the dense plan's rooms lack a child's room for it
    [null, "A Child is missing for the apartment type", "Rooms of the apartment type"],
    [null, "More rooms than the apartment type has: Bedroom, Hall and WC", "Rooms of the apartment type"],
    ["c", "Furniture score 85.7, the threshold is 90: lowest rooms Child 30, WC 50, Bedroom 2 83", "Furniture score"],
    // H211 (IN48, IN49): the line Living room without a dining table left the master again (H208 named it here by its
    // own title, as it shared D1a 3 with the furniture score)
  ]);
  // every line not met is explained by a problem: no title-only line is left over
  const titles = new Set(ps.map((p) => p.title));
  for (const f of CASES["F1-05 dense"].check.failed) assert.ok(titles.has(f.title), f.title);
});

test("the furniture: the steps a room finds no place for, and the score against its threshold with the lowest rooms", () => {
  const t = texts("F1-05 living room small");
  assert.ok(t.includes("Living: the furniture does not fit: no place for Sofa and Dining"), t.join("\n"));
  // the furniture set in force (IN46, IN47): 80.4 on T2-core's F1-05 (78.4 on the old building's F1-07; before IN46: 72.0)
  assert.ok(t.includes("Furniture score 80.4, the threshold is 90: lowest rooms Living 0, Child 30, WC 50"), t.join("\n"));
  const score = lines("F1-05 living room small").find((p) => p.text.startsWith("Furniture score"))!;
  assert.equal(score.room, "l", "a click on the score selects the lowest room");
  assert.ok(t.indexOf("Living: 6.5 m², at least 14.7 m²") < t.indexOf("Furniture score 80.4, the threshold is 90: lowest rooms Living 0, Child 30, WC 50"));
});

test("a room too narrow or too small, without a door, out of reach; the entrance into a WC", () => {
  assert.ok(texts("F1-05 bedroom narrow").includes("Bedroom 2: 1.1 m wide, at least 2.35 m"));
  assert.ok(texts("F1-05 bedroom narrow").includes("Bedroom 2: 4.0 m², at least 9.0 m²"));
  assert.ok(texts("F1-05 bedroom narrow").includes("Bedroom 2: 3.3 times as long as wide, at most 2.5"));
  const wc = lines("F1-05 WC without door");
  assert.deepEqual(wc.filter((p) => p.room === "w").map((p) => p.text), ["WC: cannot be reached from the entrance, no door or opening leads to it",
    "WC: not reachable from the entrance"]);
  const ent = lines("F1-05 entrance into a WC").find((p) => p.text.startsWith("The entrance opens"))!;
  assert.deepEqual([ent.room, ent.text, ent.title], ["x", "The entrance opens into the WC 2; it must open into the Hall, Living or Studio", "Room behind the entrance"]);
  assert.ok(texts("F1-05 entrance into a WC").includes("More rooms than the apartment type has: Bedroom, Hall and 2 WC"));
});

test("a room in pieces, with a hole, a pinch; a missing room and kitchen; a door's form; a kitchen away from the living room", () => {
  const h = texts("F1-06 holes");
  for (const x of ["WC: in 2 pieces, it must be one", "Living: 2 holes and 1 pinch point, none allowed", "WC: 1 pinch point, none allowed", "WC: 0.48 m wide, at least 1.1 m",
    "A Bedroom is missing for the apartment type", "Exactly one kitchen (Kitchen or Open kitchen), the plan has 0"]) assert.ok(h.includes(x), x);
  const r = texts("F2-01 rich");
  for (const x of ["The door from the Bedroom into the Bath: 1 cell side wide (0.63 m), it must be 2 (1.25 m)",
    "The door from the Living into the Bedroom: 1 cell side wide (0.63 m), it must be 2 (1.25 m)", "The opening between the Living and the Kitchen: 0.63 m wide, at least 1.25 m",
    "Bath: cannot be reached from the entrance, no door or opening leads to it", "Bath: the furniture does not fit: no place for Toilet and Sinc",
    "The entrance opens into a kitchen (the Kitchen), never allowed"]) assert.ok(r.includes(x), x);
});

test("every room problem is named from the plan's letters, and a room the plan no longer has by its type", () => {
  for (const [c, x] of Object.entries(CASES)) {
    for (const p of lines(c)) if (p.room) assert.ok(p.room in x.plan.legend, `${c}: ${p.room}`);
  }
  const gone = problemLines(CASES["F1-05 dense"].check, () => null);
  assert.equal(gone[0].text, "Bedroom: 8.5 m², at least 9.0 m²");
});

test("a failure without details falls back to its title, a line not met without failures to its title, an older answer to the titles", () => {
  const odd: Failure = { rule: "R99", title: "a rule the card does not know", room: null, text: "R99 v1 (a rule the card does not know)", failed: [] };
  const check: Verdict = {
    valid: false,
    target_met: false,
    failed: [
      { id: "odd", title: "An odd line", why: "R99: fail", rules: ["R99"] },
      { id: "loggia", title: "Loggia in larger apartments", why: "the plan has no zone of the type 'Loggia'", rules: ["ZONE"] },
      { id: "n", title: "No details", why: "R7: fail", rules: ["R7"] },
    ],
    failures: [odd, { rule: "R2", title: "minimum area per room type", room: "b", room_type: "Bedroom", value: null, param: null, text: "R2 v1 (minimum area per room type) room 'b' (Bedroom)" }],
    furnisher: null,
  };
  const ps = problemLines(check, (ch) => (ch === "b" ? "Bedroom 1" : null));
  assert.deepEqual(ps.map((p) => [p.text, p.title, p.room]), [
    ["A rule the card does not know (R99 v1 (a rule the card does not know))", "An odd line", null],
    ["Bedroom 1: Minimum area per room type (R2 v1 (minimum area per room type) room 'b' (Bedroom))", null, "b"],
    ["Loggia in larger apartments: the plan has no zone of the type 'Loggia'", null, null],
    ["No details", null, null],
  ]);
  const older: Verdict = { valid: false, target_met: false, failed: [{ id: "c1", title: "Bedroom size", why: null }] };
  assert.deepEqual(problemLines(older, () => null), [{ text: "Bedroom size", room: null, title: null }]);
  assert.deepEqual(problemLines(null, () => null), []);
});

test("a line the studio judges itself shows the server's words as they are, in English and German", () => {
  const over = "Loggia 'z' has 7 m², above 5 m² for 2 rooms";
  const check: Verdict = {
    valid: true,
    target_met: false,
    failed: [
      { id: "loggia-largest-area", title: "Largest loggia", why: over, rules: [], kind: "own", parts: [over], room: null },
      { id: "loggia", title: "Loggia", why: "depth (clear width) 1.25 m, at least 1.5 m; area 5.47 m2, at least 6 m2", rules: [], kind: "zone", room: "z",
        parts: ["depth (clear width) 1.25 m, at least 1.5 m", "area 5.47 m2, at least 6 m2"] },
      { id: "apartment-living-area", title: "Apartment living area", why: "the plan's rooms were not measured", rules: [], kind: "own", no_verdict: true,
        parts: ["the plan's rooms were not measured"] },
    ],
    failures: [],
    furnisher: null,
  };
  const name = (ch: string) => (ch === "z" ? "Loggia" : null);
  const texts = [`Largest loggia: ${over}`, "Loggia: depth (clear width) 1.25 m, at least 1.5 m", "Loggia: area 5.47 m2, at least 6 m2",
    "Apartment living area: no verdict (the plan's rooms were not measured)"];
  // the server's lines, each with its room
  const sent = [
    { text: texts[0], room: "z", title: null, line: "loggia-largest-area", code: "problem.line.why",
      params: { line: "loggia-largest-area", why: { text: over, code: "check.own.loggia_max.over", params: { c: "z", a: 7, top: 5, n: 2 } } } },
    { text: texts[1], room: "z", title: null, line: "loggia", code: "problem.zone",
      params: { room: "Loggia", nr: "", why: { text: "depth (clear width) 1.25 m, at least 1.5 m", code: "check.zone.depth", params: { d: 1.25, m: 1.5 } } } },
    { text: texts[2], room: "z", title: null, line: "loggia", code: null, params: {} },
    { text: texts[3], room: null, title: null, line: "apartment-living-area", code: null, params: {} },
  ];
  const english = problemLines({ ...check, problems: sent as Verdict["problems"] }, name);
  assert.deepEqual(english, sent.map((p) => ({ text: p.text, room: p.room, title: null })));
  // an answer without the server's lines says the same; only a room no field names is not known
  assert.deepEqual(problemLines(check, name).map((p) => [p.text, p.room]), [[texts[0], null], [texts[1], "z"], [texts[2], "z"], [texts[3], null]]);
  assert.ok(!english.some((p) => p.text.includes("Loggia Loggia")));
  const table = (lang: string) => JSON.parse(readFileSync(new URL(`../../../../../stc/src/stc/text/${lang}.json`, import.meta.url), "utf8"));
  const [en, de] = [table("en"), table("de")];
  const names = Object.fromEntries(Object.keys(en.names).map((k) => [k, { ...en.names[k], ...de.names[k] }]));
  setServerTables({ lang: "de", sentences: de.sentences, names });
  setLang("de");
  try {
    assert.deepEqual(problemLines({ ...check, problems: sent as Verdict["problems"] }, name).slice(0, 2).map((p) => p.text),
      ["Größte Loggia: Loggia „z“ mit 7 m², Höchstwert 5 m² für 2 Zimmer", "Loggia: Tiefe (lichte Breite) 1,25 m, mindestens 1,5 m"]);
  } finally {
    setLang("en");
  }
});

// the card itself: the problems under the verdict, a click on one selects its room

type El = ReactElement<{ className?: string; onClick?: () => void; children?: ReactNode }>;
const props = (over: Partial<CardProps> = {}): CardProps => {
  const c = CASES["F1-05 WC without door"];
  const view = answeredView(askedView(null, 2), done(2, { check: c.check, bar: { furniture_score: 77.6 } }), 2)!.view;
  return {
    apartment: "F1-07", variant: "J4-A", steps: 2, view, notes: [], canUndo: true, canRedo: false, dirty: true, saving: false, error: null,
    folded: false, showFailed: true, roomName: shown(c.plan), grid: 0.625, onRoom: () => {}, selected: null, onAll: () => {}, onFold: () => {}, onFailed: () => {}, onUndo: () => {},
    onRedo: () => {}, onSave: () => {}, onDiscard: () => {}, ...over,
  };
};
const html = (p: CardProps) => renderToString(createElement(EditCard, p)).replace(/<!-- -->/g, "");
function buttons(node: ReactNode, out: El[] = []): El[] {
  if (Array.isArray(node)) for (const n of node) buttons(n, out);
  else if (node && typeof node === "object" && "props" in node) {
    const el = node as El;
    if (el.type === "button") out.push(el);
    buttons(el.props.children, out);
  }
  return out;
}

test("the card lists the problems under the verdict, each with its line in small type; folded or hidden it does not", () => {
  const h = html(props());
  // 7 lines since H211 took the line Living room without a dining table out of the master (H206 to H208: 8)
  assert.ok(h.includes(`Not valid: ${CASES["F1-05 WC without door"].check.failed.length} lines not met`) && CASES["F1-05 WC without door"].check.failed.length === 7, h);
  assert.ok(h.includes(">WC: not reachable from the entrance</button><small>Rooms reached through circulation</small>"), h);
  assert.ok(h.includes(">The entrance is 3 cell sides wide (1.88 m), at most 2 (1.25 m)</span><small>Entrance position and width</small>"), h);
  assert.ok(!html(props({ showFailed: false })).includes("WC: not reachable from the entrance"));
  assert.ok(!html(props({ folded: true })).includes("WC: not reachable from the entrance"));
  const valid = answeredView(null, done(3), 3)!.view;
  assert.ok(!html(props({ view: valid })).includes("ex-failed"), "valid, target met: no list");
});

test("a click on a problem of a room selects that room; the verdict shows or hides the list", () => {
  const picked: string[] = [];
  let toggled = 0;
  const bs = buttons(EditCard(props({ onRoom: (ch) => picked.push(ch), onFailed: () => toggled++ })));
  bs.find((b) => b.props.className === "ex-problem" && b.props.children === "WC: not reachable from the entrance")!.props.onClick!();
  bs.find((b) => b.props.className === "ex-problem" && b.props.children === "Child: 7.0 m², at least 7.2 m²")!.props.onClick!();
  assert.deepEqual(picked, ["w", "c"]);
  bs.find((b) => String(b.props.className).startsWith("ex-verdict"))!.props.onClick!();
  assert.equal(toggled, 1);
});

test("with a room with problems selected the card lists only its problems and a link back to all of them", () => {
  let all = 0;
  const h = html(props({ selected: "w" }));
  const items = [...h.matchAll(/class="ex-problem"[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(items, ["WC: cannot be reached from the entrance, no door or opening leads to it", "WC: not reachable from the entrance"]);
  assert.ok(h.includes(`all ${lines("F1-05 WC without door").length} problems`), h);
  const back = buttons(EditCard(props({ selected: "w", onAll: () => all++ }))).find((b) => b.props.className === "sn-linkbtn" && String(b.props.children).includes("problems"))!;
  back.props.onClick!();
  assert.equal(all, 1);
  // a room without problems selected, or none: every problem
  for (const sel of ["b", null]) {
    const n = [...html(props({ selected: sel })).matchAll(/class="ex-problem"/g)].length;
    assert.equal(n, lines("F1-05 WC without door").length, String(sel));
  }
});

test("a plan the studio cannot save yet (N2: lists before P3) keeps Save greyed, with the reason on it and in the notes line", () => {
  const why = "the studio cannot save a free-standing wall or an open piece of wall yet: undo the step that made it to save";
  const save = (p: CardProps) => buttons(EditCard(p)).find((b) => String(b.props.children).includes("Save as variant"))!;
  const b = save(props({ blocked: why })) as ReactElement<{ disabled?: boolean; title?: string }>;
  assert.equal(b.props.disabled, true);
  assert.equal(b.props.title, why);
  assert.ok(html(props({ blocked: why })).includes(`<span class="ex-err">${why}</span>`));
  const ok = save(props()) as ReactElement<{ disabled?: boolean; title?: string }>;
  assert.equal(ok.props.disabled, false);
  assert.ok(!html(props({ blocked: why, dirty: false })).includes(why), "nothing to save: no reason shown");
});

test("H212: a room the Furnisher lets do without its dining table says so with its 10 points, as problem_words.py does", () => {
  const rooms = {
    s: { score: 90, complete: true, missing_steps: [], missing_optional_words: "no dining table, 10 points off the room score" },
    b: { score: 70, complete: true, missing_steps: [] },
  };
  const names: Record<string, string> = { s: "Living", b: "Bath" };
  const check: Verdict = { valid: true, target_met: true, failed: [], failures: [], furnisher: { score: 85.2, complete: true, rooms, verdict: "furnisher" } };
  assert.deepEqual(furnitureNotes(check, (ch) => names[ch] ?? null), ["Living: no dining table, 10 points off the room score"]);
  assert.deepEqual(furnitureNotes(check, () => null), ["s: no dining table, 10 points off the room score"]);
  assert.deepEqual(furnitureNotes(null, () => null), []);
  assert.deepEqual(cardNotes({ resumed: null, notes: [], refused: null, flags: [], error: null, furniture: furnitureNotes(check, (ch) => names[ch] ?? null) }),
    ["Living: no dining table, 10 points off the room score."]);
  const fail: Failure = { rule: "D1a", failed: ["apartment.furn2.score"], text: "D1a: apartment.furn2.score 85.2 (needs >= 95)" };
  const low: Verdict = { ...check, valid: true, target_met: false, failures: [fail], failed: [{ id: "furniture-quality-threshold", title: "Furniture score", why: null, rules: ["D1a"] }] };
  assert.ok(problemLines(low, (ch) => names[ch] ?? null).map((p) => p.text)
    .includes("Furniture score 85.2, the threshold is 95: lowest rooms Bath 70, Living 90 (no dining table, 10 points off the room score)"));
});
