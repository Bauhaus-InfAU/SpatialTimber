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
// it go. Expanded: the issues as references (Select all), the line's text and how it is computed. The expanded row's
// overlay shows on the canvas; the eye pins it (ui/usePerfOverlay.ts, one at a time; the legend chip's cross closes both,
// and the row folds). The words are made in studio/perfView.ts and studio/perfHist.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import { ApiError, call } from "../api";
import { ChangedDot, FoldRow, Icon, PerformanceCard, Section, Tag, ValueRow } from "@spatialtimber/ui";
import { entries, itemView, plain } from "../brief/model";
import { BriefFile, fileTouched } from "./BriefPanel";
import type { BriefCtl } from "./useBrief";
import type { Preview } from "../studio/apartment";
import type { PerfIssue, PerfUnitValue, PerfUnits, SelectionItem } from "../studio/contract";
import { fillChat } from "../studio/fill";
import { requestReveal } from "../studio/reveal";
import { toolLabel } from "../studio/toolcard";
import {
  analyticsRequest,
  choiceKey,
  defaultScope,
  designRequest,
  followSelection,
  issueItem,
  issueTouches,
  keepScope,
  pollMs,
  refSelect,
  scopeBody,
  scopeKey,
  scopeOptions,
  scopeWords,
  selectAll,
  selectionKey,
} from "../studio/perf";
import type { PerfAnswer, ScopeChoice } from "../studio/perf";
import { targetWords } from "../studio/perfMark";
import { ACCENT, histOf } from "../studio/perfHist";
import type { HistBar } from "../studio/perfHist";
import { CHECK, panelView } from "../studio/perfView";
import { goalMeasure, goalsByMeasure } from "../studio/goals";
import { MAIN_NAMES, measuresLead, shortValue } from "../studio/perfPanel";
import { indicesOf, merge, nearestTick, paintOf, pickRange, pickWords, rampColour, stripOf, tickTitle, unitKey } from "../studio/perfBrush";
import type { Strip } from "../studio/perfBrush";
import type { RowModel } from "../studio/perfView";
import { HatchMark } from "./HatchMark";
import { Fold } from "./SheetTask";
import "../styles/numbers.css";
import { overlayLineNow, usePerfOverlay } from "./usePerfOverlay";
import type { BarKey, LitUnit } from "./usePerfOverlay";
import { useSettings } from "./useSettings";

/** False while the tab has nothing to show: the tab is then hidden. */
export const NUMBERS_READY = true;

/** Issues listed in an expanded row before "and n more". */
const ISSUES_SHOWN = 12;

export type PerformanceTabProps = {
  folder: string;
  /** the open subdivision's id */
  subdivision: string;
  selection: SelectionItem[];
  /** sets the canvas's selection (the chat's context, AP13): a click on an issue, a room word, a dot or Select all */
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
  preview?: (u: PerfUnits | null, idx: readonly number[]) => void;
};

/** The units of a bar as the canvas lights them. */
export const litUnitsOf = (units: readonly PerfUnitValue[]): LitUnit[] => units.map((x) => ({ apartment: x.apartment, room: x.room?.key ?? null }));

/** Under a row, the hovered (else the held) bar's words and its units as references: a click selects the room for the
 *  chat, Shift adds. */
/** An issue as a reference: a click selects its room (or apartment) on the canvas; Shift adds. */
function Ref({ i, c, withId }: { i: PerfIssue; c: Ctx; withId: boolean }) {
  const touch = issueTouches(i, c.selection);
  return (
    <button
      type="button"
      className={`pf-ref k-${i.kind}${touch ? " touch" : ""}`}
      disabled={!c.select}
      onClick={(e) => c.select?.(refSelect(c.selection, issueItem(i), e.shiftKey))}
      title={`Select ${i.room ? `${i.apartment} · ${i.room.name}` : i.apartment} on the canvas for the chat (Shift adds)`}
    >
      {withId ? `${i.apartment} · ${i.words}` : i.words}
    </button>
  );
}

