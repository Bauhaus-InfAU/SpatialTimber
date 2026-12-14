/** @jsxRuntime automatic */
// The four tabs of one plan (copied from the tab parts of studio/src/ui/DesignSheet.tsx, split out and changed here
// only: they read a plan's details of a job sheet; adapting a plan is asked for in the chat, so no buttons here). A plan
// without a review (decision DP25: one agent per job) has a Check tab in the Review tab's place: the tools' verdict per
// ticked line beside the designing agent's status. The Plan tab (H099) draws the plan in the building's orientation as
// the canvas does; the tools' PNG (the plan in its own grid frame) follows as a second picture; both open large.
import { useState } from "react";
import type { ReactNode } from "react";
import { measureSections, reviewRows } from "../design/model";
import type { PlanDetails } from "../design/model";
import type { SheetPlan } from "../studio/contract";
import { checkChip, checkOf, checkRows, planTabs } from "../studio/sheet";
import type { CheckFields } from "../studio/sheet";
import { isPlaced } from "../design/model";
import { BigImg, Zoomable } from "./PictureZoom";
import { FRAME, PlanThumb, ResultPic } from "./SheetPictures";
import type { Placed } from "../design/model";

const str = (v: unknown) => (typeof v === "string" ? v : v === null || v === undefined ? "" : JSON.stringify(v));

export function Field({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="ds-field">
      <span className="k">{k}</span>
      <div className="v">{children}</div>
    </div>
  );
}

