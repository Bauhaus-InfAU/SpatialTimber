// The project's own tools beyond their cards (decision DP23; STEP2.md sections 5.3 and 7, H068): the list of the
// toolbox for the Documents panel ("Tools of this project": every tool, its current version, the line it serves, older
// versions, Open with the explanation, the checks and the script through `tool_file`), and the verdict of a tool that
// serves a criteria line (a project check), shown beside the floorplan tools' check in the job sheet and the edit bar.
// A project check never changes `valid` or the check's words, which stay the floorplan tools'.
import { BASE } from "./urls";
import { fileLabel } from "../brief/model";
import { settingsNow } from "./settings";
import type { Names } from "./settings";

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const str = (x: unknown): string | null => (typeof x === "string" ? x : null);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

// ── the toolbox (the `tools` route's `toolbox`) ──

export type ToolVersion = { v: number; tag: string; current: boolean; title: string | null; added: string | null; job: string | null; card: string | null; sha256: string | null };
export type ToolboxTool = {
  name: string;
  v: number;
  tag: string;
  title: string | null;
  serves: { file: "measures" | "criteria"; id: string | null; inBrief: boolean; ticked: boolean | null; title: string | null; text: string | null };
  added: string | null;
  job: string | null;
  card: string | null;
  versions: ToolVersion[];
};

/** The `toolbox` of the `tools` route, cleaned: a tool without a name or version is left out, versions newest first. */
export function normToolbox(raw: unknown): ToolboxTool[] {
  const list = Array.isArray(raw) ? raw : Array.isArray(obj(raw)?.toolbox) ? (obj(raw)!.toolbox as unknown[]) : [];
  const out: ToolboxTool[] = [];
  for (const x of list) {
    const t = obj(x);
    const name = str(t?.name);
    const v = num(t?.v);
    if (!t || !name || v === null) continue;
    const sv = obj(t.serves) ?? {};
    const versions = (Array.isArray(t.versions) ? t.versions : [])
      .map((y) => obj(y))
      .filter((y): y is Record<string, unknown> => !!y && num(y.v) !== null)
      .map((y) => ({
        v: y.v as number, tag: str(y.tag) ?? `${name}@${y.v}`, current: y.current === true || y.v === v, title: str(y.title),
        added: str(y.added), job: str(y.job), card: str(y.card), sha256: str(y.sha256),
      }))
      .sort((a, b) => b.v - a.v);
    out.push({
      name, v, tag: str(t.tag) ?? `${name}@${v}`, title: str(t.title),
      serves: {
        file: sv.file === "criteria" ? "criteria" : "measures", id: str(sv.id), inBrief: sv.in_brief === true,
        ticked: typeof sv.ticked === "boolean" ? sv.ticked : null, title: str(sv.title), text: str(sv.text),
      },
      added: str(t.added), job: str(t.job), card: str(t.card),
      versions: versions.length ? versions : [{ v, tag: `${name}@${v}`, current: true, title: str(t.title), added: str(t.added), job: str(t.job), card: str(t.card), sha256: null }],
    });
  }
  return out;
}

const plain = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\s+/g, " ").trim();

/** The line a tool serves in words: "Criteria: Bedroom size. Every bedroom has at least 8 m²." (or why it is not shown). */
export function servesWords(t: Pick<ToolboxTool, "serves">, names: Names = settingsNow().names): string {
  const file = fileLabel(t.serves.file === "criteria" ? "criteria" : "measures", names);
  if (!t.serves.inBrief) return `${file}: the line ${t.serves.id ?? "?"} is no longer in the ${names.knowledge}`;
  const text = plain(t.serves.text ?? t.serves.title ?? t.serves.id ?? "");
  return `${file}: ${text}${t.serves.ticked === false ? " (not ticked, so not used)" : ""}`;
}

/** The older versions of a tool (every version but the current one), newest first. */
export const olderVersions = (t: ToolboxTool): ToolVersion[] => t.versions.filter((x) => !x.current && x.v !== t.v);

const day = (s: string | null | undefined) => (s ? s.replace("T", " ").slice(0, 16) : "");

/** Where a version came from: "added 2026-10-19 10:00 from J3 (card T1)". */
export function versionWords(x: Pick<ToolVersion, "added" | "job" | "card">): string {
  return [x.added ? `added ${day(x.added)}` : null, x.job ? `from ${x.job}` : null, x.card ? `(card ${x.card})` : null].filter(Boolean).join(" ");
}

