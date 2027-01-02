// The answers of the studio's routes as the page reads them (DESIGN.md sections 1 to 6). This file is the page's
// side of the route contract: WP1 and WP2 answer in these shapes. Fields the page can live without are optional, and
// every reader below tolerates a missing optional field. Additions to DESIGN.md section 6 are marked "(page needs)".
import type { BuildingInputs } from "../building/model";
import type { Screen, UiCard } from "./uiCommands";
import type { ChangeCard, ChangeGroup } from "./changeCommands";
import type { ComplianceCard } from "./compliance";
import type { Apartment, ChosenSubdivision } from "../building/subdivision";
import type { Drawing, PlanDetails } from "../design/model";
import type { BriefView, FileId } from "../brief/model";
import type { ArchiveCard, ConditionRow, SourceView } from "./archive";
import type { WallsFloor, WallsOp } from "./wallsProposal";
import type { SettingsCard } from "./settings";
import type { Code } from "../texts/server";

export const PROJECT_FORMAT = "stc-studio-project@2";
/** The project's format before rebuild R7, when the studio was called studio-next: read as the same (project.ts). */
export const OLD_PROJECT_FORMATS: readonly string[] = ["stc-studio-next-project@1", "stc-studio-next-project"];
export const PROJECT_VERSION = 1;

// ── GET info, GET projects ───────────────────────────────────────────────────────────────────────────────────────────
export type Info = {
  vendor: { repo: string | null; commit: string | null; commit_date: string | null; commit_subject: string | null };
  projects_root: string;
  built: boolean;
  /** the revision of the studio's settings (EXTEND.md 1.4; H087): the page reloads them when it changes */
  settings_rev?: number | null;
  /** Q2 (T032): the pre-check of the picked building is on (the server's STC_STUDIO_PRECHECK; absent: on) */
  precheck?: boolean;
};
/** `start`: a prepared project with a kept start, which "Start over" makes empty again. */
export type ProjectListItem = { folder: string; name: string; updated: string; subdivisions?: number; current?: string | null; start?: boolean };
export type ProjectsAnswer = { root: string; projects: ProjectListItem[] };

// ── the project (project.json) ───────────────────────────────────────────────────────────────────────────────────────
/** `building`: the version of the building it was chosen on (AP18); a project from before the versions has none (B1).
 *  `from`: the subdivision the architect edited it from with the Walls tool (STEP2.md section 3), null for one chosen.
 *  `export`: whether the server holds her export of it (STEP3.md section 4.8; one chosen before step 2 has none until
 *  the page sends it). `by` (or `edited.by`): who edited it, the architect or a job whose walls they accepted (step 3). */
export type SubdivisionRef = { id: string; key: string; chosen?: string; apartments: number | Apartment[]; accepted?: number; building?: string; from?: string | null; export?: boolean; by?: EditedBy | null; edited?: { by?: EditedBy | null } | null; /** IN94: made by a change of the supports from this one */ supports_of?: string | null };
/** A version of the building (AP18): fixed once a subdivision is chosen on it; `from` the version it was copied from. */
export type BuildingVersion = { id: string; from: string | null; created?: string | null; building: BuildingInputs | null; fixed: boolean; subdivisions: string[]; /** IN94 (H328): made by a change of the supports, with the subdivision derived on it */ edit?: { kind: "supports"; sub: string } };
export type NextProject = {
  format: typeof PROJECT_FORMAT;
  version: number;
  id: string;
  name: string;
  created: string;
  updated?: string;
  generator: { repo: string | null; commit: string | null };
  /** the versions of the building, oldest first (a project from before the versions reads as B1) */
  buildings: BuildingVersion[];
  subdivisions: SubdivisionRef[];
  current: string | null;
};

/** subdivisions/S<n>/subdivision.json: today's ChosenSubdivision plus the apartments and `from` (step 2). */
export type SubdivisionDoc = ChosenSubdivision & { apartments: Apartment[]; from?: string | null; edited?: { by?: EditedBy | null; [k: string]: unknown } | null; /** IN94 (H328): the supports the floor plan was made with, kept along a change of the supports */ chosen_supports?: { id: string; x: number; y: number }[]; supports_of?: string | null };

/** POST project_new and project_open. `subdivision` is the current subdivision's subdivision.json (page needs: the
 *  canvas draws the chosen subdivision from it; DESIGN.md lists only `subdivisions` and `current`). */
export type ProjectAnswer = {
  folder: string;
  project: NextProject;
  subdivisions?: SubdivisionRef[];
  current?: string | null;
  subdivision?: SubdivisionDoc | null;
  /** the versions of the building as the server lists them (with `fixed` and their subdivisions) */
  buildings?: BuildingVersion[];
};
/** POST subdivision_choose: the new subdivision becomes current; `building` the version it was chosen on, now fixed. */
export type ChooseAnswer = { id: string; apartments: number | Apartment[]; again?: boolean; building?: string; buildings?: BuildingVersion[] };
/** POST subdivision_open: `subdivision` as in ProjectAnswer (page needs); `building` its version of the building. */
export type OpenSubdivisionAnswer = { current: string; subdivision?: SubdivisionDoc | null; building?: string };
/** POST building_new: the next version of the building, from a copy of `from` (AP18). */
export type BuildingNewAnswer = { version: string; from: string; buildings: BuildingVersion[] };
/** POST building_edit (IN94, H328): a change of a fixed building in use; `kept` a change of the supports that kept the
 *  design (a new version with `subdivision` derived on it, or `merged` into the one in use, or `returned` to an equal
 *  version); else today's new version with the steps empty (`subdivision` null). */
export type BuildingEditAnswer = { version: string; from: string | null; subdivision: string | null; kept: boolean; merged: boolean; returned: boolean; unchanged?: boolean; structure?: { run?: string; error?: string }; buildings: unknown; subdivisions?: SubdivisionRef[]; doc?: unknown };

// ── the brief ────────────────────────────────────────────────────────────────────────────────────────────────────────
export type BriefEditAnswer = { done?: Record<string, unknown>; brief: BriefView };

// ── chat ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** One brief line a turn or a brief job changed (brief.diff_lines: `{file, id, change, before, after}`). */
export type LineChange = {
  file: FileId;
  id: string;
  change: "ticked" | "unticked" | "number" | "text" | "added" | "removed" | string;
  before: string | null;
  after: string | null;
  conflict?: boolean;
  /** a brief job's line already applied to the brief */
  accepted?: boolean;
};

