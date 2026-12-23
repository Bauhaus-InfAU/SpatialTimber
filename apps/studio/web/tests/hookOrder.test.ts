// The order of React's hooks (2026-12-23): a hook called after a `return` that is only sometimes taken makes a component
// call more hooks in one drawing than in the last, and React takes the whole page down ("Rendered more hooks than
// during the previous render"; the page goes blank). The daylight legend did so when its line was opened on a plan at
// the rooms' level. TypeScript does not see it and no lint runs here, so this test reads the sources: in every
// component and every hook of the page, no hook stands after a return that is taken only sometimes, nor in a
// branch, a loop, or behind `&&`, `||`, `??` or `?:`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";
import ts from "typescript";

const HOOK = /^use[A-Z]/;
const OWNER = /^(use)?[A-Z]/;
type Fn = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;
const isFn = (n: ts.Node): n is Fn => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);

const hookName = (n: ts.CallExpression): string | null => {
  const e = n.expression;
  const name = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : "";
  return HOOK.test(name) ? name : null;
};
const nameOf = (f: Fn): string => {
  if (f.name && ts.isIdentifier(f.name)) return f.name.text;
  let p: ts.Node = f.parent;
  while (ts.isCallExpression(p) || ts.isParenthesizedExpression(p)) p = p.parent;      // memo(...), forwardRef(...)
  return ts.isVariableDeclaration(p) && ts.isIdentifier(p.name) ? p.name.text : "";
};

/** Every hook of a source that React may meet in one drawing and not in another: "file:line function hook, why". */
export function misplaced(file: string, text: string): string[] {
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const check = (f: Fn) => {
    const owner = nameOf(f);
    if (!OWNER.test(owner) || !f.body) return;
    let returned = false;                 // a return only sometimes taken was passed
    const walk = (n: ts.Node, sometimes: boolean): void => {
      if (isFn(n) || ts.isClassLike(n)) return;                    // a function of its own
      if (ts.isReturnStatement(n)) {
        if (n.expression) walk(n.expression, sometimes);
        if (sometimes) returned = true;
        return;
      }
      if (ts.isCallExpression(n)) {
        const h = hookName(n);
        if (h && (returned || sometimes)) out.push(`${file}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${owner} ${h}, ${returned ? "after a return only sometimes taken" : "only sometimes called"}`);
      }
      if (ts.isIfStatement(n)) {
        walk(n.expression, sometimes);
        walk(n.thenStatement, true);
        if (n.elseStatement) walk(n.elseStatement, true);
      } else if (ts.isConditionalExpression(n)) {
        walk(n.condition, sometimes);
        walk(n.whenTrue, true);
        walk(n.whenFalse, true);
      } else if (ts.isBinaryExpression(n) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(n.operatorToken.kind)) {
        walk(n.left, sometimes);
        walk(n.right, true);
      } else if (ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n) || ts.isSwitchStatement(n) || ts.isCatchClause(n)) ts.forEachChild(n, (c) => walk(c, true));
      else ts.forEachChild(n, (c) => walk(c, sometimes));
    };
    walk(f.body, false);
  };
  const each = (n: ts.Node): void => { if (isFn(n)) check(n); ts.forEachChild(n, each); };
  each(src);
  return out;
}

test("the reader finds a hook after an early return, in a branch and behind an operator, and leaves the others", () => {
  const bad = (body: string) => misplaced("a.tsx", `function Box({ on }: { on: boolean }) { ${body} }`).length;
  assert.equal(bad("const a = useOn(); if (!on) return null; const t = useTexts(T); return <i>{t.a}{a}</i>;"), 1);
  assert.equal(bad("if (on) useOn(); return null;"), 1);
  assert.equal(bad("const a = on && useOn(); return a;"), 1);
  assert.equal(bad("const a = on ? useOn() : 0; return a;"), 1);
  assert.equal(bad("for (const x of [1]) useOn(x); return null;"), 1);
  assert.equal(bad("const t = useTexts(T); if (!on) return null; const go = () => { if (on) return; run(); }; return <i onClick={go}>{t.a}</i>;"), 0);
  assert.equal(misplaced("a.tsx", "const Box = memo(function ({ on }) { if (!on) return null; useOn(); return 1; });").length, 1);
  assert.equal(misplaced("a.ts", "export function useBox(on) { if (!on) return; useOn(); }").length, 1);
  assert.equal(misplaced("a.ts", "export function read(on) { if (!on) return; useOn(); }").length, 0);   // no component, no hook
});

test("no component and no hook of the page calls a hook only sometimes", () => {
  const web = fileURLToPath(new URL("..", import.meta.url));
  const files = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === "node_modules" ? [] : files(p)) : /\.tsx?$/.test(f) && !f.endsWith(".d.ts") ? [p] : []; });
  const all = files(join(web, "src"));
  assert.ok(all.length > 200, `only ${all.length} sources read`);
  assert.deepEqual(all.flatMap((p) => misplaced(relative(web, p).replace(/\\/g, "/"), readFileSync(p, "utf8"))), []);
});
