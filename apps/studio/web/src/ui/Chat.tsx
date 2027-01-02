// The chat, the main control (AP11): one conversation with the studio agent (the orchestrator, Claude Opus). Under each
// reply the brief lines it changed, the jobs it proposes (the architect confirms, the agent and its effort preset to the
// suggestion and changeable, AP25; Codex asks a second time) and its option cards; a job's own options appear as a message of the job. The
// composer carries the canvas context as chips (selection, open sheet, comments, a comment's sketch with its mark), each
// removable by its cross, and the documents of the message (STEP2.md section 7): files attached by the paperclip, by
// dropping them on the chat or by pasting a picture, and research or earlier uploads attached in the Documents panel
// (studio/documents.ts). Another part may fill the box (studio/fill.ts; the Numbers panel's "Ask for an analytics job"). The
// card of a tool an agent proposed (T<n>, DP23; ui/ToolCard.tsx) appears as a message of its job, at the job's end, and
// so does the walls card of a job that may move apartment walls (step 3; ui/WallsCard.tsx, drawn by App through `walls`);
// and so do the windows cards of a job with the option `place` (W4; ui/WindowCards.tsx: Apply per plan, Not now);
// a proposed job with that permission says it in one line under its summary.
// The chat folds to its header like the Tasks and Design performance (H101, studio/panel.ts): closed, the header says
// "agent working" or the last line of the last reply, and a dot when a reply or a card arrived since it was closed (a
// dot rather than opening by itself, so the architect's choice to keep it closed holds); the box filled from elsewhere opens it.
// The chat and task bar (IN82 part 5, R43, H310; styles/talkbar.css): closed, the chat is one wide bar at the foot of
// the plan: the context chips (step, subdivision, selection, then sheet, comments, parts, files; a click leaves one
// out), the field (one line that grows with the text, no scroll arrows) with attach, Send as an arrow, the running task
// as a pill (`pill`, a click opens the task list) and "Chat" (also the up arrow in the empty field), with the dot of
// news; one line at every width (D3 round 3, board Chat). Open, a window grows up from the bar: its grips (`grips`, ui/TalkWindow.tsx), its header
// (what runs, Documents, clear, Close), the log, and beside it the task list (`beside`, each scrolling on its own); Esc closes it.
// A task that ends while the page is open leaves a message in the log (`done`, ui/DoneCard.tsx); closed, the button "Chat"
// counts the ones not read yet.
import { uiSheetOpen } from "../studio/uiSheet";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api, call } from "../api";
import { ChatText } from "./ChatText";
import { describeChange, openProposals, since, timeline, turnCards, turnJobs, visibleTurns } from "../studio/chat";
import type { TimelineItem } from "../studio/chat";
import { placeToolCards } from "../studio/toolcard";
import type { ToolItem } from "../studio/toolcard";
import { placeWallsCards } from "../studio/wallsProposal";
import { placeWindowCards } from "../studio/windowCards";
import type { WindowCardItem } from "../studio/windowCards";
import type { WallsCardModel, WallsItem } from "../studio/wallsProposal";
import type { Chip } from "../studio/context";
import type { CanvasContext, JobQuestion, JobView, LineChange, OptionCard, Turn, UploadView, WindowsOption } from "../studio/contract";
import { ACCEPT, attachDoc, pastedName, pickFiles, readBase64, reading, refreshChips, uploadChip, uploadCount, withDocuments } from "../studio/documents";
import type { DocChip } from "../studio/documents";
import { onFillChat } from "../studio/fill";
import { SETTLE_MS, chatStatus, newsKey } from "../studio/panel";
import { notStoredText, sendFromField, sendWithOpenComment, withComment } from "../studio/sendDraft";
import { sendTitle } from "../studio/talkBar";
import type { StoreOpen } from "../studio/sendDraft";
import { agentChoices, agentLine, jobSummary, jobTitle, jobsStamp, answerRequest, answerText, apartmentsText, isAsking, KIND_LABEL, offerNote, offerWaits, presetChoice, secondQuestion, STATE_LABEL, takesWindows, wallsPermission, WINDOWS_CHOICES, windowsNote, windowsOf, withEffort } from "../studio/jobs";
import { jobPictureUrl } from "../studio/urls";
import type { AgentChoice } from "../studio/jobs";
import { fmtCost } from "../design/model";
import { ArchiveCardView } from "./ArchiveCards";
import { PartCardView } from "./PartCard";
import { WindowCardView, useWindowCards } from "./WindowCards";
import { DocumentsButton, DocumentsPanel } from "./DocumentsPanel";
import { useOpenDoc } from "./ResearchSheet";
import { Icon } from "./Header";
import { SketchMark } from "./SketchLayer";
import { ToolCardView, useToolCards } from "./ToolCard";
import "../styles/context.css";
import { useSettings } from "./useSettings";
import { SettingsLine } from "./SettingsLine";
import { placeDoneCards } from "../studio/doneCards";
import type { DoneCard, DoneItem } from "../studio/doneCards";
import { DoneCardView } from "./DoneCard";
import type { DoneActs } from "./DoneCard";
import { UiLines } from "./UiLines";
import { ChangeCards } from "./ChangeCards";
import { ComplianceCards } from "./ComplianceCard";
import "../styles/talkbar.css";
import { useTexts } from "@spatialtimber/ui/lang";
import { useSaid } from "../texts/server";
import { CHAT } from "../texts/chat";
import { COMMON } from "../texts/common";

