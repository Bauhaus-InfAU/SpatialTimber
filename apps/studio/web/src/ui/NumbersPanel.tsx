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
import { plain } from "../brief/model";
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
import type { Dot, Mark } from "../studio/perfMark";
import { ACCENT, HIST, HIST_W, barTip, histOf, unitWords } from "../studio/perfHist";
import type { Hist, HistBar } from "../studio/perfHist";
import { panelView } from "../studio/perfView";
import { MAIN_NAMES, measureLook, measuresLead, shortValue } from "../studio/perfPanel";
import { indicesOf, merge, nearestTick, paintOf, pickRange, pickWords, rampColour, stripOf, tickTitle, unitKey } from "../studio/perfBrush";
import type { Strip } from "../studio/perfBrush";
import type { PanelView, RowModel } from "../studio/perfView";
import { Icon } from "./Header";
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
/** Issues named in one apartment's row before "+n". */
const REFS_INLINE = 3;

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
  /** the answer as it arrives (the panel's indicators read the Check's counts from it) */
  onAnswer?: (a: PerfAnswer | null) => void;
};

function typing(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

const MARK_WORD: Record<Mark, string> = { good: "good", ok: "ok", bad: "bad", none: "not marked" };

/** The dot before a line's name (R19, H284; studio/perfMark.ts `lineDot`): good, ok or bad (a ring while only some
 *  apartments are counted), a grey dash for data without a threshold, a faint grey dot only without data. */
function MarkDot({ mark, ring, title }: { mark: Dot; ring?: boolean; title?: string }) {
  const judged = mark !== "none" && mark !== "open";
  const t = title ?? `${mark === "open" ? "not judged" : MARK_WORD[mark]}${ring && judged ? " so far: only some apartments are counted" : ""}`;
  return <span className={`pf-mark m-${mark}${ring && judged ? " ring" : ""}`} aria-label={t} title={t} />;
}

const EyeSvg = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
    <path d="M1.5 10s3.2-5.5 8.5-5.5S18.5 10 18.5 10s-3.2 5.5-8.5 5.5S1.5 10 1.5 10z" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="10" cy="10" r="2.6" fill="currentColor" />
  </svg>
);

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

/** A bar's words for its title: "50 to 60: 1", "only through another room: 3", "6 corners: none". */
const barTitle = (b: HistBar) => `${b.words}${b.units.length ? `: ${b.units.length}` : ": none"}`;

/** The histogram of a row (PERFORMANCE.md 8.2): 10 bars of one width, their heights the units in each tenth of the
 *  range, grey on the good side and grey to the accent on the bad side, the target dashed; a bar is a button (hover
 *  lights its units, a click holds it and zooms the canvas to them). An empty box keeps the column for a row without
 *  units. */
function Histogram({ r, h, c }: { r: RowModel; h: Hist | null; c: Ctx }) {
  if (!h || !h.n) return <span className="pf-hist empty" style={{ width: HIST_W, height: HIST.h }} aria-hidden="true" />;
  const what = r.units ? `${h.n} ${h.n === 1 ? r.units.unit : r.units.units}` : `${h.n}`;
  return (
    <div className="pf-hist" style={{ width: HIST_W, height: HIST.h }} role="group" aria-label={`${r.title}: ${what} in 10 bars`}>
      {h.bars.map((b) => {
        const on = c.held?.line === r.id && c.held.bar === b.index;
        const hov = c.hovered?.line === r.id && c.hovered.bar === b.index;
        return (
          <button
            key={b.index}
            type="button"
            className={`pf-bar${on ? " held" : ""}${hov ? " hov" : ""}${b.units.length ? "" : " empty"}`}
            style={{ height: b.height, background: b.colour }}
            aria-label={`${r.title}, ${barTitle(b)}`}
            aria-pressed={on}
            title={barTitle(b)}
            onMouseEnter={() => c.hover(r.id, b)}
            onMouseLeave={() => c.hover(r.id, null)}
            onFocus={() => c.hover(r.id, b)}
            onBlur={() => c.hover(r.id, null)}
            onClick={() => c.hold(r.id, b)}
          />
        );
      })}
      {h.targetX !== null && <span className="pf-hist-target" style={{ left: h.targetX }} aria-hidden="true" />}
    </div>
  );
}

/** Under a row, the hovered (else the held) bar's words and its units as references: a click selects the room for the
 *  chat, Shift adds. */
