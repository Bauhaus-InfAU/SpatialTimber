// The brief panel's model with titles (DP22, H046): the title rule shared with the server (fixtures/brief_titles.json,
// also read by tests/unit/test_brief_titles.py), the list of titles, expand and collapse, the text edit round trip and
// the number edit, which never touches the title.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BRIEF_FILES, FILES, KNOWLEDGE_FILES, changeKey, cleanTitle, composeText, editSource, itemView, joinNumber, noticesOf, setAllOpen, setNumber, shortTitle, splitTitle,
  standardLine, standardSentence, titleList, toggleOpen,
} from "../src/brief/model";
import type { DesignFile, Item, StandardFile } from "../src/brief/model";

const here = path.dirname(fileURLToPath(import.meta.url));
type Case = { text: string; title: string; titled: boolean; sentence: string; numbers: string[] };
const CASES = (JSON.parse(readFileSync(path.join(here, "fixtures", "brief_titles.json"), "utf8")) as { cases: Case[] }).cases;
const numbersOf = (it: { text: string }) => itemView(it).segments.flatMap((s) => ("b" in s && /\d/.test(s.b) ? [s.b.trim()] : []));

test("the title rule gives the server's answers on the shared cases", () => {
  assert.ok(CASES.length >= 10);
  for (const c of CASES) {
    const v = itemView({ text: c.text });
    assert.deepEqual({ title: v.title, titled: v.titled, sentence: v.sentence, numbers: numbersOf({ text: c.text }) },
      { title: c.title, titled: c.titled, sentence: c.sentence, numbers: c.numbers }, c.text);
  }
});

test("a title with a digit is never a number; numbers right after the title are", () => {
  assert.deepEqual(splitTitle("**At most 8 corners.** Every room has at most **8** corners."), { title: "At most 8 corners.", sentence: "Every room has at most **8** corners." });
  assert.deepEqual(numbersOf({ text: "**Wide bedrooms.** **2** bedrooms of **3.125 m**." }), ["2", "3.125 m"]);
  assert.equal(splitTitle("**2** bathrooms.").title, null, "a line that starts with a number has no title");
  assert.equal(shortTitle("A ".repeat(50)).endsWith("..."), true);
});

const item = (id: string, text: string, ticked = true, origin: Item["origin"] = "master"): Item =>
  ({ kind: "item", id, ticked, text, segments: [], line: 1, origin });
const FILE: DesignFile = {
  title: "Criteria",
  intro: [],
  counts: { ticked: 2, total: 3 },
  blocks: [
    { kind: "heading", level: 2, text: "Sizes" },
    item("min-width", "**Minimum room widths.** Every room is at least **2.5 m** wide."),
    item("own-sun", "**Morning sun.** Bedrooms get **2 h** of sun.", false, "own"),
    { kind: "heading", level: 2, text: "Light" },
    { ...item("window", "Every habitable room has a window. It owns **1.25 m** of wall."), master_title: "Window in every habitable room." },
  ],
};

test("the list of titles, under the headings, with tick and origin", () => {
  const l = titleList(FILE);
  assert.deepEqual(l.map((s) => s.heading), ["Sizes", "Light"]);
  assert.deepEqual(l[0].items, [
    { id: "min-width", title: "Minimum room widths.", titled: true, ticked: true, origin: "master" },
    { id: "own-sun", title: "Morning sun.", titled: true, ticked: false, origin: "own" },
  ]);
  assert.deepEqual(l[1].items[0], { id: "window", title: "Window in every habitable room.", titled: false, ticked: true, origin: "master" });
});

test("expand and collapse one item, and all of one tab", () => {
  let open = toggleOpen(new Set(), changeKey("criteria", "own-sun"));
  assert.deepEqual([...open], ["criteria:own-sun"]);
  open = toggleOpen(open, "criteria:own-sun");
  assert.equal(open.size, 0);
  open = setAllOpen(new Set(["goals:g1"]), "criteria", FILE, true);
  assert.deepEqual([...open].sort(), ["criteria:min-width", "criteria:own-sun", "criteria:window", "goals:g1"]);
  open = setAllOpen(open, "criteria", FILE, false);
  assert.deepEqual([...open], ["goals:g1"], "the other tabs keep theirs");
});

test("the text edit round trip: title and sentence in, the same out", () => {
  const it = FILE.blocks[1] as Item;
  const src = editSource(it);
  assert.deepEqual(src, { title: "Minimum room widths.", sentence: "Every room is at least **2.5 m** wide." });
  assert.equal(composeText(src.title, src.sentence), it.text);
  const t2 = composeText("  Wider   rooms ", "Every room is at least **2.75 m** wide.");
  assert.equal(t2, "**Wider rooms.** Every room is at least **2.75 m** wide.");
  assert.deepEqual(splitTitle(t2 as string), { title: "Wider rooms.", sentence: "Every room is at least **2.75 m** wide." });
  assert.deepEqual(editSource(FILE.blocks[4] as Item), { title: "Window in every habitable room.", sentence: "Every habitable room has a window. It owns **1.25 m** of wall." });
  assert.deepEqual(editSource({ text: "No title here." }), { title: "", sentence: "No title here." });
  for (const bad of ["", "   ", "two *stars*", "123"]) assert.ok("error" in cleanTitle(bad), bad);
  assert.equal(composeText("", "x"), null);
});

