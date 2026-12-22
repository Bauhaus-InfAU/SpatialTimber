// What the studio agent offers to change in the project (the desk verb `change`; server `stc_studio/changecmd.py`): the
// page's side. Looking is free, changing is a click: a turn that has ended carries cards `{type: "change", id, do, ...,
// title, words, effect, state, outcome}`; nothing happens until Apply is pressed on one (ui/ChangeCards.tsx). The click
// runs here, on the page, with the functions the page's own controls call (ui/App.tsx wires them as `ChangeActions`:
// the Run button, the Programme's steppers, the Options panel's Apply, the step cards' settings, the Criteria's switches,
// L on the plan); the server only keeps the card and its state.
//
// Never twice: before a card runs the server is asked to start it (`change_card` act `start`), which it grants only for
// an open or failed card and only while the project still takes the change; after the run the page tells it what
// happened (`applied` or `failed`, one line). The state lives with the turn on the server, so a reload or a second tab
// shows it and cannot apply the card again.
//
// The closed list is the server's (`changecmd.COMMANDS`); the page reads a card again here and drops what it does not
// know. To add a change: its type in `ChangeCommand`, its reading in `changeCommandOf`, its function in `ChangeActions`
// and its line in `RUN`.
//
// No React here: the reading, the order of an Apply (`applyCards`), what a step setting becomes (`settingsAfter`), and
// the two small stores the cards read (why they wait, which ones are being applied).
import { COLLECT_MAX, SOURCES, TOLERANCE_MAX, TRIES_MAX } from "./pipeline";
import type { PipelineSettings, Source, StepId } from "./pipeline";
import { CHAT } from "../texts/chat";
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { said, saidError } from "../texts/server";
import { dot } from "../texts/performance";
import type { Code } from "../texts/server";

export const CHANGE_COMMANDS = ["run", "building", "floor_plan", "option", "step_setting", "criterion", "room_type", "mix_area", "lock"] as const;
/** The columns of the table Room types a `room_type` card sets (server `criteria_text.COLUMNS`). */
export const CELL_COLUMNS = ["count", "min_area", "min_width", "max_area", "allowed"] as const;
export const CHANGE_STEPS = ["floor", "apartments", "walls"] as const;
export const CHANGE_STOPS = ["floor", "apartments"] as const;
export const CHANGE_SETTING_STEPS = ["apartments", "walls"] as const;
export const CHANGE_STATES = ["open", "applying", "applied", "dismissed", "failed"] as const;
export const CHANGE_ACTS = ["start", "applied", "failed", "dismiss"] as const;

export type ChangeState = (typeof CHANGE_STATES)[number];
export type ChangeAct = (typeof CHANGE_ACTS)[number];
export type ChangeStop = (typeof CHANGE_STOPS)[number];

export type ChangeCommand =
  | { do: "run"; from: StepId }
  | { do: "run"; steps: "due"; stop_after?: ChangeStop }
  | { do: "building"; storeys?: number; per_core?: number; corridor?: number; mix?: { name: string; share: number }[] }
  | { do: "floor_plan"; rank: number }
  | { do: "floor_plan"; id: string; kind: "subdivision" | "option" }
  | { do: "option"; apartment: string; design: string }
  | { do: "step_setting"; step: "apartments"; sources?: Partial<Record<Source, boolean>>; tries?: number; collect?: number; redo_unlocked?: boolean }
  | { do: "step_setting"; step: "walls"; tolerance: number }
  | { do: "criterion"; id: string; on: boolean; add?: boolean }
  | { do: "criterion"; id: string; value: string; index: number; add?: boolean }
  | { do: "room_type"; row: string; column: (typeof CELL_COLUMNS)[number]; apartment: string; value: string }
  | { do: "mix_area"; type: string; min: number; target: number; max: number }
  | { do: "lock"; apartments: string[]; locked: boolean };

/** What a change of the criteria means for the design (server `comply.count`): the line a card shows, and the numbers
 *  behind it. Counted by the studio's checks on the stored facts; a number that could not be counted is null and the
 *  line says so. */