/** `picture` is a URL once read (normalize.ts); the server sends `picture_url`, `{job, path}` or true. */
export type CardOption = { key: string; title: string; text?: string | null; picture?: boolean | string | null; title_code?: readonly Code[]; text_code?: readonly Code[] };
/** An option card: the orchestrator's (`O<n>`, under its turn) or a job's (`job` set, shown when the job ended done). */
export type OptionCard = {
  id: string;
  question: string;
  /** the codes of a card the studio writes itself (the archive's offer), for the language shown */
  question_code?: readonly Code[];
  options: CardOption[];
  about?: { apartments?: string[] } | null;
  job?: string | null;
  turn?: number | null;
  at?: string | null;
  chosen?: string | null;
};

export type TurnState = "running" | "done" | "stopped" | "failed" | "new-conversation";
export type Turn = {
  n: number;
  at: string;
  user: string | null;
  /** an automatic turn (an option chosen) */
  auto?: boolean;
  state: TurnState;
  reply?: string | null;
  error?: string | null;
  changes?: LineChange[];
  restored?: { path: string; what: string }[];
  ids_given?: string[];
  /** job ids proposed in this turn (their records come from `jobs`) */
  jobs?: string[];
  /** option card ids posted in this turn */
  cards?: string[];
  /** jobs whose question the orchestrator answered for the architect from this turn's words (AP19) */
  answers?: string[];
  /** outbox files refused at ingest, with their reasons */
  refused?: { file: string; problems: string[] }[];
  /** archive cards (adding designs, fixes) the turn posted (AR34), read by normChat */
  archive?: ArchiveCard[];
  /** research the studio agent saved in this turn (`research-save`, STEP2.md section 6), read by normChat */
  research?: { id: string; title?: string }[];
  /** changes of the studio's settings the turn made, each a line with Undo under the reply (EXTEND.md 1.5), read by
   *  normChat */
  settings?: SettingsCard[];
  /** the cards of the studio's parts the turn posted (desk verb `card`, EXTEND.md 3.4, E0), read by normChat */
  parts?: PartCard[];
  /** the runs of the automatic windows the turn made (desk verb `windows auto`, H164), read by normChat */
  windows?: { id: string | null; words: string }[];
  /** what the studio agent set up on the screen in this turn (desk verb `ui`): cards of view commands the page runs
   *  once (studio/uiCommands.ts), read by normChat */
  ui?: UiCard[];
  /** the changes of the project the studio agent offered in this turn (desk verb `change`): cards the architect presses
   *  (studio/changeCommands.ts), read by normChat */
  changeCards?: ChangeCard[];
  /** the headings over the criteria cards of one document (the cards name their group), read by normChat */
  changeGroups?: ChangeGroup[];
  /** the design in use judged against a document's rules in this turn (desk verb `comply`): the table under the reply
   *  (studio/compliance.ts), read by normChat */
  compliance?: ComplianceCard[];
  /** the turn's own cost, and the conversation's running total after it (the agent reports the total) */
  cost_usd?: number | null;
  cost_total_usd?: number | null;
  duration_s?: number | null;
  finished?: string | null;
};
export type ChatState = {
  running: boolean;
  live: { n: number; since: string; texts: string[]; steps?: string[]; changes?: LineChange[] } | null;
  turns: Turn[];
  /** every option card of the project (page needs: DESIGN.md says chat_state answers "cards" per turn; the page also
   *  needs the job cards, which belong to no turn) */
  cards?: OptionCard[];
  session?: string | null;
  /** the revision of the studio's settings (EXTEND.md 1.4) */
  settings_rev?: number | null;
  error?: string | null;
};

/** A card of a part of the studio (EXTEND.md 3.4, E0; the server's `extend/cards.py` `view`): its words, picture and
 *  actions; only the architect's click runs one (route `card_act`). */
export type PartCard = {
  id: string;
  type: "part";
  part: string;
  turn: number | null;
  title: string;
  text: string;
  actions: { key: string; label: string }[];
  state: "open" | "done" | "dismissed";
  picture_url: string | null;
  created?: string | null;
  acted: { action: string; label: string; at: string; words: string | null } | null;
  problem: string | null;
};

// ── canvas: comments and the context of a turn ───────────────────────────────────────────────────────────────────────
export type RoomRef = { key: string; name: string };
export type Anchor = {
  x: number;
  y: number;
  floor: number | null;
  apartment: string | null;
  room: RoomRef | null;
  design: string | null;
  outline_key: string | null;
};
export type CommentStatus = "open" | "used" | "outdated" | string;
/** The sketch of a comment (AP24, STEP2.md section 1): strokes in the floor's own frame (metres), what the canvas showed
 *  in the apartments of that floor, and what the server resolved and drew (`resolved`, `picture`). */
export type CommentSketch = {
  floor: number;
  strokes: [number, number][][];
  shown?: Record<string, string | null>;
  resolved?: {
    floor: number;
    apartments: { id: string; share: number; encloses: boolean; design: string | null; outline_key?: string | null; rooms: { key: string; name?: string; crossed: boolean; enclosed: boolean }[] }[];
    outside: number;
  };
  picture?: string;
};
export type Comment = {
  id: string;
  /** may be empty for a comment that is only a sketch */
  text: string;
  created: string;
  subdivision: string;
  anchor: Anchor;
  /** a sketch drawn with the Comment tool (AP24), or null */
  sketch?: CommentSketch | null;
  status: CommentStatus;
  sent_in?: number[];
  used_by?: string | null;
  archived?: boolean | string | null;
  why?: string | null;
};
/** A file from the architect's computer (STEP2.md section 7): `reading` until its readable forms exist. */
export type UploadView = {
  id: string;
  name: string;
  kind: "picture" | "pdf" | "text" | string;
  size: number;
  added: string;
  pages?: number | null;
  files?: string[];
  status: "reading" | "ready" | "failed" | "removed" | string;
  problems?: string[];
};
/** Research of the project (STEP2.md section 6): a research job's report (J<n>) or a note the studio agent saved (N<n>). */
export type ResearchView = {
  id: string;
  title: string;
  asked?: string | null;
  job?: string | null;
  agent?: string | null;
  created: string;
  sources?: string[];
  status?: string;
};
export type SelectionItem = { apartment: string; room: RoomRef | null; design: string | null };
/** The canvas context sent with chat_send (stored as chat/context/turn-<n>.json). `uploads` (U<n>) and `research` (J<n>
 *  or N<n>) are the chips of step 2 (STEP2.md section 7); left out while there are none. A sketch is a comment (AP24), so
 *  `sketches` stays unused. */
