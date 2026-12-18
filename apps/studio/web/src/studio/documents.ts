// Files from the architect's computer and research of the project as context of the chat (STEP2.md sections 6 and 7, "The architect's
// answers": no scanner, no flags). Uploads are attached by the paperclip, by dropping files on the chat or by pasting a
// picture; research and earlier uploads by Attach in the Documents panel. Pictures (PNG, JPEG, WebP, GIF), PDF and texts
// (TXT, MD, CSV, JSON) up to 20 MB each, at most 10 per message; Word, Excel and PowerPoint are refused with "save it as
// PDF". An upload chip shows "reading" until the server has made its readable forms; the message waits for it.
import { BASE } from "./urls";
import { linkFolder, projectsRoot } from "./folderShown";
import type { CanvasContext, ResearchView, UploadView } from "./contract";
import { textsIn } from "@spatialtimber/ui/lang";
import { CHAT } from "../texts/chat";

export const MAX_MB = 20;
export const PER_MESSAGE = 10;
/** Why a kind of file is refused (the English; `checkFile` says it in the language shown). */
export const REFUSED = textsIn(CHAT, "en").refused;
export const ACCEPT = ".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.md,.markdown,.csv,.json,image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/markdown,text/csv,application/json";

const PICTURE = ["png", "jpg", "jpeg", "webp", "gif"];
const TEXT = ["txt", "md", "markdown", "csv", "json"];

const extOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");

/** Why a file cannot be sent, or null: by its name, type and size, before it is read (the server checks the bytes). */
export function checkFile(f: { name: string; size: number; type?: string }): string | null {
  const ext = extOf(f.name);
  const t = (f.type ?? "").toLowerCase();
  const known = PICTURE.includes(ext) || ext === "pdf" || TEXT.includes(ext) || /^image\/(png|jpeg|webp|gif)$/.test(t) || t === "application/pdf";
  const tx = textsIn(CHAT);
  if (!known) return tx.fileRefused(f.name, tx.refused);
  if (f.size > MAX_MB * 1024 * 1024) return tx.fileTooLarge(f.name, MAX_MB);
  if (f.size === 0) return tx.fileEmpty(f.name);
  return null;
}

/** A pasted picture has no name: give it one by its type. */
export function pastedName(type: string, n: number): string {
  const ext = type === "image/jpeg" ? "jpg" : type.startsWith("image/") ? type.slice(6) : "png";
  return `pasted-${n}.${ext}`;
}

/** Which of `files` may go with the message (`already` attached): the rest refused with their reasons. */
export function pickFiles<F extends { name: string; size: number; type?: string }>(files: readonly F[], already: number): { take: F[]; refused: string[] } {
  const take: F[] = [];
  const refused: string[] = [];
  for (const f of files) {
    const why = checkFile(f);
    if (why) refused.push(why);
    else if (already + take.length >= PER_MESSAGE) refused.push(textsIn(CHAT).tooManyFiles(f.name, PER_MESSAGE));
    else take.push(f);
  }
  return { take, refused };
}

/** A document attached to the next message: an upload (with its state) or a research report. */
export type DocChip =
  | { key: string; kind: "upload"; id: string; label: string; title: string; status: string; problems?: string[] }
  | { key: string; kind: "research"; id: string; label: string; title: string };

const short = (t: string, n = 26) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

export function uploadChip(u: UploadView): DocChip {
  return { key: `upload:${u.id}`, kind: "upload", id: u.id, label: `${u.id} ${short(u.name)}`, title: `${u.name} (${kindWords(u)})`, status: u.status, problems: u.problems };
}

export function researchChip(r: ResearchView): DocChip {
  return { key: `research:${r.id}`, kind: "research", id: r.id, label: `${r.id} ${short(r.title)}`, title: textsIn(CHAT).researchTitle(r.id, r.title) };
}

/** The chips with the newest state of each upload. */
export const refreshChips = (chips: readonly DocChip[], uploads: readonly UploadView[]): DocChip[] =>
  chips.map((c) => {
    if (c.kind !== "upload") return c;
    const u = uploads.find((x) => x.id === c.id);
    return u ? uploadChip(u) : c;
  });