test("a number edit changes the sentence's number by index, never the title", () => {
  const text = "**At most 8 corners.** Every room has at most **8** corners and **2** doors.";
  const v = itemView({ text });
  const bolds = v.segments.flatMap((s) => ("b" in s ? [s.b] : []));
  assert.deepEqual(bolds, ["8", "2"]);
  assert.equal(setNumber(text, 0, joinNumber(bolds[0], "6") as string), "**At most 8 corners.** Every room has at most **6** corners and **2** doors.");
  assert.equal(setNumber(text, 1, "3"), "**At most 8 corners.** Every room has at most **8** corners and **3** doors.");
  assert.equal(setNumber(text, 2, "1"), null);
  assert.equal(joinNumber("16 m²", "18"), "18 m²");
});

// IN75 (H269): the criteria in step 1, the design knowledge without them, and the line over a file against the standard
test("the criteria belong to the brief; the design knowledge holds goals, strategies and measures", () => {
  assert.deepEqual([...BRIEF_FILES], ["criteria"]);
  assert.deepEqual([...KNOWLEDGE_FILES], ["goals", "strategies", "measures"]);
  assert.deepEqual([...BRIEF_FILES, ...KNOWLEDGE_FILES].sort(), [...FILES].sort());
});

test("the line over a file says whether it follows the standard or was changed in the project", () => {
  const base: StandardFile = { file: "criteria", state: "follows", standard_date: "2026-11-24", base_date: "2026-11-24", current: true, standard_changed_since: null, differs: [] };
  assert.equal(standardLine(undefined), null);
  const f = standardLine(base);
  assert.ok(f && !f.changed && f.text.includes("Follows the standard of 2026-11-24"), f?.text);
  const line = { file: "criteria", id: "min-room-width", change: "number", before: "x", after: "y", words: "min-room-width changed: 2.5 m -> 2.75 m" };
  const c = standardLine({ ...base, state: "changed", current: false, standard_changed_since: true, differs: [line, { ...line, change: "added", words: "loggia-entry added" }] });
  assert.ok(c && c.changed, c?.text);
  assert.ok(c.text.includes("Changed in this project") && c.text.includes("2 entries differ from the standard of 2026-11-24") && c.text.includes("has changed since"), c.text);
  const one = standardLine({ ...base, state: "changed", current: false, standard_changed_since: false, differs: [line] });
  assert.ok(one && one.text.includes("1 entry differs") && !one.text.includes("has changed since"), one?.text);
  assert.ok(standardLine({ ...base, state: "missing" })?.changed);
  // IN121 (H355): the panel says nothing while a file follows the standard, and one plain sentence where it differs
  assert.equal(standardSentence(base, "goals"), null, "nothing needs saying");
  assert.equal(standardSentence(undefined, "goals"), null);
  const g = standardSentence({ ...base, file: "goals", state: "changed", current: false, standard_changed_since: false, differs: [line] }, "goals");
  assert.equal(g?.text, "This project's goals differ from the standard (1 change).");
  assert.equal(g?.use, true);
  assert.equal(standardSentence({ ...base, state: "missing" }, "measures")?.text, "This project has no measures file.");
});

test("the notices of a file, newest first", () => {
  const v = { files: {}, measuring: false, notices: [
    { at: "2026-11-26T10:00:00", kind: "standard", line: "a", files: ["criteria", "goals"] },
    { at: "2026-11-26T11:00:00", kind: "standard", line: "b", files: ["goals"] },
    { at: "2026-11-26T12:00:00", kind: "standard", line: "c", files: ["criteria"] },
  ] };
  assert.deepEqual(noticesOf(v, "criteria").map((n) => n.line), ["c", "a"]);
  assert.deepEqual(noticesOf(v, "measures"), []);
  assert.deepEqual(noticesOf(undefined, "criteria"), []);
});

test("H278: the criteria's table between the lines is drawn as a table that scrolls in its own box, the id comments dropped", async () => {
  const { tableOf } = await import("../src/brief/model");
  const { Para } = await import("../src/ui/BriefPanel");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const text = ["| Type | Allowed | Max. area (m²) |", "|---|---|---|", "| Bedroom <!-- id: type-bedroom --> | [x] | 23.53 |", "| Loggia <!-- id: loggia --> | [ ] | |"].join(String.fromCharCode(10));
  assert.deepEqual(tableOf(text), { head: ["Type", "Allowed", "Max. area (m²)"], rows: [["Bedroom", "yes", "23.53"], ["Loggia", "no", ""]] });
  assert.equal(tableOf("Some words that run on."), null);
  assert.equal(tableOf("| a | b | c |"), null, "one row is no table");
  const html = renderToStaticMarkup(createElement(Para, { text }));
  assert.match(html, /class="bp-table st-scroll"><table class="st-table">/);
  assert.match(html, /<th>Type<\/th>/);
  assert.ok(!html.includes("|") && !html.includes("&lt;!--"), html);
  assert.equal(renderToStaticMarkup(createElement(Para, { text: "Words." })), '<p class="bp-para">Words.</p>');
});
