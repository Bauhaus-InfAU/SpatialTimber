// The tool icons of the home page: the line pictograms of ui/favicons.mjs (16 px grid), cut into parts so each can move. One loop per app,
// played while `play` is set: on the page only on hover and keyboard focus (home.css, .lh-glyph), on the boards always.
import type { ReactNode } from "react";
import type { AppName } from "@spatialtimber/ui";

const P = (d: string, cls?: string, len?: boolean) => <path d={d} className={cls} pathLength={len ? 1 : undefined} />;

const PARTS: Record<AppName | "home", ReactNode> = {
  // three storeys stacked: they land one after another
  home: <>{P("M2.5 10.5 H13.5 V13.25 H2.5 Z", "li-st li-st1")}{P("M2.5 6.75 H13.5 V9.25 H2.5 Z", "li-st li-st2")}{P("M2.5 2.75 H13.5 V5.5 H2.5 Z", "li-st li-st3")}</>,
  // a pencil drawing the corner of a plan: the pencil is drawn first, then the L in one even stroke
  studio: <>{P("M11.75 2.25 L13.75 4.25 L7.25 10.75 L4.75 11.25 L5.25 8.75 Z", "li-pen", true)}{P("M10.25 3.75 L12.25 5.75", "li-pen2", true)}{P("M2.5 5.5 V13.5 H10.5", "li-l", true)}</>,
  // a pool of designs: the four plans come up in turn
  archive: <>{P("M2.5 2.5 H7 V7 H2.5 Z", "li-pool li-p1")}{P("M9 2.5 H13.5 V7 H9 Z", "li-pool li-p2")}{P("M9 9 H13.5 V13.5 H9 Z", "li-pool li-p3")}{P("M2.5 9 H7 V13.5 H2.5 Z", "li-pool li-p4")}</>,
  // a floor split into apartments: the two party walls are drawn one after the other
  mix: <>{P("M1.75 4.5 H14.25 V11.5 H1.75 Z")}{P("M6 4.5 V11.5", "li-pw li-pw1", true)}{P("M10.5 4.5 V11.5", "li-pw li-pw2", true)}</>,
  // a plan with rooms and a door: the inner walls are drawn one after another, the door left open
  layout: <>{P("M2.5 2.5 H13.5 V13.5 H2.5 Z")}{P("M8.5 2.5 V8.5", "li-w li-w1", true)}{P("M8.5 8.5 H13.5", "li-w li-w2", true)}{P("M6 8.5 H2.5", "li-w li-w3", true)}</>,
  // a chair from the side: it rocks back on its back leg
  furnisher: <g className="li-rock">{P("M4 2.25 L5 9 V13.75 M5 9 H12 V13.75")}</g>,
  // a beam on two pinned supports: the load comes down and the beam bends
  structure: <>
    <path d="M2.5 7.5 Q8 12.5 13.5 7.5" className="li-beam"><animate attributeName="d" dur="2.4s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.4;0.7;1" keySplines=".4 0 .2 1;.4 0 .2 1;.4 0 .2 1" values="M2.5 7.5 Q8 7.5 13.5 7.5;M2.5 7.5 Q8 12.5 13.5 7.5;M2.5 7.5 Q8 12.5 13.5 7.5;M2.5 7.5 Q8 7.5 13.5 7.5" /></path>
    {P("M2.5 7.5 L1 10.5 H4 Z M13.5 7.5 L12 10.5 H15 Z")}
    <g className="li-load">{P("M8 1.75 V6.25 M6.5 4.75 L8 6.25 L9.5 4.75")}</g>
  </>,
};

// the beam's bending is an svg animation, which CSS cannot hold: a still structure icon is drawn without it
const STILL_BEAM = <>{P("M2.5 7.5 Q8 12.5 13.5 7.5 M2.5 7.5 L1 10.5 H4 Z M13.5 7.5 L12 10.5 H15 Z M8 1.75 V6.25 M6.5 4.75 L8 6.25 L9.5 4.75")}</>;

/** The icon at rest (`play` false) or moving. Still icons show the end state of each loop. */
export function LineIcon({ name, play, anim }: { name: AppName | "home"; play: boolean; anim?: boolean }) {
  return (
    <span className={"st-glyph li-icon" + (play ? " li-play" : "")} data-anim={anim ? "" : undefined}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1} strokeLinecap="round" strokeLinejoin="round">{play || name !== "structure" ? PARTS[name] : STILL_BEAM}</svg>
    </span>
  );
}
