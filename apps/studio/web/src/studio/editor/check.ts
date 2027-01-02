// The live check while the architect edits inside an apartment (EDITOR.md 3.6, 3.7): the client of `edit_check` and
// `edit_state` (unchanged routes, S2), latest wins: every step asks again with the next number, an older request's poll
// stops and an older answer is ignored. While a step is checked the card keeps the last verdict's numbers beside
// "Checking". The answer brings the program's furniture of the plan checked (`furniture: {pieces, why}`, plan metres,
// each piece with `char`), shown in the rooms the architect has not placed. Also the edit card's words: one line, `F2-03 ·
// from J7-A · 4 steps · Valid, target met · 71.9 m² · 3r · furniture 92 · hall 11 %`, and a second only for notes.
import { normPlanFlags } from "../planFlags";
import type { PlanFlag } from "../planFlags";
import { roomShort } from "../../design/model";
import { ROOM_TYPES } from "./cells";
import { barProject } from "../ptools";
import type { ProjectAnswer, ProjectCheck } from "../ptools";
import type { EditorDraft } from "./history";
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import { EDITOR_OPS } from "../../texts/editorOps";
import { opsTexts } from "./opsTexts";
import { loadServerTexts, said, saidError } from "../../texts/server";
import type { Code } from "../../texts/server";

const tx = opsTexts;
const EN = textsIn(EDITOR_OPS, "en");

/** A criteria line not met; `rules` the checker's rules it reads (`edits.check_summary`). */
export type Failed = { id: string; title: string; why: string | null; rules?: string[]; title_code?: Code; why_code?: Code;
  /** a line the studio judges beside the checker's rules (a zone that misses its row, one of its own checks, an approved
   *  project check): which kind, its reasons one by one, the zone's letter, and that the check gave no verdict */
  kind?: string; parts?: string[]; room?: string | null; no_verdict?: boolean };
/** A problem line as the server words it, with its code (`stc.text.reasons.problem_codes`): the page's own English
 *  line and what German needs to say it. */
export type CodedProblem = { text?: string | null; room?: string | null; title?: string | null; line?: string | null; code?: string | null; params?: NonNullable<Code>["params"] };
/** One failing item of a checker rule as the check gave it (`edits.check_detail`, H091), every room by the plan's
 *  letter: the rule, its own title, the room (a door's: the room it opens into, `from` the other), the values, the
 *  failed conditions and the check's line for it. */
export type Failure = {
  rule: string;
  title?: string | null;
  room?: string | null;
  room_type?: string | null;
  from?: string | null;
  kind?: string | null;
  value?: unknown;
  param?: unknown;
  missing?: string | null;
  extra?: string[] | null;
  failed?: string[];
  text?: string | null;
};
/** The Furnisher's verdict: the apartment's score, every room complete, and per room (the plan's letter) its score,
 *  whether it is complete and the steps it found no place for. */
export type Furnisher = {
  score: number | null;
  complete: boolean | null;
  rooms: Record<string, { score?: number | null; complete?: boolean | null; missing_steps?: string[] | null; missing_optional_words?: string | null }>;
  /** "furnisher" where the Furnisher's answer gave the verdict (H212); absent: the Composer computed it */
  verdict?: string | null;
};
export type Bar = { net_area_m2?: number | null; type_drawn?: string | null; type_briefed?: string | null; furniture_score?: number | null; circulation_share?: number | null };
export type Verdict = { valid: boolean | null; target_met: boolean | null; words?: string | null; failed: Failed[]; judge?: string[]; failures?: Failure[]; furnisher?: Furnisher | null; problems?: CodedProblem[] | null };
export type ProgramFurniture = { pieces: { name?: string | null; char?: string | null; lines: { closed: boolean; points: [number, number][] }[] }[]; why: string | null };
/** `edit_state`'s answer. */
export type StateAnswer = {
  seq: number | null;
  state: string;
  check: Verdict | null;
  numbers?: Record<string, unknown>;
  bar: Bar;
  plan_problems: string[];
  /** the codes of `plan_problems`, one each */
  plan_problems_codes?: Code[] | null;
  error: string | null;
  project?: ProjectAnswer;
  furniture?: ProgramFurniture | null;
  /** the lines of the studio's parts about the draft (EXTEND.md 3.4, E0), beside the check */
  plan_flags?: unknown;
};

/** What the card shows of the check: the step it is for, its state, the verdict and numbers (the last ones while a
 *  newer step is checked), the project checks, the program's furniture of the plan checked (null until a check ends). */
export type CheckView = {
  seq: number;
  state: string;
  check: Verdict | null;
  bar: Bar;
  problems: string[];
  error: string | null;
  project: { checks: ProjectCheck[]; checking: boolean; error: string | null } | null;
  furniture: ProgramFurniture | null;
  /** the lines of the studio's parts about the draft (EXTEND.md 3.4, E0; studio/planFlags.ts), only when there are some */
  flags?: PlanFlag[];
};

