/**
 * E9 (c): headless Generate for the apartment-mix app (ticket T018).
 *
 * Reconstructs the saved building from an export JSON (contour, cores, support points, types,
 * floors), rebuilds `CatalogInputs` and `combos` the way `App.tsx` does, runs
 * `buildRankedCatalog(inputs, combos, coreCount)` and `buildExport(cat, selection)` exactly as
 * `generate.worker.ts` does, and writes a new export JSON plus a `.meta.json` with timings,
 * the mix, and (optionally) a field-by-field comparison with the saved export.
 *
 * Run with tsx (installed in a scratch folder, nothing in the app folder is touched):
 *
 *   tsx batch-generate.ts --export <saved.json> --src <folder with the app's src/*.ts> --out <out.json>
 *       [--compare <saved.json>] [--shares 30,30,10,20,10] [--apc 4] [--corridor 1.5] [--diversify]
 *       [--label name]
 *
 * `--src` may point at the app's own `src` (baseline) or at a patched copy (see prepare-src.mjs).
 * Bare imports inside the app modules (`polygon-clipping`) resolve from a `node_modules` folder
 * above `--src`, so a patched copy must live below a folder that has one.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";

type Pt = { x: number; y: number };

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith("--") ? "" : v;
}
const has = (name: string) => process.argv.includes(`--${name}`);

async function main() {
  const exportPath = path.resolve(arg("export") ?? "");
  const srcDir = path.resolve(arg("src") ?? "");
  const outPath = path.resolve(arg("out") ?? "");
  if (!exportPath || !srcDir || !outPath) throw new Error("--export, --src and --out are required");
  const label = arg("label", path.basename(outPath, ".json"))!;
  const shares = (arg("shares", "30,30,10,20,10") as string).split(",").map(Number);
  const apartmentsPerCore = Number(arg("apc", "4"));
  const corridorWidth = Number(arg("corridor", "1.5"));
  const diversifyFloors = has("diversify");
  const comparePath = arg("compare");

  const imp = async (m: string) => import(pathToFileURL(path.join(srcDir, `${m}.ts`)).href);
  const requireFromSrc = createRequire(path.join(srcDir, "x.js"));
  const polygonClipping = requireFromSrc("polygon-clipping") as typeof import("polygon-clipping").default;
  const { solveMix } = await imp("mix");
  const { buildCombinations } = await imp("combinations");
  const { buildRankedCatalog } = await imp("catalog");
  const { buildExport } = await imp("exportLayouts");
  const { coreShadowAreaPerFloor } = await imp("placement");
  const { effectiveWallFactor } = await imp("walls");
  const { boundingBox, polygonArea } = await imp("geometry");
  const { DEFAULT_TYPES } = await imp("types");
  const variants = await imp("variants");
  const freeform = await imp("freeform");
  const catalogMod = await imp("catalog");

  const doc = JSON.parse(readFileSync(exportPath, "utf8"));
  if (doc.format !== "apartment-mix-layouts") throw new Error("not an apartment-mix export");

  // ── Rebuild the inputs the way App.tsx holds them ───────────────────────────
  const contours = doc.building.contours.map((c: { id: string; name: string; points: Pt[] }) => ({ id: c.id, kind: "contour", name: c.name, points: c.points }));
  const cores = doc.building.cores.map((c: { id: string; name: string; type: string; points: Pt[] }) => ({ id: c.id, kind: "core", name: c.name, points: c.points, coreType: c.type }));
  const supportPoints = doc.building.supportPoints.map((p: { id: string; x: number; y: number }) => ({ id: p.id, x: p.x, y: p.y }));
  const defaults = new Map((DEFAULT_TYPES as { id: string }[]).map((t) => [t.id, t]));
  const types = doc.types.map((t: { id: string; name: string; color: string; targetArea: number; minArea: number; maxArea: number }, i: number) => ({
    ...(defaults.get(t.id) ?? {}),
    id: t.id,
    name: t.name,
    color: t.color,
    share: shares[i] ?? 0,
    locked: false,
    targetArea: t.targetArea,
    minArea: t.minArea,
    maxArea: t.maxArea,
  }));
  const program = { floors: doc.building.floors, apartmentsPerCore, corridorWidth };

  type Ring = [number, number][];
  const toRing = (points: Pt[]): Ring => {
    const ring = points.map((p) => [p.x, p.y] as [number, number]);
    const [f] = ring;
    const l = ring[ring.length - 1];
    if (f && l && (f[0] !== l[0] || f[1] !== l[1])) ring.push([f[0], f[1]]);
    return ring;
  };
  const ringArea = (ring: Ring) => {
    let a = 0;
    for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    return a / 2;
  };
  const multiPolyArea = (mp: Ring[][]) => {
    let a = 0;
    for (const poly of mp) poly.forEach((r, i) => (a += Math.abs(ringArea(r)) * (i === 0 ? 1 : -1)));
    return a;
  };
  const overlapArea = (cs: typeof contours, ks: typeof cores) => {
    if (cs.length === 0 || ks.length === 0) return 0;
    try {
      const u = polygonClipping.union(cs.map((c: { points: Pt[] }) => [toRing(c.points)]) as never) as Ring[][];
      const o = polygonClipping.intersection(u as never, ks.map((c: { points: Pt[] }) => [toRing(c.points)]) as never) as Ring[][];
      return multiPolyArea(o);
    } catch {
      return 0;
    }
  };
  const activeCores = cores.filter((c: { points: Pt[] }) => overlapArea(contours, [c]) > 1e-6);
  const footprintArea = contours.reduce((s: number, c: { points: Pt[] }) => s + polygonArea(c.points), 0);
  const coreFootprintArea = overlapArea(contours, cores);
  const box = boundingBox(contours.flatMap((c: { points: Pt[] }) => c.points));
  const longSide = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  const corridorAreaPerFloor = 0.15 * longSide * program.corridorWidth;
  const wallFactor = effectiveWallFactor(types.map((t: { targetArea: number; share: number }) => ({ area: t.targetArea, weight: t.share })));
  const coreShadowArea = coreShadowAreaPerFloor(contours, activeCores);
  const mix = solveMix({
    footprintArea,
    coreFootprintArea,
    coreShadowAreaPerFloor: coreShadowArea,
    corridorAreaPerFloor,
    coreCount: activeCores.length,
    drawnCoreCount: cores.length,
    types,
    program,
    countOverrides: {},
    wallFactor,
  });
  const combos = buildCombinations({ mix, floors: program.floors, floorNetArea: mix.netArea / program.floors, floorSlotCap: Infinity, diversifyFloors });
  const inputs = { contours, cores: activeCores, program, supportPoints, types };

  const constants = {
    MAX_OPTIONS: variants.MAX_OPTIONS,
    CANDIDATES: variants.CANDIDATES,
    FLOOR_CANDIDATES: catalogMod.FLOOR_CANDIDATES,
    SNAP_CANDIDATES: catalogMod.SNAP_CANDIDATES,
    BUILDINGS_PER_COMBO: catalogMod.BUILDINGS_PER_COMBO,
    ATTEMPTS_PER_FLOOR: (freeform as { ATTEMPTS_PER_FLOOR?: number }).ATTEMPTS_PER_FLOOR ?? "(not exported; see patch log)",
  };
  console.error(`[${label}] src=${srcDir}`);
  console.error(`[${label}] constants ${JSON.stringify(constants)}`);
  console.error(`[${label}] mix: ${mix.totalUnits} units, net ${mix.netArea.toFixed(1)} m2, per type ${mix.perType.map((r: { type: { name: string }; count: number; adjustedSize: number }) => `${r.type.name}:${r.count}@${r.adjustedSize.toFixed(1)}`).join(" ")}; combos ${combos.length}`);

  // ── Generate + export, as generate.worker.ts does ───────────────────────────
  let lastStage = "";
  const t0 = performance.now();
  const cat = buildRankedCatalog(inputs, combos, activeCores.length, (p: { stage: string; fraction: number }) => {
    if (p.stage !== lastStage) {
      lastStage = p.stage;
      console.error(`[${label}] ${((performance.now() - t0) / 1000).toFixed(1)} s  ${p.stage}`);
    }
  });
  const generateMs = performance.now() - t0;
  const top = cat.space.buildings?.[0]?.[0];
  const selection = top ? { combo: 0, floors: top.floors.map((ch: object) => ({ ...ch })) } : { combo: 0, floors: [] };
  const t1 = performance.now();
  const out = buildExport(cat, selection);
  const exportMs = performance.now() - t1;
  console.error(`[${label}] generate ${(generateMs / 1000).toFixed(1)} s (fillMs ${cat.fillMs()?.toFixed(0)}), export ${(exportMs / 1000).toFixed(1)} s, plans ${out.plans.length}, options ${out.options.length}`);

  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(out));

  // ── Fingerprints and comparison ─────────────────────────────────────────────
  const planKey = (p: { id: string; units: { rings: Pt[][] }[] }) => `${p.id}=${JSON.stringify(p.units.map((u) => u.rings))}`;
  const optionKey = (o: { plans: string[]; score: number; floors: { units: { rings: Pt[][] }[] }[] }) =>
    `${o.plans.join("+")}|${o.score}|${JSON.stringify(o.floors.map((f) => f.units.map((u) => u.rings)))}`;
  const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
  const fingerprint = (d: typeof out) => ({
    plans: sha(d.plans.map(planKey).join("\n")),
    options: sha(d.options.map(optionKey).join("\n")),
    plans_n: d.plans.length,
    options_n: d.options.length,
  });
  const meta: Record<string, unknown> = {
    label,
    export: exportPath,
    src: srcDir,
    node: process.version,
    generatedAt: new Date().toISOString(),
    params: { shares, apartmentsPerCore, corridorWidth, diversifyFloors },
    constants,
    mix: { totalUnits: mix.totalUnits, netArea: mix.netArea, perType: mix.perType.map((r: { type: { name: string }; count: number; adjustedSize: number }) => ({ type: r.type.name, count: r.count, size: r.adjustedSize })), warnings: mix.warnings },
    combos: combos.length,
    comboRecipes: combos.map((c: { floors: { units: { name: string }[] }[] }) => c.floors.map((f) => f.units.map((u) => u.name).join(","))),
    timing: { generateMs, fillMs: cat.fillMs(), exportMs },
    staging: { slots: (variants.CANDIDATES.combos as number) * program.floors * (variants.CANDIDATES.groupings as number) * (variants.CANDIDATES.orders as number) * 2, note: "upper bound: combos x floors x groupings x orders x engines; fewer when candidates collapse" },
    fingerprint: fingerprint(out),
  };
  if (comparePath) {
    const ref = JSON.parse(readFileSync(path.resolve(comparePath), "utf8"));
    const refPlans = new Map(ref.plans.map((p: { id: string }) => [p.id, p]));
    const outPlans = new Map(out.plans.map((p) => [p.id, p]));
    let sameIds = 0;
    let sameGeom = 0;
    const differing: string[] = [];
    for (const [id, p] of outPlans) {
      const r = refPlans.get(id) as { id: string; units: { rings: Pt[][] }[] } | undefined;
      if (!r) continue;
      sameIds++;
      if (planKey(r) === planKey(p as never)) sameGeom++;
      else if (differing.length < 10) differing.push(id);
    }
    let sameOptions = 0;
    let sameOptionPlans = 0;
    let sameScores = 0;
    const n = Math.min(ref.options.length, out.options.length);
    for (let i = 0; i < n; i++) {
      const a = ref.options[i];
      const b = out.options[i];
      if (a.plans.join("+") === b.plans.join("+")) sameOptionPlans++;
      if (Math.abs(a.score - b.score) < 1e-9) sameScores++;
      if (optionKey(a) === optionKey(b)) sameOptions++;
    }
    meta.compare = {
      ref: path.resolve(comparePath),
      refFingerprint: fingerprint(ref),
      plans_ref: ref.plans.length,
      plans_out: out.plans.length,
      plans_same_id: sameIds,
      plans_same_geometry: sameGeom,
      plans_differing_examples: differing,
      options_ref: ref.options.length,
      options_out: out.options.length,
      options_same_plan_refs: sameOptionPlans,
      options_same_score: sameScores,
      options_identical: sameOptions,
      identical: ref.plans.length === out.plans.length && sameGeom === out.plans.length && sameOptions === out.options.length && ref.options.length === out.options.length,
    };
    console.error(`[${label}] compare: plans ${sameGeom}/${out.plans.length} identical (ref ${ref.plans.length}); options ${sameOptions}/${out.options.length} identical (plan refs ${sameOptionPlans}, scores ${sameScores}); identical=${(meta.compare as { identical: boolean }).identical}`);
  }
  writeFileSync(outPath.replace(/\.json$/i, "") + ".meta.json", JSON.stringify(meta, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