export type CanvasContext = {
  subdivision: string | null;
  selection: SelectionItem[];
  comments: string[];
  sheet: string | null;
  sketches?: string[];
  uploads?: string[];
  research?: string[];
  /** the chips of the studio's parts (EXTEND.md 3.4, E0): the sentence each part says of what the architect selected with it */
  parts?: { part: string; key: string; words: string }[];
  /** the step shown, by its name (IN82 part 5, H310), when its chip went with the message */
  step?: string;
  /** what the architect left out of this message: "subdivision" (the server then names none rather than the current one) */
  left_out?: "subdivision"[];
  /** what the page shows now (the view, the floor, the zoom level, the open panels, the measure shown and the measures
   *  it can show): the studio agent reads it before it sets the screen up with `ui` (studio/uiCommands.ts `Screen`) */
  ui?: Screen;
};

// ── jobs ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type JobKind = "design" | "archive" | "brief" | "analytics" | "research" | "archive_check" | "studio";
export type JobState = "proposed" | "dismissed" | "waiting" | "working" | "reviewing" | "measuring" | "asking" | "done" | "failed" | "stopped";
/** an agent of a job: name, model and the effort it runs with (AP25; null for the direct placement) */
export type AgentRef = { name: string; model: string | null; effort?: string | null };
/** A question the job's agent asked the architect while it worked (AP19; questions.json): its options (pictures as job_picture
 *  URLs), what the agent will do with each answer, and the architect's answer once given (on the card, or passed on from the chat). */
export type JobQuestion = {
  n: number;
  job?: string;
  asked: string;
  question: string;
  options: { key: string; title: string; text?: string | null; picture?: string | null; picture_url?: string | null }[];
  then?: string | null;
  about?: { apartments?: string[] } | null;
  answer: { key: string | null; title?: string | null; text: string | null; at: string; via: "card" | "chat" | string; turn?: number | null; architect?: string | null } | null;
  resumed?: string | null;
};
export type WindowsOption = "ignore" | "respect" | "place";
export type JobView = {
  id: string;
  kind: JobKind | string;
  title: string;
  /** the code of `title` (the server sends it beside the English; texts/server.ts says it in the language shown) */
  title_code?: Code;
  subdivision?: string | null;
  apartments: { id: string; start: string }[];
  summary: string;
  /** the codes of the sentences of `summary` */
  summary_codes?: readonly Code[] | null;
  instructions?: string;
  comments?: string[];
  review?: boolean;
  /** a design job that may move the walls between its apartments (step 3, STEP3.md section 1) */
  walls?: boolean;
  /** the job's windows option (AP61, WINDOWS.md 3, W3): `ignore` (the default, as before), `respect` The architect's windows, or
   *  `place` (respect, and the agent suggests windows); the quote of their words that set it, whether the studio dropped an
   *  option without their words, and `architect` when they chose it on the card */
  windows?: WindowsOption;
  windows_because?: string | null;
  windows_dropped?: boolean;
  windows_by?: string | null;
  suggested: { agent: string; model: string | null; effort?: string | null; why?: string | null };
  agent: AgentRef | null;
  state: JobState;
  proposed?: { turn: number | null; at: string } | null;
  confirmed?: { at: string; codex?: boolean } | null;
  dismissed?: { at: string; why?: string | null } | null;
  /** what the agent does now (activity.py) */
  activity?: string | null;
  activity_code?: Code;
  /** tokens of the step that works now (no cost before a step ends) */
  tokens?: number | null;
  /** cost of the ended steps, as API calls */
  cost_usd?: number | null;
  seconds?: number | null;
  started?: string | null;
  finished?: string | null;
  /** place in the queue while waiting (1 = next) */
  position?: number | null;
  error?: string | null;
  error_code?: Code;
  /** number of plans of an ended design or archive job */
  plans?: number | null;
  /** the questions its agent asked the architect (AP19), and the one that waits for their answer while the job is `asking` */
  questions?: JobQuestion[];
  question?: JobQuestion | null;
  /** seconds the job waited for the architect's answers (apart from `seconds`, the time its agents worked) */
  asking_s?: number | null;
  /** a job of kind `studio` ("Studio change" for the architect, EXTEND.md 2.1; H097): its change and stage; null for other kinds */
  studio?: StudioJobInfo | null;
  /** a design proposal's look into the archive first (R9, H270; `design_offer.view`): `asking` while the studio looks,
   *  `offered` while its card waits for the architect's answer (the card carries the two answers; no Confirm meanwhile), `none`
   *  (nothing stored fits: Confirm starts the design), `skipped` (their words asked for a new design), `answered`;
   *  `words` is the line the card shows */
  offer?: { state: "asking" | "offered" | "none" | "skipped" | "answered" | "failed"; words?: string | null; words_code?: Code | readonly Code[] } | null;
};
export type AgentInfo = {
  name: string;
  label?: string;
  kind?: string;
  models: string[];
  default_model?: string | null;
  needs_confirmation?: boolean;
  /** the page's names per model ("Claude Opus"), from job_agents.json */
  model_labels?: Record<string, string> | null;
  /** the job kinds this agent may take (Codex: design and archive) */
  kinds?: string[] | null;
  /** the effort levels it takes (AP25; none for the direct placement), its own default and its default per job kind */
  efforts?: string[] | null;
  default_effort?: string | null;
  effort_by_kind?: Record<string, string | null> | null;
};
export type JobsAnswer = { jobs: JobView[]; queue: { limit: number; running: number; waiting: number }; agents: AgentInfo[] };

