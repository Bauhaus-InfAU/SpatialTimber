// The building inputs edited on the Apartment Mix's canvas, Generate in her worker and the subdivision browser (copied from
// studio/src/ui/useStudio.ts and changed here only: no project, no briefs; every change goes to `onChange`, which the
// page sends to the server). While `locked` (the version shown is fixed: a subdivision was chosen on it, AP18; or a
// choice is being made) every edit is ignored: the canvas, the rail, the support tools, Undo, the template and Clear all
// go through `setBuilding`, which returns at once. `useVersionSync` keeps the drawing on the version the page shows.
import { engineReason, mixDeclines } from "../building/outlineCheck";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { textsIn } from "@spatialtimber/ui/lang";
import { BRIEF2 } from "../texts/brief2";
import {
  balanceShares,
  CORE_TYPES,
  DEFAULT_PROGRAM,
  DEFAULT_TYPES,
  GRID_STEP,
  polygonArea,
  rebalanceShares,
  removeTypeBalanced,
  resizeCoreToType,
  restoreCatalog,
  TYPE_PALETTE,
  rectanglePoints,
} from "../building/her";
import type { ApartmentType, Catalog, CoreTypeId, Draft, DrawMode, GenerateMessage, GenerateProgress, GenerateRequest, Point2D, Program, Shape, ShapeKind, ToolId } from "../building/her";
import { INITIAL_TRANSFORM } from "../building/herCanvas";
import type { ViewerTransform } from "../building/herCanvas";
import { coreAreaInside, prepare, readiness } from "../building/model";
import { assembleShown } from "../building/mixRanges";
import type { BuildingInputs } from "../building/model";
import { ApiError, call } from "../api";
import { floorRows, inShareOrder, scoresByKey } from "../building/ranking";
import { reorderOptions } from "../studio/pipeline";
import type { Mix } from "../studio/pipeline";
import type { OptionScore, ScoresAnswer } from "../building/ranking";
import { isSameFloorsKey, optionsDocOf, rankedOptions } from "../building/subdivision";
import { POLL_MS, foldAnswer, foldLive, liveStart } from "../studio/scoringLive";
import type { LiveFold, LiveProgress } from "../studio/scoringLive";
import type { BuildingVersion } from "../studio/contract";
import type { Shown } from "../studio/stages";
import type { OptionRef } from "../building/subdivision";
import { fitBeside, fitBoxOf, fitTransform } from "./fit";
import { canvasHost } from "./canvasHost";
import { fitInto, fitMargins } from "../studio/canvasNav";
import { overSpacedFor, placeCoresAndSupports, refitCores, refitWords } from "../site/cores";
import { handSupportsThatFit, placeSupportsKeeping, projectToOutline, supportSpanOf, supportsOnOutline } from "../site/supportsSpaced";
import { canon } from "../studio/chain";
import { afterCoreDeleted, markShape, markSupport, paramsOf, placeChain, withParams } from "../site/chain";
import type { Layer, LayerParams } from "../site/chain";

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(++counter).toString(36)}`;

/** A starting building: her seed (40 x 13.75 m contour, two cores on the upper facade), 3 floors. */
export function seedBuilding(): BuildingInputs {
  return {
    shapes: [
      { id: nextId("contour"), kind: "contour", name: "Contour 1", points: rectanglePoints({ x: -20, y: -10 }, { x: 20, y: 3.75 }) },
      { id: nextId("core"), kind: "core", name: "Core 1", points: rectanglePoints({ x: -11.875, y: -2.5 }, { x: -6.875, y: 3.75 }) },
      { id: nextId("core"), kind: "core", name: "Core 2", points: rectanglePoints({ x: 5, y: -2.5 }, { x: 10, y: 3.75 }) },
    ],
    supportPoints: [],
    types: DEFAULT_TYPES.map((t) => ({ ...t })),
    program: { ...DEFAULT_PROGRAM, floors: 3 },
    diversifyFloors: false,   // not offered: sent to the engine as off (building/model.ts)
  };
}

/** The step `b` is shifted from `a` by, when it is a plain move (every point by the same step), else null. */
export function moveOf(a: readonly Point2D[], b: readonly Point2D[]): Point2D | null {
  if (a.length !== b.length || !a.length) return null;
  const dx = b[0].x - a[0].x, dy = b[0].y - a[0].y;
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return null;
  return a.every((p, i) => Math.abs(b[i].x - p.x - dx) < 1e-6 && Math.abs(b[i].y - p.y - dy) < 1e-6) ? { x: dx, y: dy } : null;
}

/** Several selected elements moved by `d` (H308, Shift-click then a drag): the shapes and supports named in `ids`. A
 *  support moved with its outline goes with it; one moved without it stays on a facade of the outline. */
export function moveGroup(b: BuildingInputs, ids: readonly string[], d: Point2D, contours: Shape[]): BuildingInputs {
  const set = new Set(ids);
  const shapes = b.shapes.map((s) => (set.has(s.id) ? markShape(s, { ...s, points: s.points.map((p) => ({ x: p.x + d.x, y: p.y + d.y })) }) : s));
  const outlineMoves = b.shapes.some((s) => s.kind === "contour" && set.has(s.id));
  const supportPoints = b.supportPoints.map((p) => {
    if (!set.has(p.id)) return p;
    const q = { x: p.x + d.x, y: p.y + d.y };
    if (outlineMoves) return markSupport({ ...p, ...q });
    const proj = projectToOutline(contours, q);
    return proj ? markSupport({ ...p, x: proj.point.x, y: proj.point.y }) : p;
  });
  return { ...b, shapes, supportPoints };
}

/** How the last generation ended: `seq` counts the ends, `n` the options found. */
export type GenEnd = { seq: number; ok: boolean; n: number; words: string };

/** What is selected besides her canvas's one shape or support (H308, IN82 part 2): the grid, or the building and its
 *  roof (from the list), or several elements (Shift-click; `also` holds the others, shapes and supports by id). */
export type Picked = { kind: "grid" } | { kind: "roof" } | null;
/** What "+ Add" adds (IN82 part 2): an outline while there is none, a core, one support, supports along the facades. */
export type AddWhat = "outline" | "core" | "support" | "supports";

/** The building's own words for the one undo (H308): an edit made, its building before and after. */
export type BuildingRecord = (before: BuildingInputs, after: BuildingInputs) => void;

/** Asked before a change of the building is made: null when it may go on at once, else the visitor's answer (a change that
 *  would drop the locks of the design in use, ui/LocksDialog.tsx). */
export type MayChange = (before: BuildingInputs, after: BuildingInputs) => Promise<boolean> | null;

export function useBuilding(opts: { locked: boolean; active: boolean; onChange: (b: BuildingInputs) => void; say: (msg: string, err?: boolean) => void; folder?: string | null; fitArea?: () => { width: number; left: number } | null; onRecord?: BuildingRecord; shares?: Mix | null; sameFloors?: boolean; keptHold?: boolean; mayChange?: MayChange }) {
  const { locked, active, say } = opts;
  // Floor's setting "Same plan on every floor" (the pipeline's settings): the engine plans one floor and repeats it. A
  // catalogue is all of one kind; a switch drops the one held and the next Generate makes the other (below)
  const sameFloors = !!opts.sameFloors;
  const sameFloorsRef = useRef(sameFloors);
  sameFloorsRef.current = sameFloors;
  // H341: Floor's shares (the pipeline's settings) order the options; a change re-sorts the kept ones, never generates
  const sharesRef = useRef<Mix | null>(opts.shares ?? null);
  sharesRef.current = opts.shares ?? null;
  // a fit asked for (the first one of a building, Fit the view) leaves room for a panel over the plan's left part, the
  // Building step's tool list (H294, finding E; ui/fit.ts `fitBeside`); a step change never fits (R25)
  const fitAreaRef = useRef(opts.fitArea);
  fitAreaRef.current = opts.fitArea;
  const fitted = (t: ViewerTransform): ViewerTransform => {
    const a = fitAreaRef.current?.() ?? null;
    return a ? fitBeside(t, a.width, a.left) : t;
  };
  // D3 round 3 (APP_RULES.md 15): the view of the shapes framed in the part of the shown canvas the overlays leave free
  // (studio/canvasNav.ts `fitInto`: Options and Select at the top, the floor picker left, the foot measured), else as
  // before; and whether the visitor zoomed or panned since the last fit (then nothing fits by itself)
  const touchedRef = useRef(false);
  const fitOf = (shapes: Shape[], floors: number): ViewerTransform => {
    const h = canvasHost();
    const box = fitBoxOf(shapes, floors);
    if (h && box) return fitInto(box, { w: h.w, h: h.h }, fitMargins(h.foot));
    return fitted(fitTransform(shapes, floors));
  };
  const folderRef = useRef(opts.folder ?? null);
  folderRef.current = opts.folder ?? null;
  const onChangeRef = useRef(opts.onChange);
  onChangeRef.current = opts.onChange;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const onRecordRef = useRef(opts.onRecord);
  onRecordRef.current = opts.onRecord;

  const mayChangeRef = useRef(opts.mayChange);
  mayChangeRef.current = opts.mayChange;
  /** the changes that wait for the visitor's answer, in order (a drag sends many), and the answer they wait for */
  const held = useRef<{ edits: { fn: (b: BuildingInputs) => BuildingInputs; then?: () => void }[]; answer: Promise<boolean> } | null>(null);

  const [building, setBuildingRaw] = useState<BuildingInputs>(seedBuilding);
  const buildingRef = useRef(building);
  buildingRef.current = building;

  const [draft, setDraft] = useState<Draft | null>(null);
  const [tool, setTool] = useState<ToolId>("select");
  const [drawMode, setDrawMode] = useState<DrawMode>("rectangle");
  const [orthoMode, setOrthoMode] = useState(true);
  const [snapMode, setSnapMode] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSupportId, setSelectedSupportId] = useState<string | null>(null);
  // H308: Shift-click selects several (the others than her canvas's one), and the grid or the roof can be selected
  const [also, setAlso] = useState<string[]>([]);
  const [picked, setPicked] = useState<Picked>(null);
  const [transform, setTransform] = useState<ViewerTransform>(INITIAL_TRANSFORM);
  // IN97 (H333): the floors a fit of the browsed options shows, set by the page's floor selector (one floor: 1, all: the
  // stack); null: the stack, as before
  const fitFloors = useRef<number | null>(null);

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [options, setOptions] = useState<OptionRef[]>([]);
  const [optionIndex, setOptionIndex] = useState(0);
  const optionIndexRef = useRef(0);
  optionIndexRef.current = optionIndex;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** H274: the server's scores of the options by key, and where the ranking stands */
  const [scores, setScores] = useState<Map<string, OptionScore>>(() => new Map());
  const [ranking, setRanking] = useState<"none" | "scoring" | "structure" | "best" | "ranked" | "failed">("none");
  const rankRun = useRef(0);
  // H371: Floor's scoring as it runs (server `scoring_live`): each option's numbers as they are made, in the order they came
  const [live, setLive] = useState<LiveFold | null>(null);
  const [solving, setSolving] = useState(false);
  // how the last generation ended (the step bar's run waits for `seq` to change; H272)
  const [genEnd, setGenEnd] = useState<GenEnd>({ seq: 0, ok: false, n: 0, words: "" });
  const [progress, setProgress] = useState<GenerateProgress | null>(null);
  const workerRef = useRef<Worker | null>(null);
  // H352 (H341's leftover b): the snapshot of her last catalog and the building it was generated on, kept with the
  // project once ranked (`floor_kept`), and read back when the project opens on the same building
  const snapRef = useRef<{ snapshot: unknown; building: BuildingInputs; sameFloors: boolean } | null>(null);
  const preparedRef = useRef<ReturnType<typeof prepare> | null>(null);

  /** Every change of the building: the last Generate no longer fits; the change goes to the server. Fixed: ignored.
   *  Recorded in the studio's one history (H308, studio/undo.ts; a drag's changes merge there into one step) unless
   *  `record` is false. A change that would drop locks waits for the visitor's answer (`mayChange`) and is made after a
   *  yes, with the changes that came meanwhile; `then` runs once the change is made (what a caller says or shows of it). */
  const setBuilding = useCallback((fn: (b: BuildingInputs) => BuildingInputs, then?: () => void, sure = false) => {
    if (lockedRef.current) return;
    if (held.current) {
      held.current.edits.push({ fn, then });
      return;
    }
    const prev = buildingRef.current;
    const made = fn(prev);
    if (made === prev) {
      then?.();
      return;
    }
    // 2026-12-10: no support may stand off the outline or inside a core; whatever changed the building, the
    // supports that would are placed again with it, in the same step of the one undo
    const next = supportsOnOutline(made, () => nextId("support"));
    const answer = sure ? null : mayChangeRef.current?.(prev, next) ?? null;
    if (answer) {
      const wait = { edits: [{ fn, then }], answer };
      held.current = wait;
      void answer.then((yes) => {
        if (held.current !== wait) return;
        held.current = null;
        if (yes) setBuilding((b) => wait.edits.reduce((x, e) => e.fn(x), b), () => wait.edits.forEach((e) => e.then?.()), true);
      });
      return;
    }
    onRecordRef.current?.(prev, next);
    buildingRef.current = next;
    setBuildingRaw(next);
    workerRef.current?.terminate();
    workerRef.current = null;
    setSolving(false);
    setProgress(null);
    setCatalog(null);
    setOptions([]);
    onChangeRef.current(next);
    then?.();
  }, []);
  /** Whether the last change was made: at once, or after the visitor's answer to the question it waits for. */
  const settled = useCallback(async (): Promise<boolean> => {
    const h = held.current;
    return h ? await h.answer : true;
  }, []);

  /** A building read from a project: shown as it is, the browser emptied, the view fitted. */
  const load = useCallback((b: BuildingInputs) => {
    workerRef.current?.terminate();
    workerRef.current = null;
    buildingRef.current = b;
    setBuildingRaw(b);
    setSolving(false);
    setProgress(null);
    setCatalog(null);
    setOptions([]);
    setDraft(null);
    setSelectedId(null);
    setSelectedSupportId(null);
    setAlso([]);
    setPicked(null);
    setTool("select");
    touchedRef.current = false;
    setTransform(fitOf(b.shapes, 1));        // drawing shows one floor (all floors only while browsing)
  }, []);

  /** The one undo (H308): the building as it was before or after an edit, shown at once and saved through `save` (the
   *  page names the version, H300), also while the version shown is fixed (undoing a change of the building after a
   *  later step ran). The view stays; the selection goes. */
  const restore = useCallback((b: BuildingInputs, save: (b: BuildingInputs) => void) => {
    workerRef.current?.terminate();
    workerRef.current = null;
    buildingRef.current = b;
    setBuildingRaw(b);
    setSolving(false);
    setProgress(null);
    setCatalog(null);
    setOptions([]);
    setDraft(null);
    setSelectedId(null);
    setSelectedSupportId(null);
    setAlso([]);
    setPicked(null);
    setTool("select");
    save(b);
  }, []);

  const prepared = useMemo(() => prepare(building, { sameFloors }), [building, sameFloors]);
  preparedRef.current = prepared;
  // "Same plan on every floor" switched: the options held are of the other kind and are never shown or ranked beside
  // the new ones. They go (with a Generate or a ranking of them still running), and the kept ones of the project come
  // back only when they are of the kind now asked for (the read of `floor_kept` below)
  const sameWas = useRef(sameFloors);
  useEffect(() => {
    if (sameWas.current === sameFloors) return;
    sameWas.current = sameFloors;
    if (workerRef.current) setGenEnd((g) => ({ seq: g.seq + 1, ok: false, n: 0, words: textsIn(BRIEF2).genStopped }));
    workerRef.current?.terminate();
    workerRef.current = null;
    rankRun.current++;
    snapRef.current = null;
    setSolving(false);
    setProgress(null);
    setCatalog(null);
    setOptions([]);
    setOptionIndex(0);
    setScores(new Map());
    setLive(null);
    setRanking("none");
  }, [sameFloors]);
  const blockers = useMemo(() => readiness(building, prepared), [building, prepared]);
  const contours = prepared.contours;
  // IN93 (H328): red where two supports stand further apart than the Supports layer's largest span
  const span = paramsOf(building).supports.span;
  const overSpacedIds = useMemo(() => overSpacedFor(contours, building.supportPoints, span), [contours, building.supportPoints, span]);

  // ── shape editing (her App.tsx) ──────────────────────────────────────────
  const finishShape = useCallback(
    (kind: ShapeKind, points: Point2D[]) => {
      if (points.length < 3 || polygonArea(points) < GRID_STEP * GRID_STEP * 0.5) {
        setDraft(null);
        return;
      }
      let resolved = kind;
      if (kind === "contour") {
        const area = polygonArea(points);
        const inside = coreAreaInside(contours, [{ id: "", kind: "core", name: "", points }]);
        if (contours.length > 0 && inside >= area * 0.999) resolved = "core";
      }
      const id = nextId(resolved);
      setBuilding((b) => {
        const same = b.shapes.filter((s) => s.kind === resolved).length;
        const name = resolved === "contour" ? `Contour ${same + 1}` : `Core ${same + 1}`;
        return { ...b, shapes: [...b.shapes, { id, kind: resolved, name, points }] };
      });
      setDraft(null);
      // H308: after placing, Select comes back with the new shape selected
      setTool("select");
      if (!lockedRef.current) {
        setSelectedId(id);
        setSelectedSupportId(null);
        setAlso([]);
        setPicked(null);
      }
    },
    [contours, setBuilding],
  );

  const onDraftPoint = useCallback(
    (p: Point2D) => {
      if (lockedRef.current || tool === "select" || tool === "support") return;
      if (!draft) {
        setDraft({ kind: tool, points: [p], cursor: p });
        return;
      }
      if (drawMode === "rectangle") {
        finishShape(tool, rectanglePoints(draft.points[0], p));
        return;
      }
      setDraft({ ...draft, points: [...draft.points, p], cursor: p });
    },
    [draft, drawMode, finishShape, tool],
  );

  const onCloseDraft = useCallback(() => {
    if (draft) finishShape(draft.kind, draft.points);
  }, [draft, finishShape]);

  /** IN134 (H367): the supports placed again by spacing at the building's span, all of them; the same building when that
   *  changes nothing (the placement is deterministic, so a second "generate" is no step of the undo). */
  const replacedSupports = (b: BuildingInputs): BuildingInputs => {
    const pts = placeSupportsKeeping(b, [], supportSpanOf(b), () => nextId("support"));
    const same = pts.length === b.supportPoints.length && pts.every((p, i) => p.id === b.supportPoints[i].id && p.x === b.supportPoints[i].x && p.y === b.supportPoints[i].y && !(b.supportPoints[i] as { by?: string }).by);
    return same ? b : { ...b, supportPoints: pts };
  };
  const reanchor = (b: BuildingInputs, before: Shape | null, after: Shape | null, shapes: Shape[]): BuildingInputs => {
    const placing = (k?: string) => k === "core" || k === "contour";
    if ((!before && !after) || (!placing(before?.kind) && !placing(after?.kind)) || b.supportPoints.length === 0) return { ...b, shapes };
    // IN134 (H367): the supports placed again by spacing around the changed core or outline (H365 found them left on the
    // old edge after an outline edit), the hand ones that still lie on the outline and outside every core kept (IN93),
    // the others dropped; one change of the building with the edit, so one undo step
    const nb = { ...b, shapes };
    return { ...nb, supportPoints: placeSupportsKeeping(nb, handSupportsThatFit(nb), supportSpanOf(nb), () => nextId("support")) };
  };

  const alsoRef = useRef(also);
  alsoRef.current = also;
  const onUpdateShape = useCallback(
    (shapeId: string, points: Point2D[]) => {
      let words = "";
      setBuilding((b) => {
        const before = b.shapes.find((s) => s.id === shapeId) ?? null;
        // IN93 (H328): an edit on the plan is a hand adjustment (a core, an outline's corners)
        const after = before ? markShape(before, { ...before, points }) : null;
        // H308: a drag of one of several selected elements moves them all by the same step (a move, not a resize)
        const d = before ? moveOf(before.points, points) : null;
        const others = alsoRef.current.filter((x) => x !== shapeId);
        if (d && others.length) return moveGroup(b, [shapeId, ...others], d, contours);
        const out = reanchor(b, before, after, b.shapes.map((s) => (s.id === shapeId && after ? after : s)));
        if (before?.kind !== "contour") return out;
        // H366 (IN93): after the outline changed by hand, a core that no longer fits is placed again (its type and size
        // kept; the supports follow it as they follow a moved core), in the same step of the one undo
        const r = refitCores(out, b.shapes, () => nextId("support"));
        words = refitWords(r);
        if (!r.moved.length || !r.building.supportPoints.length) return r.building;
        // H376 (IN134 with H366): a core placed again moves the supports' anchors, so the supports are placed again by
        // spacing around it (the hand ones that still fit kept, IN93), as `reanchor` does for the outline itself
        const nb = r.building;
        return { ...nb, supportPoints: placeSupportsKeeping(nb, handSupportsThatFit(nb), supportSpanOf(nb), () => nextId("support")) };
      }, () => words && say(words));
    },
    [setBuilding, contours, say],
  );

  const setCoreType = useCallback(
    (shapeId: string, type: CoreTypeId) =>
      setBuilding((b) => {
        const target = b.shapes.find((s) => s.id === shapeId && s.kind === "core");
        const t = CORE_TYPES.find((x) => x.id === type);
        if (!target || !t) return b;
        const after: Shape = { ...target, coreType: type, points: resizeCoreToType(target, b.shapes.filter((s) => s.kind === "contour"), t) };
        // the layer's parameters as they were (a project from before them reads its type from its first core)
        return { ...reanchor(b, target, after, b.shapes.map((s) => (s.id === shapeId ? after : s))), params: paramsOf(b) };
      }),
    [setBuilding],
  );

  /** IN133 (H366): one core changed from its menu on the plan (studio/coreMenu.ts): its outline and, with a type, its
   *  type; adjusted by hand (IN102), the supports follow it as they follow a moved core; one step of the one undo. */
  const editCore = useCallback(
    (shapeId: string, edit: { points: Point2D[]; coreType?: CoreTypeId }) => {
      if (lockedRef.current) return;
      setBuilding((b) => {
        const target = b.shapes.find((s) => s.id === shapeId && s.kind === "core");
        if (!target) return b;
        const after = markShape(target, { ...target, points: edit.points, ...(edit.coreType ? { coreType: edit.coreType } : {}) });
        // the layer's parameters stay as they were: in a project from before them the layer's type is read from the
        // first core, and would otherwise follow this one core's new type
        return { ...reanchor(b, target, after, b.shapes.map((s) => (s.id === shapeId ? after : s))), params: paramsOf(b) };
      });
    },
    [setBuilding],
  );

  /** H318 (IN86): every core placed again, evenly spaced along the long facade facing north (src/site/cores.ts); one
   *  step of the one undo; the supports follow the cores. */
  // IN91 (H320): "Place all" moves the cores and generates the supports again in the mode they were made, as one change
  // of the building (one step of the one undo), so no support is left over 6.25 m apart
  const placeCoresAgain = useCallback(() => {
    setBuilding((b) => {
      const r = placeCoresAndSupports(b, { nextId: () => nextId("support") });
      return r.placed || r.dropped ? r.building : b;
    });
  }, [setBuilding]);

  /** IN93 (H328): a layer's parameters changed: stored, that layer placed again and the ones after it (keeping their
   *  hand adjustments that still fit), as one change of the building (one step of the one undo). */
  const setLayerParams = useCallback(
    (patch: Partial<Omit<LayerParams, "supports">> & { supports?: Partial<LayerParams["supports"]> }) => {
      let words = "";
      setBuilding((b) => {
        const r = withParams(b, patch, (p) => nextId(p));
        words = r.words;
        return r.building;
      }, () => words && say(words));
    },
    [setBuilding, say],
  );
  /** "Place from the parameters": the layer placed again (its hand adjustments go) and the ones after it. */
  const placeLayer = useCallback(
    (layer: Layer) => {
      let words = "";
      setBuilding((b) => {
        const r = placeChain(b, layer, { nextId: (p) => nextId(p) });
        words = r.words;
        return r.building;
      }, () => words && say(words));
    },
    [setBuilding, say],
  );

  const convertShape = useCallback(
    (shapeId: string) =>
      setBuilding((b) => {
        const target = b.shapes.find((s) => s.id === shapeId);
        if (!target) return b;
        const kind: ShapeKind = target.kind === "contour" ? "core" : "contour";
        const same = b.shapes.filter((s) => s.kind === kind && s.id !== shapeId).length;
        const name = `${kind === "core" ? "Core" : "Contour"} ${same + 1}`;
        return { ...b, shapes: b.shapes.map((s) => (s.id === shapeId ? { ...s, kind, name } : s)) };
      }),
    [setBuilding],
  );

  const deleteShape = useCallback(
    (id: string) => {
      setBuilding((b) => {
        const shapes = b.shapes.filter((s) => s.id !== id);
        const noContour = !shapes.some((s) => s.kind === "contour");
        const out = { ...b, shapes, supportPoints: noContour ? [] : b.supportPoints };
        // IN93: a core deleted on the plan, the number of cores follows
        return b.shapes.some((s) => s.id === id && s.kind === "core") ? afterCoreDeleted(out) : out;
      });
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [setBuilding],
  );

  /** IN102: a core drawn by hand on the plan (the Cores layer, a rectangle on free floor): adjusted by hand, the
   *  supports follow it as they follow a moved core, the number of cores follows; one step of the one undo. */
  const addCore = useCallback(
    (points: Point2D[]) => {
      if (lockedRef.current) return;
      const id = nextId("core");
      setBuilding((b) => {
        const n = b.shapes.filter((s) => s.kind === "core").length;
        const after = markShape(null, { id, kind: "core", name: `Core ${n + 1}`, points, coreType: paramsOf(b).coreType } as Shape);
        const out = reanchor(b, null, after, [...b.shapes, after]);
        return { ...out, params: { ...paramsOf(b), cores: n + 1 } };
      });
    },
    [setBuilding],
  );

  const clearDrawing = useCallback(() => {
    setBuilding((b) => ({ ...b, shapes: [], supportPoints: [] }));
    setDraft(null);
    setSelectedId(null);
    setSelectedSupportId(null);
  }, [setBuilding]);

  /** The starting building again (her seed); undoable. */
  const startFromTemplate = useCallback(() => {
    const seed = seedBuilding();
    setBuilding(() => seed, () => setTransform(fitOf(seed.shapes, 1)));
    setDraft(null);
    setSelectedId(null);
    setSelectedSupportId(null);
  }, [setBuilding]);

  // ── support points ───────────────────────────────────────────────────────
  const generateSupports = useCallback(
    () => {
      // IN134 (H367): placed by spacing at the building's span, one placement
      setBuilding((b) => replacedSupports(b));
      setSelectedSupportId(null);
    },
    [prepared, setBuilding],
  );
  const onAddSupport = useCallback(
    (world: Point2D) => {
      const proj = projectToOutline(contours, world);
      if (!proj || proj.distance > 3) return;
      const point = markSupport({ id: nextId("support"), x: proj.point.x, y: proj.point.y });
      setBuilding((b) => ({ ...b, supportPoints: [...b.supportPoints, point] }));
      setSelectedSupportId(point.id);
      setSelectedId(null);
      setAlso([]);
      setPicked(null);
      setTool("select");   // H308: after placing, Select comes back
    },
    [contours, setBuilding],
  );
  const onMoveSupport = useCallback(
    (id: string, world: Point2D) => {
      const proj = projectToOutline(contours, world);
      if (!proj) return;
      setBuilding((b) => ({ ...b, supportPoints: b.supportPoints.map((p) => (p.id === id ? markSupport({ ...p, x: proj.point.x, y: proj.point.y }) : p)) }));
    },
    [contours, setBuilding],
  );
  const onDeleteSupport = useCallback(
    (id: string) => {
      setBuilding((b) => ({ ...b, supportPoints: b.supportPoints.filter((p) => p.id !== id) }));
      setSelectedSupportId((cur) => (cur === id ? null : cur));
    },
    [setBuilding],
  );
  const clearSupports = useCallback(() => {
    setBuilding((b) => ({ ...b, supportPoints: [] }));
    setSelectedSupportId(null);
  }, [setBuilding]);

  const selectTool = useCallback(
    (next: ToolId) => {
      if (lockedRef.current && next !== "select") return;
      if (next === "contour" && contours.length > 0) return;
      setTool(next);
      setDraft(null);
      if (next !== "select") {
        setSelectedId(null);
        setSelectedSupportId(null);
        setAlso([]);
        setPicked(null);
      }
    },
    [contours.length],
  );

  // ── selecting (H308, IN82 part 2): Select is always on; a click selects any element, Shift-click several ──
  /** Every element selected: her canvas's shape or support first, then the others of a Shift-click. */
  const selection = useMemo(() => {
    const ids = [selectedId, selectedSupportId, ...also].filter((x): x is string => !!x);
    return [...new Set(ids)];
  }, [selectedId, selectedSupportId, also]);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  /** A click on the canvas: a shape or a support (`id`), or none (an empty place; `grid` when it lay on the roof, where
   *  the grid lies). With `add` (Shift) the element joins the selection. */
  const pickOnCanvas = useCallback((what: { shape?: string | null; support?: string | null; grid?: boolean }, add: boolean) => {
    if (lockedRef.current) return;
    const id = what.shape ?? what.support ?? null;
    if (!id) {
      if (add) return;   // Shift on an empty place keeps the selection
      setSelectedId(null);
      setSelectedSupportId(null);
      setAlso([]);
      setPicked(what.grid ? { kind: "grid" } : null);
      return;
    }
    const before = selectionRef.current;
    // a press on one of several selected elements keeps them (a drag moves them all); Shift adds the element
    if (add || (before.length > 1 && before.includes(id))) setAlso(before.filter((x) => x !== id));
    else setAlso([]);
    setPicked(null);
    // her canvas shows one shape and one support as selected; the others are in `also`
    if (what.shape) {
      setSelectedId(id);
      setSelectedSupportId(null);
    } else {
      setSelectedSupportId(id);
      setSelectedId(null);
    }
  }, []);
  /** A click in the list (it only reports; a click selects): the roof, the outline, the grid, all cores, all supports. */
  const selectItem = useCallback((item: "building" | "outline" | "grid" | "cores" | "supports") => {
    if (lockedRef.current) return;
    setTool("select");
    setDraft(null);
    const b = buildingRef.current;
    const ids = (k: string) => b.shapes.filter((s) => s.kind === k).map((s) => s.id);
    setSelectedId(null);
    setSelectedSupportId(null);
    setAlso([]);
    setPicked(null);
    if (item === "building") setPicked({ kind: "roof" });
    else if (item === "grid") setPicked({ kind: "grid" });
    else if (item === "outline" || item === "cores") {
      const xs = ids(item === "outline" ? "contour" : "core");
      if (xs.length) {
        setSelectedId(xs[0]);
        setAlso(xs.slice(1));
      }
    } else {
      const xs = b.supportPoints.map((p) => p.id);
      if (xs.length) {
        setSelectedSupportId(xs[0]);
        setAlso(xs.slice(1));
      }
    }
  }, []);
  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setSelectedSupportId(null);
    setAlso([]);
    setPicked(null);
  }, []);
  /** Delete every selected element (one step of the one undo); the grid and the roof are not deleted. */
  const deleteSelected = useCallback(() => {
    const ids = new Set(selectionRef.current);
    if (!ids.size) return;
    setBuilding((b) => {
      const shapes = b.shapes.filter((s) => !ids.has(s.id));
      const noContour = !shapes.some((s) => s.kind === "contour");
      const supportPoints = noContour ? [] : b.supportPoints.filter((p) => !ids.has(p.id));
      if (shapes.length === b.shapes.length && supportPoints.length === b.supportPoints.length) return b;
      const out = { ...b, shapes, supportPoints };
      // IN93: a core deleted on the plan, the number of cores follows
      return b.shapes.some((s) => ids.has(s.id) && s.kind === "core") ? afterCoreDeleted(out) : out;
    });
    clearSelection();
  }, [setBuilding, clearSelection]);
  /** "+ Add" (IN82 part 2): an outline (while there is none) or a core is drawn, a support is clicked onto a facade, and
   *  Select comes back after it; supports along the facades are placed at once. */
  const add = useCallback(
    (what: AddWhat) => {
      if (lockedRef.current) return;
      if (what === "outline") selectTool("contour");
      else if (what === "core") {
        setDrawMode("rectangle");   // a core is a rectangle; Rect and Lines show only while drawing an outline
        selectTool("core");
      } else if (what === "support") selectTool("support");
      else {
        setTool("select");
        setDraft(null);
        // IN134 (H367): placed by spacing at the building's span (one placement for both entries)
        setBuilding((b) => replacedSupports(b));
        clearSelection();
      }
    },
    [selectTool, setBuilding, prepared, clearSelection],
  );
  useEffect(() => {
    if (locked) {
      setTool("select");
      setDraft(null);
    }
  }, [locked]);

  // ── mix and programme ────────────────────────────────────────────────────
  const setShare = useCallback(
    (id: string, share: number) =>
      setBuilding((b) => {
        const t = b.types.find((x) => x.id === id);
        if (t?.locked) {
          const v = Math.min(100, Math.max(0, Number.isFinite(share) ? share : 0));
          return { ...b, types: b.types.map((x) => (x.id === id ? { ...x, share: Math.round(v * 10) / 10 } : x)) };
        }
        return { ...b, types: rebalanceShares(b.types, id, share) };
      }),
    [setBuilding],
  );
  const updateType = useCallback((id: string, patch: Partial<ApartmentType>) => setBuilding((b) => ({ ...b, types: b.types.map((t) => (t.id === id ? { ...t, ...patch } : t)) })), [setBuilding]);
  const balanceMix = useCallback(() => setBuilding((b) => ({ ...b, types: balanceShares(b.types) })), [setBuilding]);
  /** The types as a whole (the Mix tab's dragged share border, H306): unchanged when every type is the same object. */
  const setTypes = useCallback((types: ApartmentType[]) => setBuilding((b) => (types.length === b.types.length && types.every((t, i) => t === b.types[i]) ? b : { ...b, types })), [setBuilding]);
  const addType = useCallback(
    () =>
      setBuilding((b) => {
        const i = b.types.length;
        const last = b.types[i - 1];
        const t: ApartmentType = {
          id: nextId("type"),
          name: `${i + 1}r`,
          color: TYPE_PALETTE[i % TYPE_PALETTE.length],
          share: 0,
          locked: false,
          targetArea: last ? Math.round(last.targetArea + 20) : 60,
          minArea: last ? Math.round(last.maxArea) : 50,
          maxArea: last ? Math.round(last.maxArea + 40) : 75,
        };
        return { ...b, types: [...b.types, t] };
      }),
    [setBuilding],
  );
  const removeType = useCallback((id: string) => setBuilding((b) => ({ ...b, types: removeTypeBalanced(b.types, id) })), [setBuilding]);
  const setProgram = useCallback((patch: Partial<Program>) => setBuilding((b) => ({ ...b, program: { ...b.program, ...patch } })), [setBuilding]);
  const setDiversify = useCallback((v: boolean) => setBuilding((b) => ({ ...b, diversifyFloors: v })), [setBuilding]);

  // ── Floor's options kept with the project (H352, H341's leftover b; server `floor_kept`): written once the ranking
  // is complete, read when the project opens; they come back only on the very building they were generated on, so a
  // Run after a reload takes the first by the shares without a new Generate (27 to 80 s)
  type Kept = { building: BuildingInputs; snapshot: unknown; options: OptionRef[]; scores: [string, OptionScore][] };
  // the project's kept options, read once per folder and held: the page may empty the browser more than once while a
  // project opens (each `load`), and every time it is empty on the kept building they come back from here
  const keptDoc = useRef<{ folder: string; doc: Kept | null; pending: boolean } | null>(null);
  const [keptTick, setKeptTick] = useState(0);
  const keepOptions = (folder: string, b: BuildingInputs, opts: OptionRef[], sc: Map<string, OptionScore>) => {
    const snap = snapRef.current;
    if (!snap || canon(snap.building) !== canon(b) || snap.sameFloors !== sameFloorsRef.current) return;
    keptDoc.current = { folder, doc: { building: b, snapshot: snap.snapshot, options: opts, scores: [...sc.entries()] }, pending: false };
    void call("floor_kept_write", { folder, building: b, snapshot: snap.snapshot, options: opts, scores: [...sc.entries()], ranking: "ranked" }).catch(() => undefined);
  };
  // `keptHold`: the project's settings are not read yet, so the kind asked for is not known: nothing comes back until it is
  const bKey = !options.length && !catalog && !solving && opts.folder && !opts.keptHold ? `${opts.folder}|${sameFloors ? "same" : "free"}|${canon(building)}` : "";
  useEffect(() => {
    if (!bKey) return;
    const folder = opts.folder!;
    const c = keptDoc.current;
    if (!c || c.folder !== folder) {
      keptDoc.current = { folder, doc: null, pending: true };
      call<{ kept: Kept | null }>("floor_kept_read", { folder })
        .then((a) => {
          if (keptDoc.current?.folder !== folder) return;
          keptDoc.current = { folder, doc: a?.kept ?? null, pending: false };
          setKeptTick((t) => t + 1);
        })
        .catch(() => {
          if (keptDoc.current?.folder === folder) keptDoc.current = { folder, doc: null, pending: false };
        });
      return;
    }
    const k = c.doc;
    if (c.pending || !k || folderRef.current !== folder || optionsRef.current.length || workerRef.current) return;
    if (canon(k.building) !== canon(buildingRef.current) || !preparedRef.current) return;
    // the kept floor plans say their kind by their keys (`R`: one plan on every floor): only the kind now asked for
    // comes back, the other stays in its file until a Generate replaces it
    const keptSame = isSameFloorsKey(k.options[0]?.key);
    if (keptSame !== sameFloorsRef.current) return;
    const cat = restoreCatalog(preparedRef.current.inputs, k.snapshot as Parameters<typeof restoreCatalog>[1]);
    snapRef.current = { snapshot: k.snapshot, building: k.building, sameFloors: keptSame };
    setCatalog(cat);
    setOptions(k.options);
    setOptionIndex(0);
    setScores(new Map(k.scores));
    setRanking("ranked");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bKey, keptTick]);

  // ── Ranking (H274): the server scores the options of a Generate; they are shown in its order, her place as a label.
  // The structure scores come later (about 1 s each): asked again every 2 s; the order is taken again when all are in,
  // and once before when the server says the best is certain (`best_certain`: state "best", a run need not wait for the rest),
  // keeping the option on screen. Without a project folder (no server) the options stay in her order.
  const rankOptions = useCallback(
    async (cat: Catalog, sent: OptionRef[], b: BuildingInputs) => {
      const folder = folderRef.current;
      const run = ++rankRun.current;
      setScores(new Map());
      setLive(null);
      if (!folder || !sent.length) {
        setRanking("none");
        return;
      }
      setRanking("scoring");
      const doc = optionsDocOf(b, cat, sent);
      // H371: the scoring runs on the server's thread under a ticket of this page (`scoring_live`: the server serialises
      // its calls, so a progress read beside one long call would wait for it); its events are read every POLL_MS and
      // folded per option, then the answer is fetched. null: an older server (no such route), the one call as before.
      const keys = sent.map((o) => o.key);
      setLive(liveStart(keys));
      const ticket = `floor-${Date.now().toString(36)}-${run}`;
      const scoreLive = async (): Promise<ScoresAnswer | null> => {
        try {
          await call("subdivision_scores_live", { folder, doc, ticket });
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }
        let since = 0;
        for (;;) {
          const pr = await call<LiveProgress>("subdivision_scores_progress", { ticket, since });
          if (run !== rankRun.current) return null;
          if (!pr.known) throw new Error("the server no longer holds this scoring (did it restart?)");
          since = pr.next;
          if (pr.events.length || pr.counts) setLive((l) => (l && l.keys === keys ? foldLive(l, pr) : l));
          if (pr.done) {
            if (pr.error) throw new Error(pr.error);
            return await call<ScoresAnswer>("subdivision_scores_result", { ticket });
          }
          await new Promise((r) => setTimeout(r, POLL_MS));
        }
      };
      let prevScores: Map<string, OptionScore> = new Map();
      const answered = (a: ScoresAnswer) => {
        const next = scoresByKey(sent, a);
        const order = a.order.map((i) => sent[i]?.key).filter((k): k is string => !!k);
        setLive((l) => (l && l.keys === keys ? foldAnswer(l, prevScores, next, order) : l));
        prevScores = next;
        return next;
      };
      const reorder = (a: ScoresAnswer, first: boolean) =>
        setOptions(() => {
          const next = inShareOrder(sent, a, sharesRef.current);
          if (first) setOptionIndex(0);
          else {
            const cur = optionsRef.current[optionIndexRef.current]?.key;
            const i = next.findIndex((o) => o.key === cur);
            setOptionIndex(i >= 0 ? i : 0);
          }
          return next;
        });
      try {
        const got = await scoreLive();
        if (run !== rankRun.current) return;
        let ans = got ?? (await call<ScoresAnswer>("subdivision_scores", { folder, doc }));
        if (run !== rankRun.current) return;
        setScores(answered(ans));
        reorder(ans, true);
        let best = false;
        const settle = (a: ScoresAnswer) => {
          // the best can no longer change (the server's bound): the run may take it; the rest's scores keep coming
          if (!best && a.best_certain && a.structure_pending > 0) {
            best = true;
            reorder(a, false);
            setRanking("best");
          }
        };
        settle(ans);
        while (ans.structure_pending > 0) {
          if (!best) setRanking("structure");
          await new Promise((r) => setTimeout(r, 2000));
          if (run !== rankRun.current) return;
          try {
            ans = await call<ScoresAnswer>("subdivision_scores", { folder, key: ans.key });
          } catch (e) {
            if (!(e instanceof ApiError && e.status === 409)) throw e;
            ans = await call<ScoresAnswer>("subdivision_scores", { folder, doc });
          }
          if (run !== rankRun.current) return;
          setScores(answered(ans));
          if (ans.structure_pending === 0) reorder(ans, false);
          else settle(ans);
        }
        setRanking("ranked");
        keepOptions(folder, b, inShareOrder(sent, ans, sharesRef.current), scoresByKey(sent, ans));
      } catch (e) {
        if (run !== rankRun.current) return;
        setRanking("failed");
        say(textsIn(BRIEF2).rankingFailed(e instanceof Error ? e.message : String(e)), true);
      }
    },
    [say],
  );
  // H341: a change of Floor's shares re-sorts the kept options by their kept scores (program fit min-max over them),
  // the option on screen kept; nothing is generated
  const sharesKey = opts.shares ? JSON.stringify(opts.shares) : "";
  useEffect(() => {
    const sh = sharesRef.current;
    if (!sh || !optionsRef.current.length || !scores.size) return;
    const cur = optionsRef.current[optionIndexRef.current]?.key ?? null;
    const re = reorderOptions(optionsRef.current, floorRows(optionsRef.current, scores), sh, cur);
    if (re.options.some((o, i) => o.key !== optionsRef.current[i]?.key)) {
      setOptions(re.options);
      setOptionIndex(re.index);
    }
    // only when the shares change (a new answer of the ranking orders itself)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharesKey]);
  // ── Generate (her worker): allowed on a fixed building too, to choose another subdivision ──
  const generate = useCallback(() => {
    if (blockers.length) {
      say(blockers[0], true);
      return;
    }
    // 2026-12-15: the apartment mix engine at its pin takes the floor as its bounding box; on any other outline it
    // places nothing sensible, so it is not asked (Floor is skipped with the reason, building/outlineCheck.ts)
    const declined = mixDeclines(prepared.contours, prepared.activeCores);
    if (declined) {
      say(textsIn(BRIEF2).floorSkipped(declined));
      setGenEnd((g) => ({ seq: g.seq + 1, ok: false, n: 0, words: textsIn(BRIEF2).skipped(declined) }));
      return;
    }
    const { inputs, combos, activeCores } = prepared;
    const same = sameFloors;     // the kind of this Generate's combinations (`prepared` is made with it)
    workerRef.current?.terminate();
    setSolving(true);
    setProgress({ stage: "Starting", fraction: 0 });
    const worker = new Worker(new URL("../../../../../engines/apartment-mix/apartment-mix-app/src/generate.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    const finish = () => {
      worker.terminate();
      if (workerRef.current === worker) workerRef.current = null;
      setSolving(false);
      setProgress(null);
    };
    worker.onmessage = (e: MessageEvent<GenerateMessage>) => {
      const msg = e.data;
      if (msg.type === "progress") {
        setProgress(msg.progress);
        return;
      }
      if (msg.type === "done") {
        snapRef.current = { snapshot: msg.snapshot, building: buildingRef.current, sameFloors: same };
        const cat = restoreCatalog(inputs, msg.snapshot);
        const opts = rankedOptions(cat, same);
        setCatalog(cat);
        setOptions(opts);
        setOptionIndex(0);
        say(textsIn(BRIEF2).subdivisionsGenerated(opts.length));
        // 2026-12-15: no floor plan: the engine's own reason when it gives one (e.g. "An L-shaped floor needs a core in
        // each leg, each wholly inside its leg."), never an empty plan
        const why = opts.length ? null : engineReason(msg.snapshot.warnings);
        if (why) say(textsIn(BRIEF2).floorSays(why), true);
        setGenEnd((g) => ({ seq: g.seq + 1, ok: opts.length > 0, n: opts.length, words: opts.length ? textsIn(BRIEF2).optionsCount(opts.length) : why ?? textsIn(BRIEF2).noSubdivision }));
        void rankOptions(cat, opts, buildingRef.current);
      } else if (msg.type === "error") {
        say(textsIn(BRIEF2).generateFailed(msg.message), true);
        setGenEnd((g) => ({ seq: g.seq + 1, ok: false, n: 0, words: textsIn(BRIEF2).generatorFailed(msg.message) }));
      }
      finish();
    };
    worker.onerror = (e) => {
      say(textsIn(BRIEF2).generateFailed(e.message || textsIn(BRIEF2).workerCrashed), true);
      setGenEnd((g) => ({ seq: g.seq + 1, ok: false, n: 0, words: textsIn(BRIEF2).generatorFailed(e.message || textsIn(BRIEF2).workerCrashed) }));
      finish();
    };
    const req: GenerateRequest = { job: "generate", inputs, combos, coreCount: activeCores.length };
    worker.postMessage(req);
  }, [blockers, prepared, sameFloors, say, rankOptions]);

  const cancelGenerate = useCallback(() => {
    if (workerRef.current) setGenEnd((g) => ({ seq: g.seq + 1, ok: false, n: 0, words: textsIn(BRIEF2).genCancelled }));
    workerRef.current?.terminate();
    workerRef.current = null;
    setSolving(false);
    setProgress(null);
  }, []);
  useEffect(() => () => workerRef.current?.terminate(), []);

  const browsing = catalog && options.length ? options[Math.min(optionIndex, options.length - 1)] : null;
  const browseLayout = useMemo(() => (catalog && browsing ? assembleShown(catalog, browsing.selection) : null), [catalog, browsing]);

  // ── keyboard (her shortcuts), only while the building stage is shown ──
  useEffect(() => {
    if (!active) return;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.key === "ArrowRight" && options.length) setOptionIndex((i) => (i + 1) % options.length);
      else if (e.key === "ArrowLeft" && options.length) setOptionIndex((i) => (i - 1 + options.length) % options.length);
      if (lockedRef.current) return;
      if (e.key === "Escape") {
        if (draft) setDraft(null);
        else if (tool !== "select") setTool("select");   // H308: Esc ends an add; Select comes back
        else clearSelection();
      } else if (e.key === "Enter") onCloseDraft();
      else if (e.key === "Backspace" && draft && draft.points.length > 0) {
        e.preventDefault();
        const points = draft.points.slice(0, -1);
        setDraft(points.length ? { ...draft, points } : null);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectionRef.current.length) {
        e.preventDefault();
        deleteSelected();
      } else if (e.ctrlKey || e.metaKey || e.altKey) return;
      else if (e.key.toLowerCase() === "o") setOrthoMode((v) => !v);
      else if (e.key.toLowerCase() === "s") setSnapMode((v) => !v);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, deleteSelected, clearSelection, draft, onCloseDraft, options.length, tool]);

  const fitView = useCallback(
    () => {
      touchedRef.current = false;
      setTransform(fitOf(building.shapes, fitFloors.current ?? (catalog && options.length ? building.program.floors : 1)));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [building.shapes, building.program.floors, catalog, options.length],
  );
  /** The visitor zoomed or panned: the view stays where it is until Fit (or a new building, floor or run) fits it. */
  const touch = useCallback(() => {
    touchedRef.current = true;
  }, []);

  // The view shows every floor once a generation brings options to browse. When the options go because the building
  // was changed (an edit in Building or Floor, H300), the camera stays where it is: the edit goes on under the pointer
  // (before, the plan jumped to a fit of one floor in the middle of the drag that changed it).
  const browsingOn = !!(catalog && options.length);
  useEffect(() => {
    if (!browsingOn) return;
    const cur = buildingRef.current;
    if (!touchedRef.current) setTransform(fitOf(cur.shapes, fitFloors.current ?? cur.program.floors));
  }, [browsingOn]);
  useEffect(() => {
    fitView();
    // once at start: fit the seed building
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    locked,
    building,
    settled,
    setBuilding,   // H286: a pick in 3D writes the site and the proposed outline (src/site/apply.ts)
    load,
    prepared,
    blockers,
    draft,
    setDraft,
    tool,
    selectTool,
    drawMode,
    setDrawMode,
    orthoMode,
    setOrthoMode,
    snapMode,
    setSnapMode,
    selectedId,
    setSelectedId,
    selectedSupportId,
    setSelectedSupportId,
    transform,
    setTransform,
    fitView,
    fitFloors,
    touch,
    touched: touchedRef,
    onDraftPoint,
    onCloseDraft,
    onUpdateShape,
    setCoreType,
    editCore,
    convertShape,
    deleteShape,
    addCore,
    clearDrawing,
    restore,
    startFromTemplate,
    also,
    picked,
    selection,
    pickOnCanvas,
    selectItem,
    clearSelection,
    deleteSelected,
    add,
    placeCoresAgain,
    setLayerParams,
    placeLayer,
    overSpacedIds,
    generateSupports,
    onAddSupport,
    onMoveSupport,
    onDeleteSupport,
    clearSupports,
    setShare,
    updateType,
    balanceMix,
    setTypes,
    addType,
    removeType,
    setProgram,
    setDiversify,
    generate,
    cancelGenerate,
    solving,
    genEnd,
    progress,
    catalog,
    options,
    optionIndex,
    setOptionIndex,
    browsing,
    browseLayout,
    scores,
    ranking,
    live,
  };
}

export type Building = ReturnType<typeof useBuilding>;

/** Loads the building of the version the page shows whenever that version changes (another project, a subdivision of
 *  another version, going back to change the building), except when it is the version this page has just made from the
 *  drawing (the first change of a fixed building): the drawing, its Undo and its subdivisions stay as they are then.
 *  Leaving a change for the same version fixed (Back without choosing) restores that version's building when the
 *  drawing differs from it; when it is the same (no change, or the last change saved before a choice) nothing reloads,
 *  so the generated subdivisions stay for "Choose another subdivision". */
export function useVersionSync(
  b: Building,
  projectKey: string,
  shown: Shown | null,
  buildings: BuildingVersion[],
  created: { current: { id: string; from: string } | null },
) {
  const loaded = useRef<{ key: string; version: string; edit: Shown["edit"] } | null>(null);
  const version = shown?.version ?? null;
  const edit = shown?.edit ?? null;
  useEffect(() => {
    if (!projectKey || !version) return;
    const cur = loaded.current;
    const same = !!cur && cur.key === projectKey;
    const made = created.current;
    const now = { key: projectKey, version, edit };
    if (same && cur.version === version) {
      loaded.current = now;
      // leaving a change (Back, Open) on the same version: the drawing must be that version's building again (a first
      // change not saved yet goes on into the next version; the drawing here shows the fixed one)
      const v = buildings.find((x) => x.id === version);
      if (edit === null && cur.edit !== null && v?.building && JSON.stringify(v.building) !== JSON.stringify(b.building)) b.load(v.building);
      return;
    }
    if (same && cur.edit === "new" && made && made.id === version && made.from === cur.version) {
      loaded.current = now;   // the drawing is this version already
      return;
    }
    const v = buildings.find((x) => x.id === version);
    if (v?.building) b.load(v.building);
    loaded.current = now;
    // only when the version shown changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey, version, edit]);
}
