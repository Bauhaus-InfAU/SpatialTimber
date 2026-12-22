// A compliance table on the plan (the chat's card `compliance`, studio/compliance.ts; drawn by ui/ComplyLayer.tsx,
// switched by ui/useComplyOverlay.ts): what is marked and what each tag says. One table at a time, all its checked
// rules or one of them. Failing apartments are marked at the apartments' level, their failing rooms from the rooms'
// level on; an apartment that passes stays as it is; an apartment that was not checked (no interior in use, or no
// stored measurements) keeps the canvas's own look and gets the tag "not checked".
//
// No React here: the apartments and rooms of the table, their words, their place on the canvas (the room's rings by
// its letter in the interior the apartment shows), the legend's words, and the same as a paint for the 3D view.
import type { ComplianceCard, FailingRoom } from "./compliance";
import { failingRooms } from "./compliance";
import type { Paint } from "./perfBrush";
import type { AptPlace, PlaceModel, XY } from "./perfOverlay";
import { placeOf } from "./perfOverlay";
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import { COMPLY } from "../texts/comply";
import type { Missed } from "../texts/comply";
import { roomFull } from "../texts/canvas";
import { said } from "../texts/server";
import { documentSaid, ruleNoSaid } from "../texts/titles";

/** A room's name as the check sent it, in the language shown (German: ui's name; its capital kept). */
const roomSaid = (name: string): string => (getLang() === "de" ? roomFull(name) : name);

/** What is shown: a table and one of its rules, or all of them (`rule` null). */
export type ComplyShown = { card: ComplianceCard; rule: string | null };

/** A failing apartment: the reasons the table gives (a room each, or the apartment itself with `room` null). */
export type ComplyFail = { apartment: string; reasons: FailingRoom[] };
export type ComplyUnits = {
  fails: ComplyFail[];
  /** not checked: without an interior in use, or without stored measurements */
  unchecked: { apartment: string; why: string }[];
  /** N of M: the apartments that fail, of the ones the checks measured */
  failing: number;
  measured: number;
};

/** The rule shown, when the table has it as a checked rule; else null (all rules). */
export function ruleOf(card: ComplianceCard, rule: string | null): string | null {
  return rule !== null && card.rules.some((r) => r.checkable && r.rule === rule) ? rule : null;
}

/** The apartments of what is shown: the failing ones with their reasons (in the table's order), the ones not checked,
 *  and the count. */
export function complyUnits(s: ComplyShown): ComplyUnits {
  const rule = ruleOf(s.card, s.rule);
  const by = new Map<string, FailingRoom[]>();
  for (const f of failingRooms(s.card, rule ?? undefined)) by.set(f.apartment, [...(by.get(f.apartment) ?? []), f]);
  const fails = [...by.entries()].map(([apartment, reasons]) => ({ apartment, reasons }));
  const unchecked = [
    ...s.card.apartments.leftOut.map((x) => ({ apartment: x.apartment, why: x.why ? said(x.why, x.whyCodes ?? undefined) : textsIn(COMPLY).noInterior })),
    ...s.card.all.notMeasured.map((apartment) => ({ apartment, why: textsIn(COMPLY).notMeasured })),
  ];
  const r = rule !== null ? s.card.rules.find((x) => x.rule === rule) : null;
  const measured = r ? r.pass + r.fail : s.card.all.pass + s.card.all.fail;
  return { fails, unchecked, failing: r ? r.fail : s.card.all.fail, measured };
}

