// The one brief of a studio project (AP10) as the server reads it from <project>/brief/ (copied from
// studio/src/brief/model.ts and changed here only: one brief for every apartment, no message to the designer; the
// instructions of a job take its place). Pure helpers only; the panel imports them, the tests run them headless.

import { settingsNow } from "../studio/settings";
import type { Names } from "../studio/settings";

export const FILES = ["criteria", "goals", "strategies", "measures"] as const;
export type FileId = (typeof FILES)[number];
/** The criteria belong to the brief and are shown in step 1; the design knowledge holds the other three (IN75, R1). */
export const BRIEF_FILES: readonly FileId[] = ["criteria"];
export const KNOWLEDGE_FILES: readonly FileId[] = ["goals", "strategies", "measures"];

const FIXED_LABEL: Record<string, string> = { criteria: "Criteria", goals: "Goals", strategies: "Strategies" };
/** The four files as the architect reads them; the measures carry the name of the Numbers panel (the setting `names.numbers`,
 *  "Design performance" by default; H084, H087). */
export const fileLabel = (f: string, names: Pick<Names, "performance"> = settingsNow().names): string => (f === "measures" ? names.performance : FIXED_LABEL[f] ?? f);
/** What an entry of each file is called (IN121, H355): the actions say "Add a goal", never "a line". */
export const ENTRY: Record<FileId, { one: string; many: string }> = {
  criteria: { one: "criterion", many: "criteria" },
  goals: { one: "goal", many: "goals" },
  strategies: { one: "strategy", many: "strategies" },
  measures: { one: "measure", many: "measures" },
};
/** "1 goal", "3 goals". */
export const entries = (f: FileId, n: number): string => `${n} ${n === 1 ? ENTRY[f].one : ENTRY[f].many}`;

/** The one plain sentence over a file that differs from the standard (IN121, H355), or null when nothing needs saying
 *  (the file follows the standard). `use` says whether "Use the standard" follows it. */
export function standardSentence(s: StandardFile | undefined, f: FileId): { text: string; use: boolean } | null {
  if (!s || s.state === "follows") return null;
  const what = ENTRY[f].many;
  if (s.state === "missing") return { text: `This project has no ${what} file.`, use: true };
  const n = s.differs.length;
  const since = s.standard_changed_since === true ? " The standard has changed since." : "";
  return { text: `This project's ${what} differ from the standard${n ? ` (${n} ${n === 1 ? "change" : "changes"})` : ""}.${since}`, use: true };
}

export const FILE_HINT: Record<FileId, string> = {
  criteria: "must hold, yes or no",
  goals: "directions for a good layout",
  strategies: "rules of thumb",
  measures: "numbers reported for a plan",
};

export type Segment = { t: string } | { b: string };
/** A checklist line as the server reads it. `text` is everything between the tick box and the id; `title`, `titled`
 * and `sentence` (DP22) come from the server, and the panel derives them from `text` with the same rule where they are
 * missing (`itemView`). `master_title`: the master's title of an untitled line that is the master's line. */
export type Item = {
  kind: "item";
  id: string;
  ticked: boolean;
  text: string;
  segments: Segment[];
  line: number;
  origin: "master" | "changed" | "own";
  master_text?: string;
  title?: string;
  titled?: boolean;
  sentence?: string;
  master_title?: string;
};
export type Block = { kind: "heading"; level: number; text: string } | { kind: "para"; text: string } | Item;
export type DesignFile = { title: string; intro: string[]; blocks: Block[]; counts: { ticked: number; total: number } };

/** POST brief_read: the four files as the panel shows them; `{same: true}` while unchanged since `stamp`. */
export type BriefView = {
  exists?: boolean;
  same?: boolean;
  files?: Record<FileId, DesignFile>;
  missing?: string[];
  ids_given?: string[];
  stamp?: string;
  chat_running?: boolean;
  /** each file against the repo's standard (IN75, stc_studio.standard.state) */
  standard?: StandardView;
  /** what enforces each criteria line and the stamp of the last criteria change (IN108, IN109; criteria_checks.view) */
  checks?: ChecksView;
};

