// A project's folder is shown from the projects folder on ("projects\my project"), never as the machine's full path,
// which carries a user name: the project dialog's field, the header's project button and menu, the notice of a new
// project, the try-out page's list. The page still holds and sends the real path.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultShown, isFullPath, rootName, shownFolder, typedFolder } from "../src/studio/folderShown";
import { ProjectDialog } from "../src/ui/ProjectDialog";
import { FRAME } from "../src/texts/frame";
import { textsIn } from "@spatialtimber/ui/lang";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const ROOT = "C:\\Users\\someone\\studio\\projects";

test("a folder as shown: from the projects folder on; elsewhere its last name only", () => {
  assert.equal(rootName(ROOT), "projects");
  assert.equal(shownFolder(`${ROOT}\\my project`, ROOT), "projects\\my project");
  assert.equal(shownFolder(`${ROOT}\\deep\\two\\`, ROOT), "projects\\deep\\two");
  assert.equal(shownFolder("c:/users/SOMEONE/studio/projects/my project", ROOT), "projects\\my project", "a Windows path compares without case, either separator");
  assert.equal(shownFolder(ROOT, ROOT), "projects");
  assert.equal(shownFolder("D:\\work\\elsewhere\\house", ROOT), "house");
  assert.equal(shownFolder(`${ROOT} old\\house`, ROOT), "house", "a folder beside the projects folder is not under it");
  assert.equal(shownFolder("D:\\work\\elsewhere\\house", null), "house", "no projects folder known yet: the last name");
  assert.equal(shownFolder(null, ROOT), "");
  // a server on another system
  assert.equal(shownFolder("/home/someone/projects/a b", "/home/someone/projects"), "projects/a b");
  assert.equal(shownFolder("/home/Someone/projects/a", "/home/someone/projects"), "a", "there the case counts");
  for (const f of [`${ROOT}\\my project`, ROOT, "D:\\Users\\someone\\x\\house"]) assert.doesNotMatch(shownFolder(f, ROOT), /someone|:/);
});

test("the field of a new project: the default as shown, and what a typed folder sends", () => {
  assert.equal(defaultShown("haus-a", ROOT), "projects\\haus-a");
  assert.equal(defaultShown("haus-a", null), "");
  assert.equal(isFullPath("D:\\x"), true);
  assert.equal(isFullPath("\\\\server\\share\\x"), true);
  assert.equal(isFullPath("/home/x"), true);
  assert.equal(isFullPath("projects\\x"), false);
  // a name: sent as a name, which the server reads under its projects folder; the folder's own name in front is taken off
  assert.equal(typedFolder("projects\\haus-b", ROOT), "haus-b");
  assert.equal(typedFolder("Projects/deep/haus-b ", ROOT), "deep\\haus-b");
  assert.equal(typedFolder("haus-b", ROOT), "haus-b");
  assert.equal(typedFolder("projects", ROOT), "projects", "the one word is a name like any other");
  // a full path: as typed
  assert.equal(typedFolder(" D:\\work\\haus-c ", ROOT), "D:\\work\\haus-c");
  assert.equal(typedFolder("", ROOT), "");
});

test("the project dialog draws no full path, in either language", () => {
  for (const mode of ["new", "open"] as const) {
    const html = renderToStaticMarkup(createElement(ProjectDialog, { mode, root: ROOT, canClose: true, onNew: async () => {}, onOpen: async () => {}, onClose: () => {} }));
    assert.doesNotMatch(html, /someone|C:\\/, `the ${mode} tab`);
  }
  const dlg = readFileSync(path.join(src, "ui", "ProjectDialog.tsx"), "utf8");
  assert.match(dlg, /const defaultFolder = \(n: string\) => defaultShown\(slug\(n \|\| "project"\), root\);/);
  assert.match(dlg, /touched && folder\.trim\(\) \? typedFolder\(folder, root\) : undefined/);
  assert.doesNotMatch(dlg, /title=\{[^}]*(folder|root)/, "no tooltip with a folder");
  assert.doesNotMatch(dlg, /\{root\}|\(root\)\}/, "the projects folder itself is never drawn");
  for (const l of ["en", "de"] as const) assert.doesNotMatch(textsIn(FRAME, l).noProjectYet, /[\\/:]/);
});

test("the other places that show a project's folder show it the same way", () => {
  const app = readFileSync(path.join(src, "ui", "App.tsx"), "utf8");
  assert.match(app, /<Header name=\{opened\?\.project\.name \?\? null\} folder=\{folder \? shownFolder\(folder, p\.info\?\.projects_root \?\? null\) : null\}/);
  const proj = readFileSync(path.join(src, "ui", "useProject.ts"), "utf8");
  assert.match(proj, /projectStarted\(o\.project\.name, shownFolder\(o\.folder, rootRef\.current\)\)/);
  const shell = readFileSync(path.join(src, "editor", "Shell.tsx"), "utf8");
  assert.match(shell, /<span className="num">\{shownFolder\(p\.folder, root\)\}<\/span>/);
  assert.match(shell, /t\.openingFolder\(shownFolder\(folder, null\)\)/);
});
