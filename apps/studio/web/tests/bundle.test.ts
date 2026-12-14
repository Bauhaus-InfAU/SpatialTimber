// One React in the built pages (DESIGN.md section 6): every module of react, react-dom, scheduler and polygon-clipping
// in the bundle comes from apps/studio/web/node_modules, none from studio/node_modules, and her code comes from the one
// copy in studio/vendor. Two pages are built (the studio, index.html, and the plan editor's try-out page,
// editor/index.html, EDITOR.md section 6): React lies in one chunk that both pages load. vite.config.ts records the
// bundle's modules and chunks at build time; `npm run build` runs this test last.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const record = path.join(here, "..", "node_modules", ".tmp", "bundle-modules.json");
const norm = (m: string) => m.replace(/^\0/, "").split("?")[0].split(path.sep).join("/").replaceAll("\\", "/").toLowerCase();
type Chunk = { file: string; entry: string | null; modules: string[]; imports: string[] };
const read = () => JSON.parse(readFileSync(record, "utf8")) as { root: string; modules: string[]; chunks?: Chunk[] };
const PAGES = ["index.html", "editor/index.html"];

test("one React, and her code from studio/vendor", () => {
  assert.ok(existsSync(record), "no bundle record: run `npm run build`");
  const rec = read();
  const mods = [...new Set(rec.modules.map(norm))];
  // the one copy of each the page resolves (its own node_modules, or the hub's in the npm workspace)
  const req = createRequire(path.join(rec.root, "package.json"));
  const dirOf = (name: string, from = req) => `${norm(path.dirname(from.resolve(`${name}/package.json`)))}/`;
  const own: Record<string, string> = { react: dirOf("react"), "react-dom": dirOf("react-dom"), "polygon-clipping": dirOf("polygon-clipping") };
  own.scheduler = dirOf("scheduler", createRequire(path.join(own["react-dom"], "package.json")));
  const pkgs = mods.filter((m) => /\/node_modules\/(react|react-dom|scheduler|polygon-clipping)\//.test(m));
  for (const name of ["react", "react-dom", "scheduler", "polygon-clipping"]) assert.ok(pkgs.some((m) => m.includes(`/node_modules/${name}/`)), `${name} is not in the bundle`);
  for (const m of pkgs) assert.ok(m.startsWith(own[m.match(/\/node_modules\/(react-dom|react|scheduler|polygon-clipping)\//)![1]]), `from another copy: ${m}`);
  const reactRoots = new Set(pkgs.filter((m) => m.includes("/node_modules/react/")).map((m) => m.split("/node_modules/react/")[0]));
  assert.equal(reactRoots.size, 1, [...reactRoots].join(", "));
  assert.ok(!mods.some((m) => m.includes("/studio/node_modules/")), "a module of studio/node_modules is in the bundle");
  assert.ok(mods.some((m) => m.endsWith("/engines/apartment-mix/apartment-mix-app/src/canvas.tsx")), "her canvas is not taken from studio/vendor");
  assert.ok(!mods.some((m) => m.includes("/tools/mockapi")), "the mock of the routes is in the bundle");
});

test("two pages, one React: the studio and the editor's try-out page load the same React chunk", () => {
  const rec = read();
  assert.ok(Array.isArray(rec.chunks), "the bundle record has no chunks: run `npm run build`");
  const chunks = rec.chunks!;
  const root = norm(rec.root);
  const entries = PAGES.map((pg) => {
    const c = chunks.find((x) => x.entry && norm(x.entry) === `${root}/${pg}`);
    assert.ok(c, `no entry chunk for ${pg}`);
    return c!;
  });
  assert.notEqual(entries[0].file, entries[1].file, "the two pages have their own entry chunks");
  const isReact = (m: string) => /\/node_modules\/react\//.test(norm(m)) || /\/node_modules\/react-dom\//.test(norm(m));
  const withReact = chunks.filter((c) => c.modules.some(isReact));
  assert.equal(withReact.length, 1, `React lies in ${withReact.length} chunks: ${withReact.map((c) => c.file).join(", ")}`);
  const byFile = new Map(chunks.map((c) => [c.file, c]));
  const reach = (c: Chunk): Set<string> => {
    const seen = new Set<string>([c.file]);
    const todo = [...c.imports];
    while (todo.length) {
      const f = todo.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      todo.push(...(byFile.get(f)?.imports ?? []));
    }
    return seen;
  };
  for (const [i, e] of entries.entries()) assert.ok(reach(e).has(withReact[0].file), `${PAGES[i]} does not load the React chunk ${withReact[0].file}`);
  // her canvas and the editor are in the editor page's reach; the editor's layer is not in the studio's (P6 brings it)
  const mods = (c: Chunk) => [...reach(c)].flatMap((f) => byFile.get(f)?.modules ?? []).map(norm);
  assert.ok(mods(entries[1]).some((m) => m.endsWith("/engines/apartment-mix/apartment-mix-app/src/canvas.tsx")), "her canvas is not on the editor's page");
  assert.ok(mods(entries[1]).some((m) => m.endsWith("/src/ui/editor/editorlayer.tsx")), "the editor layer is not on the editor's page");
});

test("the built pages reference only their own assets", () => {
  for (const pg of PAGES) {
    const file = path.join(here, "..", "dist", ...pg.split("/"));
    assert.ok(existsSync(file), `dist/${pg} is not built`);
    const html = readFileSync(file, "utf8");
    assert.ok(!/(src|href)="https?:/.test(html), `an outside URL in dist/${pg}`);
    const refs = [...html.matchAll(/(?:src|href)="(\/(?!\/|common\/)[^"]+)"/g)].map((m) => m[1]);
    assert.ok(refs.length >= 2, `dist/${pg} references no built asset`);
    for (const r of refs) assert.ok(existsSync(path.join(here, "..", "dist", r.replace(/^\//, ""))), `missing ${r} (dist/${pg})`);
  }
});