/** The summary of a check tried on the archive (criteria_checks.trial / after_agent). */
export type CheckSummary = {
  ok: boolean;
  words: string;
  words_brief?: string;
  interiors?: number;
  meet?: number;
  fail?: number;
  no_verdict?: number;
  fails?: { id: string; apt_type?: string; value: string }[];
  brief?: { before: number; after: number; interiors: number };
  tool?: { title?: string; explains?: string };
};
/** One criteria line: enforced by the standard's check, an approved project check, or nothing ("not checked yet"). */
export type LineCheck = {
  id: string;
  title: string | null;
  ticked: boolean;
  state: "standard" | "project" | "none";
  kind: string;
  why: string | null;
  check: string | null;
  pending: { id: string; state: "writing" | "ready" | "failed"; job: string | null; summary: CheckSummary | null } | null;
};
export type CriteriaState = {
  stamp: string | null;
  at: string | null;
  changes: string;
  archive: { state: string; complies?: number; interiors?: number } | null;
  unchecked: { id: string; title: string | null; kind: string }[];
  words?: string;
};
export type ChecksView = { lines: Record<string, LineCheck>; state: CriteriaState };

/** A line that differs between the project's file and the standard (`brief.diff_lines` with `words`). */
export type StandardLine = { file: string; id: string; change: string; before: string | null; after: string | null; words: string };
export type StandardFile = {
  file: FileId;
  state: "follows" | "changed" | "missing";
  standard_date: string | null;
  base_date: string | null;
  current: boolean;
  standard_changed_since: boolean | null;
  differs: StandardLine[];
};
export type StandardNotice = { at: string; kind: string; line: string; files?: string[]; kept?: string | null };
export type StandardView = { files: Partial<Record<FileId, StandardFile>>; notices: StandardNotice[]; measuring: boolean };

/** The line over a file: whether it follows the standard or was changed in the project, and since when. */
export function standardLine(s: StandardFile | undefined): { text: string; changed: boolean } | null {
  if (!s) return null;
  const date = s.standard_date ? ` of ${s.standard_date}` : "";
  if (s.state === "missing") return { text: "The file is missing in the project.", changed: true };
  if (s.state === "follows") return { text: `Follows the standard${date}: a change of the standard reaches this project by itself.`, changed: false };
  const n = s.differs.length;
  const diff = `${n} ${n === 1 ? "entry differs" : "entries differ"}`;
  const since = s.standard_changed_since === true ? " The standard has changed since this project's version was made." : "";
  return { text: `Changed in this project, so it keeps its own version; ${diff} from the standard${date}.${since}`, changed: true };
}

/** The project's notices of the standard that name the file, newest first. */
export function noticesOf(v: StandardView | undefined, file: FileId): StandardNotice[] {
  return (v?.notices ?? []).filter((n) => !n.files || n.files.includes(file)).slice().reverse();
}

/** A bold piece split around its number, so only the number is edited and the unit kept: "16 m²" -> ["", "16", " m²"]. */
export function splitNumber(bold: string): { pre: string; num: string; post: string } | null {
  const m = /^(.*?)(-?\d+(?:[.,]\d+)?)(.*)$/s.exec(bold);
  return m ? { pre: m[1], num: m[2], post: m[3] } : null;
}

/** The bold text after editing its number (or the whole text when it holds no number); null when the input is unusable. */
export function joinNumber(bold: string, input: string): string | null {
  const v = input.trim();
  if (!v || v.includes("*") || /[\r\n]/.test(v) || v.includes("<!--")) return null;
  const parts = splitNumber(bold);
  if (!parts) return v;
  if (!/^-?\d+(?:[.,]\d+)?$/.test(v)) return v;
  return `${parts.pre}${v}${parts.post}`;
}

/** A paragraph that is a Markdown table (the criteria's table of room types; the server keeps its rows apart, H278):
 *  its head and rows as plain cells (the id comments dropped, a ticked box "yes", an empty one "no"), else null. */
export function tableOf(text: string): { head: string[]; rows: string[][] } | null {
  const lines = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2 || !lines.every((l) => l.startsWith("|")) || !/^\|?\s*:?-{2,}/.test(lines[1])) return null;
  const cells = (l: string) => l.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => {
    const t = c.replace(/<!--[\s\S]*?-->/g, "").trim();
    return /^\[(x|X)\]$/.test(t) ? "yes" : /^\[ \]$/.test(t) ? "no" : t;
  });
  return { head: cells(lines[0]), rows: lines.slice(2).map(cells) };
}

