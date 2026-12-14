// Her code as the studio imports it, from the one copy studio/vendor/apartment-mix-app (AP7), is unchanged: every
// file matches studio/vendor/manifest.json (sha256), nothing added or missing (a copy of studio/tests/vendor.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "engines", "apartment-mix");
const app = path.join(root, "apartment-mix-app");

function files(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? files(p, base) : [path.relative(base, p).split(path.sep).join("/")];
  });
}

test("vendor copy matches its manifest", () => {
  const man = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.match(man.commit, /^[0-9a-f]{40}$/);
  const have = files(app).sort();
  assert.deepEqual(have, Object.keys(man.files).sort());
  for (const f of have) {
    const sha = createHash("sha256").update(readFileSync(path.join(app, f))).digest("hex");
    assert.equal(sha, man.files[f], `changed: ${f}`);
  }
});

test("nothing of the excluded folders was copied", () => {
  const have = files(app);
  assert.ok(!have.some((f) => f.startsWith("node_modules/") || f.startsWith("inbox/") || f.startsWith("export/") || f.endsWith(".zip")));
  assert.ok(have.includes("src/App.tsx") && have.includes("src/generate.worker.ts") && have.includes("package.json"));
});

test("the studio imports her code only from studio/vendor, through her.ts and herCanvas.ts", () => {
  const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
  const own = files(src).filter((f) => /\.(ts|tsx)$/.test(f));
  for (const f of own) {
    const text = readFileSync(path.join(src, f), "utf8");
    const refs = [...text.matchAll(/from\s+"([^"]*apartment-mix-app[^"]*)"/g)].map((m) => m[1]);
    if (f === "building/her.ts" || f === "building/herCanvas.ts") {
      assert.ok(refs.length > 0, f);
      for (const r of refs) assert.ok(r.startsWith("../../../../../engines/apartment-mix/apartment-mix-app/src/"), `${f}: ${r}`);
    } else assert.deepEqual(refs, [], `${f} imports her code directly`);
  }
});
