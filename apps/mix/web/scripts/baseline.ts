// Runs the engine on the prepared cases (every preset of the shared building model, at three programmes) and writes one
// digest per case: the counts and a hash of every option's floors. Run it against one engine copy, then against another,
// and compare the two files: identical digests mean identical results.
//   npx tsx scripts/baseline.ts <out.json>
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { PRESETS, START_PROGRAM, buildingOf, inputsOf, startTypes } from "../src/model";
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
writeFileSync(out, JSON.stringify(cases, null, 1));
console.log(`wrote ${Object.keys(cases).length} cases to ${out}`);