export const changeKey = (file: string, id: string | null) => `${file}:${id ?? ""}`;

/** Items of a file grouped under their headings, with the paragraphs that sit between them. */
export function sections(file: DesignFile): { heading: string | null; blocks: Block[] }[] {
  const out: { heading: string | null; blocks: Block[] }[] = [];
  for (const b of file.blocks) {
    if (b.kind === "heading") out.push({ heading: b.text, blocks: [] });
    else {
      if (!out.length) out.push({ heading: null, blocks: [] });
      out[out.length - 1].blocks.push(b);
    }
  }
  return out;
}

/** A line of a brief file in the master's form (DP16): `- [x] text with **numbers** <!-- id: word-id -->`. */
export type BriefLine = { kind: "item"; id: string | null; ticked: boolean; text: string } | { kind: "heading"; text: string } | { kind: "text"; text: string };

const ITEM = /^\s*[-*]\s+\[( |x|X)\]\s+(.*?)\s*(?:<!--\s*id:\s*([\w.-]+)\s*-->)?\s*$/;

/** The lines of one brief file as text (the sheet's "brief as used"): items with tick and id, headings, other text. */
export function briefLines(md: string): BriefLine[] {
  const out: BriefLine[] = [];
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const m = ITEM.exec(line);
    if (m) out.push({ kind: "item", id: m[3] ?? null, ticked: m[1] !== " ", text: m[2] });
    else if (/^#{1,6}\s/.test(line)) out.push({ kind: "heading", text: line.replace(/^#+\s*/, "") });
    else out.push({ kind: "text", text: line.trim() });
  }
  return out;
}

/** Plain text of a brief line (list mark and tick box, bold markers and the id comment removed). */
export const plain = (s: string | null | undefined) =>
  (s ?? "").replace(/<!--.*?-->/g, "").replace(/^\s*[-*]\s+\[[ xX]\]\s+/, "").replace(/\*\*/g, "").trim();

// ── titles (DP22): `- [x] **Title.** sentence with **numbers** <!-- id: ... -->` ──
// The same rule as `stc.floorplan.designfiles` (TITLE_RE, short_title, number_spans, compose): the title is the bold
// part right after the tick box that holds a letter and ends with a full stop, a question mark or an exclamation mark;
// it is never a number. A line without one (typed by hand, an older project) is titled by the start of its sentence.

const TITLE_RE = /^\*\*((?=[^*]*[\p{L}\p{Nl}\p{No}])[^*]*[.?!])\*\*[ \t]*/u;
const BOLD_RE = /\*\*([^*]+)\*\*/g;
export const SHORT_TITLE = 60;

/** The title of a line's text (or null) and the sentence after it. */
export function splitTitle(text: string): { title: string | null; sentence: string } {
  const m = TITLE_RE.exec(text ?? "");
  return m ? { title: m[1].trim(), sentence: text.slice(m[0].length) } : { title: null, sentence: text ?? "" };
}

/** The title of a line without one: the start of its sentence, bold marks removed, cut at a word. */
export function shortTitle(sentence: string): string {
  const plain = (sentence ?? "").replace(BOLD_RE, "$1").split(/\s+/).filter(Boolean).join(" ");
  const m = /^(.+?[^0-9])[.?!](?:\s|$)/.exec(plain);
  const first = m ? m[0].trim() : plain;
  if (first.length <= SHORT_TITLE) return first;
  const head = first.slice(0, SHORT_TITLE + 1);
  const sp = head.lastIndexOf(" ");
  const cut = (sp >= 0 ? head.slice(0, sp) : head).replace(/[ ,;:]+$/, "");
  return (cut || first.slice(0, SHORT_TITLE)) + "...";
}

/** A sentence as plain and bold pieces (as the server's `segments`). */
export function segmentsOf(s: string): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  for (const m of s.matchAll(BOLD_RE)) {
    const at = m.index ?? 0;
    if (at > pos) out.push({ t: s.slice(pos, at) });
    out.push({ b: m[1] });
    pos = at + m[0].length;
  }
  if (pos < s.length) out.push({ t: s.slice(pos) });
  return out;
}

