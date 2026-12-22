// The job sheet (AP12; DESIGN.md section 5), one frame for every kind, over the right side of the canvas where today's
// design sheet opens. Title block (job, kind, state, agent, time, cost; Stop while it runs), then one scroll: the result
// (plans to accept per apartment or all, brief lines to accept, a report text, an option card), what was asked (led by
// the summary of the architect's instructions) and the general report. A plan's "details" opens its four tabs. A design or
// archive job runs one agent (decision DP25): its plans show the tools' check ("valid, target met") and the sheet says
// "Checked by the tools; no review."; a job with a review, and designs of earlier jobs that had one, show the verdict.
// The architect's own edit (kind edit, WP3): "By hand", no cost; what was asked is the design it started from and the
// steps in words. A number the agent computed with its own script (DP23, STEP2.md 5.2) is listed as "computed by the
// agent's own script hall (run 2)", with the script and its output on a click; a mark without a recorded run as the
// agent's judgement. Under a plan's check, the verdict of each project tool serving a criteria line ("the project's tool
// bedroom_size@1: met (18.75 m²)", or why it could not run; STEP2.md 5.3), read again while one is computing; the
// check's words stay the floorplan tools'. Beside them the lines of the studio's parts about the plan (EXTEND.md 3.4,
// E0; ui/PlanFlags.tsx), and the parts' own blocks: under the result for the task, in a plan's details for the plan
// (studio/registries.ts `partSheetBlocks`, from src/parts/index.ts).
// A job that may move apartment walls (step 3, STEP3.md section 4.3): its inputs start with the permission line, and its
// result with the options (ui/WallsCard.tsx `WallsOptionsBlock`: per option its picture, the areas before and after, the
// reasons, "Show on the canvas" and Accept); its plans follow as plan rows, accepted with their option.
// The pictures (H099; 2026-10-20: "the final result was cropped and flipped, not properly oriented ... something
// what can be clicked on and displayed fully"): a result's plan is drawn as the attempts are, placed in the building as
// the canvas places it, whole in its box (ui/SheetPictures.tsx `ResultPic`; the tools' PNG only where no drawing could be
// made); every picture of the sheet opens large on a click, Esc or a click outside closes it, the arrows step through
// its block (ui/PictureZoom.tsx).
// A research task (AP69, H167): its report formatted (studio/markdown.ts), and once done a link that opens it as research
// of the project in the research sheet over the canvas (ui/ResearchSheet.tsx).
import { useEffect, useMemo, useState } from "react";
import type { ComponentProps } from "react";
import { useTexts } from "@spatialtimber/ui/lang";
import { JOBS } from "../texts/jobs";
import { typeSaid } from "../texts/performance";
import { titleSaid } from "../texts/titles";
import { useSaid } from "../texts/server";
import { fmtCost, fmtSecs, usageNote } from "../design/model";
import type { AptDesigns, JobView, SheetPlan } from "../studio/contract";
import { aptOrigin, criteriaWords, sourceWord, unmetTitle } from "../studio/layoutSource";
import { agentLine, canStop, isActive, isAsking, jobActivity, jobError, jobTitle, KIND_LABEL, STATE_LABEL, wallsPermission } from "../studio/jobs";
import { QuestionCard } from "./Chat";
import { attemptGroups, briefAsUsed, planArea, canAcceptAll, checkChip, checkedNote, detailKey, inputsModel, lineRows, plansByApartment, reportRows } from "../studio/sheet";
import type { CheckFields } from "../studio/sheet";
import { SheetArchive, useArchiveStatus } from "./ArchiveAdd";
import type { ArchiveStatus } from "../studio/archive";
import { ConditionsTable, SourceChip } from "./ArchiveCards";
import { Icon } from "./Header";
import { PlanTabs } from "./PlanTabs";
import { ScriptRun } from "./ToolCard";
import { scriptMarks } from "../studio/toolcard";
import { computing, normProjectChecks } from "../studio/ptools";
import { ProjectChecks } from "./ProjectChecks";
import { normPlanFlags } from "../studio/planFlags";
import { PlanFlags } from "./PlanFlags";
import { partSheetBlocks } from "../studio/registries";
import type { SheetBlockView } from "../studio/registries";
import { PAGE_PARTS } from "../parts/index";
import "../styles/planflags.css";
import type { SheetCtl } from "./useSheet";
import { WallsOptionsBlock } from "./WallsCard";
import { AttemptsBlock } from "./SheetAttempts";
import { Fold, ReportFold, TaskBlock } from "./SheetTask";
import { keepsToday } from "../studio/wallsProposal";
import "../styles/ptools.css";
import { useSettings } from "./useSettings";
import { cap, titleParts } from "../studio/settings";
import { BigImg, PictureZoom, Zoomable } from "./PictureZoom";
import { pictureName } from "../studio/zoom";
import { conceptSaid, ResultThumb } from "./SheetPictures";
import "../styles/zoom.css";
import { MdDoc, useOpenDoc } from "./ResearchSheet";