function PlanTab({ plan, d }: { plan: SheetPlan; d: PlanDetails | undefined }) {
  return (
    <div className="ds-plan">
      {isPlaced(plan.drawing ?? null) && (
        <figure className="ds-pic">
          <Zoomable block="detail" className="ds-pic-zoom" item={{ caption: `${plan.apartment}, design ${plan.proposal}, in the building`, render: (f) => <ResultPic p={plan} frame={f} big /> }}>
            <PlanThumb d={plan.drawing as Placed} frame={FRAME.detail} labels detail={2} furniture title={`plan ${plan.proposal}`} />
          </Zoomable>
          <figcaption>In the building, as the canvas draws it.</figcaption>
        </figure>
      )}
      {plan.picture ? (
        <figure className="ds-pic ds-pic-png">
          <Zoomable block="detail" className="ds-pic-zoom png" item={{ caption: `${plan.apartment}, design ${plan.proposal}: the tools' picture`, lines: ["Drawn in the outline's own frame, as the designer saw it; it may be mirrored or turned against the canvas."], render: (f) => <BigImg src={plan.picture!} alt={`plan ${plan.proposal}`} frame={f} /> }}>
            <img src={plan.picture} alt={`plan ${plan.proposal}`} />
          </Zoomable>
          <figcaption>The tools' picture: drawn in the outline's own frame, as the designer saw it; it may be mirrored or turned against the canvas.</figcaption>
        </figure>
      ) : !isPlaced(plan.drawing ?? null) ? (
        <p className="ds-none">No plan picture.</p>
      ) : null}
      {!!(plan.concept || d?.design?.concept) && <p className="ds-concept">{str(plan.concept ?? d?.design?.concept)}</p>}
      {(d?.problems?.length ?? 0) > 0 && (
        <div className="st-alert st-alert--warning">
          {d!.problems!.map((p, i) => (
            <div key={i}>{p}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MeasuresTab({ d }: { d: PlanDetails | undefined }) {
  if (!d?.measures?.length) return <p className="ds-none">No measures: the plan has none yet, or the measures file ticks none.</p>;
  return (
    <div className="ds-measures">
      {d.measures_note?.words && <p className={`ds-mnote ${d.measures_note.state}`}>{d.measures_note.words}</p>}
      {measureSections(d.measures).map((sec) => (
        <section key={sec.section}>
          <h3 className="ds-h">{sec.section}</h3>
          <dl>
            {sec.rows.map((m) => (
              <div key={m.id} className={`ds-m st-${m.state.replace(/\s+/g, "-")}`}>
                <dt>{m.name}</dt>
                <dd>
                  <span className="val">{m.value ?? "-"}</span>
                  {m.state !== "computed" && <span className="ds-mstate">{m.state}</span>}
                  {m.detail && <span className="det">{m.detail}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

function ReportTab({ d }: { d: PlanDetails | undefined }) {
  const dr = d?.design;
  if (!dr) return <p className="ds-none">The designer wrote no report for this plan.</p>;
  const worked = (dr.worked as string[] | undefined) ?? [];
  const didnt = (dr.did_not_work as { what: string; why: string }[] | undefined) ?? [];
  const attempts = (dr.attempts as { n: number; idea: string; result: string }[] | undefined) ?? [];
  return (
    <div className="ds-report">
      {dr.outcome !== undefined && <Field k="Outcome">{str(dr.outcome)}</Field>}
      {dr.message_read !== undefined && <Field k="The instructions, as understood">{str(dr.message_read)}</Field>}
      {dr.concept !== undefined && <Field k="Concept">{str(dr.concept)}</Field>}
      {dr.strategy !== undefined && <Field k="Strategy">{str(dr.strategy)}</Field>}
      {dr.adapted_from !== undefined && <Field k="Adapted from">{str(dr.adapted_from)}</Field>}
      {worked.length > 0 && (
        <Field k="What worked">
          <ul className="ds-ul ok">{worked.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </Field>
      )}
      {didnt.length > 0 && (
        <Field k="What did not work, and why">
          <ul className="ds-ul no">
            {didnt.map((w, i) => (
              <li key={i}>
                <b>{w.what}</b>: {w.why}
              </li>
            ))}
          </ul>
        </Field>
      )}
      {attempts.length > 0 && (
        <Field k="Attempts">
          <ol className="ds-attempts">
            {attempts.map((a) => (
              <li key={a.n}>
                <span className="n num">{a.n}</span>
                <span>
                  {a.idea}
                  <i> {a.result}</i>
                </span>
              </li>
            ))}
          </ol>
        </Field>
      )}
      {(["kitchen", "entrance", "difficulty"] as const).map((k) => dr[k] !== undefined && <Field key={k} k={k[0].toUpperCase() + k.slice(1)}>{str(dr[k])}</Field>)}
    </div>
  );
}

function CheckTab({ plan, d }: { plan: SheetPlan & CheckFields; d: PlanDetails | undefined }) {
  const c = checkOf(d);
  const chip = checkChip({ ...plan, valid: plan.valid ?? c?.valid ?? null, target: plan.target ?? c?.target ?? null });
  const rows = checkRows(d);
  const nDiff = rows.filter((r) => r.differs).length;
  return (
    <div className="ds-review">
      <div className={`ds-verdict v-${chip?.tone === "ok" ? "accepted" : chip?.tone === "warn" ? "rejected" : "plain"}`}>
        <span className="k">Checked by the tools</span>
        <b>{chip?.text ?? "not judged"}</b>
        {nDiff > 0 && <span className="ds-dis-count">{nDiff} line{nDiff > 1 ? "s" : ""} where the designer's report and the tools differ</span>}
      </div>
      <p className="ds-concept">No review: no second agent reviewed this plan. The tools judged the lines they cover; the designer's report judges the others.</p>
      {(c?.failures?.length ?? 0) > 0 && (
        <ul className="ds-ul no">
          {c!.failures!.map((x, i) => <li key={i}>{x}</li>)}
        </ul>
      )}
      {rows.length > 0 && (
        <table className="ds-items">
          <thead>
            <tr>
              <th>Line</th>
              <th>Tools</th>
              <th>Designer</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.differs ? "dis" : ""}>
                <td>
                  <span className="ds-file">{r.file}</span> {r.name}
                  {r.why && <span className="ev">{r.why}</span>}
                </td>
                <td>
                  <span className={`ds-verd v-${r.tools.replace(/\s+/g, "-")}`}>{r.tools}</span>
                </td>
                <td>
                  <span className={`ds-verd v-${(r.design ?? "").replace(/\s+/g, "-")}`}>{r.design ?? "-"}</span>
                  {r.differs && <span className="ds-dis" title="The designer's report and the tools differ on this line">differs</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ReviewTab({ plan, d }: { plan: SheetPlan; d: PlanDetails | undefined }) {
  const rv = d?.review;
  if (d && !rv) return <CheckTab plan={plan} d={d} />;
  if (!d || !rv) return <p className="ds-none">No review of this plan.</p>;
  const rows = reviewRows(d);
  const nDis = rows.filter((r) => r.disagree).length;
  return (
    <div className="ds-review">
      <div className={`ds-verdict v-${str(rv.verdict).replace(/\s+/g, "-")}`}>
        <span className="k">Verdict</span>
        <b>{str(rv.verdict)}</b>
        {nDis > 0 && <span className="ds-dis-count">{nDis} line{nDis > 1 ? "s" : ""} where designer and reviewer disagree</span>}
      </div>
      {rv.summary !== undefined && <p className="ds-concept">{str(rv.summary)}</p>}
      <table className="ds-items">
        <thead>
          <tr>
            <th>Line</th>
            <th>Review</th>
            <th>Designer</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.file}:${r.id}`} className={r.disagree ? "dis" : ""}>
              <td>
                <span className="ds-file">{r.file}</span> {r.name}
                {r.evidence && <span className="ev">{r.evidence}</span>}
              </td>
              <td>
                <span className={`ds-verd v-${(r.review ?? "").replace(/\s+/g, "-")}`}>{r.review ?? "-"}</span>
                {r.how && <span className="ds-how">{r.how}</span>}
              </td>
              <td>
                <span className={`ds-verd v-${(r.design ?? "").replace(/\s+/g, "-")}`}>{r.design ?? "-"}</span>
                {r.disagree && <span className="ds-dis" title="Designer and reviewer disagree on this line">differs</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A plan's four tabs: Plan, Measures, Design report, Review (Check for a plan without a review). */
export function PlanTabs({ plan, d }: { plan: SheetPlan; d: PlanDetails | undefined }) {
  const [tab, setTab] = useState<"plan" | "measures" | "report" | "review">("plan");
  return (
    <>
      <div className="st-tabs bp-tabs" role="tablist">
        {planTabs(d).map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`st-tab${tab === t.id ? " active" : ""}`} onClick={() => setTab(t.id)}>
            {t.label}
            {t.count !== null && <span className={`bp-count${t.id === "review" ? " ds-dis-badge" : ""}`}>{t.count}</span>}
          </button>
        ))}
      </div>
      <div className="sn-tabbody">
        {tab === "plan" && <PlanTab plan={plan} d={d} />}
        {tab === "measures" && <MeasuresTab d={d} />}
        {tab === "report" && <ReportTab d={d} />}
        {tab === "review" && <ReviewTab plan={plan} d={d} />}
      </div>
    </>
  );
}
