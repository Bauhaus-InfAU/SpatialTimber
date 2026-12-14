// Tools agents write (decision DP23; STEP2.md section 5, WP5): the card `T<n>` of a tool an agent proposed, shown in the
// chat as a message of its job, with "Add to toolbox" and "Not now" (no Add when a check failed; no review step, AP23);
// the label of a Numbers row a project tool computes; the marks of numbers an agent's own script computed, for the job
// sheet. The server's answers: `tools` (cards), `tool_add`, `tool_dismiss`, `tool_file` (toolbox.py).
import { BASE } from "./urls";

export type ToolCheck = { id: string; title: string; ok: boolean; detail: string };
export type ToolTest = {
  design: string;
  expect: Record<string, unknown>;
  got: Record<string, unknown>;
  tolerance?: number | null;
  why?: string | null;
  ok: boolean;
  error?: string | null;
  picture_url?: string | null;
};
export type ToolCard = {
  id: string;
  job: string;
  job_title?: string | null;
  state: "open" | "added" | "dismissed" | "broken";
  ok: boolean;
  name: string | null;
  title: string | null;
  explains: string | null;
  serves: { file: string | null; id: string; new: boolean; line: string | null; title: string | null };
  output: { headline?: string; unit?: string; kind?: string; better?: string | null };
  tests: ToolTest[];
  checks: ToolCheck[];
  designs: number;
  script: string | null;
  script_url?: string | null;
  version: number;
  replaces: number | null;
  at: string | null;
  turn?: number | null;
  added: { v: number; at: string; brief?: { file: string; id: string; text: string } | null } | null;
  dismissed: string | null;
  error?: string;
};
export type ToolItem = { kind: "tool"; card: ToolCard };

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const str = (x: unknown): string | null => (typeof x === "string" ? x : null);

/** The cards of the `tools` route (or of chat_state's `tools`), cleaned: a card without an id or job is left out. */
export function normToolCards(raw: unknown): ToolCard[] {
  const list = Array.isArray(raw) ? raw : Array.isArray(obj(raw)?.cards) ? (obj(raw)!.cards as unknown[]) : [];
  const out: ToolCard[] = [];
  for (const x of list) {
    const c = obj(x);
    if (!c || !str(c.id) || !str(c.job)) continue;
    const sv = obj(c.serves) ?? {};
    out.push({
      id: c.id as string,
      job: c.job as string,
      job_title: str(c.job_title),
      state: (["open", "added", "dismissed", "broken"].includes(String(c.state)) ? c.state : "broken") as ToolCard["state"],
      ok: c.ok === true,
      name: str(c.name),
      title: str(c.title),
      explains: str(c.explains),
      serves: { file: str(sv.file), id: str(sv.id) ?? "", new: sv.new === true, line: str(sv.line), title: str(sv.title) },
      output: (obj(c.output) ?? {}) as ToolCard["output"],
      tests: (Array.isArray(c.tests) ? c.tests : []).map((t) => (obj(t) ?? {}) as unknown as ToolTest),
      checks: (Array.isArray(c.checks) ? c.checks : []).map((t) => (obj(t) ?? {}) as unknown as ToolCheck),
      designs: typeof c.designs === "number" ? c.designs : 0,
      script: str(c.script),
      script_url: str(c.script_url),
      version: typeof c.version === "number" ? c.version : 1,
      replaces: typeof c.replaces === "number" ? c.replaces : null,
      at: str(c.at),
      turn: typeof c.turn === "number" ? c.turn : null,
      added: (obj(c.added) as ToolCard["added"]) ?? null,
      dismissed: str(c.dismissed),
      error: str(c.error) ?? undefined,
    });
  }
  return out;
}

/** What the card offers: Add only for an open card whose checks all passed (no Add when a check fails), Not now for an
 *  open card. */
export function cardActions(c: ToolCard): { add: boolean; notNow: boolean } {
  return { add: c.state === "open" && c.ok, notNow: c.state === "open" };
}

/** `name@v`: how every number of a project tool names it. */
export const toolTag = (name: string | null, v: number) => `${name ?? "tool"}@${v}`;

/** The card's state in a few words. */
export function cardStatus(c: ToolCard): string {
  if (c.state === "added") return `Added to the toolbox as ${toolTag(c.name, c.added?.v ?? c.version)}`;
  if (c.state === "dismissed") return "Not now";
  if (c.state === "broken") return `This card could not be read${c.error ? `: ${c.error}` : ""}`;
  const failed = c.checks.filter((x) => !x.ok);
  if (failed.length) return `${failed.length} of ${c.checks.length} checks failed, so it cannot be added`;
  return c.replaces ? `All checks passed; it would replace version ${c.replaces} as version ${c.version}` : "All checks passed";
}

/** The line the tool serves, in words. */
export function lineWords(c: ToolCard): string {
  const file = c.serves.file === "criteria" ? "criteria" : "measures";
  if (c.serves.new) return `A new ${file} line: ${stripBold(c.serves.line ?? c.serves.title ?? "")}`;
  return `The ${file} line ${c.serves.title ? `"${stripBold(c.serves.title)}"` : c.serves.id}`;
}

