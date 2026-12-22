// The design in use judged against the rules of a document (the desk verb `comply`; server `stc_studio/comply.py`): the
// page's side. A turn that has ended carries a card `{type: "compliance", id, document, rules, apartments, all}`: per
// rule the criterion it was mapped to, the number it was checked at, how many interiors in use pass and fail, and the
// failing apartments with their rooms and the number the check measured. The studio's own checks made every number; a
// rule without a check is listed as such and never counted as met.
//
// No React here: the reading, the summary line, and the failing rooms as one flat list (what a drawing on the plan
// needs: apartment, the interior's id, the room's letter in that interior, the measured number and its limit).
import { textsIn } from "@spatialtimber/ui/lang";
import { CHAT } from "../texts/chat";
import { roomFull } from "../texts/canvas";
import { oneInterior } from "../texts/comply";
import { dot } from "../texts/performance";
import { said } from "../texts/server";
import { nameSaid, titleSaid } from "../texts/titles";
import type { Code } from "../texts/server";

/** A room a failed rule names: the room's letter in the interior's plan, its name, and the check's numbers when it
 *  gives them. */
export type ComplianceRoom = { room: string; name: string | null; measured: number | null; limit: number | null; unit: string | null; words: string | null };
/** An apartment that fails a rule: its interior in use, the check's words (`wordsCodes`: their codes, part by part,
 *  as the server sends them beside the words; absent on a table of a server before them), the rooms it names. */
export type ComplianceFail = { apartment: string; design: string | null; floor: number | null; words: string | null; wordsCodes?: readonly Code[] | null; rooms: ComplianceRoom[]; measured: number | null; limit: number | null; unit: string | null };
export type ComplianceRule = {
  rule: string;
  /** the rule in a few words, as the agent read it */
  source: string;
  /** the codes of `source`, part by part, where it is a rule of a regulation the studio holds (else empty or absent) */
  sourceCodes?: readonly Code[] | null;
  /** the line of the criteria it was mapped to; null: the studio has no check for this rule */
  criterion: string | null;
  name: string | null;
  /** the number the rule was checked at, as the line writes it */
  limit: string | null;
  /** what the project's criteria hold for this line now */
  project: { on: boolean; value: string | null } | null;
  /** the rule asks for more than the project's criteria hold now (the line is off, or stands at another number) */
  differs: boolean;
  checkable: boolean;
  /** why it was not checked */
  why: string | null;
  /** the code of `why` where it is the server's own sentence (a rule that names a line; a server before it: absent) */
  whyCode?: Code;
  /** the codes of what `limit` says: a cell of the table Room types a part, or what the numbers of the line mean, whose
   *  `text` is the English shown in the bare number's place ("at least 90 points"); else empty or absent */
  limitCodes?: readonly Code[] | null;
  pass: number;
  fail: number;
  unknown: number;
  failing: ComplianceFail[];
};
export type ComplianceCard = {
  id: number;
  document: string;
  subdivision: string | null;
  /** `kept`: the apartments the last run of Apartments placed no interior for, which keep the one from before it. */
  apartments: { total: number; checked: number; ids: string[]; leftOut: { apartment: string; why: string;
    /** the codes of `why`, part by part, and of the run's reason alone (what stands in brackets after the apartment) */
    whyCodes?: readonly Code[] | null; reasonCodes?: readonly Code[] | null }[]; kept: { apartment: string; why: string }[] };
  rules: ComplianceRule[];
  /** the checkable rules together: the interiors that pass every one, fail at least one, are not measured */
  all: { rules: number; pass: number; fail: number; unknown: number; failing: { apartment: string; rules: string[] }[]; notMeasured: string[]; locked: string[] };
  /** the rules are the studio's own checked reading of a document it holds (false: the agent read them in a document) */
  verified: boolean;
  /** the table was judged on criteria or interiors that have changed since (the server's stamp against the one now) */
  stale: boolean;
};

/** Whose reading the rules of a table or a card group are: the studio's own of a document it holds, or the agent's of
 *  a document that was sent. */
export const RULES_VERIFIED = textsIn(CHAT, "en").rulesVerified;
export const RULES_READ = textsIn(CHAT, "en").rulesRead;
/** The same in the language shown. */
export const rulesWords = (verified: boolean): string => (verified ? textsIn(CHAT).rulesVerified : textsIn(CHAT).rulesRead);

type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : null);
const str = (x: unknown): string | null => (typeof x === "string" && x.length > 0 ? x : null);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const count = (x: unknown): number => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : 0);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

function roomOf(raw: unknown): ComplianceRoom | null {
  const r = obj(raw);
  const room = str(r?.room);
  if (!r || !room) return null;
  return { room, name: str(r.name), measured: num(r.measured), limit: num(r.limit), unit: str(r.unit), words: str(r.words) };
}

