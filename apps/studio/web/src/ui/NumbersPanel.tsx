// Design performance (AP16, AP40, AP46; PERFORMANCE.md sections 2 to 6 and 8; H085, H093, H101, H103, H123): the section
// of the right panel under the Tasks, closed by default (N opens and closes it). Closed, its header says the coverage and
// counts the lines good, ok and bad, each mark a ring while it rests on part of the scope ("9/21 designed ○1 ○1 ○4").
// Open: the scope switch (the selection, a floor, the building); for several apartments the coverage, the types and the
// outline facts in a line each, for one apartment its header and its programme; the Check first, the 8 kept lines (the
// setting `performance.shown`), "More (4)" folded, a sentence for the lines that apply nowhere. Every row: its mark, its
// title over its headline (several: counted in the line's units; one apartment: its value with the target and the rooms
// as references), its histogram of 10 bars to the right (studio/perfHist.ts, the accent of the setting
// `performance.accent`), the eye when it draws on the canvas. Hovering a bar lights its units on the canvas (everything
// else fades) and lists them under the row as references (a click selects the room for the chat; Shift adds); a click on
// a bar holds it and zooms the canvas to its units' apartments (studio/reveal.ts), a second click, another bar or Esc lets
// it go. Opened, a measure shows its chart only; how it is measured stands behind one info button (ui/MeasureInfo.tsx;
// the project lead, 2026-12-16: no summary sentence, no list of issues, no long description). The opened row's
// overlay shows on the canvas; the eye pins it (ui/usePerfOverlay.ts, one at a time; the legend chip's cross closes both,
// and the row folds). The words are made in studio/perfView.ts and studio/perfHist.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { textsIn, useTexts, useLang } from "@spatialtimber/ui/lang";
import { DESIGNS } from "../texts/designs";
import { saidError, serverTables, useSaid } from "../texts/server";
import { sentenceSaid } from "../texts/long";
import { PERF, unitsBound } from "../texts/performance";
import { call } from "../api";
import { ChangedDot, FoldRow, Icon, PerformanceCard, Section, Tag } from "@spatialtimber/ui";
import type { RangeSpec } from "@spatialtimber/ui";
import { entries, itemView, plain } from "../brief/model";
import { BriefFile, fileTouched } from "./BriefPanel";
import type { BriefCtl } from "./useBrief";
import type { Preview } from "../studio/apartment";
import type { PerfUnitValue, PerfUnits, SelectionItem } from "../studio/contract";
import { fillChat } from "../studio/fill";
import { requestReveal } from "../studio/reveal";
import {
  analyticsRequest,
  designRequest,
  pollMs,
  scopeBody,
  scopeKey,
  scopeWords,
  selectionApartments,
} from "../studio/perf";
import type { PerfAnswer, ScopeChoice } from "../studio/perf";
import { targetWords } from "../studio/perfMark";
import { ACCENT, histOf } from "../studio/perfHist";
import type { HistBar } from "../studio/perfHist";
import { panelView } from "../studio/perfView";
import { goalMeasure, goalsByMeasure } from "../studio/goals";
import { MAIN_NAMES, QUALITY_NAMES, figureAndWords, shortValue } from "../studio/perfPanel";
import { apartmentValue, figureShare, keysIn, oneValue, qualitySummary, rangeScale } from "../studio/perfRange";
import type { Range } from "../studio/perfRange";
import { rangeHead, unitFigures } from "../studio/unitFigures";
import type { ShaftCounts } from "../studio/unitFigures";
import { indicesOf, paintOf, unitKey } from "../studio/perfBrush";
import type { RowModel } from "../studio/perfView";
import { setStructure, structureNow } from "../parts/structureLayer";
import { HatchMark } from "./HatchMark";
import "../styles/numbers.css";
import { overlayLineNow, usePerfOverlay } from "./usePerfOverlay";
import type { BarKey, LitUnit } from "./usePerfOverlay";
import { useSettings } from "./useSettings";
import { InfoButton, InfoSection } from "./MeasureInfo";

/** The panel's scope: the whole building. */
const BUILDING: ScopeChoice = { kind: "building" };

/** False while the tab has nothing to show: the tab is then hidden. */
export const NUMBERS_READY = true;

