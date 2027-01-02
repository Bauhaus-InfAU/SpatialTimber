// Centre of the design stage: the Apartment Mix's canvas (unchanged) drawing the chosen subdivision, and on top what the studio
// adds (AP12, AP13; DESIGN.md sections 4 and 6): the accepted designs (faded when they no longer fit), the open
// sheet's proposals instead (dashed, Accept beside them), a pulsing dot where a job works, a mark where proposals wait,
// the selection, and the comment pins. With one apartment selected, the list of all its designs (AP20; studio/apartment.ts)
// docks at the lower left on demand (AP64): the designs button beside the design sheet icon (on the apartment's chip and
// a selected room's tag) opens it and closes it, as do its close button and Esc, keeping the selection; it stays open
// while the architect selects other apartments and starts closed after deselecting or entering one. A click previews a design
// in place of the accepted one (Accept or Replace keeps it), a design
// that no longer fits opens its sheet. Two tools: Select (an apartment, a second click its room; Shift adds) and Comment
// (click anywhere, type, Enter; or press and drag to sketch, AP24: further strokes add to the same comment, its box takes
// the optional text and Done, Ctrl+Z takes the last stroke back; studio/sketch.ts). Each comment's sketch is drawn on its
// floor; its pin opens it, with edit, archive and delete. Pan with the right or middle button and zoom with the wheel are hers. Further tools
// come as layers (studio/layers.ts, ui/canvasLayers.ts): a layer that is enabled adds its tool to the bar, receives the
// pointer and key events while its tool is active, draws into the overlay and may hide apartments.
// The architect's plan editor (EDITOR.md, AP26; ui/editor/EditorLayer.tsx) lives in Select, with no tool of its own (the Edit
// and Walls tools are gone, P6): in Select it gets the pointer, key and double-click events before the selection. Outside
// the apartments the walls between them are hovered and dragged (the walls card saves them as a new subdivision); a
// double-click on an apartment (or Enter with it selected) enters it: the others dim, its designs list folds, the edit
// card checks every step and saves a variant, which then shows at the top of its list, previewed, to accept as any
// other. A click on an apartment still selects it for the chat (AP13; Shift adds); a click elsewhere while inside leaves
// (the draft stays, a "draft" tag shows on the apartment). The Numbers count the draft (App).
// How a plan is drawn (H059, studio/canvasDraw.ts): the zoom decides the detail (zoomed out the apartments' outlines with
// their ids, closer the rooms with names and areas, closest the furniture); zoomed out the apartment outlines heavy and
// dark; from the rooms' level on the walls of each floor as timber panels (AP47, AP48; WALLS.md 5, W1; studio/walls.ts):
// one solid black shape per floor, every panel centred on its grid line, the facade's insulation and cladding outside,
// the doors and open sides cut through, no line inside it (AP51), from the furniture level
// (W2) the structure instead: the load-bearing panels hatched as CLT with the dark outline along their faces only, a thin black dashed line at every joint, the 0.625 m grid as ticks on the room side (R133), the insulation
// dotted, the cladding grey, light walls white; the labels inside the clear rooms (a design that no longer fits draws its own walls thin, faded, over the building's); an open kitchen's side to
// its living room dashed; every door with the entrance marked, its leaf on the wall's face. The outside frame the
// extension stands on (AP52, AP55, AP57 (b), AP58, AP59; H146, H147; studio/frame.ts, ui/FrameSvg.tsx), on every floor
// over the walls: its columns are exactly the support points of step 1 (no set of its own), each drawn 0.38 m out in
// front of the facade it stands on at the same place along it (a corner point as the corner column, out both ways), a
// column used where its point carries a wall of that floor (the carrying rule, canvasDraw `supportStates`), the braced
// bays at the gables and in front of the cores; abstract zoomed out, the tubes at true size at the rooms' level, a plan
// detail at the furniture level. Her canvas is handed no support points (the frame draws them); the building stage
// shows them as abstract points. Dimensions, all in one look and one number format (AP51, AP53, AP54, AP56; H139,
// H143; studio/dims.ts, ui/CanvasMarks.tsx): on every floor the building's overall length along the bottom and depth
// along the right; a single selected apartment its chains to the axes along the bottom and the right, a selected room
// its clear width and depth, each outside it where that side is on the facade (pushed below the context box where that
// box sits below the object, the building's overall moved out beyond it), else inside it, never across another unit,
// core or room; a number in the way of a label (a core's, an apartment's tag, a room's name) moves along its line, the
// line stays. Her canvas's own sizes (the building's and the cores' with a unit, larger and bold) are switched off here
// (styles/studio.css `.sn-own-dims`).
// The walls a job proposes (step 3, STEP3.md section 4.2) show as a read-only view (`wallsView`, ui/WallsProposalLayer.tsx):
// App hands the canvas the job's subdivision with the option's floors as `sub`, and the option's designs (or faded ones)
// take the place of what the apartments show; the layer's tools are off while it is open.
// Design performance on the canvas (PERFORMANCE.md 5 and 8.3, AP40 and AP46; ui/PerfLayer.tsx): the row the panel has
// expanded or pinned draws its analysis for the panel's scope, one row at a time, in one dark grey; what it is about (its
// focus, or a hovered or held bar's units) keeps its colour and everything else fades (opacity 0.38, saturation 0.15:
// her canvas through a CSS filter, the plans, outlines, doors and labels through a second, masked copy of them); zoomed
// out the value stands beside the id tag; the legend chip names the row and its cross closes it. It follows the scope,
// the selection, a previewed design and each checked step of the plan editor. An apartment without a design shown has a
// light hatch at every zoom, with or without a row shown (AP46).
// Daylight while the Design performance line Daylight is on (WINDOWS.md 5, D1, AP62; ui/DaylightLayer.tsx): a layer's `rooms` are drawn into each plan
// over its rooms' colours and under its furniture, walls, doors and labels (the gradient replacing the room colour).
// The windows on the facade (WINDOWS.md 1, W1; ui/WindowsLayer.tsx): each floor's windows go into its walls (cut through
// the panel and the layers, the glass drawn in the gap; studio/walls.ts `openingsOf`), the plan editor's apartment too; a
// layer that takes a press it first left to the others (`claimPress`: a press on a facade wall moving along it) makes
// the others forget it and the click select nothing.
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";
import { aptType } from "@spatialtimber/ui";
import { useLang, useTexts } from "@spatialtimber/ui/lang";
import { StarHint } from "./StarHint";
import { useCanvasWords } from "./useCanvasWords";
import { CANVAS, roomWord, shapesSaid } from "../texts/canvas";
import { bandOf, clipOf, floorsShown, shiftView, unshiftView } from "../studio/floorView";
import type { FloorShown } from "../studio/floorView";
import { useHerFloors } from "./herFloors";
import { FloorTags } from "./FloorTags";
import { call } from "../api";
import { boundingBox, floorStackOffset, polygonCentroid } from "../building/her";
import type { Point2D } from "../building/her";
import { Canvas } from "../building/herCanvas";
import type { ViewerTransform } from "../building/herCanvas";
import type { BuildingInputs } from "../building/model";
import { exportDocOf, floorLayoutsOf } from "../building/subdivision";
import { isPlaced, ringsPath, roomColour, roomFill } from "../design/model";
import { supportsMidFacade } from "../studio/supportsMid";
import type { Placed, XY } from "../design/model";
import { LABEL, aptLook, areaText, cellPx, detailOf, drawnDoors, drawnEntrance, floorWalls, furnitureOf, furniturePath, furniturePaths, planWalls, ringSegs, roomLabels, segsPath } from "../studio/canvasDraw";
import type { Detail, DoorMark, RoomLabel } from "../studio/canvasDraw";
import { APT_LABEL, aptLabelAt, areaWords } from "../studio/aptLabel";
import type { AptLabel } from "../studio/aptLabel";
import { anchorAt, anchorPlace, anchorPoint, hitAt } from "../studio/anchor";
import { addStroke, commentTitle, isDrag, sketchApartments, sketchBody, strokesPath, toFloorFrame, undoStroke } from "../studio/sketch";
import "../styles/context.css";
import { clickRow, designRows, listOpenNext, previewShown, selectedApartment, settlePreview } from "../studio/apartment";
import type { Preview } from "../studio/apartment";
import { waitingProposals } from "../studio/normalize";
import type { CanvasModel, Shown } from "../studio/anchor";
import { itemKey } from "../studio/context";
import type { StoreOpenRef, StoreResult } from "../studio/sendDraft";
import type { AptDesigns, Comment, SelectionItem, SheetPlan, SubdivisionDoc } from "../studio/contract";
import { barTools, cancelOthers, enabledLayers, hiddenApartments, layerOfTool, onLayersChanged, selectClick, selectDoubleClick, selectKey, selectLayers, selectPointer, toolForKey } from "../studio/layers";
import type { CanvasLayer, LayerTool } from "../studio/layers";
import { fitBox } from "../studio/editor/gestures";
import { onReveal, revealFor, ringsBox } from "../studio/reveal";
import { DEFAULT_SETTINGS, layoutsColoured, typeColour } from "../studio/settings";
import { useSettings } from "./useSettings";
import { aptSheet, roomPick, roomSheet } from "../studio/nameTag";
import { RoomNameTag } from "./NameTag";
import { aptOrigin } from "../studio/layoutSource";
import { BOX_GAP, BOX_H, boxAbove, screenBox } from "../studio/boxPlace";
import { aptChains, placeNumbers, roomChains } from "../studio/dims";
import type { Box4, DimLine } from "../studio/dims";
import { CORE_LABEL_PX, aptLabelBox, coreLabelBox, furnitureBoxes, roomLabelBox } from "../studio/coreLabel";
import { frameOf, frameUse } from "../studio/frame";
import type { ColumnUse } from "../studio/frame";
import { DimsSvg } from "./CanvasMarks";
import { CanvasFoot, PlanColumns, PlanDefs } from "@spatialtimber/ui";
import { FOOT_PX, footDrawn, setCanvasHost } from "./canvasHost";
import { ZOOM_STEP, pxPerM, zoomAt } from "../studio/canvasNav";
import { navPress } from "./useCanvasNav";
import { FullScreenButton } from "./FullScreen";
import { PlanGrid, outerOffOf, overallDimLines, placedOverall, planDimOff } from "./PlanMarks";
import { RoofGuide, roofLabelBoxes } from "../site/RoofGuide";
import { GroundCredit, GroundMap } from "../site/GroundMap";
import { stackBand } from "../site/ground";
import type { KeepOut } from "../site/ground";
import { FrameDefs, FrameSvg } from "./FrameSvg";
import { SupportSquaresSvg } from "./SupportSquares";
import type { LiveFrame } from "../studio/live";
import type { AptWait } from "../studio/runStage";
import { supportSquares } from "../studio/supportSquares";
import { sourceBadge } from "../studio/archive";
import { useSaid } from "../texts/server";
import { CANVAS_LAYERS } from "./canvasLayers";
import { enterRetyping, settleEditor, useEditorApartment, useEditorHidden } from "./editor/EditorLayer";
import { DoorMarkSvg, RoomLabelSvg, WallsContext, WallsSvg } from "./editor/PlanSvg";
import type { WallsCtx } from "./editor/PlanSvg";
import { floorShapes, panelOf } from "../studio/walls";
import type { FloorInput, FloorUnit, WallsLook } from "../studio/walls";
import { publishStoreys } from "../site/storeysData";
import type { EditorView, SaveAnswer, WallsSaveAnswer } from "./editor/EditorLayer";
import { floorFor, floorSave } from "./editor/FloorLevel";
import { wallsUnsaved } from "../studio/editor/outside";
import { Icon } from "./Header";
import { BOX_PX, aptClasses, boxOf, boxPick, boxSelection, emptyWord, lockTitle, markOf, marksOf, roomLockTitle, roomsSelected, selectedApartments, selectionWords } from "../studio/aptMarks";
import { SketchMark } from "./SketchLayer";
import { WallsProposalHtml, WallsProposalSvg } from "./WallsProposalLayer";
import { legendLines, usePerfCanvas, usePerfLit } from "./PerfLayer";
import { LookLegend } from "./MeasureMarks";
import { saysTitleAgain } from "../studio/measureLook";
import { rampWords } from "./DaylightLayer";
import { legendWords } from "../studio/daylight";
import { HatchMark } from "./HatchMark";
import { litByApartment } from "../studio/perfOverlay";
import { closeOverlay, usePerfOverlay } from "./usePerfOverlay";
import { complyLegend } from "../studio/complyMarks";
import { hideCompliance, useComplyOverlay } from "./useComplyOverlay";
import { failsOf } from "../studio/failMarks";
import "../styles/perfoverlay.css";
import "../styles/apartments.css";
import type { WallsViewProps } from "./WallsProposalLayer";
import { viewBoxOf } from "./fit";
import { PlanFlags } from "./PlanFlags";
import { useWindowsForWalls } from "./WindowsLayer";
import { lightSegments, materialLegend, materialShown, onRunDesigns, onStructure, structureNow, utilLegend, utilShown } from "../parts/structureLayer";
import { revealOnce } from "../studio/still";
import { studioUndo } from "../studio/undo";
import type { CommentsCtl } from "./useCanvasData";

type Tool = "select" | "comment" | LayerTool;

/** No layer while a job's walls proposal is shown: the view is read only (the plan editor is off too). */
const NO_LAYERS: readonly CanvasLayer[] = [];
/** Her canvas draws no support points on the design canvas: the frame draws them as its columns (H146, H147, AP59). */
const NO_SUPPORTS: BuildingInputs["supportPoints"] = [];

export type SheetOnCanvas = { job: string; plans: SheetPlan[]; shown: Record<string, string>; state: string } | null;

const xyRings = (rings: Point2D[][], dy = 0): XY[][] => rings.map((r) => r.map((q) => [q.x, q.y + dy] as XY));

function Pin({ c, at, attached, archived, open, onClick }: { c: Comment; at: { x: number; y: number }; attached: boolean; archived: boolean; open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`sn-pin sn-hit-ignore${attached ? " on" : ""}${archived ? " archived" : ""}${open ? " open" : ""}${c.sketch ? " has-sketch" : ""}`}
      style={{ left: at.x, top: at.y }}
      onClick={onClick}
      title={`${c.id}: ${commentTitle(c)}`}
    >
      <span>{c.id.replace(/^C/, "")}</span>
    </button>
  );
}

// A drawn plan's parts (its room walls, the open kitchen's side, its doors, its furniture) at its floor's place, kept per
// drawing (H294): while a run plays, every frame hands the canvas the same drawings again with one more, and the parts
// of the others are not worked out again.
// a drawing's own number for the keys of what is kept per drawing (H294)
const ids = new WeakMap<object, number>();
let nextId = 0;
const idOf = (o: object): number => {
  let n = ids.get(o);
  if (n === undefined) ids.set(o, (n = ++nextId));
  return n;
};
type Parts = { walls: string; open: string; doors: DoorMark[]; furniture: string; furnitureClosed: string; furnitureOpen: string };
const partsKept = new WeakMap<object, Map<string, Parts>>();
function partsOf(drawing: Placed, dy: number, doors: Parameters<typeof drawnDoors>[1]): Parts {
  let byPlace = partsKept.get(drawing);
  if (!byPlace) partsKept.set(drawing, (byPlace = new Map()));
  const key = `${dy}|${JSON.stringify(doors)}`;
  const kept = byPlace.get(key);
  if (kept) return kept;
  const w = planWalls(drawing);
  const fp = furniturePaths(furnitureOf(drawing), dy);
  const made = { walls: segsPath(w.walls, dy), open: segsPath(w.open, dy), doors: drawnDoors(drawing, doors), furniture: furniturePath(furnitureOf(drawing), dy), furnitureClosed: fp.closed, furnitureOpen: fp.open };
  if (byPlace.size > 8) byPlace.clear();
  byPlace.set(key, made);
  return made;
}