// ── the sheet (section 5) ────────────────────────────────────────────────────────────────────────────────────────────
export type SheetPlan = {
  proposal: string;
  apartment: string;
  /** a job_picture URL */
  picture?: string | null;
  drawing?: Drawing | null;
  concept?: string | null;
  /** the codes of the sentences of `concept`, where the server wrote it (an agent's own words have none) */
  concept_codes?: readonly Code[] | null;
  valid?: boolean | null;
  furniture_score?: number | null;
  verdict?: string | null;
  lines_differ?: number | null;
  accepted?: boolean;
  /** drawn for the apartment's current outline (AP20); false: viewable here, never drawn on the canvas or accepted */
  fits?: boolean | null;
  /** why it cannot be accepted now (`why_code`: its code, for the language shown) */
  why?: string | null;
  why_code?: Code;
  /** it has its measures (only such a design can be added to the archive) */
  measured?: boolean;
  /** where it came from (archive jobs, AP22) and the same in words */
  source?: SourceView | null;
  source_line?: string | null;
  source_line_code?: Code;
  /** the conditions of its candidate: met, not met, judged by the agent */
  conditions?: ConditionRow[];
  /** D3 round 3 (GL-A): the criteria lines it does not meet, heaviest first; [] all met, null never checked */
  unmet?: Unmet[] | null;
  /** the lines of the studio's parts about it (EXTEND.md 3.4, E0; studio/planFlags.ts `normPlanFlags`) */
  plan_flags?: unknown;
};
export type JobSheet = {
  head: {
    id: string;
    kind: string;
    title: string;
    title_code?: Code;
    state: JobState;
    agent: AgentRef | null;
    /** the agent in words with its effort (AP25): "Claude Opus, effort high" */
    agent_line?: string | null;
    reviewer?: AgentRef | null;
    seconds?: number | null;
    /** seconds it waited for the architect's answers (AP19), apart from the working time */
    asking_s?: number | null;
    cost_usd?: number | null;
    steps?: Record<string, { cost_usd?: number | null; wall_s?: number | null }>;
    error?: string | null;
    error_code?: Code;
    /** a candidate set (A, B, C per apartment): no Accept all */
    candidates?: boolean;
  };
  result: {
    plans?: SheetPlan[];
    lines?: LineChange[];
    report_md?: string | null;
    pictures?: string[];
    card?: OptionCard | null;
    /** an archive check: the counts and findings of the health report */
    health?: { counts?: Record<string, number> | null; findings?: { id: string; check?: string; severity?: string; what?: string; fix?: { what?: string; by?: string } | null }[] } | null;
  };
  inputs: {
    summary: string;
    /** the codes of the sentences of `summary`, where the studio wrote it */
    summary_codes?: readonly Code[] | null;
    instructions?: string | null;
    apartments?: { id: string; start: string }[];
    comments?: { id: string; text: string; place?: string | null }[];
    agent?: AgentRef | null;
    suggested?: { agent: string; model: string | null; effort?: string | null; why?: string | null } | null;
    /** an archive job's conditions (AP22) and whether it asks the architect before adapting */
    conditions?: Record<string, unknown> | null;
    ask_first?: boolean | null;
    /** the brief as used: the four files and the keys `file:id` of the lines that differ from today's brief, or the
     *  server's rows per file (normalize.ts) */
    brief?: {
      files?: Partial<Record<FileId, string>>;
      differ?: string[];
      rows?: { file: FileId; lines: { id: string | null; ticked: boolean; text: string; differs: boolean }[] }[];
    } | null;
  };
  report: {
    asked?: string | null;
    asked_code?: Code;
    done?: { apartment: string | null; what: string; what_codes?: readonly Code[] | null; plans?: string[] }[];
    worked?: string[];
    did_not_work?: { what: string; why: string }[];
    summary?: string | null;
    summary_codes?: readonly Code[] | null;
  };
  /** per plan "<apt>/<k>": the four tabs of today's design sheet */
  details?: Record<string, PlanDetails>;
  /** the questions the job's agent asked the architect, with their answers (AP19) */
  questions?: JobQuestion[];
};

// ── designs and accept ───────────────────────────────────────────────────────────────────────────────────────────────
/** Why an interior in use does not comply (2026-12-20, the server's `comply.failing_in_use`): one entry for each room a
 *  failed criteria line names, or for the line itself (`room` null); numbers where the check gives them. */
export type FailReason = { criterion: string; title?: string | null; title_code?: Code; room?: string | null; name?: string | null; measured?: number | null; limit?: number | null; unit?: string | null; words?: string | null;
  /** the codes of `words`, part by part (`comply.words_codes`; a server before them: absent) */
  words_codes?: Code[] | null };
export type AptFails = { design: string; reasons: FailReason[] };
export type AptDesigns = {
  accepted: string | null;
  /** the interior in use does not comply with the criteria now: its design and the reasons; null or absent: it complies,
   *  it is not measured, or there is none */
  fails?: AptFails | null;
  drawing?: Drawing | null;
  fits?: boolean;
  /** the apartment's current outline key (page needs: stored with a comment's anchor) */
  outline_key?: string | null;
  history?: { proposal: string; at: string; until?: string | null }[];
  proposals?: { id: string; job: string; drawing?: Drawing | null }[];
  working?: string[];
  /** every design of the apartment, newest job first (AP20) */
  designs?: DesignRow[];
  /** the accepted design's source (read by normDesigns from the accepted entry) */
  accepted_source?: SourceView | null;
  /** H342: locked or not, and by whom (the architect by hand, or IN20's automatic lock); `stc_studio.locks` */
  lock?: { locked: boolean; by: "hand" | "auto" | null } | null;
  /** H342: when its interior was taken out (Delete), while no run has placed one since; else null */
  taken_out?: string | null;
  /** H350: the locked rooms of the design in use (their keys, the plan's room characters) */
  room_locks?: string[];
};
/** POST apartments_state, and the `state` of apartments_take_out and apartments_lock (H342): what the step bar reads. */
export type ApartmentsState = {
  subdivision: string;
  /** the apartments whose interior was taken out and not placed again yet */
  taken_out: string[];
  /** every locked apartment, by hand or by IN20 */
  locks: { apartment: string; by: "hand" | "auto" }[];
  locked: string[];
  unlocked_by_hand: string[];
  /** H350: {apartment: its locked rooms} */
  room_locks?: Record<string, string[]>;
};
/** A criteria line of the brief a plan does not meet (D3 round 3, GL-A): its id and its name as the sheet's Check says it. */
export type Unmet = { id: string; name: string };
/** One design in an apartment's list (AP20): a plan of a done job, or a design accepted before. */
export type DesignRow = {
  id: string;
  job: string;
  letter: string;
  /** "J7-A" */
  variant: string;
  /** the job's title */
  title?: string | null;
  title_code?: Code;
  kind?: string | null;
  agent?: AgentRef | null;
  finished?: string | null;
  concept?: string | null;
  verdict?: string | null;
  valid?: boolean | null;
  furniture_score?: number | null;
  /** the share of its floor beyond the reach of daylight and the hall's share of its floor, as measured when the
   *  design was stored (the server's `jobs.proposal_row`); absent or null where they were not measured */
  dark_share?: number | null;
  hall_share?: number | null;
  accepted: boolean;
  accepted_before?: { at?: string | null; until?: string | null }[];
  /** drawn for the current outline; false: listed and viewable in its sheet, never applied */
  fits?: boolean | null;
  /** why it cannot be applied now (`why_code`: its code, for the language shown) */
  why?: string | null;
  why_code?: Code;
  /** it has its measures (only such a design can be added to the archive) */
  measured?: boolean;
  /** where it came from (archive jobs, AP22) */
  source?: SourceView | null;
  /** D3 round 3 (GL-A): the criteria lines it does not meet, heaviest first; [] all met, null never checked
   *  (the server's `jobs.unmet_lines`) */
  unmet?: Unmet[] | null;
  /** the lines of the studio's parts about it (EXTEND.md 3.4, E0; studio/planFlags.ts `normPlanFlags`) */
  plan_flags?: unknown;
};
export type DesignsAnswer = { apartments: Record<string, AptDesigns> } | Record<string, AptDesigns>;