export type PerformanceTabProps = {
  folder: string;
  /** the open subdivision's id */
  subdivision: string;
  selection: SelectionItem[];
  /** sets the canvas's selection (the chat's context, AP13): once a click on an issue or a room word in the panel; the panel lists none since 2026-12-16 */
  onSelect?: (selection: SelectionItem[]) => void;
  /** the design previewed on the canvas in place of the accepted one, if any */
  preview: Preview;
  /** The architect's plan in the editor (EDITOR.md 3.6): it counts for its apartment, marked draft; `stamp` changes with every
   *  check of the draft (App reads it from the editor, `useEditorDraft`) */
  draft?: { apartment: string; stamp: string } | null;
  /** `stamp` of the brief as last read: the numbers are labelled again when it changes */
  briefStamp: string | null;
  /** changes whenever a design is accepted, added or replaced: the numbers are computed again for it */
  designsStamp: string;
  /** open or closed as the right panel keeps it (H101; N and the header toggle it through `onToggle`); without them the
   *  tab keeps its own state, closed at first */
  open?: boolean;
  onToggle?: () => void;
  /** round 2 (R19, H288): the rows of the main section in their order (the rest under "more"); each row a gradient, a
   *  click selects it and draws it on the plan, a small arrow expands its numbers; always open, no eye */
  main?: readonly string[] | null;
  /** the brief, for the goals and the measures file that stand in this panel (the panels' proposal C), and the lines the
   *  studio agent changed in its last answer */
  brief?: BriefCtl;
  touched?: ReadonlySet<string>;
  /** the apartments of the design in use and how many of them have an interior: said once, inside Furnishability */
  furnishable?: { filled: number; of: number } | null;
  /** the answer as it arrives (the panel's indicators read the Check's counts from it) */
  onAnswer?: (a: PerfAnswer | null) => void;
};