function BarTip({ r, h, c }: { r: RowModel; h: Hist | null; c: Ctx }) {
  const key = c.hovered?.line === r.id ? c.hovered : c.held?.line === r.id ? c.held : null;
  const u = r.units;
  if (!key || !h || !u) return null;
  const b = h.bars[key.bar];
  if (!b) return null;
  const tip = barTip(b, u);
  return (
    <div className="pf-tip" aria-live="polite">
      <span className="pf-tip-h">{tip.head}{tip.units.length ? ": " : ": none"}</span>
      {tip.units.map((x, k) => (
        <span key={k}>
          {k > 0 && ", "}
          <button
            type="button"
            className="pf-ref"
            disabled={!c.select}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => c.select?.(refSelect(c.selection, { apartment: x.apartment, room: x.room, design: x.design && x.design !== "draft" ? x.design : c.designOf(x.apartment) }, e.shiftKey))}
            title={`Select ${x.room ? `${x.apartment} · ${x.room.name}` : x.apartment} on the canvas for the chat (Shift adds)`}
          >
            {unitWords(x, u)}
          </button>
        </span>
      ))}
      {tip.more > 0 && <span className="pf-small"> and {tip.more} more</span>}
    </div>
  );
}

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
          <button type="button" className="sn-linkbtn" onClick={() => setAll(true)}>
            and {rest} more
          </button>
        )}
        {capped && <span className="pf-small"> the {r.issues.length} worst of {r.issuesTotal} are listed</span>}
        {c.select && r.issues.length > 1 && (
          <button type="button" className="sn-linkbtn pf-all" onClick={(e) => c.select?.(selectAll(c.selection, r.issues, e.shiftKey))} title="Select every room of these issues for the chat (Shift adds)">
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
          <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => c.ask(r.title)}>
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

function Row({ r, c, open, onToggle }: { r: RowModel; c: Ctx; open: boolean; onToggle: () => void }) {
  const h = useMemo(() => (r.units ? histOf(r.units, c.accent) : null), [r.units, c.accent]);
  const refs = c.one ? r.issues.slice(0, REFS_INLINE) : [];
  const more = c.one ? r.issues.length - refs.length : 0;
  const pinned = c.pinned === r.id;
  const showing = c.shown === r.id;
  return (
    <li className={`pf-row m-${r.mark}${open ? " open" : ""}${r.touches ? " touch" : ""}`}>
      <div className="pf-line">
        <button type="button" className="pf-main" onClick={onToggle} aria-expanded={open} title={open ? "fold" : "expand: the issues, how it is computed" + (r.overlay ? "; its overlay shows on the canvas" : "")}>
          <MarkDot mark={r.dot} ring={r.ring} title={`${r.why}${r.ring && r.dot !== "none" && r.dot !== "open" ? " (so far: only some apartments are counted)" : ""}`} />
          <span className="pf-title">{r.title}</span>
        </button>
        <Histogram r={r} h={h} c={c} />
        {r.overlay ? (
          <button
            type="button"
            className={`pf-eye${pinned ? " on" : ""}${showing ? " showing" : ""}`}
            aria-pressed={pinned}
            onClick={() => c.togglePin(r.id)}
            title={pinned ? "Unpin the overlay on the canvas" : "Keep this line's overlay on the canvas, also when the row or the panel is closed"}
          >
            <EyeSvg />
          </button>
        ) : (
          <span className="pf-eye-gap" />
        )}
        <div className={`pf-sub${r.quiet ? " quiet" : ""}`}>
          <span className="pf-words" onClick={onToggle}>{r.headline}</span>
          {refs.length > 0 && (
            <>
              {" · "}
              {refs.map((i, k) => (
                <span key={k}>
                  {k > 0 && ", "}
                  <Ref i={i} c={c} withId={false} />
                </span>
              ))}
              {more > 0 && (
                <button type="button" className="sn-linkbtn pf-plus" onClick={onToggle}>
                  +{more}
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <BarTip r={r} h={h} c={c} />
      {open && <Expanded r={r} c={c} />}
    </li>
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

/** A measure as one row (R19, H288; IN95, H329): its mark (H284's truthful dot), its full name, its short value; under
 *  them its brushable strip (`MeasureStrip`). A click on the name selects it (the row shows it) and colours it on the
 *  plan; Shift and a click adds it as a second measure beside the first, drawn with the hatch the other way (IN79 3B,
 *  H294), the row then showing its hatch; the small arrow at its end expands its numbers. Every measure is selectable. */
function GradientRow({ r, c, open, onToggle, on, second = false, look, onPoint, onSelect }: { r: RowModel; c: Ctx; open: boolean; onToggle: () => void; on: boolean; second?: boolean; look: { rail: "full" | "faint" | null; dim: boolean }; onPoint: (on: boolean) => void; onSelect: (add: boolean) => void }) {
  const name = MAIN_NAMES[r.id] ?? r.title;
  // D3 round 2 (board "Right panel: Performance"): no dot before the name; its short verdict in sans on the right; the
  // strip under them; the rail on the left (faint while pointed at, full while kept; ui's performance set, f812e3c)
  return (
    <li
      className={`ms${on ? " on" : ""}${second ? " on2" : ""}${r.quiet ? " quiet" : ""}${open ? " open" : ""}${look.rail ? ` rail-${look.rail}` : ""}${look.dim ? " dim" : ""}`}
      onPointerEnter={() => onPoint(true)}
      onPointerLeave={() => onPoint(false)}
    >
      <span className="ms-rail" aria-hidden="true" />
      <span className="ms-h">
        <button
          type="button"
          className="ms-main"
          onClick={(e) => onSelect(e.shiftKey)}
          aria-pressed={on || second}
          title={on || second ? `${name}: kept on the plan; click to clear it` : `${name}: pointing previews it on the plan, a click keeps it; Shift and click to add it beside the one shown. ${r.why}`}
        >
          <span className="nm">{name}</span>
          {c.two && (on || second) && <HatchMark way={second ? "b" : "a"} />}
        </button>
        <span className="vl" title={r.headline}>{shortValue(r.headline)}</span>
        <button type="button" className="ms-ex" onClick={onToggle} aria-expanded={open} aria-label={`the numbers of ${name}`} title={open ? "fold the numbers" : "the numbers and what they mean"}>
          {open ? "▾" : "▸"}
        </button>
      </span>
      <span className="ms-r2">
        <MeasureStrip r={r} c={c} />
      </span>
      {open && (
        <div className="ms-xp">
          <p className="pf-words">{r.headline}</p>
          <Expanded r={r} c={c} />
        </div>
      )}
    </li>
  );
}

function HeaderCounts({ v }: { v: PanelView }) {
  const { counts, ring } = v.marks;
  const n = counts.good + counts.ok + counts.bad;
  if (!n) return null;
  const word = (m: Mark) => `${counts[m]} ${MARK_WORD[m]}${ring[m] ? " so far" : ""}`;
  return (
    <span className="pf-counts" aria-label={`${word("good")}, ${word("ok")}, ${word("bad")}`}>
      {(["good", "ok", "bad"] as const).map((m) => (
        <span key={m} className="pf-count" title={`${word(m)}${ring[m] ? ": a ring rests on part of the scope" : ""}`}>
          <MarkDot mark={m} ring={ring[m]} title="" />
          {counts[m]}
        </span>
      ))}
    </span>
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
  const toggleRow = (id: string) => setOpenRow((x) => (x === id ? null : id));
  const rowsOf = (list: RowModel[]) => (
    <ul className="pf-rows">
      {list.map((r) => (
        <Row key={r.id} r={r} c={ctx} open={openRow === r.id} onToggle={() => toggleRow(r.id)} />
      ))}
    </ul>
  );

  if (r2) {
    const gRows = (list: RowModel[]) => (
      <ul className="ms-rows">
        {list.map((r) => (
          <GradientRow
            key={r.id}
            r={r}
            c={ctx}
            open={openRow === r.id}
            onToggle={() => toggleRow(r.id)}
            on={ol.pinned === r.id}
            second={ol.second === r.id}
            look={measureLook(r.id, { kept: ol.pinned, second: ol.also, pointed: ol.pointed })}
            onPoint={(on) => (on ? ol.pointMeasure(r.id) : overlayLineNow().pointed === r.id && ol.pointMeasure(null))}
            onSelect={(add) => ol.pickMeasure(r.id, add)}
          />
        ))}
      </ul>
    );
    return (
      <section className="pf-r2" aria-label="Measures">
        <h3 className="st-sec"><span>Measures</span></h3>
        {/* D3 round 2: the sentence and the scope as a select on one line; the sentence fixed for one apartment */}
        <div className="pf-lead">
          <span className="pf-leadt">
            {view && !view.nothing ? measuresLead({ one: view.one, status: view.status, scope: scopeLabel, kept: ol.pinned ? MAIN_NAMES[ol.pinned] ?? allRows.find((x) => x.id === ol.pinned)?.title.replace(/\.$/, "") ?? null : null }) : ""}
          </span>
          <select
            className="nm-scope pf-scope"
            value={choiceKey(choice)}
            onChange={(e) => {
              const o = options.find((x) => x.key === e.target.value);
              if (o) setChoice(o.choice);
            }}
            aria-label="Measure"
            title="Measured over: the selection, a floor or the building"
          >
            {options.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </select>
        </div>
        {error && <div className="st-alert st-alert--warning nm-alert">{error}</div>}
        {said && <div className="st-alert st-alert--warning nm-alert">{said}</div>}
        {view?.nothing && (
          <div className="pf-ask">
            <p>{view.one ? "No design yet: Apartments fills the measures." : `Nothing designed yet in ${words}: Apartments fills the measures.`}</p>
            <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={askDesign}>
              {view.one ? "Ask for a design task" : `Ask for design tasks for ${words}`}
            </button>
          </div>
        )}
        {view && !view.nothing && (
          <>
            {gRows(view.rows)}
            {view.more.length > 0 && (
              <div className={`pf-morefold${moreOpen ? " on" : ""}`}>
                <button type="button" className="pf-morebtn" onClick={() => setMoreOpen((x) => !x)} aria-expanded={moreOpen}>
                  <span className={`sn-fold${moreOpen ? " on" : ""}`}><Icon name="chevron" /></span>
                  <span className="pf-morelabel">More measures ({view.more.length})</span>
                  {!moreOpen && view.more.some((r) => r.mark === "bad") && <span className="pf-small"> {view.more.filter((r) => r.mark === "bad").length} beyond their threshold</span>}
                </button>
                {moreOpen && gRows(view.more)}
              </div>
            )}
            {view.na && <p className="pf-na">{view.na}</p>}
          </>
        )}
      </section>
    );
  }
  return (
    <section className={`pf-tab${open ? " open" : ""}`} aria-label={S.names.performance}>
      <header className="pf-head">
        <button type="button" className="pf-toggle" onClick={() => toggleRef.current()} aria-expanded={open} title={`The ${S.names.performance.toLowerCase()} of your selection, a floor or the building, measured as the ${S.names.knowledge} says (N)`}>
          <span className="sd-eyebrow">{S.names.performance}</span>
          {!open && view?.status && <span className="pf-status">{view.status}</span>}
          {view && !view.nothing && <HeaderCounts v={view} />}
          {!open && scopeLabel && <span className="pf-scope-words">{scopeLabel}</span>}
          <span className={`sn-fold${open ? " on" : ""}`}><Icon name="chevron" /></span>
        </button>
        {open && (
          <select
            className="nm-scope pf-scope"
            value={choiceKey(choice)}
            onChange={(e) => {
              const o = options.find((x) => x.key === e.target.value);
              if (o) setChoice(o.choice);
            }}
            aria-label="Show the numbers of"
          >
            {options.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </select>
        )}
      </header>
      {open && (
        <div className="pf-body st-scroll">
          {error && <div className="st-alert st-alert--warning nm-alert">{error}</div>}
          {said && <div className="st-alert st-alert--warning nm-alert">{said}</div>}
          {answer?.missing_measures && <p className="nm-status">The {S.names.knowledge} has no measures file, so no line is ticked.</p>}
          {view && (
            <div className={`pf-lines${view.one ? " one" : ""}`}>
              {view.lines.map((l, i) => (
                <p key={i} className={i === 0 ? "first" : ""}>{l}</p>
              ))}
              {answer && answer.stale > 0 && <p className="pf-small">{answer.stale} with values of an older tool version, computed again</p>}
            </div>
          )}
          {view?.nothing && (
            <div className="pf-ask">
              <p>{view.one ? "No design yet." : `Nothing designed yet in ${words}.`}</p>
              <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={askDesign}>
                {view.one ? "Ask for a design task" : `Ask for design tasks for ${words}`}
              </button>
            </div>
          )}
          {view && !view.nothing && (
            <>
              {view.rows.length === 0 && <p className="nm-empty">No measure is ticked in the {S.names.knowledge}.</p>}
              {rowsOf(view.rows)}
              {view.more.length > 0 && (
                <div className={`pf-morefold${moreOpen ? " on" : ""}`}>
                  <button type="button" className="pf-morebtn" onClick={() => setMoreOpen((x) => !x)} aria-expanded={moreOpen}>
                    <span className={`sn-fold${moreOpen ? " on" : ""}`}><Icon name="chevron" /></span>
                    <span className="pf-morelabel">More ({view.more.length})</span>
                    {!moreOpen && <span className="pf-small"> {view.more.map((r) => r.title).join(", ")}</span>}
                  </button>
                  {moreOpen && rowsOf(view.more)}
                </div>
              )}
              {view.na && <p className="pf-na">{view.na}</p>}
            </>
          )}
        </div>
      )}
    </section>
  );
}
