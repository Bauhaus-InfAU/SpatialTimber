// The server's answers read into the page's shapes (contract.ts). The server parts (WP1, WP2) answer in a few places in
// a form of their own; the page reads both, so neither side has to move:
// - chat_state: a turn's `cards` are `{type: "job" | "options", id, ...}` (the page reads job ids and card ids from
//   them); every card is under `options` (or `cards`); a choice is `{key, ...}` (or the key); an option's picture is
//   `picture_url`, a job card's picture `{job, path}` under the job's result/;
// - designs: `accepted` is `{proposal, at, outline_key, ...}` (or the id); proposals carry `accepted`;
// - job_sheet: a plan's `picture` is `{job, path}`, report pictures are paths under result/, the option card is
//   `result.options`, comments carry their `anchor`, the brief as used is `[{file, lines: [{id, ticked, text,
//   differs}]}]`, the report may be null, `details` are keyed by the whole proposal id.
import type { FileId } from "../brief/model";
import { anchorPlace } from "./anchor";
import type { ArchiveCard } from "./archive";
import type { AptDesigns, ChatState, JobSheet, OptionCard, PartCard, Turn } from "./contract";
import { designsMap } from "./contract";
import { settingsCardOf } from "./settings";
import { uiCardOf } from "./uiCommands";
import { changeCardOf, changeGroupOf } from "./changeCommands";
import type { ChangeCard, ChangeGroup } from "./changeCommands";
import { complianceOf } from "./compliance";
import type { Code } from "../texts/server";
import type { ComplianceCard } from "./compliance";
import type { UiCard } from "./uiCommands";
import type { SettingsCard } from "./settings";
import { cardPictureUrl, jobPictureUrl } from "./urls";

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** A picture reference as a URL: a URL as it is, `{job, path}` under a job's result/, a path under `job`'s result/. */
export function pictureUrl(folder: string, v: unknown, job?: string | null): string | null {
  if (typeof v === "string") {
    if (v.startsWith("/") || v.startsWith("data:")) return v;
    return job ? jobPictureUrl(folder, job, v) : null;
  }
  const o = obj(v);
  if (o && str(o.job) && str(o.path)) return jobPictureUrl(folder, o.job as string, o.path as string);
  return null;
}

/** The codes beside a sentence of a card (texts/server.ts `said`), or nothing. */
const codeOf = (x: unknown): readonly Code[] | undefined => (Array.isArray(x) && x.length ? (x as Code[]) : undefined);

export function normCard(raw: unknown, folder: string): OptionCard | null {
  const c = obj(raw);
  if (!c) return null;
  const id = str(c.id) ?? str(c.card);
  if (!id) return null;
  const chosenRaw = c.chosen;
  const chosen = typeof chosenRaw === "string" ? chosenRaw : str(obj(chosenRaw)?.key) ?? null;
  const job = str(c.job);
  const options = (Array.isArray(c.options) ? c.options : []).map((x) => {
    const o = obj(x) ?? {};
    const key = String(o.key ?? "");
    const picture = str(o.picture_url) ?? pictureUrl(folder, o.picture, job) ?? (o.picture === true ? cardPictureUrl(folder, id, key) : null);
    return { key, title: String(o.title ?? key), text: str(o.text), picture, title_code: codeOf(o.title_code), text_code: codeOf(o.text_code) };
  });
  return {
    id,
    question: String(c.question ?? ""),
    question_code: codeOf(c.question_code),
    options,
    about: (obj(c.about) as OptionCard["about"]) ?? null,
    job,
    turn: typeof c.turn === "number" ? c.turn : null,
    at: str(c.at),
    chosen,
  };
}