function Issues({ r, c }: { r: RowModel; c: Ctx }) {
  const [all, setAll] = useState(false);
  if (!r.issues.length) return null;
  const list = all ? r.issues : r.issues.slice(0, ISSUES_SHOWN);
  const rest = r.issues.length - list.length;
  const capped = r.issuesTotal > r.issues.length;
  return (
    <div className="pf-issues">
      <p className="pf-small">{r.issuesTotal === 1 ? "1 issue" : `${r.issuesTotal} issues`}, worst first{c.select ? "; a click selects the room for the chat" : ""}:</p>
      <ul>
        {list.map((i, k) => (
          <li key={k}>
            <Ref i={i} c={c} withId={!c.one} />
          </li>
        ))}
      </ul>
      <p className="pf-issues-end">
        {rest > 0 && (
          <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => setAll(true)}><Icon name="more" /> 
            and {rest} more
          </button>
        )}
        {capped && <span className="pf-small"> the {r.issues.length} worst of {r.issuesTotal} are listed</span>}
        {c.select && r.issues.length > 1 && (
          <button type="button" className="st-btn st-btn--secondary st-btn--sm pf-all" onClick={(e) => c.select?.(selectAll(c.selection, r.issues, e.shiftKey))} title="Select every room of these issues for the chat (Shift adds)"><Icon name="select" /> 
            Select all ({r.issues.length})
          </button>
        )}
      </p>
    </div>
  );
}

/** How a line is computed, in small type: its text folded, its target in words, the tool and its version. */
function How({ r, c }: { r: RowModel; c: Ctx }) {
  if (!r.row) return <p className="pf-how pf-by">The tools' check of each design against the criteria, in the edit card's words{c.tools ? ` (${c.tools})` : ""}.</p>;
  const row = r.row;
  const raw = row.text;
  const text = typeof raw === "string" && raw.trim() ? plain(raw) : null;
  const by = toolLabel(row as { from?: string | null; tool?: string | null });
  const noTool = row.status !== "tool";
  return (
    <>
      {text && <Fold text={text} max={200} className="pf-text" />}
      <p className="pf-how">{targetWords({ target: r.target, value: null, apartment: null, of: 0, mark: r.target ? "good" : "none" }, c.knowledge)}</p>
      <p className="pf-how pf-by">
        {by ? `${by[0].toUpperCase()}${by.slice(1)}.` : row.from === "agent" ? "Computed by an agent." : noTool ? "No tool computes this line." : `Computed by the studio's tools${c.tools ? ` (${c.tools})` : ""}.`}
        {row.counts.stale > 0 && " Some values are of an older tool version and are computed again."}
      </p>
      {noTool && (
        <div className="nm-notool">
          {row.no_tool && <span className="nm-help">{row.no_tool}</span>}
          <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => c.ask(r.title)}><Icon name="send" /> 
            Ask for an analytics task
          </button>
        </div>
      )}
    </>
  );
}

function Expanded({ r, c }: { r: RowModel; c: Ctx }) {
  return (
    <div className="pf-exp">
      {r.row?.detail && <p className="pf-how">{r.row.detail}</p>}
      <Issues r={r} c={c} />
      <How r={r} c={c} />
    </div>
  );
}

/** The strip's sizes in px: the gradient bar, a tick and the rows ticks stack in above it, the pointer's slack. */
const STRIP = { bar: 5, tickW: 3, tickH: 5, row: 6, click: 4, near: 7 } as const;

/** A measure's strip (IN95, H329; studio/perfBrush.ts): one tick per unit with a value, placed from good (left) to bad
 *  (right) on the shared gradient, the threshold marked and the bad side hatched, a line's bands marked (Shafts); a drag
 *  brushes a range, a click picks the tick under the pointer, Shift adds, a click on the empty strip lets go; hovering
 *  previews the units on the plan. The pick is said in words under the strip. */
