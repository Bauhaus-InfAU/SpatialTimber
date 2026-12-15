import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import polygonClipping from "polygon-clipping";
import { Canvas, INITIAL_TRANSFORM } from "./Canvas";
import type { ViewerTransform } from "./Canvas";
import { Sidebar } from "./Sidebar";
import { boundingBox, floorStackOffset, polygonArea, rectanglePoints } from "./geometry";
import { balanceShares, rebalanceShares, removeTypeBalanced, solveMix } from "./mix";
import { coreShadowAreaPerFloor as computeCoreShadowArea } from "./placement";
import { corridorAllowancePerFloor } from "./middleCorridor";
import { buildCombinations } from "./combinations";
import { assembleLayout, buildRankedCatalog, createCatalog, restoreCatalog } from "./catalog";
import type { GenerateProgress } from "./catalog";
import type { GenerateMessage, GenerateRequest } from "./generate.worker";
import { buildExport } from "./exportLayouts";
import { CORE_TYPES, resizeCoreToType } from "./corePlan";
import type { CoreTypeId } from "./corePlan";
import type { Catalog } from "./catalog";
import { buildVariantSpace, clampSelection, decodeSelection, encodeSelection, totalOptions, buildingIndexOf } from "./variants";
import type { Engine, FloorChoice, Selection, VariantSpace } from "./variants";
import type { Combination } from "./combinations";
import { generateSupportPoints, overSpacedSupportIds, projectToFacade, syncCoreAnchors } from "./supports";
import type { ApartmentType, Draft, DrawMode, Point2D, Program, Shape, ShapeKind, SupportPoint, ToolId } from "./types";
import { DEFAULT_PROGRAM, DEFAULT_TYPES, GRID_STEP, TYPE_PALETTE } from "./types";
import { effectiveWallFactor } from "./walls";

type Pair = [number, number];
type Ring = Pair[];
type Poly = Ring[];
type MultiPoly = Poly[];

function toRing(points: Point2D[]): Ring {
  const ring = points.map((p) => [p.x, p.y] as Pair);
  const [first] = ring;
  const last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
  return ring;
}

function ringArea(ring: Ring): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area / 2;
}

function multiPolyArea(mp: MultiPoly): number {
  let area = 0;
  for (const poly of mp) {
    for (let i = 0; i < poly.length; i++) {
      area += Math.abs(ringArea(poly[i])) * (i === 0 ? 1 : -1);
    }
  }
  return area;
}

function clippedCoreArea(contours: Shape[], cores: Shape[]): number {
  if (contours.length === 0 || cores.length === 0) return 0;

  const contourMP = contours.map((c) => [toRing(c.points)]) as MultiPoly;
  const coreMP = cores.map((c) => [toRing(c.points)]) as MultiPoly;

  try {
    const unionedContours = polygonClipping.union(contourMP) as MultiPoly;
    const overlap = polygonClipping.intersection(unionedContours, coreMP) as MultiPoly;
    return multiPolyArea(overlap);
  } catch {
    return 0;
  }
}

function coreAreaInsideContours(contours: Shape[], core: Shape): number {
  if (contours.length === 0) return 0;
  const contourMP = contours.map((c) => [toRing(c.points)]) as MultiPoly;
  const coreMP = [[toRing(core.points)]] as MultiPoly;
  try {
    const unionedContours = polygonClipping.union(contourMP) as MultiPoly;
    const overlap = polygonClipping.intersection(unionedContours, coreMP) as MultiPoly;
    return multiPolyArea(overlap);
  } catch {
    return 0;
  }
}

let idCounter = 0;
const nextId = (prefix: string) => `${prefix}-${++idCounter}`;

/** The part of an exported JSON (see exportLayouts.ts) that Import reads. */
type ImportDoc = {
  format?: string;
  building?: {
    floors?: number;
    contours?: { name?: string; points: Point2D[] }[];
    cores?: { name?: string; type?: string; points: Point2D[] }[];
    supportPoints?: { x: number; y: number }[];
  };
  types?: { id: string; name: string; color?: string; targetArea: number; minArea: number; maxArea: number }[];
};

/** View that fits the shapes — the floor copies extend the plan downwards, so the whole stack. */
function fitTransform(shapes: Shape[], floors: number): ViewerTransform {
  if (shapes.length === 0) return INITIAL_TRANSFORM;
  const points = shapes.flatMap((s) => s.points);
  const box = boundingBox(points);
  const stackHeight = box.maxY - box.minY + floorStackOffset(points) * (floors - 1);
  const width = Math.max(box.maxX - box.minX, 4);
  const height = Math.max(stackHeight, 4);
  return {
    metresAcross: Math.max(width, height) * 1.35,
    centerX: (box.minX + box.maxX) / 2,
    centerY: box.minY + stackHeight / 2,
  };
}

