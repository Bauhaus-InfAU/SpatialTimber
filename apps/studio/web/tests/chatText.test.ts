// An agent's answer in the chat (studio/chatText.ts, ui/ChatText.tsx): `**bold**` is bold, lines that start with "- "
// or "* " are a list, blank lines part paragraphs, and everything else is the letters it is. Found 2026-12-18: an
// answer stood in the chat with its asterisks and dashes. No library, no HTML written by hand: React draws text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { blocksOf, inlineOf } from "../src/studio/chatText";
import { ChatText } from "../src/ui/ChatText";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const html = (text: string, muted = false) => renderToStaticMarkup(createElement(ChatText, { text, muted }));

test("bold: the words between two pairs of asterisks, the pairs gone", () => {
  assert.deepEqual(inlineOf("The **hall** is **2.5 m** wide."), [{ t: "The " }, { b: "hall" }, { t: " is " }, { b: "2.5 m" }, { t: " wide." }]);
  assert.deepEqual(inlineOf("**All of it**"), [{ b: "All of it" }]);
  assert.deepEqual(inlineOf("plain"), [{ t: "plain" }]);
  assert.deepEqual(inlineOf(""), []);
  assert.deepEqual(inlineOf("**a*b**"), [{ b: "a*b" }], "a single asterisk inside stays");
  assert.equal(html("The **hall** is wide."), '<p class="bc-reply">The <b>hall</b> is wide.</p>');
});

test("an unmatched pair of asterisks, an empty or a spaced one stay as they are", () => {
  assert.deepEqual(inlineOf("a ** b"), [{ t: "a ** b" }]);
  assert.deepEqual(inlineOf("**open and never closed"), [{ t: "**open and never closed" }]);
  assert.deepEqual(inlineOf("****"), [{ t: "****" }]);
  assert.deepEqual(inlineOf("2 ** 3 ** 4"), [{ t: "2 ** 3 ** 4" }], "a power sign with spaces is no bold");
  assert.deepEqual(inlineOf("**one** and **two"), [{ b: "one" }, { t: " and **two" }]);
  assert.equal(html("**open and never closed"), '<p class="bc-reply">**open and never closed</p>');
  // bold does not run over a line's end
  assert.deepEqual(blocksOf("**a\nb**"), [{ kind: "p", lines: [[{ t: "**a" }], [{ t: "b**" }]] }]);
});

test("a list: the lines that start with a dash or an asterisk and a space", () => {
  assert.deepEqual(blocksOf("- one\n- two\n* three"), [{ kind: "list", items: [[{ t: "one" }], [{ t: "two" }], [{ t: "three" }]] }]);
  assert.equal(html("- one\n- two"), '<ul class="bc-reply bc-list"><li>one</li><li>two</li></ul>');
  assert.equal(html("  - indented\n-\ttabbed"), '<ul class="bc-reply bc-list"><li>indented</li><li>tabbed</li></ul>');
  // no list: a dash without a space, a number, a rule, a bold word at the line's start, a lone dash
  for (const s of ["-5 %", "1. first", "---", "**Bold** start", "-", "- "]) assert.equal(blocksOf(s).every((b) => b.kind === "p"), true, s);
  assert.equal(html("**Bold** start"), '<p class="bc-reply"><b>Bold</b> start</p>');
});

test("paragraphs between blank lines; a line break inside one stays a line break", () => {
  assert.deepEqual(blocksOf("one\ntwo\n\n\nthree\r\n\r\nfour  "), [
    { kind: "p", lines: [[{ t: "one" }], [{ t: "two" }]] },
    { kind: "p", lines: [[{ t: "three" }]] },
    { kind: "p", lines: [[{ t: "four" }]] },
  ]);
  assert.equal(html("one\ntwo\n\nthree"), '<p class="bc-reply">one\ntwo</p><p class="bc-reply">three</p>');
  assert.deepEqual(blocksOf(""), []);
  assert.deepEqual(blocksOf(null), []);
  assert.deepEqual(blocksOf(" \n\n "), []);
  assert.equal(html(""), "");
  assert.match(readFileSync(path.join(src, "styles", "brief.css"), "utf8"), /\.bc-reply \{[^}]*white-space: pre-wrap/, "the paragraph keeps its line breaks");
});

test("mixed: a sentence, a list with bold in it, a closing sentence", () => {
  const text = "I changed **two** lines:\n- **Hall.** at most **1.5 m** wide\n- the bath gets a window\nNothing else moved.\n\nShall I run it?";
  assert.deepEqual(blocksOf(text).map((b) => b.kind), ["p", "list", "p", "p"]);
  assert.equal(
    html(text),
    '<p class="bc-reply">I changed <b>two</b> lines:</p>' +
      '<ul class="bc-reply bc-list"><li><b>Hall.</b> at most <b>1.5 m</b> wide</li><li>the bath gets a window</li></ul>' +
      '<p class="bc-reply">Nothing else moved.</p><p class="bc-reply">Shall I run it?</p>',
  );
  assert.equal(html("- a\n\n- b"), '<ul class="bc-reply bc-list"><li>a</li></ul><ul class="bc-reply bc-list"><li>b</li></ul>');
  assert.equal(html("still **working**\n- step", true), '<p class="bc-reply muted">still <b>working</b></p><ul class="bc-reply muted bc-list"><li>step</li></ul>');
});

test("angle brackets, HTML and the other marks are shown as text, never run", () => {
  const out = html('<script>alert(1)</script> and <b>x</b> **<img src=x onerror=alert(1)>**\n- <i>item</i> & "quotes"');
  assert.equal(
    out,
    '<p class="bc-reply">&lt;script&gt;alert(1)&lt;/script&gt; and &lt;b&gt;x&lt;/b&gt; <b>&lt;img src=x onerror=alert(1)&gt;</b></p>' +
      '<ul class="bc-reply bc-list"><li>&lt;i&gt;item&lt;/i&gt; &amp; &quot;quotes&quot;</li></ul>',
  );
  assert.doesNotMatch(out, /<script|<img|<i>/);
  // no heading, table, code, link or emphasis is read: their marks stay
  for (const s of ["# Heading", "| a | b |", "`code`", "[link](http://x.example)", "*one star*", "_under_", "> quote"]) {
    assert.deepEqual(blocksOf(s), [{ kind: "p", lines: [[{ t: s }]] }], s);
  }
  // the renderer writes no HTML itself and takes no library
  for (const f of ["studio/chatText.ts", "ui/ChatText.tsx"]) {
    const code = readFileSync(path.join(src, f), "utf8");
    assert.doesNotMatch(code, /dangerouslySetInnerHTML|innerHTML/, f);
    assert.deepEqual([...code.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]).filter((m) => !m.startsWith(".") && m !== "react"), [], f);
  }
  // the chat draws an answer and its live lines through it
  const chat = readFileSync(path.join(src, "ui", "Chat.tsx"), "utf8");
  assert.match(chat, /\{t\.reply \? <ChatText text=\{t\.reply\} \/> :/);
  assert.match(chat, /<ChatText key=\{i\} text=\{x\} muted \/>/);
  assert.doesNotMatch(chat, /<p className="bc-reply">\{t\.reply\}<\/p>/);
});
