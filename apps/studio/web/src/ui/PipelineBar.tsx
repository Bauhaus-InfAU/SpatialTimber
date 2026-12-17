/** @jsxRuntime automatic */
// The step bar of the one-button pipeline (T028, H341; IN104 to IN107; proposal H337 v3, sections 02 and 03; logic in
// studio/pipeline.ts). The band keeps the ribbon's look (the Brief button first, numbered circles, a line under each name)
// and changes its meaning: a step is no longer pressed to run. A click on a step opens its settings card (ui/StepCard.tsx)
// and never runs; one thin line runs through the step circles and the open step becomes a tab joined to its card (IN128; the links of IN83 and the arrows go). One Run button at the right end runs every
// step that is not made or out of date, in order, to the end: its words say how much it will do; while the pointer rests
// on it (or it has the keyboard focus) the steps it will run get a clay outline with what each will do, the others fade,
// and a line under the bar sums it up; its arrow offers "Stop after Floor" and "Stop after Apartments" for the next press;
// while it runs it shows the progress of the whole run as a fill behind its words, with a round Stop. The button is ui's
// RunButton (look "inline", ui 920fff2); the preview, the words and the states are the studio's. The view switch stays at the end.
// D3 round 1 (the architect's go 2026-12-13; boards Frame and StepCard; styles/stepbar.css): the whole bar in clay, all text
// ink; the steps large with their status in full (up to two lines, never cut); the running step an ink inset with its
// progress; Run and Stop ink buttons in one block at the end of the steps that carries the run's status; the open step a
// tab in its card's colour with the card hanging from it as one shape; the views on the right. Same behaviour.
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { RunButton } from "@spatialtimber/ui";
import { useEffect, useRef, useState } from "react";
import type { BriefButtonProps } from "./StepBar";
import { PIPE_NAME, againChoices } from "../studio/pipeline";
import type { Again, ButtonState, PipeStep, StepId, StopAfter } from "../studio/pipeline";
import { VIEWS } from "../studio/steps";
import type { View } from "../studio/steps";

export const LOCK_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

const STOP_CHOICES: readonly { id: StopAfter; words: string }[] = [
  { id: "end", words: "Run to the end" },
  { id: "floor", words: "Stop after Floor" },
  { id: "apartments", words: "Stop after Apartments" },
];

export type PipelineBarProps = {
  brief: BriefButtonProps;
  steps: PipeStep[];
  /** what each step will do while the button is previewed (null: it does not run) */
  will: Partial<Record<StepId, string | null>>;
  /** the line under the bar while the button is previewed */
  preview: string;
  button: ButtonState;
  stopAfter: StopAfter;
  onStopAfter: (s: StopAfter) => void;
  /** "Run again from" (2026-12-17): the current step the next press makes again, with the steps after it */
  again?: Again;
  onAgain?: (s: Again) => void;
  onRun: () => void;
  onStop: () => void;
  /** the step whose card is open, and a click on a step (opens or closes its card) */
  open: StepId | null;
  onOpen: (s: StepId | null) => void;
  /** a click on Floor's "needs" opens the brief's tab that holds it */
  onNeeds?: () => void;
  /** a click on the lock count selects the locked apartments (H342) */
  onLocks?: () => void;
  view?: View;
  onView?: (v: View) => void;
  variants?: number | null;
  /** the open card, drawn under its step */
  card?: ReactNode;
};

const svg = (d: ReactNode, w = 2.4) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const CHECK = svg(<path d="M5 12.5l4.5 4.5L19 7.5" />, 2.6);
const CROSS = svg(<path d="M7 7l10 10M17 7L7 17" />, 2.6);

/** The mark in a step's circle: a check when done, a cross when failed, else its number. */
const mark = (s: PipeStep): ReactNode => (s.skipped ? s.n : s.state === "done" || s.state === "gaps" ? CHECK : s.state === "failed" ? CROSS : s.n);
/** The states whose line carries the ink dot of something to look at (out of date, gaps, needs, stopped, failed). */
const WARN: readonly PipeStep["state"][] = ["stale", "gaps", "needs", "stopped", "failed"];
/** The studio's button states as ui's RunButton names them: something to run is idle; nothing to run (up to date, or
 *  just done) is done; reading the project is waiting. */
export const RUN_STATE: Readonly<Record<ButtonState["kind"], NonNullable<ComponentProps<typeof RunButton>["state"]>>> = { lit: "idle", failed: "failed", blocked: "blocked", running: "running", idle: "done", done: "done", reading: "waiting" };