function MeasureStrip({ r, c }: { r: RowModel; c: Ctx }) {
  const u = r.units;
  const s: Strip | null = useMemo(() => (u && u.values.length ? stripOf(u) : null), [u]);
  const box = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<{ x0: number; x1: number; add: boolean } | null>(null);
  const [hov, setHov] = useState<number[]>([]);
  const mine = c.brush && c.brush.line === r.id ? c.brush.keys : null;
  const picked = useMemo(() => (u && mine ? indicesOf(u, mine) : []), [u, mine]);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  if (!u || !s) return <span className="ms-gr none" aria-hidden="true"><span className="bar" /></span>;
  const h = STRIP.bar + 2 + s.rows * STRIP.row;
  const at = (e: { clientX: number; clientY: number }) => {
    const b = box.current!.getBoundingClientRect();
    const fromBottom = b.bottom - e.clientY - STRIP.bar - 1;
    return { x: (e.clientX - b.left) / Math.max(1, b.width), w: Math.max(1, b.width), row: fromBottom < 0 ? 0 : Math.floor(fromBottom / STRIP.row) };
  };
  const show = (idx: number[]) => {
    setHov(idx);
    c.preview?.(idx.length ? u : null, idx);
  };
  const keysOf = (idx: readonly number[]) => idx.map((i) => unitKey(u.values[i]));
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    box.current?.setPointerCapture?.(e.pointerId);
    const p = at(e);
    setDrag({ x0: p.x, x1: p.x, add: e.shiftKey });
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const p = at(e);
    if (drag) {
      setDrag({ ...drag, x1: p.x });
      show(Math.abs(p.x - drag.x0) * p.w < STRIP.click ? [] : pickRange(s, drag.x0, p.x));
      return;
    }
    const i = nearestTick(s, p.x, p.row, STRIP.near / p.w);
    if ((i === null && hov.length) || (i !== null && (hov.length !== 1 || hov[0] !== i))) show(i === null ? [] : [i]);
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const p = at(e);
    setDrag(null);
    box.current?.releasePointerCapture?.(e.pointerId);
    const add = drag.add || e.shiftKey;
    let idx: number[];
    if (Math.abs(p.x - drag.x0) * p.w < STRIP.click) {
      const i = nearestTick(s, p.x, p.row, STRIP.near / p.w);
      if (i === null) {
        // a click on the empty strip lets the brush go (with Shift it keeps it)
        if (!add) c.brushTo?.(r.id, u, []);
        return;
      }
      idx = [i];
    } else idx = pickRange(s, drag.x0, p.x);
    c.brushTo?.(r.id, u, merge(mine ?? [], keysOf(idx), add));
    show([]);
  };
  const onLeave = () => {
    if (!drag) show([]);
  };
  const name = MAIN_NAMES[r.id] ?? r.title;
  const lo = drag ? Math.min(drag.x0, drag.x1) : 0;
  const words = hov.length && !drag ? pickWords(u, hov) : drag ? pickWords(u, hov) : "";
  const pickedWords = picked.length ? pickWords(u, picked) : "";
  return (
    <span className="ms-stripcol">
      <div
        ref={box}
        className={`ms-gr${s.thr === null ? " rel" : ""}${picked.length ? " picking" : ""}`}
        style={{ height: h }}
        role="group"
        aria-label={`${name}: ${s.ticks.length} ${s.ticks.length === 1 ? u.unit : u.units} from good to bad; drag to pick a range, click a tick, Shift adds, Esc lets go`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onLeave}
        onPointerCancel={() => {
          setDrag(null);
          show([]);
        }}
      >
        <span className="bar" style={{ height: STRIP.bar }} />
        {s.thr !== null && s.ticks.some((k) => k.miss) && <span className="ov" style={{ left: `${s.thr * 100}%`, height: STRIP.bar }} />}
        {s.thr !== null && <span className="th" style={{ left: `${s.thr * 100}%` }} title="the threshold" />}
        {s.marks.map((m, k) => (
          <span key={`m${k}`} className="mk" style={{ left: `${m.x * 100}%` }} title={`up to here: ${m.words}`} />
        ))}
        {s.ticks.map((k) => (
          <span
            key={k.i}
            className={`dt${k.miss ? " miss" : ""}${pickedSet.has(k.i) ? " sel" : ""}${hov.includes(k.i) ? " hov" : ""}`}
            style={{ left: `${k.x * 100}%`, bottom: STRIP.bar + 1 + k.row * STRIP.row, background: rampColour(k.t, k.miss) }}
            title={tickTitle(u, k.i)}
          />
        ))}
        {drag && Math.abs(drag.x1 - drag.x0) > 0 && <span className="br" style={{ left: `${lo * 100}%`, width: `${Math.abs(drag.x1 - drag.x0) * 100}%` }} />}
      </div>
      {(pickedWords || words) && (
        <span className="ms-pick" aria-live="polite">
          {words && words !== pickedWords ? <span className="pv">{words}</span> : <span>{pickedWords}</span>}
          {pickedWords && (
            <button type="button" className="ms-clear" onClick={() => c.brushTo?.(r.id, u, [])} title="Let the pick go (Esc)" aria-label="Let the pick go">
              ×
            </button>
          )}
        </span>
      )}
    </span>
  );
}

/** A measure as one card (R19, H288; IN95, H329; the panels' proposal C, 2026-12-15): ui's PerformanceCard in its row
 *  look, with the studio's brushable strip (`MeasureStrip`, unchanged) as its bar. The name is the button: pointing at
 *  the card previews the measure on the plan, a click on the name keeps it (the one selected mark) and opens its
 *  numbers under the card, a second click lets it go; Shift and a click adds it as a second measure beside the first,
 *  drawn with the hatch the other way (IN79 3B, H294). `goal`: the goal of the brief that aims at this measure, as a tag.
 *  The card is not a button as a whole, because the strip in it takes the pointer for the brush. */