/** A card of a part of the studio as the server answers it (`part_card`), checked: null without an id or a part. */
export function partCardOf(raw: unknown): PartCard | null {
  const c = obj(raw);
  if (!c || !str(c.id) || !str(c.part)) return null;
  const actions = (Array.isArray(c.actions) ? c.actions : [])
    .map(obj)
    .filter((a): a is Raw => !!a && !!str(a.key))
    .map((a) => ({ key: String(a.key), label: str(a.label) ?? String(a.key) }));
  const st = c.state === "done" || c.state === "dismissed" ? c.state : "open";
  const acted = obj(c.acted);
  return {
    id: String(c.id),
    type: "part",
    part: String(c.part),
    turn: typeof c.turn === "number" ? c.turn : null,
    title: str(c.title) ?? String(c.part),
    text: str(c.text) ?? "",
    actions,
    state: st,
    picture_url: str(c.picture_url),
    created: str(c.created),
    acted: acted ? { action: String(acted.action ?? ""), label: str(acted.label) ?? String(acted.action ?? ""), at: String(acted.at ?? ""), words: str(acted.words) } : null,
    problem: str(c.problem),
  };
}

/** chat_state as the page reads it: turns with their job ids and card ids, every option card. */
export function normChat(raw: unknown, folder: string): ChatState {
  const c = obj(raw) ?? {};
  const cardList = (Array.isArray(c.cards) ? c.cards : Array.isArray(c.options) ? c.options : []).map((x) => normCard(x, folder)).filter((x): x is OptionCard => !!x);
  const byId = new Map(cardList.map((x) => [x.id, x]));
  const turns: Turn[] = (Array.isArray(c.turns) ? c.turns : []).map((x) => {
    const t = (obj(x) ?? {}) as Raw;
    const refs = Array.isArray(t.cards) ? t.cards : [];
    const jobs = Array.isArray(t.jobs) ? (t.jobs as string[]) : refs.map(obj).filter((r) => r?.type === "job").map((r) => String(r!.id));
    const cards: string[] = [];
    for (const r of refs) {
      if (typeof r === "string") cards.push(r);
      else if (obj(r)?.type === "options") {
        const id = String(obj(r)!.id);
        cards.push(id);
        // a card a turn carries but the list misses (an older server)
        if (!byId.has(id)) {
          const k = normCard(obj(r)!.card, folder);
          if (k) {
            byId.set(id, k);
            cardList.push(k);
          }
        }
      }
    }
    const answers = refs.map(obj).filter((r) => r?.type === "answer").map((r) => String(r!.id));
    const archive = refs.map(obj).filter((r) => r?.type === "archive" && obj(r.archive)).map((r) => r!.archive as unknown as ArchiveCard);
    const research = refs.map(obj).filter((r) => r?.type === "research").map((r) => ({ id: String(r!.id), title: str(r!.title) ?? undefined }));
    const settings = refs.map(obj).filter((r) => r?.type === "settings").map((r) => settingsCardOf(r)).filter((x): x is SettingsCard => !!x);
    const parts = refs.map(obj).filter((r) => r?.type === "part" && obj(r.part_card)).map((r) => partCardOf(r!.part_card)).filter((x): x is PartCard => !!x);
    const windows = refs.map(obj).filter((r) => r?.type === "windows").map((r) => ({ id: str(r!.id), words: str(r!.words) ?? "" }));
    const ui = refs.map(uiCardOf).filter((c): c is UiCard => !!c);
    const changeCards = refs.map(changeCardOf).filter((c): c is ChangeCard => !!c);
    const changeGroups = refs.map(changeGroupOf).filter((c): c is ChangeGroup => !!c);
    const compliance = refs.map(complianceOf).filter((c): c is ComplianceCard => !!c);
    return {
      ...(t as unknown as Turn),
      auto: !!t.auto,
      jobs,
      cards,
      answers,
      archive,
      research,
      settings,
      parts,
      ...(windows.length ? { windows } : {}),
      ...(ui.length ? { ui } : {}),
      ...(changeCards.length ? { changeCards } : {}),
      ...(changeGroups.length ? { changeGroups } : {}),
      ...(compliance.length ? { compliance } : {}),
    };
  });
  const live = obj(c.live) as ChatState["live"];
  const rev = typeof c.settings_rev === "number" && Number.isInteger(c.settings_rev) ? c.settings_rev : null;
  return { running: !!c.running, live: live ?? null, turns, cards: cardList, session: str(c.session), error: str(obj(c.agent)?.error), settings_rev: rev };
}

