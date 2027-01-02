// What the studio agent sets up on the screen (the desk verb `ui`; server `stc_studio/uicmd.py`): the page's side of the
// one channel from the chat to the view. A turn that has ended carries cards `{type: "ui", id, commands}`; the page runs
// each card's commands once, with the functions its own controls call (ui/App.tsx wires them as `UiActions`), and shows
// each command as a quiet line under the reply (ui/UiLines.tsx): a check mark and the server's words, or "not done"
// with the reason when it could not run now. Nothing here changes the project.
//
// Exactly once: a card's `id` counts up per project. The highest id run is kept per project in this browser
// (localStorage, and in memory when that fails); a card is run only when its id is above it, and the id is kept before
// the commands run, so a reload, the next poll or a second tab never runs it again. The first time this browser sees a
// project's chat, the highest id there counts as run: old turns are never replayed.
//
// The closed list is the server's (`uicmd.COMMANDS`); the page reads a command again here and drops what it does not
// know. To add a command: its type in `UiCommand`, its reading in `commandOf`, its function in `UiActions` and its line
// in `RUN`. A later kind that changes the project is to come as a card the architect clicks; its click can call
// `runCommands` with the same actions.
//
// No React here: the reading, the bookkeeping, the planning of a zoom level, what the page says it shows (`screenOf`) and
// the order of a run (`runCommands`).
import type { PerfUnits } from "./contract";
import { oneValue, rangeScale } from "./perfRange";
import { textsIn } from "@spatialtimber/ui/lang";
import { CHAT } from "../texts/chat";

export const UI_VIEWS = ["plan", "3d", "variants"] as const;
export const UI_ZOOMS = ["fit", "apartments", "rooms", "furniture"] as const;
export const UI_PANELS = ["brief", "options", "performance", "chat"] as const;
/** The sections of the Design Brief a command may open, by the server's names (the page's `mix` is `programme`). */
export const UI_SECTIONS = ["building", "programme", "criteria", "strategies"] as const;
export const UI_LOOKS = ["tiles", "table"] as const;

export type UiView = (typeof UI_VIEWS)[number];
export type UiZoom = (typeof UI_ZOOMS)[number];
export type UiLevel = Exclude<UiZoom, "fit">;
export type UiPanel = (typeof UI_PANELS)[number];
export type UiSection = (typeof UI_SECTIONS)[number];
export type UiLook = (typeof UI_LOOKS)[number];

export type UiCommand = { words: string } & (
  | { do: "view"; to: UiView }
  | { do: "floor"; to: number | "all" }
  | { do: "zoom"; to: UiZoom }
  | { do: "select"; apartments: string[] }
  | { do: "select"; apartment: string; room: { key: string; name: string }; design: string | null }
  | { do: "select"; none: true }
  | { do: "panel"; panel: UiPanel; open: boolean; section?: UiSection }
  | { do: "performance"; measure: string | null; on: boolean; range?: [number, number]; name?: string }
  | { do: "options"; show: UiLook }
  /** a compliance table of the chat on the plan (ui/useComplyOverlay.ts): `rule` one checked rule, null all rules;
   *  `card` the table's id when the server knew it (else the newest of the conversation) */
  | { do: "analysis"; on: boolean; rule: string | null; card: number | null }
);
export type UiCard = { id: number; commands: UiCommand[] };

/** What a command did: done, or not done with the reason shown on its line. */
export type UiResult = { ok: true } | { ok: false; why: string };
export const DONE: UiResult = { ok: true };
export const notDone = (why: string): UiResult => ({ ok: false, why });

type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : null);
const str = (x: unknown): x is string => typeof x === "string" && x.length > 0;
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const among = <T extends string>(list: readonly T[], x: unknown): x is T => typeof x === "string" && (list as readonly string[]).includes(x);