/** The view right after step `seq` was sent: queued, the last verdict and numbers kept. */
export function askedView(prev: CheckView | null, seq: number): CheckView {
  return {
    seq,
    state: "queued",
    check: prev?.check ?? null,
    bar: prev?.bar ?? {},
    problems: [],
    error: null,
    project: prev?.project ? { ...prev.project, checking: true, error: null } : null,
    furniture: null,
    ...(prev?.flags?.length ? { flags: prev.flags } : {}),
  };
}

/** The view after an answer of `edit_state` for step `seq`; null for an answer of an older step (ignored). `ended`:
 *  the check and the project checks of this step are over. */
export function answeredView(prev: CheckView | null, a: StateAnswer, seq: number): { view: CheckView; ended: boolean } | null {
  if (a.seq !== seq) return null;
  const ended = a.state === "done" || a.state === "failed";
  const pr = barProject(prev?.project ?? null, a.project ?? null, seq);
  const view: CheckView = {
    seq,
    state: a.state,
    check: ended ? a.check : prev?.check ?? null,
    bar: ended ? a.bar ?? {} : prev?.bar ?? {},
    problems: ended ? (a.plan_problems ?? []).map((x, i) => said(x, a.plan_problems_codes?.[i])) : [],   // in the language shown when the answer came
    error: a.error ?? null,
    project: a.project ? { checks: pr.checks, checking: pr.checking, error: pr.error } : null,
    furniture: ended && a.state === "done" ? a.furniture ?? null : null,
  };
  const flags = normPlanFlags(a.plan_flags);
  if (flags.length) view.flags = flags;
  return { view, ended: ended && pr.ended };
}

export function failedView(prev: CheckView | null, seq: number, error: string): CheckView {
  return { ...(prev ?? askedView(null, seq)), seq, state: "failed", error, project: prev?.project ? { ...prev.project, checking: false } : null };
}

/** Where a check goes: the project, the subdivision, the apartment and the design the edit started from. */
export type Where = { folder: string; subdivision: string; apartment: string; from: string | null };
export type Io = { call: <T>(name: string, body: unknown) => Promise<T>; sleep: (ms: number) => Promise<void> };
export const POLL_MS = 300;
export const POLL_MAX = 400;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Asks the server to check each step and reads the answer; only the newest step counts (latest wins). */
export class Checker {
  seq = 0;
  view: CheckView | null = null;
  private stopped = false;
  constructor(private io: Io, private where: Where, private onView: (v: CheckView) => void) {}

  private show(v: CheckView) {
    this.view = v;
    if (!this.stopped) this.onView(v);
  }

  /** Check the draft now: the plan, every step with the place in them, the start plan, the editor. */
  async ask(d: EditorDraft): Promise<void> {
    if (this.stopped) return;
    const seq = ++this.seq;
    this.show(askedView(this.view, seq));
    const w = this.where;
    try {
      await this.io.call("edit_check", { folder: w.folder, subdivision: w.subdivision, apartment: w.apartment, from: w.from, plan: d.plan, ops: d.ops, at: d.at, base: d.base, editor: d.editor, seq });
    } catch (e) {
      if (this.seq === seq) this.show(failedView(this.view, seq, saidError(e)));
      return;
    }
    for (let i = 0; i < POLL_MAX; i++) {
      await this.io.sleep(POLL_MS);
      if (this.stopped || this.seq !== seq) return;   // a newer step asks again
      let a: StateAnswer;
      try {
        a = await this.io.call<StateAnswer>("edit_state", { folder: w.folder, subdivision: w.subdivision, apartment: w.apartment });
      } catch (e) {
        if (this.seq === seq) this.show(failedView(this.view, seq, saidError(e)));
        return;
      }
      if (this.stopped || this.seq !== seq) return;
      const r = answeredView(this.view, a, seq);
      if (!r) continue;                               // an older answer
      this.show(r.view);
      if (r.ended) return;
    }
  }

  stop() {
    this.stopped = true;
  }
}

// ── the edit card's words ──

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;   // English only: the problem lines below

/** The verdict in words: "Not checked yet", "Checking", "Valid, target met", "Not valid: 2 lines not met". */
export function verdictWords(state: string | null, check: { valid: boolean | null; target_met: boolean | null; failed: unknown[] } | null, problems: string[] = []): string {
  const t = tx();
  if (problems.length) return t.notAPlan(problems[0]);
  if (state === null || state === "none") return t.notChecked;
  if (state === "queued" || state === "running") return t.checking;
  if (state === "failed") return t.checkFailed;
  if (!check || check.valid === null) return t.notJudged;
  if (!check.valid) return t.notValid(check.failed.length);
  return check.target_met ? t.validTarget : t.validNoTarget;
}

// ── the problems to fix (H091) ──

/** One problem under the verdict: what is wrong, with the numbers, the room named as the canvas labels it; `room` the
 *  plan's letter a click selects (null: the apartment as a whole); `title` the line or rule it fails, in small type. */
