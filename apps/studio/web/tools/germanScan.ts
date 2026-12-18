// Finds the English a visitor would read that is still written into a source file, outside the text tables
// (src/texts). Used by tests/german.test.ts (the files that are done stay clean) and, run by hand, for a count of what
// is left: `node --import ./tests/setup/dedupe.mjs --import tsx tools/germanScan.ts` prints the finds per file.
//
// What it finds, reading the file's syntax tree (TypeScript's own parser, no type check):
//   text    a JSX text with a letter in it:                      <b>New project</b>
//   attr    a literal in an attribute a visitor reads or hears (ATTRS below), also inside a ?: or a template:
//                                                                 title="Open a project", title={`${n} locked`}
//   child   a literal among a JSX element's children, also inside ?:, && or a template, with two letters or more:
//                                                                 {busy ? "Working ..." : "Start"}
//   words   anywhere else, a literal that reads as words: two plain words side by side ("not made yet").
//
// Its limits, on purpose (simple and the same every time, not clever):
//   - a single word outside JSX is not found ("Stop" in an object, a label in a table of a .ts file): one word cannot
//     be told from an id, a state or a class name;
//   - a text that reaches the page through a variable, a prop of another name or a function's return is found only
//     where its literal is written, and only by the rule "words";
//   - one letter and signs are not text ("s" for a plural, "·", "✓"), so `${n} apartment${n === 1 ? "" : "s"}` is
//     found by "apartment" (a template's own words) or not at all;
//   - it cannot know that a literal is never shown (a message for the console, a regular expression's source, a key
//     of the server). Such a line carries the comment `not-text` and is skipped; so are imports, types, className,
//     `console.*(...)` and `new Error(...)`/`throw`.
//   - it does not judge the German, and it does not see a text table's entry that is still English: the tables'
//     own test does that (`missingGerman`).
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export type Find = { line: number; rule: "text" | "attr" | "child" | "words"; text: string };

/** The attributes whose value a visitor reads or a screen reader says (ui's components included). */
export const ATTRS: ReadonlySet<string> = new Set(["title", "aria-label", "placeholder", "alt", "label", "message", "hint", "note", "caption", "estimate", "reason", "detail", "startOverAsk", "heading", "subtitle", "tooltip", "tip", "empty"]);
const SKIP_ATTRS: ReadonlySet<string> = new Set(["className", "class", "id", "key", "style", "d", "viewBox", "href", "src", "type", "role", "name", "htmlFor", "transform", "points"]);

const LETTERS = /[A-Za-zÄÖÜäöüß]{2,}/;
const WORD = /^[("'„“]?[A-Za-zÄÖÜäöüß]{2,}[.,:;!?)"'“]*$/;
/** two plain words side by side: "not made yet" yes; "sb-step k-done", "M5 12h14", "a.b c_d" no */
export function readsAsWords(s: string): boolean {
  const t = s.split(/\s+/).filter(Boolean);
  for (let i = 0; i + 1 < t.length; i++) if (WORD.test(t[i]) && WORD.test(t[i + 1])) return true;
  return false;
}

/** the written parts of a literal: a string's text, a template's text without its ${...} */
function written(n: ts.Node): string | null {
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
  if (ts.isTemplateExpression(n)) return [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(" \u0000 ");
  return null;
}

export function scanSource(code: string, name = "x.tsx"): Find[] {
  const sf = ts.createSourceFile(name, code, ts.ScriptTarget.ES2022, true, name.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = code.split(/\r?\n/);
  const out: Find[] = [];
  const add = (n: ts.Node, rule: Find["rule"], text: string) => {
    const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
    if (/\bnot-text\b/.test(lines[line] ?? "")) return;
    out.push({ line: line + 1, rule, text: text.replace(/\s+/g, " ").replace(/ ?\u0000 ?/g, "${}").trim().slice(0, 90) });
  };
  /** the literals of an expression a visitor would read, through ?:, &&, ||, ??, + and templates */
  const shown = (e: ts.Node, rule: "attr" | "child") => {
    const w = written(e);
    if (w !== null) {
      if (LETTERS.test(w.replace(/\u0000/g, ""))) add(e, rule, w);
      if (ts.isTemplateExpression(e)) for (const s of e.templateSpans) shown(s.expression, rule);
      return;
    }
    if (ts.isParenthesizedExpression(e)) return shown(e.expression, rule);
    if (ts.isConditionalExpression(e)) { shown(e.whenTrue, rule); shown(e.whenFalse, rule); return; }
    if (ts.isBinaryExpression(e)) {
      const k = e.operatorToken.kind;
      if (k === ts.SyntaxKind.AmpersandAmpersandToken) return shown(e.right, rule);
      if (k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken || k === ts.SyntaxKind.PlusToken) { shown(e.left, rule); shown(e.right, rule); }
      return;
    }
    walk(e);      // a call, an element, a map: read on by the other rules
  };
  const walk = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isTypeNode(n) || ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n)) return;
    if (ts.isThrowStatement(n)) return;
    if (ts.isNewExpression(n) && /Error$/.test(n.expression.getText(sf))) return;
    if (ts.isCallExpression(n) && /^console\./.test(n.expression.getText(sf))) return;
    if (ts.isJsxText(n)) { if (LETTERS.test(n.text)) add(n, "text", n.text); return; }
    if (ts.isJsxAttribute(n)) {
      const a = n.name.getText(sf);
      if (SKIP_ATTRS.has(a) || a.startsWith("data-")) return;
      if (ATTRS.has(a) && n.initializer) return shown(ts.isJsxExpression(n.initializer) ? n.initializer.expression ?? n.initializer : n.initializer, "attr");
      if (n.initializer) walk(n.initializer);
      return;
    }
    if (ts.isJsxExpression(n) && n.expression && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) return shown(n.expression, "child");
    const w = written(n);
    if (w !== null) {
      if (w.split("\u0000").some(readsAsWords)) add(n, "words", w);
      if (ts.isTemplateExpression(n)) for (const s of n.templateSpans) walk(s.expression);
      return;
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return out;
}

export const scanFile = (file: string): Find[] => scanSource(readFileSync(file, "utf8"), path.basename(file));

const here = path.dirname(fileURLToPath(import.meta.url));
export const SRC = path.join(here, "..", "src");
/** every .ts and .tsx under src, as paths from src with "/", without the text tables themselves */
export function sourceFiles(dir = SRC, rel = ""): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir).sort()) {
    const p = path.join(dir, f), r = rel ? `${rel}/${f}` : f;
    if (statSync(p).isDirectory()) { if (r !== "texts") out.push(...sourceFiles(p, r)); }
    else if (/\.tsx?$/.test(f) && !f.endsWith(".d.ts")) out.push(r);
  }
  return out;
}

// run by hand: the finds per file, most first; `--all` lists each find
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = process.argv.includes("--all"), only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const rows = sourceFiles().filter((f) => !only.length || only.some((o) => f.includes(o))).map((f) => ({ f, finds: scanFile(path.join(SRC, f)) })).filter((r) => r.finds.length);
  rows.sort((a, b) => b.finds.length - a.finds.length);
  for (const r of rows) {
    console.log(`${String(r.finds.length).padStart(5)}  ${r.f}`);
    if (all) for (const x of r.finds) console.log(`         ${x.line} ${x.rule}: ${x.text}`);
  }
  console.log(`${String(rows.reduce((s, r) => s + r.finds.length, 0)).padStart(5)}  in ${rows.length} files`);
}