export function PipelineBar(p: PipelineBarProps) {
  const { steps, button: b, stopAfter, open, view, onView, variants = null, brief } = p;
  const [pv, setPv] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);
  const stepRefs = useRef<Partial<Record<StepId, HTMLButtonElement | null>>>({});
  const [cardAt, setCardAt] = useState<{ left: number; width: number }>({ left: 0, width: 440 });
  // IN128, D3: the open step is a tab in its card's colour, the card hangs from it as one shape when it starts at the
  // step's left edge (it is as wide as the tab at least)
  const [attached, setAttached] = useState(false);
  // 2026-12-17: the card is exactly as wide as its tab: the right edges line up too, so no rounded corner there
  const [flush, setFlush] = useState(false);
  const previewing = pv && (b.kind === "lit" || b.kind === "failed");
  const plan = b.kind === "lit" || b.kind === "failed" || b.kind === "blocked" ? b.plan : [];
  useEffect(() => {
    if (!open || !wrap.current) return;
    const place = () => {
      const el = stepRefs.current[open];
      if (!el || !wrap.current) return;
      const w = wrap.current.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const width = Math.min(Math.max(440, Math.round(r.width)), w.width - 16);
      const at = r.left - w.left;
      const left = Math.max(8, Math.min(at, w.width - width - 8));
      setCardAt({ left, width });
      setAttached(Math.abs(left - at) < 1);
      setFlush(Math.abs(left - at) < 1 && Math.abs(width - r.width) < 1.5);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, steps.length]);
  // 2026-12-17: a click anywhere outside the card closes it (a click on a step opens or closes by itself)
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t || t.closest(".sn-card-pop") || t.closest(".sb-steps")) return;
      p.onOpen(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, p]);
  // Esc closes the card (the Run's menu closes itself, in ui)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".st-runbtn-menu")) return;
      p.onOpen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, p]);
  const pct = (x: number | null) => (x === null ? null : `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`);
  // The one Run of the studio is ui's RunButton (ui 920fff2), inline at the end of the bar: every prop in this one
  // object, so moving it to the header's hanging tab is one line (look). The words are the studio's
  // (studio/pipeline.ts `buttonState`); while it runs the progress is the whole run's fraction, a fill behind the text.
  const run: ComponentProps<typeof RunButton> = {
    look: "inline",
    state: RUN_STATE[b.kind],
    label: b.label,
    estimate: b.sub,
    reason: b.sub,
    message: "Running",
    detail: b.sub,
    progress: b.kind === "running" ? b.overall ?? b.fraction ?? undefined : undefined,
    onRun: p.onRun,
    onStop: p.onStop,
    onBlocked: p.onNeeds,
    onPreview: setPv,
    // one menu, one choice for the next press: where to stop, or a current step to run again from (2026-12-17)
    menu: b.kind === "running" ? undefined : {
      label: "What the next press runs",
      items: [...STOP_CHOICES.map((c) => ({ id: c.id, label: c.words })), ...againChoices(steps).map((s) => ({ id: `again:${s}`, label: `Run again from ${PIPE_NAME[s]}` }))],
      value: p.again && againChoices(steps).includes(p.again) ? `again:${p.again}` : stopAfter,
      onChange: (id) => {
        if (id.startsWith("again:")) p.onAgain?.(id.slice(6) as StepId);
        else {
          p.onAgain?.(null);
          p.onStopAfter(id as StopAfter);
        }
      },
      hint: "For the next press only.",
    },
  };
  return (
    <div className="sn-pipe-wrap" ref={wrap}>
      <div className="sb-bar">
        <button
          type="button"
          className={`sb-brief${brief.ready ? " ready" : " not-ready"}${brief.changed ? " changed" : ""}`}
          onClick={brief.onClick}
          title={brief.title}
          aria-label={`Brief: ${brief.line}${brief.changed ? `, building ${brief.changed.version} changed` : ""}`}
        >
          <span className={`sb-bmark${brief.ready ? " ready" : ""}`} aria-hidden="true">
            {brief.ready ? CHECK : brief.missing}
            {brief.changed && <i className="dot" />}
          </span>
          <span className="sb-btx">
            <b>Brief</b>
            <small>{brief.line}</small>
          </span>
        </button>
        <span className="sb-sep" aria-hidden="true" />
        <div className="sb-steps" role="group" aria-label="Floor, Apartments and Walls: a click opens a step's settings">
          {steps.map((s, i) => {
            const runs = plan.includes(s.id);
            const will = previewing ? p.will[s.id] : null;
            const isOpen = open === s.id;
            const line = will ?? s.line;
            const cls = `sn-pst sb-step k-${s.state}${isOpen ? " open" : ""}${previewing ? (runs ? " pv" : " dim") : ""}`;
            return (
              <button
                key={s.id}
                type="button"
                ref={(el) => {
                  stepRefs.current[s.id] = el;
                }}
                className={cls}
                aria-expanded={isOpen}
                aria-controls={isOpen ? `sn-card-${s.id}` : undefined}
                title={`${s.name}: ${s.line}. Click: its settings (a click never runs)`}
                onClick={() => p.onOpen(isOpen ? null : s.id)}
              >
                <span className={`sb-num n-${s.state}`}>{mark(s)}</span>
                <span className="sb-txt">
                  <b>
                    {s.name}
                    {s.locks > 0 && (
                      <span className="lk" title={`${s.locks} locked`} aria-label={`${s.locks} locked`}>
                        {LOCK_ICON}
                        {s.locks}
                      </span>
                    )}
                  </b>
                  <span className={`st${!will && WARN.includes(s.state) ? " warn" : ""}`}>{!will && s.skipped && <i className="st-caution-mark" aria-hidden="true" />}{line}</span>
                </span>
                {i < steps.length - 1 && <span className="sb-line" aria-hidden="true" />}
                {s.state === "run" && <span className={`sb-prog${s.fraction === null ? " unknown" : ""}`} style={s.fraction !== null ? ({ "--p": pct(s.fraction) } as CSSProperties) : undefined} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <div className="sb-runslot" data-run={b.kind} title={b.title}>
          <RunButton {...run} />
        </div>
        {view && onView && (
          <div className="st-seg sb-views" role="tablist" aria-label="What the canvas shows">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={view === v.id ? "active" : ""} onClick={() => onView(v.id)}>
                {v.name}
                {v.id === "variants" && variants !== null && <i>{variants}</i>}
              </button>
            ))}
          </div>
        )}
      </div>
      {previewing && (
        <div className="sn-pipe-note sb-note" id="sn-pipe-note" role="status">
          {p.preview}
          {stopAfter !== "end" && ` Stops after ${PIPE_NAME[stopAfter]}.`}
        </div>
      )}
      {open && p.card && (
        <div className={`sn-card-pop${attached ? " att" : ""}${flush ? " flush" : ""}`} id={`sn-card-${open}`} style={{ left: cardAt.left, width: cardAt.width }}>
          {p.card}
        </div>
      )}
    </div>
  );
}
