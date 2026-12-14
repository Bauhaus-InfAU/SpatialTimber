// One headless run of the engine on a reference outline, timed: node --import tsx server/probe.ts [name]
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generate, inputsFromExport, prepare } from "./engine";

const ref = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "engines", "apartment-mix", "reference");
const index = JSON.parse(readFileSync(path.join(ref, "inputs.json"), "utf8")) as { inputs: { name: string; file: string; params: never }[] };
const want = process.argv[2];

for (const r of index.inputs.filter((i) => !want || i.name === want)) {
  const floors = process.env.FLOORS ? Number(process.env.FLOORS) : undefined;
  const b = inputsFromExport(JSON.parse(readFileSync(path.join(ref, r.file), "utf8")), { ...(r.params as object), floors } as never);
  const t0 = performance.now();
  const p = prepare(b);
  const t1 = performance.now();
  const stages: string[] = [];
  const cat = generate(p, (g) => {
    if (stages[stages.length - 1] !== g.stage) stages.push(g.stage);
  });
  const t2 = performance.now();
  const snap = cat.snapshot();
  const buildings = snap.space.buildings ?? [];
  const nOpt = buildings.reduce((n, l) => n + l.length, 0);
  const mix = p.mix;
  console.log(`\n== ${r.name}: footprint ${p.footprintArea.toFixed(0)} m2, ${b.program.floors} floors, ${p.activeCores.length} cores, ${b.supportPoints.length} columns`);
  console.log(`prepare ${(t1 - t0).toFixed(0)} ms, generate ${(t2 - t1).toFixed(0)} ms`);
  console.log(`program: ${mix.totalUnits} units, net ${mix.netArea.toFixed(0)} m2; floor groups ${p.combos.length}; ranked buildings ${nOpt}`);
  console.log("stages:", stages.join(" > "));
  console.log("report:", JSON.stringify(snap.report));
  console.log("warnings:", JSON.stringify(snap.warnings));
  const top = buildings[0]?.[0];
  const best = snap.buildings[0]?.[1];
  if (top && best) {
    console.log(`best building: score ${top.score.toFixed(1)}, amber ${top.yellow}, unserved ${top.unserved}`);
    const counts: Record<string, number> = {};
    for (const f of best.floors) for (const u of f.units) counts[u.typeName] = (counts[u.typeName] ?? 0) + 1;
    const total = Object.values(counts).reduce((a, c) => a + c, 0);
    const reached = b.types.map((t) => `${t.name} ${t.share}% -> ${(((counts[t.name] ?? 0) / total) * 100).toFixed(0)}% (${counts[t.name] ?? 0})`);
    console.log("mix target -> reached:", reached.join(", "));
    for (const f of best.floors)
      console.log(`  floor ${f.floor}: ${f.units.map((u) => `${u.typeName}${u.plannedAs ? "*" : ""} ${u.area.toFixed(0)}`).join(", ")}; corridors ${f.corridors?.length ?? 0}; violations ${f.units.reduce((n, u) => n + u.violations.length, 0)}`);
  }
}
