// The research sheet (AP69, H167): research text formatted and made safe (src/studio/markdown.ts), which documents open in
// the sheet and from where (src/studio/documents.ts), Esc closes it before the canvas sees the key, and the sheet's frame,
// text and sources as rendered (src/ui/ResearchSheet.tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { checkHtml, renderMarkdown, renderPlain, safeHref } from "../src/studio/markdown";
import { docTextUrl, isMarkdownName, researchBy, sheetKey, uploadInSheet } from "../src/studio/documents";
import { MdDoc, ResearchSheet, SourceList } from "../src/ui/ResearchSheet";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const src = (p: string) => readFileSync(path.join(HERE, "..", "src", p), "utf8");

const NASTY = [
  "# Room depth",
  "",
  "Before <script>window.__ran = 1</script> after, and <img src=x onerror=\"window.__ran = 2\"> inline.",
  "",
  "<div onclick=\"window.__ran = 3\"><iframe src=\"https://evil.example\"></iframe></div>",
  "",
  "<svg onload=\"window.__ran = 4\"></svg><style>body{display:none}</style>",
  "",
  "[js](javascript:window.__ran=5) [js2](  JaVaScRiPt:alert(1)) [tab](java\tscript:alert(1)) [data](data:text/html,<b>x</b>) [vb](vbscript:msgbox) [ent](&#106;avascript:alert(1))",
  "",
  "![pic](javascript:alert(1)) ![remote](https://example.org/a.png \"t\")",
  "",
  "<a href=\"javascript:alert(1)\">raw link</a> <b onmouseover=\"x()\">bold?</b>",
].join("\n");