function Clip() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20.5 11.5l-8.3 8.3a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9" />
    </svg>
  );
}
import type { ChatCtl } from "./useChat";
import type { JobsCtl } from "./useJobs";

function Changes({ list }: { list: LineChange[] }) {
  const t = useTexts(CHAT);
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, 6);
  return (
    <div className="bc-changes">
      <span className="bc-changes-head">{t.changesHead(list.length)}</span>
      <ul>
        {shown.map((c, i) => {
          const d = describeChange(c);
          return (
            <li key={i} className="sn-change">
              <span className={`bc-mark m-${c.change}`}>{d.mark}</span>
              <span className="bc-where">{t.changeWhere(d.where)}</span>
              <span className="bc-what" title={d.what}>{d.what}</span>
            </li>
          );
        })}
      </ul>
      {list.length > 6 && (
        <button type="button" className="bc-more" onClick={() => setAll((x) => !x)}>{all ? t.fewer : t.allCount(list.length)}</button>
      )}
    </div>
  );
}

function StateChip({ job }: { job: JobView }) {
  return <span className={`sn-state s-${job.state}`}>{STATE_LABEL[job.state] ?? job.state}</span>;
}

export function JobCard({
  job,
  choice,
  j,
  running,
  onOpenSheet,
}: {
  job: JobView;
  /** R9 (H270): kept for the callers, no longer offered on the card */
  choices?: AgentChoice[];
  /** the suggested agent and model, sent with the confirm as they are (no choice on the page since R9) */
  choice: AgentChoice | null;
  setChoice?: (key: string) => void;
  setEffort?: (level: string) => void;
  j: JobsCtl;
  running: boolean;
  onOpenSheet: (id: string) => void;
}) {
  const S = useSettings();
  const t = useTexts(CHAT), tc = useTexts(COMMON);
  const proposed = job.state === "proposed";
  const asking = j.ask?.job === job.id ? j.ask : null;
  if (!proposed) {
    return (
      <div className={`sn-job done s-${job.state}`}>
        <span className="sn-kind">{KIND_LABEL[job.kind] ?? job.kind}</span>
        <span className="sn-job-id">{job.id}</span>
        <span className="sn-job-title" title={jobTitle(job)}>{jobTitle(job)}</span>
        <StateChip job={job} />
        {job.state !== "dismissed" && (
          <button type="button" className="sn-linkbtn" onClick={() => onOpenSheet(job.id)}>{t.name(S.names, "sheet")}</button>
        )}
      </div>
    );
  }
  const suggested = job.suggested;
  const waits = offerWaits(job);
  return (
    <div className="sn-job">
      <div className="sn-job-head">
        <span className="sn-kind">{KIND_LABEL[job.kind] ?? job.kind}</span>
        <span className="sn-job-id">{job.id}</span>
        {job.apartments?.length > 0 && <span className="sn-job-apts" title={job.apartments.map((a) => a.id).join(", ")}>{apartmentsText(job.apartments, 4)}</span>}
      </div>
      <p className="sn-job-title-l">{jobTitle(job)}</p>
      <p className="sn-job-summary">{jobSummary(job)}</p>
      {job.walls && <p className="sn-job-walls">{wallsPermission(job.apartments ?? [])}</p>}
      {takesWindows(job) && (
        <div className="sn-job-windows">
          <select
            className="st-select"
            value={windowsOf(job)}
            onChange={(e) => void j.setWindows(job.id, e.target.value as WindowsOption)}
            aria-label={t.windowsOf(job.id)}
            title={WINDOWS_CHOICES.find((c) => c.value === windowsOf(job))?.title}
            disabled={!!asking || j.busy === job.id}
          >
            {WINDOWS_CHOICES.map((c) => (
              <option key={c.value} value={c.value} title={c.title}>
                {c.label}
              </option>
            ))}
          </select>
          {windowsNote(job) && <span className="sn-why">{windowsNote(job)}</span>}
        </div>
      )}
      {/* R9 (H270): no choice of model or effort; the studio sets them (the design step: the archive batch's setting) */}
      <div className="sn-job-agent">
        <span className="sn-why" title={t.setByStudio}>
          {agentLine(suggested?.agent, suggested?.model, suggested?.effort)}
        </span>
      </div>
      {offerNote(job) && <p className="sn-why">{offerNote(job)}</p>}
      {asking ? (
        <div className="dr-confirm" role="alertdialog" aria-label={t.confirmCodex}>
          <p>{secondQuestion(asking.choice, job)}</p>
          <div className="dr-confirm-act">
            <button type="button" className="st-btn st-btn--sm st-btn--primary" onClick={() => void j.confirm(job, asking.choice, true)} disabled={j.busy === job.id}>
              {t.startWith(asking.choice.label)}
            </button>
            <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={j.cancelAsk}>{tc.cancel}</button>
          </div>
        </div>
      ) : (
        <div className="sn-job-act">
          {!waits && (
            <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={!choice || j.busy === job.id} onClick={() => choice && void j.confirm(job, choice)} title={t.confirmTitle}>
              {t.confirm}
            </button>
          )}
          <button type="button" className="st-btn st-btn--sm st-btn--ghost" disabled={j.busy === job.id || running} onClick={() => void j.dismiss(job.id)}>
            {t.dismiss}
          </button>
        </div>
      )}
    </div>
  );
}