/** The designs answer as a map apartment -> state, whether it came wrapped in `apartments` or not. */
export function designsMap(ans: DesignsAnswer | null | undefined): Record<string, AptDesigns> {
  if (!ans || typeof ans !== "object") return {};
  const wrapped = (ans as { apartments?: unknown }).apartments;
  if (wrapped && typeof wrapped === "object" && !Array.isArray(wrapped)) return wrapped as Record<string, AptDesigns>;
  return ans as Record<string, AptDesigns>;
}

// ── agents move apartment walls (step 3, STEP3.md sections 4 and 5; the server's `walls_proposals`) ─────────────────────
// A job with `walls` that ended done may leave up to three options (A, B, C): new apartment walls with a design for every
// apartment of the job. Nothing changes until the architect accepts one; a subdivision keeps who edited it in `edited.by`.
export type WallsLetter = "A" | "B" | "C";
/** A design drawn for an apartment, as the proposal view and the card say it (check in the tools' words). */
export type WallsDesignView = { proposal: string; check: string | null; furniture_score: number | null; net_area_m2: number | null };
/** One apartment of an option: its area before and after, the mix range, whether its outline or entrance changed, the
 *  agent's reason, and its design before (accepted today) and after (the option's plan). */
export type WallsAptRow = {
  id: string;
  floor: number;
  type: string;
  area_before: number | null;
  area_after: number | null;
  range: { min: number | null; max: number | null; inside: boolean | null };
  outline: boolean;
  entrance_moved: boolean;
  why?: string | null;
  design_before: WallsDesignView | null;
  design_after: WallsDesignView | null;
};
/** A plan of an option, drawn on the option's new outline. */
export type WallsOptionPlan = { proposal: string; apartment: string; drawing: Drawing | null; check: string | null; furniture_score: number | null };
/** A design accepted today in an apartment the option changes but does not redesign: drawn faded. */
export type WallsFadedDesign = { apartment: string; design: string; drawing: Drawing | null };
export type WallsOptionView = {
  option: WallsLetter;
  /** the steps of the option in the form of `walls_preview` (empty: the option keeps today's walls) */
  moves: WallsOp[];
  /** the agent's reasons: for the option, and per apartment */
  why: string | null;
  reasons: Record<string, string>;
  apartments: WallsAptRow[];
  /** her units of the changed floors, as `walls_preview` answers them */
  floors: WallsFloor[];
  /** `job_picture` URLs of the changed floors' pictures */
  pictures: string[];
  plans: WallsOptionPlan[];
  faded: WallsFadedDesign[];
};
/** The architect's choice on a job's walls card: open, one option accepted (which subdivision it made), or set aside. */
export type WallsChoice = { state: "open" | "accepted" | "set_aside"; option?: WallsLetter | null; subdivision?: string | null; at?: string | null };
/** POST walls_proposal {folder, job} */
export type WallsProposalAnswer = { job: string; from: string; title: string; options: WallsOptionView[]; choice: WallsChoice };
/** POST walls_accept {folder, job, option}: the new subdivision from the job's, the designs taken, those skipped. */
export type WallsAcceptAnswer = {
  subdivision: string;
  from: string;
  again: boolean;
  accepted: string[];
  skipped: { proposal: string; why: string }[];
  outdated: { comments: string[]; sketches: string[] };
  words: string;
};
/** POST walls_dismiss {folder, job}: "Not now" changes nothing but the recorded choice. */
export type WallsDismissAnswer = WallsChoice;
/** POST subdivision_export {folder, id, doc}: her export of a subdivision chosen before step 2, stored once, never overwritten. */
export type SubdivisionExportAnswer = { stored: boolean };
/** Who edited a subdivision (`edited.by` of its subdivision.json): the architect by hand, or the walls a job proposed. */
export type EditedBy = { kind: "architect" } | { kind: "job"; job: string; option: WallsLetter; agent?: AgentRef | null };

// ── studio changes (AP31 layer 2, AP34, AP39; EXTEND.md 2.1 to 2.10 and 10.2; H097) ─────────────────────────────────
// A studio change is a job of kind `studio` with a record for the whole studio (`<studio home>/changes/X<n>/`). At
// most one is open in the whole studio. Every route below answers 200 with these shapes, or 4xx with `{error}` in
// plain words (a refusal: the page shows the words). Until the supervisor exists (E2) the orchestrator restarts
// The architect's server by hand after an update or a Go back: the server records `restart` and the page says "Update
// recorded; the studio switches at the next restart".

/** The stage of a studio change (EXTEND.md 2.6). Open: preparing to updating; closed: updated, dropped, stopped. */
export type StudioChangeState = "preparing" | "working" | "asking" | "checking" | "checked" | "failed" | "needs development" | "updating" | "updated" | "dropped" | "stopped";
/** The architect's words the change was asked with, verbatim from their chat turns (its authority, EXTEND.md 2.2). */
export type StudioWords = { turn: number; text: string };
/** The quick check of a change (EXTEND.md 10.1). `result`: "running" while it runs; "core" when the change alters what
 *  the agents are told (it needs the complete check, which is not built yet: no update offered). `words`: the line of
 *  the card ("Checked quickly: 12 tests passed, a start on a copy of your project (1 min 40 s); the complete tests run
 *  tonight", or what failed). `failures`: plain lines with the test names and the first lines of their output.
 *  `accepted`: earlier tests the change altered on purpose, with its reason (3.5). */
export type StudioCheck = {
  id: string | null;
  result: "running" | "passed" | "failed" | "core" | string;
  words: string;
  seconds?: number | null;
  counts?: Record<string, number> | null;
  failures: string[];
  accepted: { test: string; why: string }[];
  notes: string[];
};
/** The preview of a change (EXTEND.md 2.5 step 2): a second server from the change's built copy on port 8766 or above,
 *  with a copy of the architect's project named `project`; Codex is not offered there and nothing reaches the real archive.
 *  `url`: the page of the preview server (open it in a new tab; the project copy is the only one listed there). */
export type StudioPreview = {
  state: "starting" | "running" | "stopped" | "failed";
  port: number | null;
  url: string | null;
  project: string | null;
  error?: string | null;
};
/** The coding agent's report (report.json, EXTEND.md 2.4), for the card and the sheet. */
export type StudioReport = {
  summary: string;
  what_changed: string[];
  try_it: string[];
  tests_added: string[];
  changed_tests: { test: string; why: string }[];
  settings_added: string[];
  needs_development: string[];
};
/** The buttons the card may show now (each only when the server would take it). */
export type StudioActions = { update: boolean; drop: boolean; fix: boolean; preview_start: boolean; preview_stop: boolean };
/** One studio change as the card, the jobs row and the sheet read it. `words`: the stage line in plain words ("Making a
 *  copy of the studio", "The agent is building", "Checking what it changed", "Preview ready", "Update recorded; the
 *  studio switches at the next restart", ...). `files`: the changed paths counted by area (page, server, tests, texts
 *  agents read, other). `version`: the version of the studio it became (after "Update the studio"). */
