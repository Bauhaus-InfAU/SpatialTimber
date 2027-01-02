// The studio, one screen in six parts (IN76, H272; docs/integration/LAYOUT_proposal_H268.html; AP9: the architect talks,
// selects and comments; agents act): the top line (the project), the step bar (the six steps, the navigation and the one
// place that makes a step: ui/StepBar.tsx, a run to the end in ui/useRun.ts), the Design Brief on the left (what goes in:
// ui/DesignBrief.tsx), the plan (her canvas in steps 0 to 2, the design canvas in 3 to 5), the Performance panel on the
// right (what comes out: ui/PerfPanel.tsx), the Options in a second panel left of it (ui/OptionsPanel.tsx) and one chat line
// under the plan (ui/Chat.tsx), which opens upward while a conversation goes on and says in words what runs; a job's
// sheet, a document and the studio's versions open from their message in it, over the plan.
// The walls a job proposes (step 3, STEP3.md section 4): App reads the walls cards (ui/WallsCard.tsx), shows an option
// over the plan on the job's subdivision (opening it, and going back on Close), and carries the architect's Accept (the new
// subdivision opens) and Not now; it sends her export of a subdivision chosen before step 2 once, so a job may move its
// walls (section 4.8).
import { Suspense, lazy, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { call } from "../api";
import { apartmentsOf, choose, exportDocOf, idMap, isSameFloorsKey } from "../building/subdivision";
import { changeKey } from "../brief/model";
import type { Preview } from "../studio/apartment";
import { buildContext, chips as makeChips, removeChip } from "../studio/context";
import type { Chip } from "../studio/context";
import type { JobView, WallsLetter } from "../studio/contract";
import { versionOf, withEditedBy } from "../studio/project";
import { shownFolder } from "../studio/folderShown";
import { keepsToday, optionOf, proposalSub, viewDrawn } from "../studio/wallsProposal";
import type { ViewChoice, WallsCardModel } from "../studio/wallsProposal";
import { withoutEdits, workingByApartment } from "../studio/jobs";
import { storeThrough } from "../studio/sendDraft";
import type { StoreOpen } from "../studio/sendDraft";
import { initialWorkspace, saveTarget, stageReducer } from "../studio/stages";
import { inUseOf, openKeyOf, shownInUse } from "../studio/chain";
import { notComplying } from "../studio/failMarks";
import { BuildingCanvas } from "./BuildingCanvas";
import { Chat } from "./Chat";
import { DesignCanvas } from "./DesignCanvas";
import { useStillView } from "./useStillView";
import { planLayers, runOnPlan } from "../studio/still";
// the outlines moved in Floor (H296)
import { staleSteps as staleOf } from "../studio/outlines";
import { useOutlineEdit, useOutlineSid } from "./useOutlineEdit";
import { useMetBy } from "./useMetBy";
import { REC_SETTLE_MS, interiorRecord, subdivisionScores } from "../studio/variantRecord";
import { structureLoad } from "../studio/structureFigures";
import { Header } from "./Header";
import { JobsPanel } from "./JobsPanel";
import { JobSheet } from "./JobSheet";
import { PerformanceTab, litUnitsOf } from "./NumbersPanel";
import { ProjectDialog } from "./ProjectDialog";
import { useBrief } from "./useBrief";
import { useBuilding, useVersionSync } from "./useBuilding";
import type { BuildingRecord } from "./useBuilding";
import { useBuildingUndo, useStudioUndoKeys } from "./useStudioUndo";
import { useComments, useDesigns } from "./useCanvasData";
import { readIn } from "../studio/answerOrder";
import { useAptActions } from "./useAptActions";
import { marksOf } from "../studio/aptMarks";
import { useChat } from "./useChat";
import { useChatLock } from "./useChatLock";
import { useJobs } from "./useJobs";
import { useProject } from "./useProject";
import { useSheet } from "./useSheet";
import { useWallsCards, WallsCardView } from "./WallsCard";
import { useEditorDraft, useFurnishing } from "./editor/EditorLayer";
import { furnishingWords } from "../studio/editor/refurnish";
import { settingsNow } from "../studio/settings";
import { SettingsContext, undoSettings, useSettingsLoad } from "./useSettings";
import { onPartsChanged, partChipRemoved, partChips } from "../studio/registries";
import { PAGE_PARTS } from "../parts/index";
import { DocSheetContext, ResearchSheet } from "./ResearchSheet";
import type { DocOpen } from "../studio/documents";
// the four steps (T022, IN78, IN79, H288; studio/steps.ts)
import { endedWords, fillRunning, madeUpTo, runHeadline, sceneHidden, stepN, stepName, stepNameEn, structureNumbers, structureRunning } from "../studio/steps";
import { skipsOf } from "../building/outlineCheck";
import { precheck } from "../site/precheck";
import type { Step, StepFacts, View } from "../studio/steps";
// the ribbon: the steps as linked functions, the canvas as the design in use (IN83, H316)
import { canvasStep } from "../studio/ribbon";
import { applyTheme, keepTheme, readTheme } from "../studio/theme";
import type { Theme } from "../studio/theme";
import { SidePanel } from "@spatialtimber/ui";
import { PanelFoot } from "@spatialtimber/ui";
import { PANEL_APP, keepPanelOpen, panelOpenStored, panelWidth as sidePanelWidth, panelsAfter, panelsAtStart } from "../studio/panelFrame";
import { DesignBrief, briefPanelTitle } from "./DesignBrief";
import { SiteLayer, usePrefetch3d, useSiteView } from "../site/SiteLayer";
import { focusSearch } from "../site/searchBus";
import { citySiteOf } from "../site/apply";
import { useTalkRoom } from "./talkRoom";
import { TalkGrips, useTalkWindow } from "./TalkWindow";
import { useDoneCards } from "./useDoneCards";
import { requestReveal } from "../studio/reveal";
import { PipelineBar } from "./PipelineBar";
import { StepCard } from "./StepCard";
import { keptTip } from "../studio/floorKept";
import { usePipeline } from "./usePipeline";
// the one-button pipeline (T028, H341): settings plus status, one Run button
import { DEFAULT_PIPELINE, DONE_MS, PIPE, PIPE_NAME, PIPE_OF, PLACED_READING, pipeNameIn, floorFromKept, SCOPE_OF_PLACE, STEP_OF, changeKind, changedSince, decidedBy, decidedRecord, decidedWords, planRun, previewWords, placeLine, rankFloor, runButton, sameMix, seamOf, stepStates, willLine } from "../studio/pipeline";
import type { Again, Decided, PipeFacts, RunAfter, RunView, StepId, StopAfter } from "../studio/pipeline";
import { floorRows } from "../building/ranking";
import { TaskPill } from "./TaskPill";
import { StepNumbers, useStepSwitchesAndData } from "./StepPanel";
import { useLive } from "./useLive";
import { toolItems } from "../site/tools";
// the brief holds the building (IN88, H320): the Brief button, the Building tab as the building mode
import { briefClick, briefState, briefWords, changedVersion, needsOf, openingTab, programmeOk } from "../studio/briefButton";
// the building's layers on the plan, over every step (IN93, H328 package D)
import { LayerOverlay } from "./LayerOverlay";
import type { Layer } from "../studio/buildingLayers";
import type { BriefTab } from "../studio/briefButton";
import { BriefMark } from "./StepBar";
import { PerfPanel } from "./PerfPanel";
import { MAIN_NAMES, QUALITY_MEASURES, QUALITY_NAMES } from "../studio/perfPanel";
import { CHANGE_STEPS, applied, lockTargets, notApplied, runChange, setChangeHost, settingsAfter } from "../studio/changeCommands";
import type { ChangeActions } from "../studio/changeCommands";
import { LIMITS } from "./MixTab";
import { DONE, briefSectionOf, keepResults, levelFactor, notDone, onUiCards, runCommands, screenMeasures, sentRange } from "../studio/uiCommands";
import type { Screen, UiActions } from "../studio/uiCommands";
import { LEVEL_NAME, levelPxPerM, pxPerM, zoomAt } from "../studio/canvasNav";
import { cellPx, detailOf } from "../studio/canvasDraw";
import { keysIn } from "../studio/perfRange";
import { indicesOf } from "../studio/perfBrush";
import { setStructure, structureNow } from "../parts/structureLayer";
import { brushRange, clearBrush, closeOverlay, overlayLineNow, pickMeasure } from "./usePerfOverlay";
import { hideCompliance, newestCard, setComplyHost, showCompliance, shownNow } from "./useComplyOverlay";
import type { IndicatorFacts } from "../studio/perfPanel";
import { floorOutOfDate, upToDateOf } from "../studio/perfKnown";
import type { PerfAnswer } from "../studio/perf";
// the tree of variants in place of the plan (H278, IN76 3b)
import { TreeView } from "./TreeView";
import { VariantPreview } from "./VariantPreview";
import { useTree } from "./useTree";
import { columnOf } from "../studio/tree";
import { nowWords, useRun } from "./useRun";
// what the canvas shows while a step of a Run works (T028, H352)
import { TICK_MS, aptWait, apartmentsStage, floorStage, herDuringFloor, scoreCount, wallsStage, withDesigning, withElapsed } from "../studio/runStage";
import type { FillProgress } from "../studio/runStage";
// H371 (the architect's pick C): the canvas flips through the options as they are scored, then rests on the best
import { FLIP_MS, IDLE_FLIPS, REST_MS, bestWhy, flipTag, leaderNext, nextFlip, scoredWords } from "../studio/scoringLive";
import type { RunNow } from "./useRun";
import type { ChosenSubdivision, OptionRef } from "../building/subdivision";
import type { AptDesigns } from "../studio/contract";
// Options, the second panel on the right (the project lead, 2026-12-16; before: over the plan, IN83, H316)
import { DensitySwitch, OptionsPanel, PlanPreviewLayer, PreviewMarkLayer } from "./OptionsPanel";
import type { Density, OptPick } from "./OptionsPanel";
import { useArchiveFoot, useArchiveStatus } from "./ArchiveAdd";
import type { ArchiveFootOf } from "./ArchiveAdd";
import { aptHistory, aptRows, generatedRows, lineageOf, optionChips, optionCount, subjectOf, treeFloorRows } from "../studio/options";
import { isPlaced } from "../design/model";
import { cardPlanOf } from "../studio/cardPlan";
import { floorStackOffset } from "../building/her";
import { useFloorView } from "./useFloorView";
import { FloorCut, FloorPicker } from "./FloorPicker";
import { ROLL_MS, floorForSelection, floorKey, shiftView } from "../studio/floorView";
import type { FloorShown } from "../studio/floorView";
import { typeColour } from "../studio/settings";
import { leaveReleases } from "../studio/buildingLayers";
import { REQUEST_ON } from "../studio/requests";
import { useAutoFit, useCanvasNav } from "./useCanvasNav";
import { fitBoxOf } from "./fit";
import { canvasHost, talkTopNow } from "./canvasHost";
import { askStorey, storeyShown, storeysTaken } from "../site/storeyAsk";
import { startOverAsk } from "../studio/startOver";
import { LocksDialog, useLocksAsk } from "./LocksDialog";
import { saidError } from "../texts/server";
import type { LocksNow } from "./LocksDialog";
import { textsIn, useTexts } from "@spatialtimber/ui";
import { FRAME } from "../texts/frame";
import { useServerTexts } from "../texts/server";
import { CANVAS } from "../texts/canvas";
import { STEPS as STEPS_T } from "../texts/steps";
import { textsIn as stepTextsIn } from "@spatialtimber/ui/lang";
import type { Lang, Texts } from "@spatialtimber/ui/lang";
import { OPTIONS } from "../texts/options";
import { PERF } from "../texts/performance";
import { CHAT } from "../texts/chat";
import { JOBS } from "../texts/jobs";
import "../styles/canvas3.css";

/** The design report (report/ReportView.tsx), loaded when its view is first opened: the page's first load stays as it was. */
const ReportView = lazy(() => import("../report/ReportView"));

/** The words of the order a run to the end took its option from: the rank of H274, else the generator's order. They
 *  go into the project's record (`chosenBy`), which is written in English whatever language the page shows. */
const firstWords = (ranking: string): string => (ranking === "ranked" || ranking === "best" ? "the first of the rank (furnishable, shape, structure)" : ranking === "failed" ? "the first in the generator's order (the ranking failed)" : "the first in the generator's order");   // not-text: the record's words

/** `onRestart` (ui/Root.tsx): mount the studio anew, for Start over. */
export function App({ onRestart }: { onRestart?: () => void } = {}) {
  const p = useProject();
  const tFrame = useTexts(FRAME);      // the frame's texts (texts/frame.ts)
  useServerTexts();                    // the pool's German names in "decided by" (studio/pipeline.ts) come with the server's tables
  const tCanvas = useTexts(CANVAS);    // the canvas's texts (texts/canvas.ts)
  const tSteps = useTexts(STEPS_T);    // the step cards' and the run's texts (texts/steps.ts)
  const tOpt = useTexts(OPTIONS);      // the Options panel's texts (texts/options.ts)
  const tPerf = useTexts(PERF);        // the Performance panel's name (texts/performance.ts)
  const tJobs = useTexts(JOBS);        // the Tasks' name, for the bar that holds them alone while the chat is locked
  const tChat = useTexts(CHAT);        // what the studio agent's commands and change cards answer (texts/chat.ts)
  const opened = p.opened;
  // Start over (ui's template, 2026-12-13): the building's waiting change saved first, then the project closed (the
  // browser forgets it, the folder stays as it is) and the page mounted anew by the root: the opening state of a first
  // visit. A change the server did not take keeps the page as it is (nothing is lost without a word).
  // A project with a kept start (the server's `start_state`, the fair's Start projects) is made empty again instead: the
  // next visitor's project, from that start, opens when the page mounts anew; the old one stays saved, off the list.
  const { flushBuilding, closeProject, startAgain, say } = p;
  const empties = !!opened?.canStartOver;
  const startOver = useCallback(() => {
    if (empties) {
      startAgain().then(() => onRestart?.(), (e) => say(tFrame.startOverFailed(saidError(e)), true));
      return;
    }
    void flushBuilding().then((saved) => {
      if (!saved) {
        say(tFrame.startOverNotSaved, true);
        return;
      }
      closeProject();
      onRestart?.();
    });
  }, [empties, startAgain, flushBuilding, closeProject, say, onRestart, tFrame]);
  const folder = opened?.folder ?? null;
  const [ws, dispatch] = useReducer(stageReducer, initialWorkspace);
  const design = ws.stage === "design" && !!opened;
  const [choosing, setChoosing] = useState(false);
  // the version of the building shown and how it may change (AP18); fixed (and while choosing) every edit is ignored
  // H300 (R36, R35): always the building in use; in Building and Floor it can be changed, and a change empties the steps
  // after it (studio/chain.ts)
  // IN93 (H328): the building is edited in its layers over every step, so it is never shown fixed (a change of the
  // supports keeps the design, IN94; an outline or core change starts a new version as before)
  const shown = opened ? shownInUse(false, { building: opened.buildingInUse, subdivision: opened.current }, opened.buildings) : null;
  // the layer open on the plan (Outline, Cores, Supports), null for none
  const [layer, setLayer] = useState<Layer | null>(null);
  // R25 (H284): the plan stays still across the steps: the camera follows the plan's box (ui/useStillView.ts)
  const midRef = useRef<HTMLDivElement>(null);
  const outlineSid = useOutlineSid();
  // H308: every change of the building is a step of the studio's one undo (ui/useStudioUndo.ts, studio/undo.ts)
  const recordRef = useRef<BuildingRecord | null>(null);
  // H341: the pipeline's settings, stored with the project; Floor's shares order the options of a Generate
  const [critStamp, setCritStamp] = useState("");
  const pipe = usePipeline(folder, critStamp, p.say);
  // a change of the building that would remove the locks of the design in use is asked about first (ui/LocksDialog.tsx)
  const locksNow = useRef<LocksNow>({ key: "", leaves: false, marks: () => ({}) });
  const locksAsk = useLocksAsk(() => locksNow.current);
  const b = useBuilding({ mayChange: locksAsk.mayChange, locked: !!opened && (!shown?.edit || choosing), active: !design && !outlineSid[0] && !layer, onChange: (x) => p.saveBuilding(x, saveTarget(shown)), say: p.say, folder, onRecord: (x, y) => recordRef.current?.(x, y), shares: pipe.settings.floor.mix, sameFloors: pipe.settings.floor.sameFloors, keptHold: !pipe.loaded });
  useStillView(midRef, b.transform, b.setTransform);
  // Q1 (T033, the architect: "the outline cannot be released"): leaving a layer clears the building's selection on the plan
  const layerWas = useRef<Layer | null>(null);
  const clearBuildingSelection = b.clearSelection;
  useEffect(() => {
    const was = layerWas.current;
    layerWas.current = layer;
    if (leaveReleases({ was: !!was, now: !!layer, q1: REQUEST_ON.q1 })) clearBuildingSelection();
  }, [layer, clearBuildingSelection]);
  const [dialog, setDialog] = useState<"new" | "open" | null>(null);
  const openNew = useCallback(() => setDialog("new"), []);   // stable for the memoized Header
  const openOpen = useCallback(() => setDialog("open"), []);
  const [toastOn, setToastOn] = useState(false);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [attached, setAttached] = useState<ReadonlySet<string>>(new Set());
  const [candidates, setCandidates] = useState<Record<string, string>>({});
  // the plan a sheet opens at, when it is opened from an apartment's list of designs (AP20)
  const [sheetFocus, setSheetFocus] = useState<{ proposal: string; n: number } | null>(null);
  // the document open in the research sheet (AP69, H167): over the plan and over the design sheet, which stays
  const [docOpen, setDocOpen] = useState<DocOpen | null>(null);
  const closeDoc = useCallback(() => setDocOpen(null), []);
  // the design previewed on the canvas (it counts in the design performance in place of the accepted one; H085)
  const [preview, setPreview] = useState<Preview>(null);
  // the canvas registers how to store its still open comment; the chat calls it when the architect sends (studio/sendDraft.ts)
  const openComment = useRef<StoreOpen | null>(null);
  const storeOpenComment = useMemo(() => storeThrough(openComment), []);
  // the chat line open upward, and the design performance open in the list
  const [talkOpen, setTalkOpen] = useState(false);
  // Options (the project lead, 2026-12-16): the option picked in the panel (a click; only Apply makes it the design) and
  // the one pointed at. The canvas previews `optPick`: the one pointed at, else the pick
  const [optPicked, setOptPicked] = useState<OptPick | null>(null);
  const [optHover, setOptHover] = useState<OptPick | null>(null);
  const optPick = optHover ?? optPicked;
  const [optNote, setOptNote] = useState<string | null>(null);
  const [optDensity, setOptDensity] = useState<Density>("table");
  const [perfOpen, setPerfOpen] = useState(true);
  // the measures' answer as it arrives (the indicators read the Check's counts from it)
  const [perfAnswer, setPerfAnswer] = useState<PerfAnswer | null>(null);
  // the Tasks alone in the bar while the chat is locked, folded to their header line at first; in the open chat window
  // they stand beside the chat, and the window keeps their fold (ui/TalkWindow.tsx)
  const [tasksOpen, setTasksOpen] = useState(false);

  // a project opened or made: the stage of its current subdivision, and the building of the version shown
  const projectKey = opened ? `${opened.folder}|${opened.project.id}` : "";
  useVersionSync(b, projectKey, shown, opened?.buildings ?? [], p.created);
  useStudioUndoKeys(p.say, projectKey);
  useEffect(() => {
    if (!opened) return;
    dispatch({ type: "opened", current: opened.current });
    setLayer(null);
    setExcluded(new Set());
    setAttached(new Set());
    setDocOpen(null);
    // only when another project is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey]);
  // H300 (R35, R44): a change of the building left no subdivision in use: the page leaves it too (nothing of it is drawn)
  useEffect(() => {
    if (opened && !opened.current && ws.current) dispatch({ type: "cleared" });
  }, [opened, ws.current]);
  // IN94 (H328): a change of the supports made another subdivision the one in use (derived from it): the page follows,
  // and stays in the stage it was in (Floor keeps her canvas)
  const stageRef = useRef(ws.stage);
  stageRef.current = ws.stage;
  useEffect(() => {
    if (!opened?.current || !ws.current || opened.current === ws.current) return;
    const building = stageRef.current === "building";
    dispatch({ type: "open", id: opened.current });
    if (building) dispatch({ type: "step", building: true, changing: true });
    // only when the server's subdivision in use changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened?.current]);

  useEffect(() => {
    if (!p.toast) return;
    setToastOn(true);
    const t = setTimeout(() => setToastOn(false), p.toast.err ? 6000 : 2600);
    return () => clearTimeout(t);
  }, [p.toast]);

  // the current subdivision: its designs, comments and steps' answers are read in every step (the step bar counts them)
  const cur = opened ? ws.current : null;
  const chat = useChat(folder, p.say);
  // the chat's lock (a PIN set on the server): while locked nothing of the chat is on the canvas (ui/useChatLock.ts)
  const chatLock = useChatLock(p.say);
  // the settings of the studio (AP31 layer 1, H087): loaded once, again when the chat's poll brings another revision
  const { settings, reload: reloadSettings } = useSettingsLoad(chat.chat?.settings_rev ?? null);
  const designs = useDesigns(folder, cur, p.say);
  const comments = useComments(folder, cur, p.say);
  // a task that ends leaves its message in the chat (the line at the foot says it only while the chat is locked)
  const done = useDoneCards(folder, talkOpen && chatLock.shown);
  const onEnded = useCallback(
    (ended: JobView[]) => {
      void designs.reload();
      void comments.reload();
      void p.refresh();
      void done.add(ended);
      const ids = ended.filter((j) => j.state === "done").map((j) => j.id);
      if (ids.length && !chatLock.shown) p.say(textsIn(CHAT).jobsDone(ids, settingsNow().names.sheet));
      void chat.reload();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [designs.reload, comments.reload, p.refresh, p.say, chat.reload, done.add, chatLock.shown],
  );
  const jobs = useJobs(folder, p.say, onEnded);
  // Undo of a change of the settings under a reply (EXTEND.md 1.5): a new change; the page and the chat read them again
  const undoSetting = useCallback(
    async (id: string) => {
      try {
        await undoSettings(id);
      } catch (e) {
        p.say(e instanceof Error ? e.message : String(e), true);
      }
      await reloadSettings();
      await chat.reload();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reloadSettings, chat.reload, p.say],
  );
  const sheetJob = jobs.jobs.find((j) => j.id === ws.sheet) ?? null;
  const sh = useSheet(folder, ws.sheet, sheetJob?.state ?? null, p.say);
  // ── the steps as functions (IN83, H316): no step is a view. The building is open to set up only while the brief is
  // open on its Building tab (IN88, H320; or while no floor plan is in use); otherwise the canvas shows the design in use
  // as far as it exists (studio/ribbon.ts `canvasStep`). The links of the ribbon are kept per project in this browser.
  // 2026-12-15 (the panels' proposal C): the brief has no tabs; `briefTab` is the section the page asks for, opened and
  // brought into view each time it is asked (`briefAsk`)
  const [briefTab, setBriefTabState] = useState<BriefTab>("mix");
  const [briefAsk, setBriefAsk] = useState(0);
  // the last section other than Building: building mode goes back to it (a run, Esc, "Show the design")
  const lastTab = useRef<BriefTab | null>(null);
  const setBriefTab = (t: BriefTab) => {
    if (t !== "building") lastTab.current = t;
    setBriefTabState(t);
    setBriefAsk((n) => n + 1);
  };
  const [briefPulse, setBriefPulse] = useState(0);
  // H341: the step whose settings card is open, and where the next press of Run stops
  const [cardOpen, setCardOpen] = useState<StepId | null>(null);
  const [stopAfter, setStopAfter] = useState<StopAfter>("end");
  // "Run again from" (2026-12-17): a current step the next press makes again, with the steps after it
  const [again, setAgain] = useState<Again>(null);
  // H341 (IN106 (4)): the links of IN83 and the per-group buttons go; one Run button runs to the end
  // what the canvas shows (IN79 6B): the plan, the 3D scene or the tree of variants, switched at the step bar's end
  // (the plan or the tree here; 3D is the switch of the site scene, H286, held here so the scene stays mounted over the
  // plan area across the steps once it was asked for)
  const [view, setView] = useState<"plan" | "variants" | "report">("plan");
  useEffect(() => setView("plan"), [projectKey]);
  // the theme (IN79): dark by default, light the alternative, kept in this browser
  const [theme, setThemeState] = useState<Theme>(() => readTheme());
  // the shared header's light-or-dark button (request Q4) sets `data-theme` on <html> itself: the studio follows it (D3
  // round 1: the sun button is the one theme switch; the Settings menu that held a second one is gone)
  useEffect(() => {
    const el = document.documentElement;
    const o = new MutationObserver(() => {
      const t: Theme = el.getAttribute("data-theme") === "light" ? "light" : "dark";
      setThemeState((was) => {
        if (was !== t) {
          applyTheme(t);
          keepTheme(t);
        }
        return t;
      });
    });
    o.observe(el, { attributes: true, attributeFilter: ["data-theme"] });
    return () => o.disconnect();
  }, []);
  // the site in 3D (H286), its switch held by the page: a new project with nothing drawn starts in 3D
  // the chat line's height for what stands above it at the foot of the plan (R42, H302)
  const talkRoom = useTalkRoom();
  const talkWin = useTalkWindow(talkOpen && chatLock.shown);
  const talkWinRef = talkWin.ref;
  const talkRef = useCallback((el: HTMLElement | null) => {
    talkRoom(el);
    talkWinRef(el);
  }, [talkRoom, talkWinRef]);
  const siteView = useSiteView(opened ? `${opened.folder}|${shown?.version ?? ""}` : "", !!opened && !b.locked && !b.building.site && !opened.buildings.some((x) => x.fixed || !!x.building?.site));
  // H370: the 3D view's code, the site model and the streamed city's index fetched while the page is idle after a project
  // opened, so "Pick another building" finds them at once (site/SiteLayer.tsx prefetch3d)
  usePrefetch3d(!!opened, b.building.site?.id ?? null);
  // the panels that stay (IN79): the Design Brief on the left, on the right the Options (folded at first, never opened
  // by the page) and the Performance (ui's SidePanel in a row of ui's st-frame, ui 920fff2: it keeps each panel's width).
  // Their open states are held here: the Brief button opens a folded brief, and opening one right panel folds the other
  // unless the brief is folded (studio/panelFrame.ts `panelsAfter`)
  const [panels, setPanels] = useState(() => panelsAtStart({ brief: panelOpenStored("left"), options: panelOpenStored("right2", false), performance: panelOpenStored("right") }));
  const briefOpen = panels.brief;
  const setBriefOpen = (open: boolean) => setPanels((x) => panelsAfter(x, "brief", open));
  const [panelW] = useState(() => { const vw = typeof window === "undefined" ? 1440 : window.innerWidth; return { left: sidePanelWidth("left", vw), right: sidePanelWidth("right", vw), options: sidePanelWidth("right2", vw) }; });
  // a panel the rule folded is kept folded where ui keeps the panels, so a reload shows them as they were left
  useEffect(() => {
    keepPanelOpen("left", panels.brief, panelW.left);
    keepPanelOpen("right2", panels.options, panelW.options);
    keepPanelOpen("right", panels.performance, panelW.right);
  }, [panels, panelW]);
  // IN93 (H328): opening the Building tab changes nothing on the canvas (no building mode, IN88's goes); the building
  // is edited in its layers (ui/LayerOverlay.tsx) over whatever step the canvas shows
  const expandBrief = () => setBriefOpen(true);
  const openBuildingTab = () => {
    setBriefTab("building");
    expandBrief();
  };
  // a run, the walls' view: the layer open on the plan closes (the canvas shows what the run makes)
  const leaveBuilding = () => setLayer(null);
  // the Brief button: a folded brief opens on its Building tab; an open one switches to it and pulses
  const onBrief = () => {
    const c = briefClick(briefOpen);
    setBriefTab(c.tab);
    if (c.expand) expandBrief();
    if (c.pulse) setBriefPulse((n) => n + 1);
  };
  // a project opens on Building while it has no floor plan yet (a new project starts there), else on Programme
  useEffect(() => {
    if (!opened) return;
    const t = openingTab(opened.subdivisions.length);
    lastTab.current = null;
    setBriefTabState(t);
    if (t === "building") expandBrief();
    // only when another project is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey]);
  // the brief, always there in its panel: criteria, goals, strategies, measures (and the apartment mix, H288)
  const knowledge = useBrief(folder, !!opened, chat.running, p.say, "criteria");
  // a change of the brief (the criteria) reads the archive's readiness again (H341, IN108)
  useEffect(() => setCritStamp(knowledge.view?.stamp ?? ""), [knowledge.view?.stamp]);
  // and reads the designs again: the server judges every interior in use by the criteria as they stand (the marks of
  // the apartments that do not comply), so a changed criterion shows on the plan at once, not only after the next run
  const critSeen = useRef<string | null>(null);
  useEffect(() => {
    const s = knowledge.view?.stamp ?? "";
    if (!s) return;
    if (critSeen.current !== null && critSeen.current !== s) void designs.reload();
    critSeen.current = s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knowledge.view?.stamp]);
  // changes whenever a design is accepted, added or replaced: the Numbers are computed again for it
  const designsStamp = useMemo(() => JSON.stringify(Object.entries(designs.map).map(([a, d]) => [a, d.accepted, d.proposals?.length ?? 0, d.designs?.length ?? 0, d.lock?.locked ?? null, d.taken_out ?? null])), [designs.map]);
  // The architect's plan in the editor (EDITOR.md 3.6): the Numbers count it for its apartment, marked draft, after each check
  const editorDraft = useEditorDraft();
  // IN82 part 4 (H310): the apartments the Furnisher works on after an edit, said in the step band and the task pill
  const furnishing = useFurnishing();

  const aptIds = useMemo(() => (opened?.subdivision?.apartments ?? []).map((a) => a.id), [opened?.subdivision]);
  const inUse = useMemo(() => new Set(aptIds.filter((a) => !!designs.map[a]?.accepted)), [aptIds, designs.map]);
  // 2026-12-20: those of them whose interior in use does not comply (the run places the nearest one where none complies)
  const notOk = useMemo(() => notComplying(aptIds, designs.map), [aptIds, designs.map]);
  // H372: the read of the designs asked for when a fill ended; until it is in, the designs held are the ones from before
  // the fill (the architect's "0 of 12 placed" while Walls started): Apartments says it reads them, and a run waits for them
  const fillRead = useRef(0);
  const steps = useStepSwitchesAndData(cur ? folder : null, cur, designsStamp, () => {
    void designs.reload();
    fillRead.current = designs.asked();
    void p.refresh();
    void jobs.reload();
  });
  const designsIn = readIn(fillRead.current, designs.settled);
  // the run shown while it runs (R10, H280; ui/useLive.ts): the interiors placed so far, the load, the chat line's words
  const inUseMap = useMemo(() => Object.fromEntries(aptIds.flatMap((a) => (designs.map[a]?.accepted ? [[a, designs.map[a].accepted as string]] : []))), [aptIds, designs.map]);
  const live = useLive(cur ? folder : null, cur, steps.ctl.data, steps.ctl.waiting, inUseMap, undefined, !designsIn);
  const facts: StepFacts = {
    hasSubdivision: !!opened?.current,
    apartments: aptIds.length,
    withDesign: inUse.size,
    filled: !!steps.ctl.data.fill.run,
    structureCurrent: steps.ctl.data.structure.current,
  };
  const made = madeUpTo(facts);
  const step: Step = canvasStep({ buildingOpen: false, hasSubdivision: !!opened?.current, interiors: inUse.size > 0 || facts.filled, structureCurrent: facts.structureCurrent });
  // the stage follows the step: Building and Floor her canvas (open for a change: the first change starts a new
  // version, AP18), Apartments and Walls the design
  useEffect(() => {
    if (!opened) return;
    const n = stepN(step);
    dispatch({ type: "step", building: n <= 1, changing: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, projectKey]);

  // H371: the rest on the best once every score is in (Floor waits for it before it takes the first): its key, why,
  // and whether it is over (a timer ends it, so the run's wait sees the change)
  const [rest, setRest] = useState<{ keys: readonly string[]; key: string; why: string; over: boolean } | null>(null);
  const resting = !!rest && !rest.over;
  // the rest is owed from the render in which every score is in until it is over (set later in this render, read by
  // the run's waits through RunNow.ranking's getter: no poll can slip between the last score and the rest's start)
  const restOwedRef = useRef(false);
  // the rest of this scoring, kept until the run leaves Floor (after the rest Floor takes the best: its words stay)
  const restHere = rest && rest.key && b.live && rest.keys === b.live.keys ? rest : null;

  // what runs now: the generator's worker on the page, a fill or a structure run on the server
  const d = steps.ctl.data;
  const fillOn = fillRunning(d.fillState) || steps.ctl.busy === "fill" || !!steps.ctl.waiting.fill;
  const structOn = structureRunning(d.structureState) || steps.ctl.busy === "structure" || !!steps.ctl.waiting.structure;
  // H334: while a fill or a structure run works or its lines play, the plan shows the design canvas that draws it, in
  // Floor too (a first fill starts there, with nothing in use yet; studio/still.ts `runOnPlan`)
  const runShown = runOnPlan({ subdivision: !!opened?.subdivision, fill: fillOn, structure: structOn, playing: !!live });
  const frac = (s: { done?: number | null; total?: number | null }) => (s.total && s.total > 0 ? (s.done ?? 0) / s.total : null);
  const runOf = (s: Step): { step: Step; fraction: number | null } => ({
    step: s,
    fraction: s === "apartments" ? (b.solving ? b.progress?.fraction ?? 0 : null) : s === "interiors" ? frac(d.fillState) : s === "structure" ? frac(d.structureState) : null,
  });

  // the page's state for a run (read at every wait), and the steps it makes
  const genWords = b.solving
    ? tSteps.genNow(b.progress?.stage, Math.round((b.progress?.fraction ?? 0) * 100))
    : b.ranking === "scoring" || b.ranking === "structure"
      ? tSteps.rankingNow(b.options.length, b.ranking === "structure")
      : choosing
        ? tSteps.takingFirstOption
        : null;
  const nowRef = useRef<RunNow | null>(null);
  // 2026-12-15: the steps skipped on this outline (Floor: not a rectangle; Walls: too large for the structure model)
  const stepSkip = skipsOf(b.prepared.contours, b.prepared.activeCores, precheck.on);
  const rankingBase = b.ranking === "scoring" || b.ranking === "structure" || (b.ranking === "best" && !sameMix(pipe.settings.floor.mix, DEFAULT_PIPELINE.floor.mix)) || resting;
  nowRef.current = {
    blockers: b.blockers,
    genEnd: b.genEnd,
    // H341: the server's "best is certain" holds for its own weights; other shares wait for every score
    get ranking() {
      return rankingBase || restOwedRef.current;
    },
    genWords,
    stepsKey: steps.ctl.key,
    openKey: openKeyOf(folder, ws.current, opened?.current),
    apartments: aptIds.length,
    withDesign: inUse.size,
    fillState: d.fillState,
    fill: d.fill,
    structureState: d.structureState,
    structure: d.structure,
    waiting: steps.ctl.waiting,
    liveWords: live?.words ?? null,
    liveSource: live?.source ?? null,
    hasFloor: !!opened?.current,
    place: SCOPE_OF_PLACE[pipe.settings.apartments.place],
    designsRead: designsIn,
    skip: stepSkip,
  };
  const pipeRef = useRef(pipe);
  pipeRef.current = pipe;
  const [floorDecided, setFloorDecided] = useState<Decided | null>(null);      // the record, worded where it is shown
  const latest = useRef({ b, shown, opened });
  latest.current = { b, shown, opened };
  const ctlRef = useRef(steps.ctl);
  ctlRef.current = steps.ctl;
  const run = useRun({
    now: () => nowRef.current!,
    // a run closes the building: the canvas shows what the run makes (the design in use)
    show: leaveBuilding,
    generate: () => latest.current.b.generate(),
    cancelGenerate: () => latest.current.b.cancelGenerate(),
    chooseFirst: async () => {
      const x = latest.current.b;
      const opt = x.options[0];
      const tRun = stepTextsIn(STEPS_T);      // the run's words in the language shown when the step ends
      if (!opt) return { ok: false, words: tRun.noOption };
      // H342, the one lock rule: the ranking puts the floor plans that keep every locked apartment first; when the first
      // does not keep them, none of them does and Floor stops
      const lk = x.scores.get(opt.key)?.locks;
      if (lk && !lk.kept) return { ok: false, words: tRun.noneKeepsLocked(x.options.length, lk.missing) };
      x.setOptionIndex(0);
      const how = firstWords(x.ranking);
      const sh = pipeRef.current.settings.floor.mix;
      const rk = rankFloor(floorRows(x.options, x.scores), sh);
      const dec = decidedBy(rk.points, rk.order);
      const id = await chooseOption(opt, `Run: the floor plan with the most points (${how})`);   // not-text: the record's words (`chosenBy`)
      if (id) {
        setFloorDecided(decidedRecord(dec));
        void pipeRef.current.floorMade({ subdivision: id, building: latest.current.opened?.buildingInUse ?? undefined, mix: sh, sameFloors: isSameFloorsKey(opt.key), criteria: pipeRef.current.ready?.key ?? null, by: "run", of: x.options.length, decided: decidedRecord(dec) });      // the record holds no words (the id, the lead, the floor plan led over)
      }
      return id ? { ok: true, id, words: tRun.takenFirst(id, opt.key, x.options.length, dec?.words ?? null) } : { ok: false, words: tRun.notTaken(opt.key) };
    },
    // H341: every start of the bar carries the pipeline's settings and "by Run"; Walls its tolerance
    fill: (scope) => ctlRef.current.fill(scope, { pipeline: pipeRef.current.settings, by_run: true }),
    find: () => ctlRef.current.runStructure({ pipeline: pipeRef.current.settings, by_run: true, tolerance: pipeRef.current.settings.walls.tolerance }),
  });
  // a run's ending belongs to the project it ran in: another project opened starts without it (found on the served machine, 2026-12-10)
  const clearRun = run.clear;
  useEffect(() => { clearRun(); }, [projectKey, clearRun]);
  const runStep: Step | null = run.run ? run.run.steps[run.run.at] : null;
  const running = runStep ? runOf(runStep) : b.solving ? runOf("apartments") : fillOn ? runOf("interiors") : structOn ? runOf("structure") : null;
  // R22 (H288): editing in any step; the steps after an edit turn outdated and run again when pressed: the walls once the
  // interiors changed since the structure run; the apartments once an edit of the outlines made this subdivision (it
  // came from another) and some of its apartments have no interior yet
  const curRef = opened?.current ? opened.subdivisions.find((x) => x.id === opened.current) : undefined;
  // H296: the outlines moved in Floor (a double click on an apartment; studio/outlines.ts, ui/useOutlineEdit.ts); after
  // such an edit the interiors stay outdated until a fill on the new subdivision, the walls when the old one had them
  const outline = useOutlineEdit({
    state: outlineSid, folder, current: opened?.current ?? null, from: curRef?.from ?? null, sub: opened?.subdivision ?? null,
    types: b.building.types, points: b.building.shapes.flatMap((x) => x.points), step, plan: view === "plan" && siteView.want !== "3d",
    herOn: !design && !runShown, running: !!running, shownKey: b.browsing?.key ?? null, inUseKey: curRef?.key ?? null, optionIndex: b.optionIndex, layerOpen: !!layer, say: p.say,
  });
  const staleSteps: Partial<Record<Step, boolean>> = staleOf({
    takenOut: aptIds.filter((a) => !!designs.map[a]?.taken_out && !designs.map[a]?.accepted).length,
    edited: !!curRef?.from && !curRef?.supports_of, apartments: aptIds.length, inUse: inUse.size, filled: !!d.fill.run,
    structureRun: !!d.structure.run, structureCurrent: d.structure.current, parentStructure: outline.parentStructure, made,
  });
  // IN82 part 3 (H306): the steps done and up to date, whose numbers the panels may show; Floor is out of date once the
  // building changed after the subdivision in use was made (studio/perfKnown.ts, the reading of H300's chain)
  const upToDate = upToDateOf(made, { ...staleSteps, apartments: !!opened && floorOutOfDate(opened.buildings, opened.subdivisions, opened.current, opened.buildingInUse) });
  const stopRun = () => {
    if (run.run) run.stop();
    else if (b.solving) b.cancelGenerate();
    else if (running) p.say(stepTextsIn(STEPS_T).runsOnServer(running.step === "interiors"));
  };
  // the chat line's words: the run's, else what runs on its own, else the last run's
  const runningWords = running && !run.run ? tSteps.stepNow(stepName(running.step), nowWords(running.step, nowRef.current) ?? tSteps.runningWord) : null;
  // after a stop the run's line stays in front while the server goes on with its fill or structure run
  const stoppedLine = !run.run && run.outcome?.kind === "stopped" ? run.line : null;      // the line of a run you stopped (ui/useRun.ts sets both together)
  const status = run.run ? liveRunLine() : runningWords ? (stoppedLine ? tSteps.stillOnServer(stoppedLine, runningWords) : runningWords) : run.line;
  function liveRunLine(): string | null {
    if (!run.run) return null;
    const words = nowWords(run.run.steps[run.run.at], nowRef.current!);
    const parts = run.run.steps.map((s, i) => {
      const e = run.ended.find((x) => x.step === s);
      if (e) return endedWords(e);
      if (i === run.run!.at) return tSteps.stepNow(stepName(s), words ?? tSteps.starting);
      return tSteps.stepWaits(stepName(s));
    });
    return run.run.steps.length === 1 && run.run.arrive === run.run.steps[0] ? parts[0] : tSteps.runTo(stepName(run.run.arrive), parts.join(" · "));
  }

  // a turn ended: its proposals, the comments it was sent with, a changed brief
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !chat.running) {
      void jobs.reload();
      void comments.reload();
      void knowledge.reload();
    }
    if (chat.running) setTalkOpen(true);
    wasRunning.current = chat.running;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.running]);
  // new turns can carry new proposals
  const nTurns = chat.chat?.turns.length ?? 0;
  useEffect(() => {
    void jobs.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nTurns]);

  const openSheet = (id: string | null) => {
    dispatch({ type: "sheet", job: id });
    setCandidates({});
    setSheetFocus(null);
  };
  const openDesign = (job: string, proposal: string) => {
    openSheet(job);
    setCandidates({ [proposal.split("/")[1]]: proposal });
    setSheetFocus((f) => ({ proposal, n: (f?.n ?? 0) + 1 }));
  };

  // ── the context of the next message ──
  // the chips of the studio's parts (EXTEND.md 3.4, E0; src/parts/index.ts), made again when a part says so
  const [partsRev, setPartsRev] = useState(0);
  useEffect(() => onPartsChanged(() => setPartsRev((r) => r + 1)), []);
  const chipList = useMemo(
    () =>
      makeChips(
        { selection: ws.selection, sheet: ws.sheet, comments: comments.all, excluded, attached, parts: partChips(PAGE_PARTS, { subdivision: ws.current, selection: ws.selection }, excluded), step: opened ? stepNameEn(step) : null, subdivision: ws.current },
        settings.names,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attached, comments.all, excluded, ws.selection, ws.sheet, ws.current, settings.names, partsRev, step, !!opened],
  );
  const inContext = useMemo(() => new Set(chipList.filter((c) => c.kind === "comment").map((c) => (c as Extract<Chip, { kind: "comment" }>).comment)), [chipList]);
  const onRemoveChip = (c: Chip) => {
    if (c.kind === "part") partChipRemoved(PAGE_PARTS, c);
    const next = removeChip(c, { selection: ws.selection, excluded, attached });
    if (next.selection !== ws.selection) dispatch({ type: "select", selection: next.selection });
    setExcluded(next.excluded);
    setAttached(next.attached);
  };
  const onAttach = (id: string) => {
    setAttached((a) => new Set([...a, id]));
    setExcluded((e) => {
      const n = new Set(e);
      n.delete(`comment:${id}`);
      return n;
    });
  };

  // lines the studio agent changed: while it works, else in its last answer
  const touched = useMemo(() => {
    const st = chat.chat;
    const list = st?.live?.changes ?? [...(st?.turns ?? [])].reverse().find((t) => t.state !== "new-conversation")?.changes ?? [];
    return new Set(list.map((c) => changeKey(c.file, c.id)));
  }, [chat.chat]);

  // ── choosing and opening subdivisions (step 2's list, a run to the end) ──
  /** Takes an option of the last generation as a subdivision of the version shown and stays on step 2; `by` says how it
   *  was chosen, in the record (`chosenBy`). The new subdivision's id, or null (the toast says why). */
  const chooseOption = async (opt: OptionRef, by?: string): Promise<string | null> => {
    const { b: x, shown: sh0, opened: o } = latest.current;
    if (!x.catalog || !o || !sh0) return null;
    const ch = choose(x.catalog, opt, p.info?.vendor.commit ?? null);
    if (!ch) return null;
    // the option's place in the list it was chosen from: the tree of variants names the subdivision by it (H278)
    const at = x.options.indexOf(opt);
    const option = at >= 0 ? { n: at + 1, of: x.options.length } : undefined;
    const rec: ChosenSubdivision & { chosenBy?: string; option?: { n: number; of: number } } = { ...ch, ...(by ? { chosenBy: by } : {}), ...(option ? { option } : {}) };
    setChoosing(true);
    try {
      const id = await p.choose(rec, exportDocOf(x.building, ch), idMap(apartmentsOf(ch)), sh0);
      dispatch({ type: "chosen", id, stay: true });
      // its step-2 scores kept with the variant (H294; studio/variantRecord.ts)
      const sc = subdivisionScores(x.scores.get(opt.key), x.options.length);
      if (sc) void call("variant_record", { folder: o.folder, id, scores: sc }).catch(() => undefined);
      return id;
    } catch (e) {
      p.say(e instanceof Error ? e.message : String(e), true);
      return null;
    } finally {
      setChoosing(false);
    }
  };
  recordRef.current = useBuildingUndo({
    b, opened, shown, created: p.created, choosing, saveBuilding: p.saveBuilding, mayChange: locksAsk.mayChange,
    openSubdivision: async (id) => {
      openBuildingTab();
      return openSubdivision(id, true);
    },
    showBuilding: () => {
      if (stepN(step) > 1) openBuildingTab();
    },
  });
  const openSubdivision = async (id: string, stay = false): Promise<boolean> => {
    try {
      await p.openSubdivision(id);
      dispatch({ type: "open", id });
      if (stay) dispatch({ type: "step", building: true, changing: true });
      return true;
    } catch (e) {
      p.say(e instanceof Error ? e.message : String(e), true);
      return false;
    }
  };

  const accept = async (ids: string[]) => {
    await designs.accept(ids);
    void sh.reload();
    void p.refresh();
    void comments.reload();
  };
  const acceptAll = async (job: string) => {
    await designs.acceptAll(job);
    void sh.reload();
    void p.refresh();
    void comments.reload();
  };

  // ── the walls jobs propose (step 3): the cards, the view over the plan, Accept and Not now ──
  const walls = useWallsCards(folder, jobs.jobs);
  const [wv, setWv] = useState<{ job: string; choice: ViewChoice; came: string | null } | null>(null);
  const wcard = wv ? walls.byJob[wv.job] ?? null : null;
  // the view is shown on the job's subdivision only, in the design steps; opening another one closes it
  const wOn = design && !!wv && !!wcard && !!opened?.subdivision && ws.current === wcard.from;
  useEffect(() => {
    if (wv && !wOn) setWv(null);
  }, [wv, wOn]);
  const wOpt = wOn && wcard && wv ? optionOf(wcard, wv.choice) : null;
  const wallsSub = useMemo(() => (wOn && wOpt && opened?.subdivision ? proposalSub(opened.subdivision, wOpt) : null), [wOn, wOpt, opened?.subdivision]);
  const wallsDrawn = useMemo(() => (wOn ? viewDrawn(wOpt, designs.map) : {}), [wOn, wOpt, designs.map]);
  const showWalls = async (job: string, choice: ViewChoice) => {
    const c = walls.byJob[job];
    if (!c) return;
    let came = wv?.job === job ? wv.came : null;
    if (ws.current !== c.from) {
      came = came ?? ws.current;
      if (!(await openSubdivision(c.from))) return;
    }
    leaveBuilding();
    setWv({ job, choice, came });
  };
  const closeWalls = async () => {
    const came = wv?.came ?? null;
    setWv(null);
    if (came && came !== ws.current) await openSubdivision(came);
  };
  const openFromWalls = async (sid: string) => {
    setWv(null);
    if (sid !== ws.current) await openSubdivision(sid);
  };
  const acceptWalls = async (job: string, option: WallsLetter) => {
    const r = await walls.accept(job, option);
    if (!r) return;   // the card and the bar say why
    setWv(null);
    await p.refresh();   // the new subdivision is listed with its `from`
    if (r.subdivision && r.subdivision !== ws.current) await openSubdivision(r.subdivision);
    else void designs.reload();
    p.say(r.words || tChat.acceptedOption(option, job));
    void sh.reload();
    void comments.reload();
    void chat.reload();
  };
  const notNowWalls = async (job: string) => {
    if (!(await walls.dismiss(job))) return;
    if (wv?.job === job) await closeWalls();
    p.say(tChat.wallsSetAside(job));
    void chat.reload();
  };
  const renderWallsCard = (c: WallsCardModel) => (
    <WallsCardView
      card={c}
      ctl={walls}
      shown={wOn && wv?.job === c.job ? wv.choice : null}
      onShow={(o) => void showWalls(c.job, o)}
      onAccept={(o) => void acceptWalls(c.job, o)}
      onNotNow={() => void notNowWalls(c.job)}
      onOpen={(sid) => void openFromWalls(sid)}
    />
  );
  // the sheet of a walls job: an option's plans are drawn for the option's outlines, never on today's; showing one opens
  // the option over the plan instead
  const sheetCard = ws.sheet ? walls.byJob[ws.sheet] ?? null : null;
  const wallsLetters = new Set(sheetCard ? sheetCard.options.filter((o) => !keepsToday(o)).map((o) => o.option as string) : []);
  const letterOf = (proposal: string) => proposal.split("/").pop() ?? "";
  const sheetPlans = (sh.sheet?.result.plans ?? []).filter((x) => !(sheetCard && ws.current === sheetCard.from && wallsLetters.has(letterOf(x.proposal))));
  const showPlan = (apt: string, proposal: string) => {
    const plan = sh.sheet?.result.plans?.find((x) => x.proposal === proposal);
    if (sheetCard && wallsLetters.has(letterOf(proposal)) && (ws.current === sheetCard.from || plan?.fits === false)) void showWalls(sheetCard.job, letterOf(proposal) as WallsLetter);
    else setCandidates((c) => ({ ...c, [apt]: proposal }));
  };
  // a subdivision chosen before step 2 has no export on the server (STEP3.md section 4.8): the page sends her export of it
  // once, when it opens it, so a job may move its walls
  const exportSent = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!design || !opened?.subdivision || !ws.current || opened.current !== ws.current) return;
    const ref = opened.subdivisions.find((s) => s.id === ws.current);
    if (!ref || ref.export !== false || opened.subdivision.key !== ref.key) return;
    const key = `${opened.folder}|${ref.id}`;
    const v = opened.buildings.find((x) => x.id === versionOf(ref));
    if (exportSent.current.has(key) || !v?.building) return;
    exportSent.current.add(key);
    call<{ stored?: boolean }>("subdivision_export", { folder: opened.folder, id: ref.id, doc: exportDocOf(v.building, opened.subdivision) })
      .then(() => p.refresh())
      .catch(() => {
        /* a job that moves walls is refused with the reason; choosing the subdivision again stores it */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, opened?.folder, opened?.current, opened?.subdivision, opened?.subdivisions, ws.current]);
  const listSubs = useMemo(
    () => (opened ? withEditedBy(opened.subdivisions, opened.current && opened.subdivision ? { [opened.current]: opened.subdivision } : {}) : []),
    [opened],
  );

  const sheetOnCanvas = design && ws.sheet && sheetPlans.length && !(wOn && wv?.job === ws.sheet) ? { job: ws.sheet, plans: sheetPlans, shown: candidates, state: sheetJob?.state ?? sh.sheet?.head.state ?? "" } : null;
  // the tree of variants (H278): opened by a done step's arrow in place of the plan; going back, comparing, naming
  const treeOpen = view === "variants" && !!opened;
  // the design report in the plan's place: its sheets follow the project (report/ReportView.tsx)
  const reportOpen = view === "report" && !!opened;
  const treeStamp = `${opened?.current ?? ""}|${opened?.subdivisions.length ?? 0}|${opened?.buildings.length ?? 0}|${designsStamp}|${d.fill.run ?? ""}|${d.structure.run ?? ""}|${run.line ?? ""}`;
  // read whenever a project is open (about 0.3 s): Options counts and lists the project's floor plans from it (H316)
  const tr = useTree(folder, treeOpen || !!opened, treeStamp, p.say);
  const [ticked, setTicked] = useState<string[]>([]);
  useEffect(() => setTicked([]), [projectKey]);
  // 6B (IN79, H288): a click in the tree picks one variant for the preview beside it (a second click lets it go)
  const tick = (id: string) => setTicked((t) => (t[0] === id ? [] : [id]));
  // H342: Delete and L on the plan, each a step of the one undo (ui/useAptActions.ts)
  locksNow.current = { key: projectKey, leaves: !!opened?.current && shown?.edit === "new", marks: () => marksOf(designs.map) };
  const aptActs = useAptActions({
    folder: opened?.folder ?? null,
    sid: opened?.current ?? null,
    marks: marksOf(designs.map),
    goTo: async (id) => {
      const r = await tr.goBack(id);
      if (!r) return false;
      await p.refresh();
      if (r.current) {
        await p.openSubdivision(r.current);
        dispatch({ type: "open", id: r.current });
      }
      void designs.reload();
      void steps.ctl.reload();
      return true;
    },
    reload: () => {
      void designs.reload();
      void steps.ctl.reload();
      void tr.reload();
    },
    say: p.say,
  });
  const goBack = async (id: string) => {
    const r = await tr.goBack(id);
    if (!r) return;
    await p.refresh();
    if (r.current) {
      await p.openSubdivision(r.current);
      dispatch({ type: "open", id: r.current });
    }
    void designs.reload();
    void comments.reload();
    void steps.ctl.reload();
    p.say(tChat.inUseAgainSteps(id));
  };

  const drawerOpen = !!opened && (!!ws.sheet || !!docOpen);
  const showDialog = dialog ?? (!p.booting && !opened ? "open" : null);

  // the step's numbers in the list (steps 3 to 5): the fill's or the structure run's, and the design performance
  // the measures of the subdivision in use, in every step once there is one (round 2: the same panel in every step)
  const perfSub = opened?.current ?? null;
  const perf =
    opened && perfSub ? (
      <PerformanceTab
        folder={opened.folder}
        subdivision={perfSub}
        selection={ws.selection}
        onSelect={(selection) => dispatch({ type: "select", selection })}
        preview={preview}
        draft={editorDraft}
        briefStamp={knowledge.view?.stamp ?? null}
        designsStamp={designsStamp}
        open={perfOpen}
        onToggle={() => setPerfOpen((x) => !x)}
        main={QUALITY_MEASURES}
        furnishable={opened.current && aptIds.length ? { filled: inUse.size, of: aptIds.length } : null}
        onAnswer={setPerfAnswer}
        brief={knowledge}
        touched={touched}
      />
    ) : null;
  const numbersOf = (k: "interiors" | "structure") => (
    <>
    <StepNumbers
      step={k}
      ctl={steps.ctl}
      apartments={aptIds}
      inUse={inUse}
      notComplying={notOk}
      reading={!designsIn}
      switches={steps.switches}
      onSwitch={steps.switches.set}
      onSelectApartment={(apartment) => {
        const items = [{ apartment, room: null, design: null }];
        dispatch({ type: "select", selection: items });
        requestReveal(items);
      }}
    />
    </>
  );

  // the building's indicators of the Performance panel (R23): the outlines against the goal's mix, the interiors that
  // meet the criteria (the Check's counts of the measures' answer), the structure and the timber of the newest run
  const ms = d.structure.result?.measures ?? null;
  const stage = ms?.thinned ? { m: ms.thinned, w: "after walls left out" as const } : ms?.filled ? { m: ms.filled, w: "with the interiors' walls" as const } : ms?.outline ? { m: ms.outline, w: "outlines only" as const } : null;   // not-text: the stage's ids; their words: texts/performance.ts
  const drawn = opened?.subdivision ? apartmentsOf(opened.subdivision).reduce<Record<string, number>>((acc, a) => ({ ...acc, [a.typeName]: (acc[a.typeName] ?? 0) + 1 }), {}) : null;
  const chk = perfAnswer?.check?.counts ?? null;
  // the areas of the apartments drawn by type, the dots of the Mix tab's rows (IN82 part 1), only while Floor is up to date
  const drawnAreas = upToDate.floor && opened?.subdivision ? apartmentsOf(opened.subdivision).reduce<Record<string, number[]>>((acc, a) => ({ ...acc, [a.typeName]: [...(acc[a.typeName] ?? []), a.area] }), {}) : null;
  // the apartments drawn by type: pointing at a type of Program fit lights them on the canvas
  const typeApartments = upToDate.floor && opened?.subdivision ? apartmentsOf(opened.subdivision).reduce<Record<string, string[]>>((acc, a) => ({ ...acc, [a.typeName]: [...(acc[a.typeName] ?? []), a.id] }), {}) : null;
  const indicatorFacts: IndicatorFacts = {
    drawn,
    goal: b.building.types.map((t) => ({ name: t.name, share: t.share })),
    check: chk ? { counted: chk.counted, valid: chk.valid, apartments: chk.apartments } : null,
    structure: stage ? { stage: stage.w, load: structureLoad(d.structure.result?.storeys), p99: stage.m.p99_util ?? null, wallM: stage.m.wall_m ?? null, removedM: d.structure.result?.thinning?.removed_m ?? null, interiorM: d.structure.result?.thinning?.interior_m ?? null, current: d.structure.current } : null,
  };

  // the structure's numbers (the Walls line of the step bar, H341)
  const sn = structureNumbers(d.structure.result);
  // H352 (studio/runStage.ts): the stage of the step running and its words; the plan draws it, the words move every second
  const floorRun = runStep === "apartments";
  const fScored = useMemo(() => scoreCount(b.options.map((o) => o.key), b.scores), [b.options, b.scores]);
  const floorNow = b.solving || floorRun ? floorStage({ solving: b.solving, progress: b.progress, ranking: floorRun ? b.ranking : "none", options: b.options.length, scored: fScored, live: b.live, resting: restHere }) : null;
  const floorShow = herDuringFloor(floorNow);
  const fillP = d.fillState as FillProgress;
  const aptNow = runStep === "interiors" || (!runStep && fillOn) ? apartmentsStage(fillP, pipe.ready, live?.source === "fill" ? live.words : null) : null;
  const aptRunWait = aptNow ? aptWait(fillP, aptNow) : null;
  const wallsNow = runStep === "structure" || (!runStep && structOn) ? wallsStage(d.structureState, live?.source === "structure" ? live.words : null) : null;
  const stageNow = floorNow ?? aptNow ?? wallsNow;
  const stepKey = running ? `${running.step}|${run.run ? run.run.steps.join(",") + run.run.at : ""}` : "";
  const stepAt = useRef({ key: "", at: 0 });
  if (stepAt.current.key !== stepKey) stepAt.current = { key: stepKey, at: Date.now() };
  const [tickNow, setTickNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setTickNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, [!!running]);
  // D3 round 1: how long the whole run has gone, for the Run block in the step bar ("Apartments, step 1 of 2 · 40 s")
  const runT0 = useRef<number | null>(null);
  if (run.run || running) runT0.current ??= Date.now();
  else runT0.current = null;
  const runMs = runT0.current !== null ? Math.max(tickNow, runT0.current) - runT0.current : null;
  const baseWords = running ? stageNow?.words ?? nowWords(running.step, nowRef.current) : null;
  const sinceStep = Math.max(tickNow, stepAt.current.at) - stepAt.current.at;
  const barWords = baseWords ? withElapsed(baseWords, sinceStep) : null;
  const nVariants = tr.tree ? tr.tree.nodes.length : null;
  const shownView: View = view === "variants" || view === "report" ? view : siteView.want === "3d" ? "3d" : "plan";
  const onView = (v: View) => {
    setView(v === "variants" || v === "report" ? v : "plan");
    if (v !== "variants") setTicked([]);
    if (v === "3d") siteView.show("3d");
    else if (v === "plan") { if (b.building.site) siteView.focus(); else siteView.show("2d"); }
  };
  // ── the brief's readiness (IN88): every Building section set and the programme valid; what Floor still needs; the
  // version of the building changed but not used yet (its amber dot on the Brief button and the folded strip) ──
  const bItems = useMemo(() => toolItems(b.building, b.prepared, b.building.site?.address ?? null, b.overSpacedIds.size), [b.building, b.prepared, b.overSpacedIds]);
  const bState = briefState(bItems, programmeOk(b.building, b.prepared));
  const needs = needsOf(bState);
  const changed = opened ? changedVersion(opened.buildings, opened.buildingInUse) : null;
  const bWords = briefWords(bState, changed);
  const nextVersion = opened ? `B${Math.max(0, ...opened.buildings.map((x) => Number(x.id.slice(1)) || 0)) + 1}` : null;
  // IN118, IN120 (H355): the one address search stands in the Building tab; "Find another building" (the tab's card or
  // the canvas) turns the city to search, opens the tab and puts the cursor into the search
  const findBuilding = () => { siteView.search(); openBuildingTab(); requestAnimationFrame(focusSearch); };
  const briefBt = { changed, count: `${bState.set}/${bState.total}`, onFind: findBuilding, onSearch: siteView.search, city: siteView.city, onCity: siteView.lookAt, onGrid: siteView.grid, layer, onLayer: setLayer, facts: { hasSubdivision: !!opened?.current, nextVersion } };
  const briefMark = <BriefMark ready={bState.ready} missing={bState.count} changed={!!changed} />;
  const onNeeds = (t: "building" | "mix") => {
    setBriefTab(t);
    expandBrief();
  };

  // ── the one-button pipeline (T028, H341; studio/pipeline.ts): each step's state with its reason, one Run button ──
  const seam = seamOf(designs.map as Record<string, unknown>, aptIds);
  const keptRows = useMemo(() => floorRows(b.options, b.scores), [b.options, b.scores]);
  const ranked = useMemo(() => rankFloor(keptRows, pipe.settings.floor.mix), [keptRows, pipe.settings.floor.mix]);
  // H371 (the architect's pick C, replaces H352's "the first by the shares now"): while a Run's Floor scores the options her
  // canvas flips through the options scored, one every FLIP_MS (studio/scoringLive.ts `nextFlip`), named by the tag in
  // the plan (`flipTag`; nothing is drawn over the plan); when every score is in (all, or the first certain under the
  // server's weights) it rests REST_MS on the best with why, and the run waits for the rest (RunNow.ranking) before it
  // takes it
  const finalNow = b.ranking === "ranked" || (b.ranking === "best" && sameMix(pipe.settings.floor.mix, DEFAULT_PIPELINE.floor.mix));
  const flipping = floorNow?.id === "floor-rank" && !resting && !finalNow && !!b.live;
  const liveRef = useRef(b.live);
  liveRef.current = b.live;
  const [flip, setFlip] = useState<{ keys: readonly string[]; key: string; seq: number; idle: number; leader: boolean } | null>(null);
  const orderRef = useRef<readonly string[]>([]);
  useEffect(() => {
    if (!flipping) return;
    const step = () => {
      const l = liveRef.current;
      if (!l) return;
      setFlip((f) => {
        const same = !!f && f.keys === l.keys;
        const n = nextFlip(l.feed, same ? f!.seq : 0);
        if (n) return { keys: l.keys, key: n.key, seq: n.seq, idle: 0, leader: false };
        if (!same) return f;
        // nothing new: after the answer, while the structure runs give nothing, through the leaders of the order now
        const idle = f!.idle + 1;
        const lead = l.answered && idle >= IDLE_FLIPS ? leaderNext(orderRef.current, f!.leader ? f!.key : null) : null;
        return lead ? { ...f!, key: lead, idle, leader: true } : { ...f!, idle };
      });
    };
    step();
    const t = setInterval(step, FLIP_MS);
    return () => clearInterval(t);
  }, [flipping]);
  const flipKey = flipping && flip && flip.keys === b.live?.keys ? flip.key : null;
  restOwedRef.current = floorRun && !!b.live && b.live.answered && finalNow && !(rest && rest.keys === b.live.keys && rest.over);
  orderRef.current = ranked.order;
  useEffect(() => {
    const l = b.live;
    if (!floorRun || !l || !finalNow || rest?.keys === l.keys) return;
    const key = ranked.order[0];
    // no first (nothing ranked): no rest, over at once, so the run never waits for it
    setRest(key ? { keys: l.keys, key, why: bestWhy(key, b.scores, ranked.order, ranked.points), over: false } : { keys: l.keys, key: "", why: "", over: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floorRun, finalNow, b.live]);
  // the rest ends REST_MS after it began (its own timer: the live fold may change meanwhile, the timer is not reset)
  useEffect(() => {
    if (!rest || rest.over) return;
    const t = setTimeout(() => setRest((r) => (r === rest ? { ...r, over: true } : r)), REST_MS);
    return () => clearTimeout(t);
  }, [rest]);
  const firstRanked = floorNow?.id === "floor-rank" ? (restHere ? restHere.key : flipKey ?? ranked.order[0] ?? null) : null;
  useEffect(() => {
    if (!firstRanked) return;
    const i = b.options.findIndex((o) => o.key === firstRanked);
    if (i >= 0 && i !== b.optionIndex) b.setOptionIndex(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstRanked, b.options]);
  const flipShown = floorNow?.id === "floor-rank" && firstRanked && (flipKey || restHere) ? firstRanked : null;
  const scoredCount = scoredWords(b.live, b.options.length, fScored);
  const inUseKey = curRef?.key ?? null;
  const keptHere = !!inUseKey && ranked.order.includes(inUseKey) ? ranked.order.length : 0;
  const floorStale = !!opened && floorOutOfDate(opened.buildings, opened.subdivisions, opened.current, opened.buildingInUse);
  const bInUse = opened ? inUseOf(opened.buildings, opened.subdivisions, opened.current, opened.buildingInUse).building : null;
  const subVersion = curRef ? versionOf(curRef) : null;
  const bOf = (id: string | null) => (id && opened ? opened.buildings.find((v) => v.id === id)?.building ?? null : null);
  const mf = pipe.made.floor;
  const floorByRun = !!opened?.current && mf?.subdivision === opened.current && mf?.by === "run";
  // IN104 scenario 7 (H352): the apartments of the floor plan in use an agent redesigns now (a job works on them)
  const redesigning = Object.keys(workingByApartment(withoutEdits(jobs.jobs), ws.current)).filter((a) => aptIds.includes(a)).sort();
  const pf: PipeFacts = {
    subdivision: opened?.current ?? null,
    needs: needs?.words ?? null,
    buildingChange: floorStale ? { kind: changeKind(bOf(subVersion), bOf(bInUse)) ?? "building", version: bInUse } : null,
    floorByRun,
    firstNow: ranked.order[0] ?? null,
    inUseKey,
    kept: keptHere,
    apartments: aptIds.length,
    withDesign: inUse.size,
    notComplying: notOk.size,
    filled: !!d.fill.run,
    outlinesMoved: !!staleSteps.interiors,
    takenOut: seam.takenOut,
    locked: seam.locked,
    empty: d.fill.run ? aptIds.filter((a) => !inUse.has(a) && !seam.takenOut.includes(a)) : [],
    unplaced: d.fill.run ? [] : aptIds.filter((a) => !inUse.has(a) && !seam.takenOut.includes(a)),
    structureRun: !!d.structure.run,
    structureCurrent: d.structure.current,
    interiorsChanged: d.structure.current ? [] : changedSince(d.structure.inputs?.designs ?? null, inUseMap),
    supportsChanged: !!curRef?.supports_of,
    criteria: pipe.ready ? { key: pipe.ready.key, comply: pipe.ready.comply, total: pipe.ready.total } : null,
    settings: pipe.settings,
    made: pipe.made,
    // IN138: a design job is a job (the chat pill, the apartment's mark), not Apartments running: a calm note only
    busy: { apartments: furnishingWords(furnishing?.apartments.length ?? 0) ?? (designsIn ? null : PLACED_READING) },
    designing: redesigning,
    // the answers of the subdivision in use are not in yet (the steps' key is the open one's once they are)
    reading: !!opened?.current && steps.ctl.key !== openKeyOf(folder, ws.current, opened.current),
    skip: stepSkip,
  };
  const tSn = d.structure.result?.thinning ?? null;
  const pLines = {
    floor: opened?.current ? tSteps.floorLine(opened.current, floorByRun, mf?.of ?? keptHere) : null,
    apartments: aptIds.length ? tSteps.placedLine(inUse.size, aptIds.length, notOk.size) : null,
    walls: tSn && typeof tSn.pieces === "number" && typeof tSn.pieces_all === "number" ? tSteps.piecesOutLine(tSn.pieces, tSn.pieces_all) : sn.removed !== null ? tSteps.wallOutLine(sn.removed) : null,
  };
  // a server step (the fill, the structure run) shows "starting" until the server says it runs: before that its state is
  // still the last run's, whose last stage (e.g. "25 of 25", 100 %) is not this run's
  // (the state's run id when the step began; once it runs, or names another run, the server's words are this run's)
  const srvKey = run.run && runStep ? `${run.run.steps.join(",")}|${run.run.at}` : "";
  const srvRun = runStep === "structure" ? d.structureState.run ?? null : runStep === "interiors" ? d.fillState.run ?? null : null;
  const srvNow = runStep === "structure" ? structureRunning(d.structureState) : runStep === "interiors" ? fillRunning(d.fillState) : true;
  const srvRef = useRef<{ key: string; id: string | null; seen: boolean }>({ key: "", id: null, seen: false });
  if (srvRef.current.key !== srvKey) srvRef.current = { key: srvKey, id: srvRun, seen: false };
  if (srvNow || srvRun !== srvRef.current.id) srvRef.current.seen = true;
  const serverLive = !runStep || srvRef.current.seen;
  const runPlan: RunView = run.run
    ? { plan: run.run.steps.map((x) => PIPE_OF[x] ?? "floor"), at: run.run.at, words: serverLive ? barWords : withElapsed(tSteps.starting, sinceStep), fraction: serverLive ? running?.fraction ?? null : null, ms: runMs }
    : running
      ? { plan: [PIPE_OF[running.step] ?? "floor"], at: 0, words: barWords, fraction: running.fraction, ms: runMs }
      : null;
  const oc = run.outcome;
  const after: RunAfter = !run.run && oc && oc.kind !== "done" && oc.step ? { step: PIPE_OF[oc.step] ?? "floor", kind: oc.kind, words: oc.words } : null;
  const pSteps = stepStates(pf, pLines, runPlan, after);
  const doneAt = oc?.kind === "done" ? new Date(oc.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : null;
  const [, setTick] = useState(0);
  const fresh = oc?.kind === "done" && !run.run && typeof oc.ms === "number" && Date.now() - oc.at < DONE_MS;
  // the Done state lasts about four seconds, then the button is "Up to date" again
  useEffect(() => {
    if (!fresh || !oc) return;
    const t = setTimeout(() => setTick((x) => x + 1), Math.max(0, DONE_MS - (Date.now() - oc.at)) + 50);
    return () => clearTimeout(t);
  }, [fresh, oc]);
  const pButton0 = runButton(pSteps, stopAfter, runPlan, after, doneAt, fresh && oc ? { ms: oc.ms ?? 0, words: oc.words } : null, floorFromKept(pf), again);
  const pPlan = planRun(pSteps, stopAfter, again);
  // a run again from Floor or Apartments places every unlocked apartment anew (only the missing would place nothing)
  const againPlaces = !!again && again !== "walls" && pPlan.includes("apartments");
  const pfWill: PipeFacts = againPlaces ? { ...pf, settings: { ...pf.settings, apartments: { ...pf.settings.apartments, place: "unlocked" } } } : pf;
  // IN138: nothing is armed and nothing starts by itself; while a design job works the button says so and runs, on a
  // press, what can run now with the designs in use
  const pButton: typeof pButton0 = !runPlan && !running ? withDesigning(pButton0, redesigning) : pButton0;
  const pWill = Object.fromEntries(PIPE.map((x) => [x, willLine(x, pPlan, pfWill)])) as Record<StepId, string | null>;
  /** A press of the Run button with a choice of where to stop and of "Run again from" (the button's own press takes
   *  the two from its menu; a change card of the chat gives its own, studio/changeCommands.ts). The plan it started, or
   *  why nothing started. `only`: the steps the caller said would run (a change card names them before the click);
   *  when the press would run others, nothing starts. */
  const startRun = (stop: StopAfter, ag: Again, only?: readonly StepId[]): StepId[] | string => {
    if (run.run || running) return tChat.chRunGoing;
    const plan = planRun(pSteps, stop, ag);
    if (!plan.length) return tChat.chNothingToRun;
    if (only && (plan.length !== only.length || plan.some((x, i) => x !== only[i]))) return tChat.chRunWould(plan.map((x) => PIPE_NAME[x]), only.map((x) => PIPE_NAME[x]));
    if (pSteps[0].state === "needs" && plan[0] === "floor") {
      onNeeds(needs?.tab ?? "building");
      return tChat.chFloorNeeds;
    }
    // a run again from Floor or Apartments places every unlocked apartment anew (only the missing would place nothing)
    const places = !!ag && ag !== "walls" && plan.includes("apartments");
    setStopAfter("end");
    setAgain(null);
    setCardOpen(null);
    if (view === "variants") setView("plan");      // the report stays: it follows the run
    leaveBuilding();
    const st = plan.map((x) => STEP_OF[x]);
    // Floor out of date only by its shares, with the floor plans of the building in use kept: no new Generate
    const floorKept = plan[0] === "floor" && floorFromKept(pf);
    run.start(st, st[st.length - 1], true, { pipeline: true, scope: places ? "unlocked" : SCOPE_OF_PLACE[pipe.settings.apartments.place], floorKept });
    return plan;
  };
  const pressRun = () => void startRun(stopAfter, again);
  const pressRef = useRef(pressRun);
  pressRef.current = pressRun;
  // Ctrl+Enter presses the Run button from anywhere in the studio
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      pressRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // after each step of a run and after the run: what each step last ran with (the server stamps fills and structure
  // runs); read after every step, so a step already made does not show its old reason while the next one runs
  const endedN = run.ended.length;
  useEffect(() => {
    const e = endedN > 0 ? run.ended[endedN - 1] : null;
    const sid = opened?.current ?? undefined;
    if (e?.ok && sid && e.step === "interiors") pipe.noteMade({ apartments: { ...pipe.made.apartments, subdivision: sid, settings: pipe.settings.apartments, criteria: pipe.ready?.key ?? null, by: "run" } });
    if (e?.ok && sid && e.step === "structure") pipe.noteMade({ walls: { ...pipe.made.walls, subdivision: sid, tolerance: pipe.settings.walls.tolerance, by: "run" } });
    if (oc || endedN > 0) void pipe.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oc?.at, endedN]);
  // the candidate estimate of the floor plan in use (exact and near archive matches, from the ranking)
  const inUseScore = inUseKey ? b.scores.get(inUseKey) : undefined;
  const aptCandidates = inUseScore && inUseScore.furnishable.available && opened?.current ? { exact: inUseScore.furnishable.yes, near: inUseScore.furnishable.maybe, of: inUseScore.furnishable.apartments, name: opened.current } : null;
  const firstKey = ranked.order[0] ?? null;
  const floorCard = { kept: ranked.order.length, tip: keptTip(b.catalog?.report() ?? null), first: firstKey ? { name: firstKey, points: ranked.points.get(firstKey)! } : null, decided: decidedBy(ranked.points, ranked.order)?.words ?? decidedWords(floorDecided) };
  // the Apartments card reads the archive's readiness again when it opens
  useEffect(() => {
    if (cardOpen === "apartments") void pipe.readReady();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardOpen]);
  // Esc closes the tree (back to the plan)
  useEffect(() => {
    if (view !== "variants") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target as HTMLElement)?.closest?.("input, textarea")) setView("plan");   // not-text: a selector
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);
  // before the first result of a run the plan lies under a moving clay hatch: in design, not finished (R18)
  const inDesign = !!running && ((running.step === "apartments" && !b.options.length) || (running.step === "interiors" && !Object.keys(live?.designs ?? {}).length && inUse.size === 0));
  const inPlans = planLayers(design, !!opened?.subdivision, outline.on, runShown);
  // a generated floor plan previewed or picked in Options shows on her canvas; the design canvas stays in its box,
  // hidden by its class (H294: never swapped). So does a running Floor, over a design in use too: the candidates she
  // places, then the options as they are scored, are drawn by her canvas (ui/useFloorTrial.ts, studio/scoringLive.ts)
  const plans = optPick?.kind === "option" || floorNow ? { ...inPlans, her: { on: true }, design: inPlans.design ? { on: false } : null } : inPlans;
  const briefCount = knowledge.view?.files?.criteria?.counts.ticked ?? null;
  // the numbers of the interiors in use recorded once for their variant, when the building's measures are complete
  // (H294; studio/variantRecord.ts; the server keeps the first record and checks the designs are the variant's)
  // H352 (H341's leftover c): never while a fill or a structure run works, and only once the designs read have stood
  // for a moment: a fill puts its designs in use and makes its node at its end, and a record sent with the designs read
  // in between (or with the ones before, read just as the fill ended) was refused with "designs are not the ones measured"
  const recReady = !!(folder && cur && inUse.size && perfAnswer && perfAnswer.subdivision === cur && perfAnswer.scope.kind === "building" && !perfAnswer.computing && !perfAnswer.stale) && !fillOn && !structOn;
  const recKey = recReady ? `${folder}|${cur}|${designsStamp}|${d.structure.run ?? ""}|${d.structure.current}|${d.fill.run ?? ""}` : null;
  const recSent = useRef(new Set<string>());
  useEffect(() => {
    if (!recKey || recSent.current.has(recKey)) return;
    const t = setTimeout(() => {
      const rec = interiorRecord(indicatorFacts, perfAnswer, cur);   // worked out once per key, not at every render
      if (!rec) return;
      recSent.current.add(recKey);
      void call("variant_record", { folder, id: "current", subdivision: cur, designs: inUseMap, ...rec }).catch(() => undefined);
    }, REC_SETTLE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recKey]);
  // "n of m interiors meet it" per criterion (H294; ui/useMetBy.ts)
  const metBy = useMetBy(folder, cur, `${designsStamp}|${knowledge.view?.stamp ?? ""}`);

  // ── Options (the project lead, 2026-12-16; studio/options.ts, ui/OptionsPanel.tsx): the alternatives of what is
  // selected, in the second panel on the right. Nothing can be chosen while the building is set up, the variants are
  // shown or the view is 3D: the panel then says so ──
  // Options lists, picks and applies on the plan and in 3D; the marks over the plan are the plan's alone
  const optVisible = !!opened && !treeOpen && (shownView === "plan" || shownView === "3d") && step !== "building";
  const optOnPlan = optVisible && shownView === "plan";
  const optOff = !opened || optVisible ? null : treeOpen ? tOpt.offTree : step === "building" ? tOpt.offBuilding : tOpt.offView;
  const subject = subjectOf(ws.selection, !!inPlans.design?.on);
  const genRows = useMemo(() => generatedRows(b.options, b.scores, opened?.subdivisions ?? [], shown?.version ?? null, opened?.current ?? null), [b.options, b.scores, opened?.subdivisions, shown?.version, opened?.current, tOpt]);
  const treeRows = useMemo(() => treeFloorRows(tr.tree, opened?.buildingInUse ?? null, opened?.current ?? null), [tr.tree, opened?.buildingInUse, opened?.current, tOpt]);
  // the option previewed: a generated one on her canvas (by its index), a project's floor plan drawn over the plan. The
  // canvas goes back to the option it showed before when the preview ends without an Apply
  const optBase = useRef<number | null>(null);
  useEffect(() => {
    if (optPick?.kind === "option") {
      if (optBase.current === null) optBase.current = b.optionIndex;
      b.setOptionIndex(optPick.index);
    } else if (optBase.current !== null) {
      b.setOptionIndex(optBase.current);
      optBase.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optPick]);
  const letGoOption = () => {
    setOptPicked(null);
    setOptHover(null);
  };
  useEffect(() => {
    if (!panels.options || !optVisible) letGoOption();
  }, [panels.options, optVisible]);
  // a change of the selection on the canvas drops an unapplied pick without asking; the panel says once what it let go
  const optLive = useRef({ picked: optPicked, applying: false });
  optLive.current.picked = optPicked;
  const selKey = ws.selection.map((x) => x.apartment).join("|");
  useEffect(() => {
    const was = optLive.current.picked;
    setOptNote(was && !optLive.current.applying ? tOpt.letGoNote(was.label) : null);
    letGoOption();
  }, [selKey]);
  const pickOption = (x: OptPick | null) => {
    setOptNote(null);
    setOptPicked(x);
  };
  // a picked floor plan stays on the canvas while the pointer is elsewhere (zoom, pan and the floor selector work on
  // it); a click on the plan lets it go, so the next click selects in the design in use. A drag (pan) is not a click
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const planClick = (e: React.MouseEvent) => {
    const d = downAt.current;
    downAt.current = null;
    if (!optPicked || optPicked.kind === "design" || !d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
    if ((e.target as HTMLElement).closest?.("button, input, [data-ui]")) return;   // not-text: a selector
    setOptNote(tOpt.letGoNote(optPicked.label));
    letGoOption();
  };
  // an apartment selected: its interiors (Archive, Generated, This project, History); the canvas previews one as its own list would
  const aptSel = subject.kind === "apartment" ? subject.apartment : null;
  const aptOpts = useMemo(() => {
    if (!aptSel || !opened?.subdivision) return null;
    const a = aptSel;
    const d = designs.map[a];
    const info = apartmentsOf(opened.subdivision).find((x) => x.id === a);
    const complying = steps.ctl.data.fill.apartments?.find((x) => x.apartment === a)?.complying;
    return {
      archive: aptRows(d, "archive"),
      generated: aptRows(d, "generated"),
      project: aptRows(d, "project"),
      history: aptHistory(tr.tree, d, a, lineageOf(opened.subdivisions, opened.current)),
      line: info ? tOpt.aptLine(info.typeName, info.area) : "",
      fillNote: typeof complying === "number" ? tOpt.fillNote(complying) : null,
      // a design's drawing as the Archive's card draws it (studio/cardPlan.ts): the one in use, or a proposal's
      plan: (id: string) => {
        const dr = d?.accepted === id ? d.drawing : d?.proposals?.find((x) => x.id === id)?.drawing;
        return isPlaced(dr) ? cardPlanOf(dr, b.building.shapes) : undefined;
      },
    };
  }, [aptSel, opened?.subdivision, opened?.subdivisions, opened?.current, designs.map, tr.tree, steps.ctl.data.fill, b.building.shapes, tOpt]);
  // which of the interiors listed are in the archive (the tags "new" and "in archive"), and the archive part of the
  // panel's foot (ui/ArchiveAdd.tsx): the tile picked, else the interior in use; nothing selected: the interiors in use
  // of the floor plan. Asked only while the panel is open
  const optOpen = optVisible && panels.options && !optOff;
  const archIds = useMemo(
    () => (!optOpen ? [] : aptOpts ? [...aptOpts.archive, ...aptOpts.generated, ...aptOpts.project, ...aptOpts.history].map((r) => r.id) : subject.kind === "floor" ? (Object.values(inUseMap) as string[]) : []),
    [optOpen, aptOpts, subject.kind, inUseMap],
  );
  const arch = useArchiveStatus(opened?.folder, archIds);
  const archDesign = aptSel ? (optPicked?.kind === "design" && optPicked.apartment === aptSel ? optPicked.id : designs.map[aptSel]?.accepted ?? null) : null;
  const archOf: ArchiveFootOf = !optOpen
    ? null
    : aptSel
      ? archDesign
        ? { kind: "interior", design: archDesign, generated: designs.map[aptSel]?.designs?.find((r) => r.id === archDesign)?.source?.kind === "generated" }
        : null
      : subject.kind === "floor" && opened?.current
        ? { kind: "plan", id: opened.current, designs: Object.values(inUseMap) as string[] }
        : null;
  const archFoot = useArchiveFoot(opened?.folder, archOf, arch.by, arch.reload);
  const outerPreview = !optVisible || !panels.options || subject.kind !== "apartment" ? undefined : optPick?.kind === "design" ? { apartment: optPick.apartment, proposal: optPick.id } : null;
  // the chat's context chips show what Options has selected (IN83): the list it is open on and the option previewed or picked
  const optChips = optionChips(optVisible && panels.options, subject, optPick, !!optPicked && !optHover);
  const talkChips: Chip[] = optChips.length ? [...chipList, ...optChips.filter((c) => !excluded.has(c.key))] : chipList;
  const herPreview = optPick?.kind === "option";
  // a generated floor plan previewed or picked in 3D: the 3D view draws what the design canvas publishes, so while the
  // preview lasts the canvas is handed the option as a subdivision, without interiors (they are the design in use's)
  const optIndex3d = shownView === "3d" && optPick?.kind === "option" ? optPick.index : null;
  const optSub3d = useMemo(() => {
    const o = optIndex3d !== null ? b.options[optIndex3d] : null;
    const ch = o && b.catalog ? choose(b.catalog, o, null) : null;
    return ch ? { ...ch, apartments: apartmentsOf(ch) } : null;
  }, [optIndex3d, b.options, b.catalog]);
  const [optBusy, setOptBusy] = useState(false);
  /** Apply: the picked option becomes the design, by the calls taking one always made (a generated floor plan is
   *  chosen as a new subdivision, one made before is opened again, an interior is accepted for its apartment). */
  const useOption = async (x: OptPick) => {
    setOptBusy(true);
    optLive.current.applying = true;
    try {
      if (x.kind === "option") {
        if (x.subdivision) {
          if (x.subdivision !== opened?.current && (await openSubdivision(x.subdivision))) p.say(tChat.inUseAgainMade(x.subdivision));
        } else {
          const opt = b.options[x.index];
          if (opt) {
            b.setOptionIndex(x.index);
            const id = await chooseOption(opt, "Options: Apply");   // not-text: the record's words (`chosenBy`)
            if (id) p.say(tOpt.appliedFloor(id, opt.key));
          }
        }
      } else if (x.kind === "subdivision") {
        if (x.id !== opened?.current && (await openSubdivision(x.id))) p.say(tChat.inUseAgainMade(x.id));
      } else if (x.kind === "design") {
        await accept([x.id]);
        p.say(tOpt.appliedDesign(x.label, x.apartment));
      }
    } finally {
      setOptBusy(false);
      // applied: her canvas keeps the option taken, not the one it showed before the preview
      optBase.current = null;
      letGoOption();
      setOptNote(null);
      optLive.current.applying = false;
    }
  };
  const hasOutline = b.building.shapes.some((x) => x.kind === "contour");
  const stackOffset = useMemo(() => floorStackOffset(b.building.shapes.flatMap((x) => x.points)), [b.building.shapes]);
  // IN97 (H333): the floor selector of the top view in Floor, Apartments and Walls, while the plan shows more than one
  // floor (her canvas draws one while there is no layout); one floor over the map, or all with the map faded
  const nFloors = b.building.program.floors;
  const herMany = !!((herPreview && !outline.showInUse && b.browseLayout?.floors) || (!(herPreview && !outline.showInUse) && opened?.subdivision));
  const pickerOn = !!opened && step !== "building" && shownView === "plan" && nFloors > 1 && (plans.design?.on ? true : herMany);
  const fv = useFloorView(nFloors, !!b.building.site);
  const floorShown: FloorShown | null = pickerOn ? { pick: fv.pick, pose: fv.pose, rolling: fv.rolling } : null;
  // Options: the small plans show the floor the canvas shows; the preview mark stands round the floors shown (a floor
  // plan) or round the apartment (an interior), in the view the canvas has
  const optThumbs = useMemo(() => ({ catalog: b.catalog, options: b.options, tree: tr.tree, shapes: b.building.shapes, floor: typeof fv.pick === "number" ? fv.pick : 0 }), [b.catalog, b.options, tr.tree, b.building.shapes, fv.pick]);
  const optMark = useMemo((): { points: [number, number][]; tag: string } | null => {
    if (!optPick || !optOnPlan) return null;
    if (optPick.kind === "design") {
      for (const fl of opened?.subdivision?.floors ?? []) {
        const i = fl.units.findIndex((_, k) => `F${fl.floor + 1}-${String(k + 1).padStart(2, "0")}` === optPick.apartment);
        if (i >= 0) return { points: fl.units[i].rings.flat().map((q): [number, number] => [q.x, q.y + stackOffset * fl.floor]), tag: tOpt.markDesign(optPick.label.split(", ").pop() ?? optPick.id) };
      }
      return null;
    }
    const contour = b.building.shapes.filter((x) => x.kind === "contour").flatMap((x) => x.points);
    const a = floorShown ? Math.round(floorShown.pose.a) : 0;
    const z = floorShown ? Math.round(floorShown.pose.b) : 0;
    const points: [number, number][] = [];
    for (let f = Math.min(a, z); f <= Math.max(a, z); f++) for (const q of contour) points.push([q.x, q.y + stackOffset * f]);
    return { points, tag: tOpt.markFloor(optPick.id) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optPick, optOnPlan, opened?.subdivision, b.building.shapes, stackOffset, floorShown?.pose.a, floorShown?.pose.b, tOpt]);
  const optCount = optOff ? null : optionCount(subject, { generated: genRows, history: treeRows.history }, aptOpts);
  const optFoot = optPicked ? (
    <PanelFoot
      note={
        <>
          <b>{optPicked.label.charAt(0).toUpperCase() + optPicked.label.slice(1)}</b> {tOpt.footPicked}{" "}
          {optPicked.kind === "design" ? tOpt.footDesign : optPicked.kind === "subdivision" || optPicked.subdivision ? tOpt.footBack : tOpt.footFloor} {tOpt.footStays}
        </>
      }
      primary={{ label: tOpt.apply, onClick: () => void useOption(optPicked), disabled: optBusy || choosing, title: tOpt.applyTitle }}
      quiet={{ label: tOpt.letGo, onClick: letGoOption, title: tOpt.letGoTitle }}
    />
  ) : undefined;
  // the foot: the archive part (a line and Add to archive, or its check), then Apply and Let go while an option is picked
  const optFeet = archFoot || optFoot ? (
    <>
      {archFoot}
      {optFoot}
    </>
  ) : undefined;
  b.fitFloors.current = pickerOn ? (fv.pick === "all" ? nFloors : 1) : null;
  // D3 round 3 (APP_RULES.md 15; ui/useCanvasNav.ts): the wheel zooms at the pointer, a drag on the empty canvas pans,
  // and the view fits by itself (a new project, building version or floor shown, the canvas's size or foot) until the
  // visitor zooms or pans; the end of a run fits it again
  const stackRef = useRef<HTMLDivElement>(null);
  const navFloors = pickerOn ? (fv.pick === "all" ? nFloors : 1) : plans.design?.on ? nFloors : 1;
  useCanvasNav(stackRef, {
    transform: () => b.transform,
    setTransform: b.setTransform,
    touch: b.touch,
    planBox: () => fitBoxOf(b.building.shapes, navFloors),
    canPan: (t) => {
      const design = t.closest(".sn-canvas");
      if (design) return design.classList.contains("t-select");
      return b.tool === "select" && !b.draft;
    },
    off: () => shownView !== "plan" || treeOpen,
  });
  useAutoFit(stackRef, `${opened?.folder ?? ""}|${shown?.version ?? ""}|${b.fitFloors.current ?? ""}|${shownView}|${treeOpen}`, b.touched, b.fitView);
  const runOn = !!(run.run || running);
  const runWas = useRef(runOn);
  useEffect(() => {
    if (runWas.current && !runOn) b.fitView();
    runWas.current = runOn;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runOn]);
  const pickerRef = useRef({ on: pickerOn, pick: fv.pick, n: nFloors, set: fv.setPick });
  pickerRef.current = { on: pickerOn, pick: fv.pick, n: nFloors, set: fv.setPick };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const r = pickerRef.current;
      if (!r.on || e.ctrlKey || e.metaKey || e.altKey) return;
      const next = floorKey(e.key, r.pick, r.n);
      if (next === null) return;
      e.preventDefault();
      r.set(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // a selection on a floor not shown (from the chat, the lists, the 3D view) switches to its floor
  const aptFloor = useMemo(() => {
    const apts = opened?.subdivision?.apartments ?? [];
    const order = [...new Set(apts.map((a) => a.floor))].sort((x, y) => x - y);
    const m = new Map(apts.map((a) => [a.id, order.indexOf(a.floor)]));
    return (id: string) => m.get(id) ?? null;
  }, [opened?.subdivision]);
  useEffect(() => {
    if (!pickerOn) return;
    const f = floorForSelection(ws.selection, aptFloor, fv.pick);
    if (f !== null) fv.setPick(f);
    // the selection decides; a pick made by hand afterwards stays
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws.selection, pickerOn]);

  // ── what the studio agent sets up on the screen (the desk verb `ui`; studio/uiCommands.ts) ─────────────────────────
  // What the page shows now, sent with every message (`context.ui`): the agent reads it before it sets the screen up.
  const measureNames: Readonly<Record<string, string>> = { ...MAIN_NAMES, ...QUALITY_NAMES };
  const screenNow = (): Screen => {
    const host = shownView === "plan" ? canvasHost() : null;
    const ol = overlayLineNow();
    const measures = screenMeasures(perfAnswer?.rows ?? null, measureNames, QUALITY_MEASURES, ol.pinned);
    return {
      view: shownView === "report" ? null : shownView,      // the studio agent knows no report: it reads no view then
      floor: pickerOn ? (fv.pick === "all" ? "all" : fv.pick + 1) : shownView === "3d" ? storeyShown() : null,
      floors: nFloors,
      zoom: host ? (LEVEL_NAME[detailOf(cellPx(b.transform.metresAcross, host.w), null, settings.zoom)] as Screen["zoom"]) : null,
      panels: { brief: panels.brief, options: panels.options, performance: panels.performance, chat: talkOpen },
      options: optDensity === "rows" ? "tiles" : "table",
      measure: ol.pinned,
      range: ol.pinned && ol.range?.line === ol.pinned ? sentRange(ol.range.value, measures.find((m) => m.id === ol.pinned)) : null,
      measures,
      analysis: ((a) => (a ? { on: true as const, document: a.card.document, rule: a.rule } : { on: false as const }))(shownNow()),
      // for the change cards (studio/changeCommands.ts): what a card may name
      plans: { count: genRows.length, in_use: genRows.findIndex((r) => r.inUse) >= 0 ? genRows.findIndex((r) => r.inUse) + 1 : null },
      steps: Object.fromEntries(pSteps.map((s) => [s.id, s.state])) as Screen["steps"],
      ...(aptSel && aptOpts ? { interiors: { apartment: aptSel, designs: [...aptOpts.archive, ...aptOpts.generated, ...aptOpts.project].slice(0, 30).map((r) => ({ id: r.id, in_use: r.inUse })) } } : {}),
    };
  };
  // One function per command, each calling what the page's own control calls; made again at every render, so a command
  // sees the page as the command before it left it. A command that cannot run now says why (its line: "not done").
  const perfAnswerRef = useRef(perfAnswer);
  perfAnswerRef.current = perfAnswer;
  const uiActions: UiActions = {
    view: (c) => {
      if (c.to === "variants" && !tr.tree?.nodes.length) return notDone(tChat.uiNoVariants);
      onView(c.to);
      return DONE;
    },
    floor: async (c) => {
      if (shownView === "3d") {
        // the 3D view's own storey picker (it takes picks once the view has arrived)
        for (let i = 0; i < 24 && !storeysTaken(); i++) await new Promise((r) => setTimeout(r, 250));
        const why = askStorey(c.to);
        return why ? notDone(why) : DONE;
      }
      if (!pickerOn) return notDone(shownView !== "plan" ? tChat.uiFloorNotPlan : nFloors > 1 ? tChat.uiNoPicker : tChat.uiOneFloor);
      if (c.to !== "all" && c.to > nFloors) return notDone(tChat.uiFloors(nFloors));
      fv.setPick(c.to === "all" ? "all" : c.to - 1);
      return DONE;
    },
    zoom: (c) => {
      if (shownView !== "plan" || treeOpen) return notDone(tChat.uiZoomNotPlan);
      if (c.to === "fit") {
        b.fitView();
        return DONE;
      }
      const host = canvasHost();
      if (!host) return notDone(tChat.uiNoSize);
      const f = levelFactor(c.to, pxPerM(b.transform, host.w), levelPxPerM(settings.zoom));
      if (f !== 1) {
        b.touch();
        b.setTransform(zoomAt(b.transform, host, { x: host.w / 2, y: host.h / 2 }, f));
      }
      return DONE;
    },
    select: async (c) => {
      if ("none" in c) {
        dispatch({ type: "select", selection: [] });
        return DONE;
      }
      const ids = "apartments" in c ? c.apartments : [c.apartment];
      const gone = ids.filter((a) => !aptIds.includes(a));
      if (gone.length) return notDone(tChat.uiNotInShown(gone));
      const items = "apartments" in c ? c.apartments.map((apartment) => ({ apartment, room: null, design: null })) : [{ apartment: c.apartment, room: c.room, design: c.design }];
      dispatch({ type: "select", selection: items });
      // a selection on a floor not shown switches to its floor (the effect above): the plan is moved to it once that
      // floor stands in its place, not before
      if (pickerOn && floorForSelection(items, aptFloor, fv.pick) !== null) await new Promise((r) => setTimeout(r, ROLL_MS + 250));
      requestReveal(items);
      return DONE;
    },
    panel: (c) => {
      if (c.panel === "chat") setTalkOpen(c.open);
      else if (c.panel === "brief") {
        setBriefOpen(c.open);
        if (c.open && c.section) setBriefTab(briefSectionOf(c.section));
      } else {
        const which = c.panel;
        setPanels((x) => panelsAfter(x, which, c.open));
      }
      return DONE;
    },
    performance: async (c) => {
      if (!c.on || !c.measure) {
        closeOverlay();
        return DONE;
      }
      const id = c.measure;
      const name = c.name ?? measureNames[id] ?? id;
      if (!perfSub) return notDone(tChat.uiNothingToMeasure);
      // the measure is kept in the Performance panel, as a click on it there: the panel opens, and its answer is awaited
      setPanels((x) => panelsAfter(x, "performance", true));
      const rowNow = () => {
        const a = perfAnswerRef.current;
        return a && !a.stale ? a.rows.find((r) => r.id === id) ?? null : null;
      };
      for (let i = 0; i < 40 && !rowNow(); i++) await new Promise((r) => setTimeout(r, 250));
      const row = rowNow();
      if (!row) return notDone(perfAnswerRef.current ? tChat.uiNoMeasure(name) : tChat.uiNoAnswer);
      if (structureNow().util || structureNow().material) setStructure({ util: false, range: null, material: false });
      if (overlayLineNow().pinned !== id) pickMeasure(id);
      if (!c.range) {
        if (overlayLineNow().range) clearBrush();
        return DONE;
      }
      const u = row.units;
      if (!u || !u.values.length) return notDone(tChat.uiNoValues(name));
      const keys = keysIn(u, c.range);
      if (!keys.length) {
        clearBrush();
        return notDone(tChat.uiNothingInRange(name));
      }
      brushRange(id, c.range, keys, litUnitsOf(indicesOf(u, keys).map((i) => u.values[i])));
      return DONE;
    },
    options: (c) => {
      setOptDensity(c.show === "tiles" ? "rows" : "table");
      return optOff ? notDone(tChat.uiLookSetBut(optOff)) : DONE;
    },
    // a compliance table of the chat on the plan, as the switch on its card (ui/useComplyOverlay.ts): the newest one
    analysis: (c) => {
      if (!c.on) {
        hideCompliance();
        return DONE;
      }
      const card = newestCard();
      if (!card) return notDone(tChat.uiNoTable);
      const why = showCompliance(card.id, c.rule);
      if (why) return notDone(tChat.uiReason(why));
      if (structureNow().util || structureNow().material) setStructure({ util: false, range: null, material: false });
      return shownView === "plan" || shownView === "3d" ? DONE : notDone(tChat.uiShowsOncePlan);
    },
  };
  // a click on a failing apartment of the compliance card selects it as the view command does (its floor, the plan moved)
  useEffect(() => {
    setComplyHost((apartment) => void uiRef.current.actions.select({ do: "select", apartments: [apartment], words: "" }));
    return () => setComplyHost(null);
  }, []);
  const uiRef = useRef<{ folder: string | null; actions: UiActions }>({ folder, actions: uiActions });
  uiRef.current = { folder, actions: uiActions };
  useEffect(
    () =>
      // the chat's poll hands each new card over once (studio/uiCommands.ts `takeNew`); the cards run one after the other
      onUiCards((of, cards) => {
        void (async () => {
          for (const card of cards) {
            const results = await runCommands(
              card.commands,
              () => (uiRef.current.folder === of ? uiRef.current.actions : null),
              () => new Promise((r) => setTimeout(r, 400)),   // the page draws (a floor rolls in, a fit) before the next one
            );
            keepResults(of, card.id, results);
          }
        })();
      }),
    [],
  );

  // ── what the studio agent offers to change in the project (the desk verb `change`; studio/changeCommands.ts) ───────
  // One function per change, each calling what the page's own control calls; made again at every render. A card runs
  // only on the architect's click (ui/ChangeCards.tsx), and says in one line what happened or why it did not apply.
  const designsRef = useRef(designs);
  designsRef.current = designs;
  const pageDrawn = () => new Promise<void>((r) => setTimeout(r, 200));     // the page has drawn what a call changed
  // what a card did is kept with the card and told to the agent: English, with the German beside it for a German page
  const appliedSaid = (f: (t: Texts<typeof CHAT>, l: Lang) => string) => applied(f(stepTextsIn(CHAT, "en"), "en"), f(stepTextsIn(CHAT, "de"), "de"));
  const refusedSaid = (f: (t: Texts<typeof CHAT>) => string) => notApplied(f(stepTextsIn(CHAT, "en")), f(stepTextsIn(CHAT, "de")));
  const refusedOr = (error: string | null, f: (t: Texts<typeof CHAT>) => string) => (error ? notApplied(error) : refusedSaid(f));
  const changeActions: ChangeActions = {
    // the Run button: "Run again from" a step, or as it stands (with "Stop after")
    run: (c) => {
      const ag: Again = "from" in c ? c.from : null;
      // a run again from a step is that step and the ones after it, as the card says: never more (a step due before it)
      const r = startRun("from" in c ? "end" : c.stop_after ?? "end", ag, ag ? CHANGE_STEPS.slice(CHANGE_STEPS.indexOf(ag)) : undefined);
      if (typeof r === "string") return notApplied(r);
      return appliedSaid((t, l) => t.chStarted(r.map((x) => pipeNameIn(x, l))));
    },
    // the Programme of the Design Brief: its steppers and the mix's shares
    building: async (c) => {
      if (b.locked) return refusedSaid((t) => t.chBuildingLocked);
      const was = opened?.buildingInUse ?? null;
      if (c.storeys !== undefined && (c.storeys < LIMITS.floors[0] || c.storeys > LIMITS.floors[1])) return refusedSaid((t) => t.chStoreysRange(LIMITS.floors[0], LIMITS.floors[1]));
      if (c.per_core !== undefined && (c.per_core < LIMITS.perCore[0] || c.per_core > LIMITS.perCore[1])) return refusedSaid((t) => t.chPerCoreRange(LIMITS.perCore[0], LIMITS.perCore[1]));
      if (c.corridor !== undefined && (c.corridor < LIMITS.corridor[0] || c.corridor > LIMITS.corridor[1])) return refusedSaid((t) => t.chCorridorRange(LIMITS.corridor[0], LIMITS.corridor[1]));
      const types = b.building.types;
      if (c.mix && (c.mix.length !== types.length || !types.every((t) => c.mix!.some((m) => m.name === t.name)))) return refusedSaid((x) => x.chMixTypes(types.map((t) => t.name)));
      const t0 = Date.now();
      if (c.mix) b.setTypes(types.map((t) => ({ ...t, share: c.mix!.find((m) => m.name === t.name)!.share })));
      const patch = { ...(c.storeys !== undefined ? { floors: c.storeys } : {}), ...(c.per_core !== undefined ? { apartmentsPerCore: c.per_core } : {}), ...(c.corridor !== undefined ? { corridorWidth: c.corridor } : {}) };
      if (Object.keys(patch).length) b.setProgram(patch);
      if (!(await b.settled())) return refusedSaid((t) => t.chLocksKept);
      // the page saves a change of the building a moment later; saved now, so the card says what it started
      if (!(await p.flushBuilding())) return refusedOr(p.lastError(t0), (t) => t.chBuildingNotSaved);
      await pageDrawn();
      const now = latest.current.opened?.buildingInUse ?? null;
      if (p.lastError(t0)) return notApplied(p.lastError(t0)!);
      return appliedSaid((t) => now && was && now !== was ? t.chBuildingStarted(now, was) : t.chBuildingHas(now ?? ""));
    },
    // the Options panel's Apply on a floor plan: a generated one by its rank or key, one of the project by its id
    floor_plan: async (c) => {
      if (optOff) return refusedSaid((t) => t.chOptionsOff(optOff));
      let pick: OptPick;
      if ("rank" in c || c.kind === "option") {
        const r = "rank" in c ? genRows[c.rank - 1] : genRows.find((x) => x.id === c.id);
        if (!r) return refusedSaid((t) => genRows.length ? t.chNotAmong(genRows.length) : t.chNoGenerated);
        if (r.inUse) return refusedSaid((t) => t.chPlanInUse(r.label));
        pick = { kind: "option", index: r.index ?? 0, id: r.id, label: tOpt.floorPlanOf(r.label), subdivision: r.subdivision ?? null, row: `generated:${r.id}` };
      } else {
        if (!opened?.subdivisions.some((s) => s.id === c.id)) return refusedSaid((t) => t.chNoPlan(c.id));
        if (opened.current === c.id) return refusedSaid((t) => t.chIsPlanInUse(c.id));
        pick = { kind: "subdivision", id: c.id, label: tOpt.floorPlanOf(c.id), row: `project:${c.id}` };
      }
      const was = opened?.current ?? null;
      const t0 = Date.now();
      await useOption(pick);
      await pageDrawn();
      const now = latest.current.opened?.current ?? null;
      if (!now || now === was) return refusedOr(p.lastError(t0), (t) => t.chPlanNotTaken);
      return appliedSaid((t) => pick.kind === "option" && !pick.subdivision ? t.chPlanNow(now, pick.id) : t.chPlanAgain(now));
    },
    // the Options panel's Apply on an interior of an apartment
    option: async (c) => {
      if (!aptIds.includes(c.apartment)) return refusedSaid((t) => t.chAptNotIn(c.apartment));
      const d0 = designs.map[c.apartment];
      if (d0?.accepted === c.design) return refusedSaid((t) => t.chDesignInUse(c.design, c.apartment));
      if (!d0?.designs?.some((r) => r.id === c.design)) return refusedSaid((t) => t.chDesignNotListed(c.design, c.apartment));
      const t0 = Date.now();
      await useOption({ kind: "design", apartment: c.apartment, id: c.design, label: c.design, row: `design:${c.design}` });
      await designsRef.current.reload();
      await pageDrawn();
      if (designsRef.current.map[c.apartment]?.accepted !== c.design) return refusedOr(p.lastError(t0), (t) => t.chDesignNotUsed(c.design));
      return appliedSaid((t) => t.chDesignNow(c.design, c.apartment));
    },
    // the step cards' settings (Apartments' sources and numbers, Walls' tolerance)
    step_setting: async (c) => {
      if (!pipe.loaded) return refusedSaid((t) => t.chSettingsNotRead);
      const next = settingsAfter(pipe.settings, c);
      if (typeof next === "string") return notApplied(next);
      const t0 = Date.now();
      pipe.set(next);
      // the card stores a change a moment later; a refusal of the server is said then
      await new Promise((r) => setTimeout(r, 1100));
      if (p.lastError(t0)) return notApplied(p.lastError(t0)!);
      return appliedSaid((t) => c.step === "walls" ? t.chWallsTolerance(c.tolerance) : t.chApartmentsSettings);
    },
    // the Criteria of the Design Brief: a line's switch, or its number
    criterion: async (c) => {
      const t0 = Date.now();
      const add = c.add ? { add: true } : {};
      const ok = await knowledge.edit("on" in c ? { op: "tick", file: "criteria", id: c.id, ticked: c.on, ...add } : { op: "bold", file: "criteria", id: c.id, index: c.index, value: c.value, ...add });
      if (!ok) return refusedOr(p.lastError(t0), (t) => t.chBriefRefused);
      return appliedSaid((t) => "on" in c ? t.chCriterionOn(c.on) : t.chCriterionNumber(c.value));
    },
    // one cell of the table Room types of the Design Brief
    room_type: async (c) => {
      const t0 = Date.now();
      const ok = await knowledge.edit({ op: "cell", file: "criteria", row: c.row, column: c.column, apartment: c.apartment, value: c.value });
      if (!ok) return refusedOr(p.lastError(t0), (t) => t.chBriefRefused);
      return appliedSaid((t) => c.column === "allowed" ? t.chRoomTypeAllowed(c.value === "[x]") : t.chRoomTypeCell(c.value));
    },
    // the Programme's apartment mix: the areas of one apartment type
    mix_area: async (c) => {
      if (b.locked) return refusedSaid((t) => t.chBuildingLocked);
      const types = b.building.types;
      if (!types.some((t) => t.name === c.type)) return refusedSaid((x) => x.chMixTypes(types.map((t) => t.name)));
      const was = opened?.buildingInUse ?? null;
      const t0 = Date.now();
      b.setTypes(types.map((t) => (t.name === c.type ? { ...t, minArea: c.min, targetArea: c.target, maxArea: c.max } : t)));
      if (!(await b.settled())) return refusedSaid((t) => t.chLocksKept);
      if (!(await p.flushBuilding())) return refusedOr(p.lastError(t0), (t) => t.chBuildingNotSaved);
      await pageDrawn();
      const now = latest.current.opened?.buildingInUse ?? null;
      if (p.lastError(t0)) return notApplied(p.lastError(t0)!);
      return appliedSaid((t) => now && was && now !== was ? t.chAreasStarted(c.type, c.min, c.target, c.max, now, was) : t.chAreasNext(c.type, c.min, c.target, c.max, now ?? ""));
    },
    // L on the plan
    lock: async (c) => {
      const gone = c.apartments.filter((a) => !aptIds.includes(a));
      if (gone.length) return refusedSaid((t) => t.chNotInPlan(gone));
      const todo = lockTargets(c.apartments, c.locked, marksOf(designs.map));
      if (!todo.length) return appliedSaid((t) => t.chLockedAlready(c.apartments, c.locked));
      const t0 = Date.now();
      if (!(await aptActs.toggleLock(todo))) return refusedOr(p.lastError(t0), (t) => t.chLocksNotChanged);
      return appliedSaid((t) => t.chLocked(todo, c.locked));
    },
  };
  const changeRef = useRef(changeActions);
  changeRef.current = changeActions;
  // the page blocks its own controls while a run is going and the brief while the studio agent answers: so do the cards
  const changeWaits = run.run || running ? tChat.chWaits("run") : chat.running ? tChat.chWaits("agent") : choosing ? tChat.chWaits("plan") : null;
  useEffect(() => {
    setChangeHost(folder ? { folder, wait: changeWaits, run: (c) => runChange(c, changeRef.current) } : null);
  }, [folder, changeWaits]);
  useEffect(() => () => setChangeHost(null), []);

  // D3 round 3 (board Canvas): a toast stands just above the chat bar, centred on the plan
  const toastAt = ((): CSSProperties | undefined => {
    const m = opened && shownView === "plan" ? midRef.current : null;
    if (!m) return undefined;
    const r = m.getBoundingClientRect();
    return r.width > 0 ? { left: r.left + r.width / 2, bottom: Math.max(22, window.innerHeight - r.bottom) + talkTopNow() + 14 } : undefined;
  })();
  // the Tasks and the running task's pill: in the chat bar, and alone in its place while the chat is locked
  /* D3 round 1 (Q5): no run chip in the chat bar; the run's status and Stop are the step bar's */
  const toggleSheet = (id: string) => openSheet(ws.sheet === id ? null : id);
  const tasksList = chatLock.shown
    ? <JobsPanel j={jobs} sheet={ws.sheet} onOpenSheet={toggleSheet} place={talkWin.tasks} onToggle={talkWin.toggleTasks} />
    : <JobsPanel j={jobs} sheet={ws.sheet} onOpenSheet={toggleSheet} open={tasksOpen} onToggle={() => setTasksOpen((x) => !x)} />;
  const taskPill = (
    <TaskPill
      run={null}
      agent={chat.running || chat.sending ? { since: chat.running ? chat.chat?.live?.since ?? null : null } : null}
      jobs={jobs.jobs}
      furnishing={furnishing}
      onOpen={() => {
        if (!chatLock.shown) return setTasksOpen(true);
        setTalkOpen(true);
        talkWin.showTasks();
      }}
    />
  );
  // the buttons of an ended task's message (ui/DoneCard.tsx), by the acts of its sheet: its plans drawn on the canvas
  // with the sheet open beside them (the chat window closes, it stands over the plan), or taken
  const showDone = (job: string, plans: Record<string, string>) => {
    letGoOption();
    leaveBuilding();
    if (shownView !== "plan") onView("plan");
    openSheet(job);
    setCandidates(plans);
    setTalkOpen(false);
    void uiActions.select({ do: "select", apartments: Object.keys(plans), words: "" });
  };
  const takeDone = (job: string, plans: string[]) => void (plans.length > 1 ? acceptAll(job) : accept(plans));
  return (
    <SettingsContext.Provider value={settings}>
    <DocSheetContext.Provider value={setDocOpen}>
    <div className="sd-app sn-r2">
      <Header name={opened?.project.name ?? null} folder={folder ? shownFolder(folder, p.info?.projects_root ?? null) : null} onNew={openNew} onOpen={openOpen} theme={theme} onStartOver={onRestart ? startOver : undefined} startOverAsk={opened ? startOverAsk(empties) : undefined} lock={chatLock.lock} />
      {opened && (
        <PipelineBar
          brief={{ ready: bState.ready, missing: bState.count, changed, line: bWords.line, title: bWords.title, onClick: onBrief }}
          steps={pSteps}
          will={pWill}
          preview={previewWords(pPlan, pfWill, opened.current)}
          button={pButton}
          stopAfter={stopAfter}
          onStopAfter={setStopAfter}
          again={again}
          onAgain={setAgain}
          onRun={pressRun}
          onStop={stopRun}
          open={cardOpen}
          onOpen={setCardOpen}
          onNeeds={() => onNeeds(needs?.tab ?? "building")}
          view={shownView}
          onView={onView}
          variants={nVariants}
          card={cardOpen ? <StepCard step={cardOpen} settings={pipe.settings} set={pipe.set} onClose={() => setCardOpen(null)} floor={floorCard} apartments={{ ready: pipe.ready, checking: pipe.checking, candidates: aptCandidates, placeLines: { missing: placeLine(pf, "missing"), unlocked: placeLine(pf, "unlocked") } }} /> : null}
        />
      )}
      {p.infoError && !opened && <div className="st-alert st-alert--warning sn-server">{tFrame.serverSilent(p.infoError)}</div>}
      {opened && (
        <div
          className={`sd-body sn-work st-frame${drawerOpen ? " brief-open" : ""}`}
        >
          <SidePanel app={PANEL_APP} side="left" title={briefPanelTitle()} width={panelW.left} open={briefOpen} onOpen={setBriefOpen} badge={briefCount} mark={briefMark} pulse={briefPulse}>
            <DesignBrief b={knowledge} building={b} shown={shown} buildings={opened.buildings} onChangeBuilding={openBuildingTab} touched={touched} drawn={drawnAreas} tab={briefTab} ask={briefAsk} bt={briefBt} metBy={metBy} />
          </SidePanel>
          <div ref={midRef} className={`sn-mid${treeOpen ? " tree-open" : ""}${reportOpen ? " report-open" : ""}`}>
            {reportOpen && (
              <Suspense fallback={null}>
                <ReportView
                  folder={opened.folder}
                  project={opened.project.name}
                  building={(opened.current ? opened.buildings.find((x) => x.id === versionOf(curRef))?.building : null) ?? b.building}
                  sub={opened.subdivision}
                  sid={opened.current}
                  designs={designs.map}
                  structure={d.structure}
                  wallsSkipped={!!stepSkip.walls}
                  upToDate={upToDate}
                  running={!!(run.run || running)}
                  criteria={briefCount}
                  checked={metBy?.counted ?? null}
                  settings={settings}
                />
              </Suspense>
            )}
            {treeOpen && (
              <div className="sn-var">
              <TreeView
                tree={tr.tree}
                error={tr.error}
                focus={columnOf(TREE_STEP_OF[step])}
                busy={tr.busy}
                ticked={ticked}
                onTick={tick}
                onGoBack={(id) => void goBack(id)}
                onRename={(id, name) => void tr.rename(id, name)}
                onClose={() => setView("plan")}
              />
              <VariantPreview tree={tr.tree} id={ticked[0] ?? null} busy={tr.busy} onUse={(id) => void goBack(id)} onClose={() => setTicked([])} />
              </div>
            )}
            {siteView.mounted && <div className={`sn-scene${sceneHidden(shownView) ? " sn-off" : ""}`}><SiteLayer v={siteView} s={b} onFind={findBuilding} onPicked={p.say} step={step} editing={!!layer} citySite={step === "building" ? null : citySiteOf(opened.buildings)} design={opened.current ?? null} /></div>}
            {/* one plan across the four steps (R25, H294; studio/still.ts): both canvases stay mounted in one box, a step shows one */}
            <div ref={stackRef} className="sn-stack" onDoubleClick={outline.onDoubleClick} onPointerDownCapture={(e) => (downAt.current = { x: e.clientX, y: e.clientY })} onClickCapture={planClick}>
              {/* while she places her canvas draws her candidates (ui/useFloorTrial.ts), neither the plan in use nor an option;
                  while the options are scored, the option of the flip (studio/runStage.ts herDuringFloor) */}
              <BuildingCanvas hidden={!plans.her.on} meta={flipShown ? flipTag(flipShown, scoredCount, restHere ? { of: b.options.length, why: bestWhy(restHere.key, b.scores, ranked.order, ranked.points, false) } : null) : null} plain={step === "building" && !floorShow.option} readOnly={hasOutline} browse={herPreview || floorShow.option} s={b} shown={shown} chosen={floorShow.inUse ? ((herPreview && !outline.showInUse) || step === "building" ? null : opened.subdivision) : null} inUseFirst={floorShow.inUse && outline.showInUse} chosenId={opened.current} v3={siteView} say={p.say} floor={floorShown} />
            {plans.design && opened.subdivision && (
              <DesignCanvas
                hidden={!plans.design.on}
                building={b.building}
                transform={b.transform}
                setTransform={b.setTransform}
                floor={floorShown}
                fitView={b.fitView}
                sub={optSub3d ?? wallsSub ?? opened.subdivision}
                designs={optSub3d ? NO_DESIGNS : designs.map}
                liveRun={live}
                runWait={aptRunWait}
                modelLoading={aptNow?.id === "apt-model" || wallsNow?.id === "walls-model"}
                sheet={sheetOnCanvas}
                selection={ws.selection}
                onSelect={(selection) => dispatch({ type: "select", selection })}
                comments={comments}
                inContext={inContext}
                onAttach={onAttach}
                onAccept={(id) => void accept([id])}
                onShowCandidate={(apt, proposal) => setCandidates((c) => ({ ...c, [apt]: proposal }))}
                onOpenDesign={openDesign}
                working={workingByApartment(jobs.jobs, ws.current)}
                sid={ws.current}
                onPreview={setPreview}
                outerPreview={outerPreview}
                folder={opened.folder} onDesignsChanged={designs.reload}
                onTouch={b.touch}
                onTakeOut={(apts) => void aptActs.takeOut(apts)}
                onToggleLock={(apts) => void aptActs.toggleLock(apts)}
                onToggleRoomLock={(rooms) => void aptActs.toggleRoomLock(rooms)}
                designsRead={designs.read}
                say={p.say}
                openComment={openComment}
                outlines={plans.outlines ? { line: outline.line, onDone: outline.done } : null}
                onOpenSubdivision={async (id, say) => {
                  if (plans.outlines) outline.saved(id);   // H296: saved from Floor: it stays in Floor, her canvas shows it
                  await p.refresh();   // the new subdivision (Walls, WP4) is listed with its `from`
                  await openSubdivision(id, !design);
                  if (say) p.say(say);
                }}
                wallsView={
                  wOn && wcard && wv && opened.subdivision
                    ? {
                        card: wcard,
                        choice: wv.choice,
                        came: wv.came,
                        base: opened.subdivision,
                        drawn: wallsDrawn,
                        busy: walls.busy === wcard.job,
                        note: walls.notes[wcard.job] ?? null,
                        onSwitch: (c) => setWv((v) => (v ? { ...v, choice: c } : v)),
                        onAccept: (o) => void acceptWalls(wcard.job, o),
                        onNotNow: () => void notNowWalls(wcard.job),
                        onClose: () => void closeWalls(),
                        onOpen: (sid) => void openFromWalls(sid),
                      }
                    : null
                }
              />
            )}
            {/* IN93 (H328): the building's layers over both canvases; the apartment outlines' entry in Floor (H296) */}
            <LayerOverlay s={b} layer={layer} onOpen={(l) => { setLayer(l); setBriefTab("building"); }} onClose={() => setLayer(null)} floor={floorShown} off={!hasOutline || outline.on || !!optPick || shownView !== "plan"} say={p.say} />
            {outline.entry && !optPick && (
              <button type="button" className="st-btn st-btn--sm st-btn--secondary ly-outline-entry" onClick={outline.start} title={tCanvas.editOutlinesTitle}>
                {tCanvas.editOutlines}
              </button>
            )}
            {optPick?.kind === "subdivision" && optOnPlan && (
              <FloorCut floor={floorShown} n={nFloors} shapes={b.building.shapes} offset={stackOffset} camera={b.transform}>
                {(view) => <PlanPreviewLayer tree={tr.tree} id={optPick.id} transform={view} offset={stackOffset} colour={(t) => typeColour(settings, { typeName: t })} />}
              </FloorCut>
            )}
            {optMark && <PreviewMarkLayer view={floorShown ? shiftView(b.transform, stackOffset * floorShown.pose.f) : b.transform} points={optMark.points} tag={optMark.tag} />}
            {pickerOn && <FloorPicker n={nFloors} pick={fv.pick} onPick={fv.setPick} />}
            {plans.missing && (
              <section className="sd-col sd-centre sn-planlayer">
                <div className="sd-viewer viewer-surface sn-missing">
                  <p>{tFrame.noDrawingPlan(ws.current)}</p>
                </div>
              </section>
            )}
            </div>
            {/* D3 round 1 (Q5): while a run goes its status is in the step bar only; the plan keeps the hatch of a
                design being made, without words over it */}
            {inDesign && !stageNow && <div className="sn-indesign" aria-hidden="true" />}
            {/* the chat locked by its PIN: the bar keeps its place and holds the Tasks and the running task's pill alone
                (a running job is not chat); with neither there is no bar (styles/talkbar.css) */}
            <div
              ref={talkRef}
              style={talkWin.style}
              className={chatLock.shown ? `sn-talk${talkOpen ? " open" : ""}${running ? " running" : ""}` : "sn-talk sn-talk-tasks"}
            >
              {!chatLock.shown ? (
                <section className="sn-chat sn-bar2 sn-tasksbar" aria-label={tJobs.tasksName(settings.names.tasks)}>
                  {tasksList}
                  <div className="sn-tbar-row">{taskPill}</div>
                </section>
              ) : <Chat
                beside={tasksList}
                grips={<TalkGrips ctl={talkWin} />}
                done={{ cards: done.cards, unread: done.unread, acts: { designs: designs.map, show: showDone, use: takeDone } }}
                pill={taskPill}
                folder={opened.folder}
                chat={chat}
                jobs={jobs}
                chips={talkChips}
                onRemoveChip={onRemoveChip}
                onSent={() => {
                  setExcluded(new Set());
                  setAttached(new Set());
                  setTalkOpen(true);
                  void comments.reload();
                }}
                onOpenSheet={toggleSheet}
                status={status}
                buildContext={() => ({ ...buildContext(ws.current, talkChips, excluded), ui: screenNow() })}
                escFirst={() => {
                  if (!optPick) return false;
                  letGoOption();
                  return true;
                }}
                storeOpenComment={storeOpenComment}
                onAttachComment={onAttach}
                onUndoSettings={undoSetting}
                walls={{ cards: walls.cards, render: renderWallsCard }}
                open={talkOpen}
                onToggle={() => setTalkOpen((x) => !x)}
                onOpen={() => setTalkOpen(true)}
              />}
            </div>
          </div>
          {/* Options (the project lead, 2026-12-16): the second panel on the right, left of the Performance; folded at
              first, opened only by the architect. Its foot (Apply, Let go) is there while an option is picked */}
          <SidePanel app={PANEL_APP} side="right" slot="right2" title={tOpt.panel} defaultOpen={false} width={panelW.options} open={panels.options} onOpen={(open) => setPanels((x) => panelsAfter(x, "options", open))} badge={optCount} head={!optOff ? <DensitySwitch value={optDensity} onChange={setOptDensity} of={subject.kind === "apartment" ? "apartment" : "floor"} /> : undefined} foot={optFeet}>
            <OptionsPanel
              subject={subject}
              floor={{ generated: genRows, project: treeRows.project, history: treeRows.history, ranking: b.ranking, solving: b.solving, tree: tr.tree, thumbs: optThumbs }}
              apt={aptOpts}
              archive={arch.by}
              density={optDensity}
              picked={optPicked}
              onPick={pickOption}
              onHover={setOptHover}
              onApply={() => { if (optPicked && !optBusy && !choosing) void useOption(optPicked); }}
              note={optNote}
              off={optOff}
            />
          </SidePanel>
          <SidePanel app={PANEL_APP} side="right" title={tPerf.panel} width={panelW.right} open={panels.performance} onOpen={(open) => setPanels((x) => panelsAfter(x, "performance", open))}>
            <PerfPanel
              step={step}
              facts={indicatorFacts}
              upToDate={upToDate}
              s={b}
              shown={shown}
              subdivisions={listSubs}
              current={opened.current}
              choosing={choosing}
              onChoose={() => {
                if (b.browsing) void chooseOption(b.browsing);
              }}
              onOpenSubdivision={(id) => void openSubdivision(id, !design)}
              measures={perf}
              typeApartments={typeApartments}
              runSummary={step === "interiors" || step === "structure" ? runHeadline(step, steps.ctl.data, aptIds, inUse, notOk) : null}
              run={step === "interiors" || step === "structure" ? numbersOf(step) : undefined}
            />
          </SidePanel>
          {ws.sheet && (
            <JobSheet
              job={sheetJob}
              sh={sh}
              onClose={() => openSheet(null)}
              onStop={(id) => void jobs.stop(id)}
              shownOnCanvas={candidates}
              focus={sheetFocus}
              onShowPlan={showPlan}
              onAccept={(ids) => void accept(ids)}
              onAcceptAll={(job) => void acceptAll(job)}
              designs={designs.map}
              typeOf={(apt) => opened?.subdivision?.apartments.find((x) => x.id === apt)?.typeName ?? null}
              walls={
                sheetCard
                  ? {
                      card: sheetCard,
                      ctl: walls,
                      shown: wOn && wv?.job === sheetCard.job ? wv.choice : null,
                      onShow: (o) => void showWalls(sheetCard.job, o),
                      onAccept: (o) => void acceptWalls(sheetCard.job, o),
                      onOpen: (sid) => void openFromWalls(sid),
                      onCanvas: ws.current === sheetCard.from,
                    }
                  : null
              }
            />
          )}
          {docOpen && <ResearchSheet key={`${docOpen.kind}:${docOpen.id}`} folder={opened.folder} doc={docOpen} onClose={closeDoc} />}
        </div>
      )}
      {locksAsk.n !== null && <LocksDialog n={locksAsk.n} onAnswer={locksAsk.answer} />}
      {showDialog && (
        <ProjectDialog
          mode={showDialog}
          root={p.info?.projects_root ?? null}
          canClose={!!opened}
          onNew={(name, f, from) => p.newProject(name, b.building, f, from)}
          onOpen={(f) => p.openProject(f)}
          onClose={() => setDialog(null)}
        />
      )}
      <div className={`st-toast${toastOn ? " on" : ""}${p.toast?.err ? " err" : ""}${toastAt ? " sn-toast-canvas" : ""}`} style={toastAt} role="status">{p.toast?.msg}</div>
    </div>
    </DocSheetContext.Provider>
    </SettingsContext.Provider>
  );
}

/** The column of the tree of variants a step opens it at (the tree's steps keep their numbers: 1 a building version,
 *  2 a subdivision, 3 interiors, 4 structure; studio/tree.ts). */
const TREE_STEP_OF: Record<Step, number> = { building: 1, apartments: 2, interiors: 3, structure: 4 };

/** No interiors: a floor plan previewed in 3D (Options) has none yet. */
const NO_DESIGNS: Record<string, AptDesigns> = {};

/** The tree of variants open in place of the plan (as `treeOpen` in App, for the Esc of building mode). */
