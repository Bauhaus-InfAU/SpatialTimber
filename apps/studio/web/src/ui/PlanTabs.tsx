/** @jsxRuntime automatic */
// The four tabs of one plan (copied from the tab parts of studio/src/ui/DesignSheet.tsx, split out and changed here
// only: they read a plan's details of a job sheet; adapting a plan is asked for in the chat, so no buttons here). A plan
// without a review (decision DP25: one agent per job) has a Check tab in the Review tab's place: the tools' verdict per
// ticked line beside the designing agent's status. The Plan tab (H099) draws the plan in the building's orientation as
// the canvas does; the tools' PNG (the plan in its own grid frame) follows as a second picture; both open large.
import { useState } from "react";
import type { ReactNode } from "react";
import { useLang, useTexts } from "@spatialtimber/ui/lang";
import { DESIGNS } from "../texts/designs";
import { useSaid, useServerTexts } from "../texts/server";
import { lineName, lineTitle } from "../texts/performance";
import { nameSaid } from "../texts/titles";
import { SHOWN_TITLES } from "../studio/perfView";
import { fileLabel } from "../brief/model";
import { measureSections, reviewRows } from "../design/model";
import type { PlanDetails } from "../design/model";
import type { SheetPlan } from "../studio/contract";
import { checkChip, checkOf, checkRows, failureLines, planTabs, verdictWord } from "../studio/sheet";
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
  const t = useTexts(DESIGNS);
  const say = useSaid();
  const concept = plan.concept ?? d?.design?.concept;
  return (
    <div className="ds-plan">
      {isPlaced(plan.drawing ?? null) && (
        <figure className="ds-pic">
          <Zoomable block="detail" className="ds-pic-zoom" item={{ caption: t.capInBuilding(plan.apartment, plan.proposal), render: (f) => <ResultPic p={plan} frame={f} big /> }}>
            <PlanThumb d={plan.drawing as Placed} frame={FRAME.detail} labels detail={2} furniture title={t.planOf(plan.proposal)} />
          </Zoomable>
          <figcaption>{t.inBuilding}</figcaption>
        </figure>
      )}
      {plan.picture ? (
        <figure className="ds-pic ds-pic-png">
          <Zoomable block="detail" className="ds-pic-zoom png" item={{ caption: t.capToolsPicture(plan.apartment, plan.proposal), lines: [t.ownFrame], render: (f) => <BigImg src={plan.picture!} alt={t.planOf(plan.proposal)} frame={f} /> }}>
            <img src={plan.picture} alt={t.planOf(plan.proposal)} />
          </Zoomable>
          <figcaption>{t.toolsPicture}</figcaption>
        </figure>
      ) : !isPlaced(plan.drawing ?? null) ? (
        <p className="ds-none">{t.noPicture}</p>
      ) : null}
      {!!(plan.concept || d?.design?.concept) && <p className="ds-concept">{typeof concept === "string" && concept === plan.concept ? say(concept, plan.concept_codes ?? undefined) : str(concept)}</p>}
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
  const t = useTexts(DESIGNS);
  const say = useSaid();
  const lang = useLang();
  if (!d?.measures?.length) return <p className="ds-none">{t.noMeasures}</p>;
  // a row's name, its section and its state in the language shown: the name by the line's id while it is the standard's
  // (or the name the studio shows the line by), the section by the brief's headings; the value and its detail by
  // the codes the server sends beside them
  const nameOf = (m: { id: string; name: string }) => (SHOWN_TITLES[m.id] === m.name ? lineName(m.id, m.name, lang) : lineTitle(m.id, m.name, lang));
  return (
    <div className="ds-measures">
      {d.measures_note?.words && <p className={`ds-mnote ${d.measures_note.state}`}>{say(d.measures_note.words, d.measures_note.words_code)}</p>}
      {measureSections(d.measures).map((sec) => (
        <section key={sec.section}>
          <h3 className="ds-h">{nameSaid("briefgroup", sec.section, sec.section, lang)}</h3>
          <dl>
            {sec.rows.map((m) => (
              <div key={m.id} className={`ds-m st-${m.state.replace(/\s+/g, "-")}`}>
                <dt>{nameOf(m)}</dt>
                <dd>
                  <span className="val">{m.value == null ? "-" : say(m.value, m.value_code)}</span>
                  {m.state !== "computed" && <span className="ds-mstate">{t.measureState(m.state)}</span>}
                  {m.detail && <span className="det">{say(m.detail, m.detail_code)}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

/** The design report of a plan (exported for the tests: a tab opens on a click). */
export function ReportTab({ d }: { d: PlanDetails | undefined }) {
  const t = useTexts(DESIGNS);
  const say = useSaid();
  const dr = d?.design;
  // the words the studio itself wrote into a report (a plan placed from the archive) by their codes, an agent's own as written
  const own = (k: "concept" | "strategy", v: unknown) => (typeof v === "string" ? say(v, d?.design_codes?.[k] ?? undefined) : str(v));
  if (!dr) return <p className="ds-none">{t.noReport}</p>;
  const worked = (dr.worked as string[] | undefined) ?? [];
  const didnt = (dr.did_not_work as { what: string; why: string }[] | undefined) ?? [];
  const attempts = (dr.attempts as { n: number; idea: string; result: string }[] | undefined) ?? [];
  return (
    <div className="ds-report">
      {dr.outcome !== undefined && <Field k={t.outcome}>{typeof dr.outcome === "string" ? t.outcomeSaid(dr.outcome) : str(dr.outcome)}</Field>}
      {dr.message_read !== undefined && <Field k={t.asUnderstood}>{str(dr.message_read)}</Field>}
      {dr.concept !== undefined && <Field k={t.concept}>{own("concept", dr.concept)}</Field>}
      {dr.strategy !== undefined && <Field k={t.strategy}>{own("strategy", dr.strategy)}</Field>}
      {dr.adapted_from !== undefined && <Field k={t.adaptedFrom}>{str(dr.adapted_from)}</Field>}
      {worked.length > 0 && (
        <Field k={t.whatWorked}>
          <ul className="ds-ul ok">{worked.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </Field>
      )}
      {didnt.length > 0 && (
        <Field k={t.whatDidNot}>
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
        <Field k={t.attempts}>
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
      {(["kitchen", "entrance", "difficulty"] as const).map((k) => dr[k] !== undefined && <Field key={k} k={t.reportField(k)}>{str(dr[k])}</Field>)}
    </div>
  );
}

/** The Check tab of a plan without a review (exported for the tests: a tab opens on a click). */
export function CheckTab({ plan, d }: { plan: SheetPlan & CheckFields; d: PlanDetails | undefined }) {
  const t = useTexts(DESIGNS);
  const c = checkOf(d);
  const chip = checkChip({ ...plan, valid: plan.valid ?? c?.valid ?? null, target: plan.target ?? c?.target ?? null });
  useServerTexts();
  const rows = checkRows(d);
  const failures = failureLines(c);
  const nDiff = rows.filter((r) => r.differs && !r.own).length;      // (the line speaks of the tools)
  return (
    <div className="ds-review">
      <div className={`ds-verdict v-${chip?.tone === "ok" ? "accepted" : chip?.tone === "warn" ? "rejected" : "plain"}`}>
        <span className="k">{t.checkedByTools}</span>
        <b>{chip?.text ?? t.notJudged}</b>
        {nDiff > 0 && <span className="ds-dis-count">{t.linesToolsDiffer(nDiff)}</span>}
      </div>
      <p className="ds-concept">
        {t.noSecondAgent}
        {rows.some((r) => r.own) && ` ${t.ownNote}`}
      </p>
      {failures.length > 0 && (
        <ul className="ds-ul no">
          {failures.map((x, i) => <li key={i}>{x}</li>)}
        </ul>
      )}
      {rows.length > 0 && (
        <table className="ds-items">
          <thead>
            <tr>
              <th>{t.colLine}</th>
              <th>{t.colTools}</th>
              <th>{t.colDesigner}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.differs ? "dis" : ""}>
                <td>
                  <span className="ds-file">{fileLabel(r.file)}</span> {r.name}
                  {r.why && <span className="ev">{r.why}</span>}
                </td>
                <td>
                  <span className={`ds-verd v-${r.tools.replace(/\s+/g, "-")}`}>{verdictWord(r.tools)}</span>
                  {r.own && <span className="ds-how" title={t.ownCheckTitle}>{t.ownCheck}</span>}
                </td>
                <td>
                  <span className={`ds-verd v-${(r.design ?? "").replace(/\s+/g, "-")}`}>{r.design ? verdictWord(r.design) : "-"}</span>
                  {r.differs && <span className="ds-dis" title={r.own ? t.ownDiffersTitle : t.toolsDifferTitle}>{t.differs}</span>}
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
  const t = useTexts(DESIGNS);
  const rv = d?.review;
  if (d && !rv) return <CheckTab plan={plan} d={d} />;
  if (!d || !rv) return <p className="ds-none">{t.noReview}</p>;
  const rows = reviewRows(d);
  const nDis = rows.filter((r) => r.disagree).length;
  return (
    <div className="ds-review">
      <div className={`ds-verdict v-${str(rv.verdict).replace(/\s+/g, "-")}`}>
        <span className="k">{t.verdict}</span>
        <b>{str(rv.verdict)}</b>
        {nDis > 0 && <span className="ds-dis-count">{t.linesDisagree(nDis)}</span>}
      </div>
      {rv.summary !== undefined && <p className="ds-concept">{str(rv.summary)}</p>}
      <table className="ds-items">
        <thead>
          <tr>
            <th>{t.colLine}</th>
            <th>{t.colReview}</th>
            <th>{t.colDesigner}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.file}:${r.id}`} className={r.disagree ? "dis" : ""}>
              <td>
                <span className="ds-file">{fileLabel(r.file)}</span> {r.name}
                {r.evidence && <span className="ev">{r.evidence}</span>}
              </td>
              <td>
                <span className={`ds-verd v-${(r.review ?? "").replace(/\s+/g, "-")}`}>{r.review ? verdictWord(r.review) : "-"}</span>
                {r.how && <span className="ds-how">{r.how}</span>}
              </td>
              <td>
                <span className={`ds-verd v-${(r.design ?? "").replace(/\s+/g, "-")}`}>{r.design ? verdictWord(r.design) : "-"}</span>
                {r.disagree && <span className="ds-dis" title={t.disagreeTitle}>{t.differs}</span>}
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