export type Problem = { text: string; room: string | null; title: string | null };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** 9.375 -> "9.4", 10 -> "10". */
const a1 = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
/** metres: 1.875 -> "1.88", 2.5 -> "2.5". */
const mm = (v: number) => String(Math.round(v * 100) / 100);
const andList = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const orList = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** The rooms a check's line quotes by their letter ("between 'k' and 'l'"), in order. */
const quoted2 = (t: string) => [...t.matchAll(/'([^'\s])'/g)].map((m) => m[1]);
/** The furniture's leaves of the checker's run (F60 1, D1a 1) and of the run of the plan's model (furn2: F60 2, D1a 2). */
const SCORE = ["apartment.furnisher.score", "apartment.furn2.score"];
const COMPLETE = ["apartment.furnisher.complete", "apartment.furn2.complete"];

/** The problems of a check, most specific first: per room what is wrong with the numbers (too small, too narrow, no
 *  window, no door, not reachable, the furniture that finds no place), then the entrance, then the apartment as a whole
 *  (the rooms of the type, the furniture score against its threshold, with the lowest rooms), then every line not met
 *  that no failing item explains, as its title with the values the check has for it. Only what the check gave
 *  (`failures`, `furnisher`, `failed`); without `failures` (an older answer) the titles of the lines not met. `name`:
 *  the room's label on the canvas ("Child 1"), null for a letter the plan no longer has; `G` the grid in metres. */
