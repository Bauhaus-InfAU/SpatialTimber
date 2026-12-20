// Builds engines/furnisher/furnisher-engine.browser.mjs, the browser half of the hub's runtime copy of the Furnisher engine
// at 4ddf551 (setup/repos.lock.json "browser_pin": branch furnisher-app-interface with living-room-fallbacks merged in, so the app
// interface with the living room fallbacks of the furniture set furnisher-8b81e91; decision H14: the hub carries the engines,
// testers need no source repos), and
// records it in engines/furnisher/manifest.json. Apps import it from there; no app keeps its own engine copy
// (2026-12-11). This tool is not part of any app's build: run it only to regenerate the runtime copy. It bundles the engine's own app interface
// (furnisher-for-rhino/engine-cli/src/core.ts: furnish, defaultRules, checkPlacement, levelWeights) unchanged, from a `git archive` of the clone (the clone is only read).
// Checked: tools/check_browser_engine.mjs (against the studio's answers; --cli against the CLI of the set on the same requests).
// Run (hub root, after . setup\env.ps1): node apps/furnisher/tools/build_browser_engine.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const APP = resolve(dirname(fileURLToPath(import.meta.url)), ".."), HUB = resolve(APP, "../..");
// the clone (read only); FURNISHER_CLONE names another, as from a worktree of the hub that has no repos/
const CLONE = resolve(process.env.FURNISHER_CLONE || resolve(HUB, "repos/SpatialTImber_Furnisher")), COMMIT = "4ddf551c0da757278c5af3b68bb5336e96f10c43";
const W = resolve(APP, ".state/engine-src");
// The source of COMMIT is extracted again when COMMIT changes; the packages of an earlier extraction are kept while the
// engine's package-lock.json is the same (no new download). --fresh starts over, packages included.
const NM = resolve(W, "furnisher-engine/node_modules"), LOCK = resolve(W, "furnisher-engine/package-lock.json");
const lockOf = (c) => execFileSync("git", ["-C", CLONE, "show", `${c}:furnisher-engine/package-lock.json`], { encoding: "utf8" });
const had = existsSync(resolve(W, "COMMIT")) ? readFileSync(resolve(W, "COMMIT"), "utf8").trim() : "";
const keepPackages = !process.argv.includes("--fresh") && existsSync(NM) && existsSync(LOCK) && readFileSync(LOCK, "utf8").replace(/\r\n/g, "\n") === lockOf(COMMIT).replace(/\r\n/g, "\n");
if (had !== COMMIT || !keepPackages) {
  for (const p of ["furnisher-engine", "furnisher-for-rhino", "src.tar", "entry.ts"]) {
    if (p === "furnisher-engine" && keepPackages) { for (const q of readdirSync(resolve(W, p))) if (q !== "node_modules") rmSync(resolve(W, p, q), { recursive: true, force: true }); }
    else rmSync(resolve(W, p), { recursive: true, force: true });
  }
  mkdirSync(W, { recursive: true });
  // LF as in the repository (core.autocrlf off): the bundle is the same on every machine
  execFileSync("git", ["-C", CLONE, "-c", "core.autocrlf=false", "archive", "-o", resolve(W, "src.tar"), COMMIT, "furnisher-engine", "furnisher-for-rhino/engine-cli/src"]);
  execFileSync("tar", ["-xf", "src.tar"], { cwd: W });
  if (!keepPackages) execFileSync("npm", ["ci", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: resolve(W, "furnisher-engine"), stdio: "inherit", shell: true });
  writeFileSync(resolve(W, "COMMIT"), COMMIT);
}
// The entry only quiets the engine's debug lines (console.log) around each call; the engine's own functions do the work.
writeFileSync(resolve(W, "entry.ts"), `import { furnish as engineFurnish, defaultRules, checkPlacement as engineCheck, levelWeights } from "./furnisher-for-rhino/engine-cli/src/core";
const quiet = <T>(f: () => T): T => {
  const log = console.log, dbg = console.debug, info = console.info;
  console.log = console.debug = console.info = () => {};
  try { return f(); } finally { console.log = log; console.debug = dbg; console.info = info; }
};
export function defaults(): unknown { return defaultRules(); }
export function furnish(req: unknown, rules?: unknown): unknown { return quiet(() => engineFurnish(req as never, rules as never)); }
export function checkPlacement(input: unknown): unknown { return quiet(() => engineCheck(input as never)); }
export { levelWeights };
`);
const OUT = resolve(HUB, "engines/furnisher/furnisher-engine.browser.mjs");
const { build } = await import(pathToFileURL(resolve(HUB, "node_modules/esbuild/lib/main.js")).href);
const raw = { name: "raw-md", setup(b) {
  b.onResolve({ filter: /\.md\?raw$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.replace(/\?raw$/, "")), namespace: "raw-md" }));
  b.onLoad({ filter: /.*/, namespace: "raw-md" }, (a) => ({ contents: readFileSync(a.path, "utf8"), loader: "text" })); } };
await build({ entryPoints: [resolve(W, "entry.ts")], bundle: true, format: "esm", platform: "browser", target: "es2020",
  outfile: OUT, plugins: [raw], minify: true, legalComments: "none",
  banner: { js: `/* Furnisher engine (Bauhaus-InfAU/SpatialTimber-Furnisher ${COMMIT.slice(0, 7)}), the engine's app interface (engine-cli/src/core.ts) bundled for the browser by apps/furnisher/tools/build_browser_engine.mjs. Generated: do not edit. */` } });
// record it in the runtime copy's manifest
const { createHash } = await import("node:crypto");
const MAN = resolve(HUB, "engines/furnisher/manifest.json"), man = JSON.parse(readFileSync(MAN, "utf8")), bytes = readFileSync(OUT);
man.files["furnisher-engine.browser.mjs"] = { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
man.browser = { file: "furnisher-engine.browser.mjs", types: "furnisher-engine.browser.d.mts", exports: "furnish(request, rules?), defaults(), checkPlacement(input), levelWeights(roomName, stepCount)", commit: COMMIT,
  built_from: `git archive of ${COMMIT} (furnisher-engine, furnisher-for-rhino/engine-cli/src), unedited, bundled with esbuild for the browser by apps/furnisher/tools/build_browser_engine.mjs`,
  note: `not the same commit as the CLI: furnisher-cli.cjs is from ${man.source.commit.slice(0, 7)} (furniture set ${man.set}, unchanged, the studio's); this browser build is from ${COMMIT.slice(0, 7)} (setup/repos.lock.json browser_pin), branch furnisher-app-interface with living-room-fallbacks merged in, which only adds the app interface to it: without rules it answers as the CLI`,
  checked: "apps/furnisher/tools/check_browser_engine.mjs: equal to the studio's answers on the 52 archive apartments; --cli: equal to the CLI on the 25 plans of the living room proposal (20 of them furnished by a living room fallback)" };
writeFileSync(MAN, JSON.stringify(man, null, 2) + "\n");
console.log("built engines/furnisher/furnisher-engine.browser.mjs and recorded it in manifest.json");