export type StudioChange = {
  id: string;
  project: string;
  folder?: string | null;
  job: string;
  title: string;
  state: StudioChangeState;
  words: string;
  architect_words: StudioWords[];
  agent?: AgentRef | null;
  time_min?: number | null;
  base: { version: number | null; commit: string | null };
  branch: string;
  head: string | null;
  check: StudioCheck | null;
  preview: StudioPreview | null;
  report: StudioReport | null;
  files?: { count: number; areas: Record<string, number> } | null;
  version: number | null;
  actions: StudioActions;
  error?: string | null;
  at: string;
  updated_at?: string | null;
};
/** `JobView.studio` of a job of kind `studio`: before confirm only `words`, `time_min` and the architect's words (the card: "Up
 *  to 2 hours of work, then a quick check (1 to 2 minutes) ..."); after confirm also its change id and stage. */
export type StudioJobInfo = {
  change: string | null;
  state: StudioChangeState | "proposed" | null;
  words: string | null;
  time_min: number;
  architect_words: StudioWords[];
  preview_url?: string | null;
};
/** POST studio_change {change: "X4"} or {folder, job: "J14"} (or {} for the open one): the change, and the one open in
 *  the whole studio (at most one; null when none). */
export type StudioChangeAnswer = { change: StudioChange | null; open: StudioChange | null };
/** POST studio_preview {change, action: "start" | "stop"}: starts the preview again (a checked change) or stops it
 *  (its own process only). */
export type StudioPreviewAnswer = { change: StudioChange; words: string };
/** POST studio_change_drop {change}: stops its preview, removes its copies, keeps the branch and the job; `dropped`. */
export type StudioDropAnswer = { change: StudioChange; words: string };
/** POST studio_update {change}: only for a change whose quick check passed. Answers at once with the change in
 *  `updating`; it then reaches `updated` (with `version`), or goes back to `checked` with `error` in words when the
 *  update did not go through (the studio stayed as it was; Update is offered again): poll studio_change. */
export type StudioUpdateAnswer = { change: StudioChange; words: string };
/** POST studio_go_back {} (the version before the served one) or {to: v}. Answers at once; `busy` while it is recorded
 *  (a copy may need building, about a minute); studio_versions then lists the new version. */
export type StudioGoBackAnswer = { words: string; busy: StudioBusy | null; versions: StudioVersions };
/** An update or a Go back being recorded now (one at a time). */
export type StudioBusy = { what: "update" | "go back"; change?: string | null; since: string; words: string };
/** The restart the orchestrator does by hand until the supervisor exists (`<studio home>/restart_requested.json`):
 *  the version to serve, its commit and built copy. `pending`: the running server is not yet on that commit. */
export type StudioRestart = { to: number; commit: string; copy: string | null; why: string; at: string; by: "update" | "go back" | string; pending: boolean };
/** Who made a version (EXTEND.md 10.2). */
export type StudioVersionBy = { change?: string; project?: string; job?: string; development?: boolean; handovers?: string[]; go_back_to?: number; fix?: string; of?: number };
/** One version of the studio, newest first in StudioVersions. `row`: the sheet's line ("8 · Windows, step 1 · your
 *  words: '...' · checked quickly · 20 Oct 16:40"). `state`: quick (served after a quick check), verified (passed the
 *  complete tests overnight), broke (a night found it broke a check). */
export type StudioVersionRow = {
  v: number;
  parent: number | null;
  commit: string;
  at: string;
  note: string;
  by: StudioVersionBy;
  state: "quick" | "verified" | "broke" | string;
  row: string;
  words: (StudioWords | string)[];
  what_changed: string[];
  files?: { count: number; areas: Record<string, number>; class?: string } | null;
  checks?: { kind: string; id?: string | null; at?: string | null; result?: string | null; seconds?: number | null }[];
  /** false when the supervisor cannot serve this version again (its code is older than the restart helper, as version 1
   *  of the architect's studio): no Go back to it; `servable_words` says why in plain words (H108). Missing: servable. */
  servable?: boolean;
  servable_words?: string | null;
};
/** GET studio_versions: every version, newest first; `served` the version recorded as served, `running` the commit this
 *  server runs (and its version when known); `line` the chat's line after an update or a Go back ("The studio is now
 *  version 8 (Windows, step 1).", or null); `can_go_back` when a version before the served one exists and nothing is
 *  busy. `preview`: set when THIS server is a preview of a change (the page shows the band "Preview of studio change X4,
 *  a copy of <project>; nothing here reaches your studio"). `open_change`: the id of the change open in the studio. */
export type StudioVersions = {
  versions: StudioVersionRow[];
  served: number | null;
  last_verified: number | null;
  running: { commit: string | null; version: number | null };
  restart: StudioRestart | null;
  busy: StudioBusy | null;
  line: string | null;
  can_go_back: boolean;
  /** why `can_go_back` is false although a version before exists: it cannot be served again ("Version 1 is older than
   *  the studio's restart helper and cannot be served again."), else null (H108) */
  go_back_words?: string | null;
  preview: { change: string; project: string | null } | null;
  open_change: string | null;
  /** the newest studio-wide line (an update, a Go back, or "Going back did not go through: ..."), or null */
  notice?: { kind: string; line: string; at: string } | null;
};

// ── Design performance: POST performance (additions of H102) and POST performance_overlay (PERFORMANCE.md 7.1) ─────────
// The server's side is `apps/studio/server/src/stc_studio/perf.py` and `overlay.py`; golden answers of the architect's project (a copy)
// are `apps/studio/web/tests/fixtures/perf/rows.json` and `overlay.json`. Every room is named by the plan's own letter (the
// canvas's `key`) with the drawing's name (`studio.designs.drawing`: "Living room", "Bedroom 2"); every point is in the
// world metres of the canvas (the brief's frame, as the drawing places a plan).

/** The colour of an issue or an overlay item: `bad` fails the check or misses the line's target (clay red), `warn` a
 *  room below 100 for the furniture or an apartment within a tenth of the target (amber), `note` a line without a
 *  target or an apartment that meets it (neutral), `good` drawn only where an overlay shows what is fine. */
export type PerfIssueKind = "bad" | "warn" | "note" | "good";

