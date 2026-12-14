/** @jsxRuntime automatic */
// The ribbon (T022, IN83, R49; H316; IN88, H320; studio/ribbon.ts): the band across the full width. At its left the Brief
// button (IN88): the building's inputs are the brief's first tab, Building, so the header holds only the three steps that
// compute. The button carries an indicator, ready (every Building section set and the programme valid) or how many are
// missing, and an amber dot while the building has a change the design does not use yet; a click opens the brief on its
// Building tab, or, open already, switches to that tab and lets the panel pulse. Then Floor, Apartments and Walls,
// numbered 1 to 3 and joined by link icons: linked steps share one frame and one run button ("Run all three", "Run
// both"), a click on a link breaks or joins it, a step on its own keeps its verb (Generate, Fill, Optimise). Each step
// keeps its state line (done, amber out of date, ahead); Floor's says what the building still needs, with a link that
// opens the brief's tab holding it. Only the run buttons compute: a click on a step's name or line does nothing, so
// browsing never starts a job and never changes the canvas. While a group runs its frame fills with a progress line and
// its button turns into Stop. At the right end the view switch: Plan, 3D, Variants.
// H341 (IN106 (4)): the page draws the one-button bar (ui/PipelineBar.tsx) in place of the linked groups; the Brief button
// and the view switch are shared from here. The linked groups below are no longer drawn by the page.
import type { CSSProperties, ReactNode } from "react";
import { Fragment } from "react";
import { CHAIN, chainStates, groupRun, groupsOf, runLabel } from "../studio/ribbon";
import type { Links } from "../studio/ribbon";
import { needsTitle } from "../studio/briefButton";
import type { Needs } from "../studio/briefButton";
import { VIEWS, stepName } from "../studio/steps";
import type { Run, Step, View } from "../studio/steps";

export const LINK_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </svg>
);
export const UNLINK_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M14.5 6.5l1-1a4 4 0 0 1 5.7 5.7l-1 1" />
    <path d="M9.5 17.5l-1 1a4 4 0 0 1-5.7-5.7l1-1" />
    <path d="M9 4v2M4 9h2M15 20v-2M20 15h-2" />
  </svg>
);

export type StepBarProps = {
  /** how far the steps are made (studio/steps.ts `madeUpTo`) and the steps an edit made out of date */
  made: number;
  stale?: Partial<Record<Step, boolean>>;
  /** what each step holds, in one line, and what works in a step outside a run */
  lines?: Partial<Record<Step, string | null>>;
  busy?: Partial<Record<Step, string | null>>;
  running: { step: Step; fraction: number | null } | null;
  run: Run | null;
  /** the words of what runs now, on the running step */
  runWords?: string | null;
  links: Links;
  onLink: (i: 0 | 1) => void;
  /** a group's run button: the steps it runs, in order */
  onRun: (steps: Step[], arrive: Step, again: boolean) => void;
  onStop: () => void;
  /** the Brief button (IN88): ready or how many are missing, the version changed but not used yet, its click */
  brief: BriefButtonProps;
  /** what Floor still needs (the run stays off) and the tab holding it; its link opens that tab */
  needs?: Needs | null;
  onNeeds?: (tab: Needs["tab"]) => void;
  /** the view switch; absent, none is drawn */
  view?: View;
  onView?: (v: View) => void;
  /** the number of variants beside "Variants" */
  variants?: number | null;
};

