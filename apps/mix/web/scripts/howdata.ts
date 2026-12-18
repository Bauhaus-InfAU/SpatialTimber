// The "How it works" figures' data: every stage of one real engine run on the app's start building (preset "Slab on
// columns", 40 x 13.75 m, 2 cores, 3 storeys, the start mix), so the drawn sequence shows what the engine does, not a
// sketch of it. The engine (engines/apartment-mix 0a3147a0) is used unchanged, through the app's own adapter.
//   npx tsx scripts/howdata.ts  ->  src/how/data.json
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRESETS, START_PROGRAM, buildingOf, inputsOf, startTypes } from "../src/model";
import { prepare } from "../../server/engine";
import { runBuilding } from "../src/engine/run";
import { mixScores, optionsDoc } from "../../server/scores";
import { wallsOf } from "../src/load";
import { createCatalog } from "../../../../engines/apartment-mix/apartment-mix-app/src/catalog";
import { CANDIDATES, buildVariantSpace, floorSpec } from "../../../../engines/apartment-mix/apartment-mix-app/src/variants";

const here = path.dirname(fileURLToPath(import.meta.url));
const preset = PRESETS[1], b = buildingOf(preset), types = startTypes(), program = { ...START_PROGRAM, floors: preset.floors };
const inputs = inputsOf(b, types, program);
const p = prepare(inputs);
const r2 = (v: number) => Math.round(v * 100) / 100;
const ring = (pts: { x: number; y: number }[]) => pts.map((q) => [r2(q.x), r2(q.y)]);

// 1 the programme: the mix solver's apartments
const mix = {
  gross: r2(p.mix.grossArea), cores: r2(p.mix.coreArea), corridors: r2(p.mix.corridorArea), shadow: r2(p.mix.coreShadowArea), net: r2(p.mix.netArea),
  units: p.mix.totalUnits,
  perType: p.mix.perType.map((t: any) => ({ name: t.type.name, share: t.type.share, count: t.count, size: r2(t.adjustedSize), min: t.type.minArea, max: t.type.maxArea, target: t.type.targetArea })),
  keys: Object.keys(p.mix),
};
// 2 dealing: the combinations (apartments per floor)
const combos = p.combos.slice(0, CANDIDATES.combos).map((c) => ({ label: c.label, spread: r2(c.spread), floors: c.floors.map((f) => ({ target: r2(f.targetArea), units: f.units.map((u) => ({ name: u.name, area: r2(u.area) })) })) }));
// 3 per floor: groupings (which apartments share a core) and orders (their order around it)
const space = buildVariantSpace(p.combos, p.activeCores.length, CANDIDATES);
const fo: any = space.floors[0][0];
const groupings = (fo.groupings ?? []).slice(0, 4).map((g: any[][]) => g.map((core) => core.map((u: any) => u.name)));
const orders = ((fo.orders?.[0]) ?? []).slice(0, 4).map((g: any[][]) => g.map((core) => core.map((u: any) => u.name)));
// 4 the two placement methods on the same floor recipe
const cat = createCatalog(p.inputs, space);
const lay = (engine: "freeform" | "strips") => {
  const L: any = cat.get(0, 0, 0, 0, engine);
  return L ? { units: L.units.map((u: any) => ({ name: u.typeName, area: r2(u.area), ring: ring(u.rings[0]), violations: u.violations ?? [] })), corridors: (L.corridors ?? []).map(ring) } : null;
};
const spec = floorSpec(space, 0, 0, 0, 0);
// 5 the whole run: ranked buildings
const run = runBuilding(inputs);
const best = run.options[0];
const out = {
  building: { name: preset.label ?? preset.key, outline: b.outline.points, cores: b.cores.map((c) => ring(c.points)), columns: b.columns.map((c) => ({ id: c.id, x: c.x, y: c.y })), floors: program.floors, program },
  types: types.map((t: any) => ({ name: t.name, share: t.share, min: t.minArea, max: t.maxArea, target: t.targetArea })),
  mix, combos, groupings, orders,
  recipe: { units: spec.units.map((u) => u.name), groups: (spec as any).groups?.map((g: any[]) => g.map((u: any) => u.name)) ?? null },
  methods: { apartmentsFirst: lay("freeform"), fragments: lay("strips") },
  run: { options: run.options.length, ms: Math.round(run.ms), scores: run.options.slice(0, 10).map((o) => r2(o.score)) },
  best: { score: r2(best.score), supports: best.supports, floors: best.floors.map((f: any) => ({ units: f.units.map((u: any) => ({ id: u.id, name: u.typeName, area: r2(u.area), ring: ring(u.rings[0]) })), corridors: (f.corridors ?? []).map(ring) })) },
  space: { combos: space.combos.length, floorsPerCombo: space.floors[0].length, groupings: fo.groupings?.length, orders: fo.orders?.[0]?.length },
};
// 6 the scores (this app server: its stc worker and the structure service), and the slab load of the option the app shows first
const base = process.env.MIX_BASE ?? "http://127.0.0.1:8772";
async function scores() {
  const res = await mixScores(base, optionsDoc(inputs, run.options as any));
  if (!res.ok) return { why: res.why };
  const s = res.scores, top = s.order[0], o: any = s.options.find((x) => x.index === top)!, opt = run.options[top];
  const building = { outline: b.outline.points, floors: opt.floors.length, supports: b.columns.map((c) => [c.x, c.y]), cores: b.cores.map((c) => c.points.map((q) => [q.x, q.y])) };
  const lr = await fetch(base + "/api/structure/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client: "mix", building, walls: wallsOf(opt) }) });
  const load: any = lr.ok ? await lr.json() : null;
  return {
    weights: s.weights, top, engineRank: run.options.findIndex((x) => x === opt),
    option: { total: o.total, furnishable: o.furnishable, apartment_verdicts: o.apartment_verdicts, shape: o.shape, structure: o.structure },
    floors: opt.floors.map((f: any) => ({ units: f.units.map((u: any) => ({ id: u.id, name: u.typeName, area: r2(u.area), ring: ring(u.rings[0]) })), corridors: (f.corridors ?? []).map(ring) })),
    supports: opt.supports,
    load: load ? { measures: load.measures, storeys: load.storeys.map((st: any) => ({ slab: st.slab.map((c: any) => [c.x, c.y, r2(c.u)]), walls: st.walls.filter((w: any) => w.role !== "core").map((w: any) => [w.a, w.b, r2(w.u), w.role]) })) } : null,
    all: s.order.slice(0, 10).map((i) => { const x: any = s.options.find((y) => y.index === i); return { i, total: x.total, furn: x.furnishable.share, shape: x.shape.value, struct: x.structure.value, engine: r2(run.options[i].score) }; }),
  };
}
const scored = await scores();
(out as any).scored = scored;
mkdirSync(path.join(here, "..", "src", "how"), { recursive: true });
writeFileSync(path.join(here, "..", "src", "how", "data.json"), JSON.stringify(out));
console.log(JSON.stringify({ scored: { ...(scored as any), floors: undefined, load: (scored as any).load && { measures: (scored as any).load.measures, cells: (scored as any).load.storeys.map((x: any) => x.slab.length) } }, mix: out.mix, combos: out.combos.map((c) => ({ label: c.label, floors: c.floors.map((f) => f.units.map((u) => u.name).join(" ")) })), groupings, orders, recipe: out.recipe, run: out.run, space: out.space, methods: { af: out.methods.apartmentsFirst?.units.length, fr: out.methods.fragments?.units.length } }, null, 1));
