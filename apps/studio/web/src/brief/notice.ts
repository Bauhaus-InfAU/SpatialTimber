// A notice of the standard ("the standard has changed and this project follows it", "measured in the background") in
// the language shown: English as the server wrote it (server standard.py, kept in <project>/notices.jsonl and read by
// the studio agent), German from the notice's own record (its files, its changed lines, its effect), so a notice
// written long ago is German too. A record that lacks a part is shown in English. Pure: no React.
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { BRIEF } from "../texts/brief";
import { dot, lineTitle } from "../texts/performance";
import { lineSaid } from "../texts/titles";
import { BOLD_RE, splitTitle } from "./bold";
import type { FileId, StandardLine, StandardNotice } from "./model";

/** The name of a changed line: its title in German, or its id for a line without a title. */
function nameOf(c: StandardLine): string {
  const title = (splitTitle(c.after ?? "").title ?? splitTitle(c.before ?? "").title ?? "").replace(/[.\s]+$/, "");
  if (!title) return c.id;
  return c.file === "measures" ? lineTitle(c.id, title, "de") : lineSaid(c.file, c.id, title, "de");
}
const numbers = (text: string | null): string[] => [...splitTitle(text ?? "").sentence.matchAll(BOLD_RE)].map((m) => dot(m[1], "de"));
/** The numbers of a changed line, before and after; "" where they are the same or a long list. */
function moved(c: StandardLine): string {
  const a = numbers(c.before), b = numbers(c.after);
  return a.join() !== b.join() && a.length > 0 && a.length <= 4 && b.length > 0 && b.length <= 4 ? `${a.join("; ")} → ${b.join("; ")}` : "";
}

/** The notice's line in language `l`. */
export function noticeSaid(n: StandardNotice, l: Lang = getLang()): string {
  if (l !== "de") return n.line;
  const t = textsIn(BRIEF, "de");
  const files = (n.files ?? []) as FileId[];
  if (!files.length) return n.line;
  const e = n.effect;
  if (n.measured === false && !e) return t.noticeUnmeasured(files);
  if (!e || !Array.isArray(e.no_longer) || !Array.isArray(e.newly) || !Array.isArray(e.unknown)) return n.line;
  const effect = t.noticeEffect(e, n.measured === true);
  if (n.measured) return `${t.noticeMeasured(files)} ${effect}`;
  if (!Array.isArray(n.changes) || (n.why !== "follow" && n.why !== "take_over")) return n.line;
  const parts = files.map((f) => {
    const date = new RegExp(`\\b${f} now (\\d{4}-\\d{2}-\\d{2}\\S*)`).exec(n.line)?.[1] ?? null;
    const kinds = new Map<string, string[]>();
    for (const c of n.changes!.filter((x) => x.file === f)) {
      const kind = t.noticeChange(c.change), was = moved(c);
      kinds.set(kind, [...(kinds.get(kind) ?? []), was ? `${nameOf(c)} (${was})` : nameOf(c)]);
    }
    return t.noticeFile(f, date, [...kinds].map(([kind, names]) => `${kind}: ${names.join(", ")}`).join("; "));
  });
  return [`${t.noticeHead(n.why)} ${parts.join("; ")}.`, effect, n.kept ? t.noticeKept(n.kept) : ""].filter(Boolean).join(" ");
}