/** The empty state of the Tools part, in plain words (with the names of the settings). */
export const noTools = (names: Names = settingsNow().names): string =>
  `None yet. When a ${names.task}'s agent proposes a tool that computes a line of the ${names.knowledge}, its card in the chat offers "Add to toolbox"; the tools you add are listed here.`;

/** The URL of a file of a tool's version (`tool.json`, `checks.json`, `tool.py`) through `tool_file`. */
export function toolVersionFileUrl(folder: string, name: string, v: number, path: "tool.json" | "checks.json" | "tool.py"): string {
  const q = new URLSearchParams({ folder, tool: name, v: String(v), path });
  return `${BASE}/tool_file?${q.toString()}`;
}

export type OpenedCheck = { id: string; title: string; ok: boolean; detail: string };
export type OpenedTool = { explains: string | null; checks: OpenedCheck[]; ok: boolean | null; script: string | null };

/** What Open shows of a version, from its three files (each may be missing: null). */
export function openedTool(toolJson: unknown, checksJson: unknown, script: string | null): OpenedTool {
  const t = obj(toolJson) ?? {};
  const c = obj(checksJson) ?? {};
  const checks = (Array.isArray(c.checks) ? c.checks : [])
    .map((x) => obj(x))
    .filter((x): x is Record<string, unknown> => !!x)
    .map((x) => ({ id: str(x.id) ?? "", title: str(x.title) ?? str(x.id) ?? "", ok: x.ok === true, detail: str(x.detail) ?? "" }));
  return { explains: str(t.explains), checks, ok: typeof c.ok === "boolean" ? c.ok : null, script };
}

// ── a project check (the verdict of a tool serving a criteria line) ──

export type ProjectCheckState = "met" | "not met" | "no verdict" | "could not run" | "computing";
export type ProjectCheck = {
  tool: string | null;
  state: ProjectCheckState;
  reason: "refused" | "timed out" | "error" | null;
  value: number | string | boolean | null;
  unit: string;
  stale: boolean;
  words: string;
  line: { id: string | null; title: string | null };
};

const STATES: ProjectCheckState[] = ["met", "not met", "no verdict", "could not run", "computing"];

/** The `project_checks` of a sheet's plan, or the `checks` of the edit bar's `project`, cleaned. */
export function normProjectChecks(raw: unknown): ProjectCheck[] {
  const out: ProjectCheck[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const c = obj(x);
    if (!c) continue;
    const state = (STATES as string[]).includes(String(c.state)) ? (c.state as ProjectCheckState) : "could not run";
    const line = obj(c.line) ?? {};
    const v = c.value;
    out.push({
      tool: str(c.tool), state,
      reason: c.reason === "refused" || c.reason === "timed out" || c.reason === "error" ? c.reason : null,
      value: typeof v === "number" || typeof v === "string" || typeof v === "boolean" ? v : null,
      unit: str(c.unit) ?? "", stale: c.stale === true,
      words: str(c.words) ?? `the project's tool ${str(c.tool) ?? ""}: ${state}`.replace(/\s+:/, ":"),
      line: { id: str(line.id), title: str(line.title) },
    });
  }
  return out;
}

/** The tone of a project check: ok (met), bad (not met), off (it could not run or gave no verdict), wait (computing). */
export function projectTone(c: Pick<ProjectCheck, "state">): "ok" | "bad" | "off" | "wait" {
  if (c.state === "met") return "ok";
  if (c.state === "not met") return "bad";
  if (c.state === "computing") return "wait";
  return "off";
}

/** A plan's project checks are still computing, or shown from an older version while the current one computes (the
 *  sheet reads itself again). */
export const computing = (cs: readonly Pick<ProjectCheck, "state" | "stale">[]) => cs.some((c) => c.state === "computing" || c.stale);

/** The edit bar's `project` answer of `edit_state`. */
export type ProjectAnswer = { seq: number | null; state: string; checks: unknown[]; error: string | null } | null;

/** What the edit bar shows of the project checks for step `seq`: the newest verdicts when they belong to this step,
 *  else the last shown ones marked as checking; `ended` tells the poll it may stop. */
export function barProject(prev: { checks: ProjectCheck[] } | null, a: ProjectAnswer, seq: number): { checks: ProjectCheck[]; checking: boolean; error: string | null; ended: boolean } {
  if (!a) return { checks: [], checking: false, error: null, ended: true };
  const mine = a.seq === seq;
  if (mine && a.state === "done") return { checks: normProjectChecks(a.checks), checking: false, error: null, ended: true };
  if (mine && a.state === "failed") return { checks: [], checking: false, error: a.error ?? "the measure worker stopped", ended: true };
  return { checks: prev?.checks ?? [], checking: true, error: null, ended: false };
}