/** What the panel shows of an item: its title (its own, the master's for an untitled master line, or the start of its
 * sentence), whether it has its own, and the sentence as pieces whose bold pieces are the numbers `bold` edits by index. */
export function itemView(it: Pick<Item, "text"> & Partial<Item>): { title: string; titled: boolean; sentence: string; segments: Segment[] } {
  const { title, sentence } = splitTitle(it.text);
  const s = sentence.trim();
  return { title: title ?? it.master_title ?? shortTitle(s), titled: title !== null, sentence: s, segments: segmentsOf(s) };
}

/** A criterion as one compact row (R15, H288): its numbers as chips (the bold pieces of the sentence, in order) and the
 *  sentence as plain words for the grey line under the title (the full text with its editable numbers folds out on a
 *  click). */
export function rowFacts(it: Pick<Item, "text"> & Partial<Item>): { chips: string[]; scope: string } {
  const v = itemView(it);
  const chips = v.segments.flatMap((g) => ("b" in g ? [g.b] : []));
  const scope = v.sentence.replace(BOLD_RE, "$1").replace(/\s+/g, " ").trim();
  return { chips, scope };
}

/** The fields of the text editor: the line's own title (or the master's), and the sentence as written (numbers between
 * two pairs of stars). */
export function editSource(it: Pick<Item, "text"> & Partial<Item>): { title: string; sentence: string } {
  const { title, sentence } = splitTitle(it.text);
  return { title: title ?? it.master_title ?? "", sentence: sentence.trim() };
}

/** The title as it is written (a full stop added), or an error for a title the rule would not read back. */
export function cleanTitle(title: string): { ok: string } | { error: string } {
  let t = (title ?? "").split(/\s+/).filter(Boolean).join(" ");
  if (!t) return { error: "Give it a short title." };
  if (t.includes("*") || t.includes("<!--") || t.includes("-->")) return { error: "A title cannot hold stars or comment marks." };
  if (!/[.?!]$/.test(t)) t += ".";
  if (splitTitle(`**${t}** x`).title !== t) return { error: "A title needs at least one word." };
  return { ok: t };
}

/** The text of a line from title and sentence, as the server writes it for a sentence that already has its bold:
 * `**Title.** sentence` (the server also puts the numbers of a sentence without bold in bold). */
export function composeText(title: string, sentence: string): string | null {
  const t = cleanTitle(title);
  if ("error" in t) return null;
  return `**${t.ok}** ${(sentence ?? "").trim()}`.trim();
}

/** The text after changing the `index`-th bold piece of the sentence (the title is never a number); null when there is
 * no such piece. The server's `set_bold` does the same on the file. */
export function setNumber(text: string, index: number, value: string): string | null {
  const { sentence } = splitTitle(text);
  const head = text.slice(0, text.length - sentence.length);
  let i = -1;
  let hit = false;
  const s = sentence.replace(BOLD_RE, (m) => {
    i += 1;
    if (i !== index) return m;
    hit = true;
    return `**${value}**`;
  });
  return hit ? head + s : null;
}

export type TitleRow = { id: string; title: string; titled: boolean; ticked: boolean; origin: Item["origin"] };

/** The list of titles of a file, under its headings: what the panel shows before an item is opened. */
export function titleList(file: DesignFile): { heading: string | null; items: TitleRow[] }[] {
  return sections(file).map((s) => ({
    heading: s.heading,
    items: s.blocks.filter((b): b is Item => b.kind === "item").map((it) => {
      const v = itemView(it);
      return { id: it.id, title: v.title, titled: v.titled, ticked: it.ticked, origin: it.origin };
    }),
  }));
}

/** Open items, keyed `file:id` (`changeKey`). */
export function toggleOpen(open: ReadonlySet<string>, key: string): Set<string> {
  const n = new Set(open);
  if (n.has(key)) n.delete(key);
  else n.add(key);
  return n;
}

/** Every item of one tab opened (`true`) or closed (`false`); the other tabs keep theirs. */
export function setAllOpen(open: ReadonlySet<string>, fileId: FileId, file: DesignFile | undefined, value: boolean): Set<string> {
  const n = new Set([...open].filter((k) => !k.startsWith(`${fileId}:`)));
  if (value && file) for (const b of file.blocks) if (b.kind === "item") n.add(changeKey(fileId, b.id));
  return n;
}
