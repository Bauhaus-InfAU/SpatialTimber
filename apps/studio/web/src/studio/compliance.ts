// The design in use judged against the rules of a document (the desk verb `comply`; server `stc_studio/comply.py`): the
// page's side. A turn that has ended carries a card `{type: "compliance", id, document, rules, apartments, all}`: per
// rule the criterion it was mapped to, the number it was checked at, how many interiors in use pass and fail, and the
// failing apartments with their rooms and the number the check measured. The studio's own checks made every number; a
// rule without a check is listed as such and never counted as met.
//
// No React here: the reading, the summary line, and the failing rooms as one flat list (what a drawing on the plan
// needs: apartment, the interior's id, the room's letter in that interior, the measured number and its limit).

/** A room a failed rule names: the room's letter in the interior's plan, its name, and the check's numbers when it
 *  gives them. */
export type ComplianceRoom = { room: string; name: string | null; measured: number | null; limit: number | null; unit: string | null; words: string | null };
/** An apartment that fails a rule: its interior in use, the check's words, the rooms it names. */
export type ComplianceFail = { apartment: string; design: string | null; floor: number | null; words: string | null; rooms: ComplianceRoom[]; measured: number | null; limit: number | null; unit: string | null };
export type ComplianceRule = {
  rule: string;
  /** the rule in a few words, as the agent read it */
  source: string;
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
  apartments: { total: number; checked: number; ids: string[]; leftOut: { apartment: string; why: string }[]; kept: { apartment: string; why: string }[] };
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
export const RULES_VERIFIED = "Rules from the copy the Design Studio holds, checked.";
export const RULES_READ = "Rules as the studio agent read them in the document, not verified.";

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
    criterion,
    name: str(r.name),
    limit: str(r.limit),
    project: p ? { on: p.on === true, value: str(p.value) } : null,
    differs: r.differs === true,
    // a rule counts as checked only when the server says so and names its line: nothing is read as met by default
    checkable: r.checkable === true && !!criterion,
    why: str(r.why),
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
        .map((x) => ({ apartment: str(x.apartment)!, why: str(x.why) ?? "" })),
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

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** The card's headline: how many interiors in use pass every rule that was checked. */
export function complianceSummary(c: ComplianceCard): string {
  const checked = c.rules.filter((r) => r.checkable).length;
  if (!checked) return "None of the document's rules has a check in the Design Studio.";
  if (!c.apartments.checked) return "No interior is in use yet, so nothing was checked.";
  const measured = c.all.pass + c.all.fail;
  if (!measured) return "The interiors in use have no stored measurements, so nothing was checked.";
  const rules = checked === 1 ? "the one rule checked" : `all ${checked} rules checked`;
  return `${c.all.pass} of ${measured} ${plural(measured, "interior", "interiors")} in use ${plural(c.all.pass, "meets", "meet")} ${rules}.`;
}

/** What stands beside the headline: the rules without a check, the apartments left out, the interiors not measured. */
export function complianceNotes(c: ComplianceCard): string[] {
  const out: string[] = [];
  const none = c.rules.filter((r) => !r.checkable).length;
  if (none) out.push(`${none} ${plural(none, "rule has", "rules have")} no check in the Design Studio and ${plural(none, "is", "are")} not counted.`);
  if (c.all.unknown) out.push(`${c.all.unknown} ${plural(c.all.unknown, "interior is", "interiors are")} not measured.`);
  if (c.all.locked.length) out.push(`Locked, ${plural(c.all.locked.length, "does", "do")} not comply: ${c.all.locked.join(", ")}. A run keeps a locked apartment as it is.`);
  if (c.apartments.leftOut.length) out.push(`Without an interior in use: ${c.apartments.leftOut.map((x) => `${x.apartment}${leftWhy(x.why)}`).join(", ")}.`);
  if (c.apartments.kept.length) out.push(`Not made anew: the last run of Apartments placed no interior for ${c.apartments.kept.map((x) => x.apartment).join(", ")}, so ${plural(c.apartments.kept.length, "it keeps its", "they keep their")} earlier one.`);
  return out;
}

/** Why an apartment has no interior in use, in brackets after its name: the last run's reason when it gave one. */
const leftWhy = (why: string): string => {
  const w = why.replace(/^no interior in use:?\s*/i, "").replace(/\.$/, "");
  return w ? ` (${w.length > 160 ? `${w.slice(0, 157)}...` : w})` : "";
};

/** One failing apartment in a line: its rooms with the measured number against the limit, or the check's words. */
export function failWords(f: ComplianceFail): string {
  const rooms = f.rooms.map((r) => (r.measured !== null && r.limit !== null ? `${r.name ?? "room"} ${fmt(r.measured)} against ${fmt(r.limit)}${r.unit ? ` ${r.unit}` : ""}` : (r.name ?? "room")));
  if (f.measured !== null && f.limit !== null && !rooms.length) return `${fmt(f.measured)} against ${fmt(f.limit)}${f.unit ? ` ${f.unit}` : ""}`;
  return rooms.length ? rooms.join("; ") : (f.words ?? "");
}
const fmt = (v: number): string => String(Math.round(v * 100) / 100);

/** A failing room as a drawing on the plan needs it: where it is (apartment, interior, the room's letter in that
 *  interior), under which rule, and the number against its limit. */
export type FailingRoom = { rule: string; criterion: string; apartment: string; design: string | null; floor: number | null; room: string | null; name: string | null; measured: number | null; limit: number | null; unit: string | null; words: string | null };

/** Every failing room of the card (of one rule when `rule` is given), flat. An apartment that fails a rule without a
 *  room named (the furniture score of the whole apartment) gives one entry with `room` null. */
export function failingRooms(c: ComplianceCard, rule?: string): FailingRoom[] {
  const out: FailingRoom[] = [];
  for (const r of c.rules) {
    if (!r.checkable || !r.criterion || (rule !== undefined && r.rule !== rule)) continue;
    for (const f of r.failing) {
      const base = { rule: r.rule, criterion: r.criterion, apartment: f.apartment, design: f.design, floor: f.floor };
      if (!f.rooms.length) out.push({ ...base, room: null, name: null, measured: f.measured, limit: f.limit, unit: f.unit, words: f.words });
      for (const x of f.rooms) out.push({ ...base, room: x.room, name: x.name, measured: x.measured, limit: x.limit, unit: x.unit, words: x.words });
    }
  }
  return out;
}
