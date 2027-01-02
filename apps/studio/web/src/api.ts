// Calls to the studio's routes of the local server (/api/studio/<name>, DESIGN.md section 6): nothing leaves
// 127.0.0.1. The answers' shapes are in src/studio/contract.ts.
import type { ExportDoc } from "./building/her";
import type { BuildingInputs } from "./building/model";
import type { ChosenSubdivision } from "./building/subdivision";
import type { BriefView, FileId } from "./brief/model";
import type {
  Anchor,
  BriefEditAnswer,
  BuildingNewAnswer, BuildingEditAnswer,
  CanvasContext,
  ChatState,
  ChooseAnswer,
  Comment,
  DesignsAnswer,
  Info,
  JobSheet,
  JobsAnswer,
  JobView,
  OpenSubdivisionAnswer,
  ProjectsAnswer,
  Turn,
  WindowsOption,
} from "./studio/contract";
import type { ArchiveCard, ArchiveStatus } from "./studio/archive";

import { BASE, cardPictureUrl, jobPictureUrl } from "./studio/urls";
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import { FRAME } from "./texts/frame";
import type { Win, WinOp } from "./studio/windows";
import { lockRefused } from "./studio/chatLock";
import { saidError } from "./texts/server";
import type { LockInfo } from "./studio/chatLock";
import type { PdfMade, PrintJob } from "./report/pdf";

/** POST windows and windows_edit (`stc_studio.windows`): the version's windows, its floors, whether it takes
 *  windows (fixed), the next free number, how many steps it keeps; `done` the ids the steps touched. */
export type WindowsAnswer = { building: string; fixed: boolean; floors: number; windows: Win[]; next: number; steps: number; done?: string[]; auto?: WindowsAuto };
/** A run of the automatic placement (AP66, `stc_studio.window_auto`): its steps and their inverse, one step of
 *  the canvas's timeline (`follow` runs, the designs followed, are not). */
export type WindowsRun = { id: string; at: string; by: unknown; action: string; floors: number[]; ops: WinOp[]; inv: WinOp[]; words: string; follow: boolean; added?: number; removed?: number };
/** The placement's state: the floors switched off and the last runs. */
export type WindowsAuto = { off: number[]; runs: WindowsRun[] };
/** POST windows_auto: as `windows`, with the run (null when nothing changed) and per floor the rooms below one eighth. */
export type WindowsAutoAnswer = WindowsAnswer & { run: WindowsRun | null; rooms: Record<string, { apartment: string; room: string; floor_m2: number; need_m2: number; glass_m2: number; reached: boolean; why: string | null }[]> };

export { BASE };

/** An error of the server with its status and payload (a 409 of job_confirm carries `needs_confirmation`). */
export class ApiError extends Error {
  constructor(message: string, public status: number, public data: Record<string, unknown>) {
    super(message);
  }
}