// ─── TEMP: hard-coded starting geometry ─────────────────────────────────────
// TEMP BLOCK — remove when drawing the building each time is wanted again.
// Redrawing the contour and cores on every reload was slowing iteration, so the
// app starts with a 40 × 13.75 m contour (550 m²) and two 5.0 × 6.25 m cores
// (31.3 m² each, 5.00 m axis grid) sitting on its lower facade.
// They are ordinary shapes: select them, drag edges, delete or redraw at will.
// The sidebar also opens at step 03 because steps 01–02 are covered by this.
function tempSeedShapes(): Shape[] {
  const contour: Shape = {
    id: nextId("contour"),
    kind: "contour",
    name: "Contour 1",
    points: rectanglePoints({ x: -20, y: -10 }, { x: 20, y: 3.75 }),
  };
  const core1: Shape = {
    id: nextId("core"),
    kind: "core",
    name: "Core 1",
    points: rectanglePoints({ x: -11.875, y: -2.5 }, { x: -6.875, y: 3.75 }),
  };
  const core2: Shape = {
    id: nextId("core"),
    kind: "core",
    name: "Core 2",
    points: rectanglePoints({ x: 5, y: -2.5 }, { x: 10, y: 3.75 }),
  };
  return [contour, core1, core2];
}
// ─── END TEMP ───────────────────────────────────────────────────────────────