export function StepBar(p: StepBarProps) {
  const { made, stale = {}, lines = {}, busy = {}, running, run, runWords = null, links, view, onView, variants = null, needs = null } = p;
  const states = Object.fromEntries(chainStates(made, stale, lines, running, run, runWords, busy, { needs: needs?.words ?? null, changed: p.brief.changed?.version ?? null }).map((s) => [s.id, s]));
  const groups = groupsOf(links);
  const pct = running && running.fraction !== null ? Math.round(Math.max(0, Math.min(1, running.fraction)) * 100) : null;
  return (
    <div className="sn-bar sn-rib">
      <BriefButton {...p.brief} />
      <div className="sn-chain" role="group" aria-label="Floor, Apartments and Walls">
        {groups.map((g, gi) => {
          const here = !!running && g.includes(running.step);
          const gr = groupRun(g, made, stale, running && !here ? running.step : null, needs ? needsTitle(needs) : null);
          const last = g[g.length - 1];
          const linkAfter = CHAIN.indexOf(last) as 0 | 1;
          return (
            <Fragment key={g.join("+")}>
              <div
                className={`sn-grp ${g.length > 1 ? "linked" : "solo"}${here ? " is-run" : ""}`}
                style={{ flex: `${g.length} 1 0`, ...(here ? { "--p": pct === null ? "100%" : `${pct}%` } : {}) } as CSSProperties}
                data-steps={g.join(" ")}
              >
                {g.map((s, si) => {
                  const st = states[s];
                  return (
                    <Fragment key={s}>
                      <div className={`sn-st is-${st.state}`} title={`${st.name}: ${st.state === "needs" && needs ? needsTitle(needs) : st.line}`}>
                        <span className="n">{st.n}</span>
                        <span className="tx">
                          <span className="kk">{st.kind}</span>
                          <span className="nm">{st.name}</span>
                          {st.state === "needs" && needs ? (
                            <span className="st">
                              {st.line}:{" "}
                              <button type="button" className="sn-needs" onClick={() => p.onNeeds?.(needs.tab)} title={`Open the brief on its ${needs.label} tab`}>
                                Brief, {needs.label}
                              </button>
                            </span>
                          ) : (
                            <span className="st">{st.line}</span>
                          )}
                        </span>
                      </div>
                      {si < g.length - 1 && <LinkButton on i={CHAIN.indexOf(s) as 0 | 1} onLink={p.onLink} a={s} b={g[si + 1]} />}
                    </Fragment>
                  );
                })}
                {here ? (
                  <button type="button" className="sn-run stop" onClick={p.onStop} title="Stop here; what is done stays">
                    <span aria-hidden="true">&#9632;</span> Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`sn-run${gr.lit ? " lit" : ""}`}
                    disabled={!!gr.blocked}
                    onClick={() => p.onRun(gr.steps, gr.arrive, gr.again)}
                    title={gr.title}
                  >
                    <span aria-hidden="true">&#9654;</span> {runLabel(g)}
                  </button>
                )}
                {here && <span className="pg" aria-hidden="true" />}
              </div>
              {gi < groups.length - 1 && <LinkButton on={false} i={linkAfter} onLink={p.onLink} a={last} b={groups[gi + 1][0]} />}
            </Fragment>
          );
        })}
      </div>
      {view && onView && <ViewSwitch view={view} onView={onView} variants={variants} />}
    </div>
  );
}

/** The view switch at the bar's end: Plan, 3D, Variants (with their number). */
export function ViewSwitch({ view, onView, variants }: { view: View; onView: (v: View) => void; variants: number | null }) {
  return (
    <div className="sn-views" role="tablist" aria-label="What the canvas shows">
      {VIEWS.map((v) => (
        <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={view === v.id ? "on" : ""} onClick={() => onView(v.id)}>
          {v.name}
          {v.id === "variants" && variants !== null && <span className="c">{variants}</span>}
        </button>
      ))}
    </div>
  );
}

export type BriefButtonProps = {
  /** every Building section set and the programme valid */
  ready: boolean;
  /** how many are missing (the sections not set, the programme when it is not valid) */
  missing: number;
  /** the version of the building changed but not used by the design yet, and the one it came from */
  changed: { version: string; from: string } | null;
  /** the state line and the title (studio/briefButton.ts `briefWords`) */
  line: string;
  title: string;
  onClick: () => void;
};

/** The Brief button at the ribbon's left (IN88): its name, its state line, the indicator (a tick when ready, else the
 *  number missing in a dashed ring) and the amber dot of a change not used yet. */
export function BriefButton({ ready, missing, changed, line, title, onClick }: BriefButtonProps) {
  return (
    <div className="sn-brf">
      <button type="button" className={`sn-briefb${ready ? " ready" : " not-ready"}${changed ? " changed" : ""}`} onClick={onClick} title={title} aria-label={`Brief: ${line}${changed ? `, building ${changed.version} changed` : ""}`}>
        <BriefMark ready={ready} missing={missing} changed={!!changed} />
        <span className="tx">
          <span className="nm">Brief</span>
          <span className="st">{line}</span>
        </span>
      </button>
    </div>
  );
}

/** The indicator, shared by the Brief button and the brief's folded strip: a tick when ready, else the number missing in
 *  a dashed ring; an amber dot while the building has a change the design does not use yet. */
export function BriefMark({ ready, missing, changed }: { ready: boolean; missing: number; changed: boolean }) {
  return (
    <span className={`sn-bmark${ready ? " ready" : ""}`} aria-hidden="true">
      {ready ? "✓" : missing}
      {changed && <i className="dot" />}
    </span>
  );
}

function LinkButton({ on, i, onLink, a, b }: { on: boolean; i: 0 | 1; onLink: (i: 0 | 1) => void; a: Step; b: Step }): ReactNode {
  const title = on ? `${stepName(a)} and ${stepName(b)} are linked: they run together. Click to run them one by one` : `${stepName(a)} and ${stepName(b)} are not linked. Click to link them, so they run together`;
  return (
    <button type="button" className={`sn-lk${on ? " on" : " off"}`} aria-pressed={on} aria-label={title} title={title} onClick={() => onLink(i)}>
      {on ? LINK_ICON : UNLINK_ICON}
    </button>
  );
}