function MeasureCard({ r, c, on, second = false, onPoint, onSelect, goal = null }: { r: RowModel; c: Ctx; on: boolean; second?: boolean; onPoint: (on: boolean) => void; onSelect: (add: boolean) => void; goal?: string | null }) {
  const name = MAIN_NAMES[r.id] ?? r.title;
  const kept = on || second;
  return (
    <li className={`ms${kept ? " on" : ""}${r.quiet ? " quiet" : ""}`} data-measure={r.id} onPointerEnter={() => onPoint(true)} onPointerLeave={() => onPoint(false)}>
      <PerformanceCard
        look="row"
        selected={kept}
        share={null}
        label={
          <>
            <button
              type="button"
              className="ms-main"
              onClick={(e) => onSelect(e.shiftKey)}
              aria-pressed={kept}
              aria-expanded={kept}
              title={kept ? `${name}: kept on the plan; click to let it go` : `${name}: pointing previews it on the plan, a click keeps it; Shift and click to add it beside the one shown. ${r.why}`}
            >
              {name}
            </button>
            {c.two && kept && <HatchMark way={second ? "b" : "a"} />}
            {goal && <> <Tag title={`A goal of the brief aims at this measure: ${goal}`}>goal</Tag></>}
          </>
        }
        value={<span className="ms-vl" title={r.headline}>{shortValue(r.headline)}</span>}
        meter={<MeasureStrip r={r} c={c} />}
        compare={kept ? "Kept on the plan. Click its name again to let go." : undefined}
      />
      {kept && (
        <div className="ms-xp">
          <p className="pf-words">{r.headline}</p>
          <Expanded r={r} c={c} />
        </div>
      )}
    </li>
  );
}