function typing(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

type Ctx = {
  one: boolean;
  selection: SelectionItem[];
  select: ((items: SelectionItem[]) => void) | null;
  byType: Record<string, { apartments: number; designed: number }> | null;
  designOf: (apartment: string) => string | null;
  tools: string | null;
  knowledge: string;
  pinned: string | null;
  /** two measures drawn at once (IN79 3B, H294): the rows show their hatch */
  two?: boolean;
  shown: string | null;
  togglePin: (id: string) => void;
  ask: (title: string) => void;
  /** the accent of the bars (the setting `performance.accent`) */
  accent: string;
  /** the bar the pointer is on, the bar held */
  hovered: BarKey | null;
  held: BarKey | null;
  hover: (line: string, bar: HistBar | null) => void;
  hold: (line: string, bar: HistBar) => void;
  /** the brush (IN95, H329): the line brushed and its units' keys; brush a line's units (none: let go); preview units */
  brush?: { line: string; keys: string[] } | null;
  brushTo?: (line: string, u: PerfUnits, keys: string[]) => void;
  /** the one apartment selected (its marker on every histogram), the range set on a measure and its setter */
  apartment?: string | null;
  range?: { line: string; value: Range } | null;
  rangeTo?: (line: string, u: PerfUnits, v: Range | null) => void;
  preview?: (u: PerfUnits | null, idx: readonly number[]) => void;
};

/** The units of a bar as the canvas lights them. */
export const litUnitsOf = (units: readonly PerfUnitValue[]): LitUnit[] => units.map((x) => ({ apartment: x.apartment, room: x.room?.key ?? null }));

/** Under a row, the hovered (else the held) bar's words and its units as references: a click selects the room for the
 *  chat, Shift adds. */
/** How a line is worked out, for the info section of its opened card: its text, whole; its target in words (null
 *  without one); whether no tool computes it. */
export function howOf(r: RowModel, knowledge: Ctx["knowledge"]): { text: string | null; target: string | null; noTool: boolean } {
  if (!r.row) return { text: textsIn(DESIGNS).howCheck, target: null, noTool: false };
  const raw = r.row.text;
  return {
    text: typeof raw === "string" && raw.trim() ? plain(sentenceSaid("measures", r.id, raw)) : null,      // German while it is the standard's (texts/long.ts)
    target: r.target ? targetWords({ target: r.target, value: null, apartment: null, of: 0, mark: "good" }, knowledge) : null,
    noTool: r.row.status !== "tool",
  };
}

/** One analysis as one object (the Performance panel, 2026-12-15): ui's PerformanceCard in its row look with ui's range
 *  bar. Folded it shows the building's figure and one bar (how good the units are together, longer is better).
 *  Pointing at it previews the measure on the plan; a click keeps it (the one selected mark) and opens it into the
 *  histogram of its units over the measure's ramp, with a marker at the selected apartment's value; a range dragged on
 *  the ramp keeps the units in it coloured on the plan and in 3D and lets the rest step back (the brush of IN95, through
 *  ui's range). Under the scale a row of plain figures, of the building or of the range (studio/unitFigures.ts). A second click on its head lets it go; Shift and a click adds it as a second measure beside the first,
 *  drawn with the hatch the other way (IN79 3B, H294). `goal`: the goal of the brief that aims at it, as a tag. */
function MeasureCard({ r, c, on, second = false, onPoint, onSelect, goal = null }: { r: RowModel; c: Ctx; on: boolean; second?: boolean; onPoint: (on: boolean) => void; onSelect: (add: boolean) => void; goal?: string | null }) {
  const t = useTexts(DESIGNS);
  const say = useSaid();
  const [info, setInfo] = useState(false);
  const name = QUALITY_NAMES[r.id] ?? MAIN_NAMES[r.id] ?? r.title.replace(/[.\s]+$/, "");
  const kept = on || second;
  const u = r.units;
  const scale = useMemo(() => (u && u.values.length ? rangeScale(u) : null), [u]);
  const only = u && !scale ? oneValue(u) : null;      // one value everywhere: the opened card says it and draws no scale
  const shift = useRef(false);
  const mine = c.brush && c.brush.line === r.id ? c.brush.keys : null;
  const range = mine && c.range && c.range.line === r.id ? c.range.value : null;
  const marker = u && c.apartment ? apartmentValue(u, c.apartment) : null;
  const how = howOf(r, c.knowledge);
  const toggleInfo = () => setInfo((x) => !x);
  const spec: RangeSpec | undefined = scale && u
    ? { ...scale, ramp: "measure", marker, markerLabel: c.apartment ?? undefined, value: range, onChange: (v) => c.rangeTo?.(r.id, u, v), figures: unitFigures(r.id, u, range, (r.row as { shafts?: ShaftCounts } | null)?.shafts), figuresHead: rangeHead(u, range) ?? undefined }
    : undefined;
  return (
    <li className={`ms st-ar-perf-item${kept ? " on" : ""}${r.quiet ? " quiet" : ""}`} data-measure={r.id} title={kept ? undefined : t.measureTitle(name, r.why)} onPointerEnter={() => onPoint(true)} onPointerLeave={() => onPoint(false)} onClickCapture={(e) => { shift.current = e.shiftKey; }}>
      <PerformanceCard
        look="row"
        bar="range"
        selected={kept}
        share={u ? figureShare(u) : null}
        label={
          <>
            {name}
            {c.two && kept && <HatchMark way={second ? "b" : "a"} />}
            {goal && <> <Tag title={t.goalAims(goal)}>{t.goal}</Tag></>}
          </>
        }
        {...figureAndWords(unitsBound(shortValue(r.headline)))}
        range={spec}
        meter={kept && only ? <></> : undefined}
        compare={kept ? only?.words : r.quiet ? r.why || undefined : undefined}
        action={kept ? <InfoButton open={info} onToggle={toggleInfo} /> : undefined}
        onClick={() => onSelect(shift.current)}
      />
      {/* opened, the card shows its chart only (the project lead, 2026-12-16): how it is measured behind the info button */}
      {kept && info && (
        <InfoSection text={how.text} target={how.target}>
          {how.noTool && r.row && (
            <div className="nm-notool">
              {r.row.no_tool && <span className="nm-help">{say(r.row.no_tool, r.row.no_tool_code)}</span>}
              <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => c.ask(r.title)}><Icon name="send" /> 
                {t.askAnalytics}
              </button>
            </div>
          )}
        </InfoSection>
      )}
    </li>
  );
}