export type ChangeCount = { words: string;
  /** the codes of `words`, sentence by sentence (the server's `words_codes`; a server before them: absent) */
  wordsCodes?: readonly Code[] | null; interiors: number | null; before: number | null; after: number | null; unknown: number; archive: { complies: number; interiors: number } | null };
/** The rule of a document a criteria card comes from: the document's name, the rule's number or passage, the rule in a
 *  few words. */
export type ChangeSource = { document: string; rule: string | null; words: string;
  /** the codes of `words`, part by part, where it is a rule of a regulation the studio holds (else empty or absent) */
  wordsCodes?: readonly Code[] | null };

/** A card as the chat shows it: its three lines, its state and, once it was pressed, what happened. A criteria card
 *  also carries the criterion's `name`, `before` and `after` (on, off, or the number with its unit), its `source`, the
 *  `count` and the `group` it stands in (the id of a `ChangeGroup` of its turn). */
export type ChangeCard = {
  id: number;
  title: string;
  words: string;
  effect: string;
  state: ChangeState;
  outcome: string | null;
  /** the outcome in German, when the page that pressed the card said one (the server's `outcome_de`) */
  outcomeDe?: string;
  /** the codes of the studio's own words on the card, read by the server from the words (`changewords.beside`), so a
   *  card stored earlier has them too; `words` and `effect` sentence by sentence (a server before them: absent) */
  codes?: { name?: Code; before?: Code; after?: Code; title?: Code; outcome?: Code; words?: readonly Code[]; effect?: readonly Code[] };
  command: ChangeCommand;
  name?: string;
  before?: string;
  after?: string;
  source?: ChangeSource;
  count?: ChangeCount;
  group?: number;
};
/** The criteria cards of one document under one heading: its title (the document), its cards' ids in their order, and
 *  the count of all of them together. `kind` "mix": the cards of the apartment mix's areas of one document (no count).
 *  `verified`: the rules are the studio's own checked reading of a document it holds, not the agent's. */
export type ChangeGroup = { id: number; title: string; cards: number[]; count: ChangeCount | null; kind: "criteria" | "mix"; verified: boolean };

/** What a pressed card did: applied with one line of what happened, or not, with the reason. */
/** `words`: the line in English (kept with the card, read by the agent); `de`: the same in German, for a German page. */
export type ChangeResult = { ok: true; words: string; de?: string } | { ok: false; why: string; de?: string };
export const applied = (words: string, de?: string): ChangeResult => (de && de !== words ? { ok: true, words, de } : { ok: true, words });
/** A card's outcome line in the language shown: by its code, else the German the page kept beside it, else the English. */
export const outcomeShown = (card: Pick<ChangeCard, "outcome" | "outcomeDe" | "codes">, l: Lang = getLang()): string | null => {
  if (l === "en" || !card.outcome) return card.outcome;
  const byCode = said(card.outcome, card.codes?.outcome, l);
  return dot(byCode !== card.outcome ? byCode : card.outcomeDe ?? card.outcome, l);
};
/** The studio's own words of a card in the language shown, by the codes the server sent beside them; a number keeps its
 *  words and gets the decimal comma. English: every word as the server sent it. */
export const cardSaid = (card: Pick<ChangeCard, "codes">, key: "name" | "before" | "after" | "title", text: string, l: Lang = getLang()): string => dot(said(text, card.codes?.[key], l), l);
/** The same for what a card does and what it sets off: whole sentences, one after the other. */
export const cardSentences = (card: Pick<ChangeCard, "codes">, key: "words" | "effect", text: string, l: Lang = getLang()): string => dot(said(text, card.codes?.[key], l, " "), l);
/** The count of a card or of a group in the language shown. */
export const countSaid = (c: Pick<ChangeCount, "words" | "wordsCodes">, l: Lang = getLang()): string => said(c.words, c.wordsCodes ?? undefined, l, " ");
export const notApplied = (why: string, de?: string): ChangeResult => (de && de !== why ? { ok: false, why, de } : { ok: false, why });
/** Why a card did not apply, in the language shown. */
const whyShown = (r: { why: string; de?: string }): string => (getLang() === "de" && r.de ? r.de : r.why);