const X = <Icon name="x" />;

/** What an edit's sheet shows of its inputs (sheet.py `inputs.edit`). */
type EditInputs = { from: string | null; variant: string | null; note: string; steps: { n: number; words: string | null; /** the step in German, when the page stamped one */ words_de?: string | null; t: string | null }[] };

/** A design or archive job without the review option (DP25): the sheet's head says "no review". */
const noReview = (kind: string | undefined, review: boolean | undefined) => (kind === "design" || kind === "archive") && !review;

/** The archive part of a plan on the sheet: it reads "In the archive" or offers the one button Add to archive, which
 *  shows the check in place. */
type ArchivePart = { folder: string | null; status: ArchiveStatus | undefined; onChanged: () => void };

function PlanCard({ p, shown, canAccept, onShow, onAccept, onDetails, archive }: { p: SheetPlan & CheckFields; shown: boolean; canAccept: boolean; onShow: () => void; onAccept: () => void; onDetails: () => void; archive: ArchivePart }) {
  const chk = checkChip(p);
  const t = useTexts(JOBS);
  const say = useSaid();      // the plan's concept and check by their codes, once the server's tables are in
  const why = p.why ? say(p.why, p.why_code) : null;      // why it cannot be accepted now, in the language shown
  const concept = conceptSaid(p);
  return (
    <div className={`sn-plan${shown ? " shown" : ""}${p.accepted ? " accepted" : ""}${p.fits === false ? " faded" : ""}`}>
      <ResultThumb p={p} onShow={onShow} />
      <div className="sn-plan-body">
        {concept && <Fold text={concept} max={150} className="sn-plan-concept" />}
        {p.source && (
          <p className="sn-plan-src">
            <SourceChip src={p.source} />
          </p>
        )}
        <p className="sn-plan-facts">
          {p.verdict && <span className={`ds-verd v-${p.verdict.replace(/\s+/g, "-")}`} title={t.verdictTitle}>{p.verdict}</span>}
          {chk && <span className={chk.tone === "warn" ? "sn-check sn-invalid" : `sn-check ds-verd${chk.tone === "ok" ? " v-met" : ""}`} title={t.checkedTitle}>{chk.text}</span>}
          {typeof p.furniture_score === "number" && <span className="num" title={t.furnitureTitle}>{t.furniture(p.furniture_score)}</span>}
          {planArea(p) !== null && <span className="num" title={t.areaTitle}>{t.m2(planArea(p)!)}</span>}
          {p.outcome === "best attempt" && <span className="sn-invalid" title={t.bestAttemptTitle}>{t.bestAttempt}</span>}
          {!!p.lines_differ && <span className="ds-dis">{t.nDiffer(p.lines_differ)}</span>}
        </p>
        <ProjectChecks checks={normProjectChecks((p as { project_checks?: unknown }).project_checks)} where="sheet" />
        <PlanFlags flags={normPlanFlags(p.plan_flags)} where="sheet" />
        {why && <p className="sn-invalid sn-why">{why}</p>}
        <div className="sn-plan-act">
          {p.accepted ? (
            <span className="sn-accepted"><Icon name="check" /> {t.accepted}</span>
          ) : (
            <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={!canAccept || !!p.why} title={why ?? undefined} onClick={onAccept}>{t.accept}</button>
          )}
          {canAccept && <SheetArchive folder={archive.folder} design={p.proposal} measured={!!p.measured} status={archive.status} onChanged={archive.onChanged} />}
          <button type="button" className="sn-linkbtn" onClick={onDetails}>{t.details}</button>
        </div>
      </div>
    </div>
  );
}

/** The apartments of the task (D3 round 3, Generated.dc.html): per apartment the plan shown, its area, its source, its
 *  place among the outline's variants (from the designs answer; without it among the task's plans) and the criteria it
 *  does not meet (the count in clay, the lines on hover). A row shows its plan on the canvas. */
