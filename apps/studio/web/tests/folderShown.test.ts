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
import { defaultShown, isFullPath, linkFolder, projectsRoot, rootName, setProjectsRoot, shownFolder, typedFolder } from "../src/studio/folderShown";
import { docTextUrl, researchOpenUrl, uploadOpenUrl } from "../src/studio/documents";
import { ProjectDialog } from "../src/ui/ProjectDialog";
import { startsFirst } from "../src/studio/startOver";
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

test("a link carries a project's folder from the projects folder on; a project elsewhere keeps its full path", () => {
  assert.equal(linkFolder(`${ROOT}\\my project`, ROOT), "my project");
  assert.equal(linkFolder(`${ROOT}\\deep\\two\\`, ROOT), "deep\\two", "in the server's separator");
  assert.equal(linkFolder("c:/users/SOMEONE/studio/projects/my project", ROOT), "my project", "a Windows path compares without case, either separator");
  assert.equal(linkFolder("/home/someone/projects/a b/c", "/home/someone/projects"), "a b/c");
  assert.equal(linkFolder("/home/Someone/projects/a", "/home/someone/projects"), "/home/Someone/projects/a", "another folder on a system that tells case");
  assert.equal(linkFolder("D:\\work\\elsewhere\\house", ROOT), "D:\\work\\elsewhere\\house", "outside the projects folder: nothing shorter names it");
  assert.equal(linkFolder(`${ROOT} old\\house`, ROOT), `${ROOT} old\\house`, "a folder beside the projects folder is not under it");
  assert.equal(linkFolder(ROOT, ROOT), ROOT, "the projects folder itself has no name under itself");
  assert.equal(linkFolder(`${ROOT}\\a`, null), `${ROOT}\\a`, "no projects folder known: as it is");
  assert.equal(linkFolder("my project", ROOT), "my project", "a name that is relative already stays");
  // what the server makes of it is the same folder: its projects folder joined with the name (folders.py check_folder)
  for (const f of [`${ROOT}\\my project`, `${ROOT}\\deep\\two`]) assert.equal(`${ROOT}\\${linkFolder(f, ROOT)}`, f);
});

test("the links a visitor opens name the folder from the projects folder on, never the machine's path", () => {
  const folder = `${ROOT}\\my project`;
  const u = { id: "U3", files: ["text.md", "image.png"] };
  try {
    setProjectsRoot(null);
    assert.equal(projectsRoot(), null);
    assert.match(uploadOpenUrl(folder, u)!, /folder=C%3A%5CUsers%5Csomeone/, "before the projects folder is read the link still works, with the full path");
    setProjectsRoot(ROOT);
    assert.equal(projectsRoot(), ROOT);
    assert.equal(uploadOpenUrl(folder, u), "/api/studio/upload_file?folder=my%20project&id=U3&path=image.png");
    assert.equal(researchOpenUrl(folder, "R2"), "/api/studio/research_text?folder=my%20project&id=R2");
    assert.equal(docTextUrl(folder, { kind: "upload", id: "U3" }), "/api/studio/upload_file?folder=my%20project&id=U3&path=text.md");
    for (const url of [uploadOpenUrl(folder, u)!, researchOpenUrl(folder, "R2"), docTextUrl(folder, { kind: "research", id: "R2" })]) assert.doesNotMatch(decodeURIComponent(url), /someone|Users|C:/);
    // a project outside the projects folder: the full path is the only name it has
    assert.match(uploadOpenUrl("D:\\work\\house", u)!, /folder=D%3A%5Cwork%5Chouse&/);
    assert.equal(uploadOpenUrl(folder, { id: "U4", files: [] }), null);
  } finally {
    setProjectsRoot(null);
  }
  // the try-out page's project links, and both pages tell the projects folder once it is read
  const shell = readFileSync(path.join(src, "editor", "Shell.tsx"), "utf8");
  assert.match(shell, /<a href=\{`\?folder=\$\{encodeURIComponent\(linkFolder\(p\.folder, root\)\)\}`\}>/);
  assert.doesNotMatch(shell, /encodeURIComponent\(p\.folder\)/);
  assert.match(shell, /setProjectsRoot\(r\.root \?\? null\)/);
  assert.match(readFileSync(path.join(src, "ui", "useProject.ts"), "utf8"), /setProjectsRoot\(i\.projects_root \?\? null\)/);
});

test("the start window opens on the list of projects, the prepared Start projects first", () => {
  const ps = [{ n: "1 München" }, { n: "1 Start", start: true }, { n: "2 München" }, { n: "2 Start", start: true }];
  assert.deepEqual(startsFirst(ps).map((p) => p.n), ["1 Start", "2 Start", "1 München", "2 München"]);
  const app = readFileSync(path.join(src, "ui", "App.tsx"), "utf8");
  assert.match(app, /const showDialog = dialog \?\? \(!p\.booting && !opened \? "open" : null\);/);
  const html = renderToStaticMarkup(createElement(ProjectDialog, { mode: "open", root: ROOT, canClose: false, onNew: async () => {}, onOpen: async () => {}, onClose: () => {} }));
  assert.doesNotMatch(html, /No project in the projects folder yet/, "not said before the list is read");
});