type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : null);
const str = (x: unknown): x is string => typeof x === "string" && x.length > 0;
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const whole = (x: unknown, lo: number, hi: number): x is number => num(x) && Number.isInteger(x) && x >= lo && x <= hi;
const among = <T extends string>(list: readonly T[], x: unknown): x is T => typeof x === "string" && (list as readonly string[]).includes(x);

/** One change as the server sends it, read again against the closed list; null for anything else. */
export function changeCommandOf(raw: unknown): ChangeCommand | null {
  const c = obj(raw);
  if (!c) return null;
  if (c.do === "run") {
    if (among(CHANGE_STEPS, c.from)) return c.steps === undefined && c.stop_after === undefined ? { do: "run", from: c.from } : null;
    if (c.steps !== "due" || c.from !== undefined) return null;
    if (c.stop_after === undefined || c.stop_after === null) return { do: "run", steps: "due" };
    return among(CHANGE_STOPS, c.stop_after) ? { do: "run", steps: "due", stop_after: c.stop_after } : null;
  }
  if (c.do === "building") {
    const out: Extract<ChangeCommand, { do: "building" }> = { do: "building" };
    if (c.storeys !== undefined) {
      if (!whole(c.storeys, 1, 200)) return null;
      out.storeys = c.storeys;
    }
    if (c.per_core !== undefined) {
      if (!whole(c.per_core, 1, 100)) return null;
      out.per_core = c.per_core;
    }
    if (c.corridor !== undefined) {
      if (!num(c.corridor) || c.corridor <= 0) return null;
      out.corridor = c.corridor;
    }
    if (c.mix !== undefined) {
      if (!Array.isArray(c.mix) || !c.mix.length) return null;
      const mix: { name: string; share: number }[] = [];
      for (const m of c.mix.map(obj)) {
        if (!m || !str(m.name) || !num(m.share) || m.share < 0 || m.share > 100) return null;
        mix.push({ name: m.name, share: m.share });
      }
      out.mix = mix;
    }
    return Object.keys(out).length > 1 ? out : null;
  }
  if (c.do === "floor_plan") {
    if (c.rank !== undefined) return whole(c.rank, 1, 100000) && c.id === undefined ? { do: "floor_plan", rank: c.rank } : null;
    return str(c.id) && (c.kind === "subdivision" || c.kind === "option") ? { do: "floor_plan", id: c.id, kind: c.kind } : null;
  }
  if (c.do === "option") return str(c.apartment) && str(c.design) ? { do: "option", apartment: c.apartment, design: c.design } : null;
  if (c.do === "step_setting") {
    if (c.step === "walls") return whole(c.tolerance, 0, TOLERANCE_MAX) ? { do: "step_setting", step: "walls", tolerance: c.tolerance } : null;
    if (c.step !== "apartments") return null;
    const out: Extract<ChangeCommand, { do: "step_setting"; step: "apartments" }> = { do: "step_setting", step: "apartments" };
    if (c.sources !== undefined) {
      const s = obj(c.sources);
      if (!s || !Object.keys(s).length || !Object.entries(s).every(([k, v]) => among(SOURCES, k) && typeof v === "boolean")) return null;
      out.sources = s as Partial<Record<Source, boolean>>;
    }
    if (c.tries !== undefined) {
      if (!whole(c.tries, 1, TRIES_MAX)) return null;
      out.tries = c.tries;
    }
    if (c.collect !== undefined) {
      if (!whole(c.collect, 1, COLLECT_MAX)) return null;
      out.collect = c.collect;
    }
    if (c.redo_unlocked !== undefined) {
      if (typeof c.redo_unlocked !== "boolean") return null;
      out.redo_unlocked = c.redo_unlocked;
    }
    return Object.keys(out).length > 2 ? out : null;
  }
  if (c.do === "criterion") {
    if (!str(c.id)) return null;
    const add = c.add === true ? { add: true } : {};
    if (typeof c.on === "boolean") return c.value === undefined ? { do: "criterion", id: c.id, on: c.on, ...add } : null;
    return str(c.value) && whole(c.index, 0, 100) ? { do: "criterion", id: c.id, value: c.value, index: c.index, ...add } : null;
  }
  if (c.do === "room_type") {
    return str(c.row) && among(CELL_COLUMNS, c.column) && str(c.apartment) && str(c.value) ? { do: "room_type", row: c.row, column: c.column, apartment: c.apartment, value: c.value } : null;
  }
  if (c.do === "mix_area") {
    const ok = str(c.type) && whole(c.min, 1, 10000) && whole(c.target, 1, 10000) && whole(c.max, 1, 10000) && c.min <= c.target && c.target <= c.max;
    return ok ? { do: "mix_area", type: c.type as string, min: c.min as number, target: c.target as number, max: c.max as number } : null;
  }
  if (c.do === "lock") {
    if (typeof c.locked !== "boolean" || !Array.isArray(c.apartments) || !c.apartments.length || !c.apartments.every(str)) return null;
    return { do: "lock", apartments: c.apartments as string[], locked: c.locked };
  }
  return null;
}