export function problemLines(check: Verdict | null, name: (ch: string) => string | null, G = 0.625): Problem[] {
  if (!check) return [];
  const failed = check.failed ?? [];
  // German: the server's own lines of this check with their codes (the same lines, worded by stc's twin of this
  // function), said from stc's table; a line without a code, or an answer without them, reads in English as below
  if (getLang() !== "en") void loadServerTexts();
  if (getLang() !== "en" && Array.isArray(check.problems)) {
    const titleOf = (p: CodedProblem) => {
      if (p.title == null) return null;
      const f = failed.find((x) => x.id === p.line && x.title === p.title) ?? failed.find((x) => x.title === p.title);
      return f ? said(f.title, f.title_code) : p.title;
    };
    return check.problems.map((p) => ({ text: said(p.text ?? "", { text: p.text, code: p.code, params: p.params }), room: p.room ?? null, title: titleOf(p) }));
  }
  if (!check.failures) return failed.map((f) => ({ text: said(f.title, f.title_code), room: null, title: null }));
  const lineOf = (rule: string, prefer?: string) => (prefer ? failed.find((f) => f.id === prefer && (f.rules ?? []).includes(rule)) : null) ?? failed.find((f) => (f.rules ?? []).includes(rule)) ?? null;
  // an entrance opening into the wrong room is the line of the room behind the entrance, where both read R8
  const titleOf = (x: Failure) => lineOf(x.rule, x.kind === "entrance_not_hub" ? "entrance-into-hub" : undefined)?.title ?? x.title ?? null;
  const roomName = (ch: string | null | undefined, type?: string | null) => (ch ? name(ch) : null) ?? (type ? roomShort(type) : "a room");
  const out: { p: Problem; rank: number }[] = [];
  const seen = new Set<string>();
  const told = new Set<Failure>();      // the items a line names
  const rules = new Set<string>();      // their rules
  const add = (rank: number, text: string, room: string | null, title: string | null, x: Failure | null) => {
    if (x) {
      told.add(x);
      rules.add(x.rule);
    }
    if (seen.has(text)) return;
    seen.add(text);
    out.push({ p: { text, room, title }, rank });
  };
  const len = (k: number) => `${mm(k * G)} m`;
  for (const x of check.failures) {
    const n = roomName(x.room, x.room_type);
    const v = num(x.value);
    const pr = num(x.param);
    const t = x.text ?? "";
    const title = titleOf(x);
    const room = x.room ?? null;
    switch (x.rule) {
      case "R2":
        if (v !== null && pr !== null) add(0, `${n}: ${a1(v)} m², at least ${a1(pr)} m²`, room, title, x);   // not-text: English, German by the code
        break;
      case "MAXAREA":
        if (v !== null && pr !== null) add(0, `${n}: ${a1(v)} m², at most ${a1(pr)} m²`, room, title, x);   // not-text: English, German by the code
        break;
      case "R3":
        if (v !== null && pr !== null) add(0, `${n}: ${len(v)} wide, at least ${len(pr)}`, room, title, x);   // not-text: English, German by the code
        break;
      case "R7":
        if (v !== null && pr !== null) add(0, v === 0 ? `${n}: no window, it has no facade; at least ${len(pr)} of facade` : `${n}: ${len(v)} of facade, at least ${len(pr)} for a window`, room, title, x);   // not-text: English, German by the code
        break;
      case "S1":
        if (v !== null) {
          const cells = /\(its cells in (\d+)\)/.exec(t);
          if (cells && +cells[1] < v) add(0, `${n}: a free-standing wall cuts it into ${v} parts; make the closed part a room of its own`, room, title, x);   // not-text: English, German by the code
          else add(0, `${n}: in ${v} pieces, it must be one`, room, title, x);   // not-text: English, German by the code
        }
        break;
      case "S2": {
        const holes = /room\.holes (\d+)/.exec(t);
        const pinch = /room\.pinch_vertices (\d+)/.exec(t);
        const bits = [holes ? plural(+holes[1], "hole") : "", pinch ? plural(+pinch[1], "pinch point") : ""].filter(Boolean);   // not-text: English, German by the code
        if (bits.length) add(0, `${n}: ${andList(bits)}, none allowed`, room, title, x);   // not-text: English, German by the code
        break;
      }
      case "R4'":
        if (v !== null && pr !== null) add(0, `${n}: ${v} corners, at most ${pr}`, room, title, x);   // not-text: English, German by the code
        break;
      case "R6":
        if (v !== null && pr !== null) add(0, `${n}: ${a1(v)} times as long as wide, at most ${a1(pr)}`, room, title, x);   // not-text: English, German by the code
        break;
      case "R10":
        if (v !== null && pr !== null) add(0, `${n}: ${len(v)} along the living room, at least ${len(pr)}`, room, title, x);   // not-text: English, German by the code
        break;
      case "R13": {
        const k = /has (\d+) doors?/.exec(t);
        const two = quoted2(t);
        if (k) add(0, +k[1] === 0 ? `${n} has no door` : `${n} has ${k[1]} doors, exactly one allowed`, room, title, x);   // not-text: English, German by the code
        else if (x.kind === "second_way" && two.length >= 2) {
          const by = t.includes("(an opening)") ? "an opening" : "a door";   // not-text: English, German by the code
          add(0, `${cap(roomName(two[0]))} and ${roomName(two[1])}: a second way between them (${by}), one way into every room allowed`, room, title, x);   // not-text: English, German by the code
        } else if (x.kind === "unreached") add(0, `${n}: no way in from the entrance`, room, title, x);   // not-text: English, German by the code
        else if (x.kind === "not_a_tree") add(1, "The doors and openings do not form one way into every room", null, title, x);   // not-text: English, German by the code
        break;
      }
      case "REACH":
        if (x.kind === "unreached") add(0, `${n}: cannot be reached from the entrance, no door or opening leads to it`, room, title, x);   // not-text: English, German by the code
        else if (x.kind === "no_entrance_room") add(1, "No room lies behind the entrance", null, title, x);   // not-text: English, German by the code
        break;
      case "OPENW":
      case "STUB": {
        const two = quoted2(t);
        if (v !== null && pr !== null && two.length >= 2) {
          const where = `between the ${roomName(two[0])} and the ${roomName(two[1])}`;   // not-text: English, German by the code
          if (x.rule === "OPENW") add(0, `The opening ${where}: ${len(v)} wide, at least ${len(pr)}`, room, title, x);   // not-text: English, German by the code
          else add(0, `The wall beside the opening ${where}: ${len(v)} long, at least ${len(pr)}`, room, title, x);   // not-text: English, German by the code
        }
        break;
      }
      case "FREE":
        if (v !== null && pr !== null) add(0, `${n}: the free-standing wall leaves ${len(v)} beside it, at least ${len(pr)}`, room, title, x);   // not-text: English, German by the code
        break;
      case "DOORW": {
        const door = `The door ${x.from ? `from the ${roomName(x.from)} ` : ""}into the ${n}`;   // not-text: English, German by the code
        if (v !== null && pr !== null) add(0, `${door}: ${plural(Math.trunc(v), "cell side")} wide (${len(v)}), it must be ${pr} (${len(pr)})`, room, title, x);   // not-text: English, German by the code
        else if (pr !== null) add(0, `${door}: a point, it must be ${pr} cell sides (${len(pr)})`, room, title, x);   // not-text: English, German by the code
        break;
      }
      case "R8":
        if (x.kind === "unreached") add(0, `${n}: not reachable from the entrance`, room, title, x);   // not-text: English, German by the code
        else if (x.kind === "entered_from_non_hub") {
          const frm = /entered from '([^'\s])'/.exec(t);
          add(0, `${n} is entered${frm ? ` through the ${roomName(frm[1])}` : ""}; it must be entered from the hall, living room or studio`, room, title, x);   // not-text: English, German by the code
        } else if (x.kind === "entrance_not_hub") {
          const allowed = /must be one of \[(.*)\]/.exec(t);
          const into = allowed ? `; it must open into the ${orList(allowed[1].split(",").map((s) => roomShort(s.trim().replace(/^'|'$/g, ""))))}` : "";   // not-text: English, German by the code
          add(1, `The entrance opens into the ${n}${into}`, room, title, x);   // not-text: English, German by the code
        }
        break;
      case "R11":
        if (typeof x.value === "string") add(1, `The entrance opens into a kitchen (the ${roomShort(x.value)}), never allowed`, null, title, x);   // not-text: English, German by the code
        break;
      case "R12": {
        const w = /spans (\d+) cell sides; it may take at most (\d+) \(([\d.]+) m/.exec(t);
        if (w) add(1, `The entrance is ${w[1]} cell sides wide (${len(+w[1])}), at most ${w[2]} (${w[3]} m)`, null, title, x);   // not-text: English, German by the code
        else if (t) add(1, `The entrance: ${t.replace(/^R12 (v\d+ )?/, "").replace(/^entrance /, "")}`, null, title, x);   // not-text: English, German by the code
        break;
      }
      case "DOOR": {
        const door = `The door ${x.from ? `from the ${roomName(x.from)} ` : ""}into the ${n}`;   // not-text: English, German by the code
        const sides = /\((\d+) entr(?:y|ies) at/.exec(t);
        const end = /door\.end_distance_grids ([\d.]+) \(needs >= ([\d.]+)\)/.exec(t);
        const fl = x.failed ?? [];
        if (x.kind === "not_on_a_side") add(0, `${door}: a point, draw it on 2 cell sides (${len(2)}) of the wall the two rooms share`, room, title, x);   // not-text: English, German by the code
        else if (x.kind === "not_on_shared_wall") add(0, `${door}: not on the wall the two rooms share`, room, title, x);   // not-text: English, German by the code
        else if (x.kind === "unknown_room") add(0, `${door}: it names a room the plan does not have`, room, title, x);   // not-text: English, German by the code
        else if (x.kind === "point") {
          const why = fl.includes("door.on_shared_run") ? "not on a wall the two rooms share"   // not-text: English, German by the code
            : fl.includes("door.run_grids") ? `on a wall shorter than ${len(2)}`   // not-text: English, German by the code
            : fl.includes("door.end_distance_grids") ? "too close to the end of the wall"   // not-text: English, German by the code
            : fl.includes("door.target_type") ? "it leads into an open kitchen" : "it names a room the plan does not have";   // not-text: English, German by the code
          add(0, `${door}: ${why}`, room, title, x);
        } else if (fl.includes("door.form") && sides) add(0, `${door}: ${plural(+sides[1], "cell side")}, it must be 2 (${len(2)}) of a wall the two rooms share`, room, title, x);   // not-text: English, German by the code
        else if (end) add(0, `${door}: ${len(+end[1])} from the end of the wall, at least ${len(+end[2])}`, room, title, x);   // not-text: English, German by the code
        else add(0, `${door}: ${(x.title ?? "not a valid door").replace(/^interior door: /, "")}`, room, title, x);   // not-text: English, German by the code
        break;
      }
      case "R1":
        if (x.kind === "missing" && x.missing) add(2, `A ${roomShort(x.missing)} is missing for the apartment type`, null, title, x);   // not-text: English, German by the code
        else if (x.kind === "kitchens" && v !== null) add(2, `Exactly one kitchen (Kitchen or Open kitchen), the plan has ${v}`, null, title, x);   // not-text: English, German by the code
        else if (x.extra?.length) {
          const k = new Map<string, number>();
          for (const e of x.extra) k.set(roomShort(e), (k.get(roomShort(e)) ?? 0) + 1);
          add(2, `More rooms than the apartment type has: ${andList([...k].map(([w, c]) => (c > 1 ? `${c} ${w}` : w)))}`, null, title, x);   // not-text: English, German by the code
        }
        break;
      case "F60":
      case "D1a":
        break;   // below, from the Furnisher's verdict
    }
  }
  // the furniture: the rooms where it finds no place, the score against its threshold
  const fu = check.furnisher ?? null;
  const furn = check.failures.filter((x) => x.rule === "F60" || x.rule === "D1a");
  const leaf = (k: string) => furn.find((x) => (x.failed ?? []).includes(k)) ?? null;
  const incomplete = leaf("apartment.furnisher.complete") ?? leaf("apartment.furn2.complete");
  const rooms = Object.entries(fu?.rooms ?? {}).filter(([, r]) => r.complete === false);
  if (incomplete) {
    for (const [ch, r] of rooms) {
      const steps = r.missing_steps ?? [];
      const s = num(r.score);
      add(0, `${roomName(ch)}: the furniture does not fit${steps.length ? `: no place for ${andList(steps)}` : s !== null ? ` (score ${a1(s)})` : ""}`, ch, titleOf(incomplete), incomplete);   // not-text: English, German by the code
    }
  }
  for (const x of furn) {
    const fl = x.failed ?? [];
    // explained: every failed condition named (a room not complete, the score below), the rule set's valid rules
    // being the lines above
    if (fl.every((k) => k === "ruleset:valid" || SCORE.includes(k) || (COMPLETE.includes(k) && rooms.length > 0)) && fl.length) {
      told.add(x);
      rules.add(x.rule);
    }
    if (!fl.some((k) => SCORE.includes(k))) continue;
    const thr = /apartment\.(?:furnisher|furn2)\.score \S+ \(needs >= ([\d.]+)\)/.exec(x.text ?? "");
    const s = num(fu?.score);
    const limit = thr ? +thr[1] : null;
    const low = fu && limit !== null
      ? Object.entries(fu.rooms).filter(([, r]) => num(r.score) !== null && (r.score as number) < limit).sort((a, b) => (a[1].score as number) - (b[1].score as number)).slice(0, 3)
      : [];
    const head = `Furniture score ${s !== null ? a1(s) : "not computed"}${limit !== null ? `, the threshold is ${a1(limit)}` : ""}`;   // not-text: English, German by the code
    add(2, low.length ? `${head}: lowest rooms ${low.map(([ch, r]) => `${roomName(ch)} ${Math.round(r.score as number)}${r.missing_optional_words ? ` (${r.missing_optional_words})` : ""}`).join(", ")}` : head, low.length ? low[0][0] : null, titleOf(x), x);   // not-text: English, German by the code
  }
  // a failing item the words above do not know: the rule's own title and the check's values
  for (const x of check.failures) {
    if (told.has(x)) continue;
    const detail = (x.text ?? "").split("): ").slice(1).join("): ") || (x.text ?? "");
    const lead = x.room ? `${roomName(x.room, x.room_type)}: ` : "";
    add(3, `${lead}${cap(x.title ?? x.rule)}${detail ? ` (${detail})` : ""}`, x.room ?? null, lineOf(x.rule)?.title ?? null, x);
  }
  // a line not met that no item explains: its title, with what the check says of it
  const titled = new Set(out.map((o) => o.p.title));
  // a rule two failed lines share (two ticked lines that add the same rule): its words carry one line's title, so the
  // other line is named by its own title (H208)
  const shared = new Set(failed.flatMap((f) => f.rules ?? []).filter((r) => failed.filter((g) => (g.rules ?? []).includes(r)).length > 1));
  for (const f of failed) {
    if (f.parts?.length) {
      // judged by the studio: the server's own words as they are, a quoted letter never replaced by the room's name
      // ("Loggia 'z' has 7 m², above 5 m² for 2 rooms"); an answer without its lines: the reasons under the line's title
      const lines = (check.problems ?? []).filter((p) => p.line === f.id && p.text);
      const lead = (f.room ? name(f.room) : null) ?? f.title;
      if (lines.length) for (const p of lines) add(3, p.text!, p.room ?? null, p.title ?? null, null);
      else for (const w of f.parts) add(3, `${lead}: ${f.no_verdict ? `no verdict (${w})` : w}`, f.room ?? null, null, null);   // not-text: English, German by the code
      continue;
    }
    if ((f.rules ?? []).some((r) => rules.has(r) && !shared.has(r)) || titled.has(f.title)) continue;
    const why = f.why && !/^[A-Z][\w']*(, [A-Z][\w']*)*: /.test(f.why) ? f.why : null;
    const quoted = why ? /'([^'\s])'/.exec(why) : null;
    const text = why ? why.replace(/'([^'\s])'/g, (_m, ch: string) => name(ch) ?? ch) : null;
    const own = (f.rules ?? []).some((r) => shared.has(r)) ? f.title : null;   // the line of a shared rule keeps its title
    add(3, text ? `${f.title}: ${text}` : f.title, quoted && name(quoted[1]) ? quoted[1] : null, own, null);
  }
  return out.sort((x, y) => x.rank - y.rank).map((o) => o.p);
}