/** One command as the server sends it, read again against the closed list; null for anything else. */
export function commandOf(raw: unknown): UiCommand | null {
  const c = obj(raw);
  if (!c || !str(c.words)) return null;
  const words = c.words;
  if (c.do === "view") return among(UI_VIEWS, c.to) ? { do: "view", to: c.to, words } : null;
  if (c.do === "floor") return c.to === "all" || (num(c.to) && Number.isInteger(c.to) && c.to >= 1) ? { do: "floor", to: c.to as number | "all", words } : null;
  if (c.do === "zoom") return among(UI_ZOOMS, c.to) ? { do: "zoom", to: c.to, words } : null;
  if (c.do === "select") {
    if (c.none === true) return { do: "select", none: true, words };
    const room = obj(c.room);
    if (str(c.apartment) && room && str(room.key)) return { do: "select", apartment: c.apartment, room: { key: room.key, name: str(room.name) ? room.name : room.key }, design: str(c.design) ? c.design : null, words };
    if (Array.isArray(c.apartments) && c.apartments.length > 0 && c.apartments.every(str)) return { do: "select", apartments: c.apartments as string[], words };
    return null;
  }
  if (c.do === "panel") {
    if (!among(UI_PANELS, c.panel) || typeof c.open !== "boolean") return null;
    return { do: "panel", panel: c.panel, open: c.open, ...(among(UI_SECTIONS, c.section) ? { section: c.section } : {}), words };
  }
  if (c.do === "performance") {
    if (typeof c.on !== "boolean" || !(c.measure === null || c.measure === undefined || str(c.measure))) return null;
    const r = Array.isArray(c.range) && c.range.length === 2 && num(c.range[0]) && num(c.range[1]) && c.range[0] <= c.range[1] ? ([c.range[0], c.range[1]] as [number, number]) : undefined;
    if (!str(c.measure) && (c.on || r)) return null;
    return { do: "performance", measure: str(c.measure) ? c.measure : null, on: c.on, ...(r ? { range: r } : {}), ...(str(c.name) ? { name: c.name } : {}), words };
  }
  if (c.do === "options") return among(UI_LOOKS, c.show) ? { do: "options", show: c.show, words } : null;
  if (c.do === "analysis") return typeof c.on === "boolean" ? { do: "analysis", on: c.on, rule: c.on && str(c.rule) ? c.rule : null, card: c.on && num(c.card) ? c.card : null, words } : null;
  return null;
}

/** A turn card of type `ui` as the page reads it: its id and the commands it knows (an unknown one is left out); null
 *  for anything else. */
export function uiCardOf(raw: unknown): UiCard | null {
  const c = obj(raw);
  if (!c || c.type !== "ui" || !num(c.id) || !Number.isInteger(c.id) || c.id < 1 || !Array.isArray(c.commands)) return null;
  return { id: c.id, commands: c.commands.map(commandOf).filter((x): x is UiCommand => !!x) };
}

// ── exactly once ───────────────────────────────────────────────────────────────────────────────────────────────────

/** What is kept per project: the highest card id run, and the commands that were not done (`"<card>:<index>"`: why). */
export type UiKept = { done: number; fails: Record<string, string> };
export type KeyStore = { getItem(k: string): string | null; setItem(k: string, v: string): void };
export const uiStoreKey = (folder: string): string => `spatialtimber.studio.ui.${folder}`;
/** The notes of the last cards are kept; older ones go. */
export const FAILS_KEPT = 80;

const memory = new Map<string, UiKept>();
const storeNow = (): KeyStore | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export function readKept(folder: string, store: KeyStore | null = storeNow()): UiKept | null {
  let kept: UiKept | null = null;
  try {
    const v = obj(JSON.parse(store?.getItem(uiStoreKey(folder)) ?? "null"));
    if (v && num(v.done)) {
      const fails: Record<string, string> = {};
      for (const [k, w] of Object.entries(obj(v.fails) ?? {})) if (typeof w === "string") fails[k] = w;
      kept = { done: v.done, fails };
    }
  } catch {
    kept = null;
  }
  const mem = memory.get(folder) ?? null;
  if (!kept) return mem;
  // this page's memory is never behind the store (the store may have failed to take a write)
  return mem && mem.done > kept.done ? mem : kept;
}

function writeKept(folder: string, kept: UiKept, store: KeyStore | null): void {
  memory.set(folder, kept);
  try {
    store?.setItem(uiStoreKey(folder), JSON.stringify(kept));
  } catch {
    /* private mode or a full store: this page's memory holds it */
  }
}

/** The cards to run now, of the cards under the chat's turns (`cards`, any order): those with an id above the highest
 *  one run. That id is kept before they run. The first time a project is seen in this browser nothing is run (what is
 *  there is old); a project whose ids start again (its folder made anew) is taken as seen for the first time. */
export function takeNew(folder: string, cards: readonly UiCard[], store: KeyStore | null = storeNow()): UiCard[] {
  const top = cards.reduce((m, c) => Math.max(m, c.id), 0);
  const kept = readKept(folder, store);
  if (!kept || (cards.length > 0 && top < kept.done)) {
    writeKept(folder, { done: top, fails: {} }, store);
    return [];
  }
  if (top <= kept.done) return [];
  const fresh = cards.filter((c) => c.id > kept.done).sort((a, b) => a.id - b.id);
  writeKept(folder, { ...kept, done: top }, store);
  return fresh;
}

const resultListeners = new Set<() => void>();
let resultsRev = 0;
/** Listen to results kept (the chat's lines read them); returns the way to stop. */
export function onUiResults(f: () => void): () => void {
  resultListeners.add(f);
  return () => {
    resultListeners.delete(f);
  };
}
export const uiResultsRev = (): number => resultsRev;

