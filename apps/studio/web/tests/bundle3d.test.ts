// The 3D packages are loaded only with the 3D view (H286; DESIGN.md 5.2): the chunks the studio page loads at start
// (its entry and what it imports statically) hold no module of three, @react-three/fiber or @react-three/drei and not
// the scene (src/site/SiteScene.tsx); a chunk loaded on demand holds them; the site model is copied into the build.
// Reads the bundle record of vite.config.ts; `npm run build` runs this test after tests/bundle.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const record = path.join(root, "node_modules", ".tmp", "bundle-modules.json");
const norm = (m: string) => m.replace(/^\0/, "").split("?")[0].replaceAll("\\", "/").toLowerCase();
type Chunk = { file: string; entry: string | null; modules: string[]; imports: string[] };
const is3d = (m: string) => /\/node_modules\/(three|@react-three\/fiber|@react-three\/drei)\//.test(norm(m)) || norm(m).endsWith("/src/site/sitescene.tsx");

test("the page without 3D loads none of the 3D packages; they come in a chunk of their own", () => {
  assert.ok(existsSync(record), "no bundle record: run `npm run build`");
  const rec = JSON.parse(readFileSync(record, "utf8")) as { root: string; chunks: Chunk[] };
  const byFile = new Map(rec.chunks.map((c) => [c.file, c]));
  const entry = rec.chunks.find((c) => c.entry && norm(c.entry) === `${norm(rec.root)}/index.html`);
  assert.ok(entry, "no entry chunk for index.html");
  const seen = new Set<string>();
  const todo = [entry!.file];
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    todo.push(...(byFile.get(f)?.imports ?? []));
  }
  const atStart = [...seen].flatMap((f) => byFile.get(f)?.modules ?? []).filter(is3d);
  assert.deepEqual(atStart.slice(0, 5), [], `${atStart.length} 3D modules load with the page`);
  const lazy = rec.chunks.filter((c) => !seen.has(c.file) && c.modules.some(is3d));
  assert.ok(lazy.length >= 1, "no chunk holds the 3D packages");
  assert.ok(lazy.some((c) => c.modules.some((m) => norm(m).endsWith("/src/site/sitescene.tsx"))), "the scene is not in a chunk loaded on demand");
  const sizeOf = (files: Iterable<string>) => [...files].reduce((n, f) => n + statSync(path.join(root, "dist", f)).size, 0);
  console.log(`# without 3D: ${sizeOf(seen)} bytes in ${seen.size} chunk(s); the 3D chunk(s): ${sizeOf(lazy.map((c) => c.file))} bytes`);
});

test("the site model is in the build", () => {
  const glb = path.join(root, "dist", "sites", "berlin-demonstrator", "context.glb");
  assert.ok(existsSync(glb), "dist/sites/berlin-demonstrator/context.glb is missing");
  assert.equal(statSync(glb).size, 996108);
});
