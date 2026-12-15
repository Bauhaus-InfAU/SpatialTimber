// Runs the engine on the prepared cases (every preset of the shared building model, at three programmes) and writes one
// digest per case: the counts and a hash of every option's floors. Run it against one engine copy, then against another,
// and compare the two files: identical digests mean identical results.
//   npx tsx scripts/baseline.ts <out.json> [--presets-only]
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { PRESETS, START_PROGRAM, buildingOf, inputsOf, replace, startTypes } from "../src/model";
import { runBuilding } from "../src/engine/run";

const out = process.argv[2];
if (!out) throw new Error("usage: tsx scripts/baseline.ts <out.json>");

const programs = [
  START_PROGRAM,
  { ...START_PROGRAM, apartmentsPerCore: 6 },
  { ...START_PROGRAM, corridorWidth: 1.8 },
];

const cases: Record<string, unknown> = {};
for (const preset of PRESETS) {
  for (const [i, prog] of programs.entries()) {
    const b = buildingOf(preset);
    const program = { ...prog, floors: preset.floors };
    const r = runBuilding(inputsOf(b, startTypes(), program));
    const options = r.options.map((o) => createHash("sha256").update(JSON.stringify(o)).digest("hex").slice(0, 16));
    cases[`${preset.id ?? preset.name}#${i}`] = { units: r.units, net: r.net, counts: r.counts, warnings: r.warnings, options };
    console.log(`${preset.id ?? preset.name}#${i}: ${r.units} apartments, ${r.options.length} options`);
  }
}
// The same buildings with their cores placed again by ui at 1 to 4 cores (the core rule shows here, not on the presets).
if (!process.argv.includes("--presets-only")) {
  for (const preset of PRESETS) {
    for (let n = 1; n <= 4; n++) {
      const base = buildingOf(preset);
      const b = replace(base, { core: { ...base.core, count: n } });
      const r = runBuilding(inputsOf(b, startTypes(), { ...START_PROGRAM, floors: preset.floors }));
      const options = r.options.map((o) => createHash("sha256").update(JSON.stringify(o)).digest("hex").slice(0, 16));
      const cores = b.cores.map((c) => c.points.map((p) => [p.x, p.y]));
      cases[`placed:${preset.id ?? preset.name}:${n}`] = { why: b.why ?? null, cores, units: r.units, options };
      console.log(`placed ${preset.id ?? preset.name} ${n} cores: ${b.cores.length} placed, ${r.options.length} options`);
    }
  }
}
writeFileSync(out, JSON.stringify(cases, null, 1));
console.log(`wrote ${Object.keys(cases).length} cases to ${out}`);