/** The rooms the Furnisher lets do without a piece, one line each with its points off (H212, IN49: the dining table
 *  of a 1-room apartment's living room): "Living room: no dining table, 10 points off the room score". Notes, not
 *  problems: such a room counts as furnished. `name`: the room's label, null for a letter the plan no longer has (the
 *  letter is then shown). As `problem_words.furniture_notes`. */
export function furnitureNotes(check: Verdict | null, name: (ch: string) => string | null): string[] {
  const out: string[] = [];
  for (const [ch, r] of Object.entries(check?.furnisher?.rooms ?? {})) {
    if (r && r.missing_optional_words) out.push(`${name(ch) ?? ch}: ${r.missing_optional_words}`);
  }
  return out;
}

/** The card's tone: waiting, valid with the target met, valid without, not valid. */
export function cardTone(v: CheckView | null): "wait" | "ok" | "mid" | "bad" {
  if (!v || v.state !== "done") return v?.problems.length ? "bad" : "wait";
  if (v.problems.length) return "bad";
  return v.check?.valid ? (v.check.target_met ? "ok" : "mid") : "bad";
}

/** The card's one line, part by part: the apartment, where the edit started, the steps, the verdict in words, the net
 *  area, the type as drawn, the furniture score and the hall share (the last four once a check gave them). */