/** The Design performance tab under the Tasks list (closed by default; N opens and closes it). */
export function PerformanceTab(props: PerformanceTabProps) {
  const S = useSettings();
  const { folder, subdivision, selection, preview, draft = null, briefStamp, designsStamp, onSelect } = props;
  const [own, setOwn] = useState(false);
  const r2 = !!props.main;
  const open = r2 || (props.open ?? own);
  const toggleRef = useRef<() => void>(() => undefined);
  toggleRef.current = props.onToggle ?? (() => setOwn((x) => !x));
  const [choice, setChoice] = useState<ScopeChoice>(() => defaultScope(selection));
  const [answer, setAnswer] = useState<PerfAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const asked = useRef(0);
  /** the selection the panel made itself (a reference): it keeps the scope */
  const mine = useRef<string | null>(null);
  const selKey = useMemo(() => selectionKey(selection), [selection]);
  const ol = usePerfOverlay();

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

  // the tab follows the selection: a new one is shown, an emptied one falls back to the building; the one the panel
  // made itself keeps the scope, so the list clicked in stays (the mark is used once: a later selection is the canvas's)
  useEffect(() => {
    const byPanel = mine.current !== null && mine.current === selKey;
    mine.current = null;
    setChoice((c) => followSelection(c, selection, byPanel));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);
  useEffect(() => {
    if (open) setChoice(defaultScope(selection));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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
      setError(e instanceof ApiError || e instanceof Error ? e.message : String(e));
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

  const view = useMemo(() => (answer ? panelView(answer, { shown: S.performance.shown, selection, main: props.main ?? null }) : null), [answer, S.performance.shown, selection, props.main]);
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
  // the legend chip's cross closed the expanded row's overlay: the row folds
  const lastExpanded = useRef<string | null>(null);
  useEffect(() => {
    if (open && openRow && ol.expanded === null && lastExpanded.current === openRow) setOpenRow(null);
    lastExpanded.current = ol.expanded;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ol.expanded]);

  if (!NUMBERS_READY) return null;
  const options = scopeOptions(answer?.floors ?? [], selection, choice);
  const words = scopeWords(choice, selection);
  const ask = (title: string) => {
    const text = analyticsRequest(title, words);
    setSaid(fillChat(text) ? null : `The chat waits for an answer; ask later: ${text}`);   // the chat's own way in (studio/fill.ts)
  };
  const askDesign = () => {
    const text = designRequest(words, view?.without ?? []);
    setSaid(fillChat(text) ? null : `The chat waits for an answer; ask later: ${text}`);
  };
  const select = onSelect
    ? (items: SelectionItem[]) => {
        mine.current = selectionKey(items);
        setChoice((c) => keepScope(c, selection));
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
  const scopeLabel = options.find((o) => o.key === choiceKey(choice))?.label ?? answer?.scope.label ?? "";

  if (r2) {
    const goals = goalsByMeasure(props.brief?.view?.files?.goals);
    const gRows = (list: RowModel[]) => (
      <ul className="ms-rows">
        {list.map((r) => (
          <MeasureCard
            key={r.id}
            r={r}
            c={ctx}
            on={ol.pinned === r.id}
            second={ol.second === r.id}
            onPoint={(on) => (on ? ol.pointMeasure(r.id) : overlayLineNow().pointed === r.id && ol.pointMeasure(null))}
            onSelect={(add) => ol.pickMeasure(r.id, add)}
            goal={goals[r.id] ?? null}
          />
        ))}
      </ul>
    );
    // one apartment: its criteria check stands first (it is among "more" for several)
    const check = view?.one ? [...view.rows, ...view.more].find((r) => r.id === CHECK) ?? null : null;
    const more = view ? view.more.filter((r) => r !== check) : [];
    const beyond = more.filter((r) => r.mark === "bad").length;
    const n = answer?.scope.apartments.length ?? 0;
    const lead = view && !view.nothing ? measuresLead({ one: view.one, status: view.status, scope: scopeLabel, kept: ol.pinned ? MAIN_NAMES[ol.pinned] ?? allRows.find((x) => x.id === ol.pinned)?.title.replace(/\.$/, "") ?? null : null }) : "";
    const files = props.brief?.view?.files;
    const filesChanged = !!props.brief && !!props.touched && (fileTouched("goals", files?.goals, props.touched) || fileTouched("measures", files?.measures, props.touched));
    return (
      <Section
        title={view?.one && view.apartment ? `Apartment ${view.apartment}` : "Apartments"}
        fold
        tag={view?.one ? undefined : n ? (choice.kind === "building" ? `all ${n}` : String(n)) : undefined}
        summary={view ? [view.status.replace(/^(\d+)\/(\d+) designed/, "$1 of $2 designed"), `${view.rows.length} measures`].filter(Boolean).join(" · ") : undefined}
        note={view ? <>{view.one && view.lines[0] ? <>{view.lines[0]}<br /></> : null}{lead}</> : undefined}
      >
        <div className="st-rows pf-r2" aria-label="Measures">
          <ValueRow label="Measured over" title="Measured over: the selection, a floor or the building">
            <select
              className="st-select"
              value={choiceKey(choice)}
              onChange={(e) => {
                const o = options.find((x) => x.key === e.target.value);
                if (o) setChoice(o.choice);
              }}
              aria-label="Measured over"
            >
              {options.map((o) => (
                <option key={o.key} value={o.key}>{o.label}</option>
              ))}
            </select>
          </ValueRow>
          {error && <div className="st-alert st-alert--warning nm-alert">{error}</div>}
          {said && <div className="st-alert st-alert--warning nm-alert">{said}</div>}
          {view?.nothing && (
            <div className="pf-ask">
              <p>{view.one ? "No design yet: Apartments fills the measures." : `Nothing designed yet in ${words}: Apartments fills the measures.`}</p>
              <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={askDesign}><Icon name="send" /> 
                {view.one ? "Ask for a design task" : `Ask for design tasks for ${words}`}
              </button>
            </div>
          )}
          {view && !view.nothing && (
            <>
              {check && <PerformanceCard look="row" label="Criteria check" value={shortValue(check.headline)} share={null} meter={<></>} compare={check.why || undefined} />}
              {gRows(view.rows.filter((r) => r !== check))}
              {more.length > 0 && (
                <FoldRow title={`More measures (${more.length})`} summary={beyond ? `${beyond} beyond their threshold` : ""} open={moreOpen} onOpen={setMoreOpen}>
                  {gRows(more)}
                </FoldRow>
              )}
              {view.na && <p className="pf-na">{view.na}</p>}
            </>
          )}
          {props.brief && props.touched && (
            <FoldRow
              title={<>{filesChanged && <ChangedDot title="changed by the studio agent" />}{filesChanged ? " " : ""}Goals and measures</>}
              summary={files ? `${entries("goals", files.goals?.counts.ticked ?? 0)} · ${entries("measures", files.measures?.counts.ticked ?? 0)}` : ""}
              summaryOpen="from the brief"
            >
              <h4 className="st-sec pk-sub"><span>Goals</span></h4>
              <BriefFile b={props.brief} file="goals" touched={props.touched} tagOf={(it) => { const m = goalMeasure(itemView(it).title); return m ? <Tag title="The measure this goal aims at">{(MAIN_NAMES[m] ?? m).replace(/ \(.*$/, "")}</Tag> : undefined; }} />
              <h4 className="st-sec pk-sub"><span>Measures</span></h4>
              <BriefFile b={props.brief} file="measures" touched={props.touched} />
            </FoldRow>
          )}
        </div>
      </Section>
    );
  }
  return null;
}