/** A turn card of type `change` as the page reads it; null for anything else, and for a change the page does not know
 *  (an older page on a newer server: the card is left out, never run half). */
export function changeCardOf(raw: unknown): ChangeCard | null {
  const c = obj(raw);
  if (!c || c.type !== "change" || !whole(c.id, 1, Number.MAX_SAFE_INTEGER) || !str(c.title) || !str(c.words) || !str(c.effect)) return null;
  const command = changeCommandOf(c.command);
  if (!command) return null;
  const out: ChangeCard = { id: c.id, title: c.title, words: c.words, effect: c.effect, state: among(CHANGE_STATES, c.state) ? c.state : "open", outcome: str(c.outcome) ? c.outcome : null, command };
  if (str(c.outcome_de)) out.outcomeDe = c.outcome_de;
  const codes: NonNullable<ChangeCard["codes"]> = {};
  for (const k of ["name", "before", "after", "title", "outcome"] as const) if (obj(c[`${k}_code`])) codes[k] = c[`${k}_code`] as Code;
  for (const k of ["words", "effect"] as const) if (Array.isArray(c[`${k}_codes`])) codes[k] = c[`${k}_codes`] as Code[];
  if (Object.keys(codes).length) out.codes = codes;
  if (command.do !== "criterion" && command.do !== "room_type" && command.do !== "mix_area") return out;
  if (str(c.name)) out.name = c.name;
  if (str(c.before) && str(c.after)) {
    out.before = c.before;
    out.after = c.after;
  }
  const s = obj(c.source);
  if (s && str(s.document) && str(s.words)) out.source = { document: s.document, rule: str(s.rule) ? s.rule : null, words: s.words, ...(Array.isArray(s.words_codes) ? { wordsCodes: s.words_codes as Code[] } : {}) };
  const count = changeCountOf(c.count);
  if (count) out.count = count;
  if (whole(c.group, 1, Number.MAX_SAFE_INTEGER)) out.group = c.group;
  return out;
}

/** The count of a criteria card or of a group as the server sends it; null without its line. */
export function changeCountOf(raw: unknown): ChangeCount | null {
  const c = obj(raw);
  if (!c || !str(c.words)) return null;
  const n = (x: unknown): number | null => (whole(x, 0, Number.MAX_SAFE_INTEGER) ? x : null);
  const a = obj(c.archive);
  const archive = a && n(a.complies) !== null && n(a.interiors) !== null ? { complies: n(a.complies)!, interiors: n(a.interiors)! } : null;
  return { words: c.words, ...(Array.isArray(c.words_codes) ? { wordsCodes: c.words_codes as Code[] } : {}), interiors: n(c.interiors), before: n(c.before), after: n(c.after), unknown: n(c.unknown) ?? 0, archive };
}