export function App() {
  // TEMP: seeded with the hard-coded contour + cores (see tempSeedShapes above);
  // the tool starts on "select" since the outline already exists.
  const [shapes, setShapes] = useState<Shape[]>(tempSeedShapes);
  /** Latest shapes for callbacks that must not go stale. */
  const shapesRef = useRef<Shape[]>(shapes);
  shapesRef.current = shapes;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tool, setTool] = useState<ToolId>("select");
  const [drawMode, setDrawMode] = useState<DrawMode>("lines");
  const [orthoMode, setOrthoMode] = useState(true);
  const [snapMode, setSnapMode] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transform, setTransform] = useState<ViewerTransform>(INITIAL_TRANSFORM);

  const [supportPoints, setSupportPoints] = useState<SupportPoint[]>([]);
  const [selectedSupportId, setSelectedSupportId] = useState<string | null>(null);

  const [types, setTypes] = useState<ApartmentType[]>(DEFAULT_TYPES);
  const [program, setProgram] = useState<Program>(DEFAULT_PROGRAM);

  const [solving, setSolving] = useState(false);
  /** Where the running Generate stands; null when idle. */
  const [progress, setProgress] = useState<GenerateProgress | null>(null);
  const workerRef = useRef<Worker | null>(null);

  const contours = useMemo(() => shapes.filter((s) => s.kind === "contour"), [shapes]);
  const cores = useMemo(() => shapes.filter((s) => s.kind === "core"), [shapes]);
  const activeCores = useMemo(() => cores.filter((c) => coreAreaInsideContours(contours, c) > 1e-6), [contours, cores]);

  /**
   * A contour drawn wholly inside another contour is almost always a core the
   * user drew with the wrong tool — it silently inflates the footprint instead
   * of being subtracted from it. Detected by overlap area, not by vertex
   * containment, so a core sitting flush on the outer wall is still caught.
   */
  const suspectCoreIds = useMemo(
    () =>
      contours
        .filter((inner) => {
          const innerArea = polygonArea(inner.points);
          if (innerArea <= 1e-6) return false;
          return contours.some(
            (outer) =>
              outer.id !== inner.id &&
              polygonArea(outer.points) > innerArea &&
              coreAreaInsideContours([outer], inner) >= innerArea * 0.999,
          );
        })
        .map((s) => s.id),
    [contours],
  );

  const footprintArea = useMemo(() => contours.reduce((s, c) => s + polygonArea(c.points), 0), [contours]);
  const coreFootprintArea = useMemo(() => clippedCoreArea(contours, cores), [contours, cores]);

  /**
   * Corridor allowance per floor: 15 % of the floor's long side × corridor
   * width. With corridors pruned to what access needs, most units open
   * straight off a core — only short stubs remain.
   * A deep building with the middle corridor keeps the corridor in front of
   * all its cores instead (middleCorridor.ts).
   */
  const corridorAreaPerFloor = useMemo(
    () => corridorAllowancePerFloor(contours, activeCores, program),
    [contours, activeCores, program],
  );

  /** Brief-wide gross-up for walls, weighted by each type's share of the mix. */
  const wallFactor = useMemo(
    () => effectiveWallFactor(types.map((t) => ({ area: t.targetArea, weight: t.share }))),
    [types],
  );

  /**
   * User-pinned unit counts (typeId → count) from the Program check steppers.
   * They hold for the current iteration only — any change to the brief or the
   * drawing resets them.
   */
  const [countOverrides, setCountOverrides] = useState<Record<string, number>>({});
  useEffect(() => {
    setCountOverrides({});
  }, [shapes, types, program]);

  const overrideCount = useCallback((typeId: string, count: number) => {
    setCountOverrides((prev) => ({ ...prev, [typeId]: Math.max(0, Math.round(count)) }));
  }, []);

  const resetCountOverrides = useCallback(() => setCountOverrides({}), []);

  /** Dead pockets behind floating cores — excluded from the net like cores. */
  const coreShadowArea = useMemo(
    () => computeCoreShadowArea(contours, activeCores),
    [contours, activeCores],
  );

  const mix = useMemo(
    () =>
      solveMix({
        footprintArea,
        coreFootprintArea,
        coreShadowAreaPerFloor: coreShadowArea,
        corridorAreaPerFloor,
        coreCount: activeCores.length,
        drawnCoreCount: cores.length,
        types,
        program,
        countOverrides,
        wallFactor,
      }),
    [footprintArea, coreFootprintArea, coreShadowArea, corridorAreaPerFloor, activeCores.length, cores.length, types, program, countOverrides, wallFactor],
  );

  // ─── Combinations preview ───────────────────────────────────────────────────

  const [diversifyFloors, setDiversifyFloors] = useState(false);
  const [sameFloors, setSameFloors] = useState(false);

  const combos = useMemo(() => {
    if (mix.totalUnits === 0) return [];
    return buildCombinations({
      mix,
      floors: program.floors,
      floorNetArea: mix.netArea / program.floors,
      // Core capacity is advisory — the program check warns when it is
      // exceeded, but no unit is ever dropped for it.
      floorSlotCap: Infinity,
      diversifyFloors,
      sameFloors,
    });
  }, [mix, program.floors, diversifyFloors, sameFloors]);

  // ─── Variant space ──────────────────────────────────────────────────────────
  // Three explicit choices: A floor groups (per building), B core grouping and
  // C order (per floor), plus the engine per floor. Every option is
  // enumerated up front; the catalog places them all in one go.

  /** Unranked preview of the options, shown until the first Generate ranks them. */
  const previewSpace = useMemo(() => buildVariantSpace(combos, activeCores.length), [combos, activeCores.length]);
  /** The ranked space from the last Generate, with the combos it was built from. */
  const [ranked, setRanked] = useState<{ space: VariantSpace; combos: Combination[] } | null>(null);
  const space = ranked?.space ?? previewSpace;
  /** The brief changed since the last Generate — the ranked options describe old units. */
  const spaceStale = ranked !== null && ranked.combos !== combos;
  const spaceRef = useRef(space);
  spaceRef.current = space;
  const [selection, setSelection] = useState<Selection>({ combo: 0, floors: [] });
  useEffect(() => {
    setSelection((s) => clampSelection(space, s));
  }, [space]);
  const [browseAll, setBrowseAll] = useState(false);
  const browseTotal = useMemo(() => totalOptions(space), [space]);
  const browseIndex = useMemo(() => encodeSelection(space, clampSelection(space, selection)), [space, selection]);
  const setBrowseIndex = useCallback(
    (index: number) => setSelection(decodeSelection(space, Math.max(0, Math.min(browseTotal - 1, index)))),
    [space, browseTotal],
  );
  /** Every option was ranked for one engine — stepping to it shows that engine. */
  const withPreferredEngines = useCallback((sel: Selection): Selection => {
    const cat = catalogRef.current;
    if (!cat) return sel;
    return {
      ...sel,
      floors: sel.floors.map((ch, f) => ({ ...ch, engine: cat.preferred(sel.combo, f, ch.grouping, ch.order) })),
    };
  }, []);
  const setCombo = useCallback(
    (combo: number) =>
      setSelection((s) => {
        // A floor group opens on its best-ranked building when it has one.
        const first = space.buildings?.[combo]?.[0];
        if (first) return { combo, floors: first.floors.map((ch) => ({ ...ch })) };
        return withPreferredEngines(clampSelection(space, { ...s, combo }));
      }),
    [space, withPreferredEngines],
  );
  /** Ranked building `k` of the current floor group. */
  const setBuilding = useCallback(
    (k: number) =>
      setSelection((s) => {
        const list = space.buildings?.[s.combo];
        const b = list?.[Math.max(0, Math.min((list?.length ?? 1) - 1, k))];
        return b ? { combo: s.combo, floors: b.floors.map((ch) => ({ ...ch })) } : s;
      }),
    [space],
  );
  const buildingRank = useMemo(() => buildingIndexOf(space, clampSelection(space, selection)), [space, selection]);
  const setFloorChoice = useCallback(
    (floor: number, patch: Partial<FloorChoice>) =>
      setSelection((s) => {
        const base = clampSelection(space, s);
        const floors = base.floors.map((ch, f) => (f === floor ? { ...ch, ...patch } : ch));
        // A new grouping has its own order list — restart at its first order.
        if (patch.grouping !== undefined && patch.order === undefined) floors[floor].order = 0;
        const next = clampSelection(space, { ...base, floors });
        // A new option brings its ranked engine; an explicit engine click stays.
        if (patch.engine !== undefined) return next;
        const cat = catalogRef.current;
        const ch = next.floors[floor];
        if (cat && ch) ch.engine = cat.preferred(next.combo, floor, ch.grouping, ch.order);
        return next;
      }),
    [space],
  );

  // ─── Placement ──────────────────────────────────────────────────────────────

  /** Once the user has placed apartments, every input change re-places live. */
  const autoPlaceRef = useRef(false);

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const catalogRef = useRef<Catalog | null>(null);
  catalogRef.current = catalog;
  /** Bumped whenever a slot is computed on demand so the sidebar's progress stays live. */
  const [catalogTick, setCatalogTick] = useState(0);

  const inputs = useMemo(
    () => ({ contours, cores: activeCores, program, supportPoints, types }),
    [contours, activeCores, program, supportPoints, types],
  );

  /**
   * "Generate": try a wide set of candidates at every step, place them all
   * with both engines, keep the best five per step, and show the winner.
   */
  const generate = useCallback(() => {
    autoPlaceRef.current = true;
    setSolving(true);
    setProgress({ stage: "Starting", fraction: 0 });

    const adopt = (cat: Catalog) => {
      setRanked({ space: cat.space, combos });
      const top = cat.space.buildings?.[0]?.[0];
      setSelection(
        top
          ? { combo: 0, floors: top.floors.map((ch) => ({ ...ch })) }
          : {
              combo: 0,
              floors: cat.space.combos[0]?.floors.map((_fl, f) => ({ grouping: 0, order: 0, engine: cat.preferred(0, f, 0, 0) })) ?? [],
            },
      );
      setCatalog(cat);
    };
    const fail = (message: string) => {
      // Never leave the button stuck on "Placing…" — report and recover.
      console.error("Placement failed", message);
      window.alert(`Placement failed: ${message}
Reload the page and try again.`);
    };
    const finish = () => {
      setSolving(false);
      setProgress(null);
    };

    if (typeof Worker === "undefined") {
      // No workers here: run inline, as before.
      try {
        adopt(buildRankedCatalog(inputs, combos, activeCores.length));
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      } finally {
        finish();
      }
      return;
    }

    // Off the main thread, so the canvas can show what is happening meanwhile.
    workerRef.current?.terminate();
    const worker = new Worker(new URL("./generate.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    worker.onmessage = (e: MessageEvent<GenerateMessage>) => {
      const msg = e.data;
      if (msg.type === "progress") {
        setProgress(msg.progress);
        return;
      }
      if (msg.type === "done") adopt(restoreCatalog(inputs, msg.snapshot));
      else if (msg.type === "error") fail(msg.message);
      worker.terminate();
      if (workerRef.current === worker) workerRef.current = null;
      finish();
    };
    worker.onerror = (e) => {
      fail(e.message || "the placement worker crashed");
      worker.terminate();
      if (workerRef.current === worker) workerRef.current = null;
      finish();
    };
    const request: GenerateRequest = { job: "generate", inputs, combos, coreCount: activeCores.length };
    worker.postMessage(request);
  }, [inputs, combos, activeCores.length]);

  /** Export every option of the last Generate as one JSON file. */
  const [exporting, setExporting] = useState(false);
  const exportLayouts = useCallback(() => {
    const cat = catalogRef.current;
    if (!cat || !ranked) return;
    const download = (json: string) => {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      // e.g. apartment-mix-layouts-40m_14m-2026-09-25-12-07-33.json: building width and depth, rounded.
      const pts = cat.inputs.contours.flatMap((c) => c.points);
      const size = pts.length
        ? `${Math.round(Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x)))}m_${Math.round(Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)))}m-`
        : "";
      a.download = `apartment-mix-layouts-${size}${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    setExporting(true);
    setProgress({ stage: "Exporting plans", fraction: 0 });
    const finish = () => {
      setExporting(false);
      setProgress(null);
    };
    if (typeof Worker === "undefined") {
      try {
        download(JSON.stringify(buildExport(cat, selection)));
      } finally {
        finish();
      }
      return;
    }
    const worker = new Worker(new URL("./generate.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<GenerateMessage>) => {
      const msg = e.data;
      if (msg.type === "progress") {
        setProgress(msg.progress);
        return;
      }
      if (msg.type === "exported") download(msg.json);
      else if (msg.type === "error") window.alert(`Export failed: ${msg.message}`);
      worker.terminate();
      finish();
    };
    worker.onerror = (e) => {
      window.alert(`Export failed: ${e.message || "the export worker crashed"}`);
      worker.terminate();
      finish();
    };
    // The catalog crosses to the worker as plain data; every kept slot is already placed.
    const request: GenerateRequest = { job: "export", inputs: cat.inputs, snapshot: cat.snapshot(), selection };
    worker.postMessage(request);
  }, [ranked, selection]);

  // A generate still running when the app unmounts is dropped.
  useEffect(() => () => workerRef.current?.terminate(), []);

  // Before the first "Generate": geometry changes just drop any stale catalog.
  // After it: they swap in a fresh lazy catalog over the same ranked space
  // (debounced so dragging a core stays smooth) — only the options on screen
  // are re-placed, the rest wait until viewed or the next Generate.
  useEffect(() => {
    if (!autoPlaceRef.current) {
      setCatalog(null);
      return;
    }
    const timer = setTimeout(() => {
      // Keep each option's ranked engine across the geometry change.
      const prev = catalogRef.current;
      const preferred = new Map<string, Engine>();
      prev?.space.floors.forEach((floors, a) =>
        floors.forEach((fo, f) =>
          fo.groupings.forEach((_g, b) =>
            (fo.orders[b] ?? [fo.groupings[b]]).forEach((_o, c) => preferred.set(`${a}:${f}:${b}:${c}`, prev.preferred(a, f, b, c))),
          ),
        ),
      );
      setCatalog(createCatalog(inputs, spaceRef.current, undefined, preferred));
    }, 120);
    return () => clearTimeout(timer);
  }, [inputs]);

  /** The plan on screen: the selected option, read (or computed) from the catalog. */
  const layout = useMemo(() => {
    if (!catalog) return null;
    const before = catalog.progress().done;
    const result = assembleLayout(catalog, selection);
    if (catalog.progress().done !== before) setTimeout(() => setCatalogTick((t) => t + 1), 0);
    return result;
  }, [catalog, selection]);
  const catalogProgress = useMemo(() => (catalog ? catalog.progress() : null), [catalog, catalogTick]);

  // ─── Shape editing ──────────────────────────────────────────────────────────

  const finishShape = useCallback(
    (kind: ShapeKind, points: Point2D[]) => {
      if (points.length < 3 || polygonArea(points) < GRID_STEP * GRID_STEP * 0.5) {
        setDraft(null);
        return;
      }
      // A shape traced wholly inside an existing contour is a core, whatever
      // tool it was drawn with — nesting contours would only inflate the
      // footprint. The ⇄ button in the shape list undoes this if it was wrong.
      let resolvedKind = kind;
      if (kind === "contour") {
        const area = polygonArea(points);
        const overlap = coreAreaInsideContours(contours, { id: "", kind: "core", name: "", points });
        if (contours.length > 0 && overlap >= area * 0.999) resolvedKind = "core";
      }
      setShapes((prev) => {
        const sameKind = prev.filter((s) => s.kind === resolvedKind).length;
        const name = resolvedKind === "contour" ? `Contour ${sameKind + 1}` : `Core ${sameKind + 1}`;
        return [...prev, { id: nextId(resolvedKind), kind: resolvedKind, name, points }];
      });
      setDraft(null);
      // One building per iteration — the outline is done, so drop back to select.
      if (resolvedKind === "contour") setTool("select");
    },
    [contours],
  );

  const handleDraftPoint = useCallback(
    (p: Point2D) => {
      if (tool === "select" || tool === "support") return;
      const kind: ShapeKind = tool;
      if (!draft) {
        setDraft({ kind, points: [p], cursor: p });
        return;
      }
      if (drawMode === "rectangle") {
        finishShape(kind, rectanglePoints(draft.points[0], p));
        return;
      }
      setDraft({ ...draft, points: [...draft.points, p], cursor: p });
    },
    [draft, drawMode, finishShape, tool],
  );

  const handleCloseDraft = useCallback(() => {
    if (draft) finishShape(draft.kind, draft.points);
  }, [draft, finishShape]);

  /** After a core changed, move the support columns its corners anchor along with it. */
  const reanchorSupports = useCallback((before: Shape | null, after: Shape | null) => {
    if ((!before && !after) || (before?.kind !== "core" && after?.kind !== "core")) return;
    setSupportPoints((prev) => {
      if (prev.length === 0) return prev;
      const cs = shapesRef.current.filter((s) => s.kind === "contour");
      const ks = shapesRef.current.filter((s) => s.kind === "core");
      return syncCoreAnchors(prev, cs, ks, before, after, () => nextId("support"));
    });
  }, []);

  const handleUpdateShape = useCallback(
    (shapeId: string, points: Point2D[]) => {
      const before = shapesRef.current.find((s) => s.id === shapeId) ?? null;
      const after = before ? { ...before, points } : null;
      setShapes((prev) => prev.map((s) => (s.id === shapeId ? { ...s, points } : s)));
      reanchorSupports(before, after);
    },
    [reanchorSupports],
  );

  /** Give a core a stair/lift type; its outline takes the type's size, facade edge kept. */
  const setCoreType = useCallback(
    (shapeId: string, type: CoreTypeId) => {
      const prev = shapesRef.current;
      const target = prev.find((s) => s.id === shapeId && s.kind === "core");
      const t = CORE_TYPES.find((x) => x.id === type);
      if (!target || !t) return;
      const points = resizeCoreToType(target, prev.filter((s) => s.kind === "contour"), t);
      const after: Shape = { ...target, coreType: type, points };
      setShapes((cur) => cur.map((s) => (s.id === shapeId ? after : s)));
      reanchorSupports(target, after);
    },
    [reanchorSupports],
  );

  /** Re-label a shape as a core or back to a contour, keeping its geometry. */
  const convertShape = useCallback((shapeId: string) => {
    setShapes((prev) => {
      const target = prev.find((s) => s.id === shapeId);
      if (!target) return prev;
      const nextKind: ShapeKind = target.kind === "contour" ? "core" : "contour";
      const sameKind = prev.filter((s) => s.kind === nextKind && s.id !== shapeId).length;
      return prev.map((s) =>
        s.id === shapeId
          ? { ...s, kind: nextKind, name: `${nextKind === "core" ? "Core" : "Contour"} ${sameKind + 1}` }
          : s,
      );
    });
  }, []);

  const deleteShape = useCallback((id: string) => {
    setShapes((prev) => prev.filter((s) => s.id !== id));
    setSelectedId((cur) => (cur === id ? null : cur));
  }, []);

  const clearAll = useCallback(() => {
    autoPlaceRef.current = false;
    setShapes([]);
    setDraft(null);
    setSelectedId(null);
    setCatalog(null);
    setSupportPoints([]);
    setSelectedSupportId(null);
  }, []);

  // ─── Support points ─────────────────────────────────────────────────────────

  /** Points red-flagged for a gap over 6.25 m to a facade neighbour. */
  const overSpacedIds = useMemo(
    () => overSpacedSupportIds(contours, supportPoints),
    [contours, supportPoints],
  );

  const generateSupports = useCallback(
    (mode: "independent" | "mirrored" = "independent") => {
      setSupportPoints(generateSupportPoints(contours, activeCores, () => nextId("support"), mode));
      setSelectedSupportId(null);
    },
    [contours, activeCores],
  );

  /** Click in "place more points" mode — only lands if reasonably near a facade. */
  const addSupportPoint = useCallback(
    (world: Point2D) => {
      const proj = projectToFacade(contours, world);
      if (!proj || proj.distance > 3) return;
      const point = { id: nextId("support"), x: proj.point.x, y: proj.point.y };
      setSupportPoints((prev) => [...prev, point]);
      setSelectedSupportId(point.id);
    },
    [contours],
  );

  /** Dragging a point slides it along its facade, snapped to the grid. */
  const moveSupportPoint = useCallback(
    (id: string, world: Point2D) => {
      const proj = projectToFacade(contours, world);
      if (!proj) return;
      setSupportPoints((prev) =>
        prev.map((p) => (p.id === id ? { ...p, x: proj.point.x, y: proj.point.y } : p)),
      );
    },
    [contours],
  );

  const deleteSupportPoint = useCallback((id: string) => {
    setSupportPoints((prev) => prev.filter((p) => p.id !== id));
    setSelectedSupportId((cur) => (cur === id ? null : cur));
  }, []);

  const selectSupport = useCallback((id: string | null) => {
    setSelectedSupportId(id);
    if (id) setSelectedId(null);
  }, []);

  // Support points hang off the facade — with no contour left they are orphans.
  useEffect(() => {
    if (contours.length === 0) {
      setSupportPoints([]);
      setSelectedSupportId(null);
    }
  }, [contours.length]);

  const selectTool = useCallback(
    (next: ToolId) => {
      // Single building per iteration — with a contour drawn, the contour tool
      // stays off until it is deleted.
      if (next === "contour" && contours.length > 0) return;
      setTool(next);
      setDraft(null);
      if (next !== "select") setSelectedId(null);
      if (next !== "select" && next !== "support") setSelectedSupportId(null);
    },
    [contours.length],
  );

  const fitView = useCallback(() => setTransform(fitTransform(shapes, program.floors)), [shapes, program.floors]);

  /**
   * Load the building of an exported JSON (this app's "Export all options",
   * or any file in that format): contour, cores, support columns, floor
   * count and the apartment types. Shares are not part of an export — the
   * current ones are kept for types with the same id. Replaces the drawing
   * and drops the last Generate.
   */
  const importBuilding = useCallback(
    async (file: File) => {
      let doc: ImportDoc;
      try {
        doc = JSON.parse(await file.text());
      } catch {
        window.alert(`Import failed: ${file.name} is not valid JSON.`);
        return;
      }
      if (doc?.format !== "apartment-mix-layouts" || !Array.isArray(doc.building?.contours) || doc.building.contours.length === 0) {
        window.alert(`Import failed: ${file.name} is not an apartment-mix export with a building contour.`);
        return;
      }
      const pts = (points: Point2D[]) => points.map((p) => ({ x: Number(p.x), y: Number(p.y) }));
      const next: Shape[] = [
        ...doc.building.contours.map((c, i) => ({ id: nextId("contour"), kind: "contour" as const, name: c.name ?? `Contour ${i + 1}`, points: pts(c.points) })),
        ...(doc.building.cores ?? []).map((c, i) => ({
          id: nextId("core"),
          kind: "core" as const,
          name: c.name ?? `Core ${i + 1}`,
          points: pts(c.points),
          ...(CORE_TYPES.some((t) => t.id === c.type) ? { coreType: c.type as CoreTypeId } : {}),
        })),
      ];
      const floors = Math.min(40, Math.max(1, Math.round(Number(doc.building.floors) || program.floors)));

      workerRef.current?.terminate();
      workerRef.current = null;
      autoPlaceRef.current = false;
      setCatalog(null);
      setRanked(null);
      setSelection({ combo: 0, floors: [] });
      setDraft(null);
      setTool("select");
      setSelectedId(null);
      setSelectedSupportId(null);
      setShapes(next);
      setSupportPoints((doc.building.supportPoints ?? []).map((p) => ({ id: nextId("support"), x: Number(p.x), y: Number(p.y) })));
      setProgram((prev) => ({ ...prev, floors }));
      if (Array.isArray(doc.types) && doc.types.length > 0) {
        setTypes((prev) => {
          const imported = doc.types!.map((t, i) => ({
            id: t.id,
            name: t.name,
            color: t.color ?? TYPE_PALETTE[i % TYPE_PALETTE.length],
            share: prev.find((p) => p.id === t.id)?.share ?? 0,
            locked: false,
            targetArea: Number(t.targetArea),
            minArea: Number(t.minArea),
            maxArea: Number(t.maxArea),
          }));
          const sum = imported.reduce((s, t) => s + t.share, 0);
          return Math.abs(sum - 100) < 0.05 ? imported : balanceShares(imported);
        });
      }
      setTransform(fitTransform(next, floors));
    },
    [program.floors],
  );

  // ─── Keyboard ───────────────────────────────────────────────────────────────

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;

      if (event.key === "Escape") {
        if (draft) setDraft(null);
        else {
          setSelectedId(null);
          setSelectedSupportId(null);
        }
      } else if (event.key === "Enter") {
        handleCloseDraft();
      } else if (event.key === "Backspace" && draft && draft.points.length > 0) {
        event.preventDefault();
        const points = draft.points.slice(0, -1);
        setDraft(points.length ? { ...draft, points } : null);
      } else if ((event.key === "Delete" || event.key === "Backspace") && selectedSupportId) {
        event.preventDefault();
        deleteSupportPoint(selectedSupportId);
      } else if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
        event.preventDefault();
        deleteShape(selectedId);
      } else if (event.key.toLowerCase() === "o") {
        setOrthoMode((v) => !v);
      } else if (event.key.toLowerCase() === "s") {
        setSnapMode((v) => !v);
      } else if (event.key === "1") {
        selectTool("select");
      } else if (event.key === "2") {
        selectTool("contour");
      } else if (event.key === "3") {
        selectTool("core");
      } else if (event.key === "4") {
        selectTool("support");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteShape, deleteSupportPoint, draft, handleCloseDraft, selectTool, selectedId, selectedSupportId]);

  // ─── Apartment types ────────────────────────────────────────────────────────

  const updateType = useCallback((id: string, patch: Partial<ApartmentType>) => {
    setTypes((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }, []);

  const setShare = useCallback((id: string, share: number) => {
    setTypes((prev) => {
      // A locked row is yours to set outright — the lock only shields it from
      // other rows' changes. That is the one way the total can drift off 100,
      // and "Balance to 100%" is how you settle it again.
      const type = prev.find((t) => t.id === id);
      if (type?.locked) {
        const clamped = Math.min(100, Math.max(0, Number.isFinite(share) ? share : 0));
        return prev.map((t) => (t.id === id ? { ...t, share: Math.round(clamped * 10) / 10 } : t));
      }
      return rebalanceShares(prev, id, share);
    });
  }, []);

  const balanceMix = useCallback(() => setTypes((prev) => balanceShares(prev)), []);

  const toggleLock = useCallback((id: string) => {
    setTypes((prev) => prev.map((t) => (t.id === id ? { ...t, locked: !t.locked } : t)));
  }, []);

  const addType = useCallback(() => {
    setTypes((prev) => {
      const index = prev.length;
      const last = prev[prev.length - 1];
      return [
        ...prev,
        {
          id: nextId("type"),
          name: `${index + 1}r`,
          color: TYPE_PALETTE[index % TYPE_PALETTE.length],
          // Starts at 0% so the mix still sums to 100 — dial it up and the rest give way.
          share: 0,
          locked: false,
          targetArea: last ? Math.round(last.targetArea + 20) : 60,
          minArea: last ? Math.round(last.maxArea) : 50,
          maxArea: last ? Math.round(last.maxArea + 40) : 75,
        },
      ];
    });
  }, []);

  const removeType = useCallback((id: string) => {
    setTypes((prev) => removeTypeBalanced(prev, id));
  }, []);

  return (
    <main className="app-shell">
      <Sidebar
        contours={contours}
        cores={cores}
        selectedId={selectedId}
        tool={tool}
        drawMode={drawMode}
        orthoMode={orthoMode}
        snapMode={snapMode}
        types={types}
        program={program}
        mix={mix}
        footprintArea={footprintArea}
        coreFootprintArea={coreFootprintArea}
        onSelectTool={selectTool}
        onSetDrawMode={setDrawMode}
        onToggleOrtho={() => setOrthoMode((v) => !v)}
        onToggleSnap={() => setSnapMode((v) => !v)}
        onSelectShape={(id) => {
          selectTool("select");
          setSelectedId(id);
        }}
        onDeleteShape={deleteShape}
        onConvertShape={convertShape}
        onSetCoreType={setCoreType}
        supportPoints={supportPoints}
        overSpacedCount={overSpacedIds.size}
        onGenerateSupports={() => generateSupports("independent")}
        onGenerateSupportsMirrored={() => generateSupports("mirrored")}
        onClearSupports={() => {
          setSupportPoints([]);
          setSelectedSupportId(null);
        }}
        suspectCoreIds={suspectCoreIds}
        onClearAll={clearAll}
        onFitView={fitView}
        onUpdateType={updateType}
        onSetShare={setShare}
        onToggleLock={toggleLock}
        onBalanceMix={balanceMix}
        onAddType={addType}
        onRemoveType={removeType}
        onSetProgram={setProgram}
        countOverrides={countOverrides}
        onOverrideCount={overrideCount}
        onResetCountOverrides={resetCountOverrides}
        space={space}
        selection={clampSelection(space, selection)}
        onSetCombo={setCombo}
        onSetFloorChoice={setFloorChoice}
        onSetBuilding={setBuilding}
        buildingRank={buildingRank}
        browseAll={browseAll}
        onSetBrowseAll={setBrowseAll}
        browseIndex={browseIndex}
        browseTotal={browseTotal}
        onSetBrowseIndex={setBrowseIndex}
        catalogMs={catalog?.fillMs() ?? null}
        catalogProgress={catalogProgress}
        spaceRanked={ranked !== null}
        spaceStale={spaceStale}
        activeCoreCount={activeCores.length}
        diversifyFloors={diversifyFloors}
        onSetDiversifyFloors={setDiversifyFloors}
        sameFloors={sameFloors}
        onSetSameFloors={setSameFloors}
        layout={layout}
        solving={solving}
        progress={progress}
        onGenerate={generate}
        onExport={exportLayouts}
        onImport={importBuilding}
        exporting={exporting}
        canExport={!!ranked && !!catalog && !solving}
      />

      <section className="viewer-surface" aria-label="Layout viewer">
        <Canvas
          shapes={shapes}
          floors={program.floors}
          floorLayouts={layout?.floors ?? null}
          draft={draft}
          tool={tool}
          drawMode={drawMode}
          orthoMode={orthoMode}
          snapMode={snapMode}
          selectedId={selectedId}
          transform={transform}
          onTransform={setTransform}
          onDraftPoint={handleDraftPoint}
          onDraftCursor={(cursor) => setDraft((d) => (d ? { ...d, cursor } : d))}
          onCloseDraft={handleCloseDraft}
          onSelect={(id) => {
            setSelectedId(id);
            setSelectedSupportId(null);
          }}
          onUpdateShape={handleUpdateShape}
          corridorWidth={program.corridorWidth}
          supportPoints={supportPoints}
          selectedSupportId={selectedSupportId}
          overSpacedIds={overSpacedIds}
          supportCoverage={layout?.supports ?? null}
          onSelectSupport={selectSupport}
          onMoveSupport={moveSupportPoint}
          onAddSupport={addSupportPoint}
          onDeleteSupport={deleteSupportPoint}
        />

        {(solving || exporting) && progress && (
          <div className="placing-overlay" role="status" aria-live="polite">
            <div className="placing-card">
              <div className="placing-anim" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
              <div className="placing-stage">{progress.stage}…</div>
              <div className="placing-bar">
                <div className="placing-bar-fill" style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
              </div>
              <div className="placing-note">
                Trying every candidate grouping and order with both engines, then keeping the best five at each step
              </div>
            </div>
          </div>
        )}

        <div className="canvas-hud">
          <span className="hud-chip">grid {GRID_STEP} m</span>
          <span className="hud-chip">
            {program.floors} floor{program.floors === 1 ? "" : "s"}
          </span>
          <span className="hud-chip">{snapMode ? "snap on" : "snap off"}</span>
          <span className="hud-chip">{orthoMode ? "ortho on" : "ortho off"}</span>
          {tool === "support" ? (
            <span className="hud-chip accent">placing support points — click along a facade</span>
          ) : (
            tool !== "select" && (
              <span className="hud-chip accent">
                {drawMode === "rectangle"
                  ? `drawing ${tool} — click two corners`
                  : `drawing ${tool} — click points, Enter or first point to close`}
              </span>
            )
          )}
        </div>

        {space.combos.length > 0 && (
          <div className="combo-slider" role="group" aria-label="Variant options">
            {browseAll ? (
              <>
                <span className="combo-slider-label">All options</span>
                <button type="button" className="step-arrow" onClick={() => setBrowseIndex(browseIndex - 1)} aria-label="Previous option">
                  ‹
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, browseTotal - 1)}
                  step={1}
                  value={browseIndex}
                  onChange={(e) => setBrowseIndex(Number(e.target.value))}
                  aria-label="Option"
                />
                <button type="button" className="step-arrow" onClick={() => setBrowseIndex(browseIndex + 1)} aria-label="Next option">
                  ›
                </button>
                <span className="combo-slider-count">
                  {browseIndex + 1}/{browseTotal}
                </span>
              </>
            ) : (
              <>
                <span className="combo-slider-label">Floor groups</span>
                <button
                  type="button"
                  className="step-arrow"
                  onClick={() => setCombo((selection.combo - 1 + space.combos.length) % space.combos.length)}
                  aria-label="Previous floor group"
                >
                  ‹
                </button>
                <span className="combo-slider-count">
                  {Math.min(selection.combo, space.combos.length - 1) + 1}/{space.combos.length}
                </span>
                <button
                  type="button"
                  className="step-arrow"
                  onClick={() => setCombo((selection.combo + 1) % space.combos.length)}
                  aria-label="Next floor group"
                >
                  ›
                </button>
                {space.buildings && (
                  <>
                    <span className="combo-slider-label">Option</span>
                    <button
                      type="button"
                      className="step-arrow"
                      onClick={() => {
                        const n = space.buildings?.[selection.combo]?.length ?? 1;
                        setBuilding((Math.max(0, buildingRank) - 1 + n) % n);
                      }}
                      aria-label="Previous option"
                    >
                      ‹
                    </button>
                    <span className="combo-slider-count">
                      {buildingRank >= 0 ? buildingRank + 1 : "·"}/{space.buildings[selection.combo]?.length ?? 0}
                    </span>
                    <button
                      type="button"
                      className="step-arrow"
                      onClick={() => {
                        const n = space.buildings?.[selection.combo]?.length ?? 1;
                        setBuilding((Math.max(0, buildingRank) + 1) % n);
                      }}
                      aria-label="Next option"
                    >
                      ›
                    </button>
                  </>
                )}
                <span className="combo-slider-detail">
                  {clampSelection(space, selection).floors
                    .map((ch, f) => `F${f + 1} · C${ch.grouping + 1} O${ch.order + 1} ${ch.engine === "freeform" ? "A" : "F"}`)
                    .join("   ")}
                  {buildingRank < 0 && space.buildings ? "   (hand-picked)" : ""}
                </span>
              </>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