/** Add a chip once. */
export const attachDoc = (chips: readonly DocChip[], c: DocChip): DocChip[] => (chips.some((x) => x.key === c.key) ? [...chips] : [...chips, c]);

export const reading = (chips: readonly DocChip[]) => chips.some((c) => c.kind === "upload" && c.status === "reading");
export const uploadCount = (chips: readonly DocChip[]) => chips.filter((c) => c.kind === "upload").length;

/** The message's context with its documents: the ready uploads and the research, as the chips show them. */
export function withDocuments(ctx: CanvasContext, chips: readonly DocChip[]): CanvasContext {
  const uploads = chips.filter((c) => c.kind === "upload" && c.status === "ready").map((c) => c.id);
  const research = chips.filter((c) => c.kind === "research").map((c) => c.id);
  const out: CanvasContext = { ...ctx };
  if (uploads.length) out.uploads = uploads;
  if (research.length) out.research = research;
  return out;
}

export function kindWords(u: Pick<UploadView, "kind" | "pages">): string {
  if (u.kind === "pdf") return textsIn(CHAT).kindPdf(u.pages);
  return textsIn(CHAT).kindOther(String(u.kind));
}

export function sizeWords(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} kB`;
  return textsIn(CHAT).sizeMb(n / (1024 * 1024));
}

const q = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

/** What Open shows of an upload: its picture, else its text (never the original file). The link opens in a tab of
 *  its own, so the folder stands in the address bar: from the projects folder on (folderShown.ts `linkFolder`). */
export function uploadOpenUrl(folder: string, u: Pick<UploadView, "id" | "files">, root: string | null = projectsRoot()): string | null {
  const files = u.files ?? [];
  const path = files.includes("image.png") ? "image.png" : files.includes("text.md") ? "text.md" : files[0];
  return path ? `${BASE}/upload_file?${q({ folder: linkFolder(folder, root), id: u.id, path })}` : null;
}

export const researchOpenUrl = (folder: string, id: string, root: string | null = projectsRoot()) => `${BASE}/research_text?${q({ folder: linkFolder(folder, root), id })}`;

/** Read a file as base64 (without the data URL's head). */
export function readBase64(f: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result ?? "");
      resolve(s.includes(",") ? s.slice(s.indexOf(",") + 1) : s);
    };
    r.onerror = () => reject(r.error ?? new Error(textsIn(CHAT).fileUnreadable));
    r.readAsDataURL(f);
  });
}

// ── the research sheet (AP69, H167) ──
/** A document the research sheet shows over the canvas: a research (J<n> or N<n>) or a text upload (U<n>). */
export type DocOpen = { kind: "research"; id: string } | { kind: "upload"; id: string };

/** A Markdown upload is formatted; a .txt, .csv or .json upload is shown as its plain text. */
export const isMarkdownName = (name: string) => ["md", "markdown"].includes(extOf(name));

/** A ready text upload (txt, md, csv, json) opens in the research sheet (AP69's default); a PDF or a picture keeps its
 *  new tab. */
export const uploadInSheet = (u: Pick<UploadView, "name" | "kind" | "status" | "files">) =>
  u.status === "ready" && (u.kind === "text" || TEXT.includes(extOf(u.name))) && (u.files ?? []).includes("text.md");

/** Where the sheet reads a document's text. */
export const docTextUrl = (folder: string, d: DocOpen) =>
  d.kind === "research" ? researchOpenUrl(folder, d.id) : `${BASE}/upload_file?${q({ folder: linkFolder(folder), id: d.id, path: "text.md" })}`;

/** The research sheet's key: Esc closes it, before the canvas sees the key (the selection stays). */
export const sheetKey = (key: string): "close" | null => (key === "Escape" || key === "Esc" ? "close" : null);

/** "task J12" or "saved by the studio agent", as the Documents panel says it. */
export const researchBy = (r: Pick<ResearchView, "job">, task: string) => textsIn(CHAT).researchBy(task, r.job);