/** A turn card of type `change_group`: the heading over the criteria cards of one document; null for anything else. */
export function changeGroupOf(raw: unknown): ChangeGroup | null {
  const c = obj(raw);
  if (!c || c.type !== "change_group" || !whole(c.id, 1, Number.MAX_SAFE_INTEGER) || !str(c.title) || !Array.isArray(c.cards)) return null;
  const cards = c.cards.filter((x): x is number => whole(x, 1, Number.MAX_SAFE_INTEGER));
  return cards.length ? { id: c.id, title: c.title, cards, count: changeCountOf(c.count), kind: c.kind === "mix" ? "mix" : "criteria", verified: c.verified === true } : null;
}

/** "rule 3.2" for a rule given by its number, the passage as it was written otherwise ("Section 4"). */
export const ruleWords = (rule: string): string => (/^[0-9]/.test(rule) ? `rule ${rule}` : rule);

/** A card that can still be pressed: open, or failed (Try again). */
export const canApply = (c: Pick<ChangeCard, "state">): boolean => c.state === "open" || c.state === "failed";

// ── running ─────────────────────────────────────────────────────────────────────────────────────────────────────────

type Cmd<K extends ChangeCommand["do"]> = Extract<ChangeCommand, { do: K }>;
type R = ChangeResult | Promise<ChangeResult>;
/** What the page gives: one function per change, each calling what the page's own control calls. */
export type ChangeActions = {
  run(c: Cmd<"run">): R;
  building(c: Cmd<"building">): R;
  floor_plan(c: Cmd<"floor_plan">): R;
  option(c: Cmd<"option">): R;
  step_setting(c: Cmd<"step_setting">): R;
  criterion(c: Cmd<"criterion">): R;
  room_type(c: Cmd<"room_type">): R;
  mix_area(c: Cmd<"mix_area">): R;
  lock(c: Cmd<"lock">): R;
};

const RUN: { [K in ChangeCommand["do"]]: (a: ChangeActions, c: Cmd<K>) => R } = {
  run: (a, c) => a.run(c),
  building: (a, c) => a.building(c),
  floor_plan: (a, c) => a.floor_plan(c),
  option: (a, c) => a.option(c),
  step_setting: (a, c) => a.step_setting(c),
  criterion: (a, c) => a.criterion(c),
  room_type: (a, c) => a.room_type(c),
  mix_area: (a, c) => a.mix_area(c),
  lock: (a, c) => a.lock(c),
};

/** One change run with the page's actions of this moment; a function that throws did not apply, with the error's words. */
export async function runChange(c: ChangeCommand, actions: ChangeActions | null): Promise<ChangeResult> {
  if (!actions) return notApplied(textsIn(CHAT).projectGone);
  try {
    return await (RUN[c.do] as (a: ChangeActions, c: ChangeCommand) => R)(actions, c);
  } catch (e) {
    return notApplied(e instanceof Error ? e.message : String(e));
  }
}

/** What the page's side of a project gives the cards: why they wait now (a run is going, the agent is answering), or
 *  null; and the way to run one change. Set by ui/App.tsx for the project it shows. */
export type ChangeHost = { folder: string; wait: string | null; run: (c: ChangeCommand) => Promise<ChangeResult> };

let host: ChangeHost | null = null;
let hostRev = 0;
const hostListeners = new Set<() => void>();
const busy = new Set<string>();
const tell = (): void => {
  hostRev++;
  for (const f of [...hostListeners]) f();
};
/** The page says what it gives now (every render; listeners are told only when the folder or the reason changes). */
export function setChangeHost(h: ChangeHost | null): void {
  const same = host?.folder === h?.folder && host?.wait === h?.wait;
  host = h;
  if (!same) tell();
}
export function onChangeHost(f: () => void): () => void {
  hostListeners.add(f);
  return () => {
    hostListeners.delete(f);
  };
}
export const changeHostRev = (): number => hostRev;
/** Why the cards of `folder` cannot be pressed now, or null. */
export function changeWait(folder: string | null): string | null {
  if (!host || !folder || host.folder !== folder) return textsIn(CHAT).projectNotHere;
  return host.wait;
}
/** Whether card `id` of `folder` is being applied by this page now. */
export const changeBusy = (folder: string | null, id: number): boolean => busy.has(`${folder}|${id}`);
export const anyChangeBusy = (folder: string | null): boolean => [...busy].some((k) => k.startsWith(`${folder}|`));