test("nothing in a research's text runs: raw HTML is shown as letters, unsafe links are their text alone", () => {
  const h = renderMarkdown(NASTY);
  assert.deepEqual(checkHtml(h), []);
  assert.doesNotMatch(h, /<script|<img|<iframe|<svg|<style|<div|<b[ >]/i);
  assert.doesNotMatch(h, /<[a-z][^>]*\son\w+\s*=/i, "no event attribute inside a real tag (as letters in the text it is harmless)");
  assert.doesNotMatch(h, /href="\s*(javascript|data|vbscript):/i);
  assert.match(h, /&lt;script&gt;window.__ran = 1&lt;\/script&gt;/, "the script is shown as its letters");
  assert.match(h, /&lt;img src=x onerror=&quot;window.__ran = 2&quot;&gt;/);
  for (const w of ["js", "js2", "tab", "data", "vb", "ent"]) assert.match(h, new RegExp(`\\b${w}\\b`), `the link ${w} keeps its text`);
  assert.match(h, /<span class="md-pic">picture: pic<\/span>/, "an unsafe picture is its words");
  assert.match(h, /<a class="md-pic" href="https:\/\/example.org\/a.png" target="_blank" rel="noopener noreferrer">picture: remote<\/a>/, "a picture is not loaded, it is a link");
});

test("safeHref: http, https, mailto, relative and anchors pass; every other scheme and hidden schemes do not", () => {
  for (const ok of ["https://a.de/x?y=1", "http://a.de", "mailto:a@b.de", "#sources", "notes/a.md", "/api/x"]) assert.equal(safeHref(ok), ok, ok);
  for (const no of ["javascript:alert(1)", " JAVASCRIPT:alert(1)", "java\nscript:x", "java\u0000script:x", "data:text/html,x", "vbscript:x", "file:///c:/x", "&#106;avascript:x", "%6a%61vascript:x", "", null, undefined]) {
    assert.equal(safeHref(no as string), null, String(no));
  }
});

test("tables, headings, lists, emphasis, code, quotes and links are formatted; links open in a new tab", () => {
  const h = renderMarkdown([
    "# Room depth rules in Weimar", "", "## Findings", "", "Text with **bold**, *italics*, ~~gone~~ and `code`.", "",
    "| Rule | Depth |", "|:--|--:|", "| Bedroom | 4.5 m |", "| Living | 6.0 m |", "", "- one", "- two", "  1. nested", "",
    "1. first", "2. second", "", "> a quote", "", "```", "x < 1", "```", "", "See [the code](https://example.org/bauordnung \"BauO\") and <https://auto.example/x>.", "", "---",
  ].join("\n"));
  assert.deepEqual(checkHtml(h), []);
  assert.match(h, /<h1>Room depth rules in Weimar<\/h1>/);
  assert.match(h, /<h2>Findings<\/h2>/);
  assert.match(h, /<strong>bold<\/strong>/);
  assert.match(h, /<em>italics<\/em>/);
  assert.match(h, /<del>gone<\/del>/);
  assert.match(h, /<code>code<\/code>/);
  assert.match(h, /<table>[\s\S]*<th align="left">Rule<\/th>[\s\S]*<th align="right">Depth<\/th>[\s\S]*<td align="right">4.5 m<\/td>[\s\S]*<\/table>/);
  assert.match(h, /<ul>\s*<li>one<\/li>/);
  assert.match(h, /<ol>\s*<li>nested<\/li>/);
  assert.match(h, /<blockquote>\s*<p>a quote<\/p>/);
  assert.match(h, /<pre><code>x &lt; 1\n<\/code><\/pre>/);
  assert.match(h, /<a href="https:\/\/example.org\/bauordnung" title="BauO" target="_blank" rel="noopener noreferrer">the code<\/a>/);
  assert.match(h, /<a href="https:\/\/auto.example\/x" target="_blank" rel="noopener noreferrer">https:\/\/auto.example\/x<\/a>/);
  assert.match(h, /<hr>/);
  assert.match(renderMarkdown("[top](#top)"), /<a href="#top">top<\/a>/, "an anchor stays in the sheet");
});

test("checkHtml catches what may not come out (the test's own check is not blind)", () => {
  assert.deepEqual(checkHtml('<p onclick="x">a</p>'), ["attribute onclick on <p>"]);
  assert.deepEqual(checkHtml("<script>x</script>"), ["tag <script>", "tag <script>"]);
  assert.deepEqual(checkHtml('<a href="javascript:x">a</a>'), ['address "javascript:x"']);
});

test("a plain text upload is shown as its letters with its lines", () => {
  assert.equal(renderPlain("a <b>\nc & d"), '<pre class="md-plain">a &lt;b&gt;\nc &amp; d</pre>');
});

test("which documents open in the sheet: research always, ready text uploads; PDFs and pictures keep their new tab", () => {
  const up = (name: string, kind: string, status = "ready", files = ["text.md"]) => ({ name, kind, status, files });
  assert.equal(uploadInSheet(up("notes.md", "text")), true);
  assert.equal(uploadInSheet(up("notes.txt", "text")), true);
  assert.equal(uploadInSheet(up("rooms.csv", "text")), true);
  assert.equal(uploadInSheet(up("plan.pdf", "pdf", "ready", ["text.md", "pages/p001.png"])), false);
  assert.equal(uploadInSheet(up("photo.png", "picture", "ready", ["image.png"])), false);
  assert.equal(uploadInSheet(up("notes.md", "text", "reading", [])), false);
  assert.equal(isMarkdownName("Notes.MD"), true);
  assert.equal(isMarkdownName("notes.markdown"), true);
  assert.equal(isMarkdownName("notes.txt"), false);
  assert.equal(docTextUrl("C:/p/Design Demo", { kind: "research", id: "N1" }), "/api/studio/research_text?folder=C%3A%2Fp%2FDesign%20Demo&id=N1");
  assert.equal(docTextUrl("F", { kind: "upload", id: "U2" }), "/api/studio/upload_file?folder=F&id=U2&path=text.md");
  assert.equal(researchBy({ job: "J12" }, "task"), "task J12");
  assert.equal(researchBy({ job: null }, "task"), "saved by the studio agent");
});

test("Esc closes the sheet; other keys stay with the page", () => {
  assert.equal(sheetKey("Escape"), "close");
  assert.equal(sheetKey("Esc"), "close");
  for (const k of ["Enter", "Delete", "ArrowLeft", "z", " "]) assert.equal(sheetKey(k), null);
  // the sheet takes Esc in the capture phase and stops it, so the canvas's own Esc (which clears the selection) does not run
  const s = src("ui/ResearchSheet.tsx");
  assert.match(s, /addEventListener\("keydown", onKey, true\)/);
  assert.match(s, /stopImmediatePropagation\(\)/);
});

test("the sheet: the design sheet's frame and light look, the text formatted, the sources linked", () => {
  const sheet = renderToStaticMarkup(createElement(ResearchSheet, { folder: "F", doc: { kind: "research", id: "N1" }, onClose: () => {} }));
  assert.match(sheet, /<aside class="bp-drawer ds-drawer st-reveal rs-drawer" aria-label="Research N1" data-doc="N1">/);
  assert.match(sheet, /Reading N1 \.\.\./);
  assert.match(sheet, /aria-label="Close N1"/);
  const doc = renderToStaticMarkup(createElement(MdDoc, { text: "## A\n\n| x |\n|--|\n| 1 |\n\n<script>bad()</script>" }));
  assert.match(doc, /^<article class="md-doc"><h2>A<\/h2>/);
  assert.match(doc, /<table>/);
  assert.match(doc, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  const list = renderToStaticMarkup(createElement(SourceList, { sources: ["https://www.weimar.de/bau", "javascript:alert(1)"] }));
  assert.match(list, /Sources \(2\)/);
  assert.match(list, /<a href="https:\/\/www.weimar.de\/bau" target="_blank" rel="noopener noreferrer"><b>weimar.de<\/b> <span>https:\/\/www.weimar.de\/bau<\/span><\/a>/);
  assert.doesNotMatch(list, /href="javascript/);
  assert.equal(renderToStaticMarkup(createElement(SourceList, { sources: [] })), "");
});

test("where it opens from: the Documents panel, the chat's research line, a research task's sheet; no new tab for research", () => {
  const panel = src("ui/DocumentsPanel.tsx");
  assert.doesNotMatch(panel, /researchOpenUrl/, "research no longer opens as a raw page in a new tab");
  assert.match(panel, /openDoc\(\{ kind: "research", id: r\.id \}\)/);
  assert.match(panel, /uploadInSheet\(u\)[\s\S]*openDoc\(\{ kind: "upload", id: u\.id \}\)/);
  const chat = src("ui/Chat.tsx");
  assert.match(chat, /Saved as research of the project:[\s\S]*openDoc\(\{ kind: "research", id: r\.id \}\)/);
  const job = src("ui/JobSheet.tsx");
  assert.match(job, /s\.head\.kind === "research"[\s\S]*openDoc\(\{ kind: "research", id: s\.head\.id \}\)[\s\S]*<MdDoc text=\{s\.result\.report_md\}/);
  const app = src("ui/App.tsx");
  assert.match(app, /<DocSheetContext.Provider value=\{setDocOpen\}>/);
  assert.match(app, /\{docOpen && <ResearchSheet /);
});