export function cardHead(c: { apartment: string; variant: string | null; steps: number; view: CheckView | null }): string[] {
  const v = c.view;
  const t = tx();
  const out = [c.apartment, c.variant ? t.fromVariant(c.variant) : t.fromOneRoom, t.steps(c.steps), verdictWords(v?.state ?? null, v?.check ?? null, v?.problems ?? [])];
  const b = v?.bar ?? {};
  if (typeof b.net_area_m2 === "number") out.push(t.area(b.net_area_m2));
  if (b.type_drawn) out.push(b.type_briefed && b.type_briefed !== b.type_drawn ? t.typeBriefed(b.type_drawn, b.type_briefed) : t.aptTypeName(b.type_drawn));
  if (typeof b.furniture_score === "number") out.push(t.furnitureScore(Math.round(b.furniture_score)));
  if (typeof b.circulation_share === "number") out.push(t.hallShare(Math.round(b.circulation_share * 100)));
  return out;
}

/** The card's second line: what the last step said (a door dropped, the entrance moved), why it was refused, the
 *  note of an old draft, the flags on the architect's furniture, a check that failed, every room named as the canvas names
 *  it (`asShown`). Empty: no second line. */
export function cardNotes(n: { resumed: string | null; notes: readonly string[]; refused: string | null; flags: readonly string[]; error: string | null; furniture?: readonly string[] }): string[] {
  const out: string[] = [];
  if (n.refused) out.push(tx().notDone(asShown(n.refused)));
  for (const x0 of n.notes) {
    const x = asShown(x0);
    out.push(`${x[0].toUpperCase()}${x.slice(1)}.`);
  }
  if (n.resumed) out.push(`${n.resumed[0].toUpperCase()}${n.resumed.slice(1)}.`);
  for (const f of n.flags) out.push(asShown(f));
  for (const f of n.furniture ?? []) out.push(`${asShown(f)}.`);    // H212: a room that does without a piece
  if (n.error) out.push(tx().checkFailedWhy(n.error));
  return out;
}