function OptionCardView({ card, folder, chat, running, job }: { card: OptionCard; folder: string; chat: ChatCtl; running: boolean; job?: JobView | null }) {
  const t = useTexts(CHAT), say = useSaid();
  return (
    <div className="sn-options">
      {job && <span className="sn-options-from">{t.fromJob(job.id, jobTitle(job))}</span>}
      <p className="sn-options-q">{say(card.question, card.question_code)}</p>
      <div className="sn-options-list">
        {card.options.map((o) => (
          <button
            key={o.key}
            type="button"
            className={`sn-option${card.chosen === o.key ? " on" : ""}`}
            disabled={!!card.chosen || running}
            onClick={() => void chat.choose(card.id, o.key)}
            title={t.optionTitle(running, !!card.chosen, o.key)}
          >
            {typeof o.picture === "string" ? <img src={o.picture} alt="" /> : o.picture ? <img src={api.cardPictureUrl(folder, card.id, o.key)} alt="" /> : null}
            {o.title_code || o.key.length > 2 ? null : <span className="k">{o.key}</span>}
            <span className="t">{say(o.title, o.title_code)}</span>
            {o.text && <span className="d">{say(o.text, o.text_code)}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A question the job's agent asked the architect while it worked (AP19): its options (pick one), their words, Answer. The card
 *  is the job's own; once answered it shows the answer. In the chat and in the job's sheet. */
export function QuestionCard({ q, job, folder, busy, onAnswer, from = true }: { q: JobQuestion; job: JobView; folder: string; busy: boolean; onAnswer: (key: string | null, text: string | null) => void; from?: boolean }) {
  const t = useTexts(CHAT);
  const [picked, setPicked] = useState<string | null>(null);
  const [words, setWords] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const open = !q.answer && isAsking(job.state) && (job.question?.n ?? q.n) === q.n;
  const said = answerText(q);
  const send = () => {
    const r = answerRequest(q, picked, words);
    if ("error" in r) return setErr(r.error);
    setErr(null);
    onAnswer(r.body.key, r.body.text);
  };
  return (
    <div className={`sn-question${q.answer ? " answered" : ""}`}>
      {from && (
        <span className="sn-question-from">
          {t.asks(job.id, q.n, jobTitle(job))}
        </span>
      )}
      <p className="sn-question-q">{q.question}</p>
      {q.then && <p className="sn-question-then">{t.then(q.then)}</p>}
      {q.options.length > 0 && (
        <div className="sn-options-list">
          {q.options.map((o) => (
            <button
              key={o.key}
              type="button"
              className={`sn-option${picked === o.key ? " picked" : ""}${q.answer?.key === o.key ? " on" : ""}`}
              disabled={!open}
              onClick={() => setPicked((x) => (x === o.key ? null : o.key))}
              title={open ? t.pickTitle(o.key) : o.title}
            >
              {o.picture ? <img src={jobPictureUrl(folder, job.id, o.picture)} alt="" /> : null}
              <span className="k">{o.key}</span>
              <span className="t">{o.title}</span>
              {o.text && <span className="d">{o.text}</span>}
            </button>
          ))}
        </div>
      )}
      {open && (
        <>
          <textarea
            className="sn-question-words"
            rows={2}
            value={words}
            placeholder={q.options.length ? t.yourWords : t.yourAnswer}
            onChange={(e) => setWords(e.target.value)}
          />
          <div className="sn-question-act">
            <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={busy} onClick={send}>
              {t.answer}
            </button>
            <span className="sn-question-then">{t.sameAgentGoesOn}</span>
          </div>
          {err && <p className="bc-error">{err}</p>}
        </>
      )}
      {said && <p className="sn-question-answer">{said}</p>}
      {!q.answer && !open && <p className="sn-question-answer">{job.state === "stopped" ? t.stoppedBeforeAnswer : t.notAnswered}</p>}
    </div>
  );
}

function TurnView({
  t,
  props,
  choiceOf,
  setChoice,
  setEffort,
}: {
  t: Turn;
  props: ChatProps;
  choiceOf: (j: JobView) => AgentChoice | null;
  setChoice: (id: string, key: string) => void;
  setEffort: (id: string, level: string) => void;
}) {
  const S = useSettings();
  const tx = useTexts(CHAT);
  const { chat, jobs: j, folder, onOpenSheet } = props;
  const openDoc = useOpenDoc();
  const tj = turnJobs(t, j.jobs);
  const cards = turnCards(t, chat.chat?.cards);
  const open = openProposals(t, j.jobs).filter((x) => !offerWaits(x));
  return (
    <div className="bc-turn">
      {t.user && <div className={`bc-user${t.auto ? " auto" : ""}`}>{t.user}</div>}
      {t.state !== "running" && (
        <div className={`bc-agent s-${t.state}`}>
          {t.reply ? <ChatText text={t.reply} /> : <p className="bc-reply muted">{tx.noAnswer}</p>}
          {t.error && t.state !== "done" && <p className="bc-error">{t.state === "stopped" ? tx.stoppedDot : t.error}</p>}
          <Changes list={t.changes ?? []} />
          {(t.settings ?? []).map((c) => (
            <SettingsLine key={c.id} c={c} onUndo={props.onUndoSettings} />
          ))}
          {(t.ui ?? []).map((c) => (
            <UiLines key={`ui${c.id}`} card={c} folder={folder} />
          ))}
          {tj.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              choices={agentChoices(j.agents, job.kind)}
              choice={choiceOf(job)}
              setChoice={(k) => setChoice(job.id, k)}
              setEffort={(e) => setEffort(job.id, e)}
              j={j}
              running={chat.running}
              onOpenSheet={onOpenSheet}
            />
          ))}
          {open.length > 1 && (
            <button
              type="button"
              className="st-btn st-btn--sm st-btn--secondary sn-confirm-all"
              onClick={async () => {
                for (const job of open) {
                  const c = choiceOf(job);
                  if (c) await j.confirm(job, c);
                }
              }}
            >
              {tx.confirmAll(open.length)}
            </button>
          )}
          {cards.map((c) => <OptionCardView key={c.id} card={c} folder={folder} chat={chat} running={chat.running} />)}
          {(t.archive ?? []).map((c) => (
            <ArchiveCardView key={c.id} card={c} busy={false} onAdd={(near) => void chat.archiveConfirm(c.id, near)} onDismiss={() => void chat.archiveDismiss(c.id)} />
          ))}
          {(t.parts ?? []).map((c) => (
            <PartCardView key={c.id} card={c} busy={false} onAct={(a) => void chat.cardAct(c.id, a)} />
          ))}
          <ComplianceCards cards={t.compliance ?? []} />
          <ChangeCards cards={t.changeCards ?? []} groups={t.changeGroups ?? []} folder={folder} deps={chat.changeDeps} say={chat.say} />
          {(t.windows ?? []).map((w, i) => (
            <p key={`wa${i}`} className="bc-passed bc-windows" title={tx.ctrlZCanvas}>
              {w.words}
            </p>
          ))}
          {(t.answers?.length ?? 0) > 0 && <p className="bc-passed">{tx.answerPassed(t.answers ?? [])}</p>}
          {(t.research?.length ?? 0) > 0 && (
            <p className="bc-passed">
              {tx.savedResearch}{" "}
              {(t.research ?? []).map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ", "}
                  <button type="button" className="rs-link" title={tx.openOverCanvas(r.id)} onClick={() => openDoc({ kind: "research", id: r.id })}>
                    {r.id}
                  </button>
                  {r.title ? ` "${r.title}"` : ""}
                </span>
              ))}{" "}
              ({tx.name(S.names, "documents")}).
            </p>
          )}
          {(t.refused?.length ?? 0) > 0 && (
            <p className="bc-restored" title={(t.refused ?? []).map((r) => `${r.file}: ${r.problems.join("; ")}`).join("\n")}>
              {tx.notTaken((t.refused ?? []).map((r) => r.problems[0] ?? r.file).join(" · "))}
            </p>
          )}
          {(t.restored?.length ?? 0) > 0 && (
            <p className="bc-restored" title={(t.restored ?? []).map((r) => `${r.path}: ${r.what}`).join("\n")}>
              {tx.undoneList((t.restored ?? []).map((r) => r.path).join(", "))}
            </p>
          )}
          <span className="bc-foot" title={t.cost_total_usd != null ? tx.costTitle(fmtCost(t.cost_total_usd)) : undefined}>
            {t.duration_s != null && `${Math.round(t.duration_s)} s`}
            {t.cost_usd != null && ` · ${fmtCost(t.cost_usd)}`}
          </span>
        </div>
      )}
    </div>
  );
}

/** The time of a message of the chat (a tool card goes after the messages before its job's end). */
const timeOf = (x: TimelineItem) => Date.parse(x.kind === "turn" ? x.turn.at : x.kind === "question" ? x.question.asked : x.card.at ?? "");
/** The same with the tool cards placed (a walls card goes after the messages before its job's end). */
const timeOfPlaced = (x: TimelineItem | ToolItem) => (x.kind === "tool" ? Date.parse(x.card.at ?? "") : timeOf(x));
/** The same with the walls cards placed (a windows card goes after the messages before its job's end). */
const timeOfWalls = (x: TimelineItem | ToolItem | WallsItem) => (x.kind === "walls" ? Date.parse(x.card.at ?? "") : timeOfPlaced(x));
/** The same with the windows cards placed (the message of an ended task goes after the messages before its end). */
const timeOfWindows = (x: TimelineItem | ToolItem | WallsItem | WindowCardItem) => (x.kind === "windows-card" ? Date.parse(x.card.at ?? "") : timeOfWalls(x));
type LogItem = TimelineItem | ToolItem | WallsItem | WindowCardItem | DoneItem;

type ChatProps = {
  folder: string;
  chat: ChatCtl;
  jobs: JobsCtl;
  chips: Chip[];
  onRemoveChip: (c: Chip) => void;
  onSent: () => void;
  onOpenSheet: (id: string) => void;
  /** the knowledge drawer's button (left out when not given: the knowledge is in step 1's left bar, IN76) */
  briefOpen?: boolean;
  onToggleBrief?: () => void;
  /** what runs, in words, said in the header line in place of its own words (the step bar's run, IN76) */
  status?: string | null;
  buildContext: () => CanvasContext;
  /** stores the comment still open on the canvas (a sketch being drawn, a text in a new comment's box) when the architect sends; the chat stores it first, attaches it to the message and then sends (studio/sendDraft.ts) */
  storeOpenComment?: StoreOpen;
  /** attach a comment to the next message as a chip */
  onAttachComment?: (id: string) => void;
  /** a slot for more in the chips row (STEP2.md section 7); a further kind of chip needs only its `Chip` kind in studio/context.ts, the row draws every chip by its kind */
  chipsExtra?: ReactNode;
  /** the walls cards of the jobs (step 3), placed at their job's end, each drawn by `render` (ui/WallsCard.tsx) */
  walls?: { cards: WallsCardModel[]; render: (card: WallsCardModel) => ReactNode } | null;
  /** The architect's Undo on a change of the studio's settings under a reply (EXTEND.md 1.5) */
  onUndoSettings?: (id: string) => Promise<void>;
  /** open or folded to its header, as the right panel keeps it (H101); open when not given */
  open?: boolean;
  /** the header's click */
  onToggle?: () => void;
  /** opens the chat (another part filled its box) */
  onOpen?: () => void;
  /** Esc in the chat: what ends first (an Options preview), true when it took the key; else the history closes */
  escFirst?: () => boolean;
  /** the task list beside the chat in the open window (ui/JobsPanel.tsx with its `place`) */
  beside?: ReactNode;
  /** what the open window is made larger and smaller by (ui/TalkWindow.tsx `TalkGrips`) */
  grips?: ReactNode;
  /** the messages of the tasks that ended while the page was open (ui/useDoneCards.ts), how many were not read yet, and
   *  what their buttons do */
  done?: { cards: readonly DoneCard[]; unread: number; acts: DoneActs } | null;
  /** the running task's pill in the bar (ui/TaskPill.tsx) */
  pill?: ReactNode;
};

/** The field grows with its text up to this many pixels, then scrolls. */
const FIELD_MAX = 132;
const fitField = (el: HTMLTextAreaElement | null) => {
  if (!el) return;
  el.style.height = "auto";
  const h = Math.min(el.scrollHeight + 2, FIELD_MAX);
  el.style.height = `${h}px`;
  el.style.overflowY = el.scrollHeight + 2 > FIELD_MAX ? "auto" : "hidden";
};


export function Chat(props: ChatProps) {
  const S = useSettings();
  const t = useTexts(CHAT), tc = useTexts(COMMON);
  const { chat, jobs: j, chips, onRemoveChip, briefOpen, onToggleBrief, folder } = props;
  const open = props.open ?? true;
  const [text, setText] = useState("");
  const [now, setNow] = useState(Date.now());
  const [picked, setPicked] = useState<Record<string, string>>({});
  /** The architect's level per job card (AP25); a change of agent clears it, so the card starts again from the preset */
  const [pickedEffort, setPickedEffort] = useState<Record<string, string>>({});
  const [documentsOpen, setDocumentsOpen] = useState(false);
  /** the documents of the next message: uploads (with their state) and research (STEP2.md section 7) */
  const [docs, setDocs] = useState<DocChip[]>([]);
  const [docNote, setDocNote] = useState<string | null>(null);
  /** why the message was not sent, when the comment still open on the canvas could not be stored */
  const [sendNote, setSendNote] = useState<string | null>(null);
  const submitting = useRef(false);
  const [dropping, setDropping] = useState(false);
  const [docStamp, setDocStamp] = useState(0);
  const pasted = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // the field's placeholder is the full sentence where the field shows it whole, else its short form: a placeholder
  // cannot wrap, and beside the context chips at 1366 px the sentence was cut with an ellipsis
  const placeholderFull = t.placeholder(chat.running, chat.sending);
  const [placeholderFits, setPlaceholderFits] = useState(true);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const read = () => {
      const cs = getComputedStyle(el);
      const c = document.createElement("canvas").getContext("2d");
      if (!c) return;
      c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      setPlaceholderFits(c.measureText(placeholderFull).width + 2 <= el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    };
    const o = new ResizeObserver(read);
    o.observe(el);
    read();
    void document.fonts?.ready.then(read);
    return () => o.disconnect();
  }, [placeholderFull]);
  const logRef = useRef<HTMLDivElement>(null);
  const state = useMemo(() => (chat.chat ? { ...chat.chat, turns: visibleTurns(chat.chat.turns) } : null), [chat.chat]);
  const running = chat.running;
  const live = state?.live ?? null;
  // H370: the cards are read again when a job comes or changes its state, not on every new copy of the list
  const cardStamp = jobsStamp(j.jobs);
  const tools = useToolCards(folder, cardStamp);
  const wincards = useWindowCards(folder, cardStamp);
  const wallsCards = props.walls?.cards;
  const doneCards = props.done?.cards;
  const chatTurns = chat.chat?.turns;
  const items = useMemo((): LogItem[] => {
    const walled = placeWallsCards(placeToolCards(timeline(state, j.jobs), tools.cards, timeOf), wallsCards ?? [], timeOfPlaced);
    const cleared = [...(chatTurns ?? [])].reverse().find((x) => x.state === "new-conversation")?.at ?? null;
    return placeDoneCards(placeWindowCards(walled, wincards.cards, timeOfWalls), doneCards ?? [], timeOfWindows, cleared);
  }, [state, j.jobs, tools.cards, wallsCards, wincards.cards, doneCards, chatTurns]);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [items.length, live?.texts.length, live?.steps?.length, j.jobs.length, open]);

  // the dot of the closed chat: what arrived since it was last seen open; the first moments after the chat's state
  // arrived count as seen (the cards read by their own requests come a moment later)
  const news = newsKey(items.filter((x) => x.kind !== "done"));      // those have their own count
  const [seen, setSeen] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);
  const hasState = !!state;
  useEffect(() => {
    setSettled(false);
  }, [folder]);
  useEffect(() => {
    if (!hasState || settled) return;
    const t = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(t);
  }, [hasState, settled]);
  useEffect(() => {
    if (open || !settled) setSeen(news);
  }, [open, settled, news]);
  const unread = open ? 0 : props.done?.unread ?? 0;
  const dot = !open && !unread && seen !== null && seen !== news;

  const choiceOf = (job: JobView): AgentChoice | null => {
    const list = agentChoices(j.agents, job.kind);
    return withEffort(job, list.find((c) => c.key === picked[job.id]) ?? presetChoice(job, list), pickedEffort[job.id]);
  };
  const pickAgent = (id: string, key: string) => {
    setPicked((p) => ({ ...p, [id]: key }));
    setPickedEffort((p) => {
      const rest = { ...p };
      delete rest[id];
      return rest;
    });
  };

  // Esc closes the open history (not while another part handled the key). While the architect works in the chat bar or its
  // history (the focus there, or their last click there: a chip, a task, a button) Esc is the chat's own, before the plan's
  // keys take it: an Options preview ends first (`escFirst`), then the history closes (H316).
  const onToggle = props.onToggle;
  const escFirst = useRef(props.escFirst);
  escFirst.current = props.escFirst;
  const toggle = useRef(onToggle);
  toggle.current = onToggle;
  const inside = useRef(false);
  const hasToggle = !!onToggle;
  useEffect(() => {
    if (!open || !hasToggle) return;
    const room = (): Element | null => box.current?.closest(".sn-talk") ?? box.current?.closest(".sn-chat") ?? null;
    const isIn = (t: EventTarget | null) => {
      const r = room();
      return !!r && t instanceof Node && r.contains(t);
    };
    inside.current = isIn(document.activeElement);
    const onDown = (e: PointerEvent) => {
      inside.current = isIn(e.target);
    };
    const onFocus = (e: FocusEvent) => {
      inside.current = isIn(e.target);
    };
    const onOwnKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || uiSheetOpen()) return;
      if (!inside.current && !isIn(document.activeElement)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (escFirst.current?.()) return;
      toggle.current?.();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !uiSheetOpen()) toggle.current?.();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("focusin", onFocus, true);
    window.addEventListener("keydown", onOwnKey, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("focusin", onFocus, true);
      window.removeEventListener("keydown", onOwnKey, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, hasToggle]);
  useEffect(() => fitField(box.current), [text]);

  // another part fills the box (studio/fill.ts), unless the agent is answering; a closed chat opens
  const onOpen = props.onOpen;
  useEffect(
    () =>
      onFillChat((t) => {
        if (running) return false;
        onOpen?.();
        setText(t);
        requestAnimationFrame(() => {
          box.current?.focus();
          box.current?.setSelectionRange(t.length, t.length);
        });
        return true;
      }),
    [running, onOpen],
  );

  // files from the architect's computer: checked here by name and size, read by the server (an upload is `reading` until ready)
  const addFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      const { take, refused } = pickFiles(files, uploadCount(docs));
      setDocNote(refused.length ? refused.join(" · ") : null);
      for (const f of take) {
        try {
          const data = await readBase64(f);
          const r = await call<{ upload: UploadView }>("upload_add", { folder, name: f.name, data });
          setDocs((d) => attachDoc(d, uploadChip(r.upload)));
        } catch (e) {
          setDocNote((n) => [n, e instanceof Error ? e.message : String(e)].filter(Boolean).join(" · "));
        }
      }
      setDocStamp((x) => x + 1);
    },
    [docs, folder],
  );
  const busyReading = reading(docs);
  useEffect(() => {
    if (!busyReading) return;
    const t = setInterval(async () => {
      try {
        const r = await call<{ uploads: UploadView[] }>("uploads", { folder });
        setDocs((d) => refreshChips(d, r.uploads ?? []));
      } catch {
        /* try again */
      }
    }, 900);
    return () => clearInterval(t);
  }, [busyReading, folder]);
  useEffect(() => {
    setDocs([]);
    setDocNote(null);
  }, [folder]);

  // sending ends the comment still open on the canvas and stores it, attaches it, then sends (T018 H065)
  const submit = async () => {
    const msg = text.trim();
    if (!msg || running || chat.sending || busyReading || submitting.current) return;
    submitting.current = true;
    setSendNote(null);
    // H372: the words leave the field at once and go into the turn (studio/sendDraft.ts `sendFromField`)
    try {
      await sendFromField(msg, { clear: () => setText(""), restore: (w) => setText((t) => t || w) }, async () => {
        const r = await sendWithOpenComment({
          store: props.storeOpenComment ?? null,
          attach: (id) => props.onAttachComment?.(id),
          send: (id) => chat.send(msg, withComment(withDocuments(props.buildContext(), docs), id)),
        });
        if (r.error) {
          setSendNote(notStoredText(r.error));
          return false;
        }
        if (r.sent) {
          setDocs([]);
          setDocNote(null);
          props.onSent();
        }
        return r.sent;
      });
    } finally {
      submitting.current = false;
    }
  };

  const headWords = props.status && !running ? props.status : running ? t.answering(since(live?.since, now)) : t.headIdle;
  const lastLine = chatStatus(state?.turns ?? [], false);
  return (
    <section
      className={`sn-chat sn-bar2${dropping ? " dropping" : ""}${open ? " open" : " folded"}`}
      aria-label={t.chatAria}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) {
          e.preventDefault();
          setDropping(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (!files.length) return;
        e.preventDefault();
        setDropping(false);
        void addFiles(files);
      }}
    >
      {open && (
        <div className="sn-hist">
          {props.grips}
          <header className="sn-chat-head">
            <span className="sn-chat-title">
              <span className="sd-eyebrow">
                {t.agentHead}<b>{t.agentBold}</b>
              </span>
              <span className="bc-sub" title={headWords}>{headWords}</span>
            </span>
            {onToggleBrief && (
              <button type="button" className={`sn-brief-btn${briefOpen ? " on" : ""}`} onClick={onToggleBrief} title={t.knowledgeTitle(S.names.knowledge, S.names.performance)}>
                <Icon name="brief" /> {t.name(S.names, "knowledge")}
              </button>
            )}
            {/* the Documents button (STEP2.md section 7): hidden until the panel has something to show */}
            <DocumentsButton open={documentsOpen} onToggle={() => setDocumentsOpen((x) => !x)} />
            <button type="button" className="bc-new" onClick={() => void chat.newConversation()} disabled={running || !(state?.turns.length)} title={t.clearTitle}>
              {t.clear}
            </button>
            <button type="button" className="sn-hist-close" onClick={props.onToggle} title={t.closeChatEsc} aria-label={t.closeChat}>
              <Icon name="x" />
            </button>
          </header>
          <div className="sn-cols">
          <div className="sn-talkcol">
          <DocumentsPanel
            folder={folder}
            open={documentsOpen}
            onClose={() => setDocumentsOpen(false)}
            attached={new Set(docs.map((d) => d.key))}
            onAttach={(c) => setDocs((d) => attachDoc(d, c))}
            stamp={docStamp}
          />
        <div className="bc-log sn-log st-scroll" ref={logRef}>
          {!state?.turns.length && (
            <div className="sn-empty">
              <p>{t.emptyLead}</p>
              <p className="ex">{t.example1}</p>
              <p className="ex">{t.example2}</p>
              <p className="ex">{t.example3}</p>
            </div>
          )}
          {items.map((it) =>
            it.kind === "walls" ? (
              <Fragment key={`wc${it.card.job}`}>{props.walls?.render(it.card)}</Fragment>
            ) : it.kind === "windows-card" ? (
              <WindowCardView key={`wn${it.card.id}`} card={it.card} ctl={wincards} />
            ) : it.kind === "done" ? (
              props.done && <DoneCardView key={`dn${it.card.job.id}`} card={it.card} acts={props.done.acts} onOpenSheet={props.onOpenSheet} />
            ) : it.kind === "tool" ? (
              <ToolCardView key={`tc${it.card.id}`} card={it.card} folder={folder} onChanged={() => void tools.reload()} />
            ) : it.kind === "turn" ? (
              <TurnView
                key={`t${it.turn.n}`}
                t={it.turn}
                props={props}
                choiceOf={choiceOf}
                setChoice={pickAgent}
                setEffort={(id, e) => setPickedEffort((p) => ({ ...p, [id]: e }))}
              />
            ) : it.kind === "question" ? (
              <QuestionCard key={`q${it.job.id}-${it.question.n}`} q={it.question} job={it.job} folder={folder} busy={j.busy === it.job.id} onAnswer={(k, w) => void j.answer(it.job.id, k, w)} />
            ) : (
              <OptionCardView key={`c${it.card.id}`} card={it.card} folder={folder} chat={chat} running={running} job={it.job} />
            ),
          )}
          {running && (
            <div className="bc-live">
              <div className="bc-live-head">
                <span className="st-proc"><span className="slabs"><i /><i /><i /></span></span>
                <span>{t.working(since(live?.since, now))}</span>
                <button type="button" className="st-btn st-btn--sm st-btn--secondary bc-stop" onClick={() => void chat.stop()}>{tc.stop}</button>
              </div>
              {live?.texts.slice(-2).map((x, i) => <ChatText key={i} text={x} muted />)}
              {(live?.steps?.length ?? 0) > 0 && <p className="bc-steps">{t.stepsLine(live?.steps ?? [])}</p>}
              {live?.changes && <Changes list={live.changes} />}
            </div>
          )}
          {chat.error && <div className="st-alert st-alert--warning">{chat.error}</div>}
          {state?.error && <div className="st-alert st-alert--warning">{t.agentError(state.error)}</div>}
        </div>
        </div>
        {props.beside}
        </div>
        </div>
      )}
      <div className="sn-composer sn-tbar">
        {docNote && <p className="sn-doc-note">{docNote}</p>}
        {sendNote && <p className="sn-doc-note" role="alert">{sendNote}</p>}
        <div className="sn-tbar-row">
          {(chips.length > 0 || docs.length > 0 || !!props.chipsExtra) && (
            <div className="sn-chips" aria-label={t.goesWith}>
              {chips.map((c) => (
                <button
                  type="button"
                  key={c.key}
                  className={`sn-chip k-${c.kind}${c.kind === "comment" && c.sketch ? " has-sketch" : ""}`}
                  title={t.chipTitle(c.title)}
                  onClick={() => onRemoveChip(c)}
                  aria-label={t.leaveOut(c.label)}
                >
                  {c.kind === "comment" && c.sketch && <SketchMark size={11} />}
                  <span className="l">{c.label}</span>
                  <Icon name="x" />
                </button>
              ))}
              {docs.map((c) => (
                <button
                  type="button"
                  key={c.key}
                  className={`sn-chip k-${c.kind}${c.kind === "upload" ? ` s-${c.status}` : ""}`}
                  title={c.kind === "upload" && c.status === "failed" ? t.uploadFailedTitle(c.title, (c.problems ?? []).join("; ")) : t.chipTitle(c.title)}
                  onClick={() => setDocs((d) => d.filter((x) => x.key !== c.key))}
                  aria-label={t.leaveOut(c.label)}
                >
                  <span className="l">{c.label}</span>
                  {c.kind === "upload" && c.status !== "ready" && <span className="st">{t.uploadStatus(c.status)}</span>}
                  <Icon name="x" />
                </button>
              ))}
              {props.chipsExtra}
            </div>
          )}
          <div className="bc-input">
            <input
              ref={fileInput}
              type="file"
              multiple
              accept={ACCEPT}
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                void addFiles(files);
              }}
            />
            <textarea
              ref={box}
              rows={1}
              value={text}
              placeholder={placeholderFits ? placeholderFull : t.placeholderShort(running, chat.sending)}
              title={placeholderFits ? undefined : placeholderFull}
              aria-label={t.fieldAria}
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData?.files ?? []);
                if (!files.length) return;
                e.preventDefault();
                void addFiles(files.map((f) => (f.name && f.name !== "image.png" ? f : new File([f], pastedName(f.type, ++pasted.current), { type: f.type }))));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submit();
                } else if (e.key === "ArrowUp" && !text && !open) {
                  e.preventDefault();
                  props.onOpen?.();
                }
              }}
              disabled={running}
            />
            <button
              type="button"
              className="bc-clip"
              onClick={() => fileInput.current?.click()}
              title={t.attachTitle}
              aria-label={t.attachFiles}
            >
              <Clip />
            </button>
          </div>
          <button
            type="button"
            className="bc-send"
            data-waits={running || chat.sending || busyReading || undefined}
            onClick={() => void submit()}
            disabled={!text.trim() || running || chat.sending || busyReading}
            title={sendTitle({ running, sending: chat.sending, reading: busyReading, empty: !text.trim() })}
            aria-label={t.send}
          >
            <Icon name="send" />
          </button>
          {props.pill}
          {!open && (running || chat.sending) && (
            <button type="button" className="st-btn st-btn--sm st-btn--secondary bc-stop bc-stop-bar" onClick={() => void chat.stop()} disabled={!running} title={t.stopBarTitle(running)}>
              {tc.stop}
            </button>
          )}
          <button
            type="button"
            className={`sn-openchat${open ? " on" : ""}`}
            onClick={props.onToggle}
            aria-expanded={open}
            title={open ? t.closeChatEsc : t.openChatTitle(lastLine)}
            aria-label={open ? t.closeChat : unread ? `${t.openChat}, ${t.unreadTitle(unread)}` : t.openChat}
          >
            {t.talkWord}
            {unread > 0 && <span className="sn-unread" role="status" aria-label={t.unreadTitle(unread)} title={t.unreadTitle(unread)}>{unread}</span>}
            {dot && <span className="sn-news" role="status" aria-label={t.newInChat} title={t.newsTitle} />}
            <span className={`sn-fold${open ? "" : " on"}`}><Icon name="chevron" /></span>
          </button>
        </div>
      </div>
    </section>
  );
}