/** Keep what a card's commands did: only the ones not done are written, with their reason. */
export function keepResults(folder: string, card: number, results: readonly UiResult[], store: KeyStore | null = storeNow()): void {
  const kept = readKept(folder, store) ?? { done: card, fails: {} };
  const fails = { ...kept.fails };
  results.forEach((r, i) => {
    if (r.ok) delete fails[`${card}:${i}`];
    else fails[`${card}:${i}`] = r.why;
  });
  const keys = Object.keys(fails).sort((a, b) => Number(a.split(":")[0]) - Number(b.split(":")[0]));
  for (const k of keys.slice(0, Math.max(0, keys.length - FAILS_KEPT))) delete fails[k];
  writeKept(folder, { done: Math.max(kept.done, card), fails }, store);
  resultsRev++;
  for (const f of [...resultListeners]) f();
}

/** Why command `index` of card `card` was not done here, or null (done, or run elsewhere or before this browser). */
export function failOf(folder: string, card: number, index: number, store: KeyStore | null = storeNow()): string | null {
  return readKept(folder, store)?.fails[`${card}:${index}`] ?? null;
}

/** For the tests: this page's memory emptied. */
export function forgetUi(): void {
  memory.clear();
}

// ── the channel from the chat's poll to the page ───────────────────────────────────────────────────────────────────

type CardListener = (folder: string, cards: UiCard[]) => void;
const cardListeners = new Set<CardListener>();

/** The page listens for the cards to run (ui/App.tsx); returns the way to stop listening. */
export function onUiCards(f: CardListener): () => void {
  cardListeners.add(f);
  return () => {
    cardListeners.delete(f);
  };
}

/** The `ui` cards under the chat's turns now (every poll tells them): the new ones are handed to the page, once. While
 *  nobody listens nothing is taken, so a card is never marked run without a page to run it. */
export function uiCardsSeen(folder: string, cards: readonly UiCard[], store: KeyStore | null = storeNow()): void {
  if (!cardListeners.size) return;
  const fresh = takeNew(folder, cards, store);
  if (!fresh.length) return;
  for (const f of [...cardListeners]) {
    try {
      f(folder, fresh);
    } catch {
      /* a listener must not stop the others */
    }
  }
}

// ── running ─────────────────────────────────────────────────────────────────────────────────────────────────────────

type Cmd<K extends UiCommand["do"]> = Extract<UiCommand, { do: K }>;
/** What the page gives: one function per command, each calling what the page's own control calls. */
export type UiActions = {
  view(c: Cmd<"view">): UiResult | Promise<UiResult>;
  floor(c: Cmd<"floor">): UiResult | Promise<UiResult>;
  zoom(c: Cmd<"zoom">): UiResult | Promise<UiResult>;
  select(c: Cmd<"select">): UiResult | Promise<UiResult>;
  panel(c: Cmd<"panel">): UiResult | Promise<UiResult>;
  performance(c: Cmd<"performance">): UiResult | Promise<UiResult>;
  options(c: Cmd<"options">): UiResult | Promise<UiResult>;
  analysis(c: Cmd<"analysis">): UiResult | Promise<UiResult>;
};

const RUN: { [K in UiCommand["do"]]: (a: UiActions, c: Cmd<K>) => UiResult | Promise<UiResult> } = {
  view: (a, c) => a.view(c),
  floor: (a, c) => a.floor(c),
  zoom: (a, c) => a.zoom(c),
  select: (a, c) => a.select(c),
  panel: (a, c) => a.panel(c),
  performance: (a, c) => a.performance(c),
  options: (a, c) => a.options(c),
  analysis: (a, c) => a.analysis(c),
};

/** The commands run in their order, each with the page's actions of that moment (`actions()` is asked again for every
 *  command, and `settle` awaited between two, so a command sees what the one before it changed). A command that throws
 *  is not done, with the error's words; the ones after it still run. */
export async function runCommands(commands: readonly UiCommand[], actions: () => UiActions | null, settle: () => Promise<void> = async () => undefined): Promise<UiResult[]> {
  const out: UiResult[] = [];
  for (let i = 0; i < commands.length; i++) {
    const c = commands[i];
    if (i > 0) await settle();
    const a = actions();
    if (!a) {
      out.push(notDone(textsIn(CHAT).projectGone));
      continue;
    }
    try {
      out.push(await (RUN[c.do] as (a: UiActions, c: UiCommand) => UiResult | Promise<UiResult>)(a, c));
    } catch (e) {
      out.push(notDone(e instanceof Error ? e.message : String(e)));
    }
  }
  return out;
}