function failOf(raw: unknown): ComplianceFail | null {
  const f = obj(raw);
  const apartment = str(f?.apartment);
  if (!f || !apartment) return null;
  return {
    apartment,
    design: str(f.design),
    floor: num(f.floor),
    words: str(f.words),
    wordsCodes: Array.isArray(f.words_codes) ? (f.words_codes as Code[]) : null,
    rooms: list(f.rooms).map(roomOf).filter((x): x is ComplianceRoom => !!x),
    measured: num(f.measured),
    limit: num(f.limit),
    unit: str(f.unit),
  };
}

function ruleOf(raw: unknown): ComplianceRule | null {
  const r = obj(raw);
  const rule = str(r?.rule);
  if (!r || !rule) return null;
  const p = obj(r.project);
  const criterion = str(r.criterion);
  return {
    rule,
    source: str(r.source) ?? "",
    sourceCodes: Array.isArray(r.source_codes) ? (r.source_codes as Code[]) : null,
    criterion,
    name: str(r.name),
    limit: str(r.limit),
    project: p ? { on: p.on === true, value: str(p.value) } : null,
    differs: r.differs === true,
    // a rule counts as checked only when the server says so and names its line: nothing is read as met by default
    checkable: r.checkable === true && !!criterion,
    why: str(r.why),
    whyCode: (obj(r.why_code) as Code) ?? null,
    limitCodes: Array.isArray(r.limit_codes) ? (r.limit_codes as Code[]) : null,
    pass: count(r.pass),
    fail: count(r.fail),
    unknown: count(r.unknown),
    failing: list(r.failing).map(failOf).filter((x): x is ComplianceFail => !!x),
  };
}

/** A turn card of type `compliance` as the page reads it; null for anything else. */
export function complianceOf(raw: unknown): ComplianceCard | null {
  const c = obj(raw);
  const document = str(c?.document);
  if (!c || c.type !== "compliance" || typeof c.id !== "number" || !document) return null;
  const rules = list(c.rules).map(ruleOf).filter((x): x is ComplianceRule => !!x);
  if (!rules.length) return null;
  const ap = obj(c.apartments) ?? {};
  const all = obj(c.all) ?? {};
  return {
    id: c.id,
    document,
    subdivision: str(c.subdivision),
    apartments: {
      total: count(ap.total),
      checked: count(ap.checked),
      ids: list(ap.ids).filter((x): x is string => typeof x === "string"),
      leftOut: list(ap.left_out)
        .map(obj)
        .filter((x): x is Raw => !!x && !!str(x.apartment))
        .map((x) => ({ apartment: str(x.apartment)!, why: str(x.why) ?? "",
          // the codes where the server sent them (a table of a server before them reads as it did)
          ...(Array.isArray(x.why_codes) ? { whyCodes: x.why_codes as Code[] } : {}), ...(Array.isArray(x.reason_codes) ? { reasonCodes: x.reason_codes as Code[] } : {}) })),
      kept: list(ap.kept)
        .map(obj)
        .filter((x): x is Raw => !!x && !!str(x.apartment))
        .map((x) => ({ apartment: str(x.apartment)!, why: str(x.why) ?? "" })),
    },
    rules,
    all: {
      rules: count(all.rules),
      pass: count(all.pass),
      fail: count(all.fail),
      unknown: count(all.unknown),
      failing: list(all.failing)
        .map(obj)
        .filter((x): x is Raw => !!x && !!str(x.apartment))
        .map((x) => ({ apartment: str(x.apartment)!, rules: list(x.rules).filter((y): y is string => typeof y === "string") })),
      notMeasured: list(all.not_measured).filter((x): x is string => typeof x === "string"),
      locked: list(all.locked).filter((x): x is string => typeof x === "string"),
    },
    verified: c.verified === true,
    stale: c.stale === true,
  };
}

/** The card's headline: how many interiors in use pass every rule that was checked. */
export function complianceSummary(c: ComplianceCard): string {
  const t = textsIn(CHAT);
  const checked = c.rules.filter((r) => r.checkable).length;
  if (!checked) return t.summaryNoCheck;
  if (!c.apartments.checked) return t.summaryNoInterior;
  const measured = c.all.pass + c.all.fail;
  if (!measured) return t.summaryNoMeasure;
  return t.summary(c.all.pass, measured, checked);
}

/** What stands beside the headline: the rules without a check, the apartments left out, the interiors not measured. */
export function complianceNotes(c: ComplianceCard): string[] {
  const out: string[] = [];
  const t = textsIn(CHAT);
  const none = c.rules.filter((r) => !r.checkable).length;
  if (none) out.push(t.noteNoCheck(none));
  if (c.all.unknown) out.push(t.noteUnknown(c.all.unknown));
  if (c.all.locked.length) out.push(t.noteLocked(c.all.locked));
  if (c.apartments.leftOut.length) out.push(t.noteLeftOut(c.apartments.leftOut.map((x) => `${x.apartment}${leftWhy(x.why, x.reasonCodes)}`).join(", ")));
  if (c.apartments.kept.length) out.push(t.noteKept(c.apartments.kept.map((x) => x.apartment)));
  return out;
}