/** What an Apply needs from outside: the server's word (`change_card`), the page's side (`host`), a pause between two
 *  cards (the page draws and stores what the first changed), and the chat read again. */
export type ApplyDeps = {
  act: (folder: string, id: number, act: ChangeAct, words?: string, wordsDe?: string) => Promise<{ started?: boolean }>;
  host?: () => ChangeHost | null;
  settle?: () => Promise<void>;
  changed?: () => void | Promise<void>;
};

/** Apply the cards in their order, stopping at the first that does not apply (Apply on one card: a list of one; Apply
 *  all: the open ones). Each card: the server is asked to start it (refused for a card applied already, and when the
 *  project no longer takes the change: the server then marks it failed), the page runs it, the server is told what
 *  happened. Returns how many were applied and why it stopped (null: every card was applied). */
export async function applyCards(folder: string, cards: readonly ChangeCard[], deps: ApplyDeps): Promise<{ applied: number; stopped: string | null }> {
  const hostNow = deps.host ?? (() => host);
  let n = 0;
  for (const card of cards) {
    if (!canApply(card)) continue;
    const h = hostNow();
    if (!h || h.folder !== folder) return { applied: n, stopped: textsIn(CHAT).projectNotHere };
    if (h.wait) return { applied: n, stopped: h.wait };
    const key = `${folder}|${card.id}`;
    if (busy.has(key)) continue;
    busy.add(key);
    tell();
    let stopped: string | null = null;
    try {
      const start = await deps.act(folder, card.id, "start");
      if (start.started === false) stopped = textsIn(CHAT).projectRefuses;
      else {
        const hh = hostNow();
        const r = hh && hh.folder === folder ? await hh.run(card.command).catch((e) => notApplied(e instanceof Error ? e.message : String(e))) : notApplied(textsIn(CHAT).projectGone);
        try {
          await deps.act(folder, card.id, r.ok ? "applied" : "failed", r.ok ? r.words : r.why, r.de);
        } catch {
          /* the server keeps it as applying; it reads as failed after a while and can be looked at again */
        }
        if (!r.ok) stopped = whyShown(r);
      }
    } catch (e) {
      stopped = saidError(e);
    } finally {
      busy.delete(key);
      tell();
    }
    await deps.changed?.();
    if (stopped) return { applied: n, stopped };
    n++;
    await deps.settle?.();
  }
  return { applied: n, stopped: null };
}

/** For the tests: the stores emptied. */
export function forgetChanges(): void {
  host = null;
  busy.clear();
  tell();
}

// ── what a change becomes ───────────────────────────────────────────────────────────────────────────────────────────

/** The steps' settings after a `step_setting` card (what the step card's own control would set), or the reason it
 *  cannot be set. */
export function settingsAfter(now: PipelineSettings, c: Cmd<"step_setting">): PipelineSettings | string {
  if (c.step === "walls") return { ...now, walls: { ...now.walls, tolerance: c.tolerance } };
  const ap = { ...now.apartments, generator: { ...now.apartments.generator } };
  if (c.sources) {
    const on = SOURCES.filter((s) => c.sources![s] ?? ap.sources.includes(s));
    if (!on.length) return textsIn(CHAT).oneSourceStays;
    ap.sources = on;
  }
  if (c.tries !== undefined) ap.generator.tries = c.tries;
  if (c.collect !== undefined) ap.generator.collect = c.collect;
  if (c.redo_unlocked !== undefined) ap.place = c.redo_unlocked ? "unlocked" : "missing";
  return { ...now, apartments: ap };
}

/** The apartments a `lock` card still has to change (those not in the wanted state already), by the plan's marks. */
export function lockTargets(apts: readonly string[], locked: boolean, marks: Readonly<Record<string, { locked?: boolean } | undefined>>): string[] {
  return apts.filter((a) => !!marks[a]?.locked !== locked);
}

/** "F1-02", "F1-02 and F1-03", "F1-02, F1-03 and F1-04". */
export const listWords = (xs: readonly string[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