/** A flag on a piece of the architect's furniture in the card's words ("The bed in the bedroom crosses a wall of the
 *  bedroom"). */
export function flagWords(piece: string, room: string, why: readonly string[]): string {
  return tx().flag(piece, room, why);
}

// ── the names the canvas shows ──

/** The canvas's word for each room type whose name differs from it (`design/model.ts` roomShort: Corridor is the Hall,
 *  Children the Child, Living room the Living, Bathroom the Bath, an Open kitchen the Kitchen; WC keeps its capitals). */
const SHOWN: Record<string, string> = Object.fromEntries(
  ROOM_TYPES.map((t) => {
    const s = roomShort(t);
    return [t.toLowerCase(), s === s.toUpperCase() ? s : s.toLowerCase()];
  }).filter(([a, b]) => a !== b),
);
const SHOWN_RE = new RegExp("\\b(the|new|made a) (" + Object.keys(SHOWN).sort((a, b) => b.length - a.length).join("|") + ")\\b", "gi");

/** Words of the editor's model (P1 names rooms by their legend type: "the corridor would be one grid step (0.625 m)
 *  wide") with every room named as the canvas labels it ("the hall would be ..."): a type after "the", "new" or
 *  "made a" (a room, a new room, a retyped room); other words ("an open kitchen zone gets no door", "a core or a
 *  corridor") stay. Applied at the page edge, wherever the architect reads them: notes, stop reasons, flags, step words. */
export function asShown(text: string): string {
  return text.replace(SHOWN_RE, (_m, lead: string, w: string) => `${lead} ${SHOWN[w.toLowerCase()]}`);
}

/** The items of a type list (a room's chip, the chooser of a new room): the nine room types and the ticked zone types,
 *  each with the name the canvas labels it with; the open kitchen, labelled Kitchen as on the canvas, is told from the
 *  kitchen by its tag "open". */
export function typeItems(types: readonly string[], zones: readonly string[]): { value: string; label: string; tag: string | null }[] {
  return [
    ...types.map((t) => ({ value: t, label: tx().typeLabel(roomShort(t), t), tag: t === "Open kitchen" ? tx().tagOpen : null })),   // not-text: a room type id
    ...zones.map((t) => ({ value: t, label: t, tag: tx().tagZone })),
  ];
}

// ── outside: the walls preview and the walls card (EDITOR.md 2.8, 3.6, 3.7; package P5) ──

/** An apartment's row of a walls preview (`subedit.apply`): its type and area now, the mix's range for its type, what
 *  changed. */
export type PreviewApt = {
  id: string;
  floor: number;
  unit: string;
  type: string;
  area: number;
  range: { min: number | null; max: number | null; inside: boolean | null };
  outline: boolean;
  retyped: boolean;
  entrance_moved: boolean;
  changed: boolean;
};
export type MixType = { id: string; name: string; color?: string; minArea: number; maxArea: number };
/** A unit of a previewed floor (her ExportedUnit: rings in the floor's own frame, metres). */
export type PreviewUnit = { id: string; typeId?: string; typeName?: string | null; area?: number; rings: { x: number; y: number }[][]; entrance?: { a: { x: number; y: number }; b: { x: number; y: number }; inward?: { x: number; y: number } } | null };
/** `walls_preview`'s answer: the changed floors, the apartments, the refused ops with their reasons, notes, where each
 *  apartment's entrance can go (2 cell sides each, metres) and the mix's types. */
export type FloorPreview = {
  from: string;
  floors: { floor: number; units: PreviewUnit[] }[];
  apartments: PreviewApt[];
  problems: { op: number; why: string }[];
  refused: number[];
  notes: { op: number; note: string }[];
  changed: string[];
  entrances: Record<string, [[number, number], [number, number]][]>;
  types: MixType[];
};

/** Where a walls preview goes and how: the project, the subdivision, her export of it for a subdivision the server holds
 *  none of (sent once the server asks for it, then with every request). */
export type PreviewWhere = { folder: string; from: string; doc?: (() => unknown) | null };

/** Asks `walls_preview` for one list of ops at a time: while a request is in flight a newer list waits (replacing any
 *  list waiting before it), so a drag never queues more than one preview and the server always gets the latest. Every
 *  answer is handed back with the tag it was asked with (the caller keeps what each step of a drag was told); a failed
 *  request hands back its error. */