/** A name inside a sentence: its first letter small, an abbreviation ("WC") as it is. */
const lower = (s: string): string => (s && !/^[A-Z]{2}/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const upper = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
/** How a counted room or zone misses its number (the unit "count" of an interior that lacks a room of the programme). */
const countMissed = (f: FailingRoom): Missed => (f.measured === 0 ? "none" : (f.measured ?? 0) > (f.limit ?? 0) ? "many" : "few");

/** A number with its unit: "12.5 m²", "2.05 times", "9 corners". Two decimals, as the card's own rows write the same
 *  numbers (the Performance panel's one decimal would write 2.05 against a limit of 2 as "2.0"). */
export const numberWords = (v: number, unit: string | null): string => textsIn(COMPLY).numberWords(v, unit);

/** A reason in a tag: "Hall 12.5 m², at most 11" (the measured number, then its limit: at most when it lies above, at
 *  least when below); without numbers the room's name, else the check's words cut short. */
export function reasonWords(f: FailingRoom, max = 46): string {
  const T = textsIn(COMPLY);
  const name = f.name ? roomSaid(f.name) : f.room === null ? "" : T.room;
  if (f.measured !== null && f.limit !== null) {
    // a room or zone the programme counts: "No loggia", "WC 2, at most 1"
    if (f.unit === "count") return f.measured === 0 ? upper(T.missed("none", getLang() === "de" ? name : lower(name))) : T.reasonNumbers(name, f.measured, null, f.measured > f.limit, f.limit);      // not-text: the unit as the check sends it
    // the hall's floor per door is an area for each door, and its tag says so
    const unit = f.unit === "m²" && /per door/.test(f.words ?? "") ? "m² per door" : f.unit;      // not-text: the unit as the table takes it (texts/comply.ts says it in German)
    return T.reasonNumbers(name, f.measured, unit, f.measured > f.limit, f.limit);
  }
  // the check's own words: in the language shown where the server sent their codes, else as sent
  const coded = getLang() !== "en" && !!f.wordsCodes?.length && said(f.words, f.wordsCodes) !== (f.words ?? "");
  const words = said(f.words, f.wordsCodes ?? undefined).replace(/\s+/g, " ").trim();
  const cut = words.length > max ? `${words.slice(0, max - 1).trimEnd()}…` : words;
  if (!name) return cut || T.fails;
  return cut && cut.length <= 28 ? `${name}: ${coded ? cut : lower(cut)}` : name;      // not-text: the check's own words (a German sentence keeps its capital)
}

/** A reason in a few words for the apartment's tag: "hall too large", "studio too long", "living room too small". */
export function shortWords(f: FailingRoom): string {
  const T = textsIn(COMPLY), de = getLang() === "de";
  // German keeps a noun's capital
  const name = f.name ? (de ? roomSaid(f.name) : lower(f.name)) : f.room === null ? T.apartmentLower : T.roomLower;
  if (f.measured === null || f.limit === null) return f.room === null ? T.fails : name;
  const over = f.measured > f.limit;
  const how: Missed =
    f.unit === "count" ? countMissed(f) : f.unit === "m²" && /per door/.test(f.words ?? "") ? "doors" : f.unit === "m²" ? (over ? "large" : "small") : f.unit === "m" ? (over ? "wide" : "narrow")
    : f.unit === "times" ? "long" : f.unit === "corners" ? "corners" : f.unit === "points" ? "score" : over ? "above" : "below";
  return T.missed(how, name);
}

/** The one tag of a failing apartment at the apartments' level: its id and the first reason, or how many. */
export function aptTagWords(f: ComplyFail): string {
  const n = f.reasons.length;
  return n === 1 ? `${f.apartment} · ${shortWords(f.reasons[0])}` : textsIn(COMPLY).nFail(f.apartment, n);
}

/** The legend's words: "Compliance: <document> · rule 3.2 · 3 of 18 apartments fail". */
export function complyLegend(s: ComplyShown): string {
  const u = complyUnits(s);
  const rule = ruleOf(s.card, s.rule);
  return textsIn(COMPLY).legend(documentSaid(s.card.document), rule === null ? null : ruleNoSaid(rule), u.failing, u.measured);
}

// ── on the canvas ──────────────────────────────────────────────────────────────────────────────────────────────────

/** The slice of the canvas's model the marks need (`anchor.CanvasModel` fits it). */
export type MarksModel = PlaceModel & {
  shown: Readonly<Record<string, { design: string | null; drawing: { rooms: readonly { key: string; name: string; rings: XY[][]; label: XY }[] } | null } | undefined>>;
  /** the one floor of the stack shown (its index in `layouts`); null or absent: every floor */
  only?: number | null;
};

/** A failing room on the canvas: its rings in the stack's frame, where its tag stands, the tag's words. */
export type RoomMark = { key: string; apartment: string; room: string; design: string | null; rings: XY[][]; at: XY; words: string; name: string };
/** An apartment on the canvas: its outline, its centre, its state and its tag (null: none at this level). `inside`: the
 *  reasons no room mark carries (the apartment itself fails, or its room is not in the interior shown). */
export type AptMark = { key: string; apartment: string; state: "fail" | "unchecked"; rings: XY[][]; at: XY; top: XY; words: string; inside: string[] };
export type ComplyMarks = { apartments: AptMark[]; rooms: RoomMark[] };

const onFloor = (m: MarksModel, apt: string): boolean => {
  if (m.only === null || m.only === undefined) return true;
  const a = m.apartments.find((x) => x.id === apt);
  return !!a && m.layouts.findIndex((fl) => fl.floor === a.floor) === m.only;
};

/** The marks of what is shown, for the apartments the canvas holds on the floors it shows. A room is marked only in
 *  the interior the table judged (the apartment shows that interior now); a reason whose room cannot be marked stays
 *  with its apartment. */
export function complyMarks(s: ComplyShown, model: MarksModel): ComplyMarks {
  return marksOf(complyUnits(s), model);
}

/** The marks of failing and unchecked apartments (a table's, or the always-on ones of studio/failMarks.ts). */
export function marksOf(u: Pick<ComplyUnits, "fails" | "unchecked">, model: MarksModel): ComplyMarks {
  const out: ComplyMarks = { apartments: [], rooms: [] };
  const place = (apt: string): AptPlace | null => (onFloor(model, apt) ? placeOf(model, apt) : null);
  for (const f of u.fails) {
    const p = place(f.apartment);
    if (!p) continue;
    const sh = model.shown[f.apartment];
    const inside: string[] = [];
    for (const r of f.reasons) {
      const room = r.room !== null && sh?.drawing && (!r.design || sh.design === r.design) ? sh.drawing.rooms.find((q) => q.key === r.room) : null;
      if (!room) {
        inside.push(reasonWords(r));
        continue;
      }
      const key = `${f.apartment}|${room.key}`;
      const had = out.rooms.find((x) => x.key === key);
      // a room that fails two rules: one mark, both reasons in its tag
      if (had) had.words = `${had.words}; ${reasonWords({ ...r, name: null, room: null })}`;
      else out.rooms.push({ key, apartment: f.apartment, room: room.key, design: sh?.design ?? null, rings: room.rings.map((ring) => ring.map((q) => [q[0], q[1] + p.dy] as XY)), at: [room.label[0], room.label[1] + p.dy], words: reasonWords(r), name: r.name ?? room.name });
    }
    out.apartments.push({ key: f.apartment, apartment: f.apartment, state: "fail", rings: p.rings, at: p.centre, top: p.top, words: aptTagWords(f), inside });
  }
  for (const x of u.unchecked) {
    const p = place(x.apartment);
    if (p) out.apartments.push({ key: x.apartment, apartment: x.apartment, state: "unchecked", rings: p.rings, at: p.centre, top: p.top, words: textsIn(COMPLY).notChecked, inside: [] });
  }
  return out;
}

// ── in 3D ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What is shown as a paint of the 3D view (as a measure's: studio/perfBrush.ts `Paint`): every apartment the checks
 *  measured as one unit, a failing one at the ramp's poor end with its reasons as its words, a passing one at the good
 *  end; an apartment that was not checked has no unit (the view draws it as missing). */
export function complyPaint(s: ComplyShown): Paint {
  const u = complyUnits(s);
  const fails = new Map(u.fails.map((f) => [f.apartment, f] as const));
  const out = new Set(u.unchecked.map((x) => x.apartment));
  const T = textsIn(COMPLY);
  return {
    line: "compliance",      // not-text: the paint's id
    title: T.paintTitle(documentSaid(s.card.document)),
    ends: { poor: T.fails, good: T.passes },
    units: s.card.apartments.ids
      .filter((a) => !out.has(a))
      .map((apartment) => {
        const f = fails.get(apartment);
        return f ? { apartment, room: null, t: 1, miss: true, words: f.reasons.map((r) => reasonWords(r)).join("; ") } : { apartment, room: null, t: 0, miss: false, words: T.passes };
      }),
  };
}