/** The Design performance tab under the Tasks list (closed by default; N opens and closes it). */
export function PerformanceTab(props: PerformanceTabProps) {
  const S = useSettings();
  const t = useTexts(DESIGNS);
  const { folder, subdivision, selection, preview, draft = null, briefStamp, designsStamp, onSelect } = props;
  const [own, setOwn] = useState(false);
  const r2 = !!props.main;
  const open = r2 || (props.open ?? own);
  const toggleRef = useRef<() => void>(() => undefined);
  toggleRef.current = props.onToggle ?? (() => setOwn((x) => !x));
  // one object per analysis reads the whole building; a selected apartment shows inside it (its marker, its line)
  const choice: ScopeChoice = BUILDING;
  const [answer, setAnswer] = useState<PerfAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const asked = useRef(0);
  const ol = usePerfOverlay();
  // the range on a measure's ramp is the store's (ui/usePerfOverlay.ts `range`): the chat's view commands set it too
  const range = ol.range;

  // N opens and closes the tab (not while typing)
  useEffect(() => {
    if (!NUMBERS_READY || r2) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target)) {
        e.preventDefault();
        toggleRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const scope = scopeBody(choice, selection);
  const key = scopeKey(choice, selection);
  const pv = preview ? { apartment: preview.apartment, design: preview.proposal } : null;
  const load = useCallback(async () => {
    if (!scope) return null;
    const n = ++asked.current;
    try {
      const a = await call<PerfAnswer>("performance", { folder, subdivision, scope, ...(pv ? { preview: pv } : {}), ...(draft ? { draft: draft.apartment } : {}) });
      if (n !== asked.current) return null;
      setAnswer(a);
      setError(null);
      return a;
    } catch (e) {
      if (n !== asked.current) return null;
      setError(saidError(e));
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, subdivision, key, pv?.apartment, pv?.design, draft?.stamp]);

  // asked again when the scope, a preview, the designs or the brief change; then soon while designs are computed,
  // else slowly (a brief changed in the chat); closed, only slowly, for the counts of its header
  useEffect(() => {
    if (!scope) return;
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const a = await load();
      if (alive) t = setTimeout(() => void tick(), open ? pollMs(a) : Math.max(15000, pollMs(a)));
    };
    void tick();
    return () => {
      alive = false;
      if (t) clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, load, briefStamp, designsStamp]);

  // worded again when the language changes and when the server's tables of that language arrive
  const lang = useLang();
  useSaid();
  const tables = serverTables(lang);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(() => (answer ? panelView(answer, { shown: S.performance.shown, selection, main: props.main ?? null }) : null), [answer, S.performance.shown, selection, props.main, lang, tables]);
  const onAnswer = props.onAnswer;
  useEffect(() => {
    onAnswer?.(answer);
  }, [answer, onAnswer]);
  const overlayRows = useMemo(() => new Set([...(view?.rows ?? []), ...(view?.more ?? [])].filter((r) => r.overlay).map((r) => r.id)), [view]);

  // the overlay covers the panel's scope (the canvas reads it from the one overlay line, P3)
  useEffect(() => {
    ol.setScope(scope);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // the expanded row's overlay shows while the panel is open (a row without an overlay leaves a pinned one shown)
  // (round 2: a click selects a row and draws it, the arrow only expands its numbers: an expanded row draws nothing)
  const lineNow = !r2 && open && openRow && overlayRows.has(openRow) ? openRow : null;
  useEffect(() => {
    ol.setLine(lineNow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineNow]);
  useEffect(() => () => ol.setLine(null), []);   // eslint-disable-line react-hooks/exhaustive-deps

  // the histograms (PERFORMANCE.md 8.2): a hovered bar lights its units on the canvas, a held one keeps them lit; Esc
  // lets a held bar go, closing the panel lets both go; a held bar's units follow the answer read again
  const accent = S.performance.accent || ACCENT;
  const barUnits = (line: string, bar: number, v: typeof view = view): PerfUnitValue[] | null => {
    const r = [...(v?.rows ?? []), ...(v?.more ?? [])].find((x) => x.id === line);
    return r?.units ? histOf(r.units, accent).bars[bar]?.units ?? null : null;
  };
  useEffect(() => {
    if (!ol.held) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !typing(e.target)) ol.releaseBar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ol.held?.line, ol.held?.bar]);
  useEffect(() => {
    if (!ol.held) return;
    const us = barUnits(ol.held.line, ol.held.bar);
    ol.refreshHeld(us ? litUnitsOf(us) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  useEffect(() => {
    if (open) return;
    ol.hoverBar(null);
    ol.releaseBar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(
    () => () => {
      ol.hoverBar(null);
      ol.releaseBar();
    },
    [],   // eslint-disable-line react-hooks/exhaustive-deps
  );
  // the brush (IN95, H329): the plan colours the measure shown unit by unit along its strip (`paint`); the brushed units
  // follow the answer read again (a unit gone is left out); Esc lets the brush go; closing the panel lets it go
  const allRows = useMemo(() => [...(view?.rows ?? []), ...(view?.more ?? [])], [view]);
  const shownRow = r2 && ol.line ? allRows.find((x) => x.id === ol.line) ?? null : null;
  useEffect(() => {
    const u = shownRow?.units;
    ol.setPaint(shownRow && u && u.values.length ? paintOf(shownRow.id, MAIN_NAMES[shownRow.id] ?? shownRow.title.replace(/\.$/, ""), u) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownRow]);
  useEffect(() => {
    const b = ol.brush;
    if (!b) return;
    const u = allRows.find((x) => x.id === b.line)?.units;
    if (!u) return;
    const idx = indicesOf(u, b.keys);
    ol.refreshBrush(idx.map((i) => unitKey(u.values[i])), litUnitsOf(idx.map((i) => u.values[i])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allRows]);
  useEffect(() => {
    if (!ol.brush) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !typing(e.target)) ol.clearBrush();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!ol.brush]);
  useEffect(
    () => () => {
      ol.setPaint(null);
      ol.clearBrush();
      ol.pointMeasure(null);
    },
    [],   // eslint-disable-line react-hooks/exhaustive-deps
  );
  // the brush let go elsewhere (Esc, the measure let go): the range goes with it (the store's rule)
  // the legend chip's cross closed the expanded row's overlay: the row folds
  const lastExpanded = useRef<string | null>(null);
  useEffect(() => {
    if (open && openRow && ol.expanded === null && lastExpanded.current === openRow) setOpenRow(null);
    lastExpanded.current = ol.expanded;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ol.expanded]);

  if (!NUMBERS_READY) return null;
  const apts = selectionApartments(selection);
  const one = apts.length === 1 ? apts[0] : null;
  const words = scopeWords(choice, selection);
  const ask = (title: string) => {
    const text = analyticsRequest(title, words);
    setSaid(fillChat(text) ? null : textsIn(DESIGNS).chatWaits(text));   // the chat's own way in (studio/fill.ts)
  };
  const askDesign = () => {
    const text = designRequest(words, view?.without ?? []);
    setSaid(fillChat(text) ? null : textsIn(DESIGNS).chatWaits(text));
  };
  const select = onSelect
    ? (items: SelectionItem[]) => {
        onSelect(items);
        requestReveal(items);   // the canvas pans and zooms to it when it is off screen or very small (5.3)
      }
    : null;
  const designs = new Map((answer?.apartments ?? []).map((x) => [x.apartment, x.design]));
  const ctx: Ctx = {
    one: !!view?.one,
    selection,
    select,
    byType: answer?.coverage?.by_type ?? null,
    designOf: (a) => {
      const d = designs.get(a) ?? null;
      return d && d !== "draft" ? d : null;
    },
    tools: answer?.tools ?? null,
    knowledge: S.names.knowledge,
    pinned: ol.pinned,
    two: !!ol.second,
    shown: ol.line,
    togglePin: ol.togglePin,
    ask,
    accent,
    hovered: ol.hovered,
    held: ol.held,
    hover: (line, b) => ol.hoverBar(b ? { line, bar: b.index } : null, b ? litUnitsOf(b.units) : []),
    brush: ol.brush,
    apartment: one,
    range,
    rangeTo: (line, u, v) => {
      // the range brushes the units in it: they keep their colour on the plan and in 3D, the rest steps back
      if (!v) {
        ol.clearBrush();
        return;
      }
      const keys = keysIn(u, v);
      ol.brushRange(line, v, keys, litUnitsOf(indicesOf(u, keys).map((i) => u.values[i])));
    },
    brushTo: (line, u, keys) => ol.setBrush(line, keys, litUnitsOf(indicesOf(u, keys).map((i) => u.values[i]))),
    preview: (u, idx) => ol.previewUnits(u && idx.length ? litUnitsOf(idx.map((i) => u.values[i])) : null),
    hold: (line, b) => {
      // a click holds the bar and zooms the canvas to its units' apartments; a second click lets it go
      if (ol.holdBar({ line, bar: b.index }, litUnitsOf(b.units)) && b.units.length)
        requestReveal(
          b.units.map((x) => ({ apartment: x.apartment, room: x.room, design: x.design && x.design !== "draft" ? x.design : designs.get(x.apartment) ?? null })),
          true,
        );
    },
  };

  if (r2) {
    const goals = goalsByMeasure(props.brief?.view?.files?.goals);
    const gRows = (list: RowModel[]) => (
      <ul className="ms-rows st-ar-perf-list">
        {list.map((r) => (
          <MeasureCard
            key={r.id}
            r={r}
            c={ctx}
            on={ol.pinned === r.id}
            second={ol.second === r.id}
            onPoint={(on) => (on ? ol.pointMeasure(r.id) : overlayLineNow().pointed === r.id && ol.pointMeasure(null))}
            onSelect={(add) => {
              // one analysis is kept at a time: keeping this one lets a kept Structure or Material go
              if (structureNow().util || structureNow().material) setStructure({ util: false, range: null, material: false });
              ol.pickMeasure(r.id, add);
            }}
            goal={goals[r.id] ?? null}
          />
        ))}
      </ul>
    );
    const more = view ? view.more : [];
    const beyond = more.filter((r) => r.mark === "bad").length;
    const n = answer?.scope.apartments.length ?? 0;
    const files = props.brief?.view?.files;
    const filesChanged = !!props.brief && !!props.touched && (fileTouched("goals", files?.goals, props.touched) || fileTouched("measures", files?.measures, props.touched));
    const keptName = ol.pinned ? QUALITY_NAMES[ol.pinned] ?? MAIN_NAMES[ol.pinned] ?? allRows.find((x) => x.id === ol.pinned)?.title.replace(/[.\s]+$/, "") ?? null : null;
    return (
      <Section
        title={t.quality}
        fold
        defaultOpen
        tag={one ?? (n ? t.allN(n) : undefined)}
        summary={view ? qualitySummary(view.rows, view.status) : undefined}
      >
        {/* no hint line under the title (the project lead, 2026-12-16: it made the measures jump on every click): the
            words stand as the list's tooltip, so keeping or letting go of a measure moves no row above it */}
        <div className="st-rows pf-r2" aria-label={t.quality} title={view && !view.nothing ? (keptName ? t.keptShown(keptName) : textsIn(PERF).measuresHint) : undefined}>
          {error && <div className="st-alert st-alert--warning nm-alert">{error}</div>}
          {said && <div className="st-alert st-alert--warning nm-alert">{said}</div>}
          {view?.nothing && (
            <div className="pf-ask">
              <p>{t.nothingDesigned}</p>
              <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={askDesign}><Icon name="send" /> {t.askDesign}</button>
            </div>
          )}
          {view && !view.nothing && (
            <>
              {gRows(view.rows)}
              {more.length > 0 && (
                <FoldRow title={t.moreMeasures(more.length)} summary={beyond ? t.beyondThreshold(beyond) : ""} open={moreOpen} onOpen={setMoreOpen}>
                  {gRows(more)}
                </FoldRow>
              )}
              {view.na && <p className="pf-na">{view.na}</p>}
            </>
          )}
          {props.brief && props.touched && (
            <FoldRow
              title={<>{filesChanged && <ChangedDot title={t.changedByAgent} />}{filesChanged ? " " : ""}{t.goalsAndMeasures}</>}
              summary={files ? `${entries("goals", files.goals?.counts.ticked ?? 0)} · ${entries("measures", files.measures?.counts.ticked ?? 0)}` : ""}
              summaryOpen={t.fromBrief}
            >
              <h4 className="st-sec pk-sub"><span>{t.goals}</span></h4>
              <BriefFile b={props.brief} file="goals" touched={props.touched} tagOf={(it) => { const m = goalMeasure(itemView(it).title); return m ? <Tag title={t.goalMeasureTitle}>{(QUALITY_NAMES[m] ?? MAIN_NAMES[m] ?? m).replace(/ \(.*$/, "")}</Tag> : undefined; }} />
              <h4 className="st-sec pk-sub"><span>{t.measures}</span></h4>
              <BriefFile b={props.brief} file="measures" touched={props.touched} />
            </FoldRow>
          )}
        </div>
      </Section>
    );
  }
  return null;
}
