// The candidates the engine tries, placed one by one as buildRankedCatalog places them (same variant space, same
// pre-filters, same two placement engines), timed, with their scores: the data behind the running animation. The engine
// is used unchanged.
//   node --import tsx server/candidates.ts [A40-3S|bar-25x12] [out.json]
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inputsFromExport, prepare } from "./engine";
import { createCatalog, scoreLayout } from "../../../engines/apartment-mix/apartment-mix-app/src/catalog";
import { CANDIDATES, ENGINES, buildVariantSpace, floorSpec } from "../../../engines/apartment-mix/apartment-mix-app/src/variants";
import { MIN_UNIT_SPAN } from "../../../engines/apartment-mix/apartment-mix-app/src/layout";
import { wallFactorFor } from "../../../engines/apartment-mix/apartment-mix-app/src/walls";

const ref = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "engines", "apartment-mix", "reference");
const index = JSON.parse(readFileSync(path.join(ref, "inputs.json"), "utf8")) as { inputs: { name: string; file: string; params: never }[] };
const r = index.inputs.find((i) => i.name === (process.argv[2] ?? "A40-3S"))!;
const b = inputsFromExport(JSON.parse(readFileSync(path.join(ref, r.file), "utf8")), r.params);
const p = prepare(b);

// buildRankedCatalog's own structural pre-filter, as it writes it
const pts = p.inputs.contours.flatMap((c) => c.points);
const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
const depth = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
const canBeEnd = (u: any) => u.max * wallFactorFor(u.max) >= MIN_UNIT_SPAN * depth - 1;
const orderOk = (g: any[][]) => { const f = g[0]?.[0], lr = g[g.length - 1], l = lr?.[lr.length - 1]; return (!f || canBeEnd(f)) && (!l || canBeEnd(l)); };
const groupingOk = (g: any[][]) => { const fr = g[0] ?? [], lr = g[g.length - 1] ?? []; return (fr.length === 0 || fr.some(canBeEnd)) && (lr.length === 0 || lr.some(canBeEnd)); };

const t0 = performance.now();
const wide = buildVariantSpace(p.combos, p.activeCores.length, CANDIDATES, { grouping: groupingOk, order: orderOk });
const cat = createCatalog(p.inputs, wide);
const seq: any[] = [];
let n = 0;
for (const engine of ENGINES) {
  wide.floors.forEach((floors, a) => floors.forEach((fo, f) => fo.groupings.forEach((_g, gb) => (fo.orders[gb] ?? []).forEach((_o, c) => {
    const t = performance.now();
    const L = cat.get(a, f, gb, c, engine);
    const ms = performance.now() - t;
    const recipe = floorSpec(wide, a, f, gb, c);
    const score = L ? scoreLayout(L, recipe, engine) : null;
    n++;
    seq.push({ n, engine, a, f, b: gb, c, ms: +ms.toFixed(2), score: score === null ? null : +score.toFixed(2), placed: L ? L.units.length : 0, wanted: recipe.units.length,
      units: L ? L.units.map((u: any) => ({ t: u.typeName, ring: u.rings[0].map((q: any) => [+q.x.toFixed(3), +q.y.toFixed(3)]) })) : [],
      corridors: L ? (L.corridors ?? []).map((ring: any) => ring.map((q: any) => [+q.x.toFixed(3), +q.y.toFixed(3)])) : [] });
  }))));
}
const total = performance.now() - t0;
const byEngine = ENGINES.map((e) => { const s = seq.filter((x) => x.engine === e); return `${e}: ${s.length} plans, ${s.reduce((m, x) => m + x.ms, 0).toFixed(0)} ms, ${s.filter((x) => x.placed === x.wanted).length} complete`; });
console.log(`${r.name}: ${p.combos.length} floor groups dealt, ${wide.combos.length} kept, ${b.program.floors} floors; ${n} candidate plans placed in ${total.toFixed(0)} ms`);
console.log(byEngine.join("\n"));
console.log("recipes per floor of floor group 1:", wide.combos[0]?.floors.map((fl: any) => fl.units.map((u: any) => u.typeName ?? u.type?.name ?? "?").join(" ")).join(" | "));
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ outline: p.inputs.contours[0].points, cores: p.activeCores.map((c) => c.points), floors: b.program.floors, seq }));