async function request<T>(method: "GET" | "POST", name: string, body?: unknown): Promise<T> {
  const r = await fetch(`${BASE}/${name}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({ error: r.status === 404 ? textsIn(FRAME).noRoutes : r.statusText }));
  if (r.status === 423 && (data as { locked?: unknown }).locked === true) {
    // the chat is locked by its PIN (stc_studio/chatlock.py): said in the language shown, and the lock is read again
    // the server's sentence by its code (`refuse.chat_locked`, texts/server.ts), the page's own until the tables are in
    lockRefused();
    const sent = (data as { error?: unknown }).error;
    const e = new ApiError(typeof sent === "string" ? sent : textsIn(FRAME).chatLocked, r.status, data as Record<string, unknown>);
    const worded = saidError(e);
    e.message = getLang() !== "en" && worded === e.message ? textsIn(FRAME).chatLocked : worded;
    throw e;
  }
  if (!r.ok) throw new ApiError((data as { error?: string }).error ?? r.statusText, r.status, data as Record<string, unknown>);
  return data as T;
}
const post = <T,>(name: string, body: unknown) => request<T>("POST", name, body);
const get = <T,>(name: string, query?: Record<string, string>) => request<T>("GET", query ? `${name}?${new URLSearchParams(query)}` : name);

/** The one-button pipeline (H341, `stc_studio.pipeline`): the settings stored with the project and what each
 *  step last ran with (studio/pipeline.ts `PipelineSettings`, `Made`). */
export type PipelineAnswer = { settings: unknown; defaults?: unknown; made?: Record<string, unknown> };
/** GET archive_ready: the archive's readiness for the project's criteria (IN105, IN108). */
export type ArchiveReady = { key: string | null; ready: boolean; comply: number | null; total: number | null; unchecked: unknown[]; computed?: boolean; seconds?: number | null; way?: string | null };

/** Any studio route by name, for the parts added after `api` (STEP2.md section 8): a POST with `body` (JSON), a GET
 *  without it. Errors are `ApiError`s as everywhere else. */
export const call = <T,>(name: string, body?: unknown) => request<T>(body === undefined ? "GET" : "POST", name, body);

export type BriefOp =
  | { op: "tick"; file: FileId; id: string; ticked: boolean; add?: boolean }
  | { op: "bold"; file: FileId; id: string; index: number; value: string; add?: boolean }
  | { op: "cell"; file: "criteria"; row: string; column: string; apartment: string; value: string }
  | { op: "text"; file: FileId; id: string; text: string; title?: string }
  | { op: "add"; file: FileId; text: string; section: string | null; title?: string }
  | { op: "remove"; file: FileId; id: string };

export const api = {
  /** the design report as a PDF (stc_studio.report): the sheets as the view shows them, printed by the server's Edge */
  reportMake: (folder: string, job: PrintJob) => post<PdfMade>("report_make", { folder, job }),
  /** for the page Edge prints (report/PrintPage.tsx): what to draw, and the word that it is drawn */
  reportInput: (id: string) => get<PrintJob>("report_input", { id }),
  reportReady: (id: string) => post<unknown>("report_ready", { id }),
  info: () => get<Info>("info"),
  pipelineRead: (folder: string) => post<PipelineAnswer>("pipeline_read", { folder }),
  pipelineWrite: (folder: string, body: { settings?: unknown; made?: unknown }) => post<PipelineAnswer>("pipeline_write", { folder, ...body }),
  archiveReady: (folder: string) => get<ArchiveReady>("archive_ready", { folder }),
  projects: () => get<ProjectsAnswer>("projects"),
  /** `fromStudio`: a project folder of the current studio whose building and chosen subdivision start this one */
  projectNew: (name: string, folder?: string, fromStudio?: string) =>
    post<unknown>("project_new", { name, ...(folder ? { folder } : {}), ...(fromStudio ? { from_studio: fromStudio } : {}) }),
  /** a project with a kept start made empty again, as a new folder beside it (server `start_state`); the old one stays */
  projectStartOver: (folder: string) => post<{ folder: string; from: string }>("project_start_over", { folder }),
  projectOpen: (folder: string) => post<unknown>("project_open", { folder }),
  /** saves into `version` of the building; refused once a subdivision is chosen on it (AP18) */
  projectBuilding: (folder: string, building: BuildingInputs, version: string) => post<unknown>("project_building", { folder, building, version }),
  /** the next version of the building from a copy of `from`, with the first change `building` (AP18) */
  buildingNew: (folder: string, from: string, building: BuildingInputs) => post<BuildingNewAnswer>("building_new", { folder, from, building }),
  buildingEdit: (folder: string, from: string, building: BuildingInputs) => post<BuildingEditAnswer>("building_edit", { folder, from, building }),
  subdivisionChoose: (folder: string, subdivision: ChosenSubdivision, doc: ExportDoc, ids: Record<string, string>, building: string) =>
    post<ChooseAnswer>("subdivision_choose", { folder, subdivision, doc, ids, building }),
  subdivisionOpen: (folder: string, id: string) => post<OpenSubdivisionAnswer>("subdivision_open", { folder, id }),
  /** the windows on the facade of the subdivision's building version (WINDOWS.md 1, W1; part `windows`) */
  windows: (folder: string, subdivision: string) => post<WindowsAnswer>("windows", { folder, subdivision }),
  /** steps on them (add, move, set, remove), all or none, saved at once; refused in words */
  windowsEdit: (folder: string, subdivision: string, ops: WinOp[]) => post<WindowsAnswer>("windows_edit", { folder, subdivision, ops }),
  /** the automatic windows (AP66, H164; part `window_auto`): follow the designs shown, place, on, off, clear, or one
   *  window automatic again */
  windowsAuto: (folder: string, subdivision: string, action: string, floor?: number | null, id?: string | null) =>
    post<WindowsAutoAnswer>("windows_auto", { folder, subdivision, action, ...(floor != null ? { floor } : {}), ...(id ? { id } : {}) }),

  briefRead: (folder: string, stamp?: string) => post<BriefView>("brief_read", stamp ? { folder, stamp } : { folder }),
  briefEdit: (folder: string, op: BriefOp) => post<BriefEditAnswer>("brief_edit", { folder, ...op }),
  briefReset: (folder: string, files?: readonly string[]) => post<{ brief?: BriefView }>("brief_reset", files ? { folder, files } : { folder }),
  /** take the standard's current file over for one file of the project (IN75); the project's version is kept */
  briefTakeOver: (folder: string, file: string) => post<{ done?: { kept?: string | null }; brief?: BriefView }>("brief_take_over", { folder, file }),

  chatState: (folder: string) => post<ChatState>("chat_state", { folder }),
  chatSend: (folder: string, text: string, context: CanvasContext) => post<{ turn: Turn }>("chat_send", { folder, text, context, lang: getLang() }),
  chatStop: (folder: string) => post<unknown>("chat_stop", { folder }),
  chatNew: (folder: string) => post<unknown>("chat_new", { folder }),
  optionChoose: (folder: string, card: string, key: string) => post<{ turn: Turn }>("option_choose", { folder, card, key }),
  /** a step of a change card's life (desk verb `change`; server `chat.change_act`): start, applied, failed or dismiss;
   *  `words` what happened in English, `wordsDe` the same in German (the card keeps both) */
  changeCard: (folder: string, id: number, act: string, words?: string, wordsDe?: string) =>
    post<{ card: unknown; started?: boolean }>("change_card", { folder, id, act, ...(words === undefined ? {} : { words }), ...(wordsDe === undefined ? {} : { words_de: wordsDe }) }),
  cardPictureUrl,
  /** the chat's lock (stc_studio/chatlock.py): how it stands, a PIN for the server to look at, lock again */
  chatLockState: () => get<{ lock: LockInfo }>("chat_lock_state"),
  chatUnlock: (pin: string) => post<{ ok: boolean; lock: LockInfo; tries_left?: number }>("chat_unlock", { pin }),
  chatLock: () => post<{ lock: LockInfo }>("chat_lock", {}),

  comments: (folder: string, subdivision: string | null, archived: boolean) =>
    post<{ comments: Comment[] }>("comments", subdivision ? { folder, subdivision, archived } : { folder, archived }),
  commentAdd: (folder: string, subdivision: string | null, text: string, anchor: Anchor) => post<{ comment: Comment }>("comment_add", { folder, subdivision, text, anchor }),
  commentEdit: (folder: string, id: string, text: string) => post<{ comment: Comment }>("comment_edit", { folder, id, text }),
  commentArchive: (folder: string, id: string) => post<{ comment: Comment }>("comment_archive", { folder, id }),

  jobs: (folder: string) => post<JobsAnswer>("jobs", { folder }),
  /** The architect's go for a job, with the agent, model and effort (AP25) chosen on its card */
  jobConfirm: (folder: string, job: string, agent: string, model: string | null, confirm: boolean, effort: string | null = null) =>
    post<{ job: JobView }>("job_confirm", { folder, job, agent, model, confirm, effort }),
  /** The architect's choice of a proposal's windows option on its card (AP61, WINDOWS.md 3): ignore, respect or place */
  jobWindows: (folder: string, job: string, windows: WindowsOption) => post<JobView>("job_windows", { folder, job, windows }),
  jobDismiss: (folder: string, job: string) => post<{ job: JobView }>("job_dismiss", { folder, job }),
  jobStop: (folder: string, job: string) => post<{ job: JobView }>("job_stop", { folder, job }),
  /** The architect's answer to the question the job's agent asked (AP19): an option's key, their words, or both */
  jobAnswer: (folder: string, job: string, key: string | null, text: string | null) => post<JobView>("job_answer", { folder, job, key, text }),
  jobLimit: (limit: number) => post<{ limit: number }>("job_limit", { limit }),
  jobSheet: (folder: string, job: string) => post<JobSheet>("job_sheet", { folder, job }),
  /** a job_picture URL for a path under the job's result/ */
  jobPictureUrl,

  designs: (folder: string, subdivision: string) => post<DesignsAnswer>("designs", { folder, subdivision }),
  accept: (folder: string, proposals: string[]) => post<unknown>("accept", { folder, proposals }),
  acceptAll: (folder: string, job: string) => post<unknown>("accept", { folder, job, all: true }),
  acceptBrief: (folder: string, job: string, lines: string[] | "all") => post<{ applied: unknown[]; conflicts: unknown[] }>("accept_brief", { folder, job, lines }),

  /** Add on an archive card (AR34): the near duplicates the architect ticked go in, linked; the others stay out */
  archiveConfirm: (folder: string, card: string, near: string[]) => post<{ card: string; state: string }>("archive_confirm", { folder, card, near }),
  archiveDismiss: (folder: string, card: string) => post<unknown>("archive_dismiss", { folder, card }),
  /** The page's own question (the Options panel, the design sheet): an add card for these designs, with no chat turn */
  archiveAsk: (folder: string, designs: string[]) => post<{ card: ArchiveCard }>("archive_ask", { folder, designs }),
  /** Per design what the archive's check says now and whether it is in the archive (read only) */
  archiveStatus: (folder: string, designs: string[]) => post<{ designs: ArchiveStatus[] }>("archive_status", { folder, designs }),
  /** One archive card, read while it is adding */
  archiveCard: (folder: string, card: string) => get<{ card: ArchiveCard }>("archive_card", { folder, card }),
  /** The architect's click on a card of a part of the studio (EXTEND.md 3.4, E0): an action the card offers, or "not_now" */
  cardAct: (folder: string, card: string, action: string) => post<{ card: unknown }>("card_act", { folder, card, action }),
};
