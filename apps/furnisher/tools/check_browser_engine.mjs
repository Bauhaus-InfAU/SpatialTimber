// The browser build of the engine against the studio's own answers (tools/export_cases.py writes .state/export/studio.json).
// Run (hub root, after . setup\env.ps1): node apps/furnisher/tools/check_browser_engine.mjs
// Compares every field; a warning text the studio decoded in another code page (an em dash) counts as equal.
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ENG = resolve(APP, "../../engines/furnisher"), FILE = resolve(ENG, "furnisher-engine.browser.mjs");
// the file must be the one the runtime copy's manifest records
const { createHash } = await import("node:crypto");
const want = JSON.parse(readFileSync(resolve(ENG, "manifest.json"), "utf8")).files["furnisher-engine.browser.mjs"]?.sha256;
const have = createHash("sha256").update(readFileSync(FILE)).digest("hex");
if (want !== have) { console.log(`furnisher-engine.browser.mjs differs from manifest.json (${have} against ${want})`); process.exit(1); }
console.log("sha256 matches manifest.json");
const { furnish } = await import(pathToFileURL(FILE).href);
const studio = JSON.parse(readFileSync(resolve(APP, ".state/export/studio.json"), "utf8"));
const norm = (s) => s.replace(/â€”/g, "—");
let same = 0, n = 0, ms = 0;
for (const [id, { request, answer }] of Object.entries(studio)) {
  const t = performance.now(); const out = furnish(JSON.parse(JSON.stringify(request))); ms += performance.now() - t; n++;
  if (norm(JSON.stringify(out)) === norm(JSON.stringify(answer))) same++; else console.log("differs:", id);
}
console.log(`${same} of ${n} apartments equal to the studio's answer; ${(ms / n).toFixed(0)} ms per apartment`);
process.exitCode = same === n ? 0 : 1;
