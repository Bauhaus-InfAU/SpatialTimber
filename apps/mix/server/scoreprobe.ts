// The Mix's own scores for one engine run, timed: node --import tsx server/scoreprobe.ts <A40-3S|bar-25x12> [base]
// base defaults to this app's server, http://127.0.0.1:8772 (POST /api/scores: its worker and the structure service; no
// other app). Writes the answer to .state/scores-<name>.json beside the option order, for the boards.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generate, inputsFromExport, prepare } from "./engine";
import { mixScores, optionsDoc } from "./scores";
import type { MixOption } from "./scores";

const here = path.dirname(fileURLToPath(import.meta.url));
const ref = path.join(here, "..", "..", "..", "engines", "apartment-mix", "reference");
const index = JSON.parse(readFileSync(path.join(ref, "inputs.json"), "utf8")) as { inputs: { name: string; file: string; params: never }[] };
const name = process.argv[2] ?? "A40-3S", base = process.argv[3] ?? "http://127.0.0.1:8772";
const floors = process.env.FLOORS ? Number(process.env.FLOORS) : undefined;
const r = index.inputs.find((i) => i.name === name);
if (!r) throw new Error(`no reference input ${name}`);
const b = inputsFromExport(JSON.parse(readFileSync(path.join(ref, r.file), "utf8")), { ...(r.params as object), floors } as never);
const p = prepare(b);
const snap = generate(p).snapshot();
const byKey = new Map(snap.buildings);
const opts: MixOption[] = [];
(snap.space.buildings ?? []).forEach((list, a) => list.forEach((bld, k) => { const x = byKey.get(`${a}:${k}`); if (x) opts.push({ combo: a, rank: k, score: bld.score, floors: x.floors, supports: x.supports }); }));
opts.sort((x, y) => x.score - y.score);
const doc = optionsDoc(b, opts);
console.log(`${name}: ${b.program.floors} floors, ${opts.length} options, doc ${(JSON.stringify(doc).length / 1024).toFixed(0)} KB, to ${base}`);
async function main() {
const t0 = performance.now();
let first = -1;
const res = await mixScores(base, doc, (s) => {
  const t = performance.now() - t0;
  if (first < 0) first = t;
  console.log(`  ${(t / 1000).toFixed(2)} s: structure pending ${s.structure_pending}`);
});
if (!res.ok) { console.log("not available:", res.why); return; }
const s = res.scores;
console.log(`first answer ${(first / 1000).toFixed(2)} s, done ${((performance.now() - t0) / 1000).toFixed(2)} s, weights ${JSON.stringify(s.weights)}`);
for (const i of s.order.slice(0, 8)) {
  const o = s.options.find((x) => x.index === i)!;
  const f = o.furnishable.available ? `${o.furnishable.yes}/${o.furnishable.apartments}` : `n/a (${o.furnishable.why})`;
  console.log(`  rank ${o.rank} option ${i}: total ${o.total?.toFixed(2) ?? "-"}, furn ${f}, shape ${o.shape.value?.toFixed(2) ?? "-"}, struct ${o.structure.state} ${o.structure.value?.toFixed(2) ?? o.structure.why ?? ""}`);
}
const state = path.join(here, "..", ".state");
mkdirSync(state, { recursive: true });
writeFileSync(path.join(state, `scores-${name}.json`), JSON.stringify({ name, floors: b.program.floors, base, at: new Date().toISOString(), options: opts.map((o) => ({ combo: o.combo, rank: o.rank, score: o.score })), scores: s }));
}
main();
