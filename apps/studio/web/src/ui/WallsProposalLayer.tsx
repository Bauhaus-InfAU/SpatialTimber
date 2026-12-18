// The walls a job proposes, over the plan (step 3; STEP3.md section 4.2, W3; AP14, AP27 point 5): a read-only layer of the
// design canvas, not the Walls tool (no drags; it uses only the pure helpers of studio/walls.ts through
// studio/wallsProposal.ts). The canvas shows the job's subdivision (S2) with the option's floors in its place, so her
// canvas paints the new outlines in the types' colours and the option's designs lie on them (ui/DesignCanvas.tsx takes
// `drawn`); this layer adds the marks of a drawing revision: the outlines as they were thin and dashed, the cells that
// changed hands hatched in the colour of the apartment that took them, the new outlines of the changed apartments
// heavy, a tag with each one's area and its change. The bar at the bottom: "J9 · new walls · option B of 2", the switch
// A | B | Today (keys 1, 2, 3 and 0; Today shows the walls and designs as they are, to flip and compare), per changed
// apartment its areas with the mix range and "outside the mix range" where it applies, its design after and before,
// the agent's reasons, then Accept, Not now and Close (Esc). Selecting an apartment still opens its designs (AP20).
import { useEffect, useMemo, useRef } from "react";
import type { Point2D } from "../building/her";
import { ringsPath } from "../design/model";
import type { XY } from "../design/model";
import { pinTyping } from "../studio/chatLock";
import type { SubdivisionDoc, WallsLetter } from "../studio/contract";
import { GRID, barRows, cameNote, cardActions, choiceForKey, optionOf, switchItems, viewMarks, viewTags, viewTitle } from "../studio/wallsProposal";
import type { Cell, ViewChoice, ViewDrawn, WallsCardModel } from "../studio/wallsProposal";
import { Icon } from "./Header";
import { useTexts } from "@spatialtimber/ui/lang";
import { COMMON } from "../texts/common";
import { JOBS } from "../texts/jobs";
import "../styles/wallsproposal.css";

/** What the canvas is handed while it shows a job's walls proposal (App holds it). */
export type WallsViewProps = {
  card: WallsCardModel;
  choice: ViewChoice;
  /** the subdivision the architect came from, when the view opened the job's one for it */
  came: string | null;
  /** the job's subdivision as it is (its floors before the option's) */
  base: SubdivisionDoc;
  /** what each apartment shows instead: the option's designs, the faded ones */
  drawn: Record<string, ViewDrawn>;
  busy: boolean;
  note: string | null;
  onSwitch: (c: ViewChoice) => void;
  onAccept: (option: WallsLetter) => void;
  onNotNow: () => void;
  onClose: () => void;
  onOpen: (sid: string) => void;
};

const xy = (rings: Point2D[][]): XY[][] => rings.map((r) => r.map((q) => [q.x, q.y] as XY));
const cellsPath = (cells: Cell[], dy: number) =>
  cells.map(([i, j]) => `M ${i * GRID} ${j * GRID + dy} h ${GRID} v ${GRID} h ${-GRID} Z`).join(" ");
const hatchId = (typeId: string) => `wp-hatch-${typeId.replace(/[^A-Za-z0-9_-]/g, "_") || "x"}`;

/** The marks of the option shown, in the canvas's overlay (world units; floor copy `fi` lies `offset * fi` lower). */
export function WallsProposalSvg({ view, offset, u, colourOf }: { view: WallsViewProps; offset: number; u: (px: number) => number; colourOf: (typeId: string) => string }) {
  const o = optionOf(view.card, view.choice);
  const marks = useMemo(() => viewMarks(view.base, o), [view.base, o]);
  if (!marks.length) return null;
  const types = [...new Set(marks.flatMap((m) => m.gained.map((g) => g.typeId)))];
  const step = 0.42;
  return (
    <g className="wp-layer">
      <defs>
        {types.map((t) => (
          <pattern key={t} id={hatchId(t)} patternUnits="userSpaceOnUse" width={step} height={step} patternTransform="rotate(45)">
            <rect width={step} height={step} fill={colourOf(t)} fillOpacity={0.3} />
            <line x1={0} y1={0} x2={0} y2={step} stroke={colourOf(t)} strokeWidth={step * 0.34} />
          </pattern>
        ))}
      </defs>
      {marks.map((m) => {
        const dy = offset * m.fi;
        return (
          <g key={m.floor}>
            {m.gained.map((g) => (
              <path key={`g${g.apartment}`} d={cellsPath(g.cells, dy)} className="wp-gained" fill={`url(#${hatchId(g.typeId)})`} />
            ))}
            {m.before.map((b) => (
              <path key={`b${b.apartment}`} d={ringsPath(xy(b.rings), dy)} className="wp-before" strokeWidth={u(1.4)} strokeDasharray={`${u(6)} ${u(4)}`} fillRule="evenodd" />
            ))}
            {m.after.map((a) => (
              <path key={`a${a.apartment}`} d={ringsPath(xy(a.rings), dy)} className="wp-after" strokeWidth={u(3.4)} fillRule="evenodd" />
            ))}
          </g>
        );
      })}
    </g>
  );
}