/** Why an apartment has no interior in use, in brackets after its name: the last run's reason when it gave one, in
 *  the language shown where the server sent the reason's codes. */
const leftWhy = (why: string, codes?: readonly Code[] | null): string => {
  const en = why.replace(/^no interior in use:?\s*/i, "").replace(/\.$/, "");      // not-text: the server's words, to leave the head out
  const w = oneInterior(en && codes?.length ? said(en, codes) : en);
  return w ? ` (${w.length > 160 ? `${w.slice(0, 157)}...` : w})` : "";
};

/** The criterion a rule was checked as, in the language shown: the line's title by its id; a row of the room tables the
 *  rule is named by instead ("Storage room") by the tables' own name of the row; a zone's name stays as sent. */
export function ruleName(r: Pick<ComplianceRule, "name" | "criterion">): string | null {
  if (!r.name || !r.criterion) return r.name;
  const title = titleSaid("criterion", r.criterion, r.name);
  return title !== r.name ? title : nameSaid("cellrow", r.name);
}

/** The rule in a few words, in the language shown: a rule of a regulation the studio holds by its codes, the agent's
 *  reading of another document as written. */
export const ruleSource = (r: Pick<ComplianceRule, "source" | "sourceCodes">): string => said(r.source, r.sourceCodes ?? undefined);

/** Why a rule is not checked, in the language shown: the server's own sentence by its code; the agent's words (a rule
 *  without a line, of a document the studio does not hold) as written. */
export const ruleWhy = (r: Pick<ComplianceRule, "why" | "whyCode">): string | null => (r.why ? said(r.why, r.whyCode ?? undefined) : null);

/** One failing apartment in a line: its rooms with the measured number against the limit, or the check's words. A
 *  room's name in the language shown (German: ui's name of the type, as the marks on the plan say it), a number's
 *  unit too ("2,05-fach gegenüber 2-fach", "96,25 gegenüber 97 Punkten"), and the check's words by their codes. */
export function failWords(f: ComplianceFail): string {
  const t = textsIn(CHAT);
  const named = (name: string | null): string => (name ? roomFull(name) : t.roomWord);
  const rooms = f.rooms.map((r) => (r.measured !== null && r.limit !== null ? `${named(r.name)} ${t.against(fmt(r.measured), fmt(r.limit), r.unit)}` : named(r.name)));
  if (f.measured !== null && f.limit !== null && !rooms.length) return t.against(fmt(f.measured), fmt(f.limit), f.unit);
  return rooms.length ? rooms.join("; ") : said(f.words, f.wordsCodes ?? undefined);
}

/** What a rule was checked at, after its criterion's name: what the line's number means ("at least 90 points", "ab 2
 *  Zimmern"), or the cells of the table Room types ("Loggia, number in every apartment 1"), by the codes beside it in the
 *  language shown; a limit without codes (a line of the project's own) as the line writes it, with the decimal comma on
 *  the German page. */
export const limitWords = (limit: string, codes?: readonly Code[] | null): string => {
  if (!codes?.length) return dot(limit);
  const en = codes.map((c) => c?.text ?? "").join("; ");      // the English a page shows: the cells as written, a number with its meaning
  return dot(said(en, codes));
};
const fmt = (v: number): string => String(Math.round(v * 100) / 100);

/** A failing room as a drawing on the plan needs it: where it is (apartment, interior, the room's letter in that
 *  interior), under which rule, and the number against its limit. */
export type FailingRoom = { rule: string; criterion: string; apartment: string; design: string | null; floor: number | null; room: string | null; name: string | null; measured: number | null; limit: number | null; unit: string | null; words: string | null;
  /** the codes of `words`, part by part, where the server sent them (the check's own words in the language shown) */
  wordsCodes?: readonly Code[] | null };

/** Every failing room of the card (of one rule when `rule` is given), flat. An apartment that fails a rule without a
 *  room named (the furniture score of the whole apartment) gives one entry with `room` null. */
export function failingRooms(c: ComplianceCard, rule?: string): FailingRoom[] {
  const out: FailingRoom[] = [];
  for (const r of c.rules) {
    if (!r.checkable || !r.criterion || (rule !== undefined && r.rule !== rule)) continue;
    for (const f of r.failing) {
      const base = { rule: r.rule, criterion: r.criterion, apartment: f.apartment, design: f.design, floor: f.floor };
      if (!f.rooms.length) out.push({ ...base, room: null, name: null, measured: f.measured, limit: f.limit, unit: f.unit, words: f.words, wordsCodes: f.wordsCodes ?? null });
      for (const x of f.rooms) out.push({ ...base, room: x.room, name: x.name, measured: x.measured, limit: x.limit, unit: x.unit, words: x.words });
    }
  }
  return out;
}