function TaskApartments({ groups, shownOf, designs, typeOf, onShow }: {
  groups: { apartment: string; plans: SheetPlan[] }[];
  shownOf: (apartment: string, plans: SheetPlan[]) => string;
  designs?: Record<string, AptDesigns> | null;
  typeOf?: ((apartment: string) => string | null) | null;
  onShow: (apartment: string, proposal: string) => void;
}) {
  const t = useTexts(JOBS);
  return (
    <div className="sn-taskapts">
      <h4 className="sn-taskapts-h">{t.aptsOfTask}</h4>
      <table>
        <thead>
          <tr><th>{t.thApartment}</th><th className="num">{t.thArea}</th><th>{t.thSource}</th><th>{t.thVariant}</th><th>{t.thCriteria}</th></tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const id = shownOf(g.apartment, g.plans);
            const p = g.plans.find((x) => x.proposal === id) ?? g.plans[0];
            const o = aptOrigin(designs?.[g.apartment], p.proposal);
            const i = g.plans.indexOf(p);
            const variant = o && o.n > 0 ? t.nOf(o.n, o.of) : t.nOf(i + 1, g.plans.length);
            const area = planArea(p);
            const type = typeOf?.(g.apartment) ?? null;
            const unmet = p.unmet ?? null;
            return (
              <tr key={g.apartment} onClick={() => onShow(g.apartment, p.proposal)} title={t.showOnPlan(p.proposal)}>
                <td><b>{g.apartment}</b>{type ? ` · ${typeSaid(type)}` : ""}</td>
                <td className="num">{area !== null ? t.m2(area) : "–"}</td>
                <td>{sourceWord(p.source) ?? "–"}</td>
                <td>{variant}</td>
                <td className={unmet?.length ? "sn-unmet" : undefined} title={unmet?.length ? `${unmetTitle(unmet)}: ${unmet.map((u) => titleSaid("criterion", u.id, u.name)).join(", ")}` : undefined}>
                  {criteriaWords(unmet)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The blocks of the studio's parts (EXTEND.md 3.4, E0): under the result for the task, or in a plan's details. */
function PartBlocks({ where, v }: { where: "job" | "plan"; v: SheetBlockView }) {
  const blocks = partSheetBlocks(PAGE_PARTS, where, v);
  if (!blocks.length) return null;
  return (
    <>
      {blocks.map((b) => (
        <section key={b.key} className="sn-sec sn-part-block" data-part={b.part}>
          {b.title && <h3 className="sn-h">{b.title}</h3>}
          {b.node}
        </section>
      ))}
    </>
  );
}

/** The numbers of a job the agent computed with its own scripts (or marked so without a recorded run). */
function ScriptMarks({ marks, folder, job }: { marks: ReturnType<typeof scriptMarks>; folder: string; job: string }) {
  const t = useTexts(JOBS);
  if (!marks.length) return null;
  return (
    <section className="sn-sec">
      <h3 className="sn-h">{t.ownScripts}</h3>
      <ul className="tc-marks">
        {marks.map((m, i) => (
          <ScriptRun key={i} m={m} folder={folder} job={job} />
        ))}
      </ul>
    </section>
  );
}

export function JobSheet({
  job,
  sh,
  onClose,
  onStop,
  shownOnCanvas,
  focus,
  onShowPlan,
  onAccept,
  onAcceptAll,
  walls = null,
  designs = null,
  typeOf = null,
}: {
  job: JobView | null;
  sh: SheetCtl;
  onClose: () => void;
  onStop: (id: string) => void;
  shownOnCanvas: Record<string, string>;
  /** open at this plan's details (from an apartment's list of designs, AP20); `n` counts the requests */
  focus?: { proposal: string; n: number } | null;
  onShowPlan: (apartment: string, proposal: string) => void;
  onAccept: (ids: string[]) => void;
  onAcceptAll: (job: string) => void;
  /** the options of a job that may move walls (step 3), when it left some; `onCanvas`: the canvas shows the job's
   *  subdivision, where an option's plans are shown only with their option, over the plan */
  walls?: (ComponentProps<typeof WallsOptionsBlock> & { onCanvas?: boolean }) | null;
  /** D3 round 3: the designs answer (each apartment's variants for "n of N" in the list of the task's apartments) */
  designs?: Record<string, AptDesigns> | null;
  /** D3 round 3: an apartment's type ("4r") for that list */
  typeOf?: ((apartment: string) => string | null) | null;
}) {
  const S = useSettings();
  const t = useTexts(JOBS);
  const say = useSaid();
  const openDoc = useOpenDoc();
  const s = sh.sheet;
  const [detail, setDetail] = useState<SheetPlan | null>(null);
  useEffect(() => setDetail(null), [s?.head.id]);
  useEffect(() => {
    const p = focus ? s?.result.plans?.find((x) => x.proposal === focus.proposal) : undefined;
    if (p) setDetail(p);
    // a new request, or the sheet of its job has arrived
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n, s?.head.id]);
  // a project tool still computing a plan's verdict (the measure worker): read the sheet again until it has
  const pending = (s?.result.plans ?? []).some((p) => computing(normProjectChecks((p as { project_checks?: unknown }).project_checks)));
  const reload = sh.reload;
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => void reload(), 2000);
    return () => clearTimeout(t);
  }, [pending, s, reload]);
  const state = job?.state ?? s?.head.state ?? null;
  const done = state === "done";
  // which of the sheet's plans are in the archive (asked once the job has ended, and again after an addition)
  const planIds = useMemo(() => (done ? (s?.result.plans ?? []).map((p) => p.proposal) : []), [done, s?.result.plans]);
  const arch = useArchiveStatus(sh.folder, planIds);
  /** the walls option a plan belongs to (its letter), when the job's options move walls */
  const wallsOption = (proposal: string): string | null => {
    const k = proposal.split("/").pop() ?? "";
    return walls?.onCanvas && walls.card.options.some((o) => o.option === k && !keepsToday(o)) ? k : null;
  };
  const head = s?.head;

  let body;
  if (sh.error) body = <div className="st-alert st-alert--warning">{sh.error}</div>;
  else if (!s) body = <p className="ds-none">{t.readingSheet(S.names.sheet)}</p>;
  else if (detail) {
    const cur = s.result.plans?.find((x) => x.proposal === detail.proposal) ?? detail;
    body = (
      <div className="sn-detail">
        <button type="button" className="sn-linkbtn sn-backlink" onClick={() => setDetail(null)}>
          <Icon name="back" /> {t.allOf(s.head.id)}
        </button>
        <div className="sn-detail-id">
          <b>{cur.apartment}</b> <span className="num">{cur.proposal}</span>
          {cur.accepted ? (
            <span className="sn-accepted"><Icon name="check" /> {t.accepted}</span>
          ) : (
            <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={!done || !!cur.why} title={cur.why ? say(cur.why, cur.why_code) : undefined} onClick={() => onAccept([cur.proposal])}>{t.accept}</button>
          )}
        </div>
        {cur.why && <p className="sn-invalid sn-why">{t.lookNotApply(say(cur.why, cur.why_code))}</p>}
        <div className="sn-detail-arch">
          {done && <SheetArchive key={cur.proposal} folder={sh.folder} design={cur.proposal} measured={!!cur.measured} status={arch.by[cur.proposal]} onChanged={arch.reload} />}
        </div>
        {cur.source_line && <p className="sn-source-line">{say(cur.source_line, cur.source_line_code)}</p>}
        <ProjectChecks checks={normProjectChecks((cur as { project_checks?: unknown }).project_checks)} where="sheet" />
        <PlanFlags flags={normPlanFlags(cur.plan_flags)} where="sheet" />
        {(cur.conditions?.length ?? 0) > 0 && <ConditionsTable rows={cur.conditions} />}
        <PartBlocks where="plan" v={{ sheet: s, job, plan: cur, folder: sh.folder ?? null }} />
        <PlanTabs plan={cur} d={s.details?.[detailKey(cur.proposal)]} />
        <ScriptMarks marks={scriptMarks(s.details as never).filter((m) => m.plan === detailKey(cur.proposal))} folder={sh.folder ?? ""} job={s.head.id} />
      </div>
    );
  } else {
    const groups = plansByApartment(s);
    const lines = lineRows(s.result.lines);
    const inputs = inputsModel(s);
    const report = reportRows(s);
    const used = briefAsUsed(s);
    const edit = s.head.kind === "edit" ? ((s.inputs as { edit?: EditInputs | null }).edit ?? null) : null;
    const acceptable = lines.filter((l) => !l.conflict && !l.accepted);
    const questions = s.questions?.length ? s.questions : job?.questions ?? [];
    const checked = done ? checkedNote(s) : null;
    const attempts = attemptGroups(s);
    const shownOf = (apt: string, plans: SheetPlan[]) => shownOnCanvas[apt] ?? plans.find((x) => !x.accepted)?.proposal ?? plans[0].proposal;
    body = (
      <>
        {questions.length > 0 && job && (
          <section className="sn-sec">
            <h3 className="sn-h">{isAsking(job.state) ? t.waitingForAnswer : t.itsQuestions(questions.length)}</h3>
            {questions.map((q) => (
              <QuestionCard key={q.n} q={q} job={job} folder={sh.folder ?? ""} busy={false} from={false} onAnswer={(k, w) => void sh.answer(k, w)} />
            ))}
          </section>
        )}
        <TaskBlock
          sh={s}
          summary={inputs.summary}
          fields={inputs.fields}
          edit={edit}
          wallsLine={job?.walls || (s.inputs as { walls?: boolean }).walls === true ? wallsPermission(job?.apartments ?? s.inputs.apartments ?? []) : null}
          used={used}
        />

        <>
        <AttemptsBlock groups={attempts} />

        <section className="sn-sec">
          <h3 className="sn-h">{t.result}</h3>
          {(isActive(state ?? "proposed") || isAsking(state ?? "proposed")) && <p className="ds-none">{(job ? jobActivity(job) : null) ?? t.resultLater}</p>}
          {walls && <WallsOptionsBlock card={walls.card} ctl={walls.ctl} shown={walls.shown} onShow={walls.onShow} onAccept={walls.onAccept} onOpen={walls.onOpen} />}
          {checked && groups.length > 0 && <p className="sn-checked sn-source-line">{checked}</p>}
          {groups.length > 0 && <TaskApartments groups={groups} shownOf={shownOf} designs={designs} typeOf={typeOf} onShow={onShowPlan} />}
          {groups.length > 0 && canAcceptAll(s) && (
            <button type="button" className="st-btn st-btn--sm st-btn--primary sn-acceptall" onClick={() => onAcceptAll(s.head.id)}>
              {t.acceptAll(groups.length)}
            </button>
          )}
          {groups.map((g) => (
            <div key={g.apartment} className="sn-apt">
              <span className="sn-apt-id">{g.apartment}</span>
              <div className="sn-plans">
                {g.plans.map((p) => (
                  <PlanCard
                    key={p.proposal}
                    p={p}
                    shown={
                      wallsOption(p.proposal)
                        ? walls?.shown === wallsOption(p.proposal)   // an option's plan is shown with its option, over the plan
                        : shownOf(g.apartment, g.plans) === p.proposal
                    }
                    canAccept={done}
                    onShow={() => onShowPlan(g.apartment, p.proposal)}
                    onAccept={() => onAccept([p.proposal])}
                    archive={{ folder: sh.folder, status: arch.by[p.proposal], onChanged: arch.reload }}
                    onDetails={() => {
                      setDetail(p);
                      onShowPlan(g.apartment, p.proposal);
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
          {lines.length > 0 && (
            <div className="sn-lines">
              {done && acceptable.length > 0 && (
                <button type="button" className="st-btn st-btn--sm st-btn--primary sn-acceptall" onClick={() => void sh.acceptBrief("all")}>
                  {t.acceptAllLines(acceptable.length)}
                </button>
              )}
              <ul>
                {lines.map((l) => (
                  <li key={l.key} className={l.conflict ? "conflict" : ""}>
                    <span className={`bc-mark m-${l.kind === "text" ? "reworded" : l.kind}`}>{l.change}</span>
                    <span className="bc-where">{t.fileWhere(l.fileLabel)}</span>
                    <span className="sn-line-text">
                      {l.before && l.before !== l.after && <del>{l.before}</del>}
                      {l.after && <ins>{l.after}</ins>}
                      {l.conflict && <em>{t.changedSince(S.names.knowledge)}</em>}
                    </span>
                    {l.accepted && <span className="sn-accepted"><Icon name="check" />{t.inKnowledge(S.names.knowledge)}</span>}
                    {!l.conflict && !l.accepted && done && (
                      <button type="button" className="sn-linkbtn" onClick={() => void sh.acceptBrief([l.id])}>{t.acceptLine}</button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {s.result.health && (
            <p className="sn-health">
              {t.findings((s.result.health.findings ?? []).length, (s.result.health.findings ?? []).some((f) => f.fix?.by === "server"))}
            </p>
          )}
          {s.result.report_md && s.head.kind === "research" ? (
            <>
              {done && (
                <button type="button" className="rs-link sn-research-open" onClick={() => openDoc({ kind: "research", id: s.head.id })}>
                  {t.openResearch(s.head.id)}
                </button>
              )}
              <MdDoc text={s.result.report_md} className="sn-report" />
            </>
          ) : s.result.report_md ? (
            <div className="sn-md">{s.result.report_md}</div>
          ) : null}
          {(s.result.pictures ?? []).map((src) => (
            <Zoomable key={src} block="report" className="sn-md-zoom" item={{ caption: t.reportPicture(pictureName(src)), render: (f) => <BigImg src={src} alt="" frame={f} /> }}>
              <img className="sn-md-pic" src={src} alt="" />
            </Zoomable>
          ))}
          {s.result.card && (
            <p className="sn-card-note">
              {t.cardAsks(s.head.id)}<b>{s.result.card.question}</b>{t.chooseInChat}
            </p>
          )}
          {done && !groups.length && !lines.length && !s.result.report_md && !s.result.card && <p className="ds-none">{t.noResult}</p>}
        </section>
        </>

        <PartBlocks where="job" v={{ sheet: s, job, plan: null, folder: sh.folder ?? null }} />

        <ScriptMarks marks={scriptMarks(s.details as never)} folder={sh.folder ?? ""} job={s.head.id} />

        <ReportFold rows={report} empty={isActive(state ?? "proposed") ? t.reportWhenEnds : t.noReport} />
      </>
    );
  }

  const cost = head?.cost_usd ?? job?.cost_usd ?? null;
  const byHand = (head?.kind ?? job?.kind) === "edit";
  const steps = head?.steps ?? {};
  const agent = head?.agent ?? job?.agent ?? null;
  const sheetTitle = titleParts(t.sheetName(S.names.sheet));
  const title = head?.title != null ? say(head.title, head.title_code ?? (head.title === job?.title ? job?.title_code : undefined)) : job ? jobTitle(job) : undefined;
  const failed = head?.error != null ? say(head.error, head.error_code ?? (head.error === job?.error ? job?.error_code : undefined)) : job ? jobError(job) : null;
  return (
    <aside className="bp-drawer ds-drawer st-reveal" aria-label={cap(t.sheetName(S.names.sheet))}>
      <header className="ds-head">
        <div className="ds-title">
          <span className="sd-eyebrow">
            {sheetTitle.head && `${sheetTitle.head} `}<b>{sheetTitle.rest}</b>
          </span>
          <div className="ds-id">
            <span className="apt">{head?.id ?? job?.id}</span>
            <span className="sn-kind">{KIND_LABEL[head?.kind ?? job?.kind ?? ""] ?? head?.kind}</span>
            {state && <span className={`sn-state s-${state}`}>{STATE_LABEL[state] ?? state}</span>}
          </div>
          <p className="sn-sheet-title">{title}</p>
        </div>
        <button type="button" className="sd-iconbtn bp-close" onClick={onClose} aria-label={t.closeSheet(S.names.sheet)}>
          {X}
        </button>
      </header>
      <div className="ds-block">
        <div>
          <span className="k">{t.agent}</span>
          <span className="v">
            {byHand ? t.byHand : agentLine(agent?.name, agent?.model, agent?.effort)}
            {head?.reviewer ? t.reviewBy(agentLine(head.reviewer.name, head.reviewer.model, head.reviewer.effort)) : noReview(head?.kind ?? job?.kind, (s?.inputs as { review?: boolean } | undefined)?.review ?? job?.review) ? t.noReview : ""}
          </span>
        </div>
        <div>
          <span className="k">{t.time}</span>
          <span className="v num" title={t.timeWorked}>
            {fmtSecs(head?.seconds ?? job?.seconds ?? null)}
            {typeof (head?.asking_s ?? job?.asking_s) === "number" ? t.waitedAfter(fmtSecs((head?.asking_s ?? job?.asking_s) as number)) : ""}
          </span>
        </div>
        <div>
          <span className="k" title={usageNote(S.names.task)}>{t.costLabel}</span>
          <span className="v num" title={Object.entries(steps).map(([k, v]) => `${k} ${fmtCost(v.cost_usd ?? null)}`).join(", ")}>
            {byHand ? t.costNone : fmtCost(cost)}
          </span>
        </div>
        <div className="act">
          {state && canStop(state) && job && (
            <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={() => onStop(job.id)}>
              {t.stopJob(job.id)}
            </button>
          )}
        </div>
      </div>
      {(head?.error || job?.error) && state === "failed" && <div className="st-alert st-alert--warning ds-err">{failed}</div>}
      <div className="ds-body st-scroll sn-sheet-body">
        <PictureZoom>{body}</PictureZoom>
      </div>
    </aside>
  );
}