/** The tags of the changed apartments and the bar (screen pixels, over the canvas). */
export function WallsProposalHtml({ view, offset, toScreen, size }: { view: WallsViewProps; offset: number; toScreen: (p: Point2D) => { x: number; y: number }; size: { w: number; h: number } }) {
  const { card, choice } = view;
  const w = useTexts(JOBS);
  const common = useTexts(COMMON);
  const o = optionOf(card, choice);
  const tags = useMemo(() => viewTags(view.base, o, offset), [view.base, o, offset]);
  const live = useRef(view);
  live.current = view;
  // keys 1, 2, 3 and 0 flip between the options and today's walls; Esc closes the view
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (pinTyping()) return;      // the digits are the PIN's while the chat lock's slots are open
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const v = live.current;
      if (e.key === "Escape") {
        v.onClose();
        return;
      }
      const c = choiceForKey(v.card, e.key);
      if (c) {
        e.preventDefault();
        v.onSwitch(c);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const act = cardActions(card);
  const a = o ? act.accept.find((x) => x.option === o.option) ?? null : null;
  const rows = o ? barRows(o) : [];
  const came = cameNote(card, view.came);
  return (
    <>
      {tags.map((t) => {
        const at = toScreen(t.at);
        if (at.x < -60 || at.y < -30 || at.x > size.w + 60 || at.y > size.h + 30) return null;
        return (
          <span key={t.apartment} className={`wp-tag num${t.outside ? " out" : ""}`} style={{ left: at.x, top: at.y }}>
            {t.text}
          </span>
        );
      })}
      <div className="wp-bar sn-hit-ignore" role="region" aria-label={w.wallsProposedBy(card.job)}>
        <div className="wp-bar-head">
          <div className="wp-bar-title">
            <b>{viewTitle(card, choice)}</b>
            {came && <span className="wp-came">{came}</span>}
          </div>
          <button type="button" className="sd-iconbtn wp-x" onClick={view.onClose} aria-label={w.closeProposal} title={view.came && view.came !== card.from ? w.closeAndOpen(view.came) : w.closeEsc}>
            <Icon name="x" />
          </button>
        </div>
        <div className="st-seg wp-switch" role="tablist" aria-label={w.optionsAndToday}>
          {switchItems(card).map((s) => (
            <button key={s.key} type="button" role="tab" aria-selected={choice === s.choice} className={choice === s.choice ? "active" : ""} onClick={() => view.onSwitch(s.choice)} title={s.choice === "today" ? w.todayCompare : w.optionKey(s.label, s.key)}>
              {s.label}
              <kbd>{s.key}</kbd>
            </button>
          ))}
        </div>
        <div className="wp-bar-body st-scroll">
          {!o && <p className="wp-quiet">{w.asToday}</p>}
          {o?.why && <p className="wp-why-all">{o.why}</p>}
          {rows.length > 0 && (
            <ul className="wp-rows">
              {rows.map((r) => (
                <li key={r.id} className={r.outside ? "out" : ""}>
                  <span className="num">{r.text}</span>
                  {r.outside && <span className="wp-outside">{w.outsideMix}</span>}
                  {r.changed && <span className="w">{r.changed}</span>}
                  {(r.after || r.before) && (
                    <span className="w">
                      {r.after ? <>{w.designWord}<b>{r.after}</b></> : w.noDesignHere}
                      {r.before ? w.todayAfterDot(r.before) : ""}
                    </span>
                  )}
                  {r.why && <span className="w wp-reason">{r.why}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="wp-bar-act">
          {act.status && <span className="wp-status">{act.status}</span>}
          <span className="wp-sp" />
          {act.notNow && (
            <button type="button" className="st-btn st-btn--sm st-btn--ghost" disabled={view.busy} onClick={view.onNotNow} title={w.notNowTitleCard}>
              {w.notNow}
            </button>
          )}
          <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={view.onClose}>{common.close}</button>
          {a &&
            (a.opens ? (
              <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => view.onOpen(a.opens!)}>{a.label}</button>
            ) : (
              <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={view.busy} onClick={() => view.onAccept(a.option)} title={a.title}>
                {a.label}
              </button>
            ))}
        </div>
        {view.note && <p className="wp-note" role="alert">{view.note}</p>}
      </div>
    </>
  );
}