function DesignCanvasDrawn({
  hidden = false,
  building,
  transform: camera,
  setTransform: setCamera,
  floor = null,
  fitView,
  sub,
  designs,
  sheet,
  selection,
  onSelect,
  comments,
  inContext,
  onAttach,
  onAccept,
  onShowCandidate,
  onOpenDesign,
  working,
  toolbarExtra,
  sid = null,
  layers: layersGiven = CANVAS_LAYERS,
  onPreview,
  folder = null,
  onDesignsChanged,
  openComment,
  onOpenSubdivision,
  wallsView = null,
  designsRead = true,
  say,
  liveRun = null,
  runWait = null,
  modelLoading = false,
  outlines = null,
  outerPreview,
  onTakeOut,
  onToggleLock,
  onToggleRoomLock,
  onTouch,
}: {
  /** kept mounted under her canvas in Building and Floor (R25, H294; studio/still.ts `planLayers`): not shown, deaf to
   *  keys and to the chat's reveals, its performance overlay not asked */
  hidden?: boolean;
  building: BuildingInputs;
  transform: ViewerTransform;
  setTransform: (t: ViewerTransform) => void;
  /** the floor selector (IN97, H333; studio/floorView.ts): the camera then means "the floor shown at the first floor's
   *  place", the stack is looked at `offset * pose.f` lower down, the floors outside the pose's band are hidden; null:
   *  every floor, as before */
  floor?: FloorShown | null;
  fitView: () => void;
  sub: SubdivisionDoc;
  designs: Record<string, AptDesigns>;
  sheet: SheetOnCanvas;
  selection: SelectionItem[];
  onSelect: (s: SelectionItem[]) => void;
  comments: CommentsCtl;
  /** comment ids that go with the next message (the composer's chips) */
  inContext: ReadonlySet<string>;
  onAttach: (id: string) => void;
  onAccept: (proposal: string) => void;
  onShowCandidate?: (apartment: string, proposal: string) => void;
  /** open the sheet of a design's job at that design (from the apartment's list of designs, AP20) */
  onOpenDesign?: (job: string, proposal: string) => void;
  /** jobs waiting or working on each apartment (from the jobs panel, live) */
  working: Record<string, string[]>;
  toolbarExtra?: ReactNode;
  /** the open subdivision's id, handed to the layers */
  sid?: string | null;
  /** the layers of the canvas (default: `CANVAS_LAYERS`, the Sketch layer, disabled, and the plan editor in Select) */
  layers?: readonly CanvasLayer[];
  /** told whenever the design previewed from an apartment's list changes (for the Numbers panel) */
  onPreview?: (p: Preview) => void;
  /** a design previewed from outside (Options, IN83, H316): shown as a preview of the list is; null ends it; absent,
   *  the canvas's own list alone previews */
  outerPreview?: Preview;
  /** the open project's folder, handed to the layers (the plan editor calls the server) */
  folder?: string | null;
  /** read the designs again (the plan editor, after the architect saved a variant, previews it) */
  onDesignsChanged?: () => Promise<void> | void;
  /** the chat stores the comment that is still open through this when the architect sends a message (studio/sendDraft.ts) */
  openComment?: StoreOpenRef;
  /** open another subdivision (the plan editor, after the architect saved their apartment walls as a new subdivision) */
  onOpenSubdivision?: (id: string, say?: string) => Promise<void>;
  /** a job's walls proposal shown over the plan (step 3; `sub` is then the job's subdivision with the option's floors) */
  wallsView?: WallsViewProps | null;
  /** the designs of the open subdivision have been read (the plan editor builds the floors' rooms from them) */
  designsRead?: boolean;
  /** a word for the architect in the page's toast (a variant saved) */
  say?: (msg: string, err?: boolean) => void;
  /** a run played while it runs (H280, studio/live.ts): the interiors it has placed so far drawn in their apartments, the
   *  apartments it places later shown without one; the designs themselves (and every tool reading them) unchanged */
  liveRun?: Pick<LiveFrame, "designs" | "hidden"> & Partial<Pick<LiveFrame, "mark" | "source">> | null;
  /** H352 (studio/runStage.ts `aptWait`): while Apartments checks the archive, the apartments in its scope hatched and
   *  waiting (`dz-waiting`), the judged ones glowing (`sn-judging`), each judged one's count of complying interiors
   *  (`sn-aptcount`; 0 a gap) */
  runWait?: AptWait | null;
  /** H352: the structural model loads (a stand-in: the slab's grid fades in cell by cell, `sn-rs-grid`) */
  modelLoading?: boolean;
  /** the outlines of the subdivision moved in the Floor step (H296, studio/outlines.ts): only the floor editor (the walls
   *  between apartments) in Select, no other tool, no apartment entered; its line, and Done (also Esc) that saves the
   *  steps made as a new subdivision and leaves */
  outlines?: { line: string; onDone: () => void } | null;
  /** H342: Delete (or the bin) takes the interiors of these apartments out; L (or the lock) locks or unlocks them */
  onTakeOut?: (apartments: string[]) => void;
  onToggleLock?: (apartments: string[]) => void;
  /** H350: L (or the lock on a room's tag) locks or unlocks the selected rooms */
  onToggleRoomLock?: (rooms: SelectionItem[]) => void;
  /** D3 round 3: the visitor zoomed (the zoom row's + and −): the view is no longer fitted by itself */
  onTouch?: () => void;
}) {
  // the plan fades in once per page, not at every step (R25, H284)
  const [reveal] = useState(() => revealOnce("plan", "st-reveal d3"));
  const layers = wallsView ? NO_LAYERS : layersGiven;
  const wrap = useRef<HTMLDivElement>(null);
  useCanvasWords(wrap);      // the engine's own words and numbers in German
  // the settings of the studio (H087): the zoom levels, the doors' drawn widths, the type colours, the names
  const S = useSettings();
  const tc = useTexts(CANVAS);
  const saidOf = useSaid();  // a placed plan's source line by its code
  const lang = useLang();
  const [size, setSize] = useState({ w: 1000, h: 700 });
  const [tool, setTool] = useState<Tool>("select");
  // the new comment: its place, its text and its sketch (strokes in the floor's own frame, `dy` that floor's offset)
  const [draft, setDraft] = useState<{ world: Point2D; text: string; strokes: XY[][]; floor: number | null; dy: number } | null>(null);
  const [liveStroke, setLiveStroke] = useState<Point2D[] | null>(null);
  const [sketchNote, setSketchNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const press = useRef<{ id: number; start: { x: number; y: number }; pts: Point2D[]; drawing: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [openPin, setOpenPin] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  // a design of the selected apartment's list shown in place of its accepted one (AP20)
  const [preview, setPreview] = useState<Preview>(null);
  // a layer whose hidden apartments changed asks the canvas to draw again
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  useEffect(() => onLayersChanged(redraw), []);
  // the plan editor (in Select): the apartment entered, the apartments it draws itself (the canvas draws again when they
  // change), the cursor it asks for, the apartments left with a draft, and whether a layer used the last press
  const inside = useEditorApartment();
  useEditorHidden(folder, sid);
  const [cursor, setCursor] = useState("");
  // the type list of a selected room's name tag (H084), closed again whenever the selection changes
  const [tagOpen, setTagOpen] = useState(false);
  const selKey = selection.map(itemKey).join("|");
  useEffect(() => setTagOpen(false), [selKey]);
  const [drafts, setDrafts] = useState<ReadonlySet<string>>(new Set());
  const pressUsed = useRef(false);
  // H342: the locks and the interiors taken out, from the designs answer; a box drawn on the plan selects what it touches
  const marks = useMemo(() => marksOf(designs), [designs]);
  const boxPress = useRef<{ a: Point2D; x: number; y: number; shift: boolean; on: boolean } | null>(null);
  const [boxing, setBoxing] = useState<{ a: Point2D; b: Point2D } | null>(null);
  useEffect(() => setPreview((pv) => settlePreview(pv, selection, designs)), [selection, designs]);
  // H316: Options previews an interior of the selected apartment here, as its list would
  const outerKey = outerPreview === undefined ? "-" : outerPreview ? `${outerPreview.apartment}|${outerPreview.proposal}` : "";
  useEffect(() => {
    if (outerPreview === undefined) return;
    setPreview(settlePreview(outerPreview, selection, designs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outerKey]);
  // the designs list on demand (AP64): opened by the designs button, kept open while the selection moves from one
  // apartment to another, closed by deselecting (or selecting several) and by entering an apartment
  const [listOpen, setListOpen] = useState(false);
  useEffect(() => setListOpen((o) => listOpenNext(o, selection, inside)), [selection, inside]);
  useEffect(() => onPreview?.(preview), [onPreview, preview]);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 1000, h: el.clientHeight || 700 }));
    ro.observe(el);
    setSize({ w: el.clientWidth || 1000, h: el.clientHeight || 700 });
    return () => ro.disconnect();
  }, []);

  // D3 round 3: the shown canvas is the host of the foot Fit measures (ui/canvasHost.ts)
  useLayoutEffect(() => {
    const el = wrap.current;
    if (hidden || !el) return;
    setCanvasHost(el);
    return () => setCanvasHost(null, el);
  }, [hidden]);
  useLayoutEffect(() => {
    if (!hidden) footDrawn(wrap.current);
  });
  const layouts = useMemo(() => layoutsColoured(floorLayoutsOf(sub, building.types), S), [sub, building.types, S]);
  const offset = useMemo(() => floorStackOffset(building.shapes.flatMap((x) => x.points)), [building.shapes]);
  // IN97 (H333): the view of the stack with the floor selector, the camera's own frame for the map and the roof
  const shiftM = floor ? offset * floor.pose.f : 0;
  const transform = useMemo(() => shiftView(camera, shiftM), [camera, shiftM]);
  const setTransform = useCallback((t: ViewerTransform) => setCamera(unshiftView(t, shiftM)), [setCamera, shiftM]);
  const ysAll = useMemo(() => building.shapes.flatMap((x) => x.points.map((q) => q.y)), [building.shapes]);
  const nStack = building.program.floors;
  const band = floor && ysAll.length ? bandOf(floor.pose, nStack, Math.min(...ysAll), Math.max(...ysAll), offset) : null;
  const clip = band ? clipOf(band, transform, size.w, size.h) : null;
  const clipStyle = clip ? ({ clipPath: `inset(${clip.top.toFixed(1)}px 0 ${clip.bottom.toFixed(1)}px 0)` } as CSSProperties) : undefined;
  // the layers' band keeps the gap above the floor shown: the selection's chips sit there (bandOf, gapAbove)
  const bandL = floor && band ? bandOf(floor.pose, nStack, Math.min(...ysAll), Math.max(...ysAll), offset, true) : null;
  const clipL = bandL ? clipOf(bandL, transform, size.w, size.h) : null;
  const layerClipStyle = clipL ? ({ clipPath: `inset(${clipL.top.toFixed(1)}px 0 ${clipL.bottom.toFixed(1)}px 0)` } as CSSProperties) : undefined;
  const onlyFloors = floor && floor.pick !== "all" ? floor.pick : null;
  const shownSet = floor && band ? new Set(floorsShown(floor.pose, nStack)) : null;
  useHerFloors(wrap, floor && band ? { clip: floor.rolling ? clipStyle!.clipPath as string : null, hide: (i) => !floor.rolling && !shownSet!.has(i) } : null);
  // H326 round 2: the map keeps its labels off the roof and the outlines, and leaves the floors stacked below the first
  // (IN97: with one floor shown nothing lies below it)
  const keepOut = useMemo((): KeepOut => {
    const ys = ysAll;
    const outlines = building.shapes.filter((x) => x.kind === "contour").map((x) => [x.points.map((q) => [q.x, q.y] as [number, number])]);
    return {
      areas: [...(building.site ? [building.site.roof] : []), ...outlines],
      band: ys.length && onlyFloors === null ? stackBand(Math.min(...ys), Math.max(...ys), offset, building.program.floors) : null,
    };
  }, [building.shapes, building.site, offset, building.program.floors, ysAll, onlyFloors]);
  const box = useMemo(() => {
    const pts = building.shapes.filter((s) => s.kind === "contour").flatMap((s) => s.points);
    return pts.length ? boundingBox(pts) : null;
  }, [building.shapes]);

  // what each apartment shows: the design previewed from its list, else the open sheet's proposal (never one that no
  // longer fits its outline), else its accepted design
  const shown = useMemo(() => {
    const out: Record<string, Shown & { proposal: boolean; faded: boolean; accepted: boolean; plan?: SheetPlan; preview?: boolean }> = {};
    const pv = previewShown(preview, designs);
    const wv = wallsView?.drawn ?? {};
    for (const a of sub.apartments) {
      const d = designs[a.id];
      const plans = sheet?.plans.filter((p) => p.apartment === a.id && p.fits !== false) ?? [];
      if (pv && pv.apartment === a.id) {
        out[a.id] = { design: pv.design, drawing: pv.drawing, proposal: false, faded: false, accepted: false, preview: true };
      } else if (wv[a.id]) {
        out[a.id] = { design: wv[a.id].design, drawing: wv[a.id].drawing, proposal: false, faded: wv[a.id].faded, accepted: false };
      } else if (plans.length) {
        const pick1 = plans.find((p) => p.proposal === sheet?.shown[a.id]) ?? plans.find((p) => !p.accepted) ?? plans[0];
        const drawing = (isPlaced(pick1.drawing) ? pick1.drawing : null) ?? (d?.proposals?.find((p) => p.id === pick1.proposal)?.drawing as Placed | undefined) ?? null;
        out[a.id] = { design: pick1.proposal, drawing: isPlaced(drawing) ? drawing : null, proposal: true, faded: false, accepted: !!pick1.accepted || d?.accepted === pick1.proposal, plan: pick1 };
      } else if (d?.accepted) {
        out[a.id] = { design: d.accepted, drawing: isPlaced(d.drawing) ? d.drawing : null, proposal: false, faded: d.fits === false, accepted: true };
      }
      // H352: an apartment in the scope of the fill that checks its interiors now shows no interior: it waits
      if (runWait && !wallsView && (runWait.waiting.includes(a.id) || runWait.judging.includes(a.id) || a.id in runWait.counts)) delete out[a.id];
      if (liveRun && !wallsView && !(pv && pv.apartment === a.id)) {
        const l = liveRun.designs[a.id];
        if (l) out[a.id] = { design: l.id, drawing: l.drawing, proposal: false, faded: false, accepted: false };
        else if (liveRun.hidden.includes(a.id)) delete out[a.id];
      }
    }
    return out;
  }, [designs, preview, sheet, sub.apartments, wallsView?.drawn, liveRun, runWait]);
  const listApt = selectedApartment(selection);
  const rows = listApt ? designRows(designs[listApt], preview, listApt) : [];
  const listShown = listOpen && !!listApt && rows.length > 0 && !(inside && !wallsView);
  // closing the list (its button, its close button, Esc) ends a preview and keeps the selection (AP64)
  const closeList = () => {
    setListOpen(false);
    setPreview(null);
  };
  const toggleList = () => (listOpen ? closeList() : setListOpen(true));
  const designsToggle = (apt: string) => {
    const count = designs[apt]?.designs?.length ?? 0;
    return count > 0 ? { apartment: apt, count, open: listOpen && apt === listApt, onToggle: toggleList } : null;
  };
  const listShownRef = useRef({ shown: listShown, close: closeList });
  listShownRef.current = { shown: listShown, close: closeList };

  const model: CanvasModel = useMemo(
    () => ({ layouts, offset, apartments: sub.apartments, shown, outlineKeys: Object.fromEntries(Object.entries(designs).map(([k, v]) => [k, v.outline_key ?? null])), box, only: onlyFloors }),
    [box, designs, layouts, offset, shown, sub.apartments, onlyFloors],
  );

  // where each apartment's outline lies in the stack (rings shifted to its floor's copy)
  const placed = useMemo(() => {
    const out: Record<string, { rings: Point2D[][]; dy: number; c: Point2D; top: Point2D }> = {};
    layouts.forEach((fl, fi) => {
      const dy = offset * fi;
      for (const u of fl.units) {
        const a = sub.apartments.find((x) => x.floor === fl.floor && x.unitId === u.id);
        if (!a || !u.rings[0]) continue;
        const bb = boundingBox(u.rings[0]);
        const c = polygonCentroid(u.rings[0]);
        out[a.id] = { rings: u.rings, dy, c: { x: c.x, y: c.y + dy }, top: { x: bb.maxX, y: bb.minY + dy } };
      }
    });
    return out;
  }, [layouts, offset, sub.apartments]);

  const vb = viewBoxOf(transform, size.w, size.h);
  const u = (px: number) => (px * transform.metresAcross) / size.w;
  const toScreen = (p: Point2D) => ({ x: ((p.x - vb[0]) / vb[2]) * size.w, y: ((p.y - vb[1]) / vb[3]) * size.h });

  // the level of detail (H059): from the size of a grid cell on screen, held within a band around each threshold
  const detailRef = useRef<Detail | null>(null);
  const detail = detailOf(cellPx(transform.metresAcross, size.w), detailRef.current, S.zoom);
  detailRef.current = detail;

  // per drawn plan, in its floor's place: its room walls, the open kitchen's open side, its doors, its furniture
  const parts = useMemo(() => {
    const out: Record<string, Parts> = {};
    for (const [apt, x] of Object.entries(shown)) {
      const p = placed[apt];
      if (!x.drawing || !p) continue;
      out[apt] = partsOf(x.drawing, p.dy, S.doors);
    }
    return out;
  }, [placed, shown, S.doors]);

  function worldOf(e: { clientX: number; clientY: number }): Point2D | null {
    const svg = wrap.current?.querySelector("svg.viewer-grid") as SVGSVGElement | null;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const w = pt.matrixTransform(m.inverse());
    return { x: w.x, y: w.y };
  }

  // the designs are read again through the canvas's current subdivision (after a walls save, the new one)
  const reloadDesigns = useRef(onDesignsChanged);
  reloadDesigns.current = onDesignsChanged;
  /** The states of some jobs once each has ended (done or failed), polled every 0.5 s for at most 2 minutes. */
  const jobsEnded = async (ids: string[]): Promise<(string | undefined)[]> => {
    let states: (string | undefined)[] = ids.map(() => undefined);
    for (let i = 0; i < 240 && folder && ids.length; i++) {
      const j = await call<{ jobs: { id: string; state: string }[] }>("jobs", { folder }).catch(() => null);
      states = ids.map((id, k) => j?.jobs.find((x) => x.id === id)?.state ?? states[k]);
      if (states.every((x) => x === "done" || x === "failed")) break;
      await new Promise((ok) => setTimeout(ok, 500));
    }
    return states;
  };
  // a variant the architect saved in the plan editor: once its job is done (at once when the worker had measured this very plan)
  // it takes the apartment's place, as if Replace had been pressed (IN126, instead of AP64's wait for Accept); the design
  // it replaces stays in the apartment's list, so a click there switches back (AP20)
  const onSaved = async (apt: string, r: SaveAnswer) => {
    say?.(tc.saved(r.variant, r.summary));
    const [state] = r.state === "done" ? [r.state] : await jobsEnded([r.job]);
    await reloadDesigns.current?.();
    if (state === "done") {
      onAccept(r.design);
      say?.(tc.nowInUse(r.variant, apt));
    }
    else say?.(tc.notMeasured(r.variant, state === "failed"), true);
  };
  // apartment walls saved as a new subdivision: it opens; the designs carried there (the rooms that followed, EDITOR.md
  // 2.8) are measured and accepted by the server, and read again once their jobs have ended
  const onWallsSaved = async (r: WallsSaveAnswer, words: string) => {
    await onOpenSubdivision?.(r.id, words);
    const jobs = (r.carried ?? []).map((c) => c.job);
    if (!jobs.length) return;
    const states = await jobsEnded(jobs);
    await reloadDesigns.current?.();
    const failed = states.filter((x) => x !== "done").length;
    if (failed) say?.(tc.carriedNotMeasured(failed, r.id), true);
  };
  // changes whenever an apartment's accepted design, or whether it fits, changes: the plan editor builds the floors' rooms
  // again from them
  const designsKey = useMemo(() => JSON.stringify(Object.entries(designs).map(([k, d]) => [k, d.accepted, d.fits !== false]).sort()), [designs]);
  const fails = useMemo(() => failsOf(designs), [designs]);

  // the layers: what they are handed (the plan editor's seam, EDITOR.md section 6), the one whose tool is active, what
  // they draw and hide
  const view: EditorView = {
    model, settings: S, subdivision: sid, selection, tool, size, worldOf, toScreen, u, folder, detail,
    // 2026-12-20: the apartments whose interior in use does not comply, for the always-on mark (ui/FailLayer.tsx)
    fails,
    exportDoc: () => exportDocOf(building, sub),
    // H300: the outlines moved in Floor make a subdivision without interiors (the steps after Floor empty)
    fresh: !!outlines,
    // H350: the walls between apartments are selectable and draggable only in Floor's edit of the outlines
    wallsOpen: !!outlines,
    select: onSelect,
    zoomTo: (b) => setTransform(fitBox(b, size)),
    transform,
    setTransform,
    setCursor,
    building,
    claimPress: (by) => {
      pressUsed.current = true;
      cancelOthers(layers, by);
    },
    // the design an apartment shows (accepted, previewed or the open sheet's) is the one the editor starts from
    sourceOf: (apt) => {
      const x = shown[apt];
      return { design: x?.design ?? null, drawing: x?.drawing ?? null, fits: x ? !x.faded : true };
    },
    onDraft: (apt, kept) =>
      setDrafts((d) => {
        const n = new Set(d);
        if (kept) n.add(apt);
        else n.delete(apt);
        return n;
      }),
    onSaved: (apt, r) => void onSaved(apt, r),
    acceptedOf: (apt) => ({ design: designs[apt]?.accepted ?? null, fits: designs[apt]?.fits !== false }),
    designsKey,
    designsRead,
    onWallsSaved: (r, words) => void onWallsSaved(r, words),
    // the name tags' design sheet icon (H084): the sheet of the accepted design's task
    sheetFor: (apt) => aptSheet(designs[apt], S.names),
    openSheet: onOpenDesign ? (l) => onOpenDesign(l.job, l.design) : undefined,
    // the designs button beside it (AP64): the apartment's list of designs on demand
    designsFor: designsToggle,
    // IN94 (H328): the chip of an apartment with a support moved into the middle of its facade says so, in amber
    noteFor: (apt) => (midApts.has(apt) ? tc.midWords : null),
    // H342: the lock and the bin of a selected apartment's chip
    // D3 round 3 (GL-P, GL-A): the chip's source, variant n of N (previous and next show a variant as its list row
    // would, AP20) and the criteria not met
    originFor: (apt) => {
      const o = aptOrigin(designs[apt], shown[apt]?.design ?? null);
      return o ? { ...o, onStep: (id: string) => setPreview(clickRow(designs[apt], apt, id).preview) } : null;
    },
    aptActsFor: (apt) => {
      const m = marks[apt];
      if (!m || !onToggleLock) return null;
      return { locked: m.locked, title: lockTitle(apt, m), onLock: () => onToggleLock([apt]), onTakeOut: !m.empty && onTakeOut ? () => onTakeOut([apt]) : null };
    },
  };
  // a reference of the Design performance panel selects a room or apartment (PERFORMANCE.md 5.3, studio/reveal.ts): when it
  // is off screen or very small the view pans and zooms to it, through the `zoomTo` seam; in view and readable the view
  // stays; a click on a bar of a line's histogram (AP46) fits its units' apartments every time (`fit`). Not while the
  // plan editor has an apartment open: the editor owns the view then.
  const revealRef = useRef<(items: SelectionItem[], fit: boolean) => void>(() => undefined);
  revealRef.current = (items, fit) => {
    if (inside) return;
    const r = revealFor(
      items,
      {
        apartment: (apt) => (placed[apt] ? ringsBox(xyRings(placed[apt].rings), placed[apt].dy) : null),
        room: (apt, key) => {
          const p = placed[apt];
          const room = shown[apt]?.drawing?.rooms.find((q) => q.key === key);
          return p && room ? ringsBox(room.rings, p.dy) : null;
        },
      },
      transform,
      size,
      undefined,
      fit,
    );
    if (!r) return;
    if (r.kind === "zoom") view.zoomTo?.(r.box);
    else setTransform({ ...transform, centerX: r.centerX, centerY: r.centerY });
  };
  useEffect(() => onReveal((items, fit) => {
    if (!live.current.hidden) revealRef.current(items, fit);
  }), []);
  // Design performance's overlay (P3): asked and drawn at this level of detail before the layers render (its layer reads
  // it); off while a job's walls proposal is shown
  const perf = usePerfCanvas({ view, detail, preview, designsKey, enabled: !wallsView && !hidden });
  const perfTag = perf?.drawing && perf.drawing.detail === 0 ? new Map(perf.drawing.apartments.filter((a) => a.words).map((a) => [a.apartment, a] as const)) : null;
  // the legend names the one or two measures drawn, each with its hatch (IN79 3B, H294)
  const perfLegend = perf ? legendLines(perf) : [];
  const perfPaint = usePerfOverlay().paint;
  // a compliance table of the chat on the plan (ui/ComplyLayer.tsx draws it; the store's change draws the canvas again):
  // its legend in the measure's place; a measure shown (or previewed) has the plan and the pill
  const complyShown = useComplyOverlay().shown;
  const complyOn = !wallsView && !hidden && !perf ? complyShown : null;
  // what keeps its colour while everything else fades (AP46): a hovered or held bar's units, else the shown row's focus
  const litUnits = usePerfLit(perf);
  const fading = !!litUnits && !wallsView;
  const layer = layerOfTool(layers, tool);
  const drawings = enabledLayers(layers).map((l) => ({ tool: l.tool, drawing: l.render?.(view) ?? null }));
  // what the layers draw into each apartment's plan, over its rooms' colours (the daylight gradient, WINDOWS.md 5)
  const inRooms = (apt: string) => drawings.map((d) => d.drawing?.rooms?.[apt] && <Fragment key={d.tool}>{d.drawing.rooms[apt]}</Fragment>);
  const hiddenApts = hiddenApartments(layers, view);
  // IN94 (H328): the apartments a change of the supports left with a support in the middle of a facade
  const midApts = useMemo(() => supportsMidFacade(sub, building), [sub, building]);
  const hiddenKey = [...hiddenApts].sort().join(",");
  // the walls from the rooms' level on (AP47, AP48; WALLS.md 5, W1; studio/walls.ts): per floor of the stack what they are
  // made of (the building's contour, the apartments with the plans drawn unfaded, the corridors) and their shapes at the
  // panel's thickness the drawings carry (the tools' `panel_m`) and the settings' layers; an apartment a layer draws
  // itself (the plan editor inside it, the walls being moved) is left to it, the floors handed down through WallsContext
  const contourRings = useMemo(() => building.shapes.filter((s) => s.kind === "contour").map((s) => s.points.map((q) => [q.x, q.y] as XY)), [building.shapes]);
  // the stair cores, where the corridors open onto the landing without a wall (IN113, H344), and the 3D view's cores
  const coreRings = useMemo(() => building.shapes.filter((s) => s.kind === "core").map((s) => s.points.map((q) => [q.x, q.y] as XY)), [building.shapes]);
  const look: WallsLook = useMemo(
    () => ({ panel: panelOf(Object.values(shown).map((x) => x.drawing)), insulation: S.walls.insulation, cladding: S.walls.cladding }),
    [shown, S.walls.insulation, S.walls.cladding],
  );
  const winCut = useWindowsForWalls();
  // the interior walls that do not carry (the Structure step, T022 Task 7; parts/structureLayer.ts): per floor, only from
  // a run of the designs in use now, with its switch on, and only in apartments that show the design the run was made with
  const structure = useSyncExternalStore(onStructure, structureNow, structureNow);
  const lightByFloor = useMemo(() => lightSegments(structure, sid, layouts.map((l) => l.floor), layouts), [structure, sid, layouts]);
  const runDesigns = (structure.live?.read ?? structure.read)?.inputs?.designs ?? {};
  // the supports' points on the outline (R20, H284): a window's mullion where one stands in it (studio/walls.ts)
  const facadeSupports = useMemo(() => {
    const ofKind = (k: string) => building.shapes.filter((s) => s.kind === k).map((s) => s.points.map((q) => [q.x, q.y] as XY));
    const f = frameOf(ofKind("contour"), ofKind("core"), building.supportPoints ?? []);
    return (f?.cols ?? []).flatMap((c) => (c.facade ? [[c.facade[0], c.facade[1]] as XY] : []));
  }, [building.shapes, building.supportPoints]);
  const wallFloors = useMemo(() => {
    const hidden = new Set(hiddenKey ? hiddenKey.split(",") : []);
    return layouts.map((fl, fi) => {
      const units: FloorUnit[] = [];
      for (const x of fl.units) {
        const a = sub.apartments.find((q) => q.floor === fl.floor && q.unitId === x.id);
        if (!a) continue;
        const sh = shown[a.id];
        const e = x.entrance;
        units.push({ apt: a.id, rings: xyRings(x.rings), hidden: hidden.has(a.id), plan: sh?.drawing && !sh.faded ? sh.drawing : null, entrance: e ? { a: [e.a.x, e.a.y], b: [e.b.x, e.b.y] } : null });
      }
      const input: FloorInput = { contours: contourRings, units, corridors: (fl.corridors ?? []).map((r) => r.map((q) => [q.x, q.y] as XY)), cores: coreRings, windows: winCut.get(fl.floor + 1) ?? [] };
      if (facadeSupports.length) input.supports = facadeSupports;
      const segs = lightByFloor.get(fi);
      const light = segs ? onRunDesigns(segs, units.map((x) => ({ apt: x.apt, rings: x.rings, design: x.plan ? shown[x.apt]?.design ?? null : null })), runDesigns) : [];
      if (light.length) input.light = light;
      return { dy: offset * fi, input };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contourRings, coreRings, hiddenKey, layouts, offset, shown, sub.apartments, winCut, lightByFloor, facadeSupports]);
  const roomsShown = detail > 0;
  const walls = useMemo(() => (roomsShown ? wallFloors.map((f) => ({ dy: f.dy, ...floorShapes(f.input, look, S.doors) })) : []), [roomsShown, wallFloors, look, S.doors]);
  const wallDoors = useMemo(() => Object.assign({}, ...walls.map((f) => f.doors)) as Record<string, DoorMark[]>, [walls]);
  const wallsCtx: WallsCtx = useMemo(() => ({ floors: wallFloors, look, widths: S.doors }), [wallFloors, look, S.doors]);
  // the storeys in 3D (H298, src/site/storeysData.ts): what the walls of each floor are made of and how the plan is
  // selected, handed to the 3D view as references (nothing is worked out here)
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const select3d = useCallback((x: SelectionItem[]) => selectRef.current(x), []);
  useEffect(() => {
    const drawnWalls = walls.length === wallFloors.length ? walls.map((w, i) => ({ input: wallFloors[i].input, look, widths: S.doors, shapes: w.shapes, doors: w.doors })) : undefined;
    publishStoreys({ sid, model, floors: wallFloors, look, widths: S.doors, cores: coreRings, selection, onSelect: select3d, walls: drawnWalls, fails });
  }, [sid, model, wallFloors, look, S.doors, coreRings, selection, select3d, walls, fails]);
  useEffect(() => () => publishStoreys(null), []);
  // what her canvas draws (H084): every apartment in its type's colour with her label, and her entrance at the drawn
  // width; an apartment whose plan the overlay draws has its doors drawn by the overlay only (its entrance as the plan
  // has it, AP30)
  const overlayDoors = Object.entries(shown).filter(([apt, x]) => x.drawing && !hiddenApts.has(apt)).map(([apt]) => apt).sort().join(",");
  const herShapes = useMemo(() => shapesSaid(building.shapes, lang), [building.shapes, lang]);
  const herLayouts = useMemo(() => {
    const own = new Set(overlayDoors ? overlayDoors.split(",") : []);
    const ids = new Map(sub.apartments.map((a) => [`${a.floor}|${a.unitId}`, a.id]));
    return layouts.map((fl) => ({
      ...fl,
      units: fl.units.map((x) => {
        if (!x.entrance) return x;
        const id = ids.get(`${fl.floor}|${x.id}`);
        return { ...x, entrance: id && own.has(id) ? undefined : drawnEntrance(x.entrance, S.doors) };
      }),
    }));
  }, [layouts, overlayDoors, sub.apartments, S.doors]);

  // the outside frame (AP52, AP55, AP57 (b), AP58, AP59; H146, H147; studio/frame.ts): its columns are the support points
  // of step 1 drawn in front of the facade, its braced bays from them and the cores; per floor of the stack which
  // columns that floor uses, by the carrying rule from the walls drawn on it (a design that no longer fits its outline,
  // or one a layer draws instead, does not count)
  const frame = useMemo(() => {
    const ofKind = (k: string) => building.shapes.filter((s) => s.kind === k).map((s) => s.points.map((q) => [q.x, q.y] as XY));
    return frameOf(ofKind("contour"), ofKind("core"), building.supportPoints ?? []);
  }, [building.shapes, building.supportPoints]);
  const squares = useMemo(() => supportSquares(frame, look.panel), [frame, look.panel]);
  const floorUseKept = useRef(new Map<number, { key: string; frame: unknown; fl: unknown; use: Record<string, ColumnUse> }>());
  const frameUses = useMemo(() => {
    if (!frame) return [] as { dy: number; use: Record<string, ColumnUse> }[];
    const ofKind = (k: string) => building.shapes.filter((s) => s.kind === k).map((s) => s.points.map((q) => [q.x, q.y] as XY));
    const contours = ofKind("contour");
    const cores = ofKind("core");
    const outer = ringSegs(contours);
    const hidden = new Set(hiddenKey ? hiddenKey.split(",") : []);
    return Array.from({ length: building.program.floors }, (_, fi) => {
      const fl = layouts[fi];
      const apts = fl ? sub.apartments.filter((a) => a.floor === fl.floor) : [];
      const plans = apts.map((a) => (hidden.has(a.id) || shown[a.id]?.faded ? null : shown[a.id]?.drawing ?? null)).filter((d): d is Placed => !!d);
      // a floor whose plans are the same drawings as before is not worked out again (H294: a run's frame changes one)
      const key = plans.map(idOf).join(",");
      const kept = floorUseKept.current.get(fi);
      if (kept && kept.key === key && kept.frame === frame && kept.fl === fl) return { dy: offset * fi, use: kept.use };
      const units = fl ? fl.units.map((x) => xyRings(x.rings)) : [];
      const corridors = fl ? (fl.corridors ?? []).map((r) => r.map((q) => [q.x, q.y] as XY)) : [];
      const use = frameUse(frame, floorWalls({ contours, cores, units, plans, corridors }), outer);
      floorUseKept.current.set(fi, { key, frame, fl, use });
      return { dy: offset * fi, use };
    });
  }, [building.program.floors, building.shapes, frame, hiddenKey, layouts, offset, shown, sub.apartments]);

  // where the labels fit at this zoom: the rooms' (closer) and the apartments' ids (zoomed out, and where her canvas
  // shows the apartment itself); computed again only when the zoom or what is drawn changes
  const perPx = transform.metresAcross / size.w;
  const labels = useMemo(() => {
    const uu = (px: number) => px * perPx;
    const hidden = new Set(hiddenKey ? hiddenKey.split(",") : []);
    const rooms: Record<string, RoomLabel[]> = {};
    const ids: Record<string, AptLabel | null> = {};
    for (const [apt, x] of Object.entries(shown)) if (detail > 0 && x.drawing && !hidden.has(apt)) rooms[apt] = roomLabels(x.drawing, uu, (n) => roomWord(n, lang), look.panel / 2);
    // her labels (type over area) are switched off on this canvas; ours: the id tag, the type beside it, the area below
    // (studio/aptLabel.ts, H085), so they never overlap at any zoom
    const hers = new Map(layouts.flatMap((fl) => fl.units.map((x) => [`${fl.floor}|${x.id}`, x] as const)));
    for (const a of sub.apartments) {
      const p = placed[a.id];
      if (!p || hidden.has(a.id) || !aptLook(detail, !!shown[a.id]?.drawing).tag) continue;
      const her = hers.get(`${a.floor}|${a.unitId}`) as { typeName?: string; area?: number; violations?: string[]; retypedFrom?: string } | undefined;
      const type = her?.typeName ? `${aptType(her.typeName, lang)}${her.retypedFrom ? "*" : ""}` : a.typeName ? aptType(a.typeName, lang) : null;
      const area = typeof her?.area === "number" ? areaWords(her.area, her.violations ?? []) : typeof a.area === "number" ? areaWords(a.area) : null;
      ids[a.id] = aptLabelAt(a.id, type, area, xyRings(p.rings, p.dy), [p.c.x, p.c.y], uu);
    }
    return { rooms, ids };
  }, [detail, hiddenKey, lang, layouts, look.panel, perPx, placed, shown, sub.apartments]);
  // the facade's outer face beyond the grid line (half a panel, the insulation, the cladding); the dimensions outside the
  // building stand past the frame's columns (H146: their outer edge, at the outline level the dot's, and a pixel)
  const outerOff = outerOffOf(look);
  const dimOff = planDimOff(outerOff, !!frame, detail, u);
  // Done (and Esc) of the outlines' edit in Floor (H296): the steps made are saved as a new subdivision (it opens), then
  // the edit ends; a save the server refuses keeps the edit open, the walls card saying why
  const finishOutlines = async () => {
    const f = floorFor(view);
    if (f?.h && wallsUnsaved(f.h)) {
      if (f.status !== "ready") return;
      await floorSave(view);
      if (floorFor(view)) return;
    }
    outlines?.onDone();
  };
  const acts = { takeOut: onTakeOut, lock: onToggleLock, roomLock: onToggleRoomLock, selection, inside };
  const live = useRef({ layers, tool, view, hidden, outlines, finishOutlines, acts });
  live.current = { layers, tool, view, hidden, outlines, finishOutlines, acts };
  useEffect(() => {
    if (outlines) setTool("select");
  }, [outlines]);
  // a tool whose layer is no longer enabled cannot stay active
  useEffect(() => {
    if (tool !== "select" && tool !== "comment" && !layer) setTool("select");
  }, [layer, tool]);
  // the plan editor leaves the apartment entered (the draft stays) while a job's walls proposal is shown, when another
  // project or subdivision opens, and when the canvas goes; the "draft" tags belong to the subdivision they were made in
  useEffect(() => {
    settleEditor(live.current.view, !wallsView);
  }, [wallsView, sid, folder]);
  useEffect(() => setDrafts(new Set()), [sid, folder]);
  useEffect(() => () => settleEditor(live.current.view, false), []);
  // hidden under her canvas (a step back to Floor or Building) the editor leaves the apartment entered, as it did when
  // this canvas went
  useEffect(() => {
    if (hidden) settleEditor(live.current.view, false);
  }, [hidden]);

  const pointerOf = (name: "onPointerDown" | "onPointerMove" | "onPointerUp") => (e: React.PointerEvent) => {
    if (!layer && tool === "comment") return sketchPointer(name, e);
    if ((e.target as HTMLElement).closest(".sn-hit-ignore, .sd-toolbar")) return;
    if (tool === "select") {
      // the layers living in Select (the plan editor) get the event first; a press one of them used selects nothing
      const used = selectPointer(layers, name, e, view);
      if (name === "onPointerDown") pressUsed.current = used;
      if (used) {
        boxPress.current = null;
        setBoxing(null);
        e.stopPropagation();
        return;
      }
      boxDrag(name, e);
      return;
    }
    if (layer?.[name]?.(e, view)) e.stopPropagation();
  };

  // H342: a press in Select that moves draws a box; on release it selects every apartment it touches (Shift adds); a
  // press that does not move stays a click. Not while the outlines move in Floor or an apartment is entered.
  function boxDrag(name: "onPointerDown" | "onPointerMove" | "onPointerUp", e: React.PointerEvent) {
    if (name === "onPointerDown") {
      boxPress.current = null;
      if (e.button !== 0 || outlines || inside || navPress.panning) return;
      const w = worldOf(e);
      if (w) boxPress.current = { a: w, x: e.clientX, y: e.clientY, shift: e.shiftKey, on: false };
      return;
    }
    const b = boxPress.current;
    if (!b) return;
    if (name === "onPointerMove") {
      if (!b.on && Math.hypot(e.clientX - b.x, e.clientY - b.y) < BOX_PX) return;
      const w = worldOf(e);
      if (!w) return;
      b.on = true;
      setBoxing({ a: b.a, b: w });
      return;
    }
    boxPress.current = null;
    if (!b.on) return;
    const w = worldOf(e) ?? b.a;
    setBoxing(null);
    pressUsed.current = true;     // the click that ends the box selects nothing more
    const picked = boxPick(boxOf(b.a, w), model);
    onSelect(boxSelection(selection, picked, b.shift, (apt) => shown[apt]?.design ?? null));
  }

  // a double-click in Select: on an apartment the plan editor enters it; inside, outside the apartment, it leaves
  function onDoubleClick(e: React.MouseEvent) {
    if (tool !== "select" || (e.target as HTMLElement).closest(".sn-hit-ignore, .sd-toolbar")) return;
    if (outlines) {
      say?.(tc.floorNoRooms);
      return;
    }
    selectDoubleClick(layers, e, view);
  }

  // the Comment tool draws (AP24): a press that moves is a stroke of the new comment's sketch, a press that does not is a
  // click (onClickCapture opens the text box); the right and middle buttons stay hers (pan)
  function sketchPointer(name: "onPointerDown" | "onPointerMove" | "onPointerUp", e: React.PointerEvent) {
    if (name === "onPointerDown") {
      if (e.button !== 0 || (e.target as HTMLElement).closest(".sn-hit-ignore, .sd-toolbar")) return;
      const w = worldOf(e);
      if (!w) return;
      press.current = { id: e.pointerId, start: { x: e.clientX, y: e.clientY }, pts: [w], drawing: false };
      suppressClick.current = false;   // a stroke's click that never came does not swallow this one
      e.stopPropagation();
      return;
    }
    const pr = press.current;
    if (!pr || pr.id !== e.pointerId) return;
    if (name === "onPointerMove") {
      if (!pr.drawing && !isDrag(pr.start, { x: e.clientX, y: e.clientY })) return;
      if (!pr.drawing) {
        pr.drawing = true;
        try {
          wrap.current?.setPointerCapture(e.pointerId);
        } catch {
          /* the stroke goes on while the pointer stays over the canvas */
        }
      }
      const w = worldOf(e);
      if (w) pr.pts.push(w);
      setLiveStroke([...pr.pts]);
      e.stopPropagation();
      return;
    }
    press.current = null;
    if (!pr.drawing) return;
    suppressClick.current = true;
    e.stopPropagation();
    setLiveStroke(null);
    finishStroke(pr.pts);
  }

  function finishStroke(pts: Point2D[]) {
    let floor = draft?.floor ?? null;
    let dy = draft?.dy ?? 0;
    if (floor === null) {
      const a = anchorAt(pts[0], model);
      if (a.floor === null) {
        setSketchNote(tc.sketchStart);
        return;
      }
      floor = a.floor;
      dy = model.offset * Math.max(0, model.layouts.findIndex((l) => l.floor === floor));
    }
    const r = addStroke(draft?.strokes ?? [], toFloorFrame(pts, dy));
    setSketchNote(r.refused);
    if (!r.strokes.length) return;
    setDraft({ world: draft?.world ?? pts[0], text: draft?.text ?? "", strokes: r.strokes, floor, dy });
    // H308: a stroke is a step of the studio's one undo (Ctrl+Z takes it back, Ctrl+Y draws it again)
    if (r.strokes.length > (draft?.strokes.length ?? 0)) studioUndo.record("sketch", null, tc.undoStroke, { stroke: r.strokes[r.strokes.length - 1] });
  }

  function onClickCapture(e: React.MouseEvent) {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if ((e.target as HTMLElement).closest(".sn-hit-ignore, .sd-toolbar")) return;
    if (layer) return;   // a layer's tool works through its own pointer events
    const w = worldOf(e);
    if (!w) return;
    setOpenPin(null);
    if (tool === "comment") {
      if (draft?.strokes.length) return;   // a sketch in progress keeps its box; Done or Esc stores it
      setDraft({ world: w, text: "", strokes: [], floor: null, dy: 0 });
      setSketchNote(null);
      return;
    }
    setDraft(null);
    // Select (AP13): an apartment, a second click its room, Shift adds; nothing when the plan editor used the press or
    // the click lies inside the apartment it is in (a click elsewhere leaves it and selects what it hit)
    const used = pressUsed.current;
    pressUsed.current = false;
    const next = selectClick(layers, view, hitAt(w, model), e.shiftKey, used);
    if (next) onSelect(next);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const now = live.current;
      if (now.hidden) return;   // the keys belong to her canvas in Building and Floor
      if (now.tool === "select") {
        // a chip's list and a focused button keep their own keys; else the plan editor gets the key first (EDITOR.md 3.4)
        if (t?.closest?.(".ex-list") && e.key !== "Escape") return;
        if (t?.tagName === "BUTTON" && (e.key === "Enter" || e.key === " ")) return;
        if (selectKey(now.layers, e, now.view)) return;
        // the outlines' edit in Floor: Esc is Done; no other tool, no list, no selection to clear (H296)
        if (now.outlines) {
          if (e.key === "Escape") {
            e.preventDefault();
            void now.finishOutlines();
          }
          return;
        }
      } else if (layerOfTool(now.layers, now.tool)?.onKey?.(e, now.view)) return;
      const sketching = now.tool === "comment" && !!sketchRef.current.draft?.strokes.length;
      // Ctrl+Z on a sketch: the studio's one undo (H308, the handler above) takes the key before this listener
      if (sketching && e.key === "Escape") {
        void sketchRef.current.store();   // Esc ends the sketch and keeps it
        return;
      }
      const picked = toolForKey(now.layers, e);
      // H342: Delete takes the selected apartments' interiors out, L locks or unlocks them (not inside an apartment)
      const sel = now.tool === "select" && !now.outlines && !now.acts.inside ? selectedApartments(now.acts.selection) : [];
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (picked) setTool(picked);
      else if (plain && (e.key === "Delete" || e.key === "Backspace") && sel.length && now.acts.takeOut) {
        e.preventDefault();
        now.acts.takeOut(sel);
      } else if (plain && e.key.toLowerCase() === "l" && roomsSelected(now.acts.selection) && sel.length && now.acts.roomLock) {
        // H350: L on selected rooms locks the rooms, not their apartment
        e.preventDefault();
        now.acts.roomLock(now.acts.selection);
      } else if (plain && e.key.toLowerCase() === "l" && sel.length && now.acts.lock) {
        e.preventDefault();
        now.acts.lock(sel);
      } else if (e.key === "Escape" && listShownRef.current.shown) listShownRef.current.close();   // AP64: the list first, the selection stays
      else if (e.key === "Escape") {
        setDraft(null);
        setOpenPin(null);
        onSelect([]);
      } else if (e.key.toLowerCase() === "c" && !e.ctrlKey && !e.metaKey) setTool("comment");
      else if (e.key.toLowerCase() === "v" && !e.ctrlKey && !e.metaKey) setTool("select");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSelect]);

  const draftAnchor = draft ? anchorAt(draft.world, model) : null;
  // a comment: its text, its sketch (with what the canvas shows in the apartments of its floor) or both. Stored by Done,
  // Enter, Esc, switching the tool, and by sending a chat message (studio/sendDraft.ts); a comment that cannot be stored
  // stays open and its box says why.
  const storeComment = async (): Promise<StoreResult> => {
    if (!draft || !draftAnchor) return { kind: "none" };
    const text = draft.text.trim();
    if (!text && !draft.strokes.length) return { kind: "none" };
    const fl = draft.floor;
    const sketch =
      draft.strokes.length && fl !== null
        ? sketchBody(fl, draft.strokes, Object.fromEntries(sub.apartments.filter((a) => a.floor === fl).map((a) => [a.id, shown[a.id]?.design ?? null])))
        : null;
    const r = await comments.store(text, draftAnchor, sketch);
    if ("error" in r) {
      setSketchNote(tc.notStored(r.error));
      return { kind: "failed", error: r.error };
    }
    setDraft(null);
    setSketchNote(null);
    return { kind: "stored", id: r.comment.id };
  };
  const addComment = async () => {
    const r = await storeComment();
    if (r.kind === "failed") comments.warn(r.error);
  };
  const sketchRef = useRef({ draft, store: addComment });
  sketchRef.current = { draft, store: addComment };
  // H308: the sketch's strokes in the one undo, while the sketch is open; stored or dropped, they leave it
  useEffect(
    () =>
      studioUndo.register("sketch", {
        undo: () => {
          if (!sketchRef.current.draft?.strokes.length) return "gone";
          setDraft((d) => (d ? { ...d, strokes: undoStroke(d.strokes) } : d));
          return "done";
        },
        redo: (e) => {
          const stroke = (e.data as { stroke?: XY[] } | undefined)?.stroke;
          if (!sketchRef.current.draft || !stroke) return "gone";
          setDraft((d) => (d ? { ...d, strokes: [...d.strokes, stroke] } : d));
          return "done";
        },
      }),
    [],
  );
  useEffect(() => {
    if (!draft) studioUndo.drop("sketch");
  }, [draft]);
  // the chat stores the open comment through this when the architect sends (App holds the ref)
  useEffect(() => {
    if (openComment) openComment.current = storeComment;
  });
  useEffect(
    () => () => {
      if (openComment) openComment.current = null;
    },
    [openComment],
  );
  // switching the tool ends a sketch and keeps it
  useEffect(() => {
    if (tool !== "comment" && sketchRef.current.draft?.strokes.length) void sketchRef.current.store();
    if (tool !== "comment") setLiveStroke(null);
  }, [tool]);
  const floorDy = (floor: number | null | undefined) => (floor == null ? 0 : model.offset * Math.max(0, model.layouts.findIndex((l) => l.floor === floor)));

  // a selected room's name tag on the overview (H084; EDITOR.md 3.1): its type list (a pick enters the apartment with the
  // change as the editor's first step) and the design sheet icon; only where the plan editor lives (not over a task's
  // walls proposal) and for a room of the design drawn
  const roomTag = (() => {
    if (selection.length !== 1 || !selection[0].room || selectLayers(layers).length === 0) return null;
    const x = selection[0];
    const p = placed[x.apartment];
    const sh = shown[x.apartment];
    const r = sh?.drawing?.rooms.find((q) => q.key === x.room?.key);
    const rb = r ? ringsBox(r.rings, p?.dy ?? 0) : null;
    if (!p || !sh || !r || !rb || hiddenApts.has(x.apartment)) return null;
    // above the room's outline, or at the top of the canvas (AP51, H135; studio/boxPlace.ts)
    const box = screenBox(toScreen({ x: rb.minX, y: rb.minY }), toScreen({ x: rb.maxX, y: rb.maxY }));
    return { apt: x.apartment, r, sh, box, sheet: roomSheet(designs[x.apartment], x.design ?? sh.design, S.names) };
  })();
  const selected = new Set(selection.map(itemKey));
  const selRooms = selection.filter((x) => x.room);
  const selApts = selection.filter((x) => !x.room);
  // a single selection's dimensions outside it (AP51, AP53, H139; studio/dims.ts): an apartment's chains to the axes along
  // the bottom and the right, the overall further out; a room's clear width and depth (AP49) outside its walls; pushed
  // below the context box where that box sits below the object (studio/boxPlace.ts); none while a layer draws the apartment
  // (the plan editor inside it)
  const selLines: DimLine[] = (() => {
    if (selection.length !== 1 || wallsView) return [];
    const x = selection[0];
    const p = placed[x.apartment];
    if (!p || hiddenApts.has(x.apartment)) return [];
    const belowOf = (b: { minX: number; minY: number; maxX: number; maxY: number } | null) =>
      b && boxAbove(screenBox(toScreen({ x: b.minX, y: b.minY }), toScreen({ x: b.maxX, y: b.maxY })), size, 200, BOX_H).at === "below" ? BOX_GAP + BOX_H + 6 : 0;
    if (x.room) {
      const d = shown[x.apartment]?.drawing;
      const r = d?.rooms.find((q) => q.key === x.room?.key);
      if (!d || !r || detail === 0) return [];
      return roomChains(d, r.key, d.panel_m ?? look.panel, ringSegs(contourRings), dimOff, u, p.dy, belowOf(ringsBox(r.rings, p.dy)));
    }
    const rings = xyRings(p.rings, p.dy);
    const contourHere = ringSegs(contourRings.map((r) => r.map((q) => [q[0], q[1] + p.dy] as XY)));
    return aptChains(rings, contourHere, dimOff, u, belowOf(ringsBox(rings)));
  })();
  // the building's overall length and depth on each floor of the stack (AP56, H143; studio/dims.ts), outside a selection's
  // own chains on the floor of the selection; the length gets the gap down to the next floor
  // (ui/PlanMarks.tsx: the one placement of Building and Floor too, R45)
  const overallLines: DimLine[] = overallDimLines(contourRings, Math.max(building.program.floors, layouts.length, 1), offset, dimOff, u, selLines, selection.length === 1 ? (placed[selection[0].apartment]?.dy ?? null) : null);
  // the numbers out of the way of the labels on the canvas (H143; studio/dims.ts placeNumbers): the cores' labels on every
  // floor, the apartments' tags, the rooms' names, at the furniture level the selected apartment's furniture; the lines
  // stay at their places, a number moves along its line, else to its other side
  const [selDims, overallDims] = (() => {
    // the roof's numbers beside the same facades (R45, H302): the building's overall numbers kept clear of them
    const roofBoxes = roofLabelBoxes(building.site, u);
    if (!selLines.length) return [selLines, placedOverall(overallLines, u, roofBoxes)];
    const contourShapes = building.shapes.filter((q) => q.kind === "contour");
    const n = Math.max(building.program.floors, layouts.length, 1);
    const avoid: Box4[] = [];
    for (let fi = 0; fi < n; fi++)
      for (const c of building.shapes) if (c.kind === "core") { const b = coreLabelBox(c, contourShapes, u, offset * fi); if (b) avoid.push(b); }
    for (const [apt, l] of Object.entries(labels.ids)) if (l) avoid.push(aptLabelBox(apt, l, u));
    for (const [apt, ls] of Object.entries(labels.rooms)) for (const l of ls) avoid.push(roomLabelBox(l, u, placed[apt]?.dy ?? 0));
    // at the furniture level the selected apartment's furniture too
    const selApt = selection[0]?.apartment;
    const selDrawing = selApt ? shown[selApt]?.drawing : null;
    if (detail > 1 && selDrawing) avoid.push(...furnitureBoxes(selDrawing, placed[selApt]?.dy ?? 0));
    avoid.push(...roofBoxes);
    const all = placeNumbers([...selLines, ...overallLines], u, avoid);
    return [all.slice(0, selLines.length), all.slice(selLines.length)];
  })();
  // the type colour of each apartment as her canvas draws it (the settings' colours), for the lit ones zoomed out
  const aptColour: Record<string, string> = {};
  if (fading && detail === 0)
    for (const fl of layouts)
      for (const x of fl.units) {
        const a = sub.apartments.find((q) => q.floor === fl.floor && q.unitId === x.id);
        if (a && x.color) aptColour[a.id] = x.color;
      }
  // where the lit units lie (the mask of the full-colour copy): the lit rooms of the drawn plans, an apartment lit as a
  // whole, and zoomed out every apartment holding a lit unit
  const litPath = (() => {
    if (!fading || !litUnits) return "";
    const out: string[] = [];
    for (const [apt, rooms] of litByApartment(litUnits)) {
      const p = placed[apt];
      if (!p || hiddenApts.has(apt)) continue;
      const drawing = shown[apt]?.drawing;
      if (rooms === "all" || detail === 0 || !drawing) out.push(ringsPath(xyRings(p.rings), p.dy));
      else for (const r of drawing.rooms) if (rooms.has(r.key)) out.push(ringsPath(r.rings, p.dy));
    }
    return out.join(" ");
  })();

  // what the overlay draws of the plans (faded, and lit, while a line is shown or a bar hovered; AP46)
  const overlayContent = (
    <g className="dz-content">
            {/* while a line fades the rest (AP46), zoomed out: each designed apartment in her type colour, so the lit ones keep
                it in the copy over her faded canvas */}
            {fading &&
              detail === 0 &&
              sub.apartments.map((a) => {
                const p = placed[a.id];
                if (!p || hiddenApts.has(a.id) || !shown[a.id]?.drawing) return null;
                const d = ringsPath(xyRings(p.rings), p.dy);
              // as her canvas fills it: the paper, then the type colour at 0.55
              return (
                <g key={`tc${a.id}`} className="dz-typefill">
                  <path d={d} className="dz-ground" fillRule="evenodd" />
                  <path d={d} fill={aptColour[a.id] ?? "#c2c0b6"} fillOpacity={0.55} fillRule="evenodd" />
                </g>
              );
              })}
            {/* the plans drawn, from the rooms' level on; zoomed out every apartment shows her type colour (H084) */}
            {Object.entries(shown).map(([apt, x]) => {
              const p = placed[apt];
              if (!p || !x.drawing || hiddenApts.has(apt) || !aptLook(detail, true).plan) return null;
              return (
                <g key={`${apt}:${x.design}`} className={`dz-plan d${detail}${x.faded ? " faded" : ""}${x.proposal ? " proposal" : ""}${x.preview ? " preview" : ""}`}>
                  <path d={ringsPath(xyRings(p.rings), p.dy)} className="dz-ground" fillRule="evenodd" />
                  {detail > 0 && (
                    <g className="dz-lod">
                      {x.drawing.rooms.map((r) => (
                        <path key={r.key} d={ringsPath(r.rings, p.dy)} fill={roomColour(r.type)} className="dz-room" style={{ fill: roomFill(r.type) }} fillRule="evenodd" />
                      ))}
                      {!x.faded && inRooms(apt)}
                      {/* D3 round 3 (board PlanLevels, level 2): the engine library's furniture in ui's look */}
                      {detail > 1 && parts[apt]?.furnitureClosed && <path d={parts[apt].furnitureClosed} className="st-plan-furniture dz-lod" />}
                      {detail > 1 && parts[apt]?.furnitureOpen && <path d={parts[apt].furnitureOpen} className="st-plan-furniture-detail dz-lod" />}
                      {x.faded && parts[apt]?.walls && <path d={parts[apt].walls} className="dz-wall" strokeWidth={u(1)} />}
                      {parts[apt]?.open && <path d={parts[apt].open} className="dz-open" strokeWidth={u(1.1)} strokeDasharray={`${u(4)} ${u(3)}`} />}
                    </g>
                  )}
                </g>
              );
            })}
            {/* an apartment without a design shown: the light hatch, at every zoom, with or without a line shown (AP46) */}
            {!wallsView &&
              sub.apartments.map((a) => {
                const p = placed[a.id];
                if (!p || hiddenApts.has(a.id) || shown[a.id]?.drawing) return null;
                return <path key={`nd${a.id}`} d={ringsPath(xyRings(p.rings), p.dy)} className={["dz-nodesign", ...aptClasses(markOf(designs[a.id]), false), ...(runWait?.waiting.includes(a.id) ? ["dz-waiting"] : [])].join(" ")} fill={noDesignFill(detail)} fillRule="evenodd" {...(markOf(designs[a.id]).takenOut ? { strokeWidth: u(1.6), strokeDasharray: `${u(6)} ${u(4)}` } : {})} />;
              })}
            {/* H352: the apartments whose interiors are judged now glow (the fill's state `judging`) */}
            {!wallsView &&
              runWait?.judging.map((apt) => {
                const p = placed[apt];
                if (!p || hiddenApts.has(apt)) return null;
                return <path key={`jg${apt}`} d={ringsPath(xyRings(p.rings), p.dy)} className="sn-judging" strokeWidth={u(3)} fillRule="evenodd" />;
              })}
            {/* H352: the structural model loads: the slab's grid fades in cell by cell (a stand-in, the model's own words) */}
            {modelLoading && <ModelGrid contours={contourRings} floors={Math.max(1, layouts.length)} offset={offset} u={u} />}
            {/* the apartment a fill is fitting now, outlined in clay (R18, H288; the run shown, H280) */}
            {liveRun?.mark && liveRun.source !== "structure" && placed[liveRun.mark.apartment] && (
              <path
                key={`fit${liveRun.mark.seq}`}
                d={ringsPath(xyRings(placed[liveRun.mark.apartment].rings), placed[liveRun.mark.apartment].dy)}
                className="sn-fitting"
                strokeWidth={u(2.6)}
                strokeDasharray={`${u(7)} ${u(4)}`}
                fillRule="evenodd"
              />
            )}
            {/* from the rooms' level on: each floor's walls as panels, one solid shape (W1); zoomed out every apartment's
                outline, heavy and dark */}
            {detail > 0 ? (
              <g className="dz-lod">
                {walls.map((f) => (
                  <WallsSvg key={`w${f.dy}`} s={f.shapes} dy={f.dy} u={u} detail={detail} />
                ))}
              </g>
            ) : (
              <path
                d={sub.apartments.filter((a) => placed[a.id] && !hiddenApts.has(a.id)).map((a) => ringsPath(xyRings(placed[a.id].rings), placed[a.id].dy)).join(" ")}
                className="dz-apt"
                strokeWidth={u(2.4)}
                fillRule="evenodd"
              />
            )}
            {/* IN94 (H328): an apartment with a support moved or added into the middle of its facade, in amber */}
            {midApts.size > 0 && (
              <path
                d={[...midApts.keys()].filter((a) => placed[a] && !hiddenApts.has(a)).map((a) => ringsPath(xyRings(placed[a].rings), placed[a].dy)).join(" ")}
                className="dz-amber"
                strokeWidth={u(3.2)}
                fillRule="evenodd"
              >
                <title>{tc.midWords}</title>
              </path>
            )}
            {/* the outside frame on every floor, over the walls (H146; ui/FrameSvg.tsx): its column lines and braced
                bays; the supports themselves inside the plan as part of the structure (R12, H280; ui/SupportSquares.tsx) */}
            {frame && (
              <g className="fr-floors">
                {frameUses.map(({ dy, use }) => (
                  <FrameSvg key={`fr${dy}`} f={frame} use={use} dy={dy} u={u} detail={detail} look={look} columns={false} />
                ))}
                {/* 2026-12-17: at the apartments and rooms levels the supports are ui's columns, as in the Apartment Mix: a
                    square in the walls' ink where a wall lands on it, a square with the warning outline where none does */}
                {frameUses.map(({ dy, use }) =>
                  detail < 2 ? (
                    <PlanColumns key={`sq${dy}`} points={squares.map((q) => ({ id: q.id, at: [q.at[0], q.at[1] + dy], state: use[q.id]?.used === false ? "unserved" : "served" }))} k={u(1)} panel={look.panel} level={detail === 0 ? 0 : 1} />
                  ) : (
                    <SupportSquaresSvg key={`sq${dy}`} squares={squares} dy={dy} u={u} detail={detail} unused={new Set(squares.filter((q) => use[q.id]?.used === false).map((q) => q.id))} />
                  ),
                )}
              </g>
            )}
            {wallsView && <WallsProposalSvg view={wallsView} offset={offset} u={u} colourOf={(t) => {
              const ty = building.types.find((x) => x.id === t);
              return ty ? typeColour(S, ty) : "#c2c0b6";
            }} />}
            {Object.entries(shown)
              .filter(([, x]) => x.proposal)
              .map(([apt]) => {
                const p = placed[apt];
                return p ? <path key={`pr${apt}`} d={p.rings.map((r) => "M " + r.map((q) => `${q.x} ${q.y + p.dy}`).join(" L ") + " Z").join(" ")} className="sn-proposal-ring" strokeWidth={u(2.2)} strokeDasharray={`${u(7)} ${u(5)}`} fillRule="evenodd" /> : null;
              })}
            {Object.entries(shown)
              .filter(([, x]) => x.preview)
              .map(([apt]) => {
                const p = placed[apt];
                return p ? <path key={`pv${apt}`} d={p.rings.map((r) => "M " + r.map((q) => `${q.x} ${q.y + p.dy}`).join(" L ") + " Z").join(" ")} className="sn-preview-ring" strokeWidth={u(2.4)} strokeDasharray={`${u(2.5)} ${u(4)}`} fillRule="evenodd" /> : null;
              })}
            {/* the doors of every drawn plan, over the outlines and rings: zoomed out the entrance only */}
            {Object.entries(shown).map(([apt, x]) => {
              const p = placed[apt];
              const pr = parts[apt];
              if (!p || !pr || hiddenApts.has(apt)) return null;
              // on the panels from the rooms' level on: kept clear of the walls meeting them, the leaves on the faces
              const doors = detail > 0 && !x.faded ? wallDoors[apt] ?? pr.doors : pr.doors;
              return (
                <g key={`dr${apt}:${x.design}`} className={`dz-doors${x.faded ? " faded" : ""}`}>
                  {doors.filter((d) => detail > 0 || d.entrance).map((d, i) => (
                    <DoorMarkSvg key={i} d={d} dy={p.dy} detail={detail} u={u} />
                  ))}
                </g>
              );
            })}
            {/* labels: the rooms' names and areas where they fit (closer), the apartments' ids (zoomed out, and where her
                canvas shows the apartment itself) */}
            <g className="dz-labels">
              {detail > 0 &&
                Object.entries(shown).map(([apt, x]) => {
                  const p = placed[apt];
                  if (!p || !x.drawing || hiddenApts.has(apt)) return null;
                  return (
                    <g key={`l${apt}:${x.design}`} className={`dz-lod${x.faded ? " faded" : ""}`}>
                      {(labels.rooms[apt] ?? []).map((l) => <RoomLabelSvg key={l.key} l={l} dy={p.dy} u={u} />)}
                    </g>
                  );
                })}
              {sub.apartments.map((a) => {
                const p = placed[a.id];
                if (!p || hiddenApts.has(a.id)) return null;
                const lab = labels.ids[a.id];
                if (!lab) return null;
                const at = lab.id;
                // D3 round 3 (board PlanLevels, ui PlanApartment's label): zoomed out the type in bold and the area under it,
                // at the apartment's middle, no id (the selection's chip names it); the value of a measure under them
                if (detail === 0) {
                  const pv0 = perfTag?.get(a.id);
                  const c0: XY = lab.area ? [lab.area.at[0], (lab.id[1] + lab.area.at[1]) / 2] : [lab.id[0], lab.id[1]];
                  return (
                    <g key={`id${a.id}`} className="dz-l0label">
                      {lab.type && <text className="st-plan-apt-type" x={c0[0]} y={c0[1] - u(7)} fontSize={u(13)} strokeWidth={u(2)}>{lab.type.text}</text>}
                      {lab.area && <text className={`st-plan-apt-area${lab.area.warn ? " dz-warn" : ""}`} x={c0[0]} y={c0[1] + u(9)} fontSize={u(11)} strokeWidth={u(2)}>{lab.area.text}</text>}
                      {pv0?.words && (() => {
                        const h0 = u(LABEL.id + 2 * LABEL.pad);
                        const vw = u(pv0.words.length * LABEL.id * LABEL.charMono + 2 * LABEL.pad);
                        const y0 = c0[1] + u(18);
                        return (
                          <g className={`pf-tagval${pv0.faded ? " faded" : ""}`}>
                            <rect x={c0[0] - vw / 2} y={y0} width={vw} height={h0} rx={h0 / 2} strokeWidth={u(1.2)} />
                            <text x={c0[0]} y={y0 + h0 / 2} fontSize={u(LABEL.id)}>{pv0.words}</text>
                          </g>
                        );
                      })()}
                    </g>
                  );
                }
                // the id in a tag: solid with an interior, outlined without (H084)
                const tag = aptLook(detail, !!shown[a.id]?.drawing).tag ?? "outlined";
                const w = u(a.id.length * LABEL.id * LABEL.charMono + 2 * LABEL.pad);
                const h = u(LABEL.id + 2 * LABEL.pad);
                return (
                  <g key={`id${a.id}`} className={`dz-idtag ${tag}`}>
                    <rect x={at[0] - w / 2} y={at[1] - h / 2} width={w} height={h} rx={h / 2} strokeWidth={u(1.2)} />
                    <text x={at[0]} y={at[1]} fontSize={u(LABEL.id)} className="dz-aptid">{a.id}</text>
                    {lab.type && <text x={lab.type.at[0]} y={lab.type.at[1]} fontSize={u(APT_LABEL.type)} className="dz-apttype">{lab.type.text}</text>}
                    {lab.area && <text x={lab.area.at[0]} y={lab.area.at[1]} fontSize={u(APT_LABEL.area)} className={`dz-aptarea${lab.area.warn ? " warn" : ""}`}>{lab.area.text}</text>}
                    {(() => {
                      // Design performance zoomed out: the row's value under the id and the area (narrow apartments are
                      // tall), in the colour of its mark
                      const pv = perfTag?.get(a.id);
                      if (!pv?.words) return null;
                      const vw = u(pv.words.length * LABEL.id * LABEL.charMono + 2 * LABEL.pad);
                      const y0 = (lab.area ? lab.area.at[1] + u(APT_LABEL.area / 2) : at[1] + h / 2) + u(4);
                      return (
                        <g className={`pf-tagval${pv.faded ? " faded" : ""}`}>
                          <rect x={at[0] - vw / 2} y={y0} width={vw} height={h} rx={h / 2} strokeWidth={u(1.2)} />
                          <text x={at[0]} y={y0 + h / 2} fontSize={u(LABEL.id)}>{pv.words}</text>
                        </g>
                      );
                    })()}
                  </g>
                );
              })}
            </g>
    </g>
  );

  // the legend chip of Design performance's overlay: the row and its count (two measures: each with its hatch); the
  // cross closes the overlay. And the frame's legend (H372). One of them stands at the left of the foot's row.
  const perfLegendEl = (
    <div className={`pf-legend sn-hit-ignore${perf?.error ? " err" : ""}${perfLegend.length > 1 ? " two" : ""}`} role="status" aria-label={tc.perfOnCanvas(S.names.performance)}>
      {perfLegend.map((l) => (
        <span key={l.hatch} className="pf-legend-t">
          {perfLegend.length > 1 && <HatchMark way={l.hatch} />}
          {l.text}
        </span>
      ))}
      {/* what the plan's colours and marks mean, in ui's marks as under the Archive's plan (one measure shown) */}
      {perfLegend.length === 1 && perfPaint && perf && perfPaint.line === perf.line && (
        <span className="pf-legend-marks" data-once={saysTitleAgain(perfPaint, perfLegend[0].text) ? "" : undefined}>
          <LookLegend paint={perfPaint} daylight={{ ramp: rampWords(), hatch: legendWords(S.daylight?.depth ?? DEFAULT_SETTINGS.daylight.depth).hatch }} />
        </span>
      )}
      <button type="button" className="pf-legend-x" aria-label={tc.closeOverlay} title={tc.closeOverlay} onClick={closeOverlay}>
        <Icon name="x" />
      </button>
    </div>
  );
  const complyLegendEl = complyOn && (
    <div className="pf-legend cy-legend sn-hit-ignore" role="status" aria-label={tc.complyOnCanvas}>
      <span className="pf-legend-t">{complyLegend(complyOn)}</span>
      <button type="button" className="pf-legend-x" aria-label={tc.closeComply} title={tc.closeComply} onClick={hideCompliance}>
        <Icon name="x" />
      </button>
    </div>
  );
  const frameLegendEl = (
    <div className={`sn-fr-legend d${detail}`} aria-label={tc.frameAria}>
      <b>{tc.frame}</b>
      <span><i className="used" /> {tc.frameUsed}</span>
      <span><i className="free" /> {tc.frameFree}</span>
      <span><i className="bay" /> {tc.frameBay}</span>
    </div>
  );

  return (
    <section className={`sd-col sd-centre sn-planlayer${hidden ? " sn-off" : ""} ${reveal}`} aria-hidden={hidden || undefined}>
      <div
        className={`sd-viewer viewer-surface sn-canvas sn-own-dims sn-pgrid-on st-zc t-${tool}${wallsView ? " wp-on" : ""}${fading ? " pf-fading" : ""}${pxPerM(transform, size.w) < CORE_LABEL_PX ? " sn-core-small" : ""}`}
        ref={wrap}
        style={{ "--st-foot": `${FOOT_PX}px`, ...(cursor && tool === "select" ? { cursor } : {}) } as CSSProperties}
        onClickCapture={onClickCapture}
        onDoubleClick={onDoubleClick}
        onPointerDownCapture={pointerOf("onPointerDown")}
        onPointerMoveCapture={pointerOf("onPointerMove")}
        onPointerUpCapture={pointerOf("onPointerUp")}
        onPointerCancelCapture={pointerOf("onPointerUp")}
      >
        {/* the map under the plan (H326, IN92): streets, plots, the buildings around */}
        {building.site && <GroundMap site={building.site} transform={camera} hidden={hidden} keepOut={keepOut} opacity={floor ? floor.pose.map : 1} />}
        {/* the grid of every step (R45, H302; ui/PlanMarks.tsx): her own is switched off, its ids are the hidden canvas's */}
        <PlanGrid transform={transform} />
        <Canvas
          key={lang}
          shapes={herShapes}
          floors={building.program.floors}
          floorLayouts={herLayouts}
          draft={null}
          tool="select"
          drawMode="rectangle"
          orthoMode
          snapMode
          selectedId={null}
          transform={transform}
          onTransform={setTransform}
          onDraftPoint={() => undefined}
          onDraftCursor={() => undefined}
          onCloseDraft={() => undefined}
          onSelect={() => undefined}
          onUpdateShape={() => undefined}
          corridorWidth={building.program.corridorWidth}
          supportPoints={NO_SUPPORTS}
          selectedSupportId={null}
          overSpacedIds={new Set()}
          supportCoverage={null}
          onSelectSupport={() => undefined}
          onMoveSupport={() => undefined}
          onAddSupport={() => undefined}
          onDeleteSupport={() => undefined}
        />
        {/* her floor captions in the language shown (hers are hidden): the floors she draws, cut as her drawing is */}
        <FloorTags transform={transform} shapes={building.shapes} floors={building.program.floors} layouts={herLayouts} clip={floor && band && floor.rolling ? (clipStyle!.clipPath as string) : null} hide={floor && band ? (i) => !floor.rolling && !shownSet!.has(i) : undefined} />
        {/* the existing roof and its dimensions, as in Building and Floor (R45, H302) */}
        {building.site && <RoofGuide site={building.site} transform={camera} />}
        <svg className="sd-overlay" viewBox={vb.join(" ")} aria-hidden="true" style={clipStyle} data-level={detail}>
          <WallsContext.Provider value={wallsCtx}>
          {/* D3 round 3 (board PlanLevels): ui's hatches, the no-design one at level 0, the empty apartment's from level 1 */}
          <PlanDefs k={u(1)} />
          <defs>
            <pattern id="dz-nodesign" patternUnits="userSpaceOnUse" width={u(7)} height={u(7)} patternTransform="rotate(45)">
              <rect width={u(7)} height={u(7)} className="dz-nodesign-bg" />
              <line x1={0} y1={0} x2={0} y2={u(7)} className="dz-nodesign-line" strokeWidth={u(1.2)} />
            </pattern>
            {detail === 2 && frame && <FrameDefs u={u} />}
            {fading && (
              <>
                <filter id="pf-desat" filterUnits="userSpaceOnUse" x={vb[0]} y={vb[1]} width={vb[2]} height={vb[3]}>
                  <feColorMatrix type="saturate" values="0.15" />
                </filter>
                <mask id="pf-lit" maskUnits="userSpaceOnUse" x={vb[0]} y={vb[1]} width={vb[2]} height={vb[3]}>
                  <path d={litPath} fill="#fff" stroke="#fff" strokeWidth={u(3)} strokeLinejoin="round" />
                </mask>
              </>
            )}
          </defs>
          {/* the plans, the no-design hatch, the outlines, the frame, the doors and the labels: drawn as they are, or,
              while a line is shown or a bar hovered (AP46), once faded (opacity 0.38, saturation 0.15) and once in full
              colour where the lit units lie (the mask) */}
          {fading ? (
            <>
              {/* the same drawing twice (not through <use>: the page's styles must reach it as they reach the plans) */}
              <g className="pf-faded" filter="url(#pf-desat)" opacity={0.38}>
                {overlayContent}
              </g>
              <g className="pf-lit" mask="url(#pf-lit)">
                {overlayContent}
              </g>
            </>
          ) : (
            overlayContent
          )}
          {selApts.map((x) => {
            const p = placed[x.apartment];
            return p ? <path key={itemKey(x)} d={p.rings.map((r) => "M " + r.map((q) => `${q.x} ${q.y + p.dy}`).join(" L ") + " Z").join(" ")} className={`sd-sel-ring${shown[x.apartment]?.drawing ? " has-design" : ""}`} strokeWidth={u(3)} fillRule="evenodd" /> : null;
          })}
          {boxing && (() => {
            const bx = boxOf(boxing.a, boxing.b);
            return <rect className="sn-boxsel" x={bx.minX} y={bx.minY} width={bx.maxX - bx.minX} height={bx.maxY - bx.minY} strokeWidth={u(1.2)} strokeDasharray={`${u(5)} ${u(3)}`} />;
          })()}
          {selRooms.map((x) => {
            const p = placed[x.apartment];
            const r = shown[x.apartment]?.drawing?.rooms.find((q) => q.key === x.room?.key);
            return p && r ? <path key={itemKey(x)} d={ringsPath(r.rings, p.dy)} className="sn-sel-room" strokeWidth={u(2.6)} fillRule="evenodd" /> : null;
          })}
          {/* the building's overall length and depth, and a selection's dimensions outside it (H139, H143; AP56) */}
          <DimsSvg dims={overallDims} u={u} className="dz-overall-dims" />
          <DimsSvg dims={selDims} u={u} className="dz-sel-dims" />
          {sub.apartments.map((a) => {
            const p = placed[a.id];
            const d = designs[a.id];
            if (!p) return null;
            const isWorking = (working[a.id]?.length ?? 0) > 0 || (d?.working?.length ?? 0) > 0;
            const waiting = waitingProposals(d).length > 0 && !shown[a.id]?.proposal;
            if (!isWorking && !waiting) return null;
            return (
              <g key={`m${a.id}`} transform={`translate(${p.c.x} ${p.c.y - u(18)})`}>
                {isWorking && <circle r={u(5)} className="sn-working" />}
                {waiting && <circle r={u(4.2)} cx={isWorking ? u(12) : 0} className="sn-waiting" strokeWidth={u(1.6)} />}
              </g>
            );
          })}
          {selection.length === 1 &&
            (() => {
              const x = selection[0];
              const p = placed[x.apartment];
              // the plan editor draws it, or shows the apartment's own chip (`F2-03 · 3r · 71.9 m²`) in its place; a room's
              // name tag (H084) is drawn over the canvas instead
              if (!p || hiddenApts.has(x.apartment) || (!x.room && selectLayers(layers).length > 0) || roomTag) return null;
              const mid = !x.room && midApts.has(x.apartment);
              const label = x.room ? `${x.apartment} · ${roomWord(x.room.name, lang)}` : mid ? tc.midFacade(x.apartment) : x.apartment;
              const w = u(8 + label.length * 6.6);
              // above the outline of the room or the apartment, or at the top of the canvas (AP51, H135), not over its middle
              const room = x.room ? shown[x.apartment]?.drawing?.rooms.find((q) => q.key === x.room?.key) : null;
              const ob = room ? ringsBox(room.rings, p.dy) : ringsBox(xyRings(p.rings), p.dy);
              if (!ob) return null;
              const wPx = 8 + label.length * 6.6;
              const pl = boxAbove(screenBox(toScreen({ x: ob.minX, y: ob.minY }), toScreen({ x: ob.maxX, y: ob.maxY })), size, wPx, 18);
              const cx = vb[0] + ((pl.left + wPx / 2) / size.w) * vb[2];
              const cy = vb[1] + ((pl.top + 9) / size.h) * vb[3];
              return (
                <g className={`sd-sel-tag${mid ? " amber" : ""}`} transform={`translate(${cx} ${cy})`}>
                  {mid && <title>{tc.midWords}</title>}
                  <rect x={-w / 2} y={-u(9)} width={w} height={u(18)} rx={u(9)} />
                  <text fontSize={u(10.5)} y={u(3.6)}>{label}</text>
                </g>
              );
            })()}
          {/* the sketches of the comments shown (AP24), each on its floor; the one being drawn on top */}
          <g className="sn-sketches">
            {comments.shown
              .filter((c) => c.sketch?.strokes?.length)
              .map((c) => (
                <path
                  key={`sk${c.id}`}
                  d={strokesPath(c.sketch!.strokes, floorDy(c.sketch!.floor))}
                  className={`sn-sketch${inContext.has(c.id) ? " on" : ""}${comments.isArchived(c) ? " archived" : ""}${openPin === c.id ? " open" : ""}`}
                  strokeWidth={u(openPin === c.id ? 3.2 : 2.4)}
                />
              ))}
            {draft && draft.strokes.length > 0 && <path d={strokesPath(draft.strokes, draft.dy)} className="sn-sketch draft" strokeWidth={u(2.6)} />}
            {liveStroke && liveStroke.length > 1 && (
              <path d={"M " + liveStroke.map((q) => `${q.x} ${q.y}`).join(" L ")} className="sn-sketch draft live" strokeWidth={u(2.6)} />
            )}
          </g>
          {drawings.map((d) => d.drawing?.svg && <Fragment key={d.tool}>{d.drawing.svg}</Fragment>)}
          </WallsContext.Provider>
        </svg>

        <div className="sn-layer" style={layerClipStyle}>
          {comments.shown.map((c) => {
            const at = toScreen(anchorPoint(c.anchor, model));
            if (at.x < -20 || at.y < -20 || at.x > size.w + 20 || at.y > size.h + 20) return null;
            const isOpen = openPin === c.id;
            return (
              <div key={c.id}>
                <Pin
                  c={c}
                  at={at}
                  attached={inContext.has(c.id)}
                  archived={comments.isArchived(c)}
                  open={isOpen}
                  onClick={() => {
                    setOpenPin(isOpen ? null : c.id);
                    setEditing(null);
                    setConfirmDelete(null);
                    onAttach(c.id);   // an archived comment may go with a message again (AP24)
                  }}
                />
                {isOpen && (
                  <div className="sn-pop sn-hit-ignore" style={{ left: at.x + 16, top: at.y - 10 }}>
                    <div className="sn-pop-head">
                      <b>{c.id}</b>
                      <span>{anchorPlace(c.anchor)}</span>
                      <span className={`sn-cstate s-${c.status}`}>{comments.isArchived(c) ? (c.status === "used" ? tc.commentUsed(c.used_by) : c.status === "outdated" ? tc.commentOutdated : tc.commentArchived) : c.sent_in?.length ? tc.commentSent(c.sent_in) : tc.commentOpen}</span>
                    </div>
                    {editing === c.id ? (
                      <textarea
                        className="sn-pop-edit"
                        value={editText}
                        autoFocus
                        rows={2}
                        onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            if (editText.trim() || c.sketch) void comments.edit(c.id, editText.trim());
                            setEditing(null);
                          }
                          if (e.key === "Escape") setEditing(null);
                        }}
                      />
                    ) : c.text ? (
                      <p>{c.text}</p>
                    ) : null}
                    {c.sketch && (
                      <p className="sn-pop-sketch">
                        <SketchMark /> {tc.sketchAcross(sketchApartments(c.sketch))}
                      </p>
                    )}
                    {confirmDelete === c.id ? (
                      <div className="sn-pop-act">
                        <span className="sn-pop-note">{tc.deleteAsk(c.id, !!c.sketch)}</span>
                        <button type="button" onClick={() => { void comments.remove(c.id); setOpenPin(null); setConfirmDelete(null); }}>{tc.deleteLow}</button>
                        <button type="button" onClick={() => setConfirmDelete(null)}>{tc.keep}</button>
                      </div>
                    ) : (
                      editing !== c.id && (
                        <div className="sn-pop-act">
                          <span className="sn-pop-note">{inContext.has(c.id) ? tc.goesWithNext : ""}</span>
                          {!comments.isArchived(c) && <button type="button" onClick={() => { setEditing(c.id); setEditText(c.text ?? ""); }}>{tc.edit}</button>}
                          {!comments.isArchived(c) && <button type="button" onClick={() => { void comments.archive(c.id); setOpenPin(null); }}>{tc.archive}</button>}
                          <button type="button" onClick={() => setConfirmDelete(c.id)} title={tc.deleteForGood}>{tc.deleteLow}</button>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {draft && draftAnchor && (
            (() => {
              const at = toScreen(draft.world);
              // the box of a sketch stands right of its strokes, so it hides none of them
              const pts = draft.strokes.flat().map((q) => toScreen({ x: q[0], y: q[1] + draft.dy }));
              const box = pts.length ? { x: Math.max(at.x, ...pts.map((q) => q.x)), y: Math.min(at.y, ...pts.map((q) => q.y)) } : at;
              return (
                <>
                  <span className="sn-pin draft" style={{ left: at.x, top: at.y }}><span>+</span></span>
                  <div className="sn-pop sn-new sn-hit-ignore" style={{ left: box.x + 16, top: box.y - 10 }}>
                    <div className="sn-pop-head">
                      <b>{draft.strokes.length ? tc.newSketch : tc.newComment}</b>
                      <span>{anchorPlace(draftAnchor)}{draftAnchor.design ? ` · ${draftAnchor.design}` : ""}</span>
                    </div>
                    <textarea
                      className="sn-pop-edit"
                      autoFocus={!draft.strokes.length}
                      rows={2}
                      value={draft.text}
                      placeholder={draft.strokes.length ? tc.sketchPlaceholder : tc.commentPlaceholder}
                      onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void addComment();
                        }
                        if (e.key === "Escape") {
                          if (draft.strokes.length) void addComment();   // Esc ends a sketch and keeps it
                          else setDraft(null);
                        }
                      }}
                    />
                    <div className="sn-pop-act">
                      <span className="sn-pop-note">
                        {sketchNote ?? (draft.strokes.length ? tc.strokes(draft.strokes.length) : "")}
                      </span>
                      {draft.strokes.length > 0 && (
                        <button type="button" onClick={() => setDraft({ ...draft, strokes: undoStroke(draft.strokes) })} title={tc.strokeBack}>
                          {tc.undoLow}
                        </button>
                      )}
                      <button type="button" onClick={() => { setDraft(null); setSketchNote(null); }}>{tc.cancelLow}</button>
                      <button type="button" className="sn-pop-done" disabled={!draft.text.trim() && !draft.strokes.length} onClick={() => void addComment()}>
                        {tc.done}
                      </button>
                    </div>
                  </div>
                </>
              );
            })()
          )}

          {Object.entries(shown)
            .filter(([, x]) => x.proposal && x.plan)
            .map(([apt, x]) => {
              const p = placed[apt];
              if (!p) return null;
              const at = toScreen(p.top);
              const k = x.plan!.proposal.split("/").pop();
              const others = (sheet?.plans ?? []).filter((q) => q.apartment === apt && q.fits !== false);
              return (
                <div key={`acc${apt}`} className="sn-accept-tag sn-hit-ignore" style={{ left: at.x, top: at.y }}>
                  {sourceBadge(x.plan!.source) && <span className="sn-src-badge" title={x.plan!.source_line ? saidOf(x.plan!.source_line, x.plan!.source_line_code) : undefined}>{sourceBadge(x.plan!.source)}</span>}
                  {others.length > 1 &&
                    others.map((q) => {
                      const qk = q.proposal.split("/").pop()!;
                      return (
                        <button key={q.proposal} type="button" className={`sn-cand${q.proposal === x.plan!.proposal ? " on" : ""}`} onClick={() => onShowCandidate?.(apt, q.proposal)} title={tc.showProposal(q.proposal)}>
                          {qk}
                        </button>
                      );
                    })}
                  {x.accepted ? (
                    <span className="sn-accepted"><Icon name="check" /> {others.length > 1 ? k : tc.accepted}</span>
                  ) : (
                    <button type="button" className="sn-accept" disabled={sheet?.state !== "done" || !!x.plan!.why} onClick={() => onAccept(x.plan!.proposal)} title={x.plan!.why ?? tc.acceptFor(x.plan!.proposal, apt)}>
                      {tc.acceptOne(others.length > 1 ? k : null)}
                    </button>
                  )}
                </div>
              );
            })}

          {Object.entries(shown)
            .filter(([apt, x]) => x.preview && !hiddenApts.has(apt))
            .map(([apt, x]) => {
              const p = placed[apt];
              if (!p) return null;
              const at = toScreen(p.top);
              return (
                <span key={`pv${apt}`} className="sn-preview-tag" style={{ left: at.x, top: at.y }}>
                  {tc.previewTag(rows.find((r) => r.id === x.design)?.variant ?? x.design ?? "")}
                </span>
              );
            })}
          {/* H342: the lock beside every locked apartment (by hand or IN20's, the same lock), "taken out" in an apartment
              whose interior was taken out */}
          {!wallsView &&
            sub.apartments.map((a) => {
              const p = placed[a.id];
              const m = marks[a.id];
              if (!p || !m || hiddenApts.has(a.id) || (onlyFloors !== null && onlyFloors !== undefined && layouts.findIndex((fl) => fl.floor === a.floor) !== onlyFloors)) return null;
              const word = emptyWord(m);
              if (!m.locked && !word) return null;
              const top = toScreen(p.top);
              const c = toScreen(p.c);
              return (
                <Fragment key={`mk${a.id}`}>
                  {m.locked && (
                    <span className={`sn-aptlock sn-hit-ignore ${m.by === "hand" ? "hand" : "auto"}`} style={{ left: top.x - 26, top: top.y + 4 }} title={lockTitle(a.id, m)} aria-label={lockTitle(a.id, m)}>
                      <Icon name="lock" />
                    </span>
                  )}
                  {word && (
                    <span className="sn-aptword sn-hit-ignore" style={{ left: c.x, top: c.y + 14 }}>
                      {word}
                    </span>
                  )}
                </Fragment>
              );
            })}
          {/* H352: each apartment judged so far with its count of complying interiors; 0 is a gap, visible before the run ends */}
          {!wallsView &&
            runWait &&
            Object.entries(runWait.counts).map(([apt, n]) => {
              const p = placed[apt];
              if (!p || hiddenApts.has(apt)) return null;
              const c = toScreen(p.c);
              return (
                <span key={`ct${apt}`} className={`sn-aptcount sn-hit-ignore${n === 0 ? " gap" : ""}`} style={{ left: c.x, top: c.y - 8 }} title={n === 0 ? tc.noComplying(apt) : tc.complyingSoFar(apt, n)}>
                  {n === 0 ? tc.noneComply : tc.nComply(n)}
                </span>
              );
            })}
          {/* H350: the lock in the corner of every locked room of a design in use (the same lock, smaller) */}
          {!wallsView &&
            sub.apartments.map((a) => {
              const p = placed[a.id];
              const m = marks[a.id];
              const d = shown[a.id];
              if (!p || !m || !m.rooms.length || !d?.accepted || !d.drawing || hiddenApts.has(a.id)) return null;
              if (onlyFloors !== null && onlyFloors !== undefined && layouts.findIndex((fl) => fl.floor === a.floor) !== onlyFloors) return null;
              return d.drawing.rooms
                .filter((r) => m.rooms.includes(r.key))
                .map((r) => {
                  const b = ringsBox(r.rings, p.dy);
                  if (!b) return null;
                  const at = toScreen({ x: b.minX, y: b.minY });   // screen y runs down: minY is the top
                  const t = roomLockTitle(a.id, roomWord(r.name, lang), true);
                  return (
                    <span key={`rl${a.id}${r.key}`} className="sn-aptlock sn-roomlock sn-hit-ignore hand" style={{ left: at.x + 3, top: at.y + 3 }} title={t} aria-label={t}>
                      <Icon name="lock" />
                    </span>
                  );
                });
            })}
          {/* an apartment left with a draft of the plan editor: double-click it to go on (EDITOR.md 3.1) */}
          {[...drafts]
            .filter((a) => placed[a] && !hiddenApts.has(a) && !shown[a]?.preview)
            .map((a) => {
              const at = toScreen(placed[a].top);
              return (
                <span key={`dt${a}`} className="ex-tag sn-hit-ignore" style={{ left: at.x, top: at.y }} title={tc.draftTitle}>
                  {tc.draft}
                </span>
              );
            })}
          {drawings.map((d) => d.drawing?.html && <Fragment key={d.tool}>{d.drawing.html}</Fragment>)}
          {roomTag && (
            <RoomNameTag
              box={roomTag.box}
              size={size}
              name={roomWord(roomTag.r.name, lang)}
              area={areaText(roomTag.r.area_m2)}
              type={roomTag.r.type}
              open={tagOpen}
              onToggle={() => setTagOpen((o) => !o)}
              onRetype={(t) => {
                const step = roomPick(roomTag.r.key, roomTag.r.type, t);
                setTagOpen(false);
                if (step) void enterRetyping(view, roomTag.apt, step.room, step.type);
              }}
              sheet={onOpenDesign ? roomTag.sheet : null}
              onOpenSheet={(l) => onOpenDesign?.(l.job, l.design)}
              editable={!roomTag.sh.faded}
              designs={designsToggle(roomTag.apt)}
              lock={
                onToggleRoomLock && marks[roomTag.apt] && !marks[roomTag.apt].empty && roomTag.sh.accepted
                  ? (() => {
                      const on = marks[roomTag.apt].rooms.includes(roomTag.r.key);
                      return { locked: on, title: roomLockTitle(roomTag.apt, roomWord(roomTag.r.name, lang), on), onLock: () => onToggleRoomLock(selection) };
                    })()
                  : null
              }
            />
          )}
          {wallsView && <WallsProposalHtml view={wallsView} offset={offset} toScreen={toScreen} size={size} />}
        </div>
        <>
          {/* outside the layer: its clip (one floor of a rolling stack) would hide them (the place choice moved to the Apartments card, H352). Several apartments selected: what L and Delete do, as buttons (H342; one apartment: its chip has them) */}
          {!wallsView && !inside && !outlines && (() => {
            const apts = selectedApartments(selection);
            if (apts.length < 2) return null;
            const w = selectionWords(apts, marks);
            return (
              <div className="sn-selbar sn-hit-ignore" role="toolbar" aria-label={tc.selectedAria}>
                <span className="n">{w.head}</span>
                {onToggleLock && (
                  <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => onToggleLock(apts)} title={tc.lockBarTitle}>
                    <Icon name="lock" /> {w.lock}
                  </button>
                )}
                {onTakeOut && w.takeOut && (
                  <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => onTakeOut(apts)} title={tc.takeOutBarTitle}>
                    <Icon name="bin" /> {w.takeOut}
                  </button>
                )}
              </div>
            );
          })()}
          {/* what the next run of Apartments places, while an apartment is taken out or locked by hand (H342) */}
        </>

        {listShown && listApt && (
          <div className="sn-designs sn-hit-ignore" aria-label={tc.designsOf(listApt)}>
            <div className="sn-designs-head">
              <b>{listApt}</b>
              <span>{tc.designsCount(rows.length, !!preview)}</span>
              {preview && (
                <button type="button" className="sn-linkbtn" onClick={() => setPreview(null)} title={tc.showAcceptedTitle}>
                  {designs[listApt]?.accepted ? tc.showAccepted : tc.endPreview}
                </button>
              )}
              <button type="button" className="sd-iconbtn sn-designs-x" aria-label={tc.closeList} title={tc.closeListTitle} onClick={closeList}>
                <Icon name="x" />
              </button>
            </div>
            <ul>
              {rows.map((r) => (
                <li key={r.id} className={`sn-drow${r.previewed ? " on" : ""}${r.accepted ? " accepted" : ""}${!r.fits || r.why ? " faded" : ""}`}>
                  <button
                    type="button"
                    className="sn-drow-main"
                    onClick={() => {
                      const c = clickRow(designs[listApt], listApt, r.id);
                      setPreview(c.preview);
                      if (c.sheet) onOpenDesign?.(c.sheet.job, c.sheet.proposal);
                    }}
                    title={r.drawable ? (r.accepted ? tc.rowAccepted(r.variant) : tc.rowShow(r.variant)) : tc.rowOpens(r.why, S.names.sheet)}
                  >
                    <span className="sn-drow-v num">{r.variant}</span>
                    <span className="sn-drow-t">{r.title}</span>
                    <span className="sn-drow-meta">
                      {r.agent}
                      {r.verdict && <span className={`ds-verd v-${r.verdict.replace(/\s+/g, "-")}`}>{r.verdict}</span>}
                      {!r.verdict && r.check && <span className="ds-verd" title={tc.checkedByTools}>{r.check}</span>}
                      {r.source && <span className="sn-source" title={r.source.title}>{r.source.text}</span>}
                    </span>
                    {r.why && <span className="sn-drow-why">{r.why}</span>}
                  </button>
                  <PlanFlags flags={r.flags} where="list" />
                  <span className="sn-drow-act">
                    {r.accepted && <span className="sn-accepted"><Icon name="check" /> {tc.accepted}</span>}
                    {!r.accepted && r.before && <span className="sn-drow-before" title={tc.acceptedBefore}>{tc.earlier}</span>}
                    {r.action && (
                      <button type="button" className="st-btn st-btn--sm st-btn--primary" onClick={() => onAccept(r.id)} title={r.action === "replace" ? tc.replaceTitle(listApt, r.variant) : tc.acceptFor(r.variant, listApt)}>
                        {r.action === "replace" ? tc.replace : tc.accept}
                      </button>
                    )}
                    <button type="button" className="sn-linkbtn" onClick={() => onOpenDesign?.(r.job, r.id)} title={tc.openSheetAt(S.names.sheet, r.job, r.variant)}>{tc.sheetName(S.names.sheet)}</button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {outlines && (
          <div className="sd-meta sn-outline-meta" role="status">
            <span className="e">{tc.outlinesHead}</span>
            <span className="t">{outlines.line}</span>
          </div>
        )}
        {/* what an apartment's star means, where the pointer rests on it */}
        <StarHint host={wrap} transform={transform} layouts={herLayouts} offset={offset} hide={floor && band ? (i) => !floor.rolling && !shownSet!.has(i) : undefined} off={hidden || !!inside || !!outlines || tool !== "select"} />
        {/* D3 round 3: the map's attribution one small line under the foot's row */}
        {building.site && <div className="sn-credit"><GroundCredit site={building.site} /></div>}
        {outlines ? (
          <div className="sd-toolbar sn-hit-ignore" role="toolbar" aria-label={tc.outlinesAria}>
            <button type="button" className="st-btn st-btn--sm st-btn--primary" onClick={() => void finishOutlines()} title={tc.outlinesDoneTitle}>
              {tc.done}
            </button>
            <span className="sd-csep" />
            <FullScreenButton />
          </div>
        ) : (
        <div className="sd-toolbar sn-hit-ignore" role="toolbar" aria-label={tc.toolsAria}>
          <div className="st-seg">
            <button className={tool === "select" ? "active" : ""} onClick={() => setTool("select")} title={tc.selectTitle}>
              <Icon name="select" /> {tc.select}
            </button>
            <button className={tool === "comment" ? "active" : ""} onClick={() => setTool("comment")} title={tc.commentTitle}>
              <Icon name="pin" /> {tc.comment}
            </button>
            {barTools(layers).map((t) => (
              <button key={t.tool} className={tool === t.tool ? "active" : ""} onClick={() => setTool(t.tool)} title={t.title}>
                {t.label}
              </button>
            ))}
          </div>
          {comments.archivedCount > 0 && (
            <label className="sd-switch st-toggle" title={tc.archivedTitle}>
              <input type="checkbox" checked={comments.showArchived} onChange={(e) => comments.setShowArchived(e.target.checked)} />
              <span className="track" /> {tc.archivedCount(comments.archivedCount)}
            </label>
          )}
          {toolbarExtra}
          <span className="sd-csep" />
          <FullScreenButton />
        </div>
        )}
        {/* the legend chip of Design performance's overlay: the row and its count (two measures: each with its hatch);
            the cross closes the overlay */}
        {/* D3 round 3 (APP_RULES.md 16, 17): the foot, one row under the chat bar: the plan's legend (a measure's, else the
            frame's) at the left, north, the scale and the zoom (the level named) at the right; nothing over the drawing */}
        {!hidden && (
          <CanvasFoot
            legend={perfLegend.length > 0 ? perfLegendEl : complyLegendEl ? complyLegendEl : materialShown(structure, sid) ? materialLegend() : utilShown(structure, sid) ? utilLegend() : frame ? frameLegendEl : null}
            pxPerM={pxPerM(transform, size.w)}
            level={tc.levelName(detail)}
            onOut={() => { onTouch?.(); setTransform(zoomAt(transform, size, { x: size.w / 2, y: size.h / 2 }, 1 / ZOOM_STEP)); }}
            onIn={() => { onTouch?.(); setTransform(zoomAt(transform, size, { x: size.w / 2, y: size.h / 2 }, ZOOM_STEP)); }}
            onFit={fitView}
            north={building.site?.northDeg}
            foot="strip"
          />
        )}
        {!outlines && selected.size === 0 && tool === "select" && Object.keys(shown).length === 0 && (
          <p className="sn-canvas-hint">{tc.canvasHint}</p>
        )}
      </div>
    </section>
  );
}

// kept mounted while hidden, and not drawn again while it stays hidden (her canvas's pans would redraw it for nothing);
// shown again, it draws once with the props of the moment (R25, H294)
export const DesignCanvas = memo(DesignCanvasDrawn, (a, b) => !!a.hidden && !!b.hidden);

/** The stand-in while the structural model loads (H352; proposal H337 v3, section 05): the slab's grid of every floor
 *  shown fades in cell by cell (1.25 m cells over the building's box, clipped to its contours), under the model's own
 *  words. Nothing of a result is drawn. */
function ModelGrid({ contours, floors, offset, u }: { contours: XY[][]; floors: number; offset: number; u: (px: number) => number }) {
  const xs = contours.flatMap((r) => r.map((q) => q[0]));
  const ys = contours.flatMap((r) => r.map((q) => q[1]));
  if (!xs.length) return null;
  // the 1.25 m cells as one pattern and one band that sweeps across (two elements a floor: light on the page while the
  // engine loads; H352 measured the cell-by-cell version, one animated rect a cell, as a load on the main thread)
  const C = 1.25;
  const x0 = Math.floor(Math.min(...xs) / C) * C;
  const y0 = Math.floor(Math.min(...ys) / C) * C;
  const w = Math.ceil((Math.max(...xs) - x0) / C) * C;
  const h = Math.ceil((Math.max(...ys) - y0) / C) * C;
  const band = Math.max(C * 3, w * 0.18);
  const d = contours.map((r) => `M${r.map((q) => `${q[0]} ${q[1]}`).join("L")}Z`).join("");
  return (
    <g className="sn-rs-grid" pointerEvents="none">
      <defs>
        <pattern id="sn-rs-grid-p" x={x0} y={y0} width={C} height={C} patternUnits="userSpaceOnUse">
          <rect className="cell" x={C * 0.06} y={C * 0.06} width={C * 0.88} height={C * 0.88} strokeWidth={u(0.8)} />
        </pattern>
        <linearGradient id="sn-rs-grid-g">
          <stop offset="0" style={{ stopColor: "var(--st-clay)" }} stopOpacity="0" />
          <stop offset=".5" style={{ stopColor: "var(--st-clay)" }} stopOpacity=".38" />
          <stop offset="1" style={{ stopColor: "var(--st-clay)" }} stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: floors }, (_, f) => (
        <g key={f} transform={`translate(0 ${offset * f})`}>
          <clipPath id={`sn-rs-grid-c${f}`}>
            <path d={d} />
          </clipPath>
          <g clipPath={`url(#sn-rs-grid-c${f})`}>
            <rect className="cells" x={x0} y={y0} width={w} height={h} fill="url(#sn-rs-grid-p)" />
            <rect className="sweep" x={x0 - band} y={y0} width={band} height={h} fill="url(#sn-rs-grid-g)">
              <animate attributeName="x" from={x0 - band} to={x0 + w} dur="2.4s" repeatCount="indefinite" />
            </rect>
          </g>
        </g>
      ))}
    </g>
  );
}

/** D3 round 3 (board PlanLevels, Q4): an apartment without a placed layout: ui's no-design hatch at level 0, the empty
 *  apartment's hatch from level 1 (PlanDefs). */
export function noDesignFill(detail: Detail): string {
  return detail === 0 ? "url(#st-plan-hatch-nodesign)" : "url(#st-plan-hatch-empty)";
}
