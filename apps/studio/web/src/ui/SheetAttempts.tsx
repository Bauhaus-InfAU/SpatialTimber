/** @jsxRuntime automatic */
// The design attempts on the design sheet (2026-10-20: "the most interesting part of the design report is the
// recounting of the design attempts and list of what worked and not. i want for each attempt also an image ... and
// bring it to the top after the instructions"; H085). Per apartment (and walls option) its attempts in order, each with
// its picture (drawn as the canvas draws a plan), what was tried, what worked and what did not; a malformed attempt
// with its words and the reason instead of a picture; a task before attempts had plans with its words only. A picture
// opens large on a click (H099, ui/PictureZoom.tsx), the arrows step through the attempts.
import type { AttemptGroup, SheetAttempt } from "../studio/sheet";
import { textsIn, useTexts } from "@spatialtimber/ui/src/lang";
import { JOBS } from "../texts/jobs";
import { FRAME, PlanThumb } from "./SheetPictures";
import { Zoomable } from "./PictureZoom";
import "../styles/sheet.css";

/** An attempt shown large (H099): its drawing with the rooms' names and areas, what was tried, worked and did not. */
function attemptItem(g: AttemptGroup, a: SheetAttempt) {
  const d = a.drawing!;
  const t = textsIn(JOBS);
  return {
    caption: t.attemptCaption(g.apartment, g.option, a.variant ? `${a.variant} ${a.n}` : a.n, a.tried),
    lines: [a.worked ? `+ ${a.worked}` : null, a.didNot ? `– ${a.didNot}` : null],
    render: (f: [number, number]) => <PlanThumb d={d} frame={f} labels detail={2} exact title={t.attemptOf(a.n, g.apartment)} />,
  };
}

export function AttemptsBlock({ groups }: { groups: AttemptGroup[] }) {
  if (!groups.length) return null;
  const n = groups.reduce((s, g) => s + g.rows.length, 0);
  const t = useTexts(JOBS);
  return (
    <section className="sn-sec sn-attempts" aria-label={t.attemptsLabel}>
      <h3 className="sn-h">{t.attempts} <span className="sn-h-n">{n}</span></h3>
      {groups.map((g) => (
        <div key={g.key} className="sn-att-apt">
          {groups.length > 1 || g.option ? (
            <span className="sn-att-aptid">
              {g.apartment}
              {g.option ? <em>{t.onWallsOf(g.option)}</em> : null}
            </span>
          ) : null}
          <ol className="sn-att-list">
            {g.rows.map((a, i) => (
              <li key={`${a.variant ?? ""}${a.n}-${i}`} className={`sn-att${a.problem ? " bad" : ""}`}>
                {a.drawing ? (
                  <Zoomable block="attempts" className="sn-att-pic" item={attemptItem(g, a)}>
                    <PlanThumb d={a.drawing} frame={FRAME.attempt} labels={false} title={t.attemptOf(a.n, g.apartment)} />
                    <span className="sn-att-n num">{a.variant ? `${a.variant} ${a.n}` : a.n}</span>
                  </Zoomable>
                ) : (
                  <div className="sn-att-pic">
                    <span className="sn-att-nopic">{a.problem ? t.notAPlan : t.noPicture}</span>
                    <span className="sn-att-n num">{a.variant ? `${a.variant} ${a.n}` : a.n}</span>
                  </div>
                )}
                {a.tried && <p className="sn-att-tried">{a.tried}</p>}
                {a.worked && <p className="sn-att-ok">{a.worked}</p>}
                {a.didNot && <p className="sn-att-no">{a.didNot}</p>}
                {a.problem && <p className="sn-att-problem" title={a.problem}>{a.problem}</p>}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}