// ── planning ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The factor the zoom row's + and − would have to zoom by to stand in a level (1: the plan is in it already): the
 *  apartments' level a fifth under the rooms' threshold, the rooms' level midway between its two thresholds, the
 *  furniture's a quarter over its threshold. `ppm` px a metre now, `thr` the thresholds in px a metre
 *  (canvasNav `levelPxPerM`), `band` the share a level holds on past its threshold (canvasDraw `DETAIL_BAND`). */
export function levelFactor(level: UiLevel, ppm: number, thr: { rooms: number; furniture: number }, band = 0.08): number {
  if (!(ppm > 0) || !(thr.rooms > 0) || !(thr.furniture > thr.rooms)) return 1;
  if (level === "apartments") return ppm < thr.rooms * (1 - band) ? 1 : (thr.rooms * 0.8) / ppm;
  if (level === "furniture") return ppm >= thr.furniture * (1 + band) ? 1 : (thr.furniture * 1.25) / ppm;
  if (ppm >= thr.rooms * (1 + band) && ppm < thr.furniture * (1 - band)) return 1;
  return Math.sqrt(thr.rooms * thr.furniture) / ppm;
}

/** The page's brief section of a command's. */
export const briefSectionOf = (s: UiSection): "building" | "mix" | "criteria" | "strategies" => (s === "programme" ? "mix" : s);

// ── what the page says it shows (sent with every message, `context.ui`) ─────────────────────────────────────────────

/** A measure the Performance panel can show, for the agent: its id, its plain name and, once it has values, their span
 *  and what a value is. */
export type ScreenMeasure = { id: string; name: string; lo?: number; hi?: number; unit?: string };
export type Screen = {
  /** null while the page shows a view the studio agent does not open (the report) */
  view: UiView | null;
  floor: number | "all" | null;
  floors: number;
  zoom: UiLevel | null;
  panels: Record<UiPanel, boolean>;
  options: UiLook;
  measure: string | null;
  range: [number, number] | null;
  measures: ScreenMeasure[];
  /** the compliance table shown on the plan (its document, the one rule shown or null for all), or that none is */
  analysis?: { on: true; document: string; rule: string | null } | { on: false };
  /** for the change cards (studio/changeCommands.ts): the generated floor plans the Options panel lists (their number
   *  and the rank of the one in use, from 1), each step's state on the Run bar, and the interiors the Options panel
   *  lists for the one apartment selected */
  plans?: { count: number; in_use: number | null };
  steps?: Record<"floor" | "apartments" | "walls", string>;
  interiors?: { apartment: string; designs: { id: string; in_use: boolean }[] };
};

const round = (v: number): number => Math.round(v * 1000) / 1000;

/** The measures of an answer of the Performance panel the agent may show, as it reads them: the panel's named analyses
 *  (`names`, by id) that have values or draw on the plan, and the measure kept now (`kept`), whatever it is; the rows
 *  folded under "More measures" are left out, so the line stays short. Without an answer, `fallback` (the panel's
 *  analyses by name, without values). */
export function screenMeasures(
  rows: readonly { id: string; title: string; units?: PerfUnits | null; overlay?: boolean }[] | null | undefined,
  names: Readonly<Record<string, string>>,
  fallback: readonly string[] = [],
  kept: string | null = null,
): ScreenMeasure[] {
  if (!rows) return fallback.map((id) => ({ id, name: names[id] ?? id }));
  const out: ScreenMeasure[] = [];
  for (const r of rows) {
    if (!(names[r.id] || r.id === kept) || !((r.units && r.units.values.length) || r.overlay)) continue;
    const m: ScreenMeasure = { id: r.id, name: names[r.id] ?? r.title.replace(/[.\s]+$/, "") };
    const u = r.units;
    const s = u && u.values.length ? rangeScale(u) : null;
    const one = u && !s ? oneValue(u) : null;      // one value everywhere: the span is that value
    if (u && (s || one)) {
      m.lo = round(s ? Math.min(s.domain[0], s.domain[1]) : one!.lo);
      m.hi = round(s ? Math.max(s.domain[0], s.domain[1]) : one!.hi);
      m.unit = u.kind === "yesno" ? `0 is ${u.no ?? "no"}, 1 is ${u.yes ?? "yes"}` : u.percent ? "a share: 0.5 is 50 %" : u.value_unit || undefined;
    }
    out.push(m);
  }
  return out;
}

/** A range as it is sent: a handle at the ramp's end (Infinity) is the measure's own end. */
export function sentRange(r: readonly [number, number] | null, m: ScreenMeasure | undefined): [number, number] | null {
  if (!r) return null;
  const lo = Number.isFinite(r[0]) ? r[0] : m?.lo;
  const hi = Number.isFinite(r[1]) ? r[1] : m?.hi;
  return num(lo) && num(hi) ? [round(lo), round(hi)] : null;
}