export class Previewer {
  sendDoc = false;
  private busy = false;
  private waiting: { ops: unknown[]; tag: unknown } | null = null;
  private stopped = false;
  sent = 0;
  constructor(
    private io: Pick<Io, "call">,
    private where: PreviewWhere,
    private onAnswer: (tag: unknown, a: FloorPreview) => void,
    private onError: (tag: unknown, error: string) => void,
  ) {}

  ask(ops: unknown[], tag: unknown): void {
    if (this.stopped) return;
    if (this.busy) {
      this.waiting = { ops, tag };
      return;
    }
    void this.send(ops, tag);
  }

  private async send(ops: unknown[], tag: unknown): Promise<void> {
    this.busy = true;
    let cur: { ops: unknown[]; tag: unknown } | null = { ops, tag };
    while (cur && !this.stopped) {
      await this.once(cur.ops, cur.tag);
      cur = this.waiting;
      this.waiting = null;
    }
    this.busy = false;
  }

  private async once(ops: unknown[], tag: unknown): Promise<void> {
    this.sent++;
    const w = this.where;
    try {
      const body: Record<string, unknown> = { folder: w.folder, from: w.from, ops };
      if (this.sendDoc && w.doc) body.doc = w.doc();
      const a = await this.io.call<FloorPreview>("walls_preview", body);
      if (!this.stopped) this.onAnswer(tag, a);
    } catch (e) {
      const msg = errText(e);
      if (!this.sendDoc && w.doc && /export\.json/.test(msg)) {
        this.sendDoc = true;   // the subdivision has no export on the server: send hers, now and from now on
        await this.once(ops, tag);
        return;
      }
      if (!this.stopped) this.onError(tag, msg);
    }
  }

  stop() {
    this.stopped = true;
    this.waiting = null;
  }
}

/** Four lines of the walls card. The constants are their English (a test reads them); the page reads the functions,
 *  which follow the language shown. */
export const RANGE_NOTE = EN.rangeNote;
export const OUTSIDE_RANGE = EN.outsideRange;
export const ENTER_REFUSED = EN.enterRefused;
export const NOT_OFFERED = EN.notOffered;
export const rangeNote = (): string => tx().rangeNote;
export const outsideRange = (): string => tx().outsideRange;
export const enterRefused = (): string => tx().enterRefused;
export const notOffered = (): string => tx().notOffered;

/** An apartment's chip outside, part by part: `F2-03 · 3r ▾ · 71.9 m²`. */
export const aptChip = (a: { id: string; type: string | null; area: number | null }): [string, string, string] => [a.id, a.type ? tx().aptTypeName(a.type) : tx().noType, tx().areaOrDash(a.area)];

/** The mix's types for an apartment's type list, each with its range as information, the current one marked. */
export function typeChoices(types: readonly MixType[], current: string | null): { name: string; range: string; on: boolean }[] {
  return types.map((t) => ({ name: t.name, range: tx().rangeTo(t.minArea, t.maxArea), on: t.name === current || t.id === current }));
}

/** The walls card's rows: per apartment the preview names changed, `F2-03 3r · 71.9 m² (mix 60 to 80 m²)`, whether it
 *  lies outside its range, and whether its design follows ("its rooms follow"), stays as it was (faded, with the
 *  reason) or there is none. */
export type WallsRow = { id: string; text: string; outside: boolean; follow: string | null };
export function wallsRows(apts: readonly PreviewApt[], carry: { carry: Record<string, unknown>; notCarried: { apartment: string; why: string }[] } | null): WallsRow[] {
  return apts
    .filter((a) => a.changed)
    .map((a) => {
      const r = a.range;
      const mix = r.min !== null && r.max !== null ? tx().mixRange(r.min, r.max) : "";
      const nc = carry?.notCarried.find((x) => x.apartment === a.id);
      const follow = carry && a.id in carry.carry ? tx().roomsFollow : nc ? tx().designStays(nc.why) : null;
      return { id: a.id, text: `${a.id} ${tx().aptTypeName(a.type)} · ${tx().areaOrDash(a.area)}${mix}`, outside: r.inside === false, follow };
    });
}

/** The walls card's head: `Walls of S1 · 3 steps`. */
export const wallsHead = (sid: string, steps: number): [string, string] => [tx().wallsOf(sid), tx().steps(steps)];

/** The words after a walls save: the new subdivision, the rooms that followed, those that did not, the designs that no
 *  longer fit. */
export function savedWords(r: { id: string; from: string; again?: boolean; not_fitting?: string[]; carried?: { apartment: string }[]; not_carried?: { apartment: string; why: string }[] }): string {
  const c = (r.carried ?? []).map((x) => x.apartment);
  const n = (r.not_carried ?? []).map((x) => x.apartment);
  const f = (r.not_fitting ?? []).filter((a) => !c.includes(a));
  return tx().saved({ id: r.id, from: r.from, again: r.again, carried: c, notCarried: n, notFitting: f });
}