/** One issue of a row (PERFORMANCE.md 5.3): a room of one apartment, or the apartment as a whole (`room` null). */
export type PerfIssue = {
  /** the row's id: a measure id ("walk-through-rooms") or "check" */
  line: string;
  apartment: string;
  /** "J5/F1-02/A", or "draft" for the architect's draft */
  design: string | null;
  room: RoomRef | null;
  /** further rooms the issue names (the rooms on a path, the day rooms beside a bedroom), in order */
  rooms?: RoomRef[];
  /** "Kitchen: 5.9 m², at least 6 m²" in the edit card's words; without the apartment id (the page writes "F1-05 · " before it) */
  words: string;
  words_code?: Code;
  /** the number the issues are sorted by (worst first), null without one */
  value: number | null;
  kind: PerfIssueKind;
};

/** The facts the brief's outline gives, for every apartment of the scope, designed or not (PERFORMANCE.md 1.1 point 1). */
export type PerfOutlineFacts = {
  /** the briefed type, "2r" */
  type: string | null;
  area_m2: number;
  facade_m: number;
  /** the sides with a facade run of at least 2 cells (1.25 m), sides of the drawing ("N" = up) */
  directions: string[];
  kind: "through" | "corner" | "single" | "none";
};
export type PerfOutlineTotal = {
  apartments: number;
  area_m2: number;
  facade_m: number;
  kinds: Record<"through" | "corner" | "single" | "none", number>;
  types: Record<string, number>;
};

/** Coverage (PERFORMANCE.md 4): what is designed and counted in the scope, never a zero. `states` counts the
 *  apartments per state of `PerfAnswer.apartments` ("ok", "no design", "not fitting", "computing", "failed"). */
export type PerfCoverage = {
  apartments: number;
  /** apartments with a design that fits (the accepted one, a preview or a draft) */
  designed: number;
  states: Record<string, number>;
  /** per briefed type in order 1r, 2r, ...: apartments of the scope and those with a design that fits */
  by_type: Record<string, { apartments: number; designed: number }>;
  preview: number;
  draft: number;
  without_design: string[];
  not_fitting: { apartment: string; design: string | null; why: string | null }[];
  computing: string[];
  failed: { apartment: string; why: string | null }[];
};

/** Fields H102 adds to each entry of a row's `per_apartment`. */
export type PerfPerApartmentOverlayFields = {
  /** the briefed type, for the lanes of the strip */
  type: string | null;
  /** the value the strip plots (Dark area: the share, so apartments of different size compare), null when not counted */
  strip: number | null;
  /** the number of the apartment's issues in this row */
  issues: number;
};

/** One unit a line counts (PERFORMANCE.md 8.1, AP46; `perfunits.row_units`): a room of a counted design, or the
 *  apartment (`room` null) for the lines whose unit it is. `value` is in the line's units (a yes/no line: 1 or 0); `yes`
 *  the unit has the line's finding (the left bar of a yes/no line); `miss` it misses the row's target read per unit (the
 *  same number), null without a target. */
/** `words`: the unit's own words where its value alone says little (Shafts: "WC 3.1 m to S2"; IN95, H329). */
export type PerfUnitValue = { apartment: string; design: string | null; room: RoomRef | null; value: number; yes: boolean; miss: boolean | null; words?: string | null; words_code?: Code };
/** What a line counts (PERFORMANCE.md 8.1): the unit's words, the kind of its values, where a number line's range starts,
 *  whole numbers or a share, the unit of the values, the worse end, the finding (`above` or `below` with its words), a
 *  yes/no line's two answers, how a unit is read against the row's target, the per-unit target on the values' axis (a
 *  number line; null without one), and the units of the counted designs. */
export type PerfUnits = {
  unit: string;
  units: string;
  kind: "number" | "yesno";
  from: number | null;
  whole: boolean;
  percent: boolean;
  value_unit: string;
  worse: "higher" | "lower" | null;
  finding: { above?: number; below?: number; words: string } | null;
  yes: string | null;
  no: string | null;
  compare: "value" | "count" | "share" | "check";
  target: { better: "lower" | "higher" | "range"; value: number | null; range: [number, number] | null } | null;
  /** the strip's fixed axis (IN95, H329; Shafts: 0 to 3), else the values' own span */
  axis?: [number, number] | null;
  /** the axis cut into named bands, good first (Shafts: within reach up to 1, with a long pipe up to 2, beyond reach) */
  bands?: { upto: number | null; words: string; words_code?: Code }[] | null;
  values: PerfUnitValue[];
};

/** Fields H102 adds to each row of `performance` (`units` since H123, AP46: null for a line no tool computes here). */
export type PerfRowOverlayFields = {
  units?: PerfUnits | null;
  /** worst first, at most 50 (`issues_total` before the cap) */
  issues: PerfIssue[];
  issues_total: number;
  /** the row draws on the canvas (PERFORMANCE.md 5.1: Circulation share, Interior wall length and the outline facts do not) */
  overlay: boolean;
  /** what the strip plots (`aggregate.json` `strip`): its label and unit ("" for a share 0 to 1); null: no strip */
  strip: { label: string; unit: string } | null;
};

/** One apartment of the Check row: the tools' verdict on its design (the design's stored check; for a draft the edit
 *  check's). */
export type PerfCheckEntry = {
  apartment: string;
  design: string | null;
  /** as `PerfAnswer.apartments[].state` */
  state: string;
  type: string | null;
  valid: boolean | null;
  target: boolean | null;
  /** the number of its issues (the failing items in the edit card's words) */
  issues: number;
  preview: boolean;
  draft: boolean;
  stale: boolean;
  why: string | null;
};
/** The Check row (PERFORMANCE.md 1.2, the new first row): the valid count, the failing designs, the failures per room. */
export type PerfCheckRow = {
  id: "check";
  title: string;
  overlay: true;
  per_apartment: PerfCheckEntry[];
  counts: {
    apartments: number;
    counted: number;
    valid: number;
    not_valid: number;
    not_judged: number;
    without_design: number;
    not_fitting: number;
    computing: number;
    failed: number;
  };
  issues: PerfIssue[];
  issues_total: number;
  /** one unit per judged design (H123, AP46) */
  units?: PerfUnits | null;
};

/** Fields H102 adds to the answer of `performance`. */
export type PerfAnswerOverlayFields = {
  check: PerfCheckRow;
  /** per apartment of the scope */
  outline: Record<string, PerfOutlineFacts>;
  outline_total: PerfOutlineTotal;
  coverage: PerfCoverage;
};