/** The designs answer as a map apartment -> state, `accepted` as the proposal id. */
export function normDesigns(raw: unknown): Record<string, AptDesigns> {
  const m = designsMap(raw as never);
  const out: Record<string, AptDesigns> = {};
  for (const [apt, v] of Object.entries(m)) {
    const d = (obj(v) ?? {}) as Raw;
    const acc = typeof d.accepted === "string" ? d.accepted : str(obj(d.accepted)?.proposal);
    const ao = obj(d.accepted);
    out[apt] = {
      ...(d as unknown as AptDesigns),
      accepted: acc ?? null,
      accepted_source: (obj(ao?.source) as AptDesigns["accepted_source"]) ?? null,
    };
  }
  return out;
}

/** "J12/F2-03/A" -> 12 */
const jobNumber = (id: string) => Number((/^J(\d+)/.exec(id) ?? [])[1] ?? 0);

/** Proposals the architect has not looked at yet: not accepted, and newer than the accepted design (none accepted: all). */
export function waitingProposals(d: AptDesigns | undefined): string[] {
  if (!d) return [];
  const acc = d.accepted ? jobNumber(d.accepted) : 0;
  return (d.proposals ?? [])
    .filter((p) => p.id !== d.accepted && !(p as { accepted?: boolean }).accepted && jobNumber(p.id) > acc)
    .map((p) => p.id);
}

/** job_sheet as the page reads it. */
export function normSheet(raw: unknown, folder: string): JobSheet {
  const s = (obj(raw) ?? {}) as Raw;
  const head = (obj(s.head) ?? {}) as Raw;
  const jid = String(head.id ?? "");
  const result = (obj(s.result) ?? {}) as Raw;
  const inputs = (obj(s.inputs) ?? {}) as Raw;
  const plans = (Array.isArray(result.plans) ? result.plans : []).map((x) => {
    const p = (obj(x) ?? {}) as Raw;
    return { ...p, picture: pictureUrl(folder, p.picture, str(p.job) ?? jid) } as unknown as NonNullable<JobSheet["result"]["plans"]>[number];
  });
  const reviewer = obj(head.reviewer);
  const comments = (Array.isArray(inputs.comments) ? inputs.comments : []).map((x) => {
    const c = (obj(x) ?? {}) as Raw;
    const anchor = obj(c.anchor);
    return { id: String(c.id ?? ""), text: String(c.text ?? ""), place: str(c.place) ?? (anchor ? anchorPlace(anchor as never) : null) };
  });
  let brief: JobSheet["inputs"]["brief"] = null;
  if (Array.isArray(inputs.brief)) {
    brief = {
      rows: inputs.brief.map((f) => {
        const o = (obj(f) ?? {}) as Raw;
        return {
          file: String(o.file) as FileId,
          lines: (Array.isArray(o.lines) ? o.lines : []).map((l) => {
            const r = (obj(l) ?? {}) as Raw;
            return { id: str(r.id), ticked: !!r.ticked, text: String(r.text ?? ""), differs: !!r.differs };
          }),
        };
      }),
    };
  } else if (obj(inputs.brief)) brief = inputs.brief as JobSheet["inputs"]["brief"];
  const details: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj(s.details) ?? {})) {
    details[k] = v;
    const short = k.split("/").length === 3 ? k.split("/").slice(1).join("/") : null;
    if (short) details[short] = v;
  }
  return {
    head: { ...(head as unknown as JobSheet["head"]), reviewer: reviewer && reviewer.name ? (reviewer as unknown as JobSheet["head"]["reviewer"]) : null },
    result: {
      ...(result as unknown as JobSheet["result"]),
      plans,
      lines: Array.isArray(result.lines) ? (result.lines as JobSheet["result"]["lines"]) : [],
      pictures: (Array.isArray(result.pictures) ? result.pictures : []).map((p) => pictureUrl(folder, p, jid)).filter((x): x is string => !!x),
      card: normCard(result.card ?? result.options, folder),
    },
    inputs: { ...(inputs as unknown as JobSheet["inputs"]), summary: String(inputs.summary ?? ""), comments, brief },
    report: (obj(s.report) as JobSheet["report"]) ?? {},
    details: details as JobSheet["details"],
  };
}