export const stripBold = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/^- \[[ xX]\]\s*/, "").trim();

function fmt(v: unknown): string {
  if (v === null || v === undefined) return "none";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 10000) / 10000);
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v);
}

/** `rooms 2, share 0`: the fields of a test's expectation, with the given values (`expect` or `got`). */
export function fieldsWords(fields: string[], values: Record<string, unknown> | null | undefined): string {
  return fields.map((k) => `${k} ${fmt(values?.[k])}`).join(", ");
}

/** The tests of a card as rows: the design, its picture, the agent's value worked out by hand, the script's value. */
export function testRows(c: ToolCard): { design: string; picture: string | null; agent: string; script: string; ok: boolean; why: string | null }[] {
  return c.tests.map((t) => {
    const fields = Object.keys(t.expect ?? {});
    return {
      design: t.design,
      picture: t.picture_url ?? null,
      agent: fieldsWords(fields, t.expect),
      script: t.error ? `error: ${t.error}` : fieldsWords(fields, t.got),
      ok: !!t.ok,
      why: t.why ?? null,
    };
  });
}

/** The tool cards placed among the chat's messages by time (a card at its job's end), newest last; `timeOf` gives the
 *  time of the other items (a turn's `at`, a job card's `at`, a question's `asked`). */
export function placeToolCards<T>(items: T[], cards: ToolCard[], timeOf: (x: T) => number): (T | ToolItem)[] {
  const out: (T | ToolItem)[] = [...items];
  const when = (c: ToolCard) => {
    const t = Date.parse(c.at ?? "");
    return Number.isFinite(t) ? t : Infinity;          // a card without a time goes last
  };
  const sorted = [...cards].sort((a, b) => when(a) - when(b) || 0);
  for (const c of sorted) {
    const at = Date.parse(c.at ?? "");
    let i = out.length;
    if (Number.isFinite(at)) {
      i = out.findIndex((x) => {
        const t = (x as ToolItem).kind === "tool" ? Date.parse((x as ToolItem).card.at ?? "") : timeOf(x as T);
        return Number.isFinite(t) && t > at;
      });
      if (i < 0) i = out.length;
    }
    out.splice(i, 0, { kind: "tool", card: c });
  }
  return out;
}

/** The label of a Numbers row a project tool computes: "the project's tool hall_share@1" (or null). */
export function toolLabel(r: { from?: string | null; tool?: string | null }): string | null {
  return r.from === "project tool" ? `the project's tool ${r.tool ?? ""}`.trim() : null;
}

/** A number an agent marked as computed by its own script (STEP2.md section 5.2), for the job sheet. */
export type ScriptMark = { plan: string; what: string; name: string; run: number | null; ok: boolean; words: string };

type Mark = { how?: string; script?: { name?: string; run?: number } | null; script_claimed?: { name?: string; run?: number } | null; problem?: string };

/** Every script mark of a job's plans (`details[<proposal>].design`: `items` and `measures_how`), held or not. */
export function scriptMarks(details: Record<string, { design?: unknown } | undefined> | null | undefined): ScriptMark[] {
  const out: ScriptMark[] = [];
  const seen = new Set<string>();
  for (const [pid, d] of Object.entries(details ?? {})) {
    const des = obj(d?.design);
    const plan = pid.split("/").slice(-2).join("/");
    if (!des || seen.has(plan)) continue;          // the page keeps a plan's details under its whole id and its short one
    seen.add(plan);
    const take = (what: string, m: Mark) => {
      if (m.how === "script" && m.script?.name) {
        out.push({ plan, what, name: m.script.name, run: m.script.run ?? null, ok: true,
          words: `computed by the agent's own script ${m.script.name} (run ${m.script.run})` });
      } else if (m.script_claimed?.name) {
        out.push({ plan, what, name: m.script_claimed.name, run: m.script_claimed.run ?? null, ok: false,
          words: `marked as the agent's script ${m.script_claimed.name} (run ${m.script_claimed.run}), but ${m.problem ?? "that run was not found"}: shown as the agent's judgement` });
      }
    };
    for (const it of Array.isArray(des.items) ? des.items : []) {
      const o = obj(it);
      if (o) take(`${str(o.file) ?? "line"} ${str(o.id) ?? ""}`.trim(), o as Mark);
    }
    for (const [mid, h] of Object.entries(obj(des.measures_how) ?? {})) {
      const o = obj(h);
      if (o) take(`measure ${mid}`, o as Mark);
    }
  }
  return out;
}

/** The URL of a file of a recorded script run under the job's `result/scripts/` (`script.py`, `output.txt`). */
export function scriptFileUrl(folder: string, job: string, name: string, run: number, file: "script.py" | "output.txt"): string {
  const q = new URLSearchParams({ folder, job, path: `scripts/${name}/${run}/${file}` });
  return `${BASE}/tool_file?${q.toString()}`;
}