// POST performance_overlay {folder, subdivision?, line, scope, preview?, draft?}: one row's overlay for the apartments of
// the scope, from stored values only (a missing one queued, as `performance`). `line` is a measure id or "check";
// `scope` as `performance`; `preview` {apartment, design}; `draft` an apartment id whose draft counts in place of its
// design.
export type PerfOverlayBody = {
  folder: string;
  subdivision?: string;
  line: string;
  scope: { apartments: string[] } | { floor: number } | { building: true };
  preview?: { apartment: string; design: string } | null;
  draft?: string | null;
};

/** The mark of an apartment for the line (zoomed out it tints the apartment): as `perfMark.markOf` against the row's
 *  target (good; ok when it misses by at most a tenth; bad); "none" without a target or a value; the Check: valid good,
 *  not valid bad. */
export type PerfOverlayMark = "good" | "ok" | "bad" | "none";

export type PerfOverlayApartment = {
  apartment: string;
  floor: number | null;
  design: string | null;
  /** "ok", "no design" (hatched grey), "not fitting" (faded, hatched grey), "computing", "failed", "not applicable" (plain;
   *  `why` says why), "not computed", "judge" (the line's numbers differ from the tools' own) */
  state: string;
  /** the row's value of the apartment (the strip's value; the Check: valid true or false), null when not counted */
  value: number | boolean | null;
  /** the value in a few words for the apartment's tag: "42 %", "2", "valid", "87" */
  words: string | null;
  /** its code, where the words are more than a number (Shafts: "needs 2", the fewest shafts the apartment needs when it shares none) */
  words_code?: Code;
  mark: PerfOverlayMark;
  preview: boolean;
  draft: boolean;
  stale: boolean;
  issues: number;
  why: string | null;
};

export type PerfPoint = [number, number];
type PerfItemBase = {
  apartment: string;
  /** the room the item belongs to, null for the apartment as a whole */
  room: RoomRef | null;
  kind: PerfIssueKind;
  /** the index of its issue in the answer's `issues` (or the edit overlay line's), null for an item without one (a
   *  ratio within the target) */
  issue: number | null;
};
/** One drawing item of an overlay, zoomed in (rooms visible), in one dark grey (PERFORMANCE.md 8.3 and 8.4, AP46; H123;
 *  `kind` is data only, the plan shows no good or bad colours). */
export type PerfOverlayItem =
  /** an area: floor cells of a room (the dark floor beyond the line's depth, the hall floor beyond 3.75 m), drawn as a
   *  rounded dark grey hatch, its `text` (m²) at `at` */
  | (PerfItemBase & { draw: "area"; rings: PerfPoint[][]; text: string | null; at: PerfPoint; area_m2: number })
  /** a line of one colour and thickness, its corners rounded: a way from the entrance through the rooms' label points
   *  and the doors' middles (`arrow` at its end; Separation, Walk-through), a graph's edge (`dash` through an opening;
   *  Privacy, Sleeping rooms beside the day zone), the apartment's facade (Daylight in bathrooms) */
  | (PerfItemBase & { draw: "line"; points: PerfPoint[]; arrow: boolean; dash: boolean })
  /** a graph's node at a room's label point: `big` for the line's units, `text` the doors from the entrance (Privacy) */
  | (PerfItemBase & { draw: "node"; at: PerfPoint; big: boolean; text: string | null })
  /** the entrance of the apartment: a small square at its door's middle */
  | (PerfItemBase & { draw: "entrance"; at: PerfPoint })
  /** the corners of a room with more than 4 (Simple room shapes) */
  | (PerfItemBase & { draw: "dots"; points: PerfPoint[] })
  /** a text on a room: a ratio along the room's long side ("2.4 : 1"; `angle` 0 along x, 90 along y), a score, the
   *  check's words, "no outside wall" */
  | (PerfItemBase & { draw: "label"; text: string; at: PerfPoint; angle: 0 | 90 })
  /** an issue of the apartment as a whole (no entrance, not as briefed): drawn at the apartment's tag */
  | (PerfItemBase & { draw: "apartment"; text: string });

/** A room (or with `room` null the whole apartment) that keeps its colour while everything else fades (AP46). */
export type PerfFocus = { apartment: string; room: RoomRef | null };

/** The ways from the entrance to every room of one design, as the Archive draws them (overlay.py `access_of`,
 *  2026-12-15): the Archive's walking routes in the world metres of the apartment's floor, the rooms by the plan's
 *  letters. `routes` per room its way from the door its parent room is entered by; `points` where each way ends;
 *  `entered_from` the door tree (a room or "entrance"); `walk` the rooms reached only through another room. */
export type PerfAccess = {
  entrance: PerfPoint | null;
  routes: Record<string, PerfPoint[]>;
  points: Record<string, PerfPoint>;
  entered_from: Record<string, string>;
  walk: string[];
};

export type PerfOverlayAnswer = {
  format: "stc-studio-perf-overlay@1" | "stc-studio-next-perf-overlay@1";   // the second: its name before rebuild R7
  subdivision: string;
  line: string;
  title: string;
  /** false for a line without an overlay (Circulation share, Interior wall length, the outline and programme facts):
   *  then `items` is empty and only `apartments` are given */
  overlay: boolean;
  scope: { kind: "apartments" | "floor" | "building"; label: string; apartments: string[]; floor?: number };
  /** the row's target as `performance` sends it (`perfMark.Target`), null without one */
  target: { better: "lower" | "higher" | "range"; value: number | null; range: [number, number] | null; unit: string; words: string; factor: number | null; why?: string | null } | null;
  unit: string;
  apartments: PerfOverlayApartment[];
  items: PerfOverlayItem[];
  /** the rooms (or apartments) that keep their colour while the line is shown (PERFORMANCE.md 8.4) */
  focus: PerfFocus[];
  issues: PerfIssue[];
  /** the legend chip's words: "Separation of day and sleeping zones: 2 apartments", "Check: 2 not valid" */
  legend: string;
  /** its code (`perf.legend.*`, `shafts.legend*`); `params.title` is the row's English title */
  legend_code?: Code;
  computing: number;
  stale: number;
  tools: string | null;
  /** only with the rows whose plan shows the ways from the entrance (Walk-through rooms, the circulation share): per
   *  counted apartment its ways */
  access?: Record<string, PerfAccess>;
};

/** S5: `edit_state` adds `overlay`, the draft's items of every row with an overlay (the same functions on the draft's
 *  values), so the canvas swaps the edited apartment's items each step; null before a check ended or for a malformed
 *  plan. `lines` is keyed by the row's id ("check" and the measure ids). */
export type EditOverlay = {
  seq: number | null;
  apartment: string;
  lines: Record<string, { title: string; value: number | boolean | null; words: string | null; mark: PerfOverlayMark; items: PerfOverlayItem[]; focus?: PerfFocus[]; issues: PerfIssue[] }>;
};
export type EditStateOverlayFields = { overlay?: EditOverlay | null };
