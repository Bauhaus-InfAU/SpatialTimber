/** @jsxRuntime automatic */
// The step bar of the one-button pipeline (T028, H341; IN104 to IN107; proposal H337 v3, sections 02 and 03; logic in
// studio/pipeline.ts). The band keeps the ribbon's look (the Brief button first, numbered circles, a line under each name)
// and changes its meaning: a step is no longer pressed to run. A click on a step opens its settings card (ui/StepCard.tsx)
// and never runs; one thin line runs through the step circles and the open step becomes a tab joined to its card (IN128; the links of IN83 and the arrows go). One Run button at the right end runs every
// step that is not made or out of date, in order, to the end: its words say how much it will do; while the pointer rests
// on it (or it has the keyboard focus) the steps it will run get a clay outline with what each will do, the others fade,
// and a line under the bar sums it up; its arrow offers "Stop after Floor" and "Stop after Apartments" for the next press;
// while it runs it is Stop, with the progress of the whole run along its bottom edge. The view switch stays at the end.
// D3 round 1 (the architect's go 2026-12-13; boards Frame and StepCard; styles/stepbar.css): the whole bar in clay, all text
// ink; the steps large with their status in full (up to two lines, never cut); the running step an ink inset with its
// progress; Run and Stop ink buttons in one block at the end of the steps that carries the run's status; the open step a
// tab in its card's colour with the card hanging from it as one shape; the views on the right. Same behaviour.
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { BriefButtonProps } from "./StepBar";
import { PIPE_NAME } from "../studio/pipeline";
import type { ButtonState, PipeStep, StepId, StopAfter } from "../studio/pipeline";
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
const PLAY = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5Z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /></svg>;
const STOP = <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" /></svg>;
const DOTS = svg(<path d="M6 12h.01M12 12h.01M18 12h.01" />, 3.2);
const CHEVRON = svg(<path d="M6 9l6 6 6-6" />);

/** The mark in a step's circle: a check when done, a cross when failed, else its number. */
const mark = (s: PipeStep): ReactNode => (s.skipped ? s.n : s.state === "done" || s.state === "gaps" ? CHECK : s.state === "failed" ? CROSS : s.n);
/** The states whose line carries the ink dot of something to look at (out of date, gaps, needs, stopped, failed). */
const WARN: readonly PipeStep["state"][] = ["stale", "gaps", "needs", "stopped", "failed"];
const runIcon = (k: ButtonState["kind"]): ReactNode => (k === "running" ? STOP : k === "idle" || k === "done" ? CHECK : k === "reading" ? DOTS : PLAY);

export function PipelineBar(p: PipelineBarProps) {
  const { steps, button: b, stopAfter, open, view, onView, variants = null, brief } = p;
  const [pv, setPv] = useState(false);
  const [menu, setMenu] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);
  const stepRefs = useRef<Partial<Record<StepId, HTMLButtonElement | null>>>({});
  const [cardAt, setCardAt] = useState<{ left: number; width: number }>({ left: 0, width: 440 });
  // IN128, D3: the open step is a tab in its card's colour, the card hangs from it as one shape when it starts at the
  // step's left edge (it is as wide as the tab at least)
  const [attached, setAttached] = useState(false);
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
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, steps.length]);
  // Esc closes the menu, then the card
  useEffect(() => {
    if (!menu && !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menu) setMenu(false);
      else p.onOpen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu, open, p]);
  const press = () => {
    setMenu(false);
    if (b.kind === "running") p.onStop();
    else if (b.kind === "blocked") p.onNeeds?.();
    else if (b.kind === "lit" || b.kind === "failed") p.onRun();
  };
  const pct = (x: number | null) => (x === null ? null : `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`);
  const whole = b.kind === "running" ? pct(b.overall ?? b.fraction) : null;
  // "Done in 3 min 30 s · 32 options": on a narrow bar the options' number goes to the line under the title
  const opts = b.kind === "done" ? /^(Done in .+?) · (\d[\d,]* options)$/.exec(b.label) : null;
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
        <div className={`sn-runw sb-run k-${b.kind}`} style={whole !== null ? ({ "--p": whole } as CSSProperties) : undefined}>
          <button
            type="button"
            className="sn-runb sb-run-main"
            onClick={press}
            onMouseEnter={() => setPv(true)}
            onMouseLeave={() => setPv(false)}
            onFocus={() => setPv(true)}
            onBlur={() => setPv(false)}
            title={b.title}
            aria-describedby={previewing ? "sn-pipe-note" : undefined}
            aria-disabled={b.kind === "idle" || b.kind === "done" || b.kind === "reading"}
          >
            <span className="sb-run-ic" aria-hidden="true">{runIcon(b.kind)}</span>
            <span className="sb-run-t">
              {opts ? (
                <>
                  <b>
                    {opts[1]}
                    <span className="sb-wide"> · {opts[2]}</span>
                  </b>
                  <small>
                    <span className="sb-narrow">{opts[2]} · </span>
                    {b.sub}
                  </small>
                </>
              ) : (
                <>
                  <b>{b.label}</b>
                  <small>{b.sub}</small>
                </>
              )}
            </span>
          </button>
          {b.kind !== "running" && (
            <button type="button" className="sn-runarr sb-run-more" aria-haspopup="menu" aria-expanded={menu} aria-label="Where to stop" title="Where to stop (for the next press)" onClick={() => setMenu((m) => !m)}>
              {CHEVRON}
              {stopAfter !== "end" && <i className="dot" />}
            </button>
          )}
          {menu && (
            <div className="sn-runmenu" role="menu" aria-label="Where to stop">
              {STOP_CHOICES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={stopAfter === c.id}
                  className={stopAfter === c.id ? "on" : ""}
                  onClick={() => {
                    p.onStopAfter(c.id);
                    setMenu(false);
                  }}
                >
                  <span className="ck" aria-hidden="true">{stopAfter === c.id ? "✓" : ""}</span>
                  {c.words}
                </button>
              ))}
              <p className="hint">For the next press only.</p>
            </div>
          )}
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
        <div className={`sn-card-pop${attached ? " att" : ""}`} id={`sn-card-${open}`} style={{ left: cardAt.left, width: cardAt.width }}>
          {p.card}
        </div>
      )}
    </div>
  );
}
